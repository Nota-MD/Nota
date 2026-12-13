use tauri::{Emitter, State};

use crate::error::Result;
use crate::focus::{self, FocusSnapshot, FocusState};
use crate::state::AppState;

fn emit_snapshot(app: &tauri::AppHandle, snapshot: &FocusSnapshot) {
    let _ = app.emit(focus::EVENT_FOCUS, snapshot);
}

#[tauri::command]
pub fn nota_focus_get(focus_state: State<'_, FocusState>) -> FocusSnapshot {
    focus::current_snapshot(&focus_state)
}

#[tauri::command]
pub fn nota_focus_start(
    app: tauri::AppHandle,
    focus_state: State<'_, FocusState>,
    app_state: State<'_, AppState>,
) -> Result<FocusSnapshot> {
    let settings = {
        let guard = app_state
            .settings
            .lock()
            .map_err(|_| crate::error::NotaError::Config("The settings lock is poisoned".into()))?;
        guard.focus.clone()
    };
    let snapshot = focus::begin_session(&focus_state, &settings);
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
pub fn nota_focus_stop(
    app: tauri::AppHandle,
    focus_state: State<'_, FocusState>,
) -> Result<FocusSnapshot> {
    let snapshot = focus::stop_session(&focus_state);
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
pub fn nota_focus_ack(
    app: tauri::AppHandle,
    focus_state: State<'_, FocusState>,
) -> Result<FocusSnapshot> {
    let snapshot = focus::acknowledge_alarm(&focus_state);
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
pub fn nota_focus_beep() {
    focus::alarm::system_beep();
}

#[tauri::command]
pub fn nota_focus_close_alarm(app: tauri::AppHandle) {
    focus::alarm::close_window(&app);
}
