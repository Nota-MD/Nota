use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use mlua::{Lua, Table, Value};
use serde_json::{Map, Value as JsonValue};

use super::{json_to_lua, lua_to_json, mlua_to_nota};
use crate::error::{NotaError, Result as NotaResult};
use crate::paths;

const MAX_STORAGE_BYTES: usize = 1024 * 1024;
const MAX_KEY_BYTES: usize = 64;

struct StorageState {
    path: PathBuf,
    values: Map<String, JsonValue>,
}

fn storage_table() -> &'static Mutex<HashMap<String, Arc<Mutex<StorageState>>>> {
    static STORAGE: OnceLock<Mutex<HashMap<String, Arc<Mutex<StorageState>>>>> =
        OnceLock::new();
    STORAGE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn build(lua: &Lua, plugin_id: &str) -> NotaResult<Table> {
    let path = paths::plugin_data_dir(plugin_id)?.join("storage.json");
    install(lua, path, plugin_id)
}

fn install(lua: &Lua, path: PathBuf, plugin_id: &str) -> NotaResult<Table> {
    let storage = load_storage(plugin_id, path)?;
    let table = lua.create_table().map_err(mlua_to_nota)?;

    let store = storage.clone();
    let get = lua
        .create_function(move |lua, (key, fallback): (String, Option<Value>)| {
            validate_key(&key)?;
            let state = store.lock().map_err(lock_error)?;
            let Some(value) = state.values.get(&key) else {
                return Ok(fallback.unwrap_or(Value::Nil));
            };
            json_to_lua(lua, value)
        })
        .map_err(mlua_to_nota)?;
    table.set("get", get).map_err(mlua_to_nota)?;

    let store = storage.clone();
    let set = lua
        .create_function(move |lua, (key, value): (String, Value)| {
            validate_key(&key)?;
            let value = lua_to_json(lua, value)?;
            let mut state = store.lock().map_err(lock_error)?;
            if state.values.get(&key) == Some(&value) {
                return Ok(true);
            }
            let previous = state.values.insert(key.clone(), value);
            match write_storage(&state.path, &state.values) {
                Ok(()) => Ok(true),
                Err(error) => {
                    if let Some(old) = previous {
                        state.values.insert(key, old);
                    } else {
                        state.values.remove(&key);
                    }
                    Err(super::lua_err(error))
                }
            }
        })
        .map_err(mlua_to_nota)?;
    table.set("set", set).map_err(mlua_to_nota)?;

    let store = storage.clone();
    let delete = lua
        .create_function(move |_, key: String| {
            validate_key(&key)?;
            let mut state = store.lock().map_err(lock_error)?;
            let Some(previous) = state.values.remove(&key) else {
                return Ok(false);
            };
            if let Err(error) = write_storage(&state.path, &state.values) {
                state.values.insert(key, previous);
                return Err(super::lua_err(error));
            }
            Ok(true)
        })
        .map_err(mlua_to_nota)?;
    table.set("delete", delete).map_err(mlua_to_nota)?;

    let store = storage;
    let clear = lua
        .create_function(move |_, ()| {
            let mut state = store.lock().map_err(lock_error)?;
            if state.values.is_empty() {
                return Ok(false);
            }
            let previous = std::mem::take(&mut state.values);
            if let Err(error) = write_storage(&state.path, &state.values) {
                state.values = previous;
                return Err(super::lua_err(error));
            }
            Ok(true)
        })
        .map_err(mlua_to_nota)?;
    table.set("clear", clear).map_err(mlua_to_nota)?;

    Ok(table)
}

fn load_storage(plugin_id: &str, path: PathBuf) -> NotaResult<Arc<Mutex<StorageState>>> {
    let existing = storage_table()
        .lock()
        .unwrap()
        .get(plugin_id)
        .cloned();
    if let Some(existing) = existing {
        return Ok(existing);
    }
    let values = read_storage(&path)?;
    let state = Arc::new(Mutex::new(StorageState { path, values }));
    let mut table = storage_table().lock().unwrap();
    Ok(table
        .entry(plugin_id.to_owned())
        .or_insert_with(|| state)
        .clone())
}

fn read_storage(path: &Path) -> NotaResult<Map<String, JsonValue>> {
    let metadata = match std::fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Map::new()),
        Err(source) => {
            return Err(NotaError::Read {
                path: path.to_path_buf(),
                source,
            })
        }
    };
    if metadata.len() > MAX_STORAGE_BYTES as u64 {
        return Err(NotaError::other(format!(
            "Extension storage {} is {} bytes, above the {MAX_STORAGE_BYTES} byte limit",
            path.display(),
            metadata.len()
        )));
    }
    let text = std::fs::read_to_string(path).map_err(|source| NotaError::Read {
        path: path.to_path_buf(),
        source,
    })?;
    if text.trim().is_empty() {
        return Ok(Map::new());
    }
    let value: JsonValue = serde_json::from_str(&text).map_err(|error| {
        NotaError::other(format!(
            "Extension storage {} is not valid JSON: {error}",
            path.display()
        ))
    })?;
    match value {
        JsonValue::Object(values) => Ok(values),
        _ => Err(NotaError::other(format!(
            "Extension storage {} must contain a JSON object",
            path.display()
        ))),
    }
}

fn write_storage(path: &Path, values: &Map<String, JsonValue>) -> NotaResult<()> {
    if let Some(dir) = path.parent() {
        paths::ensure_dir(dir)?;
        set_private_dir(dir);
    }
    let text = serde_json::to_vec(values)
        .map_err(|error| NotaError::other(format!("Could not encode extension storage: {error}")))?;
    if text.len() > MAX_STORAGE_BYTES {
        return Err(NotaError::other(format!(
            "Extension storage is {} bytes, above the {MAX_STORAGE_BYTES} byte limit",
            text.len()
        )));
    }
    let temp = path.with_extension("json.tmp");
    let mut file = private_file(&temp).map_err(|source| NotaError::Write {
        path: temp.clone(),
        source,
    })?;
    file.write_all(&text)
        .map_err(|source| NotaError::Write {
            path: temp.clone(),
            source,
        })?;
    file.sync_all().map_err(|source| NotaError::Write {
        path: temp.clone(),
        source,
    })?;
    drop(file);
    std::fs::rename(&temp, path).map_err(|source| NotaError::Write {
        path: path.to_path_buf(),
        source,
    })
}

#[cfg(unix)]
fn private_file(path: &Path) -> std::io::Result<std::fs::File> {
    use std::os::unix::fs::OpenOptionsExt;
    std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
}

#[cfg(not(unix))]
fn private_file(path: &Path) -> std::io::Result<std::fs::File> {
    std::fs::File::create(path)
}

#[cfg(unix)]
fn set_private_dir(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700));
}

#[cfg(not(unix))]
fn set_private_dir(_path: &Path) {}

fn validate_key(key: &str) -> mlua::Result<()> {
    if key.is_empty() || key.len() > MAX_KEY_BYTES {
        return Err(mlua::Error::RuntimeError(format!(
            "Storage keys must contain 1-{MAX_KEY_BYTES} characters"
        )));
    }
    if !key
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | '_'))
    {
        return Err(mlua::Error::RuntimeError(format!(
            "Invalid storage key `{key}`; use ASCII letters, digits, `.`, `-`, and `_`"
        )));
    }
    Ok(())
}

fn lock_error<E: std::fmt::Display>(error: E) -> mlua::Error {
    mlua::Error::RuntimeError(format!("Extension storage state is invalid: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("nota-storage-{name}-{}.json", std::process::id()))
    }

    #[test]
    fn nested_json_round_trips_and_survives_reload() {
        let path = temp_path("roundtrip");
        {
            let lua = Lua::new();
            let table = install(&lua, path.clone(), "test-roundtrip").unwrap();
            let set: mlua::Function = table.get("set").unwrap();
            let value = lua
                .load("return {count = 2, tags = {'a', 'b'}}")
                .eval::<Value>()
                .unwrap();
            set.call::<()>(("state", value)).unwrap();
        }
        let values = read_storage(&path).unwrap();
        assert_eq!(values["state"]["count"], 2);
        assert_eq!(values["state"]["tags"][1], "b");
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn rejects_unsafe_keys() {
        assert!(validate_key("state.current").is_ok());
        for key in ["", "../state", "a/b", "nota state"] {
            assert!(validate_key(key).is_err());
        }
    }
}
