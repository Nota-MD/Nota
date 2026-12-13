use std::path::Path;

use crate::error::{NotaError, Result};
use crate::pdf_print::PdfLayout;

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
    let margin = layout.edit_sentence_number_mi;
    let mut extra = format!(
        "<style data-nota-native-preview>@page {{ size: {width}mm {height}mm; margin: {margin}mm; }}\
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
pub fn open(html: &str, base_dir: Option<&Path>, layout: PdfLayout) -> Result<()> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let path = std::env::temp_dir().join(format!(
        "nota-print-preview-{}-{stamp}.html",
        std::process::id()
    ));
    std::fs::write(&path, prepared_html(html, base_dir, layout)).map_err(|error| {
        NotaError::other(format!("Could not write the native print preview: {error}"))
    })?;
    let url = tauri::Url::from_file_path(&path)
        .map_err(|_| NotaError::other("Could not create the native print preview URL"))?;
    let browser = windows_browser()?;
    crate::proc::visible_command(browser)
        .arg("--new-window")
        .arg(url.as_str())
        .spawn()
        .map_err(|error| {
            NotaError::other(format!(
                "Could not open Microsoft Edge for native print preview: {error}"
            ))
        })?;
    Ok(())
}

#[cfg(target_os = "windows")]
fn windows_browser() -> Result<std::path::PathBuf> {
    for key in ["ProgramFiles(x86)", "ProgramFiles", "LocalAppData"] {
        let Ok(root) = std::env::var(key) else {
            continue;
        };
        let candidate = std::path::PathBuf::from(root)
            .join("Microsoft")
            .join("Edge")
            .join("Application")
            .join("msedge.exe");
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    let command = std::path::PathBuf::from("msedge.exe");
    Ok(command)
}

#[cfg(not(target_os = "windows"))]
pub fn open(_html: &str, _base_dir: Option<&Path>, _layout: PdfLayout) -> Result<()> {
    Err(NotaError::other(
        "Native print preview is available only on Windows",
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
