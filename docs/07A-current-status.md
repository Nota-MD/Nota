# Current status and execution queue

Last synchronized: 2026-12-25

This file is the current execution view. Permanent identifiers, evidence and
historical decisions remain in [`07-feature-status.md`](07-feature-status.md).

> **2026-12-23 Force Focus removal:** Force Focus is temporarily absent from
> the current application. Its host account, alarm window, IPC commands,
> settings page, status-bar meter and summary dialog are removed.
Feature completeness remains authoritative in
[`10-feature-matrix.md`](10-feature-matrix.md).

## Release baseline

| Item | Current state |
|---|---|
| Source version | `0.23.2-unstable` |
| Supported release platforms | Linux, Windows and unsigned macOS preview packages |
| macOS | DMG builds are produced; runtime acceptance is partially confirmed and still needs final review |
| Extensions | Official extensions ship from `Nota-plugins`; installers do not bundle them |
| Interface themes | Each platform package bundles only its native style: Adwaita on Linux, macOS on macOS, Windows 11 on Windows. Typora and other themes remain external via `Nota-themes` or user import |
| Document themes | Adwaita light and dark are bundled |
| Interface languages | Built-in Chinese (Simplified) and English; validated external `.nota-language` packs are installed under `data_dir()/languages` |
| Printing | Native Linux, Windows WebView2 system print UI and a dedicated macOS WKWebView print window; light document theme required |
| Updates | Application updates remain experimental; Windows/Linux flows are implemented, and macOS now has an Ed25519-signed `.app.zip` flow with rollback and App Translocation/disk-image rejection. Final Windows and macOS real-device acceptance is still pending |
| External developer access | Authenticated Host Control only; public MCP entry is removed |
| Open GitHub issues | `#20` and `#21` remain open pending Windows WebView2 retest of the unified shared caret. `#13` and `#16`–`#19` are closed after their fixes |

## Priority definitions

| Priority | Meaning |
|---|---|
| P0 | Data loss, security, crash, or a defect that blocks the next supported release |
| P1 | Important user workflow, platform compatibility, migration, or release acceptance |
| P2 | Visible quality issue with an available workaround |
| P3 | Polish, optional feature, or work intentionally deferred |

Unresolved defects take priority over new features. A task marked as implemented
still requires real-window verification when the permanent record says that
verification is missing.

## Execution queue

| Priority | ID | Area | State | Next action | Exit criteria |
|---|---|---|---|---|---|
| P0 | 126 | Linux stability | Complete | Close/restart, process cleanup, Unix socket cleanup and single-instance forwarding passed | Ten consecutive close/restart cycles need no `killall`; stale sockets and child processes do not block startup |
| P0 | 130 | Windows settings window | Complete | Passed real Windows acceptance | First open, reopen, native close and presentation switching passed |
| P0 | 132 | Windows title bar | Needs retest | Keep the system-title-bar flicker issue open for real Windows WebView2 verification | Five minutes without sustained flicker; normal, maximized and fullscreen paths and presentation/theme switches remain stable |
| P2 | WIN-LINE-NUMBERS | Source and code-block line numbers | Implemented; Windows and macOS retest pending | Test source mode and code blocks in the next Windows and macOS test builds; confirm CodeMirror's runtime styles carry the Tauri page nonce | Line numbers sit immediately before content and share the same first-row baseline in wrapped and unwrapped text |
| P2 | WIN-LATEX-FONT | Windows LaTeX font | Implemented; Windows retest pending | Test a custom-math-font theme such as IBM Documentation in the next Windows and macOS test builds; Adwaita and default themes remain on SVG | Rendered LaTeX uses the expected font with tight, non-overlapping glyph spacing and full vertical glyphs in formulas and formula fences, without switching themes or editor modes to recover |
| P0 | 110 | Windows acceptance | Needs retest | Re-run the complete Windows update flow on a real device; the other Windows acceptance paths passed | Download, exit, overwrite, restart, cancel/failure recovery, single-instance, Host Control and plugin paths have a pass record |
| P1 | 122 | Windows feedback checklist | Complete | All reported items have current conclusions | The Windows feedback checklist has no unresolved item |
| P1 | 129 | External test report | Complete | Current-main retest passed; no report item remains open | Each reported issue is marked fixed, reproducible, duplicate, or invalid |
| P1 | 131 | Theme icons on Windows | Needs retest | Windows path normalization is implemented; test a real Windows theme containing percent-encoded names or backslash-separated asset paths | Every declared `--icon-nota-*` variable resolves after startup and after switching themes, without restart |
| P1 | BUG-31 | Native crash | Unlocated | Reproduce the old glibc `malloc` abort under stress with isolated profiles and native logging | A controlled reproduction exists, or the item is downgraded with a clear evidence boundary |
| P1 | 125 | Diff rendering | Complete | Passed visual review | Narrow panels, full editor review and light/dark themes passed |
| P1 | 128 | Code and source appearance | Complete | Passed the current visual acceptance pass | Source/code/Diff metrics, caret alignment, themes, narrow windows and zoom behavior passed |
| P1 | 134 | Source English and identifier migration | Complete | Keep all zero baselines enforced by `npm run audit:all` | Character, TypeScript identifier, pinyin, semantic candidate and Rust test-unicode baselines all remain at zero |
| P1 | 135 | Documentation English migration | In progress | Translate `docs/01` through `docs/13`, `THIRD-PARTY.md` and reference archives in focused batches | Maintainer documentation is concise English except explicit translations and test content |
| P1 | 136 | Settings/update ownership | Implemented; manual retest pending | Verify separate Settings with dirty documents, closing the editor first, and update restart on Linux and Windows | Settings never starts without a live editor; update asks to save in that editor; restart opens the editor only |
| P1 | BUG-56 | Editing behavior | Needs clarification | Reconfirm the exact user-visible behavior before changing code | The reported sequence is reproduced or the item is closed as invalid |
| P2 | MENU-FALLBACK | Window chrome | Complete | Removed the forced Nota menu in maximized and full-screen windows together with its setting and renderer override | `menu_renderer` applies unchanged in every window state; the Appearance page has no force switch; static and unit checks pin the removal |
| P2 | EDITOR-1212 | Editor and HTML | Complete | Bare fence Enter focuses the new code block; caret blinking adds steady mode; HTML whitelist grows to 62 tags; raw HTML links share the Markdown click rule | Unit, focused Chromium E2E, typecheck and documentation checks pass; WebKit E2E remains part of the release gate |
| P1 | CODEBLOCK-16 | Windows code-block caret | Complete | Issue #16: entering a code block from the following paragraph now lands after the final source character | Unit, Chromium and WebKit regressions place and type at the exact code-block tail |
| P1 | CARET-20-21 | Shared caret parity | Implemented; Windows retest pending | Before closing issues `#20` and `#21`, verify Microsoft Pinyin preedit caret position and sidebar open/drag tracking in a real Windows WebView2 build. Closing the issue is direct and requires no reply | One Nota overlay serves ProseMirror and every CodeMirror surface on all platforms; preedit stays at the composition endpoint, and the caret tracks text through sidebar and dock motion |
| P1 | THEME-PLATFORM | Native UI theme split | Implemented; packaged-build check pending | Confirm built installers expose one native style each: Adwaita on Linux, Windows 11 on Windows and macOS on macOS | Frontend CSS, Adwaita fonts, Rust discovery and the Appearance fallback contain only the target style; imported external themes still work |
| P1 | IME-13 | Windows IME | Needs Windows evidence | Issue #13: the first key after an IME switch can stay English. No JavaScript handler consumes the Shift toggle; test the WebView2 TSF compatibility flag on a real Windows build before changing runtime arguments | A real Windows pass shows the first key composing Chinese, with Microsoft Pinyin and the emoji picker still working |
| P2 | 127 | Startup behavior | Open | Add a persistent "Show landing screen after startup" option and define precedence rules | Explicit CLI files win; session restore remains predictable; both modes pass repeated startup checks |
| P2 | FOCUS-SCOPE | Focus mode | Needs retest | Check paragraph and sentence ranges in WYSIWYG and source mode; verify embedded CodeMirror always uses line focus | Only the requested range stays bright; embedded code keeps one active line; punctuation and wrapping do not split the wrong sentence |
| P2 | LIVE-COUNT | Status bar | Needs retest | Type continuously in WYSIWYG and source mode and compare the visible metric with the editor text | Counts update without waiting for a backend document refresh and remain correct after tab switches |
| P2 | BUG-68 | Code-block appearance | Complete | Passed visual verification | Current code-block frame behavior is accepted |
| P2 | BUG-72 | Theme switching stability | Rare | Stress repeated theme and source-mode switches | No error boundary, blank editor, or crash occurs |
| P2 | 118 | Sidebar appearance | Complete | Passed visual acceptance | Tree, outline, resizing and CDE theme consistency passed |
| P2 | MACOS-BUILD | macOS support | Partial | About half of the real-machine acceptance is complete; confirm the remaining runtime paths | Startup, editing, dialogs, printing, installation and Gatekeeper paths all pass |
| P2 | MACOS-UPDATE | macOS self-update | Implemented; macOS retest pending | Generate the update key pair, configure the GitHub public/private key, build two signed ZIP releases and test replacement, restart, rollback and cancellation from `/Applications` | A signed `.app.zip` upgrade replaces the running bundle without manual DMG steps; disk-image and App Translocation launches are rejected, and a failed startup restores the old bundle |
| P2 | LANG-DEV | Language-pack development | Implemented; real-window retest pending | Enable the switch and verify it selects `dev`, then switch manually back to the base language and reselect `dev-zh_CN`; verify persisted pack header, quoted base text, nested cards, menu focus preservation, scrolling, undo/redo and immediate apply | Existing `dev` remains unchanged; leaving the dev selection disables the overlay; malformed edits do not affect base-language operation; import keeps a backup |
| P2 | LANG-PACK | Installed language packs | Implemented; real-window retest pending | In General → Interface language, import a valid `.nota-language` file, refresh the list, open the folder, select the pack and restart | The pack appears with a stable label, invalid ids/files produce visible diagnostics, same-id replacement keeps `pack.toml.bak`, missing entries fall back to English, and deleting the selected pack falls back safely on restart |
| P2 | HTML-AUTO | HTML tag completion | Implemented; browser and unit verified | Keep the shared rule in WYSIWYG, source mode and HTML source blocks; retest with IME on Windows and macOS | Complete tags close, void tags do not, existing closes do not duplicate, fenced code is excluded, and one undo removes the completed insertion |
| P2 | IMAGE-INPUT | Image input granularity | Implemented; real-window retest pending | Retest local, URL, clipboard bitmap, selected-image replacement and multi-file drop paths | Local/URL images appear immediately, placement rewrites the same node, clipboard data is written before insertion, and multiple files remain separate paragraphs |
| P1 | TOUCH-INLINE | Mobile inline promotion | Complete | Unit and mobile-touch website E2E pass; include the frontend in the next desktop release | A finger tap in another paragraph promotes a complete literal pair such as `**1**` in the paragraph just left |
| P1 | NOTA-CORE | Detached editor package | Published on npm | Keep the single-repository package boundary; next, simplify host imports toward the public editor facade | `@nota-md/core@0.23.2-unstable` is published on npm; Core has no Tauri, bridge, UI or i18n imports; source and packaged Linux x64 Electron probes mount, edit and serialize Markdown with `mockIPC` absent |
| P1 | NOTA-NATIVE | 0.21.0 dual-host release | In progress | Add the Mitsuami host, shared React/native UI model, generated shell views, per-backend identifiers and separate update manifests | Classic and Native build from one Core version and shared tests; WinUI, AppKit and GTK Native packages run their own update route without changing Classic |
| P1 | IME-HANDOFF | WebKit IME to English | Implemented; WebKit E2E and real-fcitx checks pass | Retest with another platform IME after the release build | The first ordinary English character lands at the start of a line without waiting out ProseMirror's Safari grace period, including keys carrying a stale `isComposing` marker; a missed `compositionend` or blur cannot leave WYSIWYG permanently composing; confirmed active IME keys remain untouched |
| P2 | DOWNLOAD-RULES | Update proxy rules | Implemented; retest with the user's proxy | Use literal HTTPS prefixes or `/regex/flags => replacement`; check captures, `g`, invalid-regex errors and the resolved URL shown on network failure | API-index and release-download requests both reach the intended proxy; malformed rules fail before network access with their line number |
| P1 | UPDATE-TEST | Test Release filtering | Complete | Keep test artifacts on non-versioned tags without `latest.json` | Update discovery ignores them and continues to use the latest eligible versioned Nota Release |
| P2 | UI-TOKENS | Component hardcode audit | Implemented; visual retest pending | Run `npm run audit:ui-hardcode`, then inspect AI tabs, dock tabs, badges, settings, code and math surfaces under Adwaita, CDE and Windows 10 | No literal component radii or px font sizes; pill tokens become square under CDE/Windows 10; literal colors/shadows remain review warnings instead of silent debt |
| P2 | ARCH-GUARD | Frontend architecture guard | Complete | Keep `npm run audit:architecture` in `audit:all` | Tauri imports exist only under `src/bridge`; editor has no runtime UI imports; bridge only type-imports editor/UI; low-level modules stay downward; runtime import cycles remain zero |
| P2 | DIST-HARDEN | Distribution frontend hardening | Implemented | Set `hardening.level` to `standard` or `strict` in an organization profile; build and retain `hardening-report.json` privately | Official/omitted level remains `none`; first-party chunks only; dynamic imports survive; report records uncompressed growth |
| P2 | PLATFORM-THEME | Distribution appearance | Implemented; real-window retest pending | Verify official platform defaults, scoped brand accents, and a locked organization style on Linux, Windows and macOS | Each platform selects its own style; brand accent does not leak to other styles; a locked profile rejects load/save/import overrides |
| P1 | TABLE-PIPE-17 | GFM table input | Implemented; browser and real-window retest pending | Issue #17: type a literal pipe, and a backslash before a pipe, inside a table cell; switch to source and back | Source uses `\|`, the table keeps its declared column count, cell text is unchanged, and all data rows round-trip |
| P2 | STARTUP-GUIDE | Onboarding | Complete | Confirm the official build launches directly into the document and About → Usage Notice opens the moved notice | No automatic bundled guide; organization onboarding modes still work when explicitly configured; Credits starts with Nota under BSD-2-Clause |
| P2 | LINE-NUMBERS | Source and code editors | Complete | Keep the Markdown-page line-number switch as the single control for both surfaces | Source mode and every embedded CodeMirror gutter change immediately without a restart |
| P2 | IBM-THEME | Document theme | Complete | IBM line numbers now target the dark code surface while source gutters use the page surface | Code line numbers remain clearly readable in light, dark and OS-auto IBM variants |
| P3 | WEB-DEMO | Website | Complete | Removed the generated browser editor, site iframe, deployment assets and build command | The website contains no live demo payload or iframe; the static typing recording remains |
| P2 | PRINT-THEME | Printing | Complete | Print with an explicit light theme and with an adaptive theme while Nota is in light mode; export a PDF from a dark theme | Printer flow rejects only dark print output; PDF keeps the active theme |
| P2 | ANIMATION-SPIKE | Caret motion | Complete | Observe caret fade continuously in a real window | Caret opacity changes monotonically without briefly resetting to fully visible |
| P2 | FOCUS-FADE | Focus mode | Workaround shipped | WYSIWYG paragraph focus uses a hard switch in 0.21.1-unstable; later replace `transition: none` with a monotonic cross-fade | Paragraph switches never flash to opacity 1 in Chromium or WebKitGTK while keeping smooth fade |
| P2 | ASCII-CODE | Source policy | Deferred | After the 0.21.1-unstable release, remove non-ASCII characters from every tracked code file except Markdown, tests, localization data and explicit content assets | Repository code audit reports zero non-ASCII outside its allowlist |
| P3 | DEVKIT-INPUT | Developer tooling | Complete | Live recording and replay were verified; DevKit saves playback-compatible JSON | Trusted text, keys, shortcuts and pauses replay into the intended live document |
| P1 | RELEASE-DEB-DESC | Linux packages | Complete | Keep the Debian synopsis free of a leading product name in every profile build | `lintian --fail-on error,warning` accepts both DEBs and the release reaches publication |
| P1 | WIN-EMPTY-FRONTEND | Windows packages | Complete | Keep `frontendDist` relative, and fail packaging when the exe has no embedded `assets/` table | A Windows exe carries the frontend asset table; the packaging gate rejects an empty bundle before upload |
| P1 | RELEASE-DUP-ASSET | Release pipeline | Complete | Serialize release runs per tag and re-upload assets with `--clobber` | Two runs for one tag cannot race, and a retry replaces same-name assets instead of failing |
| P1 | MACOS-APP-CLEANED | macOS packages | Complete | Bundle `dmg,app` so the updater ZIP step finds `Nota.app` | Both macOS cells produce a DMG and a signed `-mac.zip` |
| P1 | MACOS-DMG-EJECT | macOS packages | Complete | Disable Spotlight indexing before packaging and retry once after detaching images | A `hdiutil ... Resource busy` flake no longer fails the release |
| P1 | DOC-GATE-FLAKY | CI gate | Complete | Keep BUG-reference lookups off `printf \| grep -q` so `pipefail` cannot turn a match into 141 | Twenty-five consecutive `doc-sync-check.sh --ci` runs exit 0 with no missing-reference FAIL |

## Long-document performance baseline

The 2026-11-28 pass uses the same 1,242,340-character, 20,800-block Markdown
fixture as the Textus benchmark. Measurements are from headless Chromium with
the production editor bundle, not a substitute for real-window acceptance.

| Metric | Nota | Textus baseline |
|---|---|---|
| Open-only startup | 5.02 s | 4.97 s |
| Full-path startup | 4.85 s | 4.97 s |
| Typing dispatch p95 | 102.6 ms | 88.0 ms |
| Input-to-frame p95 | 208.4 ms | 224.3 ms |
| Point-to-point scroll median | 23.3 ms | 33.3 ms |
| Open-only JavaScript heap | 93.3 MB | 81 MB |

The 1,000,000-character rich fixture opens in 1.54 s and the 2,000,000-character
fixture opens in 4.43 s. Raw reports and the Textus baseline are under
`src-tauri/target/perf-artifacts/2026-11-28/`. Run `npm run bench:large-doc`;
no installer is produced by that command.

## Recommended order

1. Re-run the complete Windows update flow on a real device; keep 132 open for title-bar flicker verification.
2. Reconfirm BUG-31, BUG-56 and BUG-72 with current builds.
3. Finish settings and startup changes in 127 and 133.
4. Continue the behavior-neutral documentation migration in 135.
5. Confirm the remaining macOS runtime half before calling macOS a supported release.

## Needs evidence before implementation

- BUG-31: no reliable reproduction exists for the old native heap abort.
- BUG-56: the original user-visible sequence is still unclear.
- BUG-72: the theme-switch failure was seen once but has not been reproduced.

## Deferred

- Image export remains unscheduled because Pandoc cannot provide a raster
  renderer.
- A full shell migration away from Tauri or WebKit is not planned. The cost and
  platform constraints are recorded in the permanent history.
- Optional plugin features should remain outside the core unless they preserve a
  clear host boundary.

## Current migration baseline

The incremental source-language audit currently records:

```text
0 Chinese-containing production-source lines
0 non-functional emoji in production source
0 pinyin-transliteration identifiers
0 semantic identifier candidates
0 escaped Chinese strings in Rust test regions
```

User-facing Chinese copy remains supported through localization resources.
Production source, identifiers and comments are English-only.
The stricter whole-repository ASCII cleanup (including legacy tools, string
data and comments) is tracked separately as `ASCII-CODE`; the pre-cleanup
inventory is 123 code files and 3,683 non-ASCII lines, including 1,564 lines
in localization tables and 504 in emoji data.

## Remaining manual review gaps

The 2026-11-01 checklist and the 2026-12-05 acceptance pass are recorded separately. The remaining gaps are:

| Area | Current state |
|---|---|
| Native printing | Item 8 did not pass on the acceptance run |
| GBK / GB2312 | Item 10 did not pass; automatic detection and round-trip preservation still require a fix |
| macOS runtime | Build and part of the runtime check passed; the remaining startup, editing, dialogs, printing, installation and Gatekeeper paths still need confirmation |
| Windows title bar | 132 remains open pending real WebView2 flicker verification |
| Windows update flow | Application update is implemented, but the complete real-Windows download/install/restart/cancel path still needs final acceptance |
| 0.18.1 distribution additions | Real-window import of an organization bootstrap, bundled extensions, custom onboarding/legal content and a custom update source still need end-to-end checks |

## Verification expectations

- Run focused tests while developing.
- Run `npm run verify:light` for routine cloud-safe validation.
- Run `npm run verify:full` before release candidates, not for every small edit.
- UI changes require real-window verification. CI and generated test summaries do
  not replace the submitter's manual check.
- Printing and PDF verification must use a light document theme.

## Release gates

1. `tools/check-version.sh <tag>` passes.
2. `verify:light` passes; `verify:full` passes before publication.
3. Installers do not contain extensions or third-party themes.
4. Manual Windows and Linux acceptance records are complete for the release.
5. A tag creates a draft release; publish only after validating artifacts,
   provenance and checksums.

## Authoritative sources

- Feature and defect history: [`07-feature-status.md`](07-feature-status.md)
- Feature matrix: [`10-feature-matrix.md`](10-feature-matrix.md)
- Version consistency: `package.json`, `src-tauri/Cargo.toml`,
  `src-tauri/tauri.conf.json` and `tools/check-version.sh`
- Release provenance: `BUILD-INFO.json` uploaded by CI
