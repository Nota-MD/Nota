use serde::Serialize;

use crate::error::{NotaError, Result};
use crate::paths;

use crate::themes::{check_id, check_size, css_scope_root, resolve_user_css, scan_user_css_ids};

const MAX_CSS_BYTES: u64 = 2 * 1024 * 1024;

pub const SUPPORTED_BUILTIN_IDS: &[&str] = &["adwaita", "macos", "windows"];
pub const BUILTIN_IDS: &[&str] = crate::distribution_profile::BUNDLED_UI_STYLES;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UiStyleInfo {
    pub id: String,

    pub builtin: bool,
}

pub fn discover() -> Vec<UiStyleInfo> {
    let user = user_ids();

    let mut out: Vec<UiStyleInfo> = BUILTIN_IDS
        .iter()
        .map(|id| UiStyleInfo {
            id: (*id).to_owned(),
            builtin: !user.iter().any(|u| u == id),
        })
        .collect();

    let mut extra: Vec<&String> = user
        .iter()
        .filter(|id| !BUILTIN_IDS.contains(&id.as_str()))
        .collect();
    extra.sort();
    for id in extra {
        out.push(UiStyleInfo {
            id: id.clone(),
            builtin: false,
        });
    }

    out
}

pub fn css_of(id: &str) -> Result<String> {
    check_id(id)?;

    let root = paths::user_ui_styles_dir()?;
    let path = resolve_user_css(&root, id).ok_or_else(|| {
        NotaError::other(format!(
            "UI style {id} was not found; it may have been deleted or the id case is incorrect"
        ))
    })?;
    check_size(&path, MAX_CSS_BYTES)?;
    let css = std::fs::read_to_string(&path).map_err(|source| NotaError::Read {
        path: path.clone(),
        source,
    })?;
    let css = hoist_icon_variables(&css);
    Ok(crate::theme_assets::inline(
        &css,
        &path,
        &css_scope_root(&root, &path),
    ))
}

/// A UI theme that embeds large fonts can produce a multi-megabyte stylesheet.
/// Icon overrides sit near the end of those files, where a renderer may drop
/// them while parsing the oversized sheet. Copying the icon declarations to
/// the front keeps the theme's icons alive; the original scoped declarations
/// still win when they are parsed.
fn hoist_icon_variables(css: &str) -> String {
    let declarations: Vec<&str> = css
        .lines()
        .map(str::trim)
        .filter(|line| {
            (line.starts_with("--icon-nota-") || line.starts_with("--nota-source-"))
                && line.ends_with(';')
        })
        .collect();
    if declarations.is_empty() {
        return css.to_owned();
    }
    format!(":root {{\n  {}\n}}\n{}", declarations.join("\n  "), css)
}

fn user_ids() -> Vec<String> {
    let Ok(dir) = paths::user_ui_styles_dir() else {
        return Vec::new();
    };
    scan_user_css_ids(&dir)
}

pub fn user_styles_dir() -> Result<String> {
    let dir = paths::user_ui_styles_dir()?;
    paths::ensure_dir(&dir)?;
    paths::path_to_string(&dir)
}

pub fn is_retired_builtin(id: &str) -> bool {
    SUPPORTED_BUILTIN_IDS.contains(&id) && !BUILTIN_IDS.contains(&id)
}

pub fn user_style_exists(id: &str) -> bool {
    if check_id(id).is_err() {
        return false;
    }
    let Ok(root) = paths::user_ui_styles_dir() else {
        return false;
    };
    resolve_user_css(&root, id).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_ids_are_unique_and_nonempty() {
        let mut ids: Vec<&str> = BUILTIN_IDS.to_vec();
        let n = ids.len();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), n, "BUILTIN_IDS contains duplicates");
        for id in BUILTIN_IDS {
            assert!(check_id(id).is_ok(), "invalid built-in id: {id}");
        }
    }

    #[test]
    fn builtin_ids_are_explicitly_pinned() {
        assert_eq!(
            SUPPORTED_BUILTIN_IDS,
            &["adwaita", "macos", "windows"],
            "the supported source style definitions changed"
        );
        assert_eq!(
            BUILTIN_IDS.len(),
            1,
            "a platform package must ship exactly one native UI style"
        );
        assert!(
            SUPPORTED_BUILTIN_IDS.contains(&BUILTIN_IDS[0]),
            "the packaged style is not a supported built-in style"
        );
    }

    #[test]
    fn non_bundled_builtins_are_reported_as_retired() {
        for id in SUPPORTED_BUILTIN_IDS {
            assert_eq!(
                is_retired_builtin(id),
                !BUILTIN_IDS.contains(id),
                "retired classification for {id}"
            );
        }
        assert!(!is_retired_builtin("user-style"));
    }

    #[test]
    fn ui_styles_use_theme_contract() {
        for bad in [
            "",
            "..",
            "../../etc/passwd",
            "a/b",
            "a\\b",
            "我的风格",
            ".hidden",
        ] {
            assert!(check_id(bad).is_err(), "invalid id was accepted: {bad}");
        }
        for good in ["my-style", "my_style_2", "A1"] {
            assert!(check_id(good).is_ok(), "valid id was rejected: {good}");
        }
    }

    #[test]
    fn all_builtin_styles_remain_discoverable() {
        let list = discover();
        for id in BUILTIN_IDS {
            assert!(
                list.iter().any(|s| &s.id == id),
                "built-in style {id} is missing from discovery"
            );
        }
    }

    #[test]
    fn theme_icon_variables_are_hoisted_before_large_font_rules() {
        let css = concat!(
            "@font-face { src: url(\"big.woff2\"); }\n",
            "[data-ui-style=\"x\"] {\n",
            "  --icon-nota-document-open-symbolic: url(\"./icons/open.svg\");\n",
            "  --nota-source-bullet-icon: url(\"./icons/bullet.svg\");\n",
            "}\n"
        );
        let hoisted = hoist_icon_variables(css);
        assert!(hoisted.starts_with(":root {"));
        assert!(hoisted.contains("--icon-nota-document-open-symbolic"));
        assert!(hoisted.contains("--nota-source-bullet-icon"));
        assert!(hoisted.find("--icon-nota-").unwrap() < hoisted.find("@font-face").unwrap());
        assert!(hoisted.find("--nota-source-").unwrap() < hoisted.find("@font-face").unwrap());
        assert!(hoisted.contains("[data-ui-style=\"x\"]"));
    }

    #[test]
    fn missing_style_returns_an_error() {
        let err = css_of("no-such-style-xyz").unwrap_err();
        assert!(err.to_string().contains("was not found"), "actual: {err}");
    }

    #[test]
    fn path_traversal_ids_are_rejected_before_css_lookup() {
        let err = css_of("../../etc/passwd").unwrap_err();
        assert!(err.to_string().contains("Invalid"), "actual: {err}");
    }
}
