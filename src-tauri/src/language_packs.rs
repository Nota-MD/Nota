use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;

use crate::error::{NotaError, Result};
use crate::language_dev::{self, LanguagePack};

pub const PACK_FILE: &str = "pack.toml";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LanguagePackInfo {
    pub id: String,
    pub label: String,
    pub base: String,
    pub external: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct LanguagePackCatalog {
    pub packs: Vec<LanguagePackInfo>,
    pub problems: Vec<String>,
}

pub fn discover(root: &Path) -> LanguagePackCatalog {
    let mut catalog = LanguagePackCatalog::default();
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return catalog,
        Err(error) => {
            catalog.problems.push(format!(
                "Could not read the language pack directory {}: {error}",
                root.display()
            ));
            return catalog;
        }
    };

    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                catalog
                    .problems
                    .push(format!("Could not inspect a language pack entry: {error}"));
                continue;
            }
        };
        let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
            catalog
                .problems
                .push("A language pack directory name is not valid UTF-8".to_owned());
            continue;
        };
        if id == language_dev::DEV_ID {
            continue;
        }
        let file_type = match entry.file_type() {
            Ok(file_type) => file_type,
            Err(error) => {
                catalog
                    .problems
                    .push(format!("Could not inspect language pack {id:?}: {error}"));
                continue;
            }
        };
        if file_type.is_symlink() {
            catalog
                .problems
                .push(format!("Language pack {id:?} is a symbolic link"));
            continue;
        }
        if !file_type.is_dir() || !language_dev::valid_pack_id(&id) || reserved_id(&id) {
            continue;
        }
        match load(root, &id) {
            Ok(Some(pack)) => catalog.packs.push(info(&pack)),
            Ok(None) => {}
            Err(error) => catalog
                .problems
                .push(format!("Language pack {id:?} is unavailable: {error}")),
        }
    }
    catalog.packs.sort_by(|left, right| left.id.cmp(&right.id));
    catalog.problems.sort();
    catalog
}

pub fn load(root: &Path, id: &str) -> Result<Option<LanguagePack>> {
    if !language_dev::valid_pack_id(id) || reserved_id(id) {
        return Err(NotaError::Config(format!(
            "Language pack id is reserved or invalid: {id:?}"
        )));
    }
    let directory = root.join(id);
    match std::fs::symlink_metadata(&directory) {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err(NotaError::Config(format!(
                "Language pack directory {} is a symbolic link",
                directory.display()
            )))
        }
        Ok(metadata) if !metadata.is_dir() => {
            return Err(NotaError::Config(format!(
                "Language pack path {} is not a directory",
                directory.display()
            )))
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(source) => {
            return Err(NotaError::Read {
                path: directory,
                source,
            })
        }
    }
    let path = directory.join(PACK_FILE);
    let metadata = match std::fs::symlink_metadata(&path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(source) => return Err(NotaError::Read { path, source }),
    };
    if metadata.file_type().is_symlink() {
        return Err(NotaError::Config(format!(
            "Language pack file {} is a symbolic link",
            path.display()
        )));
    }
    if !metadata.is_file() {
        return Err(NotaError::Config(format!(
            "Language pack path {} is not a regular file",
            path.display()
        )));
    }
    if metadata.len() > language_dev::MAX_FILE_BYTES {
        return Err(NotaError::Config(format!(
            "Language pack {} is too large",
            path.display()
        )));
    }
    let text = std::fs::read_to_string(&path).map_err(|source| NotaError::Read {
        path: path.clone(),
        source,
    })?;
    let pack: LanguagePack = parse(&text, &path)?;
    if pack.id != id {
        return Err(NotaError::Config(format!(
            "Language pack directory {id:?} contains id {:?}",
            pack.id
        )));
    }
    Ok(Some(pack))
}

pub fn import(root: &Path, source: &Path) -> Result<LanguagePackInfo> {
    let metadata = std::fs::symlink_metadata(source).map_err(|error| NotaError::Read {
        path: source.to_path_buf(),
        source: error,
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(NotaError::Config(
            "The imported language pack must be a regular file".to_owned(),
        ));
    }
    if metadata.len() > language_dev::MAX_FILE_BYTES {
        return Err(NotaError::Config(
            "The imported language pack is too large".to_owned(),
        ));
    }
    let text = std::fs::read_to_string(source).map_err(|error| NotaError::Read {
        path: source.to_path_buf(),
        source: error,
    })?;
    let pack = parse(&text, source)?;
    let label = pack.label.trim();
    if label.is_empty() {
        return Err(NotaError::Config(
            "An external language pack must define a non-empty label".to_owned(),
        ));
    }

    crate::paths::ensure_dir(root)?;
    let directory = root.join(&pack.id);
    ensure_plain_directory(&directory)?;
    let destination = directory.join(PACK_FILE);
    match std::fs::symlink_metadata(&destination) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_file() => {
            return Err(NotaError::Config(format!(
                "Language pack destination {} is not a regular file",
                destination.display()
            )))
        }
        Ok(_) => {
            std::fs::copy(&destination, destination.with_extension("toml.bak")).map_err(
                |source| NotaError::Write {
                    path: destination.with_extension("toml.bak"),
                    source,
                },
            )?;
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(source) => {
            return Err(NotaError::Write {
                path: destination,
                source,
            })
        }
    }
    language_dev::save_pack_to(&destination, &pack)?;
    Ok(info(&pack))
}

pub fn entries_by_id(root: &Path, id: &str) -> Result<BTreeMap<String, String>> {
    Ok(load(root, id)?.map(|pack| pack.entries).unwrap_or_default())
}

fn parse(text: &str, path: &Path) -> Result<LanguagePack> {
    let pack: LanguagePack = toml::from_str(text).map_err(|error| {
        NotaError::Config(format!(
            "Could not parse language pack {}: {error}",
            path.display()
        ))
    })?;
    language_dev::validate_pack(&pack)?;
    if reserved_id(&pack.id) {
        return Err(NotaError::Config(format!(
            "Language pack id {:?} is reserved",
            pack.id
        )));
    }
    Ok(pack)
}

fn reserved_id(id: &str) -> bool {
    if id.eq_ignore_ascii_case(crate::lang::AUTO) || id.eq_ignore_ascii_case(language_dev::DEV_ID) {
        return true;
    }
    let normalized = crate::lang::normalize_language_tag(id);
    crate::lang::SUPPORTED_LANGUAGES
        .iter()
        .any(|builtin| crate::lang::normalize_language_tag(builtin) == normalized)
}

fn info(pack: &LanguagePack) -> LanguagePackInfo {
    LanguagePackInfo {
        id: pack.id.clone(),
        label: if pack.label.trim().is_empty() {
            pack.id.clone()
        } else {
            pack.label.clone()
        },
        base: pack.base.clone(),
        external: true,
    }
}

fn ensure_plain_directory(path: &Path) -> Result<()> {
    match std::fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            Err(NotaError::Config(format!(
                "Language pack path {} is not a plain directory",
                path.display()
            )))
        }
        Ok(_) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => std::fs::create_dir(path)
            .map_err(|source| NotaError::Write {
                path: path.to_path_buf(),
                source,
            }),
        Err(source) => Err(NotaError::Write {
            path: path.to_path_buf(),
            source,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_root(name: &str) -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("nota-language-packs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    fn source_file(root: &Path, name: &str, text: &str) -> PathBuf {
        let path = root.join(name);
        std::fs::write(&path, text).unwrap();
        path
    }

    #[test]
    fn imports_and_discovers_an_external_pack() {
        let root = temp_root("discover");
        let packs = root.join("installed");
        let source = source_file(
            &root,
            "ja.nota-language",
            "schema = 1\nid = \"ja\"\nlabel = \"Japanese\"\nbase = \"en\"\n[entries]\n\"File\" = \"File\"\n",
        );
        let imported = import(&packs, &source).unwrap();
        assert_eq!(imported.id, "ja");
        assert_eq!(imported.label, "Japanese");
        assert_eq!(discover(&packs).packs, vec![imported]);
        assert!(discover(&packs).problems.is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_reserved_and_unsafe_ids() {
        let root = temp_root("ids");
        for id in [
            "en",
            "EN",
            "zh-CN",
            "ZH-cn",
            "dev",
            "auto",
            "../escape",
            ".hidden",
            "",
        ] {
            let source = source_file(
                &root,
                "invalid.nota-language",
                &format!(
                    "schema = 1\nid = \"{id}\"\nlabel = \"Invalid\"\nbase = \"en\"\n[entries]\n"
                ),
            );
            assert!(import(&root.join("installed"), &source).is_err(), "{id}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn replacing_a_pack_keeps_a_backup() {
        let root = temp_root("backup");
        let packs = root.join("installed");
        for translation in ["First", "Second"] {
            let source = source_file(
                &root,
                &format!("{translation}.nota-language"),
                &format!(
                    "schema = 1\nid = \"ja\"\nlabel = \"Japanese\"\nbase = \"en\"\n[entries]\n\"File\" = \"{translation}\"\n"
                ),
            );
            import(&packs, &source).unwrap();
        }
        let loaded = load(&packs, "ja").unwrap().unwrap();
        assert_eq!(loaded.entries["File"], "Second");
        assert!(packs.join("ja").join("pack.toml.bak").is_file());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn malformed_packs_do_not_break_discovery() {
        let root = temp_root("malformed");
        std::fs::create_dir_all(root.join("broken")).unwrap();
        std::fs::write(root.join("broken").join(PACK_FILE), "not = [valid").unwrap();
        let catalog = discover(&root);
        assert!(catalog.packs.is_empty());
        assert_eq!(catalog.problems.len(), 1);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn an_external_pack_requires_a_label() {
        let root = temp_root("label");
        let source = source_file(
            &root,
            "missing-label.nota-language",
            "schema = 1\nid = \"ja\"\nbase = \"en\"\n[entries]\n",
        );
        let error = import(&root.join("installed"), &source).unwrap_err();
        assert!(error.to_string().contains("label"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
