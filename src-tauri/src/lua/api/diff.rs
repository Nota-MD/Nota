use mlua::{Lua, Table, Value};

use super::{mlua_to_nota, set};
use crate::error::NotaError;

pub const FENCE_START: &str = "```nota-diff";

pub const FENCE_END: &str = "```";

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RemovedLines {
    pub delete: Vec<String>,
    pub added_lines: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct ParsedReview {
    pub body: String,

    pub change: Vec<RemovedLines>,

    pub broken_line: usize,
}

pub fn parse_diff_review(return_large: &str) -> ParsedReview {
    let line = cut_line(return_large);

    let mut review = ParsedReview::default();
    let mut body: Vec<String> = Vec::new();
    let mut i = 0;

    while i < line.len() {
        if let Some(fence) = opening_fence(&line[i]) {
            let mut delete = Vec::new();
            let mut added_lines = Vec::new();
            i += 1;
            while i < line.len() && !is_closing_fence(&line[i], fence) {
                match match_table_record(&line[i], '-') {
                    Some(content) => delete.push(content),
                    None => match match_table_record(&line[i], '+') {
                        Some(content) => added_lines.push(content),

                        None => {
                            review.broken_line += 1;
                        }
                    },
                }
                i += 1;
            }

            if i < line.len() {
                i += 1;
            }

            if !delete.is_empty() || !added_lines.is_empty() {
                review.change.push(RemovedLines {
                    delete,
                    added_lines,
                });
            }
        } else {
            body.push(line[i].clone());
            i += 1;
        }
    }

    while body.first().is_some_and(|l| l.is_empty()) {
        body.remove(0);
    }
    while body.last().is_some_and(|l| l.is_empty()) {
        body.pop();
    }
    review.body = body.join("\n");
    review
}

#[derive(Clone, Copy)]
struct Fence {
    marker: char,
    length: usize,
}

fn opening_fence(line: &str) -> Option<Fence> {
    let line = line.trim();
    let marker = line.chars().next()?;
    if marker != '`' && marker != '~' {
        return None;
    }
    let length = line
        .chars()
        .take_while(|character| *character == marker)
        .count();
    if length < 3 {
        return None;
    }
    let info = line[length..].trim();
    if info.eq_ignore_ascii_case("nota-diff") {
        Some(Fence { marker, length })
    } else {
        None
    }
}

fn is_closing_fence(line: &str, fence: Fence) -> bool {
    let line = line.trim();
    let length = line
        .chars()
        .take_while(|character| *character == fence.marker)
        .count();
    length >= fence.length && line[length..].trim().is_empty()
}

pub fn apply_diff_changes(document_2: &str, change: &[RemovedLines]) -> Result<String, String> {
    if change.is_empty() {
        return Err("The change set is empty".to_owned());
    }

    let (mut line, has_trailing_newline, crlf) = split_document_lines(document_2);
    let mut from = 0usize;
    let mut insertion_applied = false;

    for (n, h) in change.iter().enumerate() {
        if h.delete.is_empty() {
            line.extend(h.added_lines.iter().cloned());
            insertion_applied = true;
            from = line.len();
            continue;
        }

        let at = find_link_required(&line, &h.delete, from)
            .or_else(|| find_link_required(&line, &h.delete, 0));
        let Some(at) = at else {
            return Err(format!(
                "Could not match change {} against the document text, for example `{}`",
                n + 1,
                match_segment(&h.delete[0], 30)
            ));
        };

        let mut new_line = Vec::with_capacity(line.len() + h.added_lines.len());
        new_line.extend(line[..at].iter().cloned());
        new_line.extend(h.added_lines.iter().cloned());
        new_line.extend(line[at + h.delete.len()..].iter().cloned());
        from = at + h.added_lines.len();
        line = new_line;
    }

    let nl = if crlf { "\r\n" } else { "\n" };
    let mut out = line.join(nl);

    if (has_trailing_newline || (insertion_applied && !out.is_empty())) && !out.is_empty() {
        out.push_str(nl);
    }
    Ok(out)
}

fn match_table_record(line: &str, table_record: char) -> Option<String> {
    let mut characters = line.chars();
    if characters.next() != Some(table_record) {
        return None;
    }
    let generate_lower = characters.as_str();
    Some(
        generate_lower
            .strip_prefix(' ')
            .unwrap_or(generate_lower)
            .to_owned(),
    )
}

fn cut_line(text: &str) -> Vec<String> {
    text.split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l).to_owned())
        .collect()
}

fn split_document_lines(document_2: &str) -> (Vec<String>, bool, bool) {
    let crlf = document_2.contains("\r\n");
    let has_trailing_newline = document_2.ends_with('\n');

    let line = if document_2.is_empty() {
        Vec::new()
    } else {
        let content_without_final_newline = if has_trailing_newline {
            &document_2[..document_2.len() - 1]
        } else {
            document_2
        };

        cut_line(content_without_final_newline)
    };
    (line, has_trailing_newline, crlf)
}

fn find_link_required(
    line: &[String],
    need_delete: &[String],
    start_point: usize,
) -> Option<usize> {
    let m = need_delete.len();
    if m == 0 || line.len() < m {
        return None;
    }
    (start_point..=line.len() - m).find(|&i| &line[i..i + m] == need_delete)
}

fn match_segment(s: &str, fetch_limit: usize) -> String {
    if s.chars().count() <= fetch_limit {
        return s.to_owned();
    }
    s.chars().take(fetch_limit).collect::<String>() + "\u{2026}"
}

pub const DEFAULT_CONTEXT: usize = 3;

pub fn build(lua: &Lua) -> Result<Table, NotaError> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let parse = lua
        .create_function(|lua, return_large: String| {
            let r = parse_diff_review(&return_large);
            let table_2 = lua.create_table()?;
            table_2.set("text", r.body)?;
            table_2.set("bad", r.broken_line)?;
            let change_list = lua.create_table()?;
            for (i, h) in r.change.iter().enumerate() {
                change_list.set(i + 1, removed_lines_to_table(lua, h)?)?;
            }
            table_2.set("hunks", change_list)?;
            Ok(table_2)
        })
        .map_err(mlua_to_nota)?;
    set(t.set("parse", parse), lua)?;

    let apply = lua
        .create_function(|lua, (document_2, hunks): (String, Table)| {
            let change = table_convert_change(&hunks)?;

            match apply_diff_changes(&document_2, &change) {
                Ok(new) => Ok((Value::String(lua.create_string(new)?), Value::Nil)),
                Err(reason_2) => Ok((Value::Nil, Value::String(lua.create_string(reason_2)?))),
            }
        })
        .map_err(mlua_to_nota)?;
    set(t.set("apply", apply), lua)?;

    set(
        t.set("parse_unified", super::unified_diff::build(lua)?),
        lua,
    )?;

    let make = lua
        .create_function(
            |lua, (old, new, upper_lower_text): (String, String, Option<usize>)| {
                let check_one = crate::diff::unified_diff_2(
                    &old,
                    &new,
                    upper_lower_text.unwrap_or(DEFAULT_CONTEXT),
                );
                let table_2 = lua.create_table()?;
                for (i, line) in check_one.iter().enumerate() {
                    let line_table = lua.create_table()?;

                    line_table.set("op", line.op.as_str())?;
                    line_table.set("text", line.text.as_str())?;
                    table_2.set(i + 1, line_table)?;
                }
                Ok(table_2)
            },
        )
        .map_err(mlua_to_nota)?;
    set(t.set("make", make), lua)?;

    Ok(t)
}

fn removed_lines_to_table(lua: &Lua, h: &RemovedLines) -> mlua::Result<Table> {
    let t = lua.create_table()?;
    t.set("del", lua.create_sequence_from(h.delete.iter().cloned())?)?;
    t.set(
        "add",
        lua.create_sequence_from(h.added_lines.iter().cloned())?,
    )?;
    Ok(t)
}

fn table_convert_change(hunks: &Table) -> mlua::Result<Vec<RemovedLines>> {
    let mut out = Vec::new();
    for i in 1..=hunks.raw_len() {
        let Ok(item_target) = hunks.raw_get::<Table>(i) else {
            continue;
        };
        let read_string_field = |value_2: &str| -> mlua::Result<Vec<String>> {
            let Ok(v) = item_target.raw_get::<Value>(value_2) else {
                return Ok(Vec::new());
            };
            match v {
                Value::Nil => Ok(Vec::new()),
                Value::Table(t) => {
                    let mut line = Vec::new();
                    for j in 1..=t.raw_len() {
                        line.push(t.raw_get::<String>(j)?);
                    }
                    Ok(line)
                }
                other => Err(mlua::Error::RuntimeError(format!(
                    "`hunks[{i}].{value_2}` must be an array of strings, received {}",
                    other.type_name()
                ))),
            }
        };
        out.push(RemovedLines {
            delete: read_string_field("del")?,
            added_lines: read_string_field("add")?,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_success(return_large: &str) -> ParsedReview {
        parse_diff_review(return_large)
    }

    #[test]
    fn parses_fenced_diff_and_plain_body() {
        let return_large =
            "我把第二句改短了。\n\n```nota-diff\n- 他慢慢地走了过来。\n+ 他走过来。\n```\n";
        let r = parse_success(return_large);
        assert_eq!(
            r.body, "我把第二句改短了。",
            "正文该是围栏之外那段，首尾不留空行"
        );
        assert_eq!(r.broken_line, 0);
        assert_eq!(r.change.len(), 1);
        assert_eq!(r.change[0].delete, vec!["他慢慢地走了过来。"]);
        assert_eq!(r.change[0].added_lines, vec!["他走过来。"]);

        let document_2 = "第一行。\n他慢慢地走了过来。\n第三行。\n";
        assert_eq!(
            apply_diff_changes(document_2, &r.change).expect("这一段在文档里，该能应用"),
            "第一行。\n他走过来。\n第三行。\n"
        );
    }

    #[test]
    fn reports_when_source_text_cannot_be_found() {
        let r = parse_success("```nota-diff\n- 他慢慢地走了过来。\n+ 他走过来。\n```\n");
        let error = apply_diff_changes("完全不相干的一段话。\n", &r.change)
            .expect_err("文档里没有那行，该失败");
        assert!(
            error.contains("Could not match"),
            "expected a missing-text reason: {error}"
        );
    }

    #[test]
    fn non_diff_lines_do_not_create_changes() {
        let r = parse_success("```nota-diff\n- 甲。\n- 乙。\n+ 换了。\n```\n");
        assert!(
            apply_diff_changes("甲。\n中间夹着别的。\n乙。\n", &r.change).is_err(),
            "「甲。乙。」在文档里不挨着，不该匹配上"
        );
    }

    #[test]
    fn applies_insert_only_hunks() {
        let r = parse_success("```nota-diff\n+ 新加的一行。\n```\n");
        assert_eq!(
            apply_diff_changes("正文。\n", &r.change).expect("纯插入该成功"),
            "正文。\n新加的一行。\n"
        );

        assert_eq!(
            apply_diff_changes("", &r.change).expect("空文档该能插入"),
            "新加的一行。\n"
        );
    }

    #[test]
    fn applies_multiple_fenced_hunks() {
        let r = parse_success(
            "```nota-diff\n- 甲。\n+ A。\n```\n中间还有话说。\n```nota-diff\n- 丙。\n+ C。\n```\n",
        );
        assert_eq!(r.body, "中间还有话说。", "两块之间的字是正文");
        assert_eq!(r.change.len(), 2);
        assert_eq!(
            apply_diff_changes("甲。\n乙。\n丙。\n", &r.change).expect("两块都该应用上"),
            "A。\n乙。\nC。\n"
        );
    }

    #[test]
    fn applies_hunks_out_of_order() {
        let r =
            parse_success("```nota-diff\n- 丙。\n+ C。\n```\n```nota-diff\n- 甲。\n+ A。\n```\n");
        assert_eq!(
            apply_diff_changes("甲。\n乙。\n丙。\n", &r.change).expect("顺序反了也该能应用"),
            "A。\n乙。\nC。\n"
        );
    }

    #[test]
    fn malformed_lines_do_not_block_valid_hunks() {
        let r = parse_success("```nota-diff\n这里不该有字。\n- 甲。\n+ A。\n```\n");
        assert_eq!(r.broken_line, 1, "那一行该被数成坏行");
        assert_eq!(
            apply_diff_changes("甲。\n", &r.change).expect("坏行不该影响后面那对"),
            "A。\n"
        );
    }

    #[test]
    fn plain_body_has_no_changes() {
        let r = parse_success("这条我不用改文档。\n");
        assert_eq!(r.body, "这条我不用改文档。");
        assert!(r.change.is_empty());
        assert_eq!(
            apply_diff_changes("原文。\n", &r.change).expect_err("空的改动该被挡下"),
            "The change set is empty"
        );
    }

    #[test]
    fn accepts_diff_without_trailing_newline() {
        let r = parse_success("```nota-diff\n- 甲。\n+ A。\n");
        assert_eq!(
            apply_diff_changes("甲。\n", &r.change).expect("少个收尾也该认"),
            "A。\n"
        );
    }

    #[test]
    fn empty_change_block_is_accepted() {
        let r = parse_success("不用改。\n\n```nota-diff\n```\n");
        assert_eq!(r.body, "不用改。");
        assert!(r.change.is_empty());
    }

    #[test]
    fn longer_and_tilde_fences_protect_markdown_code_blocks() {
        let long = parse_success("````nota-diff\n- ```c\n+ ```cpp\n````\n");
        assert_eq!(long.body, "");
        assert_eq!(long.broken_line, 0);
        assert_eq!(long.change.len(), 1);
        assert_eq!(long.change[0].delete, vec!["```c"]);
        assert_eq!(long.change[0].added_lines, vec!["```cpp"]);
        assert_eq!(
            apply_diff_changes("```c\n", &long.change).expect("long fence should apply"),
            "```cpp\n"
        );

        let tilde = parse_success("~~~nota-diff\n- old\n+ new\n~~~\n");
        assert_eq!(tilde.change.len(), 1);
        assert_eq!(
            apply_diff_changes("old\n", &tilde.change).expect("tilde fence should apply"),
            "new\n"
        );
    }

    #[test]
    fn preserves_crlf() {
        let r = parse_success("```nota-diff\n- 甲。\n+ A。\n```\n");
        assert_eq!(
            apply_diff_changes("甲。\r\n乙。\r\n", &r.change).expect("CRLF 文档也该能改"),
            "A。\r\n乙。\r\n",
            "改完要保持原来的 CRLF，不能把整篇文档统一成 LF"
        );

        assert_eq!(
            apply_diff_changes("甲。\n乙。\n", &r.change).unwrap(),
            "A。\n乙。\n"
        );
    }

    #[test]
    fn delete_hunk_removes_line() {
        let r = parse_success("```nota-diff\n- 乙。\n```\n");
        assert_eq!(
            apply_diff_changes("甲。\n乙。\n丙。\n", &r.change).unwrap(),
            "甲。\n丙。\n"
        );
        assert_eq!(
            apply_diff_changes("甲。\n乙。\n", &r.change).unwrap(),
            "甲。\n"
        );

        assert_eq!(apply_diff_changes("甲。\n乙。", &r.change).unwrap(), "甲。");
    }

    #[test]
    fn delete_empty_line() {
        let r = parse_success("```nota-diff\n-\n```\n");
        assert_eq!(r.change[0].delete, vec![""], "`-` 单独一行 = 删一个空行");
        assert_eq!(
            apply_diff_changes("甲。\n\n乙。\n", &r.change).unwrap(),
            "甲。\n乙。\n"
        );
    }

    fn make(lua: &Lua) -> mlua::Function {
        let t = build(lua).expect("纯函数表不该装不上");
        t.get("make").expect("`make` 要挂在 `nota.diff` 下面")
    }

    #[test]
    fn lua_diff_returns_hunks() {
        let lua = Lua::new();
        let f = make(&lua);
        let line_list: Table = f.call(("一\n三\n", "一\n二\n三\n")).expect("调用不该出错");
        assert_eq!(line_list.raw_len(), 4, "一段头 + 三行");

        let segment_header: Table = line_list.get(1).unwrap();
        assert_eq!(segment_header.get::<String>("op").unwrap(), "hunk");
        assert_eq!(
            segment_header.get::<String>("text").unwrap(),
            "@@ -1,2 +1,3 @@"
        );

        let middle_check: Table = line_list.get(3).unwrap();
        assert_eq!(middle_check.get::<String>("op").unwrap(), "add");
        assert_eq!(middle_check.get::<String>("text").unwrap(), "二");
    }

    #[test]
    fn default_context_is_three() {
        let lua = Lua::new();
        let f = make(&lua);
        let old = "1\n2\n3\n4\n5\n";
        let new = "1\n2\nX\n4\n5\n";

        let generate_ignore: Table = f.call((old, new)).expect("第三个参数可以不给");
        let give: Table = f.call((old, new, 0usize)).expect("给了就用给的");
        assert_eq!(generate_ignore.raw_len(), 7, "段头 + 上下各两行 + 一删一加");
        assert_eq!(give.raw_len(), 3, "上下文 0：只剩段头和一删一加");

        let segment_header = |t: &Table| t.get::<Table>(1).unwrap().get::<String>("text").unwrap();
        assert_eq!(
            segment_header(&generate_ignore),
            "@@ -1,5 +1,5 @@",
            "默认那个 3 就是 `git diff -U3` 的那个 3"
        );
        assert_eq!(segment_header(&give), "@@ -3 +3 @@", "行号跟着上下文变");
    }

    #[test]
    fn identical_documents_return_empty_table() {
        let lua = Lua::new();
        let f = make(&lua);
        let each_change: Table = f
            .call(("甲\n", "甲\n"))
            .expect("两边一样是正常结果，不是错误");
        assert_eq!(each_change.raw_len(), 0, "没改动就是空表");
        let all_empty: Table = f.call(("", "")).expect("空进空出");
        assert_eq!(all_empty.raw_len(), 0, "不许凭空造一个空段头");
    }
}
