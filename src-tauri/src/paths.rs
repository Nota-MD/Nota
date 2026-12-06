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
    fn plugin_dir_candidates_prefers_sibling_repository() {
        let resource_dir = Path::new("/资源目录");
        let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri must have a parent");
        let sibling_base = manifest_dir
            .parent()
            .expect("workspace must have a parent")
            .join("Nota-plugins")
            .join("plugins");
        let old_target = manifest_dir.join("plugins");

        let mut directories = plugin_dir_candidates(None, manifest_dir);
        directories.push(resource_dir.join("plugins"));
        let sibling_index = directories
            .iter()
            .position(|p| p == &sibling_base)
            .expect("sibling plugin repository must be present");
        let legacy_index = directories
            .iter()
            .position(|p| p == &old_target)
            .expect("legacy plugin directory must be present");
        assert!(
            sibling_index < legacy_index,
            "sibling plugin repository must come first: {directories:?}"
        );
        assert_eq!(
            directories.last(),
            Some(&resource_dir.join("plugins")),
            "the resource snapshot must always come last"
        );

        let candidates = plugin_dir_candidates(None, manifest_dir);
        assert_eq!(
            candidates.first(),
            Some(&sibling_base),
            "sibling plugin repository must be first: {candidates:?}"
        );
        assert_eq!(
            candidates.last(),
            Some(&old_target),
            "the legacy plugin directory must come last"
        );

        let candidates = plugin_dir_candidates(
            Some(PathBuf::from("/\u{522b}\u{5904}/plugins")),
            manifest_dir,
        );
        assert_eq!(
            candidates,
            vec![PathBuf::from("/\u{522b}\u{5904}/plugins")],
            "an explicit directory must not be extended"
        );
    }

    #[test]
    fn safe_filename_strips_path_separators() {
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
                "`{id}` became `{name}`, which still contains a path separator and could escape the directory"
            );
            assert!(!name.is_empty(), "`{id}` became an empty filename");
            assert!(
                !name.chars().all(|c| c == '.'),
                "`{id}` became `{name}`, which is all dots and can point to a parent directory"
            );
        }
    }

    #[test]
    fn safe_filename_keeps_valid_ids() {
        assert_eq!(safe_filename("nota.ai"), "nota.ai");
        assert_eq!(safe_filename("nota_git-2"), "nota_git-2");
    }

    #[test]
    fn theme_migration_does_not_overwrite_existing_themes() {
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
            "an existing theme in the target directory must not be overwritten"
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

fn plugin_dir_candidates(env: Option<PathBuf>, manifest_dir: &Path) -> Vec<PathBuf> {
    if let Some(e) = env {
        return vec![e];
    }
    let mut out = Vec::new();
    if let Some(workspace) = manifest_dir.parent() {
        out.push(workspace.join("Nota-plugins").join("plugins"));
    }
    out.push(manifest_dir.join("plugins"));
    out
}

pub fn builtin_plugins_dirs(resource_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();

    if cfg!(debug_assertions) {
        if let Some(manifest_dir) = Path::new(env!("CARGO_MANIFEST_DIR")).parent() {
            let env = std::env::var_os("NOTA_PLUGINS_DIR").map(PathBuf::from);
            out.extend(plugin_dir_candidates(env, manifest_dir));
        }
    }

    if let Some(res) = resource_dir {
        out.push(res.join("plugins"));
    }

    out
}

pub fn path_to_string(path: &Path) -> Result<String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| NotaError::NonUtf8Path(path.to_path_buf()))
}

pub fn ensure_dir(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path).map_err(|source| NotaError::Write {
        path: path.to_path_buf(),
        source,
    })
}
