# Nota Theme Package Specification

Last synced: 2026-10-27

This specification references the core model of Typora custom themes:

- A theme has a stable id;
- A theme is one main CSS file and its own relative resources;
- Document styles are written around the body root `#write`;
- Before a theme is complete, it must be actually installed, switched, written with, and export-checked.

On this basis, Nota splits themes into two **non-overlapping** theme axes.

## 1. The Two Theme Axes

| Axis | User directory | Scope | Can modify shell | Can modify body |
|---|---|---|---|---|
| Document theme | `~/.config/nota/themes/document/` | Editing area and exported documents | No | Yes |
| Interface theme | `~/.config/nota/themes/ui/` | Menus, sidebar, buttons, tabs, status bar, interface fonts | Yes | Not responsible |

Switching the interface theme does not change the document theme, and switching the document theme does not change the interface.

## 2. Package Directory

New themes are recommended to use a self-contained directory:

```text
themes/document/
└── focus/
    ├── theme.css
    ├── assets/
    │   ├── background.png
    │   └── illustration.svg
    ├── fonts/
    │   └── editorial.woff2
    └── LICENSE.md
```

Interface themes have the same shape:

```text
themes/ui/
└── dusk/
    ├── theme.css
    ├── icons/
    └── fonts/
```

## 2.1 ZIP Import

"Import ZIP or CSS…" in Settings accepts the self-contained directory above, and also accepts the official release package's
`ui/<id>/…`、`ui-styles/<id>/…`、`document/<id>/…`、`themes/<id>/…`、
`themes/ui/<id>/…` and `themes/document/<id>/…`.
The same ZIP can contain both an interface theme and a document theme; an extra outermost directory layer is allowed.

Import preserves the theme's own `assets/`, fonts, and license files. When the directory name is the same as the main CSS name
(e.g. `ui/adwaita/adwaita.css`), it is normalized to `theme.css`. The interface theme id is based on the real
`[data-ui-style="<id>"]` in the CSS, so the file name inside the package can be
`breeze/plasma.css`, and after installation it still appears in the dropdown as `plasma`. When an official theme writes shared overrides for multiple built-in
styles, a directory name match takes priority; otherwise the most frequently occurring main scope is chosen; example selectors in CSS comments
do not participate in the decision. `document/dark/<name>.css` and
`themes/document/dark/<name>.css` in old document packages are merged with the light main file into `<name>-dark`.

ZIP path traversal, symbolic links, packages exceeding the size limit, and themes missing the main CSS are rejected.
Each theme is first written to a staging directory, then atomically replaces the same-named theme in the user directory; built-in read-only document themes are not overwritten.

### 2.2 Typora Native Themes

"Import Typora theme…" can directly select Typora's flat theme directory. Multiple
`*.css` in the root directory, relative `@import`, fonts, and images are copied as-is, without merging or renaming during import. The importer writes only
one `.nota-themes.json` to record the theme entry. A single CSS and a ZIP with the same layout also go through the same path.

At load time, the backend expands relative imports, inlines local resources, and preferentially preserves fonts' built-in WOFF2 data URIs.
The frontend's `#write`, `html`, `body`, and unprefixed selectors are stably mapped to
`.editor-pane .editor-mount .ProseMirror`. Typora's own file tree, megamenu, and other shell
selectors do not affect the Nota shell.

The theme id is the directory name:

- ASCII letters, digits, `-`, `_`;
- 1–64 characters;
- Path separators, dot-prefixed hidden directories, and empty ids are not allowed.

The main CSS accepts two fixed names:

1. `theme.css`, recommended;
2. `<id>.css`, compatible with Typora's layout where "the directory name is the same as the CSS name".

Flat `<id>.css` in the root directory is no longer accepted.

## 3. Document Themes

### 3.1 Body Root

The body root in the Nota editing area is equivalent to Typora's `#write`. Themes can write:

```css
#write {
  max-width: 46em;
  font-family: var(--font-doc);
  line-height: 1.8;
}

#write h1 {
  margin: 1.6em 0 0.65em;
}
```

During injection, Nota mechanically maps `#write` to:

```css
.editor-pane .ProseMirror
```

Therefore:

- `body` / `html` / `:root` are mapped to the editing area root;
- Bare `h1` / `p` / `blockquote` are scoped under `.editor-pane`;
- `@media` and `@supports` are also recursively scoped internally;
- `@font-face`, `@keyframes`, `@page` are preserved;
- `@import` and remote resource entries are removed.

Document themes cannot modify `.menubar`, `.sidebar`, `.plugin-dock`, `.statusbar`,
the settings window, or the about window.

### 3.2 Content That Must Be Considered

A complete document theme must at least check:

- Body text, headings H1–H6, bold, italic, strikethrough, highlight, superscript/subscript, underline;
- Ordered lists, unordered lists, task lists, blockquotes;
- Inline code, code blocks, code block toolbar, language selector;
- Tables, horizontal rules, links, footnotes;
- Images, videos, formulas, Mermaid diagrams;
- Find matches, current find item, selection, and spell-check squiggles;
- Printing and built-in HTML/PDF export.

Complete coverage does not require rewriting every selector. Unmodified parts should naturally inherit Nota's default variables;
write override rules only when the component structure is genuinely different.

### 3.3 Document Variables

It is recommended to define semantic variables first, then consume them:

```css
#write {
  --doc-bg: #faf7f0;
  --doc-fg: #25221e;
  --doc-muted: #6a6258;
  --doc-accent: #9a4f2c;
  --doc-border: #d4c8b8;
  --font-doc: "Noto Serif CJK SC", serif;
  --doc-font-size: 17px;
  --doc-line-height: 1.8;
}
```

Themes can define their own variables, but should not occupy interface theme variables, for example
`--sidebar-width`、`--toolbar-height`、`--font-ui`。

Text selection and table range selection use the same theme palette. Themes can provide:

```css
#write {
  --select-text-bg-color: #a6c8ff;
  --select-text-font-color: #161616;
  --selection-outline: #0f62fe;
}
```

`--selection-bg` and `--selection-ink` are also acceptable semantic aliases. The host reads the actual page background and computes contrast; when below 2.5:1 for fill, 4.5:1 for text, or 3:1 for stroke, it automatically derives safe colors from `--accent`. Do not hardcode all themes to black and white just to satisfy contrast.

Code gutters use separate semantic colors because code-block and source-mode
backgrounds may differ:

```css
#write {
  --code-block-line-number: #c6c6c6;
  --source-line-number: var(--fg-muted);
}
```

`--code-block-line-number` is evaluated against the code-block surface;
`--source-line-number` is evaluated against the document page. Themes with a
dark code block on a light page should set both instead of relying on
`--fg-faint`.

### 3.4 Dark Documents

A single-file theme can write:

```css
@media (prefers-color-scheme: dark) {
  #write {
    --doc-bg: #1f2226;
    --doc-fg: #ece8e1;
  }
}
```

Themes that need explicit pairing can still provide two ids, e.g. `paper` and `paper-dark`,
and specify the latter in Nota's dark theme settings.

## 4. Interface Themes

Interface themes cover the entire application shell. Every component selector must carry the theme id:

```css
[data-ui-style="dusk"] {
  --radius-sm: 3px;
  --radius: 4px;
  --control-height: 30px;
}

[data-ui-style="dusk"][data-ui-mode="light"] {
  --bg: #f5f2ec;
  --fg: #25221e;
  --accent: #8d5b3f;
  --accent-fg: #ffffff;
}

[data-ui-style="dusk"][data-ui-mode="dark"] {
  --bg: #24272b;
  --fg: #f0ede7;
  --accent: #d8a37b;
  --accent-fg: #22170f;
}
```

### 4.1 Mandatory Constraints

- Colors must go through semantic variables;
- Light and dark must either both be defined, or it must be explicitly stated that this is a single-color-scheme theme;
- Controls must have a visible keyboard focus;
- Disabled, hover, pressed, and persistently active states must be distinguishable;
- Themes must not rely on the program adding a `if theme = "..."` branch for them;
- Themes must not require disabling accessibility or disabling system text input.

### 4.2 Icons

Icon logical names are determined solely by components; themes only declare mappings:

```css
[data-ui-style="dusk"] {
  --icon-nota-close-symbolic: url("./icons/close.svg");
  --icon-nota-spellcheck-symbolic: url("./icons/spellcheck.svg");
}
```

Icon resource locations are not required to be named `icons/`:

```css
[data-ui-style="dusk"] {
  --icon-nota-document-save-symbolic: url("./shared/actions/save.svg");
}
```

Using `../` to share assets **inside the theme package directory** is allowed, but it must not escape the theme package root directory.

### 4.3 Editor Source Markers

Block-level source markers in the editor's left gutter also get their graphics from theme variables. Currently overridable items:

```css
[data-ui-style="dusk"] {
  --icon-nota-heading-1-symbolic: url("./icons/heading-1.svg");
  --icon-nota-heading-2-symbolic: url("./icons/heading-2.svg");
  --icon-nota-heading-3-symbolic: url("./icons/heading-3.svg");
  --nota-source-quote-icon: url("./icons/source-quote.svg");
  --nota-source-bullet-icon: url("./icons/source-bullet.svg");
  --nota-source-code-icon: url("./icons/source-code.svg");
}
```

`--icon-nota-heading-*` for the H1–H3 buttons in the formatting toolbar; `--nota-source-*` for
the left-side markers of blockquotes, unordered lists, and code fences. Graphics take only the shape; color is provided by
`--fg-faint` or the button's `currentColor`. The program uniformly places source markers directly to the left of the block and
vertically centered; themes must not require the program to recognize their own id to adjust position.

### 4.4 Dropdown Select Boxes

Dropdown select boxes on settings pages are self-drawn comboboxes and no longer use native `<select>`. Both the collapsed state and
the expanded list are controlled by interface theme CSS:

```css
[data-ui-style="dusk"] {
  --select-bg: var(--bg);
  --select-bg-hover: var(--bg-hover);
  --select-fg: var(--fg);
  --select-border: var(--border);
  --select-popup-bg: var(--bg-raised);
  --select-popup-fg: var(--fg);
  --select-popup-border: var(--border);
  --select-option-hover-bg: var(--bg-hover);
  --select-option-active-bg: var(--bg-active);
  --select-option-selected-bg: var(--accent);
  --select-option-selected-fg: var(--accent-fg);
}
```

When structural dimensions need to be changed, the following component selectors can be overridden; each must carry the theme id:

```css
[data-ui-style="dusk"] .stg-select-trigger {
  border-radius: 0;
}

[data-ui-style="dusk"] .stg-select-popup {
  border-radius: 0;
  padding: 2px;
}

[data-ui-style="dusk"] .stg-select-option {
  min-height: 30px;
  padding-inline: 10px;
}
```

`data-active="true"` is the item currently hovered by mouse or keyboard; `aria-selected="true"` is the already
selected value. The popup is portaled to `body`, but is still under the `[data-ui-style]` root node, so
theme variables and selectors with theme ids both take effect.

## 5. Fonts

Fonts use CSS-relative addresses:

```css
@font-face {
  font-family: "Theme Serif";
  src: url("./fonts/editorial.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
}
```

Requirements:

- When distributing fonts with a theme, provide the complete license within the same package;
- Do not use fonts of unknown origin;
- Do not make proprietary fonts a required prerequisite for `local()`;
- There must be a reasonable fallback when the preferred font is missing;
- Font files should preferentially use WOFF2;
- Do not load fonts over the network.

## 6. Resources and Security

Before injecting a theme, the host inlines relative `url()` as data URIs, because `asset:` is unreliable for
WebKitGTK font CORS.

Current limits:

- A single theme CSS file is at most 2 MiB;
- A single inlined resource is at most 32 MiB;
- The total inlined resources for one CSS file are at most 48 MiB;
- Symbolic links do not enter theme discovery, and escaping the theme package via canonical path is not allowed;
- External HTTP/HTTPS URLs, absolute paths, and unknown protocols are preserved as-is, but are not downloaded on behalf of the theme.

Themes must not contain scripts, executables, or HTML injection entry points.

## 7. Typora Comparison Table

| Typora syntax | Nota handling |
|---|---|
| `body` / `#write` | Mapped to the editing area body root |
| `#write h1` | Mapped to headings in the body |
| `@font-face` | Supported, resources restricted to within the theme package |
| `@media print` | Supported, export also uses the document theme |
| `pre.md-fences` | Needs to be rewritten as Nota's code block structure selectors |
| `.md-task-list-item` | Needs to be rewritten as Nota's task list structure |
| `base.user.css` | No global bypass is provided; themes must be self-contained and explicitly selected |
| Typora native sidebar/menu themes | Not part of document themes; Nota uses separate interface themes |

Nota does not promise to directly load all component rules of arbitrary Typora themes. What is compatible is:

- Theme package layout;
- CSS and font resource approach;
- `#write` document root;
- Body typography and print model.

## 8. Release Checklist

Document themes:

- Actually open a document containing all block types;
- Check the edit and source modes;
- Check find highlights, selection, and spell-check squiggles;
- Export HTML and PDF;
- No unreadable text after switching between light/dark;
- Fonts and images can all be resolved from within the theme package.

Interface themes:

- Check menus, submenus, toolbar, sidebar, plugin bar, status bar, settings, and about window;
- Check mouse, keyboard, disabled, pressed, and persistently active states;
- Check light and dark;
- Check 100%, common zoom levels, and high DPI;
- Check that it falls back to the built-in theme on load failure instead of showing a white screen.

## 9. Relationship with the Old Specification

- Themes only accept self-contained directory packages;
- Document themes are still strictly scoped by `doc-theme.ts`;
- Interface themes are still injected as-is, but all selectors must carry the theme id;
- Themes must not require modifying the main program source code;
- Complete visual recreations such as CDE also follow this specification, without adding theme branches to the Rust binary.
