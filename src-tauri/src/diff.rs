use similar::{DiffTag, TextDiff};

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DiffLine {
    pub op: String,

    pub text: String,
}

pub const MAX_DIFF_CONTEXT: usize = 10_000;

pub fn unified_diff_2(old: &str, new: &str, upper_lower_text: usize) -> Vec<DiffLine> {
    let old_line = cut_line(old);
    let new_line = cut_line(new);

    if old_line.is_empty() && new_line.is_empty() {
        return Vec::new();
    }

    let upper_lower_text = upper_lower_text.min(MAX_DIFF_CONTEXT);

    let check_one = TextDiff::from_slices(&old_line, &new_line);
    let mut result_3: Vec<DiffLine> = Vec::new();

    for group in check_one.grouped_ops(upper_lower_text) {
        if !group.iter().any(|o| o.tag() != DiffTag::Equal) {
            continue;
        }

        let old_start = group.first().map_or(0, |o| o.old_range().start);
        let new_start = group.first().map_or(0, |o| o.new_range().start);
        let old_data: usize = group.iter().map(|o| o.old_range().len()).sum();
        let new_data: usize = group.iter().map(|o| o.new_range().len()).sum();
        result_3.push(DiffLine {
            op: "hunk".to_owned(),

            text: format!(
                "@@ -{} +{} @@",
                half_edit(old_start, old_data),
                half_edit(new_start, new_data)
            ),
        });

        for op in &group {
            match op.tag() {
                DiffTag::Equal => derive(&mut result_3, "ctx", &old_line, op.old_range()),
                DiffTag::Delete => derive(&mut result_3, "del", &old_line, op.old_range()),
                DiffTag::Insert => derive(&mut result_3, "add", &new_line, op.new_range()),
                DiffTag::Replace => {
                    derive(&mut result_3, "del", &old_line, op.old_range());
                    derive(&mut result_3, "add", &new_line, op.new_range());
                }
            }
        }
    }

    result_3
}

fn half_edit(start: usize, data: usize) -> String {
    match data {
        0 => format!("{start},0"),
        1 => format!("{}", start + 1),
        data => format!("{},{}", start + 1, data),
    }
}

fn cut_line(text_2: &str) -> Vec<&str> {
    text_2
        .lines()
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .collect()
}

fn derive(
    result_3: &mut Vec<DiffLine>,
    op: &str,
    line_list: &[&str],
    reverse_position: std::ops::Range<usize>,
) {
    for i in reverse_position {
        result_3.push(DiffLine {
            op: op.to_owned(),
            text: line_list[i].to_owned(),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(op: &str, text: &str) -> DiffLine {
        DiffLine {
            op: op.into(),
            text: text.into(),
        }
    }

    #[test]
    fn pure_check_into() {
        assert_eq!(
            unified_diff_2("一\n三\n", "一\n二\n三\n", 3),
            vec![
                line("hunk", "@@ -1,2 +1,3 @@"),
                line("ctx", "一"),
                line("add", "二"),
                line("ctx", "三"),
            ]
        );
    }

    #[test]
    fn pure_delete() {
        assert_eq!(
            unified_diff_2("一\n二\n三\n", "一\n三\n", 3),
            vec![
                line("hunk", "@@ -1,3 +1,2 @@"),
                line("ctx", "一"),
                line("del", "二"),
                line("ctx", "三"),
            ]
        );
    }

    #[test]
    fn single_line_replacement_emits_delete_and_add() {
        assert_eq!(
            unified_diff_2("他慢慢地走了过来。\n", "他走过来。\n", 3),
            vec![
                line("hunk", "@@ -1 +1 @@"),
                line("del", "他慢慢地走了过来。"),
                line("add", "他走过来。"),
            ]
        );
    }

    #[test]
    fn identical_text_produces_no_hunks() {
        assert!(unified_diff_2("甲\n乙\n", "甲\n乙\n", 3).is_empty());
        assert!(
            unified_diff_2("甲\n乙\n", "甲\n乙\n", 0).is_empty(),
            "上下文 0 也不许挤出空段头"
        );
    }

    #[test]
    fn empty_text_produces_no_empty_hunk_headers() {
        assert!(unified_diff_2("", "", 3).is_empty());
        assert!(unified_diff_2("", "", 0).is_empty());

        assert_eq!(
            unified_diff_2("", "甲\n乙\n", 3),
            vec![
                line("hunk", "@@ -0,0 +1,2 @@"),
                line("add", "甲"),
                line("add", "乙"),
            ]
        );

        assert_eq!(
            unified_diff_2("甲\n", "", 3),
            vec![line("hunk", "@@ -1 +0,0 @@"), line("del", "甲")]
        );
    }

    #[test]
    fn terminal_newline_is_ignored() {
        assert!(unified_diff_2("甲\n", "甲", 3).is_empty());
        assert!(unified_diff_2("甲", "甲\n", 3).is_empty());

        assert_eq!(
            unified_diff_2("甲\n乙\n", "甲\n\n乙\n", 3),
            vec![
                line("hunk", "@@ -1,2 +1,3 @@"),
                line("ctx", "甲"),
                line("add", ""),
                line("ctx", "乙"),
            ]
        );
    }

    #[test]
    fn crlf_is_stripped_from_diff_lines() {
        assert_eq!(
            unified_diff_2("甲\r\n乙\r\n", "甲\r\n丙\r\n", 3),
            vec![
                line("hunk", "@@ -1,2 +1,2 @@"),
                line("ctx", "甲"),
                line("del", "乙"),
                line("add", "丙"),
            ],
            "`\\r` 不掐的话，界面上每行行尾多一个方块"
        );

        assert!(unified_diff_2("甲\n乙\n", "甲\r\n乙\r\n", 3).is_empty());
    }

    #[test]
    fn nearby_changes_share_one_hunk() {
        let old = "1\n2\n3\n4\n5\n";
        let new = "1\n2\nX\n4\n5\n";

        assert_eq!(
            unified_diff_2(old, new, 3),
            vec![
                line("hunk", "@@ -1,5 +1,5 @@"),
                line("ctx", "1"),
                line("ctx", "2"),
                line("del", "3"),
                line("add", "X"),
                line("ctx", "4"),
                line("ctx", "5"),
            ]
        );

        assert_eq!(
            unified_diff_2(old, new, 0),
            vec![
                line("hunk", "@@ -3 +3 @@"),
                line("del", "3"),
                line("add", "X")
            ]
        );
    }

    #[test]
    fn single_line_edit_is_reported() {
        assert_eq!(
            unified_diff_2("甲", "乙", 3),
            vec![
                line("hunk", "@@ -1 +1 @@"),
                line("del", "甲"),
                line("add", "乙")
            ]
        );
    }

    #[test]
    fn distant_changes_create_separate_hunks() {
        let old = "第一章\n第一句\n第二句\n第三句\n第四句\n第五句\n第六句\n第七句\n第八句\n第九句\n第十句\n";
        let new = "第一章\n开头一句\n第二句\n第三句\n第四句\n第五句\n第六句\n第七句\n第八句\n第九句\n收尾一句\n";

        let result_3 = unified_diff_2(old, new, 3);
        assert_eq!(
            result_3
                .iter()
                .filter(|l| l.op == "hunk")
                .map(|l| l.text.as_str())
                .collect::<Vec<_>>(),
            vec!["@@ -1,5 +1,5 @@", "@@ -8,4 +8,4 @@"],
            "空隙有 8 行 > 2×3，切两段：{:?}",
            result_3
        );
        assert_eq!(result_3.len(), 13, "第一段 1+6 行、第二段 1+5 行");

        assert_eq!(
            result_3[7..].to_vec(),
            vec![
                line("hunk", "@@ -8,4 +8,4 @@"),
                line("ctx", "第七句"),
                line("ctx", "第八句"),
                line("ctx", "第九句"),
                line("del", "第十句"),
                line("add", "收尾一句"),
            ],
            "整份：{:?}",
            result_3
        );
    }

    #[test]
    fn changes_at_both_ends_share_one_hunk() {
        let result_3 = unified_diff_2("甲\n乙\n丙\n丁\n", "改甲\n乙\n丙\n改丁\n", 3);
        assert_eq!(
            result_3.iter().filter(|l| l.op == "hunk").count(),
            1,
            "该并成一段：{:?}",
            result_3
        );
        assert_eq!(
            result_3[0],
            line("hunk", "@@ -1,4 +1,4 @@"),
            "并起来之后行号是整篇的：{:?}",
            result_3
        );
    }

    #[test]
    fn lines_starting_with_diff_markers_are_preserved() {
        assert_eq!(
            unified_diff_2("+ 这一行以加号开头\n-- 分隔线\n", "", 3),
            vec![
                line("hunk", "@@ -1,2 +0,0 @@"),
                line("del", "+ 这一行以加号开头"),
                line("del", "-- 分隔线"),
            ]
        );
    }

    #[test]
    fn hunk_operations_use_frontend_literals() {
        let result_3 = unified_diff_2("一\n二\n三\n", "一\n改\n三\n", 3);
        let check_passed: Vec<&str> = result_3.iter().map(|l| l.op.as_str()).collect();
        assert_eq!(check_passed, vec!["hunk", "ctx", "del", "add", "ctx"]);
        for op in check_passed {
            assert!(
                ["del", "add", "ctx", "hunk"].contains(&op),
                "`{op}` 不在前端认得的字面量里（那边会静默画成绿的）"
            );
        }
    }

    #[test]
    fn hunk_header_has_valid_range() {
        let result_3 = unified_diff_2("一\n二\n", "一\n改\n", 3);
        assert_eq!(result_3[0].op, "hunk");
        assert!(result_3[0].text.starts_with("@@ -"), "{}", result_3[0].text);
        assert!(result_3[0].text.ends_with(" @@"), "{}", result_3[0].text);
    }

    #[test]
    fn large_context_is_clamped_to_document_size() {
        assert_eq!(
            unified_diff_2("一\n二\n", "一\n改\n", usize::MAX),
            vec![
                line("hunk", "@@ -1,2 +1,2 @@"),
                line("ctx", "一"),
                line("del", "二"),
                line("add", "改"),
            ]
        );
    }
}
