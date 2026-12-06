use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::NotaError;
use crate::paths;

pub const MAX_RECENT_FILES: usize = 20;

pub const MAX_SESSIONS: usize = 12;

pub const MAX_SCROLL_ENTRIES: usize = 64;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SessionState {
    pub open: Vec<String>,

    pub active: Option<String>,

    pub recent: Vec<String>,

    pub scroll: BTreeMap<String, f64>,

    pub workspace: Option<String>,

    pub windows: WindowSnapshot,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct WindowSnapshot {
    #[serde(default)]
    pub settings: bool,
    #[serde(default)]
    pub about: bool,
    #[serde(default)]
    pub debug_log: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct SessionArchive {
    #[serde(default)]
    open: Vec<String>,
    #[serde(default)]
    active: Option<String>,
    #[serde(default)]
    recent: Vec<String>,
    #[serde(default)]
    scroll: BTreeMap<String, f64>,
    #[serde(default)]
    workspace: Option<String>,
    #[serde(default)]
    windows: WindowSnapshot,
}

const FILE_HEADER: &str = "# Nota session state: open documents, recent files, and scroll positions.\n# Deleting this file resets tabs and recent history but does not modify Markdown files.\n# It stores paths only, not document text.\n";

pub fn derive_into_most_enter(list_table: &mut Vec<String>, path_3: &str) {
    if list_table.first().map(String::as_str) == Some(path_3) {
        return;
    }
    list_table.retain(|x| x != path_3);
    list_table.insert(0, path_3.to_string());
    list_table.truncate(MAX_RECENT_FILES);
}

pub fn add_must_inner(v: f64) -> f64 {
    if !v.is_finite() {
        return 0.0;
    }
    v.clamp(0.0, 1.0)
}

pub fn remove_missing(session_2: &mut SessionState, store_at: impl Fn(&str) -> bool) {
    session_2.open.retain(|p| store_at(p));
    session_2.recent.retain(|p| store_at(p));
    session_2.scroll.retain(|p, _| store_at(p));
}

pub fn modify_check(session_2: &mut SessionState) {
    let package_stream: std::collections::HashSet<&str> = session_2
        .open
        .iter()
        .chain(session_2.recent.iter())
        .map(String::as_str)
        .collect();
    session_2
        .scroll
        .retain(|p, _| package_stream.contains(p.as_str()));
    session_2.open.truncate(MAX_SESSIONS);
    session_2.recent.truncate(MAX_RECENT_FILES);
    if session_2.scroll.len() > MAX_SCROLL_ENTRIES {
        let discard: Vec<String> = session_2
            .scroll
            .keys()
            .skip(MAX_SCROLL_ENTRIES)
            .cloned()
            .collect();
        for k in discard {
            session_2.scroll.remove(&k);
        }
    }
}

fn from_archive(when: SessionArchive) -> SessionState {
    SessionState {
        open: when.open,
        active: when.active.filter(|s| !s.is_empty()),
        recent: when.recent,
        scroll: when
            .scroll
            .into_iter()
            .map(|(k, v)| (k, add_must_inner(v)))
            .collect(),
        workspace: when.workspace.filter(|s| !s.is_empty()),
        windows: when.windows,
    }
}

pub fn from_text(text: &str) -> SessionState {
    from_archive(toml::from_str::<SessionArchive>(text).unwrap_or_default())
}

pub fn to_text(session_2: &SessionState) -> Result<String, String> {
    let mut session_2 = session_2.clone();
    modify_check(&mut session_2);
    let when = SessionArchive {
        open: session_2.open,
        active: session_2.active,
        recent: session_2.recent,
        scroll: session_2.scroll,
        workspace: session_2.workspace,
        windows: session_2.windows,
    };
    let body = toml::to_string_pretty(&when)
        .map_err(|e| format!("Could not serialize the session as TOML (internal error): {e}"))?;
    Ok(format!("{FILE_HEADER}{body}"))
}

fn read_archive_2(file_3: &Path) -> SessionState {
    let Ok(text) = std::fs::read_to_string(file_3) else {
        return SessionState::default();
    };
    match toml::from_str::<SessionArchive>(&text) {
        Ok(when) => from_archive(when),
        Err(e) => {
            crate::debug_log!(
                "[nota] session file unreadable; using empty session: {}: {e}",
                file_3.display()
            );
            SessionState::default()
        }
    }
}

fn write_archive(file_3: &Path, session_2: &SessionState) -> Result<(), NotaError> {
    let text = to_text(session_2).map_err(NotaError::other)?;
    if let Some(service) = file_3.parent() {
        paths::ensure_dir(service)?;
    }

    std::fs::write(file_3, text).map_err(|source| NotaError::Write {
        path: file_3.to_path_buf(),
        source,
    })
}

fn error_message(error: NotaError) -> String {
    format!("Could not save the session: {error}")
}

pub fn read_2() -> SessionState {
    match paths::session_file() {
        Ok(file_3) => read_file_2(&file_3),
        Err(e) => {
            crate::debug_log!("[nota] session path unavailable; using empty session: {e}");
            SessionState::default()
        }
    }
}

pub fn read_file_2(file_3: &Path) -> SessionState {
    read_archive_2(file_3)
}

pub fn write_2(session_2: &SessionState) -> Result<(), String> {
    write_file_2(&paths::session_file().map_err(error_message)?, session_2).map_err(error_message)
}

pub fn write_file_2(file_3: &Path, session_2: &SessionState) -> Result<(), NotaError> {
    write_archive(file_3, session_2)
}

pub fn remember_recent_2(path_3: &str) -> Result<(), String> {
    let mut session_2 = read_2();
    derive_into_most_enter(&mut session_2.recent, path_3);
    write_2(&session_2)
}

pub fn forget_recent(path_3: &str) -> Result<(), String> {
    let mut session_2 = read_2();
    session_2.recent.retain(|p| p != path_3);
    session_2.scroll.remove(path_3);
    write_2(&session_2)
}

pub fn replace_recent(old: &str, new: &str) -> Result<(), String> {
    let mut session_2 = read_2();
    ban_path(&mut session_2, old, new);
    write_2(&session_2)
}

pub fn ban_path(session_2: &mut SessionState, old: &str, new: &str) {
    let must_inner = session_2.scroll.remove(old);
    if let Some(must_inner) = must_inner {
        session_2.scroll.insert(new.to_string(), must_inner);
    }
    session_2.recent.retain(|p| p != old);
    derive_into_most_enter(&mut session_2.recent, new);
}

pub fn save_scroll(path_3: &str, must_inner: f64) -> Result<(), String> {
    let mut session_2 = read_2();
    session_2
        .scroll
        .insert(path_3.to_string(), add_must_inner(must_inner));
    write_2(&session_2)
}

pub fn save_session(open: Vec<String>, active: Option<String>) -> Result<(), String> {
    let mut session_2 = read_2();
    session_2.open = open;
    session_2.active = active;
    write_2(&session_2)
}

pub fn save_windows(windows: WindowSnapshot) -> Result<(), String> {
    let mut session_2 = read_2();
    session_2.windows = windows;
    write_2(&session_2)
}

pub fn save_workspace(path_3: Option<&str>) -> Result<(), String> {
    let mut session_2 = read_2();
    session_2.workspace = path_3.map(str::to_string);
    write_2(&session_2)
}

pub fn target_3() -> Option<PathBuf> {
    paths::session_file().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_2(open: &[&str], recent: &[&str]) -> SessionState {
        SessionState {
            open: open.iter().map(|s| s.to_string()).collect(),
            active: open.first().map(|s| s.to_string()),
            recent: recent.iter().map(|s| s.to_string()).collect(),
            scroll: BTreeMap::new(),
            workspace: None,
            windows: WindowSnapshot::default(),
        }
    }

    #[test]
    fn recent_files_move_to_front_without_duplicates() {
        let mut list_table = vec!["b.md".to_string(), "a.md".to_string()];
        derive_into_most_enter(&mut list_table, "a.md");
        assert_eq!(
            list_table,
            vec!["a.md", "b.md"],
            "老的那条要被提到最前，不是留两条"
        );
        derive_into_most_enter(&mut list_table, "c.md");
        assert_eq!(list_table, vec!["c.md", "a.md", "b.md"]);
    }

    #[test]
    fn moving_existing_recent_file_is_stable() {
        let mut list_table = vec!["a.md".to_string(), "b.md".to_string()];
        let original_recent = list_table.clone();
        derive_into_most_enter(&mut list_table, "a.md");
        assert_eq!(list_table, original_recent);
    }

    #[test]
    fn recent_files_are_capped() {
        let mut list_table: Vec<String> = Vec::new();
        for i in 0..(MAX_RECENT_FILES + 5) {
            derive_into_most_enter(&mut list_table, &format!("f{i}.md"));
        }
        assert_eq!(list_table.len(), MAX_RECENT_FILES);
        assert_eq!(
            list_table[0],
            format!("f{}.md", MAX_RECENT_FILES + 4),
            "最新的要在最前"
        );
        assert!(!list_table.contains(&"f0.md".to_string()), "最老的要被砍掉");
    }

    #[test]
    fn rename_updates_recent_and_scroll_paths() {
        let mut session_2 = create_2(&[], &["/老.md", "/别的.md"]);
        session_2.scroll.insert("/老.md".to_string(), 0.75);
        session_2.scroll.insert("/别的.md".to_string(), 0.1);

        ban_path(&mut session_2, "/老.md", "/新.md");

        assert_eq!(
            session_2.recent,
            vec!["/新.md", "/别的.md"],
            "新名字进列表、老名字出去"
        );
        assert_eq!(
            session_2.scroll.get("/新.md"),
            Some(&0.75),
            "看到第几页要跟着走"
        );
        assert_eq!(
            session_2.scroll.get("/老.md"),
            None,
            "老路径的账要清掉，别留个幽灵"
        );
        assert_eq!(
            session_2.scroll.get("/别的.md"),
            Some(&0.1),
            "别的文档一个字节都不许动"
        );
    }

    #[test]
    fn unseen_renamed_file_is_inserted_into_recent() {
        let mut session_2 = create_2(&[], &["/别的.md"]);
        ban_path(&mut session_2, "/从来没记过的.md", "/新的.md");
        assert_eq!(session_2.recent, vec!["/新的.md", "/别的.md"]);
        assert_eq!(
            session_2.scroll.get("/新的.md"),
            None,
            "本来就没比例，别凭空造一个"
        );
    }

    #[test]
    fn scroll_fraction_is_clamped_and_rejects_non_finite() {
        assert_eq!(add_must_inner(0.42), 0.42);
        assert_eq!(add_must_inner(-3.0), 0.0);
        assert_eq!(add_must_inner(7.5), 1.0);
        assert_eq!(
            add_must_inner(f64::NAN),
            0.0,
            "NaN 必须变成 0——clamp 挡不住它"
        );
        assert_eq!(add_must_inner(f64::INFINITY), 0.0);
        assert_eq!(add_must_inner(f64::NEG_INFINITY), 0.0);
    }

    #[test]
    fn session_round_trips_all_fields() {
        let mut session_2 = create_2(&["/a.md", "/b.md"], &["/b.md", "/a.md"]);
        session_2.active = Some("/b.md".to_string());
        session_2.scroll.insert("/a.md".to_string(), 0.25);
        session_2.workspace = Some("/笔记".to_string());
        let text = to_text(&session_2).expect("写得出来");
        assert_eq!(from_text(&text), session_2);
    }

    #[test]
    fn session_serializes_workspace() {
        let mut session_2 = create_2(&["/a.md"], &["/a.md"]);
        session_2.workspace = Some("/home/lqy/笔记".to_string());
        let text = to_text(&session_2).expect("写得出来");
        assert!(
            text.contains("workspace = \"/home/lqy/笔记\""),
            "工作区得写进文件里（用户翻这份文件时该看得见）：\n{text}"
        );
        assert_eq!(
            from_text(&text).workspace.as_deref(),
            Some("/home/lqy/笔记")
        );
    }

    #[test]
    fn missing_workspace_key_remains_none() {
        let loaded = from_text("open = [\"/a.md\"]\nactive = \"/a.md\"\nrecent = [\"/a.md\"]\n");
        assert_eq!(loaded.open, vec!["/a.md"], "别的字段一个都不能跟着丢");
        assert_eq!(loaded.workspace, None);
    }

    #[test]
    fn empty_workspace_becomes_none() {
        assert_eq!(from_text("workspace = \"\"\n").workspace, None);
    }

    #[test]
    fn empty_session_round_trips() {
        let text = to_text(&SessionState::default()).expect("写得出来");
        assert!(
            text.contains("Deleting this file"),
            "missing file header: {text}"
        );
        assert_eq!(from_text(&text), SessionState::default());
    }

    #[test]
    fn malformed_session_falls_back_to_default() {
        assert_eq!(from_text("这不是 toml {{{"), SessionState::default());
        assert_eq!(from_text(""), SessionState::default());
    }

    #[test]
    fn scroll_entries_are_clamped_on_load() {
        let loaded = from_text("[scroll]\n\"/a.md\" = 3.5\n\"/b.md\" = -1.0\n");
        assert_eq!(loaded.scroll["/a.md"], 1.0);
        assert_eq!(loaded.scroll["/b.md"], 0.0);
    }

    #[test]
    fn empty_active_becomes_none() {
        assert_eq!(from_text("active = \"\"\n").active, None);
    }

    #[test]
    fn request_four_link_handle_three_out_all_request_drop() {
        let mut session_2 = create_2(&["/a.md", "/没了.md"], &["/a.md", "/没了.md"]);
        session_2.scroll.insert("/没了.md".to_string(), 0.5);
        session_2.scroll.insert("/a.md".to_string(), 0.5);
        remove_missing(&mut session_2, |p| p == "/a.md");
        assert_eq!(session_2.open, vec!["/a.md"]);
        assert_eq!(session_2.recent, vec!["/a.md"]);
        assert_eq!(
            session_2.scroll.len(),
            1,
            "死链的滚动位置也要清：{:?}",
            session_2.scroll
        );
    }

    #[test]
    fn cleanup_preserves_only_open_scroll_entries() {
        let mut session_2 = create_2(&["/a.md"], &["/a.md", "/b.md"]);
        session_2.scroll.insert("/a.md".to_string(), 0.1);
        session_2.scroll.insert("/b.md".to_string(), 0.2);
        session_2.scroll.insert("/早就不开了.md".to_string(), 0.3);
        modify_check(&mut session_2);
        assert_eq!(session_2.scroll.len(), 2);
        assert!(!session_2.scroll.contains_key("/早就不开了.md"));
    }

    #[test]
    fn scroll_history_is_capped_when_serialized() {
        let mut session_2 = SessionState::default();
        for i in 0..200 {
            let p = format!("/f{i}.md");
            derive_into_most_enter(&mut session_2.recent, &p);
            session_2.scroll.insert(p, 0.5);
        }
        let text = to_text(&session_2).expect("写得出来");
        let return_incoming = from_text(&text);
        assert!(
            return_incoming.scroll.len() <= MAX_RECENT_FILES,
            "滚动表没有被压回来：{} 条",
            return_incoming.scroll.len()
        );
    }

    #[test]
    fn open_documents_are_capped_without_reordering() {
        let multiple: Vec<String> = (0..(MAX_SESSIONS + 6))
            .map(|i| format!("/f{i}.md"))
            .collect();
        let mut session_2 = create_2(&[], &[]);
        session_2.open = multiple;
        modify_check(&mut session_2);
        assert_eq!(session_2.open.len(), MAX_SESSIONS);
        assert_eq!(session_2.open[0], "/f0.md", "砍的是后面的，顺序不许动");
    }

    #[test]
    fn session_file_round_trip() {
        let directory_2 = std::env::temp_dir().join(format!(
            "nota-session-test-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        std::fs::create_dir_all(&directory_2).expect("建临时目录");
        let file_3 = directory_2.join("session.toml");

        let session_2 = create_2(&["/a.md"], &["/a.md", "/b.md"]);
        write_file_2(&file_3, &session_2).expect("写得出去");
        assert_eq!(read_file_2(&file_3), session_2);

        write_file_2(&file_3, &create_2(&[], &[])).expect("写得出去");
        assert_eq!(read_file_2(&file_3), SessionState::default());

        std::fs::remove_file(&file_3).expect("删得掉");
        assert_eq!(read_file_2(&file_3), SessionState::default());

        let _ = std::fs::remove_dir_all(&directory_2);
    }
}
