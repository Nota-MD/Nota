# 08 · Development Guide: How to Add Something

> Last synced: 2026-11-14
>
> This document is not about "what the code looks like" (that is `docs/02-modules.md`), but about **"to add something,
> which files need to change"**. Every entry is **checklist-style**: just follow it line by line to completion.
>
> Structure: first two general rules (§1), then five sections by "what to add". **Read `docs/07` before adding anything**—
> the thing you want to add may already be numbered in the backlog, possibly with premises already thought through.

---

## 1. Two General Rules (read this section first; they govern all changes)

### 1.1 Per-file line limit: hard line 1000, target ≤800 (2026-09-29)

**No `.rs` / `.ts` / `.tsx` / `.lua` file may exceed 1000 lines.** If exceeded, **split in place**—
not "split later when there is time", and not "add an exception". The standard matches `AGENTS.md` §0.6.

⚠️ **Added 2026-09-29**: 1000 is the **hard line**, while the **normal upper limit is 800** (the new ruler given by the user that day; see the table below).

#### Check scope

| | Scope |
|---|---|
| **Suffixes covered by the rule itself** | `.rs` / `.ts` / `.tsx` / `.lua` (`AGENTS.md` §0.6) |
| **Directories the rule looks at** | `src-tauri/src/**` (backend), `src/**` (frontend), `plugins/**` (plugins) |
| **Additionally scanned by the script** | `tools/**`, with extra suffixes **`.css` / `.sh`** (`tools/doc-sync-check.sh:117-119`) |

⚠️ The **difference between the two is intentional**: the script additionally scans `.css` and `.sh` to catch one extra category;
whereas `.css` has **no logic to split along**; when it truly reaches 1000 lines, it is **split by responsibility into files**,
not cut in half (`docs/09` §4 has a dedicated standard for `src/styles/app.css`;
`sidebar.css` / `bars.css` / `editor.css` were all split according to that standard).

#### When to act (ruler changed 2026-09-29)

| Line count | What to do |
|---|---|
| ≤ 800 | Target range; no action needed |
| **> 800** | **Time to split**—the script will WARN at this point (⚠️ **from 2026-09-29 the WARN line drops from 900 to 800**!) |
| ≥ 1000 | Script FAILs; **must split in place** |

⚠️ **Why the ruler changed**: the user's exact words on 2026-09-29: "**Don't make every code file 1000 lines, like 998 lines; be more lenient.
For example, 300, 500, 800 like that. Split by function.**"—the old 900 line let files like "998 lines" pass green all the way until the day before FAIL,
while 800 is the normal upper limit he wanted. ⚠️ **The FAIL line stays at 1000 for now** (move to 900 after clearing those 20),
the rationale and the list of those 20 are in `docs/09` §4 and `docs/07` item 89.

#### How to split when over

**Split along responsibilities, do not cut in half by line count.** Cutting in half yields two files of 500 lines each
where neither can say what it is responsible for. Criterion: **can the new file be described in one sentence what it is responsible for**
(just like every line in the "code map" in `AGENTS.md` §2). If you cannot say it clearly, you split wrong.

Places already split can serve as examples:

| Split method | Example |
|---|---|
| **Split by "command domain"** | `document.rs` / `workspace.rs` / `settings.rs` / `plugin.rs` under `commands/`—each file corresponds to one class of commands |
| **Split by "capability"** | `document.rs` / `fs.rs` / `git.rs` / `ui.rs` under `lua/api/`—each file is one sub-table of `nota.*` |
| **Move pure logic out of the Tauri-dependent shell** | `derive_title()` in `document/mod.rs`, `resolve_in()` in `fs.rs`—only after moving out can it be **tested**, see §1.2 |

⚠️ When splitting, **do not scatter the semantics of `NotaError`**—errors go through the unified type (`error.rs`),
files split out still use `use crate::error::Result`; do not invent separate error types.

#### Current values (verify once after changes)

**No files over the limit, but thirteen have entered the soft-limit WARN zone** (📌 **current count as of 2026-10-07**,
`find src-tauri/src src plugins tools tests -type f \( -name '*.ts' -o … \) | xargs wc -l | sort -rn`）：

| File | Lines | Note |
|---|---|---|
| `src/App.tsx` | **999** | ⚠️⚠️ **1 line from the hard line**—**split first** before touching it; the seam is in the `src/App.tsx` line in `docs/09` §2 |
| `src/editor/math-view.ts` | 958 | The formula block; what can be moved are **the panel and hover-preview cells** (`docs/09` §4, 2026-10-04 entry) |
| `tools/menu-harness/main.tsx` | 949 | Menu visual-inspection tooling, not product code |
| `src/editor/emoji.ts` | 924 | The sheer size of the 503-entry shortcode table |
| `src/ui/panel-nodes.ts` | 908 | |
| `src/editor/inline-marks.ts` | 901 | |
| `plugins/stats/main.lua` | 902 | |
| `tools/doc-sync-check.sh` | 916 | ⚠️ **The gate itself is on the list**; it did not exempt itself (grew from the `PAIRS` lines added 2026-10-07) |
| ~~`tools/stats-state-test.lua`~~ | —— | ⚠️ Moved to the plugin repository on 2026-10-09 (`Nota-plugins/tools/`); no longer listed in this table |
| `src/bridge/types.ts` | 877 | |
| `src/bridge/ipc.ts` | 868 | |
| `src/ui/PanelBody.tsx` | 849 | |

⚠️ The previous version of this cell was **six files as of 2026-09-26** (the largest then, `plugins/git/main.lua`, **999**—it was
already split on 2026-09-29; ten style and Rust files were cleared in the same batch, see `docs/09` §4); 📌 **2026-10-07 (item 89)** cleared three more source files
plus one test: `src/editor/create.ts` 1006 → **502** · `src/editor/source.ts` 1048 → **637** ·
`src/ui/EditorPane.tsx` 1171 → **800** · `tests/math-view.test.ts` 1024 → **584**。

⚠️ **The numbers in this section used to be hand-copied, and they rotted as soon as copied** (a check on 2026-09-23 caught 13 stale line numbers,
and this section itself stayed at "app.css 827 / App.tsx 396" for a long time, while App.tsx was already 900+).
So **do not trust the numbers here**; count them fresh before acting: `bash tools/doc-sync-check.sh` ① reports the current values.

### 1.2 Documentation must be updated in the same batch (this is part of the definition of done)

**Not a suggestion.** Changing code without changing docs = **not done**. Which documents must change, see
the mapping table in `docs/09-doc-sync-policy.md` §2; before committing, run:

```sh
bash tools/doc-sync-check.sh
```

It checks **eight things** (line limit, doc freshness, reference existence, backlog number existence, source file registration,
UI sans-serif, built-in UI style id consistency across three copies, stylesheet parseability)—**the per-item criteria are governed by `docs/09` §3**,
not copied here, to avoid drift between two places.
⚠️ It is **heuristic** and cannot catch semantic errors—see `docs/09` §5. ⚠️ **The converse is also true**:
it is heuristic, so "all green" does not equal "correct". Item ⑧ is a lesson bought with pain—on the day `theme.css` was split into four,
①~⑦ were all green, yet the app's **entire stylesheet did not take effect** (a comment was missing its opening marker, and PostCSS rejected the whole file).
**After splitting/changing stylesheets, actually open a window once**, see `docs/06` §5.26.

Two other disciplines directly related to "adding something":

1. **Public function signatures are governed by `docs/02-modules.md`**; if documentation and code disagree,
**the code prevails and the documentation must be corrected immediately** (`AGENTS.md` §0.4).
2. **Do not write security boundaries inside `HostContext`.** It requires a real `AppHandle`, which cannot be constructed,
so the part written inside **can never be tested**. To write a boundary, write it as a pure function and unit-test it—
`resolve_in()` in `fs.rs` and `挑工作目录()` in `git.rs` both do this (`AGENTS.md` §4).

### 1.3 Style: expository writing, not an essay

**This governs Chinese documentation and user-facing copy**: text displayed in the UI, `docs/`, `AGENTS.md`.
New or rewritten code comments use concise English; legacy Chinese comments migrate gradually as the related code changes.
Three kinds of readers—people who use this software, people who will change this code later, people who review this repository—read in the same tone.

**Goal**: expository writing. State facts, give reasons, provide concrete examples. Detail may vary; tone must not.
(The user's standard set on 2026-09-25: "change to an expository academic tone that is not devoid of interest"—**not** compressing into dry
one-liners, but removing the tone and keeping the content.)

**Five categories of writing to delete** (check each one; these five cover the vast majority of cases):

| Category | Example |
|---|---|
| Metaphors, witticisms | "not even close", "wasted effort", "don't let users get lost" |
| Second person, commanding the reader | "you would think", "don't merge", "please note" |
| First person, self-reference | "we only do two levels", "this repo absolutely never does" |
| Emotional words, exclamations | "precisely", "unfortunately", "luckily", "regrettably" |
| Using other software as a reference frame | "not equivalent to some editor", "some editor defaults to…" |

The fifth category deserves separate mention: **Nota's behavior is determined by its own trade-offs, not defined by "how another software does it".**
When explaining differences, directly state how Nota does it and why, without citing the other party.
Since 2026-09-25 this repository no longer has benchmarking-style documents or comments (`docs/10` has been neutrally rewritten).

**Four categories to keep** (deleting them too is another kind of error):

- **Warnings starting with `⚠️`**—they mark "something will go wrong here"; they are structure, not decoration.
- **Concrete examples and numbers**—`$5 和 $6` will be treated as a formula, code blocks default to 4-space indent,
reading speed 382 is a common value for Chinese. These are the source of "interest", not colloquialism.
- **Reasons for trade-offs**—why it is off by default, why two settings are not merged, why that button is gray.
- **Counterexamples and boundaries**—"a switch that does nothing when toggled is worse than not having the switch".

**Two examples** (former = actual old text, latter = after revision):

UI description:

> **Former**: None of the three levels will go back and change characters already in the document……"Convert on input" changes **the characters you are currently typing** (like input-method autocorrect). "Open an old file and secretly replace all `--` in it on save" is something this repo absolutely never does.
>
> **Latter**: None of the three levels modifies characters already present in the document; the difference is only when conversion occurs……"Convert on input" acts only on characters currently being typed, equivalent to input-method autocorrect. Opening an old file and rewriting all `--` in it on save is outside the implementation scope.

Code comment:

> **Former**: ⚠️ The bubble is **absolutely positioned**, and the content area is `overflow-y: auto`—the part beyond the content area will be **clipped**. So which side it grows on is **case-dependent**……growing left **will clip half a character** (caught by visual inspection on 2026-09-24; several characters on the left of the bubble were missing a corner).
>
> **Latter**: ⚠️ The bubble is absolutely positioned; the content area `overflow-y: auto` clips out-of-bounds parts, so the expansion direction has two cases……expanding leftward at the right end of the left column exceeds the content area boundary and clips the first character (found by visual inspection on 2026-09-24).

**How to check** (heuristic; cannot catch semantics, see `docs/09` §5):

```sh
grep -rnE '我们|咱们|本仓|你会|请在|记住|八竿子|白费|恰恰|偏偏|好在|可惜|其实|说白了' \
  src src-tauri/src docs AGENTS.md
```

The fifth category has no corresponding mechanical grep—it falls on specific sentences rather than particular words, so it can only be read sentence by sentence.

---

## 2. Adding a Backend Command

### Special case: privileged developer bridge

Host Control commands live in `src-tauri/src/commands/dev_bridge.rs` and the
HTTP protocol in `src-tauri/src/dev_bridge.rs`. They are not ordinary UI
commands:

- Never start the listener from frontend state alone. Require both
  `debug_mode` and `dev_bridge_enabled` in `AppState`.
- Keep the password hash out of `settings.toml`.
- Preserve loopback-only binding for the default whitelist.
- Require JSON content type, a valid Host header and a live bearer session.
- Add the method to `Nota-devkit/docs/PROTOCOL.md` in the same change.
- Add a focused unit test for each pure security predicate. Do not use the
  full browser E2E suite for a bridge-only change unless WebView behavior
  actually changed.

**Three steps, none may be skipped.** Below, the existing `nota_doc_has_unsaved` is walked through as a complete example
(it has all three steps and is the shortest working sample).

### Step 1 · Rust side: write the command function + register

**① Add a function in the `src-tauri/src/commands/<域>.rs` of the corresponding domain.** When a new domain file is needed,
first add a line `pub mod <域>;` in `commands/mod.rs` (that file **only** has `pub mod` declarations,
`docs/09` §2.1 says the same).

```rust
// src-tauri/src/commands/document.rs:88 —— 完整样例
/// 有没有未保存的改动。退出前前端拿它决定要不要弹框。
#[tauri::command]
pub fn nota_doc_has_unsaved(state: State<'_, AppState>) -> Result<bool> {
    let docs = state.documents.lock().unwrap();
    ...
}
```

⚠️ **The command layer has only three responsibilities**: acquire locks, call the lower layer, convert errors into human-readable messages
(`commands/mod.rs:3-5`). **Business logic must not be written here**—command functions should be short enough to read at a glance.

Three hard constraints:

| Constraint | Why |
|---|---|
| **Naming always uses the `nota_` prefix** | `commands/mod.rs:7`: so that in frontend code you can tell at a glance which are cross-process calls and which are local functions |
| **Errors return `Result<T, NotaError>`** | `NotaError` defines a custom `Serialize`, converted to String over IPC (`error.rs:65-69`). The frontend only needs `catch (e) => toast(String(e))` |
| **Lock order `plugins → documents → settings`, reverse not allowed** | `state.rs:3-14`. Before acquiring multiple locks, determine which layer you are at. **Do not hold locks across `.await`** |

**② Add a line in the `generate_handler![…]` of `src-tauri/src/lib.rs`**
(the macro's parameter list is the registry of all commands, inside `run()`, before `.on_menu_event`):

```rust
commands::document::nota_doc_has_unsaved,   // lib.rs:82
```

### Step 2 · Bridge side: add a method to `src/bridge/ipc.ts`

**`ipc.ts` is the only place where the frontend is allowed to directly `invoke`** (`AGENTS.md` §4).
Add a line in the corresponding group of the `api` object (`ipc.ts:66-114`):

```ts
hasUnsaved: () => invoke<boolean>("nota_doc_has_unsaved"),   // ipc.ts:79
```

⚠️ **Annotate the return type.** `invoke` itself is `any`; not annotating means throwing type safety away at the boundary
(`ipc.ts:5-7`). When a command returns a custom struct, **in the same batch** add `interface` at the top of `ipc.ts`
—if you change a Rust-side field but forget here, `invoke` **will not report an error**,
you will only get an object missing a field, and then an error is thrown at some `.map` (`ipc.ts:16-17`).

### Step 3 · Call side: use `api.*` in components

```ts
const dirty = await api.doc.hasUnsaved();
```

**Do not directly `invoke("nota_doc_has_unsaved")` in components**—command names are strings,
scattered across components, so changing one requires a repo-wide search.

### Wrap-up: update documentation in the same batch

Per the mapping in `docs/09` §2.1: `commands/*.rs` → **`docs/02`** (interface reference) +
**`docs/04`** (UI entry points and current state). If the new command **is wired to the UI**,
`docs/07` and `docs/10` must also change (`docs/09` §2.4).

---

## 3. Adding a Frontend Event

**Events have two ends**: the Rust side `emit` and the frontend `listen`. **Both must change**, otherwise the event is emitted
with no receiver, and ⚠️ **Tauri silently succeeds for channels with no listener**—there is not a trace in the logs.

### Step 1 · `emit` side (Rust)

```rust
use tauri::Emitter;
app.emit("nota:notify", serde_json::json!({
    "plugin": plugin_id,
    "message": msg,
    "level": normalise_level(level.as_deref()),
}))?;                                   // src-tauri/src/lua/api/ui.rs:28-37
```

Two rules:

| Rule | Basis |
|---|---|
| **Host events use the `nota:` prefix; plugin events use the `plugin:` prefix** | You can tell at a glance who emitted it, and they will not collide. The `plugin:` side is in `lua/api/mod.rs:156-158`; the `nota:` side is emitted by the host itself, with only two places left: `lua/api/ui.rs:42` (`nota:notify`) and `lua/api/document.rs:127` (`nota:document-changed`). ⚠️ There used to be `nota:plugin-panel` / `nota:plugin-menu`, removed with BUG-13—**declarations do not go through events** |
| ⚠️ **Event names may only contain alphanumerics and `-` `/` `:` `_`; dots are invalid** | A hard Tauri limitation. Plugin ids allow dots (`nota.git`), so **they must be normalized through `manifest::channel_id()`**—the symptom of missing this is "plugin loads successfully, and only the first `emit` throws `only alphanumeric, '-', '/', ':', '_' permitted`" (`AGENTS.md` §4b, `docs/07` BUG-3) |

### Step 2 · `listen` side (frontend)

**① Add the name to the `events` name table in `src/bridge/ipc.ts`** (`ipc.ts:199-202`):

```ts
export const events = {
  notify: "nota:notify",
  documentChanged: "nota:document-changed",
} as const;
```

⚠️ **Before acting, first classify: is this thing an "occurrence" or a "state"?**
This table **should only contain "occurrence-type" events**. Declarations (which panels exist, which menu items exist) go through
`api.plugin.panels()` / `menus()` **pull**, and writing them as events triggers BUG-13—
registration happens at plugin load time (startup phase), subscription happens after mount, **direct connection necessarily misses it, with no trace**
(Tauri's `emit` silently succeeds for channels with no listener; there is not even a trace in the logs).
The criterion and full reasoning are in `docs/05` §5.3 and `docs/07` BUG-13.

⚠️ Plugin channels (`plugin:<归一化 id>:<名字>`: the Git plugin's `git:status`, etc.)
**It is not in the table, and no one is listening**—that data is discarded as soon as it is sent out.
Adding it belongs to backlog **item 17** (that is **occurrence-type** data, the channel is correct, all that is missing is the subscriber side).

**② Subscribe in the event subscription effect of `App.tsx`** (`App.tsx:105-131`):

```ts
const subs = await Promise.all([
  on<NotifyPayload>(events.notify, (p) => toast(p.message, p.level)),
  ...
]);
if (alive) unlisteners.push(...subs);
else subs.forEach((u) => u());
return () => { alive = false; unlisteners.forEach((u) => u()); };
```

⚠️ **The unsubscribe function must be captured and must be called in cleanup.** The reason is: after several rounds of hot reload, the same event will have
several listeners, and one notification pops up several times (`ipc.ts:150-151`). Also, in this effect there is a
**known leak**—the unsubscribe function of `applyTheme` is simply discarded (`App.tsx:135` only calls it without receiving the return value),
registered as `docs/07` BUG-7. **Copy the way this effect is written; the BUG-7 style is the counterexample.**

**③ Add the payload type.** `ipc.ts` already has `NotifyPayload` / `DocumentChangedPayload`
two of them; add one for the new event following the same shape. (The original `PluginPanelPayload` / `PluginMenuPayload`
**have been deleted together with BUG-13**—those two are declaration-type and should not go through events.)

### ⚠️ Timing pitfall: events sent early have no one to receive them

The plugin is loaded in `setup()`, and at that moment **the frontend has not started yet**, `listen()` has not even been registered,
and Tauri's `emit` **silently succeeds** for channels with no listeners. The symptom is "the plugin menu is sometimes there and sometimes not"
(depending on the race between plugin loading and frontend startup), yet there is not a trace in the logs.

⚠️ **The way to fix it is not "bookkeeping + replay".** That scheme was written into two documents and later overturned
(BUG-13): it would give the panel list **two sources of truth** (the frontend's event ledger and the plugin's own registry),
and if a replay is missed once or the frontend is not idempotent, it silently diverges—**the same class of problem as the one it is meant to solve**.

**The correct solution is classification**: in `nota.ui.*`, **declaration-type** items (`register_panel` / `register_menu`)
**do not emit events at all**; they are written into the plugin's Lua registry, and after the frontend mounts it calls `nota_plugin_panels` /
`nota_plugin_menus` to **pull** once; only **occurrence-type** items (`notify`, the plugin's own
`plugin:<id>:<name>`) are pushed. **For the pushed kind, those sent early during startup will indeed be lost**.

`nota_frontend_ready` is therefore **kept but with a narrowed purpose**: it means "the WebView can receive events from this moment on".
The frontend shot has already been written as "to be sent" (`App.tsx:93`), **do not delete it**—
in the future, to add "buffer first, then resend after this shot", the frontend half lands here (`lib.rs`'s
`nota_frontend_ready`, `docs/07` item 16, the number is kept, the status is **voided**).

---

## 4. Adding a new setting item

### Step 1 · `src-tauri/src/settings/<页>.rs`: add the field + give it a default value

Setting items **are split into files by page in the UI** (split on 2026-09-24, one file per page, names correspond one-to-one).
Before adding a field, first answer "on which page of the preferences is this item drawn", then go into that file—
things that do not belong to any page (such as the shortcut key table) should not be a setting field.

| Page in the UI | File |
|---|---|
| File | `settings/files.rs` |
| Editor | `settings/editor.rs` |

| Image | `settings/image.rs` |
| Markdown | `settings/markdown.rs` |
| Export | `settings/export.rs` |
| Appearance | `settings/appearance.rs` |
| General | `settings/general.rs` |
| Document theme / Shortcuts | **No file**: the former writes the top-level legacy field `document_theme`, the latter is the keybinding table in `src/ui/commands.ts`—neither is a scalar switch |

⚠️ **None of the top-level legacy fields are moved.** In `settings/mod.rs`'s `Settings` there still remain
`ui_style` / `ui_mode` / `document_theme` / `autosave_seconds`, the batch of fields that existed before 2026-09-24;
they **stay at the top level**: moving them into the `[页名]` table would make the values in old settings files
**silently fall back to defaults**—the user had some item enabled, and after upgrading the setting is reset, while his `settings.toml`
has not changed a single character. **Only new fields go into the `[页名]` table**; the UI still draws legacy fields on their corresponding page.

Walk through "Auto-save when switching files" on the "File" page: it is in `settings/files.rs`,
so the field goes into `struct Files`, and the default value goes into `impl Default for Files`.

```rust
pub struct Files {
    ...
    pub autosave_on_switch: bool,
}

impl Default for Files {
    fn default() -> Self {
        Self { ..., autosave_on_switch: false }
    }
}
```

Both `Files` and `Settings` carry `#[serde(default)]`, so **new fields can read old files**
(when the `[files]` table lacks this item, the default value is taken)—this is intentional backward compatibility. But
**the new field must be added** in `Default::default()`, otherwise it reports a missing field at compile time.
These three (default value / on-disk name / default value filled in for old files) are in the tests at the end of each file in `settings/`
all have counterparts; when adding a field, copy one.

⚠️ **The storage format is the interface.** Field names are **snake_case written directly to disk** (`ui_font_size`,
`content_width`), while **enum values** are kebab-case (`ui_style = "macos"`,
determined by `#[serde(rename_all = "kebab-case")]` on the enum).
Renaming this field means changing the user's config file format—**every change must weigh the cost**.

⚠️ **The on-disk shape has two kinds; after changing, open `~/.config/nota/settings.toml` and take a look**:
new fields are in the `[页名]` table, legacy fields are at the top level. A real sample is in the `settings/mod.rs` file header.

### Step 2 · The frontend gets it: `ipc.ts`'s `Settings` interface

`src/bridge/ipc.ts`'s `interface Settings` is an interface that **corresponds one-to-one with the Rust side**;
**add fields in the same batch** (domain fields too: they hang under the `files` / `editor` … items in the interface,
and the shape follows the table structure on the Rust side).

⚠️ When the two sides are inconsistent, `invoke` does not report an error; you just get an object missing fields
(the comment at the top of `ipc.ts` is exactly about this).

### Step 3 · Make it actually useful: `applyTheme` / `theme.css`

**Only setting items that affect appearance go through this step.** The way to affect appearance is "setting item → attribute on `<html>`
→ CSS variable", landing in `src/styles/applyTheme.ts`:

```ts
// applyTheme() 里的 paint()，两条轴 + 一条变量都在这儿落
root.dataset.uiMode = resolveMode(settings.ui_mode);
root.style.setProperty("--ui-font-size", `${settings.ui_font_size}px`);
```

⚠️ **There are two kinds of landing spots; pick one first** (for the cost of picking wrong, see `docs/03` §5.2b):

| Your setting item is | Lands in | Example |
|---|---|---|
| **Discrete** (one of several levels) | `root.dataset.<某个>`, split into blocks in CSS by `[data-…]` | `ui_style` → 14 cells; `ui_mode` → `[data-ui-mode]` |
| **Continuous** (values that cannot be enumerated) | `root.style.setProperty("--x", …)` **inline** | "Theme color" `--accent` / `--accent-fg` (16 million colors, cannot be made into selector cells), `--ui-font-size` |

⚠️ **Inline has higher priority than any selector**—this is its power (one line overrides 14 cells), and also its trap:
**when switching levels, remember to use `removeProperty` to remove it**; writing without removing = the residue of the previous level forever covers the new one
(the `else` branch where `accentVars()` returns `null` in `applyTheme` is exactly for this). ⚠️ Inline
values **cannot rely on `getComputedStyle` to check back whether you wrote it**—CSS variables in the `[data-ui-mode]` section
are redeclared (redeclaration cuts off inheritance); to read the preview color you must explicitly rewrite it on the element,
which is exactly what `AppearancePane.tsx`'s `ModeSwatch` does.

Two disciplines:

| Discipline | Why |
|---|---|
| **`applyTheme` returns an unsubscribe function; the caller must receive it** | `ui_mode = "auto"` must change with the system; `applyTheme` has a `matchMedia` listener attached (the `(prefers-color-scheme: dark)` section). Not receiving the return value = listeners accumulate, which is BUG-7 |
| **Shape goes into `[data-ui-style]`, color goes into `[data-ui-mode]`, the two multiply** | The `theme.css` file header section. Writing color into the style section destroys that style's dark version |
| ⚠️ **Document theme variables must not be stuffed into `theme.css`** | `--find-hit` / `--find-current` (added on 2026-09-24 for search highlighting) are **shell** variables, **not** document theme ones—the highlight must cover the body text, and the suitable values of the two in dark mode differ greatly, so there are two separate variables instead of reusing `--accent` |
| ⚠️ **"Layout constants" are not governed by this set** | In `theme.css` there is also a group of size constants **that do not follow any setting item** (`--sidebar-width` / `--dock-width` / `--toolbar-height` / `--statusbar-height`). They **do not change with style and should not be touched by `applyTheme`**; they are hardcoded in `:root`. The record for adding them is in `docs/04` §3.1b, **not here** |
| ⚠️ **`--font-ui` must not contain serif** | The user's exact words on 2026-09-24: "Absolutely never use serif fonts as UI fonts." Item ⑥ of `tools/doc-sync-check.sh` checks this (including the one that detours through `var(--font-doc)`). The Chinese items **must be sans-serif**. ⚠️ The only exception is `--font-doc` itself—it is the **document** body font and may be serif, but only `editor.css`'s body text may reference it |
| ⚠️ **Before changing "the default cell", first confirm which one you are changing** | `ui_style = auto` lands on **adwaita** on this machine (`guessDesktop()` always returns an empty string), so "default look = adwaita + follow system". The 2026-09-24 "make it a bit lighter" changed exactly this cell (three light items + four dark items + five adwaita shape items), **without adding a new style**—if a style were added, people who already have `auto` stored would see no change. The item-by-item old value → new value is in `docs/04` §3.2b, and `theme.css` also keeps the original values in place |

### Step 4 · Is every place written: three documents + one command convention

| What to change | What to change |
|---|---|
| `docs/03-data-structures.md` | `Settings`'s field table |
| `docs/04-ui-map.md` | How the setting item is presented in the UI (✅ settings dialog done on 2026-09-23, the appearance cell is in §3.4) |
| `docs/10-feature-matrix.md` | If this item corresponds to a cell in the matrix, change the status cell together with the count in §1 |

(Mapping basis: `docs/09` §2.1's `settings/ → 03,04,10`.)

⚠️ **Saving uses "whole replacement"**: `nota_settings_set` receives the **entire `Settings`**
(implemented in `commands/settings.rs`), not a patch. So when the frontend changes one item it must pass back the **complete object**;
passing only the changed fields will restore the rest to defaults. When writing to disk fails, the backend rolls back memory,
to avoid the hardest-to-explain state of "the UI shows the new value, but it reverts after reopening".

---

## 5. Adding a new appearance style

⚠️ First distinguish four things (these four axes are **mutually independent**; the user explicitly requested this, and the convention is written in
the `settings/mod.rs` file header; for the data structure section see `docs/03` §5.2 / §5.2b):

| Axis | Field | What it governs |
|---|---|---|
| **UI style** | `ui_style` | **A whole design language**: control shapes, corner radii, spacing, motion, font stack. **Not a synonym for "theme"** |
| **Light/dark** | `ui_mode` | Light/dark. **Holds under any style** |
| **Theme color** | `appearance.accent` | **One accent color** (added 2026-09-26). Empty string = follow the current style's built-in factory color |
| **Document theme** | `document_theme` | Only governs the body text area, does not touch the shell at all |

⚠️ **The division of labor among the first three axes is "shape belongs to style, color belongs to the user"** (the user's exact words on 2026-09-26:
"This theme only contains the design style of one UI, such as the corner radius, and does not contain theme colors, so that users
can customize according to their own preferences"). In code this comes down to one sentence: **a style level should have its own default color scheme
(factory value), but it is only a default value, and the user can override it at any time**—`--accent` is overridden by the "theme color" axis
with an inline variable, which has higher priority than your 14 selector cells, so **you do not need to do anything for it when adding a style**.

### ⚠️ First ask: should this level be **made built-in**?

**Since 2026-09-26 users can add styles themselves**—put a
`<id>/theme.css` theme package into `~/.config/nota/themes/ui/` and there is one more level (same name overrides built-in), **without changing a single line of source code**. So:

| What you want | Which path to take |
|---|---|
| Just trying out a different color scheme / corner radius yourself | **Import level** ("§A" below). Write it, save, restart the app |
| To ship it to everyone with the app, and to have a proper Chinese name on the "Appearance" page | **Built-in level** (steps 1–4) |

⚠️ The **trade-off** between the two paths: the built-in level writes the two files `theme/shape.css` + `theme/color.css`
(axis one / axis two separated, so it automatically gets two of the 14 cells and is **orthogonal to `ui_mode`**);
the import level is the user writing a **complete** CSS themselves, **unrestricted in scope**, and can do things the built-in level cannot
(change the look of a specific component), at the cost that the file must manage both light and dark states itself, and no one tests it for them.

## §A · Import level: users add a level themselves

```text
~/.config/nota/themes/ui/<id>/theme.css  ← id 就是目录名，也是下拉里的取值
```

File format (**must** start selectors with the id, because **not a single byte is rewritten** on injection):

```css
/* ~/.config/nota/themes/ui/my-style/theme.css —— 重启应用后「外观」页多出一档 my-style */
[data-ui-style="my-style"] {
  --radius: 6px;
  --radius-sm: 4px;
  --radius-pill: 999px;
  --control-height: 30px;
  --toolbar-height: 36px;
}
[data-ui-style="my-style"][data-ui-mode="light"] { --bg: #ffffff; --fg: #111111; --accent: #0b6bcb; }
[data-ui-style="my-style"][data-ui-mode="dark"]  { --bg: #141414; --fg: #eeeeee; --accent: #4aa3ff; }
```

`--radius-pill` covers badges, chips and other semantic pills. A square
interface language sets it to `0`; CDE and Windows 10 do so. Component CSS
must use `--radius-sm`, `--radius`, `--radius-lg` or `--radius-pill` instead of
literal component radii. `0`, `1px` hairlines and `50%` circles are the only
literal exceptions. `npm run audit:ui-hardcode` enforces the component rule and
also reports literal colors and shadows for review.

### Theme resources: icons, fonts, and images are all declared in CSS

Since 2026-10-17, user themes no longer require resources to be placed in `<主题id>/icons/`. All relative `url()`
are based on **the directory where this CSS file is located**; you can freely create `assets/`, `fonts/`, `shared/`,
and multiple themes can share the same directory tree:

```css
[data-ui-style="my-style"] {
  --icon-nota-close-symbolic: url("../shared/icons/close.svg");
  --icon-nota-format-text-bold-symbolic: url("./assets/bold.svg");
  --font-ui: "My Theme UI", sans-serif;
}

@font-face {
  font-family: "My Theme UI";
  src: url("./fonts/theme.woff2");
  font-weight: 400;
}
```

The icon ID is the logical name of the `Icon` component (`data-icon`); the theme only declares
`--icon-<逻辑名>: url(...)`; icons not declared continue to use Nota's default image. The backend converts
relative resources within the `themes/ui/` or `themes/document/` root directory into data URIs, so it does not hit WebKit's
`asset:` font restriction. Sharing within the root via `../` is allowed; a resource that escapes the theme root, uses an absolute path, has an unknown extension,
exceeds 32 MiB individually, or exceeds 48 MiB in total will remain as-is (not take effect), and will not make the entire
theme fail.

📌 **Windows-authored relative paths are accepted**: `.svg` names may be percent-encoded (`space%20icon.svg`),
and backslashes in the CSS URL are normalized to `/` before lookup. This prevents one theme from partially losing its
icons only on Windows because the CSS was authored with Windows path separators or URL-escaped file names. Drive-qualified
and absolute paths remain forbidden, and the result is still canonicalized inside the theme root before reading.

Document themes also use the same set of relative `url()` rules within their own `themes/document/` root, suitable for placing
`@font-face`; but document themes still **cannot** override UI icons; UI resources belong to `themes/ui/`.

📌 **Since 2026-11-01 document themes are directly compatible with Typora layouts**: the Appearance page and the Document Theme page can choose to flatten
a Typora theme folder, a single CSS, or a ZIP with the same layout. The importer copies the CSS, `@import`, fonts, and
images as-is, and only writes the `.nota-themes.json` registration entry; it does not rewrite third-party CSS into Nota format.
Traditional Nota packages still use `themes/document/<id>/theme.css`. On load, `#write` / `html` /
`body` are mapped to `.editor-pane .editor-mount .ProseMirror`. Repeated
`#write` selectors preserve their specificity on one root instead of nesting
two copies. CodeMirror 5 theme containers and structural classes map to
CodeMirror 6; Typora TOC, language-picker, Alert, HTML-block, diagram and
footnote structures map to their Nota nodes. HTML export uses a separate
surface that applies `.typora-export` rules and the Typora variable bridge,
while the live editor ignores export-only rules. For the full specification see
`docs/reference/theme-package-spec.md` and `docs/reference/typora-theme-test-2026-11-01.md`.

⚠️ **There are only three rules**, all in the file header of `styles/ui-style.ts`:
① Selectors start with `[data-ui-style="<你的 id>"]` (**being unrestricted in scope is intentional**—what a UI style changes
is the entire shell; wrapping a `.editor-pane` prefix around it means the whole file does not take effect, and **no error is reported**);
② **Both light and dark states must be written** (the `data-ui-mode` section); if only one section is written, the other state falls back to `:root` defaults;
③ **A built-in level with the same name is overridden** (`adwaita.css` is exactly overriding the built-in adwaita)—the implementation is merely
document order: the injected `<style>` is appended to the end of `<head>`, and at equal specificity the latter wins.

📌 **2026-12-13 icon declarations survive oversized stylesheets**: `ui_styles::css_of`
copies every top-level `--icon-nota-*` and `--nota-source-*` declaration into a
leading `:root` rule before injecting the original CSS. The original scoped
declarations remain in place and still win when parsed. This prevents large
embedded font sheets from leaving a Windows theme with fallback interface icons
or source-marker icons.

⚠️ **If one rule has a syntax error, WebKit discards that rule itself;** we do not do a second error report** (no parsing means no validation).

### ⚠️ Contract: imported styles **only govern shape**; color is left to those two axes

On 2026-09-26 the user defined it as "this theme only contains the design style of one UI……and does not contain theme colors".
So when writing an import level, please follow this division of labor:

| What should be written into `<id>/theme.css` | What should not be written and is left to others |
|---|---|
| Corner radius (`--radius*`), spacing, control and toolbar heights, stroke width, motion duration curves, font stack | **Accent color**—the user will override it at any time with the "theme color" axis, and the value you wrote **will not remain at all** after that; to change the basic color scheme, use "light/dark" |

⚠️ **This is not a restriction, it is the difference between "whether writing it takes effect"**: `--accent` is written inline by `applyTheme` on
`<html>` (`style="--accent:#e95420"`), **inline > selector**, so once the user selects a custom
The theme color: that line in the imported profile can never win against `--accent` — **and there will be no indication whatsoever**.
`--accent-fg` (the foreground color layered on the accent color) works the same way: it isn't even stored; it is computed on the spot from the contrast ratio.

## §B · Built-in profiles

**Adding a built-in style** (for example, adding another `gnome` / `elementary`) requires changes in **four places** (steps 1–3 are code, step 4 is documentation), **plus two mechanical sync points** (the union type in `ipc.ts` and the style table in the UI — missing either one will not fail silently: one is a compile-time error, the other just means users cannot click it):

### Step 1 · `SUPPORTED_BUILTIN_IDS` of `src-tauri/src/ui_styles.rs`

There is no `UiStyle` enum; `ui_style` is an open `String` so users can
import themes. `ui_styles.rs::SUPPORTED_BUILTIN_IDS` is the authoritative list
of source-defined native styles (the other two copies are the selectors in
`theme/shape.css` and `STYLE_ORDER` in `AppearancePane.tsx`; doc-sync check ⑦
keeps them aligned). Each package compiles one entry into generated
`BUNDLED_UI_STYLES`, selected by target platform or a concrete profile style.

```rust
pub const SUPPORTED_BUILTIN_IDS: &[&str] = &["adwaita", "macos", "windows"];
```

Add an entry here and provide both light and dark color blocks in
`theme/color.css`, then map the platform/profile that should package it.
`auto` / `platform` are pseudo-values resolved to the compiled native style,
not entries in this list.
⚠️ **Before 2026-10-07, the example given here was `yaru-blue` and `yaru` sharing a shape** (the same language with a different accent color) —
that entry was deleted that day, but **the pattern itself is kept as an example**: when adding an entry of the "same language with a different accent color" kind, write the shape section as a grouped selector.

⚠️ **External styles that need to override cross-component structure** are provided by the user-interface style directory; theme-specific branches or static style entry points
must not be added to the main program. Theme files write component rules with the `[data-ui-style="<id>"]` prefix;
user styles are injected after the built-in styles, so they can override the appearance of modern controls. CDE is the
reference implementation of this approach: all of its rules, icons, fonts, and licenses are
self-contained within `src/styles/external-themes/cde/`.
Global scrollbar hover shadows are also overridden there: external styles that
own a complete scrollbar skin must explicitly replace the generic
`::-webkit-scrollbar:hover`, thumb and active rules instead of inheriting a
modern shadow on top of a beveled theme.

⚠️ **When adding a style, also ask "can `auto` detect it?"** Only add a row to the detection table in `applyTheme.ts` if it can be detected;
`ghub` / `windows10` are **deliberately undetectable** (GitHub does not say what desktop it is,
and the UA strings of Win10 and Win11 are the same `Windows NT 10.0`) — they can only be selected manually.

⚠️ **The cost of switching to `String`**: a misspelled id no longer has any compile-time or runtime interception; the frontend
`resolveStyle` **returns it as-is** (it does not fall back to the default profile, the same policy as `document_theme`), so
the shell falls back to the `:root` default style. The "Appearance" page supplements the id that is not in the list as a
`（找不到「…」）` option, so that "what is in effect is this thing, and it cannot be found" is visible. The full rationale is in
`settings/mod.rs::DEFAULT_UI_STYLE`。

⚠️ **CSS references in this file always use the file name + comment heading, never line numbers**: adding a section to it
shifts all subsequent line numbers. To reconcile, use `grep -n` to find the comment heading of that section.

⚠️⚠️ **2026-09-26: `theme.css` was split into four parts** (it was 1117 lines at the time, breaking the 1000-line hard limit).
**The name did not change**; `main.tsx` still imports `styles/theme.css`, but it now only contains `@import`:

| File | What is inside | Whether to touch it when adding a style |
|---|---|---|
| `styles/theme/base.css` | **Style-independent** quantities of `:root` + the common parts of the light and dark sections + the **default values** of the newly added three families of control quantities | ❌ Generally do not touch |
| `styles/theme/shape.css` | Axis one: **the shapes of the seven styles** | ✅ **Change this in step 2** |
| `styles/theme/color.css` | Axis one × axis two: **14 sections** of color blocks (including `--btn-*` / `--switch-*` / `--material-*`) | ✅ **Change this in step 3** (one section each for light and dark) |
| `styles/theme/extras.css` | Things variables cannot express: material `@supports`, animations, `prefers-*` | ❌ Basically do not touch (reason below) |

⚠️ **The order must not be changed**: `base` must come before `shape` (both selectors have specificity (0,1,0), and the later one wins),
and `extras` must come last. Swapping them will make the corner radii and control heights of all styles **silently fail** — not an error, just looking wrong.

### Step 2 · Add a style block in `src/styles/theme/shape.css`

```css
[data-ui-style="yaru"],
[data-ui-style="别的档"] {   /* 同一套语言换强调色 = 并列两个选择器，形状只写一份 */
  --radius-sm: 4px;
  --radius: 4px;
  --radius-lg: 6px;
  --control-height: 32px;
  --toolbar-height: 40px;
  --toolbar-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
  --btn-font-weight: 500;
  --switch-w: 42px; --switch-h: 22px; --switch-knob: 18px; --switch-travel: 18px;
}
```

⚠️ **Write only the shape, not the colors.** Colors are always supplied by the two sections in `[data-ui-mode]`
(`:root`, and the light section and dark section below it). If colors are written into the style section,
that style **cannot be paired with dark mode** — and "I want the macOS style + dark mode" is an inevitable requirement
(this rule is written in the header of `theme.css`).

⚠️ **The four switch numbers are calculated, do not make them up**: `行走 = 外壳宽 − 2×边框(各 1px) − 滑块直径 − 2×两端留白(各 2px)`,
the formula and default values are written together above `--switch-travel` in `base.css`.

**Styles with genuine color identity** (GitHub's cool gray-blue, Yaru's orange) do not make exceptions in these two sections;
instead, start a separate section with a **two-attribute** selector and write it into **`src/styles/theme/color.css`** (marked there
under the comment "Axis one × axis two: styles with genuine identity colors"), **one section each for light and dark**:

```css
[data-ui-style="adwaita"][data-ui-mode="light"] { --accent: #3584e4; --accent-fg: #fff; }
[data-ui-style="adwaita"][data-ui-mode="dark"]  { --accent: #78aeed; --accent-fg: #10131a; }
```

⚠️ **Two attributes are more specific than one, so it reliably overrides the two sections above**; `!important` is not needed.
⚠️ **The accent color must be given together with `--accent-fg` (the text on top of it)** — a light accent color with white text will be unreadable.
When adding a section, **state the reason in the CSS**; do not make exceptions silently.
⚠️ **`--accent` must pass contrast**: calculated together with `--accent-fg`, body text size must be ≥ 4.5:1.
This is a hard requirement; every entry in the table in `docs/04` §3.2c has been calculated; **if it does not match, change the color, do not change `--accent-fg` to make it fit**
(the two known exceptions, Adwaita and Yaru, are listed separately in `docs/04` §3.2c; they are **knowing violations**, and adding them requires justification).

⚠️ **Do not casually append another component selector to the end of `theme/extras.css`.** It contains only materials and
a few animations/`prefers-*` (see `docs/04` §3.2 for the rationale): the correct way to add a style is to provide variables, not selectors—
first ask "would this value still make sense if swapped to another style?"

### Step 2b · The three newly added control variable families (`--btn-*` / `--switch-*` / `--material-*`)

Added on 2026-09-26 so that each style tier can provide **its own button background/border** and **switch size**,
without modifying the shared generic variables used by the file tree, menus, and input fields. The **default values for the three families are written in `:root` of `base.css`**,
and are **byte-for-byte identical** to the hardcoded expressions before the change—so styles that don't provide values **remain completely unchanged**.

| Family | Who consumes it | Consequence of not providing a value |
|---|---|---|
| `--btn-bg` / `--btn-bg-hover` / `--btn-bg-active` / `--btn-border` | `.btn` of `styles/app.css` | Falls back to default (the original appearance). ⚠️ **Adwaita provides `transparent`**—its design spec requires normal buttons to be flat with no background |
| `--switch-w/h/knob/travel/on/off/knob-bg` | `.stg-switch` of `styles/settings.css` | Same as above, falls back to default (36×14, travel 16px). ⚠️ Only used by the settings page; **there are no switches in menus** |
| `--select-*` | The self-drawn dropdown of `styles/settings-controls.css` | Falls back to default control colors. ⚠️ Both the collapsed state and the expanded list from the portal **read** this variable group; do not write themes based on native `<option>` |
| `--material-bg` / `--material-blur` / `--material-saturate` | The `@supports` block of `theme/extras.css` (only four material styles are on the list) | Falls back to `var(--bg-raised)`, i.e., **no blur**—this is the actual observed behavior on this machine; see `docs/04` §3.2c for the rationale |

⚠️⚠️ **Do not copy the opacity values from the design specs for `--material-bg`**. Those six specs specify 0.90–0.98,
but **WebKitGTK on this machine silently ignores `backdrop-filter`** (measured: at 0.55, the text behind remains perfectly clear and readable),
so all values are raised to **0.97**; the blur radii from the specs are copied verbatim into `--material-blur` for storage,
so they can be used directly once blur actually takes effect. Measured data is in `docs/04` §3.2c.

### Step 3 · The detection table for `src/styles/applyTheme.ts`

At `ui_style === "auto"`, it guesses based on desktop environment variables (`XDG_CURRENT_DESKTOP` / `DESKTOP_SESSION`),
that table is in `detectStyle()` of `applyTheme.ts` (⚠️ references in this section **always use function names,
not line numbers**, for the same reason as the CSS above). **If a new style corresponds to a desktop, add a row here**;
styles that match neither (e.g., purely custom ones) don't need a row—they can only be selected manually.
⚠️ The return type of `detectStyle()` is `Exclude<UiStyle, "auto">`—**the compiler does not check** when adding a row,
it relies on that `if/else` chain to fall back and return `adwaita`, so **a clue that is written but incorrect won't cause an error—it simply never matches**.
`windows10` is currently the tier that is **deliberately excluded** (the rationale is in the comment block above the function).

### Step 4 · The Appearance section of `docs/04-ui-map.md`

That is the authoritative table for the three axes (and also the landing point for `theme.css → 04,08` in `docs/09` §2.2).

### ⚠️ One more mechanical sync: the union type in `ipc.ts`

`src/bridge/ipc.ts` has a hand-written union type of the same shape:

```ts
export type UiStyle =
  | "auto" | "adwaita" | "ghub" | "macos"
  | "plasma" | "windows" | "yaru";
```

**Without adding this, the frontend cannot construct `Settings` with the new value** (TS will report a type mismatch).
It has **no auto-generated association** with the Rust enum; it relies solely on human memory.

**Another mechanical sync (the UI must offer the option)**: the
`STYLES` table in `src/ui/settings/panes/AppearancePane.tsx`—one entry per style (Chinese `label` / one line `hint`). ⚠️ Next to it there is also a
`STYLE_ORDER` (`Record` keys have no order; the dropdown option order comes from it). Both places must be updated:
`STYLES` is `Record<UiStyle, …>`, omitting it causes a **compile-time** error; `STYLE_ORDER` is a plain array,
omitting it **causes no error**; the symptom is that the new style exists in both Rust and TS, **but the user cannot click on it**.

### Aside: Making `auto` able to detect new styles

The landing point of `auto` is determined by `detectStyle()` (`applyTheme.ts`),
it currently guesses from the desktop environment name: `kde`/`plasma` → `plasma`, `ubuntu`/`yaru` → `yaru`,
`windows` → `windows`, `mac`/`darwin` → `macos`, **everything else defaults to `adwaita`**.
⚠️ **`guessDesktop()` currently always returns an empty string**, so `auto` effectively **relies only on userAgent**.
This will only work properly once the XDG portal's `color-scheme` is connected—that is part of backlog item 11.
**You don't need to fix this when adding a new style**, but be aware that "newly added styles cannot be detected by `auto`".

---

## 5b. Writing a document theme (**content only**)

⚠️ **This is completely different from §5**: §5 adds **UI styles** (requiring changes to the Rust enum, CSS variables,
and TS union type in three places); this section describes **document themes**—a CSS file,
**not a single line of code needs to change** (to make it built-in, you'd need to modify `themes.rs`, see the end of this section).

⚠️ **First, clarify that boundary** (user's exact words on 2026-09-23: "This is a document style, not a UI style; it should not affect the UI theme"):

| What is being written | Scope of impact | What is modified |
|---|---|---|
| UI style (§5) | **The entire application** | Variables in `styles/theme.css` |
| Document theme (this section) | **Only the editor area** | Typography and colors in `<编辑区>` |

⛔ **Do not bundle external editor themes** (copyright), and do not proactively scan Typora's installation/config directories.
Users can select their local Typora theme directory and copy it to the Nota data directory via the importer; third-party CSS
will not enter the repository or installation package.

### Where to put it

**There is only one directory**: `~/.config/nota/themes/document/` (**computed per XDG**; `~/.config` is just the default value).
The theme package's directory name is the **id**: `minimal/theme.css` → id `minimal`.

⚠️ **The shape of the internal id has hard constraints**: only ASCII letters, digits, and `-` `_` are allowed (length 1–64),
because the backend uses it to build paths (`<主题目录>/<id>/theme.css`). **Chinese filenames cannot be used**—
this is an intentional trade-off; the original CSS filenames and display names of the Typora collection are kept as-is, and the internal id is generated by the importer.
⚠️ A name collision **overrides the built-in** (to modify "Minimal", copy `minimal.css` out and edit it; upgrades will not overwrite it).
⚠️ The menu bar's "Theme → Open Theme Folder…" will create the directory.
⚠️ **No restart needed**: opening the theme menu or clicking the refresh button on the Appearance page will rescan the directory.

### What it looks like

**Write it as ordinary document CSS, without adding any scoping prefix**:

```css
:root {
  --doc-bg: #fbf7ef;
  --doc-fg: #33302b;
  --code-comment: #9a8f7a;
  /* … */
}
h1 { font-size: 1.9em; }
blockquote { border-left: 3px solid var(--border); }
```

⚠️ **`h1 { … }` is `h1`**. The step of scoping it to the editor area is performed **mechanically**
(`styles/doc-theme.ts` rewrites each selector into `.editor-pane h1`),
**it is neither necessary nor permitted** to write another `.editor-pane`—selectors that already carry the anchor are passed through as-is,
and wrapping them again produces `.editor-pane .editor-pane h1`, which will never match.

⚠️ **`:root` / `html` / `body` are "rewritten" into `.editor-pane`, not prefixed**—
they refer to "the root of the body tree". So putting variables into `:root` is the correct way to write it.

### A theme consists of two parts

1. **Change tokens in `:root`**: `--doc-bg` / `--doc-fg` / `--border` / `--bg-subtle` /
   `--radius` / `--code-*` / `--select-text-*` / `--font-doc` / `--doc-font-size` /
   `--doc-line-height`。
⚠️ The editor skeleton's styles in `editor.css` are **written using tokens**, so changing tokens also changes
the code block background, border, and corner radius together, **without having to fight `editor.css` for selector specificity**
(you cannot win: that side is `.editor-mount .ProseMirror`, two selectors).
2. **Write the typography that `editor.css` does not cover**: headings, links, blockquotes, tables, horizontal rules, lists.

⚠️ **`--code-*` must provide a complete set of its own.** The code block background is chosen by the theme itself; reusing the UI set will produce "dark background with dark text".
⚠️ **The fallback for `--select-text-*` must not be omitted** (`var(--x, highlight)`)—
when `--x` does not exist, `background: var(--x)` makes the entire declaration invalid and falls back to `transparent`,
and the symptom is **invisible when selected**.

### Refer to the existing ones

The three built-in ones (`src/styles/themes/`: Minimal / Adwaita / LaTeX)
are written according to this convention; **copying one and modifying it is the least effort**. Each file header points to `minimal.css` for the convention.

⚠️ **This batch was replaced on 2026-09-26**: the user requested "delete all default themes", and the original six
(Plain Paper / Blueprint / Morning Mist / Newspaper / Ink / Pine Forest) were all deleted. Your own themes are unaffected
(they were already in the user directory), but the path of **copying the built-in under the old name** is gone—`paper.css`
no longer exists, and old configurations storing `paper` in `settings.toml` will **dangle** (the UI shows "no theme"
, see the table in `docs/04` §3.2).

### What cannot be changed (boundaries, not bugs)

- **Shell**: the sidebar, top bar, and tab bar **share not a single variable**. Writing `body { background: … }`
only affects the editor area, not the entire window—this is by design, not a failure.
- **Selectors written against another editor's DOM** (its own sidebar and menu bar ids and class names):
those elements do not exist in the UI, so these rules are **dead rules that will never match**.
They do not error and do not take effect. **Do not "fix" them.**

### What to verify (this step cannot be done by code)

| What to check | How to check |
|---|---|
| Whether the layout is correct | Go through a document **with headings, lists, blockquotes, code blocks, and tables** |
| Is the selection visible? | Select all of a paragraph—**invisible text means the fallback in `--select-text-*` was lost** |
| Whether the code block is correct | Dark themes especially need checking: the background is chosen by the theme, **text color and background must be distinguishable** |
| Whether the shell has been skewed | After switching themes, check the sidebar/top bar/tab bar—they **should not change at all**. If they change, it is out of bounds and a bug |

### To make it **built-in**

Change three things together:

1. Put `.css` into `src/styles/themes/`;
2. Add a row to the `BUILTIN` table in `themes.rs` (`id` + Chinese display name + `include_str!`);
3. Confirm that it **carries no UI variables**—the `内置主题不碰界面变量` entry in `cargo test` checks this.

---

## 6. Adding an official plugin (not distributed with the installer)

⚠️ **Current release policy (from 2026-10-11)**: plugin source code is in the separate repository `Nota-plugins`,
and the main installer does not carry plugins. In development mode, `paths::builtin_plugins_dirs()` discovers them from the sibling plugin repository;
the test order must use pure functions that do not read the process environment, otherwise CI with `NOTA_PLUGINS_DIR` set will
falsely fail the regression test for "sibling repository → old location".

The full specification is in `docs/11-writing-a-plugin.md` (directory shape, manifest field by field, capability table) and
`docs/13-lua-api.md` (available `nota.*`). This section only says **which places need to be changed**.

### Step 1 · Create the directory: `plugins/<名字>/`

```
plugins/<名字>/
├── plugin.toml      # 清单，逐栏见 docs/11 §2
└── main.lua         # 入口，导出 M.on_load(nota) / M.on_unload()
```

⚠️ `find_manifests()` recognizes **two shapes** (`plugin/manifest.rs:266-286`):
`<dir>/plugin.toml`, or `<dir>/<id>/plugin.toml`. So the plugin directory being **exactly one level deep** is the rule,
with no extra nesting.

**Copy `plugins/git/`**—it is a live example, and `plugins/ai/` is the second one
(the latter also demonstrates how to handle "the host half is not implemented yet").
⚠️ **Two more were added on 2026-09-26, ordered by "which one to start from"**: `plugins/stats/` (writing statistics) is
the **smallest** one—it requests only two capabilities (`document.read` + `ui.panel`), touches no disk, and makes no network calls,
and it is the only live example of the **panel heartbeat** (`live = true`); `plugins/slidev/` demonstrates "how to write a plugin that requires an external tool".
⚠️ The **capability lists of the four plugins are all different**; do not copy one and treat it as a template.

### Step 2 · Write the manifest: `plugin.toml`

⚠️ **Request only the capabilities actually used**, and each one must clearly state where it is used
(the comment block in `plugins/git/plugin.toml:1-7` is written exactly this way).
Requesting unused capabilities expands the attack surface without gaining any functionality.

Field-by-field descriptions, default values, validation rules, and what errors result from mistakes are all in `docs/11` §2.

### Step 3 · Build wiring: ✅ already wired (BUG-11, fixed and verified on 2026-09-23)

**Nothing needs to be done in development mode**: debug builds automatically scan those tiers (the
`cfg!(debug_assertions)` branch of `paths.rs`), and since 2026-10-09 the first priority is the **sibling plugin repository**
`../Nota-plugins/plugins` (set `NOTA_PLUGINS_DIR` to point elsewhere), so just place the directory
and restart the app to see it.

**Packaged mode** now works too: there is an entry in `bundle.resources`
`{"../../Nota-plugins/plugins": "plugins"}` (⚠️ the key is relative to `src-tauri/`, so it is two levels `..`), and the bundler copies the entire directory tree into the resource directory's `plugins/`
(`resource_dir.join("plugins")` is where you look after `paths::builtin_plugins_dirs()` is packaged).
⚠️ Deleting this key = the installed package has **not a single built-in plugin** (this is the path `Folio-plugin` takes).

⚠️⚠️ **The reason this is called out in its own paragraph is that it took three revisions to get right** (see `docs/06` §2.4).
When adding a **new** resource directory, copy the shape of this entry; there are two hard rules:

1. **Write the directory as the key, not a glob**. The glob branch only takes `file_name()` and flattens the tree
(the `main.lua` of two plugins will overwrite each other); the array form turns `..` into `_up_`.
2. **After adding it, you must actually unpack a package and check**—`ar x <包>.deb && tar tf data.tar.gz`.
During development you are running from the repository directory, so **"it runs fine" proves nothing about this**.

⚠️ This falls under `src-tauri/tauri.conf.json → 01,06` in `docs/09` §2.3; update the docs in the same batch after changing it.

### Step 4 · How to test it (without opening a window)

From cheapest to most expensive, four tiers:

| Tier | How to do it | What layer it can test |
|---|---|---|
| **① Manifest** | Following the shape of the 5 tests at the end of `plugin/manifest.rs`, add a unit test that calls `Manifest::load()` | Whether the manifest parses, whether capability requests are correct, `api` version, `entry` escape. **No window, no Lua** |
| **② Entry script syntax and pure logic** | Use a Lua interpreter to run `main.lua` as a module (`dofile` retrieves the module table), then feed a **fake `nota` table** to call `on_load` | Lua-side syntax errors, duplicate command names, `args` destructuring. ⚠️ **The container does not have `lua` by default** (`ls /usr/bin/lua*` is empty, mlua is vendored); use `dnf install -y lua` to install one |
| **③ Real loading** | **Start Xvfb** (`docs/06` §5), then check whether the row on the sidebar's "Plugins" page says "Loaded" or is marked red | Manifest scanning, capability assembly, whether `on_load` actually runs through, whether `nota.ui.register_*` throws. ⚠️ Tauri windows need an X display; **Xvfb is enough, no real desktop needed** |
| **④ Commands actually run** | On top of ③, use `xdotool` to click the menu (`docs/06` §5.4) | End to end. ⚠️ `xdotool type` cannot type Chinese, see `docs/06` §5.4 |

**The most important criterion is in the startup log**: `[nota] 载入 N 个插件`.
If N did not increase, it means **the plugin was not scanned at all**;
and if manifest parsing fails, there will also be `[nota] 插件清单读不了：{原因}` beyond that line
(`discover()` of `plugin/mod.rs`)—⚠️ **such a plugin will not appear in the plugin list**,
and can only be found in this log line.

⚠️ **These two lines have not been printed by default since 2026-09-25**: backend output is behind a debug gate,
**you must start with `NOTA_DEBUG=1` first** (`docs/06` §3.1). If you do not set it, you will see nothing—
that does not mean "the plugin is fine", it means **logging is off**. This is the place in this section most likely to waste time.

### Step 5 · Update the docs in the same batch

| What to change | Why |
|---|---|
| `docs/11-writing-a-plugin.md` | If the new plugin is a new example of "how to write it" (`docs/09` §2.3: `plugins/*/plugin.toml → 11`) |
| `docs/13-lua-api.md` | If the `nota.*` used by the new plugin does not match the docs, it is a **doc error**; fix it in the same batch (`plugins/*/main.lua → 11,13`) |
| `AGENTS.md` §2 | Add a row to the "Plugins and Tools" table |
| `docs/07` | If the new plugin turns some feature from an empty shell into something usable |

## Platform interface defaults

Official builds choose `macos` on macOS, `windows` on Windows, and `adwaita` on
Linux. Each target package compiles **only** that native interface style:
Vite filters the other style blocks out of the frontend CSS and excludes
Adwaita fonts from non-Adwaita packages, while Rust lists only the same
compiled id. A concrete built-in `branding.uiStyle` selects that style instead
of the target default. Typora and other external themes must be installed
separately.

Editor motion exposes smooth movement and caret blinking separately on every
platform. `step` and `fade` both drive the shared Nota overlay.

## Math rendering and line breaking

Math rendering code must call `mathjax-runtime.ts` rather than importing the
engine directly. Pass `MathRenderOptions`; do not reintroduce KaTeX markup or
CSS. Previews and export surfaces that live outside the editor tree must copy
the effective `--font-math` value when they need to match the document.

Knuth-Plass output is visual decoration. Never rewrite document text, insert
real line-break characters, or emit history entries while optimizing layout.
Clear and rebuild decorations after font loading, width changes, theme changes
and setting changes.
