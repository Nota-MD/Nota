# Typora Theme Direct Import Test (2026-11-01)

## Conclusion

Direct import is supported for the following three sources:

- A flat Typora theme folder;
- A single Typora CSS file;
- A ZIP whose root directory or single-level wrapper directory contains flat CSS.

Theme CSS, `@import`, fonts, and images retain their original bytes in the installation directory. Nota only adds
`.nota-themes.json` records the entry point for each theme; `@import` expansion and resource inlining occur only at load time.

## Typora 1.14.9 Built-in Themes

| Theme | Import | Load | Window Switching | CSS Hash |
|---|---|---|---|---|
| github | ✅ | ✅ | ✅ | Matches source file |
| newsprint | ✅ | ✅ | ✅ | Matches source file |
| night | ✅ | ✅ | ✅ | Matches source file |
| pixyll | ✅ | ✅ | ✅ | Matches source file |
| whitey | ✅ | ✅ | ✅ | Matches source file |

In the first round, `night` body text color was darkened by Nota's default body text color. After mapping Typora's `html` / `body` /
`#write` and unprefixed selectors to `.editor-pane .editor-mount .ProseMirror`,
body text contrast and dark code blocks were restored.

## LaTeXTypora 2.1.4

| Theme | Import | Load | Window Switching | CSS Hash |
|---|---|---|---|---|
| latex | ✅ | ✅ | ✅ | Matches source file |
| latex-dark | ✅ | ✅ | ✅ | Matches source file |
| latex-dev-dark | ✅ | ✅ | ✅ | Matches source file |

This theme additionally covers nested `@import`:

```text
latex-dark.css
  -> latex.css
    -> latex_fonts/embedded-fonts.css
```

The import statements on disk were not rewritten. At load time, WOFF2 data URIs are retained with priority to avoid simultaneously inlining the larger
OTF fallback files.

Font loading was separately verified within WebKitGTK:

- `New Computer Modern`：loaded
- `New Computer Modern Sans`：loaded
- `New Computer Modern Mono`：loaded
- `pixyll`'s `Merriweather`: loaded
- `github`'s `Open Sans`: loaded
- `newsprint`'s `PT Serif`: loaded

The actual `font-family` of the body text also resolves to the preferred fonts declared by these themes, not to system fallback fonts.
After switching themes, the frontend actively calls `document.fonts.load()` to load all
`@font-face` families declared in the CSS, rather than waiting for lazy triggering on the first body text layout; after switching to the LaTeX theme, approximately 13ms
is sufficient to observe all the aforementioned fonts entering `loaded`.

## Screenshots

Screenshots are located at
[typora-themes](../../artifacts/showcase-2026-11-01/typora-themes)：

- `github.png`
- `newsprint.png`
- `night.png`
- `pixyll.png`
- `whitey.png`
- `latex.png`
- `latex-dark.png`
- `latex-dev-dark.png`

## Known Boundaries

Themes only control the body text. Typora's own shell controls, such as the file tree, megamenu, and quick open, do not override the Nota shell.
Third-party control styles that depend on Typora's unique editor DOM may also retain Nota's own control appearance; the compatibility paths for typography, colors,
fonts, headings, blockquotes, lists, tables, formulas, and code regions have already been connected.
