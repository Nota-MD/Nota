use mlua::{Function, Lua};

use super::mlua_to_nota;
use crate::error::NotaError;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct FileChunk {
    pub path: String,

    pub added: bool,

    pub deleted: bool,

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

fn line_kind_to_op(kind: LineKind) -> &'static str {
    match kind {
        LineKind::Added => "add",
        LineKind::Removed => "del",
        LineKind::Context => "ctx",
        LineKind::Header => "hunk",
        LineKind::TrustedMetadata => "meta",
    }
}

pub fn parse_unified_diff(text: &str) -> Vec<FileChunk> {
    let mut result: Vec<FileChunk> = Vec::new();
    let mut current: Option<FileChunk> = None;

    let mut old_path = String::new();

    let mut in_hunk = false;

    let mut skip_binary = false;

    for raw_line in text.lines() {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);

        if let Some(header) = line.strip_prefix("diff --git ") {
            finish_chunk(&mut result, &mut current);
            current = Some(FileChunk {
                path: parse_header_path(header),
                ..Default::default()
            });

            push_line(&mut current, LineKind::TrustedMetadata, line);
            old_path.clear();
            in_hunk = false;
            skip_binary = false;
            continue;
        }

        if skip_binary {
            continue;
        }

        if line.starts_with("GIT binary patch") {
            skip_binary = true;
            push_line(&mut current, LineKind::TrustedMetadata, line);
            continue;
        }
        if line.starts_with("Binary files ") {
            push_line(&mut current, LineKind::TrustedMetadata, line);
            continue;
        }

        if line.starts_with("@@") {
            in_hunk = true;
            push_line(&mut current, LineKind::Header, line);
            continue;
        }

        if !in_hunk && current.is_some() {
            if let Some(p) = line.strip_prefix("--- ") {
                old_path = strip_path_prefix(p, "a/");
                push_line(&mut current, LineKind::TrustedMetadata, line);
                continue;
            }
            if let Some(p) = line.strip_prefix("+++ ") {
                let p = strip_path_prefix(p, "b/");
                let chunk = current.as_mut().expect("checked above");
                if p == "/dev/null" {
                    chunk.path = old_path.clone();
                    chunk.deleted = true;
                } else {
                    chunk.added = old_path == "/dev/null";
                    chunk.path = p;
                }
                push_line(&mut current, LineKind::TrustedMetadata, line);
                continue;
            }
            if let Some(p) = line.strip_prefix("rename to ") {
                set_path(&mut current, &strip_path_prefix(p, ""));
                push_line(&mut current, LineKind::TrustedMetadata, line);
                continue;
            }

            push_line(&mut current, LineKind::TrustedMetadata, line);
            continue;
        }

        if let Some(rest) = line.strip_prefix('+') {
            push_line(&mut current, LineKind::Added, rest);
        } else if let Some(rest) = line.strip_prefix('-') {
            push_line(&mut current, LineKind::Removed, rest);
        } else if line.starts_with('\\') {
            push_line(&mut current, LineKind::TrustedMetadata, line);
        } else {
            push_line(
                &mut current,
                LineKind::Context,
                line.strip_prefix(' ').unwrap_or(line),
            );
        }
    }

    finish_chunk(&mut result, &mut current);
    result
}

fn finish_chunk(result: &mut Vec<FileChunk>, current: &mut Option<FileChunk>) {
    if let Some(chunk) = current.take() {
        if !chunk.path.is_empty() {
            result.push(chunk);
        }
    }
}

fn push_line(current: &mut Option<FileChunk>, kind: LineKind, text: &str) {
    if let Some(chunk) = current.as_mut() {
        chunk.line.push(DiffLine {
            kind,
            text: text.to_owned(),
        });
    }
}

fn set_path(current: &mut Option<FileChunk>, path: &str) {
    if let Some(chunk) = current.as_mut() {
        chunk.path = path.to_owned();
    }
}

fn parse_header_path(header: &str) -> String {
    let header = header.strip_prefix("a/").unwrap_or(header);
    match header.find(" b/") {
        Some(i) => header[..i].to_owned(),

        None => header.split('\t').next().unwrap_or(header).to_owned(),
    }
}

fn strip_path_prefix(raw_line: &str, before_append: &str) -> String {
    let s = raw_line.split('\t').next().unwrap_or(raw_line);
    s.strip_prefix(before_append).unwrap_or(s).to_owned()
}

pub fn build(lua: &Lua) -> Result<Function, NotaError> {
    lua.create_function(|lua, text: String| {
        let files = lua.create_table()?;
        for (i, f) in parse_unified_diff(&text).iter().enumerate() {
            let table = lua.create_table()?;
            table.set("path", f.path.as_str())?;
            table.set("added", f.added)?;
            table.set("deleted", f.deleted)?;
            let line_list = lua.create_table()?;
            for (j, l) in f.line.iter().enumerate() {
                let line_table = lua.create_table()?;

                line_table.set("op", line_kind_to_op(l.kind))?;
                line_table.set("text", l.text.as_str())?;
                line_list.set(j + 1, line_table)?;
            }
            table.set("lines", line_list)?;
            files.set(i + 1, table)?;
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

    fn count_changes(chunk: &FileChunk) -> usize {
        chunk
            .line
            .iter()
            .filter(|l| matches!(l.kind, LineKind::Added | LineKind::Removed))
            .count()
    }

    const DIFF_SAMPLE: &str = "diff --git a/\u{4e00}\u{7ae0}.md b/\u{4e00}\u{7ae0}.md\nindex 1111111..2222222 100644\n--- a/\u{4e00}\u{7ae0}.md\n+++ b/\u{4e00}\u{7ae0}.md\n@@ -1,4 +1,4 @@ \u{5f00}\u{5934}\n \u{4e0a}\u{6587}\n-\u{4ed6}\u{6162}\u{6162}\u{5730}\u{8d70}\u{4e86}\u{8fc7}\u{6765}\u{3002}\n+\u{4ed6}\u{8d70}\u{8fc7}\u{6765}\u{3002}\n \u{4e0b}\u{6587}\ndiff --git a/\u{4e8c}\u{7ae0}.md b/\u{4e8c}\u{7ae0}.md\nnew file mode 100644\nindex 0000000..3333333\n--- /dev/null\n+++ b/\u{4e8c}\u{7ae0}.md\n@@ -0,0 +1,2 @@\n+\u{65b0}\u{7684}\u{4e00}\u{7ae0}\n+\u{7b2c}\u{4e8c}\u{884c}\n";

    #[test]
    fn parses_two_files() {
        let file = parse_unified_diff(DIFF_SAMPLE);
        assert_eq!(
            file.len(),
            2,
            "\u{5e94}\u{5f53}\u{8ba4}\u{51fa}\u{4e24}\u{4e2a}\u{6587}\u{4ef6}"
        );
        assert_eq!(file[0].path, "\u{4e00}\u{7ae0}.md");
        assert_eq!(file[0].added, false);
        assert_eq!(file[0].deleted, false);
        assert_eq!(
            file[0].line,
            vec![
                line(
                    LineKind::TrustedMetadata,
                    "diff --git a/\u{4e00}\u{7ae0}.md b/\u{4e00}\u{7ae0}.md"
                ),
                line(LineKind::TrustedMetadata, "index 1111111..2222222 100644"),
                line(LineKind::TrustedMetadata, "--- a/\u{4e00}\u{7ae0}.md"),
                line(LineKind::TrustedMetadata, "+++ b/\u{4e00}\u{7ae0}.md"),
                line(LineKind::Header, "@@ -1,4 +1,4 @@ \u{5f00}\u{5934}"),
                line(LineKind::Context, "\u{4e0a}\u{6587}"),
                line(
                    LineKind::Removed,
                    "\u{4ed6}\u{6162}\u{6162}\u{5730}\u{8d70}\u{4e86}\u{8fc7}\u{6765}\u{3002}"
                ),
                line(LineKind::Added, "\u{4ed6}\u{8d70}\u{8fc7}\u{6765}\u{3002}"),
                line(LineKind::Context, "\u{4e0b}\u{6587}"),
            ]
        );
        assert_eq!(file[1].path, "\u{4e8c}\u{7ae0}.md");
        assert!(file[1].added, "`--- /dev/null` = \u{65b0}\u{6587}\u{4ef6}");
        assert_eq!(
            file[1].line,
            vec![
                line(
                    LineKind::TrustedMetadata,
                    "diff --git a/\u{4e8c}\u{7ae0}.md b/\u{4e8c}\u{7ae0}.md"
                ),
                line(LineKind::TrustedMetadata, "new file mode 100644"),
                line(LineKind::TrustedMetadata, "index 0000000..3333333"),
                line(LineKind::TrustedMetadata, "--- /dev/null"),
                line(LineKind::TrustedMetadata, "+++ b/\u{4e8c}\u{7ae0}.md"),
                line(LineKind::Header, "@@ -0,0 +1,2 @@"),
                line(LineKind::Added, "\u{65b0}\u{7684}\u{4e00}\u{7ae0}"),
                line(LineKind::Added, "\u{7b2c}\u{4e8c}\u{884c}"),
            ]
        );
    }

    #[test]
    fn hunk_headers_do_not_add_lines() {
        let text = "diff --git a/x.md b/x.md\n\
                    --- a/x.md\n\
                    +++ b/x.md\n\
                    @@ -1,3 +1,3 @@\n\
                    \n\
                    -\u{65e7}\n\
                    +\u{65b0}\n\
                    \x20\u{5c3e}\n";
        let file = parse_unified_diff(text);
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::Context, "\u{5c3e}")),
            "\u{6700}\u{540e}\u{90a3}\u{884c}\u{662f}\u{4e0a}\u{4e0b}\u{6587}\u{ff1a}{:?}",
            file[0].line
        );
        assert_eq!(
            file[0].line[4],
            line(LineKind::Context, ""),
            "\u{7a7a}\u{884c}\u{4e5f}\u{662f}\u{4e0a}\u{4e0b}\u{6587}\u{ff1a}{:?}",
            file[0].line
        );
        assert_eq!(count_changes(&file[0]), 2);
    }

    #[test]
    fn line_kinds_map_to_ops() {
        let file = parse_unified_diff(DIFF_SAMPLE);
        let mut check_passed = Vec::new();
        for l in &file[0].line {
            check_passed.push(line_kind_to_op(l.kind));
        }
        assert_eq!(
            check_passed,
            vec!["meta", "meta", "meta", "meta", "hunk", "ctx", "del", "add", "ctx"]
        );
    }

    #[test]
    fn deleted_line_does_not_start_new_file() {
        let text = "diff --git a/x.md b/x.md\n\
                    --- a/x.md\n\
                    +++ b/x.md\n\
                    @@ -1,3 +1,2 @@\n\
                    \x20\u{4e0a}\u{6587}\n\
                    --- \u{5206}\u{9694}\u{7ebf}\n\
                    \x20\u{4e0b}\u{6587}\n";
        let file = parse_unified_diff(text);
        assert_eq!(file.len(), 1, "\u{4e0d}\u{8be5}\u{628a}\u{88ab}\u{5220}\u{7684}\u{884c}\u{5f53}\u{6210}\u{7b2c}\u{4e8c}\u{4e2a}\u{6587}\u{4ef6}\u{ff1a}{file:?}");
        assert_eq!(file[0].path, "x.md");
        assert_eq!(
            count_changes(&file[0]),
            1,
            "\u{53ea}\u{6709}\u{4e00}\u{884c}\u{662f}\u{6539}\u{52a8}\u{ff1a}{:?}",
            file[0].line
        );
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::Context, "\u{4e0b}\u{6587}")),
            "\u{6700}\u{540e}\u{90a3}\u{884c}\u{4ecd}\u{662f}\u{4e0a}\u{4e0b}\u{6587}"
        );
        let that_one_line = file[0]
            .line
            .iter()
            .find(|l| l.kind == LineKind::Removed)
            .expect("\u{5220}\u{6389}\u{7684}\u{90a3}\u{884c}\u{8981}\u{5728}");
        assert_eq!(
            that_one_line.text, "-- \u{5206}\u{9694}\u{7ebf}",
            "\u{884c}\u{9996}\u{7684}\u{6807}\u{8bb0}\u{53ea}\u{6390}\u{4e00}\u{4e2a}"
        );
    }

    #[test]
    fn deleted_file_uses_old_path() {
        let text = "diff --git a/\u{65e7}.md b/\u{65e7}.md\n\
                    deleted file mode 100644\n\
                    --- a/\u{65e7}.md\n\
                    +++ /dev/null\n\
                    @@ -1 +0,0 @@\n\
                    -\u{53ea}\u{5269}\u{8fd9}\u{4e00}\u{884c}\n";
        let file = parse_unified_diff(text);
        assert_eq!(file.len(), 1);
        assert_eq!(file[0].path, "\u{65e7}.md");
        assert!(file[0].deleted);
        assert!(!file[0].added);
        assert_eq!(count_changes(&file[0]), 1);
        assert_eq!(
            file[0].line.last(),
            Some(&line(
                LineKind::Removed,
                "\u{53ea}\u{5269}\u{8fd9}\u{4e00}\u{884c}"
            )),
            "\u{5220}\u{6389}\u{7684}\u{6587}\u{4ef6}\u{90a3}\u{884c}\u{662f}\u{5220}\u{ff1a}{:?}",
            file[0].line
        );
    }

    #[test]
    fn binary_markup_still_emits_file() {
        let skip_binary = "diff --git a/\u{56fe}.png b/\u{56fe}.png\n\
                      index 111..222 100644\n\
                      Binary files a/\u{56fe}.png and b/\u{56fe}.png differ\n";
        let file = parse_unified_diff(skip_binary);
        assert_eq!(file.len(), 1, "\u{4e8c}\u{8fdb}\u{5236}\u{6587}\u{4ef6}\u{4e5f}\u{8981}\u{51fa}\u{73b0}\u{ff0c}\u{4e0d}\u{80fd}\u{6084}\u{6084}\u{4e0d}\u{753b}");
        assert_eq!(file[0].path, "\u{56fe}.png");
        assert_eq!(
            count_changes(&file[0]),
            0,
            "\u{4e8c}\u{8fdb}\u{5236}\u{6ca1}\u{6709}\u{589e}\u{5220}\u{7684}\u{884c}"
        );
        assert_eq!(
            file[0].line.len(),
            3,
            "\u{4f46} git \u{81ea}\u{5df1}\u{90a3}\u{4e09}\u{884c}\u{8981}\u{7167}\u{753b}"
        );
        assert!(file[0]
            .line
            .iter()
            .all(|l| l.kind == LineKind::TrustedMetadata));

        let suffix_is = "diff --git a/\u{811a}\u{672c}.sh b/\u{811a}\u{672c}.sh\n\
                    old mode 100644\n\
                    new mode 100755\n";
        let file = parse_unified_diff(suffix_is);
        assert_eq!(file.len(), 1);
        assert_eq!(
            file[0].path, "\u{811a}\u{672c}.sh",
            "\u{6ca1}\u{6709} `+++` \u{884c}\u{65f6}\u{8981}\u{80fd}\u{4ece} `diff --git` \u{731c}\u{51fa}\u{6765}"
        );
        assert_eq!(count_changes(&file[0]), 0);
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::TrustedMetadata, "new mode 100755"))
        );
    }

    #[test]
    fn git_skip_binary_not_define_question_not_when_body() {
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
                    -\u{65e7}\n\
                    +\u{65b0}\n";
        let file = parse_unified_diff(text);
        assert_eq!(file.len(), 2);
        assert_eq!(
            file[0].line,
            vec![
                line(LineKind::TrustedMetadata, "diff --git a/x.bin b/x.bin"),
                line(LineKind::TrustedMetadata, "index 111..222 100644"),
                line(LineKind::TrustedMetadata, "GIT binary patch"),
            ],
            "\u{53ea}\u{5269}\u{6587}\u{4ef6}\u{5934}\u{90a3}\u{4e09}\u{884c}\u{ff1a}base85 \u{4e00}\u{6bb5}\u{90fd}\u{522b}\u{8fdb}\u{6765}"
        );
        assert!(
            file[0].line.iter().all(|l| !l.text.contains("abc")),
            "base85 \u{90a3}\u{51e0}\u{884c}\u{4e00}\u{4e2a}\u{5b57}\u{90fd}\u{4e0d}\u{8bb8}\u{8fdb}\u{6765}\u{ff1a}{:?}",
            file[0].line
        );
        assert_eq!(
            count_changes(&file[1]),
            2,
            "\u{4e0b}\u{4e00}\u{4e2a}\u{6587}\u{4ef6}\u{4e0d}\u{53d7}\u{5f71}\u{54cd}"
        );
    }

    #[test]
    fn suffix_position_each_replace_line_that_line_not_compute_change() {
        let text = "diff --git a/x.md b/x.md\n\
                    --- a/x.md\n\
                    +++ b/x.md\n\
                    @@ -1 +1 @@\n\
                    -\u{65e7}\n\
                    +\u{65b0}\n\
                    \\ No newline at end of file\n";
        let file = parse_unified_diff(text);
        assert_eq!(count_changes(&file[0]), 2);
        assert_eq!(
            file[0].line.last(),
            Some(&line(LineKind::TrustedMetadata, "\\ No newline at end of file")),
            "\u{8fd9}\u{53e5}\u{662f}\u{63d0}\u{793a}\u{ff0c}\u{4e0d}\u{662f}\u{6539}\u{52a8}\u{ff0c}\u{4e5f}\u{4e0d}\u{662f}\u{4e0a}\u{4e0b}\u{6587}\u{ff1a}{:?}",
            file[0].line
        );
    }

    #[test]
    fn path_after_surface_that_only_table_service_need_match_drop() {
        let text = "diff --git a/\u{6211}\u{7684} \u{6587}\u{7a3f}.md b/\u{6211}\u{7684} \u{6587}\u{7a3f}.md\n\
                    --- a/\u{6211}\u{7684} \u{6587}\u{7a3f}.md\t\n\
                    +++ b/\u{6211}\u{7684} \u{6587}\u{7a3f}.md\t2026-09-25 10:00:00\n\
                    @@ -1 +1 @@\n\
                    -\u{65e7}\n\
                    +\u{65b0}\n";
        let file = parse_unified_diff(text);
        assert_eq!(file[0].path, "\u{6211}\u{7684} \u{6587}\u{7a3f}.md");
    }

    #[test]
    fn pure_change_name_use_new_name() {
        let text = "diff --git a/\u{65e7}\u{540d}.md b/\u{65b0}\u{540d}.md\n\
                    similarity index 100%\n\
                    rename from \u{65e7}\u{540d}.md\n\
                    rename to \u{65b0}\u{540d}.md\n";
        let file = parse_unified_diff(text);
        assert_eq!(file[0].path, "\u{65b0}\u{540d}.md", "\u{6539}\u{52a8}\u{5217}\u{8868}\u{91cc}\u{663e}\u{793a}\u{7684}\u{662f}\u{65b0}\u{540d}\u{5b57}\u{ff0c}\u{8fd9}\u{91cc}\u{8981}\u{5bf9}\u{4e0a}");
        assert_eq!(
            count_changes(&file[0]),
            0,
            "\u{7eaf}\u{6539}\u{540d}\u{6ca1}\u{6709}\u{589e}\u{5220}\u{7684}\u{884c}"
        );
        assert_eq!(
            file[0].line.last(),
            Some(&line(
                LineKind::TrustedMetadata,
                "rename to \u{65b0}\u{540d}.md"
            ))
        );
    }

    #[test]
    fn not_is_diff_text_give_empty_table() {
        assert!(parse_unified_diff("\u{8fd9}\u{662f}\u{4e00}\u{6bb5}\u{666e}\u{901a}\u{7684}\u{6587}\u{5b57}\u{3002}\n--- \u{4e00}\u{6761}\u{5206}\u{9694}\u{7ebf}\n+++ \u{53e6}\u{4e00}\u{6761}\n").is_empty());
        assert!(parse_unified_diff("").is_empty());
    }

    #[test]
    fn each_has_name_that_block_not_render() {
        let text = "diff --git \n@@ -1 +1 @@\n-\u{65e7}\n+\u{65b0}\n";
        assert!(parse_unified_diff(text).is_empty());
    }
}
