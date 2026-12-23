# 11 · How to Write a Plugin

> Last synced: 2026-11-14
>
> This document covers: where plugins go, the meaning of each manifest field, the contents of the **capability table**,
> when the ABI version changes, how the lifecycle works, where to look when loading fails,
> and **§1.6**: how to package your own plugin as `.nota-plugin`, what the signing policy is,
> and what "install / uninstall / disable" each mean on the user's side.
>
> The signature and failure behavior of every function in the usable `nota.*` are in **`docs/13-lua-api.md`** (that one is the reference manual,
> this one is the operations manual). Runtime design trade-offs (why Lua, where the sandbox boundary is drawn) are in **`docs/12`**.
>
> ⚠️ **The fastest way to get started is to read
> [`Nota-plugins/plugins/git`](https://github.com/Nota-MD/Nota-plugins/tree/main/plugins/git)** ——
> the runnable real examples directly; they are more accurate than the docs. `plugins/ai/` is the second one; it demonstrates one more thing:
> **how to write a plugin when the host half is not implemented yet**.

---

## 1. Where Plugins Go

### 1.1 Two Locations

| Location | Path | Who puts things here |
|---|---|---|
| **User plugin directory** | `$XDG_DATA_HOME/nota/plugins` (usually `~/.local/share/nota/plugins`) | Installed by the user. The function that computes this path is `paths::user_plugins_dir()` (`src-tauri/src/paths.rs:35-37`) |
| **Built-in plugin directory** | **Differs** between dev and packaged builds, see below | Since 2026-10-09 provided by **another repository** (`Nota-plugins`) |

⚠️⚠️ **2026-10-09: the source of built-in plugins moved to a separate repository**—`Nota-plugins`, placed
**side by side** with the main repository (in the workspace `Nota/` and `Nota-plugins/` sit next to each other). So **anywhere this document writes
`plugins/<id>/…`, it refers to a path in that repository**, not this one. The division of labor follows
the conventions of `Folio-plugin` / `Vellum-extensions`; `Nota-plugins/README.md` contains
that division-of-labor table.

The built-in directory is computed by `paths::builtin_plugins_dirs()` (`src-tauri/src/paths.rs`),
which returns a **list** (for same-named plugins, **the first one scanned wins**):

| When | What is returned |
|---|---|
| **debug build** (`cfg!(debug_assertions)`) | If **`$NOTA_PLUGINS_DIR` is set, only that is used** (explicit override); otherwise ① **sibling repository** `<主仓库>/../Nota-plugins/plugins` → ② old location `<主仓库>/plugins` (the copy bundled before the split, kept only so old checkouts still run) |
| **After packaging** | **By default there is no built-in plugin directory**. `tauri.conf.json` is currently `bundle.resources = {}`; release packages load `.nota-plugin` only from the user plugin directory |

⚠️ **Why debug builds scan those tiers**: `CARGO_MANIFEST_DIR` is
`src-tauri/`; one level up is the main repository, and one more level up is the workspace (`paths.rs`). The purpose is
**so that after editing Lua and saving, you don't need to recompile Rust**—plugins are scripts, read once and swapped.

⚠️ But **no recompile ≠ no restart**. Plugins are loaded only once in `setup()`
(`lib.rs`'s `PluginHost::discover`), so after editing Lua you must **restart the app** for it to take effect.
`docs/06` §3.5 records the same thing.

### 1.2 Scan Order and Deduplication

If **both locations exist, both are scanned** (`paths.rs:41-43`); the rule is:

```
用户目录 先扫  →  内置目录 后扫
```

the deduplication key is the **`id` in the manifest**, not the directory name—**first one wins**,
so "a user-installed plugin with the same name overrides the built-in one" is a natural result of this loop order; no extra check is needed
(`plugin/mod.rs::discover()`'s `seen` and `channels`; ⚠️ don't rely on line numbers—it moved once after `types.rs` was split on 2026-09-29).

⚠️ **Why deduplicate by `id` instead of directory name**: directory names are a filesystem matter and users can change them freely;
`id` is the name declared in the manifest and referenced between plugins. Deduplicating by directory name would produce
things like "renaming a folder creates an extra copy of the plugin" (`plugin/mod.rs:7-11`).

### 1.3 Directory Shape: Exactly One Level

`find_manifests()` recognizes **two shapes** (`plugin/manifest.rs:266-286`):

```
plugins/<目录>/
├── plugin.toml        # ✔ 形状一：<dir>/plugin.toml
└── main.lua
```

or:

```
plugins/<外层>/
└── <插件目录>/
    ├── plugin.toml    # ✔ 形状二：<dir>/<id>/plugin.toml
    └── main.lua
```

Both are recognized **to save one level of nesting during development**. ⚠️ Note that the shape-one check is **short-circuiting**:
if `<dir>/plugin.toml` exists, **only it is considered**; subdirectories are not scanned further
(`manifest.rs:269-272`). When the same directory contains both `plugin.toml` and plugin subdirectories,
the latter are silently ignored.

#### 1.3.1 Multiple Files: `require` ✅ (since 2026-09-27)

**A plugin no longer has just one `.lua`.** A plugin directory can contain any number of `.lua`; the entry script is obtained with
`require`:

```lua
-- plugins/我的插件/main.lua
local 曲线 = require("chart")          -- <插件目录>/chart.lua
local 色   = require("ui.palette")     -- <插件目录>/ui/palette.lua
local 表   = require("kit")            -- <插件目录>/kit/init.lua 也行
```

The `.` in the name is the directory separator (consistent with Lua convention); both forms are recognized: `<名>.lua` and
`<名>/init.lua`.

⚠️ **Module names must be ASCII** (`chart` and `ui.palette` are fine, `图表` is not)—the reason is the same as
for variable names (`docs/13` §0.6): Lua's `isalpha` does not recognize UTF-8 bytes. And the cost here
is greater than for variable names: **the error message itself becomes garbled**, and error messages are its only use.

⚠️ **Only searched within the plugin's own directory**, using exactly the same ruler as `nota.fs.*`
(`fs::resolve_in`: absolute paths rejected, `..` resolved away, symlink escapes rejected). The following all fail immediately with an error:
`require("/etc/passwd")`, `require("../别的插件/x")`, `require("a..b")`.
**Plugins cannot reference each other via `require`**—plugins are independent units; one plugin's directory
is not readable by another plugin.

⚠️ For the remaining differences from real `require`, and "why `package` is not installed back alongside it",
see `docs/12` §5.9. Two things are enough to remember here:

- **`.so` is never available** (plugins must not have C extensions; that is a way to bypass the entire sandbox);
- **circular require reports a human-readable message**, rather than blowing the stack.

**When to split files**: this repository has a hard line—no single source file may exceed 1000 lines
(`docs/08`). Before this, three of the four built-in plugins had grown to 997–999 lines, pressing against that line,
and one of them **could not take a single additional character**. Now they can be split by "one file per logical block".

⚠️ **Five lessons learned from the first real user** (writing statistics was split from one file into four on 2026-09-27:
`main.lua` 1000 → **938** lines, alongside `ticks.lua` 289 / `ledger.lua` 170 / `long.lua` 172;
⚠️ on 2026-10-04 it grew back, so **a fifth file was split off by the same criterion**: `main.lua` 1055 → **985**
+ `cards.lua` **141**; see the first item in this section and `docs/13` §14.4 for details):
⚠️ **Current count as of 2026-10-07**: `main.lua` **902** / `cards.lua` **155** (that day the idle screen was also laid out as a dial, adding a dozen-plus lines in each place)—the "how much it was split to" above is the number at the time of that split; line counts **should be measured fresh every time**.

- **Split off the part that "doesn't touch state" first**. Cross-file state (who changed it, when it was changed) in multi-file plugins
is the hardest class of problem to debug, and pure functions have nowhere to hide—what writing statistics split off was exactly "how to write scales and numbers"
(`spread` / `three_ticks` / `num_text` …), with not a single line of state moved. ⚠️ The same day it followed this rule
to split twice more (`days.txt`'s file format, the long-term ledger algorithm), and **neither encountered new problems**.
⚠️ **When splitting the fifth file (`cards.lua`) on 2026-10-04, this criterion met a "needs to read state" part for the first time**:
those functions need to read this round's word count, duration, and phase, while `require` is **one-way** (a submodule referencing
`main.lua` back would be a cycle). The solution is **an explicitly passed-in `ctx` table** (`main.lua::card_ctx()`),
rather than moving state into the submodule—⚠️ that table **may only be read**: if it were written to, it would become "state hidden
in parameters", which is exactly what this criterion is trying to avoid.
- ⚠️ **Module-level translations cannot wait for `nota`**: `nota` is not available until `on_load(nota)`, and modules are evaluated
at the moment of `require` (the top level of `main.lua`). So `T` in a submodule must first be
a "return as-is" stub, replaced later in `on_load` with `bind_text(T)`—**do not require `nota` at the top level of a submodule**.
- ⚠️ **After changes, the self-test scripts must be updated too**: the stub tests under `tools/` run against **real Lua `require`**
(not the host's sandboxed version), so you must add the plugin directory to `package.path` yourself, and note that
`package.loaded`'s cache is **cross-instance** (in the sandbox each plugin gets a fresh Lua, and the cache does not cross).
`docs/06` §5.29b notes this next to that run procedure.
- ⚠️ **Every split-out `.lua` is within the gate's scan surface** (this became simpler on 2026-10-09):
previously plugins were in the main repository, and those gates **scanned only `src` and `src-tauri/src`**, so newly split files
had to be **manually added to `tools/doc-sync-check.sh`'s `PAIRS`**—writing statistics **fell into this pit twice**
(an entire directory unregistered, and two split-out files unregistered); the lesson is "**add it at the 'split' step, don't come back to register everything later**".
✅ After moving to `Nota-plugins`, that repository's own gate (`tools/check.sh`) **scans by directory**
(`find plugins tools`), so "unregistered" **is structurally impossible to happen again**.
⚠️ But the lesson itself remains: **criteria should scan by directory, not by list**—a list will eventually miss something.
- ⚠️ **"Don't draw if there's no data" means "this part isn't done" to users** (changed twice in one day on 2026-10-07 for this):
on the writing statistics panel, "② small-text overview", "④ this round's record card", and "① the long-term heatmap" each originally had
a rule "if there's none, **don't send the whole block**"—logically all sound (saves a string concatenation, saves 182 cells), but **on a newly installed
machine, opening the panel shows "a whole lot of nothing"**; the user's exact words were "default watch face, huh" plus
"'long-term records' should also be shown by default". ⇒ What a **dial** should have (title, cells, that `0`) must first be
laid out there; data is **filled into the cells**, not "cells exist only when there is data".
⚠️ **Remember the cost too**: that block redraws once per second, even when empty (if it's truly too expensive, the correct approach is to have the frontend
cache that cell, not to swallow the block). ⚠️ There is a boundary on the other side too: **only when even "can it be drawn" is impossible should it not be sent**
(the long-term block still sends no block at all when `long.stats` cannot get a date—without a date axis there is no way to lay out cells).

### 1.4 ⚠️ Two Plugins Cannot Occupy the Same Event Channel

`id` in the manifest allows `.` (`nota.git` and `nota.ai` are written this way, reverse-domain style),
and `.` in event channel names is normalized to `-` (`manifest::channel_id()`, `manifest.rs:251-261`).
Thus the two **both valid** ids `nota.git` and `nota-git` occupy the same channel
`plugin:nota-git:…`。

and when events collide you can't tell who sent them, and it's the hardest-to-debug symptom of "one extra event sent",
so `discover()` **directly marks the later one as a load failure**, and explains in the error message
(`plugin/mod.rs:88-102`). A red-highlighted row appears in the plugin list, with the reason
"event channel `plugin:<归一化的 x>:…` is already occupied by `<另一个 id>`".
**Just change to a different id.**

### 1.5 Where Those Four Official Plugins Go (since 2026-10-09: separate repository)

⚠️⚠️ **The source is in the `Nota-plugins` repository** (sibling to the main repository; see the passage in §1.1). On the main repository
side, only "how the host reads them" remains, in three sentences:

| | |
|---|---|
| **Dev mode** | Nothing to do: debug builds automatically scan the sibling repository's `plugins/` (set `NOTA_PLUGINS_DIR` to point elsewhere) |
| **Packaged mode (current)** | `bundle.resources = {}`: **the installer bundles no plugins**. Users install `.nota-plugin` from "Settings → Extension Management"; the product still calls the four plugins "official plugins", not "built-in plugins" |
| **To bundle again** | Only then do you need to add a directory mapping in `bundle.resources`, and in the same batch update the README, installer acceptance, and plugin repository docs |

⚠️ **The currently empty `resources` is intentional**, not a missing config; directory mapping only needs handling if bundling is decided again.

The cross-repository contract is in the plugin repository's `compatibility.json`: host `api = "v2.8"`, and the official plugins' versions must match their respective
`plugin.toml`; `Nota-plugins/tools/check-compatibility.sh` and both repositories' CI check this.
The main repository's verification workflow checks out the sibling plugin repository and runs its `tools/check.sh`.

⚠️ **Don't confuse this with §1.6**: this section is about "how **built-in** plugins ship with Nota's installer"
(no packaging tool needed, no signing needed, and users can't uninstall them); §1.6 is about "how **third-party** plugins get installed onto
a user's machine from a file" (packaging required, signing optional, uninstallable once installed). Both paths lead to the same
`plugins/<id>/` shape.

### 1.6 ⭐ Install, Uninstall, Disable, and Package Signing (wired up 2026-09-25)

This section is the policy for the **plugin distribution** half. Four conventions up front:

1. **The host only unpacks; it does not score or sign.** The packaging half is in `tools/pack-plugin.py`, running on the **author's**
machine; the private key should never appear on a machine with Nota installed (`package.rs:13-14`).
2. **Signing only proves "it hasn't been modified", not "who provided it"**, so "verification passed" and "trustworthy" are two different things
(see "Three Outcomes" below).
3. **There is only one hard-reject path**: the package **has** a signature but it fails verification. Unsigned, or signed by an unknown signer, both install fine.
4. **Disable = real uninstall** (semantics changed 2026-09-25). This is the item in this section with the biggest impact on plugin authors,
and it has its own subsection.

#### 1.6.1 What the Package Looks Like

`.nota-plugin` is just a **zip** (with its own extension; the contents are not). Inside:

```
<根>/
├── plugin.toml            # ✔ 必须在**根**上，与 §1.3 是同一个文件名
├── main.lua               # 入口，文件名由清单的 entry 决定
├── …                      # 想带什么带什么（图标、模板、更多 lua）
└── nota-signature.toml    # 可选。签名块，见 1.6.4
```

| Limit | Value | Why |
|---|---|---|
| Total bytes after extraction | 32 MiB | ⚠️ **Zip bomb protection**: the host **extracts everything into memory first** before verifying the signature; without a limit, a 4 KiB package could OOM the process |
| Single file | 16 MiB | Same as above |
| Entry count | 2048 | Same as above (plus early exit for "this isn't a plugin package") |
| Single path length | 512 bytes | Overly long names are themselves an attack surface |

Rules for paths inside the package (`package.rs::路径合法吗`, **this is a security function**): backslashes are always treated as separators,
absolute paths and drive letters are not allowed, `.` / `..` / empty segments are not allowed. Violating packages are **rejected immediately**, with the reason stated.
⚠️ It validates only once, **at unpack time**; afterward the normalized string is used throughout, and it is not validated a second time when written to disk.

#### 1.6.2 What Is Signed: the **Payload Digest**, Not the Zip Bytes

This is exactly why "re-compress the package and the signature still holds". The algorithm has three steps, and **the two implementations must match exactly**
(`package.rs::包::摘要` and `tools/pack-plugin.py::摘要`):

1. Entries are **sorted by path** (entry order in a zip is the packaging tool's freedom and should not affect the signature);
2. Each entry counts as `路径 UTF-8 字节 + 0x00 + 内容 sha256 的 32 字节`;
3. Concatenate these and run sha256 once more to get 32 bytes.

⚠️ **The signature block itself does not participate in the digest**—if it did, it would become self-referential. So it is something "**attached to the package**"
rather than something "inside the package"; after installation it **will not** end up in the plugin directory
(`package.rs::包::从文件们` strips it off first).

⚠️ **How to ensure the two implementations do not drift**: the constants in `tools/pack-plugin.py` (`清单文件` /
`签名文件` / `包后缀` / those four limits) are **copied verbatim** from `package.rs`; change one side and forget the other,
and the symptom is "the package looks fine, but installation says the signature does not match." So changing the digest algorithm = **change all three places at once**
(`package.rs`, this file, `pack-plugin.py`).

#### 1.6.3 Author side: `tools/pack-plugin.py`

Requires `openssl` (OpenSSL 3 ships ed25519); no other dependencies are needed.

⚠️ **This script has been in the plugin repository since 2026-10-09** (`Nota-plugins/tools/pack-plugin.py`,
the same repository as the source code of those four plugins)—the commands below **are run from the root of the plugin repository**. The three signing
rules (who signs, what it protects against, what it adds) are unaffected.

```bash
# 1) 造一把签名钥匙（只做一次）。⚠️ 私钥自己收好，别提交进仓库。
python3 tools/pack-plugin.py --new-key ~/nota-签名钥匙.pem

# 2) 打包 + 签名
python3 tools/pack-plugin.py plugins/git --key ~/nota-签名钥匙.pem
#   → 输出 plugins/git-0.1.0.nota-plugin（默认 <id>-<版本>.nota-plugin，可用 -o 改）

# 3) 不签名也打得出来（自己装着试的时候够用，界面上会显示「未签名」）
python3 tools/pack-plugin.py plugins/git

# 4) 收到别人的包，先看看是谁签的、有没有被改过
python3 tools/pack-plugin.py --verify 别人给的.nota-plugin
```

The script **skips** files/directories starting with a dot (`.git`, `.DS_Store`), `__pycache__`,
`node_modules`, and symbolic links, and enforces the four limits above one by one—these criteria are the same set
as the ones used on the host's reading side. ⚠️ It **only reads** the manifest to obtain `id` / `version` for the output filename; it **does not modify** the manifest.

#### 1.6.4 Shape of the signature block (`nota-signature.toml`)

```toml
[signature]
algorithm  = "ed25519"                    # 只认这一个
key_id     = "f0ff3745c5e0d154"           # = sha256(公钥)[..8] 的十六进制，给人和给查表用
public_key = "…base64…"                   # 32 字节原始公钥（标准字母表，带 = 补位）
signature  = "…base64…"                   # 64 字节签名
signed_at  = "2026-09-25"                 # 只是给人看的，验签不看
```

⚠️ **`key_id` is computed, not an arbitrary name**: when verifying, the host **recomputes** it using the public key in the package
and compares (`package.rs:237-244`); if it does not match, it rejects. Otherwise, changing one field `key_id`
would allow impersonating the key the user has already trusted. Likewise, `plugins.toml` stores **the public key itself**
(base64) rather than a fingerprint—a fingerprint cannot be reversed, and the "Trust" button needs the public key.

#### 1.6.5 Three outcomes, and the "Trust" button

| Verification outcome | In the UI | Can it be installed? | How to become "verified" |
|---|---|---|---|
| `verified` | Self-installed · **Verified** | ✅ | —— |
| `unknown` | Self-installed · **Unknown signer** | ✅ (**this is intentional**) | The "Trust" button on the row → record the fingerprint into the trust store |
| `unsigned` | Self-installed · **Unsigned** | ✅ | Can only re-sign a package and install again |
| **Signed but verification fails** | Cannot install | ❌ **the only hard rejection** | —— |

**Why "unknown signer" is allowed to install**: rejecting it would mean "no new author can ever publish a plugin." What signing must prevent here
is **having been modified** (that is the hard rejection), not "not having said hello." Install it, mark it, then ask whether to trust it
—the moment the user has just selected the file is exactly when they know where this package came from.

**TOFU + explicit trust**: the trust store is `$XDG_CONFIG_HOME/nota/trusted-keys.toml`,
readable and editable by the user (deleting it = everything returns to "unknown signer"):

```toml
[keys.f0ff3745c5e0d154]
name       = "nota.git"        # 只是注释，验签不看它
public_key = "…base64…"
added_at   = "2026-09-25"      # ⚠️ 填的是 **UTC** 的今天，界面不显示它
```

⚠️ **There is no "globally trust any signature" option, and it should not be added** (`package.rs:452-453`):
that would downgrade signatures to a checksum, and a checksum stops no one with intent.

Nota does not ship trusted signers and distribution profiles cannot pre-trust
keys. The official signer and every other signer begin as unknown until the
user explicitly trusts the fingerprint. Trust can be forgotten from
Settings -> Extensions -> Trust management without uninstalling extensions;
affected packages immediately return to the "Unknown signer" state.

Once any extension has a recorded signer fingerprint, every later install of
that same extension ID must be signed by the same key. Unsigned replacements
and replacements signed by another key are rejected before the installed
directory is touched.

#### 1.6.6 What install / uninstall / disable each mean

| Action | Command line | What it does | Irreversible? |
|---|---|---|---|
| **Install** (or upgrade the same id) | `nota_plugin_install(path)` | Unpack → validate manifest → check event channel name collisions → **verify signature** → extract to temp directory → `rename` move to destination → record → load immediately | Upgrade overwrites the old version |
| **Uninstall** | `nota_plugin_uninstall(id)` | Only effective for plugins under the **user directory**; first `on_unload` (discard Lua state), then delete the plugin directory, then forget the record | ⚠️ **Yes**, the plugin directory is really gone |
| **Disable** | `nota_plugin_set_enabled(id,false)` | Record into `plugins.toml`, run `on_unload`, **discard the entire Lua state** | Comes back on re-enable |
| **Enable** | `nota_plugin_set_enabled(id,true)` | Record into `plugins.toml`, **reload from scratch** (`on_load` runs again) | —— |

A few details you must know:

- **The order during install is intentional**: all checks that can fail are completed **before** touching the disk. A failed installation
should not leave half a plugin directory; ⚠️ **installing the same id is an upgrade**—move the old one aside first (`.旧-<pid>`), put the new one
in place, finally delete the old one; if any step in between fails, move the old one back.
- **`plugin-settings/<id>.toml` is untouched** (the AI plugin's API key lives there): that is **the user's**
property, not part of the plugin. It is kept on uninstall and upgrade.
- **Built-in plugins cannot be uninstalled** (`removable == false`; the "Uninstall" button does not appear).
- ⚠️ **A disabled plugin does not create a new Lua state at startup** (`PluginEntry::disabled`),
so it "really does not exist"—this is exactly the requirement "delete the extension and that feature completely ceases to exist."

#### 1.6.7 ⚠️ Disable = real unload: `on_load` must be able to run a second time

Before 2026-09-25, disabling only meant "stop dispatching commands to it," and the Lua state was kept; now disabling
**runs `on_unload` and discards the state**, and re-enabling **loads from zero**. Requirements for plugin authors:

- **`on_load` must be idempotent**: it is called on "enable," **once per enable**, not "once in the lifetime of the application."
If in `on_load` you append to files, register something externally, or start a process in `os.execute`—
re-enabling will do it again. Either write it idempotently, or move side effects somewhere `on_unload` can clean up thoroughly.
- **`on_unload` is no longer just the one call at exit**: disable, uninstall, and window close all call it. The cleanup opportunities
it gets have increased, which is good—**things that should go in `on_unload` are now actually useful**
(previously "disable" bypassed it, and you could only wait for exit).
- ⚠️ **Command/panel/menu registration follows the Lua state**: after disabling, those registrations are gone, and the panel and
menu bar disappear together (the frontend **re-fetches** the manifest after enable/disable/install/uninstall, see `ui/usePlugins.ts`'s
"must re-fetch after install / uninstall / enable-disable").

⚠️ **Do not use "disable" as "pause"**: it now means "this feature is completely absent," not "take a break for a while."
Plugins that truly need "pause" semantics must implement it themselves (e.g., keep a toggle variable instead of relying on the host disabling them).

📌 **Since 2026-11-01 there is also a global master switch** ("Settings → General → Extensions"). When turned off, it runs
`on_unload` and discards the Lua state of all plugins, but **does not change the per-item enable/disable records
in `plugins.toml` written by plugin authors**; when the user turns it back on, plugins that were originally enabled each run `on_load` again. Therefore
the above requirements "`on_load` must be idempotent, `on_unload` must clean up thoroughly" also cover this kind of global restart.

#### 1.6.8 Two bookkeeping files

| File | Where | Who writes | What is inside |
|---|---|---|---|
| `plugins.toml` | `$XDG_CONFIG_HOME/nota/plugins.toml` | Host (install/uninstall/enable-disable/trust) | One entry per id: `enabled`, `signature`, `key_id`, `public_key` |
| `trusted-keys.toml` | Same directory | Host (user clicks "Trust") | Fingerprint → public key. **User-readable and user-editable** |

⚠️ **Deleting `plugins.toml` = factory reset**: in debug builds plugins are **enabled by default**
(`cfg!(debug_assertions)`); in release builds they are **disabled by default**—release builds do not even package built-in plugins,
so "a clean `plugins.toml`" means "nothing at all." This criterion is written in
`installed::没记过时开不开()`; before changing it, read the rationale above that section.

---

#### 1.6.9 ⭐ Export: pack an **already installed** plugin back into a package (added 2026-09-27)

User 2026-09-27: "There is no extension management panel at all. Make one. It should be able to **import, export, and uninstall** extensions."
**Import** ("Install from file…" in §1.6.6) and **uninstall** already existed; only **export** was missing
(`src-tauri/src/plugin/export.rs`, 323 lines).

**Two use cases**:

1. **Built-in plugins cannot be uninstalled** (`removable == false`; the "Uninstall" button does not appear)—if you want to copy one out
and modify it, or just want to see what an official plugin looks like, **export is the only way**;
2. A self-installed plugin has been modified and needs to be sent to someone else, or you want to keep a backup before uninstalling.

⚠️ **This is not the same as "packaging"**: the line "packages are read-only" in the `package.rs` file header governs **author-side
package creation** (`tools/pack-plugin.py`, which requires signing with a private key; the private key must never enter the host); this item does
**gather up the copy already lying on disk as-is**; not a single byte needs signing, and it should not sign on the author's behalf.

**⚠️ The package contains nothing of the user's**: the plugin's **settings** (`plugin-settings/<id>.toml`—the AI plugin's
API key lives there) and **data** (`plugin-data/<id>/`) **are not in the plugin directory in the first place**
(the three directories are separate, `paths.rs`), so they will not be packed in. ⚠️ **This is not achieved by an exclusion list
**—when changing this flow, do not lose this property: packing a key into a package meant to be sent to someone else
is the worst kind of "convenience."

**Signature: include it if it verifies, strip it if it does not** (the three tiers are the three values of `导出报告.signature`):

| Case | The `nota-signature.toml` in the package | When someone else installs |
|---|---|---|
| The payload is still the signed copy (the user has not modified it) | `kept` **included as-is** | As before, "Verified / Unknown signer"; the author's line of defense is not lost at all |
| The user has modified any byte | `dropped` **must be stripped** | With a mismatched signature, on someone else's machine it goes down the **hard rejection** path ("signed but verification fails")—the recipient **cannot install it**, and the error says "this package has been modified," which looks like the sender tampered with it |
| This plugin was never signed | `none` | An unsigned package that anyone can install, and the UI says so truthfully |

⚠️ **The host does not support "re-signing after modification"** (the private key is not on this machine; see the file header), so
"still signable after modification" **cannot be done**, and the host should not do it on the author's behalf. Corollary: **the message after export
must clearly state where the signature went** (`ui/usePlugins.ts::签名去向说明`); reporting only "export succeeded"
is unacceptable—only this message can tell the user about the `dropped` tier.

**Where in the UI**: the **Settings → Extension Management** page (the "Export…" in `ExtensionsPane.tsx`,
**also provided for built-in plugins**). The "Plugins" column on the right **does not handle export**: that column is "the first place to look
when something goes wrong"; the full versions of install / export / uninstall are on the settings page, and both sides use `usePlugins`'s
**same data and same set of actions** (`docs/04` §3.5).

## 2. `plugin.toml` Field-by-field description

The entire manifest is **one** `[plugin]` (the parsed structure is `ManifestFile { plugin: PluginMeta }`,
`manifest.rs:129-131`). If this section is missing, what you get is a TOML/serde message
`missing field \`plugin\``。

### 2.1 Field-by-field table

| Field | Required? | Default | Type | Validation rule | What happens if written wrong |
|---|---|---|---|---|---|
| `id` | **Required** | — | string | Non-empty; only **lowercase letters, digits, `.`, `-`, `_`** allowed | Empty → "id cannot be empty"; other characters → "id `X` may only use lowercase letters, digits, `.`, `-`, `_`" |
| `name` | **Required** | — | string | None | Missing → serde's `missing field \`name\`` (TOML parse error) |
| `api` | **Required** | — | string | `vMAJOR.MINOR`; same major and no newer minor than the host | mismatch → readable error, **rejected**. Legacy integer `2` is read as `v2.0`. See §4 |
| `langs` | Optional | `[]` (**empty = no negotiation**) | string array | Language tags (`zh-CN`, `en`…, via `lang.rs::规范`); **must contain `en`** | Missing `en` → "``langs`` does not contain `en` (currently `["zh-CN"]`)—English is the required fallback…", **refuse to load**. Once written, it participates in negotiation; see §2.4 |
| `version` | Optional | `"0.0.0"` | string | None | — |
| `entry` | Optional | `"main.lua"` | string | **Relative path within the plugin directory**: must not contain `..`, must not be an absolute path | Violation → "entry `X` must be a relative path within the plugin directory" |
| `description` | Optional | `""` | string | None | — (⚠️ **this field can be overridden in the language table**: reserved key `description`, §2.4 ②) |
| `authors` | Optional | `[]` | string array | None | — |
| `license` | Optional | `""` | string | None | — |
| `capabilities` | Optional | `[]` (**empty = purely declarative plugin**) | string array | Each item must be a literal from the §3 table | Unrecognized value → "unrecognized capability `X` (see the capability table in docs/11)", **refuse to load** (see below) |

Validation is implemented in `Manifest::from_meta()` (`manifest.rs:320`, through line 405)
and `Capability::parse()` (`manifest.rs:143`). The `langs` section follows immediately after id/entry
in `manifest.rs:374-388`; the `[devserver]` section has a separate `check_devserver()`
(`manifest.rs:419`), because its two offenses are **out-of-bounds** rather than "written wrong."
⚠️ The table above only covers the `[plugin]` section: **`[devserver]` and `[[settings]]` are two peer
top-level sections** (syntax and validation in §2.5 and `docs/12` respectively); a single `[plugin]` table does not contain their fields.
⚠️ **The two fields `name` / `description` are "overridable by the language table"** (reserved keys, §2.4 ②): the manifest contains the **primary language**, which is **English** (user decision 2026-09-27: "English is the primary language; Chinese is the translation pack")—so in `plugin.toml` these two lines are always written in English, and Chinese is moved into `lang/zh-CN.toml` (in the language table those two lines are called `name` / `description`). ⚠️ **Only these two fields** can be overridden this way: `id` is identity (event channels, command names, and the ledger all depend on it); not a single character may vary with language. ⚠️ There is also **no** requirement to change the Chinese in `T("…")` to English—the plugin's own text keys remain the original strings the author wrote (§2.4 ①).

### 2.2 ⚠️ Four easy pitfalls

**① Unknown capabilities are "refuse to load," not "ignore."**
`Capability::parse()` **returns `Err`** for unrecognized strings (`manifest.rs:143-160`),
and this is folded into `NotaError::Manifest` during manifest validation. The rationale is in the function comment:
**silently ignoring would become a silent downgrade where "the plugin author thinks the capability was granted but it was not"**—
that kind of bug is only discovered once the plugin runs and misbehaves in some specific feature.

**② Misspelled field names are "silently ignored," not reported.**
`PluginMeta` has **no** `#[serde(deny_unknown_fields)]`, so
a typo like `capabilites = [...]` (missing one `i`) **is silently dropped by serde**,
and the plugin becomes a plugin with **no capabilities at all**. The symptom is that at runtime `nota.fs` is `nil`
(`attempt to index a nil value`), rather than a load failure.
⚠️ This is the most expensive item to troubleshoot in this section: **successful loading does not mean the manifest was read correctly**.

**③ Duplicate capabilities are deduplicated, not reported.**
In `from_meta()`, `if !capabilities.contains(&cap)` is pushed only (`manifest.rs:369-371`),
so writing the same capability twice does not report an error and gives no indication.

**④ `langs` missing `en` is "refuse to load," but it does not check files under `lang/`.**
See §2.4—this one is easy to understand backwards.

### 2.3 Manifests of the four live samples

To see real syntax, read the files directly; here we point out only a few **intentional design choices**:

| Plugin | What is worth looking at in the manifest |
|---|---|
| `plugins/git/plugin.toml` | **The comment block at the top is the body of the discipline "request only the capabilities you use."** It specifically explains "why there is no `fs.write`": this plugin only lets git modify the working tree itself and does not write files directly—if someday we need "restore a version from git," add it then, **and when adding it, explain where it is used** |
| `plugins/ai/plugin.toml` | Requests `network.http` and `settings.own`, and **explicitly states in the comment that the host half is not implemented yet**. This is the approach of "wire up all interfaces first, leave implementation for later" |
| `plugins/slidev/plugin.toml` | **The only one with `[devserver]`**, and the most complete example of "a capability grants one command rather than a class of commands"; the top comment records the reason for this migration (user 2026-09-25: "put a few features that not everyone can use into extensions, and if the extension is deleted, that feature will completely cease to exist") |
| `plugins/stats/plugin.toml` | **The longest of the four (92 lines as of 2026-10-04)**, four capabilities, each followed by an inline comment saying "where it is used". ⚠️ It specifically explains **one easily misunderstood thing**: "counting typing speed" sounds like it needs to read the keyboard and needs system permissions, **but it does not**—what it counts is the document's own length (`nota.document.stats().words`, **Chinese character count + English word count**; ⚠️ before 2026-09-27 it read the `chars` code point count, and the user that day specifically said "if it is English, count words"), so it does not need any system permissions. It also notes the ownership of the `live = true` relationship (panel heartbeat, see §3.5), and that **the few buttons on the panel do not consume any capability** (`kind = "buttons"` + `nota.command.register`; capabilities only govern "whether it can touch the outside world", not "how many buttons the plugin draws on its own page"; buttons are grouped into five groups by state, ten lines in total, at most three per screen, see `ui.panel` in §3.2 and `docs/13` §14.4). ⚠️ Since 2026-09-27 it **persists to disk**, but only the "today" book (`data.own` + `days.txt`): **the account for one round still lives only in memory**—a round is "the movement that just happened", and it would be strange if it were still there after a restart. ⚠️ Since 2026-10-04 it is **the only one with `[[settings]]`** (the slider for the speed window, §2.5): that section is the fifth block of content beyond the four capabilities, and it is also why this version of the list got longer |

### 2.4 ⭐ `langs`: Language negotiation and text tables for the plugin UI (decided 2026-09-25)

> The code is in `lua/api/i18n.rs` (the `nota.i18n` table on the plugin side) and `src/lang.rs`
> (the sole authority on "what counts as a valid language"). The rules in this section are the same on both sides.

**What is required**: write a line `langs = ["zh-CN", "en"]` in the `[plugin]` table, then under the **plugin directory**
place `lang/<tag>.toml`, one per language. A plugin that does not write `langs` **does not participate in negotiation at all**,
and does not show that notice either—it is a plugin that "only speaks the one language hard-coded in it", and the host does not guess.

**① The key is the original text.** The translation table is **a flat table**, and the key is the original sentence the plugin author wrote:

```toml
# plugins/git/lang/zh-CN.toml
# ⚠️ 下面这两行是**保留键**（②），而且通常**不必写**——清单里那两栏本来就写英语；
#    只有要换一种英语说法时才写。
name        = "Git"                    # 保留键：这个语言下插件叫什么名字（改不了 id）
description = "查看改动、比对差异、提交。"  # 保留键：列表里那一行小字（同上）
"Refresh"   = "刷新"
"Commit"    = "提交"
```

⚠️ **Since 2026-09-28 the primary language is English**, so the original text of the four built-in plugins is written in English, and translations go into
`lang/zh-CN.toml` (exactly like the one above); `lang/en.toml` is no longer written (English is the original text,
and that table would just copy the words from `main.lua`).

On the Lua side, retrieve with:

```lua
local function T(s) return nota.i18n.text(s) or s end
nota.ui.notify(T("Committed"))
```

`text()` returns `nil` when it cannot find the key, so the `or s` fallback is **the standard way to write it**.
Corollary: the translation table **only needs the keys you want translated**, and does not need to correspond one-to-one with the original text;
the author's native-language table is almost empty. The benefit of this rule is that **there are no key names in the plugin code**,
so reading `main.lua` is equivalent to reading the whole text table.
⚠️ **② Two reserved keys: `name` and `description`** (`description` was added on 2026-09-27, implemented in `lua/api/i18n.rs`'s `语言包::名字` / `语言包::描述`). They are **not the plugin's own text**; they are two columns "recognized by the host" that respectively **override `name` / `description` in the manifest** (the tab title in the plugin column, and the small line of text in the plugin list). Three rules:

- **The primary language is English** (the user decided on 2026-09-27: "English is the primary language, Chinese is the translation pack")—those two lines in the manifest are always written in English, and **the Chinese is moved into `lang/zh-CN.toml`**;
- Therefore **the English table usually does not need to write these two entries** (it has the same values as the manifest); the ones that need writing are mostly the other languages' tables;
- ⚠️ **Only these two columns** can be overridden by the language table: `id` is identity, and not a single character of it may change with language; ⚠️ there is also **no** requirement to change the Chinese in `T("…")` to English—**the plugin's own text keys are still the original sentence the author wrote** (a Chinese plugin has Chinese original text), and "English is the primary language" applies to those two manifest lines and to "must include `en`", not to your own keys.

⚠️ **One class of exception: when the original text is not in `T("…")`** (added 2026-09-26). The sentence above,
"reading `main.lua` is equivalent to reading the whole text table", has a **known exception**: the preset name of `plugins/ai`
is written as `label = "润色"` and stored in a **module-level constant**, and is only
`T(PRESETS[id].label)` fetched on demand when drawing the panel / registering the menu. It **can only** be written this way—at module-level evaluation time `nota` is not yet available
(`T` is still a placeholder, see the `local function T` pattern above), and writing `T("润色")`
would mean storing the **untranslated** original text in the table. The cost is that `tools/i18n-check.sh`, just by looking at `T("…")`,
cannot recognize these keys and will judge them as **dead keys** where "this original sentence cannot be found in the code" and report FAIL,
so that gate **additionally recognizes one more form**: `label = "…"` literals in the plugin Lua also count as keys.
⚠️ **Do not bend this pattern into `T("…")` just to accommodate the gate**—that would break the plugin itself.
Conversely, if you want to use a different key name for the same thing, you must first add an entry in that gate, otherwise it will report FAIL at you.

⚠️ **Two families of tables, do not mix them up** (added 2026-09-27): the set above is about **the plugin's own** `lang/<tag>.toml`.
**The application's own** Chinese tables are in `src/i18n/zh*.ts` (**four files**: `zh.ts` aggregate + `zh-ui.ts` UI skeleton +
`zh-settings.ts` preferences + `zh-runtime.ts` hooks and errors; ⚠️ before the 2026-09-28 flip these were
the **English** tables `en*.ts`, and English was the translation at that time), and that is **the host's internal business**—
New host settings must add their English source key and matching `zh-settings.ts`
entry in the same change. The HTML tag completion setting follows this rule.
a plugin author **should not add a single key there**, and cannot access it either (`text()` only checks the table under your own directory).
⚠️ The way to tell them apart is simple: **the text to be translated is in `main.lua` → your table; in Tauri's `.rs` or
the frontend's `.tsx` → the host's table**. Both sides share the same set of language tags (`lang.rs::支持的语言`),
the same matching rule (`匹配`), and the same fallback language (`en`), so **the writing conventions look the same**.
The application table also contains runtime-only failures such as
`Could not check unsaved changes: {0}`; those belong in `zh-ui.ts` and never in a
plugin's own `lang/<tag>.toml`.
When a host-visible mode or command is removed, its host translation key must
be removed in the same change; the split-preview key was deleted with that mode
so `i18n-check` does not retain a dead entry. The expanded-window menu fallback
keys left `zh-settings.ts` together with that setting on 2026-12-12, and the
caret-blink choices gained a `Steady (no blinking)` host key. The print
contrast guidance in `zh-ui.ts` was revised on 2026-12-13 to explain that real
printing accepts a light-mode adaptive theme while PDF export may stay dark.
The macOS application-bundle update messages in `zh-ui.ts` cover the
Applications-folder move and missing-signing-key notices; these remain host UI
strings rather than plugin language-table keys.
The settings-interface-mode label and explanation were renamed in
`zh-settings.ts` on 2026-12-14 to state that the mode changes only Preferences
pages, never application chrome; plugin translations are unaffected.
but **where the files are and who maintains them** are completely different. ⚠️ The key counts of the host's tables do change (on 2026-10-04
`bash tools/i18n-check.sh` reported **1008 UI keys / 999 Chinese table entries**, and that difference of 9 is **intentionally left**
—`Markdown` / `LaTeX…` / `PDF…` are product names and format names, which should display as English original text in the Chinese UI,
see the "not an error, but a debt" that the gate itself prints; the 2026-09-27 run was 857 / 857, and 2026-09-26 was 732 / 732),
while the plugin's key count depends only on your own table.

**② `ok` only looks at the manifest, not at files.** `nota.i18n` gives you four members:

| Member | What it is |
|---|---|
| `app_lang` | The application's current startup language. It is normally `"zh-CN"` or `"en"`, but may be the validated id of an installed external interface pack. Plugin negotiation remains manifest-based: if the plugin does not declare that exact/primary language, it falls back to English source text |
| `lang` | The language given to you according to the negotiation result; **when `langs` is not declared, it is `nil`** |
| `ok` | Whether the application language is in `langs`. `false` → the host will attach "This plugin does not support your language" to the plugin entry |
| `text(s)` | Table lookup; returns `nil` when not found |

⚠️ **`ok` is "is this language in the manifest", not "is this file present under `lang/`".**
If `zh-CN` is declared but `lang/zh-CN.toml` is not placed, `ok` **is still `true`**—
a missing file only makes `text()` return `nil` all the way (falling back to the original text), and **will not** turn `ok` into `false`.
Reason: `ok` is the switch for "whether to tell the user this sentence", and "this plugin never did Chinese at all"
and "it did, but the file is corrupted" are two different things; the latter should be said in the log (printed only in debug mode),
and should not overstate things in the UI.

**③ Matching rule (`lang.rs::匹配`): exact first, then only match toward coarser.**
An application language of `zh-CN` can match the plugin's `zh`, **but not the other way around** (when the plugin declares `zh-CN`
and the application is `zh`, it does not match, and falls back to `en`). So **declaring finer than the application language is safe,
coarser is what carries risk**. A form like `zh_CN.UTF-8` is first normalized by `lang.rs::规范` into `zh-CN`.

**④ `en` is mandatory; if missing, the plugin is rejected.** It is not "automatically add a `en`"—if it were added, the plugin author
would never know they forgot the fallback language, and users would see a screen full of `nil` under some language.
**The fallback language is English** (decided by the user on 2026-09-25).

> ⚠️ **Do not confuse this fallback with the application's own fallback (separated on 2026-09-26).**
> `lang.rs` now has **two** fallback constants: `插件兜底` = `en` (this one in this section,
> **the requirement on plugin authors**) and `应用兜底` (**the application's own** landing point: when "follow the system" is set in settings
> but the system language cannot be recognized, or the user writes a language the application does not have, which language the UI lands on).
> Before the split, the two shared one `兜底 = "en"`, so Chinese users would see
> **an English shell paired with Chinese plugin text** (the "mixed Chinese and English UI" reported by the user on 2026-09-26).
> Therefore: **the fallback seen on the plugin side is always `en`** (everything in this section is correct, regardless of how `应用兜底` changes).
> ⚠️ But **the application UI side changed once on the same day**, and this is written here so that "when you see two `en`, do not think
> they are the same thing": `应用兜底` was first changed to `zh-CN` in the morning (at that time the English table only covered the plugin side,
> and landing on `en` would split the UI in half); in the afternoon, after the English table covered the whole UI, **it was flipped back to
> `en` according to the condition written in the constant's comment**. So today **both sides have the same value**, but they are two concepts and two constants—if `应用兜底`
> changes again someday, **it has nothing to do with your plugin**, and not a single point in this section will change.
> 📌 Added 2026-09-28: the frontend language was flipped entirely that day (**English became the original text**, and Chinese became the translation pack),
> `应用兜底` is still `en`, and **its precondition ("the English table is fully covered") no longer needs to be checked**—
> English is the original text, and completeness is guaranteed by construction. On your plugin side, **not a single word needs to change**.

> ⚠️⚠️ **When does this sentence actually appear (verified in a headless window on 2026-09-26; do not reason from intuition)**:
> A plugin **must** include `en`, and the application language currently has only two (`zh-CN` / `en`)—so **when the application language is
> `en`, the sentence "This plugin does not support your language" cannot appear**. But **the reverse is very easy to appear**:
> a plugin that declares only `langs = ["en"]` (**this is legal**, `en` is in it) meets an application language of
> `zh-CN`, and `ok` is `false`. Measured (temporary probe plugin, application language zh-CN): that line in the plugin column
> shows the English name `Language probe` + **"This plugin does not support your language"** + a small "English" tag,
> while the host's own text (`自装` / `禁用` / `卸载`) is still Chinese. ⚠️ **"An English-only plugin + a Chinese
> user" is exactly the main scenario this sentence is meant to serve**, not an edge case—`en` is mandatory, so "English-only"
> is the norm.
> ⚠️ What was originally written here was **"for that notice to actually appear, the application must first support a third language", and that was wrong**
> (it mistakenly inferred "it will not appear now" from "it will not appear when `en`"), and it was corrected on 2026-09-26.
> **The only thing that truly cannot be retrieved** is this sentence's own **English translation** (when the application language is `en` it does not appear at all),
> and it is kept for the day a third language comes in.

**⑤ Plugins never get a path.** `nota.i18n.text()` only accepts **keys**;
the full path of `lang/<tag>.toml` is assembled by the host using **the plugin's own directory**.
There is no opening for "the plugin specifies where to read files from"—this is the same discipline as `[devserver]`'s `entry`.

**⑥ Changing language requires a restart.** The application language is computed once in `lib.rs`; the plugin's tables are read in `on_load`.

The host UI also has a developer-only language overlay
(`general.language_dev_mode`). It snapshots the effective host locale into
`data_dir()/languages/dev/pack.toml` and lets a developer edit rendered host
text in place. It adds no plugin capability and does not change plugin language
negotiation: extension strings still use the table selected at load time until
the normal restart-based language switch occurs.
The UI can perceive it (the frontend follows `nota_app_lang`), but **the plugin half only takes effect after a restart**.
The frontend i18n store can also register a host-provided table without
switching locale; the language-pack developer editor uses this to display the
base external pack recorded by `dev` while leaving plugin negotiation unchanged.
Update-download proxy fields are host settings, not plugin settings; their
regex/literal syntax and translated help belong in `zh-settings.ts`, never in
a plugin's own language table.
This is the current state, not the design goal (see the debt section in `docs/07`).

### 2.5 ⭐ `[[settings]]`: Ask the host to draw a settings cell (decided 2026-10-04)

> **Writing statistics is the first user.** What the user asked for on 2026-10-04 was a slider: "count the
> number of keystrokes within a certain delta t. This delta t can be changed on the **extension's settings page**, defaulting to 5 seconds. It should be a slider,
> selectable from 1 second to 1 minute."—And so the host had, for the first time, the thing of "**drawing a settings cell on behalf of a plugin**".
>
> ⚠️ **2026-10-10: expanded from one kind of control to three (`range` / `text` / `toggle`).** The second user is
> the AI assistant, and the user's sentence was "**put API and other settings in a dedicated window**"—its five settings cells (endpoint URL, model name,
> key, readable limit, show-as-you-generate) used to be crammed at the very bottom of its own panel, and that day the whole block was moved to this page.
> Two of those five cells are not sliders: the URL and model are **text**, the key is **text + masked**, and the toggle is a **toggle**.

#### Shape

A top-level array, **at the same level** as `[devserver]` (not inside `[plugin]`):

```toml
[[settings]]
key     = "base_url"          # 必填。存进设置文件时用的键
kind    = "text"              # range / text / toggle / select
label   = "Endpoint URL"      # 必填。给人看的名字（**写英语**，见下）
help    = "An OpenAI-compatible URL …"   # 可选。名字下面那句小字
placeholder = "https://…"     # text：输入框里那句灰字（要翻译）
secret      = true            # text：画成密码框（只管显示，不改存储）
default_text = "gpt-4o-mini"  # text：用户还没填过时框里显示什么
multiline   = true            # text: render a multiline textarea

[[settings]]
key             = "persona_active"
kind            = "select"
label           = "AI persona"
options_command = "list_personas"
change_command  = "persona_selected"

[[settings]]
key        = "stream"
kind       = "toggle"
label      = "Show answers as they are written"
default_on = true             # toggle：不写就是关

[[settings]]
key     = "window_seconds"   # 必填。存进设置文件时用的键
kind    = "range"            # 可选，默认就是它
label   = "Speed window"     # 必填。给人看的名字（**写英语**，见下）
help    = "How many seconds …"  # 可选。名字下面那句小字
min     = 1                  # range 必填
max     = 60                 # range 必填
default = 5                  # range 必填
step    = 1                  # 可选，默认 1
unit    = "s"                # 可选，读数后面跟的那个单位
```

| Column | Required? | Default | Validation rule | What happens if written wrong |
|---|---|---|---|---|
| `key` | **Required** | — | Non-empty; only **ASCII letters, digits, `-`, `_`** are allowed (**no dots**, see below) | Empty → "key cannot be empty"; dot or weird character → "key `X` is invalid..."; **duplicate of the same one** → "two cells use the same key" |
| `kind` | Optional | `"range"` | `range` / `text` / `toggle` / `select` | Unknown values reject the manifest. |
| `label` | **Required** | — | Non-empty after trimming whitespace | Empty → "`[[settings]] X` has no label written" |
| `help` | Optional | `""` | None | — |
| `min` / `max` / `default` | **Only for `range`** | — | All three must be present, all finite numbers, `min < max`, and `default` falls within the interval | Missing one → "...min / max / default must all be given (a slider without a range or default cannot be drawn)"; out of range or reversed each has its own message. ⚠️ Written on another type → "is `text`, should not write `min / max / default / step` (that is for `range`)" |
| `step` | Optional (`range`) | `1` | Between `(0, max-min]` | Violation → "step (X) is invalid: must be between 0 and N" |
| `unit` | Optional (`range`) | `""` | None | — (⚠️ **not included in i18n**: `s` / `%` / `px` come out the same in both languages). ⚠️ Writing it on `text` / `toggle` **is an error**: those two types have no readout |
| `placeholder` | Optional (`text`) | `""` | None | — (⚠️ **needs translation**: it is a sentence, unlike the `unit` entry) |
| `secret` | Optional (`text`) | `false` | Boolean | —. ⚠️ **Display only** (`type = "password"`): that settings file is still plaintext |
| `default_text` | Optional (`text`) | `""` | None | — |
| `multiline` | Optional (`text`) | `false` | Boolean | Renders a multiline textarea. It is rejected on `range` and `toggle` settings. |
| `default_on` | Optional (`toggle`) | `false` | Boolean | — |
| `options_command` | Required (`select`) | — | Extension command returning `{ value, label }` items | Missing or invalid command returns no options. |
| `change_command` | Optional (`select`) | `""` | Extension command called after the selected value is saved | Receives `{ value = "..." }`. |

Validation is in `plugin/settings_decl.rs::check_settings()` (split out from `manifest.rs` on 2026-10-04,
for the reason see that file's header). **Six offenses, each of them "if it can be blocked at the door, do not leave it until runtime"** (same origin as
`check_devserver`)—if written wrong, it should be said on the spot, rather than waiting for the user to drag a slider that does not move.
⚠️ Item ④ (added 2026-10-10) is **type and field not matching**: writing `min = 1` on `toggle` is a very natural
kind of typo (copied from the cell above and forgot to delete it), and its consequence is that the field **silently does not take effect**.

#### ⚠️ Three hard rules

**① If you write `[[settings]]`, you **must** request `settings.own`.**
The **value** of the cell drawn by the host **is written to the plugin's own settings file** (`plugin-settings/<id>.toml`)—
letting the host write it from the side without requesting it is equivalent to opening a hole that bypasses the capability table. If missing, the plugin is **rejected** outright.
⚠️ **The reverse is not an error**: a plugin with only `settings.own` and no settings declared at all (like the AI one,
which draws its own settings UI in its panel) is **normal**; see the division-of-labor table below.

**② No dots are allowed in `key`.**
The rule is **word for word identical** to the `lua/api/settings.rs` entry: a dot makes TOML read
`a.b = 1` as a **nested table** `[a] b = 1`, while the settings file side reads it as "flat keys"—
the symptom is that this key **can never be read**, while the config file looks completely normal.

**③ `label` / `help` are written in English original text, and translations go into the plugin's own language table.**
Same rule as `name` / `description` (§2.4 ②): the host takes the original sentence from the manifest and looks it up in
`lang/<tag>.toml`, and **displays the original text if not found**. So for Chinese users to see Chinese,
you must add a line `"Speed window" = "速度窗口"` in that file—**the key is exactly this original sentence from the manifest**.

#### Where values are stored, who writes them, who reads them

| | Who draws the UI | Where the value is stored | Who writes it in |
|---|---|---|---|
| Has `[[settings]]` | **The host** (the `设置 → 插件设置` page) | Plugin settings file | User drags the slider / types in the text box / flips the toggle → the host's `nota_plugin_setting_set` |
| Only `settings.own` | The plugin itself (the set in its panel) | **The same file** | The plugin's `nota.settings.set` |

- File: `~/.config/nota/plugin-settings/<插件 id>.toml`, plain text, directory `0700` / file `0600`.
- The plugin **reads** this cell with: `nota.settings.get("window_seconds")` (see the two settings sections of `docs/13`).
- Using both at the same time **does not conflict**: the file is the same, and the keys are each their own.
- ⚠️ **The default value exists on both sides** (`default` in the manifest and that constant in the plugin): the manifest one is for the UI
to draw, and the plugin one is the fallback for "the file was manually corrupted". **The two must be consistent**—the symptom of inconsistency is
"the slider can be dragged to 60, while the plugin calculates with 20", and it is completely invisible in the UI.
- ⚠️ **The value may be manually changed**: the user can edit that file directly with an editor. When the host draws the slider, it will
**clamp the value into `[min,max]` and align it by `step`** (`SettingDecl::夹紧`), and the plugin side **must clamp it once more itself**
(it cannot assume the host has always run first; the full explanation of the same convention is in `lua/api/settings.rs`).

#### Where to touch when adding a new control type

⚠️ **Walked this path once on 2026-10-10** (`range` → added `text` / `toggle`); below are the six
places actually touched that time — **when adding a fourth type, follow this checklist and do not miss a single one**. An unrecognized `kind` is
an **error**, not a fallback.

1. `plugin/settings_decl.rs` — add the field in `SettingDecl`, add the criterion for that tier in `check_settings`
(**together with the rule that "other tiers must not write this field"**), and add one arm each to the two matches `求值` / `收值`;
2. `plugin/types.rs` — add the corresponding "shape sent to the frontend" in `PluginSetting`
(⚠️ the shape is **flat**; unused fields are filled with defaults: the type on both sides of IPC therefore need not be written as a union type);
3. `plugin/mod.rs::设置格` — fill in the new field (**how the value is read back** is right there, in `求值`);
4. `PluginSetting` in `src/bridge/types.ts` — the frontend must be able to recognize this `kind`;
5. `src/ui/settings/panes/PluginSettingsPane.tsx` — **dispatch by `kind`** to decide which control to draw
(it is currently a three-way `s.kind === …`, with a comment marking this spot);
6. The table in this section + the settings section in `docs/13`.

⚠️ The frontend **must not** contain special cases keyed on plugin id such as `if (p.id === "nota.stats")`: this page draws
**the shape declared by the manifest**, not the tables of a few specific plugins.

### 2.6 ⭐ `[update]`: Declaring a plugin update repository (decided 2026-10-18)

```toml
[update]
manifest = "https://github.com/Nota-MD/Nota-plugins/releases/latest/download/latest.json"
```

`manifest` must be HTTPS; `http://127.0.0.1` / `http://localhost` / `http://[::1]`
are only for local development. One repository can describe multiple plugins:

```json
{
  "schema": 1,
  "plugins": [
    {
      "id": "nota.ai",
      "version": "0.1.1",
      "file": "nota.ai-0.1.1.nota-plugin",
      "sha256": "64 位十六进制摘要",
      "url": "https://github.com/example/releases/download/v0.1.1/nota.ai-0.1.1.nota-plugin",
      "notes": "Release notes shown in the extension manager."
    }
  ]
}
```

the host looks up the entry by the current plugin **id**, and an update is shown only if the version is strictly greater than the installed version. After download, first verify
SHA-256, then go through the existing `.nota-plugin` signature verification, signer continuity check, and atomic replacement; after a successful install,
immediately reload the plugin. Settings files and plugin data are not deleted by updates.

⚠️ **Signer continuity**: when an installed plugin has recorded the original signer fingerprint, the new package must be signed and the fingerprint must match.
This is a principle borrowed from Chrome extension updates, but Nota does not copy Chrome's XML / Omaha / CRX3
protocols. We use a JSON manifest, SHA-256, and the existing Ed25519 package signature.

⚠️ Themes do not support this automatic update mechanism; `[update]` currently belongs only to plugin manifests.

---

## 3. ⭐ Capability table

> **This section is the "`docs/11` capability table" referenced in code comments.**
> When `Capability::parse()` reports an error, it says "unknown capability `X` (see the capability table in docs/11)"
> (`manifest.rs:159`) — that refers to here.

### 3.1 First, be clear: a capability governs only one thing

⚠️ **The granularity of a capability request is "whether a certain subtable / function is installed", not "whether it can be called".**
For a capability that was not requested, that subtable **does not exist at all** — it is not "exists but errors when called".
The design rationale is written in `lua/api/mod.rs:3-10`: do not install empty shells, because empty shells both prevent plugin authors from
discovering problems during development (they fail only after writing everything) and turn "permissions" into runtime checks rather than structural isolation.

### 3.2 What each capability value exposes

> 📌 **Scope**: this column describes **host API visibility** — "if you request it, which `nota.*` members you can call".
> It does **not** mean "the plugin has no other way to do things"; that is determined by how tightly Lua is locked down.
> Since 2026-09-22 the standard library has been tightened to only `coroutine`/`table`/`string`/`utf8`/`math`
> (`io`/`os`/`package`/`require`/`loadfile`/`dofile`/`debug` are all `nil`,
> see `docs/12` §5 and `docs/07` BUG-10), **so these two statements can now be read together:
> for a capability that was not requested, the plugin really has no other way to do it.**


| Literal in `capabilities` | Which members of `nota.*` it exposes | **Granting it = trusting the plugin to do these** |
|---|---|---|
| `document.read` | `nota.document.get_text()` / `.get_path()` / `.get_title()` / `.get_revision()` / `.is_dirty()` / **`.get_selection()`** (`lua/api/document.rs`) | Read the current document, path, title, revision, dirty flag and selected text. Host command and panel entry points flush the active document id and live editor text before invoking the plugin, so long as calls use the normal frontend entry points |
| `document.write` | `nota.document.set_text(text, expected_revision?)` / `.append_text(tail, expected_revision?)` / **`.insert_at_cursor(text)`** | `set_text` and `append_text` reject read-only mode, accept the legacy single argument and an optional expected revision, update the mirror, and emit `replace-all`; the frontend commits one undoable transaction. `insert_at_cursor` does not mutate the mirror and inserts at the live selection. A plugin still cannot obtain a Markdown cursor offset |
| `fs.read` | `nota.fs.read(path)` / `.exists(path)` / `.list(path)` (`lua/api/fs.rs`) | Read file and directory names **inside the fence**. ⚠️ The fence is adjudicated in `resolve_in()`: only relative paths are accepted, `..` is resolved before touching the filesystem, and symlink escapes are rejected. ⚠️ **Since 2026-10-10 the fence root is "workspace root → directory containing the active document"** (same as `nota.git`): it still works when only a document is open and no folder is open; it rejects only when **neither** exists (the document has never been saved to disk either) — see `docs/13` §6.1 for details |
| `fs.write` | `nota.fs.write(path, text)` / `.remove(path)` (`lua/api/fs.rs:74-98`) | **Create/overwrite/delete files within the workspace** (writes automatically create parent directories). ⚠️ This is **destructive**: `remove` deletes real files, with no recycle bin |
| `process.git` | `nota.git.run(argv)` / `.status()` / `.diff(staged)` / `.repo_root()` (`lua/api/git.rs:55-137`) | **Start the single subprocess `git`**, with the working directory locked inside the fence, and reject `-C` / `--git-dir` / `--work-tree` / `--namespace`. ⚠️ **Known boundary (not a vulnerability, but recorded)**: subcommands like `git config --global` that write user global config cannot be blocked — at the argument level they cannot be distinguished from legitimate `git config --get`. So this capability amounts to "**can do to this machine what git can do**", and plugins should be trusted at that scale when installed (`git.rs:25-27`). ⚠️ It is not a general-purpose subprocess; **read this paragraph before adding other processes** |
| `process.devserver` | `nota.devserver.probe/start/status/open_in_browser/log/stop` (`lua/api/devserver.rs`) | **Start the one command declared in the `[devserver]` section of the manifest** (`cmd` / `args` / `entry` / `probe_args` / `project_marker`…), and embed its `http://localhost:<port>` into the panel's `frame` block. ⚠️ Same criterion as `process.git`: what is allowed is **that one command**, not "arbitrary commands" — `nota.devserver.start` supplies only the document and optional `vars` for manifest-declared argv placeholders; it cannot supply a program name. ⚠️ `start` is **blocking** (up to 180 s), so never call it from `on_load`. ⚠️ `probe` has two modes: `probe{}` does not wait, while `probe{force=true}` waits up to 20 s. Panel `render` may only use the non-waiting mode (`docs/07` BUG-36). ⚠️ Host `state` has four values (`ready` / `missing` / `unknown` / `checking`); `checking` is not a conclusion. The plugin-level `notheme` state is derived from `need`. ⚠️ `probe{need="node_modules/@slidev/theme-default"}` asks whether that relative package is present in the document directory or any parent. `need_found` has three states: not asked (`nil`), found, or missing. ⚠️ A plugin has one managed dev-server session at a time. ⚠️ `process.devserver` without `[devserver]` is a manifest error (`manifest.rs:419`). |
| `system.exec` | `nota.process.run({ command, args, cwd, timeout_ms, stdin })` (`lua/api/process.rs`) | Run only `git`, `pandoc`, or `slidev`. The command is an exact whitelist match, arguments are bounded, stdout/stderr are capped, and the subprocess ends after a bounded timeout. `cwd` defaults to the workspace (or saved document directory) and must canonicalize inside that sandbox. On Windows the existing hidden-process launcher is used. |
| `ui.open_url` | `nota.ui.open_url(url)` (`lua/api/ui.rs:101-148`) | **Open the user's system browser to some address** — ⚠️ **this is the only opening through which a plugin can make the user leave Nota**, so the boundary is drawn at the **protocol**: **only `https://` is accepted**, all other schemes are rejected (`file:` / a custom scheme amounts to sending the user elsewhere). Its purpose is "go to the official site to read docs" — ⚠️ **`plugins/slidev` uses it to go to the installation guide** (`https://sli.dev/guide/`, appearing only in the button group of the two tiers where probing says "this machine cannot run it"), **not** "open the preview in a browser": that goes through `nota.devserver.open_in_browser` (for the difference between the two gates see `docs/13` §13.4). To speak inside Nota, still use `nota.ui.notify` |
| `network.http` | `nota.http.request(spec)` / `.get(url或表)` / `.post(url或表)` / **`.stream(spec, on_chunk)`** (`lua/api/http.rs`) | Send requests under the HTTP contract. HTTPS is allowed by this capability alone. Any plain `http://` URL is rejected unless `[plugin]` also declares `allowInsecureHttp = true`; that separate flag is shown in extension permissions. Request body: 1 MiB; response body: 2 MiB. The call blocks only the plugin worker. Streaming chunks are UTF-8 safe and are delivered through `nota.ui.stream` for live display. Store keys with `settings.own`. |
| **`ai.context.write`** | `nota.ai.add_format_context(text)` / `.clear_format_context()` | Register a piece of this plugin's documentation with Nota AI's **appended format context**. The AI plugin reads it on every request and puts it into the system message; the content may only supplement Markdown syntax or formatting conventions, and must not override identity, system rules, evidence priority, or the document modification protocol. Capped at 20,000 bytes per plugin and 80,000 bytes total; registrations are stably sorted by plugin id. ⚠️ This is an independent data channel and **grants no document, network, or settings permissions** |
| **`ai.context.read`** | `nota.ai.format_context()` | Read the appended format notes registered by all enabled plugins, returning `{ { plugin, text }, ... }`. ⚠️ Contains only appended notes and **never exposes the full system prompt, the current document, or plugin private settings**. This is the one AI plugins request; other extensions usually only need `ai.context.write` |
| `ui.notify` | `nota.ui.notify(msg, level)` (`lua/api/ui.rs:35-53`) | Pop up a notification bar in the UI. ⚠️ It can **impersonate the host's voice** when speaking to the user (the notification does not show that it came from a plugin), so do not use it for misleading copy. ⚠️ This is the **only one of the three that pushes an event** (`nota:notify`), so **calling it in `on_load`, before the frontend is up, silently drops the notification** (Tauri's `emit` silently succeeds for channels with no listener) |
| `ui.panel` | `nota.ui.register_panel(spec)` (`lua/api/ui.rs:75-227`) | Declare **one tab (one page)** in the **right sidebar**; `render` returns a list of content blocks that determine what it looks like (**panel DSL**, **fifteen** `kind`, see `docs/13` §8.5). ⚠️ The right sidebar **shows only one plugin's page at a time** (since 2026-09-24, per the user's requirement that "two extensions must not occupy it at the same time") — another plugin's page will not be shown at the same time, but it also **does not refresh**: it is pulled fresh when the user switches to it (`docs/04` §right sidebar). ⚠️ **What it pushes is not an event but state**: written into the `nota_panels` registry, pulled once after the frontend mounts (BUG-13, see §5.7). ⚠️ `render` **runs fresh on every pull** — it must contain "right now", not "at load time". ⚠️ Write `wide = true` to make this page fill the space (see `docs/13` §8.2); ⚠️ write `live = true` to make the host shout "time to re-pull" **every second** (this page's `render` runs once per second, see §3.5 below and `docs/12` §4.7a) |
| `ui.menu` | `nota.ui.register_menu(spec)` (`lua/api/ui.rs:115-149`) | **Add entries** to the menu; clicking invokes a command the plugin has registered. As above, **pulled via the registry**. ✅ **Wired into the menu bar since 2026-09-24**: merged into a single "Plugins" column, inserted before "About" (backlog item 42, rules in `docs/13` §8.3). ⚠️ `accelerator` goes through the same index and the same "first come, first served" as built-in menus, and **built-in keybindings always win**. ⚠️ Writing `prompt` means "ask once after clicking" (see the end of §3.5). ⚠️ It and the other three `ui.*` are **any one of them** sufficient to get the `nota.ui` table — but "the table exists" does not mean "those functions all exist", see §3.4 |
| `editor.input` | The plugin registers the `editor_input_profile` command and emits the `editor_input_profile` event | Declare that it provides an editor input adapter. Nota accepts only `kind = "vim"`, and the host's built-in Vim runtime consumes the profile and vimrc mappings; the adapter takes effect only while the plugin is loaded and enabled, and once disabled or uninstalled the keyboard is immediately returned to the editor. This capability grants no document or file permissions |
| `settings.own` | `nota.settings.get(k)` / `.set(k, v)` / `.all()` (`lua/api/settings.rs`) | **Read and write its own settings section** (without touching others'): one file per plugin, `~/.config/nota/plugin-settings/<id>.toml`, file 0600, directory 0700. ⚠️ **Plaintext, not encrypted** — for the reason see `docs/12` §"Why plugin settings are not encrypted". ⚠️ `set(k, nil)` means "delete this item". ⚠️ **Since 2026-10-04 this file has two writers**: besides the plugin itself, the **host** also writes to it — provided `[[settings]]` is declared in the manifest (§2.5); the slider the user drags in "Settings → Plugin Settings" goes through the host's command. This is also the origin of the hard rule "declaring `[[settings]]` requires requesting this capability"; both uses can coexist, with separate keys |
| **`data.own`** | **`nota.data.dir` / `.read(name)` / `.write(name, text)` / `.remove(name)`** (`lua/api/data.rs`, added 2026-09-27) | **Read and write the plugin's own data directory**: `~/.local/share/nota/plugin-data/<id>/`. ⚠️ It is a **third** thing; do not confuse it with the two above: `nota.fs` fences the **user's workspace** (entirely unusable when there is no workspace), and `nota.settings` stores only "text/number/boolean" three kinds, with no arrays. This one allows a **directory** plus a set of text files; the plugin defines its own format, and the host only guarantees "this is yours, others cannot touch it, and it survives restarts". ⚠️ **Three hard boundaries** (`data.rs` file header): names accept only ASCII letters and digits plus `.` `-` `_`, and **no subdirectories**; writes are **atomic** (write `.tmp` first, then rename); a single read or write is capped at **1 MiB** (a guard against mistakes, not against malice). ⚠️ Having it installed **still cannot touch** the user's documents — the two capabilities are two separate doors |
| `state` | `nota.storage.get/set/delete/clear` (`lua/api/storage.rs`) | Own a persistent JSON object at `plugin-data/<id>/storage.json`. Keys are short ASCII identifiers; values may be JSON scalars, arrays, or objects. Writes are atomic, mode 0600, and the complete JSON object is limited to 1 MiB. This is the newer structured API; `data.own` remains compatible for file-oriented plugins. |
| `mcp.client` | `nota.mcp.request/tools/call` (`lua/api/mcp.rs`) | Connect only to Streamable HTTP MCP endpoints on `localhost`, `127.0.0.1`, or `::1`. The host performs `initialize`, tracks `Mcp-Session-Id`, accepts JSON or SSE replies, and supports `tools/list` and `tools/call`. It is an outbound client only; Nota's removed public MCP server is not recreated. |

📌 The host subprocesses for `process.git` and `process.devserver` are both started on Windows by
`proc::background_command` with `CREATE_NO_WINDOW`; when a plugin calls Git or the dev server,
no extra `cmd` console window flashes up just because the host is a GUI program. This does not change the capability fence.

### 3.3 Things available even without requesting any capability

These are **always available** (`lua/api/mod.rs:38-84`), because they touch neither documents nor disk;
they are for the plugin to talk to itself and to the host (`nota.diff` is the fourth case: **pure functions**,
give them a piece of text and they give back a piece of text):

| Name | What it is |
|---|---|
| `nota.version` | Host version string (`env!("CARGO_PKG_VERSION")`, currently `"0.1.0"`) |
| `nota.api_version` | API version string, currently `"v2.8"` |
| `nota.i18n` | `{app_lang, lang, ok, text(s)}` — the plugin's own **copy table** (2026-09-25). ⭐ **No capability required**: the path is assembled by the host from the plugin's own directory, and the plugin supplies only the **key**. The key is "the original sentence the author wrote"; if not found, returns `nil` (standard usage `nota.i18n.text(s) or s`). The contract is §2.4, the code is in `lua/api/i18n.rs` |
| `nota.plugin_id` | The id this plugin declares in the manifest (**as-is**, e.g. `nota.git` — not normalized) |
| `nota.log.info/warn/error(msg)` | Print a line to the host stderr (⚠️ **not printed by default**; requires `NOTA_DEBUG=1`, see §6.3), prefixed with `[nota:<插件 id>]` + level |
| `nota.command.register(name, fn)` | Register a command for the host/frontend to call |
| `nota.event.emit(name, payload)` | Emit `plugin:<normalized-id>:<name>` to subscribed plugins through the event bus and to the frontend event channel |
| `nota.event.on(channel, callback)` / `nota.event.off(id)` | Subscribe to or unsubscribe from an exact `plugin:*` or `host:*` channel; at most 64 subscriptions per plugin |
| `nota.timer.after(ms, callback)` / `every(ms, callback)` / `cancel(id)` | Schedule delayed or repeating callbacks on the plugin worker. Delays are 10 ms through 24 hours, each plugin has at most 32 active timers, and every callback receives a fresh 10-million-instruction budget |
| `nota.diff.parse(回答)` / `nota.diff.apply(文档, hunks)` | Parsing and applying **change blocks** (2026-09-24). For the contract and examples see `docs/13` §11 — plugins that want to write "suggest changing the document to this" rely on it |
| `nota.time.now()` | **What time it is now** (2026-09-27). ⭐ **No capability required**: it returns a **calendar reading** (year, month, day, hour, minute, second, weekday, timezone offset, today's midnight), not "where the user is" — apart from "the user's timezone" itself, it exposes no environment information, and that offset exists precisely so the date **falls on the user's day** (a date written into a share image for people to see must not be UTC). ⭐ One call = **one instant** (all eleven fields are computed from the same moment, never crossing a second). See `docs/13` §16.1 |

### 3.4 ⚠️ Loading condition: existence of the table vs existence of members in the table

This is a two-layer decision, and **the two must not be conflated**:

**First layer — whether the sub-table is installed** (`lua/api/mod.rs:86-112`):

| Sub-table | Condition for installing it |
|---|---|
| `nota.document` | `document.read` **or** `document.write` |
| `nota.fs` | `fs.read` **or** `fs.write` |
| `nota.git` | `process.git` |
| `nota.ui` | `ui.notify` **or** `ui.panel` **or** `ui.menu` **or** `ui.open_url` (**all four** `ui.*` must be listed — see below) |
| `nota.devserver` | `process.devserver` (**and there must actually be a `[devserver]` section**, otherwise loading reports an error) |
| `nota.http` | `network.http` |
| `nota.process` | `system.exec` |
| `nota.ai` | `ai.context.read` **or** `ai.context.write`; members within the table are then installed separately by capability |
| `nota.settings` | `settings.own` |
| `nota.data` | `data.own` (added 2026-09-27, `lua/api/mod.rs`) ⭐ It **has no second layer**: this one table contains exactly four functions (`dir` / `read` / `write` / `remove`), and the four appear and disappear together — because they wrap **the same directory**, unlike `nota.ui` where each of the four capabilities governs a separate thing |
| `nota.storage` | `state` |
| `nota.mcp` | `mcp.client` |

**Second layer — which members are installed in the table**: `document.rs` / `fs.rs` / `ui.rs` each **decide again**,
installing only the functions that were requested (`ui.rs:62` decides `UiNotify`, `ui.rs:83` decides `UiPanel`,
`ui.rs:96` decides `UiMenu`, `ui.rs:109` decides `UiOpenUrl`).

⚠️ **The two layers multiply**, and if either layer misses one item, that capability is **dead**:

| Scenario | First layer (is the table there) | Second layer (are the members there) | Result |
|---|---|---|---|
| Only `ui.panel` requested | ✅ present | `register_panel` ✅ / `register_menu` ✗ | Table exists, but `register_menu` is `nil` |
| Only `ui.menu` requested | ✅ present | `register_menu` ✅ / `register_panel` ✗ | Table exists, but `register_panel` is `nil` |
| No `ui.*` requested at all | ❌ table is `nil` | — | `nota.ui` does not exist as a whole |

**The second-layer half is governed by the table in `docs/13` §8; the first-layer half belongs to this section.**

#### 📌 This one has bitten us before: the first layer once missed `ui.menu` (BUG-8, fixed)

That condition in `api/mod.rs` **used to** list only `ui.notify || ui.panel`, so
a plugin requesting **only** `ui.menu` could not even get `nota.ui`, and `register_menu` was naturally out of the question,
**making the `ui.menu` capability effectively useless**. Both built-in plugins request `ui.panel`
(`plugins/git/plugin.toml`, `plugins/ai/plugin.toml`), so it was never exposed.

**✅ Fixed on 2026-09-22**, and the fix was not "just add a `||`",
but **making the two layers share one source**: the first layer's criterion is generated from a capability list,
and the number of items in that list must also match the number of criteria in `ui.rs`.

```rust
const UI能力: [Capability; 4] = [Capability::UiNotify, Capability::UiPanel, Capability::UiMenu, Capability::UiOpenUrl];  // api/mod.rs:336-341
fn 装_ui吗(manifest: &Manifest) -> bool { UI能力.iter().any(|c| manifest.has(*c)) }                // api/mod.rs:344
```

⚠️ That array **had 3 items at the time and has 4 now** — when `ui.open_url` was added on 2026-09-25,
it was precisely the "test case iterates over this array" mechanism that forced them to be changed together: adding a criterion only to `ui.rs`
and forgetting to add it to the array makes the `ui_能力清单要和_ui_rs_对得上` test case go red.

`api/mod.rs:102-110` now keeps a comment specifically recording this, and its last sentence is the thing most worth noting in this section:
**"If there is a criterion inside, there must be one outside too — the two are in a multiplicative relationship; one cannot replace the other."**

**Therefore: requesting only `ui.menu` is enough to get `nota.ui` and `register_menu`; there is no need to "request one extra".**
BUG-8 in `docs/07` is this one (after the fix the status column will change to fixed, and the number is permanently retained).

The same batch also added 4 regression test cases (`lua::api::tests`, `cargo test` went from 32 to 36,
with the count recorded only in `docs/06`): **each `ui.*` capability can be installed on its own to produce `nota.ui`**,
**if no `ui.*` is requested, it is not installed** (install tables by capability, do not install empty shells),
**the number of criteria in `UI能力` matches that in `ui.rs`** (`include_str!("ui.rs")` counts
the occurrences of `manifest.has(Capability::Ui` — ⚠️ Rust has no reflection, so this cannot be derived,
so we settle for pinning down the "count", and both the comment and the assertion message state clearly that "this is a reminder, not a proof"),
and the names in `#[serde(rename)]` follow the same convention as `Capability::parse()`.

### 3.5 ⚠️ The two declarative paths: panels and menu items (**do not go through events**)

The seven sub-tables in the capability table are all "plugin calls host"; but a plugin must also be able to **tell the host what it has** —
that is where panels and menu items come from. They **do not go through `nota.event.emit`; they go through the registry**:

| Form | When it happens | How the host knows |
|---|---|---|
| `nota.command.register(name, fn)` | once in `on_load` | the host **pulls** by name |
| `nota.ui.register_panel({…, render = fn})` | once in `on_load` | after the frontend mounts, `nota_plugin_panels` **pulls**; the content is fetched fresh each time via `render` |
| `nota.ui.register_panel({…, live = true})` | once in `on_load` | same as above, **but the host's once-per-second heartbeat thread asks the frontend to re-pull `live` panels**. This remains separate from explicit `nota.timer` callbacks; plugin code can now schedule its own work, but live panels should still keep `render` cheap |
| `nota.ui.register_menu({…})` | once in `on_load` | after the frontend mounts, `nota_plugin_menus` **pulls**, composing the "Plugins" column |
| `nota.ui.refresh([id])` | **when it wants to call out** (the plugin itself knows the content changed) | push a `nota:panel-refresh` event, and the frontend re-pulls that panel upon receiving it. ⚠️ What it pushes is **the action "go re-pull"**, not the content itself — so it does not violate the rule above about "don't use push to send state". The symptom of omitting it is: the panel shows what it looked like at the last pull, and the user has to manually switch away and back |
| `nota.ui.review([id])` | **when it wants to expand/collapse** | expand an **already-registered panel** into the editing area (`nil` collapses it). ⚠️ **The panel is responsible for collapsing itself** (the user clicks "Done" → the plugin calls `nota.ui.review(nil)`): the host does not know what those buttons mean (`ui.rs:258-269`). See `docs/13` §8.6 |
| ⚠️⚠️ `nota.ui.stream(text)` | **while generating** (a dozen-plus times per second) | push a `nota:plugin-stream` event, **and the payload carries that text** (empty string = done). This temporary display slot is required because the busy plugin worker cannot answer another pull until the current command returns. The host keeps only the last 8000 characters; **on completion call `refresh()` once** |

⚠️ **The "states" above do not go through events** (the `stream` in the last row is **the only exception**,
and what it sends is not state but **a temporary display slot that is thrown away after one use** — for the reason see that row).
Registration happens **when the plugin loads**, and frontend subscription happens **after mounting**,
so using push will inevitably miss, and **it misses silently**: the UI displays normally, it is just forever empty.
The criterion in one sentence: **a design that needs "idempotence" or "replay" as a fallback usually means the state has been stored twice.**
(This repository really did write a version based on "logging + replay", and it was overturned when implemented — `docs/07` BUG-13; for the full argument see §5.7.)

⚠️ **No caching is allowed in `render`**: it must be computed fresh every time it is called (`docs/13` §8.2).
The symptom of storing a snapshot is "the panel shows something from a few minutes ago, and it looks correct".

⚠️ **Before writing `live = true`, think clearly about how heavy `render` is**: from that moment on it **runs once per second on the plugin's worker thread**.
What runs in `plugins/stats` is a few additions, subtractions, multiplications, and divisions (all in memory), so it does not matter;
if someday a subprocess or network request is to be added to `render`, look back at this line first.

### 3.6 Worker isolation, timers and host events

Each loaded extension runs in its own worker thread and request queue. Commands, panel renders, timers and event callbacks for one extension execute serially on that worker; a slow extension no longer holds the shared plugin-host lock or blocks other extensions. Registry reads use cached metadata and do not execute Lua.

`nota.event.on(channel, callback)` accepts channels beginning with `plugin:` or `host:`. The event bus validates the channel, routes only to exact subscribers, and removes all subscriptions when the worker exits. Host events currently published include `host:document-opened`, `host:document-activated`, `host:document-closed`, `host:workspace-changed`, `host:settings-changed` and `host:read-only-changed`.

Timers use `nota.timer.after(ms, callback)`, `nota.timer.every(ms, callback)` and `nota.timer.cancel(id)`. A timer callback runs on the same worker as commands and receives a fresh execution budget. Disabling, reloading or uninstalling a plugin discards its timers with its worker.

⚠️ **`command` in `register_menu` does not validate**, so writing an unregistered name will not report an error on the spot,
and only after clicking does one get `插件 {id} 没有注册命令 \`{name}\``. **Commands must be registered before registering menu items.**

**"Ask once before clicking" — `prompt`.** Both menu items and panel buttons can specify a `prompt`,
and upon clicking, a single-line input box pops up first, the answer is merged into `args`, and then the command runs:

```lua
nota.ui.register_menu({
  label = "提交…", command = "commit",
  prompt = {
    arg = "message",              -- 答案放进 args.message（**必填**，缺了整个 prompt 当没写）
    label = "提交信息",
    placeholder = "一句话说清这次改了什么",
    secret = false,               -- true → 输入框遮屏（`type=password`）
    hint = "……",                  -- 框下面那行小字
  },
})
```

**when two values need to be asked**, add `secondArg` / `secondLabel` / `secondPlaceholder`
(added 2026-09-26). ⚠️ **It only counts if both of the first two are provided**; providing only one is the same as providing none:

```lua
    prompt = {
      arg = "name",  label = "Git 身份",  placeholder = "名字，比如：张三",
      secondArg = "email",              -- 第二个答案放进 args.email
      secondLabel = "邮箱",             -- 这一行同时是"要不要问第二个"的开关
      secondPlaceholder = "you@example.com",
    },
```

**There are only two, never more**: three or more values should be the plugin's own settings page (`settings.own`),
not an ever-growing dialog box. If you really need to ask three at once, it means what should be changed is the interaction design.

⚠️ **If `arg` is missing, treat it as not written** — it is not an error, it just does not pop up a box (there is nowhere to store the answer).
⚠️ **If the user presses cancel ⇒ the command will not be called even once**, and commands should not assume "if it was called, the user agreed".
⚠️ `secret = true` **only masks the display in the input box and does not change how it is stored** — settings are plaintext (see `settings.own`).
⚠️ The fields of the two kinds of `prompt` are **exactly the same**, but normalization is done in two places (menu items in the host
`plugin/mod.rs::读提示`, panel buttons on the frontend `ui/panel-nodes.ts::提示`),
finally converge into the **same** dialog (`ui/plugin-prompt.ts`). For the complete field table, see `docs/13` §8.5.

#### 📌 Want to write a "dialog"-style panel: `message` / `diff` / `input` (2026-09-24)

Among the sixteen `kind` in `docs/13` §8.5, three were added **for "going back and forth with the user"**
(the AI plugin is the first user, but not the only one that can use them):

| `kind` | One sentence | When to use |
|---|---|---|
| `message` | One message in a question-and-answer exchange, `from = "user"` / `"ai"` | Use it when there is **a passage the user needs to read** (the model's answer, history). Do not substitute `text`: `message` preserves line breaks and also distinguishes who said it |
| `diff` | A block of additions/deletions comparison, `items = { { op = "del"/"add", text } … }` | Use it when the user needs to **take a look at "what is about to be changed" before deciding**. ⚠️ It **only draws**—it does not understand the `nota-diff` format, nor does it know what will happen when a button is clicked |
| `input` | Input box + send key, `{ arg, submit, … }` | Use it when the user needs to **enter a passage of text** (not a one-sentence parameter—for that use `prompt`). Sending = invoking the `submit` command with parameter `{ [arg] = 输入 }`, **no different from a button** |

⚠️ **`input` is not a "form in a panel"**: it carries only **one value** at a time and clears after sending
(in the component, `set草稿("")` is cleared **before** the result comes back, because that input will immediately become a message in the conversation
and the whole panel is redrawn on refetch). If you need to collect two values, draw two blocks; it does not accumulate.

**The complete path for "AI modifies the document"** (just copy the one in the AI plugin; `docs/13` §11 has all the formatting rules):

```lua
-- 1. 让"回答"里可能带一个 ```nota-diff 围栏块（这是你和模型之间的约定，
--    不是宿主强加的——宿主只提供解析和应用的函数）
local p = nota.diff.parse(answer)        -- { text = 正文, hunks = {...}, bad = 坏行数 }
-- 2. 把正文画成 message、把 hunks 画成 diff，然后**等用户点确认**
-- 3. 用户点的那条命令里才真写：
local new_text, why = nota.diff.apply(nota.document.get_text(), p.hunks)
if new_text then nota.document.set_text(new_text) end
```

⚠️ The local variable names above are **ASCII** (`new_text` / `why`); this is not a style issue:
**Lua identifiers must not contain non-ASCII characters** (`docs/13` §0.6 has the original error line).
Lua itself allows Chinese in `--` comments and `"…"` strings; new code comments in the Nota repository still follow the project convention of using concise English.

⚠️ **You should not `set_text` at the instant the answer is received.** That is the hardest product principle in this project
(**AI output must not land directly in the document**): models make mistakes, and "the document was quietly changed and the user only noticed after pressing
Ctrl+Z" is the worst kind of error.

---

## 4. API versions

### 4.1 Format and compatibility

```toml
api = "v2.8"
```

The host currently supports `v2.8`. A plugin is accepted only when:

1. its major version equals the host major version;
2. its minor version is not newer than the host minor version.

The first Nota release containing this host API is `0.19.3-beta`; extension
repositories must use that value as `compatibility.json.host.minimum`.

Minor releases are backward compatible and may add API members. Major releases
may rename members, change semantics or remove capabilities.

Legacy numeric manifests such as `api = 2` remain readable as `v2.0`.

### 4.2 Rejection

An incompatible manifest is rejected before installation or execution. A
copied directory remains visible as a failed extension so the user can identify
it, but no Lua state is created. Import, update and hot-reload paths all use the
same manifest validation.

Existing incompatible directories show a red error in Extension Management
without a popup. Actively importing an incompatible package opens a blocking
rejection dialog and does not write the package. A newer required API says
"Please check for a software update or contact the developer"; an older major
API says "Please contact the developer."

### 4.3 Bumping the version

| Change | Version change |
|---|---|
| Add a backward-compatible `nota.*` member | minor |
| Add a backward-compatible capability | minor |
| Rename an API member | major |
| Change member semantics | major |
| Remove a capability or change its permission boundary | major |

### 4.4 Don't confuse the three "versions"

| Name | Where | What it is |
|---|---|---|
| `api` field / `nota.api_version` | In the manifest / Lua side | **API version**, currently `"v2.8"` |
| `nota.version` | Lua side | **Host application version** (`0.1.0`, from `Cargo.toml`'s `package.version`) |
| `version` field / `PluginInfo.version` | In the manifest / frontend | **The plugin's own version**. The comment on `plugin.toml:12` explicitly states: **does not represent the ABI** |

⚠️ So a plugin writing `version = "9.9.9"` while `api = "v2.8"` is **perfectly legal**.

---

## 5. Lifecycle

### 5.1 Shape of the entry script

The entry script (`entry` in the manifest, default `main.lua`) **is written as a module and finally `return` a table**:

```lua
local M = {}

function M.on_load(nota)
  nota.command.register("git.status", function() ... end)
end

function M.on_unload()
  -- 可选；不写就是没活要干
end

return M
```

(This shape is copied from the module comment in `lua/mod.rs:26-42`.)

### 5.2 Two callbacks

| Callback | Required? | Signature | When it is called | What happens if it throws |
|---|---|---|---|---|
| `on_load` | **Optional** | `on_load(nota)` | **Once per load**: startup, after installation, and **every time it is "enabled"**. It is called only if `on_load` in the module table is a function. ⚠️ **Must be idempotent**, see §1.6.7 | ⚠️ **The entire plugin is judged as failed to load** (`state = failed`), marked red in the UI. See §5.4 |
| `on_unload` | **Optional** | `on_unload()` (no arguments) | **Once per unload**: window `Destroyed` (`lib.rs:95-104`'s `on_window_event` → `unload_all()`), **"disable"**, **"uninstall"** | ⚠️ **Only log, never throw**: prints `[nota] 插件 {id} 的 on_unload 出错：{e}` to stderr, so the unload process is not blocked by one plugin's failure (`lua/mod.rs:346-350`) |

`on_load` receives the `nota` table **as a parameter** (`lua/mod.rs:306-322`),
so you can write `function M.on_load(nota)` without relying on globals at all—**this style is recommended**.

### 5.3 How the host stores your module table

The module table is stuffed into Lua's **named registry value** `nota_module` (`lua/mod.rs:313-315`),
and the command table is stuffed into `nota_commands` (`lua/api/mod.rs:137`).

⚠️ **Why use the registry instead of globals**: a plugin **can legally overwrite the global `nota`**
(`lua/mod.rs:312-313`). If you store the host's own things in globals, that name belongs to the plugin.

### 5.4 ⚠️ `on_load` throwing = the entire plugin fails to load

This is the point where plugin authors most easily get burned. **If anything done in `on_load` throws, what the user sees is
"this plugin is broken"**—even if the real reason is just "the user hasn't opened a folder yet".

Example (`docs/07` BUG-2): the Git plugin refreshes status once at the end of `on_load`, and
`nota.git.status()` at the time threw directly on "no working directory"—so **"the user hasn't opened a folder yet"
was displayed as "this plugin failed to load"**, with a glaring red line in the sidebar, even though there was nothing wrong with the plugin itself.

The fix has two sides, **both sides need to know**:

1. **The host side** has already folded "environment not available" into a `code != 0` result table
(`lua/api/git.rs:29-41`'s "the two kinds of failure must be separated"), and the plugin can handle it normally;
2. **The plugin side** wraps another layer of `pcall` (`plugins/git/main.lua:184-192`)—
the comment states that this is **deliberate**, not defensive-programming superstition:
"any kind of environment failure newly added by the host in the future" will no longer turn into a misjudgment.

```lua
-- plugins/git/main.lua:189-192
local ok, err = pcall(refresh, nota, true)
if not ok then
  nota.log.warn("首次刷新改动失败：" .. tostring(err))
end
```

### 5.5 A load failure does not take down the host

`LuaPlugin::load()` **does not return `Err`**, but returns a `state = Failed(原因)` instance
(`lua/mod.rs:193-215`). The reason is very practical (`plugin/mod.rs`'s file header): plugins are third-party code installed by the users themselves,
and letting a miswritten Lua script turn into "the app won't open" means the user **can't even get to the UI to disable it**.

By the same reasoning: the entire `Load`/`on_load` process runs in the plugin's **own** Lua state,
so one plugin crashing cannot affect other plugins, nor the host.

### 5.6 ✅ Two former inconsistencies (settled on 2026-09-25)

These two were originally "just know about them, no need to work around them" status quo; now neither holds, and they are kept so that
plugin authors who wrote according to the old docs know **the behavior has changed**:

| Original phenomenon | What it is like now |
|---|---|
| `PluginState::Disabled` was never constructed (dead variant) | ✅ It really is constructed now: a disabled plugin is represented by `LuaPlugin::disabled(manifest)`, **with no Lua state** (`lua/mod.rs`) |
| **Disabling is not the same as unloading**, and re-enabling **does not** rerun `on_load` | ✅ The opposite: **disable = real unload**, and re-enabling **does** rerun `on_load`. ⚠️ Therefore `on_load` must be idempotent (§1.6.7) |

⚠️ Remember in one sentence: **after being disabled, that plugin is "not present"**, not "present but idle". The panels, menu items,
and commands it declared all disappear together. If you want "pause" semantics, the plugin must implement it itself.

### 5.7 ⭐ Declarations are state → pull; occurrences are events → push

**This is something you must know before writing `nota.ui.*`**, and also the thing plugin authors most easily overlook.

When calling `register_panel` / `register_menu` in `on_load`, that moment is **during plugin load**
(the `setup()` stage)—and the WebView hasn't even registered `listen()` yet. If the host pushes it to the
frontend as an event, **it will be silently dropped**: Tauri's `emit` **returns success** for channels with no listener,
leaving no trace in the logs. The symptom is "the panel is sometimes there and sometimes not", depending on the order of load duration and startup flow.

| Category | Example | Which path | Why |
|---|---|---|---|
| **Declaration (state)** | `register_panel` / `register_menu` / `command.register` | **registry, host pulls** | State is "what exists now"; asking once gets the full set; pushing would also require solving "what about the ones before the frontend came up" |
| **Occurrence (event)** | `notify` / the plugin's own `plugin:<id>:<name>` | **Push** (`emit`) | An event is "something happened at this moment"; accumulating it is meaningless, and replaying it would duplicate |

**One-sentence criterion**: **A design that needs "idempotence" or "replay" as a fallback usually means the state has been stored twice.**
(There is an example of this: this repo really did write a version of the design as "bookkeeping + replay", wrote it into two places in the docs, and it was overturned during implementation,
see `docs/07` BUG-13.)

Practical impact:

- ✅ Panels/menus **only need to be registered once**; you don't need to care when the frontend comes up, nor do you need to
`emit` them yourself in `on_load`;
- ⚠️ But **the same `id` should not be registered repeatedly within the same plugin**—`register_panel` will **error on the spot**
(not silently overwrite). It is most likely a copy-paste miss; silent overwriting would make people spend a long time
troubleshooting "clicking it runs another function";
- ⚠️ `notify` is **pushed**. **Calling it in `on_load` will lose that notification**—
to report things like "plugin loaded", use `nota.log.info`, not `notify`.

---

## 6. How to debug a plugin

### 6.1 ⚠️ A load failure has **two completely different display surfaces**

**This is the most important point in this section.** It is also "the plugin didn't come up", but where you look is different:

| Where the failure occurs | In the UI | In the terminal | Is the plugin in the list |
|---|---|---|---|
| **Manifest unreadable** (TOML syntax error, missing `name`, invalid `id`, `api` mismatch, unknown capability, `entry` escape) | **Nothing is displayed** | `[nota] 插件清单读不了：{原因}` (`plugin/mod.rs`'s `discover()`) | ❌ **Not present**—even `id` may not have been parsed out |
| **Manifest OK, but load failed** (entry script does not exist, Lua syntax error, `on_load` throws, event channel name collision) | Sidebar "Plugins" page **one line, marked red**, with a block of original error text below | Possibly no output at all (except what the plugin itself prints via `nota.log.*`) | ✅ Present, `state = "failed"` |

**So: it's not in the plugin list → check that log line in the terminal; it's in the list but marked red → look at that block of original error text.**

⚠️⚠️ **Starting 2026-09-25, the "in the terminal" column requires `NOTA_DEBUG=1` first**: all of the host's
stderr output (including the plugin's `nota.log.*`) is behind the debug gate, and by default not a single line is printed
(`docs/06` §3.1). **When that variable is not set, "nothing in the terminal" is normal**,
and does not mean the plugin is fine—this is the place in this section most likely to waste half an hour.

### 6.2 Where to look in the UI

**Right-side plugin bar** (`src/ui/PluginDock.tsx`'s `PluginDock`);
⚠️ Before 2026-09-22 it was on the third page of the left sidebar; now the whole bar has moved to the right,
and `Sidebar.tsx` no longer has `PluginList`. Each row renders what `api.plugin.list()` returns:
`PluginInfo` (`plugin/types.rs` — split out from `plugin/mod.rs` on 2026-09-29; the old path `plugin::PluginInfo` is converted out via `pub use` and unchanged):

| Field | Displayed as |
|---|---|
| `name` / `version` | Plugin name and version |
| `id` | A line of small text—**this number is the most useful to report when an error occurs** |
| `description` | Description |
| **`error`** | Has a value only when `state == "failed"`, rendered as the `.plugin-error` block |
| `state` | `"loaded"` / `"failed"` / `"disabled"`, and also determines the class of `<li>` (`plugin-loaded` / `plugin-failed` / `plugin-disabled`) |
| `capabilities` | The **raw string** obtained from the manifest (not the parsed enum) |
| `origin` | `builtin` (shipped with the installer/repository) or `user` (installed by the user from a file). Rendered as "built-in / self-installed"; the criterion is the **directory location**, see §1.6.6 |
| `signature` / `key_id` | The signature verification result and signer fingerprint at install time (`None` = this was never recorded, e.g. built-in plugins). Rendered as "verified / unknown signer / unsigned" |
| `removable` | `origin == "user"`. **Determines whether the "Uninstall" button appears** |

The buttons on that row (`ui/usePlugins.ts::插件动作`):

| Button | When it appears | What it does |
|---|---|---|
| **Disable / Enable** | Always (shows "Enable" when `state == "disabled"`) | `nota_plugin_set_enabled`. ⚠️ **A real unload/load**, there will be a brief delay |
| **Uninstall** | Only when `removable` | `nota_plugin_uninstall`, **irreversible**, pops the host's own confirmation dialog (the text explicitly says "settings files are kept") |
| **Trust** | Only when `signature == "unknown"` | `nota_plugin_trust`, records the signer fingerprint into the trust store, then becomes "verified" |
| **Install from file…** | Next to that column's title | Pops a file dialog to select `.nota-plugin` / `.zip`; after installation, if the signer is unknown, it will **immediately** ask whether to trust it |
⚠️ **Export is not in this table**: it only exists on the **Settings → Extension Management** page (the "Export…" of `ExtensionsPane.tsx`). ⚠️ This column **only covers the four "state-changing" actions**: install / uninstall / disable / trust, whereas export **changes no state** (so it shows no confirmation dialog); for the complete three items see §1.6.9.
⚠️ **In the UI this section is always called "Extension"** (user 2026-09-27: "unify this feature as extension") — so the buttons and prompts say "extension" and "extension package"; `plugin` remains only in **code and documentation** (English is the primary language, Chinese is the translation pack), and the copy shared by both sides is in `ui/pluginText.ts`.

⚠️ This column **is the "Plugins" page** (since 2026-09-24 the right sidebar is tabbed, `docs/04` §right sidebar).
Panels declared by `register_panel` **each occupy their own tab** (`location == "right"`'s),
while panels with **no place to land** (`location` wrote some other value — before 2026-09-22 the default was
`"sidebar"`, so old plugins fall into this group, see `docs/07` BUG-14) are listed **inside this page**,
plus the plugin list from the table above.
**The "no place to land" group is intentional**: better to surface "a declared panel that nobody wants"
than to silently drop it — that is exactly how BUG-14 was reported on the spot by the new code.
### 6.3 Logging: `nota.log.*`

```lua
nota.log.info("开始刷新")
nota.log.warn("首次刷新改动失败：" .. tostring(err))
nota.log.error("...")
```

Written to the host's **stderr**, with the prefix `[nota:<插件 id>]` (`lua/api/mod.rs:52-62`).
When multiple plugins flush output at the same time, this prefix distinguishes who is who.

⚠️⚠️ **By default not a single line is printed** (since 2026-09-25): this family and the host's own logs go through the **same
debug gate** (`src-tauri/src/log.rs`), **only visible when started with `NOTA_DEBUG=1`**
(`docs/06` §3.1). Two corollaries:

- **Don't use `nota.log.*` as a user-facing prompt** — it has always only gone to stderr (invisible to users),
and now by default it doesn't even reach the developer's terminal. To talk to the user, use `nota.ui.notify` (§7).
- **Don't assume "no output = this line didn't run"**: first check whether the gate is open.
The lesson in §6.4 about "using fallback logging to make failures visible" presupposes **debugging with the gate open**.

⚠️ **Only one argument** (any Lua value; the host renders it as text).
The second argument of `nota.log.info("a", "b")` will not be printed.

### 6.4 ⚠️ The most valuable lesson: `pcall` fallback logging

`docs/07` §2 records a separate paragraph under BUG-3, **directly relevant to writing plugins**:

> BUG-3 (a plugin id with dots makes every `emit` throw) is the "**loads successfully, silently fails**" kind —
> everything looks normal in the plugin list, and the error only appears **the first time an event is emitted**.
> How it was caught: after BUG-2 was fixed, `pcall` + `nota.log.warn` fallbacks were added,
> **and it was that fallback log that printed the error** — without it, BUG-3 would have kept lurking.

**Practice**: wrap any call in `on_load` that "may fail due to the environment" in a layer of `pcall` +
`nota.log.warn`. This is not defensive programming, but **making failures visible**.

### 6.5 Three possibilities when a command won't work

| Symptom | Check this first |
|---|---|
| `插件 X 没有注册命令 \`Y\`` | 命令名拼错了，或者 `nota.command.register` 那一行没跑到（比如 `on_load` threw before it) |
| `插件 X 重复注册命令 \`Y\`` | **同名覆盖是刻意报错的**（`lua/api/mod.rs:148-152`): most likely a copy-paste edit was missed. Silent overwriting makes people spend a long time debugging "clicking it runs a different function" |
| `插件 X 已被禁用` / `插件 X 加载失败，无法执行命令：…` | Backend state is wrong; go to the "Plugins" page in the sidebar and look at that row |

### 6.6 How far you can test without opening a window

See the four-tier table in step 4 of `docs/08` §6 (manifest unit test / run the entry point with the Lua interpreter / view the sidebar with Xvfb /
`xdotool` click the menu). **The easiest tier is to look at that number in the startup log**:
`[nota] 载入 N 个插件` — if N didn't increase, nothing was scanned.
⚠️ That line is also behind the debug gate, **only printed when started with `NOTA_DEBUG=1`** (`docs/06` §3.1).

### 6.7 ⚠️ Errors thrown from host APIs **carry a huge stack trace**; you must trim it yourself

This was found during a visual inspection on 2026-09-24 (`docs/07` BUG-20), **any plugin that displays errors
to people will encounter it**:

The `Err` returned by those Rust callbacks in the host is wrapped by mlua into `CallbackError`, and at the end
**appends an entire `stack traceback:`** (`mlua-0.12.1/src/util/error.rs::callback_error`).
So what `pcall(nota.http.post, ...)` catches is not the single sentence "cannot connect to the server",
but a large chunk from the host all the way to the plugin's Lua file — written into a panel/notification, one failure can fill the whole UI.

**Practice**: extract the one sentence meant for people. The reference implementation is `clean_error` in the AI plugin
(`plugins/ai/main.lua`, the `202-222` row in the table of `docs/13` §12.2):

```lua
local function clean_error(e)
  local s = tostring(e)
  local cut = string.find(s, "stack traceback:", 1, true)  -- ① 从这儿截断
  if cut then s = string.sub(s, 1, cut - 1) end
  s = (string.gsub(s, "^runtime error: ", ""))             -- ② 去掉包装前缀
  return trim(s)
end
```

⚠️ **Two things to keep distinct**:

- **For people** (panels, `nota.ui.notify`) → trim it clean.
- **For the author** (`nota.log.warn`, `pcall` fallback logs, see §6.4) → **print as-is**,
the stack is exactly what's needed there. The "most valuable lesson" in §6.4 relies on the stack being in the log.

⚠️ Before truncating, think clearly about **what to keep**: some failure causes are hidden in the half that gets cut off
(e.g. the response body validation error of `nota.http`). **First distinguish "environment problem" from "plugin written wrong", then decide where to cut**.

📌 The root cause is at the host-side boundary and **has not been fixed** — the correct approach is to make things like `nota.http.*`
"environment-type failures" return a result table instead of throwing (the same convention as the "two failure channels"
entry of `nota.git`, see the `src-tauri/src/lua/api/git.rs` file header).
Until then, **every plugin needs to trim it itself**.

### 6.8 Development-time hot reload (2026-11-01)

Developer mode provides "Lua extension self-refresh", off by default. When enabled, saving `.lua` in the plugin directory
or `plugin.toml` will reload the entire plugin after a short debounce. The host first validates the new Lua state; on syntax,
manifest, or `on_load` failure it keeps the old instance and sends an error event to the frontend, so an editor's chunked saves won't
break a plugin that is in use.

Hot reload normally runs the old instance's `on_unload()` and the new instance's `on_load()`; plugins must not rely on
module-level in-memory state surviving across reloads; if persistence is needed, write to `nota.settings` or `nota.data`.
File watching stops after the switch is turned off or developer mode is exited.

---


## 7. How plugins collaborate (current state)

Plugins can cooperate through commands and the event bus:

| Path | Current state |
|---|---|
| **Calling someone else's command** | The host has `find_command_owner()` (`plugin/mod.rs`, "first match" for now). ⚠️ But when the frontend calls a command it **must explicitly pass the `plugin` parameter** (the registrant's id); it cannot infer which plugin it belongs to from the command name — when two plugins share a name, guessing wrong means **silently calling the other plugin** (`commands/plugin.rs:36-38`) |
| **Subscribing to events** | `nota.event.on(channel, callback)` subscribes to an exact `plugin:*` or `host:*` channel. `nota.event.emit(name, payload)` fans out to plugin subscribers and the frontend. `nota.event.off(id)` removes one subscription; unloading the plugin removes all of its subscriptions |

The bus is independent of the Tauri frontend event channel. Plugin-to-plugin delivery is validated as `plugin:*` or `host:*`, supports at most 64 subscriptions per plugin, and never lets a slow receiver hold the sender. The host currently publishes document open/activate/close, workspace change, settings change and read-only change events.

⚠️ **Where those "five" came from (counted on 2026-09-25)**: it used to be **six**;
the first one deleted was `slidev-stopped` (`nota:slidev-stopped`) — its only emitter was the `Destroyed` branch
of the preview window in `lib.rs`, "the user closed the preview window". After the preview moved from a standalone window into the right-side plugin bar,
that window is merely **a view of this session**; closing it no longer ends the session, so this event **has no producer**,
and was deleted in the same batch (that branch of `lib.rs` is now intentionally left empty, but **`match` must not be deleted along with it**:
if it doesn't dispatch by label, closing the preview window would unload all plugins).
⚠️ The two added later are `plugin-panel` (what `nota.ui.refresh` shouts: "the panel content on my side changed")
and `plugin-review` (`nota.ui.review` expanding/collapsing the editor area) — what they push is
**the action "it changed just now"**, not state, so they don't violate the BUG-13 criterion: **on receipt, re-fetch**.
⚠️ **This number can only be counted against the source code**: compare the `events` tables of `grep -rn 'emit(' src-tauri/src/` and `ipc.ts`
side by side. **Go by "the one that emits"** — a subscription with no producer will never fire, and a `emit` with no listener
**silently succeeds** in Tauri; neither side reports an error.

Plugins can expose public `plugin:<normalized-id>:<name>` events and subscribe to each other or to host lifecycle events. Because delivery is asynchronous, emitters cannot observe subscriber errors; errors are logged on the receiving worker.

⚠️ **Note that item 17 and items 16/38 do not share the same root cause** (this was once recorded incorrectly):
item 16 is about "**declaration-type** events going through the wrong channel" — already fixed per "declaration is state → pull" (BUG-13),
item 38 is its downstream, already closed. Item 17 is about "**data-type** events having no consumer" —
the conclusion is different: the `plugin:<id>:<name>` channel **is the right answer** for **occurrence-type** data;
what's missing is only the subscription side on the frontend. **The conclusion must not be generalized to "the event mechanism should not be used."**

## Frontend language switching

The shell language changes immediately. The i18n store publishes a revision
snapshot, so updating dev translations under the same locale still rerenders
every `useT` subscriber. Clearing an already inactive overlay is a no-op and
must not notify subscribers. `dev` is a normal language choice; its pack base is
fallback metadata only and missing bases resolve to English. Plugin Lua locale
tables remain extension-owned and may require reload when their language is
changed.

The host may also localize punctuation around interpolated values. For example,
the quit guard calls `t("\"{0}\"", title)` so English uses straight quotation
marks while the Chinese table maps the same ASCII source key to corner
brackets. Keep the source key ASCII and put locale-specific punctuation in the
translation table rather than hardcoding it in TypeScript.

## 0.22.0-unstable host localization note

The Recording Assistant and new Settings labels use the host's existing
localization tables. No plugin API, capability or locale ownership rule changed
in this release.
