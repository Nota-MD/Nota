use std::path::{Path, PathBuf};

use crate::error::{NotaError, Result};

pub const APP_DIR: &str = crate::distribution_profile::DATA_DIRECTORY;

pub fn config_dir() -> Result<PathBuf> {
    let base = dirs::config_dir().ok_or(NotaError::NoHomeDir)?;
    Ok(base.join(APP_DIR))
}

pub fn data_dir() -> Result<PathBuf> {
    let base = dirs::data_dir().ok_or(NotaError::NoHomeDir)?;
    Ok(base.join(APP_DIR))
}

pub fn cache_dir() -> Result<PathBuf> {
    let base = dirs::cache_dir().ok_or(NotaError::NoHomeDir)?;
    Ok(base.join(APP_DIR))
}

pub fn settings_file() -> Result<PathBuf> {
    Ok(config_dir()?.join("settings.toml"))
}

pub fn dev_bridge_file() -> Result<PathBuf> {
    Ok(config_dir()?.join("dev-bridge.toml"))
}

pub fn plugin_state_file() -> Result<PathBuf> {
    Ok(config_dir()?.join("plugins.toml"))
}

pub fn trusted_keys_file() -> Result<PathBuf> {
    Ok(config_dir()?.join("trusted-keys.toml"))
}

pub fn user_plugins_dir() -> Result<PathBuf> {
    Ok(data_dir()?.join("plugins"))
}

pub fn plugin_settings_dir() -> Result<PathBuf> {
    Ok(config_dir()?.join("plugin-settings"))
}

pub fn plugin_settings_file(plugin_id: &str) -> Result<PathBuf> {
    Ok(plugin_settings_dir()?.join(format!("{}.toml", safe_filename(plugin_id))))
}

pub fn image_upload_file() -> Result<PathBuf> {
    Ok(config_dir()?.join("image-upload.toml"))
}

pub fn table_widths_file() -> Result<PathBuf> {
    Ok(data_dir()?.join("table-widths.toml"))
}

pub fn session_file() -> Result<PathBuf> {
    Ok(data_dir()?.join("session.toml"))
}

pub fn languages_dir() -> Result<PathBuf> {
    Ok(data_dir()?.join("languages"))
}

/// A draft is an application safety copy, not a user document. Keeping it under

pub fn drafts_dir() -> Result<PathBuf> {
    Ok(data_dir()?.join("drafts"))
}

pub fn plugin_data_dir(plugin_id: &str) -> Result<PathBuf> {
    Ok(data_dir()?
        .join("plugin-data")
        .join(safe_filename(plugin_id)))
}

pub fn safe_filename(plugin_id: &str) -> String {
    let mut out = String::with_capacity(plugin_id.len());
    for c in plugin_id.chars() {
        if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
            out.push(c);
        } else {
            out.push('_');
        }
    }

    if out.is_empty() || out.chars().all(|c| c == '.') {
        out.insert_str(0, "plugin-");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_plugin_paths_precede_sibling_repository() {
        let character_source = Path::new("/假资源目录");
        let repository_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri 的上一级");
        let sibling_base = repository_root
            .parent()
            .expect("工作区那一级")
            .join("Nota-plugins")
            .join("plugins");
        let old_target = repository_root.join("plugins");

        let mut directory_list = start_emit_platform_candidates(None, repository_root);
        directory_list.push(character_source.join("plugins"));
        let i_sibling_base = directory_list
            .iter()
            .position(|p| p == &sibling_base)
            .expect("同级插件仓库那一档在");
        let i_old = directory_list
            .iter()
            .position(|p| p == &old_target)
            .expect("老落点那一档在");
        assert!(
            i_sibling_base < i_old,
            "同级插件仓库必须排在这个之前：{directory_list:?}"
        );
        assert_eq!(
            directory_list.last(),
            Some(&character_source.join("plugins")),
            "资源快照永远垫底"
        );

        let candidates_2 = start_emit_platform_candidates(None, repository_root);
        assert_eq!(
            candidates_2.first(),
            Some(&sibling_base),
            "同级插件仓库必须是第一个：{candidates_2:?}"
        );
        assert_eq!(candidates_2.last(), Some(&old_target), "老落点垫底");

        let candidates_2 =
            start_emit_platform_candidates(Some(PathBuf::from("/别处/plugins")), repository_root);
        assert_eq!(
            candidates_2,
            vec![PathBuf::from("/别处/plugins")],
            "设了就不许再兜底"
        );
    }

    #[test]
    fn plugin_id_path_traversal_is_rejected() {
        for id in [
            "nota/../../etc/passwd",
            "../../x",
            "a\\b",
            "a/b",
            "",
            ".",
            "..",
            "...",
            "\0",
        ] {
            let name = safe_filename(id);
            assert!(
                !name.contains('/') && !name.contains('\\'),
                "`{id}` 变成 `{name}`，里面还有路径分隔符——那就能写到别的目录去"
            );
            assert!(!name.is_empty(), "`{id}` 变成了空文件名");
            assert!(
                !name.chars().all(|c| c == '.'),
                "`{id}` 变成 `{name}`，还是个纯点的名字（`..` 指向上级目录）"
            );
        }
    }

    #[test]
    fn windows_verbatim_paths_are_made_win32_safe() {
        assert_eq!(
            clean_windows_path_text(r"\\?\D:\markdown/markdown语法教程.md"),
            r"D:\markdown\markdown语法教程.md"
        );
        assert_eq!(
            clean_windows_path_text(r"\\?\UNC\server\share/book.md"),
            r"\\server\share\book.md"
        );
        assert_eq!(
            clean_windows_path_text(r"D:/notes/book.md"),
            r"D:\notes\book.md"
        );
    }

    #[test]
    fn rejects_overlong_plugin_ids() {
        assert_eq!(safe_filename("nota.ai"), "nota.ai");
        assert_eq!(safe_filename("nota_git-2"), "nota_git-2");
    }

    #[test]
    fn migrates_legacy_theme_directory() {
        let root = std::env::temp_dir().join(format!(
            "nota-theme-migrate-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let old = root.join("old");
        let current = root.join("current");
        std::fs::create_dir_all(old.join("cde/assets")).unwrap();
        std::fs::create_dir_all(current.join("cde")).unwrap();
        std::fs::write(old.join("cde/theme.css"), "new").unwrap();
        std::fs::write(old.join("cde/assets/font.ttf"), "font").unwrap();
        std::fs::write(current.join("cde/theme.css"), "keep").unwrap();
        std::fs::create_dir_all(old.join("latex")).unwrap();
        std::fs::write(old.join("latex/theme.css"), "latex").unwrap();

        migrate_theme_children(&old, &current, &[]).unwrap();

        assert_eq!(
            std::fs::read_to_string(current.join("cde/theme.css")).unwrap(),
            "keep",
            "规范目录已有主题时不能覆盖"
        );
        assert_eq!(
            std::fs::read_to_string(current.join("latex/theme.css")).unwrap(),
            "latex"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}

pub fn user_themes_dir() -> Result<PathBuf> {
    Ok(config_dir()?.join("themes").join("document"))
}

pub fn user_ui_styles_dir() -> Result<PathBuf> {
    Ok(config_dir()?.join("themes").join("ui"))
}

pub fn ensure_theme_directories() -> Result<()> {
    ensure_dir(&user_themes_dir()?)?;
    ensure_dir(&user_ui_styles_dir()?)?;
    Ok(())
}

pub fn migrate_legacy_theme_directories() -> Result<()> {
    let config = config_dir()?;
    let themes = config.join("themes");
    let document = user_themes_dir()?;
    let ui = user_ui_styles_dir()?;
    let old_ui = config.join("ui-styles");

    migrate_theme_children(&themes, &document, &["document", "ui"])?;
    migrate_theme_children(&old_ui, &ui, &[])?;
    Ok(())
}

fn migrate_theme_children(from: &Path, to: &Path, skip: &[&str]) -> Result<()> {
    let entries = match std::fs::read_dir(from) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(source) => {
            return Err(NotaError::Read {
                path: from.to_path_buf(),
                source,
            })
        }
    };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if !kind.is_dir() || kind.is_symlink() {
            continue;
        }
        let name = entry.file_name();
        let Some(id) = name.to_str() else { continue };
        if skip.contains(&id) || crate::themes::check_id(id).is_err() {
            continue;
        }
        let source = entry.path();
        if !source.join("theme.css").is_file() && !source.join(format!("{id}.css")).is_file() {
            continue;
        }
        let target = to.join(id);
        if target.exists() {
            continue;
        }
        let staging = to.join(format!(".migrating-{id}-{}", std::process::id()));
        let _ = remove_tree(&staging);
        if copy_theme_tree(&source, &staging).is_ok() {
            let _ = std::fs::rename(&staging, &target);
        }
        let _ = remove_tree(&staging);
    }
    Ok(())
}

fn copy_theme_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            continue;
        }
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_theme_tree(&entry.path(), &target)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn remove_tree(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn start_emit_platform_candidates(env: Option<PathBuf>, repository_root: &Path) -> Vec<PathBuf> {
    if let Some(e) = env {
        return vec![e];
    }
    let mut out = Vec::new();
    if let Some(workspace_2) = repository_root.parent() {
        out.push(workspace_2.join("Nota-plugins").join("plugins"));
    }
    out.push(repository_root.join("plugins"));
    out
}

pub fn builtin_plugins_dirs(resource_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();

    if cfg!(debug_assertions) {
        if let Some(repository_root) = Path::new(env!("CARGO_MANIFEST_DIR")).parent() {
            let env = std::env::var_os("NOTA_PLUGINS_DIR").map(PathBuf::from);
            out.extend(start_emit_platform_candidates(env, repository_root));
        }
    }

    if let Some(res) = resource_dir {
        out.push(res.join("plugins"));
    }

    out
}

pub fn path_to_string(path: &Path) -> Result<String> {
    let value = path
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| NotaError::NonUtf8Path(path.to_path_buf()))?;
    #[cfg(windows)]
    {
        Ok(clean_windows_path_text(&value))
    }
    #[cfg(not(windows))]
    {
        Ok(value)
    }
}

/// Convert a path received from the frontend into a normal filesystem path.
/// Windows canonicalization adds a verbatim `\\?\` prefix; forwarding that
/// prefix together with forward-slash child segments makes Win32 reject an
/// otherwise valid path with `ERROR_INVALID_NAME` (os error 123).
pub fn local_path(path: impl AsRef<Path>) -> PathBuf {
    let path = path.as_ref();
    #[cfg(windows)]
    {
        PathBuf::from(clean_windows_path_text(&path.to_string_lossy()))
    }
    #[cfg(not(windows))]
    {
        path.to_path_buf()
    }
}

#[cfg(any(windows, test))]
fn clean_windows_path_text(value: &str) -> String {
    let normalized = value.replace('/', "\\");
    if let Some(rest) = normalized.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = normalized.strip_prefix(r"\\?\") {
        rest.to_owned()
    } else {
        normalized
    }
}

pub fn ensure_dir(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path).map_err(|source| NotaError::Write {
        path: path.to_path_buf(),
        source,
    })
}
