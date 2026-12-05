# Non-ASCII text audit

Last synchronized: 2026-12-05

## Scope

The audit covered tracked text files in:

- `Nota`
- `Nota-devkit`
- `Nota-docs`
- `Nota-plugins`
- `Nota-public-relations`
- `Nota-theme-converter`
- `Nota-themes`
- `nota-md.github.io`

Generated dependency, build and release directories were excluded. Binary files
were ignored by Git's text-file detection.

## Result

The initial scan found 649 tracked text files containing at least one
non-ASCII character. Most were maintenance documentation, source comments,
translations, CJK test inputs, bundled font names and UI symbols rather than
incorrectly encoded technical text.

The following categories are intentionally retained:

- Simplified Chinese localization tables such as `lang/zh-CN.toml` and
  `src/i18n/zh-*.ts`.
- Chinese README files and the Chinese website entry point.
- CJK, emoji, punctuation and bidirectional-text test fixtures that exercise
  actual editor behavior.
- Third-party font family names, copyright names and license text.
- Literal symbols used by smart punctuation, math, diagrams, keyboard shortcuts
  or theme icons.
- Chinese identifiers quoted from code that still uses those identifiers in the
  current revision.
- Public-relations articles that are intentionally written for a Chinese
  audience.

## Changes made

- Translated maintainer documentation into English without changing line
  counts, heading counts or fenced code blocks.
- Translated the official documentation repository and theme README files.
- Translated source and CSS comments in the plugin, theme and website
  repositories.
- Replaced incidental non-ASCII title separators and developer-tool labels with
  ASCII where the value was not part of the product UI.
- Replaced Chinese SVG comments with concise English descriptions.
- Moved Chinese AI preset prompts into `lang/zh-CN.toml` while keeping source
  strings English.
- Renamed the archived Chinese share-card design pages to
  `share-card-light.html` and `share-card-dark.html`.

## Verification

- Documentation structure checks compare line counts, heading counts and fenced
  code blocks with the previous revision.
- Frontend, plugin, theme, DevKit and shell tests remain the authority for
  behavior.
- Remaining non-ASCII occurrences should be reviewed as localization, test
  content, third-party material, an intentional public article or a functional
  symbol before removal.
