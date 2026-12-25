# 01 · Runtime Architecture

> Last synced: 2026-12-25

> **2026-12-25 (0.23.2-unstable):** the shell adopts Nota Core 0.23.2 for
> Markdown paste soft-break and escape preservation, inline math suggestion
> navigation and code-block spacing. The built-in macOS interface theme also
> adopts Puppertino-derived materials and controls.

> **2026-12-23 Force Focus removal:** the Force Focus account, alarm window,
> settings page, IPC commands, events, status-bar meter and summary dialog were
> temporarily removed. Historical references below are retained as design
> history unless explicitly marked current.

This document covers the **runtime**: how the process starts, where state lives, what each of the two channels provides, and at which layer plugins are assembled.
Per-file interface signatures are in `docs/02-modules.md`; field-level data structures are in `docs/03-data-structures.md`.

## Current cross-cutting boundaries (2026-12-20)

The desktop shell and Distribution Profile share one platform appearance
policy: official builds resolve `platform` to macOS, Windows 11 or Adwaita and
compile **only that native style and its font assets** into the package, while
organization profiles may select or lock one built-in style. Distribution
brand accents are scoped to that default style and never recolor user-installed
themes.

Startup guide visibility is a frontend policy, not an implicit first-run side
effect. The official profile opens directly into the editor; only explicit
organization onboarding modes enter the guide before or after the editor.
Usage notice and license content belong to About pages, while embedded code
editors and source mode share the Markdown line-number setting.

The current release source identity is `0.21.2-unstable`; `package.json`,
`src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` must remain identical.

---

## What This Is

**Nota** is a Tauri 2 desktop Markdown editor, WYSIWYG, with a **Lua plugin system**.

The most important design decision is: **the truth of the text lives in the frontend** (the ProseMirror document tree), while the backend holds a
**300ms debounced mirror**. This is not arbitrary; the rationale and cost are written in the file header of `src-tauri/src/document/mod.rs`
— read that section before changing any path where "the backend modifies text".

### Tech Stack

| Layer | What is used |
|---|---|
| Backend | Rust 2021 (`rust-version = 1.85`), Tauri 2, crate `nota_lib` |
| Frontend | React 19 + TypeScript 7, Vite 8, `@/` alias points to `src/` |
| Editor core | `@nota-md/core` 0.23 (Milkdown 7, ProseMirror, remark, MathJax 4, Mermaid 13) |
| Plugin runtime | Lua 5.4 (mlua 0.12, `vendored` + `send`), **one `Lua` state per plugin** |
| Shell | A single WebView inside WebKitGTK 4.1 (`webkit2gtk-4.1`) |

⚠️ The `send` feature of `mlua` **is not optional**: `Lua` must be placed into Tauri's managed state, and without it the entire
struct fails to compile, while the error message does not indicate that `send` needs to be added.

### Nota Core boundary

The editor is built and maintained as `@nota-md/core` in the separate
[`nota-core`](https://github.com/nota-md/nota-core) repository. The desktop
shell consumes the npm package, and the two repositories are versioned and
released independently.
Core has no direct dependency on Tauri, the Nota bridge, Nota UI or the
application i18n store. Those services arrive through `NotaCoreHost`.

The application Lua plugin platform is not part of Core. Plugin discovery,
installation, signatures, trust, permissions, enablement and updates remain in
the Nota host. Core only exposes programmatic editor composition.

The Electron probe lives in the Core repository, imports the built package and
runs without Nota or `mockIPC`. See `docs/16-nota-core.md`.

---

## Two Processes, Two Runtimes: Where the Boundary Is Drawn

```
┌─ Rust 进程 ───────────────────────────────┐   ┌─ WebView 里的 JS 运行时 ──────────┐
│                                           │   │                                   │
│  Tauri 外壳 + #[tauri::command] 命令层     │   │  App.tsx（状态编排 + 布局）        │
│  AppState（四把锁）                        │   │  EditorPane（Milkdown/CodeMirror）│
│  DocumentStore（文档镜像）                 │◄─►│  **编辑器里的文本 = 真相**（注¹）  │
│  Settings（设置）                          │   │  Sidebar / StatusBar / Toasts      │
│  PluginHost → worker thread → Lua state    │   │                                   │
│  磁盘、`git` 子进程                        │   │                                   │
└───────────────────────────────────────────┘   └───────────────────────────────────┘
        ▲                                                        ▲
        └───────────── 只有两条通道：invoke / event ─────────────┘
```

The clear side of the boundary:

- **Disk, settings files, workspaces, and the `git` subprocess exist only on the Rust side**. The WebView cannot obtain file handles
and can only request them via commands. In the CSP, `default-src 'self'` and `connect-src 'self' ipc:` also cut off the network.
- **Tauri APIs have one frontend boundary**. `src/bridge/ipc.ts`, `ipc-events.ts`,
  `ipc-language-dev.ts` and `platform.ts` are the only files allowed to import
  `@tauri-apps/*`. Editor modules use `bridge/debug-log.ts`, not the UI layer.
  `npm run audit:architecture` also rejects runtime import cycles and reverse
  editor/UI dependencies.
- **The DOM exists only on the WebView side**. The Rust side holds no widget tree (compare Folio: there it is GTK native widgets,
and both the host and JS must operate on the same tree, so Folio chose the host as the source of truth. Nota does not have this problem, and therefore
has no reason to move the source of truth to the backend).

The side of the boundary that requires care:

- **The only piece of data that "is briefly inconsistent" is the document text**. The frontend changes it → it is pushed to the backend only after 300ms.
All actions that "need to read the document" (saving, plugins reading the document, exporting) **must first force a sync**.
- **The payload of `invoke` is JSON**, not shared memory. The Rust structs and the
interfaces in `src/bridge/ipc.ts` are **two hand-copied definitions**; changing one side requires changing the other in the same batch — when they are inconsistent, `invoke` does not report an error,
it merely returns an object missing fields, and then throws an error at some `.map`.

**Update boundary**: the application update manifest is published as a `latest.json` asset for each Release; the host always reads
the GitHub Releases API to discover the latest prerelease and then reads its `latest.json` asset; the frontend can only trigger "check" and "install" and cannot pass a URL.
Installers are accepted only from official Nota Release addresses and are verified via SHA-256. macOS update packages additionally use `macapp-x86_64` /
`macapp-aarch64` ZIPs and require an Ed25519 signature whose public key is embedded at build time through
`NOTA_APP_UPDATE_PUBLIC_KEY`; builds without that key report a specific install blocker instead of silently accepting unsigned updates. Plugin update addresses are declared by the plugin manifest's
`[update] manifest`; one manifest can describe multiple plugins; network reads are completed outside the `plugins` lock,
and the final installation still goes through `.nota-plugin`'s existing signature verification and atomic replacement. Themes do not participate in online updates.
Only releases whose tag starts with `v` followed by a digit, and which contain
`latest.json`, participate in application updates. Test-only releases such as
`nota-core-electron-probe` must never block or redirect the update checker.

Application updates can be terminated during chunked download; after successful preparation for installation, the host schedules an external installer process, waits for the current
process to exit, then overwrites the installation and restarts. Windows NSIS uses `/S /UPDATE /R`: silent overwrite,
skip the old-version uninstall choice, and automatically launch the new version after installation completes. Release assets are re-uploaded by the final release task
in the order Windows x64, Linux x64, ARM64, index file, with `latest.json` fixed last.
macOS uses the same signed ZIP for both Intel and Apple Silicon: the installer rejects launches from `/Volumes` or App Translocation, verifies the bundle identifier, version and ad-hoc or Developer ID code signature, stages the verified `.app` beside the current one, waits for the old process, swaps the bundles, launches the new version, and restores the previous bundle if the new process exits during the startup window.

Since 0.8, the download layer also supports a user-configured `原前缀 => 替换前缀`. The rules are applied after the original address passes the official fence,
and the rewritten result must still be HTTPS or a local loopback; application updates and plugin updates share this path. Debug mode
has also changed to a runtime gate: clicking the version number five times in succession in "About" writes `general.debug_mode` to disk and immediately
opens the backend internal logs; only after it is enabled does "Advanced Settings" appear in the left column of settings.

The CSP **is written only in `src-tauri/tauri.conf.json`**; a second copy must not be written in `windows/index.html`
(the two policies would take effect simultaneously and conflict with each other). The current policy is:

```
default-src 'self'; img-src 'self' asset: http://asset.localhost data: blob: https: http:;
style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self';
worker-src 'self' blob:; connect-src 'self' ipc: http://ipc.localhost
```

These two places **are not written casually**; look here before changing them:

- **`asset:` / `http://asset.localhost`** (in `img-src`) are paired with
the `assetProtocol` switch in `capabilities` — ⚠️ **it serves images only**.
Fonts in themes **go through `data:`**, not asset; the reason is empirically established:
when wry registers `asset:`, it registers only `register_uri_scheme_as_secure`
and **does not register** `register_uri_scheme_as_cors_enabled`, while `@font-face` issues
a CORS-mode request; the result is that `document.fonts.load()` throws `NetworkError` and the font silently falls back to
the system font. The criteria and the empirical process are recorded at the top of `src-tauri/src/themes.rs`.
⚠️ Therefore **adding `font-src` back to `asset:` for the sake of "consistency" is wrong** — that entry is ineffective.
- **`'unsafe-inline'` in `style-src`** is a prerequisite for the development-mode document theme. When Tauri packages, it
injects a CSP nonce for inline styles and narrows the policy; when creating
`<style id="nota-doc-theme">` / `<style id="nota-user-ui-style">` at runtime, it must copy
the page's existing nonce (`styles/inline-style.ts`), otherwise the style element is in the DOM but
`style.sheet === null`, and the theme silently fails to take effect.
CodeMirror also injects its base and theme styles at runtime. Every `EditorView`
must pass `EditorView.cspNonce.of(pageNonce(document))`; otherwise WKWebView and
WebView2 block the scroller and gutter rules, detaching source-mode line
numbers from the content.
- **`https:` / `http:` in `img-src`** serve GitHub Markdown badges and remote images.
It allows only images, not scripts, iframes, or general network requests; when a document is opened for the first time, remote images
may still expose the access time and IP to the image server.

---

## Startup Order (`lib.rs::run()`)

This order **has a rationale**; every step in `run()` is annotated with why. The whole chain is:

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())       // ① 只装确实需要的前端插件
    .plugin(tauri_plugin_opener::init())
    .setup(|app| { /* ② 载设置 → 建共享状态 → 发现并加载插件 → manage */ })
    .invoke_handler(tauri::generate_handler![ …46 项… ])          // ③
    .on_window_event(|window, event| { /* ④ 焦点与销毁都按 label 分派（main / 警报窗） */ })
    .run(tauri::generate_context!())
    .expect("Nota 启动失败");                                  // ⑤
```

⚠️ **There are several steps before `.setup()`, and none of them are in the diagram above**. `lib.rs::配置_webkit_渲染器()`
(changed 2026-10-18) by default **retains WebKitGTK's DMA-BUF/GPU path**. On 2026-09-24, due to
random WebKit exits, `WEBKIT_DISABLE_DMABUF_RENDERER=1` was set by default, but real-machine use proved that this pushes
scrolling and typing in code blocks down to 15–30Hz. Now only an explicit `NOTA_SAFE_RENDERING=1` enters the old compatibility fallback;
if the user sets `WEBKIT_DISABLE_DMABUF_RENDERER` to any value themselves, the user is still fully obeyed. The container visual-inspection recipe
(`docs/06` §5) can still **additionally** enable `WEBKIT_DISABLE_COMPOSITING_MODE`; the two are not the same thing.

The Linux display backend is by default left to GDK for automatic selection; the startup log records
`display backend requested=… WAYLAND_DISPLAY=… DISPLAY=…`, to make it easy to distinguish native Wayland
from XWayland. The program does not force Wayland, to avoid losing the X11 fallback as well when the Wayland socket fails.
The development tooling `tools/open-window.sh` defaults to Wayland when the session has a Wayland socket,
and can be explicitly overridden with `--wayland` / `--x11`.

### ⓿ Startup Branching Before `Builder::build()` (Single Instance / `--new-window`)

Since 2026-11-07, the public `--mcp` client, the stdio MCP service, and the single-instance MCP secret handshake have all been removed.
The startup phase now decides only two things: whether a normal launch forwards arguments to an already-running instance, and
whether `--new-window` skips single-instance and creates an independent process. External development access is provided by the subsequently on-demand-started,
password-authenticated Host Control.

| Order | When it is taken | What it does | Why it is at this position |
|---|---|---|---|
| ⓿' `--new-window` | The user chooses "Open in New Window" | **Skips single-instance entirely**: this copy neither `connect` nor `bind` | The semantics of single-instance are "the second copy forwards its arguments to the first and exits", which is exactly the opposite of "the user actively opens another window". ⚠️ What is skipped is **grabbing**, not **receiving**: `nota.sock` still belongs to the first copy, and a third normal launch is still forwarded to **the first copy**. ⚠️ This copy does not hold the socket and cannot receive `nota:second-instance` |
| ⓿ Single instance | Every normal launch | `single_instance::claim()` → `Claim::First(listener)` keeps the receive thread / `Claim::Forwarded` exits / `Err` continues without single-instance | Must run before `Builder::build()` to avoid flashing an empty window. |

⚠️ **Both decisions land in `lib.rs` and are not moved into `single_instance.rs`**:
`single_instance.rs` is only responsible for "the second copy forwards to the first" and is not responsible for interpreting `--new-window`.

Utility roles (`settings`, `about`, and `debug-log`) bypass the main application
runtime. The debug-log role intentionally has no `AppState`, so the shared
`on_page_load` hook must guard state access with `try_state`; otherwise the
window panics before its ready handshake and appears not to open.

Build diagnostics default to the current timestamp and host. Release builders
that need deterministic embedded metadata can set `SOURCE_DATE_EPOCH`,
`NOTA_BUILD_HOST` and `NOTA_BUILD_PLATFORM`. These variables affect diagnostics
only; they do not change runtime behaviour.


### ② The Steps in `setup()`

**2026-11-07 developer bridge:** after `AppState` and the WebView are
available, setup creates `DevBridge`. If `debug_mode && dev_bridge_enabled`,
it starts the authenticated HTTP listener from the saved whitelist and port.
The listener is independent of the single-instance socket. A bridge start
failure is logged and does not prevent the editor from opening.

The bridge also exposes `input.play` to an authenticated DevKit client. The
backend validates the action count and text budget, then forwards the script to
the active WebView. The frontend converts it into focused editor input and
normal keyboard events. This is a developer-control path, not an extension API;
it grants no new Lua capability. Video capture and encoding remain outside
Nota and DevKit.

The authenticated bridge also exposes `input.record.start/stop/cancel`.
Recording runs in the active WebView, accepts trusted text, composition, key
and shortcut events, and returns the same action format used by playback.
Synthetic playback events are ignored. Screen capture and video encoding remain
outside this path.

The real-window pass verified that the default whitelist creates separate
`127.0.0.1` and `::1` listeners and that disabling developer mode removes both.

| Step | What it does | Why it is at this position |
|---|---|---|
| ① Load settings | `Settings::load()` | Plugins may need to read settings, so settings must exist first |
| ② Compute the **UI language** | Scan installed external pack ids, add them to the built-in candidate list, then call `lang::effective_language_from_candidates(setting, system locale)` → `application language` | ⚠️ **Computed once and never changed afterward**: plugins select their own text tables according to this language at load time; changing it at runtime would produce an intermediate state like "shell in Chinese, plugins in English". Therefore changing the language requires a **restart** (see §UI Language). Malformed external packs are skipped and logged; they cannot replace built-ins or `dev` |
| ②a Developer language overlay commands | `commands/language_dev.rs` is registered in the same handler list; the commands remain unavailable unless both developer mode and language-pack development mode are enabled | The persistent `dev` pack lives under the data directory and is loaded by the frontend after settings are available. It is deliberately not part of plugin language negotiation |
| ②b External language-pack commands | `commands/language_packs.rs` installs, lists, loads base translation entries and opens the ordinary language-pack directory | `data_dir()/languages/<id>/pack.toml` is validated host-side. The Settings language dropdown may choose an installed id, but plugin language negotiation still changes only after restart. The developer editor uses the entries command when its `dev` pack was based on an external language |
| ③ Create shared state + load plugins | Three `Arc<Mutex<_>>` → create the shared `PluginEventBus` → assemble `HostContext` (with `应用语言`) → `PluginHost::discover(resource_dir, &base)` | A plugin's `nota.ui.*` needs to emit events to the frontend, which requires `AppHandle` — so it **must come after Tauri is up**. ⚠️ At `general.extensions_enabled = false` the manifests are still scanned, but every plugin is represented as a disabled `PluginEntry`, and **not a single line of plugin code is executed**; toggling the master switch at runtime does not change the original `plugins.toml` per-item ledger |
| ④ Manage | `app.manage(AppState { documents, settings, workspace, plugins, plugin_events, settings_problem, app_lang })` | Both the command layer and `unload_all` obtain handles from managed state, so this must be done last. ⚠️ `AppState` is a **hand-written literal** — it **has no constructor** (the uncalled `AppState::new` was deleted on 2026-09-24; see `docs/02` for the reason). ⚠️ `app_lang` uses the **same value** as plugin loading (the one computed in ③), not a separately computed one |
| ⑤ Another **five** managed states | `DevServerState` (dev server) + `ReviewState` (the panel laid out in the editing area) + `ProbeCache` (cache of probe conclusions) + **`Heartbeat`** (panel heartbeat, added 2026-09-26) + **`FocusState`** (forced-focus ledger, added 2026-09-26) | ⚠️ **None of them go into `AppState`**: none of the five is on the "plugins → documents → settings" lock order, and none should be queued into that order. `ReviewState` is especially explicit — **obtaining it does not require the `plugins` lock**, because while a plugin is running (the host holds that lock), the "back to body" button must still be pressable. ⚠️ `ProbeCache` is the same, and **it must be a separate lock**: the panel's `render` runs inside the `plugins` lock, and the probe's finalization (the background thread's `收下` conclusion) **must not wait for that lock** — otherwise "non-blocking" would be wasted (`docs/12`). ⚠️ `Heartbeat` and `FocusState` are the same — `Heartbeat` **grabs the `plugins` lock once per second and releases it after reading**, and `FocusState`'s ledger has its own lock (reads settings once per tick, also "read then release, then touch its own ledger"); neither is queued into that order |
| ⑥ Start two **background threads** | `heartbeat::起()` (panel heartbeat, one tick per second) + `focus::起()` (forced-focus ledger, one tick per second) | ⚠️ **Both are bare `std::thread`, not `tokio::time`** (there is not a single tokio timer in this repo). ⚠️ **The thread-starting step is done only once**; there is no such thing as "restart"; heartbeat exit relies on `Heartbeat::stop()` (`RunEvent::Exit`, at most one tick late), and the ledger thread checks for itself whether the managed state still exists. ⚠️ **Forced focus is not a plugin** — the user's exact words: "Note, this is not a plugin. This is a core feature." It needs window focus, needs to open a topmost window, and needs to make sound; all three are outside the plugin sandbox |
| ⑦ Single-instance receive side | `app.manage(single_instance::Endpoint::default())` and `single_instance::start(app.handle().clone(), listener)` | Register the endpoint before the receive thread emits frontend events. |
| ⑧ Connect `nota://` to this program | `url_scheme::注册()` | The **parsing** half is in `cli.rs`; ⚠️ failure **does not block startup** (failing to register just means "clicking a link does not open it"), and it **touches disk only when needed** (idempotent, see file header) — so a normal startup **does not touch** the user's desktop configuration |
| ⑨ ~~MCP server~~ | **Removed** | The public stdio MCP service has been replaced by Host Control; the always-false service branch is no longer retained |

The order in the code is literally sequential; `Arc` of `documents` is held simultaneously by `AppState` and
`HostContext` — **it is the same `Arc`, not two copies** (the plugin closure needs to hold it long-term,
with a lifetime longer than any single command invocation, hence `Arc`).

⚠️ `lib.rs` contains a **hand-written `AppState { … }` literal**: the `state.rs` struct **has no constructor**
(the uncalled `AppState::new` was deleted on 2026-09-24. At the time it was the only place in the whole repo that passed the startup-time
`strict_markdown` to the document store, and since it was never called ⇒ **settings could not reach the document store at startup**,
and tab titles would be computed by the wrong criteria. See the `state.rs` section of `docs/02-modules.md` for details).

⚠️ In step ②, the **parameter** `DocumentStore::new(settings.strict_markdown)` **must not be omitted**:
tab titles are computed by the document store **itself** from the body text (`derive_title`); strict and lenient modes differ in
their view of "whether this line counts as a heading".

### What Happens If Each Step Fails

| Stage | Behavior on failure |
|---|---|
| Read settings | **Does not block startup**. Continues running with `Settings::default()`, and **surfaces this in the UI** (startup toast, BUG-23; `state.rs::settings_problem`), while also recording an entry in the debug output (`日志!` of `log.rs`, off by default). A broken `settings.toml` should not prevent people from even entering the UI — the user must at least be able to open the app and fix it |
| Settings file does not exist | **Not an error**. In `load_from`, `ErrorKind::NotFound` directly supplies defaults (this is the case on first launch) |
| Probe resource directory | `app.path().resource_dir().ok()` → `None`. It merely scans one fewer plugin directory; no error is reported |
| A single plugin fails to load | `LuaPlugin::load` **does not return `Err`**: it leaves a `Failed(原因)` entry, and the UI lists it as usual and marks it red. The reason is very practical — plugins are third-party code installed by the user themselves; letting one miswritten Lua script turn into "the app won't open" would leave the user unable to even reach the UI to disable it |
| Plugins whose manifests cannot be read at all | Only recorded in `discover()` (`log.rs`, off by default, requires `NOTA_DEBUG=1`), **invisible in the UI** (even `id` does not know about it, so there is nowhere to attach it) ⚠️ |
| Event channel name collision | The later plugin is judged `Failed(原因)`, with the reason stating who occupied the channel (see "Plugin Layering" below) |
| `unload_all` on window destruction | ⚠️ **Only for the `main` window** (dispatched by `window.label()`, since 2026-09-23). An error in a single plugin's `on_unload` is **only logged, not thrown** (`log.rs`, off by default), and is not propagated upward — the unload flow should not be blocked by a broken plugin |
| `.run(...)` itself | `.expect("Nota 启动失败")`; this is the only place that directly kills the process |
| Single instance fails to start | **Launch as a normal single instance, do not block startup**. Failing to obtain the runtime directory or failing to create the socket file should not prevent people from using Nota |
| `nota://` fails to register | **Does not block startup**: it only means "clicking a link does not open it" |

### Editor-owned utility windows

Standalone Settings is not an independent application mode. The editor
publishes a PID-scoped loopback endpoint through `editor_window_host`. A
Settings process receives that owner PID, refuses to start without a live
endpoint, reuses only the Settings process attached to that editor, and exits
when the editor disappears. Update and quit requests from Settings are
forwarded to the editor renderer. The editor confirms unsaved documents,
performs installation, and is the only application role restarted by the
updater. A restarted or stale Settings role therefore cannot become the only
surviving window.

The separate About role may carry one validated initial page through the
window-host process environment and a query parameter. This is used by the
update-available toast to open Software Update directly without adding another
window, IPC channel, or service. Unknown page names are discarded.

---

## Slidev Preview (since 2026-09-25: a plugin; the host retains only the mechanism)

⚠️ **This entire feature has been moved into a plugin** (`plugins/slidev/`). The user's exact words:
"Put the features that not everyone will use into extensions, and then if the extension is deleted, that feature will completely cease to exist."
Therefore `slidev.rs` / `slidev_probe.rs` / `commands/slidev.rs` / `ui/useSlidev.ts` /
`ui/SlidevPreview.tsx` / `ui/SlidevPanel.tsx` are **all deleted**, split into two halves:

| Remains in the host (mechanism) | Moved into the plugin (the feature itself) |
|---|---|
| `devserver.rs`: pick a free port, write the entry point next to the document, start the process, kill the entire process tree, probe whether the port is reachable, and the address of the `frame` block is filled in by the host | `plugins/slidev/main.lua`: which command to use (manifest `[devserver]`), the criterion for whether it is installed, what the panel looks like, the two buttons "Stop Preview" and "Open in Browser", and the copy table |

The criterion for the boundary is not the number of lines but **ownership**: "preview the current document" is something **any plugin may need to do**,
so those mechanisms should live in the host; whereas "what runs is Slidev" belongs only to this one plugin.
The full argument is in the `devserver.rs` file header; here we cover only **five structural points**:

> 📌 This section has been renamed twice: before 2026-09-25 it was called "Second Window (Slidev Preview)",
> that day it was changed to "One Page in the Plugin Bar; the Standalone Window Is a Secondary Path", and **on the same day it became the current name**—
> because the standalone-window path was also removed (see ①). The reference in the `lib.rs` comment
> "see `docs/01` §Second Window" points here.

**① The whole repository now has only one window, which is `main`.**
Previously, preview opened another 960×720 window (`nota_slidev_open_window`),
but now **there is no second window**: preview is a `kind = "frame"` block in the plugin panel (`iframe`),
and if you want fullscreen, `nota.devserver.open_in_browser` **hands it to the user's real browser**
(fullscreen presentation and presenter view (dual-screen) exist only in a real browser; the `plugins/slidev/main.lua:265` comment says exactly this).
⚠️ This point has a **side effect**: `src-tauri` no longer contains any `WebviewWindow` calls,
and the `nota_slidev_open_window` command is gone along with the file.

**② `WindowEvent::Destroyed` must still be dispatched by `window.label()`.**
That callback used to be "window destroyed → `unload_all()`", while `unload_all` unloads **all plugins**.
Once there are multiple windows, this pattern becomes "**closing the preview window = unloading all plugins**"—
and **with no prompt at all** (unloading only writes logs); it is the kind of silent failure that "looks like only the plugin panel became empty".
⚠️ **Since 2026-09-26 there is a second window**: the focus alert window (`focus-alarm`) is also dispatched here, and its branch
**is treated as "I'm back"** (calls `focus::确认` once)—without it, the most unpleasant failure occurs: the window is closed with Alt+F4,
the phase is still at `alarm`, and on the next tick **another one opens**; press it a few times and several windows pop up.
⚠️ Therefore today the `_ => {}` branch is still "other windows, do nothing", while that `match` **really does have a second executable branch**.
⚠️ **Do not simplify it away just because it "looks redundant"**: the `main` branch is the **only** place for "unload plugins when the window closes",
and the reason is written in the `lib.rs` comment.

⚠️ **The `Focused` event at the same place has the opposite direction and a different criterion** (added 2026-09-26): it **recognizes only `label == "main"`**
(not "skip if it is not main", but "only main counts"). ⚠️ The alert window itself also emits `Focused(true)`,
and if counted together, "the alert window grabbed focus" would be recorded as "the user came back and focused"—**what should be penalized becomes rewarded**,
and the alert would clear itself on the next tick, making the whole feature fail immediately. The two criteria have opposite directions and are **deliberately written outside the same `match`, each judging on its own**.

**③ `DevServerState` does not go into `AppState`.**
The lock-order invariant of the four `AppState` handles (see the next section) is for documents and plugins, whereas here it is a bunch of child processes.
It is `manage` separately, and there is only one lock (`HashMap<插件 id, 会话>`—**one plugin has at most one session**,
and its key is the **plugin id rather than the document id**: a second `start` for the same plugin first tears down the previous session).

All runtime external commands (system information, Git, Pandoc, dev server, updater, `taskkill`, etc.)
are started uniformly from `proc::background_command`; on Windows, `CREATE_NO_WINDOW` is used to prevent GUI
processes from popping up an extra `cmd` black console box for console subprograms. `spawn_retrying` adds one more fallback for custom `Command`.

**④ When the menu is clicked, first ask "is it installed?", and only start the process after asking.**
This is the plugin's own flow (`plugins/slidev/main.lua`'s `probe` → `start`),
and there is no longer the host-side `ui/SlidevPanel.tsx`: probing **changes no state** (does not touch `DevServerState`),
so it is **a single inquiry**, not "some phase of preview"—this is why it was not stuffed into the session state.
⚠️ Both probing and startup **run on the plugin command path** (`nota_plugin_call`), and that path is already on
the `spawn_blocking` thread pool (`commands/plugin.rs` file header), so `start` **may block**
(up to 180 seconds, waiting for the port to become reachable)—**this is deliberately the opposite of its predecessor**: the predecessor was called by a Tauri synchronous command,
and waiting there would freeze the UI, so waiting was pushed to frontend polling. ⚠️ What is gained is that **the frontend no longer needs to "probe every 500 ms"**,
and thus there is no longer that class of race where "polling is still in flight while the user has already closed the preview".
⚠️ After the port becomes reachable, the plugin itself `nota.ui.review("preview")` spreads this page into the editor area
(that page `wide = true`: slides are landscape, and embedding one in a 260px right column is equivalent to viewing thumbnails).

**⑤ On exit, `stop_all()` in `RunEvent::Exit` provides the fallback.**
Those servers are child processes started by `Command` and are **outside Tauri's management scope**; once the main process exits,
**they keep running on their own** (measured on 2026-09-25: after SIGTERM to Nota, Slidev still occupied the port and had to be killed manually).
Normally cleanup goes through the plugin's own `stop` (the user clicks "Stop Preview"), but this one must exist—
otherwise, if the user closes the application directly while preview is open, what is left behind is a server that nobody knows about and cannot be closed.
⚠️ **Recognize only `Exit`** (the cleanup phase, which is guaranteed to run), **not `ExitRequested`**—the latter can be
canceled by a "do you want to save" dialog.

⚠️ **What runs in preview is Slidev's page, not Nota's frontend**—`frame` contains another origin,
and cannot reach Nota's JS context (there is also no direct channel between the two).
The only interface is **the entry file on disk**: `devserver.rs` chooses the location and rewrites it in full
(if there is a document directory, write it next to the document; otherwise fall back to the data directory, with the filename containing `doc_id`,
starting with a dot so file managers hide it by default), and Slidev's own Vite hot update then reads it.
⚠️ **The user's own `slides.md` and saved settings are not changed by a single byte**.

> 📌 The capability half (what `process.devserver` allows is the one command hardcoded in the manifest, not "arbitrary commands")
> is recorded in `docs/11` §3.2 and `docs/13` §13.

---

## What are the structural parts of UI language (i18n)

Connected on 2026-09-25; the frontend and plugin lines **each go their own way**, sharing one ruling on "what counts as a valid language":

| Block | Where | Who participates |
|---|---|---|
| **Ruling**: which languages are supported, how to normalize (`zh_CN.UTF-8` → `zh-CN`), how to match | `src-tauri/src/lang.rs` | The sole authority; both sides ask it |
| **The host's own copy** | The frontend `src/i18n/index.ts` key table (the Chinese table `src/i18n/zh*.ts` has **four parts**: `zh.ts` has only the file header + aggregate export left, with entries in `zh-ui.ts` / `zh-settings.ts` / `zh-runtime.ts`). ⚠️ **Since 2026-09-28 the keys are the English source text** (the direction set by the user: English is the primary language, Chinese is a translation pack); English has no table | Strings in the UI; components **must** call `useT()` (the module-level `t` does not trigger re-render); **not for drawing text, but for using language as a dependency** (pushing native menus, recomputing some memo) use `use语言()`—`useT()` would add an unobserved `t`, which is caught by `noUnusedLocals` |
| **The plugin's copy** | `lang/<tag>.toml` under the plugin directory | Plugins fetch it with `nota.i18n.text("原文")`; **the key is the source text**, and if not found it falls back to the source text |

⚠️ **Coverage: the entire UI** (since 2026-09-26). Previously only the plugin side (plugin bar, panel content blocks,
editor-area preview); that day the menu bar, ten settings pages, status bar, sidebar, dialogs, and toolbars all entered the table;
the count is tallied by `tools/i18n-check.sh` (**computed live**, and that number moves with the code itself).
📌 On 2026-09-28 **the primary language flipped**: keys changed from Chinese source text to English source text, so the English UI is therefore **always complete**,
and Chinese became a translation pack (`src/i18n/zh*.ts`).
⚠️ On the same day the gate also added a hard criterion: Chinese literals in `.tsx` **not wrapped in `t(...)`**
(JSX text nodes, copy attributes such as `title` / `aria-label`) **also count as FAIL**; previously they were only printed
(the criterion scans only `.tsx`, and is a **deliberately lenient** heuristic—better to miss than to false-positive).

⚠️ **The criterion in one sentence: if the application language is in the plugin's `langs` manifest, use that language; otherwise use English**,
and show a note in the UI for this plugin saying "This plugin does not support your language".
⚠️ That note **appears only when "the application language is not in the plugin's manifest"**, and a plugin **must** include `en`—
so when the application language is `en` it **cannot appear** (for details and that counterintuitive corollary, see `docs/11` §2.4).
⚠️ **Changing the language requires a restart**: the application language is computed once in `lib.rs`, and the plugin's copy table is read at `on_load`.
This also applies to an installed external language pack selected from the Settings dropdown. The frontend can refresh pack contents for the language already active, but selecting a different pack remains a restart boundary because the plugin half cannot switch in place.
Version `0.20.6-unstable` completes the language-editor and source-layout pass:
the translation value is a multiline field that wraps instead of truncating,
nested-modal focus handling keeps its input active, and local undo/redo works
inside the field. `dev-<base>` and `# Cloned from <base>` preserve pack identity,
and the `dev` setting resolves to the pack's recorded base locale before
language negotiation, so plugins still receive a normal locale.
Shared update downloads now report the rewritten address on network failure,
making proxy-rule and DNS errors distinguishable. Download replacement rules
support ordered prefix and `/regex/flags` matching. Source mode defaults to
CodeMirror's downward wrapping and can switch live to horizontal scrolling.

Platform distributions now specialize at compile time. Official macOS builds
compile the macOS interface style and default to the system menu; official
Windows builds compile only the Windows 11 style; Linux compiles only Adwaita.
The Vite theme filter and Rust `BUNDLED_UI_STYLES` list come from the same
target/profile selection. Typora is not bundled. macOS uses a native titlebar color per window type and opens a
dedicated WKWebView for the native print sheet; Windows opens Edge's native
print-preview window.

⚠️ **Two fallbacks, do not merge them again (separated on 2026-09-26).** `lang.rs` contains two constants with similar names
but completely different uses: **`插件兜底` = `en`** (which language the plugin uses when the application language is not in the plugin's `langs`
—this is **a requirement on plugin authors**) and **`应用兜底` = `en`** (the application's **own** fallback:
when `settings.toml` follows the system but the system language cannot be recognized, or an application language that does not exist is written, the UI falls back here).
Before they were separated, the two shared one `兜底 = "en"`, so Chinese users would see **an English shell paired with Chinese plugin copy**
(this is exactly the "mixed Chinese and English UI" reported by the user on 2026-09-26). The frontend `src/i18n/index.ts` fallback is written as
the value of `应用兜底`, **consistent with the host**.

⚠️ **Same value does not mean merged**: two concepts, two constants, neither references the other (the test case name literally says
`两个兜底是两个概念_今天恰好同值`). On 2026-09-26, `应用兜底` equaled
`en` only **conditionally**—in the morning it was still `zh-CN` (at that time the English table covered only the plugin side, and falling back to `en` would split the UI into
two halves), and only in the afternoon, after the table covered the entire UI (732 / 732, 0 debt), was it flipped back according to the condition written in the constant's comment.
📌 After the 2026-09-28 language flip (English became the **source text**), **that condition layer is gone**: the completeness of the English UI
is guaranteed by construction, so this value is therefore stable. The process and rationale of the two changes are written in
the documentation comment of the `lang.rs` constant. **Both** fallbacks must appear in `支持的语言`, pinned by test cases.

---

## Shared State and Lock Order

`AppState` (`src-tauri/src/state.rs`) has these shared handles:

| Field | Type | Locked at the outermost layer? |
|---|---|---|
| `plugins` | `Mutex<PluginHost>` | **Yes** (acquired first) |
| `documents` | `Arc<Mutex<DocumentStore>>` | No |
| `settings` | `Arc<Mutex<Settings>>` | No |
| `workspace` | `Arc<Mutex<Option<PathBuf>>>` | No (does not participate in lock order) |
| `plugin_events` | `Arc<PluginEventBus>` | No (dedicated router thread; never held across Lua execution) |

### Invariant

```text
plugins  →  documents  →  settings
```

**Locks may only be acquired from left to right, never in reverse.** Violating it causes deadlock, and the hardest kind to diagnose—it does not trigger normally,
but hangs only when two commands happen to run at the same time.

Why this direction, and where crossings actually happen today:

| Path | Holds what → then acquires what |
|---|---|
| `nota_plugin_call` | Briefly locks `plugins` to obtain a cloned `PluginClient`; the plugin worker executes Lua and acquires `documents`/`settings`/`workspace` without holding the `plugins` lock |
| Window-destroyed `unload_all` | Locks `plugins` and shuts down workers; each worker runs `on_unload` on its own thread and may acquire `documents`/`settings` |
| **Reverse direction** | **Not once today** (no path first holds `documents` and then acquires `plugins`) |

In other words: this invariant is **not violated** today; its real value is to block future changes—for example, "when saving, read settings"
(`nota_doc_save` holds `documents`; if it then locks `settings`, that is exactly along this direction and is safe;
but if conversely, inside `nota_settings_set`, it then locks `documents`, that forms a cycle).
The original rationale given in state.rs ("the save flow needs to read settings") is the direction this rule is meant to protect, not some line of code today.

Three accompanying conventions:

1. **Before acquiring multiple locks, be clear about which layer this path is at.**
2. **Do not hold locks across `.await`.** All host commands today are synchronous `fn` (there is no `async fn`), so
this cannot currently be violated; it is reserved for future asynchronous commands.
3. **During plugin command execution, the `plugins` lock is not held.** Each loaded plugin has a dedicated worker thread and queue in `plugin/worker.rs`; commands, panel renders, timers and event callbacks execute on that worker. `PluginHost` only serializes short metadata, enable/disable, install and reload operations.

### Why `documents` is `Arc<Mutex<_>>` rather than `Mutex<_>`

Because the plugin's Lua closure needs to **hold it for a long time** (as long as the closure lives, the handle must live), so it must be `Arc`.
`workspace` is the same. `plugins` is used only in the host's own call stack, does not need shared ownership, and is just ordinary `Mutex`.

---

## Two Channels

There are only two paths across processes. The naming is deliberately made **distinguishable at a glance**: commands always use the `nota_` prefix, events always use the
`nota:` prefix (events emitted by plugins use the `plugin:` prefix).

### Channel A: Frontend → Backend (`invoke` commands)

The registry is in `lib.rs`'s `.invoke_handler(tauri::generate_handler![…])`, **96 items in total**:
the **86 entries** under `commands::*` ＋ **those 8 entries of `spell::*`** ＋ `lib.rs`'s own two
(the frontend-ready handshake `nota_frontend_ready`, and the startup arguments `nota_startup_file`).
⚠️ **Fifteenth pass (2026-10-31, recounted during sidebar / fullscreen switching)**: the true value is **96 = 86 ＋ 8 ＋ 2**.
Compared with the fourteenth pass, the plugin group gained `nota_plugin_review_open`; the window group is still the
3 entries recorded in the fourteenth pass (including `nota_quit`). ⚠️ The counting recipe is the same as the previous pass
(`grep -oE 'commands::[a-z_]*::' src-tauri/src/lib.rs | wc -l`, **strip comments first**).
⚠️ **Thirteenth pass (2026-10-11, recounted during the batch that switched the spell-check engine)**: the true value is **94 = 84 ＋ 8 ＋ 2**,
by module: document 15 ＋ workspace 4 ＋ settings 6 ＋ theme 3 ＋ **plugins 17** ＋ export 4 ＋
export via pandoc 2 ＋ native menu 1 ＋ insert image 1 ＋ upload image 3 ＋ focus 6 ＋ table width 3 ＋
diff 1 ＋ external changes 1 ＋ UI style 3 ＋ session 6 ＋ path type detection 1 ＋ **webview 4** ＋ window 2 ＋
diagnostics 1 ＋ **spelling 8**.
⚠️ **This pass added 7 entries** (the spelling group went from 2 entries to 8: newly added `nota_spell_dictionaries` /
`nota_spell_dict_dir` / `nota_spell_dict_reveal` / `nota_spell_dict_import` /
`nota_spell_word_add` / `nota_spell_word_ignore`, six entries, plus the two that already existed,
`nota_spell_check` / `nota_spell_suggest`).
⚠️⚠️ **This pass also corrected two old discrepancies** (both of the "only found by recounting" kind): ① in the previous pass's grouping table
**the "spelling" group was not listed at all** (those two entries were neither in `commands::*` nor in any existing group,
so nobody could see that "the sub-items add up to 2 short")—today it is listed as a group for the first time;
② what the previous pass wrote, `webview 3`, **is already outdated**: `nota_webview_scroll_hard` (the touchpad entry, landed on 2026-10-11
in the morning) turned it into **4**, and no one has recounted since that pass.
⚠️ **For reference**: the previous pass (2026-10-10, during the batch that did the spell-check language) had a true value of **85 = 83 ＋ 2**.
**The other 6 entries were landed by other sessions in between** (plugins 13 → 17, document 14 → 15, an extra diagnostics group of 1),
this batch merely counted them in during the recount—**do not read these 6 entries as "done by the spell-check batch"**.
⚠️ **Counting history (every pass was discovered only because someone recounted)**: on 2026-09-26, after adding **the six forced-focus entries**
(`nota_focus_*`), someone recounted once and got **64**—⚠️ **that 64 itself was also wrong**
(only the total was raised, the sub-items were not recounted, so the same sentence still had "62 sub-items + 2 = 64" sitting side by side,
an arithmetic that does not add up), and only the ninth pass produced the then-true value **65**; **the tenth pass was on the evening of 2026-09-27**, true value **77**,
**and 1 more entry was added the same day** (`nota_window_open_new`, "open in new window"), true value **78**.
⚠️ When counting, the pattern must be written as `commands::[a-z_]*::`—**missing one underscore will skip the `image_upload` / `table_width` /
`ui_style` three modules** (I myself missed it once, 53 vs 62). ⚠️ **Strip comments before counting**: in `generate_handler!`
there is a commented-out example; without stripping comments it will cut out fake entries.
⚠️ **Eleventh pass (later on 2026-09-27): 78 items = `commands::*` 76 ＋ `lib.rs` 2**, by module:
document 14 ＋ workspace 4 ＋ settings 6 ＋ theme 3 ＋ plugins 13 ＋ export 4 ＋ export via pandoc 2 ＋
native menu 1 ＋ insert image 1 ＋ upload image 3 ＋ **focus (forced focus) 6** ＋ **table width 3** ＋
**diff 1** ＋ **external changes 1** ＋ **UI style 3** ＋ **session 6** ＋ **path type detection 1** ＋
**webview 2** ＋ **window 2**.
⚠️ **The window group going from 1 to 2 was added later the same day**: `nota_window_open_new` ("open in new window",
entry-by-entry description in the `commands/window.rs` section of `docs/02`).
⚠️ From 65 to 78, these **13 entries did not come in as one batch**, read them separately: **2 entries are from this batch** (the "rename / move"
`nota_doc_rename` / `nota_doc_move`, see the `commands/document.rs` section of `docs/02`),
**1 entry is from later the same day** (`nota_window_open_new`); the other
**10 entries were landed by other sessions in between** (session 6 / path type detection 1 / webview 2 / window 1), this batch merely
**counted them in during the recount**—do not read these 10 entries as "done alongside the rename".
⚠️⚠️ **The latter five groups (in bold) have no entry-by-entry table below**—they grew outside this section
(`focus/*` is the core feature of 2026-09-26, `table_width` / `watch` / `diff` are from 2026-09-27),
**the entry-by-entry signature descriptions are now only in `docs/02`** (`commands/focus.rs`, `commands/table_width.rs`,
`commands/watch.rs`, `commands/diff.rs`, `commands/ui_style.rs`, one section each).
Here only the **command names** are listed, so that anyone can check them at a glance against the output of `sed`:

| Group | Count | Commands |
|---|---|---|
| Focus (forced focus) | 6 | `nota_focus_get` · `nota_focus_start` · `nota_focus_stop` · `nota_focus_ack` · `nota_focus_beep` · `nota_focus_close_alarm` |
| Table width | 3 | `nota_table_widths_get` · `nota_table_widths_set` · `nota_table_widths_forget` |
| UI style | 3 | `nota_ui_styles` · `nota_ui_style_css` · `nota_ui_styles_open_dir` |
| Diff | 1 | `nota_diff_texts` |
| External changes | 1 | `nota_watch_sync` |

⚠️⚠️ **Lesson (the one most worth remembering in this section)**: the grouping table above at the time **had only ten groups, summing to 47**,
while the total said 64—**neither number is absurd on its own, together they differ by 16, and it looks completely normal**.
What was wrong was not "one entry was left out", it was **whole groups never came in** (none of these five groups had ever been written).
⚠️ And the ninth pass caught two small discrepancies of the **same kind** at once: the "document" group above said 11 (true value 12,
the missing one being `nota_doc_disk_text`), the "export" group said 3 (true value 4, the missing one being
`nota_export_write_bytes`)—**both of these are in the registry and both are called in the frontend `ipc.ts`,
they just never made it into this table**. So the criterion is: **after changing the registry, take the `sed` recipe and compare it line by line with this table**,
do not just look at the total. The account after filling in is: **this section's ten groups (sum 49) ＋ the five groups in the table above (14) ＋ `lib.rs` 2 = 65**.
⚠️ **By the tenth pass (evening of 2026-09-27) this "filling in" was no longer enough**: the table above is still **fifteen groups**, while the registry now
is **twenty groups**—the newly arrived groups (session 6 / path type detection 1 / webview 3 / window 2 / diagnostics 1) **have not a single entry written in this section**,
the entry-by-entry descriptions are only in `docs/02`. So this section's current grouping table is **49 / 92** (differing from the module command total 92 by 43;
⚠️ here we compare against 92 rather than 94: `lib.rs`'s own two entries **were never in that table**, this is not a debt),
**the sentence at the top ("the grouping table is only part of the full set") still holds and the gap is even larger**. Filling in these four groups requires a separate batch
(those are changes from other sessions), this batch only **recounts the total and sub-items and states them explicitly**.

The sole exit for all calls is `src/bridge/ipc.ts`—components must not call `invoke()` directly.

⚠️ **This number is counted out**, after changing the registry you must recount:

```sh
sed -n '/generate_handler/,/])/p' src-tauri/src/lib.rs |
  grep -o 'commands::[a-z_]*::nota_[a-z_]*' | sort | uniq -c   # 分组小计
sed -n '/generate_handler/,/])/p' src-tauri/src/lib.rs |
  sed 's,//.*,,' | tr ',' '\n' | grep -o 'nota_[a-z_]*' | wc -l   # 总数
```

⚠️ **The entry below must be stripped of comments first and then split by commas** (corrected in the ninth pass on 2026-09-27): those
`// …` comments in the registry **also mention command names** (e.g. `// 所以 \`nota_ui_style_css\` 只对导入的 id 有效`),
so the old `grep -c nota_` **counts one extra line** (the ninth pass counted 66, the true value at the time was 65).
⚠️ The tenth pass (evening of 2026-09-27, true value 77) **recomputed this entry**: the two recipes give the same number,
so these two numbers are now trustworthy—**but they are still only "checking against a hand-copied table"**,
whether the grouping half matches depends on whether that table itself has been filled in.
The one that counts group subtotals is unaffected (it requires the whole line to be of the form `commands::x::nota_y`, comment lines do not match).

⚠️ **It has already been wrong three times**: the BUG-13 batch added `nota_plugin_panels` / `nota_plugin_menus`
two entries, then `nota_doc_settle` was added later, while the table kept saying 28 (those two times and
when the two export entries were added on 2026-09-24, this section was missing even **the eight slidev entries and the one native menu entry** as whole groups).
On 2026-09-25, at the third count, **the settings group still said 2, the actual was 5**—
when `nota_settings_dir` (now named `nota_settings_open_dir`) / `nota_settings_reset` were added, nobody came back to change this section,
and each of them has a complete line in `docs/02`, `docs/04` (**the same fact written in three places,
only one of which was updated**). This is why the recipe below matters.
**The easiest thing to miss when adding a command is this total and the group subheading above it.**

⚠️ 2026-09-25 **fourth pass** (adding `nota_startup_file`): the previous round only changed the latter half of the sentence below,
**the sentence at the top "38 items in total" was left in place**—the person who counted the second time fixed the wrong one and missed the more wrong one.
So: **the total appears in two places** (the total in this sentence, and the sum of the group subheadings), both must be recounted.

⚠️ 2026-09-25 **fifth pass** (adding the two entries of the "export via pandoc" group, plus the previously added
`nota_export_reveal`): this pass got **three places** wrong—the total said 43, the export group's
subheading said 2 (actually three), and `commands/mod.rs`'s "eight submodules" was also one short.
The lesson is the same as the previous pass: **adding a group of commands requires changing more than one place**, and this time what was wrong was the "group subheading"
layer—getting the total right is useless, if it does not match the sum of the group subheadings below, it is still visible.

⚠️ 2026-09-25 **sixth pass** (the plugin group went from 7 entries to **11 entries**: `nota_plugin_install` /
`nota_plugin_uninstall` / `nota_plugin_trust` / `nota_plugin_trust_list`）：
this pass recounted the full set according to the recipe above, **50 items = the sum of the nine groups above (48) ＋ `lib.rs` two entries**,
and changed the group subheading to "plugins (11)". The numbers were counted out, not inferred.

⚠️ 2026-09-25 **seventh pass** (this round, **today's version**): the changes are "one subtraction, two additions"—
**subtract** the whole `nota_slidev_*` group (8 entries, Slidev moved into plugins), **add** `nota_app_lang` (settings group 5 → 6)
and `nota_plugin_review` / `nota_plugin_review_close` (plugin group 11 → 13).
Recounted according to the recipe: **45 items = the sum of the eight groups above (43) ＋ `lib.rs` two entries**,
the groups became **eight groups** (this section went from ten groups to eight):
document 11 ＋ workspace 4 ＋ settings 6 ＋ theme 3 ＋ plugins 13 ＋ export 3 ＋ export via pandoc 2 ＋ native menu 1 = 43.
⚠️ **The easiest thing to get wrong again in this pass is the "number of groups"**—after subtracting a whole group, those old sentences about "the sum of the nine groups"
will be left in place, and they now have no subject.

⚠️ 2026-10-31 **eighth pass** (adding `nota_plugin_review_open`): plugin group 13 → **14**,
the total becomes **46 items = the sum of the eight groups 44 ＋ `lib.rs` two entries**. This command lets the right panel open to
the editing area, and **does not take the `plugins` lock**, so the view can still be switched while a plugin is running a long command.

⚠️ 2026-09-26 **eighth pass** (this round, **today's version**): the changes are "one group added, one group grown"—
**add** the whole "upload image" group of three entries (`nota_image_upload_get` / `_set` / `_one`, see `docs/07`
item 62, second batch), **grow** the "insert image" group's previous 1 entry (`nota_image_place`, first batch of the same day).
Recounted according to the recipe: **49 items = the sum of the ten groups above (47) ＋ `lib.rs` two entries**:
document 11 ＋ workspace 4 ＋ settings 6 ＋ theme 3 ＋ plugins 13 ＋ export 3 ＋ export via pandoc 2 ＋
native menu 1 ＋ insert image 1 ＋ upload image 3 = 47.
⚠️ The lesson of this pass complements the previous one: **"one group added" still means the same thing—two places for the total, one place for the group count**;
the counted 47 must match the sum of the ten group subheadings below (the `sed` recipe will list the group subtotals directly).

⚠️ 2026-09-27 **ninth pass** (**this round**): it is not "one entry was added", it is **discovering that the two halves of the context contradict each other**—
the top of this section says **64** (that was recounted by someone on 09-26), while this narrative line is still stuck at the eighth pass's **49**,
the two numbers confront each other in the same subsection; only a recount reveals both are wrong: the true value is **65 items = `commands::*` 63 ＋ `lib.rs` 2**.
The root cause is not that someone left out one entry, it is that **whole groups never came in**—the grouping table above has only ten groups (sum 47),
while `nota_focus_*` (6) / `table_width` (3) / `diff` (1) / `watch` (1) / `ui_style` (3)
**five groups have not a single entry written** (each has its own origin: focus is the core feature of 09-26, the rest are from 09-27),
So the "total" at the top and the grouped table below it are **each correct on their own, but together they differ by 16**,
and this kind of error **looks completely normal** (no single number is obviously absurd).
📌 Disposition: change both total occurrences to the true value, and write "the grouped table in this section is only part of the full set" next to the total;
the item-by-item explanations for those five groups **currently only exist in `docs/02`** (each in its own section); filling them in for this section would require opening a separate batch.

**Documents (12)**

| Command | Signature key points |
|---|---|
| `nota_doc_new` | `() -> DocId`, create a new empty document and set it as active |
| `nota_doc_open` | `(path: String) -> DocId`, **if already open, reuse** that one |
| `nota_doc_sync` | `(id, text) -> u64`, the frontend pushes text, returns the new `revision` |
| `nota_doc_settle` | `(id, text) -> u64`, **the last step of the load flow**: claim the text from the editor side as "clean text", **and clear `dirty`**. ⚠️ It differs from `sync` by only this one point, **it is not an alias of `sync`**; there is only one call site, `EditorPane`, and it **must come after `handle.focus()`**. The reason it exists is BUG-12 |
| `nota_doc_save` | `(id, path: Option<String>) -> String`, if `path` is given it is "Save As", returns the final on-disk path |
| `nota_doc_close` | `(id)`, **does not ask about unsaved changes** (that is the frontend's job) |
| `nota_doc_set_active` | `(id)`, switch the active document |
| `nota_doc_get` | `(id) -> Document` |
| `nota_doc_list` | `() -> Vec<Document>` |
| `nota_doc_reload` | `(id) -> Document`, re-read from disk |
| `nota_doc_has_unsaved` | `() -> bool`, the frontend uses it before exit to decide whether to show a dialog |
| `nota_doc_disk_text` | `(id) -> String`, read the text of the copy **on disk**, **without changing the state of a single byte**. Used for the "View changes" of the external-change banner (to diff against the copy the editor holds). ⚠️ **Must not substitute the host mirror**—the mirror has a 300 ms debounce, and it is itself "the copy in the editor", exactly the other side being compared; `nota_doc_reload` is also not acceptable (it would replace the in-memory copy, which is what the "Reload" button does) |

**Workspace (4)**

| Command | Signature key points |
|---|---|
| `nota_workspace_open` | `(path: String) -> String`, **the normalized absolute path** (this is the fence for `nota.fs`/`nota.git`) |
| `nota_workspace_close` | `()`, only clears the fence, **does not close the document** |
| `nota_workspace_get` | `() -> Option<String>` |
| `nota_workspace_tree` | `(sub_path: Option<String>, depth: Option<u32>) -> Vec<TreeNode>`, requests in segments by expansion state, does not pull the whole tree at once |

**Settings (6)**

| Command | Signature key points |
|---|---|
| `nota_settings_get` | `() -> Settings` |
| `nota_settings_set` | `(settings: Settings)`, **replaces the whole thing** and writes to disk; on write failure rolls back memory |
| `nota_settings_open_dir` | `(app) -> String`, the directory where the settings file lives (usually `~/.config/nota`). ⚠️ The path is fetched by the backend at call time; the frontend must not assemble it itself; ⚠️ **the "open" step is also in the host** (calls `plugin-opener`, see `docs/07` BUG-27), the frontend only does the talking—renamed from `nota_settings_dir` on 2026-09-25 |
| `nota_settings_reset` | `() -> Settings`, restore factory defaults, **returns the new copy** (the frontend redraws from it, do not `get` again) |
| `nota_settings_problem` | `() -> Option<String>`, problems that occurred when reading settings at startup; success is `null`. ⚠️ Added 2026-09-25: when `settings.toml` could not be parsed, the host had always just written one line to stderr and fallen back to defaults, so what the user saw was "my settings changed back to defaults by themselves"; now this message reaches the UI (a **non-auto-dismissing** notice at startup), and the original file is also backed up as `.bak` |
| `nota_app_lang` | `() -> String`, **the currently applied language** (`zh-CN` / `en`). ⚠️ Added 2026-09-25, the single source of truth for frontend i18n: `src/i18n/index.ts` pulls it once at startup, then keeps it itself (`定语言()`). ⚠️ It is **read-only**—to change the language go through `nota_settings_set` (`settings.language`), and after changing it **a restart is required** for it to take effect everywhere (see `docs/01` §UI language) |

**Themes (3)**

| Command | Signature key points |
|---|---|
| `nota_doc_themes` | `() -> Vec<DocThemeInfo>`, built-in **Adwaita light/dark** plus user legacy theme packs or Typora native theme collections; **an empty user directory also counts as normal** |
| `nota_doc_theme_css` | `(id) -> String`, the **text** of one theme CSS. On load it expands Typora `@import` and inlines resources; scoping (restricting selectors under the body root) is done **in the frontend**, see `05` |
| `nota_doc_themes_open_dir` | `(app) -> String`, **creates** (if absent) the user theme directory and opens it in the system file manager, used for "Open theme folder". ⚠️ Renamed from `nota_doc_themes_dir` on 2026-09-25 (it originally only returned the path and let the frontend open it; that route hit Tauri's ACL, see `docs/07` BUG-27) |

⚠️⚠️ **The input is an id, not a path** (`nota_doc_theme_css(id)`), so the frontend **has no**
ability to "make the backend read an arbitrary file". The previous version passed a path plus a directory-prefix check (`check_scope` took
`paths::theme_dirs()` and compared each `starts_with` one by one)—that version had no vulnerability, but this version is
**structurally incapable of going wrong**: `themes.rs::check_id` only allows ASCII letters and digits and `-` `_`,
and the path is assembled by the backend itself.
⛔ **External editor themes are not bundled** (copyright, decided by the user on 2026-09-23). Typora themes can be
imported by the user explicitly choosing a directory/CSS/ZIP; the original files are copied to the Nota data directory; external editors' install directories are not scanned.

**Plugins (14)**

| Command | Signature key points |
|---|---|
| `nota_plugins_list` | `() -> Vec<PluginInfo>` (including those that failed to load; they must be marked red in the UI). ⚠️ Since 2026-09-25 each row also carries `origin` / `signature` / `key_id` / `removable`, see `docs/11` §1.6 |
| `nota_plugin_set_enabled` | `(id: String, enabled: bool)`, **asynchronous** (real load/unload must run Lua's `on_unload` / `on_load`, via `spawn_blocking`). ⚠️ **Disable = real unload**, see `docs/11` §1.6.7 |
| `nota_plugin_call` | `(plugin: String, command: String, args: Option<Value>) -> Value`, payload is JSON |
| `nota_plugin_find_command` | `(command: String) -> Option<String>`, which plugin registered a given command |
| `nota_plugin_panels` | `() -> Vec<PanelInfo>`, **pull** the panel list (after BUG-13 this goes through here, no longer emits events) |
| `nota_plugin_panel_content` | `(plugin, id) -> Value`, **compute on demand** the content of a given panel (not prepared at startup), via `spawn_blocking` |
| `nota_plugin_review` | `() -> Value`, pull which cell is currently spread out in the edit area (`null` if none) |
| `nota_plugin_review_open` | `(plugin, id)`, the generic expand button of the right-side plugin bar; spreads an already-listed panel into the edit area. ⚠️ **Does not take the `plugins` lock** |
| `nota_plugin_review_close` | `()`, collapse that panel in the edit area. ⚠️ **The panel is responsible for collapsing itself** (user clicks "Done" → plugin calls `nota.ui.review(nil)`): the host does not know what those buttons mean (`docs/13` §8.6) |
| `nota_plugin_menus` | `() -> Vec<MenuInfo>`, **pull** the menu list, same as above |
| `nota_plugin_install` | `(path: String) -> String`, install a `.nota-plugin` / `.zip` / directory, returns the plugin id. **Asynchronous** (must unpack, verify signature, write to disk). ⚠️ There is no "trust or not" input: unknown signers can also be installed (`docs/11` §1.6.5) |
| `nota_plugin_uninstall` | `(id: String)`, **only effective for plugins under the user directory** (built-in ones return an error telling you to use "Disable"). **Asynchronous**, **irreversible** |
| `nota_plugin_trust` | `(id: String)`, record the public key of that plugin's signer into the trust store (TOFU). ⚠️ What is needed is the **recorded public key**, so it only works for plugins whose provenance was recorded at install time |
| `nota_plugin_trust_list` | `() -> Vec<信任记录>`, those keys in the trust store (fingerprint + name). For humans to verify |

**Export (4)**

| Command | Signature key points |
|---|---|
| `nota_export_write` | `(path: String, content: String) -> String`, write the frontend-generated HTML to disk, returns **the path actually written** |
| `nota_export_write_bytes` | `(path: String, base64: String) -> String`, the **binary** route (the frontend can only pass strings over IPC, so base64 first). The share card's "Save as image" saving PNG goes through it. ⚠️ If base64 cannot be decoded, report an error **and leave no half file** (decode first, then write to disk) |
| `nota_export_print` | `(app, doc_path: Option<String>, title: String, content: String) -> String`, write to the destination then hand it to the system default program. ⚠️ **HTML is generated by the frontend** (`editor/export.ts`), the backend only does IO—putting generation in the backend would require a second rendering implementation, see `05` §4.5 |
| `nota_export_reveal` | `(path: String)`, **reveal** it in the file manager (not open it)—used by the export setting's "Open containing directory after export". ⚠️ Unrelated to "Save As": export produces a different file, and the current document is not changed by a single byte |

**Insert image (1)** (added 2026-09-26, first batch of `docs/07` item 62)

| Command | Signature key points |
|---|---|
| `nota_image_place` | `(id: DocId, src: ImageSourceArg, alt: Option<String>) -> ImagePlaced`, **asynchronous + `spawn_blocking`** (must read disk, write disk; the network-address route downloads for up to 30 seconds). ⚠️ `src` is **one of three shapes**: `path` (local file) / `url` (network address) / `base64` (image from clipboard, **must be written to disk**). ⚠️ The frontend only supplies "where the image comes from / which document it is for / what the alt text is called"; **where to put it, whether to copy it, and whether to write an absolute or relative path are all computed on the spot by the host according to `Settings`**—if the frontend computed it again that would be a second criterion, and it cannot obtain the authoritative document path (for an unsaved document it still holds "the previous path"). ⚠️ Returns `ImagePlaced { markdown, savedTo, did, action }`, field names **hard-coded in English**, corresponding one-to-one with `bridge/types.ts`'s `ImagePlaced` |

**Upload image (3)** (added 2026-09-26, second batch of `docs/07` item 62)

| Command | Signature key points |
|---|---|
| `nota_image_upload_get` | `() -> { settings, willAutoUpload }`, the group read by the settings page. ⚠️ **Not put into `AppState`, read from disk every time**: it is very small (eight fields), and it is a file the user may hand-edit with an editor (`~/.config/nota/image-upload.toml`, **0600**); caching it would produce "why didn't my file change take effect". ⚠️ `willAutoUpload` is a computed **fact** (whether this machine will actually auto-upload), not a read-back of the `auto` switch—if the switch is on but there is no server, the UI must be able to show that |
| `nota_image_upload_set` | `(v: 上传设置)`, **replaces the whole thing** and writes to disk. ⚠️ It is separate from `settings.toml` not only because of permissions: this one holds the user's token (`Authorization: Bearer …`). ⚠️ The three gates (`enabled` / `auto` / `nota-auto-upload` in the document front matter) are **all required**, see the file header of `commands/image_upload.rs` |
| `nota_image_upload_one` | `(id: DocId, src: ImageSourceArg, alt: Option<String>) -> ImagePlaced`, **the manual upload** (the "Upload" box checked in the dialog). ⚠️ **Asynchronous + `spawn_blocking`** (must read disk, must go online, up to 60 seconds). ⚠️ It shares the same "upload this one" with the automatic route: **manual is "upload first, write to disk only on failure", automatic is "write to disk first, keep the local address on failure"**—different directions, same result (the document always ends up with a usable address) |

**Export via pandoc (2)** (added 2026-09-25)

| Command | Signature key points |
|---|---|
| `nota_pandoc_probe` | `() -> PandocProbe`. ⚠️ **Asynchronous + `spawn_blocking`**: it must start a process to ask for the version, and synchronous commands run on the main thread—waiting there freezes the UI |
| `nota_pandoc_export` | `(app, format: String, markdown: String, target: String, doc_path: Option<String>, html: Option<String>) -> PandocExport`, **up to 180 seconds**, also via `spawn_blocking`. ⚠️ Seven formats (PDF / Word / RTF / EPUB / LaTeX / ODF / OPML) are converted **using the pandoc on the system**—Nota neither bundles nor downloads it (see the narrow scope in `docs/10` §11.2); ⚠️ **the save destination is chosen by the frontend**, no fallback filename here; ⚠️ PDF has **two routes** (pandoc preferred, falling back to Nota's built-in WebKit printing if that fails), and the return value's `route` indicates which route was taken this time |

> 📌 **Those eight `nota_slidev_*` have been deleted as a whole group** (2026-09-25). After Slidev moved into a plugin,
> the server-starting route is the plugin's command (`nota_plugin_call`), and on the host side only `devserver.rs` remains
> to provide the mechanism, **registering not a single command**. So this section went from ten groups to **eight groups**; on 2026-09-26 insert image
> and upload image each added a group, so now it is **ten groups** (and 49 commands).
> ⚠️ This "ten groups" refers to **those that have item-by-item tables below in this section**; the full set is **nineteen groups, 75 commands**
> (recounted for the tenth time on the evening of 2026-09-27; at the ninth pass it was fifteen groups, 63 commands).
> Also, among the **nine other groups**, five appear in the command-name table above (only at the ninth pass was it discovered that none of them had ever entered this section),
> and the remaining four groups (session 6 / path classification 1 / webview 2 / window 1) **have not even entered that table yet**—
> their item-by-item explanations exist only in `docs/02`.

**Native menu (1)**

| Command | Signature key points |
|---|---|
| `nota_native_menu_apply` | `(app, nodes: Vec<MenuNode>) -> Result<bool, String>`. Returns `bool` rather than `()`: **the frontend relies on it to decide whether to hide the self-drawn menu bar**, `false` = the native menu failed to attach (Tauri/window system error), in which case keep using the self-drawn one |

**Startup and handshake (2)**

`lib.rs`'s own two, not under `commands::*`—each of them depends only on a single module-level pure function,
not enough to justify a separate command file group.

| Command | Signature key points |
|---|---|
| `nota_frontend_ready` | `(app: AppHandle) -> Result<(), String>`, **intentionally a no-op today**, see the next section |
| `nota_startup_file` | `() -> Option<String>`, the file given on the command line at startup (`nota 笔记.md` / the file manager's "Open with Nota"). ⚠️ **The host only relays the path, it does not open it itself**: the open action exists in only one place in the frontend (`App.tsx::openPath`, including "show a banner if it cannot be read"), and writing another copy in the host would be a second source of truth, and errors in `setup` can only go to the terminal. ⚠️ The argument-picking rules are in `cli.rs` (does not check existence, does not read the file) |

⚠️ `nota_plugin_call`'s `plugin` **must** be the registrant's own id (carried over from the list
pulled back by the **command** `nota_plugin_menus`), **guessing which plugin it belongs to from the command name is forbidden**—
when two plugins have the same name, a wrong guess means silently calling another plugin's command.
(⚠️ The original text here said "carried over from the `nota_plugin_menus` **event**"—that was the wording
before BUG-13, and those two events have been deleted. After switching to a command the **semantics are actually smoother**: the list is "pulled on demand" to begin with.)

⚠️ On the frontend side there is also a batch of commands **declared in `ipc.ts` but with no callers today**:
`api.doc.get` / `hasUnsaved`、`api.workspace.close`、
`api.plugin.setEnabled` / `findCommand`。
see the leftover items in "Assembly on the frontend side" in this document.
(⚠️ This list was recounted on 2026-09-25: it originally also listed `reload` / `settings.set` / `call` / `menus`
four entries, **they all have callers now**—someone wired them up after the list was last updated, and nobody came back to delete them.
The criterion is `grep -rn 'api\.<组>\.<名>(' src/ --include=*.ts --include=*.tsx | grep -v ipc.ts`.)

⚠️ **This list will go stale, count it again before use** (`grep -rn "api\." src --include=*.tsx`).
This batch alone caught two stale entries: `api.doc.setActive` **already has a caller** (after BUG-6 was fixed,
the effect in `App.tsx` that depends only on `activeId`), and `api.plugin.panels` too
(wired up in the BUG-13 batch).
⚠️ **On 2026-09-24 another group with existing callers was added**: `api.export.write` / `api.export.print`
(call sites are all in `ui/useExport.ts`), **they should not appear in the list above**. **The judgment "declared but nobody calls it" is like "so-and-so does not exist",
a negative proposition that must be verified by grep**—copying from the previous version is simply wrong.
⚠️ In the list, `api.plugin.menus`'s "nobody calls it" **is temporary, not an omission**: the menu bar is not done yet
(`docs/07` backlog item 40), and the pulled-back list currently has nowhere to go.

### Channel B: backend → frontend (Tauri events)

**A total of 11 host event names + 1 plugin-defined channel** (the frontend `events` table is in
`src/bridge/ipc-events.ts`, all eleven have constants in it).

⚠️ **Recounted once on 2026-09-28; previously this said "5".** Those five are the first five rows of the table below;
the **five** added gradually in between (`focus-state` / `focus-beep` / `file-changed` /
`second-instance` / `format-key`) **were not registered in this "master table" at all**.
⚠️ The three sources of truth (the `events` table in `ipc.ts`, the `EVENT_*` constants in each file, the frontend's own `on(...)`)
have always been correct, **only this table stayed put**—**a count like "N in total" must either be counted on the spot or not written at all**,
this sentence has been said many times in this repo, and this time we fell into the same pit again.

| Event name | Who emits | Payload | Does the frontend receive it today |
|---|---|---|---|
| `nota:notify` | `lua/api/ui.rs:68` (`nota.ui.notify`) | `{plugin, message, level}`, `level ∈ info/warn/error/success` | ✅ subscribed → `toast()` |
| `nota:document-edit` | `lua/api/document.rs` and `mcp/host.rs` | `{id, op: "insert-at-cursor" | "replace-all", text, origin}`. Both are editor intents: `insert-at-cursor` inserts at the live selection; `replace-all` commits one undoable transaction. | ✅ subscribed → `ui/useAppEvents.ts` → `EditorPaneHandle`; non-active ids refresh document metadata for the next mount |
| `nota:plugin-panel` | `lua/api/ui.rs:249` (`nota.ui.refresh`) | **empty**—"this panel's content changed, pull it again" | ✅ subscribed → `pluginPanelContent(…)` |
| `nota:plugin-panel-focus` | `lua/api/ui.rs` (`nota.ui.show`) | `{plugin, id}`—"Please open the right panel and switch to this page" | ✅ Subscribed → `ui/usePlugins.ts` → `PluginDock` |
| `nota:plugin-review` | `lua/api/ui.rs:300` (`nota.ui.review`) + `commands/plugin.rs:209` + `plugin/mod.rs:456` | **Empty**—"the block laid out in the edit area changed" | ✅ Subscribed → `api.plugin.review()` |
| `nota:native-menu` | `lib.rs:243` (Tauri's menu callback) | Command **id** string | ✅ Subscribed → see `menuHandlers` |
| `nota:focus-state` | `focus/mod.rs:422` (that beat's loop) + `commands/focus.rs:27` (`get` / `start` / `stop` each reply once first) | `FocusState` snapshot | ✅ Subscribed → `ui/useForceFocus.ts` (the status bar cell) |
| `nota:focus-beep` | `focus/alarm.rs:51` | **Empty**—"it's time to sound" (**timbre belongs to the frontend**) | ✅ Subscribed → `ui/useFocusAlarmSound.ts` |
| `nota:file-changed` | `watch.rs:275` (the discovery half) | `{id, path, hash}`—**the file on disk was modified by another program** | ✅ Subscribed → `ui/useExternalChanges.ts` |
| `nota:second-instance` | `single_instance.rs:307` (the route handed over by the second process) + `mcp/host.rs:204` (reusing the same name) | Three kinds: "raise window" / "open a certain path" / report error (see `bridge/payloads.ts`) | ✅ Subscribed → `ui/useAppEvents.ts` |
| `nota:format-key` | `format_keys.rs:175`—⚠️ **the GTK capture-phase layer, neither a command nor Lua** (2026-09-28, **BUG-49**) | Command name (`bold` / `italic`) | ✅ Subscribed → `ui/useMenus.ts` (uses **exactly the same** criterion as `keydown`). ⚠️⚠️ **Measured on 2026-09-29: this event never fired even once in the real program** (the producer never triggers in the real program); the frontend subscription is a **fallback**, see item 3 below |
| `nota:update-progress` | `commands/update.rs` (app update install thread, 2026-10-19) | `{phase, downloaded, total}`; `phase` is `downloading` / `installing` | ✅ Subscribed → `ui/SoftwareUpdatePane.tsx`, draws determinate or indeterminate progress; it is a "happening" event and does not carry list state |
| `plugin:<channel_id>:<name>` | `lua/api/mod.rs:217` (`nota.event.emit`) | Plugin-defined (Lua value → JSON) | ✅ Routed through `PluginEventBus` to Lua subscribers of that exact channel; the same payload is also emitted to the frontend for future listeners |

⚠️ **There used to be two more, `nota:plugin-menu` and `nota:slidev-stopped`, both deleted.**
The former is a **declaration (state)**; sending it as an event is bound to miss—registration happens at plugin load, subscription after mount,
so now it is **pulled** from the registry instead (`nota_plugin_panels` / `nota_plugin_menus`, BUG-13);
the latter **has no producer anymore** after preview stopped opening a separate window (2026-09-25, see §Slidev preview above).
**Criterion: a declaration is state → pull; a happening is an event → push.** And `plugin-panel` / `plugin-review`
push **the action "it changed just now"** (the payload is empty; on receipt, re-pull), so they do not violate this criterion.

Four things to explain about the table above:

1. **`nota:document-changed` is retired.** Plugin and MCP writes now use `nota:document-edit` with `op = "replace-all"`. The frontend commits that replacement as one editor transaction, so undo still works; `document-changed` remains only as a legacy event constant and has no producer.
2. **`<name>` in `plugin:<channel_id>:<name>` is the original text given by the plugin and is not normalized.**
Only the plugin id section goes through `channel_id()`. If `name` contains `.`, `emit` will error on the spot
(`only alphanumeric, '-', '/', ':', '_' permitted`). Built-in plugins use names like `git:status`
and `ai:preview` with colons; colons are in the allowed set, so there is no problem.
3. ⚠️ **`nota:format-key` is the only event in this table whose "producer is neither a command nor Lua"**
(2026-09-28, BUG-49): it is emitted by the keyboard controller in the **GTK capture phase** at `src-tauri/src/format_keys.rs`
—the **design-time** rationale was "WebKitGTK swallows `Ctrl+B` /
`Ctrl+I` as its own editing commands **before** dispatching the key to the DOM, so the DOM layer never receives it; menu accelerators are also checked at the **end of bubbling**
and likewise never receive it; the capture-phase `GtkEventControllerKey` is always earlier than the WebView, so only it can send this".
⚠️⚠️ **Measured on 2026-09-29: that rationale does not hold; this event never fired even once**—under `NOTA_DEBUG=1`,
4 times `Ctrl+B` + 1 time `Ctrl+I`, the log only has "installed", **0 entries of "intercepted"**. The two measurements that overturned it are:
① in the minimal reproduction, the web-side JS does receive `key=b ctrl=true`; ② in the real program, that `window` listener also receives it.
**The real culprit of BUG-49 / BUG-53 is elsewhere**: `Mod-b` / `Mod-i` are bound **twice** (upstream `strongKeymap` /
`emphasisKeymap` + the menu table's `fmt.bold` / `fmt.italic`); both commands are **toggles, and running twice exactly
cancels out**, which looks like "pressing does nothing"; the fix is to add, as the first statement of the `window` listener at `ui/useMenus.ts`,
`if (e.defaultPrevented) return;` (ProseMirror's listener is attached to the contenteditable and is earlier than `window`).
⚠️ Therefore this row **today describes a dead chain**: the producer never triggers in the real program, and the frontend subscription is only a **fallback**.
The `format_keys.rs` layer **is currently kept**; **"delete or keep" is a pending decision** (deleting it requires touching `lib.rs`'s
`on_page_load`, the frontend's `nota:format-key` listener, `ipc.ts`'s channel name, and several documents;
the account is in `docs/07`'s BUG-49).
⚠️ **Why is it still an "event"**—the criterion is still that line "**a happening is an event → push**": what happens in the design intent is
**the action** "the user pressed `Ctrl+B`", not a pullable state (no ledger records "whether it is currently pressed").
This criterion is still correct today; there is just **no producer**.
⚠️ The payload **is just a string**; `bridge/payloads.ts` has **no** type shell for it, so do not add another layer for people.
⚠️ **Installed only on Linux**: on macOS / Windows these two keys already reach the DOM,
and installing it would collide with that `keydown` and execute twice. The file header now states both sides: **the designed argument + the process by which measurement overturned it**.
4. ⚠️ **The plugin UI's receiving end is already wired (2026-09-22, BUG-13), but it goes through "pull", not "push".**
`register_panel` / `register_menu` no longer `emit`; instead they are written into the plugin's Lua registry
(`nota_panels` / `nota_menus`), and after mounting the frontend calls `nota_plugin_panels` /
`nota_plugin_menus` to **pull** once. The original two event names and the corresponding
`PluginPanelPayload` / `PluginMenuPayload` in `ipc.ts` **were deleted together**—keeping them would only let the same mistake repeat.
⚠️ **Those two names were later reused by "action" events**: `nota:plugin-panel` is now
the channel for `nota.ui.refresh`, and `nota:plugin-review` is for `nota.ui.review`.
This is not reinstalling what was deleted—**what was wrong back then was "using events to send declarations", not the name**:
today these two push **the action "go re-pull"** (the payload is empty); on receipt, pull; losing it does not affect correctness.
📌 The three loose ends of this item (`api.plugin.call` has no caller, the panel content is empty) **have all been
settled on 2026-09-24**: the menu bar was done (`docs/07` items 40/42), the panel DSL landed (item 15,
sixteen kinds of `kind`, see `docs/13` §8.5).

### `nota_frontend_ready`: **intentional no-op**

```rust
#[tauri::command]
fn nota_frontend_ready(app: tauri::AppHandle) -> Result<(), String> {
    let _ = app;
    Ok(())
}
```

It **does nothing** today; this is **not an omission**. The reason it exists was originally to solve a race:
the plugin loads in `setup()` (registering menus/panels in `on_load`), and at that moment the WebView has not even
registered `listen()`—**the event is sent with no receiver, and no error is reported** (Tauri's `emit`
silently succeeds for channels with no listener).

⚠️ **But the plan of "from then on change registration to push, then record and replay" is wrong, not unfinished** (BUG-13).
It would give the panel list **two sources of truth**—the frontend's event ledger and the plugin's own registry—
and if a replay misses once, or the frontend is not idempotent, the two sides silently diverge, **exactly the same as the problem it was meant to solve**.
The criterion is hidden in the original text: a design that needs "idempotence" as a fallback usually means the state is stored twice.

**What is truly correct is "a declaration is state → pull; a happening is an event → push"** (the set this repo's `nota_commands`
has long been using). So:

- Panels and menus **do not send events at all**; they are written into the Lua registry, and after mounting the frontend calls a command to pull once—
that race does not exist, so replay is not needed (see item 3 in the previous section);
- This command **is kept**, but its use is narrowed to "**the WebView can receive events from this moment on**"
(`api.frontendReady()`; on failure only `console.warn`). It also answers a real question—
events pushed early during startup are bound to be lost; if we later want to add "buffer first, then resend after this shot", that lands here.

The complete record of the design being overturned is in `docs/07-feature-status.md` BUG-13 and item 16
(the number is kept; the status is **obsolete**).

---

## Layering of the plugin subsystem

Three layers, each doing only one thing. When reading the code, read in this order:

```
PluginHost                      plugin/mod.rs
  ├─ discover(resource_dir, &HostContext) -> Self   扫目录、按 id 去重、查通道撞名
  ├─ plugins: Vec<LuaPlugin> + disabled: HashSet<String>
  └─ call_command(&self, plugin_id, command, args) -> Result<mlua::Value>   派发
            │
            ▼
LuaPlugin                       lua/mod.rs               一个插件一个 Lua 状态
  ├─ load(manifest, ctx)        install() → api::build() → 跑 entry chunk → on_load(nota)
  ├─ state: Loaded | Failed(String) | Disabled
  ├─ rejected(manifest, reason) 连 Lua 都不用建（通道撞名那条）
  ├─ unload(&self)              调 on_unload，然后对象被丢弃、Lua 状态一起没
  └─ call_command(&self, name, args)   从 registry 的 nota_commands 取函数调
            │
            ▼
lua/api::build(lua, manifest, ctx)  -> Result<Table, NotaError>   lua/api/mod.rs
  ├─ 永远可用：version / api_version / plugin_id / log / command / event / diff / i18n
  │              （diff 是 2026-09-24 加的**纯函数**表：一段文本进、一段文本出，
  │                不碰文档不碰磁盘，见 lua/api/diff.rs 与 `docs/13` §11；
  │                i18n 是 2026-09-25 加的**只读**表：宿主用插件自己的目录拼出
  │                `lang/<tag>.toml`，插件只交**键**，见 `lua/api/i18n.rs` 与 §界面语言）
  ├─ document.read | document.write  → nota.document
  ├─ fs.read | fs.write             → nota.fs
  ├─ process.git                    → nota.git
  ├─ process.devserver              → nota.devserver （宿主替插件起清单里那**一条**命令，
  │                                                  见 devserver.rs 文件头，2026-09-25 加）
  ├─ ui.notify|ui.open_url|ui.panel|ui.menu → nota.ui
  ├─ system.exec                    → nota.process   （git/pandoc/slidev whitelist + cwd/timeout）
  ├─ network.http                   → nota.http      （HTTPS default; allowInsecureHttp separate）
  ├─ settings.own                   → nota.settings
  ├─ data.own                       → nota.data
  ├─ state                          → nota.storage   （per-plugin atomic JSON object）
  └─ mcp.client                     → nota.mcp       （outbound localhost Streamable HTTP only）
```

### Three design judgments that run through this layering

1. **Install tables by capability, not empty shells.** Without requesting `document.read`, `nota.document` is `nil`—
not "exists but errors when called". Reason: the former lets plugin authors find the problem **during development**, while the latter errors only after writing;
it also makes "permission" structural, rather than a check at runtime.

📌 **History (settled)**: `nota.http` / `nota.settings` used to be the only exception—
the capability was declared but the feature was not done yet, so a table that "explicitly says not implemented" was installed, so that plugin authors get
"not yet implemented (docs/07 item 12)" instead of `attempt to index a nil value`.
**Both tables landed on 2026-09-24** (`lua/api/http.rs` / `lua/api/settings.rs`,
see `docs/07` items 12/13), so now **there is no exception**: `nil` just means "not requested or not implemented",
and the difference between the two cases is answered by the capability list itself. The "fake table" path under `装_ui吗()` was deleted as well.
⚠️ **There is another pitfall (a former defect, fixed on 2026-09-22, see `docs/07` BUG-8)**:
the `nota.ui` table **itself** also has a criterion—each method **inside** the table is checked once
(four places today: `ui.rs:62` `UiNotify`, `:83` `UiPanel`, `:96` `UiMenu`, `:109` `UiOpenUrl`),
and **outside** the table there is another check of "whether to install the table". **The two layers multiply**:
a plugin that only requests `ui.panel` has the table, `register_panel` exists, but `register_menu` is `nil`.
And this outer criterion originally **missed `ui.menu`**, so a plugin that only requests `ui.menu` got
`nota.ui` as **`nil`**, and calling `register_menu` directly `attempt to index a nil value`
—the `ui.menu` capability was **effectively useless**. Both built-in plugins request `ui.panel`, so it was never exposed.

**The fix did not stop at "adding the missing item"**, but **made the two layers generated from the same array**: in `lua/api/mod.rs:336`
   ```rust
   const UI能力: [Capability; 4] = [UiNotify, UiPanel, UiMenu, UiOpenUrl];
   fn 装_ui吗(manifest: &Manifest) -> bool { UI能力.iter().any(|c| manifest.has(*c)) }
   ```
⚠️ there were 3 items at the time; when `ui.open_url` was added on 2026-09-25 it became **4 items**—
**it was exactly this test case that forced them to be changed together** (adding a criterion only to `ui.rs` and forgetting to add it to the array makes it red).
Add another test case that uses `include_str!("ui.rs")` to **count the criteria**—whoever adds a fourth
`ui.*` criterion to `ui.rs` and forgets to add it to the array makes the test red. **This is the real takeaway from this pitfall: the two layers of criteria must share one source,
otherwise "each layer looks right on its own" yet together they still fail.**

📌 **This passage tripped once; recorded here**: during the 2026-09-22 check, only `grep` to `api/mod.rs:83`
that line's `set(...)` was looked at, **the previous line's `if` was not**, and it was concluded "unconditional call, the document is making it up",
turning an originally **correct** statement into a wrong one, and the wrong conclusion was even passed on to another documentation-writing agent.
Lesson: **before judging "there is no condition", you must look at the surrounding lines; `grep -n`'s single-line output misleads judgment.**

2. **One broken plugin must not drag down startup.** See the two rows in the "what happens when each step fails" table above.

3. **Two gates for the sandbox.** The first is the standard library whitelist **listed by this repo itself** (`lua/mod.rs`'s
`硬化的_lua()`): only `coroutine`/`table`/`string`/`utf8`/`math` are opened, then
`io`/`os`/`package`/`require`/`loadfile`/`dofile`/`debug` are set to `nil` one by one.
The second is in `lua/api/`: all external capabilities are provided **only** through `nota.*`,
and each item is installed or not according to the capability declared in the list.
In other words—**what a script can do = what the list requests; there is no bypass**.
For details and "why Lua", see `docs/12-plugin-runtime.md`.

⚠️ **`require` is an exception to this, as of 2026-09-27**: `装require()` restored a
`require` that **only looks for `.lua` in this plugin's own directory** (needed for multi-file plugins). It did not
`package` brought back—`.so`, `package.path`, and arbitrary file read are still all three equally unreachable
(`docs/12` §5.9 has a line-by-line comparison). So that sentence should be read as "**`nota.*` is the only external
channel**", not as "the term `require` does not exist in the plugin".

⚠️⚠️ **This paragraph originally said "the first fence is the one mlua provides: `Lua::new()` loads only a safe subset of the standard library,
and `io`/`os`/`debug`/`package`/`require` all do not exist"—that was false (BUG-10, fixed).**
mlua's `ALL_SAFE = StdLib((1 << 30) - 1)` includes all of bits 0–29,
while `IO` is bit 2, `OS` is bit 3, and `PACKAGE` is bit 8—**all of them are included**,
and only bit 31, `DEBUG`, is excluded. Its "safe" means **cannot load C modules**.
Measured: `os.execute("touch /tmp/x")` really created a file, and `io.open("/etc/hostname")` really read its contents.
So **that fence was once effectively useless**—a plugin that requested only `ui.notify` could still `os.execute("rm -rf ~")`.
**Lesson: a library's `safe` wording is not a security promise; it is that library's own definition, and you can only confirm it by reading the source.**

### Two rules for discovery and deduplication

- **Scan two kinds of directories**: `paths::user_plugins_dir()` (user-installed) + `paths::builtin_plugins_dirs()`.
The user directory is scanned **first**, and whichever arrives first goes into `seen`; later plugins with the same name are skipped—"user overrides built-in" is a
natural consequence of the loop order, with no extra check needed.
- **Deduplicate by the `id` in the manifest, not by directory name.** Directory names are a filesystem matter and users can change them freely;
`id` is the name declared in the manifest and referenced by plugins among themselves. Deduplicating by directory name would produce cases like "rename a folder and you get an extra
copy of the plugin". In debug builds, `builtin_plugins_dirs` additionally returns several development-mode directories (since 2026-10-09, the first in order is the **sibling plugin repository** `Nota-plugins/plugins`, see `docs/11` §1.1),
so after editing Lua, saving takes effect immediately without recompiling.
- ⚠️ **The current installer package does not include plugins**: `tauri.conf.json`'s `bundle.resources = {}`,
the four official plugins are released separately from an independent repository and installed in the user directory. In development mode they are still loaded from the sibling
`Nota-plugins/plugins`; do not misread "development mode can discover four plugins" as "the release package ships with four plugins".
- 📌 **2026-11-01 development-time hot reload**: developer mode can enable `general.lua_hot_reload`,
the host watches `.lua` / `plugin.toml` and replaces with a new instance transactionally; on failure the old Lua state is retained.
It is off by default, and turning off developer mode also stops the watcher.

### Channel name normalization (`plugin::manifest::channel_id()`)

**Tauri event names allow only alphanumerics and `-` `/` `:` `_`; dots are invalid.** But the manifest's `id`
allows dots (`nota.git` and `nota.ai` are written that way). So when composing event channel names you **must** pass through
`channel_id()`—it replaces every character not in the allowed set with `-`.

The symptom of omitting it: the plugin loads "successfully", but the first `emit` throws, and **you cannot tell at all from statically reading the code**.

The cost is that `.` and `_` become the same character as `-` in channel names, so `nota.git` and `nota-git`
collide into the same channel. Both spellings are legal ids, and once they collide the event cannot be traced to its sender, so
`PluginHost::discover()` **marks the latter as a load failure** and states the reason, rather than letting them silently mix together.

---

## Assembly on the frontend side

### `main.tsx` → `App.tsx`

`main.tsx` does only four things: `installErrorHooks()` (attach global error and unhandled Promise rejection handlers;
after packaging there are no devtools, so if such errors are not attached they are completely silent), find `#root` (if not found, directly `throw`),
`createRoot` + `StrictMode` render `<App />`, and `import` two CSS files
（`styles/theme.css`、`styles/app.css`）。

`App.tsx` is **the shell and all state**. It does only three things—**fetch data, dispatch events, compose layout**;
all editor work is in `ui/EditorPane.tsx`, and all file-tree work is in `ui/Sidebar.tsx`.

⚠️ Note¹: since 2026-09-23, "the truth" **no longer always means the ProseMirror document tree**. `EditorPane` dispatches
two modes according to `viewMode`—`wysiwyg` mounts Milkdown (the ProseMirror tree is the truth), while `source`
mounts CodeMirror (**its `Text` is the truth**). So that unchanging rule must be rewritten as: **there is only one
authoritative text at any moment**, determined by `mode`.
⚠️ Since 2026-10-07 that value comes from `ui/useFileKindMode.ts` (**in-session state, not persisted**,
defaulting to `wysiwyg` on every launch), no longer from `settings.view_mode`—reason see the last paragraph of `03` §5.2.

### State held by `App.tsx`

| state | type | who uses it |
|---|---|---|
| `docs` | `Document[]` | tab bar, status bar, computation of `activeDoc` |
| `activeId` | `DocId \| null` | decides whether to render `EditorPane` or `Home` |
| `settings` | `Settings \| null` | the two appearance UI axes + `document_theme` (document theme id), `content_width` + `limit_text_width` (the body-width pair; since 2026-10-09 the **toggle defaults to off** = body column fills the width), `confirm_unsaved`……⚠️ **edit mode is not here** (since 2026-10-07 it is in-session state, living in `ui/useFileKindMode.ts`, see the last paragraph of `03` §5.2) |
| `workspace` | `string \| null` | sidebar file tree, toggle for `refreshTree` |
| `tree` | `TreeNode[]` | sidebar file tree |
| `plugins` / `panels` | `PluginInfo[]` / `PluginPanel[]` | the "Plugins" tab of the right plugin bar (manifest), the plugin status column of `Home`. ⚠️ **Which tab is currently active and what content each tab has fetched** are not here—they are all inside `PluginDock` (one content per tab, plus request sequence numbers), see `docs/04` §State |
| `themes` | `DocThemeInfo[]` | the "Themes" column in the menu bar (**all document themes**). **Fetched once at startup** |
| `settingsOpen` | `boolean` | whether the preferences dialog is open (`ui/SettingsDialog.tsx`). Entry point is menu "File → Preferences" |
| `toasts` | `Toast[]` | `Toasts` component |
| `dockOpen` / `sidebarOpen` / `sidebarTab` / `statusBarOpen` | `bool` / `bool` / `SidebarTab` / `bool` | collapse/expand of the three UI regions, and which page the left column is currently on |
| `confirmReq` | `{…} \| null` | controlled state of the custom confirmation dialog (`ui/ConfirmDialog.tsx`), paired with a `confirmResolve` ref storing the Promise's resolve |

⚠️ **There are several things that "look like state but are not actually in `App.tsx`"**, each with its own reason:

| name | owned by | why it is not `useState` here |
|---|---|---|
| plugin panel spread out in the editing area (`预览` / `收预览`) | host `plugin::ReviewState` (`ui/usePlugins.ts` relays it) | on a UI refresh / hot reload, "I am looking at the change the AI proposed" should not just disappear |
| UI language | module-level state of `src/i18n/index.ts` (components subscribe via `useT()`) | language is **global**, not a property of some component; `useSyncExternalStore` lets each component that uses it re-render itself, without passing it down from the top |
| which page the plugin bar is currently on, and what content each page has fetched | inside `PluginDock` | no second consumer (same as above) |

Plus one `editorRef: Ref<EditorPaneHandle>`—it is the **only** channel through which App enters the editor internals:
`getMarkdown()` (used to force sync before saving), `setMarkdown()` (used when a plugin has changed the document),
plus the **editor commands** forwarded from the menu/shortcut actions in `ui/commands.ts` (see `05`).

⚠️ `sidebarOpen` / `sidebarTab` / `statusBarOpen` / `dockOpen` are **controlled**:
all state is in `App.tsx`, and `Sidebar` / `PluginDock` / `StatusBar` do not hold it themselves.
⚠️ The exception is **which page is selected in the tabs** and the content of each page in `PluginDock`—that is "what was just fetched back from the plugin
at this moment", with no second consumer, so it is not lifted up (decided when tabs were introduced on 2026-09-24; panel content was always like this).
So the menu bar (rendered in `App.tsx`) can modify them directly—this is why "a shortcut can open a certain sidebar page"
(Ctrl+Shift+1 outline, Ctrl+Shift+3 file tree) works.

### What each effect does

| effect | dependencies | what it does |
|---|---|---|
| ~~startup~~ | — | ⚠️ **This entry moved to `ui/useStartup.ts` on 2026-09-26** (`App.tsx` was 1049 lines at the time), and is no longer in the table below. 📌 **Since 2026-10-19 it no longer waits for all IPC before `setSettings`**: first start the three tasks workspace / themes / startup-file in parallel, then `Promise.all` waits for settings / settings issues / UI language, and applies language and settings as soon as they arrive; only then does it wait for the first three and proceed with `refreshDocs()`, command-line files and session restore, and finally `api.frontendReady()`. 📌 **2026-10-21: plugin directory scanning also no longer blocks window creation**—`setup` first hosts an empty `PluginHost`, and after the window is created, plugins are discovered and loaded on a blocking thread; plugin read commands briefly wait for `ready`. ⚠️ Command-line files and UI language **each carry their own `catch`**; `alive` blocks setState after unmount. ⚠️ **`定语言(界面语言.effective)` must come before `setSettings`**. The startup profile is still read from settings and passed to `接上会话`. |
| event subscription | `[toast, refreshDocs]` | subscribes to `nota:notify` (→ toast) and `nota:document-changed` (→ when it is the active document and `origin === "plugin"`, overwrite the whole editor; if **it is not the current one being edited**, fall back to `refreshDocs()`, otherwise when the user switches back it would rebuild from old text and overwrite the plugin's change). On return, unsubscribe each one. ⚠️ **`activeId` is not in the dependencies**—it reads `activeIdRef` inside the callback, so this effect runs only once. ⚠️ The two `nota:plugin-panel` / `nota:plugin-review` are **not subscribed here**—they belong to `usePlugins` / `PluginDock` (whoever uses it subscribes) |
| active document reporting | `[activeId, toast]` | writes `activeIdRef` and `api.doc.setActive(id)`, so the backend's "active document" follows the tab the user is actually viewing (BUG-6) |
| appearance | `[settings]` | if `settings` has a value, `applyTheme(settings)` |
| document theme | `[settings?.document_theme, themes]` | if a theme with the same name is found, `applyDocTheme()`; if the name is empty or not found, remove the style |
| refetch file tree | `[refreshTree]` | and `refreshTree` depends on `workspace`, so it refetches whenever the workspace changes |
| shortcuts | `[accelIndex, menuHandlers, disabledCommands]` | listens for `keydown` on `window`, **dispatching via table lookup** (no longer checking keys one by one): key signature → command id → `menuHandlers[id]`. The table is derived from `ui/accel.ts::buildAccelIndex(菜单)`, and `菜单` is the `应用键位覆盖(注入最近文件(全部菜单, 最近), settings?.keys?.overrides ?? {})` entry in `App.tsx`—**factory keybindings are in the `accel` field of `commands.ts`, and user-modified ones are in `settings.keys.overrides`**. Full rules see `04` §4 |
| native menu | `[menus, disabledCommands, menuChecks, themes, documentTheme, menuRenderer, menuBarOpen]` | By default Nota's custom-drawn menu is used; when the appearance setting selects "system native" and the menu bar is enabled, `api.nativeMenu.apply(buildNativeTree(...))` is pushed to macOS/Windows/Linux, and an empty tree uninstalls it. Another effect subscribes to `nota:native-menu`, and on receiving an id routes it through `resolvePick`. See `04` §2.1c |

### Main chains (the first three + the fourth below)

```text
打字
  Milkdown listenerCtx.markdownUpdated
  → EditorPane.onChange
  → 300ms 去抖（SYNC_DEBOUNCE_MS）
  → api.doc.sync(id, text)          → DocumentStore::sync：写镜像、置 dirty、revision+1
  → onDocsChanged() = refreshDocs() → setDocs → 标签上的脏点、状态栏字数跟着动

存盘（Ctrl+S）
  saveDoc(id, shift)
  → 需要时弹保存对话框（未存过盘或强制另存）
  → editorRef.getMarkdown()          ← ⚠️ 关键：**存盘前强制同步**，因为镜像可能还差最后几次击键
  → api.doc.sync(id, text)
  → api.doc.save(id, target)         → 写盘、dirty 归零、revision+1
  → refreshDocs() + toast(已保存到 …)

Plugin document replacement:
  Lua nota.document.set_text / append_text
  -> DocumentStore::sync updates the backend mirror immediately
  -> emit nota:document-edit { op: "replace-all", origin: "plugin" }
  -> ui/useAppEvents.ts -> EditorPaneHandle.replaceAllFromHost
  -> one ProseMirror/CodeMirror transaction, undoable in one step
```

The third chain is the **cost** of the "frontend is the truth" rule: when a plugin changes the backend mirror, the frontend will not know by itself, so an edit intent must be emitted after every write. Before plugin commands and panel renders run, the frontend flushes the live editor text and the active document id to the backend. A missed emission still means "what you see in the editor and what is saved are not the same thing".

### The third-and-a-half chain: a plugin asks the editor to **make an edit for you** (`nota:document-edit`, item 14, 2026-10-04)

The cost of the "whole-document replacement" above is that **the undo stack breaks, the cursor jumps away, and layout state such as table column widths is all lost**,
so "insert a sentence at the cursor" should not use it. The path opened by item 14 of the second chain goes **in the opposite direction**—
the host **does not modify the mirror**, it only passes the intent back:

```text
插件改文档（**只改一处**）
  Lua nota.document.insert_at_cursor(text)      ← 一个字节的镜像都不动
  → 发 nota:document-edit {id, op:"insert-at-cursor", text}
  → ui/useAppEvents.ts → editorRef.插入在光标处(text)
  → editor.create.ts 里落一笔**真 ProseMirror 事务**（view.dispatch(tr.insertText(...))）
  → 正文变了 → 走上面那条 300ms 去抖 sync 回来 → revision 这时才动
```

⚠️ Why the host does not assemble strings itself to modify the mirror—**measured, it cannot be done**: the Markdown character-offset
coordinate system does not exist at block boundaries (inserting text at the start of a list item adds `- `, inserting text between two paragraphs adds a blank line),
the table is in `docs/05` §5.2b, and the measurements are pinned in the third group of `tests/caret-snapshot.test.ts`.
⚠️ So the plugin **cannot get the cursor offset** (`get_selection()` gives **the selected text**).
⚠️ This intent **is allowed to be dropped** (the editor is not mounted, the user has already switched documents)—it is not something that "happened",
it is "a request", and its rules differ from every other entry in the table.

### The fourth chain: a plugin spreads a panel over the editing area (`nota.ui.review`, added 2026-09-24)

```text
插件（AI 插件提了一份改动，用户想看）
  Lua nota.ui.review("preview")
  → 宿主 plugin::ReviewState 记下"哪一页"（单格）＋ 发 nota:plugin-review（空载荷）
  → App.tsx 的 usePlugins 收到 → api.plugin.review() 拉一次
  → App.tsx 给 .app-main 挂 data-review="true" + <ReviewPane>
  → CSS（styles/review.css）让正文**让位**，不是"二选一渲染"

用户点「回到正文」
  → 前端 api.plugin.reviewClose()（⚠️ 不走插件，见下）
  → ReviewState 清空 + 同一条事件 → ReviewPane 卸载、data-review 撤掉
```

⚠️ **The body block must not be unmounted** (it is only pushed aside by `data-review`): it hosts Milkdown,
and unmounting it means "the user looks at a change for a while, and when they come back the editor is rebuilt and the cursor and scroll position are gone".
⚠️ **Collapsing it has two buttons and two directions**: when the user clicks "Back to body" it goes through the **frontend** command
(`nota_plugin_review_close`), while the plugin collapsing it itself goes through `nota.ui.review(nil)`—
**both must exist**: the plugin knows what "the user clicked Done" means, the host does not.
⚠️ `ReviewState` is **deliberately not placed in `AppState`**: acquiring it does not need the `plugins` lock,
otherwise while the plugin is running (the host holds that lock), the "Back to body" button would not respond.

### Frontend legacy items (all known, not accidental)

| location | symptom | cause |
|---|---|---|
| `detectStyle()` of `applyTheme` | `guessDesktop()` always returns an empty string, so `ui_style = auto` **always falls back to Adwaita** | WebKitGTK does not tell JS about the desktop environment; switch once `color-scheme` of the XDG portal is integrated |
| ~~suffixes of the open dialog~~ (**fixed 2026-09-28**) | the filter of `openViaDialog` previously hand-copied a `md/markdown/mdown/mkd/txt` (**without `mdx`**), while the backend `is_markdown()` recognized `.mdx` | ⚠️ **Keep this entry as a record; do not change code according to it**: the suffix list was consolidated into a single copy on 2026-09-28 (`MARKDOWN后缀` of `editor/file-kind.ts`), the `open` dialog expands it directly, and the first group of `tests/file-kind.test.ts` reads the Rust source to check that both sides agree. ⚠️ The `save` table **is still narrow** (`md`/`markdown`/`mdx`), and that is **intentional**—it answers "what a new file is written as", not "which ones I read" |
| theme list is not rescanned | dropping a new `.css` into the theme directory **will not appear in the menu** | the list is fetched only once at startup (`docs/07` item 41). ⚠️ Changing it to polling is wrong—themes are something "the user changes only occasionally" |
| clicking blank space below the body does not focus | in an empty document ProseMirror is only one line tall, and clicking on the padding below **does not focus the editor**, so typing afterward does nothing | `padding: 48px 56px 120px` of `.editor-mount .milkdown` is dragged onto `.milkdown`, while the editable area is inside it. Fixing it requires expanding the hit area to the whole region, see BUG-15 |

---

## Related documents

| what to look up | where to go |
|---|---|
| signature and behavior of every file and every public function | `docs/02-modules.md` |
| fields and constants of `AppState` / `Document` / `Settings` / `Manifest` | `docs/03-data-structures.md` |
| which button currently works and which is an empty shell | `docs/04-ui-map.md`, `docs/07-feature-status.md` |
| how the editor is assembled, debounce and whole-document replacement semantics | `docs/05-editor-bridge.md` |
| how to add a plugin, capability table | `docs/11-writing-a-plugin.md`, `docs/12-plugin-runtime.md`, `docs/13-lua-api.md` |

## 0.22.0-unstable runtime synchronization

Math rendering now runs through a lazily loaded MathJax 4 engine instead of
KaTeX. The default output is SVG; a document theme that overrides `--font-math`
selects CHTML so the theme font can render directly. Themes should only set
`--font-math` when they bundle or reliably resolve a math font; leaving it
unset keeps the bundled SVG TeX output (Vellum relies on this). The engine
remains in the renderer and does not add a host command.

WYSIWYG line breaking is a decoration-only ProseMirror plugin. It preserves the
document tree, stored Markdown and undo history, and can be disabled through
Editor settings.

Linux captures GTK touchpad pinch events in the main WebView and forwards them
to the existing zoom controller. Windows native printing now uses a hidden
WebView2 window and the system print UI instead of starting Microsoft Edge.
