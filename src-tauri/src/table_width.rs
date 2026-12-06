use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::NotaError;
use crate::paths;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TableWidthRecord {
    pub document_2: PathBuf,

    pub fingerprint_2: String,

    pub width_2: Vec<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct TableWidthArchive {
    #[serde(default)]
    widths: BTreeMap<String, BTreeMap<String, Vec<u32>>>,
}

const FILE_HEADER: &str = "# Nota table width sidecar data.\n# Deleting this file resets all tables to automatic widths without changing Markdown files.\n# Records are keyed by document path and become inactive when a document moves.\n";

fn path_check(document_2: &Path) -> String {
    document_2.to_string_lossy().into_owned()
}

fn expand_start(archive_2: TableWidthArchive) -> Vec<TableWidthRecord> {
    let mut out = Vec::new();
    for (path_3, table_list) in archive_2.widths {
        for (fingerprint_2, width_2) in table_list {
            out.push(TableWidthRecord {
                document_2: PathBuf::from(path_3.as_str()),
                fingerprint_2,
                width_2,
            });
        }
    }
    out
}

fn receive_long(record_path_list: &[TableWidthRecord]) -> TableWidthArchive {
    let mut archive_2 = TableWidthArchive::default();
    for r in record_path_list {
        if r.width_2.is_empty() {
            continue;
        }
        archive_2
            .widths
            .entry(path_check(&r.document_2))
            .or_default()
            .insert(r.fingerprint_2.clone(), r.width_2.clone());
    }
    archive_2
}

pub fn from_text(text: &str) -> Vec<TableWidthRecord> {
    expand_start(toml::from_str::<TableWidthArchive>(text).unwrap_or_default())
}

pub fn to_text(record_path_list: &[TableWidthRecord]) -> Result<String, String> {
    archive_to_text(&receive_long(record_path_list))
}

fn archive_to_text(archive_2: &TableWidthArchive) -> Result<String, String> {
    let body = toml::to_string_pretty(archive_2)
        .map_err(|e| format!("Could not serialize table widths as TOML (internal error): {e}"))?;
    Ok(format!("{FILE_HEADER}{body}"))
}

fn read_archive_2(side_carrier: &Path) -> TableWidthArchive {
    let Ok(text) = std::fs::read_to_string(side_carrier) else {
        return TableWidthArchive::default();
    };
    match toml::from_str::<TableWidthArchive>(&text) {
        Ok(s) => s,
        Err(e) => {
            crate::debug_log!(
                "[nota] table-width file unreadable; using empty state: {}: {e}",
                side_carrier.display()
            );
            TableWidthArchive::default()
        }
    }
}

fn write_archive(side_carrier: &Path, archive_2: &TableWidthArchive) -> Result<(), NotaError> {
    let text = archive_to_text(archive_2).map_err(NotaError::other)?;
    if let Some(service) = side_carrier.parent() {
        paths::ensure_dir(service)?;
    }

    std::fs::write(side_carrier, text).map_err(|source| NotaError::Write {
        path: side_carrier.to_path_buf(),
        source,
    })
}

fn error_message(error: NotaError) -> String {
    format!("Could not save table widths: {error}")
}

pub fn read_2() -> Vec<TableWidthRecord> {
    match paths::table_widths_file() {
        Ok(side_carrier) => read_file_2(&side_carrier),

        Err(e) => {
            crate::debug_log!("[nota] table-width path unavailable; using empty state: {e}");
            Vec::new()
        }
    }
}

pub fn read_file_2(side_carrier: &Path) -> Vec<TableWidthRecord> {
    expand_start(read_archive_2(side_carrier))
}

pub fn write_file_2(
    side_carrier: &Path,
    record_path_list: &[TableWidthRecord],
) -> Result<(), String> {
    write_archive(side_carrier, &receive_long(record_path_list)).map_err(error_message)
}

pub fn get_2(document_2: &Path) -> Vec<TableWidthRecord> {
    match paths::table_widths_file() {
        Ok(side_carrier) => get_file(&side_carrier, document_2),
        Err(e) => {
            crate::debug_log!("[nota] table-width path unavailable; using empty state: {e}");
            Vec::new()
        }
    }
}

pub fn get_file(side_carrier: &Path, document_2: &Path) -> Vec<TableWidthRecord> {
    let mut archive_2 = read_archive_2(side_carrier);
    match archive_2.widths.remove(&path_check(document_2)) {
        Some(table_list) => table_list
            .into_iter()
            .map(|(fingerprint_2, width_2)| TableWidthRecord {
                document_2: document_2.to_path_buf(),
                fingerprint_2,
                width_2,
            })
            .collect(),
        None => Vec::new(),
    }
}

pub fn record(document_2: &Path, fingerprint_2: &str, width_2: &[u32]) -> Result<(), String> {
    record_file(
        &paths::table_widths_file().map_err(error_message)?,
        document_2,
        fingerprint_2,
        width_2,
    )
}

pub fn record_file(
    side_carrier: &Path,
    document_2: &Path,
    fingerprint_2: &str,
    width_2: &[u32],
) -> Result<(), String> {
    let mut archive_2 = read_archive_2(side_carrier);
    let value_2 = path_check(document_2);

    let source_incoming_one_item = archive_2
        .widths
        .get(&value_2)
        .and_then(|table_list| table_list.get(fingerprint_2));
    let need_write = if width_2.is_empty() {
        None
    } else {
        Some(width_2.to_vec())
    };

    if source_incoming_one_item == need_write.as_ref() {
        return Ok(());
    }

    let table_list = archive_2.widths.entry(value_2.clone()).or_default();
    match need_write {
        Some(width) => {
            table_list.insert(fingerprint_2.to_string(), width);
        }
        None => {
            table_list.remove(fingerprint_2);
        }
    }

    if archive_2
        .widths
        .get(&value_2)
        .is_some_and(|table_list| table_list.is_empty())
    {
        archive_2.widths.remove(&value_2);
    }

    write_archive(side_carrier, &archive_2).map_err(error_message)
}

pub fn forget(document_2: &Path) -> Result<(), String> {
    forget_file(
        &paths::table_widths_file().map_err(error_message)?,
        document_2,
    )
}

pub fn replace_path(old: &Path, new: &Path) -> Result<(), String> {
    replace_path_file(
        &paths::table_widths_file().map_err(error_message)?,
        old,
        new,
    )
}

pub fn replace_path_file(side_carrier: &Path, old: &Path, new: &Path) -> Result<(), String> {
    let old_check = path_check(old);
    let new_check = path_check(new);
    if old_check == new_check {
        return Ok(());
    }

    let mut archive_2 = read_archive_2(side_carrier);
    let table_list = match archive_2.widths.remove(&old_check) {
        Some(table_list) => table_list,
        None => return Ok(()),
    };

    archive_2.widths.insert(new_check, table_list);
    write_archive(side_carrier, &archive_2).map_err(error_message)
}

pub fn forget_file(side_carrier: &Path, document_2: &Path) -> Result<(), String> {
    let mut archive_2 = read_archive_2(side_carrier);
    if archive_2.widths.remove(&path_check(document_2)).is_none() {
        return Ok(());
    }
    write_archive(side_carrier, &archive_2).map_err(error_message)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn temp_directory(name: &str) -> PathBuf {
        static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let position_one = format!(
            "{}-{}-{}",
            std::process::id(),
            TEST_SEQUENCE.fetch_add(1, Ordering::Relaxed),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        let directory_2 = std::env::temp_dir().join(format!("nota-表格宽度-{position_one}-{name}"));
        std::fs::create_dir_all(&directory_2).expect("建临时目录");
        directory_2
    }

    fn receive_probe(directory_2: &Path) {
        let _ = std::fs::remove_dir_all(directory_2);
    }

    #[test]
    fn reading_missing_file_returns_empty() {
        let directory_2 = temp_directory("读不到");
        let side_carrier = directory_2.join("宽度.toml");

        assert!(read_file_2(&side_carrier).is_empty(), "文件不在就该是空的");
        assert!(from_text("").is_empty(), "空文本也是空的");
        assert!(
            from_text(FILE_HEADER).is_empty(),
            "只有注释的文件同样是空的"
        );
        assert!(get_file(&side_carrier, &directory_2.join("没记过.md")).is_empty());

        receive_probe(&directory_2);
    }

    #[test]
    fn width_records_round_trip() {
        let directory_2 = temp_directory("往返");
        let side_carrier = directory_2.join("侧车.toml");
        let document_2 = directory_2.join("第一章 绪论.md");
        let record_path_list = vec![
            TableWidthRecord {
                document_2: document_2.clone(),
                fingerprint_2: "表头:姓名|年龄|备注".to_string(),
                width_2: vec![160, 240, 96],
            },
            TableWidthRecord {
                document_2: document_2.clone(),
                fingerprint_2: "第二张表".to_string(),
                width_2: vec![80],
            },
        ];

        write_file_2(&side_carrier, &record_path_list).expect("写盘");

        let text_2 = std::fs::read_to_string(&side_carrier).expect("读盘");
        assert!(
            text_2.contains("第一章 绪论.md"),
            "路径要在文件里：{text_2}"
        );
        assert!(
            text_2.contains("表头:姓名|年龄|备注"),
            "中文指纹要在文件里：{text_2}"
        );
        assert!(text_2.starts_with('#'), "文件头要在最前面：{text_2}");

        let return_2 = read_file_2(&side_carrier);
        assert_eq!(return_2.len(), 2);
        assert!(
            return_2.contains(&record_path_list[0]),
            "往返要一模一样：{return_2:?}"
        );
        assert!(return_2.contains(&record_path_list[1]));
        assert_eq!(
            get_file(&side_carrier, &document_2).len(),
            2,
            "同一份文档的两条都取得到"
        );

        assert_eq!(
            to_text(&record_path_list).unwrap(),
            to_text(&read_file_2(&side_carrier)).unwrap()
        );

        receive_probe(&directory_2);
    }

    #[test]
    fn same_document_and_fingerprint_replaces_record() {
        let directory_2 = temp_directory("覆盖");
        let side_carrier = directory_2.join("侧车.toml");
        let document_2 = directory_2.join("笔记.md");

        record_file(&side_carrier, &document_2, "表一", &[100, 200]).unwrap();
        record_file(&side_carrier, &document_2, "表一", &[300]).unwrap();

        let get_return = get_file(&side_carrier, &document_2);
        assert_eq!(
            get_return.len(),
            1,
            "同文档同指纹只能有一条：{get_return:?}"
        );
        assert_eq!(get_return[0].width_2, vec![300], "留下的是后记的那一份");

        record_file(&side_carrier, &document_2, "表二", &[7]).unwrap();
        assert_eq!(get_file(&side_carrier, &document_2).len(), 2);

        receive_probe(&directory_2);
    }

    #[test]
    fn forget_removes_only_selected_document() {
        let directory_2 = temp_directory("忘");
        let side_carrier = directory_2.join("侧车.toml");
        let value_4 = directory_2.join("甲.md");
        let value_2 = directory_2.join("乙.md");
        record_file(&side_carrier, &value_4, "表一", &[10]).unwrap();
        record_file(&side_carrier, &value_2, "表一", &[20]).unwrap();

        forget_file(&side_carrier, &value_4).unwrap();
        assert!(
            get_file(&side_carrier, &value_4).is_empty(),
            "忘掉的那份取不到"
        );
        assert_eq!(
            get_file(&side_carrier, &value_2).len(),
            1,
            "别的文档一条都不许动：{:?}",
            read_file_2(&side_carrier)
        );

        forget_file(&side_carrier, &value_4).unwrap();

        receive_probe(&directory_2);
    }

    #[test]
    fn renames_document_in_width_sidecar() {
        let directory_2 = temp_directory("改路径");
        let side_carrier = directory_2.join("侧车.toml");
        let old = directory_2.join("老名字.md");
        let new = directory_2.join("新名字.md");
        let other = directory_2.join("别的.md");
        record_file(&side_carrier, &old, "表一", &[160, 240]).unwrap();
        record_file(&side_carrier, &old, "表二", &[80]).unwrap();
        record_file(&side_carrier, &other, "表一", &[10]).unwrap();

        replace_path_file(&side_carrier, &old, &new).unwrap();

        assert_eq!(
            get_file(&side_carrier, &new)
                .iter()
                .map(|r| (r.fingerprint_2.clone(), r.width_2.clone()))
                .collect::<Vec<_>>(),
            vec![
                ("表一".to_string(), vec![160, 240]),
                ("表二".to_string(), vec![80])
            ],
            "两张表的列宽都要在，且宽度原样"
        );
        assert!(get_file(&side_carrier, &old).is_empty(), "老路径那份要清掉");
        assert_eq!(
            get_file(&side_carrier, &other).len(),
            1,
            "别的文档一条都不许动"
        );

        receive_probe(&directory_2);
    }

    #[test]
    fn removes_missing_document_records() {
        let directory_2 = temp_directory("改路径没记录");
        let side_carrier = directory_2.join("侧车.toml");

        replace_path_file(
            &side_carrier,
            &directory_2.join("甲.md"),
            &directory_2.join("乙.md"),
        )
        .unwrap();

        assert!(!side_carrier.exists(), "没有它的记录就不该造出文件来");
        receive_probe(&directory_2);
    }

    #[test]
    fn malformed_sidecar_is_ignored() {
        let directory_2 = temp_directory("坏文件");
        let side_carrier = directory_2.join("侧车.toml");
        std::fs::write(&side_carrier, "这不是 TOML {{{ [").unwrap();

        assert!(read_file_2(&side_carrier).is_empty(), "坏文件当空的");
        assert!(from_text("这不是 TOML {{{ [").is_empty());
        assert!(
            from_text("[widths]\n\"a\" = \"不是数组\"").is_empty(),
            "类型不对（该是数组的地方给了字符串）也是空的"
        );

        let document_2 = directory_2.join("笔记.md");
        record_file(&side_carrier, &document_2, "表一", &[42]).unwrap();
        assert_eq!(get_file(&side_carrier, &document_2)[0].width_2, vec![42]);

        receive_probe(&directory_2);
    }

    #[test]
    fn empty_width_removes_record() {
        let directory_2 = temp_directory("空宽度");
        let side_carrier = directory_2.join("侧车.toml");
        let document_2 = directory_2.join("笔记.md");
        record_file(&side_carrier, &document_2, "表一", &[10, 20]).unwrap();
        record_file(&side_carrier, &document_2, "表二", &[30]).unwrap();

        record_file(&side_carrier, &document_2, "表一", &[]).unwrap();
        let generate = get_file(&side_carrier, &document_2);
        assert_eq!(generate.len(), 1, "删掉的那条不该还在：{generate:?}");
        assert_eq!(generate[0].fingerprint_2, "表二");

        record_file(&side_carrier, &document_2, "表二", &[]).unwrap();
        assert!(get_file(&side_carrier, &document_2).is_empty());
        assert!(read_file_2(&side_carrier).is_empty());

        let text_2 = std::fs::read_to_string(&side_carrier).expect("读盘");
        assert!(
            !text_2.contains("笔记.md"),
            "空壳的那一节要一起消失：{text_2}"
        );
        assert!(!text_2.contains("表二"), "空数组不该被写出来：{text_2}");

        receive_probe(&directory_2);
    }

    #[test]
    fn records_are_isolated_per_document() {
        let directory_2 = temp_directory("不串");
        let side_carrier = directory_2.join("侧车.toml");
        let add_directory = directory_2.join("甲");
        let one_directory = directory_2.join("乙");
        std::fs::create_dir_all(&add_directory).unwrap();
        std::fs::create_dir_all(&one_directory).unwrap();
        let value_4 = add_directory.join("笔记.md");
        let value_2 = one_directory.join("笔记.md");

        record_file(&side_carrier, &value_4, "表一", &[1, 2]).unwrap();
        record_file(&side_carrier, &value_4, "表二", &[3]).unwrap();
        record_file(&side_carrier, &value_2, "表一", &[9]).unwrap();

        assert_eq!(get_file(&side_carrier, &value_4).len(), 2);
        assert_eq!(
            get_file(&side_carrier, &value_2).len(),
            1,
            "同名的那一份不能被混进来"
        );
        assert_eq!(get_file(&side_carrier, &value_2)[0].width_2, vec![9]);

        receive_probe(&directory_2);
    }

    #[test]
    fn preserves_u32_widths() {
        let directory_2 = temp_directory("原样");
        let side_carrier = directory_2.join("侧车.toml");
        let document_2 = directory_2.join("笔记.md");
        let width_2 = vec![0, u32::MAX, 3, 3, 1];

        record_file(&side_carrier, &document_2, "表一", &width_2).unwrap();

        assert_eq!(get_file(&side_carrier, &document_2)[0].width_2, width_2);
        assert_eq!(
            read_file_2(&side_carrier)[0].width_2,
            width_2,
            "从盘上读回来也要一样"
        );

        receive_probe(&directory_2);
    }
}
