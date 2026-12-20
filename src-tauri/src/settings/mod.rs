use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::error::{NotaError, Result};
use crate::paths;

pub mod appearance;
pub mod document;
pub mod download;
pub mod editor;
pub mod export;
pub mod files;
pub mod focus;
pub mod general;
pub mod image;
pub mod keys;
pub mod markdown;
pub mod updates;

pub use appearance::Appearance;
pub use document::{DocFont, Document};
pub use download::Download;
pub use editor::Editor;
pub use export::Export;
pub use files::Files;
pub use focus::Focus;
pub use general::General;
pub use image::Image;
pub use keys::Keys;
pub use markdown::Markdown;
pub use updates::Updates;

pub const DEFAULT_UI_STYLE: &str = "adwaita";

fn platform_ui_style() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        DEFAULT_UI_STYLE
    }
}

fn resolved_ui_style(configured: &'static str) -> &'static str {
    match configured {
        "auto" | "platform" => platform_ui_style(),
        _ => configured,
    }
}

pub fn locked_ui_style() -> Option<&'static str> {
    crate::distribution_profile::LOCK_UI_STYLE
        .then(|| resolved_ui_style(crate::distribution_profile::DEFAULT_UI_STYLE))
}

fn default_ui_style() -> &'static str {
    if let Some(style) = locked_ui_style() {
        return style;
    }
    if matches!(
        crate::distribution_profile::DEFAULT_UI_STYLE,
        "auto" | "platform"
    ) {
        return crate::distribution_profile::BUNDLED_UI_STYLES
            .first()
            .copied()
            .unwrap_or(DEFAULT_UI_STYLE);
    }
    crate::distribution_profile::DEFAULT_UI_STYLE
}

fn normalize_ui_style(style: &str, fallback: &str, has_user_style: bool) -> String {
    if matches!(style, "auto" | "platform") {
        return fallback.to_owned();
    }
    if crate::ui_styles::is_retired_builtin(style) && !has_user_style {
        return fallback.to_owned();
    }
    style.to_owned()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum UiMode {
    Auto,
    Light,
    Dark,
}

impl Default for UiMode {
    fn default() -> Self {
        UiMode::Auto
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub ui_style: String,
    pub ui_mode: UiMode,

    pub document_theme: String,

    pub ui_font_size: u32,

    pub content_width: u32,

    pub limit_text_width: bool,

    pub limit_page_margin: bool,

    pub page_margin_top: u32,

    pub page_margin_bottom: u32,

    pub page_margin_left: u32,

    pub page_margin_right: u32,

    pub confirm_unsaved: bool,

    pub autosave_seconds: u32,

    pub strict_markdown: bool,

    pub enable_physics: bool,

    pub files: Files,

    pub editor: Editor,

    pub image: Image,

    pub markdown: Markdown,

    pub export: Export,

    pub appearance: Appearance,

    pub general: General,

    pub download: Download,

    pub updates: Updates,

    pub focus: Focus,

    pub document: Document,

    pub keys: Keys,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            ui_style: default_ui_style().to_owned(),
            ui_mode: match crate::distribution_profile::DEFAULT_UI_MODE {
                "light" => UiMode::Light,
                "dark" => UiMode::Dark,
                _ => UiMode::Auto,
            },
            document_theme: crate::distribution_profile::DEFAULT_DOCUMENT_THEME.to_owned(),
            ui_font_size: 15,
            content_width: 760,

            limit_text_width: false,
            limit_page_margin: false,
            page_margin_top: 48,
            page_margin_bottom: 120,
            page_margin_left: 56,
            page_margin_right: 56,
            confirm_unsaved: true,
            autosave_seconds: 0,

            strict_markdown: false,

            enable_physics: false,
            files: Files::default(),
            editor: Editor::default(),
            image: Image::default(),
            markdown: Markdown::default(),
            export: Export::default(),
            appearance: Appearance::default(),
            general: General::default(),
            download: Download::default(),
            updates: Updates::default(),
            focus: Focus::default(),
            document: Document::default(),
            keys: Keys::default(),
        }
    }
}

impl Settings {
    pub fn apply_distribution_locks(&mut self) {
        if let Some(style) = locked_ui_style() {
            self.ui_style = style.to_owned();
            return;
        }
        let has_user_style = crate::ui_styles::is_retired_builtin(&self.ui_style)
            && crate::ui_styles::user_style_exists(&self.ui_style);
        self.ui_style = normalize_ui_style(&self.ui_style, default_ui_style(), has_user_style);
    }

    pub fn load() -> Result<Self> {
        let path = paths::settings_file()?;
        Self::load_from(&path)
    }

    pub fn load_from(path: &Path) -> Result<Self> {
        match std::fs::read_to_string(path) {
            Ok(text) => toml::from_str::<Self>(&text)
                .map(|mut settings| {
                    settings.apply_distribution_locks();
                    if settings.appearance.legacy_smooth_caret {
                        settings.editor.smooth_caret = true;
                    }
                    settings
                })
                .map_err(|e| {
                    let passive_part = backup_settings_file(path);
                    let position_handle = match &passive_part {
                        Some(b) => format!("(the original file was saved as {})", b.display()),
                        None => String::new(),
                    };
                    NotaError::Config(format!(
                        "Could not parse {}: {e}{position_handle}",
                        path.display()
                    ))
                }),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(NotaError::Read {
                path: path.to_path_buf(),
                source: e,
            }),
        }
    }

    pub fn save(&self) -> Result<()> {
        let path = paths::settings_file()?;
        self.save_to(&path)
    }

    pub fn save_to(&self, path: &Path) -> Result<()> {
        if let Some(parent) = path.parent() {
            paths::ensure_dir(parent)?;
        }
        let mut settings_for_save = self.clone();
        settings_for_save.apply_distribution_locks();
        let text = toml::to_string_pretty(&settings_for_save)
            .map_err(|e| NotaError::Config(format!("Could not serialize settings: {e}")))?;
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let temporary = path.with_file_name(format!(
            ".{}.nota-tmp-{}-{suffix}",
            path.file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("settings.toml"),
            std::process::id()
        ));
        let write_result = (|| -> std::io::Result<()> {
            let mut file = std::fs::File::create(&temporary)?;
            file.write_all(text.as_bytes())?;
            file.sync_all()?;
            replace_file(&temporary, path)
        })();
        if let Err(source) = write_result {
            let _ = std::fs::remove_file(&temporary);
            return Err(NotaError::Write {
                path: path.to_path_buf(),
                source,
            });
        }
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
fn replace_file(temporary: &Path, target: &Path) -> std::io::Result<()> {
    std::fs::rename(temporary, target)
}

#[cfg(target_os = "windows")]
fn replace_file(temporary: &Path, target: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt as _;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let source: Vec<u16> = temporary.as_os_str().encode_wide().chain(Some(0)).collect();
    let destination: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();
    let moved = unsafe {
        MoveFileExW(
            source.as_ptr(),
            destination.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if moved == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn backup_settings_file(path: &Path) -> Option<PathBuf> {
    let mut raw = path.as_os_str().to_owned();
    raw.push(".bak");
    let bak = PathBuf::from(raw);
    std::fs::copy(path, &bak).ok()?;
    Some(bak)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_settings_are_backed_up_and_replaced() {
        let dir = std::env::temp_dir().join("nota-settings-backup-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.toml");
        std::fs::write(&path, "ui_style = [这不是合法的 TOML").unwrap();

        let r = Settings::load_from(&path);
        assert!(r.is_err(), "解析不了要报错，不能静默回默认");

        let bak = dir.join("settings.toml.bak");
        assert!(bak.exists(), "原文件要留一份副本");
        assert_eq!(
            std::fs::read_to_string(&bak).unwrap(),
            "ui_style = [这不是合法的 TOML",
            "副本要和原文件逐字节一致"
        );
        assert!(
            r.unwrap_err().to_string().contains("saved as"),
            "the error should identify where the backup was saved"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_settings_use_defaults_without_backup() {
        let dir = std::env::temp_dir().join("nota-settings-absent-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.toml");

        let s = Settings::load_from(&path).unwrap();
        assert_eq!(s.strict_markdown, Settings::default().strict_markdown);
        assert!(
            !dir.join("settings.toml.bak").exists(),
            "什么都没读到，没什么可备份"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn saving_settings_atomically_replaces_existing_content() {
        let dir =
            std::env::temp_dir().join(format!("nota-settings-atomic-save-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.toml");
        std::fs::write(&path, "document_theme = \"old\"\n").unwrap();

        let mut next = Settings::load_from(&path).unwrap();
        next.document_theme = "ibm-document".to_owned();
        next.general.onboarding_seen = true;
        next.save_to(&path).unwrap();

        let reloaded = Settings::load_from(&path).unwrap();
        assert_eq!(reloaded.document_theme, "ibm-document");
        assert!(reloaded.general.onboarding_seen);
        assert!(std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(std::result::Result::ok)
            .all(|entry| !entry.file_name().to_string_lossy().contains(".nota-tmp-")));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn default_settings_serialize_and_reload() {
        let dir = std::env::temp_dir().join("nota-settings-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.toml");

        let mut s = Settings::default();
        s.ui_style = "custom-style".to_owned();
        s.ui_mode = UiMode::Dark;
        s.save_to(&path).unwrap();

        let back = Settings::load_from(&path).unwrap();
        assert_eq!(back.ui_style, "custom-style");

        assert!(!back.enable_physics);
        assert_eq!(back.ui_mode, UiMode::Dark);
        assert_eq!(back.content_width, 760);

        assert!(!back.limit_text_width);
        assert!(!back.limit_page_margin);
        assert_eq!(back.page_margin_top, 48);
        assert_eq!(back.page_margin_bottom, 120);
        assert_eq!(back.page_margin_left, 56);
        assert_eq!(back.page_margin_right, 56);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_parent_directory_returns_defaults() {
        let path = std::env::temp_dir().join("nota-does-not-exist-xyz/settings.toml");
        let s = Settings::load_from(&path).unwrap();
        assert_eq!(s.ui_style, Settings::default().ui_style);
    }

    #[test]
    fn configured_platform_defaults_match_the_active_desktop() {
        let expected = resolved_ui_style(crate::distribution_profile::DEFAULT_UI_STYLE);
        assert_eq!(Settings::default().ui_style, expected);
    }

    #[test]
    fn distribution_style_lock_is_reapplied_to_existing_settings() {
        let mut settings = Settings::default();
        settings.ui_style = "user-choice".to_owned();
        settings.apply_distribution_locks();
        assert_eq!(
            settings.ui_style,
            locked_ui_style().unwrap_or("user-choice")
        );
    }

    #[test]
    fn retired_builtin_styles_fall_back_unless_the_user_supplied_one() {
        let retired = crate::ui_styles::SUPPORTED_BUILTIN_IDS
            .iter()
            .find(|id| !crate::ui_styles::BUILTIN_IDS.contains(id))
            .expect("one platform style is omitted from each build");
        let fallback = default_ui_style();
        assert_eq!(normalize_ui_style(retired, fallback, false), fallback);
        assert_eq!(normalize_ui_style(retired, fallback, true), *retired);
        assert_eq!(normalize_ui_style("auto", fallback, false), fallback);
        assert_eq!(normalize_ui_style("platform", fallback, false), fallback);
    }

    #[test]
    fn parses_kebab_case_values() {
        let s = Settings {
            ui_style: "macos".to_owned(),
            ..Default::default()
        };
        let text = toml::to_string_pretty(&s).unwrap();
        assert!(text.contains(r#"ui_style = "macos""#), "实际是：\n{text}");
    }

    #[test]
    fn physics_defaults_are_stable() {
        assert!(!Settings::default().enable_physics);

        let s = Settings {
            enable_physics: true,
            ..Default::default()
        };
        let text = toml::to_string_pretty(&s).unwrap();
        assert!(text.contains("enable_physics = true"), "实际是：\n{text}");
        let back: Settings = toml::from_str(&text).unwrap();
        assert!(back.enable_physics);
    }

    #[test]
    fn parses_supported_setting_values() {
        let dir = std::env::temp_dir().join("nota-settings-panes-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.toml");

        let mut s = Settings::default();
        s.files.show_hidden = true;
        s.files.startup = files::StartupAction::LastSession;
        s.editor.default_indent = 8;
        s.editor.line_ending = editor::LineEnding::Crlf;
        s.editor.keyboard_experience = true;
        s.image.insert_action = image::InsertImageAction::CopyToAssets;
        s.markdown.highlight = false;
        s.markdown.smart_punctuation = markdown::SmartPunctuation::Render;
        s.markdown.bullet_mark = markdown::BulletMark::Star;
        s.markdown.code_indent = 2;
        s.export.open_after_export = true;
        s.appearance.zoom = 125;
        s.general.debug_mode = true;
        s.download.replacements = "github.com/ => gh-proxy.net/github.com/".to_owned();
        s.save_to(&path).unwrap();

        let back = Settings::load_from(&path).unwrap();
        assert!(back.files.show_hidden);
        assert_eq!(back.files.startup, files::StartupAction::LastSession);
        assert_eq!(back.editor.default_indent, 8);
        assert_eq!(back.editor.line_ending, editor::LineEnding::Crlf);
        assert!(back.editor.keyboard_experience, "键盘体验优化必须整份往返");
        assert_eq!(
            back.image.insert_action,
            image::InsertImageAction::CopyToAssets
        );
        assert!(!back.markdown.highlight);
        assert_eq!(
            back.markdown.smart_punctuation,
            markdown::SmartPunctuation::Render
        );
        assert_eq!(back.markdown.bullet_mark, markdown::BulletMark::Star);
        assert_eq!(back.markdown.code_indent, 2);
        assert!(back.export.open_after_export);
        assert_eq!(back.appearance.zoom, 125);
        assert!(back.general.debug_mode);
        assert_eq!(
            back.download.replacements,
            "github.com/ => gh-proxy.net/github.com/"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn settings_serialization_order_remains_stable() {
        let s = Settings::default();
        let text = toml::to_string_pretty(&s).expect("序列化该成功（字段顺序错了就会在这儿炸）");

        let base_one_length_table = text.find("\n[").expect("该有至少一张表");
        let most_after_table_two = text
            .rfind("\nenable_physics = ")
            .expect("enable_physics 该是最后一个顶层标量");
        assert!(
            most_after_table_two < base_one_length_table,
            "标量必须排在所有表之前，实际顺序是：\n{text}"
        );
    }

    #[test]
    fn old_settings_tables_receive_defaults() {
        let old_file = r#"
ui_style = "ghub"
ui_mode = "dark"
document_theme = "night"
view_mode = "split"
ui_font_size = 17
content_width = 900
confirm_unsaved = false
autosave_seconds = 60
strict_markdown = true
enable_physics = true
"#;
        let s: Settings = toml::from_str(old_file).expect("老文件必须仍然能解析");

        assert_eq!(s.ui_style, "ghub");
        assert_eq!(s.ui_mode, UiMode::Dark);
        assert_eq!(s.document_theme, "night");
        assert_eq!(s.ui_font_size, 17);
        assert_eq!(s.content_width, 900);
        assert!(
            !s.limit_text_width,
            "老文件里那个 900 是**旧默认生效时代**留下的值；新加的开关必须默认关，\
             否则宽窗口右边那条空档照旧（用户 2026-10-09 报的就是它）"
        );
        assert!(!s.limit_page_margin);
        assert_eq!(s.page_margin_top, 48);
        assert_eq!(s.page_margin_bottom, 120);
        assert_eq!(s.page_margin_left, 56);
        assert_eq!(s.page_margin_right, 56);
        assert!(!s.confirm_unsaved);
        assert_eq!(s.autosave_seconds, 60);
        assert!(s.strict_markdown, "严格模式被静默关了就是这条要挡的事");
        assert!(s.enable_physics, "physics 被静默关了就是这条要挡的事");

        assert_eq!(s.markdown, Markdown::default());
        assert_eq!(s.editor, Editor::default());
        assert_eq!(s.files, Files::default());
        assert_eq!(s.appearance, Appearance::default());
    }

    #[test]
    fn page_margin_settings_roundtrip() {
        let mut settings = Settings::default();
        settings.limit_page_margin = true;
        settings.page_margin_top = 32;
        settings.page_margin_bottom = 96;
        settings.page_margin_left = 80;
        settings.page_margin_right = 72;
        let text = toml::to_string_pretty(&settings).unwrap();
        let back: Settings = toml::from_str(&text).unwrap();
        assert!(back.limit_page_margin);
        assert_eq!(back.page_margin_top, 32);
        assert_eq!(back.page_margin_bottom, 96);
        assert_eq!(back.page_margin_left, 80);
        assert_eq!(back.page_margin_right, 72);
    }

    #[test]
    fn legacy_appearance_smooth_caret_moves_to_editor_on_load() {
        let dir = std::env::temp_dir().join("nota-smooth-caret-migration-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.toml");
        std::fs::write(&path, "[appearance]\nsmooth_caret = true\n").unwrap();

        let settings = Settings::load_from(&path).unwrap();
        assert!(settings.editor.smooth_caret);
        let saved = toml::to_string_pretty(&settings).unwrap();
        assert!(saved.contains("smooth_caret = true"));
        assert!(!saved.contains("[appearance]\nsmooth_caret"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
