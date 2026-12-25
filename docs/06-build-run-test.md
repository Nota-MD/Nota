# 06 · Dependencies, Build, Run, Debug, and Test

> Last synced: 2026-12-20
>
> This document is an **expansion** of `AGENTS.md` §3. §3 gives the "three commands"; here we explain **why these three**,
> the known pitfalls of each step, how to view the UI without a monitor, and what each of the current `cargo test` entries pins down.
>
> ⚠️ **Test counts are recorded only in this document (Rust currently 826 / frontend currently 190 suites)**; everywhere else write "see `docs/06`".

## 2026-12-13 current build notes

- Official Distribution Profiles use `branding.uiStyle: "platform"` and
  `branding.lockUiStyle: false`. Each target compiles one native UI style:
  Linux gets Adwaita, Windows gets Windows 11, and macOS gets macOS. Vite
  filters all other `data-ui-style` CSS and Adwaita fonts from the frontend,
  while Rust generates the same one-item `BUNDLED_UI_STYLES` list. Organization
  builds may set a concrete built-in style and lock it; validate with
  `node tools/build-dist.mjs <profile> --dry-run`, which prints the bundled
  style.
- Release and preview workflows build every target through
  `npm run build:dist -- official --target <target> --bundles <bundles>`, so
  each platform selects its own profile diffs and compiles an isolated patched
  source tree instead of calling Tauri directly from the shared checkout.
- Release tags containing `-` publish as prereleases; version-only tags use
  `--prerelease=false --latest`.
- The Markdown code line-number switch controls both embedded CodeMirror
  editors and whole-document source mode. Code-block gutters use
  `--code-block-line-number`; source gutters use `--source-line-number`.
- The generated browser editor demo and its website deployment payload were
  removed. The website keeps only the static editing recording.
- Real system printing accepts explicit light themes or adaptive themes while
  Nota is in light mode. PDF export is not gated by print contrast rules.
- Run `npx tsc --noEmit`, `bash tools/test-frontend.sh`,
  `tools/i18n-check.sh` and `tools/doc-sync-check.sh` after changing these
  contracts. Packaging changes still require the normal native builds.

## 2026-12-15 release notes

- The release source version is `0.21.1-unstable`. The earlier
  `v0.21.1-unstable-rc3` test build is superseded by `v0.21.1-unstable`.
- macOS release jobs avoid Bash 4-only `mapfile`; the final DMG selection uses
  `find ... -print -quit`, which works with the Bash 3.2 shipped by macOS.
- Focused browser E2E covers one-step undo of host `replace-all` transactions,
  immediate WYSIWYG paragraph focus switching, Mermaid lower-edge left-click
  entry, and the WebKit IME handoff at an empty line start.
- Verification on this release: `tsc`, `npm run audit:all`, `npm run build`,
  `npm test` (190 suites / 2460 assertions), `cargo test --lib` (826 passed),
  and WebKit E2E (25/25) pass. Focused Chromium E2E for the new scenarios
  passes. The complete Chromium suite reports 157/181; representative failures
  reproduce unchanged on the pre-release HEAD, so they are existing debt rather
  than regressions from this release.

Cloud test artifacts use the `<next-patch>-unstable-rcN` version pattern. The
preview workflow builds the macOS Intel unsigned DMG. Windows x64 test packages
(`setup.exe` and a single-file portable EXE) are built locally. A Linux host can verify
Rust/frontend output but cannot produce a DMG; use a macOS host or the
`macos-15-intel` runner.

The current release source version is `0.21.2-unstable`. It carries the
`0.21.1-unstable` feature set plus two packaging fixes: profile builds keep a
relative `frontendDist` so Windows executables embed the frontend, and the
Debian synopsis no longer starts with the package name.

Tagged releases with a hyphen-free version publish to the stable channel.
Prerelease versions remain on `unstable`. Linux normalization names the Debian
changelog according to the same distinction: native stable packages use
`changelog.gz`, while prerelease packages use `changelog.Debian.gz`.
>
> ⚠️⚠️ **2026-10-09: The plugin source and its tooling moved to a separate repository** (`Nota-plugins`, at the same level as the main repository).
> ⇒ Any command in this document that writes **`tools/pack-plugin.py` / `tools/stats-state-test.lua` /
> `tools/ai-stream-test.lua` / `tools/stub-openai.py` / `tools/stub-slidev.py`**
> must be run **in the root directory of that repository** (those files have not been in this repository since 2026-10-09). The plugin side's own
> gate is `bash tools/check.sh`; for how the host finds plugins see `docs/11` §1.1.
> ⚠️ **Do not copy this number — use the current run as the source of truth** (`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l`
> and `cargo test --lib` report `N passed`, the two halves corroborate each other). Other sessions may be modifying the same directory,
> and this section of the document fell behind twice on 2026-09-27 alone (see the "currently N entries" passage in §6.2).
> For the rationale see `docs/07` §4, second drift entry: this total has already drifted once.

---

## 1. Dependencies

### 1.1 System packages (the ones in the container)

**Only needed at build/run time, not distributed with Nota.** For licenses and distribution policy see `THIRD-PARTY.md` §3.

```sh
# 一次性。容器里跑，`-u 0` 免密（宿主的 sudo 要密码）
podman exec -u 0 tauri-dev dnf install -y gcc gcc-c++ make pkgconf-pkg-config \
    webkit2gtk4.1-devel openssl-devel libappindicator-gtk3-devel librsvg2-devel \
    nodejs npm git
```

| Package | What it does | What happens without it |
|---|---|---|
| `gcc` / `gcc-c++` / `make` / `pkgconf-pkg-config` | Compile Rust and `mlua`'s vendored Lua source | `cargo test` fails on the first line |
| `webkit2gtk4.1-devel` | Tauri's WebView on Linux | ⚠️ **Tauri 2 uses webkit2gtk **4.1**, which is not the same ABI as Folio's `webkitgtk-6.0`**; installing the wrong one still fails to compile |
| `openssl-devel` | TLS | Build-time error: `openssl-sys` not found |
| `libappindicator-gtk3-devel` | Tray icon (Tauri optional component) | Link failure at build time |
| `librsvg2-devel` | Icon rendering | Same as above |
| `nodejs` / `npm` | Frontend toolchain (Node **v22.23.1** in the container) | `npx vite build` is out of the question |
| `git` | **Runtime** dependency of the built-in Git plugin — `nota.git` starts a `git` subprocess, not libgit2 (for why see `docs/13` §`nota.git` file header) | The plugin loads **successfully**, but every call returns a `code != 0` result table, and `stderr` writes "`git` command not found, please install git first" |

The container also has `Xvfb` / `xdotool` / `ImageMagick(import)`, **needed for headless visual inspection** (see §5).
They are not in the install command above — they come with the toolbox image, as `podman exec tauri-dev command -v Xvfb xdotool import` can confirm.

### 1.2 Rust crates（`src-tauri/Cargo.toml`）

**Licenses are not recorded here** — that list is in `THIRD-PARTY.md` §1; do not write a second copy in both places.

| crate | Declaration | What it does here |
|---|---|---|
| `tauri` | `2`, features `["protocol-asset", "devtools"]` | Host framework: windows, IPC, WebView. `protocol-asset` provides the `asset:` protocol (the `asset:` source in the CSP); `devtools` lets **debug builds** open the WebView inspector (together with `capabilities/default.json`'s `core:webview:allow-internal-toggle-devtools`) |
| `tauri-plugin-fs` | `2` | Channel for the frontend to read/write files directly. ⚠️ **Registered but no permissions granted** — `capabilities/default.json` contains **none** of its permissions. The principle is written in that file's `description`: if it can be done through Nota's own `#[tauri::command]`, do not open plugin permissions |
| `tauri-plugin-opener` | `2` | Open URLs with the system default program. `opener:allow-open-url` is enabled |
| `serde` / `serde_json` | `1` / `1` | Serialization. Plugin command inputs/outputs go through JSON (the `commands/plugin.rs` file header explains why no custom types are defined) |
| `argon2` / `rand_core` | `0.5` / `0.6` (`getrandom`) | Developer bridge password hashing and OS-backed random salts/session tokens |
| `tiny_http` | `0.12` | Authenticated Host Control HTTP listener. It is bound only while developer mode and the bridge setting are enabled |
| `tauri-plugin-screenshots` | `2.2` | Window enumeration and capture for the authenticated `capture.window` method |
| `toml` | `0.9` | Read two TOMLs: the plugin manifest `plugin.toml` and user settings `settings.toml` |
| `mlua` | `0.12`, features `["lua54", "vendored", "serialize", "send"]` | Lua 5.4 plugin runtime. Each of the four features has its purpose; see the passage after §1.4 for details |
| `thiserror` | `2` | Boilerplate for `NotaError` |
| `dirs` | `6` | Probe XDG directories. **Used only in `paths.rs`** — scattered `dirs::config_dir()` is the first thing to rot when the storage method changes |
| `ureq` | `3` (default features: `rustls` + `webpki-roots` + `flate2`) | **Only for `nota.http`, i.e. only for plugins** (2026-09-24). Chosen because it is **synchronous** — the plugin side is already a blocking Lua call, so the host can just put it in `spawn_blocking`; switching to `reqwest` would drag async into every layer of the Lua bridge. ⚠️ The default features do **not depend on system OpenSSL** (no need to install `libssl-dev` in the container), while **enabling `native-tls` pulls the system library back in**. See `docs/13` §9 |
| `notify` | `8` | ⚠️ **Zero references**, see §1.4 |
| `similar` | `3` | ⚠️ **Zero references**, see §1.4 |
| `shlex` | `1` | ⚠️ **Zero references**, see §1.4 |
| `tauri-build` | `2` (`[build-dependencies]`) | Build-time code generation; `build.rs` has just one line, `tauri_build::build()` |
| `libc` | `0.2` (`[target.'cfg(unix)'.dependencies]`) | `window_registry::process_alive`: on Unix, use `kill(pid, 0)` to clear window registrations of dead processes. ⚠️ **Do not** put it under `target_os = "linux"` — macOS is also `unix`, and a Linux-only declaration makes local macOS `cargo check` report `cannot find crate \`libc\`` |

Linux bindings must stay in the same dependency family as Tauri. Tauri 2.13
uses `gtk` 0.19 and `webkit2gtk` 3, and Cargo rejects a second crate linked to
the same native GTK or WebKit library. Bump these direct dependencies with the
Tauri runtime and update `Cargo.lock` together; do not leave the npm packages
and Rust crates on different Tauri minor versions.

#### The four features of `mlua`, each one is required

| feature | What happens without it |
|---|---|
| `lua54` | Defaults to Lua 5.5/latest; `Lua 5.4` is the version Nota publicly commits to (`AGENTS.md` §1) |
| `vendored` | Compiles Lua 5.4 source into the binary, no dependency on system `liblua` — **the container has no `liblua` at all** |
| `send` | ⚠️ **`Lua` must be placed in Tauri's managed state (cross-thread); without this feature the whole struct fails to compile**. And the error message **does not mention** the `send` feature. This is also written in `AGENTS.md` §4b |
| `serialize` | `commands/plugin.rs` uses `mlua::LuaSerdeExt` (`to_value` / `from_value`) to convert between JSON and Lua values |

### 1.3 npm dependencies (`package.json`)

| Package | What it does |
|---|---|
| `@milkdown/kit` | Editor kernel meta-package: a wrapper around ProseMirror + remark. `preset/commonmark`, `preset/gfm`, and several `plugin/*` all come in through it |
| `@milkdown/plugin-prism` | Code block syntax highlighting. ⚠️ **Must be explicitly written into `package.json`** — it is not in `@milkdown/kit`'s `exports` transpilation table, and it is **not** a transitive dependency of the kit; omit it and you get a single `Cannot find module` (`AGENTS.md` §4b) |
| `refractor` | The highlighting engine under `plugin-prism` (a hast wrapper around Prism). ⚠️ **Since 2026-09-22 it has become a "directly used" package**: `src/editor/create.ts` has a line `import "refractor/all"`, used to expand the language table from 36 to 400 names. The criterion is the same as `plugin-prism`: if `src/` has a line `import "x"`, then `x` must be in `package.json` |
| `@milkdown/plugin-math` | Math formulas (bundles `remark-math` and `katex` internally). ⚠️ **Dependency installed, no insertion entry point**; together with diagrams it is backlog item 3 |
| `@milkdown/plugin-diagram` | Mermaid diagram **nodes and input rules**: `` ```mermaid `` 围栏 → `diagram` 节点（`atom`，源码存在 `attrs.value` 里）。⚠️ **它自己不画图**——`toDOM` 只有一句 `dom.textContent = code`，全包没有一处 `mermaid.render`。画的那一半是本仓的 `src/editor/diagram-view.ts` (2026-09-26). **It is also the source of that pile of oversized chunks** (see §4) |
| `mermaid` | The one that actually draws (10.9.8). ⚠️ **Explicitly listed in `package.json`**, not piggybacking on `plugin-diagram`'s nested dependency — the reason is in the `src/editor/diagram-view.ts` file header: that package's `exports` only declares `"."`, and any subpath import is rejected by both `tsc` and `vite` |
| `katex` | Formula rendering. ⚠️ **This line has already been stale once**: the original text said "nothing in `src/` directly imports it". Since 2026-09-22 `src/main.tsx` **does import its styles** (`katex/dist/katex.min.css`) — that line was previously missing, consequences in `docs/05` §2.2. Another purpose of listing it in `package.json` is to pin the version at `^0.16.11` |
| `dompurify` | **Safe rendering of block-level HTML**. Since 2026-10-25 `editor/html-block-view.ts` imports it directly; although it was previously installed transitively via `@milkdown/kit` / Mermaid, direct use requires direct declaration. The configuration only allows document tags and attributes, plus an additional URL gate |
| `@codemirror/state` · `view` · `commands` | **Source mode** (`src/editor/source.ts`) state container / view / keymap and undo stack. ⚠️ A set **parallel to** Milkdown, not its plugin — see `docs/05` §2.5 |
| `@codemirror/lang-markdown` · `@lezer/highlight` | Markdown syntax tokenization and highlight tags. The `language` half (`syntaxHighlighting` / `HighlightStyle`) also comes in through `@codemirror/language` |
| `@codemirror/language` | Mechanism for mapping tokens to styles (`notaHighlight`) |
| `react` / `react-dom` | UI framework (React 19, `main.tsx` uses `createRoot`) |
| `qrcode` | Optional Nota official website QR code in share images. Dynamically loaded only after the user turns on the switch; the QR matrix is written as SVG paths, no external service requests |
| `@tauri-apps/api` | `invoke` / `listen`. **Used only in `src/bridge/ipc.ts`** |
| `@tauri-apps/plugin-fs` | ⚠️ Installed but **no permissions granted**, same as the corresponding Rust side above |
| `@tauri-apps/plugin-opener` | Open links with the system program |
| `@tauri-apps/cli`(dev) | `tauri dev` / `tauri build`; `package.json`'s `app` / `app:build` scripts call it |
| `@vitejs/plugin-react`(dev) | Vite's React support (fast refresh) |
| `vite`(dev) | Bundler. ⚠️ Fixed port `5273`, `strictPort: true`, rationale in §2.3 |
| `typescript`(dev) | `tsc --noEmit`. `noUnusedLocals` / `noUnusedParameters` / `noUncheckedIndexedAccess` enabled |
| `@types/node` / `@types/react` / `@types/react-dom` / `@types/qrcode`(dev) | Types |

### 1.4 ⚠️ Three crates declared but unused

`notify` / `similar` / `shlex` have **zero references** under `src-tauri/src/` (for the criterion and disposition recommendations see
`THIRD-PARTY.md` §4, which has a complete table of "why it was added, current status, keep or delete").

**This section and `docs/06`'s dependency list are two sides of the same thing**; do not change only one:
`docs/09-doc-sync-policy.md` §2.3 pins "if `Cargo.toml` changes, `06` and `THIRD-PARTY.md` must be changed in the same batch".

---

## 2. Build and Run

### 2.1 Why `-u 1000` is mandatory

**The host (this Fedora machine) has no build toolchain**: `gcc` / `cargo` / `rustc` are all absent. So all builds run in
the toolbox container `tauri-dev`. The container offers two user identities; **daily work always uses uid 1000**:

| | `-u 0` (root) | `-u 1000` (daily user) |
|---|---|---|
| Purpose | **Only for installing packages** (`dnf install`, passwordless) | **All builds and runs** |
| Artifact ownership | Owned by root | Owned by uid 1000 |

The consequence of building as root is that root-owned files appear in `src-tauri/target/` and `dist/`,
**and later running `cargo build` as uid 1000 fails due to permissions** — and the error looks like a "compile error",
not a permission problem. Fixing it requires `chown` on the whole directory. So: **use `-u 0` for installing packages, `-u 1000` for everything else.**

⚠️ **Experienced this firsthand on 2026-09-26; record the symptoms and fix in full.** At the time `dist/` had already been written by root, so `npx vite build` **run on the host** ended with this line:

```
[vite:prepare-out-dir] EACCES, Permission denied: /home/lqy/项目/…/Nota/dist/assets
```

Note that it blew up **after** `2438 modules transformed`, and appeared under `error during build:` with a rollup call stack — **it looks like a plugin/bundling error but is actually a permission problem**, very easy to investigate in the wrong direction. The step it died at was "clearing the output directory". Fixed on the spot:

```sh
podman exec -u 0 -w "$PWD" tauri-dev chown -R 1000:1000 dist
```

⚠️ Also record a useful fact: **this host machine does have Node** — `npx tsc --noEmit` and `npx vite build` run fine on the host (`cargo` / `tauri` do not, those two really require the container). So the two frontend commands do not necessarily need to go into the container; but **as long as `dist/` has ever been written by container root, the host command will definitely blow up**; run `chown` first.

### 2.2 Four daily commands

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota

# ① 只编译后端 + 跑单元测试（§6 那 599 条）
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test

# ② 前端类型检查
podman exec -u 1000 -w "$PWD" tauri-dev npx tsc --noEmit

# ③ 前端构建
podman exec -u 1000 -w "$PWD" tauri-dev npx vite build

# ④ 跑起来（自己带 vite dev server）
podman exec -u 1000 -w "$PWD" tauri-dev npm run app      # = tauri dev

# ⑤ real-editor large-document benchmark (headless Chromium)
PERF_SIZES=50000,200000,1000000 npm run bench:large-doc
```

The benchmark builds the E2E editor bundle, opens the production `createEditor`
path, types in the middle of each generated document, scrolls through it, and
prints open/typing/scroll timings plus DOM, heap and plugin-decoration costs.
`PERF_FOCUS=0` disables focus mode for comparison. `PERF_OUT` selects the JSON
report path; the default stays under the temporary directory. `PERF_OPEN_ONLY=1`
measures startup without typing or scrolling. `PERF_PROFILE=rich` adds dense
math, tables and Mermaid. `PERF_MARKDOWN_FILE` runs an external Markdown fixture,
and `PERF_DIAGNOSTICS=1` reports mutation/intersection counts and DOM node
breakdowns. The report contains both long jumps and a point-to-point scroll
sweep. This command never installs or replaces a desktop package.

`$PWD` is the repository root — `podman exec -w` takes an **in-container** path, and the repository in the container
is the same absolute path (the toolbox container mounts `$HOME`).

The four commands match the "four before commit" in `docs/09` §6. Script comparison in `package.json`:

| Script | Actual command | Notes |
|---|---|---|
| `dev` | `vite` | Frontend only |
| `build` | `tsc --noEmit && vite build` | Combined version of ②③ |
| `typecheck` | `tsc --noEmit` | ② |
| `test:dom` | Chromium E2E followed by WebKitGTK E2E | Browser integration coverage |

Plugin host capability checks can be run independently inside the development
container:

```sh
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib --locked lua::api::http::tests
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib --locked lua::api::process
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib --locked lua::api::storage
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib --locked lua::api::mcp
```

The MCP suite starts a loopback fake server and verifies initialization,
session handling, JSON replies, and `tools/list`; it does not create an inbound
Nota listener.
| `app` | `tauri dev` | ④, tauri starts vite itself per `beforeDevCommand` |
| `app:build` | `tauri build` | Produce installer packages, see §2.4 |

⚠️ **Running `cargo build` directly outside the container fails** (no GTK/WebKit development headers).

`@nota-md/core` is developed in the separate
[`nota-core`](https://github.com/nota-md/nota-core) repository and uses its own
version. `tools/check-version.sh` validates the application's three version
sources together and validates the declared Core dependency as an independent
semver value. The tag argument applies only to the desktop release. The
published package is at <https://www.npmjs.com/package/@nota-md/core> and
installs with `npm install @nota-md/core`. Core build, test and Electron probe
commands run from that repository.

### 2.3 ⚠️ Two runtime pitfalls you will definitely hit

**① The debug binary is pinned to `devUrl`.**
`src-tauri/tauri.conf.json`'s `build.devUrl` is `http://localhost:5273`,
and the debug binary produced by `cargo build` is compiled **in dev mode** — after starting it connects to this address.
When no vite is running:

```sh
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev ./target/debug/nota    # ✗ 别这么跑
```

The symptom is **the window opens but the content area is blank** (WebKit's own page will show
`Could not connect to localhost: Connection refused`），
and ⚠️ **there is not a single hint in the terminal stderr** — so this problem cannot be discovered from logs, only known in advance.
To run the single-file binary, **first** start vite:

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npx vite      # 让它先起来
# 另一个终端：
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev ./target/debug/nota
```

Or just use `npm run app` and let tauri start it itself.

**② The port must be 5273; if it is occupied it fails immediately.**
`vite.config.ts` has `strictPort: true`: when the port is occupied vite **exits directly** instead of quietly switching to another.
This is deliberate — switching ports would make `devUrl` point at nothing, and the symptom would become the "white screen + zero logs" above,
far harder to diagnose than a port conflict message.

### 2.4 Packaging

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npm run app:build            # = tauri build
podman exec -u 1000 -w "$PWD" tauri-dev npx tauri build --bundles deb # 只打 deb，验证配置用
```

#### Six kinds of installers, and **why they can only be built on their respective systems**

The targets are: Windows x86_64 / arm64 `setup.exe`, macOS Intel / Apple Silicon `.dmg`,
Linux x86_64 / arm64 `.deb` + `.rpm` + `.AppImage`. **Six cells, two categories.**

**First category: the ones that cannot be crossed.** Windows `setup.exe` is generated by **NSIS**,
macOS `.dmg` is generated by **`hdiutil`**, both are native tools, unavailable on Linux;
the three Linux ones conversely need `dpkg-deb` / `rpmbuild` / linuxdeploy.
This is not a configuration issue, it is a hard constraint of the toolchain.
⚠️ But **"compiling" and "packaging" must be viewed separately**: Windows **executables** can be compiled on Linux
(`x86_64-pc-windows-gnu`, see the end of §2.4 below); what cannot be crossed is the **installer** step.

**Second category: the ones that can be saved — architecture.** The Windows cell can produce x64 and arm64 with one runner
(only `--target` changes, the SDK is the same); while the two macOS cells **must be separate**,
because `macos-15-intel` is an Intel machine and `macos-latest` is Apple Silicon,
the dmg can only be built on the corresponding machine — **Tauri does not do the cross step**.

So the landing point is `.github/workflows/release.yml`, a six-cell matrix.
⚠️ Linux release runners use **Ubuntu 24.04** because the GTK4 4.14 dialog
helper cannot be built against Ubuntu 22.04's GTK 4.6. This raises the practical
glibc baseline for released Linux binaries.

The release workflow patches Tauri's linuxdeploy GTK hook after packaging,
rewrites the AppDir, and replaces the draft release asset. Patching the Tauri
tool cache before packaging is not sufficient because the bundler can copy a
fresh hook into the AppDir.
Tauri 2.13 caches the AppImage plugin per architecture under
`linuxdeploy-plugin-appimage-<arch>/linuxdeploy-plugin-appimage.AppImage`.
The repair helper checks that current layout first and retains the older
top-level path as a fallback.
The workflow is serialized per tag with `concurrency.cancel-in-progress`, so a
re-pushed tag stops the older run before two builds write to one Release. The
asset ordering step also re-uploads with `--clobber`, which keeps a retry
idempotent when an earlier attempt already published an asset under the same
name.
macOS jobs use Bash 3.2-compatible shell constructs; in particular, release
asset collection must not rely on `mapfile`.
The hook forces GDK to X11, so it must also replace an inherited
`GTK_IM_MODULE=wayland` with the bundled XIM module. It also restricts GIO to
the modules inside the AppDir. Without those two steps, a Debian or Fedora host
can mix newer GIO or Wayland modules with the Ubuntu libraries in the AppImage
and crash during startup.

⚠️ In the workflow **`--bundles` must be given**. The config says `"targets": "all"`,
on Windows `all` will also build **MSI**, while the target is the exe installer (NSIS).
The artifact collection path also **uses the artifact directory** (`src-tauri/target/<三元组>/release/bundle/**`)
rather than `target/release/bundle` — with `--target` Tauri switches directories,
and a hardcoded path on CI will collect zero files.

`package-lint` validates the two DEBs with `lintian --fail-on error,warning` and
the two RPMs with `rpmlint` before checksums and publication. Lintian's
`description-starts-with-package-name` is why the Debian synopsis must not begin
with the product name: the package name is derived from it, so a synopsis such
as `Nota, a WYSIWYG Markdown editor` fails the gate. `tools/build-dist.mjs`
therefore writes a neutral synopsis and keeps the product name in the long
description.

Profile builds keep the base config's relative `build.frontendDist` (`../dist`).
Never make it absolute: Tauri parses a Windows path such as `D:\a\Nota\Nota\dist`
as a URL with the `d:` scheme, embeds an empty asset table, and the resulting
`nota.exe` starts and exits at once. That regression shipped in the first
v0.21.1-unstable build and shrank the exe by about 4.5 MB. The Windows packaging
step now decodes the binary and fails when `assets/` is absent, so an empty
frontend cannot reach a release again.

#### Why each item in the `bundle` section is the way it is

| Key | Value | Why |
|---|---|---|
| `targets` | `"all"` | Locally you can build whichever you want (together with `--bundles`); on CI use `--bundles` to narrow it down |
| `category` | `"Productivity"` | ⚠️ **Must be a value from Tauri 2's enum**. The options are `Business` / `DeveloperTool` / `Education` / `GraphicsAndDesign` / `Music` / `Photography` / `Productivity` / `Utility` / … **there is no `Office`**. A wrong value is not reported at `cargo build` — ⚠️ it only `failed to build bundler settings: invalid category` **at the very last moment of compilation**, costing an extra round (see the measured note at the end of §2.4) |
| `resources` | `{}` | **Current release policy: installers do not bundle plugins**. In development they are discovered from the sibling `Nota-plugins` repository; only when bundling is decided again should a directory mapping be added, and the key must be a directory, not a glob |
| `icon` | 6 (see `icons/`) | Tauri takes what it needs per platform: Windows needs `.ico`, macOS needs `.icns`, Linux needs `.png` |
| `windows.nsis` | `languages: [SimpChinese, English]` + language selector | Chinese users double-click the installer and see Chinese. ⚠️ UI text is always Chinese, but **the installer's is a language selector**; list both and let the user choose |
| `windows.nsis.installMode` | `both` | Choose "current user" or "all users" during installation; install under `%LOCALAPPDATA%` and `%ProgramFiles%` respectively, and keep the custom install directory page |

In-app updates use `/S /UPDATE /R` when invoking NSIS. `/UPDATE` skips the "uninstall old version" interaction,
`/R` launches the new version after the silent overwrite completes; the external PowerShell first waits for the current Nota
process to exit, so it will not overwrite a binary that is still running. Linux deb/rpm likewise wait for the process to exit first,
then install via `pkexec` and launch from the original path; AppImage and the single-file portable EXE complete the same flow via a replacement script.
| `macOS.minimumSystemVersion` | `10.15` | Aligned with `tauri` 2.x's WebView requirements |
| `linux.deb.depends` | `libwebkit2gtk-4.1-0` / `libgtk-3-0` | Tauri fills in most automatically; what Nota adds is **the two sonames actually needed at runtime** |
| `linux.rpm.depends` | `webkit2gtk4.1` / `gtk3` | Same as above; rpm package names differ from deb |

#### Where plugins are scanned from after packaging (currently: release packages do not bundle them)

Since 2026-10-11 `bundle.resources = {}`: release packages have **no** resource-directory plugins, only user-installed ones are loaded
`.nota-plugin`. In development mode, official plugins are discovered from the sibling `Nota-plugins` repository; for details, see `docs/11` §1.1.
The detour from BUG-11 is kept below as an acceptance warning for "if it is ever bundled again".

⚠️ **Before 2026-09-23 this was broken**: the `bundle` section **had no `resources` key**,
so that `plugins/` was never stuffed into the package at all, and `resource_dir.join("plugins")` **never matched**,
and under release it also did not take the `debug_assertions` branch. **You cannot see this during development** (it runs from the repository directory),
and only after actually installing the package once would you discover "there is not a single built-in plugin".

⚠️⚠️ **The fix went through three versions, and the first two both "looked like they worked"**. This section keeps this detour because **its failure mode is very subtle**:

| Version | Form | What was actually emitted |
|---|---|---|
| ① Array | `["../../Nota-plugins/plugins/**/*"]` (before the standalone repository it was `"../plugins/**/*"`) | The target path is computed by `resource_relpath()`, which **maps `..` to `_up_`** → `_up_/plugins/...`, so `resource_dir.join("plugins")` does not match |
| ② Mapping + glob | `{"../../Nota-plugins/plugins/**/*": "plugins/"}` | **The directory name is right, but the contents are wrong**: `plugins/main.lua` + `plugins/plugin.toml` — **only the file name is taken**, so the `main.lua` of the two plugins overwrite each other. The root cause is `resources.rs` in `tauri-utils`: with glob and a non-empty dest, the target is `dest.join(path.file_name())`, and the tree is **flattened** (the source comment itself says "preserving the file name as it is") |
| ③ ~~Mapping~~ (**not wanted as of 2026-10-11, see below**) | `{"../../Nota-plugins/plugins": "plugins"}` (before the standalone repository it was written as `"../plugins"`; ⚠️ the key is relative to `src-tauri/`, so it is two levels of `..`) | ✅ It takes the `Walk` branch: `dest.join(path.strip_prefix(pattern))`, **preserving the structure**. In the actual package there is one copy each of `usr/lib/Nota/plugins/ai/{plugin.toml,main.lua}` + `git/` |

**Criterion: `**键要写成目录，不要写 glob**`. When you want "a few specific files" rather than "the whole directory tree",
📌 **2026-10-11: this mapping was deleted entirely** (user: "By default, extensions are not distributed inside the installer. Recompile.") —
the extensions live in the **standalone repository** `Nota-plugins` and have their own release cadence; stuffing them into the main program package amounts to tying the releases of the two things
together; moreover, among the four built-in plugins, one (AI) needs a key filled in and one (Slidev) needs a separate node toolchain installed,
and "after installing you have a bunch of things that do not work" is more confusing than "after installing you have nothing and need to install extensions".
⇒ Now the installer package contains **not a single extension**; users install them themselves ("Settings → Extensions → Install from file" or by putting
`plugins/` next to the exe). The three lines above **are kept as history**: when adding this mapping back,
**you must use the ③ form** (glob gets flattened, arrays get mapped to `_up_`).

(The following are the two counterexamples from back then, left untouched.) This does not hold — at that time they had to be listed one by one (`{"../../Nota-plugins/plugins/git/main.lua": "plugins/git/main.lua"}`),
because the glob branch has no ability to preserve structure.

**Verification method** (all three are required; doing only the first will miss version ② above):

```sh
cd /tmp && ar x <包>.deb && tar tf data.tar.gz | grep plugins   # ⚠️ 别停在这一步，见下
# ✅ 要看到 ai/ 与 git/ 各自的子目录：
#    usr/lib/Nota/plugins/ai/plugin.toml
#    usr/lib/Nota/plugins/ai/main.lua
#    usr/lib/Nota/plugins/git/plugin.toml
#    usr/lib/Nota/plugins/git/main.lua
```

⚠️ **The `grep plugins` step alone is not enough**: the "version ②" above **can also** be grepped for
`usr/lib/Nota/plugins/…`. **You need to look at the full listing**
(`tar tf data.tar.gz`, without a pipe) — a flat layout can be seen at a glance in the complete listing.
⚠️ **The host is Fedora, which has no `dpkg-deb`** (`command not found`), and neither does the container —
split with `ar` + `tar`; `ar` and `tar` are both standard tools.
⚠️ All three versions happened on **deb**; rpm / AppImage go through the same `bundle.resources`
and the same bundler code, **but have not been verified per platform**.

#### Icon: **the vector master is in `icons/nota.svg`** (changed twice on 2026-09-23; the second was the final draft)

`src-tauri/icons/nota.svg` is the **only hand-written source**, and everything else is derived from it:

⚠️ **As of 2026-10-16 it is three steps** (step ② was added that time; see the "white background" part below):

```sh
# ① 矢量母版 → 1024 PNG（Chrome 无头光栅化，宿主就能跑，不需要容器）
google-chrome --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1024,1024 --screenshot=/tmp/master.png \
  "file://$PWD/src-tauri/icons/nota.svg"

# ② **把外面那圈白切成透明**（这一步不能省，理由见下）
#    ⚠️ Chrome / ImageMagick 光栅化 SVG 时都会先铺一层**白底**，于是出来的 PNG
#    四角是"不透明的白"（实测 `rgba(254,254,254,255)`）——落到 Windows 的开始菜单
#    / 任务栏上就是一块白方块。`--default-background-color=00000000` 在新无头模式
#    下**不生效**（实测），所以只能事后抠：
podman exec -u 1000 -w "$PWD" tauri-dev bash -lc '
  magick -background none src-tauri/icons/nota.svg -resize 1024x1024 PNG32:/tmp/master.png
  # 从左上角做**洪水填充**：`fuzz 2%` 只吃页面那层白（254），
  # 不吃卡片的 `#f9f8f7`（249）——差 5 级，正好卡在中间
  magick /tmp/master.png -alpha set -fuzz 2% -fill none \
    -floodfill +0+0 "srgb(255,255,255)" PNG32:/tmp/master-alpha.png
  # 验一刀：角上必须是 alpha 0、卡片上必须是不透明的
  magick /tmp/master-alpha.png -format "角=%[pixel:p{0,0}] 卡片=%[pixel:p{512,150}]\n" info:'

# ③ 透明的那张 → 全套（icns / ico / png / Square*Logo）
podman exec -u 1000 -w "$PWD" tauri-dev npx tauri icon /tmp/master-alpha.png
rm -rf src-tauri/icons/android src-tauri/icons/ios   # 这两个不要
```

⚠️⚠️ **"Whether the four corners are transparent" must be verified** (the `magick -format` item above is verifying exactly that):
the white-background kind of problem **cannot be seen on your own machine** (under a light theme and light desktop, "white background + light card"
looks the same as "transparent + light card"), and only shows up for users with a dark taskbar
(the "icon cropping issue: transparent background not cropped properly" reported by the user's friend on 2026-10-11 is exactly this).

`nota.svg` declares the numeric intrinsic size `1254x1254` together with
`viewBox="0 0 1254 1254"`. WebKitGTK treats percentage SVG dimensions loaded
through an image data URL as zero-sized, which made Markdown images disappear.
The explicit dimensions keep direct icon generation and WebView image loading
both reliable while the viewBox preserves proportional scaling.

⚠️ `tauri icon` will also generate `android/` and `ios/`, and Nota does not do mobile,
so keeping them would make people think Nota has a phone version.

**Origin of the design draft**: drawn by the user themself (blue `N` + cursor bar + folded-corner paper + three lines of text);
the SVG in this repository was **reverse-engineered from the image**, not the native file of the design draft.

⚠️ **Changed twice on 2026-09-23**: the first version was reverse-engineered from the first image; the user then put the redrawn draft
into the Downloads folder, and the second version (that is, the current one) was produced from it. The **design intent did not change** between the two versions;
the differences are all in geometry and color — the backing was changed from a "sampled superellipse path" to a **plain rounded rectangle `rx=250`**,
the paper's corner radius `A52 → A70`, `N` changed to "fill + same-color stroke + `stroke-linejoin: round`",
and the cursor bar changed from a gradient to a **flat color `#4f82fb`**. **The specific item-by-item differences are recorded in the file header of `icons/nota.svg`**;
read that section before changing the icon.

⚠️ The light gray backing layer in the master occupies about **74%** of the canvas, so at small sizes like 32px it will look somewhat "a size smaller"
(more whitespace around it) — this is the **faithful-to-the-original** approach; when you need the graphic to fill more, just scale up the `<rect>` backing as a whole.

⚠️ `tools/gen-squircle.py` is for the sampled path of the **first version** (approximating the superellipse `n=4.4`,
6 Bezier segments per quadrant); the second version's backing was changed to a plain rounded rectangle, so **this script currently has no call sites**.
It is kept rather than deleted: the backing in the original image really is superellipse-shaped, and if one day we want to be closer to the original image, we will still need it to resample.
⚠️ That path is **sampled data**, not readable parameters, and cannot be edited by hand; the one produced by the script's default parameters
is **character-for-character identical** to the one currently present in the first version (verified by running the script against the SVG).

#### Windows cross-compilation: **an installer can be produced under an ASCII mount path**

The local machine (Fedora) has no Windows toolchain. The measured conclusions fall into three layers, and **the first layer is the easiest to misjudge**.

**① The target must be `x86_64-pc-windows-gnu`; `msvc` does not work on this machine.**
⚠️ Tauri docs and the internet both mainly push `cargo-xwin` + `msvc`, and that path here **fails in a way that looks extremely like "the code is broken"**:

```text
error[E0514]: found crate `core` compiled by an incompatible version of rustc
error[E0514]: found crate `compiler_builtins` compiled by an incompatible version of rustc
error: cannot find macro `include_str` in this scope
error[E0405]: cannot find trait `Clone` in this scope
error: requires `sized` lang_item
…（`serde_core` 一个包就 5883 个报错）
```

⚠️ **The root cause has nothing to do with a single line of code**: the local rustc is a Fedora-patched RPM
(sysroot at `/usr`, **no rustup**), and the compiler hash does not match the `rust-std`
shipped by `static.rust-lang.org`. `E0514` therefore judges `core` as "compiled by a different compiler",
and **everything coming from `core` cannot be found** — `Ok` / `Err` / `Clone` / `Sized` /
`include_str!` / `derive` / `assert!` all disappear together, and every crate collapses into a pile of E0425/E0405.
When `cannot find macro panic` appears, first check whether there is an E0514 — the cause is not in the code.

⚠️ Moreover, **msvc is unsolvable on Fedora**: `dnf list rust-std-static*` contains only
`*-windows-gnu` / `wasm32*` / `none` / `uefi`, **no msvc at all**.
The manually extracted std has now been moved to the container's `/root/msvc-std-rejected` (kept as evidence; do not install it back).

**② `windows-gnu` is shipped with Fedora, its version stamp naturally matches, and it compiles.**

```bash
podman exec -u 0 tauri-dev dnf install -y \
  rust-std-static-x86_64-pc-windows-gnu mingw64-gcc mingw64-winpthreads
```

`rust-std-static-x86_64-pc-windows-gnu` is built by Fedora itself (it can be found via `rpm -qf`,
unlike the extracted copy which "belongs to no package"), so there is no E0514; `mingw64-gcc` provides the linker.
Measured (the `cargo-xwin` set does not need to be installed at all):

```bash
cd src-tauri && cargo build --release --target x86_64-pc-windows-gnu   # 约 4 分半
```

yields `src-tauri/target/x86_64-pc-windows-gnu/release/nota.exe`,
and `file` recognizes it as **PE32+ executable for MS Windows 5.02 (GUI), x86-64**; currently
stripped release build is about 15 MB.

Desktop builds declare the library as `rlib` only. Nota has no mobile target, and
building the unused `cdylib` on `windows-gnu` can fail in GNU ld with an export
ordinal overflow. The executable links the `rlib` directly; the portable
launcher still embeds `nota.exe`, `WebView2Loader.dll`, and the payload marker.

⚠️ **This is not the package produced by CI**: here it is mingw (gnu), while CI uses msvc.
**Compiled with mingw ≠ compiled with msvc**, so it cannot serve as a substitute. Its only value is
**catching locally and in advance that "this code simply does not compile on Windows"** (for example, mistakenly using a unix-only API).

**③ The NSIS binary itself runs, but the path must not contain Chinese characters.**

`makensis` in the container is the Linux native version and does not need Wine. However, measured on 2026-10-18:
packaging directly from `/home/lqy/项目/…/Nota` reports, after `Running makensis`,
`FATAL: main argv conversion failed!`. The hand-written `.nsi` contains only ASCII; the real problem is that
the generation script wrote the absolute source path containing Chinese into argv.

The solution is to add an ASCII bind mount for the same directory:

```bash
podman exec -u 0 tauri-dev mkdir -p /work/nota
podman exec -u 0 tauri-dev mount --bind "$PWD" /work/nota
podman exec -u 1000 -w /work/nota tauri-dev \
  npm run tauri build -- --target x86_64-pc-windows-gnu --bundles nsis
```

this way both `std::env::current_dir()` and the generated `installer.nsi` are `/work/nota/...`,
and the `Nota_0.8.0-beta_x64_setup.exe` of 0.8.0-beta has actually been generated using this path. The local gnu portable build is
generated by `tools/make-windows-portable.sh`: Nota's own Win32 launcher embeds
`nota.exe`, `WebView2Loader.dll` (the gnu build links that loader dynamically),
the payload marker and a minimal extractor into one EXE, carries the Nota icon
and the `asInvoker` manifest, and on first run extracts to the current user's
`%LOCALAPPDATA%\Nota\Portable\<version>-<build id>` without requesting
administrator privileges and without showing the 7-Zip installer identity.
The CI msvc build links `WebView2Loader` statically, so its portable artifact is
a copy of `nota.exe` named `Nota_<version>_<arch>-portable.exe`; the file name
marks portable mode for update delivery.

`EBWebView` under `%LOCALAPPDATA%\io.github.nota.Nota` is the WebView2
Chromium profile and cache created at runtime, not part of the portable
package. Delete it only while Nota is closed.

The std for `aarch64-pc-windows-*` is still not in the Fedora repositories, so Windows arm64 continues to be left to CI.
CI remains the authoritative source for signing and arm64; local gnu packages are used for functional acceptance and update-path testing.

---

### 2.5 AUR packages

Arch Linux packages are generated from the reviewed templates under
`packaging/aur/`. `nota-md` builds from the tagged source archive. `nota-md-bin`
extracts the official Debian data payload, including `nota`,
`nota-gtk4-dialogs`, the desktop entry and icons.

Both PKGBUILDs inspect the downloaded `.deb` with `bsdtar -tf` and select the
actual `data.tar.*` member instead of assuming `data.tar.gz`. The repository
lockfile also resolves every registry package from `registry.npmjs.org`, so
strict npm configurations can run `npm ci` without treating a mirror URL as a
remote package whose type is disabled. Release and AUR source builds install
from that lockfile with `npm ci`; this avoids `npm install` reify cleanup
contention on Windows runners as well as mirror-policy failures.
`tests/aur-packaging.test.ts` pins these conditions.

The package names are intentionally not `nota`: that AUR package belongs to an
unrelated project. Both Nota packages therefore declare a conflict with the
existing `/usr/bin/nota` owner.

After a GitHub release is published, `.github/workflows/aur.yml` regenerates
checksums and `.SRCINFO`, validates the PKGBUILDs and pushes `nota-md` followed
by `nota-md-bin`. AUR authentication uses the `AUR_SSH_PRIVATE_KEY` Actions
secret and the pinned host key in `packaging/aur/known_hosts`.

Only version-tag releases beginning with `v` enter this workflow. The latest
entry placeholder is a non-version Release used to expose migration metadata;
it must not be treated as a source tag or make AUR validation fail.

## 3. Debug knobs

### 3.1 The lines printed by the backend

The backend **has no logging framework**; everything is `eprintln!` to stderr. ⚠️ But starting from **2026-09-25**,
**by default not a single line is printed** (user request): the host is a desktop program for people to use, and people who come in by double-clicking the icon
cannot see stderr, while people running it from a terminal would also be flooded by lines like "loaded 2 plugins" and think something is wrong.

**If you want to see them, first open the debug gate**:

```sh
NOTA_DEBUG=1 npm run tauri dev
```

The gate has only one implementation: `src-tauri/src/log.rs` (an environment variable cached by `OnceLock` +
the `日志!` macro). The call sites below **all go through it**. ⚠️ **Newly added stderr output must also go through `日志!`**;
do not write bare `eprintln!` again — that will leak away the "silent by default" rule bit by bit.

⚠️ **Measured three times on the same binary** (2026-09-25, headless `:96`, with logs stored in
`/tmp/nota-ol-{A,B,C}.log`). ⚠️ All three runs **had** those two `MESA-EGL: warning: DRI3 …` lines —
those are printed by Mesa itself on Xvfb, **not by the application**; do not take them as "the gate leaked":

| Environment variable | The application's own lines in stderr |
|---|---|
| Not set (default) | **0 lines** (140 bytes, all of it Mesa's two lines) |
| `NOTA_DEBUG=0` | **0 lines** — "off" means off literally, not "only recognizes 1" |
| `NOTA_DEBUG=1` | `[nota] 调试模式（NOTA_DEBUG）…` + `[nota] WebKitGTK 使用默认 DMA-BUF/GPU 渲染` + `[nota] 载入 2 个插件` |

| Location | What is printed | When to look at it |
|---|---|---|
| `log.rs` (starts with `run()`) | `[nota] 调试模式（NOTA_DEBUG）；下面这些行默认不输出…` | **The first line when the gate is open**. If you do not see it, the variable was not passed in (set in another terminal, or written as `NOTA_DEBUG=0`) |
| `lib.rs` `run()` | `[nota] 载入 N 个插件` | **The first line to look at on startup**. If N is less than expected, some plugin was not scanned (an unreadable manifest prints another line) |
| `plugin/mod.rs` `discover()` | `[nota] 插件清单读不了：{e}` | ⚠️ **A plugin whose manifest fails to parse will not appear in the plugin list**; there is only one line here. The symptom is "the plugin is installed but not in the list" |
| `lua/mod.rs` (unload) | `[nota] 插件 {id} 的 on_unload 出错：{e}` | On exit. Unload errors are only logged, not thrown, and do not block the unload flow |
| `lua/api/mod.rs` (the `nota.log` family) | `[nota:{插件 id}] INFO/WARN/ERROR {消息}` | The plugin's `nota.log.*`. When multiple plugins flush output at the same time, the prefix tells you who is who. ⚠️ **Plugins must not use it as a user-facing message** — it does not output by default; to talk to the user, use `nota.ui.notify` |
| `lib.rs` `setup()` | `[nota] 读设置失败，本次用默认值：{e}` | A broken `settings.toml` **will not** prevent the app from opening. ⚠️ But **what the user sees is a startup toast** (the BUG-23 fix); this line is only for developers (`state.rs::settings_problem`) |
| `lib.rs` `配置_webkit_渲染器()` | `[nota] WebKitGTK 使用默认 DMA-BUF/GPU 渲染`; changed to a safe-fallback notice when `NOTA_SAFE_RENDERING=1` | GPU is enabled by default; the safe fallback is used only when an old driver crashes |
| ~~`lib.rs` `nota_startup_file()`~~ | ⚠️ **This one was withdrawn on 2026-09-25** | When the command-line file name is not valid UTF-8, it now **reports an error to the frontend** (`NotaError::NonUtf8Path`) → a notice bar pops up during startup. The original silent stderr had the consequence of "double-clicked and nothing happened", recorded in `docs/07` §2 |
| `lua/api/settings.rs` | `[nota] 插件设置文件读不了（本次当空的用）：{路径}：{e}` | The plugin's `settings.toml` is broken, and the plugin gets an empty table |
| `native_menu.rs` `leaf_accel()` | `[nota] 原生菜单：菜单项 {} 的快捷键 "…" 转不成原生写法，这一项不带快捷键` | The menu item **can still be clicked**, it just has no shortcut — no abnormality is visible in the UI |

⚠️ **"Silent by default" does not mean "the user sees nothing"**: failures that the user really should know about **all have a UI outlet**
(startup toast, notice bar, the red text line on the sidebar plugin page). The criterion is one sentence —
**only things that the user would not know what to do about after seeing them go into the gate.**

### 3.2 The lines printed by the frontend

| Location | What is printed |
|---|---|
| The handshake `catch` in the `src/App.tsx` startup section | `[nota] frontendReady 失败：` — a handshake failure does not affect usage; it is only recorded |
| `src/ui/ErrorBoundary.tsx:30` | `[nota] 渲染出错：` + `componentStack` |
| `src/ui/ErrorBoundary.tsx:64` | `[nota] 未处理的 Promise 拒绝：` |
| `src/ui/ErrorBoundary.tsx:67` | `[nota] 全局错误：` |

⚠️ **These lines do not go through the debug gate in §3.1** (decided on 2026-09-25): they do not appear in the terminal at all
(Tauri **does not forward** the WebView console), and "to see them you must first press Ctrl+Shift+I to open devtools"
— that action **itself is equivalent to debug mode**, so the frontend does not need another switch.

`installErrorHooks()` is called in `src/main.tsx` **before rendering** — the reason is written in that file's comments:
**the packaged application has no devtools, and at that point an uncaught Promise rejection is completely silent.**

⚠️ **The order of the CSS imports in `src/main.tsx` matters and must not be sorted alphabetically**:
`theme.css` comes first, `app.css` follows (its `*` / `html, body` reset is everyone's foundation),
then `menubar.css` / `tabs-status.css` / `home.css` / `toast.css` (**the four split out of `app.css` on 2026-09-29**,
which do not depend on each other, but all come after `app.css`) `sidebar.css` / `dock.css` / `panel.css` / `panel-data.css` /
`plugin-list.css` (the three split out of `dock.css` on the same day) / `gate.css` /
`settings.css` / `settings-controls.css` / `settings-widgets.css` (the two split out of `settings.css` on the same day) /
`editor.css` / `editor-inline.css` / `editor-blocks.css` (the two split out of `editor.css` on the same day; ⚠️ these two **must continue to come before `code-block.css` and `marks.css`**) / `diagram.css` / `diff.css` / `review.css` / `bars.css` / `icons.css`
**all come after `app.css`** (⚠️ this originally said `slidev.css` — that file was renamed on 2026-09-25 to
`gate.css` and **moved to after `dock.css`**, see `docs/04` §2.6e; `diff.css` / `review.css`
were added on 2026-09-25; `diagram.css` (the error card / empty state / preview shell for the chart area) was
added on **2026-09-26**, inserted after `editor.css` — what it needs to override is the default styles that the
`.ProseMirror` family in `editor.css` sets for block-level nodes). Their selectors all have parts that overlap with `app.css`
(the width of `.confirm-dialog`, the `.ProseMirror` tree, `flex` of `.app-main`,
the collapse triangle and indentation rules), and **with equal specificity, order wins**. Among them, the `editor.css` one is the most critical:
if the order is reversed, the body area's font size, line height, and code block background will be completely overridden by the shell rules, and **there will be no error at all**.
`icons.css` (added on 2026-09-24, the mask drawing method for that icon set) and the files above **have no overlapping selectors**;
it is placed after `bars.css` only to follow this rule; it **does not** have `.sr-only` (the readable name goes through `aria-label`),
and you must not add it back just because it looks like something is missing. The **last line** of the whole file is `katex/dist/katex.min.css`;
for the reason, see `docs/05` §2.2 (without it, formulas have only HTML and no typesetting).

`vite.config.ts` keeps `src/assets/icons/*.svg` as emitted URL assets instead
of inlining small SVGs into JavaScript data URLs. This keeps icon masks on one
stable path in Chromium, WebView2 and WebKit; do not change `assetsInlineLimit`
to re-inline that directory.

These are all in the WebView console; to see them you must first open devtools (see §3.3).

### 3.3 WebView Inspector

In the dependencies, `tauri` enables the **`devtools`** feature,
and `capabilities/default.json` enables `core:webview:allow-internal-toggle-devtools`.
So in **debug builds** you can open the WebView Inspector (default shortcut **Ctrl+Shift+I**),
to view the console, view the DOM, and check whether the three `data-ui-*` properties have been applied (the effect of `applyTheme`).

⚠️ The Inspector only exists in debug builds. If the frontend errors out in a release package, all you have left is the three lines from §3.2
—and those have nowhere to display in release either, so **you must run through it in debug before releasing**.

### 3.4 Environment Variables

| Variable | Purpose | Value |
|---|---|---|
| `RUST_BACKTRACE` | Stack for Rust panics | `1` (or `full`). ⚠️ Host panics are mostly in `setup()`, and in that case **only** this one can give the location |
| `GDK_BACKEND` | Force which backend GTK uses | `x11`. Needed for headless visual inspection (§5) |
| `WEBKIT_DISABLE_COMPOSITING_MODE` | Disable WebKit's compositing layers | `1`. ⚠️ **Under Xvfb, not setting it often captures a black frame**: without a GPU compositor, WebKit's accelerated path fails to render |
| `NOTA_SAFE_RENDERING` | Enable the software-rendering compatibility fallback for older WebKit/drivers | `1` / `true` / `yes` / `on`. ⚠️ Unset by default = keep DMA-BUF/GPU; the fallback significantly lowers the frame rate |
| `TAURI_DEV_HOST` | Make vite listen on a reachable host and mount HMR on 5274 | Read by `vite.config.ts` (`process.env.TAURI_DEV_HOST`). Only needed for container/remote development |
| `TAURI_ENV_DEBUG` | Set by tauri itself in dev | `vite.config.ts` uses it to decide **no minification + emit sourcemaps**. So dev-build JS is readable |
| **`NOTA_DEBUG`** | **Turn on backend debug output** (added 2026-09-25, see §3.1) | `1` / `true` / `yes` / `on` (case-insensitive). ⚠️ **Off by default; when off, the backend prints nothing at all**. It only governs stderr—the frontend's `console.*` does not go through it (for that, see devtools, §3.3) |
| `NOTA_SLIDEV_CMD` | **Replace Slidev's launch command** (space-separated) | Default `npx @slidev/cli` (⚠️ 2026-09-24 removed `--yes`: it meant "don't ask, just download hundreds of MB", which is exactly what caused "clicked the menu and nothing happened for ages"). ⚠️ **As of 2026-09-25 this variable name is reported by the plugin itself**: `plugins/slidev/plugin.toml`'s
`[devserver] cmd_env = "NOTA_SLIDEV_CMD"`, and the place that reads it is still the one in `proc::command_or_default`
(`manifest.rs:253`'s `DevServerSpec::command`); probing and launching run the **same command**. Use is unchanged: you can verify that chain without downloading real Slidev (point it at `tools/stub-slidev.py`, see §5.7) |
| `NOTA_PANDOC_CMD` | Replace the command for probing/invoking pandoc | Same shape (`proc.rs::command_or_default` reads it). ⚠️ **Probing and export share the same command**, so changing it changes both |

⚠️ **The app itself reads only three custom variables** (corrected 2026-09-25; this sentence used to say
"only `NOTA_SLIDEV_CMD`", which became stale after `NOTA_PANDOC_CMD` was added):
`NOTA_DEBUG` / `NOTA_SLIDEV_CMD` / `NOTA_PANDOC_CMD`—all **read in exactly one place**
(`log.rs::开着()`, `proc.rs::command_or_default`). On the Folio side there are a dozen-plus
`FOLIO_*` variables; the policy here is that **every addition must have a reason of "verify a chain without changing code"**,
rather than leaving a pile of knobs. Troubleshooting relies mainly on §3.1 (turn on `NOTA_DEBUG`) and the screenshots in §5.

> `tools/open-window.sh` itself also recognizes `NOTA_CONTAINER` / `NOTA_DISPLAY` /
> `NOTA_PORT` / `NOTA_WINDOW_LOG` / `NOTA_GDK_BACKEND`. When the host has a Wayland socket,
> it defaults to native Wayland; `--wayland` / `--x11` can force it; `--stop` saves the actual Nota PID,
> so it won't miss killing it just because the outer `podman exec` process exits first.
> 📌 **As of 2026-11-01, `NO_AT_BRIDGE=1` must be added inside containers**: although the container can see the host D-Bus
> socket, the AT-SPI handshake may get no reply; after GTK prints a `dbind-WARNING` line, the WebKit process under Wayland
> keeps segfaulting (measured exit code 139). `tools/open-window.sh` only disables the accessibility bridge for
> container dev instances; official install packages are unaffected. A successful window open should be judged by
> `editor ready; showing main window` and the window being visible, not just the preceding log lines.

### 3.5 Frontend Hot Reload (HMR)

With `npm run app`, vite has HMR: edit `src/**`, save, and it refreshes—**no need to restart tauri**.

⚠️ **Editing `plugins/**` is not included.** `vite.config.ts`'s `server.watch.ignored` explicitly ignores
`**/src-tauri/**`; and `plugins/` is not in the watched scope. Debug builds do scan the repo root's `plugins/`
(`paths.rs:54`, the `cfg!(debug_assertions)` branch), so **after editing Lua you don't need to rebuild Rust**
—but **you must restart the app**, because the plugin is loaded only once in `setup()`
(`lib.rs`'s `PluginHost::discover`).

### 3.6 Two Handy Ones

```sh
# 后端只跑某一条测试（中文测试名可以直接当过滤串）
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test 通道名

# 看真实落盘的设置（三条外观轴的存法）
cat ~/.config/nota/settings.toml
```

### 3.7 ⚠️ Three Pitfalls the Test Cases Created Themselves (hit before, 2026-09-22)

**Symptom**: `cargo test` suddenly had two failures, reporting this:

```
panicked at src/lua/api/mod.rs:298:10:
called `Result::unwrap()` on an `Err` value: Os { code: 13, kind: PermissionDenied, ... }
```

The failure point is the `std::fs::write(dir.join("plugin.toml"), ...)` line in `造清单()`,
and it has **nothing to do with capabilities, the manifest format, or this change**.

**Root cause**: those test cases write `nota-api-test-<名字>/` under `std::env::temp_dir()`,
and **once `cargo test` was run with `-u 0` (root)**—those directories became `root:root`.
Afterwards, running with `-u 1000`, `remove_dir_all` fails (**swallowed by `let _ =`, not even one line of output**),
and then `create_dir_all` runs into the root-owned directory, `PermissionDenied`.

**Fix** (confirm first, then act):

```sh
podman exec -u 1000 tauri-dev ls -ld /tmp/nota-api-test-*     # 看 owner 是不是 root
podman exec -u 0    tauri-dev rm -rf /tmp/nota-api-test-*     # 只有清掉才要 root
```

**Two rules**:

- ⚠️ **Always run `cargo test` with `-u 1000`.** `-u 0` is only for `dnf install` (`docs/06` §2).
Run the tests once as root, and you leave the same root-owned directories behind for every run after.
- ⚠️ **When the error location is far from the root cause, suspect the environment before reading the code.** This one's failure point is
"write a temp file", while the truth is "that directory belongs to root"—**with a failure swallowed by `let _ =`
in between**. `let _ =` is correct here ("directory does not exist" is normal),
but it silences the failure scene, so **when you see PermissionDenied, first run `ls -ld` to check the owner**.

### 3.8 ⚠️⚠️ Container and Host **Share the PID Namespace**: `pkill` in the container will kill the host shell

**Symptom**: running a script with `pkill` in the container, `podman exec` reports **exit code 144**,
and **in the host command line that launched the command, the commands after it silently do not execute**—
`echo`, `cat`, `ls` produce no output at all, looking like the tool is broken.

```sh
# 这样写就会中招：heredoc 里的模式串出现在**宿主**自己的 cmdline 里
podman exec -u 1000 tauri-dev bash -c 'pkill -f "tauri dev"; …'
echo "这行会不会执行 —— 看运气"
```

**Root cause** (figured out 2026-09-22): the `tauri-dev` container **shares the PID namespace with the host**
(toolchain containers often carry settings like `--pid=host` so they can use the host's D-Bus/X11).
So `pkill -f 'tauri dev'` in the container can see **host processes**—and the command line of "the host shell that launched the command"
happens to contain this pattern string (the script is written with a heredoc in the same command),
so it **matched itself and killed itself**.

⚠️ **Previously this phenomenon was misrecorded as "podman reported a fake exit code, just ignore it"—that was wrong.**
It really does kill the parent process; it's just **random whether that happens before or after the script finishes**:

| Result of that `pkill` run | The script itself | Observed phenomenon |
|---|---|---|
| Script finishes first | Runs to completion, logs complete | Only exit code 144, looks like "a podman problem" |
| Hits the parent process first | **Killed along with it**, log file never generated | Exit code 144 **and** no screenshots/logs at all |

`verify8` was the former, `verify9` the latter—**same way of writing it, two different results**,
so the "ignore the exit code" lesson was never falsified.

**Rules (two, both must be followed)**:

1. ⚠️ **Always write verification scripts to disk directly with the Write tool**, not with a heredoc from the host command line.
That way the pattern string **only appears in the script file**, never in any host command line.
Running it is then a clean one-liner: `podman exec -u 1000 tauri-dev bash /tmp/xxx.sh`.
2. ⚠️ **Judge success by the log file, not the exit code.** In the script, `echo` every step and redirect it to
`/tmp/vN.log`, then read that file when done. Exit codes 0 and 144 prove nothing.

⚠️ There's also a related self-match: `pgrep -af '<模式>'` / `pkill -f '<模式>'` will match
**the shell that launched it itself**. The bracket form like `[t]arget/debug/nota` can avoid
**self-matching within the same command line**, but **cannot avoid the above** (the pattern string appears elsewhere, e.g. in the heredoc
body). So brackets are a patch; **writing to disk with Write is the cure**.

---

### 3.9 ⚠️ Running Tests in Parallel Randomly Reports `Text file busy (os error 26)` (fixed, 2026-09-25)

**Symptom**: running `cargo test --lib` in parallel, **one or two times out of a dozen-plus** one or two tests break, reporting:

```
---- pandoc::tests::相对路径的图片按文档目录找 stdout ----
panicked at src/pandoc.rs:776:10: 应该成功:
  Other("起 `/tmp/nota-pandoc-test-cwd-bin-531328/假pandoc` 失败：Text file busy (os error 26)")
```

⚠️ **`--test-threads=1` run three times in a row is all green**, and the failing tests **have nothing to do with the changed code**—
this is the earliest distinguishing criterion: **fails in parallel, green in serial—suspect the mechanism first, don't change the tests**.

**Root cause** (found 2026-09-25, **the tests were not written wrong**):

> `fork` copies the entire fd table to the child, and close-on-exec only takes effect **at the moment that child itself `exec`
> **—before that, it holds a copy of the writable fd from when we wrote the script earlier.
> So on the path "write script → `close` → `chmod` → `spawn`", as long as **another thread** happens to `fork` once
> at the moment we `write`, that child can make our `execve` get `ETXTBSY`
> (`execve`'s `deny_write_access` judges "is anyone holding this inode open for writing"),
> and whether that child's `exec` comes before or after **is entirely up to the scheduler**.

Reproduction was done in Python (four threads each running 150 rounds of `write`+`chmod`+`fork`+`exec`): without retries,
13~34 of 600 rounds fail; and **writing it as `s.tmp` first and then `rename` into it doesn't help**—`rename` changes the
name, not the inode; a child holding the old fd still blocks. 📌 This also rules out "make the fixture smaller/faster"
type of changes: the window is not in our thread, so changing the fixture does nothing.

**Fix**: `proc.rs::spawn_retrying`—when touching `ETXTBSY`, wait a little and retry (5 + 20 + 60 ms).
Both `spawn` places go through it (`run_capture` and the place in `devserver` that starts the process; ⚠️ the latter was originally written as
`slidev::spawn_with`, and that file was merged into `devserver.rs` on 2026-09-25). ⚠️ This is **not** masking an error:
`ETXTBSY` is inherently a temporary state (the other side may be an editor saving that wrapper script, or a package manager installing it),
while real errors (wrong permissions, wrong format, directory does not exist) report other errnos and **are never retried even once**.

**Criterion**: `proc::tests::文件正被别人写着时等一下再起` makes that random state **deterministic**
(hold the writable fd open itself, and have another thread release it after 40ms). Short-circuit it, and it truthfully reports
`Failed("… Text file busy (os error 26)")`; after the fix, `cargo test --lib` run in parallel
**16 times all green** (199 tests; ⚠️ that didn't yet count the plugin install/uninstall batch, which by the end of 2026-09-25 was 226, **247 on 2026-09-26, 278 that evening, 308 when the second batch wrapped up**—see §6).

---

## 4. Known Build Noise

**None of the following are problems; do not change code for them:**

| Output | Description |
|---|---|
| `Gtk-Message: Failed to load module "canberra-gtk-module"` | `libcanberra-gtk3` (event sounds) is not installed in the container. **Purely decorative**, unrelated to app functionality |
| `Gtk-Message: Failed to load module "pk-gtk-module"` | Same category as above; `PackageKit-gtk3-module` (the package-integration set) is not installed in the container. **Purely decorative**; this line was only seen when opening a window on 2026-09-27 |
| `(!) Some chunks are larger than 500 kB after minification.` | See below |
| `warning: unused ...` (if it appears) | Currently `cargo test` is **zero warnings**; if a warning ever appears, treat it as real first |

The **oversized chunk warning** is **known and already logged** technical debt, not a configuration error:

| chunk | Size |
|---|---|
| `flowchart-elk-definition` | 1,451 kB |
| `index` (main bundle) | 1,373 kB |
| `mindmap-definition` | 543 kB |
| Plus a dozen-plus 20–85 kB ones such as `flowDiagram` / `sequenceDiagram` / `ganttDiagram` / `c4Diagram` |

⚠️ Those dozen-plus chunks **all come from mermaid** (`mermaid` is an explicit dependency, see §1.3;
`@milkdown/plugin-diagram` merely carries `mermaid` along as a dependency).
⚠️ **Corrected 2026-09-26**: this paragraph originally said "comes from the mermaid bundled with `@milkdown/plugin-diagram`",
and suggested "if diagram insertion is never done, consider removing `plugin-diagram` first"—**diagrams were done that day**
(`` ```mermaid `` 围栏 → 渲染，落点 `src/editor/diagram-view.ts`), so that suggestion
**is now obsolete; do not remove the package according to it**: removing it means deleting the diagram feature.
The disposition is changed to `docs/07` backlog **item 27** (frontend code splitting):
load on demand (`import()` dynamically imports `mermaid`), so these large chunks don't weigh down the first screen.
Tuning `build.chunkSizeWarningLimit` to silence the warning is not advisable; that only hides the warning, the size doesn't change.

---

## 5. Headless Visual Inspection (when the container has no display)

`docs/07` §1's "really works" table has `docs/06` §5 in the verification column—**that is this section**.
This entire section is **measured in the container** (2026-09-22), not an imagined procedure.

### 5.1 Four Steps

⚠️⚠️ **Step ② (start vite) and step ③ are either/or, not both** (annotated 2026-09-27):
This section describes the path of **running with vite attached** (frontend hot reload, no rebuild), while **§5.30's
"after changing the frontend you must `npm run build`" describes the other path**—**running `./target/debug/nota` directly
consumes `dist/`**. The two don't contradict each other, but **copying this section's four steps one by one makes you think "starting vite
is enough"**: if `dist/` is stale and you didn't start vite, you see the old UI (that kind of "changed it but it didn't take effect"
is most easily mistaken for not having changed it correctly). **The criterion is simple**: if vite is running, use the dev server; if not, you must first
`npm run build`. ⚠️ This section's earlier line "⚠️ must start first" only holds **on this path**.

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota

# ① 起一个虚拟显示器（放后台）
podman exec -d -u 1000 tauri-dev Xvfb :99 -screen 0 1400x900x24

# ② 起 vite（⚠️ 只有"连着开发服务器跑"这条路需要它；不跑它就得先 npm run build，见 §5.30）
podman exec -d -u 1000 -w "$PWD" tauri-dev npx vite

# ③ 起应用，把显示指到 :99
podman exec -d -u 1000 -w "$PWD/src-tauri" \
    -e DISPLAY=:99 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    tauri-dev ./target/debug/nota

# ④ 抓图
podman exec -u 1000 -e DISPLAY=:99 tauri-dev import -window root /tmp/shot.png
podman cp tauri-dev:/tmp/shot.png /tmp/shot.png     # ⚠️ 图片在容器里，要拷出来才看得到
```

**What you should see**: the window **centered**, size 1100×760 (written in `tauri.conf.json` as
`width`/`height`), with two pages "Files / Outline" on the left, the main page in the middle, the plugin bar on the right, and the status bar at the bottom.
In the screenshot captured in the first round, both built-in plugins in the plugin bar are **"Loaded"**.
⚠️ As of 2026-09-22 the plugin bar is on the **right** (it used to be the third page on the left); the left side has only two pages left;
the window size is unchanged, so the pixel width of "the middle column" is 260px narrower than before.

⚠️ **Window position follows screen size; don't copy a specific number**: on `1400x900`'s screen it measured `(150,70)`,
on `1500x1050`'s screen it measured `(200,145)`. **Measure with `xdotool getwindowgeometry` first every time**
(it gives the **top-left corner of the client area**; with no WM there is no border, so that number is the content origin).
The size 1100×760 is fixed by `tauri.conf.json`; this value can be reused.

⚠️ **Waiting for the window can't just be a 180-second wait.** If the step that starts the app is `cargo run`, and the previous round also ran
`cargo test`, **alternating between the two sides makes the build artifacts invalidate each other, so every time it recompiles from scratch**—
Measured 463/529 → 529/529 took nearly 4 minutes. A script waiting 180 seconds will give up at this point and print
"didn't wait for the window", **but the compilation continues running in the background as usual, and the window comes up shortly after**. So:
Either wait long enough (`for i in $(seq 1 120)`), or after the script times out, don't rush to restart;
first run `pgrep -af 'target/debug/nota'` + `xdotool search --name Nota` to take a look—
**the app is very likely already running**, in which case just attach to it and keep driving it; no need to spend another four minutes.

⚠️ `-screen 0` **must be larger than the window** (1100×760). Tried with `900x700`: the window got clipped,
and what was captured was a blank white area—you can't tell whether it's a load failure or clipping—and you'll waste a lot of time suspecting the wrong thing because of this.

### 5.2 ⚠️ Two pitfalls

**① You can't go through GNOME's screenshot D-Bus.**
`org.gnome.Shell.Screenshot.ScreenshotWindow` returns `AccessDenied` to **non-shell callers**
—it only recognizes GNOME Shell itself. So the path of capturing the real desktop is blocked; **use Xvfb + `import`**.
(`import` is ImageMagick's; the container has three entry points: `import` / `convert` / `magick`.)

**② Without a window manager, `xdotool windowactivate` will definitely fail.**
Xvfb starts a **bare X server with no WM**, so:

```sh
xdotool windowactivate <id>
# Your windowmanager claims not to support _NET_ACTIVE_WINDOW, so the attempt to
# activate the window was aborted.
# xdo_activate_window on window:<id> reported an error
```

**Use `windowfocus` instead**—it goes through `X_SetInputFocus` and doesn't need a WM.
`getactivewindow` will likewise fail due to the missing `_NET_ACTIVE_WINDOW`;
**to see the current focus, use `xdotool getwindowfocus`**.

### 5.3 ⚠️ Third pitfall: `search --name Nota` returns a bunch of windows

Measured: `xdotool search --name Nota` never returns just one line. **The main window is mixed in among a bunch of GTK internal windows**,
and ⚠️ **as of 2026-09-25 the main window's name is no longer always `Nota`** (item 51: the title follows the current document,
see §5.19), so the path of "identifying the window by name" **should never have been taken in the first place**.

On this machine (`:96`, `nota /tmp/nota-fixture/words.md`), one measured set:

| Window | Name | Geometry | What it is |
|---|---|---|---|
| `8388609` | `nota` | **10×10, not visible** | GTK internal window |
| `8388658` | `nota` | **10×10, not visible** (at -100,-100) | GTK internal window |
| `8401590` | `nota` | 931×52, at (312,101) | yet another internal window (some kind of overlay) |
| `8388611` | `字数样张 — Nota` | **1100×760, at (151,92)** | **this is the main window** |

⚠️ **All four have exactly the same `WM_CLASS` and `_NET_WM_PID`** (all `"nota", "Nota"`, same PID),
so `--class` / `--pid` **can't filter them out either**; you can only pick by geometry.
⚠️ And the reason `--name '^Nota$'` can still **incidentally** hit the main window is that xdotool's `--name`
also matches `WM_CLASS` (`res_class` happens to be `Nota`)—**this is a coincidence, not a criterion**.

⚠️ **Calling `windowfocus` on that 10×10 window reports `BadMatch`**:

```
X Error of failed request:  BadMatch (invalid parameter attributes)
  Major opcode of failed request:  42 (X_SetInputFocus)
```

not because `windowfocus` can't be used, but because that window **is not visible** (`X_SetInputFocus`
requires the target to be viewable). So when choosing a window, **pick by geometry, not by name**.

⚠️ **Don't use `-gt 100` as the threshold**: the 931×52 internal window in the table above is much wider than 100,
and under this condition it will **be selected ahead of the main window** (`break` takes the first match),
and it is exactly the thing for which `windowfocus` reports `BadMatch`.
Use the two lower bounds hardcoded in `tauri.conf.json` as the criterion (`minWidth: 560` / `minHeight: 400`)
—**a window smaller than the minimum size cannot be the main window**; this statement is decided by the configuration:

```sh
# 挑那个不小于窗口最小尺寸的
W=$(xdotool search --name 'Nota' | while read w; do
      eval "$(xdotool getwindowgeometry --shell "$w")"
      [ "$WIDTH" -ge 560 ] && [ "$HEIGHT" -ge 400 ] && echo "$w" && break
    done)
xdotool windowfocus "$W"        # ✔ 成功
```

⚠️ **When reading the title to verify things, you don't need to pick a window**: `xdotool getwindowname <id>` reads `WM_NAME` directly,
**no WM needed, no window visibility needed**, which is more robust than the screenshot path (screenshots also need a WM to draw the title bar
before it's visible—`:96` runs Openbox, other display numbers may not have one). See §5.19.

### 5.4 Driving the UI

```sh
# 点「新建文档」（坐标按 1400x900 的 root 量；窗口在 (150,70)）
xdotool mousemove 668 290 click 1
sleep 3                                   # ⚠️ 给 ProseMirror 挂载留时间
xdotool type --delay 30 "# Hello Nota"    # ASCII 可以
```

⚠️ **Coordinates must be "measured", not "estimated"** (a detour was taken because of this on 2026-09-22; five scripts were tried back and forth).

The file produced by `import -window root` is 1500×1050, but **coordinates read by eyeballing the screenshot
don't match the real pixels**: the tab bar is actually at `y≈862`, but clicking at the estimated 820 from looking at the image—that row is still
**the edit area**, so "clicking had no effect". Then suspicion went all the way to `onClick` not being connected, while
that `onClick={() => props.onSelect(d.id)}` of `src/App.tsx:500` had been fine all along.
**There was never a BUG in this whole episode; what was wrong was the coordinates used for measurement.**

Before clicking by coordinates, first crop a small patch, enlarge it, and verify:

```sh
# ⚠️ ImageMagick 7 里 convert 会打一条 deprecated 警告，用 magick
podman exec tauri-dev magick /tmp/shot.png -crop 500x65+200+840 +repage -scale 300% /tmp/crop.png
```

in the cropped patch, "which row and column the target is in" can be counted directly; dividing back gives the real coordinates.

📌 Criterion: **when a click "has no effect", first prove the coordinates match, then suspect the code.** In the same script,
the `插件` button in the top bar responds to a single click (the whole sidebar disappears), which shows the synthetic click itself works;
the problem can only be in where it lands.

📌 Another one: **"no feedback on hover" doesn't necessarily mean pointer events aren't received**—check whether that element
**has a `:hover` rule**. `.tab-label` doesn't have one (only `.tab-close:hover` does,
see `app.css:661`); using it as a probe is equivalent to not testing at all.

📌 **"Did this decoration actually land on the DOM or not"—don't guess; add a temporary CSS rule and ask it.**
Measured on 2026-09-26: the decoration for the loose heading (`lax-heading.ts`, `Decoration.node` + `nodeName`)
in the open window looked like it "just wouldn't take effect"; suspicion went all the way to `$prose`'s assembly method, cache keys, and in the theme
the font-size inheritance of `h1` and the inner `p`—**it only took three steps to really tell them apart**: at the end of `src/styles/editor.css`
**temporarily** add a `h1.nota-lax-heading { outline: 4px solid red !important; }`,
⚠️ **both of those names are outdated** (2026-09-30): `h1.nota-lax-heading` has been deleted; the class name to ask about now is
`.nota-heading-pending`; adding the line under `h1` as before is also useless—it acts on **paragraphs**, so write it as
`.ProseMirror .nota-heading-pending { outline: 4px solid red !important; }` to ask correctly.
The three steps themselves (temporary rule → restart → screenshot to see the red box) and the line below "delete it after asking" **haven't changed a single word**:
restart the application once (or wait for HMR), move the cursor out of that paragraph, and take a screenshot to see **whether there's a red box**.
Red box = the decoration is there, the problem is in the styling; no red box = the decoration wasn't counted at all, so check on the plugin side.
⚠️ **Delete it after asking**: `src/styles/editor.css`'s mtime will become newer because of this,
and ② of `tools/doc-sync-check.sh` will report a WARN as usual (the script only compares mtime, not content).

📌 **First confirm which mode the editor is in, then check whether the screen is right.** In the same round, "decorations and panels just wouldn't respond"
the real reason was **the window was in source mode** (that was before 2026-10-07: at that time the mode was stored in
`view_mode` of `settings.toml`, and the isolated config said `"source"`)—in source mode
there is no WYSIWYG layer at all; what's on screen is a plain-text document, **and the whole round's conclusions are void**.
The criterion is **the second-from-left `</>` in the status bar** (lit = source mode; in split view it's not lit, that's its convention),
**don't guess from "what the body text looks like"**: in source mode `#abc` is also colored by syntax highlighting, and it looks quite like it's been rendered.
⚠️ **As of 2026-10-07 there is no longer a path of "presetting the mode in the config"**: `view_mode` has been retired from settings,
and any instance that starts up **is WYSIWYG** (the default the user explicitly asked for). To enter source mode, you can only
switch on the spot in the window (`Ctrl+/` or the menu "View → Source")—**and that switch no longer persists**, so after a restart it's back to WYSIWYG.

⚠️ **`xdotool type` can't type Chinese.** Measured error:

```
Invalid multi-byte sequence encountered
xdo_enter_text_window reported an error
```

bare Xvfb has no input method and no CJK keymap configured; `xdotool` can't find a keysym for multibyte characters.
So **Chinese scenarios (`# 中文标题`, IME) can't be verified via this path**—
only a hardware keyboard or another input injection method can cover them. What can be verified: clicks, menus, ASCII typing,
rendering results, word-count changes, and the dirty marker lighting up.
⚠️ **Expecting this flow to close IME-type defects of `docs/07` is the wrong direction**: BUG-5 was ultimately
**closed only after the user typed a passage of Chinese on a real machine** (2026-09-23); the headless flow still can't verify it to this day.

✅ **2026-09-25 half correction: Chinese can be typed in; what's missing is `LANG` / `LC_ALL`.**
The `Invalid multi-byte sequence` above **is not because Xvfb has no CJK keymap**,
it's because the shell entered via `podman exec` didn't carry a UTF-8 locale (this repo defaults to `LANG=C`).
Add it and you can type; measured: an entire Markdown document containing Chinese was typed line by line into CodeMirror in source mode
(`第二块：Typora 的 js-sequence-diagrams 语法。` exactly identical):

```sh
podman exec -u 1000 -e LANG=C.UTF-8 -e LC_ALL=C.UTF-8 -e DISPLAY=:99 tauri-dev \
    xdotool type --delay 25 -- "一段中文"
```

⚠️ **But the IME conclusion is unchanged**: this goes through "direct character injection", **not through the input method**,
so defects like "type pinyin and select characters" and "candidate box" **still can't be verified**—the passage above shrinks from "all Chinese can't be typed"
to "only IME can't be typed". 📌 Old rule: **"this path doesn't work" also needs to be checked against a minimal counterexample**,
otherwise a sentence that was "quite reasonably correct" back then will keep blocking the people after you.

⚠️ **Another pure slip-up pitfall in the same batch: `xdotool type --file <文件>` doesn't translate newlines into Return.**
The entire content gets typed as **one line** (measured: a 35-line `.md` typed in became 2 lines, with all fences and blank lines
stuck into the body text). To go line by line:

```sh
while IFS= read -r line; do
  [ -n "$line" ] && xdotool type --delay 25 -- "$line"
  xdotool key --clearmodifiers Return; sleep 0.15
done < 文件.md
```

⚠️ **Typing Markdown line by line in** WYSIWYG **is unreliable**: typing ```` ``` ```` triggers
the code-block input rule on the spot, and the following lines get eaten (measured: only the heading and the first paragraph went in). To feed Markdown,
**first `Ctrl+/` into source mode and then type** (there it's CodeMirror plain text, and fences and blank lines are all accepted as-is),
and switch back after typing. This also explains the "use the test bench to save trouble" suggestion in `docs/06` §5.6:
**feeding long text should go through source mode or a file in the first place; you shouldn't expect to simulate character-by-character input in rich text.**

⚠️⚠️ **As of 2026-09-23, conversely, another situation has been added: the host's `fcitx5` will grab synthetic keystrokes,
and even ASCII can't be typed in.** After the user fixed the IME, `fcitx5` stays resident on the host;
the container and the host **share the PID namespace** (the item in §3.7 of this file), so:
`podman exec -u 1000 tauri-dev pgrep -a fcitx5` **can see it**,
and Nota running on `:99` **is also taken over by it** (⚠️ the middle path—XIM or the session DBus—
**wasn't traced further**, but the phenomenon can only be it)—so what `xdotool type "ctrl+shift"`
types into the search box is **"传统人力+"** (treated as pinyin and composed into a word),
and **once that composition is still open, all subsequent keystrokes don't go into the input box** (`BackSpace` can't delete,
`Escape` doesn't help either). ⚠️ **The symptom is extremely misleading**: no error, no exit, window state normal,
just "typing has no effect"—it's easy to misjudge as "focus wasn't given correctly" or "this input box is broken".
**Criterion** (check in this order): ① `pgrep -a fcitx5`; ② see whether what appears in the input box is
**a string of plausible-looking Chinese characters**—if so, you can basically be sure it's this.

**Workaround**: when starting the app, pin GTK's input method context to the "no input method" one:

```sh
podman exec -d -u 1000 -w "$PWD/src-tauri" \
    -e DISPLAY=:99 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
    tauri-dev ./target/debug/nota
```

measured: this way `xdotool type` returns to normal (re-verified with an open window this round).
⚠️ **The host's `fcitx5` must not be touched** (that's what the user is using); it can only be set on **processes started by Nota itself**.
⚠️ This item also **does not constitute** a reason that "IME can't be verified"—it only shows that **this path can't verify IME**,
while BUG-5 was **verified on a real machine**; the two are different matters.

Cleanup:

```sh
# ⚠️⚠️ 按**显式 PID** 收场，不要 pkill -f：容器与宿主共用 PID 命名空间，
# 宽匹配会打死宿主的 shell（§3.8 记过两次）
podman exec -u 1000 tauri-dev pgrep -af 'target/debug/nota'   # 先看 PID
podman exec -u 1000 tauri-dev kill <pid>                      # 逐个 kill
```

⚠️ Don't use broad matches like `pkill -f ".*"`—there may be **other sessions** running builds in the container.

### 5.5 Information you can get without looking at the screen

Besides `import`, two other paths that don't need eyes:

```sh
# 启动那五行日志（§3.1）——插件数量、清单读不了的原因都在这儿
podman exec -u 1000 -w "$PWD/src-tauri" -e DISPLAY=:99 -e GDK_BACKEND=x11 \
    tauri-dev ./target/debug/nota 2>&1 | head -20

# 前端有没有起来：让 vite 打请求日志（vite 默认会打）
# 或看 ⑤ 里那张图是不是白屏
```

### 5.6 Menu test bench (`tools/menu-harness/`)

**Use it when you need to ask "what does the menu/shortcut look like in a certain state, and which item does a key press go to"**;
it's much less trouble than opening a window—⚠️ **it's not that "keystrokes can't be sent in"** (`xdotool key` has always worked; the whole of §5.4 is about how to send them),
but that **the open-window path is slow and fragile**: you have to wait for WebKit to come up, measure coordinates every time, and construct the UI state yourself,
whereas the test bench is an ordinary web page; headless system Chrome can run scripts + take screenshots, and changing it once and running it once takes a few seconds.
📌 2026-09-25 correction: this originally said "`xdotool` in Xvfb can't send in keystrokes"—**that was an overstatement**;
following it would make people think the open window can't be driven at all (and thus **things that should be verified with an open window get glossed over with the test bench**).
There are only two real constraints: **IME can't type** (end of §5.4), and **long text must be typed line by line and preferably in source mode**.

It mounts the **real components** from `src/ui/` into a web page (the `@` alias copies the root config, **not a duplicate**),
uses `location.hash` to select a scenario, and prints the results into a `<pre>` block on the page—**the assertions are just reading those lines**.

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npx vite build --config tools/menu-harness/vite.config.ts
python3 -m http.server 8777 --directory tools/menu-harness/dist
google-chrome --headless --disable-gpu --screenshot=/tmp/x.png \
  --window-size=1280,900 --virtual-time-budget=3000 'http://127.0.0.1:8777/#accel'
```

⚠️ **Don't include `dist/` in the URL**—the server root is already it (this step has gone wrong before).
⚠️ **The container and the host share the network namespace**, so Chrome on the host can just connect to `127.0.0.1:8777`.
⚠️ The scenario table, the number of assertions, and **what it has caught** are all recorded in `tools/menu-harness/README.md`,
and are not repeated here. ⚠️ It is tooling, **does not participate in the build of the root `vite.config.ts`**, and is not in any npm script.

⚠️ **It can't prove "pressing it in a real Tauri window really fires"**—it only proves "the table is derived correctly and the DOM is shaped correctly".
Both are needed; see the last line of §6.2.

**Read results with `--dump-dom` + regex, don't read text from screenshots** (the reading method changed as of 2026-09-26): all assertions are printed into
`<pre id="harness-report">`, so

```sh
google-chrome --headless --disable-gpu --virtual-time-budget=15000 --dump-dom \
  'http://127.0.0.1:8777/#frontmatter' \
  | python3 -c 'import sys,re,html; print(html.unescape(re.search(r"<pre id=\"harness-report\"[^>]*>(.*?)</pre>",
                sys.stdin.read(), re.S).group(1)))'
```

it's less trouble than `--screenshot`: the text in screenshots has to be recognized by eye, whereas `FAIL` in `--dump-dom` is an **exact string**,
so you can grep it item by item. ⚠️ Two measured pitfalls: ① **the regex must account for attributes** (that `<pre>` block carries `style=`;
written as `<pre id="harness-report">` it catches nothing, looking the same as "the scenario didn't run");
② **scenarios that need to start the real editor (`#frontmatter`) must be given enough `--virtual-time-budget`**—8 seconds isn't enough, 15 seconds is,
and pure-function scenarios need only 3 seconds. ⚠️ A page that is **entirely blank + one `TypeError` in the console** is the typical scene of "test bench rot";
`--dump-dom` shows it at a glance (`#root` is empty)—see the item below.

⚠️⚠️ **It is tooling and is outside the scope of type checking—this is a pitfall that rots silently (confirmed on 2026-09-26)**:
The root `tsconfig.json`'s `include` only has `["src", "vite.config.ts"]`, **does not include `tools/`**;
whereas `vite build` **only transpiles without checking**. So when a product component changes a required prop, the test bench **compiles fine but shows a white screen at runtime**:
`MenuBar` has required `menus` since 2026-09-24, and it was never passed here, so `props.menus.map` throws on the spot,
**the whole page was blank for two days and nobody noticed** (that batch of claims that "this test bench will be updated along with product code changes" was false at the time).
**Rule**: **if you change the props of any component in `src/ui/`, run it once while you're at it**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npx tsc --noEmit -p tools/menu-harness
```

That config (`tools/menu-harness/tsconfig.json`) does exactly one thing: pull `tools/` into type checking,
the `extends` root one and the `@/*` alias stay as before. ⚠️ It **deliberately does not go into** `npm run typecheck`—that command is
the gate for "is the product code clean"; broken tooling should not turn the gate red. Turning it on on 2026-09-26 immediately caught two more silent failures:
`byLabel` returns `HTMLElement`, making `exportBtn.disabled` always `undefined` (**a fake assertion that is always true**),
`Sidebar` is missing `onJumpOutline`. ⚠️ The same principle also applies to **assertions I wrote myself**: if a sample is written wrong,
the assertion is always true (one was written wrong that day, and it only went red after being fixed).

**This batch (2026-09-24)**: the keymap table **all 32 entries correct**, build has no warnings. Originally **30 entries**,
the newly added ones are exactly `F8` (focus mode) and `F9` (typewriter mode)—the reason is **these two keys cannot be pressed in the container**
(for the reason see §5.11 pitfall one); since opening a window cannot verify them, the table has to speak for itself.
⚠️ These two previously had **not a single assertion**: they cannot be pressed in the container, and nobody asked in the table either, so neither side covered them.

**This batch (2026-09-26)**: added the **`#frontmatter` scenario** (the criterion for BUG-39, see §5.23)—
① 15 boundary assertions for the pure function (CRLF, `...` ending, no closing fence, empty block `---\n---`, not on the first line, list type,
the known boundary "a piece of prose that is all `键: 值` will be misidentified"); ② **real `createEditor` in → out byte-for-byte identical**
(⚠️ this one cannot be replaced by pure-function assertions: whether the body gets normalized after going through mdast can only be answered by a real instance);
③ the text produced by the read-only instance (the split-preview/export path) **does not contain `theme`**. **20/20 passed**.
Existing scenarios (`#accel` / `#native` / `#sidebar` / `#sidebar-empty` / `#submenu` / default) **all green**,
`#sidebar` in the same batch added one "click outline line 2 → callback called once, giving `{"line":1,"index":1}`".

---

### 5.7 Verifying the Slidev preview chain (`tools/stub-slidev.py`) — ⚠️ **this section is outdated, see the "relocation" below**

⚠️⚠️ **2026-09-25: the entire preview chain moved into the plugin**, and most of the places this section originally clicked step by step **no longer exist**.
It is not deleted because **the two hands-on lessons below still hold** (`xdotool type` cannot type into the editor, and in a headless environment
closing a window kills the app outright), and **what needs to be verified has not changed, only "at which layer to verify it" has changed**:

| Where it was originally | Where it is now |
|---|---|
| Menu "View → Slidev Preview" | A menu item declared by the plugin, landing in the **"Plugins" column** of the menu bar (`register_menu`, see `plugins/slidev/main.lua`) |
| "Installed or not" was a host overlay (`ui/SlidevPanel.tsx`) | The plugin's **own panel** (`nota.ui.register_panel`, `location = "right"`, `wide = true`), and those sentences are written by the plugin |
| Preview opened as a page in the plugin column (built-in page `@slidev`) | A `kind = "frame"` block in the panel, with the address filled in by the host |
| "Open in another window" → 960×720 `nota_slidev_open_window` | "Open in browser" → `nota.devserver.open_in_browser()` (full-screen presentation and presenter view only exist in a real browser) |
| Teardown via `slidev::stop` + `close_window` | The "Stop preview" button on the panel → `nota.devserver.stop()`; when the process exits, the host `stop_all()` catches it |

⚠️ **The host half is still verifiable, and has unit tests**: the twelve cases of `devserver.rs` (the table in §6) cover
picking a port / writing the entry / falling back to the data directory when it cannot be written / full overwrite / log ring / searching upward for `node_modules` /
reporting a human-readable message when the command does not exist / the process really being gone after teardown. **To run that chain, starting the app with a stand-in is still feasible**:

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota

# ① 按 §5.1 起 Xvfb + vite，然后带替身起应用
podman exec -d -u 1000 -w "$PWD/src-tauri" \
    -e DISPLAY=:99 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    -e NOTA_SLIDEV_CMD="python3 $PWD/tools/stub-slidev.py" \
    tauri-dev ./target/debug/nota

# ② 点「新建文档」，再点菜单栏的**「插件」**那一栏 → 「开始 Slidev 预览」
#   （坐标按 §5.4 现量：菜单栏坐标随窗口位置平移，别抄旧数）
D="podman exec -u 1000 -e DISPLAY=:99 tauri-dev"
$D xdotool mousemove 594 400 click 1     # 新建文档
$D xdotool mousemove <「插件」的 x> 187 click 1
$D xdotool mousemove <「开始 Slidev 预览」那一项的坐标> click 1
#   ⚠️ 用替身时探测会**超时 20 秒**（替身不认 `--version`，它直接开始听端口），
#   所以面板上先是一句"没问出结果"，再点那张面板上的「仍然试一次」。
sleep 22
$D xdotool mousemove <面板上那颗「仍然试一次」的坐标> click 1   # 坐标按 §5.4 现量
sleep 2
```

⚠️ **After the relocation batch on 2026-09-25, this chain has not been rerun once in headless X**—the version above is
operating steps **rewritten** according to the new shape, not "recorded after running through once". Whoever runs it, please write the results back here;
⚠️ **Do not write "not run" as "verified"**. What is **already certain**: the twelve unit tests of `devserver.rs`,
the panel DSL and the CSP/allowlist item of `frame` are evidenced in `docs/13`, and the two **pitfalls already hit** below.

⚠️ **Why use the menu instead of typing to create changes: `xdotool type` cannot type into that editor** (measured on 2026-09-23).
`windowfocus` succeeds, and app-level shortcuts like `Ctrl+Shift+L` **also work**, but typing into the body just does not go in—
especially obvious in a newly created empty document (the click on the edit area mostly lands on "the blank space below the body", which is exactly BUG-15).
**So there is no need to try this path again**: use the **menu** to create document changes ("Paragraph → Horizontal Rule" is the easiest), and synchronization can be verified the same way—
the entry file is **fully overwritten**, so "after changing the body, that `***` appears in the entry file" means synchronization worked.
Where the entry file is: if there is a document directory, it is written next to the document; otherwise it falls back to `~/.local/share/nota/slidev/`
(the name is `.nota-slidev-<doc_id>.md`, **starts with a dot**, and file managers do not show it by default).

⚠️ **Both of the following have been measured**:

1. **`xdotool search --name` often cannot find a just-opened window; use `--pid`**.
A new window's title is only determined after WebKit loads the page; in the few hundred milliseconds right after it opens, **it has no name yet**—
searching by name returns empty, which looks like "the window did not open". Searching by `--pid <应用的 pid>` is reliable.
⚠️ Since 2026-09-25 the preview **no longer opens a second window**, so this item is now only useful for "whatever window appears in the future".
2. **In this headless environment, closing any window with `xdotool windowclose` kills the app outright**, and the log tail is:
   ```
   Gdk-WARNING: The program 'nota' received an X Window System error.
   The error was 'BadDrawable (invalid Pixmap or Window parameter)'.
     (Details: ... request_code 14 (core protocol) ...)
   ```
⚠️ **This is not a problem with the preview window**: **closing the main window also kills it** (A/B verified, and re-verified again on 2026-09-23). In a bare Xvfb + no window manager
environment, when GDK hits an X error it `abort`, Drop does not run, and the child process stays where it is.
⚠️ **This still needs to be remembered today, but the "close the preview window" case no longer exists** (since 2026-09-25 there is no preview window).
The **reverse** thing to verify on a real machine ("close that browser page, and Nota stays as before") also cannot be done in the container.
(Manually `kill` the leftover stand-in process by pid; do not use `pkill -f`—see §3.7.)

---

### 5.8 Verifying the four-cell screen of the "installed or not" panel (⚠️ now refers to the **pandoc** block)

⚠️ **This section was originally about Slidev** (`docs/04` §2.6c). Since 2026-09-25 that panel moved into the plugin,
**on the host side only the pandoc block still uses the same shape** (`docs/04` §2.6e)—so the table below
**is unchanged cell by cell, but it tests `NOTA_PANDOC_CMD`**.

Its four-cell state **depends on what `NOTA_PANDOC_CMD` points to**, so all four cells can be drawn locally—
⚠️ but **drawing it ≠ actually having pandoc installed**; the "actually installed" cell only counts if it is really installed (see the last item of §6.2).

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
D="podman exec -u 1000 -e DISPLAY=:99 tauri-dev"
# 通用：起应用（Xvfb + vite 见 §5.1），区别只在 NOTA_PANDOC_CMD
podman exec -d -u 1000 -w "$PWD/src-tauri" -e DISPLAY=:99 -e GDK_BACKEND=x11 \
    -e WEBKIT_DISABLE_COMPOSITING_MODE=1 -e NOTA_PANDOC_CMD="<下面三选一>" \
    tauri-dev ./target/debug/nota
# 然后：文件 → 导出 → Word…（**别点 PDF**：PDF 有第二条路，主按钮会变成
# 「用 Nota 自己排版导出」，那考的是另一格）
```

| Which cell you want | What `NOTA_PANDOC_CMD` gives | What you expect to see |
|---|---|---|
| **Detecting** (`gate-spin`) | Any of the three choices, **screenshot immediately after clicking** | A spinner + the sentence "detecting" + a **non-clickable** "Detecting…" |
| **`missing` + has built-in PDF** (`.is-warn`) | `nota-根本没有这个命令`, and the clicked one is **PDF** | Orange `!`, primary button **"Export with Nota's own typesetting"** |
| `missing`, other formats | Same as above, clicked one is Word / RTF / ePub… | Orange `!`, primary button **"See installation guide on the official site"** |
| **`unknown`** (`.is-ask`) | A command that hangs and does not move | Only after **waiting a full 20 seconds** does gray `?` appear, primary button **"Try anyway"** (⚠️ it is not "not installed", it is "no result obtained") |
| **`ready`** (`.is-ok`) | The real pandoc in the system | ⚠️ **Cannot get here**—if detection succeeds, **no panel appears** and it goes straight to the save dialog. This cell is covered by the "both paths click through" item in §5.15 |

⚠️ **The `printf` trick does not apply here**: pandoc detection asks `--version`,
substituting `printf 1.2.3` can make it "report a version", but that is a **drawn `ready`**,
and the `ready` cell is not drawn at all in today's product (the panel does not open)—so this table **has no "drawn ready" row**.

⚠️ After clicking, it goes through the export chain in §5.15; just compare those steps one by one.

⚠️ **Processes started by detection do not leave orphans**: the timeout path goes through `kill_group`, which kills **the entire process group**.
After verifying, you can check once—`pgrep -af stub- | grep -v pgrep` should be empty
(⚠️ **do not use `pkill -f` to clean up**, see §3.7).

### 5.9 Four visual-check lessons when changing the frontend (2026-09-24)

**① For "the change did not take effect", first look at vite's HMR log; do not guess about caching, and do not suspect Rust.**

```sh
podman exec -u 1000 tauri-dev tail -30 /tmp/nota-vite.log
```

⚠️ A measured scene: an extra `}` appeared in the middle layer of `lax-heading.ts`, and vite reported
`Transform failed … Unexpected "}"`; HMR could not push through, and **the UI stayed on the previous version**—
the symptom was "after changing the source code, the UI does not react at all", which looks like a logic error. This log was the only information that explained the problem at the time.

⚠️ **Also rule out a wrong guess**: the debug binary **does** connect to `devUrl` (the item in §2.3 is correct),
it is not using `dist/`—the vite log shows its requests to `/src/…` and HMR pushes.
So between "changed the source code" and "the UI changed" **no `npx vite build` is needed**;
when it really does not take effect, look at the log; do not rush to rebuild.

**② Opening a file must use "clicking", not typing.** `xdotool type` cannot type Chinese (§5.4),
so when verifying Chinese content **do not take the typing path**—put the test file into `/tmp/nota-home` first
(`HOME` points to it, see the startup command in §5.1), then Ctrl+O → click that row in the list → `Return`.
⚠️ Before clicking, crop the block and check the coordinates according to §5.4; ⚠️ the file **must** be under `/tmp/nota-home`,
otherwise it will not be listed in the dialog (it lists the `HOME` area).

**③ Assertions like "saving did not change the text" can only compare bytes.** What is displayed on screen **cannot prove** this—
that is how the first version of lenient mode slipped through: the display was all normal, but during serialization the serializer added a `\#` to the leading hash.
Method: open the file → Ctrl+S → compare md5, **before and after saving must be the same**:

```sh
podman exec -u 1000 tauri-dev md5sum /tmp/nota-home/<那个文件>.md
```

⚠️ **Save once in each of the two modes** and both must be the same: lenient (default) and strict.
For the strict one, change the
`strict_markdown` in `/tmp/nota-home/.config/nota/settings.toml` to `true` (toggling that switch in the UI also works; after the change the editor **rebuilds on the spot**).
⚠️ "Looked at it, did not change" cannot be used as evidence—this invariant (`docs/03` §5.5) is guarded by exactly this command.

⚠️ **2026-09-26 added two items, both bought with "several rounds of wasted clicking":**

**(a) This "md5 same before and after saving" must be end-to-end; it cannot be replaced by a bare `remark-parse` →
`remark-stringify` probe.** On the same day, running both paths with **the same table sample** gave **opposite** conclusions—
the bare probe gave `| 1 |   |` / `| - | - |` (looks like "only one extra space"), the real window gave
`| 1 | <br /> |` / `| ------ | ------ |`. `<br />` is **produced only after passing through the ProseMirror layer**
(the serialization that `preset-commonmark` writes for empty paragraphs; for the derivation see `docs/05` §4.7), and the bare probe simply
cannot reach there. **The bare probe is only enough to quickly rule out the pure stringify option category** (`bullet` / `rule`).
⚠️ The reverse also holds: the real-window path is **idempotent** (pressing `Ctrl+S` three times in a row, md5 unchanged),
so "bytes changed" and "grows with every save" are two different things; do not mix them up.

**(b) For key presses to really enter the WebView, the window must first be given input focus.** The method is
`xdotool windowfocus <id>` (without a window manager, `windowactivate` directly reports
`_NET_ACTIVE_WINDOW` not supported), then use `xdotool key` **without** `--window`;
⚠️ synthetic events sent with `--window` are only valid for **the GTK layer**—**menu accelerators** like `Ctrl+S`
still trigger (so "save succeeded" does not prove the key press entered the WebView), while **`End` /
`Return` / typing in the WebView are dropped**. This is exactly where things failed on 2026-09-26: `Ctrl+S` clearly took effect, but `Return`
acted as if it was not pressed, and the symptom was "the file did not change", which looks like the feature is broken.
⚠️ The criterion is **that the change really appears on screen** (crop the block and look), not "the file timestamp changed".

**④ Synthetic keyboard/mouse events are only sent to windows you started yourself.** ⚠️ **Not a single** window the user is using may be touched—
`xdotool` has no criterion for "which window to send to", so it can only be guaranteed by the script itself (the procedure in this section defaults to
`DISPLAY=:99` being a self-started Xvfb, so there is no such problem).

### 5.10 Verifying export and printing (2026-09-24, **already clicked through with a window open**)

⚠️ **First correct a sentence I wrote wrong**: this section originally said "the native dialog `xdotool` cannot see its controls,
nor click them accurately"—**the mechanism was written backwards**. Measured (2026-09-24): that `@tauri-apps/plugin-dialog`
started "Save As" **is visible and its buttons can be clicked** (mouse events are dispatched by coordinates, **no focus needed**). What really blocks people
is **the keyboard**: bare Xvfb has no window manager, input focus stays on the app window, and `xdotool type`
types into **the editor**—measured typing a path into the body, and the status bar word count changed on the spot.

**The method that works (this batch of export and printing was verified with it):**

```sh
# 1) 菜单里点「导出 HTML（含样式）」/「打印」，等原生对话框起来
# 2) 指名把焦点给对话框本体，再打字、再回车：
DLG=$(DISPLAY=:99 xdotool search --name '导出 HTML' | tail -1)
DISPLAY=:99 xdotool windowfocus "$DLG"
DISPLAY=:99 xdotool type --delay 30 '/tmp/nota-export-test.html'
DISPLAY=:99 xdotool key Return
podman exec -u 1000 tauri-dev ls -l /tmp/nota-export-test.html
```

⚠️ **The `windowfocus` step cannot be skipped**, and you cannot use `tail -1` to pick any window—pick by **geometry**;
for the stub window case see §5.3. (The same applies to dialogs: `search --name '导出 HTML'` may match multiple,
if you cannot pick one, first print the geometry of all windows and look.)

⚠️ `--delay` must be given enough (start from 30ms): `type` types too fast, and GTK input boxes **drop characters**.

**① The generation part (also verifiable).** `导出HTML()` is purely functional: given a piece of Markdown it returns an
HTML string. It **does not pop up a dialog and does not write to disk**, so in the developer tools (§3.3) you can await it directly and see the result:

```js
const m = await import("/src/editor/export.ts");
(await m.导出HTML("# 标题\n\n正文", { styled: true, title: "试" }))
```

⚠️ That `strict: false` **has already been deleted on 2026-09-26** (this cell no longer exists on `导出选项`),
passing it will be blocked by TS. The original two levels now refer to the same thing; see the `导出HTML` section of `docs/02`.

⚠️ Focus on checking three places: **the styled version contains no class starting with `nota-`**; **line numbers, language selector,
chart button bar and source box are not in it** (container-type parts, not washed out by prefix rules, see ③ below);
**the `<style>` section has three copies** (`theme/base.css` + `editor.css` + `katex.min.css`) plus the theme on top.

**② The write-to-disk part (verifiable).** The print destination is **deterministic**: in the same directory as the document,
`.nota-print.html`. So after clicking the menu once → the system default program opens it:

```sh
podman exec -u 1000 tauri-dev ls -l -a /tmp/nota-home/<文档目录>/.nota-print.html
```

⚠️ It is a **dot-prefixed hidden file**; `ls` cannot see it without `-a`—think of this first when you cannot find it.
⚠️ Whether the "system default program" was really launched: look at the process (`xdg-open` or the browser it launched),
**"no popup" does not mean failure**: the container may simply have no default program configured.

**Measured values from this batch of clicking** (details and criteria are recorded in `docs/07` §1 and §3 item 1):

| Item | Value |
|---|---|
| Export dialog title / prefilled name / filter | "Export HTML (with styles)" / `nota-export-test.html` / HTML |
| Export written to disk | 22990 bytes, `<style>` section = bytes of `editor.css`, body is `<body class="editor-pane">…<div class="ProseMirror"><p>aa</p><p>bb</p>` |
| Print written to disk | `.nota-print.html` of the same size, `22990` bytes, **written in the document's own directory** |

**③ Visual inspection of the real PDF (added 2026-09-27, the fastest way to check "is the exported thing normal").**
`导出HTML()` returns a string, and **looking at the string cannot judge the layout**—whether code blocks have a background color,
how many times formulas are drawn, whether charts are drawn at all, can only be seen on paper. So: **let the app write a copy of
`.nota-print.html` itself, then use a browser to print it to PDF, and finally convert it to PNG and look with your eyes.**

```sh
# 1) 起应用（隔离的 XDG，别碰用户真实配置）并让它聚焦，然后按打印快捷键
podman exec -e DISPLAY=:95 -e GDK_BACKEND=x11 -e WAYLAND_DISPLAY=wayland-0 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -u 1000 tauri-dev ./src-tauri/target/debug/nota /path/文档.md &
DISPLAY=:95 xdotool search --name 'Nota' | tail -1        # 取窗口 id
DISPLAY=:95 xdotool windowfocus --sync <id>              # ⚠️ 必须 windowfocus
DISPLAY=:95 xdotool key alt+shift+p                      # → 文档旁 .nota-print.html

# 2) 印成 PDF，再转成 PNG
google-chrome --headless --disable-gpu --no-sandbox \
  --print-to-pdf=/tmp/导出诊断.pdf file:///path/.nota-print.html
pdftoppm -png -r 80 /tmp/导出诊断.pdf /tmp/导出诊断
# 3) 用 Read 工具打开 /tmp/导出诊断-1.png 看图
```

⚠️ **`windowfocus` cannot be replaced by `windowactivate`**: `windowactivate` requires WM support
`_NET_ACTIVE_WINDOW`, whereas bare Xvfb **has no window manager** and will error out directly. XTEST key events are sent to
the **focused window**, so you must first `windowfocus`; `xdotool key --window <id>` goes through
`XSendEvent`, and GTK often ignores it outright.

⚠️ **If the frontend changed, you must `npx vite build`**: the debug binary loads `dist/` (`tauri.conf.json`
's `frontendDist: "../dist"`), not someone else's vite dev server on port 5273.

⚠️ **The checklist to verify on this pass** (the user's 2026-09-27 report was about the first two items):
**Editing parts such as line numbers / language selector / chart button bar / formula source panel are not on the paper**,
**formulas are drawn only once**, code blocks have a light background and token coloring, task item checkboxes are present, tables have borders,
charts are **light-colored** (a dark chart on white paper = the offscreen subtree did not pin `data-ui-mode="light"`).

### 5.11 Three traps that "look like broken code but are actually the environment" (2026-09-24)

**Trap three (encountered on 2026-09-24 while verifying the plugin): `fcitx5` is running in the container, and the
strings sent in by `xdotool type` get eaten by the input method.** The symptom is "the app's input box turns ASCII into Chinese"—
it looks like `PromptDialog`'s input handling is broken.

```
podman exec -u 1000 tauri-dev pgrep -af fcitx     # → /usr/bin/fcitx5
```

Measured: what `xdotool type "qwen2.5:7b"` lands in the input box is **`全文。5:7b`**—`qwen` was
converted by pinyin into 「全文」, and the half-width `.` was converted into full-width `。`. ⚠️ **The app side is not at fault**
(the same string of characters going through other paths, and pure alphanumerics like `sk-abc-12345`, all go in as-is).

⚠️ **How to tell**: if **full-width punctuation or Chinese characters** appear in the landed text, it is the input method, not the code.

⚠️⚠️ **2026-09-26 correction: "sending key by key" does not work**. This section originally said "using
`xdotool key --clearmodifiers` to send key by key bypasses it"—**measured: it does not work**. Sending key by key
`z h a n g` into `PromptDialog`'s input box, not a single character lands (in the `hang` case it was instead
converted into 「行」, which shows the keys did arrive and were taken by the IME). The input method grabs the **XIM layer**,
while `--clearmodifiers` only handles modifier keys and cannot reach XIM.

**The real workaround is to pin the input method context to "no input method"** (`tauri-dev`'s in-memory
note has long recorded this, and §5.1 of this section and the end also have the same copy), **applied only to processes started by Nota itself**:

```sh
-e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none -e QT_IM_MODULE=none
```

Measured (2026-09-26): after adding these three, `xdotool key --clearmodifiers --delay 100
Z h a n g space S a n` 落进输入框的是**一字不差的 `Zhang San`**,
`@` sent with `shift+2` also works normally (writing `@` directly reports `No such key name '@'`).

⚠️ **But remember another real conclusion**: what `nota.settings` writes to disk **does not go through the input method layer**,
so "the keyboard sent it wrong" and "it was saved wrong" are two different things, **the text on the UI cannot be used to judge whether saving is correct**—
the criterion is that TOML. If some day you only want to verify saving to disk, **don't fight the input method**, just read the file
(this section's verification of `nota.settings` did exactly this: `cat ~/.config/nota/plugin-settings/nota.ai.toml`
got a **byte-for-byte correct** `api_key = "sk-abc-12345"`).

⚠️ **The same kind of thing includes `Esc`**: `fcitx5` also grabs it, so in headless visual inspection "pressing Esc cannot close the dialog"
**does not mean** the dialog's Esc handling is broken. Verify by clicking the 「取消」 button instead.

⚠️ **When you can't click it, don't guess coordinates—verify them**. "No response after clicking" is the most time-consuming kind of
illusion in headless visual inspection—on 2026-09-26 I wasted four rounds on the commit tree because of this, and finally found it was an 8-pixel y offset.
**Reliable method**: take a screenshot before clicking, take another after clicking, and use `compare -metric AE` to count changed pixels:

```sh
import -window root /tmp/pre.png; xdotool mousemove X Y click 1; sleep 2
import -window root /tmp/post.png
compare -metric AE /tmp/pre.png /tmp/post.png null:   # 0 = 这一下根本没进去
```

⚠️ **0 changes means you missed** (this section's `提交树` button was located exactly this way: only after scanning to
`x=1134 y=366` did a jump of 4538 appear). ⚠️ **But toolbar hover tooltips make the number non-zero**—
so the criterion is "**the jump is large enough**" (a whole block of new content is usually several thousand), not "non-zero".
⚠️ And **after the content changes, the y of all rows shifts accordingly** (for example, selecting a commit inserts an extra row
「已选：…」), **you must re-measure after every click**.

**Trap one: `xdotool` brings its own `Alt` when sending `F8`.** The symptom is "pressing `F8` leaves the state unchanged".
Print out the **keys that actually arrive** to see:

```js
window.addEventListener("keydown", e => console.log(e.key, e.code,
  e.ctrlKey, e.shiftKey, e.altKey), true);
```

you get `key=F8 code=F8 ctrl=false shift=false alt=true` — the key computed by the app is
`--a:f8`, while the menu says `F8` (`--:f8`)—**the mismatch is correct**. At the same moment what `Ctrl+H`
receives is `ctrl=true … alt=false` (which is why it always works).

⚠️ **Criterion**: when the UI "does not respond", **first print the arriving key/code/modifiers**, then discuss the mechanism;
do not infer "the binding is broken" directly from "no response". `src/ui/accel.ts` using `e.code` takes priority over `e.key`
precisely to suffer less from this kind of contamination.

⚠️ **The consequence of this family of problems, noted on 2026-09-25**: the two immersive mode items (`F8` focus / `F11` fullscreen)
**cannot be triggered** in this container, so that batch of visual inspection **went through the menu** (clicking the same batch of handler functions),
while `Esc` is **real key presses** (`docs/07` §4's drift registry records this pass's convention).
⚠️ **To re-verify, click the menu; don't waste time on `xdotool key F8`.**

**Trap two: not a single character in this container's font stack has `✓` (U+2713).** The symptom is that in the 「视图」 menu,
`状态栏` (which is on in state) has **no checkmark at all** after it, looking like `checks`'s line is broken.
The criterion is to **temporarily replace `✓` with ASCII** (a one-line change, HMR takes effect immediately):

```tsx
<span className="menu-check">{entry.checkable && checks[entry.id] ? "Y" : "-"}</span>
```

after the change the checkmarks **all appear and the states are all correct** (`状态栏 Y` / `打字机模式 -` / `专注模式 Y`)—
so the only remaining problem is the glyph. Confirmed: `fc-list ':charset=2713'` in this container lists only **Outfit**,
and none of the UI font stack (`system-ui` / `Noto Sans CJK SC`…) covers U+2713;
`.menu-check`'s `flex:none; width:12px` makes it **occupy space but not draw**, so it looks like "blank".

⚠️ **Two transferable lessons**: ① When checking "something is missing from the UI", **first separate "is the state correct" from "can the glyph be drawn"**,
otherwise it is very easy to go modify a component that was correct all along; ② the font set in the container is a **runtime environment**,
symbols like `✓`/`⚠` may not behave the same on a real machine—if you can't see a symbol in a screenshot, **suspect the font first**.

⚠️ The ASCII replacement was a **temporary change, restored byte-for-byte** (`diff` passed); the running window may
still have debug overlays / debug labels left, **refresh the window and they are gone**.
⚠️ Whether the "system default program" was actually launched: check the process (`xdg-open` or the browser it launched),
**"no popup" does not mean failure**: the container may simply have no default program configured.

### 5.12 The four items for verifying the plugin (2026-09-24, **already opened the window and clicked through**)

**① Coordinates in the panel drift with the window/font size; before clicking, crop a region and check it first.** Instances encountered in this batch:
the `插件` menu's **row spacing is 30px** (not the value estimated at 20px), so "click summarize" landed on the next item 「续写」—
the preview says 「预览：续写」. ⚠️ **The symptom is not an error, it is "the function is right but the name is wrong"**,
which is easily mistaken for a real bug like "menu items don't match commands". See §5.4 for how to check coordinates.

**② The network cell costs real money and also depends on a real key.** Clicking a preset in the AI panel is a real request
(this batch used the key the user filled in `plugin-settings/nota.ai.toml`).
⚠️ So **you cannot click it repeatedly**, and it is not suitable as a means of "checking whether the UI is drawn correctly"—**the UI half can be checked another way**
(`render` is run live; change one line of Lua and refresh the panel to verify).
⚠️ Conversely, the value of this cell is precisely that it is **not a stub**: a stub can prove "the request was sent",
only the real API can prove "the whole chain works" (TLS, timeout, JSON parsing, error paths).

**③ For the settings-persistence cell, the only criterion can be that TOML, not the UI.** The UI showing `deepseek-chat`
only means **the state came back**; "what was saved" requires `cat` to look at (for why the UI text cannot be used as the criterion,
see §5.11 trap three):

```sh
podman exec -u 1000 tauri-dev cat ~/.config/nota/plugin-settings/nota.ai.toml
podman exec -u 1000 tauri-dev stat -c '%a %n' ~/.config/nota/plugin-settings/nota.ai.toml
```

⚠️ **Change the values back after verifying**: this cell changes **the user's** key/address/model (stored under his `$HOME`),
not a test fixture. This batch changed the model to `deepseek-chat`, verified, then changed it back to the original value.

**④ The Git cell can be verified by creating a real repository in the container; there is no need to touch the user's repository.**

```sh
mkdir -p /tmp/nota-gitdemo && cd /tmp/nota-gitdemo && git init -q && echo 一号 > 笔记.md
git add -A && git -c user.email=t@t -c user.name=t commit -qm init
```

⚠️ The commit action **writes things into the repository** (`git add -A` + `commit`), so **it can only be verified with this kind of throwaway repository**.
The criteria are two places: whether that commit message is in `git log --oneline`, and whether the panel **immediately** becomes
「没有未提交的改动。」 (the latter verifies "the panel pulls fresh every time", not a snapshot).

**Measured values from clicking through this batch** (details and criteria recorded in `docs/07` §1):

| Item | Value |
|---|---|
| The two plugins in the plugin bar | `nota.ai` (AI Assistant 0.1.0) / `nota.git` (Git Version Control 0.1.0), capability tags match `plugin.toml` item by item |
| 「插件」 menu | Five AI presets + one separator + two Git items (`提交…` / `刷新改动`) |
| `nota.settings` persistence | `model = "deepseek-chat"` (changed to `deepseek-flash` and changed back), file 0600 / directory 0700, comment header preserved; neither Esc nor 「取消」 writes |
| `nota.http` | Continuation really came back. ⚠️ The 2026-09-24 evening version changed the panel to **multi-conversation + appended change block at the end**, so the criterion for this cell is now 「plain text + one diff block」 rather than 「preview」—see §5.13 for the new procedure (run offline with a stub, no need to spend real money) |
| Git commit | `3781221 第二份笔记` in the throwaway repository, status bar and panel in sync |

### 5.13 Verifying the AI chain (`tools/stub-openai.py`, 2026-09-24; **2026-10-04 added `stream` mode**, **offline, no key needed**)

§5.12 ② said: using the real API for the AI cell **costs real money**, and is not suitable as a means of "checking whether the UI is drawn correctly".
On the evening of 2026-09-24 this path was added: **start a fake OpenAI-compatible API**, and the whole chain (assemble request → HTTP →
parse JSON → split change blocks → draw panel → apply into document) **all runs for real** except "the model itself".

```sh
# ① 起桩。STUB_MODE 决定它回什么（见下表）。默认 127.0.0.1:8731
podman exec -u 1000 -d tauri-dev sh -c 'cd <仓库> && STUB_MODE=replace \
  python3 tools/stub-openai.py > /tmp/stub-openai.log 2>&1'
curl -s http://127.0.0.1:8731/v1/models      # 自检：桩活着吗

# ② 把插件的「地址」临时指到桩上（面板上点「改地址…」，或直接改那份 TOML）
#    然后按 §5.1 起应用、开一份文档、点一个预设
```

```sh
# ③ ⚠️⚠️ 验完把地址改回去：那三行是**用户的**真设置（含明文密钥），不是测试夹具
podman exec -u 1000 tauri-dev cat ~/.config/nota/plugin-settings/nota.ai.toml
```

⚠️ **This is the easiest thing to forget in this section** (the same reminder as §5.12 ③). The 2026-09-24 batch relied on
`nota.ai.toml.bak-<时间戳>` backup to restore—**`cp` a copy before changing**.

**Several stub modes** (`STUB_MODE`, each corresponding to a path to verify):

| Mode | What the stub returns | What it verifies |
|---|---|---|
| `replace` (default) | A piece of plain text + a `-`/`+` block at the end | Main path: one red one green, clicking 「应用改动」 really changes the document |
| `insert` | Only `+` lines | Append to the end of the document (continuation-type presets) |
| `twohunks` | Two change blocks | Multiple changes each applied in order |
| `bad` | A line in the change block that is neither `-` nor `+` | The panel truthfully writes "N lines…ignored" |
| `dirty` | `-` references a line **not** in the document | ⚠️ **Failure path**: clicking apply must error, and **not a single character of the document may change** |
| `nofence` | Only plain text, no fence | The 「应用改动」 button should not be drawn |
| **`stream`** (added 2026-10-04) | **SSE** (`data: {…}` emits frame by frame, finally `data: [DONE]`), and **written in chunks** | "Display while generating" (item 58): the text on the panel **emerges little by little**. ⚠️ See below |

⚠️ **The two `stream` cases of "not recognizing streaming" must be tried separately** (the two paths finish differently on the plugin side):

| How to try | Expected |
|---|---|
| Use `STUB_MODE=stream`, plugin switch **on** | Text comes out chunk by chunk; at the end the temporary text on the panel is replaced by the real content (the `nota.ui.stream("")` sound) |
| Use `STUB_MODE=replace` (**any non-stream mode**), plugin switch **on** | The stub **does not recognize streaming at all** and returns ordinary JSON ⇒ the plugin **automatically falls back** to receiving the whole segment. ⚠️ **Not a single character should emerge** on the panel (`tools/ai-stream-test.lua` paragraph (2) pins exactly this), and the whole segment appears at the end |
| Use `STUB_MODE=stream`, plugin switch **off** | Still goes through `post`: the stub side will see that the request body **does not have** the `stream` key |

The three knobs of `stream` (all environment variables, used together with the `STUB_MODE=stream` above):
`STREAM_SLICE` (how many **bytes** per HTTP chunk, default 23), `STREAM_PAUSE` (how long to pause between chunks, default 0.03 seconds),
`STREAM_DELTA` (how many **characters** per frame, default 5). ⚠️ **Deliberately split by bytes**: this way "one frame of JSON spanning two chunks"
really happens—that is exactly where the streaming path is easiest to get wrong (`buf` only counts a line once it reaches a newline).

⚠️ **The logic half does not need a window**: `tools/ai-stream-test.lua` (stub host, not stub service)
runs the six scenarios (a frame split across chunk boundaries / the other side not recognizing streaming / frames arriving after `[DONE]` / the answer breaking off halfway /
switch off / setting item gone) in milliseconds; how to run:

```sh
podman exec -u 1000 -w "$PWD" tauri-dev lua tools/ai-stream-test.lua
```

⚠️ The two stubs **do not verify the same thing**, don't mix them up: the one above replaces the **host** (verifies "whether the Lua side splits correctly"),
`stub-openai.py` replaces the **service** (verifies "whether the whole chain works"). The former cannot verify "whether the host's chunked reading really won't split
Chinese characters" (that is `http.rs`'s job, test cases in `lua/api/http/tests.rs`), and the latter cannot verify branches like "the other side does not recognize streaming"
(unless the stub is modified).

⚠️ The stub **takes the content of the change block from the document in the request on the fly** (in the request body between `──── 当前文档全文开始/结束 ────`
), so "character-for-character identical" necessarily holds—it will not mismatch because the document changed.
The **raw text** of each request is written to `STUB_LOG` (default `/tmp/stub-openai-last.json`),
"what was actually sent in the request" must be read from this file, not guessed.

⚠️⚠️ **`cargo build` copies the plugin source into `src-tauri/target/debug/plugins/`**
(that is a byproduct of `bundle.resources` under debug), and in `paths::builtin_plugins_dirs()`
(`src-tauri/src/paths.rs`) **the development-state tiers come before it** (the order fixed on 2026-09-25:
first scan `NOTA_PLUGINS_DIR` / sibling plugin repository / old landing spot, and only last the resource snapshot), deduplication is "first come, first served"
—so **after changing Lua, save and restart the app for it to take effect; no recompile needed**; the `target/debug/plugins/` snapshot
is dead code, ignore it.
⚠️ **This passage was once written backwards** (written as "scan the resource directory first, then the repository", which was the state of the
trap before 2026-09-25): understood that way, one would think "changing Lua requires recompiling", but the truth is **you must restart** (without recompiling).
Incidentally this batch was misled by it once at the time (changed `title_from` and it did not take effect; actually it was not restarted).
⚠️ **As of 2026-10-09 the source code is in the plugin repository** (`Nota-plugins`): change the files there; the host still scans
those tiers (the sibling repository tier), and "save + restart the app" remains unchanged.

### 5.14 The four tooling items for verifying frontend popups (2026-09-25, the batch verifying the code block language dropdown)

**① `xdotool` is only installed in the `tauri-dev` container, not on the host** (the host only has ImageMagick's
`import`). So sending keys and mouse events always goes through `podman exec`. ⚠️ **The dangerous form is the string on the host
`xdotool … 2>/dev/null`**: it **swallows "command not found" (exit code 127) along with the error**,
the command looks like it "ran", but the keys were actually **never sent even once**—the symptom is exactly "no response after clicking",
so it is very easy to go check the code instead. The previous batch wasted a round on this.

```sh
command -v xdotool                                        # 宿主上：没有
podman exec -u 1000 tauri-dev command -v xdotool          # 容器里：有
```

⚠️ **A `xdotool` that "reports no error" does not mean it was delivered**: first check which side it is on. ⚠️ Chains joined with `;`
must **explicitly `export DISPLAY`**, otherwise only the first command carries the environment—measured
in `xdotool mousedown 1; sleep 0.3; xdotool mouseup 1`, `mouseup` loses DISPLAY
(The symptom is "pressed down but never released").

**② The black square below the interface is a native GTK tooltip, not a popup layer in the web page.** The previous batch treated it as
"the popup layer wasn't drawn," and checked six hypotheses in a row (fixed/absolute positioning, 400 child elements, inline
`background:red` + `z-index:99999`, borrowing theme variables... all normal). There is only one criterion:
**Screenshot `root`, not the application window**.

```sh
podman exec -u 1000 -e DISPLAY=:96 tauri-dev import -window root /tmp/shots/root.png
```

⚠️ `import -window <应用窗口 id>` captures **that region of the screen**; override-redirect
windows (which is what native tooltips are) **are not included**, so in an application window screenshot it is just a black block;
`root` captures the whole screen combined, and only then can the text inside be seen—that time it was "code language," i.e. the button's `title`.
⚠️ **The transferable half**: in this container `title` pops up a **real window**, so whenever "a mysterious
square thing appears below a button," think tooltip first, not CSS.

**③ Assert whether "the popup layer is open" by sampling a point and comparing colors, not by eye.** The popup layer's background color differs from the paper background; sample a fixed point and compare colors:

```sh
podman exec -u 1000 -e DISPLAY=:96 tauri-dev sh -c \
  'import -window root /tmp/p.png; \
   convert /tmp/p.png -format "%[pixel:p{500,620}]" info:'
# 开 → rgb(238,231,216)（--bg-raised）   关 → rgb(251,247,239)（纸面）
```

more reliable than eyeballing, and it can be slotted into the repeated flow of "click, wait 0.3s, then capture."
⚠️ **Don't conclude from a single final-state screenshot**—"opened then instantly closed" and "never opened" look the same in a single screenshot.
The way to distinguish them is **the probe reads twice**: read once synchronously (on the spot), then read again after a 0.8s delay. In that actual test,
the rectangle read synchronously was valid, and the one read after the delay was already `连接=false 父=无 [0,0 0x0]`; only then was "wasn't drawn"
reclassified as "created and then destroyed" (for the real cause see the entry in that batch of `docs/07` §4—it was triggered by `scrollIntoView`
scrolling being swallowed by the window-level "close on scroll" listener).

**④ Cleanup must filter by `DISPLAY` inside the container; on the host you cannot read the container process's `/proc/<pid>/environ`.**
On the host that file is root-only for container processes, so "iterate PIDs on the host and filter `DISPLAY=:96`"
**will silently match nothing**—which is why the previous batch didn't kill everything cleanly, two instances stacked on the same screen,
and I mistook it for a rendering misalignment. Do it inside the container:

```sh
podman exec -u 1000 tauri-dev sh -c 'for p in $(pgrep -x nota); do \
  grep -qa "DISPLAY=:96" /proc/$p/environ && echo $p; done'
```

⚠️ The container and host **share the PID namespace** (the entry in §3.8 of this file), so **never
`pkill -f <宽泛模式>`**; only kill the specific PIDs filtered out above.

⚠️ **Another one hit in this batch**: vite **hot-replaces CSS changes on the spot**, but **changes to the NodeView
TS module (`editor/code-block.ts`) require restarting the app to take effect in this batch**. Don't treat it as
"the code is wrong"—first check per §5.9 ① whether `/tmp/nota-vite.log` has `Transform failed`,
and if not, reopen the app and verify again.

### 5.15 Verify pandoc's seven export formats and the two PDF paths (2026-09-25, **already clicked through with the window open**)

This batch verifies "File → Export → PDF / Word / RTF / EPUB / LaTeX / OpenDocument / OPML"
seven entries, plus the PDF **fallback** (when pandoc doesn't work, switch to Nota's built-in WebKit printing).
Launch per the four steps in §5.1, with three other differences from before:

```sh
podman exec -d -u 1000 -w /tmp/nota-pandoc-test \
    -e DISPLAY=:94 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    -e XDG_CONFIG_HOME=/tmp/nota-xdg/config -e XDG_DATA_HOME=/tmp/nota-xdg/data \
    -e GTK_IM_MODULE=gtk-im-context-simple \
    tauri-dev /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota/src-tauri/target/debug/nota \
    /tmp/nota-pandoc-test/测试.md
```

⚠️ **`XDG_CONFIG_HOME` / `XDG_DATA_HOME` point to an isolated directory under `/tmp`**: `/home/lqy` is
**bind-mounted into the container** (see the "this machine is Fedora" memory); without isolation it means touching the user's **real**
copy of `~/.config/nota` (which contains plaintext keys). This entire batch ran in this isolated directory.

⚠️ **`GTK_IM_MODULE=gtk-im-context-simple`**: the container is running `fcitx5` (§5.11 pitfall three),
and ASCII sent in via `xdotool type` gets eaten as pinyin. This batch **hit it again**, and the symptom was more
insidious than last time: the `/tmp/nota-pandoc-test/out.docx` to be typed became
**`/特没谱/你哦他盘动词托尔斯泰/呸毗。docx`**—`nota` was split into `n-o-t-a` and assembled into Chinese characters.
Two workarounds: ① set this variable when launching the app (used this time); ② **don't use the keyboard**—set the app's `cwd`
to the target directory, so the dialog opens there, and just click `Save` (this is what the latter half of this session used).

⚠️ **`xwininfo` / `wmctrl` / `xxd` are all absent in the container**. For the window tree use
`xdotool search --onlyvisible --name ''` and then `getwindowgeometry --shell` one by one;
to inspect file headers use `head -c 4 | od -An -tx1` or `od -An -c`.

**The measured values clicked out in this batch** (`pandoc 3.7.0.2` in the container, with **no** LaTeX engine in PATH):

| Case | What was clicked/seen | Written to disk |
|---|---|---|
| pandoc installed, probe `ready` | Click "Word (.docx)…" → **goes straight to the save dialog** (**no** panel): title "Export Word Document," prefilled `导出测试.docx`, filter "Word Document" | 11453 bytes, header `50 4b 03 04` (zip); text in `word/document.xml` = original body text; `word/media/rId9.png` = that image |
| Same as above, click "PDF…" | Also goes straight to the dialog, prefilled `导出测试.pdf` / filter "PDF" | 69476 bytes, `%PDF-1.4`, `/Producer (Skia/PDF m145)` = **the WebKit path**, 1 page, 1 image |
| `NOTA_PANDOC_CMD=/nonexistent-pandoc-xyz` (the `missing` tier) | Click "PDF…" → **panel appears**: title "Export PDF," icon `!`, body "`/nonexistent-pandoc-xyz` not found. All seven document formats (PDF / Word / RTF / EPUB / LaTeX / OpenDocument / OPML) are converted by it…," four install methods in the detail box, two fact rows (command | typesetting engine "not found in PATH"), buttons "Re-detect" "Cancel" **"Export with Nota's own typesetting"** | Click the primary button → save dialog → `Replace` → 69476 bytes, the same Skia PDF |
| Body text contains `![](./根本没有这张.png)` | Exporting docx **still succeeds** (exit code 0, file present) | File produced, but the notice bar adds one extra warning (see below) |

**Two passages of the notice bar transcribed verbatim (this is the finished product of the "honestly state which path was taken" design):**

```text
已导出到 /tmp/nota-pandoc-test/导出测试.pdf。这份 PDF 是 Nota 自己排的版：pandoc 那条路
没走通（pdflatex not found. Please select a different --pdf-engine or install pdflatex）。
排版是浏览器那套——要目录、要更讲究的分页，装好 pandoc 和一个排版引擎（xelatex /
tectonic 之类）再导一次。
```

```text
已导出到 /tmp/nota-pandoc-test/缺图测试.docx。Word 文档 是系统里那个 pandoc 转的。
另外它报了几条警告，这份文件里可能有没进去的东西：[WARNING] Could not fetch resource
./根本没有这张.png: replacing image with description
```

⚠️ **On the panel for the `missing` tier, the primary button is "Export with Nota's own typesetting," not "See the official install guide"**
—this is correct, not a mistake: on this machine the pdf fallback exists (Linux), so "pandoc not installed" is not a dead end
for PDF. Only for the six non-PDF formats will the primary button position say "See the official site."

#### Three things only surfaced in this batch

**① When the locale is not UTF-8, pandoc silently drops resources with Chinese names (fixed).** The first exported
docx was only 10900 bytes, and `word/media/` was **empty**. The isolation process:

```sh
# 容器默认（LANG 未设 → POSIX），同一份文档：
pandoc -t docx --resource-path=/tmp/nota-pandoc-test -o /tmp/probe.docx 测试.md
#   [WARNING] Could not fetch resource ./点.png: replacing image with description
#   退出码 0
# 换成 UTF-8 语言环境：三张图（含中文名那张）全进去了
LANG=C.UTF-8 LC_ALL=C.UTF-8 pandoc ...   # → word/media 三个
```

⚠️ It takes all three together to be fatal: **the exit code is 0**, **it's only a WARNING** (in `stderr`), **the image was replaced with
alt text**. Fixed in `pandoc.rs::补语言环境`: only when "the current locale is not UTF-8," add to the child process
`LC_ALL=C.UTF-8` (the user's `zh_CN.UTF-8` is left untouched). **Re-verified on the same machine after the fix**: still without
`LANG` set, the same container, docx became 11453 bytes, and `word/media/rId9.png` is inside it.

**② Exit code 0 ≠ everything succeeded.** Row 4 above—when the image isn't found, pandoc **returns success**,
so the "check the exit code" criterion can miss an entire class of failures. Now the success path also scans `stderr` for lines containing
`WARNING` and stuffs them into the notice bar (the second notice-bar passage above). ⚠️ Only pick the `warning` lines,
at most three: on success, most of `stderr` is irrelevant noise.

**③ A half-empty sentence in a notice should be treated as a bug at a glance.** Before fixing the locale, the fallback notice bar read
**"The pandoc path didn't work (pandoc failed to generate PDF:)"**—inside the parentheses there was **not a single word of cause**.
The cause is that `一句话()` takes "the first non-empty line," while this repo's errors have the shape "conclusion line + newline + cause,"
and the first line ends with a colon. ⚠️ **A transferable point**: all code that "summarizes an error in one line" has this pitfall;
the criterion is simple—**if the notice bar shows "a colon followed by nothing," that's it** (fixed in
`commands/pandoc.rs::一句话`, skipping heading lines ending with `:` / `：`).

#### One thing recorded only in the code, with just a pointer left here

⚠️ On the `pdf_print.rs` path, **`gtk_print_settings_set_output_uri(…)`, first written by guessing from the name,
passed compilation entirely and only blew up at link time** (`undefined reference`)—libgtk-3 simply doesn't export that symbol
（`nm -D --defined-only /usr/lib64/libgtk-3.so | grep gtk_print_settings_set_output`
(only `..._set_output_bin`). The conclusion and fix are written in the `KEY_URI` cell comment in `pdf_print.rs`,
**the transferable sentence is**: to determine "whether a certain C function exists," **you can't just check whether the binding's `.rs` declares it**;
you need `nm -D` to look it up in `.so`; and **this kind of error `cargo test --lib` passes regardless** (the library target doesn't link
that binary), and only `cargo build` blows up.

### 5.16 Verify the whole chain of install/uninstall / trust / hard rejection (2026-09-25, **already clicked through with the window open**)

This section is the empirical evidence for the ✅ in the "plugin install/uninstall and signing" cell of `docs/10`. **Its first priority is not to touch the user's
config directory**: install / uninstall / trust all three write to `$XDG_CONFIG_HOME/nota/`, and on the dev machine that is
the user's **real** copy (which may also contain files like `plugin-settings/nota.ai.toml` that store plaintext keys).

#### ① Isolate the three XDG variables, then launch the app on top of them

```sh
X=/tmp/nota-xdg
rm -rf $X && mkdir -p $X/config/nota $X/data/nota/plugins $X/cache
podman exec -u 1000 -e DISPLAY=:95 -e GDK_BACKEND=x11 \
  -e XDG_CONFIG_HOME=$X/config -e XDG_DATA_HOME=$X/data -e XDG_CACHE_HOME=$X/cache \
  -w "$PWD" tauri-dev ./src-tauri/target/debug/nota
```

⚠️ **`-e GDK_BACKEND=x11` cannot be omitted** (it is **always present** in the §5.1 recipe; the command block in this section was hand-assembled,
and hand-assembling it omitted it). Omitting it **does not error**; the consequence is "it looks like nothing happened": this container mounts
all of `/run/user/1000` in, and there is a **live** `wayland-0` there—the host runs
**GNOME Wayland** (`/run/user/1000/.mutter-Xwaylandauth.*` is its XWayland credentials).
So GDK **picks the Wayland backend by default**, opening the window on **the host's real desktop**,
while on the headless X of `:95` there will **never be a single toplevel** from start to finish: the process is alive, `WebKitWebProcess`
is running (still eating CPU), the `ESTAB` with vite is also there, the GTK main loop sits obediently at
`poll_schedule_timeout`, `import -window root` captures **pure black**, and `xdotool search`
on every `:9x` finds only a few 1x1 helper windows—**not a single error in the logs**.
📌 **Criterion**: if in `ss -xp` you can match this process's fd peer to `/run/user/1000/wayland-0`,
that means it **never connected to X at all** (if it really connected to X, the peer looks like this: `/tmp/.X11-unix/X95`).
⚠️ **Don't rush to suspect the code after one failure**: the symptoms of this pitfall are identical to "the frontend crashed" and "the window was hidden,"
and on 2026-09-25 this cost over half an hour of detours, while the real culprit was just one environment variable.

⚠️ **All three must be provided**. If only `XDG_CONFIG_HOME` is provided, the plugin itself (`data/nota/plugins`) will still
land in the **user's** `~/.local/share/nota/plugins`—which is exactly the place that must not be touched.
Before launching, first confirm no other `nota` process is on this display (use `pgrep -x nota` to see the PID, then match
the `XDG_CONFIG_HOME` in `/proc/<pid>/environ`); on this machine the one on `DISPLAY=:0` belongs to the user,
**do not touch it**.

#### ② Build fixtures: one properly signed, one modified, one unsigned

```sh
tools/pack-plugin.py 目录 --new-key /tmp/nota-fixture/k.pem      # 一次性造把假钥匙
tools/pack-plugin.py 目录 --key /tmp/nota-fixture/k.pem -o signed.nota-plugin
tools/pack-plugin.py 目录            -o unsigned.nota-plugin     # 不签名
# 改过的：解出签名包、改一个成员、原样打回去（签名块不动 → 摘要必然对不上）
python3 - <<'PY'
import zipfile
z = zipfile.ZipFile("signed.nota-plugin")
items = [(i, z.read(i.filename)) for i in z.infolist()]
out = zipfile.ZipFile("tampered.nota-plugin", "w", zipfile.ZIP_DEFLATED)
for i, d in items:
    out.writestr(i, d.replace(b"--", b"-- TAMPERED", 1) if i.filename == "main.lua" else d)
out.close()
PY
python3 tools/pack-plugin.py --verify tampered.nota-plugin       # 期望「✗ 签名对不上」，退出码 1
```

⚠️ **Build the fixtures in the container and use them in the container**—but the reason is "to save effort," **not "the two sides don't share."**
This section originally said "`/tmp` is **not shared** between host and container"; **that sentence is wrong** (corrected by actual testing on 2026-09-25):
`tauri-dev` and the host use **the same tmpfs**—`stat -c '%d %i' /tmp` returns `50 1` on both sides,
and `touch /tmp/标记-$$` in the container is immediately visible to `ls /tmp/标记-*` on the host.
So the fixtures can be built on either side, and the path to fill in the file dialog is **the same path**.
📌 **Lesson**: what the container shares and doesn't share **must always be based on `podman inspect`'s mount table + `stat`'s
`dev/ino`**, not on impression—this note was originally written from impression, and even cited §5.2 (which doesn't mention this either).

⚠️ **`plugin.toml` must include a `[plugin]` section**; writing `id = "…"` directly at the top level will be rejected by the manifest parser.
This isn't a guess; it was hit this time: the UI popped up
"Plugin manifest is invalid (`…/.装到一半-<pid>/plugin.toml`): TOML parse error … missing field `plugin`"
—**it can't be installed, but the app doesn't crash, and the temp directory name makes the problem clear** (`.装到一半-<pid>`).

#### ③ Four steps, each with a hard criterion

| What to install | How it looks in the UI | What to verify on disk |
|---|---|---|
| `signed.nota-plugin` | The row is marked "Self-installed · **Unknown signer**"; then a "Trust this signer? **Fingerprint: <16 位十六进制>**" prompt pops up automatically | In `config/nota/plugins.toml`: `signature = "unknown"` + `key_id` + `public_key`; in `data/nota/plugins/nota.demo/` **only `main.lua` and `plugin.toml`** (the signature block **does not land here**) |
| Click "Trust" | The row mark changes to "**Verified**," the "Trust" button disappears; toast "Trusted <指纹>"; below the panel, "Trusted signers" lists "fingerprint + name" | `config/nota/trusted-keys.toml` appears: `[keys.<指纹>]` three columns; in the ledger `signature = "verified"` |
| `tampered.nota-plugin` | **Red toast "Signature mismatch—this package was modified after signing, or the signature block is corrupt. Not installing (this is the only hard-rejection path)"** | The data directory is **completely untouched**, and no `.装到一半-*` is left behind |
| `unsigned.nota-plugin` | Marked "**Unsigned**," **no** "Trust" button, and no confirmation dialog | In the ledger `signature = "unsigned"`, and the `key_id` / `public_key` **two columns simply don't appear** (for an unsigned package all three are empty) |

**The fingerprint column is the crux of this whole thing**, so it was verified twice: the one popped up in the UI
and the one reported by `tools/pack-plugin.py --verify` are **character-for-character identical**.
⚠️ **This is more important than it looks**: the Python side (used by authors for packaging) and the Rust side (used by the host for signature verification) are **two independent
implementations** (`tools/pack-plugin.py` and `plugin/package.rs`); if the digest rule is wrong by one byte,
both sides will "self-consistently" compute their own fingerprints. **Only by computing once on each side with the same package can you prove they agree.**

📌 **The whole chain was run again verbatim on a recompiled binary** (after 2026-09-25 18:40—the recompile was originally
to verify the disk write in ⑤①). The four steps matched the table above item by item, and additionally two **on-disk verbatim** excerpts were copied down and pinned
(both files contain only **public** data: public keys and fingerprints are things meant for people to check):

```text
# config/nota/plugins.toml —— 点过「信任」之后
[plugins."nota.demo"]
enabled = true
signature = "verified"
key_id = "d3aff3dd9ce4a1f3"
public_key = "WIc5jspSDcrnEdLo+AVxCUP/mGuwm6/xB/LPAvGTtQU="

# config/nota/trusted-keys.toml —— 同一时刻
[keys.d3aff3dd9ce4a1f3]
name = "演示插件"
public_key = "WIc5jspSDcrnEdLo+AVxCUP/mGuwm6/xB/LPAvGTtQU="
added_at = "2026-09-25"
```

⚠️ **The fact that the two `public_key` are character-for-character identical is itself the criterion**: the ledger records "who signed this package **at the time**,"
while the trust table records "**this key** I trust"—**trust hangs on the key, not on the package** (so after step ④ overwrites it with
an unsigned package, the trust table doesn't need to change a single character).
⚠️ The **private key** of the fake key appearing in the excerpt (`/tmp/nota-fixture/k.pem`) lived only in `/tmp` from start to finish,
never entering the repo or the docs—only the public key was copied into this excerpt.

#### ④ Overwrite the signed copy with an unsigned package to see clearly "who the label follows"

Installing again with the same id is an **in-place upgrade**. After overwriting with `unsigned.nota-plugin`:
the row label changes from "Verified" to "Unsigned," and `signature` in the ledger changes accordingly, while
**`trusted-keys.toml` didn't change a single character**. This is correct—**trust is a property of the key, not of the package**;
actually modifying the trust table would be wrong.

#### ⑤ Three things fixed in the same batch

**① Resilience: the `added_at` of that ledger entry in `plugins.toml` was always empty (fixed).**
`信任的钥匙::记下` says `String::new()`, so that column in the TOFU table is always `""`—
a trust table that can't even answer "when did I trust this key." Now it fills in `package.rs::今天()`:
**using only `std`** (`SystemTime` + a bit of `civil_from_days` conversion), without pulling in `chrono`,
and without touching `unsafe`. ⚠️ The cost is that **it computes UTC's today**: a UTC+8 user trusting a key between local midnight and 8 a.m.
will have it recorded as the previous day. This column isn't shown in the UI and isn't read during signature verification, so it's worth it.
📌 The test case can only verify "it's filled in and the shape is right"; **the disk-write half is left to the real machine**—`记下` will `save()`,
and `save()` writes the **user's real** trust table; so the test case goes through the newly extracted
`记下不落盘` (a private function in the same file).
✅ **The disk-write half was clicked through on the real machine on 2026-09-25**: it is the
`added_at = "2026-09-25"` in the on-disk excerpt above (on the isolated `XDG_CONFIG_HOME`, the user's copy untouched by a single character).

**② Real bug: the auto-prompt after install always shows the fingerprint as "(unknown)."**
In `usePlugins.ts::信任它` the fingerprint is looked up on the spot with `plugins.find(...)`, while `plugins` is **this time's
The rendered snapshot**—at the moment "installing" invokes it, the new plugin **is not yet in the snapshot**, so
`p?.key_id ?? "（未知）"` took the fallback branch. **And the fingerprint is the only thing on that dialog meant for a human to see**
(trust is judged by fingerprint, not by name), so the perceived symptom of this bug is "it asked, but asked about nothing."
Fix: the fingerprint is **passed in by the caller** (`装它` has the just-fetched list in hand; the "Trust" entry in the list
is rendering this very row, so both places can get it). ⚠️ One transferable lesson: **the state inside the `useCallback` closure
is that frame's state**; "the thing just operated on is not in it yet" is the most common shape of this class of bug.

**③ Environment trap: a Chinese path typed into the file box by `xdotool type` gets eaten by the input method.**
fcitx5 is running on this machine; `xdotool type "/tmp/nota-fixture/x.nota-plugin"`, once in the input box, becomes
**`/特没谱/你哦他发/x.nota-plugin`** (pinyin converted both `tmp` and `nota-fixture` into Chinese characters).
The old LANG/LC_ALL trick (§5.4) **does not fix this**—it is not an encoding problem.
**The solution is to bypass per-key input**:

```sh
printf '%s' "/tmp/nota-fixture/signed.nota-plugin" | xclip -selection clipboard
xdotool key --window $DLG ctrl+l; xdotool key --window $DLG ctrl+a
xdotool key --window $DLG ctrl+v; xdotool key --window $DLG Return
```

⚠️ **Criterion**: if **Chinese characters** appear in the file box's address bar, that is this trap (a path should not contain Chinese characters in the first place).
Likewise, **for any verification that "types" into the UI, use the clipboard instead of `xdotool type` whenever possible**.

---


---

### 5.17 Verifying autosave (2026-09-25, **already clicked through with a window open**)

Autosave is the only feature in this batch with "no on-screen evidence, only on-disk evidence": **success is judged by mtime and bytes**,
not by the UI. All three criteria were actually clicked through on headless `:96` + isolated `XDG_*`.

#### ① Create a "real change": click the menu, do not type

⚠️ **`xdotool type` is unreliable on this app** (already noted once in §5.11). Two failure modes observed:
after typing, **not a single character** appears on screen and the cursor does not move; and after closing the settings dialog, **the first click only brings
window focus back, the cursor does not enter the editor**—after that, all `xdotool type` fall through.

The reliable approach is to **click the menu**: `段落 → 水平分割线` (menu bar `(280,111)`, the item in the popup
`(326,576)`) really inserts a `---`, and `onChange` fires as usual. The criterion is **the "● Modified" marker on
the tab bar and status bar** (on `(161,728)` and at the left end of the status bar respectively)—once it appears, the change has entered the document.
⚠️ If you want to use typing: **click twice first**, then use a zoomed screenshot to confirm the cursor is really in the editor, and only then `xdotool type`.

#### ② It really writes to disk when due / really does not write when closed

```sh
stat -c '%y %s' /tmp/nota-fixture/words.md    # 记下 mtime 与大小
# 造一次改动 → 等 >N 秒 → 再看一次；对照实验：把「自动保存」拨回「关闭」再走一遍
```

⚠️ To shorten the wait for one experiment: in `settings.toml`, the shortest `autosave_seconds` setting is **30 seconds**,
so one positive/negative control round takes ~90 seconds. ⚠️ **Back up the fixture first** (`cp x.md /tmp/x-before.md`).

#### ③ "No toast on success" = burst-capture and diff frames

"Something did not appear" cannot be proven with a single screenshot; use burst capture:

```sh
mkdir -p /tmp/burst && rm -f /tmp/burst/*.png
for i in $(seq -w 0 30); do
  podman exec -u 1000 -e DISPLAY=:96 tauri-dev import -window root /tmp/burst/$i.png
  sleep 1.5
done
```

then compare each frame against both "the earliest" and "the latest" (`magick compare -metric AE a.png b.png null:`).
**Interpretation**: if there are only **two** values throughout (in this case **0** and **20.302**, which is cursor blinking),
the screen has only two states; the state switch at save time (dirty dot disappearing) differs by **613.9 px**.
**A toast, once it appears, would be tens of thousands of pixels and add one more state**—no third state means it never popped.

#### ④ Check "whether some effect is spinning idle": read `/proc/<pid>/stat`'s jiffies

This one catches **performance bugs with no on-screen symptom** (in this case: an effect re-runs on every list refresh, repeatedly reopening
the CLI's file). `ps`'s `%cpu` is **the average since boot**, which hides it; read the instantaneous delta instead:

```sh
PID=$(podman exec -u 1000 tauri-dev pgrep -x nota | head -1)
podman exec -u 1000 tauri-dev sh -c \
  'A=$(awk "{print \$14+\$15}" /proc/'$PID'/stat); sleep 6; \
   B=$(awk "{print \$14+\$15}" /proc/'$PID'/stat); echo $((B-A))"'
```

`100` ticks = 1 CPU second. Measured on the same process: **3 after the fix** (≈0.5 %) / **447 with that one dependency line added back**
(≈74 % of one core) / **removed 1**. ⚠️ **Changing one dependency line enables A/B**—Vite's HMR pushes
the change live without restarting the process, so "before/after" measures **the same process**, ruling out startup overhead.

#### ⑤ The only thing a crash leaves at the scene is the last line of the log

When the whole window set of a headless instance disappears, `import -window root` captures **pure black**. At that point first check whether the process is still alive
(`pgrep -x nota`), then look at the **last line** of the redirected log from startup—in this case glibc's
`malloc(): unaligned tcache chunk detected` (native heap corruption, **not a panic, not a JS exception**,
so none of the frontend fallbacks fire). ⚠️ Do not mistake it for "the window was closed": the log has no Rust panic
and no `Failed to` or similar explanation, so it was not an application-level voluntary exit.

### 5.18 Verifying menu interaction and "Open Folder" (2026-09-25, BUG-17 / BUG-27)

#### ① How to measure menu item coordinates (**do not rely on eyeballed readings**)

Menus are overlays whose position follows the window, and after `-crop` **y values read by eye are often off by twenty-odd pixels**—
the first round of this batch clicked by eyeballed values, landed on the adjacent row, and wasted a round suspecting "hovering over it does not open it either."
Two workable methods:

```sh
# 甲：给裁剪图叠一把尺子（每 20px 一条线并标上绝对 y），人眼对着读。
# ⚠️ MVG 要写进文件再 `-draw @文件`：拼在命令行里会被引号坑掉
#    （`non-conforming drawing primitive definition 'line'`）。
python3 - <<'PYGEN'
lines=["stroke red","stroke-width 1","fill none"]; texts=[]
for y in range(10,600,20):
    a=y+130
    lines.append(f"line 0,{y} 300,{y}"); texts.append(f"text 250,{y-2} '{a}'")
open("/tmp/ruler.mvg","w").write("\n".join(lines+["stroke none","fill red","font-size 11"]+texts))
PYGEN
magick 截图.png -crop 300x600+150+130 +repage -draw @/tmp/ruler.mvg /tmp/ruler.png

# 乙（更稳）：把鼠标停到候选 y 上，只看那一行的裁剪——高亮会告诉你停对没有
xdotool mousemove 250 573; sleep 0.8; import -window root /tmp/h.png
magick /tmp/h.png -crop 300x90+150+530 +repage /tmp/h-crop.png
```

⚠️ **Coordinates from `import -window root` are already screen coordinates** (wherever the window's top-left corner is, the menu is at that absolute
coordinate), no further conversion needed.

#### ② BUG-17's criterion: **one frame after hover, one frame after click, diff the two frames**

```sh
xdotool mousemove 180 111 click 1          # 开「文件」菜单
sleep 1
xdotool mousemove 250 573                  # 划过带子菜单的那一项（导出）
sleep 0.6; import -window root /tmp/a.png  # 甲帧：划过
xdotool click 1
sleep 1.0; import -window root /tmp/b.png  # 乙帧：单击之后
magick compare -metric AE /tmp/a.png /tmp/b.png null:
```

Measured: **43068.9 px** before the fix (the whole submenu disappears); **87.3 px** after the fix (only the cursor-blink level remains,
see the table in §5.17 ④); a second click is needed to close it (**43319.2 px**).
⚠️ **You must "pause half a second after hovering before capturing frame A"**: after `xdotool mousemove`, if the browser has not yet dispatched
`mouseenter`, the frame A captured is "not open yet," and the two-frame diff becomes something else.

For the menu bar version (hover another bar, then click it), use the same routine, but change the criterion to **the diff against the "all closed" baseline frame**:
with the menu open the diff is **61363 px**, and after the second click it returns to baseline (**365.9 px**).

#### ③ "Did this step really run?"—temporary probe toast

Commands like `打开主题文件夹` / `打开文件夹` **produce no UI reaction on success** (only failures pop
a toast), so "clicked once, no error toast" does not prove the command ran. The method used in this batch is to **temporarily emit the return value
as a toast**:

```ts
// 改完记得改回来（本批两处都改回来了）
toast(`【临时探针】${await api.theme.openDir()}`, "success");
```

then `【临时探针】/tmp/nota-xdg/config/nota/themes` can be read off the screenshot—**proving both that the command ran
and that the directory it computed is correct** (under isolated `XDG_*` those are exactly the two paths). ⚠️ Vite's HMR takes effect
immediately, no process restart needed; **the probe must be removed in the same batch**, otherwise it stays in the repo pretending to be a feature.

#### ④ "Open Folder" in the container: only half a conclusion

The container has `xdg-open` (`/usr/bin/xdg-open`) but **no file manager**, so the step "a file manager window
popped up" **cannot be verified** here. What can be verified: the ACL no longer blocks (before the fix it always threw `opener.open_path not
allowed`), the path returned by the command is correct, and the app reports no error. ⚠️ On a real machine, click it once more to confirm.

---

### 5.19 Verifying that the window title follows the document (2026-09-25, **already clicked through with a window open**)

The verification method for item 51. **This step needs no screenshot and no window picking**—the title is right in `WM_NAME`:

```sh
# 把这一份容器里的 shell 当模板用（DISPLAY 换成本轮的显示号）
xdotool search --name 'Nota' | while read w; do
  n=$(xdotool getwindowname "$w" 2>/dev/null)
  [ -n "$n" ] && echo "$w  [$n]"
done
```

⚠️ This lists **all** windows containing the string `Nota` (a bunch of internal windows named `nota`),
and **which one** is the main window is obvious from the name (its name is the full title). Do not use
`xdotool search --name '^Nota$'` to **locate** the main window—the reasoning and a stronger geometric criterion are in §5.3.

All four states must be checked; missing one means it is not verified:

| State | How to create | Title should be |
|---|---|---|
| Document open, unmodified | `nota /tmp/nota-fixture/words.md` | `字数样张 — Nota` |
| Document open, modified | Click into the body and type one character (**do not save**) | `字数样张 • — Nota` |
| No document open | On a clean document press `Ctrl+W` | `Nota` |
| Open again | `Ctrl+O` → paste the path into the in-app picker's path bar → `Enter` → select the file → `Open` | Back to the first row |

⚠️ For the "type one character" step, **remember to `Ctrl+Z` to undo**, and verify the fixture was not touched
(`md5sum /tmp/nota-fixture/words.md`, baseline `82cab6dea322f837f53b2145b10cdf67`).
The literal readings for the four states in this batch are, in order, `字数样张 • — Nota` / `字数样张 — Nota` / `Nota` /
`字数样张 — Nota`; after `Ctrl+Z`, `•` disappears immediately.

⚠️ **`Ctrl+O` now opens the in-app picker**. Write the path into the top path bar and press `Enter`
to enter the directory; double-clicking a file row opens it directly. The old `Ctrl+L` only applies to the removed GTK native dialog.

⚠️ **The main window's title has changed; tooling elsewhere that relies on "the title is always Nota" must be updated accordingly**: §5.3 of this section is
one such place (that section's window-picking-by-name code was changed in this batch).

### 5.20 Verifying outline jump / find scrolling / typewriter, and the find bar's key leak (2026-09-25)

Three things here share one set of actions, so they are written in one section: **did it scroll** (item 48 + find),
**typewriter mode scrolling to center**, and **BUG-33's "a closed find bar does not disappear"**.
All three criteria are **two-frame pixel diffs** (`magick compare -metric AE`), because their symptoms
are all "something is missing/extra on screen," and this kind of defect **shows nothing at all in the logs**.

**Fixture**: `/tmp/nota-fixture/ol.md` (`md5 53b8b0931c564baf799dadd262e09b9e`).
The shape is `# 第一节` + 12 filler paragraphs, `## 第一小节`, `## 第二小节`, `## 第二节`,
`## 第三节` (containing `丙1`…`丙8`, useful for find). After running, remember to verify the md5 is unchanged.

**Open the window**: follow the four steps in §5.1 (isolated `XDG_*` + Xvfb `:96`). The readings in this section were all measured
at 1100×760 with the window's top-left corner at `(151,92)`:

| Thing to click | Absolute coordinate | Notes |
|---|---|---|
| Menu bar | y ≈ **111** | File≈171 / Edit≈244 / Paragraph≈308 / Format≈354 / **View≈401** / Theme≈451 / Plugins≈503 / Help≈555 |
| "View" popup | x ≈ **400** | Item y: Sidebar≈149, Outline≈177, File Tree≈203, ~~Document List≈232~~ (**this item was removed on 2026-09-28**; every item below must shift up by about 28px), Search≈259, Plugin Bar≈296, **Formatting Toolbar≈324**, the item after `view.slidev` starts at≈353… (⚠️ **these numbers were recorded before 2026-09-25**; the "Slidev Preview" item in the middle was removed that day, so **every item from "WYSIWYG" downward must shift up by about another 27px**—**crop and check before clicking each item**, do not copy the old numbers) |
| "Plugins" popup | x ≈ **503** | Menu items declared by plugins themselves (`__plugin:<插件>:<命令>`). ⚠️ The column itself **does not exist when there are no plugin menus** (an empty column is not drawn). With `plugins/slidev/` installed there are two items: "Start Slidev Preview" / "Stop Slidev Preview". ⚠️ The coordinates of this column **have never been recorded**—measure them on the spot if needed |
| Rows in the outline | x ≈ **198** | Section 1≈189, Subsection 1≈214, Subsection 2≈242, Section 2≈270, Section 3≈296 |
| Find bar's query box | x 687–995, y ≈ **141** | The bar spans the window's body area |

⚠️ **"Formatting Toolbar" is not a toggle, it is a submenu** (Always show / Show on hover /
Never show)—clicking it only expands the next level, **do not treat it as "click once to toggle"** (this batch wasted a round
clicking on it).

**① Outline jump (WYSIWYG)**: click a section and see whether the body scrolls and where to.

| Action | AE (`magick compare -metric AE 前 后 null:`) | Notes |
|---|---|---|
| Click "Section 3" (at the very bottom) | **46704.7** | It scrolled there |
| Click "Subsection 1" | **48348.1** | Same as above |
| Click "Section 1" (already in view) | Correct if it snaps to the top | ⚠️ **"Did not move" is also a correct result**; do not treat it as a failure |

⚠️ **The landing position is "the heading pinned to the top of the viewport"** (consistent with VSCode / Typora), not "just visible."
⚠️ **You must click twice to count as verified**: the original symptom of this bug was **the first click does not scroll, the second does**
(root cause in `docs/04` §2.2a), so clicking only once yields a false ✅.
In source mode ("View → Source Mode", y≈407), run the same actions; the criterion is the same.

**② Find hits must scroll into view**: scroll the document to the very top → `Ctrl+H` → **click the query box** (see the trap
below) → type `丙7`. The hit should appear near the **bottom edge** and be visible, AE ≈ **46015.5**.
⚠️ When this number was recorded, the body was at the top of the document and the hit was off-screen, so this really verifies "it scrolled in."

**③ Typewriter mode scrolling to center** ("View → Typewriter Mode", y≈532): at the same cursor position,
off vs on, AE ≈ **45538.3**. ⚠️ Do not expect it to match the two "top-aligned" levels—it places the cursor's
line at the **center of the container**, which is a different feel.

**④ BUG-33: does a closed find bar disappear?** This is the most worth-following item in this section, because
**it shows the difference between "leaked" and "not leaked" in one shot**:

```sh
# 点进正文 → 然后 CTRL+H / ESC 各三次，每步拍一帧
for i in 1 2 3; do
  xdotool key ctrl+h; sleep 1; import -window root /tmp/shot/开$i.png
  xdotool key Escape; sleep 1; import -window root /tmp/shot/关$i.png
done
```

| Which two frames compared | Before fix | After fix |
|---|---|---|
| 1st open vs last open | **137147** (three bars stacked) | **0.009** (quantization noise, i.e. the same image) |
| Between two "close"s | — | **0** (clean) |
| Open vs closed (**control group**) | — | **91941.7** |

⚠️ **The control group cannot be omitted**: without it, "two opens look almost identical" could also mean "this criterion simply cannot see that bar."
⚠️ The **visual signature** of the leak is: the bar is still there, but **has no focus ring** (focus has already been returned to the editing area by `关查找`).
📌 Fix in this batch: prefix the find bar's key (`find-<id>`); the mechanism and "why it could not be reproduced at first" are recorded at
the end of `docs/04` §2.2a, and the BUG itself in `docs/07` §2 BUG-33.

⚠️ **Four environment traps hit in this section, recorded so the next person does not hit them again**:

1. **`F8` / `F9` cannot be delivered to the app** (focus mode / typewriter mode). `xdotool key F8` under this
WebKitGTK + Xvfb combination has no effect, while **menu clicks work**—so to verify these two, use
the two rows in the "View" menu (y≈503 / 532). Likewise, do not use `xdotool key` on other function keys;
try the menu once first.
2. **After `Ctrl+H` you must click the query box before typing**. Focus is still in the body at this point; typing directly puts
the characters **into the document** (this batch really dirtied it once; `Ctrl+Z` saved it, and the fixture md5 was checked afterward).
3. **`xdotool type` cannot type Chinese** (`Invalid multi-byte sequence encountered`):
use the `xdotool key U4E19 7` (`丙7`) form, or use a pure-ASCII query term.
4. **Do not put `kill` in the same `bash -c` as other commands**: a `ps | grep` matching `debug/nota`
will **match the caller's own command line**, and the result is killing your own shell
(`exit 144`; hit twice in this batch). To kill an instance, send a separate command, and use
the bracketed form like `ps -eo pid,cmd | grep "[t]arget/debug/not[a]"`.

📌 In this batch the above sequence of actions was wrapped into one `/tmp/nota-gui.sh` (`start` / `stop` / `click` /
`key` / `shot`, five subcommands, **placed in `/tmp`, not committed to the repo**)—it merely wraps the commands in this section
in a layer; do not treat it as part of the project.

### 5.21 Verifying the five editing-feel items (2026-09-26, **already clicked through with a window open**)

Title Enter becomes block / table input / Mermaid diagram / three new themes / horizontal rule full width.
The criteria for all five items are **things visible in the screenshot** (whether the title got bigger, whether the table appeared, whether the diagram is
at natural size, whether the three themes look different, how long the horizontal line is), so this section records **actions and readings**.

**Open the window**: follow the four steps in §5.1. The readings in this section were measured under the geometry of **1100×760, window top-left corner `(150,70)`**:

| What to click | Absolute coordinates |
|---|---|
| Menu bar (y ≈ **91**) | File≈182 / Edit≈238 / Paragraph≈294 / Format≈350 / **View≈370** / **Theme≈423** / Plugins≈475 / Help≈522 |
| Items in the "Theme" popup | No theme≈130 / **Minimal≈164** / **Adwaita≈192** / **LaTeX≈220** / Open theme folder…≈248 |
| First line of body text | starts at x ≈ 250 |

⚠️ **The numbers above do not match the table in §5.20** (that one records "View≈401 / Theme≈451"),
**this is not a typo**: the window position and font-size setting may differ between the two runs, and these menu items **have no fixed
screen coordinates**. **Before using them, crop a `1080x30+0+80` first to see where the items land**, don't copy them.
⭐ **The correct way to click "Theme" is two steps**: first click (423,91) to **open** the menu, then click the item——
clicking the item directly in one go will land in the body text (this section wasted a round on this, because the previous script's click
had already closed the menu).

**① Title Enter becomes block** (`editor/heading-on-enter.ts`)——four frames:

| Step | What should be seen on screen |
|---|---|
| Type `# Hello` | **Still a normal paragraph**, `#` and a space are drawn in the left gutter, body text is **bold** |
| Press Enter again | Becomes **h1** (large text), the gray `#` in the gutter is still there |
| At the same moment | **An extra empty paragraph appears** below, with the cursor there |
| Press Backspace at the start of the h1 line | Reverts to a **normal paragraph** (⚠️ this item is from upstream, see the line in `docs/07` §1) |

**② Table input** (`table-input.ts`): `| name | qty |` + Enter, then `| --- | --- |` + Enter
→ a real table (header `name`/`qty`, one empty line below, cursor in the first cell).

**③ Horizontal rule** (`---` + Enter): the horizontal line **stretches from the left edge of the body text to the right edge**. The criterion is **length**——
sample with something like `magick 图.png -crop 1x1+198+<y> -format "%[fx:mean]" info:`,
or directly measure the start and end pixels of that line (this section measured **198 → 1195**; before the change it was only a short segment on the left).

**④ Mermaid**: type ` ```mermaid ` + Enter, then type **line by line**
`graph TD` / `A[Start] --> B[End]`。
⚠️ **Don't use `xdotool type --file`**: it **swallows the newlines** in the textarea,
`graph TD\nA[Start] --> B[End]` becomes one line, and mermaid reports
`Expecting 'NEWLINE', got 'NODE_STRING'`——**this error itself actually verified the error card**
(the error card has a human-readable message + the raw mermaid text). The correct approach is
`xdotool type 'graph TD'` ＋ `xdotool key Return` ＋ `xdotool type 'A[Start] --> B[End]'`，
one command per line.
⚠️ Also, `A --> B` contains `>`, **writing it into `bash -c` will be treated as a redirect** (reports
`bash: line N: B: No such file or directory`)——**write the script to the host's `/tmp` and then
run it with `podman exec … bash /tmp/xxx.sh`**, don't fight with quotes. §5.11 already has a pitfall from the same source.

**⑤ Three themes**: the menu has **No theme / Minimal / Adwaita / LaTeX / Open theme folder…**.
Click each one in turn; after each is selected a toast should pop up saying "Document theme changed to "X"", and the three themes should be **visually distinguishable**:
Minimal = white paper + serif + square corners, Adwaita = sans-serif + blue quote bar + rounded corners, LaTeX = centered title.

⚠️ **Four new environment pitfalls hit in this section**:

1. **Don't expect HMR after changing frontend code.** After this section changed `editor/diagram-view.ts`,
re-running `import` still gave the **old behavior**, and `Ctrl+R` couldn't refresh the WebView either.
**The only reliable approach is to kill the instance and restart the binary with the original command**
(after restart it lands on the welcome page → `Ctrl+N` to create a new document → then go through the flow again).
2. **`import -window root` cannot capture the cursor itself.** When you want to verify "is the cursor blinking",
take several frames in a row and compare pixels of two adjacent frames (this section found that from frame 4→5, `mean` went from `0.954232`
to `0.961281`, about a 12 all-black-pixel difference, consistent with "a cursor was drawn").
⚠️ **This is a heuristic, not a proof**——in Xvfb without a WM there is no such thing as cursor drawing,
don't write this kind of reading as "verified".
3. **Pick the window by geometry, not by name.** `xdotool search --name` returns a bunch of windows
(§5.3); pick the one with **width and height ≥ 560×400**; the id in this section's run was `2097156`.
4. **`convert` prints a deprecation warning** (`use "magick"`). Functionality is fine, it's just noise,
don't treat it as an error.

📌 **The scripts used in this section are also placed in `/tmp`, not committed to the repo** (same rule as the one at the end of §5.20).

### 5.22 Verify what the space after an inline atom is stored as (2026-09-26, **opened the window and read the bytes**)

**What is being verified**: an inline formula (`$x$`) followed immediately by a space——**what is written to disk must be a normal space
(`0x20`)**, not the **U+00A0** that WebKit inserts. The method and boundaries are in `docs/05` §4.11 ②.

**Why a separate section**: this item **cannot be judged by unit tests**——it requires real WebKit + real typing.
The 19 tests in `tests/atom-space.test.ts` test the criteria themselves; **when they are all green this feature may not have taken effect even once**
(that's how the second version with the `$remark` plugin was: tests all green, `tsc` clean, no errors when opening the window, **the converter was never called**).
The only criterion is **reading the bytes written to disk**.

**Open the window**: follow the four steps in §5.1, ⚠️ **neither of those two environment variable lines can be omitted** (`:98`, isolate the three XDGs):

```sh
DISPLAY=:98 GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 XDG_CONFIG_HOME=/tmp/nota-ax/config XDG_DATA_HOME=/tmp/nota-ax/data GTK_IM_MODULE=gtk-im-context-simple   nohup ./target/debug/nota /tmp/nota-ax/t4.md > /tmp/nota-ax/log.txt 2>&1 &
```

⚠️ **The consequence of omitting `GDK_BACKEND=x11` / `WEBKIT_DISABLE_COMPOSITING_MODE=1` is "no window"**:
the process is alive, `WebKitWebProcess` is there too, the log reports not a single error, **but there is no X window** (`xdotool search` only finds root).
This time I waited over a minute on this before going back to copy §5.1——**copy the commands in this section directly, don't simplify them yourself**.

**Actions** (`xdotool`, pick the window with ≥560×400):

```text
点进正文 → Ctrl+A → Delete
打 `A` → 打 `$bb$` → 敲**空格** → 打 `BCD`（⚠️ 紧跟着再敲字，是"空格会不会丢"的那一步）
Esc → Ctrl+S
```

**Criteria (`od -c` / `hexdump -C` read the file on the host)**:

```text
A   $   b   b   $       B   C   D  \n     ← 对：`$` 与 `B` 之间是 0x20
A   $   b   b   $ 302 240   B   C   D  \n  ← 错：`302 240` 就是 U+00A0（C2 A0）
```

⚠️⚠️ **You must also do a control run with "that wrapper removed"**, otherwise you can't tell whether "the wrapper took effect" or
"WebKit didn't insert NBSP this time". How to remove it: strip the `原子后的空格(...)` layer in `create.ts`
(`text: 不转义行首井号(prev.handlers?.text)`), restart the instance, **run the same action**.
The pair of readings on 2026-09-26 was:

```text
装着包装：  A$bb$ BCD        （0x20）
摘掉包装：  A$bb$\302\240BCD  （C2 A0）
```

**One thing read along the way**: after a hard line break (`Shift+回车`) **WebKit does not insert NBSP**——typing
`X$cc$` + `Shift+回车` + `Y`, what lands on disk is `X$cc$\` + newline + `Y`, not a single `302 240`.
So the `break` entry in the "inline atoms" table **has never actually been triggered in a test** (it was written correctly per the upstream `toMarkdown`
name, it's defensive; to really verify it, you'd first have to create a file with "a real NBSP after a hard line break").

📌 The scripts for this section are in `/tmp` (`nota-ax-setup.sh` / `nota-ax-drive.sh`), not committed to the repo (same rule as §5.20 / §5.21).

### 5.23 Verify front matter persistence (2026-09-26, **opened the window and read the bytes on disk**)

**What is being verified**: whether the BUG-39 fix actually works——**open a file with YAML front matter, change nothing, and directly
save; is the opening section still there byte for byte**. This can only be done by opening the window and reading bytes, because the defect itself "only happens at the moment of saving".

**Fixture** (placed on the host, container and host share `/home/lqy`):

```text
/home/lqy/nota-slidev-探/with-theme.md      ← `---\ntheme: seriph\n---\n\n# 写了主题的一份\n\n正文一页\n`
存盘前 md5：09ca065a66f754dc264f6159c355e518
```

⚠️ The fixture **deliberately includes three things**: ① `theme:` (the line the Slidev plugin needs to read); ② **an empty line** after the fence
(whether the empty line at the start of the body gets normalized away is an old issue in the same family as item 56); ③ a Chinese title (to confirm the body still renders as before).

**How to start** (headless `:98`, **isolating `XDG_CONFIG_HOME` / `XDG_DATA_HOME`**, not touching the user's real config):

```bash
cd src-tauri && DISPLAY=:98 GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  XDG_CONFIG_HOME=/tmp/nota-ax/config XDG_DATA_HOME=/tmp/nota-ax/data \
  GTK_IM_MODULE=gtk-im-context-simple \
  nohup ./target/debug/nota /home/lqy/nota-slidev-探/with-theme.md > /tmp/nota-sl-s2.log 2>&1 &
```

⚠️ **Driving and screenshots all go through the container** (the host doesn't have `xdotool` / `import`):

```bash
podman exec -u 1000 -e DISPLAY=:98 tauri-dev bash -lc 'xdotool key --clearmodifiers ctrl+s; import -window <id> /tmp/x.png'
```

**Actions and criteria** (`md5sum` reads the file on the host; ⚠️ read it once after every `Ctrl+S`):

```text
打开夹具        → 正文顶上画出那条 front matter 说明条，`# 写了主题的一份` 渲染成一级标题
Ctrl+S          → md5 09ca065a66f754dc264f6159c355e518   ← 与存盘前**一字不差**
Ctrl+/ 源码模式 → Ctrl+S → md5 同上
Alt+1 回所见即所得 → Ctrl+S → md5 同上                    ← 三次全同，**连围栏后那个空行都在**
Alt+2 分屏      → 左侧源码看得见 front matter，右侧只读预览**不显示**它
```

⚠️ **Before the change** the same action gave `---` + empty line + **`## theme: seriph`** (the closing fence was eaten, that line became a
setext heading)——`od -c` sees it at a glance. **The "before the change" column was not re-run separately**: it's a reading stumbled upon while tracing the root cause,
recorded in the BUG-39 line.

**The second thing done along the way (the user's original bug report)**: plugin bar → `Slidev` tab. The criterion is a line of text on that panel:

```text
改之前： 这份文档没写主题，Slidev 要的默认主题 `@slidev/theme-default` 没装。
改之后： 已检测到 Slidev 53.0.0，可以打开预览。
        命令  npx @slidev/cli     版本 53.0.0     项目根 /home/lqy/nota-slidev-探
        主题包  找到了 `@slidev/theme-seriph`
```

⚠️ **This line also overturns an old statement**: the table in `docs/07` §1 used to say "the `ready` cell has still never been seen in the UI"
——this time the **screen** of `ready` was seen (the panel gives "Start preview" + a facts table, **without** the two buttons `missing`).
⚠️ **But it only shows that "detection" passes**: only clicking "Start preview" actually starts `npx @slidev/cli` (the first time it downloads several hundred MB),
**that step was not done**——the debt "a real Slidev has never run successfully even once" remains untouched.

**A small item read along the way** (**decided not to change**): the status bar word count includes the front matter (shows `15 词 39 字符 8 行`).
The convention is in `ui/outline.ts` (see `docs/05` §8.2); a few lines of metadata counting a few extra words, leave it.

📌 The scripts for this section are in `/tmp` (`nota-sl-launch.sh` / `nota-sl-drive.sh`), **not committed to the repo** (same rule as §5.20 / §5.21 / §5.22).
⚠️ Those two scripts run `.target/debug/nota` on the **host** (the host can run the binary built in the container, X socket is shared),
but **the lines inside that call `xdotool` / `import` must go through `podman exec`**——the host doesn't have these two commands, running directly will show
`xdotool: 未找到命令`, while **the app itself still starts up** (this is a pitfall that makes people wrongly conclude "verification failed").

### 5.24 Verify the nine-screen set for the git batch (2026-09-26, **window opened and clicked through**)

What is verified is the three things the user named——**the UI can `git init`, the UI can set Git identity, the commit tree**——plus
the whole chain they bring along. **All nine screens were gone through with my own eyes**, and each screen was judged right or wrong by **what was written to disk**,
not by what the UI said.

**Fixtures** (two, each covering half):

| Path | What it is | Used to verify |
|---|---|---|
| `/tmp/nota-git-裸/新文档.md` | an empty directory that is **not** a git repo | the non-repo screen, `git init`, `填身份…`, first commit |
| `/home/lqy/nota-git-树/a.md` | 6 commits including **one `--no-ff` merge**, one uncommitted change in the working tree, **no identity configured** | the merge connector lines in the commit tree, clicking a graph line to see the diff, selecting two commits to compare a range |

**How to run** (copy the whole line, don't hand-assemble——if `GDK_BACKEND` is missing it will silently open on the user's real desktop, see §5.1):

```sh
podman exec -u 1000 -d -w "$PWD/src-tauri" \
  -e DISPLAY=:98 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 -e LANG=zh_CN.UTF-8 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none -e QT_IM_MODULE=none \
  -e XDG_CONFIG_HOME=/tmp/nota-目检-配置 -e XDG_DATA_HOME=/tmp/nota-目检-数据 \
  tauri-dev bash -lc './target/debug/nota "/tmp/nota-git-裸/新文档.md" > /tmp/nota-gui.log 2>&1'
```

⚠️⚠️ **The `XDG_CONFIG_HOME` / `XDG_DATA_HOME` line is required, not a nicety**.
Omit it and the app reads `/home/lqy/.config/nota/settings.toml`——**that is the user's real config**
(`~/.config/nota/plugin-settings/nota.ai.toml` even contains a plaintext API key).
On 2026-09-26 I omitted it once: **this time it caused no writes** (that file's mtime stopped at 14:31, I started after 17:00;
all timestamps under `~/.local/share/nota` were also ≤ 13:49), but that was **luck**——the criterion is
whether `stat -c %y` matched, **not "it looked fine"**. Also dump stdout to a file
(`> /tmp/nota-gui.log 2>&1`), otherwise JS / host errors are all lost.

**Nine screens** (the criterion for each screen is "the bytes on disk", not the picture):

| # | Action | Criterion |
|---|---|---|
| 1 | Open a document in a non-repo directory | The panel gives "This is not a git repository" + two buttons "Initialize repository" and "Try again" |
| 2 | Click "Initialize repository" | `ls -a` contains `.git`, `rev-parse --is-inside-work-tree` is `true`, branch `master` |
| 3 | Click "Fill in identity…" | A **two-field** dialog pops up: `Git 身份` / placeholder `名字，比如：张三`, `邮箱` / placeholder `you@example.com`, hint line `git 拿它给每次提交署名` |
| 4 | Fill in `Zhang San` / `zhang@example.com` then click "OK" | `.git/config` grows `[user] name = Zhang San` / `email = zhang@example.com`; ⚠️ `git config --global user.name` **is empty** (only written to the repo local, `~/.gitconfig` untouched); the identity warning on the panel disappears + bottom toast "Git identity recorded in this repository" |
| 5 | Click "Commit…", fill in `First note`, then click "OK" | `git log --format='%h\|%an\|%ae\|%s'` → `561c341\|Zhang San\|zhang@example.com\|First note` (**the signature uses the one just written in screen 4**) |
| 6 | Click "Commit tree" | 6 commits on the tree + 2 pure connector lines (`\`, `/`); **word-for-word identical to the output of that host command** (next paragraph) |
| 7 | Click the **graph line** button on a row | Expands "First commit 561c341 (all content counts as newly added)" + the diff of the whole `git show` + "Clear selection" |
| 8 | Click the **text on the right** of two rows | Both rows highlight, an extra line "Selected: 1583864, 32b98f1" appears, an extra section "Between 32b98f1 → 1583864" appears; ⚠️ I deliberately **clicked the newer one first and the older one second**, and it sorted itself into "old → new" (that `merge-base --is-ancestor` in `set_compared`) |
| 9 | Click "View in editor" + "Clear selection" | What the editor expands is **word-for-word identical** to the right column (both share `compared_blocks`); after clicking "Clear selection" it returns to the working-tree diff |

⚠️ **Screen 6 was almost judged by me as "the graph lines are wired wrong"**: what I ran by hand was
`git log --oneline --graph --all`, which is **not the same command** as the host's——the host runs
`log --graph --date-order --no-color -n <n> <格式串>` (`src-tauri/src/lua/api/git.rs`).
`--date-order` **changes the order of the lines** (this time the order of d9d8ce9 and the two branch commits was reversed).
The correct way to compare is to **copy the host's line**:

```sh
git -C /home/lqy/nota-git-树 log --graph --date-order --no-color -n 60 \
    --format="%x1f%h%x1f%p%x1f%d%x1f%s"
```

After matching word for word: **the shape of the graph, the pairing of `* |` / `| *` with commits, and the connector lines are all correct**.
⚠️ **Lesson**: when verifying "is the rendering correct", **the reference must be the same command as in the code**,
otherwise you'll spend half a day on a bug that doesn't exist (I wasted four rounds of coordinates on the commit tree over this).

📌 **The scripts for this section are not committed to the repo** (same rule as §5.20–5.23). The fixtures are not committed either,
but they **are worth more than the scripts**: `/home/lqy/nota-git-树` is the only ready-made sample of "a commit tree with a merge",
next time you need to verify the tree, don't build one from scratch again.

**Two missing-text spots read in this round** (**not changed**, recorded in the debt list of `docs/07`):

1. Before the first commit, the branch title shows git's own line **`No commits yet on master`**
——an English sentence in a Chinese UI. Root cause: `解析状态` (`lua/api/git.rs`) uses
everything after `##` on the `git status --porcelain=v1 -b` line **verbatim** as the branch name.
⚠️ This sentence is **not** a localization issue (tested: under `LANG=zh_CN.UTF-8` git still prints English),
rather it's "**treating a human-readable sentence as data**"——it changes with git versions.
A structured criterion is readily available: `git symbolic-ref --short HEAD` (answers `master` even before any commit)
and `git rev-parse --verify -q HEAD` (exit code 1 = no commits yet).
2. That line on the tree carries git's raw decoration `HEAD -> master` (same root cause: the raw text of `%d`).

Both spots are "English leaking into the Chinese UI", **same family as BUG-38, but the i18n step can't catch them**:
on 2026-09-26, after the UI was filled with the copy table, these two sentences were still there, because they are not "a missing translation" at all,
rather it's **treating git's output as data**——copying `No commits yet on master` into the copy table won't help either,
the sentence changes as soon as git is upgraded. ⚠️ The handling is registered at the end of `docs/07` §3, and belongs to the plugin line of work.

### 5.25 Verify the title badge and "Reload from disk" (2026-09-26, **window opened and clicked through, pixels measured, bytes on disk read**)

Two things are verified: ① the **`H1`…`H6` badge in the title gutter** that the user asked for (original words "after entering the title, the semi-transparent "#" in front
Change it to a small icon like "H几" instead"); ② whether the fix for BUG-40 (a phantom "modified" state after reload) actually worked.

**Starting an instance: `/tmp/nota-97-启动.sh`** (**not committed to the repo**, same rule as §5.20–5.24). It is a
`podman exec … tauri-dev bash -lc 'cd <仓库> && ./src-tauri/target/debug/nota <文档>'`,
isolating `XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_CACHE_HOME` — all three variables passed (the next tier of the §5.24 rule).

⚠️⚠️ **The headline lesson of this section is the "window never appears" pitfall**, which cost the most time this round:

```text
症状   进程活着、WebKit 子进程在、`xdotool search --name "."` 只回一个根窗口
       ——没有任何 nota 窗口。日志（/tmp/nota-97.log）里一行错都没有。
判据   容器里 `XDG_RUNTIME_DIR=/run/user/1000` 是**宿主的**，里面**有** `wayland-0`。
       于是 GTK 走 Wayland、把窗口开到**用户真实的桌面会话**上去了。
修法   起实例时必须同时给 `GDK_BACKEND=x11` 与 `WAYLAND_DISPLAY=<一个不存在的名字>`
       （脚本里用的是 `nota-disable`）。只给 `DISPLAY` 不够。
```

⚠️ **This is not just "can't see the window"**: without isolation the window appears on the user's own screen — this repo has multiple sessions writing,
and the user may be using the machine, so that is **dropping windows onto someone else's desktop**. Always pass the full three-piece set above when starting a headless instance.

📌 **Another environment pitfall (the first version of this script wouldn't start)**: **don't use Chinese variable names** in scripts. The shell in the container that runs it
treats the `文档=/tmp/…` line as **a command to execute**, reporting "No such file or directory" — the symptom looks like a wrong path,
but it's actually an invalid variable name. Project code identifiers use English; new or rewritten comments use concise English;
**shell script variable and function names should stick to ASCII**.

**① Title badge** (fixture `/tmp/nota-目检-夹具/en.md`: `# H-one` / `## H-two` / `### H-three` three-level
ladder + a two-column table) — click into the body, and whichever level the cursor is on, that level is drawn:

```text
点第一行（H-one）   → 装订线里一颗 `H1`   （截图 01b-H1放大.png）
Down ×1（H-two）    → 一颗 `H2`，`H1` 那颗当场消失（截图 02-Down一次.png）
Down ×1（H-three）  → 一颗 `H3`          （截图 03-H3.png）
```

⚠️ **The criterion is pixels, not "looks like it"**. After cropping the same gutter region (`46×40+155+<y>`) from each of the three frames,
`magick -fuzz 3% -trim -format "%wx%h"`：

```text
shot0（H1）→ 19x15+27+9
shot1（H2）→ 19x15+27+7
shot2（H3）→ 19x15+27+4
```

**the three tiers' outer boxes are identical `19×15`** — this is exactly the criterion for the hard requirement "the marker doesn't jump with the block font size" (the
big `font-size: calc(var(--ui-font-size) * 0.85)` comment block in `marks.css`); cropping only the text's 12×10 region also gives three identical frames.
⚠️ **The counter-check can't be skipped** (the lesson from §BUG-21): in `shot1` the cursor is on `H-two`, and at **the same block position** (the H-one line)
`-fuzz 3% -trim` is only **1×1** with a color standard deviation of **0** — proving that "the marker disappears once the cursor leaves" **really** happened,
rather than that position never having been captured at all.

**② Reload (BUG-40)** — fixture `/tmp/nota-目检-夹具/tbl.md`:

```text
夹具正文        | a | b |  /  |---|---|  /  | 1 | 2 |         md5 a5361180a6b1c278ae4150855b2851fb
点进正文 → File → Reload from Disk
重载之后        状态栏干净：`WYSIWYG 6 words 31 characters 5 lines`，**没有 Modified**
                （截图 12-重载后状态栏.png；对照组是重载之前的 10-重载前状态栏.png，同样干净）
                此刻磁盘**仍是一字不差**的 a5361180… —— 重载不写盘
再按 Ctrl+S    → md5 8ebf20a61b5fcb94dd23ea118c3635eb
                `od -c`：`|---|---|` 变成 `| - | - |`，**末尾多一个换行**
```

⚠️ **That last step is deliberate, don't read it as "reload modified the file"**: it proves two things — ① **normalization really exists**
(so the `settle` branch really was taken, not a false green from "happened to be no difference"); ② **"open then save, bytes change"
is pre-existing behavior** (the item-56 family: table column widths recomputed from content + trailing blank line), **unrelated to reload**.

⚠️ **One cell not verified this round** (BUG-40 fix ②): the "dirty check reads a stale value inside the debounce window" is **inferred from the code**,
not reproducible by hand — from focusing the body to opening the `File` menu, wall-clock time is well past the 300 ms debounce. To really verify it you'd have to
complete "typing + triggering reload" within a single frame, which is **tooling work**, not app work.

📌 **Two ways this differs from the verification methods above — noting them so nobody follows the old scripts**: all actions in this section run **inside the container**
(`/tmp/nota-97-启动.sh` starts the instance, another `podman exec` sends `xdotool` and `import`,
then screenshots are pulled out with `podman cp`), not the §5.23 style of "running the binary directly on the host" — both work, don't mix and copy.
⚠️ The host does **not** have `xdotool` / `import` (`xdotool: 未找到命令`), so the driver half must go through `podman exec`.
⚠️ **This round hit an old pitfall again**: a newly started instance once read the user's **real** `~/.config/nota/settings.toml`
(symptoms: UI turned English + split-screen mode), because the previous launch missed the isolation variables. **Always start the GUI with isolated `XDG_*`.**
⚠️ Another discipline incident from the same round: one cleanup used a broad `pkill -f` and **killed its own shell** (exit 144) —
the container and host share the PID namespace, so **kill only by explicit PID**.

### 5.26 Take one screenshot per UI style tier (2026-09-26, **16 captured with the window open**)

The user asked for "a screenshot for every theme". The approach is **start one instance per style tier and capture one shot** —
not for looks, but because "**styles are multiplied out from CSS variables**" is something you only notice is wrong in a few places by viewing all seven tiers side by side.

**Driver script: `/tmp/nota-主题截图.sh`** (also **not committed to the repo**). Key points:

```sh
# ① 虚拟屏要起在**容器里**——宿主上根本没有 Xvfb（`Xvfb: 未找到命令`）
podman exec -d -u 1000 tauri-dev Xvfb :96 -screen 0 1400x900x24 -nolisten tcp

# ② 每档：先写隔离配置里的 settings.toml，再起实例
sed -e "s/STYLEID/$ID/" -e "s/MODEID/$MODE/" /tmp/nota-目检基线.toml > "$CFG/nota/settings.toml"
podman exec -d -u 1000 -w "$ROOT/src-tauri" -e "DISPLAY=$DISP" -e GDK_BACKEND=x11 \
    -e WEBKIT_DISABLE_COMPOSITING_MODE=1 -e "XDG_CONFIG_HOME=$CFG" -e "XDG_DATA_HOME=$DAT" \
    tauri-dev sh -c "echo \$\$ > $PIDF; exec ./target/debug/nota '$DOC'"
# ③ 抓图 + 裁到窗口（1100×760，无 WM 时窗口原点 = 据屏尺寸算出来的一个固定值）
podman exec -u 1000 -e "DISPLAY=$DISP" tauri-dev import -window root /tmp/shot.png
podman exec -u 1000 tauri-dev convert /tmp/shot.png -crop 1100x760+150+70 +repage /tmp/crop.png
podman cp tauri-dev:/tmp/crop.png ~/nota-主题-$ID-$MODE.png
```

Four hard requirements, each tied to a real lesson:

| Requirement | Why |
|---|---|
| **`XDG_CONFIG_HOME` / `XDG_DATA_HOME` must be isolated** | The container mounts `/home/lqy` directly; without isolation you are **modifying the user's real `settings.toml`** (same pitfall as the incident at the end of §5.25) |
| **Kill only by the number in the pidfile** | Shared PID namespace; `pkill -x nota` would kill instances opened by **other sessions** too. Have `sh -c 'echo $$ > pidfile; exec nota'` record the number and collect by number next round |
| **`toolbar = "always"`** | Default is `never` (toolbar normally hidden); without it you can't see what the button family (`--btn-*`) looks like |
| **No sound, no key presses throughout** | Only open windows and capture; someone at the user's home is sleeping |

⚠️ **Window position can't be copied blindly**: on `1400x900`'s screen it measures `(150,70)`; on a larger screen the window recenters accordingly (§5.1).
When changing screen size, first measure once with `xdotool getwindowgeometry`, then crop.

⚠️ **`import` captures the entire root**: so **run only one instance per screen** (this round used `:96`, leaving `:97`/`:98`/`:99` for other sessions).

⚠️⚠️ **The real value of this section is that "it caught a CSS syntax error"**: on the first capture the screen showed
vite's error overlay (`theme.css:31:9: Unknown word`) — when `theme.css` was split into four files, in the file header's
comment a `*/` was inserted in the middle; comments after line 31 had no opening delimiter, so **the entire entry file had no effect**.
`doc-sync-check.sh` was all green (it counts lines and checks registration, **it doesn't parse CSS**), so **"after splitting CSS, actually open a window once"**
is the rule bought this round. A machine check was added afterward: run all of `src/styles/**/*.css` through the postcss parser.

### 5.27 Verify "theme color" (2026-09-26, **window opened, pixels measured, composited colors read**)

The "theme color" axis (`appearance.accent`, see `docs/03` §5.2b) has **very little that can be tested in code**:
`tests/accent.test.ts` covers pure logic (whether it's recognized, which foreground color is given); it **cannot test**
whether `applyTheme` actually writes the variable, nor whether the settings page is wired up. **Those two things can only be seen by opening a window.**
The criterion is not "looks like it", but **measuring pixels**.

**Driver script: `/tmp/nota-主题色截图.sh`** (not committed; same four hard requirements as §5.26 — isolate XDG,
kill only by pidfile, no sound, one instance per screen). The config baseline was changed to **follow the style version**:
insert `accent = "…"` into the `[appearance]` table (the pitfall below was hit doing this).

#### Three checkpoints, each explained: what to look at

| # | Where to look | How to count as "correct" |
|---|---|---|
| ① | The pressed button in **the toolbar below the menu bar** (`.format-btn[data-on="true"]`) | Its `background` / `border` is `var(--accent)`, and `color` is `var(--accent-fg)` (`bars.css:63-64`) — **one control verifies two variables at once**, the most convenient checkpoint for this feature |
| ② | The "Strict" marker on the left of the status bar (`.status-strict`, `color: var(--accent)`) | Drawn only when `strict_markdown = true`. It verifies that "the accent color really flows elsewhere", not an isolated case |
| ③ | The cell on the "Appearance" page of the settings dialog | Is the color picker showing that color; is the "Follow style" button **grayed out** when `accent === ""`; is there **red text** next to an unrecognized value |

#### How to measure pixels (this step is decisive, don't skip it)

```sh
# ① 同一个文档、同一档风格，只改 accent 两个值，抓两张
compare -metric AE 跟随风格.png 蓝.png null: 2>&1   # → 0
```

**The pixel difference between the two images captured by `accent = ""` and `accent = "#3584e4"` is `0`.** This is
the definition of "follow style": after removing the inline value, what shows through is **exactly** that style's built-in factory color,
not "another coincidentally close color". Put another way — **this also verifies the `removeProperty`
half of the path** (if it only wrote and never removed, this would necessarily be non-zero).

Then capture one with a **far-off** color (yellow `#ffd400`) and count colors:

```sh
convert 黄.png -format %c histogram:info: | grep -i 'ffd400'   # → 601 像素
convert 黄.png -format %c histogram:info: | grep -i '3584e4'   # → 0
convert 跟随风格.png -format %c histogram:info: | grep -i '3584e4'  # → 581 像素
```

**`#3584e4` not a single one left, `#ffd400` appears 601 times** — the accent color **overrides**, it doesn't **stack**.

#### How to verify the foreground color (`--accent-fg`) — measure the icon's stroke

The icon on the button is a **stroked shape** with color `currentColor`, so its sampled value is
`--accent-fg` **blended** with the fill color underneath. Read out and compare:

| Accent color | Icon stroke sample | Notes |
|---|---|---|
| Blue `#3584e4` / follow style | `srgb(229,240,252)` | White text base, blends toward `#ffffff` |
| Yellow `#ffd400` | `srgb(46,43,22)` | Near-black base (`#10131a`), blends toward black |

**One bright, one dark, showing the white/near-black flip really happened** — not all colors get the same text color.

#### Three pitfalls hit along the way

| Pitfall | Symptom | Handling |
|---|---|---|
| ⚠️⚠️ **Changed the Rust settings struct but only ran `cargo test`, not `cargo build`** | **The whole window is blank** (a solid-color `#FAFAFB`), and the console **reports nothing at all**. Root cause: frontend is new (reads `settings.appearance.accent`), binary is old (doesn't emit this key) → `parseAccent(undefined)` → `undefined.trim()` TypeError → **React never mounted**. `cargo test` doesn't rebuild the app binary | **After adding a field, run `cargo build` first** (28 seconds). This one nearly had me suspecting the CSS I'd just written, another session's changes, and PostCSS — I checked everything before thinking of it. **Put the criterion up front**: after capturing, count colors first (normally over a thousand, a blank image has only one or two), don't wait to look at the image |
| ⚠️ **Appended `accent = "…"` to the end of `settings.toml`** | The value landed in the `[general]` table (in TOML, "the end" belongs to the **last** table header), i.e. it wasn't set; the second attempt, "add one more line right at the end", created a **duplicate key** and the whole file failed to parse | Use `awk` to **first delete any existing `accent` line, then insert after `dark_document_theme`** (that line is in `[appearance]`). ⚠️ The criterion is "it starts + the color picker shows this color", not "the file contains this line of text" |
| ⚠️ **Put the warning in `SettingRow`'s `help=`** | During visual inspection the line "(unrecognized 'red', treated as follow style)" **was completely invisible** — `help` renders as a hover tooltip, absent without hovering | Changed to inline `<span className="stg-warn">` (`settings.css`). **Warnings the user can see must be inline**; this shares the same origin as the §5.9 batch of lessons |

#### ★ Also verified along the way: whether the inline accent color **beats "user-imported styles"**

This one was **actually run in the same batch** (the contract in `docs/08` §A that "imported styles only control shape, colors go to the axis"
can't just live in the docs): create an import file `~/.config/nota/themes/ui/zz-check.css`
(magenta `--accent: #c2185b` + large corner radius `--radius: 16px`), point `ui_style` at `zz-check`,
then run it in two passes:

| `accent` value | `#C2185B` on screen | `#FFD400` | `#FFF5FB` (the import file's `--bg`) | Conclusion |
|---|---|---|---|---|
| `"red"` (**unrecognized**) | **397 px** | 0 | 3629 px | Unrecognized ⇒ treated as "follow style" ⇒ the accent color **built into the import file** shows through; built-in adwaita's `#3584E4` appears **nowhere** (0 px), showing the whole style tier really was switched |
| `"#ffd400"` | **0** | **421 px** | 3629 px | Inline **beats the import file**; and the 3629 px of base color didn't move at all ⇒ **only the accent color was overridden** |

⚠️ Only both rows together form the complete criterion: **the first row proves "the import file took effect"** (otherwise `#C2185B` and `#FFF5FB`
shouldn't appear at all), **the second row proves "inline wins"** (otherwise `#FFD400` shouldn't appear). ⚠️ Doing only the second row would
fail to distinguish "override succeeded" from "the import file never loaded". The two retained images are in `~/nota-导入档-跟随风格.png`
and `~/nota-导入档-覆盖.png`.

⚠️ **The driver script is also the "kill only by pidfile" kind** (same four hard requirements as §5.26);
⚠️ That `zz-check.css` fixture is **temporary**; just delete it along with the isolated config after verification —
**don't write it into any document as a path** (if written as a path, the next person following it won't find it).

### 5.28 Verify "forced focus" and the summary after it ends (2026-09-26 **all four checkpoints passed**; 2026-09-27 **five summary-box items added**)

Forced focus (item 66, see `docs/07` §1) is a **core feature**, not a plugin (user's words: "Note, this is not a plugin. This is a core feature"),
and all of it lives **where plugins can't reach**: grabbing focus, always-on-top windows, making sound. So the 23 test cases in `focus/`
(BUG-41 in `docs/07` §2 is this batch) only cover the **ledger algorithm** —
"was `always_on_top` really honored", "does the red screen really sit on top of other programs", "does the window really disappear after clicking the button" — **only opening a window tells you**.

#### Config baseline: compress the three durations to a few seconds so they're visible

Use the **isolated config** (`XDG_CONFIG_HOME=/tmp/nota-目检-配置`, same four hard requirements as §5.27) to modify `[focus]`:

```toml
[focus]
total_minutes = 3
alarm_minutes = 1        # 起始余额 1 分钟
gain_per_minute = 1.0
drain_per_minute = 60.0  # ⚠️ 这个数就是判据：走神 1 秒 ≈ 扣 1 秒额度，几秒就能看见归零
grace_seconds = 2
sound = false            # ⚠️ 见下面"没验成的两条"，测试期间一律不出声
introduced = true        # 跳过首次说明弹窗（第一次验它时要设 false）
```

⚠️ `drain_per_minute` is the **only** knob that lets this finish within half a minute: the factory value `1.0` means
a distraction takes **a full minute** to deduct a minute of quota, and "60 seconds distracted" is both slow and hard to confirm in visual inspection.
⚠️ This is **changing config**, not code, so this visual-inspection path **isn't affected by defaults**.

#### Four checkpoints, each explained: what to look at

| # | Where to look | How to count as "correct" |
|---|---|---|
| ① | **First-time explanation dialog** (when `introduced = false`) | Pops up after menu "View → Forced Focus", explaining which three system capabilities it needs (grab focus / always-on-top window / make sound) and that it **doesn't read the keyboard, doesn't screenshot, doesn't send anything out**; the two buttons are `Cancel` and `I Understand — Start`. ⚠️ This screen is a **cost disclosure**, not decoration — the feature the user wants is exactly "take away your focus right now" |
| ② | **The balance table cell in the status bar** (`FocusMeter`) | Rising during focus: readings like `Focus ▓ 1:06`, matching `gain_per_minute = 1.0`. ⚠️ It **renders only when `running`**; when not running the **whole cell should be absent**, not showing a `0:00` |
| ③ | **Alert window** | After switching away for 2 seconds (grace period) and waiting more, a window with **a full red screen + large white text + `I'm Back`** appears on top, titled `Back to writing`. ⚠️ `xprop -id <win>` must contain **`_NET_WM_STATE_FULLSCREEN`** — evidence that the "grab focus" path really went through the system API |
| ④ | **Click `I'm Back`** | The red screen **disappears within a beat (≤1 second)**, the main window returns, and the balance **rebuilds from 0** (`0:02`). ⚠️ **This one only passed after fixing BUG-41**: before the fix the button turned into "Going back now…" and stayed there forever |

#### How to create focus stealing: start another GTK window (changed 2026-09-27)

On a real desktop the user just switches windows; on a headless screen **there's no other program to switch to**, so you have to create one.
⚠️ **This section originally said "start another Nota instance"; on 2026-09-27 it was changed to a 20-line GTK window**:

```python
# /tmp/nota-警报窗-配置/抢焦点窗2.py
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk
w = Gtk.Window(title="StealFocus")
w.set_default_size(420, 200)
w.add(Gtk.Label(label="another program"))
w.show_all()
w.connect("destroy", Gtk.main_quit)
Gtk.main()
```

```sh
podman exec -u 1000 -e DISPLAY=:96 -e GDK_BACKEND=x11 \
  -e WAYLAND_DISPLAY=nonexistent-wayland -e GTK_IM_MODULE=gtk-im-context-simple \
  tauri-dev python3 /tmp/nota-警报窗-配置/抢焦点窗2.py &
xdotool search --name 'StealFocus'          # 拿窗 id
xdotool windowfocus <那个 id>                # 焦点从 Nota 上被抢走
```

⚠️ **Why not "start another Nota" anymore**: that runs into the **single-instance mechanism**
(`src-tauri/src/single_instance.rs`, socket at `data_dir()`) — the second process will
`std::process::exit(0)`; run in the foreground it manifests as **"exits instantly, exit code 0"**, looking like a crash; even with
isolated XDG to work around it, it would pull in the whole plugin, docs, and language negotiation set again. **Just to steal focus, the cost is absurdly
high**; a 20-line GTK window is much cleaner.
⚠️ **`GDK_BACKEND=x11` can't be omitted**: this machine has Wayland installed, and GTK by default tries to connect to
`WAYLAND_DISPLAY`, while we run on bare Xvfb — without explicitly specifying x11 the window **silently doesn't appear**
(process alive, `xdotool search` can't find it, not a word in the logs).

⚠️⚠️ **The flip side, actually hit on 2026-09-30: when visual inspection wraps up, you must shut down the instances you started.**
Leave one running and `nota.sock` is still listening — **the next person to open a window (usually the user themselves) gets
handed off to that invisible instance on startup, and then `exit(0)` themselves**, which in the foreground looks like the "exits instantly, exit code 0" above.
What the user sees is **"can't open a window now"**, while the "culprit" is alive and well on some Xvfb,
with not a word in the logs. How to check:

```sh
pgrep -af 'target/debug/nota'        # 还有谁在跑
ss -lx | grep nota                   # 谁在听那个 socket
tr '\0' '\n' < /proc/<PID>/environ | grep -E '^(DISPLAY|GDK_BACKEND)='
```

⚠️ The last one is for **telling "who started it"**: `DISPLAY=:93` is one left over from your own visual inspection, `DISPLAY=:0`
is the user's own — **never touch the latter**. When shutting down, go by pid: `kill <PID>`,
⚠️ **never `pkill -f`** (the pattern string matches your own shell too, exit code 144).
The socket file itself **doesn't need manual deletion**: `抢占()`, after a failed handoff, directly `remove_file` then `bind`;
a leftover file is harmless.

#### ⚠️ The menu is long, don't click by coordinates — navigate by keyboard

⚠️ **Actually hit in this batch**: the "View" menu grows **past the screen** ("Forced Focus" is the **last item**,
and when the menu opens it falls outside the viewport, needing scrolling to see), so "clicking the coordinates from the previous screenshot" will
**click on a different item** — and **there's no error at all**: the menu closes, nothing on the UI changes. This batch clicked by coordinates
**twice** before realizing (the first click hit nothing).

```sh
xdotool mousemove <菜单栏那一项>; xdotool click 1   # 打开菜单
xdotool key End                                     # 跳到最后一项（= 强制专注）
xdotool key Return                                  # 触发
```

⚠️ The criterion is **whether there's a ✓ to the left of that item in the menu** (it's `checkable: true`) — far more reliable than "seeing what
appeared on screen"; those two missed clicks in this batch were only caught thanks to it.

#### ⚠️ The one that can't be measured on bare Xvfb (**recorded faithfully, left for a real desktop**)

| Symptom | Why | Who verifies |
|---|---|---|
| `xprop` has **only `_NET_WM_STATE_FULLSCREEN`, no `_NET_WM_STATE_ABOVE`** | ⑨ Always-on-top is the **window manager's** job, and bare Xvfb **has no WM**, so nobody honors `_NET_WM_STATE` | **The user verifies on their own desktop** (in code `.always_on_top(true)` is passed the normal Tauri way) |
| The window comes out **800×600 at `0,0`**, not fullscreen | Same as above: fullscreen also needs WM cooperation (it doesn't fill `1400x900`'s screen) | Same as above. ⚠️ But **the red screen really does cover the main window**, so "visible" is verified |
| `xdotool getactivewindow` fails outright: `windowmanager claims not to support _NET_ACTIVE_WINDOW` | Same as above (no WM, no such protocol) | No need to verify — this is a **visual-inspection tool** limitation, not product behavior |

#### Two items not verified (don't write them up as "verified")

- ⚠️ **Alert sound: zero evidence.** During testing the user asked for no sound (someone at home is sleeping), and the config has `sound = false`;
And the container **doesn't even have `aplay` / `canberra-gtk-play`**, and that fallback `系统提示音()` was empty to begin with
(in the log it's `GStreamer element autoaudiosink not found`). So "whether it sounds, whether it sounds like an alarm"
**this whole part was never verified**—what was verified is only that "these lines of code get called when the setting is on".
⚠️ **The main path is frontend synthesis** (`nota:focus-beep` → `ui/useFocusAlarmSound.ts`); the host one is just a fallback.
- ⚠️ **Always-on-top (`always_on_top`)**: see the table above; bare Xvfb with no WM cannot deliver it.

#### How to verify the summary box (added 2026-09-27, **user named it**)

The report **after** forced focus **ends** (`ui/FocusSummaryDialog.tsx`, the user's exact words "do the focus mode
summary feature after it ends, i.e. display the situation of this focus session, and also support export like an ECG").
Procedure: ① start a round → ② **wait ≥ 5 seconds** (`最短总结秒`; shorter than that it **deliberately does not pop up**—the criterion is in
the `ui/focus-summary.ts` file header) → ③ click "View → Forced Focus" once more (✓ disappears) → ④ the box pops up by itself.

| # | Where to look | How to count as "correct" |
|---|---|---|
| ① | The box itself | Title "This focus session has ended"; on the left **five cells** (session duration / focus / away / alarms / focus ratio); on the right a share-card preview; at the bottom three buttons (Save share image / Copy share image / Got it) |
| ② | The five readings | They match the configuration. ⚠️ **The round actually measured in this batch was 55 seconds** (`total_minutes = 3`, `gain_per_minute = 1.0`, the window had focus throughout) ⇒ focus `0:55`, away `0:00`, alarms `0`, focus ratio `100%` |
| ③ | Card preview | The big text is the **focus duration** (not total duration); the three cells are `本轮时长` / `专注占比` / `警报次数`; the timestamp at the top right is the moment **this session ended** (not "now"—so if the box stays open for ten minutes, the time on the card does not follow along) |
| ④ | "Copy share image" | **"Copied to clipboard"** appears in the box. ⚠️ **This is the criterion for "the export half works"**: it proves canvas rasterization really ran to completion and produced a bitmap, not just drew a preview |
| ⑤ | "Save share image" | A **GTK Save As** dialog pops up, default filename `nota-focus-YYYYMMDD-HHMM.png`. ⚠️ **The default directory is the process's cwd**—this batch ran at the repo root, so it defaults to landing **inside the repo**; during acceptance **don't slip and hit Enter**, or it will write an image into the repo |

⚠️ **One cell not verified in this batch (recorded honestly)**: that Save As dialog **was not completed**—`xdotool type` on this
machine typed out garbled text (the keyboard mapping was taken over by the input-method stack; measured input of
`/tmp/nota-focus-check.png` produced a dozen unrelated Chinese characters), so **"what the actually saved PNG
looks like" has no record**. What there is evidence for is the other two halves: **card rendering** (`/tmp/nota-总结预览.ts` used
`rsvg-convert` to produce three images—Chinese/English, light/dark—going through the same `分享图SVG` as `<img>` in the box)
and **rasterization + clipboard** (item ④ above). To fill the gap, rerun per this section and rename by clicking with the mouse.
⚠️ **The cell to re-verify after the fix**: after BUG-45 (home page doesn't draw the balance) is fixed, take another look—**when no document is open
and focus is on, the right side of the status bar should have `Focus ▓`**. This cell was empty before the change; it was stumbled upon during visual inspection in this batch.

#### Wrap-up

⚠️ **Kill only by pidfile** (same three hard requirements as §5.26/§5.27): this container **shares the host PID namespace**,
`pkill -f nota` will casually kill instances of other sessions (`:97` / `:98` / `:99` often still have other people's);
**never** `pkill -x nota`, and don't touch `fcitx5` either.
⚠️ The isolated config directory `/tmp/nota-目检-配置` is a **shared conventional name** (used in §5.27 of this document and elsewhere),
other sessions may be using it too; before deleting, check who is running on it.
⚠️ **The images from this run are temporary** (captured in `/tmp/目检-图/`, deleted after viewing, **not kept into `~`**)——
the only two retained are the writing-statistics `~/nota-心电图-目检-1.png` / `-2.png` (§5.29).
So the readings above are **what was seen by eye at the time**, not a recomputable pixel diff; **to recompute, rerun per this section**.

### 5.29 Verify "Writing Statistics" (2026-09-26, **window opened, two frames cross-checked**)

Writing statistics (item 65, see `docs/07` §1) **is a plugin**—the user specifically named it:
"watch out for the ECG, that's a plugin". So half of it is in the **host**, half in the **plugin**:

| Which half | Where it lives | What it does |
|---|---|---|
| The plugin half | `plugins/stats/` | Accumulates words per minute, draws the s-t curve, lays out |
| The host half | `src-tauri/src/heartbeat.rs` | ⚠️ **if the panel declares `live`, re-pull the content once per second**—this is the entire mechanism of "real-time" |

⚠️ **The difficulty of verifying it is not the visuals, but "whether there are numbers"**: enter a blank document, the big red text is `0`, the curve is flat—
**it looks broken, but actually no typing happened**. So first create text, and make it **different before and after**, otherwise two identical frames prove nothing.

#### How to run: one screen, one instance, capture two frames spaced apart

Same four hard requirements as §5.28 (isolated XDG / explicit `DISPLAY=:97` + `GDK_BACKEND=x11` /
`WAYLAND_DISPLAY=nota-disable` / kill only by pidfile). Then:

```sh
# ① 起实例（打开一份非空文档），把右栏切到「写作统计」页签
# ② 隔 15 秒抓第一帧
DISPLAY=:97 import -window root /tmp/帧1.png
# ③ 用 xdotool 往编辑器里打一段字（十几秒，字数要跟前面那一段明显不同）
# ④ 再抓一帧
DISPLAY=:97 import -window root /tmp/帧2.png
```

#### Criterion: only when **all four numbers move together** does it count as "real-time"

The two retained images are in **`~/nota-心电图-目检-1.png`** and **`~/nota-心电图-目检-2.png`**:

| Reading | Frame 1 | Frame 2 | Note |
|---|---|---|---|
| Big red text (words/min) | **275** | **342** | It computes the rate over a **sliding window**, so after typing it should rise—⚠️ looking at a single frame **cannot prove it is moving** |
| Curve peak count | **8** | **11** | The s-t chart really is **continuing to draw**, not a static image drawn once and frozen |
| `Watched for` | 21s | 37s | The panel's own timer is running ⇒ **the host's once-per-second re-pull really is running** |
| `Whole document` | **116** | **231** | ⚠️ This one matters most: it uses the same measure as **the word count in the status bar** (`docs/04` status bar line)—if the numbers disagree, the plugin is computing its own separate count, and that kind of error **doesn't raise an error, it just silently adds or drops a word** |

⚠️ **If any one of the four numbers doesn't move, it means the "real-time" half is broken**, not that "not enough typing happened"—first go check
whether `heartbeat.rs`'s once-per-second re-pull is actually being called (whether `live` appears in the panel's `plugin.toml`).
⚠️ **Don't conclude from just the first frame**: one frame only proves "the panel drew something", **it cannot prove it is alive**.

### §5.37 The three paths of `--mcp` (2026-09-29, measured while fixing "keeps creating new windows")

⚠️ These three scenarios **don't use window automation**—what needs checking is precisely "whether an **extra** window appeared". The criteria are
**window count** + **exit code** + **whether the proxy process is still there**. Isolated environment same as §5.28;
⚠️ running the `nota --mcp` copy must use the **same `XDG_*` as the host** (the socket lands in
`$XDG_RUNTIME_DIR/nota.sock`; if the two sides disagree it's as good as "nobody is listening", and scenario A will falsely pass).

```sh
# 数窗口（容器里跑；:93 是我自己那台 Xvfb）
podman exec -u 1000 -e DISPLAY=:93 -e XAUTHORITY= -e LANG=C.UTF-8 tauri-dev sh -c '
for id in $(xdotool search --onlyvisible --name "."); do
  printf "%s | %s\n" "$id" "$(xdotool getwindowname $id)"
done'
```

| Scenario | How to set up | Criteria (measured values 2026-09-29) |
|---|---|---|
| **A no Nota running at all** | `./target/debug/nota --mcp < /dev/null` | `stderr` says "Nota is not running…", **exit code 2**, **0 windows**. ⚠️ The old code in this scenario would **open an "Untitled 1" window**—that is the bug itself |
| **B Nota is running** | Start one first, then feed a real handshake (`initialize` + `notifications/initialized` + `tools/list` + `tools/call`) | The reply contains `serverInfo` and five tools, `nota_info` reports the active document; **still 1 window**; the `nota --mcp` copy **exits by itself** (it ends when stdio closes) |
| **C host killed by `kill -9`** | Start a proxy (`stdin` held open with a fifo, **not closed**), then `kill -9` that Nota | The proxy **exits on the spot** (exit code 0), 0 windows. ⚠️ The old approach in this scenario **hangs and never wakes**: measured, it only moves once someone writes something into its stdin |

⚠️ **The key to scenario C is that stdin is not closed**: `< /dev/null` would let the old approach pass too (once stdin EOFs, that
`join` returns), so the "proxy hangs" half cannot be measured.
⚠️ The accounts of the three scenarios are recorded in **BUG-55** of `docs/07`; the criteria are written in the `mcp/mod.rs` section of `docs/02`.

### 5.45 How this batch was verified (items 27 / 31 / 32 / 41 / 43 / 50 / 63, 2026-10-04, ⚠️ **no window opened**)

Of the seven items in this batch **not one is a "look and feel" type**, so the criteria all land where they can be pinned down without entering a window;
but it must be stated clearly **which were actually measured and which were not**.

**① Item 27 (size)—what is measured is the build artifact, not runtime.**
Run `npx vite build` once before and once after, compare the sizes of the same-named chunks in `dist/assets/`:
main bundle `index-*.js` **3219.11 → 2441.54 kB** (gzip **1053.50 → 792.52**);
two new **async** chunks `all-*.js` **506.87 kB** (the full refractor table),
`mermaid.core-*.js` **265.57 kB**—in the artifact they are separate files, pulled in by dynamic `import()`,
**not blocking first paint**. ⚠️ `mindmap-definition-*.js` (543.22) and
`flowchart-elk-definition-*.js` (1451.68) **are present both before and after** (that is mermaid's own
on-demand splitting), so the `(!) Some chunks are larger than 500 kB` warning **will still be printed**—
**don't take seeing it as "not done"**.
⚠️ **Not verified**: opening a ```mermaid block in a real window to view the diagram (the dynamic import path has only
the build artifact as evidence); the cold-start behavior of code highlighting in a real window (highlighting is only complete
after `refractor/all` async arrives—**that timing window is written into the loading block of `code-block.ts`**, criterion: only
when "the first cold-start frame hasn't arrived + the document happens to contain a long-tail language block" will plain text be seen, and it fills in on edit).

**② Item 50 (focus trap / tab arrow keys)—15 pure-logic cases, the DOM half not verified.**
`tests/modal-trap.test.ts` **9 cases** (no cells / focus outside / first-last wrap in both directions /
pass-through in the middle of cells) + `tests/tablist-keys.test.ts` **6 cases** (boundary / Home·End / wrapping around).
⚠️ **Not verified** (both test files' headers say so): Tab's default movement in a real browser,
`可聚焦`'s `offsetParent` filtering, whether `focusin`'s fallback really pulls focus back—
that needs a real DOM + real event loop, and this repo has no jsdom. **"Press Tab 200 times in a headless window
and focus is still in the box" was not run in this batch** (the recipe in §5.43 can be followed to fill it in).

**③ Item 63 (front matter criterion merge)—5 new cases.**
The "two-and-a-half" group of `tests/toc.test.ts`: real front matter skipped and line numbers counted over the whole document /
`...` closing / **the original text of the BUG-32 scene** (two `---` sandwiching prose, not a single heading lost) /
`---` an unclosed incomplete file / closed and map-like = same judgment as the editor. **All pass**.

**④ Items 31 / 32 / 41 / 43—the criteria are `tsc` + gates, not tests.**
31 (delete dead code) and 32 (change comments) hold once they compile; 41's criterion is **wiring** (that `重扫` cell
really being called by `openThemesDir`'s success callback—`tsc` pins the shape, but running it through needs a real window and one click on
"Open theme folder…" **not clicked in this batch**); 43 is pure copy (`i18n-check.sh` pins the two tables aligned).

**⑤ Four gates (what was run at this batch's wrap-up is this very working tree)**: `bash tools/doc-sync-check.sh`,
`npx tsc --noEmit`（0）、`bash tools/i18n-check.sh`（OK）、
`podman exec -u 1000 … cargo test --lib` (**562 / 0**, this batch didn't touch Rust).
Frontend **38 files, 958 cases** all pass (how to run §6.3; this batch's 34 + 4 separately listed **were all run**—this batch `table-pipe` 24 → 39, `math-delim` 23 → 43).

> ⚠️ **In one sentence**: the parts this batch could pin down (types, tests, build artifacts, four gates) **are all green**;
> the three involving a real window (41's click, 50's actual Tab press, 27's diagram rendering) **are honestly recorded as "not run"**,
> and must not be written elsewhere as verified.

## 6. Test checklist

```sh
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test
```

⚠️ **`-u 1000` cannot be omitted** (also recommend explicitly passing `-e HOME=/home/lqy`). `podman exec` defaults to
**root, `HOME=/root`**, and running the tests once as root will make the next run of the same batch of cases as 1000 **fail permanently**:

```
lua::api::settings::tests::写下去的值读得回来
lua::api::settings::tests::坏文件当空的用而不是报错
lua::api::settings::tests::文件头那段注释不影响读
lua::api::settings::tests::设置文件是_0600
lua::api::tests::每一条_ui_能力都能单独装出_nota_ui
lua::api::tests::没申请_ui_能力就不装_nota_ui
  called `Result::unwrap()` on an `Err` value:
  Write { path: "/tmp/nota-settings-test-roundtrip/t.toml",
          source: Os { code: 13, kind: PermissionDenied } }
test result: FAILED. 220 passed; 6 failed
```
⚠️ **It's 6 cases, not two.** This note originally recorded only the two seen at the time; on 2026-09-25 it was hit again and only then discovered that any case using a **hardcoded directory name** as a temp directory **will all go red**—`lua/api/settings.rs` four, `lua/api/mod.rs` two. The criterion is still the path, not the count.

The root cause is not in the code: these cases' temp directory names are **hardcoded** (`/tmp/nota-settings-test-<名>`,
`/tmp/nota-api-test-<名>`), and the opening `remove_dir_all` + `create_dir_all` step was written for
"left over from the last run"—**but it cannot delete a directory created by root**, so `create_dir_all` collides with
a root directory that still exists. ⚠️ **The symptom is exactly the same as "the code is broken"** (`PermissionDenied`,
two cases, reported at `.unwrap()`), but the code itself has no problem. The fix is to clear those directories:

```sh
podman exec -u 0 tauri-dev sh -c \
  'rm -rf /tmp/nota-settings-test-* /tmp/nota-api-test-* /tmp/nota-proc-test-*'
```

📌 **Tell at a glance**: if `/tmp/nota-(settings|api|proc)-test-` appears in the error path, it's this one;
a real code defect won't have such a path. ⚠️ By the way: **running tests with `-u 1000` is not just "don't dirty /tmp"**,
it is also the precondition for "the same batch of cases can still run tomorrow".

**Currently 599 cases, all pass** (run live late night 2026-10-06, `cargo test --lib` reports `599 passed; 0 failed`,
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` is also 599 — **the two halves corroborate each other**).
⚠️ **This pass was rerun incidentally as part of `tests/find.test.ts` (the BUG-67 account)**—that batch **only touched `.ts` and docs,
not a single Rust case was added**; the previous version's 562 (late night 2026-09-30) and the current 599 differ by **37 cases**,
those 37 come from **other batches** in between (parallel sessions in this repo are recorded in `docs/07` §4),
⚠️ **don't read it as "this batch added Rust cases"**.
⚠️ The account before that (**562 cases**, run live late night 2026-09-30, `cargo test --lib` reports `562 passed; 0 failed`,
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` is also 562 — **the two halves corroborate each other**).
⚠️ **This pass was rerun incidentally as part of the BUG-57 batch** (that batch **only touched `.ts`**, not a single Rust case was added):
the previous version's 560 and the current 562 differ by **two cases**, those two **were not written by this batch**, they are from **other sessions in the same period**
(parallel sessions in this repo are recorded in `docs/07` §4)—⚠️ **don't read it as "the BUG-57 batch added Rust cases"**.
⚠️ **The pass before that was rerun incidentally as part of the batch in the column below, which itself added not a single Rust case** (`appearance.rs` only gained
one field and its default value): the previous version's 559 and the current 560 differ by **one case**, that one was brought in by **the 2026-09-29
`lua/api/` file-splitting batch** (`lua/mod.rs`'s 6 cases became 7 when moved into the new `lua/tests.rs`,
mtime 09-29 20:36, later than that version's accounting). ⚠️ So this is not "this batch grew", it's **the previous version under-recorded one case**.
⚠️ This number **counts only the Rust half**—the frontend has another **1047** cases (forty files), run completely differently, see §6.3. ⚠️ **It grew
five times in one day**: 317 → 397 (evening 09-26, of the 80 only 4 are from the "theme color" batch) → 428 (09-27
daytime, of which 6 are from the "English counted by word" batch) → **490** (file-move batch 19 + ~43 from other sessions in the same period)
→ **492** (other sessions in the same period, not added by that batch) → **501** → **505** → **547** (MCP registration batch)
→ **557** (other sessions in the same period) → **559** (2026-09-29, this batch's two cases "`--mcp` can't connect / session dropped")
→ **560** (measured 2026-09-30; that +1 was not written by any batch that day, see above) → **562** (late night 2026-09-30,
run live incidentally as part of the BUG-57 batch; ⚠️ that +2 **was also not written by that batch**—that batch only touched `.ts`) → **599** (late night 2026-10-06,
run live incidentally as part of the `tests/find.test.ts` batch; ⚠️ that +37 **likewise was not written by that batch**—that batch only touched `.ts` and docs).
⚠️ **The 9 cases in 501 are from two batches**: **5 are from the "shortcuts" batch** (the five `settings/keys.rs` cases:
the shape of storing only the diff, empty string and "not in the table" being two different things, `[keys.overrides]` writing one layer nested in another,
an old settings file without this section still being readable, modified keybindings being savable and readable); **the other 4 are from the "three startup modes" batch**
(`settings/files.rs`'s `老取值_folder_还能读成第三档` + `session.rs`'s three workspace cases.
⚠️ The three startup modes **did not only add Rust cases**—its main battleground is the frontend's `useStartup.ts` and the settings page, see §5.34).
⚠️ **The last 4 cases (501 → 505) are from the same day's later "tab right-click → open in new window" batch**,
**all in `cli.rs` (12 → 16)**: the new-window option is recognizable (position doesn't matter) / the program's own path doesn't count as an option
(**argv[0] doesn't count**) / a normal launch is not a new window (`--new-windowish` doesn't count, the **whole string** must be equal) /
the new-window option doesn't prevent picking out the file to open. ⚠️ **The number of files with cases didn't change** (still 59),
because the cases added are in existing files.
⚠️ Of **the last 54 cases (505 → 559)**, 33 are the **three MCP files** (`mcp/mod.rs` 20 + `mcp/tools.rs` 13, `mcp/host.rs` 0—it's the trait and the real implementation, the criteria are elsewhere), 5 are **`plugin/export.rs`** (what items are in the export package, where the default name comes from), the rest were added by other sessions in the same period. ⚠️ **The number of files with cases went 59 → 62**.
⚠️ The same repo and same directory may have multiple sessions modifying it; this number is always subject to the live run, don't copy the number from any document.

📌 **The per-file details are in the "Test Status" table in `docs/02-modules.md`** (the numbers in that table lag behind the ones here—
it was compiled by another session at a **different time**, **the current run is authoritative**).
This document only records the **total + source of increments**; when the two disagree, **the two numbers from the current run are authoritative**.

**The most recent increment is +29 (the batch of uploaded images, the second batch on 2026-09-26)**:

| Source | Count |
|---|---|
| `upload/tests.rs` (new files: expressions / request headers / multipart bodies / extracting addresses from responses / preconditions / 0600 permissions / no preset provider) | +28 |
| `image/tests.rs` 25 → 26 | +1 |

⚠️ **The other 1 item in the same batch is not here**: earlier the same day, the batch that split "the two fallbacks" took `lang.rs` from 7 → 8
(new test case `两个兜底不是同一个值`, ⚠️ **renamed to `两个兜底是两个概念_今天恰好同值` on the afternoon of 2026-09-26**),
**it was missed in this increment table at the time**, and is now added—so 278 → 308 is the combined result of these two batches (+29 + 1).
⚠️ **One thing that must be made clear along with the rename: that test case cannot simply be deleted.** It was originally
`assert_ne!(应用兜底, 插件兜底)`, and it was added precisely to pin down that "the two fallbacks **were not merged into a single constant**";
on the afternoon of the same day, `应用兜底` flipped back to `en` according to the condition written in its own comment (the same value as `插件兜底`),
and `assert_ne!` turned red on the spot. **The reason it was red is that the value changed, not that the concept no longer matters**, so it was changed to
`assert_eq!`, pinning each of the two values with one case: `插件兜底` pins `en` (explicitly requested by the user, cannot be changed),
`应用兜底` pins "today it is `en`" and states **on what grounds it may be changed again**.
📌 Added 2026-09-28: after the frontend language was flipped that day (**English is the source text, Chinese is the translation pack**),
the precondition of `应用兜底` ("the English table is fully covered") **no longer needs to be checked**—the English UI is guaranteed complete by construction.

⚠️ **The test cases in this batch follow the same reasoning as the `image` batch, but with one more point**: the `upload` block, when it computes wrong, likewise
"won't crash, it will only write bytes the user didn't ask for", and it **will actually send the bytes out** (irreversible). So besides
the pure-function ones, there is also a `不预设任何服务商` pinning that "in this branch, names like smms / picgo / imgur
must not appear", and a `设置文件是_0600` pinning permissions. ⚠️ The ones that actually send requests **do not pull in any HTTP
test dependency**: they use `std::net::TcpListener` to hand-write a fake image host (read the request, copy one line back).
⚠️ There is one hard rule for the error messages in `net.rs`—**carry only the address and the server's reply, never concatenate request headers**
(concatenating them would print the user's token in the notification bar, the logs, and the screenshots he shows to others).

**The increment before that is +31 (the illustration batch, 2026-09-26)**:

| Source | Count |
|---|---|
| `image/tests.rs` (new file, the half split out of `image.rs`) | +25 |
| `commands/image.rs` (new file, command layer: three source shapes, clipboard must be persisted to disk, field names hard-coded in English) | +4 |
| `settings/image.rs` 2 → 4 (the writing of the five-tier insert actions, the old settings `none` / `copy-to-assets` are still recognized) | +2 |

⚠️ **The test-case density in this batch is intentional**: the `image.rs` block is all things that are **computable, but whose miscalculation raises no error**
(whether an address is written as `assets/x.png` or `./assets/x.png`, whether a name collision appends `-1`, whether files with the same content are reused,
whether `%20` gets converted to `%2520`). **They won't crash the app, they will only write bytes the user didn't ask for**—
that kind of error is invisible in the UI and can only be pinned by test cases. ⚠️ And precisely because of this, **these test cases are all pure-function**:
the network branch is **injected** (`落地(&计划, …, &取网络)`), so the entire `image` module
**has not a single test case that actually goes online**.

**The increment before that is +3** (later the same day, `plugin/package.rs` 11 → 14):

| Source | Count |
|---|---|
| The date column: `天数换成公历日期` (four points: epoch zero / negative numbers / century leap / ordinary year), `今天长得像个日期` (pins only the shape—pinning a specific day would turn red tomorrow), `记下的钥匙带日期` | +3 |

⚠️ These three grew out of "the chain that verifies install/uninstall" (see §5.16 ⑤①). **The date conversion one is worth writing test cases for on its own**: the behavior of `div_euclid` / `rem_euclid` on negative numbers is where this arithmetic is most likely to fail, and it only shows up before 1970—we will never actually compute such dates, so it can only be pinned by test cases.

**The increment before that is +24 (the plugin install/uninstall/signature batch)**:

| Source | Count |
|---|---|
| `plugin/package.rs`: unpacking / digest / signature verification / limits / trust store. **These test cases had never been compiled before** (see below) | +11 |
| `plugin/installed.rs`: ledger read/write, two tiers of defaults, fingerprint | +8 |
| `plugin/install.rs`: `把包写进` / `搬进落点` (including rollback) | +4 |
| `plugin/manifest.rs`：5 → 6 | +1 |

⚠️ **The criterion "grep count equals cargo count" was restored today, but it was false once during the day on 2026-09-25**:
`plugin/package.rs` and `plugin/installed.rs` were written at the time but **were not declared `mod`
in `plugin/mod.rs`**, so
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` could count them while
`cargo test` could not run them, and the two numbers differed by 18. After that batch added `mod package; mod installed; mod install;`
the difference went to zero (both numbers were 226 that day). ⚠️ **Re-run on 2026-09-26: both numbers are 308**—
⚠️ The paragraph below records what the **previous batch** that day (i18n + splitting Slidev into a plugin) did to the two numbers,
**the +31 of the illustration batch is recorded above**; only the two batches combined make 247 → 278. That batch did:
**subtract** `slidev.rs` 9 + `slidev_probe.rs` 10 (those two files were deleted entirely),
**add** `devserver.rs` 12 + `lua/api/unified_diff.rs` 10 + `lang.rs` 7 +
`lua/api/i18n.rs` 6 + `lua/api/devserver.rs` 3, plus one each for `paths.rs` and
`settings/general.rs` (the per-file table is in the "Test Status" of `docs/02`).
📌 **If a discrepancy appears again in the future, first check whether the `mod` declarations in `plugin/mod.rs` are complete**—that was exactly the original root cause.
📌 In one sentence: **"written but not run" test cases are worse than no test cases**, because they make people think that area has been tested.

**The increment before that** (kept to remember the disease of "the same number must be copied in several places"):

- **168 → 199**：`pandoc::tests` 18 ＋ `commands::pandoc::tests` 4 ＋ `pandoc_format::tests` 1
+ `proc::tests` 9 (carried over when split out of `slidev.rs`, which went 10 → 9 there)
— ⚠️ The accounting of this difference **was not balanced at the time** (the recorded 199 differs by 8 items from the sum of the individual items),
**do not use it as a basis**: the per-file table is authoritative.
- **157 → 168**: compared the `#[test]` count of each file against `cargo test --lib -- --list` one by one,
five places did not match—`settings/appearance.rs` 3 → **5**, `settings/mod.rs` 8 → **10**,
`commands/workspace.rs` 3 → **4**, plus `cli.rs` (**4**) and `error.rs` (**2**) whose **entire rows were unregistered**.
- Earlier: after **the settings module was split into eight files by UI page**, that family grew from 5 items to **32** items;
**the AI change block** brought `lua::api::diff::tests` 13 items (see §5.13);
**plugin landing** brought 31 items (`lua::api::ui::tests` 6 → 18, new `lua::api::http::tests` 9,
new `lua::api::settings::tests` 7, `lua::tests` 4 → 5, new `paths::tests` 2);
before that were **physics defaults** 1 item, `slidev_probe` 10 items, export/print 5 items, strict mode 3 items.

There are also **two test targets with 0 items**:
`src/main.rs` (just a shell) and Doc-tests (`nota_lib` has no doc tests).
Under the `tests/` directory there is **not a single Rust integration test** (`tests/fixtures/` is still empty),
so the 599 items below are **all unit tests**.
⚠️ **Since 2026-09-26 the frontend has runnable tests**: under `tests/` **forty files, 1047 items in total** (📌 **counted live late at night on 2026-10-04**, run one file at a time; see §6.3 for each file) + `tests/fake-dom.ts`
(a fake DOM just sufficient to run the logic). It is **not among these 599** (that is the count for `cargo test`), nor is it
"the frontend has a test framework now"—`package.json` **still has no** test framework and no test scripts,
the way to run it is the two commands `npx esbuild` + `node` (**§6.3**).

> ⚠️ Counts are recorded only in this document (Rust 690 / frontend 1744). Wherever else test counts are mentioned, always write "see `docs/06`".
> Verification: `podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test --lib`.

### 6.1 Item by item

**`settings::tests` (10) — how the four appearance axes are persisted, plus the physics defaults, plus "none of the seven pages may be missed", plus backup of corrupt files**

| Test | What it pins down |
|---|---|
| `默认设置能往返序列化` | `Settings` must be identical after save and reload. Also pins that the default value of `content_width` is **760** |
| `文件不存在时回默认而不是报错` | On first launch, having no `settings.toml` is a normal state. ⚠️ This is **a different matter** from "the file exists but cannot be parsed, so an error must be raised"—the latter silently falling back to defaults would make people think their settings were swallowed |
| `设置文件不存在时给默认值且不留备份` | The **second half** of the previous item: when the file does not exist, `settings.toml.bak` must **not** be left behind—nothing was read, so there is nothing to back up |
| `读不懂的设置会先留一份备份` | ⚠️ **Regression lock for BUG-23**: on parse failure, the original file must first be copied to `settings.toml.bak` (**byte-for-byte identical**), and the error message must state where the copy is. Without it, the user's first settings change overwrites the whole thing—"my settings reverted to defaults by themselves, and I can't get them back" |
| `枚举落盘用_kebab_风格` | **The storage format is the interface**: what is stored is `ui_style = "macos"`, not `"Macos"`. Changing the `serde` attribute will break all already-stored settings files |
| ~~`编辑模式也走_kebab_而且默认是所见即所得`~~ | ⚠️ **Deleted on 2026-10-07** (the mode became session state, and `view_mode` retired from `Settings`; see the last paragraph of §5.2 in `docs/03`). The two things it watched no longer exist: the persisted name is no longer an interface; the default value now exists in only one place on the frontend. ⚠️ But **"the `view_mode` left over in old settings files must be ignored" is still watched by someone**—the sample for `老设置文件里没有那七张表时全是默认值` below deliberately keeps `view_mode = "split"` |
| `physics_默认是关的且能往返` | ⚠️ What is pinned is the single fact of **default off** (it redefines `\div` `\Re` `\Im`; see §11.1 of `docs/10`). Getting the default wrong is silent on both sides: an on-by-default would make "users who never touched this switch" encounter formula deformation, and **the macro table itself is on the frontend**, so not a single backend assertion can stop it |
| `七页设置能整份往返` | Change **every item** to a non-default value and then round-trip. ⚠️ A test that changes only one field will miss errors like "some table was never serialized at all"—if one of the seven tables is missed, the symptom is that that page's settings revert to defaults on every restart |
| `标量写在表前面否则_toml_会拒收` | ⚠️⚠️ **The gatekeeper for struct field order**. TOML requires "scalars first, tables after"; if one day the seven tables are moved before `ui_style`, `save()` will raise `values must be emitted before tables` **at the moment of writing to disk**, while `load()` can still read it—that is a defect that only blows up on the save path. Let it blow up here |
| `老设置文件里没有那七张表时全是默认值` | ⚠️⚠️ **The most important item in the whole split**: what the user stored in `~/.config/nota/settings.toml` is the shape from before 2026-09-24 (only those ten top-level keys); when the new version reads it, those ten must be **recognized as-is**, with the seven new tables taking defaults—rather than "parse failure → fall back to defaults → the user's preferences are gone" |

**The seven page files of `settings/` (22) — each page's own persistence rules after the split**

⚠️ This table **gives only case names; item-by-item explanations have not yet been added**. The case names themselves are specific enough; when you need to touch a certain block, just read the source by name.

| File | Count | Cases |
|---|---|---|
| `settings/appearance.rs` | **9** | `缩放默认一百而不是零` · `字号只有一份而这个布尔只是算不算数` · `工具栏默认不显示是故意的` (⚠️ the default is `ToolbarMode::Never`, counterintuitive—the reason is written on that enum) · `工具栏三档在设置文件里是这三个词` (`always` / `hover` / `never`) · `老设置文件里的那个布尔被忽略而不是报错` (the old `show_toolbar = true` does not error and does not guess) · **`主题色默认跟随风格`** · **`主题色原样存取不改写`** · **`主题色写着一个认不出来的值也不许把设置读死`** · **`老设置文件里没有主题色那一格也能读`** (the 4 added in the 2026-09-26 "theme color" batch. ⚠️ All four pin "can be read back / does not crash on read"; they **cannot test** whether this color is actually drawn on the UI—that requires opening a window, see §5.27) |
| `settings/editor.rs` | 3 | `两个缩进不是同一个东西` · `默认换行符是_lf_且落盘是_kebab` · `缺项的_editor_表能补出默认` |
| `settings/export.rs` | 2 | `空串就是自动` · `没有_pandoc_这一项` |
| `settings/files.rs` | 3 | `枚举落盘是_kebab_而且符号类取值不用裸符号` · `默认值符合预期` · `老设置文件里没有_files_表时能补出默认` |
| `settings/general.rs` | 3 | `通用里没有遥测也没有服务器` · `调试模式默认关` · `语言默认跟系统走` |
| `settings/image.rs` | 4 | `插图默认不动磁盘` · `五个插入动作的写法是老设置也认得的那一套` · `老设置文件里没有的项补默认` · `图片设置里不许出现上传与密钥` |
| `settings/markdown.rs` | 5 | `符号类取值落盘用名字而不是裸符号` · `智能标点默认是输入时转换并且能三档往返` · `两个缩进值得分开且默认不同` · `默认值逐项符合预期` · `缺项的_markdown_表能补出默认` |

⚠️ Three of them are **code anchors for the boundary table** (`没有_pandoc_这一项` · `图片设置里不许出现上传与密钥` ·
`通用里没有遥测也没有服务器`): they pin the sentence "Nota does not do this". ⚠️ **Deleting a case is equivalent to handing that
boundary back to the comments**—every "does not do" item in the §11.2 table should have a place like this pinning it.

⚠️ **But the meaning of each of those three sentences must follow the current stance** (one was changed on 2026-09-25): `没有_pandoc_这一项` now
pins **not storing the path** (a stored path would go stale, so it is probed fresh each time), **not** "the word Pandoc must not be mentioned"—since 2026-09-25 the seven formats
really do convert via the system's pandoc, and the "no Pandoc" item in §11.2 of `docs/10` is **narrow**
(no bundling / no downloading / no installing on the user's behalf). This is written in the case's own comments.

**`plugin::manifest::tests` (5) — manifest validation rules**

| Test | What it pins down |
|---|---|
| `好清单能解析出能力` | Normal path; also pins that the **default value** of `entry` is `main.lua` |
| `通道名里的点要换成连字符` | `channel_id("nota.git") == "nota-git"`, `"a_b-c"` left untouched (**do not replace `_` as well**), and the normalized result must contain only `[A-Za-z0-9_-]`. This is the regression lock for BUG-3 |
| `api_版本不符要拒载` | `api = 99` must yield `PluginApiMismatch { wanted: 99, have: 1 }`. ⚠️ **Exact matching is not `>=`**; the reason is in `docs/11` |
| `entry_不许逃出插件目录` | `entry = "../../evil.lua"` must be rejected. The manifest ships with the plugin; this is the **front door** check |
| `不认识的能力要报错而不是静默忽略` | `capabilities = ["fs.everything"]` must raise an error, and the error must **include that name**. Silently ignoring it turns into "the author thinks they requested it, but actually they did not" |

**`lua::api::tests` (4) — whether the `nota.ui` table gets installed (regression lock for BUG-8)**

⚠️ These four were added **for one real defect**. `build()` needs a real `AppHandle`, which cannot be constructed,
so per the stance in §4 of `AGENTS.md`, the criterion was extracted into a pure function `装_ui吗()`, and that is what is pinned.

| Test | What it pins down |
|---|---|
| `每一条_ui_能力都能单独装出_nota_ui` | **Regression lock for BUG-8**: iterate over `UI能力`; requesting each one individually must be able to install `nota.ui`. The criterion once missed `ui.menu`, so a plugin requesting only it got `nil`, and `register_menu` directly `attempt to index a nil value` |
| `没申请_ui_能力就不装_nota_ui` | The reverse: requesting no `ui.*` at all means `nil`—"install tables by capability, do not install empty shells" must not be relaxed |
| `ui_能力清单要和_ui_rs_对得上` | ⚠️ **The two criteria multiply**: in `ui.rs` each function checks once "is it in the table", and in `api/mod.rs` it checks once "is the table itself present". This test uses `include_str!("ui.rs")` to count the occurrences of `manifest.has(Capability::Ui…)` in `ui.rs` and compares against the length of the `UI能力` array—**whoever adds a fourth `ui.*` criterion will go red**, and the red message will point out where to add it |
| `能力的_serde_名字与_parse_说同一套话` | `#[serde(rename)]` and `Capability::parse()` are **two separately written** sets of names; if one is changed and the other is not, the plugin manifest will "write in fine, read out nothing". This test round-trips each of the three `ui.*` capabilities |

**`lua::tests` (5) — what exactly is in the sandbox (regression lock for BUG-10) + whether the built-in plugins compile**

⚠️ The first four were added **for one real defect**, and it is the **most severe** one of this round: the first gate used to be fake.
So here there are cases for the "result", cases for the "input", and one case that **specifically records an mlua fact**.
The fifth was added in the plugin-landing round; it pins **Nota's own artifacts**, see below.

| Test | What it pins down |
|---|---|
| `沙箱里不该有的全局一个都不能有` | **Regression lock for BUG-10**: iterate over `必须为空的全局` (`io`/`os`/`package`/`require`/`dofile`/`loadfile`/`debug`); each must be `nil`. **Whoever switches `硬化的_lua()` back to `Lua::new()` makes this go red immediately** |
| `mlua_的_default_safe_含_io_和_os` | ⚠️ **This is a "fact record", not a "requirement"**: it asserts that `io`/`os`/`package`/`require` **really do exist** in `Lua::new()`, and only `debug` does not. If one day mlua tightens its defaults it will go red—**do not rush to delete it when it goes red**; that means the premise in the section at the top of this document is gone, and `硬化的_lua()` must be re-judged |
| `白名单里不许有_io_os_package_debug` | Pins the **input**: `插件标准库()` does not contain those four, but does contain `coroutine`/`table`/`string`/`math` (the latter to prevent them from being deleted along with the others some day). A wrong result could be the whitelist being too broad, or the base library dragging them in—**both places can go wrong, so both are pinned** |
| `插件跑不了_os_execute` | **The end-to-end bit**: running `os.execute("touch …")` inside the hardened `Lua` must report "`os` is `nil`", and **afterwards confirm the file was not created**. Asserting only `is_nil()` would suffice, but this is closer to what a plugin author actually does, and the error is easier to understand when it fails |
| `内置插件都能被_lua_编译` | ⚠️ **Pins "Nota's own artifacts"**: the Lua in `plugins/` **is compiled only at the moment the app starts**; unit tests have never touched them. So a single wrong letter there costs "the user opens the app and finds the plugin gone", with nothing red visible before commit. ⚠️ It also turns a Lua language fact into an assertion: **identifiers cannot be written in Chinese** (`local 键 = 1` is a **syntax error**, not "runs but cannot be fetched"; Chinese in comments and strings is unaffected). This case spells that out on Lua's behalf—what Lua itself reports is `'<name>' expected near '<\233>'`, and seeing that it is hard to think "a Chinese variable name was used here" |

> 📌 **Why it is worth adding four cases for one bug** (the first four are for BUG-10; the fifth was added separately in the plugin round):
> The shape of this hole is "**trusted a library's safety label**",
> and this kind of error **is caught neither by the compiler nor by other cases**—`Lua::new()` compiles, runs,
> and the plugin behavior looks normal. The only line of defense is someone explicitly writing down "`io` must not exist" and making it executable.
> The `mlua_的_default_safe_含_io_和_os` item looks especially perverse (it asserts a **bad** fact),
> but that is exactly its value: **turning "a library's safe does not mean safe" into an assertion that goes red.**
>
> 📌 **`内置插件都能被_lua_编译` belongs to the same category**: `plugins/` are two
> real Lua files, and in their lifecycle **there is no compile phase**—checking happens only at the moment the app starts.
> So this case gives them a "compile phase".

**`lua::api::fs::tests` (5) — workspace fence (the earliest security boundary in this repo)**

| Test | What it pins down |
|---|---|
| `普通相对路径能过` | Basic path resolution |
| `点开头的清除掉但不越界` | `./子目录/./a.md` normalizes to `子目录/a.md` |
| `绝对路径直接拒` | `/etc/passwd` is always rejected—allowing it would be equivalent to allowing writes to `/etc` |
| `用点点爬出去要拒` | ⚠️ **The main point of the fence**: what is rejected is "writing a file that **does not yet exist**", a path that cannot go through `canonicalize`. It also pins that "looping around inside is legal" (`子目录/../里面.md` must pass)—**the cost of a fence false positive is a plugin failing on a legitimate path** |
| `符号链接指向外面要拒` | Create a symlink pointing outside the workspace and try again. If a symlink cannot be created (platform does not support it), skip this.

**`lua::api::git::tests` (6) — Two fences + working directory adjudication**

| Test | What it pins down |
|---|---|
| `重定向目标目录的参数要拒` | `-C` must be rejected. Locking only the cwd is not enough; `git -C /elsewhere` bypasses it in one sentence |
| `等号写法的重定向同样要拒` | `--git-dir=/x` / `--work-tree=/x` must also be rejected (the `split_once('=')` half) |
| `普通参数不该被围栏误伤` | `git status --porcelain=v1` must not be blocked. ⚠️ It does not matter if `git` itself fails here; **this one only confirms the fence did not block it** |
| `开了工作区就用工作区` | The workspace takes precedence over the document's directory |
| `没工作区就退到文档所在目录` | Fallback |
| `两个都没有是环境不具备不是插件坏` | ⚠️ **The scene of BUG-2**. This used to throw, and the git plugin's `on_load()` ending flushes status once — so "the user has not opened a folder yet" was displayed as "this plugin failed to load". It must be a **function value** (the string `Err`), folded by the caller into a result table of `code != 0` |

**`lua::api::ui::tests` (18) — Round-trip of panel/menu items + round-trip of panel content (regression lock for BUG-13)**

The first six were added **for one real defect**: the root cause is that **the write side and the read side each do their own thing**
(`register_panel` writes into the registry, `plugin::读面板` reads it out),
so these deliberately **involve both ends** — testing only one end can never catch it.

The latter twelve are the same story for the **panel content** (`render`) half: `register_panel` stores
`render` into the registry, and `面板内容()` calls it on the spot, strips it to JSON, and hands it to the frontend.
⚠️ These also **deliberately involve both ends**: testing only one end cannot catch "`render` was lost when storing it".

| Test | What it pins down |
|---|---|
| `通知层级归一化` | `warn`/`warning` → `warn`, `error`/`success` as-is, **anything unrecognized is always `info`**. ⚠️ A plugin's typo should not turn into an error — that would make people read a stack trace over an inconsequential notification level |
| `注册的面板读得回来` | **Regression lock for BUG-13**: registering a panel must read back as-is, and when `location` is not written it **defaults to the right-side plugin bar** (the `sidebar` value comes from the era when the plugin bar still hung on the left column) |
| `面板不写_title_就拿_id_顶上` | `title` is optional, but reading it back must not be an empty string — fall back to `id` |
| `面板重名要报错` | Registering the same id twice must report "duplicate panel registration", ⚠️ and **must not leave an incomplete registration** (after the error, reading back still yields one) |
| `没声明过就读回空表` | For a plugin that has not requested the capability, the key does not exist in the registry at all — **read back an empty table, not an error**. An error would make "a plugin that is installed but has no panel" look broken |
| `注册的菜单项读得回来` | The same path for menu items: when `menu` is not written it defaults under `plugins`; also pin down that `accelerator` and `prompt` **are absent when not written** (not empty shells) |
| `菜单项的_prompt_读得回来` | This is exactly what "Commit…" wants: clicking it first pops up a dialog asking for the commit message, and only after answering does it run the command. ⚠️ Go through real Lua source (`lua.load(...)`) and **not** hand-built `mlua::Table` — plugin authors write source, and the two paths differ by Lua's own table construction. Also pin down that `secret` defaults to `false`, and `hint` when not written is an empty string (not a panic) |
| `没有_arg_的_prompt_当没写` | A `prompt` without `arg` (the user-entered value has nowhere to go) **is treated as not written**: the value cannot be sent out, and the dialog is meaningless. ⚠️ This is different from "the user pressed cancel"; see `docs/04` §2.6d on the frontend side |
| `面板渲染出来的内容读得回来` | **Regression lock for the content half**: the three node types `heading`/`list`/`buttons` read back as-is, with fields like `badge` and `command` all present |
| `每次读都重新跑一遍_render` | ⚠️ **This pins down that "content is freshly run every time"**: reading three times in a row must yield "1st time", "2nd time", "3rd time". Panel content is not a snapshot — git's change list must ask git every time. If it were made to "run once at registration and store it", the UI would forever show the changes from the moment the app started, and **it would look correct** |
| `渲染抛错时报的是插件自己的错` | `error("磁盘满了")` in `render` → **one plain-language sentence**, not a bare Lua stack: the error must contain both the plugin's own sentence and the "render failed" location |
| `没有_render_的面板如实说没有` | A panel registered but with no `render` written → report "no `render` provided", not an empty content |
| `没有的面板要报出来而不是给空` | The id was never declared at all → report "no panel declared". ⚠️ This is a **different disease** from the previous one, and the messages must differ too, otherwise the plugin author cannot tell whether they "forgot to write render" or "misspelled the panel name" |
| `render_不是函数当场就报` | `render` written as a table → **report at registration time**, do not defer until the user opens the panel. Deferring puts the error location (a frontend render failure) far from the cause (`render` written as a table in the plugin) |
| `超长文本截断且不劈开汉字` | Truncate to `面板文本上限` by **character**, and a CJK character must not be split in half; leave a `…` at the truncation point as a marker |
| `过不了_json_的值变成_null` | Values that cannot pass through JSON, such as functions and userdata, **are replaced with `null` rather than turned into fake strings** (the `"[function]"` kind); other fields in the same table are unaffected. ⚠️ Key names must be ASCII only — Lua identifiers do not contain CJK characters, and `回调 = …` is a **syntax error**, not "runs but cannot be fetched" |
| `自引用的表不会打穿栈` | A self-referencing table stops at `面板层数上限`, ending as `null` — not a stack overflow. ⚠️ This is not to defend against malicious input, but against caller negligence |
| `一层的项数有上限` | An array exceeding `面板节点上限` is truncated. **This too is not to defend against malicious input, but against caller negligence**: a plugin that lays an entire directory tree into a panel will freeze the frontend |

**`lua::api::http::tests` (9) — Only plugins can send requests, so the fence must be here**

⚠️ Of these nine, **the first four are security cases**, not format cases. `nota.http` is the second
real security boundary in this repo (the first is `lua::api::fs`), and its shape is especially easy to get backwards:
"looks like loopback, actually external network".

| Test | What it pins down |
|---|---|
| `只放行_https_和回环的_http` | ⚠️ **This is the one that most belongs in this entire module**: plaintext http would send the plugin's API key and document content together over a bare link; the only exception is local loopback (a hole left for services like Ollama / LM Studio running on one's own machine, where traffic never leaves the machine). Allow `https://…`, `http://127.0.0.1`, `http://localhost`, `http://[::1]`; block external `http://`, LAN `192.168.x`, `0.0.0.0`, `ftp://`, `file://`, and **those without a scheme header** |
| `取主机要能拆出端口和_userinfo` | `example.com:8443` → `example.com`, `user:pw@example.com` → `example.com`, `[::1]:8080` → `::1`, hostname lowercased. ⚠️ One of these is a security case: the host of `127.0.0.1@evil.com` is **`evil.com`**, not `127.0.0.1` — judging it backwards opens a "looks like loopback, actually external network" hole |
| `主机名骗不过回环判定` | `127.0.0.1.evil.com`, `localhost.evil.com`, `notlocalhost` are not local. ⚠️ The criterion is **the entire hostname equals**, not "contains" |
| `方法只有那六个` | `GET`/`POST`/`PUT`/`PATCH`/`DELETE`/`HEAD` are in it, `CONNECT`/`TRACE` are not |
| `超时截到上限` | Not written → default 30 s; written 5 s → 5 s; written 600 s → **clamped to `最长超时` (180 s) rather than an error** (a plugin writing a large number means "may be slow"); written 0 → error (0 is a meaningless timeout) |
| `两种写法都归一化` | `get("url")` and `get{url=…}` normalize to the same table; the method is **written into that table in place** (so the plugin's own copy changes too); ⚠️ the plugin's own `method` **is not overwritten**; an unrecognized type (an integer was given) must error, not silently be sent as `GET` |
| `认得插件自己写的_content_type` | If the plugin wrote its own `content-type`, it must be recognized — otherwise the body step adds a **second** content-type header (`Request::builder().header()` **appends** rather than replaces), and this is exactly the bug actually hit in this module. Different casing counts as the same header (HTTP header names are case-insensitive) |
| `响应是_json就拆好放进去` | If the response body is JSON, parse it and put it in the `json` key — AI plugins rely on it to read `choices[1].message.content`. ⚠️ This also pins down **1-based indexing**: with 0-based indexing the first array element would be silently dropped, and the plugin would see "the model gave no answer" |
| `不是_json就没有_json这个键` | HTML error pages, empty bodies, etc. → **no `json` key**, `code` and `text` as before. This is where the "don't treat parse failure as an error" comment lands — 4xx/5xx response bodies must reach the plugin |

**`lua::api::settings::tests` (7) — How a plugin's own settings get persisted to disk**

⚠️ These cases use **real files**, no mocks. The entire value of this section is "still there after closing and reopening the app",
and an in-memory table would of course pass all in-memory cases.

| Test | What it pins down |
|---|---|
| `写下去的值读得回来` | Basic round-trip: strings and integers written must read back as-is from disk |
| `文件头那段注释不影响读` | The file header is a comment Nota inserts itself — **it must not affect reading back**. This sounds obvious, but it is exactly the boundary of "inserting something of one's own into the TOML" |
| `设置文件是_0600` | ⚠️ The file will contain plaintext secrets, so permissions must be `0600`, **and still `0600` after overwriting**. ⚠️ `#[cfg(unix)]`, does not run on Windows |
| `坏文件当空的用而不是报错` | A hand-corrupted setting should manifest as "fall back to defaults", **not make the plugin fail to load**. ⚠️ This is handled the same as "file does not exist", but is **a different matter** from "file exists but cannot be parsed, must error" in `settings/mod.rs` — see §6.1 item 1 of this document |
| `键里不许有点和怪字符` | Keys accept only ASCII words and contain no dots. ⚠️ Because in TOML `a.b = 1` **is equivalent to** `a = { b = 1 }` — a key with a dot will be written but cannot be read back. Empty keys and non-ASCII keys (`模型`) must both error |
| `只收三种标量` | `nil` = delete this key; `bool`/`integer`/`number`/`string` are accepted; tables must error with "only supports" in the message. ⚠️ If composite values were accepted, the plugin's settings file would grow into something it does not even recognize itself |
| `手改出来的复合值读回来是文本不是_nil` | Arrays/tables hand-edited by the user: **reading back must not become `nil`**. The consequence of becoming `nil` is that the plugin thinks "this key was never set", so it writes back the default and overwrites what the user wrote — **a silent data loss that looks like the plugin itself went wrong** |

**`lua::api::diff::tests` (13) — AI change blocks: the only place that can corrupt user documents**

⚠️ **Why these are worth pinning with Rust unit tests** (rather than writing them in the plugin): parsing and applying change blocks
**directly rewrites the user's document**, and it acts only after "finding those lines verbatim" — one wrong step means "the document got corrupted,
and the user only finds out after pressing Ctrl+Z". Written in Lua, one would first have to build a host environment to test it; written as pure Rust functions,
a single `#[test]` suffices. See `docs/13` §12.2 for the reason for the move.

| Test | What it pins down |
|---|---|
| `一段普通文本加末尾一块改动` | Basic shape: body and change blocks are separated, `-`/`+` each go to their place |
| `对不上就整体放弃并说清原因` | ⚠️ **The most important one**: when the `-` lines cannot be found in the document, **return `Err` rather than applying half**. This is the regression lock for the "failure = did nothing" convention |
| `不连续的行不算数` | The lines to delete must be **contiguous** in the document. If not contiguous, treat as not found — **no "skipping around to find"**, which would splice two unrelated passages together |
| `只有加号就追加到文末` | Pure append (relied on by continuation-type presets). ⚠️ With only `+` lines there is **no anchor**, so the behavior can only be defined as "append to the end" |
| `两块改动按顺序各改各的` | Multiple fences = multiple changes, applied one by one |
| `顺序写反了也还能用` | When the model writes the two change blocks in reversed order, they **still apply** (found by position, no order dependency) |
| `坏行只数出来不当改动` | Lines that are neither `-` nor `+`: **count them and show the user**, but **do not treat them as changes** (this is the "N lines… ignored" line on the panel) |
| `没有围栏就是普通文本` | When the answer has no change blocks, `hunks` is an **empty table, not `nil`** — the caller need not branch |
| `少写收尾围栏也认` | The model often forgets the closing fence; accept it |
| `空改动块当没写` | An empty fenced block does not count as a change (otherwise a "nothing changed" pending change would appear, and clicking it would have no effect for the user) |
| `crlf_文档也能改且不改风格` | ⚠️ A CRLF document **remains CRLF** after editing. The style is not changed because: switching the line ending would turn the entire file's diff red, and the next thing the user sees is "the whole file was changed" |
| `纯删除和删末尾行` | A `-` line with no corresponding `+` line = deletion; the boundary case of deleting through to the end of the file |
| `删空行` | A blank line is also "a whole line" and must still match character for character |

**`paths::tests` (2) — How a plugin id becomes a filename (security cases)**

⚠️ These two are **security cases, not format cases**: the input to `plugin_settings_file` comes from the plugin manifest,
and the manifest is **a file that the plugin itself ships**. Once it is left unguarded, `nota.settings.set` becomes an arbitrary-path write.

| Test | What it pins down |
|---|---|
| `插件id里的路径分隔符出不了文件名` | After normalization, nine malicious ids (`nota/../../etc/passwd`, `../../x`, `a\b`, `\0`, `..`, `...`, empty string…) **contain no separator**, **are not an empty name**, and **are not a name made purely of dots**. ⚠️ The criterion can only pin these three **outcomes**; it cannot pin "whether it contains `..`" — because `nota/../../etc/passwd` is normalized to `nota_.._.._etc_passwd`, which **contains** `..` but those two dots are now just ordinary characters. The only shapes that cause trouble are "contains a separator" and "the whole name is dots" |
| `正常的插件id原样保留` | `nota.ai` and `nota_git-2` must not change by a single character — a change would make existing users' settings files unfindable |

**`document::tests` (15) — Title derivation + the three rules of the document table**

| Test | What it pins down |
|---|---|
| `标题优先取_front_matter` | `title` in the front matter overrides the body's level-one heading |
| `没有_front_matter_时取第一个标题` | The first heading of any level (`##` counts too); **trailing `##` must be stripped** |
| `代码块里的井号不算标题` | `# 注释` inside a fenced code block must not be treated as a heading |
| `井号后没空格严格模式不算标题` | ⚠️ Under strict mode (`strict = true`), `#标签` is **not** a heading. This is the one changed on 2026-09-24 (originally named `井号后没空格不是标题`, when there was only one rule): **the same text must yield different conclusions under the two modes**, and this pins the strict half (falls back to "Untitled 7") |
| `井号后有空格两种模式都算标题` | ⚠️ **The intersection of the two rules**: `# 标签` is a heading under **both** lenient and strict. If anyone loosens the lenient regex to "a hash followed by optional whitespace counts as a heading", or moves the strict criterion into lenient, this goes red |
| `切换严格模式会重算标题` | **A BUG-class lock**: after `set_strict_markdown()`, the derived title in the document table must **change accordingly** (the tab title is computed by the backend under the current rule). ⚠️ It watches for the "forgot to recompute" error — the on-screen symptom is "changed it in settings, but the tab still shows the old title", with no error reported |
| `建仓时就把标题口径定下来` | ⚠️ **The regression lock for the real defect of 2026-09-24**: in a repo created by `DocumentStore::new(STRICT)`, `#标签` is not a heading, while in one created by `new(LAX)` it is. It pins that **the constructor parameter really lands on `derive_title`** — previously, at startup the setting never reached the document repo (the constructor that would pass it was never called), and this is exactly where it leaked through |
| `取不到就回退到文件名或未命名` | Filename (without `.md`) → if none, then `未命名 {id}`, two tiers |
| `同步相同内容不动_revision` | ⚠️ **If the content hasn't changed, do not bump `revision`**. The frontend pushes with a 300ms debounce; bumping every time would make "did it change" meaningless |
| `同一路径只打开一份` | Repeatedly calling `open` on the same path must return **the same id**; two tabs must not be opened |
| `存盘后_dirty_归零且另外存能改路径` | Saving pins three things together: `dirty` resets to zero, the content really lands on disk, and "Save As" must change `path` |
| `没路径又没另存要报错` | Calling `save(None)` directly on a newly created untitled document must error out; it must not guess a path on its own |
| `未命名序号不会被打字抹掉` | **The regression lock for BUG-9**: create two untitled documents, with sequence numbers 0 and 1; after typing in the first one (which hits the `sync` title-recompute path), **the sequence number is still 0**. ⚠️ It pins that "the sequence number is fixed the moment the document is created" — if anyone changes it to "ask the counter every time the title is recomputed", the first document's name would change by itself after the user types the first character, and this goes red |
| `装载时的规范化不算用户改动` | **The regression lock for BUG-12**: after `settle`, `dirty` must be `false` and `revision` must not increase. ⚠️ The first version of this **went red**: the first version's `settle` returned early at `text == doc.text`, but in the real flow the editor's normalization **had already gone through `sync` and pushed the text up**, so by the time it reached `settle` the two were already equal, it returned early, and the dirty flag was never cleared. **The early-return line must not be added back** |
| `未命名文档空的不脏` | When a newly created document has not a single character, `dirty` is `false`. ⚠️ Only together with the item above is the rule complete: **`dirty` is "compared against the last claimed clean text", not "a sync happened"** |

**`commands::workspace::tests` (4) — The shape of the file tree**

| Test | What it pins down |
|---|---|
| `认领的_markdown_后缀` | `.md` / `.MD` (**case must be respected**) / `.markdown` count; `.rs` / `.pd` do not. ⚠️ This suffix table must match `docs/03`; **`App.tsx`'s open-dialog filter was once missing a `.mdx`** (backlog item 28, fixed 2026-09-22 — both places were patched) |
| `文件树只列_markdown_并且目录在前` | Sort rule: directories first, by name (**case-insensitive**), skipping dot-prefixed (`.git`) and non-md (`b.png`) |
| `depth_为_1_时不给子节点` | At `depth=1`, `children` is `None` (**not an empty array**); only `depth=2` recurses one level |
| `目录读不动时报错而不是给空数组` | ⚠️ **The regression lock for BUG-24**: an unreadable directory must return `Err`, and the error must be that human-readable message (`读文件失败`). **Swallowing it into an empty array is BUG-24** — on screen it looks like "this folder is empty". The case picks **a nonexistent directory** rather than changing permissions: permission bits don't stop root, so that would make this flaky |

**`commands::export::tests` (5) — The rules for where exports land on disk**

⚠️ This group **does not touch HTML** (HTML is generated by the frontend, see `docs/05` §4.5) — it governs
the two things: **the landing location** and **transparency**.

| Test | What it pins down |
|---|---|
| `打印落点跟着文档目录走` | Has a document path → lands as `.nota-print.html` in **the document's own directory**. ⚠️ This is deliberate: in the body, `![](./img.png)` is a relative path, and switching directories would lose all the images |
| `没有文档路径就落到系统临时目录` | An unsaved new document has no "own directory", so it can only land in the temp directory (filename prefix `nota-print-`) |
| `标题里的分隔符会被换掉而不是拼出子目录` | `/`, `\`, `:`, etc. are all replaced with `-`: otherwise `title = "a/b"` would **conjure subdirectories out of thin air** in the user's directory |
| `标题洗成空串或只剩横杠时不留下无信息也不留下隐藏文件` | ⚠️ This one once fixed a real bug: `清文件名("/")` yielded `-` instead of an empty string, thus creating a file **with a dot in its name and no information at all**. The criterion is that "empty string **or** all hyphens" both count as no information → use "Untitled" |
| `写出去的字节与给进来的一模一样` | `nota_export_write` is a **transparency-only** interface: it does not add `\n`, does not change the encoding, and does not add a BOM. ⚠️ Same origin as the strict-mode rule (user, 2026-09-23: "if it's off, saving must not auto-fix") |

**`cli::tests` (4) — How to pick out that path in `nota 笔记.md`**

⚠️ This group is the criterion for a **pure function** (`首个要打开的文件`): **it does not check existence and does not read files** —
whether what is picked out can be read is the business of the open-document path. ⚠️ Only the **first** non-option argument is recognized.

| Test | What it pins down |
|---|---|
| `只有程序自己时没有要打开的文件` | Only `argv[0]`, or no arguments at all → `None` (this is what happens when launching by double-clicking the icon) |
| `第一个非选项参数就是要打开的文件` | The first argument without a leading dash (`-` / `--`) is it |
| `选项被跳过而它后面那个路径仍然算数` | ⚠️ **Seeing an option must not make it give up**: `a.md` in `nota --verbose -x a.md` still counts; and giving only options (`nota --verbose`) is still `None` |
| `不判存在性也不读文件` | ⚠️ A path that **does not exist is still picked out** (`/绝对不存在/的/文件.md` → `Some`) — existence is not judged at this layer; an empty string does not count as a path |

**`error::tests` (2) — The sentence that `NotaError` puts in front of the user**

| Test | What it pins down |
|---|---|
| `io_错误翻成中文` | Each of the four `ErrorKind` is translated into one Chinese sentence (`路径不存在` / `没有权限` / `内容不是合法的 UTF-8 文本` / `那是一个文件夹，不是文件`). ⚠️ What is pinned is not "a pretty translation" but that **the sentence the user sees is in Chinese** — the symptom of **BUG-25** is exactly "(Chinese path) failed: stream did not contain valid UTF-8" |
| `没见过的_io_错误保留原文` | An unseen `kind` is **kept as-is**: that English sentence is a troubleshooting clue, and replacing it all with "failed to read file" would be throwing it away. Conversely this also pins: after translation, **the original English must not be exposed again**, and the path must be in the message |

**`native_menu::tests` (6) — The keybinding table for the native menu fallback**

⚠️ This group watches **the only "transcribed table" in the whole repo**: `to_native_accel` translates the
`Ctrl+…` notation in `commands.ts` into the `CmdOrCtrl+…` that muda recognizes. A wrong translation **does not error**; that item simply does nothing when pressed —
and "does nothing when pressed" is exactly the hardest-to-find kind of failure in this repo, so it is tested in detail here.

| Test | What it pins down |
|---|---|
| `全部键位都转得出来` | Checks that **hand-copied** 50-entry table item by item. ⚠️ The two arrow entries are exceptions: `commands.ts` writes the glyphs `↑`/`↓`, and **muda does not recognize glyphs**, so they must be translated to `Up`/`Down` |
| `手抄的表和_commands_ts_一样多` | Only guards against the one kind of drift: "the keybindings grew but the table didn't follow". ⚠️ **It cannot catch "both forgotten together"** — when three edit modes were added on 2026-09-23, the count went 48→50 while the test was still green (the 48 entries in the table were self-consistent, and the assertion was just constant-vs-constant). To really sync, go back to `grep -c "accel:" src/ui/commands.ts` |
| `ctrl_转成_cmdorctrl_而不是真的_control` | ⚠️ Copying `"Ctrl+S"` verbatim for macOS would draw ⌘S on the menu while actually binding to **the real Control key**. The assertion must be **fully equal** — a previously written `!contains("Ctrl+")` also errored on a **correct** implementation (`CmdOrCtrl+S` already contains that substring), which only misleads people |
| `拿不准的一律不放行` | If it can't be recognized, give `None` (this one has no shortcut), **not** a guessed string; multi-byte key names (`Ctrl+€`) must not panic |
| `灰掉的项不带快捷键` | ⚠️ **This is functional, not a style preference**: on macOS, disabled menu items still consume their own keybindings, and a greyed-out ⌘C would break copy-paste |
| `分隔线不看别的字段` | Items with `sep: true` do not consume `label`; and `enabled`'s **default value must be `true`** — otherwise the whole menu is greyed out |

**`themes::tests` (6) — Document theme discovery, fencing, and "must not touch the shell"**

⚠️ This group was swapped once on 2026-09-23 (the previous version was written for external-editor theme compatibility and is void).
**The most important one is `内置主题不碰界面变量`**; it is not an ordinary case but **a machine criterion for a design constraint**.

| Test | What it pins down |
|---|---|
| `内置主题的_id_与文件名一一对应` | The `id` in the `BUILTIN` table can really be found as a same-named file under `src/styles/themes/` (⚠️ if the name is misspelled, or the CSS file is renamed, this goes red first) |
| ⚠️⚠️ `内置主题不碰界面变量` | Scans each built-in CSS one by one; `--ui-font-size` / `--font-ui` / `--sidebar-width` / `--dock-width` / `--toolbar-height` / `--statusbar-height` / `--zen-peek` / `--shadow` / `--nota-bridge` **must not appear**. **It is the machine criterion for the line "document themes cannot touch the shell"** — without it, if someone adds a UI variable to a theme someday, nobody would notice |
| `内置主题都带自己的一套代码高亮` | Each one must have `--code-*`. ⚠️ The code-block background is chosen by the theme; missing it means "dark background with dark text" |
| `拒绝形状不对的_id` | `check_id()` blocks `../x`, `a/b`, empty strings, overlong strings, and Chinese — **this is the only fence for document themes**, and the path is built from it |
| `取一份不存在的主题要报错而不是给空串` | ⚠️ Silently degrading to "bare HTML with no styling" is the worst outcome here; the user has no idea they deleted the file themselves |
| `目录不存在时清单只剩内置的` | ⚠️ **"The user directory is empty" is not an error** — a machine that has never installed any theme is exactly this case, and it still returns those six entries |

**`proc::tests` (9) — The three small matters of launching external processes**

⚠️ This group was **split out** on 2026-09-25 from the test case table in `slidev.rs` (along with the file `proc.rs`):
`杀的是进程组而不是那个壳` from the original table now lives here, and its name has been changed to `给的是整个进程组`.
Except for the last one, all of them **actually launch processes** (with `printf` / `sleep` as fixtures), with no mocks—the entire risk of this layer
lies in "how a real program reacts on a real system."

| Test | What it pins down |
|---|---|
| `拆命令按空白分词` | ⚠️ **Splits only on whitespace, does not recognize quotes**, and **probing and actually launching the process share this one splitting method**—if the two sides differ, the panel will vouch for a command that cannot run at all. An empty command returns `None` (not "run an empty program") |
| `给的是整个进程组` | ⚠️ The process chain is three levels deep (`sh` → `npm exec` → `node`); killing only the child leaves node still occupying the port. The **minus sign** in `kill -TERM -<pid>` is the key |
| `环境变量优先于默认值` | The debug knob (`NOTA_*_CMD`) takes priority, then the default value. ⚠️ Only verifies the half "gives the default when unset"—environment variables are process-level, and the other half is overridden by each caller itself |
| `跑到程序自己的输出` | The basic shape of the `Done { ok, stdout, stderr }` tier |
| `找不到程序是单独一档` | "It's not in PATH" must be kept separate from "it ran but failed": the former should guide the user to install it, the latter should surface the program's own output |
| `退出码非零时把输出留下来` | On failure, **what the user needs to see is what that program itself said**, not a line saying "it failed" |
| `挂住的命令会超时而不是一直等` | After a timeout, **kill the entire process group** (otherwise that panel in the UI keeps spinning). ⚠️ `Child::wait` has no time limit, so in `RunOpts` the timeout is mandatory |
| `标准输入喂得进去` | The body goes through standard input (the pandoc path relies on this), and after feeding it must be **explicitly closed**—programs that "start work only after reading stdin to the end" need to see EOF |
| `文件正被别人写着时等一下再起` | ⚠️ **The one newly added in this batch**: hold a writable fd yourself without releasing it, and have another thread release it after a while, making "`ETXTBSY` is temporary" a deterministic state. Short-circuit the retry line, and it truthfully reports `Text file busy (os error 26)` (see §3.9) |

**`devserver::tests` (12) — The mechanics of the dev server (pick a port / write the entry / probe liveness / tear down)**

⚠️ This group **does not touch real Slidev** (the first time it would download hundreds of MB), and **does not launch a GUI**:
it tests only "the few things that can be done locally." The end-to-end chain (launch process → probe liveness → **hand off to
`frame`** in the plugin panel → sync → tear down) is verified with a stand-in in §5.7.
📌 2026-09-25: `slidev.rs` (10 cases) and `slidev_probe.rs` (10 cases) were **merged into this one file**,
and the family "split the command line / kill the process group / run once with a timeout" moved to `proc::tests` (the previous table, 9 cases),
so this group is **12 cases**—⚠️ **not** the old two tables (10 + 10) stitched together:
at merge time it was recounted by "how many things are actually left on the host side," and most of the criteria in the probing family have already moved into the plugin.
⚠️ The probing family (has/hasn't `node_modules/@slidev/theme-*`, whether `--version` is recognized)
now keeps only the most core one, `标记目录要往上找`—**the criteria themselves moved into the plugin**
(`describe_probe` of `plugins/slidev/main.lua`); the `Probe` returned by the host
**contains not a single human-readable sentence**, so "which sentence should say what" is no longer tested here.

| Test | What it pins down |
|---|---|
| `挑出来的端口两套栈都能绑` | The port obtained by `pick_port()` must be free on both v4/v6. ⚠️ Slidev binds only `[::1]`, while other tools may occupy only v4—trying just one stack will pick a port that doesn't work. <br>⚠️ **It has retries (tries 10 ports in a row), which is not redundant**: this test competes for ports with **other things** on the machine. Measured on 2026-09-24—`--test-threads=1` ran 6 times in a row all green; with 4 threads about **3/4 turn red** (the red one is always the v4 line `AddrInUse`); after clearing the then-still-running `nota` + `vite` + `Xvfb`, 6 full parallel runs were all green again. **The mechanism was not figured out**: at the time `ss -ltnp` reported only **the `[::1]` that the test itself had just bound**, and in the same container Python was used to verify that `[::1]:P` and `127.0.0.1:P` do not affect each other (both binding orders succeeded), so "the visible occupier blocked it" doesn't hold up—the remaining explanation is **invisible TIME_WAIT** (`ss -ltnp` lists only listeners; a TIME_WAIT connection still holding a local port can likewise make `bind` report `EADDRINUSE`), but this was not verified. <br>⚠️ **So what this test can pin down is only "on some one occasion both stacks can bind"**: to actually go red, all 10 port attempts must fail, and then the panic will carry the v6/v4 error for every port |
| `入口写在项目根里` | The entry lands in **the document's own directory** (external tools take the entry's parent directory as the project root, so that `![](./img.png)` resolves correctly), the name follows the template in the manifest (`.nota-slidev-7.md`), and the content is **verbatim** the copy just written |
| `项目根写不进去时退回数据目录` | Unsaved / read-only directory → fall back to the data directory (`paths::data_dir()`). ⚠️ **No error is reported**; this is the entire basis for "a newly created empty document can also be previewed" |
| `没声明入口文件时不写文件` | No `entry` in the manifest (`spec(None)`) → **not a single file may be written**, returns `None`. ⚠️ This is not filler: `entry` is **optional**, and without it no file should be conjured out of thin air |
| `入口名字跟着文档走_不会互相覆盖` | The name carries the document id: two documents previewed one after another won't overwrite each other; and it **starts with a dot** (hidden by default in file managers) |
| `启动命令的环境变量旋钮优先` | That variable does not exist in this test process → fall back to the one in the manifest (`npx @slidev/cli`). ⚠️ The variable name is **reported by the plugin** (`cmd_env`), not hard-coded by the host |
| `日志环只留最后几行` | Errors must be presentable to a person in full, but **must not grow without bound**: the ring keeps only the last `LOG_TAIL` (30) lines, and **keeps the tail segment** (not the head segment) |
| `标记目录要往上找` | ⚠️ This is the **only** criterion left over from the old `slidev_probe`: a document placed in a **subdirectory** of the project (the most common placement) must still be recognized as `node_modules/@slidev/theme-*`. ⚠️ Node resolves `node_modules` by walking up level by level. ⚠️ The prefix must match **verbatim**: `xx-theme-` does not count |
| `没在跑的时候问什么都是空的` | None of the four empty-state operations reports an error: `status` gives `None`, `log_tail` gives an empty string, `stop` is a no-op |
| `文档变了只刷盯着它的那一场` | When the body changes, the entry must be **rewritten in full** (⚠️ appending would give the external tool an extra set of slides every time the body is edited), and **only the session watching this document** is rewritten—if another document changes, not a single character may be touched. ⚠️ On teardown the entry file must be deleted |
| `命令不存在时报的是人话` | Command does not exist → `Missing`, and `detail` must **name that command**, not drop a `Os { code: 2 }`. ⚠️ **"Must name it" is the host's requirement**: how exactly to phrase it in human language is up to the plugin |
| `收摊之后进程真没了` | What is killed is **the entire process group** (`kill_tree`): after verification, actually confirm the process is gone |

**`lang::tests` (8) — "Which language should this machine use right now"**

⚠️ This family is **pure functions**, not a single process is launched. ⚠️ `lang.rs` is the **sole authority**
(`支持的语言` / `语言名` / `插件兜底` / `应用兜底` / `自动 = "auto"` are all here):
both the frontend `src/i18n/index.ts` and the two Lua copies take their standard from it—**changing this requires reviewing those two places in the same batch**.
⚠️ **The two fallbacks are two concepts** (split apart on 2026-09-26): `插件兜底` is a requirement on plugin authors,
`应用兜底` is the application's own landing point. Both values are `en` today, **but that is a coincidence, not the same constant**—
the two table rows below pin this down.

| Test | What it pins down |
|---|---|
| `归一化` | `zh_CN.UTF-8` → **`zh-CN`**. ⚠️ Environment variables are full of underscores and encoding suffixes, **a direct string comparison will never match**—so this must be pinned down |
| `语言名和语言表一一对应` | `支持的语言` (order = the selector's order) and `语言名` (**self-designation**, endonym) **must not have extra entries on either side**. ⚠️ The symptom of missing one is that the item has no name in the dropdown |
| `两个兜底都必须在支持的语言里` | **Both** fallback constants must actually be in the table (original name `兜底语言必须在支持的语言里`; after splitting into two constants, the name also states "both"). ⚠️ A fallback pointing to a nonexistent language = the user sees a blank |
| `两个兜底是两个概念_今天恰好同值` | ⚠️ **This one's name was changed on the afternoon of 2026-09-26 (original name `两个兜底不是同一个值`), and it must not be deleted wholesale.** It pins down that "the two fallbacks **were not merged into one constant**": `插件兜底` pins `en` (a requirement on plugin authors, explicitly requested by users, cannot be changed), `应用兜底` pins "today it is `en`" and states **why it may change again**—on 2026-09-26 it followed the coverage of the frontend's English table (that day the table covered the entire UI, so it flipped from `zh-CN` back to `en`); 📌 after the original text was translated into English on 2026-09-28, **that dependency is gone** (the English UI is complete by construction). ⚠️ It used to be pinned by `assert_ne!`; once the two had the same value, `assert_ne!` turned red on the spot; **what is red is the value, not the concept**—if you see it red, don't delete the test case; first read the two documentation comments in `lang.rs` |
| `匹配_精确在前_前缀兜底` | Exact first (`zh-CN`); only if that misses, **go coarser only** (`zh-CN` can match `zh`, **not the other way around**). ⚠️ Getting the direction backwards would give `zh`'s plugin copy to `zh-TW`'s users |
| `有效语言_自动跟系统但不认识的落到应用兜底` | When the setting is `auto`, consult the system; if the system's is unrecognized → fall to `应用兜底` (**not** to the first item). ⚠️ The "app" in the name refers to the constant `应用兜底`, **not "application language"** |
| `有效语言_手动选的认不出就落到应用兜底` | A manually selected tag not in the table still falls to `应用兜底`—no error, no blank |
| `读语言文件_只收平的字符串` | `lang/<tag>.toml` **accepts only flat string key-value pairs**: nested tables / arrays / numbers must be rejected. ⚠️ A language pack is "one flat table," not general-purpose TOML |

⚠️ **"The `langs` in the manifest must include `en`" is not in this family**—it is in
`plugin/manifest.rs::from_meta` (the reason given on rejection says "English is a mandatory fallback"),
⚠️ **and currently no test case pins it down** (it is not among the **six** of `manifest.rs`—counted on 2026-09-26). To touch that logic,
add a test case first.

**`lua::api::i18n::tests` (6) — The four criteria of `nota.i18n`**

| Test | What it pins down |
|---|---|
| `不声明langs就不协商也不提示` | `langs` not written in the manifest → this plugin **does not participate in negotiation**, and the panel does not show the line "This plugin does not support your language" |
| `命中的语言用那一份_没命中就用英语并说一句` | App language is in `langs` → use `lang/<tag>.toml`; not in it → use English, and set `ok = false` (the **sole** basis for that notice) |
| `缺文件只退回原文_不把话说过头` | ⚠️ **`ok` only checks whether the manifest has this language**: declaring `zh-CN` while `lang/zh-CN.toml` is absent **does not count as unsupported**—that copy degrades to "all original text," and `ok` is still `true` |
| `表里没有那条键时text给nil` | ⚠️ **A missing key gives `nil`**, not the key name and not an empty string: the plugin is written as `nota.i18n.text(s) or s`, so "one entry missing from the table" only makes that one entry fall back to the original text, and the whole block won't fail to display |
| `没声明langs时lang是nil而app_lang还在` | `nota.i18n.lang` is `nil` (this plugin does not participate), while `app_lang` **always has a value**—the two fields are not asking about the same thing |
| `文件名按规范写法找` | It looks for the **normalized** tag (`zh-CN`), not the one the system gives as-is (`zh_CN.UTF-8`). ⚠️ This and `lang::归一化` are the two ends of the same criterion |

**`lua::api::unified_diff::tests` (10) — "Read a unified diff into two kinds of lines"**

⚠️ Correcting an assumption: this family is **not** "compute a diff from two texts," but **parse** an already-existing
unified diff (git's output). So most of its test cases deal with **the quirks of the format itself**,
not the algorithm. How lines are drawn (red background strikethrough / green background underline) is in `styles/diff.css`, shared by both places
(see `docs/04` §2.3b).

| Test | What it pins down |
|---|---|
| `两个文件各归各的` | When a segment contains multiple `diff --git` blocks, they must be separated; don't mash the changes of two files into one lump |
| `被删掉的一行长得像文件头也不能认成文件头` | ⚠️ The most critical one: when a line in the body **happens to look exactly like** `--- a/x` / `+++ b/x`, it must not be treated as a separator. The criterion is "if it's inside a hunk, it's still body text" |
| `删掉的文件用旧路径` | When the entire file is deleted, `+++ /dev/null`, the path must fall back to the **old** one, otherwise the UI shows `/dev/null` |
| `纯改名用新名字` | Rename only, no content change |
| `路径后面那个制表符要掐掉` | git appends a tab character after the path; if not trimmed cleanly it leaks into the UI |
| `末尾没换行那行不算改动` | The `\ No newline at end of file` marker is not a line of content |
| `二进制和只有模式变化都算认出来了只是没行可画` | ⚠️ **Recognized ≠ there are lines to draw**: binary patches and "only permission bits changed" should both be recognized as "there is a change here", it's just that the line list is empty—**must not be treated as "no change"** |
| `git_的二进制补丁体不当正文` | The large base64 block after `GIT binary patch` must not be drawn as body text |
| `不是_diff_的文本给空表` | A piece of ordinary text → empty table (**not an error**) |
| `没有名字的那块不画` | Blocks whose path cannot be obtained do not get a forced empty title |

**`image::tests` (25) + `commands::image::tests` (4) — the image insertion chain: how addresses are written, where files go**

⚠️ Together these two blocks form the **third-largest test case family in the whole repo** (25 + 4); it's worth explaining **why there are so many**:
What `image.rs` governs is all the things that are "computable, and getting them wrong **doesn't raise an error**"—whether an address is written as
`assets/x.png` or `./assets/x.png`, whether a `-1` is appended when names collide, whether files with identical content are reused,
whether `%20` gets converted to `%2520`. These mistakes **don't crash the app, they just write bytes the user didn't ask for**,
invisible in the UI, and can only be pinned down by test cases.

📌 **Not a single test case in the entire module actually goes online**: the network branch is **injected**
(the `落地(&计划, …, &取网络)` parameter), so the "download" branch in `image/plan.rs` can also be tested offline.

| Test | What it pins down |
|---|---|
| `网络地址只认_http_和_https` | Only looks at the prefix (case-insensitive); `data:` / `file:` / `C:\…` / relative paths **are all treated as local** |
| `转义不碰中文但会收拾空格` | Spaces are converted to `%20`, Chinese characters **are not converted** (converting them would make the address unreadable) |
| `已经编码过的地址不会再被转一遍` | ⚠️ This one is the most valuable: converting `%20` once more turns it into `%2520` (the address becomes unopenable from then on) |
| `网络地址里的问号井号是定界符不能转` | `?` `#` are query string and anchor in **network** addresses, but ordinary characters in **local** paths—the same character gets two different treatments |
| `相对路径会往上退` | The `../` path computed from the document directory to the target |
| `相对路径算不了就给空` | ⚠️ When it can't be computed (different drive letters, etc.), **return empty**, don't hard-code a wrong one |
| `点点斜杠只加在没点开头的前面` | `assets/x.png` → `./assets/x.png`; `../x.png` **is not appended** |
| `五个动作各自的落点` | `.` / `assets/` / `<文档名>.assets/` / the user's one, checking the path one by one |
| `没存盘的文档做不了复制动作` | ⚠️ **Raise an error, don't guess a directory**: a guessed directory (current working directory / home directory) would, the next time the user saves, turn into a pile of images appearing in some place nobody would expect |
| `指定路径空着就报错不猜` | Same as above; an empty string does not silently fall back to some other directory |
| `指定路径相对时按文档目录算` | ⚠️ Do not compute based on the **process's working directory**—that's the app's directory, unrelated to the folder the user is looking at |
| `同内容不重复写` | ⚠️ Same content = it's the same one, reuse the existing copy, **don't pile up a bunch of identical images in the user's folder** |
| `名字里的路径与怪字符会被剔掉` | When `../`, control characters, `:` `*` `?` and the like get mixed into the last segment of the URL, **strip them out without raising an error** ("raising an error to make the user change a URL" is meaningless) |
| `从地址猜名字取末段或摘要` | Use the last segment as the name; for unrecognizable extensions (`/img/12345`), append a `.png` derived from the content digest |
| `默认设置下什么都不动` | When the action is "no special operation" + the rule doesn't apply, **not a single byte is written to disk** |
| `优先相对路径只朝一个方向动` | ⚠️ Only convert when what the user gave is an **absolute** path; if it's already relative, **keep it as-is**—doing the opposite would turn the user's hand-typed `./img/x.png` into an absolute path |
| `复制到_assets_的计划` | The plan itself is already correct (`算计划` is a pure function, can be asserted directly) |
| `开关关掉就不动手` | When `apply_to_local` / `apply_to_remote` are turned off, that rule does not take effect |
| `剪贴板必须落盘` | ⚠️ The clipboard **has no "original location"**, so when the action is "no special operation" it falls back to "copy to ./assets"—**the only place in the whole repo where "the setting says one thing and it does another"**; the UI must specifically mention this |
| `剪贴板的后缀认不出就退回_png` | Any unrecognized extension is treated as `png` (that's a closed set) |
| `复制之后写的是相对路径` | ⚠️ **The copy it makes onto disk itself is always a relative path**, regardless of `prefer_relative`—writing it as absolute is as good as not copying at all |
| `加点点斜杠与转义在复制那一支也生效` | The three syntax preferences apply equally to "the copied copy" |
| `下载走的是注进来的那个取网络` | ⚠️ The download branch is **injected**, so the entire module **has not a single test case that actually goes online** |
| `剪贴板落的盘与同内容复用` | Pasting the same image twice: one address, one file |
| `不落盘时一个字节都不写` | The "do nothing" tier of the end-to-end path |
| `commands/image.rs`: `地址要真的是网络地址` | ⚠️ The command layer **blocks it once more**: `kind: "url"` but the content inside isn't http(s), treat as an error |
| `commands/image.rs`: `空路径不是路径` | An empty-string path raises an error, does not fall through to "empty string relative to the document directory" |
| `commands/image.rs`: `剪贴板的字节要解得开且不是空的` | base64 can't be decoded / decodes to empty → raise an error (**not** write a 0-byte file) |
| `commands/image.rs`: `动作名字与设置里写出去的那一套一致` | ⚠️ The `action` string returned to the frontend must be exactly the same kebab-case set used by `settings/image.rs` when writing to disk—otherwise the sentence the UI recognizes by `action` will never appear |
| `settings/image.rs`: `插图默认不动磁盘` | ⚠️ The default must be `none`: the symptom of a wrong default is "the user never chose copy, yet an assets directory appears in the folder" |
| `settings/image.rs`: `五个插入动作的写法是老设置也认得的那一套` | ⚠️ Settings files from before 2026-09-26 can only contain `none` / `copy-to-assets`; **adding options must not make them unreadable** (unreadable = the entire settings fall back to defaults + a notification bar at startup) |
| `settings/image.rs`: `图片设置里不许出现上传与密钥` | ⚠️ **Renamed and reworded in the second batch on 2026-09-26**: it used to be called `没有上传服务这一项` (upload really wasn't done back then); now **upload is done, but the settings are deliberately placed in a different file** (`~/.config/nota/image-upload.toml`, 0600, holding the token)—so what it blocks is "**moving the group that carries the token into the 0644 `settings.toml`**". ⚠️ This is two sides of the same thing as the second-category line in `docs/10` §11.2; changing one requires changing the other |

### 6.2 What these tests do **not** cover

⚠️ "All passing" does not mean "nothing is wrong anywhere". **Ten** known gaps:

| Gap | Why |
|---|---|
| **Everything related to `HostContext`** | It requires a **real `AppHandle`**, which can't be constructed. So the paths where `nota.document.*` / `nota.ui.*` emit events **have no unit tests**—this is exactly the origin of the line in `AGENTS.md` §4: "**don't write the security boundary inside `HostContext`**": if you write it there, it can't be tested |
| **Plugin loading flow other than `HostContext`** | `PluginHost::discover` / `LuaPlugin::load` both require `HostContext`. So "a plugin can really be loaded" can only be verified by opening a window in §5 (or at least starting Xvfb) |
| **Frontend** | ⚠️ **As of 2026-09-26 this cell has narrowed, but has not disappeared**: the 38 cases in `tests/math-view.test.ts` cover **pure logic** (where the source is, where to write back, what the NodeView does after receiving an event), **not a single React component, editor lifecycle, or CSS is covered**—those three still rely only on `tsc --noEmit` + §5 screenshots **+ the test bench in §5.6**. ⚠️ Among the test bench sessions, **`#math` (rendering each entry of the physics macro table for real) and `#sidebar` / `#sidebar-empty` (folding, that ×, the button in the empty state) are the only places where conclusions can be "asked out"**—what they prove is "the table is derived correctly, the DOM is built correctly", they **cannot prove** that pressing it in a real Tauri window actually responds |
| **The scoping logic of document themes** | `styles/doc-theme.ts::scopeDocThemeCss()` (scoping selectors under `.editor-pane`, rewriting `:root`/`html`/`body` into anchors, `@media` drilling down) **has not a single test**, yet it is the entire implementation of the line "document themes cannot touch the shell". The reason is that the frontend has no test runner. **Today's criterion is indirect**: on the Rust side, `内置主题不碰界面变量` only guarantees that **the CSS of the three built-in themes doesn't write UI variables**; "whether the scoping algorithm itself is correct" still can only be checked by a human looking at the layout (after switching themes, check whether the shell changed and whether the edit area took effect) |
| **The action of "closing a real window"** | ⚠️ **Cannot be verified in a container**: in a bare Xvfb + no window manager environment, closing **any** window makes the app hit `BadDrawable` and directly `abort` (**closing the main window is the same**, verified A/B), and the `Destroyed` callback never gets a chance to run. See the second pitfall in §5.7 for details. ⚠️ As of 2026-09-25 the "preview window" case **no longer exists at all** (preview no longer opens a second window), so this item today refers generically to "the close path of any future real window" |
| **The entire plugin panel chain (including `frame`)** | ⚠️ The **corollary** of the `HostContext` gap: `register_panel` / `nota.ui.review` / `nota.devserver.*` all require `AppHandle`, so "whether the panel can really spread into the edit area", "whether the iframe in `frame` actually loaded", "where the sentence about language mismatch is drawn" **have not a single unit test**. `PanelBody` / `panel-nodes.ts` / `ReviewPane.tsx` are frontend, and the frontend has no test runner (see above). What can be proven today is only half: "the JSON returned by the host is valid and has an upper bound" |
| **That retry in `挑出来的端口两套栈都能绑`** | ⚠️ It was added on 2026-09-24 to **stop occasional reds when running in parallel**: the symptom then was that v4 couldn't bind, and `ss` could only see the test's own v6, **the real mechanism was never figured out** (guessed to be an invisible TIME_WAIT). The retry makes this test no longer responsible for "other things on the machine", at the cost that **it may also mask the one time `pick_port` really breaks**—the only fallback left is the panic message "tried 10 ports in a row, all failed". To really check it, run it single-threaded on a machine **with no other apps running** (`--test-threads=1`) |
| **The "actually installed a real Slidev" cell** | ⚠️ **The oldest debt in this repo** (`docs/07` item 44): whether detection or preview, all evidence comes either from `tools/stub-slidev.py` or from the "not installed" tier. The `ready` cell **has never been clicked on a machine with a real installation**—this machine has no real Slidev, and installing it takes hundreds of MB (`npx @slidev/cli` once downloaded 53.0.0). So "can preview be opened after installing" still has only a stand-in as witness |
| **"Pressing it in a real window actually responds"** | The test bench in §5.6 verifies the shortcut **table** down to every entry, but it cannot verify that `keydown` is actually delivered in a Tauri window, nor that the macOS native menu is actually attached. **Neither of these two things has been verified so far** (the native menu code hasn't even been executed once on Linux) |
| **"Paste" and "drag-in" among the three image insertion entry points** | ⚠️ A cell newly added on 2026-09-26. The two paths in `ui/useImageInsert.ts` **simply cannot be fed in a headless environment**: synthetic input cannot produce a real clipboard image (`clipboardData.items` must contain a `image/*` file), and XDND drag-and-drop cannot be sent on Xvfb either. So "whether they actually work" today **has not a single word of evidence**—the 26 cases in `image.rs` pin down the **formula** (given what input, which address should be written, whether to write to disk), not "the paste event can be received". ⚠️ The dialog path (`ImageDialog`) **can theoretically be clicked** (it's just an ordinary box), but **that batch has also never been clicked with a window open**—recorded truthfully in `docs/07` item 62 |

---

### 6.3 How to run the frontend tests (as of 2026-09-26, **without installing any packages**)

⚠️ **This repo has no vitest / jsdom, and won't install packages for this**—so the frontend tests are "run by hand using the existing
`esbuild` + `node`", a few ordinary TS files:

```sh
npm test
# 等价于 bash tools/test-frontend.sh
```

As of 2026-10-17 the test roster **automatically scans** `tests/*.test.ts`, no longer maintaining a hand-copied `for` list;
`math-view` was split again by responsibility into `math-view.test.ts` and
`math-view-nodeview.test.ts` after the combined file crossed the 1000-line limit.
📌 2026-10-31 added the long-tail code language table test `tests/refractor-runtime.test.ts` (5 cases): it directly pins down "the import runtime layer does not load `refractor/all`, and expands to 400 names after an active request". The full roster is auto-discovered by the script; after the share-image rework, this run was **115 suites / at least 1792 cases** (`share-card` changed from 46 cases in the old layout to 18 structural and crop-geometry criteria).
📌 2026-11-22 added `command-palette` (4 assertions) and `review-inline`
(6 assertions). The first covers menu-derived search and disabled-command
navigation; the second covers Unicode-safe inline review diff and its fallback.
The release workflow runs the release checks before packaging; `verify.yml` keeps
the routine no-native-dependency checks used on ordinary pushes. It checks out
the sibling extension repository only to run the metadata contract, then runs
frontend audits, focused tests and the production build without browser E2E or
the Rust suite.
The early name-by-name list is kept below as the historical way of running.

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
mkdir -p /tmp/nota-测试
for n in math-view math-view-nodeview math-wiring math-commands math-suggest mark-hint math-input math-currency lang-icons atom-space accent chart-ticks instant-render math-delim inline-marks html-block smart-punctuation auto-correct emoji footnote toc doc-typography empty-doc-save table-input table-pipe lang-guess paste-clean url-link file-kind tree-options video-view heading-on-enter sidebar-resize status-metric source-mark modal-trap tablist-keys list-indent key-conflicts syntax-escape table-tab bar-close caret-snapshot front-matter focus-dim window-title panel-cards context-menu hints code-block-editing code-preview find select move-block link-edit panel-dock-state; do
  npx esbuild tests/$n.test.ts --bundle --platform=node --format=esm \
    --outfile=/tmp/nota-测试/$n.mjs && node /tmp/nota-测试/$n.mjs
done       # 全过退出码 0；有不过的列出名字并退 1
```

⚠️ **The name list in the loop is exhaustive** (if someone is missing, they silently don't run): on 2026-09-27 we added
`chart-ticks` and `instant-render`—these two had previously **been created but never run, and never entered any documentation**
(see the 📌 at the end of this section). **On the same day `doc-typography` was also added**: it had the same problem
(present under `tests/`, absent from `for`, and also absent from the case-count table in this section; see the 📌 below).
When adding `tests/*.test.ts`, **add it to this `for` while you're at it**.

⚠️ **`tests/` is not in `tsc`'s `include`** (`tsconfig.json` only has `["src", "vite.config.ts"]`),
while `esbuild` only strips types and **performs no checks**—so **type errors in test files are not caught by any of the three daily gates**.
When writing a new one, verify it separately:

```sh
npx tsc --noEmit --strict --skipLibCheck --target es2022 --module esnext \
  --moduleResolution bundler --lib es2022,dom,dom.iterable --types node \
  --noUncheckedIndexedAccess tests/<那一份>.test.ts
```

⚠️ Three cautions: ① `Cannot find module "@/…"` is a **false alarm**—the command line cannot provide the `paths` mapping
(that `@/*` in `tsconfig.json`); to verify tests with `@/…`, you must temporarily write a tsconfig;
② **several existing ones already carry type errors** (for example, the `d.type` line in `heading-on-enter.test.ts`:
in `prosemirror-view`'s type declaration, `Decoration.type` is private and only gets attached at runtime),
so it is **not a gate**, and do not use it as one (put it in place and you get a wall of red); ③ where it is worthwhile is **newly written files**:
on 2026-10-06 `find.test.ts` caught two spots on the spot (`props.decorations`'s `this: Plugin`,
and a return type that was the base class `DecorationSource` without `.find()`).
⚠️ **2026-10-04 (the right-click menu batch) one more was added** (`context-menu` **27 → 30**, `docs/04` §2.1d):
it belongs to the "written in the same batch, entered into the roster in the same batch" category (not "missed and never entered"); checked with `ls tests/*.test.ts`,
not a single one off. ⚠️ It **requires** `--alias:@=./src` and **does not require** any loader. ⚠️ **It deliberately does not import
`ui/ContextMenu.tsx`**—that file pulls all the way to `ui/Icon.tsx`'s `import.meta.glob`,
which cannot run in node; so its group ④ **reads the text of that source file** and checks it item by item against the switch.
⚠️ In the same batch there is also a matching **visual inspection record** (§5.54)—**it was opened and photographed live in the same batch** (`:98` Xvfb + isolated
`XDG_*`), all four uncertain points were measured one by one, and along the way **six defects** were caught and fixed (one of them would ruin documents: when focus is not restored,
what `selectAll` selects is **the entire body text**). ⚠️ **This test also grew from 27 to 30 items in the same batch**—the extra group
pins exactly the first defect caught by visual inspection (**the input box tier was given the menu bar's graylist**, so "Select All, which has an implementation, was drawn gray").
⚠️ So the scope of the "visual inspection recipe" above has changed: **§5.54 is now a ledger of "what has been measured and what is still owed"**, not a to-do list.
⚠️ **2026-10-04 (round five: the writing statistics panel was changed to the sports-watch layout) one more was added** (`panel-cards`
**37**, the shape of that new block in `kind = "cards"` was narrowed): written in the same batch, entered into the roster in the same batch; this time checking with
`ls tests/*.test.ts` gave **fifty-one** (four of them are not in the `for` above, each with its own switch,
see the end of this section). ⚠️ It **does not require** `--alias:@=./src` (the `@/…` in the `ui/panel-nodes.ts` it imports,
esbuild resolves by itself according to `tsconfig.json`'s `paths`), and it needs no loader either.
⚠️ **Late at night on 2026-10-04 one more was added** (`caret-snapshot` **10**, the newly created item 14 in `docs/07`,
the selection reporting one): written in the same batch, entered into the roster in the same batch; this time checking with `ls tests/*.test.ts` gave
**forty-seven** (four of them are not in the `for` above, each with its own switch, see the end of this section). ⚠️ It **does not require**
`--alias:@=./src` (what it imports are `@milkdown/kit/prose/*` and `@milkdown/kit/transformer`,
both real package names, not going through `@/…`), and it needs no loader either. ⚠️ **It is the second one in this repo to bundle the real `@milkdown/kit`
into the bundle** (the first is `video-view`, output 830kb, being a bit slow is normal)—but it **does not create a DOM**
and **does not create `Editor`**; it uses "real `Schema` + real `ParserState`/`SerializerState` + real `EditorState`",
so it can still run in pure node. The measurement in the third group (`docs/05` §5.2b) **must** run on this path;
if you switch to a hand-rolled schema, you cannot measure the behavior of the real serializer.
⚠️ **On the evening of 2026-10-04 three more were added** (`math-currency` **23** / `list-indent` **16** / `syntax-escape` **13**):
the first two are the batch for item 54's `$` criterion + item 47's list indentation, and the third was added when wrapping up the item 56 family,
**serialization layer seven** (`[TOC]` / `[!NOTE]` are no longer prefixed with a backslash): written in the same batch, entered into the roster in the same batch (not the "missed and never entered" category); this time checking with
`ls tests/*.test.ts` gave **forty-five** (four of them are not in the `for` above, each with its own switch,
see the end of this section). ⚠️ Both **do not require** `--alias:@=./src`, and need no loader either.
⚠️ **On 2026-10-04 one more was added** (`bar-close` **13**, the newly created batch for item 49 "the in-place × on the four-column one",
the three groups "consistent appearance + converge to the same setter + that family sits next to each other in the View menu"): written in the same batch, entered into the roster in the same batch
(not the "missed and never entered" category); this time checking with `ls tests/*.test.ts` gave **forty-three**
(four of them are not in the `for` above, each with its own switch, see the end of this section). ⚠️ It **does not require** `--alias:@=./src`,
and needs no loader either—⚠️ **verified live once in this batch**: running its 13 items with the command in this section was all green (it imports
`@/ui/commands`, and esbuild resolves `@/…` by itself according to `tsconfig.json`'s `paths`).
⚠️ **On the afternoon of 2026-10-04 one more was added** (`key-conflicts` **21**, the newly created "list ↔ CodeMirror table"
reconciliation test from the BUG-58 batch): written in the same batch, entered into the roster in the same batch (not the "missed and never entered" category); this time checking with `ls tests/*.test.ts` gave
**forty-one** (four of them are not in the `for` above, each with its own switch, see the end of this section). ⚠️ It **does not require**
`--alias:@=./src` (like the thirty-odd ones in `for`, esbuild resolves `@/…` by itself according to `tsconfig.json`'s `paths`)
—verified live once in this batch.
⚠️ **Late at night on 2026-10-04 two more were added** (`math-commands` **35** / `math-suggest` **27**, the two layers of pure-logic tests for the user's third requirement
"add LaTeX command completion"): written in the same batch, entered into the roster in the same batch; this time checking with `ls tests/*.test.ts`
gave **forty** (four of them are not in the `for` above, each with its own switch, see the end of this section).
⚠️ **On 2026-10-04 two more were added** (`modal-trap` 9 / `tablist-keys` 6, pure-logic tests for the two new hooks in item 50): written in the same batch, entered into the roster in the same batch (not the "missed and never entered" category); this time checking with `ls tests/*.test.ts` gave **thirty-eight** (four of them are not in the `for` above, each with its own switch, see the end of this section).
⚠️ **Late at night on 2026-09-27 four more were added** (`slash` 49 / `doc-typography` 11 / `empty-doc-save` 8 / `table-input` 39): among them, **the first two previously had "already added to `for`" written in the body text, but were actually not in the code block**—this time they were checked one by one with `ls tests/*.test.ts` (that version was twenty-four, not a single one off). ⚠️ The same command was checked again on 2026-09-27, and one more `table-pipe` turned up (twenty-five)—**and the three duplicate tails (`slash` / `doc-typography` / `empty-doc-save` each written an extra time) were cleaned up**: duplicates do not error, they just run once for nothing, and that is exactly the fingerprint of "this string was hand-copied".
⚠️ **On 2026-09-28 six more were added** (`auto-pair` 28 / `lang-guess` 31 / `paste-clean` 25 /
`url-link` 29 / `file-kind` 14 / `tree-options` 9): **these six are the largest single batch in the "built but never entered
the roster" category**—they were not even registered in `docs/09` §2 (`docs/07` §4 recorded two entries:
the two from 2026-09-27, and the first four from 2026-09-28), and gate ⑤ **only scans `src-tauri/src` and
`src`, and does not look at `tests/` at all**, so **no gate was watching them**. This time they were checked one by one with
`ls tests/*.test.ts` and this `for` (after checking, it was **thirty-one**, not a single one off).
⚠️ **A little later on 2026-09-28 one more was added** (`video-view` **12**): it was newly written and entered the roster in the same batch
(not the "missed and never entered" category), so this time checking with `ls tests/*.test.ts` gave **thirty-two**.
⚠️ This one **only needs `--alias:@=./src`** (it imports `@/editor/video-view`, and that module
in turn pulls in `@milkdown/kit/preset/commonmark`—this is the **only** test in this repo that bundles the entire preset
into the bundle, output over 800 kb; being a bit slow to run is normal, not a hang).
⚠️ One thing done in the same batch: the 43 lines that already existed in `docs/09` §2 but were
**not copied over** in `tools/doc-sync-check.sh`'s `PAIRS` were filled in all at once (backend 8 / frontend 20 / tests 15)—that table claims to be
a machine-readable copy of `docs/09` §2, but in practice it had long been only hand-copied fragments, and the consequence was that check ② **silently missed
an entire swath of files**. ⚠️ When filling in, **not a single new mapping was invented**; everything was copied verbatim from the existing literal lines in `docs/09` §2
(the symptom of guessing mappings is "you change file A but it says document B is out of date", which is worse than a miss—it teaches people to ignore WARN).
⚠️ **There are still about fifty source files not yet in `PAIRS`** (`src-tauri/src/diff.rs`,
the `src/ui/useSession.ts` batch): they are registered in `AGENTS.md` §2 and pass ⑤, but ② cannot reach them
—to fill them in, you must first define the mappings in `docs/09` §2, and register them in `docs/07` §4.
⚠️ These six **all need no extra switches** (nor `--alias:@=./src`: esbuild follows `tsconfig.json`
`paths` resolves it itself `@/…`).

⚠️ **There are four that are not in the loop above**, each for its own reason:

- **`share-card`**: needs **two extra switches** (`ui/nota-mark.ts` goes through Vite's `?raw` to read
`src-tauri/icons/nota.svg`, and also imports the `@/…` alias):
- **`heatmap`**: needs `--alias:@=./src` (the module it imports contains `@/…`), but **does not need**
`--loader:.svg=text` (it does not touch that SVG).
- **`focus-summary`**: same as `heatmap`, also only needs `--alias:@=./src` (added 2026-09-27; it
imports `ui/useForceFocus.ts`'s `说时长`, and that module carries `@/…`).
- **`keymap`**: same as `heatmap`, also only needs `--alias:@=./src` (added 2026-09-27, in the same batch as the
"Shortcuts" page in settings; it imports `ui/accel.ts` and `ui/commands.ts`,
both of which come in through `@/…`).

```sh
npx esbuild tests/share-card.test.ts --bundle --platform=node --format=esm \
  --loader:.svg=text --alias:@=./src \
  --outfile=/tmp/nota-share-card/share-card.test.mjs && node /tmp/nota-share-card/share-card.test.mjs

npx esbuild tests/heatmap.test.ts --bundle --platform=node --format=esm \
  --alias:@=./src \
  --outfile=/tmp/nota-heatmap/heatmap.test.mjs && node /tmp/nota-heatmap/heatmap.test.mjs

npx esbuild tests/focus-summary.test.ts --bundle --platform=node --format=esm \
  --alias:@=./src \
  --outfile=/tmp/nota-focus-summary/focus-summary.test.mjs && node /tmp/nota-focus-summary/focus-summary.test.mjs

npx esbuild tests/keymap.test.ts --bundle --platform=node --format=esm \
  --alias:@=./src \
  --outfile=/tmp/nota-测试/keymap.mjs && node /tmp/nota-测试/keymap.mjs
```

⚠️ The error from missing any one switch does **not** look like "a switch was not provided": missing `--loader:.svg=text` gives
`Unexpected "<"` (esbuild uses the default js loader to parse the SVG); missing `--alias:@=./src`
gives `Could not resolve "…"`. ⚠️ **Only the `share-card` one needs both** (it is the only
one that imports a module carrying `?raw`): the other three **only need `--alias:@=./src`**.
⚠️ Earlier in this section it said "**only this one test in the whole repo needs them**" — that sentence **expired as of 2026-09-27**,
and now it is **four** (`heatmap` / `focus-summary` / `keymap` each need one of them). The sentence is kept
because the judgment it originally corresponded to ("`?raw` exists in only one place") was itself not wrong; **what was wrong was only "only one test
will encounter the alias"**.

**Sixty files, 1529 cases in total** (📌 **counted live on 2026-10-10 (the plugin-bar memory / pandoc theme / acknowledgments batch)**:
**all 60 files run one by one** (the `files` recount script: `ls tests/*.test.ts | wc -l` = 60, one extra added in `for`, `share-card` needs `--loader:.svg=text`, `heatmap` / `focus-summary` / `keymap` need `--alias:@=./src`), **all exit=0 / 0 failures**.
⚠️ This batch added only one file: `panel-dock-state` **44 cases** (the memory of the three plugin-bar credentials + the pure function "what should this page draw"; ⚠️ its group ⑤ **reads the source text of `src/ui/PluginDock.tsx`** for reconciliation — this repo has no jsdom, so the component layer can only be pinned this way; precedents are `context-menu` / `bar-close`). ⚠️ **Total 1485 → 1529, file count 59 → 60**.
⚠️ For the recount steps see the script under 📌 item ⑤ below (that is exactly what was used this round; it prints the case count and exit code for each file).
**Fifty-nine files, 1485 cases in total** (📌 **counted live on 2026-10-07, the latest batch that day (the "Link" box)**:
**all 59 files run one by one** (55 in `for` + the respective switches for the 4 listed separately), **all exit=0 / 0 failures**.
This batch has only one entry: newly added `link-edit` **34 cases** (the pure criteria for the link family — `链接落点`'s three rules
(name empty → fall back to the address / address empty or dangerous protocol → render as plain text) / `源文链接区间`'s both ends count and
"nested / containing spaces / spanning lines are all rejected" / the three intervals at the PM layer (code blocks give `null`, **two nodes with the same address
merge into one**, inline atoms occupy one cell) / `建链接事务` and `摘链接事务` **actually dispatch once and inspect that tree**).
⚠️ **Total 1451 → 1485, file count 58 → 59**; the readings of the other 58 files are identical file by file to the previous version — but this pass
**everything was actually run** (not "carried over from the previous version").
⚠️ **The parse summary line must recognize five forms, not just two**: `通过 N 条` / `通过 N，` / `N 过 / M 败` /
`过 N，败 M` / `N 条通过` — the docs in this repo only mentioned the first two **word orders**; when this batch wrote the statistics script according to that convention,
**18 of the 55 files could not be parsed and were silently treated as "0 cases"** (the total was once computed as 965). The lesson is the same family as `docs/07` §4:
**first self-check the statistics script with "every file prints its case count"**, do not back-infer from the total.

**Fifty-eight files, 1451 cases in total** (📌 **counted live on 2026-10-07 (the "Selection" batch + whole-line code-block cut/paste)**:
**all 58 files run one by one** (54 in `for` + the respective switches for the 4 listed separately), **all exit=0 / 0 failures**.
This batch's accounts are in **four places**: ① newly added `select` **25 cases** (the pure criteria for word/sentence selection: cursor at word end,
at a period, decimal point, newline not selected, code blocks give `null` — ⚠️ **the Chinese ones only pin "containment"**,
because the segmentation result **is provided by the environment**); ② newly added `move-block` **20 cases** (`算移动`'s plan —
the list-item cell / in tables give `null` / at the edge give `null` / when **two blocks are not equal height** the insertion point follows the neighboring block);
③ `key-conflicts` **21 → 19** (the `故意不摘` list was withdrawn, those two entries moved into `撞车键位`,
the list lost two members — **a key binding can have only one owner**); ④ `code-block-editing` **21 → 31**
(added the ten groups for whole-line cut/paste: empty selection means whole line / **deleting the last line deletes the newline before it** /
with a selection, hand back to default / multi-cursor criteria). ⚠️ **Total 1398 → 1451, file count 56 → 58**;
⚠️ This pass also fixed one **roster omission**: `code-block-editing`, ever since it entered the roster, had never appeared in the
per-file table below (it is in `for`, but not in the table).

**Fifty-six files, 1398 cases in total** (📌 **counted live on 2026-10-07**: all 56 files run one by one, **all exit=0**; this batch's accounts are in the 📌 below — `math-view` split into `math-view` 31 + `math-wiring` 20, `find` 42 → 48. ⚠️ Previous version: **fifty-five files, 1392 cases in total** (📌 **late night 2026-10-06 (the BUG-67 account) all 55 files were run on the spot** (51 in `for` + the respective switches for the 4 listed separately), **all 0 failures**; that version **newly added one file** `find` **42 cases** (the pure logic and offsets of find and replace: `在文本里找匹配`'s literals / case sensitivity / whole word (⚠️ Chinese characters count as word characters, using `\p{L}` not `\w`) / regex and **zero-width** (`^`, `a*` are always dropped, and must not hang) + **`算匹配`'s document offsets** — ⚠️ **this group is exactly the BUG-67 criterion**: the criterion is always written as `doc.textBetween(命中.start, 命中.end)` **must be exactly the string the user searched for** (not written as "the hit count equals N": that off-by-one only moves "which cell it lands on", the hit count is still correct); further down is the plugin state machine (nearest hit / cyclic movement / recompute and clamp the index when the document changes / clear) / decoration intervals and the "current" class / replace current and replace all (**replace from back to front**, that `reverse`). ⚠️ **Control group**: change `算匹配` back to `pos + 1 + m.start` and rerun, **16 of the 42 cases go red on the spot** (including "the interval must be `4-5`" and "`textBetween` reads out exactly that character") — so this file really can catch that bug, it is not "green for looks"). The previous version is the line below "fifty-four files, 1350 cases in total".

**Fifty-four files, 1350 cases in total** (📌 **2026-10-06 (the batch for item 101 "replace code blocks with CodeMirror editing") all 54 files were run on the spot** (one pass of `for` + the respective switches for the 4 listed separately), **all 0 failures**; this batch **newly added one file** `code-block-editing` **21 cases** (`算最小改动`'s character boundaries — emoji must not be cut in half / `分色`'s intervals must reassemble to be character-for-character equal to the original / `回车续行`'s three landing levels and "empty bracket expansion"; ⚠️ it caught a real pitfall on the spot: `"([{".indexOf("")` returns `0`, so the cell "cursor sits after a line of pure whitespace" would be treated as "the previous line ends with `(`", gaining an extra level out of nowhere); ⚠️ **total 1329 → 1350, file count 53 → 54**. ⚠️ This pass was produced by bundling each one with `tests/*.test.ts` + node; the `share-card` file added `--loader:.svg=text`):

**Fifty-three files, 1329 cases in total** (📌 **2026-10-06 (the batch for item 94 "hint mechanism")** newly added `hints` **10 cases**; ⚠️ the other 52 files **were not rerun one by one**, readings carried over from the previous version. Previous version: **fifty-two files, 1319 cases in total** (📌 **2026-10-04 (the window-opening inspection of the context-menu batch) only reran the one file that changed**: `context-menu` **27 → 30** (0 failures) — the newly added "Group 5: which gray list this tier uses" three cases pin exactly the defect caught by visual inspection (**the input-box tier should not apply the menu bar's `disabledCommands`**, otherwise the `edit.select` entry "has an implementation, is clickable" would be drawn gray, and keyboard `End` would land on the entry before it); ⚠️ **the other 51 files were not rerun one by one this pass**, readings carried over from the previous version (**do not treat this pass as "the whole roster was rerun again"**, this repo has had that lesson); ⚠️ **total 1316 → 1319, file count 52 unchanged**; for the live-run account see §5.54):

**Fifty-two files, 1316 cases in total** (📌 **2026-10-04 (the context-menu batch) all 52 files were run on the spot** (48 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added only one file** `context-menu` **27 cases** (the pure-logic reconciliation of the context-menu batch — four-tier classification / **id reconciliation** (every id in the table can be found) / **handler reconciliation** (every clickable entry has an implementation) / where the input-box tier's implementation lives / inline cell switching / whole-line gray / `给行`'s shape; ⚠️ it **reads two source texts**, opens no window, builds no DOM); ⚠️ **total 1289 → 1316, file count 51 → 52**; the readings of the other 51 files **were produced by running each one this pass**, and are the same as the previous version):

**Fifty-one files, 1289 cases in total** (📌 **2026-10-04 (round five: the writing-stats panel changed to the sports-watch layout) all 51 files were run on the spot** (47 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added one file** `panel-cards` **37 cases** (`kind = "cards"`'s shape narrowed: five icon names and the fallback / `文本()` writes numbers as words, only tables and `null` are dropped to empty strings / `points` keeps only finite numbers and keeps the **last** 200 / `total`'s `null` and "three empty strings" are **two different things**); ⚠️ **total 1252 → 1289, file count 50 → 51**; the readings of the other 50 files **were produced by running each one this pass**, and are the same as the previous version):

**Fifty files, 1252 cases in total** (📌 **2026-10-04 (item 64 editable front matter + item 45 the two appearance cells) all 50 files were run on the spot** (46 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added three files**: `front-matter` **32 cases** (⭐ it caught an old off-by-one on the spot: when the file ends exactly on the closing-fence line, `前置块行数` counts one line too many — `docs/07` item 64), `focus-dim` **15 cases** (the **five names** of the focus-dimming axis live in five files / three languages, reconciled by reading source), `window-title` **8 cases** (`窗口标题`'s pure function + `应用名` and `tauri.conf.json`'s `title` are character-for-character identical); ⚠️ **total 1197 → 1252, file count 47 → 50**; the readings of the other 47 files **are identical file by file to the pass below** (📌 **late night 2026-10-04 (the batch for item 14 "selection reporting") all 47 files were run on the spot** (43 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added only one file** `caret-snapshot` **10 cases** (selection reporting — read the snapshot / the plugin reports only what changed / **⚠️ the third group is that measurement table**: reconstructing by markdown offsets **cannot** reproduce insertion at the cursor, the four groups of ground truth are pinned case by case); ⚠️ **total 1187 → 1197, file count 46 → 47**; the readings of the other 46 files **are identical file by file to the pass below** (📌 **evening 2026-10-04 (serialization layer seven `syntax-escape`) all 46 files were run on the spot** (42 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added one file**: `syntax-escape` **13 cases** (line-start `[TOC]` / `[!NOTE]` are not backslash-escaped — in three groups: those that should be put back / names not in the registry stay as-is / the criterion's footing "when there is a paired definition it is simply a link"; ⚠️ **it also reran all three files `table-pipe` / `math-delim` / `atom-space`**, that chain gained a layer); ⚠️ **total 1174 → 1187, file count 45 → 46**; the readings of the other 45 files **are identical file by file to the pass below** (one pass of `for` ran all 41 files, 0 failures); 📌 **evening 2026-10-04 (item 54 `$` criteria + item 47 list indentation batch) all 45 files were run on the spot** (41 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added two files**: `math-currency` **23 cases** (`$` as currency is not a formula — truth table / threshold / the two Pandoc cases / does not conflict with `$ \LaTeX $` / the control "remove our layer and the disease reproduces" / mount order in `create.ts`, ⚠️ **it reads source text**, opens no window), `list-indent` **16 cases** (five groups of measurements for list indentation — the sub-list tier is strict to begin with / indentation is not a quantity in the tree / serialization three tiers 3-4-5 cells / byte-for-byte round trip / `create.ts`'s `strict` is not wired into this path); ⚠️ **total 1135 → 1174, file count 43 → 45**; the readings of the other 43 files **are identical file by file to the pass below** (one pass of `for` ran all 41 files, 0 failures); 📌 **2026-10-04 (the batch for item 49 "the inline × on the four columns") all 43 files were run on the spot** (39 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added only one file** `bar-close` **13 cases** (the convention for the × on the four columns — consistent appearance / converge on the same setter / that family sits next to each other in the View menu; ⚠️ it reads **source text and `MENUS` structure**, opens no window); ⚠️ **total 1122 → 1135, file count 42 → 43**; the readings of the other 42 files **are identical file by file to the passes below** (one pass of `for` ran all 39 files, 0 failures); 📌 **2026-10-04 (the batch for item 55 ②③ "`Tab` / `Shift+Tab` in tables") all 42 files were run on the spot** (38 in `for` + 4 listed separately), **all 0 failures**; this batch **newly added only one file** `table-tab` **58 cases** (`Tab` / `Shift+Tab` in tables: four gates / four kinds of scenes / the coordinates and node types of the add-row segment / key recognition for three input shapes — ⚠️ **it is also the source of the story "unit tests all green, but the real window is broken"**, for the real-window half see §5.48); ⚠️ **total 1064 → 1122, file count 41 → 42**; the readings of the other 41 files **are identical file by file to the passes below** (one pass of `for` ran all 38 files); 📌 **afternoon 2026-10-04 (the batch "withdraw the fifth cell + BUG-58") all 41 files were run on the spot** (37 in `for` + 4 listed separately), **all 0 failures**; this batch touched 2 files and newly added 1: `math-delim` **51 → 47** (the three groups of the fifth cell withdrawn, group nine changed to "`$…$` adjacent to a space is still a formula"), `math-input` **28** (the guard-two cases changed to "only one guard left", case count unchanged), newly added `key-conflicts` **21** (reconciliation of the two tables registry ↔ CodeMirror, BUG-58); ⚠️ **total 1047 → 1064, file count 40 → 41**; the readings of the other 38 files are identical file by file to the passes below — ⚠️ **"the other 38 files carry over old readings" was produced by running each one this batch, not copied**: the `for` pass ran all 37 files (0 failures); 📌 **late night 2026-10-04 (the batch "the three things changed to match Typora's formula handling") all 40 files were run on the spot** (36 in `for` + 4 listed separately), **all 0 failures**; this batch touched 5 files and newly added 2: `math-view` **41 → 51** (group eight: wiring of the command-completion popup), `math-delim` **43 → 51** (fifth cell `收严公式`, group nine), `math-input` **19 → 28** (guard two + group four "block formula is created only on Enter"), newly added `math-commands` **35**, `math-suggest` **27**; ⚠️ **total 958 → 1047, file count 38 → 40**; the readings of the other 35 files are identical file by file to the previous pass; 📌 **evening 2026-10-04 (the batch for the second report of "it still auto-inserts a slash") all 38 files were run on the spot again**: `table-pipe` **24 → 39**, `math-delim` **23 → 43**, the other thirty-six files have readings identical file by file to the two passes below; 📌 **the 2026-10-04 batch ran all 38 files on the spot** (34 in `for` + 4 listed separately), all 0 failures; this batch touched 3 files: `toc` **22 → 27** (the 5 cases of the "two-and-a-half" group from merging front-matter criteria), newly added `modal-trap` **9**, `tablist-keys` **6** — the other 35 files carry over the numbers from the late-2026-09-30 pass, **only these three were run live**; 📌 **late 2026-09-30, run live one file at a time**; ⚠️ the previous version is the earlier "thirty-four files, 855 cases" from the same batch; that version counted the newly added `status-metric` **10** cases, and there is one **correction entry**: `heading-on-enter` is written as **16** in the roster, but a live run gives **19** — that batch's 📌 itself says 19 cases, yet the table stops at 16, **the two disagree, and the live run prevails**; see the 📌 entries at the end of this section. ⚠️ **Late night 2026-09-30, only the `auto-pair` file was run again** (BUG-54 settled a second time, **50 → 57**), the other thirty-four files carry over the numbers from the pass above — **look at this file separately, do not treat it as "the whole roster was rerun again"**; ⚠️ **later the same day, again only the `source-mark` file was run** (BUG-57 newly created, **28 cases**), the other thirty-five files **still carry over the numbers from the pass above** — **look at this file separately too**):
📌 **run live on 2026-10-17**: `auto-pair` grew from **57** to **63** (smart skipping of closing brackets,
self-pairing `_` / `~` / backtick / `=` real schema chain); newly added
`heading-toggle.test.ts` **5 cases** (pressing again on a heading at the same level reverts to body text) and
`font-bundle.test.ts` **7 cases** (reconciliation of the external CDE theme package's TTF source files, WOFF2 runtime container, CSS, license and installer isolation)
+ `cde-menu-fidelity.test.ts` **11 cases** (Motif pulldown's 0px padding, 20px line height,
15px accelerator pad, status-bar menu popping upward, F10/arrow-key menu-bar navigation, pointer leaving disarms armed,
submenu Esc closes only one level, About window 16px dot grid, code-block button toggle, and startup reveal no longer waiting for the whole font set)
+ `image-source.test.ts` **6 cases** (local image path resolution).
+ `settings-export.test.ts` **5 cases** (settings package ZIP, separate selection of program/plugins, sensitive items,
symlink boundaries and IPC wiring).
Then reran according to the auto-generated roster; the current full frontend is **74 files / at least 1639 cases, all exit=0**.
📌 **run live on 2026-10-23**: full frontend set **84 files / at least 1699 cases, all exit=0**.
This round `smart-punctuation` **36 → 43**, `table-tab` **58 → 67** (merged into plain Enter),
and newly added `selection-marks.test.ts` **7 cases**. TypeScript and internationalization checks passed in the same batch;
this round, as required, no installer package was built, and no window was opened for key-by-key re-verification.
The line below is still an early snapshot; historical readings are not changed.

📌 **run live on 2026-10-25**: full frontend set **98 files / at least 1769 cases, all exit=0**.
This round newly added criteria for safe HTML rendering, current-column alignment, scroll restoration on mode switch, document theme light/dark selection, and log
lifecycle; TypeScript, `cargo check --lib`, internationalization, doc sync and the production build passed in the same batch.

`keymap` **54** · `auto-pair` **57** · `share-card` **46** ·
`math-view` **48** · `math-inline-measure` **4** · `math-wiring` **20** · `math-delim` **47** · `find` **48** · `table-input` **39** · `inline-marks` **37** ·
`smart-punctuation` **36** · `focus-summary` **34** · `math-commands` **35** · `emoji` **32** · `front-matter` **32** ·
`lang-guess` **31** · `footnote` **30** · `url-link` **29** · `paste-clean` **25** ·
`table-pipe` **39** · `math-input` **28** · `source-mark` **28** · `toc` **27** ·
`math-suggest` **27** · `auto-correct` **20** ·
`heatmap` **20** · `atom-space` **19** · `heading-on-enter` **19** ·
`accent` **18** · `mark-hint` **18** · `instant-render` **17** ·
`file-kind` **14** · `html-block` **18** · `html-block-view` **12** · `element-inspector` **16** · `color-picker` **4** · `theme-import` **11** · `block-keys` **5** · `deferred-snapshot` **9** · `count-text` **9** · `lang-icons` **17** · `focus-dim` **15** ·
`chart-ticks` **12** · `video-view` **12** · `sidebar-resize` **12** ·
`doc-typography` **11** · `status-metric` **10** · `tree-options` **9** ·
`empty-doc-save` **8** · `window-title` **8** · `modal-trap` **9** · `tablist-keys` **6** · `key-conflicts` **19** ·
`table-align` **3** · `mode-scroll` **6** · `doc-theme-mode` **4** · `debug-log-window` **6** ·
`list-indent` **16** · `syntax-escape` **13** · `math-currency` **23** ·
`table-tab` **58** · `bar-close` **13** · `caret-snapshot` **10** · `panel-cards` **37** ·
`code-block-editing` **41** · `select` **25** · `move-block` **20** ·
`link-edit` **34** ·
`context-menu` **30** (⚠️ on the 2026-10-04 window-opening inspection day it grew from **27** to 30, see the newly added 📌 at the top of this section).
⚠️ `key-conflicts` **21 → 19**, `code-block-editing` **21 → 31**, `select` / `move-block` are newly added in this batch
(📌 **2026-10-07**, see the entry at the top of this section; ⚠️ `code-block-editing` was previously **in `for` but missing from this table**, now added in this batch).
📌 **2026-12-12**: `code-block-editing` measured **43 entries**; the added case covers a bare fence followed by Enter selecting the new block's first position.
📌 **2026-11-04**: `code-block-editing` measured **41 entries**, covering the source's absolute start/end four-direction exit,
automatic creation of empty paragraphs for the first/last block, in-block directional movement of the textarea before CodeMirror loads, as well as ordinary code,
math fences, Mermaid, and `$$` formula blocks. The targeted browser scenario also verifies that mid-block positions do not exit.
⚠️ `link-edit` **34** is newly added in this batch (📌 **the "links" box from the later batch on **2026-10-07**, see the top of this section
for that entry; ⚠️ the run method is the same as the dozens in `for`—**no** `--alias:@=./src` is needed, nor any loader).
📌 **2026-10-07 current count: fifty-six files, 1398 entries total** (run one by one, 56 files **exit=0**; the count in `for` is
**fifty-two files**—`math-wiring` was just added, and it needs neither of its two switches). **This batch's ledger has only two places**:
① the **1024-line** test in `tests/math-view.test.ts` was **split in half by responsibility**
(split incidentally when item 89 was split into `editor/math-view.ts`; ⚠️ the trigger was **line count**—1024 crossed the hard line of 1000,
and it had previously **been missed by gate ① all along**: at that time `find` could not scan `tests/`, and only after the scan surface was fixed in the same batch did it surface):
`math-view` holds **31 entries** (the five groups under "the formula node itself": real plugin spec / fetching source and writing back / the string `$$␣` reported by the user
/ the two lines of the real plugin / NodeView logic), and the new file `math-wiring` holds **20 entries**
(the three groups under "outside the formula": `插公式块` command / serialization not adding a backslash before a leading hash / wiring of the command completion popup),
and the shared foundation of the two files was extracted into `tests/math-fixture.ts`. ⚠️ **the two halves add up to 51, not one entry different from before the split**
(20 + 31 = 51), and after the split the two paths are each run separately (⚠️ not for speed: both are still around 0.1 seconds).
② `find` 42 → **48** (the 6 entries added in the same batch for the new exit of `正则写坏了`,
see item 95 of `docs/07`). ⚠️ during the current count another **old number was found to be wrong**: in the table of `docs/02`
`math-delim` says **51**, while the current count is **47** (not changed in this batch), and this version is rearranged according to the current count.
⚠️ the previous version was fifty-five files, 1392 entries (📌 current count on **late night 2026-10-06**).
📌 **from the afternoon of 2026-10-04 there are 37 files in `for`** (successive counts 31 → 32 → 34 → 36 → **37**, this number changes every time a file is added);
⚠️ **later the same day (the batch of item 55 ②③) `table-tab` was added ⇒ 38 files** (it does not need `--alias`
nor a loader, and takes the most ordinary path);
⚠️ **even later the same day (the batch of item 49) `bar-close` was added ⇒ that time it was 39 files** (same as above, neither of the two is needed);
⚠️ **on the evening of 2026-10-04 (the batch of item 54 + item 47) `math-currency` and `list-indent` were added ⇒ that time it was 41 files**
(same as above, neither of the two is needed); ⚠️ **even later the same day (the serialization seventh-layer batch) `syntax-escape` was added ⇒ the current count is 42 files** (same as above, neither of the two is needed);
⚠️ **late at night the same day (the batch of item 14) `caret-snapshot` was added ⇒ that time it was 43 files** (same as above, neither of the two is needed);
⚠️ **2026-10-04 (the batch of item 64 + item 45) `front-matter` / `focus-dim` / `window-title` were added ⇒ that time it was 46 files** (same as above, neither of the two is needed);
⚠️ **2026-10-04 (fifth round: the writing statistics panel batch) `panel-cards` was added ⇒ that time it was 47 files** (same as above, neither of the two is needed);
⚠️ **2026-10-04 (the context menu batch) `context-menu` was added ⇒ the current count is 48 files** (⚠️ it **does** need `--alias:@=./src`, but not a loader,
and takes the same path as the thirty-odd files in `for`); ⚠️ **this batch ran all 48 files one by one, 0 failures**—the "fifty-two files, 1316 entries total" above
is the count from this run;
⚠️ **late night 2026-10-06 (the BUG-67 batch) `find` was added ⇒ the current count is 51 files** (it **does not** need `--alias:@=./src`, nor a
loader, and takes the most ordinary path; ⚠️ like `math-view` / `video-view`, it will bundle `@milkdown/kit`, and a 760kb artifact is normal).
⚠️ this time it was obtained by **comparing one by one** `ls tests/*.test.ts` with this `for` (checking against `comm`): apart from those four listed separately, **not one is off**—
after checking, 51 files under `for` and 55 files under `tests/`. ⚠️ the same command also confirmed **there are no duplicate-name tails** (that string was hand-copied; duplicate writes do not error,
they just run once for nothing, which is exactly the fingerprint of "hand-copied").
The following passage is the landing point of **an earlier run**, kept as history.
⚠️ **The "0 failures" run means all thirty-five files in that run passed** (**at the time**, the 31 files in `for` plus the four listed separately
`share-card` 46 / `heatmap` 20 / `focus-summary` 34 / `keymap` 54). ⚠️ **After adding `source-mark`
there are 32 files in `for`** (it does not need `--alias` and does not need a loader; it takes the most ordinary path),
but **running those 32 files together** was **not run in this batch**—this batch only ran `source-mark` separately (**28 cases, 0 failures**),
for the same reason as the `auto-pair` run: **only one file was changed, so the full roster was not rerun**. ⚠️ **The two red entries from the previous version
did not appear in this run**: at that time `heatmap` 19/20 and `share-card` 45/46 each had one failure, because "the
Node ICU in the container formats `8月` as `Aug`" (those two files test "the month label follows the UI language").
This run was **executed on the host** (`npx` / `node` are both host-side), and the host locale is Chinese, so those two
passed naturally. ⚠️ **Therefore the statement "all green" holds only on the host**—running inside the container may still fail those two,
and **that is not a regression** (`docs/02` recorded this point long ago).
⚠️ **The numbers above are from the evening of 2026-09-30**; the following paragraphs are **historical records**, and the 793 at the end is
the landing point of the 2026-09-28 batch, **not** the current 868—it is kept because it records how each file was added.
The 2026-09-28 batch: **657 → 793**, and the extra 148 cases
= the six files newly added to the roster in this batch
(28+31+25+29+14+9=136) + the newly written `video-view` **12** cases.
⚠️ The case counts of these thirty-two files **were obtained by running each file on the spot** (all `0 失败`), not copied from the previous version:
in the 2026-09-27 run, `share-card` 35→46, `accent` 14→18, `chart-ticks` 11→12,
`math-input` 16→19 (the three new test groups in `$$`), plus the new two files `math-delim` 23,
`inline-marks` 21 (highlight/superscript/subscript/underline, **now 37**, see the 📌 at the end of this section) and `html-block` 14 (block-level raw HTML + comments),
`heatmap` 20 entered this list **for the first time** after that batch was created; the next batch on 2026-09-27 added
`smart-punctuation` 32 (smart punctuation) and `auto-correct` 20 (autocorrect); the next batch added
`emoji` 32 (shortcode table + completion panel); the next batch added `footnote` 30 (footnote numbering + insertion transaction + round trip);
the next batch added `toc` 22 (table-of-contents anchor algorithm + generation + transaction); the next batch added `slash` 49
(slash menu: table accounting + item filtering + query recognition + adoption + the plugin's four keys); **this batch added
`focus-summary` 34** (summary after forced focus ends: record an entry / thin out / summary and focus rate /
two timestamps / horizontal scale / build share card—⚠️ it is **not in the `for` above**; for how to run it, see the separate listing of
those four files earlier in this section), and that **34** was obtained by running on the spot; **the late-night 2026-09-27 batch added `table-input` 39** (BUG-51: whether those hand-typed table rows count as table rows on this side + NBSP regression + the "match covers the whole paragraph" gate, see §5.36), and increased `smart-punctuation` from **32** to **36** (the 4 cases of the horizontal-line skeleton guard)—**total 590 → 633**; **the next batch added `table-pipe` 24** (the extra `\|` at the start of the line, see the 📌 at the end of this section), **total 633 → 657**;
**the 2026-09-28 batch added six more files** (`auto-pair` 28 / `lang-guess` 31 / `paste-clean` 25 / `url-link` 29 /
`file-kind` 14 / `tree-options` 9)—**total 657 → 793**, and the case counts of the six files were likewise obtained by running on the spot (**later the same day 793 → 805**, adding the newly written `video-view` 12 cases)
(⚠️ the case counts of the six files **were obtained by running on the spot on 2026-09-28 as `0 失败`**; but one thing must be made clear: **following this section's
document, these six files would never have been run before**—they are not in the `for` above, not in this section's
table, and not in `docs/09` §2, and gate ⑤ does not scan `tests/`, so **no command in the document
would execute them**. Whether they had been run before, or had ever passed, **there is no record to check**—this batch is the first time
they were written into a place that can be run). **Later the same day, `video-view` 12 was added**—that file was newly written
and entered the roster in the same batch (not the "missed and never added" kind), and the 12 cases were likewise obtained by running on the spot.
📌 **Late at night on 2026-09-30, one more file `source-mark` with 28 cases was added** (the BUG-57 batch "selecting already bold text and pressing `Ctrl+B`
adds two more asterisks", 875 → **903**, file count 35 → **36**; ⚠️ this batch **only writes this one file and only runs this one file**,
and the case counts of the other 35 files are unchanged, for the same reason as the `auto-pair` run above).
**Evening batch of 2026-10-04** (second report on "it still auto-inserts slashes": BUG-52 criteria rewritten + new BUG-59 `不转义美元`): `table-pipe` 24 → **39**, `math-delim` 23 → **43** (the newly added groups for each are the 📌 at the end of this section and `docs/02`), **total 903 → 958**, file count unchanged (38 files) — ⚠️ this pass was **run file by file, live, for the 34 files in `for` plus the 4 standalone files** (all `0 失败`); the readings for the other thirty-six files are identical, file by file, to the previous pass.
**① What this file tests is "whether the selected text itself carries this pair of delimiters", not the shortcut**:
The `试摘定界符` in `editor/source-mark.ts` is a **pure string function** (it does not import CodeMirror,
does not touch the view); its input is "the whole document text + from/to + a pair of delimiters", and it outputs one of three results —
`null` = **not present** (the caller wraps it as before), `{结果:"不动"}` = **recognized but not a single character is changed**,
`{结果:"摘", 改动, 选区}` = **strip it off**. Three groups, 28 cases: ① each of the eight families (`**` / `*` / `~~` / `` ` ``／`==`／`^`／`~` /
`<u>`) is toggled once; ② nesting/ambiguity is always "leave it alone" (`***甲***`, a subscript nested inside `~~甲~~`, a selection inside
`*粗体*`); ③ boundaries (empty selection / only one half / spanning lines / **toggling twice returns to the original**).
**② Why the check was extracted into a separate file**: at the time `editor/source.ts` was **976 lines**, only 24 lines short of the hard limit of 1000,
and the `wrapSelection` style of "modifying the view in place" **cannot be tested** (this repo has no jsdom), while the difficulty of this check
lies entirely in the **boundaries** (whether `***甲***` should be stripped, drag-selection and double-click word selection being two different geometric forms),
so only by extracting it is there room to pin them down one by one. See the seam in `docs/09` §4.
**③ What it cannot prove** (stated plainly in the file header): there is no jsdom and no real key chain, so
the section "`Ctrl+B` really reaches `切换行内标记`" is a **reconciliation by reading the source text of `source.ts`** (counting
how many times `切换行内标记(view,` appears, whether the link line is still on `wrapSelection`),
**not an actual key press**; ⚠️ **the open-window visual inspection was not done for this batch** (see the BUG-57 entry in `docs/07`).
**④ Adding this file still changes the same five places** (`for` in this section and the case-count table above, `AGENTS.md` §2,
`docs/09` §2 and `PAIRS`, `docs/02`).

📌 **2026-09-30: one more file added, `heading-on-enter`, 16 cases** (item 90, "do not zoom in first while typing",
820 → **836**, file count 32 → **33**) — this file was **newly written and entered the roster in the same batch**,
and six places — the `for` loop, the table above, `docs/02`, `AGENTS.md` §2, `docs/09` §2 and `PAIRS` — **were all changed in the same batch**
(the sixth place of the "adding a file requires changing five places" rule is `PAIRS`, see the paragraph earlier in this section).

📌 **2026-09-30, the same day, one more file added, `sidebar-resize`, 12 cases** (the batch redoing the bottom bar after Typora,
836 → **855**, file count 33 → **34**; ⚠️ it also includes a **catch-up correction**: `auto-pair` **43 → 50**,
those being the 7 cases added in the 2026-09-29 BUG-54 batch, when only that one file was touched and **the roster was not re-run**,
so this number had been stuck at 43 in the documents. This pass was **run file by file, live**,
and checking against `ls tests/*.test.ts` gives 34 files, not one missing).
**① What this file tests is not dragging, but "clamping the width" and "three 240s with the same value"**: the seven cases in `夹侧栏宽` (unchanged within range /
both boundaries count as valid / too narrow clamps to minimum / too wide clamps to maximum / decimals rounded / `NaN` falls back to default / clamping twice is idempotent),
plus the four cases in the first group that **reconcile by reading source code** — along the chain of the width the user drags out there are **three "240"s**
(`--sidebar-width` in `theme/base.css`, `侧栏宽默认` in `SidebarResizer.tsx`,
`Default` in `appearance.rs`), living in three files and three languages, and **if anyone changes one, the other two will not complain**,
the symptom being "the factory width jumps once after a cold start".
**② Why the `NaN` case is load-bearing**: `Math.min/max`, on encountering `NaN`, **quietly returns `NaN`**,
and `NaN` written into the CSS variable means that cell is invalidated → the sidebar falls back to the 240 in the CSS,
**looking like "the drag had no effect", not like an error** — exactly the kind of "looks fine" that this repo hates most.
**③ Dragging itself** (pointer capture, writing the variable in real time, persisting on release, the `col-resize` cursor) **is not verified by a single case in this file**:
that requires real React + real pointer events, and this repo has no jsdom. The run method and visual inspection checklist are in §5.40.

📌 **2026-09-30 evening: one more file added, `status-metric`, 10 cases** (the batch "redo the bottom bar after Typora once more",
855 → **868**, file count 34 → **35**; ⚠️ it also includes a **catch-up correction**: the `heading-on-enter` roster says 16,
but a live run gives 19, see the 📌 above and the paragraph at the end of this section).
**① What this file tests is "the four names on one axis", not the menu itself**: `Words`/`Characters`/`Lines`/`Minutes`
these four values live in **four files and two languages** (the Rust enum / the literal serialized by `#[serde(rename_all)]` /
the TS union type in `src/bridge/types-settings.ts` / the arrangement of `菜单次序` in `ui/StatusBar.tsx` plus
the `?? "words"` read back in `ui/useStatusBar.ts`), and **there is no compile-time or run-time link between them whatsoever**.
Three groups: ① the four places have the same set of names + `rename_all` + struct-level `#[serde(default)]` + field names identical character for character between frontend and backend;
② Rust's `#[default]` and the fallback in the wiring have **the same value** (the symptom of a mismatch is "at the moment of startup it first shows another number,
then jumps by itself", no error, visible only on slow machines); ③ `菜单次序` covers all four items, without duplicates,
**the four i18n keys appear as literals in the code**, and that cell shares `四个[metric]` with the menu.
**② The "literal" check in the third group guards against a failure mode that has already happened**: collecting the four keys into a table and then using
`t(表[m], 数)`, `tools/i18n-check.sh` (which scans string literals) can no longer see them,
the four lines in the Chinese table are judged as dead keys, and **the whole gate FAILs**. This was actually hit once in practice, so this assertion stays.
**③ It reads source files (`readFileSync`), not imports** — the same setup as `sidebar-resize.test.ts`,
so **it must be run from the repository root** (change `cwd` and it can no longer read them, and that case will show as "failed"). ⚠️ It reads
`ui/useStatusBar.ts` and **not** `App.tsx`: that cell was moved out of App on the evening of 2026-09-30
(1003 lines crossed the hard limit of 1000), **and this test must be changed along with any future move** — its going red is not a false alarm.
**④ What it cannot prove** (stated plainly in the file header): that the two hover buttons really appear (requires a real pointer), that clicking the menu really
changes the display (requires real React), that the menu looks the same as reference image 4 (width/spacing/pop-up direction are all in the CSS).
**⑤ Adding this file still changes the same five places** (`for` in this section and the case-count table, `AGENTS.md` §2, `docs/09` §2 and
`PAIRS`, `docs/02`), ⚠️ this batch **added a sixth place**: in `PAIRS` of `tools/doc-sync-check.sh`
those two new icons (`nota-spellcheck-symbolic` / `nota-unfold-more-symbolic`) each occupy one line.

📌 **2026-09-28 (the "smart symbol completion" batch, `auto-pair` 36 → 43, total 813 → 820)**: the user's exact words: "auto-complete `*`, `[` and the like — add an option in settings, **smart symbol completion**. **On by default**". Three things in the same batch: ① `[` **changed from "not accepting" to "accepting"** (enters `配对表`, plus an additional `可升级表` containing only it — type `[|]` once more ⇒ `[[|]]`; without it `[[页面]]` cannot be typed); ② **one switch controls the whole plugin** (`Settings.editor.smart_symbols`, UI label "smart symbol completion", **on by default**; off = `配对处理()` returns `[]` = the plugin is not installed), which **replaces the two dead switches `match_brackets` / `match_markdown`** (values were stored but no code ever read them); ③ the two groups on the settings page are merged into one group with one cell. ⚠️ This batch **only touched the one test file `auto-pair.ts`** (36 → 43: 5 cases in the seventh group `[` + 2 switch cases in the tenth group); the case counts of the other 31 files are unchanged, total 813 → **820**; `docs/09` §2 / `docs/10` / `docs/05` §4.20c / `docs/03` §5.6d / `docs/04` §3.5 / `AGENTS.md` §2 were changed along with it in the same batch.

📌 **2026-09-28 (the `*` self-pairing batch, `auto-pair` 28 → 36, total 805 → 813)**: the user reported two things that day,
the second half being "write an algorithm to determine, for example, when one `*` is entered, automatically complete the other". The approach was to, in `editor/auto-pair.ts`,
**open a separate `自配对表`** (containing only `*`) + one `要补标记()` criterion (complete a pair / upgrade / skip),
**without merging it into `配对表`** (merging it in would make `要跳过` / `要删成对` / `要跳` all match it at the same time).
⚠️ This batch **only touched `auto-pair.ts`**; no other case count changed; the **total** across 32 files therefore went from 805 to **813**,
and `docs/09` §2 / `docs/10` / `docs/05` §4.20b were changed along with it in the same batch.

📌 **2026-09-27 (the "shortcuts" batch in settings, new `keymap.test.ts` with 54 cases, 512→566)**:
this batch added **two** things — a new test `keymap` (writable keybinding text + how the override table stacks onto
the menu), and adding **the `doc-typography` file to the roster**. The reason for adding it is exactly the same as for `chart-ticks` /
`instant-render`: it is present under the `tests/` directory, absent from `for`, and also absent from the case-count table in this section —
**it had never been run and never been counted**, and the gate in ⑤ **does not scan `tests/` in the root directory**,
so there was not the slightest hint. After adding it, the previous version's "twenty files, 501 cases" was off by **11** cases,
which was exactly it. ⚠️ So of the **+65** between the current number (22 files, 566 cases) and the previous version,
**The 11 entries are not newly written**; they are backfill.

📌 **Evening of 2026-09-27 (the empty-document save entry; 8 new `empty-doc-save.test.ts` entries, 566→574)**:
This one is **a test written for a single criterion**, not for a new feature — "saving an empty document must produce 0 bytes" (the user decided
that night) previously **had nothing automated watching it**, and it happens to have **two shapes** (see §5.31 ④),
one of which had been writing 7 bytes into the user's file all along. ⚠️ It goes into the **main loop** (it does not need `--alias`
and does not need `--loader:.svg=text`: it only imports `@milkdown/*` and `../src/editor/empty-paragraph`).
⚠️ **I hit a pitfall while writing this test; recording it here so I don't hit it again next time**: `preset-commonmark`'s
`paragraphSchema` is the **tuple** `$nodeSchema` (only `.node(ctx)()` can run it),
whereas **`docSchema` is not** — it is the product of `$node`, **it is itself a plugin function**
(`docSchema.ctx(...)` does `is not a function` on the spot). See the two small helpers
`跑元组插件` / `跑裸插件` in `tests/empty-doc-save.test.ts`.

📌 **Night of 2026-09-27 (the BUG-48 entry; `inline-marks` 21→37, 574→590; the same batch also fixed a
false green of "test harness and product pipeline are inconsistent")**:
All **+16** entries were added in the single file `tests/inline-marks.test.ts`, in three places: **group five** (manually built
overlay documents, testing the "typing" path) 8 entries — the nested combinations in that matrix plus **half-overlap** (highlight `[0,2)` +
superscript `[1,3)`, with the character in between covered by both layers; this is a shape markdown cannot express, and all three groups are
"the serializer splits it into two adjacent groups by itself, and the split is stable") plus one case that **faithfully pins down a known boundary**
(when the content itself is a delimiter, it does not round-trip); **group two** 2 entries (pairing guard: inline nodes do not count as boundaries +
the upstream `strong` does not count either); **group three** 3 entries (a lone tilde is not escaped, `~下~` is not rewritten into
`~~下~~`) plus a few completions of the matrix in group four.
⚠️⚠️ **The most noteworthy thing about this batch is not those 16 assertions, but why they were green at first**: that test's
`unified()` chain **never had `.use(remarkGfm)`**, whereas the product chain does (`create.ts`'s `.use(gfm)`) —
so the three assertions "`~下~` must not be rewritten into `~~下~~`" **were not testing the product path at all**, and stayed green.
After adding `.use(remarkGfm, GFM选项)` they turned red on the spot. ⚠️ **Criterion: in the harness, what `.use(remarkGfm, …)`
feeds in must be the product's exported constant `GFM选项`** (in `create.ts`'s `.config()`
`ctx.update(remarkGFMPlugin.options.key, …)` feeds the same one) — if each side writes its own literal,
changing one side will not change the other, and this test becomes self-referential again. ⚠️ The previous example of the same family is the `html-block.ts`
batch (the harness was missing one line `.use()`, see `docs/05` §4.14 ④), **same symptom: all green, while the product is broken**.
⚠️ Also recording a **counterexample**: the sentence in `docs/05` §4.14 saying "`tests/inline-marks.test.ts`'s **21** entries
stayed all green" is a **historical statement** (BUG-46 bypassed `.use()` that time), **it does not need to be changed to 37 along with it** —
it refers to the number at that time.

⚠️ **Adding a new file requires changing four places**: this section's number, the `tests/` line in `AGENTS.md` §2,
the `tests/*` registration line in `docs/09` §2, `docs/02` (the gate in ⑤ **does not scan `tests/` in the root directory**,
so a miss gives no warning at all). ⚠️ **There is also a fifth place, which the gate cannot cover**: the names in `for` above.
⚠️ That list of "never run and never counted" **has already appeared three times today** (`chart-ticks` /
`instant-render` / `doc-typography`), and all three times it was **the person adding the file forgetting this fifth place**.
After adding a test file, the easiest self-check is to **count the names in `ls tests/*.test.ts` against those in `for`**.

⚠️ **It can run on the host** (both `npx` and `node` have it); no container, no window needed.
⚠️ **It runs fast and writes no files** (except the artifact under `/tmp`).

**Why it is written this way** (the design is in the file header of `tests/math-view.test.ts`; do not change it: those points are conventions
found from the dependencies): no Editor is created, the real DOM is not touched — a real `Ctx` is used to extract **the real plugin's own node spec**,
and then that is used to build a **real ProseMirror `Schema`**. Thus "whether the source is in the content or in the attributes" and "which one
`toMarkdown` reads when saving" are **both answered by real code** (real `toMarkdown.runner`), rather than by an assumption I
wrote separately in the test. The NodeView layer is fed `tests/fake-dom.ts`; that fake DOM **does not implement layout or CSS**.

⚠️ **Do not take this as "all frontend code can be tested this way from now on"**: only **pure logic that does not touch DOM layout** can be tested this way.
React components, the editor lifecycle, and things like "does the translucency look right" still can only be checked by opening a window (§5).
⚠️ **Three places to change along with when adding frontend tests**: this file (this section's number in §6), the
`tests/` line in `AGENTS.md` §2, `docs/09` §2 (the registration line for `tests/*`; ⑤ does not scan `tests/` in the root directory,
so a miss reports no error — **a human has to remember**).
📌 **Walked through these three places once on 2026-09-26** (the time group six "insert formula block" 4 entries came in):
the two places in this document, `AGENTS.md` §2, the two lines in `docs/09` §2 (`math-view.ts` and `tests/math-view.test.ts`),
plus two places in `docs/02`. **None of the three places may be missed** — a miss gives no warning at all.
📌 **Second time the same day (group seven "loose heading" 5 entries, 28→32→38)**: walked the same path again,
⚠️ also noting the one extra place that came up this time — near `docs/05` §2.1c it says how `宽松标题显示` is attached,
**the plugin changed from a `$prose` result into a parameterized factory** (`宽松标题显示(!!readOnly)`), and that place must be updated too.
📌 **Third time the same day (`#你好` does not grow + inline `$$…$$` + inline mark hint + real icon + the space after an atom, 38→41 and four more files)**:
`math-view` rose to **41**, and the other four are newly created (`mark-hint` 18 / `math-input` 16 / `lang-icons` 14 /
`atom-space` 12). ⚠️ In this batch, two tests each pin down something that **had once gone quietly wrong**: `mark-hint`'s test is about
"the id of the italic mark is `emphasis`, not `em`" (the symptom of getting it wrong is "the hint does not appear and no error is reported"),
and `atom-space`'s test is about "repo-wide, U+00A0 may only come from the escape `\u00a0`" (other spellings would let an invisible character
slip quietly into the source). ⚠️ **In the same batch, group seven of `math-view.test.ts` changed content**: it originally pinned `宽松标题显示`
(the decoration that lays out `#你好` according to `h1`); that plugin was deleted on 2026-09-26, so that slot
was replaced with **the remaining half in the same file** — `不转义行首井号` (which previously had not a single test case).
⚠️ That group passes in a **fake** source handler, so what it pins is **this function's criterion**, not "upstream behavior has not changed".
📌 **Fourth time the same day (the space after an atom: the test went from 12 entries to 19, 101→108)**:
this one change **went through three versions of the code**, and the first two were rejected by real window testing (intercepting in the editor ⇒ that space would be
lost in the very next edit; attaching the `$remark` plugin ⇒ **the converter was never called once**, a silent no-op),
and the third version wraps `handlers.text`. ⚠️ **The test changed shape twice along with it**: the first version tested the two ProseMirror hooks
`handleTextInput` / `handleKeyDown` (12 entries); now it is a pure-function criterion plus the wrapper layer finding the previous sibling (19 entries).
⚠️ **The lesson from these three versions**: the second version's `$remark` plugin had **all tests green, `tsc` clean, no error when opening a window**,
and yet **was never called** — so the criterion for this one can only be **typing in a real window + reading the bytes on disk**; for how to run it see §5.22.
⚠️ Also changed the `§6 那 308 条` at the top of this section to **317** (the Rust count in the same batch has already risen to 317).
📌 **Fifth time the same day (the "theme colors" batch, newly created `accent.test.ts`, 14 entries, 108→122)**:
it went through the same path (the two places in this section + `AGENTS.md` §2 + `docs/09` §2 + two places in `docs/02`).
⚠️ **This file has a shape no other file has**: it does `readFileSync` to read `src/styles/theme/color.css`,
asserting that **the factory's 15 pairs of accent foreground colors** equal what `accentFg()` computes — that is,
**the test is tied to a CSS data file**. This is not fussiness; it actually caught something that time: the first version of `accentFg`
used "pick the one with higher contrast" (which looks most reasonable), and when run it clashed with the factory color table on **7 of the 15 pairs**.
⚠️ So its failure mode is **"turns red when the style batch is changed"**, not "turns red when this module is changed" — when you see it red,
first look at those 15 pairs in `color.css`; do not rush to change the test. ⚠️ Its **blind spots** are written in the file header:
**it cannot test whether `applyTheme` actually writes the variables, nor whether the settings page is wired up**;
those two things can only be checked by opening a window (§5.27). ⚠️ **Also recording an environment pitfall**: this time `cargo test --lib` reported
**4 failed**, all of them `PermissionDenied` of `/tmp/nota-settings-test-*` — the last time someone
**ran tests with `-u 0`**, they left four directories in `/tmp` with owner 524288 and permissions 0700,
after which all `-u 1000` run methods could not write into them. Clearing them fixes it. **This kind of failure looks exactly like a regression.**
📌 **2026-09-27 (the writing-statistics share image batch, newly created `share-card.test.ts` 34 entries, 122→156)**:
same path (the two places in this section + the `tests/` line in `AGENTS.md` §2 + `docs/09` §2 + `docs/02`).
⚠️ **This file's shape is again different from the others**: it is the **only** file that needs
`--loader:.svg=text` + `--alias:@=./src` (the run method is listed separately above), because the `ui/share-card.ts` it imports
imports all the way to `ui/nota-mark.ts`, and there is a line there
`import 源 from "../../src-tauri/icons/nota.svg?raw"`. ⚠️ Two pitfalls already hit are recorded here:
**① `--alias:@=./src`'s value is a relative path, so it must be run from the repository root** (running from elsewhere reports
`Could not resolve`); **② `--loader:.svg=text` cannot be omitted**; if omitted, the error is
`Unexpected "<"` — it looks like the file is corrupted, but actually esbuild just used the js loader to parse the SVG.
⚠️ Several "deliberately pinned odd conventions" in this file are recorded in the `docs/09` §2 line (0 points / exactly 1 point /
four places `text-anchor="end"` / `" Q "` only counts the `fill="none"` one); before changing `share-card.ts`,
look at that line first; do not delete the pinned ones as noise.
⚠️ It **cannot cover "what the actually saved PNG looks like"** — that can only be checked by opening a window (§5.32).
📌 **Second batch the same day (`chart-ticks.test.ts` 11 entries + `instant-render.test.ts` 17 entries, 156→185)**:
⚠️ Both numbers are **as of that moment** (`chart-ticks` later rose to **12 entries**, and the collection at the end of the day was **247 entries**;
the line for the third batch below this entry is authoritative; for current counts see the per-file table in `docs/02` §tests):
⚠️ These two files were **never registered and never run after being created** (`chart-ticks` was newly created in this batch,
`instant-render` was left by another batch on 2026-09-26). The symptom is very mild — **no one would notice even if they were not run**:
they are not in `docs/06`'s `for`, not in the `tests/` line of `AGENTS.md` §2,
not in `docs/09` §2's registration line, and not in `tools/doc-sync-check.sh`'s PAIRS,
so all three gates **were green**. ✅ This batch filled in these four places and changed that `for` to the exhaustive 8 files.
⚠️ **The two new cases in `chart-ticks` pin down something that was really missed**: `格式化数(109.5)` was once written as
`"11"` (the regex for trimming trailing zeros also ate **the trailing zeros of integers**), and the consequence was that **the numbers on the scale were off by ten times** while the chart looked
exactly the same — it was found not by tests, but by staring at the number on the vertical axis when opening a window and noticing it was wrong (§5.32).
📌 **Third batch the same day (`math-delim.test.ts` newly created 23 entries, and `heatmap` added to the registration, 185→247)**:
it tests **how many `$` an inline formula "uses"** (the user decided "keep" on 2026-09-27; the mechanism is in
`editor/math-delim.ts`, and that ⚠️⚠️ is in `docs/05` §4.6c). ⚠️ **The most valuable thing about this batch is not those 23 entries
themselves, but that it caught two places where "the test was fooling itself"**:
**①** the fake `addNode` in `math-input.test.ts` only accepted the first three parameters and **threw away** the fourth (`{data:{dollars}}`)
— the test looked like it "ran the real `runner`", but the information from that step never came out at all, so the "`$$` keep"
case **kept failing**, looking as if the product had not been changed; only after adding the fourth parameter was it correct.
**②** that file originally used the **upstream** `math_inline` spec to build the schema (`createAndFill` **silently ignores**
unfamiliar attribute names), so even without fixing ① it **would not report an error** — with the two stacked together,
"the new attribute was never carried over at all" was completely invisible in the test.
⚠️ So this batch changed that schema to **this repo's own** (`ctx.get(行内公式规格.key)(ctx)`),
and added a new class of criterion: **actually run those two plugins** (top-level `await`), then compare item by item against the
list in `nodesCtx` — because "replace in place or move to the end" (the two implementations of `extendSchema` differ)
**cannot be seen without running it**, and that is the entire reason for the comment in `math-delim.ts`.
📌 **Fourth batch the same day (`focus-summary.test.ts` newly created 34 entries, 247→281; twenty files repo-wide, 501 entries)**:
it tests **the summary after a forced focus session ends** (the user named it on 2026-09-27: "make a summary after focus mode ends;
the feature is to display the situation of this focus session, and like the ECG it also supports export"; the mechanism is in
`ui/focus-summary.ts`). ⚠️ **This file's shape is new again**: it is **not in the `for` above**,
but **also not in the same group as `share-card`** — it only needs `--alias:@=./src`, and **does not need**
`--loader:.svg=text` (the `ui/useForceFocus.ts` it imports does not touch that SVG's `?raw`).
So this batch changed the sentence at the top of this section, "there are two files not in the loop", to **three files**, and marked the sentence
"only this one test repo-wide needs them" as **outdated** (see that paragraph in this section).
⚠️ **The three things it pins are all "no error even if written wrong"**: ① **update in place in the same second rather than append**
(on the per-second path there are two sources — the timer thread's broadcast + the command's immediate receipt — and colliding in the same second is normal;
appending would make the curve's horizontal axis denser than real time, and "how dense" is exactly what this curve is meant to convey); ② **when thinning out, take
the one with the larger balance** (averaging would round off the two sharp corners of "drained empty / filled full"); ③ **the denominator of the focus rate is
"focus + away"** (counting the period when the alarm was frozen into the denominator amounts to lowering the focus rate because "the alarm went off",
whereas the alarm is precisely evidence that he **came back**). ⚠️ Two other groups pin **wording conventions** rather than arithmetic:
the card's third cell is "**alarm count**", not "alarm" (`small` is a bare string and **cannot express singular/plural**;
the English side would print `Alarm 1 times` — it really was printed, see the batch in §5.28), and the headers of the three cells
**are all four characters** (three cells side by side; differing lengths look misaligned).

📌 **Late night 2026-09-27 (the BUG-51 entry: new file `table-input.test.ts` 39 entries, 590 → 633)**:
**① A new file requires changing five places** (this section's `for` and its entry-count table, `AGENTS.md`, `docs/09`, `docs/02`).
⚠️ This time I checked against `ls tests/*.test.ts` and only then discovered that **the `for` above was missing four files** (`slash` / `doc-typography` / `empty-doc-save` / `table-input`); now filled in.
**② Counting entries cannot rely on only one kind of summary line**: of the twenty-four files, eighteen print `通过 N 条`, and the three files `math-input` / `atom-space` / `empty-doc-save` print `N 过 / M 败` — this round I first counted with one form and **silently undercounted by 46 entries** (587 instead of 633), and nearly wrote that into the document again.
**③ Several files must be run from the repository root**: `atom-space.test.ts` has an assertion where `readFileSync` reads the source of `src/editor/atom-space.ts` ("U+00A0 may only come from `\u00a0`"); **change the cwd and the file cannot be read, and that entry shows as "failed"** (this round I ran it once under `/tmp` and got nervous for nothing).
**④ This file's criterion only covers "whether a line of text counts as a table row"**: whether typing it in a real window creates a table is **another path** (how `prosemirror-inputrules` assembles the match string), so the half of the manual check in §5.36 cannot be skipped — BUG-51 itself was "thirty-nine unit tests all green, real window does not move at all".

📌 **2026-09-27 (the extra `\|` at the start of the line: new file `table-pipe.test.ts` 24 entries, 633 → 657; same batch Rust 505 → 559)**:
**① A new file requires changing five places**, as usual (this section's `for` and its entry-count table, `AGENTS.md` §2, `docs/09` §2 and `PAIRS`, `docs/02`).
⚠️ Also **cleared those three duplicate tails** (`slash` / `doc-typography` / `empty-doc-save` were each written an extra time in `for` above) — duplicates do not report an error, they just run for nothing, and they are exactly the fingerprint of "this string was copied by hand".
**② Counting entries tripped up again this time, with a different symptom from last time**: this round I first counted by `通过 N 条` and got **488 instead of 657** — two errors stacked together: `tail -1` took the **second** number in the summary line (`通过 24 条，失败 0 条`'s `0`), and this round's summary lines had **three** forms (`通过 N 条，失败 0 条` / `通过 N，失败 0` / `N 过 / M 败`). ⚠️ **The reliable way to read it: look only at the last non-empty line of output and take its first number** — this holds for all three forms (the recomputation script is in item ⑤ of the 📌 below).
**③ The criteria for this one are extremely tight** (the root cause is the backslash before the line-start `|`, coming from the unsafe table of upstream `mdast-util-gfm-table`): only when "this paragraph can physically occupy only one line" do we **remove** the backslash (⚠️ saying it backwards amounts to "only add backslashes to single-line paragraphs", which is exactly the root cause; changed 2026-09-29); in `tableCell` it is never touched—the rationale and the residue are written in the `src/editor/table-pipe.ts` file header. ⚠️ **In the test you must yourself pass in `mdast-util-to-markdown`'s `defaultHandlers.text` as the "original text"**; not passing it means you also skip the upstream escaping, which creates the illusion that "the cell is split into three cells" (this really happened this time, see item 1 in the `tests/table-pipe.test.ts` file header).
**④ The four gates do not include `cargo test`—this one really caused trouble today**: when unifying the UI wording to "拓展", an assertion message of a `#[test]` in `src-tauri/src/lang.rs` also changed the **variable name** (`插件兜底`) to `拓展兜底`, so `cargo test --lib` **failed to compile** (`cannot find value 拓展兜底 in this scope`), while the four gates (two `tsc` + `i18n-check` + `doc-sync-check`) were **all green**—none of them touches Rust. ⚠️ **If you changed a Rust file containing `#[test]`, you must run `cargo test --lib` yourself**, don't wait until before committing.
**⑤ The script for recounting the number of files** (used on-site this round, pure `bash` + the existing `esbuild`, no packages installed):

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
total=0
for f in tests/*.test.ts; do
  n=$(basename "$f" .test.ts); flags=""
  case "$n" in share-card) flags="--alias:@=./src --loader:.svg=text";; heatmap|focus-summary|keymap) flags="--alias:@=./src";; esac
  npx esbuild "$f" --bundle --platform=node --format=esm $flags --outfile=/tmp/$n.mjs >/dev/null 2>&1 || { echo "$n 构建失败"; continue; }
  out=$(node /tmp/$n.mjs 2>&1); code=$?
  cnt=$(echo "$out" | grep -v '^[[:space:]]*$' | tail -1 | grep -oE '[0-9]+' | head -1)
  echo "$n $cnt exit=$code"; total=$((total + cnt))
done; echo "TOTAL $total"     # 25 份、657 条、每份 exit=0
```

📌 **2026-09-30 (item 90: `heading-on-enter.test.ts` new file, **changed twice that day**, finally 19 entries; file count 32 → 33, total 820 → 839)**:
**① This one tests "scanning + what decoration to apply", not the plugin itself.** In the end these 19 entries fall into four groups: **which ranges
to scan** (`算装饰条目(doc, strict)`, asserted by position) / **blocks that are already headings no longer enter decoration** (this entry
is the entire criterion for "is it done or not") / **the strict tier must not recognize `#你好`** / **all entries are treated alike** and get the same
class name. ⚠️ It only reads the document and does not touch the view, so no real editor is needed; but **it needs a real Schema**
(`doc/paragraph/text/atom/heading` + `strong` markers), because the criteria are computed by position, and fake objects won't fool it.
⚠️ **And precisely because it does not touch the view, it cannot prove that "pressing Enter really creates a block and really opens the next paragraph"**—that function needs a
real `EditorView`, which can only be measured by opening a window, see §5.39.
**② The two rounds that day landed in completely different places, don't mix them up**: the first round (the 09-29 evening report line "while typing, don't enlarge first") tested
"the paragraph being written is not enlarged first" (`待装饰` has `待成块`/`级数`, `建装饰集` takes a `正在写的段`
parameter); the second round, the user's line "**similar to `# 你好`. That is, without pressing Enter it only shows bold, and pressing Enter turns it into a heading.**", overturned that
whole path (`docs/05` §4.9c), and the test was rewritten accordingly—`待装饰` shrank to `{起, 止}`, that parameter is gone,
and only one class name remains.
⚠️ **Two pitfalls were hit in the first round and are still there in the second**: `.join()` by default joins with commas (the assertion writes spaces, so
always `.join(" ")`); and **don't write the judgments of the two tiers in the same assertion** (once written wrong, the other group also goes red,
looking like two bugs).
⚠️ **The conclusion of that `#   标题` in the first round is reversed this round**: back then, based on the local `/^(#{1,6}) /`, "the extra
spaces count as body text" (so "body text starts at position 3"); now the criterion is switched to `atx.ts::atxPrefix` (`\s*` greedy),
**the three spaces count entirely as prefix**, and body text starts at position 5. Don't copy the old draft's conclusion.
**③ This one is another example of "adding one file requires changing five places", and both rounds changed them** (this section's `for` and the entry-count table, `AGENTS.md` §2,
`docs/09` §2 and `tools/doc-sync-check.sh`'s `PAIRS`, `docs/02`). ⚠️ Incidentally, this section's `for`
loop's list of names was checked again (`ls tests/*.test.ts` compared file by file), and after checking it is **33 files**—the four that need an extra
switch (`share-card` / `heatmap` / `focus-summary` / `keymap`) are not in `for`, each has its own
separate command.
**④ For the real-window pass see §5.39**—⚠️ that section's six frames were taken in the **first round**, and among them the criterion for step ⑤ has been reversed,
**the second batch was not re-shot** (the warning at the start of the section says which frames are still usable, and which step of the new appearance has not yet been measured).

---

## 7. Before committing

The table in `docs/09` §6 is this section; **it counts as done only when all four pass**:

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
bash tools/doc-sync-check.sh                                          # 文档同步 + 行数上限
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test          # §6
podman exec -u 1000 -w "$PWD" tauri-dev npx tsc --noEmit
podman exec -u 1000 -w "$PWD" tauri-dev npx vite build
```

⚠️ **Passing the first three does not mean the semantics are correct.** `doc-sync-check.sh` is heuristic and only catches structural drift
(line count, mtime, whether references exist); **it cannot catch "the semantics written in the document are wrong"**. The categories it cannot filter out
are listed in `docs/09` §5.

The settings description tooltip lives in its own `src/ui/settings/HelpDot.tsx`
module; the document-sync registry tracks it separately from
`src/ui/settings/primitives.tsx`, which re-exports it.

### 5.30 ⚠️⚠️ The frontend uses the **dev server URL**, not `dist/` (corrected on the evening of 2026-09-27)

⚠️ **This section was written wrong once on 2026-09-26**—the original line was "running the binary directly uses `dist/`, so after changing the frontend you must
`npm run build`", **the conclusion is reversed**. The incident itself was not misremembered (after changing things in `src/` and restarting the instance,
the behavior did not change at all); what was wrong was the **attribution**. Below is corrected according to the three criteria measured on the real window on the evening of 2026-09-27,
**the wrong line is kept at the end of this section, so that next time we don't reason from it again**.

**Symptom**: after changing things in `src/` and restarting the instance, **the behavior did not change at all**. It looked like "the code is written wrong",
so we went to change the code—and made it more wrong. At the time three probes were planted in a row (one `getMarkdown` early return, two
serialization branches), **none of them appeared in the artifact**, and only then did we go back to investigate this matter.

**Root cause: the real switch is a Cargo feature, not the build profile**—`custom-protocol`:

- `tauri-2.11.6/build.rs`：`let dev = !has_feature("custom-protocol"); println!("cargo:dev={dev}")`；
- `tauri-build-2.6.3::is_dev()` reads exactly this `DEP_TAURI_DEV`;
- `tauri::is_dev() = !cfg!(feature = "custom-protocol")`；
- `manager/mod.rs::get_app_url`: `#[cfg(dev)]` goes through `devUrl`, otherwise it falls to `frontendDist`, then falls back to `tauri://localhost`.

⚠️ **This repo's `src-tauri/Cargo.toml` has no `[features]` section at all** (`strings` also corroborates: the compiled
binary carries `http://localhost:5273`) ⇒ `custom-protocol` never lights up ⇒ `cfg(dev)` is **always true**
⇒ **both the debug build and the `--release` build connect to `devUrl`**, **with no relation whatsoever to `dist/`**.

**Three criteria reproducible on the spot** (all read-only):

```sh
ss -tnp | grep 5273                             # 实例的 WebKitNetworkPr 与 [::1]:5273 是 ESTABLISHED
curl -s http://localhost:5273/ | head -5        # 回来的是 dev HTML：里面看得见 /@react-refresh、/@vite/client
grep -o 'assets/index-[^"]*' dist/index.html    # dist/ 那份引用 /assets/index-<hash>.js，与上面不是同一个文件
```

⇒ **For the bare binary to start, vite must be listening on 5273** (`vite.config.ts`'s `strictPort: true`
pins this port, `package.json`'s `"dev": "vite"`). It is **not** "must `npm run build`".

⚠️ **Then how did the 2026-09-26 incident trip us up?** At the time none of the three probes planted were in `dist/assets/*.js`—
**that only proves "the build never ran"**, it does not prove "the old behavior on screen was caused by the old package". The cause of that incident has not
been reproduced again to this day, so **stop using "it uses `dist/`" to explain any "changed but didn't take effect"** (the `tsc` below
blocking the build is real though, check it first).

**The half that still holds (`tsc` can block the entire build)**: `npm run build`'s script is **`tsc --noEmit && vite build`**.
`tsc` fails ⇒ **`vite build` does not run at all** ⇒ exit code is non-zero, `dist/`'s timestamp does not move at all.
At the time we removed a line of `.use(...)` but forgot to remove the corresponding `import`; `tsc` reported TS6133 (declared but never used),
**the entire build was blocked**, while on screen only the words "build failed" were visible,
and `dist/` was still the previous version—so the two sides of the "A/B experiment" were actually running the same code.

**Self-check (make it a habit)**:

```sh
curl -s http://localhost:5273/ | grep -c '@vite/client'   # 1 = dev 那份在听着，屏幕上就是它
npm run build                                             # 类型闸门 ＋ 打包产物（发布/打包才需要）
```

`package.json` uses an override to pin the transitive dependency `source-map-js` to **1.2.2**, fixing the event-loop
DoS high-severity item. `npm audit` still has 6 low entries, from KaTeX / Mermaid / remark-math; upstream currently has no
non-breaking upgrade path, so we cannot force a major version bump just to clear them.

**2026-11-07 single-instance transport:** the old `\0nota-mcp\n` session frame
was removed together with the public `--mcp` entry. The Unix socket now carries
only path frames. Authenticated developer access uses Host Control on a separate
HTTP listener.

**2026-11-08 Chromium geometry smoke:** `NOTA_E2E_ONLY='language picker'
npm run test:e2e` mounts a real code block and compares the language picker's
`getBoundingClientRect()` against the painted code-block bottom edge. This is
the focused WebView2-equivalent check for the Windows-only detached-picker
regression. Result: **1/1 passed**; the top gap was within the 1.5px tolerance.

**2026-12-12 bare-fence entry smoke:** `NOTA_E2E_ONLY='bare fence' npm run
test:e2e` types three backticks, presses Enter, types one character, and checks
that the caret is inside the new code block. The DOM-free companion is the
"只输入围栏再回车" case in `tests/code-block-editing.test.ts`; that suite now
records **43** cases. Result: **1/1 passed** in Chromium. The same batch adds
`NOTA_E2E_ONLY='extended inline HTML'`, which mounts a sanitized HTML block and
checks that `bdo` / `cite` / `dfn` / `rp` / `rt` / `ruby` / `strike` / `time` /
`tt` / `wbr` survive together with their `dir` and `datetime` attributes.
Result: **1/1 passed**.

**2026-12-25 inline-math arrow and code-spacing smoke:**
`NOTA_E2E_ONLY='ArrowUp and ArrowDown move from inline math' npm run test:e2e`
opens inline math on both soft-break lines and separate paragraphs, presses
ArrowUp/ArrowDown, and verifies focus returns to ProseMirror on the expected
line. `NOTA_E2E_ONLY='code blocks keep equal top and bottom spacing' npm run
test:e2e` mounts a code block between paragraphs and verifies `30px` top and
bottom margins with equal measured gaps in the default, Adwaita, and GitHub
document themes. Both focused Chromium runs pass **1/1**. The full WebKit E2E
passes **31/31**, covering the same two scenarios plus Markdown paste with
soft newlines, escape roundtrips through source mode, plain-text soft newlines,
keyboard undo of paste, `\LaTeX` suggestion availability, and suggestion arrow
selection before line movement. Focused
`NOTA_E2E_ONLY='inline LaTeX suggestions consume arrows before moving lines'`
and `NOTA_E2E_ONLY='the LaTeX limits suggestion renders an operator example'`
pass **1/1** in Chromium. ⚠️ After rebuilding and syncing
`node_modules/@nota-md/core`, restart the Vite dev server: its module graph
caches Core CSS/JS transforms and can keep serving the old code block margin.

**2026-11-14 large-document export fixture:** `tests/fixtures/cathedral-bazaar/`
contains the complete official Markdown conversion of *The Cathedral and the
Bazaar* (630 lines, about 104 KB), including its title, author, version,
copyright, license, abstract, and all published sections. Its 16 headings,
emphasis, links, quotations, lists, and inline code are pinned by
`tests/cathedral-bazaar.test.ts`; the
focused E2E runs the real `exportHtml` print path and checks both structural
completeness and a 15-second export budget:

```sh
NOTA_E2E_ONLY='Cathedral and the Bazaar' npm run test:e2e
```

Result: **1/1 passed**. The fixture is test-only, is not bundled into the
application, and carries its source and Open Publication License 2.0 provenance
in `NOTICE.md`. This document is a large-prose performance fixture, not a
general Markdown feature showcase.

⚠️ To confirm "whether the version on screen is the one I just changed", **look at the 5273 URL, don't go digging through `dist/`**.
Conversely, to confirm "whether my version is in the packaged artifact", only then look at `dist/` and `npm run build`'s exit code.

⚠️ **The original wrong line of this section** (kept as a counterexample): "**running the binary directly = use `dist/`**; to skip the build you
can only use `npm run tauri dev`". The truth is the opposite: **the bare binary connects to the dev URL**, so
"vite not listening on 5273" is the reason it fails to start / shows a blank screen, not "not running `npm run build`".

### 5.31 Verifying "empty paragraphs don't write `<br />`" and "backspace at the start of a heading line" (2026-09-26 second round)

Both of these must be **actually typed in the editor**; you cannot open an existing file—the reason is as follows.

**① Empty paragraph**

⚠️ **Counterexample trap**: opening a **file** whose content is `甲\n\n<br />\n\n乙` and then saving it
**cannot test it**—the parser-side `remarkPreserveEmptyLinePlugin` strips that line's
`<br />` at load time, so the document has no empty paragraph at all. **You must type it out in the editor**:

```sh
xdotool type "甲"; xdotool key Return; xdotool key Return; xdotool type "乙"
xdotool key ctrl+s
od -c <文件>          # 期望 甲\n\n乙\n —— 出现 <br /> 就是没生效
```

**② The empty-document side must also be verified**, and **you must look at the right pane of the split view**:

```sh
: > 空.md             # 真正的 0 字节（新建文档就长这样）
# 打开它，看右栏
```

- Right pane shows "Write your Markdown here…" = normal;
- Right pane **stuck at "正在准备编辑器…"** (possibly only a residual image) = **serialization crashed**.
⚠️ This failure **does not pop up an error box**, the left pane is still fine, and it only shows in the right pane—looking only at the left pane will miss it.
The corresponding stack is `mdast-util-to-markdown` root handler's
  `undefined is not an object (evaluating 'node.children.some')`。
- Type one more character, delete it, `Ctrl+S`: the file should be **0 bytes** (not `<br />`).

**③ The correct way to do A/B** (this batch hit the pitfall twice):

When removing `.use(X)` you **must also remove `X`'s `import`**, otherwise `tsc --noEmit` reports TS6133
and blocks the entire build, `dist/` does not move, and both sides of the A/B become the same code (see §5.30 for details).
**After each change, first check whether `dist/assets/index-*.js`'s timestamp has changed**, then start.

**④ ⚠️⚠️ "Saving an empty document" has **two shapes**, and the criterion in ② only covers one of them (2026-09-27)**

The user decided on 2026-09-27: **saving an empty document must write 0 bytes**. But ②'s line "type one character, delete it, `Ctrl+S`
should be 0 bytes" only covers the first path below; the other one has always been **7 bytes**:

| What the empty document looks like | Which path it takes | Previously written | Now |
|---|---|---|---|
| The paragraph **has no children of its own** (**a newly created document** looks like this, or the whole document has only one empty line) | `empty-paragraph.ts`'s "bodyguard" placeholder | **`<br />` + newline = 7 bytes** | **0 bytes** |
| The paragraph contains an **empty text node** (typed a character then backspaced it away) | The normal `state.next()` (paragraph is skipped) | 0 bytes | 0 bytes |

⚠️ **The 7 bytes show up in the UI**: the status bar therefore reads "1 words **7** characters 2 lines"
(the character count is computed from the body text, showing it really entered the document). This is exactly how the 2026-09-27 window-opening round discovered
the pending-decision item hanging in `docs/07`. **The fix is one character**: the placeholder node's value `"<br />"` → `""`
(`empty-paragraph.ts`, which says why it cannot be changed to "add nothing"—that would throw on the spot
`Cannot read properties of undefined (reading 'some')`）。

**Verify it this way** (two legs, both must be walked):

```sh
# ① 不开窗：新增的 tests/empty-doc-save.test.ts（8 条，跑法见 §6.3）
#    两种形状 + "一个 <br /> 都不许漏出来" + "空文档序列化不抛错" 都钉在里面
# ② 开窗：新建文档 → 直接 Ctrl+S → od -c 那个文件 → 期望空（0 字节）
#    再看状态栏：不该再出现「1 words 7 characters」
```

When removing `.use(X)` you **must also remove `X`'s `import`**, otherwise `tsc --noEmit` reports TS6133
and blocks the entire build, `dist/` does not move, and both sides of the A/B become the same code (see §5.30 for details).
**After each change, first check whether `dist/assets/index-*.js`'s timestamp has changed**, then start.

### 5.29b Verifying the "round" of "writing statistics" (2026-09-26 second round, **headless + window-opening each once**)

The user's original words in the second round: "The ECG references a sports watch's workout record. There is a start, pause, and stop."
This batch changed the plugin from "runs as long as the panel is open" to **four explicit states** (`idle` / `running` /
`paused` / `done`), and the panel gained five buttons "开始记录 / 暂停 / 继续 / 终止 / 再来一轮".

**① The headless pass (the main one)—`tools/stats-state-test.lua`**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev lua tools/stats-state-test.lua
# → ALL PASS（203 条断言，几毫秒）
#   ⚠️ 断言数**脚本自己报**（2026-10-07 起：末尾那行 `ALL PASS（N 条断言）`）。
#   组数仍然是数出来的：`grep -c '^-- ('`。以前连断言数也得数（`grep -c '^  ok'`），
#   而"数法"每批各不相同——同一天两处写下的数就对不上过，所以改成让它自己报。
```

⚠️ **Must be run from the repo root** (the script computes paths from its own location), and after the plugin was split out on 2026-09-27 into
`plugins/stats/ticks.lua`, the script gained a line at the top: `package.path`: the host's `require`
is **in the sandbox** (only searches within the plugin's own directory), while what runs here is **real Lua `require`**, and without adding
the search path yourself it reports `module 'ticks' not found`. The same place also cleared `package.loaded.ticks`
—in the sandbox each loaded plugin is a new Lua (`lua/mod.rs` once `硬化的_lua()`),
the cache never crosses instances anyway; if not cleared, the second instance gets the first instance's module that already has translations bound.
⚠️ On 2026-10-04 the plugin was split twice in one day (the panel redesign's `cards.lua`, the Δt cell's `share.lua`),
so that cache-clearing list is now **five lines** (`ticks` / `long` / `ledger` / `cards` / `share`)
—⚠️ **every time you split out a `.lua` you must come back and add a line**; the symptom of missing it is "two instances cross-contaminate"
(`T`'s stub gets bound by someone else).

⚠️ **Why the main one is this rather than window-opening**: this batch's behavior is all about "**how time advances**", and
`GAP_MS` (15-second gap) and `MIN_SPAN_MS` (no data for 10 seconds) are two branches **that cannot be set up by hand-clicking**
—that would require clicking with a stopwatch. After stubbing out `nota` the clock is advanced by the test itself, so every branch can be set up precisely.
It covers: the four-state buttons, accumulation of this round's word count/duration, **auto-pause on document switch**,
**typing during pause does not count**, **a gap only accumulates and does not record a point, so it does not count toward the peak**, termination settlement,
`done` no longer accumulating, clearing on another round, and **the big number freezing during pause**.

⚠️⚠️ **The line `i18n.text` in the stub used to always return `nil`** (the plugin's `T()` falls back to the
original text when it cannot get a translation), so the assertions were written in Chinese—and after the plugin on 2026-09-28 was changed to "**write the English original in code, put Chinese into
`lang/zh-CN.toml`**", `T()` fell back to **English**, so those Chinese assertions **silently rotted entirely**
(**67 FAILs**, nobody noticed for a long time: it is not among those four gates). **On 2026-10-04 it was changed so the stub really reads that table**
(`read_lang()` parses `"原文" = "译文"` lines): the Chinese in the assertions is from then on evidence of two things at once—
"this original text is in the table" and "the translation is exactly this line". ⚠️ Conversely: **changing the copy (English original or translation) must change this test in the same batch**,
and **if the table is missing an entry, this goes red on the spot**.

⚠️⚠️ **It caught on the spot a bug that window-opening could not see**: the big number should freeze during pause, but the first version was written as
"use the computed value if it can be computed", and during pause no samples were deleted and the sliding window was computed by `now`, so that number
dropped on its own right before the user's eyes (measured in the window: 69 → 53, still dropping). That window-opening frame looked "normal"
—**this kind of bug is only visible when you lay out the two timelines side by side**. Test section (10) is its regression test.

**② The window-opening pass (covers "is it drawn correctly")**

Run the same way as §5.29 (isolated `XDG_*` + Xvfb :95 + `import -window root`). What this pass looks at is
what the headless test cannot cover: **layout, copy, button appearance**. Take one screenshot of each of the four screens:

⚠️ **Those four screens from 2026-10-04 are obsolete** (the layout was entirely replaced, see below); the current four screens are:

| Screen | What should be seen |
|---|---|
| `idle` | ① **The "长期记录" heatmap + that plain-language line** (⚠️ from 2026-10-07 **even an empty ledger is drawn**: a whole patch of empty cells + "最近 8 周，你在 0 天里写下了 0 个字"—previously with no ledger the whole block was not emitted) ② **Four lines of small text, all 0** (本轮写了 0 字 / 记录时长 0 秒 / 峰值速度 0 字/分钟 / 速度窗口 最近 N 秒) ③ A line "还没开始。按「开始记录」，这一轮写了多少字、用了多久、什么速度，就都算起来了。" ④ **One** blue "开始记录" ⑤ **The "写作记录" this-round card is present, the big number reads `0`, the curve is empty** (small text "本轮 · 0 字 · 0 秒") ⑥ The line below "整份文档 N 字" ⑦ The last gray line "只在面板开着的时候记录。" ⚠️ **①②⑤ were added on 2026-10-07** (the user's two original lines: "默认手表界面哦" + ""长期记录"也要默认显示哦"): this screen used to have only one explanatory line + one button, now **it is the same dial as when running, just with all numbers at 0** (a real watch also shows 00:00 when powered on) |
| `running` | ① Heatmap ② Three lines of small text (本轮写了 / 记录时长 / 峰值速度) ③ "暂停" + "终止" ④ **Three cards**: this round (big number = last **Δt seconds**, a **per-second** narrow curve in the card) / today / long-term + the summary line below + "制作本轮分享图" "制作今日分享图" |
| `paused` | Same as above, but this round's big number **stays frozen**, plus a line "已暂停。这期间打的字不算进这一轮——按「继续」接着算。", the switch becomes "继续" |
| `done` | This round's card's big number switches to the **whole-round** average, the curve in the card switches to the **whole-round per-minute** one, the switch becomes "再来一轮", "终止" disappears |

⚠️ **The criterion is "one record, one rounded box"**: the three cards' outer frames, rounded corners, the round icon on the left (this round = stopwatch /
today = calendar / long-term = grid) and the summary line below are all things newly added in this batch—**the headless test cannot
test any of them** (it only looks at fields), so this pass must open a window.

⚠️ **Clicking buttons only needs correct coordinates, not focus** (mouse events are dispatched by coordinate, §5.10); but **typing needs focus**,
and **none of the three input-method variables can be missing** (§5.11 pitfall three), otherwise the Chinese typed into `xdotool type`
gets eaten by `fcitx5`.

⚠️ The window position may differ each time it starts (this time it was `150,70`). **Measure the center of tabs/buttons before using them**:
crop a strip of the screenshot and enlarge it (`magick 截图.png -crop 300x34+X+Y +repage -scale 400% 出.png`),
and aim by eye. The first time this batch clicked a tab, it **clicked on the blank space between two tabs**, looking like "clicked but no response".

⚠️ **When the curve has "not a single sample point / the span is 0" it is a horizontal line pressed onto the centerline + a block below
Area fill** (`PanelBody.tsx`'s `跨度 > 0 ? … : 0.5` — that is deliberate: "stays flat all the way"
must not be drawn as "dropped to zero"). At first glance it looks like "a whole pink block was painted" — **read that comment section before changing it**.

---

### 5.29c Verify the "Δt speed window" cell (2026-10-04 sixth round, **both passes finished**)

User's exact words: "Count typing speed, not globally — it should count the number of characters typed within a certain delta t.
This delta t can be changed on the extension's settings page, default 5 seconds. It should be a slider, selectable from 1 second to 1 minute."

This batch changes **how far back the big number looks**: the previously hard-coded 60 seconds is replaced by a settings cell (drawn by the host on
the "Settings → Extensions" page as a slider). **Both the headless pass and the windowed pass have finished** (see ②),
and the criteria are no longer empty.

**① The headless pass (run, green)**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev lua tools/stats-state-test.lua   # → ALL PASS（24 组 / 203 条）
```

The newly added group (24), four subsections, all verify **the "host writes, plugin reads" cell** — it does not need a window, because
"dragging the slider" in the test is just **swapping in a different settings table and pushing another shot**:

| Subsection | What is set up | Pinned criterion |
|---|---|---|
| (24a) | At the same moment, push one shot each with a 5-second / 20-second window | The reading **changes on the spot** (this cell must not cache); the stopped screen reads the frozen value `0`, not a freshly computed one |
| (24b) | Settings table contains `0` / `999` / `"五秒"` / `12.4` / `20.6` / absent entirely | All clamped into 1..60 and rounded (`0`→1, `999`→60, `"五秒"`→5, `12.4`→12, `20.6`→21); **when `nota.settings` is absent, fall back to 5 seconds**, and that screen's field block is still emitted |
| (24c) | Δt = 60 and Δt = 5 (default) once each, with the sample span deliberately shorter than the window | The threshold is **`min(Δt, 10 秒)`**: the 60-second tier produces a number after 10 seconds (not "must wait a full 60 seconds"), the 5-second tier produces a number after 5 seconds (not "must wait 10 seconds") |
| (24d) | `opts.settings` not provided at all | Goes through `DEFAULT_WINDOW_S`, no error — **not a single old test was broken by this cell** |

⚠️ **"This cell must not cache" is deliberate**: after writing settings, the host sends a `nota:plugin-panel`
(meaning "time to re-pull"), but that message **only arrives when the user drags the slider** — it does not arrive on plugin restart or when the user
hand-edits the settings file. So the plugin side **re-reads on every shot** (`window_ms()`); with caching, problems like "no reaction after
hand-editing the file" would stay hidden forever.

⚠️ **Changing the copy must change this in the same batch**: this batch added three sentences to `lang/zh-CN.toml`
(`Speed window` / `last %d s` / that help line), which are referenced both by the panel row (`cards.lua`'s
line 4) and by this test's assertions — one missing entry in the table turns this red on the spot.

**② The windowed pass (✅ finished on the night of 2026-10-04, all four passed)**

How it was run: Xvfb `:94` started in the container (`Xvfb :94 -screen 0 1400x900x24`, the host has no Xvfb),
`podman exec -u 1000` with `DISPLAY=:94`, `GDK_BACKEND=x11`,
`XDG_RUNTIME_DIR`/`XDG_CONFIG_HOME`/`XDG_DATA_HOME` all three **pointed at `/tmp/nota-vis-窗口/`**
(⚠️ isolating only `XDG_CONFIG_HOME` is not enough: the single-instance socket lives in `XDG_RUNTIME_DIR`,
without isolation the new instance would go find the Nota you are using), `GTK_IM_MODULE=gtk-im-context-simple`,
`XMODIFIERS=@im=none` (⚠️ without these two, the host's fcitx5 takes over this screen and `xdotool type`
types out a string of Chinese characters). Screenshots are taken on the host (`DISPLAY=:94 magick import -window root`),
keystrokes use `xdotool` in the container. The settings page is `Ctrl+,` (`file.preferences`, that entry is pushed outside the scroll area in the File menu
and cannot be clicked — **use the shortcut**).

| # | What is set up | What was seen |
|---|---|---|
| ① | Open "Settings → Extensions", scroll to the writing stats row | An **extra row** appears below: title "Speed window", small text "Writing Stats" (which extension declared it), that help line, a slider, and the reading "5s" on the right — **the default is 5** ([image](/tmp/nota-extpage2.png)) |
| ② | Drag the slider to the far right, then back to the far left | The reading goes **60s → 1s**, no restart needed throughout; each drag immediately writes `~/.config/nota/plugin-settings/nota.stats.toml`'s `window_seconds` to disk (written as `60.0` / `1.0`, **a floating-point number** — Lua only has double, see `docs/13` §10.1); close the settings page and reopen it, the slider is still at 1s (showing it was read back from the file, not retained UI state) |
| ③ | Start recording → type a string → stop and wait 5 seconds | With Δt = **1 second**, after stopping the big number immediately drops to **0 words/min** (showing "Speed window: last 1 s"); change the window to **60 seconds**, type the same way and stop for the same 5 seconds, the big number is **30 words/min** ("last 60 s"). **This is the effect this cell is after**: the smaller the window, the jumpier; the larger, the flatter |
| ④ | Use an editor to change that file to `window_seconds = 999` | The panel still produces numbers, the field block reads "last **60** s" — **clamped to the upper bound, no blank screen** |
| ④b | **Delete** that line, restart Nota | The panel works as usual, the field block reads "last **5** s" — **fell back to the default** ([image](/tmp/nota-restart3.png)) |

⚠️ **④ has a precondition that must be stated clearly**: this cell **re-reads on every shot** (`window_ms()`), but what it reads is
**the settings table in the host's memory**, not the disk every time. So **hand-editing the file without restarting the plugin does not take effect**
(the on-disk copy is read only once at plugin load). In ②, "close the settings page and reopen, the slider is still at 1s" holds because
the slider-dragging path goes through the host's own write interface, which is already synced in memory. This also applies to the headless pass
(in the test it is just "swap in a different settings table and push another shot") — **do not read it as "editing the file takes effect immediately"**.
⚠️ Item ④ is **deliberately picking nasty input**: that file is plaintext and the user can change it at any time (`docs/13` §10.1).
⚠️ Both readings on the panel (the small text in the field block, the big number) only appear **after recording is started** — on an empty panel
they cannot be seen.

---

### 5.32 Verify "ECG share image (two scope tiers)" and "horizontal/vertical ticks" (2026-09-27, **window opened, PNG bytes read from disk**)

The user's two sentences that day: "**Sharing should support the full-day state, and should also support the state of a particular recording**" and
"**Also the horizontal and vertical axis ticks need to be labeled, currently there are none**". The code half was finished that day,
**this section is the UI criteria owed from that batch** (`docs/07` item 65 third round says "⚠️ windowed visual inspection not yet done,
this batch's UI criteria are empty, recorded honestly here" — this section fills that in).

The run method is the same origin as §5.29: **Xvfb in the container** (`Xvfb :95`, `xdotool` also only exists in the container),
**screenshots taken on the host** (`/tmp/.X11-unix` is the same on both sides, `DISPLAY=:95 magick import -window root`),
isolated `XDG_CONFIG_HOME=/tmp/nota-vis/config`, `XDG_DATA_HOME=/tmp/nota-vis/data`.

⚠️ **Two things easy to forget**: ①`GDK_BACKEND=x11` + `WAYLAND_DISPLAY=none` (otherwise cannot connect to Xvfb);
②**the three input-method variables** (`GTK_IM_MODULE=gtk-im-context-simple` / `XMODIFIERS=@im=none`),
without them the Chinese typed by `xdotool type` gets eaten by the host's `fcitx5`. ⚠️ This batch **does not need typing**
(`days.txt` already has that day's row), so only clicks are used.

**① Two scope tiers: both buttons present, and both carry `needs`**

Next to "Start recording" on the panel is "Make today's share image"; clicking it brings up the **today** card
(the three cells are "34 characters written today / today's duration 1:42 / today's peak 2038 characters/min", the line under the title is
"Today, you wrote 34 characters"). This round that button only appears on the `done` screen (§5.29b's four screens).

⚠️ **One "absent when it should be absent" verified**: when this pass's instance has **no ledger yet for the day**, "Make today's share image"
**does not appear at all** (not greyed out). Both buttons' `needs` genuinely take effect.

**② Saving: real file, real dimensions, real bytes**

| Scope | Pressed in the UI | Written to disk | Dimensions | Bytes |
|---|---|---|---|---|
| This round | "Make share image" → "Save as image" | `nota-stats-round-<时间戳>.png` | 1080×1350 | **128,634** |
| Today | "Make today's share image" → "Save as image" | `nota-stats-day-2026-09-27.png` | 1080×1350 | **113,050** |
| Today | Same as above → "Copy to clipboard" | `image/png` in the clipboard | — | **113,050** (**byte-for-byte identical** to the previous row) |

⚠️ The **default filename** in the save dialog is exactly the one the plugin suggested (`nota-stats-day-2026-09-27.png`),
so the whole chain "suggested name → sanitize → lands as filename" went through in a real window.
⚠️ **The clipboard row is the most valuable cell this time**: it proves "preview / save / clipboard **are the same function**"
— not an indirect judgment like "the preview looks right to me", but **two byte sequences completely equal**.
⚠️ The clipboard was read with `xclip -selection clipboard -t image/png -o` in the container (`TARGETS`
really lists `image/png`). ⚠️ **Only the byte count was read, not decoded** (recorded honestly).
⚠️ `nota.data`'s landing spot was also checked in passing: `<XDG_DATA_HOME>/nota/plugin-data/nota.stats/days.txt`,
that day's two rows are `d 2026-09-27 34 102385 2038 1` / `m 2026-09-27 695 34` (same basis as the numbers on the panel).

**③ Two color schemes: one A/B, letting pixels speak**

`当前卡色()` reads `<html data-ui-mode>`, so switching light/dark walks the other half through:

| UI light/dark | Which one was saved | Color of the big number and curve (**counted from the PNG**) |
|---|---|---|
| Dark (`ui_mode` default `auto`, this machine lands on dark) | `round.png` / `day.png` | `#4F82FB` (11,808 pixels) |
| Light (write `ui_mode = "light"` in the isolated config, restart) | `light-day.png` (91,798 bytes) | `#2F63D8` (11,913 pixels) |

⚠️ Counting method: `magick 卡.png -crop 500x200+120+250 +repage -colors 16 -format %c histogram:info:-`
— that block exactly covers the big number; after quantizing to 16 colors **the top two are the background color and the accent color**, which is what was taken.
⚠️ This step **only means something if you switch light/dark and restart**: writing "the light constants look right too" does not count; what is wanted is
**the same `<html data-ui-mode>` actually switching and the card following**. ⚠️ Two things pinned along the way:
the subtitle in the real image is **`WRITING STATS`** (the design's `text-transform:uppercase` is added by the render layer,
SVG does not recognize that attribute), and the light image's three metric cells, footer, and `Nota` mark are all in place.

**④ Horizontal/vertical ticks: one real error, one real misalignment**

- **Error one (off by ten times)**: when viewing the vertical axis ticks in the window, the middle line was found to read `11`, when it should be `110`.
Root cause is that `格式化数`'s trailing-zero-stripping regex also ate **the trailing zeros of integers** (`(109.5).toFixed(0)` → `"110"`
→ `"11"`). ⚠️ **The chart looks completely unchanged** — this is the "line labeled 11 is actually at 110" kind of bad,
only discoverable by **staring at that number**. Regression cases have gone into `tests/chart-ticks.test.ts` (those 4 are **its first four**,
the file now has **12** in total).
- **Error two (horizontal axis labels all shifted left)**: each tier of `.panel-chart-xticks` is `position:absolute`,
and the containing block of an absolutely positioned element is the parent's **padding box** — that `padding-left` "make room for the 34px vertical axis sidebar"
**has no effect on it at all**. This one was **measured**, not seen:

| Tier | Before fix (column offset relative to curve start) | After fix |
  |---|---|---|
| First tier (`at:0`, `start` anchor) | **+34px** (a whole sidebar) | 0 |
| Middle tier (`at:0.5`, `middle` anchor) | **+17px** (off by half — anchored in the middle, only half a sidebar off) | 0 |
| Last tier (`at:1`, `end` anchor) | 0 (the `right` side is not affected by the left margin anyway) | 0 |

⚠️ **The middle tier being off by half** is itself the criterion: if all three tiers were off by the same amount, it would more likely be "the whole row shifted";
the offset varying with the anchor points exactly to **the left margin not making room**. The fix is `padding-left` → `margin-left`
(`src/styles/dock.css`'s `.panel-chart-xticks`, with the comment written in place).

**⑤ Two design-fidelity issues incidentally surfaced this pass** (neither is in the user's two sentences; both were found by comparing against the design)

1. **The dark card's accent color was originally the light value** — the design's two `.html`'s `--accent` were never
the same value (dark `#4f82fb` / light `#2f63d8`), but the code wrote `#2f63d8` for both,
so the dark card's big number and curve were **one step darker** than the design. Changed back per the design, and added a set of cases
("the two accent colors must not be the same value").
2. **The subtitle was missing `uppercase`** — the design relies on CSS, SVG's `<text>` does not recognize it, so sending it as-is loses one step.
Changed to be converted by the render layer (the plugin keeps sending the human-readable `Writing Stats`).

**⑥ Honest gaps of this pass** (do not read as "everything verified")

- **The row of tick text on the panel was not read character by character**: verification relied on **numerical reconciliation of column offsets** (table above)
and visual inspection of zoomed screenshots; the copy of each tier was not transcribed and checked.
- **The clipboard only had `TARGETS` and the byte count read**, the PNG was not decoded and viewed.
- **The light image was verified on a "clean instance after restart"** (changing `ui_mode` requires a restart),
so it verifies "whether this whole color set is right", **not** whether "switching light/dark with the panel open updates in real time"
(that relies on the `MutationObserver` in `PanelBody`, code-readable only, no UI criteria).
- **Only the dark half of this round's card's two color schemes was verified** (the light pass only did the today card).
- ⚠️ **`magick` can render SVG directly** (librsvg is installed on this machine): to see what
"this SVG looks like" before actually opening a window, `magick in.svg out.png` is much faster than opening a window. ⚠️ But that path **cannot measure
real UI text width** — the card measures width two ways (real canvas / `估宽` fallback),
the advance measured with `magick -density 72 pango:'…'` can differ from what the card itself measures by a few pixels,
so **positioning still defers to windowed screenshots**.

---

### 5.33 Verify "file rename / move" (2026-09-27, **no window opened, only the headless half**)

`docs/07` item 77, `docs/10` §2 cell. **Stated honestly: this batch's UI criteria are empty** —
the "① headless" half below was actually run, **the "② windowed" half was never run even once** (so that cell is filled with 🟡).

**① Headless (run; must be run on any change to this area)**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev cargo test --lib --manifest-path src-tauri/Cargo.toml
```

⚠️ **`-u 1000` cannot be omitted** (`-u 0` leaves root files in `/tmp`, after which all `-u 1000` runs
report `PermissionDenied`, looking like a regression). This batch's final value is **490 passed / 0 failed**, of which this item
has **19 cases**: `file_move.rs` 12 · `document/mod.rs` 3 · `session.rs` 2 · `table_width.rs` 2.

⚠️ **One of them is "truly cross-device" and will actually write into `/dev/shm`** (`/tmp` and `/dev/shm`
are two devices on this machine: dev 50 and dev 27). It verifies that "when `rename` reports `EXDEV`, that fallback path
works"; **on another machine (e.g. `/tmp` and `$HOME` on the same device) it silently becomes an ordinary `rename`**
— the case states this explicitly, so do not take "ran green" as "the fallback path was verified".

```sh
stat -c '%d %n' /tmp /dev/shm   # 两个数不同 = 这条用例真的在验回退
```

**② Windowed (⚠️ not done, left here for next time)**

The run method is the same origin as §5.32 (Xvfb in the container, screenshots taken on the host, `GDK_BACKEND=x11` + those three input-method variables).
The four things to look for, **criteria are all on-disk bytes and filenames** (not UI toasts):

1. **Rename**: menu "File → Rename…", the box is **pre-filled with the current filename and fully selected**,
change to `b.md` and press Enter → `a.md` is gone from that directory, `b.md` is there, **content byte-for-byte unchanged**
(check with `sha256sum`); the tab title changes to `b` accordingly.
2. **Move**: menu "File → Move…", pick another directory → the file really moves, **filename unchanged**.
3. **Duplicate name rejected**: put a `b.md` in the target directory first, then rename → **a toast reports an error, and `a.md` is not changed by a single byte**
(this one is easiest to get wrong: you must **go back and check the source file is still there**; just seeing "it reported an error" is not enough).
4. **Rename with unsaved changes**: type a few characters (without saving) → rename → the "•" on the tab **is still there**
(`dirty` must not be cleared), then `Ctrl+S` → it writes into **the file with the new name**.

⚠️ **Two things worth a glance along the way**: after renaming, whether the entry in the two "recent files" entry points (⚠️ since 2026-09-28 there are **two**: the submenu under the "File" menu and the block on the home page — the sidebar's third page was removed that day)
**followed the rename**; and whether, after scrolling to the middle of the document before renaming, **the scroll position is still there** after renaming.
Both implementations are "on failure only log, do not block the rename", so their UI behavior is **this rename succeeded, and
But those two accounts did not keep up**—that kind of failure** does not report an error**; it can only be caught by looking.

---

### 5.34 Verify "keybinding changes + three startup modes + tab right-click open in new window" (2026-09-27, **no window opened, only the headless half**)

The three things the user named on 2026-09-27 (original words: "**Then you don't need to do it; just do one tab. The tab supports
right-click and then choosing to open in a new window. No need to consider dragging it back. btw, one item is to allow the user to choose
on new startup, 'open the files and directories opened last time'. There are three options in total...**"), plus the previously decided
"keyboard shortcut customization". `docs/07` item 80 + item 45 ③, the two cells in `docs/10` §2/§5 + §11.2.

⚠️ **To be honest: these three things have never had a window opened even once**—so the three rows in `docs/07` §1 and the two cells in `docs/10`
are filled with 🟡, not ✅. The "① headless" half below really ran (all three ran),
**the "② open window" half has not run even once**.

**① Headless (already run; must be run whenever this area is changed)**

```sh
# Rust 那一半（§6 的 599 条）
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test --lib

# 前端那一半：本批新建的 keymap 那一份（要别名，且只要别名）
npx esbuild tests/keymap.test.ts --bundle --platform=node --format=esm \
  --alias:@=./src --outfile=/tmp/nota-测试/keymap.mjs && node /tmp/nota-测试/keymap.mjs
```

⚠️ **`-u 1000` cannot be omitted** (same as §5.33: `-u 0` will leave root files in `/tmp`,
and afterward all `-u 1000` run methods report `PermissionDenied`, which looks like a regression).

This batch's **16 Rust test cases** are split across three places, each pinning down something different:

| File | Count | What it pins down |
|---|---|---|
| `cli.rs` | 12 → **16** | `--new-window` **can be recognized**: position does not matter, **the whole string** must be equal (`--new-windowish` does not count), the zeroth argument (the program's own path) is not counted as an option, and it **does not prevent** picking out the file to open on the same line |
| `settings/keys.rs` | **5** | How keybinding overrides are **stored**: only the diff is stored, an empty string and "not in the table" are two different things (`[keys.overrides]` is a **table nested layer by layer**), old settings files without this section can still be read, and changed keybindings can be saved and read |
| `settings/files.rs` 4 + `session.rs` 3 | **7** | The three startup modes are **read correctly**: the three values of `startup`, `Default` is the first mode, **the old value `folder` can still be read as the third mode** (`alias`, see below); plus the three workspace cases "which directory is connected / empty directory / failure does not overturn startup" |

⚠️ **Why the old-value case needs its own test case**: on 2026-09-27 the third mode was renamed from `folder` to
`last-session` (the old name said "open folder", while what it actually does is "connect files and folders together"
—if implemented according to the old name, the third mode would restore **fewer** tabs than the second mode). But the `settings.toml` on the user's disk
may **already contain** `startup = "folder"` (the three modes on the settings page have always been clickable, they just did nothing when clicked).
`#[serde(alias = "folder")]` is kept for this: delete it, and that settings file **cannot be read as a whole**,
the host will go through "keep a backup + fall back to defaults", and what the user sees is "all my preferences are gone".

The frontend half `tests/keymap.test.ts` has **54 cases**, in three groups of criteria (written one by one at the top of the file):
the text written by `accelToText` **can be read back by `parseAccel`** (failure to read back = the user's change silently stops working after restart) /
three kinds of "should not bind" (pressing only a modifier key, a key name that cannot be written back, a single character without a modifier) / how the override table is layered onto the menu
(unchanged, changed to something else, **empty string = remove**, unrecognized id).

⚠️ **These two halves each prove nothing on their own; do not treat "green" as "usable"**:
what `keymap` tests is "from one `Accel` to text"; **"what happens when a key is actually pressed" is not touched by a single case**
(the recording part is a `window.addEventListener("keydown", …)` in `ShortcutsPane`,
which requires a real DOM + real keyboard events); collision prompts, recording-state styling, and whether the button should appear are also outside it.
The 16 Rust cases pin down **parsing and saving**, and do not touch the UI. The main battleground for the three startup modes is actually the frontend
`ui/useStartup.ts` (it now reads this mode and passes it as an argument to `接上会话`)—**that section has no unit tests**,
for the same reason as the "frontend" blank in §6.2 (there is no test runner; `useStartup` requires a real `invoke`).

**② Open window (✅ finished running on the evening of 2026-09-27; the three lists A/B/C below have been walked through item by item)**

The run method is the same origin as the §5.26 set (Xvfb `:93` started in the container, isolating `XDG_CONFIG_HOME`/`XDG_DATA_HOME`/
`XDG_CACHE_HOME` to `/tmp/nota-534/…`, killing only by the number in the pidfile). ⚠️ **Isolation cannot be omitted**: the container mounts
`/home/lqy` directly in; without isolation you are **modifying the user's real `settings.toml`**—and these three things
**happen to all modify the settings file**.

⚠️ **There is one discrepancy from that run method; record it honestly**: this round **sent synthetic key presses to its own Xvfb `:93`**
(`xdotool type` / `xdotool key`). The sentence "do not send synthetic key presses" in §5.26 is **about the user's `:0`**,
that prohibition **has not changed by a single word** (never touch `:0`, never touch another session's `:94`/`:95`). Sound as before:
**not played even once** (`[focus] sound` was not touched at all this round). ⚠️ Three other pitfalls of the tooling: `xdotool type`
cannot type multibyte (file names can only be ASCII), **there is no window manager** (`xdotool windowfocus` reports
BadMatch; for key presses to land on the webview the pointer must stay over it), and the GTK pane has a minimum width of about **560px**.

**The three hard results of this round** (item-by-item evidence is in section ③):

- **A (keybinding changes)**: all eight **were** walked through in the window—that page also lists commands without keybindings, pressing "Record"
enters the listening state, typing a **key that is already taken is rejected on the spot** and says who this keybinding now belongs to, after changing it **the command really runs with the new keybinding**,
**it is still there after restart**, single-item reset, clearing to "not set", restore all defaults; after finishing, on disk `[keys.overrides]`
**keeps only the diff**.
- **B (three startup modes)**: each of the three modes **was restarted once** and all matched—the first mode is a blank slate and "open recent files"
is not missing a single item, the second mode restores tabs including order and foreground and the sidebar does not have that tree, the third mode brings back the workspace too;
the old value `startup = "folder"` is also really read as the third mode. ⚠️ **The first step was changed to a handwritten sidecar**: in the tooling, GTK's
folder picker cannot be driven (`Ctrl+O` + `Ctrl+L` typing the path manually pops up "cannot display folder contents"),
so the workspace was **handwritten into the isolated sidecar `session.toml` as `workspace`**, not opened from the UI—
the half being judged (how `ui/useStartup.ts` uses this mode) is unaffected.
- **C (tab right-click)**: in `ps` there really is an extra `--new-window /tmp/nota-534/doc/丙.md` process,
both windows each have that copy open, the item for a tab without a path is gray, no WebKit built-in menu steals the show,
clicking outside / Esc / resizing the window all close it. ⚠️ **C-7 (pull back when near the right edge) was not measured**, see that item for the reason.

**A. Keybinding changes (Settings → the "Shortcuts" page)**

1. **It lists all bindable commands**, not just those that already have keybindings: those without keybindings show "not set",
grouped by menu the same way, and the global search box can find them too. ⚠️ Submenu parent items (the "Export" itself kind) and synthetic entries
(themes, recent files) **should not appear**.
2. **Entries and keybindings are read out**: first change one, then come back to this page, and what is shown is the **changed** keybinding
(not the factory one). On macOS it should show `⌘⇧C` rather than `Ctrl+Shift+C`.
3. **Recording**: click "Change keybinding" → press a new key combination → the new keybinding text is shown on the spot; **pressing only a modifier key,
pressing a key name that cannot be written back, pressing a single character without a modifier**—all three should be rejected (not silently saved).
4. **Collision is rejected on the spot**: press a keybinding **already belonging to someone else** → the sentence that pops up must **say who this keybinding now belongs to**,
and it **did not** change successfully. ⚠️ This is the most important item on this page: if it silently went to someone else, the user would think
"the change succeeded", but pressing it runs another command—**the UI is lying to them**.
⚠️ Intentional tradeoff: **two commands cannot swap keybindings** (to swap, one must be cleared first); do not treat this as a defect.
5. **Actually pressing it really runs the command**: after changing, close the window and start a new one (restarting the app is not required either, see below),
**pressing the new keybinding** really executes that command (pick one with a visible effect, such as "Bold").
6. **Still there after restart**: exit → start again → the new keybinding still takes effect; on disk in `settings.toml`
the `[keys.overrides]` section has **only the few entries you touched** (it is a diff, not the whole table).
7. **Empty string = remove**: clear the keybinding of one entry → it shows "not set", and **pressing the old keybinding no longer triggers**.
8. **"Restore all defaults"**: that section is cleared, and the table returns to the factory keybindings.

**B. Three startup modes (Settings → "Files" → "Startup options")**

First create the state, then verify mode by mode: open the two tabs `a.md` and `b.md`, switch the foreground to `b.md`,
open a folder as the workspace → exit. Then **change only the `startup` item**, restarting mode by mode:

| Mode (text in the UI) | What should be seen after startup |
|---|---|
| **Open blank document** (default) | One blank document (not "nothing at all"), and the sidebar **does not have** that tree |
| **Restore files opened last time** | `a.md` and `b.md` are **both there**, **order and foreground** are as before, and the sidebar **does not have** that tree |
| **Restore files and folders from last time** | The above two **+** the tree in the sidebar |

⚠️ **The two easiest things to miss**: **① Under the first mode, "open recent files" should not be empty** ("do not restore last time's"
means automatic restore, not clearing the records); **② The renaming of the third mode**—manually change `settings.toml`
to the old value `startup = "folder"`, and after startup it should be **the third mode** (governed by the `alias` case).
⚠️ **By the way, one behavior change must be made clear**: before 2026-09-27 these three modes were **decorative** (nowhere read them, while the frontend
unconditionally restored tabs and workspace = always acted as the third mode). So for people who "have never touched this item", after upgrading, startup
changes from "everything there" to "a blank slate"—**that is the first mode, and also the value `StartupAction::default()` has always had**,
which is what the user asked for by name. This item is worth **confirming with your own eyes once** in the window, because it changes what everyone sees the first time every day.

**C. Tab right-click → "Open in new window"**

1. Right-click a tab **with a path** → a menu pops up with only the item "Open in new window".
2. Click it → the process table has one more process **with `--new-window`**:
`ps -eo pid,args | grep nota | grep -v grep` (⚠️ **do not use `pgrep -f`**; the container and host
share the PID namespace, and broad matching will harm **other sessions** and the user's own instances).
3. The new window has **that copy open** (file name and content match), while **the copy in the original window stays open as before, not a byte changed**
—this menu item **is not "move the tab over"**: the new window is **another process**, and the two sides' document tables are independent.
4. ⚠️ **The copy in the new window does not hold the single-instance socket**: start **normally** once more, and what it hands over to is still **the first copy**
(not this new window). The exception is **opened only in `lib.rs`** (if `cli::要开新窗口(…)` is true, preemption is skipped),
`single_instance.rs` has not changed a single line. The cost is written in `docs/09` / `docs/10`: the new window cannot receive
   `nota:second-instance`。
5. Right-click a tab **without a path** (newly created, never saved) → that item **is gray**.
The criterion is in `开菜单` of `TabBar.tsx`, and the host side (`commands/window.rs`) **also checks once**—
the command is a path exposed externally; do not expect all callers to follow the rules.
6. ⚠️ On right-click **no WebKitGTK built-in menu steals the show** (`preventDefault()` in `onContextMenu`),
**and no menu from the menu bar pops up along with it**.
7. ⚠️ **Right-click near the right edge → the menu pulls back**: **this item was not measured in the tooling** (it is "not measured", not "absent").
Without a window manager, GTK sets a minimum width of about **560px** for the pane—`xdotool windowsize … 250`
is silently changed to 560 (visible from `xdotool getwindowgeometry`), and the right-click point for one or two tabs can never reach
`window.innerWidth - 232`. The code (the `Math.min` in `TabBar.tsx::开菜单`) and the criterion are both there,
waiting to be measured next time on a machine **with a window manager**.
8. Click elsewhere / press Esc / scroll once / resize the window → the menu closes (`mousedown` rather than `click`,
`resize` and `scroll` each have one listener).

⚠️ **That anchor CSS is the place in this batch most easily broken by "optimization"**: `.menu-popup` itself carries
`position: absolute; top: calc(100% + 5px)`, that is, "hangs below the menu bar row"; the right-click menu
must land on **the mouse point**, so it is wrapped outside in a **zero-height** positioning container (`.tab-menu-anchor`).
⚠️ **Do not add `transform` / `filter` / `contain` to `.app` or any ancestor**—`position: fixed`
once an ancestor has those three, `fixed` is no longer relative to the viewport, and the menu will run elsewhere (today `.app` only has
`position: relative`, which is safe).

**③ Things hit in the window this round** (not on the list, visible only when a window is really started)

**The first thing when starting the window: the editor as a whole fails to start**—the UI shows "Preparing editor..." forever + a
"Editor failed to start" notification bar. This is **BUG-46**: `$markSchema` / `$nodeSchema` return
a **tuple** `[schemaCtx, plugin]`, and the ctx element in the first half **is itself also a plugin**; without `.use()`-ing it
in, the name cannot enter the ctx container, and `editor.create()` throws `Context "highlight" not found` and directly
terminates. ⚠️ **It is hidden deep for three reasons**: type checking passes; `tests/inline-marks.test.ts` is called directly by
`一.ctx(ctx)`, **bypassing `.use()`**, so the tests are all green; the failure notification **is clearly on screen**,
it is just that nobody looked. Both specs (the mark spec of `editor/inline-marks.ts`, the block-level spec of `editor/html-block.ts`)
were changed; ⚠️ those two `as unknown as` **cannot be deleted**.

**The second: all four inline markup buttons are dead** (**BUG-47**)—pressing "Highlight / Superscript / Subscript / Underline"
does not change a single character. The root cause is that `$command(key, cmd)` returns **a single plugin**, and `plugin.key = cmdKey` and
`create(cmdKey, command)` are both written in **its own body**, and only run if `.use()` passes; without `.use()`
there is no `.key === undefined`, and clicking causes a TypeError on `container.get(undefined)`, and this sound
lands in `editor.action`, with no try/catch, so **there is nothing on the UI**. The fix is to add one line
`.use(行内标记命令)`, **which is not governed by the inline extension switch in settings** (that switch governs parsing,
these four are commands).

**Re-verification after the fix (byte criterion)**: take a document whose content is exactly `abc` (4 bytes), select all, press a key once,
save, count bytes—written to disk **8 / 11 / 6 / 6**, corresponding exactly to `==abc==` / `<u>abc</u>` / `^abc^`
/ `~abc~` (`Ctrl+Shift+H` / `Ctrl+U` / `Ctrl+.` / `Ctrl+Shift+.`), and on the UI the yellow background,
`<u>`, superscript, and subscript are all rendered correctly too.

**Two boundaries found in the same batch**:

| Key | Result |
|---|---|
| `Ctrl+Shift+H` / `Ctrl+U` / `Ctrl+.` / `Ctrl+Shift+.` | ✅ all alive (the four byte increments above) |
| `Ctrl+Z` | ✅ undo works |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+Shift+0` | ✅ zoom **100 → 110 → 120 → 100**, the UI follows, and WebKit's built-in full-page zoom **does not** stack on top |
| `Ctrl+B` / `Ctrl+I` | ✅ **fixed on 2026-09-28** (**BUG-49**). The original item was ❌ "WebKitGTK eats it before dispatching to the DOM—the `window.addEventListener("keydown", …)` in `ui/useMenus.ts` can never receive it; wry does not expose the WebView component, and the GTK layer cannot intercept it either". ⚠️ **That year's sentence "cannot intercept" was only half right**: menu accelerators (checked at the end of bubbling) indeed cannot intercept it, but the **capture-phase** `GtkEventControllerKey` (since GTK 3.24) is definitely earlier than the WebView—the fix is exactly that, see the 📌 item below |
| ↳ That row also leaves one unchanged criterion | ⚠️ **No data corruption**: before and after saving, `hello` is still `hello` (PM's DOM observer does not eat `<b>`). ⚠️ That year's control "`Ctrl+U` works" was an **illusion**—it was **WebKit itself** executing `execCommand underline` and inserting `<u>`, and PM happened to recognize `<u>`; `Ctrl+B` / `Ctrl+I` lost because PM **does not recognize** `<b>` / `<i>` |

**By the way, another old phenomenon was seen** (not a new defect): **saving a blank document writes the literal `<br />` + newline**
(7 bytes)—so the status bar reads "1 words 7 characters 2 lines". This is exactly the **pending-decision item** hanging in §5.31 and `docs/07`
(the criterion in §5.31 says "should be 0 bytes"); the evidence is added here this time.
📌 **Settled on the evening of 2026-09-27 according to the user's decision** ("change it to save 0 bytes"): the root cause is the value of the "bodyguard" placeholder
leaked into the file; the fix, the comparison table for the two shapes, and the two-leg verification method are all written in §5.31 ④, with tests pinned in
`tests/empty-doc-save.test.ts` (8 items).

⚠️ **Items on the list not touched by this section are to be treated as "not yet measured"**—for example, the second half of C-6 (whether the **menu bar's copy of the
menu** also pops up on right-click), and the macOS `⌘⇧C` display in A-2 (this machine has no macOS).
⚠️ Also: this round also corrected the **erroneous** statement in §5.30 that "running the binary directly consumes `dist/`",
the criteria (`ss` / `curl` / `strings`) are in that section.

---

### 5.35 Verify "round-trip of inline markers" (BUG-48 + BUG-50, night of 2026-09-27, **both halves measured with a window open**)

This round is the one the user named with "**do it now**" (BUG-48), and BUG-50 was measured and fixed along the way.
**The two criteria each measured half**: the parse/save half (`甲.md` / `丙.md`) goes "write file → open →
`Ctrl+S` → compare bytes", the typing half (`乙.md`) goes "empty file → type character by character → `Ctrl+S` → compare bytes".

**How to run** (my own Xvfb `:93` + isolated `XDG_*`, ⚠️ both env vars were newly hit this round, see below):

```sh
podman exec -d -u 1000 -e DISPLAY=:93 -e GDK_BACKEND=x11 \
  -e WAYLAND_DISPLAY=nonexistent-wayland -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -e XDG_CONFIG_HOME=/tmp/nota-93/cfg -e XDG_DATA_HOME=/tmp/nota-93/data \
  -e XDG_CACHE_HOME=/tmp/nota-93/cache -w "$PWD/src-tauri" \
  tauri-dev sh -c 'echo $$ > /tmp/nota-93/pid; exec ./target/debug/nota /tmp/nota-93/卷/甲.md > /tmp/nota-93/开.log 2>&1'
# 存盘：podman exec -u 1000 -e DISPLAY=:93 tauri-dev sh -c 'xdotool key --clearmodifiers ctrl+s; sleep 3'
```

**The three hard results of this round**:

| Volume | Which path is measured | Content | Result |
|---|---|---|---|
| `甲.md` | open → save (BUG-48's ①②) | 63 bytes, containing `==a^b^c==` / `H~2~O 和 a ~ b` / `F ~~d<u>u</u>d~~ F` | **63 bytes unchanged**, md5 `8240779de0dfad20f0c23bff8c7a5f61` identical before and after save (before the fix this pass would write out `H~~2~~O` and `a \~ b`) |
| `乙.md` | **type character by character** → save (the typing half) | type five lines into an empty file: `==a^b^c==`, `H~2~O`, `a ~ b`, `==x==^y^`, `^a<u>b</u>a^` (two returns between each line) | **48 bytes**, what is saved back is **byte-for-byte the five lines typed in** (no `~~` rewrite, no `\~` escaping); in the screenshot the five lines each render correctly (highlight/subscript/literal tilde/superscript/inline underline) |
| `丙.md` | open → save (**BUG-50**) | 51 bytes: `<u>下==高==下</u>` + `<u>纯下划线</u>` + `==下==` | in the UI the first line is a **real underline** (`高` with highlight background), **no literal `<u>`**; after save **51 bytes**, md5 `9d0751e2e278b69391341396571b035b` identical before and after save |

⚠️ **The `丙.md` item needs to be clear about why it is worth opening a window**: BUG-50's symptom **exists only at the rendering layer**,
the "bytes unchanged" criterion was **also green before the fix** (the two `<u>` are inline HTML atomic nodes, preserved as-is).
So the criterion can only be **whether a literal tag is visible in the screenshot**—this is exactly the
reverse use of `docs/10` §1.4 "seeing ≠ acceptance": **this item can only rely on seeing**.

⚠️⚠️ **Two environment traps, both actually hit this round (transferable)**:

1. **Starting a window in the container requires explicitly setting `-e GDK_BACKEND=x11`** (+ `-e WAYLAND_DISPLAY=nonexistent-wayland`).
Miss it, and GDK picks the **host's live Wayland**, so **the window appears on the user's real desktop**,
while `:93` on this Xvfb has nothing (symptom: process alive, `import -window root` captures all black,
`xdotool search` cannot find a top-level window). ⚠️ This one is especially important: **the same container is running the user's real
session**, missing one env var is equivalent to opening a window on their screen. After discovering it, kill it in the same batch and start over.
2. **To keep ASCII from being disturbed by the input method, you must pin `-e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none`**.
The symptom of missing it is odd: what lands in `xdotool type 'H~2~O'` is something like `啊~ b`—**the keystrokes were eaten by the Chinese
input method**. ⚠️ Only add it to processes you start yourself, don't touch the host. ⚠️ Also: `bash` **does not recognize Chinese variable names**
(`卷=/tmp/…` reports "no such file or directory", `for 行 in …` reports not a valid identifier),
always use ASCII names in scripts—this round wasted a run on this.

⚠️ **This round also noted a tooling lesson (the latest example of the "false green" family)**: `tests/inline-marks.test.ts`
's `unified()` chain **never hooked up `remark-gfm`**, while the product does, so the three assertions "`~下~` must not be rewritten as
`~~下~~`" **were not testing the product's path**. The fix is for the tooling to use **the same exported constant as the product**
(`.use(remarkGfm, GFM选项)`). The criterion is written in the 📌 in §6.3.

---

### 5.36 Verify "hand-typing a table" (BUG-51, late night of 2026-09-27, **measured with a window open**)

What the user reported is exactly this sentence: **hand-type a table, and when you type the final closing vertical bar nothing happens**.

**Two paths are under test** (they go through **completely different code**, so they must be measured separately):

- **Path 1 (broken)**: type a line `| 1 | 2 | 3 |`, press Enter, then type `| --- | --- | --- |`—
when the final `|` lands, the **input rule** converts these two lines into a table on the spot.
- **Path 2 (always fine)**: type the same two lines, then **press Enter at the end of the second line**—this goes through the **Enter rule**.
⚠️ When the user said "it works" they meant this one, so **during walkthrough, having created a table once by pressing Enter made it seem all good**, and this round let it slip once that way.

**How to run** (my own Xvfb `:93` + isolated `XDG_*`, same set as §5.35):

```sh
podman exec -d -u 1000 -e DISPLAY=:93 -e GDK_BACKEND=x11 -e WAYLAND_DISPLAY=nonexistent-wayland \
  -e XDG_CONFIG_HOME=/tmp/nota-93/config -e XDG_DATA_HOME=/tmp/nota-93/data \
  -e XDG_CACHE_HOME=/tmp/nota-93/cache -e XDG_RUNTIME_DIR=/tmp/nota-93/run \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -e LANG=C.UTF-8 -e LC_ALL=C.UTF-8 -e LIBGL_ALWAYS_SOFTWARE=1 \
  -w …/Nota/src-tauri tauri-dev ./target/debug/nota /tmp/nota-93/e6.md
podman exec -u 1000 -e DISPLAY=:93 -e XAUTHORITY= -e LANG=C.UTF-8 tauri-dev sh -c \
  'xdotool mousemove 300 192 click 1; xdotool type --delay 90 -- "| 1 | 2 | 3 |"'
```

⚠️ The `xdotool` exec **must** carry `-e DISPLAY` and `-e LANG`: without the former it is
`DISPLAY environment variable is empty`, without the latter (when typing Chinese) it is
`Invalid multi-byte sequence encountered`。

**Three things measured**:

1. **The bytes written to disk are pure ASCII** (this is the hard evidence that "the document was not rewritten"): the table created by **Path 1** `Ctrl+S`
saves as three lines `| 1 | 2 | 3 |` / `| - | - | - |` / `|   |   |   |`, **42 bytes,
0** `302 240` (`/tmp/nota-93/e6.md`; **Path 2** saves the same 42 bytes, see `biao.md`).
⚠️ **That U+00A0 does exist in the editing state** (the probe actually read `段=| ---\u00a0`), but it is in **the copy the criterion sees**,
not in the document.
2. **Old functionality was not broken** (same window session, same file): in `e7.md`, `a--b` is still `a–b`,
a standalone `---` is still a divider, and the `| a | b |` table below is still built—40 bytes, 0 NBSP.
Relaxing the criterion to accept NBSP **did not** break the smart-punctuation horizontal-rule skeleton guard.
3. **Read-back is consistent**: reading the saved file with the product's same `unified()` + `remark-gfm`,
the first node is `table` (not `paragraph`).

**That one probe step** (⚠️ read-only, does not modify the document): temporarily print a line in the handler of `表格输入规则`
`console.log(JSON.stringify({配, 段}))`, what is read from the window log is
`配=| --- |`, `段=| ---\u00a0`—**at the same position the document has a non-breaking space, the match string is the just-typed vertical bar**,
so the gate "does the match cover the whole segment" is false, and the rule silently exits. The probe's original backup is in
`/tmp/table-input.正式.ts`, restored as-is after measuring (only the two criterion changes remain in `git diff`).

⚠️ **The two things hit this round are both not product defects, but both make it look like "the change didn't take effect"**:

- **vite's transform cache**: after changing `src/editor/*.ts` and opening the window directly, **the window may still be running old code**
(the frontend is pulled from the dev server, not `dist/`, see §5.30). Do this: after changing, first
`curl -s http://localhost:5273/src/editor/table-input.ts | grep -c '匹配盖住整段'`,
see the new name, then open the window. ⚠️ That dev server was **started by someone else and must be reused** (pid 48404), **do not restart it**.
- **Counting items in the `for` loop**: the closing lines of the twenty-five tests **are not written the same way** (see the last 📌 in §6.3),
recognizing only one kind will **silently undercount**; also three must be run **at the repository root** (`atom-space.test.ts` will `readFileSync`
read source code, and once cwd changes that one "fails").

**Gates** (four, after this batch finished the docs): `npx tsc --noEmit` **0** /
`npx tsc --noEmit -p tools/menu-harness` **0** ／ `bash tools/i18n-check.sh` **OK** ／
`bash tools/doc-sync-check.sh` **0 FAIL** (warnings see §7).

---

### 5.37 Verify "`Ctrl+B` / `Ctrl+I`" and "`*` closing marker placement" (BUG-53 + BUG-54, 2026-09-29, **measured with a window open**)

What the user reported is exactly these two sentences: **`CtrlB, I don't work, underline works**" + "**now smart completion's \* and such automatically prepend a backslash so it's useless**".
Both were measured on the headless `:93`, in **WYSIWYG mode**, conclusions and records are in the BUG-53 / BUG-54 lines of `docs/07`.

**⚠️⚠️ The biggest pitfall this round: that headless instance's `view_mode` was `source`.**
Source mode goes through CodeMirror, **it does not run Milkdown's plugin set at all**—so:

- auto-pairing does not exist at all (typing `x*` yields 2 characters, **the closing asterisk is not inserted at all**),
- the `Ctrl+B` pitfall of "two listeners canceling each other" **also does not appear** (CodeMirror doesn't bind `Mod-b`, it always works),

both ends look like "fixed but not taking effect". **The previous round judged BUG-54 as "not taking effect in the window" exactly this way**, when in fact all the evidence at the time was normal behavior in source mode.
**How to do it**: before starting, glance at **the second-from-left `</>` in the status bar** (lit = source mode; not lit in split view).
⚠️ **Both practices in this section changed as of 2026-10-07**: ① previously you could still
`grep '^view_mode' "$XDG_CONFIG_HOME/nota/settings.toml"` — that key has been retired from settings,
grep is always empty, **don't use "grep finds nothing" as evidence that "it is now the default mode"**; ② previously `Ctrl+/`
**would write the result back to `settings.toml`** (this round pressed it once, leaving the instance in source mode, and the next
startup came up according to `source`, hence the symptom "after restart it doesn't work again")—now that toggle
**lives only in the session**, restart always gives WYSIWYG, this old symptom will no longer appear.

**How to run** (same set as §5.35 / §5.36: own Xvfb `:93` + isolated `XDG_*` + `NOTA_DEBUG=1`):

```sh
# 1) 起实例（脚本见 §5.32 那份 /tmp/起-nota-93.sh）
#    ⚠️ 2026-10-07 起不用再"先停实例再 sed view_mode 那一行"了：那个键已退休、
#    起实例一律所见即所得。（老做法留下这条账：sed 现在做了也没用，键被 serde 忽略。）
# 2) 敲字：先 windowfocus ＋ 点编辑区，再 type；截图用 import -window "$W"
```

⚠️ **Three hard rules on synthetic input** (each hit once this round):

- **`xdotool key --window "$W" …` / `type --window "$W"` are always useless**: that is `XSendEvent`, WebKit **does not recognize it**,
typing it enters not a single character (symptom is "character count 0, document doesn't move at all"). Use **XTEST real events**: first `xdotool windowfocus --sync "$W"`
(under bare Xvfb + openbox, `windowactivate` reports `XGetWindowProperty[_NET_ACTIVE_WINDOW] failed`, don't use it),
then `xdotool key` / `xdotool type` **without `--window`**.
- **Coordinates must be computed by window, not by screen**: the window is at screen `+151+92`, `xdotool mousemove 400 110` lands on **screen** coordinates,
exactly the menu bar's "Format", so every keystroke pops up the format menu. Write `xdotool mousemove --window "$W" 400 120`.
- **Don't use Chinese variable names in script files**: in the container `bash`'s locale makes an assignment like `字串=…` report
`command not found` + `Invalid multi-byte sequence encountered`. Always use ASCII for variable names.

**How to read the results**:

- **`Ctrl+B`**: select "粗体字" and press once → becomes bold, status bar **8 characters** (`**粗体字**` + newline); `Ctrl+I` on "斜体字" →
becomes italic, **6 characters**. ⚠️ **"Takes effect with one keypress" is itself the criterion**: if both listeners are still running, one press cancels out to "nothing happens".
- **`*` closing**: type `x*abc*` → `x` upright, `abc` **italic**; those two asterisks are still visible, but they are **gray markers drawn by live rendering**
(`x` differs from the marker's text color). ⚠️ **Don't just look at the WYSIWYG screen**: switch to source mode (`Ctrl+/`) to read the on-disk shape—
what this round read is clean `x*abc*`, **not a single backslash**.
- ⚠️ **In source mode those two `*` are drawn by CodeMirror's syntax highlighting as "small gray superscripts"**, looking both like there's a space and like characters are missing.
If unclear, crop a piece and zoom in: `magick /tmp/shot.png -crop 260x40+20+65 +repage -scale 400% /tmp/zoom.png`.

⚠️ **One not-so-obvious thing that will deadlock subsequent measurements**: the screenshot process `import -window <旧窗口 id> …` will **hang forever** after the window is replaced by hot reload,
it holds the X connection—afterwards `xdotool search` all time out (exit code 124), looking like "the X server died". The fix is
`pgrep -ax import` to find that pid, `kill` it ( **don't use `pkill -f`**, see §3.7), X comes back immediately.

**Gates** (after this batch finished the docs): `npx tsc --noEmit` **0** / `npx vite build` **pass** /
`bash tools/i18n-check.sh` **OK** ／ `bash tools/doc-sync-check.sh` **0 FAIL** ／
`tests/auto-pair.test.ts` **all 50 green**.
⚠️ **The line above is the number at that moment on 2026-09-29** (the record of that batch, unchanged: that day it really was 50). **Late night of 2026-09-30,
after BUG-54's second settlement it is 57 items**, see the 📌 at the end of this section.
⚠️ **Which machine the frontend pass runs on changes the result** (both measured on 2026-09-29):

| Where run | Node | `heatmap` | `share-card` |
|---|---|---|---|
| **Host** | **v24.18.0** | **all 20 pass** | **all 46 pass** |
| **Container** (`podman exec -u 1000 … tauri-dev`) | **v22.23.1** | 20 items **1 fails** | 46 items **1 fails** |

The two that fail are both **month labels**—expected `8月`, actual `Aug`, root cause is that Node's **small-icu package has no
Chinese month names**, `Intl.DateTimeFormat("zh-CN")` falls back to English.

⚠️⚠️ **The criterion cannot just look at the `icu_small` boolean**: both sides' `node -e
'console.log(process.config.variables.icu_small)'` **都是 `true`, **yet behavior differs—
the host's small-icu has Chinese months (`month:"long"` → `八月`), the container's does not (→ `August`).
So this item must be **read together with the Node version**. The `src/i18n.ts` and `src/ui/heatmap.ts` imported by these two
**are clean on HEAD, not a single character changed in this batch**.

---

### 5.38 Verify "does `| 1 | 2 | 3 |` add extra backslashes on a round trip" (BUG-52, 2026-09-29, **measured with a window open**)

This item, after being fixed on 2026-09-27, only had 24 unit tests and **no window was opened**; this section fills that in. The scripts are kept in
`/tmp/起-52.sh` (start isolated instance and open the fixture) and `/tmp/切一个来回.sh` (run those five steps), rerunnable at any time.

**Fixture** (`/tmp/nota-gui/夹具-52.md`, below are the bytes **before running**, md5 `547b47cb72985200f336d3fe9b8b1407`;
after running `Ctrl+S` it will become `a25e524f2143f0dc23732dbe4fd8af10`—that is the line in the §criteria below; to rerun, first restore according to this content):

```markdown
| 1 | 2 | 3 |

普通一段，用来垫着。

| 甲 | 乙 |
| --- | --- |
| 1 | 2 |
```

the first line is a **normal paragraph** (no separator line after it)—exactly the line the user reported; the last one is a **real table**,
used to verify "after the fix, does a real table still become a table".

**Five steps**: start isolated instance (own `XDG_*`, `:93`, `GDK_BACKEND=x11`) open the fixture → click into the body →
`Ctrl+/` (switch to source, status bar becomes `Source`) → **`Alt+1`** (switch back to WYSIWYG, status bar becomes `WYSIWYG`) → `Ctrl+S`.

**Two criteria, both pass**:
- **That line has not a single backslash**: in the source frame it is `| 1 | 2 | 3 |`, after `Ctrl+S` the first line on disk is still it;
- **The real table did not fall apart**: after switching back, the 甲/乙 one is still a table, and on disk it is also a table.

⚠️ **The only line that was touched is a known leftover, not a defect of this batch**: `| --- | --- |` → `| - | - |`
(the "column width recomputed by the longest cell in that column" that was already in the `docs/05` §4.7 table). What `diff -u` reports is exactly
this line, the rest **byte-for-byte identical**, md5 `547b47cb…` → `a25e524f…` (two runs give the same value, it is deterministic).

⚠️ **`Ctrl+/` is not a toggle**—it is the keybinding of the **radio item** "View → Source Mode" (in `commands.ts`
`view.modeSource`, alongside `view.modeWysiwyg` / `view.modeSplit`), **pressing it again still switches to source mode**.
The first version of the script was written as a "toggle", so the status bar in the "switch back" frame still said `Source`—**almost recorded an "unverified" as "verified"**.
**Switching back to WYSIWYG is `Alt+1`** (`view.modeWysiwyg`). ⚠️ The criterion is the word in the bottom-right corner of the status bar (`WYSIWYG` / `Source`),
don't guess from the body's appearance.

### 5.39 Verify "loose heading: only bold during input, becomes a block on Enter" (item 90, 2026-09-30)

⚠️⚠️ **This section was changed twice that day, read this paragraph before running according to the table.** The first batch did what the 09-29 evening report said
(`docs/07` §3 item 90): loose mode `#你好` **is laid out at that heading level's font size**, only when you are "currently writing this paragraph"
it is not enlarged first. **The second batch that day overturned it entirely**—the user's exact words "**similar to `# 你好`. That is, without pressing Enter
it only shows bold, pressing Enter turns it into a heading.**", the two paths were thus merged (criteria and cost see `docs/05` §4.9c).
**The criterion for step ⑤ in the table below is already reversed**, and one of the old six frames measured **behavior that has already been deleted**.

The scripts are kept in `/tmp/起-90.sh` (start isolated instance: own `XDG_*` + `Xvfb :93`) and
`/tmp/敲-90.sh` / `/tmp/敲-90b.sh` (run the six steps below, capture one frame per step), rerunnable at any time.
⚠️ In the command that starts the instance, those three environment variables (`GTK_IM_MODULE=gtk-im-context-simple`,
`XMODIFIERS=@im=none`, `QT_IM_MODULE=none`) **are not optional** — if you do not turn off fcitx5 inside the container,
the keys sent in by `xdotool` will be swallowed by it via XIM; the symptoms are "Enter seems not to have been pressed, some letters are missing, the document is stuck at 3 characters and 2 lines",
**it looks like your own code has frozen the editor** (for the same pitfall see §5.11 Pitfall 3).

**Six steps** (capture one frame per step, save as `~/图片/nota-标题放大时机-20260930/`).
⚠️ The right column is **whether the old six frames are still valid for the new behavior** — the ones that are still valid do not need to be retaken; the invalid frame **was not retaken in this batch**:

| Step | Action | What should be seen under the new behavior | Old frame |
|---|---|---|---|
| ① | Type `hello` in an empty paragraph (control group) | Normal body text | ✅ |
| ② | Press Enter, type `#abc` (the **lenient** one: no space after the hash sign) | **Body text size**, only that line of text is **bold** | ✅ Visually consistent |
| ③ | Press Enter | **Becomes a heading block** (the `H1` badge appears in the gutter), and only then does the font size jump | ✅ Visually consistent, **different cause** |
| ④ | Click back into that line (read-only, do not type) | **Does not shrink**, still a heading | ✅ |
| ⑤ | Click to the end of the `#abc` line, type one `d` | **Does not shrink** — it is already a heading block, so that is adding text to the heading | ❌ **`90-4-往已有的那行敲字.png` measured behavior that has already been removed** |
| ⑥ | Press Enter, type `# foo` (the **strict** one, with a space after the hash sign) → then press Enter again | While typing, **only bold is added, the font size does not change**; after Enter it becomes a real heading | ✅ |

**Two criteria**:
- **During input, the font size in those two frames (the first half of ② and ⑥) matches the body text** — the enlargement only happens at the moment **Enter is pressed**;
- **③ and ⑤ now point to the same thing**: after `#abc` and Enter it is a **real heading block**, so clicking back does not shrink it,
and typing into it does not shrink it either (under the old behavior, ⑤ would shrink back to body text, which is the other side of the very criterion that was overturned).

⚠️ **What to look at in frame ③ is "whether the badge is there", not "whether the font size changed".** This is the easiest point to misread:
under the old behavior, after `#abc` and Enter it **is still a paragraph** (only the decoration is laid out at that level's font size); under the new behavior it is a **real heading block**
— at the moment of ③, the two **look exactly the same in font size**; the only difference is the `H1` badge in the gutter
(drawn by `instant-render.ts`, see `docs/04`). If you cannot tell them apart, you will mistake "both the old and new behaviors passed" for passing.

⚠️ **The new appearance added one thing that should be measured but was not measured in this batch**: after `#abc` and Enter become a block, **save to disk**; in the file it should be
`# abc` — **one extra space** (a heading node is always "hash sign + space + body text", see `docs/05` §4.9c
the "one cost" item). That is the **only exception** to "lenient mode does not change a single byte", and it is produced only by **the user pressing
Enter**. ⚠️ **This batch (the second batch) only changed code and documentation; this section was not run with a window open** — the table above is what the new
behavior should look like, not a measured result.

⚠️ **Do not guess the font size from the pixels of `import -window root`**: frames are evidence for humans to look at; the criteria themselves are in
the 19 items of `tests/heading-on-enter.test.ts` (both the scan range and the class names are asserted by position).
⚠️ Unit tests **cannot cover** the other half of this item: whether the decoration is attached, whether there is any change on screen, whether Enter really switches to
a heading block and opens the next paragraph — only a real window can prove that (that function needs a real `EditorView`, and tests have no view) —
so the frames in this section and that one test are **two legs**; that is what ② of the 📌 item in §6.3 is talking about.

📌 **2026-10-17 supplementary verification of the H1 button toggle**: open `UNIX®.md` in an isolated CDE instance, place the cursor in
the H1 heading, click `H1` once — the heading's `H1` badge and enlarged font size disappear at the same time, and it becomes body text;
click `H1` again, and the badge and heading font size are restored together. Scenario screenshots are in this run's temporary directory
`/tmp/nota-cde-ui/h1-off2.png` and `h1-on-again2.png`, `tests/heading-toggle.test.ts`
additionally pins 5 pure criteria. Source mode applies the same set of judgments line by line to the selection.

### 5.40 Verify "bottom bar redone following Typora + sidebar right-edge dragging" (2026-09-30, **measured with a window open**)

The user's exact words on 2026-09-30 (given together with three Typora screenshots):

> **Modify the bottom bar logic. This is Typora. The circle on the left shows/hides the sidebar; the second one toggles
> code/WYSIWYG mode. On the right is a minimalist token statistics display area. The sidebar is as in Figure 2.
> Note the changes below. And the right side of the sidebar can be dragged freely (as in Figure 3)**

⚠️ This section has two things that need to be measured separately: **the two buttons in the bottom bar + the word-count cell** (there should be a reaction as soon as you click)
and **the draggable edge of the sidebar** (you can only see it by holding and dragging). The former only needs a few clicks with a window open;
the latter is the only behavior in this batch **that has no unit test watching it** (`tests/sidebar-resize.test.ts` only pins
"clamping the width" and "three 240s with the same value"; pointer capture, real-time variable writing, and saving on release are not verified at all, see the 📌 item in §6.3).

**Start the instance** the same as §5.39 (your own `XDG_*` + `Xvfb :93` + those three IME environment variables;
⚠️ if fcitx5 is not turned off, clicks will look like they are lost, and this section **depends entirely on clicks**).

**1. The appearance of the bottom bar (three frames)**:

| Step | Action | What should be seen | Frame |
|---|---|---|---|
| ① | Start the instance, sidebar **closed** | In the bottom bar, **the lower-left corner is a hollow circle**; the second one is `</>`; **on the right there is only "N words"**; ⚠️ **no path, no `● 已修改`, no mode name, no "strict", no character count/line count** | `40-1-侧栏关着.png` |
| ② | Click that circle | The sidebar **unfolds**, and that button **immediately turns into a left-pointing chevron ‹** | `40-2-侧栏开着.png` |
| ③ | Click `</>` | Enter source mode, `</>` **turns into the accent color**; click back to WYSIWYG | `40-3-源码模式点亮.png` |

**Two criteria**:
- **The string of "absent" items in ①** is the focus of this batch (the user answered "delete all the rest") — compare cell by cell against that Typora image,
**any extra cell means it was not deleted cleanly**;
- **② passes only if that button changes shape**. ⚠️ Verifying only "the sidebar opened" is not enough: half of this batch is
**the icon changing with state** (closed = hollow circle, open = left-pointing chevron; this is exactly the one place missing from the three images the user gave),
and having the two icons change in the wrong direction (still drawing a circle when open) is the easiest mistake to make in this cell.

**2. Hovering over the word-count cell**: **hold** the mouse over it for about 1 second → a tooltip pops up
"N words · M characters · K lines · about J minutes".
⚠️ After using `xdotool mousemove` **you must wait**: the `title` tooltip does not pop up instantly (measured **2.5 seconds** is enough).
⚠️ That tooltip is **drawn by WebKitGTK itself** (not DOM drawn by us); `import -window root`
**can capture it** — it was captured in the 2026-09-30 measurement (`40-7-悬停词数.png`; the empty-document one showed
`0 words · 0 characters · 0 lines · about 1 min`). ⚠️ But **do not treat it as a hard criterion**:
it is drawn **outside** the window (in that frame the tooltip falls entirely below the window's lower edge), and its position is placed by the window manager,
so in another environment it may not be capturable. When it cannot be captured, **do not** conclude from that alone that "the tooltip is not wired up"; use another criterion:
the `FOLIO_EVAL_JS` route is called `nota_dev_*` in this repo (see §5.4), or just check whether that cell's
`title` attribute is present (the hover behavior itself is the browser's job, not our code).

**3. Drag the sidebar's right edge** (three frames):

| Step | Action | What should be seen | Frame |
|---|---|---|---|
| ④ | Move the pointer to the sidebar's right edge (**the hit area is the rightmost 6px of that column**, see `styles/sidebar.css`) | The cursor changes to **`col-resize`** (left-right double arrow), and **a vertical accent-color line** appears at the edge (width **2px**, not the whole 6px painted) | `40-4-悬停把手.png` |
| ⑤ | Press and drag right to about 380px wide (**do not release**) | The sidebar **widens immediately**, and the body text gives way; the cursor across the whole window is `col-resize`, and drag-to-select-blue **does not happen** | `40-5-拖动中.png` |
| ⑥ | Release, then **restart the instance** | The width **is still the same one** (≈380) | `40-6-重开还在.png` |

**Two criteria**:
- **During the drag in ⑤, the body text must not be selected** — if `user-select` is not turned off, the whole screen of text will be dragged blue,
and that is the only "looks broken" symptom in this cell;
- **⑥ It is still there after restart** only then is the whole chain connected (`--sidebar-width` → save on release → `applyTheme` writes back).
⚠️ **Verifying only ⑤ will let "not saved to disk" slip through**: the variable is written on `<html>`, so it definitely takes effect immediately,
and if the save-to-disk part is wrong it still looks fine.

⚠️ **Dragging to the narrowest/widest must stop at 180 / 480, not 0** (`夹侧栏宽`): if you drag too far left, the sidebar
**must not disappear** — dragging it to 0 width is equivalent to losing it, and the way it is lost is "invisible", so the user cannot find it back.
⚠️ In this item, **the unit test measures the function** (`tests/sidebar-resize.test.ts` second group);
what needs to be confirmed in the window is only "that cut is really connected to that drag path": drag hard all the way to the left, and the sidebar still has a narrow edge left.

**Measured (2026-09-30, this machine `:93`; window at root coordinates `150,70`, 1100×760)**:

| Frame | Measured | Conclusion |
|---|---|---|
| ① | Lower-left ○ + `</>`, on the right only `0 words`; path / `● 已修改` / mode name / "strict" / characters / lines **not a single cell present** | Pass |
| ② | Sidebar right edge falls at **x=389** (left edge 150) ⇒ **width 239 ≈ factory 240**; that column is drawn all the way to y=830 (window bottom), and TabBar and StatusBar are left only in the body-text column; the icon becomes ‹ | Pass |
| ③ | `</>` changes from gray to **`#78AEED`** (accent color) | Pass |
| ③b | Mouse rests on the word-count cell for 2.5 seconds | Pops up **`0 words · 0 characters · 0 lines · about 1 min`** (that box is drawn **outside** the window's lower edge) | `40-7-悬停词数.png` |
| ④ | Hit area x=383~389; on hover, **x=387~388** shows a 2px `#78AEED` vertical line | Pass (2px = 2px in CSS ⇒ this machine **DPR=1**) |
| ⑤ | Press and drag to root coordinate 530: right edge 529 ⇒ **width 379**; sampling the body-text area (x 600~640) shows only `#222226`, **no drag-blue** | Pass |
| ⑤b | Continue dragging hard to the left to x=40: right edge stops at **329** ⇒ **width 179 ≈ lower limit 180**, the sidebar **does not disappear** | Pass |
| ⑥ | After release, **`sidebar_width = 381`** appears in `settings.toml`; kill the process and restart, then open the sidebar again, right edge 530 ⇒ **width 380** | Pass (the whole chain is connected) |

⚠️ The command for measuring width (the jump point is the sidebar's right edge):

```sh
magick /tmp/frame.png -crop 1400x1+0+450 +repage txt:- |
  awk -F"[,:]" 'NR>1{print $1, $3}' | awk '{c=$2; if(c!=p){print $1, c; p=c}}'
```

⚠️ **Pitfall 1: this section needs to verify frame ⑥, so `cargo build` cannot be omitted**. On 2026-09-30, the first time this section was run,
`target/debug/nota` was still the one compiled at 21:59 the previous day, while `appearance.rs`'s
`sidebar_width` had only been added at 20:18 that day; at the time only `npm run build` was run (that is **frontend**),
so the backend did not recognize this cell at all — **dragging still dragged, releasing still released, but the save-to-disk shot silently did not happen**,
and restarting would always revert to the old value. ⚠️ **Frame ⑥ is the only frame that can catch it** (the first five frames will definitely all look good).
Corroborating evidence is that the sidebar width at that time was **486px** (neither 240 nor 480): the backend does not provide this cell ⇒
`applyTheme` computes `NaN` ⇒ `setProperty("--sidebar-width", "NaNpx")`
**overrides** the 240 in `theme/base.css`, and is itself invalid ⇒ the whole `width` declaration is invalid,
falls back to `auto`, and the width is stretched by the content (that sentence "No folder is open yet…").
In the same batch, `applyTheme.ts` has already been given a `Number.isFinite` fallback (see `docs/07` §4),
so **if 486 is measured again, it means that fallback was removed by someone**; but **"the binary is old" cannot be fixed by that fallback**,
only by `cargo build`. To judge old vs new, just one line: `ls -l --time-style=full-iso
src-tauri/target/debug/nota` 的 mtime 该**晚于** `src-tauri/src/settings/appearance.rs`.
⚠️ By the way: the screenshot coordinates in this section are all **root coordinates** (both `xdotool` and `import` take this),
and `import` **cannot capture the mouse pointer** — the measurement method for frame ④ is to measure that vertical line, not the cursor shape.

---

### 5.41 Verify "the two buttons that appear only when hovering over the bottom bar + the two small menus" (evening of 2026-09-30, ⚠️ **not run**)

The user's exact words that evening (given together with five reference images):

> **Modify the bottom bar logic again. Normally as in Figure 1; when the mouse moves into the area, as in Figures 2, 3, 4, 5**
> (in the "word count" small menu you can change which statistic is displayed)

⚠️⚠️ **This section is a checklist of "what should be verified", not a record of "verified"** — as of the time this line was written,
**it has not been run even once**. The change itself only passed the **static** checks (`npx tsc --noEmit`,
`node` ran `tests/status-metric.test.ts` 10 items, `bash tools/i18n-check.sh`,
`bash tools/doc-sync-check.sh`), and **none of them touch rendering, the pointer, or CSS**.
The three specific unverified things (also written in the header of the `tests/status-metric.test.ts` file):

1. **When the mouse moves into this bar, do the two buttons really appear** — the criterion is `styles/tabs-status.css`
in `.status-aux`'s `opacity: 0` and `.statusbar:hover` / `:focus-within`
two items. ⚠️ **This item can only be verified by screenshotting while hovering**: `.status-aux` uses `opacity`, not
`display`, so **in ordinary full-page screenshots they are also "transparent but occupying space"**, and if drawn wrong you cannot tell.
⚠️ The `import` / `FOLIO_SNAPSHOT` set **cannot capture the mouse pointer**, nor does it produce "where the pointer is resting"
— you need to use `xdotool mousemove` to move the pointer in and **hold it before taking the screenshot** (the precedent for that synthetic-input set is in §5.40).
the precedent for synthetic input).
2. **Whether the two small menus pop up in the right direction** — `StatusBar.tsx` measures **the top edge of the bottom bar**,
while `.status-menu-anchor .menu-popup` writes `bottom: calc(100% + 5px)`.
⚠️ Measuring the wrong line will make it **pop up outside the window** (this bar is flush against the window's bottom edge), and this is a
mistake **visible in a single screenshot**: the menu should be **above** that bar.
3. **Does clicking an item really change that cell** — `onPickMetric` → `updateSettings` →
the middle hop of the re-render chain (real React rendering) has no test watching it. ⚠️ **The acceptance mnemonic is the same as Pitfall 1 in §5.40**:
after changing `appearance.rs` you must `cargo build`, otherwise the save-to-disk shot silently does not happen,
and the symptom is "selected in the menu, changed immediately, and after restart it pops back to `0 词`".
To judge old vs new, it is still `ls -l --time-style=full-iso src-tauri/target/debug/nota`'s mtime
should be later than `src-tauri/src/settings/appearance.rs`.

⚠️ There is also one thing **known to be impossible**, do not treat it as a missed verification: the **very long language list** in reference Figure 3
(English (US) / Deutsch / Français …) **was deliberately not implemented** — WebKitGTK has no interface for "enumerating installed
dictionaries" (`commands/webview.rs` only exposes on/off), so that menu contains only
`自动检测语言` (= on) and `不使用拼写检查` (= off).
⚠️ This matter and "whether to bring our own spell-check engine" are **on the same axis**, and are still waiting for the user to decide;
before that, **do not put that string of language names up following Figure 3** — putting it up would be drawing a pie in the sky.

---

### 5.42 Re-verify "the `*` pair really renders as italics, and there really is no backslash on disk" (BUG-54 second time, late night 2026-09-30, **measured with a window open**)

The user's exact words that day: **"It still automatically inserts a slash. Rendering still did not succeed."** (attached screenshot: `*你好*` is upright, both stars are present).
⚠️ **He reported the same BUG twice**, so this pass was **measured byte by byte**, not "looks like italics".

The run method is the same set as §5.37 (your own Xvfb `:93` + isolated `XDG_*` + `NOTA_DEBUG=1`),
⚠️ **Both pitfalls were stepped on again, and are recorded as before**: ① Chinese `xdotool type` must carry `LANG=C.UTF-8`
(without it, it is `Invalid multi-byte sequence encountered`, and not a single character goes in);
② before starting, confirm it is **WYSIWYG** — source mode goes through CodeMirror and **does not run the Milkdown plugin at all**,
auto-pairing **does not exist** on that side, and it looks like "the fix did not take effect".

**Isolated instance**: `XDG_CONFIG_HOME=/tmp/nota-vis-0930/config`, `XDG_DATA_HOME=…/data`
(**A newly created empty directory ⇒ starting an instance is exactly WYSIWYG**; as of 2026-10-07 **any** instance works this way, no need to change the config first);
The binary is `src-tauri/target/debug/nota`, the frontend is hot-served by vite (`:5273`) —
⚠️ **This batch only changed `.ts`, no need to `cargo build`** (but if Rust was changed it must be rebuilt, see §5.40 pitfall one).

**Measure both paths once each; the criterion is "the bytes in the clipboard"** (not a screenshot): select all → `Ctrl+C` →
in the container `xclip -selection clipboard -o | od -c`.

| # | Scenario | How it was typed | Bytes in the clipboard | Conclusion |
|---|---|---|---|---|
| ③ | `x*你好` — **the third star is not typed** (this is exactly what the user reported) | Type `x`, type `*` (auto-completes the closing star), then use `xdotool type` to type `你好` | `x * 344 275 240 345 245 275 * \n` | **`x*你好*`, zero backslashes** ✓ |
| ① | `abc*abc*` — all three keys typed | After an existing `abc` on a line, type `*abc*` | `a b c * a b c *` | **Zero backslashes** ✓ |

⚠️ **Those two octal strings in `od -c` are Chinese**: `344 275 240` = `你`, `345 245 275` = `好` —
**Not a single backslash (`134`)** is present, whereas before the fix `\ *` would appear here.

**On screen** (the WYSIWYG pane, viewed with `magick -crop … -scale 350%` zoomed in):

- Both lines are **`x` upright + `你好` italic**, `abc` upright + `abc` italic;
- Next to each delimiter there is a **gray `*`** — that is the marker drawn by live rendering (**the asterisks are not eaten**,
so the user can still see where they are if they want to change back to literal asterisks);
- ⚠️ Switching to source mode (`Ctrl+/`), the shape read is byte-for-byte identical to the table above; **in source mode those two stars are
drawn by CodeMirror's syntax highlighting as small gray superscripts**, so it looks both like an extra space and like a missing character;
if it is unclear, crop a piece and zoom in (same as the note in §5.37).

**Wrap-up**: the instance has been `kill` (first `pgrep -af 'target/debug/nota'` to confirm the PID, **did not use `pkill -f`**),
both `ss -lx | grep nota` and `pgrep` are now empty, and `/run/user/1000/nota.sock` is gone too.
⚠️ **This step is not a formality**: if you do not exit after starting, the next **normal launch** will be silently handed off by the single-instance mechanism
(`exit(0)`, no output, no window), and the symptom is exactly the "**cannot open a window**" the user reported.

#### 2026-10-17 extension: windowed re-verification of `_` / `~` / backticks / `=`

This round used `DISPLAY=:99`, started with the new `XDG_CONFIG_HOME` / `XDG_DATA_HOME`
`src-tauri/target/debug/nota`, with the frontend hot-served by `vite :5273`. After typing line by line,
**select all → `Ctrl+C` → `xclip -selection clipboard -o`** read:

```text
x`code`
x*abc*
x~2~
x==hi==
x**bold**
```

The screen shows inline code, italic, subscript, highlight and bold respectively; the delimiters no longer remain as literal text.
⚠️ **This round caught and fixed a real problem on the spot**: the backtick initially wrapped only the first character into
`inlineCode`, and continuing to type would land as ``x`c`ode``. The reason is that the `inlineCode` mark is not right-side
inclusive, so `storedMarks` did not continue after one transaction; now `appendTransaction`
re-extends the mark when the cursor is right against the tail of the inline code, until the user types a backtick again to close it. After the fix, the same input
lands on disk as clean ``x`code` ``. The screenshot is
`/tmp/nota-smart-ui3/window-clean.png` (a temporary instance for this round, not saved as a repository asset).

### 5.43 Verify "the eight inline markers are **toggles**, not 'wrap-only'" (BUG-57, late night 2026-09-30, **measured with a window open**)

The user's exact words that day: **"Now if I select text that is already bold and press `Ctrl+B` again, it adds two more `*`. It should remove them.
Similarly for `Ctrl+I`, `U`, check the code. This problem only occurs in source or split mode."**
The run method is the same as §5.42 (own Xvfb `:93` + isolated `XDG_*`, this batch's directory `/tmp/nota-vis-b57`),
⚠️ **The same two pitfalls as before**: Chinese `xdotool type` needs `LANG=C.UTF-8` (this batch **used only ASCII `x` / `y` throughout**,
so it was not hit); before starting, confirm you are in **source mode** (this time `Ctrl+/` switched over from WYSIWYG).

**The criterion is "the bytes in the clipboard", not a screenshot**: before and after each action, `Ctrl+A` → `Ctrl+C` →
in the container `xclip -selection clipboard -o | od -c`. **The Chinese octal strings are not present here** —
this batch deliberately used single letters `x` / `y`, so the readings are obvious at a glance.

**The "selection" in each round was also measured**: `Ctrl+Home` + `Right`×n + `Shift+Right`,
before pressing `Ctrl+B`, do `Ctrl+C` once to confirm the clipboard contains **only that letter** (not "it looks selected").

| # | Before the action | What was typed | Bytes in the clipboard | Conclusion |
|---|---|---|---|---|
| ① | `**x**`, select `x` | `Ctrl+B` | `x` | **Removed** ✓ (before the fix this was `****x****`) |
| ② | `x` (result of ①) | `Ctrl+B` again | `* * x * *` | **Wrapped back** ✓ (toggling twice returns to the original) |
| ③ | `*y*`, select `y` | `Ctrl+I` | `y` | **Removed** ✓ |
| ④ | `y` (result of ③) | `Ctrl+I` again | `* y *` | **Wrapped back** ✓ |
| ⑤ | `<u>x</u>`, select `x` | **Menu Format → Underline** | `x` | **Removed** ✓ |
| ⑥ | `==x==`, select `x` | `Ctrl+Shift+H` | `x` | **Removed** ✓ |
| ⑦ | `x` (result of ⑥) | `Ctrl+Shift+H` again | `= = x = =` | **Wrapped back** ✓ |
| ⑧ | `**x**`, select the **whole paragraph** | `Ctrl+B` | `x` | **Removed** ✓ (this is another geometry: the delimiters are **inside the selection**) |
| ⑨ | `***x***`, select `x` | `Ctrl+B` | `* * * x * * *` | **Not a single character changed** ✓ (the ambiguous path, **did not** become `*****x*****`) |
| ⑩ | `x`, select `x` | `Ctrl+U` | `x` | ⚠️ **No response** ✗ — see below |

**⑧ and ⑨ are the two rows to watch most in this ledger**: they are exactly the two geometries in `editor/source-mark.ts`
(`**|x|**` and `|**x**|`) and that third result (`{结果:"不动"}`). ⚠️ ⑨ is especially important —
**if it were judged wrong, the result would be an irreversible `*****x*****`**, and in this batch **it was measured not to be**.

⚠️ **⑩ was newly hit in this round and is not the same disease as BUG-57** (registered as **BUG-58**):
**The `Ctrl+U` key never reaches the application at all** — pressed in both source mode and WYSIWYG, **the document does not change by a single byte**
(`x` is still `x`); whereas **the same command via the menu (⑤) works**. ⚠️ The other three keys measured in the same run
(`Ctrl+B` ①, `Ctrl+I` ③, `Ctrl+Shift+H` ⑥) **all arrive**, so it is not "the whole Ctrl family is dead",
**the one that is dead is exactly U** — among WebKit's built-in editing commands B / I / U are a group,
and the capture controller layer `src-tauri/src/format_keys.rs` **only intercepts B and I** (the two entries
`0x0062` / `0x0069` in the table in that file). ⚠️ **This does not match the old record in `docs/10` that "`Ctrl+U` pressed +7 bytes"** —
the old record is dated 2026-09-27 and **may not be the same arrival path** (the two lines for BUG-49/53 in `docs/07` say:
back then "underline works" was **WebKit itself** executing `execCommand` to insert `<u>`, and PM happened to recognize `<u>`),
**what this batch measured is "not a single character changed"**; of the two accounts **only the current measurement can be authoritative**, but that old record **is not deleted**
(the number and history are kept as before). ⚠️ **This item was not investigated further in this batch** (it is a key-arrival problem,
unrelated to the "toggle" criteria); either add U to the table `format_keys.rs`, or go with the user's
"shortcuts are configurable" and swap in another key — **both require the user's approval**.
📌 **Addendum on the afternoon of 2026-10-04 (the conclusion is reversed, do not act on the two sentences above)**: both of these options **are now void**.
It was found on the spot while writing `tests/key-conflicts.test.ts` — the root cause is **not** `format_keys.rs` (unrelated to this key,
the WYSIWYG side was fine all along), but that the collision list in `source.ts` **omitted `Mod-u`**: in CodeMirror's
`historyKeymap`, the entry `undoSelection` carries `preventDefault: true`, so the `ui/useMenus.ts` statement
`if (e.defaultPrevented) return;` **lets the whole key through**, and it is itself a no-op ⇒ "nothing happened" on screen.
⚠️ The explanation above that "WebKit itself executes `execCommand`" **is also void** (the same key was measured in **two modes**
twice, and source mode is the path this time). **See §5.47 ② for the post-fix re-verification readings**: after adding `Mod-u` to the list,
pressing `Ctrl+U` in source mode makes the body text immediately become `<u>下划线</u>` (the placeholder word is selected), and what is saved to disk is that byte string.

**Wrap-up**: the instance has been `kill` (first `pgrep -af 'target/debug/nota'` to confirm the PID, **did not use `pkill -f`**;
⚠️ the confirmation step this time **was not a formality** — in `/proc/<pid>/environ` it was first confirmed that
`DISPLAY=:93` + `XDG_CONFIG_HOME=/tmp/nota-vis-b57/config` before acting,
the host machine may still have the user's own window on `:0`), both `ss -lx | grep nota` and `pgrep` are now empty,
and `/run/user/1000/nota.sock` is gone too. ⚠️ The reason is the same as at the end of §5.42: if you do not exit after starting,
the next **normal launch** will be silently handed off by the single-instance mechanism (`exit(0)`, no output, no window).

### 5.44 Verify "the 160ms sidebar open/close is really running, and dragging is not slowed down by it" (late night 2026-09-30, **measured with a window open**)

There is only one criterion: **both directions must capture an intermediate frame that is "neither 240 nor 0"** — if you only look at the first and last frames,
"with animation" and "without" look exactly the same. Plus one reverse criterion: **the drag path must not be half a beat slower because of it**.

The run method is the same as §5.43 (own Xvfb `:93` + isolated `XDG_CONFIG_HOME`, script `/tmp/nota-vis-c/`,
frames in `/tmp/nota-vis-c/shots/`), measuring **the x coordinate of the 1px border on the right edge of the sidebar**.

**① Collapse (`Ctrl+Shift+L`) — each frame is counted from the moment of pressing**

| Time | Right-edge x |
|---|---|
| 102ms | **222** |
| 169ms | **81** |
| 396ms | **6** |
| 619ms (final state) | **0** |

⚠️ **The two intermediate frames are the point**: without `transition` the four frames would be the same number (either 240 or 0).
The final state is the clean editor background `(34,34,38)` all the way through, **with no leftover 6px handle** (`border-right-width`
is collapsed along with it, see `styles/sidebar.css`).

**② Expand (same key)**: the first frame captured is **5** → final state **240** (= the 240 of
`--sidebar-width` in `theme/base.css`).

**③ The drag path (must have no damping)**, measured next in the same instance:

| Action | Landing point | On disk |
|---|---|---|
| Press and hold at x=236 | 400 | `sidebar_width = 400` |
| Hold still for 0.6s | 360 | `sidebar_width = 360` |
| **Keep holding**, fling the pointer from 360 to 180 in one go, **take a frame 80ms later** | **180** | `sidebar_width = 180` |

⚠️ **The last row is the criterion**: if `transition` were still attached to the drag, at 80ms that edge should still be traveling
between 360→180 (around half of the 160ms easing); measuring **180** means
`body.resizing-col .sidebar { transition: none }` is really in effect.
⚠️ The x=240 click **missed**: the handle's hit area is 6px **inward** from the right edge (`right: 0; width: 6px`),
and x=240 is exactly outside it — this is the same thing as the note in §5.40.
⚠️ The 400 read after the first drag was an artifact of **the screenshot racing ahead of the reflow** (holding still for 0.6s and reading again gives 360),
**do not take it as "it drifts after dragging"**.

⚠️ **The two items not measured in this batch must not be treated as verified**: ① the `@media (prefers-reduced-motion: reduce)`
section was only written following the conventions of `docs/04` §3.2 (toast) + `menubar.css` / `extras.css`,
**it was not tried with the system setting changed to reduce in an open window**; ② the `inert` in the collapsed state (Tab focus and screen readers cannot get in)
**was not actually walked through by pressing Tab**.

**Wrap-up**: the instance has been `kill` (`pgrep -af 'target/debug/nota'` to confirm the PID →
in `/proc/<pid>/environ` confirm `DISPLAY=:93` + `XDG_CONFIG_HOME=/tmp/nota-vis-c/config`
before acting, **did not use `pkill -f`**). ⚠️ Afterwards `pgrep` still has one **`DISPLAY=:0`** left —
**that is the user's own window, not touched**.

### 5.46 Verify "the three things changed to follow Typora's formula editing" (late night 2026-10-04, **all three clicked through with a window open**)

Half of the criteria for this batch (`docs/07` BUG-60/61/62 + BUG-63/64 caught by visual inspection) are in pure logic tests,
and half can only be seen with a window open. The window was started following the four steps in §5.1 on **`:93`**, plus two specific to this batch:

```sh
# ① 用户的 Nota 正在 :0 上跑（PID 用 pgrep -af 认），单实例的 socket 落在
#    $XDG_RUNTIME_DIR —— 不换目录的话第二份会**把窗口转交给用户那一份**然后自己退出。
podman exec -u 1000 tauri-dev mkdir -p /tmp/nota-93 && chmod 700 /tmp/nota-93
podman exec -d -u 1000 -w "$PWD/src-tauri" \
  -e DISPLAY=:93 -e GDK_BACKEND=x11 -e WAYLAND_DISPLAY= -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  -e XDG_RUNTIME_DIR=/tmp/nota-93 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -e LANG=C.UTF-8 -e LC_ALL=C.UTF-8 \
  tauri-dev ./target/debug/nota /tmp/nota-数学目检.md
```

⚠️ The `XDG_RUNTIME_DIR` switch **must be given when starting the process** (`single_instance.rs::socket路径` reads it),
switching afterwards does not work. ⚠️ `GTK_IM_MODULE=gtk-im-context-simple` + `XMODIFIERS=@im=none` is the §5.4
item (the host `fcitx5` grabs synthetic keypresses) — this batch **needs to type Chinese** (`$ 你好 $`), and without this pair even ASCII
may be eaten by composition. ⚠️ `LANG`/`LC_ALL=C.UTF-8` is also the §5.4 item (`xdotool type` needs it to type multibyte).

**① Space criterion (BUG-62) — pass, ⚠️⚠️ but this whole item was retracted that same afternoon** (that day the user, on this criterion,
hit `$ \LaTeX $` no longer rendering, and decided "retract the whole item"; `收严公式` has been deleted cleanly). **The readings below are only valid for
the moment on the morning of 2026-10-04**; after the retraction the behavior is the opposite, see §5.47. It is kept because: it records
that "this criterion **did** work as designed" — the retraction was **not** because it did not take effect, but because it took effect too broadly.

In the fixture, three (`- $ 你好 $` / `- $你好 $` / `- $ 你好$`)
open as **plain text**, and `价格 $100 和 $200 元` too; `$x^2+\alpha$` still renders as a formula.
⚠️ **The typing path was measured separately once**: typing `$ 你好 $` at the end of the line (`xdotool type`), what remains on screen
is exactly those five characters, **not turned into a formula** (this is the other half of the "I convert it the way the parser reads it" stance).
⚠️ For the save path, after `Ctrl+S`, `cat` the file on disk: those three lines **did not change byte for byte**.

**② Empty `$$` (BUG-61) — pass.** Typing `$$` at the end of the line + **one space**: that line keeps a string of `$$ ` (**does not** create a block,
the old behavior was to immediately turn into an empty formula block). Then typing **Enter**: an empty block formula is created, the source box contains
`$$\n$$\n`, the middle line is the hint "empty formula block · click to write LaTeX", and the cursor lands on the middle line.

**③ Command suggestion popup — pass (two forms).** Typing a `\` in the source box of the block formula and the inline formula respectively: both pop up
the ten common columns (`\frac` has a fraction line drawn next to it, `\right` has an adaptive right parenthesis drawn, and neither the font size nor the column width pushes out of
the body column). Typing `\fr` filters to one entry, typing `\sq` filters to one entry (**after filtering the selection returns to the first entry**), Enter accepts it
(the source becomes `\sqrt{}`, **the cursor lands inside `{}`**, the popup collapses, the panel stays in edit state), and clicking an entry with the mouse also accepts it
(after accepting, the cursor is still in the source box — **focus was not knocked out by ProseMirror**). The inline variant's popup is the **inline `span`**
tree, attached below the source, with the same form as that Typora screenshot.

**⚠️ Two issues caught on the spot by visual inspection (both fixed, `docs/07` BUG-63/64)**:
- **Only nine entries fit**: the `max-height: 220px` in `math.css` was estimated as "about 21px per entry",
but measured in the real window from the screenshot it is **24.7px per entry** (`\frac` is the tallest, `\alpha` is the shortest, taking the line spacing)
⇒ 220px fits nine entries; the tenth, `\theta`, is outside the box, and when pressing ↓ to the tenth entry **the list does not scroll** — the selection "disappears"
(in the screenshot none of the ten rows is highlighted). After removing that limit, re-verified in the same window: all ten rows are present,
and after pressing ↓ nine times the highlight **stays on `\theta`**.
- **The `\right` row is red**: the preview cell draws KaTeX's `ParseError` in red
(the sample falls back to "empty string = same as the name", and `\right` cannot stand without the paired `\left`).
After replacing the sample with `\left. x \right)`, draw a closing parenthesis in that cell.

⚠️ **Not measured in this batch (must not be treated as verified)**: `Tab` received that one (only pressed Enter), `Escape` **the first press
only received the popup** (that press received the popup and the panel together, not observed as two separate steps), that **small corner badge** when physics is on,
whether the candidate column will overflow when it is flush against the **right edge of the body text**.

⚠️ **A pitfall hit on the fixture (not a defect)**: the fixture contained a line "only one `$$` plus a space",
and as a result **the entire rest of the document was treated as one block-level formula** (the flow math of `remark-math` was not closed and consumed everything to the end of the file),
and the remaining part on screen became a single line of red KaTeX error. ⚠️ This is **upstream parser behavior** and unrelated to this batch
(`收严公式` only handles `inlineMath`), but to verify "an empty `$$` must not become a formula" **you cannot rely on the `$$` in the file**—
that one is an **input rule** and must be typed in the window.

**Wrap-up**: both instances were killed by explicit PID `kill` (each time first `tr '\0' '\n' < /proc/<pid>/environ`
to confirm `DISPLAY=:93` + `XDG_RUNTIME_DIR=/tmp/nota-93` before acting, **`pkill -f` was not used**).
⚠️ The **`DISPLAY=:0`** in `pgrep -af 'target/debug/nota'` **is the user's own window and was never touched throughout**;
the Xvfb of `:93` was kept (still needed for the next visual inspection).

### 5.47 Verify "undo the fifth cell" + "BUG-58 closed" (2026-10-04 afternoon, **both were measured with the window open**)

Both items in this batch were **reported by the user that day** (① "suddenly normal input can't preview LaTeX anymore" ② BUG-58), and the criteria for both
are not in pure logic tests—① is "does it render on screen", ② is "can a single key reach the application". The window was started following the four steps in §5.1
on **`:93`**, plus the two items in §5.46 (`XDG_RUNTIME_DIR` must be changed **at process start**, `GTK_IM_MODULE=simple`
＋ `XMODIFIERS=@im=none`）。

⚠️ **A pitfall hit in this batch, worth recording separately** (fell into the same spot twice): `pgrep -af 'target/debug/nota'` will
**also match the `bash -c` wrapping it** (the command line carries the same literal string), so the rule "after confirming `environ` then
`kill`" **checked the wrong process**—`/proc/<pid>/environ` had no `XDG_RUNTIME_DIR=/tmp/nota-b58/run`,
the `&&` chain broke, and the old instance did not die. Then **the second instance launch was handed over by the single-instance socket (`/tmp/nota-b58/run/nota.sock`)
to that old instance**, so "the newly launched one" never appeared—what was measured was **the state of the previous instance**
(that time it was "pressing `Ctrl+U` in source mode", actually running in a WYSIWYG instance, readings void).
⚠️ **Identify processes by the cmdline column**: the real process looks like `./src-tauri/target/debug/nota /tmp/…`,
the two `bash -c` wrapper layers look like `…/shell-snapshots/snapshot-bash-….sh`. **First `pgrep -af` to print the full text,
see clearly which line is the binary**, then `kill <PID>`.

**① Undo the fifth cell: pass.** Fixture `/tmp/nota-math/试.md` (`$\LaTeX$` / `$ \LaTeX $` /
`甲 $E=mc^2$ 乙` / `$$\int_0^1 x\,dx$$` / `价格 100$ 起`), opened in **split mode**:

| What to look at | **Before** undo | **After** undo |
|---|---|---|
| The `$ \LaTeX $` line in the right pane | **Not rendered** (literal text as-is) | **Rendered as LaTeX badge** |
| Right pane `$\LaTeX$` | Rendered | Rendered (unchanged) |

⚠️ **The typing path was also verified for the same item** (the criterion is the same ruler as the parsing side; both sides must undo together): typing in source mode
`$ 你好 $`, what remains on screen is just those characters, **not turned into a formula**—consistent with actual behavior.
⚠️ **The "cost of undo" was also measured** (must be recorded truthfully; it is not "undo and everything is fine"):
- Open the fixture in **WYSIWYG**, `Ctrl+S` save, `diff` the file on disk: `$ \LaTeX $` ⇒ **`$\LaTeX$`** (both inner and outer spaces gone).
- Saving the same way in **split** and **source** modes: `diff` **no output** (byte-for-byte identical)—those two paths do not go through serialization.
⚠️ Only these two together form the complete shape of the "cost": **spaces are only lost on the WYSIWYG path**. The user chose
"rendering first"; the solution (recording separately "whether there are spaces on both sides of the value") is left in `docs/07` §3 item 54.

**② BUG-58: pass (the `Ctrl+U` in source mode really reaches the application now).** Fixture `/tmp/nota-b58/fix.md`
(one byte of body text: `<u>x</u>`; `view_mode = "source"` written in
`$XDG_CONFIG_HOME/nota/settings.toml`).
⚠️ **As of 2026-10-07 that config preset no longer works** (`view_mode` retired): to reproduce this round,
after starting, first press `Ctrl+/` to switch into source mode, then click into the body text—that is an in-session switch and still works as before.
Four steps:

1. Start the window, `xdotool` click into that body line — screenshot: `<u>x</u>`, cursor at line start (**the disk also has these three bytes**).
2. Press `Ctrl+U` — screenshot: the body becomes **`<u>` + the three characters "下划线" (highlighted/selected) + `</u>` + `<u>x</u>`**.
3. Press `Ctrl+S` — `od -c /tmp/nota-b58/fix.md`:
   `< u > 344 270 213 345 210 222 347 272 277 < / u > < u > x < / u > \n`
(`344 270 213 345 210 222 347 272 277` is exactly the UTF-8 of the three characters "下划线").
4. Wrap-up: `kill` kill that PID (first verify `environ`).

⚠️ **Those three characters are a "placeholder word", not "characters the user typed"**—in `editor/source.ts`
the last parameter of `切换行内标记(view, "<u>", "</u>", t("Underline"))`, when the selection is empty,
`@codemirror/commands`'s `wrapSelection` **is inserted and selected** (the highlighted segment in the screenshot is it).
⚠️ **So the criterion for this item is "the text on screen changed"**, not merely "pressing it did not error": if `Ctrl+U` is still
held by CodeMirror, what runs is `undoSelection`, which is a **no-op**—**not a single byte of the file will change**.
⚠️ This exactly supplies the **opposite reading** to the phrase "not a single byte of the document changes" in the first measurement of BUG-58 (§5.43 ⑩).

⚠️ **Not measured in this batch (must not be treated as verified)**:
- **`Ctrl+U` on the WYSIWYG side**: both the first measurement (§5.43 ⑩) and this re-verification were in source mode. ⚠️ However, that side
**has no CodeMirror at all**, and the `撞车键位` list does not participate there—it was not measured because **there is nothing measurable**,
not because "it should be fine".
- **`e.defaultPrevented` on the real key chain**: this time what was measured was the **result** (the text changed), the probe was not run again;
the mechanism of "being let through" was determined earlier on 2026-10-04 when measuring `document.title` (§5.43 ⑩).
- **`Alt+↑` / `Alt+↓`** (the two items of `故意不摘`): this batch only verified that "they **still** are in the list and **really** are colliding"
(`tests/key-conflicts.test.ts` third group), did not open the window to press them.

### 5.48 Verify "`Tab` / `Shift+Tab` in tables" (item 55 ②③, 2026-10-04, **all nine on-site cases measured with the window open**)

The window was started following the four steps in §5.1 on **`:93`**, plus the two items in §5.46 (`XDG_RUNTIME_DIR` must be changed **at process start**,
`GTK_IM_MODULE=gtk-im-context-simple` ＋ `XMODIFIERS=@im=none`）。`xdotool` / `import`
all run inside the container (not installed on the host). Fixture `/tmp/nota-tab55/表.md`:

```markdown
# 表格 Tab 目检

| 甲 | 乙 |
| --- | --- |
| a | b |

末尾一段。
```

⚠️ **Establish a baseline first**: the first `Ctrl+S` will normalize the separator row `| --- | --- |` into `| - | - |` (**WYSIWYG
serialization**, unrelated to this change); after that, **saving without changes is a byte-for-byte no-op**. All readings are **bytes on disk**:
look at `md5sum` together with the body text; ⚠️ additionally, at each step check whether `mtime` has advanced—**"save failed" and "saved with no changes"
have the same md5**, and md5 alone cannot distinguish them.

| # | On-site (where to click · what to type) | Expected | Actual (bytes on disk) |
|---|---|---|---|
| ① | Click the center of the first cell of the data row `(300,344)` → `Tab` | Cursor moves to the cell on the right, **not a single byte of the file changes** | md5 `5d068a37` → `5d068a37` ✓; then typing `1` lands in the right cell (`\| a \| 1 \|`) |
| ② | Then `Shift+Tab` → type `2` | Move back to the left cell, file unchanged | md5 unchanged ✓; `2` lands in the left cell (`\| 2 \| 1 \|`) |
| ③ | Click the center of the **last cell** of the data row `(700,344)` → `Tab` | **Add a row** at the end of the table, cursor lands in the first cell of the new row | `\|   \|   \|` appears on disk (md5 `9811d43b`) ✓; typing `3` lands in the first cell of the new row (`\| 3 \|   \|`) |
| ④ | Click the **first header cell** `(300,274)` → `Shift+Tab` → type `9` | **This key is swallowed**, nothing happens (**but focus must stay in the editor**) | md5 unchanged ✓; `9` **still lands in the same cell** (`\| 甲9 \| 乙 \|`)—this is the criterion for "focus did not fly away" |
| ⑤ | Click the first cell of the data row → `Shift+Tab` → type `4` | Upstream workaround: cross rows back to the **last header cell** | md5 unchanged ✓; `4` lands in the second header cell (`\| 甲9 \| 4 \|`) |
| ⑥ | Click the center of the last paragraph `(270,473)` → `Tab` | **Indent as before outside the table** (the two spaces of `indent`) | The paragraph becomes `末尾一段  。` (md5 `16f024f3`) ✓ |

⚠️ **③ is the criterion for "a new row is added", not "no error"**: the added row on disk is literally `|   |   |`; whereas if `Tab`
were still in the hands of `indent`, what appears on disk is **two spaces** (`| 乙␣␣ |`)—the two md5s are completely different.

⚠️ **④ is the criterion for "focus"**: the key being swallowed **leaves no trace in the file**, so the only criterion can be "after being swallowed, the next
typed characters still land in the same cell". The first time this item was measured it was **red** (the typed `9` / `T` all disappeared), and it was exactly this
that exposed the pitfall below.

#### ⚠️ What really took time in this batch: this key in the real window is not at all what it looks like

The first version of the criterion was `if (event.key !== "Tab") return false;`—**all 55 unit tests green, yet in the window the entire
`Shift+Tab` was broken**. The way to catch it: **inject a temporary debug bar into the page** (`position:fixed`'s `<pre>`,
logging `window`'s **bubble-phase** `keydown` (at this point `event.defaultPrevented` is already the answer to "did anyone intercept it")
+ `focusin` / `focusout`). First reading (screenshot examined line by line):

```
key=Shift shift=true 默认被拦=false target=DIV.ProseMirror editor ProseMirror-focused
focusout from=DIV to=BUTTON          ← 焦点真的飞出去了
focusin  to=BUTTON
key=Unidentified shift=true 默认被拦=false target=DIV.ProseMirror editor
```

⇒ **`event.key` is not `"Tab"`, it is `"Unidentified"`**. The reason is that **GTK/X11 sends `Shift+Tab` as another
keysym `ISO_Left_Tab` (`0xFE20`)**, WebKit cannot give a name (`event.code` is also empty), only
`event.keyCode` is still `9`. Upstream `prosemirror-keymap` recognizes keys by first checking `keyNames[event.keyCode]`,
so **it recognizes it** ("the middle cell" in both directions was originally handled by it), whereas the version that only compared `event.key` let the entire key through
—handed to the browser's default action, which is "move focus out of the editor". After changing to
`event.key !== "Tab" && event.keyCode !== 9`, the same spot was captured again:

```
key=Unidentified shift=true 默认被拦=true  target=DIV.ProseMirror editor ProseMirror-focused
```

(the two lines `focusout` / `focusin` **no longer appear**, and the `9` typed in cell ④ really landed in the cell.)

⚠️ **Two pitfalls the probe itself hit, recorded to save next time**:
- **The host has no `xdotool` / `import`**, always `podman exec -u 1000 -e DISPLAY=:93 tauri-dev …`.
Calling directly on the host only yields `未找到命令`—⚠️ **that error line mixes with the real output in the container**, and the first pass
misread "the save step did not run" as "the file was not changed" exactly this way.
- The debug bar is `position:fixed; top:0`; once it accumulates a dozen or so lines it is ~200px tall, **exactly covering the header row**: the next
several clicks all landed on it (the `target=BUTTON.status-btn status-aux` that popped up in the readings is focus running off to
that toggle in the bottom bar). Adding `pointer-events:none` to it restored things immediately.

⚠️ **Not measured in this batch (must not be treated as verified)**:
- **`CellSelection`** (drag-selecting multiple cells / clicking a cell edge to select the whole cell): ⚠️ clicking the edge to select the whole cell **really happens**—in this batch twice
clicking `(588,344)` landed on a column boundary (the debug bar showed `resize-cursor`), and the reading was voided on the spot. On that path `Tab`'s
behavior **was not measured in this batch** (nor in unit tests: `goToNextCell` itself recognizes `CellSelection`, and not a single word of this item's criterion
was added for it).
- **Source mode**: there `Tab` has nothing bound to it, and this item only touched the WYSIWYG side (item 55 is about tables).
- **`Mod-]` / `Mod-[`** (the two sibling key bindings upstream): not pressed.

---

### 5.49 Verify "the four About pages + license dialog + the batch of 'delete all' on the settings page" (2026-10-04, **measured with the window open, caught two real defects**)

The code in this batch is the "About" rearrangement (three sentences from the user) + the "delete all" of explanatory copy on the settings page.
⚠️ It is **pure deletion + layout change**, and none of the four gates can cover "after deletion, does every page still look right",
so **the window must be opened**. This section is the on-site record of that time.

#### How to run

The window was started on **`:94`** (`Xvfb :94 -screen 0 1400x900x24`, that process on the host;
⚠️ `/tmp/.X11-unix` is the same on both sides, so **screenshots are taken on the host, `xdotool` runs in the container**):

```sh
B=/tmp/nota-目检-关于
podman exec -u 1000 -w <仓库> \
  -e DISPLAY=:94 -e GDK_BACKEND=x11 -e WAYLAND_DISPLAY=nota-disable \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none -e LANG=zh_CN.UTF-8 \
  -e XDG_CONFIG_HOME=$B/config -e XDG_DATA_HOME=$B/data \
  -e XDG_RUNTIME_DIR=$B/run -e XDG_CACHE_HOME=$B/cache \
  -d tauri-dev ./src-tauri/target/debug/nota
# 截图（宿主）：DISPLAY=:94 magick import -window root /tmp/x.png
# 点击 / 按键（容器）：podman exec -u 1000 -e DISPLAY=:94 tauri-dev sh -c 'xdotool …'
```

⚠️ Isolating `XDG_RUNTIME_DIR` **still cannot be skipped** (`nota.sock` single instance, see §5.28);
⚠️ At wrap-up **you must shut down your own instance**, otherwise the next person to open the window (usually the user themselves) will have the window
handed to that invisible instance and then `exit(0)` (§5.28 item).

Path into "About": menu bar `关于 → 关于 Nota` (`about.about` **has no mnemonic key**,
so you can only click the menu—`Alt+M` opening the menu bar first is unnecessary, that bar is drawn by default).

#### ① "About" home page + three subpages

| Screen | What is seen |
|---|---|
| Home page | Large icon + `Nota` + "Nota contributors" + version pill `0.3.0`; below, **four rows**: Troubleshooting `(T)` / Permission list `(P)` / Acknowledgments `(C)` / Legal information `(L)`, with `›` at the row end |
| Troubleshooting | **Two tables**, subheadings "Build information" and "Local information"; the data is real (table below) |
| Permission list | Header "Permission description ｜ Remarks" + ten rows |
| Acknowledgments | Only entries (Tauri / React / Milkdown·ProseMirror / KaTeX / Mermaid / mlua·Lua / vscode-icons …), **the `THIRD-PARTY.md` guidance sentence below is gone** |
| Legal information | Blue underlined "**BSD-2-Clause License**" + "Copyright (c) 2026, Nota contributors" |

**Actual measured values** for this pass of "Troubleshooting" (this machine, this `debug` build; both criterion and archive):

| Cell | Value |
|---|---|
| Package version | `0.3.0` |
| Build time | `2026/10/4 19:17:07` |
| Build host | `toolbx` |
| Build platform | `Linux 7.2.7-200.fc44.x86_64` |
| Target triple | `x86_64-unknown-linux-gnu` |
| Build profile | `debug` |
| `rustc` / `cargo` | `1.98.1 (…Fedora 1.98.1-1.fc44)` ／ `1.98.1 (…1.98.1-1.fc44)` |
| `node` / `npm` | `v22.23.1` ／ `10.9.8` |
| `tauri` / `webkit2gtk` / `gtk` / `mlua` | `2.11.6` ／ `2.0.2` ／ `0.18.2` ／ `0.11.1` |
| OS / kernel / architecture | `Fedora Linux 44 (Toolbx Container Image)` ／ `7.2.7-200.fc44.x86_64` ／ `x86_64` |
| GTK version / WebKitGTK version | `3.24.52` ／ `2.52.5` |

⚠️ **The two sets of numbers describe two different machines**—"Build information" is **the packaging machine** (`build.rs` at compile time
hard-coded into `OUT_DIR/build_info.rs`), "Local information" is **the machine in the user's hands** (sampled fresh each time).
The "build host `toolbx`" produced when running in the container is direct evidence of "the container machine".

#### ② License dialog

Click that hyperlink → a second-level dialog opens **in-process**: title "BSD-2-Clause License", body is
**the real full BSD-2 text** (`Redistribution and use in source and binary forms…`,
the two `Redistributions…` clauses, the entire `THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS…`
all-caps disclaimer), with a "Close" button at the bottom right.
⚠️ The full text comes from **the `LICENSE` at the repository root** (`?raw`), so "the text in the dialog matches the text in the file"
is **not something achieved by copying it correctly by hand**—there is no second copy in the dialog at all.

#### ③ ⚠️⚠️ The two real defects caught (fixed on the spot, both in this section)

**Defect A — the two-faced table of "Permission list" (right column pressed right against the left column)**

How it looked on the first pass: the left column was squeezed to **four or five characters wide**, the right column was laid out flush against it, and the text of the two columns ran together into one sentence
(`用默认程` + `正文里点到外部链接…` read like a single sentence). The table itself is **valid**, it just can't be read.

The root cause is two CSS rules colliding: the shared one on `.about-table th, .about-table td`
`overflow-wrap: anywhere` squeezes each cell's **min-content width down to a single character**,
and `table-layout: auto` then squeezes the left column to its minimum and the right column hugs it. The fix is to make column widths **no longer derived from content**:

```css
.about-table-2col { table-layout: fixed; }
.about-table-2col thead th:first-child,
.about-table-2col tbody td:first-child { width: 32%; padding-right: 16px; }
```

After the change, re-shooting the same page: the header "Permission description | Remarks" is in place, and the two columns each take their own share.

**Defect B — a single `Esc` closes both layers of the box at once**

"Legal information" → click the hyperlink (the license box opens on top of the About box) → press `Esc` once:
**both layers are gone**. By design only the top layer should close.

Root cause: when `ui/useModalTrap.ts` claims `Esc` it only `preventDefault()`, and **does not
`stopPropagation()`**. It is bound to window's **capture** phase, while `AboutDialog`'s
"close the whole box" listener is bound to window's **bubble** phase — `stopPropagation` cuts off the entire
traversal (including the bubble-phase visit to the same window), so adding it is enough.
The line in `AboutDialog` saying "if the license is open, return" is the **second** guard; keep it, both guards are needed.

After the fix, re-shoot: `Esc` → the license box is gone, and the **About box is still on the same page** (Legal information);
the "Close" button path was already correct (going back also lands on the Legal information page).

**Defect C — the overlay scrollbar covers the last character of every line**

In "Troubleshooting", the `rustc …(Fedora 1.98.1-1.fc44)` line, and the **last character** of every line of the license body
are covered by that overlay scrollbar (WebKitGTK on this machine uses a **trackless overlay bar**).
Give each of the two scroll areas a `padding-right: 12px` (`.about-page-body` / `.lic-text`).
⚠️ `scrollbar-gutter` can't control the overlay bar; only padding works.

#### ④ The batch of "delete everything" on the settings pages: **all eleven pages opened and inspected one by one**

`Ctrl+,` into settings, clicked through all eleven items in the left column **one by one and captured a frame for each**:
Files / Editor / Images / Markdown / Export / Appearance / Document theme / Shortcuts / Forced focus / Extensions / General.

The criterion is **the reverse** — not "looks nice", but **every page has only "setting name + control" left**,
not a single line of gray text. Conclusion confirmed page by page: all eleven pages have only names and controls left,
`help` bubble (the `?` after the label), `description` (the small text under the label), `<Note>` all three
not one remains. ⚠️ Three places are **deliberately kept**, don't treat them as leftovers:

| Kept | Why it isn't a "description" |
|---|---|
| The line under the "General → Interface language" label: "Currently in use: zh-CN (this cell stores the setting, which may be 'Auto')" | It is the **current state**, changing with the language reported by the host |
| The `?` on "Appearance → Interface style" (on the group title) | Inside is "**currently** using X: one sentence"; the import path takes another branch; the value is not a literal |
| The "Document theme → four scopes" group (one line of `Value`: "only affects display, not a single byte is written to files") | One sentence stating the **consequence** (changing this doesn't touch files), neither a description nor a recommendation |

⚠️ Two items **restored** in the same batch (the **error receipts** mistakenly deleted in `ImageUploadGroup`):
"Failed to read upload settings: …" and "The last save didn't go through: …".
⚠️ **They are error reports, not copy**: when that group fails to read, no controls are drawn and `return null` silently,
what the user sees is "this group isn't on this machine"; when a write fails, only the value is bounced back, and what the user sees is
"what I changed reverted by itself" — **both look like Nota is broken, not like an explainable failure**.
The description-deletion batch **must not touch them**.

#### Not measured (must not be treated as verified)

- **The `accesskey` bracket pair** (whether `Alt+T` / `Alt+P` / `Alt+C` / `Alt+L` are actually recognized):
this pass was done entirely with the mouse, **those key combinations were never pressed**. The item remains open in `docs/07`.
- **What these boxes look like under interface styles other than dark**: only checked in the host default tier.
- **"About" in a narrow window / with large font size**: the window was not shrunk nor the font size increased before shooting.

### 5.54 Verifying "the context menu is fully taken over" (2026-10-04, ✅ **opened a window and actually shot it**)

This batch (`docs/04` §2.1d) **intercepts the entire English native menu** of WebKitGTK and draws its own.
The 30 items in `tests/context-menu.test.ts` only reconcile **whether the table is correct** (whether the id can be found, whether there is a handler),
**it doesn't open a window or build a DOM** — what it looks like when drawn, whether the keyboard works, whether `execCommand` works,
none of that is covered. The following is **an account measured from a real window** (`:98` Xvfb + isolated `XDG_*`,
recipe at the end of this section). ⚠️ **The first thing measured wasn't "do the four commands work", it was six defects** —
they are all of the kind invisible when "all four gates are green".

> ⚠️ **`docs/07` item 93 ⑩ originally said "two items that can only be settled by opening a window, not one settled in this batch". This section is how those two are settled.**
> The re-verification frames after the fix are kept in `/tmp/nota-目检-右键/` (`01-…` ~ `101-…`); the frame numbers cited below are all from that batch.

#### 0. Three defects caught on the first step of opening a window (all fixed, all captured in before/after frames)

| # | Symptom (measured on screen) | Root cause | Fix |
|---|---|---|---|
| ① | **In a modal, the menu is drawn under the overlay**: right-click in the settings box, the menu is drawn but covered by the gray overlay, only a small piece showing | `.context-menu` borrows `.menu-sub`, and that `z-index` is `--z-popup` (40), below the 200 of `.confirm-backdrop` | Add `--z-context-menu: 300` (the context menu is **deliberately** one tier above modals) + a separate `.context-sub` rule — the submenu portals to `document.body` and has no DOM kinship with the main body, so it **cannot inherit** the main body's rule |
| ② | **No keyboard focus highlight at all in the menu**: `Esc` can close the menu (so keys really arrive), yet nothing on screen shows who has focus | The comment on `menubar.css`'s `.menu-item-open` says "which item the keyboard is on, which item's submenu is open", **but all three places computing this class only recognize "submenu open"**; the icon row is even worse — it borrows `bars.css`'s `:focus-visible` for the toolbar, while opening the menu is done by **script** adding `focus()`, which WebKit doesn't treat as "keyboard operation", so that ring is never drawn (measured at 300% zoom in the window: the scissors icon is perfectly clean) | In all three places (`MenuPopup` flat items / `MenuPopup::SubMenu` / `ContextMenu`) count "keyboard is on it" into `.menu-item-open` as well; the icon row additionally gets a `data-current` attribute + a CSS rule drawing a **focus ring** (ring only, no background color — that icon may also be `data-on`, and changing the background would cover up "this marker is lit") |
| ③ | **After `Esc` dismisses the menu, not a single typed character reaches the body** (`xdotool type X`, the word count doesn't move; the native menu doesn't have this problem) | To allow keyboard roaming, the menu seeds DOM focus onto its first item, and on dismissal **nobody restores it**, so focus falls on `<body>` | Add a `原焦点` ref to `ContextMenu` (**chosen by which tier it lands in**, without reading `document.activeElement` — right-clicking does **not** give the body focus first), and restore it on dismissal guarded by `isConnected` |

#### 0.5 ⚠️ A pitfall of the visual-inspection harness itself: HMR **does not re-run** `useEffect(…, [])`

Hit while adding temporary probes midway: the listener body was changed, **but the old closure still runs** — it shows up as "my change didn't take effect",
and the temporary probes work intermittently (`closest(".ProseMirror")` once returned null, making me misjudge "the target isn't in the body").
**Workaround: restart the instance** (after `kill <PID>`, reopen with the same isolated environment).
⚠️ This also explains why defect ② above was once misjudged as "the key wasn't delivered".
⚠️ The two temporary probes in `src/ui/ContextMenu.tsx` **have been fully removed**; `npx tsc --noEmit` is clean.

#### 1. Four-tier classification (forward + **reverse**)

| # | Forward | Result | Reverse (**this is the key one**) | Result |
|---|---|---|---|---|
| 1 | Right-click in the body → Chinese menu: three rows of icons + "Copy as…" + "Paragraph / Insert" | ✅ frames 45/63 | The half-English `Cut` / `Copy` / `Inspect Element` **must not** appear on screen | ✅ never appeared once |
| 2 | Right-click in an **input box** → short menu, **no icon row** | ✅ frames 72/79/88 (the code block's language search box — it **lives inside the editor area**, which nicely verifies the "input box takes precedence over editor" ordering) | same as above | ✅ |
| 3 | Right-click on blank areas of the **sidebar / status bar / menu bar** → **nothing happens** | ✅ frames 63/64 (a trade-off decided by the user, see `docs/04`) | no menu may appear | ✅ never drawn once |
| 4 | Right-click on a **tab** → only `TabBar`'s menu pops up | ✅ (that one was already there) | **the two must not stack** | ✅ frame 61 — the only evidence of the "capture phase vs bubble phase" coordination |

#### 2. The input-box tier: all four `execCommand` **tried one by one** in a real window

| To test | Criterion (visible behavior) | Result |
|---|---|---|
| `copy` | Select a passage → right-click copy → "Copied to clipboard" appears in the bottom right, and **the selected passage is still there** (showing `还焦` restored the selection) | ✅ frames 98/99 |
| `undo` | Type `hello` in the search box → right-click undo → the box **goes back to empty** | ✅ frames 96/97 (`Home` puts the highlight on Undo, press Enter) |
| `selectAll` | Right-click select all → **all the text in that box** is selected; type one more character and the selected passage is **replaced** (not appended) | ✅ frames 82/83 (settings search box), frames 92/93 (language search box: only the newly typed character remains in the box) |
| `redo` | —— | ⚠️ **not measured separately**: it and `undo` are in the same `case` branch, differing only in the command name |
| Paste (`readText()` + replace) | Clear that box → right-click paste → the just-copied text **comes back** | ✅ frames 100/101 (`readText()` **was not rejected**; that tier did not degrade to "please press Ctrl+V") |

#### 3. ⚠️ Fourth defect: the input-box tier **was matched against the wrong graylist** (fixed)

**Symptom** (frame 67 zoomed in): in the short menu of the input-box tier, the last entry **`Select` / Select All is grayed out**,
even though **it actually has an implementation** (one of the three `execCommand` in `ui/ContextMenu.tsx::落到输入框` is it).
A related observable consequence: the keyboard `End` **does not land on the last entry**, but on the second-to-last `Paste`
(`findEdgeEnabled` skips grayed items).

**Root cause**: the menu's graylist is computed by `ui/useMenus.ts` ("does the command table have a handler / does it need documentation /
cursor conditions"), but the six entries of the input-box tier **do not go through the command table at all**; the implementation lives on `ContextMenu.tsx` itself.
Two rulers measuring two different things, stacked together, happen to gray out `edit.select` — it is the one that **by design** was not wired into the command table
(Select All in the editing area goes through ProseMirror's native mechanism; there is a test in `tests/context-menu.test.ts` specifically pinning "don't wire it in casually").

**Fix**: `ui/context-menu.ts` adds a new pure function `这一档的灰(位置, 灰)` — **none of the input-box tier is grayed out**,
the other three tiers pass through unchanged; `ContextMenu` picks once at render time according to `开.落点`.
⚠️ The same principle has a second case, just not hit yet today: the `edit.undo` / `edit.copy` family carries `needsDoc`,
**the whole family is grayed out when no document is open** — yet at that time the input boxes in the settings panel still open and should still be able to undo.

**Re-verification**: frame 79 (`End` lands on **Select**, and it is no longer faint text).

#### 4. ⚠️ Fifth defect: when focus is not restored, `selectAll` **selects the entire document** (fixed)

**Symptom** (frame 80): letting "Select All" land in the code block's language search box selects **the entire body text** (headings, paragraphs, code blocks)
all highlighted blue — typing one more character then **replaces the whole document**. This is not "a missing feature", it is **document-destroying**.

**Root cause**: those three `execCommand` act on **the currently focused editable element**. At that moment focus was not restored
(see item 5: the selector unmounted the input box), `activeElement` stayed elsewhere, so `selectAll` landed on the document.

**Fix**: `还焦()` is changed to **return a value** — if `isConnected` is false, it truthfully answers "not restored",
and `undo/redo/select` and `换掉()` (the cut/paste path) **ask this first, and do nothing if not restored**.
⚠️ This is a **guard**, not a new fallback: in the normal case (box still present) behavior is unchanged word for word.

#### 5. ⚠️ Sixth defect: the language selector **steals keystrokes** (fixed)

**Symptom**: right-clicking in the code block's language search box, using the keyboard,
- `Enter`: **receives the language and closes the selector at the same time**; when the menu's command comes up, the input box has already been unmounted (→ leads to the document-destroying consequence of item 4);
- `Escape`: **the selector and the menu close together** (frames 88/89: one `Esc` and both layers are gone).

**Root cause**: `editor/lang-picker.ts::全局按键` is attached at **the capture phase of `document`**,
while the menu layer is React (listener attached on the root container, **bubble** phase) — for the same key, the selector receives it **first**.

**Fix**: at the start of `全局按键` add "if the context menu is open, yield entirely"; the criterion is `data-context-menu`
(the unified marker for this family of popovers; `ui/useModalTrap.ts` also recognizes it).

**Re-verification**: frames 92/93 (`Enter` goes only to the menu: "Select All" really selects the text in that box, the language is **not** changed),
frame 94 (one `Esc` closes only the menu, the selector stays open), frame 95 (**without a menu the selector works as before**:
`↓` + `Enter` sets the language to graphql — this one guards against "the guard crippling the selector too").

#### 6. Actually pressing the keyboard once (`xdotool` goes ↑↓←→ Home End Esc)

- Icon row: `←→` moves cells **within a row**, stops at the end **without wrapping** (frames 32–37); `↑↓` moves **between rows**;
- Text entries: `↓` goes entry by entry, `Home`/`End` jump to the **first/last** entry;
- Submenu: `→` expands (Heading 1 lights up first) → `↓↓` moves to Heading 3 → `←` collapses and **returns the highlight to the parent item** (frames 36–45);
- Menu bar row: after `↓`, Italic is highlighted; **one `Esc` closes only the menu, the second closes the dialog underneath** (frames 24/25).

#### 7. Second round of supplementary measurement (2026-10-05, **four of the five debts above settled**)

When the first pass wrapped up, five "still unmeasured" items were listed. On 2026-10-05 another window was opened (same recipe, `:99` Xvfb +
isolated `XDG_*`, frames kept in `/tmp/nota-目检-右键2/帧/`), **four settled, one still cannot be settled**:

| # | To measure | How (this pass's approach) | Result |
|---|---|---|---|
| ① | **Press `redo` once on its own** | Using the Find box of the find bar: type `zzq` → right-click · `Home` · `Enter` (undo, box empty) → right-click · `Home` · `Down` · `Enter` (redo) | ✅ **`zzq` came back** (frames 06/07/08). ⚠️ The first pass used the **settings search box**; this pass switched to the **Find box of the find bar** — another input box, incidentally covering one more spot of "the input-box tier" |
| ② | **Whether the editor selection is changed before/after right-click** | In the body `Ctrl+A` Select All → `Ctrl+C` → record clipboard md5 → **right-click within the selection** (capture a frame to confirm the menu really pops up) → `Esc` → then `Ctrl+C` → compare md5 | ✅ **same md5 before and after** (`bcb001d2…`, 8067 bytes, frame 02). ⚠️ This pass is **byte-by-byte** (the "no byte-by-byte comparison done" statement in `docs/07` item 93 ⑩ is hereby void) |
| ③ | **What the menu looks like under a style other than dark / non-default font size** | Write `ui_style = "macos"` + `ui_font_size = 20` to the isolated disk, restart, right-click, then expand the "Paragraph" submenu | ✅ **Both frames correct** (frames 14/16): menu and submenu scale with the font size, no clipping, and the American-style blue pill on the right is present. ⚠️ Side note: **this pass landed on light theme in the isolated disk** (`ui_mode` defaults to `auto`, follows the system; which tier it lands on in the isolated environment is unstable — another smoke round in this session landed on dark), so the original statement "only looked at it in the dark tier" is itself unreliable |
| ④ | **`edit.delete` (🗑) does not conflict with the physical `Delete` key** | Place the cursor in the body → press `Delete` 5 times in a row → check word count and screen → `Ctrl+Z` | ✅ **Just ordinary forward delete** (1775 → 1771 words, screen loses text as expected, `Ctrl+Z` returns to 1775, frames 09/10/11). `edit.delete` **has no `accel`**, so the physical key cannot reach it at all |

⚠️ **The one still not measured** (recorded truthfully, **must not** be treated as verified):

- **What that tier looks like when `navigator.clipboard.readText()` is rejected**: both passes **were not rejected** (the right-click itself
is a user activation, WebKit granted it directly), so the "degrade to please press Ctrl+V" path **still has only code, no screen**.
To really force it out, that read would have to **fail**; this round found no way to do that without changing code.

⚠️ **Tooling pitfall hit this round (look here directly next time)**: in `settings.toml`
**`ui_style` / `ui_mode` / `ui_font_size` are top-level fields, not in the `[appearance]` sub-table**
(`[appearance]` only has `custom_font_size` / `zoom` / … those). The first pass, treating "the whole appearance page as one `[appearance]`",
wrote them as a sub-table; serde **did not error, silently ignored** them, so the UI still showed default values — wasting an extra restart round.
The example in `docs/03` §5.3 was already in flat form and is correct.

#### How to run (following the §5.49 recipe: own Xvfb + isolated `XDG_*`)

```sh
# 1. 宿主上起一块自己的屏（⚠️ 别用用户在 :0 上那个实例）
Xvfb :98 -screen 0 1400x900x24 &

# 2. 容器里开窗（⚠️ XDG 全隔离；⚠️ 收工必须杀干净，否则它占着 nota.sock，
#    下一个人开窗会静默 exit(0)）
B=/tmp/nota-目检-右键
mkdir -p "$B/cfg" "$B/data" "$B/run"
podman exec -d -u 1000 -w <仓库>/src-tauri \
  -e DISPLAY=:98 -e GDK_BACKEND=x11 -e WAYLAND_DISPLAY= \
  -e XDG_RUNTIME_DIR=$B/run -e XDG_CONFIG_HOME=$B/cfg -e XDG_DATA_HOME=$B/data \
  -e NOTA_DEBUG=1 \
  tauri-dev ./target/debug/nota <某个 .md 的绝对路径>

# 3. 真按键／真右键（⚠️ 裸 Xvfb 没有窗口管理器 → 焦点是 PointerRoot，
#    发按键前必须先把指针挪进窗口里）
podman exec -u 1000 -e DISPLAY=:98 -e GDK_BACKEND=x11 tauri-dev xdotool mousemove 700 400
podman exec -u 1000 -e DISPLAY=:98 -e GDK_BACKEND=x11 tauri-dev xdotool click 3   # 右键

# 4. 抓帧（⚠️ 观感类改动**只能拍中间帧**；⚠️ 容器里 `import` 必须用**绝对路径**，
#    相对路径会落到容器自己的 cwd，报 Permission denied）
podman exec -u 1000 -e DISPLAY=:98 tauri-dev import -window root /tmp/目检/x.png
podman exec -u 1000 tauri-dev magick /tmp/目检/x.png -crop WxH+X+Y +repage -scale 300% /tmp/目检/xz.png
```

⚠️ **Wrap-up checklist** (missed once in this batch): `kill` kill the self-started Nota instance + `Xvfb :98`,
both **must** be killed cleanly (reason see the item in step 2).

### 5.55 Verify "Inline mark hint: the right symbol is drawn to the left of the cursor" (2026-10-05, ✅ **measured with a window open**, **BUG-65**)

**Reported by the user during trial** (verbatim): "**The cursor cannot move to the right side of the right `*`. Because here `*` is no longer an entity**"
— after `*你好*` becomes real italics, when the cursor stops at the italics' **end point** it looks stuck to the left of the right `*`.
This section is the process of **measuring it into three criteria**; the conclusion and fix are written in the **BUG-65** row of `docs/07` §2.

**How to run** (own screen + reuse the host's vite; ⚠️ do not use the user's instance on `:0`):

```sh
# 1. 起一块自己的屏（挑一个空号，别抢别人的）
podman exec -u 1000 tauri-dev bash -lc 'nohup Xvfb :90 -screen 0 1440x960x24 > /tmp/xvfb90.log 2>&1 &'

# 2. 宿主上已经有 vite（端口 5273）——容器与宿主同网，直接用它，别另起一个占端口
curl -sS -m 5 -o /dev/null -w "%{http_code}\n" http://localhost:5273/     # 要 200

# 3. 开窗（⚠️ XDG 全隔离）
B=/tmp/nota-光标; mkdir -p "$B/cfg" "$B/data" "$B/run" "$B/帧"
podman exec -d -u 1000 -w <仓库>/src-tauri \
  -e DISPLAY=:90 -e GDK_BACKEND=x11 -e WAYLAND_DISPLAY= \
  -e LANG=C.UTF-8 -e LC_ALL=C.UTF-8 -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -e XDG_CONFIG_HOME=$B/cfg -e XDG_DATA_HOME=$B/data -e XDG_RUNTIME_DIR=$B/run \
  tauri-dev ./target/debug/nota <某个 .md>
```

**Three criteria** (all run on headless `:90`, frames kept in `/tmp/nota-光标/帧/`):

| # | Action | Criterion | Result |
|---|---|---|---|
| ① | New document → type `*你好*` → `End` → **burst-capture 6 frames** (`import`, interval ~0.13s) | The cursor blinks, only a few frames catch it; in the caught frames see **which side of the right `*` it is drawn on** | ⚠️ **On the left** — 3 of 6 frames have the cursor, **every frame falls between `好` and the right `*`** (composite `/tmp/nota-光标/帧/连拍-拼.png`) |
| ② | New document → type `*你好*` → **click a bit to the right of the right `*`** → type `Q` | Switch to source mode `Ctrl+A`/`Ctrl+C`, `od -c` read bytes: is `Q` **inside** or **outside** `*你好*` | ✅ **Outside** (`* 你好 * Q`) — so it **is reachable**, not "blocked" |
| ③ | New document → type `*你好*` → `Home` → press `→` 5 times in a row → type `W` | Same as above | ✅ **Outside** (`* 你好 * W`) |

⚠️ **Conclusion combining ①②③**: **functionally the cursor is reachable** (click, arrow keys, typing directly at line end — the characters typed by all three paths are outside the italics),
**the drawing is wrong** — when the cursor stops at the mark's end point it is blocked on the left by `::after`. That is, this item is **not "can't type characters", it's "the cursor's position is lying"**:
on screen it looks still inside the italics, but the typed characters land outside.

⚠️ **Incidentally an old debt surfaced**: this pass's tab bar title reads **`测试*你好*X`** — `*` was carried into the tab title,
exactly **BUG-56** of `docs/07` §2 (inline marks in the title leak verbatim into tabs/outline).

⚠️ **Wrap-up cleanup**: `kill` kill the self-started Nota (**by PID, never `pkill -f`** — this round it killed itself once because `pkill -f` matched its own command line)
+ the `Xvfb :90` block it started itself. The vite on the host is **for the instance on the desktop**, **do not kill it**.

#### 5.55b Post-fix re-verification (same day, ✅ fixed, **BUG-65**)

The criterion was settled on the spot by the user **using two Typora screenshots**: **the symbols display as usual, and the cursor must be able to move on both sides of them**—
Figure 1 is `*你好*|` (cursor **to the right** of the right symbol), Figure 2 is `*你好|*` (cursor **to the left** of the right symbol),
**in both, both symbols are present**; they disappear only when the cursor moves away.

**The fix was to change the drawing method, not to "avoid drawing"**: the left symbol still uses `::before`; **the right symbol was changed to
`Decoration.widget(段.到, …, { side: -1 })`**—`prosemirror-view`'s definition of `side` is
"**drawn to the left of the cursor, and content inserted there lands after the widget**".

📌 **2026-10-23 follow-up correction**: the left-side `::before` still inherited bold typography inside bold text; after the user saw the screenshot,
they required the symbols to be "semi-transparent solid entities". Now both left and right are changed to real text `Decoration.widget`,
uniformly passing `marks: []`; `side:-1`'s cursor-position criterion is unchanged. During windowed re-verification, in bold `**处置方法**`
the asterisks on both sides display as independent characters in regular weight and a light color.

⚠️⚠️ **We got it wrong once midway; keeping it here as a counterexample**: that day we **first** did "don't draw the whole cell at the paragraph end"
(`扫一段` tightened, with the comment "the cursor position is lying"). **That same day the user overturned it with Typora screenshots**—
Typora **displays as usual** there; avoiding drawing is not what it does. Reverted; `扫一段`'s boundary criterion is back to the original.

**Re-verification** (same recipe, frames in `/tmp/nota-光标3/帧/`, burst-composite in `拼2.png`):

| # | Where the cursor is | Expected (per Typora) | Actual capture |
|---|---|---|---|
| ① | **Paragraph end** (just after typing the `*你好*` cell) | Both drawn, cursor **to the right** of the right symbol | ✅ **`*你好*|`** |
| ② | **Mid-paragraph** (between `你` and `好`) | Both drawn, cursor between the symbols | ✅ **`*你|好*`** |

⚠️ **Functional side re-checked at the same time**: source mode reads clean `*你好*` (not a single backslash);
typing at the paragraph end lands **outside** the italics—consistent with `side:-1`'s statement "inserted content lands after the widget".
⚠️ **Criterion**: `tests/mark-hint.test.ts` **19 items** (newly added "multi-character markers split into independent characters").

### 5.56 Verify "switching to CodeMirror editing inside code blocks" (item 101, 2026-10-06, ⚠️ **the feel half was measured in a window; `Tab` and `Ctrl+Z` were not verified**)

**Starting the window** (⚠️ in headless mode **do not** use `tools/open-window.sh --headless`—that branch starts Xvfb
on the **host**, and the host chain has no `Xvfb`; starting it **inside the container** is fine):

```sh
R=/home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
podman exec -d -u 1000 tauri-dev sh -c 'Xvfb :95 -screen 0 1400x900x24 > /tmp/xvfb95.log 2>&1'
podman exec -d -u 1000 -e DISPLAY=:95 -e GDK_BACKEND=x11 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -w "$R/src-tauri" tauri-dev ./target/debug/nota > /tmp/nota-headless.log 2>&1
```

⚠️⚠️ **Two operational key points; failing to follow them yields a pile of false conclusions**:

① `xdotool windowfocus` bounces DOM focus **back to the outer `.ProseMirror`**, so
**every action sequence must re-click the code block** (`xdotool mousemove 580 215 click 1`)
to hand focus back to CodeMirror; otherwise what you measure is "ProseMirror is typing", and it looks **exactly the same**
(text still appears in the code block).
② Bare Xvfb has no window manager, so `xdotool windowactivate` reports
`windowmanager claims not to support _NET_ACTIVE_WINDOW`; **use `windowfocus`**.

**Seven-cell criteria and actual captures** (frames in `/tmp/nota-cm-verify/`):

| # | How to press | Expected | Actual capture |
|---|---|---|---|
| ① | Type `f(` in the code block | Completed to `f()`, cursor between the two brackets | ✅ `f()` (`40-pair.png`) |
| ② | Type one backtick in the code block | Completed to a pair | ✅ two backticks |
| ③ | Previous line ends with a left brace, press Enter | New line **indented 4 spaces** | ✅ the `z` in `41-full.png` is at 4 spaces |
| ④ | `Backspace` | Delete the previous character | ✅ `42-bs.png` |
| ⑤ | Switch to source mode and read the markdown | Read the original text inside the code block | ✅ `46-source.png` reads ``` ``` \n () \n ``` ``` |
| ⑥ | Press `Tab` on an empty line | Indent one level | ⚠️ **Could not see it** (frame `43-tab.png` is pixel-identical to before pressing) |
| ⑦ | `Ctrl+Z` | Undo only one step | ⚠️ **Could not tell which step was undone** (state did change: cursor position moved) |
| ⑧ | Click "**Collapse**" on the bar below the block | Collapses to **one line** (frame remains, height just collapses to one line) | ✅ **2026-10-06 second round**: passed after the fix (before the fix it **only flipped the button label; not a single pixel moved**—that was BUG-69) |

⚠️ **The most expensive pitfall measured in the same session** (it once made the entire code block mute, **with the symptom being "typing works"**):
On the code block's `pre` you **must** write `contentEditable = "false"` yourself. Without it, WebKitGTK under
**nested contenteditable** treats the outer `.ProseMirror` as `document.activeElement`,
and `@codemirror/view`'s `get hasFocus()` checks exactly "activeElement equals its own
content element"—so CodeMirror **always thinks it has no focus**: cursor not drawn, `Backspace` not moving,
`Tab` inserts a tab, Enter pressed at line start; **yet typing works as usual** (that is the browser writing DOM directly,
bypassing the keymap), so at first glance it looks like some other problem.
**How to measure**: temporarily change `EditorView.theme`'s `"&.cm-focused"` to
`outline: 3px solid red`, click the code block once—only with a red frame has CM actually got focus.
The mechanism is written in `docs/05` §4.24; the pitfall itself is registered as item 101 in `docs/07`.

⚠️ **Three operational key points added in the second round (2026-10-06)**, all actually hit in this round:

1. **`.nota-code-bar` (collapse/copy) is normally `opacity: 0`**; if `xdotool` does not hover, you
cannot see it or click it. The order is: `xdotool mousemove <块中心>` → wait 1 second →
`import` take a frame → **read the button's screen coordinates from that frame** and then click.
⚠️ Before treating it as "cannot click", take a frame to confirm—this round wasted one click at this step.
2. **GTK tooltips are separate windows and linger on screen**: they do not refresh until the mouse moves off the button,
so "the button has clearly flipped to 'Collapse' while the tooltip still says 'Expand this code section'".
**Judge by the picture (whether the block collapsed to one line), not by the tooltip.**
3. **`import -window root` captures probe overlays and tooltips together**. The easiest place for a temporary probe
is not `console.log` (this repo's window log **cannot read** the webview console), but
**mounting a `position: fixed` overlay on `document.body`** to draw the numbers to measure,
then removing it after the capture (just revert the `git checkout` file). ⚠️ Remember the overlay should **occupy only a small strip at the top**,
otherwise it covers the area you want to see.

📌 **Measured in the second round: BUG-68 ("code block is not a frame") does not reproduce on this commit** —
`getComputedStyle(pre).backgroundColor` = `rgb(56,56,56)`、`borderTop` =
`1px solid rgb(76,76,76)`, `borderRadius` = `4px`, `.cm-editor` is
`rgba(0,0,0,0)` (**not** covering the frame). Light/dark, with/without
`WEBKIT_DISABLE_COMPOSITING_MODE`, long-line wrapping—**all four combinations have the frame present**.
The readings and the "don't blindly change things on this assumption" note are written in the BUG-68 line of `docs/07`.

### 5.57 Verify "the four selection items + `Alt+↑/↓` + code-block whole-line cut/copy + plain-text paste" (2026-10-07, ✅ **pressed in a window**)

**Starting the window** (the `:99` in the container is kept year-round; this record follows the §5.56 recipe; ⚠️ the main window id is **2097155**,
`xdotool search --name Nota` returns two extra (one is GTK's hidden window, one is the probe overlay),
**recognize the 2097155**):

```sh
R=/home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
# ⚠️ 调试版二进制连的是 devUrl（§5.30）：5273 上必须有 vite，否则白屏
podman exec -d -u 1000 -e DISPLAY=:99 -e GDK_BACKEND=x11 \
  -e WEBKIT_DISABLE_COMPOSITING_MODE=1 -w "$R/src-tauri" tauri-dev ./target/debug/nota
# 截图 / 按键 / 剪贴板（⚠️ 剪贴板那条要 -e LANG/LC_ALL=C.UTF-8，中文才进得去）
podman exec -u 1000 -e DISPLAY=:99 tauri-dev import -window root /tmp/shot.png
podman exec -u 1000 -e DISPLAY=:99 tauri-dev xdotool key --clearmodifiers ctrl+l
podman exec -u 1000 -e DISPLAY=:99 tauri-dev xclip -selection clipboard -o
```

**Four groups of criteria and actual captures**:

| # | How to press | Expected | Actual capture |
|---|---|---|---|
| ① | Cursor in the middle of a paragraph, `Ctrl+L` | Select the whole paragraph | ✅ Both WYSIWYG and source mode **pass**; ⚠️ the source side **includes the trailing newline** (`selectLine`'s existing semantics), WYSIWYG does not |
| ② | Cursor **right after a word**, `Ctrl+D` | Select **the word just passed** | ✅ (this is the most commonly hit case); in source mode the same key selects the same word |
| ③ | Cursor **right after a period**, `Ctrl+E` | Select **the sentence just passed**, including the period | ✅ source mode selects `甲句一。` (including the period) |
| ④ | `Ctrl+Shift+D` | Delete that word (delete the selection if there is one) | ✅ once in each mode; after deletion the cursor lands at the **start** of the deleted segment |
| ⑤ | `Alt+↓` then `Alt+↑` | Move down, move back, **neighbors not a single byte changed** | ✅ after one round trip the document and the clipboard original text are byte-for-byte identical (this is the most important item in this batch: `baseKeymap`'s `joinUp` did not grab it) |
| ⑥ | Edit menu | Visible: "Paste as Plain Text", "Select ▸ (select current line/word/sentence/delete current word)", "Move Line Up", "Move Line Down" | ✅ (the `选择 ▸` layer can fly out four items) |
| ⑦ | In a code block `Ctrl+D` / `Ctrl+Shift+D` | Handled by **the CodeMirror inside the block** | ✅ (the selection is managed by it; ⚠️ **clicking those four items in the menu does nothing inside code blocks**—recorded faithfully in `docs/07`) |
| ⑧ | In a code block with empty selection `Ctrl+C` / `Ctrl+X` | Whole line to clipboard (`Ctrl+X` deletes that line) | ✅ **clipboard contents compared byte by byte**; ⚠️ `Ctrl+X` is short by only **one line** (the second pass was blocked by `记按键`) |
| ⑨ | `Ctrl+V` | Paste as usual | ✅ (this app's paste only ever inserts plain text anyway) |
| ⑩ | Click "Paste as Plain Text" in the menu | …… | ⚠️ **A prompt appeared**: "The system does not allow reading the clipboard from the menu; please press Ctrl+V to paste"—**that is the environment** (WebKitGTK gates `navigator.clipboard.readText()` behind permissions), not that this item is unimplemented; the write-clipboard path works |

⚠️ **Two measurement lessons** (actually hit this round):

- **The x-coordinate of the ⟨⟩ icon in the status bar changes with the sidebar open/closed** (≈108 when closed, ≈162/171 when open;
the two measured values differ by only a few pixels, so take a frame to confirm before clicking). The first edit-mode toggle **clicked empty space**,
so `Ctrl+E` ran in WYSIWYG and looked like "source-mode sentence selection is broken"—**first confirm the mode really switched**,
then judge the key behavior. The reliable way to switch is **the menu** (View → Source Mode = `Ctrl+/`; WYSIWYG = `Alt+1`),
don't click that icon by coordinates.
- **When the CodeMirror inside the block gets focus, `xdotool windowfocus` bounces focus back to the outer layer** (§5.56 ①):
**re-click the code block** before every action sequence.

⚠️ **Not measured in this batch** (must not be treated as verified): the **context menu** items inside code blocks (they go through another path);
`Alt+↑/↓` **inside tables** (by design it "does nothing", but it was not pressed in a real window); and
**whether `copy`/`cut` also dispatch twice on other WebKit versions** (the `记按键` layer is designed for "will repeat",
and when it does not repeat the first pass lands as usual—correct in both environments, but only actually tested on WebKitGTK).

---

### 5.58 Verify "the source area of source mode / split preview **cannot select text**" (BUG-71, 2026-10-07, ✅ **measured by sampling colors in a window**)

The user's exact words: "Also, the source part of source mode / split preview cannot select part of the text."

This cell is **not "the selection is not made", but "it is made but invisible"**—so the measurement method is not "see whether it is selected",
but **simultaneously** gathering evidence from both sides: **the state side** (is the selection actually there) and **the pixel side** (what color is on screen).
Only by measuring the two sides separately could the lesion be pinned down to "the current-line background color covers the selection layer".

**Starting the window** (same as §5.56/§5.57, except this time opened on `:99`): start Xvfb in the container (`1400x900x24 -nolisten tcp`),
`npx vite` running on 5273 (the debug binary needs devUrl), `./target/debug/nota --new-window 样张.md`,
environment variables with **isolated XDG** (`XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_RUNTIME_DIR` pointing to
`/tmp/nota-源选/{cfg,dat,run}`)—so it **never touches the user's own configuration**.
Window geometry measured fresh each time (this time 1100×760 @ 150,70); window id obtained with `xdotool search --name "Nota"`.

| # | How to measure | Result |
|---|---|---|
| ① | Drag-select the first paragraph in source mode (`mousedown` → one `mousemove` in the middle → endpoint → `mouseup`, with `sleep` between each step), **sample colors before the fix** | The pixels of the selection band are **`#f3f3f5`** (= current-line background `--bg-subtle`)—**exactly the same as unselected**; the band is visible only at the instant of **losing focus** |
| ② | In the same drag-selection press `Ctrl+C` | The clipboard contains **the half-line that was dragged over** "用来拖选测试的，里面有中文和 "—⚠️ **this is ironclad proof that "the selection is actually there"**: CM's empty selection copies the **whole line**, so getting half a line can only come from dragging |
| ③ | WebKit inspector (`Ctrl+Shift+I`, source installed in the `devtools` feature of `src-tauri/Cargo.toml`) reads CM internals | `.cm-selectionBackground` **1 item**, inline style `left:154px; top:75.375px; width:210px; height:21px`, computed color **`rgba(0,0,0,0.075)`** (= `--bg-active`); `.cm-selectionLayer`'s **`z-index: -2`** ⇒ **the selection layer is beneath the line background**; once the line background is opaque, the selection on top of it is "drawn but covered" |
| ④ | After the fix (light): drag-select the same paragraph in source mode, sample colors | Selection band **`#e2e2e2`**, unselected part on the same line **`#f4f4f4`**; scanning the line segment by segment, the band runs from **x=304 to 520** (= the drag-selection range; the text start is exactly the content left margin) |
| ⑤ | After the fix: switch to "View → Split Preview", drag-select in the **left pane** | Equally visible (the left pane is the same `createSourceEditor`) |
| ⑥ | After the fix: in WYSIWYG click into a **code block** and drag-select | Band **`#d6d6d8`** (= `--bg-active` over the code-block background + the faint active-line background), x=228→332 landing exactly on that line of text |
| ⑦ | After the fix: switch to **Yaru + dark** (Settings → Appearance), focus a line in source mode | Current line **rgb(53,53,53)**, paper **rgb(44,44,44)**, drag-selection band **rgb(73,73,73)**; `Ctrl+F` hands focus to the find bar (editor loses focus) → **current line returns to paper 44** (the pairing rule still works) |

⚠️ **Two operational pitfalls, so the next round need not hit them again**:

- **HMR only re-renders React; it does not rebuild `EditorView`**: the theme is injected into CM **when the instance is created**, so after changing the two theme blocks in `source.ts` /
`code-block-cm.ts`, the hot update shows **the old colors on screen** (looks like "the change did nothing").
The reliable way to make it take effect is to **switch modes once** (`Alt+1` ↔ `Ctrl+/`)—the editor instance is rebuilt and the new theme goes in.
This holds for both "measuring" and "verifying": switch modes first, then sample colors.
- **The copy started with `--new-window` does not occupy the single-instance slot** (`src-tauri/src/cli.rs` module header: this option means
"ignore single instance"): so while the test window is running, `$XDG_RUNTIME_DIR/nota.sock` **has no owner**,
and then `nota 文件.md` (**without** `--new-window`) **will not** send the file into that window, but **opens a new window itself**
(measured this time: two processes, two windows, `xdotool getwindowpid` all different). To send a file to an existing window,
you must go through the app's own entry points (`Ctrl+O` / drag in). ⚠️ But a test instance with isolated XDG **can never send into the user's window**
(it connects to the sock in its own `XDG_RUNTIME_DIR`)—this is the entire basis for "tests don't touch the user".

⚠️ **The two color-sampling commands** (both in the container, available on the `magick` side):

```
magick 帧.png -crop 1x1+X+Y +repage txt:- | tail -1          # 单点取色
magick 帧.png -crop 1400x1+0+Y +repage txt:- | tail -n +2 \  # 整行扫：报某个色号的区间
  | awk -F"[#,)]" '{x=$1+0; c=$6; sub(/ .*/,"",c); if (c=="E2E2E2") {if(!s)s=x; e=x; n++}} \
      END {print s, e, n}'
```

⚠️ **Not measured in this batch** (must not be treated as verified): readings under **user-imported UI styles** (only the built-in light and
Yaru dark were measured); whether the selection layer is also beneath the line background on **other WebKit versions** (`z-index: -2` is computed by CM
from layer order itself, theoretically browser-independent, but only observed on the local WebKitGTK); and
**BUG-72** (an error boundary was hit once when switching to source mode; not reproduced in four attempts—the scene and clues are recorded in the `docs/07` line).

---

### 5.59 Verify the "link" dialog: insert / click-to-edit / remove / dangerous protocol / `Ctrl`+click / the read-only side (2026-10-07, ✅ **pressed in a window**)

The user's exact words on 2026-10-07 20:0x: "Update the hyperlink logic: inserting a link brings up a window: 'Link display name'
and 'Link content'. If you click a link, this window should also appear." (`docs/07` items 96 + 102.)

**Starting the window** (same as §5.56–§5.58): start Xvfb in the container (`1400x900x24 -nolisten tcp`),
use **the user's already-running `npx vite`** (5273, ⚠️ don't touch it),
`./target/debug/nota --new-window /tmp/nota-链接/样张.md`, environment variables with **isolated XDG**
(`XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_RUNTIME_DIR` pointing to `/tmp/nota-链接/{cfg,dat,run}`)
—so it **never touches the user's own configuration**. The main window id this time is **2097156** (1100×760 @ 150,70).

Sample document (five paragraphs; the link in the body was **read in from disk**, not typed):

```markdown
# 链接测试

见 [Nota 官网](https://nota.app) 这一行。

第二段：这里是一个普通段落，用来试「插入链接」。

第三段：没有链接。
```

| # | How to press | Expected | Actual capture |
|---|---|---|---|
| ① | **Single-click** the four characters "Nota 官网" | Dialog pops up, **both fields show the link's current values**, plus an extra "Remove Link" | ✅ frame 01: `Link` / `Link display name` = `Nota 官网`, `Link URL` = `https://nota.app`, **the first field fully selected**, buttons are `Remove Link` / `Cancel` / `OK` |
| ② | Press `Esc` in the dialog | Cancel, **not a single character changed** | ✅ frame 02; the file on disk is byte-for-byte identical to when opened |
| ③ | Single-click → type a new name in the first field → click `OK` → `Ctrl+S` | Those characters in the body change accordingly, **still a link**; written back to the document as **one real edit** | ✅ frame 04: `见 Nota 主页 这一行。` (blue text with underline); on disk it is `见 [Nota 主页](https://nota.app) 这一行。` |
| ④ | After the previous step `Ctrl+Z` | **One step** back to before the rename | ✅ frame 05: back to `Nota 官网` (`Ctrl+Y` redo; frame 06 after saving becomes `主页` again) |
| ⑤ | Single-click → click "Remove Link" | **Text kept, link gone** | ✅ frame 07: `见 Nota 主页 这一行。` (body color, no underline), status-bar word count **40 → 37** (the address no longer counts toward the word count); `Ctrl+Z` brings it back in one step (frame 08) |
| ⑥ | **Double-click to select a word** in the second paragraph → `Ctrl+K` → fill only "Link content" → click `Insert` | The dialog **pre-fills the display name with the two selected words**; what lands in the body is **a real link** | ✅ frame 09 (in the dialog `Link display name` = `这里`, the URL field empty, no `Remove Link` button); frame 10 in the body `这里` became a link; after saving, on disk it is `第二段：[这里](<https://example.com/a b>)是一个普通段落…` (⚠️ the address contains spaces; the serializer wrote the legal form `<…>`) |
| ⑦ | At the end of the third paragraph `Ctrl+K` → display name "点我", address `javascript:alert(1)` → `Insert` | **Must not be written as a link**; the text the user entered must not be lost | ✅ frame 12: in the body it is plain text "点我" (body color, not clickable); on disk it is `第三段：没有链接。点我`—**not a single link marker** |
| ⑧ | `Ctrl` + single-click that link | No dialog, **and the window must not navigate away** | ✅ frame 13: still the same document (⚠️ that line got selected by WebKit itself; that is its `Ctrl`+click selection behavior, not intercepted); ⚠️ **the system-browser step cannot be measured in the container** (`xdg-open` is a symlink to `distrobox-host-exec`, returns 0 itself and says nothing)—can only verify "did not navigate away, no dialog" |
| ⑨ | `Alt+2` switch to split view → click that link in the **right-side read-only preview** | **Nothing happens** (it cannot be edited there, and no dialog should pop up) | ✅ frame 15: no dialog, no navigation (the left pane is source mode, `[Nota 主页](https://nota.app)` is faithfully characters) |
| ⑩ | `LANG=zh_CN.UTF-8` Reopen a window, then click that link again | Those new keys under the Chinese UI must actually be translated out | ✅ Frame 16: `超链接` / `链接显示名称` / `链接地址` / `去掉链接` / `取消` / `确定`; Frame 17 (the newly created one): `显示在正文里的文字` (placeholder) / `https://example.com，或 #本页锚点` / `插入` |
| ⑪ | **The 🔗 on the formatting toolbar** (⚠️ it is hidden by default; this pass writes `[appearance] toolbar = "always"` in the isolated config to reveal it): click it with an empty cursor | The **same dialog** pops up, both fields are empty, and the button is "Insert" | ✅ Frame 21. ⚠️ **This cell is the one in this batch that most deserves separate verification**: that button goes through `按钮.cmd` (i.e. `run("link")`), and this batch **reroutes** it to "Insert Link" in `run` of `ui/useEditorCommands.ts` — without the reroute it would still call the upstream toggle and attach a link with an **empty `href`** to the selected text |
| ⑫ | In the dialog from the previous step press `Esc`, double-click those two characters in the second paragraph (the cursor lands inside an existing link), then click that 🔗 | The dialog shows **the current value of this link** plus an extra "Remove Link" | ✅ Frame 22 (`链接显示名称` = `这里`, `链接地址` = `https://example.com/a b`, buttons `去掉链接` / `取消` / `确定`) — showing that **the toolbar path can also read "the link at the cursor"** (it reads the DOM selection, independent of PM state) |

⚠️ **One point on measurement method**: the criteria for this batch are **all about "what was seen"** (whether the dialog is filled with the current value, whether those characters in the body
are blue, what the markdown on disk looks like), **not one of them is color sampling** — so the hard evidence beyond the frames is
**the on-disk source text produced by `cat` after saving** (each of frames ③⑥⑦ was checked against it).

📌 **2026-10-07 20:4x supplementary measurement (the user added that day "ctrl+click link to open")**: **`Ctrl` + click
actually invoking the system browser — this cell was measured to the end** — and the first thing measured was that **it was simply impossible for it to open at the time**:
in this dev container `/usr/local/bin/xdg-open` is a symlink pointing to `/usr/bin/distrobox-host-exec`
link, and that layer is broken — `host-spawn` (distrobox uses it to send commands to the host) **silently exits 127**
(`--verbose` also only traced to the `host-spawn --no-pty echo hi` line, nothing was printed),
and `flatpak-spawn --host` is unavailable (no `org.freedesktop.Flatpak`). ⇒ **All
"open in browser" actions in the container are dead**: the newly added `Ctrl` + click, `关于 → 鸣谢` clicking the project name,
the "go to website" button in the pandoc panel — all three symptoms are identical, all "nothing happens when clicked". ⚠️ This also
closes the **open question** from the previous handoff (that one had been wanting to ask the user "back to A/B/C").

**What was fixed is the environment, not the code** (criteria: the host has Chrome, `xdg-open` works, default browser
`google-chrome.desktop`; the container can reach `xdg-desktop-portal` on the host session bus):
`/usr/local/bin/xdg-open` was replaced with a six-line script — hand the URI to
`org.freedesktop.portal.OpenURI.OpenURI` (the bus is at `/run/host/run/user/<uid>/bus`),
and only fall back to the original symlink target on failure; the script also keeps a line of invocation log `/tmp/xdg-open.log`.
**Three things measured**: ① calling the portal directly returns `(objectpath '/org/freedesktop/portal/desktop/request/1_606/t',)`
(**accepted**, not an error); ② running the script once itself, the `gdbus` command line traced by `sh -x` and exit code 0;
③ **in the app `Ctrl` + click that link** (frames 31/32: no dialog, no navigation, **and no red prompt**),
and the invocation log in the container shows `uid=1000 argv=https://nota.app` ⇒ **that click really reached xdg-open**.
⚠️ **One change on the app side in the same batch**: `openUrl` failures are no longer swallowed (see `docs/05` §4.26 ⑤),
failures now pop "Cannot open browser: …" — this is exactly the account for "next time it breaks, no need to guess again".
⚠️ **Not measured**: whether the **browser tab on the host actually popped up** (I cannot see the user's screen —
the portal accepted the request, the backend is the host's own xdg-desktop-portal; recorded as-is).

⚠️ **The rest of this batch not measured** (must not be treated as verified):
**the look under the user's own config** (an isolated `XDG` was launched, so the first window was
**an English UI** — the Chinese frames were taken in a separate window with `LANG=zh_CN.UTF-8`);
**the "Format → Hyperlink" menu item** (⚠️ it goes through the `ui/useCommandTable.ts` path, the **same handler** as ⑥'s
`Ctrl+K` (the shortcut path already dispatches from `menuHandlers`), but **the menu item was never clicked
separately**); and **whether hovering the mouse over that link has any other reaction** (there is no hover layer today).

---

### 5.60 Cross-compile Windows once (item 110, 2026-10-10, ⚠️ **only up to `cargo check`**)

**Why this section exists**: on 2026-10-10 the user added "Also, try a Windows build". This kind of thing
**most easily becomes "run it once, see it go red, then forget it"**, so the run method and the outcome at the time are recorded here,
so whoever tries next time need not investigate from scratch.

```sh
# ① 目标 ＋ 一个 C 交叉编译器（⚠️ 依赖里有 `ring`，它的构建脚本要 x86_64-w64-mingw32-gcc）
podman exec -u 1000 tauri-dev bash -lc 'rustup target add x86_64-pc-windows-gnu'
podman exec -u 0    tauri-dev bash -lc 'dnf install -y mingw64-gcc'

# ② 编译（⚠️ 换个 target 目录：别去抢用户那份 `target/` 的锁）
podman exec -u 1000 -e CARGO_TARGET_DIR=/tmp/nota-win-check \
  -w <仓库>/Nota/src-tauri tauri-dev \
  bash -lc 'cargo check --target x86_64-pc-windows-gnu --message-format short'
```

⚠️ **Why `-gnu` instead of `-msvc`**: this step was done on Linux, and the MSVC toolchain requires
`link.exe` and a bunch of Windows SDK stuff; `-gnu` only needs mingw. **This is not the
answer to "how to really build on Windows"** — to actually produce an installer you must run on Windows (or set up a complete cross-linking environment).

**First outcome: 17 compile errors, all in `src-tauri/src` itself** (the dependency layer had **not a single error**,
meaning the tree itself is portable): `diagnostics.rs` 6 (`gtk::` / `webkit2gtk::` are
under `[target.'cfg(target_os = "linux")'.dependencies]`, the code did not add `cfg`),
`single_instance.rs` 8 + `mcp/mod.rs` 3 (the `std::os::unix` set),
`cli.rs` 1 (`OsString::from_vec`).

**Fix**: tier by `#[cfg(unix)]` / `#[cfg(target_os = "linux")]`, and write for other platforms
**stubs that explicitly say "this cell is not done"** (details and criteria in `docs/07` item 110). ⚠️ **The criteria are those two**:
`cargo check --target x86_64-pc-windows-gnu` **0 error / 0 warning**，
and on Linux `cargo test --lib` still **612 passed / 0 failed** (tiering must not break the home field).
⚠️ **Not done at the time**: `cargo build` (real linking), running on Windows. 📌 **The real-linking half was added on the evening of 2026-10-10**
(user: "try compiling a written-version exe for testing"): `cargo build --release --target x86_64-pc-windows-gnu`
in **4 min 39 s** produced `nota.exe` (PE32+ GUI x86-64, 35 MB) + `WebView2Loader.dll` which must be placed next to it.
⚠️⚠️ **Don't miss `--features tauri/custom-protocol`** — this is the pit hit the first time: Tauri decides "dev or production"
by the `custom-protocol` feature of the `tauri` crate (its own build.rs has just one line
`let dev = !custom_protocol;`), **adding only `--release` without enabling it still builds as dev**: the window connects to
`devUrl` in `tauri.conf.json` (`http://localhost:5273`), which on Windows is **"localhost refused to connect"
as soon as it opens** (the line the user reported on 2026-10-10). The criterion is a line you can check right after building:
`cargo:dev=` in `target/<三元组>/release/build/tauri-*/output` — `true` is the wrong version,
`false` is the production one (measured: the 21:36 run `true`, the 22:10 run with the feature `false`).
⚠️ Two more points: **the frontend must first be `npx vite build` on the host** (it is embedded into the exe at compile time by `generate_context!`),
and that `bundle.resources` mapping **is only done by the `tauri build` bundler** — an exe produced by pure `cargo build`
requires the plugin to **manually copy `Nota-plugins/plugins` next to the exe** (looked up at runtime by `resource_dir()`).

📌 **2026-11-01 Windows background commands must start windowless**: when the GUI process starts `git`, `cmd /C ver`,
Pandoc, PowerShell or `taskkill`, Windows by default creates a new black console window for console programs. All runtime
commands now uniformly go through `proc::background_command`, and the Windows branch sets `CREATE_NO_WINDOW`;
`spawn_retrying` sets it once more as a fallback. When adding new runtime processes **do not write `Command::new` directly**,
`tests/windows-process.test.ts` will refuse to bypass it. Cross-compile criteria:
`cargo check --target x86_64-pc-windows-gnu --lib` **0 error / 0 warning**。

### 5.61 Verify "close the plugin panel while running, then reopen it" (item 111, 2026-10-10, ⚠️ **half verified, half not verified**)

**What is to be verified**: while a command of a plugin (AI here) is running, close the right-side plugin panel and reopen it,
whether that panel **can still recognize it** (user's words: "if you close the AI plugin panel while it is running and reopen it, it can't be found").

**Recipe** (all in the container, ⚠️ isolated `XDG_*`, clean up by PID, don't touch the user's machine):

1. Create a **slowly-responding fake OpenAI endpoint** (`/tmp/nota-验111/假API.py`): **`content-length` +
flush a small chunk + `sleep 0.7` between chunks**, 35 chunks in total (≈24 seconds). ⚠️ **Don't use chunked,
and don't rely on "close the connection when done"** — neither of those styles is "deliver as it arrives" on the app side (see the last paragraph).
2. Config: under `XDG_CONFIG_HOME=/tmp/…/配置` write `nota/plugin-settings/nota.ai.toml`
   `base_url = "http://127.0.0.1:8791/v1"` / `model` / `api_key` / **`stream = "0"`**
— turn off streaming so that round is **a single whole request occupying a dozen-plus seconds** (this is exactly the "lock is held" scenario).
3. `Xvfb :99 -screen 0 1600x1000x24` + `./target/debug/nota /tmp/…/文稿.md` (with
   `WEBKIT_DISABLE_COMPOSITING_MODE=1`）。
4. Click **Extensions** at the top right to open the panel → click the preset in the AI panel (**Summarize**, read the coordinates on the spot from
the `import -window root` screenshot, don't copy the previous ones: once the panel scrolls, that button moves).
5. **+3 s** click the **×** at the panel header to close the panel → **+4 s** click Extensions again to open the panel → screenshot immediately.

**What was seen**: in the reopened frame, the panel **is immediately the original content** (the row of conversation tabs at the top, the `Model:
fake-slow` line, the input card, the two lines below), **not** a "Loading…".

**⚠️ The half not verified**: true streaming (`nota.ui.stream` pushing text) failed three times on this fake server
— v1 used `transfer-encoding: chunked` (curl received it cleanly, but on the app side **the whole round never finished**),
v2 used HTTP/1.0 + no length + close connection when done (the app treated **the whole body** as a "not streaming" response,
the plugin fell back to the whole-segment path to parse JSON, reporting "did not return JSON"), v3 used `content-length`
+ small-chunk flush (**the same style as the stub server in the host unit tests**, yet that round still took the "whole segment" path).
So for the item in 111 "**even when it can't be pulled back, draw the text being emitted**", the criterion is only
group ② of `tests/panel-dock-state.test.ts` (including an explicitly written control). ⚠️ To investigate further, start from
`切出完整段` of `src-tauri/src/lua/api/http.rs::流式` (when a chunk is handed to the callback).

**On cleanup**: the test instance, fake endpoint, and Xvfb are all **killed by PID** (⚠️ there are still the user's own instances on that machine,
check with `tr '\0' '\n' < /proc/$p/environ | grep DISPLAY` before `kill`).

### 5.62 Verify "spell check: our own drawn squiggles + right-click on misspelled words + dictionary source switching" (2026-10-11, ✅ **opened a window and photographed each item**)

**What is to be verified**: the **wrap-up** of the chain in item 119 (after the engine was switched to our own):
① whether squiggles are still drawn; ② hyphenated words **must not** be falsely flagged; ③ the segment popped up by right-clicking a misspelled word
(suggestions / add to dictionary / ignore) **really modifies the document and the user word list**; ④ the cell on the settings page lists
**dictionaries that actually exist**, and the two dictionary-install buttons are present.

**Recipe** (all in the container, ⚠️ isolated `XDG_*`, clean up by PID, don't touch the user's machine):

1. `Xvfb :99 -screen 0 1600x1000x24` (if there is already a long-running one, just use it).
2. `XDG_CONFIG_HOME=/tmp/…/cfg XDG_DATA_HOME=… XDG_CACHE_HOME=… XDG_RUNTIME_DIR=…`
   ＋ `DISPLAY=:99`，`./target/debug/nota /tmp/…/spell.md`。
⚠️ The document must contain **both** misspelled words and several kinds of hyphenated words, one line is enough:
   `helllo wrold thiss is a mispelled sentance with state-of-the-art Wi-Fi e-mail words.`
+ a second line that is **all correct** (`Hello world, this sentence is fine and well-known too.`).
3. Wait 8~9 seconds (editor starts + the 600 ms debounce), `import -window root` captures the first frame.
4. `xdotool mousemove <错词中心> click 3` captures the second frame (menu); then click one of the items, capture the third frame.

**What was seen** (item by item):

* **Squiggles**: all four misspelled words in the first line (`helllo` / `wrold` / `thiss` / `mispelled`…) have lines,
and the second line has none. ✅
* ⚠️ **The hyphen item is the most valuable criterion in this batch**: `state-of-the-art` / `Wi-Fi` / `e-mail` /
`well-known` **were all not flagged** — yet sent whole they would certainly be wrong (in the SCOWL `.dic`
there is not a single entry with `-`, `grep -c -- "-" en_US.dic` is **0**). The fix is on the tokenization side
(split by `-`, don't check segments with fewer than 3 letters).
* **Right-click**: the menu now has three extra sections at the front "Suggestions / Add to dictionary / Ignore", and **the original
part below is untouched**. Clicking the suggestion `hello` → `helllo` in the body immediately becomes `hello` and the line disappears;
clicking "Add to dictionary" → the line on `wrold` disappears, and `…/cfg/nota/dictionaries/user-words.txt`
**really has one more line `wrold`** (checked with `cat`). ✅
* **Settings page**: Editor page → Spell Check → the language cell lists **the 25 system dictionaries in the container**
(`en_AG` … `en_ZW`), below are "Import dictionary (.zip)…" "Show dictionary folder"
two buttons + the directory path `/tmp/…/cfg/nota/dictionaries` + the hint about the three options. ✅

**⚠️ Two pitfalls measured along the way** (both recorded in the code file headers):

1. **`navigator.language` is not necessarily a language**: in the container `LANG=C.UTF-8`, the follow-system option
sends `nota_spell_check(lang="C")`, and "there is no language `C`" ⇒ **not a single line**,
looking like the whole thing is broken. The fix is to fall back to `en_US` when it can't be recognized as a language tag (`当前语言标签`).
2. **After adding a command to Rust you must `cargo build`** (the same lesson as item 119, this is its second occurrence):
this round `vite build` and `cargo build` ran **concurrently**, and the debug build **compiles `dist` into the binary**
— `vite` finishing later gets the old frontend. So the order is **`vite build` first, then `cargo build`**,
and after changing the frontend you must `touch build.rs` to force a rebuild (when only `dist` is changed, `tauri-build` does not recognize it as a change).


### 5.63 Verify "the spell menu redone after Typora" (2026-10-11 wrap-up, ✅ **opened a window and photographed each item**)

**What is to be verified**: the user pasted a screenshot of Typora's "Select Spell Check Language" (and also said "learn from their menu,
do it the same way", and at wrap-up added "there should also be a search box on top"), we need to confirm four things:
① whether the menu's shape is right; ② whether the search box at the top **can accept typing and filter**; ③ whether the bottom
"Global settings…" is **pinned**; ④ checking a language **really writes into settings**.

📌 **2026-10-16 postscript: ③ and the "pinned" matter in this section are both void** — that day the user looked at the screenshot
and named it "I think there should not be a 'Global settings' button here", that exit along with `MenuPopup::stickyLast`
was deleted together (the **conclusion** left in this section is still valid: `position: sticky` cannot be pinned on WebKit,
next time you need to pin something, cite item 1 directly). ⚠️ This section **is kept as-is from the scene at the time** (it is that day's
reading), only this postscript is attached at the top.

**Recipe** (all in the container, ⚠️ isolated `XDG_*`, clean up by PID): `Xvfb :99` +
`./target/debug/nota 一份带错词的 .md`, move the pointer to the right end of the status bar, click that `A✓` (coordinates read on the spot from that frame's
`import -window root` screenshot), then `import -window root` captures frame by frame.

**What was seen (item by item)**: the subtitle cell is actually a **search box**, below it "✓ Detect language automatically" "Do not use spell
check", a separator line, a whole column of "`English (AG)` … `EN-AG`" (name on the left, short code on the right, scrollable), at the very bottom
**pinned** "Global settings…". Typing `de` → that column immediately filters to "No matching languages" (in the container
there is only `en_*`); clicking "Global settings…" → the settings window opens and **lands on the "Editor" page**; checking `English (AG)`
→ written to disk as `spellcheck_langs = ["en_AG"]`. ✅

**⚠️⚠️ Three things measured along the way** (the first two are real defects, the third is a lesson):

1. **"Pinned to the bottom" cannot use `position: sticky`**: both `bottom: 0` and `bottom: -5px` were tried,
**neither works** on WebKit — even scrolling to the bottom you can't see that line (the negative-value attempt even pushed the element outside the scroll port).
Fix: `MenuPopup`, when `stickyLast`, takes **the last line** out of `.menu-body`,
the popup becomes a `flex` column, and only the middle part scrolls (`docs/04` §2.5b).
2. **Checking a language does not write to disk**: that layer needs to change two things at once (`spellcheck` + `spellcheck_langs`),
and the two callbacks each take a **snapshot of the old settings at the same moment** to compose the patch — the later one wipes out the earlier one.
The symptom was "it's checked, the checkmark moved too, but reopening shows it empty again." The fix: merge into **one**
   `updateSettings`（`ui/useStatusBar.ts::onChangeSpell`）。
3. **The search box grabbed focus three times**: in `useEffect`, then `focus()`, then `focus()` on the next frame, then in the callback ref
`focus()`—**all of them were overridden by the focus that `MenuPopup` roaming hook seeded during the layout phase**
(symptom: the menu was open, the search box was empty, the body text hadn't changed either, and all the characters went into the selected item).
In the end it only worked by **not seeding at the source** (giving the hook `enabled: false` when `top` is present).
⚠️ One more note along the way: that blue ring in the list is drawn according to `focusedIndex`, and **it does not mean DOM focus is there**.

**When wrapping up**: kill test instances by PID (⚠️ **`pkill -f` is not allowed**).

### 5.65 Verify "2026-10-16 second batch: wildcards / INSERT / print / truly hidden menu bar / dark theme" (✅ all five verified with a window open)

| # | Symptom (user's own words) | How it was fixed | How it was verified |
|---|---|---|---|
| 9 | "**Feature: wildcard support**" | The find bar gets one more `✻`: `*` matches any number, `?` matches exactly one (`find.ts::通配符转正则`, **escape first, then convert back to wildcards**); ⚠️ mutually exclusive with the `.*` (regex) one | `tests/find.test.ts` group seventeen (5 cases): `a*b` matches a run, `a?b` matches only one, literal when wildcards are off, other metacharacters remain literal, regex takes priority |
| 12 | "**The INSERT key doesn't work**" | That key now toggles **overwrite mode** (`editor/overtype.ts`: new file, the switch lives in plugin state); while overwrite is on, typing a normal character **replaces the one to the right**. ⚠️ Composition/multi-character input/end of line always insert as usual | Headless window: with the cursor on `abc\|def`, press `Insert` then type `X` → on disk `abcXef`; press `Insert` again (turn it off) and type `Y` → `abcYXef`; the status bar gains a small `OVR` indicator (checked via screenshot) |
| 14 | "'Print' is **bound to the browser** instead of using the default open method" | That path was always "hand it to the default program," and on Windows the default program for `.html` is the browser ⇒ one extra tab. Now Windows uses **`ShellExecuteW(…, "print", …)`** (`commands/export.rs::交给系统打印`) = **brings up the print dialog directly**; if the verb isn't registered, it falls back to "open" | Cross-compiled Windows with **0 warnings**; on Linux that `cfg` branch is always `false` (still goes through the default program) |
| — | "**Hiding the menu bar only works like this, it's not really hidden**" (screenshot: an empty shell remains at the top, with only "Extensions" left) | Previously only `<MenuBar>` was removed and **the shell was still drawn**. Now `TopBar` **returns `null` for the whole bar** when `hideMenuBar`; ⚠️ the "plugin bar" toggle is therefore gone too, and in the same batch it was **moved into the status bar** (drawn only when the top bar is hidden, with the exact same boolean as `TopBar`) | Headless window (`show_menu_bar = false`): the top bar **disappears entirely** and the body rises to the top of the window; the two-column icon appears on the left of the status bar (checked via screenshot) |
| 11 | "**Feature: editor dark/light follows the theme**" (screenshot: dark UI paired with a full sheet of white paper) | ⚠️ **The mechanism has long existed** (`appearance.dark_theme_separate` + `dark_document_theme`)—**what was missing was the option**: all three built-in themes are light. This batch added `极简（深色）` / `Adwaita（深色）` / `LaTeX（深色）` (each a layer of **color patches**, with `themes.rs` merging the light `concat!` into them); and made `生效的文档主题` automatically use the paired dark variant when **dark + not individually specified** (only effective for those three built-in themes) | Headless window (`light_dark = "dark"` + document theme `minimal`): the body paper is **dark** and the headings are light (checked via screenshot); all 6 `cargo test --lib themes` pass |

**⚠️ Two pitfalls hit in this batch (both worth recording)**:

1. **One missing field in the signature = the UI never updates**: `Insert` only flips the plugin's meta and **doesn't change the document**, while
`command-state.ts::签名` (the "did it change" comparison) didn't include `overtype`—so the status bar's
`OVR` never appears. Adding it fixed it immediately. ⚠️ That signature's own comment already said "when adding fields,
add them on both sides," and it was still missed this time: **it's easiest to forget when adding fields unrelated to the document**.
2. **Where the dev server runs / whether it's new enough**: `npx vite` **must run inside the container** (the app's
`localhost:5273` is the container's loopback); and that instance that had been running for days without a restart **caches**
the `?raw` conversion—"the source clearly changed but the window still shows the old icon" is because of it.

### 5.64 Verify "the first batch from the friend's list (2026-10-16, ✅ all six verified with a window open)"

**Where this batch came from**: the user sent over a list (seventeen items) that a friend had tried out on **Windows** plus six symptom screenshots
(`~/下载/Nota 现象截图/`). This section only records the few that were **finished and verified on the spot**,
the rest are queued by "surface area to touch" in the line for item 122 of `docs/07`.

| # | Symptom (friend's own words) | How it was fixed | How it was verified |
|---|---|---|---|
| 4 | "Pressing the asterisk key twice **only completes one on the other side**" | That `*` at the start of the paragraph is an **intentional bullet** and doesn't pair (`auto-pair.ts` item ⑤), so when he typed the second one the state was `*\|`, and "complete a pair" only completed the right one ⇒ `**\|*` was left on screen. Added a new criterion `前是段首` + an action **"Complete pair"** (`*\|` ⇒ `**\|**`) | Typing `**bold` in a headless window writes `**bold**` to disk (before the fix it was `***bold`); all 58 `tests/auto-pair.test.ts` pass |
| 13 | "**Duplicate code block language types**" (in the image `arm-asm` and `armasm` are adjacent) | In that real table **each group is just several spellings of the same language**, so `markdown`/`md`, `plaintext`/`plain`/`text`/`txt` each took a row. Added `代表语言(id)` (takes the first in the group), the dropdown shows **one row per family**; search still recognizes aliases (typing `armasm` filters to that row) | `tests/lang-icons.test.ts` group seven (three cases); the list dropped from 93 rows to just over 70 |
| 15 | "I think pressing BACKSPACE at the start of a code block should delete the code block" | That key previously **did nothing** (the CM cursor was already at 0, nothing to delete). Now: empty selection + offset 0 ⇒ split **this block** into **body paragraphs**, one per line (not a single character lost, **one transaction**, undoable in one step). ⚠️ Those indented lines are saved as `&#x20;` (the serializer guards against "4 spaces turning back into a code block," and it's right) | Headless window: click into the code block → `Ctrl+Home` → `Backspace` → the block is gone and the three lines of code became three body paragraphs; `Ctrl+Home` then type `MARK`, the caret lands at the start of the first paragraph |
| 10 | "'System info' can't be displayed on Windows" (in that image OS / kernel / GTK are all "—") | `diagnostics.rs` previously only had the Linux branch (`/etc/os-release` + `uname -r`). Now it's split into three branches by platform: Linux unchanged; macOS uses `sw_vers`; Windows uses `cmd /C ver` (`wmic` has been removed on Win11) and extracts the internal build number from the same string | Cross-compiled Windows with **0 warnings** (also cleaned up the two dead_code warnings there per `cfg`) |
| 2 | "Follow system is English on win, (English on first open)" | The system language previously **only read `LC_ALL`/`LC_MESSAGES`/`LANG`**, and Windows doesn't have those three variables ⇒ it fell back to `en`. Now it first asks `sys-locale` (each platform uses the official interface: Windows `GetUserDefaultLocaleName` / macOS `NSLocale` / Linux still those three variables), with the environment variable path kept as the second line of defense | Both platforms compiled; `cargo test --lib` all green (the existing criteria consume "the language passed in," so they're unaffected) |
| 14 | "**Clicking the toolbar's quote button multiple times** causes this result" (screenshot: **a column of nested vertical lines on the left**) | Under those three upstream commands (`wrapInBlockquote` / `wrapInBulletList` / `wrapInOrderedList`) is prosemirror's `wrapIn`, which **unconditionally wraps another layer outside**—five clicks grow five layers. Changed to **toggle**: if already inside, lift one layer out (`lift` for quotes, `liftListItem` for lists), otherwise wrap one layer | Toolbar: click quote 5 times in a row → only **one layer** of `>` is saved; click unordered list twice → on, off; same for ordered list |
| 1 | "**Icon cropping issue**: the transparent background wasn't cropped properly" | The icon PNG's four corners are **opaque white** (`rgba(254,254,254,255)`)—the white background laid down when Chrome/IM rasterizes. The recipe in `docs/06` §2.4 added the "flood-fill the white out" step, and the whole icon set was regenerated | Four corners `alpha=0`, card `#f9f8f7` opaque (verified point by point with `magick -format`); all three of 128/512/ico checked |

**The other two were added that same day (not in that list)**:

1. **In immersive mode the top bar and the hover toolbar overlap** (reported by the user in the same message as "at this point a level-one heading and a quote exist at the same time":
"when there's a bottom toolbar, operating the toolbar above has the problem shown in the image").
Criterion: in immersive mode the main area starts from **the top of the window**, and the hover-mode toolbar is also pinned to the top of the main area ⇒ both occupy
the topmost 38px. Fix: in immersive mode shift the whole toolbar down by the height of one top bar
(`styles/bars.css`'s `.app[data-zen="true"] …`).
⚠️ In between I tried "shifting the trigger strip down too" (JS reading `--toolbar-height`), and **that version made the toolbar unreachable**
(the pointer landed in the strip but it didn't come out), so I reverted to "move only the paint, not the criterion."
2. **The heading badge sits on the quote block's vertical line** (user: "at this point a level-one heading and a quote exist at the same time"):
the badge is about 2.1em wide, while the quote block's left padding is only 1em/1.1em. Fix:
the quote blocks in the `blockquote:has(> .nota-srcmark-h)` family **widened to 2.6em**
(⚠️ this one **doesn't include `:where()`**, it needs to override the theme's `padding`—fixing a conflict isn't a typographic preference).

**When wrapping up**: kill test instances by PID (⚠️ **`pkill -f` is not allowed**—this batch hit it again:
`pkill -f "vite --port 5273"` killed its own shell along with it, exit code 143).
⚠️ **Another pitfall recorded here**: the `npx vite` used for dev **must run inside the container** (the app's
`localhost:5273` is the container's loopback)—the ones started on the host showed
**Connection refused** in the window; and that "old vite" process on the host (started 2026-10-11), although still
connected by the container, had **cached the old icon** for the `?raw` conversion, so "the source clearly changed but the window still shows
the old image"—only restarting that dev server made it match.


**⚠️️ After wrapping up the user reported one more (fixed, retested the same day)**:
"The list for choosing the spell-check language **can't scroll down**; as soon as I scroll it just disappears and focus returns to the workspace."

Root cause: the spell menu **can scroll itself** (that long column of languages), while the listener in `StatusBar.tsx` that says "close on any scroll while the popup is open"
is **`window` capture phase + doesn't care who's scrolling**, so: nudge the wheel → the menu scrolls internally → the event still bubbles up → the menu closes on the spot (focus drops back to the body along with it).
⚠️ **The same pitfall also exists in `ContextMenu` (those two-column submenus can scroll themselves) and `TabBar` (only one item today)**, fixed in all three places together.

Fix: new file `ui/popup-scroll.ts::弹层自己在滚(目标)`—`scroll`'s target is **the element that's actually scrolling**,
if an ancestor can be found in `.menu-popup` / `.menu-sub` / `[data-context-menu]`, let it through; the target of document-level scrolling is `document` (**no `closest`**), close as before.
⚠️ The earlier "`position: sticky` can't be pinned down" wasn't measured more clearly at the time, and the reason is here too: as soon as the pointer leaves the status bar, the menu is closed by this listener,
so you can't see what it looks like after scrolling.

Criterion (headless `:99`): with the menu open, keep the pointer on that column of languages and **scroll down 14 notches in a row**: the menu doesn't close, the list scrolls all the way to the bottom (the last item `English (ZW)`),
and the search box and "Global settings…" stay **pinned at both ends** as before. Unit tests are in `tests/context-menu.test.ts` group eleven (four cases).

### 5.66 Verify "the question before quitting" + BUG-74 stumbled upon along the way (2026-10-16, ✅ walked through the whole flow with a window open)

**What needs verifying** (user's friend's list items 7/16 "save changes/pop up a dialog when quitting the software"):
after clicking the window's X it **must not quit directly**—it must ask first, save according to the answer, and not quit if saving fails.

#### ① How to produce the "click the X" action in a headless window

`Xvfb :99` has **no window manager**, so there's no title-bar X, and nobody handles `Alt+F4` either.
`xdotool`'s `windowclose` goes through `XDestroyWindow` (**bypassing** `WM_DELETE_WINDOW`,
and thus bypassing Tauri's `CloseRequested`), so **this one can't be verified**.

The usable path is to **send a `WM_DELETE_WINDOW` client message yourself** (which is what the window manager does
when you click the X). The container has no `python3-xlib`, so using `ctypes` to call `libX11` directly takes about twenty lines:

```python
class ClientMessage(ctypes.Structure):        # XClientMessageEvent（64 位下 96 字节）
    _fields_ = [("type", c_int), ("serial", c_ulong), ("send_event", c_int),
                ("display", c_void_p), ("window", c_ulong), ("message_type", c_ulong),
                ("format", c_int), ("data", c_long * 5)]
ev.type = 33                                   # ClientMessage
ev.message_type = XInternAtom(dpy, b"WM_PROTOCOLS", 0)
ev.format = 32
ev.data[0] = XInternAtom(dpy, b"WM_DELETE_WINDOW", 0)
XSendEvent(dpy, wid, 0, 0, byref(缓冲))
```

⚠️ That `XEvent*` in `XSendEvent` allocates a buffer of 192 bytes and then `memmove` into it (that union
is larger than `XClientMessageEvent`), otherwise it corrupts the stack. The window id comes from `xdotool search --pid <pid>`
Here, **identify the names**: the main window is called `a — Nota` (when dirty it becomes `a • — Nota`).

#### ② The path that was completed (frame by frame)

1. Launch (isolated `XDG_*`) → `xdotool mousemove 800 400 click 1` clicks the cursor into the body →
`xdotool type "hello world"` → the title becomes **`a • — Nota`** (unsaved changes = the host's
mirror is also dirty, so the second condition of `关窗前要问` holds);
2. Send `WM_DELETE_WINDOW` → **the window did not exit**; a dialog popped up in the middle: title `Has unsaved changes`,
body `Still unsaved: a. Save before quitting?`, three buttons
**`Cancel` / `Save All and Quit` / `Discard and Quit`** (the frame in the screenshot);
3. Click the middle one → the process exits (`pgrep -x nota` leaves only the user's own), and on disk
`a.md` is **`helloSECOND`** (the `hello world` typed in the first round + the `SECOND` appended in the second round),
the last line of the log is `[nota] 退出（前端确认过）`.

⚠️ **Why the criterion is these three things together**: "the dialog popped up" only proves it was intercepted; "the process is gone" only proves it exited;
**only "the disk really contains the characters just typed" proves that this exit took "save all" rather than "discard"**.
⚠️ The reverse path (`Discard and Quit`) was also clicked: the process exits, **the disk still has the old content**
(the `a.md` copy was not rewritten) — the difference between the two paths is exactly this one point.

#### ③ BUG-74 stumbled upon along the way: only two buttons

The frame produced in the first round **had only `Cancel` and `Discard and Quit`** — yet the code clearly provided
`extraLabel`. Investigating further, `ui/AppDialogs.tsx` lays fields onto `ConfirmDialog` **one by one**,
and `extraLabel` **is not on the list** (`title` / `message` / `confirmLabel` / `danger` /
`hideCancel`, five are present, the sixth was missed). ⚠️ So the 2026-09-25 "Save and Close"
**never appeared on screen once in four weeks**, and **it was silent**: the type does not report an error (laying fields
never required laying them all), and the UI gives no sign that one is missing. After adding that line, all three are present in the same frame (see the frame in ②).
⚠️ **The lesson this gives the next round**: when `ConfirmRequest` adds a field, come back and add a line; the more robust approach is
`{...confirmReq}` (the two shapes differ only by one `onAnswer`).

⚠️ **After changing the frontend you must still relink**: `npm run build` (or `npx vite build`) →
`cargo build --release`. 📌 **As of 2026-10-31** `build.rs` has declared
`cargo:rerun-if-changed=../dist`, so manual `touch src-tauri/build.rs` is no longer needed;
previously `tauri-build` only checked whether the build script reran, so merely changing `dist` would keep embedding the old resources, with the symptom being
"one frontend change is present, another change did not take effect" — **two different readings are two sets of code**.

#### ④ How to measure the animation of "the open column" (added 2026-10-16)

The user requested "when the extension UI opens there should also be an animation, don't hard-cut". ⚠️ **If the animation frames cannot be captured, there must be another reading**
— `import` takes tens of milliseconds at a time, so what we capture is **which column the left edge of the column lands on**, not "it looks like it's moving":

```sh
xdotool mousemove <右上那颗 Extensions 的根坐标> click 1
for i in 1 2 3; do import -window root /tmp/dock$i.png; done     # 连拍三帧
sleep 1; import -window root /tmp/dock4.png                        # 落位那一帧
# 从某一行的像素变化里读左缘（y 随便挑一条横穿栏的线，比如 520）：
magick /tmp/dock$i.png -crop 1100x1+250+520 +repage txt:- |
  awk -F'[,: ]+' 'NR>1 { if ($4 != prev && prev != "") print $1, prev, $4; prev=$4 }' | head -6
```

readings (three frames of the same click + the landing frame): left edge **866 → 842 → 840 → 840**. ⚠️ The criterion is
**"the first two frames differ, and from the third frame on it no longer moves"**; if all three frames are identical, the animation did not take effect (or the click missed entirely).
⚠️ Don't use "it visually looks like it slid" as the criterion — a 192ms displacement is only one or two frames in a burst, and screenshots are actually more likely to miss it.

⚠️ **A pitfall of the same family**: the coordinates of `xdotool mousemove X Y click 1` are **root window coordinates**, whereas
the image produced by `import -crop` uses **in-window coordinates** — first use `xdotool getwindowgeometry <id>`
to add the offset (on this machine `250,120`). If you directly use pixels on the cropped image as click coordinates, that click will land in the editing area,
and then you will think "the animation was not triggered".

### 5.67 Verify "the preview below an HTML code block" (2026-10-16, ✅ verified with the window open)

The user specifically requested: "One more small change: **if the code box language is html, show a preview directly below it,
similar to a flowchart**".

**Recipe**: in the stub document of isolated `XDG_*`, put two fenced blocks — one ` ```html ` (an inline-styled
`div` + one Chinese sentence), and one ` ```javascript ` (control group, **should not have** a preview). Launch,
`import -window root` capture frames.

**What was seen**: below the `html` block is **a white-background box** (240px high, rounded corners, `--border` border),
inside it are drawn the heading from the preview (`<h3>`) and that green text — **the inline style took effect**,
which shows it is really rendered in an iframe, not displaying the HTML as text; below the `javascript` block
**there is nothing** (`.nota-code-preview` is `hidden`, occupying not a single pixel).
⚠️ In the same frame you can also see that the code block's own three widgets **have not moved** (on hover, bottom-left `Collapse`/`Copy`,
bottom-right `HTML` language box) — that layer `div.nota-code-wrap` was added on 2026-10-16 when the HTML preview was added
and wrapped around it; the easiest way to break it is to move the landing positions of those three along with it.

**The live update item** (the preview changes as you type): click into that code, `End`, type `<hr>`,
wait more than 300ms and capture another frame — **an extra horizontal line appears** in the preview. ⚠️ The criterion is "it changed", not "it didn't crash":
the failure mode of not debouncing / not rewriting `srcdoc` is exactly "the code changed, but the box still shows the old content", and that kind of static frame
(looking at only one image) **is completely invisible**.

⚠️ **What this item did not verify**: the `allow-scripts` half (the stub document did not include `<script>`) — to really verify it you would have to write a piece of
moving script, and "whether the script ran" is hard to judge on a still frame; here only **the attributes were written correctly** was checked
(`sandbox="allow-scripts"` and **no** `allow-same-origin`, see `docs/05` §4.28 ②).

### 5.68 Verify "the in-app print dialog" (2026-10-17, ✅ preview and paging completed with the window open)

> 📌 **The default path was changed on 2026-11-01**: the self-drawn dialog below is no longer opened by `Ctrl+P`; Linux directly uses
> GTK native printing, and Windows directly uses WebView2 native printing. This section is retained as a
> historical measured record of self-drawn printing and PDF preview; for the current entry point and code criteria see `tests/windows-print.test.ts`.

Current macOS builds route `nota_print_system` through `print_native.rs`: a
temporary light-theme document opens in a dedicated WKWebView and invokes the
system `window.print()` sheet. Verify the sheet, page preview, cancellation and
temporary-file cleanup when the print window closes.

The path the user decided on: "**Have it make a PDF and then preview it**, that basically solves the problem".

**Recipe**: in the container `Xvfb :99` + `npx vite --port 5273` (⚠️ **the debug binary loads
this dev server, not `dist/`** — this was stepped on again today: when vite is not started, the window shows only one line
`Could not connect to localhost`) + a `.md` that produces multiple pages (8 sections, each with a long paragraph).
Enter the window → click the body → `Ctrl+P`.

**What was seen**:

- The left half is **real paper**: the title, body, blockquote, and second section are all there, with layout consistent with the copy in the editor
(it is printed from the HTML produced by the "export with styles" rendering path).
- A line at the bottom right `↑ 第 1 / 3 页 ↓`; click `↓` → **pages 2 / 3**, and the paper changes too.
- Right half: title, printer (on this machine there is not a single `lpstat` → a line
  "This machine has no printer — export to PDF instead."）、Paper A4、
  Orientation Portrait、Margins 12、Copies 1、Page range。
- ⚠️ When there is no printer, "Print" is **grayed out** (`disabled`), and it will not pretend to send.

**Two things encountered along this path** (both went into code comments):

1. **The page number bar scrolls out of the screen**: In the first version, `overflow: auto` was attached to the entire left half, and A4 in portrait orientation
is taller than that area ⇒ the page number bar scrolls away with it, and "page X" is no longer visible. Changed to "the paper scrolls within its own `.print-canvas`
while the page number bar stays fixed outside".
2. **No poppler in the container**: Neither `pdfinfo` nor `pdftoppm` is present; the first click only returns
"This machine does not have pdfinfo (poppler-utils)". It only worked after `dnf install poppler-utils`.
⚠️ Of these three segments, **only "produce PDF" is our code**; the other two (count pages/render images, delivery) are system programs
— the same precedent as `pandoc`/`git`: call only, do not bundle.

**Not verified** (recorded truthfully): **The step that actually submits to the printer** did not go through — on this machine `lpstat -p -d`
reports `No destinations added` (no printer is configured), so the `lp` item can only rely on code criteria
(argument construction, `request id` parsing); on a machine with a printer, please check the CUPS queue the first time you use it.

📌 **2026-10-17 follow-up (CDE native controls)**: A user screenshot pointed out that in the print dialog, paper/orientation are still
white rounded selection boxes, and number inputs still have white spinners. The reason is that CDE only changed `background`,
without `appearance:none`, so the WebKit native skin still covers them. Now the external
`styles/external-themes/cde/theme.css`
directly disables the native appearance of select/number spinner, using square-cornered grooves and two-segment 5px hard-edged arrows.
Under `DISPLAY=:99` and the CDE configuration, reopened `Ctrl+P` and confirmed: paper and orientation are both square-cornered teal grooves,
focus is a dotted dashed frame, and margin/copies inputs no longer show white spinners. The screenshot is in
`/tmp/nota-cde-print/print.png`。

📌 **Same-day addendum (no CUPS / no printer)**: The print environment is now not a bare array, but
`{ cups_available, cups_client_available, printers }`. The CUPS service is determined by
`/run/cups/cups.sock` / `/var/run/cups/cups.sock`; `lpstat` only indicates whether the app can
enumerate; therefore "the system has a printer but the container has no cups-client" will no longer be misreported as "no CUPS".
The three messages are: service absent / service present but missing `lpstat` / client present but no printer configured.
In the latter two cases the primary button **is clickable** and changes to "System Print…"; the button first creates an offscreen iframe and calls `print()`,
and only falls back to the WebKitGTK system print dialog command on failure. When the real machine's system settings list the L3150,
the UI should show "CUPS is running, but the lpstat client is missing… 'System Print…' can still show printers",
rather than "No CUPS detected".

### 5.69 Verify "CDE document style + preferred font missing prompt" (2026-10-17, ✅ window opened and captured)

User: "Also pay attention to imitating the **CDE default document style**, and **DianSong**. You can choose a DianSong symlink.
Add a change: **if the theme's preferred font is not in the system, show a popup prompt**".

**Recipe**: Isolate XDG, `ui_style = "cde"`, `document_theme = "cde"`, and a plain Markdown file.
In the container, `fc-list | grep -i "bitmap song\|点阵"` has **not a single one** — this is exactly the scene of the missing-font
prompt that time.

**What was seen**:

- The body area is a **blue-gray canvas** (`#686F82`), light-colored text, square corners, headings without decorative lines:
clearly distinguishable at a glance from the other three "white paper" document themes.
- On entry, a message pops up: **"Missing font — The 'CDE' theme prefers 'WenQuanYi Bitmap Song',
  which is not installed on this machine. The editor is using a fallback font."**
the box itself also follows the CDE style (teal background, peach OK button).
- After dismissing it, editing proceeds as usual, with font size/layout using the fallback font (Noto Sans CJK on this machine) — **truthfully**.

**Where the criterion lies**: `ui/font-check.ts` uses **canvas width measurement** (for the same mixed Chinese-English string, first measure with
`monospace/serif/sans-serif` each once, then measure with "candidate, fallback" once; a difference >0.5px counts as present);
⚠️ **Cannot use `document.fonts.check()`** — it answers "whether this `@font-face` is loaded",
which is almost always true for system-installed fonts; using it would mean never prompting. ⚠️ The prompt **pops up only once per session for the same font
of the same theme** (module-level `Set`, keyed by `id|字体`).

⚠️ **Not done today**: DianSong **is not distributed with the package** (and there is no symlink target — it is not installed on this machine at all).
The theme names three common DianSong/pixel Song fonts (WenQuanYi Bitmap Song, Zpix, Fusion Pixel);
after installing any one of them, reselecting the theme will use it; when none is installed, that prompt is the reason it exists.

📌 **2026-10-17 follow-up: The above "not distributed with the package" is now obsolete.**
Two TTF files, `Nota GB16ST Bitmap` Regular/Bold, have been placed in `src/assets/fonts/`,
loaded by the external theme's `@font-face`; the license text and modification notes are in the same directory as the font and do not enter
the Nota installer resources.
Therefore, CDE should **no longer pop up a missing-font prompt** on first open. `tests/font-bundle.test.ts` pins down
that "font file / CSS declaration / license mapping" are all present at the same time.

📌 **Same-day second visual inspection (UI looks too bold)**: Regular and Bold are now split into two families; the UI family
only has 400; all descendants of the CDE shell except body `.ProseMirror` are uniformly 400, and document `strong`
only then uses the Bold bitmap. Western text continues to fall back to Noto Sans / Noto Serif. The `font-bundle` test case also
pins down the selector "UI uniformly Regular, except body", preventing some future 600 heading from bringing back
the 700 bitmap.

📌 **Same-day third visual inspection (this item is authoritative): GB16ST is deprecated; switch to the complete WQY TTF.**
The file corresponding to the first image in the font manager is
`WenQuanYi.Bitmap.Song.16px.ttf`; the Western half-width table of that `Nota GB16ST Bitmap` in the second image
was incomplete to begin with. Now the repository directly contains the complete TTF
`src/styles/external-themes/cde/assets/fonts/Nota-WenQuanYi-Bitmap-Song-EBDT-16px.ttf`. This file is generated from
the complete 16px PCF; both ASCII and CJK carry EBDT/EBLC bitmaps; CDE fixes the native 16px grid,
and `font-synthesis:none` prohibits synthetic bold. Re-verified in a real window with `Ctrl+P`: `L3150`, `A4`
and Chinese labels all display as the same bitmap set, and Western character widths return to normal.
In the same directory as the font, place the WQY copyright, the full GPL-2.0 text, and source notes; the installer `licenses/` also copies the same set.

📌 **Same-day CUPS/IPP live connection (this item is authoritative)**: The print dialog no longer executes `lpstat` / `lp`.
The host connects directly to `/run/cups/cups.sock`; the real window has listed the system's `L3150`, and the button switches from
"System Print…" back to "Print". ⚠️ A protocol pitfall was hit during debugging: after Rust sends the request, if
`shutdown(Write)`, CUPS returns `Content-Length: 95` but with **0 bytes of body**;
keeping the write half open and using `Connection: close` to receive the complete response only then yields the 95-byte IPP body.
This comment and the regression criterion are in `cups.rs::发请求`.

📌 **Same-day real printing troubleshooting (raw is the wrong direction)**: A normal PDF job is rejected by CUPS's Epson PPD
filter chain, with `lpstat -l` being `Filter failed`; on this machine, `epson-escpr-wrapper`'s
`ldd` shows missing `libcupsimage.so.2`. The IPP attributes also indicate that the printer's
`document-format-preferred = application/pdf`, but raw PDF was actually treated by the printer as text
and directly spat out `%PDF-1.4` and garbled characters, proving that "preferred" here cannot bypass PPD rasterization.
The correct fix is to install the current Debian package `libcupsimage2t64` (older distributions use
`libcupsimage2`), restoring `epson-escpr-wrapper`'s CUPS raster → ESC/P-R chain;
after `ldd`, `not found` should be empty. Nota continues to submit `application/pdf` to CUPS,
**do not use `application/vnd.cups-raw`**.

📌 **Same-day addendum (3D texture and DianSong)**: After magnifying a real-machine screenshot 6×, three things were overturned and redone —
bevel **2px → 1px**, buttons **remove the outer black line**, text **black → white** (menu bar/buttons/labels are all white text);
additionally added the 2px peach separator line under the menu bar. On the font side: `xfonts-wqy` (WenQuanYi Bitmap Song) is
**PCF**; fontconfig rejects bitmap fonts by default, so WebKit cannot use it ⇒ even after installing it still pops up "missing font" (**correctly judged**);
after switching to **Zpix (TTF/OFL, second in the theme stack)**, the prompt disappears and the body really takes on the bitmap Song look.
⚠️ Therefore `font-check`'s criterion is changed to "**whether any one in this family is usable**", not just looking at the first one.
⚠️ These two fonts are **installed in `~/.local/share/fonts`** (effective on this machine),
and are **not** in the repository, nor distributed with the package.

📌 **Same-day final visual inspection (real EBDT bitmap)**: After writing HZK16's 16×16 original glyphs into
the TTF's **EBDT/EBLC** tables, `ftdump` shows `EBDT` / `EBLC` and `fixed size 16×16`,
and FreeType returns `pixel_mode=1` (MONO) for "中 / 文 / A". In headless `:99`, using
`ui_style = "cde"`, `document_theme = "cde"` to open the window, the menu, body, AI panel,
current tab and title all display hard pixels; the format bar's `B`, after being clicked and moved elsewhere, still keeps the warm gray concave surface.
⚠️ **A pitfall hit during development**: The new font name has been written into `shape.css`, but the long-running Vite
still holds the old CSS module, and the new family is completely invisible in the fontconfig debug log; after restarting Vite it hits immediately.
Therefore, when visually inspecting "font change did not take effect", first check whether `FC_DEBUG=1` requests the target family, then judge the font tables.

📌 **Same-day theme icon visual inspection**: The CDE format bar has been switched to 22 self-drawn 16-grid hard-edged icons; bold, italic,
underline, code, link, image, list, quote, task and close button have all been seen in the real window.
Also did a counter-proof: under the isolated configuration `themes/ui/`, created a new test style and pointed
`--icon-nota-close-symbolic: url("./shared-assets/custom-close.svg")` to
a shared directory **with a different name from the theme ID**; after restart, the status bar close button became a square + cross, proving that the backend indeed resolves relative resources by
the CSS file directory, rather than requiring `<主题id>/icons/`.

### 5.70 Verify "source marker SVG, heading buttons and Backspace at the start of a code box" (2026-10-25, ✅ window opened and pure node tests)

**Setup**: Isolate XDG, `ui_style = "cde"`, `toolbar = "always"`, headless `DISPLAY=:99`,
open the same Markdown containing a heading, quote, paragraph and Rust fence.

**What was seen**:

1. After the cursor enters the quote block, the left source marker no longer shows the font character `>`, but the CDE self-drawn
double-quote pixel icon; the graphic is vertically centered with the quote block. The default theme correspondingly uses
`nota-source-quote-symbolic.svg`, with the same interface and an appearance that is not a font.
2. The format toolbar's H1/H2/H3 have been replaced with self-drawn path icons, and the numbers no longer deform with the UI font;
CDE provides an independent 16-grid hard-edged version.
3. Click into a non-empty Rust code box, press Backspace after `Ctrl+Home`: the code box shell disappears,
and the three lines of code each become body paragraphs, with not a single character lost; press `Ctrl+Z` once, and the original code box is restored.

**Criteria**: `tests/code-block-lift.test.ts` 4 items (multi-line, empty block, blank line, non-code block),
`tests/instant-render.test.ts` 3 items, `tests/heading-on-enter.test.ts` 20 items,
`tests/icon-theme.test.ts` checks the newly added icon sources and CDE mapping; `npx tsc --noEmit`,
`npm run build` pass.

### 5.71 Verify "debug terminal, gray item wiring and image export" (2026-10-25)

The debug log window is rendered in Chromium using the real frontend entry `windows/debug-log.html`; the host call is
isolated and injected to return a diagnostic sample. The visual inspection result is a fixed English report, a monospaced read-only area, and at the top
two actions "Copy All" and "Export .log", plus a scroll area readable under the dark UI.

Image export did not just look at static code: in Chromium, call the official `htmlToPngBase64()`, input an export HTML
with a heading, paragraph and table, and the returned base64 starts with the PNG header `iVBORw0KGgoA`.
When the first version used a blob URL, the canvas reported `SecurityError: Tainted canvases may not be exported`;
after changing to an SVG data URL it passed; this is a detail that this implementation must retain.

**Criteria**: `tests/menu-features.test.ts` 6 items, `tests/debug-log-window.test.ts`
8 items and `tests/diagnostics-text.test.ts` 3 items; all 90 frontend suites, at least 1722 items pass.
`tsc`, production build, internationalization,
documentation sync and `cargo check` pass. See `/tmp/nota-debug-log.png` for the live log screenshot;
see `Show Diagnostics` for the Windows field screenshot in
`/tmp/nota-debug-diagnostics-windows.png`。

📌 **2026-11-01 Linux input focus re-verification**: Directly launch the isolated
`nota --debug-log-window`, after the window appears, pressing `Tab` and `Enter` can switch from the log page to the diagnostics page,
proving that keyboard events do indeed enter the WebView. Previously only the top-level `set_focus()` was called, and under XWayland there would appear
a state where the window title is already active but the GTK input method context has not landed on the child WebView; now it shares with the main window
`grab_focus()`, and confirms once more after a 60ms delay.

**Startup threshold**: in an isolated environment with an empty `XDG_*`, `DISPLAY=:98`, and no window manager, poll
`xwininfo`, recognizing only the moment when the main window geometry changes from `-10000,-10000` to on-screen coordinates. The current frontend
three runs are **1.769 / 1.790 / 1.840 seconds**; the installed 0.9.0 release baseline is
**1.497 / 1.504 / 1.518 seconds**. The window-ready event is still queued after
`handle.focusAtStart()`, and the frontend tests simultaneously pin down "no loading animation, no font waiting".

### 5.72 Verify the unified editor caret (2026-12-20)

WebKitGTK does not guarantee native insertion cursor blinking in some environments, and WebView2 can paint the
IME caret at the start of the preedit. `editor/blink-caret.ts`, `editor/code-caret.ts` and
`editor/caret-overlay.ts` now share one `.nota-blink-caret` overlay on `document.body` for ProseMirror, source
mode, code blocks and front matter on every platform. `styles/editor.css` keeps native editor carets transparent,
and the overlay draws with the theme `--accent` at 2px.

`editor/composition-caret.ts` follows the mutated preedit text so the visible caret remains at the composition
endpoint even when the platform selection stays at composition start. `editor/caret-layout.ts` pulses recomputation
during sidebar and dock margin transitions, live resizing, viewport changes and font loading, preventing fixed
coordinates from remaining suspended over shifted text. `editor/caret-geometry.ts` uses actual line font metrics
for source and code surfaces.

⚠️ **The first version made the cursor a `Decoration.widget`; it was visible but could not accept typing**. ProseMirror writes
`contenteditable=false` to the widget, and WebKitGTK cannot receive input on a collapsed selection immediately adjacent to it.
The overlay must remain outside the document DOM; the tests simultaneously forbid `Decoration.widget` and `decorations()`
from reappearing. The animation period is 1.06 seconds; when the system requests reduced motion, the animation is canceled and the cursor remains visible.

Code and source CodeMirror instances delegate to the same overlay through `sharedCodeMirrorCaret()`. Formula source
inputs still use their native form-control caret. Read-only preview and export instances do not install this plugin.

**Criteria**: `tests/blink-caret.test.ts` 24 items, covering selection eligibility, composition endpoint resolution,
single-overlay platform parity, code/source composition, no native scroll fallback, layout tracking, CSS behavior
and the regression of "must not reuse Widget"; the focused caret, code-block, panel-motion, scrollbar and IME suites,
the full frontend suite, `tsc --noEmit` and the production build pass. Additionally, in
the headless window of `DISPLAY=:99`, actually typing `INPUT-OK`, the text enters the body; capturing two frames at 0.55-second intervals,
confirms the overlay is hidden in one frame and shown in the other. Screenshots are saved locally at `/tmp/nota-input-fixed.png`,
`/tmp/nota-overlay-a.png` and `/tmp/nota-overlay-b.png`, and do not enter the repository.

### 5.73 Verify "math fence gap, menu, and custom exporter" (2026-10-25)

The math fence source area was previously kept expanded by `view.hasFocus()`; that value only indicates that the body editor has focus,
and after the cursor moves to a paragraph below, a hidden source-area height would still remain. Now it is changed to check whether the current selection falls within
the document range of `code_block`. In the headless window, open a document containing only ` ```math `, click the blank area below,
then type `A`, and `A` appears with normal paragraph spacing immediately after the formula box.

On the menu side, unify the `--radius-sm` rounded corners of the menu bar popover, submenus, and sidebar action popover; the sidebar file page
is changed to a Typora-style popover with an "Actions" title, close button, action group, list/tree icon group, current directory, and file actions.
Export settings are divided into two sections: fixed items and custom items: fixed items are General, PDF, HTML,
unstyled HTML, and images; the nine default exporters below can be added, removed, reordered, and renamed, and are synchronized in real time to
"File → Export".

**Criteria**: `tests/math-code.test.ts` 6 items, `tests/menu-visual.test.ts` 4 items,
`tests/export-menu.test.ts` 6 items; the full frontend **94 files / at least 1744 items** pass;
Rust targeted tests `settings::export::tests` 4 items and `pandoc_format::tests` 1 item pass;
`tsc --noEmit`, `cargo check --lib`, and the production build pass. Actual window screenshots are saved locally at
`/tmp/nota-math-gap-fixed2-typed.png`, `/tmp/nota-export-settings.png` and
`/tmp/nota-export-menu.png`, and do not enter the repository.

### 5.74 Browser E2E: editor boundaries and features that previously had only unit tests (2026-11-02)

**How to run**:

```sh
npm run test:e2e
npm run test:webkit
# Both engines for DOM-facing changes:
npm run test:dom
```

`e2e/run.mjs` first performs type checking on `e2e/tsconfig.json`, then uses the repository's own Vite to build
the `e2e/` page, then launches the system Chrome/Chromium and waits via CDP for the page to actively report results.
The page loads the real `createEditor()`, real CSS, ProseMirror, KaTeX, CodeMirror
and NodeView; Tauri IPC is replaced only with the empty commands required for editor startup, without duplicating editor logic.
`CHROME_BIN` can specify the browser.

DOM-facing changes must pass both engines. WebKitGTK has different
contenteditable caret placement, NBSP insertion, `beforeinput` ordering,
selection APIs, and IME composition behavior. Chromium coverage alone is not
accepted for editor input, caret, selection, clipboard, drag/drop, or inline
NodeView changes.

This round has expanded to **51 scenarios**. The table retains the first batch of 34 items; the new items cover: Vim empty-document insertion, empty-paragraph Tab,
outer stop points of hidden delimiters and boundary preservation after editing, character-by-character navigation of the opening delimiter, left/right group Delete, opening group Backspace, adding an asterisk to the right of `*1*`, character-level cursor in `**1*|*`,
Backspace to the left of the closing marker deletes only the body text, single-asterisk rollback after the closing marker, moving left from outside the right group without entering the asterisk, boundary Delete single-asterisk deletion, Mermaid document fonts and long-arrow `Yes`/`No` labels, in-body preview of external changes, etc.

| # | Scenario | Criteria |
|---|---|---|
| ① | Consecutive Left at the start of `**1**` body text | First stops at `**|1**`, then crosses two real syntax atoms; after input, `Z**1**` is obtained |
| ② | Press Home in `**1**` | Goes to the true line start; after input, `H**1**` is obtained |
| ③ | Press Right at the end of inline formula source | Exits the formula; the subsequent `Z` is outside `$…$` |
| ④ | Press Left at the start of inline formula source | Exits the formula; the subsequent `Z` is before `$…$` |
| ⑤ | `\(x\)` and `\[x\]` repeat left/right boundaries | Both delimiters keep the original text, and the exit behavior is consistent with `$…$` |
| ⑥ | Type `\` at the end of an inline formula | The closing `$` is at least 1px away from the source; neither the input value nor the serialized bytes add a space |
| ⑦ | Type `a--b`, open another document and type `---` | The former becomes `a–b`; the latter still generates `<hr>`, not stolen by smart punctuation |
| ⑧ | Type `teh`, then press a real space, then undo once | Auto-corrects to `the`; one undo restores `teh`; NBSP also triggers it |
| ⑨ | Type `:sm`, press Down, Enter | The candidate panel actually appears; the keyboard moves the highlight and adopts the candidate |
| ⑩ | Execute the `footnote` command and type a definition | Both the superscript and the definition enter the DOM; the Markdown round trip preserves `[^1]` / `[^1]: 注` |
| ⑪ | Press Escape in inline formula source | Exits the formula; subsequent input lands outside `$…$` |
| ⑫ | In `**a$x$b**`, press Right from the end of the formula and then type | `**a$x$Zb**` is obtained; neither the bold nor the formula is truncated |
| ⑬ | Open `**a \`code\` b**` and `**a [链接](…) b**` | The inline code and link are still within `strong`, and the Markdown is unchanged character by character |
| ⑭ | Type after exiting an inline formula in link text | `[$x$Z](…)` is obtained; the subsequent text still belongs to the link |
| ⑮ | `$a$\(b\)` two adjacent formulas | Press Right from the end of the first formula and then type `Z`; it stops between the two formulas |
| ⑯ | In `**$x$**`, press Home from the end of the formula | Goes to the start of the paragraph content; `**Z$x$**` is obtained |
| ⑰ | Press Backspace at the start of `### 标题` content | One press returns to a normal paragraph; input yields `Z标题` |
| ⑱ | Press Space at the very start of `> > 引用` | Removes all quote levels in one press; the space is not written into the body text |
| ⑲ | Type `# 标题`, press Enter, then type `next` | Only Enter forms the block, and opens an independent next paragraph |
| ⑳ | Open a JavaScript fence and focus the code block | Font size/font are unchanged before and after focusing; a visible 2px CodeMirror cursor appears |
| ㉑ | Insert a corrupted data URL image | An inline load-failure warning appears below the media; the Markdown source is unchanged |
| ㉒ | Select the image and click the delete button in the upper-right corner | The image node is deleted; the serialized result is empty |
| ㉓ | Type a URL at the end of a line and press Enter | It becomes a link before Enter, and then a normal next paragraph is opened |
| ㉔ | Type an email address and press Enter | A `mailto:` link is generated; the displayed text is still the email address |
| ㉕ | Press Space after `www.`, then paste an email address | Both entry points use the same auto-link rule |
| ㉖ | Press Enter immediately after a URL followed by a Chinese comma | The comma remains outside the link, and the Markdown contains it only once |
| ㉗ | Type and paste a URL after disabling auto-linking | Plain text remains plain text, and the upstream Markdown no longer adds a link |
| ㉘ | Type half-width/full-width left parentheses, wrap a selection | The closing character is auto-completed, and the selection is wrapped |
| ㉙ | Press Backspace on an auto-completed empty parenthesis pair | Deletes both sides in one press |
| ㉚ | Press Tab / Shift+Tab when the cursor is at a parenthesis boundary | Only moves the cursor, without modifying the document |
| ㉛ | Disable basic bracket pairing | Typing a left parenthesis no longer auto-completes the right side |
| ㉜ | Type double quotes, an English apostrophe, and a left parenthesis in a URL | Straight quotes generate a pair of curly quotes, `don't` preserves the apostrophe, and the URL is not paired |
| ㉝ | After changing the default indent to 4, press a real Tab | Four spaces are inserted into the body text, not two |
| ㉞ | Submit `（`, Chinese, `）` via composition events | The document is not modified during preedit; after committing, `）` is completed first, and when `）` is then typed, the existing closing character is skipped |

The auto-correct E2E round caught two old implementation errors in **BUG-80**: the rule recognized only normal spaces/Tab,
while the browser generates NBSP; at the same time, the end coordinate of `InputRule` was treated as "after the trigger character is inserted",
causing `teh` to be replaced with `theh`. Now the rule captures and preserves the original whitespace, and `undo` also first executes
`undoInputRule`, so a single undo will not delete the entire just-typed text.

This round's extended scenarios caught **BUG-81** again: inline marker normalization only checked the top level of the paragraph, and formulas in `strong`
would be consumed by raw-string reconstruction; when the formula node is parsed with `closeNode()`, it would also clear Milkdown's current
mark set, truncating `**a$x$b**` into `**a**$x$b`. Both issues were fixed in the same batch, with coverage in both unit tests and E2E.

⚠️ **Boundary**: this E2E suite runs in an ordinary Chrome web page, does not start Rust/Tauri,
and does not replace verification of the real WebKitGTK window, system file picker, native printing, real input method candidate window, and OS shortcuts.
Its purpose is to automate the segment of "real DOM + real editor assembly + keyboard events + serialization";
the composition scenarios only simulate the standard event sequence, and platform-specific parts are still recorded according to the window-opening recipe in §5.

### 5.75 Build-time fonts output only WOFF2 (2026-11-01)

`vite.config.ts` has the `woff2OnlyFonts()` build plugin attached:

1. After Vite generates the bundle, convert TTF/OTF still referenced by CSS into WOFF2;
2. For each `@font-face`, keep only the first WOFF2 among multiple `src`, and delete the WOFF/TTF fallbacks;
3. Remove all old font assets not referenced by CSS;
4. If `url(...woff|ttf|otf)` still remains after processing, the build fails immediately;
5. `node tools/check-woff2-assets.mjs` rechecks the entire `dist/assets` at the end of the build.

The source directory may retain TTF/OTF masters for license auditing and regeneration, but the installer ships only WOFF2.
If a new font has only WOFF and no WOFF2 source, the build reports an error and does not silently keep the old format.

### 5.76 Manual acceptance checklist for this round, 2026-11-01 (parts E2E cannot cover)

The complete checklist is placed separately at
[manual-test-2026-11-01.md](reference/manual-test-2026-11-01.md)：
**15 items** in total, estimated **15–20 minutes**, and each item describes inputs, key presses, and pass criteria that can be followed directly.

`docs/06` no longer embeds this checklist, to avoid a development document of several thousand lines burying acceptance steps that actually take only one page.

### 5.77 Typora native theme compatibility test (2026-11-01)

The test subjects come from the locally unpacked Typora 1.14.9 and the downloaded `LatexTypora-2.1.4`; no third-party CSS was
copied into the repository.

1. Import Typora's entire `resources/style/themes/` directory as a native theme folder.
The system recognized five sets: `github`, `newsprint`, `night`, `pixyll`, `whitey`.
2. Compute SHA-256 for the install directory and the source directory one by one: all five CSS files are **BYTE-IDENTICAL**.
3. In an isolated Xvfb window, switch through the five themes in sequence and take screenshots. `night` initial testing found that the body text color was
darkened by the Nota base layer; after uniformly raising Typora's `html` / `body` / `#write` / normal selectors to
`.editor-pane .editor-mount .ProseMirror` and retesting, body text contrast and dark code blocks were restored.
4. Perform the same import for the entire `LatexTypora-2.1.4` directory. Recognized `latex`, `latex-dark`,
`latex-dev-dark` three sets; the source CSS and installed copies are likewise byte-for-byte identical. All three are actually loaded,
and the LaTeX fonts, section numbering, text block, light/dark color schemes, and code blocks are normal.
For WebKitGTK's `document.fonts` state, confirm item by item that `New Computer Modern`,
`New Computer Modern Sans` and `New Computer Modern Mono` are all `loaded`;
the Merriweather / Open Sans / PT Serif of `pixyll` / `github` / `newsprint` are also all
`loaded`, and the computed styles land on the preferred fonts declared by the theme.
5. The test also covers the `@import` chain: `latex-dark.css → latex.css → latex_fonts/embedded-fonts.css`.
The original import statements in the install directory are not rewritten; they are expanded and resources inlined only at runtime load.

Evidence screenshots are at
[showcase-2026-11-01/typora-themes](../artifacts/showcase-2026-11-01/typora-themes)。

⚠️ **Boundary**: Typora's own shell controls such as the file tree, megamenu, and quick open do not determine the Nota shell;
imported themes affect only the body text. Typora class names and `#write` in the body text have been mapped, but if a third-party theme specifically depends on
Typora editor internal DOM (for example, unique code frame toolbar nodes), that part will retain Nota's own controls.

On 2026-12-14 the scoped selector output was reconciled against real Typora
HTML exports and the corresponding Typora theme CSS. The comparison found
three concrete gaps that unit checks now pin: doubled `#write` rules had been
mapped into nested ProseMirror roots, `.cm-s-inner` / `.CodeMirror-*` containers
blocked imported syntax colors, and export-only `.typora-export` rules could
not match Nota HTML exports. The scoped parser now preserves repeated-write
specificity on one element, maps CodeMirror 5 structure to CodeMirror 6, and
uses separate editor/export surfaces; TOC, language-picker, Alert, diagram,
HTML-block and footnote selectors are mapped from the same observed DOM.

### Language-pack development checks (2026-12-06)

Release `0.20.4-unstable` is the urgent input-focus follow-up to `0.20.3`.
The focused checks below also cover pointer-down behavior that clears stale
hold-click suppression and focuses the translation field.

Run the focused frontend test with:

```sh
bash tools/test-frontend.sh tests/language-dev.test.ts
```

It covers external-table installation, dev-overlay fallback, rendered-string
reverse lookup, dynamic placeholder matching, placeholder validation, the
quoted English-source/base-pack-original pair in the in-place editor, its
non-collapsing closing quotes, base-language loading from the dev pack, and the
presence/order of the General-page language-pack actions. The same suite pins
the explicit translation-input focus path and the panel-click guard. Run the
storage tests in the development container:

The focused UI test also checks that Interface Language renders
`languageTable.display`; storage tests check the generated
`# Cloned from <base>` header at the start of a new pack. The editor test also
pins translation-input focus/click isolation and local Ctrl/Cmd+Z behavior.
`keyboard-experience` additionally pins that form controls are excluded before
the `.editor-pane` check, keeping undo/redo local in search and settings fields.

Issue-focused browser checks include:

```sh
NOTA_E2E_ONLY='inserting an empty HTML comment' npm run test:e2e
```

Auto-paired strong closing behavior is pinned by
`tests/inline-editing-rewrite.test.ts`; download regex/capture behavior is
pinned by `settings::download` Rust tests.

```sh
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib language_packs --locked
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib language_dev --locked
```

```sh
bash tools/test-frontend.sh tests/extension-theme.test.ts
npm run audit:ui-hardcode
npm run audit:architecture
```

The UI controls are on **Developer Mode → Language pack development**, directly
below **Selectable interface text** and above **Enable WebView default
shortcuts**. The focused frontend test also pins that order and confirms they
remain absent from Extension Management. It also pins native text selection in
the in-place input and source selector; without the explicit CSS override the
outer hold-detection layer's `user-select: none` prevents dragging a range.
Search-box and textarea placeholders are also valid edit targets while the
field is empty; tests pin their reverse lookup and verify that entered values
are not treated as interface text.

For Windows folder-tree path handling run:

```sh
bash tools/test-frontend.sh tests/windows-runtime.test.ts
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev \
  cargo test --lib windows_verbatim_paths --locked
```

The static frontend check covers drive-letter and UNC joining. The Rust test pins
`\\?\D:\folder/child.md` -> `D:\folder\child.md`; this is the regression for
opening a Markdown file from a folder tree while direct file open still works.

The extension-theme test pins the AI tab, dock tab, plugin badge and data-card
radius tokens. The audit scans component CSS outside theme definition
directories: literal component radii and `px` font sizes fail, while literal
colors and shadows are listed for manual review. `audit:all` includes it.
The architecture audit reports source count, direct Tauri imports outside
`src/bridge`, editor/UI reverse dependencies, low-level module boundary
violations and runtime import cycles. All four counts must be zero.

Distribution hardening has focused checks:

```sh
bash tools/test-frontend.sh \
  tests/frontend-hardening.test.ts \
  tests/distribution-profile.test.ts \
  tests/platform-theme.test.ts
NOTA_HARDENING=standard NOTA_HARDENING_SEED=test \
  NOTA_HARDENING_REPORT=/tmp/nota-hardening.json npm run build
```

For platform-theme verification, build a target-specific frontend and inspect
its CSS:

```sh
NOTA_BUILD_PLATFORM=x86_64-pc-windows-msvc npx vite build --outDir /tmp/nota-win
test -z "$(grep -RhoE 'data-ui-style=(adwaita|macos)' /tmp/nota-win/assets/*.css)"
test -z "$(find /tmp/nota-win -name '*Adwaita*.woff2')"
```

The isolated CSP page also renders a Mermaid flowchart. It verifies that
Mermaid's generated stylesheet carries the page nonce and that node fills and
edge paths keep their themed values instead of falling back to black.

The build must finish with no missing dynamic import, and the report records
which first-party chunks changed. `none` is a no-op and remains the official
and ordinary-build default.

For repeatable frontend output, use the same source tree, lockfile, Node/npm
versions, obfuscator version, options and `NOTA_HARDENING_SEED`. Native build
metadata can be stabilized with `SOURCE_DATE_EPOCH`, `NOTA_BUILD_HOST` and
`NOTA_BUILD_PLATFORM`. Final installers may still differ because archive
timestamps, platform signing and signing timestamps are outside Rust's control.

```sh
podman exec -u 1000 -w "$PWD" tauri-dev \
  cargo test --lib language_dev --locked
```

The storage tests create a missing `dev` pack, prove that an existing pack is
never overwritten by ordinary enable, persist edits, import with a backup and
export without changing the active pack. `src/styles/language-dev.css` is
loaded by both the main and standalone settings entry points. Browser E2E is
deferred under the normal release rule; real-window acceptance still needs the
hold gesture, IME input, focus return and layout flip checked.

## Release artifact size

The release profile uses `opt-level = "s"`, fat LTO, one codegen unit, symbol
stripping and abort unwinding. Formula parsing remains in the extension package;
the core gains only the narrow table bridge.

## 0.22.1-unstable release verification

The source version is `0.22.1-unstable`. Before tagging, local verification
passed:

```sh
npm run verify:light
npm test
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test --lib --locked
npm run test:webkit
```

`verify:light` passed, the frontend suite ran 197 suites with 28019 assertions,
and Rust ran 833 library tests. Under Xvfb, full WebKitGTK E2E passed 25/25.
The complete Chromium E2E reports 181/197; the remaining 16 failures are
pre-existing legacy full-suite expectations recorded as known debt. The new
code-block selection scenario was updated for the restored native selection
surface and passes in the complete run as well.

## 0.22.0-unstable release verification

The source version is `0.22.0-unstable`. The release verification runs:

```sh
bash tools/check-version.sh v0.22.0-unstable
npm run verify:light
podman exec -u 1000 -w "$PWD" tauri-dev npm test
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test --lib --locked
podman exec -u 1000 -w "$PWD" tauri-dev npm run test:webkit
```

The full Chromium harness still contains 24 failures that reproduce unchanged
at `v0.21.2-unstable`; the 0.22.0 release additionally runs and passes the
focused Chromium regressions added or changed for MathJax, Knuth-Plass, link
source navigation, Mermaid fence entry, zoom gestures and image export.

The frontend build type-checks and bundles MathJax 4 in place of KaTeX.
`tools/check-woff2-assets.mjs` verifies the bundled font asset set. The Windows
cross target uses `x86_64-pc-windows-gnu`; native printing compiles against
`ICoreWebView2_16::ShowPrintUI`, with a `window.print()` fallback for older
WebView2 runtimes.

The focused runtime-style CSP regression is:

```sh
NOTA_E2E_ONLY="CHTML" npm run test:e2e
```

`e2e/csp.html` mounts the real MathJax renderer and source-mode CodeMirror
editor in an iframe whose `style-src` includes both `unsafe-inline` and a
nonce, matching Tauri's WebKit and WebView2 policy. It checks MathJax light,
shadow and SVG output plus CodeMirror's style nonce, row flex layout, gutter
rules and first-line baseline, so a blocked stylesheet fails instead of passing
as a visual-only defect.

## macOS update packaging

The public macOS download remains a `.dmg`. Each release also publishes
`Nota_<version>_x64-mac.zip` and `Nota_<version>_aarch64-mac.zip` for the
application updater. The two macOS matrix cells therefore request
`--bundles dmg,app`: a dmg-only build removes the intermediate `Nota.app` after
the disk image is written, which leaves the archive step with no bundle to
sign and zip. The ZIP is built with `ditto -c -k --keepParent` so the
`.app` bundle keeps its symlinks, permissions and code signature. Without a
Developer ID certificate, the CI step ad-hoc signs the bundle
(`codesign --force --deep --sign -`) before archiving; with a Developer ID
signature it leaves the existing signature in place.

DMG creation can fail intermittently with `hdiutil: couldn't eject "diskN" -
Resource busy`, which happens when Spotlight indexes the mounted scratch image.
The macOS build step disables indexing with `mdutil -a -i off` and retries once
after force-detaching mounted images, so this flake does not fail a release.

The update manifest stores the signed package under `macapp-x86_64` or
`macapp-aarch64` and adds a base64 Ed25519 `signature` over the exact ZIP
bytes. Generate a dedicated key pair with:

```sh
node tools/update-keygen.mjs
```

Put the public key in the GitHub repository variable
`NOTA_APP_UPDATE_PUBLIC_KEY` and the private key in the Actions secret
`NOTA_APP_UPDATE_PRIVATE_KEY`. The build embeds only the public key; the
manifest job signs the ZIP. If either side is missing, macOS automatic
replacement is disabled and the Software Update page reports
`missing-signing-key` or `missing-signature`. The first unsigned public launch
may still require Gatekeeper approval because no Apple Developer ID or
notarization is present.

On macOS, the updater only installs from a writable `.app` location such as
`/Applications` or `~/Applications`; launches from a mounted DMG or
`/AppTranslocation/` are rejected. It verifies the extracted bundle identifier,
version and `codesign --verify --deep --strict`, stages it beside the current
bundle, swaps after exit, and restores the old bundle if the new process exits
during the startup check.

The release process builds Windows x64 and ARM64 setup and portable packages,
Linux x86_64 and ARM64 DEB/RPM/AppImage packages, and unsigned macOS Intel and
Apple Silicon DMGs. The source tree no longer triggers the shared Cargo cache
auto-clean warning.
