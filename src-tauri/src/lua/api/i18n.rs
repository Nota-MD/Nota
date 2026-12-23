use std::collections::HashMap;
use std::path::PathBuf;

use mlua::{Lua, Table, Value};

use super::mlua_to_nota;
use crate::error::NotaError;
use crate::lang;
use crate::plugin::manifest::Manifest;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LanguagePack {
    pub declaration_2: bool,

    pub language: Option<String>,

    pub ok: bool,

    pub table_2: HashMap<String, String>,
}

impl Default for LanguagePack {
    fn default() -> Self {
        Self {
            declaration_2: false,
            language: None,
            ok: true,
            table_2: HashMap::new(),
        }
    }
}

impl LanguagePack {
    pub fn name_2(&self) -> Option<&str> {
        self.table_2.get("name").map(String::as_str)
    }

    pub fn description_data(&self) -> Option<&str> {
        self.table_2.get("description").map(String::as_str)
    }

    pub fn get_2(&self, key: &str) -> Option<&str> {
        self.table_2.get(key).map(String::as_str)
    }

    fn file_3(dir: &std::path::Path, tag: &str) -> PathBuf {
        dir.join("lang")
            .join(format!("{}.toml", lang::normalize_language_tag(tag)))
    }
}

pub fn install_2(manifest: &Manifest, application_language: &str) -> LanguagePack {
    let id = &manifest.meta.id;
    let langs = &manifest.meta.langs;

    if langs.is_empty() {
        return LanguagePack::default();
    }

    let (tag, ok) = match lang::match_language(application_language, langs) {
        Some(t) => (t, true),
        None => (lang::PLUGIN_FALLBACK.to_owned(), false),
    };

    let normalized = lang::normalize_language_tag(&tag);
    let english_source_is_default =
        normalized == lang::PLUGIN_FALLBACK && !LanguagePack::file_3(&manifest.dir, &tag).is_file();
    let table_2 = if english_source_is_default {
        HashMap::new()
    } else {
        read_2(&manifest.dir, &tag).unwrap_or_else(|reason_2| {
            crate::debug_log!(
                "[nota:{id}] missing lang/{normalized}.toml ({reason_2}); falling back to source strings"
            );
            HashMap::new()
        })
    };

    LanguagePack {
        declaration_2: true,
        language: Some(lang::normalize_language_tag(&tag)),
        ok,
        table_2,
    }
}

fn read_2(
    dir: &std::path::Path,
    tag: &str,
) -> std::result::Result<HashMap<String, String>, String> {
    let path = LanguagePack::file_3(dir, tag);
    let text_2 = std::fs::read_to_string(&path)
        .map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    lang::read_language_file(&text_2)
}

pub fn build(
    lua: &Lua,
    package: &LanguagePack,
    application_language: &str,
) -> Result<Table, NotaError> {
    let t = lua.create_table().map_err(mlua_to_nota)?;
    t.set("app_lang", application_language.to_owned())
        .map_err(mlua_to_nota)?;

    match &package.language {
        Some(l) => t.set("lang", l.clone()).map_err(mlua_to_nota)?,
        None => t.set("lang", Value::Nil).map_err(mlua_to_nota)?,
    }
    t.set("ok", package.ok).map_err(mlua_to_nota)?;

    let table_2 = package.table_2.clone();
    let text = lua
        .create_function(move |_, key: String| Ok(table_2.get(&key).cloned()))
        .map_err(mlua_to_nota)?;
    t.set("text", text).map_err(mlua_to_nota)?;

    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn manifest_2(dir: PathBuf, langs: &[&str]) -> Manifest {
        use crate::plugin::manifest::{PluginMeta, NOTA_PLUGIN_API_VERSION};
        Manifest {
            meta: PluginMeta {
                id: "nota.test".to_owned(),
                name: "Test".to_owned(),
                version: "0.1.0".to_owned(),
                api: NOTA_PLUGIN_API_VERSION,
                entry: "main.lua".to_owned(),
                description: String::new(),
                authors: Vec::new(),
                license: "BSD-2-Clause".to_owned(),
                capabilities: Vec::new(),
                allow_insecure_http: false,
                langs: langs.iter().map(|s| (*s).to_owned()).collect(),
            },
            dir,
            capabilities: Vec::new(),
            allow_insecure_http: false,
            devserver: None,
            update: None,

            settings: Vec::new(),
        }
    }

    fn check(dir: &std::path::Path, tag: &str, content_2: &str) {
        std::fs::create_dir_all(dir.join("lang")).unwrap();
        std::fs::write(dir.join("lang").join(format!("{tag}.toml")), content_2).unwrap();
    }

    fn temp_directory(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("nota-i18n-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn undeclared_language_support_is_optional() {
        let dir = temp_directory("没声明");
        let package = install_2(&manifest_2(dir.clone(), &[]), "zh-CN");
        assert!(!package.declaration_2);
        assert_eq!(package.language, None);
        assert!(
            package.ok,
            "没声明 `langs` 的拓展不该被判成「不支持你的语言」"
        );
        assert!(package.table_2.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn selects_declared_language_pack() {
        let dir = temp_directory("命中");
        check(
            &dir,
            "zh-CN",
            "name = \"中文名\"\ndescription = \"中文简介\"\nhint = \"你好\"\n",
        );
        check(&dir, "en", "name = \"English name\"\nhint = \"hi\"\n");

        let middle_text = install_2(&manifest_2(dir.clone(), &["zh-CN", "en"]), "zh-CN");
        assert!(middle_text.ok);
        assert_eq!(middle_text.language.as_deref(), Some("zh-CN"));
        assert_eq!(middle_text.name_2(), Some("中文名"));
        assert_eq!(middle_text.description_data(), Some("中文简介"));
        assert_eq!(middle_text.get_2("hint"), Some("你好"));

        let should_text = install_2(&manifest_2(dir.clone(), &["zh-CN", "en"]), "ja-JP");
        assert!(!should_text.ok, "日语不在 langs 里 → 说「不支持你的语言」");
        assert_eq!(should_text.language.as_deref(), Some("en"));
        assert_eq!(should_text.name_2(), Some("English name"));

        assert_eq!(
            should_text.description_data(),
            None,
            "表里没写就退回清单，别凭空造一句"
        );

        let dir2 = temp_directory("前缀");
        check(&dir2, "zh", "name = \"中文\"\n");
        check(&dir2, "en", "name = \"English\"\n");
        let cu = install_2(&manifest_2(dir2.clone(), &["zh", "en"]), "zh-CN");
        assert!(cu.ok);
        assert_eq!(cu.language.as_deref(), Some("zh"));

        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&dir2);
    }

    #[test]
    fn missing_translation_file_uses_source_fallback() {
        let dir = temp_directory("缺文件");
        let package = install_2(&manifest_2(dir.clone(), &["zh-CN", "en"]), "zh-CN");
        assert!(package.ok, "清单里有 zh-CN，就不该说「不支持你的语言」");
        assert_eq!(package.language.as_deref(), Some("zh-CN"));
        assert!(
            package.table_2.is_empty(),
            "表空了，交给拓展的 `or 原文` 兜底"
        );
        assert_eq!(package.name_2(), None);

        let should = install_2(&manifest_2(dir.clone(), &["en"]), "zh-CN");
        assert!(!should.ok, "zh-CN 不在它的列表里 → 说这句，用 en");
        assert_eq!(should.language.as_deref(), Some("en"));
        assert!(should.table_2.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn english_source_does_not_require_an_english_language_file() {
        let dir = temp_directory("english-source");
        let package = install_2(&manifest_2(dir.clone(), &["en", "zh-CN"]), "en-US");
        assert!(package.ok);
        assert_eq!(package.language.as_deref(), Some("en"));
        assert!(package.table_2.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_keys_return_nil() {
        let dir = temp_directory("缺键");
        check(&dir, "en", "a = \"甲\"\n");
        let package = install_2(&manifest_2(dir.clone(), &["en"]), "en");

        let lua = Lua::new();
        let t = build(&lua, &package, "en").unwrap();
        assert_eq!(
            t.get::<Option<String>>("app_lang").unwrap().as_deref(),
            Some("en")
        );
        assert_eq!(
            t.get::<Option<String>>("lang").unwrap().as_deref(),
            Some("en")
        );
        assert!(t.get::<bool>("ok").unwrap());
        let text: mlua::Function = t.get("text").unwrap();
        assert_eq!(
            text.call::<Option<String>>("a").unwrap().as_deref(),
            Some("甲")
        );

        assert_eq!(text.call::<Option<String>>("没有这条").unwrap(), None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn language_support_is_independent_of_translation_file() {
        let dir = temp_directory("nil");
        let package = install_2(&manifest_2(dir.clone(), &[]), "zh-CN");
        let lua = Lua::new();
        let t = build(&lua, &package, "zh-CN").unwrap();
        assert_eq!(t.get::<Option<String>>("lang").unwrap(), None);
        assert_eq!(
            t.get::<Option<String>>("app_lang").unwrap().as_deref(),
            Some("zh-CN"),
            "应用在说哪种语言，拓展永远读得到"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn filename_by_normalize_reverse_write_method_find() {
        let dir = temp_directory("规范");
        check(&dir, "zh-CN", "hint = \"下划线也认\"\n");
        let package = install_2(&manifest_2(dir.clone(), &["zh_CN", "en"]), "zh-CN");
        assert!(package.ok, "清单里的下划线写法要能被归一化");
        assert_eq!(package.get_2("hint"), Some("下划线也认"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
