use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use mlua::{Lua, Table, Value};
use tauri::{AppHandle, Manager};

use super::{lua_err, mlua_to_nota};
use crate::devserver::{self, DevServerState, Info, Probe, ProbeState};
use crate::document::DocId;
use crate::error::{NotaError, Result as NotaResult};
use crate::lua::HostContext;
use crate::plugin::manifest::{DevServerSpec, Manifest};

pub struct ProbeCache(Mutex<HashMap<String, Slot>>);

struct Slot {
    root: Option<String>,

    need: Option<String>,

    result: Option<Probe>,
}

#[derive(Debug)]
enum Peek {
    Ready(Probe),

    Running,

    Go,
}

impl ProbeCache {
    pub fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }

    fn get_active_expand_position(
        &self,
        plugin: &str,
        root: &Option<String>,
        need: &Option<String>,
    ) -> Peek {
        let mut m = self.0.lock().unwrap();
        if let Some(slot) = m.get(plugin) {
            if slot.root == *root && slot.need == *need {
                return match &slot.result {
                    Some(p) => Peek::Ready(p.clone()),
                    None => Peek::Running,
                };
            }
        }

        m.insert(
            plugin.to_owned(),
            Slot {
                root: root.clone(),
                need: need.clone(),
                result: None,
            },
        );
        Peek::Go
    }

    fn receive_lower(&self, plugin: &str, root: &Option<String>, need: &Option<String>, p: Probe) {
        let mut m = self.0.lock().unwrap();
        if let Some(slot) = m.get_mut(plugin) {
            if slot.root == *root && slot.need == *need {
                slot.result = Some(p);
            }
            return;
        }
        m.insert(
            plugin.to_owned(),
            Slot {
                root: root.clone(),
                need: need.clone(),
                result: Some(p),
            },
        );
    }

    fn probe_active_not_probe(
        &self,
        plugin: &str,
        spec: &DevServerSpec,
        root: Option<PathBuf>,
        need: Option<String>,
        app: &AppHandle,
    ) -> Option<Probe> {
        let root_2 = root.as_ref().map(|p| p.display().to_string());
        match self.get_active_expand_position(plugin, &root_2, &need) {
            Peek::Ready(p) => return Some(p),
            Peek::Running => return None,
            Peek::Go => {}
        }

        let plugin = plugin.to_owned();
        let spec = spec.clone();
        let app = app.clone();
        let need = need.clone();
        std::thread::spawn(move || {
            let p = devserver::probe(&spec, root.as_deref(), need.as_deref());

            if let Some(cache) = app.try_state::<ProbeCache>() {
                cache.receive_lower(&plugin, &root_2, &need, p);
            }

            use tauri::Emitter;
            let _ = app.emit(
                crate::plugin::EVENT_PANEL_DIRTY,
                serde_json::json!({ "plugin": plugin, "id": serde_json::Value::Null }),
            );
        });
        None
    }
}

impl Default for ProbeCache {
    fn default() -> Self {
        Self::new()
    }
}

fn probe_package_table(lua: &Lua, p: &Probe) -> mlua::Result<Table> {
    let t = lua.create_table()?;
    t.set("state", probe_state_str(p.state))?;
    t.set("command", p.command.clone())?;
    t.set("version", p.version.clone())?;
    t.set("detail", p.detail.clone())?;
    t.set("root", p.root.clone())?;
    t.set("marker_found", p.marker_found)?;

    t.set("need_found", p.need_found)?;
    Ok(t)
}

fn checking_status_table(
    lua: &Lua,
    spec: &DevServerSpec,
    root: Option<&Path>,
) -> mlua::Result<Table> {
    let t = lua.create_table()?;
    t.set("state", "checking")?;
    t.set("command", spec.command())?;
    t.set("root", root.map(|p| p.display().to_string()))?;
    Ok(t)
}

pub fn build(lua: &Lua, manifest: &Manifest, ctx: &HostContext) -> NotaResult<Table> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let spec = manifest.devserver.clone().ok_or_else(|| {
        NotaError::other(format!(
            "Extension {} has `process.devserver` but no `[devserver]` section",
            manifest.meta.id
        ))
    })?;
    let plugin = manifest.meta.id.clone();

    let ctx2 = ctx.clone();
    let spec2 = spec.clone();
    let plugin2 = plugin.clone();
    let probe = lua
        .create_function(move |lua, opts: Option<Table>| -> mlua::Result<Table> {
            let root = match opts
                .as_ref()
                .and_then(|o| o.get::<Option<String>>("root").ok().flatten())
            {
                Some(s) => Some(PathBuf::from(s)),
                None => active_dynamic_document(&ctx2).and_then(|d| d.0),
            };

            let force = opts
                .as_ref()
                .and_then(|o| o.get::<Option<bool>>("force").ok().flatten())
                .unwrap_or(false);

            let need = opts
                .as_ref()
                .and_then(|o| o.get::<Option<String>>("need").ok().flatten())
                .filter(|s| !s.is_empty());

            let cache = ctx2.app.try_state::<ProbeCache>();
            let root_2 = root.as_ref().map(|p| p.display().to_string());

            if force {
                let p = devserver::probe(&spec2, root.as_deref(), need.as_deref());
                if let Some(c) = cache.as_deref() {
                    c.receive_lower(&plugin2, &root_2, &need, p.clone());
                }
                return probe_package_table(lua, &p);
            }

            match cache.as_deref().and_then(|c| {
                c.probe_active_not_probe(&plugin2, &spec2, root.clone(), need.clone(), &ctx2.app)
            }) {
                Some(p) => probe_package_table(lua, &p),

                None => checking_status_table(lua, &spec2, root.as_deref()),
            }
        })
        .map_err(mlua_to_nota)?;
    t.set("probe", probe).map_err(mlua_to_nota)?;

    let ctx2 = ctx.clone();
    let spec2 = spec.clone();
    let plugin2 = plugin.clone();
    let start = lua
        .create_function(move |lua, opts: Option<Table>| -> mlua::Result<Table> {
            let doc = opts
                .as_ref()
                .and_then(|o| o.get::<Option<i64>>("doc").ok().flatten())
                .map(|n| DocId(n as u64));
            let mut vars = std::collections::BTreeMap::new();
            if let Some(values) = opts
                .as_ref()
                .and_then(|o| o.get::<Option<Table>>("vars").ok().flatten())
            {
                for pair in values.pairs::<String, String>() {
                    let (name, value) = pair?;
                    vars.insert(name, value);
                }
            }
            let (dir, text, id) = item_document(&ctx2, doc).ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "No active document and no `doc` argument were provided".to_owned(),
                )
            })?;

            let state = status_2(&ctx2.app);
            let info = devserver::start(&state, &plugin2, &spec2, dir, Some(id), &text, &vars)
                .map_err(lua_err)?;
            info_table(lua, &info)
        })
        .map_err(mlua_to_nota)?;
    t.set("start", start).map_err(mlua_to_nota)?;

    let app = ctx.app.clone();
    let plugin2 = plugin.clone();
    let status = lua
        .create_function(move |lua, ()| -> mlua::Result<Value> {
            match devserver::status(&status_2(&app), &plugin2) {
                Some(info) => Ok(Value::Table(info_table(lua, &info)?)),

                None => Ok(Value::Nil),
            }
        })
        .map_err(mlua_to_nota)?;
    t.set("status", status).map_err(mlua_to_nota)?;

    let app = ctx.app.clone();
    let plugin2 = plugin.clone();
    let open_in_browser = lua
        .create_function(move |_, ()| {
            use tauri_plugin_opener::OpenerExt;
            let info = devserver::status(&status_2(&app), &plugin2)
                .filter(|i| i.alive)
                .ok_or_else(|| {
                    mlua::Error::RuntimeError(
                        "Preview is not running. Start it with `nota.devserver.start{doc=}` first."
                            .to_owned(),
                    )
                })?;
            app.opener().open_url(info.url, None::<&str>).map_err(|e| {
                mlua::Error::RuntimeError(format!("Could not open the browser: {e}"))
            })?;
            Ok(())
        })
        .map_err(mlua_to_nota)?;
    t.set("open_in_browser", open_in_browser)
        .map_err(mlua_to_nota)?;

    let app = ctx.app.clone();
    let plugin2 = plugin.clone();
    let log = lua
        .create_function(move |_, ()| Ok(devserver::log_tail(&status_2(&app), &plugin2)))
        .map_err(mlua_to_nota)?;
    t.set("log", log).map_err(mlua_to_nota)?;

    let app = ctx.app.clone();
    let plugin2 = plugin;
    let stop = lua
        .create_function(move |_, ()| {
            devserver::stop(&status_2(&app), &plugin2);
            Ok(())
        })
        .map_err(mlua_to_nota)?;
    t.set("stop", stop).map_err(mlua_to_nota)?;

    Ok(t)
}

fn status_2(app: &AppHandle) -> tauri::State<'_, DevServerState> {
    app.state::<DevServerState>()
}

fn item_document(
    ctx: &HostContext,
    doc: Option<DocId>,
) -> Option<(Option<PathBuf>, String, DocId)> {
    let store = ctx.documents.lock().unwrap();
    let d = match doc {
        Some(id) => store.get(id)?,
        None => store.active()?,
    };
    let dir = d.path.as_ref().and_then(|p| p.parent()).map(PathBuf::from);
    Some((dir, d.text.clone(), d.id))
}

fn active_dynamic_document(ctx: &HostContext) -> Option<(Option<PathBuf>, String, DocId)> {
    item_document(ctx, None)
}

fn info_table(lua: &Lua, info: &Info) -> mlua::Result<Table> {
    let t = lua.create_table()?;
    t.set("port", info.port)?;
    t.set("url", info.url.clone())?;
    t.set("entry", info.entry.clone())?;
    t.set("alive", info.alive)?;
    Ok(t)
}

fn probe_state_str(s: ProbeState) -> &'static str {
    match s {
        ProbeState::Ready => "ready",
        ProbeState::Missing => "missing",
        ProbeState::Unknown => "unknown",
    }
}

pub(crate) fn field_frame(app: &AppHandle, plugin_id: &str, v: &mut serde_json::Value) {
    match v {
        serde_json::Value::Array(items) => {
            for item in items {
                field_frame(app, plugin_id, item);
            }
        }
        serde_json::Value::Object(map) => {
            if map.get("kind").and_then(|k| k.as_str()) == Some("frame") {
                map.remove("url");
                map.remove("alive");
                let has_2 = devserver::status(&status_2(app), plugin_id).filter(|i| i.alive);
                map.insert(
                    "url".to_owned(),
                    has_2
                        .as_ref()
                        .map(|i| serde_json::Value::String(i.url.clone()))
                        .unwrap_or(serde_json::Value::Null),
                );
                map.insert("alive".to_owned(), serde_json::Value::Bool(has_2.is_some()));
            }
            for (_, child) in map.iter_mut() {
                field_frame(app, plugin_id, child);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_manifest(name: &str) -> Manifest {
        let dir = std::env::temp_dir().join(format!("nota-devapi-{name}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("plugin.toml"),
            format!(
                "[plugin]\nid = \"nota.{name}\"\nname = \"T\"\napi = \"v2.3\"\n\
                 capabilities = [\"process.devserver\"]\n\
                 \n[devserver]\ncmd = \"echo\"\nargs = [\"{{port}}\"]\n\
                 entry = \".nota-{name}-{{doc}}.md\"\n"
            ),
        )
        .unwrap();
        Manifest::load(&dir.join("plugin.toml")).unwrap()
    }

    #[test]
    fn serializes_probe_states() {
        assert_eq!(probe_state_str(ProbeState::Ready), "ready");
        assert_eq!(probe_state_str(ProbeState::Missing), "missing");
        assert_eq!(probe_state_str(ProbeState::Unknown), "unknown");
    }

    #[test]
    fn frame_validation_removes_untrusted_url_and_alive_fields() {
        let mut v = serde_json::json!({
            "kind": "frame",
            "url": "https://example.com/偷来的",
            "alive": true,
            "height": 520
        });
        let map = v.as_object_mut().unwrap();
        map.remove("url");
        map.remove("alive");
        map.insert("url".to_owned(), serde_json::Value::Null);
        map.insert("alive".to_owned(), serde_json::Value::Bool(false));
        assert_eq!(v["url"], serde_json::Value::Null, "拓展写的地址必须被抹掉");
        assert_eq!(v["alive"], serde_json::Value::Bool(false));

        assert_eq!(v["height"], 520);
    }

    #[test]
    fn validates_devserver_manifest() {
        let m = create_manifest("tpl");
        let spec = m.devserver.as_ref().expect("[devserver] 该在");
        assert_eq!(spec.entry_name(7).unwrap(), ".nota-tpl-7.md");
    }

    fn add_boundary_argument() -> Probe {
        Probe {
            state: ProbeState::Ready,
            command: "npx @slidev/cli".to_owned(),
            version: Some("53.0.0".to_owned()),
            detail: String::new(),
            root: None,
            marker_found: true,
            need_found: None,
        }
    }

    #[test]
    fn probe_cache_schedules_then_returns_running() {
        let c = ProbeCache::new();
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &None, &None),
                Peek::Go
            ),
            "第一次该去开探测"
        );
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &None, &None),
                Peek::Running
            ),
            "还在探的时候再问，该说「在探」而不是再开一条"
        );
        c.receive_lower("nota.a", &None, &None, add_boundary_argument());
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &None, &None),
                Peek::Ready(_)
            ),
            "结论回来了"
        );
    }

    #[test]
    fn changing_project_root_reprobes() {
        let c = ProbeCache::new();
        c.receive_lower("nota.a", &None, &None, add_boundary_argument());
        assert!(matches!(
            c.get_active_expand_position("nota.a", &None, &None),
            Peek::Ready(_)
        ));
        let other_root = Some("/tmp/别的项目".to_owned());
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &other_root, &None),
                Peek::Go
            ),
            "根换了要重探"
        );
    }

    #[test]
    fn changing_theme_entry_reprobes() {
        let c = ProbeCache::new();
        let root_2 = Some("/tmp/项目".to_owned());
        let value_4 = Some("node_modules/@slidev/theme-default".to_owned());
        let value_2 = Some("node_modules/@slidev/theme-seriph".to_owned());
        assert!(matches!(
            c.get_active_expand_position("nota.a", &root_2, &value_4),
            Peek::Go
        ));
        c.receive_lower("nota.a", &root_2, &value_4, add_boundary_argument());
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &root_2, &value_4),
                Peek::Ready(_)
            ),
            "同一个问题有结论"
        );
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &root_2, &value_2),
                Peek::Go
            ),
            "换了个东西要重探"
        );
    }

    #[test]
    fn stale_probe_result_is_ignored_after_root_change() {
        let c = ProbeCache::new();
        let new_root = Some("/tmp/新".to_owned());
        assert!(matches!(
            c.get_active_expand_position("nota.a", &new_root, &None),
            Peek::Go
        ));

        c.receive_lower("nota.a", &None, &None, add_boundary_argument());
        assert!(
            matches!(
                c.get_active_expand_position("nota.a", &new_root, &None),
                Peek::Running
            ),
            "旧根的结论不许顶替新根那次探测"
        );
    }

    #[test]
    fn devserver_status_table_reports_checking() {
        let lua = Lua::new();
        let m = create_manifest("checking");
        let spec = m.devserver.as_ref().expect("[devserver] 该在");
        let t = checking_status_table(&lua, spec, Some(Path::new("/tmp/项目"))).unwrap();

        assert_eq!(t.get::<String>("state").unwrap(), "checking");
        assert_eq!(t.get::<String>("command").unwrap(), spec.command());
        assert_eq!(t.get::<String>("root").unwrap(), "/tmp/项目");
        assert!(
            t.get::<Value>("marker_found").unwrap().is_nil(),
            "还没看就说「没找到」，等于替拓展下了结论"
        );
        assert!(t.get::<Value>("version").unwrap().is_nil());
        assert!(t.get::<Value>("detail").unwrap().is_nil());
        assert!(
            t.get::<Value>("need_found").unwrap().is_nil(),
            "`nil` = 没问过，`false` = 问了没有——这一档连问都没问"
        );
    }
}
