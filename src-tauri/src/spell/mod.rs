use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use crate::error::{NotaError, Result};
use crate::proc::{run_capture, Ran, RunOpts};

pub mod native;
pub mod store;

const CHECK_TIMEOUT: Duration = Duration::from_secs(10);

pub const MAX_WORDS: usize = 2000;

pub trait Backend: Send + Sync {
    fn backend_name(&self) -> &'static str;

    fn is_available(&self) -> bool;

    fn check_words(&self, language: &str, word_list: &[String]) -> Option<Vec<usize>>;

    fn check_one(&self, language: &str, word: &str) -> Vec<String>;
}

static USER_DICTIONARY: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

static IGNORED_WORDS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

fn user_dictionary() -> &'static Mutex<HashSet<String>> {
    USER_DICTIONARY.get_or_init(|| Mutex::new(read_user_dictionary()))
}

fn ignored_word_table() -> &'static Mutex<HashSet<String>> {
    IGNORED_WORDS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn normalize_dictionary_name(word: &str) -> String {
    word.trim().to_lowercase()
}

fn read_user_dictionary() -> HashSet<String> {
    let Ok(path) = store::user_dictionary_file() else {
        return HashSet::new();
    };
    let Ok(text) = std::fs::read_to_string(path) else {
        return HashSet::new();
    };
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| line.to_lowercase())
        .collect()
}

pub fn add_user_dictionary_word(word: &str) -> Result<String> {
    let normalized = normalize_dictionary_name(word);
    if normalized.is_empty() {
        return Err(NotaError::other(
            "An empty word cannot be added".to_string(),
        ));
    }
    if let Ok(mut table) = user_dictionary().lock() {
        if !table.insert(normalized.clone()) {
            return Ok(normalized);
        }
    }
    if let Ok(mut table) = ignored_word_table().lock() {
        table.remove(&normalized);
    }
    let path = store::user_dictionary_file()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            NotaError::other(format!("Could not create the dictionary directory: {e}"))
        })?;
    }
    use std::io::Write as _;
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| NotaError::other(format!("Could not write the user word list: {e}")))?;
    writeln!(file, "{normalized}")
        .map_err(|e| NotaError::other(format!("Could not write the user word list: {e}")))?;
    Ok(normalized)
}

pub fn ignore_word(word: &str) -> String {
    let normalized = normalize_dictionary_name(word);
    if normalized.is_empty() {
        return normalized;
    }
    if let Ok(mut table) = ignored_word_table().lock() {
        table.insert(normalized.clone());
    }
    if let Ok(mut table) = user_dictionary().lock() {
        table.remove(&normalized);
    }
    normalized
}

pub(crate) fn words_to_check<'a>(
    word_list: &'a [String],
    user_words: &HashSet<String>,
    ignored_words: &HashSet<String>,
) -> Vec<(usize, &'a str)> {
    word_list
        .iter()
        .enumerate()
        .filter(|(_, word)| {
            let normalized = normalize_dictionary_name(word);
            !user_words.contains(&normalized) && !ignored_words.contains(&normalized)
        })
        .map(|(i, word)| (i, word.as_str()))
        .collect()
}

fn unresolved_words(word_list: &[String]) -> Vec<(usize, String)> {
    let user_words = user_dictionary()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let ignored_words = ignored_word_table()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    words_to_check(word_list, &user_words, &ignored_words)
        .into_iter()
        .map(|(i, word)| (i, word.to_string()))
        .collect()
}

pub struct CompositeBackend {
    native_backend: native::NativeRustBackend,
    command_backend: Option<CommandLineBackend>,
}

impl Backend for CompositeBackend {
    fn backend_name(&self) -> &'static str {
        "zspell / enchant / hunspell"
    }

    fn is_available(&self) -> bool {
        true
    }

    fn check_words(&self, language: &str, word_list: &[String]) -> Option<Vec<usize>> {
        let pending_check = unresolved_words(word_list);
        if pending_check.is_empty() {
            return Some(Vec::new());
        }
        let words_to_validate: Vec<String> =
            pending_check.iter().map(|(_, word)| word.clone()).collect();
        let result = if self.native_backend.has_dictionary(language) {
            self.native_backend
                .check_words(language, &words_to_validate)
        } else if let Some(command_backend) = &self.command_backend {
            command_backend.check_words(language, &words_to_validate)
        } else {
            None
        };
        let error_lower_table = result?;

        Some(
            error_lower_table
                .into_iter()
                .map(|i| pending_check[i].0)
                .collect(),
        )
    }

    fn check_one(&self, language: &str, word: &str) -> Vec<String> {
        if self.native_backend.has_dictionary(language) {
            return self.native_backend.check_one(language, word);
        }
        self.command_backend
            .as_ref()
            .map(|backend| backend.check_one(language, word))
            .unwrap_or_default()
    }
}

pub fn create_backend() -> Option<Box<dyn Backend>> {
    let native_backend = native::NativeRustBackend::create();
    let command_backend = command_candidates()
        .iter()
        .copied()
        .find(|program| command_in_path(program))
        .map(|program| CommandLineBackend {
            program,
            dictionaries_directory: store::dictionaries_directory().ok(),
        });

    Some(Box::new(CompositeBackend {
        native_backend,
        command_backend,
    }))
}

fn command_candidates() -> &'static [&'static str] {
    &["enchant-2", "hunspell"]
}

fn command_in_path(name: &str) -> bool {
    let Some(path) = std::env::var_os("PATH") else {
        return false;
    };
    std::env::split_paths(&path).any(|d| d.join(name).is_file())
}

pub struct CommandLineBackend {
    pub program: &'static str,

    pub dictionaries_directory: Option<PathBuf>,
}

impl CommandLineBackend {
    fn dictionary_argument(&self, language: &str) -> String {
        if let Some(directory) = &self.dictionaries_directory {
            let dictionary = directory.join(format!("{language}.dic"));
            if dictionary.is_file() {
                return directory.join(language).display().to_string();
            }
        }
        language.to_string()
    }
}

impl Backend for CommandLineBackend {
    fn backend_name(&self) -> &'static str {
        self.program
    }

    fn is_available(&self) -> bool {
        command_in_path(self.program)
    }

    fn check_words(&self, language: &str, word_list: &[String]) -> Option<Vec<usize>> {
        if word_list.is_empty() {
            return Some(Vec::new());
        }
        let one_batch: Vec<String> = word_list.iter().take(MAX_WORDS).cloned().collect();
        let data_into = {
            let mut s = String::new();
            for w in &one_batch {
                s.push_str(w);
                s.push('\n');
            }
            s
        };
        let dictionary = self.dictionary_argument(language);
        let args: Vec<String> = spell_args(self.program, &dictionary)
            .into_iter()
            .map(str::to_string)
            .collect();
        let opts = RunOpts::timeout(CHECK_TIMEOUT)
            .stdin(data_into)
            .env("NO_COLOR", "1")
            .env("LC_ALL", "C.UTF-8");
        match run_capture(self.program, &args, opts) {
            Ran::Done {
                ok: true, stdout, ..
            } => Some(pair_return_lower_table(&one_batch, &stdout)),

            _ => None,
        }
    }

    fn check_one(&self, language: &str, word: &str) -> Vec<String> {
        let data_into = format!("{word}\n");
        let dictionary = self.dictionary_argument(language);
        let args: Vec<String> = check_one_args(self.program, &dictionary)
            .into_iter()
            .map(str::to_string)
            .collect();
        let opts = RunOpts::timeout(CHECK_TIMEOUT)
            .stdin(data_into)
            .env("NO_COLOR", "1")
            .env("LC_ALL", "C.UTF-8");
        let Ran::Done {
            ok: true, stdout, ..
        } = run_capture(self.program, &args, opts)
        else {
            return Vec::new();
        };
        parse_hunspell_suggestions(&stdout)
    }
}

fn spell_args<'a>(program: &str, language: &'a str) -> Vec<&'a str> {
    match program {
        "enchant-2" => vec!["-d", language, "-l"],
        _ => vec!["-d", language, "-l"],
    }
}

fn check_one_args<'a>(program: &str, language: &'a str) -> Vec<&'a str> {
    match program {
        "enchant-2" => vec!["-d", language, "-a"],
        _ => vec!["-d", language, "-a"],
    }
}

pub(crate) fn pair_return_lower_table(word_list: &[String], data_out: &str) -> Vec<usize> {
    use std::collections::HashMap;
    let mut pending_match: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, w) in word_list.iter().enumerate() {
        pending_match.entry(w.as_str()).or_default().push(i);
    }
    let mut out: Vec<usize> = Vec::new();
    for line in data_out.lines() {
        let word = line.trim();
        if word.is_empty() {
            continue;
        }
        if let Some(lower_table_list) = pending_match.get_mut(word) {
            if let Some(i) = lower_table_list.pop() {
                out.push(i);
            }
        }
    }
    out.sort_unstable();
    out
}

pub(crate) fn parse_hunspell_suggestions(output: &str) -> Vec<String> {
    for line in output.lines() {
        let Some(suggestion_line) = line.strip_prefix("& ") else {
            continue;
        };

        let Some((_, suggestions)) = suggestion_line.split_once(':') else {
            continue;
        };
        return suggestions
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
    }
    Vec::new()
}

#[cfg(test)]
mod tests;

#[tauri::command]
pub async fn nota_spell_check(language: String, words: Vec<String>) -> Result<Vec<usize>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(backend) = create_backend() else {
            return Err(NotaError::other(missing_engine_message()));
        };
        backend
            .check_words(&language, &words)
            .ok_or_else(|| NotaError::other(missing_dictionary_message(&language)))
    })
    .await
    .map_err(|e| NotaError::other(format!("The spelling check task failed: {e}")))?
}

#[tauri::command]
pub async fn nota_spell_suggest(language: String, word: String) -> Result<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(backend) = create_backend() else {
            return Ok(Vec::new());
        };
        Ok(backend.check_one(&language, &word))
    })
    .await
    .map_err(|e| NotaError::other(format!("The spelling suggestion task failed: {e}")))?
}

#[tauri::command]
pub async fn nota_spell_dictionaries() -> Result<Vec<store::DictionaryEntry>> {
    tauri::async_runtime::spawn_blocking(|| {
        Ok(store::list_out(
            store::dictionaries_directory().ok().as_deref(),
        ))
    })
    .await
    .map_err(|e| NotaError::other(format!("The dictionary listing task failed: {e}")))?
}

#[tauri::command]
pub async fn nota_spell_dict_dir() -> Result<String> {
    Ok(store::dictionaries_directory()?.display().to_string())
}

#[tauri::command]
pub async fn nota_spell_dict_reveal(app: tauri::AppHandle) -> Result<String> {
    use tauri_plugin_opener::OpenerExt as _;
    let directory_2 = store::dictionaries_directory()?;
    std::fs::create_dir_all(&directory_2)
        .map_err(|e| NotaError::other(format!("Could not create the dictionary directory: {e}")))?;
    let thread_is = crate::paths::path_to_string(&directory_2)?;
    app.opener()
        .open_path(thread_is.clone(), None::<&str>)
        .map_err(|e| NotaError::other(format!("Could not open the directory {thread_is}: {e}")))?;
    Ok(thread_is)
}

#[tauri::command]
pub async fn nota_spell_dict_import(path: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let table_before = store::install_dictionary_package(std::path::Path::new(&path))?;

        native::reset_cache();
        Ok(table_before)
    })
    .await
    .map_err(|e| NotaError::other(format!("The dictionary import task failed: {e}")))?
}

#[tauri::command]
pub async fn nota_spell_word_add(word: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || add_user_dictionary_word(&word))
        .await
        .map_err(|e| NotaError::other(format!("The user word list task failed: {e}")))?
}

#[tauri::command]
pub async fn nota_spell_word_ignore(word: String) -> Result<String> {
    Ok(ignore_word(&word))
}

fn missing_engine_message() -> String {
    "The spell-check engine could not start. This is an internal bug, not a missing system dependency.".to_string()
}

pub fn missing_dictionary_message(language: &str) -> String {
    let directory_2 = store::dictionaries_directory()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|_| "<config-dir>/nota/dictionaries".to_string());
    format!(
        "No `{language}` dictionary is installed. Install `hunspell-{language}`, import a ZIP containing `.aff` and `.dic`, or copy `{language}.aff` and `{language}.dic` into `{directory_2}`."
    )
}
