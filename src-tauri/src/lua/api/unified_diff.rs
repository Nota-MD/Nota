use mlua::{Function, Lua};

use super::mlua_to_nota;
use crate::error::NotaError;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct FileChunk {
    pub path: String,

    pub is_added: bool,

    pub is_deleted: bool,

    pub line: Vec<DiffLine>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineKind {
    TrustedMetadata,

    Header,

    Added,

    Removed,

    Context,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiffLine {
    pub kind: LineKind,

    pub text: String,
}

fn kind_to_op(kind: LineKind) -> &'static str {
    match kind {
        LineKind::Added => "add",
        LineKind::Removed => "del",
        LineKind::Context => "ctx",
        LineKind::Header => "hunk",
        LineKind::TrustedMetadata => "meta",
    }
}

pub fn parse_unified_diff(text: &str) -> Vec<FileChunk> {
    let mut chunks: Vec<FileChunk> = Vec::new();
    let mut current: Option<FileChunk> = None;

    let mut old_path = String::new();

    let mut in_hunk = false;

    let mut skip_binary_patch = false;

    for source_line in text.lines() {
        let line = source_line.strip_suffix('\r').unwrap_or(source_line);

        if let Some(and) = line.strip_prefix("diff --git ") {
            flush_current(&mut chunks, &mut current);
            current = Some(FileChunk {
                path: extract_path(and),
                ..Default::default()
            });

            append_diff_line(&mut current, LineKind::TrustedMetadata, line);
            old_path.clear();
            in_hunk = false;
            skip_binary_patch = false;
            continue;
        }

        if skip_binary_patch {
            continue;
        }

        if line.starts_with("GIT binary patch") {
            skip_binary_patch = true;
            append_diff_line(&mut current, LineKind::TrustedMetadata, line);
            continue;
        }
        if line.starts_with("Binary files ") {
            append_diff_line(&mut current, LineKind::TrustedMetadata, line);
            continue;
        }

        if line.starts_with("@@") {
            in_hunk = true;
            append_diff_line(&mut current, LineKind::Header, line);
            continue;
        }

        if !in_hunk && current.is_some() {
            if let Some(p) = line.strip_prefix("--- ") {
                old_path = clean_static_path(p, "a/");
                append_diff_line(&mut current, LineKind::TrustedMetadata, line);
                continue;
            }
            if let Some(p) = line.strip_prefix("+++ ") {
                let p = clean_static_path(p, "b/");
                let chunk = current.as_mut().expect("checked above");
                if p == "/dev/null" {
                    chunk.path = old_path.clone();
                    chunk.is_deleted = true;
                } else {
                    chunk.is_added = old_path == "/dev/null";
                    chunk.path = p;
                }
                append_diff_line(&mut current, LineKind::TrustedMetadata, line);
                continue;
            }
            if let Some(p) = line.strip_prefix("rename to ") {
                block_path(&mut current, &clean_static_path(p, ""));
                append_diff_line(&mut current, LineKind::TrustedMetadata, line);
                continue;
            }

            append_diff_line(&mut current, LineKind::TrustedMetadata, line);
            continue;
        }

        if let Some(rest) = line.strip_prefix('+') {
            append_diff_line(&mut current, LineKind::Added, rest);
        } else if let Some(rest) = line.strip_prefix('-') {
            append_diff_line(&mut current, LineKind::Removed, rest);
        } else if line.starts_with('\\') {
            append_diff_line(&mut current, LineKind::TrustedMetadata, line);
        } else {
            append_diff_line(
                &mut current,
                LineKind::Context,
                line.strip_prefix(' ').unwrap_or(line),
            );
        }
    }

    flush_current(&mut chunks, &mut current);
    chunks
}

fn flush_current(chunks: &mut Vec<FileChunk>, current: &mut Option<FileChunk>) {
    if let Some(chunk) = current.take() {
        if !chunk.path.is_empty() {
            chunks.push(chunk);
        }
    }
}

fn append_diff_line(current: &mut Option<FileChunk>, kind: LineKind, text: &str) {
    if let Some(chunk) = current.as_mut() {
        chunk.line.push(DiffLine {
            kind,
            text: text.to_owned(),
        });
    }
}

fn block_path(current: &mut Option<FileChunk>, path: &str) {
    if let Some(chunk) = current.as_mut() {
        chunk.path = path.to_owned();
    }
}

fn extract_path(and: &str) -> String {
    let and = and.strip_prefix("a/").unwrap_or(and);
    match and.find(" b/") {
        Some(i) => and[..i].to_owned(),

        None => and.split('\t').next().unwrap_or(and).to_owned(),
    }
}

fn clean_static_path(source_line: &str, before_append: &str) -> String {
    let s = source_line.split('\t').next().unwrap_or(source_line);
    s.strip_prefix(before_append).unwrap_or(s).to_owned()
}

pub fn build(lua: &Lua) -> Result<Function, NotaError> {
    lua.create_function(|lua, text: String| {
        let files = lua.create_table()?;
        for (i, f) in parse_unified_diff(&text).iter().enumerate() {
            let file_table = lua.create_table()?;
            file_table.set("path", f.path.as_str())?;
            file_table.set("added", f.is_added)?;
            file_table.set("deleted", f.is_deleted)?;
            let line_list = lua.create_table()?;
            for (j, l) in f.line.iter().enumerate() {
                let line_table = lua.create_table()?;

                line_table.set("op", kind_to_op(l.kind))?;
                line_table.set("text", l.text.as_str())?;
                line_list.set(j + 1, line_table)?;
            }
            file_table.set("lines", line_list)?;
            files.set(i + 1, file_table)?;
        }
        Ok(files)
    })
    .map_err(mlua_to_nota)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(kind: LineKind, text: &str) -> DiffLine {
        DiffLine {
            kind,
            text: text.into(),
        }
    }

    fn change_item_data(chunk: &FileChunk) -> usize {
        chunk
            .line
            .iter()
            .filter(|l| matches!(l.kind, LineKind::Added | LineKind::Removed))
            .count()
    }

    const DIFF_SAMPLE: &str = "diff --git a/一章.md b/一章.md\nindex 1111111..2222222 100644\n--- a/一章.md\n+++ b/一章.md\n@@ -1,4 +1,4 @@ 开头\n 上文\n-他慢慢地走了过来。\n+他走过来。\n 下文\ndiff --git a/二章.md b/二章.md\nnew file mode 100644\nindex 0000000..3333333\n--- /dev/null\n+++ b/二章.md\n@@ -0,0 +1,2 @@\n+新的一章\n+第二行\n";

    #[test]
    fn two_file_normalize() {
        let file = parse_unified_diff(DIFF_SAMPLE);
        assert_eq!(file.len(), 2, "应当认出两个文件");
        assert_eq!(file[0].path, "一章.md");
        assert_eq!(file[0].is_added, false);
        assert_eq!(file[0].is_deleted, false);
        assert_eq!(
            file[0].line,
            vec![
                line(LineKind::TrustedMetadata, "diff --git a/一章.md b/一章.md"),
                line(LineKind::TrustedMetadata, "index 1111111..2222222 100644"),
                line(LineKind::TrustedMetadata, "--- a/一章.md"),
                line(LineKind::TrustedMetadata, "+++ b/一章.md"),
                line(LineKind::Header, "@@ -1,4 +1,4 @@ 开头"),
                line(LineKind::Context, "上文"),
                line(LineKind::Removed, "他慢慢地走了过来。"),
                line(LineKind::Added, "他走过来。"),
                line(LineKind::Context, "下文"),
            ]
        );
        assert_eq!(file[1].path, "二章.md");
        assert!(file[1].is_added, "`--- /dev/null` = 新文件");
        assert_eq!(
            file[1].line,
            vec![
                line(LineKind::TrustedMetadata, "diff --git a/二章.md b/二章.md"),
                line(LineKind::TrustedMetadata, "new file mode 100644"),
                line(LineKind::TrustedMetadata, "index 0000000..3333333"),
                line(LineKind::TrustedMetadata, "--- /dev/null"),
                line(LineKind::TrustedMetadata, "+++ b/二章.md"),
                line(LineKind::Header, "@@ -0,0 +1,2 @@"),
                line(LineKind::Added, "新的一章"),
                line(LineKind::Added, "第二行"),
            ]
        );
    }

    #[test]
    fn empty_context_line_is_not_a_file_header() {
        let text = "diff --git a/x.md b/x.md\n\
                    --- a/x.md\n\
                    +++ b/x.md\n\
                    @@ -1,3 +1,3 @@\n\
                    \n\
                    -旧\n\
                    +新\n\
                    \x20尾\n";
        let file = parse_unified_diff(text);
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::Context, "尾")),
            "最后那行是上下文：{:?}",
            file[0].line
        );
        assert_eq!(
            file[0].line[4],
            line(LineKind::Context, ""),
            "空行也是上下文：{:?}",
            file[0].line
        );
        assert_eq!(change_item_data(&file[0]), 2);
    }

    #[test]
    fn maps_every_line_kind_to_operation() {
        let file = parse_unified_diff(DIFF_SAMPLE);
        let mut operations = Vec::new();
        for l in &file[0].line {
            operations.push(kind_to_op(l.kind));
        }
        assert_eq!(
            operations,
            vec!["meta", "meta", "meta", "meta", "hunk", "ctx", "del", "add", "ctx"]
        );
    }

    #[test]
    fn deleted_line_resembling_header_does_not_split_file() {
        let text = "diff --git a/x.md b/x.md\n\
                    --- a/x.md\n\
                    +++ b/x.md\n\
                    @@ -1,3 +1,2 @@\n\
                    \x20上文\n\
                    --- 分隔线\n\
                    \x20下文\n";
        let file = parse_unified_diff(text);
        assert_eq!(file.len(), 1, "不该把被删的行当成第二个文件：{file:?}");
        assert_eq!(file[0].path, "x.md");
        assert_eq!(
            change_item_data(&file[0]),
            1,
            "只有一行是改动：{:?}",
            file[0].line
        );
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::Context, "下文")),
            "最后那行仍是上下文"
        );
        let removed_line = file[0]
            .line
            .iter()
            .find(|l| l.kind == LineKind::Removed)
            .expect("删掉的那行要在");
        assert_eq!(removed_line.text, "-- 分隔线", "行首的标记只掐一个");
    }

    #[test]
    fn deleted_file_uses_old_path() {
        let text = "diff --git a/旧.md b/旧.md\n\
                    deleted file mode 100644\n\
                    --- a/旧.md\n\
                    +++ /dev/null\n\
                    @@ -1 +0,0 @@\n\
                    -只剩这一行\n";
        let file = parse_unified_diff(text);
        assert_eq!(file.len(), 1);
        assert_eq!(file[0].path, "旧.md");
        assert!(file[0].is_deleted);
        assert!(!file[0].is_added);
        assert_eq!(change_item_data(&file[0]), 1);
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::Removed, "只剩这一行")),
            "删掉的文件那行是删：{:?}",
            file[0].line
        );
    }

    #[test]
    fn handles_binary_and_mode_only_patches() {
        let skip_binary_patch = "diff --git a/图.png b/图.png\n\
                      index 111..222 100644\n\
                      Binary files a/图.png and b/图.png differ\n";
        let file = parse_unified_diff(skip_binary_patch);
        assert_eq!(file.len(), 1, "二进制文件也要出现，不能悄悄不画");
        assert_eq!(file[0].path, "图.png");
        assert_eq!(change_item_data(&file[0]), 0, "二进制没有增删的行");
        assert_eq!(file[0].line.len(), 3, "但 git 自己那三行要照画");
        assert!(file[0]
            .line
            .iter()
            .all(|l| l.kind == LineKind::TrustedMetadata));

        let suffix_is = "diff --git a/脚本.sh b/脚本.sh\n\
                    old mode 100644\n\
                    new mode 100755\n";
        let file = parse_unified_diff(suffix_is);
        assert_eq!(file.len(), 1);
        assert_eq!(
            file[0].path, "脚本.sh",
            "没有 `+++` 行时要能从 `diff --git` 猜出来"
        );
        assert_eq!(change_item_data(&file[0]), 0);
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::TrustedMetadata, "new mode 100755"))
        );
    }

    #[test]
    fn ignores_binary_patch_payload() {
        let text = "diff --git a/x.bin b/x.bin\n\
                    index 111..222 100644\n\
                    GIT binary patch\n\
                    literal 12\n\
                    +abc\n\
                    -def\n\
                    diff --git a/y.md b/y.md\n\
                    --- a/y.md\n\
                    +++ b/y.md\n\
                    @@ -1 +1 @@\n\
                    -旧\n\
                    +新\n";
        let file = parse_unified_diff(text);
        assert_eq!(file.len(), 2);
        assert_eq!(
            file[0].line,
            vec![
                line(LineKind::TrustedMetadata, "diff --git a/x.bin b/x.bin"),
                line(LineKind::TrustedMetadata, "index 111..222 100644"),
                line(LineKind::TrustedMetadata, "GIT binary patch"),
            ],
            "只剩文件头那三行：base85 一段都别进来"
        );
        assert!(
            file[0].line.iter().all(|l| !l.text.contains("abc")),
            "base85 那几行一个字都不许进来：{:?}",
            file[0].line
        );
        assert_eq!(change_item_data(&file[1]), 2, "下一个文件不受影响");
    }

    #[test]
    fn missing_newline_marker_is_metadata() {
        let text = "diff --git a/x.md b/x.md\n\
                    --- a/x.md\n\
                    +++ b/x.md\n\
                    @@ -1 +1 @@\n\
                    -旧\n\
                    +新\n\
                    \\ No newline at end of file\n";
        let file = parse_unified_diff(text);
        assert_eq!(change_item_data(&file[0]), 2);
        assert_eq!(
            file[0].line.last(),
            Some(&line(
                LineKind::TrustedMetadata,
                "\\ No newline at end of file"
            )),
            "这句是提示，不是改动，也不是上下文：{:?}",
            file[0].line
        );
    }

    #[test]
    fn extracts_path_before_timestamp() {
        let text = "diff --git a/我的 文稿.md b/我的 文稿.md\n\
                    --- a/我的 文稿.md\t\n\
                    +++ b/我的 文稿.md\t2026-09-25 10:00:00\n\
                    @@ -1 +1 @@\n\
                    -旧\n\
                    +新\n";
        let file = parse_unified_diff(text);
        assert_eq!(file[0].path, "我的 文稿.md");
    }

    #[test]
    fn rename_uses_new_path() {
        let text = "diff --git a/旧名.md b/新名.md\n\
                    similarity index 100%\n\
                    rename from 旧名.md\n\
                    rename to 新名.md\n";
        let file = parse_unified_diff(text);
        assert_eq!(
            file[0].path, "新名.md",
            "改动列表里显示的是新名字，这里要对上"
        );
        assert_eq!(change_item_data(&file[0]), 0, "纯改名没有增删的行");
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::TrustedMetadata, "rename to 新名.md"))
        );
    }

    #[test]
    fn non_diff_text_returns_empty_table() {
        assert!(
            parse_unified_diff("这是一段普通的文字。\n--- 一条分隔线\n+++ 另一条\n").is_empty()
        );
        assert!(parse_unified_diff("").is_empty());
    }

    #[test]
    fn nameless_block_is_ignored() {
        let text = "diff --git \n@@ -1 +1 @@\n-旧\n+新\n";
        assert!(parse_unified_diff(text).is_empty());
    }
}
