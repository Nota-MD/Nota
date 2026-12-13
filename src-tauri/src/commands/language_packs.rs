use std::collections::BTreeMap;

use tauri_plugin_opener::OpenerExt;

use crate::error::{NotaError, Result};
use crate::language_packs::{self, LanguagePackCatalog, LanguagePackInfo};

#[tauri::command]
pub fn nota_language_packs_list() -> Result<LanguagePackCatalog> {
    Ok(language_packs::discover(&crate::paths::languages_dir()?))
}

#[tauri::command]
pub async fn nota_language_pack_import(path: String) -> Result<LanguagePackInfo> {
    tauri::async_runtime::spawn_blocking(move || {
        language_packs::import(
            &crate::paths::languages_dir()?,
            &crate::paths::local_path(path),
        )
    })
    .await
    .map_err(|error| NotaError::other(format!("Language pack import worker failed: {error}")))?
}

#[tauri::command]
pub fn nota_language_pack_entries(id: String) -> Result<BTreeMap<String, String>> {
    crate::language_packs::entries_by_id(&crate::paths::languages_dir()?, &id)
}

#[tauri::command]
pub fn nota_language_packs_open_dir(app: tauri::AppHandle) -> Result<String> {
    let directory = crate::paths::languages_dir()?;
    crate::paths::ensure_dir(&directory)?;
    let shown = crate::paths::path_to_string(&directory)?;
    if let Err(primary) = app.opener().open_path(shown.clone(), None::<&str>) {
        open::that_detached(&shown).map_err(|fallback| {
            NotaError::other(format!(
                "Could not open the directory with the system opener: {primary}; \
                 fallback opener failed: {fallback}; directory: {shown}"
            ))
        })?;
    }
    Ok(shown)
}
