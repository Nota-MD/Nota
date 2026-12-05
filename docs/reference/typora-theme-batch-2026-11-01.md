# Typora Community Theme Batch Compatibility Test (2026-11-01)

## Scope

In this round, 9 public theme repositories or official release packages were downloaded from GitHub, totaling 32 importable themes:

| Source | Version/Branch | Number of themes | Bundled fonts |
|---|---:|---:|---:|
| Keldos-Li/typora-latex-theme | v0.3.3 release | 2 | 0 |
| liangjingkanji/DrakeTyporaTheme | master | 12 | 4 |
| blinkfox/typora-vue-theme | master | 2 | 28 |
| h16nning/typora-gitbook-theme | main | 3 | 11 |
| adrian-fuertes/typora-notion-theme | main | 6 | 0 |
| guangzhengli/typora-ladder-theme | main | 2 | 2 |
| obscurefreeman/typora_theme_blackout | main | 1 | 0 |
| jinghu-moon/typora-see-yue-theme | main | 3 | 15 |
| SprInec/typora-spring-theme | main | 1 | 0 |

In addition, there are the five built-in themes of Typora 1.14.9 and the three LaTeXTypora themes tested previously, which are not counted again.

## Import and Runtime Loading

All 32 themes pass through the native importer:

- Source CSS and assets are copied byte-for-byte;
- Root CSS is recognized as an independent theme;
- Local nested `@import` is expanded;
- Fonts, images, and icons are converted to data URIs;
- No residual active `@import` (the `imports=6` in the report is example text in a SeeYue comment);
- Each theme can be read back from the installation directory and generate runtime CSS.

In the actual runtime CSS:

- Drake: 4 `@font-face`, 6 inline resource addresses;
- Vue: 28 `@font-face`, 28 inline resource addresses;
- GitBook: 11 `@font-face`, 11 inline resource addresses;
- Ladder: 2 bundled TTFs of about 16 MB each, both successfully inlined;
- SeeYue: 15 `@font-face`, about 750 inline resource addresses.

## Found and fixed in this round

### Ladder's optional user override

`ladder.css` imports `ladder.user.css` and the not-yet-created
`ladder-light.user.css`. Typora's browser semantics ignore missing optional files, whereas the old implementation would cause
the entire theme to fail to load. Now:

- Missing local `@import` in the folder are ignored;
- Existing `*.user.css` still participate in overriding;
- `*.user.css` no longer appears in the theme selection list;
- The regular theme entry and error paths remain constrained by the root directory boundary.

### Large Fonts

A single Ladder TTF is about 15.9 MB, and the old single-resource limit was 8 MiB, causing the file to be copied but not referenced by CSS.
The single-resource limit is now 32 MiB, and the combined inline limit for a single CSS file is 48 MiB; both fonts now enter
the runtime CSS.

### Missing UI Variables

Some Typora themes do not have `--bg-color` or `--text-color`, but instead write colors directly in
the `body` / `a` rules. At runtime, background, body text, and accent colors can still be obtained through rule fallback; this does not affect document
theme import.

### Relative Paths in ZIPs with a Wrapper Directory

GitHub repository ZIPs usually have an extra `Repository-main/` layer. The converter treated
`Repository-main/./drake/font.css` as a nonexistent path, causing the color variables and fonts'
local imports to be lost. Now all intermediate `.` path segments are collapsed; the Drake ZIP has been restored from 0 fonts to
4 fonts, confirmed by a real browser file input test.

## Converter Integration

The official website theme converter adds a Typora → Nota UI pipeline. It reads:

- `--bg-color`、`--text-color`；
- sidebar、hover、active-file、border；
- `--primary-color`, selection, todo, and the theme accent color;
- `--font-ui`、`--font-sans-serif`、`--font-family`；
- local `@import` and `@font-face`;
- the base CSS and the corresponding `-dark` companion files.

After generating 10 Nota UI ZIPs from the above samples, each one has passed the Nota backend's UI theme package reading,
naming, scoping, and font file unpacking tests one by one. The converter's own 15 unit tests pass; a real Chrome file
input test successfully imported the Drake ZIP, yielding 4 fonts, 8 semantic color tokens, and a switchable dark preview.

## Known Boundaries

- Typora-specific megamenu, sidebar internal DOM, and editor private structures will not override the Nota shell.
- Remote CDN fonts or images are not downloaded; at runtime, only local resources in the theme package are inlined.
- SeeYue with about 62 MB of runtime CSS can load, but the first switch is slower than with regular themes, and memory usage is also higher.
