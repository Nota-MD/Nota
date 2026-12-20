# 16 - Nota Core

> Last synchronized: 2026-12-20

Nota Core is the host-neutral editor engine exported as `@nota-md/core`. It
contains the editing surface, Markdown schema, input rules, NodeViews, commands
and editor CSS. It does not contain the Nota application shell or the Lua plugin
platform.

## Published package

- npm: <https://www.npmjs.com/package/@nota-md/core>
- Install: `npm install @nota-md/core`
- Repository: <https://github.com/nota-md/nota-core>
- Package version in this release cycle: `0.23.0-unstable`
- Stylesheet entry: `@nota-md/core/styles.css`

The package is built and published from the separate `nota-core` repository.
The desktop shell consumes it as the `@nota-md/core` dependency. The npm tarball
includes only the built JavaScript, CSS, type declarations, source used by the
source-contract tests, README and license.

## Boundary

The desktop application supplies a `NotaCoreHost` implementation for services
that cannot live inside a browser-only editor:

| Core request | Nota host implementation |
|---|---|
| Translation | Active application language table |
| Debug event | Authenticated debug-log bridge |
| Spell checking | Rust spell-check commands |
| Local image data URL | Tauri image command |
| Exported theme CSS scoping | Application document-theme policy |

Defaults are safe for a plain browser: text falls back to English, spelling is
disabled, debug events are ignored, and a missing image loader fails only when a
local image actually needs that capability.

Plugin installation, manifests, trust, signatures, permissions, Lua execution,
enablement and updates remain in the Nota host. Core exposes editor extension
points only as ordinary programmatic composition.

## Source and version

The editor source lives under `src/editor` in the `nota-core` repository, is
built into its `dist/`, and is published as `@nota-md/core`. The package version
is independent from the desktop application version. The shell repository's
`tools/check-version.sh` keeps the application version sources aligned and
validates the declared Core dependency as semver separately.

Verify the published package metadata with:

```sh
npm view @nota-md/core version dist-tags dist.tarball
```

Build and test the package from the `nota-core` repository:

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npm run build
podman exec -u 1000 -w "$PWD" tauri-dev npm test
```

The package contains:

- per-module ESM entries under `dist/editor/` and supporting chunks under `dist/`
- `dist/nota-core.css`
- generated TypeScript declarations under `dist/types/`
- `README.md`
- `LICENSE`

`publishConfig.access` is `public`, and the build embeds the version from
the Core repository's `package.json` into `NOTA_CORE_VERSION`.

The built JavaScript must not reference `@tauri-apps`, the Nota bridge, Nota UI
or application i18n. The shell repository's `tools/architecture-audit.mjs`
scans the installed Core source as well as the shell source and rejects those
imports.

## Mermaid error diagram compatibility

Core uses Mermaid 13.0.0 for parsing and rendering valid diagrams. Mermaid 13
removed the classic bomb error diagram, so Core keeps the official Mermaid
11.12.0 error artwork in the isolated
`src/editor/mermaid-error-diagram.ts` module. That compatibility module keeps
the upstream 2412x512 viewBox, six bomb paths, labels, and 512px native maximum
display width. Error rendering never patches, forks, or downgrades the
installed Mermaid package.

## Electron proof

`e2e/electron-core` in the Core repository is an independent Electron host. It
imports the built package, supplies its own host adapter and verifies:

- the editor mounts without Tauri globals;
- Markdown is parsed and serialized;
- a bold command and text insertion produce `**core**`;
- the host receives Core debug events;
- no `mockIPC` call is installed.

Run the source probe and packaged Linux x86_64 probe with:

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npm run test:electron
```

The packaged output is written under
`e2e/electron-core/release/nota-core-electron-probe-linux-x64/`.

## 0.21.0 dual-host target

`0.21.0` is the planned architecture milestone for two maintained hosts:

| Route | Native shell | Editor surface |
|---|---|---|
| Nota Classic | Tauri | React UI plus Nota Core in WebView |
| Nota Native | Mitsuami with WinUI, AppKit, GTK 4 or Kirigami | React editor panels in a system WebView plus generated native shell controls |

React remains the editor UI runtime. A shared declarative UI model provides a
React renderer and generates Mitsuami Rust views for stable shell controls. The
initial generated surface is the window chrome, menus, tabs, sidebar, toolbar,
settings forms and dialogs; complex editor panels remain React.

Classic keeps `io.github.nota.Nota` and its existing update manifest. Native
packages use separate application identifiers and update manifests per backend
so both routes can be installed and upgraded independently while using the same
Nota Core release version.

## Test-only release

The Electron proof may be published as a non-versioned GitHub Pre-release. Its
tag must not begin with `v`, must not match a Nota source version, and must
never be marked Latest. Its notes must state that it is an integration test
artifact rather than a downloadable Nota application.
