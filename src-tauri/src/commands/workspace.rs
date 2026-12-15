use std::io::Read;
use std::path::Path;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::error::{NotaError, Result};
use crate::settings::files::{FileFilter, Files, TreeSort};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct TreeNode {
    pub name: String,

    pub path: String,
    pub is_dir: bool,

    pub children: Option<Vec<TreeNode>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceExcerpt {
    pub path: String,
    pub title: Option<String>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TreeOptions {
    pub sort: Option<TreeSort>,

    pub filter: Option<FileFilter>,

    pub show_hidden: Option<bool>,
}

#[derive(Debug, Clone, Copy)]
struct ResolvedTreeOptions {
    sort: TreeSort,
    filter: FileFilter,
    show_hidden: bool,
}

impl Default for ResolvedTreeOptions {
    fn default() -> Self {
        Self {
            sort: TreeSort::default(),
            filter: FileFilter::default(),
            show_hidden: false,
        }
    }
}

fn parse_options(opts: Option<TreeOptions>, set: &Files) -> ResolvedTreeOptions {
    ResolvedTreeOptions {
        sort: opts.as_ref().and_then(|o| o.sort).unwrap_or(set.tree_sort),
        filter: opts
            .as_ref()
            .and_then(|o| o.filter)
            .unwrap_or(set.tree_filter),
        show_hidden: opts
            .as_ref()
            .and_then(|o| o.show_hidden)
            .unwrap_or(set.show_hidden),
    }
}

#[tauri::command]
pub fn nota_workspace_open(state: State<'_, AppState>, path: String) -> Result<String> {
    let requested = crate::paths::local_path(&path);
    let canonical = requested.canonicalize().map_err(|source| NotaError::Read {
        path: requested,
        source,
    })?;
    let canonical = crate::paths::local_path(&canonical);

    if !canonical.is_dir() {
        return Err(NotaError::other(format!("{path} is not a folder")));
    }

    let canonical_string = crate::paths::path_to_string(&canonical)?;
    *state.workspace.lock().unwrap() = Some(canonical.clone());
    state.plugin_events.emit(
        "host:workspace-changed",
        serde_json::json!({ "path": &canonical_string }),
    );

    if let Err(e) = crate::session::save_workspace(Some(&canonical_string)) {
        crate::debug_log!("[nota] workspace not saved to session: {e}");
    }
    crate::debug_log!("[nota] workspace opened: {canonical_string}");
    Ok(canonical_string)
}

#[tauri::command]
pub fn nota_workspace_close(state: State<'_, AppState>) -> Result<()> {
    *state.workspace.lock().unwrap() = None;
    state.plugin_events.emit(
        "host:workspace-changed",
        serde_json::json!({ "path": serde_json::Value::Null }),
    );

    if let Err(e) = crate::session::save_workspace(None) {
        crate::debug_log!("[nota] failed to clear workspace from session: {e}");
    }
    crate::debug_log!("[nota] workspace closed");
    Ok(())
}

#[tauri::command]
pub fn nota_workspace_get(state: State<'_, AppState>) -> Result<Option<String>> {
    let ws = state.workspace.lock().unwrap();
    match ws.as_ref() {
        Some(p) => Ok(Some(crate::paths::path_to_string(p)?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn nota_workspace_delete_path(state: State<'_, AppState>, path: String) -> Result<()> {
    let root = state
        .workspace
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| NotaError::other("No workspace is open"))?;
    delete_workspace_path(&root, Path::new(&path))
}

fn delete_workspace_path(root: &Path, path: &Path) -> Result<()> {
    let path = crate::paths::local_path(path);
    let relative = path
        .strip_prefix(root)
        .map_err(|_| NotaError::other("Only files inside the current workspace can be deleted"))?;
    if relative.as_os_str().is_empty() {
        return Err(NotaError::other("The workspace root cannot be deleted"));
    }
    let target = crate::lua::api::fs::resolve_in(root, &relative.to_string_lossy())?;
    let metadata = std::fs::symlink_metadata(&target).map_err(|source| NotaError::Read {
        path: target.clone(),
        source,
    })?;
    if metadata.is_dir() && !metadata.file_type().is_symlink() {
        std::fs::remove_dir_all(&target).map_err(|source| NotaError::Delete {
            path: target,
            source,
        })
    } else {
        std::fs::remove_file(&target).map_err(|source| NotaError::Delete {
            path: target,
            source,
        })
    }
}

#[tauri::command]
pub async fn nota_workspace_excerpts(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<WorkspaceExcerpt>> {
    let root = state
        .workspace
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| NotaError::other("No workspace is open"))?;
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .map(|path| {
                let full = crate::lua::api::fs::resolve_in(&root, &path)?;
                if has_binary_suffix(&full) {
                    return Ok(WorkspaceExcerpt {
                        path,
                        title: None,
                        detail: None,
                    });
                }
                let mut bytes = Vec::with_capacity(16 * 1024);
                let file = std::fs::File::open(&full).map_err(|source| NotaError::Read {
                    path: full.clone(),
                    source,
                })?;
                file.take(16 * 1024)
                    .read_to_end(&mut bytes)
                    .map_err(|source| NotaError::Read { path: full, source })?;
                if !can_extract_text_excerpt(&bytes) {
                    return Ok(WorkspaceExcerpt {
                        path,
                        title: None,
                        detail: None,
                    });
                }
                let (text, _) = crate::text_encoding::guess_decode(&bytes);
                let (title, detail) = take_summary(&text);
                Ok(WorkspaceExcerpt {
                    path,
                    title,
                    detail,
                })
            })
            .collect()
    })
    .await
    .map_err(|error| NotaError::other(format!("Could not read file summaries: {error}")))?
}

fn can_extract_text_excerpt(bytes: &[u8]) -> bool {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return true;
    }
    if bytes.contains(&0) {
        return false;
    }
    let bad = bytes
        .iter()
        .filter(|byte| **byte < 0x09 || (**byte > 0x0D && **byte < 0x20))
        .count();
    bad * 20 <= bytes.len()
}

fn has_binary_suffix(path: &Path) -> bool {
    let suffix = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    matches!(
        suffix.as_str(),
        "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "webp"
            | "bmp"
            | "avif"
            | "ico"
            | "pdf"
            | "zip"
            | "gz"
            | "bz2"
            | "xz"
            | "7z"
            | "rar"
            | "mp3"
            | "mp4"
            | "m4v"
            | "webm"
            | "ogv"
            | "woff"
            | "woff2"
            | "ttf"
            | "otf"
    )
}

fn take_summary(text: &str) -> (Option<String>, Option<String>) {
    let mut lines = text.lines();
    if lines
        .clone()
        .next()
        .is_some_and(|line| line.trim() == "---")
    {
        lines.next();
        for line in lines.by_ref() {
            if line.trim() == "---" {
                break;
            }
        }
    }

    let mut picked = Vec::new();
    for raw in lines {
        let Some(line) = clean_summary_line(raw) else {
            continue;
        };
        picked.push(truncate_2(&line, if picked.is_empty() { 80 } else { 120 }));
        if picked.len() == 2 {
            break;
        }
    }
    (picked.first().cloned(), picked.get(1).cloned())
}

fn clean_summary_line(raw: &str) -> Option<String> {
    let mut line = raw.trim();
    if line.is_empty()
        || line == "---"
        || line.starts_with("```")
        || line.starts_with("~~~")
        || line.starts_with("<!--")
        || line.starts_with('|')
    {
        return None;
    }
    line = line.trim_start_matches(['#', '>']).trim();
    for marker in ["- ", "* ", "+ "] {
        if let Some(rest) = line.strip_prefix(marker) {
            line = rest.trim();
            break;
        }
    }
    if let Some((prefix, rest)) = line.split_once(". ") {
        if !prefix.is_empty() && prefix.chars().all(|c| c.is_ascii_digit()) {
            line = rest.trim();
        }
    }
    let cleaned = line
        .replace("**", "")
        .replace("__", "")
        .replace("~~", "")
        .replace('`', "");
    let cleaned = cleaned.trim();
    (!cleaned.is_empty()).then(|| cleaned.to_string())
}

fn truncate_2(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let head: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{head}\u{2026}")
    } else {
        head
    }
}

#[tauri::command]
pub fn nota_workspace_tree(
    state: State<'_, AppState>,
    sub_path: Option<String>,
    depth: Option<u32>,
    opts: Option<TreeOptions>,
) -> Result<Vec<TreeNode>> {
    let root = state
        .workspace
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| NotaError::other("No workspace is open"))?;

    let base = match sub_path {
        Some(sub) => crate::lua::api::fs::resolve_in(&root, &sub)?,
        None => root.clone(),
    };
    if !base.is_dir() {
        return Err(NotaError::other(format!(
            "{} is not a folder",
            base.display()
        )));
    }

    let base_rel = base
        .strip_prefix(&root)
        .map(|p| p.to_path_buf())
        .unwrap_or_default();

    let options_2 = {
        let set = state.settings.lock().unwrap();
        parse_options(opts, &set.files)
    };

    read_dir_sorted(&base, &base_rel, depth.unwrap_or(1), options_2)
}

fn read_dir_sorted(
    dir: &Path,
    rel: &Path,
    depth: u32,
    options_2: ResolvedTreeOptions,
) -> Result<Vec<TreeNode>> {
    let entries = std::fs::read_dir(dir).map_err(|source| NotaError::Read {
        path: dir.to_path_buf(),
        source,
    })?;

    const IGNORED_DIRECTORY_NAMES: [&str; 2] = [".git", "node_modules"];

    struct FileCandidate {
        node_2: TreeNode,
        time_2: Option<SystemTime>,
    }

    let mut dirs: Vec<FileCandidate> = Vec::new();
    let mut files: Vec<FileCandidate> = Vec::new();

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();

        if name.starts_with('.') && !options_2.show_hidden {
            continue;
        }

        if IGNORED_DIRECTORY_NAMES.contains(&name.as_str()) {
            continue;
        }

        let Ok(meta) = entry.metadata() else { continue };

        if meta.file_type().is_symlink() {
            continue;
        }

        let child_rel = rel.join(&name);
        let rel_str = child_rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");

        let time_2 = match options_2.sort {
            TreeSort::Name => None,
            TreeSort::Modified => meta.modified().ok(),

            TreeSort::Created => meta.created().ok().or_else(|| meta.modified().ok()),
        };

        if meta.is_dir() {
            dirs.push(FileCandidate {
                node_2: TreeNode {
                    name,
                    path: rel_str,
                    is_dir: true,
                    children: if depth > 1 {
                        Some(
                            read_dir_sorted(&entry.path(), &child_rel, depth - 1, options_2)
                                .unwrap_or_default(),
                        )
                    } else {
                        None
                    },
                },
                time_2,
            });
        } else if options_2.filter == FileFilter::All || is_markdown(&name) {
            files.push(FileCandidate {
                node_2: TreeNode {
                    name,
                    path: rel_str,
                    is_dir: false,
                    children: None,
                },
                time_2,
            });
        }
    }

    let by_name = |a: &FileCandidate, b: &FileCandidate| {
        a.node_2
            .name
            .to_lowercase()
            .cmp(&b.node_2.name.to_lowercase())
            .then_with(|| a.node_2.name.cmp(&b.node_2.name))
    };

    let compare = |a: &FileCandidate, b: &FileCandidate| match options_2.sort {
        TreeSort::Name => by_name(a, b),
        TreeSort::Modified | TreeSort::Created => {
            b.time_2.cmp(&a.time_2).then_with(|| by_name(a, b))
        }
    };
    dirs.sort_by(compare);
    files.sort_by(compare);

    Ok(dirs.into_iter().chain(files).map(|c| c.node_2).collect())
}

fn is_markdown(name: &str) -> bool {
    let lower = name.to_lowercase();
    [".md", ".markdown", ".mdown", ".mkd", ".mdx", ".txt"]
        .iter()
        .any(|ext| lower.ends_with(ext))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn recognizes_markdown_extension() {
        assert!(is_markdown("a.md"));
        assert!(is_markdown("A.MD"), "后缀大小写要认");
        assert!(is_markdown("b.markdown"));
        assert!(!is_markdown("c.rs"));
        assert!(!is_markdown("d.pd"));
    }

    #[test]
    fn extracts_front_matter_summary() {
        let text =
            "---\ntitle: 元数据\n---\n\n# UNIX®\n\n**厦门市槟榔中学** 2024（12） 李齐\n\n后文";
        let (title, detail) = take_summary(text);
        assert_eq!(title.as_deref(), Some("UNIX®"));
        assert_eq!(detail.as_deref(), Some("厦门市槟榔中学 2024（12） 李齐"));
    }

    #[test]
    fn filters_markdown_and_orders_directories_first() {
        let root = std::env::temp_dir().join("nota-tree-test");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("zeta")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join("a.md"), "# a").unwrap();
        std::fs::write(root.join("b.png"), "x").unwrap();

        let tree =
            read_dir_sorted(&root, Path::new(""), 1, ResolvedTreeOptions::default()).unwrap();
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["zeta", "a.md"], "目录在前、只留 md、跳过点开头");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn root_position_is_not_character_node() {
        let root = std::env::temp_dir().join("nota-tree-depth");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("d")).unwrap();
        std::fs::write(root.join("d/inner.md"), "# x").unwrap();

        let tree =
            read_dir_sorted(&root, Path::new(""), 1, ResolvedTreeOptions::default()).unwrap();
        assert!(tree[0].children.is_none());

        let tree =
            read_dir_sorted(&root, Path::new(""), 2, ResolvedTreeOptions::default()).unwrap();
        assert_eq!(tree[0].children.as_ref().unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&root);
    }

    fn large_directory(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("nota-tree-{name}"));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    fn name_list(data_2: &[TreeNode]) -> Vec<String> {
        data_2.iter().map(|n| n.name.clone()).collect()
    }

    #[test]
    fn resolves_default_tree_options() {
        let set = Files {
            tree_sort: TreeSort::Modified,
            tree_filter: FileFilter::All,
            show_hidden: true,
            ..Default::default()
        };

        let full_missing = parse_options(None, &set);
        assert_eq!(full_missing.sort, TreeSort::Modified);
        assert_eq!(full_missing.filter, FileFilter::All);
        assert!(full_missing.show_hidden);

        let only_give_schedule_required = parse_options(
            Some(TreeOptions {
                sort: Some(TreeSort::Name),
                ..Default::default()
            }),
            &set,
        );
        assert_eq!(only_give_schedule_required.sort, TreeSort::Name);
        assert_eq!(
            only_give_schedule_required.filter,
            FileFilter::All,
            "没给的那格该照设置走"
        );
        assert!(
            only_give_schedule_required.show_hidden,
            "没给的那格该照设置走"
        );

        let resolved_options = parse_options(
            Some(TreeOptions {
                show_hidden: Some(false),
                ..Default::default()
            }),
            &set,
        );
        assert!(!resolved_options.show_hidden, "显式 false 必须真的关掉");
    }

    #[test]
    fn modified_time_sorted_newest_first() {
        let root = large_directory("modified");

        std::fs::write(root.join("a-老.md"), "a").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(root.join("b-新.md"), "b").unwrap();

        let by_name =
            read_dir_sorted(&root, Path::new(""), 1, ResolvedTreeOptions::default()).unwrap();
        assert_eq!(
            name_list(&by_name),
            vec!["a-老.md", "b-新.md"],
            "名字档照旧升序"
        );

        let by_is_check = read_dir_sorted(
            &root,
            Path::new(""),
            1,
            ResolvedTreeOptions {
                sort: TreeSort::Modified,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            name_list(&by_is_check),
            vec!["b-新.md", "a-老.md"],
            "修改时间档：新的在前"
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn directories_sort_before_files() {
        let root = large_directory("dirs-first");
        std::fs::create_dir_all(root.join("d")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(root.join("后来的.md"), "x").unwrap();

        let data_2 = read_dir_sorted(
            &root,
            Path::new(""),
            1,
            ResolvedTreeOptions {
                sort: TreeSort::Modified,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(name_list(&data_2), vec!["d", "后来的.md"]);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn skips_git_and_node_modules() {
        let root = large_directory("hidden");
        std::fs::write(root.join("看得到.md"), "x").unwrap();
        std::fs::write(root.join(".env"), "A=1").unwrap();
        std::fs::create_dir_all(root.join(".github")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::create_dir_all(root.join("node_modules")).unwrap();

        let default_2 =
            read_dir_sorted(&root, Path::new(""), 1, ResolvedTreeOptions::default()).unwrap();
        assert_eq!(
            name_list(&default_2),
            vec!["看得到.md"],
            "默认档连 .env 都不列"
        );

        let only_broadcast_infer_store = read_dir_sorted(
            &root,
            Path::new(""),
            1,
            ResolvedTreeOptions {
                show_hidden: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            name_list(&only_broadcast_infer_store),
            vec![".github", "看得到.md"],
            "隐藏开了、过滤没开"
        );

        let broadcast_start = read_dir_sorted(
            &root,
            Path::new(""),
            1,
            ResolvedTreeOptions {
                show_hidden: true,
                filter: FileFilter::All,
                ..Default::default()
            },
        )
        .unwrap();
        let name = name_list(&broadcast_start);
        for change_at in [".env", ".github"] {
            assert!(
                name.contains(&change_at.to_string()),
                "{change_at} 该露出来了：{name:?}"
            );
        }
        for use_not_at in [".git", "node_modules"] {
            assert!(
                !name.contains(&use_not_at.to_string()),
                "{use_not_at} 永远不该出现：{name:?}"
            );
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn invalid_markdown_file_is_filtered() {
        let root = large_directory("filter");
        std::fs::write(root.join("a.md"), "x").unwrap();
        std::fs::write(root.join("b.png"), "x").unwrap();

        let only_markdown =
            read_dir_sorted(&root, Path::new(""), 1, ResolvedTreeOptions::default()).unwrap();
        assert_eq!(name_list(&only_markdown), vec!["a.md"]);

        let full_not = read_dir_sorted(
            &root,
            Path::new(""),
            1,
            ResolvedTreeOptions {
                filter: FileFilter::All,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(name_list(&full_not), vec!["a.md", "b.png"]);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn binary_files_have_no_sidebar_excerpt_but_text_and_utf16_do() {
        assert!(!can_extract_text_excerpt(b"plain\0binary"));
        assert!(can_extract_text_excerpt("中文摘要".as_bytes()));
        assert!(can_extract_text_excerpt(&[0xFF, 0xFE, b'A', 0, b'B', 0]));
        assert!(has_binary_suffix(Path::new("cover.PNG")));
        assert!(has_binary_suffix(Path::new("manual.pdf")));
        assert!(!has_binary_suffix(Path::new("notes.GBK.md")));
        assert!(!has_binary_suffix(Path::new("README")));
    }

    #[test]
    fn workspace_delete_handles_files_directories_and_root_guards() {
        let root = large_directory("delete-path");
        let file = root.join("delete.md");
        let nested = root.join("folder").join("delete.md");
        std::fs::write(&file, "delete me").unwrap();
        std::fs::create_dir_all(nested.parent().unwrap()).unwrap();
        std::fs::write(&nested, "nested").unwrap();

        delete_workspace_path(&root, &file).unwrap();
        assert!(!file.exists());
        delete_workspace_path(&root, nested.parent().unwrap()).unwrap();
        assert!(!nested.parent().unwrap().exists());
        assert!(delete_workspace_path(&root, &root).is_err());
        assert!(delete_workspace_path(&root, Path::new("/tmp/outside-nota")).is_err());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn unreadable_directory_returns_an_error() {
        let missing_directory = std::env::temp_dir().join("nota-tree-does-not-exist-20260925");
        let _ = std::fs::remove_dir_all(&missing_directory);

        let result = read_dir_sorted(
            &missing_directory,
            Path::new(""),
            1,
            ResolvedTreeOptions::default(),
        );
        assert!(
            result.is_err(),
            "an unreadable directory must return Err, not an empty list"
        );
        assert!(
            result.unwrap_err().to_string().contains("Could not read"),
            "the error must contain a user-readable message"
        );
    }
}
