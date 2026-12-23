# 03 — Data Structures, Constants, and the Two Source-of-Truth Rules

> Last synced: 2026-12-15

> **2026-12-23 Force Focus removal:** the Force Focus account, alarm window,
> settings page, IPC commands, events, status-bar meter and summary dialog were
> temporarily removed. Historical references below are retained as design
> history unless explicitly marked current.

This file is the **sole authority** for the following: the lock order of `AppState`, the document model (`Document` /
`DocId` / `DocumentStore`), `Settings` and the four appearance axes, the plugin manifest
(`Capability` / `PluginMeta` / `Manifest`) and `NOTA_PLUGIN_API_VERSION`,
as well as the constants scattered across both ends.

Many comments in the code point directly to a section of this file (`state.rs` → §Lock Order,
`document/mod.rs` → §Where the Truth Is, `workspace.rs` → suffix table), **change the rules here first**.

---

## 1. Where the Truth Is

These two are the most important rules in the whole repo; getting either one wrong yields "what you see in the editor and what's saved are not the same thing"
— the hardest class of bug to track down. The file header of `src/editor/create.ts` and the debounce
section of `src/ui/EditorPane.tsx` both reference back to this section.

### 1.1 The frontend is the sole source of truth for text; the backend is a 300ms-debounced mirror

```text
ProseMirror（WebView 里）＝ 真相
        │  改动后去抖 300ms
        ▼
Document::text（Rust 里）＝ 镜像，存盘写的是它
```

**Why not put the truth in the backend like Folio does**: Folio's editing area is a WebKit view + C host,
both sides must operate on the same tree, so it picks the host as the truth and JS only renders. Nota is the reverse — the undo stack,
selection, and IME composition state are **all inside ProseMirror**; moving the truth back to Rust would mean duplicating all that state
and guaranteeing synchronization — not worth it.

**Cost**: the mirror may briefly lag (at most one debounce period). **Two countermeasures**:

| # | Countermeasure | Where it lives |
|---|---|---|
| ① | After a frontend change, **debounce 300ms** and push once, not once per keystroke. In source mode on large files it also **does not copy the full text inside the keystroke transaction**: it records activity first, then reads the current CodeMirror document once after the debounce ends | `src/ui/EditorPane.tsx`'s `SYNC_DEBOUNCE_MS` + `src/editor/deferred-snapshot.ts` |
| ② | Any action that "needs to read the document" (saving, plugins reading the document) **first forces a sync** | `ui/useDocuments.ts`'s `saveDoc()` calls `api.doc.sync` before `api.doc.save` (**autosave calls exactly this**, so both paths produce identical bytes) |

⚠️ **Do not directly modify anything on the frontend outside the backend mirror**: writing files and writing settings must go through the corresponding commands,
otherwise the mirror and the actual on-disk state will diverge.

### 1.2 Backend document writes use editor intents

The editor will not know on its own that the backend replaced the text. Plugin and MCP writes therefore emit `nota:document-edit` with `op = "replace-all"`. The frontend cancels queued synchronization, clears any active in-place review transaction first, applies one ProseMirror or CodeMirror transaction, and allows the normal debounced synchronization to return the settled text to the mirror.

The same event with `op = "insert-at-cursor"` is emitted by `nota.document.insert_at_cursor(text)`; that path does not modify the mirror at all. For the division of labor between the two operations see `docs/05` §5.2b. The replacement path used by `set_text` and `append_text` is:

```text
Lua plugin writes text
  -> DocumentStore::sync updates the mirror, revision and dirty state
  -> release the documents lock
  -> emit "nota:document-edit" { id, op: "replace-all", text, origin }
  -> active editor commits one undoable transaction
  -> normal debounced sync returns the serialized text
```

the last step **does not oscillate back and forth**: what is pushed back is the same text, and `DocumentStore::sync` sees the content unchanged
and directly returns the old `revision`, without emitting a second event (see the `sync` semantics in §4).

When the event id is not active, the frontend refreshes document metadata so the next tab mount reads the updated mirror. The plugin command entry point also flushes the active document id and live editor text before invoking Lua or rendering a panel. `set_text` and `append_text` accept an optional `expected_revision` so a stale plugin snapshot can fail instead of overwriting newer text; the legacy single-argument form remains valid.

---

## 2. Lock Order

`AppState` has four ordered shared handles (`plugins`, `documents`, `settings`, `workspace`) plus `plugin_events`; the ordered lock rule **may only go from left to right**:

```text
plugins  →  documents  →  settings
```

`workspace` is not on this chain (it has its own separate lock, see §3).

### 2.1 Why this order

It was not arranged arbitrarily; it was determined by **calls that actually cross**:

| Path | Holds what → then acquires what | Does it actually cross today |
|---|---|---|
| `nota_plugin_call` | Briefly locks `plugins` to clone a worker client; the worker later acquires `documents` / `settings` / `workspace` without holding `plugins` | No longer crosses while Lua executes |
| `unload_all()` on window destruction | Holds `plugins` → the plugin's `on_unload` may acquire `documents` / `workspace` | ✅ Yes (same direction) |
| Save (`nota_doc_save`: holds `documents`) → read settings | `documents` → `settings` | ❌ **Not today** (`nota_doc_save` only ever locks the single `documents` throughout) |

In other words: **the reverse direction has never happened even once today** — no path first holds `documents` and then locks `plugins`.
This invariant holds very easily today; its real value is **stopping future changes**: in `state.rs`
the sentence "the save flow needs to read settings" describes the direction this rule **must protect**, not the actual behavior of any line today.

As long as all paths go in the same direction, **no cycle can form**. Acquiring locks in reverse results in deadlock, and the hardest kind
to track down — **it does not trigger normally, only hangs when two commands happen to run at the same time**.

⚠️ **Two accompanying conventions** (for per-command holding details see `docs/01` §Shared State and Lock Order):

1. **The `plugins` lock is not held while plugin code executes.** Each plugin runs in its own worker thread (`plugin/worker.rs`), and the host lock only covers short metadata and lifecycle operations. This removes the global plugin stall while preserving the lock order for any operation that still needs multiple state handles.
2. **Do not hold locks across `.await`** (a hard rule of `AGENTS.md`). All host commands today are synchronous
`fn` (no `async fn`), so this cannot currently be violated; it is reserved for future async commands.

### 2.2 Why `Arc<Mutex<_>>` is needed

`documents` / `settings` / `workspace` are `Arc<Mutex<_>>`, `plugins` is just
`Mutex<_>`. The difference is **lifetime**:

- The plugin's Lua closure must **hold these handles long-term** (longer than any single command invocation), so it must be `Arc`;
- `AppState` and `HostContext` take the **same `Arc`**, not two copies —
in `lib.rs`'s `setup()`, first build `Arc`, `HostContext` clones one, then `manage(AppState)`;
- `plugins` is at the outermost layer; no one outlives it to hold it, so a bare `Mutex<_>` suffices.

⚠️ The template for "do not hold locks across `.await`" (§2.1 item 2) is in the write operation of `lua/api/document.rs`:
**after modifying the mirror, first `drop(store)`, then `emit`** — `emit` must serialize and deliver to the WebView,
putting it inside the critical section stretches the lock's hold time to "whether another process receives it".

⚠️ Violating the lock order will not be caught by the compiler or tests, **only by people and this section**. Before taking multiple locks, think clearly
about which layer you are standing on.

---

## 3. The Handles of `AppState` (+ Read-Only Fields)

Defined in `src-tauri/src/state.rs`:

| Field | Type | What it manages |
|---|---|---|
| `documents` | `Arc<Mutex<DocumentStore>>` | All open documents and mirror text |
| `settings` | `Arc<Mutex<Settings>>` | User settings (the in-memory copy) |
| `workspace` | `Arc<Mutex<Option<PathBuf>>>` | Current workspace root directory. `None` = no folder open (single-file mode) |
| `plugins` | `Mutex<PluginHost>` | Plugin host. Locked at the outermost layer |
| `plugin_events` | `Arc<PluginEventBus>` | Independent event router for `plugin:*` and `host:*` channels. It has its own queue and never waits for Lua execution |
| `settings_problem` | `Option<String>` | Problems that occurred when reading settings at startup; on success it is `None`. **Written once, read-only thereafter, so it is not `Mutex`** |
| `app_lang` | `String` | **Which language the host is currently speaking**. It may be a built-in tag or a validated external pack id; selection happens once at startup from built-ins plus discovered external ids. ⚠️ **Computed once at startup, read-only thereafter**. It is the **same value** the plugin gets at load time (one copy goes to `HostContext`, one here), so the frontend and plugin table selection stay consistent. ⚠️ **Do not recompute from settings inside a command**: after the user changes the setting but before restart, the plugin still uses the old language. The landing point for "takes effect after restart" is exactly this cell (see §5.1b and `settings/general.rs`) |

⚠️ The fifth field was added on 2026-09-25, prompted by phenomena like "the settings reverted to defaults by themselves": when parsing
`settings.toml` fails, the host originally just wrote one line to stderr and fell back to defaults to continue starting up — people who double-clicked
the icon could not see the console, and saw "my settings are gone". Now that message is sent to the frontend via the
`nota_settings_problem` command, and at startup a prompt is shown that **does not auto-dismiss**
(the `ttlMs === 0` branch in `ui/useToasts.ts`), and the original file is first backed up as
`.bak` (`settings/mod.rs`'s `留一份备份`). It **has no "clear" command**:
it describes the fact at the moment of startup; fix the file and restart once and it no longer appears.

⚠️ **As of 2026-09-25 that stderr line is behind the debug gate** (`src-tauri/src/log.rs`):
**by default not a single line is printed**; it requires `NOTA_DEBUG=1`. So the prompt bar is not just "visible to GUI users",
it is now **the only outlet for this failure** — "no error in the terminal" no longer means "settings were read successfully".
(`docs/06` §3.1 and the `log.rs` file header from the same day and batch document the gate's rules.)

⚠️ **This struct has no constructor**: `lib.rs` hand-writes the `AppState { … }` literal in `setup()`
(on 2026-09-24 the uncalled `AppState::new` was deleted — it was then the only place in the whole repo that passed the startup-time
`strict_markdown` to the document store, and it was never called ⇒ settings could not reach the document store at startup).
`documents` and `workspace` are built empty there (`DocumentStore::new(settings.strict_markdown)` / `None`),
while settings and the plugin host must be built first to be passed in (plugin loading needs `HostContext`).
⚠️ That `strict_markdown` parameter **is not optional**: tab titles are computed by the document store itself,
omit it and you get "settings say strict, names computed as lenient" — no error, `docs/02`'s `state.rs` section records this.

⚠️ `workspace` **is not just UI state**: it is simultaneously the **fence** for `nota.fs` and `nota.git` —
the range of files plugins can touch and the directories where git can run are both determined by it. So setting the workspace goes through the **normalized
absolute path** (`canonicalize()` in `nota_workspace_open`), not the string the user clicked in. On Windows the
canonical result is then passed through `paths::local_path()`: the verbatim `\\?\` prefix and mixed separators are
removed before the path is stored or combined with a tree child. The conversion helper is platform-gated so ordinary
non-Windows builds do not carry dead code.

---

## 4. `DocId` / `Document` / `DocumentStore`

Defined in `src-tauri/src/document/mod.rs`.

### 4.1 `DocId`

```rust
pub struct DocId(pub u64);
```

Unique within the process, monotonically increasing, **never reused**. After serialization it is just a JSON number; the frontend type is
`export type DocId = number;`（`src/bridge/ipc.ts`）。

### 4.2 Fields and Invariants of `Document`

| Field | Type | Semantics |
|---|---|---|
| `id` | `DocId` | See above |
| `path` | `Option<PathBuf>` | A new document never yet saved is `None` (the criterion for `is_untitled()`) |
| `title` | `String` | Derived, see §4.4 |
| `text` | `String` | **Mirror** (§1.1). Saving writes exactly this |
| `dirty` | `bool` | Whether there are changes **relative to "the last claimed clean text"** — **not "a sync has occurred"**. Only `sync` sets `true` (when the content actually changed); `save` / `reload` / **`settle`** set `false`. Not written to disk, not persisted. ⚠️ The criterion is computed by `doc.text != doc.clean_text`, not produced by setting a flag |
| `clean_text` | `String` | The "clean text" **that `dirty` is computed against `text`**. `open` / `reload` / `save` / `settle` refresh it to the then-current `text` in four places. ⚠️ `#[serde(skip)]`: it is the in-memory comparison baseline and should not appear in the `Document` snapshot sent to the frontend. This field was added for BUG-12 — relying only on the single `dirty: bool` flag, once the editor's "normalization" runs during the load flow, that flag cannot be reset |
| `untitled_index` | `u64` | The **sequence number** of this untitled document, fixed from `untitled_count` at creation and used thereafter. ⚠️ `#[serde(skip)]`. It was added for BUG-9: originally all four call sites passed the literal `0`, so a stack of untitled documents were all called "Untitled 0" |
| `revision` | `u64` | Version number. **Incremented on every `sync` (only when the content actually changed) / `save` / `reload`**; it is `0` on creation and open |
| `选区` | `Option<选区快照>` | The **selection** reported by the editor (item 14, 2026-10-04). ⚠️ It is **UI state, not document content**: **does not touch `revision` / `dirty`, not written to disk**, and `#[serde(skip)]`. ⚠️ What is stored inside is **the selected text** (`{ text, empty }`), **not offsets** — offsets are not convertible across block boundaries (the measurement table in `docs/05` §5.2b). ⚠️ `None` = "the editor has not reported yet" (I don't know), which is **not the same thing** as "I know, the cursor is a point" (`empty: true`) |

The purpose of `revision` is to let **plugins and the frontend** determine "is the copy in hand stale" —
what `nota.document.get_revision()` reads is exactly it.

⚠️ Two semantics that are easy to misremember:

- **When the text passed into `sync` is identical to the mirror, `revision` does not change and `dirty` does not change either**,
it directly returns the current value. This is why the push-back chain in §1.2 does not oscillate.
- **`save` does `revision += 1` regardless of whether the content changed** (saving is itself a new landing point),
and at the same time `dirty = false`, `title` are re-derived (Save As changes the filename → the title may change accordingly).
- **`reload` also `revision += 1`**, and clears `dirty`.
- **The only difference between `settle(id, text)` and `sync` is one thing: it also clears `dirty`.**
⚠️ It is **the only write entry point that is "not treated as an edit"**, used solely for the last step of the load flow
(see §1.2 and `commands/document.rs`). ⚠️ In the implementation **there is one `if` that must not be changed to an early return**:
the editor's normalization has very likely **already gone through `sync` to push the text up first**, so when reaching `settle`
`text == doc.text` has already been established, yet the dirty flag is still true — an early return means this step did not take effect.
This one is pinned by a regression test (`装载时的规范化不算用户改动`; the first version was caught by it).

### 4.3 `DocumentStore`

| Field | Type | Description |
|---|---|---|
| `docs` | `Vec<Document>` | All open documents |
| `active` | `Option<DocId>` | Active document |
| `next_id` | `u64` | `alloc_id()` uses it to auto-increment and assign numbers |
| `untitled_count` | `u64` | Used only to generate "Untitled N" |
| `strict_markdown` | `bool` | **Mirror of strict mode** (default `false` = lenient). It is fixed by `new(strict_markdown)` when the repository is created, and afterward only `nota_settings_set` changes it. ⚠️ It affects **how titles are guessed** (`derive_title`), so both places must follow it: repository creation parameters + recalculation when settings are changed |
| `read_only` | `bool` | Global read-only mode mirrored from the View menu. Plugin document writes and MCP writes reject mutation while it is set; frontend synchronization remains allowed so the backend can track the current text |

Method table:

| Method | Behavior |
|---|---|
| `new(strict_markdown)` | Creates an empty repository, and **fixes the title convention at creation time**. ⚠️ The parameter cannot be forgotten (compile error), which is exactly why it exists — before 2026-09-24, the statement `set_strict_markdown` hung on a constructor that nobody called, so at startup the setting could not reach the document repository |
| `set_strict_markdown(strict)` | Follows the switch and **immediately recalculates the titles of all open documents** (early return if the value has not changed). ⚠️ Only the command layer calls it |
| `create_untitled()` | Creates an empty document, **copies the current `untitled_count` into `untitled_index`**, `untitled_count += 1`, and **sets it as active** |
| `open(path)` | If it is already in the collection, **reuses that one** (does not open a duplicate tab) and sets it as active; otherwise reads from disk and derives the title |
| `reload(id)` | Re-reads from disk, `dirty = false`, `revision += 1`. If there is no path, reports `NoActiveDocument` |
| `sync(id, text)` | Content unchanged → returns as-is; changed → replaces text, `dirty = true`, `revision += 1`, re-derives title |
| `settle(id, text)` | **Load finalization**: replaces text (`revision += 1` only if changed), refreshes `clean_text`, `dirty = false`. ⚠️ **No early return**; see the paragraph above for the reason |
| `save(id, path_override)` | `path_override` is "Save As". If there is no path and no override is given → reports "This document does not have a path yet; please use 'Save As'". After writing to disk, clears `dirty`, re-derives the title, `revision += 1` |
| `移到(id, 目标)` | **Moves the file on disk** (`file_move::移动`); after success, only replaces `path` / `title` / `revision`. ⚠️ **Does not touch `text` / `clean_text` / `dirty`** — it moves the file, not the content; the unsaved changes in memory remain attached as before, and the next save writes to the new path. ⚠️ If there is no path, reports "This document has not been saved to disk yet; first use 'Save As' to give it a location" (**does not save a copy for the user to a location they did not choose**). ⚠️ `revision += 1`: plugins and the frontend rely on it to determine whether the copy they hold is stale, and a path change is indeed something they should know about. **Rename and move are both this method** — "rename" just changes the file name within the same directory (`commands/document.rs::nota_doc_rename`); both share the same latter half |
| `close(id)` | Removes from `docs`; **if the active document is being closed, the active document switches to the last one in `docs`** (or `None` if there is none) |
| `get` / `get_mut` / `active` / `active_id` / `list` | Read |
| `set_active(id)` | Reports an error if the document does not exist |
| `set_read_only(value)` / `is_read_only()` | Update and query the global read-only guard. `nota_doc_set_read_only` emits `host:read-only-changed` only when the value changes |
| `has_unsaved()` | True if any `dirty` (`nota_doc_has_unsaved` uses it) |

⚠️ `close` only removes the record and **does not ask about unsaved changes** — that is the frontend's job (only it knows what the user clicked).
In `ui/useDocuments.ts::closeDoc`, `settings.confirm_unsaved` plus a **custom three-choice box** (Save and Close / Discard and Close / Cancel) covers this layer — ⚠️ it has long since stopped being `window.confirm`, which blocks the WebView and interrupts IME composition. ⚠️ **Starting 2026-10-16, the same switch also covers the "close the entire window" layer** (friend list items 7/16): the host first blocks `CloseRequested` and sends a `nota:close-requested`; the frontend asks with **a different set of wording** (Save All and Exit / Exit Without Saving / Cancel), and only calls `nota_quit` when the user says "exit" (= `app.exit(0)`). ⚠️ The exit shot **will not trigger `CloseRequested` again**, so no "already confirmed" flag is needed; see the `ui/useQuitGuard.ts` file header.

### 4.4 Order of `derive_title()`

The value convention for the window title, **the first match from top to bottom wins**:

1. `title:` in YAML front matter;
2. The first ATX heading (`# ` ~ `###### `);
3. The stem of the file name;
4. `"未命名 N"`.

Two detailed rules (both have unit tests):

- Front matter must be **at the very beginning of the file** (`lines.next()` is `---`), up to the next `---` or `...`
end (the general delimitation of front matter); if it does not contain `title:`, returns `None` (**does not** continue searching).
- When scanning ATX headings, **skip fenced code blocks** (``` 或 ~~~）——那里的 `#` is most likely a shell comment.
- `#标签` is **not** a heading; `# 标签` is (`rest.starts_with(' ') || rest.is_empty()`).

---

## 5. `Settings` and the four appearance axes

Defined in `src-tauri/src/settings/` (since 2026-09-24, split by page in the UI,
the page-by-page comparison table is in the file header of `mod.rs` in that directory), persisted in `$XDG_CONFIG_HOME/nota/settings.toml`
(usually `~/.config/nota/settings.toml`; the path is computed by `paths::settings_file()`).

### 5.1 All fields and default values

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings { … }
```

| Field | Type | Default value | Description |
|---|---|---|---|
| `ui_style` | `String` | Platform native (`adwaita`, `macos`, or `windows`) | **Axis one**: the **id** of the UI style (design language). ⚠️ **Since 2026-09-26 it is `String`, not an enum**; imported values are open-ended. Each platform package compiles only one native style (`adwaita` on Linux, `macos` on macOS, `windows` on Windows) unless a concrete Distribution Profile style overrides it. Legacy `auto` / `platform` values normalize to that compiled style; an omitted built-in id also falls back unless the user installed a theme with the same id. Yaru, GitHub, Breeze, CDE, etc. are installed from `Nota-themes`. An unrecognized id remains visible in Appearance with a "not found" option instead of silently changing the stored value. `ui_styles::css_of` copies `--icon-nota-*` and `--nota-source-*` declarations to a leading rule so oversized embedded font sheets do not strand theme icons or source markers on Windows. The full rationale is in `settings/mod.rs::DEFAULT_UI_STYLE` |
| `ui_mode` | `UiMode` | `UiMode::Auto` | **Axis two**: light/dark |
| `document_theme` | `String` | `""` | **Axis three**: the **id** of the document theme; **empty string = no theme**. The built-in Adwaita uses a fixed id; user themes use the directory id or the stable id in the Typora collection manifest. ⚠️ A dangling id falls back to no theme and is marked on the settings page. ⚠️ Except for built-ins, **only scan in `~/.config/nota/themes/document/`**: traditional packages read `<id>/theme.css`; Typora collections read `.nota-themes.json` |
| `ui_font_size` | `u32` | `15` | UI font size (px). **Document font size is the document theme's business, not here** |
| `content_width` | `u32` | `760` | Maximum content area width (px), i.e. "body width". ⚠️ It only controls **width**, not alignment — the body column is left-aligned; see the editor section of `docs/04`. ⚠️ **Since 2026-10-09 it only takes effect when `limit_text_width` is on** |
| `limit_text_width` | `bool` | `false` | **Limit body width** (new on 2026-10-09). ⚠️ **Default off** = `content_width` does not take effect, and the body column **fills the editing area** (56px gutter on each side, equal on both sides). This came from the user's report that day: "This text does not completely fill the screen. There is still a gap on the right. There should not be. The margins on both sides should be the same." Before that, `content_width` had always been in effect, and the body column was also **left-aligned** (the user explicitly asked on 2026-09-25 for "not left-aligned"), so when the window was wide, a large blank strip remained on the right. ⚠️ **Made into an independent switch instead of changing the default value of `content_width`**: old settings files contain the old default `content_width = 760`, and changing the default value does nothing for them; "turn off this switch" is a path that takes effect without touching the user's files. ⚠️ **Side effect (intentional)**: blocks in the body column that are already `width: 100%` — tables (`table-layout: fixed`), code blocks, blockquotes, images — also become wider; they were always "as wide as the body column". ⚠️ This tier **was decided by me based on those two sentences of his**, and I am still waiting for him to decide "whether to change it to centered" (recorded as item 107 in `docs/07`) |
| `limit_page_margin` | `bool` | `false` | **Limit editor page margins**. When off, the WYSIWYG and source editors keep their existing mode-specific defaults. When on, `page_margin_top`, `page_margin_bottom`, `page_margin_left` and `page_margin_right` replace the outer editor padding. This affects the editor surface only, never print or PDF export. When `limit_text_width` is also on, the text-width cap still applies inside the page margins. |
| `page_margin_top` | `u32` | `48` | Editor top page margin in pixels when `limit_page_margin` is on. |
| `page_margin_bottom` | `u32` | `120` | Editor bottom page margin in pixels when `limit_page_margin` is on. |
| `page_margin_left` | `u32` | `56` | Editor left page margin in pixels when `limit_page_margin` is on. |
| `page_margin_right` | `u32` | `56` | Editor right page margin in pixels when `limit_page_margin` is on. |
| `confirm_unsaved` | `bool` | `true` | **Whether to ask when closing something with unsaved changes**. ⚠️ **Two readers** (since 2026-10-16): ① closing **a tab** (`ui/useDocuments.ts::closeDoc`, three-choice box "Save and Close / Discard and Close / Cancel"); ② closing **the entire window** (`src-tauri/src/lib.rs::关窗前要问` → `ui/useQuitGuard.ts`, three-choice box "Save All and Exit / Exit Without Saving / Cancel"). ⚠️ **Sharing one switch is intentional** (the same question at two scales); the wording differs because the objects being answered differ |
| `autosave_seconds` | `u32` | `0` | Auto-save interval (seconds). **0 = disable auto-save**. **Wired on 2026-09-25**: the consumer is `ui/useAutosave.ts` attached by `ui/useDocuments.ts` (the "N seconds after typing stops" tier; see that file header for the criterion). ⚠️ Writing to disk goes through `saveDoc` — **the same path** as `Ctrl+S` (including the step "force-sync the editor once before saving"), except that the success notification bar is muted (`quiet`). ⚠️ The honest UI note "not connected yet" was removed on 2026-09-25 as promised; §7 item 4 of this document is settled in the same batch |
| `strict_markdown` | `bool` | `false` | **Strict mode** (settings page see `docs/04`; criterion see `docs/05` §2.1c). `false` = lenient; `#标题` (no space after the hash) **also counts as a heading** — ⚠️ "counts as a heading" means **downstream consumers such as the outline, tab titles, and export** (the criterion is the two regex sets in `src/editor/atx.ts`), **not how it looks in the body**: in the body tree it has always been an ordinary paragraph and is saved back as the original text (see §5.5). ⚠️ How it looks in the body **has changed three times** (09-26 removed the display decoration → 09-29 added back "arrange as heading" → **09-30 finalized as "bold only; becomes a block only on Enter", taking exactly the same path as `# 你好`**); the reasons for all three are in §5.5. ⚠️ It is not an appearance axis; changing it = **switching which plugins are mounted**, which on the frontend is equivalent to rebuilding the editor |
| `enable_physics` | `bool` | `false` | **The physics package in math formulas** (`docs/10` §11.1). ⚠️ Math rendering uses KaTeX, and **KaTeX officially has no physics** — so it is **not "loading an extension"**, but handing the set of **macro definitions written by Nota itself** in `src/editor/math-macros.ts` to KaTeX (the `macros` option). When on, commands such as `\qty` / `\dv` / `\braket` / `\comm` are defined, and it **redefines `\div`, `\Re`, `\Im`** (that is how the original physics is written, hence off by default). ⚠️ It is not an appearance axis; changing it = **swapping a set of KaTeX options**, which on the frontend is equivalent to rebuilding the editor (already-rendered nodes will not redraw themselves) |

`#[serde(default)]` is **on the struct**, so if an old config file is missing a field, that field's default value is used;
`load_from` reports an error only when **the file exists but cannot be parsed** (silently falling back to defaults would make people think the settings were lost),
a missing file **is not an error** — that is the case on first launch.

⚠️ **`view_mode` retired from this table on 2026-10-07** (the field and the `ViewMode` enum were removed together from
`settings/mod.rs`): edit mode became **session state** and is not persisted (the user's exact words:
"Please set the default startup to WYSIWYG") — every launch is WYSIWYG; switching to
source/split within the session works as usual, and closing and reopening returns to WYSIWYG. The leftover `view_mode = "…"` in old settings files
**is ignored by serde** (§5.3 has a regression test pinning this). The value itself has not disappeared, but lives only in
the frontend types; see the last paragraph of §5.2.


### 5.1b UI language: what is stored is the **setting**, not the result

`general.language` (`src-tauri/src/settings/general.rs`, added 2026-09-25) is the
**only settings field** for the entire multilingual system — the plugin text tables, the frontend's `t()`, and the host's several tables are all derived from it:

| Item | Fact |
|---|---|
| Value | `"auto"` (default, follow the system), a built-in BCP-47 tag (`zh-CN` / `en`), or the validated id of an installed external pack under `data_dir()/languages/<id>/pack.toml`. ⚠️ **An empty string is treated as `auto`**; `effective_language_from_candidates` is the only selector for the startup language |
| What is stored is the setting | A machine storing `auto` should change when switched to a different `LANG`, so **it must not be translated into a concrete language at save time** — that is a one-time guess that cannot be changed afterward |
| When it takes effect | ⚠️ **Takes effect after restart**, and the UI says so. The reason is not on the frontend: plugins load their own text tables according to this language **at startup**; changing the language at runtime would require reinstalling all plugins (running `on_unload` / `on_load`, which include `git` and HTTP), and "restarting the user's plugins one by one just because a dropdown changed" is not a cheap trade-off |
| Who is authoritative | `src/lang.rs` (`支持的语言` / `语言名` / `插件兜底` / `应用兜底` / `自动` / `规范` / `匹配` / `读语言文件` / `有效语言`). **All host-plugin negotiation asks it**; `lua/api/i18n.rs` does not write its own copy |
| ⚠️ Two fallbacks: same value, different concepts | On the host side there are **two** constants: `lang::插件兜底 = "en"` (**a requirement for plugin authors**; `plugin/manifest.rs` uses it as the criterion for "whether the manifest contains `en`") and `lang::应用兜底 = "en"` (**the application's own** fallback). The frontend `src/i18n/index.ts`'s `兜底` follows **the latter**, and **the two sides have the same value**. ⚠️ The same value is **determined separately by two concepts**, not one constant referenced in two places: `应用兜底` went through `en` → `zh-CN` → `en` and back within one day on 2026-09-26 (when the table covered only the plugin side, falling back to `en` would split the UI in half; after the table was complete, it flipped back according to the written condition). ⚠️ **After the language flip on 2026-09-28, that condition no longer needs to be checked** — English is the **source text**, and "the English UI is complete" is guaranteed by construction. Read the other place before changing either one |

### 5.1b2 First-launch guide

`[general].onboarding_seen` defaults to `false`. After the main window finishes revealing itself and obtains the settings,
`ui/useStartup.ts` opens `ui/FirstRunGuide.tsx` only then, so the guide does not enter the startup critical path.
The guide is fixed at three pages: a quick feature overview, brief usage notes, and licenses and third-party notices; the license button
reuses `ui/LicenseDialog.tsx` and does not duplicate a second copy of the text. Skipping, closing, or completing all write
`onboarding_seen = true` back to settings, after which it no longer appears automatically on startup.

"About → Usage Notes" can reopen the same guide. The guide uses only one compact dialog and three
short pages; it does no auto-carousel, video, online content, or forced dwell. The notes page keeps one fixed small note:
This document began in November 2026, when the author was still a middle school student; after finishing the midterm exam, he imitated a certain software license agreement
and wrote this explanation.

### 5.1c Advanced download rules and debug mode (2026-10-18, 0.8)

`[download].replacements` is a **multiline string**, shown in the normal "Settings → General → Downloads".
One `matcher => replacement` per line; blank lines and `#` comments are skipped.
Plain text is a literal-prefix rule. `/pattern/flags` is a regular-expression
rule with capture replacement such as `$1`; supported flags are `g` (replace
all), `i`, `m`, `s`, `U`, and `x`. The downloader first validates the original URL,
then applies the rules, and finally still requires the result to use HTTPS or local loopback. Application updates and plugin updates share
the single path `src-tauri/src/remote.rs`, so the rules apply to both `latest.json` and installer packages.
Rules should use complete HTTPS prefixes. A GitHub proxy normally needs one rule for
`https://api.github.com/` (the release index) and one for `https://github.com/`
(release downloads); a bare hostname can also match part of `api.github.com` and
produce an invalid proxy host such as `api.gh-proxy.com`.

`general.debug_mode` is still a persisted field, but **there is no longer a regular switch**: in "About", click the
version number five times in succession to toggle it. Only after it is enabled does "Advanced Settings" appear in the left column of settings, and the backend `log::设置调试模式`
also turns on internal `日志!` output at the same time; the environment variable `NOTA_DEBUG` can still force it on, with unchanged priority.

### 5.1d Master switch for extensions

`[general].extensions_enabled` defaults to `true`. When turned off, the host still keeps the installed extension directories and
each extension's own enable/disable record in `plugins.toml`, but `PluginHost` retains no loaded Lua
state: existing instances first run `on_unload`, then are replaced with `LuaPlugin::disabled`; the dev server and editor-area
previews are also withdrawn. Commands, panels, menus, and heartbeats are all empty because "there are no active plugins". When re-enabled, it loads only
extensions that are still enabled in the per-item ledger, so the master switch **does not rewrite the user's individual extension choices**.

When it is off, the frontend also hides the "Extensions" menu, "View → Extension Bar", the top bar/status bar entries, the right-side extension bar,
and the "Plugin Settings" and "Extension Management" pages; installed content is not deleted. Because plugins may be turned off while a background scan has not yet
completed, `discover()` re-reads the latest settings during finalization to prevent an old snapshot from reloading plugins.

### 5.1e Developer element hover inspection

`[general].element_inspector` defaults to `false` and takes effect only when `debug_mode = true`.
When enabled, as the pointer passes over elements such as buttons, links, input boxes, and menu items, the view reads
the actual font, font size, font weight, line height, foreground color, background color, box size,
padding, and border radius of `getComputedStyle()`, and places the information below the target; if there is insufficient space below, it flips above. The tooltip layer is a body
portal and `pointer-events: none`; it does not participate in hit testing and does not change document content.
The same inspector and selectable-text bridge are mounted in standalone
Preferences, so developer settings remain usable when the editor and Settings
run in separate windows.

### 5.1f Developer UI text selection

`[general].select_ui_text` defaults to `false` and takes effect only when `debug_mode = true`.

`[general].language_dev_mode` defaults to `false` and is effective only while
`debug_mode = true`. Enabling it creates or loads the persistent `dev` language
pack at `data_dir()/languages/dev/pack.toml`; it never recreates or overwrites
an existing pack. The file has `schema = 1`, `id = "dev"`, a base locale and an
`[entries]` table keyed by the English source string. Explicit import is the
only overwrite path and preserves `pack.toml.bak`.

Ordinary external packs use the same `schema = 1` root with `id`, `label`,
`base`, and `[entries]`. They live at `data_dir()/languages/<id>/pack.toml`.
The host accepts only ASCII ids beginning with an alphanumeric character,
reserves `auto`, `dev`, `en`, and `zh-CN`, rejects symlinks and malformed TOML,
and limits each file and each entry. Import keeps the previous same-id pack as
`pack.toml.bak`. The directory can be opened or refreshed from the Interface
Language group.

Every pack written by Nota starts with a generated marker comment:

```toml
# Cloned from zh-CN
```

The value comes from `LanguagePack.base`. TOML parsing ignores the comment, so
it does not change pack semantics, but exported and on-disk packs retain the
language they were cloned from.
The frontend `useSelectableUiText()` writes both values being true as the root element
`data-ui-text-selectable="true"`; based on this, CSS temporarily enables drag-selection of shell text such as menus, status bar, settings pages, and dialogs
When developer mode or this switch is turned off, the attribute changes back to `"false"`, and the shell returns to
non-selectable. The body, CodeMirror, and form controls are not controlled by this switch and remain editable and copyable in both states.

`[markdown].heading_style`, `bullet_mark` and `ordered_mark` are serialization
fallbacks. The editor preserves the dominant valid syntax already present in a
document before applying these preferences, so source-mode round trips do not
normalize Setext headings, `+` bullets or `1)` ordered lists without cause.

### 5.1g Developer host bridge

`[general].dev_bridge_enabled` defaults to `false`; `dev_bridge_port` defaults to `17321`.
`dev_bridge_whitelist` by default contains only `127.0.0.1` and `::1`; IPv4, IPv6, or
CIDR may also be entered. The listener starts only when `debug_mode && dev_bridge_enabled` is also true; changing any item
stops or reconfigures the listener.

The password does not enter `settings.toml`. `~/.config/nota/dev-bridge.toml` stores only the Argon2
hash, with Unix permissions `0600`, written using a temporary file in the same directory and atomic replacement. Tokens exist only in host memory,
expire after 12 hours, and are bound to the client IP at authentication time; stopping the bridge or "disconnect all connections" clears
tokens, failure counts, and pending WebView commands.

The enablement process on the settings page must first complete a five-step random digit confirmation. Requests also require a JSON Content-Type,
a Host header matching the client IP, a whitelist hit, and a Bearer session. By default it listens on the loopback address; only when the whitelist
adds other network segments does it expand the listening address. The current transport is plaintext HTTP and should not be used on untrusted networks.

Actual window verification confirms that the credential file permissions are `0600`; disconnecting all connections immediately causes existing tokens to receive
`401`; turning off developer mode stops both the IPv4 and IPv6 listeners.

### 5.2 Why four axes instead of one

⚠️ **First fix the terminology, otherwise the "which item" below will conflict** (the numbering in this section **counts from 1 to 4**,
The code comments and the "three appearance axes" mentioned in `AGENTS.md` refer to **①②③**—those three **do not include the document theme**,
both numbering schemes are correct, they just cover different scopes):

| No. | Axis | Is it a "UI axis"? |
|---|---|---|
| ① | UI style `ui_style` | ✅ |
| ② | Light/dark `ui_mode` | ✅ |
| ③ | Theme color `appearance.accent` | ✅ (added 2026-09-26, see §5.2b) |
| ④ | Document theme `document_theme` | ❌ **No** (see below) |

⚠️ On 2026-09-22 the user explicitly required that they **not be merged into one**; ③, added on 2026-09-26, likewise must not be merged with ①②—
what the user said that day was "this theme only contains the design style of one UI… and does not include theme colors":
**shape belongs to style, color belongs to the user**.

⚠️ On 2026-09-23 the user added another point: "this is a document style, not a UI style, and should not affect the UI theme".
So ④ and ①②③ **are not the same kind of thing**—④'s scope is on `.editor-pane`,
and it **does not even have a `data-*` attribute**:

| Axis | Setting field | DOM attribute | What it controls |
|---|---|---|---|
| UI style | `ui_style` | `data-ui-style` | **A whole design language**. The source retains historical definitions, but an official package compiles only its one target-native built-in style; light/dark still produces both mode variants for that style. It changes control shapes, corner radii, spacing, motion and font stacks, not only colors. ⚠️ It is **not** a synonym for "theme" |
| Light/dark | `ui_mode` | `data-ui-mode` | Light/dark. When `auto`, it follows the system. **This axis holds under any style** |
| **Theme color** | `appearance.accent` | **inline `--accent` / `--accent-fg` / `--switch-on`** | **The fourth item, added 2026-09-26**: accent color. **Empty string = follow the current style** (each style tier ships with a factory color); if filled in, it overrides that. ⚠️ **Only these three variables are overridden** (`--switch-on` was added 2026-09-30, see §5.2b); the rest of the color scheme is still guaranteed by the "light/dark" axis |
| Document theme | `document_theme` | **(none)** | **Only governs the body content block**. Pure CSS, **scans only Nota's own theme directory**, **does not touch the app shell at all** |

⚠️⚠️ **④ has no DOM attribute; this is deliberate and should not be added back.** It is a
`<style id="nota-doc-theme">` injected into `<head>`, with selectors mechanically scoped under `.editor-pane`
(see `styles/doc-theme.ts`). Before 2026-09-23 it hung on `<html data-doc-theme>`,
and the `:root` variables in the theme would be **promoted to global**, bridged to the shell by the row of
`var(--nota-bridge-X, default)` at the end of `theme.css`—**that was exactly the source of "change the document theme and the whole app changes color"**,
the user's exact words were "now there's both dark and light, it's very chaotic". Both the bridge and the promotion were removed.

⚠️ ①②③ all land on `<html>` (two attributes + two inline variables), while ④'s scope is on
`.editor-pane`—**two different trees**, sharing not a single variable. This boundary is backed by regression tests
(`themes.rs::内置主题不碰界面变量`).

### 5.2b Why "theme color" uses **inline variables** instead of adding another `data-*` attribute

On 2026-09-26 the user asked "can users choose the theme color themselves?", then added the idea:
"this theme only contains the design style of one UI, for example the corner radius, and does not include theme colors,
so users can customize it according to their own preferences."

In implementation this becomes **axis ③**, but it differs from ①② in three ways, all intentional:

| | ①② (style / light-dark) | ③ theme color |
|---|---|---|
| Where it lands | `data-*` attribute (on `<html>`) | **inline `--accent` / `--accent-fg` / `--switch-on` on `<html>`** |
| Value space | **Discrete**: every cell must be pre-written in CSS | **Continuous**: 16.77 million colors, cannot be written as selector cells |
| Who decides | Us (the package's compiled native tier + user-imported `.css`) | **The user picks on the spot** (a native color picker in the panel) |

⚠️ Inline custom properties take precedence over the 14 selector cells of `[data-ui-style][data-ui-mode]`,
so `theme/color.css` **needs not a single line changed**—this is also the most effortless way in code
to implement the sentence "the theme only governs shape, color belongs to the user".

⚠️ **But "not a single line changed" only holds for "the few variables we actually write inline"**; this was hit once on 2026-09-30:
`theme/base.css`'s `:root` already had a line `--switch-on: var(--accent)` (the original text of the intent "switches follow the accent color"),
but it **lost precedence to those 14 cells**—each style wrote **its own literal value** for `--switch-on`
(at the time macOS was green `#34c759`, Yaru was orange `#e95420`…), so that `var(--accent)` line became dead code.
After the user set a theme color, the color swatch changed but **the switches on the right did not**; that is exactly what he reported ("it's still orange").
Handling: `accentVars` **also writes `--switch-on` inline** (inline takes precedence over the 14 cells); from 2026-11-14
the factory values of the two macOS tiers are also written directly as `var(--accent)`, so when the user has not set a theme color the switches still follow the macOS system blue,
and will not be left green on their own. Other styles may still keep their own factory switch colors.

⚠️ **The foreground color (the text on top of the accent color) is not stored in settings**; it is computed on the spot by `styles/accent.ts::accentFg` based on
contrast. If stored, changing the theme color once could leave a pair like "white text on light yellow",
and such a pair is impossible to notice in the settings UI (it only shows up where it is actually used).
The origin of that decision line (**it is a luminance threshold of 0.25, not "pick the one with higher contrast"**) is written in
the file headers of `styles/accent.ts` and `tests/accent.test.ts`.

⚠️ **Unrecognized values do not raise errors and are not sanitized**; they are all treated as "follow the style" (same policy as the `ui_style` typo case):
this cell is where users hand-editing `settings.toml` will make typos, and letting a misspelled color **make the entire settings
unreadable** is far worse than letting it fail silently. The "Appearance" page states this on the spot in red text
(`stg-warn`), and `settings/appearance.rs` has a test watching that "writing an unrecognized value
must not make settings unreadable".

The consequence of merging "shape" and "color" into one is very concrete: when you want "macOS style + dark", you find the color hard-coded in
the style, so you can only add another `macos-dark` set—the number of axes then goes from 3 to permutations and combinations. So the CSS
is organized as **two-dimensional multiplication** (see `docs/04-ui-map.md` §3).

⚠️ **`view_mode` is not a fourth axis** (added 2026-09-23). It governs "**how to edit**"
(whether the editing area has one pane or two, which side is writable), while those three govern "**what it looks like**".
There is no coupling whatsoever between the two: any mode × any appearance holds. ⚠️ It should not be written into `theme.css`
that kind of place, nor does it count toward the "axis" table below.

⚠️⚠️ **As of 2026-10-07 it is not even a "field in settings" anymore**: `settings.view_mode` has been retired
(the user's exact words: "please set the default startup to WYSIWYG"), and the mode has become **in-session state that is not persisted**—
every startup is always `wysiwyg`, the Rust side **no longer has this enum**, and the `src/bridge/types.ts` copy
`ViewMode` is the only one. There is only one place for the default value: the entry in `ui/useFileKindMode.ts`
for the initial value of `useState("wysiwyg")` (that hook also serves as the home of "the tier the user chose", see `docs/02`).
The three switching entry points (two in the menu "View" plus the `</>` in the status bar) all go through its `设模式`.

| Value | Editing area | Whose word counts |
|---|---|---|
| `Wysiwyg` (default, **it is this on every startup**) | WYSIWYG (Milkdown) | Milkdown |
| `Source` | Markdown source (CodeMirror) | CodeMirror |

`UiStyle` is an open string. The supported native built-ins are `adwaita`,
`macos`, and `windows` (Windows 11); each package compiles one of them.
Historical/external ids such as `ghub`, `plasma`, `windows10`, `typora`, and
`yaru` can be installed from `Nota-themes`. Legacy `auto` / `platform` values
resolve to the compiled native style.
The values of `UiMode`: `Auto`, `Light`, `Dark`.
The values of `ViewMode`: `Wysiwyg`, `Source` (⚠️ **frontend only**:
as of 2026-10-07 it is not a field in settings, see the last paragraph of §5.2).

### 5.3 "The storage format is the interface": persisted in kebab-case

Among the enums in the settings file that carry `#[serde(rename_all = "kebab-case")]`, there is now **only one left**
(`UiMode`), so what is written in the file is:

```toml
ui_style = "macos"
ui_mode = "dark"
```

and **not** `"Macos"` / `"Dark"`. This is not an aesthetic issue:

- This string **is the interface**—when users manually edit `settings.toml`, they need to be able to guess how to write it;
- The frontend types are also the same set of strings:
  `export type BuiltinUiStyle = "adwaita";`
  `export type UiMode = "auto" | "light" | "dark";`
  `export type ViewMode = "wysiwyg" | "source" | "split";`
(`src/bridge/types.ts`), changing one place means changing the other. ⚠️ The `ViewMode` entry as of 2026-10-07
**has only this one place left in the frontend** (the Rust-side copy has been deleted), but the writing style stays the same—what it persists is the shortcut key table,
menu ids and those **other** string interfaces, not the settings file.

⚠️⚠️ **The `kebab-case` in this section is not a repo-wide convention** (added 2026-09-27): the **two** enums in `settings/appearance.rs`
use **`snake_case` (underscores)**—`ToolbarMode` (`always` / `hover` /
`never`) and `CtrlWheelTarget` (`font_size` / `zoom`). They are not "values on the appearance axis",
and they never followed this convention in the first place. ⚠️ **So before adding a new enum, first look at the `rename_all` line in `.rs`,
do not guess based on this section**—a wrong guess is an **unrecognized variant**, and when `load_from` cannot parse it, it **reports an error**,
which means **the entire `settings.toml` cannot be read in** (not that one cell silently falls back to the default). Those two cells in `[appearance]`
are detailed item by item in §5.6b.

When adding a new value on a new axis, **all three places are required**: the enum in `settings/mod.rs`, `src/styles/theme.css`
(and the parsing branch required by `applyTheme.ts`), and the appearance section of `docs/04-ui-map.md`.
⚠️ When adding a value to `view_mode`, it is **a different set, and as of 2026-10-07 all in the frontend**: the type of `src/bridge/types.ts`,
the table of `ui/view-modes.ts` (`Record` will report an error on the spot; it is the only remaining
compile-time safeguard for this rule), the three entries in the "View" section of `ui/commands.ts` (id / label / shortcut),
the three `menuChecks` entries in `ui/useMenus.ts` (plus `docs/04`).

⚠️ **There is now only one place for the default value** (changed 2026-10-07): the initial value of the
`useState("wysiwyg")` entry in `ui/useFileKindMode.ts`—the Rust `impl Default` and the frontend fallback read/write were retired
together with `view_mode`. ⚠️ The `view_mode = "…"` left over in old settings files **must continue to
be ignored** (that is another path to "the user upgrades and finds themselves in a different mode"), and the `settings/mod.rs`
`老设置文件里没有那七张表时全是默认值` test case deliberately leaves this line in the sample to pin it down.

### 5.4 Read/write conventions

- `nota_settings_get` directly clones the copy in memory.
- `nota_settings_patch` is the normal write path. It reads the latest on-disk
  settings, recursively merges the supplied patch, saves the result and returns
  the committed value. This prevents a stale Settings or About process from
  replacing a newer theme selection with an old full snapshot.
- `nota_settings_complete_onboarding` changes only `general.onboarding_seen`
  from the latest on-disk settings and returns only after the write succeeds.
- `nota_settings_set` remains a compatibility path for complete replacements
  and uses the same persistence rules.
- Settings files are written through a same-directory temporary file, flushed,
  then atomically replaced. On Windows the replacement uses
  `MoveFileExW(MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)`.
- A read failure at startup **does not roll back startup**: a broken `settings.toml` should not prevent someone from even getting into the UI;
fall back to the default value + explain in the console (`lib.rs::run`).

⚠️ Settings writes that change `strict_markdown` must also do two things (`commands/settings.rs`):
Call `set_strict_markdown()` to **recompute the derived titles of all documents** in the document table (tab titles are computed by the backend
from the body according to the current convention), and **release** the `settings` lock **first** before touching `documents`—the lock order is
`plugins → documents → settings`; acquiring them in reverse will deadlock.

### 5.5 ⚠️ Strict mode: when it is off, **not a single byte is changed**

A hard rule set by the user on 2026-09-24, exact words: "**Note that the app should not contain things like 'same as external editor'. If it is off,
saving should not auto-fix.**" Both points must be read:

1. In the app (strings visible to users), **it is not allowed to use another editor as a reference**—that is a convention for developers,
written in `docs/10`;
2. **In lenient mode (the default), saving must not change the user's text**. `#你好` is still `#你好` when saved: it must not be padded into
`# 你好`, nor may `\#` escapes be added.

For how point 2 is implemented, see the `lax-heading.ts` section of `docs/02`: **in the document tree it is just a paragraph**
(so serialization will inevitably emit it back as-is). ⚠️ The display side **has changed its convention three times**, all three decided by the user:
**2026-09-26** the user said "the `#` that should serve as an identifier should not change position or size", so "drawing `#你好` as
The display-layer decoration of the title is **deleted entirely**; from that day on `#你好` looks like an ordinary paragraph (⚠️ before deletion it once
"skipped the paragraph where the cursor is", but that was only a bypass — as soon as the cursor moved away it still jumped to h1 font size, which is exactly what the user reported on 09-26);
**2026-09-29** the user again asked that the lenient one be **laid out by heading level**, only "**do not enlarge while typing, enlarge after the user presses Enter**"
— so the decoration came back, but **moved into `heading-on-enter.ts`**;
**2026-09-30** that look was overturned once more, **this time it is final**: what the user wants is "**similar to `# 你好`. Just do not press Enter
only display bold, press Enter to become a heading.**" — so `#你好` and `# 你好` take **exactly the same path**, during input
always **only bold** (`.nota-heading-pending`), **only when Enter is pressed does it enlarge as a block**. The 09-29 scheme of "lay out by that level's font size
+ do not enlarge what is being written" (the criterion being "which paragraph the most recent transaction that modified the document landed in, and whether the cursor is still there")
is **deleted entirely**.

⚠️ **Now there is only one criterion left for judging "is it finished"**: whether it is still a paragraph — if it is a paragraph, only bold; once Enter is pressed it becomes a
heading block, laid out by `h1`~`h6` themselves. **Where the cursor is plays no part at all** (clicking away / switching windows / pressing arrow keys does nothing).
The decoration has always been `Decoration.inline` (it acts only on **the body text**, the hash marks themselves do not move a single pixel),
not the old `Decoration.node` that wrapped the whole paragraph in `<h1>`. For the criterion and the cost see `docs/05` §4.9c.
⚠️ `lax-heading.ts` therefore has **only one export left, `不转义行首井号`** (`create.ts` pulls it into the serialization extension),
the file cannot be deleted — if deleted, `#你好` on save would get a backslash added, and the invariant below would break on the spot. ⚠️ This is a
**structural** guarantee, not something maintained by being careful at every step — on the road from here to the file, no step modifies characters (however the display changes,
it does not touch this one: the decoration is `Decoration`, not a single byte is written back). **The only exception is the Enter pressed by the user**,
see the second place below.

**The saved bytes are the only criterion**: after making changes, open a window with a copy of the `#标签` file, Ctrl+S, compare md5
(both modes must be compared, see `docs/06` §5). ⚠️ Only looking at "whether the screen display is correct" cannot prove this —
the first version failed precisely because it only looked at the display; on save the serializer added a backslash, and what the user saw was "the text I wrote got changed".

**Two known places where characters are modified** (both on record):

1. A `\#标签` **typed by hand** by the user becomes `#标签` on save — the backslash is gone. The reason is that an escaped hash and a bare hash are
**the same thing** in the document tree (both are the text `#标签`); to distinguish them one would have to preserve the source (that requires changing the schema,
which is an engineering effort of another order of magnitude). ⚠️ **The difference is only in the bytes**: the parse result of the two, and the display in Nota,
are **completely identical**. It belongs to the "round-trip modifies characters" family in `docs/05` §3.1, and is not a new breach. This one **is not going to be fixed**.
2. 📌 **Added 2026-09-30**: in the lenient mode, when the user **presses Enter** to turn `#你好` into a heading block, what gets serialized out is
`# 你好` — **one extra space** (a heading node is fixed as "hash + space + body"). ⚠️ This **does not count as a violation of**
the invariant above: the rule governs **no automatic repair at save time**, whereas here what modifies the characters is **the Enter pressed by the user
himself**, and what he explicitly wants is "become a heading". **If Enter is not pressed, not a single byte moves** — that half still holds.

### 5.6 `[focus]`: the four knobs and three invariants of forced focus

**Added 2026-09-26** (`src-tauri/src/settings/focus.rs`, `Settings::focus`). ⚠️⚠️ **It is a setting of the core feature, not of a plugin** —
the user's exact words were "note, this is not a plugin. This is a core feature": it needs window focus, it needs to open a topmost window, it needs to make sound,
all three of which are outside the plugin sandbox (`docs/12` §4.7a).

| Field | Type | Default | Description |
|---|---|---|---|
| `total_minutes` | `u32` | `25` | **Upper limit of the account balance** (minutes). ⚠️ It is not "how long I plan to sit this round" — once it is full it **caps out**; you cannot first bank two hours of credit and then slack off for two hours (the `写满就封顶` test case pins this semantics) |
| `alarm_minutes` | `u32` | `20` | **Starting balance** (minutes). ⚠️ This is the number that answers "if I never write, how long until it rings", **not** `total_minutes`. The user's "about 20 minutes or so… start the alarm" refers to this |
| `gain_per_minute` | `f64` | `1.0` | How much balance (minutes) is **added** per minute of focus. Hence the unit is **minutes** — only then do all four knobs make sense individually: "write 1 minute, earn 1 minute" |
| `drain_per_minute` | `f64` | `1.0` | How much balance (minutes) is **deducted** per minute away. ⚠️ For a "harsher mode" this is the one to turn (set to 2 = write two minutes to afford one minute of slacking), **not** turning `alarm_minutes` down — that only makes it ring quickly right at the start, and once you start writing it still grinds the same |
| `grace_seconds` | `u32` | `10` | **Penalty-free grace** after losing focus (seconds). The user's exact words: "if the user's system window focus leaves this editor for more than 10 seconds during this period". ⚠️ Set to 0 = deduct as soon as focus is lost |
| `sound` | `bool` | `true` | Whether the alarm sounds. Default is **on** (what the user wants is exactly "emit a sharp alarm sound"); this cell exists to leave a way out for "I'm in a library" |
| `introduced` | `bool` | `false` | Whether the **first-time explanation** dialog has been seen. ⚠️ **It must be persisted**: if it lived only in memory, every restart would block the user again, and the user would quickly learn to dismiss it with eyes closed, which would exactly cancel out the point of this explanation |

⚠️ **The unit of the balance is "minutes", but the ledger internally stores milliseconds (integers)**. Floating-point rates are fine (the user may want 0.5),
**round to milliseconds immediately after multiplying**; the ledger itself is integer — the balance is added and subtracted once per second, and floating-point accumulation would build up visible drift,
and "why does it show 0.0000001 minutes left but just won't ring" is the kind of failure nobody can troubleshoot.

⚠️ **Three invariants** (each pinned by a test case; for the test table of `focus/mod.rs` see `docs/02`):

| Invariant | In one sentence | What happens without it |
|---|---|---|
| **No debt during the grace period** | Deduction starts from second `grace_seconds + 1`, not "record it first and deduct it all later" | The user switches out to look up a word or copy a line of quotation and gets hit, and that kind of deduction has nothing to do with "slacking off" — **penalizing too densely is the same as not penalizing at all**, and the user will simply turn the feature off |
| **The ledger is frozen while the alarm is sounding** | During the alarm tick, neither earn nor lose | The alarm window **grabs focus itself**; if not frozen, it would judge itself as "the user is back" or "the user ran away", and self-deduct every second into a chain of rings |
| **Cooldown must accumulate back to the revival line** | After ringing once, the balance must first be **accumulated back past the revival line** before it is allowed to ring again. The revival line is taken from `上限 / 4` and clamped between **10 seconds and 1 minute** (= 1 minute under the default config) | The user dismisses the alarm and gets a free revival ("slack until it rings, click once, keep slacking"). ⚠️ The cooldown is **deliberately not made a setting**: it is a protection against blowing up, not a preference; exposing it would only add one more pitfall of "turn it down" |

⚠️ **Why an account model rather than "ring once every 20 minutes no matter what"**: the user first mentioned the latter,
**then immediately overturned it himself** and pointed out the hole — "should consider whether he is simply switching back just to avoid the alarm".
Under the timer model that hole is **unsolvable** (switching back for 3 seconds also counts as "back", and once the timer resets,
"switch over for 3 seconds every 19 minutes" keeps it from ever ringing); under the account model it disappears by itself: switching back for 3 seconds only earns back 3 seconds of credit.
**Only when actually writing does the credit grow.** ⚠️ This paragraph is the entire reason this page exists; when changing the model, come back and read it first.

⚠️⚠️ **There is not, and should not be, a field here for "which app counts as slacking off".** On 2026-09-26 the user cut the entire grace list
("no need to open the grace list. Just delete this feature, simply"), and the field and test cases were deleted cleanly along with it.
The test case `设置里没有任何看别的应用的东西` in `focus.rs` is **load-bearing**: it serializes once with the default values,
and asserts that the text does not contain the six words `app` / `window` / `foreground` / `xprop` / `process` / `title` —
**it guards the decision that "forced focus only looks at whether this app's own window has focus, and does not cross the app's boundary"**.
To add back capabilities like "read the active window", one must first change the description in the module header of `focus`, then this test will go red,
and then whoever changes it must explain why. ⚠️ That cell on the settings page is left **grayed out**; its `title` says "decided not to do it",
**deliberately not following** the "not yet implemented" of the other cells — those three cells will be done, this one will not.

⚠️ **Session state is not here, and should not be here**: how much balance is left right now, which phase it is in (`专注` / `走神` / `警报`),
how long this round has been sitting, all live only in memory (`FocusState`, changing every second), and the outlet is that cell in the status bar
(`ui/FocusMeter.tsx`). Showing a number that jumps every second on the settings page would make the whole page repaint,
and the user comes to that page to **change parameters**, not to watch a meter.

### 5.6c "Paragraph first-line indent" in `[editor]`: it **looks** indented, it does not write spaces into the file

**Added 2026-09-27** (`src-tauri/src/settings/editor.rs`, field `paragraph_indent` +
`paragraph_indent_chars`, default **off** / **2**). The user's exact words: "the first line below a heading has no indent by default.
Add to settings: whether indent is enabled & indent by how many characters wide", and then immediately added "the first paragraph not having that
is the current state. **Requires change**" — so the paragraph below a heading **is still indented**; there is no exception of "the first paragraph after a heading is not indented"
(that is a rule of English typesetting; Chinese typesetting does not grant it an exception).

⚠️⚠️ **It does not write a single space into the file**; this is the starting point of the entire design of this field. If it were really implemented as "type two full-width
spaces at the start of a paragraph":

| What would happen | Why |
|---|---|
| **Dirty characters visible** in source mode and in other editors | Those two spaces are part of the file content, not typesetting |
| Lines like `  - 列表项` **change meaning** | Leading spaces are semantic in Markdown (indent ≤3 is still a list, ≥4 becomes a code block) |
| After the user turns the switch off, they **cannot be deleted** | One would have to backspace paragraph by paragraph, or write a tool that "scans the whole document and deletes leading spaces" — and that tool would also damage code blocks |
| Export/archive **gets polluted** | The document someone clones has two spaces in it, and they do not know why |

So it lands on **CSS** (`text-indent`): `styles/applyTheme.ts` writes `--para-indent: 2em`
onto `<html>` (**when off, remove this variable**, letting the `var(--para-indent, 0)` in `editor.css`
fall back — same write/remove convention as the two sections "UI font size" and "theme color" above), and the only consumer is
one `.editor-mount .ProseMirror > p` in `styles/editor.css`.

⚠️ **The unit is `em`, not `px`**: what the user fills in is "how many characters wide", and 1em = one Chinese character wide; when the body font size changes,
or the document theme changes, the indent follows — which is exactly the behavior this item should have (px would make the indent narrower when the font size is enlarged).

⚠️ **Only top-level paragraphs are recognized** (that `>` in the selector): paragraphs inside quotes, list items, table cells, and code blocks are never indented.
The "two-character indent at paragraph start" of Chinese typesetting targets **body paragraphs**; quotes and list items already have their own left margin, and indenting one more layer gives
two levels of indent, and table cells would also be pushed out of shape. ⚠️ Removing `>` **also looks right** during visual inspection when opening a window (the most common document is
a bunch of top-level paragraphs); think about this before changing it.

⚠️ **It and the "default indent" (`default_indent`) on the same page are two different things, and both default to 2** — this coincidence
deserves a sentence of its own: if the two get crossed or merged into one field, **you cannot tell just by looking at the default values**, so
the test case in `editor.rs` sets the two numbers to 3 and 6, persists them, and asserts that both lines are present.

⚠️ **Range 1~8**, clamped in two places: the cell on the settings page says `min=1 max=8` (out-of-range values cannot get in),
and `applyTheme.ts` clamps once more (someone who hand-edits `settings.toml` to `999` should not push a line off the screen).

⚠️ **It is absent in export and print**, and this is intentional, not unfinished wiring: both take **the file itself**
(export generates HTML, print goes through the same HTML), and the indent is a "looks like" property
that is not written into the file. It is the same boundary as "body width" on the same page — that one also only governs the editing area
(⚠️ the body width cell has defaulted to **off** since 2026-10-09, see the table in §5.1).
**Whether exported HTML/PDF should also carry the paragraph first-line indent** is something **the user has not yet decided**
(recorded in `docs/07`); do not quietly wire it up: that would turn "the file I saved differs from what I see on screen"
from a bug into a rule.

### 5.6d Basic bracket pairing in `[editor]`

📌 **2026-11-01**: added `auto_pair: bool`, default `false` since 2026-11-02. It controls basic bracket and
quote pairing in body text: half-width/common full-width brackets, straight quotes or smart curly quotes, closing-delimiter completion, closing delimiters only across plugin insertions,
empty-pair backspace, selection wrapping, and Tab/Shift+Tab traversal. It does not intervene in code, links, URLs, or during IME preedit;
after `compositionend` it waits for ProseMirror to take back the committed text, then by the same rules completes the closing delimiter, steps over the closing delimiter, or wraps the original selection.

📌 **2026-11-05**: added `keyboard_experience: bool`, default `true`. When enabled,
`editor/keyboard-experience.ts` shows the Markdown source boundaries inside a link cursor or at its left/right endpoints,
and images show a source box under NodeSelection or an adjacent empty cursor; it only adds ProseMirror decorations,
and does not modify the document. When an old settings file lacks this key, `serde(default)` fills it in as on.

📌 **2026-12-13**: added `html_tag_autocomplete: bool`, default `true`. The same
setting now drives tag completion in WYSIWYG paragraphs, whole-document source
mode and HTML-backed CodeMirror editors. Existing settings files backfill the
field without a migration step.

The same batch also wired up two old settings: `default_indent` controls the number of spaces Tab inserts in body text (1–8,
default 2); `line_ending` controls the LF / CRLF used when a **new file** is first saved. Existing files always keep
their own line-ending style. `align_indent`, `show_block_source`, `copy_markdown_source`,
`copy_line_when_empty`, `typewriter_keep_caret_centered` and `unicode_punctuation`
have no consumers and have been removed from the settings structure and UI; unknown keys in old settings files are ignored by Serde.

`source_overflow: SourceOverflow` controls source-mode long-line overflow and defaults to `wrap`.
Its values are `wrap` and `horizontal`. `wrap` installs CodeMirror's native line-wrapping extension;
`horizontal` removes that extension and enables the horizontal scroller. The source editor keeps a
dedicated `Compartment`, so changing this field reconfigures the live editor without rebuilding the
document, losing the cursor, or clearing undo history. Older settings files without the field
backfill the `wrap` default through `serde(default)`.

`caret_blink_style: CaretBlinkStyle` defaults to `fade` on macOS and `step`
elsewhere. `fade` animates the shared caret overlay's opacity, and `steady`
keeps it permanently visible without starting a blink timer. Windows keeps its
native caret in `step` mode and switches to the shared overlay in `fade` and
`steady` modes.

Official builds select interface defaults by compile target: macOS uses the
bundled `macos` style and native menu, Windows uses the bundled Windows 11
style, and Linux uses Adwaita. Organization profiles with an explicit
non-Adwaita style keep that value.

`LanguagePack.base` accepts the aliases `base-from` and `base_from`. A dev pack
with no base, or whose base pack is missing, falls back to English. `dev` is a
normal language choice in the selector and is not rewritten to `dev-<base>`.

It is **not** a revival of the old `smart_symbols`: quotes continue to be handled by smart punctuation, and the same switch also authorizes
pairing of Markdown delimiters such as `*` `_` `~` `$`; backticks always write only the single character the user pressed,
to avoid ordinary body text being auto-completed into inline code. When off, these symbols always write only the character the user pressed. Changing this cell
requires rebuilding the editor, because the input plugin is registered when the instance is created.

> ⚠️ **2026-10-30**: `smart_symbols` and the entire auto-pairing plugin have been removed. The old
> `smart_symbols` / `match_brackets` / `match_markdown` in `settings.toml`
> will be ignored as unknown keys and do not affect loading of the remaining settings. Only the historical record is kept below.

**Added 2026-09-28** (`src-tauri/src/settings/editor.rs`, field `smart_symbols`, **default on**).
The user's exact words: "auto-complete `*`, `[` and the like — make an option in settings, **smart symbol completion**. **Default on**."

⚠️⚠️ **It replaces the two dead switches `match_brackets` / `match_markdown`** (deleted in the same batch). Those two
**stored values that no code ever read**—the UI showed two switches you could flip, and flipping them did nothing,
**which is worse than not having those two at all**: users would think they had turned something off, then go looking for "why it doesn't work." They were originally
two halves of one thing (in the user's own words, `*` and `[` were two examples listed side by side), so per the user's request for "**one** option"
they are merged into a single cell.

⚠️ **It is the switch for the entire plugin, not "complete a little less"**: when it is off, `src/editor/auto-pair.ts`'s
`配对处理()` returns `[]`, meaning **this plugin is not installed** (Milkdown's `.use([])` is legal,
`smart-punctuation.ts`'s `标点输入` is the same approach). The four things—completing a pair / skipping the right half /
backspacing an empty pair / `Tab` jumping out of the right half—**can only be turned off together**, because what `Tab` jumps over is exactly the closing bracket we inserted.

⚠️ **Changing it requires rebuilding the editor**: same policy as the other options on the editor page (read once when the instance is created,
`editor/create.ts` in `options.智能符号 ?? true`)—after changing it on the settings page, already-open documents must be reopened for it to take effect.

⚠️ **Those two lines left in old settings files do not cause errors** (`#[serde(default)]` only recognizes keys it knows, and ignores extras),
and they disappear naturally the next time settings are saved. `editor.rs` has a test case specifically pinning this down (`the old two pairing switches left in
the file also do not cause errors`）：它防的是**后来有人加上 `deny_unknown_fields`**—that would make the upgraded
first launch fall straight into the "settings cannot be read" fallback. **Not writing migration code for old configs** is this project's established policy.

⚠️ The semantics of the field itself (whichever one you type, that one gets completed; which path `[` and `*` each take) are recorded in `docs/05` §4.20–4.20c;
the cell in the UI is in `docs/04` §3.5 (the editor section · "Smart Symbol Completion").

### 5.6e "Spell Check Languages" in `[editor]`: **an empty array is a meaningful setting**

**Added 2026-10-10, changed later that same day from "one language" to "a list"** (`src-tauri/src/settings/editor.rs`,
field `spellcheck_langs`, `Vec<String>`, **default empty array**).
The user said two things: first "**spell check should allow setting different languages**", then "**multilingual spell check**".
It and the switch on the previous page are **a pair** (`spellcheck` controls whether it is on, and this cell controls which dictionaries are loaded at the same time).

⚠️ **Why "a list" rather than "one cell"**: Chinese drafts mixed with English are the norm, and with only one language loaded, the other language is marked as
"misspelled" throughout (or conversely, neither language is checked). ⚠️ **Originally** this was decided because the WebKitGTK interface itself
accepted a list (`updateSpellCheckingLanguages(列表)` one by one `enchant_broker_dict_exists()`);
**as of 2026-10-11 that path is no longer used** (the engine was switched to our own `spell/native.rs`), but the "list"
shape remains—the reason has become our own: when looking up words, compare language by language, and **if any language says it has this dictionary, it counts as correct**,
and the fact that Chinese drafts contain English has nothing to do with which engine is used.
⚠️ **Order is meaningful** (whichever is first comes first): what is stored is **the order in which the user checked them**, and neither end may sort them again.

⚠️⚠️ **The value format is `语言_地区` (`zh_CN`, underscore)**, not BCP-47's `zh-CN`. This **still
matters today**, but the reason has changed: formerly it was because WebKit used it to `enchant_broker_dict_exists()` (written with
hyphens it could not be found, and the symptom was that **not a single word was checked**); today it is because **dictionary file names look like this**—`store.rs`
finds files by `<标签>.dic` and asks `<标签>` for `nota_spell_dictionaries`, and although its normalization
accepts both hyphens and underscores (`en-US` ≡ `en_US`), **what is written into settings and listed in the UI is the underscore form**.

⚠️ **An empty array = follow the system**. ⚠️ **As of 2026-10-11 how it is applied has changed**: formerly it was "hand the empty list to
WebKit and let it fetch the system default language"; today there is no such kernel to hand it to, so it is **guessed on the UI side**
(`editor/spell-check.ts::当前语言标签`: `navigator.language` → underscore form,
and if it cannot recognize something that looks like a language tag (`LANG=C`-type environments report `C`), it falls back to `en_US`).
⚠️ That sentence "if it cannot recognize it, fall back" is **measured**: in the container `LANG=C.UTF-8`, the headless shot sent out
`nota_spell_check(lang="C")`, and there is no `C` language ⇒ **not a single squiggly line**, which looks like the whole thing is broken.

⚠️ **This cell does not guarantee red lines can be drawn**: real dictionaries must exist on the machine (**the installer bundles none**, the user
decided this on 2026-10-11). If a language with no dictionary is named ⇒ **that language is not checked**. The frontend takes
`nota_spell_dictionaries`'s list and compares language by language, and reports whichever is missing (`ui/useSpellcheck.ts`).
⚠️⚠️ That notice **has a branch opposite to it** (decided 2026-10-11): **the "follow system" setting only speaks
when "there is not a single dictionary"**. The reason is Chinese-environment machines—following the system guesses `zh_CN`,
and hunspell has no Chinese dictionary at all, so comparing language by language would **pop up "no zh_CN dictionary" on every startup**,
even though the user selected nothing and that is not something he can fix.

⚠️ **Changing the key name is not compatible**: the line `spellcheck_lang = "zh_CN"` in the old `settings.toml` (singular,
string) **will be ignored** and fall back to an empty array = follow the system (this repo has not been released yet, `AGENTS.md` §0 item 5;
`settings/editor.rs` has a test case pinning "a cell that cannot be read must not make the entire settings unreadable").

**Criterion (evening of 2026-10-10, headless `:97`, isolated XDG)**: check `en_GB` + add from the custom cell
`zh_CN` → it is written to disk on the spot as `spellcheck_langs = ["en_GB", "zh_CN"]` (the order is the check order);
at the same time **only** one notice pops up saying `zh_CN` has no dictionary (`en_GB` has one, so it is not mentioned). The first item in the small menu at the bottom bar says
`Languages: en_GB, zh_CN`. ⚠️ The criterion at that time, "read the engine's reply", **became obsolete as of 2026-10-11**
(that kernel is gone), and was replaced with "compare against `nota_spell_dictionaries`'s list".

⚠️ **The UI cell** (2026-10-11 version): a list that **can check multiple languages**, in two tiers
(**available on this machine** / **common but not installed**—the latter can be checked, with "not installed" written next to it) + a cell
"add custom tag" + the section below "where dictionaries come from" (import `.zip` / show in folder /
hints for the three routes). ⚠️ When the switch is off, **the whole block is not drawn**—same policy as the "body width" slider
(if it were drawn, it would have to explain "why nothing happens after I select something").

⚠️ **The `lang` attribute is semantics added in passing; it does not choose dictionaries**: the body layer gets a hyphen-form
`lang` (`zh-CN`, useful for hyphenation/read-aloud/other kernels), while on this Linux version what actually determines which dictionary is used is
the language list above—confirmed on 2026-10-10 by reading the WebKit source (`checkSpellingOfString` from beginning to end
has no language parameter, and takes the global dictionaries).

### 5.6f Where dictionaries live: **two directions, one user directory** (2026-10-11)

**This cell is not something in `settings.toml`**—it is a **file** (managed by `spell/store.rs`).
The user said two things on 2026-10-11: first "**dictionaries… if they are software packages, provide an installation method like git; if they are not software packages,
provide software import capability**", then "learn from Typora's operation" + "**also add searching the system dictionary directory, both directions**",
and finally "**by default do not distribute any dictionary with the package**".

| Direction | Path | Who puts it there |
|---|---|---|
| **User** | `$XDG_CONFIG_HOME/nota/dictionaries/` | The user himself: import `.zip`, or copy `.aff`/`.dic` directly in (following Typora's `~/.config/Typora/dictionaries/`) |
| **System** | `/usr/share/hunspell` / `/usr/share/myspell` (on macOS those two are `/Library/Spelling`) | The distribution's `hunspell-xx` package |

⚠️ **The precedence is "user > system"**: the language the user placed himself always wins—the very act of placing it in
is a statement of "I want to use this one". ⚠️ Different spellings of the same language are **normalized** (`en-US` ≡ `en_US`, case does not count
as a difference): what the user types in settings uses underscores, wooorm's package uses hyphens, and system packages use underscores; without normalization,
he clearly installed it correctly, yet the UI says "this dictionary is not available".

⚠️ **The body is pure data** (`.aff` affix rules + `.dic` word list, UTF-8 text, not a single line of executable code),
but in distributions it is **often packaged as a software package** (`hunspell-en-US` / `hunspell-zh-CN`). So both routes are provided:
command-line installation (the hint is written in `spell/mod.rs::没有这本词典的话`) + **import capability** (accepts `.zip`).

⚠️ **`.zip`'s three tolerances** (the three situations the user named): if the package contains an extra directory level (`en_US/en_US.aff`), look at
the file name; for wooorm-style `en-US/index.aff`, use the parent directory name as the tag; **only `.dic` without `.aff`**
is also accepted (write a minimal affix fallback, at the cost that derived words such as plurals/tenses will be marked wrong).

⚠️ **The user word list** is `dictionaries/user-words.txt` (the counterpart of Typora's `user-dict.json`):
**one word per line, plain text**, and lines starting with `#` are comments. The reason for not following Typora and using JSON is that this belongs to
`config` (the criterion "things the user should be able to edit directly with an editor"), and JSON would force users to fuss over brackets and commas.
⚠️ It is **not the same thing** as "Ignore" in the context menu: that one is valid only for the current run and is not written to disk.

⚠️ **There is no Chinese dictionary**, consistent with Typora, and this is **a property of the format itself**: hunspell's system is "split words by spaces,
look up the word list", and Chinese has no spaces between words. For Chinese there is only the route of "importing the user's own word list"—do not treat this as a TODO.

### 5.6h "Extra pandoc arguments" in `[export]`: **the outlet for those formats that do not take CSS**

**Third cell added 2026-10-10** (`src-tauri/src/settings/export.rs`, field `pandoc_args`, **default empty string**).
The user's exact words: "**My document theme did not affect Pandoc export. You can refer to Markra.**"

⚠️ **This cell is exactly Markra's cell**: in `markra-ref` it is called `settings.export.pandocArgs`, and the description says
"extra Pandoc arguments applied to DOCX, EPUB, and LaTeX export". The reason is not hard to understand—those pandoc formats each have their own
typesetting interface: DOCX accepts `--reference-doc=` (a Word template), LaTeX/PDF accepts `-V` variables and `-H` header files,
EPUB/HTML accepts `--css=`. **The document theme is a piece of CSS**, so the only format it automatically reaches is EPUB
(the table in `pandoc.rs::能带_css` writes out the seven formats one by one); for the others, "wanting to carry the theme" requires the user to write arguments himself,
and "making your own Word template" is inherently the user's business.

⚠️ **Two hard rules** (both on the Rust side; the frontend only passes strings): ① it **is placed before Nota's own lines**
(`--from`/`--to`/`-o` are "the nature of this run": if overridden, it would become "I chose Word, but the export is an epub");
② **tokenization uses `shlex`** (recognizes quotes: `--metadata title="我的 书"` is one argument), and unmatched quotes **are reported on the spot**,
rather than feeding half a command to pandoc.

⚠️⚠️ **This cell narrows a policy stated elsewhere in this file**: the test in `export.rs` used to be called `没有_pandoc_这一项`
and checked "the seven letters pandoc must not appear anywhere in the entire TOML". It is now changed to `不存_pandoc_的路径`—what it really needed to block
has always been **paths** (stored ones expire: changing machines, changing PATH, reinstalling), while this cell is something usable on this machine right now.
⚠️ The old test **would still be green even if the new field were deleted** (it only checks literals), so when renaming it, "this cell must exist" was also pinned down.

### 5.6i `[export].custom_exporters`: the group of user exporters below the separator

`custom_exporters` is `Vec<CustomExporter>`, and each item stores:

- `id`: a stable suffix for the menu command, unchanged when renamed;
- `name`: the name the user sees on the settings page and that is displayed in "File → Export";
- `format`: the underlying format handed to Pandoc, limited to one of the current ten vocabulary entries;
- `args`: this item's own extra arguments;
- `style_file`: the reference document for Word/ODT, the CSS for EPUB, or the header file for LaTeX;
- `open_after_export`: whether to locate the result in the file manager after this item completes.

The default nine items run from Word to OPML. When fields are missing, the default nine items are filled in; but an explicit
`custom_exporters = []` preserves the state "the user has deleted them all" and must not automatically fill them back in.
PDF / the two HTML tiers / images are fixed items, are not in this array, and cannot be deleted or reordered through the custom toolbar.

### 5.6b `[appearance]`: UI zoom, UI font size, which one Ctrl+wheel adjusts, how wide the sidebar is, which statistic the status bar shows

**`zoom` added 2026-09-25, `ctrl_wheel_target` added 2026-09-26, `sidebar_width` and `status_metric` added 2026-09-30**
(`src-tauri/src/settings/appearance.rs`, `Settings::appearance`). ⚠️ **None of its fields are in §5.1's
top-level table**—that top-level table lists only scalars, while `[files]` / `[editor]` / `[image]` / `[markdown]` /
`[export]` / `[appearance]` / `[general]` / `[focus]` **eight subtables are divided by UI page** (the `以下按界面上的页分表`
comment in `settings/mod.rs`), so **not finding them does not mean they were omitted**. ⚠️ **Subtables must be declared after scalars**
(TOML's "scalars first, tables after"); moving them earlier makes `save()` blow up at the moment of writing to disk
`values must be emitted before tables`。

| Field | Type | Default | Description |
|---|---|---|---|
| `zoom` | `u32` | `100` | UI zoom (%). ⚠️⚠️ **It scales the entire UI (shell + editing area)**, while `ui_font_size` only scales the shell's text, and the two **multiply**—the two groups of help text on the settings page each state this. ⚠️ **Before 2026-09-25 it "stored a value that nobody read"**: changing it in settings from 100 to 300 did not move the UI by a single pixel (measured AE = 50.25, while controls already wired in the same batch measured 8124~11864). After wiring, the consumer is `ui/useZoom.ts`, and what lands on the webview is `webview.setZoom()` and **not** CSS (the reason is in that file header: this app is filled by `100vh`, and after CSS `zoom` zoom, the content is taller than the window and the bottom edge gets clipped) |
| `ctrl_wheel_zoom` | `bool` | `false` | Whether Ctrl+scroll wheel **takes effect** |
| `ctrl_wheel_target` | `CtrlWheelTarget` | `CtrlWheelTarget::FontSize` | When it takes effect, **which number is changed**: `FontSize` ↔ `"font_size"` / `Zoom` ↔ `"zoom"`. ⚠️⚠️ **It is `rename_all = "snake_case"` (underscore), not the `kebab-case` (hyphen) from §5.3 — the same one as `ToolbarMode`** — writing `"font-size"` is an **unrecognized variant**, and `load_from` **errors out** when it cannot parse, meaning **the entire `settings.toml` cannot be read in** (not that this cell silently falls back to the default). The strings for the two levels are pinned down by `ctrl滚轮两档在设置文件里是这两个词` in `appearance.rs` |
| `show_menu_bar` | `bool` | `true` | **Show menu bar** (the top strip with "File / Edit / View …"). Added at the user's explicit request on 2026-09-28 ("users should also be allowed to hide the top bar, i.e. 'File', 'Edit' and so on"). ⚠️ **Its default is deliberately the opposite of `toolbar`**: every command in those toolbar menus can be found elsewhere, so hiding it loses nothing; but the menu bar is the **main entry point for commands** (recent files, export, and extension management exist only inside it), so hiding it by default would give new users an empty interface. ⚠️ **Half of this cell's hide action lives elsewhere**: the moment it goes from shown to hidden, a self-dismissing hint pops up ("Press Alt+M, or go to Settings → Appearance → Show menu bar"), because the menu bar **is itself the only signpost for "where this can be turned back on"** — once hidden, no line of text on the interface says it can be reopened. The other half (the `Alt+M` keybinding and the implementation of that hint, in the frontend) is in `docs/04` §3 "View" column |
| `menu_renderer` | `MenuBarRenderer` | `MenuBarRenderer::Nota` | **Menu bar rendering mode**. `nota` uses a cross-platform-consistent Nota-drawn menu; `system` hands it to the native toolkit — on macOS it sits at the top of the screen, on Windows/Linux it uses the window system menu. The default value must be `nota`; after switching to `system` the frontend immediately pushes in the native menu, and on switching back it pushes an empty tree to unload it. If native menu creation fails, the self-drawn menu is kept. This field has a different division of labor from `show_menu_bar`: the latter governs visibility, this field governs who draws it |
| `sidebar_width` | `u32` | `240` | **Sidebar width** (px). Added on 2026-09-30 along with the batch that "changed the bottom bar to look like Typora" (the user's exact words: "the right side of the sidebar can be freely dragged"). ⚠️ **The only entry point that writes it is dragging the handle on the sidebar's right edge** (`src/ui/SidebarResizer.tsx`), **there is no such cell in the settings page** — that edge is itself the control, and adding a number box would mean two entry points for the same number. ⚠️ **During dragging it writes `--sidebar-width` on `<html>` for every pixel of movement, but persists to disk only on release** (`onCommit`), for the same reason as `useZoom.ts` (don't write the settings file to death on a hot path); the difference is that here there is no 400ms timer, because "release" is itself a clear end point. ⚠️ **The 180–480 clamping is done only in the frontend** (`夹侧栏宽` in `SidebarResizer.tsx` plus one clamp each in `applyTheme.ts`), and the Rust side **stores it without validating the number** — so hand-editing the settings file can produce 9999, which would squeeze the body text out of existence; this is a deliberate trade-off (see the comment on the `appearance.rs` cell). ⚠️ **Also, those two clamps must both include the "if it's not a number, fall back to 240" safety net** (added to `applyTheme` on 2026-09-30): without it, the `NaN` computed when the backend does not provide this cell would be **actually written into the CSS variable** by `setProperty` — overriding the 240 in `theme/base.css` while itself being invalid, so the entire `width` declaration becomes invalid and falls back to `auto`, with the width instead stretched by content (measured at 486px). On the interface this looks like "the sidebar width won't obey", **not an error**. The process is recorded in `docs/04` |
| `status_metric` | `StatusMetric` | `StatusMetric::Words` | **Which statistic the status bar cell normally displays** (words / characters / lines / about how many minutes). Added on the evening of 2026-09-30 along with the batch that "revised the bottom bar again to match Typora" (image 4 of the user's five reference images). ⚠️⚠️ **It is `rename_all = "snake_case"` (underscore), persisted as `"words"` / `"characters"` / `"lines"` / `"minutes"`** — the same kind as `ctrl_wheel_target` / `ToolbarMode`, **not** the `kebab-case` from §5.3. ⚠️ **A misspelled value does not mean "this cell falls back to default" but "the entire `settings.toml` cannot be read in"** (the cost of the enum route, written in the comment on that enum in `appearance.rs`). ⚠️ Old settings files lack this cell, and it is read as `Words` via the struct-level `#[serde(default)]` in `Appearance`. ⚠️ **The name of this value is written out separately in four places** (the Rust enum / the TS literal / the order of those four items in `MenuPopup` / the `?? "words"` fallback when reading it back), and changing any one of them will not make the other three complain — the first and second groups of `tests/status-metric.test.ts` exist precisely to pin these four places together |

⚠️⚠️ **The "factory width" of `sidebar_width` is written as a `240` in each of three files**: `src/styles/theme/base.css`
's `--sidebar-width` (CSS variable fallback), `src/ui/SidebarResizer.tsx`'s `侧栏宽默认` (drag baseline),
`src-tauri/src/settings/appearance.rs`'s `Default for Appearance` (first launch). **The three places are in different languages,
and changing any one of them will not make the compilation or type checking of the other two complain**; the symptom is not an error but "the factory width jumps once after a cold start".
The first group of `tests/sidebar-resize.test.ts` exists precisely to read those two source files and match these numbers up (the third is covered by import).
⚠️ The default value **must fall inside the range, not on its boundary**: if the default happened to equal the minimum, "the factory look" and "dragged to the narrowest"
would look identical to the naked eye, and those are two different things.

⚠️ **Other settings are "change a cell and it saves", but this cell is "save only on release"**: in the settings page, flipping a switch immediately `updateSettings`,
whereas the sidebar width follows "change the in-memory CSS variable during the gesture, persist only when the gesture ends", so **if you kill the process halfway through a drag,
the width is not retained** (it reverts to the last persisted value). This is not a defect; it is that "a half-dragged width does not count as a choice the user made".

⚠️⚠️ **`ctrl_wheel_zoom` and `ctrl_wheel_target` are two separate questions; don't mistake one for the other** —
the former answers "does the scroll wheel work", the latter answers "when it works, which number does it move". The user's exact words were "optional 'font size' or
'actual interface zoom', **default font size**", so **the default value is `FontSize`**, not the "zoom" one would guess from the switch name
(there is a test case in `appearance.rs` specifically pinning "the default is font size", precisely because this default is counterintuitive).

⚠️ **The old field was deliberately not renamed**: the name `ctrl_wheel_zoom` has been a misnomer ever since "it only governs whether it takes effect",
but **renaming it would silently wipe out the switch the user saved** (`#[serde(default)]` falls back to the default value on any unrecognized key).
The cost is that the name no longer matches the semantics, so that table is written in this field's doc comment.

⚠️⚠️ **The upgrade behavior is "people who previously enabled the scroll wheel now have the scroll wheel adjust font size"**, and this is **intentional**: old settings files
simply do not have the `ctrl_wheel_target` cell, so it takes the default value `FontSize`, while `ctrl_wheel_zoom` still recognizes
(the test case in `appearance.rs` pins this half with `ctrl_wheel_zoom = true\nzoom = 150\n`).
The reason for this choice is that **changing font size is more common and less risky than changing zoom** — the scroll wheel blowing the entire interface up to 300% looks
far scarier than font size going from 15 to 18. Moreover, this item is visible at a glance in settings and can be changed back in one step
(the "what the scroll wheel changes" `Select`, right below the "use scroll wheel while holding Ctrl" switch).

⚠️ **The font-size path must also turn on the top-level `custom_font_size`**: that cell is the switch for "does this number count"
(written in that branch in `applyTheme.ts`). Without turning it on, the scroll wheel **appears to do nothing at all** — `ui_font_size`
scrolls from 15 to 18, not a single pixel of the interface moves, yet the number in settings really does change. This is not "doing an extra step for the user";
it is the very meaning of "the scroll wheel changes font size". ⚠️ What is persisted is the **top-level** `ui_font_size`
(+`custom_font_size`), and only `zoom` lands in `[appearance]` — the three cells live in two places, so don't change only one side.

⚠️ **The bounds and step are written once each in the frontend and backend and must agree**: in `ui/useZoom.ts` they are
`缩放 50~300%／一格 10%`, `字号 12~20px／一格 1px` (+ fallback font size 15, aligned with `Settings::default()`
's `ui_font_size`), and the two controls in the settings page `AppearancePane.tsx` carry the same numbers
(the font-size one is `Range` `min=12 max=20`, the zoom one is `NumberInput` `min=50 max=300 step=10`).
The symptom of a mismatch is "the scroll wheel can reach values that cannot be entered in settings". ⚠️ **The scroll wheel is a hot path**, so
`useZoom.ts`'s approach is **change immediately, accumulate for 400ms, then persist** (`updateSettings` on every cell would write the settings file to death).

⚠️ **A custom font size also takes over the base font size of `.editor-pane`**: imported Typora themes often write
`html { font-size: 11pt }`, which after scoping lands on the editor root; overriding only
`--doc-font-size` would still be truncated by this absolute font size. `data-editor-font-size="custom"`
therefore sets both the editor root font size and the body relative multiplier, while the automatic mode hands control back to the theme entirely.

"Automatic (recommended)" no longer displays the last custom value. The recommended font size is defined
uniformly by `recommendedEditorFontSize = 15` and displayed directly; dragging the slider switches to custom,
and the old custom value is still kept in `ui_font_size` but does not masquerade as the recommended value.

---

### 5.6d The two groups in `[markdown]`: smart punctuation (**wiring**) and autocorrect (**new field**)

**2026-09-27** (`src-tauri/src/settings/markdown.rs`). ⚠️ **The fields of both groups are not in the §5.1
top-level table** — for the same reason as §5.6b (`[markdown]` is a sub-table organized by page in the interface; not finding it there does not mean it was omitted).

#### ① The six smart punctuation cells: **the fields have long existed, the consumer came late**

| Field | Type | Default value |
|---|---|---|
| `smart_punctuation` | `SmartPunctuation` | `Input`（`"input"`） |
| `smart_quotes` | `bool` | `true` |
| `smart_quotes_double` | `QuoteStyle` | `Curly`（`"curly"`） |
| `smart_quotes_single` | `QuoteStyle` | `Curly`（`"curly"`） |
| `smart_dashes` | `bool` | `true` |
| `dash_style` | `DashStyle` | `EnEm`（`"en-em"`） |

⚠️⚠️ **These six fields, together with the entire group of controls in the interface, have been sitting there since 2026-09-24, yet the whole repository has not a single consumer
** — switch to "convert while typing", turn the switch on, and **not a single character changes**. This is **the same kind of debt** as item 4 in the §11 table
(`autosave_seconds`) and the six appearance fields fixed on 2026-09-25: a setting item
"existing" does not equal "taking effect"; the debt must be tracked by **consumer**. The consumer as of 2026-09-27 is
`src/editor/smart-punctuation.ts` (the implementation of the three levels, position mapping, and the two criteria are in the comment below the table).

⚠️ **The trade-off among the three levels is the most important item on this page** (that long comment is on the `SmartPunctuation` enum,
not repeated elsewhere): `Off` does nothing; `Render` **only displays the converted form in the editor**,
while the file, export, and print **do not change by a single byte**; `Input` converts on the spot as you type (default). None of the three levels
**retroactively modifies existing text** — this is where the iron rule of "never change the user's bytes" lands on punctuation.

⚠️ **The `Render` level modifies the DOM, so it has two boundaries that must be known before changing the code**:
① **The export path must not pass it** (`editor/export.ts` builds its own read-only instance and takes
`pm.innerHTML` directly — passing it would write `–` and that `--` squeezed to 0 width into the exported file);
② other read-only rendered instances must receive the same rendering configuration.

#### ② `auto_correct`: **a newly added cell**

| Field | Type | Default value |
|---|---|---|
| `auto_correct` | `bool` | `true` |

⚠️ **The reason for adding it**: the "autocorrect" cell in `docs/10` §8 was **a bare ⬜ on a single line**,
and nowhere in the repository had it ever been defined (not even "what it should be" was written). The three rules settled on 2026-09-27
**are recorded in the field's own comment** (`markdown.rs`), not repeated elsewhere: only a fixed table is recognized,
it acts only at the moment the trailing whitespace after a word is typed, and `Ctrl+Z` undoes it in one step. ⚠️ The table and criteria are in
`src/editor/auto-correct.ts` (there is only one criterion for entering the table: **the lowercase form is not a word in English**).

⚠️ **On by default**, for the same reason as `smart_quotes` / `smart_dashes` in the same group (it only changes the few characters just typed,
does not touch existing bytes, and one undo step takes it back).

#### ③ The one cell in this group that is **still not wired up**

⚠️ `unicode_punctuation` (default `false`) **still has no consumer as of 2026-09-27**.
Its description governs the **parsing** side ("when reading a file, do the Unicode quotes in it count as Markdown
markers"), whereas the six cells wired up that day govern the **input** side; the two are not the same thing — so it did not land
along with them. The gap is registered in `docs/10` §11.2.

### 5.6e `[files]`'s "on startup": a three-valued enum, persisted as kebab-case

**Added on the evening of 2026-09-27** (`src-tauri/src/settings/files.rs::StartupAction`,
`Settings::files.startup`). Same rule as §5.6b: **sub-table fields are not listed in the §5.1 top-level table**.

| Value | Text in the interface | After startup |
|---|---|---|
| `"new-file"` | Create a new one automatically after opening | **A blank document** (not "nothing at all"). **Default**, `StartupAction::default()` |
| `"last-file"` | Automatically open the last file after opening | Tab order and which one is in front stay the same, **but without that folder** |
| `"last-session"` | Automatically open the last file and folder after opening | All of the above **+** the `workspace` in the sidecar |

⚠️ **The third level lands on `"last-session"`, not `"folder"`** (renamed on 2026-09-27): the old name only said
"open folder", whereas what it actually does is "restore both files and folders together" — **implemented under the old name, the third level would restore
fewer tabs than the second level**. ⚠️ That `#[serde(alias = "folder")]` **must not be deleted**: old settings files may
already have `startup = "folder"` stored (that level has always been clickable in the interface, it's just that nobody read it before), and deleting the alias
would make **the entire `settings.toml` fail to parse** — and `load_from` **errors out** when it cannot parse (rather than silently
falling back to default), so what the user sees is "all my preferences are gone". Keep it, and the old value reads in as the third level.

⚠️ **This field was decorative before 2026-09-27**: nowhere in the repository read `files.startup`, and the frontend's
`接上会话` **unconditionally restored everything** = always behaved as the third level. So this batch **changed the default behavior**: people who never touched this item
now start from "a blank slate" instead of "everything there" — which is exactly the meaning of the first level and has always been the value of `default()`.
⚠️ **The first level is not "do nothing"**: the `最近打开` record is still recorded (that is the function of another setting item,
and should not be dragged down by the startup level).

### 5.6f `[keys.overrides]`: a table that stores **only the diff**

**Added on the evening of 2026-09-27** (`src-tauri/src/settings/keys.rs::Keys`, `Settings::keys.overrides`).
The shape is `BTreeMap<String, String>`: **command id → keybinding string** (`"file.saveAs" = "Ctrl+Shift+S"`).

| In the table | Meaning |
|---|---|
| **No such id** | Use the default keybinding from `MENUS` in `src/ui/commands.ts` (which may be none at all) |
| Present, value non-empty | Use it |
| Present, value is the **empty string** | **This command has no shortcut** |

⚠️ **Store only the diff, not a full snapshot**, for two reasons written in the `keys.rs` file header: ① with a snapshot,
**newly added commands are absent from existing users' settings**, so "how many entries are in the table" and "how many commands actually exist" become two different numbers,
and the missing one silently has no shortcut; ② changing a default keybinding (even just fixing a collision) **pins all users
to the old value** — their full snapshot contains the old value. Storing only the diff means commands that were never touched always follow `commands.ts`.

⚠️ **The empty-string level is necessary, not "incidentally supported"**: for a user to free up one command's keybinding for another, they must be able to
clear it; whereas "delete this entry from the table" means "go back to default", exactly the opposite. **The two must be distinguishable**,
otherwise the user cannot change back to the default. ⚠️ **No sanitizing and no validation here** (unrecognized ids and misspelled keybinding strings are stored and
retrieved as-is): the criteria (whether that keybinding is recognized) live in the frontend, and rewriting them here would sooner or later diverge; if a hand-written `settings.toml`
has a misspelled keybinding string, the frontend treats it as "no shortcut" and does not blow up — consistent with how other settings are treated.
⚠️ Use `BTreeMap` rather than `HashMap`: it is written to TOML, and **after sorting by key name** the bytes are the same on every save,
so a user diffing it won't see the whole screen jumping around.

---

### 5.6g The three "file tree" cells of `[files]`: one sort enum + two switches that **sat there for four days**

**Added 2026-09-28** (`src-tauri/src/settings/files.rs::TreeSort`, `FileFilter`,
`Settings::files.{tree_sort, tree_filter, show_hidden}`）。

| Field | Values | Text in the interface | Default |
|---|---|---|---|
| `tree_sort` | `"name"` / `"modified"` / `"created"` | By name (A→Z) / most recently modified first / most recently created first | `"name"` |
| `tree_filter` | `"supported"` / `"all"` | Only supported files / show all files | `"supported"` |
| `show_hidden` | `true` / `false` | Show hidden files | `false` |

⚠️ **Only "by name" is ascending**; both time levels are **newest at the top**: what users want to see is "the few files I just modified",
and ascending by time would require clicking to the other end of the list. This trade-off is written in the doc comment on the three enum levels; before changing it, think carefully whether it is
the two levels each going their own way.

⚠️ **Directories always come before files**, in all three tiers: the tree is read by indentation and hierarchy, so mixing directories in with files sorted by time
reads as a pile of lines you don't know whether to expand.

⚠️ **`"created"` falls back to the modification time when the creation time is unavailable** (`meta.created()` errors out outright on some filesystems,
ext4 needs statx to have btime), **not "sort to the end"**: sorting to the end manifests as "this batch of files doesn't participate in sorting",
which looks like sorting is broken. A directory is sorted by its **own** modification time (adding/removing files inside it updates it), not by "the newest
one inside it"—the latter requires recursing down, and expanding one level means reading the entire subtree.

⚠️ **`tree_filter` and `show_hidden` are two independent toggles**: the default tier `"supported"` keeps `.env`
and other non-Markdown files out, so "reveal hidden files only" shows `.github` without `.env`—
this is not a bug, it's each toggle minding its own business (one test in `commands/workspace.rs` pins this down).

⚠️ **`.git` and `node_modules` are always skipped, regardless of `show_hidden`**. This rule and the two toggles above **must
be written separately** (the two checks were originally adjacent): if combined, revealing hidden files would also surface `node_modules`.

⚠️ **`tree_filter` and `show_hidden` have been sitting in the settings UI since 2026-09-24, yet before 2026-09-28
they had no consumer at all**—the two checks in `commands/workspace.rs::read_dir_sorted` are **hardcoded**
(anything starting with a dot is always skipped, only markdown is listed), so toggling them did nothing and reported nothing. This batch is about **adding
consumers for old fields**, the same kind of debt as the smart punctuation in §5.6d.

⚠️ **The setting is not read from these two toggles**: `nota_workspace_tree` takes a `TreeOptions` (three toggles optional, each falling back
to `[files]`), i.e. **the setting travels with the request**. The reason relates to the "change memory first, then write to disk" rule: the tree request the user fires right after
switching the dropdown to "by modification time" may well arrive **before** the setting reaches the host; the symptom is
"toggled it, nothing happened, then it fixed itself after a while". The full trade-off is written in the file header of `src/ui/tree-options.ts` and item 85 of `docs/07`.

### 5.6j Recoverable drafts: `data_dir()/drafts/`

Drafts are not part of `settings.toml`, nor are they written into the user document directory. Each document gets, at creation time,
a `draft_id` that is not shown to the user and is stable across processes; dirty body text is written, 1.5 seconds after typing stops or after 5 seconds of continuous input,
as a standalone JSON recovery copy, preserving the original path, title, encoding, line endings and time.

Three boundaries:

1. **Recovery does not modify the source file**: if the original path still exists, open that file first, then put the draft body into the editor and keep
`dirty`; if the original path is missing or unreadable, create an unnamed dirty tab. The source file is written only when the user saves again.
2. **Explicit discard really deletes**: saving, reloading from disk, or deleting the file cleans up the draft; "discard and close" and
"quit without saving" also clean up the corresponding copy. Abnormal exit, crash, or cancelling the window-close flow keeps it.
3. **A bad copy does not drag down valid copies**: each file is validated on read, bad JSON is skipped; at most 100 copies are kept,
and each write first writes a temp file in the same directory and then replaces.

The entry point is "Settings → Files → Save & Recovery → Recover Drafts". Recovery lists unopened copies and, after confirmation,
reattaches them all to tabs; the list is sorted by update time descending, and copies already recovered into the current tab are not listed again.

## 6. `Capability`: What plugins can request

Defined in `src-tauri/src/plugin/manifest.rs`. The manifest contains **strings**, which are parsed into enums;
**unknown capabilities error out rather than being ignored**—silently ignoring them becomes a silent degradation where "the plugin author thinks they requested it, but actually didn't".

| String in manifest | Enum variant | What it means |
|---|---|---|
| `document.read` | `DocumentRead` | Read the current document: `nota.document.get_text / get_path / get_title / get_revision / is_dirty` |
| `document.write` | `DocumentWrite` | Modify the current document. `set_text` / `append_text` check read-only mode and an optional expected revision, update the mirror, and emit `replace-all`; `insert_at_cursor` emits an insertion intent without modifying the mirror |
| `fs.read` | `FsRead` | Read files **inside the workspace** (anything outside is rejected) |
| `fs.write` | `FsWrite` | Write files **inside the workspace** |
| `process.git` | `ProcessGit` | Spawn a subprocess to run `git`. ⚠️ **Only the git command is allowed**, not a general subprocess |
| `process.devserver` | `ProcessDevServer` | Start the manifest-declared local development server through `nota.devserver`. |
| `system.exec` | `SystemExec` | Run only `git`, `pandoc`, or `slidev` through `nota.process.run`, with bounded arguments, a timeout, output limits, and a canonical workspace cwd fence. |
| `network.http` | `NetworkHttp` | Install `nota.http`. Requests are HTTPS-only by default. Plain HTTP requires the separate top-level manifest field `allowInsecureHttp = true`. |
| `ui.notify` | `UiNotify` | `nota.ui.notify` → emits `nota:notify` events (⚠️ the **only one of the three `nota.ui` that pushes events**) |
| `ui.panel` | `UiPanel` | `nota.ui.register_panel` → **writes to the registry, does not push events** (BUG-13). The frontend calls `nota_plugin_panels` to pull |
| `ui.menu` | `UiMenu` | `nota.ui.register_menu` → same as above, lands in `nota_menus`, pulled by `nota_plugin_menus` |
| `settings.own` | `SettingsOwn` | Read and write the plugin's own settings section. ⚠️ **Not yet implemented on the host side**: likewise a "not yet implemented" table (docs/07 item 13) |
| `data.own` | `DataOwn` | Existing file-oriented per-plugin data directory (`nota.data`). |
| `state` | `State` | Install `nota.storage`, a bounded atomic JSON key-value store owned by this extension. |
| `mcp.client` | `McpClient` | Install the outgoing localhost-only MCP client (`nota.mcp`). It does not reopen Nota's removed public MCP server. |

The shape of what is allowed is **"install tables per capability, no empty shells"** (the iron rule of `lua/api/mod.rs`):

- Did not request `document.read`/`document.write` → `nota.document` is entirely `nil`;
- Requested read only → `nota.document` has **no** `set_text` slot, so it can't write and can't get around it;
- ⚠️ `insert_at_cursor` is on the **write** side, so a plugin that only requests `document.read` **cannot emit edit intents**; `get_selection` is on the **read** side, so a plugin that only requests `document.write` **cannot see the selection** (the quick-reference table in `docs/13` §15 follows the same rule);
- Did not request `process.git` → `nota.git` is `nil`.

**Why not install a table that reports "no permission" only at call time**: that both prevents plugin authors from discovering problems during development (failing only at call time)
and degrades "permission" into a runtime declaration rather than a structural constraint.

The only items always available and requiring no capability are these (they touch neither documents nor disk; they are for the plugin to talk to itself
and to the host): the three identity items `version` / `api_version` / `plugin_id`, plus four tables
`log` / `command` / `event` / `diff` (the last one was added 2026-09-24 and is a **pure function**:
text in, text out, see `docs/13` §11).

⚠️ **Request only the capabilities you actually use**. Requesting unused capabilities expands the attack surface without buying any functionality—
`plugins/git/plugin.toml` doesn't even request `fs.write` (it lets git modify the workspace itself),
`plugins/ai/plugin.toml`'s `network.http` / `settings.own` have both **already been implemented** since 2026-09-24,
so requesting them is useful (the earlier note saying "requested but the host hasn't implemented it yet" no longer holds).

---

## 7. `PluginMeta` / `Manifest` and validation rules

### 7.1 `PluginMeta` (the `[plugin]` section of the manifest)

| Field | Type | Required | Default | Validation |
|---|---|---|---|---|
| `id` | `String` | ✅ | — | Non-empty; **only lowercase letters, digits, `.`, `-`, `_` allowed** |
| `name` | `String` | ✅ | — | Human-readable name, not validated |
| `version` | `String` | | `"0.0.0"` | The plugin's own version, **does not represent the ABI** |
| `api` | `PluginApiVersion` | ✅ | — | Same major as the host; plugin minor must not exceed the host minor |
| `entry` | `String` | | `"main.lua"` | Must not contain `..`, must not be an absolute path |
| `description` | `String` | | `""` | |
| `authors` | `Vec<String>` | | `[]` | |
| `license` | `String` | | `""` | |
| `capabilities` | `Vec<String>` | | `[]` | Each is checked against `Capability::parse`; **empty = pure declarative plugin** (only contributes menus/panels, touches neither documents nor disk) |

Missing required fields = TOML parse failure → `NotaError::Manifest`.
⚠️ **The `name` / `description` fields can be overridden by the plugin's language table** (**reserved keys**, two of them since 2026-09-27): the two same-named entries in `lang/<tag>.toml` respectively override the manifest values (`lua/api/i18n.rs`'s `语言包::名字` / `语言包::描述`, applied at the two places where `plugin/mod.rs` concatenates `PluginInfo`). ⚠️ **The primary language is English** (user decided 2026-09-27: "English is the primary language, Chinese is the translation pack")—so these two lines in the manifest are written in English, and Chinese moves into `lang/zh-CN.toml`. ⚠️ **`id` is not overridable**: it is the identity, and signatures, the trust table, and settings sections are all indexed by it (§7.3 first rule). The rule is in `docs/11` §2.4 ②.

### 7.2 `Manifest`: A parsed and validated manifest

| Field | Type | Description |
|---|---|---|
| `meta` | `PluginMeta` | Kept as-is (the frontend `PluginInfo.capabilities` uses exactly these **raw strings** from `meta.capabilities`) |
| `dir` | `PathBuf` | Plugin root directory (where `plugin.toml` lives) |
| `capabilities` | `Vec<Capability>` | The parsed and **deduplicated** capability table |

`entry_path()` = `dir.join(meta.entry)`; `has(cap)` is the only query entry point.

### 7.3 Three validation rules and what they block

| Rule | Attack/incident blocked |
|---|---|
| **id character set**: `[a-z0-9.\-_]`, non-empty | Channel names and dependency references must be constructible; uppercase/spaces/Chinese are illegal in event names (see §7.5) |
| **`api` exact match** | Old plugins silently getting something else on a new host. See §8 |
| **`entry` must not escape the plugin directory**: containing `..` or an absolute path is rejected | The manifest is **bundled with the plugin**, so `entry = "../../../etc/passwd"` must be blocked at the door |

⚠️ All three are in `Manifest::from_meta()` and are enforced **at load time**; they are not re-checked after the plugin is running.

### 7.4 `find_manifests()`: Recognizes two shapes

- `<dir>/plugin.toml` — if found, **only that one is recognized**, no further scanning;
- Otherwise scan `<dir>/*/plugin.toml` (one level per subdirectory), and sort the results.

The second exists to save writing an extra directory level during development.

### 7.5 `channel_id()`: id → event channel name

```rust
pub fn channel_id(id: &str) -> String
```

Rule: **any character not in `[A-Za-z0-9_-]` is replaced with `-`**.

**Why it's needed**: Tauri's **event names only allow alphanumerics and `-` `/` `:` `_`**, while manifest ids
allow dots (the reverse-domain style like `nota.git` is the mainstream convention). The symptom of missing this step is: the plugin loads "successfully",
but **only on the first `emit` does it throw** `only alphanumeric, '-', '/', ':', '_' permitted for event
names`——静态看代码完全看不出来（`docs/07` BUG-3).

The full shape of the event is `plugin:<channel_id>:<名字>`: the
`nota.event.emit("git:status", …)` in `plugins/git/main.lua` is emitted from `nota.git`, and the actual channel is
`plugin:nota-git:git:status` (a colon in the name is legal—Tauri allows `:`).

⚠️ **Normalization has a cost**: `.` and `-` are the same character in channel names, so `nota.git` and `nota-git`
these two **both legal** ids occupy the same channel. If events collide, you can't tell who sent them, so
`PluginHost::discover()` directly **marks the later one as a load failure** (`LuaPlugin::rejected`),
making the failure explicit rather than letting them silently mix together.

⚠️ **`_` is not among the replaced characters** (`channel_id("a_b-c") == "a_b-c"`, pinned by a test case in `manifest.rs`).
✅ Corrected 2026-09-25: the collision comment in `plugin/mod.rs` **no longer states it incorrectly**—it now explicitly says
"only illegal characters of the `.` kind are replaced; `-` and `_` are kept as-is", and leaves a note: "an earlier error message said '`.` and `_` are both written as `-`', which was wrong and was fixed on 2026-09-22 after checking the test cases".
Whether the BUG-3 entry in `docs/07` still keeps the old wording is subject to that entry's current state.

---

### 7.6 Install ledger and trust table (two `.toml`, both under `config`)

The plugin area has **two** bookkeeping files, with different shapes and answering different questions—don't mix them up:

| File | Question answered | Code |
|---|---|---|
| `plugins.toml` | **On this machine**: which plugins are enabled, and what signature verification found when they were installed | `plugin/installed.rs::Installed` |
| `trusted-keys.toml` | TOFU trust store for signing keys | `plugin/trust.rs::TrustStore` |

#### ① `plugins.toml`

```toml
[plugins."nota.git"]
enabled = true
signature = "verified"          # verified / unknown / unsigned
key_id = "a1b2c3d4e5f60718"
public_key = "…base64…"         # 签名者的公钥，给「信任」按钮用
```

⚠️ **Only records "decisions the user has made".** Plugins not appearing in the file use
the default value from `Installed::没记过时开不开()`—so this file is small, readable, and
**deleting it is equivalent to a factory reset** (this is intentional, written in `docs/11` §1.6).

⚠️ **The default value differs between the two builds, and this is intentional**:

- **Debug build**: not recorded = **enabled**. During development, saving the modified Lua should show the effect immediately, without first having to
enable it once in the panel; a newly added plugin in the repo should also appear in the UI directly.
- **Release build**: not recorded = **disabled**. This only means the default for "discovered but not enabled by the user";
**starting 2026-10-11, release installers ship no plugins** (`bundle.resources = {}`), so after a clean install
the extensions page has no official plugins to begin with, and users install from `.nota-plugin`. In development mode, four official plugins are still discovered from the sibling
`Nota-plugins` repo, and are enabled by default.

⚠️ `signature` is `Option<Signature>`: **old records lacking this field = `None`**,
**not `Unsigned`**—the latter would falsely claim "it was verified back then, and it was unsigned". This field
is `skip_serializing_if`, so if it doesn't appear in the file, it was never recorded.

⚠️ **`public_key` is also stored**, even though the fingerprint is in the adjacent field. The fingerprint is
the first 8 bytes of `sha256(公钥)`, **which cannot be reversed**, and the public key is kept so that the "Trust" button can be clicked **after the fact**—
once installed, the original package file is no longer at hand (the signature block is also not left in the install directory; `包::从文件们` strips it),
and trusting a key requires **the public key itself**.

⚠️ The three fields are **written together** (the `来路` structure), not persisted in three separate writes: they are "three sides of the same thing,"
and splitting them into three writes would create an intermediate state where "the conclusion is recorded but the fingerprint is not yet recorded."

#### ② `trusted-keys.toml`

```toml
[keys.a1b2c3d4e5f60718]
name = "某某"
public_key = "…base64…"
added_at = "2026-09-25"
```

The shape is `[keys.<指纹>]`: **the fingerprint is the key**, so "do I trust this key" is a single hash lookup.
`name` is **for human eyes only** and is a user-editable local signer label. New trust records start with an empty name rather than copying the extension name; trust is **judged by fingerprint**. The Trust management UI exposes Rename and does not display `added_at`.

⚠️ `added_at` **is today in UTC, not today on the local machine** (`package.rs::今天`).
UTC is used to **avoid pulling in `chrono` and avoid touching `unsafe`** (reading the local timezone requires `localtime_r`):
a "for human eyes only" column is not worth those two. The cost is that for users in UTC+8, between local midnight and 8 a.m.,
when a key is trusted, it will be recorded here as the previous day — the UI no longer displays it, and signature verification does not read it.
📌 This column **was an empty string until 2026-09-25** (`String::new()`), because the host had no
time source at the time; it is filled in now, see the record for the `docs/07` round.

⚠️ **There is no "trust any signature" tier, and one must not be added.** Of the three outcomes, only
"signed but verification fails" is a hard rejection (`Err`, see the paragraph above §7.6①); the other two are installed as usual,
just labeled truthfully. The purpose of the trust store is to make the "verified" label meaningful,
not to serve as a "do not install" gate.

⚠️ **The fingerprint is computed** (`公钥指纹(public_key)`); the `key_id` in the package is only
"for human convenience" — during signature verification the public key is used to **recompute it and compare**; if they do not match, it is rejected. Otherwise, changing a
`key_id` would allow impersonating a key that someone else already trusts.

⚠️ A broken trust store is treated as empty (`TrustStore::from_text` uses `unwrap_or_default`).
Likewise, if `plugins.toml` cannot be read, treat it as never recorded — this degradation is safe (falls back to the default value based on the build profile).

⚠️ The trust store starts empty. Installation packages and distribution profiles
cannot seed it. Settings -> Extensions -> Trust management lists the local
entries and can forget an individual signer; adjacent installed extensions then
show "Unknown signer" again without being uninstalled.

---

## 8. `NOTA_PLUGIN_API_VERSION`

```rust
pub const NOTA_PLUGIN_API_VERSION: PluginApiVersion = PluginApiVersion::new(2, 8);
pub const NOTA_PLUGIN_API_INTRODUCED_VERSION: &str = "0.19.3-beta";
```

The current version is `v2.8`. Plugins must use the same major version and may
request an older or equal minor version. Legacy integer `api = 2` is read as
`v2.0`.

### When to bump the version number

| Change | Bump the number? | Why |
|---|---|---|
| **Adding** backward-compatible members to the `nota.*` table | **Minor** | Old plugins still run; plugins that opt into the new surface can require the newer minor |
| **Renaming** a `nota.*` member, or **changing its semantics** | **Yes** | Old plugins would silently get something else |
| Adding or removing values in `capabilities` and making them affect admission | **Yes** | The admission surface has changed |

⚠️ This **does not conflict with the rule in `AGENTS.md` §0.5 that "there is no need to stay compatible with old interfaces before committing to GitHub"**:
The reason `api` is an exact match rather than `>=` is that the host and built-in plugins are **always built in the same batch**,
and `>=` would only cause "a plugin author to believe there is a new version they have never seen." Once the number changes,
the built-in plugins change their numbers in the same batch, **with no migration action**.

---

## 9. Constant tables

### 9.1 Frontend constants

| Constant | Value | Where | Description |
|---|---|---|---|
| `SYNC_DEBOUNCE_MS` | `300` / `1000` | `src/ui/EditorPane.tsx` | Debounce interval for pushing text from frontend to backend; 300ms for ordinary documents, 1000ms for large files over 200,000 characters |
| toast lifetime (non-error) | `3200` ms | `src/ui/useToasts.ts::toast` | Auto-dismiss. ⚠️ If the caller passes `ttlMs = 0`, it **does not auto-dismiss** (see §3 for that branch) |
| toast lifetime (error) | `8000` ms | Same as above | Errors stay longer — users most likely need to finish reading before deciding what to do |
| File tree request depth | `1` | `App.tsx::refreshTree` / `openFolder` | `api.workspace.tree(undefined, 1)`: **list only one level in this round** |
| `save` dialog filter | `md`, `markdown`, `mdx` | `ui/useDocuments.ts::saveDoc` | |
| `open` dialog filter | `MARKDOWN后缀` (`md`, `markdown`, `mdown`, `mkd`, `mdx`, `txt`) | `ui/useDocuments.ts::openViaDialog` | ⚠️ **No longer hand-copied as of 2026-09-28**: directly expand the single `editor/file-kind.ts` table |
| File filter for the "Insert Image" dialog | `png`, `jpg`, `jpeg`, `gif`, `webp`, `svg`, `bmp`, `avif` | `ui/ImageDialog.tsx` | This and the host's "recognized suffixes" table are **two hand-copied constants**; adding a format requires changing both — see §9.6 |

### 9.6 Constants related to image insertion (added 2026-09-26)

All in `src-tauri/src/image/`, **the only copy**:

| Item | Value | Where | Description |
|---|---|---|---|
| Recognized image suffixes | `png` / `jpg` / `jpeg` / `gif` / `webp` / `svg` / `bmp` / `avif` (**8 kinds**, lowercase without dot) | `image.rs::认得的后缀` | Unrecognized suffixes are always **treated as unrecognized**: the network address path appends a `.png`, and the local file path writes the original suffix |
| Filename length limit | `80` **characters** (not bytes) | `image/target.rs::名字上限` | Too long triggers `ENAMETOOLONG`, and that error is meaningless to users; each Chinese character counts as one |
| Download size limit | `16 MiB` | `image/plan.rs::下载上限` | Both the network address path and the clipboard fallback path are governed by it |
| Download timeout | `30` seconds | `image/plan.rs::下载超时` | ⚠️ **This is the maximum duration of the entire command**, so `nota_image_place` must be an async command (`docs/06` §3.1) |
| Data limit for clipboard/pasted data | `16 MiB` (same order of magnitude as the item above, but **a different constant**) | `commands/image.rs::粘贴上限` | base64 over IPC is easier to lose control of than over the network; if exceeded, report an error and ask the user to save it as a file first |
| Retry limit on name conflict | `1000` times (`-1`, `-2` ... `-999`, and if that still fails, use the name `-999`) | `image/target.rs::定名` | Files with the same content are **reused directly**, not written a second time |
| Default name for clipboard images | `image-<内容摘要前 8 位>.png` | `image/target.rs::内容短名` | Uses a digest instead of a timestamp so that **the same image always gets the same name** (pasting twice yields only one address and one file) |
| Lexical criterion for "is this a network address" | **Prefix only**: `http://` or `https://` (case-insensitive); everything else counts as local — `data:` / `file:` / `C:\…` / `./x.png` all take the local branch | `image/address.rs::是网络地址` | ⚠️ It is a **prefix** check, not "parse out the scheme": `data:` is deliberately not recognized (such addresses have no "origin" and no copy to write) |
| Character set to escape | space / `"` / `<` / `>` / `` ` `` **一律转**；`?` `#` **只在本地时转**；`%` **只在本地、且后面不是两位十六进制时转**（`%20` 已经是编码结果，再转一次就毁了） | `image/address.rs::escape address ` | ⚠️ 由 `escape_url` 那个开关决定**要不要调它**；`?` `#` They are split into local/network because in network addresses they are **delimiters**, while in filenames they are **ordinary characters** |

⚠️ **`取网络字节` is the only place in this repository that "actively fetches things from the internet"** (`image/plan.rs`,
`lua/api/http.rs` is only called by plugins), and several of its policies are **deliberately different** from elsewhere; read its comments before changing it:
**(a)** It **allows `http://`** — image addresses in documents are written by users themselves, and many old images on the web are plaintext;
**(b)** It follows at most **5** redirects, and the timeout is **global** (`timeout_global`, not just the handshake);
**(c)** It sends only `User-Agent`, **no authentication headers**; **(d)** When receiving bytes it uses `limit(下载上限)`
— **if exceeded, report an error, do not truncate** (writing half an image to disk is worse than nothing: it looks like an image, and you only find out it is broken when you open it).

### 9.2 Host event name table

`events` of `src/bridge/ipc-events.ts` is the **only** source of names; hardcoded strings are not allowed elsewhere:

| Key | String | Who emits | Does the frontend listen? |
|---|---|---|---|
| `events.notify` | `nota:notify` | `nota.ui.notify`（`lua/api/ui.rs`） | ✅ `App.tsx` → toast |
| `events.documentChanged` | `nota:document-changed` | Retained legacy event name; no current producer | Legacy compatibility constant only |
| `events.documentEdit` | `nota:document-edit` | `nota.document.set_text` / `append_text` (`replace-all`), `insert_at_cursor`, and MCP writes | ✅ `ui/useAppEvents.ts` → `replaceAllFromHost` or `insertAtCursorPlace`, each a real editor transaction |
| `events.themesChanged` | `nota:themes-changed` | `theme_watch.rs` after a debounced user-theme change | ✅ UI style, active document CSS and document-theme inventory reload from disk |

⚠️ The row above is **not an "occurrence-type" event** — it is an **intent** ("please change this for me").
⚠️ It **may be dropped**: if the editor is not attached, or the user has already switched away from the document when the message arrives,
the intent becomes void (the host has not changed anything, and reporting an error is useless). Every other entry in the table is "already happened";
dropping one means a fact is truly lost — **these two categories cannot be handled by the same rule** (`docs/05` §5.2b).

⚠️ **The table should contain only "occurrence-type" events** (2026-09-22). There used to be
`events.pluginPanel` / `events.pluginMenu` as well, deleted together with BUG-13 —
panels and menus are **declarations (state)**, fetched via `api.plugin.panels()` / `menus()` **pull**.
For the criterion and rationale, see `docs/05` §5.3.

The channel for plugin-defined events is `plugin:<channel_id>:<name>` (§7.5). `PluginEventBus` also carries host events such as `host:document-opened`, `host:document-activated`, `host:document-closed`, `host:workspace-changed`, `host:settings-changed`, and `host:read-only-changed`.
⚠️ That channel **is the right answer for "occurrence-type" data**, but the frontend does not yet have a subscriber (`docs/07` item 17).

### 9.3 Claimed Markdown suffixes (`is_markdown()`)

`src-tauri/src/commands/workspace.rs`：

| Suffix | Case |
|---|---|
| `.md` | Insensitive (compared after `name.to_lowercase()`) |
| `.markdown` | Same as above |
| `.mdown` | Same as above |
| `.mkd` | Same as above |
| `.mdx` | Same as above |
| `.txt` | Same as above |

⚠️ **The `open` table has been consistent with this table since 2026-09-28** (expands `MARKDOWN后缀`, no longer hand-copied).
The `save` table **is still narrower** (`md`/`markdown`/`mdx`, written in `ui/useDocuments.ts::saveDoc`) —
⚠️ This is **intentional**; the two answer different questions: `open` asks "which files are mine to read," while `save` asks
"what should I write new files as." The filter item is only the dialog's default filter; users can still type other suffixes manually, so it is not a critical flaw.

⚠️ The file tree **lists only Markdown** (that is the policy). Three other categories are **skipped entirely**:
names starting with a dot (metadata such as `.git` / `.obsidian`), `node_modules`, and **symlinks themselves**
(following them could escape the workspace, or form cycles that exhaust memory). Sorting puts directories first and files after,
each compared by name case-insensitively.

### 9.4 Directories and file locations

| Path | Content | Algorithm |
|---|---|---|
| `$XDG_CONFIG_HOME/nota/settings.toml` | User settings | `paths::settings_file()` |
| `$XDG_DATA_HOME/nota/session.toml` | **Session sidecar** (2026-09-27): `open` / `active` / `recent` / `[scroll]` / **`workspace`** (the fifth item, added on the evening of 2026-09-27) — which documents were open last time, which one was in the foreground, which were recently opened, where each was scrolled to, and the last folder. ⚠️ **Put in `data`, not `config`**: the criterion is the one at the top of `paths.rs` (`config` is for "things the user should be able to edit directly with an editor"), and this one is **state at viewing time**; ⚠️ It is also **not merged into `settings.toml`** (that one is a scalar table, while this one is a string of paths that keep changing as documents are opened and closed — different shape and lifecycle — the same reason `plugins.toml` was split out). ⚠️ **The only consequence of deleting it is "the memory is gone"**: tabs are not restored, recent files become empty, scroll positions return to the top, and **not a single byte of document body is affected** | `paths::session_file()` |
| `$XDG_DATA_HOME/nota/plugins/` | User-installed plugins (**override built-in ones with the same name**) | `paths::user_plugins_dir()` |
| `plugins/` in the resource directory; debug builds additionally add `plugins/` at the repository root | Built-in plugins | `paths::builtin_plugins_dirs()` |
| `$XDG_CONFIG_HOME/nota/themes/document/<id>/theme.css` | **User document theme packages**. `themes/document` is created automatically at app startup; the document theme entry opens only here | `paths::user_themes_dir()` |
| `$XDG_CONFIG_HOME/nota/themes/document/<collection>/.nota-themes.json` | **Typora native theme collection**. Multiple root CSS files, `@import`, fonts, and images are stored as-is inside the collection directory; the manifest registers only theme id, display name, and entry CSS | `theme_import::typora` |
| `$XDG_CONFIG_HOME/nota/themes/ui/<id>/theme.css` | **User interface theme packages**. `themes/ui` is created automatically at app startup; the interface theme entry on the appearance page opens only here | `paths::user_ui_styles_dir()` |
| `$XDG_CONFIG_HOME/nota/plugins.toml` | **Plugin ledger**: which plugins are enabled, and what signature verification found when they were originally installed (see §7.6). ⚠️ **Deleting it = factory reset** (this is intentional). ⚠️ Separate from `settings.toml` into two files: that one is a **scalar table**, while this one is an **id list**; different shape and lifecycle | `paths::plugin_state_file()` |
| `$XDG_CONFIG_HOME/nota/image-upload.toml` | **Image host upload configuration** (2026-09-26, second batch): address / method / field name / request headers / which field to take from the response / content type / field name for network images / master switch. ⚠️ **Plaintext, file `0600`, directory `0700`** (created by `OpenOptions::mode`, not "create then chmod") — the "request headers" column holds `Authorization: Bearer …`. ⚠️ **Why it is not merged into `settings.toml`**: that one uses bare `fs::write` and permissions follow umask (usually 0644), while users will sync it, back it up, and paste it to others when troubleshooting. ⚠️ **This is not "secure storage," only "not visible to other users on the same machine"** — anyone who can read the user's home directory can read it (same meaning as the `plugin-settings/` sentence). ⚠️ **No provider is preset** | `paths::image_upload_file()` |
| `$XDG_CONFIG_HOME/nota/trusted-keys.toml` | **Table of trusted signing public keys** (TOFU, modeled on SSH's `known_hosts`). See §7.6. ⚠️ It contains only **public keys** — the signing private key is never on this machine, so leaking it poses no risk; **tampering** does | `paths::trusted_keys_file()` |
| `<插件目录>/lang/<tag>.toml` | **The plugin's own text table** (2026-09-25): the key is the **original sentence** the author wrote in `main.lua`, and the value is the translation for that language. ⚠️ The path is assembled by the **host** using the plugin's own directory (the plugin supplies only keys, see §5.1b and `lua/api/i18n.rs`); ⚠️ Declaring a language but **not providing this file** is not an error — everything under that language falls back to the original text (`ok` looks only at the manifest, not at files) | Placed by the plugin author in the plugin directory |
| `$XDG_CONFIG_HOME/nota/plugin-settings/<安全文件名(id)>.toml` | **The plugin's own settings** (`nota.settings`). One file per plugin, **plaintext**, file `0600`, directory `0700`. ⚠️ The filename is **normalized**: the plugin id comes from the plugin manifest (that is, a file bundled with the plugin), so this is a **security boundary** — without it, `nota.settings.set` would be arbitrary path writes, see `paths::安全文件名` and `docs/13` §10. ⚠️⚠️ **As of 2026-10-04 this file has two writers**: the plugin itself (`nota.settings.set`) and the **host UI** (on the "Settings → Extensions" page, the fields the plugin declares in the manifest with `[[settings]]` → `nota_plugin_setting_set`). Both writers share **the same in-process table**, so "the UI just wrote it, and the plugin immediately `get`" reads the new value; the three disciplines (lock ordering / do not persist if the value is unchanged / key validation remains the only gate) are in `docs/13` §10.1, and the declaration method is in `docs/11` §2.5 | `paths::plugin_settings_file()` 📌 **2026-10-10: the controls on that page increased from one kind to three** (`range` / `text` / `toggle`), so what lies in this file is **three kinds of TOML scalars**: numbers are `20000`, text is `"https://…"`, switches are `true` — **no longer uniformly strings** (the `"1"` / `"0"` that the AI plugin used to write itself are still recognized, see the `util.read_setting` paragraph). ⚠️ If the user manually changes it to another shape, it is **treated as never set** (falls back to the default), with no error and no blank screen |

⚠️ **`安全文件名` pins only three outcomes**: contains no path separator, is not an empty name, is not a name consisting only of dots
(`..` points to the parent directory). ⚠️ It **does not guarantee "there is no `..` inside"** — `nota/../../etc/passwd`
will be normalized to `nota_.._.._etc_passwd`, and those two dots are then just ordinary characters.
The full rationale for the criterion is written on the two test cases in `paths.rs` (`docs/06` §6.1);
**read those two before changing this function**; looking only at "there is still `..`" easily leads to misjudging it as an omission.

⚠️ **That `0600` is applied "at creation time"** (`OpenOptions::mode`), **not "write first, then chmod"** —
the latter has a window in between during which any process can read the plaintext secret just written. The directory's `0700`
is instead "tightened afterward" (`set_permissions`), and **failure to tighten does not count as a save failure**:
directory permissions are hardening, not correctness. See `lua/api/settings.rs::写` / `收紧目录权限`.

⚠️ **There is only this one theme directory.** Before 2026-09-23, two external editor theme directories were also scanned
(themes installed by the external editors themselves, read-only), and they were **deleted** together with `paths::theme_dirs()` —
on 2026-09-23 the user set two rules: "do not bundle external editor themes, it would infringe copyright" and "do not support external editor themes for now,"
and that entire version was scrapped.

⚠️ **It is also normal for the directory to contain no files at all** (the three built-in sets are compiled into the binary via `include_str!`,
so the menu is not empty), and `discover()` still returns those six entries, not an empty table and not an error.
⚠️ Only the `.css` suffix is considered; other suffixes are ignored entirely; the shape of the filename (that is, the id) is
validated by `themes.rs::check_id` — **only ASCII letters, digits, and `-` `_` are allowed**, because the path is assembled from it.

App name constant: `pub const APP_DIR: &str = "nota";`

### 9.5 Other cross-boundary constants

| Item | Value | Where |
|---|---|---|
| App ID | `io.github.nota.Nota` | `src-tauri/tauri.conf.json` |
| Version | `0.1.0` | **Three places**: `src-tauri/Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json` (the third is the easiest to miss) |
| Initial window size | `1100 × 760`, minimum `560 × 400` | `tauri.conf.json` |
| CSP | Written only in `tauri.conf.json`'s `app.security.csp` | ⚠️ **Do not** add a CSP meta to `windows/index.html`; the two policies would take effect simultaneously and conflict |
| Body width CSS variable | `--content-width` (**written only when "limit body width" is enabled**; overridden at 1200) | `EditorPane` inline style → `editor.css`'s `.ProseMirror > *:not(hr)` (fallback `none` = full width). ⚠️ As of 2026-10-09, **not writing this variable is the norm**, so that rule should be read as `var(--content-width, none)` |

---

## 10. Cross-language shape correspondence (changing one side requires changing the other)

`src/bridge/types.ts` (before 2026-09-26 these types were at the top of `ipc.ts`; that day `ipc.ts`
grew to 1035 lines and broke through the hard limit, so the whole block of types was moved out; in `ipc.ts` one line `export * from "./types"`
left not a single reference point changed) and the Rust-side structs are a **hand-copied correspondence**,
`invoke` itself is `any`. ⚠️ When the two sides disagree, `invoke` **does not report an error**; it only returns an object
missing fields, and then throws an exception on some `.map`.

| Rust | TypeScript | Notes |
|---|---|---|
| `document::DocId` | `export type DocId = number;` | The new type serializes to a bare number |
| `document::Document` | `export interface Document` | `path: Option<PathBuf>` → `path: string \| null` |
| `workspace::TreeNode` | `export interface TreeNode` | `path` is **relative to the workspace root, separated by `/`**; `children: Option<Vec<_>>` → `TreeNode[] \| null` |
| `settings::Settings` | `export interface Settings` | Enum field → string union type (§5.3) |
| `settings::UiStyle` / `UiMode` / `ViewMode` | `export type UiStyle` / `UiMode` / `ViewMode` | kebab-case strings. ⚠️ `ViewMode` **is not an appearance axis**; see §5.2 |
| `plugin::PluginInfo` | `export interface PluginInfo` | `state` is a `"loaded" \| "failed" \| "disabled"` string; `origin` is `"builtin" \| "user"`; `signature` is `"verified" \| "unknown" \| "unsigned"` or `null` (⚠️ `null` has two meanings: **built-in plugin**, or an old record predating this mechanism); `key_id` / `error` are `Option<String>` → `string \| null`; `removable` is `bool` |
| `plugin::信任记录` | `export interface 信任记录` | The return of `nota_plugin_trust_list`: `{key_id, name}`. ⚠️ The name is only **for humans to read**; trust is judged by **fingerprint** |
| `plugin::PluginPanel` | `export interface PluginPanel` | Panels declared by the plugin (the return of `nota_plugin_panels`). `icon` is `Option<String>` → `string \| null`; `location` is a **plain string**, not a union type—see below |
| `plugin::PluginMenuItem` | `export interface PluginMenuItem` | Menu items declared by the plugin (the return of `nota_plugin_menus`). `accelerator` is the same as above |
| `error::NotaError` | `string` | Custom `Serialize`: **serialized directly into the Chinese sentence from Display**, so the frontend `catch (e) => toast(String(e))` can use it |
| `AppState::settings_problem` | `string \| null` | The return of `nota_settings_problem`. ⚠️ `Option<String>` → `string \| null`, **an empty string and `null` are not the same thing**: what is checked here is `null` |
| `settings::image::InsertImageAction` | `export type InsertImageAction` | Five-level kebab-case strings (`none` / `copy-to-current-dir` / `copy-to-assets` / `copy-to-doc-assets` / `copy-to-custom`). ⚠️ **Those two spellings in old settings files are still valid today**; `settings/image.rs` has a test case pinning this down |
| `commands::image::图片来源` | `export type ImageSourceArg` | The input parameter of `nota_image_place`. ⚠️ **It is an enum of `tag = "kind"`** (`rename_all = "kebab-case"`); the three `kind` are `path` / `url` / `base64` (the `base64` one also carries an optional `ext`). ⚠️ It is **not** `image::来源`—that is a host-internal domain object (three Chinese variants `本地文件` / `网络地址` / `剪贴板`, **with no serde derive**), and the command layer is responsible for translating |
| `commands::image::落地结果` | `export interface ImagePlaced` | The return of `nota_image_place`: `{src, savedTo, did, action}`. ⚠️ **It is not done with just one `rename_all`**: each of the three fields has its own `#[serde(rename)]` (the Chinese variant names matching `rename_all` is only **coincidental**); renaming a field requires changing each place one by one |
| `image::做了` | `export type ImageDid` | `"kept" \| "copied" \| "downloaded" \| "written" \| "existing"`, the five values are each **`rename` one by one** (the enum variants are in Chinese). ⚠️ **Only facts here; sentences are assembled in the frontend** (the host does not decide for the UI what language to use or how to phrase it)—so when the two sides disagree, the symptom is not an error but **a missing explanation in the UI** |
| `image::做了` | `export type ImageDid` | `"kept" \| "copied" \| "downloaded" \| "written" \| "existing"`. ⚠️ **Only facts here; sentences are assembled in the frontend** (the host does not decide for the UI what language to use or how to phrase it)—so when the two sides disagree, the symptom is not an error but **a missing explanation in the UI** |

⚠️ The `{source}` (`std::io::Error`) in `NotaError::Read` / `Write` **is not displayed directly**:
Pass through `error.rs::io_message()`, which handles `NotFound` / `PermissionDenied` / `InvalidData` /
`IsADirectory` / `AlreadyExists` / `StorageFull` are translated into Chinese, and **unseen kinds are passed through as-is**
(although that English sentence is awkward, it says exactly what is wrong; replacing it with a generic "failed to read file" would be throwing away the clue).
The cause was that when opening a non-UTF-8 file, the UI popped up "stream did not contain valid UTF-8".
📌 **2026-11-01**: `Document` adds the `encoding` attribute; opening/reloading first checks the BOM, then recognizes valid
UTF-8, and finally probes with `chardetng`; saving writes back using the encoding recorded in the document. GBK / GB2312, Big5,
Shift_JIS, UTF-16, etc. are no longer forcibly treated as UTF-8; the encoding name is also shown in the status bar statistics hint.

The frontend also has two payload types (`NotifyPayload` / `DocumentChangedPayload`) that do
**not** correspond one-to-one with the above—they correspond to the object assembled on the fly from `serde_json::json!` in the event (`PluginInfo`
that `state` field is the same: on the Rust side it is `String`, and `ipc.ts` narrows it to three literals).
**Changing an event field requires changing both sides at the same time**, and this kind of inconsistency **will not be reported by any layer**.

⚠️ There used to be two more, `PluginPanelPayload` / `PluginMenuPayload`, which were removed along with BUG-13.
**Declaration-type types have corresponding structs on the Rust side** (`plugin::PluginPanel` / `PluginMenuItem`,
`Serialize` derive), and consistency between the two sides is guaranteed by serde—this is exactly one hidden risk that was fixed along with the switch to "pull".

---


## 11. Known defects and easy pitfalls

The numbers below are only used to distinguish entries within this table; **per-item status and scheduling are always governed by `docs/07-feature-status.md`
** (the "docs/07 item N / BUG-N" appearing in code comments uses that document's numbering and is not renumbered here).

⚠️ **7 of the 8 items below have already been fixed** (rows retained, conclusions rewritten—the numbers are valid within this table,
but **cross-document references always use `docs/07`'s BUG-N / item N**). ⚠️ This number **must be changed together with the items**:
earlier it said 4, and after item 5 was settled on 2026-09-23 it became 5; on 2026-09-25 item 4 (autosave)
was settled, and **for the first time the true value matched this number**—before that it had actually been overcounting by one all along (at the time ✅ four rows, ⬜ two rows).
**This number itself is unreliable; rely on the per-row content.**

| # | Symptom | Cause | Impact |
|---|---|---|---|
| 1 | ~~The backend copy of the active document may be inconsistent with the frontend~~ **✅ Fixed (BUG-6)** | Originally `api.doc.setActive` **was never called**. Now `App.tsx` has an effect watching `activeId` that calls it, and `open` / `new` / `close` several paths together cover it | Impact at the time: plugins read the **backend active** document, so after the user clicked another tab a plugin might read the wrong document. It no longer diverges now |
| 2 | ~~When a plugin modified a **non-active** document, the change would be lost~~ **✅ Fixed (backlog item 33)** | Originally the handler of `nota:document-changed` saw `p.id !== activeId` and **discarded it directly**. Now the non-active one goes through `refreshDocs()` to bring the state in line | Impact at the time: the next debounced sync would push the old text back to the backend, overwriting the plugin's change |
| 3 | ~~**`parseMarkdown()` has no call site**~~ **✅ Settled (2026-10-04, `docs/07` item 31)** | `create.ts` exported it, yet there was no call site anywhere in the repo. **The disposition was to delete it**, not to add a call site: `replaceAll` internally goes through the same parser (remark is lenient and does not throw), so "manually parse once first and then throw the result away" changes observable behavior by not a single byte | Impact at the time: no actual impact (which is exactly why it hung around for so long)—"a string with broken syntax can only be found by the naked eye" is the nature of remark, not something this uncalled function could cure. The original wording was retired together with the function, and the reason is written in the comment at the deletion site of `create.ts` |
| 4 | ~~`autosave_seconds` is a dead setting~~ **✅ Fixed (`docs/07` item 20, 2026-09-25)** | Originally the field could be stored and read, **but no code read it**. Now the consumers are `ui/useAutosave.ts` (N seconds after stopping typing) and `ui/useDocuments.ts`'s `切换文档` (save before switching pages) | Impact at the time: changing it had no effect whatsoever. 📌 **2026-11-01**: "Restore unsaved drafts" and "Clear history file records" have also been wired up, and the file page no longer leaves grayed-out buttons that say they are unimplemented |
| 5 | ~~All three appearance axes had only a setting and CSS~~ **✅ Settled (2026-09-23)** | All three axes now have entry points: `document_theme` goes through the menu bar "Theme", `ui_style` / `ui_mode` go through Preferences → Appearance (`docs/07` items 10/11 done). The caller of `api.settings.set` is `updateSettings` | Impact at the time: light/dark and UI style could only be changed by hand-editing `settings.toml` and restarting |
| 6 | ~~The unsubscribe function returned by `applyTheme()` was discarded~~ **✅ Fixed (BUG-7)** | It now reads `if (settings) return applyTheme(settings);`—**the unsubscribe function is handed over** | Impact at the time: on `ui_mode = "auto"`, every change to `settings` would **attach another** `prefers-color-scheme` listener, and the old listener's closure held the old settings. ⚠️ This is **no longer merely theoretical**: theme switching changes `settings`, so that situation can now actually happen |
| 7 | ~~The six smart-punctuation fields in `[markdown]` are dead settings~~ **✅ Fixed (`docs/07` item 72, 2026-09-27)** | Originally the six fields could be stored and read, and the UI had a whole group of controls, **but there was not a single consumer in the whole repo** (`grep` checked: only `settings/markdown.rs`'s fields, `bridge/types.ts`'s types, `MarkdownPane.tsx`'s controls and copy). Now the consumer is `src/editor/smart-punctuation.ts`, entering the `.use()` chain through the `标点` cell of `create-types.ts` | Impact at the time: the user set "Mode" to "convert on input" and turned all switches on, **yet not a single `--` typed would change**. ⚠️ **The `unicode_punctuation` in the same group still has no consumer to this day** (it governs the **parsing** side, which is not the same as the **input** side wired up that day), so this item **does not count as fully cleared**—the remaining gap is in `docs/10` §11.2 |
| 8 | ~~`emoji_autocomplete` in `[editor]` is a dead setting~~ **✅ Fixed (`docs/07` item 73, 2026-09-27)** | Originally the field could be stored and read, the "Editor" page of the settings had a switch, **but there was not a single consumer in the whole repo** (`grep` checked: only `settings/editor.rs`'s field and test cases, `bridge/types.ts`'s type, `settings/panes/EditorPane.tsx`'s switch). Now the consumer is `src/editor/emoji.ts`, entering the `.use()` chain through the `emoji` cell of `create-types.ts` (`App.tsx` → `ui/EditorPane.tsx` passed all the way down). ⚠️ **One field governs two things** (shortcode replacement + completion panel); splitting it into two switches would turn "leave my typing alone" into "turn one off and the other still pops up" | Impact at the time: the user turned "Emoji completion" off (or on), **and nothing changed on either side of the editor**—nothing could be typed at the start of `:`. ⚠️ In that group on the same page **several are still not wired up** (line break / matching brackets / matching Markdown characters / block source / copy whole line / typewriter); the gap is in the "Editor" row of `docs/10` §11.2 |

## Developer input playback

An authenticated `input.play` request contains an ordered `actions` array and
an optional default text interval. Each action has a `type` and type-specific
fields. The backend limits a request to 10,000 actions, 1,000,000 UTF-8 text
bytes and 15 minutes; the frontend validates the detailed action shape. A new
request cancels the previous playback in the same Nota window. Playback does
not create persistent state and does not write a recording.

An authenticated `input.record.start` request returns a recording session id.
The WebView records trusted text, IME commits, special keys, shortcuts and
pauses, while ignoring synthetic playback events. `input.record.stop` returns a
script with the same `actions` shape as playback plus recording metadata;
`input.record.cancel` discards it. A window permits one active recording.

## 0.22.0-unstable settings additions

| Field | Type | Default | Meaning |
|---|---|---|---|
| `editor.knuth_plass` | `boolean` | `true` | Enables decoration-only Knuth-Plass line breaking for WYSIWYG paragraphs. Missing fields in older settings files backfill to `true`. |
| `general.recording_assistant` | `boolean` | `false` | Adds Start/Stop Input Recording and Export Input Recording commands in Developer Mode. It is inert unless `debug_mode` is also enabled. |

The existing `appearance.settings_window_style` value is exposed again in
Appearance as full window, embedded card or separate window. Changes take effect
the next time Preferences opens.
