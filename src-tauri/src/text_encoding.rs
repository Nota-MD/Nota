use std::path::Path;

use chardetng::EncodingDetector;
use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, UTF_8};

use crate::error::{NotaError, Result};

pub const UTF8_ENCODING: &str = "UTF-8";

pub const COMMON_ENCODINGS: &[(&str, &str)] = &[
    ("UTF-8", "UTF-8 (universal)"),
    ("GBK", "GBK / GB2312 (Simplified Chinese)"),
    (
        "GB18030",
        "GB18030 (Simplified Chinese with rare characters)",
    ),
    ("Big5", "Big5 (Traditional Chinese)"),
    ("Shift_JIS", "Shift_JIS (Japanese)"),
    ("EUC-JP", "EUC-JP (Japanese)"),
    ("EUC-KR", "EUC-KR (Korean)"),
    ("UTF-16LE", "UTF-16 LE (Windows Notepad)"),
    ("UTF-16BE", "UTF-16 BE"),
    ("windows-1252", "Windows-1252 (Western European)"),
    ("ISO-8859-1", "ISO-8859-1 (Western European)"),
];

pub fn resolve_encoding(label: &str) -> Option<&'static Encoding> {
    Encoding::for_label(label.trim().as_bytes())
}

pub fn normalize_reverse_name(label: &str) -> Option<String> {
    resolve_encoding(label).map(|e| e.name().to_string())
}

pub fn read_file(path: &Path) -> Result<(String, String)> {
    let bytes = std::fs::read(path).map_err(|source| NotaError::Read {
        path: path.to_path_buf(),
        source,
    })?;
    if looks_binary(&bytes) {
        return Err(NotaError::other(format!(
            "Refusing to open probable binary file {}; Nota will not rewrite it as text",
            path.display()
        )));
    }
    Ok(guess_decode(&bytes))
}

fn looks_binary(bytes: &[u8]) -> bool {
    bytes.contains(&0)
}

pub fn an_encoding_read(path: &Path, label: &str) -> Result<String> {
    let encoding_2 = resolve_encoding(label)
        .ok_or_else(|| NotaError::other(format!("Unknown encoding: {label}")))?;
    let bytes = std::fs::read(path).map_err(|source| NotaError::Read {
        path: path.to_path_buf(),
        source,
    })?;
    let (text_2, _) = encoding_2.decode_without_bom_handling(&bytes);
    Ok(text_2.into_owned())
}

pub fn an_encoding_write(path: &Path, text_2: &str, label: &str) -> Result<()> {
    let encoding_2 = resolve_encoding(label)
        .ok_or_else(|| NotaError::other(format!("Unknown encoding: {label}")))?;
    let bytes = encoding_after_character_boundary(encoding_2, text_2);
    std::fs::write(path, bytes).map_err(|source| NotaError::Write {
        path: path.to_path_buf(),
        source,
    })
}

pub fn guess_decode(bytes: &[u8]) -> (String, String) {
    if let Some((encoding_2, bom_len)) = Encoding::for_bom(bytes) {
        let (text_2, _) = encoding_2.decode_without_bom_handling(&bytes[bom_len..]);
        return (text_2.into_owned(), encoding_2.name().to_string());
    }
    if let Ok(text_2) = std::str::from_utf8(bytes) {
        return (text_2.to_string(), UTF_8.name().to_string());
    }
    let mut probe_side_start = EncodingDetector::new();
    probe_side_start.feed(bytes, true);
    let encoding_2 = probe_side_start.guess(None, true);
    let (text_2, _, _) = encoding_2.decode(bytes);
    (text_2.into_owned(), encoding_2.name().to_string())
}

fn encoding_after_character_boundary(encoding_2: &'static Encoding, text_2: &str) -> Vec<u8> {
    if encoding_2 == UTF_16LE || encoding_2 == UTF_16BE {
        let mut out = Vec::with_capacity(text_2.len() * 2 + 2);
        out.extend_from_slice(if encoding_2 == UTF_16BE {
            &[0xFE, 0xFF]
        } else {
            &[0xFF, 0xFE]
        });
        for unit in text_2.encode_utf16() {
            let bytes = if encoding_2 == UTF_16BE {
                unit.to_be_bytes()
            } else {
                unit.to_le_bytes()
            };
            out.extend_from_slice(&bytes);
        }
        return out;
    }
    let (question, _, _) = encoding_2.encode(text_2);
    question.into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_encoding_aliases() {
        assert_eq!(normalize_reverse_name("gb2312").as_deref(), Some("GBK"));
        assert_eq!(normalize_reverse_name("gbk").as_deref(), Some("GBK"));
        assert_eq!(normalize_reverse_name("utf8").as_deref(), Some("UTF-8"));
        assert_eq!(
            normalize_reverse_name("  UTF-8  ").as_deref(),
            Some("UTF-8")
        );
        assert_eq!(normalize_reverse_name("这不是编码"), None);
    }

    #[test]
    fn detects_utf8() {
        assert_eq!(guess_decode(b"hello world").1, "UTF-8");
        assert_eq!(guess_decode("中文正文".as_bytes()).1, "UTF-8");
    }

    #[test]
    fn bom_is_written() {
        let le = encoding_after_character_boundary(UTF_16LE, "中文");
        let (text_2, encoding_name) = guess_decode(&le);
        assert_eq!(encoding_name, "UTF-16LE");
        assert_eq!(text_2, "中文");
    }

    #[test]
    fn gbk_round_trip() {
        let source_text = "中文笔记：一二三\n第二行\n";
        let bytes =
            encoding_after_character_boundary(resolve_encoding("gbk").unwrap(), source_text);

        assert!(bytes.len() >= source_text.chars().count() * 2 - 4);
        let (return_2, encoding_name) = guess_decode(&bytes);
        assert_eq!(return_2, source_text);
        assert_eq!(encoding_name, "GBK");
    }

    #[test]
    fn recognizes_common_encodings() {
        for table_before in ["big5", "shift_jis", "euc-kr", "utf-16le"] {
            assert!(
                resolve_encoding(table_before).is_some(),
                "{table_before} 应该认得出"
            );
        }
    }

    #[test]
    fn encoding_adds_utf16_bom_only_for_utf16() {
        let text = "abc";
        let le = encoding_after_character_boundary(UTF_16LE, text);
        assert_eq!(&le[..2], &[0xFF, 0xFE]);
        let be = encoding_after_character_boundary(UTF_16BE, text);
        assert_eq!(&be[..2], &[0xFE, 0xFF]);

        let u8 = encoding_after_character_boundary(UTF_8, text);
        assert_eq!(&u8[..1], b"a");
    }

    #[test]
    fn rejects_unknown_encoding() {
        let error = an_encoding_write(Path::new("/tmp/nota-不存在-的目录/x.txt"), "a", "乱写的");
        assert!(error.is_err(), "认不出的编码要先报错，而不是去写盘");
    }

    #[test]
    fn supports_common_encodings() {
        for (table_before, _) in COMMON_ENCODINGS {
            assert!(
                resolve_encoding(table_before).is_some(),
                "表里的 {table_before} 必须认得出"
            );
        }
    }

    #[test]
    fn detects_binary_nul() {
        assert!(looks_binary(b"%PDF-1.7\0binary"));
        assert!(!looks_binary("Markdown\n\t正文".as_bytes()));
    }
}
