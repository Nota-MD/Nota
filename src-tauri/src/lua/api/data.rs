use std::path::{Path, PathBuf};

use mlua::{Lua, Table};

use super::mlua_to_nota;
use crate::error::{NotaError, Result as NotaResult};
use crate::paths;

const MAX_DATA_FILE_BYTES: u64 = 1024 * 1024;

pub fn build(lua: &Lua, plugin_id: &str) -> NotaResult<Table> {
    install_2(lua, &paths::plugin_data_dir(plugin_id)?)
}

fn install_2(lua: &Lua, directory_2: &Path) -> NotaResult<Table> {
    let directory_2 = directory_2.to_path_buf();
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let path_stream = paths::path_to_string(&directory_2)?;
    t.set("dir", path_stream).map_err(mlua_to_nota)?;

    let d = directory_2.clone();
    let read = lua
        .create_function(move |lua, name: String| {
            name_and_method(&name)?;
            match read_file_2(&d.join(&name)).map_err(super::lua_err)? {
                Some(text) => Ok(mlua::Value::String(lua.create_string(text)?)),
                None => Ok(mlua::Value::Nil),
            }
        })
        .map_err(mlua_to_nota)?;
    t.set("read", read).map_err(mlua_to_nota)?;

    let d = directory_2.clone();
    let write = lua
        .create_function(move |_, (name, text): (String, String)| {
            name_and_method(&name)?;
            large_small_and_method(&name, text.len() as u64)?;
            paths::ensure_dir(&d).map_err(super::lua_err)?;
            write_file_2(&d.join(&name), &text).map_err(super::lua_err)?;
            Ok(true)
        })
        .map_err(mlua_to_nota)?;
    t.set("write", write).map_err(mlua_to_nota)?;

    let d = directory_2.clone();
    let remove = lua
        .create_function(move |_, name: String| {
            name_and_method(&name)?;
            match std::fs::remove_file(d.join(&name)) {
                Ok(()) => Ok(true),

                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(true),
                Err(source) => Err(super::lua_err(NotaError::Write {
                    path: d.join(&name),
                    source,
                })),
            }
        })
        .map_err(mlua_to_nota)?;
    t.set("remove", remove).map_err(mlua_to_nota)?;

    Ok(t)
}

fn name_and_method(name: &str) -> mlua::Result<()> {
    if name.is_empty() {
        return Err(mlua::Error::RuntimeError(
            "The data file name cannot be empty".to_owned(),
        ));
    }
    if name.len() > 64 {
        return Err(mlua::Error::RuntimeError(format!(
            "Data file name `{name}` is too long (maximum 64 characters)"
        )));
    }
    if name == "." || name == ".." {
        return Err(mlua::Error::RuntimeError(format!(
            "Invalid data file name: `{name}`"
        )));
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(mlua::Error::RuntimeError(format!(
            "Invalid data file name `{name}`; use ASCII letters, digits, `.`, `-`, and `_`, with no path separators"
        )));
    }
    Ok(())
}

fn large_small_and_method(name: &str, bytes: u64) -> mlua::Result<()> {
    if bytes > MAX_DATA_FILE_BYTES {
        return Err(mlua::Error::RuntimeError(format!(
            "Could not write `{name}`: {bytes} bytes exceeds the {MAX_DATA_FILE_BYTES} byte limit"
        )));
    }
    Ok(())
}

fn read_file_2(path_3: &Path) -> NotaResult<Option<String>> {
    let metadata_2 = match std::fs::metadata(path_3) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(source) => {
            return Err(NotaError::Read {
                path: path_3.to_path_buf(),
                source,
            })
        }
    };
    if metadata_2.len() > MAX_DATA_FILE_BYTES {
        return Err(NotaError::other(format!(
            "Data file {} is {} bytes, above the {MAX_DATA_FILE_BYTES} byte read limit",
            path_3.display(),
            metadata_2.len()
        )));
    }
    let text = std::fs::read_to_string(path_3).map_err(|source| NotaError::Read {
        path: path_3.to_path_buf(),
        source,
    })?;
    Ok(Some(text))
}

fn write_file_2(path_3: &Path, text: &str) -> NotaResult<()> {
    let temp_2 = temp_path_2(path_3);

    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;

        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&temp_2)
            .map_err(|source| NotaError::Write {
                path: temp_2.clone(),
                source,
            })?;
        f.write_all(text.as_bytes())
            .map_err(|source| NotaError::Write {
                path: temp_2.clone(),
                source,
            })?;
        f.sync_all().map_err(|source| NotaError::Write {
            path: temp_2.clone(),
            source,
        })?;
    }

    #[cfg(not(unix))]
    std::fs::write(&temp_2, text).map_err(|source| NotaError::Write {
        path: temp_2.clone(),
        source,
    })?;

    std::fs::rename(&temp_2, path_3).map_err(|source| NotaError::Write {
        path: path_3.to_path_buf(),
        source,
    })
}

fn temp_path_2(path_3: &Path) -> PathBuf {
    let mut s = path_3.as_os_str().to_owned();
    s.push(".tmp");
    PathBuf::from(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_directory(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("nota-data-test-{name}"));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).expect("建临时目录");
        d
    }

    #[test]
    fn rejects_unsafe_data_names() {
        for broken in [
            "",
            ".",
            "..",
            "../x",
            "a/b",
            "a\\b",
            "/etc/passwd",
            "中文.txt",
        ] {
            let e = name_and_method(broken).expect_err(&format!("`{broken}` 该被拒"));
            assert!(
                e.to_string().contains("Invalid data file name")
                    || e.to_string().contains("cannot be empty"),
                "expected a file-name error: {e}"
            );
        }

        for ok_2 in ["history.txt", "day-2026-09-27", "a_b.c", "x"] {
            name_and_method(ok_2).expect("这些该放行");
        }
    }

    #[test]
    fn file_round_trip_and_delete() {
        let d = temp_directory("来回");
        let p = d.join("history.txt");
        assert_eq!(
            read_file_2(&p).expect("读不存在的文件不该报错"),
            None,
            "还没有"
        );

        write_file_2(&p, "第一天\n第二天\n").expect("写");
        assert_eq!(
            read_file_2(&p).expect("读").expect("该有内容"),
            "第一天\n第二天\n"
        );

        write_file_2(&p, "只有这一条\n").expect("再写一次");
        assert_eq!(
            read_file_2(&p).expect("读").expect("该有内容"),
            "只有这一条\n"
        );

        let arguments_stream: Vec<_> = std::fs::read_dir(&d)
            .expect("列目录")
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n.ends_with(".tmp"))
            .collect();
        assert!(
            arguments_stream.is_empty(),
            "不该留下临时文件：{arguments_stream:?}"
        );

        std::fs::remove_file(&p).expect("删");
        assert_eq!(read_file_2(&p).expect("读"), None, "删了就该是 None");
    }

    #[test]
    fn platform_large_old_not_write() {
        let d = temp_directory("太大");
        let lua = Lua::new();
        let t = install_2(&lua, &d).expect("装表");
        let write: mlua::Function = t.get("write").expect("有 write");
        let large = "字".repeat(MAX_DATA_FILE_BYTES as usize);
        let e = write
            .call::<bool>(("big.txt", large))
            .expect_err("该被上限挡住");
        assert!(
            e.to_string().contains("byte limit"),
            "expected a size-limit error: {e}"
        );
        assert!(!d.join("big.txt").exists(), "被挡住了就不该有文件");
    }

    #[test]
    fn lua_data_api_round_trip() {
        let d = temp_directory("在lua里");
        let lua = Lua::new();
        let t = install_2(&lua, &d).expect("装表");

        let dir: String = t.get("dir").expect("有 dir");
        assert_eq!(Path::new(&dir), &d, "dir 该是那座目录本身");

        let read: mlua::Function = t.get("read").expect("有 read");
        let write: mlua::Function = t.get("write").expect("有 write");
        let remove: mlua::Function = t.get("remove").expect("有 remove");

        let v: mlua::Value = read.call("history.txt").expect("读不到不该报错");
        assert!(matches!(v, mlua::Value::Nil), "没有这个文件该给 nil");

        assert!(write
            .call::<bool>(("history.txt", "2026-09-27|1200"))
            .expect("写"));
        let v: mlua::Value = read.call("history.txt").expect("读");
        let mlua::Value::String(s) = v else {
            panic!("该读到一串文本");
        };
        assert_eq!(s.to_string_lossy(), "2026-09-27|1200");

        assert!(remove.call::<bool>("history.txt").expect("删"));
        let v: mlua::Value = read.call("history.txt").expect("再读");
        assert!(matches!(v, mlua::Value::Nil), "删了就该是 nil");

        assert!(remove
            .call::<bool>("history.txt")
            .expect("再删一次不该报错"));
    }

    #[test]
    fn invalid_names_do_not_touch_filesystem() {
        let d = temp_directory("坏名字");
        let lua = Lua::new();
        let t = install_2(&lua, &d).expect("装表");
        let write: mlua::Function = t.get("write").expect("有 write");
        let e = write
            .call::<bool>(("../escape.txt", "x"))
            .expect_err("带分隔符的名字该被拒");
        assert!(
            e.to_string().contains("Invalid data file name"),
            "unexpected error: {e}"
        );
        assert!(!d
            .parent()
            .expect("临时目录有上一级")
            .join("escape.txt")
            .exists());
    }
}
