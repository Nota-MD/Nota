# Core rules

These rules are mandatory for every source change.

1. Production identifiers must be ASCII English.
   This includes variables, functions, types, traits, modules, constants,
   parameters, fields, properties, command names, IPC keys, and API names.
   Pinyin transliterations are not English identifiers.
2. Production source must not contain hard-coded Chinese.
   User-facing Chinese belongs in `src/i18n/zh-*.ts`, plugin `lang/zh-*.toml`,
   or bundled notice/document files.
3. Comments in source code must be concise English.
   Put durable rationale in `DEVELOPMENT_EXPERIENCE.md` instead of long code comments.
4. Tests may contain Chinese input and expected data.
   Test names, helper identifiers, assertions, and comments remain English.
5. Existing violations are migration debt.
   Do not add new violations. Clean touched files and record remaining debt in
   `docs/07-feature-status.md`.
   Run `npm run audit:all`; a passing character or pinyin scan does not prove
   that a semantic English name is readable.
6. Every language cleanup must be behavior-neutral.
   Lock behavior with tests before renaming shared identifiers or moving
   user-facing strings.
7. Do not add emoji to source code, comments, or English documentation.
   Test data and assertion messages must remain readable UTF-8 rather than
   being hidden as `\u{...}` escapes.
8. Maintainer documentation is concise English unless it is an explicit
   translation resource.
9. Extension API versions use `vMAJOR.MINOR`.
   Minor releases may add APIs but must remain backward compatible. Major
   releases may make incompatible changes. Hosts accept plugins from the same
   major version only, and the plugin's minor version must not exceed the
   host's supported minor version.
10. DOM-facing E2E must pass in both Chromium and WebKitGTK.
    Editor input, caret, selection, IME, clipboard, drag/drop, contenteditable,
    and inline NodeView behavior require both `npm run test:e2e` and
    `npm run test:webkit`. A Chromium-only pass is insufficient evidence.
    Pure source, filesystem, command-contract, and compilation checks do not
    require the WebKit run.

## Exceptions

- Localization files and translation resources.
- Explicit CJK parsing tests or character-class data with a nearby reason.
- Third-party fixtures whose bytes must remain unchanged.

## Review checklist

- No Han characters in production identifiers.
- No pinyin transliterations in production identifiers; run
  `npm run audit:pinyin`.
- No literal-translation identifiers; review candidates reported by
  `npm run audit:semantic`.
- No escaped Chinese in Rust test regions; run
  `npm run audit:test-unicode`.
- No Han characters in comments.
- No hard-coded Chinese outside localization resources or approved test data.
- Compile, type check, and relevant tests pass after renames.
