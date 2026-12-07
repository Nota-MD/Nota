//! Download URL replacement rules.
//!
//! Each non-empty line uses `matcher => replacement`. A plain matcher is a
//! literal prefix; `/pattern/flags` enables a regular expression. Rules are
//! applied only after the caller's trust boundary accepts the original URL.
//! Rewritten URLs must remain HTTPS or loopback.

use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

use crate::error::{NotaError, Result};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Download {
    /// Newline-separated rules. Empty means no replacement.
    pub replacements: String,
}

impl Default for Download {
    fn default() -> Self {
        Self {
            replacements: String::new(),
        }
    }
}

enum ReplacementRule {
    Prefix { from: String, to: String },
    Regex {
        regex: Regex,
        replacement: String,
        global: bool,
    },
}

/// Parse literal-prefix and `/regex/flags` replacement rules.
fn parse_rules(text: &str) -> Result<Vec<ReplacementRule>> {
    let mut rules = Vec::new();
    for (index, raw) in text.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((old, new)) = line.split_once("=>") else {
            return Err(NotaError::other(format!(
                "Download replacement rule {} is missing `=>`",
                index + 1
            )));
        };
        let old = old.trim();
        let new = new.trim();
        if old.is_empty() || new.is_empty() {
            return Err(NotaError::other(format!(
                "Download replacement rule {} has an empty prefix",
                index + 1
            )));
        }
        if old.starts_with('/') {
            let Some(end) = old.rfind('/').filter(|end| *end > 0) else {
                return Err(NotaError::other(format!(
                    "Download replacement rule {} has an unterminated regular expression",
                    index + 1
                )));
            };
            let pattern = &old[1..end];
            let flags = &old[end + 1..];
            if pattern.is_empty()
                || !flags
                    .chars()
                    .all(|flag| matches!(flag, 'g' | 'i' | 'm' | 's' | 'U' | 'x'))
            {
                return Err(NotaError::other(format!(
                    "Download replacement rule {} has invalid regex flags",
                    index + 1
                )));
            }
            let regex = RegexBuilder::new(pattern)
                .case_insensitive(flags.contains('i'))
                .multi_line(flags.contains('m'))
                .dot_matches_new_line(flags.contains('s'))
                .swap_greed(flags.contains('U'))
                .ignore_whitespace(flags.contains('x'))
                .build()
                .map_err(|error| {
                    NotaError::other(format!(
                        "Download replacement rule {} has an invalid regular expression: {error}",
                        index + 1
                    ))
                })?;
            rules.push(ReplacementRule::Regex {
                regex,
                replacement: new.to_owned(),
                global: flags.contains('g'),
            });
        } else {
            rules.push(ReplacementRule::Prefix {
                from: old.to_owned(),
                to: new.to_owned(),
            });
        }
    }
    Ok(rules)
}

/// Apply rules in order. Each rule replaces only its first match.
pub fn rewrite_address(address: &str, replacements: &str) -> Result<String> {
    let mut output = address.to_owned();
    for rule in parse_rules(replacements)? {
        match rule {
            ReplacementRule::Prefix { from, to } => {
                if let Some(index) = output.find(&from) {
                    output.replace_range(index..index + from.len(), &to);
                }
            }
            ReplacementRule::Regex {
                regex,
                replacement,
                global,
            } => {
                output = if global {
                    regex.replace_all(&output, replacement.as_str()).into_owned()
                } else {
                    regex.replace(&output, replacement.as_str()).into_owned()
                };
            }
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_rules_keep_the_address() {
        assert_eq!(
            rewrite_address("https://github.com/a", "").unwrap(),
            "https://github.com/a"
        );
    }

    #[test]
    fn rules_apply_in_order() {
        let rules =
            "github.com/ => gh-proxy.net/github.com/\nreleases/download/ => releases/download/";
        assert_eq!(
            rewrite_address("https://github.com/Nota-MD/Nota", rules).unwrap(),
            "https://gh-proxy.net/github.com/Nota-MD/Nota"
        );
    }

    #[test]
    fn full_https_prefixes_keep_the_proxy_url_well_formed() {
        let rules = concat!(
            "https://api.github.com/ => ",
            "https://gh-proxy.com/https://api.github.com/\n",
            "https://github.com/ => ",
            "https://gh-proxy.com/https://github.com/",
        );
        assert_eq!(
            rewrite_address(
                "https://api.github.com/repos/Nota-MD/Nota/releases",
                rules
            )
            .unwrap(),
            "https://gh-proxy.com/https://api.github.com/repos/Nota-MD/Nota/releases"
        );
        assert_eq!(
            rewrite_address(
                "https://github.com/Nota-MD/Nota/releases/download/v1/a.deb",
                rules
            )
            .unwrap(),
            "https://gh-proxy.com/https://github.com/Nota-MD/Nota/releases/download/v1/a.deb"
        );
    }

    #[test]
    fn regex_rules_support_captures_and_global_replacement() {
        let rules = concat!(
            r"/^https:\/\/api\.github\.com\/(.*)$/ => ",
            "https://proxy.example/api/$1\n",
            r"/github\.com/g => proxy.example\n",
        );
        assert_eq!(
            rewrite_address(
                "https://api.github.com/repos/Nota-MD/Nota/releases",
                rules
            )
            .unwrap(),
            "https://proxy.example/api/repos/Nota-MD/Nota/releases"
        );
        assert_eq!(
            rewrite_address(
                "https://github.com/a/github.com/b",
                r"/github\.com/g => proxy.example",
            )
            .unwrap(),
            "https://proxy.example/a/proxy.example/b"
        );
    }

    #[test]
    fn invalid_regex_rules_report_the_line() {
        let error = rewrite_address(
            "https://github.com/a",
            "/[unterminated/ => https://proxy.example/",
        )
        .unwrap_err();
        assert!(error.to_string().contains("rule 1"));
        assert!(error.to_string().contains("regular expression"));
    }

    #[test]
    fn invalid_rules_report_the_line() {
        let error = rewrite_address("https://github.com", "github.com").unwrap_err();
        assert!(error.to_string().contains("rule 1"));
    }

    #[test]
    fn comments_and_empty_lines_are_ignored() {
        assert_eq!(parse_rules("# proxy\n\n").unwrap().len(), 0);
    }
}
