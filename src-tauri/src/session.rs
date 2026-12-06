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

pub fn move_to_front(paths: &mut Vec<String>, path: &str) {
    if paths.first().map(String::as_str) == Some(path) {
        return;
    }
    paths.retain(|x| x != path);
    paths.insert(0, path.to_string());
    paths.truncate(MAX_RECENT_FILES);
}

pub fn clamp_scroll_fraction(v: f64) -> f64 {
    if !v.is_finite() {
        return 0.0;
    }
    v.clamp(0.0, 1.0)
}

pub fn remove_missing(session: &mut SessionState, exists: impl Fn(&str) -> bool) {
    session.open.retain(|p| exists(p));
    session.recent.retain(|p| exists(p));
    session.scroll.retain(|p, _| exists(p));
}

pub fn normalize_session(session: &mut SessionState) {
    let referenced_paths: std::collections::HashSet<&str> = session
        .open
        .iter()
        .chain(session.recent.iter())
        .map(String::as_str)
        .collect();
    session
        .scroll
        .retain(|p, _| referenced_paths.contains(p.as_str()));
    session.open.truncate(MAX_SESSIONS);
    session.recent.truncate(MAX_RECENT_FILES);
    if session.scroll.len() > MAX_SCROLL_ENTRIES {
        let discard: Vec<String> = session
            .scroll
            .keys()
            .skip(MAX_SCROLL_ENTRIES)
            .cloned()
            .collect();
        for k in discard {
            session.scroll.remove(&k);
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
            .map(|(k, v)| (k, clamp_scroll_fraction(v)))
            .collect(),
        workspace: when.workspace.filter(|s| !s.is_empty()),
        windows: when.windows,
    }
}

pub fn from_text(text: &str) -> SessionState {
    from_archive(toml::from_str::<SessionArchive>(text).unwrap_or_default())
}

pub fn to_text(session: &SessionState) -> Result<String, String> {
    let mut session = session.clone();
    normalize_session(&mut session);
    let when = SessionArchive {
        open: session.open,
        active: session.active,
        recent: session.recent,
        scroll: session.scroll,
        workspace: session.workspace,
        windows: session.windows,
    };
    let body = toml::to_string_pretty(&when)
        .map_err(|e| format!("Could not serialize the session as TOML (internal error): {e}"))?;
    Ok(format!("{FILE_HEADER}{body}"))
}

fn read_archive(file: &Path) -> SessionState {
    let Ok(text) = std::fs::read_to_string(file) else {
        return SessionState::default();
    };
    match toml::from_str::<SessionArchive>(&text) {
        Ok(when) => from_archive(when),
        Err(e) => {
            crate::debug_log!(
                "[nota] session file unreadable; using empty session: {}: {e}",
                file.display()
            );
            SessionState::default()
        }
    }
}

fn write_archive(file: &Path, session: &SessionState) -> Result<(), NotaError> {
    let text = to_text(session).map_err(NotaError::other)?;
    if let Some(parent_directory) = file.parent() {
        paths::ensure_dir(parent_directory)?;
    }

    std::fs::write(file, text).map_err(|source| NotaError::Write {
        path: file.to_path_buf(),
        source,
    })
}

fn error_message(error: NotaError) -> String {
    format!("Could not save the session: {error}")
}

pub fn read_current() -> SessionState {
    match paths::session_file() {
        Ok(file) => read_file(&file),
        Err(e) => {
            crate::debug_log!("[nota] session path unavailable; using empty session: {e}");
            SessionState::default()
        }
    }
}

pub fn read_file(file: &Path) -> SessionState {
    read_archive(file)
}

pub fn save(session: &SessionState) -> Result<(), String> {
    write_file(&paths::session_file().map_err(error_message)?, session).map_err(error_message)
}

pub fn write_file(file: &Path, session: &SessionState) -> Result<(), NotaError> {
    write_archive(file, session)
}

pub fn remember_recent(path: &str) -> Result<(), String> {
    let mut session = read_current();
    move_to_front(&mut session.recent, path);
    save(&session)
}

pub fn forget_recent(path: &str) -> Result<(), String> {
    let mut session = read_current();
    session.recent.retain(|p| p != path);
    session.scroll.remove(path);
    save(&session)
}

pub fn replace_recent(old: &str, new: &str) -> Result<(), String> {
    let mut session = read_current();
    ban_path(&mut session, old, new);
    save(&session)
}

pub fn ban_path(session: &mut SessionState, old: &str, new: &str) {
    let scroll_fraction = session.scroll.remove(old);
    if let Some(scroll_fraction) = scroll_fraction {
        session.scroll.insert(new.to_string(), scroll_fraction);
    }
    session.recent.retain(|p| p != old);
    move_to_front(&mut session.recent, new);
}

pub fn save_scroll(path: &str, scroll_fraction: f64) -> Result<(), String> {
    let mut session = read_current();
    session
        .scroll
        .insert(path.to_string(), clamp_scroll_fraction(scroll_fraction));
    save(&session)
}

pub fn save_session(open: Vec<String>, active: Option<String>) -> Result<(), String> {
    let mut session = read_current();
    session.open = open;
    session.active = active;
    save(&session)
}

pub fn save_windows(windows: WindowSnapshot) -> Result<(), String> {
    let mut session = read_current();
    session.windows = windows;
    save(&session)
}

pub fn save_workspace(path: Option<&str>) -> Result<(), String> {
    let mut session = read_current();
    session.workspace = path.map(str::to_string);
    save(&session)
}

pub fn session_file_path() -> Option<PathBuf> {
    paths::session_file().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_session(open: &[&str], recent: &[&str]) -> SessionState {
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
        let mut paths = vec!["b.md".to_string(), "a.md".to_string()];
        move_to_front(&mut paths, "a.md");
        assert_eq!(
            paths,
            vec!["a.md", "b.md"],
            "老的那条要被提到最前，不是留两条"
        );
        move_to_front(&mut paths, "c.md");
        assert_eq!(paths, vec!["c.md", "a.md", "b.md"]);
    }

    #[test]
    fn moving_existing_recent_file_is_stable() {
        let mut paths = vec!["a.md".to_string(), "b.md".to_string()];
        let original_recent = paths.clone();
        move_to_front(&mut paths, "a.md");
        assert_eq!(paths, original_recent);
    }

    #[test]
    fn recent_files_are_capped() {
        let mut paths: Vec<String> = Vec::new();
        for i in 0..(MAX_RECENT_FILES + 5) {
            move_to_front(&mut paths, &format!("f{i}.md"));
        }
        assert_eq!(paths.len(), MAX_RECENT_FILES);
        assert_eq!(
            paths[0],
            format!("f{}.md", MAX_RECENT_FILES + 4),
            "最新的要在最前"
        );
        assert!(!paths.contains(&"f0.md".to_string()), "最老的要被砍掉");
    }

    #[test]
    fn rename_updates_recent_and_scroll_paths() {
        let mut session = make_session(&[], &["/老.md", "/别的.md"]);
        session.scroll.insert("/老.md".to_string(), 0.75);
        session.scroll.insert("/别的.md".to_string(), 0.1);

        ban_path(&mut session, "/老.md", "/新.md");

        assert_eq!(
            session.recent,
            vec!["/新.md", "/别的.md"],
            "新名字进列表、老名字出去"
        );
        assert_eq!(
            session.scroll.get("/新.md"),
            Some(&0.75),
            "看到第几页要跟着走"
        );
        assert_eq!(
            session.scroll.get("/老.md"),
            None,
            "老路径的账要清掉，别留个幽灵"
        );
        assert_eq!(
            session.scroll.get("/别的.md"),
            Some(&0.1),
            "别的文档一个字节都不许动"
        );
    }

    #[test]
    fn unseen_renamed_file_is_inserted_into_recent() {
        let mut session = make_session(&[], &["/别的.md"]);
        ban_path(&mut session, "/从来没记过的.md", "/新的.md");
        assert_eq!(session.recent, vec!["/新的.md", "/别的.md"]);
        assert_eq!(
            session.scroll.get("/新的.md"),
            None,
            "本来就没比例，别凭空造一个"
        );
    }

    #[test]
    fn scroll_fraction_is_clamped_and_rejects_non_finite() {
        assert_eq!(clamp_scroll_fraction(0.42), 0.42);
        assert_eq!(clamp_scroll_fraction(-3.0), 0.0);
        assert_eq!(clamp_scroll_fraction(7.5), 1.0);
        assert_eq!(
            clamp_scroll_fraction(f64::NAN),
            0.0,
            "NaN 必须变成 0——clamp 挡不住它"
        );
        assert_eq!(clamp_scroll_fraction(f64::INFINITY), 0.0);
        assert_eq!(clamp_scroll_fraction(f64::NEG_INFINITY), 0.0);
    }

    #[test]
    fn session_round_trips_all_fields() {
        let mut session = make_session(&["/a.md", "/b.md"], &["/b.md", "/a.md"]);
        session.active = Some("/b.md".to_string());
        session.scroll.insert("/a.md".to_string(), 0.25);
        session.workspace = Some("/笔记".to_string());
        let text = to_text(&session).expect("写得出来");
        assert_eq!(from_text(&text), session);
    }

    #[test]
    fn session_serializes_workspace() {
        let mut session = make_session(&["/a.md"], &["/a.md"]);
        session.workspace = Some("/home/lqy/笔记".to_string());
        let text = to_text(&session).expect("写得出来");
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
    fn remove_missing_clears_open_recent_and_scroll() {
        let mut session = make_session(&["/a.md", "/没了.md"], &["/a.md", "/没了.md"]);
        session.scroll.insert("/没了.md".to_string(), 0.5);
        session.scroll.insert("/a.md".to_string(), 0.5);
        remove_missing(&mut session, |p| p == "/a.md");
        assert_eq!(session.open, vec!["/a.md"]);
        assert_eq!(session.recent, vec!["/a.md"]);
        assert_eq!(
            session.scroll.len(),
            1,
            "死链的滚动位置也要清：{:?}",
            session.scroll
        );
    }

    #[test]
    fn cleanup_preserves_only_open_scroll_entries() {
        let mut session = make_session(&["/a.md"], &["/a.md", "/b.md"]);
        session.scroll.insert("/a.md".to_string(), 0.1);
        session.scroll.insert("/b.md".to_string(), 0.2);
        session.scroll.insert("/早就不开了.md".to_string(), 0.3);
        normalize_session(&mut session);
        assert_eq!(session.scroll.len(), 2);
        assert!(!session.scroll.contains_key("/早就不开了.md"));
    }

    #[test]
    fn scroll_history_is_capped_when_serialized() {
        let mut session = SessionState::default();
        for i in 0..200 {
            let p = format!("/f{i}.md");
            move_to_front(&mut session.recent, &p);
            session.scroll.insert(p, 0.5);
        }
        let text = to_text(&session).expect("写得出来");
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
        let mut session = make_session(&[], &[]);
        session.open = multiple;
        normalize_session(&mut session);
        assert_eq!(session.open.len(), MAX_SESSIONS);
        assert_eq!(session.open[0], "/f0.md", "砍的是后面的，顺序不许动");
    }

    #[test]
    fn session_file_round_trip() {
        let directory = std::env::temp_dir().join(format!(
            "nota-session-test-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        std::fs::create_dir_all(&directory).expect("建临时目录");
        let file = directory.join("session.toml");

        let session = make_session(&["/a.md"], &["/a.md", "/b.md"]);
        write_file(&file, &session).expect("写得出去");
        assert_eq!(read_file(&file), session);

        write_file(&file, &make_session(&[], &[])).expect("写得出去");
        assert_eq!(read_file(&file), SessionState::default());

        std::fs::remove_file(&file).expect("删得掉");
        assert_eq!(read_file(&file), SessionState::default());

        let _ = std::fs::remove_dir_all(&directory);
    }
}
