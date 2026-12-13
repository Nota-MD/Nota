use std::collections::BTreeMap;

use tauri::{Emitter, State};

use crate::error::{NotaError, Result};
use crate::language_dev::{self, DevLanguagePack, LanguagePack};
use crate::state::AppState;

#[tauri::command]
pub fn nota_language_dev_ensure(
    state: State<'_, AppState>,
    base: String,
    entries: BTreeMap<String, String>,
) -> Result<DevLanguagePack> {
    require_enabled(&state)?;
    language_dev::ensure_dev_pack(&crate::paths::languages_dir()?, &base, entries)
}

#[tauri::command]
pub fn nota_language_dev_load(state: State<'_, AppState>) -> Result<Option<LanguagePack>> {
    require_enabled(&state)?;
    language_dev::load_dev_pack(&crate::paths::languages_dir()?)
}

#[tauri::command]
pub fn nota_language_dev_set(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<LanguagePack> {
    require_enabled(&state)?;
    let pack = language_dev::set_dev_entry(&crate::paths::languages_dir()?, &key, &value)?;
    app.emit("nota:language-dev-changed", &pack)
        .map_err(|error| {
            NotaError::other(format!(
                "Could not broadcast the language-pack change: {error}"
            ))
        })?;
    Ok(pack)
}

#[tauri::command]
pub fn nota_language_dev_import(state: State<'_, AppState>, path: String) -> Result<LanguagePack> {
    require_enabled(&state)?;
    language_dev::import_dev_pack(&crate::paths::languages_dir()?, std::path::Path::new(&path))
}

#[tauri::command]
pub fn nota_language_dev_export(state: State<'_, AppState>, path: String) -> Result<String> {
    require_enabled(&state)?;
    language_dev::export_dev_pack(&crate::paths::languages_dir()?, std::path::Path::new(&path))
}

fn require_enabled(state: &State<'_, AppState>) -> Result<()> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| NotaError::Config("Could not read settings".to_owned()))?;
    if !settings.general.debug_mode || !settings.general.language_dev_mode {
        return Err(NotaError::Config(
            "Language pack development mode is not enabled".to_owned(),
        ));
    }
    Ok(())
}
