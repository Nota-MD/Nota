<p align="center">
  <img src="https://nota-md.github.io/assets/nota.svg" width="92" alt="Nota icon">
</p>

<h1 align="center">Nota</h1>

<p align="center">
  The WYSIWYG Markdown editor you will ultimately need.
</p>

<p align="center">
  <strong>English</strong> ·
  <a href="README.zh-CN.md">Chinese (Simplified)</a> ·
  <a href="https://github.com/Nota-MD/Nota/releases">Download</a> ·
  <a href="https://nota-md.github.io/">Website</a> ·
  <a href="https://nota-md.github.io/docs/">Documentation</a>
</p>

<p align="center">
  <a href="https://github.com/Nota-MD/Nota/releases">
    <img alt="Release" src="https://img.shields.io/badge/release-v0.23.2--unstable-e95420?style=flat-square">
  </a>
  <a href="https://www.npmjs.com/package/@nota-md/core">
    <img alt="Nota Core on npm" src="https://img.shields.io/npm/v/@nota-md/core?label=core&style=flat-square">
  </a>
  <a href="LICENSE">
    <img alt="License" src="https://img.shields.io/badge/license-BSD--2--Clause-2e3440?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota/releases">
    <img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%7C%20Windows%20%7C%20macOS-5e6272?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota-plugins">
    <img alt="Extensions" src="https://img.shields.io/badge/extensions-Nota--plugins-6f42c1?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota-themes">
    <img alt="Themes" src="https://img.shields.io/badge/themes-Nota--themes-eda870?style=flat-square">
  </a>
</p>

<p align="center">
  <img src="docs/images/nota-editing-demo.gif" width="960" alt="Typing Markdown in Nota, with headings, bold text, links and lists typeset as you type">
</p>

## Get Nota

Download the package for your platform from [GitHub Releases](https://github.com/Nota-MD/Nota/releases/latest). If you encounter a problem or would like to request support for a new platform, please open an [issue](https://github.com/Nota-MD/Nota/issues).

The macOS packages are currently unsigned and not notarized. If Gatekeeper blocks the first launch, first verify `SHA256SUMS.txt` from the release page, then follow the release notes to remove the quarantine attribute.

### Arch Linux (AUR)

Arch Linux users can install the prebuilt package from [AUR nota-md-bin](https://aur.archlinux.org/packages/nota-md-bin), or build from source with [AUR nota-md](https://aur.archlinux.org/packages/nota-md). Install only one of them.

## What Nota is

Nota is a free and open-source Markdown editor built with Tauri and released under the [BSD 2-Clause](LICENSE) license. It is designed for people accustomed to the Typora workflow, with a local-first, WYSIWYG writing experience.

Nota prioritizes a continuous, fluid writing and editing experience. Performance and AI capabilities should support that goal rather than dictate how the editor works.

### Nota Core on npm

The host-neutral editor engine is published as
[`@nota-md/core`](https://www.npmjs.com/package/@nota-md/core). It is developed
in the separate [`nota-core`](https://github.com/nota-md/nota-core) repository,
and the desktop shell consumes it as a package:

```sh
npm install @nota-md/core
```

## Distinctive capabilities

- An editing experience close to Typora. Input handling, editing modes, menus and keyboard shortcuts are designed as one system so you can migrate from an existing workflow.
- True WYSIWYG editing, with source mode still available. What reaches disk is always ordinary, portable Markdown.
- LaTeX typesetting through MathJax, including document-theme math fonts.
- Optional Knuth-Plass paragraph line breaking in WYSIWYG mode.
- Local-first operation. Documents do not depend on a proprietary format or cloud account, can be read by other editors, and remain reviewable in a Git diff.
- A Lua extension system. Install only the extensions you need and enable, disable or remove them at any time.
- Support for [Distribution Profiles](distributions/README.md). Create an organization- or company-specific distribution by editing a configuration file and supplying branding assets.
- Independent interface and document themes, including converted styles from Typora and Linux desktop themes.

## Built around people

Nota was not created for fame or profit. It exists to make a tangible improvement to how everyone writes and edits.

Software should adapt to people; people should not be forced to adapt to software.

## Free by design

Nota is distributed under the [BSD 2-Clause](LICENSE) license. This is an OSI-approved, permissive free-software license that permits use, modification and redistribution while requiring preservation of the copyright notice and disclaimer.

Nota is also influenced by the UNIX and KISS philosophies: divide complex work into clear, composable pieces, do only what is necessary, and do it well.

## The Nota ecosystem

[Nota-MD](https://github.com/Nota-MD) maintains more than the main Nota application:

| Repository | Contents |
|---|---|
| [Nota-plugins](https://github.com/Nota-MD/Nota-plugins) | Officially maintained Lua extensions |
| [Nota-themes](https://github.com/Nota-MD/Nota-themes) | Officially maintained interface and document themes |
| [Nota-devkit](https://github.com/Nota-MD/Nota-devkit) | Official development kit, validators and live preview tools |
| [Nota-docs](https://github.com/Nota-MD/Nota-docs) | User and developer documentation |
| [Nota-public-relations](https://github.com/Nota-MD/Nota-public-relations) | Public relations, brand and release materials |

## Build from source

Requirements: Rust 1.85 or newer and Node.js. Linux uses WebKitGTK 4.1; Windows uses Microsoft Edge WebView2 instead of WebKitGTK.

```sh
npm install
npm run app
```

Common pre-submission checks:

```sh
npm run verify:light
npm run verify:full
```

The lightweight check is intended for routine development. The full check also runs Chromium and WebKitGTK browser tests, the complete Rust test suite, documentation synchronization checks and the production build. Platform-specific dependencies and headless test instructions are in [`docs/06-build-run-test.md`](docs/06-build-run-test.md).

## Contributing

Nota welcomes contributions from anyone, including AI-assisted development. Contributors must understand what they submit, verify its licensing, and personally complete the relevant tests.

Read the [contributing rules](CONTRIBUTING.md) before you begin.

## Project status

Nota currently publishes test builds through the unstable channel. Feature completeness and defect status are determined by [`docs/10-feature-matrix.md`](docs/10-feature-matrix.md) and [`docs/07-feature-status.md`](docs/07-feature-status.md).

## License

Nota is released under the [BSD 2-Clause License](LICENSE). Sources and licenses for third-party components, fonts, icons and other assets are listed in [`THIRD-PARTY.md`](THIRD-PARTY.md).

## Other support

This project recognizes and supports the [LINUX DO community](https://linux.do/).

Thanks to LINUX DO for giving developers a place to share technical knowledge and open-source work.
