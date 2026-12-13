use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::error::{NotaError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Signature {
    Verified,

    Unknown,

    Unsigned,
}

impl Signature {
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Verified => "Verified",
            Self::Unknown => "Unknown signer",
            Self::Unsigned => "Unsigned",
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PluginRecord {
    #[serde(default)]
    pub enabled: bool,

    #[serde(default, skip_serializing_if = "is_false")]
    pub removed: bool,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signature: Option<Signature>,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_id: Option<String>,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub public_key: Option<String>,

    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub setting_backups: BTreeMap<String, bool>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

pub struct InstallSource {
    pub boundary: Signature,
    pub key_id: Option<String>,
    pub public_key: Option<String>,
}

impl InstallSource {
    pub fn unsigned() -> Self {
        Self {
            boundary: Signature::Unsigned,
            key_id: None,
            public_key: None,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct PluginArchive {
    #[serde(default)]
    plugins: BTreeMap<String, PluginRecord>,
}

pub struct Installed {
    map: BTreeMap<String, PluginRecord>,

    unrecorded: bool,
}

impl Installed {
    pub fn default_enabled_when_unrecorded() -> bool {
        cfg!(debug_assertions)
    }

    pub fn from_text(text: &str, unrecorded: bool) -> Self {
        let PluginArchive { plugins } = toml::from_str(text).unwrap_or_default();
        Self {
            map: plugins,
            unrecorded,
        }
    }

    pub fn from_text_with_default(text: &str) -> Self {
        Self::from_text(text, Self::default_enabled_when_unrecorded())
    }

    pub fn load() -> Self {
        let text = crate::paths::plugin_state_file()
            .ok()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .unwrap_or_default();
        Self::from_text_with_default(&text)
    }

    pub fn to_text(&self) -> Result<String> {
        let archive = PluginArchive {
            plugins: self.map.clone(),
        };
        toml::to_string_pretty(&archive).map_err(|e| {
            NotaError::other(format!(
                "Could not serialize extension state as TOML (internal error): {e}"
            ))
        })
    }

    pub fn save(&self) -> Result<()> {
        let path = crate::paths::plugin_state_file()?;
        if let Some(parent_directory) = path.parent() {
            crate::paths::ensure_dir(parent_directory)?;
        }
        std::fs::write(&path, self.to_text()?).map_err(|source| NotaError::Write { path, source })
    }

    pub fn is_enabled(&self, id: &str) -> bool {
        self.map
            .get(id)
            .map(|r| r.enabled)
            .unwrap_or(self.unrecorded)
    }

    pub fn has_record(&self, id: &str) -> bool {
        self.map.contains_key(id)
    }

    pub fn record(&self, id: &str) -> Option<&PluginRecord> {
        self.map.get(id)
    }

    fn active_record_mut(&mut self, id: &str) -> &mut PluginRecord {
        let default_enabled = self.unrecorded;
        self.map.entry(id.to_owned()).or_insert(PluginRecord {
            enabled: default_enabled,
            ..Default::default()
        })
    }

    pub fn set_enabled(&mut self, id: &str, on: bool) -> Result<()> {
        let record = self.active_record_mut(id);
        record.enabled = on;
        record.removed = false;
        self.save()
    }

    pub fn is_removed(&self, id: &str) -> bool {
        self.map.get(id).is_some_and(|record| record.removed)
    }

    pub fn mark_removed(&mut self, id: &str) -> Result<()> {
        let record = self.active_record_mut(id);
        record.enabled = false;
        record.removed = true;
        self.save()
    }

    pub fn record_install_source(&mut self, id: &str, incoming_path: InstallSource) -> Result<()> {
        let r = self.active_record_mut(id);
        r.signature = Some(incoming_path.boundary);
        r.key_id = incoming_path.key_id;
        r.public_key = incoming_path.public_key;
        self.save()
    }

    pub fn needs_setting_backup(&self, id: &str, setting: &str) -> bool {
        !self
            .map
            .get(id)
            .is_some_and(|record| record.setting_backups.contains_key(setting))
    }

    pub fn remember_setting_backup(&mut self, id: &str, setting: &str, value: bool) -> Result<()> {
        let enabled = self.is_enabled(id);
        self.map
            .entry(id.to_owned())
            .or_insert(PluginRecord {
                enabled,
                ..Default::default()
            })
            .setting_backups
            .insert(setting.to_owned(), value);
        self.save()
    }

    pub fn setting_backup(&self, id: &str, setting: &str) -> Option<bool> {
        self.map
            .get(id)
            .and_then(|record| record.setting_backups.get(setting).copied())
    }

    pub fn clear_setting_backup(&mut self, id: &str, setting: &str) -> Result<()> {
        if let Some(record) = self.map.get_mut(id) {
            record.setting_backups.remove(setting);
        }
        self.save()
    }

    pub fn backup_owner(&self, setting: &str) -> Option<&str> {
        self.map.iter().find_map(|(id, record)| {
            record
                .setting_backups
                .contains_key(setting)
                .then_some(id.as_str())
        })
    }

    pub fn setting_backups(&self) -> Vec<(String, String, bool)> {
        self.map
            .iter()
            .flat_map(|(id, record)| {
                record
                    .setting_backups
                    .iter()
                    .map(move |(setting, value)| (id.clone(), setting.clone(), *value))
            })
            .collect()
    }

    pub fn forget_plugin(&mut self, id: &str) -> Result<()> {
        self.map.remove(id);
        self.save()
    }
}

pub fn fingerprint(public_key: &[u8; 32]) -> String {
    use sha2::{Digest, Sha256};
    let d = Sha256::digest(public_key);
    d.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unrecorded_plugin_uses_default_enabled_state() {
        let s = Installed::from_text("", false);
        assert!(!s.is_enabled("nota.git"));
        assert!(!s.has_record("nota.git"));
    }

    #[test]
    fn unrecorded_plugins_use_default_enabled_state() {
        let s = Installed::from_text("", true);
        assert!(s.is_enabled("nota.git"));
    }

    #[test]
    fn records_per_plugin_enabled_state() {
        let s = Installed::from_text(
            r#"
[plugins."nota.git"]
enabled = false
"#,
            true,
        );
        assert!(!s.is_enabled("nota.git"));
        assert!(s.is_enabled("nota.ai"), "别的拓展照旧走默认值");
    }

    #[test]
    fn fingerprint_has_stable_hex_shape() {
        let a = [1u8; 32];
        let b = [2u8; 32];
        assert_eq!(fingerprint(&a), fingerprint(&a));
        assert_ne!(fingerprint(&a), fingerprint(&b));
        assert_eq!(fingerprint(&a).len(), 16, "指纹是 8 字节的十六进制");
        assert!(fingerprint(&a).chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn state_round_trips() {
        let mut s = Installed::from_text("", true);
        s.set_enabled("nota.git", false).unwrap();
        s.record_install_source(
            "nota.git",
            InstallSource {
                boundary: Signature::Verified,
                key_id: Some("abc123".into()),
                public_key: Some("AAAA".into()),
            },
        )
        .unwrap();
        let text = s.to_text().unwrap();
        assert!(text.contains("[plugins.\"nota.git\"]"), "实际：{text}");
        assert!(text.contains("enabled = false"), "实际：{text}");
        assert!(text.contains("signature = \"verified\""), "实际：{text}");

        let return_2 = Installed::from_text(&text, true);
        assert!(!return_2.is_enabled("nota.git"), "写盘再读回来开关不能变");
        assert_eq!(
            return_2.record("nota.git").and_then(|r| r.signature),
            Some(Signature::Verified)
        );
        assert_eq!(
            return_2
                .record("nota.git")
                .and_then(|r| r.key_id.as_deref()),
            Some("abc123")
        );

        assert_eq!(
            return_2
                .record("nota.git")
                .and_then(|r| r.public_key.as_deref()),
            Some("AAAA")
        );
    }

    #[test]
    fn unsigned_install_source_has_no_key_fields() {
        let mut s = Installed::from_text("", true);
        s.record_install_source("a.b", InstallSource::unsigned())
            .unwrap();
        let r = s.record("a.b").unwrap();
        assert_eq!(r.signature, Some(Signature::Unsigned));
        assert!(r.key_id.is_none());
        assert!(r.public_key.is_none());
        let text = s.to_text().unwrap();
        assert!(!text.contains("key_id"), "实际：{text}");
    }

    #[test]
    fn forgetting_plugin_restores_default_enabled_state() {
        let mut s = Installed::from_text("", true);
        s.set_enabled("nota.git", false).unwrap();
        s.forget_plugin("nota.git").unwrap();
        assert!(!s.has_record("nota.git"));
        assert!(s.is_enabled("nota.git"), "回到默认值（调试档=开着）");
    }

    #[test]
    fn malformed_state_falls_back_to_defaults() {
        let s = Installed::from_text("这不是 TOML {{{", true);
        assert!(s.is_enabled("任何东西"));
    }
}
