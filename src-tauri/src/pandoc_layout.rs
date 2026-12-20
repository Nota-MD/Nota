use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use regex::{Captures, Regex};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::error::{NotaError, Result};
use crate::page_layout::ExportPageLayout;
use crate::pandoc_format::Format;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub(crate) fn apply_output_layout(
    format: Format,
    target: &Path,
    layout: Option<ExportPageLayout>,
) -> Result<()> {
    let Some(layout) = layout else {
        return Ok(());
    };
    if layout.is_identity() || !target.is_file() {
        return Ok(());
    }
    match format {
        Format::Docx => rewrite_zip(target, |name, xml| rewrite_docx_member(name, xml, layout)),
        Format::Odt => rewrite_zip(target, |name, xml| rewrite_odt_member(name, xml, layout)),
        Format::Rtf => rewrite_rtf(target, layout),
        _ => Ok(()),
    }
}

pub(crate) fn epub_layout_css(layout: Option<ExportPageLayout>) -> String {
    let Some(layout) = layout else {
        return String::new();
    };
    let mut rules = Vec::new();
    if let Some(margins) = layout.margins() {
        rules.push(format!(
            "body {{ margin: {:.2}px {:.2}px {:.2}px {:.2}px; }}",
            margins.top, margins.right, margins.bottom, margins.left
        ));
    }
    let scale = layout.scale();
    if (scale - 1.0).abs() > 0.0001 {
        rules.push(format!("body {{ zoom: {scale:.3}; }}"));
    }
    rules.join("\n")
}

pub(crate) fn append_latex_layout_args(
    args: &mut Vec<String>,
    format: Format,
    layout: Option<ExportPageLayout>,
) {
    if !matches!(format, Format::Latex | Format::Pdf) {
        return;
    }
    let Some(layout) = layout else {
        return;
    };
    if let Some(margins) = layout.margins() {
        let inches = |pixels: f64| pixels / 96.0;
        args.push(format!(
            "--variable=geometry=top={:.3}in,right={:.3}in,bottom={:.3}in,left={:.3}in",
            inches(margins.top),
            inches(margins.right),
            inches(margins.bottom),
            inches(margins.left),
        ));
    }
    let scale = layout.scale();
    if (scale - 1.0).abs() > 0.0001 {
        let target = 10.0 * scale;
        let sizes = [8.0_f64, 9.0, 10.0, 11.0, 12.0, 14.0, 17.0, 20.0];
        let size = sizes
            .into_iter()
            .min_by(|left, right| {
                (left - target)
                    .abs()
                    .total_cmp(&(right - target).abs())
            })
            .unwrap_or(10.0);
        args.push(format!("--variable=fontsize={size:.0}pt"));
    }
}

fn rewrite_docx_member(name: &str, xml: &str, layout: ExportPageLayout) -> Option<String> {
    match name {
        "word/document.xml" => {
            let mut output = xml.to_string();
            if let Some(margins) = layout.margins() {
                output = apply_docx_margins(&output, margins.twips());
            }
            output = scale_docx_fonts(&output, layout.scale());
            Some(output)
        }
        "word/styles.xml" | "word/footnotes.xml" | "word/endnotes.xml" => {
            Some(scale_docx_fonts(xml, layout.scale()))
        }
        _ => None,
    }
}

fn rewrite_odt_member(name: &str, xml: &str, layout: ExportPageLayout) -> Option<String> {
    if name != "styles.xml" && name != "content.xml" {
        return None;
    }
    let mut output = xml.to_string();
    if let Some(margins) = layout.margins() {
        output = apply_odt_margins(&output, margins.centimeters());
    }
    output = scale_odt_fonts(&output, layout.scale());
    Some(output)
}

fn rewrite_rtf(target: &Path, layout: ExportPageLayout) -> Result<()> {
    let bytes = fs::read(target).map_err(|error| {
        NotaError::other(format!(
            "Could not read the exported document for layout: {error}"
        ))
    })?;
    let text = String::from_utf8(bytes).map_err(|_| {
        NotaError::other("Could not read the exported RTF document as UTF-8")
    })?;
    let mut output = text;
    if let Some(margins) = layout.margins() {
        let twips = margins.twips();
        output = replace_control_number(&output, "margl", twips.left.round() as i64);
        output = replace_control_number(&output, "margr", twips.right.round() as i64);
        output = replace_control_number(&output, "margt", twips.top.round() as i64);
        output = replace_control_number(&output, "margb", twips.bottom.round() as i64);
    }
    if (layout.scale() - 1.0).abs() > 0.0001 {
        let pattern = Regex::new(r"\\fs(\d+)\b")
            .map_err(|error| NotaError::other(format!("Could not prepare the RTF layout: {error}")))?;
        output = pattern
            .replace_all(&output, |captures: &Captures<'_>| {
                let value = captures
                    .get(1)
                    .and_then(|match_value| match_value.as_str().parse::<f64>().ok())
                    .unwrap_or(0.0);
                format!(r"\fs{}", (value * layout.scale()).round().max(1.0) as i64)
            })
            .into_owned();
    }
    write_replacing(target, output.as_bytes())
}

fn replace_control_number(text: &str, control: &str, value: i64) -> String {
    let pattern = format!(r"\\{control}\d+");
    let Ok(regex) = Regex::new(&pattern) else {
        return text.to_string();
    };
    regex
        .replace_all(text, format!(r"\\{control}{value}"))
        .into_owned()
}

fn apply_docx_margins(xml: &str, margins: crate::page_layout::MarginFrame) -> String {
    let tag_pattern = Regex::new(r"<w:pgMar\b[^>]*>").expect("fixed DOCX margin pattern");
    let values = [
        ("w:top", margins.top.round() as i64),
        ("w:right", margins.right.round() as i64),
        ("w:bottom", margins.bottom.round() as i64),
        ("w:left", margins.left.round() as i64),
    ];
    if let Some(found) = tag_pattern.find(xml) {
        let mut tag = found.as_str().to_string();
        for (name, value) in values {
            tag = set_xml_attribute(&tag, name, &value.to_string());
        }
        let mut output = String::with_capacity(xml.len() + 16);
        output.push_str(&xml[..found.start()]);
        output.push_str(&tag);
        output.push_str(&xml[found.end()..]);
        return output;
    }
    let Some(position) = xml.rfind("</w:sectPr>") else {
        return xml.to_string();
    };
    let insert = format!(
        r#"<w:pgMar w:top="{}" w:right="{}" w:bottom="{}" w:left="{}"/>"#,
        values[0].1, values[1].1, values[2].1, values[3].1
    );
    let mut output = String::with_capacity(xml.len() + insert.len());
    output.push_str(&xml[..position]);
    output.push_str(&insert);
    output.push_str(&xml[position..]);
    output
}

fn scale_docx_fonts(xml: &str, scale: f64) -> String {
    if (scale - 1.0).abs() <= 0.0001 {
        return xml.to_string();
    }
    let pattern = Regex::new(r#"(w:(?:sz|szCs)\b[^>]*?w:val=")(\d+)(")"#)
        .expect("fixed DOCX font pattern");
    pattern
        .replace_all(xml, |captures: &Captures<'_>| {
            let value = captures
                .get(2)
                .and_then(|match_value| match_value.as_str().parse::<f64>().ok())
                .unwrap_or(0.0);
            format!(
                "{}{}{}",
                captures.get(1).map_or("", |value| value.as_str()),
                (value * scale).round().max(1.0) as i64,
                captures.get(3).map_or("", |value| value.as_str()),
            )
        })
        .into_owned()
}

fn apply_odt_margins(xml: &str, margins: crate::page_layout::MarginFrame) -> String {
    let tag_pattern =
        Regex::new(r"<style:page-layout-properties\b[^>]*>").expect("fixed ODT margin pattern");
    let Some(found) = tag_pattern.find(xml) else {
        return xml.to_string();
    };
    let values = [
        ("fo:margin-top", format_measurement(margins.top, "cm")),
        ("fo:margin-right", format_measurement(margins.right, "cm")),
        ("fo:margin-bottom", format_measurement(margins.bottom, "cm")),
        ("fo:margin-left", format_measurement(margins.left, "cm")),
    ];
    let mut tag = found.as_str().to_string();
    for (name, value) in values {
        tag = set_xml_attribute(&tag, name, &value);
    }
    let mut output = String::with_capacity(xml.len() + 32);
    output.push_str(&xml[..found.start()]);
    output.push_str(&tag);
    output.push_str(&xml[found.end()..]);
    output
}

fn scale_odt_fonts(xml: &str, scale: f64) -> String {
    if (scale - 1.0).abs() <= 0.0001 {
        return xml.to_string();
    }
    let pattern = Regex::new(
        r#"(fo:font-size|style:font-size-asian|style:font-size-complex)="([0-9]+(?:\.[0-9]+)?)pt""#,
    )
    .expect("fixed ODT font pattern");
    pattern
        .replace_all(xml, |captures: &Captures<'_>| {
            let value = captures
                .get(2)
                .and_then(|match_value| match_value.as_str().parse::<f64>().ok())
                .unwrap_or(0.0);
            format!(
                r#"{}="{}pt""#,
                captures.get(1).map_or("", |value| value.as_str()),
                format_number(value * scale),
            )
        })
        .into_owned()
}

fn set_xml_attribute(tag: &str, name: &str, value: &str) -> String {
    let escaped = regex::escape(name);
    let pattern = Regex::new(&format!(r#"\b{escaped}="[^"]*""#))
        .expect("fixed XML attribute pattern");
    if pattern.is_match(tag) {
        return pattern
            .replace(tag, format!(r#"{name}="{value}""#))
            .into_owned();
    }
    let insertion = if let Some(position) = tag.rfind("/>") {
        position
    } else if let Some(position) = tag.rfind('>') {
        position
    } else {
        tag.len()
    };
    let mut output = String::with_capacity(tag.len() + name.len() + value.len() + 4);
    output.push_str(&tag[..insertion]);
    output.push_str(&format!(r#" {name}="{value}""#));
    output.push_str(&tag[insertion..]);
    output
}

fn format_measurement(value: f64, unit: &str) -> String {
    format!("{}{unit}", format_number(value))
}

fn format_number(value: f64) -> String {
    let rounded = (value * 1000.0).round() / 1000.0;
    let mut text = format!("{rounded:.3}");
    while text.contains('.') && text.ends_with('0') {
        text.pop();
    }
    if text.ends_with('.') {
        text.pop();
    }
    text
}

fn rewrite_zip<F>(target: &Path, mut transform: F) -> Result<()>
where
    F: FnMut(&str, &str) -> Option<String>,
{
    let source = File::open(target).map_err(|error| {
        NotaError::other(format!(
            "Could not open the exported document for layout: {error}"
        ))
    })?;
    let mut archive = ZipArchive::new(source).map_err(|error| {
        NotaError::other(format!(
            "Could not inspect the exported document archive: {error}"
        ))
    })?;
    let temporary = temporary_path(target);
    let destination = File::create(&temporary).map_err(|error| {
        NotaError::other(format!(
            "Could not create the layout staging document: {error}"
        ))
    })?;
    let mut writer = ZipWriter::new(destination);
    let result = (|| -> Result<()> {
        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).map_err(|error| {
                NotaError::other(format!(
                    "Could not read an exported document member: {error}"
                ))
            })?;
            let name = entry.name().to_string();
            let compression = entry.compression();
            if name.ends_with(".xml") {
                let mut xml = String::new();
                entry.read_to_string(&mut xml).map_err(|error| {
                    NotaError::other(format!(
                        "Could not read exported XML member {name}: {error}"
                    ))
                })?;
                let content = transform(&name, &xml).unwrap_or(xml);
                let options = SimpleFileOptions::default().compression_method(compression);
                writer.start_file(&name, options).map_err(|error| {
                    NotaError::other(format!(
                        "Could not stage exported XML member {name}: {error}"
                    ))
                })?;
                writer.write_all(content.as_bytes()).map_err(|error| {
                    NotaError::other(format!(
                        "Could not write staged exported XML member {name}: {error}"
                    ))
                })?;
            } else {
                writer.raw_copy_file(entry).map_err(|error| {
                    NotaError::other(format!(
                        "Could not copy exported document member {name}: {error}"
                    ))
                })?;
            }
        }
        writer.finish().map_err(|error| {
            NotaError::other(format!(
                "Could not finish the layout staging document: {error}"
            ))
        })?;
        Ok(())
    })();
    if let Err(error) = result {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    drop(archive);
    replace_file(&temporary, target)
}

fn temporary_path(target: &Path) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let count = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    target.with_extension(format!(
        "nota-layout-{}-{stamp}-{count}.tmp",
        std::process::id()
    ))
}

fn replace_file(source: &Path, target: &Path) -> Result<()> {
    let backup = target.with_extension(format!(
        "nota-layout-{}.bak",
        std::process::id()
    ));
    let _ = fs::remove_file(&backup);
    let had_target = target.exists();
    if had_target {
        fs::rename(target, &backup).map_err(|error| {
            let _ = fs::remove_file(source);
            NotaError::other(format!(
                "Could not stage the existing export for replacement: {error}"
            ))
        })?;
    }
    if let Err(error) = fs::rename(source, target) {
        if had_target {
            let _ = fs::rename(&backup, target);
        }
        let _ = fs::remove_file(source);
        return Err(NotaError::other(format!(
            "Could not replace the exported document with its layout: {error}"
        )));
    }
    if had_target {
        let _ = fs::remove_file(&backup);
    }
    Ok(())
}

fn write_replacing(target: &Path, bytes: &[u8]) -> Result<()> {
    let temporary = temporary_path(target);
    fs::write(&temporary, bytes).map_err(|error| {
        NotaError::other(format!(
            "Could not write the layout staging document: {error}"
        ))
    })?;
    replace_file(&temporary, target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::page_layout::PageMargins;
    use std::io::Cursor;
    use zip::CompressionMethod;

    fn layout() -> ExportPageLayout {
        ExportPageLayout {
            margins: Some(PageMargins {
                top: 48.0,
                right: 56.0,
                bottom: 120.0,
                left: 56.0,
            }),
            scale: Some(1.25),
        }
    }

    #[test]
    fn docx_margins_are_replaced_in_twips() {
        let xml = r#"<w:sectPr><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720"/></w:sectPr>"#;
        let output = apply_docx_margins(xml, layout().margins().unwrap().twips());
        assert!(output.contains(r#"w:top="720""#));
        assert!(output.contains(r#"w:right="840""#));
        assert!(output.contains(r#"w:bottom="1800""#));
        assert!(output.contains(r#"w:left="840""#));
        assert!(output.contains(r#"w:header="720""#));
    }

    #[test]
    fn docx_margins_are_inserted_when_pandoc_omits_them() {
        let xml = r#"<w:document><w:body><w:sectPr><w:pgSz w:w="11906"/></w:sectPr></w:body></w:document>"#;
        let output = apply_docx_margins(xml, layout().margins().unwrap().twips());
        assert!(output.contains(r#"<w:pgMar w:top="720" w:right="840" w:bottom="1800" w:left="840"/>"#));
    }

    #[test]
    fn docx_font_sizes_scale_with_the_editor_zoom() {
        let xml = r#"<w:style><w:sz w:val="24"/><w:szCs w:val="20"/></w:style>"#;
        let output = scale_docx_fonts(xml, 1.25);
        assert!(output.contains(r#"<w:sz w:val="30"/>"#));
        assert!(output.contains(r#"<w:szCs w:val="25"/>"#));
    }

    #[test]
    fn odt_margins_and_fonts_receive_the_same_layout() {
        let xml = r#"<style:style><style:page-layout-properties fo:margin-top="2cm" fo:margin-left="2cm"/><style:text-properties fo:font-size="12pt"/></style:style>"#;
        let output = rewrite_odt_member("styles.xml", xml, layout()).expect("ODT rewrite");
        assert!(output.contains(r#"fo:margin-top="1.27cm""#));
        assert!(output.contains(r#"fo:margin-right="1.482cm""#));
        assert!(output.contains(r#"fo:margin-bottom="3.175cm""#));
        assert!(output.contains(r#"fo:margin-left="1.482cm""#));
        assert!(output.contains(r#"fo:font-size="15pt""#));
    }

    #[test]
    fn rtf_columns_and_font_sizes_follow_the_layout() {
        let temp = temporary_path(Path::new("layout.rtf"));
        fs::write(
            &temp,
            r"{\rtf1\paperw11906\margl1440\margr1440\margt1440\margb1440\fs24 text}",
        )
        .unwrap();
        rewrite_rtf(&temp, layout()).unwrap();
        let output = fs::read_to_string(&temp).unwrap();
        let _ = fs::remove_file(&temp);
        assert!(output.contains(r"\margl840"));
        assert!(output.contains(r"\margr840"));
        assert!(output.contains(r"\margt720"));
        assert!(output.contains(r"\margb1800"));
        assert!(output.contains(r"\fs30"));
    }

    #[test]
    fn latex_receives_geometry_and_font_arguments() {
        let mut args = Vec::new();
        append_latex_layout_args(&mut args, Format::Latex, Some(layout()));
        assert!(args.iter().any(|arg| arg.starts_with("--variable=geometry=")));
        assert!(args.iter().any(|arg| arg == "--variable=fontsize=12pt"));
    }

    #[test]
    fn epub_layout_css_carries_margins_and_zoom() {
        let css = epub_layout_css(Some(layout()));
        assert!(css.contains("margin: 48.00px 56.00px 120.00px 56.00px"));
        assert!(css.contains("zoom: 1.250"));
    }

    #[test]
    fn docx_archive_rewrite_preserves_other_members() {
        let directory = std::env::temp_dir().join(format!(
            "nota-docx-layout-{}-{}",
            std::process::id(),
            TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&directory).unwrap();
        let target = directory.join("sample.docx");
        let mut bytes = Cursor::new(Vec::new());
        {
            let mut writer = ZipWriter::new(&mut bytes);
            let options = SimpleFileOptions::default()
                .compression_method(CompressionMethod::Deflated);
            writer.start_file("word/document.xml", options).unwrap();
            writer
                .write_all(
                    br#"<w:document><w:body><w:sectPr><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>"#,
                )
                .unwrap();
            writer.start_file("word/media/image.txt", options).unwrap();
            writer.write_all(b"keep-me").unwrap();
            writer.finish().unwrap();
        }
        fs::write(&target, bytes.into_inner()).unwrap();
        apply_output_layout(Format::Docx, &target, Some(layout())).unwrap();

        let file = File::open(&target).unwrap();
        let mut archive = ZipArchive::new(file).unwrap();
        let mut document = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document)
            .unwrap();
        assert!(document.contains(r#"w:top="720""#));
        let mut media = String::new();
        archive
            .by_name("word/media/image.txt")
            .unwrap()
            .read_to_string(&mut media)
            .unwrap();
        assert_eq!(media, "keep-me");
        drop(archive);
        let _ = fs::remove_dir_all(directory);
    }
}
