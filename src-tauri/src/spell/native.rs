use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use zspell::Dictionary;

use super::store;

static WORD_POINT_REPLACE_STORE: OnceLock<Mutex<HashMap<String, Option<Arc<Dictionary>>>>> =
    OnceLock::new();

fn replace_store_table() -> &'static Mutex<HashMap<String, Option<Arc<Dictionary>>>> {
    WORD_POINT_REPLACE_STORE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn reset_cache() {
    if let Ok(mut table_2) = replace_store_table().lock() {
        table_2.clear();
    }
}

pub struct NativeRustBackend {
    pub dictionaries_directory: Option<PathBuf>,
}

impl NativeRustBackend {
    pub fn create_2() -> Self {
        Self {
            dictionaries_directory: store::dictionaries_directory().ok(),
        }
    }

    pub fn has_word_point(&self, language_2: &str) -> bool {
        self.word_point(language_2).is_some()
    }

    fn word_point(&self, language_2: &str) -> Option<Arc<Dictionary>> {
        let (aff, dic) =
            store::find_dictionary_pair(language_2, self.dictionaries_directory.as_deref())?;
        let value_2 = format!(
            "{}|{}",
            dic.display(),
            aff.as_ref()
                .map(|p| p.display().to_string())
                .unwrap_or_default()
        );
        if let Ok(table_2) = replace_store_table().lock() {
            if let Some(has_2) = table_2.get(&value_2) {
                return has_2.clone();
            }
        }
        let check_ok = check_word_point(aff.as_deref(), &dic).map(Arc::new);
        if let Ok(mut table_2) = replace_store_table().lock() {
            table_2.insert(value_2, check_ok.clone());
        }
        check_ok
    }

    pub fn check_2(&self, language_2: &str, word_list: &[String]) -> Option<Vec<usize>> {
        let word_point = self.word_point(language_2)?;

        let mut out = Vec::new();
        for (i, word) in word_list.iter().enumerate() {
            if !word_point.check_word(word) {
                out.push(i);
            }
        }
        Some(out)
    }

    pub fn check_one(&self, language_2: &str, word: &str) -> Vec<String> {
        let Some(word_point) = self.word_point(language_2) else {
            return Vec::new();
        };
        let item_target = word_point.entry(word);
        item_target
            .suggest()
            .map(|check_one_list| check_one_list.into_iter().map(str::to_string).collect())
            .unwrap_or_default()
    }
}

fn check_word_point(aff: Option<&std::path::Path>, dic: &std::path::Path) -> Option<Dictionary> {
    let word_table = std::fs::read_to_string(dic).ok()?;
    let match_only = match aff {
        Some(p) => {
            std::fs::read_to_string(p).unwrap_or_else(|_| store::minimal_affix().to_string())
        }
        None => store::minimal_affix().to_string(),
    };

    zspell::builder()
        .config_str(&match_only)
        .dict_str(&word_table)
        .build()
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    static TEST_CACHE_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn finds_words_in_native_dictionary() {
        let _guard = TEST_CACHE_LOCK.lock().unwrap();
        let root_2 = std::env::temp_dir().join(format!("nota-native-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root_2);
        std::fs::create_dir_all(&root_2).unwrap();
        std::fs::write(root_2.join("zz_ZZ.aff"), store::minimal_affix()).unwrap();
        std::fs::write(root_2.join("zz_ZZ.dic"), "2\nhello\nworld\n").unwrap();

        let after_segment = NativeRustBackend {
            dictionaries_directory: Some(root_2.clone()),
        };
        assert!(after_segment.has_word_point("zz_ZZ"));
        assert!(
            !after_segment.has_word_point("yy_YY"),
            "没这一门时不许说'有'"
        );

        let word_list: Vec<String> = ["hello", "helllo", "world"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(after_segment.check_2("zz_ZZ", &word_list), Some(vec![1]));

        assert_eq!(
            after_segment.check_2("zz_ZZ", &["Hello".to_string()]),
            Some(vec![])
        );

        assert_eq!(after_segment.check_2("yy_YY", &word_list), None);

        reset_cache();
        let _ = std::fs::remove_dir_all(&root_2);
    }

    #[test]
    fn caches_native_dictionary() {
        let _guard = TEST_CACHE_LOCK.lock().unwrap();
        let root_2 = std::env::temp_dir().join(format!("nota-native-cache-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root_2);
        std::fs::create_dir_all(&root_2).unwrap();
        std::fs::write(root_2.join("cc_CC.aff"), store::minimal_affix()).unwrap();
        std::fs::write(root_2.join("cc_CC.dic"), "1\nhello\n").unwrap();
        let after_segment = NativeRustBackend {
            dictionaries_directory: Some(root_2.clone()),
        };
        reset_cache();
        let a = after_segment.word_point("cc_CC").unwrap();
        let b = after_segment.word_point("cc_CC").unwrap();
        assert!(Arc::ptr_eq(&a, &b), "第二次该拿到缓存里那一份");

        reset_cache();
        let c = after_segment.word_point("cc_CC").unwrap();
        assert!(!Arc::ptr_eq(&a, &c));
        reset_cache();
        let _ = std::fs::remove_dir_all(&root_2);
    }
}
