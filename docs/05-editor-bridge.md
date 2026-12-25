# 05 — Editor Bridge: Milkdown Assembly, Bidirectional Channels, and Outline

> Last synced: 2026-12-06

> **2026-12-23 Force Focus removal:** the Force Focus account, alarm window,
> settings page, IPC commands, events, status-bar meter and summary dialog were
> temporarily removed. Historical references below are retained as design
> history unless explicitly marked current.

This document covers **the editor half**: why the ProseMirror family, what `src/editor/create.ts` actually installs,
**the three editing modes** (WYSIWYG / source / split, see §3.1 and §2.5), where the boundary between React and the editor is drawn,
the direction and debouncing of the two frontend↔backend channels, and the error margin of the `src/ui/outline.ts` heuristic.

⚠️ Read `docs/03-data-structures.md` §Where the Truth Is first — every channel in this document is built on
"**the frontend is the single source of truth for text, the backend is a 300ms-debounced mirror**".

---

## 1. Why the ProseMirror family (Milkdown)

**Not** "textarea + highlight decorations" — the semantics of the editor area is a **document tree**, not a "styled text buffer".

On a document tree these are first-class nodes; on a text buffer you have to approximate them layer by layer with text offsets, and every edit may
compute them wrong:

- Dragging table column widths; sizing images;
- The nesting levels of nested lists;
- Footnote references;
- Task item checkboxes.

Those seemingly "trivial" features **are exactly where the text-buffer approach fails first**.

Milkdown was chosen as the concrete form of the document tree because underneath it is **bare ProseMirror**: when some node in the future needs to
sink down to PM primitives (custom schema, custom plugin), that path stays open. `create.ts` deliberately adds
no project-specific wrapper — it exposes only five methods externally (§4).

⚠️ Contrast with Folio: Folio's editor area is `contenteditable` inside WebKitGTK 6 (the host is the truth);
Nota is a **ProseMirror document tree inside WebKitGTK 4.1** (the frontend is the truth). The two conclusions cannot be copied from one to the other.

---

## 2. What is installed and what is deliberately not

Everything is assembled on the `Editor.make().use(…)` chain in `src/editor/create.ts::createEditor()`.
⚠️ **Since 2026-10-07 that chain has moved to `src/editor/assemble.ts`** (item 89; `create.ts` **1006 → 502 lines**):
the external name is still `createEditor`, but the "install everything in one go" section (`.config()` + the entire `.use()` chain,
ctx initial values, serializers, input rules, NodeViews) now lives in `assemble.ts::装配()` and takes **a single parameter object**.
⚠️ **Order is semantics** (`$inputRule` first match wins, the order of schema registration vs. parse converters, `handlePaste` queries in plugin order) —
nothing was changed during the move; read that comment through before changing the order. The table in this section and the line numbers below **are still read against the same chain**, only the file it lands in has changed.

⚠️ **Same day, 2026-10-07**: `source.ts` **1048 → 637 lines** — the "a command lands on text" block moved to
`src/editor/source-commands.ts` (externally only the name `applyCommand`; **it does not import `source.ts` at all**,
the dependency goes the other way, otherwise it would be a cycle).

### 2.1 What is installed

| Source | Name | What it does |
|---|---|---|
| `@milkdown/kit/core` | `rootCtx` / `defaultValueCtx` / `editorViewCtx` / `serializerCtx` / `parserCtx` | Only uses ctx keys, to set the mount point and initial text in `.config()`, and to get the serializer/parser from the handle |
| `@milkdown/kit/preset/commonmark` | `commonmark` | CommonMark nodes and marks (headings, lists, blockquotes, code blocks…). ⚠️ Since 2026-09-26 it is **not installed as a whole package**: `commonmark` is a **flat array** (the `[schema, inputRules, markInputRules, commands, keymap, plugins].flat()` line in `lib/index.js`), so `create.ts` uses `.filter()` to **remove the single `wrapInHeadingInputRule`** ("typing `# ` instantly turns into a heading"), rationale in §4.9 |
| `@milkdown/kit/preset/gfm` | `gfm` | GFM extensions: tables, strikethrough, task items, autolinks |
| `./gfm-table` (**this repo**) | `gfmTable` | Normalize GFM tables before ProseMirror conversion. The header width controls each body row: short rows are padded with empty cells, long rows are truncated, and header-only tables remain valid. |
| `./code-block-meta` (**this repo**) | `codeBlockSchemaWithMeta` | Extend the code-block schema with the complete fence info string. The selector language stays in `language`, while the remaining `meta` value round-trips through Markdown and exported HTML. |
| `@milkdown/kit/plugin/history` | `history` | **Undo stack**. `App.tsx` does not bind Ctrl+Z; undo is handled entirely by its own keyboard handling |
| `@milkdown/kit/plugin/listener` | `listener` + `listenerCtx` | Hook point for the document-change callback (§5.1) |
| `@milkdown/kit/plugin/cursor` | `cursor` | **Drop indicator line + gap cursor** (`dropCursorConfig` / `gap-cursor`), not a "cursor style" |
| `./blink-caret` (**this repo**) | Shared Nota caret for ProseMirror | A `.nota-blink-caret` overlay lives on `document.body`, outside the editor DOM, and is shared with CodeMirror. It covers ordinary text, headings, inline syntax and formula boundaries, remains active during IME composition at the measured preedit endpoint, and follows sidebar, dock, viewport and font layout changes. Inner inputs and formula source controls own their native caret. Installed only on editable instances. |
| `@milkdown/kit/plugin/clipboard` | `clipboard` | Clipboard serialization/deserialization |
| `@milkdown/kit/plugin/indent` | `indent` | Keyboard shortcut for Tab/space indentation in lists (`indentConfig` can configure `type` / `size`, **not configured**, uses defaults) |
| `editor/trailing-line.ts` | `trailingLinePlugin` | Keeps exactly one editable empty final paragraph when the last block is non-empty, without adding it to undo history or Markdown output |
| `./instant-render` (**this repo**) | `instantRender` | Fades the Markdown markers of the block containing the cursor (`##`/`>`/`-`/fence) on the left side of the block. **This is the earliest ProseMirror plugin written in-house in this repo** (since 2026-09-24 the family has grown with `find` and `writing-modes`, see below) |
| `./task-list` (**this repo**) | `taskList` | Task item checkbox: draws the box + clicking it checks it + **a new item created by pressing Enter does not inherit the check**. ⚠️ **Does not change the schema** — the DOM hook (`data-checked`) is something `preset-gfm` already provides. Export converts these editor-only markers into disabled semantic `<input type="checkbox">` elements. |
| `./code-block` (**this repo**) | `codeBlockView` | The two widgets of the code block: the "copy / collapse" at the bottom-right **inside** the block, plus the language dropdown on the right **outside the block's bottom border**. ⚠️ Uses `$view` (NodeView), **the first in the whole repo** (since 2026-09-26 the family also includes `diagram-view.ts`) — what it adds are genuinely interactive elements, which read-only decorations like `Decoration` cannot do. ⚠️ In the DOM the two widgets are two **sibling child nodes** of `pre` (`.nota-code-bar` and `.nota-code-lang-wrap`), neither entering contentDOM; `stopEvent` / `ignoreMutation` use a single `inChrome` to **wrap both** (after the language box moved out of the bar on 2026-09-25, checking only the bar would treat clicking the dropdown as "clicked the editor area"). ⚠️ That control **is wrapped in a `span` layer** (`.nota-code-lang-wrap`) — it is the **anchor** for the arrow and the popup; the arrow is drawn on the wrapper, not on the control itself. <br>⚠️ **The control was switched from `<select>` to `<button>` on 2026-09-25**, because the native popup cannot hold icons (`<option>` can only hold plain text); the dropdown popup is now **self-drawn** by `editor/lang-picker.ts`, mounted on `document.body` and **not in the editor DOM**, so PM's `stopEvent` / `ignoreMutation` cannot see it, and `inChrome` no longer needs extending. ⚠️ Two obligations in exchange: ① `destroy()` must `销毁()` (nobody else closes the popup for it); ② the "current language" passed to it must read a **live node reference**, not close over `initialNode` — otherwise the closed box reverts to the old language (observed 2026-09-25). The icon half is in `editor/lang-icon.ts`. <br>📌 **2026-10-06 (item 101): this cell gained another layer — the text inside the code block is now edited by CodeMirror** (`editor/code-block-cm.ts`). So the criterion for `stopEvent` / `ignoreMutation` is relaxed from "three widgets" to **the entire `pre` subtree** (`inChrome` is no longer sufficient), and an additional `setSelection` hands keyboard-entered cursors to CM; `destroy()` must also destroy CM along with it. Full picture in **§4.24** |
| `./find` (**this repo**) | `查找插件` | Highlighting and selection for **find/replace** (`docs/07` item 4). ⚠️ **Read-only observer**: matches go through `Decoration.inline`, commands go through transaction metadata, **never modifies the document** |
| `./overtype` (**this repo**) | `覆写插件` | **Overwrite mode** (added 2026-10-16, friend list item 12 "INSERT key does not work"): `Insert` toggles it; when on, typing a character replaces the one to the right. ⚠️ **The toggle lives in plugin state** (`PluginKey<boolean>`), **does not enter the document, does not enter the undo stack** — so it pairs with `command-state.ts::签名` (see §4.27). ⚠️ Installed only on editable instances |
| `./writing-modes` (**this repo**) | `写作模式插件` | **Focus mode** (dims sibling blocks) + **typewriter mode** (scrolls the cursor line to the center). Likewise read-only: decorations + metadata, not in the undo stack. ⚠️ **The shell half of focus is not in the editor** (the five bars — menu bar/sidebar/plugin bar/tab bar/status bar — are handled by `ui/useImmersive.ts` + `app.css`), see §4.4 |
| `./lax-heading` (**this repo**) | `不转义行首井号` | **The serialization half** (installed in both modes): does not add a backslash to the leading hash the user typed. ⚠️ **The display-layer half (`宽松标题显示`) was removed on 2026-09-26** — in non-strict mode `#你好` is just ordinary body text; font size, line height, and position all stay unchanged (the user reported it twice in a row, the last sentence being "the `#` that should be an identifier must not change position or size"). See §2.1c |
| `@milkdown/kit/utils` | `replaceAll` | Whole-document replacement used by `setMarkdown` (§6) |
| `@milkdown/plugin-prism` | `prism` | Code block highlighting |
| `@milkdown/plugin-math` | `math` | Math formulas (KaTeX): nodes are `math_inline` / `math_block`. ⚠️ **This package has no NodeView at all** (`toDOM` only hands the source to `katex.render` to render), and the **source of the two nodes is not in the same place** — `math_inline` is in **the node's content**, `math_block` is in **`attrs.value`**. ⚠️ **Not fixing it means "typed characters are silently dropped"** (shown on screen, but `toMarkdown` hands out empty). The view is supplied by this repo's `./math-view` (§4.6b) |
| `./diagram-node` (**this repo**) | `diagram` | ```mermaid 围栏 → `diagram` 节点，并把手动选成 `mermaid` 的代码块也转成同一个节点。上游 `@milkdown/plugin-diagram` 已退役：它不画图，却会把整包 Mermaid 静态拖进首屏。节点源码仍只存 `attrs.value` |
| `./heading-on-enter` (**this repo**) | `标题回车成块` | **Headings "become a block only on Enter"**: `##` itself is first literal text; once a space appears the prefix turns semi-transparent and the body is provisionally bolded; after Enter turns it into a block the hashes disappear entirely. See §4.9 and §4.9c |
| `./table-input` (**this repo**) | `表格输入规则` / `表格输入` | Typing a header row + separator row → Enter consumes it into a real table (previously only insertable via the menu). ⚠️ Both it and `heading-on-enter` handle "Enter", so each side's guard has an entry that steps around the other's territory |
| `./table-tab` (**this repo**) | `表格Tab` | **`Tab` / `Shift+Tab` in tables** (2026-10-04, `docs/07` item 55 ②③): ⚠️ Upstream `preset-gfm`'s `tableKeymap` **already binds these two keys**; this entry only covers the two situations where it **gives up** — **last cell `Tab`** (add a row below, cursor into the first cell of the new row) and **first cell `Shift+Tab`** (**swallow this key**: otherwise focus silently flies out of the editor and subsequent typing lands elsewhere). ⚠️ Outside tables everything passes through (`Tab` indents as usual). ⚠️ Ordered **after** `配对处理` and **before** `indent` — see §4.21 |
| `./diagram-view` (**this repo**) | `diagramView` | NodeView for diagram blocks: CodeMirror source editor on top, independent render area below. CM's undo/redo is forwarded to ProseMirror, paste events are received by CM itself; `mindmap` derives a soft same-hue palette from `--accent`, and Mermaid is still loaded dynamically only when actually rendering |
| `./math-view` (**this repo**) | `mathView` + `公式当前` | Views for the two math nodes: click to edit in place (semi-transparent `$` / `$$` marks the input position). ⚠️ **The third `$view`**, and **the only one whose `.use()` takes an array** (two lines: `公式当前` handles "which block is current", `mathView` handles how to draw). See §4.6b |
| `./video-view` (**this repo**) | `视频视图` | **Renders as a player when the address in image syntax points to a video** (2026-09-28): `![](a.mp4)` is no longer a broken icon. ⚠️ **The fourth `$view`** (the first three being `code-block.ts` / `diagram-view.ts` / `math-view.ts`); the criterion looks only at the **address suffix** and reuses `editor/file-kind.ts`'s `后缀()`. ⚠️ It **does not change the schema**: the source and the save path are untouched byte for byte. ⚠️ The sizing CSS also has a copy in the **document theme** (export strips the `nota-` class name), see §4.8c |
| `./math-input` (**this repo**) | `公式输入` (two input rules) + `公式块回车` (one `$prose` key hook) | **Typing rules for formulas** (`:use()` takes an array, two entries): typing `$$x$$` or `$x$` instantly becomes a `math_inline`. ⚠️ Replaces `@milkdown/plugin-math`'s `mathInlineInputRule` — it **cannot recognize `$$…$$`**; by the time the user types `A$$bb$` the tail already matches, and by the time they add the final `$` it is already another piece of text; so `create.ts` **removes the upstream one by reference `.filter()`** (same technique as the heading one). ⚠️ **On 2026-10-04 the second one was also removed**: upstream `mathBlockInputRule` (`/^\$\$\s$/`) is "`$$` + **a single space**" instantly creating an **empty** formula block — its own comment says "press **enter**", the implementation does not match the comment (this is exactly what the user pointed at with a Typora screenshot). Now "create block" is back to **Enter** (`公式块回车`, criterion in §4.6c). See §4.6c |
| `./math-delim` (**this repo**) | `标美元数` + `行内公式规格` + (the one in `create.ts`'s `.config()`) `inlineMath` handler + (**since 2026-10-04**) `不转义美元` (wrapping `handlers.text`) | **Inline formulas use however many `$`, saved back exactly as written** (2026-09-27): type however many, save however many (a decision made by the user, see the ⚠️⚠️ entry in §4.6c). ⚠️ **All three parts are indispensable; missing any one silently fails**: the parse pass has a `$remark` annotation plugin (counts the leading `$` by **source offset** → mdast's `data`), the `math_inline` spec **adds one `dollars` attribute** + two `runner` carry it, and serialization **picks the existing upstream handler** based on this count (`mathToMarkdown({singleDollarTextMath:false})`). ⚠️ ⛔ **Do not use `mathInlineSchema.extendSchema` to modify that spec** — `@milkdown/plugin-math@7.5.9` embeds its own copy of `@milkdown/utils@7.5.9`, and that `extendSchema` **moves the node to the end of `nodesCtx`** (only the top-level copy replaces in place), so the top-level `$nodeSchema` is used here. ⚠️ Cost: `math_inline` now **has** `attrs`. ⚠️ **The fourth part added on 2026-10-04**: upstream adds a backslash to **every `$` in body text** (`价格 100$ 起` ⇒ `价格 100\$ 起`), and `不转义美元` puts it back — criterion and cost in §4.17 ⑥. ⚠️ **The fifth part `收严公式` added on 2026-10-04: added and reverted the same day** (decided by the user). That entry's criterion was "**a `$…$` whose value is immediately followed by a space is not a formula**" (following Typora), the criterion function was called `值挨着空白`, shared by both the parse and typing sides. The revert process and cost are in §4.17 ⑦ — behavior **returns to the upstream default**: **any `$…$` is a formula**. The criterion is in `tests/math-delim.test.ts` (**47 entries**, the ninth group records "still counts as a formula after the revert"; `tests/math-input.test.ts` also has a group with the same standard) |
| `./math-commands` (**this repo**) | None (not a plugin, but **a table and three pure functions**) | **Candidate table and criteria for LaTeX commands** (2026-10-04, the user's third request "add LaTeX command completion"): `建命令表(有physics)` yields candidates / `找当场(源, 光标)` recognizes the half-command the cursor is on (including the parity criterion for "how many backslashes precede it") / `挑候选(表, 词, 上限)` **does only case-insensitive prefix matching** (no fuzzy matching) / `套用(源, 光标, 当场, 条)` yields "what the source box should be replaced with". ⚠️ The table is **hand-written** (the `\frac` column + 10 `常用` entries); the 216 physics entries **are derived from KaTeX's macro table** (argument count taken as the **maximum index** of `#n`). ⚠️ **`\div` has the same name in two places** (the division sign in the hand-written table vs. the divergence in KaTeX physics); when physics is present **the latter overrides the former** — a deliberate cost of "one fewer suggestion", see §4.6d |
| `./math-suggest` (**this repo**) | None (not a plugin, but **the DOM tree of the popup**) | **Command candidate popup** (2026-10-04): creates elements, updates content as you type, ↑↓ to select, Enter/Tab to accept, clicking an entry also accepts, Escape only closes the popup. ⚠️ **Mounted inside the formula's own NodeView tree**, absolutely positioned — unlike `lang-picker.ts` which mounts on `document.body` (rationale in §4.6d: gets theme variables for free, no need to compute screen coordinates, **runs under fake DOM**). ⚠️ This layer **does not touch the document**: the computed new source is handed back to `math-view.ts` via `收下后`, and writing back still goes through that single entry point |
| `./mark-hint` (**this repo**) | `markHint` | **Literal hints for all inline marks**: when the cursor enters bold, italic, inline code, strikethrough, highlight, superscript, subscript, or underline, show the real left/right source symbols on both sides. ⚠️ Uses `notaSyntax` atom nodes with document positions, `marks:""`, and participates in backtracking pair detection; differing left/right symbols are also supported. Installed only on editable instances. See §4.11 |

| `./fence-lang` (**this repo**) | `围栏语言补全` | Typing three or more backticks followed by a language prefix opens completion: `mat` shows `math` / `mathematica` / `matlab`; arrows, Enter/Tab/Space, click, Escape and outside-click close are all in the same plugin. Confirmation keeps the paragraph unchanged until one transaction replaces it with `code_block` |
| `./atom-space` (**this repo**) | `原子后的空格` (**wraps a `handlers.text`, not the `.use()` chain**) | A space typed after an **inline atom node** (formula, image, hard break) is turned back into a normal space — WebKit inserts **U+00A0** there. ⚠️ Mounted in `create.ts`'s `.config()`, **on the same `handlers.text` as** `不转义行首井号`. ⚠️ **Cannot intercept inside the editor** (that space would be lost), **nor mount on `$remark`** (the converter is never called); both failed versions in §4.11 |

⚠️ **The inline feel baseline changed to Typedown on 2026-11-02**: cursor, tokens, input, and deletion are all interpreted by in-block
Markdown source character offsets, handled by the same controller. Nota
still uses the ProseMirror document tree, but `mark-hint.ts` / `mark-hint-source.ts` /
`inline-edit.ts` have centralized visible delimiters, source serialization, and boundary operations into the same layer; new behaviors are first pinned down with
this layer of pure functions and browser E2E, no longer writing a special case for each individual mark.
Inactive delimiters are not deleted from the document tree; like Typedown's `.ag-hide` tokens, they are
`nota-syntax-hidden` becomes a zero-width node. This way, before and after the closing group there are still two distinguishable source positions,
and only then, when shifting left from the following body text, will it not jump directly into the bold body text.
Delimiter input synchronously recomputes the current paragraph, without waiting for a timer. Auto-pairing is off by default; when off, it strictly inserts the one character the user
pressed, and only when on does it add closing delimiters according to Typedown's threshold, skip over existing closing delimiters, and delete empty pairs as a whole.

⚠️ Except for that one listener callback, **none of these plugins do any configuration override** (in `.config()` only
`rootCtx` / `defaultValueCtx` / `listenerCtx` are set). So their behavior is entirely determined by the upstream version,
and this screen is the most likely to change when upgrading Milkdown.

### Nota Core host adapter

Since 2026-12-13 the editor can be compiled and consumed as
`@nota-md/core`. `CreateOptions.host` supplies the few services that cannot live
inside a browser-only engine: translation, debug output, spell-check requests,
local image data URLs and exported theme CSS scoping.

Nota passes the Tauri implementation from `bridge/nota-core-host.ts`. The
Electron probe passes browser-native implementations.
The editor modules no longer import the application bridge or i18n store, and
the architecture audit rejects regressions.

The theme-scoping host accepts an `editor` or `export` surface. The editor
surface rewrites Typora selectors into the live ProseMirror DOM while excluding
export-only `.typora-export` rules. The export surface maps those rules into
the exported document, includes the Typora semantic-variable bridge, and emits
Typora-compatible `typora-export`, `typora-export-content`, and print marker
classes. Both surfaces preserve repeated `#write` specificity on a single root,
translate CodeMirror 5 containers and token classes to CodeMirror 6/Prism, and
map TOC, language picker, alert, HTML-block, diagram and footnote structures.

The application plugin manager remains outside Core. Lua execution, manifests,
signatures, trust, permissions and plugin updates are host responsibilities.

⚠️ **`instantRender` is an example of drawing things onto the editing area "changing only the display, not the document."** It goes through ProseMirror's `Decoration`—**this is a hard constraint, not a choice**:
things that directly `appendChild` will be wiped out when ProseMirror redraws. In the future, any requirement to "add a badge/
background/overlay to some node" should follow the same path. ⚠️ And **use only `Decoration.node`, not `Decoration.widget`**
(the placement of widgets on block boundaries is uncontrollable, and problems have occurred; see the section on `docs/02` and `docs/07` §4).

### 2.1b Two self-made paths, with only one criterion

| Path | Mechanism | When to use |
|---|---|---|
| Change only the **display**, add no elements | `Decoration` (`instant-render.ts` / `find.ts` / `writing-modes.ts`) | Adding badges, backgrounds, overlays, highlights, dimming—as long as you do not expect it to receive events |
| **I draw this node myself** | `$view` NodeView (`code-block.ts`, `diagram-view.ts`, `math-view.ts`, `video-view.ts`) | When you need to add **real interactive elements like `<select>` / `<button>`**. A widget is a read-only decoration; clicking it, letting it hold focus, or letting it open a dropdown are not its responsibilities |

⚠️ **The three contracts of NodeView** (all used in `code-block.ts`; missing any one causes weird symptoms):

- `dom` / `contentDOM`: `contentDOM` is the child node that **ProseMirror is only allowed to touch**,
and the rest (that button bar) is managed by this NodeView itself.
- `stopEvent`: intercept events as soon as they come in (clicks, key presses, wheel). Without it, PM will treat "clicking on `<select>`"
as "the user clicked the editing area" and move the cursor.
- `ignoreMutation`: whether to tell PM about DOM changes that have already happened. ⚠️ **Without it, the "copy" button changing the text to
"Copied" will be treated by PM as "the user changed something in the editing area"**, so it re-parses, **and the cursor flies away on the spot**.
These two are **two separate things** and cannot be merged.

⚠️ There is also a type pitfall: `$view` takes `$Node | $Mark`, while `codeBlockSchema` is
`$NodeSchema` (the composite of "schema definition + that node")—**you must pass `codeBlockSchema.node`**;
passing itself will not pass `tsc`.

### 2.1c ⚠️ "What counts as a heading": **one criterion, two modes, not a single byte changed**

Strict mode (`Settings.strict_markdown`, default `false` = lenient) does not change "how the parser parses,"
but rather **which of the four criteria sets** is used:

| Where the criterion is | Lenient (default) | Strict |
|---|---|---|
| `editor/atx.ts` (**the only criterion**; the regex is here) | `#标题` counts as a heading | A space after the hash marks is required |
| `editor/lax-heading.ts` (serialization: do not escape a leading hash mark) | **Both modes install it** (same rule: Nota does not add a backslash to hash marks written by the user) | Same as left |
| ~~`editor/lax-heading.ts` (display-layer decoration)~~ | ❌ **Removed on 2026-09-26**: originally a DOM layer `h1`~`h6` was wrapped around paragraphs so that `#标签` would be typeset as a heading; users reported it twice in a row (the second time with a screenshot, `# 你好` and `#你好` on two lines with the same font size), and the last sentence was "`#`, which should be an identifier, should not change position or size"—so **in non-strict mode `#你好` is just ordinary body text; font size, line spacing, and position do not change at all**. ⚠️ **Only the appearance was canceled**: "whether lenient hash marks are recognized" remains as before (`atx.ts` / source mode / outline / backend `strip_atx` all follow the lenient criterion) | — |
| `editor/source.ts` (source highlighting) | Same lenient criterion | Same strict criterion |
| `ui/outline.ts` (outline) | Same lenient criterion | Same strict criterion |
| `src-tauri/src/document/title.rs::strip_atx` (tab title) | Same lenient criterion | Same strict criterion |

⚠️ **The first four call sites must all ask `atx.ts`; the fifth is an isomorphic implementation on the Rust side**—the criteria on both sides
must be changed together; changing only one side produces the symptom "it is a heading in the body, but the tab shows 'Untitled'."

⚠️⚠️ **Lenient mode does not change a single byte** (a hard rule set by the user on 2026-09-24; the original words were
"if it is off, do not auto-repair on save"). The implementation is **structural**: `#你好` in the document tree
**is just an ordinary paragraph** (so serialization necessarily spits it back out as-is). ⚠️ Before 2026-09-26,
the heading appearance came from the **display-layer decoration** of `Decoration.node` + `nodeName`; that layer has been removed
at the user's request (see the table above), but the "bytes unchanged" rule has **become even harder**—now even the display layer
does not touch the document tree. ⚠️ If you want to add here the idea of "insert a space so the parser recognizes it," first read
the file header of `lax-heading.ts`—the first version did exactly that and was rejected (that version saved
the copy with the inserted space).

⚠️ **There is one more patch on the serialization side**: `lax-heading.ts::不转义行首井号` wraps remark's
`text` handler to remove that **extra backslash** in `\#标签`—without this step, saving would write
`#标签` as `\#标签`, which is also "characters the user never typed." **Both modes install it**,
so the rule is one sentence: "Nota does not add a backslash to hash marks written by the user." For the boundary, why it is kept tight,
and one known residual character change, see the section on `docs/02` and `docs/03` §5.5.

⚠️ **Changing `strict` is equivalent to changing which plugins are mounted**—so it is in the dependencies of the mount effect
`ui/EditorPane.tsx`; switching modes **rebuilds the entire editor** (the one in hand still has the old mode's plugins mounted and cannot be changed).

⚠️ **The backend half has two entry points, and both must be present**: at startup, `lib.rs` passes `settings.strict_markdown`
into the document repository from the **constructor parameter** (`DocumentStore::new(strict)`; forgetting it will not compile—before 2026-09-24
that step was missing; see the `state.rs` section of `docs/02`); when the user toggles the switch in the UI,
`nota_settings_set` calls `set_strict_markdown()` to **recompute the titles of already-open documents on the spot**.
⚠️ The symptom of missing either side is "the body follows one criterion while the tab follows another," **with no error reported**.

### 2.1d ⚠️ The **second difference** of strict mode: measurement shows "this behavior is already present" (item 47, 2026-10-04)

The strict-mode criterion (the Typora forum sentence "strict mode and lenient mode have two differences") lists **two**:
① a space is required after hash marks (= §2.1c, **done**); ② **indentation alignment inside lists is stricter**.
Item 47 is ②; it has been on the backlog for a long time, and the reason was "the criterion must be defined before starting work."

⚠️ **Measured on 2026-10-04; the conclusion is that there is nothing to change for this item** (criterion `tests/list-indent.test.ts`, **16 cases**,
real `remark-parse` + `remark-gfm` + two real state machines):

| Question | Measured |
|---|---|
| `10. aaa` followed by 2 spaces `1. ccc` | **Not a sublist** (that line becomes a sibling item, and the numbering is renumbered as `11. ccc`) |
| Followed by 4 spaces | Is a sublist (4 = the first content column of `10. `) |
| `- aaa` followed by 2 spaces `- bbb` | Is a sublist (the first content column is 2); 1 space does not count |
| How many spaces when serializing | `1.` / `10.` / `100.` ⇒ **3 / 4 / 5** spaces (marker width 2 / 3 / 4) |

**So both guessed criterion paths cannot reach it**:

- Changing the content expression of `list_item` in the schema: **cannot reach it**—its content is
`paragraph block*`, **which has no quantity "indent to which column"**; `1. aaa` followed by 2 spaces and by 3 spaces
**parse into the same tree** (that indentation does not exist in the tree at all).
- Mounting a command on `Enter`: **likewise cannot reach it**, for the same reason, and this only governs typing.

Indentation is computed by **`mdast-util-to-markdown` at the moment of serialization** as "marker width + 1,"
Not a single line of code in this repository is involved. **"Only effective in strict mode" cannot be done, and should not be done**: the lenient tier needs to "not take effect,"
which would require **deliberately loosening parsing** (indentation short of the content column still counts as entering the list), and that means building a new parser that differs from CommonMark;
whereas the strict tier's behavior **already holds unconditionally**, and adding a switch would not add a single byte of behavior.

⚠️ **One place where it is more lenient than Typora's strict tier, recorded faithfully**: `1. aaa` followed by 2 spaces of `bbb`, Typora's strict tier
says "not in the same list", while Nota treats it as a **continuation line of the same paragraph** (CommonMark's lazy continuation). To make this stricter here,
we would have to kill lazy continuation — **that changes the parse result, and the bytes would still change** (that line would still be aligned to 3 / 4 spaces),
**all cost and no benefit, so not fixing it**.

⚠️ **Incidentally measured three cases of "open and save, bytes changed"**, already recorded in §4.7 / `docs/07` item 56 clause ⑤
(`1.` plus a 2-space continuation line ⇒ 3 spaces; `10.` plus 2 spaces ⇒ 4 spaces; `10.` followed by a 2-space `1. ccc` ⇒ reflowed to `11.`).

⚠️ **Newly opened item 92 in the same batch**: the two fields "default indent" and "align indent" on the settings page **have no consumers whatsoever**
(the field, default value, UI, and type all exist, but not a single place in `src/` or `src-tauri/` reads them),
while the description text of "align indent" describes **exactly the behavior this item wants**.

### 2.2 Four third-party package facts you must know

1. **`@milkdown/kit`'s `exports` does not contain `plugin/prism`, `plugin/math`, or `plugin/diagram`**,
these three must come from their respective packages (`@milkdown/plugin-prism` etc.), and cannot be written as `@milkdown/kit/plugin/prism`.
2. **All three packages must be explicitly written into `package.json`** — they are **all direct dependencies**.
Omitting them is a single `Cannot find module`.
⚠️ This line once said "`plugin-math` and `plugin-diagram` are indirect dependencies of kit, so they can be found in `node_modules`",
which is wrong: `@milkdown/kit`'s `dependencies` contains only **block / clipboard /
   cursor / diff / history / indent / listener / slash / streaming / tooltip / trailing-line /
upload**, these 12 `plugin-*`, and **prism, math, and diagram are none of them**.
The reason they are in `node_modules` is that `package.json` **explicitly lists each of them** (lines 19–21),
not because someone brought them along — "the result looks the same" does not mean "the reason is the same".
3. **Version desynchronization is the status quo**: `@milkdown/kit` and `plugin-prism` are `^7.22.1`,
while `plugin-math` is `^7.5.9`. This is not a typo — those packages' release cadence differs from kit's.
⚠️ `plugin-diagram` (`^7.7.0`) **retired on 2026-10-04** (item 27): it only did the four small jobs "fence → node/schema/input rules/commands"
that do not involve mermaid, yet at module top it statically bundled mermaid into the first screen; those four jobs moved into this repository
`src/editor/diagram-node.ts` (criteria copied line by line from upstream), and that line in `package.json` was deleted.
4. **`refractor` also belongs to the "must be explicitly listed" category** (added 2026-09-22): `plugin-prism`'s highlighting engine is
`refractor`, and this repository needs to supply its own language table (the reasoning and the 2026-10-04 change to **asynchronous loading** are in §2.3),
so it went from "someone else's transitive dependency" to a package this project **uses directly**, and `package.json` must have a line for it.
**The criterion is just one**: as long as a `import "x"` appears in `src/`, `x` should be in `package.json` —
even if it already sits in `node_modules`. **"It runs" and "the dependency is written correctly" are two different things**, and the former misleads:
if an indirect dependency is swapped out upstream someday, the code that references it is what errors.

**KaTeX CSS is injected inline at runtime**: `src/main.tsx` imports
`katex/dist/katex.min.css?inline` and calls `replaceInlineStyle` before formulas
render. The positioning rules therefore travel with the runtime instead of
depending on an extracted stylesheet that may not be applied by WebView2 or
WebKitGTK.

⚠️ **Missing this CSS is visually deceptive**:
`plugin-math`'s `toDOM` **really does call `katex.render()`**, so the HTML comes out and no error is reported,
it is just that the tree **has no typesetting** — fraction bars cannot be drawn, superscripts and subscripts are the same size, and integral signs degrade into ordinary letters.
It looks exactly like "the formula feature was not implemented", when in fact it is "the styles were not imported".
**KaTeX's typesetting (fraction bar positioning, `\sqrt`'s hooks, symbol fonts) is all in that CSS, not in the HTML it generates.**
In one sentence: **rendered ≠ displayed correctly**.

⚠️ **The cost of `diagram` is bundle size**: `@milkdown/plugin-diagram` statically `import mermaid`,
while mermaid itself dynamically imports by diagram type, so `dist/assets/` scatters dozens of chunks
（`flowchart-elk-definition-*.js`、`sequenceDiagram-*.js`、`mindmap-definition-*.js`、
`ganttDiagram-*.js`, `c4Diagram-*.js`…… measured 44 files, about 4.2 MB in total).
These chunks are all same-origin, so `tauri.conf.json`'s CSP (`script-src 'self'`) lets them through.
The cost is a heavier first screen, and `docs/07` **item 27** (frontend code splitting) records exactly this.

### 2.3 ⚠️ `refractor`'s language table: common table resident, full table on demand

`prism`'s highlighting engine is `refractor` (a hast wrapper around Prism). It **only adds classes, does not give colors** —
each word gets a class such as `token keyword`, and the color scheme must be written by the host
(the 11 selector groups in `app.css`, with color variables in `theme.css`'s `--code-*`).
**Without the color scheme it is "classes but no colors"**: the whole code block is one color, looking like syntax highlighting was never wired up.

⚠️ The language table here is the **second pitfall**: `@milkdown/plugin-prism` internally writes
`import { refractor } from "refractor"`, while the entry `refractor` points to **`lib/common.js`** —
which only `register()` **36 kinds** (c / cpp / csharp / java / python / js / ts / rust /
go / bash / sql / yaml / json / php / ruby / swift / kotlin / lua / perl / r / html /
css / scss / sass / less / ini / makefile / diff / markdown / objectivec / arduino /
basic / vbnet / regex / clike / markup-templating）。

`lib/all.js` is the full one (**297 languages, 400 names including aliases**).

⚠️ **Since 2026-10-31 the full table is truly loaded on demand**: `editor/refractor-runtime.ts` shares a single
`import("refractor/all")`, and only three events trigger it — the user opens the code language selector, types a
fence language in the body and candidates appear, or a code block in the document uses a language not yet registered in the common table. Previously, although a dynamic import was used, it was
immediately requested at the top level of the `code-block.ts` module, so any document that loaded the editor kept hundreds of
long-tail parsers resident; this did not match the literal behavior of "on demand" and needlessly raised memory for ordinary editing.

**Why late registration still takes effect**: both sides are **the same singleton** (both take that one
`refractor` from `refractor/lib/core.js`), and `plugin-prism` reads the language table **lazily** —
`getBlockDecorations(node, pos, refractor, languages = refractor.listLanguages())`
there it is a **default parameter**, re-fetched on every recomputation.

Code blocks in long-tail languages actively trigger loading of the full table, and once it arrives CodeMirror's highlighting layer recomputes once.
Ordinary language blocks do not trigger this request.

Measured: after `import "refractor/all"`, `listLanguages()` went from 4 to **400** —
297 languages **plus aliases** (`ts`→`typescript`, `sh`→`bash` and the like each count as one name).

**The cost is that the chunk files are still inside the installer package**, but they are not parsed or kept resident when an ordinary document starts. When loading, `refractor/all`'s
own registration order must be preserved (for example `php` depends on `markup-templating`); this is exactly why we continue
to use the whole-package entry instead of hand-picking a few language files.

⚠️ `refractor` **does not have `vue`** (`registered("vue")` returns `false`) —
Prism's vue language is in another package, and **registering everything does not mean having everything**.

---

### 2.4 What is **deliberately not installed** (as important as what is installed)

| Not installed | What it is | Why not installed now |
|---|---|---|
| `slash` | Upstream slash menu (`/` opens the command palette) | **No longer adopted**. The old self-drawn line-start slash menu was removed on 2026-10-31; `/` is reserved for Vim normal/visual mode search, and insertion continues to go through the menu, toolbar, and shortcuts |
| `block` | Block handle (six dots on the left, drag the whole block) | Same as above |
| `tooltip` | Hover tooltip (link preview, etc.) | Same as above |
| Any Markdown→HTML library | Used to convert the body to HTML on export | **Export goes through the editor's own path** (create a read-only instance, extract the DOM it renders, see §4.5). Installing another library would amount to a second rendering implementation, and the two would sooner or later diverge |
| Pandoc | Convert to Word / ODT / LaTeX / Epub / PDF / MediaWiki / reStructuredText / Textile, etc. | ⚠️ **Wording changed on 2026-09-25 (the original text was "not installing it, so those items therefore remain `⬜`")**: as a **library** it is still not installed (there is no `pandoc` crate to install; it was always an external program), but **the one already present on the system will be used** — after detection, convert according to the format table (`src-tauri/src/pandoc.rs`). The criterion is the user's sentence "you can have it find the system's pandoc itself, others do the same": **do not embed, do not download, do not install it on the user's behalf**, and do not store its path |

These three are the most conspicuous in `docs/10` §3's matrix: that section's "slash menu" row is `⬜` +
the sentence "`create.ts` **deliberately does not install** `@milkdown/plugin-slash`". For per-item status, refer to `docs/10`'s
matrix; for scheduling, see `docs/07` §3 (**item 3** "insert menu" is the closest to it).

⚠️ "Not installed" does not mean "no impact": the **rich text toolbar** (bold/italic buttons) is not an editor plugin,
it is part of the shell, and it does not exist yet either.

### 2.5 What source mode installs (CodeMirror 6)

The whole set above is the assembly of the **WYSIWYG** half. Source mode (`src/editor/source.ts`)
uses a different one: **CodeMirror 6** — it is itself "text buffer + highlighting", and what source mode wants
is exactly "**do not touch the original text**", so here a parse/serialize round trip is neither needed nor appropriate.

| Source | Name | What it does |
|---|---|---|
| `@codemirror/state` | `EditorState` | State container. ⚠️ `EditorState.readOnly.of(readOnly)` goes through here |
| `@codemirror/view` | `EditorView` / `keymap` / `drawSelection` / `placeholder` | View. ⚠️ `EditorView.editable.of(!readOnly)` is **another matter** — it governs whether the DOM can be modified, `readOnly` governs whether transactions can be dispatched, and both must be provided |
| `@codemirror/view` | `EditorView.cspNonce.of(pageNonce(document))` | Gives CodeMirror's runtime `<style>` the Tauri page nonce. Without it, WebKit and WebView2 drop the base theme's scroller and gutter layout, detaching source line numbers from the content. |
| `@codemirror/commands` | `defaultKeymap` / `historyKeymap` / `history()` | Keymap and undo stack. **This is the only usable history in source mode** (it does not interoperate with Milkdown's). ⚠️ **These two tables must first have the entries that collide with UI shortcuts removed** (`source.ts`'s `撞车键位`, BUG-26) — CM only `preventDefault`, does not `stopPropagation`, so without removal **both sides execute on the same keypress**, and measurement found four cases of "a keypress moved something it should not have" (the most insidious: in source mode `Ctrl+/` **wraps the cursor's line in `<!-- -->`**). The criterion and the four-case comparison table are in `docs/02` §`src/editor/source.ts`; `Alt+↑` / `Alt+↓` are **deliberately not removed** (those two on the app side are not implemented yet), and must be filled in when they are wired up |
| `@codemirror/lang-markdown` | `markdown()` | Tokenize according to CommonMark syntax (fed to highlighting) |
| `@codemirror/language` | `syntaxHighlighting` | Map tokens to styles (`notaHighlight`) |
| `@lezer/highlight` | `tags` | The tags recognized in `notaHighlight` |

**⚠️ The two lines above (`markdown()` and `syntaxHighlighting(notaHighlight)`) are mounted as a pair, and can also be left unmounted as a pair**
(2026-09-28, `docs/07` item 86): when that `纯文本` in `CreateSourceOptions` is true,
**neither is mounted** — it is computed on the fly by `ui/EditorArea.tsx` according to `activeDoc.path` (the criterion is in
`editor/file-kind.ts`: the suffix does not belong to the Markdown family). ⚠️ **Mount them together**: mounting only the color scheme
without the grammar means none of the tags in `notaHighlight` will match, resulting in "it looks like it took effect,
but nothing actually changed", and the next person who investigates will waste time. ⚠️ **Turning it off is deliberate**: this repository only installs
**one** grammar, `@codemirror/lang-markdown` (no network, no new dependencies for new features), and using
CommonMark to color a Python file is **worse than no coloring** — `# 注释` would become the heading color, `*args`
would become italic, which is a **wrong picture**. The user's request to "infer highlighting language from filename" therefore **was not done**,
and is faithfully recorded in item 86 ⑥.

**Two self-made pieces, both using only CSS variables** (`notaHighlight` / `notaTheme`): colors are always
`var(--accent)` / `var(--doc-fg)` / `var(--font-mono)` and the like, **never hard-coded color values**.
The reason is that old rule — **the document theme must be able to change everything in the editing area**, and hard-coded color values cannot be changed by the theme.
⚠️ The only exception is the grayscale of "the markers themselves" such as `t.processingInstruction` / `t.contentSeparator`,
which uses `var(--fg-faint)`.

⚠️ Source mode's heading tokens **only color, do not set font weight**. Previously `600` was hard-coded there, which made headings in the source
view look bolder than the headings actually rendered by the document theme; now font weight still belongs to the document theme. WYSIWYG's
`h1…h6` also falls back to inheritance in `editor.css` using a zero-weight rule, and disables
`font-synthesis`, preventing the browser from synthesizing bold when the theme does not declare it.

**How the commands run:** `applyCommand()` implements **all 35 values** in the `EditorCommand` whitelist
as **text operations** (bold = insert `**` on both sides of the selection; quote = add `> ` to each line; table = insert an
empty table……). This is not extra work beyond what was needed — **doing it all is deliberate so as not to produce a second table that would drift**:
as long as one mode does not support some command, a list of "which modes support which commands" must be maintained,
and such a table will inevitably be half-forgotten the next time a command is added. With everything done, that table does not need to exist.

⚠️ Two deliberate **asymmetries**, not bugs:

- **Skip empty lines when adding a prefix, do not skip when clearing a prefix** (`setLinePrefix`). Adding `> ` to a selection containing empty lines
turns the empty lines into `> `, and that kind of "looks like nothing changed but saving adds a bunch of `> `" result
is harder to explain than doing a little less; while clearing must scan empty lines too, otherwise half of it is left behind.
- **`setMarkdown()` returns directly when the text is the same**. Otherwise every preview push would dispatch a transaction
and flush the undo stack — the user pressing Ctrl+Z outside would find "the undo is gone" rather than "it undid one step".

---


## 3. The boundary between React and the editor

There is only one rule: **React does not manage the DOM inside the editor**.

Milkdown (ProseMirror) owns that `contenteditable` itself; React is only responsible for "when to mount it,
when to tear it down". If you let React diff the editing area's content, the two sides will overwrite each other — this kind of bug manifests as
**"the cursor suddenly jumps away while typing"**, and is extremely hard to reproduce.

How it is implemented (`src/ui/EditorPane.tsx`):

| Approach | Why |
|---|---|
| An **empty `div.editor-mount` that never re-renders** as the mount point | React only puts attributes into it (`--content-width`, ⚠️ **since 2026-10-09 only when "limit body width" is enabled**, no child nodes) |
| All content changes go through the **imperative** channel `setMarkdown()` | They do not pass through React's state flow |
| `App.tsx` gives `EditorPane` a `key={activeDoc.id}` | **Switching documents = remounting the whole component**, saving us from writing "swap A document's undo stack for B's" |
| The effect's dependency array is `[doc.id, mode, strict]`, **deliberately excluding `doc.text`** | `doc.text` is an **initial value**, not state to follow (following it would rebuild the editor on every sync); `mode` changing = switching editors (§3.1); `strict` changing = the parsing criteria changed, and the copy in hand was still parsed under the old criteria (§2.1c). ⚠️ **The two writing switches are deliberately not in it** — they go through `setWritingModes`, and toggling them does not rebuild the instance (§4.4) |
| `disposed` flag + `handle.destroy()` | Under React 19 StrictMode the effect runs twice: if the first pass's instance has already been created, this pass must tear it down, **otherwise there will be two ProseMirrors on the page** |
| Clear pending debounce timers on unmount | Otherwise `api.doc.sync` once more even after the component is gone |
| On unmount, **read the text once more from the live instance** and store it into `latestRef` | The last stretch within the debounce window (switching mode/document less than 300ms after typing) exists only in the editor, and losing it = the user watches the text they just typed disappear |
| Before switching modes, read the scroll ratio once, and after the new instance focuses, restore this value first | The editor is rebuilt when the mode changes; using only the session's "open document position" would make the user jump back from their current reading position to the old one. A ratio is more tolerant than pixels to changes in font size and body width |

`handle.focus()` is called once immediately after creation; when `ready` is false, "Preparing editor…" is shown.
⚠️ **The mount point has ownership**: `assemble.ts` must first connect `.nota-editor-root` into
`.editor-mount`, and then call `Editor.create()`. The old instance's `destroy()` only destroys its own
Milkdown instance, and **must never** execute `root.replaceChildren()` again; StrictMode's old cleanup
may run later than the new instance's mount, and clearing the shared root node would make the new instance, at the `finishEditorBootstrap` check,
appear as "the input surface is not mounted".

⚠️ The whole point of this setup (React does not touch the editing area DOM) **is to protect the IME composition state**.
The IME composition state for Chinese input **has been verified by the user on a real device** (2026-09-23, `docs/07` BUG-5),
⚠️ but that criterion was **typed by the user on a real machine** — this repository's headless visual inspection process **cannot verify it**
(bare Xvfb has no input method, and `xdotool` cannot feed multibyte input, see `docs/06` §5).
So **after changing anything here, ask someone to type Chinese input again**, and do not treat "no error seen" as a pass.
WebKit also retains a short post-composition grace period so an IME
confirmation keydown is not mistaken for editor input. `ime-guard.ts` clears
that private timestamp for genuine non-IME keys on every WebKit engine;
otherwise the first ordinary English character immediately after committing
Chinese text can be discarded. Events carrying `isComposing`, `keyCode 229` or
`Process` remain owned by the input method. The same guard recovers when
WebKit omits `compositionend` during an IME mode switch or blur: the next
ordinary key or non-composition `beforeinput` clears ProseMirror's stale
internal composing flag and emits a synthetic empty `compositionend` so the
IME span, caret state and companion plugins recover together. Blur outside the
editor is treated as the end of any unfinished composition.

### 3.1 The three editing modes

The order set by the user on 2026-09-23 is "redo the menu first, **then the three editing modes**, then the slidev plugin".
⚠️ All three of those **have been settled** (the third was moved into a plugin on 2026-09-25, see `docs/04` §2.8).
The value of the mode is the one on the frontend, `ViewMode` (last paragraph of `docs/03` §5.2),
and the editing area lays out one or two panes according to it:

⚠️ **As of 2026-10-07 it is no longer a setting**: it used to live in `settings.view_mode`, and that field
has now been retired (the mode became **in-session state, not persisted**, and every startup is always `wysiwyg`). The values are the same set,
and the rules for "whose word counts" have not changed by a single character—only **where it lives** (`ui/useFileKindMode.ts`
's `useState`) and **whether it can be remembered across sessions** (it cannot) have changed.

| Mode | Left | Right | Whose word counts | Editor |
|---|---|---|---|---|
| `wysiwyg` (default) | WYSIWYG | — | Milkdown | `createEditor()` |
| `source` | Markdown source | — | CodeMirror | `createSourceEditor()` |

Two rules—understand them before changing anything:

① **Switching modes = swapping instances, not reusing them.** ProseMirror's undo stack and CodeMirror's are completely
different things; forcing them together would only make "undo jump into another editor's history". So when the mode changes,
`EditorPane`'s effect re-runs, the old instance is `destroy()`, and the new instance is rebuilt from the text in `latestRef`.
The cost is that **the undo stack is cleared across modes**—this is intentional; better to clear it than to have it go haywire.

⚠️ **As of 2026-09-24 there is one exception to "round-tripping changes characters"**: lenient mode no longer relies on
"modifying the text before parsing" to recognize headings, so constructs like `#标题` **are saved byte-for-byte unchanged** (`docs/03` §5.5).
What still changes characters is the normalization that was already there (trailing segments, blank lines, markup style). ⚠️ Conversely,
**there is only one known reverse change**: a user-typed `\#标签` loses its backslash (same as above).

② **The editor has one live instance and one synchronization debounce.** Pushing to the backend uses
`SYNC_DEBOUNCE_MS = 300` (§5.1); there is no second preview editor to update.

⚠️ **Source mode does not `settle`.** The semantics of `settle` is "accept the editor's normalization result",
and CodeMirror **does no normalization at all**—what it holds is the original text. So that step in `EditorPane`
checks `mode === "wysiwyg"`. In source mode this is not "skipping a possibly beneficial step",
but rather "this step is meaningless altogether".

⚠️ **Shortcuts dispatched inside the editor still count as the editor's.** The criterion is
`el.closest(".editor-pane")` in `accel.ts::isOutsideEditor()`. This is the same rule as "when clicking a menu button, focus is on the button and the command still takes effect"
(after `create.ts::runCommand` finishes it does `focus()` to hand focus back).

Before the `.editor-pane` check, `isOutsideEditor()` returns true for `input`,
`textarea`, `select`, and ordinary contenteditable controls. This keeps
Ctrl/Cmd+Z and redo inside search boxes, settings fields and the language
translation editor instead of routing them to document undo. ProseMirror and
CodeMirror content remain on their native editor paths.

---

## 4. `EditorHandle`: the sixteen public methods

```ts
export interface EditorHandle {
  getMarkdown: () => string;
  setMarkdown: (markdown: string) => void;
  focus: () => void;
  /* 焦点交回、**并把插入点放到文首**（2026-09-26 加）。⚠️ 与 `focus` 分开是必须的。 */
  focusAtStart: () => void;
  runCommand: (name: EditorCommand, payload?: CommandPayload) => boolean;  // 2026-09-23 加；2026-09-24 开始返回布尔
  destroy: () => void;

  /* 查找五条（2026-09-24 加，`docs/07` 第 4 项）。两种模式都有。 */
  setFind: (query: string, options: FindOptions) => void;
  findStep: (方向: 1 | -1) => void;
  clearFind: () => void;
  replaceCurrent: (text: string) => boolean;
  replaceAll: (text: string) => number;

  /* 写作模式（2026-09-24 加，`docs/07` 第 6 项）。⚠️ 是"改"，不重建实例。 */
  setWritingModes: (模式: 写作模式) => void;

  /* 就地改动预览（`nota.ui.review_diff`）。⚠️ 按对象身份去重，看法只换 class。 */
  setReview: (预览: 改动预览 | null, 看法: 预览看法) => void;

  /* 大纲跳转（`docs/07` 第 48 项）。⚠️ 两个坐标都要给：源码用 `line`、所见即所得用 `index`。 */
  跳到标题: (目标: { line: number; index: number }) => void;

  /* 当前选中的内容（`ui/useClipboard.ts` 要它）。⚠️ 空选区给 `null`，不是一对空串。 */
  选区: () => 选区内容 | null;

  /* Commit one transaction at the cursor for a plugin. Read-only instances return false. */
  插入在光标处: (text: string) => boolean;

  /* Host replacement: cancel pending sync and dispatch one undoable transaction. */
  replaceAllFromHost: (markdown: string) => boolean;
 }
```

⚠️ **The return value of `runCommand` is "whether this command is implemented on this path"**, not "whether it ran successfully":
on the WYSIWYG side `switch` runs all the way through and always returns `true`; on the source side the ten table commands and "links/images with no address filled in"
return `false`. The caller (`App.tsx`) uses this to decide whether to prompt the user—**pressing a button must not produce no reaction at all**.
See §4.1 for the rationale.

| Method | Semantics | Implementation | Actual call sites |
|---|---|---|---|
| `getMarkdown()` | **Get the current markdown text** (serialize `view.state.doc`, via `serializerCtx`) | `editor.action(...)` | `ui/useDocuments.ts::saveDoc()` (**force a sync once before saving**, §5.1 countermeasure ②; **autosave also goes through it**), `ui/useClipboard.ts`'s "Copy as Markdown" |
| `setMarkdown(md)` | **Replace the whole document** for disk reload, backed by `editor.action(replaceAll(md))` | Executed synchronously | `reloadDoc()` when it hits the active document; opening a file remounts the component instead |
| `replaceAllFromHost(md)` | Apply a host document replacement as one normal editor transaction while preserving undo history and mapping the selection into the new document | ProseMirror `view.dispatch(tr.replace(...))`; CodeMirror `view.dispatch({changes})` | `nota:document-edit` with `op = "replace-all"` from plugins and MCP; source mode shares the same contract |
| `focus()` | Hand focus to the editing area | `editorViewCtx.focus()` | After `EditorPane` finishes mounting |
| `focusAtStart()` | Hand over focus **and place the insertion point at the start of the document**. ⚠️ Only for the one time "just opened / just switched to this document" | Explicitly set selection + `scrollIntoView` | Called once after `EditorPane` finishes loading. ⚠️ If merged with `focus`, every menu command would jump back to the start of the document—the "default cursor position changes" reported by the user on 2026-09-26 is exactly the result of these two mechanisms being separated |
| `runCommand(name)` | Run an editing command | See §4.1 | **All three entry points converge on `menuHandlers`**: custom-drawn menu selection, shortcut hit (table lookup), native menu event (`nota:native-menu` → `resolvePick` → `menuHandlers`). `Ctrl+1..6` / `Ctrl+0` go through here |
| Return value of `runCommand` | **Whether this command is implemented on this path** (see §4.1) | WYSIWYG always `true`; source mode returns `false` for the ten table commands and links/images with no address filled in | `menuHandlers` of `App.tsx`—on getting `false`, toast a message; pressing a button must not produce no reaction at all |
| `setReview(预览, 看法)` | **Expand/collapse modifies the preview in place** (`null` collapses). ⚠️ Deduplicated by **object identity**: decorations are recomputed only when `预览` changes; a change of view only swaps the class | `editor.action(设预览)` | The two effects in `EditorPane` (`plugin.review_diff` / view) |
| `跳到标题({line, index})` | Jump to the `index`-th heading (the source side uses `line`). ⚠️ The landing point is a **text cursor, not a NodeSelection**—with a whole block selected, the first character typed after jumping would eat the heading | See the long comment in `create-types.ts` | Clicking an item in the sidebar outline (`ui/Sidebar.tsx` → `App.tsx`) |
| `选区()` | Get the currently selected content (`{text, html}`). ⚠️ It reads **the selection in the editor state**, not `window.getSelection()`; ⚠️ an empty selection returns `null` | `state.selection` + `serializeForClipboard` | "Copy" and "Cut" in `ui/useClipboard.ts` |
| `setWritingModes(模式)` | **Toggle focus/typewriter mode**. Goes through transaction metadata, **does not rebuild the instance, does not enter the undo stack** | `editor.action(设写作模式)` | The effect of `[focusMode, typewriter]` in `EditorPane` (§4.4). ⚠️ At the moment the instance is created there is no handle yet, so that moment is a no-op—covered by the **initial value** of `createEditor({writingModes})` |
| `setFind(query, options)` | Set the query and three switches. **Empty string = turn off highlighting** (without moving the cursor) | See §4.3 | `App.tsx::找` ← `onQuery` of `ui/FindBar.tsx` |
| `findStep(方向)` | Jump to next (`1`) / previous (`-1`) | Same as above | Enter / Shift+Enter / ↑ / ↓ in `FindBar` |
| `clearFind()` | Clear the find state and all highlights | Same as above | `App.tsx::关查找` (when closing the bar) |
| `replaceCurrent(text)` | Replace the current match. **Returns `false` when not stopped on any match** | Same as above | "Replace" in `FindBar`; `App.tsx` toasts on getting `false` |
| `replaceAll(text)` | Replace all, **returns how many were replaced** | Same as above | "Replace All" in `FindBar`; `App.tsx` reports "replaced N occurrences" based on it |
| `destroy()` | **Destroy**. **Must** be called when the component unmounts, otherwise ProseMirror's DOM listeners remain | `editor.destroy()` | The cleanup function of `EditorPane`, and the StrictMode pass |
| `插入在光标处(text)` | **Commit a real ProseMirror transaction at the cursor on behalf of a plugin** (`tr.insertText(text, from, to)`). ⚠️ **Does not steal focus**—the request comes from a plugin, not the user. ⚠️ **The return value is not "did it succeed"**: `true` only means "the transaction was dispatched"; ⚠️ **a read-only export instance returns `false`** | `editor.action(…)` + `view.dispatch` | `ui/useAppEvents.ts` ← `nota:document-edit` (§5.2b). ⚠️ On the source-mode side it is the CodeMirror version of the same approach (`view.dispatch({changes})`) |

⚠️ **Other modules must not reach directly into the state in `editorViewCtx`** (the exact words in the header of `create.ts`).
The way to add functionality is to add another method, not to open the imperative channel into two lanes.

⚠️ **The source-mode handle (`SourceHandle`, `editor/source.ts`) is aligned to this table**:
the sixteen methods have the same names and meanings, so a single `handleRef` in `EditorPane` can hold either kind of instance, and `App.tsx`
does not need to know at all which mode is currently active.

⚠️ **The alignment is a hard requirement, not incidental**: `EditorPaneHandle` of `EditorPane`
**forwards the twelve methods verbatim** to the current handle (see `ui/EditorPane.tsx`); missing one means
"after switching to source mode the find bar stops working entirely"—and `tsc` will catch it, so it will not leak to runtime.
⚠️ **Twelve methods are forwarded, while the table above has sixteen**: the four that differ (`focusAtStart` /
`setWritingModes` / `setReview` / `destroy`) are **wiring and lifecycle** matters,
called by `EditorPane` itself at the right time and not exposed outward (menus and shortcuts should not be able to reach them).

⚠️ Only one difference between the two handle types is intentional: `getMarkdown()` on the source side is
**truly synchronous** (it just reads a string to begin with). ⚠️ **The forced sync before saving relies on it**,
so it cannot be a Promise.

⚠️ **`CreateOptions.readOnly`** (`create.ts`) is for export and other programmatic read-only instances; two things must
both hold for it to count as read-only, and missing one produces a state that "looks read-only but is actually modifying the document":

1. `editable: () => !readOnly` in `editorViewOptionsCtx`—governs whether the DOM can be edited;
2. `if (readOnly) return` in the listener—**read-only instances never report changes**.

Item 2 especially must not be omitted: a read-only instance's text is pushed to it by its caller, and if it reported changes the caller would think "the user modified
the document", and then write the preview's normalization result back as the body text—which is exactly the round-trip character change described in §3.1.

⚠️ Use `editable` and **not** some other kind of "disable": disabling grays out the content and also swallows selection and copying,
whereas the preview pane is precisely supposed to allow selecting and copying.

### 4.1 `EditorCommand`: a **whitelist** union type

```ts
export type EditorCommand =
  | "undo" | "redo"
  | "bold" | "italic" | "inlineCode" | "strike"
  | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
  | "text" | "quote" | "ul" | "ol" | "task" | "codeBlock" | "hr"
  | "mathBlock"                                            // 2026-09-26 加（`docs/07` 第 52 项）
  | "toc"                                                   // 2026-09-27 加：内容目录（`editor/toc.ts`）
  | "table"
  | "link" | "image" | "clearFormat"                       // 2026-09-24 加
  | "tableRowAbove" | "tableRowBelow" | "tableColLeft" | "tableColRight"
  | "tableDelRow" | "tableDelCol" | "tableDel"
  | "tableAlignLeft" | "tableAlignCenter" | "tableAlignRight";   // 同上，表格十条
```

⚠️ **35 in total** (grew from 19 to 33 on 2026-09-24; on 2026-09-26 item 52 added `mathBlock`,
**and on 2026-09-27 `toc` was added**). **The five find/replace commands are deliberately not in it**
(they are on `EditorHandle`, see §4.3)—that union type is the whitelist of **editing actions**,
which act on the document and enter the undo stack; whereas find is **view-layer state** (highlighting is decoration).
If mixed in, "find next" would show up in code that iterates over the command table, even though it is not that kind of thing at all.

⚠️ **It is not "any command name can be passed"**. An arbitrary command-name string coming in from the menu amounts to opening a `any`-shaped
entry to the UI layer—a typo does not error, it just does nothing. Listing them as a union type means **a typo is a compile error**.

⚠️ `h1`~`h6` go through the **same family** of commands (`wrapInHeadingCommand` with a level parameter), split apart at the dispatch point
(`command-table.ts::跑命令`), which is why six are listed here rather than one `heading` plus a parameter.
📌 **As of 2026-10-17 they are toggles**: clicking H1 again when the current block is already H1 (or `Ctrl+1`) goes through
`turnIntoTextCommand` to revert to body text; clicking H1 on an H2 still changes it to H1 and does not incorrectly revert to body text.
Source mode uses the same criterion: when every line of the selection already starts with the same `#… ` string, clicking the same level again clears the heading prefix.
The criterion `tests/heading-toggle.test.ts` has **5 items**.

📌 **As of 2026-11-08 the empty-cursor semantics of inline markup are aligned with Textus/Typora**: `Ctrl+B` /
`Ctrl+I` and the toolbar buttons no longer just secretly set `storedMarks`. When the cursor has no selection,
`command-table.ts` inserts a visible delimiter pair at the current source position (bold `****`, italic
`**`, etc.), with the cursor in the middle; continuing to type forms the corresponding markup, and toggling again from inside the markup removes
the entire current markup. Upstream `strongKeymap` / `emphasisKeymap` have been filtered out of the commonmark preset
and replaced by `inlineMarkKeymap` calling the same command entry, to avoid the stock toggle and the Nota
toolbar command each running once. Chromium real-key test cases cover empty-cursor creation, typing, and toggling off again.

⚠️⚠️ **2026-09-28: the command whitelist (the `COMMANDS` table) was moved wholesale from `create.ts` to
`src/editor/command-table.ts`**—the only reason for the move was line count (that file had reached **1010** lines, crossing
the hard limit of 1000 lines), and **not a single byte of content changed**. Everywhere in this file that says "some table/some command is in
`create.ts`" now refers to that new file; ⚠️ **on the `create.ts` side only a thin shell remains**
(`跑一条命令` → `跑命令(editor, name, payload)`), and both consumers (the menu-bar
`runCommand` and the slash menu) still go through the same entry, so the "hand focus back to the body text" thing mentioned above
**has not moved**—it was always in `runCommand` of `create.ts`, not in the table.

⚠️ **An unrecognized command is silently a no-op** (returns `false`). The UI side is supposed to guarantee that only values in the whitelist are dispatched;
actually reaching the `default` branch means the code is wrong, and "pressing it does nothing" is less disruptive than "throwing an exception that interrupts editing".
⚠️ But **"this path does not implement it" must be honestly reported as `false`**—these two things are not the same:
the former is "the command name is invalid", the latter is "the command is valid but cannot be done in the source-mode text box".
The latter must show the user a message (see the note on the table in §4).

⚠️ **`$view` (NodeView) are all off this channel**—they handle DOM events themselves (there are four now:
code block, diagram, formula, video; the list is in the table in §2.1b; ⚠️ this sentence originally said "the **only** place in the whole repo",
corrected on 2026-09-28).
Also, **inline markup** (`**`, backticks) is not here either; that is item 39 of `docs/07`, which involves changing the schema.

**Command palette dispatch (2026-11-22).** The command palette is a shell-level
search surface, not a second editor command system. A selected result closes the
palette and calls the same `resolvePick` and menu handler used by custom and
native menus. Editor-backed results therefore continue through `runCommand`;
shell actions, theme changes, recent files, and extension commands keep their
existing routes.

⚠️ **The menu bar already has items that do not belong to this table**: `ui/commands.ts` is the **full table** of "menu item → action",
and only some of them land on `EditorCommand`. The criterion is **whether the thing modifies something in the editor**—
⚠️ as of 2026-09-25 these "not belonging" items include **an entire new category: menu items declared by plugins themselves**
(`__plugin:<插件>:<命令>` synthesized by `ui/pluginMenus.ts`, landing in the "Plugins" column).
They are even less related to the editor—a plugin may not even look at the body text.
**"More and more menu items" is not a reason to fold such commands into `EditorCommand`**: stuffing them into this whitelist
would only make it unclear whether "this command modifies the document or not". Likewise the `file.*` / `theme.*` / `view.toggleSidebar` batch are not here either.

⚠️ **The example originally given here was `view.slidev` (Slidev preview); that command was deleted on 2026-09-25**—
the preview moved entirely into a plugin, and its menu item now goes through the path above (in the **plugin repo** `Nota-plugins`, `plugins/slidev/main.lua`'s
`register_menu`, see `docs/04` §2.8 and §2.2b).

#### 4.1b `CommandPayload`: the command's **optional parameters**

```ts
export type CommandPayload = {
  level?: number;        // h1..h6：标题层数
  href?: string;         // link：地址
  src?: string;          // image：图片地址
  strict?: boolean;      // toc：照哪套规矩扫标题（2026-09-27 加）
};
```

⚠️ The first three are "**what to insert**", while `strict` is "**which rule set to scan by**"—they are not the same kind of thing;
they are in the same type only because they all come in from the menu side. ⚠️ **The editor instance itself does not know this setting**:
`strict` was already removed from the options of `createEditor` on 2026-09-26 (which plugins the parsing rules are attached to,
see §2.1c), so `toc` can only be passed in by the caller as `settings.strict_markdown`;
**the default `false` = lenient**. ⚠️ The criterion is in `ui/useCommandTable.ts` (the `严格模式` parameter path).

⚠️ **The toolbar buttons have had icons since 2026-09-24** (`ui/Icon.tsx`). That is **appearance**
and unrelated to this channel: each button still hands exactly one `EditorCommand` to `runCommand`,
without adding to or changing the whitelist. Which ones are icons and which are still glyphs (`H1` `引` `任`), and how accessible names are derived,
are all written in `docs/04` §2.9—**"what the buttons look like" is not part of this section**.

⚠️ **As of 2026-10-04 there is one exception in this row**: the × "collapse toolbar" button at the right end
(item 49 of `docs/07`) **does not go through `runCommand`**—it is not an editing command, and `EditorCommand`
does not include it in that whitelist; going through the command table would require inventing an id out of thin air. It directly calls `FormatBar`'s own
`onHide` prop, landing on `收起工具栏` of `ui/useChromeVisibility.ts`
(= the `setChrome` written by the menu "View → Formatting Toolbar → Never Show").
⚠️ So the statement "all buttons on the toolbar converge on `menuHandlers`" **needs a parenthetical from this day on**:
among the buttons in this row, this one alone does not converge. Other buttons should not follow it—**anything that can modify the document must still
go through the command table** (that is where the judgments like "who gets focus" and "can this be done in source mode" live).

⚠️ **The eight inline markers (bold/italic/strikethrough/inline code/highlight/superscript/subscript/underline) are "toggles" in both
modes, but the criteria are two separate sets** (2026-09-30, BUG-57). The WYSIWYG side relies on the
**document tree** (`toggleMark`, `command-state.ts` can tell "whether the current selection is bold");
the source/split-pane side only has characters on hand, so the criterion falls on the **delimiters**—`source.ts`'s
`切换行内标记` asks `editor/source-mark.ts` "does the selected text already carry this pair",
**if yes, strip it off**; only if not, wrap it in a layer (unrecognized nesting is left **completely untouched, not a single character**).
"The same command, the same gesture" produces the same result in both modes, relying on these two separate criteria,
**with no shared implementation**—when changing one side, remember the other side is also answering the same question.
⚠️ **Links are not among these eight families**: their right delimiter carries the address (`](地址)`), and whether "inserting a link again counts as
a toggle" must be decided separately; today it still goes through `wrapSelection` (wrap only, never strip).


### 4.2 The body area is mounted with `id="write"`

```ts
ctx.update(editorViewOptionsCtx, (prev) => ({
  ...prev,
  attributes: { ...(typeof prev.attributes === "function" ? {} : prev.attributes), id: "write" },
}));
```

**This id is a pivot reserved for the document theme**: bare element rules in the theme CSS (`h1`, `body`, `a`…)
are scoped onto the body tree (see `styles/doc-theme.ts`).

⚠️ **The scoping target has already been changed once.** The previous version, for compatibility with external editor themes, mounted **this `#write`**
(copied from the id that such themes give the body area); after the 2026-09-23 version was deprecated, it was changed to
**`.editor-pane`**—Nota's own editor-area shell, covering the left and right padding as well, one ring wider than `#write`.
**The `#write` attribute is kept and not removed** (it is harmless, and it is a marker of "once built to the external editor's DOM contract"),
but **the scoping logic no longer looks at it**, nor may it be used as a selector anchor.

⚠️ Go through `editorViewOptionsCtx` and **not** modify the DOM after creation: when ProseMirror rebuilds the view,
it only replays the attributes here; a manual change will be lost.
⚠️ `attributes`'s type allows a **function** form; here only the object form is possible, so normalize first and then spread.

### 4.3 Find and replace: **one matching logic, two adapters** (`editor/find.ts`) ⚠️ **2026-10-06 (items 95/105)**: ① `Ctrl+F` **newly bound** (`edit.find`, only opens the Find row), `Ctrl+H` carries the replace row (`useFindBar`'s `替换行` ＋ `FindBar`'s `显示替换`); ② when regex is on, **"whole word" is greyed out and its value does not participate** (`\b` does the same thing); ③ the look of the find bar was adjusted per the user's "unattractive" comment: **toggles got a resting state** (previously plain text, you could not tell they were clickable nor which one was on), **the focus ring changed from pure accent color to a lighter version** (use `box-shadow` instead of border—a thicker border would shift the row of toggles next to it), and the two-row spacing went from 3 to 6px. ⚠️ **The card-ification half (not filling the whole row) is not done yet**: it involves `review.css`'s two yield rules and the narrow-window tier, and needs windowed iteration.

`docs/07` item 4. Find must **work in both modes**, and the editors and data structures on the two sides are completely different
(ProseMirror has a document tree, CodeMirror only has a piece of text), so only one split is correct:

| Layer | Where | What it does |
|---|---|---|
| Matching (**the only copy**) | `find.ts::在文本里找匹配` (pure function, takes `text` / `query` / `FindOptions`, returns an array of ranges) | **all** semantics of the four toggles: case, whole word, regex, **wildcard** |
| Adapter A (WYSIWYG) | `find.ts::算匹配`: `doc.descendants` calls the above per text node | converts document-tree node offsets into absolute document positions |
| Adapter B (source) | `source.ts`'s CM state field: calls the above on the whole text | CodeMirror offsets **are already document offsets**, no conversion needed |

⚠️ **"The only copy" is the entire point of this design**. If each wrote its own, the symptom would be "the same word has
different hit counts in the two modes"—the regex tier especially tends to diverge, and the user **has no way in the UI to judge which side is right**.

⚠️ **The offset cell now has a criterion** (late night 2026-10-06, `tests/find.test.ts` **53 entries**, the BUG-67 account; the 5 entries in group seventeen are the wildcards added on 2026-10-16):
the ranges returned by `算匹配`, with the criterion written as `doc.textBetween(命中.start, 命中.end)` **must be exactly equal to
the string the user searched for**—⚠️ **not allowed** to write only "how many hits": that off-by-one (`pos + 1 + m.start` over-counts
by one cell) only moves "which cell the hit lands on"; the hit count is green, and only opening the window reveals it (`ABCD` checks `D`'s D
has no color at all). ⚠️ This rule holds for **all three cells in the figure**, and it only has a criterion on Adapter A;
Adapter B (the source side)'s ranges are `source-find.ts`'s business, and that test does not cover it.

⚠️ **The hit count is reported by the editor; the find bar does not count itself** (the original words in `FindBar.tsx`'s file header).
`FindStatus`'s three fields (`query` / `total` / `current`) go through the `onFindStatus` callback,
read via `EditorPane`'s ref and handed to `App.tsx`. The find bar only draws; it does not count itself.

⚠️ **Decoration, not a document change**: the hit background goes through `Decoration.inline` (`nota-find-hit` /
`nota-find-current`, the background is `--find-hit` / `--find-current` in `theme.css`).
They **do not enter the document, do not enter the undo stack**—so Ctrl+Z undoes what the user actually changed, not the highlight.
⚠️ Two separate variables rather than reusing `--accent`: the highlight must sit on the **body**, and the two differ greatly in
their suitable values in dark mode.

⚠️ **Replace is a document change** (it really writes into the document and really enters the undo stack), so it goes through a transaction rather than a decoration;
`replaceCurrent` returns `false` when "the cursor is not on any hit", and `App.tsx` uses that to prompt
"The cursor is not on a hit; press 'Next' first"—**not** silently doing nothing.

⚠️ The × on the right of the find bar (close find) has been an icon since 2026-09-24 (`nota-close-symbolic`),
no longer the character `×`. **Only the appearance changed**: `aria-label` already existed ("Close find"),
and the path taken on click is unchanged by a single character. For the icon set, see `docs/04` §2.9.

### 4.3b Scrolling: **`element.scrollIntoView()` must not be used** (`editor/scroll-into-view.ts`, 2026-09-25)

Bumped out by the batch for item 48 (outline jump). **This file is the only implementation of "scroll a position into view"**,
shared by the three modes; `writing-modes.ts`'s `找滚动容器` also lives here (the two criteria had already started to drift; merged).

| Export | Used by | Behavior |
|---|---|---|
| `滚动到位置(view, pos)` | Outline jump (`跳到标题`) | Scrolls that position's DOM element to the **top of the viewport** (leaving an 8px gap) |
| `滚动到可见(view, from, to)` | Find hits (`find.ts::选中`) | **Scrolls only when it should be visible but is not** (if cut off at the top, align to the top; if cut off at the bottom, align to the bottom) |
| `找滚动容器(el)` | The above two ＋ typewriter mode | From the element, walk up to the **first ancestor that can actually scroll**; if none, give `null` (the whole page scrolls) |

⚠️⚠️ **Root cause: `EditorView.scrollToSelection()` does not recognize positions in transactions.** It first reads
**the browser's current selection** (`domSelectionRange().focusNode`); if that node **is not in the editor, it skips the whole thing**;
and at the start of `selectionToDOM()` there is also a `editorOwnsSelection(view)` that returns early when focus is not in the editor.
So in the two cases "clicking a sidebar button / clicking the find bar's input box", **not a single thing that should scroll scrolled**—
the symptom is "click once and nothing moves; click a second time and it scrolls" (the second time works because the previous `view.focus()`
had already put the DOM selection back into the body). 📌 **The same root cause holds down two places**: outline jump and find hits.

⚠️ **The two editing modes use different alignment conventions, deliberately**:

- Outline jump uses **top alignment** (the feel of the `y: "start"` tier, consistent with VSCode / Typora);
the source side's `EditorView.scrollIntoView(pos, { y: "start", yMargin: 8 })` is the same
(⚠️ the `scrollIntoView: true` on the transaction only guarantees "visible"; when jumping downward the heading lands on the **bottom edge**).
- Find hits use **minimal scrolling** (`滚动到可见`): find is a continuous action, and the query is reset on every keystroke,
so top alignment would make the body jump around with every character.

⚠️ **The container does not hard-code a selector** (`找滚动容器`): on the WYSIWYG side it scrolls React's empty div
(`.editor-mount`); on the source side it scrolls CodeMirror's own `scrollDOM`. Hard-code one,
and the other mode **silently does not scroll**—and "does not scroll" looks exactly the same as "this feature was never built".
⚠️ Both criteria are required: `overflow-y` is `auto`/`scroll` (otherwise writing `scrollTop` is wasted),
**and** the content actually overflows (`scrollHeight > clientHeight + 1`); that `+ 1` is a **tolerance**,
not a typo—sub-pixel overflow cannot produce a scroll amount, and treating it as "can scroll" would make the caller scroll for nothing.
⚠️ The source-mode side **has never been broken** (CodeMirror scrolls by line height itself and does not read the browser selection).

📌 How to run, coordinates, and criteria (AE values of two-frame pixels) are in `docs/06` §5.20; the UI-side wiring
(the outline row changed from `span` to `<button>`) is in `docs/04` §2.2a.

### 4.4 Writing modes: focus and typewriter (`editor/writing-modes.ts`)

`docs/07` item 6. Both are **view-layer writing aids**: they do not change the document, do not enter the undo stack, and do not affect the saved bytes.
⚠️ This sentence refers to **the two things: dimming and scrolling**—the shell half is out of scope for this file, see below.

⚠️ **Since 2026-09-25 "focus" has two halves; this section only covers the half inside the editor**:

| Half | What it is | Where |
|---|---|---|
| **The body half** | Focus = dim non-current paragraphs; typewriter = scroll the cursor's line to the center (all the rest of this section) | `editor/writing-modes.ts` |
| **The shell half** | Menu bar / sidebar / plugin bar / tab bar / status bar **all collapse together** | `ui/useImmersive.ts` ＋ `styles/app.css`'s "Immersive mode" section (driven by one `.app[data-zen]` attribute) |

**Only the two together are what the user sees when pressing `F8`**; and `F11` (fullscreen) and focus **share the same shell rules**,
the only differences being "whether the window moves, whether the body is dimmed" (that comparison table and the three exit paths—`F8` / `F11` / `Esc` /
the 6px narrow band when the mouse touches the very top of the window—are all in `docs/04` §2.10).
Fullscreen no longer overrides the menu renderer: the saved `menu_renderer` applies in every window state, and the shell only collapses around it.
⚠️ **The shell half is out of scope for this file**: this half knows nothing about "whether the shell is still there"
(`writing-modes.ts`'s file header says the same)—the criteria on each side are written in their own places; do not guess about the other side.

**Focus mode dims sibling blocks, not "all blocks except the block the cursor is in"**:

```text
从光标那一层往上走（$from.depth → 1）
  每一层：把同层的块级兄弟压暗（Decoration.node + class="nota-dim"）
  所在的那一条链一律不压
```

⚠️ The other way of writing it ("dim all top-level blocks, add a bright class to the current one") **is wrong once nested**:
`opacity` does not recover just because a child element brightens again; the parent block is dimmed to 0.32, and the current block inside it can at most be 0.32.
Dimming by siblings is naturally correct: **a dimmed block never contains the cursor**.
⚠️ Only dim **block-level** siblings (`child.isText` / `isInline` are skipped): between text nodes in a paragraph
there is no such thing as a "sibling block", and `Decoration.node`'s semantics are exactly "add an attribute to a node".

**Focus scope extends the same path model**:

- `paragraph` keeps the existing behavior: the current block path stays bright
  and sibling blocks dim.
- `sentence` additionally dims text before and after the sentence around the
  caret inside the current text block. The range comes from the pure
  `editor/focus-scope.ts` helper. Chinese and English terminal punctuation,
  closing marks and trailing whitespace are included; decimal points and domain
  names are not treated as sentence ends.
- Source mode uses mark decorations for the same ranges. Its sentence root class
  disables the old whole-line dim rule and lets the marks dim everything outside
  the current sentence, including sentences spanning wrapped or soft-wrapped
  lines.
- Source focus also reads the global `data-focus-scope` value and the immersive
  shell's `data-zen` state, so dimming does not depend on a runtime class that
  can be lost during editor remounts.
- Embedded CodeMirror always uses line focus. Ordinary code, LaTeX, Mermaid and
  HTML dim every non-active CodeMirror line when the surrounding document is in
  focus mode, regardless of the paragraph/sentence preference.

**Typewriter mode scrolls the cursor's line to the center of the container**:

- The container **does not hard-code a selector** (`找滚动容器`, **living in `scroll-into-view.ts` since 2026-09-25**:
that scrolling logic needs to use the same criterion; the two had already started to drift): on the WYSIWYG side it scrolls React's empty div
(`.editor-mount`); on the source side it scrolls CodeMirror's own `scrollDOM`.
Hard-code one, and the other mode will silently not scroll—and "does not scroll" looks the same as "this feature was never built".
- ⚠️ **Scroll only on the pass where the cursor moved or the document changed** (the condition checked in `view.update`).
If it scrolled on every transaction, resizing the window or clicking the mouse would drag the body away, which is more annoying than not scrolling.
- ⚠️ Do not move if the deviation is less than 1px: scrolling itself triggers reflow, and jittering back and forth makes typing feel noticeably laggy.

⚠️ **Toggling does not rebuild the instance** (`setWritingModes` goes through transaction metadata): rebuilding would lose the undo stack and cursor,
and these two toggles are exactly the things one wants to flip "halfway through writing".

Paragraph mode keeps one line decoration in source mode. Sentence mode adds at
most two mark ranges around the current sentence; both modes remain linear in
document size and do not generate one decoration per sentence.

---

### 4.5 Export and print: **the same rendering path** (`editor/export.ts`)

When exporting HTML, **do not go find another Markdown library**; instead use the `readOnly` option from §4 to **create another
Milkdown instance**: `createEditor({ root, initialMarkdown, strict, readOnly: true })`,
mounted **off-screen** (`left: -99999px` + `visibility: hidden`); after parsing + rendering, take down
`.ProseMirror`'s `innerHTML`, then `destroy()` + `root.remove()`.

⚠️ **This is the only way to implement "export = what you see"**. With a different Markdown library, "what it looks like on screen"
and "what the export looks like" would be two implementations, each "correct"—and if they drift, neither side reports an error.
One finer point: what is taken down **must be the rendered DOM**, not the document tree. The document-tree path
(`DOMSerializer`) loses two things the user can see: in loose mode, `#标签`'s heading appearance
(that is `Decoration.node`'s `nodeName`, **decorations are not in the document tree**), and the task item's checkbox.

⚠️ Before taking it down, clear the editing-time parts **on the still-mounted DOM**. ⚠️ **This must be done in two halves;
one rule cannot cover everything** (**bumped out by a user's PDF on 2026-09-27**):

- **Decorations**—class names attached to body elements (`nota-dim` / `nota-find-hit` / `nota-review-add`…):
**removing the class name makes it clean**; one `^nota-` prefix rule suffices, and future decorations take effect automatically.
- **Containers**—parts that are themselves an element (line numbers `.nota-code-gutter`, language selector
`.nota-code-lang-wrap`, the chart's button bar and source box, the formula's source panel and hover preview):
**after removing the class name the element is still sitting there**, so each must be registered in `整块删掉`'s list. ⚠️ That time
what slipped through was exactly these: what the user saw was a **PDF with line numbers and the language button in the top-right corner (along with the
tens-of-KB base64 language icon inside it)**. The original list had only `.nota-code-bar`,
so "copy / fold" did not slip through, while two other things on the same path did—**what slips through is never "forgot to register
a particular one", it is assuming the prefix rule will catch it**.
- Criterion: when adding a new `nota-xxx`, first ask **whether it is an element**; if so, register it in the list.

⚠️ There is also **a third thing: before export, wait for async rendering to settle**. Charts are drawn by mermaid, through a serial
queue; without waiting, the export is a **"Rendering chart…" placeholder card** (the chart on screen is fine,
and the user will only think the export is broken). `等异步渲染` polls by the chart block's own `data-state="loading"`,
with a 5-second cap—on timeout it hands over the placeholder card; one chart must not hang the export.

⚠️ That off-screen mount point uses `visibility: hidden`, **not `display: none`**: when ProseMirror
creates an instance it needs to measure the DOM (line height, `coordsAtPos`); under `display: none` everything measures as 0.
⚠️ It is also **pinned to light** (`data-ui-mode="light"` written at the root; the selector in `theme/base.css`
matches any element carrying this attribute): this off-screen node is mounted in the app's own document, and under a dark UI
`diagram-view.ts::读明暗` would read a dark `--doc-bg` from it, thus **drawing a dark chart
on white paper**. Pinning it to light makes it use the same set of variables as the exported file (no `data-ui-mode` → falls back to `:root` = light).


⚠️ **Two kinds of export**: the one without styles **carries not even a class** (to be pasted into another system for further processing);
the one with styles embeds the style layers actually used by the body: variables, shell, inline layer, block-level layer, charts and
KaTeX formulas, then overlays the **scoped** document theme. The outer class layers (`.editor-pane` >
`.editor-mount` > `.milkdown` > `.ProseMirror`) **must be arranged to match the editing area's DOM**,
otherwise the CSS is there but none of it matches.

⚠️ **The block-level layer must not be omitted**. The "code box scattered into rows of grey background" the user saw on 2026-10-21 was the absence of
`editor-blocks.css`: the theme's `code` inline styles landed directly on `<pre><code>`.
Flowchart output keeps the `.nota-diagram*` whitelist class names, thereby continuing to get the border and centering;
other editing-time parts such as `marks.css` are still not exported. KaTeX fonts are converted to data URLs on export,
so formulas still use the correct fonts after leaving Nota's origin.
⚠️ The symptoms of missing each of those three (all "looks wrong but reports no error"): missing `theme/base.css` →
Every `var(--x)` in the file is undefined: **code blocks have no background color, tokens have no color scheme, and the task item
checkboxes disappear entirely**; missing `katex.min.css` → KaTeX's two trees (the good-looking `katex-html` and
the MathML `katex-mathml` for screen readers) lack that `clip`, **and the formula is drawn twice on the page**.
⚠️ The document theme is stacked **after** these three (consistent with the UI: `applyDocTheme` appends `<style>` to the end of `<head>`,
and those theme selectors have the same specificity as `editor.css`, so whichever comes later wins).
⚠️ That "no `data-ui-mode` ⇒ light" is **intentional**: all three document themes are light, and printing is also
on white paper. The cost is that **export ≠ screen under a dark UI**; this is pending a user decision (`docs/07` item 69).

⚠️ **Printing is not `window.print()`**: WebKitGTK's print dialog cannot be opened from inside the container,
and it does not return synchronously. Nota's approach is "export the styled copy + hand it to the system default program to open",
and the user presses `Ctrl+P` in that UI—the prompt **states both steps** and does not pretend it was completed in the app.
The destination is determined by the backend based on the document directory (`commands/export.rs`), because `![](./img.png)` in the body
is a relative path.

⚠️ **The Pandoc family is not on this path**: the format table currently has ten formats; the default templates below the settings divider run from
Word, OpenDocument, RTF, EPUB, LaTeX through MediaWiki, reStructuredText,
Textile, OPML; they and the fixed PDF are all **handed to the system's pandoc** for conversion.
（`ui/useExport.ts` → `nota_pandoc_export` → `src-tauri/src/pandoc.rs`）。
Two points connect to the rule above: ① **the body is still fetched live by the frontend**
(`getMarkdown()`); the backend only receives a string, feeds it through pandoc's **stdin**, and writes no intermediate file;
② **PDF has two paths** (pandoc first, falling back to Nota's built-in WebKit printing if that fails), so for PDF the
frontend **always prepares the styled HTML first**—the fallback needs it; without it, "pandoc installed but no typesetting engine"
leaves only an error message. ⚠️ `route` in the return value indicates which path was taken, and **it must be relayed to the user**.
On Linux the fallback uses the WebKitGTK 3 print operation with GTK 0.19, aligned with Tauri 2.13. The load callback explicitly
captures its print settings, page setup, and result sender so it remains compatible with the `glib` 0.22 callback API.

⚠️ **The PNG path has its own separate gate** (2026-09-27, share image): `ipc.ts::writeBytes` →
host `nota_export_write_bytes(path, base64)` (`commands/export.rs`). It is **not the same thing** as the two paths above:
that PNG is **rasterized from an SVG drawn live by the panel itself** and **does not go through the editor's rendering path**,
so it resembles `nota_export_write` (export HTML) only at the level of "both write a file to disk".
⚠️ **The extra base64 exists because the IPC path is JSON**: `write` receives `String`, and binary data going through it directly
would either require the frontend to concatenate bytes into a string (**high bytes get UTF-8 encoded into two bytes, and the written file is corrupted**),
or require passing a numeric array hundreds of thousands long (three times longer than base64). Base64 is only 33% longer, and both ends have ready-made codecs.
⚠️ Only **standard** base64 is accepted (`+` `/` `=`), not the URL-safe variant (the frontend uses `btoa`).
⚠️ **If it cannot be decoded, report an error and write no file** (`decode` before `fs::write`)—leaving a half-written PNG on disk
is worse than leaving nothing: the user sees "the file is there" and assumes the export succeeded. Those three criteria are in `commands/export.rs`
's `base64_写出来的字节与编码前一模一样` (deliberately mixed with **high bytes** such as `\x89` / `\xff`)
and in `坏掉的base64报错而且不留下半个文件`.

⚠️ **"Export" is not "Save As"** (user decision 2026-09-25): export produces **a different file**,
and the current document is not changed by a single byte (`title` is only "where the default filename comes from"); Save As changes *this document's own*
path. So export can have a default destination that "guesses where the user wants it" (Settings → Document Directory → hand to dialog),
but Save As cannot—it can only use `doc.path`.

### 4.6 Math formulas: how the physics package gets into KaTeX (`editor/math-macros.ts`, 2026-09-24)

The chain in one sentence: **the switch in Settings → the `physics` attribute of `EditorPane` → `createEditor`'s
`options.physics` → `ctx.set(katexOptionsCtx.key, katexOptionsFor(physics))` → KaTeX table lookup**.

⚠️ **Three points where "changing it does not error but silently fails"**:

1. **The first argument of `ctx.set` is `katexOptionsCtx.key`, not `katexOptionsCtx`**.
The latter is a **plugin object** (`$Ctx` = plugin + `key`); passing the wrong one means the macro table never gets in,
and `\qty` renders as a string of red text—this one **is caught by TypeScript** (type mismatch fails compilation),
so it can now only be understood by reading the code; `key` is not "redundant" and cannot be deleted.
2. **`physics` must be in the dependency list of the `EditorPane` effect** (same as `strict`):
it swaps **the macro table handed to KaTeX**, and KaTeX looks up the table **at render time**.
Without it in the dependencies, the user toggles the switch and must switch documents once for it to take effect—that "the setting seems not to work" phenomenon
is the hardest to report as a bug.
3. **The source side has no `physics`, and should not**: CodeMirror only displays Markdown source,
rendering not a single character (`CreateSourceOptions` has no such item; passing it fails compilation).
⚠️ **The read-only preview on the right side of split view must have it**—it also goes through `createEditor`; if the two sides parse differently,
the left and right of split view will each display a different result.

⚠️ **The macro table is written by Nota itself, not "an extension installed"**: KaTeX officially has no physics,
and `katex-physics` (2019) **deliberately did not import it** (no LICENSE file). The table has **108 entries**,
each with a renderable example. **The supported families and the unsupported syntax are listed item by item in `docs/10` §11.1**—
before adding a macro, read that "cannot do" table; its three root causes (arguments need braces, optional arguments can only use
`\renewcommand`, asterisks are not consumed) determine which syntax simply cannot be written.

⚠️ **`\ce` / `\pu` are unrelated to this switch**: they come from KaTeX's built-in `contrib/mhchem`,
and the side-effect import at the top of the file does exactly this (**it must not be deleted**).

⚠️ **How to verify**: the `#math` scenario in `tools/menu-harness` actually renders every macro once,
including "which ones still render when off", "`\braket` arity changes in both directions", "`\div`/`\Re`/`\Im`
are indeed redefined", and "bad formulas render as errors without throwing". **Adding a macro requires adding an example at the same time**.

### 4.6b The two formula nodes: **do not change the schema, only add a view** (`editor/math-view.ts`, 2026-09-26)

The user reported two sentences: "**After I input LaTeX it just disappears**" + "It should be possible to input, but the two `$$` are still
shown semi-transparently to indicate the input position". **The first sentence is false, the second is true**: upstream never made formulas "inputtable",
and **it is worse than "not inputtable"**—typed characters are silently discarded:

1. Type `$` `$` + space → upstream `mathBlockInputRule` (the criterion is `/^\$\$\s$/`) creates a
`math_block`; `attrs.value` uses **the default value `""`**, and the content is also empty;
2. An empty string into `katex.render` comes out as an **empty shell**—that area on screen is completely blank, which is the "disappeared";
3. This node is `atom` (`content: "text*"`), but ProseMirror **accepted a cursor falling inside its content**
(measured: after typing `$$␣` the selection is `TextSelection at 1`, and `$from.parent.type.name`
is `math_block`);
4. Characters typed next fall into **the node's content**, while `toMarkdown` reads **`attrs.value`**—
**the screen shows `E=mc^2`, but what is saved is empty** (what you see is not what is saved).

⚠️ **The two source paths are different; this is the easiest place in this file to get wrong**:
`math_inline`'s source is in **the node's content** (upstream `toMarkdown` passes `a.textContent`,
which **does not even have `attrs`**), while `math_block` is in **`attrs.value`**. **Getting either side wrong does not
error; it loses characters on save**—so every item in the second group of `tests/math-view.test.ts` must be rechecked with **the plugin's own real
`toMarkdown.runner`** for "what exactly gets saved".

⚠️ **This batch does not change the upstream schema or add commands** (in `@milkdown/plugin-math`,
commands like `updateMathBlock` / `updateInlineMath` **do not exist**—`docs/07` item 53 originally listed it
as a candidate path, but it cannot be done literally). The approach is to add NodeViews for these two nodes:

⚠️ **The only command was added on 2026-09-26, and it is not in this file**: `插公式块` is in
`src/editor/insert.ts` (`docs/07` item 52—the "Formula Block" menu item was previously grayed out).
⚠️ It **deliberately does not use `setBlockType` from the upstream input rule**: that rule keeps the text in the current paragraph
as content, while `math_block` reads `attrs.value` on save—**it is gone once written to the file**.

- **"Current" only recognizes whole-block selection** (`NodeSelection`); a cursor **right next to** the formula does not count—otherwise `$x$` would
pop up the panel as soon as it is typed. The decoration comes from the `公式当前` line (a real `appendTransaction`, changing a cursor that fell into the content into a whole-block
selection), drawing `nota-math-current`.
- 📌 **2026-11-03: the inline source box shrinks to the actual glyph pixels**. The hidden ruler first displays the current source, then takes the actual
boundary width and adds 1px cursor margin; the ruler and source box share `letter-spacing: normal` / `word-spacing:
normal`。空公式宽度只有 1px，源码不再用 `size` 或 `ch` 列数，CSS 也不再有 `2ch`
`min-width`. This fixes the problem under proportional-font themes where `$ \LaTeX| $` and an empty `$| $` always have an extra gap before the closing delimiter;
it only changes display layout, adds no backslashes, and does not change the source.
- In edit mode the two `$` / `$$` are semi-transparent (`.nota-math-delim`, using the `.nota-srcmark` recipe:
`--fg-faint` + 0.16s fade-in, **no longer multiplied by `opacity`**). Block formulas use a Typora-style top/bottom split:
above is a source area with equal padding on all four sides and an "Formula" end-editing button; below is an
independent preview box that participates in document flow and centers the formula horizontally and vertically; inline formulas still show the source and use a short floating preview **aligned to the formula center**, avoiding splitting a whole paragraph. The source box explicitly restores
`caret-color: var(--accent)`; clicking anywhere in the source area refocuses and shows the native blinking cursor.
When a block formula is hovered in non-edit mode, it shares the light gray background, thin border, and top-right `公式 </>` label with HTML; the label is no longer hidden in
an invisible panel; clicking it sets the whole block formula as current and enters source editing. The rendered result uses the normal pointer,
not the text I-beam.
- The formula source box and width ruler use the same `--font-mono` as the code box; the rendered result, preview, and empty-state description
use `--font-math`, with Chinese explicitly falling back to serif fonts such as Noto Serif CJK / Source Han Serif.
Inline formulas, block formulas, and `math` / `latex` / `tex` fences share the rendering font stack; KaTeX's math variables
still keep their own dedicated glyphs. Other UI text continues to use `--font-ui`.
- The math schema itself stays in the core editor, so formula blocks are always selectable and source-inputtable; the expensive
KaTeX JS and mhchem are dynamically loaded by `katex-runtime.ts`. While waiting, the node is marked `loading`,
without blocking window reveal. After the window's `show()` completes, prewarm; but when the user actually opens a formula, load on demand immediately,
no longer waiting for a reveal event that may already have been missed, so the preview does not stay forever on an empty `loading`. Mermaid
still loads its own separate chunk only when a diagram appears.
- Every platform uses the same shared detached caret for ProseMirror and
  CodeMirror. Windows has no native-caret exception. During IME preedit,
  `composition-caret.ts` measures the changed DOM text and places the overlay
  at the end of the active composition string rather than at the stale
  platform selection. `caret-layout.ts` recomputes the fixed coordinates
  throughout panel-motion transitions, so opening a sidebar or dock never
  leaves the caret suspended over the old text position.
- The hidden ruler of the inline formula source box is fixed to `max-content`, and re-measures width on `document.fonts.ready`
and subsequent `loadingdone`; after an imported theme font switches from fallback glyphs to the actual font,
the source box retracts the extra whitespace and does not push the closing `$` far away. The preview is attached to `document.body`
viewport layer, positioned by the formula bounding box center and flex-centered within the box; fixed positioning does not enter paragraph layout,
nor expand the editor scroll range, so it leaves no fake blank line below the formula. `$` directly inherits the body
font, size, and line height; when the source is empty no preview is shown, and the preview box appears only after the first character enters.
The preview is cached by source and not redrawn when unchanged. Left at the start of the source box and
Right at the end are determined by `math-inline-input.ts` and prevent the same key from continuing to bubble; by default
the ProseMirror selection is not subsequently overwritten. When the input box is focused, an internal focus class is also added to the body root,
and the blinking cursor overlay stops drawing accordingly, avoiding ghosting between the body cursor and the LaTeX cursor.
- 📌 **2026-12-25**: ArrowUp/ArrowDown in the focused inline formula source consume the visible LaTeX suggestion list first (moving the selected row and staying in the source); when no suggestion list is open they leave editing instead of falling through to the native single-line input. `math-view.ts` calls `plugin-vim-text.ts::verticalMove` from the formula position at the source box's horizontal center, selects the nearest column on the previous/next visual line (soft-break lines inside the paragraph first, then adjacent text blocks), and restores ProseMirror focus. With no adjacent line, the key is consumed and focus stays in the input instead of jumping to the input start/end. Shift+arrows and IME composition remain native. Covered by Chromium and WebKit E2E for suggestion selection, no-suggestion line movement, soft-break lines, paragraphs, and math inline with surrounding text.
- The body overlay cursor detects internal `input` / `textarea` / CodeMirror focus; when the formula source box or
the code block's own cursor has focus, the overlay is hidden, avoiding two cursors at one position.
- **Read-only instances (split-view right preview / export) draw the upstream `toDOM` tree**, so the output in those two places is
**byte-for-byte identical** to today; in read-only mode the panel **is not mounted even if built**.
- Three tradeoffs intentionally left in (all at the top of the file): a cursor right next to it does not count as current; inline **does not** do selection normalization (doing so would turn
"type one more character" into "the whole thing is replaced"); empty source + backspace = **delete the whole block** (giving "typed `$$␣` wrong" a
way back). ⚠️ Cost: after overriding `selectNode` / `deselectNode`, **this node can no longer be dragged around**.

✅ **Clicked through in a headless window on 2026-09-26** (the acceptance item the previous batch left for itself; the same batch hit **BUG-37**):
① **Edit mode and semi-transparency are both correct**—click a block-level formula, the source box expands, `$$` is semi-transparent; from 2026-10-25
the preview moved to an independent box below and no longer covers the body;
② **Focus was not knocked away**—that `queueMicrotask` focus scheduling **held up in a real browser**: after clicking, typing directly puts characters into the source box (not the body);
③ **What you see is what is saved**—after typing `Ctrl+S`, read the file and check the bytes: `E=mc^2` → `E=mc^27`, both ends still `$$` (the inline one was verified too: `$x^2$` changed to `$x^27$`, delimiters not crossed).
⚠️ **But in edit mode, "clicking your own rendered area again" causes trouble**: the browser returns focus to the body, while the selection is still on the whole block, so **the next character replaces the whole formula** (measured: 48 characters dropped to 36, the block gone; the same sequence with that character replaced by `Ctrl+A` + `Delete` **empties the entire document**). This is **BUG-37**; the fix is to add a `mousedown` to `渲染` (in edit mode `preventDefault` + take focus back to the source box; in non-edit mode let ProseMirror select the whole block), **re-verified**.
⚠️ **Still not clicked through**: formulas in read-only instances (split-view right preview / export), appearance under the LaTeX document theme, KaTeX typesetting of long formulas.

### 4.6c **Typing** rules for inline formulas (`editor/math-input.ts`, 2026-09-26)

User's exact words (`docs/07` backlog item 53): "`$$…$$` does not need to occupy its own line"; the example is
`**牛顿-莱布尼茨公式**是这样的：$$\int_a^b f(x)dx=F(x)\big|_a^b$$ 也是可以的。`

**The loading path already works** (`remark-math` recognizes inline `$$…$$`); what does not work is the **typing** path,
**and the root cause is the upstream input rule**: `@milkdown/plugin-math` exports only `mathInlineInputRule`
one rule, with regex `/(?:\$)([^$]+)(?:\$)$/`—when the user types `A$$bb$`, the trailing `$bb$`
is enough to match, so it immediately turns into "text `A$` + formula `bb`"; by the time the user adds the final `$`,
that is already **another piece of text**. So "inline `$$…$$` cannot be typed" **has nothing to do with the parser**.

| Type | Becomes | Compared with upstream |
|---|---|---|
| `$$x$$` | `math_inline("x")` | **newly added** |
| `$x$` | `math_inline("x")` | unchanged, only one extra guard |
| `$$` + **Enter** | an **empty** `math_block`, source box opens immediately | **replaces the upstream one** (originally created by "`$$` + space", see the ⚠️⚠️ below) |

- **How the upstream one is replaced**: in `create.ts`, `math.filter((p) => p !== mathInlineInputRule && p !== mathBlockInputRule)`
—filter **by reference**, exactly like the heading `wrapInHeadingInputRule`. ⚠️ **It depends on the upstream export shape**;
when upgrading milkdown, reconfirm that this `filter` still filters it out (there is one item in the fourth group of `tests/math-input.test.ts`
"The two lines we filtered **really are in `math`**"; when upstream renames/moves them, that spot will go red rather than fail silently).
- **The `$…$` line has one extra guard**: when it is immediately preceded by **still `$`**, it returns `null` to step aside (`null` in
`prosemirror-inputrules` means "this one does not take it, try the next one"); the upstream line is already gone, so stepping aside is equivalent to
"this character triggers no rule". Once `$$` is complete, the previous line takes over.
- ⚠️ **Guard two** (added 2026-10-04, **withdrawn the same day**): that line was "a value immediately followed by a space does not count as a formula" —
`$ 你好 $` / `$你好 $` / `$ 你好$` were left as-is in the body text and not converted. The criterion was `math-delim.ts`'s
`值挨着空白`, shared by both the parsing side and the typing side. ⚠️ **The reason for withdrawal was an incident the user hit that afternoon in split-screen preview**:
it also judged a **common spaced form** like `$ \LaTeX $` as plain text (on screen it simply stopped
rendering), so the decision was made on the spot to "**withdraw the whole thing**". Now `该变公式` **has only one guard** (it steps aside only when immediately preceded by `$`),
and the function `值挨着空白` **no longer exists**. For the cost and history, see §4.17 ⑦.
⚠️ It had originally **incidentally fixed** the example in backlog item 54 (`价格 $100 和 $200 元`); after the withdrawal,
**that example was misjudged as before** — so item 54 **reverted to unfixed**; ⚠️ **but only for one day**: on the evening of 2026-10-04
item 54 was **fixed separately**, with the criterion written in `src/editor/math-currency.ts` (**threshold + Pandoc rules 2 and 3**,
not the earlier sentence "if `$` is immediately followed by a digit, do not recognize it" — that sentence used alone would wrongly affect real formulas like `$2+2$ 和 $x$`),
for the history see the item 54 row in `docs/07` and §4.6e. ⚠️ **This is not the same thing as this entry (guard two)**:
this one is on the **input-rule side**, has been withdrawn, and will not come back; item 54's is on the **parsing side** (the tokenizer),
and the two sides each mind their own business.

⚠️⚠️ **The block formula trigger key reverted from "space" to "Enter" (2026-10-04)**. Upstream `mathBlockInputRule`
's regex is `/^\$\$\s$/` — **a single space** turns the whole paragraph into an **empty** `math_block` (a blank block appears out of nowhere on screen,
which is exactly what the user reported). Its own comment says "type `$$` and press **enter**",
**so the implementation did not match the comment**. Now that line is filtered out by reference in `create.ts` and replaced with `math-input.ts`'s
`公式块回车` (`$prose` + `props.handleKeyDown`, the same technique as `heading-on-enter.ts`;
⚠️ **`$shortcut` + `priority` are not needed** — the upstream line hangs on an **input rule**, and `InputRule` only consumes
`textInput`, so it cannot collide with the Enter path). If any one of the four guards is missing, it steals someone else's job:

- **empty selection**, **only at end of line** (pressing Enter with `$$abc` splits a paragraph, not creates a block), **do nothing inside table cells**
(that belongs to `table-input.ts`), **do nothing in read-only instances**. Only a bare Enter is recognized (Shift/Ctrl/Alt + Enter
each have their own bindings, and the press during IME composition is "word selection").
- Criterion `空块头 = /^\$\$\s*$/`: **a trailing space is still recognized** — the old form (`$$ ` + Enter) follows
muscle memory, and "anything starting with `$$` counts" is also the rule in Typora (the **withdrawn** guard two governed
"a value with spaces on both sides ⇒ not a formula"; here there is no value at all, so the two could never collide).
- ⚠️ After creating the block, **`NodeSelection` must be set**: `math-view.ts`'s **sole criterion** for deciding "whether to open the source box"
is that the whole block is selected; once set, `公式当前`'s decoration attaches immediately and the NodeView immediately `focus()` the source box —
the user can type LaTeX directly right after pressing Enter. (The upstream version leaves the cursor in the content and goes around through `appendTransaction`
before it becomes `NodeSelection`; here it is immediate.)

### 4.6d **Command suggestion popup** in the formula source box (`editor/math-commands.ts` + `editor/math-suggest.ts`, 2026-10-04)

The user's third request: "**add LaTeX command completion**" — type a `\` in the source box, and a list of command suggestions pops up,
each with a **rendered preview** (draw the fraction bar right next to `\frac`); Enter/click inserts it into the source box.

**Two files, split along the "pure logic / drawing" line**:

| File | What it handles | Criterion |
|---|---|---|
| `math-commands.ts` (**one table + four pure functions**) | what the table looks like, which command the cursor is on, which entries to filter, what the source becomes after insertion | testable as pure functions (`tests/math-commands.test.ts`, 35 cases), **does not touch the DOM** |
| `math-suggest.ts` (**one DOM tree**) | creating elements, updating content as you type, how ↑↓ move, how a click inserts | tested with a fake DOM (`tests/math-suggest.test.ts`, 27 cases), **does not touch the document** |

The small wiring section is in `math-view.ts` (the NodeView layer), with criteria in group eight of `tests/math-view.test.ts`.

**① Table**: hand-write one list (`\frac` / `\sqrt` / `\sum` / `\int` … each with a description and a small renderable sample),
plus 10 `常用` entries (the order is defined by the `常用名` table). **The 216 physics entries are derived from KaTeX's `PHYSICS_MACROS`
**, not copied by hand: the argument count is taken as the **maximum index** of `#n` in the expansion (`数参数`), so `插入` is
`\命令` + the corresponding number of `{}`. ⚠️ **`\div` has the same name in two places** — in the hand-written table it is the division sign, in KaTeX physics it is
divergence (`macros` overrides the built-in, so with physics enabled it really does become divergence). **When physics is enabled, let the latter override the former**
(filter once in `建命令表`); the cost is that **with physics enabled you cannot see the "÷" suggestion** — this is a deliberate trade-off where "both
criteria are correct, but the user should see only one", and `tests/math-commands.test.ts` has a dedicated case pinning it down.

**② `找当场(源, 光标)`**: scan backward from the cursor over `[A-Za-z]`, requiring **one** `\` before this run — and
count how many backslashes are **consecutive** before it: **only an odd number counts as a command head** (`\\` is a line break, not a command head; `\\\` is).
⚠️ Use `charAt` rather than `源[i]`: `noUncheckedIndexedAccess` is enabled, and the index value is `string | undefined`.

**③ `挑候选(表, 词, 上限)`**: empty word → return `常用` (in table order); otherwise **case-insensitive prefix matching**,
sorted by `命令.length` then `localeCompare` and truncated. ⚠️ **No fuzzy matching**: `frc` **must not** match
`\frac` ("looks about right" in a completion popup is far worse than "giving a few fewer entries" — choosing wrong writes straight into the document).

**④ `套用(源, 光标, 当场, 条)`**: replace `[当场.起, 光标)` with `条.插入`, and place the cursor inside the **first**
`{}` (`indexOf("{}") + 1`) — typing `\fr` + Enter yields `\frac{}{}` with the cursor in the first hole; then type
the numerator, press Tab, then type the denominator — this is where completion really saves effort.

**⑤ `候选上限`**: **10 on 2026-10-04, raised to 20 on 2026-12-25** — the bare-`\` common set remains 10 entries, while a typed prefix may show up to 20 matches so longer commands such as `\LaTeX`, `\lambda`, and `\limits` are not pushed out by shorter prefixes.
⚠️ **This number is recorded in only one place in the code** (changed on 2026-10-04 during visual inspection in a real window, see `docs/07` BUG-63). At the time
the CSS side also had a `max-height: 220px`, with a comment saying "about 21px each ⇒ ten fit" —
**measured in a real window, one entry is 24.7px** (one row = 4px top/bottom padding + the height of the preview cell, and the preview cell's
`font-size: 12px` is a **hard-coded px value**, essentially unrelated to the UI font size) ⇒ only **nine** fit: the tenth `\theta`
is clipped outside the box, and when the selection moves out of view **the list does not scroll along**, so pressing ↓ nine times selects an invisible candidate. That pixel
limit **has been removed**, and the height is left to the content (`overflow-y: auto` remains as a fallback). 📌 **Recording the same number in two places is**
the pitfall hit this time — one place, `候选上限`, is enough for the row limit. 📌 **2026-12-25**: the hand-written command set now includes `\LaTeX`, `\TeX`, common math fonts, function names, relations, arrows, and delimiters; vertical arrows select rows while the popup is open and move to the previous/next line only when no suggestions are shown.

⚠️ **Samples must "stand on their own"** (BUG-64 caught during the same day's visual inspection): when a candidate's `样本` is left as an empty string, it uses
`手写候选`'s fallback "**an empty string means the same as the name**". That fallback holds only for commands that **stand on their own** like `\alpha`;
`\right` without its paired `\left` cannot be rendered at all in KaTeX, and `throwOnError: false`
**does not throw** — it **draws the offending source as red text**, so that row in the popup is a red error message. Therefore
`\right`'s sample is written as `\left. x \right)` (`.` is "no left parenthesis"), which renders exactly as "a right parenthesis that finds its own
size". ⚠️ Remember this boundary: **the `catch` in `取预览` cannot catch this kind of error**.

**⑥ The popup is mounted inside the formula's own tree, not on `document.body`**. `lang-picker.ts` (the code block's language
dropdown) is mounted on body because it must position itself on a tree that ProseMirror moves around everywhere and can only compute screen coordinates itself; this cell does not need that
— the formula's NodeView is already a **tree of its own that does not move**, and mounting inside it gives three things for free: theme variables
(`--nota-*` is on `.editor-mount`, and descendants inherit it), **no coordinate computation** (when the parent moves, it moves along),
and **it runs under a fake DOM** (`tests/fake-dom.ts` has no `document.body` / `window` /
`getComputedStyle`, so the body-mounting path cannot take a single step in tests). ⚠️ One cost: the popup **only appears next to its own
formula block** and cannot cover other blocks — this does not affect "popping down next to the input box". The inline formula's NodeView
lives entirely inside a `<span>`, so **the inline popup is also built with `span`** (absolute positioning does not take up flow, but putting `div`
inside `span` is invalid nesting, and this tree is scanned by ProseMirror's DOM observer).

**⑦ Accepting has exactly one exit**. After the popup computes the new source, it **does not touch the document**; it hands it back via `收下后` to
`math-view.ts` (that is where `派发()` lives — the only entry point for writing back to the node). ⚠️ **Keyboard and mouse go through the same exit**:
earlier the keyboard path only **returned** the result and did not call `收下后`; the symptom was "**pressing Enter does nothing**" (in tests
`吃了` was true, yet the source box did not change by a single character) — caught on the spot while writing tests, see `docs/07` BUG-60.

**⑧ How keys are dispatched**: Escape → **close only the popup** (if the key is not consumed, this press goes all the way to "exit editing", and the user who wanted to close
the suggestion ends up with the whole panel closed); ↑↓ → move one entry (stop at the ends, no wrap-around); Enter/Tab → accept the current entry
(⚠️ first check "can this press accept?", and if not, put the key back — then Enter should do its original job); ←→/Home/End →
close but **do not consume the key** (these presses move the cursor, and cursor movement **does not dispatch `input`**, so leaving this list up would compute from the old cursor).
Focus **stays in the source box the whole time**, and screen readers know which entry is pointed at via `aria-activedescendant` on the box
(that write happens in `math-view.ts`, which is the only place that can reach that `<input>`).

⚠️ **"Popup follows focus, panel follows selection"**: whether the panel is open depends on **what the decoration says is current** (`面板该开` =
`view.editable && (装饰当前 || 框里有焦点)`), while whether the popup is open depends on **whether the cursor is still inside a command**.
So **losing focus closes the popup, while the panel deliberately stays open** — this boundary is **intentionally** pinned by the last case in group eight of
`tests/math-view.test.ts` (break it and you see it immediately).

⚠️ **Half verified in a real window on 2026-10-04** (`:93` headless window; measurement method and readings in `docs/06` §5.45): typing `\` in both inline and block
source boxes pops it up **without pushing out the body column**, Enter accepts (source becomes `\sqrt{}`, cursor lands in `{}`),
clicking an entry with the mouse also accepts, **focus is not knocked away by ProseMirror** (after accepting, the cursor is still in the source box and the panel is still in edit mode),
after filtering by typing, the selection returns to the first entry, and the ten common entries are **all present**. ⚠️ **Four small items not yet individually clicked in a window**:
the `Tab` one, `Escape` **first press closes only the popup** (in the visual-inspection round, one press closed both popup and panel, so it was not observed in two steps),
the **small badge** when physics is enabled, and whether the candidate list pushes out when it reaches the **right edge of the body** (only the left side next to the formula
was checked). ⚠️ That visual-inspection round also caught BUG-63 (only nine fit, and the selected entry cannot scroll into view) and BUG-64
(the red text on the `\right` row); both were fixed in the same batch and re-verified in the same window.
- **The rule is "however the parser reads it, that is how I convert it"** (the `table-input.ts` rule): whatever is converted,
must still be the same after saving and reopening. The measured table (`remark-parse` 11 + `remark-math` 6.0.0) is written line by line at the top of the file,
including **two intentionally kept ✘ rows** (`$$a$b$$`, `A$$$ab$$`), and the difference "input rules only look at the 500 characters before the cursor
(`MAX_MATCH`), while the parser looks at the whole line" is also there. ⚠️ The cost of those two ✘ rows is only that **it does not convert on the spot**;
the user just keeps typing — **no characters are eaten**.
- ⚠️⚠️ **What is saved is what was typed** (since 2026-09-27): `$$x$$` saves as `$$x$$`. **This used to be the opposite**
— what was found on 2026-09-26 was "`$$x$$` saves as `$x$`", because `math_inline`'s `toMarkdown`
only handed over `inlineMath`'s `value`, and mdast's `inlineMath` **has no "how many `$` were used"
field**, so the number of dollar signs on write-back was computed on the fly by `mdast-util-math` from the **value** (default 1, increased to 2 only when the value contains an isolated
`$`). **The information was lost at the parsing step**, so changing only the serializer could not save it.
On 2026-09-27 the user decided "**keep it**", so it is recorded separately and carried all the way through: the **three places** are a `$remark`
annotation plugin (counts the leading `$` from source offsets → mdast's `data`), `math_inline`'s spec gaining one
`dollars` attribute + two `runner` carrying it, and a serialization handler that selects the upstream handler by `dollars`.
⚠️ **If any one of those three is missing, it fails silently** (no error, no visible change on screen), so **all are in
`editor/math-delim.ts`**, with criteria in `tests/math-delim.test.ts` (`docs/06` §6.3).
⚠️ The cost is recorded truthfully: `math_inline` now **has** `attrs` (`dollars`, default 1), so
the "not even `attrs`" check in `tests/math-view.test.ts` measures **the upstream** spec.
⚠️ This is also **not caused by this file**: without going through input rules, write `$$x$$` directly in a file, open it, and save it,
and it would change before as well — now both sides give the same answer. ⚠️ The typing path **does not go through the annotation plugin** (the two `math-input.ts`
rules know on the spot how many `$` were typed and stamp it directly); it is **another source for the same attribute**.
📌 **2026-11-01 (BUG-81)**: when an inline formula goes from mdast into ProseMirror, it is now added directly via `addNode`
and no longer via `openNode().addText().closeNode()`. Milkdown's `closeNode` clears the current
mark set, so `**a$x$b**` used to be truncated to `**a**$x$b`; likewise, rebuilding the raw string of an inline-mark AST
must first recursively confirm that the emphasis container holds only plain text and standard emphasis nodes; otherwise formulas, links,
inline code, or images would be swallowed by a whole-segment rewrite. Unit tests are now `tests/math-delim.test.ts` 51 cases,
and browser E2E covers formulas embedded in bold/links; since 2026-11-03, custom AST no longer overrides standard GFM results.

### 4.6e ⚠️ `$` does not count as a formula when written as money (`editor/math-currency.ts`, 2026-10-04, item 54)

What the user reported is `价格 $100 和 $200 元` — the text between two `$` was read as an inline formula (value `100 和 `),
and a formula block suddenly appeared on screen. ⚠️ **The saved bytes are unchanged** (this is not the §4.7 family); **it just looks wrong**.

⚠️ **The criterion is not the sentence originally recorded in the backlog**, "if `$` is immediately followed by a digit, do not treat it as an opening delimiter" — **that sentence used alone
would wrongly affect real formulas, and the damage would be worse than the original disease**:

| Source | Reject only by "the opening delimiter is followed by a digit" | Consequence |
|---|---|---|
| `$2+2$ 和 $x$` | the first `$` is rejected ⇒ **the `$` to its right takes over as the opening delimiter** | `2+2$ 和 ` becomes a formula as a whole ✗✗ |
| `$0 < x < 1$` | rejected ⇒ reverted to body text | what should render does not render ✗ |
| `$\frac{a}{b}$` | fine (the right side is `\`) | —— |

The first row is a case of **swallowing body text into a formula**, which looks worse than "money being read as a formula". The current criterion is
**threshold + Pandoc rules 2 and 3**:

1. **Threshold**: at the start there is **only one `$`** (`$$…$$` never counts; money is not written that way), and it is **immediately followed by a digit**;
2. After passing the threshold, **one more** of the following must hold for the pair to be judged as body text: the closing delimiter is **immediately followed by a digit**
(the second `$` of `$100 和 $200` is followed by exactly `2`), or the closing delimiter is **preceded by whitespace**
(the pair in `$50，公式 $x+y$ 里`).

⚠️ **Those two in 2 are exactly Pandoc's rules 2 and 3, not a word changed**; the difference is that **they are used for judgment only within the threshold**
— so **`$ \LaTeX $` cannot even get through the gate** (the right side is a space, not a digit), and **it still renders as before**;
the withdrawn criterion in the §4.17 cell **has not been touched by a single byte**.

⚠️ **Two known differences, recorded truthfully (the user decided on 2026-10-04: "write them into known differences, no toggle")**:
**It will change the parsing result of already-saved documents** (a document containing `价格 $100 和 $200 元` previously looked like a formula,
Right now it looks like money); **unrecognizable shapes are still formulas** (`$100 和 200$ 元`—the closing `$` has no
digits after it, and the left side isn't whitespace either; it looks exactly the same as `$0 < x < 1$` line by line, **this layer can't tell them apart, so better to leave it alone**).

⚠️ **Why wrap it on the tokenizer instead of doing mdast post-processing**: the mdast layer only has "the pair the upstream already configured",
it can't compute "where to fall back to once it's misconfigured". In `$100 降到 $50，公式 $x+y$` the upstream first configures `$100 降到 $`,
and after reverting it to body text, **the `$` in `$50` must be treated as an opening delimiter again to pair with the later one**—the mdast layer has no "re-
tokenize", and the typical consequence of forcing it is swallowing `50，公式 ` into the formula. Wrapping it on the tokenizer means **reverting to body text = rejecting this pair**,
and leaving the rest to micromark to rescan on its own (it will naturally try again at the next `$`),
the result is exactly the same as "this rule never existed, and this source just happens to be written this way".

⚠️ **How to hook it up (three things, miss one and it silently fails)**: ① From `this.data("micromarkExtensions")`
**take on the spot** the upstream `mathText` (⚠️ don't import `micromark-extension-math` yourself to construct one—
that construction's behavior depends on the options `remark-math` receives; constructing it yourself means copying the options, and copying them wrong is silent);
② Wrap a layer, replacing `effects` with a shadow that "forwards + records the characters consumed" (**O(1)**: only record the first few `$`,
the first non-`$`, and the last two); ③ **Stop the upstream one by name** (`disable: {null: ["mathText"]}`)
—if you don't stop it, after our `nok` it will be asked again at the same position, it accepts everything, and it gets configured as a formula again.
⚠️ **The cost is that our own one can't use this name** (disabling looks up by name), so the `name` of the wrapped copy must be removed.
⚠️ **Must be ordered after `remark-math`** (`.use(math)` comes first)—if ordered before, the upstream one isn't in the table yet,
and this plugin is hooked up for nothing; this constraint **is measurable by tests** (the last group in `tests/math-currency.test.ts` directly reads
`create.ts`）。

⚠️ **Boundary**: a pair judged as body text **won't be written as `\$`** (that's the fourth cell of `math-delim.ts`
managed by `不转义美元`; the criterion holds on these shapes, **it's backed by that**, not guaranteed by this layer);
⚠️ **The typing path doesn't go through here** (`math-input.ts`'s input rules are separate); ⚠️ **Visual inspection with a window not done**
(type it once in a real window and read the bytes with `Ctrl+S`). Criterion `tests/math-currency.test.ts` **23 items** (six groups,
including a control that "removing our layer reproduces the bug"), the truth table is in the `src/editor/math-currency.ts` file header.

### 4.7 The "open then save, bytes changed" family (measured 2026-09-24; completed in a real window on 2026-09-26)

The hard rule the user set is "**if closing, saving must not auto-repair**" (the lenient tier is the default). This tier
**has no code of its own**—it relies on "not messing things up during serialization", and serialization is in
`remark-stringify`'s hands (the `remarkStringifyOptionsCtx` section in `create.ts`).
On 2026-09-24, ran a real `createEditor` in→out once, **the following bytes can be passively changed**
(the last two rows were added on 2026-09-26, of which the `<br />` one was traced to its root):

| In | Out | Status |
|---|---|---|
| `- 甲` | `* 甲` | ✅ **Fixed**: `bullet: "-"` |
| `---` | `***` | ✅ **Fixed**: `rule: "-"` |
| `甲␠␠` newline | `甲\` newline | ⚠️ Legacy: both are valid hard line breaks, but the bytes did change |
| `#   标题` | `# 标题` | ⚠️ Legacy: indentation is eaten |
| Table empty cell | `\| 1 \|   \|` | ✅ **Fixed in the second round on 2026-09-26**: no longer writes `<br />` (criterion and landing point in the next two paragraphs). ⚠️ The **column width recalculated** one still remains |
| `\| --- \| --- \|` separator row | `\| ------ \| ------ \|` | ⚠️ Legacy: column width recalculated by **the longest cell in that column** (not fixed `-`) |
| **Empty paragraph** in body text (pressing Enter one extra time between paragraphs) | `甲\n\n乙`—**not a single byte written** | ✅ **Fixed in the second round on 2026-09-26** (same root cause, see next two paragraphs). ⚠️ Cost: when the whole document is empty paragraphs (a newly created empty document) it still writes one `<br />` |
| `==高亮==`, `[TOC]`, `文字[^1]`, `> [!NOTE]` | each gets one `\` escape added | ✅ **All settled on 2026-10-04**: `==高亮==` is managed by `inline-marks.ts::不转义行首等号`, `[^1]` is **recognized by footnotes natively** (not in this family), `[TOC]` and `> [!NOTE]` are managed by the **newly added seventh layer** `syntax-escape.ts::不转义已知语法` (⚠️ **only recognizes line start + only recognizes registered names**: `TOC`/`toc` + five kinds of `[!TYPE]`; the criterion's footing is "when there's a `[TOC]:` definition it becomes a link at parse time, and this layer can't see it at all"). Criterion `tests/syntax-escape.test.ts` **13 items** |
| `甲␠␠` newline (two spaces as hard line break) | `甲\` + newline | ⚠️ **Still legacy, and it's "decided not to change"**: both forms are **valid hard line breaks** in CommonMark, and the serializer can't see which one the source code used (the `break` node of `mdast` doesn't carry this info, and `State` in `mdast-util-to-markdown` has no source either). To preserve fidelity you'd have to **stamp it during the parse pass + add an attribute to the node** like `dollars` of `math-delim.ts`—changing the schema for a difference that's completely semantically equivalent isn't worth it. ⚠️ Conversely, changing the upstream one to always write two spaces (writing our own `handlers.break`) is **paying the cost in the other direction** (files written in the `\` style would change instead), so **neither path was taken** |
| `#   标题` (extra spaces after the hash) | `# 标题` | ⚠️ **Also "decided not to change"**: the extra spaces are eaten. To preserve it you'd have to **rewrite the upstream `handlers.heading`** and remember yourself "how many spaces were originally after the hash" (again requiring parse-time stamping + adding an attribute to the `heading` node, and `heading` is a **real PM node**, so adding an attribute has a much larger blast radius than the `math_inline` one). ⚠️ Semantically not a single byte differs (`#   标题` and `# 标题` are both the same heading level), so it's recorded here and not fixed |
| Inline `$$x$$` | `$$x$$`—**not a single character off** | ✅ **Fixed on 2026-09-27** (the user decided "keep it"): mdast's `inlineMath` has no "how many `$` were used" field, so a separate `dollars` attribute is recorded and carried all the way through (§4.6c, mechanism in `editor/math-delim.ts`, criterion in `tests/math-delim.test.ts`). ⚠️ The 2026-09-26 version wrote here "`$$x$$` → `$x$`, pending user decision" |
| Leading YAML front matter (`---` / `theme: seriph` / `---`) | `---` + blank line + **`## theme: seriph`** | ✅ **Fixed on 2026-09-26**: the whole block **doesn't enter the editor**, kept as-is at the boundary (§4.12, BUG-39). ⚠️ This one is an order of magnitude heavier than the ones above—the ones above are "bytes changed", this one is **losing the data** |
| `1. 甲` + continuation line indented 2 spaces | `1. 甲` + **3 spaces** | ⚠️ **Added note 2026-10-04 (item ⑤)**: aligned to the content's first column (marker width 2 + 1) |
| `10. 甲` + continuation line indented 2 spaces | `10. 甲` + **4 spaces** | ⚠️ Same as above (marker width 3 + 1). ⚠️ These two **are unrelated to strict mode** (on that path `strict` isn't hooked in at all) |
| `10. 甲` newline + 2-space `1. 乙` | `10. 甲` newline + **`11. 乙`** (that line becomes a **same-level item**, **numbering re-sequenced**) | ⚠️ Same as above: 2 spaces don't reach `10. `'s content first column ⇒ judged as a same-level item rather than a sublist (§2.1d). ⚠️ **It's the same family as the two above**: the root is "indentation has nowhere to be stored, it's computed at serialization time", **not a bug** |

⚠️ **"Fixed" doesn't mean "this family is solved"**: the remaining ones **each have their own origin**—the `--` escape ones require writing your own
serialization handler, **none of them are a matter of flipping one option**. The `<br />` one **landed in the second round on 2026-09-26**
(decision and cost in the next three paragraphs). **Recorded item by item in `docs/07` §4 item 56**, with reproduction steps.

⚠️ **On 2026-09-26 the root cause of `<br />` was found, and it's much bigger than "tables"**: the serialization `@milkdown/preset-commonmark`
wrote for `paragraph` (`node_modules/@milkdown/preset-commonmark/lib/index.js:490`):

```js
const lastNode = ctx.get(editorViewCtx).state?.doc.lastChild;
state.openNode("paragraph");
if ((!node.content || node.content.size === 0) && node !== lastNode && shouldPreserveEmptyLine(ctx))
  state.addNode("html", void 0, "<br />");
else serializeText(state, node);
```

`shouldPreserveEmptyLine(ctx)` checks **whether `remarkPreserveEmptyLinePlugin` is registered in ctx**
(line 497 of the same file, registered by default in the commonmark preset). So **any "empty paragraph node"** (as long as it isn't
the document's last top-level node) becomes an HTML node `<br />` when saving. Table empty cells
(`table_cell > paragraph(空)` in PM) are just one kind of it; **the user pressing Enter one extra time between paragraphs**
is another, and far more common.

⚠️ **This isn't the upstream being wrong**: `<br />` and the parse-side "recognize `<br />` back as an empty paragraph" are **an intentional pair**
(`remark-preserve-empty-line`)—mdast can't express "two consecutive empty paragraphs"; without keeping a placeholder,
the blank lines the user typed **are gone on save**. So it's a **trade-off**; just saying "delete that line" would delete the blank lines too.

⚠️ **This repo decided in the second round on 2026-09-26 (the user called it out: "Enter defaults to a real Enter, not `<br>`")**:
hook our own `toMarkdown` onto `paragraph`, **writing not a single byte for empty paragraphs**—the two orthogonal candidates are
"turn off that plugin entirely" (blank lines go with it) and "turn it off only for tables"; this repo chose the **more thorough than "only for tables"** version,
landing point in `editor/empty-paragraph.ts` (new file, `.use()` ordered after `commonmark` ⇒ overrides the upstream version by same name).

The reason is **a fact measured in practice**: that placeholder **doesn't survive a single reopen**. `<br />` occupies a line by itself,
and on re-parse it's a **top-level html block** (not an inline node inside a paragraph), and the parse-side plugin **directly strips**
top-level html nodes (`visitEmptyLine`). Measured on 2026-09-26:

| Bytes in the file | Parsed out | After stripping the empty-line node |
|---|---|---|
| `甲\n\n<br />\n\n乙` | `paragraph, html, paragraph` | **`paragraph, paragraph`** |
| `甲\n\n\n\n乙` | `paragraph, paragraph` | `paragraph, paragraph` |

The two paths have the **same result** (empty paragraphs are gone either way), the only difference is "between saving and reopening, what those few bytes in the file
look like". Given that, the placeholder buys **stuffing three characters the user never typed into their file on every save**,
at the cost of zero benefit—so don't write it. What's gained back is the property this repo has always wanted: **open then save, bytes unchanged**
(the old path was `甲\n\n<br />\n\n乙` → open → save → `甲\n\n乙`, and what the first save wrote in
disappears by itself on the second save).

⚠️ **Cost and boundary, stated plainly** (all measured on 2026-09-26):
- **Empty paragraphs the user typed are gone after save and reopen**—this **isn't caused by this file** (the table above already
proves it doesn't survive a single reopen today either); this file just stops the **bytes in the file** from pretending it was kept;
- ⚠️ **When the whole document is empty paragraphs, one placeholder is kept** (a newly created empty document, a file with only one blank line)—but that placeholder **only lives during the serialization step**. ⚠️ Measured on the evening of 2026-09-26 under a brand-new `dist`: it does **not** land in the user's file (see the last row of the table below; it's 0 bytes on disk). The earlier "empty document save = `<br />`" written here was wrong.
This **isn't a compromise, it's mandatory**: producing no empty paragraphs at all ⇒ the mdast root node's `children` is `undefined`
⇒ the first line of the upstream `mdast-util-to-markdown` root handler `node.children.some(...)`
**crashes on the spot**. The symptom **isn't an error, it's the empty document forever stuck at "Preparing editor…"** (the `EditorPane`
`catch` pops it up as a toast that disappears by itself after a few seconds, even harder to recognize). So the `doc` layer also hooks one
(`文档别导出空根` in `empty-paragraph.ts`, criterion is "top-level blocks are **all** empty paragraphs"),
and when the whole document is empty it still keeps one placeholder: **"skip empty paragraphs" and "root node can't be empty" are a pair; splitting either one blows up.**

⚠️ **The criterion can't be "run `getMarkdown` once and see if it's visible"**—this family's symptom is a one-character difference at the
**byte** level; only actually comparing strings makes it visible.
⚠️ **And the probe must be the end-to-end one**: on 2026-09-26, running the **same table sample** through two paths,
the conclusions were **opposite**—

| Run method | Empty cell | Separator row |
|---|---|---|
| Bare `remark-parse` → `remark-stringify` (**not through ProseMirror**) | `\| 1 \|   \|` (only one extra space) | `\| - \| - \|` |
| Real window: open file → `Ctrl+S` (real pipeline) | `\| 1 \| <br /> \|` | `\| ------ \| ------ \|` |

`<br />` **only appears in the real pipeline** (it's produced by the PM-side paragraph serialization above), so a bare
remark probe **can't be used to prove "no problem"**—it's only good for quickly ruling out the pure stringify option kind
(`bullet` / `rule`). ⚠️ The real-window one is **idempotent**: pressing `Ctrl+S` three times in a row, md5 unchanged.
**Recorded item by item in `docs/07` §4 item 56**.

⚠️ **After the change, ran end-to-end once more** (second round on 2026-09-26, criterion is still bytes, `docs/06` §5.30):

| Scenario | Bytes after save | Conclusion |
|---|---|---|
| Pressing Enter twice in a row in body text (two empty paragraphs between paragraphs) | `甲\n\n乙\n` | ✅ Not a single `<br />` written; pressing `Ctrl+S` twice more, md5 unchanged |
| Empty table cell | `\| 1 \|   \|` | ✅ Doesn't write `<br />`; idempotent |
| Newly created empty document (0 bytes or only one blank line) | **0 bytes** | ✅ Not a single character written. ⚠️ **The original draft filled in a guessed `#  <br />` here, overturned by measurement on the evening of 2026-09-26**: the placeholder didn't reach disk |
| Keeping only "skip empty paragraphs", removing "root node not empty" | Split-pane right column stuck at "Preparing editor…" | ⚠️ **Cost** (reproduced by measurement): `mdast-util-to-markdown`'s root handler throws `node.children.some`. **The two must be paired** |
| Open a file → save → reopen → save again | Bytes unchanged | ✅ This is the property to be gained this time |


### 4.8 Images: an upstream oversight causes **images lost on save** (`editor/image-attrs.ts`, 2026-09-24)

⚠️ **This one is P0, the symptom is data loss**: open a document with `![图](a.png)`, save,
**the image disappears from the file** (not that it can't render, but not even `![](...)` remains in the bytes).
Ones without a title get lost, ones with a title don't—this contrast points exactly at the root cause.

The root cause is in `@milkdown/preset-commonmark`: the image node writes all three attributes as
`validate: "string"`, while its own parser passes mdast's `title: null` through as-is,
validation fails → the node is silently skipped by the parser. **The link in the same package writes
`validate: "string|null"`, so only images have the problem**—the upstream missed writing one `|null`.

Fix: hook a `$remark` plugin onto `image-attrs.ts`, and **before mdast → ProseMirror**
wipe `null` on the image to `""`. ⚠️ Three key points:

1. **Must be hooked before `.create()`**; hooking after the instance is built is as good as not hooking (the conversion happens when the instance is built).
2. **Read-only instances must hook it too**—split-pane preview and export also turn markdown into a document,
and without hooking, **images in the exported HTML will be missing** (while the body text looks fine, the hardest to diagnose).
3. **Don't leave a pit for "the upstream fixes it someday"**: if it really gets fixed, this plugin becomes a redundant piece of code that matches nothing,
and can be deleted then (the criterion is written in its own file header).

⚠️ **The sentence "inserting images works now" in `docs/10` was wrong before 2026-09-24**: inserting itself was always fine,
**it's the "insert → save → reopen" chain that loses it**. This is exactly the kind of "code exists, chain is broken" that `docs/10` §10 item 3
"only counts once clicked" is meant to guard against.

### 4.8b How the image-insertion chain works (`ui/useImageInsert.ts`, 2026-09-26)

The section above is about "the image is **already** in the document, don't lose it again". This section is about "**how it gets in**".

```text
① 对话框（格式 → 图像 / 工具栏 / 快捷键）  ui/ImageDialog.tsx
② 粘贴（Ctrl+V，剪贴板里是 image/*）        ui/useImageInsert.ts
③ 拖入（从文件管理器拖一个图片文件）        同上
        │  三条路合成同一个「哪张图」——{kind:"path"} / {kind:"url"} / {kind:"base64"}
        ▼
   ┌── ①而且勾了「插入后上传」？ ───────────┐
   │ 是 → api.image.uploadOne(…)        ← 2026-09-26 第二批加的**手动**那条路
   │       成功：src = 传回来的网址（磁盘上不留第二份）
   │       失败：**退回下面那条**，并把错误如实报一句
   └ 否 / 上传失败 → api.image.place(docId, source)  ← 宿主那边是唯一一份算式
        │  返回 {src, savedTo, did, action, upload?}
        ▼
run("image", { src, alt })             ← **不直接碰编辑器句柄**，见下
```

⚠️ **The two paths go in opposite directions with the same result** (second batch on 2026-09-26): the **manual** one **only exists in the dialog**
(paste and drag-in don't have that checkbox), it's **upload first, fall back to disk only on failure**—what the user wants at that moment is that URL.
The **automatic** one exists on all three paths (the condition is that this document's front matter says `nota-auto-upload`
**and** auto-upload is on in settings), it runs **after** `place`: only on successful upload does it replace `src` with the URL
(the prompt adds a line about where the local copy is kept), and on failure it **keeps the local address and reports the error truthfully**.
Different directions, same thing wanted: **the document always has a usable address**—a failed upload must never lose the image.
⚠️ **The automatic one only ever happens for local sources**: a network address isn't a file on this machine,
automatically fetching it would mean accessing a third party on the user's behalf. Only when manually checked does that path run (the server fetches by address itself).
Details in the file headers of `commands/image_upload.rs` and `src-tauri/src/upload.rs`.

⚠️ **The insertion step goes through `run` (`EditorCommand` whitelist) rather than calling `EditorPaneHandle` directly**,
for exactly one reason: **the criterion "can this be done in this mode" is in `run`**. Source mode can't insert images,
`runCommand` returns `false`, and `run` translates it into "this operation isn't available in the current editing mode yet";
bypassing `run` and inserting directly, the user sees "clicked and nothing happened".

⚠️ **The prompt text is assembled in the frontend, the host only states facts**. The host returns `did` (`kept` / `copied` /
`downloaded` / `written` / `existing`) and `action`, and `useImageInsert` translates it into
sentences like "Image copied to …". **The reverse (the host directly returning a hardcoded string) makes it unable to speak when the UI changes language**
—`ImageDid` in the `docs/03` §10 table is reserved for exactly this.

⚠️ **Only prompt when the disk was actually touched**: `did === "kept"` (kept in place) doesn't pop up—that's the
"no special action" the user chose, popping another one is noise. ⚠️ **Uploads (manual or automatic) don't go through the `did` set**
(it didn't touch the disk): it says "Image uploaded to …", the source is the host-returned `upload` (`{kind:"ok", url}` /
`{kind:"failed", error}`). ⚠️ **The automatic one must speak in both cases**—it's "sending the user's bytes out",
not reporting success equals sending silently, not reporting failure equals making people think the image is lost. ⚠️ But **the clipboard one is the only exception**:
it has no "in place" to point to, the host returns `none` back as `copy-to-assets`, so
at `action === "copy-to-assets" && did === "written"` **say one extra line**
"Images in the clipboard must first be saved to disk, handled as 'Copy to ./assets'".
**This is the only place in the whole repo where "the setting says one thing and it does another"**; not saying it out loud makes the user think the setting didn't take effect.

⚠️ **Paste is hooked on `document`'s capture phase, and must be `preventDefault`** (see that file header):
ProseMirror / CodeMirror's handling of "the clipboard is an image" is **to throw that blob of binary away**; without intercepting it,
the editor treats it as "nothing insertable", while we've simultaneously already gone async to write to disk—**both paths are running, whoever arrives first is luck**.
⚠️ Only take over when the paste target is inside the editing area (`在编辑区里`), let everything else through.

⚠️ **Dragging in goes through Tauri's `onDragDropEvent`, not HTML5's `drop`**: in `tauri.conf.json`
`dragDropEnabled: true` (the default value), window drag-and-drop is taken over by Tauri at the **system layer**, and the one inside the WebView
`drop` event **does not carry `dataTransfer.files` at all**. ⚠️ Drag-in only recognizes "the editor area has focus"—this is
an **intentional simplification**: drag-and-drop events do not provide "which element it landed on" (Tauri only gives screen coordinates), and guessing the insertion position from coordinates
has the cost that a wrong guess inserts the image into another paragraph, so the insertion point is simply the **current cursor**.

⚠️ **When several files are dragged at once, only the first image is inserted**: inserting a whole string at once would force the user to delete them one by one.

---

### 4.8c How "image syntax pointing to video" is wired (`editor/video-view.ts`, 2026-09-28)

The user's exact words (one item in a list of named small features): "**image syntax pointing to `.mp4` as video**".

📌 **On 2026-10-17 the same NodeView also took over local image paths**: absolute paths, `file://`,
relative paths and Windows drive letters are first resolved to local absolute paths, then the host `nota_image_data_url`
reads them as data URLs and sets them on the on-screen `<img>` / `<video>`. The Markdown `attrs.src`
is not changed by a single byte. This no longer depends on the WebKitGTK asset protocol, and Chinese directories, SVG and the dev server
will not silently leave only `alt`. The base for relative paths comes from `CreateOptions.文档路径`; documents that have never been saved
are not guessed. Images also have `max-width:100%; height:auto`, so they will not burst the body text at the original 1254px.

When previewing local images, read by the original path first. If reading fails, decode the percent-encoding in each path segment,
for example restoring `a%20b.jpg` to `a b.jpg`, and retry. Markdown and block-level HTML share
this reading logic, and image addresses in the document remain unchanged.

`![](a.mp4)` today renders as `<img src="a.mp4">`, the browser cannot draw the image, and the result is a broken icon
plus the `alt` line of text—**while the Markdown source is correct**. So this item **only changes the screen**.

```text
`![](a.mp4)`  ──解析/序列化──▶  还是那个 image 节点（一个字节没动）
                     │
                     ▼  NodeView 只决定"画成什么"
      地址后缀命中 视频后缀 ？
        ├ 是 → <span class="nota-video"><video src controls preload="metadata">
        └ 否 → <img src alt title>   ← 与 preset 的 toDOM 逐条对齐
```

Four important points:

1. **The criterion is only the suffix**, and it **reuses** `editor/file-kind.ts`'s `后缀()`. ⚠️ First
`split(/[?#]/, 1)` strips off the query string and fragment—`a.mp4?t=3` / `a.mp4#t=3` are common forms,
and without stripping they would be read as `mp4?t=3`, with the symptom "links with timestamps cannot be drawn as a player".
2. **`.mov` / `.mkv` / `.avi` are intentionally not recognized**: the encoding of those containers is not guaranteed to play,
and recognizing them would produce a **black box** (worse than a broken icon—a broken image at least says `alt`).
3. **No schema change, no parsing or serialization hookup**: it goes through `$view`, and `![](…)`'s reading and writing remain the upstream set,
so "open and save without byte changes" is unrelated to this item.
4. ⚠️ **The export path relies on CSS in the document theme**: `editor/export.ts` extracts the rendered
`innerHTML`, and it **strips all** class names starting with `nota-`—`src/styles/video.css`
has a selector there that matches not a single character in the exported HTML. Size constraints can only be written as **element selectors**,
that is, the line `video` in `themes/*.css` (all three copies must have it, `tests/video-view.test.ts`
watches the third group).

⚠️ Three unverified things (clicking the play button, dragging the progress bar, fullscreen) are in `docs/07` item 87 and §4—
this repo's editor tests have no DOM, so they can only be checked visually with a window open.

### 4.9 Headings **become blocks only on Enter** (`editor/heading-on-enter.ts`, 2026-09-26)

The user's exact words: "I looked again at how Typora does it. After typing `# 你好`, it is only bolded; it becomes a heading only when Enter is pressed.
After it becomes a heading, if you press Backspace directly at the start of the line, the heading is deleted directly"—in the same batch there was also the earlier complaint:
"After typing a `#` and pressing space once, `#` automatically changes position. The feel is very bad. The `#` that should be an **identifier** should not change position or size."

**The original upstream `wrapInHeadingInputRule`** (`textblockTypeInputRule(/^(?<hashes>#+)\s$/, …)`)
turns the whole paragraph into `heading` at the instant **that space is just typed**, and `#` is swallowed into the syntax and from then on does not exist in the document.
That instant does three things at once: ① the font size jumps from body text to h1 (**it got bigger**); ② that `#` character disappears, and at the same moment the gray marker
emerges from the 56px gutter on the left (**the position moved**); ③ the line width changes and the cursor is reflowed along with it (**the cursor can no longer be found**).
What the user sees is exactly "`#` ran off by itself, and got bigger too".

**Now**: `# 你好` **remains a paragraph** until Enter is pressed (the hash marks are ordinary characters, and neither position nor font size changes),
only the text after the hash marks is displayed in **bold** (`.nota-heading-pending`, decoration does not enter the document);
Enter → strip the `# ` prefix, replace it with a real heading, **and open the next paragraph**.

⚠️ **The lenient one (`#你好`, no space after the hash marks) was merged into the same path on 2026-09-30**—when Enter is not pressed it likewise
only bolds, and when Enter is pressed it likewise becomes a heading block. The following paragraphs all describe what the two tiers share; only "whether to recognize `#你好`"
is tiered at this step (the criterion is in `atx.ts`). See §4.9c.

- ⚠️ **"And open the next paragraph" is mandatory**, not added casually: the first version only changed the block type and left the cursor at the end of the heading,
and the measured symptom was typing `# Hello` + Enter and then typing `second line`, and **`Hellosecond line`** appeared on screen—
because "Enter" in this editor **everywhere** means "move to the next paragraph" (`baseKeymap`'s `splitBlock`),
and only this one place did not break the line, so users were bound to hit it. On Typora's side, Enter also does both actions together.
- ⚠️ **The `# 你好` step does not touch the bytes in the file**: the paragraph `# 你好` serializes out as `# 你好`, and that
is originally a level-one markdown heading—**whether or not Enter is pressed, the same byte string is saved to the file**. The cost is a
small discrepancy **intentionally left in**: type `# 你好`, save directly, and reopen, and that paragraph will be a **real heading** (which is what the parser recognizes
it as). ⚠️ **The lenient one is not lossless**: after `#你好` becomes a block, it serializes out as `# 你好` (one extra space),
see the "one cost" item in §4.9c.
- ⚠️ **Backspace at the start of the line is an action in the other direction, see §4.9b**. (This cell originally said "downgrading this file did not write a single line,
do not write another copy here"—**that was the old draft from the first round on 2026-09-26, and it was invalidated in the second round the same day**: the upstream set is
**step-by-step** downgrading (`###`→`##`→`#`→paragraph), the user explicitly did not want it, so this file indeed wrote
`标题行首退格` to override upstream. Do not read the old draft as "this file should not touch Backspace".)
- ⚠️ **Only headings are deferred; other markers still change as soon as they are typed**: list `- `, blockquote `> `, horizontal rule `---`, task item `[ ] `
are all unchanged—their markers are drawn in the same gutter and the block's own font size does not change, so there is no "marker runs off and gets bigger";
and "typing `- ` immediately produces a bullet" is muscle memory. The cost is stated plainly: **typing `#` inside a heading no longer increases the level** (that logic
lives in the stripped input rule), and changing the level goes through the menu or `Mod-Alt-1..6`.
- Three guards (each corresponding to a kind of "stealing someone else's job"): **only at the end of the line** does it become a block (the Enter in the middle of a line splits the paragraph),
**not inside table cells** (that belongs to `table-input.ts`), **not in read-only instances**.

- ⚠️ **BUG-42 fixed in the same batch: after Enter makes the block, the whole block jumps down 67px.** The symptom appears only on **the topmost block in the document**:
type `# 你好` in an empty document and press Enter (this file replaces it with a real heading), and the whole block immediately drops down. The root cause is not in this file,
but on the theme side—the paragraph's `margin-top` has only the "between siblings" rule (`editor.css`'s
`.editor-mount .ProseMirror > * + *`), while headings additionally have a rule given by the **document theme**
(`minimal` 2.4em / `adwaita` 2em / `latex` 2.6em, computed from `h1`'s own 1.9em font size ≈ 73px);
before it becomes a block it is `<p>` and does not get that rule, and at the instant it becomes a block the rule takes effect—yet this text **has no previous paragraph above it at all**.
The fix is a rule in `editor.css` whose **specificity beats the theme**
  （`.editor-mount .ProseMirror > :is(h1, h2, h3, h4, h5, h6):first-child { margin-top: 0 }`，
3 against the theme's 2): the theme governs "what a heading looks like", not "where the document starts".
⚠️ This is the **only** place where `editor.css` deliberately overrides the theme; before adding a second one, think through the boundary issue (see `docs/04` §3.3).
The measured numbers, and the criterion for "the heading in the middle was not accidentally affected", are recorded in the BUG-42 row of `docs/07` §2.

### 4.9b Heading **Backspace at the start of the line turns it directly back into a paragraph** (`editor/heading-on-enter.ts`, second round on 2026-09-26)

**The user's exact words**: "If it is any document with headings, pressing Backspace before any heading **uniformly deletes all heading levels directly**,
rather than going from `###` to `##` and then `#`."

**The upstream set is step-by-step downgrading**: `downgradeHeadingCommand` is bound to `Backspace` / `Delete`,
`###` steps back once to `##`, again to `#`, and only once more becomes a paragraph. The user explicitly did not want it.

**Landing point**: `标题行首退格`, `$shortcut`, **`priority: 60`** in the same file—
relying on priority to override the upstream one, rather than `.filter()`-ing upstream out of `commonmark`.
⚠️ **Both keys are given** (`Backspace` and `Delete`): upstream is also this pair, and if only one is given,
"pressing the other key at the same position still downgrades step by step", which is the kind of inconsistency users find hardest to describe.

⚠️ **It is a pair of opposite-direction actions with "become a block only on Enter"**, and the two things being squeezed into `heading-on-enter.ts`
is intentional (two ends of the same semantics; separating them will inevitably drift). When changing one, look at the other first.

⚠️ **It does not depend on strict mode**: the user said in the same batch, "Also, I did not enable strict mode", so the criterion
**must not** contain a branch like "first ask whether this is a legal heading"—the determination of heading blocks goes by
**node type** (`state.schema.nodes.heading`), which is a different matter from how text recognizes headings (that is
the criterion table in `atx.ts`; for the body decoration side see §4.9c). ⚠️ It is also thanks to this
that when the 2026-09-30 batch merged the lenient tier into "become a block only on Enter", **this function did not change by a single character**.

### 4.9c The lenient one **was merged into the same path** (`editor/heading-on-enter.ts`, 2026-09-30)

In the evening report on 2026-09-29 the user explicitly asked for "**when typing, do not enlarge first; enlarge only after the user presses Enter**", but what landed that day was
**another path**: the lenient tier `#你好` laid out that text at **that heading level's font size** (`nota-lax-heading` +
`data-lax-level`), only not enlarging first while you are "currently writing this paragraph".

**On 2026-09-30 the user made the desired appearance clear, and that entire path was deleted**:

> With strict mode off, if there is no space, this problem occurs.
> ...similar to `# 你好`. That is, without Enter it only displays bold, and with Enter it becomes a heading.

**So from this day `#你好` and `# 你好` follow exactly the same path**:

| Moment | Appearance of the two tiers (exactly the same) |
|---|---|
| While typing (cursor still in this paragraph) | The hash prefix carries `.nota-heading-prefix` and displays as `--fg-faint`; the text after the hash marks carries `.nota-heading-pending` and is only bolded, with font size and line height unchanged |
| After typing, move the cursor away (still no Enter) | The paragraph receives `.nota-heading-rendered-block`, uses the theme heading typography, and hides the prefix. Clicking anywhere inside restores `.nota-heading-prefix` plus `.nota-heading-pending` without changing Markdown bytes |
| Press Enter | **Becomes a real heading block**, and only then does the font size jump (afterward laid out by `h1`~`h6`) |
| Already a heading block | No longer enters decoration—**that is exactly how this version determines "whether writing is finished"** |

The temporary rendering state is tied to caret containment, while the permanent Markdown block is created only by Enter. The containment check must include the full paragraph range so clicking text that existed before `# ` was inserted still restores the editing state; only a caret truly outside the paragraph renders it.

⚠️ **On the strict tier side, not a single pixel changes**: `atxPrefix(text, true)` does not recognize `#你好`, so under the strict tier
it neither enters decoration nor becomes a block (Enter goes through `baseKeymap`'s ordinary line break).

⚠️ **One cost, recorded truthfully**: under the lenient tier, after `#你好` becomes a block on Enter, it serializes out as `# 你好`
—**one extra space** (a heading node is fixed as "hash marks + space + body text"). This **does not violate** "lenient mode does not change
a single byte": that rule governs **no automatic repair when saving** (the last item in §4.9), whereas here what changes the text is
**the Enter the user pressed himself**, and what he wants is "become a heading". **Without pressing Enter, not a single byte changes.**

⚠️ **Do not carry deleted things back from the old draft**: the export `宽松标题类名` (`nota-lax-heading`),
the entire group of rules `.nota-lax-heading[data-lax-level="1"…"6"]` in `marks.css`, `export.ts`
the `data-lax-level` in the attribute whitelist, and the `state.apply` in the plugin that records "which paragraph is being written".
The `待装饰` type was slimmed down accordingly to `{起, 止}`, and `建装饰集` no longer takes the "paragraph being written" parameter—
**the plugin now has no mutable state at all** (except the cached entry array).

⚠️ Two landing points; when changing one, look at the other first: `算装饰条目` (only scans the document → entry array, still cached per `state.doc`)
and `建装饰集` (applies the same class name uniformly). The **19** criteria are in
`tests/heading-on-enter.test.ts`—⚠️ **it cannot prove the Enter step**: `回车成标题` requires a real
`EditorView` (requires `editable`, requires being able to `dispatch`), and the tests have no view, so "pressing Enter really makes the block
and really opens the next paragraph" is a matter for visual inspection with a window open.

### 4.10 Diagram blocks: source on top, independent rendering below (`editor/diagram-view.ts`)

📌 **2026-12-14**: typing a recognized Mermaid fence creates a `diagram`
node, selects it with a `NodeSelection`, and focuses its source editor.
Backspace at the start of the empty paragraph immediately below an otherwise
empty text block removes the preceding diagram through an explicit transaction.
On a Mermaid syntax error, the isolated Mermaid 11.12.0 compatibility renderer
produces the classic bomb diagram and the preview fits it like a normal
diagram; its bomb and built-in labels use the document `--danger` color, and
the complete parser message is displayed below as a visible `ERROR: ...` line.
Rendering still never edits `attrs.value`. Pending debounced source is registered with
`flushPendingDiagramSources()` and flushed on Ctrl/Cmd+S and before
`getMarkdown()` serialization, so pressing Save during an error persists the
exact invalid source instead of an older valid value.

📌 **2026-12-12**: a paragraph containing only a bare fence (three or more
backticks or tildes) converts on Enter through `createBareFenceBlock`, and the
resulting transaction selects the first position inside the new block before
`requestCodeBlockFocus` focuses its CodeMirror. The caret therefore starts in
the empty code block instead of a paragraph after it.

📌 **2026-10-23**: when typing a fence by hand, the generic code block rule may first create a
`code_block(language="mermaid")`. `diagram-node.ts` now, on mount and after every document transaction,
checks for such code blocks, keeps their text and converts them to `diagram` nodes; therefore flowcharts, sequence diagrams,
`mindmap` and other Mermaid diagram types are all on the same rendering chain.

Editable instances no longer need to switch back and forth between "edit source / preview": above is the
Mermaid source box with the same shared language picker as ordinary code
blocks and below is an independently bordered rendering area; after input, it
debounces a write-back to the node and redraws. The source controls do not add
separate Collapse or Copy buttons. Empty diagrams show only the compact
`Empty` state. Choosing a non-diagram language converts the block into a
fenced code block with that language. With the caret in an adjacent paragraph,
ArrowUp/ArrowDown enters the diagram and focuses its source editor, using the
same boundary rules as ordinary code blocks. Read-only preview and export do
not show the source box.

Mermaid returns an SVG string with its own `<style>` block. The diagram frame
inserts that markup through a template, stamps every generated style element
with the current Tauri page nonce before connection, and restores inline SVG
style attributes through CSSOM when a nonce policy blocks their parsed form.
Without this treatment, production CSP leaves the SVG's shapes and edge paths
on browser-default black fills even though the document theme is valid.

⚠️ **2026-10-04 (item 27)**: `@milkdown/plugin-diagram` is **fully retired**—this section's
"upstream only does three things" is still an accurate description of that time, but those three things (plus input rules and commands) are now
**this repo's own** `editor/diagram-node.ts` (the criteria are copied line by line, and shapes such as `attrs.value`/`identity` are unchanged);
that line in `package.json` was deleted, and `import mermaid` was also changed to the dynamic import in `diagram-view.ts`.

Back then it only did three things: turn ` ```mermaid ` 围栏转成 `diagram` nodes, provide the schema,
provide `toDOM`—and that `toDOM` **has only one line, `dom.textContent = code`**, and the whole package **does not call it in a single place**
`mermaid.render`. "Drawing source into a diagram" is something it **never intended to do**, and was left to the host; this repo had not written it before,
so ` ```mermaid ` in the editor behaved as the fence being swallowed and the source degrading into a lump of body text.

- **Why "normally view the diagram, click once to switch to source"**: `diagram` is `atom: true` and **has no contentDOM to give**
(the source is in `attrs.value`), so "editing the source" can only be done by the NodeView placing an input control itself and writing back to the attribute.
The side-by-side version is too noisy in the document (three flowcharts on one screen = three textareas); the cost of collapsing is **one extra click**.
Clicking the preview enters source mode. After entering source mode, **the diagram does not disappear** (the source box is above the diagram),
so you can edit and watch at the same time, and the moment a syntax error is fixed the diagram appears.
- ⚠️ **The truth in the document is always the source**: rendering is only display,
and rendering failure never writes back to the document. When Mermaid throws,
the dedicated Mermaid 11.12.0 compatibility module supplies the classic bomb
SVG; Mermaid 13 itself is never patched or downgraded. The preview displays the
bomb and then the full `ERROR: ...` detail, with both following the document
danger color. The invalid source stays in `attrs.value` and is saved verbatim.
- ⚠️ **The width upper limit takes `viewBox`'s natural width** (`min(100%, 自然宽)`): writing it as `100%` will cause **small diagrams**
to be proportionally enlarged by the container width (measured on 2026-09-26).
- ⚠️ **mermaid is an explicit dependency in `package.json`**: it is installed in a nested location, while `plugin-diagram`'s
`exports` only declares `"."`—directly importing that nested path `tsc` and `vite` **both** report
`Missing specifier`; a relative path can bypass `exports` but hardcodes "how npm arranges directories" into the source code. The cost is bundle size
(mermaid dynamically imports by diagram type, and `dist/assets/` will emit dozens of chunks).
- The cache is keyed by `identity` (the random id the plugin sends to each node) + light/dark + **byte-for-byte identical source**, and **failures are also cached**;
the cache is **module-level**, intentionally (the read-only preview cell is another Editor instance; the same source will be drawn again there,
and the same identity hits the same entry).

### 4.10b During change preview, **the split-screen right column must follow the preview** (`ui/EditorPane.tsx`, 2026-09-26)

**The phenomenon reported by the user** (screenshot): after AI produces changes and the user clicks "View in editor", the left column shows red and green,
**but the right column is completely blank, with only a lone `H2` badge left**.

**Root cause**: the content of the right column (the read-only instance in the split-screen preview) **has only one source: `onChange`**
(`pushPreview`), and during review the document is locked by `filterTransaction` ⇒ **not a single `onChange` will arrive**
⇒ the right column forever stays on the previous content. That "only a title badge left" appearance is just wherever it happened to resolve during loading,
not another code path.

**Fix**: add an effect that, **whenever the review state changes, pushes `改动预览.text` ("what it should look like after applying")
to the preview instance**; when `review` changes back to `null`, push `latestRef.current` (the current body text),
and the right column automatically returns to the original text.
⚠️ The dependency array contains **only `[review]`**: putting `latestRef` into it would re-push on every input—
the preview instance is read-only and has no echo, but that would make the right column follow the **keyboard**, whereas it should follow the **review state**.

**Measured** (2026-09-26, isolating `XDG_CONFIG_HOME` + `tools/stub-openai.py`'s `STUB_MODE=replace`,
**without touching the user's real key file**): click Polish → the panel shows the change block → click "View in editor"
→ **the right column displays the full changed text**; the on-disk file remains unchanged throughout (rechecked with `od -c`).

⚠️ An earlier "verified once" for this item **was invalid**: that run used the old artifact in `dist/`,
and not a single character of the changed code got in. **For the cause and self-check method, see `docs/06` §5.30**—this batch was burned by it for an entire round.

### 4.11 The two kinds of hints at the cursor + the space after an atom (2026-09-26)

Three small "editor feel" matters live close together, so discuss them together:

**① Hints for inline marks (`editor/mark-hint.ts`)**—when the cursor enters any supported **inline mark**,
display the real source symbols to the left and right of the text: `**`, `*`, backticks, `~~`, `==`, `^`, `~`, `<u></u>`.
Since 2026-10-31, each symbol is a `notaSyntax` inline atom node with a real document position, and can move and be deleted between
same-shaped delimiter characters; CSS keeps them in the body text's normal `inline` formatting context and inherits font,
font size, and line height, no longer creating an independent `inline-block` line box. The latter would make WebKitGTK recompute baselines
between adjacent bold/italic text boxes. Atom nodes are excluded by `toMarkdown.runner: () => {}` and will not be written back to the file
duplicated with mark's own delimiters.

- The same batch on 2026-10-31 adds **retroactive pairing**: after text changes, rescan the current plain-text paragraph; if `18*` comes first and then
`*` is added before it, it immediately becomes emphasis; `**` / `==` / `~~` etc. share the same `noticeTable`.
Only simple complete pairs with no existing mark, no escaping, and no nesting are handled; complex structures are still left to the Markdown parser.
- A selection change that leaves a text block also re-parses **the block being left**. This is the mobile path: after
typing `**1**`, a finger tap in another paragraph produces a selection-only transaction, and the departed paragraph is
promoted to real strong text before the new caret settles. Re-parsing only the destination paragraph is insufficient.
- Empty-paragraph serialization skips empty paragraphs only at the **top-level root**. Empty paragraphs in list items, blockquotes, and table cells must be preserved,
otherwise GFM list serialization throws an error when reading `children[0]`.
- The GitHub Alert title is also the real text of the first paragraph. When the cursor is not in the marker, display the type label; when the cursor enters
the `[!TYPE]` marker range, expose the raw source while keeping a non-editable icon + type label immediately before it. The Alert frame and body remain
rendered, so the title is always visible, selectable, and editable rather than becoming a bare source block.
- 2026-11-01, aligned with Typora: both Alerts and normal blockquotes express quotation only through the left border, and no longer additionally draw
`>` / `»` source corner badges; when editing `[!TYPE]`, show plain source with no background color and no border, and the Alert itself no longer
nests a rounded card. The title editing state is determined by the selection overlapping the marker's character range; once the cursor enters the body text, it immediately restores
the type title. The criteria are in `tests/instant-render.test.ts` and `tests/github-alert-edit.test.ts`.
- The real character nodes of inline marks block WebKit's native cursor navigation; Left / Right / Home / End
are now handled by the editor according to Typedown's full source-character offsets at boundaries. Inactive tokens remain as zero-width nodes,
so moving left from subsequent body text first shows the closing group and stops outside it, then enters `**the*|*`,
`**the|**`, and the body text in order; pressing Left from the start of formatted body text first stops at `**|the**`, then passes through the two opening stars
to the true start of the line. Right passes through the closing group in the reverse order. After fully typing `**1**`, the landing point is after the right group.
The inline formula editing state is displayed in
the same source language: `$` uses a weakened foreground color, LaTeX source keeps the emphasis color, and the preview is still in the dark floating layer below.
Both the left and right edges of inline source naturally exit the formula: pressing Left at the beginning lands before the formula, and pressing Right at the end
lands after the formula, so subsequent body text will not mix into the LaTeX content. `$…$`, `\(…\)`, `\[…\]`
the three delimiters share this coordinate rule; when the source ends with a backslash, the closing `$` gets pure display spacing,
to avoid looking like a `\$` escape or sticking to the command.
- ⚠️⚠️ **The names in that table are the ids of marks in the schema**, not Chinese, not node names, and **not the names in Markdown syntax
either**: italic is **`emphasis`**, **not `em`**. This is where things went wrong on 2026-09-26—the symptom was "bold
`**` shows up, but italic `*` never shows up", **silently wrong for one version**. Two lines of defense: `tests/mark-hint.test.ts`
checks the table against the **real preset** ids + at runtime, if `console.warn` cannot be obtained (report only once, otherwise it would flood the screen every time the cursor moves).
- ⚠️ Symbols stay consistent with serializer output: bold/italic write `**`/`*`, highlight `==`, strikethrough `~~`,
superscript/subscript `^`/`~`, underline `<u>` / `</u>`. Left and right symbols are declared separately and must not be forcibly reused as the same string.
- ⚠️ **Install only on editable instances** (the `create.ts` sentence `readOnly ? [] : [markHint]`): there are two read-only instances
(the split-screen preview and the offscreen instance for exporting HTML); installing it would add extra `**` in the preview and also carry it into exported files.
This is also why `editor/export.ts`'s `摘掉的属性` **does not have** `data-markhint`—it was not attached,
so there is no second place to remember.
- ⚠️ Display only when **the cursor is a single point** (do not display when selecting a range, the same criterion as `instant-render.ts`);
`appendTransaction` maintains left and right atom nodes according to the mark at the cursor, and `***又粗又斜***` will get two groups
of addressable `notaSyntax` nodes.
- ⚠️ **2026-10-31 added a glyph stability layer** (`editor/plain-syntax.ts`): incomplete `**1`, `==1`
such ordinary text is not yet `notaSyntax`, but Adwaita Sans's contextual ligatures make adjacent `*` / `=`
render at different grayscale levels on WebKitGTK, visually appearing to bob up and down. The plugin only attaches `.nota-syntax-text` to consecutive punctuation runs in the block containing the cursor,
and together with the confirmed `.nota-syntax-marker` disables ligature and kerning;
code, links, and escaped punctuation are not handled. Windowed pixel check: before the fix, the dark pixel areas of the two stars were 89/99,
after the fix they are 70/71, with the same bounding box of 12–13×13; the horizontal lines on both sides of `==1==` stay on the same baseline.
- ⚠️ **No longer using widgets since 2026-10-31**: the left symbol is placed before the start of the body text and the right symbol after the end of the body text,
both are real atom nodes of `marks: ""`, so they have document positions and can be moved and deleted character by character.
BUG-65's position convention is unchanged; CSS's normal font weight / upright style ensures they are not darkened by bold or heading typography.
⚠️ **Why the right symbol cannot use `::after`**:
`::after` is drawn **inside** that piece of text, so when the cursor stops at the mark's **end point**, it is blocked on the **left** by it (`你好|*`),
looking like "stuck inside italic and unable to get out" (the user's exact words: "The cursor cannot move to the right side of `*` on the right. Because here `*` is no longer a real entity").
The atom node's document position clearly falls after the body text, so when the cursor is at the end of the paragraph it is drawn as `你好*|`.
⚠️ **The convention was set by the user with two Typora screenshots**: screenshot 1 `*你好*|`, screenshot 2 `*你好|*`—**both symbols are present**,
and the cursor can move on both sides; they disappear only when the cursor moves away. ⚠️ **The functional side is consistent with it**: typing at the end of the paragraph lands **outside** the italic.
⚠️⚠️ **There was one rollback midway**: on that day, what was done **first** was "do not draw that cell at the end of the paragraph at all" (`扫一段` tightened, and the comment said
"the cursor's position is lying"), and **it was overturned by those two screenshots the same day**—avoiding drawing is not what Typora does. It has been reverted,
and the boundary convention is back to the original. ⚠️ The criterion `tests/mark-hint.test.ts` has **35 items**.

**② The space after an atom (`editor/atom-space.ts`)**—visual inspection on 2026-09-26 found: when an inline formula is immediately followed by
a space, that space on save is **U+00A0** (non-breaking space, `cat -A` contains `M-BM- `), not the space the user typed;
in the same file, the line where "both sides are ordinary text" has a normal space—**it only happens after inline atom nodes**.

- The root cause is **WebKit**: when the editing engine inserts a space after a **non-editable inline element** (formulas, images, these `contenteditable=false`
atoms), it switches to a non-breaking space—it is afraid that this space next to a non-text element will be collapsed. The cost is that this NBSP
becomes **a character in the document**: non-breaking, invisible, and never typed by the user.

⚠️⚠️ **The fix went through three versions, and the first two were wrong**—this paragraph is worth reading in full before touching this file:

| Version | Approach | Why it does not work |
|---|---|---|
| One | Intercept with ProseMirror's `handleTextInput` / `handleKeyDown` | **In the windowed test, that space is lost**: the interception inserts a normal space, and the browser clears it in **the immediately following edit** (WebKit originally changed it to NBSP precisely to keep it from being cleared). Unit tests all green, real window loses the character |
| Two | Attach a tree transformer to `$remark("nota-atom-space", …)` | **Silent no-op**: unified's `stringify()` **only calls the compiler and does not run transformers** (`unified/lib/index.js:995`), while Milkdown's serializer goes through exactly `remark.stringify(...)` (`@milkdown/transformer/lib/index.js:374`). `tsc` is clean, unit tests all green, no error in the window, **and it never executed once** |
| Three (current) | Wrap a layer of **`handlers.text`** (`mdast-util-to-markdown`'s public extension point, passed through as-is by Milkdown) | Takes effect only in the **serialization** pass; inside the editor, leave it to WebKit |

- The third version's criterion is very tight: **the NBSP at the start of a text node + the previous sibling is an inline atom**, both are required.
NBSPs elsewhere are never touched (ones the user pasted in or wrote into formula source are their content).
⚠️ The names in that "inline atom" table are **mdast node names during serialization**, copied from upstream `toMarkdown`:
`inlineMath` / `image` / **`break`**—⚠️ **hard break is `break`, not `html`**; writing it wrong will not report an error,
it will simply never take effect.
- ⚠️ **Cost (recorded honestly)**: **that character in the editor is still NBSP**—`Ctrl+F` searching for `A$bb$ B` will not find it,
and copying it out also carries NBSP. This is **the price paid in exchange for "the space will not be lost"**.
- ⚠️ **This was not introduced by this change**; it is a long-standing problem with inline formulas (the bytes from that visual inspection are still in `h1.md`).

**Measured (2026-09-26, headless `:98`, `od -c` reads the on-disk bytes; actions and criteria see `docs/06` §5.22)**:

```text
装  handlers.text 的包装：  打 `A$bb$␣BCD` → 文件 `A$bb$ BCD`   （0x20）
摘掉那个包装（A/B 对照）：  同一次动作 → 文件 `A$bb$\302\240BCD`（C2 A0 = U+00A0）
```

⚠️ **That control must be done**: without it, you cannot tell "the wrapper took effect" from "WebKit did not insert NBSP this time".

### 4.12 The front matter at the beginning: **does not enter the editor** (`editor/front-matter.ts`, 2026-09-26)

⚠️ **This item is the heaviest member of the §4.7 family: it destroys data, and destroys it very quietly.**
`---` is called a **thematic break** in CommonMark, so a piece of YAML front matter entering the editor is "a thematic break
+ body text", and on output **the closing `---` line is eaten and `theme: seriph` is treated as a setext heading**:

```text
存盘前                     打开再存盘之后
---                        ---
theme: seriph     ⇒
---                        ## theme: seriph
```

the user did not type a single character, yet the front matter in the file is gone—and **it was not visible in WYSIWYG in the first place**
(it looks just like body text). **For the root cause and measurement record, see `docs/07` §4 BUG-39**.

⚠️ **2026-10-04 (item 63)**: `front-matter.ts` **exports one more `前置块行数()`**—
`editor/headings.ts::extractOutline` uses it to skip the leading front matter (**only this one criterion remains**,
"what the outline hides" and "what the editor hides" will no longer disagree; both the BUG-32 scenario and the "`---` not closed" fallbacks hold naturally).

**The fix is to "preserve it as-is at the boundary"** (`editor/front-matter.ts`, two pure functions):

| Entry point | What it does |
|---|---|
| Create instance (`defaultValueCtx`) / `setMarkdown` | Cut off the leading segment and store it in a closure variable, **feeding only the body text** to the editor |
| What `getMarkdown` / `onChange` report | **Splice the cut-off segment back as-is** (the caller always sees the whole document) |

- ⚠️ **It holds the original text slice** (including the opening and closing fence lines, together with newlines), not re-joined lines—CRLF,
trailing spaces, and indentation style are not changed by a single byte. **The blank lines after the fence are also included**: if those lines are not
preserved on this side, the editor will casually delete the blank lines at the start of the body text, so "open and save" is off by one byte again.
- ⚠️ **The criterion is conservative** (`---` is first of all a thematic break): the first line must be `---`, and a closing fence must be found later
(`---` or `...`), and the lines in between **look like a YAML mapping** (`键: 值` / comments / indented continuation lines).
If unsure, **return it as-is** (equivalent to today's behavior). Known false positives are written in the `front-matter.ts` file header.
- ⚠️ **Read-only instances also cut it**: the split-screen right preview and the offscreen instance used for export should likewise draw only the body text—front matter
is metadata and should not appear in the preview or exported HTML (previously it was drawn as a thematic break + a level-two heading).
- ⚠️ **Source mode (CodeMirror) does not go through here**: it holds the original text, and those lines remain visible and editable as before.
- ⚠️ **It is neither visible nor editable in WYSIWYG**, so a **notice bar** is attached above the body text
(`.editor-frontmatter-note`, `ui/EditorPane.tsx`, drawn only on this side). Without explaining it clearly,
the user would think the first few lines were lost.
📌 **2026-10-04 (item 64) that notice bar was replaced with an editable banner** (`.editor-frontmatter`,
`ui/EditorPane.tsx`, still drawn only on this side): title + an "Edit / Done" button (toggling that block
`<textarea>`) + a **two-step confirmation** "Delete" (the first press turns the button into "Confirm delete", and after 4 seconds of no use
it undoes itself). ⚠️⚠️ **Clearing ≠ deleting**: typing the box empty **does nothing** (erasing the user's front matter
is the one mistake this cell must never make). ⚠️ **Commit on every keystroke, no debouncing**—the cost is one undo per
keypress, in exchange for "never a single change goes unrecorded".

📌 **2026-12-06: the editor surface is an inline CodeMirror view, not a textarea.** It participates in normal document
flow and has **no fixed pixel or viewport height**. The scroller uses `max-height: none` and `overflow: visible`, so a
long YAML block grows with its content instead of creating a short internal viewport that can overlap following body
text. Empty front matter still reserves one line through relative `min-height`.
- ⚠️⚠️ **It goes through `runCommand("frontMatter", …)`, not `markdownUpdated`**—
`create.ts::写前置块` **directly calls `onChange`**. Reason: `markdownUpdated` only triggers on
`markdown !== prev`, and the edit that only changes front matter **serializes body text with not a single character
changed**, so that listener never fires—the document would never be marked dirty, and autosave would **silently drop this change**.
⚠️ Therefore `frontMatter` is the **only exception** on `EditorCommand`'s whitelist (it changes document text,
not the document tree ⇒ **does not enter the undo stack**); the reason is written in that union type's doc comment, and at the type level it uses
`表内命令 = Exclude<EditorCommand, "frontMatter">` Keep it out of the menu table.
- ⚠️ **Echo suppression** (`前置块基准Ref`): the banner records "which normalized front matter the document currently has
as its text", and when the editor feeds the same copy back in, it no longer overwrites the cell the user is typing in.
- ⚠️ **The cost is recorded honestly**: the word/line count **includes the front matter** (it counts the entire text).
That convention is in `ui/outline.ts` §8.2 and **has not been changed**—a few extra characters counted for a few lines of metadata
is lighter than "the statistics don't match the file".

**Measured (2026-09-26, headless `:98`, `od -c` reads the bytes written to disk; actions in `docs/06` §5.23)**:

```text
文档：---\ntheme: seriph\n---\n\n# 写了主题的一份\n\n正文一页\n
所见即所得 Ctrl+S → md5 09ca065a…（与存盘前**一字不差**）
切源码模式 → Ctrl+S → md5 同上；切回所见即所得 → Ctrl+S → md5 同上
Slidev 面板（改之前是「这份文档没写主题…」）：
  首行    已检测到 Slidev 53.0.0，可以打开预览。
  主题包  找到了 `@slidev/theme-seriph`
```

⚠️ The last two lines are **the acceptance criteria for this chain**: Slidev's theme is written in the front matter,
and that is the root cause of the panel not being able to read `theme:` (the plugin reads the backend mirror, and it has long been absent from that mirror).
⚠️ Before the fix, saving the same document once turned it into `---` + blank line + `## theme: seriph`.
⚠️ **By the way**: the first line of the panel is the **`ready`** cell of the probe—in the table in `docs/07` §1
it originally said "the `ready` cell has still never been seen in the UI", and **that sentence is hereby overturned** (see that side and item 46 for the change).
⚠️ It only shows that the **probe** passes: clicking "Start Preview" is what actually starts `npx @slidev/cli`, and **that step was not done**.

### 4.13 Four inline marks + block-level raw HTML (`editor/inline-marks.ts` / `editor/html-block.ts` / `editor/html-block-view.ts`, 2026-09-27)

This section covers the six ⬜ cells in §3 (highlight / superscript / subscript / underline / HTML tags / comments).
**The six cells are split into only two files**, because there are only two kinds of criteria:

- **The four inline ones** (`==高亮==` / `<sup>` / `<sub>` / `<u>`): **none of them has
native syntax in markdown**—`==…==` is an extension outside GFM, and the other three are simply HTML tags. So they are
**four instances of the same problem**, and one table + one loop is enough (`inline-marks.ts`'s `标记表`).
- **Block-level raw HTML and comments**: **they are the same kind of thing in mdast** (`remark-parse` produces
`html` nodes for both), and the only difference is what they look like in the body (`<!--` starts with a comment, which is a pure function
`是注释`). Opening a separate node for it would require a whole extra set of parse / serialize / spec, and buys nothing.

#### ① The four inline ones: **missing any one of the four layers is a silent failure**

⚠️ This is the **entire point** of this section. Inline marks must pass through four layers, and **each layer has its own independent list**:

```text
markdown ──remark-parse──▶ mdast ──$remark 转换器──▶ PM 文档树
   ▲                                                      │
   └──── remark-stringify 的 handlers ◀── toMarkdown ─────┘
```

- **The parsing pass**: `remark-parse` does not recognize `==x==`, so it relies on its own `$remark`
(`行内标记解析`) to **split by source code** (`切文本`: use a regex to scan out candidate fragments, then filter by switches).
- **The mdast pass**: this repo defines four node types itself (`notaHighlight` / `notaSuperscript` /
`notaSubscript` / `notaUnderline`), which **live only "between this parse and this serialize"**
and never enter files or the clipboard.
- **The PM pass**: four `$markSchema`, and `parseDOM` / `toDOM` recognize **real HTML tags**
  （`mark` / `sup` / `sub` / `u`）。
- **The serialization pass**: `remark-stringify` only recognizes mdast type names, so each of the four nodes needs a
`handlers` entry to stitch that piece of text back together (`行内标记处理器`).

⚠️⚠️ **In `标记规格`, `标签` and `html标签` are two different things** (split apart on 2026-09-27):

| Field | What it is | Who uses it |
|---|---|---|
| `标签` | **PM's mark name** | `$markSchema`'s id, `CommandState` / `FormatBar`'s keys, `命令名表` |
| `html标签` | **The element name actually rendered in the editing area** | `parseDOM` / `toDOM` |

Originally one field served both purposes, with two consequences: ① the editing area rendered something like `<highlight>`, a **browser-unknown**
custom element, so CSS could only be written against that custom name (`highlight { … }`, which looks like it works but is semantically wrong);
② `<sup>` / `<sub>` **come with built-in typography** (`font-size: .75em` + `vertical-align`) that used to be free,
and once the tag name was replaced with a custom one, that typography was **lost along with it**.

⚠️ **The underline input rule conflicts with `gfm`'s strikethrough rule**: `gfm`'s strikethrough rule only requires
"the first `~` is not preceded by `\w`", and JS's `\w` **does not include Chinese characters**—so `张~2~` gets grabbed by it first as
strikethrough. Therefore this repo's input rule **must place `.use()` before `gfm`** (input rules are tried **in registration order,
first match wins**). ⚠️⚠️ **But that only fixes the "typing" half**—"open/save" goes through micromark
tokenization, where the same tilde gets grabbed a second time; see ⑤ below (BUG-48).

⚠️ **Highlight must block one escape when saving**: `remark-stringify` writes a leading `==` as `\==`
(it fears it is other syntax), so `不转义行首等号`'s `handlers.text` wraps it once to put it back.

⚠️ **The cost is recorded honestly**: the four marks are written to disk as **HTML tags** (`<sup>` / `<sub>` / `<u>`)
or extension syntax (`==…==`)—**not all markdown renderers recognize them**. This is the price that must
be paid for going "from nothing to something"; removing it would mean these four cells stay ⬜.

#### ② Block-level raw HTML: **what is fixed is a real defect: the whole document won't open**

⚠️ This is not "adding a feature", it is "patching a hole":

```text
doc.content 是 "block+"                    ← preset-commonmark/lib/index.js:414
而独占一行的 HTML 在 mdast 里是 root 的直属孩子，preset 给它的 htmlSchema 却是
group:"inline", inline:true                ← 同文件 :1510
⇒ createAndFill 失败 ⇒ Cannot create node for doc ⇒ 整篇文档打不开
```

**The trigger threshold is absurdly low**: a file **only needs to start with a line of raw HTML** (even if a large block of normal body text
follows) to trigger it. The fix is to give it its own node at **block-level positions** (`group:"block"`,
`atom`, `defining`), and the converter `块HTML转换` is responsible for changing the type of `html` at those positions.

⚠️ **Not a single byte of the inline ones is touched**—the two in `甲<u>乙</u>丙` still belong to the preset's
`htmlSchema`; taking them over would turn **one sentence into three blocks**. The criterion is "the parent node is in `块级容器`",
and that table is an **exhaustive** list of four (`root` / `blockquote` / `listItem` / `footnoteDefinition`);
**newly introduced container types will fall into the inline branch**—which is exactly the safe direction.

⚠️ **Since 2026-10-25 the editing area safely renders HTML**. The document node is still the original atomic node, and the source still lives only in
`attrs.value`; `html-block-view.ts` only takes over display. DOMPurify uses a controlled tag and attribute whitelist,
preserving content commonly used in READMEs such as centered paragraphs, headings, images, badge links, tables, and details blocks, while rejecting scripts,
iframes, forms, SVG, inline styles, event attributes, and dangerous URLs. On 2026-12-12 the whitelist grew to 62 tags: `bdo`, `cite`,
`dfn`, `rp`, `rt`, `ruby`, `strike`, `time`, `tt` and `wbr` were added,
together with the `dir` and `datetime` attributes used by `bdo` and `time`. Relative image paths are resolved against the current document directory.
The floating `HTML` button allows editing the source within the block, and the content is written back to `attrs.value`, so undo, autosave, and source
mode share the same source of truth. Export continues to read the rendered body DOM, but removes the source edit box and toggle button.

📌 **2026-12-13 direct HTML input**: a complete block-level HTML fragment typed
as plain text converts on Enter, and pasting the same fragment as plain text
also creates the HTML block. Inline-only fragments remain ordinary text.

📌 **2026-11-01 remote image caching**: after an HTML image loads successfully for the first time, the view layer uses CORS `fetch`
to read the same resource and convert it into an in-memory data URL (up to 32 entries). Switching documents destroys and rebuilds the NodeView;
on return, if the cache hits, `<img src>` is directly replaced with the data URL, so badges no longer go blank first and then wait for the network again.
When the server does not provide CORS, caching is skipped and the original remote address continues to be used. This does not change `attrs.value`, nor does it change
the security whitelist; the CSP's `connect-src` therefore allows both `http:` / `https:`.

#### ③ Where the criteria are

| File | Count | What it watches |
|---|---|---|
| `tests/inline-marks.test.ts` | **37** | `切文本` / `行内标记转换器` / round-trips of the four specs / stacking (BUG-48, one group per path) / half-overlap and pairing guards (BUG-50, see ⑥) |
| `tests/html-block.test.ts` | **21** | NodeView registration keys / `是注释` / `块HTML转换` (including `paragraph(html)` wrapping) / typed block-level HTML recognition / round-trips of real `unified()` + real `ParserState`/`SerializerState` |
| `tests/html-block-view.test.ts` | **14** | Tag / attribute whitelist and `href` / `src` second address gate |

✅ **Checked at the evening window on 2026-09-27**—the five cells in `docs/10` §3 (highlight / superscript·subscript / underline /
HTML tags / comments) **flipped from 🟡 to ✅**: the criterion is the **byte difference in the saved markdown** (highlight `+4`,
underline `+7`, superscript `+2`, subscript `+2`; the editing area's yellow background / real underline / raised / lowered all render correctly),
and a document containing a standalone-line `<div>` and a standalone-line comment also opens normally and is displayed as "gray-background monospace source"
(screenshot `B1-乙.md.png`). ⚠️⚠️ **But those two tests were green at the time, yet both of these things were broken**—
see ④ below for the root cause; **this is the cleanest example of "all pure-logic criteria green ≠ usable"**.
⚠️ The file header of `html-block.test.ts` records a **tooling pitfall that was stepped in before**:
`doc`'s `toMarkdown` **must not `closeNode()` itself** (the `root` layer belongs to
`SerializerState.build()` to collect); collecting it once yourself makes every round-trip throw
`Stack over flow, cannot pop on an empty stack.`, while **the product code has nothing wrong with it at all**.

#### ④ ⚠️⚠️ Two registration traps that only surfaced when the window was opened (BUG-46 / BUG-47, evening of 2026-09-27)

**Both of these are "tests all green, types clean, UI completely dead"**, and they are written here because **anyone touching this area will
step in them again**—when fixing a bug and adding one line of `.use()`, it is very hard to see what is missing.

**① `$markSchema` / `$nodeSchema` return a tuple, and both halves need `.use()`** (BUG-46):

```ts
const 规格 = $markSchema(标签, schema)   // 类型上像"一个插件"，其实是 [schemaCtx, plugin]
```

⚠️ **The ctx element in the first half is itself a `MilkdownPlugin`** (`$Ctx<T, N> = MilkdownPlugin
& { key: SliceType<T, N> }`），而 `$markSchema` 内部要 `ctx.get(schemaCtx.key)(ctx)`—
**only by `.use()`-ing it as well does that key get injected into the ctx container**. `.use()`-ing only the second half results in
`editor.create()` directly throwing `Context "highlight" not found, do you forget to inject it?`,
and **the entire editor fails to start** (the UI's "Preparing editor…" never stops + an "Editor failed to start" message).
Upstream flattens it itself: `@milkdown/preset-commonmark/lib/index.js` in `[…].flat()` (around :1597).
⚠️ Therefore the two occurrences of
`as unknown as MilkdownPlugin` (flattening the tuple) in `editor/inline-marks.ts` and `editor/html-block.ts` **must not be deleted**; the reason is written in each file header.
⚠️ **Why it stayed hidden**: type checking passes; `tests/inline-marks.test.ts` is called directly via
`一.ctx(ctx)`, **bypassing `.use()`**, so those 21 tests stayed green the whole time.

**② `$command` returns a single plugin, and registration happens inside its own body** (BUG-47):

```ts
const 插件 = $command(key, cmd)   // plugin.key = cmdKey 与 create(cmdKey, cmd) 都在 body 里
```

⚠️ Only if `.use()` is passed do those two lines run; without `.use()` there is `plugin.key === undefined`, and the commands are **never
registered into `commandsCtx`**. So clicking the button once → `callCommand(undefined)` →
`CommandManager.call` → `container.get(undefined)` → **`undefined.id`'s TypeError**—
and this sound falls inside `editor.action`, **with no try/catch**, so **nothing appears in the UI**.
⚠️ The fix is to add a line of `.use(行内标记命令)`; ⚠️ it **is not governed by the "inline extensions" switch in settings**
(that switch governs **parsing**, while these four are **commands**—two different things).
⚠️ **The criterion for both traps is not reading the code**: open the window, click once, and see **whether the file bytes changed**.

#### ⑤ ⚠️ The third thing surfaced when opening the window: `gfm` grabs `~x~` as strikethrough (BUG-48, fixed the same night of 2026-09-27)

⚠️ The two in ④ say "missing registration makes everything dead"; this one is exactly the opposite: not a single registration is missing, all three traps are avoided,
**types and tests are all green**, yet **the bytes saved to the file are still wrong**. The lesson in one sentence: **winning the input-rule race ≠ winning all the way through.**

**Symptom** (measured by the user on 2026-09-27 against a combination matrix): click subscript in the menu, type `H~2~O`,
**the screen is completely correct** (`<sub>` is laid out properly), but **after saving, the file contains `H~~2~~O`**—one extra
tilde; and opening that file again turns it into **strikethrough**. ⚠️ A document using only one mark
(`普通 ==高亮== 普通`) round-trips fine, so it is very easily let go with "I tried it casually and it was fine".

**Root cause**: `~x~` (this repo's subscript) and `~~x~~` (GFM's strikethrough) compete for **the same character**, and the two paths
each have their own referee:

| Which path is taken | Who sees `~下~` first | Why |
|---|---|---|
| **Typing** | This repo's input rule | `.use()` is ordered before `gfm`, **first match wins** ✓ |
| **Open / save** | `gfm`'s strikethrough | That path goes through **micromark tokenization**, and `remark-gfm`'s `singleTilde` **defaults to true** (a single tilde also counts as strikethrough) ✗ |

⚠️ So "the input rule must be ordered before `gfm`" only fixes the typing half, **not the parsing half**.
The fix is in two places, both in `editor/inline-marks.ts`:

1. **Turn off `singleTilde` on the parsing side** (`GFM选项`). ⚠️ **No need to swap plugins or re-register**:
`remarkGFMPlugin`'s options are stored in its own ctx slice (the implementation of `$remark`), and
the line `@milkdown/core/lib/index.js:139`
`reduce((acc, plug) => acc.use(plug.plugin, plug.options), remark)` already uses the options
as the second argument of `unified().use()`—`remark-gfm` relies on exactly this to hand `singleTilde` to
micromark (what reads it is `micromark-extension-gfm-strikethrough/lib/syntax.js:20`).
So one line of `ctx.update(remarkGFMPlugin.options.key, …)` in `create.ts`'s `.config()`
is enough (`关掉单波浪号删除线`).
2. **Remove isolated `\~` on the serialization side** (`不转义孤立波浪号`): tildes in the body used to **always**
be escaped (`甲 ~ 乙` saved as `甲 \~ 乙`, the same family of noise as `\#标签` / `\==重点==`).
⚠️ It **only removes those proven harmless**—paired `\~\~`, ones adjacent to subscript delimiters, and ones that are themselves subscript
content are all kept as before: removing them would make the tilde **merge with its neighbor into one mark**, and on reopen the text would be eaten
or the meaning would change. The criteria (three of them) are written on that function.

⚠️ After turning it off, this repo's semantics align with Typora: **`~x~` = subscript, `~~x~~` = strikethrough**, with no conflict
(`singleTilde:false` only requires strikethrough to come in pairs; `~~x~~` has not changed a single character).

⚠️⚠️ **The real lesson on the test side is in the tooling, not the assertions**: the newly added fourth group (the eight stackings of that matrix)
was initially **green all three times**—because that test's `unified()` chain **did not install `remark-gfm`**, while the product does
(`create.ts`'s `.use(gfm)`). After adding `.use(remarkGfm, GFM选项)`, `H~2~O` →
`H~~2~~O` and `甲 ~ 乙` → `甲 \~ 乙` turned red on the spot. ⚠️ **Test tooling inconsistent with the product chain ⇒ false green**,
the same family as the two in ④ (there it was one missing `.use()`; here it is one missing plugin). ⚠️ Therefore in that test
`.use(remarkGfm, GFM选项)` uses **the same constant as the product**—if both sides each wrote their own literal,
changing one side would not change the other, and this test would again be talking to itself.

⚠️ **One known boundary remains** (pinned honestly, not pretending it is fixed): the kind where **the content itself is the delimiter**
(subscript content `~` → `~~~`, highlight content `=` → `=====`, superscript content `^` → `^^^`) **does not round-trip**.
It is a direct consequence of the fourth boundary at the start of this section ("the same symbol cannot appear again in the content")—this repo's regex
**does not understand backslash escapes**, so this way of writing it simply cannot be expressed. Users cannot type such a document (neither the input rules nor
`切文本` will produce it); the only real source is "manually edit the source and reopen". Truly fixing it would require making the regex understand `\`,
which is on the order of "writing your own inline parser".

#### ⑥ ⚠️ The fourth thing measured in passing while investigating ⑤: a mark nested inside `<u>` fails to pair (BUG-50, fixed in the same batch that night)

⚠️ **The hidden trap in this one is that "the byte-level criterion still passes green"**: `<u>` and `</u>` are two
**inline HTML atomic nodes** in mdast, and when pairing fails they **are preserved as-is**, so "open and save, bytes unchanged"
not a single character off—**what is lost is the layer in the editor**: the segment that should be underlined shows on screen as
the literal `<u>` and `</u>`, with **not a single underline mark**. ⚠️ And **this repo itself can produce
such source text** (underline + highlight is a legal combination, and the serialization side emits exactly `<u>下==高==下</u>`),
so the symptom is "**a file we wrote ourselves cannot be read back by ourselves**".

**Root cause**: when `并下划线()` scans the nodes "in between", the criterion is `是容器(一)`, and

```ts
function 是容器(节: MarkdownNode): 节 is 有孩子 {
  return Array.isArray((节 as 有孩子).children);
}
```

—**"has `children`" is meant to express "block-level"** (paragraphs, headings, lists), but **inline nodes also carry
`children`**: the repo's own `notaHighlight` / `notaSuperscript` / `notaSubscript`,
as well as upstream's `emphasis` / `strong` / `link`. Encountering them triggers `break` ⇒ the entire pairing is abandoned.
⚠️ In other words, this guard **treats "the user is genuinely writing HTML" and "a layer of markup is nested inside an underline" as the same thing**.

**Fix**: replace the criterion with an exhaustive **block-level node table** (`块级节点`), in the same direction as `html-block.ts`'s
`块级容器`—anything not in the table counts as inline and is not treated as a boundary. ⚠️ The table **deliberately omits `html`**:
the inline `<u>` / `<br>` are themselves of type `html`, and listing them would make `<u>a<br>b</u>` fail to pair as well.
⚠️ **A real block-level node in between still prevents pairing** (that behavior is unchanged by a single character, and the test case remains).

**Re-verification**: open `<u>下==高==下</u>` in a window → the first line is **genuinely underlined** (`高` with a highlight background),
and there are no literal tags in the UI; after `Ctrl+S` it is 51 bytes, and the md5 is identical before and after saving. The tooling side pins three things:
a half-overlapping **mark set**, `strong` not counting as a boundary, and real block-level nodes still not pairing.

⚠️ **One thing measured clearly along the way (not a defect, but pinning down the status quo)**: a genuine **half-overlap**—highlight on
`[0,2)`, superscript on `[1,3)`, with the character in between carrying both layers—**cannot be expressed in markdown syntax**
(`==a^b^==^c^` can only be "two adjacent groups"), so the serializer must split it itself. In practice it splits correctly,
reopening and saving is character-for-character identical, and **the mark set of each segment matches the original**. Users can easily create this
shape in the window (select `ab` and click highlight, then select `bc` and click bold), so all three are pinned into the fifth group.

### 4.14 Smart punctuation + autocorrect (`editor/smart-punctuation.ts` / `editor/auto-correct.ts`, 2026-09-27)

This section covers the two ⬜ cells of `docs/10` §8. They are discussed together because they are **the same kind of thing**:
both modify **the few characters the user is currently typing**, and neither touches existing text. ⚠️ But they **modify different layers**,
and that is exactly where they differ:

| File | What it modifies | What it hooks into | Settings |
|---|---|---|---|
| `smart-punctuation.ts` | **The shape of the character** (whether `--` is an en dash or two hyphens) | Input rules (`Input` tier) / display decorations (`Render` tier) | Six fields, **long since existing** |
| `auto-correct.ts` | **The spelling of the word** (`teh` or `the`) | Input rules | One field, **newly added on 2026-09-27** |

#### ① Smart punctuation: this cell is **paying off debt**, not writing from scratch

⚠️⚠️ In `settings/markdown.rs`, `smart_punctuation` / `smart_quotes` /
`smart_quotes_double` / `smart_quotes_single` / `smart_dashes` / `dash_style`
**the six fields together with that entire group of UI controls have been sitting there since 2026-09-24, and the whole repo has not a single consumer**.
Switch to "convert on input", turn all toggles on, and **not a single one** of the `--` you type will change. This is **the same account** as the
"value stored but nobody reads it" category in the §11.2 boundary table (the same as `autosave_seconds`, the same as the six appearance fields
fixed on 2026-09-25). This file is here to be the consumer.

The trade-off among the three tiers (`Off` / `Render` / `Input`, default `Input`) is **not "gentle / aggressive"**,
but **whether the user's bytes are touched**:

| Tier | Where conversion happens | What is written to disk |
|---|---|---|
| `Off` | No conversion | Original text |
| `Render` | **At the rendering step** (the editor's DOM) | **Original text** (`--` or `--`) |
| `Input` | At the moment of typing (`inputRules`) | The converted character |

⚠️ **None of the three tiers goes back and modifies existing text**: open an old document full of `--`, save it, and **not a single byte
is touched**. This is where the iron rule "never modify the user's bytes" lands, and it is also the reason the `Render` tier exists.

#### ② How `Render` achieves "display only, no character change"

**Decoration + hiding the original text, both halves are indispensable** (those two lines in `算装饰`):

```text
Decoration.inline(起, 止, {class: "nota-smart-hide"})   ← 把原文那两颗字符压成 0 宽
Decoration.widget(起, () => <span class="nota-smart-show">–</span>, {side: -1})
                                                         ← 紧挨着前面画出替身
```

| Which half is missing | Symptom |
|---|---|
| Only inline | No visible difference on screen (the original text is still there, just with no width—selecting and copying out still yields `--`) |
| Only widget | On screen it becomes `--–` |

⚠️ **`font-size: 0` rather than `display: none`**: `display: none` would make that segment take up no space at all,
and ProseMirror's cursor follows DOM text nodes—once the whole segment is zeroed out, when the cursor sits in the middle of the original text
**no insertion point can be found** on screen. `font-size: 0` likewise squeezes the width to 0, but the text node remains,
so PM's coordinate mapping does not go off. ⚠️ The cost is recorded truthfully: **the cursor is still invisible at the positions of those two original characters**.

⚠️ **`contenteditable="false"` and the `ProseMirror-widget` class are added by ProseMirror itself**
(those three lines in `prosemirror-view`'s `WidgetViewDesc`), so this repo does not need to write them—hence here we only handle appearance.

⚠️ **Decorations do not enter the document or the undo stack** (the same policy as search highlighting and block-marker dimming): drag the window,
type a character, and it is recomputed, while `getMarkdown()` still yields the two hyphens the user wrote.

#### ③ ⚠️⚠️ It breaks the "horizontal rule"—saved by `是横线骨架行`

**This is the single item in this section that most needs to be read**, and the only place in this family that **breaks a long-working old feature**:


```text
用户敲 `---` 走三次 handleTextInput：
  第 1 颗 → 前文 `-`     上游的分割线规则不中（要求正好三个），本文件的 `-{2}$` 也不中
  第 2 颗 → 前文 `--`    ⚠️ 本文件的 `-{2}$` 当场命中 ⇒ 变成 `–`
  第 3 颗 → 前文 `–-`    上游那条 /^(?:---|___\s|\*\*\*\s)$/ 再也认不出来
```

**The symptom is "typing `---` no longer produces a horizontal rule"** (a long-working old feature). The guard takes effect under the condition:
**when this line up to the cursor contains only whitespace and hyphens, do not convert** (that line-start state is exactly "the user is making a horizontal rule").

⚠️ **`inCodeMark: false` in `规则选项` must be written**: the default value of `prosemirror-inputrules`
is **`true`** (`this.inCodeMark = options.inCodeMark !== false`), and that guard looks like this
`if (!rule.inCodeMark && $from.marks().some(m => m.type.spec.code)) continue;`
—the default value makes `!rule.inCodeMark` always false, **rendering the entire guard ineffective**, meaning inside inline code
(`` `--` ``) it still converts as usual. Upstream's rule of "must fill the entire block" dodges this by shape, but these few rules in this file
only look at the few characters before the cursor, so they cannot dodge it.

⚠️ **In the `Input` tier, the input rules are reduced to only the three hyphen ones**: when `破折号 = false`,
`---` / `--` / `...` are all not attached. **Quotes no longer go through input rules as of 2026-10-23**: they need, within the same
action, to know the selection, the auto-inserted other side, and the character on the right, all taken over uniformly by `引号配对`'s
`handleTextInput`; if input rules were still kept, the latter would first land the quote as a single character, and the pairing plugin
would then be unable to get the original selection.

#### ③½ Quote pairing: insert the other side, skip over the closing quote, wrap the selection

| Situation | Result |
|---|---|
| Typing a double quote at line start or after whitespace / an opening bracket | Insert `“|”` in one go, cursor in the middle |
| Cursor sitting before an auto-inserted `”` and typing a double quote again | Insert nothing, cursor skips over the closing quote |
| Single quote after a letter (`don't`) | Only insert `’`, do not add the other side |
| Select a passage then type a quote | Place one on each side and preserve the original selection |
| Straight-quote glyph | Opening and closing are the same character; still decide insert / skip / single-insert based on preceding text and unclosed depth |

Code blocks / inline code, backslash escapes, and during composition all pass through. `off` / `render` tiers do not install
`引号配对`; `render` is still only drawn as a substitute by decoration, without modifying the document.
⚠️ "Skip over the closing quote" must be judged before "this looks like an opening-quote position": when the cursor is between `“|”`, the preceding character
is itself `“`, and reversing the order would insert another pair.

#### ④ Autocorrect: this cell previously **did not even have a definition**

⚠️ In `docs/10` §8, "autocorrect" is **a bare ⬜**, and nowhere in the repo says what it should be
("smart punctuation" at least has a whole group of fields and controls sitting there). The three policies were decided on 2026-09-27,
recorded on `settings/markdown.rs`'s `auto_correct`:

1. **Only a fixed table is recognized** (about forty entries). **No grammar checking, no sentence-initial auto-capitalization, no touching Chinese**
—the first two would require a whole lexical apparatus (part of speech, punctuation, proper nouns), and the cost of guessing wrong far outweighs the benefit.
2. **Act only at the moment the word-final whitespace is typed** (the trigger characters are ordinary space, Tab, and the browser-generated
NBSP), i.e. only modify
**the one word just finished**. It neither goes back to modify existing text nor modifies a word not yet settled (when `teh` is typed to `te`
it must not act—the user may have meant to type `tell`).
3. **Must be undoable**: goes through `inputRules`, and `Ctrl+Z` reverts to the original text in one step (`prosemirror-inputrules`
records the replaced original text in plugin state, so even "press backspace immediately after the change" can be reverted).
**This is the upper bound of the cost of "guessing wrong": one undo, not one data corruption.**

⭐ **There is only one inclusion criterion, and it is testable: the lowercase form is not a word in English.** Therefore
`cant` / `wont` / `wether` / `lets` / `its` / `were` **are none of them included**—their "wrongness" is merely
"the user may have meant another word", while they are themselves legitimate English words (`wont` is "habit", `wether`
is "wether"). Including them would produce the symptom of **changing correct into incorrect**, and that is the one mistake this table must never make.
⚠️ Conversely, the `dont` / `wich` / `teh` family are not words in any context.

**Case follows the original word** (`改词`, a pure function):

| Original word | Result | Criterion |
|---|---|---|
| `teh` | `the` | All lowercase |
| `Teh` | `The` | Only the first letter capitalized |
| `TEH` | `THE` | All uppercase |
| `tEh` | **Do not guess** (pass through as-is) | Mixed case = the user's **intentional** choice (camelCase identifiers, memes) |

⚠️ The cost of **the trigger character being only whitespace** is recorded truthfully: `teh,` followed directly by a comma **is not corrected**,
and one must wait for the user to type a space. The benefit is that "punctuation stays in place as-is" requires no extra code.

📌 **On 2026-11-01, browser E2E caught two errors in the old implementation (BUG-80)**: contenteditable
may write `U+00A0` at the end of a word, which the old rule did not recognize; also, `end` in the `InputRule` callback is the position of the trigger character
**before** insertion, while the old code subtracted one after insertion, so `teh` would land as `theh`. Now the regex captures the original whitespace
and writes back "correct word + original whitespace" together; `undo` of `command-table.ts` also first executes
`undoInputRule`, ensuring that one undo only reverts the replacement and does not delete the entire just-typed body text.

#### ⑤ ⚠️ The export path **must not pass smart punctuation**

`editor/export.ts` **builds its own separate read-only instance** and takes `pm.innerHTML` directly as the export result.
Passing `标点` in would mean writing `–` and that `--` squeezed to 0 width into the export file—
**the entire promise of the "convert on display only" tier (not a single byte written) would be broken through the back door**.
So that cell of `create-types.ts`'s `标点` explicitly states this.

⚠️ **The read-only preview on the right side of the split view must pass it** (`EditorPane` passes it): it displays the same
appearance as the editor's copy, under the same policy as `inlineMarks`—if the two sides differed, `--` would be `–` on the left and
`--` on the right, and the user would think the split view is broken. ⚠️ That cell's DOM **is not used for export**, so the two are not contradictory.

#### ⑥ Where the criteria are

| File | Count | What it watches |
|---|---|---|
| `tests/smart-punctuation.test.ts` | **43** | Pure functions (including **reconciliation** with Rust `Default`) / `扫标点` boundaries / `装饰清单` **position mapping** / quote-pairing transactions (insert pair, skip closing quote, wrap selection, apostrophe, straight quote) / assembly count |
| `tests/auto-correct.test.ts` | **21** | **Traverse the entire table** (prevent dead rows) / three case tiers / inclusion criterion / `词尾正则` boundaries (including NBSP and original whitespace preservation) |

📌 **As of 2026-11-01, both have had their main paths supplemented with browser E2E**: real `createEditor()`,
real DOM and CSS, real input events; smart punctuation verifies `a--b` and `---`, autocorrect verifies
`teh` → `the` and one undo. ⚠️ Still not re-verified in the target WebKitGTK window and with a real IME, so:

- ✅ **"Typing `--` turns into `–` on the spot" and "typing `---` still generates a horizontal rule" have been verified by Chromium E2E**;
- ✅ **"One undo after autocorrect restores `teh`" has been verified by Chromium E2E**;
- ⚠️ **The behavior that neither should trigger inside inline code has not been verified** (`inCodeMark: false` goes through the real view's
branch); the target WebKitGTK and real IME paths still need window re-verification.

⚠️ **On the `EditorPane` side, the policy is uniformly "rebuild the editor whenever any of the six fields changes"**: there was once an idea to hot-update the glyph and
dash style (they are read at the moment the handler is invoked, which looked like it could save a rebuild), but it was **abandoned**
—that would require the rules to read a mutable box plus an extra `set标点`, and "saving one rebuild" would buy a class of
**silent failure** (the glyph is changed but the live instance's closure still holds the old one), which is exactly the "settings seem not to take effect" that this repo dreads most.


### 4.15 Emoji: shortcodes + completion panel (`editor/emoji.ts` / `ui/EmojiDialog.tsx`, 2026-09-27)

This section covers the two cells of `docs/10` §3 "Emoji" and §8 "Emoji autocomplete". ⚠️ The two cells cover **two halves of one thing**,
and **share the same setting**:

| Component | When it acts | What it acts on |
|---|---|---|
| `Emoji表` | — | **Data** (503 entries, eleven categories). No logic at all; changing it requires reading nothing else |
| `emoji输入规则` | The space that types `:smile: ` | Replace those seven characters with 😄 |
| `补全插件` | When `:sm` is typed | Draw a candidate panel **on screen only**, **not writing a single byte** |
| `ui/EmojiDialog.tsx` | Menu "Format → Insert Emoji…" | A picker; after selection, hand **one character** to `run("insertText", …)` |

#### ① ⚠️ One toggle controlling two things is intentional

`settings.editor.emoji_autocomplete` (Rust-side default `true`; that cell in the UI has been sitting there since 2026-09-24)
**simultaneously** controls "shortcode replacement" and "completion panel". Splitting into two toggles looks more "orthogonal", but both
are "the editor meddling with the user's emoji input"—after splitting, the most common request ("leave my typing alone")
would become **turning one off while the other still pops up**. ⚠️ It is the first category of account in `docs/10` §11.2 (value stored but nobody reads it)
the repayment of that entry in `emoji_autocomplete`.

⚠️ **Changing this setting requires rebuilding the editor**: the `.use()` chain is fixed when the instance is created, so `emoji` went into
the dependency array of the `EditorPane` effect (same as `strict` / `physics` / `行内扩展` / `标点` /
that row of `自动更正`).

#### ② ⚠️ The input-rule regex is **exported as a constant** to prevent dead rows

```ts
export const 输入规则正则 = /:([a-zA-Z0-9_+-]{1,}):[ \t]$/;
```

Every shortcode in the table must be **typeable**, otherwise it is a dead row: "selectable in the panel, but never producible by typing."
The test (`tests/emoji.test.ts`) checks every entry in the table against **this one constant**, rather than writing its own separate
regex—on the day the two regexes drift apart, the test will stay green while users cannot type it.

⚠️ The quantifier is **`{1,}`, not `{2,}`**: the table contains single-letter shortcodes like `:x:` / `:v:` (in GitHub's
notation they are real; `x` is the ❌-ish one, `v` is ✔️). Writing `{2,}` makes the immediate symptom that these two
"are clearly there in the panel."

⚠️ That trailing whitespace **stays where it is** (`insertText(项.字符, 始, 终 - 1)`): `终` points to
after the whitespace; subtracting 1 gives the whitespace itself.

#### ③ ⚠️ The completion panel **only draws, never modifies**

The candidate panel appears when "the user **might** want to type an emoji"—at that moment they have not decided yet. If the panel actually wrote
something into the document (for example, first replacing `:sm` with a candidate), **a wrong guess would modify the user's bytes**, and in a way the user
never confirmed. Therefore:

- The panel uses `Plugin.view` + `replaceChildren`, **entirely on the screen tree**; the document tree is not touched at all;
- The position is computed fresh on every `coordsAtPos` (no caching—a cached copy is wrong after scrolling/line wrapping);
- **Mouse** uses `mousedown` + `preventDefault()`: without `preventDefault`, WebKit will
steal focus; once the cursor is lost, the insertion position is wrong;
- **Keyboard** uses `handleKeyDown` (up/down move the highlight, Enter/`Tab` accepts, `Escape` closes),
⚠️ during `event.isComposing` **always return early**—those keys do not belong to us while a Chinese/Japanese IME is composing.

⚠️⚠️ **In `apply`, `tr.getMeta(emoji补全键)` must be read first**: the two up/down key transactions only change "which entry is
highlighted"; **they do not modify the document**. Skipping this step and recomputing candidates directly from the document will reset it to entry 0 via "filter by prefix"
—the symptom is **pressing ↓ does nothing** (while pressing ↑ appears to "go back"). This is the most easily repeated mistake in this file.

⚠️ **Read-only instances do not attach the panel** (`emoji补全(emoji && !readOnly)`): clicking in the preview in the right split pane
would also pop it up, pure noise. **The input rule is still attached**—in read-only mode it is zero-cost dead code; removing it would add another branch.

⚠️ **The export path is unaffected**: `editor/export.ts` creates an instance of `readOnly: true` (the panel
is not attached in the first place), and the input rule only acts at the moment of **typing**; export is "remove `innerHTML` after creation."
(Compare §4.14 ⑤: smart punctuation **must** be explicitly not passed, because it has a `render` tier that changes the rendered
DOM—emoji has no such tier, so that prohibition is not needed.)

#### ④ The "Insert Emoji" box: search does **substring**, deliberately inconsistent with the panel

`ui/EmojiDialog.tsx`'s search is `includes` (substring), while the completion panel does **prefix only**. It looks like
an inconsistency, but they are two scenarios: the panel is "**filter while typing**"—words outside the prefix popping up would make people suspect they
typed wrong; this box is "**I know what I am looking for**"—if you want to find `heart`, you should be able to see `heart_eyes`.
The rationale is written in the file headers of both files; read them before changing.

⚠️ That box **returns only one character** and **does not touch the document**: `askEmoji()` takes no request parameters; where to insert is
handed by `App.tsx`'s `插入Emoji` to `run("insertText", …)`—the same convention as the "Insert Link" path.

⚠️ **The 11 category names go through `分类文案(一类)`'s `switch`**, writing each name as a **literal**
`t("表情")`: `tools/i18n-check.sh` only recognizes literal `t("…")`; writing `t(一类)` will make these 11
English strings count as "dead keys" (FAIL). ⚠️ Also **do not** add `editor/emoji.ts` to the checker's
`文案表文件` list—the Chinese there is **data** (the `分类` field of 503 table entries); adding it would count them all
as keys.

#### ⑤ Where the criteria are

| File | Count | What it watches |
|---|---|---|
| `tests/emoji.test.ts` | **32** | the table's accounts (no duplicate names / lowercase compliance / **every entry can find itself back** / all 11 categories have entries / size 200–800 / aliases in the same category) / `查短代码` / `找Emoji` (**prefix only**, has an upper limit, case) / with colon / the 8 boundaries of `认前缀` / `采用候选` / assembly count |

⚠️ **The main path "type `:smile: ` and it immediately becomes 😄" has not been verified** (requires real `Editor.make()` + real DOM);
⚠️ **What the panel looks like in a real window and whether it can be clicked have also not been verified**. Both are listed for visual inspection when the window is opened.


### 4.16 Footnotes: number assignment + insertion (`editor/footnote.ts`, 2026-09-27)

#### ① What this cell has always lacked is not the node

`footnote_reference` (`group:"inline"` + atom) and `footnote_definition` (`group:"block"` +
`content:"block+"` + `defining`) are two specs **built into `@milkdown/preset-gfm`**
(`lib/index.js:688` and `:743`); parsing relies on `remark-gfm`, serialization also belongs to it, and in `create.ts`
`.use(gfm)` has long been attached. So **opening a `.md` with footnotes, it renders and saves back as footnotes**
—this cell was previously ⬜; the only missing thing was the action "insert one from scratch."

#### ② Do three things in one transaction

`脚注事务(state)` is a **pure function** (takes `EditorState`, returns `Transaction | null`, does not touch the DOM);
`插脚注(editor)` just dispatches it. Three things:

1. Replace the current selection with `[^N]`'s **reference node** (`replaceSelectionWith`);
2. Append a **definition** with the same number at the **end of the document**, containing an **empty paragraph**;
3. Place the cursor into the empty paragraph of that definition and `scrollIntoView`.

⚠️ In step 3, **the cursor jumps to the end of the document**; this is intentional: the next thing after just asking for a footnote is to write its description.
⚠️ The **empty paragraph in step 2 cannot be omitted**—`footnote_definition`'s content is `block+`,
and "a definition with no content" is a shape it cannot express.

#### ③ ⚠️ The numbering rule is "smallest unused positive integer," not "maximum plus one"

The two diverge only after **footnotes have been deleted**: when the document has 1 and 3, the former gives **2**, the latter gives 4.
The former is chosen because after the user deletes entry 2, that number is **freed up**; filling it keeps numbering continuous;
"maximum plus one" would leave a hole in the numbering, looking like one entry was missed.
⚠️ Non-numeric labels (`[^note]`) **only occupy a slot and do not participate in counting**: they enter `Set` so they do not collide,
but they do not affect the answer. The numbering implementation exists in only one place (`下一个脚注标签`); **source mode also references it**
(`source.ts`'s `case "footnote"`)—if each place wrote its own copy, such rules would eventually drift apart.

#### ④ ⚠️ Three deliberate boundaries

1. **Do not renumber**. In markdown, `[^1]`'s `1` is an **identifier**, not a sequence number—renumbering amounts to changing the bytes the user wrote on their behalf.
2. **Do not jump**. Clicking the superscript does not scroll to the definition (the `cursor: pointer` sentence in `editor.css` is only a reserved spot).
Implementing jumping would first require an index of "which reference points to which definition," which is exactly what this file **deliberately does not do**.
3. **Definitions are always appended at the end of the document**. `[^1]: 说明` written by the user in the middle of the document **is not changed by a single byte**
(markdown allows definitions anywhere; `preset-gfm`'s parsing and serialization both accept it)—
only **the newly inserted one** always lands at the end.

⚠️ **Inserting two in a row nests the second reference inside the first definition**: after the first insertion the cursor is inside that definition,
a direct consequence of "insert wherever the cursor is." No special case is made for it—such a rule would get in the way when the user really wants to nest a reference,
and would be inconsistent with all other insert commands. To insert in the body, move the cursor back to the body first.

#### ⑤ An upstream fallback found by actual testing (**which falsified a conjecture**)

When an **empty** `[^1]:` actually appears in the file, `mdast`'s `children` is `[]`, while the PM node is
`content:"block+"`—by reasoning, `type.create` should throw (that would mean **the whole document cannot be opened**),
**actual testing showed milkdown fills the shape with an empty paragraph and does not throw**. The cost is that saving back adds **one trailing space**
(`[^1]: `); this is pinned in `tests/footnote.test.ts`.

#### ⑥ Where the criteria are

| File | Count | What it watches |
|---|---|---|
| `tests/footnote.test.ts` | **30** | number assignment (smallest unused / fill holes / non-numeric labels only occupy a slot) / `扫源文标签` and `扫脚注标签` / byte-for-byte **round trip** (including "definition before reference" and the one trailing space of an empty definition) / `脚注事务`'s document tree and cursor landing point / two `null` exits (inside code block, schema missing node) |

⚠️ **Never clicked in an opened window**—what the menu looks like when clicked, and whether the superscript and definition render correctly, have not been seen by anyone;
⚠️ The plain-text path in source mode **has no tests** (requires real CodeMirror + real DOM),
and it shares only the number assignment with the WYSIWYG side.


### 4.17 The extra backslash at the start of a line + `$` in body text: the serialization handler chain (`editor/text-handlers.ts` / `editor/table-pipe.ts` / `editor/math-delim.ts`, 2026-09-27; **criteria changed and a second layer added on 2026-10-04**)

**① What the disease is (BUG-52)**: an ordinary line of `| 1 | 2 | 3 |` body text, after switching once from WYSIWYG to source mode
and back, **gains an extra `\` at the start of the line**—the user never typed a single byte, violating the dead rule "saving must not auto-repair."
⚠️ It is **stable**: switching a few more times does not keep adding more, so a walkthrough like "switch once and take a look" easily misses it
(that `\` is almost invisible in body text—**in WYSIWYG, `\|` and `|` look exactly the same**; this is
the root of the 2026-10-04 "not fixed" episode: the user simply cannot see the disease on screen and can only catch it in source mode).

⚠️ **On 2026-10-04 the user reported the same sentence again: "it still automatically inserts a backslash"**; the screenshot shows these two lines (in the **same paragraph**):

```
| 1 | 2 | 3 |
$ 你好 $
```

The first version of the criteria (see ④ below) required "this paragraph can physically occupy only one line" to allow it; these two lines stay in the **same paragraph** via `Shift+Enter`'s
hard line break (or a soft line break copied in from elsewhere), so **neither** criterion held—not a single character was changed.
The same batch found **a second backslash**, coming from elsewhere (see ⑥); both are fixed together.

**② It is not written by this repo**: the entry in upstream `mdast-util-gfm-table`'s unsafe table
`{atBreak: true, character: '|', after: '[\t :-]'}`. A markdown table is assembled from **two lines**
(header row + delimiter row `| --- | --- |`), and the serializer **writes line by line**—when writing the header row it cannot see
whether the next line is a delimiter row, so it has to "escape any leading pipe followed by whitespace." ⚠️ The escaping is correct in **real tables**
(a header row missing a `\` may be split into two), so it cannot be disabled entirely; it can only be **allowed by context**.

**③ That handler chain now has a name**: the nested `handlers.text` was moved from `create.ts`'s `.config()`
into `editor/text-handlers.ts` (`文本处理器链()`), and along the way the whole body of knowledge—"how many layers there are, who they are, why this order,
why `$remark` cannot be attached"—was collected into one file (**it is one whole thing**, not split by line count).
⚠️ **Since 2026-10-04 there are six layers**, in order **from outer to inner**: `不转义行首竖线` (`table-pipe.ts`) →
`不转义美元` (`math-delim.ts`, newly added in this batch) → `不转义孤立波浪号` → `不转义行首等号` →
`原子后的空格` → `不转义行首井号`. ⚠️ The outer two layers both need to see "what this token will ultimately be written to disk as," so they are placed
outermost; the six criteria are mutually disjoint, so the order **can** be changed, but after changing it you must rerun `tests/table-pipe.test.ts`,
`tests/math-delim.test.ts`, and `tests/atom-space.test.ts`—"looks disjoint" and "really disjoint"
are two different things.

**④ Criteria (`table-pipe.ts`, the narrowed version from 2026-10-04)**: **only when "the next line of this line looks like a delimiter row"
is the escape kept; otherwise always put it back**. ⚠️ The first version asked "will this paragraph span lines?" (allow only if the text node's value
has no `\n` and its siblings have no `break`); that question **can never be answered true** when "two lines are in the same paragraph," so the disease
persisted—**whether a table can be formed depends only on what the next line looks like, not on whether this paragraph spans lines**. The serializer cannot see
the next line; **we can** (this paragraph's own sibling nodes are right at hand), so we ask the next line directly.
Three outcomes: `像` (keep) / `一定不是` (release) / `说不准` (keep, `null`).
⚠️ Two things **must be upheld**: when `state.stack` contains `tableCell`, never touch it (the `|` inside a cell is the delimiter);
**do not lose the original text**—when there is no original text, these layers follow this repo's convention and hand out the node's original value, which amounts to **also omitting upstream's escaping**,
and in a real table the `|` inside a cell is no longer escaped, so one line gets split into three cells.
⚠️ There is one more thing tried out on 2026-10-04: **"whether the next line looks like it" must compare its exact form as written in the file, without
rewriting a single byte in advance**. We have seen a damaged file where both pipes were escaped (`\| 1 | 2 |` + `\| --- | --- |`); if
before judging we first erased the `\` on the next line, the first line would be judged "looks like" and the second "release," resulting in a broken table whose first cell is assembled as
`| 1`; without pre-rewriting, both are released together, and reopening gives **a complete table**—which is exactly what the user wants.

**⑤ Where the criteria are**: `tests/table-pipe.test.ts` **39 entries**, one of which is a load-bearing **control** case—
**without this layer attached, the disease reproduces** (otherwise "fixed" would just mean "the test did not reach it"). ⚠️ Running these entries requires passing in
`mdast-util-to-markdown`'s `defaultHandlers.text`: on the production path
`prev.handlers?.text` is always present (if it were not, the earlier layers would have failed long ago); in tests, nobody passes it for you.

**⑥ The second backslash in the same batch: `$` in body text** (`math-delim.ts`'s `不转义美元`).
The entry in upstream `mdast-util-math`'s unsafe table is meant to escape **every `$` in the line**
(`{character:'$', after: undefined, inConstruct:'phrasing'}`; `after: undefined` is
**without looking at what follows**), because `singleDollarTextMath` defaults to true—**any two `$` within the same inline content
count as a formula**, and since it writes line by line and cannot see which line the other one is on, it has to escape them all. Thus
`价格 100$ 起` becomes `价格 100\$ 起` on save, and `$ 你好 $` becomes `\$ 你好 \$`—**the same class of disease as that pipe**
(the user never typed it, and it is invisible in WYSIWYG). The criterion is "act only when **all of this paragraph's `$` are within this one text
node**": ① the direct parent must be `paragraph` / `heading` / `tableCell` (not a single character sandwiched inside bold or a link
is touched—pairing across inline nodes is real); ② the total number of `$` in the parent's entire subtree must be **exactly
equal to** the number of `$` in this node's own value (the two freshly assembled by a formula node must be added back as `dollars`; otherwise
"the sibling is a formula" would be counted as 0). ⚠️ Both outcomes are **stable**: a pair of `$` is put back and re-paired into a formula (the user typed it
precisely to write a formula), and a lone one put back remains text (byte conservation); **anything that cannot be determined is left untouched** (e.g.,
`公式 $x$ 和 100$`, `**甲 $ 乙**`, pinned truthfully in the tests). The criteria are in `tests/math-delim.test.ts`
(groups six, seven, and eight newly added on 2026-10-04; that test now has **47 entries** in total, and group nine records the matter in ⑦ below).

**⑦ The fifth cell `收严公式`: added and reverted the same day** (the same afternoon, decided by the user). This cell is **not in
this handler chain** (it is a `$remark` plugin in the parsing pass, ordered before `标美元数`); it is recorded here because
Because it sits next to ⑥ as the **other side** of the same matter: that item governs "`$` in the body text must not be escaped," while this one originally intended to
push "`$…$` with spaces on both sides of the value" back into the body text.

- **Why it was added originally**: the user used a Typora screenshot to point out three things (the `docs/10` row dated 2026-10-04),
and the first was "`$ 你好 $` should count as body text." After adding it, those three lines did indeed fall back to body text (`docs/06` §5.46 ①
was read live in a window at the time, and that item was **passing** then).
- **Why it was withdrawn the same day**: in the afternoon, in the **split preview**, the user found that it **also casually judged `$ \LaTeX $` as
plain text**—the right-hand pane no longer rendered it, and this is a form he writes in his documents every day. His exact words were
"**suddenly even normal input can't preview LaTeX**," and after reviewing the four options he chose "**withdraw the whole thing**."
⚠️ **It is not that "the criterion was written wrong"**: upstream `remark-math` originally recognizes "between any two `$`," and the one we
added was **stricter than upstream**. Any rule stricter than upstream must answer "what happens to those forms it additionally judges downward,"
and `$ \LaTeX $` is precisely the most common of the batch that was additionally judged downward.
- **What was withdrawn**: the entire `math-delim.ts` cell (`空白` / `值挨着空白` / `空格破了公式` /
`收严公式插件` / `收严公式工厂` / `收严公式`, 131 lines) was deleted cleanly; in `create.ts` that
`.use(收严公式)` was deleted (that chain went from four items back to three; ⚠️ **the remaining three must still be adjacent and in
unchanged order**); the second parameter `值` of `math-input.ts::该变公式` was removed, **leaving only one guard**.
⚠️ **Withdraw on both sides together**: withdrawing only one side results in "typing does not escape, but opening renders," which is exactly what the "same ruler"
criterion is meant to prevent.
- ⚠️⚠️ **The withdrawal was informed, and the cost is recorded truthfully**: when `mdast-util-math` parses, it **trims** the whitespace at both ends of the value
(`$ \LaTeX $` → value `\LaTeX`), and serialization writes it back according to "the value as currently computed in dollars," so
**saving once in WYSIWYG turns `$ \LaTeX $` into `$\LaTeX$`—the two spaces inside and outside are gone**
(saving in split view and source mode is **byte-for-byte unchanged**, because those two paths do not go through serialization). ⚠️ To have "rendering + both
spaces preserved," there is only one path: like `dollars`, **record separately "whether there are spaces on both sides of the value"** and
restore them during serialization (the same `$remark` ＋ the same attribute, with the same scope of change as the `dollars` instance). This time the user
**did not ask for it**; the plan is left in `docs/07` §3.
- **Item 54 (`$100` as currency) was therefore returned to unfixed at the time**: it had originally been fixed **incidentally** by the fifth cell (that pair of
`$` had a space at the end of the value ⇒ fell back to body text). ⚠️ **It was separately fixed on the evening of 2026-10-04, without relying on this cell**:
the landing point is the **new file `src/editor/math-currency.ts`** (a `$remark` attached **after** `remark-math`,
wrapping the `mathText` on the **tokenizer**, unrelated to input rules), and the criterion is **threshold ＋ Pandoc
rules 2 and 3**—⚠️ **not** "if `$` is immediately followed by a digit, do not recognize it"; that sentence used alone would eat
`2+2$ 和 ` in `$2+2$ 和 $x$` as a formula. ⚠️ **Not a single byte of the fifth cell's withdrawal criterion was touched**: `$ \LaTeX $` is followed by a space on the right,
so it cannot even pass the threshold, and **it still renders as before**. For details see §4.6e, the row for item 54 in `docs/07`, and that file header.

⚠️ The user's sentence has **three halves**: the first two halves (one extra `\`, one extra `\$`) are fixed in **this section**; the third half
"the table does not come out" is **BUG-51** (the input rule for typing the closing vertical bar silently exits), **not at this layer**—
that backslash will be eaten by the tokenizer as an escape, and the table still forms (actual tests are pinned in `tests/table-pipe.test.ts`).
⚠️ At the end of the user's 2026-10-04 sentence there is also "**and also.**", with nothing after it, so we can only go by a few symptom phrases,
and what was caught is the two above.

### 4.18 Autolinks, explicit links, and pasted URLs (`editor/url-link.ts`, 2026-09-28; extended 2026-11-01)

The user's exact words: "**bare URLs are automatically recognized as links**" and "paste a URL onto selected text → automatically wrap it as a link."
This section covers the two ⬜ cells in `docs/10`.

#### ① Two paths, one criterion

| When | How it enters | What it looks like in the document |
|---|---|---|
| Typing to a **boundary** (space / Tab / Enter) | input rule ＋ `autoLinkBoundary` | that text gets a `link` mark |
| **Pasting** it in | `editor/paste.ts` calls `贴上网址事务` | same as above; **when the selection is non-empty, it marks the selected text** (not a single byte of the text changes) |

⚠️ **The two paths must give the same answer**: the criterion has only one exit, `正规化网址` (same as `find.ts` /
`table-width.ts`'s "there is only one copy of the matching logic"). The symptom of splitting it into two is "typed in it is a link,
pasted in it is not," and the user cannot understand why.

Explicit `[标签](地址)` is another ordinary Markdown input rule and is not affected by the `markdown.autolink`
toggle. Typing the right parenthesis completes the conversion; even if auto-pairing has already inserted `)`, when the user presses `)`
the conversion is also completed at the same entry point that crosses the closing parenthesis. A bare domain can safely be completed to `https://` in an explicit position,
while relative paths and `#锚点` are preserved. CommonMark's link mark is then
overridden by `linkBoundarySpec` to `inclusive: false`, so new characters after the end of the link do not enter the link by default; the edit transaction only removes
the link storage mark and does not clear other formatting states such as bold.

When auto-pairing inserts `)` in advance, the user does not need to type the same `)` again. After the target address forms a complete
URL, the input rule waits 280ms before committing; continued typing during that time cancels the previous wait. Therefore typing
`[github](github.com` first forms a tentative address in `.co`, then restarts the timer in `.com`, and finally gets a
complete link, without leaving the final `m` outside the link. Continued typing shows the link in source state; moving outside the link
restores the display state. The criterion `tests/url-link.test.ts` is now **51** items.

After "keyboard experience optimization" (`settings.editor.keyboard_experience`, on by default) is enabled,
when the cursor touches a link or the user single-clicks link text, `editor/link-source-reveal.ts` replaces the entire link mark
in place with ordinary inline source `[标签](地址)`. It is not an input overlay: the label, URL, and punctuation are all
real document characters; the arrow keys move character by character, and Delete, IME, Ctrl+A, and undo all use the native selection.
Square brackets and parentheses are dimmed, the label uses `--link` and is underlined, and the URL uses the body text color and is underlined;
after the cursor leaves, it parses back to an ordinary link mark. When enabled, an ordinary click only enters source editing and no longer opens the link box;
single-clicking `Ctrl`/`⌘` is still handed to the system browser.

The editable source surface is a real `input`, but its WebKit-native field
chrome is explicitly removed: no appearance, border radius, background or
shadow. Without that reset, the first source reveal can show a temporary
inline-code-like rounded gray rectangle until the control is focused.

Auto-inserted multi-character Markdown closing runs are stepped through one
document position at a time without rewriting source. This prevents an extra
closing star from being appended and keeps the caret inside surrounding text.

The menu's HTML comment command inserts a block HTML node with a one-shot
`sourceCaret`. The NodeView opens its CodeMirror source editor and places the
caret after `<!-- `, so typing starts inside an empty comment instead of after
the atom.

Boundaries are processed in source character order: pressing Left from the right side of the link first expands the source and stops before the last `)`,
and continuing Left passes one by one through the URL, `](`, the label, and `[`, and after crossing the beginning it restores the display state. Single-clicking a link uses
pointer coordinates to locate the source character. When auto-pairing inserts `)` in advance, the complete target address is committed by debounce;
text typed afterward still remains outside the link.

#### ② Criterion (four items, all trade-offs)

1. **Recognize HTTP(S), `www.`, email, and explicit `mailto:`**.
⚠️ **Bare domains (`example.com`) are never recognized**—this is **intentional**. If they were recognized,
`README.md` / `node.js` / `index.html` / `图.png` / `v1.2` would all become links,
and "turning ordinary text written by the user into a link" is the one mistake this must never make
(the same principle as `auto-correct.ts`'s table-entry criterion). GitHub recognizes bare domains,
and the cost is exactly these kinds of false positives.
2. **Email is recognized only when it appears in the shape of a complete address**; ordinary bare domains are still not recognized. No dangerous protocol is allowed through (`javascript:` / `vbscript:` / `data:` / `file:` /
`blob:`). ⚠️ Upstream `linkSchema` **does not validate `href`**, and one input source here is
the **clipboard**—pasting in something with `javascript:` is equivalent to writing executable text as a link.
⚠️ The criterion is "the prefix after removing all whitespace and control characters," not the beginning of the string,
otherwise `java<TAB>script:` would slip under the gate (the browser eats those characters when parsing `href`,
and it **still is** a `javascript:`). ⚠️ `mailto:` / `tel:` **are allowed**—those are legitimate protocols.
3. **Only touch the string that was just typed / just pasted**: `Ctrl+Z` reverts it to plain text in one step.
**Existing text is not changed by a single byte.**
4. **Trailing punctuation stays outside the link** (`切尾标点`): sentence punctuation (`.,;:!?`) is **always cut**;
right parentheses / right quotes (including the Chinese family `」』》〉`) are **cut by counting**—a balanced address like `A_(b)`
must keep the final `)`, while the one in `(https://a.com)` belongs to the outer parentheses.

#### ③ Settings integration

When `settings.markdown.autolink` is `true`, register the input rule, the Enter/space boundary plugin, and paste
recognition; after it is turned off, all three entry points are removed together. When off, pasting a bare URL explicitly inserts ordinary text, and the
upstream Markdown parser must not regenerate a link.

#### ④ Known boundaries

- **Enter at the end of a line triggers it**: the boundary plugin first attaches the link mark to the current text block, then hands the same Enter
back to the original block-level key handling, so headings, lists, tables, and ordinary paragraphs are still split by their respective rules.
- ⚠️ **It does not trigger inside inline code or fenced code blocks** (`规则选项`'s `inCodeMark: false`).
- ⚠️ **It does not "rescan existing text while typing"** (Nota's iron rule that "saving must not auto-repair").

**Criterion**: `tests/url-link.test.ts` **42 items**, `tests/link-edit.test.ts` **35 items**;
browser E2E already covers space, Enter, email, `mailto:`, continued writing after explicit link completion, Chinese trailing punctuation,
paste, and turning the toggle off. Real on-screen input under WebKitGTK/fcitx5 is still left for manual acceptance.

### 4.19 The paste path: one dispatch point ＋ two criteria (`editor/paste.ts` / `editor/paste-clean.ts` / `editor/lang-guess.ts`, 2026-09-28)

The user's exact words: "paste HTML/Word → convert to clean Markdown," "paste Markdown source → parse into rich text,"
"**paste code → recognize the language and wrap it as a code block**." The first two **already exist upstream** (see below); this section explains
why we still need to insert a hand of our own, and where to insert it.

#### ① ⚠️⚠️ Order: `粘贴处理()` must be placed **before** `clipboard`

PM asks `handlePaste` in the order of `state.plugins`, and **the first one to return `true` wins**,
while `@milkdown/plugin-clipboard` returns `return true` as long as `text` / `html` in the clipboard is non-empty
—placing it after that is equivalent to **never being called**. This is the easiest trap to step on and the hardest to diagnose in this entire section
(the symptom is "the feature did not take effect," with no error).

#### ② Four criteria (in order)

| # | When | What to do |
|---|---|---|
| ① | The clipboard is cleanly just a URL | hand it to `url-link.ts`'s `贴上网址事务` (§4.18) |
| ② | There is HTML | `paste-clean.ts` cleans it, then let upstream parse it as Markdown |
| ③ | Plain text ＋ `像代码` | recognize the language and wrap it as `code_block` (**limit 50KB**) |
| ④ | Everything else | hand it to upstream as-is |

⚠️ **Pasting a URL inside a code block is plain text** (the same criterion as upstream). ⚠️ The **50KB** in item ③ is copied from
VMark's `codePaste` (its criterion is line count ≥ 2, ≤ 50KB, score `confidence === "high"`).

#### ③ "Paste Markdown source → rich text" is **upstream's**; do not break it by patching

Upstream `clipboard`'s `parser(text)` **is** the Markdown parser, so pasting a piece of source in
is naturally rich text. ⚠️ `paste.ts` left a note on that branch—when later readers see "pasting in gives rich text,"
they should not think something is missing and go wire up another set themselves (that would compete with upstream for the same paste).

📌 **2026-12-25**:
- `looksLikeMarkdownSource` combines block signals (headings, quotes, list items, links) with inline signals (backslash escapes, inline code, strong, emphasis) and requires at least two signals in total. Markdown source therefore still goes through the Markdown parser when the clipboard also carries HTML; ordinary code with arithmetic stars stays plain. Criteria in `tests/paste-clean.test.ts`.
- Soft newlines stay `hardbreak(isInline: true)` and serialize as one plain newline. `hardbreakSchemaWithSoftBreak` declares `parseDOM` for `br[data-is-inline="true"]` and `span[data-type="hardbreak"]`, so HTML/clipboard roundtrips no longer turn soft breaks into hard breaks.
- `remarkLineBreak` is removed from the commonmark bundle and mounted after inline escape preservation, because it replaces positioned text nodes with position-less ones. Escape preservation skips container continuation prefixes (`\n  `, `\n> `) by aligning raw source with mdast values, and `serializeInlineBlock` writes `notaEscape` atoms back as `\\<symbol>`. Covered by `tests/inline-escape-roundtrip.test.ts`, `tests/inline-escape-editing.test.ts`, and the source ↔ WYSIWYG roundtrip E2E.
- Every paste path dispatches a normal ProseMirror transaction (history enabled). Chromium E2E verifies one-step undo via `Ctrl+Z` and the `edit.undo` command for Markdown paste into empty and non-empty documents; WebKit E2E verifies clipboard paste, soft newlines, source roundtrips, and keyboard undo.

#### ④ Cleaning HTML: why not use `DOMParser`

`paste-clean.ts` **scans tags itself**. Reason: this repository has no jsdom, and using `DOMParser` would make it not a pure function and
**untestable** (the right and wrong of this layer have only two manifestations, and neither reports an error—over-cleaning is "two paragraphs merged into one,"
and under-cleaning is "a bunch of `mso-*` left in the saved file"). The cost is recorded truthfully: **malformed HTML cannot be handled**
(unclosed tags, unquoted attribute values containing `>`).

Three things:

| What to do | Boundary |
|---|---|
| **Delete the whole block** | `script` / `style` / `head` / `title` / `iframe` … together with the content (keeping the content is equivalent to pasting a piece of JS as body text) |
| **Drop the shell** | `span` / `font` / `section` / `body` … drop only the tags, keep the content. ⚠️ **`div` is deliberately not dropped**: ProseMirror's `blockTags` contains it, and only with it will `<div>甲</div><div>乙</div>` be parsed into **two paragraphs** |
| **Convert styles to semantic tags** | `font-weight` → `<strong>`, `font-style` → `<em>`, `text-decoration:underline` → `<u>`; `<b>` / `<i>` / `<strike>` are replaced with `strong` / `em` / `s` (leaving only one way of writing to run in the document) |

⚠️ **Each item on the stack records "whether the opening tag was output"** (a real bug fixed on 2026-09-28): `丢壳` and the namespace
(`<o:p>` / `<w:ProofErr>`) categories **drop only the tags and keep the content**; not a single character of their opening tag was written out,
so not a single character of the closing tag should be written either. Before this cell was added, `<span>甲</span>` cleaned out to `甲</span>`
—a lonely pair of closing tags.

#### ⑤ ⚠️ `<pre>`'s `data-language`: the only channel through which coloring can survive

`code_block`'s `parseDOM` reads `dom.dataset.language`, so when cleaning we must give
`<pre>` carry it. `找语言线索` recognizes these five forms (all used by real websites):

| Source | What it looks like |
|---|---|
| GitHub | `class="highlight highlight-source-js"` |
| StackOverflow / Highlight.js | `class="lang-python"` / `class="language-rust"` |
| Various Markdown renderers | `class="language-ts"` |
| Prism | `class="language-css"` |
| Custom | `data-language="go"` / `data-lang="go"` |

⚠️⚠️ **Two tables** (a real bug fixed on 2026-09-28): the captured segment **first** goes through `lang-guess.ts`'s
`扩展名表` (forms like `js` / `py` / `ts` are themselves extensions), and **if that misses, then** it goes through this file's
`语言名表` (these **long language names** like `python` / `rust` / `javascript`). **If only the former is checked, not a single one
hits**—because long names are not extensions at all (the keys in the table are `py` / `rs`)—and the script **reports not a single word**,
with the only symptom being "the pasted code block has no language." ⚠️ **The order must not be reversed**: keys such as `sh` / `bat` in the long-name table
also double as extension identities, and only by checking the extension table first can `.sh` files and `class="lang-sh"` give the same answer.
⚠️ The consistency of the two tables is backed by tests (**every value** in `语言名表` must have appeared in `扩展名表`
—this table may only change names, not introduce a language id that is not recognized elsewhere).

⚠️ Each `<pre>`'s **own** clue takes precedence over the first one in the whole text (when several code blocks in one HTML have different languages,
looking only at "the first in the whole text" would cross-contaminate).

#### ⑥ Where the criteria are

| File | Count | What to watch |
|---|---|---|
| `tests/paste-clean.test.ts` | **25** | Junk thrown away / shell removed but blocks kept / styles swapped for semantics / the five items in `data-language` / consistency of the two tables / boundaries |
| `tests/lang-guess.test.ts` | **31** | The three vetoes in `像代码` / the priority chain by extension / by content / by filename clues / **every id in the table actually exists in `refractor`** |

⚠️ **"Paste a chunk of Word HTML and the editor really shows a clean piece of content" is unverified** (requires real `EditorView`,
this repo has no jsdom). What is verified here is **the string of HTML fed to ProseMirror**, with its own
parser still in between. Listed in `docs/07` for manual inspection in a window.

### 4.20 Auto-pairing (2026-11-01 restored basic brackets; the historical analysis below is retained)

📌 **HTML tag completion (2026-12-13)**: `editor/html-tag-complete.ts` is the
shared pure rule for WYSIWYG, whole-document source mode and HTML-backed
CodeMirror. It mirrors Typora's close-tag behavior for common block and inline
elements, void-element exclusions, duplicate-close suppression and optional
indented block bodies. `editor/html-tag-input.ts` uses the same rule in
paragraphs, while source editors install CodeMirror input handlers. HTML
completion is disabled inside Markdown fences and during composition.

📌 **Current implementation**: `editor/auto-pair.ts` handles, when `settings.editor.auto_pair` (**off by default**) is enabled,
half-width `()` `[]` `{}`, common full-width brackets, straight quotes and smart curly quotes. Typing an opening symbol with an empty selection inserts
the closing symbol; only closing symbols inserted by this plugin are skipped over; Backspace on an empty pair deletes both sides at once; with a selection it wraps;
Tab/Shift+Tab skips over adjacent boundaries. It does not intervene in code, links, URLs, or during IME preedit.
The same switch also authorizes `inline-edit.ts` to handle `*` `_` `$` `~`; when off, neither side may
append characters the user did not press.

📌 **Current exception as of 2026-11-08**: backticks no longer enter the Markdown smart-pairing table. Typing a single
`` ` `` writes only that one, preventing ordinary body text from being arbitrarily completed into inline code; when the user continues typing body text and
another backtick, it is still parsed normally as a code span per Markdown. The CodeMirror of embedded code blocks
`closeBrackets()` likewise does not include backticks, but bracket and quote pairing is unaffected.

The IME path cannot rely on `handleTextInput`: during composition ProseMirror bypasses it. The current implementation, in
`compositionstart`, remembers the selection, and after `compositionend` waits 50ms with at most 5 retries,
until ProseMirror has taken back the committed text; then it checks the last character of the committed string, inserts the closing symbol, skips over an existing
closing symbol, or wraps the selection from before composition started with the committed opening symbol. It must not dispatch a transaction inside the `compositionend`
event itself, otherwise WebKit may still read the preedit DOM and the Chinese candidates get interrupted.

📌 **Image input granularity (2026-12-13)**: local paths and HTTP(S) images are
inserted provisionally and replaced in place after the host finishes
copying/downloading. Clipboard bitmaps still wait for a persistent file because
a Data URL is not a storage format. Multiple file items are inserted
sequentially with paragraph separation, and inserting while an image node is
selected updates that node rather than adding a duplicate.

When smart quotes are enabled, a physical double/single quote directly produces a pair of curly quotes; a single quote after a word is still left to
`smart-punctuation.ts` to handle as an apostrophe. Markdown delimiter extended pairing (`*`, `_`, `$`, etc.)
shares the default-off switch with brackets; only after the user actively enables it does it enter the pairing state machine. The old text below describes
the complete implementation before its removal on 2026-10-30.

> ⚠️ **Historical behavior between 2026-10-30 and 2026-11-01**: `editor/auto-pair.ts`, `editor/selection-marks.ts`
> and the settings field `smart_symbols` have been removed. Body text, Markdown markers and code blocks no longer insert
> paired symbols, skip over existing symbols, delete empty pairs as a whole, or wrap selections. Smart punctuation still exists, but quotes
> only convert the current single character and do not insert the other end. Sections 4.20–4.20e below describe the old implementation and must not be used to
> infer current product behavior.

User's exact words: "Tab jumps out of the right half" (said twice).

#### ① Six behaviors

| What the user did | Result |
|---|---|
| Typed `(` (in body text, not preceded by a backslash) | Becomes `()`, cursor in the middle |
| Typed a closing bracket, the right side happens to be the same one, and there is indeed an unclosed opening symbol on the left | **Do not insert**, skip over it (otherwise it becomes `())`) |
| Cursor between a pair of **empty** brackets, pressed Backspace | Delete both together |
| Selected a passage then typed `(` | Wrap that passage |
| `Tab` and a closing bracket is immediately to the right | Skip over that closing bracket |
| `Shift+Tab` and an opening bracket is immediately to the left | Skip back to the left |
| Typed `*` in body text (see §4.20b) | Becomes `*|*`; cursor between a pair of empty asterisks, type one more → **upgrades** to `**|**` |
| Typed `[` in body text (see §4.20c) | Becomes `[]`; cursor between a pair of **empty** square brackets, type one more → **upgrades** to `[[|]]` |
| Typed `_` / `~` / backtick in body text | Pair italic / subscript / inline code respectively; `_`, `~` typed again upgrade to bold / strikethrough |
| Typed two `=` in a row in body text | Only the second expands to `==\|==`, then settles into highlight |
| Selected a passage then typed `*` / `_` / `~` / `^` / backtick | Wrap the selection with a pair of markers; the selection stays on the original text, pressing again stacks into doubles |

#### ② ⚠️ What the table includes and excludes (this is where the weight of this section lies)

**Includes `(` `{` `[` and the Chinese full-width family** (`（）` `【】` `「」` `『』` `《》` `〈〉`).
⚠️ `[` was **moved in from "excluded" at the user's explicit request on 2026-09-28**, see §4.20c.
Every remaining exclusion has a reason:

| Excluded | Why |
|---|---|
| Straight quotes `"` `'` | Belongs to `smart-punctuation.ts`—it decides based on the previous character whether to curl into `“` or `”`. Adding another here = two sets of rules for the same keypress |
| `#` `>` `|` and other block-level / table syntax | No reliable inline closing semantics; left to their respective block-level input rules |

⚠️ **As of 2026-10-17, Markdown inline markers are no longer forced into the bracket table via a "character whitelist"**: `*`
`_` `~` backtick and `=` go through `自配对表`, deciding on the spot whether to insert, upgrade, complete, or skip; on finalization they directly
settle into `emphasis` / `strong` / `subscript` / `strike_through` / `inlineCode` /
`highlight` markers. The closing symbols inserted this way are not dead characters and will not be escaped into backslashes on save.
⚠️ The mark for inline code is not right-inclusive; `appendTransaction` will, when the cursor is right against the tail of the code,
re-continue `storedMarks`; without continuing, the actual on-disk result is ``x`c`ode``, wrapping only the first character. Only when the user types
another backtick does "stop here" swallow that key and end the code.
⚠️ A single `=` has no Markdown semantics; only the second expands; `*` and backtick are not completed at the start of a paragraph, leaving
bullet lists and fenced code blocks to upstream respectively. The "skip" for closing brackets is also changed to require first finding an unclosed opening symbol in the preceding text,
so stray closing brackets are not silently swallowed.

#### ③ ⚠️ The `Tab` move must come **before** `indent`

`@milkdown/plugin-indent`'s `$shortcut` is bound to `Tab` (insert two spaces). And **it only
returns `true` when a closing bracket is immediately to the right, and lets everything else through**—otherwise the whole document's indentation would be gone.
⚠️ When PM's `handleKeyDown` returns `true`, it `preventDefault()`.
⚠️ `Tab` had a **second contender** by 2026-10-04: the table branch (§4.21, add row at the last cell /
first cell `Shift+Tab` eats it). All three criteria are narrow, so the order is set as **brackets → table → indent**.

#### ④ Known boundaries

- ⚠️ **Does not intervene during composition (`view.composing`)**—that is the IME's job.
- ⚠️ **No pairing or skipping inside code blocks / inline code** (that `Tab` is left to indentation).
- ⚠️ **Previous character is a backslash** is treated as the user escaping it themselves; no pairing.
- ⚠️ No Smart Brackets (does not treat an existing `)` as a closing bracket the user has already typed).

#### 4.20b ⚠️ Markdown markers go through the self-pairing table (since 2026-09-28, expanded into a group on 2026-10-17)

User's exact words: "Write an algorithm to judge, e.g., when you type a * automatically complete the other one. **If judged to be yes, then complete it**"
—⚠️ The weight is in the **second half**: not blind completion, but completion **with judgment**.

📌 **Tightened further on 2026-10-23**: `_` no longer starts pairing immediately after a letter or digit, to avoid
`my_variable_name` being split into italics; symbols inside link markers are neither inserted nor skipped; `^` participates only when superscript is enabled,
`=` participates only when highlight is enabled. Selection wrapping follows the same set of feature switches.
Backtick is handled separately: the first one at an empty position inserts the other end; when there are already two consecutive backticks before the cursor,
the third stays as literal input and no longer continues pairing, making it convenient for the user to keep writing multi-backtick code spans.

In the table in §4.20 ②, Markdown markers were originally written as "excluded". This sentence from the user **overturned half of it**,
so now it is: **`*` `_` `~` backtick and `=` are included, but they do not enter the bracket pairing table; they go through `自配对表`**.

| What the user did | Judgment | Result |
|---|---|---|
| Typed the first `*` in body text | `补一对` | `*\|*` |
| Cursor exactly between a pair of **empty** asterisks (`*\|*`), typed one more | `升级` | `**\|**` (the old left asterisk is replaced, not inserted side by side) |
| Asterisk on the right, not on the left (`*甲\|*`), typed one more | `跳过` | **Settles into a real marker**: `甲` becomes italic (see §4.20d) |
| **Two** asterisks on the right (`**甲\|**`), typed one more | `跳过` | **Settles into a real marker**: `甲` becomes bold (see §4.20d) |
| `_甲` / `__甲` | Same rule as `*` | Italic / bold |
| `~甲` / `~~甲` | Single subscript, double strikethrough | Settles into `subscript` / `strike_through` |
| `` `甲 `` | 补出闭反引号 | 落成 `inlineCode` |
| `==甲` | First inserted as-is, only the second expands | Settles into `highlight` |
| Start of paragraph (the `* 项目` kind where you want an unordered list) | — | **Do not insert** (inserting would make it `*\|* 项目`) |
| Backtick at start of paragraph | — | **Do not insert**, leave it to fenced code blocks |
| Has a selection (want to "wrap" on the asterisk) | Handed to `selection-marks.ts` | **Wrap the selection**, do not overwrite the original text; let through across paragraphs and in code |
| Inside a code block / inline code, or the previous one is a backslash | — | **Do not insert** (same as §4.20 ④) |

⚠️ **Why not merge into `配对表`**: after merging, the three rules `要跳过` / `要删成对` / `要跳` would **simultaneously** match `*`,
and those three rules never said "what to do on a self-pairing character" (e.g., does `*|*` + Backspace delete two or one?).
A separate table lets "the asterisk matter" be read in one place, and also makes the table above **executable**.
⚠️ **Known boundary**: **indented lists are still not blocked**—with `    * 项目` (preceded by a space), that `*`
is not at the start of a line; the criterion only looks at the immediately adjacent character, so it still gets completed into `    *|*项目`.
List authors in source code should turn off "smart symbol completion".

#### 4.20c ⚠️ `[` brought in ＋ **one switch controls the whole plugin** (user-named on 2026-09-28)

User's exact words: "Auto-complete **`*`, `[`** this kind, **add an option** in settings, **smart symbol completion**.
**Default on**." ⚠️ There are two things in this sentence: **bringing in `[`** and **that settings item**.

**① `[`: changed from "excluded" to "included".** §4.20 ② above kept it out back then, on the grounds that
`[文字](地址)` would be broken (what if that closing square bracket `](` lands in front of the address?)—**that reason still
holds today**; it was brought in only because the user named it. Bringing it in relies on three things to contain the risk:

| Risk container | How it contains |
|---|---|
| "Skip" when typing `]` | The user writes a link as `[` → text → `]` → `(地址)`; that **hand-typed** `]` inserts no character and only skips over the one we inserted, so the chain remains `[文字](地址)` |
| **`[[` upgrade** | Between a pair of **empty** square brackets, type one more `[` ⇒ `[[\|]]`. ⚠️ Without this, typing `[` a second time yields `[[]`—**one closing bracket short** (the `]` we inserted gets eaten by "skip"), so the Wiki link `[[页面]]` **cannot be typed at all** |
| One switch | See ② below: if it really bites, the user need not wait for us to ship a release |

⚠️ **Different** from the `*` item: `[`'s closing is `]` (open ≠ close), so it **enters `配对表`**,
all four key-handling criteria (skip / delete pair / `Tab` skip) hold for it; only the "upgrade" step gets its own
`可升级表`. ⚠️ The "type `]` to skip" item **has not been walked key by key in a real window** (listed in `docs/07` §4).

📌✅ **2026-09-29: that BUG-54 is settled**—the real culprit was "the inserted pair of asterisks never became a mark";
the backslash is **the serializer's correct handling of literal asterisks** (see §4.20d); the fix is on the editor side.
⚠️ Among the candidates in this section, **the serializer-side branch was overturned** (the answer to "is the backslash a bug" is "no"),
the input-rule side was right, but the fix was not to change that upstream rule. ⚠️ **The then-statement "don't revise this section based on the phenomenon the user saw"
was wrong**—the difference between the phenomenon the user described (one extra `\`) and this section's design (inserting a pair of `**`)
**is precisely the defect itself**; the cause of the difference must be measured out, and the line in `docs/07` §2 has been closed.

**② That switch: `Settings.editor.smart_symbols`** (called "smart symbol completion" in settings, **on by default**).
⚠️ It is the switch for the **whole plugin**—when off, `配对处理()` returns `[]`, i.e., **this plugin is not installed**
(same approach as `smart-punctuation.ts`'s `标点输入`). **Not "complete a little less"**:
the four things (insert a pair / skip / Backspace on empty pair / `Tab` jump out of the right half) interlock; turning off only half would make `Tab`
try to skip a bracket that was never inserted. ⚠️ Changing this item requires **rebuilding the editor** to take effect
(same standard as the other options on the editor page).

⚠️ **It replaces the two dead switches `match_brackets` / `match_markdown`** (deleted 2026-09-28):
those two **stored values that no code ever read**—two toggles sitting in the UI that do nothing when flipped,
which is worse than not having them. They were originally two halves of one thing (in the user's words, `*` and `[` were two examples listed side by side).
⚠️ Keeping those two lines in the old `settings.toml` **does not error either** (`#[serde(default)]` ignores unknown keys),
they disappear naturally on the next save; no compatibility code is needed for it (old-config incompatibility is this project's established standard).

#### 4.20d The finalization step must **settle into a real marker** (BUG-54; first fix 2026-09-29, **trigger timing completed 2026-09-30**)

What the user reported is exactly this: **smart completion's `*` automatically gets a backslash prepended, so this completion "is useless"**
(exact words "now smart completion's \* and such automatically get a slash prepended so it's useless"). Tracked as BUG-54 in `docs/07`.

**The root cause is not the backslash**: `补一对` inserts a **character** (`*` ⇒ `*|*`); after insertion that closing asterisk lands
**behind** the cursor—upstream `emphasisInputRule` requires "the one the user just typed is the closing delimiter",
which it **never gets**. So this pair of asterisks remains **literal text**, and `mdast-util-to-markdown` for literal asterisks
**should** escape, so what is written to disk is naturally `\*甲\*`. ⚠️ **Removing that backslash equals changing the user's data**
(parsed back it is a different document); the "do not escape isolated tildes" passage in `inline-marks.ts` spells out this
principle: **rather keep the noise than change the data**. So the fix can only be on the **editor side**.

##### ⚠️⚠️ Why the first fix did not work (2026-09-30, user reported the same thing a second time)

User's exact words: "**It still automatically inserts a slash. Rendering still unsuccessful.**", in the screenshot `*你好*` is **upright**
with both asterisks present. The first fix only changed the "skip" branch of `补标记`—**that branch requires a real keypress to land on
the closing asterisk**. But `*` is self-pairing: the closing asterisk is **a character we inserted**, so no keypress ever reaches there.
Thus that item **is only reachable when the user types the third asterisk themselves**, whereas what the user complains about is exactly the "don't type the third asterisk"
path: `x` → `*` → `你好`, and on screen it already looks like `x*你好*`, so who would type another one.

Now the same `收尾事务` is hooked onto **three trigger timings**:

| # | Scene | Who calls it |
|---|---|---|
| ① | After `*甲`, **the user types** the closing `*` (no asterisk on the right) | The "insert a pair" branch in `handleTextInput`, which asks this first |
| ② | The asterisk typed by the user in `*甲\|*` falls directly before the **auto-inserted** closing delimiter | the "skip" branch of `补标记` |
| ③ | Typing the body **completes** the enclosed pair (typing `甲` in `*甲\|*`) | the last sentence of the plain-text path in `handleTextInput` |

① ② pass `结束 = true` (the user types the closing delimiter = "italics end here", and the following characters are plain),
③ pass `结束 = false` (the person types **between** the asterisks; that pair is still open in their mind, and subsequent characters continue in italics).

⚠️ **There is also a fallback, because the pinyin input method does not go through `handleTextInput` at all**: committing a candidate from the candidate box is a single direct
text-insertion `Transaction`. So the plugin additionally hooks `appendTransaction`, which re-asks
`收尾事务` for **every** committed transaction (this time passing `结束 = false`). ⚠️ It can only see the scene **after this pair has already entered the document**
. ⚠️⚠️ **It must actually be attached to the plugin to run**—`appendTransaction` is `EditorState.apply`
asking one by one according to `state.config.plugins`; merely having the function does not count; when the fake view in the first version of the tests was created, `EditorState`
**did not pass `plugins`**, so the "input method path" **would not run at all** in the tests, and "tested" became a lie.
Now the `造视图` shared by both groups explicitly registers the plugin.

⚠️ **Typing `*` at the tail of an existing mark ⇒ not a single character is added** (`尾巴带标记` + `到此为止事务`):
inserting a literal asterisk would put `*甲*\*` on disk—**exactly the "automatic slash insertion" the user complained about**.
Better to swallow this keypress than to manufacture that noise ourselves. (`尾巴带标记` only answers "whether to inherit the mark";
swallowing the key is done by the caller's `dispatch(到此为止事务(state))` statement.)

**Fix**: search leftward from the cursor for the opening delimiter (stop when hitting the same character, or when `textBetween` cannot get a character,
**lookback limit 200 characters**); only when all nine criteria pass is the mark applied:

| # | Criterion | What happens if it fails |
|---|---|---|
| 1 | This character is in the **mark-applying table** (`*` / `_` / `~` / backtick / `=` each have a single or double mark) | ones like `[` that have no mark to apply are still just skipped |
| 2 | The parent node at the cursor is **inline** content | should not apply in places like code blocks |
| 3 | There really is a closing delimiter on the right | without one, it is not a closing |
| 4 | The inner text is non-empty and **did not hit the limit** | ⚠️ hitting 200 characters = the opening delimiter was never found, **not** "a very long pair was found" |
| 5 | The inner text has no whitespace at either end | ones like `* 甲 *` are not touched |
| 6 | The character on the left is indeed this character | catches the scene where "the scan stopped halfway" |
| 7 | The opening delimiter is **not** preceded by `\` | the user is escaping (`\*甲*`); do not touch |
| 8 | The **counts match** between opening and closing (one matches `emphasis`, two match `strong`) | incomplete ones like `*甲**` are not applied |
| 9 | The mark really exists in the schema | prevents silent no-ops when the name is misspelled |

The application is one `replaceWith` transaction (`*甲*` ⇒ a text node with the mark), then place the cursor **after the inner text**,
and `setStoredMarks([])`—⚠️ **this last statement is mandatory**: `insertText` uses
`storedMarks || $from.marks()`, and **an empty array is truthy**, so only an explicit clear can prevent it from inheriting
the mark just applied (without clearing, the first character typed after closing would also turn italic). ⚠️ But it **only
does this on paths ① and ②**—③ is "the person is still typing between the asterisks"; clearing would kick the input after the cursor out of italics
(in practice it degrades to `文(x) + 文(你)@emphasis + 文(好**)`), so that one passes `结束 = false`.

⚠️ **One boundary deliberately left in place**: **an unclosed pair is still literal text**—if only `*甲` was typed and the cursor is moved
elsewhere midway, it will still be escaped as `\*甲`. This is a direct consequence of the principle "rather keep the noise than alter data",
**not a missed fix**. ⚠️ Since 2026-09-30 this **only covers "half-typed"**: `x` → `*` → `甲` already counts as closing
(the auto-inserted closing asterisk is right of the cursor); the first fix conflated these two things, which is why there was a second report.

⚠️ **Record the cost honestly**: for a multiplication notation like `2*3`, the completion step will apply it as `2*3*` ⇒ `3` turns italic.
CommonMark's answer for `2*3*` is originally this, **not a misjudgment**; but people typing multiplication want a literal asterisk.
If you really get bitten, turn off "smart symbol completion" and do not install this plugin at all.

⚠️ **Do not mix the two index coordinate systems** (the first version fell into this): `textBetween` / `Fragment` take
the **parent node's content coordinates**, while `state.tr.replaceWith` takes the **document position**—the two differ by 1
(position = content coordinate + block start + 1). Mixing them once means being off by one character.

⚠️ **Criteria**: `tests/auto-pair.test.ts` **63 cases**—the two tables are inverse tables of each other (to prevent dead rows),
what should be accepted is accepted and what should not is not (the table above is executable), the boundaries of the four criteria, assembly,
+ group seven, 5 cases specifically testing `[` (`[` with `]` / four "should not complete" / skip and backspace on the `]` side /
only the upgrade scene is handled by it / only it is in the upgradable table / `[|]` ⇒ `[[|]]`),
+ group eight, 10 cases specifically testing Markdown self-pairing (`*` / `_` / `~` / backtick / `=` completing a pair,
upgrade, paragraph-start exception, and invalid counts),
+ group ten, 2 cases pinning down the switch (`配对处理(false)` given an empty array, no parameter passed = on),
+ **group eleven, 7 cases specifically testing closing mark application** (§4.20d: `x` + `*abc*` ⇒ `emphasis` / two asterisks matching
`strong` / typing after closing is still plain text / whitespace at either end of the inner text means no application / no opening delimiter means no application /
mismatched opening/closing counts mean no application / `\` before the opening delimiter means no application),
+ **group twelve, 7 cases specifically testing the "three trigger timings"** (added 2026-09-30: at paragraph start, the `*你好*` **typed by the user
themselves** as the closing asterisk ⇒ `emphasis` / `x*你好` third asterisk **not typed** ⇒ same as above / the **input method commit** path
(does not go through `handleTextInput`, uses the `appendTransaction` fallback) ⇒ same as above / all three keys typed ⇒ the third
**is swallowed** with no extra literal asterisk / typing `*` at the tail already applied as a mark ⇒ not a single character is added / `* 项目`
(whitespace after the asterisk) ⇒ no mark applied / `\*甲*` ⇒ no mark applied).
+ **6 extensions from 2026-10-17**: stray closing brackets are not skipped, escaped / already balanced closing brackets are not skipped,
self-paired empty pairs can be backspaced as a whole, `Tab` can cross self-paired closing symbols, and `_` / `~` / backtick / `=`
four real-schema mark-application chains.
⚠️ **Groups eleven and twelve use the real plugin, not pure functions**: from the `$prose` factory at `配对处理(true)`
pull out the ProseMirror plugin and feed it a `EditorState` (both groups share the same `造视图`, which **explicitly registers
the plugin**—see the `appendTransaction` paragraph above). Going this route has two things **you can only learn from errors**:
① the factory body needs `ctx.update(prosePluginsCtx, …)`, so **you must first have `ctx.inject(prosePluginsCtx)`**
(without it, it reports `Context "prosePlugins" not found`); ② `配对处理(true)` returns **a function**
(`$prose` itself), **not an array**—only `配对处理(false)` returns `[]`.
⚠️ **The third one was hit on 2026-09-30**: the offset in `造视图` **must not be `Math.max(1, …)`**—
an empty paragraph has only one position (1); forcing it up to 2 goes outside the paragraph (`TextSelection endpoint not
pointing into a node with inline content`). That is where the empty-paragraph criterion failed.
⚠️ It **cannot prove** three things: "typing `(` really makes `()` appear on screen", "`Tab` really crossed over,
and was not stolen by `indent`", and **the on-disk bytes of the closing pair**—the first two need a real DOM / real key events,
listed for windowed visual inspection in `docs/07`; ⚠️ **the third was already inspected in a window on 2026-09-29**
(`docs/06` §5.37: switch to source mode; on disk it is clean `x*abc*`, not a single backslash).


#### 4.20e Mark wrapping after selecting text (`editor/selection-marks.ts`, 2026-10-23)

The other half of auto-pairing is the "there is already a selection" path: after selecting text, pressing a Markdown mark directly, what the user wants
is to turn the selection into that mark, not to overwrite the whole passage with a single character.

| Key | First press | Press again while keeping the selection |
|---|---|---|
| `*` / `_` / `~` / `^` | wrap one layer: `*甲乙*` | wrap another layer: `**甲乙**` / `__甲乙__` / `~~甲乙~~` |
| Backtick | wrap as inline code | continue wrapping a second layer (usually unnecessary) |
| `=` | directly wrap as `==甲乙==` | wrap another layer consistently with other marks |

After wrapping, **the original text is still selected**, not the cursor placed at the end; this way the second keypress can naturally stack into a strong mark.
The implementation dispatches only one transaction: insert the right side first, then the left side, and finally map the selection to the new document. Cross-paragraph selections,
code blocks, and inline code all return `false` and continue with the editor's default input. The plugin is ordered before
`配对处理`, and is not installed at all when `smart_symbols` is off.

Criteria `tests/selection-marks.test.ts` **7 cases**, covering two-layer stacking, highlight double equals,
plugin entry, cross-paragraph, and the two kinds of code regions. ⚠️ It **cannot prove** the key chain and visual feedback in a real window;
that half must be checked in the unified windowed acceptance.


### 4.21 `Enter` / `Tab` / `Shift+Tab` in tables (`editor/table-tab.ts` / `editor/table-enter.ts`)

What the user reported is items ②③ of `docs/07` item 55: pressing `Tab` in **the last cell** of a table stuffs two spaces into the cell
(and **writes them into the file**); pressing `Shift+Tab` in **the first cell** does nothing, **but the characters typed afterward land elsewhere**.

#### ① Four scenes

| Scene | Key | Old behavior (the bug) | New behavior |
|---|---|---|---|
| A middle cell | `Tab` | move to the next cell (**done upstream**) | unchanged |
| **The last cell** | `Tab` | insert two spaces **into the cell** ⇒ `\| 甲 \| 乙␣␣ \|` **written into the file** | **add a row** below, cursor enters the first cell of the new row |
| A middle cell | `Shift+Tab` | move to the previous cell (**done upstream**) | unchanged |
| **The first cell** | `Shift+Tab` | **focus silently flies out of the editor** | do nothing, but **swallow this key** |
| A middle cell | `Enter` | **exit the table directly**, cursor after the table | move to the next cell |
| **The last cell** | `Enter` | **exit the table directly** | add a row and land in the first cell of the new row |

#### ② ⚠️ What upstream already handles (this section is important; do not reimplement)

`tableKeymap` of `preset-gfm` (goes through `prosemirror-keymap`, ordered **before** this item) **already binds these two keys**:
`NextCell` = `["Mod-]", "Tab"]`、`PrevCell` = `["Mod-[", "Shift-Tab"]`，`ExitTable` =
`["Mod-Enter", "Enter"]`—the first two each merely forward to an upstream `goToNextCell(±1)` once.
So **"a middle cell" in both directions is already handled by someone**; this file does not touch it at all.

📌 **On 2026-10-23 the bare `Enter` was wired back in**: `table-enter.ts` uses `$shortcut`'s
priority 110 to override upstream `ExitTable`; middle cells reuse `goToNextCell`, and the last cell reuses
`表格Tab处理`'s row-adding logic; `Mod+Enter` is still in the keymap responsible for exiting, and `Shift+Enter`
is still a soft line break. This way Tab and Enter share the same row-structure computation, and the disjointed feel of "Enter always jumps out of the table"
no longer occurs.

Each of those two upstream commands has one scene where it returns `false` and **bails out**—"last cell, go right again" and "first cell, go left again"
(`TableMap.nextCell` out of bounds gives `null`). The key then continues onward, and **the bug only occurs in these two fall-through scenes**.

#### ③ ⚠️ Who each fallen-through key ends up with

- **Last cell `Tab`** → `@milkdown/plugin-indent` (`.use(indent)` in `create.ts`).
Its implementation is just one statement, `tr.insertText("  ", to)`: **it does not look at where the selection is, nor whether there is a selection**;
as long as there is a position, it stuffs two spaces in. ⚠️ So ② is not "the indentation was written wrong"; **indentation should never have handled tables in the first place**.
- **First cell `Shift+Tab`** → **nobody catches it** (`indent` only binds `Tab`). The key falls to the browser,
and its default action for `Shift+Tab` is "**move focus out of the editor**". Nothing visibly changes on the page,
so the person thinks they are still in the cell—but the characters typed afterward land elsewhere. ⚠️ **Swallowing this key is intentional**:
"no response" is far better than "silently changing focus".

#### ④ ⚠️ The added row: why not use upstream's `addRow`

Use `goToNextCell(方向)` for "previous cell / next cell" (it recognizes `TableMap` and also `CellSelection`),
**only the "last cell, add another row" branch assembles it itself**: always one `table_row` holding a row of empty `table_cell`
(alignment does not need handling—`keepTableAlignPlugin` of `preset-gfm` copies the header's `alignment` to every cell each time).

⚠️ **The main reason not to use `addRow`**: it finds nodes by **role name** (`tableNodeTypes()` indexed by `tableRole`),
whereas `preset-gfm` has one more independent header row `table_header_row` than upstream, and that row is
spread out by `...originalSchema.table_row` ⇒ **both nodes' `tableRole` are `"row"`**,
competing for the same slot, and **whichever is later in `schema.nodes` wins**, while that order is determined by Milkdown's internal plugin composition
order and **is outside this repository's control**. If it really lands on the header row, what gets assembled is "one header row holding a row of data cells"
—**a document with an invalid schema**. So use `行格类型` in `表格Tab处理`: **recognize by name first**
(`table_row` / `table_cell`, same names as in the `preset-gfm` source), **and fall back to the role table only if not recognized**.

⚠️ A secondary point is also recorded: `addRow`'s new cell type is **copied from "the row above"** (`refRow = -1`).
In the upstream shape where "the header has no independent row", that is correct; after `preset-gfm` gave the header its own row, this rule
**has only one copying method that is correct**, and it did not add a check for that.

⚠️ **A boundary recorded honestly**: in `addRow` there is still a half that copies the previous row's `rowspan` (merged cells),
and GFM tables cannot express merged cells at all, so that half **can never be reached** in this repository. Likewise, "pressing
`Tab` in the last cell of the header row to add a row" **also cannot be reached** under the real schema: `table`'s content expression is
`"table_header_row table_row+"`, so there is **necessarily another data row** after the header row, and `goToNextCell` will always find
the next cell first. So that "ambiguity" is a **latent** pitfall (relying precisely on the order above that this repository cannot control),
not a bug that is smoking today.

#### ⑤ ⚠️⚠️ "Recognizing keys" must look at `keyCode` (the most expensive lesson in this file)

On GTK/X11, **what `Shift+Tab` sends to the web page is not `Tab` at all**: X sends another keysym,
**`ISO_Left_Tab`** (`0xFE20`); WebKit cannot give a name, so `event.key` is **`"Unidentified"`**
(`event.code` is likewise empty). Only `event.keyCode` is still `9`.
Upstream `prosemirror-keymap` recognizes keys by **checking `keyNames[event.keyCode]` first**, so it recognizes them and can move cells.

⚠️ **This is the origin of the story "all unit tests green, but broken in the real window"**: the version that only compared `event.key === "Tab"`
had **all 55 unit tests green**, but in the real window `Shift+Tab` would be let through to the browser ⇒ focus silently flies out,
**and fixing bug ③ was as good as not fixing it** (`docs/06` §5.48 records the six judges that caught it: after pressing `Shift+Tab`, type a
digit, see whether it lands in that cell, and see whether the bytes on disk change). The fix is to **keep both criteria**:
`event.key` is the "proper" criterion (other platforms / other input stacks can provide it), and `keyCode === 9` is the only trace of `Shift+Tab`
still recognizable on GTK/X11.

⚠️ `keyCode` is an outdated property; using it here is **copying upstream's criterion**: this repository must stay consistent with `prosemirror-keymap`
Reaching the same conclusion for the same key means you cannot start a separate set of rules.

#### ⑥ Position (the order of `.use()` in `create.ts`)

**Placed after `配对处理` and before `indent`**. The PM asks `handleKeyDown` in the order of `state.plugins`,
and the first one to return `true` wins:

- Placed **after** `配对处理`: that side's criterion for "jumping out of the right half" is the narrowest (immediately to the right of the cursor is exactly one **empty** closing bracket),
so let it ask first; the table entry catches all remaining cases.
- Placed **before** `indent`: it is precisely the root cause of this keybinding contention (§4.21 ③), so it must come before it.

⚠️ **This is the second contention over the `Tab` key** (the first was the bracket move in §4.20), so all three criteria are narrow:
**bracket → table → indent**.

#### ⑦ Criteria and what was not verified

`tests/table-tab.test.ts` **67 cases** (the four gates / four scenarios / the coordinates and node types assembled from the add-row section /
key recognition for three input shapes / the 9 cases for plain Enter added on 2026-10-23).

⚠️ **It cannot prove "whether `Shift+Tab` can actually be delivered here on the real platform"**—that is exactly the one thing it cannot prove
(in Node, `event` is false). That half can only be opened in a window; see `docs/06` §5.48.
⚠️ **Not tested**: `CellSelection` (dragging to select multiple cells and then pressing `Tab`), **source mode** (there, `Tab` is not bound by anyone),
and the three upstream shortcuts `Mod-]` / `Mod-[` / `Mod-Enter` (this file does not change them).

⚠️ **What is not done** (also stated in the file header): do not change the behavior of upstream `tableKeymap`, do not write special cases for `CellSelection`,
do not change the behavior of `indent`, and pressing `Shift+Tab` in the first cell **does not exit the table**.


---

### 4.21b Table quick bar and right-click "Table" submenu (2026-10-23)

The column-width drag handle has been removed. Tables now use a set of structural operations:

- After the cursor enters a table, a quick bar the same width as the table appears above it: adjust row/column count, left / center / right align the current column, with the delete button at the far right;
- The right-click menu gains a "Table" submenu: insert rows/columns, move rows/columns, delete rows/columns, copy table, format
table source, and delete the whole table;
- Adjusting the row/column count rebuilds the table while preserving existing cell contents; moving rows/columns directly uses
`prosemirror-tables`'s row/column move commands;
- Formatting a table goes through the current Milkdown serializer and then parses back into the document, so it matches the final Markdown
table's canonical column widths;
- The right-click submenu expands from the left side of the parent item when there is insufficient space on the right and the left is available.

These entry points all act only on the current table and do not branch by theme or specific file. Column alignment is constrained by
`tests/table-align.test.ts`'s **3** criteria: modify only the column where the cursor is, covering both the header and
data cells; paragraphs inside cells inherit the cell's alignment value and are not pushed back to the left by the document theme's paragraph rules.


### 4.22 Item 39 (instant rendering of inline markers): **plan and current state** (initiated 2026-10-04; landed 2026-10-31)

The first version on 2026-10-04 only wrote the plan and risks; on 2026-10-31 it landed via route A: inline delimiters are
`notaSyntax` atomic nodes, have document positions and can be edited character by character, and are excluded during serialization by an empty runner.
Starting 2026-11-02, delimiter input is also synchronized through the source state machine: when auto-pairing is off, only the user's keystrokes are inserted,
and complete constructs are normalized within the current transaction; when on, they are first paired according to Typedown rules and then synchronized and normalized. Standard
ProseMirror emphasis / strong / inline-code input rules have been filtered out to avoid two sets of rules competing for the same input.
In the same batch, the closing criterion for strong markers was changed to **the nearest same-width closing delimiter**:
the first half of `**Tauri 2*. Approach **Typora**` (including the trailing space) is strong, and the following
`Typora**` remains literal, sharing the same parser with headings and body text.
Backslashes, per CommonMark, only escape ASCII punctuation; the backslashes in `\LaTeX` and `&\LaTeX$`
remain as-is and will not be swallowed as an escape pair just because the following `L` is a letter.
When the input method order is "type two `$` first, then go back to the middle and type `\LaTeX`", the backslash is inserted as ordinary
ProseMirror text, and the adjacent `$` will not become a `notaLiteral` atom; this way the math input
rule can still recognize the complete formula when the last character lands, without having to switch to source mode and come back to rebuild.
The cursor retains an independent document position between any marker characters; `**1*|*` is a legal editing position, not a decoration-layer approximation.
Below, the original risk list is retained, and the boundaries that have been settled or are still valid are kept as implementation constraints.

#### What we want to achieve

The user's exact words on 2026-09-22 (regarding the **block-level** half) were "if only two `##` have been typed, then just semi-transparent, not disappearing".
The inline half (`docs/07` item 39) wants the same thing: the pair of `**` in `**粗体**`,
**fade** when the cursor enters and **retract** when it leaves—and **`**` must really exist in the document**.

#### Where we are today (facts, not a plan)

| Existing | What it governs | Where those markers are |
|---|---|---|
| `editor/instant-render.ts` (154 lines) | **Block-level**: blockquote / bullet list / ordered list / code fence | Drawn in the **left gutter** when the cursor is inside the current block, and retracted together with its width when leaving. Blockquote, bullet list, and fence use theme-overridable SVG; position is vertically centered by `top:50%`. ⚠️ It is `Decoration.node`, **not in the document** |
| `editor/mark-hint.ts` | **Inline hints and backtracking pairing**: when the cursor falls into a supported marker, draw the source delimiters character by character on both sides of the text; after text changes, it also recognizes simple pairs that have already appeared completely | One `notaSyntax` atomic node with a document position per character, `marks:""`, `--fg-faint`; `toMarkdown` runner is empty, **will not be written back to the file repeatedly** |

After 2026-10-31 this gap has been filled: symbols are no longer just decoration but atomic nodes in the document tree.

#### Three routes (choosing which one is the core decision of this item)

- **A. Markers as real text nodes** (Milkup's approach, which the user named as a reference): attach a
marker flag such as `syntax_marker` to the marker, and the decoration layer adds/removes a hidden class according to `selection.head`.
✅ The only route that can achieve both "visible" and "editable" at the same time.
- **B. Continue with pure decoration** (extend `mark-hint.ts` to "hide when the cursor leaves"): the least effort,
⚠️ but **you can never get "the cursor goes into `**` to edit it"**—and that is exactly what is wanted, so this route is a concession, not the answer.
- **C. Force it in with fake nodes**: ❌ a pitfall the community has stepped into; the symptoms are written in the cell for `docs/07` item 39—
**typed characters run in front of the marker, the cursor cannot enter, and backspace cannot delete it**. Do not take this route.

#### Eight risks (each with a verifiable criterion)

1. **Save format (the biggest one)**. After markers enter the document, serialization must output `**` **only once**.
Today `strong` has that pair of delimiters added by the remark serializer; if the markers also become text,
it will become `****粗体****`. → Criterion: the family of test cases in §4.7 of this file ("open and save again, bytes changed")
plus one round-trip case for each inline marker. ⚠️ **Do not use only a bare remark probe**—§4.7 records that it will give
a wrong "no problem" conclusion; **it must be end-to-end**.
2. **Input rules will conflict**. Today typing `**` is turned on the spot by the input rule into `strong`, and `**` is swallowed into the syntax
(completely isomorphic to the `#` case of "only becomes a block on Enter"). After markers become real text, the same thing has **two sources**,
and one must be chosen as the truth. We can follow the precedent of `editor/heading-on-enter.ts`: **keep that text
and filter out the input rule by reference**.
3. **Selection and clipboard**. Once markers enter the document, selection positions count them in. Today there are two places that directly consume selected text:
`editor/caret-snapshot.ts`'s `text` (§5.2b, what is given to the plugin is **plain text**) and
`ui/useClipboard.ts`'s copy/cut (the criterion is "the menu and `Ctrl+C` must get the same copy").
→ Criterion: copy a piece of bold text, and the two routes are byte-for-byte identical; the `text` returned by `get_selection()`
must either **always include markers** or **never include them**, no case-by-case behavior allowed.
4. **It will drag in BUG-56**. `# **你好**`'s markers leaking into the tab title is a problem of "stripping markers
from markdown text", which is a different matter from "whether markers should enter the document", but **settle that one before changing this**—
otherwise the same phenomenon will have two manifestations, and when reported it will be impossible to tell which one caused it.
5. **Half-typed states must also survive**. A `**甲` with only the opening delimiter typed is a **legal document state**:
it must be savable, reopenable, and undoable. → Criterion: type `**甲`, save, reopen, and the bytes on disk are exactly the same.
6. **IME** (landed 2026-11-01). During composition, ProseMirror adds
`"composition"` metadata to each transaction; after `mark-hint` sees it, it **does not rewrite the current paragraph**; otherwise
the preedit DOM that WebKit is reading will be moved away, and the subsequently committed Chinese will inherit the previous paragraph's highlight.
`compositionstart` also records "whether the cursor was just outside the left/right closing marker", pinning the DOM selection
outside; after `compositionend`, wait for ProseMirror to finish reading the final DOM, then check
`event.data`. Only when "it started from the outside but the text fell entirely inside the marker" is it moved back outside;
normal composition inside bold/highlight is never touched. → The criterion is in
`tests/inline-editing-rewrite.test.ts`: composition transactions do not change the document, a mistaken fall inside is moved out,
and a correct fall outside does not inherit the marker.

📌 **Undo boundary in the same batch**: active markers consist of atomic nodes with document positions, and undo transactions restore
the entire tree from before input, and those trees may still carry the temporary delimiters from that time. `findActiveMarkRange`
now only recognizes the group of delimiters closest to the body text and whose length exactly matches the Markdown syntax requirement; extra atoms
stacked back from history on the outside go into ordinary cleanup. Criterion: after `==1==|`, type `~` and then
`Ctrl+Z`; one undo should return to `==1==|`, not `===1===|`.
7. **Performance**. The recomputation scope of the fade layer must be limited to the **current block**, and must not scan the whole document—`editor/writing-modes.ts`'s
"without caching, every arrow key press walks the whole document" is the same lesson.
8. **Upstream schema**. ⚠️ This repository's established policy is **not to change the upstream schema**: the formula in §4.6b does exactly this
(only add views, do not touch the schema). But this item **probably cannot avoid touching it** (markers must become part of the document).
→ When actually doing it, first verify whether this policy still holds, and write the conclusion into this section.

#### Phases (when actually doing it, follow this order)

1. Prerequisite (**completed**): the cell for `docs/07` items 35 / 36 originally said "do them first to accumulate NodeView experience"—
those two items were ✅ on 2026-09-22 (`editor/code-block.ts` is the only `$view` in the whole repository).
⚠️ The wording of that cell is outdated, and this batch changes it as well.
2. **A read-only pilot**: first pick **inline code** (`` `甲` ``) only. Its content is text to begin with,
so markers and content are naturally on the same level, with the least risk; what is verified is items 1 and 5 above.
3. **Full rollout**: connect bold/italic/strikethrough/highlight/superscript and subscript together; only then do items 2, 3, and 4 need to be touched.


### 4.23 The commands executed by the right-click menu go through the **same `EditorCommand` path** (2026-10-04)

The right-click menu (`docs/04` §2.1d) **does not open a new execution path**: the dispatch line in `ui/ContextMenu.tsx` is
`命令表[id]?.()`, **byte-for-byte identical** to `onCommand` in `App.tsx`—the command table is
the one in `ui/useCommandTable.ts`, and the landing point is still the `EditorCommand` whitelist in §4.1.

Therefore **every item in the editor tier** is just "another button": bold/italic/inline code/link,
the four paragraph icons, and every item in the two submenus all take **exactly the same** path when clicked as the format toolbar and the menu bar.
⚠️ This is also why `ui/FormatBar.tsx`'s `按钮` table **may only read `icon` / `按钮亮着` / `字形类` / `提示`,
and must never read `cmd`**: `cmd` is the `onCommand` → `EditorCommand` path, which is **two** paths with the command table,
and mixing them up results in "clicked but nothing happened".

#### Two batches of new commands

| id | Where it lands | How it is implemented |
|---|---|---|
| `edit.delete` (new in this batch) | Edit menu + the 🗑 in the right-click menu row | One line in the command table: deleting the selection is **`run("insertText", { text: "" })`** + `needsDoc: true`. ⚠️ It **has no `accel`**—this is intentional, and the reason is written in that command's comment |
| `edit.copyAsPlain` / `edit.copyAsHtml` | Right-click menu "Copy as…" submenu (parallel to `edit.copyAsMarkdown`, the latter is in `MENUS` and also in the Edit menu) | **Not on the editor**: they go through the `ui/useClipboard.ts` read/write chain (the section in `docs/04` §2.1d), so they **have no** `EditorCommand` |

⚠️ **The input-box tier does not go through the command table at all**: undo/redo/select all/cut/copy/paste live in
`ui/ContextMenu.tsx::落到输入框` (for the criteria and the order of "write the clipboard first, delete only after success", see
`docs/04` §2.1d). Therefore `tests/context-menu.test.ts`'s group "every clickable id must have a handler"
**must exclude those six**—they are not "forgot to implement", but **deliberately a different path**.

⚠️ **`edit.select` (select all) is the only one that exists only in the input-box tier and does not appear in the editor menu**:
select all in the editor goes through the browser's native mechanism (`Ctrl+A`), and giving it an entry in the right-click menu would be redundant.
⚠️ **Precisely because it is not in the command table, it was drawn gray during the window check on 2026-10-04** (the criterion for the gray list is "whether
this entry is in the command table")—the fix is that the input-box tier **grays out none of them**, see `ui/context-menu.ts::这一档的灰`;
on the same day it was also measured that it **acts on the wrong target and selects the entire body text** (when focus has not been returned), so those five `execCommand`
now all first ask whether `还焦()` succeeded (`docs/04` §2.1d).

### 4.24 The section inside code blocks is **edited by CodeMirror** (`editor/code-block-cm.ts`, 2026-10-06 item 101)

📌 **2026-10-19: the `codeBlock` command was changed to a real toggle.** When the cursor is not in a code block, it still calls upstream
`createCodeBlockCommand`; when already in a code block, it calls `turnIntoTextCommand` to return to a normal paragraph.
The upstream command returns `false` when "already a code block", so the old button gave no visible feedback on the second click.

📌 **2026-10-25: huge gap after the `math` fence.** `syncChrome()` originally used
`view.hasFocus()` to decide whether to keep the math source area expanded; this boolean means "anywhere in the body editor has focus",
not "the selection is in this code block". When the cursor moves to a paragraph below, the source area still remains in the layout, appearing as a whole extra blank block after the rendered box.
Now it expands only when `selection.from >= getPos()` and `selection.to <= pos + node.nodeSize`,
or when focus is actually in the code block subtree; it retracts immediately after leaving.

The approach set by the user on 2026-10-06: "**Introduce an open-source project: CodeMirror. Solve the code box.**"
—Before that, code blocks were pure ProseMirror `code_block`, and `auto-pair.ts` could only add
"pairing" to it; **indentation and `Tab` could not be added** (those two require looking at context line by line and are the editor kernel's job).

**In `pre` there are now two layers of DOM side by side** (the structure diagram at the top of `editor/code-block.ts` is authoritative):

| Layer | Class name | Who manages it | What it does |
|---|---|---|---|
| Hidden | `.nota-code-text` (`<code>`) | ProseMirror | This is contentDOM. **The document tree, undo stack, saving, and find read from it**; keep the layout box but move it outside the canvas and set it to `visibility: hidden`, not `display: none` (PM needs to map positions in by text offset, and elements without a layout box cannot be mapped). ⚠️ It also cannot stay at the origin disguised as zero-size: WebKitGTK will still count it into native selections spanning code blocks and draw the same text again below the visible code. External document themes may change `pre code` to inline display, so position, display, and selection-isolation properties all carry `!important` |
| Visible | `.cm-editor` | CodeMirror | The layer the user sees and types in |

CodeMirror injects its base and theme styles at runtime, so this embedded view
also passes the page CSP nonce through `EditorView.cspNonce`. Without it,
WebKit and WebView2 block the gutter layout CSS and line numbers no longer sit
beside their source lines.

Code-block selection has two coordinated modes. A focused embedded editor
mounts CodeMirror's `drawSelection()`, which paints full-line selection
rectangles: a line whose selected range continues through its newline fills to
the right edge, the final partial line stops at the selected character, and the
line-number gutter stays outside the selection. The shared Nota caret hides
CodeMirror's own `.cm-cursor` layer. When the CodeMirror surface is not focused,
`editor-blocks.css` restores native `::selection` painting with the same
foreground-mixed color, so whole-document and reverse drag selections can still
cross code blocks. Removing either half breaks one of those two selection
paths.

⚠️ **Inline marker re-parsing must exclude code blocks**: `code_block` is also `isTextblock`, and looking only at this item will cause `markHint` to re-pair `*` / `_` in code as if it were an ordinary paragraph and feed it back. On 2026-10-31 in the real window, every input in a code block copied the tail into a top-level paragraph below; the four inline rewrite entry points now uniformly use `parent.type.spec.code` to block it, and code blocks only go through the minimal text transaction from CodeMirror → ProseMirror.

⚠️ **Bracket pairing inside the code block itself is still provided by CodeMirror**: `closeBrackets()` and
`closeBracketsKeymap` take effect for `(` / `[` / `{` / single and double quotes, including auto-closing, crossing over existing
closing brackets, and backspacing empty pairs. Backticks are required to remain literal input and are not auto-completed into template strings or Markdown
inline code. It only applies to the embedded source editor; the body text has a separate `auto-pair.ts` basic bracket layer,
and the two do not share state.

**Shared code-block caret (updated 2026-12-20):** every embedded CodeMirror
instance installs `sharedCodeMirrorCaret()`. CodeMirror's native `.cm-cursor`
and native CSS caret stay transparent on every platform, including during IME
composition. `CompositionCaretTracker` measures the changed text node during
preedit, and the shared overlay stays at the preedit endpoint. Normal caret
height uses the current line's computed font size rather than the editor base
size, preserving glyph proportions in themed source and code surfaces.
`code-block-cm.ts` still writes inline transparent `caret-color` and
`forced-color-adjust: none`, marked `data-nota-caret-build="inline-mark-v8"`,
as the final WebView2 and high-contrast fallback.

⚠️ **The `overflow` of the outer `pre` must be `visible !important`**: the language selector is absolutely positioned outside the lower edge of the code box, and the GitHub document theme has `#write pre { overflow:auto }`; the ID selector overrides ordinary Nota rules and clips the selector, leaving only a top sliver stuck inside the border. `.nota-code-wrap` also keeps visible overflow.

📌 **2026-11-08 Reproduced and fixed the language box gap under Windows/zoom**: the lower-right corner of the code block
positioning previously took the viewport coordinates of `getBoundingClientRect()` and wrote them back to CSS `top`; after browser zoom,
the viewport rectangle had already been multiplied by the scale once, and CSS multiplied it a second time; under 125%, Chromium measured an excess of
`18.7px`. Now, when the positioning ancestor is `pre`, use
`pre.offsetHeight - pre.clientTop` instead, using the same set of layout units as CSS `top`.
Chromium targeted E2E verifies at all three levels 100% / 125% / 150% that the language box sticks to the bottom edge of the code block;
an 8px inset is kept on the right side, and the assertion is also converted according to the actual zoom, no longer misjudging a legitimate 8px as an offset.

⚠️ **Why not let CodeMirror directly serve as contentDOM**: CM's DOM is "one
`<div class="cm-line">` per line", whereas ProseMirror maps positions into contentDOM by **text offset**
(`domFromPos`, `Decoration`). The two coordinate systems do not match; `plugin-prism`-style inline decorations attached by offset
would be misaligned across the board.

**Synchronization is "push segment by segment", not "replace the whole block"**: a keypress in CM → `算最小改动` computes the segment that actually changed
→ a single PM transaction replaces only that segment, while moving PM's selection to the cell of the CM caret. The reverse direction (editing in source mode,
undo, external whole-document replacement) goes through `update()`: push the node text into CM.

⚠️ **Echo prevention relies on two locks** (one on each side, both named `同步中`): the CM lock handles "is the change CM received
one it just pushed back itself", and the PM lock handles "is the change PM received one it just pushed out
itself". **Without either lock**, the caret will jump and the undo stack will be fragmented.
⚠️ What is pushed is the segment extracted by `算最小改动`—if the whole block were replaced, every keystroke would record a "whole-block replacement",
and a single undo would swallow an entire paragraph at once.

⚠️ **There is only one undo system, owned by ProseMirror**: the CM side **deliberately does not install `history()`**,
`Ctrl+Z` / `Ctrl+Shift+Z` are routed back to PM's `undo` / `redo` by the keybindings of `code-block-cm.ts`.
The consequence of installing two systems is that "edit one character in a code block → click into the body → press `Ctrl+Z`" only undoes the body step,
while the user thinks they are undoing the edit just made.

⚠️ **Editor-level shortcuts such as `Ctrl+B` no longer fall through to the body**: when CM has focus,
`document.activeElement` is `.cm-content` (a **nested editing host**), and
ProseMirror's `hasFocus()` evaluates `activeElement == view.dom` → false →
`selectionToDOM` **returns directly**; PM will not try to grab the selection. The other side of the same matter is that
the `stopEvent` criterion is relaxed to the **entire `pre` subtree** (previously "three widgets"): every keystroke in the code area
counts as "a matter internal to this node"; if one leaks through, PM will re-parse DOM that does not belong to it.

📌 **2026-11-04: Four-direction exit at the start/end of code blocks is judged by absolute source boundaries**. Only `←` / `↑` at offset 0
call the host `leaveHeadCell`; only `→` / `↓` at the end of the source call
`leaveTailCell`; middle positions have the arrow keys consumed by CodeMirror itself. Ordinary code, LaTeX / Math
fences, Mermaid, and `$$` formula blocks share the same boundary rule; the textarea before loading also moves
the caret itself and stops the event from bubbling to the body.

📌 **2026-12-13 issue #16**: a ProseMirror NodeView selection offset is
inclusive of the source length. Entering a code block from the paragraph below
now places the CodeMirror caret after the final character instead of before it.

📌 **2026-10-25: Backspace at the start of a code box**. When the caret is at CodeMirror document offset `0`
(empty selection), this press is no longer swallowed. `code-block.ts` calls `code-block-lift.ts`
to split the `textContent` of `code_block` by newline into a group of ordinary `paragraph`, keeping empty lines as well;
a single `replaceWith` completes the whole-block conversion and places the selection at the start of the first paragraph. Non-empty code content is not lost,
and a single `Ctrl+Z` can restore the original code box. Before changing, first read the pure-node test
`tests/code-block-lift.test.ts`。

⚠️ **Highlighting still has only one source**: `refractor`. `分色()` counts the leaves it tokenizes as
`{从, 到, 类}`, with class names **copied verbatim** from `token xxx` (the `editor-blocks.css` color scheme still works as before),
and then hands them to CM's `Decoration.mark`. So "switching to CM results in two highlighting systems" did not happen
—the `plugin-prism` half is still in the plugin list (other nodes still use it), only in this code block cell
its decorations are drawn on the zero-sized contentDOM and are invisible.

⚠️ **The word-wrap toggle must be live inside code blocks**: the `html[data-code-wrap="off"] { white-space: pre }` on `pre`
**cannot reach inside CM** (`.cm-content`
has its own `white-space`), so this is a `Compartment` plus a `MutationObserver` watching
`<html data-code-wrap>`. If only CSS were written, that toggle would be dead
—"a toggle that does nothing when flipped" is an old problem explicitly called out in this repo (the category of accounts in `docs/09` §2).

⚠️⚠️ **The most expensive pitfall is here: the `pre` of a code block must write its own `contentEditable = "false"`.**
If it does not provide it, the code block will **go completely dead**, and the symptoms are highly misleading: **you can type** (characters go into the code block),
but **the caret is not displayed, `Backspace` does not move at all, `Tab` inserts a tab, and Enter is pressed at the start of the line**.

Mechanism: the browser allows only **one** editing host to be `document.activeElement`, and **WebKitGTK, in the case of
nested contenteditable, recognizes the outer one** (`.ProseMirror`); CodeMirror's
focus criterion is exactly `activeElement == .cm-content` (`@codemirror/view`'s
`get hasFocus`)—so it **always believes it has no focus**, and the entire keymap does not execute.
And the illusion of "you can type" is the easiest thing to lead people astray: typing is written directly into the DOM by the browser, **bypassing the keymap**.

⚠️ `contenteditable="false"` draws this segment as a **non-editable island**, so the `.cm-content` inside it
becomes its own editing host and can obtain activeElement (descendants of an explicit `true` remain editable within the ancestors of `false`).
📌 **Measurement method** (this is how it was settled this time): temporarily change `"&.cm-focused"` of `EditorView.theme`
to `outline: 3px solid red`, open the window and click the code block—**a red box = CM has obtained focus**;
if not, this one was missed.

Criterion: `tests/code-block-editing.test.ts` **21 items**, pinning down three pure functions
(minimal-change character boundaries, whether the color-segmented intervals can be concatenated back to the original text, and the three levels of caret landing positions for Enter continuation).
⚠️ **How many cells `Tab` inserts has been measured (2026-10-07, item 101 ⑥)**: **4 spaces**, not a tab, and not CM's factory default of 2.
That number is defined in one place in `code-block-cm.ts::缩进宽度` (`indentUnit.of(…)` + `indentWithTab`, `Tab` / `Shift+Tab` /
all three Enter-continuation paths read it). 📌 The measurement method at the time: open the window, press `Tab` once in the code block, extract the original text and look at the bytes—
it lands as `    z` (four spaces + character), and **not** `^I`; dump that line with `sed -n l` to confirm there is no tab.
⚠️ Writing it as 2 cells or a tab would **look correct** (indentation is indentation), so this cell is recorded as "measured", not as "should be".

⚠️ **The "current line" faint background in code blocks (BUG-70, fixed 2026-10-07)**: the `highlightActiveLine` extension had previously **never been installed**
(the rule had always been written in the theme, so it looked like "installed but not working"). When installing it, a criterion of **showing color only when focused** was configured—
`& .cm-activeLine { background: transparent }` + `&.cm-focused .cm-activeLine { … }`: when not focused, that line
leaves no color band (the same criterion as source mode, see `docs/07` BUG-70). ⚠️ The color of this cell uses `color-mix(… 5% …)`
rather than the `--bg-subtle` in the ledger—**the code block's own background color is `--bg-subtle`**, so copying it verbatim is as good as not drawing.
⚠️ **The feel itself (pairing, indentation, whether the caret jumps) only counts after visual inspection in the window**; pure logic criteria cannot prove it.

⚠️ **On the evening of 2026-10-07 (BUG-71), each of these two themes received an extra fix, both related to "the selection cannot be drawn"** (what the user reported
was **source mode and split preview**; the code block side was measured together in the same batch):
① **The current-line background color of the source mode level is changed from `--bg-subtle` to the same `color-mix(… 5% …)` as here**—
an opaque line background will cover the **selection falling on the caret's line** entirely (CM's selection layer has a negative z-index and sits beneath the line background,
and the endpoint of a drag selection is always on the current line; the symptom is "cannot select text in source mode"). ⚠️ **The color of this level must not be written back to an opaque color in the future**.
② **The first selector of the selection rules on both sides is written out in full following CM's own** (`&.cm-focused > .cm-scroller > .cm-selectionLayer
.cm-selectionBackground`）：写短了权重压不过 CM 出厂的聚焦色 `#d7d4f0`, **when focused it draws its light purple,
and only when unfocused does `--bg-active` take over** (the same selection with two colors). For the mechanism, the color-picking criteria for both light and dark sets, and the measurement method, see `docs/07` BUG-71
and `docs/06` §5.58.

### 4.25 The "Selection" family + `Alt+↑/↓` + code block whole-line clipboard (2026-10-07)

These three things in this batch were all selected from the suggestions of "another reference" (selection commands, move up/move down, plain-text paste,
code block whole-line copy/cut); before doing them, **the existing implementations in this repo were checked first**—so what is "new" is only those few commands and keybindings,
and the underlying criteria (how words/sentences are split, how blocks are moved) were all written fresh for this batch.

#### ① The "Selection" family: **both modes share one `select.ts`**

Four commands: select current line / select current word / select current sentence / select word and delete (`Ctrl+L` / `Ctrl+D` / `Ctrl+E` /
`Ctrl+Shift+D`); the implementation and the three-layer split are in the `src/editor/select.ts` section of `docs/02`.

⚠️ **The most important point is that "what the two modes select must be the same"**: source mode has the Markdown source text in hand,
and could directly use CodeMirror's `wordAt`, but then "a word" in the two modes would be **two sets of criteria**
(CM by `\w` + language rules, `Intl.Segmenter` by dictionary); sooner or later the user would hit "switch modes,
and the same word is selected differently"—with no way to tell whose fault it is. So the source side calls **the same pair of pure functions**
(`选词区间` / `选句区间`); the only difference is the **scope**: source mode is limited to the **current line** (the "line" of the source
is a line in the file), and WYSIWYG is limited to the **current text block**.

⚠️ **"Line" is therefore inherently not the same thing**: source mode uses **CodeMirror's own `selectLine`**,
**including the trailing newline**; WYSIWYG is a paragraph, **not including** it. This is not an oversight but faithful: the "line" on the source side
is the bytes including the newline; delete it and the line is gone.

⚠️ **The two most commonly hit landing points** (both are "the user points at the one just finished, but the command goes to the next one"):
the caret **right against the end of a word** (`hello|`) → select the word **just passed**; the caret **right against a period** (`你好。|`) →
include **the sentence just passed**, together with the period. The criteria are written in these two pure functions (the tail cell of the half-open interval),
and WYSIWYG and source mode **both** benefit.

⚠️ **The code block is a fork**: the four commands on the PM side, upon recognizing `spec.code`, return `null`—the code block's
caret and selection live on the inner CodeMirror (§4.24); setting a selection "inside the code block node" on the PM side
**lights up nothing on screen** (when that instance holds DOM focus, PM's `editorOwnsSelection()` is false,
`selectionToDOM` returns directly, and the NodeView's `setSelection` is never called at all).
⚠️ But **inside the block it is not "do nothing"**: `Ctrl+L` / `Ctrl+D` / `Ctrl+Shift+D` are handled by that CM
**itself** (`code-block-cm.ts`, **sharing the same pair of criteria** with `select.ts`—this is an extension of the "what the two sides select
is the same" criterion); ⚠️ only `Ctrl+E` (select sentence) **does nothing on either side**: there is no concept of "sentence"
in code, and scanning code with sentence punctuation only cuts out half-identifiers. ⚠️ Thus there is one **faithfully recorded inconsistency**:
**clicking those four in the menu does nothing inside a code block** (the menu goes the PM route), while the keybindings work—this is not lying,
it is "the owner of this piece of text is not it" (`docs/07` records this account).

⚠️ **Inline atoms must occupy one character** (images, formulas, hard breaks): `textBetween` by default gives them an empty string,
but they each occupy one position in the document—without padding `leafText`, "in-paragraph offset → document position" would be misaligned across the board
(hard breaks padded with `"\n"`, the rest with `U+FFFC`).

⚠️ **The tokenizer depends on the environment**: if `Intl.Segmenter` is available, use it (Chinese is split by dictionary); otherwise fall back to
the `\p{L}\p{N}_` regex (Chinese will be joined **as a whole paragraph** into one "word"). Precisely because of this, the test cases only pin ASCII,
and for Chinese only pin "containment relationships"—**do not assert in test cases how Chinese is split**; that is the answer given by the environment.

#### ② `Alt+↑` / `Alt+↓`: **must be handled by itself, otherwise `joinUp` will eat it first**

⚠️⚠️ The situation of these two keys in this repo is **of the same family** as `Ctrl+U` (BUG-58): in the editor's merged keymap
**someone is already there**—ProseMirror's `baseKeymap` binds `Alt-ArrowUp` / `Alt-ArrowDown`
to `joinUp` / `joinDown` (**merging** the paragraph where the caret is with the adjacent paragraph), and it runs first and
`preventDefault()`, so `ui/useMenus.ts`'s `if (e.defaultPrevented) return`
(The real culprit behind BUG-49) **lets the entire key through**. If it doesn't intercept, what the user sees when pressing `Alt+↑` is not "no response,"
but rather **this paragraph and the previous paragraph being merged into one**—ten times harder to diagnose than no response.

So `editor/move-block.ts` intercepts it with `handleKeyDown` itself (in props order it naturally comes **before** the merged keymap
**ahead**, no need to fight over priority), and has **two "acknowledge but do nothing"** branches: `event.defaultPrevented`
(the CodeMirror inside the block has already handled it) and **at the edge/in a table** (can't compute a plan)—both return `true`
to **swallow** the key; if let through, `joinUp` would take over.

⚠️ **In a table, do nothing** (no row/column movement done; "shifting the whole table up" is the worst); ⚠️ **at the edge, just don't move**
(don't wrap around, don't error); ⚠️ when the viewport is inside a **list item**, what moves is that **one list item** (find the deepest list level),
not the entire list. ⚠️ Dispatch only **one** transaction: if split into two, `Ctrl+Z` only undoes half the journey.

#### ③ `Ctrl+Shift+V` paste as plain text: **the same path as `edit.paste`**

This app's paste **only ever inserts plain text anyway** (Milkdown's clipboard plugin doesn't define `clipboardParser`,
and `editor/paste.ts`'s dispatch also only acts on the "text" branch), so this item has no new implementation—
in `ui/useCommandTable.ts` it and `edit.paste` land on **the same function** (`剪贴板.粘贴()`).
This item is kept because that key is muscle memory (it's in Typora's Edit menu).

⚠️ **On WebKitGTK a prompt pops up** ("The system does not allow reading the clipboard from the menu, please press Ctrl+V to paste"):
that's the environment locking `navigator.clipboard.readText()` behind permissions (the existing fallback in `ui/useClipboard.ts`'s
entry), **the write-clipboard path works fine**. This is not the item being unimplemented—**on other WebKit versions
it may just work directly** (`readText`'s permission behavior is determined by the environment).

#### ④ **Whole-line** copy/cut in code blocks + a WebKitGTK quirk

With no selection, pressing `Ctrl+C` / `Ctrl+X` in a code block operates on the **whole line** (including the trailing newline); with a selection, it behaves normally.
It hooks onto the CM inside the block (`editor/code-block-cm.ts`'s `整行剪贴`), **and records which key
was pressed this time**.

⚠️⚠️ Why "record the key": **WebKitGTK dispatches `copy` / `cut` events twice each** (`paste`
only once, confirmed by testing). Taking them all at face value means **writing to the clipboard twice, and `cut` deletes twice**.
`按键没办` (a `WeakSet<EditorView>`) + a "record-only, `return false`" keybinding
(`记按键`) together block the second pass.

⚠️ The companion is `ui/useMenus.ts`'s **pass-through gate** (`剪贴板键`): when the four keys `edit.copy` / `edit.cut` /
`edit.paste` / `edit.pastePlain` target the CM inside the block (`.nota-code-cm`),
**don't enter the global path**—running both means another "cut twice". ⚠️ Match by class name, not `.cm-editor`:
source mode is also `.cm-editor`; matching by that would let source mode in too.

⚠️ **How far it's been verified**: `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+Z` / `Ctrl+D` /
`Ctrl+Shift+D` in code blocks have all **been pressed in a window** (`docs/06` §5.55), and the **clipboard contents of whole-line copy/cut were compared byte by byte**.
⚠️ Not measured: **the right-click context menu items in code blocks** (those go through another path), and
**whether `copy`/`cut` also dispatch twice on other WebKit versions**—the `记按键` layer is **designed for "will repeat"**,
blocking duplicates and letting the first pass through normally when there's no duplicate; correct in both environments.

### 4.26 The "Link" dialog: insert / edit / remove (`editor/link-edit.ts`, 2026-10-07)

The user's exact words on 2026-10-07: "Update the hyperlink logic: inserting a link brings up a window: 'Link display name'
and 'Link content'. If you single-click a link, also show this window." (`docs/07` items 96 + 102.)

#### ① Why this isn't "putting `askPrompt` in a different box"

The upstream `toggleLinkCommand`, broken down, is **`toggleMark(linkSchema.type(ctx), payload)`**
—**it doesn't insert a single character**: it only marks the selection; with an empty selection it only sets `storedMarks` (the next typed character carries
the link). So "cursor at an empty spot, click 'Insert Link', nothing appears on screen" is **inevitable**, while what the user wants
is "those characters appear right there in the body". ⇒ What's needed is **a real implementation** (`linkSet`), not a rephrasing.

⚠️ At the same time, **don't lose** the "click again when already a link = remove link" capability (today provided by the command's toggle
semantics): it now goes through **the "Remove Link" button in the same dialog** (`linkRemove`)—**keep the text,
only strip the mark**.

#### ② Three layers, same split as `select.ts` (criteria must be unit-testable)

| Layer | Input | Tested by |
|---|---|---|
| `链接落点` / `源文链接区间` / `源文链接` / `摘源文链接` | **Plain strings** | `tests/link-edit.test.ts` |
| `链接区间` / `建链接事务` / `摘链接事务` | A **PM document** (+ `EditorState`) | Same as above (`Schema` suffices, **no DOM needed**) |
| `装链接` / `摘链接` | A `Editor` | Visual check in a window (`docs/06` §5.59) |

⚠️ **Both modes share the first group**: the source mode side (`source-commands.ts`'s `linkSet` / `linkRemove`
two `case`) calls the same set of pure functions—writing a separate "what counts as one link" would eventually become "switch modes,
and the same link edits differently".

#### ③ The address gate (**same answer as `url-link.ts`**)

When the address is **empty**, or passes `危险协议` (`javascript:` / `vbscript:` / `data:` / `file:` /
`blob:`, the criterion being "the prefix after stripping all whitespace and control characters"): **don't write it as a link, fall back to plain text**.
Both are two directions of the same statement—**not a single character the user entered may be lost, and not a single executable link may enter the document**.
⚠️ This is **the same answer** as the auto-detection path (`url-link.ts`: if it can't be recognized, leave it as text);
if each side judged separately, "typed it's not a link, inserted it's a link" would become a difference nobody can explain.
⚠️ When the name is empty, **use the address instead** (a link with an empty name can't be clicked or seen on screen).

#### ④ Three landing points, one set of criteria for both modes

| Cursor/selection | Landing point |
|---|---|
| Cursor is **already on a link** | **Replace the whole thing** (both name and address replaced with the two in the dialog) |
| Has a selection | Replace the selected span ("select some text then press `Ctrl+K`" is the most common starting move) |
| Empty cursor | **Insert a new one** at the cursor (this is what item 102 wants: "directly give an editable placeholder") |

⚠️ **Consecutive sibling nodes with the same address must be merged into one**: PM's text nodes merge by "same marks", but the same link
split by other marks (e.g., a bolded link) spreads into two nodes—looking only at the one the cursor is on, one edit
only changes half. ⚠️ **Code blocks give `null`**: the cursor and selection in that span live on the inner CodeMirror
(§4.24), so the "link" recognized on the PM side doesn't match the on-screen cursor.

#### ⑤ Clicking a link (`ui/useLinkClick.ts`)

Single click → pop up **the same dialog** (both fields show current values; `editing` is true so there's an extra "Remove Link" button);
`Ctrl` (or `⌘`) + click → hand off to the system browser (`openUrl`, **no dangerous protocol is allowed through**).
⚠️ **Speak up when it can't open**: on `openUrl` failure, show a red toast (`ui/useLinkClick.ts`)—same standard as
`ui/useExport.ts`'s "Go to Website" **same one** ("clicking with no response makes people think the button is broken"),
and `AboutDialog`'s "can't open, whatever" **doesn't apply**: the link here is the one the user just clicked.
⚠️ This item has a tested background: in the local dev container `xdg-open` was once broken (silently exiting 127, see `docs/06` §5.59),
and at that time this click **showed nothing on screen**.
⚠️ That's a real `<a href>`, so **`preventDefault` cannot be omitted**—without interception, the WebView itself
navigates away. ⚠️ **Don't wire up the read-only side**: the split-view right-side preview is built with the same Milkdown and also renders real
`<a href>`; the criterion uses PM's own property (`contenteditable="false"` on read-only instances)—judging by pane
class name would miss "temporary read-only like the diff preview", and popping up an editable dialog in a place that can't be edited
is the worst kind of "looks usable".

### 4.27 Overwrite mode: the `Insert` key (`editor/overtype.ts`, 2026-10-16)

**Origin**: item 12 of a friend's list, "INSERT key unusable" (`docs/06` §5.65). That key previously
**had nothing bound**—pressing it produced no reaction at all.

#### ① Why the toggle lives in plugin state

Overwrite is **an input state of the editor**, not document content: it shouldn't go into markdown, shouldn't go into the undo stack, and shouldn't
persist across documents (switch documents or editor instances and it's "off"). So it lives on the `$prose` plugin's
`state`, with key `PluginKey<boolean>("nota-overtype")`—`.use()`'s position in `assemble.ts`
**must come before `history`**: if placed after, "type one character to overwrite one character" gets recorded as **two** history
entries (insert then delete), and one undo only reverts half.

#### ② Actual behavior (criteria in `docs/06` §5.65)

- Cursor at `abc|def`, press `Insert` (on), type `X` → on disk `abcXef`;
- Press `Insert` again (off), type `Y` → `abcYXef`;
- **Composition / multi-character input / cursor already at line end** always **insert** as usual—overwrite only handles "one ordinary character".

#### ③ ⚠️ It and `command-state.ts`'s signature are a pair (a pitfall hit in this batch)

`Insert` **doesn't change the document**, only flips a meta ⇒ it's invisible from the "document changed" path. And the status bar's `OVR`
indicator reads `CommandState.overtype`; that cell's state is **emitted by comparing signature strings**—the first version on 2026-10-16
added the field, added `空状态`, **missed `签名()`**; the symptom was "the Insert key really works, but the status bar never shows it".
So this file and `command-state.ts` are **two places changed in the same batch**, and the reason is also recorded in `docs/09` §2.2 on that line.

### 4.28 The preview below HTML code blocks (`editor/code-preview.ts`, 2026-10-16)

The user specifically asked: "One more small change: **if the code box language is html, show a preview directly below,
like the flowchart does**"—modeled on the diagram block setup (`diagram-view.ts`: source on top, rendered output
below).

#### ① A structural step: the NodeView root **gained an extra wrapper layer**

The code block's NodeView used to have `dom` be that `<pre>` (`contentDOM` is the inner `<code>`).
The preview needs to **occupy document flow** (not be an overlay), so now it is:

```text
div.nota-code-wrap          ← 新套的一层，自己不画任何东西
  ├─ pre                    ← 原来那个（语言选择器 / 按钮条 / 行号都绝对定位挂在它上面）
  └─ div.nota-code-preview  ← 预览（只有语言是 HTML 时露脸，否则 hidden、一个像素不占）
       └─ iframe[ sandbox="allow-scripts" ]
```

⚠️ Why the preview can't be **stuffed inside `pre`**: `pre` has `overflow: visible` (reserved for the fence marker)
and a bunch of absolutely positioned `top: 100%` widgets; changing its padding would shift the language box and button bar landing points too.
⚠️ After that `div` layer lands, **direct child element** selectors like `.ProseMirror > pre` no longer match—
the existing ones in production are all descendant selectors (`.ProseMirror pre`); checked, none affected.
⚠️ On the export side: `export.ts` used to leave a **bare `<div>`** after rebuilding `pre`
(class names stripped by `nota-` prefix rules), so an extra step was added to remove it.

#### ② Sandbox: `allow-scripts` but **not** `allow-same-origin`

The HTML in the preview mostly has scripts (pure static is rarer), so scripts must be allowed to run; and not giving
`allow-same-origin` means it gets an **opaque origin**—it can't touch Nota's DOM,
`localStorage`, nor call the hooks the host injects.

⚠️⚠️ **These two must be judged together**: `allow-scripts` + `allow-same-origin` given at the same time equals
**no sandbox**—under that combination, scripts in the iframe can remove the `sandbox` attribute themselves, and after one reload
they've "escaped". This is the most classic pitfall on this API; written here so nobody "helpfully completes it" next time.

#### ③ 300ms debounce: writing `srcdoc` once = swapping in a new document

Writing `srcdoc` isn't "updating content", it's **creating a new document**: scroll position, half-filled form text,
`<video>` playback progress are all gone. So typing accumulates for 300ms before writing (the one in `code-preview.ts`
`攒批毫秒`). ⚠️ **Write immediately on the first frame** (no debounce): when the block just mounts there's no "user still typing".
⚠️ When the language is changed to something else (`html` → `python`), **also cancel the pending write**, otherwise 300ms later it
secretly writes again—invisible in the UI, but that's "hidden things still working".

#### ④ Criteria

`tests/code-preview.test.ts` **14 cases**: the three recognizable ones (`html` / `htm` / `xhtml`),
case and surrounding whitespace, and **the ones that shouldn't be recognized** (`htmlbars`, `htmlish`, `xml`, `vue`,
`markdown`, empty string)—⚠️ the value of the middle group is that "all the wrong spellings are silent" (only lowercase recognized ⇒
the preview doesn't appear at all; written as `startsWith("html")` ⇒ `htmlbars` also pops up a blank box).
**The DOM-building half can't be tested** (needs a real `document`), so the three items—sandbox attributes, debounce, live update—
are all measured in the window half (`docs/06` §5.67).

### 4.29 Exit feel for lists, blockquotes, code blocks, and images (2026-11-01)

- **Enter on an empty list item**: `editor/block-keys.ts::exitEmptyListItem` calls
`liftListItem`; top-level items fall back to a normal paragraph, nested items lift one level. Non-empty items still go through normal splitting.
- **Shift+Enter**: `editor/block-keys.ts::hardLineBreakKeymap` uses priority 130
  to insert an inline `hardbreak` (`isInline: true`) inside the current
  paragraph. It renders as a line break with no paragraph gap and serializes
  as one plain newline, never as a trailing backslash. A single newline in
  Markdown stays inside its paragraph; only a blank line creates a new
  paragraph. `parseDOM` reads the `data-is-inline` marker back, so DOM and
  clipboard roundtrips preserve soft breaks. Tables and code blocks keep
  their contextual behavior.
- **Backspace on an empty blockquote line**: any empty body line anywhere in the blockquote is an exit point. When there's only one empty paragraph,
replace the whole blockquote with a normal paragraph; when there's already blockquote body text before it, just move this empty line outside the blockquote,
keeping the written body in the blockquote.
- **CodeMirror cursor/font**: after the code block is focused, explicitly show a 2px accent-color cursor; content, lines, and token descendants
inside CM uniformly inherit `--font-mono`, `--font-cjk-ui`, font size and line height, avoiding font jumps
before and after focus, and avoiding Windows falling back to SimSun when the theme monospace font lacks CJK glyphs. Source
content explicitly allows font-weight and glyph synthesis, so Markdown's `**strong**` body still displays as bold,
and `*emphasis*` body still displays as italic, even if the chosen monospace font only provides Regular.
The code-language input is a separate interface control: it uses `--font-ui` and caps its size with
`min(0.75rem, 1em)`, so it cannot inherit a large code font or overflow its 24px slot.
- **Cursor during scrolling**: scroll events in the body and CodeMirror switch the shared cursor layer to synchronous-follow
mode, with position landing directly at the current text coordinates, without cross-line easing; after scrolling stops, normal cursor
movement animation resumes. When the cursor crosses the top/bottom boundary of the editing area, it's clipped to the viewport and slides out with the text, not clamped to
the top or bottom edge. This way text and cursor move in the same frame, with no cursor chasing or pinning to the boundary.
During scrolling, CodeMirror temporarily shows its native cursor, with CodeMirror syncing line layout itself;
Stop scrolling before handing the shared cursor back.
- **Source mode height**: The source panel uses a vertical Flex layout, and the mount area uses `flex: 1 1 0` to fill the remaining height between the menu bar
and the status bar. The mount, CodeMirror root and scroller all participate in the same column-flex height chain; the scroller owns vertical
overflow and can reach the final line. The content keeps `min-height: 100%` so a short document has no undefined strip below it, while its bottom
padding is viewport-relative rather than a fixed pixel spacer. The outer layer keeps no extra scrollbar.
- **Image deletion and failure alerts**: A direct delete button appears when an image/video node is hovered or selected;
when local reading or browser loading fails, an inline alert is shown below the media. Both controls are edit-time elements
and are removed entirely on export.

### 4.30 In-place rendered review and inline diff (2026-11-22)

Review remains a decoration layer over the live editor. The document is never
replaced during preview, and review transactions are blocked. A host
`replace-all` intent is different: `replaceAllFromHost` clears an active
preview synchronously before dispatching the document replacement. This avoids
the preview filter swallowing an AI apply action when the review-close event
and the replacement event arrive in the same frame.
The shell uses that path for every full-document host write. Its editor handle
also calls the public `setReview(null, "diff")` method before replacement,
falls back to `setMarkdown` for read-only adapters, and cancels queued
synchronization again after dispatch. The second cancellation removes the sync
that the replacement transaction itself schedules, so stale pre-replacement
text cannot be written back after the new text lands.

- Top-level blocks are aligned first.
- A deleted/replaced structural or rich block uses red delete styling.
- A new structural or rich block is rendered as a read-only widget.
- When an old and new block have the same node type and contain only text,
  `inlineDifference` compares Unicode code points and emits inline delete
  decorations plus inline insert widgets. Inserted slices serialize the target
  text with its original marks, so bold, links and other inline formatting keep
  their rendered appearance inside the green change span.
- `Result` hides deleted content and removes insertion backgrounds. It therefore
  reads like the target document without mutating it.
- Large inline comparisons fall back to the existing whole-block path.
- Rich inserted blocks still use `DOMSerializer`; NodeView-only rendering such as
  KaTeX or Mermaid remains a documented fallback limit.

The pure inline diff has focused tests in `tests/review-inline.test.ts`.

---

## 5. Bidirectional channel

### 5.1 Frontend → Backend (`nota_doc_sync`, debounced 300ms)

```text
用户打字
  → ProseMirror 事务
  → listenerCtx.markdownUpdated((_ctx, markdown, prev) => { if (markdown !== prev) onChange?.(markdown) })
  → EditorPane 的 onChange：① 先报一次 onActivity（那就是"用户还在打字"这一件事）
                            ② 再清掉上一个定时器、重设 300ms
  → （300ms 没人再打字）api.doc.sync(doc.id, markdown)
  → DocumentStore::sync：内容没变 → 原样返回；变了 → 换文本 / dirty = true / revision += 1
  → 再 await onDocsChanged()（= App.refreshDocs() → api.doc.list()）
  → 标签上的小圆点、状态栏、大纲跟着更新
```

Source mode uses the same debounce, but does not copy the full text inside the keystroke transaction: each CodeMirror document transaction only calls
`onDocumentActivity` to record "content has changed", and does not execute `state.doc.toString()`; after the debounce expires,
`deferred-snapshot.ts` reads the current full text once, then updates `latestRef`, the front matter banner,
the split preview, and the backend mirror. A single `toString()` on a 5.32 MB document measures about 12.6 ms; the old path copied once per
keystroke, which was the main source of sustained frame drops and GC jitter. Save, export, and mode switching do not wait for
this timer, and still call `getMarkdown()` directly.

Three design points:

| Point | Stance |
|---|---|
| Debounce lives in the **caller** (`EditorPane`), not in `create.ts` | The original code comment: **"how fast is too fast" depends on what you do with this callback**—save draft / push to backend / update word count, three different rhythms. `create.ts` only guarantees "call me when it changes" (and also uses `markdown !== prev` to suppress no-op calls) |
| The debounce interval is `SYNC_DEBOUNCE_MS = 300`; large files use `LARGE_SYNC_DEBOUNCE_MS = 1000` (`EditorPane.tsx`) | See `docs/03` §9.1 |
| The dirty flag is **computed by the backend** | Only the backend knows whether it differs from the copy on disk; so after syncing, `refreshDocs()` must fetch `dirty` back |
| `onActivity` (added 2026-09-25) is **the second consumer of the same change signal** | WYSIWYG reports on the first line of `onChange`, source mode reports in `onDocumentActivity`; both only record "someone is typing right now", for the autosave idle timer (`ui/useAutosave.ts`). ⚠️ It **does not attach an extra listener, nor read the document**—so "autosave" costs the editing area nothing; conversely, **do not** replace it with polling `getMarkdown()` and comparing, that would copy the whole document every second (the `useAutosave` section of `docs/02`) |

**Forced sync point** (`docs/03` §1.1 countermeasure ②): `ui/useDocuments.ts::saveDoc()`, before `api.doc.save`,
first does `editorRef.current?.getMarkdown()` and then `api.doc.sync(id, text)`—because the mirror may still be missing
the last few keystrokes (when the user presses Ctrl+S, that 300ms timer usually has not fired yet).
⚠️ **Autosave must also go through this path** (it calls exactly `saveDoc`), otherwise the bytes written by "auto save" and "manual save"
will diverge across the debounce window—and the divergence will not raise any error.

**The finishing point of the load direction** (`docs/03` §4.2): `EditorPane` calls `api.doc.settle(id, text)` once **after** `handle.focus()`,
claiming the text given by the editor as "the current clean text".
⚠️ **The order is a hard constraint**: `focus()` itself dispatches a transaction, and that transaction may change the text,
so it must be read after it. This step is for BUG-12 (showing "modified" as soon as a file is opened).
⚠️ **Only WYSIWYG mode goes through this step** (`mode === "wysiwyg"`): the semantics of `settle` is
"accept the editor's normalization result", while CodeMirror does no normalization, original text in and original text out—
in source mode this step is meaningless, see §3.1.

⚠️ The debounce timer is cleared when the component unmounts: **if the last 300ms before closing the tab has no landing point, this text
will not enter the mirror**. Before going through `closeDoc` there is no extra forced sync (`saveDoc` has one). So in the path "type → immediately
Ctrl+W to confirm close", the last few keystrokes do not enter the backend.

### 5.2 Backend → Frontend (`nota:document-edit` replacement)

| Item | Value |
|---|---|
| Event name | `nota:document-edit` (`events.documentEdit`, `src/bridge/ipc.ts`) |
| payload | `{ id: DocId, op: "replace-all", text: string, origin: "plugin" | "mcp" }` (`DocumentEditPayload`) |
| Who sends | `lua/api/document.rs::emit_replace()` after `nota.document.set_text` / `append_text`; `mcp/host.rs` after MCP writes |
| Who receives | `ui/useAppEvents.ts` |
| After receiving | For the active id, cancel pending debounce and call `replaceAllFromHost(p.text)`, then refresh metadata; for a non-active id, refresh metadata so the next mount reads the replacement |

Three deliberate design choices:

1. **The editor remains the source of truth**: the replacement is not a `setMarkdown` reset. It is one undoable transaction, and the normal debounced synchronization returns the settled text to the mirror.
2. **`drop(store)` before emitting the event** (release the `documents` lock first, then `emit`). This is the model for the rule "do not hold
the `.await`/callback lock across calls" (`docs/03` §2.2).
3. **The active document is flushed before plugin commands and panel renders**, so plugin reads and writes target the current tab instead of a stale mirror.

⚠️ The push-back will not shake out a second event: `setMarkdown` → `replaceAll` → `markdownUpdated` → after the 300ms debounce
`sync` the same text once again, and `DocumentStore::sync` sees the text is identical and **directly returns the old
`revision`**, without emitting an event (`docs/03` §4.2).

When `id` and `activeId` differ, the replacement cannot be dispatched into the live editor, but the handler calls `refreshDocs()` so the next tab mount reads the updated backend mirror. This preserves background-document writes without overwriting them.

### 5.2b Backend → Frontend (2): `nota:document-edit` — "please make an edit for me" (2026-10-04, `docs/07` item 14)

⚠️ **This one is opposite in direction to the one in §5.2; it is the second downstream channel newly opened this round, do not mix the two up.**

| Item | `insert-at-cursor` intent | `replace-all` intent |
|---|---|---|
| What it says | "Insert this text at the live selection" | "Replace the whole document with this text" |
| Host mirror | Unchanged | Already synchronized |
| Frontend action | `insertAtCursorPlace(p.text)` | `replaceAllFromHost(p.text)` after canceling queued sync |
| Undo | One undo reverts the insertion | One undo reverts the whole replacement |
| When non-active | Void for the live editor | Refresh metadata for the next mount |

`lua/api/document.rs::emit_edit()` emits `insert-at-cursor`; `emit_replace()` emits `replace-all`; MCP uses the same `replace-all` payload with `origin = "mcp"`.

⚠️ **Any `op` the frontend does not recognize is discarded**, and `p.text` must not be used as an insertion. Today there is only one kind of `op`,
but on the day a second kind is added (replace selection, wrap selection), an old frontend inserting as usual would execute "replace the whole block" as
"insert a paragraph at the beginning"—**silently corrupting the body text**, only discovered after the user saves.

#### Why the host does not just change the mirror itself—this is measured, not imagined

The host only has a piece of plain text (`Document::text`). "Insert a paragraph at the cursor" has to land as a string concatenation on the markdown,
and **that cannot be done at block boundaries**: the Markdown character offset of the cursor position
**simply does not exist**—inserting text at the start of a list item makes markdown produce an extra `- `; inserting text between two paragraphs
produces an extra blank line.

⚠️ **This is not reasoning, it is measured**, and the measurement is pinned in the third group of `tests/caret-snapshot.test.ts`
(using the **real** `Schema` + **real** `ParserState`/`SerializerState` + **real** `EditorState`,
all from `@milkdown/kit`):

| Where the cursor is | Result of really inserting a paragraph in PM | Result of concatenating by offset |
|---|---|---|
| Inline (after `粗` of `甲**粗**乙`) | Consistent | **✔ Consistent** (this is exactly why it was originally thought the whole path could work) |
| Between two blocks | `…\n\nZZZ\n\n- 一…` | `…\n\nZZZ- 一…` (**one paragraph missing**) |
| Start of a list item | `- ZZZ\n- 一` | `- ZZZ一` (**one `- ` marker missing**) |
| Line break inside a blockquote | `> ZZZ\n>\n> 引用` | `> ZZZ引用` (**two paragraphs glued into one sentence**) |

⚠️ So item 14 ultimately **did not** open a hole for plugins to use things like "offsets" (compare: `get_selection()`
returns `{ text, empty }`—**the selected text**, not `{ from, to }`). If offsets were given,
plugins would certainly use them to concatenate strings, and then produce a draft **different from the editor's real result**.
There is only one way to change the body text: hand the intent to the editor, **do not concatenate it yourself**.

⚠️ **The measurement is the permanent half**: if the behavior of the real serializer changes (for example, switching to a different
`remark-stringify` configuration later), the third group will go red. **When it goes red, rethink this design, do not change the assertion**.

#### The reading half: `nota_doc_cursor` + `Document::选区`

* The frontend mounts `onSelection` in `EditorPane` (WYSIWYG goes through the `$prose` plugin
`选区快照插件`, source mode goes through the existing `updateListener`), **deduplicating by signature first**
(the signature is `empty|text`—when the cursor only moves and the selected text does not change, it does not report).
* Then pass through a **250ms debounce** (`CURSOR_DEBOUNCE_MS`). ⚠️ This is a **necessary second layer**:
deduplication only blocks the case where "the selected text has not changed"; when holding down an arrow key to sweep through a piece of text, the signature changes every frame.
The upper bound is therefore four IPC calls per second, not one per cursor movement.
* Lands in `nota_doc_cursor(id, text, empty)` → `DocumentStore::记选区`.
* ⚠️ **The selection is UI state, not document content**: it does not touch `revision`, does not touch `dirty`, and is not persisted to disk;
on `Document::选区` it is `serde(skip)`. ⚠️ Touching `revision` would make the plugin think the body text is constantly changing;
touching `dirty` would make the user see an "unsaved" asterisk just by clicking the cursor twice.
* ⚠️ `empty` **cannot be derived from `text === ""`**: when an image or a formula is selected, `text` is empty,
but the selection is **not** empty. This is the sole reason that field exists (`Default` of `选区快照` is therefore also
**hand-written** as `empty: true`, instead of using the derived `{ text: "", empty: false }` that lies).
* ⚠️ **No final push when closing the window/switching modes** (only `clearTimeout`): a late selection report is worse than
"250ms late"—it may land on **another document**.

### 5.3 Plugin UI: **notifications push, declarations pull** (since 2026-09-22)

**2026-11-07 new developer bridge events**: `nota:dev-bridge-theme` carries the read CSS,
which `useDocTheme` applies directly to the editing area; `nota:dev-bridge-command` carries
`{ requestId, command, args }`, and `useDevBridgeHost` calls the existing
`nota_*` command in the WebView, then hands the result back via `nota_dev_bridge_respond` to the waiting HTTP
request. The bridge thread waits at most 30 seconds. `nota_host_preview_render` is the only pseudo-command;
it calls the real `exportHtml` to generate a Markdown preview, and is not registered as a second Tauri command.
The actual chain has been verified: `theme.reload` triggers that theme event, `commands.invoke` returns the raw
command result, and the preview HTML contains the current renderer's KaTeX, code blocks, and Mermaid.

`input.play` adds a second internal WebView command, `nota_host_input_play`.
It accepts `text`, `key`, `shortcut`, `wait`, `focus`, `click` and `command`
actions, executes them against the active editor and reports action, character
and duration counts. Native text insertion goes through the focused input;
keyboard actions dispatch normal keyboard events and use an editing fallback
for Enter, Backspace, Delete and Tab. The bridge permits up to 10,000 actions,
1,000,000 text bytes and 15 minutes. It does not capture frames or write video;
demonstration recording remains an operating-system responsibility.

`input.record.start`, `input.record.stop` and `input.record.cancel` add the
inverse path. The recorder accepts trusted editor events only, captures text,
IME commits, special keys, shortcuts and pauses, and returns an `input.play`
compatible JSON script. DevKit playback events are synthetic and therefore
ignored, preventing recording loops.

⚠️ **The original version of this section lumped three things into one category, which was wrong.** The original said `nota.ui`'s
`notify` / `register_panel` / `register_menu` **all** go through "emit an event to the frontend",
and noted "the two events have no listeners" (= BUG-13). Only when fixing it did it become clear they are fundamentally different:

| | What it is | How it goes | Which channel |
|---|---|---|---|
| `nota.ui.notify` | A thing **happening right now** | **Push** | Event `nota:notify` → `App.tsx` → toast ✅ |
| `nota.ui.register_panel` | A state **declared at startup and true thereafter** | **Pull** | registry `nota_panels` → `nota_plugin_panels` ✅ (content goes separately via `nota_plugin_panel_content`, see below) |
| `nota.ui.register_menu` | Same as above | **Pull** | registry `nota_menus` → `nota_plugin_menus` ✅ **since 2026-09-24 it is stuffed into the menu bar**: the frontend merges a "Plugins" column inserted before "About" (`ui/pluginMenus.ts`), the item id is the synthesized `__plugin:<插件>:<命令>`, going through the existing `menuHandlers` / `resolvePick` old path (`docs/07` item 42) |
| The plugin's own `nota.event.emit(x, …)` | Mostly **data** (like Git's change list) | **Push** | `plugin:<id>:x` ⚠️ the frontend still does not subscribe to plugin channels, see `docs/07` item 17 |

⚠️ **Why panel content is the third path** (added 2026-09-24): the panel **manifest** is state (pulling once is enough),
but the panel **content** (the return value of `render`) changes—git's change list has to ask git fresh every time.
So the content neither enters the `panels()` snapshot, nor is pushed via events:
`api.plugin.panelContent(plugin, id)` is a **deduplicated pull** (`nota_plugin_panel_content`),
and the `nota:plugin-panel` event **is only an invalidation signal, carrying not a single byte of content**
(the channel name on the Rust side is `plugin/mod.rs::EVENT_PANEL_DIRTY`, **the two must match literally**).
Criterion: **drop that event, and opening the panel still shows the correct content.**

⚠️ **2026-09-26 added one more tier, but this criterion does not change by a single word**: a panel can declare `live = true`
(the host `heartbeat.rs` re-emits **the same** `nota:plugin-panel` every second), so "real-time" things also have a place.
⚠️ It **does not** break the criterion above—the heartbeat still sends an **invalidation signal**, carrying not a single byte of content,
and when the panel is open it still has to pull once itself; **drop all the heartbeat events, and what the panel displays is still correct**
(it just no longer moves by itself). ⚠️ The cost is that the `render` of that page is re-run every second, see `docs/12` §4.6.

**The criterion in one sentence: a declaration is state → pull; an occurrence is an event → push.**

⚠️⚠️ **2026-10-04 added a fourth channel, and it is the only exception to the criterion above: `nota:plugin-stream`
(`plugin/mod.rs::EVENT_PANEL_STREAM`, `docs/07` item 58).**

| | Fact |
|---|---|
| Who sends | The plugin calls `nota.ui.stream(text)` (`lua/api/ui.rs::实时表`). **The payload is `{plugin, text}`—it carries the content itself** |
| What it does | "Display while generating": the model spits out one character at a time, and in the **plugin repository** `plugins/ai/request.lua` pushes **the full text up to this moment** every 80 milliseconds; **empty string = done** (remove that temporary text) |
| Where it is received | The `实时表` (`Record<插件 id, string>`) in `ui/PluginDock.tsx`, drawn at **the end of that panel's column content** |
| Limit | The host **keeps only the last 8000 characters** (`实时上限`). It is **temporary display data**, not a second "panel content" opening |

⚠️⚠️ **Why it must make an exception (what to remember here is the "why", not the "exception")**:
while this command is running, the host **holds the `plugins` lock the whole time** (`commands/plugin.rs::nota_plugin_call`
locks from entering the function to leaving it), and `nota_plugin_panel_content` wants **the same lock**—
so in between, the frontend shouting "re-pull" **simply cannot get back**, and the `refresh` path is a **dead end** on this path:

```
nota_plugin_call          → 拿锁 ────────── 发请求、读回包 ────────── 放锁
nota_plugin_panel_content →                  等锁 ⏳（一直等到上面放锁）
```

📌 **The criterion is still the sentence above, just read it to the end**: what `stream` sends is not "state", it is
**a temporary display slot used once and thrown away**—it **does not participate in correctness** (drop it, and what is missing on the panel is "the few characters being typed",
and the `refresh` at completion will fetch the real content back). **So "declarations pull, occurrences push" is not overturned,
it has been given a boundary**: among content, **only this kind of "glance and throw away" may be pushed.
The full derivation is at the top of `lua/api/ui.rs::实时表` and in [docs/13](13-lua-api.md) §8.6.

⚠️⚠️ **Why the original two were necessarily wrong** (not "forgot to write the subscription"): `register_panel` / `register_menu`
It runs **when the plugin loads** (the `setup()` phase), while the frontend's `listen()` is only registered **after mounting**—
so it necessarily misses on timing; and for a channel with no listener, Tauri's `emit` **silently succeeds**,
leaving not even a trace in the logs—the UI looks fine but is forever empty.
**The other thing cancelled as a pair**: the originally planned "bookkeeping + replay" in `nota_frontend_ready` **has been scrapped**—
replay would give the panel list two sources of truth, and a single miss would silently fork it (see `docs/07` item 16 and BUG-13).
That command is kept, but its purpose is narrowed to "the WebView can receive events from this moment on."

⚠️ **Item 17 (nobody consumes the Git plugin's data) was settled on 2026-09-24, but the settlement was not "go subscribe."**
The premise recorded at the time was "to show the change list you need a frontend channel subscribed to the plugin channel"—**that premise was wrong**:
the change list is also **state**, so it should be pulled (call `nota.git.status()` directly in `render`),
**not a single line of subscription code is needed**. ⚠️ But `plugin:<id>:<name>`, this **data** channel,
**is itself fine**; it is still the right answer for **occurrence-type** data—what was missing was only the frontend subscription—
**you must not "pull" this channel away just because item 17 was settled.**

#### Why "which panel is currently spread out" also follows this shape (added 2026-09-25)

`nota.ui.review(id)` spreads one of the plugin's panels into the **editor area** (see `docs/04` §2.3b).
It is **the same kind** as the panel content above: state belongs to the host, events serve only as invalidation signals.

| | Fact |
|---|---|
| Who remembers it | **The host** (`plugin::ReviewState`, a single `HashMap<插件 id, 面板 id>`, **only one slot at a time**—`set` clears the whole table first). ⚠️ It is **deliberately not in `AppState`**: `nota.ui.review` runs **while holding the `plugins` lock**, so stuffing it into `AppState` would self-lock |
| Event | `nota:plugin-review` (`plugin/mod.rs::EVENT_REVIEW`), **payload is empty**—on receipt, `api.plugin.review()` re-pulls. ⚠️ Write the state **before emitting the event**, otherwise the frontend may pull a stale value that has not been written yet |
| Collapse | `nota.ui.review(nil)` or the user presses "Back to body" → `nota_plugin_review_close`. ⚠️ **That command does not go through the plugin**: when the plugin is stuck in a slow call (the host is still holding the `plugins` lock), the user must still be able to back out |
| Why not let the frontend `useState` itself | It would be gone on a UI refresh, and "the AI proposed changes and I am looking at them" should not be wiped out by a hot reload—the same lesson as BUG-13 |

#### "Please show this panel in the sidebar": `nota:plugin-panel-focus`

`nota.ui.show(id)` first confirms in the Lua registry that the panel exists, then emits
`nota:plugin-panel-focus` with payload `{ plugin, id }`. The right sidebar's **toggle and current page belong to the frontend**:
upon receipt, `usePlugins.ts` opens the plugin bar and hands the one-shot locate request to `PluginDock.tsx`;
`PluginDock` deduplicates by request sequence number and switches to the corresponding page once the panel list arrives. Content still goes through the normal
`panel_content`; there is not a single byte in the event.

This event solves **"open the plugin from the menu"**: the knowledge graph's "Open Knowledge Graph" used to directly call
`nota.ui.review`, which would take over the entire editor area; now it requests the sidebar by default. When the user wants to enlarge it, they click the panel title bar's
four-corner expand button, which goes through the host's `nota_plugin_review_open`; the fullscreen title bar's "Sidebar" switches it back.
None of these three steps requires the plugin to register an extra command.

#### Plugin opens a document in the workspace: `nota:open-document`

When a node is clicked in the knowledge graph, the plugin calls `nota.fs.open(path)` (`lua/api/fs.rs`). The host first uses
the same fence as `nota.fs` to confirm the target is a **file** within the current fence, then emits
`nota:open-document` with payload `{ path = "<绝对路径>" }`.

Upon receipt, the frontend's `useAppEvents.ts` goes through the normal `documentApi.openPath` and does not open a second loading path.
This point is load-bearing: save prompts, unsaved changes, tabs, session records, recent documents, and file watching are all handled by
that existing path; if the plugin read the file directly and stuffed it into the editor, this entire set would be bypassed.

`nota.fs.open` only requests `fs.read` and adds no new capability; it also cannot open paths outside the fence.

⚠️ **The red and green lines are shared**: `.diff-del` (red background + strikethrough) / `.diff-add` (green background + underline) have only
one copy in `src/styles/diff.css`, and the `kind = "diff"` block in the right column and the preview in the editor area use it **at the same time**.
If the same change looks different in the two places, users will think they are two different things. ⚠️ **The two decorations are not one kind**:
relying on background color alone, users with red-green color vision deficiency cannot tell which side is which. ⚠️ The background color is a **solid color variable** in `theme.css`,
not one mixed on the fly from `color-mix` (the mixed version is so light in the dark shell that it is invisible).

#### Install/uninstall / disable / trust, these four: **none of them is a "push/pull" problem** (added 2026-09-25)

They are **actions** that happen only when the user clicks, so they are all ordinary `invoke` commands, with not a single new event:

| Command | Frontend | What it does |
|---|---|---|
| `nota_plugin_install` | `api.plugin.install(path)` | Install a package. ⚠️ `path` is asked for by the **frontend** using the in-app file picker; the host does not pop up a dialog itself |
| `nota_plugin_uninstall` | `api.plugin.uninstall(id)` | Uninstall. ⚠️ **Irreversible**; the caller asks once first |
| `nota_plugin_set_enabled` | `api.plugin.setEnabled(id, on)` | On/off. ⚠️ Disable = **real uninstall** (`on_unload` will run), so after the operation you **must re-pull** `list` / `panels` / `menus` |
| `nota_plugin_trust` / `nota_plugin_trust_list` | `api.plugin.trust(id)` / `trustList()` | TOFU trust table |

⚠️ **Why not emit an event and let the UI update itself**: these three change "which plugins exist and which are in effect,"
and by this section's criterion (**declarations are state → pull**)—they belong to the **state** category,
so the caller **re-pulls**, rather than emitting a "plugins changed" event and letting everyone guess.
⚠️ Among the three, `install` / `uninstall` / `set_enabled` are all **async commands** (going through
`spawn_blocking`): after installation, `on_load` runs on the spot, and that may start a child process and may take several seconds.

#### ⚠️ `bridge/types.ts` also has a half that is **not a channel**: the settings shapes (added 2026-09-27)

This document is about "how the body goes in and out of the editor," while `src/bridge/types.ts` also houses **the entire `Settings`
shapes** (including several appearance axes) and enums such as `CtrlWheelTarget`. ⚠️ **They do not go through a channel**:
the frontend only **asserts** that JSON from `nota_settings_get` **as a type**; change one side without the other and
the compile time says nothing and nobody reports an error at runtime either—`null` will slide all the way onto some `.toFixed()` before it blows up.
So the wording for those cells **follows `docs/03` §5.1 / §5.6b**; the `types.ts` side only guarantees **names and values match**:

| `types.ts` | Rust side | Text written to disk | Who decides |
|---|---|---|---|
| `CtrlWheelTarget = "font_size" \| "zoom"` | `settings/appearance.rs::CtrlWheelTarget` (`FontSize` default / `Zoom`, `#[serde(rename_all = "snake_case")]`) | `ctrl_wheel_target = "font_size"` | `docs/03` §5.6b |

⚠️ So **adding an appearance axis requires changing three places**: the Rust enum/field, the corresponding type in `types.ts`, and
the control on the settings page (`ui/settings/panes/AppearancePane.tsx`). Of the three, **only the Rust one**
has compile-time protection; the other two rely on this table.

#### Language-pack developer IPC is not an editor channel

The five developer language-pack commands are grouped in
`bridge/ipc-language-dev.ts` and exposed as `api.languageDev`. Their shapes are
re-exported from `bridge/types-language-dev.ts`. They only read and write the
translator's `dev` catalog and return ordinary `invoke` results; they do not
push editor events and never edit document text.

The same bridge file exposes `api.languagePacks` for ordinary installed packs:
`list`, `importPath`, `entries`, and `openDir`. `entries` lets the developer
editor resolve the display text of an external base pack recorded by `dev`.
These commands are not gated by Developer Mode. `appLang()` now returns the
selected external `entries`, catalog `problems`, and a user-facing `display`
value; startup and Settings call `applyLanguage(effective, entries)` so the
translation table is installed before language-dependent rendering. The
Settings actual-use line renders `display`, which is `dev-<base>` while the
developer overlay is active.

---

## 6. Whole-document replacement semantics

**`set_text` / `append_text` are both whole-document replacements**. Region-level editing has only one path
(`docs/07` item 14, added 2026-10-04)—and that path is **not** "the backend changes one spot," it is
**"ask the editor to change one spot for you"** (§5.2b).

| API | What it actually does |
|---|---|
| `nota.document.set_text(text, expected_revision?)` | `store.sync(id, text)` replaces the mirror and emits an undoable `replace-all` intent |
| `nota.document.append_text(tail, expected_revision?)` | Reads the current mirror, appends `tail`, synchronizes it, and emits an undoable `replace-all` intent |
| `nota.document.insert_at_cursor(text)` | **Does not change a single byte of the mirror**—emits a `nota:document-edit` to let the editor commit a real transaction |
| `nota.document.get_selection()` | Reads `Document::选区` (reported by the editor), returns `{ text, empty }` or `nil` |

⚠️ The shape question item 14 originally had to settle (UTF-16 offsets? PM's `pos`? anchor + head?)—**the answer is
"none of them"**: all three are **offsets**, and offsets do not line up at block boundaries (measurements in §5.2b).
So what is finally handed over is **not coordinates but the text itself**; to change the body, go through "intent"—leaving the complexity on
the only side that knows the structure (the editor).

⚠️ `insert_at_cursor` therefore has two properties **different** from the other two write APIs:
returning `true` only means "the intent was sent out" (the editor may not be mounted, the user may have already switched documents—that is not an error),
**and it does not touch `revision`** (the mirror is unchanged; the body is later pushed up by the editor via `nota_doc_sync`).

Whole-document replacement now uses `replaceAllFromHost(md)`: the replacement is one editor transaction, undo restores the previous document, and the selection is mapped into the new document. The shell clears an active preview through the editor handle before dispatching the replacement, then cancels the synchronization scheduled by that transaction. Disk reload, `documentChanged`, and plugin/MCP `replace-all` all use this path; plugin selection edits continue to use `insert_at_cursor`.

`PluginInfo` crossing the bridge includes `allow_insecure_http`, sourced from
the manifest's separate `allowInsecureHttp` declaration. The shell uses it only
to present a distinct permission warning; it does not change HTTP enforcement,
which remains in the Rust `nota.http` host boundary.

---

## 7. The `parseMarkdown()` criterion

```ts
export function parseMarkdown(editor: Editor, markdown: string): unknown
```

It uses `parserCtx` to parse markdown into a ProseMirror document; it is exported separately because of the criterion in `docs/03`:
the criterion in `docs/03`:

> **Any text entering the editor must first go through a parse.**

**Why**: `replaceAll` **a syntactically broken markdown does not report an error**. remark will do its best to parse
according to its understanding, and the result is not "an error" but **"a piece of content that looks right but is not entirely right"**—that kind of error is the hardest to find.

⚠️ **`parseMarkdown()` currently has no call sites** (the whole repo only has its definition). That is, this criterion
is now **written but not enforced**: all text entering the editor goes through bare `replaceAll`. Its intended use is
validation, or a future "pre-paste check"; before it is wired up, when you encounter the phenomenon "the content looks right but is not entirely right,"
this is the first place to check.

---

## 8. `ui/outline.ts`: outline and word count

Two things are put in one file because they are the same kind of work: **scanning markdown text for
derived data used by the sidebar/status bar**. Both are **pure functions**, with no side effects and no React dependency.

### 8.1 `extractOutline(markdown)` — outline

```ts
export interface OutlineItem {
  level: number;
  text: string;
  /** 在正文里的行号（0 起），将来做"点了跳过去"要用。 */
  line: number;
}
```

Scan rules (`split("\n")` line by line, in order):

1. **front matter**: starts only when `i === 0` and that line is `trimEnd() === "---"`, and ends when **any** of the following three
is satisfied: ① the closing `---` / `...`; ② a **blank line**; ③ a **heading line**.
⚠️ The lines hit by ② and ③ must **continue downward as ordinary lines** (they cannot be `continue` away, otherwise the
heading in ③ would be eaten exactly, circling back to the original symptom). ⚠️ These three were added on 2026-09-25 when fixing BUG-32;
originally there was only ①—**from one `---` until the next `---`**, so for a file like "one `---` at the top of the file,
and another `---` in the body," the entire middle section (including headings) was swallowed as front matter,
**leaving the outline entirely empty**. Real YAML front matter is a run of consecutive `key: value`, **with no blank lines inside**,
so "end at a blank line" is the real owner of that criterion; ③ covers incomplete files where "`---` is never closed again"
(the whole body should not be eaten). ⚠️ **The backend's copy is a different shape** (`document/mod.rs::front_matter_title`
only looks for `title:` within this section, and if not found gives `None` while still recognizing body headings), so at that time **only the frontend outline was empty**
—"the backend can compute headings for the same file while the frontend outline is empty" is the on-site signature of this;
2. **fenced code blocks**: `trimStart()` with ``` 或 ~~~ 开头时翻转 `inFence`; everything inside the block is skipped;
3. **ATX headings**: run `atxPrefixRe(strict)` / `atxTextRe(strict)` on the line after `trimStart()`
(**the criterion is in `editor/atx.ts`**, see §2.1c—in lenient mode `#标题` also counts, in strict mode `# 标题` is required),
on a hit `trim()` and strip the trailing `#+\s*$`; skip empty text;
4. record `{ level: 井号个数, text, line: 原文行号 }`.

⚠️ It is a **heuristic regex, not a real parse**. Known inaccuracies:

| Inaccuracy | Manifestation |
|---|---|
| `#` inside **HTML blocks** | `# 注释` inside `<pre>` / `<div>` will be treated as headings |
| `#` inside **indented code blocks** (the four-space kind) | Also treated as headings (only ``` and ~~~ are recognized) |
| **Mixed fences** | ``` 与 ~~~ 只是共同翻转同一个 `inFence` 布尔量，`~~~` 里出现 ``` will close it |
| **setext headings** | `===` / `---` underline-style headings are not recognized at all |
| **Inline formatting** | `text` of `# **粗体**` is `**粗体**` (as-is, markers not stripped) |
| **front matter position** | Recognized only when the **first line** is `---`; one extra blank line before it and it is not recognized (consistent with the `lines.next()` criterion of backend `derive_title()`) |
| **front matter range** | Since 2026-09-25 it ends on three conditions: "blank line / heading line / `---`" (BUG-32, see item 1 above). ⚠️ Consequently, real YAML written **with blank lines** (rare but legal) will be treated as "front matter ended"—**the trade-off is deliberate**: better to swallow a little less than to silently swallow the body |
| `line` field | It is the original line number, **including skipped lines** (uses the loop index, not the new array index) |

**Why not pull in a full AST**: a real parse would go through remark, and **introducing a full AST for a sidebar list is not worth it**;
one scan is O(number of lines), and a document of a few thousand lines takes only microseconds. Switch to remark if real problems arise.

### 8.2 `countText(markdown, readingSpeed)` — word count

```ts
export interface Counts {
  characters: number;
  words: number;
  lines: number;
  /** 预计阅读分钟数，至少 1。 */
  readingMinutes: number;
}
```

Criterion (status bar):

| Item | Criterion | Why |
|---|---|---|
| `characters` | `[...markdown].length`, by **code point** | Using `.length` is UTF-16 code units—one emoji counts as 2, while a Chinese character is correctly 1. In mixed text, the difference between the two algorithms makes the numbers not add up |
| `words` | First split into chunks by **whitespace**; within a chunk, **each CJK character counts as one word**, non-CJK is accumulated into a word with `/[\p{L}\p{N}'’-]/u`, and a word ends on punctuation | Splitting purely by whitespace would count an entire Chinese paragraph as 1 word (obviously wrong); this is the most intuitive criterion for mixed Chinese-English text |
| `lines` | `markdown === "" ? 0 : markdown.split("\n").length` | An empty document is 0 lines, not 1 line |
| `readingMinutes` | `max(1, round(words / 阅读速度))`, **the divisor is given by the second parameter** (`settings.appearance.reading_speed`, default 382) | ⚠️ This divisor **used to be hard-coded as 250** ("200 is for English, 300 fits Chinese better, take the compromise"), while that setting's own description says "only used to convert the total word count into the status bar's 'about how many minutes to read'"—at the time it **had no readers** (`docs/10` §11.2). After wiring it up on 2026-09-25, both sides use the same number; anything below 1 is treated as 382 (hand-editing the settings file to 0 would yield "about Infinity minutes") |

The active `EditorPane` debounces a frontend count snapshot and publishes it to
the StatusBar together with the document id. StatusBar accepts the snapshot only
for the active document and otherwise falls back to the mirrored document. This
keeps counts responsive without retaining a second full document copy or
counting on every keystroke.

The coverage ranges of `isCjk(cp)` (including the Japanese kana block where full-width punctuation lives): `0x3040–0x30FF` (kana),
`0x3400–0x4DBF` (Extension A), `0x4E00–0x9FFF` (basic Han), `0xF900–0xFAFF` (compatibility Han),
`0xAC00–0xD7AF` (Hangul), `0x20000–0x2EBEF` (Extensions B–F).

⚠️ Known inaccuracy: the word character set **includes the hyphen**, so a pure symbol string like `---` is counted as **1 word**;
while `*`, `#`, `[` are not in the set and are treated as punctuation (they only serve to "close the preceding word").
Markdown markers themselves also affect the word count—`标题` in `# 标题` counts as 1 word, `项目` in `- 项目` counts as 1 word.

### 8.3 ⚠️ The actual wiring criterion is inconsistent with the file header comment

The file header of `outline.ts` says: **"Do not use the backend mirror, because it debounces 300ms and the outline would stutter;
the frontend already has the latest text in hand."** But the actual wiring is:

```tsx
// App.tsx
<Sidebar docText={activeDoc?.text ?? ""} … />   // activeDoc 来自 docs（= api.doc.list()）
<StatusBar {...状态栏接线} />                    // 那一堆 props 由 ui/useStatusBar.ts 接
```

⚠️ **From the evening of 2026-09-30, `StatusBar`'s props are spread in from `ui/useStatusBar.ts`**
(not written inline on this line; `App.tsx` hit 1003 lines that day, breaking the 1000 hard line),
but the `doc` it receives is still the `activeDoc` above—**the judgment "it eats the backend mirror" has not changed by a single word**.

`docs` refreshes only on `refreshDocs()`, and `refreshDocs()` is called **only after the debounced sync**
(`EditorPane`'s `onDocsChanged`). So:

- **The outline and word count are actually fed from the backend mirror**, so typing lags by one debounce cycle (about 300ms)—
this **is the same** phenomenon the comment wanted to avoid;
- To achieve the "real-time" described in the comment, you would need to lift the latest text into `EditorPane`'s `onChange`
layer (`useState` or a callback) and then pass it to `Sidebar`/`StatusBar`; **that path does not exist right now**.

(`outline.ts` itself is a pure function; this scoping issue is not inside it. There is a trade-off here: lifting state would make every
keystroke trigger an App-layer render—which is exactly why `EditorPane` deliberately keeps React out of the editing area,
so either lift it only when the "outline page is visible", or use a ref + subscription.)

---


## Markdown source-style preservation

Editor creation resolves a `MarkdownSyntaxStyle` from the incoming document.
The dominant explicit form wins for Setext/ATX headings, `-`/`*`/`+` bullets,
and `.`/`)` ordered delimiters. If a document has not established a form, the
Markdown settings provide the fallback. Inline review and source-mode switches
therefore round-trip valid non-default syntax without silently normalizing it to
the most common form.

The link source node is considered active only while the selection lies strictly
inside its character range. Its two outer boundaries are document positions, so
collapsing the source must not immediately reveal it again. This prevents the
collapse/reveal transaction loop that can otherwise stall IME input at the right
edge of a visible link source.

Replacing a document sets the initial caret at the document start with the
link-source reconciliation meta marker. That synthetic selection must not reveal
a source node when the first inline run happens to be a link; otherwise a freshly
opened document briefly shows a mixed rendered-link/source-editor surface until
the first pointer interaction settles it.

When the Vim extension is enabled, embedded CodeMirror editors for fenced code,
Mermaid source and block LaTeX use the same extension activation state. Each
instance owns its Vim mode, selection and undo history; disabling the extension
reconfigures those instances in place.

## 9. Pitfalls related to this document that are easy to hit (summary)

| # | Pitfall | Where it lands |
|---|---|---|
| 1 | Switching documents relies on `key={doc.id}` remounting—**changing it to "swap content by id" will misalign the undo stack/selection** | `App.tsx`, §3 |
| 2 | **Do not debounce** inside `create.ts`—debouncing belongs to the caller | §5.1 |
| 3 | Events for plugin document changes **must** be emitted; missing them means "what you see in the editor and what is saved are not the same thing" | `docs/03` §1.2 |
| 4 | `KaTeX`'s CSS is not imported → formula layout falls apart | §2.2 |
| 5 | `parseMarkdown()` has no call site → `replaceAll` bad syntax is silent | §7 |
| 6 | The frontend's `EditorPane` `setMarkdown` only covers the **active** document, and does not queue | §5.2 |
| 7 | The outline/word count are fed from the mirror, not real-time text (contrary to what the `outline.ts` comment says) | §8.3 |
| 8 | The split-screen preview is **read-only and never writes back**—wiring `onChange` into it is an echo | §3.1 |
| 9 | A read-only instance must **do both things** (`editable: () => false` + early-return in the listener); missing one means "looks read-only, actually modifying the document" | §4 |
| 10 | Source mode **does not `settle`** (CodeMirror does not normalize); adding it would be meaningless | §3.1, §5.1 |
| 11 | Switching modes **swaps instances**, so the undo stack is cleared across modes—that is intentional | §3.1 |
| 12 | Adding a prefix skips blank lines, clearing the prefix does not; `setMarkdown` returns directly when the text is the same (otherwise it flushes the undo stack) | §2.5 |
| 13 | Export **must go through the editor's own rendering path**, and it extracts the **rendered DOM**; before extracting, clear the interactive widgets starting with `nota-` | §4.5 |
| 14 | Printing is **not** `window.print()` (it cannot be clicked in the container, nor is it synchronized)—it is "export + hand off to the system default program" | §4.5, `commands/export.rs` |
| 15 | The image P0: `title: null` causes image nodes to be **skipped entirely** (images lost on save); the plugin must be mounted **before** `.create()`, and **must also be mounted on read-only instances** | §4.8 |
| 16 | The **insertion point for images is computed by the host**; the frontend only supplies "where the image comes from"; insertion goes through `run("image", …)` rather than touching the handle directly—otherwise the "cannot insert images in source mode" hint is lost | §4.8b |
| 17 | Paste must use the **capture phase + `preventDefault`** (the editor discards image binaries; without interception it is a race between two paths); drag-in uses Tauri's `onDragDropEvent` (HTML5's `drop` under `dragDropEnabled: true` **carries no files**) | §4.8b |
| 19 | Your own paste handler **must be `.use()` before `clipboard`**—PM asks `handlePaste` in plugin order, the first to return `true` wins, and the upstream one **always** returns `true` | §4.19 |
| 20 | Language hints have **two tables**: the extension family looks up `lang-guess.ts`, the language long-name family (`lang-python`) looks up `paste-clean.ts`—looking up only the former misses everything, **and reports no error** | §4.19, `docs/09` |
| 21 | **`Ctrl+B` / `Ctrl+I` are never received at the DOM layer**—WebKitGTK consumes them as its own editing command **before** dispatching the key to the DOM (**menu accelerators do not work either**: they are checked at the **end of bubbling**, and since events propagate starting from the focused widget, the WebView eats it first and it never bubbles up). The only way out is a **capture-phase** `GtkEventControllerKey` (`src-tauri/src/format_keys.rs`, **installed only on Linux**), which emits a `nota:format-key` back and goes through **exactly the same** criteria as `keydown`. ⚠️ The old note "the GTK layer cannot intercept it either" was **only half right**; ⚠️ "pressing it really bolds the text" was **not verified with a window open**; the account is in `docs/07` §4 | §4.19 (the same "capture phase" pitfall), `docs/06` §5.34, **BUG-49**, `docs/01` channel B |
| 18 | The **text processors in the serialization chain are six layers nested** (order from outer to inner: leading pipe / **`$` in the body** / isolated tilde / leading equals sign / space after atoms / leading hash)—adding a layer to remove `editor/text-handlers.ts` must be mounted (**not in `create.ts`**), and **can only be mounted as `handlers.text`**: mounting `$remark` is a **silent no-op** (`stringify()` does not run the converter) | §4.17, §4.11 |
| 22 | **The toggle for overwrite mode (`Insert`) does not live in the document**—it lives in plugin state (`editor/overtype.ts`, `PluginKey<boolean>`). So "the UI must be able to show that it is on" can only rely on `command-state.ts::签名` carrying it out; miss that one signature slot, and the feature really takes effect while nothing on the UI changes | §4.27 |

## Editor-owned update events

`nota:close-requested` and `nota:update-install-requested` are consumed by
`ui/useQuitGuard.ts`. The update event confirms dirty documents before the
editor calls `nota_update_install`; a standalone Settings process delegates the
same request through `editor_window_host` instead of installing locally. The
renderer must not bypass this event with a direct installer call.

## KaTeX runtime assets

`katex/dist/katex.min.css` is imported as a normal same-origin stylesheet and
also injected inline as a runtime fallback. Both paths are intentional: the
normal import emits the WOFF2 font assets and works under WebView2 CSP, while
the inline copy protects delayed preview surfaces. Editor CSS may normalize the
outer `.katex` font, but it must not override `line-height` or display rules on
KaTeX descendants. Those rules implement the vertical lists used by constructs
such as `\LaTeX` and fractions.

## Clipboard and caret platform behavior

Node selections serialize the selected ProseMirror node through the Markdown
serializer before writing the clipboard. Ctrl+C therefore has a deterministic
payload for formulas, diagrams, HTML blocks, rules and other opaque boxes whose
DOM selection has no plain text.

`editor.caret_blink_style` publishes `step`, `fade` or `steady` independently
from smooth caret movement. All platforms use the shared overlay, so the
steady value only suppresses its blink timer. No platform branch restores a
native editor caret. Focus opacity transitions are declared on both dim and
bright states, so entering and leaving focus mode fades in either direction.

## 0.22.0-unstable editor synchronization

MathJax 4 replaces KaTeX across inline math, display math, formula fences,
review widgets and export. SVG is the default. When the effective `--font-math`
differs from the root default, the runtime renders CHTML, injects the generated
CHTML stylesheet into the target root, and re-measures glyph boxes against the
theme font after the configured fonts are available. `nota-doc-theme-changed`
triggers a fresh render for connected targets, including formula-fence
previews.
MathJax's built-in CHTML glyph clip is calibrated to its bundled font metrics,
so custom-font renders disable that `clip-path`; otherwise glyphs whose vertical
metrics differ from MathJax's defaults, including `\LaTeX`, are cut off below
the top half.

Tauri injects a nonce into the initial page style and adds the matching source
to `style-src`. WebView2 therefore ignores `unsafe-inline` for dynamically
parsed styles. Generated CHTML `<style>` elements inherit the page nonce, and
the inline `style` declarations emitted by MathJax for negative kerning and
block positioning are re-applied through CSSOM after `innerHTML`. This keeps
CHTML rendering working for themes such as IBM Documentation, while default and
Adwaita themes continue to use SVG.

The Knuth-Plass plugin adds node decorations only. It does not mutate the
ProseMirror document or history; disabling the setting falls back to browser
wrapping. Measurement pauses during composition and pointer capture, then
schedules one refresh. Glue breakpoints carry TeX-style penalties: values at or
above 10000 forbid a break, finite positive values add `penalty^2` to line
demerits and negative values subtract `penalty^2`. Line demerits use
`(10 + badness)^2`, adjacent fitness-class changes add 10000, and the short
final-line preference remains a separate demerit. No discretionary hyphenation
is generated.

Formula fence languages are preserved exactly: `math`, `latex` and `tex` all
route through the same LaTeX renderer and completion table, but the fence
language selector prefers an exact alias match. Mermaid-style fence creation
now waits for Enter before replacing the paragraph. Pending headings promote to
real heading nodes when the caret leaves their paragraph.
