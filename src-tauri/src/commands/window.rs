use tauri::{Emitter, Manager};

use crate::error::{NotaError, Result};
use crate::window_host::{self, WindowRole};

const MAIN_WINDOW: &str = "main";

#[cfg(target_os = "linux")]
pub(crate) fn focus_linux_webview(webview: &webkit2gtk::WebView) {
    use gtk::prelude::{Cast as _, GtkWindowExt as _, WidgetExt as _};

    if let Some(toplevel) = webview
        .toplevel()
        .and_then(|widget| widget.downcast::<gtk::Window>().ok())
    {
        toplevel.set_accept_focus(true);
        toplevel.deiconify();
        toplevel.present();
        if let Some(window) = toplevel.window() {
            window.raise();
            window.focus(gtk::current_event_time());
        }
    }
    webview.grab_focus();
}

#[tauri::command]
pub fn nota_window_show_main(app: tauri::AppHandle) -> Result<()> {
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| NotaError::other(format!("Window `{MAIN_WINDOW}` not found")))?;
    window.set_skip_taskbar(false).map_err(|error| {
        NotaError::other(format!("Could not reveal the taskbar entry: {error}"))
    })?;

    #[cfg(target_os = "windows")]
    window.hide().map_err(|error| {
        NotaError::other(format!("Could not hide the prewarmed window: {error}"))
    })?;
    window
        .center()
        .map_err(|error| NotaError::other(format!("Could not center the main window: {error}")))?;
    window
        .show()
        .map_err(|error| NotaError::other(format!("Could not show the main window: {error}")))?;
    window
        .set_focus()
        .map_err(|error| NotaError::other(format!("Could not focus the main window: {error}")))?;

    #[cfg(target_os = "linux")]
    window
        .with_webview(|webview| focus_linux_webview(&webview.inner()))
        .map_err(|error| {
            NotaError::other(format!("Could not focus the editor WebView: {error}"))
        })?;

    #[cfg(target_os = "linux")]
    {
        let app2 = app.clone();
        gtk::glib::timeout_add_local_once(std::time::Duration::from_millis(60), move || {
            let Some(window) = app2.get_webview_window(MAIN_WINDOW) else {
                return;
            };
            let _ = window.set_focus();
            let _ = window.with_webview(|webview| focus_linux_webview(&webview.inner()));
            let _ = window.eval("window.dispatchEvent(new Event('nota-window-shown'))");
        });
    }

    crate::debug_log!("[nota] editor ready; showing main window");
    Ok(())
}

#[tauri::command]
pub async fn nota_window_open_debug_log() -> Result<()> {
    window_host::launch(WindowRole::DebugLog, None)
        .await
        .map(|_| ())
}

#[tauri::command]
pub fn nota_window_open_devtools(app: tauri::AppHandle) -> Result<()> {
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| NotaError::other(format!("Window `{MAIN_WINDOW}` not found")))?;
    window.open_devtools();
    Ok(())
}

#[tauri::command]
pub async fn nota_window_open_new(path: Option<String>) -> Result<()> {
    let path = path
        .filter(|path| !path.trim().is_empty())
        .map(std::path::PathBuf::from);
    window_host::launch(WindowRole::Editor, path.as_deref())
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn nota_window_open_settings(_app: tauri::AppHandle) -> Result<()> {
    if let Some(role) = window_host::current_role() {
        if role != WindowRole::Editor {
            return Err(NotaError::other(
                "Preferences can only be opened from an editor window",
            ));
        }
    }
    let mut snapshot = crate::session::read_current();
    snapshot.windows.settings = true;
    crate::session::save(&snapshot).map_err(NotaError::other)?;
    window_host::launch_settings(std::process::id())
        .await
        .map(|_| ())
}

#[tauri::command]
pub fn nota_window_request_update_install(app: tauri::AppHandle) -> Result<()> {
    if window_host::current_role() == Some(WindowRole::Settings) {
        let owner_pid = window_host::owner_pid()
            .ok_or_else(|| NotaError::other("The owning editor window is unavailable"))?;
        crate::editor_window_host::request_update(owner_pid)?;
    } else {
        app.emit(
            crate::editor_window_host::EVENT_UPDATE_INSTALL_REQUESTED,
            (),
        )
        .map_err(|error| {
            NotaError::other(format!(
                "Could not request the update from the editor: {error}"
            ))
        })?;
    }
    Ok(())
}

#[tauri::command]
pub fn nota_window_prepare_settings(_app: tauri::AppHandle) -> Result<()> {
    Ok(())
}

#[tauri::command]
pub fn nota_window_hide_settings(app: tauri::AppHandle) -> Result<()> {
    if window_host::current_role() == Some(WindowRole::Settings) {
        let mut snapshot = crate::session::read_current();
        snapshot.windows.settings = false;
        crate::session::save(&snapshot).map_err(NotaError::other)?;
        app.exit(0);
    }
    Ok(())
}

#[tauri::command]
pub async fn nota_window_open_about() -> Result<()> {
    let mut snapshot = crate::session::read_current();
    snapshot.windows.about = true;
    crate::session::save(&snapshot).map_err(NotaError::other)?;
    window_host::launch(WindowRole::About, None)
        .await
        .map(|_| ())
}

#[tauri::command]
pub fn nota_window_prepare_about(_app: tauri::AppHandle) -> Result<()> {
    Ok(())
}

#[tauri::command]
pub fn nota_window_hide_about(app: tauri::AppHandle) -> Result<()> {
    if window_host::current_role() == Some(WindowRole::About) {
        let mut snapshot = crate::session::read_current();
        snapshot.windows.about = false;
        crate::session::save(&snapshot).map_err(NotaError::other)?;
        app.exit(0);
    }
    Ok(())
}

#[tauri::command]
pub fn nota_quit(app: tauri::AppHandle) -> Result<()> {
    if window_host::current_role() == Some(WindowRole::Settings) {
        let owner_pid = window_host::owner_pid()
            .ok_or_else(|| NotaError::other("The owning editor window is unavailable"))?;
        crate::editor_window_host::request_quit(owner_pid)?;
        return Ok(());
    }
    crate::debug_log!("[nota] quit confirmed by frontend");
    app.exit(0);
    Ok(())
}
