pub mod ai;
pub mod assets;
pub mod data;
pub mod devserver;
pub mod diff;
pub mod document;
pub mod fs;
pub mod git;
pub mod http;
pub mod i18n;
pub mod json;
pub mod mcp;
pub mod process;
pub mod review;
pub mod settings;
pub mod storage;
pub mod time;
pub mod timer;
pub mod ui;
pub mod unified_diff;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use mlua::{Lua, Table, Value};

use crate::error::NotaError;
use crate::lua::HostContext;
use crate::plugin::manifest::{Capability, Manifest, NOTA_PLUGIN_API_VERSION};

pub(crate) const EVENT_HANDLERS_REGISTRY: &str = "nota_event_handlers";
const MAX_EVENT_SUBSCRIPTIONS: usize = 64;

pub fn lua_err(e: NotaError) -> mlua::Error {
    mlua::Error::RuntimeError(e.to_string())
}

pub fn build(
    lua: &Lua,
    manifest: &Manifest,
    ctx: &HostContext,
    language_2: &i18n::LanguagePack,
) -> Result<Table, NotaError> {
    let nota = lua.create_table().map_err(mlua_to_nota)?;

    set(nota.set("version", env!("CARGO_PKG_VERSION")), lua)?;
    set(
        nota.set("api_version", NOTA_PLUGIN_API_VERSION.to_string()),
        lua,
    )?;
    set(nota.set("plugin_id", manifest.meta.id.clone()), lua)?;

    set(nota.set("assets", assets::build(lua, manifest)?), lua)?;

    let prefix = format!("[nota:{}]", manifest.meta.id);
    let log = lua.create_table().map_err(mlua_to_nota)?;
    for (name, level) in [("info", "INFO"), ("warn", "WARN"), ("error", "ERROR")] {
        let p = prefix.clone();
        let f = lua
            .create_function(move |_, msg: Value| {
                crate::debug_log!("{p} {level} {}", value_to_text(&msg));
                Ok(())
            })
            .map_err(mlua_to_nota)?;
        set(log.set(name, f), lua)?;
    }
    set(nota.set("log", log), lua)?;

    set(
        nota.set("command", command_table(lua, &manifest.meta.id)?),
        lua,
    )?;

    set(nota.set("event", event_table(lua, ctx)?), lua)?;

    set(nota.set("diff", diff::build(lua)?), lua)?;

    set(nota.set("json", json::build(lua)?), lua)?;

    set(
        nota.set(
            "i18n",
            i18n::build(lua, language_2, ctx.application_language.as_str())?,
        ),
        lua,
    )?;

    set(nota.set("time", time::build(lua)?), lua)?;
    set(nota.set("timer", timer::build(lua, ctx.worker.clone())?), lua)?;

    if manifest.has(Capability::AiContextRead) || manifest.has(Capability::AiContextWrite) {
        set(nota.set("ai", ai::build(lua, manifest, ctx)?), lua)?;
    }

    if manifest.has(Capability::DocumentRead) || manifest.has(Capability::DocumentWrite) {
        set(
            nota.set("document", document::build(lua, manifest, ctx)?),
            lua,
        )?;
    }

    if manifest.has(Capability::FsRead) || manifest.has(Capability::FsWrite) {
        set(nota.set("fs", fs::build(lua, manifest, ctx)?), lua)?;
    }

    if manifest.has(Capability::ProcessGit) {
        set(nota.set("git", git::build(lua, ctx)?), lua)?;
    }

    if manifest.has(Capability::ProcessDevServer) {
        set(
            nota.set("devserver", devserver::build(lua, manifest, ctx)?),
            lua,
        )?;
    }

    if manifest.has(Capability::SystemExec) {
        set(nota.set("process", process::build(lua, ctx)?), lua)?;
    }

    if install_ui_table(manifest) {
        set(nota.set("ui", ui::build(lua, manifest, ctx)?), lua)?;
    }

    if manifest.has(Capability::NetworkHttp) {
        set(
            nota.set(
                "http",
                http::build(lua, manifest.allow_insecure_http)?,
            ),
            lua,
        )?;
    }

    if manifest.has(Capability::SettingsOwn) {
        set(
            nota.set("settings", settings::build(lua, &manifest.meta.id)?),
            lua,
        )?;
    }

    if manifest.has(Capability::DataOwn) {
        set(nota.set("data", data::build(lua, &manifest.meta.id)?), lua)?;
    }

    if manifest.has(Capability::State) {
        set(
            nota.set("storage", storage::build(lua, &manifest.meta.id)?),
            lua,
        )?;
    }

    if manifest.has(Capability::McpClient) {
        set(nota.set("mcp", mcp::build(lua)?), lua)?;
    }

    Ok(nota)
}

fn command_table(lua: &Lua, plugin_id: &str) -> Result<Table, NotaError> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let commands = lua.create_table().map_err(mlua_to_nota)?;
    lua.set_named_registry_value("nota_commands", commands)
        .map_err(mlua_to_nota)?;

    let id = plugin_id.to_owned();
    let register = lua
        .create_function(move |lua, (name, f): (String, mlua::Function)| {
            if name.is_empty() {
                return Err(mlua::Error::RuntimeError(
                    "The command name cannot be empty".to_owned(),
                ));
            }
            let commands: Table = lua.named_registry_value("nota_commands")?;

            if let Ok(Value::Function(_)) = commands.get::<Value>(name.as_str()) {
                return Err(mlua::Error::RuntimeError(format!(
                    "Extension {id} registered duplicate command `{name}`"
                )));
            }
            commands.set(name, f)?;
            Ok(())
        })
        .map_err(mlua_to_nota)?;

    set(t.set("register", register), lua)?;
    Ok(t)
}

fn event_table(lua: &Lua, ctx: &HostContext) -> Result<Table, NotaError> {
    use tauri::Emitter;

    let t = lua.create_table().map_err(mlua_to_nota)?;
    if lua
        .named_registry_value::<Table>(EVENT_HANDLERS_REGISTRY)
        .is_err()
    {
        lua.set_named_registry_value(
            EVENT_HANDLERS_REGISTRY,
            lua.create_table().map_err(mlua_to_nota)?,
        )
        .map_err(mlua_to_nota)?;
    }

    let app = ctx.app.clone();
    let worker = ctx.worker.clone();

    let plugin_id = crate::plugin::manifest::channel_id(&ctx.plugin_id);
    let emit = lua
        .create_function(move |lua, (name, payload): (String, Value)| {
            validate_event_name(&name)?;
            let channel = format!("plugin:{plugin_id}:{name}");
            let json = lua_to_json(lua, payload)?;
            if let Some(worker) = &worker {
                worker.events.emit(channel.clone(), json.clone());
            }
            app.emit(&channel, json).map_err(|e| {
                mlua::Error::RuntimeError(format!("Could not emit event {channel}: {e}"))
            })?;
            Ok(())
        })
        .map_err(mlua_to_nota)?;

    set(t.set("emit", emit), lua)?;

    let next_id = Arc::new(AtomicU64::new(1));
    let on_worker = ctx.worker.clone();
    let on = lua
        .create_function(move |lua, (channel, callback): (String, mlua::Function)| {
            validate_channel(&channel)?;
            let worker = on_worker.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "Event subscriptions are available only in the extension worker runtime"
                        .to_owned(),
                )
            })?;
            let handlers: Table = lua.named_registry_value(EVENT_HANDLERS_REGISTRY)?;
            if handlers
                .pairs::<Value, Value>()
                .filter_map(|pair| pair.ok())
                .count()
                >= MAX_EVENT_SUBSCRIPTIONS
            {
                return Err(mlua::Error::RuntimeError(format!(
                    "The extension already has {MAX_EVENT_SUBSCRIPTIONS} event subscriptions"
                )));
            }
            let id = next_id.fetch_add(1, Ordering::Relaxed);
            let entry = lua.create_table()?;
            entry.set("channel", channel.clone())?;
            entry.set("callback", callback)?;
            handlers.raw_set(id, entry)?;
            worker.events.subscribe(worker.worker_id, channel);
            Ok(id)
        })
        .map_err(mlua_to_nota)?;
    set(t.set("on", on), lua)?;

    let off_worker = ctx.worker.clone();
    let off = lua
        .create_function(move |lua, id: u64| {
            let handlers: Table = lua.named_registry_value(EVENT_HANDLERS_REGISTRY)?;
            let entry: Option<Table> = handlers.get(id)?;
            let Some(entry) = entry else {
                return Ok(false);
            };
            let channel: String = entry.get("channel")?;
            handlers.raw_set(id, Value::Nil)?;
            if let Some(worker) = &off_worker {
                let still_subscribed = handlers
                    .pairs::<Value, Value>()
                    .filter_map(|pair| pair.ok())
                    .any(|(_, value)| {
                        value
                            .as_table()
                            .and_then(|entry| entry.get::<String>("channel").ok())
                            .is_some_and(|other| other == channel)
                    });
                if !still_subscribed {
                    worker.events.unsubscribe(worker.worker_id, channel);
                }
            }
            Ok(true)
        })
        .map_err(mlua_to_nota)?;
    set(t.set("off", off), lua)?;

    Ok(t)
}

pub(crate) fn dispatch_event(
    lua: &Lua,
    channel: &str,
    payload: &serde_json::Value,
) -> Result<(), NotaError> {
    let handlers: Table = match lua.named_registry_value(EVENT_HANDLERS_REGISTRY) {
        Ok(handlers) => handlers,
        Err(_) => return Ok(()),
    };
    let mut callbacks = Vec::new();
    for pair in handlers.pairs::<Value, Value>() {
        let Ok((_, value)) = pair else {
            continue;
        };
        let Some(entry) = value.as_table() else {
            continue;
        };
        if entry.get::<String>("channel").ok().as_deref() != Some(channel) {
            continue;
        }
        if let Ok(callback) = entry.get::<mlua::Function>("callback") {
            callbacks.push(callback);
        }
    }

    let mut first_error = None;
    for callback in callbacks {
        let value = json_to_lua(lua, payload).map_err(mlua_to_nota)?;
        crate::lua::rearm_lua_execution_budget(lua)?;
        if let Err(error) = callback.call::<()>(value) {
            let rendered = format!("Event {channel} handler failed: {error}");
            crate::debug_log!("[nota] {rendered}");
            first_error.get_or_insert(rendered);
        }
    }
    match first_error {
        Some(error) => Err(NotaError::other(error)),
        None => Ok(()),
    }
}

fn validate_event_name(name: &str) -> mlua::Result<()> {
    if name.is_empty()
        || name.len() > 120
        || !name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || "-_/:".contains(ch))
    {
        return Err(mlua::Error::RuntimeError(
            "Event names may contain ASCII letters, digits, `-`, `_`, `/`, and `:`".to_owned(),
        ));
    }
    Ok(())
}

fn validate_channel(channel: &str) -> mlua::Result<()> {
    if channel.is_empty()
        || channel.len() > 160
        || !channel
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || "-_/:".contains(ch))
        || !(channel.starts_with("plugin:") || channel.starts_with("host:"))
    {
        return Err(mlua::Error::RuntimeError(
            "Event channels must begin with `plugin:` or `host:` and use ASCII letters, digits, `-`, `_`, `/`, and `:`"
                .to_owned(),
        ));
    }
    Ok(())
}

fn set(r: mlua::Result<()>, _lua: &Lua) -> Result<(), NotaError> {
    r.map_err(mlua_to_nota)
}

pub fn mlua_to_nota(e: mlua::Error) -> NotaError {
    NotaError::other(format!("Lua\u{ff1a}{e}"))
}

fn value_to_text(v: &Value) -> String {
    match v {
        Value::Nil => "nil".to_owned(),
        Value::Boolean(b) => b.to_string(),
        Value::Integer(i) => i.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => s.to_string_lossy().to_string(),
        other => format!("{other:?}"),
    }
}

pub fn lua_to_json(lua: &Lua, v: Value) -> mlua::Result<serde_json::Value> {
    Ok(match v {
        Value::Nil => serde_json::Value::Null,
        Value::Boolean(b) => serde_json::Value::Bool(b),
        Value::Integer(i) => serde_json::Value::Number(i.into()),
        Value::Number(n) => serde_json::Number::from_f64(n)
            .map(serde_json::Value::Number)
            .unwrap_or(serde_json::Value::Null),
        Value::String(s) => serde_json::Value::String(s.to_string_lossy().to_string()),
        Value::Table(t) => {
            let len = t.raw_len();
            if len > 0 {
                let mut arr = Vec::with_capacity(len);
                for i in 1..=len {
                    arr.push(lua_to_json(lua, t.raw_get(i)?)?);
                }
                serde_json::Value::Array(arr)
            } else {
                let mut map = serde_json::Map::new();
                for pair in t.pairs::<Value, Value>() {
                    let (k, val) = pair?;
                    if let Value::String(ks) = k {
                        map.insert(ks.to_string_lossy().to_string(), lua_to_json(lua, val)?);
                    }
                }
                serde_json::Value::Object(map)
            }
        }
        other => serde_json::Value::String(format!("{other:?}")),
    })
}

pub fn json_to_lua(lua: &Lua, v: &serde_json::Value) -> mlua::Result<Value> {
    Ok(match v {
        serde_json::Value::Null => Value::Nil,
        serde_json::Value::Bool(b) => Value::Boolean(*b),
        serde_json::Value::Number(n) => match n.as_i64() {
            Some(i) => Value::Integer(i),

            None => Value::Number(n.as_f64().unwrap_or(0.0)),
        },
        serde_json::Value::String(s) => Value::String(lua.create_string(s)?),
        serde_json::Value::Array(a) => {
            let t = lua.create_table()?;

            for (i, item) in a.iter().enumerate() {
                t.raw_set(i + 1, json_to_lua(lua, item)?)?;
            }
            Value::Table(t)
        }
        serde_json::Value::Object(o) => {
            let t = lua.create_table()?;
            for (k, val) in o {
                t.raw_set(k.as_str(), json_to_lua(lua, val)?)?;
            }
            Value::Table(t)
        }
    })
}

const UI_CAPABILITIES: [Capability; 4] = [
    Capability::UiNotify,
    Capability::UiPanel,
    Capability::UiMenu,
    Capability::UiOpenUrl,
];

fn install_ui_table(manifest: &Manifest) -> bool {
    UI_CAPABILITIES.iter().any(|c| manifest.has(*c))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn capability_name(c: Capability) -> String {
        serde_json::to_value(c)
            .unwrap()
            .as_str()
            .unwrap()
            .to_owned()
    }

    fn create_manifest(name_2: &str, can_inner: &[Capability]) -> Manifest {
        let dir = std::env::temp_dir().join(format!("nota-api-test-{name_2}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let caps = can_inner
            .iter()
            .map(|c| format!("\"{}\"", capability_name(*c)))
            .collect::<Vec<_>>()
            .join(", ");
        std::fs::write(
            dir.join("plugin.toml"),
            format!(



                "[plugin]\nid = \"nota.{name_2}\"\nname = \"T\"\napi = \"{api_version}\"\ncapabilities = [{caps}]\n",
                api_version = NOTA_PLUGIN_API_VERSION
            ),
        )
        .unwrap();
        Manifest::load(&dir.join("plugin.toml")).unwrap()
    }

    #[test]
    fn ui_capabilities_install_nota_ui() {
        for (i, c) in UI_CAPABILITIES.iter().enumerate() {
            let m = create_manifest(&format!("u{i}"), &[*c]);
            assert!(
                install_ui_table(&m),
                "只申请 `{}` 也应该装出 nota.ui —— 漏了它，拓展会拿到 nil 并报 \
                 `attempt to index a nil value`（BUG-8）",
                capability_name(*c)
            );
        }
    }

    #[test]
    fn non_ui_capabilities_skip_nota_ui() {
        let m = create_manifest("empty", &[Capability::ProcessGit, Capability::DocumentRead]);
        assert!(
            !install_ui_table(&m),
            "没申请任何 ui.* 的拓展不该拿到 nota.ui"
        );
    }

    #[test]
    fn capability_table_matches_ui_source() {
        let src = include_str!("ui.rs");
        let is_record = src.matches("manifest.has(Capability::Ui").count();
        assert_eq!(
            is_record,
            UI_CAPABILITIES.len(),
            "`ui.rs` 里有 {is_record} 处 `manifest.has(Capability::Ui…)`，\
             而 `UI能力` 只有 {} 项。两处必须一一对应：往 `UI能力` 补上缺的那一项，\
             并在 `api/mod.rs` 的表装配里也带上它——漏一项 = 那条能力形同虚设（BUG-8）",
            UI_CAPABILITIES.len()
        );
    }

    #[test]
    fn capability_names_round_trip() {
        for c in UI_CAPABILITIES {
            let name = capability_name(c);
            assert_eq!(
                Capability::parse(&name).unwrap(),
                c,
                "`{name}` 这个名字 `parse()` 认，但认回来的不是同一个变体"
            );
        }
    }
}
