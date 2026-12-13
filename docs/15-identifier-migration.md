# Identifier migration and semantic English

Last synchronized: 2026-12-06

## Scope

`b654631` migrated a large amount of Chinese and pinyin source to ASCII text.
Some generated names were literal word substitutions rather than maintainable
English. Examples included `and_e_number_description`, `cold_missing_middle`
and `walk_one_schedule`.

The migration standard is semantic readability, not merely an ASCII character
count. A maintainer who does not know Chinese or pinyin must be able to infer
the unit, lifecycle and purpose of a name from the declaration, call sites and
tests.

## Focus module mapping

| Old generated name | Meaning | Current name |
|---|---|---|
| `and_e_number_description` | remaining focus balance in milliseconds | `balance_ms` |
| `upper_thread_number_description` | maximum focus balance in milliseconds | `cap_ms` |
| `upper_one_schedule` | time of the previous one-second sample | `last_tick_at` |
| `boundary_segment` | focus state-machine stage | `stage` |
| `kind_record_convert_main` | accumulated focused time | `focused_duration` |
| `kind_record_inner_start` | accumulated away time | `away_duration` |
| `static_package_word_data` | number of alarms raised | `alarm_count` |
| `cold_missing_middle` | alarm cooldown is active | `cooldown_active` |
| `walk_one_schedule` | process one elapsed-time sample | `process_tick` |
| `window_port_call_point` | update the stage after a window focus change | `update_window_focus` |

The public Tauri command names and serialized `FocusSnapshot` fields are
unchanged.

## Audits

`npm run audit:all` runs the source-character, TypeScript identifier, pinyin,
semantic candidate and Rust test-unicode checks.

`tools/source-language-audit.mjs` applies the same `#[cfg(test)]` / `#[test]`
range masking in full scans and `--check-diff`. Chinese input, expected output
and filenames inside Rust test ranges are test data, not production source, so a
new language-pack test must not be rejected merely because its assertions use
real translated strings.

The semantic audit reports declaration candidates with file, line, scope and a
reason. It is deliberately conservative around ordinary English words. Every
candidate must be reviewed against its declaration and call sites; the tool
does not rename source automatically.

`tools/semantic-identifier-baseline.json` is an explicit debt ledger. It is
currently empty. A baseline entry must identify the owner, review status and
the condition for removal. CI may not update the baseline automatically.

`tools/rust-test-unicode-audit.mjs --check` rejects Unicode escapes in Rust test
regions. Chinese input, expected output and paths remain real UTF-8 so assertion
failures are readable. Unicode escapes remain valid only where the test itself
needs to verify escape parsing or byte encoding.

## Rename workflow

1. Identify the domain meaning, unit and lifetime from code and history.
2. Confirm whether the name crosses Serde, IPC, plugin API or persisted data.
3. Rename only after checking compatibility boundaries.
4. Keep Chinese test data and translate test names or diagnostics into clear
   English.
5. Run formatting, type checking, focused tests and `npm run audit:all`.

Do not perform repository-wide word substitution. Do not use a translation
service as the naming authority. Do not hide Chinese fixtures behind Unicode
escapes.
