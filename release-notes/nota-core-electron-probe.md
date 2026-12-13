# Nota Core Electron Probe

This is an integration-test artifact, not a downloadable Nota release.

It proves that the detached `@nota-md/core` package can run inside an Electron
host without Tauri, the Nota application bridge, Nota UI, or `mockIPC`.

The only uploaded application asset is a Linux x86_64 Electron build. It is
intended for inspecting the separation test and should not be treated as a
supported desktop package, installer, update, or release candidate.

The test verifies that Core can mount an editor, render Markdown, execute a bold
command, serialize the document, and call an injected host adapter while
`window.__TAURI__`, `window.__TAURI_INTERNALS__` and
`window.__TAURI_METADATA__` remain absent.

This Release has no Nota version number, is marked Pre-release, and must not be
marked Latest.
