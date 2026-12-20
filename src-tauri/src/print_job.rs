use std::path::Path;
#[cfg(target_os = "linux")]
use std::path::PathBuf;
#[cfg(target_os = "linux")]
use std::time::Duration;

#[cfg(target_os = "linux")]
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::error::{NotaError, Result};
use crate::page_layout::ExportPageLayout;
#[cfg(target_os = "linux")]
use crate::proc::{run_capture, Ran, RunOpts};

#[derive(Debug, Clone, Serialize)]
pub struct PrinterInfo {
    pub name: String,

    pub description: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PrintEnvironment {
    pub cups_available: bool,

    pub problem: Option<String>,
    pub printers: Vec<PrinterInfo>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LayoutRequest {
    pub paper: String,
    pub landscape: bool,
    pub margin_mm: f64,
    pub page_layout: Option<ExportPageLayout>,
}

impl LayoutRequest {
    fn pdf_layout(&self) -> crate::pdf_print::PdfLayout {
        let (width_number_mi, height_number_mi) = resolve_paper_size(&self.paper);
        let fallback = if self.margin_mm.is_finite() {
            self.margin_mm.clamp(0.0, 60.0)
        } else {
            12.0
        };
        let margins = self
            .page_layout
            .and_then(ExportPageLayout::margins)
            .map(|margins| margins.millimeters());
        crate::pdf_print::PdfLayout {
            width_number_mi,
            height_number_mi,
            horizontal_item: self.landscape,
            margin_top_mm: margins.map_or(fallback, |value| value.top),
            margin_right_mm: margins.map_or(fallback, |value| value.right),
            margin_bottom_mm: margins.map_or(fallback, |value| value.bottom),
            margin_left_mm: margins.map_or(fallback, |value| value.left),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct PrintPreview {
    pub pdf: String,

    pub engine: String,
    pub page_count: usize,

    pub pages: Vec<String>,

    pub truncated: bool,
}

#[cfg(target_os = "linux")]
const MAX_PREVIEW_PAGES: usize = 40;

#[cfg(target_os = "linux")]
const PREVIEW_DPI: &str = "72";

#[cfg(target_os = "linux")]
fn create_preview_directory() -> Result<PathBuf> {
    let cache_root = crate::paths::cache_dir()?.join("print");
    crate::paths::ensure_dir(&cache_root)?;

    request_old(&cache_root);
    let name = format!(
        "{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    let preview_directory = cache_root.join(name);
    crate::paths::ensure_dir(&preview_directory)?;
    Ok(preview_directory)
}

#[cfg(target_os = "linux")]
fn request_old(root_2: &Path) {
    let Ok(read_2) = std::fs::read_dir(root_2) else {
        return;
    };
    for item in read_2.flatten() {
        let name = item.file_name();
        let name = name.to_string_lossy();
        if name.chars().all(|c| c.is_ascii_digit()) {
            let _ = std::fs::remove_dir_all(item.path());
        }
    }
}

fn resolve_paper_size(name_2: &str) -> (f64, f64) {
    match name_2.trim().to_ascii_lowercase().as_str() {
        "a5" => (148.0, 210.0),
        "b5" => (176.0, 250.0),
        "letter" => (215.9, 279.4),
        "legal" => (215.9, 355.6),
        _ => (210.0, 297.0),
    }
}

pub fn list_printers() -> PrintEnvironment {
    #[cfg(target_os = "linux")]
    {
        let result_3 = crate::cups::list_printers();
        PrintEnvironment {
            cups_available: result_3.available,
            problem: result_3.error_message,
            printers: result_3
                .printers
                .into_iter()
                .map(|p| PrinterInfo {
                    name: p.name,
                    description: p.description_data,
                    is_default: p.is_default,
                })
                .collect(),
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        PrintEnvironment {
            cups_available: false,
            problem: None,
            printers: Vec::new(),
        }
    }
}

pub fn ready_passive(
    app: &AppHandle,
    html: &str,
    base_dir: Option<&Path>,
    layout_2: LayoutRequest,
) -> Result<PrintPreview> {
    #[cfg(target_os = "linux")]
    {
        let preview_directory = create_preview_directory()?;
        let pdf = preview_directory.join("print.pdf");
        let engine = crate::pdf_render::render_2(
            app,
            html,
            base_dir,
            &pdf,
            layout_2.pdf_layout(),
        )?;

        let page_data = data_page(&pdf)?;
        let (pages, truncated) = out_lock_ignore_image(&pdf, &preview_directory, page_data)?;

        Ok(PrintPreview {
            pdf: pdf.to_string_lossy().to_string(),
            engine,
            page_count: page_data,
            pages,
            truncated,
        })
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, html, base_dir, layout_2);
        Err(NotaError::other(
            "In-app printing is currently available only on Linux through WebKitGTK. Export to PDF and use the system print dialog on this platform.",
        ))
    }
}

pub fn save_as(pdf: &Path, target: &Path) -> Result<String> {
    let root_2 = crate::paths::cache_dir()?.join("print");
    let source_3 = pdf
        .canonicalize()
        .map_err(|e| NotaError::other(format!("Print PDF not found: {e}")))?;
    let root_2 = root_2
        .canonicalize()
        .map_err(|e| NotaError::other(format!("Print cache directory not found: {e}")))?;
    if !source_3.starts_with(&root_2) {
        return Err(NotaError::other(
            "Refusing to save a file outside the print cache directory",
        ));
    }
    std::fs::copy(&source_3, target)
        .map_err(|e| NotaError::other(format!("Could not save the PDF: {e}")))?;
    Ok(target.to_string_lossy().to_string())
}

pub fn system_print(
    app: &AppHandle,
    html: &str,
    base_dir: Option<&Path>,
    layout_2: LayoutRequest,
) -> Result<()> {
    crate::debug_log!(
        "[print] system request paper={} landscape={} margin={}mm html_bytes={}",
        layout_2.paper,
        layout_2.landscape,
        layout_2.margin_mm,
        html.len()
    );
    let layout = layout_2.pdf_layout();
    #[cfg(target_os = "windows")]
    {
        return crate::print_preview::open(app, html, base_dir, layout);
    }
    #[cfg(target_os = "linux")]
    {
        return crate::pdf_print::print_html_dialog_with(app, html, base_dir, layout);
    }
    #[cfg(target_os = "macos")]
    {
        return crate::print_native::open(app, html, base_dir, layout);
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    {
        let _ = (app, html, base_dir, layout);
        Err(NotaError::other(
            "System printing is unavailable on this platform",
        ))
    }
}

#[cfg(target_os = "linux")]
fn data_page(pdf: &Path) -> Result<usize> {
    let arguments_value = vec![pdf.to_string_lossy().to_string()];
    match run_capture(
        "pdfinfo",
        &arguments_value,
        RunOpts::timeout(Duration::from_secs(10)),
    ) {
        Ran::Done {
            ok: true, stdout, ..
        } => stdout
            .lines()
            .find_map(|line| line.strip_prefix("Pages:"))
            .and_then(|n| n.trim().parse::<usize>().ok())
            .ok_or_else(|| {
                NotaError::other("pdfinfo did not report a page count; the PDF may be invalid")
            }),
        Ran::NoProgram => Err(NotaError::other(
            "pdfinfo is missing. Install poppler-utils to use in-app printing.",
        )),
        Ran::Timeout => Err(NotaError::other(
            "pdfinfo did not respond within 10 seconds",
        )),
        Ran::Done {
            ok: false, stderr, ..
        } => Err(NotaError::other(format!(
            "pdfinfo could not read this PDF: {}",
            stderr.trim()
        ))),
        Ran::Failed(e) => Err(NotaError::other(format!("Could not start pdfinfo: {e}"))),
    }
}

#[cfg(target_os = "linux")]
fn out_lock_ignore_image(
    pdf: &Path,
    preview_directory: &Path,
    page_data: usize,
) -> Result<(Vec<String>, bool)> {
    let need_out = page_data.min(MAX_PREVIEW_PAGES);
    let before_append = preview_directory.join("page");
    let arguments_value = vec![
        "-png".to_string(),
        "-r".to_string(),
        PREVIEW_DPI.to_string(),
        "-f".to_string(),
        "1".to_string(),
        "-l".to_string(),
        need_out.max(1).to_string(),
        pdf.to_string_lossy().to_string(),
        before_append.to_string_lossy().to_string(),
    ];
    match run_capture(
        "pdftoppm",
        &arguments_value,
        RunOpts::timeout(Duration::from_secs(120)),
    ) {
        Ran::Done { ok: true, .. } => {}
        Ran::NoProgram => {
            return Err(NotaError::other(
                "pdftoppm is missing. Install poppler-utils to use in-app print previews.",
            ))
        }
        Ran::Timeout => {
            return Err(NotaError::other(
                "pdftoppm took longer than 120 seconds to create previews",
            ))
        }
        Ran::Done {
            ok: false, stderr, ..
        } => {
            return Err(NotaError::other(format!(
                "pdftoppm failed to create previews: {}",
                stderr.trim()
            )))
        }
        Ran::Failed(e) => return Err(NotaError::other(format!("Could not start pdftoppm: {e}"))),
    }

    let mut file_3: Vec<(usize, PathBuf)> = std::fs::read_dir(preview_directory)
        .map_err(|e| NotaError::other(format!("Could not read the preview directory: {e}")))?
        .flatten()
        .filter_map(|item| {
            let path = item.path();
            let name = path.file_name()?.to_string_lossy().to_string();
            let data_character = name.strip_prefix("page-")?.strip_suffix(".png")?;
            Some((data_character.parse::<usize>().ok()?, path))
        })
        .collect();
    file_3.sort_by_key(|(n, _)| *n);

    let engine_2 = base64::engine::general_purpose::STANDARD;
    let mut out = Vec::with_capacity(file_3.len());
    for (_, path) in file_3 {
        let bytes = std::fs::read(&path)
            .map_err(|e| NotaError::other(format!("Could not read the preview image: {e}")))?;
        out.push(format!("data:image/png;base64,{}", engine_2.encode(bytes)));
    }

    if out.is_empty() && page_data > 0 {
        return Err(NotaError::other(
            "pdftoppm completed without producing any preview images",
        ));
    }
    Ok((out, page_data > need_out))
}

pub fn submit(pdf: &Path, printer: &str, copies: u32, ranges: Option<&str>) -> Result<String> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (pdf, printer, copies, ranges);
        return Err(NotaError::other(
            "In-app printing is currently available only on Linux",
        ));
    }
    #[cfg(target_os = "linux")]
    {
        crate::cups::submit(pdf, printer, copies, ranges)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_named_paper_sizes() {
        assert_eq!(resolve_paper_size("A4"), (210.0, 297.0));
        assert_eq!(resolve_paper_size(" a5 "), (148.0, 210.0));
        assert_eq!(resolve_paper_size("Letter"), (215.9, 279.4));

        assert_eq!(resolve_paper_size("babylon"), (210.0, 297.0));
    }

    #[test]
    fn cleanup_only_removes_numeric_print_directories() {
        let root_2 = std::env::temp_dir().join(format!("nota-print-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root_2);
        std::fs::create_dir_all(root_2.join("1712345678")).unwrap();
        std::fs::create_dir_all(root_2.join("别动我")).unwrap();
        request_old(&root_2);
        assert!(!root_2.join("1712345678").exists(), "纯数字目录该被清掉");
        assert!(root_2.join("别动我").exists(), "别的名字不许碰");
        let _ = std::fs::remove_dir_all(&root_2);
    }
}
