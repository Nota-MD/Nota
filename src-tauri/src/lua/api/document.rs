use mlua::{Lua, MultiValue, Table, Value};
use regex::Regex;
use std::sync::LazyLock;

use super::{lua_err, mlua_to_nota};
use crate::error::NotaError;
use crate::lua::HostContext;
use crate::plugin::manifest::{Capability, Manifest};

pub fn build(lua: &Lua, manifest: &Manifest, ctx: &HostContext) -> Result<Table, NotaError> {
    let t = lua.create_table().map_err(mlua_to_nota)?;
    let can_read = manifest.has(Capability::DocumentRead);
    let can_write = manifest.has(Capability::DocumentWrite);

    if can_read {
        let docs = ctx.documents.clone();
        let get_text = lua
            .create_function(move |_, ()| {
                let store = docs.lock().unwrap();
                Ok(store.active().map(|d| d.text.clone()).unwrap_or_default())
            })
            .map_err(mlua_to_nota)?;
        t.set("get_text", get_text).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let get_path = lua
            .create_function(move |_, ()| {
                let store = docs.lock().unwrap();
                Ok(store.active().and_then(|d| d.path_string()))
            })
            .map_err(mlua_to_nota)?;
        t.set("get_path", get_path).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let get_title = lua
            .create_function(move |_, ()| {
                let store = docs.lock().unwrap();
                Ok(store.active().map(|d| d.title.clone()).unwrap_or_default())
            })
            .map_err(mlua_to_nota)?;
        t.set("get_title", get_title).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let get_revision = lua
            .create_function(move |_, ()| {
                let store = docs.lock().unwrap();
                Ok(store.active().map(|d| d.revision).unwrap_or(0))
            })
            .map_err(mlua_to_nota)?;
        t.set("get_revision", get_revision).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let is_dirty = lua
            .create_function(move |_, ()| {
                let store = docs.lock().unwrap();
                Ok(store.active().map(|d| d.dirty).unwrap_or(false))
            })
            .map_err(mlua_to_nota)?;
        t.set("is_dirty", is_dirty).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let stats = lua
            .create_function(move |lua, ()| {
                let store = docs.lock().unwrap();

                let (text, revision, path) = match store.active() {
                    Some(d) => (d.text.clone(), d.revision, d.path_string()),
                    None => (String::new(), 0, None),
                };
                drop(store);

                let t = lua.create_table()?;

                t.set("chars", text.chars().count())?;

                t.set("words", word_count(&text))?;
                t.set(
                    "lines",
                    if text.is_empty() {
                        0
                    } else {
                        text.split('\n').count()
                    },
                )?;
                t.set("revision", revision)?;
                t.set("path", path)?;
                t.set("clock_ms", elapsed_millis())?;
                Ok(t)
            })
            .map_err(mlua_to_nota)?;
        t.set("stats", stats).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let get_selection = lua
            .create_function(move |lua, ()| {
                let store = docs.lock().unwrap();
                let Some(d) = store.active() else {
                    return Ok(mlua::Value::Nil);
                };
                let Some(snapshot_2) = d.select_get.as_ref() else {
                    return Ok(mlua::Value::Nil);
                };
                let t = lua.create_table()?;
                t.set("text", snapshot_2.text.clone())?;

                t.set("empty", snapshot_2.empty)?;
                Ok(mlua::Value::Table(t))
            })
            .map_err(mlua_to_nota)?;
        t.set("get_selection", get_selection)
            .map_err(mlua_to_nota)?;
    }

    if can_write {
        let docs = ctx.documents.clone();
        let app = ctx.app.clone();
        let set_text = lua
            .create_function(move |_, args: MultiValue| {
                let (text, expected) = parse_write_args(args)?;
                let mut store = docs.lock().unwrap();
                let id = writable_active(&store, expected).map_err(lua_err)?;
                store.sync(id, text.clone()).map_err(lua_err)?;
                drop(store);

                emit_replace(&app, id, &text);
                Ok(())
            })
            .map_err(mlua_to_nota)?;
        t.set("set_text", set_text).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let app = ctx.app.clone();
        let append_text = lua
            .create_function(move |_, args: MultiValue| {
                let (tail, expected) = parse_write_args(args)?;
                let mut store = docs.lock().unwrap();
                let id = writable_active(&store, expected).map_err(lua_err)?;
                let mut text = store.active().map(|d| d.text.clone()).unwrap_or_default();
                text.push_str(&tail);
                store.sync(id, text.clone()).map_err(lua_err)?;
                drop(store);

                emit_replace(&app, id, &text);
                Ok(())
            })
            .map_err(mlua_to_nota)?;
        t.set("append_text", append_text).map_err(mlua_to_nota)?;

        let docs = ctx.documents.clone();
        let app = ctx.app.clone();
        let insert_at_cursor = lua
            .create_function(move |_, text: String| {
                if text.is_empty() {
                    return Ok(false);
                }

                let id = {
                    let store = docs.lock().unwrap();
                    if store.is_read_only() {
                        return Err(lua_err(NotaError::other("The document is read-only")));
                    }
                    match store.active_id() {
                        Some(id) => id,
                        None => return Ok(false),
                    }
                };
                emit_edit(&app, id, &text);
                Ok(true)
            })
            .map_err(mlua_to_nota)?;
        t.set("insert_at_cursor", insert_at_cursor)
            .map_err(mlua_to_nota)?;
    }

    Ok(t)
}

fn elapsed_millis() -> u64 {
    static START_POINT: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

    START_POINT
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_millis() as u64
}

fn word_count(text: &str) -> usize {
    static CJK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"[\x{3040}-\x{ABFF}\x{D7A4}-\x{FAFF}]").expect("valid CJK word range")
    });
    static APOSTROPHE_WORD: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new("['\u{2019}][A-Za-z0-9_]+").expect("valid apostrophe word pattern")
    });
    static STANDALONE_PUNCTUATION: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
            r"(?m)(^|\s+)[\u{3000}-\u{303F}\x{21}-\x{2F}\x{3A}-\x{40}\x{5B}-\x{60}\x{7B}-\x{7E}]+(\s+|$)",
        )
        .expect("valid standalone punctuation pattern")
    });
    static WORD_SEPARATOR: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"[\u{3000}-\u{303F}\s\x{21}-\x{2C}\x{3A}-\x{40}\x{5B}-\x{60}\x{7B}-\x{7E}]+")
            .expect("valid word separator pattern")
    });

    if text.trim().is_empty() {
        return 0;
    }

    let cjk = CJK.find_iter(text).count();
    let normalized = CJK.replace_all(text, " ");
    let normalized = APOSTROPHE_WORD.replace_all(&normalized, "b");
    let normalized = STANDALONE_PUNCTUATION.replace_all(&normalized, " ");
    let framed = format!("d {normalized} d");
    cjk + WORD_SEPARATOR.split(&framed).count() - 2
}

fn writable_active(
    store: &crate::document::DocumentStore,
    expected: Option<u64>,
) -> Result<crate::document::DocId, NotaError> {
    if store.is_read_only() {
        return Err(NotaError::other("The document is read-only"));
    }
    let document = store.active().ok_or(NotaError::NoActiveDocument)?;
    if let Some(expected) = expected {
        if document.revision != expected {
            return Err(NotaError::other(format!(
                "Document revision is {}, not {expected}; read it again before writing",
                document.revision
            )));
        }
    }
    Ok(document.id)
}

fn parse_write_args(args: MultiValue) -> mlua::Result<(String, Option<u64>)> {
    let mut values = args.into_iter();
    let text = match values.next() {
        Some(Value::String(value)) => value.to_string_lossy().to_owned(),
        _ => {
            return Err(mlua::Error::RuntimeError(
                "Expected document text as the first argument".to_owned(),
            ));
        }
    };
    let expected = match values.next() {
        None | Some(Value::Nil) => None,
        Some(Value::Integer(value)) if value >= 0 => Some(value as u64),
        Some(Value::Integer(value)) => {
            return Err(mlua::Error::RuntimeError(format!(
                "Expected a non-negative revision, got {value}"
            )));
        }
        Some(other) => {
            return Err(mlua::Error::RuntimeError(format!(
                "Expected a non-negative integer revision, got {}",
                other.type_name()
            )));
        }
    };
    if values.next().is_some() {
        return Err(mlua::Error::RuntimeError(
            "Too many arguments: expected text and an optional revision".to_owned(),
        ));
    }
    Ok((text, expected))
}

fn emit_replace(app: &tauri::AppHandle, id: crate::document::DocId, text: &str) {
    use tauri::Emitter;
    let _ = app.emit(
        crate::document::EVENT_EDIT,
        serde_json::json!({
            "id": id.0,
            "op": "replace-all",
            "text": text,
            "origin": "plugin",
        }),
    );
}

fn emit_edit(app: &tauri::AppHandle, id: crate::document::DocId, text: &str) {
    use tauri::Emitter;
    let _ = app.emit(
        crate::document::EVENT_EDIT,
        serde_json::json!({
            "id": id.0,
            "op": "insert-at-cursor",
            "text": text,
            "origin": "plugin",
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::{parse_write_args, word_count};
    use mlua::{Lua, MultiValue, Value};

    #[test]
    fn counts_cjk_by_character() {
        assert_eq!(word_count("你好"), 2);
        assert_eq!(word_count("你好，世界。"), 5);
    }

    #[test]
    fn counts_words_by_whitespace() {
        assert_eq!(word_count("Hello, world!"), 2);
        assert_eq!(word_count("a b c"), 3);
    }

    #[test]
    fn counts_hyphenated_and_apostrophe_words_as_one() {
        assert_eq!(word_count("don't"), 1);
        assert_eq!(word_count("well-known"), 1);

        assert_eq!(word_count("'"), 0);
        assert_eq!(word_count("a ' b"), 2);
    }

    #[test]
    fn ignores_punctuation_only_tokens() {
        assert_eq!(word_count("  \n\t  "), 0);
        assert_eq!(word_count("..."), 0);
        assert_eq!(word_count(""), 0);
        assert_eq!(word_count("Nota2"), 1);
    }

    #[test]
    fn mixes_cjk_and_ascii_words() {
        assert_eq!(word_count("abc中文"), 3);

        assert_eq!(word_count("abc写def"), 3);
    }

    #[test]
    fn counts_cjk_without_spaces() {
        assert_eq!(word_count("第一段\n\n第二段"), 6);
    }

    #[test]
    fn matches_typora_punctuation_boundaries() {
        assert_eq!(word_count("---\n#"), 0);
        assert_eq!(word_count("foo_bar"), 2);
        assert_eq!(word_count("foo.bar a/b"), 2);
    }

    #[test]
    fn document_writes_accept_the_legacy_single_argument_form() {
        let lua = Lua::new();
        let mut args = MultiValue::new();
        args.push_back(Value::String(lua.create_string("updated").unwrap()));

        let (text, revision) = parse_write_args(args).unwrap();
        assert_eq!(text, "updated");
        assert_eq!(revision, None);
    }

    #[test]
    fn document_writes_accept_an_optional_expected_revision() {
        let lua = Lua::new();
        let mut args = MultiValue::new();
        args.push_back(Value::String(lua.create_string("updated").unwrap()));
        args.push_back(Value::Integer(7));

        let (text, revision) = parse_write_args(args).unwrap();
        assert_eq!(text, "updated");
        assert_eq!(revision, Some(7));
    }
}
