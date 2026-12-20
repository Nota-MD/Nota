use std::path::Path;

use crate::error::{NotaError, Result};
use crate::pdf_print::PdfLayout;
#[cfg(target_os = "windows")]
use tauri::Manager;

pub fn prepared_html(html: &str, base_dir: Option<&Path>, layout: PdfLayout) -> String {
    prepared_html_with_auto_print(html, base_dir, layout, true)
}

pub fn prepared_html_with_auto_print(
    html: &str,
    base_dir: Option<&Path>,
    layout: PdfLayout,
    auto_print: bool,
) -> String {
    let (width, height) = if layout.horizontal_item {
        (layout.height_number_mi, layout.width_number_mi)
    } else {
        (layout.width_number_mi, layout.height_number_mi)
    };
    let top = layout.margin_top_mm;
    let right = layout.margin_right_mm;
    let bottom = layout.margin_bottom_mm;
    let left = layout.margin_left_mm;
    let margin = if (top - right).abs() < 0.0001
        && (top - bottom).abs() < 0.0001
        && (top - left).abs() < 0.0001
    {
        format!("{top}mm")
    } else {
        format!("{top}mm {right}mm {bottom}mm {left}mm")
    };
    let mut extra = format!(
        "<style data-nota-native-preview>@page {{ size: {width}mm {height}mm; margin: {margin}; }}\
         html {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}\
         body {{ margin: 0; background: #fff; }}</style>"
    );
    if let Some(directory) = base_dir {
        if let Ok(base) = tauri::Url::from_directory_path(directory) {
            extra.push_str(&format!("<base href=\"{}\">", base.as_str()));
        }
    }
    if auto_print {
        extra.push_str(
            "<script data-nota-native-preview>window.addEventListener('load',function(){\
             setTimeout(function(){window.focus();window.print();},250);});</script>",
        );
    }
    if let Some(at) = html.to_ascii_lowercase().rfind("</head>") {
        let mut output = String::with_capacity(html.len() + extra.len());
        output.push_str(&html[..at]);
        output.push_str(&extra);
        output.push_str(&html[at..]);
        output
    } else {
        format!("{extra}{html}")
    }
}

#[cfg(target_os = "windows")]
const PRINT_WINDOW_LABEL: &str = "nota-print-preview";

#[cfg(target_os = "windows")]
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
    let path = std::env::temp_dir().join(format!(
        "nota-print-preview-{}.html",
        std::process::id()
    ));
    std::fs::write(
        &path,
        prepared_html_with_auto_print(html, base_dir, layout, false),
    )
    .map_err(|error| {
        NotaError::other(format!("Could not write the native print document: {error}"))
    })?;
    let mut url = tauri::Url::from_file_path(&path)
        .map_err(|_| NotaError::other("Could not create the native print preview URL"))?;
    url.set_query(Some(&format!("stamp={stamp}")));

    if let Some(window) = app.get_webview_window(PRINT_WINDOW_LABEL) {
        window.navigate(url).map_err(|error| {
            NotaError::other(format!("Could not reload the print document: {error}"))
        })?;
        return Ok(());
    }

    tauri::WebviewWindowBuilder::new(
        app,
        PRINT_WINDOW_LABEL,
        tauri::WebviewUrl::External(url),
    )
    .title("Nota Print")
    .inner_size(920.0, 720.0)
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .decorations(false)
    .resizable(false)
    .on_page_load(|window, payload| {
        if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            || payload.url().scheme() != "file"
        {
            return;
        }
        crate::debug_log!("[print] windows WebView2 document ready; opening system print UI");
        if let Err(error) = window.with_webview(|webview| {
            run_webview2_system_print(&webview);
        }) {
            crate::debug_log!("[print] windows print WebView unavailable: {error}");
        }
    })
    .build()
    .map_err(|error| {
        NotaError::other(format!("Could not create the Windows print window: {error}"))
    })?;
    Ok(())
}

#[cfg(target_os = "windows")]
fn run_webview2_system_print(webview: &tauri::webview::PlatformWebview) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM, ICoreWebView2_16,
    };
    use windows_core::{HSTRING, Interface as _};

    let controller = webview.controller();
    let result = (|| -> std::result::Result<(), String> {
        let core = unsafe { controller.CoreWebView2() }
            .map_err(|error| format!("CoreWebView2 unavailable: {error}"))?;
        if let Ok(webview16) = core.cast::<ICoreWebView2_16>() {
            return unsafe { webview16.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM) }
                .map_err(|error| format!("ShowPrintUI failed: {error}"));
        }
        crate::debug_log!(
            "[print] WebView2 runtime lacks ICoreWebView2_16; falling back to WebView2 window.print"
        );
        unsafe {
            core.ExecuteScript(
                &HSTRING::from("window.focus(); window.print();"),
                None,
            )
        }
        .map_err(|error| format!("WebView2 window.print failed: {error}"))
    })();
    if let Err(error) = result {
        crate::debug_log!("[print] windows native print failed: {error}");
    }
}

#[cfg(not(target_os = "windows"))]
pub fn open(
    _app: &tauri::AppHandle,
    _html: &str,
    _base_dir: Option<&Path>,
    _layout: PdfLayout,
) -> Result<()> {
    Err(NotaError::other(
        "Native WebView2 printing is available only on Windows",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_html_adds_page_geometry_and_auto_print() {
        let html = prepared_html(
            "<html><head><title>x</title></head><body>x</body></html>",
            None,
            PdfLayout::default(),
        );
        assert!(html.contains("@page { size: 210mm 297mm; margin: 12mm; }"));
        assert!(html.contains("window.print()"));
    }

    #[test]
    fn preview_html_can_leave_printing_to_the_platform() {
        let html = prepared_html_with_auto_print(
            "<html><head><title>x</title></head><body>x</body></html>",
            None,
            PdfLayout::default(),
            false,
        );
        assert!(html.contains("@page { size: 210mm 297mm; margin: 12mm; }"));
        assert!(!html.contains("window.print()"));
    }
}
