use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolbarMode {
    Always,

    Hover,

    #[default]
    Never,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CtrlWheelTarget {
    #[default]
    FontSize,

    Zoom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusMetric {
    #[default]
    Words,

    Characters,

    Lines,

    Minutes,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FocusDim {
    #[default]
    Standard,

    Strong,

    Stronger,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChromeMode {
    #[default]
    Standard,

    Simplified,

    Minimal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MenuBarRenderer {
    #[default]
    Nota,

    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SettingsWindowStyle {
    Full,

    #[default]
    Embedded,

    External,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Appearance {
    pub custom_font_size: bool,

    pub zoom: u32,

    pub ctrl_wheel_zoom: bool,

    pub ctrl_wheel_target: CtrlWheelTarget,

    pub show_status_bar: bool,

    pub status_metric: StatusMetric,

    pub show_menu_bar: bool,

    pub menu_renderer: MenuBarRenderer,

    pub chrome_mode: ChromeMode,

    pub reading_speed: u32,

    pub toolbar: ToolbarMode,

    pub dark_theme_separate: bool,

    pub dark_document_theme: String,

    pub accent: String,

    pub sidebar_width: u32,

    pub dock_width: u32,

    pub focus_mode_dim: FocusDim,

    #[serde(rename = "smooth_caret", default, skip_serializing)]
    pub(crate) legacy_smooth_caret: bool,

    pub show_filename_in_titlebar: bool,

    pub focus_after_window_transfer: bool,

    pub settings_window_style: SettingsWindowStyle,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            custom_font_size: false,
            zoom: 100,
            ctrl_wheel_zoom: false,
            ctrl_wheel_target: CtrlWheelTarget::FontSize,
            show_status_bar: true,

            status_metric: StatusMetric::Words,

            show_menu_bar: true,
            menu_renderer: MenuBarRenderer::Nota,

            chrome_mode: ChromeMode::Standard,
            reading_speed: 382,

            toolbar: ToolbarMode::Never,
            dark_theme_separate: false,
            dark_document_theme: String::new(),

            accent: String::new(),

            sidebar_width: 240,

            dock_width: 260,

            focus_mode_dim: FocusDim::Standard,

            legacy_smooth_caret: false,

            show_filename_in_titlebar: true,
            focus_after_window_transfer: true,
            settings_window_style: SettingsWindowStyle::Embedded,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_zoom_is_100() {
        assert_eq!(Appearance::default().zoom, 100);
    }

    #[test]
    fn default_menu_renderer_is_nota_on_every_platform() {
        assert_eq!(
            Appearance::default().menu_renderer,
            MenuBarRenderer::Nota,
            "Nota uses its shared menu on every platform"
        );
        let old: Appearance = toml::from_str("").expect("旧设置文件没有这一格也要能读");
        assert_eq!(
            old.menu_renderer,
            MenuBarRenderer::Nota,
            "old settings must backfill the shared Nota menu"
        );
        for (renderer, word) in [
            (MenuBarRenderer::Nota, "nota"),
            (MenuBarRenderer::System, "system"),
        ] {
            let text = toml::to_string_pretty(&Appearance {
                menu_renderer: renderer,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            assert!(text.contains(&format!("menu_renderer = \"{word}\"")));
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.menu_renderer, renderer);
        }
    }

    #[test]
    fn chrome_mode_defaults_to_standard_and_roundtrips() {
        assert_eq!(Appearance::default().chrome_mode, ChromeMode::Standard);
        let old: Appearance = toml::from_str("zoom = 120\n").expect("old settings must load");
        assert_eq!(old.chrome_mode, ChromeMode::Standard);
        assert_eq!(old.zoom, 120);

        for (mode, word) in [
            (ChromeMode::Standard, "standard"),
            (ChromeMode::Simplified, "simplified"),
            (ChromeMode::Minimal, "minimal"),
        ] {
            let text = toml::to_string_pretty(&Appearance {
                chrome_mode: mode,
                ..Appearance::default()
            })
            .expect("appearance settings should serialize");
            assert!(text.contains(&format!("chrome_mode = \"{word}\"")));
            let back: Appearance = toml::from_str(&text).expect("settings should load");
            assert_eq!(back.chrome_mode, mode);
        }
    }

    #[test]
    fn removed_expanded_window_menu_fallback_is_ignored_on_load() {
        let text = "force_nota_menu_when_expanded = true\n";
        let loaded: Appearance = toml::from_str(text).expect("old settings must still load");
        assert_eq!(loaded.menu_renderer, Appearance::default().menu_renderer);
        let saved = toml::to_string_pretty(&loaded).expect("appearance settings should serialize");
        assert!(
            !saved.contains("force_nota_menu_when_expanded"),
            "the removed fallback must not be written back"
        );
    }

    #[test]
    fn settings_window_style_defaults_to_embedded_and_roundtrips() {
        assert_eq!(
            Appearance::default().settings_window_style,
            SettingsWindowStyle::Embedded
        );
        let old: Appearance = toml::from_str("").expect("old settings must still load");
        assert_eq!(old.settings_window_style, SettingsWindowStyle::Embedded);
        for (style, word) in [
            (SettingsWindowStyle::Full, "full"),
            (SettingsWindowStyle::Embedded, "embedded"),
            (SettingsWindowStyle::External, "external"),
        ] {
            let text = toml::to_string_pretty(&Appearance {
                settings_window_style: style,
                ..Appearance::default()
            })
            .expect("settings should serialize");
            assert!(text.contains(&format!("settings_window_style = \"{word}\"")));
            let back: Appearance = toml::from_str(&text).expect("settings should load");
            assert_eq!(back.settings_window_style, style);
        }
    }

    #[test]
    fn legacy_smooth_caret_is_migrated() {
        let legacy: Appearance =
            toml::from_str("smooth_caret = true").expect("legacy settings must still load");
        assert!(legacy.legacy_smooth_caret);
        let text = toml::to_string_pretty(&legacy).expect("appearance settings should serialize");
        assert!(!text.contains("smooth_caret"));
    }

    #[test]
    fn custom_font_size_is_off_by_default() {
        let a = Appearance::default();
        assert!(!a.custom_font_size, "默认该是「自动」，不是「自定义」");

        let s = crate::settings::Settings::default();
        assert_eq!(s.ui_font_size, 15);
    }

    #[test]
    fn ctrl_wheel_target_defaults_to_font_size() {
        assert_eq!(
            Appearance::default().ctrl_wheel_target,
            CtrlWheelTarget::FontSize
        );
    }

    #[test]
    fn serializes_ctrl_wheel_target() {
        for (target, word) in [
            (CtrlWheelTarget::FontSize, "font_size"),
            (CtrlWheelTarget::Zoom, "zoom"),
        ] {
            let text = toml::to_string_pretty(&Appearance {
                ctrl_wheel_target: target,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            assert!(
                text.contains(&format!("ctrl_wheel_target = \"{word}\"")),
                "`{target:?}` 该落成 `{word}`，实际是：\n{text}"
            );
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.ctrl_wheel_target, target);
        }
    }

    #[test]
    fn old_ctrl_wheel_settings_remain_readable() {
        let old_table = "ctrl_wheel_zoom = true\nzoom = 150\n";
        let a: Appearance = toml::from_str(old_table).expect("老表必须仍然能解析");
        assert_eq!(a.ctrl_wheel_target, CtrlWheelTarget::FontSize);
        assert!(a.ctrl_wheel_zoom, "老文件里那个开关必须照旧认");
        assert_eq!(a.zoom, 150, "`zoom` 本身不受影响，只是滚轮不再去拨它");
    }

    #[test]
    fn toolbar_defaults_to_hidden() {
        assert_eq!(Appearance::default().toolbar, ToolbarMode::Never);
    }

    #[test]
    fn serializes_toolbar_mode() {
        for (mode, word) in [
            (ToolbarMode::Always, "always"),
            (ToolbarMode::Hover, "hover"),
            (ToolbarMode::Never, "never"),
        ] {
            let text = toml::to_string_pretty(&Appearance {
                toolbar: mode,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            assert!(
                text.contains(&format!("toolbar = \"{word}\"")),
                "`{mode:?}` 该落成 `{word}`，实际是：\n{text}"
            );

            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.toolbar, mode);
        }
    }

    #[test]
    fn old_show_toolbar_setting_is_ignored_without_breaking_zoom() {
        let old_table = "show_toolbar = true\n";
        let a: Appearance = toml::from_str(old_table).expect("老表必须仍然能解析");
        assert_eq!(a.toolbar, ToolbarMode::Never);

        assert_eq!(a.zoom, 100);
    }

    #[test]
    fn old_status_bar_settings_remain_readable() {
        let old_table = "zoom = 120\nshow_status_bar = true\n";
        let a: Appearance = toml::from_str(old_table).expect("老表必须仍然能解析");
        assert_eq!(a.status_metric, StatusMetric::Words);
        assert_eq!(a.zoom, 120, "同一张表里别的项不能受影响");

        for (text_value, expected_2) in [
            ("words", StatusMetric::Words),
            ("characters", StatusMetric::Characters),
            ("lines", StatusMetric::Lines),
            ("minutes", StatusMetric::Minutes),
        ] {
            let table_2 = format!("status_metric = {text_value:?}\n");
            let b: Appearance =
                toml::from_str(&table_2).unwrap_or_else(|e| panic!("`{text_value}` 该能读：{e}"));
            assert_eq!(b.status_metric, expected_2, "`{text_value}` 认错了项");
        }
    }

    #[test]
    fn serializes_status_metric() {
        for value_2 in [
            StatusMetric::Words,
            StatusMetric::Characters,
            StatusMetric::Lines,
            StatusMetric::Minutes,
        ] {
            let text = toml::to_string_pretty(&Appearance {
                status_metric: value_2,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.status_metric, value_2);
        }
    }

    #[test]
    fn theme_color_default_root_follow_style() {
        assert_eq!(Appearance::default().accent, "");
    }

    #[test]
    fn theme_color_is_preserved_without_validation() {
        for value_2 in ["#3584e4", "#3584E4", "3584e4", ""] {
            let text = toml::to_string_pretty(&Appearance {
                accent: value_2.to_string(),
                ..Appearance::default()
            })
            .expect("序列化该成功");
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.accent, value_2, "`{value_2}` 该原样回来");
        }
    }

    #[test]
    fn invalid_accent_is_preserved_for_frontend_validation() {
        for broken in ["red", "#12345", "rgb(1,2,3)", "🟥", "   "] {
            let table_2 = format!("accent = {broken:?}\n");
            let a: Appearance = toml::from_str(&table_2)
                .unwrap_or_else(|e| panic!("`{broken}` 必须仍然能解析，实际报错：{e}"));
            assert_eq!(a.accent, broken, "后端该原样留着，交给前端判");

            assert_eq!(a.zoom, 100);
            assert_eq!(a.toolbar, ToolbarMode::Never);
        }
    }

    #[test]
    fn missing_accent_follows_theme() {
        let old_table = "zoom = 120\ntoolbar = \"always\"\n";
        let a: Appearance = toml::from_str(old_table).expect("老表必须仍然能解析");
        assert_eq!(a.accent, "", "缺键该补成「跟随风格」");
        assert_eq!(a.zoom, 120, "同一张表里别的项不能受影响");
        assert_eq!(a.toolbar, ToolbarMode::Always);
    }

    #[test]
    fn menu_and_status_bars_are_visible_by_default() {
        let a = Appearance::default();
        assert!(a.show_menu_bar, "菜单栏默认该显示");
        assert!(a.show_status_bar, "状态栏默认也是显示");
        assert_eq!(a.toolbar, ToolbarMode::Never, "工具栏默认仍然是不显示");
    }

    #[test]
    fn serializes_menu_bar_visibility() {
        for value_2 in [true, false] {
            let text = toml::to_string_pretty(&Appearance {
                show_menu_bar: value_2,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            assert!(
                text.contains(&format!("show_menu_bar = {value_2}")),
                "该落成 `show_menu_bar = {value_2}`，实际是：\n{text}"
            );
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.show_menu_bar, value_2);
        }
    }

    #[test]
    fn missing_menu_bar_setting_defaults_to_visible() {
        let old_table = "zoom = 120\n";
        let a: Appearance = toml::from_str(old_table).expect("老表必须仍然能解析");
        assert!(a.show_menu_bar, "缺键该补成「显示」，不能是「隐藏」");
        assert_eq!(a.zoom, 120, "同一张表里别的项不能受影响");
    }

    #[test]
    fn focus_dim_defaults_to_standard() {
        assert_eq!(Appearance::default().focus_mode_dim, FocusDim::Standard);
    }

    #[test]
    fn serializes_focus_dim() {
        for (when, word) in [
            (FocusDim::Standard, "standard"),
            (FocusDim::Strong, "strong"),
            (FocusDim::Stronger, "stronger"),
        ] {
            let text = toml::to_string_pretty(&Appearance {
                focus_mode_dim: when,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            assert!(
                text.contains(&format!("focus_mode_dim = \"{word}\"")),
                "`{when:?}` 该落成 `{word}`，实际是：\n{text}"
            );
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.focus_mode_dim, when);
        }
    }

    #[test]
    fn missing_focus_dim_defaults_to_standard() {
        let old_table = "zoom = 120\nfocus_mode_dim = \"strong\"\n";
        let a: Appearance = toml::from_str("zoom = 120\n").expect("老表必须仍然能解析");
        assert_eq!(a.focus_mode_dim, FocusDim::Standard, "缺键补标准那一档");
        assert_eq!(a.zoom, 120, "同一张表里别的项不能受影响");

        let b: Appearance = toml::from_str(old_table).expect("读得回来");
        assert_eq!(b.focus_mode_dim, FocusDim::Strong);
    }

    #[test]
    fn filename_in_titlebar_defaults_to_on_and_serializes() {
        assert!(Appearance::default().show_filename_in_titlebar);
        for (value_2, word) in [(true, "true"), (false, "false")] {
            let text = toml::to_string_pretty(&Appearance {
                show_filename_in_titlebar: value_2,
                ..Appearance::default()
            })
            .expect("序列化该成功");
            assert!(
                text.contains(&format!("show_filename_in_titlebar = {word}")),
                "该落成 `show_filename_in_titlebar = {word}`，实际是：\n{text}"
            );
            let back: Appearance = toml::from_str(&text).expect("读得回来");
            assert_eq!(back.show_filename_in_titlebar, value_2);
        }
    }

    #[test]
    fn focus_after_window_transfer_defaults_on_and_old_settings_still_load() {
        assert!(Appearance::default().focus_after_window_transfer);
        let old: Appearance = toml::from_str("").expect("old settings must still load");
        assert!(old.focus_after_window_transfer);
        let text = toml::to_string_pretty(&Appearance {
            focus_after_window_transfer: false,
            ..Appearance::default()
        })
        .expect("appearance settings should serialize");
        let back: Appearance = toml::from_str(&text).expect("appearance settings should load");
        assert!(!back.focus_after_window_transfer);
    }
}
