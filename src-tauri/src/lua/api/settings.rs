use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use mlua::{Lua, Table, Value};

use super::mlua_to_nota;
use crate::error::{NotaError, Result as NotaResult};
use crate::paths;

pub fn build(lua: &Lua, plugin_id: &str) -> NotaResult<Table> {
    let store_out = load_plugin_storage(plugin_id)?;

    let t = lua.create_table().map_err(mlua_to_nota)?;

    let s = store_out.clone();
    let get = lua
        .create_function(move |lua, key: String| {
            let values = s.lock().map_err(lock_broken)?;
            match values.values.get(&key) {
                Some(v) => toml_convert_lua(lua, v),
                None => Ok(Value::Nil),
            }
        })
        .map_err(mlua_to_nota)?;
    t.set("get", get).map_err(mlua_to_nota)?;

    let s = store_out.clone();
    let set = lua
        .create_function(move |_, (key, value): (String, Value)| {
            validate_lua_key(&key)?;
            let toml_value = value_convert_toml(&value)?;

            let mut values = s.lock().map_err(lock_broken)?;
            match toml_value {
                Some(v) => {
                    values.values.insert(key, v);
                }

                None => {
                    if values.values.remove(&key).is_none() {
                        return Ok(());
                    }
                }
            }

            write_storage_file(&values.path, &values.values).map_err(super::lua_err)
        })
        .map_err(mlua_to_nota)?;
    t.set("set", set).map_err(mlua_to_nota)?;

    let s = store_out.clone();
    let all = lua
        .create_function(move |lua, ()| {
            let values = s.lock().map_err(lock_broken)?;
            let out = lua.create_table()?;
            for (k, v) in &values.values {
                out.set(k.as_str(), toml_convert_lua(lua, v)?)?;
            }
            Ok(out)
        })
        .map_err(mlua_to_nota)?;
    t.set("all", all).map_err(mlua_to_nota)?;

    Ok(t)
}

fn lock_broken<E: std::fmt::Display>(e: E) -> mlua::Error {
    mlua::Error::RuntimeError(lock_package_error(e))
}

fn lock_package_error<E: std::fmt::Display>(e: E) -> String {
    format!("Extension settings state is invalid: {e}")
}

struct StorageState {
    path: PathBuf,
    values: BTreeMap<String, toml::Value>,
}

fn extension_storage_table() -> &'static Mutex<HashMap<String, Arc<Mutex<StorageState>>>> {
    static STORAGE_TABLE: OnceLock<Mutex<HashMap<String, Arc<Mutex<StorageState>>>>> =
        OnceLock::new();
    STORAGE_TABLE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn load_plugin_storage(plugin_id: &str) -> NotaResult<Arc<Mutex<StorageState>>> {
    let path = paths::plugin_settings_file(plugin_id)?;

    let storage = {
        let mut storage_table = extension_storage_table().lock().unwrap();
        storage_table
            .entry(plugin_id.to_owned())
            .or_insert_with(|| {
                Arc::new(Mutex::new(StorageState {
                    values: BTreeMap::new(),
                    path: path.clone(),
                }))
            })
            .clone()
    };

    {
        let mut s = storage
            .lock()
            .map_err(|e| NotaError::other(lock_package_error(e)))?;
        s.values = read_storage_file(&s.path);
    }
    Ok(storage)
}

pub fn write_plugin_setting(plugin_id: &str, key: &str, value: toml::Value) -> NotaResult<()> {
    let storage = load_plugin_storage(plugin_id)?;
    write_setting(&storage, key, value)
}

fn write_setting(
    storage: &Arc<Mutex<StorageState>>,
    key: &str,
    value: toml::Value,
) -> NotaResult<()> {
    validate_storage_key(key).map_err(NotaError::other)?;
    let mut s = storage
        .lock()
        .map_err(|e| NotaError::other(lock_package_error(e)))?;

    if s.values.get(key).is_some_and(|old| *old == value) {
        return Ok(());
    }
    s.values.insert(key.to_owned(), value);

    write_storage_file(&s.path, &s.values)
}

pub fn read_all_plugin_settings(plugin_id: &str) -> BTreeMap<String, toml::Value> {
    let Ok(storage) = load_plugin_storage(plugin_id) else {
        return BTreeMap::new();
    };

    let out = match storage.lock() {
        Ok(s) => s.values.clone(),
        Err(e) => {
            crate::debug_log!(
                "[nota] plugin settings state poisoned: {}",
                lock_package_error(e)
            );
            BTreeMap::new()
        }
    };
    out
}

fn read_storage_file(path: &Path) -> BTreeMap<String, toml::Value> {
    let Ok(text) = std::fs::read_to_string(path) else {
        return BTreeMap::new();
    };
    match toml::from_str::<BTreeMap<String, toml::Value>>(&text) {
        Ok(m) => m,
        Err(e) => {
            crate::debug_log!(
                "[nota] plugin settings file unreadable; using empty state: {}: {e}",
                path.display()
            );
            BTreeMap::new()
        }
    }
}

const FILE_HEADER: &str = "\
# Nota extension settings.
# Edit this file directly; changes take effect after saving.
# It may contain plaintext secrets. Keep this file private.
";

fn write_storage_file(path: &Path, values: &BTreeMap<String, toml::Value>) -> NotaResult<()> {
    if let Some(dir) = path.parent() {
        paths::ensure_dir(dir)?;
        set_private_directory_permissions(dir);
    }

    let body = toml::to_string(values)
        .map_err(|e| NotaError::other(format!("Could not serialize extension settings: {e}")))?;
    let text = format!("{FILE_HEADER}{body}");

    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;

        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)
            .map_err(|source| NotaError::Write {
                path: path.to_path_buf(),
                source,
            })?;
        f.write_all(text.as_bytes())
            .map_err(|source| NotaError::Write {
                path: path.to_path_buf(),
                source,
            })?;
        return Ok(());
    }

    #[cfg(not(unix))]
    std::fs::write(path, text).map_err(|source| NotaError::Write {
        path: path.to_path_buf(),
        source,
    })
}

#[cfg(unix)]
fn set_private_directory_permissions(dir: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
}

#[cfg(not(unix))]
fn set_private_directory_permissions(_dir: &Path) {}

fn validate_storage_key(key: &str) -> std::result::Result<(), String> {
    if key.is_empty() {
        return Err("The setting key cannot be empty".to_owned());
    }
    if !key
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
    {
        return Err(format!(
            "Invalid setting key `{key}`; use ASCII letters, digits, `-`, and `_`"
        ));
    }
    Ok(())
}

fn validate_lua_key(key: &str) -> mlua::Result<()> {
    validate_storage_key(key).map_err(mlua::Error::RuntimeError)
}

fn value_convert_toml(v: &Value) -> mlua::Result<Option<toml::Value>> {
    Ok(match v {
        Value::Nil => None,
        Value::Boolean(b) => Some(toml::Value::Boolean(*b)),
        Value::Integer(i) => Some(toml::Value::Integer(*i)),
        Value::Number(n) => Some(toml::Value::Float(*n)),
        Value::String(s) => Some(toml::Value::String(s.to_string_lossy().to_string())),
        other => {
            return Err(mlua::Error::RuntimeError(format!(
                "Extension settings support strings, numbers, and booleans, not {}; serialize structured data as text",
                kind_line_name(other)
            )))
        }
    })
}

fn toml_convert_lua(lua: &Lua, v: &toml::Value) -> mlua::Result<Value> {
    Ok(match v {
        toml::Value::String(s) => Value::String(lua.create_string(s)?),
        toml::Value::Integer(i) => Value::Integer(*i),
        toml::Value::Float(f) => Value::Number(*f),
        toml::Value::Boolean(b) => Value::Boolean(*b),

        other => Value::String(lua.create_string(other.to_string())?),
    })
}

fn kind_line_name(v: &Value) -> &'static str {
    match v {
        Value::Table(_) => "table",
        Value::Function(_) => "function",
        Value::Thread(_) => "coroutine",
        Value::UserData(_) | Value::LightUserData(_) => "host object",
        _ => "this type",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_directory(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("nota-settings-test-{name}"));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn writes_and_reads_toml() {
        let path = temp_directory("roundtrip").join("t.toml");
        let mut values = BTreeMap::new();
        values.insert("api_key".to_owned(), toml::Value::String("sk-1".to_owned()));
        values.insert("model".to_owned(), toml::Value::String("x".to_owned()));
        values.insert("max_tokens".to_owned(), toml::Value::Integer(4096));

        write_storage_file(&path, &values).unwrap();

        let read_return = read_storage_file(&path);
        assert_eq!(
            read_return["api_key"],
            toml::Value::String("sk-1".to_owned())
        );
        assert_eq!(read_return["max_tokens"], toml::Value::Integer(4096));
        assert_eq!(read_return.len(), 3);
    }

    #[test]
    fn settings_file_contains_header() {
        let path = temp_directory("header").join("t.toml");
        write_storage_file(&path, &BTreeMap::new()).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(
            text.starts_with("# Nota extension settings."),
            "missing file header: {text}"
        );
        assert!(read_storage_file(&path).is_empty());
    }

    #[test]
    #[cfg(unix)]
    fn settings_file_is_0600() {
        use std::os::unix::fs::PermissionsExt;
        let path = temp_directory("mode").join("t.toml");
        write_storage_file(&path, &BTreeMap::new()).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "拓展设置文件权限成了 {mode:o}，里面可能有密钥");

        write_storage_file(&path, &BTreeMap::new()).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "第二次写之后权限变成了 {mode:o}");
    }

    #[test]
    fn malformed_extension_settings_fall_back_to_empty() {
        let dir = temp_directory("broken");
        let path = dir.join("t.toml");
        std::fs::write(&path, "这不是 = = toml").unwrap();
        assert!(
            read_storage_file(&path).is_empty(),
            "a malformed settings file should be treated as empty without failing the extension"
        );
    }

    #[test]
    fn validates_setting_keys() {
        assert!(validate_storage_key("api_key").is_ok());
        assert!(validate_storage_key("max-tokens2").is_ok());
        let err = validate_storage_key("a.b").unwrap_err().to_string();
        assert!(
            err.contains("Invalid setting key"),
            "unexpected error: {err}"
        );
        assert!(
            validate_storage_key("").is_err(),
            "an empty key must be rejected"
        );
        assert!(
            validate_storage_key("模型").is_err(),
            "non-ASCII setting keys must be rejected"
        );
    }

    #[test]
    fn converts_scalar_toml_values() {
        let lua = Lua::new();
        assert!(
            value_convert_toml(&Value::Nil).unwrap().is_none(),
            "nil = 删掉这个键"
        );
        assert!(value_convert_toml(&Value::Boolean(true)).unwrap().is_some());
        assert!(value_convert_toml(&Value::Integer(1)).unwrap().is_some());
        assert!(value_convert_toml(&Value::Number(1.5)).unwrap().is_some());
        assert!(
            value_convert_toml(&Value::String(lua.create_string("x").unwrap()))
                .unwrap()
                .is_some()
        );

        let t = lua.create_table().unwrap();
        let err = value_convert_toml(&Value::Table(t))
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("support strings, numbers, and booleans"),
            "expected a table rejection, got: {err}"
        );
    }

    #[test]
    fn arrays_are_exposed_as_text() {
        let lua = Lua::new();
        let arr = toml::Value::Array(vec![toml::Value::Integer(1)]);
        let v = toml_convert_lua(&lua, &arr).unwrap();
        assert!(
            !v.is_nil(),
            "复合值读回来变成了 nil，拓展会把用户的设置覆盖掉"
        );
        assert!(matches!(v, Value::String(_)), "该给它一串文本");
    }

    fn one(name: &str) -> (Arc<Mutex<StorageState>>, PathBuf) {
        let path = temp_directory(name).join("t.toml");
        let storage = Arc::new(Mutex::new(StorageState {
            values: read_storage_file(&path),
            path: path.clone(),
        }));
        (storage, path)
    }

    #[test]
    fn host_write_updates_memory_and_disk() {
        let (storage, path) = one("hostwrite");

        write_setting(&storage, "window_seconds", toml::Value::Integer(5)).unwrap();

        let inner_store = storage.lock().unwrap();
        assert_eq!(
            inner_store.values["window_seconds"],
            toml::Value::Integer(5)
        );
        drop(inner_store);

        assert_eq!(
            read_storage_file(&path)["window_seconds"],
            toml::Value::Integer(5),
            "宿主写完了盘上却没有（重启就没了）"
        );
    }

    #[test]
    fn host_write_ignores_stale_disk_changes() {
        let (storage, path) = one("nowrite");
        write_setting(&storage, "window_seconds", toml::Value::Integer(5)).unwrap();

        std::fs::write(&path, "window_seconds = 7\n").unwrap();
        write_setting(&storage, "window_seconds", toml::Value::Integer(5)).unwrap();

        assert_eq!(
            read_storage_file(&path)["window_seconds"],
            toml::Value::Integer(7),
            "值没变却又写了一次盘"
        );

        write_setting(&storage, "window_seconds", toml::Value::Integer(9)).unwrap();
        assert_eq!(
            read_storage_file(&path)["window_seconds"],
            toml::Value::Integer(9)
        );
    }

    #[test]
    fn rejects_invalid_setting_keys_from_lua() {
        let (storage, _) = one("badkey");
        let err = write_setting(&storage, "a.b", toml::Value::Integer(1))
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("Invalid setting key"),
            "unexpected error: {err}"
        );
    }

    #[test]
    #[cfg(unix)]
    fn settings_file_permissions_are_0600() {
        use std::os::unix::fs::PermissionsExt;
        let (storage, path) = one("hostmode");
        write_setting(&storage, "window_seconds", toml::Value::Integer(5)).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "权限成了 {mode:o}");
    }
}
