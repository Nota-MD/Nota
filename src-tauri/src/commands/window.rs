use tauri::{Emitter, Manager};

use crate::error::{NotaError, Result};
use crate::window_host::{self, WindowRole};

const MAIN_WINDOW: &str = "main";

fn parse_titlebar_color(value: &str) -> Result<tauri::window::Color> {
    let text = value.trim().to_ascii_lowercase();
    if let Some(hex) = text.strip_prefix('#') {
        let expanded = match hex.len() {
            3 => hex
                .chars()
                .flat_map(|character| [character, character])
                .collect::<String>(),
            6 | 8 => hex.to_owned(),
            _ => {
                return Err(NotaError::other(format!(
                    "Invalid titlebar color: {value}"
                )))
            }
        };
        let channel = |start: usize| {
            u8::from_str_radix(&expanded[start..start + 2], 16).map_err(|_| {
                NotaError::other(format!("Invalid titlebar color: {value}"))
            })
        };
        let alpha = if expanded.len() == 8 { channel(6)? } else { 255 };
        return Ok(tauri::window::Color(
            channel(0)?,
            channel(2)?,
            channel(4)?,
            alpha,
        ));
    }
    if let Some(inner) = text
        .strip_prefix("rgb(")
        .or_else(|| text.strip_prefix("rgba("))
        .and_then(|body| body.strip_suffix(')'))
    {
        let parts = inner.split(',').map(str::trim).collect::<Vec<_>>();
        if parts.len() == 3 || parts.len() == 4 {
            let channel = |part: &str| {
                part.parse::<f64>()
                    .ok()
                    .filter(|number| (0.0..=255.0).contains(number))
                    .map(|number| number.round() as u8)
                    .ok_or_else(|| {
                        NotaError::other(format!("Invalid titlebar color: {value}"))
                    })
            };
            let alpha = if parts.len() == 4 {
                (parts[3]
                    .parse::<f64>()
                    .ok()
                    .filter(|number| (0.0..=1.0).contains(number))
                    .map(|number| (number * 255.0).round() as u8))
                .ok_or_else(|| NotaError::other(format!("Invalid titlebar color: {value}")))?
            } else {
                255
            };
            return Ok(tauri::window::Color(
                channel(parts[0])?,
                channel(parts[1])?,
                channel(parts[2])?,
                alpha,
            ));
        }
    }
    Err(NotaError::other(format!(
        "Invalid titlebar color: {value}"
    )))
}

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
pub fn nota_window_set_titlebar_color(
    app: tauri::AppHandle,
    color: String,
) -> Result<()> {
    let parsed = parse_titlebar_color(&color)?;
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| NotaError::other("Main window is unavailable"))?;
    #[cfg(target_os = "macos")]
    {
        let dark = {
            let luminance = 0.2126 * f32::from(parsed.0)
                + 0.7152 * f32::from(parsed.1)
                + 0.0722 * f32::from(parsed.2);
            luminance < 128.0
        };
        window
            .set_background_color(Some(parsed))
            .map_err(|error| {
                NotaError::other(format!("Could not set the titlebar color: {error}"))
            })?;
        window
            .set_theme(Some(if dark {
                tauri::Theme::Dark
            } else {
                tauri::Theme::Light
            }))
            .map_err(|error| {
                NotaError::other(format!("Could not set the titlebar theme: {error}"))
            })?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, parsed);
    }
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
        app.exit(0);
    }
    Ok(())
}

#[tauri::command]
pub async fn nota_window_open_about() -> Result<()> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titlebar_colors_accept_css_hex_and_rgb_values() {
        let hex = parse_titlebar_color("#112233").unwrap();
        assert_eq!((hex.0, hex.1, hex.2, hex.3), (0x11, 0x22, 0x33, 255));
        let rgb = parse_titlebar_color("rgb(18, 52, 86)").unwrap();
        assert_eq!((rgb.0, rgb.1, rgb.2, rgb.3), (18, 52, 86, 255));
        let rgba = parse_titlebar_color("rgba(18, 52, 86, 0.5)").unwrap();
        assert_eq!(rgba.3, 128);
    }
}
