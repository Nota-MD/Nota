use std::path::Path;

use crate::error::{NotaError, Result};
use crate::pdf_print::PdfLayout;

#[cfg(target_os = "macos")]
pub fn open(
    app: &tauri::AppHandle,
    html: &str,
    base_dir: Option<&Path>,
    layout: PdfLayout,
) -> Result<()> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let path = print_preview_path(stamp)?;
    std::fs::write(
        &path,
        crate::print_preview::prepared_html(html, base_dir, layout),
    )
    .map_err(|error| NotaError::other(format!("Could not prepare native printing: {error}")))?;
    let url = tauri::Url::from_file_path(&path)
        .map_err(|_| NotaError::other("Could not create the native print document URL"))?;
    let label = format!("nota-print-{stamp}");
    let cleanup_path = path.clone();
    let result = tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::External(url))
        .title("Nota")
        .inner_size(920.0, 720.0)
        .min_inner_size(640.0, 480.0)
        .build();

    match result {
        Ok(window) => {
            window.on_window_event(move |event| {
                if matches!(
                    event,
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
                ) {
                    let _ = std::fs::remove_file(&cleanup_path);
                }
            });
            let _ = window.show();
            let _ = window.set_focus();
            Ok(())
        }
        Err(error) => {
            let _ = std::fs::remove_file(&path);
            Err(NotaError::other(format!(
                "Could not open the native print window: {error}"
            )))
        }
    }
}

#[cfg(target_os = "macos")]
fn print_preview_path(stamp: u128) -> Result<std::path::PathBuf> {
    let root = crate::paths::cache_dir()?.join("print");
    crate::paths::ensure_dir(&root)?;
    Ok(root.join(format!("nota-print-{}-{stamp}.html", std::process::id())))
}

#[cfg(not(target_os = "macos"))]
pub fn open(
    _app: &tauri::AppHandle,
    _html: &str,
    _base_dir: Option<&Path>,
    _layout: PdfLayout,
) -> Result<()> {
    Err(NotaError::other(
        "The native print window is available only on macOS",
    ))
}
