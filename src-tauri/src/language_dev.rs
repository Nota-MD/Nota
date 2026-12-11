use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::error::{NotaError, Result};

pub const DEV_ID: &str = "dev";
const SCHEMA_VERSION: u32 = 1;
const MAX_ENTRIES: usize = 20_000;
const MAX_KEY_BYTES: usize = 8_192;
const MAX_VALUE_BYTES: usize = 16_384;
pub(crate) const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LanguagePack {
    pub schema: u32,
    pub id: String,
    #[serde(default)]
    pub label: String,
    #[serde(default, alias = "base-from", alias = "base_from")]
    pub base: String,
    pub entries: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DevLanguagePack {
    pub created: bool,
    pub pack: LanguagePack,
}

pub fn dev_pack_path(root: &Path) -> PathBuf {
    root.join(DEV_ID).join("pack.toml")
}

pub fn load_dev_pack(root: &Path) -> Result<Option<LanguagePack>> {
    let path = dev_pack_path(root);
    match std::fs::metadata(&path) {
        Ok(metadata) if metadata.len() > MAX_FILE_BYTES => {
            return Err(NotaError::Config(format!(
                "Language pack {} is too large",
                path.display()
            )))
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(source) => return Err(NotaError::Read { path, source }),
    }
    let text = std::fs::read_to_string(&path).map_err(|source| NotaError::Read {
        path: path.clone(),
        source,
    })?;
    let mut pack: LanguagePack = toml::from_str(&text).map_err(|error| {
        NotaError::Config(format!(
            "Could not parse language pack {}: {error}",
            path.display()
        ))
    })?;
    if pack.base.trim().is_empty() {
        pack.base = crate::lang::APP_FALLBACK.to_owned();
    }
    validate_dev_pack(&pack)?;
    Ok(Some(pack))
}

pub fn ensure_dev_pack(
    root: &Path,
    base: &str,
    entries: BTreeMap<String, String>,
) -> Result<DevLanguagePack> {
    if let Some(pack) = load_dev_pack(root)? {
        return Ok(DevLanguagePack {
            created: false,
            pack,
        });
    }
    let pack = LanguagePack {
        schema: SCHEMA_VERSION,
        id: DEV_ID.to_owned(),
        label: "Developer".to_owned(),
        base: base.to_owned(),
        entries,
    };
    validate_dev_pack(&pack)?;
    save_dev_pack(root, &pack)?;
    Ok(DevLanguagePack {
        created: true,
        pack,
    })
}

pub fn set_dev_entry(root: &Path, key: &str, value: &str) -> Result<LanguagePack> {
    let mut pack = load_dev_pack(root)?
        .ok_or_else(|| NotaError::Config("The dev language pack does not exist yet".to_owned()))?;
    validate_entry(key, value)?;
    pack.entries.insert(key.to_owned(), value.to_owned());
    validate_dev_pack(&pack)?;
    save_dev_pack(root, &pack)?;
    Ok(pack)
}

pub fn import_dev_pack(root: &Path, source: &Path) -> Result<LanguagePack> {
    let metadata = std::fs::metadata(source).map_err(|error| NotaError::Read {
        path: source.to_path_buf(),
        source: error,
    })?;
    if metadata.len() > MAX_FILE_BYTES {
        return Err(NotaError::Config(
            "The imported language pack is too large".to_owned(),
        ));
    }
    let text = std::fs::read_to_string(source).map_err(|error| NotaError::Read {
        path: source.to_path_buf(),
        source: error,
    })?;
    let mut pack: LanguagePack = toml::from_str(&text).map_err(|error| {
        NotaError::Config(format!(
            "Could not parse language pack {}: {error}",
            source.display()
        ))
    })?;
    pack.id = DEV_ID.to_owned();
    pack.label = "Developer".to_owned();
    validate_dev_pack(&pack)?;
    if let Some(previous) = load_dev_pack(root)? {
        save_pack_to(&dev_pack_path(root).with_extension("toml.bak"), &previous)?;
    }
    save_dev_pack(root, &pack)?;
    Ok(pack)
}

pub fn export_dev_pack(root: &Path, destination: &Path) -> Result<String> {
    let pack = load_dev_pack(root)?
        .ok_or_else(|| NotaError::Config("The dev language pack does not exist yet".to_owned()))?;
    save_pack_to(destination, &pack)?;
    Ok(destination.to_string_lossy().into_owned())
}

pub(crate) fn validate_pack(pack: &LanguagePack) -> Result<()> {
    if pack.schema != SCHEMA_VERSION {
        return Err(NotaError::Config(format!(
            "Unsupported language pack schema {}; expected {}",
            pack.schema, SCHEMA_VERSION
        )));
    }
    if !valid_pack_id(&pack.id) {
        return Err(NotaError::Config(format!(
            "Language pack id is invalid: {:?}",
            pack.id
        )));
    }
    if pack.label.len() > 128 {
        return Err(NotaError::Config(
            "Language pack label is too long".to_owned(),
        ));
    }
    if pack.base.trim().is_empty() || pack.base.len() > 64 {
        return Err(NotaError::Config(
            "Language pack base language is invalid".to_owned(),
        ));
    }
    if pack.entries.len() > MAX_ENTRIES {
        return Err(NotaError::Config(format!(
            "Language pack has too many entries ({})",
            pack.entries.len()
        )));
    }
    for (key, value) in &pack.entries {
        validate_entry(key, value)?;
    }
    Ok(())
}

pub(crate) fn valid_pack_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        && id.as_bytes()[0].is_ascii_alphanumeric()
}

fn validate_dev_pack(pack: &LanguagePack) -> Result<()> {
    validate_pack(pack)?;
    if pack.id != DEV_ID {
        return Err(NotaError::Config(format!(
            "Language pack id must be {DEV_ID:?}, found {:?}",
            pack.id
        )));
    }
    Ok(())
}

fn validate_entry(key: &str, value: &str) -> Result<()> {
    if key.is_empty() || key.len() > MAX_KEY_BYTES {
        return Err(NotaError::Config(
            "Language pack keys must be non-empty and within the size limit".to_owned(),
        ));
    }
    if value.len() > MAX_VALUE_BYTES {
        return Err(NotaError::Config(format!(
            "Translation for {key:?} is too large"
        )));
    }
    Ok(())
}

fn save_dev_pack(root: &Path, pack: &LanguagePack) -> Result<()> {
    save_pack_to(&dev_pack_path(root), pack)
}

pub(crate) fn save_pack_to(path: &Path, pack: &LanguagePack) -> Result<()> {
    let parent = path.parent().ok_or_else(|| {
        NotaError::Config(format!("Invalid language pack path: {}", path.display()))
    })?;
    crate::paths::ensure_dir(parent)?;
    let encoded = toml::to_string_pretty(pack)
        .map_err(|error| NotaError::Config(format!("Could not encode language pack: {error}")))?;
    let text = format!("# Cloned from {}\n{encoded}", pack.base);
    if text.len() as u64 > MAX_FILE_BYTES {
        return Err(NotaError::Config(
            "The language pack exceeds the size limit".to_owned(),
        ));
    }
    let suffix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);
    let temporary = path.with_file_name(format!(
        ".pack.toml.nota-tmp-{}-{suffix}",
        std::process::id()
    ));
    let result = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&temporary)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        replace_file(&temporary, path)
    })();
    if let Err(source) = result {
        let _ = std::fs::remove_file(&temporary);
        return Err(NotaError::Write {
            path: path.to_path_buf(),
            source,
        });
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn replace_file(temporary: &Path, target: &Path) -> std::io::Result<()> {
    std::fs::rename(temporary, target)
}

#[cfg(target_os = "windows")]
fn replace_file(temporary: &Path, target: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt as _;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let source: Vec<u16> = temporary.as_os_str().encode_wide().chain(Some(0)).collect();
    let destination: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();
    let moved = unsafe {
        MoveFileExW(
            source.as_ptr(),
            destination.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if moved == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("nota-language-dev-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn creates_the_dev_pack_from_the_current_messages() {
        let root = temp_root("create");
        let mut entries = BTreeMap::new();
        entries.insert("File".to_owned(), "文件".to_owned());
        let result = ensure_dev_pack(&root, "zh-CN", entries.clone()).unwrap();
        assert!(result.created);
        assert_eq!(result.pack.base, "zh-CN");
        assert_eq!(result.pack.entries, entries);
        let text = std::fs::read_to_string(dev_pack_path(&root)).unwrap();
        assert!(
            text.starts_with("# Cloned from zh-CN\n"),
            "language pack lacks its base-language marker: {text}"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn an_existing_dev_pack_is_never_overwritten() {
        let root = temp_root("existing");
        let mut first = BTreeMap::new();
        first.insert("File".to_owned(), "第一次".to_owned());
        ensure_dev_pack(&root, "zh-CN", first).unwrap();

        let mut second = BTreeMap::new();
        second.insert("File".to_owned(), "第二次".to_owned());
        let result = ensure_dev_pack(&root, "en", second).unwrap();
        assert!(!result.created);
        assert_eq!(result.pack.base, "zh-CN");
        assert_eq!(result.pack.entries["File"], "第一次");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn edits_persist_and_unknown_keys_are_allowed() {
        let root = temp_root("edit");
        ensure_dev_pack(&root, "en", BTreeMap::new()).unwrap();
        let pack = set_dev_entry(&root, "Settings", "Preferences").unwrap();
        assert_eq!(pack.entries["Settings"], "Preferences");
        let loaded = load_dev_pack(&root).unwrap().unwrap();
        assert_eq!(loaded.entries["Settings"], "Preferences");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_a_pack_with_the_wrong_id() {
        let root = temp_root("wrong-id");
        std::fs::create_dir_all(root.join(DEV_ID)).unwrap();
        std::fs::write(
            dev_pack_path(&root),
            "schema = 1\nid = \"other\"\nbase = \"en\"\n[entries]\n",
        )
        .unwrap();
        let error = load_dev_pack(&root).unwrap_err();
        assert!(error.to_string().contains("must be"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn missing_base_from_falls_back_to_english() {
        let root = temp_root("missing-base");
        std::fs::create_dir_all(root.join(DEV_ID)).unwrap();
        std::fs::write(
            dev_pack_path(&root),
            "schema = 1\nid = \"dev\"\n[entries]\n\"File\" = \"Datei\"\n",
        )
        .unwrap();
        let pack = load_dev_pack(&root).unwrap().unwrap();
        assert_eq!(pack.base, "en");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn import_normalizes_the_pack_id_and_keeps_a_backup() {
        let root = temp_root("import");
        ensure_dev_pack(&root, "en", BTreeMap::new()).unwrap();
        let source = root.join("external.nota-language");
        std::fs::write(
            &source,
            "schema = 1\nid = \"ja\"\nbase = \"ja-JP\"\n[entries]\n\"File\" = \"ファイル\"\n",
        )
        .unwrap();
        let imported = import_dev_pack(&root, &source).unwrap();
        assert_eq!(imported.id, DEV_ID);
        assert_eq!(imported.entries["File"], "ファイル");
        assert!(dev_pack_path(&root).with_extension("toml.bak").is_file());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn exports_the_current_dev_pack() {
        let root = temp_root("export");
        let mut entries = BTreeMap::new();
        entries.insert("File".to_owned(), "文件".to_owned());
        ensure_dev_pack(&root, "zh-CN", entries).unwrap();
        let destination = root.join("exported.nota-language");
        export_dev_pack(&root, &destination).unwrap();
        let loaded = load_dev_pack(&root).unwrap().unwrap();
        let exported: LanguagePack =
            toml::from_str(&std::fs::read_to_string(destination).unwrap()).unwrap();
        assert_eq!(exported, loaded);
        let _ = std::fs::remove_dir_all(&root);
    }
}
