use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::error::{NotaError, Result};

pub const EVENT_EDIT: &str = "nota:document-edit";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct DocId(pub u64);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Document {
    pub id: DocId,

    pub draft_id: String,

    pub path: Option<PathBuf>,

    pub title: String,

    pub text: String,

    #[serde(default = "default_encoding")]
    pub encoding: String,

    #[serde(default = "default_line_ending")]
    pub line_ending: String,

    pub dirty: bool,

    pub revision: u64,

    #[serde(skip)]
    pub untitled_index: u64,

    #[serde(skip)]
    pub clean_text: String,

    #[serde(skip)]
    pub select_get: Option<SelectionSnapshot>,
}

fn default_encoding() -> String {
    crate::text_encoding::UTF8_ENCODING.to_string()
}

fn default_line_ending() -> String {
    "lf".to_string()
}

fn new_draft_id() -> String {
    static NEXT_DRAFT_ID: AtomicU64 = AtomicU64::new(0);
    let serial = NEXT_DRAFT_ID.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    format!("{}-{nanos:x}-{serial:x}", std::process::id())
}

fn detect_line_ending(text: &str) -> String {
    if text.contains("\r\n") {
        "crlf".to_string()
    } else {
        "lf".to_string()
    }
}

fn with_line_ending(text: &str, label: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    if label.eq_ignore_ascii_case("crlf") {
        normalized.replace('\n', "\r\n")
    } else {
        normalized
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SelectionSnapshot {
    pub text: String,
    pub empty: bool,
}

impl Default for SelectionSnapshot {
    fn default() -> Self {
        Self {
            text: String::new(),
            empty: true,
        }
    }
}

impl Document {
    pub fn is_untitled(&self) -> bool {
        self.path.is_none()
    }

    pub fn path_string(&self) -> Option<String> {
        self.path
            .as_ref()
            .and_then(|p| p.to_str())
            .map(str::to_owned)
    }
}

mod title;
pub use title::derive_title;

#[derive(Debug, Default)]
pub struct DocumentStore {
    docs: Vec<Document>,
    active: Option<DocId>,
    next_id: u64,
    untitled_count: u64,

    strict_markdown: bool,
    read_only: bool,
}

impl DocumentStore {
    pub fn new(strict_markdown: bool) -> Self {
        Self {
            strict_markdown,
            ..Self::default()
        }
    }

    fn alloc_id(&mut self) -> DocId {
        self.next_id += 1;
        DocId(self.next_id)
    }

    pub fn create_untitled(&mut self) -> DocId {
        self.create_untitled_with_text(String::new(), None)
    }

    pub fn create_untitled_with_text(&mut self, text: String, title_hint: Option<String>) -> DocId {
        self.untitled_count += 1;
        let id = self.alloc_id();
        let idx = self.untitled_count;
        let mut title = derive_title(&text, None, idx, self.strict_markdown);
        if title.starts_with("Untitled ") {
            if let Some(hint) = title_hint.filter(|hint| !hint.trim().is_empty()) {
                title = hint;
            }
        }
        let dirty = !text.is_empty();
        let line_ending = detect_line_ending(&text);
        let doc = Document {
            id,
            draft_id: new_draft_id(),
            path: None,
            title,
            text,
            encoding: crate::text_encoding::UTF8_ENCODING.to_string(),
            line_ending,
            dirty,
            revision: 0,
            untitled_index: idx,
            clean_text: String::new(),
            select_get: None,
        };
        self.docs.push(doc);
        self.active = Some(id);
        id
    }

    pub fn open(&mut self, path: &Path) -> Result<DocId> {
        if let Some(existing) = self.docs.iter().find(|d| d.path.as_deref() == Some(path)) {
            let id = existing.id;
            self.active = Some(id);
            return Ok(id);
        }

        let (text, encoding) = crate::text_encoding::read_file(path)?;
        let line_ending = detect_line_ending(&text);

        let clean = text.clone();
        let id = self.alloc_id();
        self.docs.push(Document {
            id,
            draft_id: new_draft_id(),
            path: Some(path.to_path_buf()),
            title: derive_title(&text, Some(path), 0, self.strict_markdown),
            text,
            encoding,
            line_ending,
            dirty: false,
            revision: 0,

            untitled_index: 0,
            clean_text: clean,
            select_get: None,
        });
        self.active = Some(id);
        Ok(id)
    }

    pub fn restore_draft(&mut self, draft: &crate::draft::Draft) -> Result<DocId> {
        if draft.version > 1 {
            return Err(NotaError::other(format!(
                "Draft version {} is newer than this version of Nota",
                draft.version
            )));
        }

        let source = draft.path.as_ref().map(PathBuf::from);
        let id = source
            .as_deref()
            .filter(|path| path.is_file())
            .and_then(|path| self.open(path).ok())
            .unwrap_or_else(|| {
                self.create_untitled_with_text(draft.text.clone(), Some(draft.title.clone()))
            });

        let strict = self.strict_markdown;
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        doc.draft_id = draft.id.clone();
        doc.encoding = draft.encoding.clone();
        doc.line_ending = if draft.line_ending.eq_ignore_ascii_case("crlf") {
            "crlf".to_string()
        } else {
            "lf".to_string()
        };
        doc.text = draft.text.clone();
        doc.dirty = doc.text != doc.clean_text;
        doc.revision += 1;
        doc.title = derive_title(&doc.text, doc.path.as_deref(), doc.untitled_index, strict);
        self.active = Some(id);
        Ok(id)
    }

    pub fn reload(&mut self, id: DocId) -> Result<()> {
        let strict = self.strict_markdown;
        let path = self
            .get(id)
            .and_then(|d| d.path.clone())
            .ok_or(NotaError::NoActiveDocument)?;
        let (text, encoding) = crate::text_encoding::read_file(&path)?;
        let line_ending = detect_line_ending(&text);
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        let idx = doc.untitled_index;
        doc.title = derive_title(&text, Some(&path), idx, strict);
        doc.encoding = encoding;
        doc.line_ending = line_ending;
        doc.clean_text = text.clone();
        doc.text = text;
        doc.dirty = false;
        doc.revision += 1;
        Ok(())
    }

    pub fn sync(&mut self, id: DocId, text: String) -> Result<u64> {
        let strict = self.strict_markdown;
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        if doc.text == text {
            return Ok(doc.revision);
        }
        doc.text = text;
        doc.dirty = doc.text != doc.clean_text;
        doc.revision += 1;
        let idx = doc.untitled_index;
        doc.title = derive_title(&doc.text, doc.path.as_deref(), idx, strict);
        Ok(doc.revision)
    }

    pub fn settle(&mut self, id: DocId, text: String) -> Result<u64> {
        let strict = self.strict_markdown;
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;

        if doc.text != text {
            doc.text = text.clone();
            doc.revision += 1;
            let idx = doc.untitled_index;
            doc.title = derive_title(&doc.text, doc.path.as_deref(), idx, strict);
        }

        doc.clean_text = text;
        doc.dirty = false;
        Ok(doc.revision)
    }

    pub fn save(&mut self, id: DocId, path_override: Option<PathBuf>) -> Result<PathBuf> {
        let strict = self.strict_markdown;
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        let previous_path = doc.path.clone();
        let path = match path_override {
            Some(p) => {
                doc.path = Some(p.clone());
                p
            }
            None => doc
                .path
                .clone()
                .ok_or_else(|| NotaError::other("The document has no path; use Save As"))?,
        };

        if !doc.dirty && previous_path.as_ref() == Some(&path) {
            return Ok(path);
        }

        if let Some(parent) = path.parent() {
            crate::paths::ensure_dir(parent)?;
        }
        let disk_text = with_line_ending(&doc.text, &doc.line_ending);
        crate::text_encoding::an_encoding_write(&path, &disk_text, &doc.encoding)?;

        doc.dirty = false;
        doc.clean_text = doc.text.clone();
        let idx = doc.untitled_index;
        doc.title = derive_title(&doc.text, Some(&path), idx, strict);
        doc.revision += 1;
        Ok(path)
    }

    pub fn set_line_ending(&mut self, id: DocId, label: &str) -> Result<()> {
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        doc.line_ending = if label.eq_ignore_ascii_case("crlf") {
            "crlf".to_string()
        } else {
            "lf".to_string()
        };
        Ok(())
    }

    pub fn move_to_2(&mut self, id: DocId, target_2: PathBuf) -> Result<PathBuf> {
        let strict = self.strict_markdown;
        let old = self.get(id).and_then(|d| d.path.clone()).ok_or_else(|| {
            NotaError::other("The document has not been saved; use Save As to choose a location")
        })?;

        crate::file_move::one_dynamic(&old, &target_2)?;

        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        doc.path = Some(target_2.clone());
        let idx = doc.untitled_index;
        doc.title = derive_title(&doc.text, Some(&target_2), idx, strict);
        doc.revision += 1;
        Ok(target_2)
    }

    pub fn close(&mut self, id: DocId) {
        self.docs.retain(|d| d.id != id);
        if self.active == Some(id) {
            self.active = self.docs.last().map(|d| d.id);
        }
    }

    pub fn get(&self, id: DocId) -> Option<&Document> {
        self.docs.iter().find(|d| d.id == id)
    }

    pub fn get_mut(&mut self, id: DocId) -> Option<&mut Document> {
        self.docs.iter_mut().find(|d| d.id == id)
    }

    pub fn active(&self) -> Option<&Document> {
        self.active.and_then(|id| self.get(id))
    }

    pub fn active_id(&self) -> Option<DocId> {
        self.active
    }

    pub fn set_active(&mut self, id: DocId) -> Result<()> {
        if self.get(id).is_none() {
            return Err(NotaError::other(format!("Document not found: {id:?}")));
        }
        self.active = Some(id);
        Ok(())
    }

    pub fn list(&self) -> &[Document] {
        &self.docs
    }

    pub fn save_selection(&mut self, id: DocId, select_get: SelectionSnapshot) -> Result<()> {
        let doc = self.get_mut(id).ok_or(NotaError::NoActiveDocument)?;
        doc.select_get = Some(select_get);
        Ok(())
    }

    pub fn set_strict_markdown(&mut self, strict: bool) {
        if self.strict_markdown == strict {
            return;
        }
        self.strict_markdown = strict;
        let strict = self.strict_markdown;
        for doc in &mut self.docs {
            let idx = doc.untitled_index;
            doc.title = derive_title(&doc.text, doc.path.as_deref(), idx, strict);
        }
    }

    pub fn set_read_only(&mut self, read_only: bool) {
        self.read_only = read_only;
    }

    pub fn is_read_only(&self) -> bool {
        self.read_only
    }

    pub fn has_unsaved(&self) -> bool {
        self.docs.iter().any(|d| d.dirty)
    }
}

#[cfg(test)]
mod draft_tests;

#[cfg(test)]
mod tests {
    use super::*;

    const LAX: bool = false;
    const STRICT: bool = true;

    #[test]
    fn derives_title_from_front_matter() {
        let text = "---\ntitle: 我的笔记\n---\n\n# 别的标题\n";
        assert_eq!(derive_title(text, None, 1, LAX), "我的笔记");
    }

    #[test]
    fn derives_title_from_first_heading() {
        let text = "前言\n\n## 小节标题 ##\n\n正文\n";
        assert_eq!(derive_title(text, None, 1, LAX), "小节标题");
    }

    #[test]
    fn ignores_heading_syntax_inside_fenced_code() {
        let text = "```sh\n# 这是注释不是标题\n```\n\n# 真标题\n";
        assert_eq!(derive_title(text, None, 1, LAX), "真标题");
    }

    #[test]
    fn hashtag_is_not_a_strict_heading() {
        let text = "#标签 不是标题\n";
        assert_eq!(derive_title(text, None, 7, STRICT), "Untitled 7");

        assert_eq!(derive_title(text, None, 7, LAX), "标签 不是标题");
    }

    #[test]
    fn strict_and_lax_stores_use_different_heading_rules() {
        let validate = DocumentStore::new(STRICT);
        let mut validate = validate;
        let id = validate.create_untitled();
        validate.sync(id, "#标签\n".to_owned()).unwrap();
        assert_eq!(
            validate.get(id).unwrap().title,
            "Untitled 1",
            "严格仓里这行不是标题"
        );

        let mut width_loose = DocumentStore::new(LAX);
        let id = width_loose.create_untitled();
        width_loose.sync(id, "#标签\n".to_owned()).unwrap();
        assert_eq!(
            width_loose.get(id).unwrap().title,
            "标签",
            "宽松仓里它是标题"
        );
    }

    #[test]
    fn imported_heading_uses_inline_title() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled_with_text(
            "# 导入的标题\n\n正文".to_string(),
            Some("原文件名".to_string()),
        );
        let doc = s.get(id).expect("刚建的文档应当在");
        assert_eq!(doc.title, "导入的标题");
        assert_eq!(doc.text, "# 导入的标题\n\n正文");
        assert!(doc.dirty, "导入内容还没有存盘，必须显示未保存状态");
        assert_eq!(doc.clean_text, "");
    }

    #[test]
    fn imported_plain_text_uses_source_filename() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled_with_text("只有正文".to_string(), Some("会议记录".to_string()));
        assert_eq!(s.get(id).expect("刚建的文档应当在").title, "会议记录");
    }

    #[test]
    fn hashtag_with_space_is_a_heading_in_both_modes() {
        let text = "# 你好\n";
        assert_eq!(derive_title(text, None, 7, STRICT), "你好");
        assert_eq!(derive_title(text, None, 7, LAX), "你好");
    }

    #[test]
    fn filename_fallback_strips_extension() {
        assert_eq!(
            derive_title("正文而已", Some(Path::new("/tmp/我的文档.md")), 1, LAX),
            "我的文档"
        );
        assert_eq!(derive_title("正文而已", None, 3, LAX), "Untitled 3");
    }

    #[test]
    fn changing_heading_mode_updates_title() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();
        s.sync(id, "#标签\n".to_owned()).unwrap();

        assert_eq!(s.get(id).unwrap().title, "标签");

        let dirty = s.get(id).unwrap().dirty;

        s.set_strict_markdown(STRICT);
        assert_eq!(
            s.get(id).unwrap().title,
            "Untitled 1",
            "严格之后这行不是标题了"
        );

        s.set_strict_markdown(LAX);
        assert_eq!(s.get(id).unwrap().title, "标签", "改回来要跟着回来");

        assert_eq!(
            s.get(id).unwrap().dirty,
            dirty,
            "重算标题不该顺手把文档标成已修改"
        );
    }

    #[test]
    fn unchanged_content_preserves_revision() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();
        let r0 = s.get(id).unwrap().revision;
        assert_eq!(s.sync(id, String::new()).unwrap(), r0);
        let r1 = s.sync(id, "变了".to_owned()).unwrap();
        assert_eq!(r1, r0 + 1);
        assert!(s.get(id).unwrap().dirty);
    }

    #[test]
    fn opening_same_path_reuses_tab() {
        let dir = std::env::temp_dir().join("nota-docstore-dedupe");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.md");
        std::fs::write(&path, "# A\n").unwrap();

        let mut s = DocumentStore::new(LAX);
        let a = s.open(&path).unwrap();
        let b = s.open(&path).unwrap();
        assert_eq!(a, b);
        assert_eq!(s.list().len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn nested_documents_with_the_same_file_name_save_independently() {
        let root = std::env::temp_dir().join("nota-docstore-same-name");
        let _ = std::fs::remove_dir_all(&root);
        let first = root.join("first");
        let second = root.join("second");
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();
        let first_path = first.join("notes.md");
        let second_path = second.join("notes.md");
        std::fs::write(&first_path, "# First\n").unwrap();
        std::fs::write(&second_path, "# Second\n").unwrap();

        let mut store = DocumentStore::new(LAX);
        let first_id = store.open(&first_path).unwrap();
        let second_id = store.open(&second_path).unwrap();
        assert_ne!(first_id, second_id);

        store
            .sync(first_id, "# First changed\n".to_owned())
            .unwrap();
        store
            .sync(second_id, "# Second changed\n".to_owned())
            .unwrap();
        store.save(first_id, None).unwrap();
        store.save(second_id, None).unwrap();

        assert_eq!(
            std::fs::read_to_string(&first_path).unwrap(),
            "# First changed\n"
        );
        assert_eq!(
            std::fs::read_to_string(&second_path).unwrap(),
            "# Second changed\n"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn save_as_clears_unsaved_state() {
        let dir = std::env::temp_dir().join("nota-docstore-save");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();
        s.sync(id, "# 你好\n".to_owned()).unwrap();
        assert!(s.has_unsaved());

        let target = dir.join("out.md");
        s.save(id, Some(target.clone())).unwrap();
        assert!(!s.has_unsaved());
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "# 你好\n");
        assert_eq!(s.get(id).unwrap().path.as_deref(), Some(target.as_path()));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn gbk_document_roundtrips_as_gbk() {
        let dir = std::env::temp_dir().join("nota-docstore-gbk");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("gbk.md");
        crate::text_encoding::an_encoding_write(&path, "# 初始中文\n", "GBK").unwrap();

        let mut s = DocumentStore::new(LAX);
        let id = s.open(&path).unwrap();
        let opened = s.get(id).unwrap();
        assert_eq!(opened.text, "# 初始中文\n");
        assert_eq!(opened.encoding, "GBK");

        s.sync(id, "# 修改后的中文\n".to_owned()).unwrap();
        s.save(id, None).unwrap();

        let raw = std::fs::read(&path).unwrap();
        let (decoded, encoding) = crate::text_encoding::guess_decode(&raw);
        assert_eq!(encoding, "GBK", "saving changed the encoding");
        assert_eq!(decoded, "# 修改后的中文\n");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn move_document_preserves_dirty_content() {
        let dir = std::env::temp_dir().join("nota-docstore-move");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let old = dir.join("老名字.md");
        std::fs::write(&old, "盘上的旧内容\n").unwrap();

        let mut s = DocumentStore::new(LAX);
        let id = s.open(&old).unwrap();

        s.sync(id, "盘上的旧内容\n\n新写的一段\n".to_owned())
            .unwrap();
        let revision_before_move = s.get(id).unwrap().revision;
        assert!(s.get(id).unwrap().dirty);

        let new = dir.join("新名字.md");
        let target_3 = s.move_to_2(id, new.clone()).unwrap();

        assert_eq!(target_3, new);
        assert!(!old.exists(), "盘上那份要跟着改名");
        assert_eq!(
            std::fs::read_to_string(&new).unwrap(),
            "盘上的旧内容\n",
            "盘上留的是**上一次存过的**内容，未保存的改动还在内存里"
        );
        let doc = s.get(id).unwrap();
        assert_eq!(doc.path.as_deref(), Some(new.as_path()));
        assert_eq!(doc.title, "新名字", "标题取自文件名，改了名就该换");
        assert!(doc.dirty, "未保存的改动不许被这一次挪动抹掉");
        assert_eq!(doc.text, "盘上的旧内容\n\n新写的一段\n");
        assert!(
            doc.revision > revision_before_move,
            "路径变了也是一次该让插件知道的变化"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn failed_move_preserves_original_document() {
        let dir = std::env::temp_dir().join("nota-docstore-move-fail");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let old = dir.join("甲.md");
        std::fs::write(&old, "甲的正文\n").unwrap();
        let expand = dir.join("乙.md");
        std::fs::write(&expand, "乙的正文\n").unwrap();

        let mut s = DocumentStore::new(LAX);
        let id = s.open(&old).unwrap();
        let revision_before_move = s.get(id).unwrap().revision;

        assert!(s.move_to_2(id, expand.clone()).is_err());

        let doc = s.get(id).unwrap();
        assert_eq!(doc.path.as_deref(), Some(old.as_path()));
        assert_eq!(doc.title, "甲");
        assert_eq!(doc.revision, revision_before_move, "没挪成就什么都没变");
        assert_eq!(std::fs::read_to_string(&expand).unwrap(), "乙的正文\n");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn moving_untitled_document_requires_save_as() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();
        let to = std::env::temp_dir().join("nota-不该出现的.md");
        let error = s.move_to_2(id, to.clone()).unwrap_err().to_string();

        assert!(
            error.contains("Save As"),
            "expected actionable guidance: {error}"
        );
        assert!(!to.exists(), "不许在用户没选过的地方留下一份文件");
    }

    #[test]
    fn save_as_requires_a_path() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();
        assert!(s.save(id, None).is_err());
    }

    #[test]
    fn untitled_titles_are_assigned_as_distinct_numbers() {
        let mut s = DocumentStore::new(LAX);
        let a = s.create_untitled();
        let b = s.create_untitled();
        assert_eq!(s.get(a).unwrap().title, "Untitled 1");
        assert_eq!(s.get(b).unwrap().title, "Untitled 2");

        s.sync(a, "只是正文".to_owned()).unwrap();
        s.sync(b, "另一份正文".to_owned()).unwrap();
        assert_eq!(s.get(a).unwrap().title, "Untitled 1");
        assert_eq!(s.get(b).unwrap().title, "Untitled 2");
    }

    #[test]
    fn normalization_marks_document_dirty() {
        let dir = std::env::temp_dir().join("nota-docstore-settle");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.md");
        std::fs::write(&path, "# A\n").unwrap();

        let mut s = DocumentStore::new(LAX);
        let id = s.open(&path).unwrap();
        assert!(!s.get(id).unwrap().dirty, "刚打开不该脏");

        s.sync(id, "# A\n\n".to_owned()).unwrap();
        assert!(s.get(id).unwrap().dirty, "规范化确实让它与磁盘不同了");

        s.settle(id, "# A\n\n".to_owned()).unwrap();
        assert!(!s.get(id).unwrap().dirty, "settle 之后不该脏");

        s.sync(id, "# A\n\n新写的".to_owned()).unwrap();
        assert!(s.get(id).unwrap().dirty);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn syncing_empty_text_does_not_mark_dirty() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();
        assert!(!s.get(id).unwrap().dirty);
        s.sync(id, "".to_owned()).unwrap();
        assert!(!s.get(id).unwrap().dirty, "推空串不该变脏");
        s.sync(id, "有东西了".to_owned()).unwrap();
        assert!(s.get(id).unwrap().dirty);

        let path = std::env::temp_dir().join("nota-docstore-untitled-clean.md");
        s.save(id, Some(path.clone())).unwrap();
        assert!(!s.get(id).unwrap().dirty);
        s.sync(id, "有东西了".to_owned()).unwrap();
        assert!(!s.get(id).unwrap().dirty, "推回一模一样的内容不该变脏");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn saving_selection_preserves_revision_and_dirty_state() {
        let mut s = DocumentStore::new(LAX);
        let id = s.create_untitled();

        assert!(s.get(id).unwrap().select_get.is_none());

        let original_revision = s.get(id).unwrap().revision;
        s.save_selection(
            id,
            SelectionSnapshot {
                text: "选中".to_owned(),
                empty: false,
            },
        )
        .unwrap();

        let d = s.get(id).unwrap();
        assert_eq!(d.select_get.as_ref().unwrap().text, "选中");
        assert!(!d.select_get.as_ref().unwrap().empty);
        assert_eq!(d.revision, original_revision, "选区不该撞 revision");
        assert!(!d.dirty, "选区不该撞 dirty");
        assert!(d.text.is_empty(), "选区不该改正文镜像");

        s.save_selection(
            id,
            SelectionSnapshot {
                text: String::new(),
                empty: true,
            },
        )
        .unwrap();
        let d = s.get(id).unwrap();
        assert!(d.select_get.as_ref().unwrap().empty);
        assert!(d.select_get.as_ref().unwrap().text.is_empty());

        let add = DocId(9999);
        assert!(s.save_selection(add, SelectionSnapshot::default()).is_err());
    }

    #[test]
    fn selection_snapshot_can_be_nonempty_but_textless() {
        let snapshot_2 = SelectionSnapshot {
            text: String::new(),
            empty: false,
        };
        assert!(!snapshot_2.empty);
        assert!(snapshot_2.text.is_empty());

        assert!(SelectionSnapshot::default().empty);
    }
}
