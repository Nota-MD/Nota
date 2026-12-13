use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Keys {
    pub overrides: BTreeMap<String, String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::settings::Settings;

    #[test]
    fn shortcut_overrides_are_empty_by_default() {
        assert!(Keys::default().overrides.is_empty());
    }

    #[test]
    fn default_serialization_keeps_the_keys_section() {
        let text = toml::to_string_pretty(&Settings::default()).unwrap();
        assert!(
            text.contains("[keys"),
            "设置文件里该有 keys 这一节：\n{text}"
        );
    }

    #[test]
    fn changed_bindings_round_trip() {
        let mut s = Settings::default();
        s.keys
            .overrides
            .insert("file.saveAs".into(), "Ctrl+Alt+S".into());
        let text = toml::to_string_pretty(&s).unwrap();
        let back: Settings = toml::from_str(&text).unwrap();
        assert_eq!(
            back.keys.overrides.get("file.saveAs").map(String::as_str),
            Some("Ctrl+Alt+S")
        );
    }

    #[test]
    fn empty_override_differs_from_a_missing_override() {
        let mut s = Settings::default();
        s.keys
            .overrides
            .insert("view.forceFocus".into(), String::new());
        let text = toml::to_string_pretty(&s).unwrap();
        let back: Settings = toml::from_str(&text).unwrap();

        assert_eq!(
            back.keys
                .overrides
                .get("view.forceFocus")
                .map(String::as_str),
            Some(""),
            "空串要能原样存回来（它表示「这条不要快捷键」）"
        );
        assert_eq!(
            back.keys.overrides.get("file.save"),
            None,
            "没动过的命令**不能**出现在表里（出现就等于把默认值钉死了）"
        );
    }

    #[test]
    fn old_settings_without_the_section_remain_readable() {
        let old = "language = \"zh-CN\"\n";
        let s: Settings = toml::from_str(old).unwrap();
        assert!(s.keys.overrides.is_empty());
    }
}
