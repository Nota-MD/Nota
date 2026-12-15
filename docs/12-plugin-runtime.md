# 12 · Plugin Runtime

> Last synced: 2026-12-06
>
> This document explains **why**: why Lua, why one `Lua` state per plugin, where exactly the sandbox wall is drawn,
> and **what holes exist in the wall**.
>
> - "How to write a plugin" = **`docs/11-writing-a-plugin.md`** (operations manual)
> - "The signature and failure behavior of each `nota.*` function" = **`docs/13-lua-api.md`** (reference manual)
> - The runtime source = **`src-tauri/src/lua/`** (`mod.rs` is the engine, `api/` is those tables)
>
> ⚠️ **As of 2026-10-09, the source code of those four built-in plugins is in another repository** (`Nota-plugins`, at the same level as the main repository):
> wherever this document writes `plugins/<id>/…`, it **always** refers to a path in that repository, not in this repository.
> How the host finds them (`NOTA_PLUGINS_DIR` → sibling repository → legacy location → resource directory) is described in `docs/11` §1.1.
>
> ⚠️ **Section 5 of this document overturns a statement in the source code comments**, and it is the statement that three comments plus one document all got wrong.
> If you read only one section, read §5.

📌 **2026-12-06 identifier-normalization pass**: internal Rust names in the
plugin runtime and Lua host adapters were reformatted and semantically renamed.
Plugin manifest fields, Lua function names and signatures, capability names,
serialized settings and runtime behavior are unchanged.

---

## 1. Why Lua

### 1.1 In one sentence

Because **plugin authors are not Rust developers**. In the plugin ecosystem of a Markdown editor,
the main group is people who "want to automate some small thing they repeat every day"—they are willing to write twenty lines of script,
but not willing to install a Rust toolchain, learn lifetimes, and wait 30 seconds for a recompile just to change one string.

### 1.2 Comparison with other options

| Option | Advantages | Reason for failure |
|---|---|---|
| **Lua** (chosen) | Small interpreter, low embedding cost (mlua is one line of `Lua::new()`), **plain-text single file, save it and it is the new version**, syntax is sufficient for tasks like "parsing git output" | Dynamic typing: plugin authors only find out at runtime that they misspelled a field name; ⚠️ additionally, mlua's "safe subset" **comes with full filesystem and process capabilities** (§5)—**this repository has tightened it itself, see `docs/07` BUG-10** |
| In-process C ABI (`.so`) | Fastest, unobstructed access to the host | Requires a compilation toolchain + a stable C ABI + **a segfault is the host's segfault**. This is the path Folio took (the comparison table in `AGENTS.md` §1); it wants performance and integration with native GTK controls; Nota has no such requirement |
| WASM | Cleanest isolation (memory sandbox + instruction counting come for free) | Requires introducing an entire runtime; host APIs must first be serialized across the boundary and then rebound on the wasm side; **the simplest selling point of "a plugin is just a string" is gone** |
| Embedded JS (QuickJS) | Mental model consistent with the frontend | Adds another JS engine to the host, while **the frontend WebView already has a JS**—the `nota` on the two sides are not the same object, and plugin authors easily confuse them. The documentation would need half a page to explain "the JS in plugins runs in Rust, not the JS in the frontend" |
| Purely declarative (TOML only) | No code means no sandbox problem | Insufficient expressiveness. `plugins/git/main.lua` needs to split NUL according to `-z`, classify by status letter, and assemble the command line—**this is logic, not configuration** |

⚠️ **There is another reason that is hard to put in the table**: Folio in the workspace also uses Lua
(see the family description in `docs/01-architecture.md`). **Two projects by the same author using the same plugin language**
means the plugin author's mental model, the problems they have encountered, and the documentation conventions can all be reused. This factor's influence on "which language to choose"
is usually greater than technical metrics.

### 1.3 Costs (what you should know before choosing)

| Cost | Concrete manifestation |
|---|---|
| **Dynamic typing** | Misspelled capability names, misspelled command names, misremembered function signatures—**all are only discovered at runtime**. All the host can do is write clear error messages (`docs/11` §2.2, §6.5) |
| **A new language to learn** | For users who only write frontend/backend, Lua's tables/metatables/`pcall` are a separate set of things to learn. That is why the **four** built-in plugins in `plugins/` (Git / AI assistant / Slidev presentation / **writing statistics**) **also serve as samples**—copying is faster than reading documentation. ⚠️ As of 2026-09-26 it went from three to four: writing statistics is the **smallest** one (it requests only two capabilities), so it is faster to get started with than the 999-line Git one |
| **The host API must manually maintain two layers of criteria** | Every time a `nota.*` member is added, the capability must be checked once in "whether the table is installed" and once in "whether the member is installed". ⚠️ **BUG-8 is exactly one item missed by this manual maintenance** (§4.3) |
| **Same process** (§5, §6) | Fault isolation is achieved; security isolation has been in place since 2026-09-22 (BUG-10). Lua-level runaway execution is now bounded by a per-plugin memory limit and instruction budget. A native crash or host-level OOM below the Lua allocation boundary can still terminate the process |

---

## 2. One `Lua` state per plugin

### 2.1 Facts

```
LuaPlugin { manifest, lua: Lua, state, has_unload }     // src-tauri/src/lua/mod.rs 的 `struct LuaPlugin`
```

Each plugin has **its own** `Lua`—`LuaPlugin::load()` calls `硬化的_lua()` (**it used to be
`Lua::new()`, see §5 and `docs/07` BUG-10**). It is not a shared pool, not created on demand:
`rejected()` (a plugin rejected for name collision) even has to create an empty state first;
the cost buys "the two kinds of failure look the same to the UI".

### 2.2 ⚠️ This is a design **intentionally opposite** to Folio

| | Folio | Nota |
|---|---|---|
| Plugin form | In-process C ABI (`.so`) | Lua state |
| Isolation granularity | **No isolation** (no sandbox) | **Lua state** |
| Host API visibility | Anything the plugin can link to can be called | **Assembled** by capability (§4) |
| Plugin crashes | **The host dies with it** | This plugin is marked failed, the host keeps running |

(The comparison in the first two rows of the table above follows `AGENTS.md` §1 "Key differences from Folio".
That table also reminds us: **do not copy conclusions from over there**—this is exactly where it points.)

The module comment of `src-tauri/src/lua/mod.rs` writes this comparison into the source code:

> The whole chunk runs wrapped in `pcall`—**a plugin blowing up must not take the host with it**
> (this is the opposite of Folio's C plugins: there, same process with no sandbox, a plugin's segfault is the host's segfault).

### 2.3 Benefits (following the three points under "one state per plugin" in the `lua/mod.rs` module comment)

1. **Isolation**: one plugin crashing its script (stack overflow, thrown error) does not affect other plugins, nor the host.
⚠️ Note the phrase "stack overflow" in the original text—in fact, a Lua-level stack overflow is turned into an error by `pcall`,
while **C stack overflow / host-level OOM / `os.exit()` are not within the isolation scope** (§5).
2. **Capability granting is natural**: the `nota.document` table **exists only when the plugin has requested
`document.read`/`document.write`**—it is not "exists but errors when called". For a plugin that has not requested
`process.git`, the `nota.git` table is `nil`, so "you cannot write it and cannot bypass it".
3. **Unloading = dropping this `Lua`**: no reference counting, no worrying about who still holds a callback.
⚠️ Since 2026-09-25 this point is **in daily use**: the user's "disable" is a real unload
(`LuaPlugin::disabled`, see `docs/11` §1.6.7), not just the one at exit.

Point 2 is the greatest benefit of this design, **but its premise is overturned in §5**—
assembly by capability governs "what the host hands to the plugin", not "what the plugin can obtain by itself".
The sentence in the module comment "what a script can do = what the manifest requested, no bypass" **used to be false**
(`os.execute` was the bypass)—**it only became true after the standard library was tightened on 2026-09-22** (§5, BUG-10).

### 2.4 Costs

| Cost | Description |
|---|---|
| **Memory**: one interpreter + one standard library per plugin | Each state has an independent 64 MiB Lua allocation ceiling and no pooling or shared read-only segments. Users with dozens of plugins can still see aggregate memory rise linearly with the number of plugins |
| **No shared memory across plugins** | Collaboration between plugins can only go through the host (and that half of the host is not implemented yet, see `docs/11` §7) |
| **Repeated table construction** | Each plugin's `nota.*` is rebuilt from scratch (`api::build`). The command table, panel table, and menu table are also one copy per plugin |
| **Compiled chunks cannot be shared** | Each state `load`s the entry script from scratch |

⚠️ **Judging the magnitude of the cost**: the two built-in plugins total less than 350 lines of Lua. This trade-off is clearly worthwhile today
(spending a little memory to eliminate the entire C ABI stability problem); **whether it is worthwhile depends on the number of plugins**,
so this is something to revisit in the future, not a permanent conclusion.

---

## 3. Why mlua's `send` must be enabled

```toml
# send：Lua 状态要放进 Tauri 的 managed state（跨线程），不加这个 feature
#       编译期就会因为 Lua 不是 Send 而卡住。
mlua = { version = "0.12", features = ["lua54", "vendored", "serialize", "send"] }
```

(The `mlua = …` line in `src-tauri/Cargo.toml` and the comment above it.)

### 3.1 The precise causal chain

1. `PluginHost` stores lightweight `PluginEntry` records; loaded entries own a `PluginRuntime` whose Lua state is created inside that plugin's worker thread;
2. `PluginHost` goes into Tauri's managed state (`app.manage(...)` in `lib.rs`);
3. Tauri's managed state requires `Send + Sync`;
4. **Without `send`, `mlua::Lua` is not `Send`** → step 2 does not compile.

mlua's definition of this feature (`README.md`):

> `send`: make `mlua::Lua: Send + Sync`
> (adds `Send` requirement to `mlua::Function` and `Send + Sync` to `mlua::UserData`)

⚠️ Note the second half: it **additionally adds the requirement to types other than `Lua`**. So if someday we want to do
`UserData` for plugins (exposing Rust structs as Lua objects), that struct must also be `Send + Sync`.
This constraint only takes effect after enabling this feature, and the compiler will remind you when adding new types.

### 3.2 ⚠️ `send` is not "thread-safe", only "movable across threads"

`send` is a **type-level switch**, not a runtime lock. It lets `Lua` be placed in `Mutex` and held by multiple threads,
**which does not mean** the same `Lua` can be entered concurrently.

What actually governs concurrency is these three things, all written by this repository itself:

| Means | Where |
|---|---|
| `Arc<Mutex<DocumentStore>>` / `Arc<Mutex<Settings>>` / `Arc<Mutex<Option<PathBuf>>>` | `HostContext` (`struct HostContext` of `lua/mod.rs`), `HostContext` itself is `#[derive(Clone)]`—each closure clones one copy, **what is shared inside is the same batch of `Arc`** |
| **Lock-order invariant**: `plugins → documents → settings`, only from left to right | Written once in the `struct HostContext` doc comment of `lua/mod.rs` and once in the file header of `state.rs` |
| One worker queue per loaded plugin | `plugin/worker.rs`: commands, renders, timers and event callbacks for one plugin execute serially on its own thread |
| Shared event router | `plugin/events.rs`: registrations, subscriptions and non-blocking delivery happen on a separate router thread |

The `plugins` host lock is now held only for short metadata and lifecycle operations. Lua execution, host calls and timers run on the plugin worker without holding it. The `plugins -> documents -> settings` order remains a defensive rule for cross-state host operations, but plugin command execution no longer blocks other plugins behind a global lock.

### 3.3 `vendored` is another "no choice"

```toml
# vendored：把 Lua 5.4 源码一起编进来，不依赖系统 liblua（容器里也没有）。
```

(The comment on the `vendored` line of `Cargo.toml`.) This one does not need much explanation: **the container has no system liblua**,
so without vendoring, the build simply fails. ⚠️ The side benefit is **version pinning**—
`lua54` refers to Lua 5.4 semantics, and the host ships its own compiled copy,
so behavior does not differ because the user's machine has liblua 5.3.

---

## 4. Where the sandbox wall is drawn: **assembly by capability**, not a blacklist

### 4.1 The stated policy

The module comment of `lua/api/mod.rs` (the paragraph "One hard rule: **install tables by capability, do not install empty shells**") states the policy very clearly, in two layers:

1. **Install tables by capability, do not install empty shells.** Without requesting `document.read`, `nota.document` is `nil`—
it is not "exists but errors when called". The reason: the former lets plugin authors discover the problem **during development**, while the latter fails only after it is written;
it also turns "permission" into a **structural isolation**, rather than a runtime check.
2. **Each capability corresponds to part of a table**, and the members in the table are checked once more individually.

One corollary deserves separate mention: **there is no "delete global variables" step**.
The host does not stuff dangerous things into Lua, so there is nothing to delete—
the problem with a blacklist is "on by default, one miss is one hole", and post-hoc auditing requires reading code line by line to know who has what permission;
a whitelist is "off by default, explicitly on", and the permission list is the manifest file itself.

⚠️ **But this policy has an implicit premise: the world outside the wall is empty.** If the Lua state already contains a full set of
filesystem and process capabilities, then the "delete global variables" step is not "unnecessary" but **"not done yet"**—
and what `Lua::new()` provides is exactly such a world. §5 is the evidence; **this repository later added that step**
(the `必须为空的全局` loop in `硬化的_lua()`).

### 4.2 Two layers of criteria

| Layer | Where the criterion is written | Content |
|---|---|---|
| **Whether the table is installed** | The series of `if manifest.has(…)` in `fn build()` of `lua/api/mod.rs` | `document` (`document.read` or `document.write`), `fs` (`fs.read` or `fs.write`), `git` (`process.git`), `ui` (`ui.notify` or `ui.panel` or `ui.menu`—all three are present, see §4.3), `devserver` (`process.devserver`), `http` / `settings` / **`data`** (their respective individual capabilities; `data.own` was added on 2026-09-27, ⚠️ it **has no second layer**—those four functions surround the same directory, see `docs/13` §16.2) |
| **The few that need no capability** | In the same `build()`, **without `if`** | The three identity items `version` / `api_version` / `plugin_id`, `log` / `command` / `event` / **`diff`** (added 2026-09-24: `nota.diff` is a **pure function**—a piece of text in, a piece of text out, touching neither documents nor disk, so it cannot be used to do anything outside the manifest), **`i18n`** (2026-09-25), **`time`** (added 2026-09-27: only reports the system clock once, reads neither documents nor disk—⚠️ the timezone offset is a byproduct of "this machine's local time right now", not "where the user is", see `docs/13` §16.1) |
| **Whether members in the table are installed** | The beginning of each of `document.rs` / `fs.rs` / `ui.rs` | For example, the three criteria in `build()` of `ui.rs` each guard one member: `UiNotify` → `notify`, `UiPanel` → `register_panel`, `UiMenu` → `register_menu` |

**The two layers multiply**: a plugin that requests only `ui.panel` has the `nota.ui` table and `register_panel`,
but `register_menu` is `nil`.

⚠️ **Therefore the criterion for the "whether the table is installed" layer must list **every** capability under that table.**
This is the only **manually maintained** place in this section, and the only place where something was missed (§4.3).

### 4.3 ⚠️ BUG-8: the first layer once missed one cell (fixed)

The condition on the first-layer line **used to** be:

```rust
if manifest.has(Capability::UiNotify) || manifest.has(Capability::UiPanel) {
    set(nota.set("ui", ui::build(lua, manifest, ctx)?), lua)?;
}
```

**`Capability::UiMenu` was missing**, while the one member `register_menu` in `ui.rs` is **installed according to `UiMenu`**.
So the two layers of criteria did not match:

- A plugin requests **only** `ui.menu` → `nota.ui` is **`nil`** →
`nota.ui.register_menu{...}` reports `attempt to index a nil value (global 'nota.ui')`.
**The `ui.menu` capability is effectively useless.**
- Requesting `ui.menu` **plus** `ui.notify` or `ui.panel` → everything works normally.

Both built-in plugins requested `ui.panel` (`plugins/git/plugin.toml`, `plugins/ai/plugin.toml`),
so it was never exposed.

#### The fix is "both layers from the same source", not adding one `||`

**✅ Fixed on 2026-09-22**. The approach was not to directly add a condition, but to make **the first-layer criterion generated from a capability
list**, and to tie that list to the **count** of criteria in `ui.rs`—so it will not be missed again:

```rust
/// 装 `nota.ui` 这张表需要哪些能力。
/// ⚠️ `ui.rs` 里每多一个 `manifest.has(Capability::Ui…)`，这里就要多一项。
/// 两处是**相乘**的关系：里面那个判据决定"表里有没有这个函数"，
/// 外面这个决定"表本身在不在"。漏一个就是 BUG-8。
const UI能力: [Capability; 3] = [Capability::UiNotify, Capability::UiPanel, Capability::UiMenu];

/// `nota.ui` 这张表装不装。**纯函数**，单独剥出来是为了能被用例钉住。
fn 装_ui吗(manifest: &Manifest) -> bool { UI能力.iter().any(|c| manifest.has(*c)) }
```

(`const UI能力` and `fn 装_ui吗` of `api/mod.rs`. The reason for extracting it into a pure function is written in the comment: `build()` needs a real `AppHandle`,
which cannot be constructed, while this judgment is pure and is exactly the one most deserving of being pinned down by test cases.)

**The 4 regression cases added in the same batch are all in `lua::api::tests`:**

| Case | What it pins down |
|---|---|
| `每一条_ui_能力都能单独装出_nota_ui` | Iterate over `UI能力` and build the manifest item by item—**regression for BUG-8** |
| `没申请_ui_能力就不装_nota_ui` | Reverse: if no `ui.*` is requested, there should be no table (install tables by capability, do not install empty shells) |
| `ui_能力清单要和_ui_rs_对得上` | The number of items in `UI能力` == the number of occurrences of `manifest.has(Capability::Ui` in `ui.rs`. ⚠️ **Rust has no reflection, so this cannot be derived; hence the fallback of pinning the "count"**—whoever adds a fourth `ui.*` criterion to `ui.rs` will make it fail |
| `能力的_serde_名字与_parse_说同一套话` | The two sets of names, `#[serde(rename)]` and `Capability::parse()`, must use the same convention |

**The test count therefore went from 32 to 36** (the count is recorded only in `docs/06`).
**BUG-8** in `docs/07` registers exactly this defect; the number is kept permanently and the status column is changed to fixed.

📌 This also left a **methodological lesson** (the drift register in `docs/07` §4 records the same incident):
when checking, if you only `grep -n` to the `set(...)` on the next line and **do not look at the `if` on the previous line**, you will conclude
The **completely opposite** conclusion of "unconditional call, documentation is wrong." Judging "there is no condition here" requires looking at several lines of context.

### 4.4 ⚠️ The history of the two fake tables (settled on 2026-09-24)

Before 2026-09-24, `nota.http` / `nota.settings` were **fake tables deliberately staged**:
a `__index` metatable caught any method name, and **every single call threw** an error carrying a documentation entry number.

**Why give a fake table at the time instead of nothing**: what was given was a **clue**. With it, a plugin author writing
`nota.http.get(...)` immediately got "network requests not yet implemented (see docs/07 item 12)";
without it, what they got was `attempt to index a nil value`—the latter would make people **mistakenly think their own capability wasn't requested correctly**,
and thus troubleshoot for a long time.

**This approach was right at the time, but it was only suitable as a temporary measure.** An empty shell is still an empty shell: the AI plugin could therefore only preview,
couldn't store keys, and the "networking" half was as good as absent. **In this round (`docs/07` items 12 and 13) both were actually built**
(`lua/api/http.rs`, `lua/api/settings.rs`), and `not_implemented()` and its metatable
have been deleted—only a comment remains in `api/mod.rs` recording this matter, because **"why it was done this way at the time" is worth keeping,
"doing it this way" is not**.

---

### 4.5 Why plugin settings are not encrypted

The user's keys are stored in `~/.config/nota/plugin-settings/<id>.toml`, **unencrypted**.
This is a deliberate trade-off, and there is no plan to add it later—the reasons are below, and **this section must be read in full before changing this decision**.

**Who it keeps out**: other users on the same machine (files 0600, directory 0700),
and "settings accidentally pasted into an issue" (the `secret = true` on the panel masks the input field).
These two are real and happen often.

**Who it does not keep out**: anyone or any program that can read that account's files. **And encryption would not keep them out either**—
the plugin needs plaintext at runtime to send requests, so the key must be decryptable **in process memory**,
and the key used for decryption can only be stored somewhere the same account can read.
With the key and the ciphertext in the same place, what it still keeps out is only people who cannot read that account's files.
**What encryption buys here is "looking more secure," at the cost of a key file that may be lost
(if lost, all plugin settings become unreadable).**

**The two things that really should be done are two other things**:

| Thing | Status |
|---|---|
| **Limit who can read** | ✅ Files 0600, directory 0700. This is the only truly effective line of defense that does not depend on user action |
| **Keep keys from running around** | ✅ `settings.own` can only read **its own single file** (what `build()` gets is this plugin's id), so the AI plugin cannot get the git plugin's settings |
| **Keep plugin data from leaking into each other** | ✅ `data.own` can only read **its own single directory** (`~/.local/share/nota/plugin-data/<本插件 id>/`, added 2026-09-27). ⚠️ It is the **third** place that can touch the disk, and it is not the same thing as `settings.own` (that side is "preferences the user should be able to change," in `config`; this side is "the ledger the plugin itself writes," in `data`), nor is it the same as `fs.*` (that side fences off the **user's workspace**). The three are independent of each other; see `docs/13` §16.2 |
| Use the system keyring (libsecret / Keychain) | ❌ **Not doing it**, reasons below |

**Why not use the system keyring**: that would turn "plugin settings" from a plain text file into something **dependent on a desktop session**—
unavailable in headless environments, over SSH, and in containers; the symptom when decryption fails is "settings vanished for no reason."
It also requires every user to install and unlock a keyring service. **For "storing one OpenAI key," the cost far exceeds the benefit.**
If someday the plugin needs to store credentials that can directly move money, this rule must be re-evaluated—and even then it should be **the plugin itself**
asking for the keyring, not turning the entire `nota.settings` into a keyring.

⚠️ **Therefore neither the documentation nor the UI should call it "secure."** What should be said is the literal truth: **plaintext, 0600,
visible only to this plugin**. Users have the right to know this before deciding whether to fill it in.

### 4.6 Panel content: **pulled once**, not a channel

The panel path was split into **two different things**; mixing them up is BUG-13:

| | Declaration | Content |
|---|---|---|
| What it is | "I have such a panel, called Git" | "What it looks like right now" |
| Who writes it | `nota.ui.register_panel` / `register_menu` | The return value of the `render` function |
| When it happens | **Once** in `on_load` | **Run fresh every time someone asks** |
| How it reaches the UI | After the frontend mounts, `nota_plugin_panels` **pulls** | `nota_plugin_panel_content(plugin, id)` **pulls** |

Both commands are **`async` + `spawn_blocking`** (`commands/plugin.rs`): in `render`
it often needs to start `git status` subprocesses and send HTTP requests, and running that on the main thread freezes the UI.

**Then what is `nota.ui.refresh("ai")`?** It does only one thing: send a notification to the UI
"the content changed, pull it again" (the frontend receives `nota:plugin-panel`, then calls the above
`panel_content`). ⚠️ **It is an "invalidation notification," not a content channel**—
nobody should stuff content into this event. The test is simple: **throw this event away entirely, and when the panel opens
it still displays the correct thing** (because opening it already pulls once). A design where throwing it away makes content fail to display
means the content was stored twice.

⚠️ **The cost of `nota.ui.refresh` is that `render` must be rerun every time**, and `render` usually contains
a subprocess. So it is not suitable for calling in a loop, and it does not update anything else along the way.

**⚠️ 2026-09-26 added a tier: "moves by itself with time" (`live`).** The three timings above are all "something happened,"
and none of them is "**time has passed**"—yet that is exactly what "real-time" needs. Now a panel can declare
`register_panel{ live = true }` (`lua/api/ui.rs`), and on the host side **`heartbeat.rs`** sends one every second
**the same** `nota:plugin-panel` (not a new channel, nor a content channel)—⚠️ **only declared ones get called**,
undeclared ones are entirely unaffected.

Three costs that plugin authors must know:

1. ⚠️ **Its `render` is rerun once per second.** Running `git status` in a `live` panel starts a subprocess every second on that plugin's worker. API v2.7 adds explicit timers, but live panels should still keep `render` cheap.
2. **It is not the timer API.** The host still pulls declarative panel content; plugins that need their own delayed or periodic work should use `nota.timer.after` / `every` / `cancel` instead of treating `live = true` as `setInterval`.
3. **Nothing guarantees "one second means exactly one tick."** That beat only starts counting after `sleep(1s)`, and it drifts when the machine is busy,
so **time must be taken from what the host provides**; do not accumulate your own counter in the plugin. ⚠️ The host provides **two** times with different uses: `nota.document.stats().clock_ms` is the **monotonic clock** (counted from startup; use it for "how much time has passed," unaffected by system time changes), `nota.time.now()` is the **wall clock** (added 2026-09-27, answers "what day/time is it now," see `docs/13` §16.1).

⚠️ Today there is only one user: writing statistics (`plugins/stats/`, `docs/13` §14.4). It is run two ways: **windowed** to see whether it draws correctly (`docs/06` §5.29), and a **headless state test** to see whether time advances correctly (`docs/06` §5.29b — the `GAP_MS` 15-second and `MIN_SPAN_MS` 10-second branches cannot be set up by hand, so the headless test is the main one). ⚠️ Item 2 above ("it is not a timer") was verified again this round: the user's requested "start / pause / stop" all became **state** in the plugin, the host still pulls every second, and when pulling it is still "run once, return a block of content"—**nowhere did it become "the plugin can wake itself up."**

**⚠️ Only "the current page" is being pulled (2026-09-24).** After the right sidebar was changed to a tabbed layout
(one plugin occupies one page; the user required "two extensions must not occupy it at the same time," see `docs/04` §right sidebar),
the frontend **only pulls the active page**: `render` of pages not shown is not called, and `nota:plugin-panel`
events only cause the active page to re-pull. Therefore:

- The benefit is "panels the user does not open cost no time" (those subprocesses in `render` are not run for nothing);
- The cost is that **switching over triggers a fresh pull at that instant** (with a slow interface it flashes "reading…").
This pull is **mandatory**; you cannot rely on "the event just arrived, the content is still fresh"—the plugin must
treat **the moment of pulling** as the reference (another reason caching is not allowed in `render`).

**Size limit for panel content**: the host side truncates size (`ui.rs::面板文本上限` = **20000 characters**,
200 items per block, 6 levels of nesting). ⚠️ This number **was raised from 4000 on 2026-09-24**:
one `kind = "message"` is an entire model response, and 4000 characters would be
**silently truncated** on long responses (leaving only a `…`), and the user would think the model only wrote that much. Exceeding it is **truncation, not an error**,
so what the plugin itself should truncate, it still must truncate itself (the AI plugin caps at 15000, so that the sentence "there is more content below"
is said by the plugin—see `docs/13` §8.5).

---

### 4.7 ⚠️ Which thread plugin code runs on

**Each loaded plugin runs Lua on its own worker thread**, not on the Tauri main thread:

| Thing | Fact |
|---|---|
| Thread | One `nota-plugin-<id>` thread and mpsc queue per plugin (`plugin/worker.rs`) |
| Why | Synchronous Tauri commands run on the main thread; plugin code can run git, HTTP, filesystem and rendering work. A worker keeps the UI responsive and isolates one plugin's slow call from every other plugin |
| Lock semantics | `nota_plugin_call` and `nota_plugin_panel_content` hold `PluginHost` only long enough to clone a `PluginClient`; the worker acquires `documents`, `settings` and `workspace` as needed without holding `plugins` |
| How long one call takes | Every host entry rearms a 10,000,000-instruction Lua VM budget. Infinite Lua loops and runaway created coroutines fail with a budget error instead of hanging the IPC forever (§6.1). Time spent inside blocking host functions is governed by each API's own limits |

📌 **Windows subprocess windows**: `git`, `nota.devserver` sessions, and other host external commands in `render`
are uniformly launched from `proc::background_command`, using `CREATE_NO_WINDOW`. Therefore background work will not
continuously flash console black boxes on the Windows desktop; thread and lock semantics are unchanged.

⚠️ Commands, renders, timers and event callbacks for the **same** plugin are serialized on its worker: if that plugin is stuck, only its own requests wait. Another plugin's worker continues independently. Keep heavy work out of renders anyway, because a plugin cannot answer its own next request while the current call is running.

⚠️ `on_load` still runs before the worker is reported ready, so it must not perform long network work. Use a command, panel render, or explicit timer callback instead.

### 4.7a ⚠️ The experience rule "do not do heavy work in panels" became a mechanism on 2026-09-26

The line in §4.7 that "commands from multiple plugins run in a queue" **is not abstract**: the `plugins/slidev` panel originally
**synchronously probed once** in `render` (that probe had to run `npx --version`: 1.3 seconds on cache hit, 0.26 seconds on miss,
20 seconds if it hangs), so **the first time that tab was opened, nothing could be drawn**—no spinner, not a single "checking,"
and during that time **other plugins' commands queued up too** (`docs/07` BUG-36).

**The shape of the fix is worth remembering.** At the time the plugin had neither timers nor host events, so a two-pass draw could not wake itself after an asynchronous host probe finished. API v2.7 now provides `nota.timer` and `nota.event.on`, but the probe cache remains in the host so a panel render can return immediately without blocking a worker for up to 20 seconds:

| Thing | Where |
|---|---|
| Cache of the conclusion | `ProbeCache` (**the third piece of managed state that does not go into `AppState`**; the first two are `DevServerState` / `ReviewState`, see `docs/01`) |
| `probe{}` does not wait | If there is a conclusion, return it; if not, return a `state = "checking"` and **start one in the background** |
| `probe{force=true}` waits | In cases like "the user just clicked" (`start`, "recheck"), what is wanted is the conclusion **at this moment** |
| How the UI is woken after probing | The host background thread sends `EVENT_PANEL_DIRTY` (`nota:plugin-panel`, payload `{plugin, id}`; `id` being null = "every panel of this plugin is dirty") → the frontend re-pulls that page |

⚠️ **The details of this cache (`Slot` / `Peek` / why no expiration time is set / why it must be another lock)
are in the `lua/api/devserver.rs` section of `docs/02`**; the semantics of the four `state` tiers are in `docs/13` §13.3a.
⚠️ One-sentence version: **in a panel's `render` you may only ask "what is known now," you may not do "go check now"**—
if you really need to check, hand it to the host to start one, and let the UI draw first.

### 4.7b Timers and event subscriptions (API v2.7)

`nota.timer.after(ms, callback)`, `nota.timer.every(ms, callback)` and `nota.timer.cancel(id)` run callbacks on the same worker as commands and renders. Delays are bounded to 10 ms through 24 hours, each plugin may hold 32 active timers, and every callback rearms the 10,000,000-instruction execution budget before entering Lua. Disabling, reloading or uninstalling a plugin destroys its worker and all timers.

`nota.event.on(channel, callback)` and `nota.event.off(id)` connect a plugin to the shared `PluginEventBus`. Channels must start with `plugin:` or `host:`, subscriptions are capped at 64 per plugin, and handlers for one event run one at a time with a fresh execution budget. `nota.event.emit` delivers to exact plugin subscribers and also preserves the frontend Tauri event. Event delivery is asynchronous and does not block the emitter; a lost subscriber or handler error is logged on the receiving side.

### 4.8 Plugin language: manifest declaration + negotiation **at load time** (2026-09-25)

For a plugin to support multiple languages, **the author side writes only two things**: one `langs` line in the manifest, and a set of `lang/<tag>.toml`
text tables. The runtime rules are these (the full specification is in `docs/11` §2.4, the API is in `docs/13` §`nota.i18n`):

| Thing | Fact | Why this shape |
|---|---|---|
| **Negotiation happens at the moment of loading** | `i18n::装` finishes running **before** `on_load` | Therefore **changing language requires a restart** to take effect—this is the item in this design most easily mistaken for a bug, written here as fact |
| **`langs` must contain `en`** | If missing, **the manifest is directly judged invalid** (`plugin/manifest.rs::from_meta`, ⚠️ **currently no test case pins this down**) | `en` is the fallback when there is no match: if the user's language is not in the manifest, use English, and **explain it** in the UI (`ok = false` → "this plugin does not support your language," shown in the plugin bar and on the panel) |
| **`ok` only looks at the manifest, not the files** | Declared `zh-CN` but did not place `lang/zh-CN.toml` → still `ok = true`, only **every entry falls back to the original text** | "Supports this language" is **the author's declaration**; a missing file is a packaging problem and should not be described as "does not support your language" (do not overstate) |
| **Missing key gives `nil`** | `nota.i18n.text(key)` cannot be found → `nil`, standard form `nota.i18n.text(s) or s` | The key is **the original text the author wrote**, so what "untranslated" degrades to is **seeing the original text**, with no error and no missing characters |
| **No capability needed** | `nota.i18n` is **not under any capability name** | The path is assembled by the host using **the plugin's own directory**, and the plugin only supplies the key—it cannot get other people's files, and there is no extra attack surface to give |
| **Reserved key `name`** | Overrides `name` in the manifest, **does not override `id`** | The plugin name must be translatable, but `id` is identity (signatures, trust table, settings section are all indexed by it); translating it is equivalent to swapping in a different plugin |
| **Reserved key `description`** (added 2026-09-27) | Overrides `description` in the manifest, likewise **does not override `id`** | The reason is exactly the same as `name`—that small line of text in the plugin list must also be translatable. ⚠️ **The primary language is English** (the user decided on 2026-09-27: "English is the primary language, Chinese is the translation pack"): in the manifest `name` / `description` are written in English, Chinese goes into `lang/zh-CN.toml`, and **the English table usually does not need to write these two entries** (specification in `docs/11` §2.4 ②, API in `docs/13` §12.4) |

⚠️ **Without `langs` there is no negotiation**: that sentence will not appear in the plugin bar, and the plugin always displays the original text from `main.lua`.
This is freedom left to third-party plugins (they do as they see fit), **not an omission**.

⚠️ **The host's own half** (application UI language, system language detection, normalization such as `zh_CN.UTF-8 → zh-CN`)
is in `src-tauri/src/lang.rs`: **both host and plugin negotiation ask it**, and `lua/api/i18n.rs` does not write its own separate version.
⚠️ The frontend half takes another path (`src/i18n/index.ts`: module-level store + `useSyncExternalStore`,
`t(原文, …参数)`, **not React context**), and its fallback (`兜底`) follows the host's
**`应用兜底`**, **both sides having the same value** (today it is `en`).
⚠️ **This cell was corrected twice in one day on 2026-09-26**: it originally said "**deliberately different** from the host's `lang::兜底 = "en"`,"
and that sentence was voided that day; it was then written as "`应用兜底` = `zh-CN`," and that sentence **on the same afternoon**
also expired. What happened: the host originally had only one `兜底 = "en"`, shared by the app and plugins, so "follow the system"
when the system language could not be recognized would drop **the app itself** to English, mixing Chinese and English in the UI (reported by the user that day)—so it was split into
two: **`插件兜底` = `en`** (the requirement for plugin authors, i.e., what the items above in this section discuss) and
**`应用兜底`** (the app's own fallback). When split, the English table only covered the plugin side, so `应用兜底` could only first take
`zh-CN`; after the table was extended to the entire UI that afternoon (`tools/i18n-check.sh` 732 / 732, 0 outstanding),
it flipped back to **`en`** according to the condition written in `lang.rs`.
⚠️ **Two fallbacks having the same value does not mean merging**: two concepts, two constants, each changed on its own (the reasons and the history of those two changes
are in the documentation comments of those two constants in `lang.rs`). 📌 After the frontend language flip on 2026-09-28 (**English became the source text**,
Chinese became the translation pack), `应用兜底` **that layer's "is coverage complete" condition no longer needs to be checked**—the English UI's
completeness is guaranteed by construction.
⚠️ **Everything discussed in the items above in this section is about `插件兜底`**, and has nothing to do with what value `应用兜底` takes.


---

## 5. ⚠️⚠️ The first gate **used to be fake** (BUG-10, fixed): measured evidence and the fix

> 📌 This section is **the hands-on test done first, with the code fixed afterward**, so the wording keeps the "at the time" tone;
> the state after the fix is marked at the end of §5.6 / §5.7.

### 5.1 What that sentence looked like

Four places said the same thing ("mlua's safe standard-library subset excludes `io`/`os`/`package`").
**The table below quotes the original text at the time; all four places have now been changed** (changed to "this repo maintains its own allowlist"):

| Location | Original text (at the time) |
|---|---|
| Above the `mlua` line of `src-tauri/Cargo.toml` | `mlua 的 Lua::new() 只加载安全标准库子集（无 io / os / debug / package），` / `这是沙箱的第一道闸；第二道在 src/lua/mod.rs 里按清单声明的能力放行。` |
| The "sandbox" paragraph in the `src-tauri/src/lua/mod.rs` module comment | `**第一道（mlua 给的）**：Lua::new() 只加载安全标准库子集。io、os、debug、package、require **全都不存在**，所以脚本没法自己读文件、起进程、或者 debug.sethook 捣乱。` |
| The "two sandbox gates" item in `docs/01-architecture.md` §2 | Same as above |
| The "two sandbox gates" paragraph in `docs/02-modules.md` | Same as above |

⚠️ Among them, the `lua/mod.rs` module comment further summarized it as (**this sentence is still there now, and it now holds**):

> In other words: what a script can do = what the manifest applies for, **with no bypass**.

📌 **Note how the status of this sentence has changed**: it was **false** at the time, and it is true now. So when verifying, you cannot just look at
"whether this sentence is still there"—**the same sentence can change truth value because the code changed; the alignment between docs and code is bidirectional.**

### 5.2 Hands-on test: this sentence is wrong

**How it was tested**: take the **exact same** mlua 0.12.1 that the project **is using**, with the **same set of features**
(`lua54, vendored, serialize, send`), write a ten-line probe program, and after `Lua::new()`
check each one of `type(_G[...])`. Below is the output verbatim:

| Global name | Measured `type()` | Does the comment say it is there |
|---|---|---|
| `debug` | **`nil`** | Not there ✅ the only one it got right |
| `io` | `table` | Wrong ❌ |
| `io.open` / `io.lines` / `io.popen` | `function` | Wrong ❌ |
| `os` | `table` | Wrong ❌ |
| `os.execute` / `os.exit` / `os.getenv` / `os.remove` / `os.tmpname` | `function` | Wrong ❌ |
| `package` | `table` | Wrong ❌ |
| `require` | `function` | Wrong ❌ |
| `dofile` / `loadfile` / `load` | `function` | Wrong ❌ |
| `coroutine` / `collectgarbage` | `table` / `function` | (Not mentioned in the comment, but present) |

**It can perform actual actions** (run in the same probe):

```
os.execute 起进程 => true / code=0          ← os.execute("touch /tmp/mlua-pwned") 真的建了文件
io.open 读 /etc/hostname => 成功：toolbx     ← 工作区围栏之外的文件，读到了
package.cpath => /usr/local/lib/lua/5.4/?.so;...
```

### 5.3 Mechanism: why the comment got it wrong

The internals of `Lua::new()` are `new_with(StdLib::ALL_SAFE, LuaOptions::default())`
(the `Lua::new()` → `new_with` line in mlua `src/state.rs`, :340 in 0.12.1), and:

```rust
pub const IO: StdLib = StdLib(1 << 2);          // 第 2 位
pub const OS: StdLib = StdLib(1 << 3);          // 第 3 位
pub const PACKAGE: StdLib = StdLib(1 << 8);     // 第 8 位
pub const DEBUG: StdLib = StdLib(1 << 31);      // 第 31 位
pub const ALL_SAFE: StdLib = StdLib((1 << 30) - 1);   // = 第 0 到第 29 位
```

(that batch of `pub const ALL_SAFE` / `IO` / `OS` / `PACKAGE` / `DEBUG` in mlua `src/stdlib.rs`, at :26-100 in 0.12.1.)

The mask of `ALL_SAFE` is **bits 0 through 29**—`IO`, `OS`, `PACKAGE`, `COROUTINE`
**are all in it**, and the only one excluded is `DEBUG` at bit 31.
So the "safe subset" actually excludes **only one** library: `debug`.

Moreover, mlua does not silently remove `DEBUG`; it **errors out directly**
(the safety check in `new_with` of mlua `src/state.rs`; the original error text is ``SafetyError("The unsafe `debug` module can't be loaded using safe `new_with`")``, at :364-369 in 0.12.1.)
This further shows that this mask is not "a library-by-library review of which ones are dangerous", but **a single C-module switch**.

### 5.4 What mlua's "safe" actually means

In the probe, `require` a nonexistent module, and the last sentence of the error message is:

```
can't load C modules in safe mode
```

**mlua's safe only means C modules cannot be loaded** (`.so`).
**Pure Lua files can still be read, and `io`/`os` still exist.** The comment author understood (or phrased) "cannot dlopen C modules"
as "no filesystem or process capabilities"—a **very natural but greatly off** inference.

### 5.5 Why this is not an academic issue

⚠️ **The `nota.fs` fence cannot stop any plugin that can write `io.open`.**

`docs/13` writes the `nota.fs` fence very strictly: only relative paths accepted, `..` resolved before touching the filesystem,
symlink escapes rejected, **always rejected** when no workspace is open, `resolve_in()` has unit tests.
**All of these are correct, and all of them only apply to "calls that go through `nota.fs`".**

The actual situation is:

| A plugin declares in its manifest | What it can actually do (today) |
|---|---|
| `ui.notify` (just wants a notification) | ⚠️ **Read** `/etc/passwd`, **delete** files under the user's home directory, **start** arbitrary processes, **send network requests to arbitrary addresses** (`os.execute("curl …")`). The manifest says not a word about files, processes, or network |

In other words: **what the capability table governs today is "visibility of host APIs", not "the upper bound of plugin capabilities".**
The "granting it = trusting the plugin to do X" for each row of the table in `docs/11` §3.2 **only holds under the premise that "the plugin will not bypass `nota.*`"**,
and that premise does not hold today.

### 5.6 Current status assessment: what is achieved, what is not

📌 **This section was written when the defect was unfixed; it was fixed on 2026-09-22 (BUG-10)**. The ❌ row in the table below is now ✅,
but **the fix is not exactly the same as the recommended approach in §5.7 below**—see the supplementary note in §5.7.

| | When unfixed | Now |
|---|---|---|
| **Plugins** are isolated from each other | ✅ Holds (one `Lua` state per plugin, §2) | ✅ |
| A plugin **erroring** does not take down the host | ✅ Holds (the chunk runs wrapped in `pcall`, §7) | ✅ |
| **"What a plugin can do = what the manifest applies for, with no bypass"** | ❌ **Does not hold**; the bypass is something as wide as `os.execute` | ✅ **Holds**—`io`/`os`/`package`/`require`/`loadfile`/`dofile`/`debug` are all `nil`, pinned by 4 test cases (`docs/06` §6.1 `lua::tests`) |
| The host does not fall when a plugin **blows up Lua memory** | ✅ Holds up to the per-state ceiling (§6.1) | ✅ Holds for Lua allocations |
| The host does not fall when a plugin **loops forever** | ❌ Does not hold (§6) | ❌ Still does not hold |

**The accurate positioning when unfixed was**: Nota's plugins **are "user-trusted code", at the same trust level as Folio's `.so` plugins**
**—the difference is only that** fault isolation is better**, **not that** security isolation is better**.
This positioning has changed: **fault isolation, security isolation, Lua memory isolation and Lua instruction-budget isolation hold**.
The remaining boundary is native code and host functions: a C-level crash can still terminate Nota, and slow host I/O is bounded by each API rather than the VM hook.
so the conclusion "plugins are trusted code" **only holds for these two items**.

### 5.7 Fix approach (this file originally only recorded it and did not touch the source; on 2026-09-22 it was implemented per the A+ below)

| Approach | How to do it | Cost |
|---|---|---|
| **A. Actually remove those libraries from the mask** | `Lua::new_with(StdLib::STRING \| StdLib::TABLE \| StdLib::MATH \| StdLib::COROUTINE, …)` — explicitly list an allowlist, do not use `ALL_SAFE` | ⚠️ **`require` will be gone along with it** (`require`/`package`/`loadlib` are all absent). Today both built-in plugins are single-file, **so there is no cost today**—but you need to know this trade-off in advance |
| **B. Keep `io`/`os`, change the docs and the capability table** | Acknowledge that "plugins are trusted code"; the capability table only describes the visibility of host APIs | Honest, but **gives up the sandbox narrative** |
| **C. Switch to a separate process / WASM** | All side effects are routed back through the host | Large engineering effort, and it **directly conflicts** with the simplicity of "Lua calling host APIs directly" |

#### ⚠️ **A alone is not enough—the hands-on test overturned this section's recommendation**

This file originally recommended A. During implementation, one more test was added, **and A was found to have a gap**:

```text
只做 A（列白名单、不额外抹任何东西）之后：
  io / os / package / require / debug   → nil      ✅ A 挡住了
  loadfile / dofile / load              → ★ 还在   ⚠️ 没挡住
```

Reason: **`loadfile`/`dofile` belong to the base library, and mlua loads the base library *unconditionally***
(`print`/`pcall`/`setmetatable` are all in it, and cannot be turned off via `StdLib`). The measured consequence:

```text
loadfile("/etc/hostname")        → 错误信息里把文件内容漏了出来
                                   （syntax error 会引原文那一行）
loadfile("/tmp/mlua-evil.lua")   → ★ 加载成功并执行了磁盘上任意 .lua
```

So with A **alone**, a plugin can still read and execute any `.lua` file on disk—narrower than `os.execute`,
but still a real bypass. **The real fix is A + explicit erasure**:

```rust
// src-tauri/src/lua/mod.rs
fn 插件标准库() -> mlua::StdLib { /* COROUTINE | TABLE | STRING | UTF8 | MATH */ }

const 必须为空的全局: [&str; 7] = [
    "io", "os", "package", "require",
    "dofile", "loadfile",   // ← base 库给的，白名单关不掉，必须显式置 nil
    "debug",
];
```

**⚠️ This supplementary note is the most worth-recording sentence in this file**: **you cannot assume that "once an allowlist is listed, it is safe"**—
the library will **unconditionally** load some things that were not applied for, and an interface like `StdLib` that uses a bitmask **cannot express
"want the base library but not `loadfile`"**. After listing the allowlist, you must **verify the result once more**,
and this is exactly where the `沙箱里不该有的全局一个都不能有` test case in `docs/06` §6.1 comes from.

### 5.8 If you want to re-verify it yourself

The entire content of the probe is one `Cargo.toml` (the dependency line is **verbatim identical** to `mlua = …` of `src-tauri/Cargo.toml`)
plus one `main.rs` (`Lua::new()` + a chunk that collects `type(_G[...])` into a table).
Create a temporary crate in the local `tauri-dev` container (`docs/06` §2 explains how to enter the container),
then `cargo run --offline`. **You cannot use `--online`**: there is no network in the container.

⚠️ Note that `--offline` requires mlua 0.12.1 to already be in the registry—run `cargo build` once
and it will be there (the build command in `docs/06` §2 will pull it down). The second problem is **file ownership**:
files written as uid 0 in the container cannot be modified by `cargo` with uid 1000 (the uid table in `docs/06` §2).

### 5.9 2026-09-27: the `require` that was added back (multi-file plugins)

The fix in §5.7 set both `require` and `package` to `nil` (the copy in `硬化的_lua()`
`必须为空的全局`), and the reason is **paired**: `require` alone has only one failure reason
(`can't load C modules`); the real danger is the `package.path` and `loadlib` behind it.
The cost is that **a plugin can only have one `.lua` file**: three of the four built-in plugins have grown to 997–999 lines,
pressing against the hard 1000-line limit of `docs/08`, and the writing-statistics one (then still called `heartbeat`) could not take a single character more.

So `装require()` (`lua/mod.rs`) adds back **one function**. It is not "reversing §5.7";
the criteria are matched item by item in that table:

| Difference from the real `require` | Which item in §5 it blocks |
|---|---|
| **Only accepts `.lua`**; `.so` is never accepted | `package.loadlib` — loading a C module means the whole sandbox does not exist |
| **Only within this plugin's own directory** (`fs::resolve_in`) | Arbitrary file read and execution: absolute paths rejected, `..` resolved away, symlink escapes rejected |
| **No `package.path`** | The search path is fixed (only `<名>.lua` / `<名>/init.lua`), and plugins cannot change it |
| Circular require **errors** instead of stack overflow | Real Lua would crash down the stack here, and the error only has `stack overflow`, so you cannot tell who wants whom |

⚠️ So the matter in §5.2 still holds: **not one of `package` / `io` / `os` / `debug` has come back**.
This is pinned by a dedicated test case (`补上_require_不等于把_package_装回来`)—turning
`StdLib::PACKAGE` all the way back on is the easiest way to write it, and that is exactly BUG-10 itself.

⚠️ The cache and the "in-flight" marker live in the **registry** (`nota_require_cache` /
`nota_require_loading`), not in globals: a plugin can legitimately overwrite the global `require` or even
`nota` (the paragraph next to §4.6 talks about the same thing), and the symptom of the cache being corrupted by a plugin is
"the same module is evaluated twice"—it only shows up when the module stores state.

⚠️ One **known deliberate non-goal**: module names must not be non-ASCII. The reason is not fussiness; it is that the error message would
be garbled along with it (`docs/11` §1.3.1).

⚠️ **The first real user was `plugins/stats/ticks.lua`, split out the same day** (the writing-statistics scale and "how to count writing").
It was chosen as the first not because it was urgent, but because it is **the only part of that plugin that does not touch state**: module load order, cross-file
upvalues, "will two files sharing one piece of state cross-contaminate"—these new problems have nowhere to hide on pure functions. After splitting it,
`main.lua` dropped from 1000 lines to 910 lines (the hard limit of `docs/08` is 1000; 900 is the warning line).

⚠️ The translation side of that module **cannot** be bound at module load time: `nota` does not arrive until `on_load`. So
in `ticks.lua`, `T` is first a stub that "returns as-is", replaced by `bind_text(f)`—**this is a
general rule for multi-file plugins** (module-level strings should not wait for `nota`; bind them after the method parameters come in), and do not treat it as a quirk of this one plugin
.

⚠️ **It was split twice more the same day** (`ledger.lua` 170 lines: the file-format half of `days.txt`;
`long.lua` 172 lines: the algorithm for the long-term ledger—how the window is defined, how the daily average is computed), and `main.lua`
finally stopped at 938 lines. Neither time **encountered a new problem**: the `require` mechanism was right the first time,
and this is exactly what was gained by using "the only part that does not touch state" as the first user.

⚠️⚠️ **But another pitfall was hit, unrelated to `require` itself**: on the day `ticks.lua` was split out,
**only it was added to** `PAIRS` of `tools/doc-sync-check.sh`; `ledger.lua` /
`long.lua` **were split out later the same day, and nobody came back to add them**—and gate ⑤ **only scans `src` and
`src-tauri/src`, and does not look at `plugins/` at all**, so no matter how those two are changed afterward, ② does not make a sound.
📌 **Rule**: add `PAIRS` **at the very step** of splitting the file; do not record it as "register them all later"
(this pitfall has already been made twice on the single plugin `plugins/stats`: on 2026-09-26 the whole plugin was missed in registration,
and on 2026-09-27 the two files split out were missed in registration). ⚠️ One piece of **bad news**: this is not something that can be cured by adding a "scan `plugins/`"
—`plugins/*/main.lua` is a wildcard; only `PAIRS` is item-by-item, and
**the gate cannot know how many `.lua` a plugin directory should have**. So it can only rely on people; writing it here is to let it
at least be read aloud somewhere.

⚠️ **Second user: `plugins/git/` (2026-09-29)**—the whole diff-preview block was moved to `diff.lua` in the same directory
(`main.lua` 997 → 789 lines + 270 lines). **No new problem was encountered**: `require`,
`bind_text`, and adding `PAIRS`—these three things just need to be copied from above; on the `main.lua` side only three lines of forwarding were added
(`local diff = require("diff")` + two `local 名 = diff.名`), and dozens of call sites
did not change a single character.

⚠️ One difference is worth recording: the diff blocks **are not pure functions**—they need `nota`, need to run `git`, and also need to read
that "is the diff showing or not" switch. So `diff.lua` leaves behind `local show_diff`, this piece of
**module-private state**, and `main.lua` only touches it through `diff.show()` / `diff.toggle()`. This and
"`T` waits for the method parameters to come in before binding" (the paragraph above) are the same kind of judgment: **the part moved out must be able to stand on its own**,
not "move the functions over while the state stays in `main.lua`"—that way the two files would forever have to be changed together.

⚠️⚠️ **2026-10-09: that very split planted a landmine ten days later** (`docs/07` BUG-73).
At split time, the four module-level declarations `show_diff` / `show_graph` / `picked` / `compared` were written in
**the same block**, and that block was deleted **as a whole**—only `show_diff` should have been moved along with it (it belongs to
the diff half), while the other three are still used in `main.lua`. **An undeclared name is not a syntax error**;
it is just a global assignment, and one Lua state per plugin (`lua/mod.rs::硬化的_lua`), the name
It doesn't crash into anything else, so it **looks completely normal**, and it holds up for ten days. The way it surfaces is when the user opens the commit tree:
`picked` was never assigned an initial value, and `#nil` immediately throws `attempt to get length of a nil value
(global 'picked')`, and the entire Git panel turns into a screen full of errors.
📌 Lesson: **When splitting files, what's easiest to lose isn't the code, it's the "declarations"**—moving code away leaves behind a name that "doesn't know
what it's talking about" (it errors on load, visible immediately), while moving declarations away **leaves nothing behind**, only a
global that happens to be `nil`, and it only blows up on the one path where it's used. ⚠️ So the "move state" step must be
**inventoried word by word**: which module-level names in this file am I still using?
⚠️ Both automations for this family live in the plugin repo `Nota-plugins/tools/` (see the
README there for how to run them; both are already wired into its `check.sh`): `git-panel-test.lua` (stub host, actually runs `on_load`
+ panel rendering + clicking the tree + selecting two + clearing + committing, **it goes red before the fix**) and
`undeclared-globals.lua` (statically scans for names that are "assigned without being declared", 16 `.lua` across four plugins).

⚠️ **Third user: `plugins/ai/` (2026-09-29)**—`main.lua` was 997 lines at the time, split by **responsibility**
into four parts: `util.lua` 107 (shared vocabulary: setting keys and defaults + `read_setting` /
`join_url` / `clip` / `trim` / `clean_error`), `chat.lua` 486 (conversation state + requests +
change blocks + several command bodies that **change state**), `panel.lua` 328 (renders the conversation as the right-side column of content blocks,
**read-only**), `main.lua` 271 (plugin shell). The split lines are "**who is read-only, who changes things**" and
"**who needs to touch the network**"—not a cut down the middle by line count.

📌 This one has one more **dependency-direction** consideration than the previous two: `panel.lua` also needs to read settings (the top of the panel
those three lines are it), and having `panel` go to `require("chat")` to get something called `read_setting` doesn't make sense
—that's settings, not conversation. So a `util.lua` was split out as shared vocabulary, and the dependency is **one-way**:
`chat` / `panel` → `util`. ⚠️ When splitting `require`, if "two modules both need the same thing" comes up,
first decide **who it belongs to**—if it truly belongs to neither side (like the setting keys here), start a separate one; don't force it into
one side and then make the other side depend on it in reverse.

⚠️ "State follows the implementation" is the biggest one on `chat.lua`: `chats` / `cur` / `next_id`
the three ledgers moved out together with `new_chat` / `switch_chat` / `drop_chat` (same as `diff.lua`'s
`local show_diff`), `panel.lua` doesn't touch them, it only goes through `chat.current()` / `chat.count()` /
`chat.at(i)` / `chat.cur_index()`, four accessors. **The four accessors are the cost of this split**,
but what it buys is that `panel.lua` truly holds no state at all.

⚠️⚠️ **The same batch also fixed a gap in the gate itself**: in `src-tauri/src/lua/tests.rs` that
`内置插件都能被_lua_编译` used to compile only **the one entry in the manifest** (`m.meta.entry`),
so a `end)` in the split-out `chat.lua` (which should have been `end`) was **all green** for it—that syntax error was
blown out by a hand-written smoke script. That day it was changed to scan **every `.lua` under the entire plugin directory**.
📌 Lesson: `require`'s sibling files **are invisible to any automated check except that one test case**
(①~⑧ don't scan `plugins/`, and `cargo check` / `tsc` don't even know Lua), so "the gate is all green"
doesn't mean "the split is correct". ⚠️ But that test case still **only compiles, doesn't execute** (`into_function()`), **it doesn't run `require`**.
That layer was filled in that day by **a newly added one**: `lua/tests.rs::多文件插件的_require_链真的跑得通`—
using the host's `装require` (not `package.path`, that thing doesn't exist at all in the sandbox) to evaluate each of the three plugins'
sibling modules one by one, so "module name misspelled", "circular dependency", "module-level statement touched `nota`"
these three categories now all go red. 📌 The division of labor between the two is recorded here: **the former handles syntax, the latter handles the chain**, don't merge them into one
(merging them into one becomes "you need a complete `nota` to run the syntax check", which is exactly what the former deliberately avoids).

⚠️ **The second split of the same plugin: `plugins/ai/` (2026-10-04, the batch for item 58 of `docs/07`)**—
four parts became **seven**. `chat.lua` was pushed to **977** lines by the "generate while displaying" batch (only 23 left from the hard line of 1000),
so it was cut again by function, the line being "**does it send HTTP**":

| New | Lines | What it handles |
|---|---|---|
| `request.lua` | 346 | **Sends one request**: assembling the spec, two fences, the whole-segment/streaming two paths, decoding the response |
| `store.lua` | 241 | Conversation **persistence** (`nota.data`, item 57)—⚠️ not split this time, it was **split long ago, only registered this time** |
| `scope.lua` | 175 | "AI-readable files" (item 61 (c))—same as above, split long ago |

After the split: `main.lua` 345 / `chat.lua` 682 / `panel.lua` 578 / `request.lua` 346 /
`store.lua` 241 / `scope.lua` 175 / `util.lua` 184. ⚠️ **The dependency direction is still one-way**:
`request` / `chat` / `scope` / `store` / `panel` → `util`；`chat` → `request` / `scope` / `store`。
the newly added edge (`chat` → `request`) has the same shape as `store`'s: **the depended-on part doesn't know about "conversation"**
(what `request` receives is just a message table, and what comes back is a reply).

📌 **The second split is cheaper than the first**, because these four things (`require` / `bind_text` / adding `PAIRS` / one-way dependency)
were all gone through once the first time—**this is the "first user" strategy paying interest for the third time**.
⚠️ But a **new pitfall that only appeared in this batch** was also hit: `request.lua` forgot `return M`.
Lua's `require`, when the module block returns nothing, records `package.loaded["request"]` as **`true`**,
so the `request.ask(...)` at the call site reports `attempt to index a boolean value`,
**and the error location is in `chat.lua`**—it looks like `chat.lua` has a problem.
📌 Criterion: **every newly split-out `.lua` must have `return M` at the end**, the symptom of missing it is
"another file reports an inexplicable type error".

⚠️ **The fifth writing-statistics one: `plugins/stats/cards.lua` (2026-10-04)**—it is once again the
**first user**: that `main.lua` was pushed to **1055 lines** by "changing the panel to the sports-watch layout" (breaking
the hard line of 1000), so following the old criterion (split out the **only section that doesn't touch state**) "② small-text data overview +
④ record card" was moved out, `main.lua` fell back to **985** + `cards.lua` 141.

📌 This one brings a **new** practice (none of the previous ones had it): those functions **need to read `main.lua`'s state**
(this round's word count, duration, phase, the long-term ledger), and `require` is **one-way**—the submodule depending back on
`require("main")` would be a cycle. The solution is **an explicitly passed-in `ctx` table**: `main.lua` builds
a fresh one each time it draws the panel (`card_ctx()`), the fields are all **values**, `cards.lua` is read-only, **not a single field is
written back**. ⚠️ This is the boundary of the criterion, don't read it loosely: **"read-only" is not "no state so you can make an exception"**—
if that table gets written, it becomes "state hidden in the parameters", and later nobody can find out who changed it.
📌 Order of judgment: **first see whether this section knows about state**—if it doesn't (`ticks`, `ledger`) just move it;
if it knows but is **read-only** (`cards`) pass in an explicit read-only table; if **both read and write** (`diff.lua`'s
`show_diff`) then **move the state along with the implementation**, and let it open its own accessors.

⚠️ Another **good thing** worth recording: this time `PAIRS` was **added at the "split" step itself**
(the `plugins/stats/cards.lua` line in `tools/doc-sync-check.sh`), the pitfall from the previous two times
(missing registration) did not recur this time.

⚠️ **The sixth writing-statistics one: `plugins/stats/share.lua` (2026-10-04, slightly later)**—the second cut
on the same day. After the first split (`cards.lua`), `main.lua` was 985, and adding the "Δt slider" cell
pushed it back to **1061**, so by the same ruler another section was picked: "**what's placed on this screen**"—the button table
(`TOGGLE` / `STOP` / `SHARE_BUTTONS`) + the fields of the two share cards + the long-term heatmap,
262 lines in total, `main.lua` dropped to **899**.

📌 **This is the second application of the `ctx` practice, and it also nailed its boundary down one more notch**:
`share.lua` needs to read far more than `cards.lua` (phase, two ledgers, window seconds, cumulative duration,
share scope…… 24 fields in total), and the rule wasn't loosened a single word—on the `main.lua` side there's a
`share_ctx()` that builds this table on the spot, `share.lua` is read-only. ⚠️ One place was **deliberately not moved**: the functions that compute the scale
(the hour markers in `ticks.lua`) are **not obtained through `require`**, but passed in as a function field
into `ctx`. The reason is that `require` is one-way—`share.lua` directly `require("ticks")` would also work,
but that would make "who depends on whom" invisible at the top of the file; passing it in writes the dependency into `share_ctx()`'s
table.
⚠️ Incidentally, a pitfall that was **actually hit**: after those functions in `share.lua` were moved over, `main.lua`
call sites all had to add the `share.` prefix, and **load-time ordering** went wrong again—`local sx = share_ctx()`
was originally written in the "share screen" branch, and it appears in the file **after** its first use, the symptom being
`share.lua:157: attempt to index a nil value (local 'ctx')`. **Moving that line above the branch**
fixed it. 📌 Criterion: **the submodule's `ctx` must be built before it's first used**, don't casually write it inside a branch.

### 5.10 2026-10-04: The host **writes** the settings file **on behalf of the plugin** for the first time

The `~/.config/nota/plugin-settings/<id>.toml` in §4.5 has always had only **one writer**—
the plugin itself calling `nota.settings.set`. What the writing-statistics Δt slider needs is "the host's UI (the 'Settings →
Extensions' page) writes, the plugin reads", so that day a second writer was added: the host's `nota_plugin_setting_set`
command.

📌 The two writers share **the same in-process table** (the registry `插件 id → Arc<Mutex<存储>>`), so
what the plugin itself `get` is exactly the number the user just dragged out on the settings page—**there's no "host writes first, plugin reads later"
timing pitfall**. ⚠️ Lock ordering: the registry lock is the **outer** one and **short-lived** (released immediately after acquiring), don't wrap it
around file I/O.
📌 After the host finishes writing it emits a `nota:plugin-panel` (`{ plugin, id: null }`), meaning "time to re-pull".
⚠️ This message is **only to make the UI refresh immediately**, it's not a cache-invalidation mechanism—the plugin side should anyway **read fresh
on every shot** (the Δt line in `docs/13` §14.4). ⚠️ Conversely: **don't start caching just because this message exists**,
that message only comes when "the user drags the slider", it doesn't come on plugin restart or when the file is hand-edited.
📌 How that cell is declared in the manifest (`[[settings]]`, what the host draws, where the value is stored, which places need changing) is written in
`docs/11` §2.5; the three disciplines between the two writers (lock ordering / "don't persist if the value hasn't changed" / key validation is

📌 **2026-10-10: The controls on that page went from one kind to three** (`range` / `text` / `toggle`)—the AI plugin's five settings (address / model / key / readable limit / generate-while-displaying) moved in, so the values the host writes down are **no longer uniformly numbers**: text is a TOML string, toggles are TOML booleans. ⇒ The plugin side reading settings must recognize these three shapes (`plugins/ai/util.lua::read_setting` was changed for this: the old string-only approach would make the "readable limit" and "generate-while-displaying" cells **silently fall back to defaults**—the UI drags the slider, the plugin computes with 20000, and there's not a trace on screen).
the single gate) is written in `docs/13` §10.1.

---

## 6. ⚠️ Runtime boundaries

This table is a "current-state list", not a TODO list—**every entry is a fact observable right now**.

| Item | Current state | What happens now |
|---|---|---|
| **Plugin and host in the same process** | Fact. `LuaPlugin` is just a struct in the host process | `os.exit()` in the plugin (**it's there**, §5.2) → **the entire Nota exits**. The plugin triggers one C-level crash → the host goes down with it |
| **Per-state Lua memory ceiling** | 64 MiB (`LUA_MEMORY_LIMIT_BYTES`) | Allocation past the ceiling returns `mlua::Error::MemoryError`; the plugin command fails and the host stays alive |
| **Per-entry VM instruction budget** | 10,000,000 instructions, checked every 10,000 VM instructions | Infinite loops in the main state, `coroutine.create` and `coroutine.wrap` fail with `extension execution budget exceeded`; the next host entry rearms the budget |
| **Module source ceiling** | 1 MiB per entry or `require` module | Oversized Lua source is rejected before parsing and cannot multiply into a large compiled chunk |
| **No permission prompt** | Installing a plugin pops no dialog | The capabilities in the manifest are only listed on the sidebar "Plugins" page (`docs/11` §6.2), **the user has to check it themselves**. ⚠️ Combined with §5, this list today still **underestimates** what the plugin can actually do |
| ~~**Uninstall not thorough**~~ ✅ **Settled 2026-09-25** | Disabling (`set_enabled(false)`) now **runs `on_unload` and throws away the entire Lua state**, and plugins disabled at startup don't get new state either (`LuaPlugin::disabled`) | The cost shifted direction: **re-enabling reruns `on_load`**, so `on_load` must be idempotent (`docs/11` §1.6.7) |
| **Plugin settings are plaintext** | `~/.config/nota/plugin-settings/<id>.toml`, 0600 | See §4.5. **This is a decision, not a debt**—it shouldn't be "fixed" into encryption |
| ~~`nota.http` / `nota.settings` are fake tables~~ | ✅ **Became real on 2026-09-24** | See the history in §4.4. Now only **runtime** constraints like "no traffic limit" remain: the plugin can keep sending requests, the host neither counts nor blocks |

⚠️ **Comparison with Folio's two locks**: Folio's Lua extension sandbox has memory and time locks.
Nota now has the equivalent Lua-level controls, implemented by the host rather than by an extension:

- memory is enforced by the Lua allocator through `Lua::set_memory_limit`;
- execution time is bounded in VM instructions rather than wall-clock time, so scheduling noise does not make results non-reproducible;
- the instruction hook is global to the state and is also installed on coroutine threads created through the standard `coroutine` table;
- every host entry rearms the budget: entry evaluation, `on_load`, command calls, panel renders and `on_unload`.

### 6.1 Quota ownership and reset points

Quotas belong to **one plugin state**, never to one extension package or one command. Dropping the `LuaPlugin`
drops the interpreter, allocator state and quota together. A command cannot consume another plugin's budget.

The budget resets when control enters Lua from Rust. `require` modules, `on_load`, callbacks and nested coroutines
executed inside that entry share the same remaining budget. This prevents a plugin from resetting the counter from Lua.

The VM budget does not interrupt a blocking Rust host function. Network, filesystem, package, panel-size and data
limits remain separate host-side controls; neither mechanism substitutes for the other.

---

## 7. Fault isolation: what's actually achieved now

These mechanisms **are actually in effect**; §5 doesn't mean the whole runtime is untrustworthy—
they are "error isolation", not "fault isolation" (§6). The difference matters.

| Mechanism | Where | Effect |
|---|---|---|
| Entry chunk runs under `eval()`, errors folded into `state = Failed(原因)` | `lua/mod.rs`'s `run_entry()` | Lua syntax error / `on_load` throws → this plugin marked red, **the host starts up as usual** |
| `load()` **doesn't return `Err`** | `lua/mod.rs`'s `LuaPlugin::load()` | One broken plugin shouldn't hang the whole startup flow. The reason is very practical (the "one broken plugin can't drag down startup" section of `src-tauri/src/plugin/mod.rs`): **turning one miswritten Lua script into "the app won't open" means the user can't even get to the UI to disable it** |
| `on_unload`'s errors are **only logged, not thrown** | `lua/mod.rs`'s `unload()` | The uninstall flow isn't stuck by one plugin's failure |
| Name-colliding plugins go through `rejected()`, no separate state created | `lua/mod.rs`'s `rejected()` | The two failures look the same to the UI (one red line + one reason) |
| Module table stored in **registry** rather than globals | the `nota_module` pair in `lua/mod.rs`'s `run_entry()`/`unload()`, the `nota_commands` pair in `api/mod.rs` | ⚠️ Reason: **a plugin can legitimately overwrite the global `nota`**, so the host's own stuff can't live under a name that can be borrowed |

### 7.1 ⚠️ But "recorded" ≠ "visible": plugin logs aren't printed by default (2026-09-25)

Two entries in the table above say "only logged, not thrown" (`on_unload` errors, `api/mod.rs`'s plugin manifest can't be read),
and the `nota.log.*` family has always written to stderr too—**since 2026-09-25 these all go through
a debug gate** (`src-tauri/src/log.rs`, no exceptions on the plugin side), **by default not a single line is output**,
it only exists when started with `NOTA_DEBUG=1`.

So readers of this file must remember one thing: **"the plugin didn't report an error" and "logging isn't on" look no different from the terminal**.

- The plugin's own `nota.log.{info,warn,error}` table **works the same** (signature, rendering rules as before,
see `docs/13` §2), what changed is only that **by default it isn't persisted anywhere**;
- Therefore **plugins shouldn't use it as a user prompt**—it was never visible to users (only to stderr),
and now by default it's invisible to developers too. To speak to the user, go through `nota.ui.notify`;
- None of the paths the user can see have changed: plugin load failure is still the red line on the sidebar "Plugins" page
(`plugin/types.rs::PluginInfo.state`), command failure is still `NotaError`'s plain language.

⚠️ Why separate "error isolation" and "log visibility": these are **different problems**—
the former guarantees "one broken plugin doesn't drag down the host" (the mechanisms in this section), the latter decides "does anyone know when something breaks".
The gate changes the latter, **it doesn't weaken the former**.

⚠️ **Where the boundary of "error isolation" is**: `pcall` can catch Lua's `error()`,
Can catch `attempt to index a nil value`, **cannot catch** `os.exit()`, native aborts, or allocations made outside the Lua allocator,
C-layer abort. The reason the items in §6 are "not implemented" rather than "won't happen" is precisely this boundary.

📌 **Development-time hot reload (2026-11-01)**: After the developer enables "Lua extension self-refresh" in developer mode,
the host watches the plugin directory and constructs a new Lua state after a file is saved. The old instance is replaced only if the new state loads successfully;
on failure, the old instance continues to serve. A successful replacement runs the old `on_unload`, reclaims that plugin's dev server and
editor preview, then publishes `nota:plugin-reloaded` and `nota:plugin-panel` refresh events.

---

## 8. Wrapping Up with One Diagram

```
                  宿主进程（Nota）
  ┌─────────────────────────────────────────────────────────┐
  │  Tauri / 前端 WebView / 文档 / 设置                       │
  │                                                          │
  │   ┌── 插件 A ─────────────┐   ┌── 插件 B ─────────────┐   │
  │   │  Lua 状态（独立）      │   │  Lua 状态（独立）      │   │
  │   │   ├ nota.*  ←按能力装配│   │   ├ nota.*            │   │
  │   │   └ io/os/package      │   │   └ io/os/package      │   │
  │   │      ↑ ⚠️ 谁都在（§5）  │   │      ↑ ⚠️ 谁都在（§5）  │   │
  │   └───────────────────────┘   └───────────────────────┘   │
  │        ↑ 隔离成立 ✅              ↑ 隔离成立 ✅             │
  └─────────────────────────────────────────────────────────┘
        ⚠️ 但"宿主递出去的手"（nota.*）≠"插件能拿到的能力"（io/os 全在）
        ⚠️ 也没有内存锁、没有时间锁、没有独立进程
```

**One-sentence summary of the current state**: **Fault isolation exists; security isolation does not yet.**
`docs/11`'s capability table is correct when read as "host API visibility," but **ahead of its time** when read as a "permission list."

## 7. Table bridge boundary

The table bridge is a narrow capability boundary. Extensions receive a source
snapshot and may return only temporary display values, one batch write intent,
or localized context actions.

Snapshot callbacks run while the plugin host is locked, as with command
dispatch. They publish intent through separate state, so display and edit
messages can still reach the frontend. The host validates A1 references and
table bounds; the frontend applies edits through ProseMirror.

Setting locks are persisted in `plugins.toml`. The host writes the user's prior
value before forcing the declared value and restores it when the owner stops.
