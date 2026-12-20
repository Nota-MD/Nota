use std::path::Path;

use crate::error::{NotaError, Result};
use crate::pdf_print::PdfLayout;

#[cfg(target_os = "macos")]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
#[cfg(target_os = "macos")]
use std::time::Duration;

#[cfg(target_os = "macos")]
use objc2_app_kit::{NSPaperOrientation, NSPrintInfo, NSWindow};
#[cfg(target_os = "macos")]
use objc2_foundation::NSSize;
#[cfg(target_os = "macos")]
use objc2_web_kit::WKWebView;

#[cfg(any(target_os = "macos", test))]
fn millimeters_to_points(value: f64) -> f64 {
    value / 25.4 * 72.0
}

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
    crate::debug_log!(
        "[print] macos preview document path={} bytes={}",
        path.display(),
        html.len()
    );
    std::fs::write(
        &path,
        crate::print_preview::prepared_html_with_auto_print(html, base_dir, layout, false),
    )
    .map_err(|error| NotaError::other(format!("Could not prepare native printing: {error}")))?;
    let url = tauri::Url::from_file_path(&path)
        .map_err(|_| NotaError::other("Could not create the native print document URL"))?;
    let label = format!("nota-print-{stamp}");
    let cleanup_path = path.clone();
    let print_queued = Arc::new(AtomicBool::new(false));
    let loaded_guard = print_queued.clone();
    let result = tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::External(url))
        .title("Nota Print Preview")
        .inner_size(920.0, 720.0)
        .min_inner_size(640.0, 480.0)
        .on_page_load(move |window, payload| {
            crate::debug_log!(
                "[print] macos page load event={:?} url={}",
                payload.event(),
                payload.url()
            );
            if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
                || loaded_guard.swap(true, Ordering::AcqRel)
            {
                return;
            }
            let print_window = window.clone();
            std::thread::spawn(move || {
                // Let local styles, fonts, diagrams and images settle before
                // WKWebView creates its paginated native print operation.
                std::thread::sleep(Duration::from_millis(500));
                crate::debug_log!("[print] macos native print operation starting");
                let result = print_window.with_webview(move |webview| {
                    run_wkwebview_print(&webview, layout);
                });
                if let Err(error) = result {
                    crate::debug_log!(
                        "[print] macos could not access the preview WKWebView: {error}"
                    );
                }
            });
        })
        .build();

    match result {
        Ok(window) => {
            crate::debug_log!(
                "[print] macos preview window built label={} visible={:?}",
                label,
                window.is_visible()
            );
            window.on_window_event(move |event| {
                if matches!(
                    event,
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
                ) {
                    let _ = std::fs::remove_file(&cleanup_path);
                }
            });
            if let Err(error) = window.show() {
                return Err(NotaError::other(format!(
                    "Could not show the native print window: {error}"
                )));
            }
            if let Err(error) = window.set_focus() {
                crate::debug_log!("[print] macos preview focus failed: {error}");
            }
            crate::debug_log!(
                "[print] macos preview window shown visible={:?}",
                window.is_visible()
            );
            Ok(())
        }
        Err(error) => {
            let _ = std::fs::remove_file(&path);
            crate::debug_log!("[print] macos preview window build failed: {error}");
            Err(NotaError::other(format!(
                "Could not open the native print window: {error}"
            )))
        }
    }
}

#[cfg(target_os = "macos")]
fn run_wkwebview_print(webview: &tauri::webview::PlatformWebview, layout: PdfLayout) {
    let view_ptr = webview.inner().cast::<WKWebView>();
    let window_ptr = webview.ns_window().cast::<NSWindow>();
    if view_ptr.is_null() || window_ptr.is_null() {
        crate::debug_log!(
            "[print] macos native handles missing view={} window={}",
            !view_ptr.is_null(),
            !window_ptr.is_null()
        );
        return;
    }

    let (width, height) = if layout.horizontal_item {
        (layout.height_number_mi, layout.width_number_mi)
    } else {
        (layout.width_number_mi, layout.height_number_mi)
    };
    let print_info = NSPrintInfo::sharedPrintInfo();
    print_info.setPaperSize(NSSize {
        width: millimeters_to_points(width),
        height: millimeters_to_points(height),
    });
    print_info.setOrientation(if layout.horizontal_item {
        NSPaperOrientation::Landscape
    } else {
        NSPaperOrientation::Portrait
    });
    print_info.setLeftMargin(millimeters_to_points(layout.margin_left_mm));
    print_info.setRightMargin(millimeters_to_points(layout.margin_right_mm));
    print_info.setTopMargin(millimeters_to_points(layout.margin_top_mm));
    print_info.setBottomMargin(millimeters_to_points(layout.margin_bottom_mm));

    unsafe {
        let view = &*view_ptr;
        let window = &*window_ptr;
        let operation = view.printOperationWithPrintInfo(&print_info);
        operation.setCanSpawnSeparateThread(true);
        crate::debug_log!(
            "[print] macos print panel opening paper={}x{}mm margins={}/{}/{}/{}mm",
            width,
            height,
            layout.margin_top_mm,
            layout.margin_right_mm,
            layout.margin_bottom_mm,
            layout.margin_left_mm
        );
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            window,
            None,
            None,
            std::ptr::null_mut(),
        );
    }
    crate::debug_log!("[print] macos print panel dispatched");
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn print_geometry_uses_postscript_points() {
        assert!((millimeters_to_points(25.4) - 72.0).abs() < f64::EPSILON);
        assert!((millimeters_to_points(210.0) - 595.275_590_551_181_1).abs() < 0.000_001);
    }
}
