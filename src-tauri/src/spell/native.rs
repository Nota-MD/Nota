use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use zspell::Dictionary;

use super::store;

static DICTIONARY_CACHE: OnceLock<Mutex<HashMap<String, Option<Arc<Dictionary>>>>> =
    OnceLock::new();

fn dictionary_cache() -> &'static Mutex<HashMap<String, Option<Arc<Dictionary>>>> {
    DICTIONARY_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn reset_cache() {
    if let Ok(mut cache) = dictionary_cache().lock() {
        cache.clear();
    }
}

pub struct NativeRustBackend {
    pub dictionaries_directory: Option<PathBuf>,
}

impl NativeRustBackend {
    pub fn create() -> Self {
        Self {
            dictionaries_directory: store::dictionaries_directory().ok(),
        }
    }

    pub fn has_dictionary(&self, language: &str) -> bool {
        self.dictionary(language).is_some()
    }

    fn dictionary(&self, language: &str) -> Option<Arc<Dictionary>> {
        let (aff, dic) =
            store::find_dictionary_pair(language, self.dictionaries_directory.as_deref())?;
        let cache_key = format!(
            "{}|{}",
            dic.display(),
            aff.as_ref()
                .map(|p| p.display().to_string())
                .unwrap_or_default()
        );
        if let Ok(cache) = dictionary_cache().lock() {
            if let Some(cached) = cache.get(&cache_key) {
                return cached.clone();
            }
        }
        let loaded = check_word_point(aff.as_deref(), &dic).map(Arc::new);
        if let Ok(mut cache) = dictionary_cache().lock() {
            cache.insert(cache_key, loaded.clone());
        }
        loaded
    }

    pub fn check_words(&self, language: &str, word_list: &[String]) -> Option<Vec<usize>> {
        let dictionary = self.dictionary(language)?;

        let mut out = Vec::new();
        for (i, word) in word_list.iter().enumerate() {
            if !dictionary.check_word(word) {
                out.push(i);
            }
        }
        Some(out)
    }

    pub fn check_one(&self, language: &str, word: &str) -> Vec<String> {
        let Some(dictionary) = self.dictionary(language) else {
            return Vec::new();
        };
        let entry = dictionary.entry(word);
        entry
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
        let root = std::env::temp_dir().join(format!("nota-native-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("zz_ZZ.aff"), store::minimal_affix()).unwrap();
        std::fs::write(root.join("zz_ZZ.dic"), "2\nhello\nworld\n").unwrap();

        let backend = NativeRustBackend {
            dictionaries_directory: Some(root.clone()),
        };
        assert!(backend.has_dictionary("zz_ZZ"));
        assert!(
            !backend.has_dictionary("yy_YY"),
            "a missing dictionary must not be reported as available",
        );

        let word_list: Vec<String> = ["hello", "helllo", "world"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(backend.check_words("zz_ZZ", &word_list), Some(vec![1]));

        assert_eq!(
            backend.check_words("zz_ZZ", &["Hello".to_string()]),
            Some(vec![])
        );

        assert_eq!(backend.check_words("yy_YY", &word_list), None);

        reset_cache();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn caches_native_dictionary() {
        let _guard = TEST_CACHE_LOCK.lock().unwrap();
        let root = std::env::temp_dir().join(format!("nota-native-cache-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("cc_CC.aff"), store::minimal_affix()).unwrap();
        std::fs::write(root.join("cc_CC.dic"), "1\nhello\n").unwrap();
        let backend = NativeRustBackend {
            dictionaries_directory: Some(root.clone()),
        };
        reset_cache();
        let first = backend.dictionary("cc_CC").unwrap();
        let second = backend.dictionary("cc_CC").unwrap();
        assert!(
            Arc::ptr_eq(&first, &second),
            "the cached dictionary is reused"
        );

        reset_cache();
        let third = backend.dictionary("cc_CC").unwrap();
        assert!(!Arc::ptr_eq(&first, &third));
        reset_cache();
        let _ = std::fs::remove_dir_all(&root);
    }
}
