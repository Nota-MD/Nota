# 14 - Distribution Profiles

Last synchronized: 2026-12-20

Distribution profiles are build-time configuration for official Nota and
organization-branded distributions. A profile does not change the editor,
Markdown format, settings file schema, or Lua capability model.

## Profile layout

```text
distributions/
  official/distribution.json
  example-university/
    distribution.json
    assets/
    patches/
```

The official application is the `official` profile. Organization profiles use
the same schema and build pipeline.

## Build

```sh
npm run build:dist -- official
npm run build:dist -- example-university
```

`node tools/build-dist.mjs <profile> --dry-run` validates and generates the
temporary Tauri configuration without compiling. Generated files are kept under
`src-tauri/target/distribution-build/`.

The profile controls:

- product name, binary name, identifier, publisher and data directory;
- package metadata: the product name replaces the description, but the Debian
  synopsis never starts with it because `lintian` rejects a synopsis that begins
  with the package name; the long description keeps the product name;
- the base `build.frontendDist` stays relative (`../dist`): an absolute Windows
  path is parsed as a URL and produces a binary without embedded frontend assets;
- application icon, About logo, platform UI style and default accent;
- first-run defaults;
- optional embedded settings backup;
- optional bundled extension packages;
- trusted extension signing public keys;
- upstream license, distribution license and organization notice;
- update manifest and release prefixes;
- localized static HTML onboarding pages.
- optional first-party frontend hardening for closed distribution builds.
- one or more build-time source diffs for platform- or distribution-specific
  behavior.

`branding.uiStyle` accepts a concrete interface-style id or the value
`"platform"`. The platform value resolves to `macos`, `windows`, or `adwaita`
for the active desktop. `branding.lockUiStyle: true` makes the resolved style
immutable: the settings UI is disabled and the Rust host reapplies the locked
style while loading, patching, resetting and importing settings. A locked
profile must specify `branding.uiStyle`.

```json
"branding": {
  "primaryColor": "#315a8a",
  "uiStyle": "adwaita",
  "lockUiStyle": true
}
```

Official builds use `"uiStyle": "platform"` with `"lockUiStyle": false`.
The build resolves that value for its target and compiles only the matching
native interface style into the frontend and Rust discovery list: Linux
packages contain Adwaita, Windows packages contain Windows 11, and macOS
packages contain macOS. The other source style definitions are filtered out of
the distribution CSS and the Adwaita font assets are excluded from non-Adwaita
packages. A profile with a concrete built-in `uiStyle` (`adwaita`, `macos`, or
`windows`) receives only that style instead. External and imported styles
remain available through the user UI-theme directory or a bootstrap package;
Typora is not bundled in any profile.

An unlocked profile keeps a user-selected external style. If an older settings
file selects a built-in style that this platform package no longer contains,
the host falls back to the distribution's native style unless the user
installed a theme with that same id.

## Build-time source diffs

A profile may declare `diffs` as an ordered array. Each item names a unified
diff file under the profile directory and may restrict it to one or more
platform families:

```json
"diffs": [
  {
    "name": "macOS menu spacing",
    "platforms": ["macos"],
    "path": "patches/macos-menu.diff"
  },
  {
    "name": "Windows title bar",
    "platforms": ["windows"],
    "path": "patches/windows-titlebar.patch"
  }
]
```

`platforms` accepts `macos`, `windows` and `linux`; omitting it applies the
diff to every build. A diff applies when its platform list contains the
platform family derived from `NOTA_BUILD_PLATFORM` or the requested
`--target`. This keeps small platform differences in the distribution profile
instead of adding permanent branches to the upstream source. The files are
plain unified diffs that modify program source; they are not runtime plugins,
theme CSS, or binary patches.

Diffs are applied in array order to an isolated copy of the source tree before
frontend or Rust compilation. The working tree is never modified. Each patch
first passes `git apply --check`; any stale context or conflict stops the build
with the patch name and Git error. `--dry-run` performs the same profile
validation, source copy and patch checks without compiling. Build dependencies
are reused through `node_modules` and `CARGO_TARGET_DIR`, while the generated
patch result exists only under the system temporary directory for that build.

The release matrix builds every target with
`npm run build:dist -- official --target <target> --bundles <bundles>` instead
of invoking Tauri directly. macOS Intel/Apple Silicon, Windows x64/ARM64 and
Linux x64/ARM64 therefore run separate Distribution Builds, and each one
selects the diffs whose `platforms` match its own target. The preview macOS
package uses the same entry point.

`branding.primaryColor` is scoped to the distribution's default UI style. For
an official build it colors only the active platform style; for example, the
Windows color does not leak into Adwaita or macOS after the user switches. A
user-selected accent still takes precedence and remains global. If the
distribution locks its style, the brand color remains scoped to that one style.

## Frontend hardening

Hardening is opt-in per profile:

```json
"hardening": {
  "level": "standard"
}
```

The official profile uses `"none"`. Omitting the field also means `"none"`.

| Level | Behavior |
|---|---|
| `none` | Ordinary production minification, no Source Map and stripped Rust symbols |
| `standard` | First-party JavaScript identifier/string protection and Base64 string arrays; third-party chunks remain untouched |
| `strict` | Adds bounded control-flow flattening, split strings and limited dead-code injection |

Vite writes a manifest only for hardened builds. `tools/harden-frontend.mjs`
uses it to select chunks whose source belongs to `src/` or `windows/`, then
deletes the manifest. Dynamic imports are explicitly preserved. Debugger
protection, self-defending code and console disabling remain disabled because
they damage support, accessibility and crash diagnosis.

A measured `standard` build obfuscated 31 first-party chunks and increased
their uncompressed JavaScript by 69.3% (773 KB to 1.31 MB). Installer growth is
smaller because vendor chunks are untouched and package compression still
applies. `strict` may increase both package size and runtime cost further.
Each organization build writes `hardening-report.json` under its generated
distribution-build directory; this report is not shipped.

Measured on 2026-12-06, `strict` processed the same 31 chunks but grew their
uncompressed JavaScript from 773 KB to 2.31 MB (+198.8%). For the complete
`dist` tree, the increase was 1.54 MB (+13.5%); gzip-compressed JavaScript grew
by about 490 KB. This is not a negligible size change, so `strict` remains an
explicit choice rather than the default for every Distribution Profile.

With unchanged source, dependencies, Node/npm versions, obfuscator version,
options and seed, the frontend output is deterministic. Two strict builds with
the same seed produced identical SHA-256 hashes for all 196 `dist` files.
`javascript-obfuscator` is pinned to an exact version.

The hardening seed uses this precedence:

1. `NOTA_HARDENING_SEED`;
2. `hardening.seed` from the Distribution Profile;
3. the first 32 hex characters of
   `SHA-256(profile id + NUL + application version)`.

It is never generated from the clock or a random source. An explicit profile
seed therefore reproduces the same obfuscation until that seed is changed.

Linux DEB and RPM bundles are normalized after Tauri creates them. The
normalization step sorts Debian checksums, strips ELF symbols consistently,
fixes all payload mtimes to `SOURCE_DATE_EPOCH`, fixes the RPM build host and
compression settings, and repacks with the system packaging tools. The release
workflow derives `SOURCE_DATE_EPOCH` from the source commit timestamp. Local
Distribution Profile builds use the same commit timestamp by default. The
variables can be overridden explicitly:

```sh
SOURCE_DATE_EPOCH=1767225600
NOTA_BUILD_HOST=release-builder
NOTA_BUILD_PLATFORM=linux-x86_64
```

Two complete official DEB builds, performed from unchanged source with the
same environment, produced identical payload hashes after removing the
unstable checksum order and mtimes generated by Tauri. The normalized DEB
packages were then verified to be byte-identical.

Platform signing is intentionally excluded from artifact reproducibility:
signing must be applied to the final artifact, and timestamped signatures are
expected to differ. Reproducibility means that an unsigned build is
bit-for-bit identical when the source, dependencies and documented toolchain
inputs are identical.

Hardening is not a security boundary. The upstream source remains public.
Platform code signing, signed update manifests and organization-specific keys
remain the mechanisms that prove who published a build.

## Bootstrap

When `bootstrap.backup` is present, the embedded settings package is validated
and applied once before `Settings::load()` on the first profile launch. A
successful import writes a revisioned completion marker. Later launches and
updates preserve the user's current settings, themes, extension selections and
onboarding state; the embedded package is not re-applied. If either user
settings or the completion marker already exists, bootstrap is skipped.
Credentials and trusted signing keys must not be embedded in a public
organization build.

Embedded extension packages are installed through the normal package validation
path. They do not gain capabilities beyond their `plugin.toml` declaration.

Distribution profiles cannot provide trusted extension signers. Every install
starts with the user's local trust store only; a signer becomes trusted only
after the user explicitly confirms its fingerprint. This keeps publisher trust
out of installers and ordinary distribution packages.

Settings packages can also be imported manually from Settings -> General. The
file picker opens immediately, and inspection happens before writing.
Extension settings, plugin data and optional `.nota-plugin` packages are
selected independently during export. Imported installable packages still pass
through the normal manifest, API, signature and capability validation path.
Sensitive categories are unselected by default, selected files are staged, and
existing files are copied to a timestamped import backup before replacement.

## Onboarding and legal HTML

Onboarding supports an explicit local or remote source:

```json
"onboarding": {
  "mode": "before-default",
  "fallbackLocale": "en",
  "source": {
    "type": "local",
    "guide": {
      "en": "assets/onboarding-en.html"
    }
  }
}
```

```json
"onboarding": {
  "mode": "before-default",
  "fallbackLocale": "en",
  "source": {
    "type": "remote",
    "url": {
      "en": "https://example.edu/nota/onboarding-en.html"
    },
    "timeoutMs": 8000,
    "maxBytes": 524288
  }
}
```

Omitting `source` retains the legacy local-only `guide` form. Remote onboarding
uses HTTPS through the shared bounded download path and is sanitized by the
WebView before display. A network failure produces an explicit unavailable
state with retry and skip actions; it does not silently substitute local content.

The official profile uses `mode: "default"`, which does not open a guide at
startup. Only `before-default`, `after-default` and `replace-welcome` are
explicit first-launch modes. `disabled` never opens the guide automatically.
The compact guide remains available from About, alongside the separate
Usage Notice and Legal pages.

Local onboarding and notice files are static HTML. Scripts, forms, iframes,
event handlers, remote executable content, and permission-sensitive browser APIs
are rejected by the build validator and sanitized again by the WebView.

The upstream Nota license remains available even when a profile provides a
distribution-specific license.

## Updates

The update manifest and package prefix are compiled into the distribution.
Profiles without an update source do not fall back to the official release
channel. Package URLs must remain under the configured release prefix.

Official tag releases derive the updater channel from the version:
hyphen-free versions publish `stable`, while versions containing a prerelease
suffix publish `unstable`. Stable tags are marked as the repository's latest
release and are not flagged as prereleases.
