pub mod api;

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use mlua::{HookTriggers, Lua, MultiValue, Table, Thread, VmState};

use crate::document::DocumentStore;
use crate::error::{NotaError, Result};
use crate::plugin::events::PluginEventBus;
use crate::plugin::manifest::Manifest;
use crate::plugin::worker::WorkerRequest;
use crate::settings::Settings;

#[derive(Clone)]
pub struct LuaWorkerBridge {
    pub worker_id: u64,
    pub events: Arc<PluginEventBus>,
    pub sender: std::sync::mpsc::Sender<WorkerRequest>,
}

#[derive(Clone)]
pub struct HostContext {
    pub app: tauri::AppHandle,
    pub documents: Arc<Mutex<DocumentStore>>,
    pub settings: Arc<Mutex<Settings>>,

    pub ai_context: Arc<Mutex<crate::lua::api::ai::ContextRegistry>>,

    pub workspace: Arc<Mutex<Option<std::path::PathBuf>>>,

    pub plugin_id: String,

    pub application_language: String,

    pub worker: Option<Arc<LuaWorkerBridge>>,

    pub plugin_events: Arc<PluginEventBus>,
}

const REQUIRE_CACHE_REGISTRY_KEY: &str = "nota_require_cache";
const REQUIRE_LOADING_REGISTRY_KEY: &str = "nota_require_loading";

const LUA_MEMORY_LIMIT_BYTES: usize = 64 * 1024 * 1024;
const LUA_INSTRUCTION_BUDGET: u64 = 10_000_000;
const LUA_HOOK_INTERVAL: u32 = 10_000;
const LUA_MODULE_SOURCE_LIMIT_BYTES: u64 = 1024 * 1024;

#[derive(Clone)]
struct LuaExecutionQuota {
    remaining: Arc<AtomicU64>,
    budget: u64,
}

#[derive(Clone, Copy)]
struct LuaRuntimeLimits {
    memory_bytes: usize,
    instruction_budget: u64,
    hook_interval: u32,
}

const DEFAULT_LUA_LIMITS: LuaRuntimeLimits = LuaRuntimeLimits {
    memory_bytes: LUA_MEMORY_LIMIT_BYTES,
    instruction_budget: LUA_INSTRUCTION_BUDGET,
    hook_interval: LUA_HOOK_INTERVAL,
};

fn consume_execution_budget(remaining: &AtomicU64, interval: u64) -> mlua::Result<VmState> {
    let mut current = remaining.load(Ordering::Acquire);
    loop {
        if current == 0 {
            return Err(mlua::Error::RuntimeError(
                "extension execution budget exceeded; split the work into smaller host calls"
                    .to_string(),
            ));
        }
        let next = current.saturating_sub(interval);
        match remaining.compare_exchange_weak(current, next, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => return Ok(VmState::Continue),
            Err(actual) => current = actual,
        }
    }
}

fn guard_coroutine(thread: &Thread, quota: LuaExecutionQuota, interval: u32) -> mlua::Result<()> {
    let check_interval = u64::from(interval);
    thread.set_hook(
        HookTriggers::new().every_nth_instruction(interval),
        move |_lua, _debug| consume_execution_budget(&quota.remaining, check_interval),
    )
}

fn install_guarded_coroutines(
    lua: &Lua,
    quota: LuaExecutionQuota,
    interval: u32,
) -> mlua::Result<()> {
    let coroutine: Table = lua.globals().get("coroutine")?;

    let create_quota = quota.clone();
    coroutine.set(
        "create",
        lua.create_function(move |lua, function: mlua::Function| {
            let thread = lua.create_thread(function)?;
            guard_coroutine(&thread, create_quota.clone(), interval)?;
            Ok(thread)
        })?,
    )?;

    coroutine.set(
        "wrap",
        lua.create_function(move |lua, function: mlua::Function| {
            let thread = lua.create_thread(function)?;
            guard_coroutine(&thread, quota.clone(), interval)?;
            lua.create_function(move |_lua, args: MultiValue| {
                thread
                    .resume::<MultiValue>(args)
                    .map_err(|error| mlua::Error::RuntimeError(error.to_string()))
            })
        })?,
    )?;

    Ok(())
}

fn read_lua_source(path: &Path, description: &str) -> Result<String> {
    let metadata = std::fs::metadata(path).map_err(|source| NotaError::Read {
        path: path.to_path_buf(),
        source,
    })?;
    if metadata.len() > LUA_MODULE_SOURCE_LIMIT_BYTES {
        return Err(NotaError::other(format!(
            "{description} `{}` is {} bytes; the Lua source limit is {} bytes",
            path.display(),
            metadata.len(),
            LUA_MODULE_SOURCE_LIMIT_BYTES
        )));
    }
    std::fs::read_to_string(path).map_err(|source| NotaError::Read {
        path: path.to_path_buf(),
        source,
    })
}

fn install_require(lua: &Lua, extension_root: &Path) -> Result<()> {
    lua.set_named_registry_value(
        REQUIRE_CACHE_REGISTRY_KEY,
        lua.create_table().map_err(mlua_err)?,
    )
    .map_err(mlua_err)?;
    lua.set_named_registry_value(
        REQUIRE_LOADING_REGISTRY_KEY,
        lua.create_table().map_err(mlua_err)?,
    )
    .map_err(mlua_err)?;

    let extension_root = extension_root.to_path_buf();
    let require_function = lua
        .create_function(move |lua, name: String| {
            let name = name.trim().to_string();


            if name.is_empty()
                || !name.chars().all(|c| c.is_ascii_alphanumeric() || "_.-/".contains(c))
                || name.starts_with('/')
                || name.contains("..")
            {
                return Err(mlua::Error::RuntimeError(format!(
                    "Invalid require name `{name}`; use ASCII letters, digits, `_`, `.`, `-`, and `/`, without `..`"
                )));
            }

            let module_cache: Table =
                lua.named_registry_value(REQUIRE_CACHE_REGISTRY_KEY)?;
            let loading_modules: Table =
                lua.named_registry_value(REQUIRE_LOADING_REGISTRY_KEY)?;

            let cached: mlua::Value = module_cache.get(name.as_str())?;
            if !cached.is_nil() {
                return Ok(cached);
            }


            if loading_modules.get::<bool>(name.as_str()).unwrap_or(false) {
                return Err(mlua::Error::RuntimeError(format!(
                    "Circular require: `{name}` required itself during evaluation"
                )));
            }

            let module_path = name.replace('.', "/");


            let mut module_error = String::new();
            for candidate in [format!("{module_path}.lua"), format!("{module_path}/init.lua")] {


                let path = match crate::lua::api::fs::resolve_in(&extension_root, &candidate) {
                    Ok(p) => p,
                    Err(e) => {
                        module_error = e.to_string();
                        continue;
                    }
                };
                if !path.is_file() {
                    continue;
                }
                let code = read_lua_source(&path, "Required Lua module").map_err(|error| {
                    mlua::Error::RuntimeError(error.to_string())
                })?;

                loading_modules.set(name.as_str(), true)?;


                let module_result = lua
                    .load(&code)
                    .set_name(path.to_string_lossy().as_ref())
                    .eval::<mlua::Value>();


                loading_modules.set(name.as_str(), mlua::Value::Nil)?;
                let module_value = module_result?;




                let stored_value = if module_value.is_nil() {
                    mlua::Value::Boolean(true)
                } else {
                    module_value.clone()
                };
                module_cache.set(name.as_str(), stored_value)?;
                return Ok(module_value);
            }

            Err(mlua::Error::RuntimeError(format!(
                "Module `{name}` was not found as `{module_path}.lua` or `{module_path}/init.lua` inside the extension directory. {module_error}"
            )))
        })
        .map_err(mlua_err)?;

    lua.globals()
        .set("require", require_function)
        .map_err(mlua_err)
}

fn mlua_err(e: mlua::Error) -> NotaError {
    NotaError::other(format!(
        "Could not install the extension module system: {e}"
    ))
}

fn sandbox_libraries() -> mlua::StdLib {
    mlua::StdLib::COROUTINE
        | mlua::StdLib::TABLE
        | mlua::StdLib::STRING
        | mlua::StdLib::UTF8
        | mlua::StdLib::MATH
}

const BLOCKED_GLOBALS: [&str; 7] = [
    "io", "os", "package", "require", "dofile", "loadfile", "debug",
];

fn create_lua_sandbox() -> Result<Lua> {
    create_lua_sandbox_result().map_err(NotaError::other)
}

fn create_lua_sandbox_result() -> std::result::Result<Lua, String> {
    create_lua_sandbox_with_limits_result(DEFAULT_LUA_LIMITS)
}

fn create_lua_sandbox_with_limits_result(
    limits: LuaRuntimeLimits,
) -> std::result::Result<Lua, String> {
    let lua = Lua::new_with(sandbox_libraries(), mlua::LuaOptions::default())
        .map_err(|e| format!("Could not create the Lua state: {e}"))?;
    lua.set_memory_limit(limits.memory_bytes)
        .map_err(|e| format!("Could not set the Lua memory limit: {e}"))?;

    let globals = lua.globals();
    for name in BLOCKED_GLOBALS {
        globals
            .set(name, mlua::Value::Nil)
            .map_err(|e| format!("Could not remove global `{name}`: {e}"))?;
    }

    let quota = LuaExecutionQuota {
        remaining: Arc::new(AtomicU64::new(limits.instruction_budget)),
        budget: limits.instruction_budget,
    };
    lua.set_app_data(quota.clone());
    let hook_quota = quota.clone();
    let interval = u64::from(limits.hook_interval);
    lua.set_global_hook(
        HookTriggers::new().every_nth_instruction(limits.hook_interval),
        move |_lua, _debug| consume_execution_budget(&hook_quota.remaining, interval),
    )
    .map_err(|e| format!("Could not install the Lua execution budget hook: {e}"))?;
    install_guarded_coroutines(&lua, quota, limits.hook_interval)
        .map_err(|e| format!("Could not guard Lua coroutines: {e}"))?;

    Ok(lua)
}

pub(crate) fn rearm_lua_execution_budget(lua: &Lua) -> Result<()> {
    let quota = lua
        .app_data_ref::<LuaExecutionQuota>()
        .ok_or_else(|| NotaError::other("The Lua execution quota is unavailable"))?;
    quota.remaining.store(quota.budget, Ordering::Release);
    Ok(())
}

fn create_inactive_lua_state() -> Lua {
    Lua::new_with(mlua::StdLib::NONE, mlua::LuaOptions::default())
        .expect("the Lua runtime could not create an empty inactive state")
}

pub struct LuaPlugin {
    pub manifest: Manifest,
    pub lua: Lua,
    pub state: PluginState,

    pub language_2: crate::lua::api::i18n::LanguagePack,

    has_unload: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PluginState {
    Loaded,

    Failed(String),

    Disabled,
}

impl LuaPlugin {
    pub fn load(manifest: Manifest, ctx: HostContext) -> Self {
        let language_2 = crate::lua::api::i18n::install_2(&manifest, &ctx.application_language);

        let lua = match create_lua_sandbox() {
            Ok(lua) => lua,

            Err(e) => {
                return Self {
                    manifest,
                    lua: create_lua_sandbox().unwrap_or_else(|_| create_inactive_lua_state()),
                    language_2,
                    state: PluginState::Failed(format!(
                        "{e} (the sandbox could not be created, so the extension was not loaded)"
                    )),
                    has_unload: false,
                }
            }
        };

        if let Err(e) = Self::install(&lua, &manifest, &ctx, &language_2) {
            if let Ok(mut context) = ctx.ai_context.lock() {
                context.remove(&ctx.plugin_id);
            }
            return Self {
                manifest,
                lua,
                language_2,
                state: PluginState::Failed(e.to_string()),
                has_unload: false,
            };
        }

        let entry = manifest.entry_path();
        match Self::run_entry(&lua, &entry) {
            Ok(has_unload) => Self {
                manifest,
                lua,
                language_2,
                state: PluginState::Loaded,
                has_unload,
            },
            Err(e) => {
                if let Ok(mut context) = ctx.ai_context.lock() {
                    context.remove(&ctx.plugin_id);
                }
                Self {
                    manifest,
                    lua,
                    language_2,
                    state: PluginState::Failed(e.to_string()),
                    has_unload: false,
                }
            }
        }
    }

    pub fn rejected(manifest: Manifest, reason: String, application_language: &str) -> Self {
        let language_2 = crate::lua::api::i18n::install_2(&manifest, application_language);
        Self {
            manifest,
            lua: create_lua_sandbox().unwrap_or_else(|_| create_inactive_lua_state()),
            language_2,
            state: PluginState::Failed(reason),
            has_unload: false,
        }
    }

    pub fn disabled(manifest: Manifest, application_language: &str) -> Self {
        let language_2 = crate::lua::api::i18n::install_2(&manifest, application_language);
        Self {
            manifest,
            lua: create_lua_sandbox().unwrap_or_else(|_| create_inactive_lua_state()),
            language_2,
            state: PluginState::Disabled,
            has_unload: false,
        }
    }

    fn install(
        lua: &Lua,
        manifest: &Manifest,
        ctx: &HostContext,
        language_2: &crate::lua::api::i18n::LanguagePack,
    ) -> Result<()> {
        let nota = api::build(lua, manifest, ctx, language_2)?;
        lua.globals()
            .set("nota", nota)
            .map_err(|e| NotaError::Lua {
                plugin: manifest.meta.id.clone(),
                message: e.to_string(),
            })?;
        install_require(lua, &manifest.dir)
    }

    fn run_entry(lua: &Lua, entry: &Path) -> Result<bool> {
        if !entry.is_file() {
            return Err(NotaError::other(format!(
                "Entry script not found: {}",
                entry.display()
            )));
        }

        let code = read_lua_source(entry, "Lua extension entry")?;

        let chunk = lua.load(&code).set_name(entry.to_string_lossy().as_ref());

        rearm_lua_execution_budget(lua)?;
        let module: mlua::Value = chunk.eval().map_err(|e| NotaError::Lua {
            plugin: entry.display().to_string(),
            message: e.to_string(),
        })?;

        let mut has_unload = false;
        if let mlua::Value::Table(t) = module {
            has_unload = matches!(
                t.get::<mlua::Value>("on_unload"),
                Ok(mlua::Value::Function(_))
            );

            lua.set_named_registry_value("nota_module", t.clone())
                .map_err(|e| NotaError::Lua {
                    plugin: entry.display().to_string(),
                    message: e.to_string(),
                })?;

            if let Ok(mlua::Value::Function(f)) = t.get::<mlua::Value>("on_load") {
                let nota: Table = lua.globals().get("nota").map_err(|e| NotaError::Lua {
                    plugin: entry.display().to_string(),
                    message: e.to_string(),
                })?;
                rearm_lua_execution_budget(lua)?;
                f.call::<()>(nota).map_err(|e| NotaError::Lua {
                    plugin: entry.display().to_string(),
                    message: e.to_string(),
                })?;
            }
        }

        Ok(has_unload)
    }

    pub fn unload(&self) {
        if !self.has_unload {
            return;
        }
        let Ok(mlua::Value::Table(t)) = self.lua.named_registry_value::<mlua::Value>("nota_module")
        else {
            return;
        };
        if let Ok(mlua::Value::Function(f)) = t.get::<mlua::Value>("on_unload") {
            if let Err(e) = rearm_lua_execution_budget(&self.lua) {
                crate::debug_log!(
                    "[nota] plugin {} on_unload could not arm its quota: {e}",
                    self.manifest.meta.id
                );
                return;
            }
            if let Err(e) = f.call::<()>(()) {
                crate::debug_log!(
                    "[nota] plugin {} on_unload failed: {e}",
                    self.manifest.meta.id
                );
            }
        }
    }

    pub fn is_loaded(&self) -> bool {
        self.state == PluginState::Loaded
    }

    pub fn call_command(&self, name: &str, args: mlua::Value) -> Result<mlua::Value> {
        let commands: Table = self
            .lua
            .named_registry_value("nota_commands")
            .map_err(|e| NotaError::Lua {
                plugin: self.manifest.meta.id.clone(),
                message: format!("Could not read the command table: {e}"),
            })?;

        let f: mlua::Function = commands.get(name).map_err(|_| {
            NotaError::other(format!(
                "Extension {} did not register command `{name}`",
                self.manifest.meta.id
            ))
        })?;

        rearm_lua_execution_budget(&self.lua)?;
        f.call::<mlua::Value>(args).map_err(|e| NotaError::Lua {
            plugin: self.manifest.meta.id.clone(),
            message: e.to_string(),
        })
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod require_tests;
