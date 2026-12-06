use std::path::PathBuf;

use mlua::{Lua, Table, Value};

use super::{lua_err, mlua_to_nota};
use crate::error::{NotaError, Result as NotaResult};
use crate::lua::HostContext;

const ENTER_ONLY_ARGS: &[&str] = &["-C", "--git-dir", "--work-tree", "--namespace"];

pub fn build(lua: &Lua, ctx: &HostContext) -> NotaResult<Table> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let ctx2 = ctx.clone();
    let run = lua
        .create_function(move |lua, args: Table| -> mlua::Result<Table> {
            let argv = table_to_argv(&args)?;

            let cwd = match working_dir(&ctx2) {
                Ok(cwd) => cwd,
                Err(msg) => return each_has_work_left_directory_result(lua, "stdout", msg),
            };
            let out = run_git(&cwd, &argv).map_err(lua_err)?;

            let result = lua.create_table()?;
            result.set("code", out.code)?;
            result.set("stdout", out.stdout)?;
            result.set("stderr", out.stderr)?;
            result.set("ok", out.code == 0)?;
            Ok(result)
        })
        .map_err(mlua_to_nota)?;
    t.set("run", run).map_err(mlua_to_nota)?;

    let parse_status = lua
        .create_function(move |lua, raw: String| -> mlua::Result<Table> {
            let (branch, entries) = parse_status_2(&raw);

            let t = lua.create_table()?;
            t.set("branch", branch)?;
            let list = lua.create_table()?;
            for (i, e) in entries.into_iter().enumerate() {
                let item = lua.create_table()?;
                item.set("index", e.index)?;
                item.set("work", e.work)?;
                item.set("path", e.path)?;

                if let Some(orig) = e.orig {
                    item.set("orig", orig)?;
                }
                item.set("state", e.state)?;

                list.set(i + 1, item)?;
            }
            t.set("entries", list)?;
            Ok(t)
        })
        .map_err(mlua_to_nota)?;
    t.set("parse_status", parse_status).map_err(mlua_to_nota)?;

    let ctx2 = ctx.clone();
    let log_graph = lua
        .create_function(move |lua, n: Option<i64>| -> mlua::Result<Table> {
            let cwd = match working_dir(&ctx2) {
                Ok(cwd) => cwd,
                Err(msg) => return each_has_work_left_directory_result(lua, "rows", msg),
            };

            let n = n.unwrap_or(60).clamp(1, 200).to_string();
            let out = run_git(
                &cwd,
                &[
                    "log",
                    "--graph",
                    "--date-order",
                    "--no-color",
                    "-n",
                    &n,
                    IMAGE_IS,
                ],
            )
            .map_err(lua_err)?;

            let t = lua.create_table()?;
            t.set("code", out.code)?;
            t.set("ok", out.code == 0)?;
            t.set("stderr", out.stderr)?;
            let rows = lua.create_table()?;
            for (i, row) in parse_image_date_only(&out.stdout).into_iter().enumerate() {
                let item = lua.create_table()?;
                item.set("art", row.art)?;
                if let Some(hash) = row.hash {
                    item.set("hash", hash)?;
                    item.set("parent", row.parent)?;
                    item.set("refs", row.refs)?;
                    item.set("subject", row.subject)?;
                }
                rows.set(i + 1, item)?;
            }
            t.set("rows", rows)?;
            Ok(t)
        })
        .map_err(mlua_to_nota)?;
    t.set("log_graph", log_graph).map_err(mlua_to_nota)?;

    let ctx2 = ctx.clone();
    let status = lua
        .create_function(move |lua, ()| -> mlua::Result<Table> {
            let cwd = match working_dir(&ctx2) {
                Ok(cwd) => cwd,
                Err(msg) => return each_has_work_left_directory_result(lua, "raw", msg),
            };

            let out = run_git(&cwd, &["status", "--porcelain=v1", "-z", "-b"]).map_err(lua_err)?;
            let result = lua.create_table()?;
            result.set("code", out.code)?;
            result.set("raw", out.stdout)?;
            result.set("stderr", out.stderr)?;
            Ok(result)
        })
        .map_err(mlua_to_nota)?;
    t.set("status", status).map_err(mlua_to_nota)?;

    let ctx2 = ctx.clone();
    let diff = lua
        .create_function(move |lua, staged: Option<bool>| -> mlua::Result<Table> {
            let cwd = match working_dir(&ctx2) {
                Ok(cwd) => cwd,
                Err(msg) => return each_has_work_left_directory_result(lua, "text", msg),
            };
            let mut argv = vec!["diff", "--no-color"];
            if staged.unwrap_or(false) {
                argv.push("--cached");
            }
            let out = run_git(&cwd, &argv).map_err(lua_err)?;
            let result = lua.create_table()?;
            result.set("code", out.code)?;
            result.set("text", out.stdout)?;
            result.set("stderr", out.stderr)?;
            Ok(result)
        })
        .map_err(mlua_to_nota)?;
    t.set("diff", diff).map_err(mlua_to_nota)?;

    let ctx2 = ctx.clone();
    let repo_root = lua
        .create_function(move |_, ()| {
            let Ok(cwd) = working_dir(&ctx2) else {
                return Ok(None);
            };
            let out = run_git(&cwd, &["rev-parse", "--show-toplevel"]).map_err(lua_err)?;
            if out.code != 0 {
                return Ok(None);
            }
            Ok(Some(out.stdout.trim().to_owned()))
        })
        .map_err(mlua_to_nota)?;
    t.set("repo_root", repo_root).map_err(mlua_to_nota)?;

    Ok(t)
}

fn each_has_work_left_directory_result(
    lua: &Lua,
    text_key: &str,
    msg: String,
) -> mlua::Result<Table> {
    let result = lua.create_table()?;
    result.set("code", -1)?;
    result.set(text_key, "")?;
    result.set("stderr", msg)?;
    result.set("ok", false)?;
    Ok(result)
}

#[derive(Debug)]
struct GitOutput {
    code: i32,
    stdout: String,
    stderr: String,
}

fn run_git<S: AsRef<str>>(cwd: &PathBuf, argv: &[S]) -> NotaResult<GitOutput> {
    for arg in argv {
        let arg = arg.as_ref();
        if ENTER_ONLY_ARGS.contains(&arg) {
            return Err(NotaError::other(format!(
                "nota.git does not accept `{arg}` because it redirects operations outside the workspace"
            )));
        }

        if let Some((head, _)) = arg.split_once('=') {
            if ENTER_ONLY_ARGS.contains(&head) {
                return Err(NotaError::other(format!(
                    "nota.git does not accept `{head}=...` because it redirects operations outside the workspace"
                )));
            }
        }
    }

    let out = crate::proc::background_command("git")
        .args(["-c", "core.quotePath=false"])
        .args(argv.iter().map(|a| a.as_ref()))
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_PAGER", "cat")
        .env("GIT_EDITOR", "true")
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                NotaError::other("The `git` command was not found; install Git first")
            } else {
                NotaError::other(format!("Could not start Git: {e}"))
            }
        })?;

    Ok(GitOutput {
        code: out.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

fn working_dir(ctx: &HostContext) -> Result<PathBuf, String> {
    let workspace = ctx.workspace.lock().unwrap().clone();
    let doc_dir = ctx
        .documents
        .lock()
        .unwrap()
        .active()
        .and_then(|d| d.path.as_ref())
        .and_then(|p| p.parent())
        .map(|p| p.to_path_buf());
    item_work_left_directory(workspace, doc_dir)
}

fn item_work_left_directory(
    workspace: Option<PathBuf>,
    doc_dir: Option<PathBuf>,
) -> Result<PathBuf, String> {
    workspace.or(doc_dir).ok_or_else(|| {
        "Cannot determine a Git directory because there is no workspace and the document has not been saved".to_owned()
    })
}

fn table_to_argv(args: &Table) -> mlua::Result<Vec<String>> {
    let mut out = Vec::new();
    for pair in args.clone().sequence_values::<Value>() {
        match pair? {
            Value::String(s) => out.push(s.to_string_lossy().to_string()),
            other => {
                return Err(mlua::Error::RuntimeError(format!(
                    "nota.git.run arguments must be strings, received {}",
                    other.type_name()
                )))
            }
        }
    }
    Ok(out)
}

#[derive(Debug, PartialEq)]
struct ChangedEntry {
    index: String,

    work: String,
    path: String,

    orig: Option<String>,

    state: &'static str,
}

fn parse_status_2(raw: &str) -> (String, Vec<ChangedEntry>) {
    let parts: Vec<&str> = raw.split('\0').collect();

    let mut i = 0;
    let mut branch = String::new();

    if let Some(first) = parts.first() {
        if let Some(rest) = first.strip_prefix("##") {
            branch = rest.trim_start().to_owned();
            i = 1;
        }
    }

    let mut out = Vec::new();
    while i < parts.len() {
        let line = parts[i];

        if line.is_empty() {
            i += 1;
            continue;
        }

        let index = line.get(0..1).unwrap_or(" ").to_owned();
        let work = line.get(1..2).unwrap_or(" ").to_owned();
        let path = line.get(3..).unwrap_or("").to_owned();
        let st = format!("{index}{work}");

        let mut orig = None;
        if st.contains('R') || st.contains('C') {
            orig = parts.get(i + 1).map(|s| (*s).to_owned());
            i += 2;
        } else {
            i += 1;
        }

        out.push(ChangedEntry {
            state: normalize_kind(&index, &work),
            index,
            work,
            path,
            orig,
        });
    }

    (branch, out)
}

fn normalize_kind(index: &str, work: &str) -> &'static str {
    if index == "?" && work == "?" {
        "untracked"
    } else if index != " " && work != " " {
        "staged-dirty"
    } else if index != " " {
        "staged"
    } else {
        "modified"
    }
}

const IMAGE_IS: &str = "--format=%x1f%h%x1f%p%x1f%d%x1f%s";

#[derive(Debug, PartialEq)]
struct GraphEntry {
    art: String,

    hash: Option<String>,

    parent: String,

    refs: String,
    subject: String,
}

fn parse_image_date_only(stdout: &str) -> Vec<GraphEntry> {
    let mut out = Vec::new();
    for line in stdout.split('\n') {
        if line.is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split('\u{1f}').collect();

        let hash = parts.get(1).copied().unwrap_or("");
        if parts.len() < 5 || hash.is_empty() {
            out.push(GraphEntry {
                art: line.to_owned(),
                hash: None,
                parent: String::new(),
                refs: String::new(),
                subject: String::new(),
            });
            continue;
        }
        out.push(GraphEntry {
            art: parts[0].to_owned(),
            hash: Some(hash.to_owned()),
            parent: parts[2].split_whitespace().next().unwrap_or("").to_owned(),
            refs: parts[3]
                .trim()
                .trim_start_matches('(')
                .trim_end_matches(')')
                .trim()
                .to_owned(),
            subject: parts[4].to_owned(),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_policy_rejection(r: &NotaResult<GitOutput>) -> bool {
        matches!(r, Err(e) if e.to_string().contains("does not accept"))
    }

    #[test]
    fn rejects_git_directory_override() {
        let cwd = std::env::temp_dir();
        let r = run_git(&cwd, &["-C", "/tmp", "status"]);
        assert!(is_policy_rejection(&r), "`-C` 应当被围栏拒掉");
    }

    #[test]
    fn rejects_git_dir_and_work_tree_overrides() {
        let cwd = std::env::temp_dir();
        assert!(is_policy_rejection(&run_git(
            &cwd,
            &["--git-dir=/tmp/x", "status"]
        )));
        assert!(is_policy_rejection(&run_git(
            &cwd,
            &["--work-tree=/tmp/x", "status"]
        )));
    }

    #[test]
    fn allows_ordinary_git_arguments() {
        let cwd = std::env::temp_dir();
        let r = run_git(&cwd, &["status", "--porcelain=v1"]);
        assert!(!is_policy_rejection(&r), "普通参数被围栏误伤了：{r:?}");
    }

    #[test]
    fn workspace_precedes_document_folder() {
        let got =
            item_work_left_directory(Some(PathBuf::from("/工作区")), Some(PathBuf::from("/文稿")));
        assert_eq!(got.unwrap(), PathBuf::from("/工作区"));
    }

    #[test]
    fn document_folder_used_without_workspace() {
        let got = item_work_left_directory(None, Some(PathBuf::from("/文稿")));
        assert_eq!(got.unwrap(), PathBuf::from("/文稿"));
    }

    #[test]
    fn missing_workspace_and_document_directory_errors() {
        let err = item_work_left_directory(None, None).unwrap_err();
        assert!(
            err.contains("Cannot determine a Git directory"),
            "unexpected error: {err}"
        );
    }

    fn status_2(segment: &[&str]) -> String {
        segment.join("\0")
    }

    #[test]
    fn empty_status_output_returns_empty_state() {
        assert_eq!(parse_status_2(""), (String::new(), Vec::new()));
    }

    #[test]
    fn parses_ahead_status_header() {
        let (branch, entries) = parse_status_2(&status_2(&["## main...origin/main [ahead 1]"]));
        assert_eq!(branch, "main...origin/main [ahead 1]");
        assert!(entries.is_empty());
    }

    #[test]
    fn parses_unstaged_and_untracked_entries() {
        let (branch, entries) = parse_status_2(&status_2(&[" M 甲.md", "?? 乙.md"]));
        assert_eq!(branch, "");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].path, "甲.md");
    }

    #[test]
    fn preserves_non_ascii_status_path() {
        let (_, entries) = parse_status_2(&status_2(&["## main", " M 中文 文件名.md"]));
        assert_eq!(entries[0].path, "中文 文件名.md");
    }

    #[test]
    fn classifies_status_codes() {
        let (_, e) = parse_status_2(&status_2(&[
            "## main",
            "?? 新.md",
            "M  a.md",
            "MM b.md",
            " M c.md",
        ]));
        let got: Vec<&str> = e.iter().map(|x| x.state).collect();
        assert_eq!(got, ["untracked", "staged", "staged-dirty", "modified"]);
    }

    #[test]
    fn parses_rename_source_and_target_paths() {
        let (_, e) = parse_status_2(&status_2(&["## main", "R  b.md", "a.md", " M c.md"]));
        assert_eq!(e.len(), 2);
        assert_eq!(e[0].path, "b.md");
        assert_eq!(e[0].orig.as_deref(), Some("a.md"));
        assert_eq!(e[1].path, "c.md");
        assert_eq!(e[1].orig, None, "不是重命名的不该有原路径");
    }

    #[test]

    fn parses_copied_file_source_path() {
        let (_, e) = parse_status_2(&status_2(&["## main", "C  b.md", "a.md"]));
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].orig.as_deref(), Some("a.md"));
    }

    #[test]
    fn rename_without_source_path_remains_valid() {
        let (_, e) = parse_status_2(&status_2(&["## main", "R  b.md"]));
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].orig, None);
    }

    const GRAPH_SAMPLE: &str = concat!(
        "*   f40c61cd9d8ce9 1583864 (HEAD -> main)合并支线\n",
        "|\\  \n",
        "* | d9d8ce9a2def45主线往前走\n",
        "| * 158386432b98f1 (支线)支线上再改一处\n",
        "| * 32b98f1a2def45支线上加一份 b.md\n",
        "|/  \n",
        "* a2def450a703e9补一段\n",
        "* 0a703e9第一版：a.md\n",
    );

    #[test]
    fn parses_commit_graph_rows() {
        let rows = parse_image_date_only(GRAPH_SAMPLE);
        assert_eq!(rows.len(), 8, "6 个提交 + 2 条连接线");

        let first = &rows[0];
        assert_eq!(first.art, "*   ", "图线上的对齐空格要原样留住");
        assert_eq!(first.hash.as_deref(), Some("f40c61c"));
        assert_eq!(
            first.parent, "d9d8ce9",
            "合并提交只取**第一个**父（主干那侧）"
        );
        assert_eq!(first.refs, "HEAD -> main", "两头的括号和空格要去掉");
        assert_eq!(first.subject, "合并支线");
    }

    #[test]
    fn preserves_graph_connector_rows() {
        let rows = parse_image_date_only(GRAPH_SAMPLE);
        assert_eq!(rows[1].hash, None);
        assert_eq!(rows[1].art, "|\\  ");
        assert_eq!(rows[5].hash, None);
        assert_eq!(rows[5].art, "|/  ");
    }

    #[test]
    fn root_commit_has_no_parent_or_refs() {
        let rows = parse_image_date_only(GRAPH_SAMPLE);
        let root = &rows[7];
        assert_eq!(root.hash.as_deref(), Some("0a703e9"));
        assert_eq!(root.parent, "");
        assert_eq!(root.refs, "");
    }

    #[test]
    fn parses_graph_refs_and_subject() {
        let rows = parse_image_date_only(GRAPH_SAMPLE);
        assert_eq!(rows[2].refs, "");
        assert_eq!(rows[2].subject, "主线往前走");
        assert_eq!(rows[3].refs, "支线");
    }

    #[test]
    fn ignores_empty_and_malformed_graph_output() {
        assert!(parse_image_date_only("").is_empty());
        assert_eq!(parse_image_date_only("* abc标题\n").len(), 1);
    }
}
