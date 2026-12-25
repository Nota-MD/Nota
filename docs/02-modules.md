# 02 · Per-File Interface Reference

> Last synced: 2026-11-14

> **2026-12-23 Force Focus removal:** the Force Focus account, alarm window,
> settings page, IPC commands, events, status-bar meter and summary dialog were
> temporarily removed. Historical references below are retained as design
> history unless explicitly marked current.

**The signatures of public functions are governed by this document; when this document and the code disagree, the code prevails and this document must be corrected immediately.**
This document only covers "what this function does, what the parameters mean, and what happens on failure"; it does not cover why it is designed this way—
that is the concern of `docs/01-architecture.md` and `docs/03-data-structures.md`.

⚠️ Three categories of things are marked: known defects, deliberately left empty shells, and easy-to-trip pitfalls.

---

## Table of Contents

**Rust backend `src-tauri/src/`**

| File | One-liner |
|---|---|
| `main.rs` | Process entry point, a thin shell over `nota_lib::run()` |
| `lib.rs` | Builds Tauri, starts things in order inside `setup()`, and the registry of **77** commands (`commands::*` 75 + 2 in this file, ⚠️ **recounted for the tenth time on the evening of 2026-09-27** (on top of the 65 from the ninth pass, the extra 12 = 2 from this batch + 10 from other sessions); the note from the ninth pass is below: **ninth recount on 2026-09-27**—the previously hand-copied "64 = 62 + 2" here **does not add up** (the 09-26 pass only raised the total without recounting the breakdown); the root cause is that five whole groups of commands (focus 6 / table_width 3 / diff 1 / watch 1 / ui_style 3) had never entered the grouping table in `docs/01`; see `docs/01` §Channel A for the recomputation recipe and lessons), unloads plugins when the window is destroyed (⚠️ **dispatched by window label**, see below—the one ARM for the alert window takes the "treat it as I'm back" path), and shuts down the dev server started by the plugin in `RunEvent::Exit` |
| `lang.rs` | **The sole authority on "what counts as a valid language"**: `支持的语言` / `语言名` / `插件兜底` / `应用兜底` / `规范` / `匹配` / `读语言文件` / `有效语言`. On Linux, if both the platform interface and environment variables yield only `C` / `POSIX`, then as of 2026-10-25 it will continue to read `/etc/default/locale` and `/etc/locale.conf`, so that when Virtualenv, Toolbx, or a desktop launcher injects `LC_ALL=C.UTF-8`, the system Chinese locale can still be recognized. ⚠️ Both the host and plugin negotiation ask this one place |
| `language_dev.rs` | **Persistent dev language-pack storage** (2026-12-06): `LanguagePack` uses schema 1, id `dev`, an optional display label, a base locale and a deterministic TOML entry map. `ensure_dev_pack` creates a snapshot only when no pack exists; an existing pack is returned unchanged. Entry edits, explicit import with a `.bak` of the previous pack, export and shared validation limits live here. The same generic validator is reused by ordinary external packs |
| `language_packs.rs` | **Installed external language-pack catalog**: `data_dir()/languages/<id>/pack.toml`; discovery skips malformed entries with visible diagnostics, reserved ids (`auto`, `en`, `zh-CN`, `dev`) are rejected, and import requires schema 1, a non-empty label, safe ASCII id, size/entry limits and a regular non-symlink source file. Same-id import keeps `pack.toml.bak` and writes atomically |
| `cli.rs` | Command-line arguments: `首个要打开的文件()`—picks out the path from `nota 笔记.md` / the file manager's "Open with Nota". ⚠️ **Pure function, does not check existence and does not read files** (the picked path is handed to the frontend's open-document path, which reports errors as usual); ⚠️ only recognizes the first non-option argument |
| `error.rs` | `NotaError`, Chinese Display, custom `Serialize` over IPC |
| `paths.rs` | The **sole** location of the algorithms for XDG directories, plugin directories, and **theme directories**. `local_path()` also converts Windows verbatim `\\?\` paths into ordinary Win32 paths and normalizes separators before reading user files. The cleaner is compiled only on Windows and in path tests, so non-Windows release builds stay warning-free |
| `dev_bridge.rs` | **Authenticated Host Control**（2026-11-07）：Argon2 password verifier, IP/CIDR whitelist, loopback-only default bind, bearer sessions, failed-login rate limit, JSON/Host validation, concurrent request cap, theme/plugin reload, plugin inspection, logs, settings, screenshot and WebView command forwarding. `editor.status` returns the active and all open document summaries; `documents.*` exposes live read/write/open operations. `commands.invoke` sends `nota:dev-bridge-command`; `preview.render` calls the real `exportHtml`; `input.play` forwards a bounded editor action script for up to 15 minutes. Ordinary replies use a 30-second timeout. |
| `dev_bridge/security.rs` | Password hashing/verification, private credential-file writes, CIDR parsing and matching, whitelist normalization, and loopback/network bind selection. Pure security predicates are unit tested here. |
| `dev_bridge/input.rs` | Pure `input.play` request validation: action count, action types and text budget. The WebView remains responsible for detailed action validation and execution. |

The real-window pass also exercised the WebView round trip: `commands.invoke`
returned direct command results rather than the legacy MCP content envelope,
and `preview.render` produced a complete HTML document from the live renderer.
| `state.rs` | Shared `documents`, `settings`, `workspace`, `plugins`, and `plugin_events` handles for `AppState`, plus `settings_problem` and `app_lang` (computed once at startup). `plugin_events` is a dedicated router-thread handle and never participates in the `plugins -> documents -> settings` lock order. ⚠️ `DevServerState` and `plugin::ReviewState` remain deliberately separate |
| `settings/mod.rs` | `Settings` and three mutually independent appearance axes, persisted in kebab-case; unparseable original files are first backed up as `.bak`. Split into a module directory on 2026-09-24; `download.rs` (advanced download replacement rules) added on 2026-10-18, now eleven settings domain files in total |
| `themes.rs` | Discovery and disk reading of **document themes**: `DocThemeInfo` / `discover()` / `css_of()` / `user_themes_dir()` / fenced `check_id()`. Both traditional Nota themes and native Typora collections participate in discovery; `css_of()` expands `@import` at load time and inlines relative resources. ⛔ **Does not bundle external editor themes**, but users can directly import local themes. ⚠️ The input parameter is an **id, not a path** |
| `ui_styles.rs` | Discovery and disk reading of **interface styles**, parallel to `themes.rs`: `UiStyleInfo { id, builtin }` / `discover()` / `css_of()` / `user_styles_dir()` / `SUPPORTED_BUILTIN_IDS` / compiled `BUILTIN_IDS`. ⚠️ **Not domain-limited** (what it changes is the entire shell). Relative icons, fonts, and images in user CSS are uniformly inlined by `theme_assets.rs`; the `themeid/icons/` directory is no longer mandatory. Source defines the three supported native styles plus historical external references, while each package exposes only its compiled `BUNDLED_UI_STYLES`; external styles such as CDE are not registered. `--icon-nota-*` and `--nota-source-*` declarations are copied to a leading rule so oversized embedded font stylesheets do not strand theme icons or source markers under Windows |
| `theme_assets.rs` | **Free declaration of user theme resources** (2026-10-17): parses CSS `url()`, finds relative resources based on the directory containing the CSS file, and converts svg/png/webp/woff/woff2/ttf/otf etc. into data URIs. 📌 **2026-12-06 Windows resource fix**: percent-encoded names such as `space%20icon.svg` and Windows-style `assets\icons\close.svg` separators are decoded before lookup, so the same theme resolves identically on WebView2 and WebKitGTK. ⚠️ Allows sharing resources via `../` within the `themes/ui/` / `themes/` roots; NUL bytes, absolute and drive-qualified paths, and escapes from the canonical root remain rejected. The 32 MiB per-file and 48 MiB total budgets are both enforced; on failure, the original text of one entry is kept and the whole theme is not broken |
| `focus/mod.rs` | **The forced-focus ledger** (2026-09-26, 657 lines): `阶段` (`专注` / `走神 { 起于 }` / `警报`, `名字()` for frontend branching), `会话`, cross-boundary `快照`, `FocusState`, and that **bare thread ticking once per second** (`起`). ⚠️ **It is not a plugin, it is a core feature** (the user's exact words: "Pay attention, this is not a plugin. This is a core feature")—it needs window focus, needs to open a topmost window, and needs to make sound, all three of which are outside the plugin sandbox. Three invariants are at the top of the file: **no debt during the grace period** / **ledger frozen during alert** / **cooldown must accumulate back to the revival line** (`复活线最小` 10s ～ `复活线最大` 60s). ⚠️ `FocusState` is **a separate `manage`, not in `AppState`** (same as `Heartbeat` / `DevServerState` / `ReviewState` / `ProbeCache`), the ledger has its own lock. ⚠️ Emitting events and opening windows both happen **after releasing the lock** (lock order). 13 test cases |
| `focus/alarm.rs` | **The alert window and that one sound** (2026-09-26, 191 lines): `窗_LABEL = "focus-alarm"` (the two dispatch points of `lib.rs` rely on it), `EVENT_BEEP`, `响` / `开窗` / `关窗` / **`对账`** / `系统提示音`. ⚠️ Why it must be **another real window** (topmost + fullscreen + grabbing focus) rather than a red overlay in the main window: when the alert sounds, the user **has already switched away**, and the main window is behind him. ⚠️ **Both opening and closing recognize `阶段` as the single source of truth**—the timer thread calls `对账` once per tick; `关窗` must not call it again inside `确认`. ⚠️ `对账` is the fix for **BUG-41**: this piece of design was originally written only in the file header and was never implemented in the timer thread, so **before changing this, first go to `super::起` and count the call sites, don't just read the comments** |
| `proc.rs` | **The layer that runs external programs** (extracted from `slidev.rs` on 2026-09-25; the criterion is **dependency direction**—pandoc export needs the same three things, and `pandoc.rs` should not depend on `slidev.rs`): `split_command` (⚠️ **splits only on whitespace**, does not recognize quotes) · `command_or_default` · `background_command` / `hide_console_window` (Windows background processes uniformly use `CREATE_NO_WINDOW`, no cmd black box flashing) · `kill_group` · `spawn_retrying` (⚠️ `ETXTBSY` retries after a wait, and again applies the no-window flag as a fallback) · `run_capture(program, args, RunOpts)` (own process group, optional stdin feeding, with timeout; on timeout **kills the entire process group**) · `Ran` four tiers |
| `update.rs` | **Experimental application update**: fixed to read the GitHub Releases API to discover the latest prerelease, then read its `latest.json` assets, selecting assets by installation type and architecture; only accepts official Nota Release URLs, enforces SHA-256, and reports explicit installation blockers such as missing packages, unsigned packages or macOS updates launched outside Applications. Since 0.8, `[download].replacements` is applied before download, then depending on type it calls the package manager, replaces the AppImage, overwrites the Windows portable install, overwrites via NSIS, or delegates the signed macOS ZIP replacement. Since 2026-10-19, downloads report progress throttled at 1% or 512 KiB, and the install phase begins only after download completes; dev builds only return the source rebuild command. Since 2026-12-13, candidates must use a versioned `v<digit...>` tag and include `latest.json`; non-versioned test releases are ignored |
| `update/signature.rs` | Ed25519 verification for application update packages. The public key is compiled from `NOTA_APP_UPDATE_PUBLIC_KEY`; verification covers the downloaded archive bytes and rejects unsigned or modified packages. The Node signing helper is `tools/update-signing.mjs` and the key generator is `tools/update-keygen.mjs`. |
| `update/macos.rs` | macOS application-bundle updater: locates the `.app` from the running executable, rejects disk-image and App Translocation launches, validates the update ZIP paths, extracts with `ditto`, checks bundle identifier, version and `codesign`, stages the bundle beside the current application, waits for the old process, swaps the bundles and restores the backup if the new process does not remain alive through the startup window. |
| `remote.rs` | Restricted GET shared by application and plugin updates: first applies the user's prefix replacement rules, then requires the result to still be HTTPS / local loopback; also unifies the redirect limit, total time limit, response body limit, and User-Agent |
| `commands/update.rs` | `nota_update_check` / `nota_update_install`, two commands; the frontend cannot pass a URL. Check and install each have a `AtomicBool` single-flight gate; install pushes download-phase and install-phase progress via `nota:update-progress`, so long network waits no longer appear as a button with no feedback |
| `diagnostics.rs` | **The two groups of information needed by "About → Troubleshooting"**: **build information** (`version` / `build_time` / `build_host` / `build_platform` / `target` / `profile` / `rustc` / `cargo` / `node` / `npm` / `tauri` / `webkit_crate` / `gtk_crate` / `mlua`) + **local machine information** (`os_pretty` / `kernel` / `arch` / `gtk_runtime` / `webkit_runtime`). ⚠️ **The two groups are facts about two different machines**. At compile time `build.rs` writes `OUT_DIR/build_info.rs`; since 2026-10-25, Build platform preferentially records the Cargo `HOST`, and Windows hosts use `cmd /C ver`, avoiding misreporting MSYS `uname` as Linux. ⚠️ **If unavailable, write an empty string**, but the standalone debug window hides nonexistent GTK / WebKitGTK lines by platform |
| `commands/diagnostics.rs` | `nota_diagnostics` (runtime information for the About page), `nota_debug_log_read` (debug log increments), and `nota_debug_log_write` (frontend lifecycle events). The former is asynchronous + `spawn_blocking`; reading and log writing share a lock, and the frontend polls every 400ms. The write command flattens control characters and limits scope / message length, accepting only phase and failure context. |
| `file_move.rs` | **The sole implementation of rename / move** (2026-09-27, the cell in `docs/10` §1, 418 lines): only one entry point, `移动(从, 到)`. ⚠️ **Three hard rules**: **never overwrite** (if the target exists, report an error and do not touch a single byte; **a broken link also counts as "exists"**), **must work across devices** (if `rename` fails, degrade to "temp file → copy → rename → delete source"), **failure leaves no half-finished thing** (the temp file is placed in the target's directory level, and is deleted in place if the copy fails). ⚠️ The cross-device criterion is `ErrorKind::CrossesDevices`, **do not write the bare error code 18**—the equivalent error on Windows is 17, while the kind is the same on both sides. ⚠️ When the delete-source step fails, **explicitly state "both copies exist"** and do not pretend success (that is a situation the user can clean up themselves). ⚠️ **Three things not done**: do not guess filenames (on name collision report an error, do not automatically append `-1`), do not move directories, do not follow symlinks (judged by `symlink_metadata`; following the link would move the wrong thing). 12 test cases, of which the "truly cross-device" one **was actually run on this machine** (`/tmp` and `/dev/shm` are two devices) |
| `document/mod.rs` | `DocId` / `Document` / `DocumentStore` plus the global read-only flag used by plugin and MCP writes. Selected-text snapshots are interface state and use `#[serde(skip)]`. Title derivation lives in `document/title.rs`. The document store remains the backend mirror of the frontend editor; plugin/MCP replacements reach the editor as undoable edit intents |
| `document/draft_tests.rs` | **Document persistence tests** (2026-11-01): unedited saves are byte-for-byte stable (LF / CRLF / UTF-8 BOM), CRLF files are written back as CRLF after editing, new files adopt the configured line ending, draft recovery does not overwrite the source file, and when the source file is missing it degrades to an untitled tab. |
| `document/title.rs` | **Where the title comes from** (split out of `document/mod.rs` on 2026-10-04, 114 lines): `derive_title` + three private helpers (`front_matter_title` / `first_heading` / `strip_atx`). ⚠️ **Plain text in, title out**—does not recognize `DocId`, does not take locks, does not touch disk; this is the seam that allowed it to be split out. ⚠️ `front_matter_title` / `strip_atx` and the frontend `src/editor/atx.ts` are **isomorphic, both sides must be changed together** |
| `draft.rs` | **Recoverable draft storage** (2026-11-01): `data_dir()/drafts/*.json`; the body is stored separately from the source file, with a stable draft id, original path, title, encoding, line ending, and time. Writes first land in a temp file in the same directory and then rename; bad records are skipped, and at most 100 are kept. Recovery only produces a dirty tab; the original file is written only when the user saves. |
| `image.rs` | **The arithmetic for inserting images** (written on 2026-09-26 for backlog item 62, the only copy): address rules / placement and filenames / planning and execution. ⚠️ **This file only holds types and `pub use`; the implementation is split across four subfiles** (that day it grew to 1232 lines on its own, breaking the 1000-line hard limit): `image/address.rs` (110 lines, `是网络地址` / `规则适用` / `相对路径` / `加点点斜杠` / `转义地址`) · `image/target.rs` (178 lines, `目标目录` / `定名` / `从地址猜名字`) · `image/plan.rs` (254 lines, `算计划` / `落地` / `取网络字节`—**the only place in the whole repo that "asks the network for bytes"**) · `image/tests.rs` (575 lines). ⚠️ **The split requires zero changes for callers**: `pub use` preserves the `crate::image::放置` family paths as-is, and not a single line was changed on the `commands/image.rs` side |
| `upload/` | **The sole implementation of "send an image to the server the user filled in themselves"** (second batch, 2026-09-26): `upload.rs` (707 lines, arithmetic and settings—assembling multipart bodies / parsing request headers / extracting the address from the response by dot path / `nota-auto-upload` preconditions / creating files with 0600) · `upload/net.rs` (181 lines, **the only place that touches the network**) · `upload/tests.rs` (747 lines, 28 test cases). ⚠️ **Not merged into `image.rs`**: that side only goes as far as disk, while this side must **send the user's bytes off this machine**. ⚠️ **No service provider is presupposed** (this is pinned down in the tests); **the config is in `~/.config/nota/image-upload.toml`, 0600**, and must not be merged into the 0644 `settings.toml` |
| `commands/mod.rs` | Only declarations of the command domain submodules (current count as of 2026-10-23: `diff` / `document` / **`file_picker`** / `export` / **`focus`** / `image` / `image_upload` / `menu` / **`native_dialog`** / `pandoc` / `plugin` / `print` / `settings` / `table_width` / `theme` / `ui_style` / `watch` / `workspace`) + a note on the division of labor at the command layer (no functions) |
| `commands/file_picker.rs` | **The host half of the in-app file picker**: `nota_picker_places` lists home / desktop / documents / downloads and filesystem roots, `nota_picker_list` reads one directory level and returns names, paths, sizes, and modification times, and `nota_picker_create_dir` creates a new folder. It does not read file contents or save files; business commands are still handled by domains such as documents, export, and plugins. Path separators and hidden-file detection are handled per platform. |
| `commands/native_dialog.rs` | **System-native file picker** (2026-10-23; updated 2026-11-14): `nota_dialog_native` uniformly handles open, save, and directory selection. On Linux it first calls a standalone `nota-gtk4-dialogs` helper; when the helper is unavailable it goes directly through the XDG Desktop Portal. Under GNOME it is drawn by the GTK4 portal, under KDE it follows Plasma, and search, recent files, bookmarks, and common locations are all maintained by the system. Windows/macOS use `rfd` to invoke their respective native dialogs. On Linux both the helper and the portal are asynchronous paths and do not block the Tauri main thread. |
| `commands/image.rs` | `nota_image_place` and `nota_image_data_url` both go asynchronously through `spawn_blocking`. The former places the image according to host rules and returns a Markdown address; the latter displays a local image in the editor area, limited to 32MB, read-only access to the home directory/Documents/Desktop/Downloads, and returns a data URL. The rules and document locations are not supplied by the frontend. |
| `commands/image_upload.rs` | The three "upload image" commands (`nota_image_upload_get` / `_set` / `_one`) are **all asynchronous + `spawn_blocking`** (disk reads and network up to 60 seconds). ⚠️ **The manual and automatic paths share the same single upload**, but in opposite directions: manual **uploads first and only writes to disk on failure**, automatic **writes to disk first and keeps the local address on failure**. ⚠️ **All three gates are indispensable** (`enabled` / `auto` / `nota-auto-upload` in the document YAML) |
| `commands/document.rs` | `nota_doc_*`, including `nota_doc_set_read_only` and the document lifecycle events on `PluginEventBus`. This layer receives a name or directory entry rather than a lossy frontend path. Save, reload and delete clean up drafts; open, create, close, activation, read-only changes, workspace changes and settings saves publish host events for extensions |
| `commands/draft.rs` | `nota_draft_*` **five** commands (2026-11-01): save / list / restore / discard a single entry / discard the current document draft. Restore preferentially opens the original file if it still exists and overwrites the editor memory; if the original file is missing or unreadable, it creates an unnamed dirty tab. The list filters out drafts that have already been restored |
| `text_encoding.rs` | **Document encoding detection and codec** (created 2026-10-16, integrated 2026-11-01): BOM, valid UTF-8, and `chardetng` are checked in order; `Document.encoding` stores the canonical encoding name, open/reload auto-detect, and save writes back in the original encoding. UTF-16 is explicitly encoded and writes a BOM. |
| `commands/workspace.rs` | `nota_workspace_*` five commands + `TreeNode` / `WorkspaceExcerpt` + file tree traversal. ⚠️ Since 2026-09-28, `tree` accepts one more `TreeOptions` (sort / filter / hidden files), and the two dead switches `show_hidden` / `tree_filter` have been wired up. 📌 **2026-10-23 added `nota_workspace_excerpts`**: the file list requests titles and the next paragraph of text in visible batches of 24; it reads only the first 16 KiB of each file, goes through `spawn_blocking` and the workspace fence, and does not read entire document bodies into the startup path. 📌 **2026-12-06**: workspace open, delete and tree roots use `paths::local_path()`, so the stored canonical root is not the Windows `\\?\` form; no platform-specific type remains imported on non-Windows builds |
| `commands/settings.rs` | `nota_settings_get/set/reset` + `nota_settings_problem` + `nota_settings_open_dir` (renamed from `nota_settings_dir` on 2026-09-25: **the "open" step is also in the host**, see `docs/07` BUG-27) + `nota_app_lang` (added 2026-09-25: **the single source of truth for frontend i18n**, returns `AppLang { setting, effective, display, available, entries, problems }`—`effective` remains the runtime base locale, while `display` becomes `dev-<base>` when the developer overlay is active; `available` merges built-ins and valid external packs, and `entries` carries the active external table) + the settings package inventory/export/inspect/import commands. The optional `.nota-plugin` is written into the backup by the normal extension exporter, and import installation still goes through Manifest, API, signature, and capability validation. |
| `commands/language_dev.rs` | Five narrow commands for the developer language pack: ensure/load/set/import/export. Every command requires both `debug_mode` and `language_dev_mode`; the layer does not expose filesystem paths to Lua extensions |
| `commands/language_packs.rs` | Four ordinary user-facing commands: list/discover installed external packs, import a selected regular `.nota-language` file on a blocking worker, load one external base table for in-place language development, and open/create `data_dir()/languages` in the system file manager. These commands are independent of Developer Mode |
| `print_preview.rs` | Windows native-print preparation: injects page geometry, writes a reusable hidden document, and opens the WebView2 system print UI through a hidden Nota window. It no longer launches Microsoft Edge. |
| `print_native.rs` | macOS native-print entry: writes the prepared light-theme document, opens it in a dedicated Tauri WKWebView window, and invokes WebKit's native `window.print()` sheet. The temporary document is removed when the print window closes |
| `ui/useNativeTitlebarColor.ts` | macOS titlebar coloring hook. The main editor reads `--doc-bg`; embedded and standalone utility windows read `--bg`, then invoke the native window color command |
| `commands/dev_bridge.rs` | `nota_dev_bridge_status/enable/disable/revoke/respond` five commands. Enable requires developer mode, validates port/whitelist/password, starts the listener before saving settings. Respond completes a pending WebView command by request id. |
| `commands/theme.rs` | `nota_doc_themes` / `nota_doc_theme_css` / `nota_doc_themes_open_dir` / `nota_theme_import` (the last one asynchronously unpacks the ZIP) |
| `commands/ui_style.rs` | `nota_ui_styles` / `nota_ui_style_css` / `nota_ui_styles_open_dir` (added 2026-09-26)—the three **UI style** commands, corresponding one-to-one with `commands/theme.rs` and following the same conventions (the id is not a path; "open" is done in the host; directories are created only when used) |
| `commands/plugin.rs` | `nota_plugins_list` / `set_enabled` / `call` / `find_command` / `panels` / `panel_content` / **`review`** / **`review_close`** / `menus` / `install` / `uninstall` / `trust` / `trust_list` — **13 commands** (2026-09-25 added the four install/uninstall trust commands; later two more `review` were added: **the panel laid out in the editor area**). ⚠️ **These five are asynchronous**: `set_enabled` / `install` / `uninstall` / `call` / `panel_content` (all need to run Lua or unpack, going through `spawn_blocking`); ⚠️ `review` / `review_close` take `ReviewState` and **do not touch the `plugins` lock**—for the reason see `docs/01` §fourth link |
| `cups.rs` | **Minimal CUPS/IPP client**: connects directly to the CUPS Unix socket; `CUPS-Get-Printers` lists printers, `CUPS-Get-Default` finds the default entry, `Print-Job` submits the PDF. ⚠️ Does not depend on `lpstat` / `lp`; implements only local scalar attributes and page ranges, and is not expanded into a general-purpose IPP engine. |
| `print_job.rs` | Cross-platform print dispatch. Linux converts CUPS/IPP results into the print environment, prepares a PDF and delegates the system dialog; Windows delegates to the hidden WebView2 native-print window; macOS delegates to `print_native.rs`. Poppler is invoked only on Linux and is never bundled. |
| `commands/print.rs` | Print commands: `supported` / `backend` / `printers` / `prepare` / `system` / `send`. Linux is `pdf`, Windows is `native-preview`, and macOS is `browser`, where `browser` means WKWebView's native print sheet on macOS. `prepare` and `system` must be `async`. |
| `commands/export.rs` | The **disk-writing step** of export and print (**four commands**: `nota_export_write` writes text, `nota_export_write_bytes` writes **binary**—the frontend base64-encodes first, the host decodes and then writes to disk; share cards save PNG through it, `nota_export_print` writes to `.nota-print.html` and then hands it to the system default program, `nota_export_reveal` locates it in the file manager). ⚠️ This layer **does not generate HTML**—HTML is generated by the frontend (`editor/export.ts`), and this layer only handles IO and the destination |
| `commands/pandoc.rs` | `nota_pandoc_probe` / `nota_pandoc_export`, two commands, **both asynchronous** (probing starts a process, export up to 180 seconds, going through `spawn_blocking`). ⚠️ PDF has **two paths**: when pandoc is unavailable and `pdf_print::available()`, it switches to the built-in one, and the return value `route` indicates which path was taken |
| `commands/focus.rs` | The **six** forced-focus commands (2026-09-26, 95 lines): `nota_focus_get` / `_start` / `_stop` / `_ack` / `_beep` / `_close_alarm`. ⚠️ **No criteria layer**: it only forwards to `focus::*` and then `广播` a copy; not a single rule lives here (all criteria are in `focus/mod.rs`). ⚠️ It operates on **two** managed states, `FocusState` and `AppState` (settings are in the latter). ⚠️ `close_alarm` is for debugging and exit, and **the frontend has no call site for it**—the frontend explicitly does not close windows itself; window closing relies on `alarm::对账` |
| `format_keys.rs` | **Capture-phase keyboard controller** (created 2026-09-28, **210 lines**): **installed only on Linux**, hooks `EventControllerKey` in `Builder::on_page_load`, and on a hit of `Ctrl+B` / `Ctrl+I` sends a `nota:format-key` to the frontend (going through **exactly the same** criteria as keydown—whether "bold" wraps in mark or uses some other form is knowledge that lives in the frontend). ⚠️⚠️ **Measured 2026-09-29: this layer never intercepted a single key in the real program, equivalent to not being installed** (under `NOTA_DEBUG=1`, 4 times `Ctrl+B` + 1 time `Ctrl+I`; the log only shows "installed", with **0 "intercepted"** entries). **The real culprit and real fix for BUG-49 / BUG-53 are both in the frontend**: `Mod-b` / `Mod-i` were bound **twice** (upstream `strongKeymap` / `emphasisKeymap` + this repo's menu table `fmt.bold` / `fmt.italic`); both commands are **toggles, and running them twice exactly cancels out**, which looks like "pressing does nothing"; the fix is to add `if (e.defaultPrevented) return;` to the first line of the `window` listener in `ui/useMenus.ts` (ProseMirror's listener is attached to the contenteditable and runs earlier than `window`). ⚠️ The old claim that "WebKitGTK swallows these two keys before dispatching to the DOM" was refuted by two measurements (in the minimal reproduction the web page side receives `key=b ctrl=true`; in the real program that `window` listener also receives them). ⚠️ This layer **is currently kept**, and **"delete or keep" is a pending decision** (deleting it requires also touching `lib.rs`'s `on_page_load`, the frontend's `nota:format-key` listener, `ipc.ts`'s channel name, and several documents). ⚠️ The two points left on paper still hold: **install only on Linux** (on macOS / Windows these two keys already reach the DOM, and installing it would collide with `ui/useMenus.ts`'s keydown and execute twice), and **the hook point is `on_page_load`, not `setup`** (that hook runs once per page load round, so there is a `AtomicBool` idempotency gate inside). ⚠️ The `gtk` crate must explicitly enable `features = ["v3_24"]`. The full argument is in the file header, and the account is in `docs/07`'s BUG-49 / BUG-53 |
| `pdf_print.rs` | **Nota's built-in PDF layout and Linux system printing**, compiled only on Linux. Silent layout still uses the WebKitGTK print backend; system printing first generates a PDF via `pdf_render.rs`, then preferentially hands it to `nota-gtk4-dialogs print`, and on failure calls `org.freedesktop.portal.Print`. Under GNOME it is drawn by the GTK4 portal, under KDE it follows Plasma; when neither is available it reports an explicit error and does not fall back to the WebKitGTK/GTK3 dialog. ⚠️ The print callback explicitly retains `PrintSettings`, `PageSetup`, and the result sender because `glib` 0.22 removed the legacy `clone!` syntax. WebKitGTK 2.52 itself has no PDF export API |
| `theme_import.rs` | **Theme import dispatch**: the official Nota package recognizes the `ui/`, `ui-styles/`, `document/`, and `themes/` layouts; directories, single CSS files, and flat Typora ZIPs are handed to the native importer. Both entry types share path traversal, symlink, file count, and size limits, and atomically replace existing collections |
| `theme_import/typora.rs` | **Typora native import** (2026-11-01): source CSS, `@import`, fonts, and images are all copied byte-for-byte; the only extra write is `.nota-themes.json` registering the entry for each root CSS. Imports and inline resources are expanded only at runtime load, and third-party themes on disk are not rewritten. Supports directories, CSS, and wrapper-directory ZIPs; `.user.css` is a side-channel override and is not listed as a standalone theme; a missing optional `@import` is ignored per browser semantics |
| `theme_watch.rs` | **User theme hot reload** (2026-12-05): one recursive `notify` watcher covers both `themes/ui` and `themes/document`. File, import, font and image changes are debounced for 120 ms before emitting `nota:themes-changed`. The UI style list, active UI CSS, document theme inventory and active document CSS all re-read from disk without restarting Nota. |
| `pandoc.rs` | **Export formats declared by custom exporters using the system's pandoc** (currently ten in the vocabulary: PDF / Word / RTF / EPUB / LaTeX / ODT / OPML / MediaWiki / reStructuredText / Textile). ⚠️ **Not bundled, not downloaded, not installed on the user's behalf**, only probed; ⚠️ **no path is stored**, probed fresh each time; ⚠️ the body goes through **stdin**, and both `cwd` and `--resource-path` point to the document directory; the custom exporter's arguments and style files are merged by the frontend and passed in, and the backend still uniformly goes through `shlex` tokenization |
| `pandoc_format.rs` | Ten-format vocabulary: `Format`, `from_id`, `to`, `id`, `extension`, `display_name`, `ALL`, `FormatInfo`, and `format_table()`. |
| `devserver.rs` | **Dev server: the host starts a local process for the plugin, then hands the address to the UI** (extracted from `slidev.rs` on 2026-09-25; the criterion is **ownership**, not line count): pick a free port · write the entry file · start the process (in its own process group) · probe whether the port is reachable · kill the entire process tree · log ring (last 30 lines) · `填_frame` (fill the address into the panel's `frame` block). ⚠️ **Not a single command is registered**—the initiating path is the plugin's command (`nota_plugin_call`). ⚠️ **The capability grants the one command declared as `[devserver]` in the manifest**, not "any command" (the same criterion as `process.git`). ⚠️ **One plugin has at most one session** (the key of `HashMap` is the plugin id). ⚠️ `start` **blocks** (default 180 seconds waiting for the port), which is **deliberately the opposite** of its predecessor: the predecessor was called by a synchronous command, and waiting there would freeze the UI. ⚠️ On exit, `RunEvent::Exit` → `stop_all()` as a fallback (not collecting them is a leak: child processes are outside Tauri's management scope, and they keep running once the main process exits). ⚠️ On 2026-09-26 it broke 1000 lines, and **the probing half was split out into `devserver/probe.rs`** ("asking" and "running" are two different things) |
| `devserver/probe.rs` | **The probing half** (split out from `devserver.rs` on 2026-09-26): run `<命令> --version` once to see whether it is installed · whether `project_marker` exists in the project root (and each parent directory level) · `need`'s "what is this document still missing" (§the "probe cache" section below, `docs/13` §13.3b). ⚠️ **Pure functions, no state retained, no server started**, cleanly separated from that half's session state/`Drop`/log ring |
| `proc.rs` (supplement) | ⚠️ Before 2026-09-25, `proc.rs` was described as "extracted from `slidev.rs`"; that sentence now needs to be changed to "**extracted from the predecessor of `devserver.rs`**"—`slidev.rs` no longer exists, but this layer's ownership has not changed |
| `heartbeat.rs` | **Panel heartbeat** for panels that declare `live = true`: the host sends `EVENT_PANEL_DIRTY` once per second so the frontend re-pulls the panel. Plugins now also have explicit `nota.timer` callbacks in their own worker; heartbeat remains the host-owned refresh path for live declarative panels |
| `plugin/mod.rs` | `PluginHost` owns discovery, metadata, enable/disable, install, uninstall and reload. Loaded plugins are represented by `PluginEntry`, which owns a `PluginRuntime` worker and cached `PluginMetadata`; host registry reads never execute Lua |
| `plugin/worker.rs` | One worker thread and mpsc queue per loaded plugin. Commands, panel renders, event callbacks and timers run serially on that plugin's thread, so a slow or looping extension no longer holds the global `plugins` lock while Lua executes. Shutdown notifies the worker, runs `on_unload`, and removes its event subscriptions |
| `plugin/events.rs` | `PluginEventBus`: a dedicated router thread with worker registration, channel subscriptions, unsubscribe-on-remove, and non-blocking event delivery. It carries `plugin:*` and `host:*` events between workers |
| `plugin/watch.rs` | **Lua extension self-refresh** (2026-11-01): starts only in developer mode and when "Lua extension self-refresh" is enabled; polls the user plugin directory and the repository plugin directory of debug builds, and debounce-reloads after `.lua` / `plugin.toml` change. When the new version fails to load, it keeps the old Lua state and sends an error event. |
| `plugin/updater.rs` | **Plugin repository update**: collects `[update] manifest` from the installed plugin list, deduplicates by address and reads multi-plugin `latest.json`, compares versions, and validates HTTPS, SHA-256, and continuity of the original signer; since 0.8 it shares the download-replace rules with the main updater. Installation still reuses `PluginHost::装` |
| `plugin/install.rs` | Install/uninstall one-stop: `装` / `装_检查完再搬` / `装_记账并加载` / `卸` / `信` / `信任表`; pure functions `把包写进` / `搬进落点` (move the old one aside first to make room, and roll back on failure) |
| `plugin/package.rs` | The `.nota-plugin` package (just a zip): unpack, compute digest, verify `[signature]`, and give three kinds of conclusions. **Does not package or sign** (the author side is in `tools/pack-plugin.py`); **only "signature verification fails" is a hard rejection**, and unsigned ones are installed as usual |
| `plugin/trust.rs` | TOFU trust store: `TrustedKey`, `TrustStore`, `contains`, `entries`, `insert`, `insert_memory`, `today`, and `civil_date`. |
| `plugin/installed.rs` | Two ledger files: `plugins.toml` (enabled or not) and `trusted-keys.toml` (TOFU trust table) |
| `plugin/export.rs` | **Pack an installed plugin back into a `.nota-plugin` package** (2026-09-27, 323 lines): `PluginHost::导出` / `导出默认名`. ⚠️ This **does not conflict** with `package.rs`'s statement that "the package is read-only"—that one governs **creating packages** (author side, requires a private key), while this one governs **gathering up the existing copy on disk as-is**, signing not a single byte. ⚠️ The package **does not contain** plugin settings or plugin data (they were never in the plugin directory anyway, see `paths.rs`) |
| `plugin/types.rs` | **The shapes a plugin declares externally** (split out from `mod.rs` on 2026-09-29): `PluginInfo` / `信任记录` / `PluginPanel` / `PluginMenuItem` / `PluginPrompt` / `ReviewKind` / `ReviewAction` / `ReviewState`. ⚠️ `REG_*` / `EVENT_*` remain in `mod.rs` |
| `plugin/manifest.rs` | `Capability` / `PluginMeta` / `Manifest` / `channel_id()`. ⚠️ The `SettingDecl` section was split out into `plugin/settings_decl.rs` on 2026-10-04 (`pub use` is kept here, and the old path remains the same) |
| `plugin/settings_decl.rs` | **The `[[settings]]` slot: plugin declares, host draws** (split out from `manifest.rs` on 2026-10-04, 391 lines): `SettingDecl` (`key` / `kind` / `label` / `help` / `min` / `max` / `default` / `step` / `unit`) / `check_settings()` (five hard rules) / `夹紧()` + `小数位()`. ⚠️ Currently there is only one kind of control, `range`; ⚠️ writing `[[settings]]` **must** also request `settings.own` (the reverse direction is not reported; AI-type plugins are normal). The conventions and "which places to touch when adding a control" are in [docs/11](11-writing-a-plugin.md) §2.5 |
| `lua/mod.rs` | `HostContext` / `LuaWorkerBridge` / `LuaPlugin` / `PluginState`; each plugin has one Lua state, and the worker bridge routes timers and events back to its own queue |
| `lua/api/mod.rs` | Construction of the `nota` table by capability. `nota.event` exposes frontend `emit` plus worker-only `on`/`off`; `nota.timer` exposes bounded timers |
| `lua/api/document.rs` | `nota.document` |
| `lua/api/timer.rs` | `nota.timer.after`, `every`, and `cancel`. Delays are 10 ms through 24 hours, each plugin may keep at most 32 active timers, callbacks rearm the 10-million-instruction Lua budget, and unload/reload drops all timers with the worker |
| `lua/api/fs.rs` | `nota.fs` + pure functions `resolve_in()` (workspace fence) |
| `lua/api/git.rs` | `nota.git`, child process runs `git`; on Windows, starting from the unified `background_command`, no console black box pops up |
| `lua/api/ui.rs` | `nota.ui`, **seven members**: `notify` (push events) / `open_url` (**only recognizes `https://`**, the only opening that "lets the user break out of Nota") / `register_panel` (includes `wide`) / `register_menu` / `refresh` / `review` / **`stream`** (added 2026-10-04, item 58 — the last five are all under `ui.panel`). ⚠️ Panels/menus **store** into the registry for the host to pull; ⚠️⚠️ **`stream` is the only exception**: it **pushes content** (event `nota:plugin-stream`), because while it is running the host holds the lock and the pull path of `refresh` cannot come back ([docs/13](13-lua-api.md) §8.6) |
| `lua/api/diff.rs` | `nota.diff`: parsing and applying **change blocks** (pure functions, no capability needed). ⚠️ Only parses and applies, **does not touch the document** — writing it in is the plugin's job |
| `lua/api/http.rs` | `nota.http`, **four members**: `request` / `get` / `post` / **`stream`** (added 2026-10-04). ⚠️ Blocking (runs on `spawn_blocking`); `stream` reads a chunk and hands over a chunk, **only handing it to Lua once a complete UTF-8 sequence is accumulated** (`切出完整段`). ⚠️ "cannot connect / timeout / read broken" are folded into the result table `{ok = false, error}` and **returned**; only "the author wrote it wrong" throws (item 60) |
| `lua/api/http.rs` | `nota.http.request/get/post/stream`. HTTPS is the default. Plain HTTP requires the separate manifest field `allowInsecureHttp = true`; the old implicit loopback exception is removed. |
| `lua/api/process.rs` | `nota.process.run`: exact `git` / `pandoc` / `slidev` whitelist, bounded arguments/stdin/output, timeout, and canonical cwd inside the workspace sandbox. Windows uses the hidden-process launcher. |
| `lua/api/storage.rs` | `nota.storage.get/set/delete/clear`: per-plugin JSON object at `plugin-data/<id>/storage.json`, atomic fsync/rename, private permissions, 1 MiB total cap. |
| `lua/api/mcp.rs` | Outbound localhost-only Streamable HTTP MCP client. Initializes one session per URL, keeps `Mcp-Session-Id`, parses JSON/SSE, and exposes raw requests plus `tools/list` and `tools/call`. |
| `lua/api/json.rs` | `nota.json.decode` and `nota.json.encode` require no capability. Decode returns a value or `nil, reason`; encode uses the same consecutive-array/object convention as request bodies. |
| `lua/api/unified_diff.rs` | `nota.diff.parse_unified` (2026-09-25): parses the **standard format** of `git diff` / `diff -u` into the same set of `{path, added, deleted, lines}`. ⚠️ Three rules are written at the top of the file: only `---`/`---` after `diff --git` count (**just running `diff -u` yields empty**), **context lines are not recognized**, and paths depend on `-c core.quotePath=false`. ⚠️ It is kept separate from `diff.rs` because **the input formats are completely different** (that one is the `nota-diff` fence agreed on by the plugin itself and the model) |
| `lua/api/i18n.rs` | `nota.i18n` (2026-09-25): `{app_lang, lang, ok, text(s)}`. **No capability needed** — the path is assembled by the host using **the plugin's own directory** (`lang/<tag>.toml`), and the plugin only supplies the **key**; **the key is exactly the original sentence the author wrote**, and if it cannot be found, `nil` is returned. ⚠️ **Negotiation is done at load time** (`i18n::装`, before `on_load`), so changing the language requires a restart. ⚠️ **`ok` only looks at the manifest, not the files**: declaring `zh-CN` but not shipping the file still yields `ok = true` (a missing file only falls back to the original text and does not overstate things). ⚠️ `langs` missing `en` is a **load refusal**, and the criterion is in `plugin/manifest.rs` |
| `mcp/tools.rs` | Internal live-document operations reused by Host Control: `nota_info` / `nota_documents` / `nota_read` / `nota_write` / `nota_open`. The public MCP transport is gone; the tested host abstraction remains because DevKit calls these operations through `documents.*`. |
| `mcp/host.rs` | Internal host abstraction for the document operations above. Keeping the trait makes the path testable without constructing a real Tauri `AppHandle`; it is not a second external protocol. |
| `mcp/mod.rs` | Minimal private module gate. It exposes only `host`, `tools` and protocol version metadata. The stdio MCP server, `--mcp` client and single-instance magic handshake were removed on 2026-11-07. |

**Frontend `src/`**

| File | One-liner |
|---|---|
| `main.tsx` | React entry |
| `App.tsx` | Shell and state orchestration. ⚠️ `TopBar` / `TabBar` were moved on 2026-09-23 to files of the same name, leaving only one component, `App`, in this file; ⚠️ on 2026-09-24 **six blocks** were moved out again (menu criteria and the state of the two dialogs → `ui/useMenus.ts` / `ui/useDialogs.ts`; export printing, document theme, command forwarding → `ui/useExport.ts` / `ui/useDocTheme.ts` / `ui/useEditorCommands.ts`; **the plugin's three manifests + running commands → `ui/usePlugins.ts`**), 1118 → 916 → 918 → 926 → 941 → 960 (2026-09-25: in the user-experience evaluation round, the visibility of the status bar / formatting toolbar was moved to `ui/useChromeVisibility.ts`, and in the same batch a note on "why it is no longer in-memory state" was added back; before the move it was 934. That evening, in the **command-line file** round, `openPath` was moved above the "startup" effect, and the file given on the command line is opened once at startup) → **892 lines** (2026-09-25: in the **immersive mode** round three more blocks were moved out — the document four-piece set → `ui/useDocuments.ts`, the clipboard four-piece set → `ui/useClipboard.ts`, focus/fullscreen and Esc exit → `ui/useImmersive.ts`, plus the hint bar host → `ui/useToasts.ts`) → **892 lines** (2026-09-25 **the export batch**: the seven "Export as" items were added to the menu, and `App.tsx` was wired to the `pandocGate` overlay — nothing was moved, only wiring) → **899 lines** → **926 lines** (2026-09-25 **the appearance wiring batch**: 6 fields in `appearance` that "had a value stored but nobody read it" were wired to behavior, of which the UI theme and zoom were moved into `ui/useAppearance.ts`; ⚠️ that batch **first grew to 934**, and only returned to 926 after the move — **recount after moving**, `wc -l`). ⚠️ **"Moved" ≠ "got smaller"**: after the first two moves it was still at 916 lines, because the same batch also added the wiring for the formatting toolbar and the find bar; so **recount after every move** (`wc -l`) → **989 lines** (2026-09-26 **the insert-image batch**: wired up `ui/useImageInsert.ts` (the three routes: dialog / paste / drag-in) and the mounting of `ui/ImageDialog.tsx` — **this batch grows rather than shrinks**, ⚠️ it has already entered the soft-limit WARN zone (≥900), so before the next batch touches it, first think clearly about which block to move) → **975 lines** (the batches of 2026-09-27/09-28: the sidebar "document list" page, language flipping, menu bar toggle — **these batches are all net shrinks**, shrinking the deleted page and its family of menu items/props) → **932 lines** (2026-09-28: ⚠️ **at the time of this batch it was 998 lines, only 2 away from the hard line** — what was added was the "About" dialog rework and `*` self-pairing; adding without splitting would have broken through, so what was split off was **two whole tiers of responsibility**: the whole "About" pile went into `ui/AboutDialog.tsx` (`ui/useAbout.ts` was **deleted entirely**, its state merged into `ui/useDialogs.ts`), and the whole forced-focus tier (73 lines) went into `ui/useFocusSession.ts`. ⚠️ **once again "recount after moving"**: 998 is WARN, not FAIL, so the thought "since it hasn't FAILed yet, just add a few more lines" is wrong, see `docs/09` §4) |
| `bridge/ipc.ts` | The only exit for calling the backend. ⚠️ **The type definitions were moved on 2026-09-26 to `bridge/types.ts`** (that day this file was 1035 lines and broke through the hard line); the `export * from "./types"` line at the top lets the 16 type names still be imported from `@/bridge/ipc`, **with not a single call site changed**. ⚠️ **Event subscriptions and channel names were moved on 2026-10-17 to `bridge/ipc-events.ts`** (after adding the print interface this file reached 1006 lines); here `on` / `events` are re-exported, and call sites stay the same. `types.ts` **has not a single import** (pure shapes). |
| `bridge/ipc-events.ts` | **Event subscriptions and channel names** (split out from `ipc.ts` on 2026-10-17, 218 lines): `on()` and `events`. ⚠️ Only "occurrence-type" events go here; declaration-type events are pulled via `api.plugin.panels()` / `menus()` (BUG-13). |
| `bridge/ipc-language-dev.ts` | The five developer language-pack invocations, split from the 1000-line IPC aggregator by responsibility. Imported as `api.languageDev`; the host commands still require both developer switches |
| `bridge/platform.ts` | The only frontend entry point to Tauri window, webview, app-version, opener and clipboard APIs. The architecture audit rejects `@tauri-apps/*` imports anywhere else under `src/` |
| `bridge/debug-log.ts` | Runtime debug event/error bridge. The historical `ui/debug-log.ts` path re-exports it, while editor modules depend on the bridge rather than importing the UI layer |
| `bridge/types.ts` | **All cross-boundary shapes** (split out from `ipc.ts` on 2026-09-26): document / settings / plugin / export / image. ⚠️ **Pure type file** — does not import `@tauri-apps/api` and writes no runtime values, so anyone can import it without taking on side effects. ⚠️ **Split again on 2026-09-27** (this file was 1009 lines, ① line-count gate FAIL): the four event payload ones went to `payloads.ts`, and after the split it was **967 lines** |
| `bridge/types-language-dev.ts` | Developer language-pack response types, re-exported through `types.ts` to preserve the existing shared import surface |
| `bridge/payloads.ts` | **Shapes of event payloads** (split out from `types.ts` on 2026-09-27, 69 lines): `NotifyPayload` / `PanelDirtyPayload` / `DocumentChangedPayload` / `FileChangedPayload`. ⚠️ **The dividing line** = "the return type of a command" (the one above) vs "an event pushed over" (this one) — `events.*` is **something happened**, not an answer |
| `ui/DeveloperBridgeDialog.tsx` | Developer bridge security flow and status row: five randomized acknowledgement steps, shuffled numeric keypad, password/port/IP form, enable/disable/disconnect actions. |
| `ui/useDevBridgeHost.ts` | WebView half of Host Control: subscribes to `nota:dev-bridge-command`, invokes registered host commands, handles preview rendering, input playback and input recording, and posts results through `nota_dev_bridge_respond`. |
| `ui/devBridgeInput.ts` | Authenticated DevKit input player: validates bounded action scripts, focuses the active editor, inserts native grapheme text, dispatches key and shortcut events, supports waits, clicks and editor commands, and cancels a previous playback in the same window. It does not capture frames or create recordings. |
| `ui/devBridgeRecording.ts` | Records trusted editor text, IME commits, special keys and shortcuts into a bounded `input.play` script. Playback-generated events are ignored, pauses become `wait` actions and one recording may be active per window. |
| `ui/devBridgeInputTypes.ts` | Minimal editor handle contract used by the DevKit input player: focus, insert at caret and run an editor command. |
| `ui/file-picker.ts` | **File selection entry and fallback queue**: `pickFile` first calls `nota_dialog_native`; only when the IPC itself fails is the request put into the in-app queue. `matchesFileFilters` and `resolveSavePath` continue to handle filtering and save suffixes for the fallback UI. Path splitting covers Unix, Windows drive-letter roots, and UNC paths. |
| `ui/FilePickerDialog.tsx` | **Fallback UI for the in-app file picker**: the open / save / select-folder modes share the left location bar, path bar, file list, hidden-file toggle, new-folder creation, and overwrite confirmation. Supports mouse double-click, arrow keys, Home / End, and Enter; save mode appends the filter suffix. The normal path prefers the XDG Desktop Portal; under GNOME that is the GTK4 system picker, and system search, recent, and bookmarks are not redone here. |
| `editor/create.ts` | Milkdown wrapper (**WYSIWYG**), externally exposing only `EditorHandle`. The `readOnly` option remains for export and other programmatic read-only instances. ⚠️ **Split on 2026-10-07 (item 89): 1006 → 502 lines**—the "install everything at once" section was moved wholesale to `editor/assemble.ts` (620 lines); only "how to use it after the instance is built" remains here. |
| `editor/assemble.ts` | **The "install everything at once" section** (**635 lines**, split out of `create.ts` on 2026-10-07, `docs/07` item 89): `.config()` plus the entire `.use()` plugin chain—ctx initial values, serializer, input rules, NodeView, various optional plugins. The parameter takes **one object** (`装配参数`), not a long list of positional parameters (see `ui/pane-editors.ts` for the same reason). ⚠️ **Order is semantics** (`$inputRule` first match wins, the ordering of schema registration and parse converters, `handlePaste` queried in plugin order): **not a single character was changed during the move**; read that comment through before changing the order. ⚠️ `取前置块` / `记账列宽` must both go through **callbacks** and cannot be passed by value—the former needs the segment "at this moment" (it changes when switching documents or switching back from source), the latter needs the **live table** in the caller's hands. 📌 **`移动键位` added the same day, 2026-10-07** (`.use(readOnly ? [] : [移动键位])`, `editor/move-block.ts`): `Alt+↑/↓` must be hooked in **before** `baseKeymap`'s `joinUp`/`joinDown` (the order of `[...prosePlugins, …, createKeymap(…)]` in that chain is exactly why this keybinding works). 📌 **2026-12-25**: `remarkLineBreak` is removed from the commonmark plugin list and mounted after inline escape preservation, so splitting soft breaks cannot replace positioned text nodes before escapes are recorded. |
| `editor/source.ts` | The **source mode** editor: CodeMirror 6, externally exposing only `SourceHandle` (sixteen entries with the same names and meanings as `EditorHandle`, so `EditorPane` is shared by both sides). ⚠️ It is not a "highlighted textarea". Its only normalization is the virtual final newline from `editor/trailing-line.ts`; that newline remains editable in the UI and is removed from `getMarkdown()` and change callbacks. It passes the page CSP nonce through `EditorView.cspNonce`, so CodeMirror's runtime scroller and gutter styles are not blocked by Tauri on macOS or Windows. ⚠️ When creating the editor, **remove the CodeMirror default keybindings that collide with the UI shortcuts** (`撞车键位`, 2026-09-25; ⚠️ **that list was moved to `editor/key-conflicts.ts` on 2026-10-04**, because BUG-58 was exactly "the list missed one entry"—only by moving it out can tests read it) ⚠️ **Split again on 2026-10-07 (item 89): 1048 → 637 lines**—the "one command lands on the text" block was moved to `editor/source-commands.ts` (443 lines); only the editor itself remains here (extensions, theme, handle, find/writing-mode wiring). |
| `editor/source-commands.ts` | **The "command landing point" of source mode** (split out of `source.ts` on 2026-10-07): `applyCommand` and text utilities, externally exposing only this one name; does not import `source.ts`. 📌 **As of 2026-10-17, H1/H2/H3 are also toggles**: when every non-empty line in the selection already has the same heading prefix, clicking the same level again clears the prefix and reverts to body text. |
| `editor/select.ts` | **The "selection" family** (337 lines, created 2026-10-07): select current line / select current word / select current sentence / select word and delete (`Ctrl+L` / `Ctrl+D` / `Ctrl+E` / `Ctrl+Shift+D`; in the menu these are the four items under "Edit → Select ▸"). **Three layers**: `选词区间`/`选句区间` (plain text + character offsets) → `行区间`/`词区间`/`句区间` (PM document + positions) → `选行`/`选词`/`选句`/`删词` (a single `Editor`). ⚠️ **The first two layers are shared by both modes** (the source side calls the same pair of functions); writing a separate "which character counts as a word" implementation would sooner or later become "switch modes and the same word is selected differently". ⚠️ Word segmentation is delegated to **`Intl.Segmenter`** (the result is **environment**-provided, so test cases pin only ASCII, and for Chinese pin only "containment relationships"). ⚠️ The most commonly hit boundary: when the cursor is **right at the end of a word**, the word selected is the one **just passed**. ⚠️ Code blocks yield `null` (that cell belongs to the CodeMirror inside the block). The **25** test cases are in `tests/select.test.ts`; the real-keypress half is in `docs/06` §5.55 ④ |
| `editor/move-block.ts` | **`Alt+↑` / `Alt+↓`: move the block containing the cursor up / down** (235 lines, created 2026-10-07): `算移动(doc, 位置, 方向)` produces a plan of "what to delete, where to insert, where the cursor lands" (pure arithmetic, **20** test cases), `移动块(editor, 方向)` dispatches a transaction accordingly, and `移动键位` is the plugin hooked into the instance. ⚠️ When the cursor is inside a **list item**, move that list item (find the **deepest** list level); elsewhere move the **top-level block**; ⚠️ **do nothing inside tables** (no row/column movement was implemented; "move the whole table up" is the worst outcome); ⚠️ **at the edge, do nothing** (no wrapping around). ⚠️⚠️ **These two keys must be hooked up ourselves**: `baseKeymap` has already bound `Alt-ArrowUp`/`Alt-ArrowDown` to `joinUp`/`joinDown` (join two adjacent paragraphs) and `preventDefault`; without hooking them up, the global accel passes the whole key through and the user sees "two paragraphs merged into one" (`docs/06` §5.55 ④). ⚠️ Hook only into **editable** instances |
| `editor/key-conflicts.ts` | **The CodeMirror default keybindings that collide with this application** (101 lines, split out of `source.ts` on 2026-10-04): `撞车键位` (removed: `Mod-/` `Mod-i` `Shift-Mod-k` `Mod-z` `Mod-y` **`Mod-u`** plus **`Alt-ArrowUp`/`Alt-ArrowDown` moved in on 2026-10-07**). ⭐ **The reason for splitting it out is BUG-58**: the original list was only ever read by human eyes, and it missed one entry, `Mod-u` (CM's `undoSelection`, which also carries `preventDefault` ⇒ the application is passed through ⇒ **nothing happens**; the symptom is identical to "the feature was never implemented", and it hid for four months). ⚠️ **As of 2026-10-07 only this one list remains** (the second copy `故意不摘` was withdrawn: those two handlers were hooked up and moved into `撞车键位` per the convention written down at the time—**a keybinding can have only one owner**). ⚠️ It is **pure** (does not import CM, does not import DOM), so `tests/key-conflicts.test.ts` (**19** cases) can conversely check this list against CM's own table. The criteria and the two symptom classes ("both sides run" / "passed through") are in the file header and `docs/06` §5.43 ⑩, §5.47 |
| `editor/source-mark.ts` | **The pure string predicate for "can this inline marker be stripped" in source mode** (created 2026-09-30, BUG-57): when the selected text already carries the same pair of delimiters (`**甲**`), it returns the "strip" change and selection; otherwise it returns `null`. ⚠️ **It is a pure function and does not import CodeMirror** (so `tests/source-mark.test.ts` can test it directly); `切换行内标记` in `source.ts` is only responsible for dispatching the result. ⚠️ The return value **has three kinds** (`null` / `"不动"` / `"摘"`); merging any two of them would corrupt the user's body text—the reason is in its file header |
| `editor/caret-snapshot.ts` | **The selection snapshot the editor reports to the host** (created 2026-10-04, 138 lines, item 14): the `选区快照` type plus that read-only observer plugin (`选区快照插件(onSelection)`). ⚠️ **The measurement table in the file header is the reason this file exists**: Markdown character offsets **do not exist** at block boundaries (inserting characters at the start of a list item adds `- `; inserting characters between paragraphs adds a blank line), so the host cannot get a coordinate system that "can concatenate strings"—all the plugin can get is **the selected run of text**. ⚠️ The plugin **deduplicates by snapshot itself**: PM dispatches a transaction on every keystroke, and without deduplication that would mean one IPC round trip per keystroke. ⚠️ The type is **lent, not given**: `bridge/ipc.ts` is borrowed from here by `import type` (moving it into `bridge/types.ts` would make the "bridge" the definer of the selection) |
| `editor/command-state.ts` | The read-only observer plugin for **cursor state** (`CommandState`): whether inside a table, whether there is a selection, what the current block is, **whether overwrite mode is on** (`overtype`, added 2026-10-16). ⚠️ Feeds the toolbar highlight, the menu's second criterion, and the `OVR` badge in the status bar. ⚠️ **Adding a field requires changing three places at once: the shape / `空状态` / `签名()`**—the symptom of missing the third is "the feature really works, but the UI never updates". ⚠️ **As of 2026-09-27 there is one more, `hasHeadings`**: the **only** criterion in this table that looks at the whole document (that said, it scans only **top-level**, the same scope as `extractOutline`), used to decide whether the "Table of Contents" menu item is enabled—if decided inside the command, the menu would be enabled but clicking it would do nothing |
| `editor/insert.ts` | Several **non-command-style** editing actions: `转成任务列表` / `清除格式` / `表格删行删列删表` / `插公式块` (added 2026-09-26) / **`插目录` (added 2026-09-27)**. ⚠️ `插目录` goes through `算目录块` (`editor/toc.ts`) plus `找目录段` (private to this file, walks only **top-level** nodes): if a marker already exists, **replace the middle segment in place**; otherwise insert after the block at the cursor's level—⚠️ **when the two pieces of content are identical, return `null` (dispatch no transaction)**, otherwise every menu click would push a no-op onto the undo stack. ⚠️ The first three use the **bare functions** of `prosemirror-tables`, and `插公式块` builds the `math_block` node itself and places the selection—**none of these can be handled by `callCommand`**; the reason is in that file header. ⚠️ This cell originally said "node construction for inserting links / images", which is **stale** (corrected 2026-09-26): links and images have gone through `callCommand(toggleLinkCommand / insertImageCommand)` since 2026-09-24 |
| `editor/table-input.ts` | **Typing a table into existence** (415 lines): typing a "header row + delimiter row" turns it into a real table on the spot. ⚠️ The upstream `@milkdown/preset-gfm` input rule **recognizes only the `\|3x2\|` shorthand** and none of the standard Markdown table syntax (typing it yields two lines of ordinary text, `docs/07` item 55 ①)—the table node and saving have always been fine; **the only thing missing was this input method**. ⚠️ The criteria are written after `micromark`'s GFM table extension, **using the same ruler as when opening a file** |
| `editor/find.ts` | **Find/replace**: pure matching function `在文本里找匹配` + ProseMirror adapter + decoration plugin. ⚠️ **Read-only observer**; highlights do not enter the document or the undo stack. 📌 **Wildcards added 2026-10-16** (friend's list item 9): `FindOptions.wildcard` + `通配符转正则()`—`*` matches any number, `?` matches exactly one; **escape the whole string first, then swap those two back in**; ⚠️ **mutually exclusive** with the regex one. Criteria `tests/find.test.ts`, **53 cases** (created 2026-10-06, the BUG-67 account; the 5 cases in group seventeen are wildcards) |
| `editor/overtype.ts` | **Overwrite mode** (created 2026-10-16, 107 lines, friend's list item 12 "the INSERT key does not work"): `覆写插件()` stores the toggle in **plugin state** (`PluginKey<boolean>`), and `Insert` only flips it and **does not modify the document**; when on, typing **a single ordinary character** overwrites the one to its right (composition / multi-character input / end of line insert as usual). ⚠️ It must be ordered **before** `history` in `assemble.ts`. ⚠️ The path by which it is seen by the status bar's `OVR` is `command-state.ts::签名` (without that field it would never be displayed) |
| `editor/code-preview.ts` | **The preview below an HTML code block** (created 2026-10-16, 122 lines, user-named "if the code box language is html, show a preview directly below, like the flowchart one"): `是HTML(语言)` (pure function) + `建HTML预览()` (`{元素, 同步, 销毁}`). ⚠️ **The sandbox enables only `allow-scripts`, not `allow-same-origin`** (granting both is equivalent to no sandbox). ⚠️ Writing `srcdoc` once = swapping in a new document, so **debounce 300ms**. ⚠️ **Editing-time parts**: `.nota-code-preview` is in `editor/export.ts`'s `整块删掉` list; the same batch also removed the `div.nota-code-wrap` wrapper that occupied document flow. Criteria `tests/code-preview.test.ts`, **14 cases** plus visual inspection with the window open (`docs/06` §5.67) |
| `ui/useQuitGuard.ts` | **Ask about the unsaved ones before exiting** (created 2026-10-16, friend's list items 7/16). The second half of the two-stage flow: the host intercepts this action in `CloseRequested` and sends `nota:close-requested`; here it asks → saves → `api.window.quit()` (= `nota_quit`). ⚠️ **The first half is in `src-tauri/src/lib.rs::关窗前要问`** (two criteria: `confirm_unsaved` is on + the mirror has unsaved changes)—changing only one side gives the symptom "clicking the X does nothing" or "it exits without asking at all". ⚠️ **"Cancel" = do nothing**: the window has already been intercepted, so not finishing means staying put. ⚠️ It is hooked into `useDocuments` (`App.tsx` pastes the hard line), and is **two different things** from `closeDoc`: that one asks about "this one", this one asks about "all of them". Every displayed document title is wrapped in localized quotation marks before the three-name abbreviation. |
| `editor/scroll-into-view.ts` | **Scroll a body position into view** (2026-09-25, `07` item 48): `滚动到位置` (to the top of the viewport) / `滚动到可见` (just make it visible) / `找滚动容器` (**the only copy in the whole repo**, merged from `writing-modes.ts` on 2026-09-25). ⚠️ **Do not use `tr.scrollIntoView()`**—PM reads the browser selection, and at the moment the sidebar / find bar is clicked the selection is not in the editor, so it silently does not scroll (first click does nothing, second click works). The reason is written in the file header |
| `editor/writing-modes.ts` | **Focus mode + typewriter mode**: decorations (dim sibling blocks / current line) + proximity scrolling. ⚠️ Read-only as above; both toggles **can be flipped at any time without rebuilding the instance**. ⚠️ **As of 2026-09-25 only half of focus mode is here**—the other half is "collapse the shell" (menu bar / sidebar / plugin bar / tab bar / status bar), in the "immersive mode" section of `ui/useImmersive.ts` and `styles/app.css`; only the two together make what the user sees when pressing `F8`. 📌 **2026-11-28**: typewriter centering is deferred to the next animation frame so native `scrollIntoView` cannot override it. Focus mode decorates only the caret path and lets CSS dim siblings, reducing selection work from the top-level block count to nesting depth. |
| `editor/large-doc.ts` | Shared long-document thresholds. Viewport hydration starts above 100000 document positions; optional feature suspension has a separate 1500000 threshold so lightweight virtualization never silently degrades editing features. |
| `editor/viewport-visibility.ts` | Shared near-viewport observer and scroll-anchor helper. Registrations wait until the editor has been laid out, one `IntersectionObserver` serves each scroller, and near work is coalesced after scrolling settles with an 8 ms frame budget. |
| `editor/lazy-prism.ts` | Code-block syntax decorations for long documents. Small documents keep eager highlighting; long documents start with no token decorations and add one code block on demand after viewport entry. Batched requests run after an 80 ms idle delay. |
| `editor/heading-id.ts` | Assigns heading ids while Markdown is parsed, avoiding a full-document post-parse repaint. Later id changes are limited to transactions that touch a heading and run after a 300 ms idle delay. |
| `editor/markdown-change.ts` | Debounced Markdown change delivery. It avoids the stock listener's initial full-document serialization and emits only after an actual edit. |
| `editor/live-toc.ts` | Renders a live table of contents from document headings. Plugin state tracks whether a `[TOC]` paragraph may exist, so documents without one avoid walking headings or top-level blocks on every transaction. |
| `editor/link-edit.ts` | The **link** family (created 2026-10-07, items 96 + 102): `装链接` (`linkSet`: writes "name + address" into the document) and `摘链接` (`linkRemove`: strips only the markers, text unchanged). **Three layers**: pure strings (`链接落点` / `源文链接区间` / `源文链接` / `摘源文链接`) → PM document (`链接区间` / `建链接事务` / `摘链接事务`) → a single `Editor`. ⚠️ **The upstream `toggleLinkCommand` only applies the mark and inserts not a single character** (with an empty cursor it only sets `storedMarks`), so "put the cursor in an empty spot and click insert link, and nothing appears on screen"—what this piece adds is exactly "write the text in as well". ⚠️⚠️ **When the address is empty or a dangerous protocol (the `javascript:` family), write no link and fall back to plain text** (the user's typed text is not lost, and not a single executable link enters the document; **the same answer** as `url-link.ts`'s auto-detection). ⚠️ **Consecutive sibling nodes with the same address are merged into one**, and **code blocks yield `null`**; the link-building transaction removes only the link storage mark and does not clear other formatting such as bold. ⚠️ Source mode calls **the same set of pure functions** (the two `case` of `source-commands.ts`). The **35** test cases are in `tests/link-edit.test.ts` |
| `editor/keyboard-experience.ts` | **Keyboard experience optimization** (created 2026-11-05, default on in settings): at link boundaries, show a non-editable preview first; after clicking or pressing an arrow key, show the native `<input>` source layer and color `[标签](地址)` separately using the underlying mirror. Under WebKitGTK, a nested contenteditable inside a widget cannot reliably receive focus, so the real editing control uses an input; multi-level `requestAnimationFrame` waits to be mounted before focusing and setting the character insertion point. Exiting edit mode when the document changes leaves text just after a completed link outside the link; when the trailing DOM insertion point is off by one, dispatch the transaction using `link.to` instead. Labels use the link color, URLs use the body text color with underline, and punctuation uses the body text color. Width is measured in actual pixels and re-measured; Vim and the body's custom-drawn cursor stop drawing in edit mode. Underlying links are not atomized. Images likewise show a source box when timed. Criteria `tests/keyboard-experience.test.ts` **16 items** |
| `editor/instant-render.ts` | The ProseMirror plugin that "fades the Markdown markers of the block containing the cursor." Since 2026-10-25, heading blocks no longer show the `H1`…`H6` badge; heading syntax appears as `.nota-heading-prefix` only before Enter. Blockquotes, unordered lists, and code fences now use theme-overridable custom-drawn SVG, vertically centered relative to the block |
| `editor/mark-hint.ts` | **Hint plugin and transaction orchestration for all inline markers**: bold, italic, inline code, strikethrough, highlight, superscript, subscript, and underline are all displayed as real atomic nodes with document positions showing the left and right source symbols. Each character is its own node, and `**` can move and delete character by character, so both `**1*|*` and `**|1**` are valid positions. After fully typing `**1**`, the cursor lands after the right group; moving in Typedown's source-character order, moving left from subsequent body text first stops at the outer closing group, then enters `**the*|*`, `**the|**`, and the body text; pressing Left from the start of the body text first stops at `**|1**`, then leaves the entire group to the start of the line. Inactive tokens are no longer deleted from the document tree but are hidden at zero width by decorations, preventing two valid boundaries from collapsing into the same DOM cursor position. Since 2026-11-02, every delimiter input synchronously parses the entire paragraph instead of waiting 24ms; stock emphasis/strong/inline-code input rules are still filtered out. Composition transactions do not rewrite the current paragraph, and IME mistakenly landing on a boundary is still moved back outside. Since 2026-12-13, a selection moving to another block first normalizes the block being left, so a mobile touch that places the caret elsewhere promotes a complete literal pair such as `**1**`. Test cases are in `tests/mark-hint.test.ts`, `tests/mark-hint-syntax.test.ts`, and `tests/inline-editing-rewrite.test.ts` |
| `editor/inline-edit.ts` | **Inline source editing state machine**: handles source-order navigation, Backspace, Delete, and delimiter input. Backslash goes through `insertPlainInlineText`, and all content always remains in ordinary text nodes, without atomizing adjacent `$` or other punctuation. When autocomplete is off, each key writes only one character; when on, pairing follows Typedown thresholds. Auto-inserted multi-character closing runs are stepped through one document position at a time without rewriting source, preventing extra closing stars and keeping the caret inside surrounding text. |
| `editor/inline-caret.ts` | **The sole entry point for inline atomic boundary coordinates** (2026-11-01): `exactTextSelection` / `textblockDepthFrom` / `adjacentSyntaxTarget`. ⚠️ `TextSelection.near()` may legitimately snap inside a node for `content:"text*"` inline atoms; exiting formula source before and after the node and crossing syntax atoms must use precise coordinates. `mark-hint.ts` and `math-view.ts` share this layer. |
| `editor/inline-delimiter.ts` | **Pure logic for inline delimiter parsing**: tries strong markers, italics, inline code, highlight, strikethrough, HTML underline, superscript and subscript in order, otherwise keeps the literal characters. Strong markers end at the nearest closing delimiter of the same width, so the first half of `**Tauri 2*. Approach **Typora**` is strong and the following `Typora**` remains literal. Backslash only escapes ASCII punctuation allowed by CommonMark, so `\LaTeX` / `&\LaTeX$` will not be consumed as `LaTeX`; internal formulas, links, images, and inline code will not be consumed by raw string reconstruction. Criteria `tests/inline-delimiter.test.ts` 7 items. |
| `editor/mark-hint-source.ts` | **Inline syntax nodes and whole-paragraph source reconstruction**: `notaSyntax` spec, visible node serialization, escape nodes, disabled-marker filtering, and whole-paragraph re-parsing. Inactive syntax nodes remain zero-width via `nota-syntax-hidden` decorations, and the nodes themselves remain in the document tree, preserving the two cursor boundaries before and after the closing group just like Typedown's hidden tokens. `normalizeInlineBlockAt` can normalize the text block the selection just left without moving the new selection back into it. No view state; called by `mark-hint.ts` and directly verified by Node tests. 📌 2026-12-25: `serializeInlineBlock` writes `notaEscape` atoms back as `\\<symbol>` and records document-to-source offsets for both atom boundaries, so normalization and later rewrites keep literal escapes stable. |
| `editor/inline-escape.ts` | **Inline backslash escape preservation** during the remark parse pass: `preserveInlineEscapes` splits CommonMark escapable punctuation into `notaEscape` nodes using source offsets, including continuation lines inside lists and blockquotes (container indentation and `>` prefixes are skipped without touching visible value whitespace). Runs before `remarkLineBreak`; criteria in `tests/inline-escape-roundtrip.test.ts` and `tests/inline-escape-editing.test.ts`. |
| `editor/core-host.ts` | **Host-neutral service contract for Nota Core** (2026-12-13): translation, debug events, spell-check requests, local image data URLs and theme CSS scoping for either the editor or HTML export surface. Defaults are safe for a browser and optional capabilities fail only when their feature is used. The module has no Tauri, UI, application i18n or bridge import |
| `editor/core-entry.ts` | **Public `@nota-md/core` entry** (2026-12-13): imports the editor baseline CSS, exposes `createEditor` / `createNotaCore`, the core version and public editor/host types. The package is built and versioned in the separate `nota-core` repository and consumed here as a dependency |
| `bridge/nota-core-host.ts` | **Tauri-backed implementation of `NotaCoreHost`** (2026-12-13): adapts application translation, debug logging, spell checking, image data URLs and document-theme scoping without moving those capabilities into Core |
| `editor/plain-syntax.ts` | **Glyph stabilization layer for incomplete Markdown punctuation runs** (created 2026-10-31): `plainSyntaxRanges` identifies consecutive unescaped `*` / `_` / `~` / `=` / `^` / backticks / `$` in the current text block, and `inlineSyntaxDecorations` only emits temporary inline decorations. CSS disables `font-variant-ligatures` / `font-kerning` for `.nota-syntax-text` and confirmed `.nota-syntax-marker`, avoiding WebKitGTK using different contextual glyphs and LCD rasterization phases for adjacent punctuation. Does not modify the document or change semantics, and explicitly skips code and link content |
| `editor/atx.ts` | **The sole criterion for "what counts as a heading"** (lenient/strict regexes + `atxPrefix()`, the entry point for text). ⚠️ All call sites ask here (outline, source mode, tab titles, body decorations, Enter-to-block), **no one else may count hashes themselves** (prefix length is computed on the fly). 📌 **Since 2026-09-30, the two body call sites also go through it**—the lenient `#你好` is therefore merged with `# 你好` into one path, see `docs/05` §4.9c |
| `editor/heading-on-enter.ts` | **Four heading states** (following Typora): when `##` has no space added, it is an ordinary entity; after the space appears, the `## ` prefix becomes semi-transparent and the body text is provisionally bolded with `.nota-heading-pending` while the caret is inside that paragraph. When the caret leaves, the paragraph uses `.nota-heading-rendered-block` and the theme heading typography; clicking inside restores the editing appearance. Enter commits a real `heading` and starts a new paragraph. Pending previews explicitly skip table cells, keeping `#ffffff` literal. A plugin state caches pending ranges; ordinary single-step edits rescan only the changed range instead of walking the entire document on every keystroke. |
| `editor/trailing-line.ts` | **Virtual final editing line** shared by both editor models. WYSIWYG keeps one empty final paragraph when the last block is non-empty or not a paragraph; the transaction is not added to history and the empty paragraph is already omitted by Markdown serialization. Source mode adds one terminal newline only while logical content exists and strips it from save/change callbacks. If deletion leaves only that newline, `sourceTrailingEdit` collapses the document to empty without adding the invisible cleanup to undo history, so an empty document shows one row rather than a phantom second row. |
| `editor/export.ts` | **HTML export**: spin up a separate offscreen read-only Milkdown instance and **extract the DOM it renders** (not write serialization again—that would lose lenient heading display and task boxes in the export), then add a shell + scoped theme CSS. ⚠️ **Since 2026-09-27, two more steps**: ① strip the pair of **TOC markers** (`is 目录标记`) in `data-type="html-block"`—`innerHTML` escapes the `<` in the markers into `&lt;`, and if left, a **visible** `<!-- nota:toc -->` would appear in the exported file; ② add `id` to `h1..h6` (using `锚点()` from `editor/toc.ts`, **the same criterion** as those `#锚点` in the TOC), otherwise clicking the exported TOC does not jump. ⚠️ Use `?inline` to reuse the editor's full CSS layer, including `video.css`, `diagram.css`, and `katex.min.css`, not a second stylesheet. ⚠️ Extracting parts is **split in two** (2026-09-27): decorations are washed out by `nota-` prefix, and **containers must be registered one by one** in `整块删掉`—missing one means it goes along with the export. HTML render/image containers are retained so `align="center"` and authored image widths survive export. ⚠️ Since 2026-09-25, the comment at `导出选项.title` hard-codes **the boundary between "export" and "save as"**: export produces **another file**, and the current document is not changed by a single byte |
| `editor/lax-heading.ts` | Handling of `#标题` recognized in lenient mode at the **serialization layer**: **do not add backslashes to hashes** (otherwise `#你好` saved to disk becomes `\#你好`, which is "auto-repair"). ⚠️ **On 2026-09-26 the display half was deleted once** (the user's exact words: "`#` that should be an identifier should not change position or size"), 📌 **on 2026-09-29 the user changed their mind and wanted it laid out as a heading**, so the decoration came back—**but moved into `heading-on-enter.ts`**; 📌 **on 2026-09-30 that appearance was overturned again** (the user wanted "same as `# 你好`, only becomes a block on Enter", and "lay out at that level's font size" was deleted that day, see `docs/05` §4.9c). ⚠️ **This file has only one export left, `不转义行首井号`** (`create.ts` imports it into the serialization extension, and `tests/math-view.test.ts` group seven covers it). ⚠️ The file itself **must not be deleted**; deleting it causes `#你好` to be saved with backslashes |
| `editor/task-list.ts` | Task item checkbox: `- [x]` draws the box, clicking it checks it, and a new item created by pressing Enter **does not inherit the check** |
| `editor/code-block.ts` | Code-block NodeView. In long documents, viewport entry creates only the lightweight language chrome, preview and syntax highlight. CodeMirror is created only when the block receives focus, a click, or a document selection. Long-tail language tables remain on demand. On 2026-12-12 Enter on a paragraph containing only a bare fence converts it and focuses the new block. NodeView selections clamp inclusively to the source length, so entering from the paragraph below lands after the final character. Formula fences listen for `nota-doc-theme-changed` and rerender their preview in place when the document theme changes. |
| `editor/code-block-meta.ts` | Extends the code-block schema with the full GFM fence info string. The first token remains `language`; the rest is preserved as `meta`, round-trips through Markdown and exports as `data-meta`. |
| `editor/gfm-table.ts` | Normalizes GFM table bodies before ProseMirror conversion: rows are padded or truncated to the header width and header-only tables do not gain a synthetic body row. |
| `editor/code-block-change.ts` | Minimal-change algorithm for PM→CM text synchronization, an independent thin module, avoiding static import of CodeMirror by the main package just to use this algorithm |
| `editor/code-block-boundary.ts` | **Document cursor landing points at the start and end of code blocks** (2026-11-03): only at the absolute start of the source do `←` / `↑`, and at the absolute end do `→` / `↓`, move outside the block; middle positions are always left to the inner editor to move the cursor. If the code block itself is the first or last block of the parent container, an empty paragraph is inserted as the real landing point. Shared by ordinary code, LaTeX/Math, Mermaid, and `$$` formula blocks. Since 2026-12-12 it also exports `createBareFenceBlock`, the pure transaction that turns a paragraph containing only a fence into an empty code block selected at its first position. `clampCodeBlockSelectionOffset` keeps the exact source end selectable when ProseMirror hands a NodeView selection into CodeMirror |
| `editor/code-block-lift.ts` | Pure node conversion for Backspace at the start of a code box: split `code_block` by newline into `paragraph[]`, preserving empty lines; does not touch `EditorView`, shared by NodeView and DOM-free tests |
| `editor/deferred-snapshot.ts` | **Delayed full-text snapshot for large-file source input** (created 2026-10-25, pure timer utility): continuous input keeps only one pending timer, which calls `getMarkdown()` once when it expires; `cancel()` handles unmounting, and `flush()` is left for callers that need immediate delivery. ⚠️ Save, export, and mode switching **do not go through this timer** and must read the editor directly, otherwise the last input is lost. Criteria `tests/deferred-snapshot.test.ts` |
| `editor/refractor-runtime.ts` | **On-demand loading layer for the long-tail code language table**: `ensureFullLanguageTable()` shares one `import("refractor/all")`, and retry is allowed after failure; `languageTableReady()` is only for tests and diagnostics. The language selector loads and redraws the list when opened, and code blocks load only when using a language not yet registered, avoiding hundreds of parsers resident for ordinary c/js/ts/python documents. Criteria `tests/refractor-runtime.test.ts` 5 items |
| `editor/code-block-cm.ts` | **CodeMirror in code blocks** (created 2026-10-06). It passes the page CSP nonce through `EditorView.cspNonce`, so gutter and line-number styles load in Tauri's macOS and Windows webviews. 📌 **Font policy of 2026-10-23**: CM baseTheme itself writes `font-family: monospace` for `.cm-scroller`, so the theme cannot write only `inherit`; `.cm-scroller` / `.cm-content` / `.cm-line` all explicitly use `var(--font-mono)`. Since 2026-11-04, start and end are judged by **line**: `←` / `↑` at any column of the first line calls `leaveHeadCell`, and `→` / `↓` at any column of the last line calls `leaveTailCell`; a single-line code block is both first and last. The loading textarea also handles the same four keys. Since 2026-11-08, brackets and quotes still auto-pair, but backticks remain single-character literal input. ⚠️ The whole-line clipboard layer (`整行剪贴`/`落剪贴板` + `记按键`): with no selection, `Ctrl+C`/`Ctrl+X` operate by **whole line**, and handle WebKitGTK dispatching `copy`/`cut` repeatedly. Since 2026-12-20 embedded editors mount `drawSelection()` so focused multi-line selections paint through the selected newline to the right edge while excluding the gutter; the shared Nota caret hides CodeMirror's own cursor layer. |
| `editor/caret-geometry.ts` | Shared caret height, centering and real-font measurement. WYSIWYG keeps natural heading metrics and clamps tall atom rectangles; CodeMirror caps its line box to the glyph-sized caret while scaling with the current line's computed font. |
| `editor/caret-layout.ts` | Shared layout pulse for fixed caret coordinates. It observes the editor shell, panel state attributes, transitions, viewport resizes and font loading, then recomputes throughout the panel-motion window. |
| `editor/composition-caret.ts` | Shared IME composition tracker. It records changed text nodes and resolves the end of the active preedit string even when the platform selection remains at composition start. |
| `editor/diagram-view.ts` | Diagram NodeView with a source editor and rendered preview. Long-document diagrams render once after viewport entry and stay rendered. A newly typed Mermaid fence selects the node and focuses its source; Backspace in the following empty paragraph deletes the diagram, and ArrowUp/ArrowDown enters it from either adjacent paragraph. Empty diagrams show only the compact "Empty" state, while the shared code-block language picker can switch to another diagram or convert the block back to ordinary code. Pending source is flushed before Markdown serialization, so Ctrl/Cmd+S saves invalid source exactly as written. Failure displays the dedicated Mermaid 11.12.0 native bomb diagram, preserving its 2412x512 geometry and 512px native maximum width, followed by the full visible `ERROR: ...` parser message in the document danger color. |
| `editor/diagram-render.ts` | **Mermaid rendering layer**: serializes global Mermaid configuration, derives light/dark, accent and danger colors from the body theme, LRU cache, and dynamic loading. Mermaid 13 remains the parser and renderer for valid diagrams. On failure it calls the isolated Mermaid 11.12.0 error-diagram compatibility module in `@nota-md/core`, never patches the installed dependency, and colors both graphic and text from `--danger`. Rendering never writes back to the document. |
| `editor/lang-picker.ts` | **Code block language selector**: custom-drawn dropdown supporting icons, input filtering, and the full language table. The popup is mounted on `document.body` and must be removed when the NodeView is destroyed; keyboard/click/click-outside dismissal and context-menu yielding logic remain unchanged |
| `editor/fence-lang.ts` | **Language completion when typing a fence**: typing ``` + 前缀立刻显示最多三项候选；`mat` 固定为 `math` / `mathematica` / `matlab`。确认前不改文档，Enter / Space / 点击后才换成 `code_block(language)`（Tab 插入真 Tab，不参与补全）；↑↓、Esc 与点外关闭都已接上。📌 **2026-10-31**：候选首次出现时按需加载完整语言表；到货后原地重画候选，因此长尾语言仍可补全，普通文档却不需要常驻它们。⚠️ 2026-10-25 起按键处理挂在编辑器 DOM 的 `keydown` capture 上：候选显示后 Enter 优先提交，不再被普通段落换行抢走；`isComposing` / `keyCode 229` 仍留给输入法。弹层复用语言图标并挂 `document.body` in an ordinary paragraph |
| `editor/lang-icon.ts` | **The sole entry point for `languageIcon(lang)`** (271 lines): "ask for the real icon first, fall back to the badge if unavailable" is contained in this one function. ⚠️ Badge = rounded small square + letter abbreviation + the language's representative color, **all 400 language ids have one** (the fallback is the main path, not an edge case: no icon set covers everything); real icons are in `lang-icons-real.ts` |
| `editor/lang-icon-registry.ts` | **Asynchronous registration layer for real language icons**: draw a lightweight badge on the first frame, then upgrade in place to the color logo when the `lang-icons-real` chunk arrives; the language selector waits for the full table |
| `editor/html-sanitize-policy.ts` | **Pure whitelist for block-level HTML**: allowed tags, attributes, dangerous tags, and URL protocol criteria; no DOM, no DOMPurify, directly unit-testable. Since 2026-12-12 it allows the extended inline set `bdo` / `cite` / `dfn` / `rp` / `rt` / `ruby` / `strike` / `time` / `tt` / `wbr` plus the `dir` / `datetime` attributes; the focused browser E2E mounts one block containing all of them and checks that sanitization keeps both elements and attributes |
| `editor/html-sanitize.ts` | **On-demand DOMPurify runtime layer**: loaded only when the first HTML block renders, keeping the sanitization library out of the main startup path |
| `editor/lang-icons-real.ts` | **The real-icon half** (276 lines, 2026-09-26): 93 color logos, **byte-for-byte** copied from vscode-icons tag `v12.19.0` (MIT, `THIRD-PARTY.md` §6), with fetching and verification in `tools/fetch-lang-icons.sh` (`--verify` reconciles against `SHA256SUMS`). ⚠️ **Not a single byte of that batch of `.svg` may be changed** (not even "adjusting colors while at it"); the premise of being able to verify at a glance is exactly this. ⚠️ A missing language in this file **is not an error**—most of the 400 ids will never be pasted by anyone ⚠️ **On 2026-10-16, `代表语言(id)` was added**: the first id in the same group is the representative of that family (the dropdown shows one row per family based on it, solving "duplicate language types"). |
| `editor/smart-punctuation.ts` | **Smart punctuation and quote pairing** (created 2026-09-27, extended 2026-10-23): `--` → `–` / `---` → `—` / `...` → `…`; quotes in the `input` tier are uniformly handled by `handleTextInput`: at line start or after a left boundary, insert a pair of quotes at once; pressing again before the auto-inserted closing quote only steps over it; when text is selected, wrap it in a pair of quotes and preserve the selection; a single quote after a letter still becomes an apostrophe. ⚠️ Em dash and ellipsis are still three input rules; quotes **no longer register input rules**, otherwise the input rule would first insert a single character and the pairing plugin would not see the original selection. ⚠️ The `render` tier still only draws and does not write, and the export path must not pass it; `off` / `render` do not install quote pairing. ⚠️⚠️ **Read `是横线骨架行` before changing**—without it, when typing `---` the second minus is replaced and the divider can never appear. Criteria `tests/smart-punctuation.test.ts` **43** items |
| `editor/auto-correct.ts` | **Auto-correction** (2026-09-27; two old defects fixed by browser E2E on 2026-11-01): a fixed English misspelling table (about forty entries) + one input rule (acts only at the trailing whitespace of a word). ⭐ One criterion for inclusion: **the lowercase form is not a word in English** (so `cant`/`wont`/`wether`/`lets`/`its` are all excluded). ⚠️ Does not touch Chinese, and does not do grammar checking or sentence-initial capitalization. 📌 Trigger characters now include ordinary space, Tab, and the NBSP generated by browser contenteditable; the original whitespace is explicitly preserved on replacement. 📌 `end` in `InputRule` is the coordinate before the trigger character is inserted, and must not be decremented again as "after insertion" (BUG-80). Criteria `tests/auto-correct.test.ts` **21** items, browser path in `e2e/main.ts`. |
| `editor/auto-pair.ts` | **Optional bracket and quote pairing** (2026-11-01): half-width `()` `[]` `{}`, common full-width brackets and quotes auto-insert closing delimiters; only step over plugin-inserted closing delimiters, Backspace on empty pairs, wrap selections, and Tab/Shift+Tab stepping over. During IME composition, the document is not touched at all; after `compositionend`, wait for ProseMirror to take back the committed text, then insert the closing delimiter, step over an existing closing delimiter, or wrap the original selection. Controlled by `settings.editor.auto_pair` (**default off**); the same switch also authorizes `inline-edit.ts` to insert Markdown delimiters. When off, both entry points never append characters the user did not press. |
| `editor/headings.ts` | **Outline extraction** (created 2026-09-27, about 100 lines): `extractOutline` + `OutlineItem` **moved wholesale** from `ui/outline.ts`. ⚠️ The reason is **dependency direction**—`src/editor/` never imports `@/ui/`, while the "table of contents" (`editor/toc.ts`) and the sidebar "Outline" page need the same criterion. Two consumers: `ui/Sidebar.tsx` / `editor/toc.ts`. ⚠️ **2026-10-04 (item 63)**: skipping the front matter at the beginning now uses `前置块行数()` from `editor/front-matter.ts`—**only one criterion remains** (the strict one), so "what the outline hides" and "what the editor hides" no longer disagree; ⚠️ In the same batch (item 32), the rationale at the top of the file for "why not consume the debounced mirror" was **changed to the truth**: it does consume it; this is a trade-off |
| `editor/toc.ts` | **The plain-text half of the table of contents (TOC)** (created 2026-09-27, about 200 lines): `生成目录` / `锚点` / `算目录块` / `找目录` / `替换目录` / `是目录标记`. ⚠️ The shape is **an ordinary markdown list**, sandwiched between comment markers (`<!-- nota:toc -->` / `<!-- /nota:toc -->`)—not particle nodes, so the schema need not change, and it is visible in source mode. ⚠️ **It is a snapshot** (clicking again = update in place, not live following; the reason is at the top of the file). ⚠️ Clicking links in the editing area **does not jump**, but it does jump in exported HTML |
| `editor/emoji.ts` | **Emoji shortcodes + completion panel** (2026-09-27, about 924 lines): **503** shortcodes (eleven categories) + one input rule (`:smile: ` + space → 😄) + a candidate panel mounted on `document.body`. ⚠️ **One switch controls two things** (`settings.editor.emoji_autocomplete`)—both replacement and the panel mean "the editor interferes with the user's emoji input", and splitting them would only make people "turn one off and the other still pops up". ⚠️ `输入规则正则` is an **exported constant**, and tests use the same one to check every shortcode in the table (preventing dead rows that "can be selected in the panel but can never be typed"; quantifier `{1,}`, because the table contains `:x:` / `:v:`). ⚠️ **The panel only draws and does not modify** (not a single byte of the document tree is changed), coordinates are computed on the fly; mouse `mousedown` + `preventDefault()`, keyboard `handleKeyDown`. ⚠️ **Read `tr.getMeta(emoji补全键)` first in `apply`**: up/down keys only change the highlight and do not change the document (without reading meta, the prefix resets to 0, symptom "pressing ↓ does nothing"). ⚠️ **Read-only instances do not mount the panel**. Criteria `tests/emoji.test.ts` **32** items |

| `editor/image-attrs.ts` | **Image loading fallback** (2026-09-24, P0): the upstream preset omitted `\|null`, so images without a title **are dropped as a whole node at load time** (open a document with images → save → images gone). A `$remark` plugin that erases `null` to `""` on the mdast. ⚠️ **Read-only instances must also mount it** (export and review surfaces) |
| `editor/math-macros.ts` | **The physics macro package table** (2026-09-24): 108 macros + one renderable sample per macro, made into a KaTeX `macros`; plus a `PHYSICS_EQUIVALENTS` comparison table (macro form vs handwritten equivalent TeX). ⚠️ There is no official physics, and `katex-physics` (2019) is **deliberately not cited** (no LICENSE); the table is written by Nota itself. **What can and cannot be written is itemized in `docs/10` §11.1** |
| `editor/math-view.ts` | Inline and block formula editing with MathJax preview. In long documents a formula stays virtual until it approaches the viewport, then renders once. The full source/editor panel exists only while selected or clicked. A block formula exposes the same shared code-language picker as a code block; selecting a language converts the formula into that fenced code language. 📌 2026-12-25: ArrowUp/ArrowDown in the focused inline math source consume the visible LaTeX suggestion list first (moving the selected item and keeping focus); when no suggestions are open they leave the input and move to the previous/next visual line through `plugin-vim-text.ts::verticalMove` (soft-break lines first, then adjacent text blocks), restoring ProseMirror focus; when no adjacent line exists the key is consumed and focus stays in the input. Shift+arrows and IME composition remain native. |
| `editor/math-view-deferred.ts` | Long-document tier controller for formulas. It owns the virtual, rendered and editing DOM modes, click promotion, one-screen visibility observer, size preservation and stale-render invalidation. Keeping it separate prevents the main NodeView from crossing the source-file line limit. |
| `editor/math-inline-measure.ts` | **Inline formula source sizing**: first make the `max-content` ruler display the current source, then take the actual boundary width and add 1px cursor margin; re-measure after font `ready` / `loadingdone`. The ruler's letter-spacing and word-spacing are explicitly zeroed to prevent the document theme's CJK punctuation spacing from making the ruler wider than the input box. Do not estimate proportional fonts by character count or `ch` |
| `editor/math-inline-events.ts` | **Native input/IME event layer for the formula source box** (2026-11-04): during composition, only update the control layout and do not dispatch to ProseMirror; after `compositionend`, commit the final source and restore input box focus/cursor. Enter, Escape, and arrow keys in composition state are first yielded to the input method |
| `editor/math-render-target.ts` | **Asynchronous MathJax rendering for reusable targets**: each write carries a version number and only the latest source is accepted; shared by body render cells, review widgets and hover previews. Theme changes schedule a fresh render. |
| `editor/math-view-source.ts` | Pure read/write layer for formula source: inline reads from content, block reads from `attrs.value`, writes back by node type; read-only upstream DOM and error text also live here. No NodeView state, avoiding silent character loss when source positions are written incorrectly |
| `editor/math-schema.ts` | **Lightweight schema for math nodes**: preserves `math_inline` / `math_block`, remark parsing and serialization, without statically importing a renderer. Inline formula parsing uses `addNode` to add directly, and **must not** go through `openNode().addText().closeNode()`: Milkdown's `closeNode` clears the current mark, so `**a$x$b**` gets truncated into `**a**$x$b` (BUG-81). `mathjax-runtime.ts` loads the typesetting engine after the window is revealed. |
| `editor/math-options.ts` | Shared render options passed from the editor context to display math, formula fences, suggestions, review widgets and export. |
| `editor/mathjax-engine.ts` | MathJax 4 document adapter. Uses SVG output by default and CHTML when a document theme supplies a custom math font. Generated CHTML styles inherit Tauri's page CSP nonce; parsed MathJax inline layout and TeX kerning declarations are re-applied through CSSOM after `innerHTML` because WebView2 ignores `unsafe-inline` when a nonce is present. Custom-font CHTML glyphs disable MathJax's metric-based `clip-path` so tall glyphs such as the `\LaTeX` wordmark are not cut in half. Includes error recovery, glyph box fitting and themed font re-measurement after the configured fonts load. |
| `editor/mathjax-runtime.ts` | Lazy MathJax runtime and deduplication layer. `preHotMath()` warms the engine after the window appears; on-demand requests still work without the reveal event. Detects the target's effective `--font-math` and selects CHTML only when it differs from the root default. |
| `editor/knuth-plass/` | WYSIWYG paragraph line-breaking optimizer. `measure.ts` measures rendered items, `rules.ts` applies Latin and CJK break rules, `solver.ts` computes the penalty-aware optimal plan with TeX-style line demerits, and `plugin.ts` applies decoration-only results without changing document text or undo history. |
| `editor/micromark-math-html-placeholder.ts` | The production build replaces the unused HTML branch of `micromark-extension-math/lib/html.js`; that branch originally statically imported KaTeX, which would drag the math engine back into the first screen |
| `editor/math-input.ts` | **Typing rules for formulas** (288 lines, 2026-09-26; ⚠️ **from 2026-09-27, "what you type is what is stored"**—each of the two rules carries one extra `dollars` parameter, `$$x$$` is still stored as `$$x$$`, the mechanism is in `math-delim.ts`, test cases **28**): one each for `$$x$$` and `$x$`, which turn into a `math_inline` on the spot after typing. ⚠️ **The upstream `mathInlineInputRule` was filtered out by reference** (`create.ts`, the same technique as the title's `wrapInHeadingInputRule`): its regex does not recognize `$$…$$`, and when the user types up to `A$$bb$` the tail is already enough to match, instantly producing "text `A$` + formula `bb`"—**this is the root cause of "inline `$$…$$` cannot be typed", unrelated to the parser** (the parser already recognizes it). ⚠️ The `$…$` rule has only **one** guard left: if immediately preceded by **still `$`**, back off (⚠️ on 2026-10-04 a second guard "a value immediately adjacent to whitespace does not count as a formula" was added and **retracted entirely the same day**—it also judged common forms like `$ \LaTeX $` as plain text, and the user made the call; both criteria are recorded in `docs/05` §4.17 ⑦). ⚠️ **The same 2026-10-04 batch also removed upstream's `mathBlockInputRule`** (`/^\$\$\s$/`: "`$$` + **one space**" would conjure an **empty** formula out of nothing), replaced with `公式块回车` (`$prose` + `handleKeyDown`, four guards)—upstream's own comment says "press **enter**" but the implementation does not match the comment. Test cases are in `tests/math-input.test.ts` (**28**, the third and fourth groups are these two items) |
| `editor/math-commands.ts` | **The LaTeX command candidate table and four pure functions** (435 lines, 2026-10-04, the **pure-logic half** of the user-requested "add LaTeX command completion"): `建命令表(有physics)` / `找当场(源, 光标)` (scan letters backward from the cursor; only an **odd number** of backslashes before it counts as a command head—`\\` is a newline, not a command head) / `挑候选(表, 词, 上限)` (**prefix matching only, no fuzzy matching**) / `套用(...)` (the cursor falls inside the first `{}`). ⚠️ One hand-written column plus the 216 physics entries **derived from KaTeX's `PHYSICS_MACROS`** (argument count taken from the maximum index of `#n`); ⚠️ **`\div` has two same-name entries** (the hand-written table is the division sign, KaTeX physics is divergence); when physics is enabled, **the latter overrides the former**, at the cost of not seeing the "÷" hint. ⚠️ **The popup height recognizes only one limit number**: the CSS side originally had a pixel `max-height` configured by estimation, and visual inspection measured that it only fit nine entries, so it was deleted (BUG-63). ⚠️ **Samples must "stand on their own"**: leaving an empty string relies on the "same as the name" fallback, and `\right` cannot be rendered without the paired `\left`—KaTeX draws the red error text into that cell (BUG-64), and its sample has been changed to `\left. x \right)`. 📌 **2026-12-25**: the hand-written table expanded to cover common words and symbols including `\LaTeX`, `\TeX`, math fonts (`\mathbb`, `\mathcal`, `\mathbf`), function names (`\sin`, `\cos`, `\log`, `\limsup`), relations/arrows (including aliases such as `\leq`, `\implies`) and delimiters; `candidateLimit` is now `20` while the bare-`\` common set remains the same 10 entries, so prefixes such as `\l` show `\LaTeX` and `\li` shows `\limits`. Test cases **37** are in `tests/math-commands.test.ts` |
| `editor/math-suggest.ts` | **The DOM tree of the command candidate popup** (379 lines, 2026-10-04): create elements, swap content with input, ↑↓ to select, Enter/Tab to accept, clicking an entry also accepts, Escape only closes the popup. ⚠️ **Mounted inside the formula's own NodeView tree** (absolutely positioned), unlike `lang-picker.ts` which mounts `document.body`—gets theme variables for free, no need to compute screen coordinates, and **runs under a fake DOM** (`tests/fake-dom.ts` has no `body`/`window`/`getComputedStyle`). ⚠️ This layer **does not touch the document**: the computed new source is handed back to `math-view.ts` via `收下后`, and **keyboard and mouse go through the same entry point** (earlier the keyboard path forgot to call `收下后`, with the symptom "pressing Enter does nothing"—caught on the spot by tests, see `docs/07` BUG-60). ⚠️ The inline tier is built with `span` (the entire NodeView lives inside a `<span>`, and `div` is illegal nesting). Test cases **27** are in `tests/math-suggest.test.ts` |
| `editor/math-delim.ts` | **Inline formulas use several `$` and are written back as-is on save** (419 lines, 2026-09-27; **a fourth cell was added on 2026-10-04**, the user decided "preserve `$$`"): `$$x$$` is stored **still as `$$x$$`**. ⭐ **All three places are indispensable; missing any one silently fails** (no error, no visible change on screen): the parsing pass has a `$remark` plugin that counts the leading `$` by **source offset** → the `math_inline` spec **gains one `dollars` attribute** (default 1) + two `runner` carry it over → serialization **selects one of upstream's ready-made handlers** by this number. ⚠️⚠️ **Do not modify the spec with `mathInlineSchema.extendSchema`** (`plugin-math@7.5.9` ships its own `@milkdown/utils@7.5.9`, and that `extendSchema` **moves the node to the end of `nodesCtx`**, while what it modifies is **the same `nodesCtx`** as the top-level one); here it is rebuilt with the top-level `$nodeSchema`. ⚠️ The typing path **does not go through the first step** (`math-input.ts` stamps it on the spot); paste/drag falls back to the default 1 (intentional). ⚠️ **The fourth cell `不转义美元` from 2026-10-04** (BUG-59): upstream escapes **every `$` in the body** (`价格 100$ 起` ⇒ `价格 100\$ 起`), and this layer restores it—the criterion is "all `$` of this paragraph are in this single text node", see §4.17 ⑥ and the file header. Test cases **47** are in `tests/math-delim.test.ts`. ⚠️ **There was also a fifth cell `收严公式` on 2026-10-04 ("`$…$` with a value adjacent to whitespace is restored to body text")—it was retracted entirely the same day it was added**: it also judged common forms like `$ \LaTeX $` as plain text, and the user decided on the spot to "retract the whole thing". Those 131 lines have been deleted cleanly, the `create.ts` chain went from four back to three, and the behavior **returns to the upstream default (any `$…$` is a formula)**; the cost (in WYSIWYG, saving trims whitespace at both ends of the value) and the history are recorded in `docs/05` §4.17 ⑦. ⚠️ It **had incidentally fixed** the example in backlog item 54 (`价格 $100 和 $200 元`), and after the retraction **that item reverted to unfixed**; ⚠️ **on the evening of 2026-10-04 item 54 was fixed separately** (`editor/math-currency.ts`, on **the parsing side**, unrelated to this cell) |
| `editor/math-currency.ts` | **`$` does not count as a formula when written as money** (283 lines, 2026-10-04, `docs/07` item 54): `价格 $100 和 $200 元` originally conjured a formula out of nowhere on screen (**stored bytes unchanged**, just looked wrong). ⭐ **It wraps the tokenizer, not the mdast layer**—the mdast layer only has "the pair upstream has already configured" and cannot compute "where to back off to when mismatched"; the typical consequence of forcing it is swallowing `50，公式 ` into the formula; wrapping the tokenizer means **backing off to body text = rejecting this pair**, and the rest is left to micromark to rescan itself. ⚠️ **The criterion is not the sentence originally recorded in the backlog** "if `$` is immediately followed by a digit, do not recognize it"—that sentence alone would harm real formulas (`$2+2$ 和 $x$` ⇒ after the first one is rejected, **the one to its right takes over as the opening delimiter**, and the whole `2+2$ 和 ` becomes a formula); now it is **a threshold + Pandoc rules 2 and 3** (threshold: the opening has only one `$` and is immediately followed by a digit; after passing the threshold, either "the right side of the closing is a digit" or "the left side of the closing is whitespace"). ⚠️ **`$ \LaTeX $` does not even enter the threshold ⇒ renders as before** (the retracted criterion in §4.17 ⑦ is untouched byte for byte). ⚠️ **Three things for mounting; missing one silently fails**: **fetch on the spot** from `this.data("micromarkExtensions")` the upstream `mathText` (do not import `micromark-extension-math` yourself to create one) / wrap a layer (in the shadow, record in **O(1)** the leading `$`, the first non-`$`, and the last two) / **disable the upstream one by name** (`disable: {null: ["mathText"]}`, ⚠️ the cost is that our own one cannot use this name, so the `name` of the wrapper copy must be removed). ⚠️ **Must be ordered after `remark-math`** (if ordered before, the upstream one is not yet in the table, and mounting is in vain). ⚠️ **Two known differences** (the user decided "write them into known differences, no toggle"): changes the parse result of already-saved documents; `$100 和 200$ 元` is not recognized and **remains a formula as before**. Test cases **23** are in `tests/math-currency.test.ts` |
| `editor/inline-marks.ts` | **The full set of four inline marks: highlight / superscript / subscript / underline** (901 lines, 2026-09-27): four `$markSchema` + `$remark` parse annotations + each one's `toMarkdown` + input rules + the save-side `handlers.text`. ⚠️ These four **have no native syntax** in modern markdown (`==高亮==` is an extension, the other three are HTML tags), so **missing any of the four layers silently fails**. ⚠️ In `标记规格`, **`标签` (the PM mark name / the key of `CommandState`) and `html标签` (the element name actually rendered in the editing area) are two different things**—the original dual use of one field made the editing area render self-made elements like `<highlight>` and lose the built-in typesetting of `<sup>`/`<sub>` (split on 2026-09-27). ⚠️ There are only three toggles (`highlight`/`superscript`/`subscript`, from `MarkdownSettings`), and **underline has no toggle** (intentional). Criteria `tests/inline-marks.test.ts` **37** |
| `editor/html-block.ts` | **Document nodes for block-level raw HTML and HTML comments** (2026-09-27): a `<div>x</div>` / `<!-- 注 -->` on its own line yields an atomic node of `group:"block"`. ⭐ **Fixing a real defect: the whole document would not open**—`remark-parse` produced HTML on its own line as a direct child of root, while the preset's `htmlSchema` is an inline node and `doc.content` is `"block+"`. 📌 **2026-10-25 compatibility with the `paragraph(html)` wrapper actually produced by Milkdown**: a paragraph containing only HTML and text, and entirely from `<` to `>`, is collected into the same block-level node, with the original string unchanged; genuine inline HTML paragraphs are still untouched. `blockHtmlSource` also recognizes a complete block-level fragment typed or pasted as plain text. The source lives only in `attrs.value`, and serialization writes it back verbatim. Display is handled by `editor/html-block-view.ts`. Criteria `tests/html-block.test.ts` **21** |
| `editor/html-block-view.ts` | **Safe rendering of block-level HTML** (created 2026-10-25): the DOMPurify allowlist covers common README paragraphs, headings, images, badge links, tables, code, and details, rejecting scripts, iframes, forms, SVG, inline styles, and dangerous protocols. Relative images are read via `nota_image_data_url` relative to the current document directory. In normal state, clicking the entire rendered area enters source editing; in edit state, `HTML ✓` is fixed at the top right, and clicking the checkmark or moving focus out of the entire block ends editing and returns to the body. The `blockHTMLInput` plugin converts a complete block-level fragment on Enter. Source editing reuses the CodeMirror input surface of code blocks, and the outer layer also uses `md-fences ty-contain-cm nota-source-surface`, sharing padding, corner radius, line height, and line-number layout with the code/LaTeX source boxes; the HTML-specific minimum height is no longer used. Edits are still written back to the same `attrs.value`, and the rendered DOM does not participate in Markdown serialization. 📌 **2026-11-01**: remote HTTP(S) images are cached as in-memory data URLs via CORS `fetch` after first load (LRU 32 entries); when switching documents and returning, they are reused directly, avoiding a blank period for remote badges after WebKitGTK rebuilds the NodeView. Images without CORS display as usual, just not cached. Criteria `tests/html-block-view.test.ts` **14** |
| `editor/footnote.ts` | **Footnotes** (about 190 lines, 2026-09-27): `脚注事务(state)`—in one transaction, insert the reference of `[^N]`, append the definition of `[^N]: ` at the end of the document, and place the cursor inside the definition. ⚠️ **The node and parsing/serialization are all provided by `preset-gfm`**; what this cell has always lacked is only "insert one from scratch"; ⚠️ numbering takes "**the smallest unused positive integer**" (fills holes after deletion, leaving no holes), and **source mode references the same function**; ⚠️ two `null` exit paths: gfm not mounted, cursor inside a code block. Criteria `tests/footnote.test.ts` **30** |
| `editor/atom-space.ts` | **The space after an atom** (2026-09-26, about 230 lines): when WebKit inserts a space after an **uneditable inline element** (inline formula, image, hard break), it switches to **U+00A0 non-breaking space** (afraid of collapsing), so that NBSP **becomes a character in the document**—non-breaking, invisible, never typed by the user. Here, during **serialization**, it is converted back to a normal space: wrap a layer of **`handlers.text`** (`mdast-util-to-markdown`'s public extension point, in `create.ts`'s `.config()` **on the same handler as** `不转义行首井号`). ⚠️⚠️ **The first two versions were both wrong; do not reorder**: ① intercepting in the editor (`handleTextInput`) makes that space get lost in **the immediately following edit**—unit tests all green, real window loses characters; ② mounting a `$remark` plugin is a **silent no-op**—unified's `stringify()` **does not run transformers**, and Milkdown's serializer goes through exactly that. ⚠️ Criterion: **the leading NBSP of a text node + the previous sibling is an inline atom** (`inlineMath` / `image` / **`break`**—⚠️ a hard break is `break`, not `html`), and nothing is touched elsewhere. ⚠️ Cost: **that character in the editor is still NBSP** (`Ctrl+F` cannot find it, copying carries NBSP), which is the price paid for "the space is not lost". ⚠️ **Not introduced by this change**; it is a long-standing issue with inline formulas. Test cases **19** are in `tests/atom-space.test.ts` |
| `editor/table-tab.ts` | **`Tab` / `Shift+Tab` in tables** (created 2026-10-04, **264 lines**, `docs/07` item 55 ②③): ⚠️ upstream `preset-gfm`'s `tableKeymap` **already binds these two keys**, and this file handles the two situations where the upstream command **gives up**—**the last cell `Tab`** (old behavior: the key fell to `indent`, stuffing two spaces **that get written to the file** into the cell ⇒ now add a row and put the cursor in the first cell of the new row) and **the first cell `Shift+Tab`** (old behavior: the key fell to the browser, **focus silently flew out of the editor**, and subsequent typing landed elsewhere ⇒ now this key is consumed). ⚠️ **Adding a row does not use upstream `addRow`** (it finds nodes by `tableRole`, while the standalone header row and `table_row` compete for the same `"row"` slot and the latter wins; landing on the header row actually assembles a schema-invalid document)—it goes through `行格类型` "recognize by name first, fall back to the role table only if not found". ⚠️⚠️ **"Recognizing the key" must look at `keyCode`**: GTK/X11 sends `Shift+Tab` as `ISO_Left_Tab` (`event.key` is `"Unidentified"`, `code` is also empty, only `keyCode` is still `9`); the version that only compares `event.key === "Tab"` **had all 55 unit tests green but was broken in the real window** (`docs/06` §5.48 six judges). ⚠️ Outside tables, everything passes through; **does not modify upstream `tableKeymap`**, **does not touch source mode**. ⚠️ **67** are in `tests/table-tab.test.ts` (including 9 for plain Enter on 2026-10-23) |
| `editor/table-enter.ts` | **Plain Enter in tables** (created 2026-10-23, 38 lines): upstream GFM binds both bare `Enter` and `Mod-Enter` to exit the table, so every Enter press while filling in the table sends the cursor to the paragraph after the table. Here, `$shortcut`'s priority 110 takes over bare `Enter`: a middle cell goes to the next cell, and the last cell reuses `表格Tab处理` to add a row and land in the first cell of the new row; `Shift+Enter` is still a soft break, `Mod+Enter` still exits the table, and outside tables it returns `false` to pass through. ⚠️ Shares row-adding and coordinate computation with `table-tab.ts`, avoiding Tab and Enter producing two different structures. |
| `editor/table-context.ts` | **Table structure operations** (created 2026-10-23): rebuild the current table by target row and column counts, set left / center / right alignment only for the column where the cursor is, move rows up and down, move columns left and right, duplicate the table, and format the table source. Column-width dragging has been removed, and this module does not store any column widths. Cell attributes are converted by the GFM schema into inline `text-align`, and paragraphs directly under the table inherit via `text-align: inherit`. Criteria `tests/table-align.test.ts` **3**. |
| `editor/table-pipe.ts` | **The extra backslash at the start of a line** (created 2026-09-27, **276 lines**): a body line like `| 1 | 2 | 3 |` gets a `\` added after switching modes once and back. ⚠️ That comes from upstream `mdast-util-gfm-table`'s unsafe table (the serializer writes line by line and cannot see whether the next line is a delimiter row, so it escapes everything). ⚠️ **The criterion was changed on 2026-10-04**: the old criterion asked "will this paragraph span lines" (never true when two lines are in the same paragraph ⇒ the bug recurs), and the new criterion asks "**what does the next line look like**"—the escape is kept only when "the next line looks like a delimiter row"; in `tableCell` nothing is touched. ⚠️ The second half of the user's "the table does not show up" **is not in this layer** (that escape is consumed by the tokenizer and the table still forms); this layer fixes "an extra character the user never typed appears in the file". ⚠️ **39** are in `tests/table-pipe.test.ts` |
| `editor/text-handlers.ts` | **The chain of nested text processors during serialization** (split out from `create.ts` on 2026-09-27, 75 lines): `文本处理器链(原文)` nests **seven layers** — leading pipe / **`$` in body text** (added 2026-10-04) / isolated tilde / **the two unrecognized syntaxes at line start** (added 2026-10-04, see next line) / leading equals sign / space after atoms / leading hash. ⚠️ The direct reason for the split was that after adding layers `create.ts` reached 1011 lines and broke the 1000-line hard limit, but the real reason is that **the rationale for these layers, the care taken with their order, and "only `handlers.text` can be attached; attaching `$remark` is a silent no-op" are inherently the same piece of knowledge**. ⚠️ In tests **you must pass `defaultHandlers.text` in yourself** — not passing it is equivalent to also omitting the upstream escaping |
| `editor/syntax-escape.ts` | **Do not add backslashes to syntaxes like leading `[TOC]` / `[!NOTE]`** (created 2026-10-04, about 70 lines, the wrap-up of the family in item 56 of `docs/07`): the upstream unsafe table has an entry `{character: '[', inConstruct: 'phrasing'}` — **every `[` in a text node is escaped** ("it might start a link"), so Typora's `[TOC]` is stored as `\[TOC]` and GitHub's alert block is stored as `> \[!NOTE]`, **even though the user never typed that backslash** (the same disease as `\#标签` and `\==重点==`). ⭐ **The criterion rests on "the pair was already matched at parse time"**: as long as the document contains `[TOC]: http://…`, the `[TOC]` in body text **is a link** when opened (a `link` node) and never reaches the text processor — so "being able to see this text node" itself proves there is no definition paired with it. ⚠️ **Only line-start is recognized** (`(^|\n)`; these two are block-start syntaxes to begin with) **and only registered names are recognized** (`TOC`/`toc` plus the five kinds of `[!TYPE]`); **no blanket amnesty of "never escape anything that is `[`"** (that would let real links, footnote references, and the user's own escapes through as well). ⚠️ Cost: a `\[TOC]` that the user **deliberately** wrote will revert to `[TOC]` (that backslash was superfluous anyway, the same nature as the `\==重点==` item, knowingly accepted). The criterion `tests/syntax-escape.test.ts` has **13 items** |
| `styles/applyTheme.ts` | Write the **three UI-appearance axes** to `<html>`. ⚠️ **There are two kinds of landing spots; do not confuse them**: `ui_style` / `ui_mode` go through **`data-*`** (discrete quantities, blocked by attribute in CSS), while `appearance.accent` goes through **inline `--accent` / `--accent-fg`** (continuous quantities; 16 million colors cannot be made into selector cells) — inline has higher priority than those 14 cells, so one line overrides everything; ⚠️ **when switching gears you must remove `removeProperty`**; writing without removing lets the residue of the previous gear keep covering things. ⚠️ **The document theme is not here; it does not even have a DOM attribute** |
| `styles/accent.ts` | **The pure logic of "theme color"** (2026-09-26, about 140 lines): `parseAccent` (recognizes `#rgb` / `#rrggbb`; `#` is optional and case-insensitive; returns `null` when unrecognized), `相对亮度` (WCAG linearized sRGB, weights 0.2126/0.7152/0.0722), `对比度`, `accentFg`, `accentVars`. ⚠️ **`accentFg` is a threshold judgment of "is it bright enough" (0.25), not "pick the one with greater contrast"** — the latter would conflict with **7 of the 15 pairs** in the factory color table, including Adwaita's flagship `#3584e4` pair; 0.25 was **read back** from the two extremes of the factory values (`#e95420` L=0.238 / `#208fe9` L=0.258). The derivation and the cost of "white text has a minimum of 3.65:1, below the WCAG AA body-text line" are written in `docs/03` §5.2b. ⚠️ **Any value it does not recognize is treated as "follow style"** — no error, and no cleanup on disk either (the same standard as `ui_style`). The **14** test cases are in `tests/accent.test.ts` |
| `styles/theme.css` | The variable table for the two UI axes (**7 styles × 2 light/dark = 14 cells**; ⚠️ on 2026-10-07 the `yaru-blue` tier was deleted — the user's exact words: "only Yaru is needed, Yaru Blue is no longer needed"). ⚠️ **Only the shell is covered**; `--find-hit` / `--find-current` were added on 2026-09-24 for search highlighting. ⛔ `--font-ui` must not have serifs; `--font-doc` (which may be serif) can only be referenced by body text — the user on 2026-09-24: "absolutely do not use serif fonts as UI fonts"; the machine criterion is in `tools/doc-sync-check.sh` ⑥. ⚠️⚠️ **Since 2026-09-26 this file itself has only 51 lines left, `@import`**: it was 1117 lines at the time and broke the 1000-line hard limit, so it was **split in place into four parts by responsibility** under `styles/theme/`. **The name did not change** (`main.tsx` still imports it), so the thirty-odd comments across the repo saying "see some variable in `theme.css`" still hold; ⚠️ **the load order of the four parts must not be changed**; the reason is in its own file header |
| `styles/theme/base.css` | The ① first split-out part (244 lines): `:root`'s **style-independent** quantities (font sizes, three font stacks, column widths, `--toolbar-height`, durations/easing, `--z-popup`) + `:root, [data-ui-mode="light"]` + `[data-ui-mode="dark"]`. ⚠️ The three newly added families of control quantities are also here, with values **byte-for-byte equal** to the hard-coded values before the change (`--btn-bg` three states + `--btn-border`, `--switch-w/h/knob/travel/on/off/knob-bg`, `--material-bg/blur/saturate`) — so the look of the other seven styles **did not move by a single cell**. ⚠️ `--switch-travel` is **calculated, not chosen** (the formula is written above that line) |
| `styles/theme/shape.css` | The ② second split-out part (250 lines): axis one, **the shapes of the seven style tiers** — three corner-radius tiers, `--control-height`, `--spacing`, `--toolbar-height`, `--toolbar-shadow`, `--btn-font-weight`, four switch values, `--material-blur` / `--material-saturate`, `--press-scale`, and the three tiers that switch font stacks. ⚠️ **It must come after `base.css`**: the selector specificity in both places is (0,1,0), and the winner is decided by "later wins"; swapping the order would make **the corner radii and control heights of all styles silently fail** |
| `styles/theme/color.css` | The ③ third split-out part (485 lines): axis one × axis two, **14 segments** of two-property color blocks (7 styles × light/dark), not a single cell missing. ⚠️ `--btn-*` / `--switch-*` / `--material-bg` / `--shadow` are all given values in these 14 segments; each dark block must also give `--doc-bg` / `--doc-fg` (otherwise the body-text block will show a color seam against the shell) |
| `styles/theme/extras.css` | The ④ fourth split-out part (158 lines): **the few things variables cannot express**, the only part in the whole file with component selectors — the material section `@supports (backdrop-filter…)`, the macOS menu blue background and press scaling, the menu entrance animation, title letter-spacing, `prefers-reduced-motion`, `prefers-reduced-transparency`. ⚠️ **It must be loaded last** (what it needs to override is exactly the values set by the first three parts). ⚠️ The two lists for materials and "reduce transparency" were expanded on 2026-09-26 from "only macos" to **four material styles** (macos / plasma / windows / windows10); **Yaru and Yaru Blue are deliberately not on the list** — their two drafts explicitly state "opaque, no blurring" |
| `styles/icons.css` | How the imported icons (`src/assets/icons/`, 96 of them, provenance in `THIRD-PARTY.md` §5) are drawn: `.icon` uses `-webkit-mask-image` to take the shape, `background-color: currentColor` applies color (so the hard-coded `fill` in the SVG does not participate in rendering), `isolation: isolate` keeps mask compositing stable across navigation repaints, `.icon-missing` draws the dashed box, `.btn-with-icon` fills in the `gap` between icon and text. There is no platform-specific icon selector; `vite.config.ts` emits icon SVGs as URL assets instead of inlining them into CSS custom properties |
| `styles/app.css` | **Shell skeleton** (225 lines): global reset, window skeleton, immersive mode, toolbar, button primitives. ⚠️ On 2026-09-29 it was split by function into five parts (skeleton / menu bar / the two bars / home page / toast bar); **it must be the first to load** (the reset is everyone else's foundation) |
| `styles/menubar.css` | **Menu bar** and popovers (split out from `app.css` on 2026-09-29). Tightened to match Typora on 2026-10-25: menu items 24px high, 7px horizontal padding, no extra gap within the bar |
| `styles/tabs-status.css` | **Tab bar and status bar** (**231 lines**, split out 2026-09-29). ⚠️ `.tab-menu-anchor` is here; its size must be 0. 📌 **On 2026-09-30 the bottom bar was redone to match Typora**: these two bars **were moved into `.app-main`** (they were originally outside `.app-body` and spanned the entire window width, exactly occupying the segment below the sidebar — what the user wanted by "notice the change below" was "the sidebar runs all the way to the bottom of the window"); in the same batch, the three rules `.status-mode` / `.status-strict` / `.status-dirty` were deleted, and `.status-btn` was added (two 20×20 toggles; `[data-on]` lights up with the **text color** rather than a background color — the background color is taken by hover) along with `.status-count`. ⚠️ **Four more groups were added the same evening**: `.status-aux` (`opacity: 0`, opened by `.statusbar:hover` and `.statusbar:focus-within` — using `opacity` instead of `display:none` so the keyboard can reach it too), `.status-count-group` (`gap: 2px`, much smaller than the 12px of `.status-right`: these three things are one matter), `.status-menu-anchor` (the same zero-height `fixed` anchor as `.tab-menu-anchor`, **the only difference being that it pops upward**) and `@keyframes menu-popup-in-up`. ⚠️ **On 2026-10-04 `.statusbar-close` was added** (the × from item 49): **it overrides only the two color items** (`--fg-faint` / hover `--fg`); size and hover background all go through `.status-btn` — **the four × in the four columns share the same look**. See `ui/StatusBar.tsx` |
| `styles/home.css` | **Home page** and "recently opened" (170 lines, split out 2026-09-29) |
| `styles/toast.css` | **Toast bar** (165 lines, split out 2026-09-29). ⚠️ `z-index: 80`: above menus, below confirmation dialogs |
| `styles/sidebar.css` | **Left sidebar**: the bar itself + file tree + outline. 📌 **On 2026-10-23 the navigation layer was redone to match Typora**: the file list shows "file name + first body heading + next paragraph of text", falling back to the relative directory before the summary loads; the file tree uses SVG icons with directory expansion state and 18px hierarchy indentation, no longer building squares with CSS. 📌 **On 2026-10-25 aligned with Typora's empty state**: when the file list or outline is empty, the hint appears only when the sidebar is hovered or has internal keyboard focus. The file tree and outline are each independent scrolling pages; switching tabs does not unmount them. |
| `styles/overlay.css` | **The overlay family** (313 lines, split out from `app.css` on 2026-09-27 under the 1000-line rule — that file was 1040 lines after the Emoji picker was added): confirmation dialog / input dialog / image-insert dialog / Emoji picker / Emoji completion panel. ⚠️ **The four dialogs must stay in the same file** (they share the mask and stacking order; "when two dialogs pop up together, which covers which" must have a unique answer). ⚠️ **It must load after `app.css`**: `.emoji-cat` needs to override `.btn`'s padding, relying on "later wins" |
| `styles/bars.css` | Styles for **the two horizontal bars** (format toolbar + find bar), split out from `app.css` on 2026-09-24 under the 1000-line rule (at that time `app.css` was over 880 lines and climbing toward 931). ⚠️ They were split out because they **hug the editing area and follow the editing mode**, whereas those in `app.css` are shell skeleton. ⚠️ **On 2026-10-04 `.format-bar-close` was added** (the × from item 49): `position: sticky; right: 0` + an opaque background color (sticky elements must cover the buttons scrolling underneath them) |
| `styles/editor.css` | The shell and layout of the body editing area. Typography is written with tokens. As of 0.21.1-unstable, WYSIWYG paragraph focus uses immediate opacity switches (`transition: none`) while the monotonic fade fix is tracked as `FOCUS-FADE`; source lines and embedded code lines retain their shared opacity transition. |
| `styles/editor-inline.css` | The inline layer (226 lines, split out on 2026-09-29): highlight, superscript, subscript, underline, raw HTML, footnotes, smart punctuation display only |
| `styles/editor-blocks.css` | The block-level layer (split out on 2026-09-29): code blocks, task lists, plain tables, horizontal rules and blockquotes. The column-width drag handle has been removed. 📌 2026-11-04: all `.nota-source-surface` CodeMirror source surfaces are forced to left-align, to prevent Typora's `.md-diagram-panel { text-align:center }` from centering Mermaid/LaTeX/HTML source; the rendered preview may still be centered. 📌 2026-12-20: inner CodeMirror editor, scroller, content and gutter backgrounds are transparent with `!important`, so imported Typora themes paint only the outer fence surface. Unfocused CodeMirror editors restore native document selection, allowing reverse/whole-document selection to cross a code block while focused CodeMirror selection keeps `drawSelection()` full-line painting. 📌 2026-12-25: `pre` uses symmetric `margin: 30px 0` so the 30px language-picker slot below matches the top gap; sibling margins still collapse with it and take the larger value. |
| `styles/marks.css` | **The "draw the markers back semi-transparently" family**: `.nota-srcmark` (block-level markers) + `.nota-markhint` (inline delimiters) + the heading three-state classes. Blockquotes, unordered lists and code fences use theme-overridable self-drawn SVG, with icons vertically centered relative to the whole block; must be loaded after `editor.css` |
| `styles/doc-theme.ts` | **The document theme's scoped injector**: after parsing with `CSSStyleSheet`, every selector is confined under `.editor-pane`. ⚠️ `:root`/`html`/`body` are **rewritten** into `.editor-pane` rather than prefixed—**this step is the entire guarantee that "document themes cannot touch the shell"**. Typora parsing now covers doubled `#write` specificity, CodeMirror 5 wrapper/structural classes to CodeMirror 6, TOC/title/level aliases, language controls, diagrams, alerts, HTML source controls, footnotes, and Typora table/task/HTML shapes. The Typora language panel selector maps to `.nota-code-lang-wrap`, while its `.ty-cm-lang-input` descendant maps to `.nota-code-lang-input`, preventing double borders. `--math-font` is forwarded to `--font-math` only when the theme declares it; otherwise Nota keeps its MathJax SVG default instead of leaking `--monospace` into formulas. An explicit export surface maps `.typora-export` rules only into exported HTML and adds the Typora semantic-variable bridge; editor-only scoping keeps export-only rules out of the live editor |
| `styles/share.css` | **The skin for that share-image panel** (61 lines, 2026-09-27): `.panel-share` / `.panel-share-img` / `.panel-share-actions` / `.panel-share-note`. ⚠️ **Split into a separate file because `dock.css` was 961 lines at the time, right up against the 1000-line hard limit**. ⚠️ The card's own color scheme is **not here**—that SVG is embedded in `<img>` and inherits no CSS variables. ⚠️ Must be loaded after `dock.css` (borrowing `.panel-btn` from there) |
| `styles/heatmap.css` | **The skin for the heatmap block** (83 lines, 2026-09-27). ⚠️ **Split into a separate file because `dock.css` was 971 lines at the time, pressing against the hard limit** (the same two splits as `share.css` / `marks.css`). ⚠️ **Column width is elastic** (`flex: 1`): the panel column can be dragged wider from 260px, and with hard-coded pixels the whole chart would shrink into the top-left corner after widening. ⚠️ Cell intensity uses **`color-mix` blended with transparency**, not five hard-coded colors (only blending with transparency keeps it from being swallowed by the two light/dark background sets) |
| `styles/ui-style.ts` | **The injector for user-imported UI styles** (added 2026-09-26): inserted into the fixed `<style id="nota-user-ui-style">` and **appended to the end of `<head>`**. ⚠️⚠️ **Deliberately rewrites nothing**—`doc-theme.ts` must be scoped, whereas here it is exactly the opposite (UI styles are meant to change the entire shell); thus the **entire implementation** of "same-name overrides built-in" is document order (the latter wins), with not a single line of conflict-detection code. ⚠️ No parsing means no validation |
| `ui/useUiStyles.ts` | The user-imported UI style's **manifest / injection / open directory** (added 2026-09-26). The manifest, the current CSS and `ready` are fetched together in one go: the main window is hidden and pre-warmed first, and only shown once the editor, UI styles and current document theme are all ready, so it never paints the default color scheme or a loading animation first. 📌 Since 2026-12-05 the manifest is re-read after a debounced `nota:themes-changed` event, so files added, edited or removed at runtime appear without restarting. ⚠️ On fetch failure it quietly falls back to the built-in set, but **the injected copy must actually be removed** |
| `styles/themes/*.css` | Document theme source files. 📌 The installer only bundles `adwaita` / `adwaita-dark`; `minimal` / `latex` / `cde` are left for migration to the standalone official theme repository, and `BUILTIN` no longer references them. Each theme still ships its own `--code-*`. |
| `styles/diagram.css` | **Diagram block** (` ```mermaid `）的样式：CodeMirror 源码区、渲染区、说明卡。⚠️ 渲染出来那张 `<svg>` 的宽度上限**主要不在 CSS 里**（`diagram-view.ts` 按 `viewBox` 自然宽取 `min(100%, natural width)`；只写 `max-width: 100%` would scale small diagrams up proportionally to the container width). Error diagrams style the Mermaid 11 bomb and a full-width `.nota-diagram-error-detail` line below it from `--danger`. |
| `styles/math.css` | **The formula tree**: panel, semi-transparent delimiters, source box, rendered-area states and description card. Formula source, empty states and MathJax containers share the effective `--font-math` stack. Open/close still goes through the root editing/read-only classes; do not add another `display: none` on `.nota-math-panel`. |
| `styles/settings.css` | The preferences dialog's **shell and layout**: the dialog body + the eleven pages in the left column + the right column's "label on the left, control on the right" rows (479 lines). Split out of `app.css` on 2026-09-23, changed to the VMark layout later the same day; **split into three by function again on 2026-09-29** |
| `styles/settings-controls.css` | Control primitives in the settings dialog: dropdown, toggle, slider, radio, input, button row, light/dark thumbnails and spell-language rows. Follow-the-system uses the shared native `.stg-switch` control rather than a checkbox. |
| `styles/settings-widgets.css` | The three **specialized widgets** in the settings dialog (234 lines, split out of `settings.css` on 2026-09-29): the `?` bubble, the keyboard shortcuts page |
| `styles/dock.css` | **The skeleton of the right-side plugin sidebar** (256 lines, split out of `app.css` on 2026-09-24, then split into four by function on 2026-09-29): header, tabs, in-sidebar sections, panel container, `frame` block; the left sidebar is separately in `sidebar.css` |
| `styles/panel.css` | **Panel content blocks** (327 lines, split out of `dock.css` on 2026-09-29): the set drawn by `ui/PanelBody.tsx` (headings, field tables, lists, the three conversation blocks, tone colors, error blocks)—⚠️ the landing spot for JSON supplied by plugins |
| `styles/panel-data.css` | **Data blocks inside panels** (419 lines, split out of `dock.css` on 2026-09-29; the record-card family was added on 2026-10-04): commit tree (`kind = "graph"`), curve scale (`kind = "chart"`) and **record cards** (`kind = "cards"`) |
| `styles/plugin-list.css` | Installed plugin list and extension-manager cards, including the expandable permission summary/list and the shared `.trust-*` signer styles |
| `styles/gate.css` | Styles for the **"installed or not" gate panels** (`.gate-panel` / `.gate-status` / `.gate-mark` / `.gate-facts` / `.gate-side`, renamed from `slidev.css` on 2026-09-25—**two** panels use it now: the pandoc one and the preview one in the plugin). ⚠️ **Must be loaded after `app.css`**: `.gate-panel` needs to override `.confirm-dialog`'s 440px width (same specificity, so order decides) |
| `styles/diff.css` | Styles for **change blocks** (shared by the `nota-diff` fence and the `kind = "diff"` block): **deletion = red background + strikethrough, insertion = green background + underline** (the user's exact words, 2026-09-25). ⚠️ Colors go through CSS variables, one set per theme |
| `styles/review.css` | **The panel laid out in the editor area** (the `.app-main[data-review]` set): body **makes way** (not unmounted), preview area width, the two buttons in the title bar |
| `ui/TopBar.tsx` | Top bar: brand text + menu bar + the "Plugins" toggle at the far right. ⚠️ **Pure presentation, zero state** (split out of `App.tsx` on 2026-09-23, when that file was 921 lines). Whether `hideMenuBar` is true or false is decided by **the backend's return value**, not the platform |
| `ui/TabBar.tsx` | Tab bar: dirty marker + close button. ⚠️ **Pure presentation, zero state**, and it also **does not handle "should it save before closing"**—`confirmReq` is in `App.tsx`'s hands. ⚠️ Since 2026-10-04, ←→/Home/End **move focus without switching** (`ui/useTablistKeys.ts`, item 50; each switch requires remounting the editor) |
| `ui/MenuBar.tsx` | Menu bar (**seven menus + one plugin menu**, see `ui/pluginMenus.ts`). ⚠️ **Only manages "which menu is open"**; the item tables are in `ui/commands.ts`, and whether an item is grayed out is decided by `App.tsx`'s `menuHandlers`; popovers and submenus are in `ui/MenuPopup.tsx`. ⚠️ "Open" also distinguishes **who opened it** (clicked open / switched to by hover), and each of the two files has its own `点开的` ref—BUG-17 |
| `ui/MenuPopup.tsx` | A menu's popover + the submenus that fly out of it. ⚠️ Submenus must be **portaled to `body` + `position: fixed`** (the parent popover must be scrollable; `overflow-y: auto` counts `overflow-x` as `auto` too, so a submenu flying past the right edge gets clipped into a vertical line). ⚠️ Since 2026-09-30 there is an optional `heading` (the small heading line at the top, **not an item**, takes no roving index); the status bar menu uses it ⚠️ **2026-10-11 added a `top` slot** (for the status bar's spelling menu): it reserves an area at the very top of the popover (currently holding the **search box**), ⚠️ **when `top` is present, give the roving hook `enabled: false`** (otherwise opening the menu focuses the first item and you cannot type into the input). ⚠️ The same day also added a `stickyLast` slot (pinning the last row to the bottom), **removed on 2026-10-16 along with the spelling menu's "Global Settings…"**—but that conclusion is worth keeping: `position: sticky` **does not stick** on WebKit (both positive and negative values tried, `docs/06` §5.63). |
| `ui/context-menu.ts` | **The pure table and pure predicates for the context menu** (created 2026-10-04, **324 lines**): `判落点` (four tiers: editor / input / shell / no popup) + three id arrays (`剪贴图标`/`行内图标`/`块图标`) + `给行(位置, 开发模式)` (turns ids into drawable rows) + `整行灰` / `行内下一格` (**no round-trip**) / `表里全部id`. ⚠️ **It does not import React**—that is the reason it deserves to exist separately (`tests/context-menu.test.ts` imports it directly, without touching the DOM). ⚠️ The four tiers' **order** is not arbitrary: `不弹` comes first (the tab bar claims it itself), and `输入框` must come before `编辑器` (the formula source box / diagram source box / code block language box are all `input` inside `.editor-pane`). ⚠️ **Added to `这一档的灰(位置, 灰)` during the 2026-10-04 window inspection**: **the input tier grays out nothing**—those six entries do not go through the command table, and applying the menu bar's `disabledCommands` would paint the `edit.select` that "has an implementation and is clickable" as gray (the gray-list criteria and the two consequences are written in that function's doc comment). 📌 **2026-10-07: `edit.select` grew into a submenu parent item** (four children), so `条目行` gains a `摊平` parameter—the input row wants **those four entries themselves**, not a submenu you click into (`条目行(输入框条目, "输入框", true)`) |
| `ui/ContextMenu.tsx` | **The context menu layer** (created 2026-10-04, 710 lines): the upper half `ContextMenu` (**one** window **capture-phase** `contextmenu` listener: routing, `preventDefault`, dispatching `menuHandlers[id]?.()`), the lower half `ContextMenuPanel` (draws that copy). ⚠️ It is a **component, not a hook**—the initial idea was to write it as `useContextMenu()` so `App.tsx` would not even need to add JSX, which was wrong: elements returned by a hook do not enter the tree by themselves. ⚠️ The "no popup" tier **must not** `preventDefault` (TabBar owns it in the bubble phase; the capture phase runs first, so intercepting it starves it). ⚠️ Closing relies on `mousedown` (not `click`) + `resize`/`scroll` (`capture: true`), and must skip `[data-context-menu]` (submenus portal to `body`; not skipping would click itself closed). ⛔ Appearance reuses the menu bar's set (`.menu-sub` / `.format-btn` / `roving` / `SubMenu`); **there is no second overlay**. ⚠️ **Four spots from the 2026-10-04 window inspection**: ① `开着` gains a `落点` field (cannot be inferred from "the site is non-null"—the input tier has no site); ② at render time pick the gray list by landing site (`context-menu.ts::这一档的灰`); ③ `还焦` **changed to return a boolean**—when focus is not restored, `execCommand("selectAll")` selects **the entire body**, so all five call sites `undo`/`redo`/`select`/cut/paste ask this first; ④ on dismiss, guarded by `isConnected`, return focus to **the element that was focused before the right-click** (`.context-menu`'s `z-index` and the icon-row focus ring are the two places in `styles/menubar.css`) |
| `ui/useMenuTable.ts` | **The menu table + the runtime-synthesized "recent files" layer** (56 lines, moved out of `App.tsx` on 2026-10-04—that move was **to free up line count**; `App.tsx` was 998 lines at the time, against the 1000 hard limit). ⚠️ It must be `useMemo`: the menu table's **identity** is handed to the native menu bar, so rebuilding it every frame means pushing to the system menu every frame. ⚠️ `keys.overrides` is **overlaid in this one place only**—it is the app's only menu table sent outward, and overlaying here makes menu display / key dispatch / the macOS system menu / the shortcuts table in settings **all** change together |
| `ui/hints.ts` | **The feature-tip registry** (created 2026-10-06, about 150 lines): what the user asked for that day was "organize all the tips and see which ones can get a **don't show again**", plus a quality requirement: "**tips must be deterministic**—under exactly what conditions do they show". So it is a table: `id` / `类型` (**immediate** | **first time**) / **a one-sentence hard-coded trigger condition** / default / copy, plus the single decision implementation `该显示吗` (context + not muted + first-time type not yet seen). ⚠️ Display (`ui/HintBar.tsx`), muting (`[hints]`) and the settings page's "Tips" all **read the same table**. ⚠️ **Error-type tips do not go in the table**; "errors are not copy". ⚠️ The copy is a function `() => t("…")`; do not change it to module-level |
| `ui/commands.ts` | The menu's **item table** (compiled item by item from the screenshots the user provided on 2026-09-22) + **the single source of truth for shortcuts** (the `accel` field). ⚠️ It **deliberately has no** `implemented` flag. ⚠️ **The "single source of truth" claim needs a qualifier after 2026-09-27**: the entries the user changed are stored in `settings.toml`'s `[keys.overrides]` (a delta), and **the effective keybinding = this table overlaid with that delta**—the overlay happens in `App.tsx` (`菜单`); do not overlay it anywhere else. ⚠️ The "View" menu **is split into two sections** (the line the user specifically asked for on 2026-09-27: above the line "what is drawn on the shell", below the line "how the body block is presented"); **2026-10-04 (item 49) moved `view.statusBar` and `view.menuBar` up from the lower section** (they used to sit between "Typewriter Mode" and "Full Screen"). ⚠️ Before adding an item to this menu, think clearly about which group it belongs to; `tests/bar-close.test.ts` group three pins this section down. 📌 **2026-10-07: 799 lines** (**only 1 away from the 800 WARN line**; before the next batch touches it, read the split plan in `docs/07` item 89)—the same day the "Edit" menu gained `edit.pastePlain` (`Ctrl+Shift+V`) and the four `edit.select` entries (`edit.select` **went from a dead leaf to a submenu parent item**; the parent itself **is in no handler table** and must not be lit up) |
| `ui/accel.ts` | Shortcut parsing/display/dispatch: `parseAccel` · `accelSig` · `eventAccel` · `formatAccel` · `buildAccelIndex` · `isOutsideEditor`, ⚠️ on 2026-09-27 **`accelToText`** was added (the recorded keystroke → the text **written back to settings**). ⚠️ Test `e.code`, not `e.key`; see the file header for the reason. ⚠️ **`accelToText` and `formatAccel` are two different things; do not merge them**: the latter must produce `⇧⌘S` on macOS (that is **for humans to read**), while the former must produce a `Ctrl+Shift+S` **that any machine can read back** (it is **stored into `settings.toml`**—stored as `⇧⌘S`, on Linux `parseAccel` cannot recognize it and the shortcut **silently stops working**). ⚠️ Three cases return `null` (the caller treats it as "this keystroke does not count, keep waiting"): modifier keys pressed alone; space and plus (`parseAccel`'s lexer has no notation for them); **a single visible character without a modifier**—⚠️ this one **must not** be written as "a modifier is required", because the repo's default keybindings include `F8`/`F9`/`F11`, three without modifiers, and that wording would kill them |
| `ui/nativeMenu.ts` | Translates the same `MENUS` into the native menu tree the backend expects. Enabled only when the appearance setting is "system native" and the menu bar is shown; by default Nota still draws its own. ⚠️ **Does not touch `muda`'s syntax**—that is purely the Rust side's business. 📌 **2026-11-23** added `nativeMenuPayloadKey`: computes a stable fingerprint for the tree about to be `apply`, to avoid macOS `set_menu` tearing down an open system menu when the content has not changed (top bar flicker) |
| `ui/settings/SettingsDialog.tsx` | The preferences **shell**: search and mode-filtered navigation on the left, current page content on the right. Search filters rows in place through `QueryProvider`. Page identity and order live in `section-policy.ts`; interface mode removes low-frequency pages while developer mode keeps Advanced reachable. |
| `ui/settings/section-policy.ts` | Pure Preferences visibility policy for Standard / Simplified / Minimal, extension enablement and developer mode. |
| `ui/settings/primitives.tsx` | Preferences primitives: `SettingRow` · `SettingsGroup` · `Select` · `Toggle` · `Radio` · `TextInput` · `NumberInput` · `Range` · `ActionButton` · `HelpDot` · `Value` · `Note` · `SearchField` · `QueryProvider` / `useQuery` / `hits()`. ⚠️ Filtering has only one predicate: `SettingRow` (and `Note`) calls `hits()` with `query`; on no match it returns `null` and does not enter the DOM; there is no second index; ⚠️ since 2026-09-24 all icons come from `ui/Icon.tsx`, and the few previously hand-written here have been deleted ⚠️ since 2026-10-10 `TextInput` recognizes `secret`: `true` is drawn as a password field (**display only**—the plugin settings file is plaintext) |
| `ui/settings/HelpDot.tsx` | Settings description trigger and portaled tooltip. It measures both trigger and popup, flips or clamps within every viewport edge, follows resize/scroll, and waits briefly on mouse leave so the scrollable description can be entered. |
| `ui/settings/panes/` | **Eleven pages** of content, one file per page (split out of the single file `panes.tsx` on 2026-09-24): `FilesPane` · `EditorPane` · `ImagePane` · `MarkdownPane` · `ExportPane` · `AppearancePane` · `DocThemePane` · `ShortcutsPane` · **`FocusPane`** · `GeneralPane` · `ExtensionsPane`. ⚠️ `FocusPane` (forced focus) is **a settings page for a core feature, not a plugin**. This page **does not show session state** (balance, number of responses), which is in-memory state changing every second; its outlet is the status bar cell `ui/FocusMeter.tsx`. `props.ts` shares `PaneProps` and `paneWriter`. ⚠️ The `STYLES` table is in `AppearancePane.tsx`, written as `Record<UiStyle, …>`, so adding a style cannot be missed **at compile time**. 📌 **2026-11-01**: "Restore Draft" is now wired up, and the save & restore group no longer has a "not yet implemented" gray button; the six invalid editor fields and controls have been removed |
| `ui/settings/panes/ExtensionsPane.tsx` | Chrome-style extension manager with Extensions, Updates and Trust tabs. Trust no longer shows a permanent count badge. Each extension card includes a "Show permission list" toggle that expands localized capability names, raw identifiers and descriptions. Cards keep direct enable switches, install/export/remove/update actions and per-extension settings |
| `ui/LanguageDevLayer.tsx` | In-place interface translation editor (2026-12-06). The overlay is active only when developer mode, language-development mode and the explicit `dev` language selection are all present. A primary-pointer hold of 700 ms opens a Folio-style editor. Enabling development selects `dev`; users can switch back to the base language or reselect `dev-<base>` from Interface Language. Cards form a stack, are viewport-bound and scrollable, preserve their source menu, avoid auto-focusing menu-origin fields, flush accepted translations, and support local undo/redo |
| `ui/useLanguageDev.ts` | Loads the `dev` pack when both developer mode and language-pack development mode are enabled, installs it as the frontend overlay, and removes the overlay when either switch is off. Creation is idempotent |
| `ui/useLanguagePackFiles.ts` | Shared main-window/settings-window import and export actions. Import asks before replacing an existing `dev`; export never changes the active pack |
| `ui/settings/panes/ShortcutsPane.tsx` | Shortcut overview, **editable on this page since 2026-09-27** (specifically requested by the user). ⚠️ Entries are **read from `menus`** (the `App.tsx` copy, **already overlaid with the user's overrides**; `walkMenuItems` depth-first + `formatAccel`), not copied from a static table—**do not change it to import the constant `MENUS`**; that is the factory keybindings, which become wrong once the user has changed them, and "what this keybinding is now" is the only question this page needs to answer. ⚠️ **Four rules**: ① what is changed is the **delta** (`keys.overrides`); the source of truth for the whole table is still `ui/commands.ts`; ② conflicts are **blocked at the moment of recording** (`buildAccelIndex`'s "first come, first served + console warning" is enough for a hard-coded table, but not here—if the user presses a key and it is silently assigned to someone else, he will think the change succeeded, and **the UI is lying to him**); the cost is that **two commands cannot swap keybindings** (to swap, one must be cleared first), which is a deliberate trade-off; ③ it lists **all bindable commands**, not just those that already have keybindings (otherwise there would be no way to add a keybinding to one that never had one); those without keybindings show "Not set"; submenu parent items and synthesized entries (themes, recent files) are still excluded; ④ this page **does not mark** which command is implemented and which is not; that predicate is on `App.tsx`'s `menuHandlers` |
| `ui/EditorPane.tsx` | Editor area: mounts exactly one editor for `wysiwyg` or `source`, managing lifecycle, settings, selection and debounced synchronization. 📌 **2026-10-25**: before switching modes, record the old instance's scroll ratio, and after the new instance is focused, restore it first, then fall back to the session's "position when the document was opened". 📌 **2026-12-11**: split preview and its second editor instance were removed completely. 📌 **2026-11-28**: while typewriter mode is active, a `ResizeObserver` republishes half the current pane height for top and bottom scroll clearance. |
| `ui/FrontMatterBanner.tsx` | The **YAML front matter banner** above the body text (333 lines, item 64; added 2026-10-04, split out of `ui/EditorPane.tsx` on 2026-10-07): it both truthfully shows that the opening lines are not lost and lets people read and edit them in place. Its embedded CodeMirror passes the page CSP nonce through `EditorView.cspNonce`. ⚠️ **There is only one way to edit it**: `runCommand("frontMatter", …)` — that text is owned by the editor side, and here we **never keep our own copy** (if we did, after the plugin replaces the whole document the banner would show the old version). ⚠️ The text is **pushed** in from outside (`同步(markdown)`) rather than read here: the full text reported by the editor **does not enter React state**; and therefore **it is still received when the mode switches to source** (the `显示=false` tier), **do not change it to "do not render in source mode"** — that would throw away its state as well. ⚠️ The input box is controlled but **does not follow the document** (with blind overwriting, the echo of our own submission would push out the characters the user is typing) |
| `ui/pane-editors.ts` | **Which options each main editing instance receives**: `createWysiwygEditor` and `createSourceEditingDevice`. This file centralizes the option mapping while `EditorPane` owns creation, disposal and lifecycle. |
| `ui/useEditorSettings.ts` | **Assemble `settings.markdown` into the two shapes the editor needs** (92 lines, split out 2026-10-07): `行内扩展开关` + `标点设置`, **memoization stays here** — dependencies are given **item by item** (three booleans / six fields); using the whole `markdown` as a dependency would make "changing the font size" rebuild the instance as well. ⚠️ **Any one of the six items changing requires a rebuild** (no hot update: saving one rebuild buys **silent failures** such as "the font was changed but the live instance's closure still holds the old one"); the cost is that toggling punctuation halfway through writing **loses the undo stack**, exactly the same as `physics` / `inlineMarks`. ⚠️ When settings have not come back yet, `undefined` always falls back to the **default value** (auto-correct falls back to **`true`**), not to "off" |
| `ui/useEditorHandle.ts` | That `useImperativeHandle` of `EditorPane` — **how the commands from outside land on the single live editor instance**. ⚠️ Each one is wrapped in `?.` with a fallback; reads return `undefined`/`null`/`0`/`false`, writes do nothing, and **none of them ever throws** while an instance is being rebuilt. ⚠️ `setMarkdown` must be changed **together with the latest-text ref** so switching mode immediately afterward cannot install a stale copy. |
| `ui/useCursorSnapshot.ts` | **Selection snapshot → backend mirror** (103 lines, item 14; added 2026-10-04, split out of `ui/EditorPane.tsx` on 2026-10-07): every time the editor reports a selection, it is throttled through a **250ms** time window before being pushed to the plugin via `api.doc.cursor(...)`. ⚠️ The key on the editor side is "did the snapshot change", while the key here is "how long has it been since the last push" — **only moving the cursor without changing text** does not trigger `sync`; without this, the selection the plugin reads would stay frozen at before typing. ⚠️ The timer is **separate** from the `sync` one (sharing one would let "changing one character" swallow the "cursor just moved" push); **push failures are only swallowed** without showing a notification bar (bypass path, the next transaction self-heals) |
| `ui/Sidebar.tsx` | Two pages in the left sidebar (Files / Outline). The Files page defaults to a **flat list**, recursively listing Markdown files in the workspace according to the current configuration, and retains the list/tree toggle; the Outline page marks the current section following the body selection. The list reads `WorkspaceExcerpt` from the host in batches of 24, showing "title without suffix + dimmed suffix + first heading + next paragraph"; on read failure it silently falls back to the directory. The tree page uses three theme-overridable SVG icons: `nota-tree-folder[-open]` / `nota-tree-file`. The bottom bar "+" inserts a `Untitled.md` inline input row when a workspace already exists; on confirmation it creates the real file and refreshes the tree. |
| `ui/SidebarFiles.tsx` | **The flat list on the sidebar Files page** (split out of `Sidebar.tsx` on 2026-10-23): recursive workspace scan, loading `WorkspaceExcerpt` in batches of 24, the new-file input row, and the filename/summary search box. The context menu is in `Sidebar.tsx` and handles creating files/folders, search, list/tree toggle, and file path actions. |
| `ui/file-icon.ts` | **Sidebar file type icons** (2026-11-01): five categories — Markdown, code, images, ordinary documents, unknown files — mapped to existing built-in SVGs, with fallbacks retained for hidden files and files without a suffix. |
| `ui/DeferredUi.tsx` | Large interfaces loaded on demand at first screen: the settings dialog, the right extension bar, and the file picker. The corresponding chunk is requested only when actually opened |
| `ui/PluginDock.tsx` | Right plugin bar with keyboard tab navigation and one active panel rendered at a time. Before pulling panel content it asks the application to flush the active document id and live editor text to the backend, so `nota.document.get_text()` matches what the user is viewing. Only the active page runs Lua `render` |
| `ui/pluginText.ts` | **Those few human-readable strings of the plugin in the UI** (created 2026-09-27, 136 lines): source / signature / language / capability name / location name. ⚠️ The reason: the same string "self-installed · verified" has to appear in **two interfaces** (the right plugin bar + the "Extensions" page in settings); whoever copies a second version will thereafter have "change one place, the other does not move", and that kind of inconsistency **does not report an error**. ⚠️ **Text only** (no JSX, no state, does not touch `api`); ⚠️ **all functions, not a module-level constant table** — at module-level evaluation `t` has not subscribed yet, and `tools/i18n-check.sh` only counts `t(…)` written as literals |
| `ui/PanelBody.tsx` | **The body of one plugin panel** (2026-09-24): pull `nota_plugin_panel_content` → hand to `panel-nodes.ts` to recognize the shape → draw according to the whitelist. Live `nota.ui.stream` messages use the generic smooth renderer: the latest snapshot is the target, `smooth-stream.ts` releases code points through rAF, reduced motion jumps directly to the target, and manual scrolling pauses bottom-follow. |
| `ui/panel-nodes.ts` | **Shape criteria of the panel DSL** (2026-09-24): `normalise` recognizes the JSON given by the backend as **sixteen** node kinds (`heading`/`text`/`fields`/`list`/`buttons`/`empty`/`separator` + `message`/`diff`/`input`/`frame` + `graph` + `chart`/`heatmap`/`share`/`cards`); anything unrecognized faithfully becomes `unknown`. ⚠️ **Shape validation is only here** — the Rust side only cares about "is JSON, has limits", not shape. ⚠️ `消息上限 = 20000` and the host's `面板文本上限` are the same number; change them together. ⚠️ The shape criteria are those tests **that can run without React** (the record card one is `tests/panel-cards.test.ts` with **37 cases**, the heatmap one is `tests/heatmap.test.ts` with **20 cases**); the rest are mostly only watched via `tsc` + opening a window |
| `ui/pluginMenus.ts` | **Merge plugin menu items into the menu table** (2026-09-24, backlog item 42): synthesized id `__plugin:<plugin>:<command>`, the plugin column is inserted before `help`. ⚠️ The **first-come-first-served** shortcut index ⇒ built-ins always win (`docs/13` §8.3). 📌 At `extensionsEnabled = false`, "View → Extension Bar" is removed as well, and the shortcut index disappears with it |
| `ui/plugin-prompt.ts` | **The unified entry point for "ask before clicking"** (2026-09-24): both the menu item's `prompt` and the panel button's `prompt` converge into `问参数`. ⚠️ Cancel ⇒ **the command is not called at all** (not called with an empty argument) |
| `ui/usePlugins.ts` | Orchestrates extension lists, panels, menus, settings, updates, trust and command actions. Before running a column/menu command or declared settings command it flushes the active document through `prepareDocument`. The shared `prepareDocument` is also exposed to `PluginDock` and `ReviewPane` for panel renders |
| `ui/FormatBar.tsx` | Format toolbar (2026-09-24, item 2 of `docs/07`): a row of buttons, **highlight reads `commandState`, clicks go through `runCommand`**. ⚠️ **It has no state of its own** — all data comes from outside. Since 2026-10-25 all buttons use SVG; H1/H2/H3 are also changed to Nota's own drawn icons, no longer depending on UI fonts. ⚠️ The 15-name `TITLES` table for hover tooltips was **moved from module level into the component body** on 2026-09-26 and `t(...)` item by item. ⚠️ **On 2026-10-04 an × was added at the right end** (item 49): `.format-bar-close`, `title`/`aria-label` are all "collapse format toolbar", and the callback is this component's `onHide` prop — ⚠️ **it is the only one in this row of buttons that does not go through `runCommand`**; its landing point is `ui/useChromeVisibility.ts::收起工具栏`. ⚠️ It is **inside** `.format-bar` + `position: sticky` |
| `ui/Icon.tsx` | **UI icons**: by default the icon from `src/assets/icons/` is used as a mask, with color going through `currentColor`. ⚠️ Each `<span data-icon="逻辑名">` line provides both `--icon-base` and `--icon-override: var(--icon-<逻辑名>, --icon-base)` — theme CSS only needs to declare `--icon-<逻辑名>: url(...)` to override. 📌 2026-10-23 added three for the file tree; 2026-10-25 added H1/H2/H3 and source-mark SVGs for quote/unordered list/code fence, with hard-edged pixel versions for CDE. |
| `ui/FindBar.tsx` | Find-and-replace bar (2026-09-24, `docs/07` item 4). ⚠️ It is the **display side + input side**, not the implementation of find: the hit count is always what the editor reports | ⚠️ **2026-10-06 (item 95)**: one more `显示替换` prop—`Ctrl+F` turns on "find only" (does not draw the replace row), `Ctrl+H` is the one that carries it; and **when regex is on, the "whole word" button is greyed out and its value genuinely does not participate** (`\b` does the same thing, and two rulers measuring one thing will inevitably conflict). ⚠️ The pass that computes the options does normalization (`wholeWord: options.regex ? false : …`), which happens only on **the reporting pass**; after regex is turned off, the switches come back exactly as they were.
| `ui/ConfirmDialog.tsx` | Self-drawn confirmation dialog (replaces `window.confirm`). **Controlled**: both open and answer are supplied by `ui/useDialogs.ts`. ⚠️ Since 2026-10-04 **focus is trapped inside the dialog** (`ui/useModalTrap.ts`, item 50)—Tab/Shift+Tab wrap between first and last, `focusin` as fallback; Enter taking the default entry is still in this file
| `ui/PromptDialog.tsx` | Self-drawn single-line input box (2026-09-24, replaces `window.prompt`—on WebKitGTK it is **disabled by default and silently returns `null`**). ⚠️ Focuses on mount. ⚠️ Since 2026-10-04 the focus trap goes through `ui/useModalTrap.ts` (item 50), and its Esc **is not accepted during composition** (`isComposing`/229)—the old rule "Esc is bound to the input box, not to window" still holds as-is; the newly added Esc fills the hole of "when focus is on a button". The nested dialog declares `data-modal-layer` so an outer Settings trap cannot steal typing focus; `allowEmpty` is used only where an empty value is meaningful, such as clearing a trusted signer label.
| `ui/useMenus.ts` | **Wiring of menus and shortcuts** (moved out of `App.tsx` on 2026-09-24): three criteria → `disabledCommands` / `menuChecks` / `usingNativeMenu`. ⚠️ **2026-09-29 (BUG-53) added one more criterion: what the editor has already handled is no longer taken over**—the first statement of that `window` keydown listener is `if (e.defaultPrevented) return;` (as long as any `handleKeyDown` of ProseMirror returns `true`, it will `preventDefault()`, and its listener is attached to the contenteditable, earlier than `window`). Without this statement, `Mod-b` / `Mod-i` would each run once at the top and bottom, and both commands are toggles that exactly cancel out = "pressing it does nothing". ⚠️ The dependencies of the effect that pushes the native menu include **language** (`use语言()`, added 2026-09-26). 📌 **2026-10-07 (line 497): the four clipboard keys gained a pass-through**—`剪贴板键 = {edit.copy, edit.cut, edit.paste, edit.pastePlain}`, when the target is **the CodeMirror inside a block** (`目标.closest(".nota-code-cm")`) it **does not enter the global path** (it has its own whole-line clipboard handling, see `editor/code-block-cm.ts`). 📌 **2026-11-23**: when pushing the native menu, use `nativeMenuPayloadKey` to skip unchanged payloads and apply a short debounce—on macOS, repeated `set_menu` makes the system menu bar (File, etc.) flash open and closed and become unclickable. Same batch exports `zenChromeActive`: focus mode and full screen collapse the shell. The 2026-12-12 batch removed `effectiveMenuRenderer` and the forced-Nota fallback, so `menu_renderer` applies unchanged in normal, maximized and full-screen windows
| `ui/useDialogs.ts` | **"Who is waiting for the answer" of the two self-drawn dialogs** (moved out of `App.tsx` on 2026-09-24): two `useState` + two resolve refs
| `ui/panel-dock-state.ts` | **The three pieces of credential for the plugin bar (which page is current / the content fetched back per page / the text currently being streamed) live outside the component** (added 2026-10-10, `docs/07` item 111): closing the plugin bar = `PluginDock` is unmounted and all state in the component is lost; and while a plugin command is running the host holds the `plugins` lock, which is **exactly the same lock** that `nota_plugin_panel_content` wants, so on reopen that "refetch" cannot come back (the user-reported "close the panel and reopen and it's gone"). This holds that `记忆` (the three states of `起始页`: `undefined` is "never selected", `null` is "the user stopped on the plugin list page themselves"; `记住内容表` wipes `busy`—without wiping, reopening shows a row of grey buttons that can never be resolved) and the pure functions `这一页画什么` (one of which is **when the content cannot be fetched back but there is streaming text, draw the text first**). ⚠️ In-process, not persisted to disk. Criteria `tests/panel-dock-state.test.ts` (44 items)
| `ui/credits.ts` | **The list on About → Credits**: Nota itself comes first with BSD-2-Clause, followed by permissively licensed direct dependencies copied against `THIRD-PARTY.md` §1/§2. Written as a function so translations are evaluated on demand. The row list is not the full transitive dependency closure. |
| `ui/settings/panes/SpellLangPicker.tsx` | **The control for the "Spell check languages" cell + where the dictionaries come from** (created 2026-10-10, **major revision 2026-10-11**): a list that **can check several at once** (follow system is the first check in the list—checking it means clearing, not a parallel switch) + a "add custom tag" cell + the **install dictionaries** section below (import `.zip` / show dictionary directory in folder / directory path / hints for the three options). ⚠️⚠️ **The capability of the candidates is reversed**: the 2026-10-10 version was a **hard-coded table** (at that time it could not list "what is installed on this machine", all four listing methods were unreliable, measured in the `commands/webview.rs` file header); today the engine is our own (only recognizes `.aff`/`.dic`), "can be scanned" and "can be used" have become the same thing, so the list is drawn **in two tiers**: **installed** (from `nota_spell_dictionaries`) and **common but not installed** (checkable, with "not installed" written beside it—making them unclickable would make users think "this software doesn't support German"). ⚠️ It is **not a page**, but a cell in the "Editor" page (the value goes through `spellcheck_langs` written by `paneWriter`) |
| `ui/useExport.ts` | **Wiring of export, import and print** (moved out of `App.tsx` on 2026-09-24): get body → get theme → generate HTML → ask for destination/hand to system → report result. ⚠️ The body **must be taken from the editor**; failing to get the theme **does not count as failure**. 📌 **2026-10-25 custom exporters**: `导出为(id)` serves fixed PDF, `导出自定义(id)` reads the parameters, style file and "locate after export" switch of that item in settings; both share the same Pandoc detection, save dialog and PDF light-mode gate. The five imports of 2026-10-19 still go through the same detection. ⚠️ Three tiers of default destination, and **not the same thing as "Save As"**
| `ui/useExportFeature.ts` | Thin wrapper around `useExport`: injects a stable `启动导出设置` when settings have not landed, and hands the final `exportSettings` to both the menu and the command table. Splitting it out also keeps `App.tsx` under its hard limit of 1000 lines
| `ui/export-templates.ts` | **Exporter templates and style parameters** (created 2026-10-25, 59 lines): nine default custom exporters, `自定义导出命令(id)` generates stable menu ids, `样式文件参数(format, path)` generates parameters only for Word/ODT (`--reference-doc`), EPUB (`--css`) and LaTeX (`--include-in-header`), and normalizes Windows path separators to `/`
| `ui/export-menu.ts` | **Inject custom exporters into "File → Export"** (created 2026-10-25, 37 lines): fixed items remain PDF / HTML two tiers / image, and below the separator entries are generated in the order of the array in settings; after deleting, renaming, or moving up/down, the menu is rebuilt together with the identity of the settings object
| `ui/SidebarContextMenu.tsx` | **The action popover of the file sidebar** (created 2026-10-25): title row and top-right close button, file action group, list/tree icon group, current directory and file path actions. Width, height and theme variables are handled by `sidebar.css`, `Sidebar.tsx` is only responsible for giving it pointer coordinates and callbacks. The menu can still pop up when there is no workspace, with new folder, search and refresh disabled
| `ui/useDocTheme.ts` | **Applying/switching/opening the directory of document themes** (moved out of `App.tsx` on 2026-09-24). ⚠️ **Separate** from the UI theme's `applyTheme`: that one synchronously writes attributes, this one needs to fetch back + scope, different rhythm. ⚠️ Since 2026-09-25 there is an extra layer of **slot** (`useDocThemeSlot`): after `appearance.dark_theme_separate` is opened, what takes effect in dark mode is the `dark_document_theme` one, so "which one to read" and "which one to write" must be from the same source; two pure functions are exported for display in the settings page. 📌 **2026-10-25 removed implicit dark pairing**: when selecting `adwaita` / `minimal` / `latex`, that theme is used as-is even if the UI is dark; only when `*-dark` is explicitly selected, or "use a separate set in dark mode" is turned on, is the dark document slot used. Criteria `tests/doc-theme-mode.test.ts`. ⚠️ 2026-10-04 (item 41): `主题接线` has one more cell `重扫`, called after **Open theme folder…** returns successfully; since 2026-12-05 it also reruns after the event-driven theme watcher reports a CSS or asset change, with no polling
| `ui/useAppearance.ts` | **Wiring of the several axes of "Appearance"** (added 2026-09-25, moved out of `App.tsx`): UI style/light-dark/theme color all land in `<html>` together (the unsubscribe of `applyTheme` must be handed out, BUG-7) + zoom lands in the webview (converted to `ui/useZoom.ts`). ⚠️ **Since 2026-09-27 it has a return value**: `useZoom` hands it **the actions of the three zoom tiers** (zoom in/zoom out/actual size), passed through as-is to `App.tsx` → `ui/useCommandTable.ts` → menu and shortcuts. ⚠️ What is passed out is **the same object**, no longer wrapped in another layer, because its identity is stable (`useMemo` passes)—this is exactly the difference between why the four clipboard items must be split apart and this one need not be |⚠️ Several axes land in different places but belong to the same page; putting them together is so that "when changing the appearance page you know where the code is". ⚠️ That half table of `[appearance]` (`accent` is in it) and document themes **are both not here**
| `ui/useZoom.ts` | **UI zoom + editor base font size + Ctrl+wheel + the three keyboard tiers**: exports the recommended editor font size. Real Ctrl+wheel follows the configured target; touchpad pinch gestures and the native Linux pinch event always change whole-page zoom in ten-percent steps. Zoom updates immediately and persists after 400ms. |
| `ui/useRecordingAssistant.ts` | Developer Mode command layer for trusted input recording. Starts and stops the existing DevKit recorder, suppresses the recorder's own toggle shortcut, saves the resulting JSON script, and refuses export until a recording exists. |
| `ui/useUiMode.ts` | **The single criterion for "is it light or dark right now"** (added 2026-09-25): `ui_mode`'s three tiers resolve to two values + subscribe to `matchMedia` (only the `auto` tier attaches a listener). ⚠️ Shared by the three askers (appearance thumbnails / the document theme page / `useDocTheme`), do not write a separate copy for each
| `ui/useChromeVisibility.ts` | **Show/hide of the status bar / formatting toolbar / menu bar** (moved out of `App.tsx` on 2026-09-25, **the menu bar is the third one added 2026-09-28**—the user specifically said "also allow the user to hide the top bar, i.e. 'File', 'Edit' and so on"). ⚠️ The menu bar item does one more thing than the other two: **at the moment it is hidden, emit a 6-second hint** (`Alt+M` + two paths in the settings page), because the menu bar itself is the only signpost for "where it can be changed back"—once it is hidden, there is no longer a line of text on the UI saying it can be turned back on. ⚠️ The criterion is a **transition** (`true → false`), not "it is currently hidden": settings are read in asynchronously, and the latter would pop up once on every startup. ⚠️ The value **is not state but a derived value of `settings.appearance`**—these two originally each had an in-memory state, and the two same-named switches in the settings page had no readers at all, so "turn it off in the menu and it comes back after restart, turn it off in settings and nothing happens" (`docs/07` §2). ⚠️ When writing, the **entire table** of `appearance` must be written back together; giving only one field will wipe the other fields in the table to defaults. ⚠️ The toolbar is **three tiers** (`ToolbarMode` = always show / show on hover / never show, default **never show**), and the hover tier catches the mouse with an **8px** sensing band (`顶部触发带`, the constant is in this file)—⚠️ do not confuse it with the **6px** `--zen-peek` of immersive mode: **the two bands are not the same thing** (one summons the toolbar at the top of the main area, the other summons the menu bar at the top of the window), and the numbers are deliberately different. Details in `docs/04` §5. ⚠️ **2026-10-04 added an exit `收起工具栏`** (item 49): the × at the right end of the toolbar goes through it, writing `setChrome({ toolbar: "never" })`—**the same setter and the same parameter as the menu `view.toolbarNever`**. Placed here rather than writing the arrow inline in `FormatBar`, because the owner of the "toolbar show/hide" state is this one ⚠️ **2026-10-16: in immersive mode the hover toolbar must yield to the top bar** (both occupy the topmost 38px of the window): the toolbar as a whole moves down by the height of one top bar to complete the handover. |
| `ui/useEditorCommands.ts` | **Send a menu command into the editor** (moved out of `App.tsx` on 2026-09-24, about 100 lines): `run` is passed through directly, "Insert Link" first asks for name and address. ⚠️ When passing through, **the return value must be checked**—`false` says "not implemented in this mode", and not checking means "clicking does nothing". ⚠️ "Insert Image" **is no longer here since 2026-09-26** (moved to `ui/useImageInsert.ts`): that path needs the host's result (whether it was written to disk, and where), and also needs to attach two global listeners for paste and drop, not just "ask a question then pass through". 📌 **2026-10-07 two changes (items 96 + 102)**: ① the parameter prompt changed from `askPrompt` (a single-line URL) to `askLink` (two fields), prefilled with "the current value of the link at the cursor → otherwise the currently selected text"; ② **`run("link")` is rerouted** to "Insert Link"—the 🔗 in the formatting toolbar goes through the `按钮.cmd` path, and without rerouting it still calls the upstream toggle, with the result being **attaching an empty `href` link to the selected text** |
| `ui/useImageInsert.ts` | **Wiring for inserting images** (added 2026-09-26, 216 lines, first batch of backlog item 62): `插入图像()` opens the dialog; the other two routes are **paste** (capture-phase `paste` on `document`, and it only takes over when the editor area has focus—otherwise even pasting into the address bar would be hijacked) and **drag-in** (Tauri's `onDragDropEvent`, because at `dragDropEnabled: true`, HTML5's `drop` **cannot get the file**). All three routes share the same `落一张`. ⚠️ The single copy of the criteria and formulas lives in the host (`commands/image.rs`); this file is only responsible for "when to ask, and who to hand it to after asking" |
| `ui/ImageDialog.tsx` | **The "Insert Image" dialog** (added 2026-09-26; ⚠️ as of 2026-10-04 the two source tabs support ←→ arrow keys, `useTablistKeys`, item 50): two pages—**Local file** (path + "Browse…") and **Web address** (URL + a note that it will be downloaded locally)—plus an alt text field. ⚠️ It **only governs the shape of the parameters**; it does not decide where to place the image or whether to copy it: those are decided by the host's `nota_image_place` according to user settings |
| `ui/LinkDialog.tsx` | **The "Link" box** (added 2026-10-07, items 96 + 102): two fields, "Link display name" + "Link target". ⚠️ **It is not `PromptDialog`**—that box's primary field is the first one (clearing it = cancel), while the link box's primary field is the second one (empty address = cancel; an empty name is normal and the address will be used instead); it also has an extra **"Remove link"** button (only drawn when editing an existing link), which is the third route. ⚠️ Overlay `mousedown` = cancel, `Esc` = cancel, the first field is auto-focused and fully selected, word-for-word identical to the other three custom-drawn boxes |
| `ui/useLinkClick.ts` | **Clicking a link in the body text** (added 2026-10-07, item 96): single-clicking a normal Markdown link → opens the same "Link" box (prefilled with the current value); `Ctrl`/`⌘` + single click → system browser. 📌 **Since 2026-12-12 raw HTML links follow the same rule**: a plain click enters the HTML block's source editor, and only `Ctrl`/`⌘` + click opens it. The open path hands `http(s)` / `mailto` / `tel` to the system; relative paths are resolved against the current document directory and then handed to the document-opening flow. Dangerous protocols are not allowed through; on the read-only side, nothing is done. ⚠️ `preventDefault` cannot be omitted—that is a real `<a href>`. ⚠️ Also emit a `光标处那条链接()`; "Insert Link" uses it to prefill the current value |
| `ui/EmojiDialog.tsx` | **The "Insert Emoji" picker** (added 2026-09-27; ⚠️ as of 2026-10-04 the category tabs support ←→/Home/End, item 50): search box + 11 category buttons + grid; Enter selects the first result. ⚠️ **Search does substring `includes`, deliberately inconsistent with the completion panel's "prefix matching only"** (the panel filters as you type, whereas this box is for "I know what I'm looking for"; the rationale is written in the file header). ⚠️ It **returns only one character** (`askEmoji()` takes no request parameters) and **does not touch the document**: where to insert is handed by `App.tsx`'s `插入Emoji` to `run("insertText", …)`. ⚠️ The 11 category names are written as **literal `t("表情")`** via `分类文案(一类)`'s `switch`: `tools/i18n-check.sh` only recognizes literals; writing `t(变量)` would cause these 11 English entries to be counted as "dead keys" (FAIL) |
| `ui/AppDialogs.tsx` | **The assembly of the overlay family** (added 2026-09-27, about 70 lines): pandoc panel + confirmation box / input box / image-insert box / Emoji picker. ⚠️ **Moved out of `App.tsx` solely for the hard 1000-line limit** (that file reached 1024 lines after adding Emoji); what was moved is "the layer that floats above the body text and is independent of which document is open". ⚠️ It accepts only **one `对话框` object** (the promise-style Q&A of `ui/useDialogs.ts`), not spread into a dozen props—miss one and a box **can never be closed**, with no error. ⚠️ **The order here is the stacking order** (later-drawn covers earlier-drawn) |
| `ui/CommandPalette.tsx` | **Shell command palette** (2026-11-22): `Ctrl+Shift+P`, search, availability states, focus trap and keyboard navigation. It closes before dispatch and reuses the normal menu route. |
| `ui/command-palette.ts` | **Command palette policy**: flatten the effective menu tree, merge dynamic theme entries, deduplicate ids, rank search matches and skip disabled commands. |
| `ui/LicenseDialog.tsx` | **The full license text box** (added 2026-10-04): opened by clicking that hyperlink under "About → Legal information". ⭐ **The full text is not copied a second time**: it uses Vite's `?raw` to read **the `LICENSE` at the repository root** as a string (the same technique `ui/nota-mark.ts` uses to read `nota.svg`); change `LICENSE` and this box follows, without touching a single line of code. ⚠️ **Opened in-process** (not handed to the system browser, nor a new OS window): the former would require `opener:allow-open-url`, the latter `core:window:allow-create` or similar capabilities; this route touches neither. ⚠️ The shell (`.confirm-backdrop` / `.confirm-dialog`) is **shared** with other boxes; only `.lic-*` is added (`src/styles/overlay.css`). ⚠️ It **covers the About box** (both layers have z-index 200; order is determined by DOM order), and `Esc`'s ownership is yielded by the effect in `ui/AboutDialog.tsx` |
| `ui/AboutDialog.tsx` | **The "Help → About Nota" box** (added 2026-09-28, replacing `ui/useAbout.ts`—that one **has been deleted**): redone following GNOME's About window (large icon + name + author + version pill, below it **home page + four subpages** + two lines of external links). ⚠️ **Changed once on 2026-10-04**: Troubleshooting changed from a "permission list" to **two tables: build information + local machine information** (`nota_diagnostics`); permissions moved to a **newly added "Permission List" page**, changed to a two-column table (permission description | notes); the license name under Legal information became a **hyperlink** (opens `ui/LicenseDialog.tsx`); ⚠️ **the seven "what was not requested" items + the THIRD-PARTY.md pointer sentence under acknowledgments were both deleted**—the user's overall directive this round was **delete everything** ("delete the long stretches of useless AI-flavored descriptions under the various menus"); if they are to be added back, add them here. ⚠️ **It used to be a `ConfirmDialog`**; the last sentence of that old ledger entry was "split it when the day comes that it really needs **section jumps / collapsibility / icons**"—**that day has come**. ⚠️ **The switch is not in this file** (the three cells `关于开着` / `开关于` / `关关于` are in `ui/useDialogs.ts`, a **different route** from the other four boxes: it asks nothing and is a report you read and close); ⚠️ the two tables (acknowledgments / permissions) **are built at render time**, not module-level constants (at module evaluation time the language is not yet determined); ⚠️ **it must still pop up even if the version cannot be obtained** ("About" is exactly where users come to check the version); ⚠️ the mnemonic key uses HTML `accesskey`, **whether WebKitGTK honors it has not been verified by opening a window** (a `docs/07` ledger item) | ⚠️ **2026-10-06: every entry on the "Acknowledgments" page gained two things—a project home page link and a license** (user: "the links and license notices in here", referencing Typora's acknowledgments page). The name itself is the external link (goes through `opener:allow-open-url`, a different matter from the "Legal information" entry that **opens an in-process box**); the license occupies its own line (`.about-item-license`, one notch fainter than "what it is used for"). ⚠️ **Links must not be written from memory**: same source as the `THIRD-PARTY.md` batch (crates read `cargo metadata`'s `repository`, npm reads `package.json`'s `repository`).
| `ui/useFocusSession.ts` | **The entire forced-focus tier** (added 2026-09-28, moved out of `App.tsx`, **130 lines**): consolidates the four hooks (`useForceFocus` / `useFocusAlarmSound` / `useFocusIntro` / `useFocusTrace`) into **one export**, leaving only a single destructuring statement on the `App.tsx` side. ⚠️ **The reason for moving it is exactly the hard 1000-line limit** (`App.tsx` was at 998 lines at the time), not "these hooks look alike"—the four each do their own thing; only "all belong to the forced-focus tier" groups them together |
| `ui/share-card.ts` | **Internationalist grid version 1080×1350 share image** (redone 2026-10-31): solid-color paper, top accent bar, author identity, integer ruler, large numbers, and three-column metrics. `shareCardSvg` serves preview, PNG, and clipboard simultaneously, ensuring all three are consistent. The avatar accepts only embedded data URLs; the official website QR code is written as an SVG path from the `qrcode` matrix, with no external requests. `SafeFileName` still takes the last path segment first and then sanitizes |
| `ui/share-card-identity.ts` | **Share identity persistence** (created 2026-10-31): `{name, avatar, includePromotion}` is stored in localStorage; by default there is no name, no avatar, and the official website QR code is disabled. The name has control characters stripped and is limited to 48 characters; the avatar accepts only PNG/JPEG/WebP data URLs; `useSyncExternalStore` keeps all share entry points in sync |
| `ui/avatar-crop.ts` / `ui/AvatarCropDialog.tsx` | **Circular cropping after avatar upload** (created 2026-10-31): the image fills a 320px square canvas with cover, and a circular mask indicates the final avatar; supports dragging, 100–300% zoom, and boundary clamping, and shows approximately how much of the original image the circular area covers. On confirmation, outputs a 512×512 JPEG data URL. The geometry calculations are pure functions; the popover reuses `useModalTrap` |
| `ui/nota-mark.ts` | **Embedding the logo into someone else's SVG** (99 lines, 2026-09-27): `src-tauri/icons/nota.svg` is read as a string via Vite `?raw` → strip the XML declaration/comments/wrapper → assemble into a `<svg x= y= …>` that can be inserted into the share image. ⚠️ **To change the icon, only change that one `.svg`**. ⚠️ There are **two** icons on the same image, and each instance's id is prefixed (the browser only recognizes the first of duplicate ids); ⚠️ the outside is wrapped in `<clipPath>` to clip to the icon's own rounded backing—without clipping, it would be a **white square** on the dark card ⚠️ **2026-10-16: the backing coordinates changed with the new icon** (`92/95/1070/1066/rx255`, the previous version was `167/155/920/948`)—its clipping box must match the card in `nota.svg` pair by pair. |
| `ui/chart-ticks.ts` | **The scales on the chart** (118 lines, 2026-09-27): `读刻度` + `推纵刻度` + `格式化数`. ⚠️ **The two axes have different responsibilities**—only the data knows the upper and lower bounds of the vertical axis (`points` normalizes itself), and only the plugin knows the horizontal axis (which moment each index corresponds to). ⚠️ Positions are **ratios from 0 to 1**, not pixels. ⚠️ On the panel side it can only be an **HTML overlay**, not an SVG `<text>` (`preserveAspectRatio="none"` would distort the text along with it). ⚠️ `share-card.ts` only imports `格式化数` and types from here; **the vertical scale derivation is written separately in each place**. There are **12** test cases in `tests/chart-ticks.test.ts` (pinning the **tenfold** regression where "`格式化数(109.5)` was once written as `11`") |
| `ui/heatmap.ts` | **Heatmap for long-term records** (256 lines, 2026-09-27): the Contribution Graph-style one-cell-per-day small squares (user: "a heatmap like Contribution Graph, recording long-term data. Only record typed character counts"). ⚠️ **It only computes cell positions, it does not draw** (same division of labor as `chart-ticks.ts`: the plugin provides data, this provides layout, `PanelBody.tsx` draws), so "which cell is which day" can be tested independently of React. ⚠️ Three conventions: **one column = one week, starting Monday** · **the last column ends at the day of `止`, with blanks below** (drawing the coming days as "0 characters" would be fabricating data) · **missing days count as 0, not "none"**. ⚠️ It **does not know "today"** (the right end is determined by the `止` given by the plugin). ⚠️ Month labels go through `Intl` and **do not hardcode "month"**. There are **20** test cases in `tests/heatmap.test.ts` |
| `ui/Home.tsx` | The screen when there is no document |
| `ui/SpellMenu.tsx` | **The "Select Spell Check Language" menu in the status bar** (created 2026-10-11; the user pasted a Typora screenshot and said "**learn from their menu and do the same**"): a small heading + "Detect language automatically" + "Do not use spell check" + a whole column of **native language names + short codes** (currently pulled from `nota_spell_dictionaries`, scrollable) + a pinned "Global settings…" at the bottom. ⚠️ It queries the dictionary once itself and obtains its own `useState`, precisely in order not to break the two rules of `StatusBar.tsx` / `useStatusBar.ts` that "there is not a single `useState`". ⚠️ The shape of this menu and the two measured pitfalls are in `docs/04` §2.5b; the criteria are in `docs/06` §5.63. |
| `ui/spell-langs.ts` | **Language catalog** (created 2026-10-11): tag (`de_DE`) → **native language name** (`Deutsch`) + **short code** (`DE-CH`). Two interfaces (the status bar menu and the settings page cell) share this one copy. ⚠️ Names **do not go through `t()`** (the very people to serve are "those who only recognize how their own language is written"); ⚠️ those with regions **must** have a suffix appended (`en_AG` → `English (AG)`)—without it, the left column would be a row of identical `English`. |
| ~~`ui/settings/open-request.ts`~~ | ⚠️ **Deleted entirely on 2026-10-16**: it was a one-shot mailbox for "open the settings window to a certain page" (created 2026-10-11, about 30 lines), set up for the "Global settings…" entry at the bottom of the status bar spell-check menu. That day the user looked at the screenshot and called out "**I think there should not be a 'Global settings' button here**"—that button, along with the entire chain built for it, was removed; the rationale and criteria are written in the `ui/SpellMenu.tsx` file header and `docs/07` item 121 |
| `ui/StatusBar.tsx` | **Bottom bar** (**464 lines**; redone against Typora on 2026-09-30, and later the same day the hover half was added per five reference images): **two switches on the left** (sidebar toggle / source-WYSIWYG) + **the single statistics cell on the right + the two buttons that appear on hover on either side of it** (`A✓` spell check, `⌄` word count menu) + the forced-focus balance cell (appears only while running). ⚠️ The former cells (file path, `● 已修改`, mode name, `严格`, character count, line count, approx. minutes) — the user answered "delete all the rest" — **not one was lost**; each just has its own landing spot (`● 已修改` went into the window title, the four numbers went into that small menu). ⚠️ None of the four buttons **stores its own state** (`sidebarOpen` / `App.tsx`→`ui/useFileKindMode.ts`'s **in-session** mode / `appearance.status_metric` / `editor.spellcheck`); they only draw the shape and hand the click back as-is. ⚠️ **The language list in image 3 was deliberately not built** (WebKitGTK has no API to enumerate dictionaries); that menu has only two items. ⚠️ **On 2026-10-04 a fifth button was added at the far right: that ×** (`.status-btn.statusbar-close`, item 49) — `onHide` prop, landing spot is the `设界面` passed in by `useStatusBar` (= the `setChrome` of `App.tsx`), **close only, never open** (with `!` written, clicking it in the state where × is not on screen would **open the bar**). ⚠️ It **does not follow** the two hover-only buttons (`.status-aux`), and it **is not hidden** when there is no document (it is about "whether this bar is drawn"). ⚠️ The position must be **inside `.status-right`** (`space-between` + a third child would squeeze the word count into the middle) |
| `ui/useStatusBar.ts` | **Wiring of the pile of status bar props** (**133 lines**, moved out of `App.tsx` on the evening of 2026-09-30 — that time `App.tsx` hit 1003 lines, past the 1000-line hard limit): the four cell values read `settings.appearance.status_metric` / `settings.editor.spellcheck` / **mode (since 2026-10-07 this is the in-session state in `ui/useFileKindMode.ts`, no longer from `settings`)** / `sidebarOpen`, each with a callback for writing back. ⚠️ **It has not a single `useState`** (how "no third source of truth" lands at this layer). ⚠️ Both patches first spread that table (`updateSettings` only does a top-level shallow merge). ⚠️ The return type is `ComponentProps<typeof StatusBar>`, **not hand-copied**. ⚠️ **On 2026-10-04 one more cell was taken in: `设界面`** (the × from item 49): what `App.tsx` hands it **is exactly that `setChrome`**, so × and the menu "View → Status Bar" write the same cell. ⚠️ **The caller is deliberately made to pass the setter in, rather than spreading `appearance` here** — spreading it would be a second write path for the same setting |
| `ui/SidebarResizer.tsx` | **The draggable handle on the right edge of the sidebar** (**111 lines**, created 2026-09-30): `侧栏宽默认` 240 / `侧栏宽最小` 180 / `侧栏宽最大` 480 + pure function `夹侧栏宽` + component `SidebarResizer({ onCommit })`. ⚠️ During the drag it writes directly to the `--sidebar-width` on `<html>`, **and only persists on release** (the precedent set by `ui/useZoom.ts`); ⚠️ the component renders **inside** `.sidebar` (measuring the left edge of `parentElement`). ⚠️ **Only this one edge is done** — the width of the right plugin bar is still fixed (the user only named the sidebar) |
| `ui/view-modes.ts` | **Names of the three edit modes** (2026-09-24, **45 lines**). ⚠️ **On 2026-09-30 the short-name column was deleted**: originally there was one long and one short (`short` for the status bar, `full` for menus and settings); after the status bar became a single `</>` icon the short names had no readers; the two Chinese entries `"Source"` / `"Split"` in `zh-ui.ts` were deleted along with them (keeping them would be dead keys, and `i18n-check` ③ would FAIL). ⚠️ **Since 2026-10-07 even `VIEW_MODE_LABELS` has no readers** (the "Edit Mode" dropdown in preferences was deleted together with "mode is no longer persisted") — this file **was not deleted**; it is kept because that `Record<ViewMode, string>` is **the only place that will fail to compile on the spot** when "a fourth mode" is added (the reason, along with "don't clean it up just because nobody imports it", is written in its file header). ⚠️ **Names only, no switching logic** — switching is in `设模式` / `ui/commands.ts` of `ui/useFileKindMode.ts` |
| `ui/Toasts.tsx` | Toast (42 lines, **display only + click the × to dismiss**; when it disappears is decided by `ui/useToasts.ts`). ⚠️ **Not a single line of styling** — appearance is all in `styles/toast.css` (the section split out of `app.css` on 2026-09-29) (the table for that section is in `docs/04` §2.6) |
| `ui/useToasts.ts` | **Host of the toast** (47 lines, moved out of `App.tsx` on 2026-09-25, when this file was 958 lines): `toasts` array + `toast(msg, level?, ttlMs?)` + `dismiss`. ⚠️ The text is still supplied by the caller; this only handles "when it disappears" — that rule has two counter-intuitive branches: `error` stays 8 seconds (the other 3.2 seconds), **`ttlMs === 0` does not auto-dismiss** (for toasts that "describe a state, not the thing just done", e.g. failing to read settings at startup) |
| `ui/ErrorBoundary.tsx` | Render error fallback + global error hook. Besides "Try to continue", the error page also offers "Quit Nota", which goes straight through `api.window.quit()`, avoiding a deadlock in the app shutdown flow on an invisible confirmation dialog when the frontend has already crashed |
| `ui/outline.ts` | Pure functions for word count (`countText` / `Counts` / `isCjk`). ⚠️ Since 2026-09-27 **the outline half has moved to `editor/headings.ts`**; 📌 **2026-10-25 large-file optimization**: no longer `spread` the whole text and hand every Latin character to a Unicode regex; instead a single UTF-16 pass, an ASCII integer fast path, and surrogate-pair merging. The 5.18 MB sample went from about **1.89 seconds down to about 0.12 seconds**; character count is still by Unicode code point, and CJK is still counted word by word. Criteria `tests/count-text.test.ts`: 9 items |
| `ui/ReviewPane.tsx` | Plugin panel displayed in the editor area. It looks up the panel title and reuses `PanelBody`; pull refreshes first flush the active document through the same `prepareDocument` callback used by the dock and command actions |
| `i18n/index.ts` | **Frontend i18n** (2026-09-25): `t(原文, …参数)` / `语言()` / `定语言()` / `useT()` / **`use语言()`**. ⚠️ **The key is the source text** (same language as the plugin system), so an untranslated string resolves to itself; ⚠️ **since 2026-09-28 the "source text" is English** (the direction the user set: English is the primary language, Chinese is a translation pack), translations are in `i18n/zh*.ts`, and the four `en*.ts` files were deleted; ⚠️ the module-level **fallback is `en`** (same value as the host's `lang.rs::应用兜底`, the two comments point back at each other) — the UI cannot be blank before the language has been fetched, and since English is the source text this landing spot is **always complete**; ⚠️ components **must** call `useT()`; the module-level `t` **will not** trigger a re-render; ⚠️ when you **are not drawing text but using the language as a dependency** (pushing native menus, recomputing memos), use `use语言()`; ⚠️ `{0}` / `{1}` are placeholders |
| `i18n/zh.ts` | **Main entry point** for the Chinese tables (**four tables**, split on 2026-09-26, renamed on the 2026-09-28 flip): this file is now only the file header + the aggregate export `中文表 = { ...界面表, ...设置表, ...运行表 }`; the real entries are in `i18n/zh-ui.ts` (UI skeleton) · `i18n/zh-settings.ts` (ten settings pages) · `i18n/zh-runtime.ts` (hooks and runtime errors). ⚠️ Coverage **has been the entire UI since 2026-09-26** (previously only the plugin area). ⚠️ For the entry count, **run `bash tools/i18n-check.sh` and look** — don't copy the number from the docs; it moves with the code on its own |
| `ui/PandocPanel.tsx` | The panel shown when pandoc **is not detected** (2026-09-25, written against the `SlidevPanel.tsx` of that time, **sharing the same set of CSS classes** — ⚠️ that file was deleted on 2026-09-25 together with the Slidev split into a plugin, see `docs/04` §2.6c). ⚠️ Appears only in `missing` / `unknown`; ⚠️ it must make clear that **PDF has a second path** (when pandoc is not installed but `fallback_pdf` is true, the primary button is "Export typeset by Nota itself" rather than "Go to the website"); ⚠️ in all other cases **always keep one more "Try anyway"** |
| `ui/useImmersive.ts` | **Immersive mode (focus / fullscreen)** (moved out of `App.tsx` on 2026-09-25, 184 lines). ⚠️ The two modes **merge into the same attribute** `data-zen` (`display:none` collapses the shell, components are not unmounted, so sidebar pages / plugin pages / tabs are all still there); ⚠️ fullscreen **reads the window, keeps no bookkeeping** (`isFullscreen()` + `onResized` mirror it back); ⚠️ `有浮层` must be **listed one by one**, not pre-combined into a single boolean at the call site — otherwise adding a fifth overlay means changing `App.tsx`. Styling is in the "Immersive Mode" section of `styles/app.css`; for both halves together see `docs/04` §2.10 |
| `ui/useFocusDim.ts` | **The focus-mode dimming level lands on `<html>`** (added 2026-10-04, item 45, per the VMark windowed version): reads the three levels of `appearance.focus_mode_dim` (`standard` / `strong` / `stronger`) and writes `data-focus-dim`; CSS selects `--focus-dim` by attribute; **the default level does not set the attribute** (so the DOM stays clean), `settings === null` goes through `默认档 = "standard"`. ⚠️ Same technique as `ui/useCodeBlockPrefs.ts` (`<html>` on `data-*`, without rebuilding the editor). ⚠️ `默认档` must have **the same name** as the Rust `FocusDim::Standard` (that `#[default]`); the symptom of a mismatch is "the first frame at startup is drawn with one value, then jumps when it is read back". ⚠️ The two dimming selectors share one variable, and `tests/focus-dim.test.ts` pins the five names together |
| `ui/element-inspector.tsx` | **Element hover inspector for developer mode** (2026-11-01): mounted only when `debug_mode && element_inspector`. When the pointer passes over a button, link, input, menu item or ordinary element, it reads the computed style and shows the selector, font, color, box dimensions, padding and border radius; it prefers to display below and flips above when there is not enough space. body portal + `pointer-events: none`, it does not steal hits and does not modify the body text. Criteria `tests/element-inspector.test.ts`: **16 items** |
| `ui/useSelectableUiText.ts` | **DOM bridge for the developer mode "UI text selectable" switch** (2026-11-04): only when `debug_mode && select_ui_text` does it write `data-ui-text-selectable="true"` to the root element; after developer mode or the switch is turned off it writes back `"false"`. CSS only globally enables shell selection under this attribute; the body text, CodeMirror and form controls do not depend on the switch. Criteria `tests/select-ui-text.test.ts`: **4 items** |
| `ui/VimStatusOverlay.tsx` | **Fixed positioning layer for the Vim mode hint** (2026-11-01): the status text is rendered through a body portal and uses `ResizeObserver` to follow the real visible rectangle of `.editor-pane`, pinned to the bottom-left corner of the editor area, above the tab bar and status bar. The hint does not scroll with the body text. The wiring assertions in `tests/plugin-vim-engine.test.ts` watch the anchor and the portal |
| `ui/settings/ColorPicker.tsx` | **Custom-drawn theme color picker** (2026-11-01): 9×5 swatches, arrow keys/Home/End, custom hex input and portal positioning; it no longer creates a native `<input type="color">`. Criteria `tests/color-picker.test.ts`: **4 items** |
| `ui/useWindowTitle.ts` | **Window title** (added 2026-09-25, 61 lines, item 51): `useWindowTitle(标题, 脏, 带文件名 = true)` writes `{标题}{ •} — Nota` into the native window title. ⚠️ **Not `document.title`** — that cannot get out of the WebView. ⚠️ The concatenation step is a **pure function `窗口标题()`**, so it can be verified separately (the format of `setTitle`'s result cannot be read off a screenshot, so it can only rely on this layer). ⚠️ Failures are **silent**, same policy as the `同步全屏` in `useImmersive`: it is not a user-initiated action, and reporting an error would leave nothing to remedy. ⚠️ **On 2026-10-04 (item 45) a third parameter was added**: when `appearance.show_filename_in_titlebar = false`, the whole sentence is just the app name — **that `•` dirty flag also becomes invisible** (it is concatenated into the title); the other landing spot for unsaved state is the dot on the tab (`ui/TabBar.tsx`), already recorded on that field.
| `ui/useWindowRegistry.ts` / `ui/useAppWindowRegistry.ts` | **Cross-process window IDs, tab transfer, and ID hints** (2026-11-14): Poll the runtime registry; a task request is confirmed by the target window before the source tab closes; when the ID input box is open, all window titles temporarily get a fixed-width ID appended, and holding `Ctrl+Alt+I` shows a semi-transparent ID overlay. Target focus is controlled by appearance settings. |
| `ui/WindowPickerDialog.tsx` / `ui/window-picker.ts` | **Window ID selection box**: Pure functions handle zero-padding, width, and validation of own-window/nonexistent IDs; submit immediately once the input reaches full width and the target is valid, no Enter needed. `Esc` cancels. |
| `ui/WindowIdOverlay.tsx` | **Semi-transparent window ID overlay while the shortcut key is held**, disappearing immediately on release, focus loss, or when the page is not visible. |
| `src-tauri/src/window_registry.rs` / `commands/window_registry.rs` | **Window registration and transfer channel**: Atomic request/confirm files in the runtime directory; closed IDs are left empty and existing windows are not renumbered; a window releases its own ID on exit. |
| `ui/useDocuments.ts` | **Document lifecycle** (moved out of `App.tsx` on 2026-09-25): new / open / save / save as / close / reload / **switch page**. ⚠️ `saveDoc` **returns a boolean**—"did the save succeed" is the caller's (close flow's) criterion; it must not rely on reading state afterward. ⚠️ **Page switching always goes through `切换文档`**; "auto-save when switching files" lives there (it must save **before** `setActiveId`; reversing the order swaps the bodies of the two documents); ⚠️ **the identity of `openPath` is load-bearing**; the startup effect of `App.tsx` depends on it, so `saveDoc` / `切换文档` reading the document list **must go through `docsRef`**. `newDoc(name)` is the sidebar path for creating a real file: write to disk on the host side, refresh the workspace tree, then switch. |
| `ui/useAppEvents.ts` | Application-level host event wiring and active-document notification. `nota:document-edit` handles `insert-at-cursor` and `replace-all`: insertion commits at the live selection, while replacement cancels pending synchronization and applies one undoable editor transaction via `replaceAllFromHost`. Unknown operations are dropped |
| `ui/useAutosave.ts` | **The timer half of auto-save** (2026-09-25): `autosave_seconds` (N seconds after typing stops) decides at expiry whether to write the original file. ⚠️ The original file still only goes through `saveDoc`, same path as `Ctrl+S`; the new independent draft timer writes a `draft` copy 1.5 seconds after typing stops, as a fallback for untitled documents and scenarios where auto-save is off. ⚠️ The activity signal is still provided by the `EditorPane` change callback |
| `ui/useClipboard.ts` | **The four clipboard items** (moved out of `App.tsx` on 2026-09-25, 164 lines): copy / cut / paste + **copy as Markdown**. ⚠️ The first three read the **selection**; the fourth takes the **entire source** (`getMarkdown()`)—it is not the same category as the other three; see the file header for details |
| `ui/useForceFocus.ts` | **Forced-focus wiring** (2026-09-26, 126 lines): subscribe to `nota:focus-state` + the four commands `get` / `start` / `stop` / `ack`; also export `说时长(毫秒)` (`mm:ss` / `h:mm:ss`, `Math.max(0, …)`). ⚠️ The state has **two kinds of empty**: `null` (not yet fetched) and `running: false` (fetched but not running)—the UI must not merge the two into one "not running" |
| `ui/useLiveSelection.ts` | **UI state of the live selection snapshot** (2026-11-01): stores the current editor's `SelectionSnapshot`, cleared when switching documents. The status bar uses it to show the selection word count; the backend mirror is still pushed separately with debounce by `useCursorSnapshot`. |
| `ui/FocusMeter.tsx` | **The balance cell in the status bar** (2026-09-26, 75 lines, **read-only**): rendered only when `state?.running` (if not running, **the whole cell is absent**, not showing a `0:00`); the three stages each have their own color and `title` description. ⚠️ It redraws every second, which is also the reason **the settings page must not display session state** (the same value shown in two places = two places redrawing every second) |
| `ui/FocusAlarmWindow.tsx` | **The alert window tree** (2026-09-26, 94 lines, root of `windows/focus-alarm.html`): full red screen + large white text + `I'm Back`. ⚠️ **It does not `close()` itself**—"this window waits for the host to close it"; closing is in `focus/alarm.rs::对账`; ⚠️ Esc and the button go through the same `ack`; ⚠️ once the button is pressed it locks to "Going back now…" (prevents double-clicks, and also prevents the illusion of "I pressed it but it didn't actually take effect") |
| `ui/useFocusAlarmSound.ts` | **Alert sound (main path)** (2026-09-26, 165 lines): Web Audio synthesis—square wave (richest harmonics, sounds "sharp") × alternating between 880 / 1245 Hz, one jump every 0.22 seconds, 11 jumps total ≈ 2.4 seconds; ⚠️ **not a single "beep"** but something that "won't stop"; volume capped at 0.28 (any louder clips on laptop built-in speakers, sounding broken rather than louder). ⚠️ WebKit's autoplay policy suppresses `AudioContext` without a user gesture, so at the moment focus starts, first `预热音频()`; if it still cannot play, fall back to the host. ⚠️ **Only mounted in the main window** (that emit goes to all windows; mounting it in the alert window too would play the same segment twice) |
| `ui/useFocusIntro.ts` | **First-time explanation** (2026-09-26, 111 lines): the criterion is `settings.focus.introduced` (**must be persisted**—if only in memory, it would block once on every restart, and users would quickly learn to dismiss it with eyes closed, which exactly cancels the meaning of this explanation). ⚠️ **Cancel = do not start**, not "close a prompt" (a feature that starts whether you click OK or Cancel is the same as not asking). ⚠️ The same text also has a `Note` at the end of `FocusPane.tsx`; **change one place, change both** |
| `ui/focus-summary.ts` | **Readings for one focus round and that card** (added 2026-09-27, 265 lines): `记一笔` / `抽稀` / `造总结` / `专注率` / `说时刻` / `文件时刻` / `横刻度` / `造分享卡`. ⚠️ **The host was not changed by a single line, and this is intentional**—the snapshot broadcast every second by the timer thread already contains the full accounting for this round (`elapsed_ms` / `focused_ms` / `away_total_ms` / `alarms` / `balance_ms`); the only thing truly missing is a curve. ⚠️ Three criteria: **after the sampling cap of 900 (= 15 minutes), double the interval and take the larger balance of adjacent points** (preserve peaks; the cost is that "deducted to the bottom" may be recorded as "not yet at the bottom", so the card also has **alert count** as a criterion) · **the focus rate denominator is "focus + away"** (the ledger does not move while alerts freeze it; counting it in would lower the focus rate because "the alert sounded", when the alert is precisely evidence that he **came back**) · **when the denominator is 0, return `null` rather than 0%** (draw a dash; drawing 0% is a lie). ⚠️ The time in the card's upper right goes through a single `t()` format string (`{0}年{1}月{2}日 {3}`), not `if` per language. ⚠️ `subtitle` is the literal `"Focus Session"` and **does not go through `t()`** (same as the writing statistics card). **34** test cases in `tests/focus-summary.test.ts` (running it requires `--alias:@=./src`) |
| `ui/useFocusTrace.ts` | **This round's trajectory + submit summary at the end** (added 2026-09-27): accumulate the per-second snapshot into a balance curve; when `running` drops from true to false, build `总结` and hand it to the upper layer. ⭐ **Why it must be accumulated on the frontend**: the host's `nota_focus_stop` clears the ledger to an empty snapshot (`focus::停下` → `快照::空()`), so "how this round actually went" can only be kept **before** the end. ⚠️ Three pitfalls are written in the file header: the curve is stored in `useRef` (`setState` every second runs for nothing, and `setState` entering the dependencies **turns into an infinite loop**—`记一笔` returns a new array for the same second) · the `在跑` ref is a patch for **the empty snapshot fired at mount** (otherwise it would be judged as "just ended" right on entry) · after `收起`, `结算` must be cleaned up. ⚠️ It **does not know about the card**, only hands over a `总结` |
| `ui/FocusSummaryDialog.tsx` | **The report after a round ends** (added 2026-09-27): five cells on the left (round duration / focus / away / alerts / focus ratio), share card preview on the right, three buttons at the bottom (save share image / copy share image / got it). ⚠️ **It is not of the `useDialogs` family**: those four boxes all "ask a question and wait for an answer" (`askXxx` returns a Promise), while this box **asks nothing**—it is a report you read and dismiss; forcing it into that Promise shape would require inventing a return value nobody reads. So it is held directly by `App.tsx` (the `结算` given by `useFocusTrace`), not going through `askXxx`. ⚠️ The shell borrows `.confirm-*`, but `role` is **`dialog` rather than `alertdialog`** (the latter is "interrupt you, must answer"; this one is a receipt after the user pressed "stop focus" themselves). ⚠️ **Only Esc is wired, not Enter**; ⚠️ **in `App.tsx` it must come before `useImmersive`** (`有浮层` must count into `专注总结`, otherwise pressing Esc while the box is open would also exit immersive mode) |
| `ui/ShareCard.tsx` | **The single implementation of the share image part**: `useShareCard` (preview, save, and clipboard share one render chain) + `ShareCardPreview` + `ShareCardBlock`. Starting 2026-10-31, the panel version adds avatar selection, author name, and an official website QR code toggle; the QR code module is loaded dynamically only when enabled. The result stays in place rather than a toast; clipboard capability is checked before use; light/dark or identity changes redraw the preview in real time |
| `styles/focus.css` | Forced-focus styles in **three blocks** (two blocks on 2026-09-26, third added 2026-09-27): **the status bar cell** (`.status-focus*`, borrowing the status bar set from `app.css`, so it must come after it) + **the entire alert window tree** (`.alarm-*`, drawn in another window where there is no main window shell and no one competing with it for priority) + **the summary box after the end** (`.focus-summary*`). ⚠️ Colors always go through the variables in `theme.css`, **with the sole exception of the alert window block** (the red screen means "something went wrong" and should not follow the theme). ⚠️ Distraction uses `--warn` (yellow) rather than `--danger` (red): yellow is "heading that way", red is "already went wrong"—with both stages the same color you cannot tell "I can still be saved" from "it has already sounded". ⚠️ **BUG-44**: `.alarm-card` originally wrote `max-width: 22ch`, while `ch` measures **the card's own** font size (inheriting 15px from `body`), but the title is `clamp(2.5rem, 9vw, 7rem)`—after also subtracting the card's own `padding: 0 5vw`, only a few dozen pixels are left for the text, so the title stacks one character per line vertically and the buttons are pushed out of the viewport; now it follows `--alarm-title-size` (`calc(… * 9)`), **width and title font size from the same source** |

`src-tauri/build.rs` has only `fn main() { tauri_build::build() }`; it is Tauri's standard build script
(generating the permission schemas such as `gen/schemas/*`), with no project-specific logic, so it is not listed separately below.

**Test status**

| Files with `#[cfg(test)]` | Test count |
|---|---|
| `upload/tests.rs` | 28 |
| `image/tests.rs` | 26 |
| `lua/api/ui/tests.rs` | 23 |
| **`settings/appearance.rs`** | 21 |
| **`cli.rs`** | 20 |
| `document/mod.rs` | 20 |
| **`mcp/mod.rs`** | 20 |
| `lua/api/git.rs` | 19 |
| `session.rs` | 19 |
| `pandoc.rs` | 18 |
| `lua/api/http/tests.rs` | 17 |
| `lua/api/diff.rs` | 16 |
| `diff.rs` | 15 |
| `plugin/package.rs` | 14 |
| `focus/mod.rs` | 13 |
| **`mcp/tools.rs`** | 13 |
| `file_move.rs` | 12 |
| `lua/api/unified_diff.rs` | 12 |
| **`lua/api/settings.rs`** | 11 |
| `devserver.rs` | 10 |
| `settings/focus.rs` | 10 |
| `table_width.rs` | 10 |
| **`commands/workspace.rs`** | 9 |
| **`plugin/settings_decl.rs`** | 9 |
| `proc.rs` | 9 |
| **`settings/mod.rs`** | 9 |
| `lang.rs` | 8 |
| `lua/api/devserver.rs` | 8 |
| `lua/require_tests.rs` | 8 |
| `plugin/installed.rs` | 8 |
| **`single_instance.rs`** | 8 |
| `commands/export.rs` | 7 |
| `lua/tests.rs` | 7 |
| `settings/editor.rs` | 7 |
| `lua/api/document.rs` | 6 |
| `lua/api/i18n.rs` | 6 |
| `native_menu.rs` | 6 |
| `plugin/manifest.rs` | 6 |
| `settings/document.rs` | 6 |
| `themes.rs` | 6 |
| `ui_styles.rs` | 6 |
| `url_scheme.rs` | 6 |
| `devserver/probe.rs` | 5 |
| `lua/api/data.rs` | 5 |
| `lua/api/fs.rs` | 5 |
| **`plugin/export.rs`** | 5 |
| **`settings/files.rs`** | 5 |
| `settings/keys.rs` | 5 |
| `settings/markdown.rs` | 5 |
| `commands/image.rs` | 5 |
| `commands/pandoc.rs` | 4 |
| `lua/api/json.rs` | 4 |
| `lua/api/mod.rs` | 4 |
| `lua/api/time.rs` | 4 |
| `plugin/install.rs` | 4 |
| `settings/image.rs` | 4 |
| `watch.rs` | 4 |
| `commands/path_kind.rs` | 3 |
| **`diagnostics.rs`** | 3 |
| `paths.rs` | 3 |
| `settings/general.rs` | 3 |
| `error.rs` | 2 |
| `focus/alarm.rs` | 2 |
| `settings/export.rs` | 2 |
| `pandoc_format.rs` | 1 |

Total **639 Rust unit tests / 71 files with test cases** (📌 **run live on 2026-10-17**: `cargo test --lib --locked` reports **639 passed / 0 failed**; the file count was counted live by `grep -rl '#\\[test\\]' src-tauri/src --include='*.rs' | wc -l`. The previous version's 598 from 2026-10-07 is out of date).

⚠️ **Previous version's original text (late-night snapshot of 2026-09-27, kept for comparison)**: total **505 Rust unit tests**, **59** files with test cases, `cargo test --lib` reported **505 passed; 0 failed** at the same moment. ⚠️ After that, every time `src-tauri/src` is touched, count live once—do not subtract from old numbers—**this table has no gate scanning it**.

📌 **Refreshed this version on 2026-10-07, three kinds of changes** (all accounting for the "table" itself, not newly written code): ① **Added 5 rows for files never registered before**—`mcp/mod.rs` (20) and `mcp/tools.rs` (13) **(the entire mcp block was missing)**, `plugin/settings_decl.rs` (9, the file itself is also new), `plugin/export.rs` (5), `diagnostics.rs` (3); ② **Removed one duplicate row**: `lua/mod.rs | 6`—those 6 had long since moved into `src/lua/tests.rs` (`mod.rs` now contains only the single declaration `#[cfg(test)] mod tests;`), the same kind of error as removing the `lua/api/ui.rs` row on 2026-10-04; **also removed** the second occurrence of `cli.rs | 12` in the table (the same file registered twice; the earlier occurrence was already 16). ③ **Changed numbers**: `appearance.rs` 12 → **21** · `cli.rs` 16 → **20** · `lua/api/settings.rs` 7 → **11** · `commands/workspace.rs` 4 → **9** · `single_instance.rs` 6 → **8** · `settings/files.rs` 4 → **5** · `settings/mod.rs` 10 → **9** (this one **went down**); also the `lua/api/http/tests.rs` 17 row was originally inserted in the wrong position (stuck in the 10 section), now placed in descending order. ⚠️ The lesson is the same as for the `settings` table: **"the file is in the directory" and "the file is in this table" are two different things**—adding 5 unregistered files in one go this time shows that the "append in batches" approach will eventually miss some; refreshing can only rely on people remembering to do it.
⚠️ **Changed again on 2026-10-04** (these rows are all from the item 58 batch): the test cases of `lua/api/http.rs` **moved into the new file `lua/api/http/tests.rs`** and grew to **17** (the extra ones are for the `stream` path: chunking does not split Chinese characters, the shape of the result table) · **new file `lua/api/json.rs` with 4** (`nota.json.decode`) · `lua/api/ui/tests.rs` 20 → **23** (the three tail-truncation cases of `nota.ui.stream`). ⚠️ In the same batch **the `| lua/api/ui.rs | 20 |` row was removed**—it was a duplicate: those 20 had moved into `ui/tests.rs` on 2026-09-29, and at the time a new row was added but the old row was not deleted.
⚠️ **This per-file table was fully regenerated from live counts late at night on 2026-09-27** (490 → 501), **the two halves are consistent this time**—the discrepancy left by the previous version ("table 490 / total 492, 2 extra unclaimed") **is now settled**: those 2 were raised by another session in the same period and were already included in the regeneration, **no need to track down which two files they were**.
⚠️ **Later in the same batch, 4 more were added** (501 → **505**, `cli.rs` 12 → **16**): the four test cases added to `cli.rs` by the "tab right-click → open in new window" chain—the new-window option is recognizable (position does not matter) / the program's own path does not count as an option (**argument zero does not count**) / a normal launch is not a new window (`--new-windowish` does not count; the **entire string** must be equal) / the new-window option does not prevent picking out the file to open. ⚠️ **The number of files with test cases did not change** (still 59; the additions were cases in existing files).
⚠️ **This batch (three startup tiers + shortcut key remapping + tab right-click) contributes 13 in total, all bolded in the table**: `settings/keys.rs` **new 5** · `cli.rs` 12 → **16** · `session.rs` 16 → **19** (the three for the workspace entry: remembered and readable back / old sidecar can read without it / empty workspace treated as absent) · `settings/files.rs` 3 → **4** (the old `folder` value can still be read as the third tier).
⚠️ **When adding rows, sort by count in descending order**; after inserting, re-check the position.
⚠️ This table **only counts `#[test]` in `#[cfg(test)]`**, so integration tests like `src-tauri/tests/` **are not counted** (this repo has none so far; see the end of this section).

⚠️ **This number rose three times in one day, and the three times were not all the same batch of work**: 397 → 411 (daytime 2026-09-27, the ECG share image batch) → 422 (**only 3 of which were added by the "paragraph first-line indent" batch**, `settings/editor.rs` 3 → 6) → **428** (**6 were added by the "count English by word" batch**, `lua/api/document.rs` 0 → 6). ⚠️ **In the 422 → 428 step, the 6 in `document.rs` were added by me, while "files with test cases" went from 49 to 51 → another change came from another session in the same period**—multiple sessions may be modifying the same directory in this repo, **this number must always follow the live repo count (`grep`/`cargo`)**; do not copy numbers from any document.

⚠️ **This table was supplemented again on 2026-09-27** (the **14** from 397 → 411, all from the ECG share image batch + the same batch's Ctrl+scroll): **two new files** `lua/api/time.rs` (4) and `lua/api/data.rs` (5), plus `settings/appearance.rs` 9 → **12** (the three tiers of what Ctrl+scroll changes), `commands/export.rs` 5 → **7** (the two base64 ones). ⚠️ When adding rows, **sorting is by count in descending order**; after inserting, re-check the position.

⚠️ **The per-file table above was already reordered once that day** (evening 2026-09-26): of the **80** from 317 → 397,
only **4** were from the "theme color" batch (`settings/appearance.rs` 5 → **9**),
the other 76 came from **other batches** the same day—five of which are **new files**:
`diff.rs`（15）、`focus/mod.rs`（13）、`settings/focus.rs`（10）、`table_width.rs`（8）、
`watch.rs` (4); additionally `lua/api/git.rs` 6 → **19**, `lua/api/ui.rs` 18 → **20**,
`lua/api/diff.rs` 13 → **16**, `lua/api/unified_diff.rs` 10 → **12**, etc.
⚠️ **The history of those batches lives in the records of their own batches; this section is only responsible for the "current values"**—so it no longer continues below
that `→` narrative chain: it would have to be rewritten every time a batch is added, and **what really rots is the per-file counts**, not the totals.
Before changing anything, count it fresh (`tools/doc-sync-check.sh` does not check this section; `docs/06` §6 has ready-made commands).

The remaining Rust files have no tests.

📌 **2026-10-17 frontend fresh run**: `npm test` → **64 files / 1574 cases / all exit=0**. The roster now automatically scans
`tests/*.test.ts`; the 56 files / 1398 cases and the hand-copied list in the old paragraph below are kept only as history.

📌 **2026-11-01 browser E2E**: `npm run test:e2e` loads the real
`createEditor()`, real CSS / NodeView and a Tauri IPC stub using the system Chrome, **10 scenarios** in total:
inline markup Left / Home, formula left/right boundaries, three inline-formula delimiters, trailing backslash spacing,
smart punctuation and horizontal rules, autocorrect and a single undo, Emoji completion, footnote insertion. It is not a Tauri/WebKitGTK window test;
platform-native dialogs, real input methods and OS-level shortcuts are still governed by the window-opening records in `docs/06`.

⚠️ **The frontend has another batch, which is not the same set as the number above** (this repo has no test framework; the way to run it is `esbuild` + `node`,
see `docs/06` §6.3): under `tests/` there are **fifty-six files, 1398 cases in total** (📌 **fresh count on 2026-10-07**: run file by file, 56 files **exit=0**, TOTAL **1398**; **this batch's ledger has only two entries**—① `math-view` 51 → **31**, with a separate `math-wiring` of **20 cases** (item 89 split `tests/math-view.test.ts`: that was a **1024-line** test, split in two by **responsibility**—this file covers the five groups of "the formula node itself" (real plugin spec / get source and write back / the `$$␣` string reported by the user / the two lines of the real plugin / NodeView logic), and `math-wiring` covers the three groups of "the surroundings of the formula" (the command that inserts a formula block / serialization not adding a backslash to a leading hash / the wiring of the command-completion popup); the shared foundation of the two files is extracted into `math-fixture.ts`. ⚠️ The **trigger for the split was line count**, not speed: both paths take around 0.1 seconds); ② `find` 42 → **48** (the 6 cases added in the same batch for the new exit of `正则写坏了`). ⚠️ The fresh count also caught a **wrong old number**: the table in `math-delim` says **51**, but the fresh count is **47** (not changed by this batch; it was never updated after some earlier batch), and this version reorders everything by the fresh count. ⚠️ The previous version was fifty-five files, 1392 cases (📌 **fresh count late at night on 2026-10-06**: run file by file, 55 files 0 failures—the **fifty-one files 1238 cases** in `for` + four files with switches **154 cases**; this batch newly added `find` **42 cases** (find and replace: the three switches and zero-width of `在文本里找匹配` / **the document offset of `算匹配`**—the BUG-67 criterion is written as `doc.textBetween(命中.start, 命中.end)` must be exactly the query string, ⚠️ the control group changed `pos + m.start` back to `pos + 1 + m.start` and reran, **16 of the 42 cases went red**); ⚠️ **only during the fresh count was it discovered that this section's table was five batches behind**: `panel-cards` 37 / `context-menu` 30 / `code-block-editing` 21 / `caret-snapshot` 10 / `hints` 10 **were all created but never entered this table** (the roster in `docs/06` §6.3 and `for` always had them), and they have been added together with `find`—⚠️ this is exactly the old problem described below, "adding one file requires changing four places, and no gate scans any of them"; ⚠️ the previous version was fifty files, 1252 cases (📌 **fresh count on 2026-10-04**: run file by file, 50 files 0 failures—the **forty-six files 1098 cases** in `for` + four files with switches **154 cases**; this batch newly added `front-matter` **32 cases** (`docs/07` item 64, ⭐ it immediately caught an old off-by-one), `focus-dim` **15 cases** (reconciliation of the five names on the axis of item 45) and `window-title` **8 cases** (the pure function of `窗口标题` + `title` of `应用名` and `tauri.conf.json` are verbatim identical); ⚠️ the previous version was forty-seven files, 1197 cases (📌 **fresh count late at night on 2026-10-04**: run file by file, 47 files 0 failures—the **forty-three files 1043 cases** in `for` + four files with switches **154 cases**; this batch newly added `caret-snapshot` **10 cases** (`docs/07` item 14); ⚠️ the previous version was forty-six files, 1187 cases, and the one before that was forty-five files, 1174 cases—the **forty-two files 1033 cases** in `for` + four files with switches **154 cases**; this batch newly added `math-currency` **23 cases** (`docs/07` item 54), `list-indent` **16 cases** (item 47) and `syntax-escape` **13 cases** (the wrap-up of the family in item 56); ⚠️ the previous version was forty-three files, 1135 cases, and the one before that was forty-two files, 1122 cases):
`table-tab.test.ts` **67** · `keymap.test.ts` **54**
`slash.test.ts` **49** · `find.test.ts` **48** · `math-delim.test.ts` **47**
`share-card.test.ts` **46** · `table-input.test.ts` **39** · `table-pipe.test.ts` **39**
`inline-marks.test.ts` **37** · `panel-cards.test.ts` **37**
`smart-punctuation.test.ts` **43** · `math-commands.test.ts` **35**
`focus-summary.test.ts` **34** · `emoji.test.ts` **32** · `front-matter.test.ts` **32**
`lang-guess.test.ts` **31** · `math-view.test.ts` **48** · `math-inline-measure.test.ts` **4** · `context-menu.test.ts` **30**
`footnote.test.ts` **30** · `url-link.test.ts` **42** · `math-input.test.ts` **28**
`source-mark.test.ts` **28** · `math-suggest.test.ts` **27** · `toc.test.ts` **27**
`paste-clean.test.ts` **25** · `math-currency.test.ts` **23**
`code-block-editing.test.ts` **44** · `key-conflicts.test.ts` **21**
`auto-correct.test.ts` **21** · `heatmap.test.ts` **20** · `math-wiring.test.ts` **20** · `woff2-fonts.test.ts` **3**
`atom-space.test.ts` **19** · `heading-on-enter.test.ts` **20** · `heading-toggle.test.ts` **5** · `font-bundle.test.ts` **7** · `cde-menu-fidelity.test.ts` **11** · `settings-export.test.ts` **5** · `accent.test.ts` **18**
`mark-hint.test.ts` **17** · `mark-hint-syntax.test.ts` **20** · `instant-render.test.ts` **3** · `list-indent.test.ts` **16**
`focus-dim.test.ts` **15** · `file-kind.test.ts` **14** · `html-block.test.ts` **21**
`html-block-view.test.ts` **14** · `table-align.test.ts` **3**
`lang-icons.test.ts` **14** · `bar-close.test.ts` **13** · `syntax-escape.test.ts` **13**
`chart-ticks.test.ts` **12** · `sidebar-resize.test.ts` **12** · `video-view.test.ts` **12** · `image-source.test.ts` **6**
`doc-typography.test.ts` **11** · `caret-snapshot.test.ts` **10** · `hints.test.ts` **10**
`status-metric.test.ts` **10** · `modal-trap.test.ts` **9** · `tree-options.test.ts` **9**
`empty-doc-save.test.ts` **8** · `window-title.test.ts` **8** · `tablist-keys.test.ts` **6**。
⚠️ There are two tiers for running: `share-card.test.ts` requires `--loader:.svg=text` (it imports `.svg`),
`share-card.test.ts` / `heatmap.test.ts` / `focus-summary.test.ts` / `keymap.test.ts`
and requires `--alias:@=./src` (both go through the `@/…` path); the other **fifty-two files** need neither—**do not use one file's command to run another file**.
📌 **During the fresh count on 2026-09-27, this cell in this section was found to be two batches behind**: it originally said "eighteen files, 418 cases in total",
but at that time `slash.test.ts` (49 cases) already existed and had simply never entered this list (418 + 49 = 467,
which was exactly the number in `docs/06` §6.3 at the time). **The same number differed by 49 between two documents**—that batch was filled in together and changed to
**twenty files 501 cases** (+ `focus-summary.test.ts` 34). ⚠️ This is why the rule "adding one file requires changing four places"
leaks: **`docs/02` is a place outside the fifth, and none of the three gates scans it**.
📌 **Late at night on the same day, another fresh count found two more files missing** (501 → 566, +65 in total):
`keymap.test.ts` (**54 cases**, key parsing/conflicts/serialization for the "shortcuts" page) and
`doc-typography.test.ts` (**11 cases**, paragraph layout criteria). ⚠️ Of these +65,
**only 54 cases were newly written in this batch** (`keymap`); the 11 cases in `doc-typography` are **old debt**—
like `chart-ticks.test.ts` and `instant-render.test.ts`, it belongs to
the third instance of **"written but never entered any roster"**, and **at the time it did not even enter the `for`
loop of `docs/06` §6.3**, so "run once every day" never reached it.
📌 **One more file added late on 2026-09-27** (566 → 574): `empty-doc-save.test.ts` (**8 cases**, saving an empty document must be 0 bytes, see `docs/06` §5.31 ④). ⚠️ This file is **a test paired with an existing criterion**, not a new feature—the path it blocks (the value of the "bodyguard" placeholder leaking into the file) had previously always been 7 bytes, and was **spotted from the character count in the status bar when the window was opened**.
📌 **Night of 2026-09-27 (the BUG-48 entry, `inline-marks` 21 → 37, 574 → 590, **file count unchanged**)**: the 16 new cases are all in the single file `tests/inline-marks.test.ts`, **with no new file**, so the `for` loop and the file count in this document do not need to change—this also shows that in the rule "adding tests requires changing four places", **"which four places" depends on whether there is a new file**: when only adding cases to an existing file, what must be changed is the case count (the table in `docs/06` §6.3, the table in this section, the line in `AGENTS.md`, the line in `docs/09` §2). ⚠️ The same batch fixed a **false green**: the `unified()` chain in that test never had `.use(remarkGfm)`, while the product chain does, so the three assertions "`~下~` must not be rewritten as `~~下~~`" were not testing the product path (see the last 📌 in `docs/06` §6.3 for details).
📌 **One more file added late at night on 2026-09-27** (590 → 633, **file count 23 → 24**): `table-input.test.ts` (**39 cases**, BUG-51)—whether a hand-typed table row counts as a table row under the criteria here (split cells / determine separator row / determine two rows) + **NBSP regression** (WebKit stores spaces at **end of line** as U+00A0, and both the criteria and the input rules must treat it as whitespace) + the gate "the match covers the whole paragraph" (`prosemirror-inputrules` builds the match string from "document text + the character just typed", and a verbatim comparison would fail on NBSP↔pipe) + the regex of the input rule. ⚠️ The same batch raised `smart-punctuation` from **32** to **36** (the 4 cases of the horizontal-rule skeleton guard). ⚠️ This file is **a new file**, so the four rosters + the `for` loop all need to change (the last 📌 in `docs/06` §6.3 records those "five places").
📌 **2026-09-29 (the BUG-53 + BUG-54 batch, `auto-pair` 43 → 50, **file count unchanged**)**: the 7 new cases are all in the single file `tests/auto-pair.test.ts` (group 11 "closing marker placement"), **with no new file**, so the `for` loop and the file count in this document do not need to change. ⚠️ **The absolute total in this section (657) is already stale**—it has grown several more rounds since 2026-09-27 (MCP, the two table places, etc.), so **the repository is authoritative** at the next fresh count. ⚠️ In the same batch, the frontend run **inside the container** (Node v22.23.1) had 1 failure each in two files (`heatmap` 20 had 1 failure, `share-card` 46 had 1 failure), both on **month labels** (expected `8月` but got `Aug`)—the root cause is that the small-icu of that Node has no Chinese month names. ⚠️ **On the host (Node v24.18.0) the same run passed completely**, and `icu_small` is `true` on both sides, so this entry must be read together with the Node version (the table of both actual measurements is in `docs/06` §5.37). Unrelated to this batch.
⚠️ The lesson is still the same: **adding one test file requires changing four places** (the roster in `docs/06` §6.3 and the `for` loop,
`AGENTS.md`, `docs/09`, this section), **and no gate scans any of them**; it relies entirely on people remembering.
⚠️ **There is one more place of the same "unscanned" kind** (noted during the fresh count on 2026-10-06): `tests/` **is not in the `include`
of `tsconfig.json`** (there is only `["src", "vite.config.ts"]` there), and `esbuild` only strips types and does no checking—
so **type errors in test files have neither a gate nor any effect on running** (two were caught on the spot when `find.test.ts` was newly written:
`props.decorations`'s `this: Plugin`, whose return type is the base class `DecorationSource` rather than `.find()`).
The single-copy command and three cautions are written in `docs/06` §6.3; ⚠️ it is **not a gate** (several existing copies already carry type errors),
run it only when "writing a new copy".
📌 **2026-09-30 (`heading-on-enter.test.ts` 16 items, **new file**, copies 32 → 33, total 820 → 836)**:
The batch for item 90 "don't enlarge on input first"—testing `editor/heading-on-enter.ts`'s `算装饰条目()`
(full-document scan: each line's `段起`/`起`/`止`, whether pending-block or loose, level count) and `建装饰集()`
(the paragraph being written holds back the loose one and applies the strict one as before). ⚠️ **This cell in this section fell behind by two batches before being noticed**—
the "657 / twenty-five copies" above is the 2026-09-27 figure; since then MCP, the two table spots, and the `auto-pair` batch have all grown,
**to really count, run the `for` from `docs/06` §6.3** (the result of running it on the spot this round is 33 copies, 836 items).
⚠️ This batch **again verified that rule's leak**: the absolute total in this section is something **outside the fifth spot**,
and none of the three gates scans it.
📌 **2026-09-30, second batch the same day (`heading-on-enter.test.ts` 16 → 19 items, **copies unchanged**, total 836 → 839)**:
The user's sentence "**similar to `# 你好`. It just doesn't press Enter, only shows bold; pressing Enter turns it into a heading.**" **merged the loose one into
the same path**—`待装饰` slimmed down to `{起, 止}`, `建装饰集(doc, 条目)` dropped the "paragraph being written" parameter
(`docs/05` §4.9c). This test was rewritten accordingly into three groups: **which ranges to scan** (including `#   标题` with extra spaces,
and "heading blocks already are not decorated again") / **the strict tier must not recognize `#你好`** / **all entries treated alike**.
⚠️ The previous version's three criteria testing "the paragraph being written is not enlarged first" **are entirely gone**; don't copy from the old draft.
📌 **2026-09-30, later the same day (`sidebar-resize.test.ts` 12 items, **new file**, copies 33 → 34, total 836 → 855)**:
The batch redoing the lower pane after Typora—testing `ui/SidebarResizer.tsx`'s `夹侧栏宽()`
(the seven clamping-width items: as-is within range / both boundaries count as valid / too narrow / too wide / rounding / `NaN` falls back to default / clamping twice is idempotent),
plus **the first group's four items reconcile against the source code**: `theme/base.css`'s `--sidebar-width`,
TS's `侧栏宽默认`, `appearance.rs`'s `Default` **the three must have the same value** (living in three files and three languages,
so if anyone changes one, the other two won't make a sound). ⚠️ The same live count also **settled an old debt**: `auto-pair` **43 → 50**
(the 7 items added by the 2026-09-29 BUG-54 batch; that batch touched only that one file and **did not rerun the roster**).
⚠️ **Dragging itself is not verified by a single item in this copy** (it needs real React + real pointer events; this repo has no jsdom),
the run method and visual-inspection checklist are in `docs/06` §5.40.
📌 **2026-09-30 late night (BUG-57, `source-mark.test.ts` 28 items, **new file**, copies 35 → 36, total 875 → 903)**:
The batch "inline markers are toggles, not just wrappers" (see the two rows for `editor/source-mark.ts` in this table)—
testing `试摘定界符()`: toggle each of the eight families once (**the criterion is "what the text looks like after toggling"**, applying the change back to the original and comparing),
nesting/ambiguity always "do nothing" (`***甲***`, subscript nested in `~~甲~~`, `*粗体*` selected in `**粗体**`),
boundaries (empty selection / only one side / across lines / **toggling twice returns to the original**), plus a group **reading `src/editor/source.ts`
's source text for reconciliation** (counting `切换行内标记(view,` appearing 8 times, the link line still on `wrapSelection`).
⚠️ Because that last group reads files, this copy **must be run from the repository root** (if `cwd` changes, it goes red, and that is not a false alarm).
⚠️ **It cannot prove** "pressing `Ctrl+B` really reaches `切换行内标记`" (no jsdom, no real key chain)—
that half is **measured by opening a window**; the ten items are in `docs/06` §5.43.
⚠️ In the same batch `src/editor/source.ts` **935 → 976 lines** (only 24 left to the hard line of 1000),
before adding anything to it, **first see the split seam in `docs/09` §4**.
⚠️ **2026-10-04 it went 976 → 938 lines**: that split was exactly the seam above—the large section of `撞车键位`
(including the half-page "why" in the file header) moved to `editor/key-conflicts.ts` (101 lines).

📌 **2026-10-04 (BUG-52 criteria rewritten + new BUG-59; `table-pipe.test.ts` 24 → 39, `math-delim.test.ts` 23 → 43, copies unchanged)**:
The user reported "it still auto-inserts a backslash" a second time the same day, catching **two** unrelated backslashes: ① the criterion for the one at the start-of-line pipe
originally asked "will this paragraph span lines", but his two lines (`| 1 | 2 | 3 |` + hard line break + `$ 你好 $`) **are in the same paragraph**,
so it always answered no—changed to ask "**what does the next line look like**" (three tiers: looks like / definitely not / can't tell); ② upstream
`mdast-util-math` added a backslash to **every `$` in the body text** (`价格 100$ 起` ⇒ `价格 100\$ 起`),
and the new `不转义美元` hangs on the second layer of the `text-handlers.ts` chain. ⚠️ Neither spot **has a new file**,
so copies are unchanged; ⚠️ the same batch **overturned one of its own assumptions** ("a GFM table must start from the paragraph's first line"—actual test
`甲` + header row + delimiter row ⇒ paragraph + table, pinned by the test's fourth group), so the new criteria have no "position" item.
📌 **2026-09-30 late night (BUG-54 second settlement, `auto-pair` 50 → 57, copies unchanged)**: the 7 newly added items
(the twelfth group "the three trigger timings for finishing") are likewise all in the single `tests/auto-pair.test.ts` copy, **with no new file**.
⚠️ This batch's lesson is worth recording in this section: **the fix was written, the coverage was not**—the first fix (09-29) changed only the "skip" branch,
and that branch **requires a real keypress landing on the closing asterisk**; `*` is self-pairing, the closing asterisk is a character we insert, and there is never a keypress
reaching there, so the most common path "type body text directly after completion" **was not covered at all**, while all three documents read as if "it's already fixed".
⚠️ The same batch also caught **a bug in the test harness itself**: in `造视图` that offset was originally written as `Math.max(1, …)`; an empty paragraph
has only one position, and forcing it up to 2 runs outside the paragraph—**no test case had ever used an empty paragraph, so it lay dormant all along**.
📌 **2026-09-27 (`table-pipe.test.ts` 24 items, 633 → 657, copies 24 → 25)**: the extra `\|` at the start of the line (the user reported "switching to WYSIWYG mode and back automatically adds '\', and the table won't come out")—the criterion is `段落会跨行` (can this paragraph occupy two or more lines) + `tableCell` passes it directly; ⚠️ one **control** case in this copy is load-bearing: **without this layer the disease reproduces** (otherwise "fixed" is just "the test didn't reach it"). ⚠️ In the same batch Rust **505 → 547** (of which `mcp/mod.rs` 18 + `mcp/tools.rs` 13 + `plugin/export.rs` 5), and **none of the four gates runs `cargo test`**—this batch happened to step on `lang.rs` (changing the UI word "拓展" together with the **identifier**, so `cargo test --lib` wouldn't compile while all four gates were green); see the last item 📌 ④ of `docs/06` §6.3 for details.
⚠️ `accent.test.ts` has a **practice found nowhere else**:
it uses `readFileSync` to read `src/styles/theme/color.css`, **asserting the foreground colors** of the 15 factory accent-color pairs to be
the one computed by `accentFg()`—so it rings on the spot when switching style batches (on 2026-09-26 it was exactly what caught the first version of the rule's
7 nonconformities). ⚠️ They **don't create an Editor, don't open a window, don't touch the real DOM**; what they cover is pure logic only:
not a single React component, editor lifecycle, or CSS item. **Adding one copy requires changing four places** (listed in the paragraph of `docs/06` §6.3),
⚠️ and there is **a fifth place the gates can't reach**: the names in the `for` loop that runs tests in `docs/06` §6.3 are enumerated.
⚠️ `tests/fixtures/` is still empty; there is **not a single** Rust integration test.

✅ **The rule "grep count = cargo count" has held again since 2026-09-25**:
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` ＝ **505**，
`cargo test --lib` also reports **505 passed; 0 failed** (live count late night 2026-09-27; both halves were run on the spot in this batch—
`grep` on the host, `cargo` in the `tauri-dev` container; ⚠️ this sentence previously had 09-26's 397 and 09-27's 428 hand-copied,
and every time "two numbers confront each other in the same subsection" it was because test cases were added but this spot was forgotten—**the two halves of this section must be changed together or neither written**).
It **was once false** during the day of 2026-09-25—at that time
`plugin/package.rs` (11 items) and `plugin/installed.rs` (8 items) were written but **`mod` was not declared in `plugin/mod.rs`**,
so grep counted them but cargo couldn't run them, and the two numbers differed by 18. That batch "plugin load/unload/signature"
filled in `mod package; mod installed; mod install;`, and `install.rs` was also split out of `mod.rs`,
and the difference went to zero. **If a difference appears again, first check whether the `mod` declarations in `plugin/mod.rs` are complete**—
that was exactly the original lesion, and it may also be the next one.
⚠️ **Both numbers must be counted live** (`grep … | wc -l` / `cargo test --lib`); don't subtract from the totals in the table above—
both sides changed during this day, and a number inferred from the difference would stack errors from two sources.
⚠️ **The easiest thing to miss when deleting files is this table**: when `slidev.rs` / `slidev_probe.rs` were deleted this round,
Those two lines sat up there for ages—**whoever deletes the source file won't automatically remember that the docs still contain a table counting by file**.

⚠️ **The total is only counted in `docs/06`** (which contains a note on "what exactly these N entries pin down").
This table lists **per-file** details, to answer "which entries will go red when I change this file".
⚠️ **This table has fallen behind the true value five times** (the two most recent: on 2026-09-25, after one `settings.rs` line was split into eight `settings/` lines, it didn't keep up,
and on the evening of 2026-09-24, after `lua/api/diff.rs` was added, it also didn't keep up—both have since been fixed):
once it missed two files and the total stalled at 32 (missing `lua/api/mod.rs`
and `lua/mod.rs`, while `docs/06` had already reached 40); on 2026-09-23 it stalled at 45 again;
**on 2026-09-24, when recounting, three more problems were found**—the 6 entries of `native_menu.rs` were **entirely missing** (the previous batch said "all filled in",
but only `docs/06`'s side was filled in), `settings.rs` said 3 but actually had 4, `themes.rs` said 7 but actually had 6
(the missing one was deleted along with "stop scanning the external editor theme directory", and the table wasn't updated accordingly).
**Both tables are hand-copied, which is why they diverge.** Every time, they were re-sorted according to the
total reported by `cargo test --lib`—**after the test count changes, both this table and `docs/06` must be recounted.**

⚠️ **The "N lines" in each subsection heading below is likewise hand-copied**; a check on 2026-09-23 found 13 places with stale numbers
(the largest, `lua/mod.rs`, was off by 209 lines—it was 255 lines back then, now 464). These numbers are unreliable;
for the true value, just run this one (it only prints the mismatches):

📌 **When wrapping up the batch uploaded on 2026-09-26, it was run once more, and all 16 places mismatched at once** (the largest being
`bridge/ipc.ts`: it said 968, actual 432—it was **split into two** that day (`ipc.ts` + `bridge/types.ts`),
and after splitting, only the body was changed, without coming back to update this heading). At the time it said "**these 16 places have been aligned in one pass**, so this batch is now accurate"—⚠️⚠️ **that sentence was disproven again on the very day of 2026-09-26**: running the above command again as-is popped up **55 places** (54 after aligning 3 of the 5385-series in this section's heading). It's the same disease as BUG-41: **recording "intended to verify" as "verified"** (see the line in `docs/07` §4). So the only rule here is: **this number must be actually run every time; don't trust the previous conclusion.**
⚠️ But on that day, `src/editor/create.ts` (also among those 16 places this time, 702 → 785) and
`src/editor/math-view.ts` (**it has no subsection heading, so this command can't find it**) **were both still being written by another batch**;
check the mtime of these two files before the next verification.

📌 **Verified after wrapping up the LaTeX batch on 2026-09-26**: `create.ts`, because it took in two wiring points (`.use(mathView)`
and that import), ended at **794** lines, and the heading has been updated; `math-view.ts` ended at **770** lines (the same day's window-opening review added 23 more lines to it: the rendering-area `mousedown` and the comment explaining it, see `docs/07` §2 BUG-37), and it **still
has no heading**—so the above command **can't find it**; for its count, use `wc -l`. ⚠️ Also, **the registration lines in AGENTS.md
§2 and `docs/09` §2 have now been added** (previously it was only mentioned in the explanatory table in §5.1, and ⑤ uses
substring matching, so the very act of "writing down the warning" made the warning disappear—that boundary is recorded in `docs/09` §5.1).

```sh
node -e 'const fs=require("fs");const t=fs.readFileSync("docs/02-modules.md","utf8");for(const m of t.matchAll(/^## `([^`]+)`（(\d+) 行）/gm)){const n=fs.readFileSync(m[1],"utf8").split("\n").length-1;if(+m[2]!==n)console.log(m[1],m[2],"->",n)}'
```

It has nothing to do with structure; it just gives a sense of scale for "how big this file is"—**precisely because it's irrelevant, it's the easiest thing to rot here**.

---

# Backend

## `src-tauri/src/main.rs` (12 lines)

Executable entry point. **Deliberately does nothing**, only hands control to `nota_lib::run()`—the standard Tauri 2 shape.
All logic lives in lib, so that in the future, when adding a second binary (e.g., a command-line converter like `nota --convert`),
you can just `use nota_lib` without moving code around.

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    nota_lib::run()
}
```

The `cfg_attr` line is there to avoid popping up an extra console window in Windows release builds.

No public functions, no tests.

---

## `src-tauri/src/lib.rs` (359 lines)

Builds the Tauri app, starts it in order, registers all commands, hooks window events. The module header puts **why the startup order is this order**
at the very top (`docs/01-architecture.md` expands on it).

### Module declarations

```rust
pub mod cli;            pub mod pandoc;
pub mod commands;       pub mod pandoc_format;
pub mod devserver;      pub mod paths;
pub mod document;       pub mod pdf_print;
pub mod error;          pub mod plugin;
pub mod lang;           pub mod proc;
pub mod log;            pub mod settings;
pub mod lua;            pub mod state;
pub mod native_menu;    pub mod themes;
```

**18 `pub mod`** (arranged above in two columns alphabetically; `lib.rs:18-35` is the original order).
⚠️ In this round on 2026-09-25, **minus two plus two**: the two declarations `slidev` / `slidev_probe` were removed
(`devserver` is their successor), and `devserver` / `lang` were added.

### `pub fn run()`

No parameters, no return (`-> ()`). Inside, `tauri::Builder::default()` is assembled in a chain:

1. `tauri_plugin_fs::init()`, `tauri_plugin_opener::init()`; file selection is done by the in-app picker, `ui/file-picker.ts` and `commands/file_picker.rs`, without loading the GTK native dialog plugin
2. `.setup(|app| { … })`：
- `Settings::load()` → on failure, `日志!("[nota] 读设置失败，本次用默认值：{e}")` +
`Settings::default()`, and stuff the **flattened into one line** sentence into `AppState::settings_problem`
(why flatten: `toml`'s error is six lines with ASCII arrows; putting it as-is into the banner would look like "the UI is broken").
⚠️ **`日志!` is not that banner**: the banner is for users, `日志!` (`log.rs`, off by default) is
for developers; don't let the two channels substitute for each other
- Create three `Arc<Mutex<_>>`: `documents` / `settings_arc` / `workspace`
- **Compute the UI language** (added 2026-09-25, `lib.rs:140-152`): hand that cell in settings
(possibly `auto`) together with the system language to `lang::有效语言()`, obtaining `应用语言`.
⚠️ **Computed once, never changes afterward**—the plugin picks its text table based on it at load time; changing it at runtime
would produce an intermediate state like "shell in Chinese, plugin in English"
   - `let resource_dir = app.path().resource_dir().ok();`
- Create `base: HostContext`, where `plugin_id: String::new()` is a **placeholder**,
and in `discover()` each plugin replaces it with its own id (`HostContext { plugin_id, ..base.clone() }`);
`应用语言` is also stuffed in here
- `let plugins = PluginHost::discover(resource_dir, &base);` then
`日志!("[nota] 载入 {} 个插件", plugins.count());` (⚠️ off by default, only appears with `NOTA_DEBUG=1`)
   - `app.manage(AppState { documents, settings, workspace, plugins: Mutex::new(plugins),
settings_problem: startup problems, app_lang: app language })`
(⚠️ the latter two fields were added on 2026-09-25; `app_lang` is **the same value** as computed above)
- Also manages two states **not belonging to `AppState`**: `devserver::DevServerState` and
`plugin::ReviewState`. ⚠️ Neither is on that lock order; the reason is in `docs/01` §② step ⑤
   - `Ok(())`
3. `.invoke_handler(tauri::generate_handler![ …77 项… ])`, the first 75 items are the commands in `commands::*`
   （document 14 / workspace 4 / settings 6 / theme 3 / plugin 13 / menu 1 /
   export 4 / pandoc 2 / image 1 / image_upload 3 / focus 6 / table_width 3 /
watch 1 / diff 1 / ui_style 3 / session 6 / path_kind 1 / webview 2 / window 1), and the last two items are `nota_frontend_ready` and `nota_startup_file` in this file.
⚠️ **Recounted for the tenth time on the evening of 2026-09-27** (**counted on the spot by running the recipe**, not by adding two to the previous version):
77 = 75 + 2. Compared with 65 from the ninth recount, of the extra 12 entries **only 2 are from this batch**
(`nota_doc_rename` / `nota_doc_move`), and the other **10 were landed by other sessions in between**
(session 6 / path_kind 1 / webview 2 / window 1)—the recount incidentally counted them in,
don't read it as "done incidentally along with the rename".
⚠️ **This count has been wrong eight times** (the third, fourth, and fifth times were all "group headings" not keeping up;
the seventh time was **subtracting an entire group**—the eight `nota_slidev_*` entries were deleted along with the file;
**the eighth time on 2026-09-27 was the sneakiest**: it wasn't missing one entry, it was **five whole groups (focus 6 / table_width 3 /
diff 1 / watch 1 / ui_style 3) that had never entered `docs/01`'s grouping table**,
so the "total" and the "grouping table" were each correct, but together off by 16), for the counting method see
`docs/01-architecture.md` "Channel A". ⚠️ The group subtotals above are **hand-copied**;
before adding, recount according to the recipe printed in that section
4. `.on_menu_event(|app, event| …)` (**added 2026-09-23**): send `event.id().0`
back to the frontend via `emit("nota:native-menu", …)`. ⚠️ Here **no command is executed**—
writing "which id does what" again in Rust would create a second source of truth, and most commands
have to be executed by the frontend anyway (changing React state, touching the editor); there's simply no entry point here
5. `.on_window_event(|window, event| …)`: on `WindowEvent::Destroyed`, **dispatch by `window.label()`**
(dispatch was only needed when the preview window was added on 2026-09-23; before that it was "any window destroyed unloads all plugins"):
   - `"main"` → `window.try_state::<AppState>()` → `state.plugins.lock()` → `host.unload_all()`。
give plugins one `on_unload` so they have a chance to persist their own state;
- `"slidev"` → **deliberately does nothing** (changed 2026-09-25). ⚠️ This used to be
`slidev::stop()` + `emit("nota:slidev-stopped")`; after the preview moved into the plugin panel,
**the standalone window was also deleted** (after the same day, 2026-09-25).
⚠️ **The wildcard branch `_ => {}` can't be reached even once today** (only `main` remains as a window in the whole repo),
**but the whole `match` cannot be simplified away**: the `"main"` arm is the **only**
place for "unload plugins on window close"; **without dispatching on label, "closing something else = all plugins gone"** (actually hit on 2026-09-23).
The branch stays, just empty.
6. `.build(...)` + `.run(|app, event| …)`: on `RunEvent::Exit`
`DevServerState::stop_all()` (added 2026-09-25). ⚠️ **This is a fallback**—normally cleanup goes through the plugin's
own `stop`, but when the user closes the app directly with the preview open, those child processes started by `Command` **are not
within Tauri's management scope and will keep running on their own**. ⚠️ Only recognize `Exit` (the cleanup phase, which is guaranteed to run),
**not `ExitRequested`**—the latter can be cancelled by a "save or not" dialog.

For failure behavior item by item, see the "what happens if each step fails" table in `docs/01-architecture.md`. The key point is:
**only step 6 kills the process outright**; every other step is "log it and continue".

⚠️ In step 2, `AppState` is a **hand-written literal** (the `state.rs` struct **has no constructor**; on 2026-09-24 the uncalled `AppState::new` was deleted—see the `state.rs` section).
⚠️ On the same line, the `DocumentStore::new(settings.strict_markdown)` **parameter must not be omitted**: the tab title is computed by the document repo itself.

### `#[tauri::command] fn nota_frontend_ready(app: tauri::AppHandle) -> Result<(), String>`

```rust
#[tauri::command]
fn nota_frontend_ready(app: tauri::AppHandle) -> Result<(), String> {
    let _ = app;
    Ok(())
}
```

⚠️ **Intentional no-op**—it **always returns `Ok(())` and does nothing**. Its current purpose has narrowed to
**"the WebView can receive events from this moment on"**: events pushed early in startup are inevitably lost; if in the future we want to add
"buffer them first, then resend after this shot", that would go here.
⚠️ **Don't treat it as a hook for "replaying plugin UI registration" again**—that design **is wrong, not unfinished**
(BUG-13): panels/menus have switched to registry **pull**, the race doesn't exist, so replay isn't needed.
For the full reasoning, see the same-named section in `docs/01-architecture.md` and item 16 in `docs/07` (**deprecated**).

Note it's a **private** function (no `pub`); only `generate_handler!` can see it—
no need to call it from other modules.

### `#[tauri::command] fn nota_startup_file() -> Result<Option<String>, NotaError>`

```rust
#[tauri::command]
fn nota_startup_file() -> Result<Option<String>, error::NotaError> {
    let path = match cli::首个要打开的文件(std::env::args_os()) {
        Some(p) => p,
        None => return Ok(None),
    };
    Ok(Some(crate::paths::path_to_string(&path)?))
}
```

Added 2026-09-25. **The host only picks out the parameter and relays it to the frontend; it doesn't open it itself** (`docs/01` has that
column explanation)—the path for opening a document exists only once in the frontend (`App.tsx::openPath`, including "can't read it,
pop a banner"), and writing another copy in the host would be a second source of truth; moreover, errors in `setup`
**have no way out**: they can only go to the terminal, and a user who double-clicks a file sees not a single word of feedback.

⚠️ **Changed again on the very day of 2026-09-25**: when the filename is not valid UTF-8, **return `Err`,
no longer silently giving `None`**. That branch used to just log a line to stderr and not open—on the UI
"double-clicked and nothing happened", and that line later fell under the debug gate, amounting to complete silence. **Nor can a
lossy string be passed back**: that would assemble a different path, then pop "path does not exist" (while the file is clearly there).
So report the error truthfully (`NotaError::NonUtf8Path`), and let the frontend pop a banner;
⚠️ That frontend shot **carries its own `catch`** (the `App.tsx` startup section), because it's in `Promise.all`;
a file that can't be opened shouldn't take down settings / theme / document list along with it.

⚠️ **It doesn't read `AppState`** (so there's no `state: State<…>` parameter): the argument list doesn't change over the process's
entire lifetime; just read `std::env::args_os()` at the call site, no need to store a copy in `setup`
.

### Tests

None (the rule for picking the parameter is in `cli.rs`, which has 16 cases).

---

## `src-tauri/src/cli.rs` (471 lines)

⚠️ **On 2026-10-10, one platform difference was split out**: the `OsString::from_vec` line in `从url取路径` is
something on `std::os::unix` and doesn't compile on Windows (one of the 17 errors measured during a Windows build attempt).
Now, by `#[cfg(unix)]`, it's split into two small functions `路径从字节`: Unix takes **raw bytes** (the path may be invalid
UTF-8), other platforms **decode UTF-8 first** (if it can't be decoded, treat the link as pointing to nothing, don't lossy-produce a different path),
and also strip the leading slash of the file-URL kind `/C:/…`.

Command-line arguments. Today it recognizes two things: **the first argument that doesn't look like an option is "the file to open"**, and
**whether `--new-window` is present** (added on the evening of 2026-09-27, see the end of this section).
`nota 笔记.md`, the file manager's "Open with Nota", and dragging a file onto the icon—all three paths end up
as the same argv. ⚠️ Before 2026-09-25, **nothing was recognized here**: double-clicking a `.md`
(associated with Nota) would open a blank editor, and the user would think the file was lost.

### `pub fn 首个要打开的文件(args: impl IntoIterator<Item = OsString>) -> Option<PathBuf>`

```rust
pub fn 首个要打开的文件(args: impl IntoIterator<Item = OsString>) -> Option<PathBuf> {
    args.into_iter()
        .skip(1)                                   // 零号参数是程序自己
        .find(|a| {
            let s = a.to_string_lossy();
            !s.is_empty() && !s.starts_with('-')   // 选项 / 空串都不算路径
        })
        .map(PathBuf::from)
}
```

⚠️ **Doesn't check existence, doesn't read the file**. Checking would mean swallowing the failure at this layer: the user double-clicks a deleted
file, nothing happens on the UI, and they'll only conclude "Nota can't open files". Here it only answers "which argument counts as
a path"; whether it can be read is reported as usual by the existing path for opening documents (popping a banner).
⚠️ Anything starting with `-` is skipped as an option; today **there are no options at all**, this is purely defensive: `--foo`
stuffed in by launchers (desktop environment, IDE, `cargo run -- …`) shouldn't be treated as a file named "--foo"
and opened, then pop "path does not exist".
⚠️ Only the **first** is recognized: whether multiple paths should "open one tab each" or "only recognize the first" has never been decided, so not doing it for now;
when it's really needed, change this one function, and callers don't need to change.
⚠️ Therefore it's a **pure function** (no IO, no Tauri types), which is why it's testable—the 4 cases pin down
"skip the program itself", "skip options but the one after still counts", "don't check existence".

### `pub const 新窗口选项: &str` + `pub fn 要开新窗口(args) -> bool` (evening of 2026-09-27)

The "tab right-click → open in new window" half: when `commands/window.rs` starts a new process, it **uses this constant
to build the command**, and `lib.rs` **uses the same constant** to decide "this process skips single-instance entirely". So that string
**may only be written in one place, the constant**—writing a literal in both places, changing one and forgetting the other, the symptom is "the new window starts,
but the second copy gets eaten by the first".

```rust
pub fn 要开新窗口(args: impl IntoIterator<Item = OsString>) -> bool {
    args.into_iter()
        .skip(1)                                    // 零号参数是程序自己
        .any(|a| a.as_os_str() == OsStr::new(新窗口选项))
}
```

⚠️ **The criterion is exact whole-string equality of `OsStr`**; what is compared is `as_os_str()`. **Not** `to_string_lossy()`
the `contains` that follows—the latter would also treat `--new-windowish` as a new window, and "whether this parameter can be
lossily converted" should not itself be used as the criterion (same rule as passing paths as raw bytes in `single_instance.rs`).
⚠️ **`.any` is not `.find`**: this option's **position is unrestricted** (the command actually assembled is `--new-window <路径>`,
but if the user types `nota --new-window` by hand, or other options are added later, it should not be required to be in any particular position).
⚠️ **The zeroth argument does not count**: the program's own path could theoretically be named `--new-window` (rare but legal),
same rule as `首个要打开的文件`.
⚠️ It does **not conflict** with `首个要打开的文件` (`--new-window` starts with `-`, and the file-picking one skips it),
and there is a test case specifically pinning this down.

### Tests (16)

| Case | What it pins down |
|---|---|
| `只有程序自己时没有要打开的文件` | The zeroth argument must not be treated as a file |
| `第一个非选项参数就是要打开的文件` | The normal path |
| `选项被跳过而它后面那个路径仍然算数` | Do not give up on seeing an option; keep searching afterward |
| `不判存在性也不读文件` | A nonexistent path is still returned (reporting the error is the frontend's job); an empty string does not count |
| `新窗口那个选项认得出来` | **Position is unrestricted**: first, last, or in the middle all count |
| `程序自己的路径不算选项` | **The zeroth argument does not count** |
| `普通启动不是新窗口` | `--new-windowish` does not count; **whole-string** equality is required |
| `新窗口选项不妨碍挑出要打开的文件` | Does not conflict with `首个要打开的文件` |

(The other 8 are left over from the `nota://` batch during the day on 2026-09-27, all about parsing `nota://`: percent
decoding / `nota:` resolves the same as `nota://` / protocol names are case-insensitive / `+` is not treated as a space / parameters outside the `path` segment
do not affect it / anything unparseable is uniformly `None` / bad links are not silently dropped / by the time it is picked out of the argument list it is already a path.)

---

## `src-tauri/src/error.rs` (130 lines)

The unified error type. Convention (consistent with Folio's GError rule): **every error returned across an IPC boundary must be understandable**.
What the frontend receives is not `Err(Os { code: 2 })`, but "failed to open /path/x.md: file does not exist".
Therefore `NotaError`'s Display is always written in plain language, and the command layer converts it directly to a String to return.

### `pub type Result<T> = std::result::Result<T, NotaError>;`

Throughout the repository, `Result` refers to this. ⚠️ In `lua/api/*.rs`, both
`NotaResult` (an alias import of `crate::error::Result`) and `mlua::Result` will appear at the same time; when reading, make clear which one it is.

### `pub enum NotaError`

| Variant | Display template | When it occurs |
|---|---|---|
| `Read { path, source }` | `Could not read {path}: {io_message(source)}` | Read failures |
| `Write { path, source }` | `Could not write {path}: {io_message(source)}` | Write or directory failures |
| `NonUtf8Path(PathBuf)` | `路径不是合法的 UTF-8：{0}` | `paths::path_to_string` conversion fails |
| `NoHomeDir` | `找不到用户目录（$HOME / $XDG_CONFIG_HOME 都没探到）` | `dirs::*_dir()` returns `None` |
| `Config(String)` | `配置读写失败：{0}` | Settings parsing/serialization fails |
| `Manifest { file, reason }` | `插件清单有误（{file}）：{reason}` | Manifest field validation fails |
| `PluginApiMismatch { id, wanted, have }` | `插件 {id} 需要 API 版本 {wanted}，宿主是 {have}` | `api` numbers are not exactly equal |
| `Lua { plugin, message }` | `Lua 出错（插件 {plugin}）：{message}` | Error reported on the Lua side |
| `NoActiveDocument` | `没有活动文档` | An active document is required but there is none |
| `Other(String)` | `{0}` | Fallback; used directly as the message |

### `fn io_message(error: &std::io::Error) -> String` (private)

The `{source}` in `Read` / `Write` is **not displayed directly**: it first goes through this step, and is translated into Chinese according to `io::ErrorKind`
—`NotFound` → "path does not exist", `PermissionDenied` → "no permission",
`InvalidData` → "content is not valid UTF-8 text", `IsADirectory` → "that is a folder, not a file",
`AlreadyExists` → "a file with the same name already exists", `StorageFull` → "not enough disk space".

⚠️ **Unrecognized kinds are passed through as-is** (`_ => e.to_string()`). Although that English sentence is awkward,
it says **exactly what is wrong**; uniformly replacing it with "failed to read file" amounts to throwing away troubleshooting clues.

⚠️ Origin (2026-09-25): when opening a non-UTF-8 file, the UI popped up
"failed to read file x.md: stream did not contain valid UTF-8"—a mix of Chinese and English,
whereas the rule in `docs/08` §1.3 is that UI text is always in Chinese. The user's first reaction on seeing it is
"is this feature unfinished?", not "this file is not text".

### `impl NotaError`

```rust
pub fn other(msg: impl Into<String>) -> Self
```

Compress any error into a sentence that can be shown directly to the user. **This is the most commonly used construction entry point**.

### `impl serde::Serialize for NotaError`

```rust
fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error>
```

Serialize into **a single string** (`s.serialize_str(&self.to_string())`). Tauri's command return values require the error type to be
serializable, and converting to String is the simplest and most readable approach: the frontend only needs `catch (e) => toast(String(e))`,
and does not need to know the error's internal structure.

⚠️ Note that this means **the frontend cannot get the kind of error**, only a string. To branch by error kind (for example, "the file has been
deleted externally" taking a separate path), it would have to be changed to structured serialization—until then, the frontend should not rely on string matching.

### Tests

None.

---

## `src-tauri/src/log.rs` (68 lines)

**The master gate for debug output** (added 2026-09-25, per the user's request "do not set up default log output.
By default, do not output unless debug mode is enabled").

Two things, nothing else:

```rust
pub fn 开着() -> bool;              // NOTA_DEBUG 只读一次，OnceLock 缓存
macro_rules! 日志 { … }             // 只在开着时 eprintln!
```

⚠️ **Every place in the backend that writes to stderr goes through `日志!`** (the three startup steps of `lib.rs`,
`native_menu.rs`, `plugin/mod.rs`, `lua/mod.rs`, `lua/api/mod.rs`'s
`nota.log.*`, `lua/api/settings.rs`). **When adding output, also go through it**;
writing `eprintln!` bare will gradually leak away the "silent by default" rule—when grepping the whole repository for
`eprintln!`, apart from this file, not a single one should be found.

Why a separate module instead of writing a `if` at each call site: the gate reads the environment variable **in only one place**
and **only once**; if levels are to be added later, or it is to be changed to write to a file, or timestamps are to be added, only this one file changes;
and there will not be "three places remembered to check, one place forgot". ⚠️ When it is off, **arguments are not evaluated** (`eprintln!`
is not executed, so formatting and `Display` do not happen), so the cost of having `if` on is just one cached read.

Recognized forms are `1` / `true` / `yes` / `on` (case-insensitive); everything else (`0`, empty string, unset)
is uniformly treated as **off**. The manual is in `docs/06` §3.1 (which lines, when to look) and §3.4 (variable table).

⚠️ **Things the user can see do not go here**: a corrupted settings read is a startup toast (`state.rs::settings_problem`),
a command failure is `NotaError`, a plugin load failure is the red line in the sidebar. The criterion is one sentence—
**only things that the user would not know what to do about even after seeing them go into the gate.**
⚠️ **The frontend's `console.*` does not go here either**: it never reaches the terminal (Tauri does not forward the WebView
console); to see it you can only open devtools, and that action itself is equivalent to debug mode.

---

## `src-tauri/src/paths.rs` (258 lines)

Directory layout. **All paths are computed only here**; everywhere else calls here to get them—scattered `dirs::config_dir()`
is the first place to rot when "changing the storage method" in the future.

### `pub const APP_DIR: &str = "nota";`

Subdirectory names under the XDG directory.

### Directory functions

| Signature | Returns | Failure |
|---|---|---|
| `pub fn config_dir() -> Result<PathBuf>` | `$XDG_CONFIG_HOME/nota` (usually `~/.config/nota`) | `dirs::config_dir()` is `None` → `NoHomeDir` |
| `pub fn data_dir() -> Result<PathBuf>` | `$XDG_DATA_HOME/nota` (usually `~/.local/share/nota`) | Same as above |
| `pub fn settings_file() -> Result<PathBuf>` | `config_dir()?.join("settings.toml")` | Passes through `config_dir`'s error |
| `pub fn user_plugins_dir() -> Result<PathBuf>` | `data_dir()?.join("plugins")`, the user-installed plugin directory, also where plugin state is stored | Passes through `data_dir`'s error |
| `pub fn user_themes_dir() -> Result<PathBuf>` | `config_dir()?.join("themes").join("document")` (usually `~/.config/nota/themes/document`) | Passes through `config_dir`'s error |

⚠️ At application startup, `ensure_theme_directories()` automatically creates `themes/document` and `themes/ui`;
the two "open theme folder" entries each open only their own level.

⚠️ **It is currently the only theme directory**. Before 2026-09-23 there was also a `theme_dirs()` here (three sources,
including the two theme directories of external editors); that version was deleted entirely, for the reason given in the section above.

⚠️ `pub fn cache_dir() -> Result<PathBuf>` (`$XDG_CACHE_HOME/nota`) **is defined but has no callers**—
today nothing writes to the cache directory. It is kept because it is an indispensable cell in this layout, not a wire left unconnected.

### ~~`pub fn theme_dirs()`~~ (**deleted entirely on 2026-09-23**)

It **once** was the three sources of theme discovery (Nota's own + the two theme directories of external editors), and **at the same time** was
the basis for the `themes.rs::check_scope()` fence.

After the user decided on 2026-09-23 that "do not bundle external editors' themes, it would infringe copyright" and "do not support external editors' themes for now",
**this function was deleted together with `check_scope()`**—the very act of scanning external editors' theme directories is no longer done.

Now only **one** document theme directory is scanned: `user_themes_dir()` = `~/.config/nota/themes/document` (**computed via XDG**,
not hardcoded to `~/.config`). The fence also changed to a different approach; see `themes.rs::check_id`.
(The `builtin_plugins_dirs()` fence is a different set; both go out from `paths.rs`, but they serve different objects.)

### `pub fn builtin_plugins_dirs(resource_dir: Option<&Path>) -> Vec<PathBuf>`

Built-in plugin directories; possibly **both are returned**:

1. **The development-mode tiers** (present only when `cfg!(debug_assertions)` is true; the order is load-bearing):
if `$NOTA_PLUGINS_DIR` is set, **only it is recognized** (explicit override); otherwise the **sibling plugin repository**
`<主仓库>/../Nota-plugins/plugins` → the old location `<主仓库>/plugins`.
⚠️ Since 2026-10-09 the plugins have become a separate repository, so **the sibling tier is the truth**;
the old location is kept only so that old checkouts still run. During development, after changing Lua, **save + restart the app** takes effect; no recompilation needed
2. `resource_dir.map(|res| res.join("plugins"))` — the post-packaging location (skipped when `resource_dir` is `None`),
whose contents are copied in by `tauri.conf.json`'s `bundle.resources`

⚠️ **The origin of the order**: the development-mode tiers must come before the resource snapshot—otherwise, the old snapshot copied by `cargo build` into
`target/debug/plugins/` would overwrite the one being edited, and the symptom is "my changes did not take effect"
(hit on 2026-09-25). There is a test case in `paths.rs` that pins this order tier by tier.

When both exist, `PluginHost::discover` scans both, and **a user-installed plugin with the same name overrides the built-in one**.

### `pub fn path_to_string(path: &Path) -> Result<String>`

Convert a path to `String`, **reporting an error on non-UTF-8 rather than dropping characters** (`NonUtf8Path`).
Unix paths allow arbitrary bytes, but the document model, Lua, and JSON all go by UTF-8.

### `pub fn ensure_dir(path: &Path) -> Result<()>`

`std::fs::create_dir_all`, wrapping failures as `NotaError::Write`.
There are three call sites: `DocumentStore::save`, `Settings::save_to`, `nota.fs.write`.

### Tests

None.

---

## `src-tauri/src/state.rs` (69 lines)

Application global state. The file header is the body of the **lock-order invariant** (`plugins → documents → settings`);
for the rationale and the paths that actually cross today, see "Shared state and lock order" in `docs/01-architecture.md`.

### `pub struct AppState`

| Field | Type | Description |
|---|---|---|
| `documents` | `Arc<Mutex<DocumentStore>>` | Is the **same `Arc`** as `HostContext.documents` |
| `settings` | `Arc<Mutex<Settings>>` | Same as above |
| `workspace` | `Arc<Mutex<Option<PathBuf>>>` | `None` = no folder opened ("single-file mode"). **Does not participate in lock order** |
| `plugins` | `Mutex<PluginHost>` | Lock is at the **outermost layer** (acquired first) |
| `settings_problem` | `Option<String>` | Problems that occurred when reading settings at startup; on success it is `None`. **Written once, read-only thereafter, so it is not `Mutex`** |
| `app_lang` | `String` | **UI language** (added 2026-09-25). Computed once at startup, read-only thereafter, so it is also not `Mutex`. ⚠️ It is **not the same thing** as the cell in `settings/general.rs`: that cell may be `auto`, whereas this is the computed **result** (`lib.rs:140-152` computes it, `lang::有效语言` is the criterion). ⚠️ The plugins' text tables are already chosen according to it at load time—**changing the language requires a restart** |

Why `documents`/`settings`/`workspace` are `Arc<Mutex<_>>` while `plugins` is only `Mutex<_>`:
the plugins' Lua closures need to **hold them for a long time** (longer than any single command invocation), so they must be `Arc`;
`plugins` is used only within the host's own call stack and does not need shared ownership.

### ⚠️ The "two constructors" hazard **actually happened**, so one was deleted (2026-09-24)

There used to be a `pub fn new(settings: Settings, plugins: PluginHost) -> Self` here,
**and it had no callers** (`lib.rs` had always been a hand-written `AppState { … }` literal). The judgment at the time was
"the two have identical fields, so it is not a bug, just that both places must be changed when changing fields"—**the field half was right,
but what was missed was more than fields**:

that constructor contained a line `documents.set_strict_markdown(settings.strict_markdown)`,
which was the **only** place in the whole repository that passed the startup title rule to the document repository; because nobody called it,
**the settings file said `strict_markdown = true`, yet the startup tab was computed leniently**—
no error, no crash, just the wrong title name (`#标签` was treated as the title), and **it could only be seen by actually comparing
the body text and the tab**. Identical fields do not mean identical **behavior**.

⚠️ The remedy was not "change `lib.rs` to call it", but **delete it**: the rule now comes in from
`DocumentStore::new(strict_markdown)`'s **parameters**, and forgetting it will not compile.
The comment at the `lib.rs` step, the documentation of `DocumentStore::new`, and the regression test
`建仓时就把标题口径定下来` are the three locks on this.

📌 **A transferable lesson**: two entry points that construct the same thing **will diverge sooner or later**—
and what diverges is mostly not fields, but things like **initialization order / side effects** that are not written on the same line.
When you find "a constructor nobody calls", the correct remedy is usually to **delete it**, not to "remember to change both places".

### Tests

None.

---

## `src-tauri/src/settings/` (module directory, eleven files)

User settings. **On 2026-09-24 split from the single file `settings.rs` (298 lines at the time) into a directory** — added all at once
more than thirty settings items; cramming them all into one file would exceed the 1000-line limit, so they are split by **page in the UI**, one file per page.
Two enums (three before 2026-10-07), the `Settings` struct itself, `load` / `save` and those nine old fields
(ten before 2026-10-07) all remain in `mod.rs`;
the **ten** split-out files each hold one table (see the table below, where `document.rs` holds the "Document Theme" page
and `keys.rs` holds **the entries the user has changed** on the "Shortcuts" page):

| File | Lines | `#[test]` | What it holds |
|---|---|---|---|
| `mod.rs` | 550 | 9 | Three appearance axes, `UiStyle` (**seven variants**; `Windows10` added on 2026-09-26, `yaru-blue` removed on 2026-10-07) / `UiMode`, the `Settings` body, `load` / `load_from` / `save` / `save_to`. ⚠️ **On 2026-10-07, 35 lines and 1 test case fewer**: the `ViewMode` enum and its `编辑模式也走_kebab_而且默认是所见即所得` were deleted along with "mode is no longer persisted" (the 550 lines / 9 cases were counted before wrapping up; before the change it was 585 / 10) |
| `markdown.rs` | 534 | 5 | `[markdown]` table: syntax preferences / extended syntax / smart punctuation / code blocks / formulas / spaces and line breaks (six groups, the page with the most groups among the ten pages) |
| `files.rs` | 287 | 5 | `[files]` table: startup options / outline folding / default extension / auto-save when switching files / recent records / drag-and-drop behavior (three cells: folders / Markdown / importable) / **file tree filtering + show hidden files + sorting**. ⚠️ **The three `startup` levels only actually took effect on 2026-09-27** (before that nothing read it, while the frontend unconditionally restored everything — see the `StartupAction` passage): `new-file` (default, open a blank page) / `last-file` (restore tabs) / `last-session` (tabs + the last folder). ⚠️ **The enum name of the third level was changed**: it was originally called `Folder` with the persisted literal `"folder"`; now it is called `LastSession` with the persisted literal `"last-session"` — **the `#[serde(alias = "folder")]` alias must not be deleted**; deleting it makes the entire old settings file unreadable, and what the user sees is "all my preferences are gone". ⚠️ **Full table refresh on 2026-10-07: 225 → 287 lines, 4 → 5 test cases** (the previous version's line count was from 09-27). The growth is **the three cells added later**: `show_hidden` and `tree_filter` (those two dead switches that sat for four days before being wired up, `docs/07` item 85), `tree_sort` (file tree sorting, 2026-10-04) — the three cells, together with their respective default values and test cases, landed after 09-27. |
| `editor.rs` | 208 | 7 | `[editor]` table: indentation / Emoji completion / show current block source / copy behavior / line endings / spell check / typewriter mode **/ first-line indent**. ⚠️ On 2026-10-30, `smart_symbols` and the symbol pairing feature were removed; the old `match_brackets` / `match_markdown` / `smart_symbols` left in the config file will be ignored. ⚠️ **The two "indentations" are not the same field** (`default_indent` inserts spaces into the file; `paragraph_indent` only changes `text-indent`). |
| `appearance.rs` | 686 | 22 | `[appearance]` table: custom font size / zoom / **Ctrl+wheel (two cells)** / status bar / word count / **menu bar visibility and drawing mode** / toolbar / separate dark theme / **theme color (`accent`)** / **sidebar width** / **focus dimming (`focus_mode_dim`)** / **show file name in title bar**. ⚠️ `show_menu_bar` controls visibility; `menu_renderer` controls whether Nota draws it itself or uses the system native one, and the default must be `nota`; the toolbar item is **three words** (`ToolbarMode`), plus one case pinning "the boolean in old settings files is ignored rather than causing an error"; the two wheel cells pin the default target and the persisted string respectively. See `docs/03` §5.6b for per-cell details. |
| **`document.rs`** | 222 | 6 | **`[document]` table**: body line spacing / paragraph spacing / font / font size (**added 2026-09-27**; the page in the UI is called "Document Theme"). ⚠️ **The slight difference between the table name and the page name is intentional**: the top-level old field `document_theme` controls "**which** theme set to use", while this table controls "among the defaults that theme set provides, **which items I don't follow**" — calling it `[doc_theme]` would make people think it is two spellings of the same thing. ⚠️ **These four items are not a fourth appearance axis** (they do not affect the editing area by a single pixel); they are **override values for the document theme**; all four **are written as two fields, "switch + value"**, because the default must be "follow the theme" — the line spacing of the three built-in themes is 1.9 / 1.75 / 1.68 respectively, and hard-coding one number would flatten the differences between themes (same as `[editor]`'s first-line indent and `[appearance]`'s font size; don't invent another approach). ⚠️ `docs/02` this table previously **never had its row** (the file has existed since 2026-09-27), the same kind of omission as `keys.rs`
| `image.rs` | 190 | 4 | `[image]` table: **image insertion action (five `InsertImageAction` levels)** / `custom_dir` (the "copy to specified path" one) / scope (`apply_to_local` / `apply_to_remote`) / image syntax preference (`prefer_relative` / `add_dot_slash` / `escape_url`). ⚠️ Before 2026-09-26 there were 2 test cases and `insert_action` had only two levels; that batch expanded the actions to five levels and **wired up behavior for the three fields that "were saved but had no effect"** (`docs/07` item 62). ⚠️ **There is still no "upload service" group, and this is now correct**: the upload settings (including the token) are **deliberately not in this table**; they are in `~/.config/nota/image-upload.toml` (0600), so the test case `图片设置里不许出现上传与密钥` at the end of this file watches that "the group with the token must not be moved into the 0644 `settings.toml`" — the stance changed in the second batch on 2026-09-26, see `docs/10` §11.2 category two |
| `export.rs` | 199 | 4 | `[export]` table: default folder / reveal after global export / shared Pandoc arguments / **`custom_exporters`**. Each custom item has `id`, editable `name`, underlying `format`, its own `args`, optional `style_file` and `open_after_export`; when fields are missing, nine default templates are filled in, but an explicit `custom_exporters = []` preserves the user's choice of "delete all". ⚠️ Still **does not store the Pandoc path** |
| **`focus.rs`** | **250** | **10** | **`[focus]` table**: the six knobs of forced focus — `total_minutes` (total duration = balance cap) / `alarm_minutes` (starting balance) / `gain_per_minute` / `drain_per_minute` / `grace_seconds` / `sound`, plus `introduced` (whether the first-time explanation has been shown, **must be persisted**). ⚠️ The balance is **integer milliseconds** in memory (accumulating floats per second would drift), while in settings it is minutes; `上限毫秒()` / `起始毫秒()` (clamp the starting point to the cap) / `赚(拍毫秒)` / `赔(拍毫秒)` are the conversions at that layer. ⚠️ There is a test case specifically pinning "nothing here can look at other programs" — the user's request to "judge based on which app is open" is **not done**; that would mean reading other people's windows |
| **`keys.rs`** | 114 | 5 | **`[keys.overrides]` table** (**added 2026-09-27**; the page in the UI is "Shortcuts"): command id → keybinding string, **only the ones the user has touched**. ⚠️ **Storing only the diff rather than the whole table** has two reasons: when a new command is added, old users' snapshots don't have it (the missing entry silently has no shortcut); when a default keybinding is changed, all users would be pinned to the old value. ⚠️ A value of **empty string** means "this command should **not** have a shortcut", and it **must be distinguishable** from "this id is not in the table" (= back to default), otherwise the user cannot revert to the default. ⚠️ **No sanitizing, no validation** (unrecognized ids and unrecognized keybinding strings are stored and retrieved as-is): the criteria live in the frontend (`ui/commands.ts`), and rewriting them here would sooner or later make the two sides inconsistent. ⚠️ Uses `BTreeMap` rather than `HashMap`, for **stable persisted bytes** (so users diffing it don't see the whole screen jumping around) |
| `general.rs` | 127 | 5 | `[general]` table: UI language, debug mode, `extensions_enabled` global extension switch, element hover inspection, Lua auto-refresh, and "UI text selectable". The latter two debug switches are off by default and only take effect in developer mode; missing fields in old settings are filled with defaults |
| Total | **3150** | **77** | 📌 **Full table refresh on 2026-10-07: `wc -l` + `grep -c '#\[test\]'` counted fresh one by one**, all eleven files without exception (including the previously unlisted `document.rs` / `keys.rs`). The previous version was **2794 / 67** from late night 2026-09-27; in between `mod.rs` (585 → 550, `ViewMode` and `settings.view_mode` deleted on 2026-10-07), `files.rs` (225 → **287**), and `appearance.rs` (329 → **629**) were all changed by other batches. ⚠️ **This table has no gate scan** (`doc-sync-check.sh` only covers **code** files under `src/` and `src-tauri/src/`; numbers in docs rely on humans) — so every time `settings/` is touched, **count fresh once**, don't subtract from old numbers. |

⚠️ **The line counts and test case counts in the table above were refreshed as a whole from fresh counts late at night on 2026-09-27** (`wc -l` + `grep -c '#\[test\]'`,
total **2794 lines / 67 cases**): the previous version said 2150 / 48, while `mod.rs` (578 → 585), `markdown.rs` (461 → 534),
`files.rs` (182 → 225), `editor.rs` (175 → 179) were all changed **by other batches** on that same day;
⚠️ more importantly, **the previous version's whole table missed two files** — `document.rs` and `keys.rs`
(the former has existed since 2026-09-27, it just never made it into this table; the latter is new in this batch).
**"The file is in the directory" and "the file is in this table" are two different things**; this section has no gate scan (same as the earlier
"missed two frontend tests" entries in this section — the same kind of mistake).

⚠️ **Of the old ten top-level fields, none of the nine was moved** (`ui_style` / `ui_mode` / `document_theme` /
`ui_font_size` / `content_width` / `confirm_unsaved` / `autosave_seconds` / `strict_markdown` /
`enable_physics`; the tenth, `view_mode`, **was retired on 2026-10-07** — that is a separate matter, see the last paragraph of `docs/03` §5.2).
📌 **On 2026-10-09 a new top-level field was added**, `limit_text_width` (the body width switch, off by default) —
⚠️ it is **newly added, not moved**, so old files not having it = taking `false`: this is exactly why
the default value of the `content_width` cell was not changed (see the row in `docs/03` §5.1). Moving it into the corresponding table looks tidier, but **moving would silently reset values in old settings files back to defaults**:
the user had physics enabled, and after upgrading all formulas turned into red error text, while not a single character of his `settings.toml` had changed.
So `strict_markdown` and `enable_physics` are drawn on the Markdown page in the UI, yet their fields remain at the top level
(the `mod.rs` file header records this trade-off; the `mod.rs` test `老设置文件里没有那七张表时全是默认值` pins it).
⚠️ New fields always go into the `[页名]` table, and **tables must be declared after scalars** — TOML requires "scalars first, tables after";
moving them earlier makes `save()` report `values must be emitted before tables` at the moment of writing to disk
(there is a test `标量写在表前面否则_toml_会拒收` as the gatekeeper).

The file header (the passage at the top of `mod.rs`) describes three **mutually independent** appearance axes (explicitly requested by the user on 2026-09-22; they must not be merged into one):

1. `ui_style` — **UI style**, a whole design language (the eight concrete styles are listed below);
what changes is not just colors, but also control shapes, corner radii, spacing, animations, and font stacks. ⚠️ It is **not** a synonym for "theme".
2. `ui_mode` — light/dark. When `auto`, follow the system (on Linux via the XDG desktop portal's `color-scheme`).
This axis holds under **any** style.
3. `appearance.accent` — **theme color** (added 2026-09-26), **one accent color**.
⚠️ Its landing point is **same-origin but differently shaped** from the first two: it does not write `data-*`; instead it changes the **inline**
`--accent` / `--accent-fg` on `<html>` (16 million values cannot be made into selector cells). Empty string = follow the style.
4. `document_theme` — **document theme**, only governs the body area.
Pure CSS; the user can add user themes by putting `<id>/theme.css` into `~/.config/nota/themes/document/`,
**without touching the app shell by a single pixel**.

⚠️ **The first three are "UI axes"; the fourth is not** (the line drawn by the user on 2026-09-23, in their words "this is document style,
not UI style, it should not affect the UI theme"; on 2026-09-26 they drew it a second time: "this theme only contains the design style of one UI
... and does not include theme colors" — that line was drawn **between style and color**, hence item 3).
The first three all land on `<html>` (two attributes + two inline variables) and are consumed by `styles/theme.css`;
the fourth is a `<style>` injected into `<head>`, effective only under `.editor-pane` — **it doesn't even have a DOM attribute**.
Switching the UI is not all in one place either (items 1–3 are on the "Appearance" page of preferences; the fourth is in the menu bar's "Theme").
See `docs/04-ui-map.md` §3 for the concrete form; `docs/04` §3.3 has the complete division-of-labor table.

### `pub const BUILTIN_IDS` (`ui_styles.rs`) — `ui_style` **is not an enum**

⚠️⚠️ **Since 2026-09-26, `Settings::ui_style` is a `String`; the original `UiStyle` enum
has been deleted**. In the user's words: "themes should originally be split into multiple files. Adding one means allowing the user to import" —
so the values are **open-ended**; an enum cannot hold them. The reasons, benefits, and risks are written in full in
the `settings/mod.rs::DEFAULT_UI_STYLE` passage (default value `"adwaita"`).

The supported source list is in `ui_styles.rs`; each compiled package receives
only one id from `build.rs` and Vite:

```rust
pub const SUPPORTED_BUILTIN_IDS: &[&str] = &["adwaita", "macos", "windows"];
pub const BUILTIN_IDS: &[&str] = crate::distribution_profile::BUNDLED_UI_STYLES;
```

Official Linux packages compile only Adwaita, macOS packages only `macos`, and
Windows packages only `windows`; a concrete Distribution Profile style
overrides that target default. Vite filters the same style out of
`theme.css`, its font stylesheet, and component-specific selectors, while Rust
discovers only `BUNDLED_UI_STYLES`. Yaru, GitHub, Breeze, CDE, and other
external themes remain installable from `Nota-themes`.

⚠️ **`windows10` and `windows` are two coexisting generations, not a replacement relationship**. Two reasons:
① On 2026-09-26 the user provided two drafts, and **specifically wrote "not Mica"** — Win10 is square-cornered,
acrylic; Win11 is small-radius, Mica; they really do look different; ② `auto` **can never detect `windows10`**,
because both Win10 and Win11 have `Windows NT 10.0` in their UA, and in `detectStyle()`
`windows` has only one destination. So it is a **purely manual-selection tier**; `auto` on Windows still lands on
`windows` (Win11). This limitation is written in `docs/04` §3.1 and in the comments of `styles/applyTheme.ts`.

⚠️ **After switching to `String`, a "misspelled id" no longer has any interception**: `resolveStyle` returns it as-is,
and `<html>` ends up with a `data-ui-style` that has no corresponding CSS, so the shell falls back to the `:root` default style.
This is **deliberately chosen** (things the user never selected must not be changed on their behalf); the cost is borne by the "Appearance" page—it fills in the list
with a `（找不到「…」）` option for the id that is missing, making "what takes effect is this thing, and it cannot be found" visible.
The rationale is the same as that for `document_theme`, written in the `DEFAULT_UI_STYLE` paragraph.

⚠️ When adding a new style, **the shape can be shared**: in `theme/shape.css`, just write the shape section as a parallel selector (before 2026-10-07, `yaru-blue` and `yaru` shared it this way—that tier was deleted that day, since the user "only needs Yaru, no longer needs Yaru Blue"; the writing style itself is kept as an example),
only override the color variables, no need to copy the rounded corners again.
⚠️ There are **two paths** for adding a new style: ① **User import**—put a theme package into `~/.config/nota/themes/ui/<id>/theme.css`,
**without modifying any source code** (this is the path for users; format and rules see `docs/08`);
② **Make it built-in**—that requires changing **the supported source list and packaging choices**: `ui_styles.rs::SUPPORTED_BUILTIN_IDS`,
the shape section in `src/styles/theme/shape.css`, the color blocks in `src/styles/theme/color.css`
**one section for each of the two modes**, the detection table in `src/styles/applyTheme.ts` (only needed when you want `auto`
to land on it), and the appearance section of `docs/04`; then choose the platform/profile mappings that compile it into a package. None of these may be missing (full list see `docs/08`).
⚠️ A new style **generally does not need** another component selector section added to `theme/extras.css` (those sections are materials and motion effects; rationale see `docs/04` §3.2)—first ask "can this be expressed by variables?"

### `pub enum UiMode` (also in `settings/mod.rs`)

```rust
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum UiMode { Auto, Light, Dark }
```

`impl Default for UiMode` → `UiMode::Auto`。

### ~~`pub enum ViewMode`~~ (**removed from `settings/mod.rs` on 2026-10-07**)

⚠️ **The Rust side no longer has this enum**: edit mode has become **in-session state, not persisted** (user's exact words
"please set the default startup to WYSIWYG"), `ViewMode` now lives only in the frontend (`src/bridge/types.ts`),
its home (that `useState`) is in `ui/useFileKindMode.ts`, and the default value exists only in that one place. The values themselves are unchanged:

```
wysiwyg / source / split        （前端一个字面量联合类型，不再是 Rust 枚举）
```

⚠️ **It is still not an appearance axis.** The four appearance axes (`ui_style` / `ui_mode` / `appearance.accent` /
`document_theme`) govern "what it looks like"; this one governs "**how to edit**"—how many panes are placed in the editing area, and whose word counts.
There is no coupling whatsoever between the two; the three mode values should not be written into places like `theme.css`.

⚠️ When adding a value, four places must be changed at the same time (all in the frontend since 2026-10-07): `ViewMode` of `src/bridge/types.ts`,
the table in `ui/view-modes.ts` (`Record` will error out on the spot), the three entries in the "View" column of `src/ui/commands.ts`,
the three `menuChecks` entries of `ui/useMenus.ts` (plus `docs/04-ui-map.md`).
⚠️ The `view_mode = "…"` left over in old settings files **must continue to be ignored**—the `settings/mod.rs` entry
deliberately keeps this line in the `老设置文件里没有那七张表时全是默认值` sample to pin it down (the original test
`编辑模式也走_kebab_而且默认是所见即所得` was deleted along with the enum).

### `pub struct Settings` (also in `settings/mod.rs`)

Below only the **nine top-level legacy fields** are listed (none was moved when the directory was split; rationale see the beginning of this section; the original tenth,
`view_mode`, was retired on 2026-10-07—not "moved away" but "this field no longer exists"). The latter half of the struct also has
seven per-page tables `files` / `editor` / `image` / `markdown` / `export` / `appearance` / `general`,
**tables must be declared after these scalars**; for each table see the table above and the file header of each file:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub ui_style: UiStyle,
    pub ui_mode: UiMode,
    pub document_theme: String,
    pub ui_font_size: u32,
    pub content_width: u32,
    pub limit_text_width: bool,  // 正文宽度那个开关，默认 false（＝铺满）
    pub confirm_unsaved: bool,
    pub autosave_seconds: u32,
    pub strict_markdown: bool,   // 严格模式，默认 false
    pub enable_physics: bool,    // physics 宏包，默认 false
    // …以下七张表（Files / Editor / Image / Markdown / Export / Appearance / General）
}
```

| Field | Default value | Meaning |
|---|---|---|
| `ui_style` | `Auto` | UI style axis |
| `ui_mode` | `Auto` | Light/dark axis |
| `document_theme` | `""` | Theme **id** (not display name), corresponding to `themes/document/<id>/theme.css`. ⚠️ Store the id, not the name: display names are in Chinese and may change at any time; a change should not invalidate the user's settings. **An empty string means "no theme"**, i.e. the neutral style of `editor.css` |
| `ui_font_size` | `15` | UI font size (px). **Document font size is a matter of the document theme, not here** |
| `content_width` | `760` | Maximum content area width (px). ⚠️ **Only takes effect when `limit_text_width` is on** |
| `limit_text_width` | `false` | **Limit body text width** (added 2026-10-09). Default **off** = `content_width` does not take effect, the body column fills the editing area (56px gutter on each side). Rationale see the `docs/03` §5.1 line |
| `confirm_unsaved` | `true` | Whether to prompt when closing the window with unsaved changes |
| `autosave_seconds` | `0` | Auto-save interval (seconds). **0 means auto-save is off** |
| `strict_markdown` | `false` | **Strict mode**: require Markdown strictly per CommonMark. Today it governs only one thing—ATX headings must have a space after the hash marks. ⚠️ When relaxed, `#标题` is merely "displayed as a heading"; not a single byte of the body text or the saved file is touched |
| `enable_physics` | `false` | **physics macro package in math formulas** (`\qty` / `\dv` / `\braket`…). ⚠️ KaTeX officially has no physics; this tier is not "loading a macro package" but a set of self-written macro definitions (`src/editor/math-macros.ts`). Reason for default off: physics will **redefine `\div` / `\Re` / `\Im`**; turning it on changes the meaning of existing formulas in the user's documents |

⚠️ Three properties related to persistence:
- The enum is `kebab-case`: what is stored is `ui_style = "macos"`, **not** `"Macos"`. The storage format is the interface.
- `#[serde(default)]` on the struct lets **files with missing fields also be read** (missing ones are filled with the container's default values),
but there is **no `deny_unknown_fields`**—a misspelled key name (`ui_styel`) will be **silently ignored**,
and after loading it is the default value, which looks like "the setting was not saved". When changing key names, change the frontend in the same batch.
- ⚠️ Today's usage of `autosave_seconds` / `confirm_unsaved`: `confirm_unsaved` is
read by `ui/useDocuments.ts::closeDoc`; `autosave_seconds`, since 2026-09-25, is
read by `ui/useAutosave.ts` (the tier for N seconds after stopping typing; writing to disk still goes through `saveDoc`).

### Read/write (all in `mod.rs`)

```rust
pub fn load() -> Result<Self>
pub fn load_from(path: &Path) -> Result<Self>
pub fn save(&self) -> Result<()>
pub fn save_to(&self, path: &Path) -> Result<()>
```

| Function | Behavior |
|---|---|
| `load()` | Get `paths::settings_file()` then hand it to `load_from` |
| `load_from(path)` | File **does not exist** (`ErrorKind::NotFound`) → `Ok(Self::default())`, **not an error** (this is the case on first startup). Exists but cannot be parsed → `Err(Config("解析 {path} 失败：{e}"))`—silently falling back to defaults would make people think the settings were swallowed. Other IO errors on read → `Err(Read{…})` |
| `save()` | Get `paths::settings_file()` then hand it to `save_to` |
| `save_to(path)` | First `ensure_dir(parent)`, `toml::to_string_pretty` (failure → `Config("序列化设置失败：{e}")`), then `std::fs::write` (failure → `Write{…}`) |

`load_from` / `save_to` take `&Path` so they can be tested—only the `load` / `save` layer touches XDG.

### Tests (10, all in `mod.rs`)

The other seven files come with 25 of their own (`markdown.rs` / `appearance.rs` 5 each, `image.rs` **4**,
`files.rs` / `editor.rs` / `general.rs` 3 each, `export.rs` 2), totaling **35** (2026-09-25
when the toolbar was changed to three tiers, `appearance.rs` grew from 3 to 5; on 2026-09-26, in the illustration batch, `image.rs` grew from 2 to 4).
Those test cases watch each table's **own**
default values and persistence shape (the round-trip tests of `mod.rs` do not cover the inside of the tables), as well as three kinds of "this item **must not appear**":
`image.rs` must not have uploads and keys (⚠️ **on 2026-09-26 the second batch changed the name of this one and what it tests**: it was originally called `没有上传服务这一项`, when uploads indeed were not done; now uploads are done and the settings are in another file, so it watches "**the group with tokens must not appear in `settings.toml`**". ⚠️ When changing it, do not just change the name and change what it tests back), `export.rs` must not have Pandoc (⚠️ what it guards is **not storing paths**, the standard changed on 2026-09-25, rationale see the `settings/export.rs` file header), `general.rs` must not have telemetry and servers.
To change which table, look at the `mod tests` at the end of that file.

| Test name | What it pins down |
|---|---|
| `默认设置能往返序列化` | After `save_to` → `load_from`, `ui_style`/`ui_mode` are preserved, and **fields not explicitly set** (`content_width`) return to the default 760, `limit_text_width` returns to `false` |
| `文件不存在时回默认而不是报错` | `load_from` returns `Ok` for a nonexistent path, `ui_style == Auto` |
| `枚举落盘用_kebab_风格` | The serialized text contains `ui_style = "macos"` (not `"Macos"`). Note: **the storage format is the interface** |
| `physics_默认是关的且能往返` | The default value is `false`; after setting `true` it can be persisted and read back. ⚠️ What it watches is the default value: if on, `\div` would be replaced by the divergence operator, and the meaning of existing formulas in the user's documents would change |
| ~~`编辑模式也走_kebab_而且默认是所见即所得`~~ | **Deleted on 2026-10-07 along with the `ViewMode` enum** (the mode is no longer persisted; the three things this test pinned—the enum default value, the persisted text, and the fallback for old files—no longer have an object). ⚠️ The kind of risk it watched **has not disappeared**, it has just moved to the frontend: the current equivalent is the `useState<ViewMode>("wysiwyg")` entry `src/ui/useFileKindMode.ts` (the standard is written in the `docs/06` §5.37 paragraph: **any instance starts in WYSIWYG**; to enter source mode you can only switch on the spot, and restarting returns to it); the leftover `view_mode` line in old settings files is **incidentally** pinned by the `老设置文件里没有那七张表时全是默认值` entry |
| `七页设置能整份往返` | Pick one item from each of the seven tables, change it to a **non-default** value, then save and read it back, comparing item by item. A test that changes only one field would miss errors like "some table was never serialized at all" |
| `标量写在表前面否则_toml_会拒收` | ⚠️ **The gatekeeper of struct field order**: TOML requires scalars first and tables after; moving a table before `ui_style` will make `save()` report `values must be emitted before tables` **at the moment of writing to disk**, while `load()` can still read it—a defect that only blows up on the save path, so let it blow up in the test |
| `老设置文件里没有那七张表时全是默认值` | ⚠️ **The most important one in the whole split**: settings persisted before 2026-09-24 have only those ten top-level keys; when the new version reads them, all ten must be **recognized as-is**, and the seven new tables all take defaults (`strict_markdown` / `enable_physics` being silently turned off is exactly what this is meant to prevent), rather than "parse failure → fall back to defaults → the user's preferences are gone" |

---

## `src-tauri/src/document/mod.rs` (780 lines)

Document model and document repository, the most core file in this repository.

### The "why" points of the file header

- **The editor is in the frontend (ProseMirror/Milkdown), and the frontend is the source of truth for text.** This module holds a
**mirror** (`Document::text`), pushed over by the frontend after changes (`nota_doc_sync`); when saving, the mirror is written directly to disk.
- Why not put the source of truth in the backend like Folio: Folio's editing area is a WebKit view + C host, and both sides need to
operate on the same tree, so it chose the host as the source of truth and JS only renders. Nota is the opposite—the editor's undo stack, selection,
and IME composition state all live in ProseMirror; moving the source of truth back to Rust would mean copying these states and guaranteeing synchronization, which is not worth the cost.
- **Cost and countermeasures**: The mirror may lag briefly. Two countermeasures—① after frontend changes, **debounce 300ms** before pushing once;
② any action that "needs to read the document" (saving, plugin reading the document, export) **first forces a synchronization**.

Write operations have **whole-document replacement** semantics (`sync` receives the full text).

📌 **2026-10-04 (Item 14)**: Two fine-grained read/write openings were added, but **neither is "giving a plugin an offset"**—
measurements prove that Markdown character offsets do not exist at block boundaries (the table in `docs/05` §5.2b):

- **Read**: The editor reports **the text segment selected by the user** (`nota_doc_cursor` → `Document::选区`),
and the plugin asks `nota.document.get_selection()`;
- **Write**: The plugin submits an **intent** (`nota.document.insert_at_cursor`) → the host sends
`nota:document-edit` → **the editor commits a real transaction**. The host **does not touch the mirror**—it cannot assemble the correct result.

⚠️ The heading family (`derive_title` / `front_matter_title` / `first_heading` / `strip_atx`)
**was split out on 2026-10-04 into `src-tauri/src/document/title.rs`** (this file had exceeded 800 lines at that time).
A line `pub use title::derive_title;` was left in `mod.rs`, so `crate::document::derive_title`
this path has not changed. The criterion for splitting was **that there is a seam there**: that family is plain text in, heading out, does not understand `DocId`,
does not acquire locks, and does not touch the disk.

### `pub struct DocId(pub u64)`

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct DocId(pub u64);
```

Document handle. Unique within the process, monotonically increasing, **not reused** (`alloc_id()` only increments and never decrements, and `close` does not roll back the counter either).
The tuple field is `pub`, so `id.0` is used everywhere. Serialized as a bare number, frontend `type DocId = number`.

### `pub struct Document`

| Field | Type | Meaning |
|---|---|---|
| `id` | `DocId` | |
| `path` | `Option<PathBuf>` | **A new document that has never been saved to disk is `None`** |
| `title` | `String` | Title, taken from `derive_title()`; a new document is "Untitled N" |
| `text` | `String` | Text mirror |
| `dirty` | `bool` | Whether there are changes relative to the last save to disk |
| `revision` | `u64` | Increments on every `sync` / `save`. Plugins and the frontend use it to determine "is what I got stale?" |
| `untitled_index` | `u64` | The "Untitled" sequence number for this document. ⚠️ `#[serde(skip)]`, **fixed at creation time**—the sequence number cannot be computed on the fly; body headings appear and disappear as you type, and computing on the fly would make several documents all called "Untitled 0" (BUG-9) |
| `clean_text` | `String` | The "clean copy" used to compare against `text` to derive `dirty`. ⚠️ `#[serde(skip)]`. **`dirty` is not "a sync has occurred"**: when the editor loads a file it normalizes it (trailing segments/blank lines/marker notation); that is changed by the editor, not by the user (BUG-12) |
| `选区` | `Option<选区快照>` | **The selection reported by the editor** (added 2026-10-04, Item 14). ⚠️ `#[serde(skip)]`, **not document content**: does not enter `dirty`, does not enter `revision`, and is not saved to disk. ⚠️ What is stored inside is **not an offset**, but **the selected text segment** (reason see above) |

### `impl Document`

| Signature | Behavior |
|---|---|
| `pub fn is_untitled(&self) -> bool` | `self.path.is_none()`. ⚠️ **Defined but has no callers** |
| `pub fn path_string(&self) -> Option<String>` | The string form of the path. ⚠️ This uses `p.to_str()` and **not** `paths::path_to_string`, so non-UTF-8 paths silently become `None` (rather than erroring like `path_to_string`); the effect the caller gets is "this document has no path" |

### `derive_title()` —— ⚠️ **as of 2026-10-04 lives in `document/title.rs`**

`pub use title::derive_title;` keeps this path valid as before, and the function body is unchanged word for word.
**Its description and those three private helpers (`front_matter_title` / `first_heading` / `strip_atx`)
along with the criteria for "what counts as a heading" have all been moved to the `src-tauri/src/document/title.rs` section** —
this file is shorter than before; that is how the gap was opened.
⚠️ **Known defect: `untitled_index` passes `0` on the write path.**
When `sync()` / `reload()` / `save()` / `open()` call `derive_title`, the third argument is hardcoded as `0`
(only `create_untitled` uses the real counter). Consequence: for a document that has **never been saved to disk**, as long as its body
has neither front matter `title:` nor a `#` heading, `sync` will change its title from "Untitled 1"
to "Untitled 0", which is visible in the tab bar. Tests do not cover this (`同步相同内容不动_revision` only asserts
`revision` and `dirty`). To fix it, `DocumentStore::sync` must store
the sequence number in `derive_title(&doc.text, doc.path.as_deref(), <该文档本来的 untitled 序号>)`
into `Document`.

### `pub struct DocumentStore`

```rust
#[derive(Debug, Default)]
pub struct DocumentStore {
    docs: Vec<Document>,
    active: Option<DocId>,
    next_id: u64,
    untitled_count: u64,
    /// 严格模式（`Settings::strict_markdown` 的镜像）。
    strict_markdown: bool,
}
```

The set of open documents. All fields are private and can only be modified through the methods below.
⚠️ `new()` takes **one parameter** (the heading mode), and is not an alias of `Self::default()` — see the table below for the reason.

| Method | Signature | Behavior / Failure |
|---|---|---|
| `new` | `pub fn new(strict_markdown: bool) -> Self` | Empty repository; **the heading mode is fixed at repository creation time**. ⚠️ It is a parameter rather than "create first, then call `set_strict_markdown`", because the latter can be forgotten and forgetting it raises no error (this is exactly what was fixed on 2026-09-24: the constructor that would pass it was never called, see the paragraph at the top of `state.rs`). Tests that do not care about the mode explicitly write `LAX` |
| `alloc_id` (private) | `fn alloc_id(&mut self) -> DocId` | Returns after `next_id += 1`. **Not reused** |
| `create_untitled` | `pub fn create_untitled(&mut self) -> DocId` | `untitled_count += 1`; creates a document with `path: None`, `text: ""`, title `未命名 {n}`, `dirty: false`, `revision: 0`, **pushes it into the list and sets it as active** |
| `open` | `pub fn open(&mut self, path: &Path) -> Result<DocId>` | If a document with the **same path** already exists, **reuse that one** (switch the active document to it, without changing content or re-reading from disk). Otherwise `read_to_string` (failure → `Read{path, source}`); the title goes through `derive_title(&text, Some(path), 0)`, `dirty: false`, `revision: 0` |
| `reload` | `pub fn reload(&mut self, id: DocId) -> Result<()>` | Re-read from disk, reset `title` / `text` / `dirty = false`, `revision += 1`. ⚠️ **When the document has no path, it reports `NoActiveDocument` ("no active document"), which is inaccurate** — the real reason is "this document has never been saved to disk". If `id` is not found, it likewise reports `NoActiveDocument` |
| `sync` | `pub fn sync(&mut self, id: DocId, text: String) -> Result<u64>` | New text pushed from the frontend. **If the content is identical, return the current `revision` directly without incrementing** (plugins use revision to determine newness; incrementing when nothing changed would make plugins think there is something new). If different, write `text`, `dirty = true`, `revision += 1`, and recompute `title`. If `id` is not found → `NoActiveDocument` |
| `save` | `pub fn save(&mut self, id: DocId, path_override: Option<PathBuf>) -> Result<PathBuf>` | Write to disk and return the final path. If `path_override` is given, it is "Save As" (**change `doc.path` first, then write**, so if the write fails the path has already been changed ⚠️). If not given and `doc.path` is `None` → `Err(other("这份文档还没有路径，请用「另存为」"))`. Before writing, `ensure_dir(parent)`; on write failure → `Write{path}`. On success, `dirty = false`, recompute `title`, `revision += 1` |
| `close` | `pub fn close(&mut self, id: DocId) -> ()` | Remove from the list. If the closed document is the active one, the active document switches to **the last one in the list** (or `None` if there is none) ⚠️ This **does not check `dirty`**, nor does it ask the user — that is the frontend's job |
| `get` | `pub fn get(&self, id: DocId) -> Option<&Document>` | Find by id |
| `get_mut` | `pub fn get_mut(&mut self, id: DocId) -> Option<&mut Document>` | Same as above, mutable |
| `active` | `pub fn active(&self) -> Option<&Document>` | The active document (if the `DocId` pointed to by `active` has been deleted, then `None`) |
| `active_id` | `pub fn active_id(&self) -> Option<DocId>` | The id of the active document. **The plugin side relies entirely on it** |
| `set_active` | `pub fn set_active(&mut self, id: DocId) -> Result<()>` | If the id does not exist → `Err(other(format!("没有这份文档：{id:?}")))`. ⚠️ Note that the message says `{id:?}` (Debug, which prints `DocId(3)`), whereas the same meaning in `commands::document.rs` is written as `{}` + `id.0` (which prints `3`). The two are inconsistent; this is a minor message-level flaw |
| `list` | `pub fn list(&self) -> &[Document]` | All documents, **in creation/opening order** (the order of `Vec` = the tab bar order) |
| `set_strict_markdown` | `pub fn set_strict_markdown(&mut self, strict: bool)` | Toggle it on/off, **and immediately recompute the titles of all open documents** (titles are guessed from the body, and the two modes see it differently). If the value is unchanged, return early. ⚠️ Afterwards only `commands::settings::nota_settings_set` calls it |
| `has_unsaved` | `pub fn has_unsaved(&self) -> bool` | If any `dirty`, then `true` |
| `记选区` | `pub fn 记选区(&mut self, id: DocId, 选区: 选区快照) -> Result<()>` | **Writes only the single field `doc.选区`** (added 2026-10-04, item 14). ⚠️ **Does not touch `text` / `revision` / `dirty` / disk** — the selection is UI state, not document content. If `id` is not found → `NoActiveDocument` (⚠️ the message is "no active document", while the real reason is "this document has already been closed", same as the `reload` entry) |

### Tests (20)

| Test name | What it pins down |
|---|---|
| `标题优先取_front_matter` | The front matter's `title:` overrides the `#` heading in the body |
| `没有_front_matter_时取第一个标题` | Takes the first ATX heading, and **the trailing `##` must be stripped** (`## 小节标题 ##` → `小节标题`) |
| `代码块里的井号不算标题` | `# 这是注释不是标题` inside a fenced code block does not count; the `# 真标题` outside the block is taken |
| `井号后没空格严格模式不算标题` | ⚠️ A single case **asserted once under each of the two modes**: under strict mode `#标签` → falls back to `未命名 7`; under lenient (default) mode it is a heading. Same text, two conclusions |
| `井号后有空格两种模式都算标题` | The **intersection** of the two modes: `# 你好` is a heading under both |
| `建仓时就把标题口径定下来` | ⚠️ **The regression lock for that real defect on 2026-09-24**: in the repository created by `DocumentStore::new(STRICT)`, `#标签` is not the title, whereas the one created by `new(LAX)` is. It pins down that **the constructor parameter really takes effect**—"the setting at startup cannot reach the document repository" is exactly what slipped through here |
| `切换严格模式会重算标题` | After changing the switch, the titles of already-open documents must be recomputed **on the spot** (the names on the tabs cannot wait for the next `sync`) |
| `取不到就回退到文件名或未命名` | When a path exists, take the stem (`/tmp/我的文档.md` → `我的文档`); when there is no path, `未命名 3` |
| `同步相同内容不动_revision` | `sync` with the same content returns the original `revision`; with different content, `+1` and `dirty` is true |
| `同一路径只打开一份` | Calling `open` twice with the same path yields the same `DocId`, and the list length is 1 |
| `存盘后_dirty_归零且另外存能改路径` | After Save As, `has_unsaved()` is false, the on-disk content equals the mirror, and `doc.path` becomes the new path |
| `没路径又没另存要报错` | `save(id, None)` returns `Err` for an unsaved document |
| `挪过之后路径与标题跟着换而改动不动` | `移到()` only touches `path` / `title` / `revision`—renaming should not make unsaved changes disappear |
| `挪失败时文档还指着老路径` | When the on-disk step fails, **not a single character** in the records is changed (move on disk first, then update the records only after success) |
| `没存过盘的文档挪不了` | When `path` is `None`, `移到()` reports an error |
| `未命名序号不会被打字抹掉` | Regression lock for BUG-9: typing makes the title appear and then disappear, but the sequence number remains the one from creation |
| `装载时的规范化不算用户改动` | Regression lock for BUG-12: `settle` is written into `clean_text`, so that subsequent `sync` does not mistake the editor's normalization for a user change |
| `未命名文档空的不脏` | For a newly created document, `dirty` is false |
| `记选区不碰版本也不碰脏标记` | **Added 2026-10-04 (item 14)**: `选区` is initially `None`; after writing into it, none of `revision` / `dirty` / `text` changes; an empty selection can overwrite a non-empty selection; an unrecognized `DocId` reports an error |
| `选中原子时文本为空但选区不空` | Pin down why the `empty` field is indispensable (when an image/formula is selected, `text` is an empty string while `选区` is not empty), and that **the hand-written `Default` gives `empty: true`**—the derived one reads as "an empty piece of text is selected", which is misleading |

⚠️ The tests use a temporary directory with a fixed name (`temp_dir()/nota-docstore-*`), and **`remove_dir_all` first at the beginning**.
Therefore, these tests in the same crate cannot run concurrently against the same copy, but their names differ, so they do not interfere with each other.

---

## `src-tauri/src/document/title.rs` (114 lines)

**Where the title comes from** (split out from `document/mod.rs` on 2026-10-04, in the batch for item 14).

The basis for the split is that **there is a seam here**: the entire file does only one thing—**plain text in, title out**.
It does not know `DocId`, does not touch `DocumentStore`, does not acquire locks, and does not touch the disk, so anyone can call it,
and tests do not need to create a repository first. The trigger for the split was `mod.rs` exceeding 800 lines (`docs/09` §4).
⚠️ After moving it over, **not a single character was changed**.

### `pub fn derive_title(text: &str, path: Option<&Path>, untitled_index: u64, strict: bool) -> String`

Guess the title from the body, in order:

1. `title:` in the YAML front matter
2. The first ATX heading (`# ` ~ `###### `)
3. The stem of the file name
4. `format!("未命名 {untitled_index}")`

⚠️ The last parameter `strict` is **strict mode** (`Settings::strict_markdown`): it only affects item 2
which lines are recognized—in strict mode there **must** be a space after the hash marks; in lenient mode (the default), `#标题` also counts.

### Three private helpers

| Private function | Behavior |
|---|---|
| `fn front_matter_title(text: &str) -> Option<String>` | The front matter must be **at the very beginning of the file**, with the first line being `---`, and ends at the next `---` or `...` (consistent with Jekyll's front matter convention). The value after `title:` has `trim` strip `"` or `'` from both sides; an empty value is treated as not found, and **scanning continues downward** (it will not give up because of an empty `title:`) |
| `fn first_heading(text: &str, strict: bool) -> Option<String>` | The first ATX heading. Skip fenced code blocks (` ``` ` / `~~~` 切换 `in_fence`）里的 `#`—that is most likely a shell comment |
| `fn strip_atx(line: &str, strict: bool) -> Option<&str>` | If it is an ATX heading, return the text (removing `#` and an optional trailing `#`). ⚠️ **Strict and lenient differ by only one statement**: `#foo` is not recognized in strict mode but is recognized in lenient mode (lenient is the **default**). ⚠️ It **only reads and never writes**: even if recognized as a heading, **not a single character of the body is changed**, and saving writes back `#foo`. Note that it takes the number of `#` at the **start of the line**; beyond `1..=6` it returns `None` |

⚠️ **The two criteria `front_matter_title` / `strip_atx` are isomorphic to the frontend** (`src/editor/atx.ts`
is the frontend copy): **both sides must be changed together**—if the criteria diverge, the consequence is that "the name on the tab" and "the title seen in the editor"
do not match. ⚠️ The frontend also has an **isomorphic lenient title display** (`src/editor/lax-heading.ts`).

---

## `src-tauri/src/commands/mod.rs` (28 lines)

There are only **nineteen** `pub mod` declarations (`diff` / `document` / `export` / `focus` / `image` /
`image_upload` / `menu` / `pandoc` / `path_kind` / `plugin` / `session` / `settings` /
`table_width` / `theme` / `ui_style` / `watch` / `webview` / `window` / `workspace`；
⚠️ **Counted live on the evening of 2026-09-27, the tenth pass**; previously it said "eight" while it had actually long been fifteen—elsewhere earlier the same day
it had already been changed to "fifteen", but this place was missed; ⚠️ **this cell and the "total number of commands" above are two separate accounts**: what is counted here is
**the number of modules**, so do not compare it with the 75 commands), plus a note on the division of labor: **this layer has only three responsibilities**
—acquire locks, call the lower layer, and turn errors into plain language. **Business logic must not be written here**, and command functions should be short enough to read at a glance.
Naming convention: commands always use the `nota_` prefix (it is not decoration; it makes it easy to tell at a glance in frontend code which ones are cross-process calls).

No functions, no tests.

---

## `src-tauri/src/commands/document.rs` (360 lines)

`nota_doc_*` has **fifteen** commands (⚠️ **counted live on 2026-10-04**: fourteen → fifteen, with the newly added `nota_doc_cursor`
—the editor reports the **selection**. ⚠️ It **changes nothing**: it does not touch `text` / `revision` / `dirty`,
and only records "which piece of text the user is currently selecting" into `Document::选区` (`docs/03` §4.2). The previous tenth pass was
twelve → fourteen (`nota_doc_rename` / `nota_doc_move`); the ninth pass changed "eleven" to "twelve",
and the extra one was `nota_doc_disk_text`, used for the "View Changes" of the external-change notification bar. The line count in this section's heading was aligned in the same batch
(143 → 212 → 337 → **360**; those two renames/moves plus their helpers and test cases are the 212 → 337 segment;
the batch for 14 added only one more `nota_doc_cursor`). **Each one is "lock `documents` → call `DocumentStore` → return"**,
and no function exceeds 10 lines (⚠️ the exception is those two renames/moves: each of them also carries a latter half that "carries the three records along",
see below).
⚠️ Among them, `nota_doc_sync` / `nota_doc_settle`, **after releasing the `documents` lock**, still need to
call `devserver::refresh` once (rewriting the preview entry that is currently watching this document)—
the two locks **do not overlap**, so the lock order is not violated (`docs/01` §②).

| Signature | Behavior / Failure |
|---|---|
| `pub fn nota_doc_new(state: State<'_, AppState>) -> Result<DocId>` | `documents.lock()` → `create_untitled()`. Does not fail |
| `pub fn nota_doc_open(state: State<'_, AppState>, path: String) -> Result<DocId>` | `docs.open(&PathBuf::from(path))`. **Reuse if already open** (do not open a duplicate tab) and switch the active tab to it. Path does not exist/unreadable → `Read{…}` |
| `pub fn nota_doc_sync(state: State<'_, AppState>, id: DocId, text: String) -> Result<u64>` | The frontend pushes text and returns the new `revision`. The frontend calls it once with a **300ms debounce**, and it is forcibly called again before saving/plugin document reads |
| `pub fn nota_doc_settle(state: State<'_, AppState>, id: DocId, text: String) -> Result<u64>` | **The last step of the loading flow**: the editor hands back the text after `setMarkdown` as-is to claim it—"this text is the current clean text". ⚠️ The only difference from `sync` is one thing: **it also clears `dirty`**. The reason it exists is BUG-12 (opening a file shows it as modified). ⚠️ There is only one call site, `EditorPane`, and it **must be after `handle.focus()`**—`focus()` itself dispatches a transaction, and that transaction may change the text |
| `pub fn nota_doc_save(state: State<'_, AppState>, id: DocId, path: Option<String>) -> Result<String>` | If `path` is given, it is "Save As". Returns the string of the final on-disk path (through `paths::path_to_string`; a non-UTF-8 path reports an error here). Unsaved and no `path` given → `other("这份文档还没有路径，请用「另存为」")` |
| `pub fn nota_doc_close(state: State<'_, AppState>, id: DocId) -> Result<()>` | **Does not ask about unsaved changes**—that is the frontend's job (only it knows what the user clicked). Always `Ok` |
| `pub fn nota_doc_delete(state: State<'_, AppState>, id: DocId) -> Result<()>` | Delete a saved document: delete the disk file first, and only after success close the tab and clear the recent record; an unsaved document has no path, so the caller should use `close`. On failure, neither the file nor the tab is touched |
| `pub fn nota_doc_set_active(state: State<'_, AppState>, id: DocId) -> Result<()>` | Passes through the error from `DocumentStore::set_active` |
| `pub fn nota_doc_get(state: State<'_, AppState>, id: DocId) -> Result<Document>` | Returns a **clone**. Not found → `other(format!("没有这份文档：{}", id.0))` |
| `pub fn nota_doc_list(state: State<'_, AppState>) -> Result<Vec<Document>>` | `docs.list().to_vec()`, **a full clone**. ⚠️ The **full text** of every document is in it; when documents are large or there are many tabs, the payload of this command will be large; the frontend pulls the full set every time `refreshDocs()` |
| `pub fn nota_doc_reload(state: State<'_, AppState>, id: DocId) -> Result<Document>` | After `reload(id)?`, `get(id)` returns a clone. ⚠️ When the document has no path, `reload` reports `NoActiveDocument` (the message is inaccurate, see `document/mod.rs`) |
| `pub fn nota_doc_rename(state: State<'_, AppState>, id: DocId, name: String) -> Result<String>` | **Rename** (2026-09-27, `docs/10` §1 "File rename / move"): move this document to another name **in the same directory**, and return the new on-disk path. ⚠️ **It takes "the name segment", not the whole path**—see the section below for the reason |
| `pub fn nota_doc_move(state: State<'_, AppState>, id: DocId, dir: String) -> Result<String>` | **Move**: move it into another directory, **with the file name unchanged** (the name segment is taken by the host from its own copy of the path). Returns the new path |
| `pub fn nota_doc_has_unsaved(state: State<'_, AppState>) -> Result<bool>` | Before exit, the frontend uses it to decide whether to show a dialog. ⚠️ **The frontend has no caller today** |

### Rename / move: why it takes "name" and "directory" instead of the whole path

The shape of the two commands is forced by a **concrete bad outcome** (not a style issue):

- The `doc.path` held by the frontend is **lossy** (`paths::path_to_string()`; non-UTF-8 directory names become
`?`). If the interface accepted a whole new path, the frontend would have to assemble one from "the lossy directory + the new name" —
a directory name like `/home/u/笔记/x.md` would be assembled into **a different directory** starting with `?`, so
"rename" becomes "move the file into a newly created directory", while the message the user sees is still "renamed".
Therefore **the rest of the path is always assembled by the host from the copy it keeps**.
- A name containing `/` means "move elsewhere"; that is handled by `nota_doc_move` (via the directory picker).
Blocked in `干净的文件名()` (reject empty, reject `/'`\\', reject `.`/`..`, **no extension check**:
opening is decided by content; there is no rule anywhere in the repo that "Nota only recognizes `.md`").

The two commands share a common latter half, `挪过去()`, which does three things in this order:
**① First move the file on disk** (`DocumentStore::移到`; if the move fails nothing changes, `path`/`revision` stay untouched);
**② Change the path recorded in the document** (changing the path **only touches** `path`/`title`/`revision`, and never touches `text`/`clean_text`/`dirty`
— the document repo's dirty criterion is `dirty = text != clean_text`; clearing it means "the user's unsaved changes vanish into thin air");
**③ Carry the three ledgers along**. Each of the three ledgers is handled differently; this is the place most easily changed incorrectly:

| Ledger | Who moves it | On failure |
|---|---|---|
| **"Recent files" and its scroll position** | `session::改最近(老, 新)` | **Do not `?`**, only log |
| **Table column widths** | `table_width::改路径(老, 新)` | **Do not `?`**, only log |
| **External-change watch baseline** | **Not moved here** — after refreshing the list, the frontend **re-reports** which documents are currently open, and that time it reads the baseline from disk using the new path | — |

⚠️ Why the first two are not `?`: their failure only means "one fewer entry in the list / column widths fall back to auto", and should not make an
**already successful rename** look like it failed — that kind of failure would tempt the user to click again, and the second time would report
"the name already exists" (the file really has already been moved).
⚠️ **Deliberately not touching the watch ledger** is the most counterintuitive rule: this document may carry **unsaved changes**,
and manually `记下` here would amount to treating the in-memory copy as the baseline; the next external-change check would compare against the old on-disk content,
and thus **report a false "the file was changed by another program"** (for the `watch.rs` criterion see `docs/01`).

The actual move implementation (including cross-device fallback, never overwrite) is in `src-tauri/src/file_move.rs`; the per-file table above in this section
has its row.

### Tests

⚠️ `commands/document.rs` itself still has **no tests** (the command layer is so thin it only forwards), but the three places the two new commands
depend on **all have them**: `file_move.rs` has 12, `document/mod.rs` adds 3, `session.rs` adds 2
(see their respective sections).

---

## `src-tauri/src/commands/workspace.rs` (640 lines)

Commands related to the workspace (the opened folder). The file header explains a non-obvious property: **the workspace is not just UI state;
it is also the fence for `nota.fs` and `nota.git`** — the range of files plugins can touch and the directories where git can run are both determined by it.
Therefore setting the workspace goes through a **normalized absolute path**, not the string the user clicked in, which may contain `..`.

### `pub struct TreeNode`

```rust
#[derive(Debug, Clone, Serialize)]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Option<Vec<TreeNode>>,
}
```

| Field | Meaning |
|---|---|
| `name` | Display name (file name) |
| `path` | Path **relative to the workspace root**, separated by `/`. Relative rather than absolute: when the frontend passes the whole tree around it need not carry machine information, and plugins can pass it directly to `nota.fs.read` (that API only accepts relative paths) |
| `is_dir` | Whether it is a directory |
| `children` | **Only present for directories**; for files it is `None`; a directory is also `None` when `depth` is exhausted |

### Commands

| Signature | Behavior / failure |
|---|---|
| `pub fn nota_workspace_open(state: State<'_, AppState>, path: String) -> Result<String>` | `PathBuf::from(path).canonicalize()` (failure → `Read{path, source}`) → if not a directory then `Err(other("{path} 不是文件夹"))` → write into `state.workspace` → return the normalized absolute path string |
| `pub fn nota_workspace_close(state: State<'_, AppState>) -> Result<()>` | Set `None`. **Only clears the fence, does not close documents** — the user's open tabs remain. Never `Ok` |
| `pub fn nota_workspace_get(state: State<'_, AppState>) -> Result<Option<String>>` | Return the string if present (`path_to_string`; non-UTF-8 errors), otherwise `Ok(None)` |
| `pub fn nota_workspace_tree(state: State<'_, AppState>, sub_path: Option<String>, depth: Option<u32>, opts: Option<TreeOptions>) -> Result<Vec<TreeNode>>` | See below |

The flow of `nota_workspace_tree`:

1. No workspace open → `Err(other("没有打开工作区"))`
2. **The subpath must also pass through the fence** — `sub_path` comes from the frontend and cannot be assumed clean.
If `sub_path` is present, call `crate::lua::api::fs::resolve_in(&root, &sub)` (**reusing the plugin sandbox's adjudication**);
otherwise use `root` itself
3. Not a directory → `Err(other("{base} 不是文件夹"))`
4. `base.strip_prefix(&root)` yields the relative path (`unwrap_or_default()`, i.e. an empty path when base is at the root)
5. Resolve the criteria: `口径解析(opts, &设.files)` — **per-cell fallback** (a cell given `opts` follows `opts`,
a cell not given follows the `[files]` table). ⚠️ Release the lock right after resolving; the directory-reading part **does not hold the settings lock** (it may recurse several levels below,
touching thousands of files; there is no need to hold any lock over disk IO)
6. `read_dir_sorted(&base, &base_rel, depth.unwrap_or(1), 口径)`

### `pub struct TreeOptions` (added 2026-09-28)

```rust
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TreeOptions {
    pub sort: Option<TreeSort>,
    pub filter: Option<FileFilter>,
    pub show_hidden: Option<bool>,
}
```

⚠️ **Why the criteria must be passed in from the frontend instead of letting the host read the settings itself**: the settings page path is "change memory first,
then write to disk" (`ui/settings/panes/props.tsx::paneWriter`), so timing-wise the backend may still hold the old value — if the user
switches the dropdown to "by modification time" and the immediately following request reads the old settings held by the backend, the tree **does not change**.
This "flipped it but nothing happened, then it fixes itself after a while" is one of the hardest bugs to report. Passing the current criteria **along with the request
from the frontend** eliminates this time gap (the same paragraph is written at the top of `src/ui/tree-options.ts`).

⚠️ **The fields are camelCase** (`showHidden`): Tauri only converts **the command's own** parameter names from camelCase
to snake_case; **field names inside structs are used by serde as-is**. If written as `show_hidden`, the frontend sending
`showHidden` would be ignored as an unknown field, and the symptom is exactly "flipping the show-hidden-files switch does nothing".

⚠️ **[`TreeOptions`] and [`树口径`] are two types**, and this is deliberate: the former is the "coming over the wire, cells may be missing"
shape, the latter is the "used for work, always complete" shape. If merged into one, every check in `read_dir_sorted` would have to
write a `unwrap_or`, and the symptom of missing one is that path **silently using the wrong tier**.

### `fn 口径解析(opts: Option<TreeOptions>, 设: &Files) -> 树口径` (private, pure function)

Per-cell fallback: `opts.as_ref().and_then(|o| o.sort).unwrap_or(设.tree_sort)`, and likewise for the other two cells.
⚠️ **Touches no state, touches no disk**, so tests can feed it directly (the `口径逐格回落` case).

`depth` is the recursion depth limit; the frontend requests in segments according to the sidebar's expansion state (1 level first, then that branch when a directory is expanded).
**Do not pull the whole tree at once** — for large repos (tens of thousands of files) that would freeze the UI.
⚠️ The frontend **always requests only `depth = 1`** (only actually used since 2026-09-24): directory nodes **can be expanded**
(`ui/Sidebar.tsx`'s `FileTree.toggle`); on expansion it sends `depth = 1` again for **that subdirectory**,
caching the result in `Sidebar`'s local `kids` (not written back to App's tree). So the `depth > 1`
recursive branch **still has no caller** (the `sub_path` path is a path that must work, not recursion),
and its tests are its only users.

### `fn read_dir_sorted(dir: &Path, rel: &Path, depth: u32, 口径: 树口径) -> Result<Vec<TreeNode>>` (private)

Read one directory level, sort it, decide whether to recurse according to `depth`, and decide what to list and how to sort according to `口径`.

⚠️ **Before 2026-09-28 two rules here were hardcoded** (always skip dot-prefixed entries, list only markdown files),
while the two switches on the settings page ("show hidden files", "which files to show") had been sitting there since 2026-09-24 —
**flipping them did nothing**. They were wired up in the same batch; this is "paying off debt", not a new feature.

| Rule | Detail |
|---|---|
| Unreadable → **error** | `std::fs::read_dir(dir).map_err(...)?` — see the paragraph below (previously swallowed into an empty array) |
| Dot-prefixed | Skipped by default; listed only when `口径.show_hidden` is flipped on. ⚠️ `.git` and `node_modules` are **always skipped** (see below) |
| `node_modules` | Written **separately** from the dot-prefixed clause. Combined into `name.starts_with('.') || name == "node_modules"` it becomes "after turning on hidden files, node_modules also pops up" |
| Skip symlinks | `meta.file_type().is_symlink()` → **do not follow** (following could escape the workspace, or form a cycle and eat all memory). Uses `DirEntry::metadata()`, which does **not** follow symlinks, so this check is accurate. ⚠️ Side effect: a symlinked .md file **pointing inside the workspace** is also not listed |
| Metadata unavailable | `continue` |
| Directory | `TreeNode { is_dir: true, children: depth > 1 ? Some(read_dir_sorted(...)) : None }`. **Always listed** (the filter tier only governs files) |
| File | All listed when `口径.filter == All`; when `Supported` (default) only markdown is listed (`is_markdown(&name)`), `children: None` |
| Sorting | **Directories first, files after** (`dirs.into_iter().chain(files)`, same for all three tiers), each sorted among themselves. 🔹 `name` tier: case-insensitive, with the original name as tiebreaker when case matches (with mixed case, the case-sensitive results of `README.md` and `apple.md` look jumbled). 🔹 `modified` / `created` tiers: **newest first** (`b.时刻.cmp(&a.时刻)`), falling back to name when times cannot be compared |
| How `path` is assembled | Each component of `child_rel` is manually `join` with `/`, so it is a cross-platform stable relative path like `子目录/a.md` |

**⚠️ Why `.git` and `node_modules` are "always skipped" rather than following `show_hidden`**:

Users turn on hidden files to get at `.github` / `.env` / `.obsidian`, whereas `.git` contains thousands of
hashed names (`.git/objects/ab/cdef…`) — exposing them means this switch is **ruined**: flip it once, see a screen full of
`objects/`, and never touch it again. `node_modules` is the same, and moreover it is **not a hidden directory**,
so the dot-prefixed clause cannot block it (the `Show all` tier would spread it out entirely) — the help text on the settings page
(`FilesPane.tsx`: "a single node_modules can fill the tree") refers to it; since the text says so,
the code must actually skip it.

**⚠️ In the time tiers, "a directory is sorted by its own time"**, not "the newest one inside it": the latter would require recursing down,
and expanding one level would amount to reading the entire subtree. When "creation time" is unavailable, **fall back to modification time**
(`meta.created().ok().or_else(|| meta.modified().ok())`) — ext4 needs statx to have btime.
Fall back rather than "sort to the end": sorting to the end looks like "this batch of files does not participate in sorting", which looks like sorting is broken.

**⚠️ Times are used only at this layer**: they are **not sent to the frontend along with `TreeNode`**. The frontend cannot get the times, so it cannot sort
— the sorting logic exists only here (the same rule as `find.ts`'s "the matching logic exists only once").

### `fn is_markdown(name: &str) -> bool` (private)

### Why it returns `Result` (changed 2026-09-25)

⚠️ **Returning `Result` was changed on 2026-09-25**; it previously returned `Vec<TreeNode>` and swallowed
`read_dir`'s errors into an empty array (`let Ok(entries) = … else { return Vec::new() }`).
The consequence was that **"this folder has no permission" and "this folder is empty" looked exactly the same in the UI**
— a blank area after expanding. The frontend had actually long been prepared for that path (in `Sidebar.tsx`,
`loadDir(...).catch(e => setErrors(...))`), **but the backend never rejected, so that catch never ran once**.

⚠️ Only **the requested level** throws (directly `?` in `nota_workspace_tree`); subdirectories recursed into
still swallow (call site `unwrap_or_default()`) — one unreadable subdirectory should not make the whole tree that has already been read
fail along with it, and the frontend requests level by level on demand anyway, so when it reaches that level it will report as usual.

---

Suffix table: `.md` / `.markdown` / `.mdown` / `.mkd` / `.mdx` / `.txt`, **`to_lowercase()` first**
so both cases are recognized. It **must be consistent** with the suffix table claimed in `docs/03`.

### ⚠️ This is the **source of truth**; the frontend's copy is a duplicate of it (consolidated 2026-09-28)

This list was previously **written out in four places** (this function, the open dialog's filter, `ui/useFileDrop.ts`'s
`是_markdown`, and the broader `文本后缀` next to it), and they **were already inconsistent** — `.txt` counts as Markdown in this function
and on the dialog side, but **not** on the drag-and-drop side; the symptom is "the same `.txt` opened from the menu is one thing,
dragged in is another".

Now the frontend has only one copy (`src/editor/file-kind.ts`'s `MARKDOWN后缀`), **which treats this function as the source of truth**:
the first group of `tests/file-kind.test.ts` **reads this file's source** and compares the two lists entry by entry. ⚠️ This kind of error
**neither side's compiler says anything about**, so only a test that reads the source can watch it; changing this table requires changing that side in the same batch
(and vice versa). ⚠️ The save dialog's narrow criterion (only `md` / `markdown`) **is not part of this consolidation**;
it answers a different question ("save as what"), see the frontend leftover item in `docs/01-architecture.md`.

### Tests (9)

| Test name | What it pins down |
|---|---|
| `认领的_markdown_后缀` | `a.md`, `A.MD` (case), `b.markdown` are recognized; `c.rs`, `d.pd` are not. ⚠️ Note that `d.pd` tests "`.pd` is not in the table" — it also shows that this implementation is pure suffix matching, with no finer judgment |
| `文件树只列_markdown_并且目录在前` | Create `zeta/`, `.git/`, `a.md`, `b.png`, assert the result is `["zeta", "a.md"]` — directories first, only md kept, dot-prefixed skipped |
| `depth_为_1_时不给子节点` | With `depth = 1` the directory's `children` is `None`; with `depth = 2` there is 1 child node |
| `目录读不动时报错而不是给空数组` | Feed a **nonexistent** directory; it must be `Err` and the message must contain "读文件失败". ⚠️ Use a nonexistent directory rather than `chmod 000`: the latter's permission bits do not block when tests run as root, so that case would be flaky |
| `口径逐格回落` | The three pure-function cases: nothing given follows settings, only one cell given means the other two follow settings, **explicit `false` and "not given" are two different things** (the point of `Option<bool>` existing is this cell) |
| `按修改时间排时新的在前` | Name the files `a-老` / `b-新` so that **alphabetical order and time order are exactly opposite** — only when the two orderings give opposite answers does this test prove anything. ⚠️ Create the time difference with "write one, `sleep(20ms)`, write another", not with `File::set_modified` (that needs Rust 1.75, and filesystem precision varies) |
| `时间档里目录仍在文件前面` | A directory **older** than a file, which by time order should come later, but it must come first — the tree is read by indentation; if a directory goes after files, users will think that level has no subdirectories |
| `显示隐藏文件但_git_与_node_modules_永不出现` | Create `.env` / `.github/` / `.git/` / `node_modules/`: the default tier lists none; when **only hidden is flipped and the filter is still `Supported`**, `.env` is still not listed (the two switches are independent); when both are on, `.env` and `.github` appear, while `.git` and `node_modules` are **never present** |
| `过滤档_all_时列出非_markdown_文件` | Run the same directory under two tiers and compare: `Supported` gives only `a.md`, `All` gives `a.md` + `b.png`. ⚠️ If written as two separate assertions, "both tiers give the same result" (= not wired up at all) would still pass |

---

## `src-tauri/src/commands/settings.rs` (415 lines)

| Signature | Behavior / failure |
|---|---|
| `pub fn nota_settings_get(state: State<'_, AppState>) -> Result<Settings>` | Returns a **clone**. Cannot fail |
| `pub fn nota_settings_set(state: State<'_, AppState>, settings: Settings) -> Result<()>` | Replace the whole thing and persist to disk; on persist failure **roll back memory** |
| `pub fn nota_settings_problem(state: State<'_, AppState>) -> Option<String>` | Problems that occurred while reading settings at startup; on success it is `null`. ⚠️ It **has no "clear" command**: it describes the fact at the moment of startup; fix the file and restart once and it no longer appears |
| `pub fn nota_app_lang(state: State<'_, AppState>) -> AppLang` | **UI language** (added 2026-09-25). Returns `{setting, effective, available, entries, problems}`, see below. Catalog discovery failures are reported in `problems` instead of failing the whole command |
| `pub fn nota_settings_open_dir(app: tauri::AppHandle) -> Result<String>` | Open the settings directory in the system file manager (`paths::config_dir()`, usually `~/.config/nota`), returning which path was opened. ⚠️ **Why the "open" step is in the host**: for the frontend to take the path and call `plugin-opener`'s `openPath` it must pass Tauri's ACL, and that permission requires configuring a path scope (scope expands according to `$APPCONFIG`, which may not be the same directory as this repo's `paths.rs` XDG criterion) — BUG-27. The comment in the same file is the full version; the `commands/theme.rs` entry only writes a pointer back here |
| `pub fn nota_settings_reset(state: State<'_, AppState>) -> Result<Settings>` | Restore defaults and persist to disk, returning the new copy. ⚠️ It **shares the same write entry `落盘`** with `set` (see below) |
| `pub async fn nota_settings_export(app: AppHandle, request: ExportRequest) -> Result<ExportReport>` | Generate the optional extension package temp file on a blocking thread, then write `.nota-backup`; the temp file is cleaned up on success or failure |
| `pub async fn nota_settings_import(app: AppHandle, state: State<'_, AppState>, request: ImportRequest) -> Result<ImportReport>` | First stage and validate the backup content; the selected `.nota-plugin` goes through `PluginHost::install_2`; on extension install failure restore the original package, and on settings persist failure roll back both the settings file and this extension replacement |

### ⚠️ The fields of `nota_app_lang` each have their own use

| Field | Who uses it | What it is |
|---|---|---|
| `setting` | **Settings page** | The **raw value** of that cell in settings, possibly `auto`. ⚠️ Must not use `effective` for display — the user's chosen "Auto" would become "Chinese", making it look like the setting was changed |
| `effective` | All UI decisions | **The one computed at startup** (`AppState::app_lang`), not computed on the fly. ⚠️ During the period after the user changes settings but before restarting, the plugin still uses the old text, so this must report the old one |
| `available` | The dropdown on the settings page | Built-in `{tag, label, external: false}` entries followed by installed external `{tag, label, external: true}` packs. ⚠️ **Provided by the host** — the frontend must not maintain its own language list. Does not include "Auto"; that entry is added by the UI itself |
| `entries` | Frontend `t()` | The active external pack's source-to-translation map. Empty for built-in English and Chinese. The frontend registers this table before switching locale; missing keys fall back to English source text |
| `problems` | Settings diagnostics | Malformed or unsafe pack directories discovered during refresh. They are displayed inline and never become selectable entries |

### ⚠️ `set` and `reset` must share `落盘`

`落盘(state, next)` does three things, and the order is **load-bearing**:

1. `{ 锁 settings → 克隆 previous → 覆盖 → save() }` — **persist to disk first; on failure, revert the in-memory change**,
otherwise you get the hardest-to-explain state of "new in the UI, reverts on reopen".
⚠️ Those braces are not decoration: `documents` **comes before `settings`** in the lock order
(`plugins → documents → settings`), so step 2 must run **only after that lock is released**.
2. `documents.lock().set_strict_markdown(strict)` — when "strict mode" changes, **immediately recompute
the titles of already-open documents** (titles are guessed from the body, and the two modes disagree on "whether this line counts as a title").
Without recomputing, the user changes the setting, stares at the tab, and thinks the setting didn't take effect.
3. Return.

⚠️ **Writing each one separately will miss the lock-order section in step 2**, and missing half of it is a deadlock — so the file header makes
"both places must go through here" a hard rule.

The file header explains why it uses **whole-object replacement** rather than per-item patch: there are still few settings, and patch semantics ("fields not given are left alone"
or "fields not given are reset to default") would become a new, unnecessary cognitive burden. Once there are enough settings that changing one item in the frontend requires
passing a big blob, switch to per-item — by then there will be a real reason.

⚠️ **The frontend has no caller today** (`api.settings.set` is defined in `ipc.ts` but nobody calls it).
So today settings can only be changed by editing the file, and take effect only after a restart (except the `applyTheme` path, which reads what was pulled at startup
`settings`）。

No tests.

---

## `src-tauri/src/themes.rs` (349 lines)

**The backend half of document themes**: discover which themes exist, read out the CSS of a given theme.
⚠️ **Scoping (confining selectors under `.editor-pane`) is not in the backend**, it's in the frontend `src/styles/doc-theme.ts` —
the backend is only responsible for "handing over the text". The reason for this division is written at the top of that file: the transformation needs **the browser's CSS parser**,
and the backend doesn't have one.

⛔ **The file header states three things that must be read before changing anything**: the division-of-labor table for the three appearance axes, the copyright red line of "do not bundle external editor themes, but allow user import",
and the security boundary of `check_id`.

### `pub struct DocThemeInfo`

⚠️ The fields and `DocThemeInfo` of `src/bridge/ipc.ts` are **hand-copied in two places**; changing one side requires changing the other in the same batch.
Only three fields: `id` (key), `name` (**display name, may be Chinese**), `builtin` (whether it's one of the two built-in Adwaita variants).

⚠️ **`id` and `name` are two different things**: `id` is the filename minus `.css`, constrained by the shape of `check_id`,
**only ASCII alphanumerics and `-` `_`**; `name` is for humans. For the three built-ins the two differ
(`minimal` ↔ Minimal, `adwaita` ↔ Adwaita, `latex` ↔ LaTeX); for files users drop in themselves the two are the same.
The file header contains the rationale for the Chinese-filename trade-off.

### `pub fn discover() -> Vec<DocThemeInfo>`

**The three built-ins are ordered first, following the order of the `BUILTIN` table** (compiled into the binary via `include_str!`, so on a freshly installed machine
the theme menu is not empty, and **not a single third-party CSS is bundled**), followed by extras found in the user directory, sorted by id.

⚠️ When a user file has the **same name** as a built-in, it does not delete the built-in and append — it **flips the `builtin` flag in place**.
That way the entry stays at its original position in the menu and doesn't jump to the end of the list just because "Minimal was tweaked".

⚠️ **A missing directory is not an error** (in `user_ids()`, any `read_dir` failure is treated as an empty table), and extensions other than `*.css` are ignored.

### `pub fn css_of(id: &str) -> Result<String>`

First `check_id`, then "use the user file if it exists, otherwise look up `BUILTIN`", **error if neither exists**.
⚠️ **Error rather than an empty string**: with an empty string the UI would silently become "bare HTML with no styles",
and the user wouldn't know they deleted the file themselves. There is a test case specifically pinning this.

⚠️ Before reading a user file it must pass `check_size`, with a limit of `MAX_CSS_BYTES` = **2 MiB**. This guards against "dropping a huge file into the theme directory
and reading it in exhausts memory" — this text has to go through IPC in its entirety.

### `fn check_id(id: &str) -> Result<()>` (private)

**This is the only fence for document themes.** It only allows **ASCII alphanumerics and `-` `_`** (length 1..=64),
because the path is built from it (`<主题目录>/<id>/theme.css`).

⚠️ **Whitelist rather than blacklist**: a "filter out `..`" approach would have to consider separators, encodings, case variations and all sorts of tricks,
whereas a whitelist is "anything not in the table is rejected", **structurally harder to bypass**.
⚠️ The cost is that **Chinese filenames can't be used**, which is a deliberate trade-off — the display name is written inside the file, the filename is just a key.
⚠️ This approach is **stronger** than the previous version's "pass a path + directory-prefix check": that version had no holes, but in this version
the frontend **simply doesn't have** the ability to "make the backend read an arbitrary file", so it's structurally impossible to go wrong.

### `pub fn user_themes_dir() -> Result<String>`

Forward to `paths::user_themes_dir()` then `ensure_dir` — the "open theme folder" action requires the directory to actually exist.
**Returns `String` rather than `PathBuf`**: its only destination is to be handed to the frontend/opener.

### Tests (6)

| Case | What it pins |
|---|---|
| `内置主题的_id_与文件名一一对应` | ⚠️ The `id` in the `BUILTIN` table can really be found under `src/styles/themes/` with the same name |
| `内置主题不碰界面变量` | ⚠️⚠️ **The most important theme test case in this repository**. Scans every built-in CSS; none may contain `--ui-font-size` / `--font-ui` / `--sidebar-width` / `--dock-width` / `--toolbar-height` / `--statusbar-height` / `--zen-peek` / `--shadow` / `--nota-bridge`. **It is the machine criterion for the line "document themes cannot touch the shell"** — without it, adding a UI variable to a theme would not be caught by any check |
| `内置主题都带自己的一套代码高亮` | Every one must have `--code-*`. ⚠️ The code-block background is chosen by the theme; missing it gives "dark background with dark text" |
| `拒绝形状不对的_id` | `check_id` blocks `../x`, `a/b`, empty string, overlong, and Chinese |
| `取一份不存在的主题要报错而不是给空串` | ⚠️ Silently degrading to bare HTML is the worst outcome here |
| `目录不存在时清单只剩内置的` | ⚠️ A machine that has never installed any theme is exactly this case, and **it is not an error** |

---

## `src-tauri/src/commands/theme.rs` (50 lines)

Three commands, corresponding to three actions in the UI. **All are thin shells**; the logic is entirely in `themes.rs`.

| Signature | Behavior / Failure |
|---|---|
| `pub fn nota_doc_themes() -> Vec<DocThemeInfo>` | `themes::discover()`. ⚠️ **Returns `Vec` rather than `Result`** — failing to find themes is not an error |
| `pub fn nota_doc_theme_css(id: String) -> Result<String>` | `themes::css_of(&id)`. Returns **text**, not rendered output; scoping is done in the frontend. ⚠️ **The parameter is an id, not a path** |
| `pub fn nota_doc_themes_open_dir(app) -> Result<String>` | `themes::user_themes_dir()` **is created**, then `app.opener().open_path(...)` is used to hand it to the system file manager to open, returning which path was opened (the frontend uses it for error reporting/display). ⚠️ **Why the "open" step is in the host rather than the frontend**: the frontend path (`@tauri-apps/plugin-opener`'s `openPath`) has to go through Tauri's ACL, and granting permission also requires configuring a path scope, while the scope is expanded per `$APPCONFIG` and may not be the same directory as this repo's `paths.rs` XDG convention — that was BUG-27 on 2026-09-25 |

No tests (the logic is all in `themes.rs`, and the tests are there too).

---

## `src-tauri/src/commands/plugin.rs` (247 lines)

| Signature | Behavior / Failure |
|---|---|
| `pub fn nota_plugins_list(state: State<'_, AppState>) -> Result<Vec<PluginInfo>>` | `host.list_info()`. **Includes load failures**, which must be marked red in the UI |
| `pub async fn nota_plugin_set_enabled(app: tauri::AppHandle, id: String, enabled: bool) -> Result<()>` | Passes through `PluginHost::set_enabled`. No such plugin → `other("没有这个插件：{id}")`. ⚠️ **Asynchronous command since 2026-09-25** (`spawn_blocking`): enabling requires **running `on_load` on the spot**, which may spawn a subprocess and take several seconds; running it on the main thread would freeze the UI |
| `pub async fn nota_plugin_call(app: tauri::AppHandle, plugin: String, command: String, args: Option<serde_json::Value>) -> Result<serde_json::Value>` | See below. ⚠️ **Asynchronous command since 2026-09-25** (`spawn_blocking`): Lua may spawn `git` subprocesses and make HTTP requests; running it on the main thread would freeze the UI |
| `pub async fn nota_plugin_panel_content(app: tauri::AppHandle, plugin: String, id: String) -> Result<serde_json::Value>` | The content of a panel **at this moment** (calls the plugin's `render` live). ⚠️ **Not the same thing** as `panels` (the manifest, pulled once at startup). ⚠️ Also asynchronous. ⚠️ Passes through `填_frame` before returning, and that step must be done **after the plugins lock is released** (it needs to read the devserver lock) |
| `pub fn nota_plugin_review(review: State<'_, ReviewState>) -> Result<Option<PluginReview>>` | Which panel of which plugin is currently open in the editor area. ⚠️ **It is "declaration/state"**, so the frontend actively pulls it once after mounting, and events only mean "it changed, pull again". ⚠️ Returns only `{plugin, panel}`, **not the title** (the frontend already has the title; fetching `plugins` again just for it isn't worth it) |
| `pub fn nota_plugin_review_open(app: tauri::AppHandle, plugin: String, id: String) -> Result<()>` | The generic magnify button in the sidebar: expands an already-listed panel into the editor area. ⚠️ **Does not take the `plugins` lock** — while a plugin is running a long command, the user can still place an already-rendered panel into the editor area |
| `pub fn nota_plugin_review_close(app: tauri::AppHandle, plugin: String) -> Result<()>` | Collapses the editor-area block. ⚠️ "Back to the body" goes through **this command, not via the plugin** — the plugin may already be stuck, or may not provide a "close" command at all |
| `pub fn nota_plugin_find_command(state: State<'_, AppState>, command: String) -> Result<Option<String>>` | `host.find_command_owner(&command).map(str::to_owned)` |
| `pub fn nota_plugin_panels(state: State<'_, AppState>) -> Result<Vec<PluginPanel>>` | `host.panels()`. **The frontend actively pulls it once after mounting**; this cannot be changed to waiting for an event (BUG-13) |
| `pub async fn nota_plugin_install(app: tauri::AppHandle, path: String) -> Result<String>` | Installs a package, returns its id. ⚠️ `path` is asked for by the **frontend** using the in-app file picker; the host does not pop up a dialog itself — that's the UI's job, and a host dialog can't be verified in headless tests. ⚠️ Asynchronous: **loads on the spot** after installing (runs `on_load`). ⚠️ Takes only **one** parameter, `path`: `trust` is a separate action **after installation** (`nota_plugin_trust`) |
| `pub async fn nota_plugin_uninstall(app: tauri::AppHandle, id: String) -> Result<()>` | Uninstall: delete from disk, remove from memory, forget from the ledger. ⚠️ Asynchronous, and **irreversible** (the directory is really gone), so the frontend must ask first |
| `pub fn nota_plugin_trust(state: State<'_, AppState>, id: String) -> Result<()>` | Trust this plugin's signer (TOFU + explicit trust), passes through `PluginHost::信` |
| `pub fn nota_plugin_trust_list(state: State<'_, AppState>) -> Result<Vec<TrustRecord>>` | Returns the trusted signers shown in Settings. |
| `pub fn nota_plugin_menus(state: State<'_, AppState>) -> Result<Vec<PluginMenuItem>>` | `host.menus()`. 📌 **Has a caller since 2026-09-24** (backlog item 42): the entry is under the "Plugins" section of the native menu bar |

### Dispatch through a plugin worker

1. Lock `plugins` briefly, validate the plugin state, and clone its `PluginClient`.
2. Send a `Call { command, args }` request to that plugin's queue and wait for its reply.
3. On the worker thread, convert JSON to Lua on the plugin's own state, invoke the command, and convert the result back to JSON.
4. Refresh cached panels, menus and commands after the call. The same worker consumes `RenderPanel`, `Event`, `ScheduleTimer`, `CancelTimer`, `RefreshMetadata` and `Shutdown`.

The plugin host lock is not held while Lua executes. A plugin therefore cannot block another plugin's commands or makes the UI unable to inspect metadata; each worker still executes its own callbacks serially and keeps the same 10-million-instruction execution budget.

Additional notes:
- Parameters and return values **go directly through JSON rather than custom types**: the command's inputs and outputs are decided by the plugin itself,
and the host should not, and cannot, define shapes for them. JSON is the only common language on this boundary that doesn't require changing both sides.
- ⚠️ When the frontend calls this command it **must** use the `nota_plugin_call(owner, name, args)` form, `owner`
brought over from the list **pulled** from `api.plugin.menus()` (before BUG-13 it was taken from
the `nota:plugin-menu` event, which has been deleted). **Do not let the frontend guess which plugin it is from the command name** —
when two plugins share a name, guessing wrong silently runs in someone else's home. `nota_plugin_find_command` exists for this reconciliation.
- `nota_plugin_call` and `nota_plugin_panel_content` still use `spawn_blocking` for the Tauri command boundary, but the lock is released before waiting for the worker reply.
- Caller status (reviewed 2026-10-31): `panels` / `menus` / `call` / `panelContent` /
`review` / `reviewOpen` / `reviewClose` **all have callers**; only `findCommand` is **declared but uncalled**
(it exists for the "two plugins with the same name" reconciliation, not the main path).

No tests.

---

## `src-tauri/src/commands/menu.rs` (24 lines)

One command that hands the native menu tree pushed from the frontend to `native_menu::apply()`.

### `nota_native_menu_apply(app, nodes: Vec<NativeMenuNode>) -> Result<bool, String>`

Returns `bool` rather than `()`: **the frontend relies on this return value to decide whether to hide the self-drawn menu bar**.
`ok == false` means "not attached" (Tauri or the window system reported an error),
and the frontend keeps using the self-drawn one — **rather than ending up with "no menu at all"**.

---

## `src-tauri/src/commands/window.rs`

**The window's own controls**, four of them: help page, developer tools, new process window, standalone diagnostics window.
⚠️ These two **were not grouped together by us**: Tauri's permissions provide two namespaces (`core:window:*` and
`core:webview:*`, see `capabilities/default.json`), and the developer-tools one goes through the webview.
⚠️ "Window always on top" **is not here** — the frontend just calls `getCurrentWindow().setAlwaysOnTop()` directly,
and the criterion for the checkmark in the menu must be "read back from the window" (same as fullscreen, see `ui/useImmersive.ts`).

### `nota_window_open_new(path: Option<String>) -> Result<()>`

"Open in new window" — **spawns another process**, not `WebviewWindowBuilder`.

```rust
std::process::Command::new(&程序)
    .arg(crate::cli::新窗口选项)     // ⚠️ 常量，不是字面量
    .arg(&path)
    .spawn()
```

⚠️ **Why another process**: two windows in the same process **share `AppState`** (the same document table,
the same plugin registry), which is not the "new window" the user wants. The cost is written at `lib.rs` — this instance
**does not hold the socket**, so it won't receive `nota:second-instance` (a third ordinary launch is still handed off to the first instance);
the user explicitly said "no need to consider the drag-back case", so this cost is affordable.
⚠️ **Does not `wait()`**: waiting for it to exit would hang the UI.
When `path` is empty, just open a blank new window; when there is a path, the new process opens that document. The tab context menu passes
a path; "File → New Window" passes none.
⚠️ The program's own path is obtained with `std::env::current_exe()`, **not cached and not read from settings**:
the new window must be the same executable as the current one.

### Settings window prewarm and platform split

Linux and macOS prewarm a hidden in-process Settings webview and reuse it.
Windows does not prewarm or reuse a hidden WebView2: `nota_window_open_settings`
always launches the console-free `--settings-window` child process directly.
Standalone Settings opens at 820x580 and remains user-resizable down to the
existing minimum size.
That child configures `nota-settings-webview` as its WebView2 data directory so
it never shares the main process's `EBWebView` locks. It bypasses
single-instance, navigates to `index.html?settings=1`, then restores its taskbar
entry, shows and focuses. A native close exits only that settings process.

### `nota_window_open_debug_log() -> Result<()>`

Always starts a new `nota --debug-log-window` subprocess. The subprocess only hosts
`windows/debug-log.html`; it does not read documents, load plugins, or grab the single-instance socket; the auxiliary WebView
is therefore fully isolated from the editor process, and on Windows/WebView2 it will no longer drag the main window down with it.
On Linux, like the main window, after showing it calls GTK `grab_focus()` to hand the keyboard and input-method context to
the WebView, and confirms once more after 60ms; when only Tauri's top-level `set_focus()` is called, XWayland
may show "window activated", but fcitx5/Rime actually cannot get this WebView's input context.
`ui/DebugLogWindow.tsx` pulls the `nota_debug_log_read` delta every 400ms and follows it in real time by
scrolling. The UI is fixed to an English black-background monospace style, does not inherit the theme, is not translated, and supports copying the full text and exporting `.log`.
Log granularity is lifecycle-level: startup phase, settings, workspace, document open/save, editor mode switch,
theme loading, plugin loading and failure — one entry each; keystrokes, scrolling, body text, selections and credentials do not enter the log.
`--debug-log` is still kept as a snapshot mode that starts no WebView at all: writes a temporary `.log` and hands it to
the system default text viewer, for troubleshooting when the WebView itself cannot initialize.
The debug-log child deliberately skips `AppState` and plugin initialization.
The shared `on_page_load` hook must therefore use `try_state` and configure
WebView security only when application state exists; an unconditional lookup
panics before the ready handshake.

### Tests

The new-process command has no unit test (it spawns processes and touches `current_exe()`; it's not a pure function).
The top-level "About" menu and the removed help entry are reconciled by `tests/about-menu.test.ts`.
The rules for the argument-picking half are in
`cli.rs`, which has 16 of them; the fact that **the constant must be the same string** is guaranteed by "both places reference the same constant",
and cannot be pinned by a test case.

---

## `src-tauri/src/commands/export.rs` (266 lines)

The **persistence step** of export and print. Four commands, all thin:

| Command | What it does |
|---|---|
| `nota_export_write(path, content) -> Result<String>` | Writes the HTML generated by the frontend to the path chosen by the user, and returns the **path actually written to** |
| `nota_export_write_bytes(path, base64) -> Result<String>` | The **binary** path. The frontend can only pass strings over IPC, so it base64-encodes first; here it decodes and then writes. The share card's "Save as image" saves PNG through this. ⚠️ **Decode before opening the file**: if the base64 is broken, it must report an error **and leave no half-written file** (there is a test watching this one) |
| `nota_export_print(app, doc_path, title, content) -> Result<String>` | Writes to the destination, then `opener` hands it to the system default program. Returns that destination |
| `nota_export_reveal(path) -> Result<()>` | **Reveals** (not opens) that file in the file manager—used by the export settings' "Open containing directory after export" |

⚠️ This section was changed from "two" to "four" on the ninth recount on 2026-09-27: `nota_export_write_bytes` has
never been in any table since launch (the `docs/01` grouping table also said 3 at the time), and the heading line count in the same batch
was aligned from 204 to 266 (the two newly added entries each come with tests).

### ⚠️ Why HTML is not generated here

Generation requires running Markdown → DOM once. If the backend were to do it, it could only write another serializer, or spin up a
headless webview—both are a **second rendering path**, which will sooner or later differ from the one on screen. So here
it only accepts strings and only writes to disk.

### `fn 打印落点(doc_path: Option<&str>, title: &str) -> PathBuf` (private)

| Case | Destination |
|---|---|
| Has a document path | `.nota-print.html` under **the document's own directory** |
| Does not have one (unsaved new document) | `<系统临时目录>/nota-print-<洗干净的标题>.html` |

⚠️ **Landing in the document directory is an intentional trade-off**: `![](./img.png)` in the body is a relative path,
so changing directories would lose all the images. The cost is leaving a dot-prefixed hidden file in the user's directory—the same kind of trade-off as Slidev's
`.nota-slidev-<id>.md`: **the name has a dot and does not pollute the directory listing**.

### `fn 清文件名(title: &str) -> String` (private)

Replaces `/ \ : * ? " < > |` with `-`. ⚠️ **If it is sanitized to an empty string, or only hyphens remain, use "Untitled"**:
otherwise `title = "/"` would create a file named `-` (or `nota-print-.html`)—a
thing that is both hidden and has no information in its name.

### Tests (7)

Coverage: the destination follows the document directory / with no document path it lands in the temporary directory / separators in the title are replaced (it will not
build a subdirectory) / sanitized to an empty string or only hyphens leaves no information-free file / **the bytes written out are exactly the same as the bytes passed in**
(the last one is the baseline that any "just be transparent" interface beyond printing should have) + the two added on 2026-09-27
(**bytes stored from normal base64 match the original text** / **broken base64 reports an error and leaves no half-written file**,
corresponding to `nota_export_write_bytes`).

---

## `src-tauri/src/proc.rs` (409 lines)

**The small things involved in starting external processes**: how to split a command line, how to reap by process group, how to run once with a timeout.
Split out from `slidev.rs` on 2026-09-25; the criterion is **dependency direction**—pandoc export needs the same three things,
and making `pandoc.rs` depend on `use crate::slidev::…` would bind two unrelated features together long-term
(readers of the code would also think "export requires installing Slidev first").

⚠️ **Only the most generic layer is allowed here**: no concept specific to Slidev / Pandoc / export may appear.
If one appears, it means it belongs on the caller's side.

### Public interface (all `pub(crate)`)

| Function | Signature | Description |
|---|---|---|
| `split_command` | `(cmd: &str) -> Option<(String, Vec<String>)>` | Splits a command line into program name + arguments. ⚠️ **Splits only on whitespace, does not recognize quotes**—its consumers are debug knobs (the `NOTA_SLIDEV_CMD` / `NOTA_PANDOC_CMD` kind), which is enough; if there really is a path with spaces, write a wrapper script yourself. ⚠️ **Probing and actually starting the process use this same splitting method**: if the two differ, the panel will vouch for a command that cannot possibly run |
| `command_or_default` | `(key: &str, default: &str) -> String` | Which command to use now: environment variable (debug knob) first, then the default value |
| `kill_group` | `(pid: u32)` | Sends TERM to **the entire process group**. On Unix it is `kill -TERM -<pid>` (negative sign = group), on Windows it is `taskkill /T /F /PID`. ⚠️ Only sends the signal and **does not reap**—`wait` belongs to the side that started the process |
| `spawn_retrying` | `(&mut Command) -> io::Result<Child>` | Starts a process, and **on `ETXTBSY` waits a little and retries** (5 + 20 + 60 ms, gives up on the fourth failure). ⚠️ Both `spawn` places go through it (`run_capture` and `slidev.rs::spawn_with`), see the section below |
| `run_capture` | `(program, args, opts: RunOpts) -> Ran` | Runs once: its own process group, with timeout, can feed stdin, collects all output |

### `RunOpts`（builder）

Starts from `RunOpts::timeout(Duration)`, plus `.cwd(…)` / `.env(k, v)` / `.stdin(text)`.
⚠️ **A timeout must be given**: `Child::wait` has no time limit, and any external program can hang—the consequence of hanging
is that the panel in the UI keeps spinning.

### `Ran` four levels

| Level | Meaning |
|---|---|
| `Done { ok, stdout, stderr }` | It started and also exited. `ok` = exit code is 0. ⚠️ **`ok == true` does not mean "everything succeeded"**—pandoc still exits 0 when it cannot find images, see `pandoc.rs::成功时的警告` |
| `NoProgram` | **Even the program cannot be found** (it is not in PATH). ⚠️ **A separate level is intentional**: "not installed" and "ran and failed" have different criteria—the former should guide the user to install it, the latter should present the program's own output |
| `Timeout` | Timed out waiting. **The entire process group has already been killed**, but reaping belongs to the side that started the process |
| `Failed(String)` | It started but did not run successfully (`spawn` reported another error, or reading output failed) |

### ⚠️ `ETXTBSY` must retry: where `spawn_retrying` comes from

Found on 2026-09-25 while investigating "tests randomly report `Text file busy (os error 26)`" (out of a dozen parallel runs,
one or two fail, `--test-threads=1` is always green). **The mechanism is not that the test was written wrong**:

> `fork` copies the entire fd table to the child, and close-on-exec only takes effect **at the moment that child itself
> `exec`**—before that, it holds a copy of the writable fd from when we wrote the script earlier.
> So on the path "write script → `close` → `chmod` → `spawn`", as long as **another thread** happens to
> `fork` once at the moment we `write`, that child can make our `execve` get `ETXTBSY`
> (`execve`'s `deny_write_access` checks "whether anyone has this inode open for writing"),
> and whether that child's `exec` comes before or after depends entirely on the scheduler.

Reproduction was done with Python (four threads each running 150 rounds of `write`+`chmod`+`fork`+`exec`): without retry,
13~34 of 600 rounds failed, and **writing to `s.tmp` first and then `rename` into it does not help either**—`rename` changes
the name, not the inode; a child holding the old fd still blocks it. So this is **not** masking an error: `ETXTBSY`
is inherently a temporary state (the other side may be an editor saving that wrapper script, or a package manager installing it),
so waiting a bit is fine; real errors (wrong permissions, wrong format, directory does not exist) report other errnos,
and **will not be retried even once**.

The criterion is in `proc.rs::文件正被别人写着时等一下再起`: hold a writable fd yourself and do not release it, while another thread
releases it after a while—turning that random state into a deterministic one. Short-circuit the retry line, and it truthfully reports
`Failed("… Text file busy (os error 26)")` (verified).

### Two implementation details

- **Feeding stdin uses a separate thread**: the body may be several MB, and "write while waiting" will deadlock with the child process
when the pipe is full—two threads each doing their own work avoids the entire class of deadlocks.
- **Fake commands in tests must be real script files**: `split_command` will break `sh -c '…'` and `printf`
apart (it splits only on whitespace), and using them as fixtures yields a command that can never run.

### Tests (9)

Command splitting tokenizes on whitespace · kills the **entire process group** (not that child) · environment variables take precedence over defaults ·
runs up to the program's own output · **failing to find the program is a separate tier** · a hung command times out instead of waiting forever ·
standard input can be fed in · when the exit code is nonzero, keep the output · **when a file is being written by someone else, wait before starting**.

---

## `src-tauri/src/pandoc_format.rs` (192 lines)

**The vocabulary table for the ten formats converted via pandoc**. Split out from `pandoc.rs` on 2026-09-25 (that side was then
985 lines, pressed against the hard limit of 1000). The criterion for the split is **"who knows what"**: this one is "the names and suffixes of the formats",
and knows not a single word about processes, paths, or settings—both probing and export need to use it, so it belongs to neither.

### Public interface

| Item | Description |
|---|---|
| `pub(crate) enum Format` | Ten tiers: `Pdf` / `Docx` / `Rtf` / `Epub` / `Latex` / `Odt` / `Opml` / `MediaWiki` / `Rst` / `Textile` |
| `Format::from_id(&str) -> Option<Format>` | The id passed from the frontend (`pdf` / `docx` / …) → enum. ⚠️ If unrecognized, returns `None`, **the command layer must speak up** (silence manifests as "clicked and nothing happened") |
| `Format::to(self) -> &'static str` | The name given to `pandoc --to=`. ⚠️ The `odt` tier is `opendocument`, **different from the id** |
| `Format::id` / `extension` / `名字` | Menu id / save suffix / Chinese name (used for display in panels and dialogs) |
| `pub(crate) const ALL: [Format; 10]` | Ten kinds, **the order is the order of the probe report and the new templates** |
| `pub struct FormatInfo` | The shape handed to the frontend: `{ id, name, extension }` (assembles the save dialog's filter and default name) |
| `pub(crate) fn format_table() -> Vec<FormatInfo>` | Builds the format list. |

### ⚠️ Why a separate file: the three names must come from the same source

The menu id (passed by the frontend `导出为(id)`), the name of `pandoc --to=`, and the save suffix are **three different
strings**, and in `pandoc.rs` they were originally scattered across probing and export. The symptom of a mismatch is
**"the dialog says save `.tex`, but the file is `.latex`"**, and nothing reports an error anywhere—so they're collected into one table, and changes happen together.

### Tests (1)

The names and suffixes of the ten formats match up (this is the baseline of "the table is internally consistent", not a pursuit of coverage).

---

## `src-tauri/src/pandoc.rs` (620 lines)

**Exports using the format selected by that pandoc setting in the system** (the vocabulary table now has ten kinds, starting 2026-09-25;
on 2026-10-25 MediaWiki / reStructuredText / Textile were added for use by custom exporters).
The file header explains why it's "borrowed" rather than "bundled".

⚠️ **The probing half was split off into `pandoc_probe.rs` on 2026-09-29** (that side was then 836 lines, see the separate section below):
"can this machine use it right now" / "actually go convert a document" are two different things, and even the failure channels differ.
In this file `pub(crate) use super::pandoc_probe::{…}` **passes those names through as-is**,
so old paths like `crate::pandoc::{ProbeState, probe, find_engine}` are unchanged by a single character.

### ⚠️ Three external stances (changing any one requires syncing the docs)

1. **No bundling, no downloading, no installing on the user's behalf**. What's built this way is "probing for what's already in the system"—the user's own words were
"you can have it find the system's pandoc itself, that's what others do too". The `docs/10` §11.2 clause
"no Pandoc" is therefore **narrow**: it governs embedding/downloading/installing on behalf.
2. **Don't store the path**. What's stored will go stale (switching machines, changing PATH, reinstalling, the user hand-editing config), and probing once takes only
tens of milliseconds, so probe fresh every time. The `没有_pandoc_这一项` clause in settings guards exactly this.
3. **The probe shape copies `slidev_probe.rs`**: three tiers `Ready` / `Missing` / `Unknown`
(kebab-case over IPC), **the verdict sentence is written by the backend** (Chinese, the frontend doesn't rewrite a single character).

### Public interface

| Item | Description |
|---|---|
| `pub enum Route` | `Pandoc` / `Nota`—which path was taken this time, **the frontend must state it** |
| `pub struct PandocExport` | `{ path, route, note }`. `note` is the Chinese shown to the user (the hint bar is plain text, `**强调**` is not allowed) |
| `pub(crate) fn export_to(kind, markdown, target, doc_dir) -> Result<String>` | Export once, `Ok` holds **the warning text from the success path** (may be an empty string) |

### ⚠️ Four implementation stances

- **The body goes through standard input** (`export_with` in `opts.stdin`): no intermediate file is written, so nothing is stuffed into the user's
directory.
- **Both `cwd` and `--resource-path` point to the document directory**: `![](./img.png)` in the body is a relative path,
change the directory and all images are lost—the same reason as the printing and Slidev spots.
- **Only pass `--pdf-engine` for PDF, and only when actually found**: not finding it **does not mean** PDF can't be produced
(pandoc has a default engine), passing a nonexistent engine is what kills it.
- **Supplement the locale for the child process** (fixed 2026-09-25, see below).

### ⚠️ Supplementing the locale: a pitfall of silently losing images

`补语言环境()` supplements `LC_ALL=C.UTF-8` for the child process only when **the current locale is not UTF-8**
(priority `LC_ALL` > `LC_CTYPE` > `LANG`; the user's `zh_CN.UTF-8` is never touched).
The cause is that pandoc is written in Haskell, and GHC's filesystem encoding follows the locale: under `POSIX`/`C`
**it cannot open resources with non-ASCII filenames**, reports a `WARNING`, **the exit code is still 0**, and replaces the images with
replacement text. Only all three together are fatal, so even the "exit code 0" criterion is not enough.

### ⚠️ Also scan `WARNING` on the success path

`成功时的警告(stderr)` picks out the lines containing `WARNING` (at most 3, and if exceeded adds a line
"N more of the same kind not listed"), and stuffs them into the success hint bar. The reason is the one above:
**when images aren't found, pandoc returns success**.

### Tests (11)

Argument construction (`build_args`: input paths other than standard input, `--pdf-engine` given only for PDF and only when found,
prefix command arguments come first) · locale (`认得出哪些语言环境是_utf8`) · warnings (only pick `WARNING`
lines, with a count cap, **success but with warnings must also be surfaced**) · export (body fed through standard input / relative-path
images found relative to the document directory / exit code zero but no file generated **also counts as failure** / on failure surface pandoc's own error /
when not installed, the export error says it's not installed). ⚠️ Those cases that run real processes are all `#[cfg(unix)]`.
⚠️ **The 7 probing and engine-finding cases followed the code to `pandoc_probe.rs`** (they'd still run where they were—those two groups'
fake `pandoc` is made by this file—but "what's tested follows what" is easier to find).

---

---

## `src-tauri/src/pandoc_probe.rs` (540 lines)

**The "can this machine use it right now" half** (split out from `pandoc.rs` on 2026-09-29, that side was then 836 lines):
run `--version` once to see if it's installed, find the typesetting engine in PATH, and put the conclusion into plain words.

The split line isn't a half-and-half cut by line count: the probing half **doesn't touch documents** (its only input is a command name), the export half
**doesn't judge whether it's installed** (it treats the probe conclusion as established fact).

⚠️ **The probe conclusion is not persisted**, it's probed fresh every time (measured in milliseconds)—so there's no cache in this file, and none should be added.
`pandoc.rs` The file header line "what's stored is the probe conclusion, not the path" refers to the **settings item** side, don't mix them up.

### Public interface

| `pub enum ProbeState` | `Ready` / `Missing` / `Unknown`. ⚠️ `Unknown` means "asked but can't tell" (command hangs, version flag not recognized), **not** an alias of `Missing` |
| `pub struct PandocProbe` | `{ state, command, version?, message, detail, pdf_engine?, fallback_pdf, formats }`. ⚠️ `pdf_engine` being `None` is **not** a verdict that "PDF can't be produced" (the engine may be in a directory not on PATH, or configured in pandoc's own defaults); it only affects that sentence on the panel; `fallback_pdf` is obtained by asking `pdf_print::available()`, **don't write the platform name again here** |
| `pub fn probe() -> PandocProbe` | Run one probe. ⚠️ **No network, no server started**, gives up after 10 seconds (`CHECK_TIMEOUT`) |
| `pub(crate) fn 解析(command) -> Option<落点>` | **"Which pandoc actually runs"** (added 2026-10-10, probing and export **share this one decision**): searches hardcoded paths / PATH / well-known directories (`~/.local/bin`, `/opt/homebrew/bin`, **the `/run/host/usr/bin` mounted into the container**…) in order; when it finds the one outside, it **brings back a set of environment variables to add to the child process** (`LD_LIBRARY_PATH` / `PATH` / `pandoc_datadir`, all three measured with `/run/host/usr/bin/pandoc`) |
| `pub(crate) fn find_engine() -> Option<String>` | Finds a typesetting engine in preference order (`ENGINES`, `xelatex` first): **PATH first, then the candidate directory used by `解析`**. ⚠️ Returns a **name** (to be handed to `--pdf-engine=`), so when "the engine only exists in the host's copy" you still need `解析` to add PATH for pandoc—the two places are two halves of one thing |

⚠️ These names are **passed through verbatim** in `pandoc.rs`, so for `commands/pandoc.rs` the path is unchanged.

### `fn 装好了那句(out) -> String` (private)

The Chinese conclusion sentence in the probe report. ⚠️ Don't confuse it with `一句话()` of `commands/pandoc.rs`: that one is
for **summarizing a single error**, this one is for **describing a state**.

### Tests (7)

Engine found in preference order rather than first-come-first-served · empty `PATH` has nothing · three probe conclusions
(version answered means usable / hanging or unrecognized version flag both judged "uncertain" / when not installed, reports not installed rather than something else /
empty command doesn't crash). ⚠️ All cases that run real processes are `#[cfg(unix)]`. ⚠️ The **location** of a case and the **ownership** of the code are two different things:
these 7 still use the fake `pandoc` helpers (`temp_dir` / `假命令`) from `pandoc.rs`,
so they **stay in `mod tests` of `pandoc.rs`** and didn't move along.

## `src-tauri/src/pdf_print.rs` (288 lines)

**Use WebKit itself to silently print an HTML into a PDF**—the **fallback** for PDF export, **Linux only**.
The user's 2026-09-25 ruling is "keep both, pandoc first", and **every time state clearly which one this run takes**.

### Why "print" not "export"

WebKitGTK 2.52 **has no PDF export API** (measured: the `webkit2gtk` crate has no
`print_to_pdf`, and `.so` has no PDF symbols either). The only workable route is the **printing system**: give a
`PrintSettings` pointing to "output to file", then let `WebKitPrintOperation` run once.

### Public interface

| Item | Description |
|---|---|
| `pub(crate) const PRINT_TIMEOUT` | 120 seconds. ⚠️ Timeout **cannot cancel** that print job (WebKit provides no cancellation hook); it can only close the window and report the conclusion as failure—so leave it generous |
| `pub(crate) fn available() -> bool` | Whether this system has the fallback. ⚠️ It's just `cfg!(target_os = "linux")`, **not "try it and see"** |
| `pub fn print_html_to_pdf(app, html, doc_dir, target) -> Result<()>` | Print one to `target`. On non-Linux this only has "none" (returns an error), **say so honestly**, don't pretend it can export |

### ⚠️ Three things measured (2026-09-25)

1. **Must set both `printer` (`Print to File`) and `output-uri`**. Setting only the latter makes WebKit start
the system print command, reporting `Failed to execute child process "lpr"`—"output to file" on the GTK side
is **a fake printer**, not a property of the URI.
Also note: these two are **`settings.set(key, value)` key names** (`KEY_URI` / `KEY_FORMAT`),
read by `libprintbackend-file.so`, **not C API functions**. See the link-time lesson at the end of this file.
2. **`Gtk.OffscreenWindow` doesn't work**: WebKit can't bring up GL
(`GDK is not able to create a GL context`). What's needed is "a normal window that passes `realize()` but **was never `show()`**"
—it still counts as having a screen to draw on, and nothing flashes in front of the user.
3. **`WebKitPrintOperation` is not a subclass of `Gtk.PrintOperation`**, so
the `set_export_filename` route doesn't work (that's a method on a different API).

### Print pagination contract

The exported HTML carries the live editor shell, whose `editor-mount`,
`milkdown` and `ProseMirror` nodes are nested flex containers. Browsers do not
fragment flex items reliably across printed pages, which can leave only the
first page visible. The print media block in `src/editor/export.ts` therefore
restores block flow, automatic height, visible overflow and zero editor padding.
It also keeps headings with following content, repeats table headers, avoids
splitting media, and wraps long code lines.

The hidden WebKitGTK window receives a CSS-pixel content size derived from the
printable paper area. Chromium uses `--no-pdf-header-footer`; the older
`--print-to-pdf-no-header` flag is ignored by current Chromium releases.

### ⚠️ Two pitfalls you must remember

- **The object must live until the signal arrives**. Printing is asynchronous: if the object is collected before `finished` / `failed`, at best there's no
result, at worst it crashes. So there's a "printing in progress" registry (`印刷中`), which **must** be `thread_local`
—GObject is not `Send`; putting it into `static Mutex` won't even compile.
- **Never drop the parent window inside its own signal callback** (that's equivalent to freeing an object in use). Always finish via
`glib::idle_add_local_once`, pushing it to the next main loop iteration.

### ⚠️ The lesson that only blows up at link time (written on the comment in the `KEY_URI` cell)

`gtk_print_settings_set_output_uri(…)`, written by guessing from the name, **passes compile time entirely and only blows up at link time**
(`undefined reference`)—libgtk-3 doesn't export that symbol at all. **The transferable sentence**: to judge "whether a certain C
function exists", don't just look at whether the binding's `.rs` declares it; run `nm -D --defined-only
/usr/lib64/libgtk-3.so | grep gtk_print_settings_set_output` to check; and **this kind of error
passes `cargo test --lib` without complaint** (the library target doesn't link that binary); only `cargo build` blows up.

---

## `src-tauri/src/commands/pandoc.rs` (231 lines)

The two commands for "export using the system's pandoc". ⚠️ This layer is **only wiring**: take parameters, throw the work into
the blocking pool, wrap the conclusion into plain language. The real probing is in `pandoc.rs`, the real printing in `pdf_print.rs`—only those two sides have unit tests.

```text
nota_pandoc_probe ──> 面板（装没装）──> nota_pandoc_export ──> 落点由前端选
                                             └── PDF 那一路：pandoc 不通就自己印
```

### The two commands

| Command | Signature |
|---|---|
| `nota_pandoc_probe` | `async fn () -> Result<PandocProbe>`——`spawn_blocking(pandoc::probe)` |
| `nota_pandoc_export` | `async fn (app, format, markdown, target, doc_path, html) -> Result<PandocExport>` |

⚠️ **Both are async**: probing must start a process to ask the version, export takes up to 180 seconds. Tauri's synchronous commands run on the **main thread**
—waiting there freezes the UI (same as `probe_install` of `commands/slidev.rs`).

⚠️ **`target` provides no fallback**: it doesn't decide the filename for the user here. The save dialog is chosen by the user's own hand; writing to a different
location would drop the file somewhere they don't know about.

### The PDF route (user ruling: keep both, pandoc first)

When pandoc fails, the format is PDF, and `pdf_print::available()`, switch to printing one with the built-in path. The return value
`route` says which route this run took, `note` tells it to the user. ⚠️ When the frontend didn't bring HTML (`html = None`),
**say honestly** "no HTML for the fallback was provided, so it can't switch to the built-in route", don't fall back to vague wording.

### `fn 一句话(e: &NotaError) -> String` (private)

Compress an error into one sentence on the hint bar. ⚠️ **Skip heading lines ending with `:` / `：`**—errors in this repo have the
"conclusion line + newline + cause" shape; taking only the first line yields a
half-empty hint like **"pandoc failed to generate PDF:"** (spotted on 2026-09-25 when opening a window). **Transferable criterion**: when the hint bar shows "nothing after
the colon", that's this class of bug.

### Tests (4)

Document directory only recognizes documents that have been saved · summary takes only the first line and isn't too long · empty errors still yield plain language ·
**summary skips the conclusion-only line**.

---

## `src-tauri/src/devserver.rs` (733 lines)

**Dev server: the host starts a local process for the plugin, then hands the address to the UI** (extracted from `slidev.rs` on 2026-09-25,
the criterion being **ownership** not line count—details in the file header and `docs/01` §Slidev preview).
`slidev.rs` / `slidev_probe.rs` / `commands/slidev.rs` **are all gone**,
and their eight commands were deleted as a whole group: the server-starting route is now **the plugin's command** (`nota_plugin_call`).

⚠️ **Broke 1000 lines on 2026-09-26; the probing half was split off into `devserver/probe.rs`** (1039 lines at the time:
pushed up by the `need` batch of cases). The split criterion was **responsibility**—"ask whether this machine can run it" and "start a session"
are two different things to begin with: the former is a pure function with no state, the latter has session state, `Drop`, and a log ring.
`probe` / `Probe` / `ProbeState` forward once in `devserver.rs` via `pub use`,
so the `crate::devserver::probe(…)` path **is unchanged externally**.

### Public interface

| Name | Signature | Description |
|---|---|---|
| `DevServerState` | `pub struct DevServerState(pub Mutex<HashMap<String, Server>>)` | Tauri's managed state. ⚠️ **The key is the plugin id** (one plugin has at most one session), ⚠️ **not put into `AppState`**—the lock-order invariant of those four handles is for documents/plugins; here it's a bunch of child processes |
| `stop_all` | `(&self)` | Fallback on exit (`RunEvent::Exit`). ⚠️ Not collecting means a leak: child processes aren't within Tauri's management scope |
| `Server` | One session | ⚠️ **Cleans up in `Drop`**—"forgot to call stop" won't leave orphan processes and dot files |
| `Info` | `{ port, url, entry, doc }` | Snapshot handed to the UI (and the plugin). ⚠️ The hostname in `url` is **probed**, not hardcoded (see below) |
| `start` | `(state, plugin: &str, spec: &DevServerSpec, root: Option<&Path>, doc, text) -> Result<Info>` | Pick port → write entry → start process → **wait for port to be reachable** (timeout `START_TIMEOUT` = 180 seconds). ⚠️ **It blocks**, **deliberately the opposite** of its predecessor (the predecessor was called by a synchronous command, so waiting froze the UI; now this route is on `spawn_blocking`) |
| `refresh` | `(state, doc: DocId, text: &str)` | Document changed: rewrite the entry of every session **currently watching this document**. ⚠️ Called by `nota_doc_sync` / `nota_doc_settle` **after releasing the `documents` lock** (only touches the devserver lock, doesn't take documents back, doesn't break lock order). ⚠️ The entry **is still written at the original location**, even if it was later "saved as" elsewhere |
| `probe` (in `devserver/probe.rs`, forwarded here) | `(spec: &DevServerSpec, root: Option<&Path>, need: Option<&str>) -> Probe` | Probe "can this machine run the server declared by this plugin right now". **No network, no server started**. ⚠️ This is **the mechanism half**: it **really probes every time** (up to 20 seconds), no caching—the "panel rendering can't wait for a `npx`" route is managed by `ProbeCache` of `lua/api/devserver.rs` (`docs/12`); caching is **deliberately not placed here** (the semantics are "a non-blocking route for the panel"). ⚠️ `need` (the third parameter added 2026-09-26) is "**what this document is still missing**", see below |
| `stop` | `(state, plugin: &str)` | Kill process group + delete entry file. **No-op if not running** (repeated calls are harmless) |
| `status` | `(state, plugin: &str) -> Option<Info>` | Current session (recomputed each time `alive`—`try_wait` is instantaneous) |
| `log_tail` | `(state, plugin: &str) -> String` | Last 30 lines of process output. **Shown to the user on startup failure**—the real cause (missing theme, port taken, node too old) is in there |
| `ProbeState` | `Ready` \| `Missing` \| `Unknown` | Probe conclusion. ⚠️ `Unknown` **does not equal not installed** (custom command hanging, etc.) |
| `Probe` | `{ state, command, version, detail, root, marker_found, need_found }` | ⚠️ **There's not a single plain-language sentence inside**—the plugin writes the words. Criterion: what the host holds is a bunch of **facts**; "what situation is this, how to tell the user" is what the **plugin** knows. ⚠️ `need_found` is **three-valued** (`None` = not asked / `Some(false)` = asked and absent / `Some(true)` = present), don't use it as a boolean |
| `填_frame` | Fill the probed address into the panel's `frame` block | ⚠️ **It's useless for the plugin to write url in `frame`**: the address is filled only from here, and only with the address of **this plugin's own** session |

### ⚠️ The capability permits "that one command in the manifest"

The program name and argument template are written in the `[devserver]` section of `plugin.toml`, installed with the plugin,
and pass signature verification together; **the Lua side cannot hand over a second program name** (`nota.devserver.start` doesn't accept `cmd`).
Conversely: a **signed malicious plugin** can write that command as anything—this gate blocks
"the plugin secretly starting other processes", **not** "the plugin did something bad" (the latter is governed by the trust decision at install time).
**Don't treat this layer as a sandbox.**

### ⚠️ Three easy-to-get-wrong places

- **The hostname must be probed, not hardcoded** (confirmed by measurement on 2026-09-25): which stack the server binds to isn't up to us—
Slidev (Vite) binds only `[::1]`; a frame written with `127.0.0.1` **never connects**; conversely some tools bind only v4.
So `挑一个真能连上的回环地址` is a separate step.
- **`pick_port` must try both stacks**: bind `[::1]:0` to ask the kernel for one, release it, then confirm v4 is also free.
Trying only one stack will pick a port that can't be used.
- **`kill_tree` kills the whole process group**: the measured process chain is `sh` → `npm exec` → `node …`,
`Child` gets the top layer; killing only it leaves node **still holding the port**—
the next preview becomes "starts up but can't connect to the old one", the hardest kind to diagnose.
When starting the process, `process_group(0)`, send the signal to the whole group (the group id is the leader's pid, expressed as a negative number).

### `need`: the host only answers "present or not", doesn't explain what it is (2026-09-26)

⚠️ The trigger was a **false green** the user measured: the panel said "can run", the process exited by itself two seconds later
（`The theme "@slidev/theme-default" was not found`）。`project_marker`
(`node_modules/@slidev/theme-`) only answered "is this a Slidev project"—
with `theme-seriph` installed and the document requiring `theme-default`, it still won't start.

`probe` therefore takes one more `need: Option<&str>` (relative path) and returns one more `need_found` field.
Three rules:

- **Search upward**: look at the root **and every parent directory of it** (Node resolving `node_modules` goes
up level by level from the current directory; the measured theme was installed in the document's parent directory). Same ruler as `marker_installed`.
- **Only answer "present or not"**: the host doesn't know and doesn't want to know "this is a theme". ⚠️ Invalid paths passed in (absolute paths,
`..`, backslashes, empty segments) **are never answered** (stay `None` = not asked)—that would be opening the "probe what's
on this machine" route, which has no legitimate use. Criterion: `合法的相对路径`.
- **Why not let the plugin find it itself**: `nota.fs` is under the **workspace root** and **doesn't accept absolute paths**
(`lua/api/fs.rs`), so the plugin can't walk up the document's parent directories. The document's absolute path is only in the host's hands.

### Tests (10 cases + 5 `probe.rs` cases)

Pick port (both stacks must be free) · entry name is a dot file · unsaved falls back to plugin data directory · entry name follows the document
(don't overwrite each other) · sync is **whole replacement** not append · sync is a no-op when not running · log ring keeps only the last few lines ·
kills the process group not that shell · after cleanup the process is really gone · document changed refreshes only the session watching it.
The 5 `devserver/probe.rs` cases: marker directory must be searched upward · extra things to find are also searched upward ("document in `~`,
theme in `~/node_modules`" shape) · criterion for relative paths · plain language when the command doesn't exist ·
invalid things to find don't count as asked.
⚠️ The probing cases **really start processes** (`printf` as a fake CLI, `sleep` as a hanging custom command),
no mocks—all the risk of probing lies in "how a real program reacts on a real system".
⚠️ Among the original 10 `slidev_probe.rs` cases, all that **only hold for Slidev** (npm's `--yes`,
`@slidev/theme-*`) moved away with the plugin (the criterion is now the manifest's `project_marker`
+ the `need` passed in on each call); only the **generic** ones remain in the host.

---

## `src-tauri/src/lang.rs` (356 lines)

**The single authority on "what counts as a valid language"** (2026-09-25). Both the host's and the plugin's language negotiation **ask it**—
`lua/api/i18n.rs` doesn't write its own set, and the `settings/general.rs` selection box doesn't list its own either.

| Name | What it is |
|---|---|
| `支持的语言` | Which ones are currently supported (`["zh-CN", "en"]`). ⚠️ **The order is the order of that selection box in settings** |
| `语言名` | Each language's **self-name** (`中文（简体）` / `English`)—this is what's shown in the selection box, not `zh-CN` |
| `插件兜底` | `"en"`. **Requirement for plugin authors**: which language the plugin uses when the app language isn't in the plugin's `langs`. ⚠️ The plugin's `langs` **must** contain it, otherwise the whole manifest is **refused** (`plugin/manifest.rs`). ⚠️ This value **cannot be changed** (the user specifically asked for English on 2026-09-25) |
| `应用兜底` | `"en"`. **The app's own** fallback: when `settings.toml` follows the system but the system language isn't recognized, or a language the app doesn't have is written, the UI falls back here. ⚠️ It's **two different concepts** from `插件兜底` (split on 2026-09-26)—today they're the same value only for the same reason (English is the lingua franca of the plugin and Markdown ecosystems), not because one constant is referenced in two places. ⚠️ On 2026-09-26 it followed "how far the frontend table covers" (that morning it took `zh-CN`, and only flipped back to `en` in the afternoon once the table was complete); ⚠️ **after the 2026-09-28 language flip that dependency is gone**—English became the **source text**, "complete English UI" is guaranteed by construction, and this value is no longer conditional |
| `自动` | `"auto"`. The default value of that cell in settings: **follow the system language** |
| `规范` | Normalize things like `zh_CN.UTF-8` into `zh-CN` (strip encoding suffix, underscores to hyphens, normalize case) |
| `匹配` | Exact first, then match **only toward the coarser**: app `zh-CN` can match plugin `zh`, **not the other way around** |
| `读语言文件` | Read `lang/<tag>.toml` under the plugin directory |
| `有效语言` | `(设置里那一格, 系统语言) -> String` — `auto` just takes the system language; if it cannot be obtained, use **`应用兜底`** (⚠️ not `插件兜底`: this is exactly why these two constants are split; choosing the wrong one means applying the plugin's rule to the application) |

⚠️ **Criterion in one sentence**: if the application language is in the plugin's `langs` list, use that language; otherwise use English,
and show the message "This plugin does not support your language" for this plugin in the UI.
⚠️ **Counterintuitive corollary**: the plugin **must** include `en`, while there are currently only two application languages (`zh-CN` / `en`) —
so **when the application language is `en`, that message cannot appear**. Its English translation is currently **dead copy that can never be reached**,
kept for the day a third language arrives (details in `docs/11` §2.4).
⚠️ **Changing the language requires a restart**: the language is computed once in `lib.rs`, and the plugin's copy table is read at `on_load`.

---

## `src-tauri/src/lua/api/i18n.rs` (335 lines)

`nota.i18n` this table (2026-09-25). **No capability** — the path is assembled by the host using **the plugin's own directory**
(`lang/<tag>.toml`); the plugin only supplies **keys**. So the plugin **never gets the "where to read files from" opening**,
which is the same discipline as `entry` in `[devserver]`.

| Lua side | What it is |
|---|---|
| `app_lang` | The application's current language |
| `lang` | The language to use for the plugin according to the negotiation result. ⚠️ **When `langs` is not declared, it is `nil`** |
| `ok` | Whether the application language is in `langs` (**only looks at the list, not at files**, see below) |
| `text(s)` | Look up the table; if not found, return `nil` (standard form `nota.i18n.text(s) or s`) |

**Three rules that are easy to understand backwards**:

1. **The key is the original text the author wrote** (not a key name like `plugin.git.refresh`).
Corollary: the translation table **only needs to contain the keys to be translated**; the author's native-language one is almost empty;
and reading `main.lua` is equivalent to reading the copy table.
2. **`ok` means "is this language in the list", not "is there this file under `lang/`".**
If `zh-CN` is declared but no file is placed, `ok` **is still `true`** — a missing file only makes `text()` all the way
return `nil` (fall back to the original text), and **will not** turn `ok` into `false`. Reason: `ok` is the switch for "whether to tell the user
that sentence", and "this language was never done" and "it was done but the file is broken" are two different things; the latter should go to the log
(only printed in debug mode), and should not overstate things in the UI.
3. **The reserved key `name` in the language table** overrides the name in the list (**only overrides the display name, cannot change the id**).

⚠️ **Negotiation is completed at load time** (`i18n::装`, before `on_load`) — so the plugin in `on_load`
can use `nota.i18n.text`, and therefore cannot change language at runtime.

---

## `src-tauri/src/lua/api/unified_diff.rs` (417 lines)

`nota.diff.parse_unified` (2026-09-25): parse **the standard format of `git diff` / `diff -u`**
into the same set of `{path, added, deleted, lines}` as `nota.diff.parse`,
so that plugins can directly render "changes in the git working tree" as the diff block in the panel.

| Name | Description |
|---|---|
| `parse_unified(text)` | The only entry point. Recognizes standard diffs with a `--git a/x b/x` header |

⚠️ **Three rules** (written at the top of the file, **all are "looks like a bug, but is actually a criterion"**):

1. **Only `---` / `+++` after `diff --git` count as file headers.**
Running only `diff -u 甲 乙` yields **empty** — that path is not supported today, not broken.
2. **Context lines are not recognized** (only additions and deletions are rendered; context lines cannot enter the result).
3. **Paths depend on `-c core.quotePath=false`** (otherwise Chinese paths will be escaped by git into octal).

⚠️ The reason for **separating** it from `lua/api/diff.rs` is that **the input formats are completely different**: there it is the `nota-diff` fence agreed between the plugin and the model,
here it is git's standard output. The same `{path, added, deleted, lines}`
is the shape of the **output**, shared by both sides; the parser is not shared.

---

## `src-tauri/src/lua/api/devserver.rs` (705 lines)

`nota.devserver` (2026-09-25, requires `process.devserver`):
`probe{}` / `probe{root=}` / `probe{force=true}` / `start{doc=, vars=}` / `status()` /
`open_in_browser()` / `log()` / `stop()`。

| Lua side | Description |
|---|---|
| `probe{}` / `probe{root=, need=}` | Take the **already-probed conclusion**, **do not wait**. If present, return it; if not, return a `state = "checking"` and start one in the background (after probing, the host sends `nota:plugin-panel` to tell the frontend to refetch that page). **Does not change any state** — so it is **a single query**, not "some stage of preview". ⚠️ `need` (added 2026-09-26) asks one more thing: "does this relative path exist in the project root or any of its parent directories", reported in `need_found` (**three levels**: not asked `nil` / present `true` / absent `false`) — `docs/13` §13.3b |
| `probe{force=true}` | **Probe on the spot** (at most 20 seconds). Used in situations where "the user just clicked" (`start` and "Re-detect"): the conclusion given at that moment must be **the current one**. ⚠️ In the panel's `render`, **only the non-waiting path can be used**, see below |
| `ProbeCache` | **The most important thing in this section**, see below |
| `start{doc=, vars=}` | Start a session and wait for its port. `vars` fills optional manifest argument placeholders; omitted values remove a whole placeholder-only argv item. **Blocking** for up to 180 seconds, so never call it from `on_load`. |
| `status()` / `log()` | Look up session / get log tail |
| `open_in_browser()` | **Takes no parameters** — the only address that can be opened is **this plugin's own session**. ⚠️ This is not `nota.ui.open_url` (that one only allows `https`, and the URL is supplied by the plugin): fullscreen presentation and presenter view (dual screen) exist only in a real browser, and this path is for them |
| `stop()` | Shut down |

⚠️ **It does not take `cmd`**: the program name and argument template come from the `[devserver]` section of the manifest (see the `devserver.rs` section).
⚠️ **The host will only fill the address of the `frame` block with this plugin's own session address** —
it is useless for the plugin to write a url in `frame`.

### Probe cache: **panel rendering cannot afford to wait for a `npx`**

⚠️ **This section was added on 2026-09-26 when fixing `docs/07` BUG-36**; the cause is worth recording: probing was originally run synchronously in **the panel's
`render`**, so the first time that plugin tab was opened **nothing could be drawn** — normally 1.3 seconds,
at worst 20 seconds (`recv_timeout`), and during those 20 seconds **the `plugins` lock was held**, so other plugin commands queued up as well.

| Name | Description |
|---|---|
| `ProbeCache(Mutex<HashMap<String, Slot>>)` | Tauri's managed state (`app.manage(...)` in `lib.rs`), **keyed by plugin id** |
| `Slot { root, need, result }` | The previous conclusion, and **which directory and which item it was probed from**. ⚠️ If `root` **or** `need` does not match, discard the whole entry and re-probe — when the user switches between two projects, or switches to another document that needs a different theme pack, conclusions must not be mixed up |
| `Peek` (`Ready` / `Running` / `Go`) | The three answers to a query: has a conclusion / currently probing (returns `checking`) / nobody has probed, start one |
| `探或不探()` | The path taken by `probe{}`. **Only when nobody has probed** does it `std::thread::spawn` start one |
| `收下()` | Called by the background probe when it finishes to store the conclusion, then `app.emit(EVENT_PANEL_DIRTY, {plugin, id: null})` — `id` being null means "**every** panel of this plugin is dirty" |

⚠️ **The cache key is (plugin id + project root + `need`)**: ⚠️ `need` was added to the key (2026-09-26),
because on the same machine "whether this document is missing things" is different **per document** — without it,
switching to another document would read the previous document's conclusion.
⚠️ **The cache has no expiration time**: there is **no `os`** in the Lua sandbox, so plugins cannot get a clock; the host has a clock, but adding
an expiration time to it would **introduce another UI state** ("the conclusion expired but I have not re-probed yet"), which is not worth it. What evicts old conclusions is
**user action**: changing the project root or changing `need` (mismatch), `force = true`.
⚠️ **It must be a separate lock**: when the background thread `收下` the conclusion, it **must not wait for the `plugins` lock** — the panel's
`render` runs inside that lock; waiting for it is a deadlock, and "non-blocking" would be wasted.
⚠️ **The `checking` table only carries `state` / `command` / `root`**, and **deliberately does not provide**
`version` / `detail` / `marker_found` / `need_found`: things not yet seen must not be placed in the fact table in advance
(`检查中表` function).
The complete semantics on the Lua side (four levels `state`, `need` and `need_found`) are in `docs/13` §13.3a / §13.3b,
and the plugin-side usage is in `docs/12`.

---

## `src-tauri/src/native_menu.rs` (518 lines)

**Optional native system menu.** By default, Nota's self-drawn menu is used; after the appearance setting is switched to `system`, macOS uses
the menu at the top of the screen, and Windows/Linux use the window system menu; an empty tree uninstalls it, and creation failure falls back to the self-drawn menu.
The shape comes from the same source as the self-drawn menu (the same `MENUS`), see `docs/04` §2.1c.

### ⚠️ Use `cfg!`, not `#[cfg]`

```rust
if !cfg!(target_os = "macos") { return Ok(false); }
```

This way **this code still passes type checking on Linux development machines**. If written as `#[cfg(target_os)]`,
macOS-specific code would never have been compiled on development machines, and a pile of errors would explode all at once on packaging day.

### ⚠️ Accelerator conversion is the most error-prone part

| Input (`commands.ts`) | Output (muda) | Why |
|---|---|---|
| `Ctrl+S` | `CmdOrCtrl+S` | muda's `CTRL` on macOS is **the real Control key**, while the user presses ⌘ |
| `Alt+↑` | `Alt+Up` | Arrows **only recognize Code names** (`UP`/`ARROWUP`), **not the glyph `↑`**; `native_key()` is responsible for folding glyphs into names |
| `Ctrl+Shift+1`…`9` | `CmdOrCtrl+Shift+1` | Numbers accept literals and also accept `Digit1` |
| Unrecognized notation | `None` | **Return `None` instead of guessing**, and `日志!` records an entry (not printed by default, see `log.rs`) |

⚠️ **Grayed-out items never carry shortcuts** (`leaf_accel()` returns `None` for disabled items).
This is not to save effort: **AppKit includes even disabled items in shortcut matching** — a grayed-out `⌘C` will intercept system copy,
and a grayed-out `⌥↑/⌥↓` will intercept paragraph navigation.

### macOS has one extra application menu

`build()` inserts an app submenu at the very front (About / Services / Hide / Hide Others / Show All /
Quit) — that is the macOS rule; without it, "About" and "Quit" have nowhere to live.
**Only insert on macOS**; inserting on other platforms adds an inexplicable extra column.

### Tests (7)

| Test | What it watches |
|---|---|
| `全部键位都转得出来` | 50 pairs of **hand-copied** `accel → muda 串`, not one may be missed. ⚠️ The source copied from is `grep -c "accel:" src/ui/commands.ts` (on 2026-09-23, three editing modes changed this number from 48 to 50) |
| `手抄的表和_commands_ts_一样多` | The table above matches the count in `commands.ts` — **adding a menu item and forgetting to add a test will ring here** |
| `ctrl_转成_cmdorctrl_而不是真的_control` | The macOS trap above |
| `拿不准的一律不放行` | Unrecognized notation must return `None` |
| `灰掉的项不带快捷键` | The AppKit trap |
| `分隔线不看别的字段` | `"sep"` only outputs a separator line |

⚠️ Asserting `!"CmdOrCtrl+S".contains("Ctrl+")` **is wrong** — in `"CmdOrCtrl+S"`
there **really is** the substring `Ctrl+`. A comment is left in the test for this.

---

## `src-tauri/src/plugin/mod.rs` (817 lines)

Plugin host: **discover → load → dispatch**; the install/uninstall/disable/trust part was split off on 2026-09-25 into
`plugin/install.rs` (see the separate section below), and **the shapes shown to the frontend** were split off on 2026-09-29 into
`plugin/types.rs` (also see the separate section below); this file keeps **the entry points and `PluginHost` itself**.

### Key "why" points at the top of the file

1. **Deduplicate by `id`, not by directory name.** Directory names are a filesystem matter and users can change them arbitrarily; `id` is declared in the manifest
and is the name plugins use to reference each other. Deduplicating by directory name would cause things like "renaming a folder creates an extra copy of the plugin".
2. **One broken plugin must not drag down startup.** `LuaPlugin::load` **does not return `Err`**; a broken plugin leaves a
`Failed(原因)` record, and the UI lists it as usual and marks it red. Reason: plugins are third-party code installed by users themselves;
letting one incorrectly written Lua script turn into "the application cannot open" would leave users unable to even reach the UI to disable it.

### `pub struct PluginHost`

```rust
pub struct PluginHost {
    plugins: Vec<LuaPlugin>,
    installed: Installed,
    base: HostContext,
    extensions_enabled: bool,
}
```

`installed` is a **persisted** local ledger (`$XDG_CONFIG_HOME/nota/plugins.toml`): which plugins are on,
and what signature verification found when they were originally installed. ⚠️ Earlier this was an in-memory `HashSet<String>`, lost on restart,
and what users saw was "I clearly turned it off, why is it on again".

`base` is the `HostContext` needed to load plugins (**with the `plugin_id` column removed**). It is stored so that
plugins can still be loaded **at runtime**: when the user clicks "Enable" or installs a plugin from a file, `discover()` has long finished running,
and there is no second place to obtain things like `AppHandle`.

⚠️ **Disable = real unload** (the standard changed on 2026-09-25). The host's approach is to replace that plugin with
`LuaPlugin::disabled(清单)` — **not a single line of Lua runs**, and there is no Lua state. Therefore in `PluginHost`
there is **no** `disabled` set: the criterion is in `Installed::is_enabled` (it manages
the default "when not recorded, follow the build profile": debug profile on, release profile off). The cost is stated plainly: **re-enabling will
rerun `on_load`**, so plugins must be written to be idempotent themselves (`docs/11` §1.6.7).

| Method | Signature | Behavior / Failure |
|---|---|---|
| `discover` | `pub fn discover(resource_dir: Option<PathBuf>, base: &HostContext) -> Self` | See below. ⚠️ Read `plugins.toml` first; **a disabled plugin does not even get Lua created** (goes through `LuaPlugin::disabled`) — "turning it off means treating it as nonexistent" must count from this moment; if you only block when dispatching commands, `on_load` has already run |
| `list_info` | `pub fn list_info(&self) -> Vec<PluginInfo>` | Create a snapshot for each plugin. Decision order: **first check whether the user disabled it** (`is_enabled` false ⇒ `"disabled"`), then check `state` (`Loaded` → `"loaded"`, `Disabled` → `"disabled"`, `Failed(e)` → `("failed", Some(e))`). ⚠️ Disabled is judged **before** load state: it is the user's explicit action, and saying "disabled" is closer to the fact the user sees than saying "load failed". The other three items `origin` / `signature` / `key_id` are computed from the `installed` ledger and the directory location |
| `get` | `pub fn get(&self, id: &str) -> Option<&LuaPlugin>` | Find by id |
| `is_enabled` | `pub fn is_enabled(&self, id: &str) -> bool` | Ask `installed` (**already persisted**). ⚠️ **Returning `true` does not mean "usable"** — a plugin that failed to load is also `true`. It is "whether the user wants it", not "whether it can run" |
| `set_extensions_enabled` | `pub fn set_extensions_enabled(&mut self, enabled: bool)` | Global master switch. When turned off, run `on_unload` for each, replace with `LuaPlugin::disabled`, and reclaim the dev server/editor preview; **does not write `plugins.toml`**. When turned back on, restore enabled items from the original `installed` ledger |
| `set_enabled` | `pub fn set_enabled(&mut self, id: &str, enabled: bool) -> Result<()>` | No such plugin → `Err(other("没有这个插件：{id}"))`. **Both directions persist, and both are real install/uninstall**: enabling records first and then `LuaPlugin::load` (⚠️ only actually load when **there is currently no Lua state**; ones already running are not run a second time for nothing `on_load`); disabling records first, gives one `unload()` (so there is `on_unload`), then replaces with `LuaPlugin::disabled` |
| `call_command` | `pub fn call_command(&self, plugin_id: &str, command: &str, args: mlua::Value) -> Result<mlua::Value>` | First pass the three gates of `可调用的` (see below), then hand over to `LuaPlugin::call_command` |
| `find_command_owner` | `pub fn find_command_owner(&self, command: &str) -> Option<&str>` | Find the **first** plugin among **currently effective** plugins that registered this command. The implementation reads the registry's `nota_commands` table and then `contains_key`. ⚠️ When the registry cannot be obtained, `unwrap_or(false)` is treated as "none" — so plugins that failed to load will not be falsely reported |
| `panels` | `pub fn panels(&self) -> Vec<PluginPanel>` | Panels declared by all effective plugins. Call `读面板(&p.lua, id)` for each and then flatten. **This is the fix for BUG-13**: after mounting, the frontend **pulls** it, rather than waiting for an event push |
| `menus` | `pub fn menus(&self) -> Vec<PluginMenuItem>` | Same as above, for menu items. 📌 **Actually used by the frontend since 2026-09-24** (backlog item 42): the plugin column is inserted before `help`, and the command id is the synthesized `__plugin:<plugin>:<command>` |
| `panel_content` | `pub fn panel_content(&self, plugin_id: &str, panel_id: &str) -> Result<serde_json::Value>` | **Call now** that panel's `render` to get its content **at this moment**. ⚠️ It **will run the plugin's Lua**, so the caller must put it on a blocking thread (the `spawn_blocking` of `commands/plugin.rs`) — `render` often needs to start a git subprocess, and running it on the main thread means **freezing the UI** |
| `count` | `pub fn count(&self) -> usize` | Number of plugin **entries** (including failed and disabled ones); `lib.rs` startup log uses it |
| `unload_all` | `pub fn unload_all(&mut self) -> ()` | `LuaPlugin::unload()` one by one. Called when the window is destroyed. ⚠️ Disabled ones are in `Disabled` state and have no Lua; `unload()` is a no-op for them |
| `位置` | `fn 位置(&self, id: &str) -> Option<usize>` | The index of the plugin in `plugins`. `set_enabled` needs to replace a plugin in place, so this is needed |
| `上下文` | `fn 上下文(&self, id: &str) -> HostContext` | `base` plus this plugin's id. Used for **runtime loading** (enable / install new plugin) |
| `频道被占` | `fn 频道被占(&self, id: &str) -> Option<String>` | Is the event channel this id wants occupied by another plugin, and who is occupying it. The criterion is the same as the one in `discover` (`manifest::channel_id`). ⚠️ Extracted because **it must be checked again at install time** — the one installed first occupies it first, and the one installed later must be rejected; otherwise two plugins send events to the same channel and the frontend cannot tell who sent them ("one extra event" is the hardest symptom to investigate) |

**Private helpers (not in `impl`; they are module-level free functions):**

| Function | Signature | Description |
|---|---|---|
| `生效的` | `fn 生效的(&self) -> impl Iterator<Item = &LuaPlugin>` | **Loaded successfully and not disabled by the user**. Commands, panels, and menus **share the same criterion** — if each writes it separately, changing one and forgetting another will produce half-effective states like "disabled but still listed in the panel" |
| `读面板` | `pub(crate) fn 读面板(lua: &Lua, plugin_id: &str) -> Vec<PluginPanel>` | Read from the registry's `nota_panels`. ⚠️ It takes `&Lua` instead of `&LuaPlugin` **so that it can be pinned by test cases**: the root cause of BUG-13 is exactly that the writing side and the reading side do not match, and `LuaPlugin` requires `load` first (requires a real `AppHandle`) to obtain it |
| `读菜单` | `pub(crate) fn 读菜单(lua: &Lua, plugin_id: &str) -> Vec<PluginMenuItem>` | Same as above. ⚠️ The `prompt` in the menu item **only collects the shape here** (the menu entry is a raw table and cannot pass `PluginPrompt`'s `Serialize`); the panel button copy is collected on the frontend — **the field names in both copies must be identical**, see `PluginPrompt` |
| `读提示` | `fn 读提示(t: &mlua::Table) -> Option<PluginPrompt>` | ⚠️ **If `arg` is missing or empty ⇒ return `None`, and treat the entire `prompt` as unwritten** — even if asked, it cannot be sent out, so better not to ask. `label` empty → `"请输入"`; `placeholder` / `hint` empty → `""`; `secret` missing → `false` |
| `声明的` | `fn 声明的(lua: &Lua, reg: &str) -> Vec<mlua::Table>` | Read the array under a given registry name. **If the key does not exist, silently return an empty table** — whether the plugin did not request the capability or `on_load` failed midway, neither is an exception |
| `可调用的` | `fn 可调用的(&self, plugin_id: &str) -> Result<&LuaPlugin>` | Three gates: **exists / not disabled / loaded successfully**, **shared by command dispatch and panel content retrieval**. ⚠️ Extracting this is precisely to avoid "multiplying in two places": if each place writes its own copy, changing one and forgetting the other produces half-effective states like "disabled but the panel can still be pulled". ⚠️ **User disable is checked before load status** — disabling is an explicit user action, and saying "has been disabled" is closer to the fact the user sees than saying "load failed" |
| `REG_PANELS` / `REG_MENUS` / plugin UI events | `REG_PANELS = "nota_panels"`, `REG_MENUS = "nota_menus"`, `EVENT_PANEL_DIRTY = "nota:plugin-panel"`, `EVENT_PANEL_FOCUS = "nota:plugin-panel-focus"`, `EVENT_REVIEW = "nota:plugin-review"` | **Each is defined in exactly one place**. The writing side (`lua/api/ui.rs`) and the reading side must refer to the same string; splitting it into two literals creates another pair of "multiplied in two places". ⚠️ All three `EVENT_*` are **events** (the action "changed / please open"): the emitting side `ui.rs`, `ipc-events.ts::events` and the subscribing side `PluginDock.tsx` / `usePlugins.ts` / `ReviewPane.tsx` must be aligned in the same batch |

⚠️ The comment on `find_command_owner` explains that it only takes the first match: we will deal with it when two plugins actually compete for the same command name —
rather than inventing a set of priority rules nobody uses now, it is better to wait until there is a real need and decide according to the actual situation then.

⚠️ **Why `panels()` / `menus()` are "pull" rather than "push"**, see the `lua/api/ui.rs` file header and
`docs/07` BUG-13. In one sentence: registration happens **when the plugin loads** (startup phase), while frontend subscription happens **after mount**,
so pushing is bound to miss, and miss silently.

### The complete flow of `discover()`

```
seen: HashSet<String>              // 已占用的插件 id
channels: HashMap<String, String>  // 事件通道名 → 占了它的插件 id
roots = [user_plugins_dir()] ++ builtin_plugins_dirs(resource_dir)

for root in roots:                          // 用户目录**先扫** → "用户覆盖内置"是顺序的自然结果
  if !root.is_dir(): continue
  for manifest_path in find_manifests(&root):
    Manifest::load() 失败 → errors.push，continue      // 连 id 都不知道，只能单独记一笔
    if !seen.insert(id): continue                      // 同名插件，前面那个（用户的）优先
    channel = channel_id(id)
    if channels.insert(channel, id) 返回了前任 holder:
        → LuaPlugin::rejected(manifest, "事件通道 `plugin:{channel}:…` 已被 `{holder}` 占用：…")
        → continue
    否则 → LuaPlugin::load(manifest, HostContext { plugin_id: id, ..base.clone() })

errors 逐条 日志!("[nota] 插件清单读不了：{e}")（默认不打）
plugins.sort_by(id)                                   // 稳定顺序让界面上列表不跳
```

Four points to note:

- `user_plugins_dir().unwrap_or_default()` — when the user directory cannot be obtained, you get an **empty `PathBuf`**,
and if `is_dir()` is false it is skipped without error.
- The criterion for the **channel name collision** gate is "the normalized channel names are the same". Two **both valid**
ids `nota.git` and `nota-git` will occupy the same channel; once they collide, events can no longer be distinguished by sender (the hardest symptom to diagnose, "one extra event sent"),
so the later one is rejected outright and told so to its face. Because the user directory is scanned first, the user's copy wins.
- Because the user directory is scanned first, **user plugins can override built-in plugins** (with the same id, the built-in copy is not loaded at all).
- ⚠️ Plugins whose manifests cannot be read **only appear on stderr** and are invisible in the UI (without an id they cannot be attached to the list).

### `LuaPlugin::rejected`

See `lua/mod.rs`.

### Tests

None. (The test cases for install/uninstall/signing follow the code, see `plugin/install.rs` below.)

---


## `src-tauri/src/plugin/types.rs` (277 lines)

**The shapes a plugin declares externally** (split out from `plugin/mod.rs` on 2026-09-29, which was 819 lines at the time):
`PluginInfo` / `信任记录` / `PluginPanel` / `PluginMenuItem` / `PluginPrompt` /
`ReviewKind` / `ReviewAction` / `ReviewState`。

The dividing line is "**is this a shape told to others, or the host's own action**" — this file is entirely the former:
field names must **cross IPC** (that string of `serde` attributes exists for this), or must be **compared literally**
elsewhere.

⚠️ So changing a field name here is **not** as simple as changing a Rust struct: the frontend (`bridge/types.ts`,
`ui/panel-nodes.ts`, `ui/plugin-prompt.ts`) and the Lua written by plugin authors all speak in terms of these names,
so a change must be made **in both places in the same batch**; otherwise the symptom is "that column in the UI is always empty" with no error.

⚠️ In `mod.rs`, `pub use types::*;` **re-exports this file as-is**, so
old paths like `crate::plugin::PluginInfo` are unchanged by a single character — splitting the home does not move the house number.

⚠️ Those **constants `REG_PANELS` / `REG_MENUS` / `EVENT_PANEL_DIRTY` / `EVENT_REVIEW`
stayed in `mod.rs`** and did not come along: they are also "two places must say the same string", but that is a matter of **both sides of the host**
(the writing side `lua/api/ui.rs`, the reading side `mod.rs`), a different path from "the shape shown to the frontend".

### `pub struct PluginInfo`

```rust
#[derive(Debug, Clone, Serialize)]
pub struct PluginInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub authors: Vec<String>,
    pub license: String,
    pub capabilities: Vec<String>,
    pub entry: String,
    pub dir: String,
    pub state: String,
    pub error: Option<String>,
    pub origin: String,             // "builtin" / "user"
    pub signature: Option<String>,  // "verified" / "unknown" / "unsigned" / None
    pub key_id: Option<String>,
    pub removable: bool,
    pub langs: Vec<String>,         // 声明了哪些界面语言（空 = 不参与协商）
    pub lang: Option<String>,       // 此刻在用哪一份文案表（None = 没声明 langs）
    pub lang_ok: bool,              // 协商命中了没有
}
```

**A read-only snapshot for the frontend, excluding `Lua`** (this is why it can be `Serialize`, and also why it must exist —
`Lua` cannot be serialized, nor safely lent across threads).

| Field | Source / value |
|---|---|
| `state` | `"loaded"` / `"failed"` / `"disabled"` |
| `error` | The reason when `state == "failed"`, otherwise `None` |
| `dir` | `p.manifest.dir.display().to_string()` (absolute path, for display only) |
| `origin` | If `removable` is `true` then `"user"`, otherwise `"builtin"`. ⚠️ The criterion is the **directory location** (under `paths::user_plugins_dir()`), not "which one is scanned first" — in `discover` the user directory is scanned first, but that is **deduplication order**, not source |
| `signature` / `key_id` | From the ledger `Installed` (`plugins.toml`). ⚠️ `None` has two meanings: **built-in plugin** (never installed, no ledger entry) and **old records predating this mechanism**. Both appear in the UI as "unmarked" |
| `removable` | = `origin == "user"`. The frontend uses this to show/hide "Uninstall" — built-in plugins cannot be uninstalled (`卸` will reject) |
| `langs` / `lang` / `lang_ok` | The three cells of language negotiation (added 2026-09-25), from `LuaPlugin::语言`. See below |

⚠️ `state` is `String`, not an enum. On the frontend, `ipc.ts` writes it as a union type
`"loaded" | "failed" | "disabled"`; the literals on both sides must match — adding a state requires changing two places.

### ⚠️ The three language cells: the criterion only looks at `langs` and `lang_ok`

| Cell | Meaning | What the UI does with it |
|---|---|---|
| `langs` | The language declared in the manifest (empty = **does not participate in negotiation**) | When empty, **do not show** "This plugin does not support your language" — that is an old plugin, and it only claims the one language it hardcodes |
| `lang` | Which table is currently in use (the tag of `lang/<tag>.toml`); `None` = no `langs` declared | For the settings page / diagnostics |
| `lang_ok` | Whether negotiation hit | `langs` non-empty and this is `false` ⇒ show that notice |

⚠️ **Do not guess again on the frontend based on `lang`** — something like "declared `zh-CN` but that file is missing" is known only to the host
(`lang_ok` **does not check whether the file exists**, see `lua/api/i18n.rs`).
⚠️ All three paths `LuaPlugin::load` / `rejected` / `disabled` **must carry `语言`**
(the latter two do not run plugin code, but the snapshot must have the value — the name on that row in the UI depends on it).

### `pub struct ReviewState(pub Mutex<HashMap<String, String>>)`

**The cell laid out in the editor area** (added 2026-09-25). `set(plugin, Some(panel))` lays it out,
`set(plugin, None)` puts it away, `get(plugin)` asks about a given plugin, `current()` asks who is currently laid out.

⚠️ **It does not go into `PluginHost`, for the same reason as `DevServerState` but stronger**: `nota.ui.review` runs
**in the middle of a plugin call**, when the `plugins` lock is being held (`commands/plugin.rs::nota_plugin_call`)
— writing into `PluginHost` means **waiting on itself, deadlocking on the spot**.
So it has its own `manage` (`lib.rs`), and the "back to the main text" command (`nota_plugin_review_close`)
therefore **does not need the `plugins` lock**: the user can still get out while a plugin is stuck.

⚠️ **The editor area has only one cell**: laying out a new one clears the table first and then inserts (only then does `current()` not have to choose between two faces,
`HashMap` has no order, and the chosen one would change **randomly**). And "put away" **only puts away its own cell** —
otherwise plugin A closing its own preview would close B's.

### `pub struct PluginPanel` / `PluginMenuItem` / `PluginPrompt`

All three are **read-only snapshots for the frontend** (`Serialize`), with field names corresponding one-to-one to `ipc.ts`,
⚠️ **two hand-copied definitions**.

```rust
pub struct PluginPanel {
    pub plugin: String, pub id: String, pub title: String,
    pub icon: Option<String>,
    /// `right`（默认）/ `left`。认不出的值前端当地址用，宿主不拦。
    pub location: String,
}

pub struct PluginMenuItem {
    pub plugin: String, pub label: String,
    /// 点下去要调的**命令名**，前端拿去配 `nota_plugin_call(plugin, command)`
    pub command: String,
    pub menu: String,                        // plugins / file / format …
    pub accelerator: Option<String>,
    pub prompt: Option<PluginPrompt>,        // None = 直接跑
}

pub struct PluginPrompt {
    pub arg: String,                         // 填的值放进 args 的哪个键
    pub label: String, pub placeholder: String, pub hint: String,
    pub secret: bool,                        // 画成密码框；⚠️ 只遮屏幕
}
```

⚠️ `PluginPanel` **does not contain `render`** — `render` is a function and lives only in the registry.
The manifest answers "what panels exist", the content answers "what this panel looks like now", **two questions, two paths**
（[docs/12](12-plugin-runtime.md) §4.6）。

⚠️⚠️ **`PluginPrompt` has two implementations, and the field names must be identical**: the menu item copy is in **`mod.rs`**
(`读提示`, because the registry stores a raw table that cannot pass `Serialize`; **the structure itself is in this file**); the panel button copy is in
**the frontend** (`ui/panel-nodes.ts::提示`) — panel content goes through `剥成_json`, which only guarantees "it is JSON,
has a limit" and **does not recognize shapes**. Both paths eventually converge into `ui/plugin-prompt.ts::问参数`,
so if field names or default values differ, **the same `prompt` written in a menu and written on a panel will behave in two different ways**.


## `src-tauri/src/plugin/install.rs` (419 lines)

The implementation of the four things **install / uninstall / disable / trust** (split out from `mod.rs` on 2026-09-25).

### Why a separate file

`mod.rs` holds "**what is installed, how it is discovered, how it is dispatched**" — the normal runtime state; this file holds
"**where plugins come from, how they disappear**" — actions the user clicks occasionally, and it is far more complex than the normal-state half
(unpacking, signature verification, temp directories, `rename`, rollback, ledger). Together the two blocks are nearly 950 lines, close to
the 900-line limit in `docs/09` §4, so we cut along this seam.

⚠️ **These are still methods of `PluginHost`** (writing `impl` in a submodule is allowed: private fields and methods
are visible to submodules), not a separate type — what install/uninstall needs to change is exactly the host's tables, and a separate type would instead
have to expose them.

⚠️ Those three free functions (`在用户目录里` / `把包写进` / `搬进落点`) are peeled out so that
**they can be pinned by test cases**: they do not touch a single byte of host state, and the rollback section `搬进落点` is the part of the whole flow
most prone to error and hardest to verify by hand (3 of the 4 test cases pin it).

### Methods

| Method | Signature | Behavior / failure |
|---|---|---|
| `装` | `pub fn 装(&mut self, 来源: &Path) -> Result<String>` | Install a `.nota-plugin` (or give a directory directly). Returns its id. Order see below |
| `装_检查完再搬` | `fn 装_检查完再搬(...) -> Result<...>` | The cut that separates "checks that can fail" from "touching the disk" |
| `装_记账并加载` | `fn 装_记账并加载(...) -> Result<...>` | Moving is done: `installed.记来路` + `set_enabled(true)`, then read the manifest once more from the final directory to `LuaPlugin::load` |
| `卸` | `pub fn 卸(&mut self, id: &str) -> Result<()>` | `unload()` → `remove_dir_all` → delete from `plugins` → `installed.忘掉(id)`. ⚠️ **Anything not under `user_plugins_dir()` is rejected outright** — built-in plugins cannot be uninstalled, and the UI relies on `PluginInfo::removable` to decide whether to show that button |
| `信` | `pub fn 信(&mut self, id: &str) -> Result<()>` | Write this plugin signer's fingerprint into the trust table (TOFU). **Can only be called after installation** — at install time we do not guess whether the user trusts it |
| `信任表` | `pub fn 信任表(&self) -> Vec<信任记录>` | List "trusted signers" for the UI. `nota_plugin_trust_list` uses it |

### Free functions

| Function | Signature | Description |
|---|---|---|
| `在用户目录里` | `pub(super) fn 在用户目录里(dir: &Path) -> bool` | The sole criterion for `origin` / `removable`, also used by `卸` as a gate |
| `把包写进` | `fn 把包写进(包: &package::包, 目标: &Path) -> Result<()>` | Write the unpacked package into a directory (**creating intermediate directories**). Written to a temp directory, so failure does not dirty the destination |
| `搬进落点` | `fn 搬进落点(临时: &Path, 落点: &Path) -> Result<()>` | The placement step: first `rename` the old one to `.旧-<pid>`, move the new one `rename` in, delete the old one; on midway failure **move the old one back**. ⚠️ This is the **entire implementation** of "a failed upgrade should not also destroy the user's original plugin" |

### Why `装` is in this order

**Do all checks that can fail first, then touch the disk.** Every step can fail (bad package, signature mismatch, id collision,
directory not writable); if you write while checking, a failed install leaves behind a half-finished plugin directory — and what the user sees
is only "install failed", while the next startup has an extra erroring plugin. So always **unpack to a temp directory first, and only after all checks pass
move it over** (the move is a single `rename`, atomic within the same filesystem).

Order of criteria: read package → manifest (id determines destination and whether to reject) → channel name collision (`频道被占`) →
verify signature → write temp → move into destination → ledger → load.

⚠️ **Signing is "verify then record", not "no trust means no install".** There is only one hard rejection: **signed but verification fails**.
Unknown signers can still be installed, just with an extra "Trust" button on the row. The user- and author-facing explanation is in `docs/11` §1.6,
and changing the flow here requires changing that section as well.

⚠️ **The plugin's own settings file** (`plugin-settings/<id>.toml`, where the AI plugin's API key lives)
**is left untouched**: that is the user's property, not part of the plugin. After an upgrade the key still works as before.

### Tests

4 cases: `搬进落点会换掉旧的`, `搬进落点对全新安装也成立`, `搬不动的时候把旧的原样留下`,
`写包会补出中间的目录`. ⚠️ **All are `搬进落点` / `把包写进`** — `装` itself requires `AppHandle`
(`LuaPlugin::load` does not produce `Err` but needs a host context); the end-to-end part is verified by hand-clicking + isolated XDG.

## `src-tauri/src/plugin/package.rs` (727 lines)

The implementation of the `.nota-plugin` **format**: **unpacking, digest computation, signature verification**. ⚠️ The trust store section was split out on 2026-09-29 into
`plugin/trust.rs` (see the separate section below).
The package itself is a zip (see the author-facing side in `docs/11` §1.6).

⚠️ **It only unpacks, never installs, and never packages or signs.** Packaging and signing are **author-side** matters, in
`tools/pack-plugin.py` (requires `openssl`); on the host side there is not a single signing action —
**the private key never comes onto this machine**.

### Types

| Type | Description |
|---|---|
| `包文件` | One member: path + content. ⚠️ The path must also pass `路径合法吗` |
| `包签名` | The section in `nota-signature.toml`: algorithm / `key_id` / public key / signature / `signed_at` |
| `包` | An unpacked package: member table + optional signature block |

### Methods

| Method | Signature | Behavior / failure |
|---|---|---|
| `从zip` | `pub fn 从zip(bytes: &[u8]) -> Result<Self>` | Unpack a zip. **Four limits**: 32 MiB total, 16 MiB per file, 2048 entries, 512-byte names — to prevent zip bombs |
| `从目录` | `pub fn 从目录(root: &Path) -> Result<Self>` | Development-mode directory plugins go through this (no signature block) |
| `从文件们` | `fn 从文件们(…) -> Result<Self>` | ⚠️ **Strip `nota-signature.toml` here** — the digest is computed over "everything except the signature block", which cannot participate itself (otherwise it is self-referential), and therefore **the signature block never lands in the install directory** |
| `摘要` | `pub fn 摘要(&self) -> [u8; 32]` | Entries **sorted by path** → each entry concatenated with `路径 UTF-8 ＋ 0x00 ＋ sha256(内容)` → overall sha256. ⚠️ **This rule has two independent implementations** (Rust here, Python on the author side); changing one side requires changing both, criterion see `docs/06` §5.16 |
| `找` | `pub fn 找(&self, 路径: &str) -> Option<&[u8]>` | Get a member by path |
| `验签` | `pub fn 验签(&self, 信任库: &信任库) -> Result<Signature>` | Three outcomes see below. ⚠️ **`Err` has only one case**: "signed but verification fails" |
| `公钥base64` | `pub fn 公钥base64(&self) -> String` | Used by the "Trust" button (after installation the original package is no longer at hand) |

### Free functions

| Function | Signature | Description |
|---|---|---|
| `读一个包` | `pub fn 读一个包(path: &Path) -> Result<包>` | `.nota-plugin` / `.zip` go through unpacking, directories go through `从目录` |
| `像包文件` | `pub fn 像包文件(path: &Path) -> bool` | Suffix criterion (`.nota-plugin` / `.zip`) |
| `路径合法吗` | `pub fn 路径合法吗(名: &str) -> Result<String>` | Reject member names that are absolute paths, `..`, or drive letters — anything that **escapes the target directory**. ⚠️ Has test cases (`包里的路径跳不出目标目录`) |
| `拼落点` | `pub fn 拼落点(目标: &Path, 路径: &str) -> PathBuf` | Member name → destination path (passes `路径合法吗` first) |
| `今天` | `pub fn 今天() -> String` | Used by the `added_at` column of the trust table. **Uses only `std`** (`SystemTime` + `年月日`), does not pull in `chrono`, does not touch `unsafe`. ⚠️ **Computes today in UTC**; the reason and cost are written in that comment |
| `年月日` | `fn 年月日(天: i64) -> (i64, u32, u32)` | "Days since 1970-01-01" → Gregorian year/month/day (Howard Hinnant's `civil_from_days`). ⚠️ Uses `div_euclid` / `rem_euclid`, and **negative day counts (before 1970) are also computed correctly** — we will never actually compute such dates, so this can only be pinned by test cases |

### Three outcomes: `verified` / `unknown` / `unsigned`

| Outcome | When | How the host handles it |
|---|---|---|
| `Verified` | Signature verifies, **and** the public key's fingerprint is in the trust store | Install as usual, mark "Verified" on the row |
| `Unknown` | Signature verifies, **but** the fingerprint is not in the trust store | **Install anyway**, mark "Unknown signer" on the row, and provide a "Trust" button |
| `Unsigned` | There is no signature block in the package | **Install anyway**, and mark it "unsigned" on the row. ⚠️ **There is no "Trust" button** (there is nothing to trust) |

⚠️ **The only hard rejection is "signed but verification fails"** (`Err`). This has repeatedly been misread as "if it is not trusted, do not allow installation",
Both statements are written in `docs/11` §1.6 and in the cell for `docs/10`.

⚠️ **The `key_id` in the package is only for humans to read**: during signature verification, the public key is used to **recompute the fingerprint and compare it with that one**,
and if they do not match, it is rejected — otherwise, changing a `key_id` would allow impersonating the key that someone else already trusts.
(Use case: `改_key_id_冒充信任的钥匙要拒`.)

### Tests

14 cases: unpacking / digest (order-independent, signature block does not self-reference) / one case for each of the three outcomes / reject if a single byte is changed /
reject impersonation by changing `key_id` / paths cannot escape the target directory / limits / trust store read/write and treating a bad file as an empty table /
date conversion and the shape of `今天`. ⚠️ **Before this batch, the test cases for this file had never been compiled**
(`plugin/mod.rs` is missing `mod package;`), see the paragraph above §6.

---

## `src-tauri/src/plugin/trust.rs` (182 lines)

Table of trusted signing public keys (TOFU): **which authors have been trusted** (split out from `plugin/package.rs` on 2026-09-29,
which was 875 lines at the time). Persisted at `$XDG_CONFIG_HOME/nota/trusted-keys.toml`.

The split line is "**the package itself (unpacking, computing the digest, verifying the signature) / whom to trust**": the former is arithmetic on **bytes**,
while the latter is **a statement by the user** — it has `save()`, a date, and a list for the UI, and has nothing to do with zip
whatsoever.

⚠️ In `package.rs`, `pub use trust::*;` is re-exported, so old paths such as `package::信任库::load()`
are unchanged by a single character (both `plugin/install.rs` and `plugin/export.rs` call that path).

### Shape and persistence

The shapes of `信任的钥匙` / `信任库`, the persisted form of `[keys.<指纹>]`, why what is stored is the **public key** rather than
the fingerprint itself, and the reason why a "**trust any signature**" tier **must not** be added are all written in `docs/03` §7.6②.
This file records only one sentence: `记下` will conveniently fill in `added_at` (`今天()`), while **the test cases use the
`记下不落盘` split out from the same file** — `save()` writes the **user's real** trust table, which test cases must not touch (the test cases remain in
`mod tests` of `package.rs`; they did not move along when the split happened on 2026-09-29: they test "whether signature verification accepts this key",
and the entry point is `包::验签`).

---

## `src-tauri/src/plugin/installed.rs` (344 lines)

**Installation ledger**: `$XDG_CONFIG_HOME/nota/plugins.toml`. The question it answers is
"**on this machine**, which plugins are enabled, and what did signature verification produce when they were originally installed".

⚠️ This is **two different things** from the trust store (`plugin/trust.rs`, `trusted-keys.toml`); do not mix them up:
that one answers "whose signature counts", while this one answers "what is installed here, and is it enabled".
The shapes and lifecycles of both tables are written together in `docs/03` §7.6.

### Types

| Type | Description |
|---|---|
| `Signature` | `Verified` / `Unknown` / `Unsigned`, with `说明()` (the Chinese sentence for the UI) |
| `PluginRecord` | The ledger entry for one plugin: `enabled` + `signature: Option<Signature>` + `key_id: Option<String>` + `public_key: Option<String>` |
| `来路` | The three things produced by signature verification at install time, written in one go by `记来路` |
| `Installed` | `map: BTreeMap<id, PluginRecord>` + a `没记过: bool` (= "whether it is enabled when there is no record") |

### Methods

| Method | Signature | Behavior / failure |
|---|---|---|
| `没记过时开不开` | `pub fn 没记过时开不开() -> bool` | ⚠️ `cfg!(debug_assertions)`: **debug build = on, release build = off**. Therefore **deleting this file = factory reset**, which is intentional (`docs/11` §1.6) |
| `从文本` / `从文本_按当前档` | `pub fn 从文本(text: &str, 没记过: bool) -> Self` | ⚠️ If it cannot be read, treat it as having no record (fall back to the default based on build profile) — **a bad file should not prevent the app from opening** |
| `load` / `save` | `pub fn load() -> Self` / `pub fn save(&self) -> Result<()>` | Persist. ⚠️ **Test cases that need to verify `save()` must switch roots** (`XDG_CONFIG_HOME`): it writes the user's **real** one |
| `is_enabled` / `record` / `记过没有` | … | Three read-only queries. ⚠️ `record` returns `Option<&PluginRecord>` — **`None` (no record) and `signature: None` (this field is absent in an old record) are two different things**, and the latter **is not equal to** `Unsigned` |
| `取或建` | `fn 取或建(&mut self, id: &str) -> &mut PluginRecord` | For internal use. ⚠️ A newly created record **does not carry** a signature conclusion (`signature: None`), which is not "unsigned" |
| `set_enabled` | `pub fn set_enabled(&mut self, id: &str, on: bool) -> Result<()>` | Persist disable/enable |
| `记来路` | `pub fn 记来路(&mut self, id: &str, 来路: 来路) -> Result<()>` | Record after installation: conclusion + fingerprint + public key are **written together**, not split into three persistence operations |
| `忘掉` | `pub fn 忘掉(&mut self, id: &str) -> Result<()>` | Called when uninstalling. ⚠️ **Also forget the "was toggled" record** — if kept, installing the same id again next time would inexplicably inherit the previous toggle |
| `公钥指纹` | `pub fn 公钥指纹(public_key: &[u8; 32]) -> String` | Hexadecimal of the first 8 bytes of `sha256(公钥)`, 16 characters |

### Tests

8 cases: one for each of the two default values, recorded values follow the record, the fingerprint is determined only by the public key, what is written can be read back (the shape is for humans),
for an unsigned package all three provenance columns are empty, forgetting also forgets the toggle.

---

## `src-tauri/src/plugin/manifest.rs` (674 lines)

Parsing and validation of the plugin manifest (`plugin.toml`). The file header contains a complete manifest example and the meaning of each field.

### `pub const NOTA_PLUGIN_API_VERSION: PluginApiVersion = PluginApiVersion::new(2, 8);`

The current host API is `v2.8`. API versions use `vMAJOR.MINOR`. Minor releases
are backward compatible; major releases are not. A plugin is accepted only when
its major matches the host and its minor is not newer than the host minor.

**When the number should be changed** (the criterion is written above the constant):

| Change | Change the number? |
|---|---|
| **Add** backward-compatible members to the `nota.*` table on the Lua side | **Minor** (old plugins still run, new plugins can require the added surface) |
| **Rename** a `nota.*` member, or **change its semantics** | **Yes** (old plugins will silently get something else) |
| Add or remove values in `capabilities` and make them affect admission | **Yes** |

⚠️ **1 → 2 is the third case** (2026-09-25): `process.devserver` and `ui.open_url` were added
as two values. They **do not affect old plugins** (old plugins cannot request them and will not request them), but according to the criterion above
**the number was still changed** — the reason is the same as "do not use `>=`": **the number is a single overall promise**,
and once it is split into "sometimes strict, sometimes loose", authors have to remember which changes change the number and which do not,
and the symptom of remembering wrong is **a plugin silently changing behavior on someone else's machine**. **At the time, those two** built-in plugins were changed to 2 in the same batch (⚠️ `slidev` was only split out on 2026-09-25; it was born as 2; `stats` (called `heartbeat` when added, 2026-09-26) was 2 in the same batch).

### `pub enum Capability`

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Capability {
    #[serde(rename = "document.read")]    DocumentRead,
    #[serde(rename = "document.write")]   DocumentWrite,
    #[serde(rename = "fs.read")]          FsRead,
    #[serde(rename = "fs.write")]         FsWrite,
    #[serde(rename = "process.git")]      ProcessGit,
    #[serde(rename = "process.devserver")] ProcessDevServer,
    #[serde(rename = "network.http")]     NetworkHttp,
    #[serde(rename = "ui.notify")]        UiNotify,
    #[serde(rename = "ui.open_url")]      UiOpenUrl,
    #[serde(rename = "ui.panel")]         UiPanel,
    #[serde(rename = "ui.menu")]          UiMenu,
    #[serde(rename = "settings.own")]     SettingsOwn,
}
```

⚠️ Note that `rename_all = "snake_case"` is **misleading** — every variant has an explicit
`#[serde(rename = "…")]`, and the actual name is the dotted form such as `document.read`. When adding or removing variants, write the rename accordingly.

| Variant | Spelling in the manifest | Meaning / current status |
|---|---|---|
| `DocumentRead` | `document.read` | Read the current document's text, path, title, revision, dirty |
| `DocumentWrite` | `document.write` | Modify the current document (replace the whole text / append) |
| `FsRead` | `fs.read` | Read files in the workspace |
| `FsWrite` | `fs.write` | Write/delete files in the workspace |
| `ProcessGit` | `process.git` | Start a `git` subprocess. **Only the git command is allowed**, not a general subprocess |
| `ProcessDevServer` | `process.devserver` | Start **the one** development server command declared in the `[devserver]` section of the manifest, and embed it in the panel. ⚠️ **Same criterion as `process.git`**: what is allowed is "that one command", not "any command". Without a `[devserver]` section, nothing can start (the entire `nota.devserver` table is `nil`) |
| `SystemExec` | `system.exec` | Install `nota.process`; only the three whitelisted commands may run, inside the workspace cwd fence and bounded timeout. |
| `NetworkHttp` | `network.http` | Install `nota.http`. HTTPS needs this capability only. Any plain HTTP URL additionally needs `allowInsecureHttp = true` in `[plugin]`. |
| `UiNotify` | `ui.notify` | Show notifications |
| `UiOpenUrl` | `ui.open_url` | Open the user's **system browser** to a `https://` address. ⚠️ **Only `https` is accepted**: this is the only opening through which "a plugin can make the user leave Nota"; allowing `http`/`file`/custom schemes would amount to providing a way to send the user elsewhere. What the plugin wants to say should still be said in `nota.ui.notify`; this is only for "go to the official website to read the docs" |
| `UiPanel` | `ui.panel` | Register a sidebar panel |
| `UiMenu` | `ui.menu` | Add entries to the menu. ⚠️ **Requesting it alone will not install `nota.ui`**, see `lua/api/mod.rs` |
| `SettingsOwn` | `settings.own` | Read and write the plugin's own settings section. `nota.settings` is provided only if installed; for the implementation see `lua/api/settings.rs` ([docs/13](13-lua-api.md) §10) |
| `DataOwn` | `data.own` | Install the legacy file-oriented `nota.data` directory API. |
| `State` | `state` | Install the structured per-plugin JSON store `nota.storage`. |
| `McpClient` | `mcp.client` | Install the outbound localhost MCP client `nota.mcp`; it does not create an inbound server. |

### `Capability::parse`

```rust
pub fn parse(s: &str) -> Result<Self>
```

Parse from the string in the manifest. **Unknown capabilities raise an error rather than being ignored** — silently ignoring them would become a silent degradation where "the plugin author thinks it was requested
but actually it was not". The error message is
`other("不认识的能力 `{other}`（见 docs/11 的能力表）")`.

### `pub struct PluginMeta`

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginMeta {
    pub id: String,
    pub name: String,
    #[serde(default = "default_version")] pub version: String,
    pub api: u32,
    #[serde(default = "default_entry")]   pub entry: String,
    #[serde(default)] pub description: String,
    #[serde(default)] pub authors: Vec<String>,
    #[serde(default)] pub license: String,
    #[serde(default)] pub capabilities: Vec<String>,
    #[serde(default)] pub langs: Vec<String>,
}
```

| Field | Required | Default |
|---|---|---|
| `id` | **Yes** | — |
| `name` | **Yes** | — |
| `api` | **Yes** | — |
| `version` | No | `"0.0.0"` |
| `entry` | No | `"main.lua"` |
| `description` / `license` | No | `""` |
| `authors` | No | `[]` |
| `capabilities` | No | `[]`. **Empty = purely declarative plugin** (only contributes menus/panels, does not touch documents or disk) |
| `langs` | No | `[]` (added 2026-09-25). **Not writing it = does not participate in language negotiation** — that plugin only claims the one language hardcoded in it, and the UI does not show it "This plugin does not support your language". ⚠️ **If written, it must contain `en`**, otherwise the entire manifest is **refused loading** |

⚠️ `capabilities` is `Vec<String>` rather than `Vec<Capability>`: because it must be possible to report at parse time
"which entry in the manifest is unrecognized", so **first `Capability::parse` each entry in `from_meta`**,
and the parse result is stored separately in `Manifest.capabilities`.

### `pub struct Manifest`

```rust
#[derive(Debug, Clone)]
pub struct Manifest {
    pub meta: PluginMeta,
    pub dir: PathBuf,
    pub capabilities: Vec<Capability>,
    pub devserver: Option<DevServerSpec>,
}
```

| Field | Meaning |
|---|---|
| `meta` | The original `[plugin]` section |
| `dir` | Plugin root directory (where `plugin.toml` is located) |
| `capabilities` | Capability enum **after parsing and deduplication** (the original strings in the manifest are still in `meta.capabilities`) |
| `devserver` | `[devserver]` section (added 2026-09-25). `None` = this plugin does not start a development server |

| Method | Signature | Behavior / failure |
|---|---|---|
| `entry_path` | `pub fn entry_path(&self) -> PathBuf` | `self.dir.join(&self.meta.entry)`. Does not check existence (checked in `run_entry`) |
| `load` | `pub fn load(path: &Path) -> Result<Self>` | Read file (failure → `Read{path, source}`) → `toml::from_str` (failure → `Manifest{file, reason}`) → take parent directory (none → `Manifest{file, reason: "plugin.toml 没有父目录"}`) → `from_meta` |
| `from_meta` (private) | `fn from_meta(meta, devserver, dir, file) -> Result<Self>` | **Six-step** validation, see below |
| `has` | `pub fn has(&self, cap: Capability) -> bool` | `self.capabilities.contains(&cap)` |

The six steps of `from_meta` (the order is the order in the code):

| # | Rule | On violation |
|---|---|---|
| 1 | `id` must not be empty | `Manifest{reason: "id 不能为空"}` |
| 2 | `id` may only use lowercase letters, digits, `.`, `-`, `_` | `Manifest{reason: "id `{}` 只能用小写字母、数字、`.`、`-`、`_`"}`. Note that **uppercase is not accepted**, nor is non-ASCII |
| 3 | `api` must equal `NOTA_PLUGIN_API_VERSION` | `PluginApiMismatch{id, wanted, have}` |
| 4 | `entry` must not contain `..`, and must not be an absolute path | `Manifest{reason: "entry `{}` 必须是插件目录内的相对路径"}`. The manifest comes with the plugin, so something like `entry = "../../../etc/passwd"` must be blocked at the door |
| 5 | `capabilities` is parsed entry by entry **and deduplicated** | The unrecognized entry → `Manifest{reason}` (the error text comes from `Capability::parse`) |
| 6 | When `langs` is non-empty, it **must contain `en`** | `Manifest{reason: "`langs` 里没有 `en`（现在写的是 {:?}）——英语是必须有的兜底…"}` |

⚠️ Rule 4 uses `contains("..")` rather than path-segment judgment, so a
legitimate script whose **file name** contains `..` (`a..b.lua`) will be falsely rejected. This is a "better strict than loose" tradeoff, not a vulnerability.

⚠️ Rule 6 **raises an error rather than "adding a `en`"**: if it were added, the author would never know they forgot the fallback language,
and users would see a screen of `nil` under some language (if `nota.i18n.text` cannot be obtained, it is `nil`). A broken contract must be stated on the spot.
⚠️ But **if a language is declared and `lang/<那个语言>.toml` is absent, no error is raised, and `ok` is not changed** —
that table is empty, so `text("…") or "…"` falls back to the original text written by the author. The UI sentence
"This plugin does not support your language" **is determined only by whether this language is present in the manifest** (the user's exact words were "if it is in the list, use it directly").
What should be caught is a lie at the **contract level** (`en` is absent from the declaration), not unfinished work.

### `[devserver]` section and `check_devserver`

The seven fields of `DevServerSpec` (`cmd` / `cmd_env` / `args` / `entry` / `probe_args` /
`probe_env` / `project_marker`) — for the meaning of each, see `docs/11` §2. Here only validation is described:

⚠️ **Both validations are about "out of bounds", not "written incorrectly"**:

| Case | Why it is out of bounds |
|---|---|
| `entry` contains path components | The host will join it into "the same directory as the document"; `../` or an absolute path means **letting the plugin write files to arbitrary locations**. ⚠️ The criterion is "**whether it contains path components**", not "whether it contains the `..` substring": `/etc/passwd`, `a/b.md`, and `a\b.md` must all be blocked, while a legitimate file name like `..x.md` **should not be falsely affected** — this is more accurate than the `meta.entry` rule (that one is `contains("..")`) |
| `process.devserver` is requested but there is no `[devserver]` section | **Capability idling**. Report it at load time; do not wait until the user clicks the button to discover that nothing can start |
| `[devserver]` is written but `process.devserver` is not requested | **Reverse idling**. That declaration will never be read; keeping it only makes the next person reading the manifest think it takes effect |

⚠️ `cmd` must not be empty (`"[devserver] cmd 不能为空"`) is also blocked at this step.
`DevServerSpec` itself has three methods: `command()` (the debug knob `cmd_env` takes precedence),
`entry_name(doc)` (replace `{doc}` with id, **accepting `u64` rather than `DocId`** — the manifest layer
should not know what a "document" is), `probe_args()` (default `["--version"]`).

### `pub fn channel_id(id: &str) -> String`

How the plugin id is written in the **event channel name**. Characters not in `[A-Za-z0-9_-]` are **all replaced with `-`**.
The returned string consists of `[a-z0-9_-]` and is always legal when inserted into `plugin:<id>:<名字>`.

Why it is needed: ids in the manifest allow `.` (`nota.git` and `nota.ai` are written this way, reverse-domain style),
while **Tauri event names only allow alphanumerics and `-` `/` `:` `_`** — a single dot makes `emit` report an error directly.
The symptom when this is hit is: the plugin loads "successfully", but as soon as it does `emit` it throws
`only alphanumeric, '-', '/', ':', '_' permitted for event names`，
and **it only blows up the first time this plugin emits an event**, so static code inspection cannot see it at all.

⚠️ Consequence of normalization: `.` / `_` and `-` are the same character in channel names, so `nota.git` and `nota-git`
will collide into the same channel. Both spellings are legal ids, and if they collide, events cannot be distinguished by sender, so
`PluginHost::discover()` treats the latter as a load failure rather than letting them silently mix together.

### `pub fn find_manifests(root: &Path) -> Vec<PathBuf>`

Find a plugin's manifest file in the "plugin directory". Two shapes are recognized, to save one level of nesting during development:

| Shape | Behavior |
|---|---|
| `<root>/plugin.toml` exists | **Return it directly, and do not scan further** |
| Otherwise | Iterate over each subdirectory of `root`, collect those in which `plugin.toml` **exists**, and finally `sort()` |

⚠️ "Return directly" in the first case means: if `<root>/plugin.toml` exists, `<root>/*/plugin.toml`
**are all ignored**. This is intentional ("this directory itself is one plugin" takes precedence over "this directory is a bunch of plugins"),
but it can be confusing when mixed — a directory is either a plugin itself or a collection of plugins, and cannot be both.

### Tests (5)

| Test name | What it pins down |
|---|---|
| `好清单能解析出能力` | The manifest of `api = 1` parsed successfully; when `entry` is absent it defaults to `"main.lua"`; `has(ProcessGit)` is true and `has(NetworkHttp)` is false |
| `通道名里的点要换成连字符` | `nota.git` → `nota-git`, `nota.ai` → `nota-ai`; `_` must be **preserved** (`a_b-c` unchanged); and assert one by one for `nota.git` / `a.b.c` / `x/y` / `带中文的` that the normalized result contains only legal characters |
| `api_版本不符要拒载` | `api = 99` yields `PluginApiMismatch { wanted: 99, have: 1 }` |
| `entry_不许逃出插件目录` | `entry = "../../evil.lua"` failed to load |
| `不认识的能力要报错而不是静默忽略` | `capabilities = ["fs.everything"]` errors, and the error message contains `fs.everything` |

---

## `src-tauri/src/lua/mod.rs` (557 lines)

Lua plugin runtime. **One plugin, one state.**

### Key "why" points from the file header

**Each plugin gets an independent `Lua`**, not one shared by all plugins. This brings three things:

1. **Isolation**: if one plugin crashes its script, nothing outside `pcall` can affect other plugins, nor the host;
2. **Capability gating is natural**: the `nota.document` table **exists only when the plugin has requested `document.read`/
`document.write`**—it is not "exists but errors when called". For a plugin that has not requested `process.git`,
the `nota.git` slot is simply `nil`; it cannot be written and cannot be bypassed;
3. **Unload = discard this `Lua`**, no reference counting needed, no need to track who still holds callbacks.

**Two gates of the sandbox**:

- **First gate (enumerated by this repo itself)**: `硬化的_lua()` explicitly opens only `coroutine` / `table` / `string` /
`utf8` / `math` (`fn 插件标准库()`), then sets `io`, `os`, `package`, `require`,
`dofile`, `loadfile`, `debug` one by one to `nil` (`const 必须为空的全局`).
⚠️ `loadfile`/`dofile` belong to the **base** library, and mlua loads the base library **unconditionally**,
so they cannot be turned off by `StdLib` alone; they **must be explicitly erased**.
- **Second gate (`lua/api/`)**: all external capabilities are provided **only** through the `nota.*` table, and each item is installed or not
according to the capability declared in the manifest.

⚠️⚠️ **This paragraph originally said "First gate (provided by mlua): `Lua::new()` loads only a safe subset of the standard library,
`io`/`os`/`debug`/`package`/`require` do not exist at all"—that was false (BUG-10, fixed 2026-09-22).**
mlua's `ALL_SAFE = StdLib((1 << 30) - 1)` contains bits 0–29; `IO`=bit2, `OS`=bit3,
`PACKAGE`=bit8 are all included; only bit31's `DEBUG` is excluded; its "safe" only means **cannot load C modules**.
So now we **no longer rely on the default value of `Lua::new()`**, but enumerate our own whitelist, with test cases pinning it down
(including a `mlua_的_default_safe_含_io_和_os` that specifically records this fact).

**Plugin entry convention**: the entry script is written as a module; both `on_load(nota)` / `on_unload()` are **optional**.
The whole chunk runs wrapped in `pcall` semantics—**a crashing plugin must not take down the host** (this is the opposite of Folio's C plugins:
there is no sandbox in the same process, so a plugin's segfault is the host's segfault).

### `pub struct HostContext`

```rust
#[derive(Clone)]
pub struct HostContext {
    pub app: tauri::AppHandle,
    pub documents: Arc<Mutex<DocumentStore>>,
    pub settings: Arc<Mutex<Settings>>,
    pub workspace: Arc<Mutex<Option<std::path::PathBuf>>>,
    pub plugin_id: String,
    pub 应用语言: String,
}
```

| Field | Description |
|---|---|
| `app` | Handle for emitting events to the frontend |
| `documents` / `settings` / `workspace` | **The same batch of `Arc`** as in `AppState` |
| `plugin_id` | The id of this plugin, included in error messages to locate who crashed. ⚠️ When `lib.rs` creates `base` it is an **empty string**; in `PluginHost::discover` each plugin is replaced with its own |
| `应用语言` | Which language the host is currently speaking (added 2026-09-25). ⚠️ It is a value **computed once at startup and never changes afterward**, not "a mirror of that cell in settings"—if the user changes the language in settings, it takes effect only after restart, and plugins read their own text tables according to this value at startup. So **do not change it at runtime**; that would create an intermediate state where "the shell speaks Chinese but the plugin speaks English" |

`Clone` is required (each closure needs `ctx.clone()` or `..base.clone()`).
⚠️ The file header again states the lock-order invariant: the lock acquisition order can only be `plugins → documents → settings`.

⚠️ **`HostContext` must be truly `AppHandle` and cannot be constructed**—so **the safety boundary cannot be written inside it**
(if written inside, it cannot be unit tested). `fs.rs`'s `resolve_in()` and `git.rs`'s `挑工作目录()` are both
stripped down to pure functions precisely for this reason.

### `pub struct LuaPlugin`

```rust
pub struct LuaPlugin {
    pub manifest: Manifest,
    pub lua: Lua,
    pub state: PluginState,
    pub 语言: crate::lua::api::i18n::语言包,
    has_unload: bool,
}
```

| Field | Description |
|---|---|
| `manifest` | Manifest |
| `lua` | The Lua state exclusively owned by this plugin. `commands/plugin.rs` accesses it directly for JSON↔Lua conversion |
| `state` | See below |
| `语言` | The text table this plugin is using this time (negotiation result + the table itself, added 2026-09-25). ⚠️ **Fixed at load time**; disabling/re-enabling **recomputes it**—the result is the same as last time (the app language has not changed), but the rule "re-enable = rerun `on_load`" requires it to be redone along with it |
| `has_unload` (private) | Whether the entry script exported `on_unload`. **Why not store `Function` itself**: mlua's `Function` carries the `'lua` lifetime and is awkward to put into a struct; so only the module table is stored in the registry, and this boolean `has_unload` decides whether to fetch it |

### `pub enum PluginState`

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PluginState {
    Loaded,
    Failed(String),
    Disabled,
}
```

| Variant | Meaning |
|---|---|
| `Loaded` | Loaded and ran `on_load` successfully |
| `Failed(String)` | Load failed, with reason. Must be shown in the UI—silently swallowing it would make people think the plugin is not installed |
| `Disabled` | ✅ **Actually constructed since 2026-09-25**: disable = real unload; the host replaces the plugin with `LuaPlugin::disabled(清单)` (**no Lua state**), and `list_info` then reports `Disabled`; at startup, those marked as disabled in `plugins.toml` also take this path. ⚠️ So disabling and then re-enabling will **rerun `on_load`**; plugins must be written idempotently (`docs/11` §1.6.7) |

### `LuaPlugin::load`

```rust
pub fn load(manifest: Manifest, ctx: HostContext) -> Self
```

Create the Lua state, install `nota.*` according to capabilities, and run the entry script. Flow:

0. `i18n::装(&manifest, &ctx.应用语言)` — **before creating the sandbox**, fix the text table (added 2026-09-25).
It only reads files in the plugin's own directory, independent of whether the script can run. ⚠️ **`state = Failed` plugins
also carry this table**—the name of that row in the UI depends on it (`PluginInfo.name` will be overridden by the reserved key
`name` in the table)
1. `硬化的_lua()` — ⚠️ **do not write back `Lua::new()`** (BUG-10). It creates `new_with(插件标准库())`
and erases globals outside the list to `nil` (the `base` library items that cannot be turned off rely on this step). Failure → dead state +
`Failed("{e}（沙箱建不起来，插件未加载）")`
2. `Self::install(&lua, &manifest, &ctx, &语言)` — failure → `{ state: Failed(e.to_string()), has_unload: false }`
3. `Self::run_entry(&lua, &manifest.entry_path())` — failure → same as above
4. Success → `{ state: Loaded, has_unload }`

**On failure it does not return `Err`**, but returns an instance of `state = Failed`—one broken plugin should not make the entire
startup flow fail; the UI still lists it and marks it red.

⚠️ In each of the `Failed` branches above, **`语言` must be included**—it is a field of `LuaPlugin`,
and omitting it will not compile (this is intentional: `PluginInfo.name` relies on it).

### `LuaPlugin::rejected`

```rust
pub fn rejected(manifest: Manifest, reason: String) -> Self
```

A plugin that is **not intended to be loaded at all**: the manifest is readable, but it competes with some plugin already present for the same event channel
(see the name-collision section of `PluginHost::discover`). The difference from a `load` failure is only "not even the Lua state needs to be created"
—to the UI the two are the same: a red-marked plugin row plus a reason. So this also goes through `Failed`, without creating another state.

### `fn install(lua, manifest, ctx, 语言) -> Result<()>` (private)

`api::build(lua, manifest, ctx, 语言)?` creates the `nota` table, then `lua.globals().set("nota", nota)`.
Failures are wrapped as `NotaError::Lua { plugin: manifest.meta.id.clone(), message }`.

⚠️ The fourth parameter `语言` was added on 2026-09-25: the `nota.i18n` table must be included when installing `nota`
with the **negotiated** text table. ⚠️ It **does not take it from `ctx`**—the `应用语言` in `ctx` is "which language the host is speaking",
whereas `语言包` is "which table this plugin uses this time"; there is a layer of negotiation in between (see `lua/api/i18n.rs`).

⚠️ The signatures of `rejected` and `disabled` each also gained one `应用语言: &str` (also 2026-09-25):
these two paths **run no plugin code**, but the `语言` field of `LuaPlugin` still needs a value
(the name of that row in the UI depends on it), so the negotiation is done once at the call site.
⚠️ What they create is a **dead state** `Lua` (`硬化的_lua().unwrap_or_else(|_| Lua::new())`)—
`state` is `Failed`/`Disabled`; the host will not run any plugin code in it, so the fallback path is fine.

### `fn run_entry(lua: &Lua, entry: &Path) -> Result<bool>` (private)

Run the entry script and return whether it exported `on_unload`.

1. `entry.is_file()` is false → `Err(other("入口脚本不存在：{path}"))`
2. Read the file (`Read{…}`)
3. `lua.load(&code).set_name(entry.to_string_lossy().as_ref())` — **use the real path as the chunk name**,
because Lua error messages include it; without it, errors only have line numbers and you cannot tell which file
4. `chunk.eval()` evaluates to the module value (failure → `Lua` error; the `plugin` field uses the **entry file path**)
5. Continue only when the module value is `Table`:
- `on_unload` in the `has_unload = ` table is a function
- Store the module table into the registry's `nota_module`: `unload()` retrieves it by this name.
**Not using globals** is because a plugin may legitimately override the global `nota`
- If the table has a `on_load` function, then `f.call::<()>(nota)` — signature `(nota)`, **passing the table itself as an argument too**,
so the script can `local M = {}; function M.on_load(nota) end` without relying on globals

⚠️ Two silent cases:
- The entry script `return` a **non-table** (e.g., forgot to write `return M`, and the chunk evaluates to `nil`) →
no error, `on_load` is not called, and the plugin is still `Loaded`. The symptom is "plugin loaded successfully but did nothing".
- The table has no `on_load` → likewise `Loaded` but with no behavior. **Both are legal usage**
(purely declarative plugins), but there will be no hint at all if written incorrectly.

### `LuaPlugin::unload`

```rust
pub fn unload(&self)
```

Before unloading, call `on_unload` (only if present), then this object is discarded and the Lua state is gone with it.
If `has_unload` is false, return directly; if `nota_module` cannot be fetched from the registry or is not a table, also return directly.

⚠️ **Errors during unload are only logged, not thrown**: `日志!("[nota] 插件 {} 的 on_unload 出错：{e}", id)` (`log.rs`, not printed by default; only appears with `NOTA_DEBUG=1`)—
the unload flow should not be blocked by the remains of one plugin. This also means failures of `on_unload` are invisible in the UI.

### `LuaPlugin::is_loaded`

```rust
pub fn is_loaded(&self) -> bool
```

`self.state == PluginState::Loaded`. `PluginHost::find_command_owner` uses it for filtering.

### `LuaPlugin::call_command`

```rust
pub fn call_command(&self, name: &str, args: mlua::Value) -> Result<mlua::Value>
```

Invoke a command registered by this plugin.

1. Fetch the `nota_commands` table from the registry — cannot fetch → `NotaError::Lua { message: "取命令表失败：{e}" }`.
⚠️ A plugin that failed to load never installed this table (it returned at the `install` step), so its
`call_command` must fail at this step—but `PluginHost::call_command` will first block it according to `Failed`
and never reach here
2. `commands.get(name)` — cannot fetch → `other("插件 {} 没有注册命令 `{name}`")`
3. `f.call::<mlua::Value>(args)` — failure → `NotaError::Lua { plugin, message }`

Note that both arguments and return values are `mlua::Value` (`args` one, returns one), **not multiple values**—
the plugin command convention is "take one table, return one value".

### Tests

**There are none in this file**; both test groups are in sibling files (both attached via `mod X;`):

| File | Count | What it tests |
|---|---|---|
| `lua/tests.rs` | 7 | Sandbox (BUG-10 regression) · whether built-in plugins can be compiled (every `.lua` under each plugin directory) · whether the `require` chain of multi-file plugins really works · capability whitelist |
| `lua/require_tests.rs` | 8 | Plugin multi-file (`require`, moved out 2026-09-27) |

⚠️ The reason for moving out was line count both times (`mod.rs` successively hit the 1000 and 800 lines),
with not a single character of content changed—both file headers say this sentence.

---

## `src-tauri/src/lua/api/mod.rs` (445 lines)

The `nota.*` table injected into plugins.

### Key "why" points from the file header

**One hard rule: install tables by capability, do not install empty shells.** If a plugin has not requested `document.read`, `nota.document`
is simply `nil`. **Do not** install a table that only reports "no permission" when called—that both prevents plugin authors from discovering
problems during development (it only blows up after they finish) and keeps "permission" as a runtime hint rather than a structural wall.

The only exceptions are the few **always available** things in this file (`log` / `command` / `event` / `diff` /
`i18n` / `version` / `plugin_id`): they touch neither documents nor disk; they are for the plugin to talk to itself and to the host,
or (`diff` / `i18n`) are **pure**—the former takes text in and gives text out, the latter only reads `lang/<tag>.toml` in the plugin's own directory
(reason see the paragraph at the top of `lua/api/i18n.rs`).

### `pub fn lua_err(e: NotaError) -> mlua::Error`

```rust
pub fn lua_err(e: NotaError) -> mlua::Error
```

Convert `NotaError` into a Lua error (`mlua::Error::RuntimeError(e.to_string())`).
Everything goes through this one place, so error messages always contain human-readable text. In the closures of `document.rs` / `fs.rs` / `git.rs`,
wherever "expected to return `mlua::Result` but got `NotaError`", it goes through this.

### `pub fn build(lua, manifest, ctx, 语言: &i18n::语言包) -> Result<Table, NotaError>`

Assemble the entire `nota` table. ⚠️ The fourth parameter was added on 2026-09-25 (`nota.i18n` must carry the negotiated text table).
What is installed, and under what conditions:

| Name under `nota.` | Installation condition | Content |
|---|---|---|
| `version` | **Always** | `env!("CARGO_PKG_VERSION")`, i.e., the host's version (today `0.1.0`) |
| `api_version` | **Always** | `NOTA_PLUGIN_API_VERSION`, i.e., `2` |
| `plugin_id` | **Always** | `manifest.meta.id` as-is (the dotted kind) |
| `log` | **Always** | The three functions `{ info, warn, error }`, each `日志!` to the host stderr. ⚠️ **The whole family outputs nothing by default** (2026-09-25, the same debug gate): plugins should not use it as user-facing messages; to speak, use `nota.ui.notify` |
| `command` | **Always** | `{ register(name, f) }` |
| `event` | **Always** | `{ emit(name, payload) }` |
| `i18n` | **Always** (added 2026-09-25) | `{ app_lang, lang, ok, text(key) }`. ⚠️ **No capability required**—the path is assembled by the host using the plugin's own directory; the plugin only supplies the key. See `i18n.rs` |
| `document` | `document.read` **or** `document.write` | See `document.rs` |
| `fs` | `fs.read` **or** `fs.write` | See `fs.rs` |
| `git` | `process.git` | See `git.rs` |
| `devserver` | `process.devserver` **and** the manifest has a `[devserver]` section | See `devserver.rs`. ⚠️ If either condition is missing it cannot be installed—that capability gates exactly the command in the section |
| `ui` | `ui.notify` **or** `ui.panel` **or** `ui.menu` **or** `ui.open_url` | See `ui.rs` |
| `http` | `network.http` | See `http.rs` (`get`/`post`/`request`) |
| `settings` | `settings.own` | See `settings.rs` (`get`/`set`/`all`) |

⚠️ `nota.diff` In that cell, the **two functions** come from two files: `parse` is in `diff.rs`,
`parse_unified` is in `unified_diff.rs` (added 2026-09-25). They **share the output shape**,
**but do not share a parser**—the input formats are fundamentally different (one is the fence agreed upon between the plugin and the model, the other is `git diff`
standard output).

📌 **Correction (2026-09-22)**: This line previously said "`ui.menu` existing alone will not install `nota.ui`"—that was
**true** at the time (the criterion missed `ui.menu`, see `docs/07` BUG-8), but it **has been fixed**. Now any **one** of the three capabilities
can install `nota.ui`. The fix was not to add a `||`, but to make the two layers of criteria **share the same source**:

```rust
const UI能力: [Capability; 4] = [
    Capability::UiNotify,
    Capability::UiPanel,
    Capability::UiMenu,
    Capability::UiOpenUrl,   // 2026-09-25 加：第四个 ui.*
];
fn 装_ui吗(manifest: &Manifest) -> bool { UI能力.iter().any(|c| manifest.has(*c)) }
```

⚠️ The shape of this pitfall: **two layers of criteria multiply**—inside the table, each method is checked once for "whether to install this function",
and outside the table, it is checked once for "whether to install the table itself". Each layer looks correct on its own, but if either layer misses one item, that capability is dead.
There are test cases pinning this down (including one that counts the number of criteria in `ui.rs`, see `docs/06` §6.1).
📌 **The array is "counted out", not "thought up"**: In the round when `api_version` grew from 1 to 2, `ui.open_url` was added,
so `ui.rs` now has **four occurrences** of `manifest.has(Capability::Ui…)`,
and the array must be 4—that test case (`ui_能力清单要和_ui_rs_对得上`) will blow up first.

⚠️ `nota.command` and `nota.event` are unrelated to capabilities—**a plugin with zero capabilities can still register commands
and emit events**. This is intentional (they are the basic means by which a plugin talks to the host, and they do not touch sensitive resources),
but "having no capabilities" does not mean "the plugin can do nothing".

📌 **Correction (2026-09-24)**: The two tables `nota.http` and `nota.settings` **used to be empty shells**—
they installed `not_implemented(...)`, and every call returned "not yet implemented (see docs/07 item N)".
That kind of honest error reporting was useful at the time (better than `attempt to index a nil value`, which would make people think their own
capability was not requested correctly and go troubleshoot for a long time), but an empty shell cannot solve the capability gap: AI plugins could therefore only preview and **could not persist keys**.
In this round (`docs/07` items 12 and 13), both were actually implemented, and the function `not_implemented`
**has already been deleted from the code** (`api/mod.rs` only has this historical comment left).

### `fn command_table(lua: &Lua, plugin_id: &str) -> Result<Table, NotaError>` (private)

`nota.command` — registers a command for the host/frontend to call.

- Create an empty table and store it in the registry's `nota_commands` (both `LuaPlugin::call_command` and
`PluginHost::find_command_owner` retrieve it by this name)
- `nota.command.register(name: string, f: function) -> ()`：
- `name` is empty → `RuntimeError("命令名不能为空")`
- **Overwriting with the same name must raise an error**: `RuntimeError("插件 {id} 重复注册命令 `{name}`")`.
Reason: it is most likely a copy-paste mistake that was missed; silent overwriting would make the author debug until dawn wondering "why does clicking this run another function"
- Otherwise `commands.set(name, f)`

⚠️ The signature of `register` is `(String, mlua::Function)`, **the second parameter must be a function**—
passing a table or string will yield Lua's own type error, not a message from the host.

### `fn event_table(lua: &Lua, ctx: &HostContext) -> Result<Table, NotaError>` (private)

`nota.event` — the **plugin → frontend** direction only (`emit`).

**This round only implements this one direction.** The frontend → plugin side is handled by commands (`nota.command.register`
is that path)—the two paths each handle one end and do not overlap.

- Event names are uniformly prefixed with `plugin:`: `format!("plugin:{plugin_id}:{name}")`,
so the frontend can tell at a glance that it comes from a plugin, and it will not collide with the host's own event names
- The `plugin_id` section **goes through `channel_id()`** (normalizing away dots), while the `name` section **is kept as-is**
- The payload goes through `lua_to_json()`, `app.emit(&channel, json)`; on failure →
`RuntimeError("发事件 {channel} 失败：{e}")`
- ⚠️ When there are no listeners, `emit` **succeeds silently**—the plugin emitted an event that nobody received, and there is not a trace in the logs

### `fn 装_ui吗(manifest: &Manifest) -> bool` (private)

**Any one** of `ui.notify` / `ui.panel` / `ui.menu` / `ui.open_url` counts (`const UI能力`).
⚠️ The reason for pulling it out separately is **BUG-8**: `build()` requires a real `AppHandle`, which cannot be constructed in a test case,
and this check is pure and is exactly the one that most needs to be pinned by a test case. See the `lua/api/ui.rs` section for details.

### `fn set(r: mlua::Result<()>, _lua: &Lua) -> Result<(), NotaError>` (private)

`Table::set` returns `Result<()>`, and writing it chained would be very ugly. This converts `mlua::Error` into `NotaError`
so that `?` can run all the way through. The second parameter `_lua` is an unused placeholder.

### `pub fn mlua_to_nota(e: mlua::Error) -> NotaError`

```rust
pub fn mlua_to_nota(e: mlua::Error) -> NotaError
```

`NotaError::other(format!("Lua：{e}"))`. All four submodules use it as `.map_err(mlua_to_nota)?`.

### `fn value_to_text(v: &Value) -> String` (private)

Renders a Lua value into human-readable text (used by `nota.log.*`). `nil` / `bool` / `int` / `number` /
`string` each have their own rendering, **everything else uniformly uses `format!("{other:?}")`**—so printing a table yields
Rust's Debug representation (like `Table(0x…)`), not the contents. To print the contents, you must `tostring` yourself or
serialize it.

### `pub fn lua_to_json(lua: &Lua, v: Value) -> mlua::Result<serde_json::Value>`

```rust
pub fn lua_to_json(lua: &Lua, v: Value) -> mlua::Result<serde_json::Value>
```

Lua value → JSON, used for sending across IPC.

| Lua | JSON |
|---|---|
| `Nil` | `Null` |
| `Boolean` | `Bool` |
| `Integer` | `Number` |
| `Number` | `Number::from_f64(n)`, **falls back to `Null`** when `from_f64` fails (NaN/Inf) ⚠️ |
| `String` | `String` |
| `Table` | see below |
| Others (functions, threads, userdata) | `String(format!("{other:?}"))` ⚠️ |

Table determination: **Is it an array or a dictionary? Lua only has tables; this is determined by "whether there are consecutive integer keys 1..n".**
Use `t.raw_len()` (does not trigger the `__len` metamethod):

- `raw_len() > 0` → `raw_get` each one by `1..=len` into `Array`
- Otherwise → iterate over `pairs`, **only collecting `String` keys**, into `Object`

⚠️ Three pitfalls:
1. **An empty table becomes `{}` (object), not `[]`.** A plugin sending an empty array will arrive at the frontend as an empty object,
and the frontend's `Array.isArray` check will be falsy. To send an empty array, you must explicitly provide a placeholder or use another representation.
2. **When `raw_len() > 0`, the hash part is entirely dropped.** A table that has both `[1]` and `["a"]` will **silently**
keep only the array half.
3. `raw_len` is only accurate when the sequence **has no holes**. Whether `raw_len` of `{[1]="a", [3]="c"}` is 1 or 3 is
an undefined range (Lua's boundary behavior), and should not be relied upon.

⚠️ **Relationship with `ui.rs::剥成_json`**: The two places are **two implementations** (one emits events, one feeds the panel),
and they must use the same criterion for the `Table` determination (both look at `raw_len()`), but on "what to do with values that cannot pass JSON" they are
**intentionally different**—here it becomes a `Debug` string (events are for debugging; seeing something is better than seeing `null`),
while on the panel side it becomes `null` (the panel is a human-facing interface, and a `Function(0x…)` sentence is meaningless).
**When changing one of them, remember the other exists.**

### Tests (4)

| Test name | What it pins down |
|---|---|
| `每一条_ui_能力都能单独装出_nota_ui` | **Regression test for BUG-8**: **each** entry in the `UI能力` array, when individually queried against `装_ui吗`, must be true |
| `没申请_ui_能力就不装_nota_ui` | Installs tables according to capabilities, does not install empty shells |
| `ui_能力清单要和_ui_rs_对得上` | ⚠️ **Counted out**: The number of occurrences of `Capability::Ui…` in `include_str!("ui.rs")` must match the length of the `UI能力` array. If one `||` is missed, or a capability is added but forgotten in the array, this test blows up first |
| `能力的_serde_名字与_parse_说同一套话` | The notation in the manifest (`network.http`) and what `Capability::parse` recognizes are the same set of names—two definitions would drift |

---

## `src-tauri/src/lua/api/document.rs` (394 lines)

`nota.document` — read and write the current document.

### Key "why" points in the file header

- Read methods require `document.read`, write methods require `document.write`; the two install their tables separately,
and a plugin that only requested read access gets a `nota.document` that **does not have** the `set_text` cell.
- Writes are rejected while the global read-only mode is active. `set_text` and `append_text` update the backend mirror and then emit `nota:document-edit` with `op = "replace-all"`. The frontend applies the replacement as one undoable ProseMirror or CodeMirror transaction instead of calling `setMarkdown`.
- `set_text` and `append_text` accept their legacy single argument and an optional second `expected_revision`. When supplied, the write fails if the active document revision changed, preventing stale whole-document writes.
- `insert_at_cursor` and `replace-all` are both edit intents. `insert_at_cursor` does not touch the backend mirror at all; `replace-all` updates the mirror first so immediate plugin reads observe the written text.
- ⚠️ **Offsets are intentionally not provided here** (there is no `get_offset` / `insert_at(pos, text)` or the like).
Measurement proves that Markdown character offsets **do not exist** at block boundaries: inserting text at the start of a list item adds `- `,
inserting text between paragraphs adds blank lines, and doing string concatenation with offsets **will inevitably** mismatch the editor's actual result.
The measurement table and conclusions are in `docs/05` §5.2b and the `src/editor/caret-snapshot.ts` file header.

### `pub fn build(lua: &Lua, manifest: &Manifest, ctx: &HostContext) -> Result<Table, NotaError>`

⚠️ Note that this signature is **different** from `fs.rs` / `git.rs` / `ui.rs`: it returns
`Result<Table, NotaError>` (not `NotaResult<Table>`), and there is **no** `NotaResult` alias import.
Same semantics, different notation.

### Installed methods

**When `can_read` (`document.read`):**

| Method | Signature | Behavior |
|---|---|---|
| `get_text` | `() -> string` | Full-text mirror of the **active document**. **Returns an empty string when there is no active document** (not `nil`, no error) |
| `get_path` | `() -> string \| nil` | Path of the active document; `nil` when unsaved. Goes through `Document::path_string()`, so non-UTF-8 paths are also `nil` ⚠️ |
| `get_title` | `() -> string` | Title of the active document. Returns an empty string when there is no active document |
| `get_revision` | `() -> integer` | `revision` of the active document. `0` when there is no active document |
| `is_dirty` | `() -> boolean` | `dirty` of the active document. `false` when there is no active document |
| `get_selection` | `() -> table \| nil` | **The text the user currently has selected** (added 2026-10-04, item 14): `{text, empty}`. ⚠️ **Returning `nil` has three meanings** (all uniformly mean "I don't know"): no active document / the editor has never reported / the document has just opened and has not settled yet. ⚠️ **`text` being an empty string does not mean nothing is selected**—when an atom (image, formula) is selected, `text` is empty while `empty` is false, so **use `empty` to check**, not `text == ""`. ⚠️ What is read is **the 250ms debounced copy** (`ui/EditorPane.tsx::CURSOR_DEBOUNCE_MS`) |
| `stats` | `() -> table` | A snapshot of "how big it is now, how long it has been" (added 2026-09-26, for "writing statistics"): `chars` (**code point count**) / `words` (**character/word count**, added 2026-09-27) / `lines` / `revision` / `path` / `clock_ms`. ⚠️ `clock_ms` is a **monotonic clock** (milliseconds since startup, the only origin in `OnceLock`), **not a wall clock**—there is no `os` in the sandbox, and this is the only time a plugin can obtain. ⚠️ The rule for `words` (one Chinese character counts as 1 + consecutive English/numbers count as 1 word) is in the doc comment of `fn 词数`; for why both coexist, see `docs/13` §5.1a |

The frontend synchronizes the backend active document id and flushes the live editor Markdown before plugin commands and panel renders. Direct backend callers should still supply an expected revision when correctness depends on a specific snapshot. Outside those controlled entry points, the mirror remains debounced by up to 300 ms (1000 ms for large documents).

**When `can_write` (`document.write`):**

| Method | Signature | Behavior |
|---|---|---|
| `set_text` | `(text: string, expected_revision?: integer) -> ()` | Replaces the active document and emits an undoable `replace-all` edit intent. A missing second argument keeps the legacy v2.6 call shape compatible; a mismatched revision raises an error |
| `append_text` | `(tail: string, expected_revision?: integer) -> ()` | Appends to the current mirror under one lock and emits an undoable `replace-all` edit intent |
| `insert_at_cursor` | `(text: string) -> boolean` | Inserts at the live selection through `nota:document-edit` with `op = "insert-at-cursor"`. It does not mutate the mirror. Empty text or no active document returns `false`; read-only mode raises an error |

The implementations of `set_text` / `append_text` are:

1. Parse the text and optional expected revision; the parser still accepts the historical single-argument call.
2. Lock `documents`, reject read-only mode, verify the active document and optional revision, and update the mirror with `DocumentStore::sync`.
3. Release the document lock, then emit `nota:document-edit` with `op = "replace-all"`, `origin = "plugin"`, and the complete text.

⚠️ The `drop(store)` in step 3 cannot be omitted: `emit_changed` needs to emit an event, and although it does not take the document lock itself,
keeping the discipline of "not holding a lock while emitting events" guards against pitfalls when `emit` is replaced with something else in the future.

⚠️ `append_text` reads-modifies-writes **within a single lock hold**, so no intermediate state leaks out; but it reads the mirror,
not the live content in the frontend editor—**characters the user has just typed but that have not yet been debounced and pushed over are not in it**.

### `fn emit_replace(app: &tauri::AppHandle, id: crate::document::DocId, text: &str)` (private)

```rust
fn emit_replace(app: &tauri::AppHandle, id: crate::document::DocId, text: &str) {
    use tauri::Emitter;
    let _ = app.emit(
        crate::document::EVENT_EDIT,
        serde_json::json!({
            "id": id.0,
            "op": "replace-all",
            "text": text,
            "origin": "plugin",
        }),
    );
}
```

Tells the frontend to commit a single replacement transaction while the backend mirror already holds the new text. The frontend cancels queued synchronization before dispatching, so a stale debounce cannot overwrite the plugin write.

⚠️ Two details:
- The event emission error is discarded because the worker cannot roll back a completed mirror write at this point. Tests and logs cover the channel contract.
- `origin` is `"plugin"` for Lua callers and `"mcp"` for MCP callers.

### `fn emit_edit(app: &tauri::AppHandle, id: crate::document::DocId, text: &str)` (private)

```rust
fn emit_edit(app: &tauri::AppHandle, id: crate::document::DocId, text: &str) {
    use tauri::Emitter;
    let _ = app.emit(
        crate::document::EVENT_EDIT,          // "nota:document-edit"
        serde_json::json!({ "id": id.0, "op": "insert-at-cursor", "text": text, "origin": "plugin" }),
    );
}
```

⚠️ **The two operations share one event name, not one implementation**:

| | `nota:document-edit` with `insert-at-cursor` | `nota:document-edit` with `replace-all` |
|---|---|---|
| Host mirror | Unchanged | Already synchronized to the replacement text |
| Frontend action | Insert at the live selection | Cancel pending sync, dispatch one replacement transaction, then allow normal sync |
| Undo behavior | Reverts the inserted text | Reverts the entire replacement in one step |

The frontend must still discard any unrecognized `op` and must never treat `text` as an insertion by default.

### Tests

Unit tests cover `word_count` and `parse_write_args`, including the legacy single-argument and optional expected-revision forms. The API layer itself needs a real `AppHandle` and is covered by the editor and plugin integration paths instead.

---

## `src-tauri/src/lua/api/fs.rs` (233 lines)

`nota.fs` — plugins read and write files, **confined to the current workspace**. The **only security boundary** in this repository.

### Key "why" points in the file header

- **How the fence is built**: each path is first **normalized** (`canonicalize`, which resolves both `..` and symlinks),
then it is required to fall under the normalized workspace root. When writing a new file the file does not exist yet and cannot be normalized,
so its **parent directory** is normalized and the file name is appended — otherwise `fs.write("../../.bashrc", ...)` would slip out through exactly
the "file does not exist" gap.
- When no workspace is open (`workspace` is `None`) it **always rejects**, not "then let it through".
Letting it through would turn "no folder open" into a way around the fence.
- The decision logic is extracted into `resolve_in()` and **does not depend on Tauri**, so it can actually be covered by unit tests
— this is the only security boundary in the repo and cannot rely on "looks right".

### `pub fn build(lua: &Lua, manifest: &Manifest, ctx: &HostContext) -> NotaResult<Table>`

**When `can_read` (`fs.read`):**

| Method | Signature | Behavior / Failure |
|---|---|---|
| `read` | `(path: string) -> string` | After passing the fence, `read_to_string`. Failure → `Read{path: 绝对路径, source}` (Lua error) |
| `exists` | `(path: string) -> boolean` | After passing the fence, `full.exists()`. ⚠️ **The fence is before `exists`** — so `fs.exists("../x")` is an **error** rather than `false` |
| `list` | `(path: string) -> {string}` | After passing the fence, `read_dir`, taking each item's **file name** (not path), skipping non-UTF-8 names, then `sort()`. Failure → `Read{…}` |

**When `can_write` (`fs.write`):**

| Method | Signature | Behavior / Failure |
|---|---|---|
| `write` | `(path: string, text: string) -> ()` | Pass the fence → `ensure_dir(parent)` → `fs::write`. Failure → `Write{path: 绝对路径, source}` |
| `remove` | `(path: string) -> ()` | Pass the fence → `fs::remove_file`. ⚠️ Failures are also wrapped with `NotaError::Write{…}` (semantically "delete failed", but the error kind is `Write`, and the message is written as "write file failed …"). Can only delete files, **cannot delete directories** |

⚠️ The three parameters use `(String, String)` tuple positional arguments, not a table. The plugin writes
`nota.fs.write("a.md", "内容")`, not `nota.fs.write{path=…, text=…}`.
When the parameter types are wrong you get mlua's own type error.

### `fn resolve(ctx: &HostContext, given: &str) -> mlua::Result<PathBuf>` (private)

Takes the workspace root from shared state, then hands it to `resolve_in` for the decision.

- `workspace.lock()` is `None` → Lua error `other("没有打开工作区，nota.fs 不可用")`
- `resolve_in(&root, given)`'s `NotaError` is converted into a Lua error via `lua_err`

⚠️ Each call acquires the `workspace` lock once (released as soon as `clone()` comes out).
This matches the positioning that "workspace does not participate in the lock order".

### `pub fn resolve_in(root: &Path, given: &str) -> NotaResult<PathBuf>`

**Core decision**: resolve the relative path given by the plugin into an absolute path inside the workspace, **and confirm it did not escape**. Three steps, none optional:

| # | Rule | Failure message |
|---|---|---|
| 1 | **Must be a relative path**. Allowing it would be equivalent to allowing writes to `/etc` | `nota.fs 只接受工作区内的相对路径，收到绝对路径 `{given}`` |
| 2 | **`..` is computed segment by segment before being handed to the filesystem** (per component: `Normal` pushes, `CurDir` skips, `ParentDir` pops, **popping an empty stack is an error**). Relying only on `canonicalize` cannot block the "write a new file" path | `路径 `{given}` 跑到工作区外面去了`; `RootDir`/`Prefix` → `路径 `{given}` 不是合法的工作区内相对路径` |
| 3 | Compare the **normalization result** once more, to guard against symlinks. When `full.exists()`, normalize `full`; otherwise fall back to normalizing the **parent directory** | `路径 `{given}` 经符号链接指向了工作区外面` |

What is returned is `root.join(&normalized)` — **note it is not the normalized path**, but "the normalized
relative path of `..` joined with root". If an existing path contains a symlink, the return value still carries the link.

⚠️ `probe` in step 3 is `Option`: normalizing `full.canonicalize().ok()` or the parent directory can both fail
(permissions, path too long), and on failure `if let Some(probe)` **skips the whole segment** — that is, **step 3 lets things through
when it cannot probe**. Step 2 blocks `..`, so the remaining risk is "cannot probe + a symlink in the path";
this combination is narrow, but it is "fail open" rather than "fail closed", and you must be aware of that when changing this.

⚠️ Another known boundary: `real_root` comes from `root.canonicalize().unwrap_or_else(|_| root.to_path_buf())`
— when the workspace root itself fails to normalize, it falls back to comparing as-is. Normally what `nota_workspace_open` stores is **already**
the normalized path, so this path is basically never taken.

### Who reuses it

`resolve_in` belongs to `pub`; besides `fs.rs` itself, **`commands/workspace.rs::nota_workspace_tree`
also calls it** — the `sub_path` coming from the frontend goes through the same decision. This is deliberate: there is only one fence.

### Tests (5)

| Test name | What it pins down |
|---|---|
| `普通相对路径能过` | `子目录/a.md` → `root/子目录/a.md` |
| `点开头的清除掉但不越界` | `./子目录/./a.md` normalizes to `子目录/a.md` |
| `绝对路径直接拒` | `/etc/passwd` errors |
| `用点点爬出去要拒` | Both `../逃逸.md` and `子目录/../../逃逸.md` error; but `子目录/../里面.md` is **legal** (looping around inside is fine). The comment points out that this is the real point of the fence: **writing a file that does not exist yet cannot take the canonicalize path** |
| `符号链接指向外面要拒` | Create a symlink pointing outside the workspace; `链接/偷.md` errors. ⚠️ When the symlink cannot be created (platform unsupported), **the whole assertion is skipped** and the test still passes |

The tests use the `临时工作区(tag)` helper function, with an independent `temp_dir()/nota-fs-sandbox-{tag}` per test,
internally first `remove_dir_all` then create `子目录/`, returning the **normalized** root (because `resolve_in`
's third step depends on it).

---

## `src-tauri/src/lua/api/git.rs` (321 lines)

`nota.git` — the git capability for plugins.

### Key "why" points from the file header

**Why a subprocess rather than libgit2** (the same judgment as Folio's `fo-git-run.c`):

- **Respect the user's environment**. Credential helpers, `~/.gitconfig`, `includeIf`, hooks, `core.autocrlf`,
signing keys — libgit2 either does not support these or has its own version of each, and what the user configured would **silently stop working**.
- **No linking baggage to carry**. libgit2 is a C library; cross-compilation, static linking, and distro version differences are all ongoing costs,
and Nota does not need "works without git installed".
- **Behavior matches what the user types on the command line**. When something goes wrong the user can reproduce it verbatim in a terminal; this is the heaviest of the three.

Cost: unusable without git installed (stated clearly in the error), one process overhead per operation (irrelevant at the frequency of human git operations).

**Three fence rules**:

1. The capability is called `process.git`, meaning **it can only start the one git process**, not a general subprocess;
2. **The working directory is locked** to the workspace root (falling back to the active document's directory when no workspace is open);
3. **Reject the few parameters that redirect the target directory** (`-C` / `--git-dir` / `--work-tree` / `--namespace`).
Locking only cwd is not enough — a single `git -C /elsewhere` gets around cwd.

⚠️ **Known boundary (not a vulnerability, a record)**: subcommands like `git config --global` that write the user's global config
cannot be blocked, because at the parameter level it cannot be distinguished from a legitimate `git config --get`. This capability is therefore "can do to the user's machine
what git can do"; trust it at that scale when installing plugins.

**Two kinds of failure must be kept separate (we got this wrong once)**:

| Failure kind | Manifestation | Example |
|---|---|---|
| **Call error** | **Throws a Lua error** | Passed `-C`, argument is not a string |
| **Environment unavailable** | **Returns a result table normally** | No workspace open and no active document, git not installed |

Rationale: a call error means the plugin is written wrong and the author must see it; it must not be disguised as a normal git run;
whereas "environment unavailable" is the same kind of thing as `git status` failing in a nonexistent repo, and the plugin should handle it the same way.

What we hit was exactly the second: `working_dir()` used to `Err` directly on "no working directory", and the git plugin's
`on_load` ends by refreshing status once — so **"the user has not opened a folder yet" became "this plugin failed to load"**,
with a glaring "Failed" line in the sidebar, while the plugin itself had not a single character wrong. See `docs/07` BUG-2.

### `const 禁止的参数: &[&str]`

```rust
const 禁止的参数: &[&str] = &["-C", "--git-dir", "--work-tree", "--namespace"];
```

⚠️ Using Chinese identifiers is the only exception in this repo (three in `git.rs`: this constant, `没有工作目录的结果`,
`挑工作目录`). When following along, they should not be changed to English.

### `pub fn build(lua: &Lua, ctx: &HostContext) -> NotaResult<Table>`

⚠️ Unlike the other three submodules: `build` **does not take `manifest`** — because the whole `nota.git` table is only
installed when `process.git` is requested, and at install time there is nothing more to check. So it has no "half a table" problem.

**Two general methods without a capability switch:**

| Method | Signature | Returns |
|---|---|---|
| `run` | `(args: {string}) -> table` | `{code, stdout, stderr, ok}` |
| `status` | `() -> table` | `{code, raw, stderr}` — runs `git status --porcelain=v1 -z -b` |
| `diff` | `(staged: boolean?) -> table` | `{code, text, stderr}` — `git diff --no-color`, adds `--cached` when `staged` is true |
| `repo_root` | `() -> string \| nil` | The output of `git rev-parse --show-toplevel` (`trim` passes). Failure / don't know where to run → `nil` (**does not throw**) |

One by one:

- **`run(args)`**: `args` is a **string array** (Lua's sequence part). `table_to_argv` checks each item,
non-string → `RuntimeError("nota.git.run 的参数只能是字符串，收到 {}")` (`type_name()`).
Then take the working directory (environment unavailable → `没有工作目录的结果(lua, "stdout", msg)`),
`run_git` → build the result table. The `ok` field is `out.code == 0`.
- **`status()`**: `--porcelain=v1 -z -b` is a stable format for programs to read; no color, no paging.
The result is `raw` (**the unparsed raw byte string**); parsing it into entries is the plugin's own job —
that is what `plugins/git/main.lua` does.
⚠️ `status`'s result table **has no `ok` field** (only `code` / `raw` / `stderr`),
inconsistent with `run`. Plugins using `status` can only check `code == 0` themselves.
- **`diff(staged)`**: `staged` omitted or `nil` treated as `false`.
⚠️ Likewise **no `ok` field**.
- **`repo_root()`**: when the environment is unavailable, `Ok(None)` (returns `nil`), because "don't know where to run"
→ "don't know where the repo is" are two ways of saying the same thing; `git` returning non-zero is also `nil`.
⚠️ It can return `nil` here without throwing because it does not use `没有工作目录的结果` —
that is, **of the four methods, three give a table with a non-zero code when the environment is unavailable, and one gives `nil`**;
the conventions are not uniform but each has its reason (`repo_root`'s return value is itself `string|nil`).

The single-call flow of all four methods is: `working_dir(&ctx)` → `run_git(&cwd, &argv)` → `lua_err` wrapping
(**this layer throws `run_git`'s `NotaError` as a Lua error**) → build the table.

### `fn 没有工作目录的结果(lua: &Lua, text_key: &str, msg: String) -> mlua::Result<Table>` (private)

The result table given to the plugin when "don't know which directory to run git in":

```lua
{ code = -1, [text_key] = "", stderr = msg, ok = false }
```

`text_key` is this branch's own key name for fetching text (`run` is `"stdout"`, `status` is `"raw"`,
`diff` is `"text"`) — **empty strings must all be present**: the table the plugin gets looks the same as on success,
and a missing key would make the Lua side blow up on `attempt to concatenate a nil value` while concatenating in `..`,
which is exactly how you disguise an environment problem as a plugin bug.

### `struct GitOutput` (private)

`{ code: i32, stdout: String, stderr: String }`. `code` comes from `out.status.code()`,
**when killed by a signal `code()` is `None` → record `-1`**.

### `fn run_git<S: AsRef<str>>(cwd: &PathBuf, argv: &[S]) -> NotaResult<GitOutput>` (private)

Starts a `git` process. **This is the only place in the whole repo that starts a subprocess** — before adding another, read `docs/11`
's capability table; `process.git` must not be expanded into `process.any`.

The generics accept parameters so that internal call sites can write `&["status"]` (`&[&str]`) and the plugin path can pass `&[String]`,
so neither side has to convert once more just to align types.

Three steps:

1. **Fence check**: compare each parameter against `禁止的参数`. Hit → `other("nota.git 不接受 `{arg}`：它会把操作目标改到工作区之外")`;
also `split_once('=')` each parameter; a **prefix** hit must also be rejected (the equals form like `--git-dir=/x`)
2. `Command::new("git").args(...).current_dir(cwd)`
3. **Three environment variables**, so git does not pop an interactive editor / pager / credential prompt and freeze the UI:
   `GIT_TERMINAL_PROMPT=0`、`GIT_PAGER=cat`、`GIT_EDITOR=true`

Failure handling: `e.kind() == NotFound` → `other("找不到 `git` 命令，请先安装 git")`,
the rest → `other("起 git 进程失败：{e}")`.

Output is decoded with `String::from_utf8_lossy`, **not** strict UTF-8 (git output may be arbitrary bytes).

⚠️ Two boundaries of the fence:
- It compares parameter by parameter, so a **value** written as a separate argument (`git --git-dir /x` is `["--git-dir", "/x"]`)
is caught by the `--git-dir` rule. The equals form is caught too. But `-C`'s **short-option bundling** (`-C/x`, no space)
is not in the check — `-C/x` is one parameter and `split_once('=')` does not match either,
so it **passes the fence** and is handed to git for execution. ⚠️ This is a form that bypasses the cwd lock and is worth recording.
- The check is **exact equality**, so things like `--work-treefoo` do not match — though that is not a legal git parameter anyway.

### `fn working_dir(ctx: &HostContext) -> Result<PathBuf, String>` (private)

Takes two candidate directories from shared state and hands them to `挑工作目录` for the decision:

- the current value of `ctx.workspace.lock()` (`Option<PathBuf>`)
- `ctx.documents.lock().active()` → `.path` → `.parent()` (the active document's directory)

⚠️ **Within a single call it locks `workspace` and then `documents`**. `workspace` does not participate in the lock order,
so this is not a violation; but the `documents` lock is taken while "already holding `plugins`" (when going the `nota_plugin_call`
route), which still follows the `plugins → documents` direction. Before changing the locking order here,
recall `docs/03`'s lock order table.

### `fn 挑工作目录(workspace: Option<PathBuf>, doc_dir: Option<PathBuf>) -> Result<PathBuf, String>` (private)

The **pure decision** for the working directory: `workspace.or(doc_dir)`, and when neither exists
`Err("没有工作区、当前文档也没存过盘，不知道要在哪个目录跑 git")`.

Extracted into a pure function for the same reason as `fs.rs`'s `resolve_in()`: this is the only place that can say "why the plugin gets a
failed result table", and it must be pinned by unit tests — **especially the third branch** (neither exists),
which is exactly the scene of BUG-2.

Note that what it returns is `Err`, not `String`—because the caller (`run`/`status`/`diff`)
wants to **fold it into a single result table** rather than throw an error, and `String` is exactly what `stderr` wants.

### `fn table_to_argv(args: &Table) -> mlua::Result<Vec<String>>` (private)

Lua array → `Vec<String>`. Use `sequence_values::<Value>()` to walk only the sequence part (keys `1..n`),
on encountering a non-`String` → `RuntimeError("nota.git.run 的参数只能是字符串，收到 {}")`.

**Parameters accept only strings**—accepting numbers/tables would make command-line concatenation behavior unpredictable, and this is where the security boundary lies,
so it is better to be strict. ⚠️ Side effect: `git log -n 5` must be written as `{"log", "-n", "5"}` (the string `"5"`),
writing the number `5` will be rejected.

⚠️ `sequence_values` stops at the first `nil`, so when there is a hole in the middle of the array, the subsequent parameters are silently dropped.

### Tests (6)

| Test name | What it pins down |
|---|---|
| `重定向目标目录的参数要拒` | `["-C", "/tmp", "status"]` is rejected by the fence (assert that the error message contains "不接受", using the helper function `被围栏拒了`) |
| `等号写法的重定向同样要拒` | Both `--git-dir=/tmp/x` and `--work-tree=/tmp/x` are rejected |
| `普通参数不该被围栏误伤` | `["status", "--porcelain=v1"]` is **not** rejected by the fence (git itself may fail, that's fine). Comment: the cost of a false positive from the fence is that the plugin inexplicably stops working |
| `开了工作区就用工作区` | `挑工作目录(Some("/工作区"), Some("/文稿"))` → `/工作区` |
| `没工作区就退到文档所在目录` | `挑工作目录(None, Some("/文稿"))` → `/文稿` |
| `两个都没有是环境不具备不是插件坏` | `挑工作目录(None, None)` returns `Err` and the message contains "不知道要在哪个目录跑 git". The comment states that this is the scene of BUG-2, and that it **must be a `Err` string** (folded into a table by the caller) rather than "thrown directly" |

⚠️ The first three tests **actually spawn a git process** (`run_git` unconditionally `Command::new("git")`).
The first two return at the fence step and do not spawn a process; the third one does. So **these tests require `git` on the container/machine**,
and without it the `!被围栏拒了` assertion in the third test **will still pass** (because in `NotFound`'s error message
there is no "不接受")—the test will not falsely report a failure, but it also will not really verify anything.

---

## `src-tauri/src/lua/api/ui.rs` (594 lines)

`nota.ui` — the plugin puts things into the shell.

### Key points of the "why" in the file header

A plugin can put four things: **notifications**, **panels**, **menu items**, **a URL**. They fall into **two categories**,
⚠️ **This is the most important point in this section**:

| | What it is | How it travels |
|---|---|---|
| Notification | A thing that **happens right now** | **Push**: `app.emit("nota:notify")` |
| Panel / menu item | A state **declared at startup and true thereafter** | **Pull**: written into the registry, the host reads it on demand |
| Open URL | The user clicked once | Handed directly to the system browser (does not go through the UI, so there is no "push/pull" here) |
| ⚠️⚠️ **A piece of text being generated** (`stream`, added 2026-10-04) | **Temporary**, glance and discard | **Push** (`nota:plugin-stream`)—the **only** channel that pushes content, rationale below |

⚠️⚠️ **Why panels and menus cannot be pushed (BUG-13)**: `register_panel` / `register_menu` run at
**plugin load time** (the `setup()` phase), when the frontend is not yet mounted and `listen()` is not yet registered.
Pushing it out means **nobody receives it, and no error is reported**—Tauri's emit to a channel with no listeners **succeeds silently**.
The symptom is "the UI looks fine, it's just forever empty".
The fix is **not** "send it twice" or "replay after startup", but **not sending it at all**.
For the full rationale (including "why the replay approach is wrong"), see `plugin/mod.rs::panels` and `docs/07` BUG-13.

⚠️⚠️ **Why `stream` makes an exception (`docs/07` item 58)**: it is not "state", it is **the text being generated**—
the user wants to watch it emerge line by line. Going the **pull** route is physically impossible: while this command is running, the host
**holds the `plugins` lock the whole time** (`commands/plugin.rs::nota_plugin_call` locks from entering the function to leaving it),
and `nota_plugin_panel_content` wants **the same lock**—so in the meantime the frontend calling "re-pull" **simply cannot get back**.
⚠️ So it can only push the other way. It is the **only** exception, and it **may only send temporary display data** (the host keeps only the last 8000 characters),
the real content still goes through `render`. The full derivation is at the top of `lua/api/ui.rs::实时表` and in [docs/13](13-lua-api.md) §8.6.

📌 **Correction (2026-09-24)**: this paragraph once said "the panel **content** is still filled in by the plugin pushing events itself
(`nota.event.emit`), and the pure-Lua declarative panel DSL is scheduled for a later round (`docs/07` item 15)
—until then the panel box is empty". **Item 15 has landed**, and the form it landed in is **not** "pushing content":

`register_panel` takes one more `render` function, which returns a list of **content blocks**; the frontend renders them against a whitelist
(see the "Panel content" section below and [docs/13](13-lua-api.md) §8.5). **Content is also pulled, not pushed**—
the reason is that "what changes exist right now" is itself **state**, not "a thing that happened", same as the panel list.
The plugin only shouts `nota.ui.refresh(id)` when **it knows the content has changed**,
and that shout **is only a hint**: losing it does not affect correctness (when the plugin refreshes, the panel may not be open yet, so nobody receives the event,
but when the user opens the panel it will definitely pull once). **Criterion**: delete the entire `nota.ui.refresh` event,
and opening the panel should still show the correct content. If it can't, then the content is being passed around as an event.

⚠️ The plugin still cannot write HTML or scripts: an unrecognized `kind` is shown truthfully by the frontend as "unrecognized",
**not** degraded into `dangerouslySetInnerHTML`.

### `pub fn build(lua: &Lua, manifest: &Manifest, ctx: &HostContext) -> NotaResult<Table>`

⚠️ The seven methods are **each installed independently according to their own capability**, with no coupling:

| Method | Condition for installation | Signature | Destination |
|---|---|---|---|
| `notify` | `ui.notify` | `(msg: string, level: string?) -> ()` | event `nota:notify` (**push**) |
| `register_panel` | `ui.panel` | `(spec: table) -> ()` | registry `nota_panels` (**pull**) |
| `refresh` | `ui.panel` | `(id: string?) -> ()` | event `nota:plugin-panel` (**push**, merely a hint to "dedupe and pull") |
| `stream` | `ui.panel` | `(text: string) -> ()` | event `nota:plugin-stream` (**push**, ⚠️ **carrying content**—see the exception explanation above) |
| `review` | `ui.panel` | `(id: string?) -> ()` | writes `ReviewState` ＋ event `nota:plugin-review` (**push**, see below) |
| `register_menu` | `ui.menu` | `(spec: table) -> ()` | registry `nota_menus` (**pull**) |
| `open_url` | `ui.open_url` | `(url: string) -> ()` | system browser (**does not go through the UI**) |

⚠️ `refresh` / `review` / `stream` and `register_panel` are governed by **the same capability** (`ui.panel`)—
they are the four heads of "the panel thing" (declare / content changed / spread into the editor area / text being generated),
splitting them into four capabilities would only make people request one and forget the other. Not passing `id` means "all panels of my plugin should be re-pulled (/ collapsed)".
⚠️ `stream` **does not accept `id`**: that temporary text is only drawn on **the currently open page** (the one in `PluginDock`
`实时表` is stored by plugin id, and pages that are not open will not be redrawn because of it).

**`review(id)`** (added 2026-09-25) is "spread **this already-registered panel** into the editor area"—
`id` given `nil` means collapse it. ⚠️ **It does not register anything new**: a `id` that is not registered **errors on the spot**
(`"插件 {plugin_id} 没有声明面板 `{panel}`，摊不到编辑区"`). This way "the piece that gets spread out"
and the frontend's plugin bar read **the same registry**, so there will not be "one set in the bar, another set in the editor area".

⚠️⚠️ **Write the state first, emit the event after**, the order cannot be reversed: when the frontend receives the event it will pull the current cell,
emitting before writing would make it pull the old one—that is exactly the shape of BUG-13 ("the UI looks fine, it's just the content lags by one beat").

**`open_url(url)`** (added 2026-09-25) hands the page **to the system default browser**.
⚠️ **Only `https` is allowed**, the boundary is the **protocol**, not the domain: the risk of `open_url` is not "what the user sees",
but "what that program will do after the user clicks it"—`file://` can open any path on the local machine,
`mailto:`/self-registered schemes can launch other programs, `javascript:` and the like execute directly in some handlers.
Allowing only `https` shuts all of these off at once. **Not even `http` is allowed**: this capability is for "jump to some legitimate page"
(documentation site, editor homepage), and those are all `https` today.
⚠️ **Local development server addresses (`http://localhost:…`) are deliberately not allowed**: such addresses should go through the
`frame` block in the panel (filled in by the host itself, visible, closable), rather than kicking the user out to the browser.
If it is really needed, that is another capability and another decision (already recorded in the `docs/07` pending list).

The two `register_*` are each peeled out into **pure functions without `ctx`** (`面板表` / `菜单表`),
for the same reason as `api/mod.rs::装_ui吗`: `build()` needs a real `AppHandle`, which cannot be constructed in a test case,
and "**can what was registered be read back?**" is exactly the lesion of BUG-13. After peeling it out, the test case can use
`Lua::new()` to walk **both the writing side and the reading side together** (see the test table below).

The **entire table** `nota.ui` is decided by `api/mod.rs` according to `装_ui吗()`—that is,
**any one of `ui.notify` / `ui.panel` / `ui.menu` / `ui.open_url`** (the `const UI能力` array),
and each method in the table **is judged once more individually**—so a plugin that requested `ui.panel` but not `ui.menu`
gets a `nota.ui` that has `register_panel` but not `register_menu`. **Both layers of judgment must be checked.**
⚠️ This array grew from 3 to 4 on 2026-09-25 (adding `ui.open_url`); in `api/mod.rs` there is a
test case that **counts the number of `manifest.has(Capability::Ui…)` in `ui.rs`** pinning the two places to be consistent.

The payload `{plugin, message, level}` of **`notify`**, `level` passes through `normalise_level()`.
⚠️ The `plugin` field uses the **raw id** (`nota.git`), not the channel name—different from the channel name of `nota.event.emit`,
the two must not be conflated.

The `spec` fields of **`register_panel`**:

| Field | Required | Default | Description |
|---|---|---|---|
| `id` | **Yes** | — | Missing → `RuntimeError("register_panel 需要 `id` 字段")` |
| `title` | No | the value of `id` | |
| `icon` | No | `nil` | in the payload it is `null` |
| `location` | No | **`"right"`** | `right` = right plugin bar, `left` = left bar. The frontend `ipc.ts`'s type is `string` (not a union)—the host does not block unrecognized values, the frontend uses them by address |
| `render` | No | `nil` | **Function**, returns an array of content blocks. ⚠️ Only lives in the registry, **does not go into the `PluginPanel` snapshot**—the list the frontend gets does not have it, and does not need it |

⚠️ `render` wrote something that is **not a function** (table, string) **errors on the spot**
(`"插件 {id} 的面板 `{panel}`：`render` 必须是一个函数"`). If it only errored when the user opens the panel,
the place it errors (a frontend render failure) would already be far from the cause (`render` written as a table).

⚠️ Declaring a panel but **not providing** `render` **is not an error**—a plugin can declare a panel just to hold a spot.
The host truthfully says "no `render` was provided, so there is no content to display" (the `面板内容` error),
and the frontend shows a sentence of explanation, not a blank area.

⚠️ The default value was changed from `"sidebar"` to `"right"` on 2026-09-22: the user decided "for plugins, my idea is the right sidebar",
and the left-bar page has already been moved to the right. **Changing the default value requires changing the two built-in plugins at the same time**—
both `plugins/git` and `plugins/ai` still have the old value written; if not changed, they will fall into the right bar's "no place to land" group (= BUG-14).

⚠️ Duplicate names (two panels in the same plugin with the same `id`) **error**, not silently overwrite. Same reason as `nota.command.register`:
it is most likely a copy-paste that missed an edit; panels have one more layer—duplicate names make two frontend cards fight over the same React key.

The `spec` fields of **`register_menu`**:

| Field | Required | Default | Description |
|---|---|---|---|
| `label` | **Yes** | — | Missing → `RuntimeError("register_menu 需要 `label` 字段")` |
| `command` | **Yes** | — | Missing → `RuntimeError("register_menu 需要 `command` 字段")`. **Must** be a command name the plugin itself has registered; when the frontend clicks it, it calls back to the host by this name |
| `menu` | No | `"plugins"` | which menu to attach to |
| `accelerator` | No | `nil` | in the payload it is `null`. ⚠️ The collision criterion is **first come, first served**, and the plugin column is ordered before `help` ⇒ **built-in shortcuts always win**, see `docs/13` §8.3 |
| `prompt` | No | `nil` | the declaration for "ask once before clicking", see below |

⚠️ `register_menu` **does not validate that `command` is actually registered**. A typo will only be discovered when the user clicks
(the error is "plugin X has not registered command `y`"). With `nota_plugin_find_command` you can reconcile afterwards.

⚠️ Duplicate names (two menu items in the same plugin with the same `label`) also **error**—two items with the same name in the same menu,
the user cannot tell which one to click.

The fields of the **`prompt` sub-table** (`plugin/mod.rs::PluginPrompt`, the reading side is `读提示`):

| Field | Required | Default | Description |
|---|---|---|---|
| `arg` | **Yes** | — | which key of `args` the user-entered value goes into. **If missing, the whole `prompt` is treated as not written** (even if asked, it cannot be sent) |
| `label` | No | the value of `command` | the sentence on the dialog |
| `placeholder` | No | `""` | |
| `hint` | No | `""` | the small line of text below the input box |
| `secret` | No | `false` | draw the input box as a password box. ⚠️ It only masks the **screen**; the value itself is stored as-is in the plugin settings file (**plaintext**, see `docs/12` §4.5) |

⚠️⚠️ **The same `prompt` has two implementations, and the field names must be the same**: the menu-item one is in **this file**
(the registry stores a raw table, whose shape is collected by `读提示`), and the panel-button one is in **the frontend**
(`ui/panel-nodes.ts::提示`)—because panel content goes through `剥成_json`, which only guarantees
"it is JSON, it has a limit", and does not recognize the shape. Both paths finally converge into `ui/plugin-prompt.ts::问参数`,
so if the field names or default values are inconsistent, **the same `prompt` written in a menu and written on a panel will behave in two different ways**.

⚠️ **The event name `notify` is a hardcoded string**, and the frontend `ipc.ts`'s `events` table is two hand-copied constants.
(The panel **list** and the menu **no longer go through events**, so this pair of constants today has only `notify` left to keep in sync.)
Changing one side requires changing the other, and **the compiler will not tell you**.
⚠️ The other two event names are **not** hardcoded: `nota:plugin-panel` is
`plugin/mod.rs::EVENT_PANEL_DIRTY`, `nota:plugin-review` is `plugin/mod.rs::EVENT_REVIEW`
—both the emitting side (this file) and the receiving side (`ipc.ts`'s `events.pluginPanel` / `events.pluginReview`
**plus the `ui/PluginDock.tsx` / `ui/ReviewPane.tsx` subscriptions**) reference it.
**Three places say the same string**, so it is defined only once.

### The registry and event names are defined in only one place

The four `pub const` `REG_PANELS` / `REG_MENUS` / `EVENT_PANEL_DIRTY` / `EVENT_REVIEW`
are in `plugin/mod.rs`, and **both the writing side (this file) and the reading side (`plugin/mod.rs::读面板`/`读菜单`,
frontend event subscriptions) reference it**.
⚠️ Writing the literal on both sides is equivalent to creating another pair of "two places multiplied together"; the symptom is that the UI stays empty forever and no error is reported (BUG-13).

### How panel content is stripped: `面板内容` and `剥成_json`

```rust
pub(crate) fn 面板内容(lua: &Lua, plugin_id: &str, panel_id: &str) -> NotaResult<serde_json::Value>
fn 剥成_json(v: &mlua::Value, 层: usize) -> serde_json::Value  // 私有，递归
```

Find that panel from the registry → **call** its `render` **on the spot** → strip the return value into JSON.
⏱️ **Re-run `render` on every read**, no caching. If it were made to "run once at registration and store it",
the UI would forever show the changes as of the moment the app just started, and **it would look correct** (there are test cases pinning it).

Three gates, **each one is a cap, not a format conversion**:

| Limit | Value | What it blocks |
|---|---|---|
| Text length | `面板文本上限` = **20000** characters | A plugin stuffing an entire file into `text`. Truncation cuts from the tail and keeps a `…`; ⚠️ **by characters, not by bytes** (otherwise a Chinese character gets split in half). ⚠️ **This number was raised from 4000 on 2026-09-24**: one `message` block is a whole model answer, and 4000 characters would **silently truncate** long answers, making users think the model only wrote that much. The frontend fallback (`panel-nodes.ts::消息上限`) was adjusted to the same number accordingly |
| Items in one level | `面板节点上限` = 200 | Rendering thousands of lines at once freezes the frontend. **This is not to defend against malicious input, but against mistakes** |
| Nesting depth | `面板层数上限` = 6 | Self-references / overly deep tables blow the stack. Beyond that, the level is `null`, **not an error** |
| Value types | Only nil/bool/number/string/table are kept | Functions and userdata cannot pass JSON and all become `null` (**not** turned into a fake string) |

⚠️ **Whether a table is an array or a dictionary is judged by "whether it has consecutive integer keys"**—the same criterion as `api/mod.rs::lua_to_json`
(`raw_len() > 0` is an array). Both places must use the same criterion, otherwise the same Lua table would have
one shape in events and another shape in panels, and plugin authors would only see "sometimes it doesn't work".

The three errors each state their own cause, and **none of them degrades into empty content**:

| Case | Error reported |
|---|---|
| Plugin never requested `ui.panel` | `插件 {id} 没有申请 `ui.panel` 能力` |
| This panel was never declared | `插件 {id} 没有声明面板 `{panel}`` (**not an empty array**—an empty array would be read as "this panel currently has no content") |
| Declared but no `render` | `插件 {id} 的面板 `{panel}` 没有提供 `render`，所以没有内容可显示` |
| `render` throws when run | `NotaError::Lua { plugin, message: "面板 `{panel}` 渲染失败：{e}" }` —**includes the plugin id**, so the frontend can say clearly whose fault it is |

### `fn normalise_level(level: Option<&str>) -> &'static str` (private)

| Input | Output |
|---|---|
| `None` | `"info"` |
| `Some("warn")` / `Some("warning")` | `"warn"` |
| `Some("error")` | `"error"` |
| `Some("success")` | `"success"` |
| Others (including misspellings) | `"info"` |

Anything unrecognized is treated as `info`—**a plugin's typo should not become an error**, because that would make people read the stack
for an irrelevant notification level.

### Tests (20)

⚠️ **The test cases were moved to the submodule `lua/api/ui/tests.rs` on 2026-09-29** (only the lines were moved, not the content)—
`ui.rs` was 867 lines at the time, exceeding the 800 limit in `docs/09` §4. ⚠️ It is a **submodule** rather than a sibling file,
because this group needs **private items** such as `normalise_level` / `截断` / the three panel caps;
making it a sibling would require relaxing them to `pub(crate)`. The rationale is written in that file's header.


| Test name | What it pins |
|---|---|
| `通知层级归一化` | `None` → `info`, `warn`/`warning` → `warn`, `error` → `error`, **other values** → `info` |
| `注册的面板读得回来` | **Regression test for BUG-13**: goes through the full round trip (`register_panel` writes the registry → `plugin::读面板` reads it back), and pins that when `location` is not written the default is `right` |
| `面板不写_title_就拿_id_顶上` | Default value |
| `面板重名要报错` | The error message contains "duplicate panel registration", and after the error **no half entry is left behind** (reading back still returns one) |
| `没声明过就读回空表` | For a plugin that did not request the capability: both read functions return an empty table, **not an error**—an error would make "a plugin that is installed but has no UI" look broken |
| `注册的菜单项读得回来` | The same-panel case, plus the default `plugins` when `menu` is not written |
| `菜单项的_prompt_读得回来` | The five fields of `prompt` are accepted |
| `没有_arg_的_prompt_当没写` | ⚠️ Missing `arg` means **the whole entry is treated as absent** (the answer has nowhere to be sent), not "give an empty arg" |
| `面板渲染出来的内容读得回来` | The content block really goes through the whole path "Lua source → registration → run `render` on the spot → JSON". ⚠️ The `render` in the test case is **assembled from real Lua source** (`lua.load(...)`), not hand-built in Rust with `create_function`—hand-building would bypass the step "what the plugin author writes is source code" |
| `每次读都重新跑一遍_render` | The content **is not a snapshot**: reading three times in a row yields "1st/2nd/3rd time" |
| `渲染抛错时报的是插件自己的错` | The message contains both the plugin's `磁盘满了` and `渲染失败` (making clear **which step** failed) |
| `没有_render_的面板如实说没有` | See the last row of the table above |
| `没有的面板要报出来而不是给空` | See the table above |
| `render_不是函数当场就报` | Reported at registration time, not deferred until the panel is opened |
| `超长文本截断且不劈开汉字` | After truncation the length is exactly the cap +1 (that `…`), and **every character is still `汉`**—byte-based truncation would split a Chinese character in half |
| `过不了_json_的值变成_null` | Function → `null`, and other fields in the same table are unaffected |
| `自引用的表不会打穿栈` | Cases like `t.me = t` can stop |
| `一层的项数有上限` | Items beyond `面板节点上限` are cut off, not all rendered out |
| `两个字段的_prompt_读得回来` | `secondArg` / `secondLabel` / `secondPlaceholder` also come back (added on 2026-09-26 when the second field was added; ⚠️ **this row was only added to the docs on 2026-09-29**) |
| `第二个字段只给一半等于没给` | Try both directions: key name only / label only; the entry missing the key name is treated as absent as a whole (same criterion as `没有_arg_的_prompt_当没写`) |

⚠️ **Per-capability unit tests** (whether each method is "installed or not") are on the `api/mod.rs` side; there is no need to test each one in both tables.

⚠️ **The first four deliberately involve both the writing side and the reading side**—testing only one end will never catch the BUG-13 class of bugs.

---

## `src-tauri/src/lua/api/http.rs` (595 lines + test cases `lua/api/http/tests.rs` 486 lines)

`nota.http` — lets plugins send HTTP requests. **Landed on 2026-09-24** (`docs/07` item 12;
before that this table was a `not_implemented` empty shell). For usage aimed at plugin authors see
[docs/13](13-lua-api.md) §9; this section explains **why the host side is written this way**.

### Key "why" points from the file header

- **This block is the "external network" opening, and the only channel on this machine that actively connects outward.** The address a plugin writes
is the address it connects to, so **the address itself must pass a gate** (`检查地址`).
- **No `ctx`**: `build(lua)` only accepts `Lua`, and touches neither documents nor settings. ⚠️ This is **deliberate**—
a plugin that can send HTTP while also being able to read full text would be adding an unnecessary amplifier to this opening.
- **Blocking**: underneath is `ureq` (synchronous). So the host command that calls it runs in
`tauri::async_runtime::spawn_blocking`, **not occupying the main thread**;
but **plugin commands are serialized** (holding the `plugins` lock throughout, see `commands/plugin.rs`),
so one slow request blocks other plugins' commands.

### Four caps (all "prevent a plugin from dragging down the host")

| Constant | Value | What it blocks |
|---|---|---|
| `默认超时` | 30 s | Not passing `timeout_ms` |
| `最长超时` | 180 s | ⚠️ **Exceeding it is clamped to the cap, not an error**—a plugin writing `timeout_ms = 600000` intends "this request may be slow", not "I want an illegal value". **Without a cap, a plugin writing 1 hour would occupy a background thread for an hour**, which shows up in the UI as "clicking this plugin does nothing" |
| `响应上限` | 2 MiB | ⚠️ Exceeding it **is an error** (not truncation)—half a JSON is guaranteed to fail parsing, and the "parse failure" error would point the cause in the wrong place |
| `请求上限` | 1 MiB | The request body the plugin assembles itself (most likely assembled wrong) |
| `最大重定向` | 5 | Redirect loops |

The method is a **closed set** (`允许的方法`): `GET` / `POST` / `PUT` / `PATCH` / `DELETE` / `HEAD`,
**anything unrecognized is an error** (not a rejection, but "I don't know this method").

### ⚠️ The path added on 2026-10-04: `stream` (`docs/07` item 58) and item 60

The two things landed **on the same day** in the same file, and they are **separate**:

| What changed | Where | Why |
|---|---|---|
| **`stream(spec, on_chunk)`** | The new sink path | Item 58 requires "display while generating". ⚠️ **`切出完整段` is the key to this block**: the `read()` handed up by `ureq` is in **bytes**, and one cut could easily land in the middle of a Chinese character; only after accumulating a complete UTF-8 is it handed to Lua, so **the smallest unit on the plugin side is one character** (that is what `lua/api/http/tests.rs::流式的每一块都不切半个汉字` pins). ⚠️ **The callback counts as an interruption only if it returns `false`**, and **only if it truly interrupted** does the result table have `aborted`—the server closing the connection itself after `[DONE]` is not an interruption |
| **`落定` (result table)** | Shared finalization for all call names | Item 60: **environment-class** failures (cannot connect / timeout / read broken) are folded into `{ ok = false, error = "…" }` and **returned**; ⚠️ **the "author wrote it wrong" class still throws** (address missing protocol scheme, unknown method). This is the same criterion as the "two failure channels" in `nota.git` (`docs/13` §0.2) |
| **`nota.json`** | New file `lua/api/json.rs` | Incidental product: the table used to decode that small piece of JSON in SSE. The host was already doing this (`json_to_lua`), so there is no need to make every plugin hand-write a decoder (`docs/13` §17) |

### `fn 检查地址(url: &str) -> NotaResult<()>` (private)

Only **https** is allowed, plus **http on loopback addresses**. The criterion is the **hostname**, not a string prefix
(`取主机` extracts the hostname from `主机[:端口]/路径?查询#片段`: lowercase, port removed, userinfo removed):

| Allowed http hosts | Not allowed |
|---|---|
| `localhost` / `127.0.0.1` / `::1` | Everything else must be https |

⚠️ **Only these three are recognized**, because "loopback" is something very easy to write broader than it looks: `127.0.0.2` is also loopback,
`[::ffff:127.0.0.1]` is also loopback, `localhost.` is still loopback. **Being broad is not an advantage in a security criterion.**
For a local service (the Ollama kind) to be reachable by plugins, one of these three is enough.

### `fn 写了_content_type(headers: &Table) -> bool` (private)

⚠️ **The reason it exists is a bug that was fixed.** The table body (`body = {…}`) gets automatically filled with a
`content-type: application/json`, and `Request::builder().header()` is **appended**
rather than overwritten—if the plugin already wrote one, the fill becomes a **second content-type header**.
Duplicate headers are handled inconsistently across servers (some return 400 outright, some only honor the first, and the one the plugin wrote
**comes later**), so before filling, one must actually ask, not just wish it in a comment.
Header names are **case-insensitive** (per HTTP). There are test cases pinning it (`认得插件自己写的_content_type`).

### `fn 收口(lua: &Lua, r: NotaResult<回包>) -> mlua::Result<Table>` (private)

The three paths `get` / `post` / `request` **all go out from this one place**, so **the shape of the return value is defined in only one place**:

| Key | When it is present |
|---|---|
| `code` | Always. HTTP status code |
| `text` | Always. The response body as-is |
| `json` | This key is present **only when it can be parsed** |

⚠️ `json` failing to parse **is not treated as an error**. Responses are often HTML error pages, plain text, or empty bodies
(4xx bodies are often a whole page of HTML); in that case what the plugin should see is the text in `text`,
not a "JSON parse failure"—the latter points the cause in the wrong place, **and obscures the fact that "the server said something"**.
With `json`, a plugin reading OpenAI-style `choices[1].message.content` no longer needs to write its own JSON parser
(Lua has none; extracting strings with pattern matching goes wrong on escapes like `\n`).

⚠️ **4xx / 5xx are not errors**: `http_status_as_error(false)`, the status code goes into `code` as-is,
and the body goes into `text` as-is. The reason is the same as above—the sentence in the error page is often exactly what the user needs to see.

### Tests (9)

| Test name | What it pins |
|---|---|
| `只放行_https_和回环的_http` | ⚠️ **The one that most belongs in this module**: plaintext http would send the plugin's API key and document content together over a bare link; the only exception is local loopback (the opening left for Ollama / LM Studio and the like, where traffic never leaves this machine). The test case also tries things like `file:///etc/passwd` |
| `取主机要能拆出端口和_userinfo` | Both `主机[:端口]` and `user@主机` must be parsed correctly |
| `主机名骗不过回环判定` | ⚠️ **A security criterion must not rely on string prefixes**—things like `127.0.0.1.evil.com` must be blocked |
| `方法只有那六个` | Closed set; anything unrecognized is an error |
| `超时截到上限` | Writing a very large number → **clamped to 180 s**, not an error (see the table above) |
| `两种写法都归一化` | `get("url")` and `get{url=…}` normalize to the same spec table |
| `认得插件自己写的_content_type` | All four must be recognized: empty table / only authorization written / `Content-Type` / `content-type` |
| `响应是_json就拆好放进去` | ⚠️ This test case also pins **1-based indexing**: with 0-based indexing the first array element would be silently dropped (`#t` would also mismatch), and the plugin side would see "the model gave no answer" |
| `不是_json就没有_json这个键` | HTML error page / empty body: **no `json` key**, `text` as usual |

⚠️ These tests **do not actually connect to the network**—they test "how input parameters are validated, how output is folded", not "whether the network works".
The half that actually connects to the network can only be run via the GUI (`docs/10` §10 item 3).

---

## `src-tauri/src/lua/api/settings.rs` (377 lines)

`nota.settings` — plugins store their own little bit of configuration. **Landed on 2026-09-24** (`docs/07` item 13).
For usage aimed at plugin authors see [docs/13](13-lua-api.md) §10; the matter of "**why it is not encrypted**"
is in [docs/12](12-plugin-runtime.md) §4.5, **and is not repeated here**.

### Location and permissions

- A **plaintext TOML** file, path `~/.config/nota/plugin-settings/<安全文件名(id)>.toml`
- Directory **0700**, file **0600** (set in `写`; `收紧目录权限` is an empty implementation on non-unix)
- ⚠️ If the directory permission **cannot be tightened, so be it**—`收紧目录权限` is explicitly **not an error that can make saving fail**.
Turning "save settings" into "cannot save" over a permission bit would be upgrading a minor failure into a major one
- The file header has a comment line (the `文件头` constant); users editing by hand see it first and know what this is and why the permissions are like this

### Read: treat a bad file as empty, don't block the plugin

`fn 读(路径: &Path) -> BTreeMap<String, toml::Value>`: cannot read (file missing / syntax error)
→ **empty table, no error**. ⚠️ A TOML file broken by a user's hand edit should manifest as "settings back to defaults",
not "this plugin is broken and unusable"—consistent with the criterion of `Settings::load` in `lib.rs`
(a broken config should not keep people from even getting into the UI).

⚠️ **But there are two kinds of bad reads, and they must not be conflated**:

| Kind of bad | Result |
|---|---|
| Read failure (file missing / syntax error) | Empty |
| Read succeeded, but some key's **type is unrecognized** (the user wrote an array) | That key **is still kept**, just turned into a string of text when returned to the plugin (`toml转lua`)—**not `nil`** |

### Key rules: `fn 键合法吗(key: &str) -> mlua::Result<()>` (private)

Keys must be "**ASCII words containing no dots**". ⚠️ Blocking dots is not fussiness: in TOML, `a.b = 1` and
`a = { b = 1 }` are **the same thing**. If dots were allowed in keys, a plugin writing `set("a.b", 1)`
and reading back `all()` would get a **nested table**, while `get("a.b")` would not find it—
a settings file that **does not agree with itself**.

### Values: only three kinds of scalars are accepted

`fn 值转toml(v: &Value) -> mlua::Result<Option<toml::Value>>` — `Ok(None)` means
**delete this key** (so `set(k, nil)` is a deletion, not storing a nil). Only bool / number / string are accepted;
tables and functions are always errors. The reverse `toml转lua`, when encountering a composite value, gives **text** (see the table above), not `nil`.

### `fn 锁坏了<E: Display>(e: E) -> mlua::Error` (private)

`Mutex` is poisoned. It **almost never happens** (there is no code in the critical section that can panic), but `.unwrap()` is wrong here:
after poisoning, the data in that lock may be **half-written**, and "the setting cannot be read" should be a plain message, not a panic.

### Tests (7)

| Test name | What it pins down |
|---|---|
| `写下去的值读得回来` | Full round trip |
| `文件头那段注释不影响读` | The header comment is a parseable TOML comment, not something that turns the file into a syntax error |
| `设置文件是_0600` | ⚠️ Permission bits. **This one is only meaningful on unix** |
| `坏文件当空的用而不是报错` | See above: a broken setting must not make the plugin unusable |
| `键里不许有点和怪字符` | See above: dotted keys make `all()` and `get()` contradict each other |
| `只收三种标量` | Table / function errors |
| `手改出来的复合值读回来是文本不是_nil` | See above "there are two kinds of bad reads" — this one is exactly that distinction |

⚠️ All cases go through `临时目录()` (each case gets its own directory); **none of them touch the real `~/.config`**.

---

## `src-tauri/src/focus/mod.rs` (657 lines)

**The forced-focus ledger** (2026-09-26). ⚠️ **This is a core feature, not a plugin** — the user's exact words
"Careful, this is not a plugin. This is a core feature", and the reason is in the file header: it needs **window focus**, it needs to **open an always-on-top window**,
it needs to **make sound**, and all three are outside the plugin sandbox (the `docs/12` §4.7a rule "plugins have no timer and receive no host events"
applies to it too, but not because it is a plugin — because it must count time itself).

### Key points of the "why" in the file header

1. **The model is an account balance, not a timer** (the framing the user set on 2026-09-26): focus deposits into it, distraction deducts from it,
and when it hits zero it rings. The user rejected the earlier "must ring every N minutes" scheme because that kind of timer has an obvious hole —
"switch back for 3 seconds every 19 minutes" would fool the whole thing.
2. **The balance is integer milliseconds in memory**, and minutes in settings. ⚠️ A floating-point error of one `f32` accumulated once per second would
keep piling up, and finally show up as "the balance displays 0:00 but it just won't ring" (or the reverse) — so **both deposits and withdrawals are computed as integer milliseconds**.
3. **Three invariants** (the entire correctness of this feature lives here, and the test cases pin each one):
| Invariant | What it says | What happens without it |
   |---|---|---|
| **No debt during the grace period** | The first `grace_seconds` seconds of lost focus **deduct nothing at all**; deduction starts at second `grace+1` | Switching out to look up a word gets you hit; punishing that densely is the same as not punishing |
| **The ledger freezes during an alert** | When the phase is `警报`, **neither reward nor penalty** | The alert window grabs focus itself ⇒ the main window "loses focus" ⇒ deduct again ⇒ ring again, collapsing all the way down |
| **Cooldown must accumulate back to the revive line** | After ringing once, `复活线` (10s–60s) must pass before it may ring again | Dismiss the alert and it rings immediately again; the user can never finish dismissing |

### `pub enum 阶段` and `名字()`

Three levels: `专注` / `走神 { 起于: Instant }` / `警报`, and `Copy` (passed out by value on every tick).
`名字()` provides `"focusing"` / `"away"` / `"alarm"` — ⚠️ **those are strings for the frontend to branch on,
not UI copy**; the UI copy is i18n'd by the frontend itself. ⚠️ **It is the single source of truth**: that one cell in `装快照`
goes through `名字()`; don't compare strings again anywhere else.

### `pub struct 快照` (the copy that crosses the boundary)

| Field | What it is |
|---|---|
| `running` | Whether it is running. ⚠️ This is **not the same thing** as "`state` is `null`"; the frontend needs both |
| `balance_ms` | Balance (milliseconds, may be 0) |
| `cap_ms` | Cap (`total_minutes` × 60000) |
| `phase` | One of the three `名字()` levels |
| `away_ms` | How long focus has been lost **this round** |
| `grace_ms` | Grace period (so the frontend can compute "how long until deduction starts") |
| `elapsed_ms` / `focused_ms` / `away_total_ms` | Session timing and two cumulative totals |
| `alarms` | How many times it has rung this round |

### Public interface

| Function | What it does |
|---|---|
| `pub fn 开始(状态, 设置) -> 快照` | Start. ⚠️ **Starting again does not reset the balance** (a test case pins this) — otherwise double-clicking would refresh a whole bar of quota for free |
| `pub fn 停下(状态) -> 快照` | Shut down; the snapshot goes back to empty |
| `pub fn 现在(状态) -> 快照` | Read-only copy; does not touch the ledger |
| `pub fn 窗口焦点(状态, 有焦点: bool)` | The main window's `Focused` event is fed to it. ⚠️ Gaining focus sets `走神` back to `专注`; ⚠️ **losing focus during `警报` does not change the phase** (that invariant) |
| `pub fn 确认(状态) -> 快照` | "I'm back": phase returns to `专注`, balance is cleared, **cooldown is applied**, snapshot is recomputed |
| `pub fn 起(app)` | Starts that **bare one-tick-per-second thread** (`std::thread`, not `tokio::time` — there is not a single tokio timer anywhere in this repo) |

### ⚠️ Three pitfalls you must remember

1. **Events and window opening both happen after the lock is released**. The order within one tick is: take the lock and compute this tick → release the lock → `emit(EVENT_FOCUS)`
→ `如果响了 alarm::响` → **`alarm::对账(阶段)`**. Running frontend code while holding the lock is a lock-ordering problem.
2. ⚠️⚠️ **The alert window's `Focused` must never count as "the user is back"**. That shot is dispatched by `lib.rs`, and the criterion is pinned to
`window.label() == "main"`: the alert window grabbing focus also emits a `Focused(true)`, and if that were counted in,
"what should be punished becomes what should be rewarded", the alert would clear itself on the next tick, and **the whole feature would fail on the spot**.
3. **There is no edge to wait on for opening/closing the window**, so every tick **reconciles** against the phase (`alarm::对账`) — see `BUG-41`.

### Tests (13)

| Test name | What it pins down |
|---|---|
| `一直专注会攒到上限就停` | Capping; you can't bank two hours first |
| `一直走神到归零才响一次` | When it rings |
| `宽限期内不扣钱` | Invariant ① |
| `走神超过宽限才开始扣` | The second half of invariant ① (deduction only starts at second `grace+1`) |
| `切回来一下刷不出额度` | That "switch back for 3 seconds every 19 minutes" hole |
| `警报中账本冻结` | Invariant ② |
| `冷却要攒回复活线才解除` | Invariant ③ |
| `确认之后余额归零且带冷却` | The three things of `确认` together |
| `没在跑的时候一切都是空的` | The `running: false` level |
| `重复开始不会重置余额` | Double-clicking must not refresh quota |
| `停下之后快照是空的` | Same as above |
| `得焦会把走神改回专注` | `窗口焦点` |
| `警报中失焦不会改阶段` | ⚠️ The entry side of invariant ② — the **control group** for that label criterion in `lib.rs` |

⚠️ These are all pure ledger test cases that **need no window** (injecting `Instant` to drive the tick), so whether this feature "computes correctly"
can be run every day; only opening a window tells you whether "it can pop up" (`docs/06` §5.28).

---

## `src-tauri/src/focus/alarm.rs` (191 lines)

**The alert window and that one sound** (2026-09-26). Three things in the file header, each more important than the last.

### Why it must be **another real window**

What the user wants is "a large red popup **on top**", and when the alert triggers the user **has already switched to another application** —
the main window is **behind** those windows. No matter how big and red the red cloth covering the main window is, he can't see any of it on the other application,
and will only hear a sound without being able to find who is calling. So it is a real system-level window:
`decorations(false)` ＋ `always_on_top(true)` ＋ `fullscreen(true)` ＋ `focused(true)`，
title `Back to writing`, with an independent frontend entry `windows/focus-alarm.html` (`src/main.tsx`
branches after reading the root element's `data-window="focus-alarm"`).

⚠️ **No close button, no minimize**: leaving a "later" is the same as leaving a back door.

### Both opening and closing recognize `阶段` as the single source of truth

The timing thread calls **`对账`** once per tick: if the phase is `警报` and the window is not open, open it; if not and the window is open, close it.
So **there is no second piece of "when to close the window" logic** — `确认` only changes the phase, and the window disappears by itself on the next tick.
⚠️ The cost is up to one tick of delay (1 second); the benefit is that "who is responsible for closing the window" exists in only one place.
⚠️ **Don't call `关窗` again inside `确认`**: that would give "who is responsible for closing the window" two places, and missing one means "the window is still there after clicking the button".

### Both ways of closing must count

1. The "I'm back" button in the window → the frontend calls `nota_focus_ack`;
2. ⚠️ **Alt+F4 / the window manager closing it directly** → also call `确认` in `lib.rs`'s `Destroyed` dispatch.
Without item 2 you get the most unpleasant kind of failure: the window is closed, the phase is still `alarm`, and the next tick **opens another one**
— every time the user presses Alt+F4, another window pops up.

### Public interface

| Item | What it is |
|---|---|
| `pub const 窗_LABEL` | `"focus-alarm"`. ⚠️ The two dispatch sites of `lib.rs` rely on it |
| `pub const EVENT_BEEP` | `"nota:focus-beep"`; the frontend makes the sound on receiving it (**the timbre belongs to the frontend**) |
| `pub fn 响(app, 设置)` | Make the sound (only `设置.sound` fires that shot) + open the window. ⚠️ It runs on the **timing thread**, so nothing blocking is allowed inside |
| `pub fn 开窗(app)` | If it already exists, **just raise it again** (the user may have switched away again; "the window exists but is buried" and "the window doesn't exist" are the same to him). When it can't be opened, **only log + fall back to the system beep** — no toast (the main window that could show a toast is behind the user, which is the same as not showing it) |
| `pub fn 关窗(app)` | If it doesn't exist, do nothing. ⚠️ Normally called by `对账` |
| `pub fn 对账(app, 阶段)` | **The fix for BUG-41**: actually wire "the design written in the file header" into the timing thread |
| `pub fn 系统提示音()` | Fallback sound: `canberra-gtk-play -i alarm-clock-elapsed` → `dialog-warning` → `aplay …/Front_Center.wav`; if all three fail to start, just log. ⚠️ **It does not synthesize sound itself** (that would require writing a WAV first and then finding a player); whether the timbre sounds good is not the fallback's concern |

⚠️ The parameter takes the `阶段` enum rather than `&str`: comparing `"alarm"` again inside `对账` would be **a second source of truth**.

---

## `src-tauri/src/heartbeat.rs` (105 lines)

**Panel heartbeat** (2026-09-26): lets panels that declare `live` **move on their own with time**.

The "writing statistics" the user asked for on 2026-09-26 is a **real-time** thing, and before this, panel content had only three refresh moments:
switching to it, the plugin calling `nota.ui.refresh`, or clicking a button on the panel. ⚠️ All three are "**something happened**";
none of them is "**time passed**" — and that is exactly the one "real-time" needs.

### ⚠️ Why the heartbeat lives in the host, not the plugin

**Not giving Lua a timer** is deliberate, not a missing line: adding it is not "one more function", it is **switching to a different plugin model**.
Today all plugin code is "called once, runs through, returns", and every execution happens **inside some host call** —
so who owns the lock, who owns the thread, where errors are reported, and whether that code still exists when the plugin is disabled all have a clear owner.
Letting the plugin wake itself up would require answering those four questions one by one, and this repo has no ready-made answer for any of them
(incidentally: on the "not implemented" table in `docs/12` §6, "no CPU limit / no timeout watchdog" is still hanging —
a dead loop that can wake itself up is much harder to contain than a dead loop that gets called).

So take **another** path: the plugin stays passive and only tells the host in `register_panel{ live = true }`
"this page of mine should move with time", and the host beats the time.

### Four rules (all in the file header)

| Rule | Reason |
|---|---|
| **One tick per second** (`const 拍子`) | Only a one-second step looks "real-time"; any faster and the human eye can't tell the difference. ⚠️ It is **also** the upper bound on how often the plugin `render` is re-run, so this number doubles as the budget for "how many times per second a plugin may be run" |
| **Only call the pages with `live`** | If all were called, a panel like git's that runs `git status` in `render` would **spawn a subprocess every second**, and it doesn't need real-time at all |
| **Not a content channel** | It only sends "you should re-pull" (same as `nota.ui.refresh`); the content is still pulled by the frontend and `render` runs live. ⚠️ Criterion: drop this event entirely, and what the panel shows when opened is still correct |
| **Send it even when the panel isn't shown** | The host doesn't know which page the user has open (that's the frontend's account); extra sends are dropped by the frontend itself. To save them, the host would have to know "which page is open now" — that is copying UI state into the host, which is exactly "two sources of truth" |

⚠️ **The `plugins` lock is held only for the moment of taking the list**: the lock is released as soon as the block below ends, and is never carried into `sleep`
(which only returns after a second). ⚠️ Taking the list reads the registry (`plugin/mod.rs::跟着动的面板`) and **does not run plugin code**,
so there is no such thing as "the heartbeat dragging in some slow plugin's `render`".
⚠️ The thread is a **bare `std::thread`**; `Heartbeat` **does not enter `AppState`** (same as `DevServerState` /
`ReviewState` / `ProbeCache`); exit relies on `Heartbeat::stop()` (`RunEvent::Exit`), at most one tick late.

---

## `src-tauri/src/commands/focus.rs` (95 lines)

The six forced-focus commands. ⚠️ **This layer has no criteria** — it only forwards requests to `focus::*` and `广播`s the result back;
not a single rule lives here (consistent with the other `commands/*`).

| Command | What it does |
|---|---|
| `nota_focus_get` | Read a snapshot |
| `nota_focus_start` | Start (reads the settings in `AppState` and hands them to `focus::开始`) |
| `nota_focus_stop` | Stop |
| `nota_focus_ack` | "I'm back" |
| `nota_focus_beep` | When the frontend can't play the sound, forward to the host fallback (`alarm::系统提示音`) |
| `nota_focus_close_alarm` | Close the alert window. ⚠️ **The frontend has no call site for it** — it is for debugging and shutdown |

⚠️ It operates on **two** pieces of managed state, `FocusState` and `AppState`: the ledger is in the former, the settings in the latter.
⚠️ The snapshot returned by the command is **not** what the UI should trust: the balance changes every second, so the `nota:focus-state` event is authoritative
(the comment in `src/bridge/ipc.ts` says this).

---

# Frontend

The frontend's type definitions are centralized in `src/bridge/ipc.ts`; component files only import types.
⚠️ All interfaces and the Rust-side structs are **two hand-copied definitions**, with field names corresponding one-to-one
(the Rust side is snake_case, and the frontend is snake_case too — **no camelCase conversion is done**;
field names like `ui_font_size` / `confirm_unsaved` / `content_width` are also underscored in the frontend).

---

## `src-tauri/src/lua/api/diff.rs` (497 lines)

`nota.diff` — parsing and applying **change blocks** (added 2026-09-24, 13 test cases).

### What It Does

A piece of ordinary text, with a fenced block attached at the **very end**:

~~~text
我把第二句改短了。

```nota-diff
- He slowly walked over.
+ He walked over.
```
~~~

Lines starting with `-` are **the lines in the original text that are to be replaced**, and lines starting with `+` are the new wording that replaces them.
The way it is applied is to **find those lines verbatim and replace them in place**—not to "overwrite the whole document with the new text."

### ⚠️ Why It Lives in the Host, Not in the AI Plugin

It grew up alongside the AI plugin (the user asked for "AI generates a diff, written at the end with special annotations"),
but it is **not exclusive to AI**: any plugin that says "I suggest you change the document to this" needs the same thing,
and the rendering of that `kind = "diff"` block in the UI **has long belonged to the host** (the `ui/panel-nodes.ts` whitelist).
One format implemented in two places will drift sooner or later, and the symptom of drift is "two lines that are clearly identical, yet it says not found."
Also, it is the **only place that can corrupt the user's document**, so it must be pinned down case by case by unit tests—
the core `解析` / `应用` are **plain Rust functions that know nothing about Lua**, and `build()` only does the wrapping.

⚠️ **It does not touch the document** (it does not import anything from the `document` side): the sentence that gets written in is always in
the **plugin's** hands, which means **the user always has to click to confirm**.

### Three Rules (there is an identical table in `docs/13` §11 and in the AI plugin's `SYSTEM_PROMPT`)

| # | Rule | Why |
|---|---|---|
| 1 | **Failure = nothing was done**: either give the new full text, or give a reason, **never give a half-finished result** | "Half changed" is far worse than "not changed": the user pressing Ctrl+Z has no idea which step to go back to |
| 2 | The `-` lines must be **verbatim identical to a contiguous passage** in the document | Models often change punctuation or add spaces. Better to report "not found" than to guess with approximate text |
| 3 | **No `-` line = append to the end of the document** | When there is no anchor point, do not guess the position |

### Where It Is Lenient (all cases of "if it can't be recognized, treat it as ordinary text / ignore it," never an error)

- The closing `` ``` `` **漏写也认**；围栏行**前后允许有空白**（`trim` and only counts if the whole line is equal)
- **An empty change block counts as not written** (models occasionally draw an empty block to mean "no change needed")
- Lines inside the fence that are neither `-` nor `+` are **counted (`坏行`) and not treated as changes**—the panel must report this count truthfully
- Multiple changes are **applied in order of appearance**; the second one searches forward from the previous anchor point, and if not found **searches again from the beginning**
(the model wrote them in the wrong order)
- **CRLF** is stripped per line as `\r` before matching, and restored when joining; the trailing newline is kept if present

### Test Coverage (13 cases, `cargo test`)

Basic replacement / if not found, **reject the whole thing** (not skip that spot) / `-` lines not contiguous must be rejected /
Pure insertion (including empty document) / two changes in order / **two changes written in reverse order** / bad line counting / no fence /
**missing closing fence** / empty change block ignored / **CRLF preserved** / pure deletion / deleting the blank line at the end.

⚠️ **These cases are exactly why it must be in Rust**: the input is "a piece of text the model made up on the spot,"
and the shapes encountered in the wild (a missing fence, an extra `\r`, reversed order) cannot be exhausted through the interface.

---

## `src-tauri/src/lua/api/time.rs` (211 lines)

`nota.time` — wall clock, **with local date** (added 2026-09-27, 4 test cases, **no capability required**).

### What It Solves Is "the Plugin Can't Compute It"

The sandbox has no `os` and no `date` (the `lua/mod.rs::硬化的_lua()` whitelist); the only thing the plugin has on hand
for another time is `document.stats().clock_ms`—that is a **monotonic clock** (milliseconds since the application started).
Taking differences is fine, but it **cannot answer "what day is it now"**: it starts from 0, has no time zone, no epoch,
and across midnight it still ticks up one notch at a time. Yet writing statistics need to be bucketed by day (`docs/07` item 65).

### Interface: Only One Entry Point, `now()`, Giving a Whole Set at Once

| Field | What It Is | What It Is For |
|---|---|---|
| `now_ms` | Unix milliseconds (wall clock) | Timestamping records, computing "how long ago" |
| `day_start_ms` | Unix milliseconds of **local** midnight today | Deciding whether a record counts as "today" |
| `ymd` | `"2026-09-27"` | The **key** for day bucketing (compared directly as a string, no re-parsing needed) |
| `y` `mo` `d` `hh` `mi` `ss` | Local year, month, day, hour, minute, second | Assembling human-readable dates (⚠️ **no leading zeros**) |
| `wday` | Day of week, **0 = Monday** | Same as above |
| `tz_offset_min` | Local offset from UTC in minutes (UTC+8 = 480) | Diagnosing "why is the date wrong" |

⚠️ **Why not split into several functions**: across midnight the plugin would get "yesterday" from the first and "today" from the second,
the two sets of values contradicting each other, with no way to tell which half is wrong. Field names and contract are in `docs/13` §16.1.

### ⚠️ It Must Be the **Local** Date, Not UTC Like `plugin/package.rs::今天()`

That side only records a `added_at` in the trust table (**signature verification doesn't read it, the UI doesn't show it**), so being off by a day doesn't matter.
**This is completely different**: this date gets drawn into the **share image**, and the user will send it out—"today is September 26"
being off by a day is the kind of error that only gets pointed out **after sharing it with someone**. So this one spot is worth pulling in chrono.

### Test Cases (4) and Their Criteria

The date is computed locally rather than by UTC (16:00Z on the same day is already the next day in UTC+8, still the same day in UTC-5) /
the milliseconds since midnight are computed from local hour, minute, second / the assembled table is self-consistent and **the week starts on Monday** /
`now()` can really be called and reports the current moment.
⚠️ The last one **only pins invariants** (milliseconds since local midnight within `[0, 24h)`, `ymd` matching those three numbers),
not specific values—pinning those would tie the test case to this machine's time zone. `本地零点毫秒` was extracted as a generic
precisely so that assertions can be written with `FixedOffset`.

⚠️ The two daylight saving time branches (on fall-back take the earlier one, on spring-forward when skipping 0 o'clock degrade to "starting from this moment") **have no test cases**:
they can only be set up using the `Local` side, and writing assertions with `Local` amounts to restating the implementation in the test.

---

## `src-tauri/src/lua/api/data.rs` (370 lines)

`nota.data` — reading and writing the plugin's **own data** (added 2026-09-27, 5 test cases, requires `data.own`).

### Location

```text
$XDG_DATA_HOME/nota/plugin-data/<插件 id>/     # 本机 = ~/.local/share/nota/plugin-data/nota.stats/
```

⚠️ `<插件 id>` must go through `paths::安全文件名` (anything non-ASCII is replaced with `_`), so even if `/`
gets mixed into an id, it cannot carry a path out. ⚠️ **Put it in `data`, not `config`**: `config` holds **things the user should be able to
edit directly with an editor**, whereas this is the plugin's own ledger, written by the plugin and read by the plugin. The consequence of deleting this directory is only that
**that plugin's memory is gone**; not a single byte of the document body is affected—the criterion is in `paths::plugin_data_dir`.

### Four Functions

`dir` (the path of that directory; the plugin cannot compute it itself—the sandbox has neither `os.getenv` nor `dirs`) /
`read(name)` → text or `nil` / `write(name, text)` → `true` / `remove(name)` → `true`.

### ⚠️ Why Open a Separate Table Instead of Using the Two Existing Ones

| Existing | Why It Won't Do |
|---|---|
| `nota.fs` | It is **confined to the workspace** (`resolve_in`: after canonicalize it must be under the current workspace root, and with no workspace it is rejected outright). A plugin's ledger should not be written into the user's document directory; and with no workspace it is entirely unusable |
| `nota.settings` | That is for **settings**: the types it can store are deliberately small (text, numbers, booleans, **no tables, no arrays**). A writing record is naturally **a series** of records; using the settings file as a database turns it into a schema-less blob |

### Three Hard Boundaries

1. **Names accept only ASCII alphanumerics and `.` `-` `_`**, length ≤ 64, must not be `.` / `..`,
**subdirectories are not supported**. ⚠️ **Deliberately different** from `settings.rs::键合法吗`: here `.` is additionally allowed
(data files are **files**, and `day-2026-09-27.txt` is perfectly normal), whereas settings keys must not contain dots because
TOML treats that as nested-table syntax.
2. **Writes are atomic**: write `<名字>.tmp` first, fsync, then rename. ⚠️ The order must not be reversed—reversed, a power loss
would produce an empty file where "the name already points to the new file while the content is still in the page cache." ⚠️ The `.tmp` suffix is
**added by the host**, so a plugin cannot use it to overwrite someone else's file. Permissions 0600 / directory 0700.
3. **A single read or write is capped at 1 MiB** (**foolproofing**, not defense against malice: a plugin can already call once per second). ⚠️ Over the limit
**errors out and not a single byte is written**—the check is written before `ensure_dir`, so "when blocked, not even the directory is created."

### ⚠️ Three Places That "Look Like They Should Error but Actually Don't"

| Situation | Result | Why |
|---|---|---|
| The `read` file does not exist | `nil` | "Never recorded yet, starting from zero" is a **normal state**. ⚠️ But **failing to read** (permissions, not UTF-8, over the limit) **must error**: the two situations mean the opposite ("the ledger is broken, the user should know" vs "never recorded yet"), and merging them into one would **treat a broken ledger as a new day** |
| The `remove` file does not exist | `true` | Same as `settings.set(k, nil)`: the semantics are "**guarantee it is no longer there**" |
| The directory does not exist yet | Create | `write` will `ensure_dir` first. ⚠️ Only `write` creates it—`read` / `remove` do not |

### Test Cases (5)

The `名字合法吗` one is a **security test case, not a format test case** (the name comes from the plugin, and using it to build a path would be an
arbitrary path read/write entry point); `../x` / `a/b` / `a\b` / `/etc/passwd` / Chinese names are each pinned down;
the other four: what is written can be read back, and once deleted it is gone (including "no `.tmp` residue left behind") / too large means not written
(**goes through the real table**, not calling the pure function directly—if only `大小合法吗` were pinned, the guarantee that "the check is before `ensure_dir`"
would have no one watching it) / a round of read, write, delete in Lua / bad names cannot get into the filesystem.
⚠️ `装()` was split out **for the test cases**: `build()` computes the user's **real** data directory.

---

## `src/main.tsx` (73 lines)

React entry point, four things:

1. `installErrorHooks()` — install it early (see `ui/ErrorBoundary.tsx`)
2. `document.getElementById("root")`, and if not found, `throw new Error("找不到 #root 挂载点；index.html 被改坏了？")` directly
3. `ReactDOM.createRoot(root).render(<React.StrictMode><App /></React.StrictMode>)`
4. `import "./styles/theme.css"` and `"./styles/app.css"` (the order matters: theme variables first, application styles after);
then `"./styles/sidebar.css"` (left sidebar) and `"./styles/bars.css"` (the bar above the editing area)
etc., **all placed after `app.css`**—their selectors overlap with `app.css`, and order is used to override them

⚠️ `React.StrictMode` in development mode **runs effects twice**. The `EditorPane` in there
`disposed` check was written for exactly that.

No exported functions (`main.tsx` has no export).

---

## `src/App.tsx` (963 lines)

⚠️ **On the evening of 2026-09-27, two wiring changes were added to this file** (neither is a new component; both are "pass that value from settings in"):
① **Overlay of keybinding overrides**—`ui/commands.ts::应用键位覆盖` overlays `settings.keys.overrides`
(the delta table, see `docs/03` §5.6f) onto the menu table; **the overlay happens here** (the factory keybindings are still `commands.ts`'s
`MENUS`); ② **Startup profile**—`ui/useStartup.ts` reads `files.startup` and passes it as an argument to
`ui/useSession.ts::接上会话` (see `docs/03` §5.6e). ⚠️ The two are anchored differently: **keybinding overrides** are
read once in this file and overlaid by `useMemo` (with `settings?.keys?.overrides` in the dependencies); **startup profile**
is read by `ui/useStartup.ts` itself—applied immediately once settings arrive, while the rest of the startup IPC continues in parallel.
**Do not read the settings file again in child components**.

Application shell: state orchestration + layout. The file header states that this layer does only three things—**fetch data, dispatch events, assemble layout**;
all editor work is in `ui/EditorPane.tsx`, all file tree work is in `ui/Sidebar.tsx`, and this file takes on neither of those two categories.

`export default function App()`, no props.

⚠️ **On 2026-09-24, five blocks were moved out along responsibility lines** (starting from 1118 lines, running right up against the 1000-line hard limit in §0.4):
the menu's three criteria + shortcut dispatch + the two native menu effects → `ui/useMenus.ts`;
the two dialogs' "who is waiting for an answer" → `ui/useDialogs.ts`;
export and print → `ui/useExport.ts`;
document theme apply/switch/open directory → `ui/useDocTheme.ts`;
"send a menu command into the editor" → `ui/useEditorCommands.ts`.
All five blocks are **things unrelated to shell layout**; after moving them out, this file returns to its position as "skeleton + wiring operator for each feature module."

⚠️ **On 2026-09-25, six more blocks were moved out** (998 lines before the move, only two lines left before the hard limit): the shell's two show/hide →
`ui/useChromeVisibility.ts`; the hint bar → `ui/useToasts.ts`; the five document items → `ui/useDocuments.ts`;
the four clipboard items → `ui/useClipboard.ts`; focus/fullscreen and Esc exit → `ui/useImmersive.ts`.
Like the five blocks above, their criterion is all the same—**unrelated to the shell skeleton**—**that is the ruler for whether something should be moved**.

⚠️ **"Moved five blocks" does not equal "got smaller"**: after the first two moves it was actually still at 916 lines—in the same batch
wiring for the format toolbar and find bar was added to it, and what was moved out and what was added in exactly canceled out. **"Split up" and "got smaller" are not
the same thing**; to check line counts you have to recount, not infer.

⚠️ **The `key` of the three slots in the `.app-main` layer must all be different from one another** (2026-09-25, BUG-33).
The find bar's key is `` `find-${activeDoc.id}` ``, and the editing area's is `activeDoc.id`—**prefixes were added deliberately**:
both places originally wrote `activeDoc.id`, and in the same layer there was also a slot that is often `false` (the format toolbar);
when React cannot match by position it falls back to the "look up by key" path, and that table is a Map, **which overwrites on key collision**—
the overwritten old fiber is neither reused nor deleted, **and the DOM node stays in `.app-main` forever**
(symptom: a closed find bar is still on screen, and pressing `Ctrl+H` stacks another one). The full mechanism and criteria are in
`docs/04` §2.2a and `docs/07` §2 BUG-33. 📌 **When adding a fourth slot, keep the keys staggered as well.**

### Fourteen states + Four Refs (counted by `grep`, recounted 2026-09-25)

⚠️ **You cannot count these two numbers with `grep -c 'useState('`**—type parameters sit in the middle (`useState<Document[]>([])`),
and that pattern only matches a few lines, so the count comes out too small. What you need to count are the lines starting with `= useState<` and `= useRef<`.

📌 **As of 2026-09-24, the two states `plugins` / `panels` are no longer here**, and along with the plugin menu items and
"run a plugin command" they were moved into `ui/usePlugins.ts` (this file only destructures
the five names `plugins` / `panels` / `menus` / `handlers` / `调` for use).

📌 **On 2026-09-25, two more were removed**: `toasts` was moved into `ui/useToasts.ts` (the rule for when the hint bar disappears
has two counterintuitive branches, see that file). ⚠️ In the same batch, `statusBarOpen` /
`formatBarOpen` **It's not moved away, it's cancelled**—they now derive from `settings.appearance`
(`ui/useChromeVisibility.ts`), because the root cause of "turn it off in the menu, restart, and it comes back; turn it off in settings and nothing happens"
is these two pieces of in-memory state.

The table below has been **recounted and checked against the code** (⚠️ when counting this pass on 2026-09-25, it was found that
the two default values `dockOpen` / `sidebarOpen` were still written as `true` in the table, while the code on 2026-09-24
had already changed them to `false`—that is exactly the user's statement "when the app opens by default, do not expand the two menus").

| Name | Type | Description |
|---|---|---|
| `docs` | `useState<Document[]>([])` | Data source for the tab bar and status bar |
| `activeId` | `useState<DocId \| null>(null)` | Determines whether to render `EditorPane` or `Home` |
| `settings` | `useState<Settings \| null>(null)` | `null` = not yet fetched |
| `workspace` | `useState<string \| null>(null)` | Normalized absolute path |
| `tree` | `useState<TreeNode[]>([])` | Only one level (`depth = 1`) |
| `themes` | `useState<DocThemeInfo[]>([])` | The scanned **document themes**, fed to the "Themes" column in the menu bar. **Fetched once at startup** |
| `settingsOpen` | `useState(false)` | Whether the preferences dialog is open. The entry point is the menu "File → Preferences" (`file.preferences`) |
| `dockOpen` | `useState(false)` | Right-side plugin panel. ⚠️ **Off by default** (the convention set by the user on 2026-09-24) |
| `sidebarOpen` | `useState(false)` | Left sidebar. ⚠️ **Off by default**. The menu "View → Show/Hide Sidebar" (`Ctrl+Shift+L`) and the left-end button in the status bar call the same setter; the sidebar itself no longer draws a separate close cross |
| `sidebarTab` | `useState<SidebarTab>("tree")` | Which page is currently shown in the left column |
| ~~`focusMode`~~ | — | **Moved to `ui/useImmersive.ts` on 2026-09-25** (merged with fullscreen into the same "immersive" concept; see that file). ⚠️ It **still does not go into `settings`**: it is the same kind as `dockOpen`, a "state while viewing" |
| `typewriter` | `useState(false)` | **Typewriter mode**. Same as above (this one did **not** move together with focus mode—it only has the editor-area half; see `editor/writing-modes.ts`) |
| `findOpen` | `useState(false)` | Whether the find bar is open (item 4 of `docs/07`) |
| `findStatus` | `useState<FindStatus>(空查找状态)` | Match information **reported by the editor**; the App does not compute it itself |
| `commandState` | `useState<CommandState \| null>(null)` | Cursor state **reported by the editor**. ⚠️ In source mode and when there is no document, it is `null` ("cannot be read"), not an empty state |

Four refs (⚠️ `MenuBar.tsx` internally has its own `barRef`, which does not count here):

| Name | Description |
|---|---|
| `editorRef` | `useRef<EditorPaneHandle>(null)`, the only channel through which the App reaches into the editor |
| `activeIdRef` | `useRef<DocId \| null>(null)`, so that an event-subscription effect that **runs only once** can also read the latest active document |
| `mainRef` | `useRef<HTMLElement \| null>(null)`, `<main class="app-main">`. ⚠️ **Added on 2026-09-25**, only to measure where its top edge is—the trigger band for the format toolbar hover tier is calculated from it (`ui/useChromeVisibility.ts`) |
| `formatBarRef` | `useRef<HTMLDivElement \| null>(null)`, the root element of `FormatBar`. ⚠️ Same as above: determining "is the pointer still over the toolbar" requires its **real bottom edge**; that position changes with whether the find bar is open, the UI style, and zoom, so calculating a constant would store the same number in two places |

⚠️ **`sidebarTab` and `dockOpen` are controlled**: the state lives in `App.tsx`,
and `Sidebar` / `StatusBar` do not hold it themselves. This is exactly why **the menu bar can toggle them**—
the menu is rendered in `App.tsx` and cannot reach a child component's local state (`Sidebar`'s `tab` on 2026-09-23 was
changed from `useState` for this reason). ⚠️ `typewriter` looks like "a child component's local state", but it is not:
it **has a checkable item in the menu**, so it must be held by the shell (the same applies to `focusMode`, except that on 2026-09-25
it moved into `ui/useImmersive.ts`—**"must be held by the shell" does not mean "must live in `App.tsx`"**).
⚠️ Conversely, the format toolbar and status bar entries **no longer live here** (2026-09-25):
they also have checkable items in the menu, but the real value has been changed to a derived value of `settings.appearance`—
the "checked state" follows the settings file and is no longer an in-memory copy that can conflict with the settings page.

⚠️ **`PluginDock` is an exception**: `plugins` / `panels` are controlled, but the **panel content** is held by itself
(`useState<Record<string, 面板状态>>` + a request sequence ref).
The content is "what was pulled back from the plugin at this moment"; no one else needs it, so it should not be lifted upward.
**The panel content should not be moved into `App.tsx` following the "controlled" rule either.**

### `askConfirm()` / `answerConfirm()` / `askPrompt()`: How the two custom-drawn dialogs are used

⚠️ **As of 2026-09-24, this pair of states and its two refs are no longer in this file**; they are in `ui/useDialogs.ts`
(`docs/04` §2.6b/§2.6d). This file only destructures `confirmReq` / `askConfirm` / `answerConfirm` /
`promptReq` / `askPrompt` / `answerPrompt`, six names, for use.

`askConfirm({title, message, confirmLabel?, danger?, hideCancel?}) -> Promise<boolean>`：
Put several pieces of state together into `confirmReq`, and at the same time **store the Promise's resolve in `confirmResolve`**;
`answerConfirm(ok)` takes out the resolve, clears the ref, `setConfirmReq(null)`, and fulfills it.
`askPrompt(...) -> Promise<{value, second} | null>` is the same.

⚠️ Both resolves are **a single ref, not a queue**—there can only be one dialog at a time.
⚠️ The confirmation dialog replaces the native `window.confirm` (item 29 of `docs/07`, already fixed): the latter **blocks the WebView**
and interrupts the composition state of Chinese input methods, for the same reason `Toasts.tsx` explicitly avoids `alert`.
⚠️ The input dialog replaces `window.prompt`—it is **disabled by default on WebKitGTK, and the call silently returns `null`**.

### `useCallback` Tools

| Signature | Behavior |
|---|---|
| `openPath(path) -> Promise<void>` | `api.doc.open` → `refreshDocs` → `setActiveId`, failure `toast(String(e), "error")`. **All four paths—dialog / file tree / drag-and-drop / command line—go through it**. ⚠️ On 2026-09-25 it was moved **above** the "startup" effect (that place needs to open files given on the command line); moving it back would be `Cannot access 'openPath' before initialization` |
| `refreshDocs() -> Promise<Document[]>` | `api.doc.list()` → `setDocs(list)` → **returns list** (`closeDoc` relies on the return value to get the new active tab) |
| `refreshTree() -> Promise<void>` | If there is no `workspace`, then `setTree([])` and return; otherwise `api.workspace.tree(undefined, 1)`, failure `toast(String(e), "error")` |

⚠️ `toast` / `dismiss` **are not in this table**: on 2026-09-25 they moved to `src/ui/useToasts.ts`
(both the TTL and "`ttlMs === 0` never disappears automatically" are over there; see `docs/04` item by item).

### Five `useEffect` (plus two sections that have been moved away)

**① Startup** (depends on `[toast, openPath, 接上会话]`)

```text
workspace / theme.list / startupFile 先并行开跑
  → Promise.all([settings.get(), settings.problem(), appLang()])
  → 定语言 + setSettings（界面风格 CSS 从这里开始取）
  → workspace / theme.list 到岸后各自 setState（不挡首帧）
  → 等 startupFile
  → 有设置问题就 toast(`设置读不出来了，这次按默认值启动。${…}`, "error", 0)
  → 有命令行文件就先 await openPath(那个文件)
  → await 接上会话(启动文件, 启动档)
     ├─ new-file：先 newDoc() 落一张白纸，再读最近 / 滚动侧车
     └─ last-file / last-session：恢复标签与工作区
  → markStartupReady()
失败 → toast(`启动时读取状态失败：${e}`, "error")

然后（无论上面成功与否）：
  await api.frontendReady()   // 失败只 console.warn，不影响使用
```

⚠️ The three plugin items (`plugin.list()` / `panels()` / `menus()`) **are no longer here**;
they moved to `ui/usePlugins.ts` (2026-09-24)—they have their own complete set of fetching and derivation over there.
⚠️ `api.settings.problem()` and `api.startupFile()` are two items added on 2026-09-25,
**neither is optional**: if settings problems are not reported, what the user sees is settings that "revert to default by themselves"
(and the next change can overwrite the original file); if command-line files are not connected, double-clicking `.md` opens a blank board.
⚠️ Command-line files go through `openPath` (**not** by writing another open logic here): that path already has
the three things "select tab / refresh list / show error toast". This is also why `openPath` must be defined **above this
effect**—see the `App.tsx` line in `docs/09` for details.

Use a `alive` flag to block setState after unmount; in `return`, set `alive` to false.
The background tasks for the workspace and theme list each check `alive` once. Editor reveal does not depend on these two:
once `newDoc()` or `openPath()` causes the editor instance to mount and focus, and the current document theme has been injected or confirmed unavailable,
`useBootReveal` shows the window; the sidebar and theme menu can be filled in within the next few tens of milliseconds. Theme font diagnostics are further
scheduled to an idle frame after the window is shown, avoiding traversing and actively loading all fonts before the first frame.

⚠️ **When the sidebar is collapsed, the file list does not perform recursive scanning**: `FileList` reads subdirectories only when both "the files page is visible and the sidebar
is not collapsed" are satisfied. Otherwise, restoring the workspace would scan the entire tree in the background, competing with the editor's first frame for disk and the main thread.

⚠️ **Themes are fetched only once here** (`api.theme.list()`). So after the user clicks "Open Theme Folder…" and drops in a
new theme, it **will not appear in the menu** and a restart is required—the debt is recorded as item 41 in `docs/07`.
⚠️ What is fetched back is `DocThemeInfo[]`, **all document themes, not a single UI theme**.
The entry points for the UI axes (style, light/dark, theme color) are in `ui/settings/`, not in the menu.

**② Event subscription** (depends on `[toast, refreshDocs]`)

```text
await Promise.all([
  on<NotifyPayload>(events.notify, (p) => toast(p.message, p.level)),
  on<DocumentEditPayload>(events.documentEdit, (p) => {
    if (p.id !== activeIdRef.current) {
      void refreshDocs();
      return;
    }
    if (p.op === "insert-at-cursor") editorRef.current?.insertAtCursorPlace(p.text);
    if (p.op === "replace-all") {
      editorRef.current?.replaceAllFromHost(p.text);
      void refreshDocs();
    }
  }),
])
```

- Use `alive` + the `unlisteners` array to handle "unmounted before subscription completes": on completion, if `alive`, put the
unsubscribe functions into the array; otherwise **unsubscribe each immediately**
- In `return`, unsubscribe all
- Host apply events are synchronized before plugin commands and panel pulls, so `nota.document` reads the document the user is viewing rather than a previously active tab.
- ⚠️ **Only 2 document-side events are subscribed here** (`notify` and `documentEdit`), while `bridge/ipc.ts`'s
`events` table has several more—plugin-related events each have their own subscription point: `pluginPanel` is in
`ui/PluginDock.tsx` (`ui/ReviewPane.tsx` subscribes once more, but only recognizes its own cell),
`pluginReview` / `pluginPanelFocus` are in `ui/usePlugins.ts`, `nativeMenu` is in `ui/useMenus.ts`,
**nothing is missing**. ⚠️ When counting this number, you can only check the source code:
on the `emit(` side and the `events` table side, **the one that is actually emitted prevails** (`docs/11` §7).
⚠️ Do not add `listen` here to wait for plugin UI registration—that kind of thing
is already registered when the plugin loads, earlier than this effect (BUG-13)
- ⚠️ **Do not compare revision; overwrite directly**: the comment says "if execution reaches this branch, it means the change was not initiated by this editor
(changes initiated by itself do not come back around)". The criterion is `origin === "plugin"`
- ⚠️ **`activeId` is not in the dependencies**; the callback reads `activeIdRef.current`. Previously `activeId` was in the dependencies,
so every tab switch unsubscribed everything and resubscribed, **and events arriving during resubscription were dropped**
- ⚠️ **The "not the active document" branch cannot be omitted** (backlog item 33): `setMarkdown` only takes effect for the currently mounted
editor; a non-active document has nowhere to put it; without `refreshDocs()`, React state still holds the old text,
and when the user switches back, `EditorPane` rebuilds with the old text, and the next debounced sync **overwrites the plugin's changes**

**③ Active document reporting** (depends on `[activeId, toast]`)

Write `activeIdRef.current = activeId`, and `api.doc.setActive(activeId)`.

⚠️ The backend only remembers "the last one created/opened". If it is not synchronized uniformly here, when the user clicks tab A and is viewing A,
the plugin calls `nota.document.get_text()` and gets B—the AI assistant plugin writing back by this path would **modify the wrong document**
(BUG-6). Putting it in an effect rather than only adding it to `TabBar.onSelect` is to also cover
the `open` / `new` / `close` paths (calling it one extra time is harmless; the backend is idempotent).

**④ Appearance** (depends on `[settings]`)

```ts
if (settings) return applyTheme(settings);
```

⚠️ **The return value must be handed out** (BUG-7): when `ui_mode = "auto"`, it attaches a `matchMedia` listener;
not accepting the return value means every `settings` change attaches another one, and the old ones are never removed.
⚠️ When `settings` is `null` (not yet fetched), the theme **must not** be flushed to the default value—that would make the first screen flash and then jump back.

**⑤ Document theme — ⚠️ moved to `ui/useDocTheme.ts` as of 2026-09-24**

The moved version:

```text
id = settings?.document_theme
css = id ? await api.theme.css(id) : null
if (alive) applyDocTheme(css)
```

After the move, **the dependency array changed**: `[themeId, themes]` (previously only id here). The extra `themes`
is **intentionally left as a future interface**—after the list is rescanned, the CSS must be able to be fetched again (item 41 of `docs/07`); today the list
is only fetched at startup, so this dependency will not fire for now.
The reason for moving is not just line count: these three things (apply / switch / open directory) share the same premise—**document themes
only affect the editor area**; only when placed together does that constraint have a landing point. The file header there writes the remaining points (take id, not path;
the separate rhythm from ④; quietly fall back when CSS cannot be fetched), and they are not repeated here.

**⑥ Refetch file tree** (depends on `[refreshTree]`)

```ts
void refreshTree();
```

Comment: `refreshTree` already depends on `workspace`, so there is no need to list it again here.

**⑦ Shortcuts — ⚠️ moved to `ui/useMenus.ts` as of 2026-09-24**

**As of 2026-09-23, key branches are no longer handwritten**; instead, a table is looked up:

```ts
const accelIndex = useMemo(() => buildAccelIndex(MENUS), []);
useEffect(() => {
  const onKey = (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229) return;          // ① 组字中，一个都不抢
    const id = accelIndex.get(accelSig(eventAccel(e)));      // ② 查表
    if (!id) return;                                         //    查不到 → 放行
    if (isOutsideEditor(e.target)) return;                   // ③ 焦点在输入框里
    if (disabledCommands.has(id)) return;                    // ④ 灰掉的项
    const handler = menuHandlers[id];
    if (!handler) return;                                    // ⑤ 没实现
    e.preventDefault();
    handler();
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}, [accelIndex, menuHandlers, disabledCommands]);
```

**The table itself is not here; it is in the `accel` field of `ui/commands.ts`**—this is only its consumer.
The complete key list, and which ones can be pressed and which cannot, are written in `docs/04` §4.

⚠️ **The entire section (including `accelIndex`'s `useMemo` and this effect) moved on 2026-09-24 to
`ui/useMenus.ts`**—for the same reason as `menuHandlers` / `disabledCommands` / `menuChecks`
those derived tables: **they are unrelated to the shell layout**, and living here only makes this file longer and longer.
This file now only passes `menuHandlers` as a parameter to `useMenus()`, and gets back
the three values `{ disabledCommands, menuChecks, usingNativeMenu }`.
⚠️ The criteria themselves have not changed at all; the four notes below are still valid—only **to change them, go to
`ui/useMenus.ts` to change them**.

⚠️ **② "If not found, let it through" is required**: `Ctrl+C/V/X` belongs to the system (`Ctrl+B/I/Z` now
**can find it**, going through Nota's own `runCommand`; see `docs/04` §4).
**It must not be changed to "swallow if there is a modifier key"**—that would break the system clipboard.

⚠️ **④ means "gray = shortcut also disabled"**. This is not a defect but the only coherent convention;
see `docs/04` §4 for the reason.

⚠️ **Not checking focus is not acceptable** (③): pressing `Ctrl+N` in an input box in the settings panel should not create a new document.
But `isOutsideEditor` must let through `contenteditable` **inside the editor**—
the ProseMirror tree is also `contenteditable`; if it were not let through, no shortcut would work in the editor.

### The derived tables in the menu bar

⚠️ **As of 2026-09-24, most derived tables are in `ui/useMenus.ts`**; ⚠️ **as of 2026-09-26, `menuHandlers`
has also moved**, and now lives in `ui/useCommandTable.ts` (on the `App.tsx` side there is only one
call site of `const menuHandlers = useCommandTable({…})`—**the source of truth for "whether it is implemented" is no longer in
`App.tsx`**; do not look there when changing it). See those two sections.

| Table | How it is computed | Purpose |
|---|---|---|
| `menuHandlers` | **Handwritten** `Record<string, () => void>` (now in `ui/useCommandTable.ts`); the keys are the entry ids in `commands.ts` | The landing point for clicking a menu item. **No key = this item is not implemented** |
| `disabledCommands` | Traverse `MENUS` (including submenus); if any of the three criteria holds, it enters the set: not implemented / `needsDoc && activeId === null` / `光标条件` not satisfied | Fed to `MenuBar`'s `disabled`, the native menu's `enabled`, and step ④ of shortcuts |
| `menuChecks` | Handwritten `Record<string, boolean>`: `view.toggleSidebar` / `view.outline` / `view.fileTree` / `view.toggleDock` / **`view.toolbarAlways` / `view.toolbarHover` / `view.toolbarNever`** (as of 2026-09-25, replacing the original `view.formatBar`, because the toolbar changed from "one boolean" to three tiers) / `view.statusBar` / `view.modeWysiwyg` / `view.modeSource` / `view.slidev` / `view.focusMode` / `view.typewriter` / `view.fullscreen` | Fed to `MenuBar`'s `checks`, to draw that `✓` |
| `accelIndex` | `buildAccelIndex(MENUS)` (`ui/accel.ts`), **derived from the `accel` field** | Shortcut dispatch. The same `MENUS` is also fed to `buildNativeTree` (`ui/nativeMenu.ts`) to derive the native menu |

⚠️ **Three keys were newly added on 2026-09-24**: `file.exportHtmlPlain` / `file.exportHtmlStyled` /
`file.print` (their landing points are all `ui/useExport.ts`). In the same column, PDF / Word / ODT / LaTeX / Epub /
The image is **still gray on purpose**—`commands.ts` has an entry, `menuHandlers` has no key, so
`disabledCommands` collects them. **It's not missing, it's just not done in this batch**.
⚠️ That print item is **not "print inside the app"**: it is "export the styled copy + hand it to the system default program",
so the prompt must state both steps clearly, otherwise users will think paper comes out as soon as they click.

⚠️ **`menuHandlers` is the sole criterion for "whether this item can be fulfilled"** (see the paragraph at the top of `ui/commands.ts`).
Add a key to it and the corresponding menu item lights up—**this is an intentional single point**; no other place should write another copy of the flag.
⚠️ **It is only the first criterion**: the second is `光标条件` of `ui/useMenus.ts` ("whether the cursor is at this moment in a
suitable position"; the ten requirements of the table require `inTable`), and the third is `needsDoc`. ⚠️ All three have **only one
exit** (`disabledCommands`), deriving three consumers—the symptom of writing one copy each is "the menu is gray
but the shortcut still runs", with no error and no crash, only making users feel this app has a different temper every time.

⚠️ **The three edit-mode items are "pick one of three", and since 2026-10-07 they are session state like the others.**
The only home is that `useState<ViewMode>("wysiwyg")` in `ui/useFileKindMode.ts` (the `文件类型.模式`
called by `App.tsx`); it feeds three places at once—the three `✓` in `menuChecks`,
`<EditorPane mode={viewMode}>`, and the `设模式(...)` in the three handlers.
**The three places must share the same source**: the symptom of storing one copy each is "the ✓ in the menu is on A, but the edit area is B".
⚠️ The default value `"wysiwyg"` also has **only that one place** (it previously also had to be aligned with the Rust-side `ViewMode::default()`;
that enum has been deleted, see the paragraph above this section).
⚠️ **They used to differ from other `view.*` entries: they had to be persisted**—back then it was a "still like this next time you open it"
preference, going through `updateSettings` (change memory first, then write the backend; roll back on failure). **That difference is gone**:
the user decided on 2026-10-07 that "default startup is WYSIWYG", the mode became session state and is not persisted,
the three handlers go through `设模式` (`useCommandTable.ts`), and in `useCommandTable`'s parameters
that `改设置` thus lost its last reader and was deleted along with it.

⚠️ **The `✓` in the theme column is not in `menuChecks`**; it is in `MenuBar.tsx`, computed on the fly by `themeChecks()`
and merged at render time (the entry's id comes from the backend and cannot be copied into a static table). See `docs/04` §3.3.

### Business functions (all `useCallback`)

⚠️ **2026-09-25: most of this table no longer lives in `App.tsx`**—the five document items (`openPath` /
`newDoc` / `saveDoc` / `reloadDoc` / `closeDoc`, plus `openViaDialog` / `openFolder`)
and the four clipboard items moved to `ui/useDocuments.ts` / `ui/useClipboard.ts`, and fullscreen moved to
`ui/useImmersive.ts`. They are kept in the table because **the behavior descriptions are still valid**, only the location changed
(that row will say so). `updateSettings` / `showAbout` are still in `App.tsx`.

| Function | Signature | Behavior / Failure |
|---|---|---|
| `openPath` | `(path: string) => Promise<void>` | `api.doc.open(path)` → `refreshDocs()` → `setActiveId(id)`. Failure → `toast(String(e), "error")` |
| `newDoc` | `() => Promise<void>` | `api.doc.create()` → `refreshDocs()` → `setActiveId(id)` |
| `saveDoc` | `(id: DocId, forceDialog = false) => Promise<void>` | See below |
| `reloadDoc` | `(id: DocId) => Promise<void>` | If there are changes, `askConfirm` first ("discard and reload"); `api.doc.reload(id)` → **only when it is the active document** `setMarkdown(fresh.text)` → `refreshDocs()` |
| `openViaDialog` | `() => Promise<void>` | `openDialog({title:"打开", multiple:false, filters:[{name:"Markdown", extensions:["md","markdown","mdx","mdown","mkd","txt"]}]})`, only `openPath(picked)` if a string is returned. **Cancellation is not an error** |
| `openFolder` | `() => Promise<void>` | `openDialog({title:"打开文件夹", directory:true})` → `api.workspace.open(picked)` → `setWorkspace(canonical)` → `api.workspace.tree(undefined, 1)` directly `setTree` (**did not go through `refreshTree`**) |
| `closeDoc` | `(id: DocId) => Promise<void>` | See below |
| `updateSettings` | `(patch: Partial<Settings>) => Promise<void>` | **Change memory first** (theme and font size must take effect immediately) → `api.settings.set(next)`; on failure **roll back to `previous`** and toast. Avoids "the UI shows the new value, but reopening reverts it" |
| ~~`pickTheme`~~ | — | **Moved to `ui/useDocTheme.ts` on 2026-09-24** (together with the item below it) |
| ~~`openThemesDir`~~ | — | Same as above |
| `copyAsMarkdown` | `() => Promise<void>` | `editorRef.getMarkdown()` → `navigator.clipboard.writeText()`. **Moved to `ui/useClipboard.ts` on 2026-09-25** (called `复制为Markdown` there) |
| `toggleFullscreen` | `() => Promise<void>` | **Moved to `ui/useImmersive.ts` on 2026-09-25** (called `切换全屏` there). ⚠️ The implementation changed too: it is now `setFullscreen(!(await isFullscreen()))` **and synced back**, not local bookkeeping |
| `showAbout` | `() => Promise<void>` | `getVersion()` (**still pops up even if it cannot be fetched**; that is exactly where users go to check the version) → `askConfirm`, `hideCancel: true` |

**The flow of `saveDoc`**:

1. `docs.find(d => d.id === id)`; if not found, **silently return**
2. If `forceDialog || !doc.path`: show `saveDialog({title:"保存为", defaultPath: doc.path ?? `${doc.title}.md`, filters:[{name:"Markdown", extensions:["md","markdown","mdx"]}]})`;
**user cancels (returns falsy) → return directly**, no error
3. `const text = editorRef.current?.getMarkdown()` — **force a sync once before saving**,
because the mirror may still be missing the last few keystrokes; when `text !== undefined`, `await api.doc.sync(id, text)`
4. `api.doc.save(id, target)` → `refreshDocs()` → `toast(\`Saved to ${written}\`, "success")`
5. Failure → `toast(String(e), "error")`

⚠️ The frontend **does not sync the content itself before saving** (the `save` in Step 4 uses the backend mirror)—this is exactly why Step 3
exists. The symptom of missing Step 3 is "the saved file has fewer characters at the end than the screen".

⚠️ The **suffix tables of both dialogs include `mdx`** (backlog item 28 has been fixed), aligned with the backend `is_markdown()`.

⚠️ `saveDoc` depends on `docs`, so every time `docs` changes its reference changes, which in turn remounts the shortcut effect
(`saveDoc` is in the dependencies). Functionally fine, but wasteful in terms of count.

**The flow of `closeDoc`**:

1. Find the doc; if `doc.dirty && settings?.confirm_unsaved`:
**`askConfirm(\`"${doc.title}" has not been saved yet; closing will lose these changes.\`)`** (`danger: true`,
the confirm button reads "Discard and close"); if the user chooses no, return
2. `api.doc.close(id)` → `refreshDocs()` → `setActiveId(list.length ? list[list.length - 1]!.id : null)`
(⚠️ the non-null assertion in `list[list.length - 1]!` is forced by `noUncheckedIndexedAccess`)
3. Failure → toast

⚠️ **No longer native `window.confirm`** (`docs/07` item 29 has been fixed)—`confirm` **blocks the WebView**,
interrupting the composition state of Chinese input methods, the same reason `Toasts.tsx` explicitly avoids `alert`.

⚠️ Closing a document **does not notify the backend of the active document change** (only `setActiveId`); the backend `close` itself switches the active
one to "the last document in the list". The frontend takes the last `list` from the return value of `refreshDocs`—the two sides **happen to**
agree (both take the last one), but these are two independent rules; changing one side will cause divergence.

### Component tree

```jsx
<ErrorBoundary>
  <div className="app">
    <TopBar disabled checks themes currentTheme onCommand onTheme onOpenThemesDir
            dockOpen onToggleDock />
    <div className="app-body">
      <Sidebar workspace tree docText={activeDoc?.text ?? ""}
               tab={sidebarTab} onTab={setSidebarTab} onOpenFile={openPath}
               loadDir={loadDir} onOpenFolder={() => void openFolder()}
               onNewFile={() => void newDoc()} onRefresh={() => void refreshTree()}
               折叠={!sidebarOpen} />
      <main className="app-main">
        {activeDoc ? <EditorPane ref={editorRef} key={activeDoc.id} doc={activeDoc}
                                 mode={viewMode}
                                 strict={settings?.strict_markdown ?? false}
                                 physics={settings?.enable_physics ?? false}
                                 contentWidth={settings?.content_width ?? 760}
                                 limitTextWidth={settings?.limit_text_width ?? false}
                                 onToast={toast} onDocsChanged={refreshDocs} />
                   : <Home plugins onNew onOpen onOpenFolder />}
        {/* ⚠️ 2026-09-30 起**底部那一条画在这里**（标签栏 ＋ 状态栏）：
            不是 `<div className="app">` 的直接子项，而是经 `接线.底部` 交给
            `EditorArea` 落到 `.app-main` 里——这样侧栏与右侧插件栏才通到窗口底
            （用户照 Typora 点的名：「注意下方变化」）。见 `ui/EditorArea.tsx`。 */}
        <TabBar … /> ／ <StatusBar … />
      </main>
      {dockOpen && (
        <PluginDock plugins panels onClose={() => setDockOpen(false)} />
      )}
    </div>
    <Toasts items={toasts} onDismiss={…} />
    {confirmReq && <ConfirmDialog … onAnswer={answerConfirm} />}
  </div>
</ErrorBoundary>
```

`activeDoc = docs.find(d => d.id === activeId) ?? null`。
⚠️ `EditorPane` carries `key={activeDoc.id}` — **switching documents remounts the whole component**,
saving work like "swapping A document's undo stack for B's".

⚠️ **`TabBar` is the one exception to "unconditional rendering"**: `Sidebar` is wrapped in `sidebarOpen`,
`StatusBar` is wrapped in `statusBarOpen`, `PluginDock` is wrapped in `dockOpen`—
the menu bar itself **has no toggle** (and no "hide menu bar" item), while the tab bar only checks whether there is a document.
📌 **2026-09-30**: `TabBar` and `StatusBar` **moved from this layer into `.app-main`**
(see the reason in the comment above)—they **are still created by `App.tsx`** (`docs` / `activeId` /
`专注状态` / `sidebarOpen` are all in App's hands), only their placement is delegated to that slot of `EditorArea`.

### Two subcomponents (in their own files since 2026-09-23, not in this file)

| Component | props | Behavior |
|---|---|---|
| `TopBar` | `{disabled, checks, themes, currentTheme, onCommand, onTheme, onOpenThemesDir, dockOpen, onToggleDock}` | `<header className="toolbar">`: brand name "Nota" + `<MenuBar>` + the plugin bar toggle button on the right |
| `TabBar` | `{docs: Document[], activeId, onSelect, onClose}` | `role="tablist"`. Each tab is a `role="tab"` div containing two buttons: the tab name (click `onSelect`) and `×` (click `onClose`). When `d.dirty`, render `<span className="tab-dot" title="有未保存的改动" />` |
| `EditorPane` / `Home` / `MenuBar` / `TopBar` / `TabBar` / … | — | In other files |

⚠️⚠️ **The four toolbar buttons (New/Open/Open Folder/Save) were removed on 2026-09-23**—
each of them is an item in the "File" menu; keeping them would be two entry points for the same thing.
Not a single shortcut was lost (Ctrl+N/O/S…), and they are all still in the "File" menu, so what was removed is that **duplicate** entry,
not the capability.

⚠️ In `TabBar`, `aria-selected` is attached to the div, but the click handling is on the two inner buttons—
keyboard navigation (left/right arrow keys to switch tabs) does not exist today.

---

## `src/ui/TopBar.tsx` (74 lines) · `src/ui/TabBar.tsx` (74 lines)

Two **pure presentational** components split out of `App.tsx` on 2026-09-23—for exactly one reason:
`App.tsx` was 921 lines at the time, close to the 1000-line limit, and the props of these two blocks are all explicit,
so moving them out was zero risk. (After that round, `App.tsx` moved out seven more blocks in a row, see its table row—
**moving out is the norm, not a one-time thing**.)

| File | props | What it renders |
|---|---|---|
| `ui/TopBar.tsx` | `disabled` · `checks` · `themes` · `currentTheme` · `onCommand` · `onTheme` · `onOpenThemesDir` · `dockOpen` · `onToggleDock` · `hideMenuBar` | `<header className="toolbar">`: the menu bar (**not rendered** when `hideMenuBar` is true) + the rightmost "Plugins" button |
| `ui/TabBar.tsx` | `docs` · `activeId` · `onSelect` · `onClose` | `role="tablist"`, each tab is two buttons (tab name / ×), plus a small dot when `d.dirty` |

⚠️ Neither holds **any state**, nor **imports any `api.*`**—this is the criterion for "cleanly split":
**components that only draw and do not decide can be moved out**.

⚠️ After the split, the component tree of `App.tsx` **did not change by a single line** (`<TopBar …/>` / `<TabBar …/>` are still those two call sites),
so the tree in `docs/04` §1 still holds—only the "(inline in App.tsx)" in parentheses was replaced by file names.

---

## `src/bridge/ipc.ts` (813 lines)

IPC bridge: **the only place where the frontend is allowed to directly `invoke`**. The reason is not fastidiousness: command names are strings, and if scattered across components,
changing one requires searching the whole repo; centralizing them here also lets us annotate the shape of return values at the same time (`invoke` itself is `any`,
which amounts to throwing type safety away at the boundary).

Naming correspondence: `api.doc.save` ↔ Rust side `nota_doc_save` ↔ `commands::document::nota_doc_save`.
⚠️ The example given in the file header itself is `api.docSave`, **that name does not exist** (the real name is `api.doc.save`)—
writing it that way yields `undefined is not a function`. The actual keys in `api` are authoritative.

### Type exports

| Name | Shape | Corresponding Rust |
|---|---|---|
| `DocId` | `type DocId = number` | `DocId(u64)` |
| `Document` | `{id, path: string\|null, title, text, dirty, revision}` | `document::Document` |
| `TreeNode` | `{name, path, is_dir, children: TreeNode[]\|null}` | `commands::workspace::TreeNode` |
| `BuiltinUiStyle` | `"adwaita" \| "macos" \| "windows"` | Supported source style ids. Each platform package compiles and lists only its selected native style; external theme ids remain strings |
| `UiMode` | `"auto" \| "light" \| "dark"` | `settings::UiMode` |
| `ViewMode` | `"wysiwyg" \| "source" \| "split"` | **No Rust counterpart** (since 2026-10-07): the mode is **session state and not persisted**; `settings::ViewMode` was deleted along with "mode is no longer persisted", and the home (that `useState`) is in `ui/useFileKindMode.ts`. ⚠️ **Not an appearance axis**, see `docs/05` §3.1 |
| `Settings` | `{ui_style, ui_mode, document_theme, ui_font_size, content_width, limit_text_width, confirm_unsaved, autosave_seconds, strict_markdown, enable_physics, files, editor, image, markdown, export, appearance, general}` | `settings::Settings`. ⚠️ **Nine legacy top-level fields + one newly added (`limit_text_width`, 2026-10-09) + seven paged tables** (table names are verbatim identical to the Rust side; before 2026-10-07 there were ten, the missing one being the retired `view_mode`). ⚠️ A single wrong letter here **will not fail compilation**; it will only yield `undefined` at runtime, and when passed back to Rust, serde treats it as "this item was not given" and falls back to the default value—the symptom is "I changed it, but it looks like it didn't take effect" |
| `PluginInfo` | `{id, name, version, description, authors, license, capabilities, entry, dir, state: "loaded"\|"failed"\|"disabled", error: string\|null, origin: "builtin"\|"user", signature: "verified"\|"unknown"\|"unsigned"\|null, key_id: string\|null, removable: boolean, langs: string[], lang: string\|null, lang_ok: boolean}` | `plugin::PluginInfo`. ⚠️ `null` of `signature` has two meanings (**built-in plugin** / old records predating this mechanism), both shown in the UI as "unmarked"; `removable` = `origin == "user"`, and the frontend uses this to decide whether to show the "Uninstall" button. ⚠️ `langs` / `lang` / `lang_ok` are the three language cells (2026-09-25); for the criteria see the section on `plugin/mod.rs` |
| `AppLang` | `{setting, effective, display, available: {tag, label, external}[], entries, problems}` | `commands/settings.rs::AppLang`. `setting` is the raw settings value, `effective` is the language fixed at process startup, `display` is the user-facing actual mode (`dev-<base>` while the dev overlay is active), `available` is host-provided, `entries` is the active external table, and `problems` lists rejected pack directories |
| `PluginReview` | `{plugin, kind: "panel", panel}` \| `{plugin, kind: "diff", title, text, accept, reject}` | `plugin::PluginReview` (the return of `nota_plugin_review`). ⚠️ **Panel form does not return a title**—the frontend looks up the title from the panel list; form changes carry their own title |
| `NotifyPayload` | `{plugin, message, level: "info"\|"warn"\|"error"\|"success"}` | The payload of `nota:notify` |
| `DocumentChangedPayload` | `{id: DocId, text: string, origin?: string}` | Retained legacy type for `nota:document-changed`; no current producer |
| `DocumentEditPayload` | `{id: DocId, op: "insert-at-cursor"\|"replace-all", text: string, origin?: string}` | The payload of `nota:document-edit`; plugin and MCP writes use these editor intents |
| `PluginPanel` | `{plugin, id, title, icon: string\|null, location: string, wide: boolean, live: boolean}` | The return of `nota_plugin_panels` (**a command, not an event**). ⚠️ `location` **is not narrowed into a union type**—unrecognized anchors are put by `PluginDock` into the "no place to land" group; narrowing would instead require dropping the unrecognized ones |
| `PluginPanelFocusPayload` | `{plugin, id}` | The payload of `nota:plugin-panel-focus`; the frontend only uses it to open the plugin bar and switch tabs |
| `PluginMenuItem` | `{plugin, label, command, menu, accelerator: string\|null, prompt: PluginPrompt\|null}` | The return of `nota_plugin_menus` (same as above) |
| `PluginPrompt` | `{arg, label, placeholder, hint, secret: boolean}` | `plugin/mod.rs::PluginPrompt`. ⚠️ **Only one `arg`**: asking for two things at once is currently not possible (add it when truly needed; creating a generic form structure nobody uses makes no sense). ⚠️ `secret` **only masks the screen**; the value itself is persisted in plaintext |
| `PanelDirtyPayload` | `{plugin, id: string\|null}` | The payload of `nota:plugin-panel`. ⚠️ `id` being `null` = **all panels of that plugin** should be refetched. ⚠️ The event contains **not a single byte of content** |
| `DocThemeInfo` | `{id, name, builtin}` | `themes::DocThemeInfo`. ⚠️ **`id` is the key, `name` is the display name**, and the two may differ (the three built-in ones do); `id` will only be ASCII letters, digits, and `-` `_`. `builtin` being true means "one of the three built-in ones (and not overridden by the user)" |

⚠️ **The event payloads (`NotifyPayload` / `PanelDirtyPayload` / `DocumentChangedPayload` / `DocumentEditPayload` /
`FileChangedPayload`) have lived in `bridge/payloads.ts` since 2026-09-27** (the table above keeps them for
the readability of "a command next to its corresponding type"): that section and the command return types are two different things—commands are
"I ask, the host answers", events are "something happened just now", and when `types.ts` exceeded 1000 lines the seam was
drawn there. ⚠️ Importing them from `@/bridge/ipc` or `@/bridge/types` **still works** (both have
`export *`), and not a single call site was changed.

⚠️ When changing fields on the Rust side, **this must be changed in the same batch**. When the two sides are inconsistent, `invoke` will not error; it will only yield an
object missing fields, and then blow up at some `.map`.

⚠️ `Document.path` has **no comment** on the TS side (`TreeNode.path` does). The real key point is:
on the Rust side it is `Option<PathBuf>`, so the frontend can definitely get `null`—**an unsaved new document is exactly
`null`**; check before use. Same for `TreeNode.children` (`null` means "no child nodes / this level is not expanded").

### `export const api`

One object, **seven groups** of methods (`doc` / `workspace` / `settings` / `theme` / `plugin` / `export` / `pandoc`
+ two standalone ones `nativeMenu` / `appLang`) + two handshakes.
**All return `Promise`** (the return value of `invoke`).

| Group | Method | Corresponding command | Parameter mapping |
|---|---|---|---|
| `doc` | `create()` | `nota_doc_new` | None |
| | `open(path)` | `nota_doc_open` | `{path}` |
| | `sync(id, text)` | `nota_doc_sync` | `{id, text}`, returns the new revision |
| | `settle(id, text)` | `nota_doc_settle` | `{id, text}`. ⚠️ **Used only once in the loading flow**; it is not an alias of `sync` |
| | `cursor(id, 快照)` | `nota_doc_cursor` | `{id, text: 快照.text, empty: 快照.empty}` (added 2026-10-04, item 14). ⚠️ **It is a bypass**: the host's copy is just a snapshot of the mirror; losing a push does not affect the body, and the next transaction will catch up (the call site is `ui/EditorPane.tsx::记快照`, 250ms debounce) |
| | `save(id, path?)` | `nota_doc_save` | `{id, path: path ?? null}` — ⚠️ **explicitly pass `null`** rather than omitting it |
| | `close(id)` | `nota_doc_close` | `{id}` |
| | `setActive(id)` | `nota_doc_set_active` | Called uniformly by the effect in `App.tsx` that follows `activeId` (BUG-6) |
| | `get(id)` | `nota_doc_get` | ⚠️ Same as above |
| | `list()` | `nota_doc_list` | |
| | `reload(id)` | `nota_doc_reload` | `App.tsx::reloadDoc` (menu "Reload from disk"). ⚠️ **Does not touch the editor when it is not the active document**, only `refreshDocs()` |
| | `hasUnsaved()` | `nota_doc_has_unsaved` | ⚠️ No callers |
| `workspace` | `open(path)` | `nota_workspace_open` | Returns the **normalized** path |
| | `close()` | `nota_workspace_close` | ⚠️ No callers |
| | `get()` | `nota_workspace_get` | |
| | `tree(subPath?, depth?)` | `nota_workspace_tree` | `{subPath: subPath ?? null, depth: depth ?? 1}`, **default depth is 1** |
| `settings` | `get()` | `nota_settings_get` | |
| | `set(settings)` | `nota_settings_set` | ⚠️ The only caller is `updateSettings` of `App.tsx` (**full replacement**, not item-by-item patch) |
| `theme` | `list()` | `nota_doc_themes` | **`App.tsx` fetched once at startup** (same `Promise.all`). ⚠️ No rescan; see `docs/07` item 41 |
| | `css(id)` | `nota_doc_theme_css` | Returns **text**. Scoping is done on the frontend; see `styles/doc-theme.ts`. ⚠️ **The input parameter is an id, not a path** |
| | `openDir()` | `nota_doc_themes_open_dir` | Used for "Open theme folder…". ⚠️ The backend **creates the directory** before opening it |
| `export` | `write(path, content)` | `nota_export_write` | `{path, content}`, returns the **actual path written out**. ⚠️ The caller is `ui/useExport.ts` |
| | `print(docPath, title, content)` | `nota_export_print` | `{docPath, title, content}`, returns the destination. ⚠️ `docPath` allows `null` (a new document has not been saved yet)—in that case the destination becomes the system temporary directory |
| | `reveal(path)` | `nota_export_reveal` | **Reveals** (selects) a file in the file manager. ⚠️ **It reveals, it does not open**—opening would stuff the PDF into some image viewer, while at that moment the user most likely wants to drag it away |
| `plugin` | `list()` | `nota_plugins_list` | |
| | `setEnabled(id, enabled)` | `nota_plugin_set_enabled` | 📌 **Has callers since 2026-09-25** (`ui/usePlugins.ts::动作`, the toggle on the plugin row). ⚠️ After calling it, **you must re-fetch** `list` / `panels` / `menus`—disabling is a real uninstall, and that plugin's panel and menu should disappear along with it |
| | `call(plugin, command, args?)` | `nota_plugin_call` | `{plugin, command, args: args ?? null}`. 📌 **Has callers since 2026-09-24**: `ui/usePlugins.ts::调` (both the panel button and the plugin menu item go through it) |
| | `findCommand(command)` | `nota_plugin_find_command` | ⚠️ No callers |
| | `panels()` | `nota_plugin_panels` | Fetched once at startup (same `Promise.all` as `list()`). ⚠️ Must not be changed to wait for an event; see BUG-13 |
| | `panelContent(plugin, id)` | `nota_plugin_panel_content` | ⚠️ **The return type is `unknown[]`, and this is deliberate**: the host only guarantees "it is JSON and has a size limit", **it does not guarantee the shape**—marking it as `PanelNode[]` amounts to making the host a promise it has no intention of keeping (if a plugin writes one wrong `kind`, the type system says nothing). The shape is validated and filled in at a single place, `ui/panel-nodes.ts::normalise` |
| | `menus()` | `nota_plugin_menus` | 📌 **Has callers since 2026-09-24** (`ui/usePlugins.ts`, same `Promise.all` as `list()` / `panels()`) |
| | `review()` | `nota_plugin_review` | 📌 **Since 2026-09-25**: which block is currently open in the editor area, or `null` if none (`PluginReview \| null`). Fetched once at startup, and re-fetched by subscribing to `nota:plugin-review` (`ui/usePlugins.ts`) |
| | `reviewOpen(plugin, id)` | `nota_plugin_review_open` | 📌 **Since 2026-10-31**: the generic "Open in editor area" button in the right-side plugin bar. ⚠️ Does not acquire the `plugins` lock, so it can respond even while a long command is running |
| | `reviewClose(plugin)` | `nota_plugin_review_close` | 📌 **Since 2026-09-25**: collapse it and switch back to the main text. ⚠️ **Does not go through the plugin**—the user must be able to back out even when the plugin is stuck in a slow call (and the host still holds the `plugins` lock). ⚠️ The argument is **the plugin currently open** (`review().plugin`), and only its own cell is collapsed |
| | `install(path)` | `nota_plugin_install` | Returns the installed id; `path` is queried via `open` of `@/ui/file-picker`. ⚠️ **There is no `trust` parameter**—trust is a separate action after installation (`trust`); at the moment of installation it does not guess whether the user trusts it |
| | `uninstall(id)` | `nota_plugin_uninstall` | ⚠️ **Irreversible**; the caller must ask first |
| | `trust(id)` | `nota_plugin_trust` | TOFU + explicit trust: writes the fingerprint of this plugin's signer into `trusted-keys.toml` |
| | `trustList()` | `nota_plugin_trust_list` | Returns `信任记录[]`. Same `Promise.all` as `list()` (`ui/usePlugins.ts::重拉` fetches four things at once) |
| `pandoc` | `probe()` | `nota_pandoc_probe` | Whether it is installed on this machine. ⚠️ **It must spawn a process to query the version** (millisecond-level, but still a process); do not call it during rendering |
| | `export(args)` | `nota_pandoc_export` | `{format, markdown, target, docPath, html}`. ⚠️ The **parent directory** of `docPath` is the base for `![](./img.png)`; ⚠️ `html` is only used for PDF (when the pandoc path is unavailable, the backend uses it to go through WebKit printing); `route` in the return value indicates which path was taken this time |
| (top level) | `appLang()` | `nota_app_lang` | **Fetched at startup and after language-pack refresh/import**, then `applyLanguage(effective, entries)`. `effective` remains the one computed at startup; selecting another external pack requires restart, while refreshing the already-active pack replaces its table immediately |
| `nativeMenu` | `apply(nodes)` | `nota_native_menu_apply` | Returns **"whether it was attached"**, and the frontend uses this to decide whether to hide the custom-drawn menu bar. ⚠️ **Do not** change it to "decide by platform" (see the `commands/menu.rs` section) |
| (top level) | `frontendReady()` | `nota_frontend_ready` | Called once at startup |
| | `startupFile()` | `nota_startup_file` | Called once at startup: `string \| null`. ⚠️ The host **only relays the path**; opening goes through `App.tsx::openPath` (for the reason, see the `lib.rs` section); ⚠️ It returns `null` in only two cases: no argument, or the argument is an option—⚠️ **A filename that is not valid UTF-8 is no longer `null`, it is a reject** (2026-09-25, BUG-34); the caller brings its own `catch`, see the `lib.rs` section above |

⚠️ **Parameter names are matched "by name"; a typo means silently receiving `None`**, with no error.
Today the only place in the whole repo where the two sides are written differently is this `tree`:

| | Name |
|---|---|
| Rust parameter (`commands/workspace.rs`) | `sub_path` |
| Key passed by the frontend (this file) | `subPath` |

This path **has been verified to work in practice** (the workspace file tree in `docs/07`'s "already really usable"),
which means Tauri 2 performed the `camelCase → snake_case` conversion. But this relies on the framework's conversion rules,
and **the conversion rule is used in only that one place**—when adding command parameters, write both sides **identically** (both using
`snake_case`) and verify again; this is not a pattern to copy.

### `export function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn>`

```ts
export function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => handler(e.payload));
}
```

Subscribes to a host event and returns an unsubscribe function. **You must call it when the component unmounts**—otherwise, after a few hot reloads, the same event
will have several listeners, and one notification will pop up several times. `UnlistenFn` is re-exported from `@tauri-apps/api/event`
(this file has no explicit re-export; users import the type from the original package or directly `() => void`).

### `export const events`

```ts
export const events = {
  notify: "nota:notify",
  documentChanged: "nota:document-changed",
  documentEdit: "nota:document-edit",      // insert-at-cursor and replace-all intents
  // …⚠️ 这一段是**摘要、不是全文**：本文件里那个对象已经长到十几条
  //（每条都带一段"这是什么、谁发的、能不能丢"的注释），
  // 逐条的账在 `docs/03` §9.2；改这里时**以文件本身为准**
} as const;
```

⚠️ These strings and the event names hardcoded on the Rust side **are two hand-copied sets of constants**; the compiler will not reconcile them.

⚠️ **`documentEdit` is the only exception in this family**: other events all say "something **happened**",
while it expresses an **intent** ("please change it for me"). The boundary and the comparison table of the two paths are in `docs/05` §5.2b.

⚠️⚠️ **Only "something happened just now" events belong here.** There used to also be `pluginPanel` / `pluginMenu`
two events, with types written on both frontend and backend, yet **not a single subscriber**—plugins register in `setup()`,
and the frontend only `listen()` after mounting, so the timing is bound to miss; moreover, Tauri's emit to a channel with no listeners **silently succeeds**,
leaving not even a trace in the logs (BUG-13). Now the panel and menu instead **pull** via `api.plugin.panels()` / `menus()`,
and the two event names and two `Payload` types **have been deleted**—keeping them would be the next pitfall.

---

## `src/editor/create.ts` (885 lines)

Editor core: a wrapper around Milkdown (ProseMirror + remark).

⚠️ **2026-09-28: the whole command whitelist block was moved to `src/editor/command-table.ts`**—
the only reason for the move was line count (this file was at **1010** lines at the time, past the hard limit); the `COMMANDS` table and the dispatch entry
went together, leaving only the thin shell of `跑一条命令` here (the two users still go through the same entry point).
⚠️ In the same batch, this file also **no longer directly imports `insert.ts` / `footnote.ts`** (the consumers moved along with the table).

### Key "why" points from the file header

- **Why the ProseMirror family rather than "textarea + highlight decorations"**: Nota's model is a **document tree**,
not a "text buffer with styles". Table column-width dragging, image sizing, nested list levels, footnote references,
task item checkboxes—on a document tree these are all **first-class nodes**, whereas on a text buffer they must be approximated layer by layer using text offsets,
and every edit may compute them wrong.
- Underneath, Milkdown is bare ProseMirror. If some node in the future needs to drop down to PM primitives (custom schema,
custom plugin), that path is open—this file does not add any wrapper that locks things to this layer.
- **Where the truth is**: the frontend is the truth of the text. This module provides the two entry points `getMarkdown()` / `setMarkdown()`,
and other modules **must not** directly touch the state in `editorViewCtx`.

### `export interface EditorHandle`

**Sixteen public items** (counted as of 2026-10-04). ⚠️ **The item-by-item table is in `docs/05` §4**—that table has
each item's implementation, call sites, and pitfalls; here only the names are listed, to avoid writing the same thing twice and then drifting into two versions.

```ts
export interface EditorHandle {
  getMarkdown: () => string;  setMarkdown: (markdown: string) => void;
  focus: () => void;          focusAtStart: () => void;
  runCommand: (name: EditorCommand, payload?: CommandPayload) => boolean;
  destroy: () => void;

  setFind: (query: string, options: FindOptions) => void;
  findStep: (方向: 1 | -1) => void;   clearFind: () => void;
  replaceCurrent: (text: string) => boolean;  replaceAll: (text: string) => number;

  setWritingModes: (模式: 写作模式) => void;
  setReview: (预览: 改动预览 | null, 看法: 预览看法) => void;
  跳到标题: (目标: { line: number; index: number }) => void;
  选区: () => 选区内容 | null;
  插入在光标处: (text: string) => boolean;   // 2026-10-04 加，第 14 项
}
```

⚠️ The item count of this block is **counted** (from the interface body in `grep -c`): the 2026-09-23 version had five items,
and since then four batches each added things (five search items / writing mode / `focusAtStart` / `setReview` /
`跳到标题` / `选区` / `插入在光标处`), **and this cell had been stuck at "five methods" all along**—
the symptom of a miscount is not a compile error, but "writing one fewer item by following the docs".
⚠️ The type itself lives in `src/editor/create-types.ts` (a pure type file); `create.ts` only
forwards `export type *`, so the old path `@/editor/create` still works as before.

⚠️ `setMarkdown` is `replaceAll`, **and it does not guarantee an error on failure**: a markdown with broken syntax will not
report an error; remark will parse it as best it can according to its understanding, resulting in "a piece of content that looks right but is not entirely right".
Therefore, text entering the editor must first go through `parseMarkdown()` (see below).

⚠️ The handle for source mode is called `SourceHandle` (`editor/source.ts`); **the sixteen methods have the same names and meanings**,
so one `handleRef` in `EditorPane` can hold either kind of instance. There are only two differences (`runCommand`
returns `boolean`, and `getMarkdown` is truly synchronous); see the `src/editor/source.ts` section.

### `export interface CreateOptions`

There are more fields than listed here (**sixteen slots**, counted as of 2026-10-04): here only four commonly used slots are pointed out,
the rest (`strict` / `physics` / `inlineMarks` / `标点` / `自动更正` / `emoji` /
`智能符号` / `review` / `tableWidths` / three `on*` callbacks …) **each slot's origin and
"whether changing it requires rebuilding the instance" are on `CreateOptions` of `src/editor/create-types.ts`**—
that one is authoritative; do not copy a second version here.

```ts
export interface CreateOptions {
  root: HTMLElement;
  initialMarkdown: string;
  onChange?: (markdown: string) => void;
  readOnly?: boolean;             // ← export and other programmatic read-only uses
  onSelection?: (快照: 选区快照) => void;  // 2026-10-04 加，第 14 项（不传就不挂那条插件）
  // …其余见 create-types.ts
}
```

The comment on `onChange` explains that it **is already inside Milkdown's `updated` hook**—the caller still needs to debounce after receiving it.
⚠️ **Several `on*` callbacks mean "if not passed, that plugin is not attached"** (`onCommandState` / `onFindStatus` /
`onSelection` / `onTableResize` / `onReviewEscape`): the read-only side has no cursor, no selection,
and cannot modify the document, so attaching them would be wasted computation.

⚠️ **`readOnly` counts as read-only only when two things hold at the same time**; missing one means "looks read-only but is actually modifying the document":
`editable: () => !readOnly` in `editorViewOptionsCtx` (controls whether the DOM is editable),
and `if (readOnly) return` in the listener (**read-only instances never report changes**).
Item 2 cannot be omitted: the preview's text is pushed to it by someone else, and if it reported changes, the caller would think "the user modified the document",
and then write the preview's normalized result back as the main text. For the full reasoning, see `docs/05` §3.1 / §4.

### `export async function createEditor(options: CreateOptions): Promise<EditorHandle>`

`Editor.make().config(...).use(...).create()`。

Two things are done in `config`: `ctx.set(rootCtx, root)`, `ctx.set(defaultValueCtx, initialMarkdown)`,
and then the document change callback is attached:

```ts
ctx.get(listenerCtx).markdownUpdated((_ctx, markdown, prev) => {
  if (readOnly) return;                     // ← read-only instances never report changes
  if (markdown !== prev) onChange?.(markdown);
});
```

⚠️ **No debouncing is done here**: debouncing is the caller's job, because "how fast is too fast" depends on what it does with this callback
(saving a draft vs pushing to the backend vs updating the word count—three different rhythms). The actual debouncing is done in `EditorPane.tsx`
（300ms）。

There is also another `editorViewOptionsCtx` update in `config`, which attaches `id="write"` to the main text area,
and sets `editable: () => !readOnly`. **`#write` is no longer a scoping mechanism** (scoping is done by
`styles/doc-theme.ts` mechanically under `.editor-pane`); it is now
**a hook left for user-written themes**—external themes make heavy use of patterns like `#write h1`,
so keeping this id means those selectors still match after being scoped; deleting it would make them silently stop working.
⚠️ **This id must not be deleted.** See the comment in `create.ts`.

The plugin list of `use` (**what is there and what is not are equally important**):

| Plugin | Source | Purpose |
|---|---|---|
| `commonmark` | `@milkdown/kit/preset/commonmark` | CommonMark syntax |
| `gfm` | `@milkdown/kit/preset/gfm` | Tables, strikethrough, task lists, etc. |
| `history` | `@milkdown/kit/plugin/history` | Undo stack |
| `listener` | `@milkdown/kit/plugin/listener` | Provides `listenerCtx.markdownUpdated` |
| `cursor` | `@milkdown/kit/plugin/cursor` | Cursor style |
| `clipboard` | `@milkdown/kit/plugin/clipboard` | Clipboard |
| `indent` | `@milkdown/kit/plugin/indent` | List indentation |
| `trailing` | `@milkdown/kit/plugin/trailing` | Trailing empty paragraph |
| `instantRender` | `./instant-render` (this repo) | Fades the Markdown markers of the block containing the cursor; see the section below |
| `prism` | `@milkdown/plugin-prism` | Code highlighting. ⚠️ **Must be explicitly written into `package.json`** |
| `math` | `@milkdown/plugin-math` | Math formulas (katex) |
| `diagram` | `@milkdown/plugin-diagram` | Diagrams |

⚠️ The last three are **not** in the `exports` re-export table of `@milkdown/kit`, so they must all be imported from their own packages
(they cannot be written as `@milkdown/kit/plugin/prism`).

📌 **Correction (2026-09-22)**: this line previously said "`plugin-math` / `plugin-diagram` are indirect dependencies of the kit
(installed), `plugin-prism` **is not**"—**none of the three are**. In `dependencies` of `@milkdown/kit`
there are only the 12 `plugin-*`: block / clipboard / cursor / diff / history / indent / listener / slash /
streaming / tooltip / trailing / upload; prism, math, and diagram
**are none of them among them**. They can be found in `node_modules` because `package.json` **explicitly
lists each of them** (lines 19–21)—**all three must be explicitly written in `package.json`**; omitting one means a
`Cannot find module`. The original sentence's conclusion was right but its reasoning does not hold (only prism was named as needing to be explicit), so it cannot be copied.

⚠️ There is **no** `block` (block handle) and no `tooltip`—these are interaction sugar, scheduled for later rounds.
Installing them first would bind us to their default behavior before Nota has settled its interaction conventions.

📌 **2026-10-31: the slash menu has been removed**. A leading `/` would compete for the key with Vim normal/visual mode's
search command, so neither the old custom-drawn menu nor `@milkdown/plugin-slash` is attached. In normal
editing state, `/` is just ordinary input; after the Vim plugin takes over the keyboard, it is interpreted as search.

### `export function parseMarkdown(editor: Editor, markdown: string): unknown`

```ts
export function parseMarkdown(editor: Editor, markdown: string): unknown {
  return editor.action((ctx) => {
    const parser = ctx.get(parserCtx);
    return parser(markdown);
  });
}
```

Parses markdown text into a ProseMirror document (used for validation, or in the future for "pre-paste checking").
It is exported separately because of that rule: **any text entering the editor must first go through parsing**—directly `replaceAll`
a string with broken syntax, and remark will parse it as best it can according to its understanding; the result is not "an error" but "a piece of content that looks right but is
not entirely right", and that kind of error is the hardest to find.

⚠️ The return type is `unknown` (the real PM `Node` type is not exported), and **it requires the outside world to already hold
a `Editor` instance**—`EditorHandle` does not expose `editor`, so the caller cannot obtain a `editor` to pass in.
**This function has no callers today**; it is an entry point reserved for "pre-paste checking".

---

## `src/editor/blink-caret.ts`

**ProseMirror adapter for the shared Nota caret** (created 2026-10-25). The
single visible `.nota-blink-caret` element lives on `document.body`, outside
every editor DOM, and is shared with CodeMirror through
`src/editor/caret-overlay.ts`.

`shouldShowBodyCaret(state)` allows ordinary text, headings, table cells, link
source text and inline syntax boundaries. Code blocks, math blocks and diagram
NodeViews delegate to their inner editors. `innerEditorOwnsCaret` prevents the
body layer from drawing while an inner input or CodeMirror surface owns focus.

`blinkingCaretPlugin`:

- measures ordinary positions with `view.coordsAtPos`, actual DOM font size
  and the inline-math/syntax NodeView rectangles;
- keeps the same overlay during IME composition and positions it at the
  endpoint resolved by `CompositionCaretTracker`;
- uses `watchCaretLayout` for sidebar, dock, window, font and theme layout
  shifts, repainting without delay animation for the full transition;
- coalesces ordinary refreshes with `requestAnimationFrame` and avoids
  restarting the blink phase when geometry and owner are unchanged.

The overlay must never return to `Decoration.widget`: ProseMirror marks such
widgets `contenteditable=false`, which blocks input adjacent to the caret.
`assemble.ts` installs the plugin only on editable instances.

`src/editor/code-caret.ts` is the CodeMirror counterpart. It uses the same
overlay, composition tracker and layout pulse for source mode, code blocks and
front matter. Native CodeMirror cursors and CSS `caret-color` remain
transparent on every platform.

`src/editor/caret-geometry.ts` owns the shared metrics; `caret-layout.ts` owns
the panel/viewport pulse; `composition-caret.ts` owns preedit tracking and the
pure `compositionEndOffset` resolver.

---

## `src/editor/caret-snapshot.ts` (138 lines)

**The selection that the editor reports to the host** (created 2026-10-04, `docs/07` item 14). Two things:
the `选区快照` type + a read-only observer plugin (`选区快照插件(onSelection)`, mounted on
`createEditor({onSelection})`).

### ⚠️ Why this file exists: the measurement table at the top of the file

The original plan was to give the plugin a **position query** ("which character is the cursor at"). On 2026-10-04 we measured it,
and the conclusion was that **that coordinate system does not exist**—using the real ProseMirror schema + the real milkdown serializer,
we ran four groups:

| Where the cursor is | Insert a piece of text at the markdown offset | Result |
|---|---|---|
| Inline | Insert directly | ✅ Correct (**this is exactly why we originally thought the whole path would work**) |
| Between blocks | Insert directly | ❌ One paragraph short—a real insertion adds an extra blank line |
| Start of a list item | Insert directly | ❌ One `- ` marker short |
| Inside a blockquote | Insert directly | ❌ The two paragraphs get glued into one sentence |

Root cause in one sentence: **inserting text at block boundaries changes the markdown structure** (an extra `- `, an extra `> `,
an extra blank line), which string concatenation cannot reproduce. Those four groups are pinned as **permanent test cases** in
the third group of `tests/caret-snapshot.test.ts` (for how to run them, see `docs/06` §6.3).

So the plugin only gets **the selected text**; to actually modify the body, go through **intent** (`insert_at_cursor` →
`nota:document-edit` → the editor commits a real transaction).

### `export interface 选区快照`

```ts
export interface 选区快照 {
  text: string;
  empty: boolean;
}
```

⚠️ **`empty` cannot be omitted**: when an atomic node (image, formula) is selected, `text` is an empty string, while the selection
is **not** empty. Judging by `text === ""` alone would conflate these two things.
⚠️ The same-named field on the Rust side (`document::选区快照`)'s `Default` is **hand-written**
(`{text: "", empty: true}`): the derived one reads as "an empty piece of text is selected", which is misleading.
⚠️ `text` is **plain text** (markers are not included); cross-paragraph selections are joined with `\n` (**not silently glued into one line**).

### That plugin

Read-only observer (`Plugin`), **dispatches no transactions, does not enter the undo stack**. Two key points:

- **It deduplicates by snapshot itself**: ProseMirror dispatches a transaction on every keystroke; without deduplication,
this would be "one IPC per keystroke". What gets sent out is already the **deduplicated** occurrences.
- **It reports an initial value on mount** (otherwise, when "the document was just opened and no typing has happened yet", the host would never know where the selection is).

### Tests

`tests/caret-snapshot.test.ts`, **10 cases**, three groups: reading snapshots (5) / reporting only changes (1) /
the measurement table above (4). For how to run them, see the `for` list in `docs/06` §6.3.

---

## `src/editor/command-table.ts` (479 lines)

**The concrete form of the command whitelist**: which Milkdown command each item of `EditorCommand` maps to.

⚠️ **Moved wholesale from `create.ts` on 2026-09-28**—the only reason for the move was line count (that side had reached **1010** lines,
exceeding the 1000-line hard limit); not a single byte of content was changed; same as the 2026-09-26 `create-types.ts` move (1036 lines).
⚠️ It was chosen because it **has no loose ends**: nobody knows it, and it knows nobody (it only takes a `editor` and a
payload); after the move, the `create.ts` side is left with only one call site for `跑命令`.
⚠️ This is the **second time for the same file** (the third is `text-handlers.ts`): `create.ts` is the file in this repo most likely to
hit the limit again; see the column in `docs/09` §4.

### What's inside

| Name | What it is |
|---|---|
| `COMMANDS` | The `Record<EditorCommand, (editor, payload?) => void>` table. ⚠️ **`h1`~`h6` are not in the table**—`跑命令` is routed separately; 📌 **from 2026-10-17, applying the same-level heading again reverts to body text**, while cross-level still changes to the target heading. 📌 **`undo` calls `undoInputRule` first**: when an input rule has just replaced text, one undo first restores the original text; only when there is no undoable input rule is it handed to the normal history. Otherwise it would delete the entire block of text just typed (BUG-80) |
| `跑命令(editor, name, payload?)` | The dispatch point. ⚠️ **Only handles commands, not focus**—returning focus to the body is left to the menu/shortcut entry points in `create.ts`, see `docs/05` §3 |
| `HeadingCommand` / `BlockCommand` / `HEADING_RE` / `isHeading` | The types and predicates used by the branch above. `isHeading` is written as a **type predicate** rather than `as`: if written as `as`, errors like "an item is missing from the table" would also slip through |

⚠️ The table stores `$Command`'s **callbacks** rather than `$Command` itself: Milkdown's `callCommand`
requires `slice.key`, while `$Command<T>` is a plugin object with `run`/`key`, not `CmdKey`.
After wrapping it as a closure that "takes an editor", call sites no longer need to touch Milkdown's types either.

⚠️ **Adding a new command requires changing two places**: `create-types.ts`'s `EditorCommand` (type) and the table here
(implementation)—missing the former shows as "the command simply cannot get through", missing the latter shows as a **compile error**
(`Record` is missing a key, which is actually easier to deal with).

⚠️ **Don't confuse this table with `ui/commands.ts`**: that is the **UI command** table (the menu / shortcut layer,
with ids like `format.bold`); the bridge between the two tables is in `ui/useCommandTable.ts`, and the conventions are written in `docs/05`.

⚠️ **It is still not "the only place that knows commands"**: those implementations that cannot be done one line per command (task list /
clear formatting / table add-delete / formula block / table of contents / footnote) are in `insert.ts` and `footnote.ts`;
this is only the **only call site**—the discipline "nowhere else may touch `editorViewCtx` to dispatch transactions" refers to
the call site, and the call site was moved here from `create.ts` on 2026-09-28.

📌 **Six new entries added on 2026-10-07** (186 → 216 lines): `selectLine` / `selectWord` /
`selectSentence` / `deleteWord` / `moveLineUp` / `moveLineDown`. ⚠️ The values of the first four are
**thin shells** over the `(editor) => 选行(editor)` layer (the implementation is entirely in `editor/select.ts`; "which paragraph it is,
what the algorithm is" leaves not a single line there); the latter two likewise delegate to `editor/move-block.ts`'s `移动块`.
⚠️ On the type side, `create-types.ts`'s `EditorCommand` added these six members in the same batch (**both places must be changed together**,
see above).

📌 **Two more added later the same day, 2026-10-07** (216 → 218 lines): `linkSet` / `linkRemove`—
the values are likewise thin shells (`(e, p) => 装链接(e, p)` / `(e) => 摘链接(e)`, with the implementation entirely in
`editor/link-edit.ts`). ⚠️ These two **are not the same thing as the `fmt.link` entry in the menu**: the menu entry
goes through `ui/useCommandTable.ts`'s "Insert Link" (**first popping up that two-field dialog**), while the table entry
`link` (the upstream toggle, which only applies a mark and inserts no text) **is kept, but no UI path uses it today**—
the 🔗 button in the formatting toolbar is rerouted to "Insert Link" by `ui/useEditorCommands.ts`'s `run`.
⚠️ `CommandPayload` gained one more field in the same batch, `label` (the link's display name).

## `src/editor/instant-render.ts` (154 lines)

The ProseMirror plugin for "**semi-transparent display** of the Markdown markers of the block the cursor is in".

A requirement raised by the user on 2026-09-22, in their own words: "if only two ## have been typed, they should just be semi-transparent, not disappear"—
Milkdown by default **eats the markers as soon as they are typed**, so those two hash signs disappear with them; the required behavior is
**the markers are always there, just faded**, and only when the cursor leaves are they collapsed along with their width.

### Exports

| Name | What it is |
|---|---|
| `instantRender` | `$prose(() => new Plugin({...}))`, mounted into `create.ts`'s `use` chain |
| `MARK_ATTR` | The attribute name the marker text uses (`"data-srcmark"`). **It is exported so that CSS and it have a single source of truth**—`app.css`'s `content: attr(data-srcmark)` line takes it from here |

The internal `markerOf(node, parent, index)` assigns markers by node type: heading `#`×n, blockquote `>`,
list item `-` or `1.` (**an ordered list's number is information about the parent node and the sibling position; the node itself does not have it**,
so two extra parameters must be passed), code block ` ``` ` + 语言名。返回 `null` means not displayed (paragraphs, tables, etc.).

### ⚠️ Why `Decoration.node` instead of `Decoration.widget`

**We've been burned by this.** The first version used a widget to insert the marker's `<span>` at the start inside the block; headings, blockquotes,
and code blocks were all fine, **only list items were misplaced**—with the cursor in the 1st list item, the marker was drawn on the **2nd**.
**For a widget whose position is at a block boundary, the landing spot is not decided by Nota** (ProseMirror has to handle the mapping of "which
DOM node this position is in", and positions like the start of a block are ambiguous).

After switching to `Decoration.node` (attach a class + attribute to the block itself, and let CSS's `::before` draw the marker),
there is no second element and thus no position ambiguity. The full diagnostic process is recorded in `docs/07` §4.

### ⚠️ Why only block-level

Block-level markers **belong outside the document anyway** (the cursor cannot enter the middle of `##` on its own in the first place).
Inline markers (`**`, backticks) are a different matter—those require the symbols to **actually exist in the document**,
which requires changing the schema. See `docs/07` item 39.

⚠️ Decorations are recomputed on **every state change** (including cursor movement), and deliberately **not cached**: caching would require judging for itself
"whether this change affects the result", and the cost of a wrong judgment is that the markers don't follow the cursor—and "following the cursor" is exactly the one thing this
feature has to get right.

---

## `src/editor/atx.ts` (94 lines)

**The single source of truth for "what counts as a heading".** The regexes for both modes are here; everywhere else must ask here.

| Name | What it is |
|---|---|
| `atxPrefix(文本, strict)` | **The function used on a piece of text**: returns `{ 层数, 长度 }` if it counts as a heading (`层数` is `1..6`, `长度` is **how many characters the line-start prefix occupies**), otherwise returns `null`. ⚠️ `长度` is **computed on the fly** (`m[0].length - m[2].length`); **nowhere else may count hash signs itself**—for `#   标题` (three spaces after the hash signs) the body range starts at the 4th character, so counting hash signs would be wrong |
| `atxTextRe(strict)` | The regex that splits a line into "hash signs + content": strict is `^(#{1,6})\s+(.*)$` (a space is required after the hash signs), lenient is `^(#{1,6})\s*(.*)$` |
| `atxPrefixRe(strict)` | The line-start prefix part (used to strip the hash signs and get the heading text): strict `^#{1,6} +`, lenient `^#{1,6} ?` |

⚠️ **Three call sites, all must come through here**:

| Call site | Purpose |
|---|---|
| `editor/heading-on-enter.ts` | **The body decoration** (owned by it since 2026-09-30): scans all paragraphs, computes each line's decoration range and class name via `atxPrefix`'s `层数`/`长度`; for the lenient one it also decides, based on "whether this paragraph is currently being written", whether to **defer enlarging** (see `docs/05` §4.9c) |
| `editor/headings.ts` | Whether the outline, word count, and tab title side recognize this line as a heading (goes through `atxTextRe`) |
| `editor/source.ts` | Heading highlighting in source mode (goes through `atxPrefixRe`) |

⚠️ In source mode, headings are only colored, no longer hard-coded by CodeMirror as `font-weight: 600`. Whether a heading is
bold, and how bold, belongs to the document theme; in WYSIWYG, the UA's default heading font weight has also been reverted to inherit in `editor.css`
using a zero-weight rule, and browser synthetic bold is disabled.

⚠️ **There is also an isomorphic implementation on the Rust side**: `src-tauri/src/document/title.rs::strip_atx()`—
the tab title is computed by the **backend** from the body according to the current conventions (`first_heading`), not passed up from the frontend.
The criteria on both sides must be changed together: changing only one side shows as "it's a heading in the body, but the tab shows 'Untitled'" (or vice versa).

⚠️ **The lenient criterion is settled in `atx.ts::atxTextRe(false)`**: whitespace after the hash signs **may or may not be present**
(`\s*`), so it recognizes both `#你好` and `# 你好`. ⚠️ Among them, only the one with **no whitespace after the hash signs**
(`#你好`) is a form that "CommonMark can never treat as an ATX heading", and the lenient mode **changes not a single byte**—
this is exactly what makes it work: no matter how the parser sees it, it is just an ordinary paragraph (see the next section);
`# 你好` is lossless to begin with, and is a real heading in both modes.

---

## `src/editor/lax-heading.ts` (90 lines)

⚠️ **Only half of this file remains now**: lenient mode (the default, `Settings.strict_markdown = false`)
recognizes `#你好` as a heading while **not changing a single byte the user wrote**—this half now only handles **serialization**:

| Export | Layer | What it does |
|---|---|---|
| `不转义行首井号(原文)` | Serialization | Wraps a remark `text` handler to remove that **extra backslash** in `\#标签` |

### ⚠️ The display half moved away, and was overturned once after the move

Originally there was also `宽松标题显示(只读)` here (attaching `Decoration.node` + `nodeName: "h1"` to paragraphs).
The user reported it twice in a row on 2026-09-26, and the last sentence was "**`#`, which should be an identifier, must not change position or size**",
so that day **the entire display layer was removed**: `#你好` looked exactly like ordinary body text.

📌 **The user changed their mind on 2026-09-29**: they wanted the lenient one **to also be typeset as a heading**, just **not enlarged at the moment of typing**
(original words in `docs/07` §3 item 90). The body decoration **came back**—but **did not come back to this file**,
instead it moved into `editor/heading-on-enter.ts` (the two class names `宽松标题类名` / `待成块类名`,
the two functions `算装饰条目()` / `建装饰集()`).

📌 **That look was overturned once more on 2026-09-30, and this time is the settled form**: what the user wanted was
"**similar to `# 你好`. Without pressing Enter it just displays bold; pressing Enter turns it into a heading.**"—so `#你好` and
`# 你好` **merged into one path**: during input it is always **bold only** (`.nota-heading-pending`); only pressing Enter makes it a block and
makes the font size jump. The 09-29 approach of "typeset at that level's font size" (`宽松标题类名` + `data-lax-level` + the six rules in `marks.css`
for picking font size by level) **was deleted entirely that day**; the criteria and costs are in `docs/05` §4.9c.

⚠️ The reason for the move has not changed (**the look changed, but this reason did not**): the two branches **share one scan and one set of criteria**
(`atx.ts::atxPrefix`); spread across two files, they would eventually diverge. ⚠️ `instant-render.ts` draws the gutter
markers **as a separate implementation** and does not come through here; don't treat the two as the same.

⚠️ The decoration is `Decoration.inline` from start to finish (inline, applied to **the body text**, with the hash signs themselves not wrapped),
not the old `Decoration.node` (wrapping the whole paragraph in a `<h1>`)—the user's line "`#` must not change position or size"
was aimed at the latter; switching back to the node version would make it recur immediately.

⚠️ **The file name is kept**: it still governs "the kind of line-start hash signs that lenient mode recognizes"; renaming it would also require touching
the `tools/doc-sync-check.sh` mapping, and the content of this half has not changed, so it's not worth it.

### ⚠️ Why not "pad the text into `# 你好` before parsing"

The first version did exactly that, and the user rejected it: **the WYSIWYG side re-serializes the whole document**,
and once the text has been padded, what gets saved is the version with the added spaces—the user's characters have been changed.
The current division of labor is **structural**: no step along the path from "paragraph" to "file" changes any characters.

⚠️ The original wording of this rule is "**If disabled, do not auto-fix on save.**" (2026-09-24),
and it is now the first invariant at the top of this file. Before adding anything like "pad a space" here, read the file header first.

⚠️ The same rule is also why **the lenient mode has no "Enter creates a heading"**: `heading-on-enter.ts`'s
`回车成标题` only recognizes `/^(#{1,6}) /` (hash **+ one space**); `#你好` passed in will be rejected—
actually converting it would require inserting a space, which amounts to changing the user's characters for them. So the lenient mode's "enlarge after Enter"
is a **side effect that takes effect when the cursor leaves**, see `docs/05` §4.9c.

### ⚠️ Why `Decoration.node` + `nodeName`

- In the document tree it is a paragraph ⇒ saving necessarily writes back the original text;
- On the DOM it must **really be a `h1`** ⇒ the document theme writes `h1 { font-size: … }`
(`src/styles/themes/*.css`); only by using a real tag do **the three built-in themes and user-written themes**
take effect uniformly. Conversely, "add a class and have each theme add an equivalent rule" would require patching every gap one by one.

⚠️ `nodeName` **wraps a layer** rather than replacing the tag (`prosemirror-view`'s `computeOuterDeco` behavior).
Wrapping a layer is exactly right here: the theme writes `p { margin: 0 }`, so no double margins stack up.

### ⚠️ Why this decoration can be cached but `instant-render.ts` cannot

The same section above says "decorations deliberately are not cached"—**that is another plugin's conclusion**, with different criteria:

| Plugin | Decoration depends on | Cache |
|---|---|---|
| `instant-render.ts` | Document **+ cursor position** | ❌ Not cached (judging "whether this change affects the result" would be wrong) |
| `lax-heading.ts` | Document **+ which paragraph the cursor is in** | ✅ Cached by "whether `state.doc` is still the same object" **+ "skip position"**—moving the cursor left/right within the same paragraph does not require re-walking the whole document |

Once the document changes, the object is replaced and the cache naturally becomes invalid; when the cursor moves to another paragraph, the "skip position" changes and the cache likewise becomes invalid,
**with no need to judge for itself "whether this change affects the result"**.

⚠️ Before 2026-09-26 this cell said "**document only**", and the cache key was only `doc`. After adding
"skip the paragraph containing the cursor", **the cache key must carry the skip position along**—without it the symptom is very subtle:
once the cursor moves away, that paragraph **does not** revert to the heading appearance (the old set is returned as-is), while "does not enlarge while typing"
remains correct. The case in `tests/math-view.test.ts` group seven, "same plugin instance, same
document, cursor moves to another paragraph", is there to pin this down.

### The second half: `不转义行首井号`

`#标签` is a paragraph in the document tree, and the markdown serializer has a conservative habit: `#` at the **start of a line** in a paragraph
is always escaped to `\#` (the entry in `mdast-util-to-markdown`'s unsafe table,
`{atBreak: true, character: '#'}`). So saving would write backslashes the user never typed—that too is "auto-fixing".

⚠️ That escape **is only useful when there is whitespace after the hash**, and Nota does not touch that form at all,
so the rule can be made very tight (`/(^|\n)\\(#{1,6})(?=[^\s#])/g`: it **must** be `#{1,6}` immediately followed by
a non-whitespace, non-hash character), and that is also why **both modes are changed**—so the pattern the user sees is one sentence:
"**Nota will not add backslashes to the hashes you write**".

⚠️ **One known residual character change**: a `\#标签` **typed by hand** by the user loses that backslash.
An escaped hash and a bare hash are the same thing in the document tree (both are text `#标签`); distinguishing them can only rely on the original text.
The difference is only in bytes; the parse result and display on both sides are completely identical—recorded in `docs/03` §5.5.

---

## `src/styles/accent.ts` (about 140 lines)

**All the judgment for "theme color", a pure module, no DOM.** Added 2026-09-26, prompted by the user's remark
"this theme only contains the design style of one UI... and does not contain theme colors, so users can customize
according to their own preferences"—stripping the accent color out of "style" and making it a separate axis.

| Export | Signature | What it does |
|---|---|---|
| `白` / `近黑` | `"#ffffff"` / `"#10131a"` | The two foreground colors for the accent color. ⚠️ The near-black is **the shell's near-black** (the same value as in `color.css`), not pure black |
| `parseAccent` | `(raw: string) => string \| null` | Recognizes `#rgb` / `#rrggbb`, `#` optional, case-insensitive, leading/trailing whitespace trimmed first; short form **doubles each digit** (the CSS rule). Returns `null` if unrecognized |
| `相对亮度` | `(hex: string) => number` | **WCAG relative luminance**: linearize sRGB first (the piecewise 0.03928 / 2.4 one), then weight by 0.2126/0.7152/0.0722 |
| `对比度` | `(a: number, b: number) => number` | The ratio between two **luminances** (not two colors) |
| `accentFg` | `(accent: string) => string` | `相对亮度 < 0.25` → white, otherwise near-black |
| `accentVars` | `(raw: string) => Record<string, string> \| null` | Gives both `--accent` and `--accent-fg` variables at once; `null` = this axis is unset (empty string or unrecognized), and the caller is responsible for **removing** the old ones |

### ⚠️ The 0.25 line was **reverse-engineered**, not picked arbitrarily

The first version said "**pick the one with the greater contrast**" (which looks most reasonable), but it did not match the factory color table:
of those 15 pairs in `color.css`, **7 pairs** would flip—including Adwaita's flagship `#3584e4` (factory gives white text,
3.77:1; by maximum contrast it should be near-black, 4.93:1).

The current criterion is a **luminance threshold**, with 0.25 falling between the two extremes of the factory values:
the brightest on the white-text side is `#e95420` (L=**0.238**), and the darkest on the near-black side is `#208fe9` (L=**0.258**).
**Any value between the two numbers would do; 0.25 was chosen because it is easy to remember**—this is written in the code comment,
so that later readers do not think it was computed.

⚠️ **The cost must be stated honestly**: this line allows white text as low as **3.65:1** (`#0a84ff`), **below WCAG AA's
4.5:1** (body text), but **above AA's 3:1 for large text and UI components**. This is not a newly introduced problem—
those 15 factory pairs were already on this line; 0.25 is just what "not fighting the factory values" costs.

### What to do with values it does not recognize

**Treat as "follow style"**: no error, no popup, **and no cleanup when writing to disk**. Same stance as `ui_style`—
if the user hand-edits `settings.toml` and makes a typo, it should not make the entire settings file unreadable (the source of that rule is in
`settings/mod.rs::DEFAULT_UI_STYLE`). The UI separately shows a line of red text telling them "I don't recognize this value"
(`AppearancePane.tsx`'s `.stg-warn`), **but that line only appears in the settings page**.

⚠️ **`--accent-fg` is deliberately not stored**: it is computed. Storing it would produce bad combinations like "changed the accent color but the foreground color is still the old one"
that **cannot be seen in the settings UI**.

⚠️ The **14** test cases are in `tests/accent.test.ts` (how to run: `docs/06` §6.3). ⚠️ It has a practice not found
elsewhere: **`readFileSync` reads `src/styles/theme/color.css`**, asserting the foreground colors of those 15 factory pairs
against the result of `accentFg()`—so it is a test **tied to the factory color table**,
and it will fire immediately when the style batch is changed. ⚠️ Its blind spots are also written in the file header: **it cannot test whether `applyTheme` actually writes
the variables, nor whether the settings page is wired up**; those two things can only be checked by opening a window (`docs/06` §5.27).

---

## `src/styles/applyTheme.ts` (about 130 lines)

Applies the **three UI appearance axes** from settings to the DOM:

```html
<html data-ui-style="macos" data-ui-mode="dark" style="--accent:#e95420; --accent-fg:#ffffff">
```

| Axis | Landing point | What it controls |
|---|---|---|
| UI style | `data-ui-style` | A whole design language: control shapes, corner radii, spacing, motion, font stack |
| Light/dark | `data-ui-mode` | Light/dark. **Holds under any style** |
| Theme color | **Inline `--accent` / `--accent-fg`** | Accent color in one place. ⚠️ **Does not write attributes**, see below |

The first two axes are organized as `[data-ui-style="x"]` defining shape and `[data-ui-mode="y"]` defining color,
**multiplied together**. If color were also stuffed into style, it could not pair with dark mode.

⚠️ **Why the third axis goes inline rather than through attributes** (added 2026-09-26): attributes are **discrete**—writing selectors
cell by cell suits things that can be counted, like "seven style tiers × two states"; the accent color has **16 million** possible values,
which cannot be made into cells. Inline custom properties **have higher priority than any selector**, so `theme/color.css`
none of the `--accent` lines in those 14 sections need to change: **if the user picks one, it overrides; if not, it shows through**.
⚠️ Therefore "follow style" = **remove the inline value** (`removeProperty`), not "write the current value"—
writing a value pins this item down, and it will not change when the style changes. The stance and derivation are in `docs/03` §5.2b.

⚠️ **The fourth axis (document theme) is not here, and has no DOM attribute.** Before 2026-09-23 it was also on this table
(`data-doc-theme`), which was exactly the source of "change the document theme and the whole app changes color". Now it is a
`<style id="nota-doc-theme">` injected into `<head>`, taking effect only under `.editor-pane`—
see `styles/doc-theme.ts`. **It must not be added back onto `<html>`.**

### Private helpers

| Function | Behavior |
|---|---|
| `systemPrefersDark() -> boolean` | `window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false` |
| `resolveMode(mode) -> "light" \| "dark"` | `auto` → follows `systemPrefersDark()`; otherwise as-is |
| `resolveStyle(style) -> string` | `auto` / `platform` → the current desktop's bundled style; otherwise as-is |

⚠️ In `detectStyle`, the `kde`/`plasma` branch returns `adwaita` and **not** some KDE style
(the enum never had a KDE tier anyway), so that branch has the same effect as the fallback branch. It is kept to have a place for adding
tiers like "Breeze" in the future.

### `export function applyTheme(settings: Settings): () => void`

Writes the parsed axes into `<html>`, **returning an unsubscribe function**.

The internal `paint()` does five things:

1. `root.dataset.uiStyle = resolveStyle(settings.ui_style)`
2. `root.dataset.uiMode = resolveMode(settings.ui_mode)`
3. `document_theme` non-empty → `root.dataset.docTheme = settings.document_theme`;
**empty string → `delete root.dataset.docTheme`** (an empty string means "use the built-in default theme",
so remove the attribute and let the default styles take over)
4. `--ui-font-size`: **write inline only when the "font size" group is switched to "custom"**
(`appearance.custom_font_size`); switching back to "auto" requires `removeProperty` to remove it,
letting `:root`'s default take over
5. `--accent` / `--accent-fg` / `--switch-on`: resolve the explicit accent first; when it is empty or equals
the distribution brand color, apply `branding.primaryColor` only on the distribution's default UI style. Set each value via
`setProperty`; **if no valid value remains, remove all three together**—item 5 has the same shape as item 4:
**"unset" and "set to the default value" must be distinguishable**

`paint()` is called once immediately. Then:

- `ui_mode === "auto"` and `window.matchMedia` exists → attach `mq.addEventListener("change", paint)`,
returning `() => mq.removeEventListener("change", paint)`
- otherwise return a **no-op** `() => {}`

⚠️ The caller (`App.tsx`) **used to discard this return value** (BUG-7), so in auto mode every `settings`
change attached an extra listener that was never removed. **Fixed on 2026-09-22**: it now writes
`if (settings) return applyTheme(settings);`, and the unsubscribe function is correctly handed out.

⚠️ `--ui-font-size` and `--accent` use `style.setProperty` (inline styles), while the first two axes use
`dataset` (attributes)—the two have different priorities in CSS, so when writing new styles be aware that these two places come from inline styles.
⚠️ The cost of inline: **after changing, you must be able to remove them**; writing without removing = "the previous tier's residue always wins".

⚠️ `matchMedia` all use optional chaining (`window.matchMedia?.`), because in non-browser environments (tests,
SSR) it may not exist.

---

## `src/styles/doc-theme.ts` (370 lines)

**The entire implementation of the line "document themes cannot touch the shell".** It transforms a theme **written as ordinary document CSS**
(the three built-in ones are in `src/styles/themes/*.css`, and user-written ones are the same) into styles that **apply only to the body**
text.

### Why the theme CSS cannot simply be stuffed into `<style>`

A document theme writes `h1 { font-size: 2.2em }`, `body { color: … }`, `a { color: … }`,
**all without prefixes**—otherwise the theme could not be written. Injecting them as-is would change the app shell's headings, links,
and buttons together, and the sidebar and menu bar would be broken too. So they must first be **locked inside `.editor-pane`**.

⚠️ **`scopeDocThemeCss` has two call sites**: on-screen `applyDocTheme` (injecting `<style>`),
and **export** (`editor/export.ts` embeds the scoped text into the exported file). The exported copy **must likewise be scoped**—
unscoped, the consequence is the same as on screen (that `body { … }` in the theme would land on the exported file's page).

⚠️ **This transformation is mechanical**, not dependent on discipline when writing themes. Even if a theme file misses something, it cannot leak onto the shell—
this is the **second** boundary besides the "`check_id` is a security boundary" below; it governs "styles do not cross the boundary" rather than "files do not cross the boundary".

⚠️ **The previous version (deleted) did this differently; do not understand it according to the old version.** The previous version was compatible with external editor themes,
with four steps: expand `@import` → inline `url()` as `data:` URLs → parse → collapse into `#write`
**and promote `:root` variables to global**. That last half-sentence was exactly the source of "change the document theme and the whole app changes color"
(at the end of `theme.css` there is a row of `var(--nota-bridge-X, default)` consuming them).
On 2026-09-23 the user said "this is document style, not UI style; it should not affect the UI theme", so **both the bridge and the promotion were removed**.

### Pipeline

```text
loadDocTheme(id)  →  api.theme.css(id)  取回**文本**
                  →  scopeDocThemeCss()  解析 + 改写选择器
                  →  typoraCompatibilityCss()  追加作用域内变量桥
                  →  <style id="nota-doc-theme"> 追加进 <head>
```

### `export function scopeDocThemeCss(css: string): string`

Parse with **the browser's `CSSStyleSheet`** (`replaceSync`), **not regex**.
⚠️ Reason: splitting CSS with regex is a common source of errors (braces in comments, `content: "}"`, nested `@media`).
The browser's own parser is the most accurate one, and it is free.
⚠️ On parse failure (syntax so broken the browser does not recognize it), **return an empty string rather than throw**—a failed theme switch should not crash the editor.

### `export function typoraCompatibilityCss(css: string): string`

Generated only when the source CSS actually declares Typora variables. It bridges `--bg-color` / `--text-color`
to `--doc-bg` / `--doc-fg`, bridges `--code-bg-color` / `--syntax-*-color`
to the code surface and tokens, and bridges `--font-family` / `--monospace` to the document font.
The rules are still rooted at `.editor-pane`, so they do not change the app shell. The built-in Nota themes do not trigger this bridge.

`scopeDocThemeSelector()` also maps Typora CodeMirror's `.cm-keyword` /
`.cm-comment` and other selectors map to Nota's `.token.keyword` / `.token.comment`,
so that theme custom token colors can hit the actual code DOM.

### Six scoping rules (order must not be changed)

| # | Case | What to do |
|---|---|---|
| 1 | Already contains `.editor-pane` | **Pass through as-is**. Wrapping it again turns it into `.editor-pane .editor-pane h1`, which will never match (**this is the most common mistake**) |
| 2 | `:root` / `html` / `body` appearing **on their own** | **Rewrite as** `.editor-pane` (**not by adding a prefix**) — they refer to "the root of the body tree" |
| 3 | Leading `html` / `body` chain (`html body` / `body > p`) | **Strip off** the entire prefix, then handle the rest per rule 4 |
| 4 | Everything else | Add the `.editor-pane ` prefix, **including selectors that Nota does not have at all** (external editor sidebars, source view, etc.). Prefixing them makes them safely inert: no errors, no effect, and no pollution of the shell |
| 5 | `@media` / `@supports` | **Drill down** — the selectors inside must also be scoped |
| 6 | `@font-face` / `@keyframes` / `@page` | **Pass through as-is** (the content is not a selector; adding a prefix would break it immediately). `@import` / `@charset` and unrecognized at-rules are **dropped** |

⚠️ **Rule 2 is the key to this bug fix: do not change it back just to let some theme "modify the shell".**
The previous version **promoted** `:root`'s variables **to global** for the shell to consume; this version **rewrites them into the editor area**, so the variables can no longer escape.

⚠️ `splitTop()` splits selectors on **top-level** commas — the comma inside `:is(a, b) h1` is not a separator.
Both quotes and the depth of `()`/`[]` must be accounted for.

### `export function applyDocTheme(css: string | null): void`

Passing `null` = **remove the theme**.

⚠️ **`null` means "delete that `<style>` element", not "inject an empty CSS block"** — so what you return to is
**Nota's own styles** (the `editor.css` one), not "bare HTML with no styles". This distinction matters:
the typography in `editor.css` is written in terms of tokens, tokens have default values, and deleting the theme still leaves a readable document.

⚠️ Use **a single fixed `<style id="nota-doc-theme">`** for replacement, rather than appending a new one each time:
the latter piles up a string of `<style>` in place when the user switches themes back and forth, and the old one still takes effect,
ultimately making it impossible to tell which theme is currently active.

⚠️ The scoping result caches **only the last one**. An imported theme may contain several MB of source CSS and several MB of scoped output at the same time;
keeping four copies would inflate memory to tens of MB, while the actual benefit is only a few theme round-trip switches. A single-entry cache still absorbs
duplicate applications under development-mode StrictMode, while keeping resident memory at a predictable level.

⚠️ A `::selection` rule (`SELECTION_RULE`) is also appended at the end, using
`var(--select-text-bg-color, highlight)` / `var(--select-text-font-color, highlighttext)`
to pick the color. **The two fallbacks `highlight` / `highlighttext` cannot be omitted**:
when `--x` does not exist, `background: var(--x)` makes the entire declaration invalid and falls back to `unset` (that is, `transparent`),
and the symptom is **selection is invisible**.

### Boundary: what a theme can change

A theme consists of two parts, **and only these two**:

1. **Change tokens** in `:root` (`--doc-bg` / `--doc-fg` / `--border` / `--bg-subtle` /
   `--radius` / `--code-*` / `--select-text-*` / `--font-doc` / `--doc-font-size` /
`--doc-line-height`). ⚠️ The editor-area skeleton styles in `editor.css` are **written in terms of tokens**,
so changing tokens swaps the code block background, borders, and corner radius all at once, **without having to fight `editor.css` for selector specificity**
(and you cannot win: that side is `.editor-mount .ProseMirror`, two selectors);
2. Write the typography that `editor.css` **has not overridden**: headings, links, blockquotes, tables, horizontal rules, lists.

⚠️ Selectors written against **the external editor's own DOM** (its sidebar / source view / title bar / outline /
math blocks / image blocks) become, in Nota,
**dead rules that never match** — no errors, no effect. **This is not a bug but a boundary**:
Nota's DOM contract differs from the external editor's, and we should not pretend they are the same.

No tests (the frontend has no test runner). ⚠️ **Since 2026-09-26 the frontend has a manually run test** (`tests/math-view.test.ts`, see `docs/06` §6.3 for how to run it), **but it covers the pure logic of `math-view.ts` and is unrelated to this item** — scoping still has no machine-checkable criterion. ⚠️ **However, scoping itself is backed by a regression test on the Rust side**:
`themes.rs::内置主题不碰界面变量` scans the built-in CSS files one by one; UI variable names must not appear —
ensuring that changes like "add a UI variable to a theme" are caught by the test. **The scoping logic (`scopeDocThemeCss`)
itself still has no machine-checkable criterion**, and can only be verified by a human looking at the layout.

---

## `src/ui/MenuBar.tsx` (222 lines)

The menu bar. **This is the largest piece of work in the UI layout area.**

Before this, Nota had only one toolbar + four buttons (New/Open/Open Folder/Save),
and this gap was not small: the "Paragraph" column alone had about twenty items to add (`docs/07` item 40 records this, now settled).

### `export function MenuBar(props: Props)`

| prop | Type | Purpose |
|---|---|---|
| `disabled` | `Set<string>` | Command ids that are currently **unavailable**. Not implemented, or no active document — both go into this set |
| `checks` | `Record<string, boolean>` | Current state of checkable items |
| `themes` | `DocThemeInfo[]` | **Document themes** that have been scanned |
| `currentTheme` | `string` | **id** of the current document theme. Empty string = no theme |
| `onCommand` | `(id: string) => void` | A normal item was clicked |
| `onTheme` | `(id: string) => void` | A theme was selected (empty string = no theme). ⚠️ **What is passed is the id, not the display name** |
| `onOpenThemesDir` | `() => void` | "Open Theme Folder…" was clicked |

Internally there is only one state: `const [open, setOpen] = useState<string | null>(null)` (which column is open,
`null` = all closed) + one `barRef` + one ref `点开的` (whether the currently open column was **clicked open** or switched to by hover/arrow keys).

⚠️ That ref is the fix for **BUG-17**, see the "clicking the already-open column" item below.

### Grayed-out items are not a shortcut, they are **truthful**

Some gray items appear in the menu ("Find and Replace", "Source Code Mode"). They are not placeholders,
nor promises that "it will be done later" — they are capabilities that are **genuinely not possible right now**, placed there to **make the gap visible**.
The criterion is "does `App.tsx` have a handler for this id" (see the paragraph at the top of `commands.ts`),
so **gray definitely means truly absent**; there is no "forgot to flip the flag".

### Interaction follows desktop conventions, not web conventions

- While a menu is open, **hovering over another column switches to it** (`open && setOpen(...)` in `onMouseEnter`) —
no need to click open first and then click another column;
- Clicking blank space closes it: ⚠️ use **`mousedown`, not `click`** — `click` waits for the mouse button to be released, during which the menu is still open,
and the thing being clicked is blocked by the menu, so it feels like "it took two clicks to close";
- Pressing Esc closes it, **and focus returns to that column's button** — otherwise keyboard users have no landing point after the menu closes,
and the next Tab starts counting from the beginning of the page;
- Clicking the already-open column = collapse (desktop convention) — ⚠️ **but only "clicked-open" ones collapse** (BUG-17):
while the menu is open, hovering over another column switches to it; at that moment it is already open, while the user's intent with this click is
"open this column". Without distinguishing the two, someone clicking over from another column **closes the entire menu on the first click** and has to click twice.
The criterion is on the ref `点开的`: hover / arrow-key switch → record `null` (a click counts as confirmation), click open → record the id
(a second click then collapses). Submenus have the same problem and the same fix (see the `MenuPopup.tsx` section).

### The "Theme" column is **dynamic**

In `MENUS`, the `theme` item only writes `dynamic: "themes"`, `items: []` —
the content is computed on the fly by `themeEntries()`: one "No Theme (Built-in)" + one per theme + one at the end
"Open Theme Folder…". ⚠️ These two **are not in `commands.ts`**, because they belong only to this column.

Theme item ids are synthesized: `__theme-none` and `__theme:<id>` (prefix constant `THEME_PREFIX`),
`pick()` is routed by prefix to `onTheme`, and the rest go to `onCommand`.

Display names use `t.name` (**the three built-in ones are Chinese/proper names**: 极简 / Adwaita / LaTeX),
and those overridden by the user (`builtin === false` but with the same id as a built-in) are followed by "（已自定义）".

⚠️ **This column contains only document themes, not a single UI theme**, and there is no landing point to modify the shell.
The entry points for the UI axes (style, light/dark, accent color) are in `ui/settings/`.
The user explicitly requested on 2026-09-23 that the two be kept separate, **and they must not be merged back for "convenience"**.

---

## `src/ui/commands.ts` (799 lines)

The **skeleton** of the menu bar: how the menus are arranged, what each item is called, and whether it has a shortcut.
Compiled item by item from the 6 UI screenshots provided by the user on 2026-09-22.
⚠️ **2026-10-07: 799 lines, only 1 away from the 800 WARN line** — before touching it again, look at `docs/07` item 89
for the split plan (**the line that can be split**: the `accelerator` column is a pure table, not the same consumer as the menu tree).

### Types

| Type | Description |
|---|---|
| `MenuItemSpec` | `{ id, label, accel?, needsDoc?, checkable?, danger? }` |
| `MenuEntry` | `MenuItemSpec \| "sep"` |
| `MenuSpec` | `{ id, label, items: MenuEntry[], dynamic?: "themes" }` |

`export const MENUS: MenuSpec[]` — **seven columns**: File / Edit / Paragraph / Format / View / Theme / About.

⚠️📌 **This one is "the seven built-in columns", not the final appearance of the menu bar.** The column declared by plugins is
`ui/pluginMenus.ts::带插件栏(MENUS, 菜单项们)` **spliced in before "About"**,
and the spliced result is in `ui/usePlugins.ts::menus` (`useMemo`). Therefore:
**To get "what the menu bar looks like now", use `usePlugins().menus`, not `MENUS`.**
⚠️ **The two kinds of consumers do not use the same one**:

| Consumer | Which one it uses |
|---|---|
| `ui/MenuBar.tsx` (the rendered menu bar), `ui/nativeMenu.ts` (native menu), `ui/accel.ts::buildAccelIndex` (shortcut dispatch) | **The spliced one** (`usePlugins().menus`). Miss any one of these, and the plugin column is visible only in that one consumer |
| `src/ui/settings/panes/ShortcutsPane.tsx` | ⚠️ **Still the constant `MENUS`** — so **plugin shortcuts do not appear on the "Shortcuts" page**. This is not a missed change but something not done: that page's grouping **is computed once at module level** (`const GROUPS`), and including plugin items would require making it controlled. The only consequence today is "plugin shortcuts cannot be looked up"; **it is not in the backlog because nobody has complained about it yet** — and when it really needs changing, adding an import will not be enough |

⚠️ `ui/FormatBar.tsx` also reads the constant `MENUS`, but that is to get **the shortcut text of built-in commands**
(the format toolbar tooltip), **unrelated to plugins**, and does not need changing.

### ⚠️ "Whether it can be delivered" is not decided here

This file **does not write** flags like `implemented: true/false`. The criterion is
**whether `App.tsx` has a handler for this id**: if yes, it is enabled; if no, it is gray.

This is **intentional**. Hand-written flags are bound to rot — adding an implementation but forgetting to flip the flag, or flipping the flag
after the implementation was long deleted; neither reports an error, they just make the UI lie. Using "is there a handler" as the criterion,
it cannot become inconsistent: **the UI will never claim a capability it cannot deliver**.
The derived table is on `menuHandlers` of `App.tsx` (`disabledCommands` is computed from it).

### ✅ `accel` is **the single source of truth for shortcuts** (since 2026-09-23)

This used to be the opposite ("`accel` is only for display; the real binding is hand-written in `App.tsx`"), and now it is the right way around:

```text
commands.ts 的 accel ──> ui/accel.ts::buildAccelIndex ──> App.tsx 查表派发
                     └──> ui/nativeMenu.ts ──────────> 原生菜单（桌面平台）
                     └──> ui/MenuPopup.tsx::formatAccel ──> 菜单上显示的那几个字
```

**three consumers, one source**. So "the menu shows `Ctrl+P`" and "pressing `Ctrl+P`" can no longer be
inconsistent — which is exactly the point of the rework. The cost is that **writing `accel` wrong silently swaps the key** (the displayed key
stops working and another key starts doing the job); for this, `buildAccelIndex` at build time
`console.warn` both **duplicate key bindings** and **spellings muda cannot recognize**.

⚠️ `Ctrl` in `accel` is **⌘** on macOS (`formatAccel` produces `⇧⌘S`,
`native_menu.rs` translates to `CmdOrCtrl+`). muda's `CTRL` on macOS is **the real
Control key**; using it directly would leave users pressing ⌘ with no response.

### Why UI strings are uniformly in Chinese

Mixing Chinese and English is a concrete pitfall: the external editor's menu is like this ("Help" is entirely English except for the last three lines),
and the user explicitly requested on 2026-09-22 not to do this.
Rule: **menu items, buttons, and hints are uniformly in Chinese**; `Markdown` / `LaTeX` / `Pandoc`
and other **proper nouns** are written in their original form (they are names, not words).

⚠️ The "About" column **keeps only the "About Nota" item**: the standalone help page and external guide links
have all been removed.

### Three shapes in the menu tree

```ts
"sep"                          // 分隔线
{ id, label, accel?, … }       // 叶子项；有 accel 就会同时进快捷键索引
{ id, label, submenu: [...] }  // 父项；⚠️ **不带 enabled/accel**，只负责飞出来
```

⚠️ **Parent items should not have `accel`**: they have no action to bind, and writing one only adds an entry to the shortcut index
pointing to a pseudo-command "open a submenu". `native_menu.rs` follows the same convention
(parent items do not carry `enabled`, because enumerated native menu items have no such concept).

### 📌 The 2026-10-07 batch ("Select" submenu + Paste as Plain Text)

| id | Label | `accel` | Description |
|---|---|---|---|
| `edit.pastePlain` | Paste as Plain Text | `Ctrl+Shift+V` | Goes through **the same path** as `edit.paste` (`粘贴` of `ui/useClipboard.ts`) — this app's paste already only inserts plain text (Milkdown's clipboard plugin has no `clipboardParser`); this item is kept because that key is muscle memory |
| `edit.select` | Select ▸ | — | ⚠️ **Changed from a dead leaf into a submenu parent** (this is the one that was previously grayed out and unclickable in the "Edit" column) |
| `edit.selectLine` | Select Current Line | `Ctrl+L` | |
| `edit.selectWord` | Select Current Word | `Ctrl+D` | |
| `edit.selectSentence` | Select Current Sentence | `Ctrl+E` | |
| `edit.deleteWord` | Delete Current Word | `Ctrl+Shift+D` | |
| `edit.moveLineUp` | Move Line Up | `Alt+↑` | The id and `accel` have long been in the table (**never implemented**; they are the two items that the `故意不摘` list in `editor/key-conflicts.ts` has been waiting for) |
| `edit.moveLineDown` | Move Line Down | `Alt+↓` | Same as above |

⚠️ **The parent item `edit.select` is deliberately absent from the handler table `ui/useCommandTable.ts`**:
without it in the table, it is always gray and unclickable, which is exactly what a parent item should be like (it is only responsible for flying out). The four children
each have a handler, landing on the `editor/select.ts` family and `editor/move-block.ts`.

⚠️ The "Paste as Plain Text" item **shows a hint on WebKitGTK** ("The system does not allow reading the clipboard from the menu,
please press Ctrl+V to paste"): that is the environment itself denying `navigator.clipboard.readText()` permission,
**not that this item is unimplemented** — the write-clipboard path works (`docs/05` records this environment fact).

---

## `src/ui/MenuPopup.tsx` (402 lines)

The popup layer of one column + the submenus it flies out. Split out from `MenuBar.tsx`: **the menu bar is responsible for
"which column is open", and this file is responsible for "what is in the open column and how to navigate it"**,
Only the two tables `disabled` / `checks` are shared between them.

### ⚠️ Only **one level** of submenus is supported

This is a deliberate trade-off. On the VMark side the deepest is also one level—two or more levels in desktop software
are almost never seen, because the diagonal the mouse has to travel gets longer and more prone to accidental activation along the way. The internal `SubMenu`
**does not itself recognize the `submenu` field**, so a second level silently becomes an item that cannot be clicked.
If two levels really must be added, the prerequisite is to think through whether that group should be split into two flat menus.

### ⚠️ Why submenus go through a portal + `position: fixed`

Two pitfalls, both hit before:

1. **The parent popover must be able to scroll** (`overflow-y: auto` when the menu is too long), and **in CSS, when one axis is set to
`auto`, the `visible` of the other axis is computed as `auto`**—as soon as the submenu flies out past the right edge it gets clipped,
the symptom being that only a vertical strip a few pixels wide remains.
2. `fixed` only escapes clipping by the scroll container once it reaches the viewport, but then the coordinates must be **measured yourself** (the `subAnchor`
part). Portaling to `body` is to simultaneously avoid that `transform` animation of the popover—
during the animation it becomes the **containing block** for `fixed` descendants, dragging you back into the clipping.

⚠️ **It does not matter if the DOM order is reversed, and `z-index` should not rely on it either**—after portaling out, the popover and
the main popover are siblings.

### ⚠️ A parent item has two open paths, and they collide (BUG-17)

A parent item with a submenu **expands on hover** (`onMouseEnter`) and **also expands on click** (`onClick`).
The trouble is that the mouse always hovers before it clicks—so at the moment of "click" what is seen is always "it is already open".
Earlier it was handled as "if open, collapse" (copied from the keyboard `onActivate` toggle semantics), so the first click
**collapsed the one that had just been hovered open**: the popover flashed and nothing happened; a second click was needed.

The fix is to record "who opened this submenu" (the `点开的` ref): **only one opened by click is collapsed by click**,
and for one opened by hover, that click counts as **confirmation** (and is recorded as opened by click, so another click closes it). The keyboard path
(`Enter` / `→`) does not make this distinction—there is no "hover" antecedent.

⚠️ The criterion is **two frames of pixels** (`docs/06` §5.18): capture one frame after hovering, capture another after a single click,
before the fix the difference is **43068.9 px** (the whole submenu disappears), after the fix **87.3 px** (only the cursor-blink level remains).
⚠️ One transferable point: **"the state is open" and "this state was clicked out by the user" are not the same thing**,
wherever both the "hover/click" paths can set the same state, you must ask "then what about the first click".

### Optional `heading` (2026-09-30)

`heading?: string` draws a small heading line at the top of the popover (`.menu-heading`); the status bar's
"Word Count" menu uses it to mark "which menu this is" (the top line in the user's reference image 4).

⚠️ **It takes a key, not a pre-translated string** (`t()` in this component)—unlike the `items` below
where those `label` are **already translated** strings. The reason is that the caller (`StatusBar.tsx`)
already has `useT` on hand, and translating uniformly here saves one fork of "who translates".

⚠️ **It is not an item**: it is not collected into the roving array, does not take a sequence number, and does not participate in `aria-activedescendant`.
If treated as an item, the up/down keys would stop one extra step at the top, and the screen reader would read a pure heading as a selectable option.

### Ownership of the arrow keys

Where `←` `→` goes is **agreed** between this layer and the outside, not relying on event bubbling
(in the main popover `→` expands the submenu, in the submenu `→` does nothing, `←` collapses itself).
⚠️ The submenu's `onKeyDown` **must `stopPropagation`**, otherwise the same key bubbles up to
the parent popover and is interpreted again—the symptom being that one press of `↓` jumps two steps.

---

## `src/ui/accel.ts` (353 lines)

**Parsing, displaying, and dispatching of shortcuts.** This is the link that fuses "the key written on the menu" and "the key that actually responds when pressed"
into one thing; see §`commands.ts`.

### Exports

| Name | What it does |
|---|---|
| `parseAccel(text)` | `"Ctrl+Shift+S"` → `{ ctrl, shift, alt, key }`. ⚠️ `split_key_and_modifiers`-style `rfind('+')`, so watch out for things like `Ctrl++` |
| `accelSig(a)` | Normalizes into a signature string (`"ctrl+shift+s"`); **comparison only recognizes the signature**, not the raw spelling |
| `eventAccel(e)` | Derives the signature from `KeyboardEvent`. ⚠️ **Prefer `CODE_TO_KEY[e.code]`**, fall back to `e.key.toLowerCase()` |
| `formatAccel(text, mac?)` | For display. On macOS outputs `⇧⌘S`, otherwise outputs `Ctrl+Shift+S` |
| `buildAccelIndex(menus)` | Walks `MENUS` (including submenus) to build `Map<签名, 命令 id>`; duplicate key bindings and unrecognizable spellings are both `console.warn` |
| `isOutsideEditor(target)` | Focus is in `input`/`textarea`/`select`/`contenteditable` **and not in `.editor-pane`** |

### ⚠️ Why it checks `e.code` instead of `e.key`

When typing the number row while holding Shift, `e.key` gets the **shifted character** (Shift+1 is `"!"`),
so `Ctrl+Shift+1` using `e.key` **can never be found**. This used to be two dead code paths that did nothing when pressed,
and reading the code statically could not reveal it at all. `CODE_TO_KEY` maps physical key positions to names without modifiers.

⚠️ **This table was once missing entries, and silently**: after `Digit1`…`Digit9` were missing, the code fell back to
`e.key`, and **without Shift, `e.key` happens to be exactly `"1"`**—`Ctrl+1` still works,
the hole is covered up, and only `Ctrl+Shift+1` would expose it. Now it is watched by the test bench's `#accel` scenario
(30 key bindings + 9 display cases).

### ⚠️ `MOD_ALIASES` folds ⌘ into the `ctrl` dimension

`cmd` / `command` / `meta` / `super` / `win` all count as `ctrl`. This is the **cross-platform convention**:
the `Ctrl+S` written in `commands.ts` is ⌘S on macOS, not a real Control.
Both display and native menu conversion follow this convention.

---

## `src/ui/nativeMenu.ts` (96 lines)

Translates the same `MENUS` into **the shape the backend wants** (`NativeMenuNode[]`),
and sends it via `api.nativeMenu.apply()`. **This does not touch the syntax of `muda`**—
how the accelerator string is converted is purely a Rust-side matter (`src-tauri/src/native_menu.rs`).

| Input | Output |
|---|---|
| `"sep"` | `{ sep: true }` |
| Item with `submenu` | `{ id, label, children }`, **without `enabled` / `accel`** |
| Leaf item | `{ id, label, accel, enabled, checked }`, `checked` only given when `checkable` |
| The `dynamic: "themes"` column | Computed on the fly with `themeEntries(themes)`; checked state given by `themeChecks` |

⚠️ **The theme column's ids are synthesized** (`__theme:<id>` / `__theme-none` / `__theme-dir`),
after the native menu event comes back it must be routed via `resolvePick(id)`—**the backend must not be made to recognize these prefixes**,
it is only responsible for sending the id back as-is.

---

## `src/i18n/index.ts` (149 lines) · `zh.ts` (31 lines) · `zh-ui.ts` (544 lines) · `zh-settings.ts` (454 lines) · `zh-runtime.ts` (132 lines)

The frontend-side UI language (2026-09-25). **A small module-level store + a Chinese translation table, adding no dependencies**—
no `i18next`, no `react-intl`: today there are only two languages and one `t()`; pulling in a framework
buys you "next time you change it you have to read the framework docs".
⚠️ That table **was split into four on 2026-09-26** (the reason and division of labor are in the "table split into four" section below).

### ⚠️⚠️ 2026-09-28: the primary language was flipped from Chinese to English

The user set the direction that day—**English is the primary language, Chinese is a translation pack** (the plugin manifest had already
done so on 2026-09-27, and this brings the app itself in line). So: **the key is the English original text**, and translations go into
`src/i18n/zh-*.ts`; the four `en*.ts` files **were deleted**. The ins and outs of the flip (including why it was flipped) are written in
the file header of `src/i18n/index.ts`; read that section before changing this part.

### There is only one rule: **the key is the original text, and a missing key falls back to the original text**

```ts
t("Plugins")   // 中文表里有 → "插件"；没有 → "Plugins"（原样）
```

Three corollaries: **English has no table** (English is the original text; nobody would keep updating a file that "translates English to English"),
only those that need translating go into the Chinese table, and adding a piece of UI text **does not require registering a key first**.
⚠️ The cost is that **changing the English original text = changing a key**, and that Chinese entry **silently stops working** (falls back to English, no error).
This is **the same rule** as on the plugin side (`lua/api/i18n.rs`)—one set in both places, so users/authors only need to remember it once.
⚠️ The benefit of the flip is that **the English UI is always complete**: anything not yet translated is still English, and no half-sentence of Chinese leaks out;
whereas Chinese is a translation pack—fill in whatever is missing, and if missing it falls back to English and is still readable. The other way around (original Chinese, English to be translated),
one untranslated escapee would make a sentence of Chinese pop up in the English UI.

| Export | Description |
|---|---|
| `t(原文, ...参数)` | Looks up the table; if not found returns the original text (so the English UI depends on no table). `{0}` / `{1}` are **parameter placeholders** (the only interpolation) |
| `useT()` | The one used in components, returns the same `t`. ⚠️ It **subscribes** to language changes (`useSyncExternalStore`); after the host reports the language this part redraws |
| `use语言()` | **Subscribes to "the current language" itself** (also `useSyncExternalStore`); the return value is that language. ⚠️ The division of labor with `useT()` is by **purpose**, not occasion: **to draw text** use `useT` (it does the subscription for you); **not to draw text but to treat the language as a dependency** (pushing the native menu, recomputing some `memo`) use this one—using `useT()` for the latter creates an extra `t` variable nobody reads, which gets caught by `noUnusedLocals` |
| `定语言(语言)` | Call this after the host reports the language. **Should only be called by the `App.tsx` startup section** |
| `语言()` | Which language is being spoken right now (for non-component places) |
| `currentInterfaceMessages()` / `setDevTranslations()` | Returns the base locale table or installs/removes the in-memory `dev` overlay. Installing the overlay notifies every `useT` subscriber immediately |
| `findTranslationSources()` / `placeholderError()` | Reverse lookup for the 700 ms hold editor. Exact rendered strings win; placeholder templates also match dynamic counters. Placeholder validation compares the ordinal placeholder set before saving |

⚠️ **`use语言()` cannot detect changes today, but that is not a reason to "then just don't subscribe"**: the language "changes only on restart"
(see below), but hardcoding a dependency that never moves means that if hot language switching is ever done, the symptom is **the native menu bar is still in the old language**
—and in that kind of place nobody would think to check the dependency array.

### ⚠️ Why a module-level store, not React context

Because **non-component places need it too**: `PluginDock.tsx::来源说明`, `ReviewPane.tsx::预览标题`
are pure functions, and they cannot get context. A module-level "current language" + `useSyncExternalStore`
subscription works for both ends.

⚠️ In components please write `const t = useT();` (the local name shadows the module's `t`); **do not just call the module-level `t(...)`**
and leave it at that—then the first frame draws the fallback language, and **nothing will notify it to redraw**.
The gap between the first frame and the host's reply is only a few milliseconds, but the text drawn in those few milliseconds is wrong.

⚠️ `兜底 = "en"` (the constant in the frontend index.ts) and the host's `lang.rs::应用兜底` are **the same value**,
deliberately so: it is the landing point for "which language to draw in before the host has been asked", while the host's
`应用兜底` is "where the UI lands when the system locale cannot be recognized"—**two expressions of the same landing point**,
so both must have the same value (the two comments point back to each other; **changing one means checking the other**).
It was flipped from `zh-CN` to `en` on 2026-09-26, for two reasons:

1. **"The English UI is complete"**—⚠️ after the 2026-09-28 flip this is **guaranteed by construction**:
English became the **original text**, anything not yet translated is still English, and there is no state like "the English table is missing an entry".
Before the flip this had to be measured by hand (at the time `bash tools/i18n-check.sh` measured 732 vs 732, 0 owed),
now **no measurement is needed**, so this value is stable;
2. **It is the landing point for "no match"**: if the baseline is English, then the landing point should also be English—landing on Chinese amounts to
**assuming on the user's behalf that he reads Chinese**, and "the system locale cannot be recognized" precisely does not establish that.

⚠️ It is **not the "default language"**: users in the Chinese locale still get the Chinese UI (the host computes by system locale,
`zh-CN` is in the supported list). This is a fallback, used only when **it cannot be recognized**.
⚠️ Note that it and `插件兜底` (also `en`) **are not the same concept**, they just happen to have the same value today;
the reason is in the `lang.rs` section.

### The table split into four (split on 2026-09-26, renamed along with the flip on 2026-09-28)

The **only reason** for splitting was the 1000-line hard limit in `tools/doc-sync-check.sh` ①—
before the split that single file was already at **985 lines**. The four each manage one slice, and `zh.ts` only aggregates:

| File | Which slice it manages | Exports |
|---|---|---|
| `i18n/zh.ts` (31 lines) | **File header + aggregation**. The "the key is the original text" rule and the register conventions are all here; at the end `export const 中文表 = { ...界面表, ...设置表, ...运行表 }`—`index.ts` only recognizes the single name `中文表` | `中文表` |
| `i18n/zh-ui.ts` (**544 lines**) | **UI skeleton**: menu bar, plugin bar, editor preview, the `src/editor/` layer, the small widgets on the UI. 📌 **2026-10-07 added five entries** (`Paste as Plain Text` / `Select Line` / `Select Word` / `Select Sentence` / `Delete Word`): the key is the English original text, and the Chinese column is the entry. ⚠️ The "select current word" entry **must not** use `"Word"` as its key—that slot is already taken by the find bar (`t("Word")` returns "whole word" in the find scope, `zh-ui.ts` line 327); reusing it would mean two places display the same sentence while each expects something different. So all four use `Select …` to spell it out fully | `界面表` |
| `i18n/zh-settings.ts` (454 lines) | **The eleven preferences pages** (`ui/settings/panes/`). ⚠️ Ninety percent of this slice is **explanatory sentences** (the `help=` column, the `Note` section), normally punctuated, no period at the end; toasts / errors / empty states are the opposite, always complete sentences, **with a period** | `设置表` |
| `i18n/zh-runtime.ts` (132 lines) | The **hooks** of `ui/use*.ts` and the messages, errors, and status bar hints they pop up | `运行表` |

⚠️ **Add new entries to the corresponding file nearby; do not pile them back into `zh.ts`**.
⚠️ **None of the four files may exceed 1000 lines**; when any one reaches 900 lines, think about how to split it further.
⚠️ `tools/i18n-check.sh` scans `src/i18n/zh*.ts`: the criterion is **taking the content after the first `= {`
of each file as the table body**—so in these four files **no** second `export const 中文表` may appear
(it splits on this marker), and in the file header **do not** write `= {` either (not even as an example in a comment).
⚠️ Entries are grouped by **position on the UI** (menu / plugin bar / settings / hooks…), with a comment above each group explaining
"where this section appears". ⚠️ The table **only holds keys whose Chinese and English spellings differ**—`Markdown` /
`PDF…` and the like, identical on both sides, should not be copied again (that is exactly what the "missing key falls back to the original text" rule is for).

### Coverage: since 2026-09-26 it is **the entire UI**

The starting point was only the plugin side (plugin bar, panel content blocks, editor preview, plugin menu); on 2026-09-26 it
**was rolled out to the entire UI**: menu bar, eleven settings pages, status bar, sidebar, dialogs, toolbars are all included.
Progress is the line count in `bash tools/i18n-check.sh` (**run it and look now, do not copy it**—it moves with the code itself).
It lists both categories: **not yet translated** (the Chinese UI shows the English original text; counts as owed, not an error) and
**dead keys** (in the table but not found in the code ⇒ that Chinese entry **is not in effect**, FAIL).
⚠️ So the earlier statements in the docs that "coverage is only the plugin side", "the rest of the app is still hardcoded Chinese", "owed entries are recorded in `docs/07`"
**no longer hold**. ⚠️ But the big "how much is untranslated" accounting in `docs/07` §4
(the numbers like 1966 places in the frontend / 1489 places in the host) **is the state as of the morning of 2026-09-26 and has not been updated**—
it records "the facts measured at the time"; settling it must be done by that document itself updating; this file only aligns the conclusions to today's code.
⚠️ The "this plugin does not support your language" branch in the user spec was clicked in a headless window on 2026-09-26
(verified with a temporary probe plugin).

⚠️ **Changing the language requires a restart**: the language used by `t` is the host's **effective language computed at startup**
(`AppState::app_lang`, reported to the frontend via `nota_app_lang`), not "the current value in that settings field".
The reason is the same as on the plugin side: at startup the plugin has already loaded its own string table according to that language,
and only if the frontend switches along with it will there be no intermediate state of "English UI, Chinese plugin".

### Development overlay (2026-12-06)

The developer language pack is separate from locale negotiation. The base
locale remains `zh-CN` or `en`; enabling `general.language_dev_mode` creates or
loads `data_dir()/languages/dev/pack.toml` and installs its entries as an
overlay. Missing entries fall back to the base translation. The overlay updates
`useT` immediately, while plugin negotiation still follows the normal restart
rule.

The in-place editor does not mutate the clicked DOM node. It resolves the
visible string back to a registered `t()` source, writes the new value through
the host and rerenders from the updated overlay. An existing `dev` pack is
always loaded unchanged. Explicit import may replace it after confirmation and
keeps `pack.toml.bak`.

The enable switch and language-pack import/export controls are rendered on the
Developer Mode settings page directly below **Selectable interface text** and
above **Enable WebView default shortcuts**. Extensions Management only lists
installed extensions and must not duplicate these language-pack controls. The
in-place editor explicitly restores native `user-select: text` on its input and
source selector; the surrounding hold-detection layer otherwise disables UI
text selection. Input and textarea placeholders are valid long-press targets
while their value is empty; entered form values are never treated as
translatable interface text.

---

## `src/ui/ReviewPane.tsx` (240 lines)

**The plugin panel laid out in the editing area** (2026-09-25) — the user sees what the plugin provides at the position of the body text
(AI change previews, git diffs). The user's exact words: "require allowing preview directly in the Markdown editing area".

### Why it needs to exist

Before this, changes could only be laid out **in the right-hand column** (260px wide). Content like diffs is
something you **view side by side**: putting a line's original text and changed text in 260px folds it into a mess,
and what the user actually needs to judge—"is this change correct"—depends precisely on seeing the whole context. So it has to occupy that part of the body area.

### It is a "panel", not "another kind of window"

What it draws is still `ui/PanelBody.tsx`—the same kind of content block as the right sidebar (the same `kind`, the same
`panel-*` class). So on the plugin side **not a single new API is needed**: still `register_panel` to declare a panel,
just add one more call to `nota.ui.review(id)` to lay it out into the editing area.
⚠️ **There is also only one copy of the strings**: this does not re-explain "what del means, what add means"—that is
`panel-nodes.ts`'s job.

| Responsibility | How |
|---|---|
| Title | `插件名 · 面板标题` (function `预览标题`). ⚠️ The name is **obtained by lookup**; all the plugin can decide is its own panel id. **If the lookup fails, fall back to the id**—do not skip drawing the whole block just because the lookup failed; that would make "preview laid out, title bar blank" look like the UI is broken |
| Subscription | `events.pluginPanel`, and **refetch only for its own `(plugin, id)`** (`id = null` means "everything for this plugin counts as changed")—another panel of the same plugin changing should not make this block flicker |
| Race | A request sequence number ref; late responses are simply discarded (the same scheme as `PluginDock`) |
| Busy | Clear the flag in `finally` and also refetch once—⚠️ getting stuck in the busy state will leave the button **grayed out forever** |
| Error | **Draw it faithfully**, do not degrade it into an empty box: the error thrown by `render` is exactly the information the plugin author most needs to see |
| View switching | The title bar's "Sidebar" locates the same panel back into the right plugin bar; "Back to body" still calls `onClose` (= `api.plugin.reviewClose`); neither **goes through the plugin** |

### ⚠️ Who decides "which block is currently laid out": the host, not this component

The state belongs to `plugin::ReviewState` (`App.tsx` switches the main area according to it); this component is **pure presentation**.
⚠️ Do not let the component `useState` a "I am open" reason by itself: that way it would be gone after a UI refresh,
and "the AI proposed changes and I am looking at the preview" should not be wiped out by a hot reload (the same lesson as BUG-13).
⚠️ Also precisely because the state is in the host, the "Back to body" command **does not need the `plugins` lock**—
the user can back out even while a plugin command is stuck.

⚠️ **Its "fetch" is deliberately not shared with `PluginDock`**: there, a **table is stored** keyed by panel (so switching tabs back and forth does not flash white),
while here **only one block is laid out** and it is gone once closed. The trade-off is written at the top of the file: **extract it when a third caller appears**; two do not warrant extraction.

⚠️ When the languages do not match (`langs` non-empty + `lang_ok` false), hang a line below the title
"This plugin does not support your language", and draw the content as usual. ⚠️ The criterion is **the same one** as the plugin bar's,
**do not guess again in the frontend based on `lang`** (see `lua/api/i18n.rs`).
⚠️ But **when the app language is `en` this line cannot appear** (the plugin's `langs` must contain `en`,
and today the app language is only `zh-CN` / `en`)—that English translation is currently **unreachable dead copy**,
kept for the day a third language comes in; see `docs/11` §2.4.

---

## `src/ui/PandocPanel.tsx` (203 lines)

The panel first seen when clicking "File → Export → PDF / Word / …" and **pandoc has not been detected**
(2026-09-25). It has the same shape as the plugin's "installed or not" gate panel and **shares the same set of CSS classes**
(`styles/gate.css`—⚠️ that table used to be `slidev.css`; renamed on 2026-09-25 because **two** panels now use it,
and the file header says why).

### It knows very little

One `PandocProbe` (the report given by the backend) + one format (`PandocFormatInfo`) + four callbacks.
**All the judgment text is in `message`, in Chinese, written by the backend**; here it only decides how to arrange the buttons according to `state`,
**not rewriting a single word**.

| State | Symbol | Primary button |
|---|---|---|
| Detecting (`probe === null`, only on "Re-detect") | Spinner | "Detecting…" (**disabled**) |
| `ready` | Green ✓ | "Start export ⟨format name⟩". ⚠️ Theoretically unreachable (if the frontend detects it, **the panel does not open**), but if it does happen there must still be a path |
| `missing` + **has built-in PDF** (PDF and `fallback_pdf`) | Orange `!` | **"Export with Nota's own typesetting"** |
| Other `missing` | Orange `!` | "See installation guide on the official site" |
| `unknown` | Gray `?` | "Try anyway" |

The group on the left is always "Re-detect"; **when the primary button is not `onExport`**, add one more "Try anyway"
(`留一条路`—do not put two buttons for the same thing).

### ⚠️ Three non-obvious points

- **The panel only appears for `missing` / `unknown`**: if detection succeeds, **no panel pops up** (in that case the panel would have only one
"Start export", a pointless click), and it goes straight to the save dialog. The criterion is in `ui/useExport.ts`.
- **It must make clear that PDF has a second path**: PDF is the only format in the format table with a fallback; the user has a tool that can produce PDF,
and the panel should not hide it—so in that case the primary button is "Export with Nota's own typesetting", not "Go to the official site".
- **Do not use `window.confirm`/`alert`**: they block the WebView and interrupt the composition state of the Chinese IME
(same as `ConfirmDialog`). The shell borrows the confirmation-dialog set (`.confirm-backdrop` + `.confirm-dialog`);
clicking the overlay = close; keyboard Esc closes, Enter triggers the primary button, **the listener is bound in the `window` capture phase** (focus may
not have landed yet); the focus effect's dependencies include `primary.label`—when the conclusion changes, the primary button is **a different
button**, and focus must follow.

### Facts displayed

Three lines in `<dl>`: **command** · **version** (drawn only if obtained) · **typesetting engine** (drawn only when the target is PDF).
⚠️ The wording of the engine line is "**not found in PATH**", not "absent"—the engine may be outside PATH,
and that does not constitute a verdict of "cannot produce PDF". `probe.detail` (the command's own output, e.g. `command not found`)
is presented verbatim with `<pre>`, **not rewritten**: it is more accurate than any paraphrase.

---

## `src/ui/EditorPane.tsx` (997 lines)

Editing area: wire the editor instance into the React lifecycle, and lay out one or two panes according to the **mode**.
The architecture and the three mode conventions are written in `docs/05-editor-bridge.md` §3 / §3.1; here only the implementation details are covered.

### Key "why" points from the file header

⚠️ **React should not manage the editor's internal DOM**. Milkdown (ProseMirror) owns that contenteditable itself;
React is only responsible for "when to mount it, when to tear it down". If you let React diff the editing area's content,
the two sides will overwrite each other—this kind of bug manifests as "the cursor suddenly jumps away while typing", and is extremely hard to reproduce.
So here an **empty div that never re-renders** is used as the mount point, and all content changes go through the `setMarkdown()`
imperative channel.

The mount point carries `key={doc.id}` in App: when switching documents the whole component remounts, saving the work of "swapping document A's undo stack for
B's"—remounting is the cleanest way to switch. **Switching modes also goes through the same effect remount** (the dependency array is
`[doc.id, mode]`), for the same reason: the two undo stacks are not the same thing, and forcing them together only yields "undo jumps into
the other editor's history".

### `export interface EditorPaneHandle`

```ts
export interface EditorPaneHandle {
  getMarkdown: () => string | undefined;
  setMarkdown: (markdown: string) => void;
  runCommand: (name: EditorCommand, payload?: CommandPayload) => boolean;

  /* 查找五条 */
  setFind/findStep/clearFind/replaceCurrent/replaceAll

  跳到标题: (目标: { line: number; index: number }) => void;
  选区: () => 选区内容 | null;
  插入在光标处: (text: string) => boolean;   // 2026-10-04 加，第 14 项
  focus: () => void;
}
```

**Twelve** (counted on 2026-10-04—⚠️ this cell previously said three, long outdated). ⚠️ `EditorHandle` /
`SourceHandle` is **sixteen**: the four missing ones (`focusAtStart` / `setWritingModes` /
`setReview` / `destroy`) are **wiring and lifecycle** matters, called by this component itself at the right time and not exposed.
⚠️ **Forwarding means "forward verbatim to the current handle, do nothing if there is none"**; the symptom of missing one is
"after switching to source mode the find bar is completely broken"—`tsc` will catch it, it will not slip through to runtime.

⚠️ `getMarkdown` returns `string | undefined`: when the editor is not yet built it is `undefined`.
⚠️ The return value of `插入在光标处` follows the same contract as `runCommand`: **"whether this side has an implementation"**,
giving `false` when the editor is not yet built or that instance is read-only, without throwing (`nota:document-edit` allows invalidation).
⚠️ `选区` reads **the editor's own selection**; an empty selection gives `null`.
⚠️ `getMarkdown` returns `string | undefined`: when the editor is not yet built it is `undefined`.
The caller (`ui/useDocuments.ts::saveDoc`) must handle this `undefined` (that is exactly how it determines "not ready yet").
⚠️ `runCommand` was added on 2026-09-23: the menu bar and shortcuts need to dispatch commands, and they cannot reach
`handleRef.current` (the editor instance), only this ref.

### `interface Props`

```ts
interface Props {
  doc: Document;
  mode: ViewMode;                    // ← 三种编辑模式，来自 ui/useFileKindMode.ts 的会话内状态
  contentWidth: number;
  onToast: (message: string, level?: "info" | "warn" | "error" | "success") => void;
  onDocsChanged: () => Promise<unknown>;
  ref?: Ref<EditorPaneHandle>;
}
```

⚠️ `ref` is a **plain prop** (the React 19 style, no `forwardRef` needed).
The return type of `onDocsChanged` is `Promise<unknown>` (the loose style, because `refreshDocs`
returns `Promise<Document[]>`).
⚠️ `mode` is taken by `App.tsx` from `文件类型.模式` (the **actual** mode, after the large-file downgrade step;
before 2026-10-07 it was taken from `settings.view_mode`, and that field along with its fallback `?? "wysiwyg"` are both gone),
**from the same source as the three ✓ in the menu**—the symptom of storing a copy in each place is "the ✓ in the menu is on A, but the editing area is B".

### Two debounce constants

| Constant | Value | Pushed to whom |
|---|---|---|
| `SYNC_DEBOUNCE_MS` | `300` (normal documents) / `1000` (above the large-file threshold) | Backend (`api.doc.sync`). Large files also throttle the full-table refetch of `api.doc.list()` to at least once every 1.5 seconds |
| `CURSOR_DEBOUNCE_MS` | `250` | **Backend (`api.doc.cursor`), reporting a selection snapshot** (added 2026-10-04, item 14). ⚠️ It pushes on a **bypass** (a dropped push only affects the selection the plugin reads, not the body text), so the debounce can be shorter than `SYNC_DEBOUNCE_MS`; ⚠️ on the two-plugin side there is also a layer of **signature deduplication** (not reported if `empty\|text` is unchanged); only the two layers together achieve "not crossing IPC on every keystroke" |

⚠️ **Source mode does not treat the full text as an activity signal**: each CodeMirror transaction reports only
`onDocumentActivity`, and only when the debounce ends does `editor/deferred-snapshot.ts` read the current full text.
This way, continuous input in a large file does not generate a multi-MB string on every keystroke. On the current machine, a 5.32 MB document measured
a single `toString()` at about 12.6 ms; that cost drops from "once per keystroke" to "once per pause in typing".

### `export function EditorPane({ doc, mode, contentWidth, onToast, onDocsChanged, ref }: Props)`

The main refs are `mountRef` (the sole editor mount), `handleRef` (the authoritative
`EditorHandle | SourceHandle`), `timerRef` (backend-sync debounce), `latestRef`
(**the last known text**) and `ready` (state).

**`latestRef` is the key to not losing text when switching modes**; only the two rules together are complete:

1. Update it in `onChange`—but `onChange` itself is held back by the 300ms debounce,
so if the user switches modes **immediately** after typing the last character, that change has not yet entered `latestRef`;
2. So in the cleanup function **read synchronously once more from the live instance** (`handleRef.current?.getMarkdown()`).

⚠️ Without rule 2, the symptom is "switching modes loses the last few characters"—and it only reproduces when typing fast.

**`useImperativeHandle`** exposes three methods to App, all of which forward to the
single live `handleRef.current` and do nothing while no instance exists.

**The skeleton of the main effect (dependency `[doc.id, mode]`)**:

```text
mount = mountRef.current，没有就 return
initial = latestRef.current            // ⚠️ 不是 doc.text，见上
if (mode === "wysiwyg") handle = await createEditor({root, initial, onChange})
else                    handle = createSourceEditor({root, initial, onChange})
      // onChange 里：更新 latestRef → 300ms 后 sync
if (disposed) { handle.destroy(); return; }        // StrictMode 双跑：第一遍的实例要拆掉
handleRef.current = handle; setReady(true); handle.focus();
const settled = handle.getMarkdown(); latestRef.current = settled;
if (mode === "wysiwyg" && settled !== doc.text) await api.doc.settle(doc.id, settled);
catch → onToast(`编辑器启动失败：${e}`, "error")
```

⚠️ Six key points:
- **`if (disposed) { handle.destroy(); return; }` is a StrictMode patch**. When the effect runs twice,
if the first pass's instance has already been built, this pass must tear it down, otherwise there will be two editors on the page.
The preview one has **the same second guard** (`preview.destroy()` + clearing `previewHandleRef`)
- **The dependency is `[doc.id, mode]`, not including `doc.text`**: `doc.text` is an **initial value**, not state to follow.
Following it is a different matter (that would become "remount the editor every 300ms"). There is a
`// eslint-disable-next-line react-hooks/exhaustive-deps` that writes this intent into the code
- **`settle` only goes through WYSIWYG** (`mode === "wysiwyg" && settled !== doc.text`).
CodeMirror does no normalization, so this step is meaningless in source mode. ⚠️ And it comes **after `focus()`**—
`focus()` dispatches a transaction itself, so to claim it, claim the result after the last transaction (BUG-12)
- **`createSourceEditor` is synchronous** (unlike `createEditor` which needs `await`). It has no asynchronous
assembly process, so the branch difference of `await` on the left is for this reason, not a typo
- The callback of `setTimeout` **may still fire after the component unmounts** (the cleanup function clears the timer, so it will not;
but `finally` has no `disposed` check—if it really runs, `onDocsChanged` will, on an unmounted component,
`setState`; React 18+ does not error, it just does a wasted request)
- **The debounce is only in `onChange`**. The `getMarkdown()` path (forced sync before saving) **does not debounce**, it calls directly

**The `lastDocIdRef` fallback at render time** (written in render, not in an effect):

```ts
const lastDocIdRef = useRef(doc.id);
if (lastDocIdRef.current !== doc.id) { lastDocIdRef.current = doc.id; latestRef.current = doc.text; }
```

**What really handles "switching documents must switch text" is the `key={doc.id}` on App** (the whole component remounts, even `latestRef`
is new). These lines are a **fallback**: if someone removes that key someday, the symptom will be "switching to another document,
and inside is the previous document's content", and it will look like the backend's fault. ⚠️ The check is written in render so that it **takes effect before the
effect above**—putting it in an effect would be too late.

**Render**:

```jsx
<div className={`editor-pane editor-pane-${mode}`}>
  {!ready && <div className="editor-loading">{t("正在准备编辑器…")}</div>}
  <div ref={mountRef} className="editor-mount"
       style={{ ["--content-width" as string]: `${contentWidth}px` }} />
</div>
```

⚠️ The `["--content-width" as string]` in `style` is written that way to make TS accept custom CSS variables
(`CSSProperties` does not recognize keys starting with `--`). **No children are rendered** on the mount div—
The discipline "React never renders into it" is embodied right here.
⚠️ The sentence "Preparing editor…" was wrapped in `t(...)` on 2026-09-26 (in the component `const t = useT()`,
subscribed above the file). Previously it was **hardcoded Chinese**—on the English UI this sentence was still Chinese, and that kind of sentence
**will not** appear in `tools/i18n-check.sh`'s "not yet translated" (that criterion requires `t("…")` to exist in the code first),
and is only reported by column ④ "hardcoded Chinese leakage".

⚠️ `EditorPane` **does not call `api.doc.setActive`**—the backend does not know when tabs are switched.
See the frontend leftover item in `docs/01-architecture.md`.

---

## `src/editor/source.ts` (652 lines)

The **source mode** editor: a wrapper around CodeMirror 6.
⚠️ It and `editor/create.ts` are **two parallel** paths, not "one wrapping the other"—the two only share
the union type `EditorCommand`.

### ⚠️ The keymap must remove the entries that collide with UI shortcuts (`editor/key-conflicts.ts`, 2026-09-25, BUG-26 / BUG-58)

**CodeMirror's default keymap and this app's shortcuts fire at the same time**, because each side receives its own:
this app's shortcuts receive `keydown` on `window` (`ui/useMenus.ts`, bubble phase),
while CM, after handling its own table, only calls `preventDefault()` and **does not `stopPropagation()`**
(`@codemirror/view`'s `runHandlers` only recognizes the `stopPropagation` flag carried by the keybinding itself,
and by default neither of those two tables sets a single one).

⚠️ **As of 2026-10-04 this list is no longer in this file**; it moved to `editor/key-conflicts.ts`
(reason in BUG-58: the list was previously only being watched by human eyes, so one entry was missed—see the last row of the table below).
The filter at editor creation is unchanged: `[...defaultKeymap, ...historyKeymap].filter((b) => !撞车键位.has(b.key ?? ""))`.

Five were measured (the first four were reproduced one by one on headless X on 2026-09-25; **the last one is BUG-58**),
⚠️ **They are two kinds of disease, and the way to check them is opposite**:

| Key | What CM does | What the app does | What the user sees | Which kind |
|---|---|---|---|---|
| `Ctrl+/` | `toggleComment` | Switch to source mode (no-op) | The cursor's line **gets wrapped in a pair of `<!-- -->`** | Both run |
| `Ctrl+I` | `selectParentSyntax` | Italic | The selection **is stolen first**, and italic is applied elsewhere | Both run |
| `Ctrl+Shift+K` | `deleteLine` | Insert code block | **That line is deleted**, replaced by an empty code block | Both run |
| `Ctrl+Z` / `Ctrl+Y` | `undo` / `redo` | Undo / redo | One keypress **goes back two steps** | Both run |
| `Ctrl+U` | `undoSelection` | Underline | **Nothing happens** (BUG-58) | **The app is let through** |

⚠️ **"Both run" can be checked just by looking at the result** (an extra pair of `<!-- -->`, two steps back); **"let through" can only be seen by looking at
`e.defaultPrevented`**—the `Ctrl+U` entry carries `preventDefault: true`, and in `ui/useMenus.ts`
that sentence `if (e.defaultPrevented) return;` (the real culprit of BUG-49) therefore lets the whole key through,
while `undoSelection` is a no-op when there is no selection history ⇒ "nothing happens" on screen,
**looking exactly the same as "this feature was never implemented"**. On 2026-10-04 it was measured by typing a probe sentence in the window and logging it into
`document.title` (`docs/06` §5.43 ⑩ + §5.47).

⚠️ **`Alt+↑` / `Alt+↓` are deliberately not removed** (the `故意不摘` list): CM's `moveLineUp` /
`moveLineDown` look like they collide with "Move line up `Alt+↑`" in the menu, but **those two on the app side are not implemented yet**
(there is no handler in `App.tsx`, and the menu items are always grayed out)—removing them would take away the only working copy.
📌 Whoever wires up `edit.moveLineUp` / `edit.moveLineDown` **must come back and add them to
`撞车键位`**, otherwise those two will move two lines at a time. ⚠️ Listing `故意不摘` separately (rather than just ignoring it)
is because the machine criterion below requires that "every collision is in some list".

📌 **Criterion (do it once when adding an accel)**: take the `accel` column of `ui/commands.ts` and compare it against
`@codemirror/commands`'s `defaultKeymap` + `historyKeymap` (including the
`standardKeymap` it splices in), read `Mod` as `Ctrl`, then compare. If they collide, add it to `撞车键位`.
⚠️ This item **now has a machine watching it**: `tests/key-conflicts.test.ts` (**21 entries**) was written exactly according to this
sentence—when a new menu shortcut is added, or a `@codemirror/*` upgrade creates a new collision, it turns red.

### Key points of the "why" in the file header

⚠️ **It is not a counterexample to "don't imitate VMark's feel"**. What the user said was aimed at **VMark**
(its editing feel is very poor), not "CodeMirror is forbidden". The reason for choosing CM is that it is the least troublesome among "can edit text +
has syntax highlighting + controllable undo stack".

⚠️ **Do not use `<textarea>`**; it cannot provide two things that are mandatory here:
**syntax highlighting** (the entire value of source mode is "seeing the Markdown structure clearly"), and
**separation of the undo stack from the document model** (`<textarea>`'s undo is recorded by the browser as "whole-block replacement",
and every `setMarkdown` flushes it).

Only one editor instance is mounted at a time, so its text is always the sole authority.

### `export interface SourceHandle`

Five methods, **shape aligned with `EditorHandle`**, so that `EditorPane` can hold both kinds of instances in one `handleRef`:

| Method | Difference from `EditorHandle` |
|---|---|
| `getMarkdown()` | **Synchronous** value retrieval. ⚠️ The forced sync before saving relies on it, so it cannot be a Promise |
| `setMarkdown(md)` | ⚠️ **Does not touch identical text**—otherwise every preview push would needlessly flush the undo stack |
| `focus()` | Same |
| `runCommand(name)` | **Returns `boolean`**: returns `false` when the command is not recognized (on the Milkdown side it is `void`, which has no such signal) |
| `destroy()` | Same |

### `export interface CreateSourceOptions`

```ts
{ root: HTMLElement; initialMarkdown: string; onChange?: (markdown: string) => void; readOnly?: boolean }
```

⚠️ `onChange` **does not debounce**, same policy as `createEditor`: debouncing is the caller's job.
`readOnly` remains supported for programmatic read-only uses such as export and review surfaces.

### `notaHighlight` / `notaTheme`: **not a single color value is hardcoded**

Highlighting and theming all go through existing variables (`--accent`, `--doc-fg`, `--doc-bg`, `--code-*`,
`--font-mono`, `--bg-active`…). So when the document theme changes or the UI light/dark changes, source mode follows along.
⚠️ **Do not add any new color constant here**—adding one would open yet another source of drift.
⚠️ The only "gray" usage is `t.processingInstruction` / `t.contentSeparator` going through
`var(--fg-faint)`。

### Commands: `applyCommand()` covers all of `EditorCommand`

All are **text operations**: bold = insert `**` on both sides of the selection; quote = add `> ` to each line; table = insert an empty table
(`| 列 1 | 列 2 |\n| --- | --- |\n| $0 |  |`, `$0` is the cursor placement marker)…

⚠️ **"Do it all" is a design decision, not a little extra work**. As long as one mode does not support some command, you have to maintain a
list of "which mode supports which commands", and that kind of table will inevitably be half-forgotten the next time a command is added—by doing it all,
that table does not need to exist. An unrecognized string returns `false` (the default branch of `switch`).

Three internal small tools (none exported):

| Tool | What it does |
|---|---|
| `selectedLines()` | Gets the line range covered by the selection. ⚠️ There are a bunch of edge cases like "selection in the middle of a line / empty document", collected in one place |
| `setLinePrefix(view, family, prefix \| null)` | Adds/removes a prefix per line; the family table is `LINE_PREFIXES` (`heading` / `quote` / `bullet` / `ordered`, each with its own regex) |
| `wrapSelection(view, before, after, placeholder)` | Inline **wrap one layer** (inserts a placeholder word if nothing is selected). ⚠️ Today only the **link** command goes through it |
| `切换行内标记(view, before, after, placeholder)` | **Toggle** for inline markers (BUG-57): if the pair is already present, remove it; otherwise wrap one layer. Eight families (bold / italic / strikethrough / inline code / highlight / superscript / subscript / underline) and HTML comments go through it; the criterion is in `editor/source-mark.ts` |
| `清除行内标记(view)` · `insertBlock(view, text)` | "Clear styles" (**text-level** approximation; anything unrecognized is left as-is) / insert a block (`$0` marks the cursor position) |

### ⚠️ Inline markers are a **toggle**, not "wrap only" (BUG-57, 2026-09-30)

Reported by the user on 2026-09-30, verbatim:

> Now if you select text that is already bold and press Ctrl+B again, it adds two more `*`. It should remove them.
> Similarly for Ctrl+I, U; investigate the code. This problem only exists in source or split mode.

The WYSIWYG side does not have this problem (there it works on the **document tree**, and `command-state.ts` can tell "whether the current
selection is bold"); source mode only has characters in hand, so the criterion can only be based on delimiters. That criterion is **pure
string** based, and on 2026-09-30 it was split out into `editor/source-mark.ts` (see the next section)—here we only mention three things
that are easy to break:

- ⚠️ **Returns three results, not two**: `null` (no markers ⇒ wrap one layer), `{结果:"不动"}`
(**nested**: selecting `甲` inside `***甲***`, the text layer cannot tell which pair to remove ⇒ **not a single character is touched**),
`{结果:"摘"}`. `"不动"` and `null` are merged, so the user sees `***甲***` become `*****甲*****`.
- ⚠️ **The selection is also computed inside the pure function** (when removing the outer pair, both ends shift left by the length of one delimiter). Getting it wrong
shows up as "press once and the cursor jumps elsewhere"; `tsc` will not say a word.
- **Links do not go through the toggle** (the right delimiter contains the address `](地址)`; whether "inserting a link again"
counts as a toggle needs a separate decision), and it still goes through `wrapSelection`.

Criterion `tests/source-mark.test.ts` **28 entries** (toggle each of the eight families once / nesting is always left untouched / boundaries and
"toggling twice returns to the original" / read `source.ts` source to pin the wiring); how to run it and "what this test cannot prove"
are in its file header.

⚠️ **Two deliberate asymmetries** (not bugs):

- **Adding a prefix skips empty lines; clearing a prefix does not**. Adding `> ` to a selection containing empty lines turns the empty lines into `> `—
"looks like nothing changed, but saving adds a bunch of `> `" is harder to explain than doing a little less; when clearing, empty lines must be scanned
as well, otherwise half of it is left behind.
- **`setMarkdown` returns directly when the text is identical**. Otherwise every preview push dispatches a transaction and flushes the undo stack.

---

## `src/editor/source-mark.ts` (159 lines)

**The single judgment in source mode of "whether an inline marker can be removed"**—a pure string function, **does not import
CodeMirror** (created 2026-09-30, BUG-57).

```ts
试摘定界符(文, from, to, before, after): { 结果:"摘"; 改动; 选区 } | { 结果:"不动" } | null
```

It answers "whether the text the user selected already carries the delimiter pair `before`/`after`";
the three results each have their own way out (why one cannot be missing, see the three ⚠️ items in the previous section). Both forms are recognized:

| Form | Example | How it is recognized |
|---|---|---|
| Delimiters **outside** the selection | `**\|甲\|**` | The default result of double-click word selection (asterisks do not enter the selection); judged from this segment first |
| Delimiters **inside** the selection | `\|**甲**\|` | The user dragged the asterisks into the selection; the result of drag selection |

⚠️ **"Nested" is always left untouched**: the three asterisks in `***甲***` cannot tell which pair to remove, and "wrap one layer" would produce
`*****甲*****`—**if you cannot tell, do not touch it**, which is better than guessing. The cost is recorded honestly: selecting
`甲` in `***甲***` and pressing `Ctrl+B` **cannot remove bold** (to remove it you must manually delete the two asterisks).

⚠️ **Why it is a separate file**: the criterion is a pure string matter, unrelated to the view; only by splitting it out
can `tests/source-mark.test.ts` be tested directly—those nested boundaries cannot be fully tried by opening a window and typing by hand, and they
are exactly the easiest to break. ⚠️ In the same batch, `source.ts` only added one `切换行内标记` that dispatches the result down.

---

## `src/ui/Sidebar.tsx` (885 lines)

Left sidebar: two pages, **file tree / outline**. `SidebarTab` has only two values (`"tree"` / `"outline"`),
and the two menu items (`Ctrl+Shift+3` file tree / `Ctrl+Shift+1` outline) are the same set as here.

⚠️ **The number of pages in this column has changed twice, and both times must be known**:

| When | Changed to | Why |
|---|---|---|
| 2026-09-22 | Three pages → two pages (the third page "Plugins" moved to the right, `ui/PluginDock.tsx`) | This column only handles **document navigation**; tool panels do not crowd in with it |
| 2026-09-27 | Two pages → three pages (added "Document List" = recently opened files, `docs/07` item 76) | The menu lists this item but it is grayed out ("keybinding exists, page does not") |
| **2026-09-28** | Three pages → **two pages** (removed "Document List") | **The user pointed at the screenshot and named it**: "**This <文档列表> column can be deleted**" |

⚠️ What was deleted on 2026-09-28 is **only that page, not that list**: recently opened files are still in
the **"File" menu's submenu** and **the block on the home page** (`ui/recentMenu.ts`, `ui/Home.tsx`),
and the data is still read from the host sidecar by `ui/useSession.ts`. In other words, that page was originally the
**third entry point** to the same data, and deleting it does not leave anything without a home. In the same batch, the menu item
"View → Document List" and its keybinding `Ctrl+Shift+2` were also deleted (**left empty from then on**), as well as a set of styles
that only served that page (`.sidebar-list` / `.sidebar-item*`, `src/styles/sidebar.css`).

### Three things in the 2026-09-24 round

The user's exact words were two items: "**The sidebar title should be collapsible**" and "**That sidebar must not be closable with an X**".
The two sentences landed in **three places** in this column:

| What was added | Where | What is collapsed/closed |
|---|---|---|
| Collapse **directories** | File page | That level's child nodes (requested from the backend on demand, see below) |
| Collapse **headings** | Outline page | The deeper headings below it (H1–H6 are flat; parent-child is inferred by "the next deeper one") |
| The **×** in the top-right corner | In `.sidebar-head` | The entire column (`App.sidebarOpen`) |

⚠️ **The collapse state in both places lives in local `useState` and does not go into `Settings`.** It is "how to look at this glance",
not "how this app is configured"; writing it into settings would mean persisting it and syncing it, while "which headings were collapsed last time"
is almost worthless.

⚠️ **There are two entry points for collapsing the sidebar, and neither is in this file** (changed 2026-10-11):
the circle at the left end of the status bar (`ui/StatusBar.tsx`) and the menu "View → Sidebar"
(`Ctrl+Shift+L`). ⛔ **There was originally a third × here** (`.sidebar-close`, added 2026-09-24)—
User said on 2026-10-11 "**The × at the top of the sidebar can be removed**" (the same sentence also includes "the × on the extension can also be closed",
that one is in `ui/PluginDock.tsx`, and it was gone in the same batch), so the whole block was removed. ⚠️ **What was removed is the entry point, not the state**:
opening and closing still has only the single `sidebarOpen` in `App.tsx`, and those two paths still call the same setter.
⚠️ Also removed along with it is the `"Hide the sidebar"` entry in `zh-ui.ts`—
if the button is gone but the translation remains, `i18n-check` will report it as an **orphan key**, and that is exactly the scene of "the button was deleted but the translation was not deleted along with it".
⚠️ After closing, **no hint is left on how to open it again**: that item in the menu has a checkmark and shows the shortcut, and it is the authoritative entry point.

⚠️ **The relationship between `.sidebar-head` and `role="tablist"` has not changed**: by the rules, that row of tabs can only be tabs,
the outer `.sidebar-head` (`styles/sidebar.css`) is kept (same as the tree in `docs/04` §2.1).

### `export function Sidebar({ workspace, tree, docText, strict, tab, onTab, onOpenFile, loadDir, onOpenFolder, onNewFile, onRefresh, onResize, 折叠 }: Props)`

props：

| prop | type | purpose |
|---|---|---|
| `workspace` | `string \| null` | `null` → the file tree page shows an empty state (one sentence + one "Open Folder…" button) |
| `tree` | `TreeNode[]` | a **one-level** snapshot from the time the workspace was opened |
| `docText` | `string` | the current document body, used to extract the outline |
| `strict` | `boolean` | `Settings.strict_markdown`. The outline is **guessed from the body**; whether `#你好` counts as a heading depends on it—if not passed, "the sidebar and the body each say their own thing" |
| `tab` | `SidebarTab` | which page is current. **Held by App** |
| `onTab` | `(t: SidebarTab) => void` | switch page |
| `onOpenFile` | `(path: string) => void` | connected to `App.openPath`, passes an **absolute path** |
| `loadDir` | `(path: string) => Promise<TreeNode[]>` | fetch that level on demand when expanding a subdirectory. ⚠️ It already carries the current criteria (`ui/tree-options.ts`), so this level does not need to handle it |
| `口径键` | `string` | string fingerprint of the current criteria, **used only to determine "whether the levels already fetched have expired"** (see the `FileTree` section below) |
| `onOpenFolder` | `() => void` | the button in the empty state, connected to `App.openFolder`—**the same callback as "File → Open Folder…"**, not a separate path |
| `onNewFile` | `() => void` | the "＋" in the bottom bar, connected to `newDoc()` |
| `onRefresh` | `() => void` | "Refresh" in the bottom bar's more menu, re-reads the current workspace |
| `onResize` | `(宽: number) => void` | commit the sidebar width after dragging the right edge |
| `折叠` | `boolean` | collapsed state. **Does not unmount**, only adds `.sidebar-collapsed` and animates the width to 0, while also applying `inert`; `App.tsx` passes `折叠={!sidebarOpen}` |

⚠️ **The `plugins` prop was removed on 2026-09-22**—the plugins page moved to `PluginDock` on the right.

Internally there is only `const outline = useMemo(() => extractOutline(docText, strict), [docText, strict])`.

Render structure: `<aside className="sidebar">` → `div.sidebar-head` (a `role="tablist"`
nav + two `TabButton`) + `<div className="sidebar-body">` (choose one of two by `tab`) +
the file page bottom bar.
⚠️ **Starting late at night on 2026-09-30, when `折叠` is true, that `className` is `"sidebar sidebar-collapsed"`**
(`inert` is applied as well)—it looks like only one class was added, but the substance is that this column **from then on stays mounted in the tree**,
and the `App.tsx` side no longer conditionally renders it (see the frame sequence in `docs/06` §5.44).

⚠️ **`tab` changed on 2026-09-23 from internal `useState` in the component to controlled**. The reason is that the two menu items "View → Outline / File Tree"
need to be able to toggle it, and **the menu bar is in `App.tsx` and cannot reach the local state here**.
After making it controlled, Ctrl+Shift+1 (Outline) / Ctrl+Shift+3 (File Tree) finally have a landing point—⚠️ those two shortcuts
were previously **dead code**, caused by mixing up `e.key` and `e.code` (see the 2026-09-23 entry in `docs/07` §4).

### Private subcomponents

| component | props | behavior |
|---|---|---|
| `TabButton` | `{id, current, onSelect, label}` | a button for `role="tab"`; `aria-selected` and `className` are determined by `current === id` |
| `Outline` | `{items: OutlineItem[], onJump}` | the full outline page (see below). When empty, shows "This document has no headings yet."; clicking a heading hands the line number and index to the editor for navigation |
| `FileList` | `{nodes, workspace, activePath, onOpenFile, loadDir, active}` | the default flat file page. Only when `active=true` (file page visible and sidebar not collapsed) does it recursively read subdirectories; root-level files still appear immediately, traverses at most 512 directories, and when it fails or hits the limit it clearly indicates that the list is incomplete |
| `FileTree` | `{nodes, workspace, onOpenFile, loadDir, 口径键}` | when empty, shows "There are no Markdown files in this folder."; otherwise `<ul className="tree">` + one `TreeRow` per item |
| `TreeRow` | `{node, workspace, depth, open, kids, errors, onToggleDir, onOpenFile}` | recursive, see below |

**`Outline`** — what is collapsed is the **heading**:

- Which heading is collapsed is recorded by **line number** (`OutlineItem.line`). ⚠️ Do not use array indices: once the body changes, the indices all
shift, "I clearly collapsed 'three', but it collapsed 'four'". The line number only becomes invalid when **lines are inserted above**.
- Whether a line is visible requires searching upward through the **entire ancestor chain** (the outer one is collapsed and the inner one is also collapsed; expanding the outer one will
also reveal the inner subtree)—checking only "the nearest ancestor" is not enough.
- Only those with subheadings draw `outline-twisty` (`aria-expanded`); leaves keep an **empty placeholder of the same width**
(otherwise the text start of a leaf differs from that of a parent heading by 14px, and scanning a column of headings looks like the indentation is broken).
- When collapsed, append a `outline-folded-count` after it (how many subheadings that section has).
- The heading is a real `<button>`; after clicking, hand `{line, index}` to the editor. `line` is for source mode positioning,
`index` is for ProseMirror to position by heading index.

**`FileTree` / `TreeRow`** — what is collapsed is the **directory**:

- Three pieces of local state: `kids` (relative path → nodes at that level) / `open` / `errors`.
⚠️ Fetched subdirectories **are not written back to App's tree**: `tree` is "the snapshot from when the workspace was opened",
merging would require maintaining a mutable tree in App, and expansion state is originally this column's own business.
- ⚠️ **Expand first, then fetch**: whether a directory is empty or "being fetched" looks the same in the UI, and waiting for it to come back before expanding would make
the click have a beat of delay (not noticeable for local directories, noticeable for network drives).
- ⚠️ If it cannot be read, **write it truthfully under that line** (`tree-error`), do not silently turn it into "this directory is empty"—
that would make "insufficient permissions" look like "there is nothing in the folder".
- ⚠️ **When the criteria change, the levels already fetched become expired** (added 2026-09-28): after changing sorting / changing filtering /
toggling hidden files, the order and content in the cache were fetched according to the **old criteria**. If not cleared, the UI will show
"the top level is already sorted by the new rules, but the expanded directories are still in the old order"—two sortings in the same tree, which looks like sorting is broken.
The implementation is an effect watching `口径键`: **clear `kids` and `errors`, then for each path in `open`
fetch it again**.
- ⚠️ **You cannot only refetch those "already in `kids`"**: when the filter profile changes from `supported` to `all`,
the newly revealed **directories** originally have no cache, and directories without cache are **not expanded** (`TreeRow` only renders downward when
`kids[path]` has a value)—so "none of the expanded directories are refetched, and none of the new directories appear".
- ⚠️ **Clear the cache but do not retract `open`**: the user's expansion state is unrelated to sorting preferences; retracting the tree just to change sorting
means having to expand everything again every time a setting is changed.
- ⚠️ The effect's dependency array contains only `口径键`, **not `props.loadDir`**: `props` is a
new object on every render, and the identity of `loadDir` also changes as settings refresh—putting it in means that after **every settings write**
(for example, changing the font size) it runs once, re-reading the dozen or so expanded directory levels. To read the latest one, use
`loadDirRef` (that `取一层`'s `useCallback` is created only once).
- **Directories** draw `<button className="tree-dir-btn">` (triangle `tree-twisty` + name,
`aria-expanded`), and when expanded recursively render one level of `<ul className="tree">`;
**files** draw `<button className="tree-file-btn">`.
- ⚠️ Absolute paths are **concatenated only once, in only one place** (`FileTree.openFile` = `${workspace}/${rel}`).
Previously each row component concatenated it itself, so "who concatenates the path" was scattered throughout the render tree, and it was easy to miss when expanding subdirectories—
child nodes also store paths **relative to the workspace**, not relative to the parent directory. The frontend does not use `path.join`,
nor does it normalize; it relies on the backend-guaranteed `/` to separate relative paths; this is the place with "two sets of path rules"
(backend `Path::join`, frontend string concatenation).

---

## `src/ui/PluginDock.tsx` (625 lines)

**Right-side plugin bar**. The user decided on 2026-09-22: "For plugins, my idea is the right sidebar."

The file header records **why left and right are split**: the left one is **document navigation** (file tree, outline), used constantly while writing,
and must stay next to the body; plugins are the **tool surface** (Git staging area, AI chat box), things for "operating while looking at the body".
The two have **different usage rhythms**; cramming them into one column would require switching pages back and forth.

⚠️ **Inside that column, one plugin occupies one page exclusively** (user requirement on 2026-09-24: "Each extension should occupy its own
window... two extension panels cannot be open at the same time"). Before the change they were **drawn stacked** (two blocks sharing one scrollbar),
and **panels grow taller by themselves** (one round of Q&A on the AI page is several screens)—the result of stacking is that the two contents squeeze each other
out of view, and what the user wants to see is often off-screen. **That is not "styles not tuned well", it is the shared scrollbar itself being wrong.**
The cost is written in the file header: **the page that is not visible does not refresh** (only the current page is fetched), and it is fetched once when switching over.

### `export function PluginDock({ plugins, panels, onClose }: Props)`

| prop | type | purpose |
|---|---|---|
| `plugins` | `PluginInfo[]` | the content of the "Installed Plugins" group |
| `panels` | `PluginPanel[]` | panels **declared** by plugins, fetched once by `App.tsx` at startup |
| `onClose` | `() => void` | connected to `App.setDockOpen(false)` |
| `onCall` | `(plugin, command, args?) => Promise<void>` | run a plugin command. Errors are toasted by `App.tsx`, **this column does not handle them** |
| `askPrompt` | `(req: PromptRequest) => Promise<…\|null>` | the entry point for "ask before clicking" (the panel button's `prompt` goes through it) |

Render structure: `<aside className="plugin-dock">` → `nav.dock-head` (**title of the active page** + `×`)
+ `nav.dock-tabs` (**one plugin per tab**, plus the rightmost "Plugins" tab)
+ `div.dock-body`, inside which **only one page is drawn at a time**:

| page | selector | content |
|---|---|---|
| a plugin | `section.dock-panels` → `article.panel` (`key` = `插件/面板 id`) | that panel's `<PanelBody>`. `key` uses coordinates so that **the whole subtree is replaced when switching pages**—otherwise drafts in the `input` block would follow the tab to another page |
| "Plugins" | `section.dock-orphans` + `h4.dock-subtitle` + `ul.plugins` | panels with "no landing place" (`location` is not `right`, listing the position each declares) + installed plugin list (name/version/capabilities/errors) |

⚠️ **The tab is always there** (even if there is only one panel)—it is the only clue that "there is something else here";
if hidden, users would think this column is just called that name.
⚠️ **Rules for automatic page selection**: the panel list is fetched asynchronously at startup (it is still empty on first render),
when the list arrives, select the first page as a fallback, **unless the user has clicked a tab themselves** (if they clicked the "Plugins" tab, they should stay there);
if the panel of the current page disappears (plugin uninstalled), it likewise falls back to the first page. **Tabs are not persisted**; reopening returns to the first page.

📌 **Correction (2026-09-24)**: the panel body used to contain the line "Panel content is not yet connected."—
at that time the panel **content** mechanism did not exist yet (it had to wait for item 15 of `docs/07`). Now that line **has been replaced with
the real `<PanelBody>`** (this round). The judgment that "**making a fake panel that looks usable but does nothing when clicked
is worse than leaving it empty**" still holds, it is just no longer that occasion.

### This file **has its own state** (different from the "pure display" impression of `TopBar` / `TabBar`)

`plugins` / `panels` are controlled, but the **content** is not: `PluginDock` holds
`useState<Record<string, 面板状态>>` itself, one per panel, with three states `loading` / `ok` / `error`.
⚠️ **`loading` only appears the first time**—when refetching, **keep the old content**, otherwise every time "Refresh" is pressed
the panel flashes white.

⚠️ **There is also a `序号` ref** (one request sequence number per panel), **this is not over-engineering**:
`nota.ui.refresh` can come in succession (refresh status after submitting, then the plugin refreshes again itself); when two requests are in flight at the same time,
**the one sent first returning later** will overwrite the new content with the old—the symptom is "after submitting, the list is still old, and it only becomes correct after clicking refresh again",
**and it only appears when things are slow**. So before setting state each time, compare the sequence number first, and discard the expired one directly.

⚠️ The dependencies of both effects are the **concatenated string** `键串`, not the array `右侧的`:
the array has a new identity on every render; using it as a dependency would make the effect **refetch all panels on every render**.
(Both places have `eslint-disable exhaustive-deps` attached; this is not noise that can be deleted casually.)

⚠️ **Both effects only recognize the active page**: when switching pages, fetch the current page; when `nota:plugin-panel` arrives, first check
"whether it belongs to the active panel's owner", and discard it if not. **The pages that are not shown do not even run `render`**—
this is a direct consequence of that column "drawing only one page at a time", not an omission.

### `busy` of the buttons on the panel

`跑()` first marks this panel as `busy: command` (so that button is grayed out), and after it finishes, **in `finally`**
refetch once. ⚠️ **`finally` rather than "refresh only on success"**: when a command fails, the error message often also needs to change the panel
(for example, after git reports an error, the branch line needs to change), and **getting stuck in busy would make all buttons permanently gray**—
that state can only be resolved by reopening the panel.

⚠️ **The "no landing place" group is deliberately added, not filler.** It ensures that "things declared by plugins will not
silently disappear". **It pays for itself on the spot**: after connecting the panels, the UI immediately gained a group
(`AI` / `sidebar`), exposing that two built-in plugins were still writing old position values—see BUG-14.
`key` uses `` `${p.plugin}/${p.id}` ``: panel ids are **unique only within a plugin**,
it is legal for two plugins to both be named `main`.

⚠️ **The rendering of `li.plugin` was moved verbatim on 2026-09-22 from `Sidebar.tsx`'s `PluginList`**
(along with the CSS class names `plugin-head` / `plugin-id` / `plugin-caps`)—the styles in `app.css` were not changed.
📌 **Since 2026-09-25 there are toggles**: one enable/disable per row, plus "Install from File…", "Uninstall", "Trust".
⚠️ When a toggle changes, **`list` / `panels` / `menus` must all be refetched**—`PluginHost::生效的()` is filtered by
"loaded successfully and not disabled by the user"; after disabling (a real uninstall), that owner's panels and menus should disappear together.
⚠️ "Uninstall" is **irreversible**, so ask first; "Trust" only shows for `unknown`.

---

## `src/ui/PanelBody.tsx` (849 lines)

A series of `PanelNode` → a series of DOM. **The rendering layer for panel content.**

### ⚠️ There is no path here that turns a string into HTML

Every block is **named JSX**: text goes through `{text}` (React escapes it itself), and attributes are only literals written by Nota itself such as `className` /
`title` / `disabled`. Strings provided by plugins **only** appear in child node positions.

⚠️ So the notion of "a plugin stuffing a `<script>` into the panel" is **structurally impossible**,
rather than "it gets filtered out at some stage". A lesson that actually happened (`use-markup` on the Folio side being enabled by default)
shows: relying on "remembering to escape" does not work; **you have to make "forgetting to escape" have nowhere to land**.
⚠️ Here there is **no** (and there should never be any) `dangerouslySetInnerHTML`.

### Two "no silent failure" rules

| Case | What to do |
|---|---|
| `kind` cannot recognize it | Draw a line saying "Unknown content block (kind = …)" **for the plugin author to see**. If it were silently dropped, what they would see is "my panel is missing a piece", and then they would wonder whether the host failed to implement it or they misspelled a field name, with no clue at all in the UI |
| Button has no `command` written | **Draw it grayed out**, do not make it disappear. Its being there is itself a signal for the plugin author ("I forgot to wire something up here"), and `title` states the reason |

### Two details

- ⚠️ **Using the index as the `key` is correct**: this list **has no identity whatsoever**—every time the plugin renders, it gives
a brand-new list (`render` reruns every time). Using content as the key would instead collide when two lines of text happen to be identical,
whereas using the index at worst just remounts the DOM once. **"index as key" is not a code smell here.**
- When `busy !== null`, **all** buttons gray out together (to prevent double clicks); `b.label || b.command`—
when only the command name is written and no label, fall back to the command name.

### The three extra block types added on 2026-09-24 (`message` / `diff` / `input`)

| `kind` | Drawn as | Key details |
|---|---|---|
| `message` | One question-and-answer pair | `from = "user"` aligned left, `"ai"` aligned right (**unrecognized `from` treated as `ai`**); text `white-space: pre-wrap` + `overflow-wrap: anywhere` (long words hard-wrapped) |
| `diff` | A block of additions/deletions diff | `op = "del"` red background `-`, `"add"` green background `+` (**other `op` treated as `add`**). It is `<pre>`: leading spaces **preserved**; each line uses a **hanging indent** (`text-indent: -12px`) so that the second line after wrapping aligns to the content and does not push up against `-` |
| `input` | Input box + send button | ⚠️ If `arg` / `submit` **is missing either one, the whole block is not drawn** (same rule as `prompt`: even if asked, it cannot be sent). `multiline` → `textarea` (Enter inserts a newline, **Ctrl/Cmd+Enter sends**), otherwise single-line (Enter sends). **Sending = invoking the `submit` command with argument `{ [arg] = 输入 }`**—zero difference from a button |

### The extra `frame` added on 2026-09-25

A block of `<iframe class="panel-frame">`, whose address is filled in by the host (see the three gates in the `panel-nodes.ts:
local address` section). When there is no address / the address is wrong / it is not alive, **do not draw the frame**,
and instead draw a plain-language sentence—⚠️ **distinguish the two kinds of "no picture"**: the address itself is invalid ("The preview address is wrong,
it cannot be embedded.") versus the server is not running ("The preview is not running. Click 'Preview' again after 'Stop'.").
The wording is consistent with the three error messages of `ui.rs::面板内容`: **they are all different, and none of them degrades into a blank**.

⚠️ **The `input` draft is cleared before the result comes back** (`set草稿("")` in `void onSubmit(值)`
before). This looks counterintuitive; the reason is: that input **will immediately become a message from the plugin**, and after the plugin
`nota.ui.refresh` the whole panel is refetched and this input box is remounted. If we waited for the result to come back before clearing,
what the user would see is "I pressed send, the text is still in the box, did it not go out".
⚠️ The cost, stated honestly: **a draft being typed will be lost on refetch** (the panel is "new on every fetch", see below).

### Copy goes through `useT()`

All UI strings in this file ("Unknown content block", "Plugin preview", those two frame explanations…)
go through `t()`, and use **`useT()`**—so that after the host reports the language, this block is redrawn.
⚠️ `PanelInput` is **another component**, and it calls `useT()` again itself: hooks cannot be
borrowed between two components (this sentence is at the top of the file).

The `prompt` step (and the rule "canceling does nothing") is **not here**,
but in `ui/plugin-prompt.ts`, sharing the same implementation with the plugin menu item path.

---

## `src/ui/panel-nodes.ts` (908 lines)

**The shape criterion for panel content**: the JSON sent by the host is collected here into `PanelNode[]`.

### ⚠️ Why validation is at this layer, not in the host

The host (`lua/api/ui.rs::面板内容`) guarantees two things: **it is JSON**, **it has a size limit**.
It **does not validate the shape**, nor does it know what values `kind` can take. This split is deliberate:
**the source of truth for the shape can only be on the rendering side**—the code that ultimately decides "what this `kind` is drawn as" is right here.
If the host also stored a copy of the enum, the two sides would be yet another pair of "change one place, forget the other", and the symptom would be
**content silently not displayed** (unrecognized kinds thrown away by the host), which is much harder to diagnose than visibly drawing a line here saying
"Unknown content block".

### Three rules

1. **Unrecognized `kind` is displayed as-is** (`{kind: "unknown", raw}`), not silently dropped, and certainly not guessed as some type
2. **If a field has the wrong type, use the default value** (`text` is a number → empty string). ⚠️ A missing field making the whole block disappear is
the **worst** handling: the UI the user sees does not match what the plugin author thinks
3. **Only produce the fields defined here**—any other keys the plugin stuffs in are **not carried onto the DOM** at all. This is where "no injection allowed" lands

⚠️ Unrecognized **top-level items** (not table ones) are **dropped**—they do not even have a `kind`, so there is nothing to say.
This rule **does not contradict** rule 1 above: only with a `kind` is there anything to say.

### The sixteen `kind` and their fields

| `kind` | Fields | Notes |
|---|---|---|
| `heading` | `text` | |
| `text` | `text`, `tone` | |
| `fields` | `items[{label, value, tone}]` | Drawn as `<dl>` |
| `list` | `items[{title, subtitle, badge, tone}]` | |
| `buttons` | `items[{label, command, args, prompt, style, disabled}]` | ⚠️ `args` is **carried as-is**: the shape is agreed between the plugin and its own command, and neither the host nor this code parses it |
| `empty` | `text` | |
| `separator` | — | |
| `message` | `text`, `from` | 2026-09-24. ⚠️ `from` only recognizes `user` / `ai`, **unrecognized ones treated as `ai`**; the text limit uses **another**, wider number (`消息上限 = 20000`) |
| `diff` | `items[{op, text}]` | 2026-09-24. ⚠️ `op` only recognizes `del` / `add`, **others treated as `add`**. It is **just a display block**—it does not understand the `nota-diff` format |
| `input` | `arg`, `submit`, `submit_label`, `placeholder`, `hint`, `multiline` | 2026-09-24. ⚠️ Unlike `提示()`: **when `arg` / `submit` is missing, the block is still there** (draws a disabled box), because "forgot to wire something up" is easier to diagnose than "the whole block disappeared" |
| `heatmap` | `title`, `unit`, `days`, `to`, `weeks` | 2026-09-27. A one-cell-per-day heatmap (the long-term ledger of writing stats). ⚠️ `days` is **a single string** (forced by the host's 200 limit); cell positions are computed in `ui/heatmap.ts`, and this code only draws |
| `frame` | `url`, `alive`, `height` | 2026-09-25. **Embeds a picture of a local dev server** (fullscreen presentation/speaker view cannot be used, those only exist in a real browser). ⚠️ See below |
| `graph` | `items[{art, text, bond, pick}]` | 2026-09-26. A **commit tree** (git plugin). ⚠️ **The only kind where each end of a line is a clickable thing**; `art` / `text` are **strings** (escaped by React, not HTML) |
| `chart` | `value`, `unit`, `label`, `caption`, `points`, `xTicks`, `yTicks` | 2026-09-26 (`xTicks` / `yTicks` were added on **2026-09-27**). **A block of moving numbers and curves** (writing stats). ⚠️ `value` is **a string**, not a number (how to format it is the plugin's business); `value = ""` = no number for this cell (draw an em dash, not a 0); `points` is a **plain numeric array**, not coordinate pairs; **fewer than two points means no curve is drawn**; when max = min, place it on the center line. ⚠️ **Only the plugin can produce the horizontal ticks** (which moment a point corresponds to is decided by the plugin), and **the vertical ticks usually do not need to be written**—when not written, the frontend infers three levels from the extremes of `points` (`ui/chart-ticks.ts`); only charts where "the vertical axis is not the data itself" write them |
| `cards` | `title`, `items[{icon, value, unit, caption, points}]`, `total[{label, value, unit}]` | 2026-10-04. **A series of record cards** (writing stats)—the layout comes from two sports-watch "workout records" screenshots the user provided: one record per rounded box (round icon + big number + small text), and the line below the boxes is the **summary**. ⚠️ `icon` only recognizes `round` / `today` / `long` / `doc` / `record`, **unrecognized ones drawn as a stopwatch**; `value` / `unit` / `caption` follow the same rule as `chart` (`value` is **a string**, empty string = em dash); `points` is a **plain numeric array** (same as `chart`), drawn as a 36px-high **narrow curve** with **no ticks**, and not drawn when there are fewer than two points. ⚠️ `total` is **not the sum of the entries** (the intervals overlap), and when `title` is an empty string **no subtitle is drawn** but the summary is still drawn (it is the only number on an empty records screen) |
| `share` | `title`, `subtitle`, `date`, `label`, `value`, `unit`, `points`, `xTicks`, `stats[{k,v,small}]`, `foot`, `file` | 2026-09-27. **A share card** (writing stats). ⚠️ The plugin **only supplies fields** and draws not a single pixel—what is drawn is `ui/share-card.ts` (1080×1350 SVG), and **the same function** then rasterizes it to PNG for saving to disk / putting on the clipboard ("what is drawn is what is saved"). ⚠️ `value` empty → em dash; `date` / `foot` empty → those two places are not drawn (this is what it looks like when the time source is unavailable). ⚠️ `stats` **at most three cells** (the layout is three cells, extras are dropped); `file` is only a **suggested name**, and the rendering layer sanitizes it once more. ⚠️ **Both axes have ticks, but from different sources**: the horizontal axis's `xTicks` is **supplied by the plugin** (only the plugin knows which moment an index corresponds to), while the vertical axis is **inferred by the host itself** (the `纵刻度()` in `share-card.ts` and the panel's `chart-ticks.ts::推纵刻度()` are **two separate copies**, do not expect changing one place to make both correct)—the card's curve is compressed by a power function (`pow(比, 0.42)`), so the ticks land at nonlinear positions, but each one is labeled with the **true value** (like a log axis). ⚠️ It and `chart` are **two separate pieces of code** (the panel scales with the UI, the card is fixed-size), not two call sites of the same thing |
| `unknown` | `raw` | Unrecognized |

#### ⚠️ `frame` is the only place in this repo that "embeds external content into the DOM"

So the opening is made here, and **only this wide**:

- `url` **can only be filled in by the host**. A plugin writing `url` in its own `render` **has no effect**—the host erases it,
and fills it in according to "this plugin's own session" (`lua/api/devserver.rs::填_frame`).
- Checking **once more** here is not to guard against plugins, but because this JSON may also come from elsewhere (hand-edited data,
tests, other frontend entry points in the future): only `http://localhost:…` / `http://127.0.0.1:…` are recognized,
and anything else is treated as "no address".
- In `src-tauri/tauri.conf.json`'s CSP, `frame-src` **lists only these two prefixes**,
Other addresses **are also not recognized by the browser side**—two gates, not one.
- `height` has a clamping range (120–2000); `alive` is supplied by the host.

**`tone`** = `normal` / `muted` / `success` / `warn` / `danger`，
⚠️ **Plus three aliases**: `info` → `normal`, `error` → `danger`, `warning` → `warn`.
The aliases are accepted because the host's notification levels use `info`/`error`/`warning` (`ui.rs::normalise_level`),
and plugin authors easily copy them over—**a `tone = "info"` turning into a silent `normal` cannot be detected**.

**`style`** accepts only `primary` / `danger`; everything else is `normal`.
**`disabled`** accepts only strict `true`.

⚠️ This file also sets one upper limit each, **on the same order of magnitude as the host's three, but each enforces its own**
(the host's gate prevents "a plugin writing bad data"; this gate prevents "data being tampered with"):

| Constant | Value | Relationship to host |
|---|---|---|
| `每块上限` | 200 | Corresponds to `ui.rs::面板节点上限` |
| `文本上限` | **4000** | Corresponds to `ui.rs::面板文本上限` (**20000**)——⚠️ this one is a **fallback**; the host has already truncated once |
| `消息上限` | 20000 | Dedicated to `message` blocks, **aligned with the host**: one message is one complete answer, and 4000 characters would cut it in the middle |

⚠️ **Copy goes through i18n**: the UI strings in this file (the "unknown content block" kind) all go through `t()`——
so it `import { t } from "@/i18n"`. ⚠️ Using the module-level `t` (not `useT()`) is **deliberate**:
everything here is pure functions, and context is unavailable (see the header section of the `i18n/index.ts` file).

---

## `src/ui/share-card.ts` (458 lines)

**The 1080×1350 SVG share card** (added 2026-09-27). Writing stats hands its own data to
the host, and the host draws this shareable image (`docs/07` item 65, third round).

### Division of labor: the plugin says **what**, the host says **how to display it**

The plugin's `kind = "share"` block contains only fields (title, large number, three metric cells, dots, horizontal ticks, suggested filename),
**not a single pixel**; layout, colors, and logo all live here. The reason is the same as `PanelChart`: how to format
and how to lay out is the rendering layer's job; putting it in the plugin would mean every plugin has to copy the brand guidelines again.

### ⭐ Four rules (read here before changing anything)

| # | Rule | Why |
|---|---|---|
| 1 | **Horizontal-axis ticks are supplied by the plugin; vertical-axis ticks are derived here** | Only the plugin knows which moment each point on the curve corresponds to (one point per second for an ECG, one point per commit for git). ⚠️ The vertical axis is compressed by `pow(比, 0.42)`, so ticks land at **non-linear** positions, but each one is labeled with the **true value**—like a logarithmic axis, not deceptive ticks |
| 2 | **With 0 points, draw no axes at all; with exactly 1 point, still draw both axes** | A point needs a frame to be seen as "a single point". What must be avoided is **drawing a fake "constant-speed" straight line** (connecting 0 points); 1 point will not produce a line |
| 3 | **The logo is read from `src-tauri/icons/nota.svg` and then embedded** (see the next section) | External SVG cannot enter canvas (`toBlob` throws), and if the icon changes, the share image would not follow |
| 4 | **`安全文件名()` first keeps only the last path segment, then sanitizes** | Reversing the order writes to a hidden file (`.png`): both `""` and `"..."` sanitize to an empty string |

### ⚠️ The layout is a **port**, not a redesign

The source is the design mockup the user has seen: `plugins/stats/design/分享图-深色.html` / `分享图-浅色.html`
(1080×1350, including the `pow(v/MAX, 0.42)` curve in that HTML). Those coordinates were measured from
that CSS—**when changing the layout, change the design mockup along with it**.

⚠️ **Two things are not in the design mockup at all** (requested by the user on 2026-09-27): **horizontal-axis ticks** and **vertical-axis ticks**.
To make room for the vertical ticks, the left side of the plot area gives up 60px, and the curve height is reduced from 340 to 320 (the row of horizontal-axis labels below needs space).
⚠️ The footer line "Nota · 专心写作" from the design mockup **is not included**:
one sentence can only be in one language, and the `foot` supplied by the plugin ("This round, you wrote 1,284 characters") is translatable.
⚠️ There is also one place that is **not a difference but a revert to the design mockup**: the design mockup added
`text-transform:uppercase` to the subtitle in CSS, but SVG does not recognize that property—so uppercasing must be done by **the rendering layer**
(see below).

⚠️ **As of 2026-09-27, the accent color follows the user's own theme color** (the user's two sentences that day: "The share card color accent should follow
one's own theme" + "You can adjust it a bit; as long as it looks visually good"). The chain is
`当前卡色()` → `styles/accent.ts::界面强调色()` (reads the computed value of `--accent`) →
`卡片主色(强调色, 深底)`: **only lightness is shifted** (HSL's `L`); hue and saturation are never touched——
darkening an orange is necessary; shifting it to another hue would mean "not following"; lower bound `0.20` / upper bound `0.28`
these two numbers are **set according to the two values in the design mockup** (dark `0.246` / light `0.145`; neither needs to change).
⚠️ **The two constants from the design mockup are still here** (dark `#4f82fb`, light `#2f63d8`), but their role has changed: they are
**the fallback when `--accent` cannot be read** (e.g., viewing the page with pure `vite` enabled). ⚠️ They are **not the same value**;
before the visual check on 2026-09-27, both sets here were written as the light one, so the large number and curve on the dark card were one step darker than the design mockup;
`tests/share-card.test.ts` has a group specifically pinning this down. ⚠️ The "follow theme color" rule **replaces** the original
"boundary pending user decision" (`docs/10` §11.2).

⚠️ **The subtitle is uppercased here in rendering** (`卡.subtitle.toUpperCase()`): the design mockup's subtitle relies on
CSS's `text-transform:uppercase`, while SVG's `<text>` **does not accept** `text-transform`
(SVG 1.1 does not have this property); sending it as-is would lose that step. The plugin continues to send the human-readable `Writing Stats`——
when it is actually translated into Chinese in the future, uppercasing is a no-op.

### Dimensions and coordinates (the single source of truth when changing the layout)

Page 1080×1350; plot left 140 / plot right 1000 / plot top 551 / plot bottom 871 / plot inner padding 8 /
footer line 1226 / page margin 80. Vertical tick labels are **right-aligned** at `图左 − 16`, baseline `+7`;
horizontal ticks at `图下 + 34`, horizontal anchor chosen by position as `start` / `middle` / `end`.

⚠️ `纵位置` **rounds to 1 decimal place**: without rounding, the SVG would contain
coordinates like `y="642.7829142074893"` (wasting bytes), and the line and label at the same place could differ by half a pixel.
⚠️ The `y1` in `曲线段` is **no longer `.toFixed(1)`** (the value has already been rounded in `纵位置`).

### Colors: **background** follows the UI's light/dark mode, **accent color** follows the user's theme color

It is a `<img src="data:image/svg+xml,…">` and **inherits no CSS variables**,
so the light and dark background sets are constants here, and `当前卡色()` reads `<html data-ui-mode>` to decide which set to use
(`PanelBody.tsx` uses a `MutationObserver` to watch that attribute; in theory, toggling light/dark with the panel open will also switch it).
⚠️ It is `当前卡色()`, not `useCardPalette()`—**there was once such a name, and it was later merged into this function**;
the old name appears in the docs; the code is authoritative.
⚠️ **The two axes were originally two of three things; do not confuse them**: ① **light/dark** decides which half of **the entire background set** to use (the design mockup has
one light and one dark); ② **accent color** (large number and curve) as of 2026-09-27 **follows the axis the user has chosen**
(`styles/accent.ts::卡片主色`, only lightness is shifted), see the section above; ③ the two constant sets themselves
(`#4f82fb` / `#2f63d8`) **are only fallbacks when `--accent` cannot be read**.

### It is **the same function** as rasterization

The one in the preview, the PNG saved to disk, and the one put on the clipboard are all output from this single `分享图SVG(spec, 色)`
(image → `<img>` → canvas → `toBlob` → `toDataURL` / `btoa` → IPC).
"What you see is what gets saved" is **guaranteed by structure**, not by someone checking that two places are drawn the same.

---

## `src/ui/nota-mark.ts` (99 lines)

**Embedding Nota's logo into someone else's SVG** (added 2026-09-27).

### Why "read it in and embed" rather than "draw it again from scratch"

The icon's hand-written source exists in only one copy (`src-tauri/icons/nota.svg`). To use it on the share image, it has to get into
**the same SVG**—the `<img src="…">` route has two pitfalls: **an externally linked SVG can't go into canvas**
(drawing it taints the canvas and `toBlob` throws outright), and even if it didn't taint, the icon is a separate file,
so future changes to it wouldn't propagate to the share image. So we go through Vite's `?raw` to **read it in as a string**: strip the XML
declaration, comments, and outer tag, then splice it into a `<svg x= y= width= height= viewBox=…>` fragment.
**To change the icon, you only change that one `.svg`**.

### ⚠️ Two instances on the same image: ids must carry a prefix

The three gradients in the icon (`tile` / `sheet` / `fold`) are **referenced by id**, and a share image needs to hold
**two** icons (one at the top, one in the footer). For ids with the same name in the same document, the browser **only honors the first**
—the two icons happen to look identical, so it isn't visible in the output, but that's luck, not design.

⚠️ Only change the ids and `url(#…)`; leave every other byte untouched: geometry, colors, and gradient direction should not be dictated by this file.
⚠️ The coordinate system is **1254×1254** (measured against the original image's pixels), not the usual 1024—don't "casually round it to an integer".

### ⚠️ That clip box

The icon itself draws "a rounded backing plate + padding all around" (the backing plate occupies only 74% of the canvas). Embedded directly onto a dark card it becomes
a **white square**—the padding ring is white. So we wrap it in a `<clipPath>`, and the clip box **is taken from the backing plate's
rounded rectangle**.

⚠️ The backing plate's numbers are **a copied set** (`rect x=167 y=155 width=920 height=948 rx=250`).
This is a deliberate trade-off: if the icon's geometry changes, the clip box here will be misaligned—and the symptom of misalignment is "the icon is missing a corner",
which is visible at a glance and won't fail silently.

---

## `src/ui/chart-ticks.ts` (118 lines)

**Tick marks on the chart**: which levels to place on each axis and what text to write for each (added 2026-09-27, user:
"Also the horizontal and vertical axis ticks need to be labeled, right now there are none"). Before that, that curve block had only a line and a layer of
fill—**you could see "fluctuation" but couldn't read "how fast"**: a peak of 12 or 120 looked identical on the chart.

### ⚠️ The two axes have different responsibilities, and this is deliberate

| Axis | Who decides | Why |
|---|---|---|
| **Vertical** (value) | **Derived here** (take this segment's max/mid/min) | The curve's vertical axis is normalized by `points` itself; the upper and lower bounds **only the data knows**, and having the plugin report them again would just add another place that can disagree |
| **Horizontal** (time) | **Given by the plugin** (`x_ticks`) | The horizontal axis is an **index**, and only the plugin knows which moment an index corresponds to (one point per second for an ECG, one point per commit for a git graph) |

⚠️ So "no horizontal axis ticks" is a **normal state** when the plugin hasn't written `x_ticks`, not a breakage: forcing out a row of
0, 1, 2 would only make people think those are meaningful numbers.

### ⚠️ The ticks on the share card are **an instrument's scale** (2026-09-27, user-specified)

The user's exact words: "I want those ticks to look like an instrument scale" + "if it's a full day, then use one hour as the
unit for the horizontal axis scale" + "for hours, use a slightly larger font to label which hour it is". The three sentences become three fields:

| Field | Who provides it | How it's drawn here |
|---|---|---|
| `x_ticks` | Plugin | Major ticks: one vertical line + one line of text (position is `at`, 0~1) |
| `x_ticks[i].大单位` | Plugin | **Only `=== true` is recognized**: this level's font size goes from 24 to 30 (color unchanged, still the weak color). ⚠️ Any other value (`1`, `"true"`) is treated as not given—**one fewer large label is easier to debug than one extra** |
| `x_minor` | Plugin | How many small subdivisions to cut between two major ticks (**lines only, no text**): clamped to 0~10 after `Math.floor` |

⚠️ **Why "large units" don't let the plugin specify the font size**: font size is layout, and layout lives here (the card is fixed at 1080×1350);
the plugin only knows an upper bound even for "how many levels are on this card". It reports **semantics** ("this level is a whole hour"), and here we decide **how big**
—the same division of labor as "the host doesn't understand Markdown".

⚠️ `x_minor` is "density", not "a number": with no small subdivisions, the space between two levels is blank, and you can't tell how close the two levels are
(whether a level is 5 minutes or 50 minutes looks the same on the chart). How much one cell represents **only the plugin knows**, so the cell count is given by the plugin;
how long and how thick the lines are belongs here (the `细格` segment inside `曲线段`).

⚠️ **The share card version's upper limit differs from the chart version's**: `读刻度(raw, 上限)` defaults to 8 levels (the panel's
`chart` block uses the default), while the share card passes **13**—the card is much wider, and 8 levels would look empty. Both places share the same function,
so that upper limit is a parameter, not a constant.

### Positions use a **0~1 ratio**, not pixels

The panel width changes (260px column / `wide` panel / review spread into the editor area), and the canvas scales along with it
(`preserveAspectRatio="none"`). Placing ticks by ratio, then multiplying by the actual width and height in the render layer, means scaling doesn't require changing
a single number here. ⚠️ The panel side **cannot use SVG `<text>`**: that `preserveAspectRatio` would stretch the text
out of shape along with it, so ticks can only be an **HTML overlay stacked on top**—this is a panel-specific constraint.

### Three fault-tolerance rules (all "drop the bad item, don't error")

Bad items are dropped **but not backfilled** (backfilling a level amounts to inventing a position for the plugin, which is harder to spot than a missing level) ·
`at` is clamped to 0~1 (out-of-range ticks are invisible, and "not written" is easier to debug than "wrote an out-of-range number") ·
at most **8** levels, at most **12** characters per level (to prevent "the plugin stuffing a whole sentence into a tick").

### ⚠️ `格式化数` has an old **factor-of-ten** bug (read this section before changing it)

In the rule "set decimal places by magnitude, strip trailing zeros", the strip-trailing-zeros step **only holds for the fractional part**:
when three or more digits keep no decimals (`toFixed(0)`), that regex `\.?0+$` strips **trailing zeros from the integer part**—
`(109.5).toFixed(0)` is `"110"`, and stripping trailing zeros makes it `"11"`. 👉 **The symptom isn't "ugly text", it's that the number on the tick is
off by a factor of ten**: a line labeled 11 is actually at 110, while the chart is still that chart and **nobody would suspect the ticks**.
Discovered on 2026-09-27 when opening a window to look at the share image's vertical axis (that segment's data happened to be "peak 200, trough 19" ⇒ midline 109.5),
and now `tests/chart-ticks.test.ts` has a set of four tests pinning it down (109.5 / 100.04 / 1000.2 / the negative side).
⚠️ It's a pitfall in the **default parameters**: `推纵刻度` and the card's `纵刻度` **both go through this one function**,
so if this function is wrong, the panel and the card will be wrong **at the same time**, in exactly the same way.

### Relationship with `share-card.ts`: **share two functions, not the derivation**

`share-card.ts` imports `格式化数` and the `刻度` type from here ("writing a number as the few characters on a tick"
should have only one copy of the rule), but **the vertical tick derivation is written separately on each side**—the card's curve is compressed by `pow(比, 0.42)`,
so ticks land at nonlinear positions, and `推纵刻度`'s evenly spaced levels don't hold on the card.

⚠️ Both sides have the **same degraded shape**: when max = min, **only one level is given** (`推纵刻度` placed at the midline, the card placed at
`纵位置`, see below). Giving two levels the same number would make people think there's some difference between top and bottom.

⚠️ **The single-point level isn't in the exact middle; this is computed, not misaligned**: on the card side, when `跨 = 大 − 小 = 0`
`比` takes `0.5`, then goes through `pow(0.5, 0.42) ≈ 0.747` once more, so the point and that level's label land together in the plot area
at **74.7% from the top** (y ≈ 636 on a 1080×1350 card). Measured on 2026-09-27 by opening a window (§5.32):
the point and the label **coincide**, i.e. "the tick and the data use the same mapping", which is correct; **it's just that this single point looks
a bit low**. ⚠️ A single point has no criterion for "how high it should be" anyway (`跨 = 0`), so whether to special-case it to the midline
**is an aesthetic decision**, recorded as item 65 in `docs/07` pending a decision—don't change it silently.

---

## `src/ui/heatmap.ts` (256 lines)

**Heatmap of long-term records** (added 2026-09-27). The user's exact words: "Add a feature, something like a Contribution
Graph heatmap, to record long-term data. Only record typed character counts"—so it's **one cell per day** small squares,
weeks arranged horizontally, days of the week vertically, and the shade of a cell indicates how many characters were typed that day.

### ⚠️ It **only computes cell positions, it doesn't draw**

Same division of labor as `ui/chart-ticks.ts`: **the plugin says the data, here says the layout, `PanelBody.tsx` draws**.
The heatmap has no numbers and no coordinates, so a cell being off by one has **no visible symptom**—drawing September 3rd's
1200 characters into September 2nd's cell leaves the chart looking the same, except **every day you read off it is wrong**.
Pulling "which cell is which day" out of React is precisely so this can be tested on its own
(`tests/heatmap.test.ts`, 20 tests; ⚠️ that one needs `--alias:@=./src`, because it has to ask "what language is the UI
speaking").

### Three conventions

| Convention | Why |
|---|---|
| **One column = one week, starting Monday** | That's how the Contribution Graph shape comes about; starting from Sunday or Monday **shifts every week differently**, so users looking at their habits by week would be misaligned |
| **The last column ends at the "as of" day, with blanks below** | Today is only Wednesday, and the next four cells haven't arrived yet—drawing them as "0 characters" is **inventing data for the user** ("didn't write" and "hasn't arrived yet" are two different things) |
| **Missing days count as 0, not as "none"** | The heatmap answers "have I been diligent lately", and **blank cells are half the answer** (two weeks without writing should show as a patch of light color) |

⚠️ It **doesn't know "today"**: the right end is determined by the plugin-provided `止` (same "plugin says the data" division of labor, so tests don't have to
race the system clock). ⚠️ The column count is clamped to **8~53** (too few and you can't see habits, too many and it won't fit on one screen).
⚠️ Records go through **a single string** (the host's `面板节点上限` = 200; the plugin **cannot send one item per day**,
the format and parsing are both in `读热力记录`). ⚠️ Month labels (`9月` / `Sep`) go through `Intl`, with the language taken from the global
copy—**don't hardcode "month"**, this chart is meant to be shared.

---

## `src/styles/heatmap.css` (83 lines)

**The skin for the heatmap block** (added 2026-09-27). ⚠️ **Split into a separate file because `dock.css` was 971 lines at the time,
up against the 1000-line hard limit** (same reason as the `share.css` / `marks.css` splits).

⚠️ **Column width is elastic** (`flex: 1`): the panel column can be dragged from 260px to `wide`, and with hardcoded pixels
the whole chart would shrink into the top-left corner after widening. ⚠️ **Cell shading goes through `color-mix` blended with transparency, not five hardcoded colors**—
same as `dock.css`'s `.pg-row.is-picked` rule: blending with transparency is the only way not to be eaten by the "background shade" two sets
(the UI has 7 themes × 2 light/dark modes).

---

## `src/styles/share.css` (61 lines)

**The skin for the share image panel block** (added 2026-09-27): `.panel-share` / `.panel-share-img` /
`.panel-share-actions` / `.panel-share-note`. ⚠️ **Split into a separate file because `dock.css` was
961 lines at the time, hugging the hard limit** (same as the `marks.css` split).

⚠️ **The card's own color scheme is not here**—that SVG is stuffed into `<img>` and **inherits no CSS variables**,
so the color scheme is determined by `PanelBody`'s `useCardPalette()` reading `<html data-ui-mode>` (the user requested
"the share card follows the theme color"). ⚠️ It must load **after** `dock.css` (borrowing `.panel-btn` from there).

---

## `src/ui/pluginMenus.ts` (104 lines)

**Plugin menu → the "Plugins" column in the menu bar.**

### Why **synthesize** a column instead of inserting into existing columns

`register_menu` accepts a `menu` field (`file` / `format` / `plugins`…),
but **currently only `plugins` is recognized**. Once you insert two third-party entries into "File", users
can no longer tell which items are Nota's own and which were stuffed in by plugins—when something goes wrong they won't even know "who to go to".
A separate column makes this explicit.

⚠️ Entries declaring other `menu` values are **not silently dropped**: they still appear in this column, with the label suffixed
"(wants to attach to the "X" column, not yet supported)", and they are **grayed out**—the criterion is "does `App.tsx`'s `menuHandlers`
contain its id" (if not, gray). If silently dropped, the plugin author would see "the registered menu item is gone",
with no clue anywhere in the UI.

### The id is **synthesized**, following `resolvePick`'s old path

| Prefix | Used for |
|---|---|
| `__plugin:` | Recognized ones (`menu === "plugins"`), `__plugin:<插件 id>:<命令名>` |
| `__plugin-unplaced:` | Ones with nowhere to go: `__plugin-unplaced:<插件>:<menu>:<命令>` |

⚠️ The two prefixes are **deliberately different**: if the same plugin's same command is declared with both `menu` values
(legal—deduplication looks at the label), using the same id would be a duplicate React key,
and also two conflicting entries in `disabledCommands`'s set. Adding this segment means they can never collide.

⚠️ The recognized ones **look like a command id, and that's the point**: clicking them goes through the existing chain
(`resolvePick` → `menuHandlers[id]`), **no separate branch is opened for plugins**.
One fewer branch means one fewer place where "plugin items behave differently from normal items".

⚠️ Plugin ids never contain `:` (the manifest validation's allowed set is alphanumerics and `.` `-` `_`),
so "the first colon" is the end of the plugin id. But **there's no need to split it back here**—the handler is a closure,
and it already knows which plugin it is.

### Two exports

| Function | Behavior |
|---|---|
| `插件菜单栏(items)` | Synthesizes that column. **Returns `null` when there are no plugin menu items at all**—an empty "Plugins" column shouldn't appear then. When there are no "nowhere to go" items, **no separator is placed** (a column with only a separator looks broken) |
| `带插件栏(menus, items)` | Inserted **before "About"**—the last column is "about this app", which by convention stays at the end. If "About" isn't found (its id was changed in `commands.ts`), it's appended at the end, **not silently dropped**: a whole menu column vanishing is much harder to diagnose than a wrong position |

⚠️ The caller **must** wrap it in `useMemo`: the return value is a new array every time, and downstream it feeds three
`useMemo`／`useEffect` (the table at the top of `ui/useMenus.ts`), the last of which will
**re-derive the native menu on every render** (one IPC + one rebuild). This is done at
`usePlugins.ts::menus`.

---

## `src/ui/plugin-prompt.ts` (71 lines)

**The "ask first after clicking" step. Shared by the plugin panel's buttons and the plugin's menu items.**

### Why it deserves its own file

Both paths have to do the same thing: take the plugin-declared `prompt`, pop up the host's input box, and stuff the user-entered value into `args`.
There is a rule here that is **easy to get wrong, and when wrong it does not report an error** — **when the user cancels, perform no action**,
and never let it degrade into "sending an empty string as the argument" (git would receive an empty commit message; the AI side would send the empty string as a question to the web).

A rule written twice will drift: one side gets changed, the other does not. So it is collected here in one place, and both paths call it.
(Same approach as the one used for `commands.ts::resolvePick` and `commands.ts::themeEntries`:
**the criterion exists in only one place**.)

### Return shape of `问参数(o)`

```ts
async function 问参数(o: 问参数入参): Promise<{ args: unknown } | null>
```

| Return | Meaning |
|---|---|
| `{ args }` | It can be sent |
| `null` | **The user canceled; the caller performs no action** |

⚠️ Wrap it in an object instead of returning `args` directly: `args` itself can be `undefined`
("this command has no arguments" is legal), and **without the wrapper, "canceled" and "no arguments" cannot be distinguished**.

⚠️ When `prompt` is `null`, **return `args` as-is directly**, without showing a dialog.

### The panel **has no input controls of its own**

The panel's content is a "read-only JSON" (see `ui/panel-nodes.ts`), containing no control state at all.
For input, borrow the host's `PromptDialog` (the same one used by "Format → Hyperlink"),
so "whether input is possible in the panel" **does not introduce a second implementation**.

⚠️ The value the user fills in is **merged with `args` written by the plugin itself, and on a name collision the user's value wins** — they are here to change that key.
⚠️ When `args` is not an object (array, string, `undefined`), **treat it as absent** and do not force anything into it:
the resulting `args` shape would be one the plugin did not agree on.

⚠️ The dialog title defaults to `prompt.label`; the button path passes the button's text ("Commit…"),
so in the box it is "title = Commit…, field = commit message"; the menu path has no "button text" to pass,
so the title and the field are the same phrase.

---

## `src/ui/usePlugins.ts` (809 lines)

**The entire plugin block in the UI**: the installed list, declared panels, declared menu items,
and "running a plugin command" itself. (Moved out of `App.tsx` on 2026-09-24, for the same reason as
the two previous moves `useMenus.ts` / `useDialogs.ts`: this block **has nothing to do with the shell skeleton**.)

### ⚠️ All three rely on **pull**, not on events (BUG-13)

`list` / `panels` / `menus` are all **state**: registration happens when the plugin loads (`setup()`),
earlier than the frontend mounts, so waiting for events is guaranteed to miss them, and to miss them quietly. The paradigm is **declaration is state → pull; occurrence is event → push**.

⚠️ The panel's **content** is the exception among exceptions (it has a "changed" event), but that matter is handled by
`PluginDock.tsx` itself — **this layer is only responsible for the list**.

⚠️ Pull all three **together** (`Promise.all`) — they answer the same question ("what is installed now"),
and splitting them into three calls only multiplies intermediate states such as "the plugin list was read but the menu has not arrived yet".
⚠️ On failure it **must not block anything else** (settings, workspace, theme proceed as usual), but it also **must not stay silent**:
an entire column is missing from the UI, so the user needs to know why ⇒ one toast.

### Return value

| Field | Purpose |
|---|---|
| `plugins` / `panels` | Passed to `Home` and `PluginDock` |
| `信任` | Those keys in the trust store. ⚠️ **Must be visible to the user**: trust is judged by **fingerprint**, and a fingerprint is only meaningful if "checked against the copy the author published" |
| `menus` | `MENUS` + the plugin column. ⚠️ The identity is **stable** (`useMemo`), and downstream it drives the effect that "re-pushes the native menu on every render". ⚠️ The dependency is `[菜单项们, 语]` — **the language is in there too** (added 2026-09-26): the plugin column's suffix sentence "want to attach to another column" is **translated right here**, and if the language changes without recomputation it stays in the old language. See the same reason in the effect that pushes the native menu in `useMenus.ts` |
| `handlers` | Plugin menu item → implementation, keyed by a synthesized id. **Merged directly into `menuHandlers` of `App.tsx`**, so the criterion for "grayed out or not" is **the same one** for plugin items and ordinary items |
| `调` | Run a plugin command |
| `动作` | Those buttons on the "Plugins" page (install / uninstall / enable-disable / trust + `忙`). ⚠️ **Actions are implemented here and drawn in `PluginDock`** — that column is a pure presentational component, and install/uninstall needing a file dialog, a confirmation, and a toast should not be stuffed into it |
| `review` / `收预览` | Which block is **currently** laid out in the editor area (added 2026-09-25), and collapsing it. ⚠️ `review` is **pulled** (pulled once after mount + pulled again when `events.pluginReview` arrives), and `App.tsx` uses it to decide whether the main area draws the body or the preview |

⚠️ `handlers` **only builds handlers for "the column it recognizes"** — entries where `menu` wrote some other value have no implementation,
so they automatically gray out by the same criterion. This **must be consistent** with "still list them" in `ui/pluginMenus.ts`:
listing entries there but not wiring them here, with either side missing, turns into "looks clickable, but clicking does nothing".

⚠️ `调` **tells the user about the error instead of throwing it outward**: the callers (`void 点按钮(b)` of `PanelBody`,
the menu's `() => void 调(...)`) are all "click and run" situations, and throwing outward means an **unhandled Promise**,
whose symptom is one red line in the console and **nothing at all in the UI**. The toast carries the plugin id and command name —
once there are many plugins, "which one failed to run" is exactly what the user wants to see.

---

## `src/ui/Home.tsx` (70 lines)

The home page (the screen shown when no document is open).

File header: the layout has two areas: on the left the logo + three big actions, on the right a column of plugin status.
**No "recent files" list** — that would first require implementing recent-file storage (`docs/07` item 9),
and rather than drawing an empty list as a placeholder, it is better not to draw it yet.

### `export function Home({ plugins, onNew, onOpen, onOpenFolder }: Props)`

props：`{plugins: PluginInfo[], onNew: () => void, onOpen: () => void, onOpenFolder: () => void}`。

Internally it computes only one thing: `const failed = plugins.filter((p) => p.state === "failed")`.

Rendering:

| Area | Content |
|---|---|
| `home-main` | `h1` brand name, `home-lead` one-liner, `home-actions` three buttons (New Document / Open File / Open Folder), each button with a one-line hint (`Ctrl+N` / `Ctrl+O` / "treat an entire directory as the workspace") |
| `home-side` | `h2` "Plugins" + plugin list (name + status text), or "No plugins found." |
| Bottom conditional block | When `failed.length > 0`, show "N plugins failed to load; see the 'Plugins' column on the right for details." (⚠️ changed 2026-09-22 from "left … page" to "right … column", because the plugins page moved to `PluginDock`) |

The status text is **translated on the frontend**: `loaded → 已加载`, `disabled → 已禁用`, everything else → `失败`.
(The plugin column in `PluginDock` shows the raw `p.state`; the two places are inconsistent, but both are intentional —
the home page is for people to look at, the sidebar is the detail.)

The comment spells out why this warning block is needed: **plugin load failures must be conspicuous**. The symptom of silent failure is "this plugin is installed, why
does nothing happen", and the user will suspect they installed it wrong rather than come look here.

---

## `src/ui/StatusBar.tsx` (464 lines)

The status bar. **Completely redone on 2026-09-30 following Typora** (the user's exact words: "Modify the bottom bar logic. This is Typora.
The circle on the left shows/hides the sidebar; the second one toggles code / WYSIWYG mode. On the right a minimalist
token-count display area"; the same evening the user came back with five screenshots saying "modify the bottom bar logic again").

- **Left hand**: two toggles — sidebar open/close (closed = hollow circle `nota-sidebar-toggle-symbolic`,
open = left-pointing chevron `nota-sidebar-collapse-symbolic`) and source ↔ WYSIWYG (`</>`, lit in source mode).
- **Right hand**: **one number** — that cell normally shows only one statistic (Figure 1 is `0 词`),
and **only when the pointer enters this bar** are two buttons added on either side of it (Figure 2: `A✓  0 词  ⌄`):
`A✓` opens the "Select Spell Check Language" menu, `⌄` opens the "Word Count" menu (Figure 4's four items each with their current value,
and clicking an item swaps that cell to it). Hover only reveals, it does not draw another appearance; the criterion is on
`.status-aux` of `styles/tabs-status.css`.
- The forced-focus balance cell (`ui/FocusMeter.tsx`, **only appears while running**).

⚠️ **Removed displays** (the user answered "delete all the rest"): file path, `● 已修改`, mode name, `严格`,
character count, line count, "about N minutes" — **not a single number was lost**, each just has its own landing spot: `● 已修改` went into the window title
(`ui/useWindowTitle.ts`), the path already had a copy in both the tab and the title, and all four numbers are in
the "Word Count" menu.

⚠️ **It stores no state itself** (the "no third truth" passage in the file header): sidebar open/close lives in `sidebarOpen` of `App.tsx`,
the mode lives in `useState` of `ui/useFileKindMode.ts` (before 2026-10-07 it was
`settings.view_mode`), which statistic is displayed lives in `appearance.status_metric`,
the spell-check toggle lives in `editor.spellcheck`, **the spell-check language lives in `editor.spellcheck_lang`** (added 2026-10-10;
the status bar only uses it **to word the first item accurately**, without affecting the toggle semantics of those two items),
and here it only draws the shape and hands the clicks out as-is.
All read/write wiring is in `ui/useStatusBar.ts` (it is called once in `App.tsx`,
and `{...状态栏接线}` spreads it in).

### props

| prop | Type | Purpose |
|---|---|---|
| `doc` | `Document \| null` | `null` → renders only the two buttons + the forced-focus cell (**BUG-45**, see below), **does not draw the statistics group** |
| `mode` | `ViewMode` | Current edit mode (determines whether the source one is lit) |
| `sidebarOpen` | `boolean` | Determines whether the sidebar one draws a hollow circle or a chevron |
| `focus` | `FocusState \| null` | The forced-focus balance. ⚠️ **Do not subscribe here** — the subscription is done at the `App.tsx` layer (the menu item needs it too), and subscribing again here would mean two listeners for the same event |
| `readingSpeed` | `number` | The divisor for "about N minutes" (`appearance.reading_speed`), the same cell as on the settings page |
| `metric` | `StatusMetric` | **Which statistic that cell normally displays** (`appearance.status_metric`) |
| `spellcheck` | `boolean \| null` | Current value of the spell-check toggle. `null` = settings have not been read back yet, both menu items are gray |
| `拼写语言` | `string \| null` | `editor.spellcheck_lang`. **Empty string = follow the system** (a meaningful setting), `null` = settings have not been read back yet. ⚠️ **Only used to word the first item** (with `zh_CN` configured, it can no longer say "auto-detect language"), and the menu **does not include a language list** — language selection is on the settings page |
| `onPickMetric` / `onSetSpellcheck` / `onToggleSidebar` / `onToggleSource` | Callbacks | Write-back for the four toggles, **all implemented in `ui/useStatusBar.ts`** |

### Those two sets of text

`const counts = useMemo(() => countText(doc?.text ?? ""), [doc?.text])` yields four numbers,
and `四个: Record<StatusMetric, string>` **translates them** and stores them (the text keys of the four items are
`{0} words` / `{0} characters` / `{0} lines` / `{0} minutes`, and `菜单次序` is
`["minutes", "lines", "words", "characters"]`, i.e. the arrangement of Figure 4).

⚠️⚠️ **Why "translate and store" rather than "store keys and translate on use"**: `tools/i18n-check.sh` scans
**string literals** in the code. Collect the four keys into a table and use `t(表[m], 数)` at use time, and those four lines
**disappear from the checker's eyes** — the corresponding four rows in the Chinese table would be judged as dead keys and the whole gate would FAIL. **This was actually hit once in testing**.
The third group of `tests/status-metric.test.ts` has a dedicated check pinning this down.

### The `doc === null` branch

⚠️ **It must also draw `focus`** (**BUG-45**, fixed 2026-09-27): that branch originally `return`'d a
bar with only "Ready", so **with forced focus on while the home page is open, not a single character of the balance was visible** — and `ui/FocusMeter.tsx`
says at the top "if the balance cannot be seen, this feature does not hold up", while that menu item is **clickable at any time**. The criterion is
"**this cell is about 'what account the app is keeping for you', not 'how many words this document has'**": so it appears with
`focus.running` and **does not disappear with `doc`**. The two buttons are drawn as well (the sidebar toggle is useful on the home page).
The words "Ready" were removed on 2026-09-30.

### That little menu

`MenuPopup` (see above) is reused, with a self-built zero-height `.status-menu-anchor` as the anchor (`styles/tabs-status.css`).
⚠️ **It pops upward**: this bar hugs the bottom edge of the window, and popping downward like the menu bar does would pop outside the window —
the anchor measures the **top edge of the bottom bar**, and only when `bottom: calc(100% + 5px)` of `.menu-popup` comes out is it "above this bar".

⚠️ **The "Select Spell Check Language" menu has only two items** (`自动检测语言` = on / `不使用拼写检查` = off):
the user's Figure 3 is a very long language list, and this **little menu** still does not do it — **the language cell is in "Settings →
Editor → Spell Check"** (added 2026-10-10, can pick a dozen-plus + custom tags); for the reason and approach see
the file headers of `commands/webview.rs` and `ui/useSpellcheck.ts`.
⚠️ **What changed on 2026-10-10 is only the wording**: when a specific language is configured, that item no longer says "auto-detect language" (that would be a lie),
but something like `语言：zh_CN`; the semantics of the on/off settings are unchanged word for word, and the two items remain mutually exclusive.
⚠️ This gap is the same matter as the axis "whether to ship our own spell-check engine", and is still waiting for the user to decide.

⚠️ The word count comes from `doc.text`, i.e. the **backend mirror** (300ms lag). When typing fast, the number in the status bar will be
slightly less than on screen.

---

## `src/ui/useStatusBar.ts` (133 lines)

**The wiring for that pile of status bar props** (moved out of `App.tsx` on the evening of 2026-09-30). That was not because it "looked off":
after adding those two buttons, `App.tsx` reached **1003 lines**, crossing the 1000-line hard limit of `tools/doc-sync-check.sh`;
and this block **happens to be one complete responsibility** — it answers the same question throughout:
**"for each of these toggles in the UI, which cell in settings does it read and write"**.

⚠️ **It has not a single `useState`**. Every returned item is computed on the fly from `settings` / `viewMode` /
`sidebarOpen` above — this is exactly how `StatusBar.tsx`'s "no third truth" rule lands at this layer.
⚠️ If someone ever adds a `useState` here to "remember which one was selected last", that rule is broken: the symptom is
"selected in the menu, the checkmark moved, and after reopening it reverts" (or the reverse: the UI shows the new value, the settings file has the old one).

⚠️ Both write-back patches **spread that table first**: `updateSettings` only does a **top-level** shallow merge,
and `{ appearance: { status_metric } }` would wipe out the other dozen-plus cells in `appearance`
(the same pit is marked in `ui/useChromeVisibility.ts`). Each of the two checks for emptiness separately **rather than using a `!` assertion**:
clicking at the instant settings have not been read back, the symptom of an assertion is an immediate crash.

⚠️ The return type is `ComponentProps<typeof StatusBar>` — **not a hand-copied props type**.
A hand-copied one will sooner or later diverge from the component, and the symptom of divergence is that `tsc` **reports no error** here (one more or one fewer, it
cannot tell, each side is self-consistent), showing up only at runtime as some toggle doing nothing when clicked. Written as "take it from the component",
adding a required prop to `StatusBar` **turns red right here**.

---

## `src/ui/Toasts.tsx` (42 lines)

The temporary notification in the bottom-right corner.

File header: **Draw it yourself instead of using `window.alert`**—alert will **block the entire WebView**,
and if an alert pops up while you're halfway through typing in the editor, the IME composition state gets interrupted.

### `export interface Toast`

```ts
export interface Toast {
  id: string;
  message: string;
  level: "info" | "warn" | "error" | "success";
}
```

### `export function Toasts({ items, onDismiss }: Props)`

`Props = {items: Toast[], onDismiss: (id: string) => void}`。

When `items.length === 0`, return `null` (do not render the container). Otherwise a
`<div className="toasts" role="status" aria-live="polite">`, each item
`div.toast.toast-{level}` (message + a `×` button that calls `onDismiss(t.id)`).

⚠️ `role="status"` + `aria-live="polite"` let screen readers announce it—this is another reason it draws its own.

⚠️ The auto-dismiss timer **lives in `App.tsx`'s `toast()`** (`window.setTimeout`),
not in this component. So this component is purely presentational, with no side effects and no state.

⚠️ An earlier version of this line said "inconsistent with the `window.confirm` in `App.tsx::closeDoc`"—**both of those sentences are outdated**: `closeDoc` was long ago moved to `ui/useDocuments.ts`, and it uses a **self-drawn** tri-state checkbox (a blocking native dialog would interrupt the IME composition state; `docs/04` records the reason).

---

## `src/ui/ErrorBoundary.tsx` (87 lines)

Global error fallback. Does two things:

1. React throws during render → show a readable error screen instead of a white screen;
2. Uncaught Promise rejections / global errors → log to the console (after packaging it still goes to the journal,
so the user can retrieve it via `journalctl`).

### `class ErrorBoundary extends Component<Props, State>`

```ts
interface Props { children: ReactNode; }
interface State { error: Error | null; info: ErrorInfo | null; }
```

| Member | Behavior |
|---|---|
| `state` | Initial value `{ error: null, info: null }` |
| `static getDerivedStateFromError(error: Error): Partial<State>` | Returns `{ error }` (this is the static method React requires, called when a render-time throw occurs) |
| `componentDidCatch(error: Error, info: ErrorInfo)` | `console.error("[nota] 渲染出错：", error, info.componentStack)`, then `setState({ info })` |
| `render()` | If `error` is `null` → render children directly (**zero overhead on the normal path**). Otherwise render a screen: `h1 界面出了点问题` + a line of explanation + the error message and component stack in `<pre>` + two actions, "Try to continue" and "Quit Nota". The latter directly calls the backend quit command and does not rely on the already-broken React subtree to pop up a save confirmation |

⚠️ The sentence "the content you're editing is still stored in the backend, nothing is lost" is **based on the mirror's debounce delay**:
on a real crash, keystrokes within the last 300ms **may** not yet have been pushed to the backend. This is a well-intentioned but not entirely accurate reassurance;
know this when changing the copy.

⚠️ "Try to continue" only clears `error` and **does not rebuild the subtree's state**—if the error is deterministic,
the next render will crash again.

⚠️ The boundary only catches **render-time** errors. Errors thrown in event handlers, or thrown after `await`, will not reach here
(which is why there's the `installErrorHooks` below).

### `export function installErrorHooks()`

```ts
export function installErrorHooks() {
  window.addEventListener("unhandledrejection", (e) => {
    console.error("[nota] 未处理的 Promise 拒绝：", e.reason);
  });
  window.addEventListener("error", (e) => {
    console.error("[nota] 全局错误：", e.error ?? e.message);
  });
}
```

`main.tsx` is called once at startup. ⚠️ **Both hooks only `console.error`, giving the user no indication whatsoever**—
the packaged app has no devtools, so the user can't see it and can only retrieve it via `journalctl`.
(The `e.error ?? e.message` fallback exists because `error` in the `error` event may, in cases such as cross-origin scripts, be
`undefined`。）

---

## `src/ui/settings/` (two files + `panes/` directory)

**Preferences. This is the only switching entry point for the three UI axes (style / light-dark / theme color)**—⚠️ **the theme color
is also on this page** (the "Appearance" page, 2026-09-26); don't assume it's in the menu like the document theme;
**the document theme axis is in the menu bar's "Theme"** (see `MenuBar.tsx`), and is not within this page's editing scope.

| File | What it manages |
|---|---|
| `SettingsDialog.tsx` | Shell: overlay + left column (search / eleven pages / "Done") + right column + `Esc` and click-overlay-to-close. The order of the eleven pages is in `ORDER`, icons in `SECTIONS`, names in `页名` |
| `primitives.tsx` | Rows, groups, the various controls, search context (`QueryProvider` / `useQuery` / `hits()`). ⚠️ Icons are not here—since 2026-09-24 they all come from `ui/Icon.tsx` |
| `panes/` | The eleven pages' content, one file per page (split out from the single file `panes.tsx` on 2026-09-24): `FilesPane` / `EditorPane` / `ImagePane` / `MarkdownPane` / `ExportPane` / `AppearancePane` / `DocThemePane` / `ShortcutsPane` / `GeneralPane` / `FocusPane`; plus `ImageUploadGroup.tsx` (**not a page**, but a group within the "Image" page) and `props.ts` (the `PaneProps` and `paneWriter` shared by the ten pages). ⚠️ The `VIEW_MODES` / `LINE_ENDINGS` two tables in `EditorPane.tsx` (the settings page) were on 2026-09-26 **moved from module level into the component body** and `t(...)` item by item—while at module level, those dropdown items were still in Chinese under the English UI (at module-level evaluation the language isn't decided yet, and nothing would notify it to redraw); `LF（\n）` / `CRLF（\r\n）` these two labels therefore also became **keys**. ⚠️ **The `VIEW_MODES` table was deleted on 2026-10-07** (the "Edit mode" dropdown was deleted along with "mode no longer persisted"; `LINE_ENDINGS` remains) |
| `panes/ShortcutsPane.tsx` | Keyboard shortcut overview (read-only) |

### Layout: copied from VMark's preferences panel

The user's request on 2026-09-23: "Make that preferences list layout the same as Vmark."
The reference source is alongside at `../vmark-ref/src/pages/settings/` (ISC, see `docs/10` §11.3).
**What's copied is the structure**—a left column of sectioned lists + a right column of "label on left, control on right" rows, not the pixels:

```text
┌──────────────┬────────────────────────────────────┐
│ [搜索设置…]  │  外观                              │
│ ▸ 文件       │  界面风格            [下拉 ▾]      │
│   编辑器     │  明暗               [浅][深]       │
│   图像       │  跟随系统偏好          ( ●—)       │
│   Markdown   │                                    │
│   导出       │  界面              ──●────  15px    │
│   外观       │                                    │
│   文档主题   │                                    │
│   快捷键     │                                    │
│   通用       │                                    │
│ [ 完成 ]     │                                    │
└──────────────┴────────────────────────────────────┘
```

| Section | Rows | Which setting it lands in |
|---|---|---|
| **File** | Startup options / outline / extensions / auto-save when switching files / recent records / drag-and-drop / file tree filter | `[files]` table, item by item see `settings/files.rs` file header |
| | Auto-save (dropdown: off / 30 seconds / 1 minute / 5 minutes) | `autosave_seconds`. ⚠️ The value is in **seconds**; moved from the "Editor" page to this page on 2026-09-24. ⚠️ Actually takes effect since 2026-09-25 (`ui/useAutosave.ts`)—**"auto-save when switching files" also took effect the same day** (`切换文档` of `ui/useDocuments.ts`); it lands in the `[files]` table, hence listed on the previous row |
| | Ask me before closing (toggle) | `confirm_unsaved`. Same as above, also moved from the "Editor" page |
| **Appearance** | UI style (dropdown, `STYLES` table, the selected one carries a line of Chinese description) | `ui_style`. ⚠️ **One-to-one correspondence** with `UiStyle` of `settings/mod.rs` |
| | Light-dark (two **thumbnails**: light / dark) | `ui_mode` |
| | Follow system preference (toggle) | `ui_mode = "auto"` |
| | UI font size (slider 12–20px + readout) | `ui_font_size`. ⚠️ **Document font size is not here**; that's the document theme's business |
| | Custom font size / zoom / **Ctrl+wheel (whether it takes effect + which number it changes)** / status bar / **menu bar visibility and drawing mode** / word count / toolbar / independent dark theme | `[appearance]` table, item by item see `settings/appearance.rs` file header and `docs/03` §5.6b. ⚠️ **The toolbar item is a three-option dropdown** (always show / show on hover / always hide), **default always hide**; `show_status_bar` / `show_menu_bar` are both actually wired up to it (`ui/useChromeVisibility.ts`). ⚠️ **The menu bar cell was added on 2026-09-28**, default **shown**; `menu_renderer` in the same group is a dropdown, default **Nota self-drawn**, switchable to system native |
| **Document theme** | Current theme (read-only), open theme folder… | ⚠️ **Switching themes is not here**, see below |
| **Editor** | ~~Edit mode (dropdown)~~ | **Deleted on 2026-10-07**: mode changed to session state, not persisted (the user's exact words: "Please set the default startup to WYSIWYG"); preferences no longer has this cell, switching modes only goes through the three items in the "View" menu and the `</>` in the bottom bar. ⚠️ The settings page therefore also has no "mode" cell to read—the `VIEW_MODES` table in `EditorPane.tsx` (the settings page) was deleted along with it |
| | **Limit body width** (toggle, default off) + slider 480–1200px when on | `limit_text_width` + `content_width`. ⚠️ Two cells changed on 2026-10-09: when off the slider is **not drawn** (not drawn grayed out—at that time the value doesn't take effect, and drawing it would require explaining "why dragging does nothing") |
| | **Limit page margins** (toggle, default off) + top/bottom/left/right pixel inputs when on | `limit_page_margin` + `page_margin_top` / `page_margin_bottom` / `page_margin_left` / `page_margin_right`. Applies only to the editor surface (WYSIWYG and source); print/PDF margins are separate and unchanged. |
| | Indent / **first-line indent** / pairing / line ending / spell check / typewriter mode | `[editor]` table. ⚠️ The labels of the two line-ending options (`LF（\n）` / `CRLF（\r\n）`) have been **keys** since 2026-09-26—the `LINE_ENDINGS` table was moved from module level into the component body. ⚠️ **The first-line indent group is two cells** (toggle + width 1~8 characters); when off the width cell is grayed out; ⚠️ it is **not the same thing** as "default indent" above (that one inserts spaces into the file, this one only changes `text-indent`), see `docs/03` §5.6c |
| **Image / Markdown / Export / General** | Their respective groups and fields | The four tables `[image]` / `[markdown]` / `[export]` / `[general]` |
| **Keyboard shortcuts** | Read-only overview, grouped by menu | — |

⚠️ The table above only lists the control groups that **land in top-level legacy fields**, plus the names of each page's tables; the complete layout of each of the eleven pages
(each group's title, each item's description) is in `docs/04-ui-map.md` §3.5 and each `settings/<页>.rs`'s file header.

### ⚠️ The two light-dark thumbnails are **real tokens**, not painted-on colors

Each thumbnail carries the two attributes `data-ui-style` / `data-ui-mode`, and those two segments in `theme.css` are
**bare attribute selectors**, so it picks up **the actual set of variables** (even the style's accent color is correct).
If the color values were hardcoded, then when switching styles the thumbnails would become the only place that doesn't follow along—and that's exactly what the user uses to make the judgment.
The criterion comes from `ui/useUiMode.ts` (light-dark, **subscribed to system light-dark**) + `applyTheme.ts`'s
`resolveStyle()` (style), **the same set as the real appearance** (if you write `matchMedia` again yourself,
the "follow system" cell would be inconsistent with the real appearance). ⚠️ Since 2026-09-25 this page no longer carries its own `matchMedia`
subscription; the `resolveAppearance()` used for this page was deleted in the same batch (nothing calls it anymore).

### ⚠️ Search is in-place filtering, not a separately built index

When the query is non-empty, **all eleven pages are rendered stacked**, each row compares its own label + description, and non-matches **return `null` and don't enter the DOM**;
when a group has not a single row left, CSS's `.stg-group:not(:has(.stg-row))` collapses the whole group too.
An index scheme (writing a separate "what to search → which section" table) looks more "proper", but that's a **second source of truth**:
add a control and forget to add the index, and the symptom is "searchable but can't click through"—the kind that doesn't throw an error.

⚠️ The cost: `SettingRow` **must** be wrapped in `QueryProvider` (`SettingsDialog.tsx` handles it).
If missed it won't blow up, it just makes the search box stop working.

⚠️ The text a row can "be compared" against has **three tiers**: `label`, `description` (both drawn),
and `searchText`—**only participates in filtering, not drawn**. The last tier is for text that "would become noise if attached to every row,
but the user really would search for": the keyboard shortcuts section's **menu names** (the group title already says "File")
and the **raw accel** are both in this tier. What's searched is the raw form like `Ctrl+S`, not the string on screen—
on macOS it displays as `⌘S`, so copying from the screen would actually fail to find it.

### ⚠️ The search box's "×" is self-drawn

`<input type="search">` under WebKitGTK **comes with** a clear button, but **clicking it does not dispatch
the `input` event**—it wipes the input's DOM value and also blurs the input, while React's
`value` stays pristine, and the next render writes the old text back. Measured (Xvfb, 2026-09-23): click it →
the blue focus ring disappears, the text remains. So in CSS the native `display: none` is turned off,
and `SearchField` draws one itself and explicitly `onChange("")`.
⚠️ It cannot be changed to `appearance: none`—that's Blink's syntax, and under WebKit it **doesn't take effect**
(both were tried; only `display: none` works).

### ⚠️ `htmlFor` only for labelable controls

`SettingRow` stuffs `id` into the child control, and the label points to it via `<label htmlFor>`—**but only when it's a
labelable control**. Pointing at `<button>` is doubly wrong: `htmlFor` dangles, and **clicking the label text actually
triggers that action** (on a one-shot button like "Open theme folder" that's pure fright).
So only `Toggle` / `Select` / `Range` and `input`/`select`/`textarea` go through `<label>`,
the rest (`<kbd>`, `<div>` wrapping a small group of buttons, buttons) degrade to `<span>` + `aria-labelledby`.

### Changes take effect immediately, **no "OK" and no "Cancel"**

Something like appearance must be adjusted while looking—pop a dialog, click OK, find it's wrong, pop it again, that's the way to make people give up adjusting.
So every change goes directly into `App.tsx`'s `updateSettings` (**change memory first, then write to disk**),
and this dialog is just a "panel". The only button is "Done", which is equivalent to closing.

⚠️ **Do not** add a "Cancel" to it. Since changes take effect immediately, a "Cancel" would either be a lie
(it can't undo what's already written to disk), or it would require building a whole "stage-rollback" mechanism, which isn't worth it for one worthless button.

⚠️ **The document theme row is deliberately read-only**. Put a dropdown here and it and the menu bar's "Theme" become **two sources of truth**—
both can change the same state, and where the user changed it, why the other place didn't follow, all become untraceable problems.
So here it only answers "which set is it now" and "where to change it".

### Three ways to close

`Esc` (⚠️ `keydown` uses the **capture** phase, `addEventListener(..., true)`), click the overlay, click "Done".
Clicking the overlay uses **`mousedown` not `click`**—same origin as `MenuBar` / `ConfirmDialog`:
`click` has to wait for the mouse to be released, and during that time the popup is still open, looking like "clicked once and it didn't close".

⚠️ The panel itself needs `stopPropagation`, otherwise clicking inside the box also gets swallowed by the overlay layer.

### The keyboard shortcuts section is **read out**

The entries come from `MENUS` (`walkMenuItems` goes **depth-first**, so `Ctrl+Shift+C` in submenus
won't be missed), and the key bindings go through `formatAccel`—on macOS it displays `⌘⇧C` instead of `Ctrl+Shift+C`.
Copying a static table is easier in the short term, but that's a second source of truth: change a key binding in `commands.ts` and this doesn't follow,
and "the menu says A, this says B" won't throw an error. ⚠️ Only list entries **that have shortcuts**, and also **don't mark**
which are implemented and which aren't—that criterion is on `menuHandlers` of `App.tsx`.

---

## `src/ui/outline.ts` (158 lines)

**Pure functions** for the outline and word count. No React, no side effects; the only frontend file suitable for unit testing
(⚠️ but today there are **no tests**).

### Key "why" points from the file header

**Why scan with regex on the frontend instead of asking the backend**: the backend also has markdown (the mirror), but **the mirror is debounced**
—while typing it lags by 300ms. The outline needs to jump in real time following the heading near the cursor; using that data would show obvious stuttering.
The frontend has the latest text in hand; scanning once is O(number of lines), microseconds even for a document of thousands of lines.

⚠️ This is **heuristic**, not real parsing. It can't recognize `#` inside HTML blocks, nor `#` inside indented code blocks
(the four-space kind). Real parsing would go through remark, and pulling in a full AST for a sidebar list isn't worth it.

### `export interface OutlineItem`

```ts
export interface OutlineItem {
  level: number;
  text: string;
  line: number;
}
```

`line` is **the line number in the body (0-based)**; the comment says "to be used for 'click to jump' in the future"—
⚠️ that is, **this field is today only used as React's key** (`key={`${h.line}-${i}`}`),
and click-to-jump is not implemented.

### `export function extractOutline(markdown: string): OutlineItem[]`

Scan line by line, with two state flags:

| Rule | Detail |
|---|---|
| front matter | **Only enters when `i === 0` and that line is `trimEnd() === "---"`**, ends at the next `---` or `...`. The whole segment is `continue`, and `#` inside is not looked at |
| Fenced code block | After `trimStart()`, with ` ``` ` 或 `~~~` 开头就翻转 `inFence`，`continue`；`inFence` true, the whole line is skipped |
| ATX heading | Regex `/^(#{1,6})\s+(.*)$/` matches lines after `trimStart()` |
| Heading text | `m[2].trim().replace(/\s*#+\s*$/, "").trim()` — strips **a trailing run of `#`** |
| Empty text | If the text is empty, **don't collect it** (`continue`) |
| Result | `{ level: m[1].length, text, line: i }` |

⚠️ It and the backend's `document/mod.rs::first_heading` are **two independent implementations**, with subtle differences in behavior:
- The backend's `strip_atx` returns an **empty string** for `#` on its own line (`rest.trim()`); the frontend skips it because of `!text`
- The backend's fence check is `line.trim_start()` then looks at the prefix; the two are consistent
- The frontend's `/^(#{1,6})\s+(.*)$/` requires at least **one whitespace** after `#`, consistent with the backend's `rest.starts_with(' ')`
consistent
- ⚠️ But the frontend's `\s+` accepts tabs and full-width spaces, etc., while the backend only recognizes **half-width spaces**. So
`#\t标题` is an outline item on the frontend but not a heading on the backend. This is the typical cost of "two implementations"

### `export interface Counts`

```ts
export interface Counts {
  characters: number;
  words: number;
  lines: number;
  readingMinutes: number;
}
```

### `function isCjk(cp: number): boolean` (private)

Roughly determines whether a code point counts as CJK. Ranges included: Japanese kana `0x3040-0x30ff`, Extension A `0x3400-0x4dbf`,
basic Han `0x4e00-0x9fff`, compatibility Han `0xf900-0xfaff`, Hangul `0xac00-0xd7af`,
Extensions B~F `0x20000-0x2ebef`.

⚠️ The comment says "includes CJK, full-width punctuation", but **the ranges don't include the full-width punctuation block** (`0xff00-0xffef` is not among them)
—full-width commas and periods get counted as "other characters" (going down the punctuation branch). The comment and implementation don't match.

⚠️ The code point is **single**, and those Extensions B~F (`> 0xFFFF`) are in `for (const ch of run)` a
two-code-unit string; `ch.codePointAt(0)` can correctly extract the code point, so this check is accurate.

### `export function countText(markdown: string): Counts`

Behavior:

- **Character count** is by **code point**: `[...markdown].length`, not UTF-16 code units—otherwise an emoji would be
Counted as 2; for a single Chinese character the count is correct (1). With mixed text, the difference between the two counting methods makes the numbers not match up.
- **Word count**: first split into chunks with `markdown.split(/\s+/)`, then scan each chunk character by character:
- CJK code point → first collect the accumulated `latinBuf` into one word, then **count it as one word itself** (count each character as one word)
- `/[\p{L}\p{N}'’-]/u` matches (letters/digits/apostrophes/hyphens) → accumulate into `latinBuf`
- Other (punctuation) → flush `latinBuf`
- Flush once more at the end of the chunk
- **Line count**: an empty string counts as **0** lines; otherwise `split("\n").length`
- **Reading minutes**: `Math.max(1, Math.round(words / 250))`. Note: 200 words/minute is a common estimate for English;
for Chinese counted by character, 300 is closer. Here we do not distinguish by language and take 250 as a compromise, **for rough reference only**

⚠️ Three things to know:
- The character count **includes Markdown syntax** (`# 标题` counts as 4 characters, `**粗体**` counts as 6).
There is no "character count after stripping markup" metric
- Line count splits by `\n`, so **a trailing newline adds one extra line** (`"a\n"` → 2 lines)
- For purely Chinese documents, the word count is approximately equal to the character count (each Chinese character is one word)—this is exactly what the note means by "the metric closest to intuition
under mixed Chinese-English text"

---

## `src/editor/command-state.ts` (205 lines)

**A read-only observer of cursor state**: one `$prose` plugin + one `CommandState` interface,
reporting "where the cursor is right now" to the shell. `docs/07` item 2 (toolbar) and "the menu's second criterion"
both rely on it.

```ts
export interface CommandState {
  bold: boolean; italic: boolean; strike: boolean; inlineCode: boolean;  // 行内标记，可同时成立
  block: BlockKind;       // 所在块（text / h1…h6 / quote / ul / ol / codeBlock / table）
  inTable: boolean;       // 光标在表格里 → 表格那十条才亮
  hasSelection: boolean;  // 有选区 → 「清除样式」才亮
}
```

⚠️ **It is a read-only observer** (same family as `find.ts` / `writing-modes.ts`):
`view.update` always returns `false`, and only reports outward through the `onCommandState` callback.
Saying `true` would make ProseMirror needlessly re-read the view.

⚠️ **It reports a "signature string", and only calls back after comparison**: `CommandState` is a new object on every transaction,
so calling back directly would mean **re-rendering React once every time the cursor moves**. Therefore, after computing the state, first build a
signature string; if it is the same as last time, return directly.

⚠️ **Source mode and "no document yet" report `null`**, not an empty state—the two have different meanings:
`null` means "this path cannot read it"; an empty state means "it was read, and the cursor is on an ordinary paragraph".
`FormatBar` reacts differently to these two cases (the former draws no highlight at all). The reason is written in
the props comment of `ui/EditorPane.tsx`.

## `src/editor/insert.ts` (217 lines)

Among the "insert / change structure" family, the ones that **cannot be dismissed with `callCommand`**: task lists,
clear formatting, the three table deletions, and formula blocks. ⚠️ **There is only one entry point**—this file must not be called directly by the UI layer
(the discipline "nowhere else may directly touch `editorViewCtx` to dispatch transactions" refers to **call sites**).
⚠️ **That call site moved from `create.ts` to `command-table.ts` on 2026-09-28** (the command whitelist
was moved over as a whole block; see the section above); this file itself has not changed by a single byte.

Why these four get their own file instead of being stuffed into that table: `command-table.ts`'s `COMMANDS` is a "one entry per line
**mapping**", which reads like a checklist; these four either need to first see where the cursor is, or need to **change two places in one transaction**,
or (formula blocks) must build nodes themselves and set up the selection. Mixed in, the reader would have to switch back and forth between "checklist" and "algorithm".

⚠️ **This cell originally said "node construction for inserting links / images"—that was stale** (corrected on 2026-09-26):
links and images have gone through `callCommand(toggleLinkCommand / insertImageCommand)` since 2026-09-24,
and the address is asked for by `ui/PromptDialog.tsx`; neither is here.

## `src/editor/scroll-into-view.ts` (116 lines)

Scroll a position in the body into view (`docs/07` item 48: click the outline to jump there). Three exports:

| Export | Behavior | Used by |
|---|---|---|
| `滚动到位置(view, pos)` | That block **sticks to the top of the viewport** (leaving an 8px gap) | Clicking the outline to jump to a heading (`create.ts::跳到标题`) |
| `滚动到可见(view, from, to)` | **Scrolls only when it should be visible but is not**, scrolling just enough to be visible | Find matches (`find.ts::选中`) |
| `找滚动容器(el)` | From an element, walk upward to find the first ancestor that "can really scroll" | The two above + typewriter mode (`writing-modes.ts`) |

⚠️ **Why not use ProseMirror's built-in `tr.scrollIntoView()`** — this is the
sole reason this file exists, and it has been hit once: `EditorView.scrollToSelection()` does not compute coordinates from the position in the transaction,
but first reads the **browser's current selection** (`domSelectionRange().focusNode`); if that node is not in the editor,
it skips the whole thing. And at the moment the sidebar button is clicked, browser focus is on the button, so the
`editorOwnsSelection()` at the start of `selectionToDOM()` is false and it returns early—**the same action does not work the first time and works the second time**,
exactly this mechanism (live case in `docs/06` §5.20). Here it was changed to not look at the selection, but directly find the DOM element
and scroll it itself, so it is independent of who holds focus.

⚠️ **Also do not use `元素.scrollIntoView()`**: that scrolls **all** scrollable ancestors all the way up, including
the entire WebView document. Nota's menu bar and tab bar are `position: static` and would be pushed out of the window along with it.

⚠️ **Only the WYSIWYG side needs it**. Source mode (`source.ts`) uses CodeMirror's own
scrolling, which computes by line height and does not read the browser selection, so it naturally lacks this problem; that side only changes the landing point from "flush to the bottom edge"
to "top" to align the feel.

⚠️ The **1px tolerance** of `找滚动容器` (`scrollHeight > clientHeight + 1`) is not a typo:
sub-pixel overflow cannot compute a scroll amount; treating it as "can scroll" would make the caller scroll for nothing.

## `src/editor/find.ts` (373 lines)

**All logic** for find and replace. Layered as follows (see `docs/05` §4.3 for details):

| Layer | Export | Description |
|---|---|---|
| Pure matching | `在文本里找匹配(text, query, opts)` | The **single** matching semantics: case / whole word / regex |
| PM adaptation | `算匹配(doc, query, opts)` | `doc.descendants` calls the above per text node, converting node offsets to absolute document positions |
| Decoration | `查找插件(onStatus)` | Matches go through `Decoration.inline` (`nota-find-hit` / `nota-find-current`) |
| Commands | `设查询` / `走` / `清除` / `替换当前` / `全部替换` | All go through **transaction meta** (`设置查询元` / `走动元` / `清除元`) |

⚠️ **Decorations are not document changes**: they do not enter the document or the undo stack—Ctrl+Z undoes text the user actually changed,
not highlights. ⚠️ But **replacement is a document change** (really written into the document, really enters the undo stack), so it dispatches a transaction.

⚠️ **`在文本里找匹配` is the single source of truth**; source mode also calls it—the symptom of writing one copy each is
"the same word has different match counts in the two modes", and the user **has no way in the UI to tell which side is right**.

⚠️ **Since 2026-09-25, matches must scroll themselves** (`选中` calls `滚动到可见`): the
`scrollIntoView()` originally attached to the transaction likewise does not take effect on this path—at the moment find is clicked, focus is in the find bar's **input box**,
the mechanism is exactly the same as the outline click (see the previous section). The symptom is that the match is clearly selected but the view does not move at all,
**which on long documents amounts to not seeing the result**. That side uses "visible is enough", not sticking to the top—
find is a continuous action; every keystroke resets the query, and sticking to the very top would make the body jump around with every character.

## `src/editor/writing-modes.ts` (180 lines)

Focus mode + typewriter mode (`docs/07` item 6). Both switches **are "state while viewing"**,
do not enter settings and are not persisted (same as `FormatBar`).

⚠️ **Since 2026-09-25, only half of focus mode is here**: this file manages **the half inside the editing area** (dimming sibling blocks,
scrolling nearby); the half that "puts the shell away" (menu bar / sidebar / plugin bar / tab bar / status bar) is in
`ui/useImmersive.ts` and the "Immersive Mode" section of `styles/app.css`. Only the two halves together are what the user sees when pressing `F8`
—reading only this file would make one think focus mode changes nothing. See `docs/04` §2.10 for the full picture.

- `算压暗(state)`: from the cursor's level upward, **each level dims the block-level siblings at the same level**.
⚠️ The other way of writing it ("dim all blocks, add a highlight class to the current block") **is wrong once nested**—`opacity`
does not recover because a child element becomes bright again; the parent block is 0.32, and the current block inside it can be at most 0.32.
  The base opacity transition is declared outside the dimmed-state selector, so both entering and leaving focus mode animate instead of
  snapping through a brighter frame.
- `滚到正中(容器, 上, 下)`: **shared by both editors**.
⚠️ The container **does not hard-code a selector**: on the WYSIWYG side it scrolls React's empty div; on the source side it is
CodeMirror's own `scrollDOM`. Hard-code one, and the other mode will silently not scroll.
⚠️ **`找滚动容器` moved to `scroll-into-view.ts` on 2026-09-25** (that scrolling logic needs
the same criterion, and the two copies had already started to drift)—this file imports from there; **do not write another copy locally**.
- `写作模式插件(初始)`: a `$prose` plugin; state goes through the `写作模式元` transaction meta.
- `设写作模式(view, 模式)`: toggling the switch goes through it, **without rebuilding the instance**—rebuilding would lose the undo stack and cursor,
and these two switches are exactly the things one wants to toggle "halfway through writing".

⚠️ **The source-mode side has only one decoration** (`Decoration.line`): in CodeMirror the content is
**flat lines**, with no block-level parent-child, so that side instead does "attach `nota-focus` to the root node, attach
`nota-focus-on` to the current line", leaving dimming to CSS's `:not()`—the decoration count **does not grow with document length**.

## `src/ui/FormatBar.tsx` (252 lines)

Formatting toolbar (`docs/07` item 2): a row of buttons, bold/italic/inline code/strikethrough,
heading family, quote/list/code block/table/horizontal rule, link/image/clear style.

⚠️ **It has no state of its own**: highlighting reads `commandState` (`data-on`); clicks go through
`onCommand(name)` → `App.tsx` → `runCommand`. **"Lit up" does not mean "usable"**—
what is lit means "the cursor is currently inside this mark".

⚠️ **Every button does `onMouseDown={(e) => e.preventDefault()}`**: without intercepting, the button would
steal focus from the editing area; after the command runs, focus is still on the button, and the user's next typing is **wasted**.

⚠️ **In source mode the whole bar draws no highlight** (`commandState === null`)—that side has no document tree,
so it cannot read "what mark the cursor is in". ⚠️ Those ten table commands, when pressed in source mode, toast
"This operation is not yet available in the current editing mode" (`runCommand` returns `false`), **not a silent no-op**.

### ⚠️ The hover-tooltip name table (`TITLES`, 15 names) was moved into the component body on 2026-09-26

⚠️ Previously it stayed at **module level**, so under an English UI **the entire formatting toolbar's hover tooltips were still in Chinese**—
at that module-level evaluation the language had not been determined yet, and after evaluation **nothing would notify it to redraw** (same as
the entry at the top of `i18n/index.ts::useT`). After moving into the component body, it is recomputed on every render, with `t(...)` per entry.

⚠️ **Names are translated by the caller first and then passed into `提示()`** (`t(TITLES[b.cmd] ?? b.label)`):
`提示` is a module-level pure function and cannot obtain or subscribe to the language. It only handles **brackets** itself—
full-width `（Ctrl+B）` in the Chinese UI, half-width ` (Ctrl+B)` in the English UI.
⚠️ That is **typography**, not copy, so it **does not go through the table** (the table has no such thing as "half a bracket").

⚠️ The `aria-label` on the `role="toolbar"` line was changed to `t("格式化")` in the same batch—it was previously hard-coded Chinese,
exactly one of the two real escapees cleared when column ④ of `tools/i18n-check.sh` changed from "print only" to counting toward FAIL
(the other is `t("正在准备编辑器…")` in `ui/EditorPane.tsx`).

## `src/ui/FindBar.tsx` (211 lines)

Find and replace bar (`docs/07` item 4). ⚠️ **It is the display side + input side, not the implementation of find**:
the match count is always `status` reported by the editor; computing a local copy would sooner or later produce different numbers on the two sides.
See `docs/05` §4.3 for details.

⚠️ Three key points:

- **Esc is handled on the bar itself** (not `window`), and carries the `isComposing` criterion—
when Chinese users press Esc while selecting characters, it means "cancel candidates"; intercepting it would close the entire bar.
- **Query reporting reads through a ref**, not entering that effect's dependencies: `onQuery` is a function newly created by `App` on every render,
so putting it in the dependencies amounts to "resetting the query on every render", and setting the query moves the cursor to
the first match.
- ⚠️ **Also report once on mount** (empty string = clear highlight): the editor may have just been created (document switched,
mode switched), and it holds no find state at all.

⚠️ In `App.tsx` it carries `key={activeDoc.id}`: **switching documents = switching bars** (the query is cleared along with it),
otherwise you get "the counter shows 3 / 12, but there is not a single highlight in the UI".

## `src/ui/PromptDialog.tsx` (164 lines)

A self-drawn single-line input box, replacing `window.prompt`. ⚠️ **The reason is hard**: `window.prompt`
is **disabled by default on WebKitGTK, and the call silently returns `null`**—clicking "Format → Hyperlink"
does nothing, and it looks like that menu item is broken.

The shell reuses the confirmation dialog set (`.confirm-backdrop` + `.confirm-dialog.prompt-dialog`);
the input box **focuses on mount**, `Enter` = confirm, `Esc` = cancel. Only when `secondLabel` is given does it draw the second
field (the image's "alt text"). **Controlled**: open and answer are both in `ui/useDialogs.ts`.

📌 **Since 2026-09-24 it is also the "ask first" box for plugin panels/menu items**
(`ui/plugin-prompt.ts::问参数` goes through it), with one more `secret?`:

| prop | Purpose |
|---|---|
| `secret` | Draws the main input box as a **password box** (dots). For cases where a plugin asks for an API key |
| `hint` | The small line of text **below** the input box. Plugin `prompt.hint` lands here |

⚠️ `secret` **only masks the screen**: the value itself is still handed over as-is and stored as-is in the plugin settings file
(**plaintext**; see the passage at the top of `lua/api/settings.rs` and [docs/12](12-plugin-runtime.md) §4.5).
This item is not for "encryption"; it is to prevent bystanders from reading the key off the screen. **The UI must not call it "secure".**

⚠️ When `secret` is present, `autoComplete="off"` **is required**: the WebView's password manager will pop up and ask
"Should it be remembered?", and what is filled in here is the **API key**, not the login password—once that popup appears,
the user first has to figure out "does this count as my account password?"

⚠️ **Focus select-all** (`focus()` + `select()`) is likewise critical on the plugin path: when editing an existing link with Ctrl+K
typing directly replaces it. **`select()` must not be deleted.**

⚠️ `Enter` / `Esc` are attached to the **input box itself**, **not bound to `window`** (unlike `ConfirmDialog`):
pressing `Esc` in the input box **should** mean "dismiss the IME candidate window"; binding it to `window` to grab `keydown`
would swallow that keystroke—Chinese users press Esc to cancel character selection, and the whole box disappears instead.

⚠️ **Empty primary field = treat as cancel** (`value.trim() === "" → null`), not "send an empty string".
A `[文字]()` looks fine in the body text but does nothing when clicked; whereas "changed my mind, clear the box and click OK"
is a very natural cancel gesture. **The plugin path relies on exactly this rule**—it simultaneously blocks
"git receives an empty commit message" and "the AI sends an empty string as a question to the internet".

## `src/ui/useMenus.ts` (497 lines)

**Wiring of menus and shortcuts** (moved out of `App.tsx` on 2026-09-24, which was 1118 lines at the time).
Input parameter `MenuWiring`, output parameter `{ disabledCommands, menuChecks, usingNativeMenu }`.

⚠️📌 **`MenuWiring.menus` must be "the assembled copy"** (`ui/usePlugins.ts::menus`,
i.e. `MENUS` + the plugin column), **not the constant `MENUS`**. The reason is the same type as the "single source of truth" rule above:
this `menus` derives **three** consumers—the drawn menu bar, the native menu pushed to Rust,
and the shortcut index (`accel.ts::buildAccelIndex`). **If any one of them fails to use it and reads the constant `MENUS` instead,
the plugin column will be visible only to that one consumer**, with the symptom "it's in the menu, but pressing the `Alt` key does nothing".

⚠️ `buildAccelIndex`'s collision criterion is **first come, first served**: the plugin column is assembled before `help`,
i.e. **after all built-in columns**, so **built-in shortcuts always win**; on collision `console.warn`
emits a warning (`docs/13` §8.3).

Three criteria, one exit:

| Criterion | Question answered | Source |
|---|---|---|
| Is there a handler | Has this feature been implemented | the **`ui/useCommandTable.ts`** table (moved out of `App.tsx` on 2026-09-26; only one call site remains on the `App.tsx` side, ⚠️ the script in `docs/04` §4.1 that counts "pressable" items once miscalculated the whole table because it didn't follow this step) |
| `needsDoc` | Is there currently a document to act on | `activeId` |
| `光标条件` | Is the cursor at a suitable position at this moment | `commandState` |

⚠️ **There is only one source of truth for "can it be clicked"**, and it derives three consumers: `disabled` for the self-drawn menu,
`enabled` for the native menu, and the keyboard's "is this key binding wired up". Writing a separate copy for each produces the symptom
**"the menu is greyed out, yet the shortcut still runs"**—no error, no crash, it just makes the user feel this app has a different temper every time.

⚠️ **Any id not in the `光标条件` table is unconstrained by state** (available by default). If written as "unavailable by default",
then every time a command is added one must remember to register it here; miss it and you get a menu item that is forever greyed out.
⚠️ **`para.toc`, added on 2026-09-27, is an exception**: its criterion `hasHeadings` looks at the **whole document**
rather than the cursor position (all other conditions in the table are "at this moment of the cursor"). Placing it here rather than inside the command
is for the same reason—**if judged inside the command, the menu would be lit but clicking would do nothing**.

⚠️ **`menuChecks`'s dependency is a string of booleans, not an object**: an object literal has a new identity on every render,
so using it as a dependency of `useMemo` would make those two native-menu effects **re-push the menu on every render**
(one IPC + one native menu rebuild).

### ⚠️ The effect that pushes the native menu has **language** among its dependencies (an account settled on 2026-09-26)

That effect's dependencies are `[menus, disabledCommands, menuChecks, themes, documentTheme, 语]`
—the last one, `语`, comes from **`use语言()`** (not `useT()`: here **no text is drawn**, the language is merely used as a dependency;
using `useT()` would add an unread `t`, which `noUnusedLocals` would flag).

⚠️ This account was originally **recorded in the `ui/nativeMenu.ts` file header**: the menu tree is pushed from here to Rust, and in the pushed copy
the names **are already translated**; if the language changes without re-pushing, on macOS **the entire native menu bar stays in the old language**
(a repeat of the user-reported BUG-38). See `useMemo` in `ui/usePlugins.ts::menus` for the same reasoning.
⚠️ **Today the language still requires a restart to take effect, so this dependency cannot currently produce a change**—but that is not grounds for "then let's not subscribe":
hardcoding a dependency that never changes means that when hot language switching is eventually implemented, the symptom will be the one above,
and nobody would ever think to check the dependency array in such a place.

### ⚠️ The **two directions** of that `window` keydown listener (2026-09-29, an account settled for BUG-53)

The listener itself is "the frontend fallback for menu accelerator keys"; today it has gates on both ends:

- **Once handled, `preventDefault`** (the old rule): without blocking, WebKitGTK's built-in whole-page zoom would move along with it
(see the `docs/04` view section).
- ⚠️ **What the editor has already handled is no longer taken over** (added 2026-09-29, the criterion being the **first statement**
`if (e.defaultPrevented) return;`): as long as any `handleKeyDown` in ProseMirror returns `true`,
it will `preventDefault()`, and its listener is attached to the contenteditable node, **earlier than `window`**.

The symptom of missing the second statement is **BUG-53**: `Mod-b` / `Mod-i` get run once each by the upper and lower places, and
the upstream `strongKeymap` / `emphasisKeymap` and this repo's menu table's `fmt.bold` / `fmt.italic`
**are all toggles**, so running twice exactly cancels out—**pressing it does nothing**, and it **only happens in WYSIWYG mode**
(source mode uses CodeMirror and doesn't run the Milkdown plugin at all; the same key has always worked there).
⚠️ `Ctrl+U` looking "fine" back then was pure coincidence: WebKit's own `execCommand` inserts `<u>`,
which ProseMirror happens to recognize; it does not recognize `<b>` / `<i>`, so `B` / `I` are broken while `U` is not.

⚠️ This criterion **does not cover** the host's dead path: the `nota:format-key` event has never fired once to this day
(`docs/07` BUG-49), so today all formatting key bindings are governed by **this one listener**.

### 📌 2026-10-07: the **pass-through gate** for the four clipboard keys (the `Set` of `剪贴板键`)

That `window` listener gained an extra branch: the four keys `edit.copy` / `edit.cut` / `edit.paste` /
`edit.pastePlain`, when **the target is the CodeMirror inside a block** (`目标.closest(".nota-code-cm")`,
`目标 = e.target`), **do not enter the global path**.

⚠️ Reason: the CM inside a code block has **its own** whole-line clipboard (with no selection, `Ctrl+C`/`Ctrl+X`
operate on whole lines, `editor/code-block-cm.ts`); running both means **cutting twice / writing the clipboard twice**.
⚠️ This layer **only covers these four keys**—the other keys in the block (`Ctrl+B`, `Ctrl+/`…) go through the global path as usual,
so the criterion is written as a lookup by id, not "step aside entirely when inside a code block". ⚠️ The criterion is by **id, not by key**:
`Ctrl+Shift+V` (`edit.pastePlain`) must also be passed through—inside a code block it should go through the CodeMirror path even more.
⚠️ What is recognized is the class name **`nota-code-cm`** (only the one inside code blocks has it; `code-block-cm.ts`'s
`editorAttributes`): source mode is also `.cm-editor`, and recognizing by that would let source mode in as well.
⚠️ After getting `目标`, guard it with `typeof 目标?.closest === "function"` before calling (`e.target`
is not guaranteed to be an element: during composition it may be a text node); without the guard, typing with a Chinese IME throws an error.

## `src/ui/useDialogs.ts` (197 lines)

"Who is waiting for an answer" for the two self-drawn dialogs: `{ confirmReq, askConfirm, answerConfirm,
promptReq, askPrompt, answerPrompt }`。

⚠️ **Behind each box is a single ref, not a queue**: today all call sites are triggered directly by user actions,
so there is no concurrency; if two really were popped concurrently, the later one would leave the earlier one's Promise hanging forever—change it to a queue then.

⚠️ It **doesn't know who is asking** (closing a document, quitting, filling in a link address)—that is exactly why it can be moved out:
it is just a pair of "ask a question, wait for an answer" Promise combinators.

---

## `src/editor/export.ts` (450 lines)

**Turn Markdown into a complete HTML file** (the half of `docs/07` item 1 that can be done on the spot).

### How to render: the same path, no separate library

⚠️ **Not** finding another Markdown library: that would make "what's on screen" and "what's exported" two separate implementations,
each "correct" on its own, and drift would go unnoticed. Here we take **the editor's own path**—spin up an **off-screen read-only**
Milkdown instance, parse + render, then detach that DOM block.

⚠️ What is detached is the **rendered DOM**, not the document tree. The document-tree path (`DOMSerializer`) is cleaner,
but loses two things the user can see: ① in loose mode `#标签` displays as a heading (that is
`Decoration.node`'s `nodeName`, **decorations are not in the document tree**); ② the task-item checkboxes and the code-block container structure.
If the export doesn't match the screen, the user will only think "the exported thing is broken".

| Export item | What's inside | Used for |
|---|---|---|
| HTML (without styles) | Only semantic tags, **not a single line of CSS**, not even classes | Pasting into another system for further processing |
| HTML (with styles) | Embeds **three** `?inline` (**the same bytes**): `theme/base.css` (variable layer) + `editor.css` (body) + `katex.min.css` (formulas), then overlays the **scoped** document theme | Opening directly to view, printing, sending to people |

⚠️ **The list of those three was fixed on 2026-09-27**, the criterion being "do its rules still match after detaching?":
the editing area takes a dozen or so CSS files in the UI, but the rules of `code-block.css` / `math.css` / `marks.css` /
`diagram.css` **are all attached to `.nota-*`**, and `.nota-*` is exactly the part to be detached.
⚠️ The symptoms of missing each (all "looks wrong but no error"): missing `theme/base.css` → every `var(--x)`
is undefined, **code blocks have no background, tokens have no colors, task-item checkboxes disappear entirely**; missing
`katex.min.css` → the MathML tree KaTeX provides for screen readers lacks `clip`, **formulas are drawn twice**.
⚠️ The document theme is layered **after** these three (consistent with the UI: `applyDocTheme` appends to the end of `<head>`).

⚠️ The "with styles" version **must have classes arranged outside to match the editing area's DOM** (`.editor-pane` >
`.editor-mount` > `.milkdown` > `.ProseMirror`). This is not a coincidence; it is the scoping requirement of that CSS
—the symptom of arranging it wrong is "the CSS is there, but none of it matches".

### `async function 摘正文(markdown): Promise<string>` (private)

Create the off-screen instance → **wait for async rendering to settle** → detach parts **on the still-attached DOM** → `pm.innerHTML` →
`handle.destroy()`。

⚠️ **Detaching parts splits into two halves; a single prefix rule cannot cover everything** (**surfaced by a user's PDF on 2026-09-27**):

| What to detach | Criterion |
|---|---|
| **Decorations** (class names attached to body elements) | **Anything starting with `nota-` is never content** (`nota类前缀`). Collapsing it into one rule is for durability: when another `nota-xxx` decoration is added in the future it takes effect automatically, with no need to come back and register it |
| Attributes | `data-srcmark` / `contenteditable` / `spellcheck` / `translate`—all of them "only hold while editing". 📌 **2026-10-10 added three more: `data-state` / `data-type` / `data-value`** (own markers on the **node-view shells** of formulas / diagrams / raw HTML; if kept, Pandoc would write them out verbatim as `[..]{data-type="math_inline" data-value="…"}`). ⚠️ **List only the names, do not write "detach anything starting with `data-`"**: the body may contain raw HTML written by the user |
| **Containers** (parts that are themselves an element) | **`整块删掉` list**, registered one by one: `.nota-code-gutter` (line numbers) / `.nota-code-bar` / `.nota-code-lang-wrap` (language selector) / `.nota-math-panel` / `.nota-math-preview` / `.nota-diagram-bar` / `.nota-diagram-source` / `.nota-diagram-note-btn` |

📌 **2026-10-10 also added one rule that isn't a "part" but is an editing-time artifact**: `br.ProseMirror-trailingBreak`
(ProseMirror's **placeholder** for empty text blocks, invisible on screen, but once in the HTML it is a real `<br>`) **must be deleted**.
Measured: `<p>a</p><p><br class="ProseMirror-trailingBreak"></p>` through Pandoc produces an extra
`\hfill\break`; after removing that br, the same empty paragraph `<p></p>` produces nothing.
⚠️ **Delete only this kind**: `<br>` itself is legitimate content (Shift+Enter is exactly it).

⚠️ **The dividing line between the two halves**: a container **is still sitting there after its class name is detached**. The original list had only
`.nota-code-bar`, so "copy / collapse" wasn't missed, but the other two on the same path (line numbers, language
selector) were missed—**what gets missed is never "forgot to register a particular one", it's assuming the prefix rule will cover it**. When adding a new
`nota-xxx`, first ask **whether it is an element**. ⚠️ Register only **those living in the editing area**:
`.nota-lang-popup` is attached to `document.body`; writing it here would be a dead rule.

⚠️ **`await 等异步渲染(pm)` before detaching**: diagrams are drawn by mermaid through a serial queue;
without waiting, the export is a **"Rendering diagram…" placeholder card** (the diagram on screen is fine, the user will only
think the export is broken). The criterion uses the diagram block's own `data-state="loading"` (not "is there a `<svg>`"),
with a 5-second cap—on timeout, hand over the placeholder card; don't hang the export for one diagram.

⚠️ **Detach on the DOM, not assemble the HTML and then wash it with regex**: regex gets tripped up by accidents like
the literal characters `contenteditable` appearing in the body, whereas traversing the DOM only recognizes real elements and real attributes.
⚠️ The off-screen node uses `left: -99999px` + `visibility: hidden`, **not `display: none`**:
ProseMirror needs to measure the DOM when creating an instance (line height, `coordsAtPos`); under `display: none` everything measures as 0.
⚠️ It is also **pinned to light** (`data-ui-mode="light"` written on the root): this off-screen node is attached to the app's own
document, and under a dark UI `diagram-view.ts::读明暗` would read the dark `--doc-bg`, so
**a dark diagram gets drawn on white paper**. Pinning to light = making it use the same set of variables as the exported file (no `data-ui-mode` → falls back to `:root`
= light).
⚠️ `root.remove()` goes in `finally`: it must be cleaned up even if an error is thrown midway, otherwise every export leaves
an invisible editor on the page with DOM listeners still alive.

### `export async function 导出HTML(markdown, opts): Promise<string>`

`opts: 导出选项 = { styled, themeCss?, title }`.

⚠️ There used to be a `strict` here (`Settings.strict_markdown`), **deleted on 2026-09-26**:
export goes through the same rendering path, and that path is now identical in both modes (after the loose-heading display-layer decoration
was deleted, `#你好` is **a plain paragraph both on screen and in the export**). Keeping a no-op switch here
would only make people think the export might differ from the screen.

⚠️ The theme CSS comes in as **raw text** (the return value of `api.theme.css`), **scoped here**—
the call site (`ui/useExport.ts`) does not do this; only one place doing it prevents omissions.

### `export function 默认导出名(title, ext): string`

**Only swap the extension** (`md` / `markdown` / `mdx` / `mdown` / `mkd` / `txt` → new extension), keeping the original file name
—users recognize what their document is called. If washed empty, give "Untitled".

### ⚠️ The comment at `导出选项.title`: export **is not** Save As

A convention the user pointed out on 2026-09-25, now hardcoded on `导出选项.title` of this file:

| | Save As | Export |
|---|---|---|
| Output | **Still the same document**, just with a different path | A **different file** (HTML / PDF / Word…) |
| Current document | Path, dirty flag, tab, recent files **all change along with it** | **Not a single byte is touched** |
| Destination | Can only be based on `doc.path` | The default destination can only be "guessed" (the three tiers of `ui/useExport.ts::默认落点`) |

So `title` here is merely one source of "where the default filename comes from"; **export never writes back any document state**.

---

## `src/ui/useExport.ts` (357 lines)

**Wiring for export and printing**: get the body → get the theme → generate HTML → ask for the destination / hand it to the system → report the result.

⚠️ **The body must be taken from the editor** (`getMarkdown()`), **not `doc.text`**: the latter is the mirror after a 300ms debounce
(backlog item 32); the characters the user just typed are not in it. "What's on screen doesn't match what's in the export" is the kind of bug
most easily mistaken for "export is broken".

⚠️ **Failing to get the theme does not count as a failure** (`取主题CSS` swallows the exception and returns `undefined`): settings record an
id while that `.css` has been deleted — a very ordinary situation; it is not worth aborting an export over. Just leave one line in the console.

⚠️ **The two export tiers are deliberately merged into one path** (a single `styled` boolean): if split into two functions,
"change the other one too" will eventually be missed once.

⚠️ **Printing is not "printing inside the app"**: it = export the styled copy + hand it to the system default program to open,
and the prompt **must state both steps** (`已用系统默认程序打开，在那边按 Ctrl+P 打印（文件在 …）`).
Pretending it completes inside the app would be a lie; the rationale is written in the `commands/export.rs` file header.
⚠️ The destination of `print` is decided by **the backend based on the parent directory of `doc.path`** — in the body, `![](./img.png)` is a relative path,
so changing the directory makes all the images disappear.

Real system printing accepts an explicit light document theme, or an adaptive
theme while Nota is currently in light mode. For the latter, the print-only CSS
removes OS-dark preference blocks before handing the HTML to the print backend.
PDF export reads the active theme directly and may therefore use a dark theme.

### Exporting via Pandoc (added 2026-09-25, extended 2026-10-25)

The exits are the fixed `导出为(format)`, the settings-driven `导出自定义(id)`, and a pair of
`pandocGate` / `pandocGateActions`
(the name `gateActions` is the old wording for the "installed or not" kind of panel; on the `App.tsx` side it is `{...gateActions}` laid out).
The flow is **probe first, then decide**: `ready` → go straight to the save dialog (**no panel**, `useExport.ts:导出为`);
`missing` / `unknown` → `setPandocGate(...)` produces `ui/PandocPanel.tsx`.

⚠️ **The PDF export always prepares the styled HTML first** and hands it to the backend (when `format.id === "pdf"`):
whether pandoc works is only known at the backend, and the fallback path (`pdf_print.rs`) needs this HTML. Without preparing it,
the case "pandoc installed but no typesetting engine" would be left with only an error message, when it could actually be saved.
⚠️ In both entry points, unrecognized format/exporter ids **must speak up**:
silence manifests as "clicked and nothing happened".

⚠️ Custom-item parameters are appended after the shared `pandoc_args`; `style_file` is rendered per format as
`--reference-doc` (Word/ODT), `--css` (EPUB), or `--include-in-header` (LaTeX).

### `默认落点(name, docPath)`: three tiers, **and not the same thing as "Save As"**

| Tier | When |
|---|---|
| 1 | `default_folder` in settings is non-empty → use it (explicitly stated by the user, highest priority) |
| 2 | Otherwise the document **has been saved to disk** → use its own directory (export next to the document) |
| 3 | Neither → only a filename, handed to the dialog to use the directory it remembers itself |

⚠️ **The destinations of "Export" and "Save As" are two different things** (pointed out by the user on 2026-09-25): Save As changes
*this document's own* path, so it must be based on `doc.path`; export produces a **different file**,
so its destination can only be "guessing a place the user most likely wants" — hence settings can override it, while Save As has no such setting.
What each of the two is, is hard-coded in the comment block of `editor/export.ts::导出选项.title`.
⚠️ **Tier 2 was measured by opening the window**: without it, the dialog lands in **the process's current directory** (measured to be
`src-tauri/`) — that is "where it was launched from", not "what the user is editing".

---

## `src/ui/useDocTheme.ts` (172 lines)

Three things about document themes: **apply** (`useEffect`), **switch** (`pickTheme`), **open theme folder**
（`openThemesDir`）。

⚠️ **What was moved out of `App.tsx` is not just lines**: these three things share the same premise — **document themes only affect
the editing area**. Placed together, that constraint finally has a visible home.

⚠️ **Keeping it separate from the UI theme's `applyTheme` is intentional**: the UI theme is a **pure write of an attribute** (synchronously changes `data-*`),
while the document theme must be **fetched back + scoped** before injection, which is asynchronous. Different rhythms, so don't stuff them into the same effect —
if stuffed together, changing the UI theme once would also re-fetch the document theme's CSS.

⚠️ **The `alive` flag is mandatory**: when rapidly clicking two themes in succession, the IPC sent first may return later;
without blocking it, the **old** CSS would overwrite the new — and it would look like "clicked the wrong one".

⚠️ The prompt uses the **display name** (Chinese), while what is stored in settings is the **id**. Mixing them up becomes "the prompt says switched to 'Minimal',
while settings store a `minimal`".

⚠️ Since 2026-12-20, missing preferred fonts never trigger a confirmation or
notification dialog. Theme application keeps normal CSS fallback behavior and
records font-loading diagnostics only in the internal debug log after reveal.

---

## `src/ui/useEditorCommands.ts` (76 lines)

**Sending a menu command into the editor**: `run(c, payload?)` is forwarded directly; "Insert Link" and "Insert Image"
first ask for the parameters, then hand them over together.

⚠️ **The return value must be checked when forwarding**: the return value of `runCommand` has nothing to do with "whether anything changed" — `false` means
**this command has no corresponding implementation in the current editing mode** (the ten table commands in source mode, and links/images
without an address filled in). Without checking the return value, the user sees "clicked and nothing happened", and the reason (this mode can't do it) is invisible.

⚠️ Clicking "Insert Link" again when **it is already a link** means **remove the link** (the command itself is a toggle).
Clicking again does not pop up a dialog to change the address — **this is faithfully recorded in `docs/07` and does not count as unfinished**.

---

## `src/ui/useChromeVisibility.ts` (225 lines)

**"Visible / invisible" for the status bar, format toolbar, and menu bar** (moved out of `App.tsx` on 2026-09-25; **menu bar added 2026-09-28**, 225 lines).

⚠️ **This file is the fix for the "same thing has two switches with the same name" bug**: the two originally each had their own in-memory
`useState`, while the two switches in settings (`appearance.show_status_bar` / `show_toolbar`) **had not a single
reader**. "Turn it off in the menu and it comes back after restart; turn it off in settings and nothing happens" — both count as the UI lying.
Now the value has **only one source** (`settings.appearance`), and **it is a derived value, not state**: storing another copy in
state would add yet another in-memory value that "must be aligned with settings", and "alignment" will always be missed by some path.

⚠️ **The toolbar is "one boolean → three tiers"** (specifically requested by the user on 2026-09-25). The three tiers `always` / `hover` /
`never` (`ToolbarMode`), default `never`. The middle tier is the **only in-memory state** here: `peek`
— "is the mouse over it right now". It is not persisted, because it is only a "this moment"; **which tier always follows settings**.

⚠️ The criterion for the hover tier is split into two lines, and the second cannot be omitted: "toolbar not drawn → recognize the narrow band 8px down from the top of the main area"
"toolbar drawn → the pointer anywhere **above its bottom edge** counts". If only the toolbar rectangle were recognized, when the find bar is open and the mouse moves from the trigger band
toward the toolbar, **passing through the find bar midway would be judged as leaving**, the toolbar would retract before the mouse arrives, and it could never be clicked.
The trigger band sits at the very top of the **main area**, not the top of the window — so going to click the menu doesn't incidentally pop up a toolbar.

⚠️ The hover tier **pushes the body down** (it is in the document flow, not an overlay). This is a deliberate trade-off: an overlay would cover the first line of the body,
and "blocking content while viewing" is worse than "content jumping a bit"; besides, the default tier doesn't jump at all.

⚠️ When writing, the **entire table** of `appearance` must be written back — `updateSettings` only does a top-level shallow merge,
so providing only one field would wipe all other fields in this table to defaults.

⚠️ **The menu bar item (2026-09-28) differs fundamentally from the two above in one respect; read this before changing it**: the status bar and format
toolbar are **redundant** — hide them, and those numbers and commands are still available elsewhere; but **the menu bar is the master entry point for commands**
(recent files, export, extension management are only in it), **and it is the only signpost for "where to change it back"**. So here
there is an action found nowhere else: the moment `menuBarOpen` goes from shown to hidden, emit a self-dismissing prompt
("Press `Alt+M`, or go to Settings → Appearance → Show Menu Bar to turn it back on"), 6 seconds — following the precedent of the one
when `ui/useImmersive.ts` enters immersive mode (same problem, same approach).

⚠️ **The criterion is a transition, not "is it hidden now"**: settings are read asynchronously; on the first frame `settings` is still
`null` (at that time `menuBarOpen` is only the default `true`), and reading the persisted `false` would be mistaken for "the user just hid
it", so it would pop up on every launch. Two gates block this: if `settings` hasn't arrived, return immediately; and the first time the real value is seen, don't report either.

⚠️ **That prompt is not attached to the menu item's handler** (`ui/useCommandTable.ts`'s `view.menuBar` is only one line of
negation); it is attached here to watch the settings field's transition — so **all three paths (menu item / `Alt+M` / the switch on the appearance page) will emit it**.
If attached to the handler, turning it off from the settings page would produce no prompt, yet that path needs to know `Alt+M` even more.

⚠️ The keybinding `Alt+M` **is not optional**: `view.menuBar` is the only item in this menu that "once hidden, you can't click it yourself"
(it is on the very item being hidden); without a keybinding, the only way back is through the settings page (`Ctrl+,`).

---

## `src/ui/tree-options.ts` (76 lines)

**The file tree's conventions**: sort tier / filter tier / hidden files, three cells (created 2026-09-28, user's exact words
"**file tree sorting (name/created/modified)**").

```ts
export interface 树口径 { sort: TreeSort; filter: FileFilter; showHidden: boolean }
export const 缺省口径: 树口径;                    // 设置还没到时用
export function 读口径(settings: Settings | null): 树口径;
export function 口径键(口径: 树口径): string;      // 给依赖数组用的字符串指纹
```

All are **pure functions** (only reading those three cells in `settings.files`), so `tests/tree-options.test.ts`
can feed it directly.

### Why a separate file

These three cells have **three usage points**: `App.tsx` (switching workspace requires re-fetching the whole tree), `ui/useDocuments.ts`
(`loadDir` expands subdirectories, `openFolder` opens a folder), `ui/Sidebar.tsx` (when conventions change, the
already-expanded levels must be re-fetched). If "which cell is called what, what the default is" were written once in each of the four places, sooner or later one
entry point would differ from the others — and that kind of error **takes the user two clicks to notice** ("opening from the file tree is fine,
but expanding a subdirectory changes the order again").

### ⚠️ Conventions are "carried with the request", not "let the host read settings itself"

This is the **real reason** this file exists. At the moment it is set as a settings item, the host can of course read it, but that path is
**change memory first, then persist** (`ui/settings/panes/props.tsx::paneWriter`), and writing to disk is asynchronous:
the user switches the dropdown to "by modified time", and the `tree` request sent immediately after may well arrive before the setting reaches
the host — at which point the host still holds the old tier, the tree **does not change**, and it only changes on the next refresh for some other reason.
This "flipped it and nothing happened, then it fixes itself after a while" is the hardest class of bug to report.

The frontend **passes the current conventions along with the request** (`api.workspace.tree(subPath, depth, opts)`),
and there is no such time gap. This is also the sole reason `TreeOptions` exists on the host side.

⚠️ **Per-cell fallback**: filling in only the cell you care about is allowed (on the host side, each cell falls back to the `[files]` table,
see `commands/workspace.rs::口径解析`).

### ⚠️ `口径键` is not decoration

`读口径` returns a **new object** every time, so its identity changes on every render — using it directly as a dependency of `useEffect` /
`useCallback` amounts to "re-fetching the already-expanded directories on every render" (after expanding a dozen directories,
every keystroke re-fetches). `口径键` compresses it into a **value-compared** string (`"name|supported|false"`);
if the three cells haven't changed, it is the same key. ⚠️ So the dependency arrays of `refreshTree` / `loadDir` / `openFolder`
**all hold that fingerprint**, not `settings`, nor the conventions object.

### ⚠️ `缺省口径` must match the host's defaults cell by cell

During the few hundred milliseconds at startup, `settings` is still `null`, and this copy is used. Inconsistency manifests as **the tree first sorted by one
rule, then re-sorted by another in the blink of an eye**. So the third group of `tests/tree-options.test.ts` directly reads
`src-tauri/src/settings/files.rs`, checking the **tier names and default tiers** of those two enums one by one
(even checking whether `rename_all = "kebab-case"` is present — without it, the runtime value becomes
`"TreeSort.Name"`, and a deserialization failure of those three cells in `Option<TreeSort>` would make **the entire file tree fail to open**,
a symptom with no visible relation to the "sorting" action).

---

## `src/editor/file-kind.ts` (about 145 lines)

**What type this file is, and which mode it should be opened in** (created 2026-09-28, user's exact words
"**recognize type by filename (schema-aware)**"… "**large files automatically downgrade to source mode**").

```ts
export const MARKDOWN后缀: readonly string[];   // 六种，全仓唯一一份
export const 大文件阈值 = 200_000;               // UTF-16 码元
export function 后缀(路径: string): string;
export function 是Markdown后缀(路径: string): boolean;
export function 认文件类型(路径: string): "markdown" | "text";
export function 是大文件(字符数: number): boolean;
export function 降级缘由(路径: string | null, 字符数: number): "text" | "large" | null;
export function 实际模式(偏好: ViewMode, 缘由: 降级缘由 | null): ViewMode;
```

**Pure functions, not touching a single React thing**, so `tests/file-kind.test.ts` can feed it directly (14 cases).

### The specific problem it solves

The editor core is **Markdown's** (the Milkdown tree recognizes CommonMark), while **any UTF-8 file can be
opened** (the dialog filter can be bypassed, files can be dragged in, `nota x.py` also works). So drag in a `foo.py`,
and it is parsed as a Markdown document: a leading `# 注释` becomes a level-1 heading, `*args` becomes italics, underscore tags become
`<u>`. **Saving back keeps the bytes correct** (this repo is very careful about round-tripping), but **the picture on screen is wrong**.

⚠️ **This is not "guessing", it is "taking one look at the name"**: the extension says it is `.py`, so there is no reason to read it with CommonMark.
The half that truly cannot be guessed (whether the content looks like code) is in `editor/lang-guess.ts`; don't mix the two up.

### ⚠️ The two tables are **deliberately different**; don't merge them

| Table | Answers | Who uses it |
|---|---|---|
| `MARKDOWN后缀` (this file) | **which family of extensions counts as Markdown** | this file, the dialog filter of `ui/useDocuments.ts`, the classification of `ui/useFileDrop.ts` |
| `文本后缀` (`ui/useFileDrop.ts`) | **whether it can be opened as text** (`.json` `.toml` `.py` …) | the drag-and-drop path |

Merging them would make it "**Nota can only open Markdown**", which is the format conversion `docs/10` §11.2 explicitly **does not do**.
⚠️ The source of truth is `commands/workspace.rs::is_markdown` (the host side decides what the file tree lists),
and the first group of `tests/file-kind.test.ts` reads that Rust source and checks it one by one.

### ⚠️ `后缀()` prevents "the whole name after the first dot"

If the extension were taken after "the last dot", `.bashrc` would be taken as `bashrc`, and `.gitignore` as `gitignore`.
No error is raised; it just adds a bunch of nonexistent types to "what type this file is". The criterion is that `点 <= 0` always gives an empty string.

### ⚠️ The large-file threshold **is a judgment, not a measured turning point**

The number `200_000` sits alone on a constant with the rationale written out: the ProseMirror tree and its DOM are built for the **whole document**
(not per viewport); noticeable lag already appears at about 100k characters, and beyond 200k every input requires re-laying out the entire document
≈ 1 MB of UTF-8 Chinese, which in a writing context is longer than War and Peace.⚠️ **Better to over-compress than under-compress**:
If under-compressed, normal long documents suddenly fall into source mode (users feel "the editor has degraded", but they can switch back themselves); if over-compressed,
huge files freeze (users feel "the editor is broken", and cannot switch back).

### ⚠️ The two reasons are **returned separately**, not merged into one boolean

The notice bar must state clearly **which thing** caused the mode switch. If merged into one, when a 3 MB `.md` is dragged in, the user
sees "this is not Markdown" — **even though it clearly is**. The priority is "check the name first, then the size":
If it is not Markdown, report `text`, even if it is also huge (reversing the order would lead users to "find a way to make it smaller").

### ⚠️ `路径` can be `null`

That is "**a new document not yet saved**" (`Document.path` is `string | null`). It counts as Markdown
— what Nota creates **is** a Markdown document, it just has no name yet; but **the size rule still applies**:
Pasting a 2-million-character document from the clipboard will still drag the editor down, regardless of whether it has a name.
⚠️ Writing it as `认文件类型(路径)` will **crash** (`null.split` throws an error), and the crash location is in `App.tsx`'s
rendering — the whole UI goes white, with no visible connection to "file name".

### ⚠️ `实际模式`: downgrade overrides user settings, and all three tiers are overridden

The right half of `split` is a **read-only Milkdown**, and large files lag on it just the same; non-Markdown files
are parsed incorrectly on it just the same. So after downgrade it is always `source`, not "turn off the right half of split".
⚠️ When composing this function, **only handle the rules** — the step "user manually switches mode once to clear the downgrade" is not in the pure function,
and as of 2026-10-07 it is no longer in `App.tsx` either: it moved together with the mode preference into the hook in the next section
(`设模式`), see that section for the rationale.

---

## `src/ui/useFileKindMode.ts` (234 lines)

**Which mode should this document be opened in** (created 2026-09-28): wires the two pure rules from the previous section into React.
⚠️ **As of 2026-10-07 it is also the home of "the mode tier the user selected"** (the preference is no longer persisted, see below).

```ts
export interface 出口 {
  模式: ViewMode;                    // 实际该用的（过完降级）
  偏好: ViewMode;                    // 用户自己选的那一档（没过降级）
  设模式: (m: ViewMode) => void;     // 身份稳定；改偏好 ＋ 解除当前这一份的降级
}
export function useFileKind(输入: 输入): 出口
```

⚠️ **The two "modes" are not the same thing; `ui/useDocuments.ts` wants `偏好`**: it asks
"does the user want WYSIWYG" (which determines auto-pairing etc.), and has nothing to do with "whether this document is currently downgraded".

It only does the two things that cannot be done in a pure function; **none of the criteria are here**:

### ⚠️ 1. Judge only once per document

One of the criteria is **how long the document is**, and the length **changes** — the user types in the body, and a 990,000-character
draft crosses the threshold a few minutes later. If it followed the change, the symptom would be **the editor switching itself to source mode while you write**: the cursor jumps
into another component, the undo stack is replaced, and whether the half-sentence you just typed is still there is anyone's guess. The user's explanation for this would not be
"my file is too large", but "**Nota is acting up again**".

So the judgment is made at **"the moment this document is opened"**; closing and reopening re-judges once — that is not "the same moment", and
the user has already expressed "start over" once through the action of "close and reopen".

⚠️ `判过` (judged) and `降级表` (**only holds downgraded ones**) **are not the same thing**: those whose conclusion is "no need to care"
are only in the former. Reaping and judging **written in the same effect** is intentional: both read the same "which are currently open
", splitting into two effects would cause "closing a document" to be handled twice, and their execution order is not guaranteed.

### ⚠️ 2. The notice bar pops only once, when it becomes the foreground document

When five files are dragged in at once, only the foreground one is visible; popping one for each of the other four would be spam; and when the user switches to it
is exactly when he needs to know "why is this in source mode".

### ⚠️ 3. User manually switching mode = clearing this document's downgrade

The downgrade **overrides** the user's setting, so this exit must exist, otherwise the user will encounter: the menu's "WYSIWYG" has a
✓, I click "WYSIWYG", **and it does not budge**. That locks the user out — far worse than "the wrong mode was chosen on open".

The exit is `设模式` (the slot on `出口`): the entry points where the user switches mode himself — the three items in the menu "View"
plus the `</>` in the bottom bar — all converge on it, and it does two things at once: **change the preference** + **delete the current document's downgrade**.
⚠️ Before 2026-10-07 these two things were separate (`App.tsx` wrote `updateSettings({ view_mode })` to disk,
`解除降级` was another path); now there is no disk to write to, and the two actions must be the same one — the symptom of splitting into two paths is
"switched mode, but this document is still in the downgrade table, and gets pushed back on the next frame".

After deletion `判过` still remembers it, so **it will not be judged back** — this is exactly the shape of "the user has the final say".
⚠️ Clearing is **per document**, not globally disabling the feature: after the user manually switches document A, dragging in another
`.py` still downgrades it.
⚠️ `设模式` must be **identity-stable** (read "the current document" via ref, keep the dependency array empty): it is one of the dependencies of
the entire `App.tsx` menu table, and every jitter rebuilds the whole table.

### ⚠️ 4. "Is this document Markdown" **does not come out from here**

That is **a property of the file** (`认文件类型`), computed on the fly by its consumers (`ui/EditorArea.tsx`) according to `activeDoc.path`
. If it came out from here, "whether it still counts as Markdown after the user manually clears the downgrade" would become a second answer — and
whether a `.py` in source mode should be Markdown-highlighted has nothing to do with "whether it was downgraded on this open".

### ⚠️ The default tier `wysiwyg` now has only one place (previously three had to agree)

Before 2026-10-07 the mode was stored in `settings.view_mode`, and the three frontend places each had a `?? "wysiwyg"` fallback,
and also had to align with the Rust side `ViewMode::default()` — the symptom of inconsistency is "during the few hundred milliseconds at startup a different
mode is computed, and the user sees a flash at the beginning".

Now that `useState<ViewMode>("wysiwyg")` is in this file (the first line of `useFileKind`),
**there is no second place**: settings has no such slot, the Rust side has no such field, and `useDocuments` uses `偏好`
and no longer falls back itself. ⚠️ Precisely because of this, the user's 2026-10-07 request "**default startup as WYSIWYG**"
is guaranteed by the initial value of this `useState` in one sentence — **every startup begins from it**, and switching to source last time does not affect it
(the mode is not persisted at all). Manual test in `docs/06` (restart must be WYSIWYG).

---

## `src/ui/useAppEvents.ts` (168 lines)

The two application-level effects (moved out of `App.tsx` on 2026-09-26): **events pushed from the host** +
**active document changed, must tell the backend**. ⚠️ Not merged into `ui/usePlugins.ts`: that one manages the three plugin things
(manifest / panel / menu items), these two are unrelated to plugins.

### Which channels are subscribed

| Channel | What to do upon receipt |
|---|---|
| `nota:notify` | `onToast(message, level)` |
| `nota:document-edit` | Apply `insert-at-cursor` at the selection or `replace-all` as one undoable transaction; unknown ops are dropped |
| `nota:second-instance` | Raise window + `openPath` (path handed over by the second process) |

### Criteria of the `nota:document-edit` section

```ts
if (p.id !== activeIdRef.current) {
  void refreshDocs();                         // Let a future tab mount with fresh text.
  return;
}
if (p.op === "insert-at-cursor") editorRef.current?.insertAtCursorPlace(p.text);
else if (p.op === "replace-all") {
  editorRef.current?.replaceAllFromHost(p.text);
  void refreshDocs();
}
```

- **Check the document first**: an insertion aimed at a non-active tab cannot be applied to the live selection; replacement still refreshes document metadata so the next mount sees the new text.
- **Then check `op`**: any unrecognized operation is discarded outright; `text` must never be inserted as a fallback.
- `insertAtCursorPlace` and `replaceAllFromHost` both dispatch real editor transactions, so normal editor history and the next debounced synchronization remain authoritative. The comparison table is in `docs/05` §5.2b.
- Shell `replaceAllFromHost` clears an active in-place change preview through the public editor handle before dispatching the replacement, uses a read-only fallback, and cancels the synchronization queued by that replacement. Disk reload and `documentChanged` use the same path, so neither can leave the preview filter or a trailing stale sync holding the old document.

⚠️ `activeIdRef` is a ref, not state: these two effects subscribe only once, and reading state in the callback would
always read the value at mount time (rationale written in the file header).

---

## `src/ui/useDocuments.ts` (632 lines)

**Document lifecycle**: open / new / save / close / reload from disk / tab switching and autosave
(moved out of `App.tsx` on 2026-09-25; before the move `App.tsx` was already 998 lines, only two lines from the hard limit.
"Tab switching and autosave" was added later the same day).

⚠️ What was moved **is an entire responsibility, not a few lines**: these five things answer the same question — **how the file on disk and
the document in the user's hands overwrite each other**. Save, discard, and reload are all on this line; only when placed together can the order and
their respective fences be seen.

⚠️ **`saveDoc` returns a boolean** ("did the save succeed"). `false` is "**nothing was written**" — "Save and Close"
closing regardless of this return value means replacing the user's file with the old one. ⚠️ The two texts of the three-way choice in the close flow (Save and Close /
Discard and Close / Cancel) are provided by this file (`extraLabel: "保存并关闭"` /
`confirmLabel: "丢弃并关闭"`).

⚠️ **`openPath` must stay on the return object of `useDocuments` in this file**, and its consumer (the startup effect of `App.tsx`
) is below — `useCallback`'s dependency array is evaluated at render time, and getting the order wrong means
`Cannot access 'openPath' before initialization` → **white screen**. This stayed in `App.tsx` for
a whole day, and was carried over as-is when moved.

⚠️ **`openPath`'s identity is also load-bearing, and this one has been stepped on** (evening of 2026-09-25): the startup effect's
dependency array holds `openPath`, and "command-line files are opened only once at startup" is achieved precisely by its **identity staying unchanged**.
But `refreshDocs()` does `setDocs(新数组)` every time — so any function in this file that **captures `docs` in a closure**
will have its identity refreshed too; once the jitter reaches `openPath`, the effect will **rerun repeatedly and reopen that file
over and over**. The implementation is `docsRef`: `saveDoc` / `切换文档` read the list from a ref,
**do not put `docs` in the dependency array**. The field symptom ("after creating a new document the active tab jumps back to the original file") and the CPU numbers
measured in that A/B are in `docs/07` §4.

⚠️ Steps and failure semantics (**force** one sync from the editor before saving, canceling the dialog **does not count as an error**, both dialogs'
suffix tables include `mdx`) see the App.tsx table below — those descriptions are still valid, only their location is now in this file.

⚠️ **As of 2026-09-28 `loadDir` / `openFolder` take the current semantics when fetching the tree** (`ui/tree-options.ts`),
and the dependency array holds that **string fingerprint**, not `settings` — same reason as `所见即所得` above
(`settings` creates a new object every time settings refresh, and `loadDir`'s identity would jitter along).

---

## `src/ui/useAutosave.ts` (98 lines)

**The timer half of autosave** (2026-09-25): `autosave_seconds` decides on time whether to write to disk.
⚠️ **It only handles "whether to save", not "how to save"** — writing to disk goes through the passed-in `saveDoc`
(the `useDocuments` one, the same path as `Ctrl+S`); writing a separate save logic here would make the two paths
diverge sooner or later, and the diverging one would not report any error.

⚠️ The criterion is **N seconds after typing stops** ("save every N seconds" would write to disk twenty times during ten minutes of continuous typing). Three **intentionally left
openings**: documents never saved are not saved (would pop "Save As", and popping a file dialog at midnight is worse than not saving), not dirty not saved
(⚠️ cost recorded honestly: `dirty` is provided by the backend and refreshes only every 300 ms, so "type the last character and switch away immediately"
may not be detected; in that case the change is still in the editor and tab switching syncs it, but **the copy on disk is still the old one**),
no retrying like crazy after failure (a failure also counts as "just active", so the next attempt is at least N seconds later).

⚠️ **The dependency array contains only `seconds`**: the wiring object is created anew on every render, so putting it directly in the dependencies means rebuilding the timer every frame,
hence reading via ref (same as the callbacks in `EditorPane`). ⚠️ The caller must wire the return value ("record one activity")
to the editor's content-change path (`EditorPane`'s `onActivity`), and **must not** change it to polling
`editorRef.getMarkdown()` and comparing — that copies the entire document every second to find "whether it changed".

---

## `src/ui/useClipboard.ts` (164 lines)

**The four clipboard items** (moved out of `App.tsx` on 2026-09-25): copy / cut / paste + **copy as Markdown**.

⚠️ **The fourth is not the same kind as the other three**: the first three read the **selection** (via `editorRef`'s selection commands),
"Copy as Markdown" takes the **entire source** (`getMarkdown()`) — it does not look at where the cursor is. The file header therefore
has a separate section, lest later readers think a "copy selection as Markdown" was missed.

⚠️ When `getMarkdown()` returns `undefined`, **return silently** (the editor is not mounted yet), no toast —
that is not something the user did wrong.

---

## `src/ui/useImmersive.ts` (184 lines)

**Immersive mode: focus + fullscreen** (moved out of `App.tsx` on 2026-09-25). The two modes are combined into **the same property**
`data-zen`, and the shell recognizes only this one property.

⚠️ **Collapsing is `display:none`, not unmounting**: the sidebar page, the plugin bar page, and open tabs are all still there.
Unmounting would mean "the page I was just looking at" has to be fetched again after exiting immersive mode, and slow APIs would flash.

⚠️ **Fullscreen reads the window, does not keep its own record**: the truth of the state is in the operating system, and this file only **mirrors** it back
(`isFullscreen()` once at mount + `onResized` subscription). The symptom of keeping a local boolean is
"the user pressed `F11` or the window manager went fullscreen itself, and the ✓ in the menu is still wrong".

⚠️ **`有浮层` must be listed one by one at the call site** (`settingsOpen || confirmReq !== null || …`),
not just pass a pre-combined boolean — that would squeeze four unrelated states into one at the call site,
and when a fifth overlay is added in the future, what gets changed is `App.tsx` rather than here. **When an overlay is present, Esc belongs to the overlay**
(exit immersive yields), otherwise Esc exits immersive.

⚠️ **Toast once when entering immersive** (`ttlMs = 6000`, the default 3.2 seconds is too short — that sentence needs to be read once),
stating the way out clearly: focus / fullscreen / both at once each have their own text. ⚠️ Only pop on **entering**, not on exiting —
the collapsed menu bar is exactly the only place in the UI that states the way out, and the pop timing is the moment "the way out just disappeared".
⚠️ The text promises "move the mouse to the top of the window to bring back the menu bar", **not "click again to exit"**:
that 6px narrow strip only slides the top bar back; to actually get out you still have to click the menu (or press `Esc`).

⚠️ **F8 / F11 cannot be verified with synthetic keypresses on this machine** (Xvfb's keymap has no F-key mappings),
so the menu and Ctrl+Shift+L path is used (the same batch of handlers). This limitation is recorded in `docs/06`.

The styling half is in the "Immersive Mode" section of `styles/app.css` (the 6px sensing strip in `--zen-peek`,
the hover detection is on the **ancestor** `.zen-top` rather than on the toolbar, to avoid jitter); for how the two halves fit together, see `docs/04` §2.10.

---

## `src/ui/useToasts.ts` (47 lines)

**The toast's host** (moved out of `App.tsx` on 2026-09-25; this file was 958 lines at the time): the `toasts` array ＋
`toast(msg, level?, ttlMs?)` ＋ `dismiss`。

⚠️ The text is still supplied by the caller as before; this only handles "when it disappears". That rule has two counterintuitive branches:
`error` stays for 8 seconds (the other 3.2 seconds), and **`ttlMs === 0` does not auto-dismiss**—it is for toasts that "describe a state, not
the thing just done" (e.g., failing to read settings at startup).

⚠️ **Not a single line of styling is here**: all appearance is in the "Toast" section of `styles/app.css` (table in `docs/04` §2.6),
`ui/Toasts.tsx` only draws. This is also why the toast no longer piles component selectors into `app.css`.

---

## `src/ui/useForceFocus.ts` (126 lines)

**Wiring for forced focus** (2026-09-26): subscribes to `nota:focus-state` ＋ `get` / `start` / `stop` / `ack`
four commands, and additionally exports the pure function `说时长(毫秒)` (`mm:ss` / `h:mm:ss`, `Math.max(0, …)`—**negatives also display as 0:00**,
can the balance be deducted into negative? It shouldn't be, but the display layer shouldn't trust upstream).

⚠️ **The state has two kinds of "empty"**: `null` (not yet fetched) and `running: false` (fetched but not running).
Merging them into a single "not running" would make the UI draw a cell of `0:00` balance at the instant of startup—`FocusMeter`
renders only when `running`, precisely for this reason.

---

## `src/ui/FocusMeter.tsx` (75 lines)

**The balance cell in the status bar**, read-only. ⚠️ **When not running, the whole cell is absent** (not showing `0:00`); each of the three stages has its own color and
`title` description. ⚠️ It **redraws every second**—this is also why the settings page shows not a single character of session state (the same value displayed in two places
＝ two places redrawing every second), see the `ui/settings/panes/FocusPane.tsx` file header.

---

## `src/ui/FocusAlarmWindow.tsx` (94 lines)

**The alert window's tree** (the root of `windows/focus-alarm.html`, see the branch in `src/main.tsx`):
a full red screen ＋ large white text ＋ `I'm Back`.

⚠️ **It does not `close()` itself**: the file header says "this window **waits for the host to close it**; nothing is done here, and in particular **do not**
`close()` yourself". Closing is in `focus/alarm.rs::对账`—**both sides waiting for the other** is exactly the shape of BUG-41,
so this comment and the implementation over there must be read together.
⚠️ Esc and the button go through the **same** `ack`; ⚠️ once pressed, the button locks to "Heading back…" (to prevent double-clicks, and also to prevent the illusion of "I pressed it
but it didn't actually take effect").

---

## `src/ui/useFocusAlarmSound.ts` (165 lines)

**The alert sound**, synthesized in the frontend; this is the **primary path** (the host's `系统提示音` is a fallback, not the main approach).

- **Why in the frontend**: for the host to make sound it must first synthesize a WAV, write to disk, then find a player—all three must handle platform differences;
with Web Audio it's a few lines, and the timbre can be tuned on the spot. What the user wants is "shrill", and that's a matter of **the ear decides**.
- **Timbre**: a square wave (richest in harmonics, sounds "sharp") × alternating between 880 / 1245 Hz,
jumping every 0.22 seconds, 11 jumps total ≈ 2.4 seconds—the rhythm of European-style building alarms, ⚠️ **not a single "beep"**.
Volume capped at **0.28**: any louder and it will **clip** on laptop built-in speakers, sounding distorted rather than louder.
- ⚠️ **WebKit may suppress `AudioContext` without a user gesture**: so when starting focus, first call `预热音频()`
(that's a real gesture); if it still can't play, `响警报` returns `false`, and the caller falls back to calling `nota_focus_beep`.
- ⚠️ **Only mounted in the main window**: that `emit` is sent to all windows; mounting it in the alert window too would play the same alarm twice.
- ⚠️ **On this machine (Xvfb without a sound card) "is there sound" cannot be verified**—what is verified is only "this path ran and threw no exception".

---

## `src/ui/useFocusIntro.ts` (111 lines)

**The first-time explanation for "Forced Focus"** (2026-09-26). Requested by the user by name; the original words are in the file header:
clearly tell the user what system permissions this may use, guarantee that no data is stolen, and explain "you can bypass it at any time,
but then it loses its meaning".

⚠️ **It is not politeness, it is a necessary condition**: this mode pops up a **always-on-top, fullscreen, focus-stealing** window over whatever program
you are using. Popping it up without explaining beforehand is the behavior of malware; explaining first and then popping it up is the user's own signature—
the entire difference lies in this dialog.
⚠️ **The criterion is `settings.focus.introduced`, and it must be persisted**: if it's only in memory, it blocks every restart,
and users quickly learn to dismiss it with eyes closed. ⚠️ **Cancel ＝ do not start** (not "close a prompt").
⚠️ The same text also has a `Note` at the end of `FocusPane.tsx` (the "can still look it up afterwards" copy); **change one place, change both**.

---

## `src/ui/settings/panes/FocusPane.tsx` (180 lines)

Preferences page nine "Forced Focus" (**the single source of truth for order is `ORDER` in `SettingsDialog.tsx`**: File / Editor / Image / Markdown / Export / Appearance / Document Theme / Shortcuts / **Forced Focus** / **Extensions** / General). ⚠️ **A settings page for a core feature, not a plugin's**. Five groups: Account / Weight /
Grace / Alarm ＋ the `Note` block at the end.

⚠️ **The easiest thing to get wrong on this page is the copy**: "Total focus duration" is not "how long to sit this round", it is **the account's cap**;
"Alarm duration" is not "how often it rings", it is **how much is given at the start**. Describing them as timers is equivalent to telling the design of this feature
backwards—so each one's `description` is not decoration.

⚠️ **The "These apps don't count as slacking" cell is grayed out, and it is not "not done yet", it is "decided not to do"**:
the user explicitly cut it on 2026-09-26 ("No need to open the grace list. Just delete this feature, outright"), and the field has already been
cleanly removed from `settings/focus.rs`. Keeping it rather than hiding it is to **tell the user "you can't find this path not because you
didn't find it"**. ⚠️ Its **difference from the `ExportPane::选择…` / `FilesPane::恢复草稿` cells is in `title`**:
those three cells say "not yet implemented" (will be done), this cell says "decided not to do" (won't be done)—if written the same, users will keep waiting for it.

---

## `src/styles/focus.css` (171 lines → third block added 2026-09-27)

Forced Focus styling in **three blocks**: **the status bar cell** (`.status-focus*`, borrowing the `app.css` status bar set,
so it must come after `app.css`) ＋ **the entire alert window tree** (`.alarm-*`, drawn in **another window**,
which has no main-window shell and nothing competing with it for priority) ＋ **the summary box after finishing** (`.focus-summary*`,
added 2026-09-27, must come after `overlay.css`).

⚠️ Colors always go through the variables in `theme.css`, **with the sole exception of the alert window block**—the red screen means "something happened",
and should not follow the user's UI theme.
⚠️ The "drifting" cell uses `--warn` (yellow) rather than `--danger` (red): yellow is "heading that way", red is "it has already happened".
If both stages were the same color, users couldn't tell the difference between "I can still be saved" and "it has already rung".
⚠️ **The summary box family uses two classes** (`.confirm-dialog.focus-summary`) rather than relying on import order:
the `gate.css` style bets correctness on `main.tsx`, and fails silently when that breaks.
⚠️ **BUG-44** (fixed 2026-09-27): `max-width` in `.alarm-card` was originally `22ch`, while `ch` measured
the **card's own** font size (inheriting `body`'s 15px), but the title was `clamp(2.5rem, 9vw, 7rem)`—
on an 800-wide screen the title is 72px, the card only a bit over 160px, and after subtracting its own `padding: 0 5vw`
(below `border-box` is subtracted from `max-width`), only a few dozen pixels remain for text: **the title one character per line
stacked vertically, the button pushed out of the viewport**. Now it follows `--alarm-title-size` (`calc(… * 9)`),
**card width and title font size from the same source**, no more guessing on either screen size.

---

## `src/ui/focus-summary.ts` (265 lines)

**The readings of one focus round and that card** (added 2026-09-27, requested by the user: "Do the summary feature after focus mode ends,
i.e., display the situation of this focus session, and also support export like an ECG").

⚠️ **Not a single line of the host was changed, and this is intentional**: the snapshot broadcast every second by the timer thread already contains **all the accounts** of this round;
（`elapsed_ms` / `focused_ms` / `away_total_ms` / `alarms` / `balance_ms`），
what's really missing is only **a curve**—and that curve is accumulated from "the one balance per second".

Three criteria (each has a "wrong but no error" symptom):

| Criterion | Symptom if wrong |
|---|---|
| **After the sampling cap of 900 (= 15 minutes), double the interval, and for adjacent points take the one with the larger balance** | Taking the average / the latter would **round off** the two sharp corners of "drained empty / filled full"—and those two sharp corners are exactly what this curve is meant to convey. The cost is that "drained to the bottom" may be recorded as "not yet at the bottom", so the card also has **alarm count** as a criterion |
| **The denominator of the focus rate is "focus ＋ away"** | Counting the **alarm-frozen** segment into the denominator is equivalent to lowering the focus rate because "the alarm rang"—yet the alarm is precisely the evidence that he **came back** |
| **When the denominator is 0, return `null` rather than `0%`** | Drawing `0%` says he never focused once, which is a lie; that cell on the card draws a dash |

⚠️ The time at the top right of the card goes through **a single format string** in `t()` (`{0}年{1}月{2}日 {3}`), not `if` written per language
(the same technique as the writing statistics card); hours and minutes are **zero-padded here** before being passed in. ⚠️ `subtitle` is the literal
`"Focus Session"`, **not passed through `t()`** (English small text, same as `plugins/stats/main.lua`).
The **34** test cases are in `tests/focus-summary.test.ts` (⚠️ running them requires `--alias:@=./src`).

---

## `src/ui/useFocusTrace.ts`

**This round's trajectory ＋ handing over the summary at the end** (added 2026-09-27). Accumulates the one snapshot per second into a balance curve,
and at the moment `running` drops from true to false, creates `总结` and hands it to the upper layer.

⭐ **Why it must be accumulated in the frontend**: the host's `nota_focus_stop` **clears the ledger into an empty snapshot**
(`focus::停下` → `快照::空()`), so "how this round actually went" can only be kept **before** it ends.

⚠️ Three pitfalls are written in the file header: **store the curve in `useRef`** (otherwise `setState` runs in vain every second, and `setState` entering the dependencies will
**turn into an infinite loop**—`记一笔` returns a new array for the same second) · **the `在跑` ref is a patch for "the empty snapshot
fired at mount"** (without it, you're judged as "just ended" the moment you enter, and the summary pops up on the spot) · **after `收起`, `结算`
must be cleaned up**. ⚠️ It **doesn't know about the card**, it only hands over a `总结`.

---

## `src/ui/FocusSummaryDialog.tsx`

**That report after a round ends** (added 2026-09-27): five cells on the left (round duration / focus / away / alarms /
focus ratio), share card preview on the right, three buttons at the bottom (Save share image / Copy share image / Got it).

⚠️ **It is not of the `useDialogs` family**: those four boxes (confirm / input / image / Emoji) all "ask a question,
wait for an answer" (`askXxx` returns a Promise, `answerXxx` fulfills it), whereas this box **asks nothing**—
it is a report you read and dismiss; forcing it into that Promise shape would require inventing a return value nobody reads.
So it is held directly by `App.tsx` (the `结算` given by `useFocusTrace`), **not going through `askXxx`**.
⚠️ The shell borrows `.confirm-*`, but `role` is **`dialog` rather than `alertdialog`**: the latter is "interrupt you,
must answer", whereas this one is the **receipt** after the user themselves pressed "Stop focus".
⚠️ **Only handles `Esc`, not `Enter`** (Enter is left to the button itself: focus on "Got it" closes,
focus on "Save share image" saves the image). ⚠️ **In `App.tsx` it must come before `useImmersive`**—
`有浮层` must be counted into `专注总结`, otherwise pressing `Esc` with the box open would exit immersive mode along with it.

---

## `src/ui/ShareCard.tsx`

**The single implementation of the share image block** (extracted from `ui/PanelBody.tsx` on 2026-09-27).

⚠️ **There is only one reason for extracting it**: the Forced Focus summary box needs to share the same "save / copy", and that box
**is not a panel** and cannot reach the private components in `PanelBody.tsx`. After extraction, the class names in `.panel-share*`
are unchanged (still in `share.css`).
⚠️ Two reasons carried over verbatim from the original place: **the result stays in place rather than a toast** (the user is staring at that image,
a toast would disappear on its own) · **clipboard is best-effort, ask capability before doing**.
⚠️ `useCardPalette` uses `MutationObserver` (watching `data-ui-mode`)—when the theme changes,
that image changes color along with it.

---

## `src-tauri/src/mcp/mod.rs` (10 lines)

> **2026-11-07 superseded:** this file is now a private module gate.
> The public MCP server, `--mcp` transport and socket handshake no longer
> exist. Host Control in `dev_bridge.rs` is the only external developer API.
> The paragraphs below describe the removed implementation and are retained
> only as historical design notes.

**MCP server: let AI clients reach the Nota the user currently has open** (added 2026-09-27).

The protocol is **deliberately plain**: one JSON-RPC 2.0 per line over stdio (separated by `\n`, **not** LSP's
`Content-Length`), with only four methods: `initialize` / `ping` / `tools/list` / `tools/call`.
The tool list is in `mcp/tools.rs`, and the host capabilities are in `mcp/host.rs`.

⚠️ **Three outcomes, one command** (`nota --mcp`, criterion in `cli.rs::要开_mcp`).
⚠️ **The policy changed on 2026-09-29**: `--mcp` **never opens a window** (the old approach of "if none is running, become that
Nota yourself" is exactly the user-reported "keeps creating new windows", numbered **BUG-55**, `docs/07` §2):

| Scenario | What this process does |
|---|---|
| **A Nota is already running** | **Does not open a window, does not become the owner**, only turns itself into a pipe (stdin ←→ `nota.sock` ←→ that instance), and after finishing `exit(0)` |
| None is running (cannot connect) | ❌ **Does not create a window, does not grab the single-instance slot**: `stderr` says "Please open Nota first", **exit code 2** |
| Session drops mid-way | Same as above, **exit code 3** |
| Another process connects | `single_instance.rs`'s receive thread recognizes the secret handshake (`MCP暗号`, `\0nota-mcp\n`) and hands it to `服务流`, serving MCP **in the instance that is running** |

⚠️ **The first one is the point of this feature**: having `--mcp` always start a "headless Nota" is the easiest,
but that instance has **not a single document** in hand—what the user is writing is in another process, and what the AI sees is an empty editor.
⚠️ The cost is recorded honestly: **when forwarding fails, there is no longer such a thing as "open one for you"**, because that is exactly the shape of that bug
(the MCP client sees the server gone and starts another, and when the client exits we **deliberately don't close the window**, hence "whack-a-mole").
⚠️ `接上()` returns the enum `结局` (`会话跑完` / `没人听` / `会话断了`) and **not `Result`**:
in the old style `Err` could not distinguish the latter two, and the caller read both as "then just open one myself". ⚠️ In the same batch, removed
`mcp::起` (the half that serves stdin/stdout in-process) and the `setup` ⑨ cell: it is unreachable today.

⚠️ The corresponding frontend cell: `DocumentChangedPayload.origin` has an extra `"mcp"`
(`ui/useAppEvents.ts` replaces the entire document modified by the AI).

---

## `src-tauri/src/mcp/host.rs` (212 lines)

The few **host capabilities** that MCP needs, collected into a `宿主` trait (2026-09-27).

⚠️ **Extracting the trait is not for "being able to plug in other hosts in the future" (that's speculation), it's for testability**:
the real implementation needs `AppHandle`, which cannot be constructed in unit tests (needs a real `App` / event loop).
With this layer, the whole tool set of `mcp/tools.rs` can run against a **fake host**.

⚠️ Hence a discipline: **no second "ask the app directly" path may appear in tools**—if you want a tool to do one more thing,
add a trait method for it; bypassing the trait to touch `AppState` directly will become
the "green in unit tests, never run on a real machine" kind of half-green.

⚠️ Every real implementation lands on a path **something else is already using**: reading documents = `DocumentStore`
(the writing statistics plugin reads it too), while plugin and MCP writes share the undoable
`replace-all` edit intent instead of a whole-document `setMarkdown` replacement.

---

## `src-tauri/src/mcp/tools.rs` (492 lines)

MCP's **tool list**: the five tools `nota_info` / `nota_documents` / `nota_read` / `nota_write` / `nota_open`
(added 2026-09-27).

There is only one criterion: **this thing cannot be done, or is very awkward to do, without going through MCP** — an AI client can read and write files on disk by itself,
what it cannot do is reach **the very copy that is currently open in Nota** (it may not be saved yet, it may have just been half-edited, it may not even have a path yet).

⚠️ The three "wanted but not done in this version" items (the fine-grained editing kind) are honestly written in that file's header; they are not "considered and then decided against".
31 use cases (18 in `mod.rs` + 13 in this file).

---

## `src-tauri/src/plugin/export.rs` (323 lines)

**Turn an already-installed plugin back into a `.nota-plugin` package** (2026-09-27): `PluginHost::导出` / `导出默认名`.

The cause was the user's sentence "There is no extension management panel at all. Make one. It should be able to **import, export and uninstall** extensions" —
install (`plugin/install.rs`) and uninstall were already there; what was missing was export.

⚠️ This does **not conflict** with the sentence in `package.rs` that "packages are read-only": that one governs **building packages** (the author side, `tools/pack-plugin.py`,
which requires signing with a private key, and the private key must never enter the host); this one governs **gathering up as-is the copy already lying on the user's disk**, signing not a single byte.

⚠️ Two uses: built-in plugins (`origin == "builtin"`) **cannot be uninstalled**, so export is the only way to copy one out and modify it;
and backing up a self-installed plugin or sending it to someone else also goes through it.

⚠️ **The exported package contains nothing of the user's** — plugin settings (`plugin-settings/<id>.toml`, where the AI's keys live) and
plugin data (`plugin-data/<id>/`) **were never inside the plugin directory to begin with** (`paths.rs` keeps the three directories separate),
so this is not achieved by an exclusion list. Do not lose this property when changing this flow.

---

## `src/editor/video-view.ts` (193 lines)

📌 **2026-11-01**: image/video nodes gain two kinds of edit-time controls — an in-place warning for load failures,
and a direct delete button that appears on hover/selection. Both are registered in `editor/export.ts`'s whole-block deletion list,
and will not enter exported HTML/PDF.

**When the address in image syntax points to a video, render it as a player** (created 2026-09-28; the user's exact words
"…**image syntax pointing at `.mp4` as video**…are all simple little features").

📌 **From 2026-10-17 the same NodeView also handles local image display**: absolute/relative paths are first resolved to
local paths, then read into a data URL by `nota_image_data_url`; the Markdown source address stays unchanged.
`CreateOptions.文档路径` is used only to resolve relative paths; unsaved documents are not guessed at. Chinese paths, SVG
and the dev server no longer break images; image max width is constrained to the body column.

```ts
export const 视频后缀: readonly string[];        // mp4 / m4v / webm / ogv
export function 是视频地址(地址: string): boolean;
export const 视频视图 = $view(imageSchema.node, …);  // 一个 NodeView
```

### The specific problem it solves

`![](a.mp4)` today renders as `<img src="a.mp4">`, the browser cannot draw the image, and the output is a **broken icon**
plus the line of text `alt`. **And the Markdown source is correct** — this syntax is perfectly legal in other editors.
What is broken is the screen, not the file; so this one changes only the screen.

### There is only one criterion: the address's suffix

It does not check whether the file exists, how big it is, or sniff the first few bytes. Two reasons: ① that address in the editor
**may not be a local path at all** (`https://…`, `data:`, relative paths), and "does it exist" has no reliable answer at this
position; ② this repo already has one place that identifies type by suffix (`editor/file-kind.ts`),
so here we **reuse** its `后缀()` instead of writing "take what comes after the last dot" again ourselves.

⚠️ **First use `split(/[?#]/, 1)` to strip the query string and fragment**, then take the suffix — `a.mp4?t=3` and
`a.mp4#t=3` (the latter is Media Fragments, which the browser understands itself) are both common forms; without stripping, the suffix
would be read as `mp4?t=3`, the criterion fails on the spot, and the symptom is "**that kind of link with a timestamp won't render as a player**",
which looks like video support working only intermittently.

⚠️ That list is **deliberately short**: the **encodings** of `.mov` / `.mkv` / `.avi` are not guaranteed to be playable by WebKitGTK
(H.265, ProRes, various audio tracks); once accepted, the output is **a black box** — worse than a broken icon,
since a broken image at least still says `alt`. The reason is written on that constant; do not loosen it casually.

### ⚠️ Change only the screen, not the source

This goes through a NodeView (`$view(imageSchema.node, …)`), **not** by swapping the node type. Swapping the type would require taking over
**parsing and serialization** together (the same `![](…)` must be able to read and write), and that is managed by the preset's
`imageSchema`, with `editor/image-attrs.ts` having added attributes on top. The NodeView only takes over
"what it is drawn as"; the source is not touched by a single byte, and **the save path is completely untouched**, so the invariant
"open and save, bytes unchanged" is unrelated to this item.

- **The image branch** returns a **bare `<img>`**, with attributes **aligned item by item** with the preset's `toDOM`
(`src` / `alt` / `title`, empty strings written as-is) — the symptom of omitting one is "after adding video support, some image's
`title` is gone", which has nothing to do with video.
- **The video branch** wraps it in a `<span class="nota-video">`: selection highlight and `draggable` are attached to
the node view's **root**, so to have them land on the box, do not touch the video's own native controls.
- `update`, when **the category changes** (image ↔ video), `return false` to let ProseMirror rebuild — without writing
this, after the user changes `![](a.mp4)` to `![](a.png)` the screen **is still a player**.

### All three kinds of instances take effect, but the export path needs its own CSS

`editor/create.ts` is **the only place that creates instances**, so the editable and export offscreen instances both get this view. ⚠️ But `editor/export.ts` extracts the **rendered `innerHTML`**,
and that step **strips all class names beginning with `nota-`** — so the selector in `src/styles/video.css`
matches not a single thing in the exported HTML. The size constraint can only rely on **element selectors**, that is,
the line `video` in the three document themes (export embeds that CSS according to the current theme).
The symptom of missing one is "after exporting some themes the video is full-width", only noticed when sharing a screenshot;
the third group of `tests/video-view.test.ts` watches these three wiring points (`create.ts`'s `.use()` /
`main.tsx`'s import / that `video` in the three themes).

### ⚠️ Three things not verified

This repo's editor tests **have no DOM** (no jsdom, and no WebKit window in the headless environment), so
**whether clicking the play button plays, whether dragging the progress bar gets treated as dragging the whole node, and what shape it takes after going fullscreen** — these three
can only be checked by eye with a window open; the account is in `docs/07` item 87 and §4. ⚠️ If "clicking does nothing", one line can change it
(add `stopEvent: () => true` to that view), at the cost that **clicking no longer selects this node**;
the default is not to add it, to stay consistent with images — clicking an image selects it, and there is no reason for video to be different.

## `src/editor/text-handlers.ts` (75 lines)

**That chain of nested text handlers at serialization time** (split out of `create.ts` on 2026-09-27):
`文本处理器链(原文)` nests **six layers** — leading pipe / **`$` in body text** / lone tilde / leading equals /
space after an atom / leading hash. ⚠️ **The second layer was added 2026-10-04** (`math-delim.ts`'s `不转义美元`,
see `docs/07` BUG-59).

⚠️ It was split out not mainly because of line count (that `.config()` pushed `create.ts` to 1011 lines, breaking the hard line in `docs/09` §4),
but because **the reasons for these layers, the care taken with their order, and "it can only be attached to `handlers.text`; attaching it to the `$remark` plugin is a silent no-op"
are one and the same piece of knowledge**; scattered through `.config()` it is actually harder to understand.

⚠️ The order can be changed (the six criteria do not intersect), but after changing it you must rerun `tests/table-pipe.test.ts`,
`tests/math-delim.test.ts` and `tests/atom-space.test.ts` — "looks non-intersecting" and "really non-intersecting" are two different things.

⚠️ The innermost layer relies on `prev.handlers?.text` (which is always present on the production path); **in tests you must pass
`defaultHandlers.text` in yourself**. As of 2026-12-13 that upstream handler is called only for text directly inside a GFM
`tableCell`: a literal pipe becomes `\|`, and literal backslashes before it are escaped too. Outside tables text remains literal.
The round trip is pinned by `tests/syntax-escape.test.ts`, including a raw pipe and an existing backslash before a pipe.

---

## `src/editor/table-pipe.ts` (276 lines)

**That extra backslash at the start of a line** (created 2026-09-27): a line of **body text** like `| 1 | 2 | 3 |`,
after switching once from WYSIWYG to source mode and back, gets a `\` added (the user's exact words:
"switching to WYSIWYG mode and back automatically adds a '\', and the table won't come out").

⚠️ That backslash **is not written by this repo**; it is `mdast-util-gfm-table`'s unsafe table
(`{atBreak: true, character: '|', after: '[\t :-]'}`) — the serializer **writes line by line**,
and when writing this line it cannot see whether the next line is a delimiter row, so it has no choice but to escape it unconditionally.

⚠️ **The criterion was changed once on 2026-10-04**: the first version was "put it back only if this paragraph physically occupies a single line" (the text node's value has
no `\n`, **and** no `break` among its siblings); after the user put two lines into **the same paragraph** (`| 1 | 2 | 3 |` + hard break +
`$ 你好 $`), **neither** held, so the disease persisted — **whether a table can be formed depends only on what the next line looks like,
not on whether this paragraph spans lines**. New criterion: **keep the escape only when "the next line looks like a table delimiter row"; put it back in all other cases**
(three tiers: looks like / definitely not / can't tell (keep)); when `state.stack` contains `tableCell`, never touch it
(the pipe in a cell is the delimiter). ⚠️ "Whether the next line looks like it" must compare **its original form as written in the file**; pre-erasing that `\`
would turn "a damaged file with both escaped" into a broken table whose first cell is glued into `| 1`.

⚠️ **The second half of the user's sentence is not about this backslash**: it gets eaten by the tokenizer as an escape, and the table still forms
(the last item of the fourth group of the same-named test pins down the actual measurement) — this layer fixes "**an extra character in the file that the user never typed**".
The root cause of the second half, "the table won't come out", is **BUG-51** (the input rule for typing the closing pipe silently withdrew), **already settled**.
The **39** use cases are in `tests/table-pipe.test.ts`.

---

## `src/ui/pluginText.ts` (136 lines)

**Those few human-readable sentences about a plugin in the UI** (created 2026-09-27): where it comes from, whether it is signed, whether the language matches,
what the capabilities are called, where the panel is placed.

⚠️ The cause was that the same sentence "self-installed · verified" had to appear on **two UIs** (the plugin sidebar on the right + the "Extensions" page in settings):
whoever copies a second version will thereafter have "change one place, the other doesn't move", and that kind of inconsistency **raises no error** —
the two UIs each say their own thing, and the user just thinks they misread.

⚠️ **Text only**: no JSX, no state, does not touch `api`; how it is laid out is up to the two UIs themselves.
⚠️ **All functions, not a module-level constant table**: at module-level evaluation time `t` is still the unsubscribed version;
also `tools/i18n-check.sh` counts `t("…")` **literally written** in the source; writing it as `t(表[id])` would be judged a dead key → gate FAIL.

---

## `src/ui/settings/panes/ExtensionsPane.tsx` (275 lines)

**The "Extensions" page** (created 2026-09-27; the **tenth** page in settings, placed between "Forced Focus" and "General").
The user's exact words: "There is no extension management panel at all. Make one. It should be able to import, export and uninstall extensions".

⚠️ The division of labor with the "Plugins" sidebar on the right is **diagnosis vs management**: that sidebar is the first place to look when something goes wrong
(sidebar width 260px, and with many plugins you have to scroll to read), while this page puts install / export / uninstall on one row,
with enough width to read through before deciding.

⚠️ Both sides use **the same data, the same batch of actions** (`usePlugins`'s `plugins` and `动作`),
so there will not be two sources of truth like "this sidebar says it's installed, that page doesn't yet".

⚠️ Of the three things, **only export is newly done in this round** (install and uninstall were already there and the right sidebar has always used them);
the host half is in `plugin/export.rs`; the text is in `ui/pluginText.ts`.

---

## The three frontend files removed in this round (2026-09-25)

| Used to be | Now owned by |
|---|---|
| `src/ui/useSlidev.ts` (312 lines) | **Plugin** (`plugins/slidev/main.lua`): session orchestration, probing, and polling are all the plugin's job. The host keeps only the mechanism (`src-tauri/src/devserver.rs`), and the frontend keeps only the **panel** (the page in the plugin bar, declared by the plugin itself via `register_panel`) |
| `src/ui/SlidevPanel.tsx` (164 lines) | The same "installed or not" shaped panel is now produced by the **plugin itself** (`kind = "buttons"` + `kind = "text"`), and the host side keeps only one caller, `PandocPanel.tsx` |
| `src/ui/SlidevPreview.tsx` (106 lines) | **`kind = "frame"`** in the panel DSL: the plugin declares a frame, and the host fills in the address (which can only point to **this plugin's own** devserver session) |

⚠️ **The criterion for this round is "ownership", not "line count"**: these three things had only one user, Slidev, from beginning to end,
and putting them into the host would amount to writing an implementation for a plugin. After moving them out, **the host has not a single mention of Slidev**,
and the next plugin that wants to do previews (for example, viewing exported HTML in a browser) follows the same path.
For the full rationale and trade-offs, see the "Slidev Preview" section of `docs/01-architecture.md`.

---

## `src/editor/select.ts` (337 lines)

**The "selection" family of commands** (newly created 2026-10-07): select current line / select current word / select current sentence / select word and delete
(`Ctrl+L` / `Ctrl+D` / `Ctrl+E` / `Ctrl+Shift+D`; in the menu these are the four items under "Edit → Select ▸").
The user's exact words were that they wanted these keys following Typora's habits.

⚠️ **The reason for a separate file is the same as for `insert.ts`**: the table in `command-table.ts` is a one-line-per-entry
**mapping**, whereas these commands must first look at which paragraph the cursor is in and then convert the "offset within the paragraph" into a document position—stuffing that into the table
would make it a list with an algorithm wedged in. The entry point is still only `command-table.ts`.

⚠️ **The three-layer split is so that the criteria can be tested** (this repo has no jsdom and cannot construct a real `EditorView`):

| Group | What it takes | Who can test it |
|---|---|---|
| `选词区间` / `选句区间` | A piece of **plain text** + a character offset | `tests/select.test.ts` (25 cases) |
| `行区间` / `词区间` / `句区间` | A **ProseMirror document** tree + a position | Same as above (one `Schema` is enough) |
| `选行` / `选词` / `选句` / `删词` | A `Editor` | Open a window and inspect visually (`docs/06` §5.55) |

The second group is a **thin layer of conversion** and must not do a single line more (just compensate for the difference in the first few characters of the block).

⚠️ **The first group is shared by both modes**: source mode has the raw Markdown in hand and could directly use CodeMirror's
`wordAt`; the reason for not doing so is that "the same key must select **the same thing** in both modes"—otherwise users will sooner or later
run into the kind of difference where "switch modes and the same word is selected differently" and no one can say whose fault it is (same as the point in `insertText`).
The source side calls **the same pair of functions** (`source-commands.ts`), only **limiting the range to the current line**
(a line in source mode is a line in the file). ⚠️ Therefore the "line" on the two sides **is not the same thing to begin with**: the source side
uses CM's own `selectLine`, **including the trailing newline**; the WYSIWYG side is a paragraph, excluding it.

⚠️ **Inline atoms must occupy one character**: inline leaves such as images, formulas, and hard breaks each occupy one position in the document,
while `textBetween` gives them an empty string by default—without compensation, the "offset within the paragraph" would be shifted throughout. So pass a `leafText`:
hard breaks get `"\n"` (sentence-boundary scanning must recognize it), and the rest get `U+FFFC` (a character that is a **word** but not sentence punctuation).

⚠️ **Code blocks get `null`** (`spec.code`): the cursor and selection in a code block live on the inner CodeMirror
(the NodeView of `code-block.ts`), and setting a selection "inside the code block node" on the PM side **lights up nothing on screen**
—the user presses the key and it feels broken. These keys inside the block belong to `code-block-cm.ts`'s own set.

⚠️ The two most commonly hit edge cases are both "the user is pointing at the one just finished, but the command goes to the next one":
- **Cursor right at the end of a word** (`hello|`) → selects the word **just passed** (in the half-open interval `[from, to)`, `位` is not inside the word,
and is recovered by rule 2 of `挑词`). ⚠️ This criterion is `<=`, not `===`: when there is more than one whitespace character, `===` misses.
- **Cursor right at a period** (`你好。|`) → takes **the sentence just passed**, including its own period (`往回一句`).

⚠️ **Sentence punctuation**: the Chinese ones + half-width `! ? ;` + `\n`; **commas and enumeration commas do not count** (they are phrase boundaries,
and counting them would degrade "select sentence" into "select up to the next comma"). Half-width `.` must **avoid decimal points** (`3.14`; without this rule
"select sentence" would break in the middle of a decimal, and that kind of error does not report an error—it just selects too little). ⚠️ Abbreviations (`Fig. 1`) are **not avoided**—
that would require an abbreviation dictionary, which this repo does not do; treating them as sentence ends is an acceptable deviation. ⚠️ Newlines are **not selected along with it**
(if selected, typing after selection would merge the next line up).

⚠️ **Word segmentation is delegated to `Intl.Segmenter`** (according to the runtime environment's default locale; this application has no concept of "document language"),
and if it cannot be constructed (some ICU builds throw), fall back to `词正则` (`\p{L}\p{N}_` joins into one segment—Chinese will join the **entire paragraph** into
one "word"). ⚠️ Precisely because the segmentation result **is provided by the environment**, test cases pin only ASCII, and for Chinese pin only "containment relationships".
`挑词` takes `Iterable` rather than an array: the source side feeds in the entire text, and **it should stop once found**.

⚠️ Empty ranges/`null` always **do nothing** (empty paragraphs, pure whitespace): dispatching an empty transaction would instead dirty the undo stack.
⚠️ `删词` (`Ctrl+Shift+D`) **deletes the existing selection when there already is one**, and no longer looks for a word—since the user has already selected something,
"moving the selection to a nearby word" would only make them delete the wrong thing on the second press (the criterion for that menu item is consistent with the keybinding);
the cursor lands at **the start of the deleted segment** (in Chinese writing, what is typed after deletion is often a new word, and staying in place is more stable than jumping away).

---

## `src/editor/move-block.ts` (235 lines)

**`Alt+↑` / `Alt+↓`: move the block containing the cursor up / down** (newly created 2026-10-07; previously the handlers for these two keys
were never wired up, and the `故意不摘` list in `key-conflicts.ts` was the placeholder reserved for them).

⚠️ If the cursor is in a **list item**, move that **one list item** (find the **deepest** list level); elsewhere move the **top-level block**.
The list case is **intentional**: list items are the thing most often reordered up and down, and "pressing `Alt+↑` in a list causes the **entire
list** to jump away" is the kind of error users cannot understand (on screen, clearly only one line of text moved).

⚠️ **Do nothing in tables**: the common semantics of `Alt+↑` in a table is "move this row up", and this repo does not implement row/column
movement (which would require recognizing cells and realigning that row); in this case, **doing "move the entire table up" is the worst**—the user wants to move
one row, but the whole table jumps away. So once `table` is recognized, return; clicking that menu item does nothing, which honestly matches "this case is not implemented"
(`docs/07` records this debt).

⚠️ **At either end, do not move** (do not wrap around, and do not report an error): wrapping around would let "hold the key and press repeatedly" send content to the other
end of the document, and the user cannot tell which press overshot; nor does the first list item move up and **fall out of the list** to become a normal paragraph
(that would be "promote the level", not "move up").

⚠️⚠️ **These two keys must be wired up themselves** (`建移动键位`), and must not wait for the global accel in `ui/useMenus.ts`:
**`baseKeymap` has already bound them to `joinUp`/`joinDown`** (merge two adjacent paragraphs, installed by the internal plugin `keymap`
of `@milkdown/core`), which runs first and merges `preventDefault()`, so the global
`if (e.defaultPrevented) return` (the real culprit of BUG-49) lets the whole key through—what the user sees is not "no response",
but **two paragraphs merged into one**, which is ten times harder to diagnose than no response (the same family as `Ctrl+U` in BUG-58). Use
`handleKeyDown` rather than the keybinding table in the `.use()` chain: in props order it naturally comes **before** the merge keybinding table
(same as `table-input.ts`), so there is no need to fight over priority. ⚠️ There are **two "recognized but do not move"** branches:
`event.defaultPrevented` (already handled by the CodeMirror inside the block) and **at the edge/in a table**—if let through,
`joinUp` would take over. ⚠️ During composition (`view.composing`), do not touch anything at all (same as `auto-pair.ts`).

⚠️ **Why split into two layers** (`算移动` pure arithmetic + `移动块视图` applying it): the same reason as `select.ts`—
`tests/move-block.test.ts` (20 cases) can pin down every boundary by hand-building a document with `Schema`.
⚠️ The three coordinates in the plan **belong to two different moments**: `删` is in original-document coordinates, while `插到`/`光标` are coordinates **after deletion**
(in one transaction, `Transform` does `delete` and then `insert`, so the basis for the second position is the tree after deletion).
The symptom of mixing them is "after moving down one position, the content lands one block away"—no error, just the wrong position.
⚠️ The insertion points at both ends follow **the neighboring block's height**, not the block's own: when moving down, the neighbor has moved forward by a full block's worth,
and writing it as `块.nodeSize` has the symptom that **when the two blocks are not the same height, the content lands inside the neighboring block** (the case where a paragraph crosses over a code block).
⚠️ Dispatch only **one** transaction: if split into two, pressing `Ctrl+Z` once would undo only half the operation.

⚠️ The criterion for the resulting selection is "whether the **landing point** accepts a text cursor", not "whether the moved block is a text block": if moving a list item
results in `NodeSelection` (the whole item highlighted), the user's next keystroke **wipes out the entire item**; at the other end, the landing point of an atomic block
(horizontal rule, entire table) does not accept text at all, and `TextSelection.create` would throw on the spot, so it is judged as
`NodeSelection`. `tr.scrollIntoView()` scrolls along with the moved block.

⚠️ In source mode, that key takes **a third path**: `source-commands.ts` calls CodeMirror's own
`moveLineUp`/`moveLineDown` (they are already in CM's table there, and do not conflict with `joinUp`).

---

## `src-tauri/src/spell/` (`mod.rs` about 470 lines + `native.rs` about 130 lines + `store.rs` about 340 lines + `tests.rs` about 160 lines)

**An independent backend for spell checking** (rebuilt 2026-10-11; the previous version only borrowed system programs, and before that borrowed the browser engine).
Three layers of division, explained on one page:

| Layer | File | What it manages |
|---|---|---|
| Engine | `native.rs` | **Pure Rust zspell** (compiled into the program): reads `.aff`/`.dic`, `check_word`, `suggest`. Process-level cache (building one dictionary takes 155 ms, checking 2000 words takes 0.2 ms) |
| Dictionaries | `store.rs` | Where to find them / which ones exist / how to install them (user directory + system directory + `.zip` import) |
| Interface | `mod.rs` | The `Backend` trait, the trade-offs between the two implementations, the user word list and "ignore", how to report failures, and the eight commands |

Three sentences from the user determined the shape of this version: "Spell checking **should not depend on the browser engine**, but should be a truly separable
kernel module" → the engine does it itself; "**zip packages are allowed**" (importing dictionaries); "the installer **does not distribute any
dictionary by default**" (following Typora's `❌ 词典数据不内置`).

⚠️ **The engine is compiled into the program, and dictionaries are data**—separating these two things is the most important cut in this version. The installer carries not a single
dictionary, so on a new machine with no system dictionaries installed, even English cannot be enabled; the UI states this honestly and gives three ways out
(system packages / import zip / copy into the directory), and **we do not download over the network like Typora** (the two disciplines at the top of `mod.rs`:
no network access; on failure give "unknown", not "misspelled").

⚠️ **Two implementations, one order**: if a dictionary for this language is available, use `native.rs` (0.2 ms); otherwise fall back to
`命令行后端` (starting a `enchant-2` / `hunspell` process). ⚠️ The reverse order would make **every keystroke
start a process**.

⚠️ **The user word list and "ignore" are two different things** (`加入用户词` persisted to disk / `忽略一个词` only for this run);
merging them into one would leave the user guessing every time they click. Both are **overlays**: a matching word is directly counted as correct without asking the engine
(`要真查的`), so it takes effect **immediately** after adding, with no need to rebuild the dictionary.

⚠️ **`清缓存` is easy to miss**: the cache is keyed by dictionary file path, so after the user imports a new dictionary that **overwrites a dictionary with the same name**,
it must be cleared; otherwise the symptom they see is "I clearly imported it, why is it still the same, and it only takes effect after restart".

⚠️ **Hyphenated words** (`Wi-Fi` / `e-mail` / `well-known`): in SCOWL's `.dic` there is not a single entry containing `-`,
so sending the whole segment to be checked is necessarily wrong. Therefore **the tokenization side** splits on `-` and does not check segments that are too short
(`src/editor/spell-check.ts::切词`); this layer checks whatever it receives.

⚠️ Suggestions (`suggest`) are **unstable** in zspell (`unstable-suggestions`), and the quality is mediocre
(measured `helllo` → `hello` ✅, `wrold` → `wold` ❌). They are only the first column of candidates in the context menu:
if unavailable, the list is empty, and it does not affect the judgment that "this word is wrong".

---

## Related documents

| What to look up | Where to go |
|---|---|
| Startup order, lock order, the two channels, plugin layering | `docs/01-architecture.md` |
| Field-level data structures, constants, the two sources of truth | `docs/03-data-structures.md` |
| Editor assembly and debounce/full-document replacement semantics | `docs/05-editor-bridge.md` |
| Known defects and backlog (numbers) | `docs/07-feature-status.md` |
| Capability table and how to write plugins | `docs/11-writing-a-plugin.md`, `docs/13-lua-api.md` |


## Inline review implementation

`src/editor/review.ts` owns block and inline diff policy.
`src/editor/review-prose.ts` applies the result as ProseMirror decorations and
widgets without changing the document. `tests/review-inline.test.ts` covers the
Unicode-safe text diff, insertion/deletion offsets, CJK and emoji boundaries,
and the large-input fallback.

## Markdown syntax and utility surfaces

| File | Responsibility |
|---|---|
| `src/editor/markdown-syntax-style.ts` | Detect the dominant source syntax for Setext headings, unordered markers and ordered delimiters. Settings provide fallback values, not replacements for syntax already present in the document. The resolver feeds remark stringify options during editor creation. |
| `src/editor/caret-ownership.ts` | Defines which inner text surface owns caret navigation. Inputs, CodeMirror and embedded source editors receive arrow, Delete, Backspace and composition events before document-level caret or table navigation handlers. |
| `src/editor/caret-commander.ts` | Dispatches caret commands to registered inner surfaces. Table navigation and document caret handlers ask this shared layer before consuming keyboard input. |
| `src/editor/math-view-registry.ts` | Register inline and block math NodeViews and the active-formula/boundary plugins. This keeps Milkdown plugin registration separate from the large NodeView implementation in `math-view.ts`. |
| `src/editor/math-view-dom.ts` | Builds the math NodeView surfaces and delimiter renderer. `math-view.ts` owns lifecycle and editing behavior; this module owns element creation. |
| `src/ui/AppSettingsSurface.tsx` | Mount the deferred Settings surface only when the embedded or standalone Settings workflow is active. |
| `src-tauri/src/editor_window_host.rs` | Owns the PID-scoped editor control channel used by standalone utility windows. It answers liveness checks, focuses the editor, and forwards update or quit requests to the editor renderer so save confirmation always runs in the owning editor. |
| `src-tauri/src/settings_window_host.rs` | Owns the owner-scoped standalone Settings reuse channel. A Settings process starts only when its owning editor is live, reuses only that editor's Settings process, and exits when the editor disappears. |
| `src-tauri/src/webview_security.rs` | Applies WebView2 DevTools and browser-accelerator availability from settings. Native DevTools shortcuts cannot bypass developer mode. |
| `src/ui/SettingsWindow.tsx` | Standalone Preferences root. It loads settings, applies appearance, and mounts the element inspector and selectable-interface-text bridge so developer tools work in the dedicated process. |
| `src/ui/AboutWindow.tsx` | Standalone About root using the same dedicated-window lifecycle as Preferences. It mounts `LanguageDevLayer` with the standalone entry's own toast surface, so About menu labels remain editable when About runs in a separate WebView. |
| `src/styles/dialog-close.css` | Theme-aware close control shared by dialogs and utility windows. |

| `tools/ui-hardcode-audit.mjs` | Component-style audit. Radius declarations must use shape tokens, except literal `0`, `1px` hairlines and `50%` circles; `max(...)` is rejected because it can reintroduce rounding under a zero-radius style. Hardcoded `px` font sizes are errors outside the intentionally unstyled debug log. Literal colors and shadows are printed as manual-review warnings. |
| `tools/architecture-audit.mjs` | Enforces the frontend dependency boundary: Tauri imports only under `src/bridge`, editor modules do not runtime-import UI modules, bridge only type-imports editor/UI, low-level i18n/styles do not import editor/UI, and the runtime import graph has no cycles. |
| `tests/extension-theme.test.ts` | Regression checks that AI conversation tabs, dock tabs, plugin badges and extension data surfaces use `--radius-*`, and that CDE and Windows 10 can force pill shapes to square. |

## 0.22.0-unstable module additions

| Module | Responsibility |
|---|---|
| `src-tauri/src/pinch_zoom.rs` | Linux GTK touchpad pinch capture and forwarding to the main WebView; no-op on other platforms. |
| `src/editor/math-options.ts` | Shared math renderer options. |
| `src/editor/mathjax-engine.ts` | MathJax 4 SVG/CHTML rendering, recovery, stylesheet injection and glyph fitting. |
| `src/editor/mathjax-runtime.ts` | Lazy MathJax engine loading and effective theme math-font detection. |
| `src/editor/knuth-plass/` | Measurement, CJK/Latin break rules, solver and decoration-only ProseMirror plugin for WYSIWYG line breaking. |
| `src/ui/useRecordingAssistant.ts` | Developer Mode recording commands and JSON export. |
