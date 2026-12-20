# Typora Theme Compatibility Test: LaTeXTypora 2.1.4

Last synced: 2026-11-04

Test theme:

- Project: `shamsghi/LatexTypora`
- Version: `v2.1.4`
- Theme entry: `latex.css`
- Font entry: `latex_fonts/embedded-fonts.css`
- Theme license: Apache-2.0

Third-party themes are used only for local compatibility testing and do not enter the Nota repository or installation package.

## Test package

Theme collection directory after Nota installation:

```text
themes/typora-latextypora-214/
├── latex.css
├── latex-dark.css
├── latex_fonts/
├── .nota-themes.json
└── LICENSE
```

Source CSS and assets retain their original bytes and are not merged. `@import` is expanded only when loading the theme; fonts and images are inlined at
the same stage; `.nota-themes.json` registers only the root CSS entry.

## Mapped

| Typora | Nota |
|---|---|
| `#write` | `.editor-pane .ProseMirror` |
| `#write h1` | Body heading rules |
| `html` / `body` / `:root` | Editor root |
| `pre.md-fences` | Compatibility class on code block `pre` |
| `pre.md-fences .CodeMirror-*` | CodeMirror inside code blocks |
| `ul.task-list` | Lists containing task items |
| `li.task-list-item` | `li[data-item-type="task"]` |
| `li.task-list-item.task-list-done` | `li[data-checked="true"]` |
| `.md-math-block` / `.mathjax-block` | `.nota-math-block` |
| `.md-inline-math` | `.nota-math-inline` |
| `.md-diagram-panel` | `.nota-diagram` |
| `thead` / `thead > tr` | `tr[data-is-header]` |
| `.md-table-wrap` | ProseMirror `.tableWrapper` |
| `li.md-task-list-item` | `li[data-item-type="task"]` |
| `.md-alert` and its suffixes | `.nota-github-alert` and corresponding suffixes |
| `.md-htmlblock` | `.nota-html-block` |
| `.md-rawblock-container` | `.nota-html-render` |
| `#write.first-line-indent` | Behavioral alias of `#write`; structure still lands on the Nota body root |
| `figure:has(> table)` / `figure > table` | ProseMirror `.tableWrapper` |
| Typora `--bg-color` / `--text-color` | Nota `--doc-bg` / `--doc-fg` / `--fg` |
| Typora `--code-bg-color` / `--syntax-*-color` | Nota `--bg-subtle` / `--code-*` |
| Typora `--font-family` / `--monospace` | Nota `--font-doc` / `--font-mono` |
| Typora CodeMirror `.cm-*` | Nota Prism `.token.*` |
| `@font-face` | Supported; relative fonts and images are inlined at load time, WOFF2 preferred |
| `@import` | Supports local relative imports, recursively expanded at runtime; missing optional imports are ignored per browser semantics |
| `*.user.css` | Retained as a Typora user bypass override, not listed as an independent topic |
| `@media print` | Supported; export also follows the document theme |

## 2026-11-01 Typography and Font Comparison

Using the same document containing headings, bold, italics, code blocks, quotes, lists, tables, inline formulas, and block formulas,
load the currently installed Typora `latex.css` and Nota's built-in
`src/styles/themes/latex.css` respectively. What the Nota side absorbs is the verifiable typographic scale, not a copy of
Typora's application shell or the entire CSS:

- The body text block is changed from filling the editing area to `32em` centered;
- h1 is changed from 1.7em/700 to 1.55em/400, while h2–h6 remain bold;
- Paragraphs use a 1.55em first-line indent and are justified;
- quote removes the gray background and left border, keeping only 2.5em left and right indentation;
- Tables are changed to natural width and centered, keeping only the booktabs top, header, and bottom rules;
- Code blocks use a warm white background, 2px small rounded corners, and the original CM Unicode `cmuntt.ttf`
(`CMU Typewriter Text`); inline code is also changed to a warm white background;
- Links are changed to a `hyperref`-style ultramarine blue.

When checked in an open window, heading levels, body width, quotes, lists, code blocks, tables, inline formulas, and block formulas
are all normal; the Nota shell is unaffected. When LaTeXTypora is imported directly, the New Computer
Modern body font carried by the theme is loaded, and the body uses a serif font instead of the system sans-serif fallback.

## Test Results

In an isolated configuration, Nota `0.8.1-beta` development build, open a document containing headings, paragraphs, bold, italics,
inline code, links, quotes, lists, fenced code, tables, and block formulas:

- The theme is successfully discovered and selected;
- The body paper, heading levels, quote indentation, list, and table rules take effect;
- The theme font face is recognized, and the body is displayed in a LaTeX-style serif;
- Code block rules take effect after the structural class mapping;
- Formulas remain editable and inherit the theme's body typography;
- The shell, menus, and sidebar are not polluted by the document theme.

## 2026-11-02 Color and Font Size Fixes

The previous version only mapped selectors and did not map Typora's variable names. Under the dark interface, the theme's own white
`--bg-color` cannot become the `--doc-bg` that Mermaid uses to determine whether the paper is light or dark, and code block syntax colors also inherit
the dark color scheme of the Nota interface theme; the imported theme's `html { font-size: 11pt }` also overrides
"Appearance → Custom Font Size".

Now, at runtime, a variable bridge layer is added within the document scope:

- Paper and text: `--bg-color` / `--text-color` → `--doc-bg` / `--doc-fg`;
- Code surface: `--code-bg-color` → `--bg-subtle`;
- Syntax colors: `--syntax-*-color` → `--code-*`;
- Fonts: `--font-family` / `--monospace` → `--font-doc` / `--font-mono`;
- Math font: `--math-font` → `--font-math` only when the theme explicitly declares it; otherwise Nota keeps the default MathJax SVG output;
- `.cm-*` token selectors are mapped to Nota's `.token.*`;
- A custom editor font size explicitly takes over the base font size of `.editor-pane`, while the automatic setting still lets the theme decide.

Bridge rules are generated only when the source CSS actually declares Typora variables, and they remain scoped within `.editor-pane`,
so they do not affect the application shell or Nota's built-in themes.

## Known Differences

- Typora's source mode, sidebar, megamenu, and quick-open belong to the Typora application shell; Nota
document themes do not receive these rules, and the corresponding appearance is handled by the interface theme.
- Typora's `#write.first-line-indent` is an auxiliary class written by the application; Nota does not have this state,
so conditional rules related to first-line indentation are not triggered automatically.
- Typora's internal NodeView private structures such as `.md-htmlblock`, `.md-rawblock-*`, and `.typora-export`
are not implemented with exactly the same names. The corresponding rules are retained with scoping, but matches are not guaranteed.
- The Mermaid-specific DOM of Typora themes differs from Nota's Mermaid container; chart colors should be supplemented with rules according to
the mapped `.nota-diagram` structure.
- Typora-exclusive editor DOM and shell controls can still only match mapped semantic structures.
- A Typora document theme may define a fixed `#write` measure (LaTeXTypora uses
  `32em` content plus `4em` padding on each side). Nota applies that rule to
  the ProseMirror column, so the column moves with the editor layout but its
  line width stays fixed while the available editor width exceeds the theme
  measure. This is theme geometry, not a sidebar layout failure; the separate
  `themes/ui/typora` interface theme only supplies shell variables and does
  not lock the editor layout.

## Conclusion

This theme can run directly as a Nota document theme package, and the main typography and bundled font effects are usable. The compatibility target is
**Typora's document root, body semantics, and resource model**, not Typora's entire application-private DOM.

## 2026-11-04 Structural Compatibility Reinforcement

Following Textus's low-rewrite strategy, the newly added compatibility rules still only perform stable structural name mapping and do not branch by theme name:

- GFM header rows are within `<tbody>` and use `data-is-header`; `thead` in imported themes is, before scoping,
rewritten to this attribute, fixing the issue where header rules such as booktabs do not match;
- `.md-inline-math`、`.md-table-wrap`、`.md-task-list-item`、`.md-alert*`、
`.md-htmlblock` and `.md-rawblock-container` are mapped to Nota's existing formula, table wrapper,
task list, GitHub Alert, and HTML block structures;
- The `#write.first-line-indent` and `figure` table wrappers in Typora HTML export and
the `md-fences-with-lineno` / `md-fences-adv-panel` structures have also been included in compatibility;
- Body block alignment in Typora themes appends a `text-align: start` fallback: headings specified by themes, such as level-one headings,
continue to be centered, while paragraphs, list items, blockquotes, and table cells are not mistakenly centered;
- `.ProseMirror` is explicitly `width: 100%` as a flex child. Otherwise, the `#write { margin: 0 auto; max-width: … }` common in Typora themes
would cause the body root to shrink to its content, and in an empty document the
cursor would land in the center of the window; now the theme can still center the content column, but paragraphs start from the left edge of the column;
- Typora's `.md-diagram-panel` often centers the entire block of content. Nota preserves centering for rendered previews,
but the `.nota-source-surface` source surfaces of code, LaTeX, Mermaid, and HTML are uniformly
forced to left alignment;
- These mappings are executed first and then uniformly collected into `.editor-pane` by `doc-theme.ts`, so Typora's
application shell rules do not leak into the Nota UI.

## 2026-12-20 Code Surface and Math Font Corrections

- Imported Typora themes may paint both `pre.md-fences` and `.cm-s-inner`.
  Nota now forces the inner CodeMirror editor, scroller, content, and gutter
  backgrounds transparent so only the outer fence owns the code surface.
- The Typora language panel maps to `.nota-code-lang-wrap`, while its nested
  `.ty-cm-lang-input` maps to `.nota-code-lang-input`. Theme border, background,
  padding, and font rules therefore style the actual input once instead of
  drawing nested boxes on both the wrapper and input.
- A Typora theme that does not declare `--math-font` no longer receives
  `--monospace` as `--font-math`. This removes accidental monospaced math while
  retaining explicit custom math fonts from themes such as IBM Documentation.
- Focused code-block selection uses CodeMirror's full-line selection layer;
  unfocused CodeMirror surfaces restore native selection so whole-document and
  reverse drag selection still cross code blocks.
