# 13 · Lua API Reference

> Last synced: 2026-12-06
>
> **This is the reference manual**: table by table, function by function—signatures, parameters, return values, and **what actually happens on failure**.
>
> - "How to write a plugin / capability table / manifest fields / language negotiation" = **`docs/11-writing-a-plugin.md`**
> - "Why it is designed this way / where the sandbox boundary is drawn" = **`docs/12-plugin-runtime.md`**
> - Implementation = **`src-tauri/src/lua/api/`** (`mod.rs` is the `nota` table itself,
>   `document.rs` / `fs.rs` / `git.rs` / `ui.rs` / `http.rs` / `settings.rs` /
>   `diff.rs` / `unified_diff.rs` / `i18n.rs` / `devserver.rs` are the **ten sub-tables**)
>
> ⚠️ **As of 2026-10-09, the source code of those four built-in plugins is in another repository** (`Nota-plugins`, at the same level as the main repository):
> wherever this document writes `plugins/<id>/…` (including the entire §14 section that uses writing statistics as an example),
> it **refers to a path in that repository**, not in this repository. For how the host finds them, see `docs/11` §1.1.
>
> All signatures, constant values, and error texts are **copied verbatim from the code**, with `file:line` provided.
> Three real examples are in §14 (`plugins/git/main.lua` / `plugins/ai/main.lua` / `plugins/slidev/main.lua`).
>
> ⚠️ **Before 2026-09-24, only four sub-tables were real**: `nota.http` and `nota.settings`
> were each an empty shell that "throws 'not yet implemented' on every call". Now all ten are real (§9 §10 §11 §12 §13),
> and the empty-shell `not_implemented()` and its metatable have been removed.

📌 **2026-12-06 identifier-normalization pass**: internal host implementation
names behind the Lua API were reformatted and semantically renamed. Every public
Lua namespace, function name, argument order, return shape and capability
boundary documented below is unchanged.

---

## 0. Before reading: six general rules

### 0.0 Execution budgets

Every plugin state has an independent **64 MiB Lua allocation limit**. Each host entry also starts with a fresh
**10,000,000 VM-instruction budget**, checked every 10,000 instructions. The entry budget covers `require`, `on_load`,
command calls, panel rendering and `on_unload`; coroutine threads created through `coroutine.create` or
`coroutine.wrap` share the same budget.

Exceeding either limit fails the current host call. It does not silently truncate data or reset the plugin.
An oversized Lua source file is rejected before parsing. The limit for the extension entry and each `require` module is
1 MiB. See `docs/12-plugin-runtime.md` §6.1 for ownership and reset rules.

### 0.1 Calling conventions

| Form | Example |
|---|---|
| Positional parameters | `nota.log.info("开始")`, `nota.event.emit("git:status", t)` |
| A single table as the argument | `nota.git.run({ "add", "-A" })`, `nota.ui.register_panel({ id = "git" })` |
| A single table as the argument (optional) | `nota.git.diff(true)`; `args` in `nota.command.register("x", function(args) … end)` |

⚠️ **No named parameters, no overloading, no `nil` placeholder for skipping arguments**. To omit an argument you must write
`function(args)` to take a table—that is how `plugins/ai/main.lua:80-82` takes `args.scope`.

### 0.2 ⚠️ Failure has **two completely different channels** (the second lesson in writing plugins)

| Channel | When | How the plugin handles it |
|---|---|---|
| **Throw a Lua error** | **The plugin itself is wrong**: passed a forbidden argument, wrong argument type, duplicate command name, capability not requested | Do not `pcall` it. This is a development-time bug and should be exposed directly (`docs/11` §6.4 only requires fallback handling for **environment-class** calls) |
| **Return a `code ~= 0` result table** | **The environment does not support it**: no workspace open, directory is not a git repository, git not installed | **Handle normally**, and tell the user the reason in `stderr` |

This dividing line is the body of the comment at `src-tauri/src/lua/api/git.rs:29-41`, and was **written down only after a problem occurred**
(see §7.3 for the consequences of disguising it). Except for `nota.git`, the **read failure** of `nota.fs` also goes through the first channel
(throws `读文件失败 …`).

### 0.3 Error messages are always plain Chinese

All `Display` of `NotaError` are written in plain language (the `src-tauri/src/error.rs:1-5` convention),
folded into `mlua::Error::RuntimeError` via `lua_err()` (`api/mod.rs:32-34`).
So the string caught by `pcall` in a plugin can be **shown directly to the user**, without wrapping it in another layer of explanation.

⚠️ Conversely: **errors thrown in Lua also have a chance to reach the user**.
When a command callback throws an error, the host wraps it as `Lua 出错（插件 {id}）：{message}`
(`error.rs:44-48`)—so writing `error("没有找到配置文件")` is far better than `error("nil")`.

### 0.4 Which tables exist depends on the manifest

⚠️ **It is not "every table exists, and calling reports no permission"**. A sub-table whose corresponding capability was not requested **does not exist at all** (`nil`).
For the criteria item by item, see `docs/11` §3.4; for the multiplicative relationship of the two layers in `nota.ui`, see §8.4.

### 0.5 How Lua values become things the frontend can see

Both the payload of `nota.event.emit` and the return value of a command go through `lua_to_json()`
(`api/mod.rs:217-248`). Rules:

| Lua value | Becomes |
|---|---|
| `nil` | `null` |
| `true` / `false` | Boolean |
| Integer / float | Number (`NaN` / `inf` → `null`, because JSON does not have them) |
| String | String |
| **Table**: `raw_len() > 0` (has consecutive integer keys `1..n`) | **Array** |
| **Table**: otherwise | **Object** (⚠️ **only string keys are accepted**; non-string keys are **silently dropped**) |
| Others (function / userdata / thread) | The **debug string** of `format!("{other:?}")` |

⚠️ Two practical corollaries:
1. **Do not put `function` into the payload**—it will not error; it will become a string like
`Function(0x7f…)` and be sent to the frontend, and the problem only surfaces when the frontend renders it.
2. **A table that has both an array part and a dictionary part** takes the array path, and **the dictionary half is lost**.
For a table like `{ is_repo = true, entries = {...} }`, `raw_len()` is 0 (there is no `[1]`),
so it takes the object branch—`plugins/git/main.lua:110` and `:119` (the two places in `is_repo`)
are exactly this shape, and that is fine.

⚠️ One more thing that is not part of this conversion but equally needs attention: **there is no async, no coroutine API**.
A single `nota.*` call is synchronously blocking.

⚠️ This used to also say "**there is no `require`**, so splitting into multiple files is impossible"—**that no longer holds as of 2026-09-27**:
the sandbox has gained a `require` that only looks for `.lua` within the plugin's own directory (§0.7). What remains unchanged is
"no async": `nota.*` are all synchronously blocking, and multiple files cannot change that.

### 0.6 ⚠️⚠️ Variable names are always ASCII; Chinese is only allowed in comments and strings

**This is not a style suggestion; it is the dividing line for "whether the plugin can load".**

Lua identifiers only recognize `[A-Za-z_][A-Za-z0-9_]*`: the `lislalpha` in lexical analysis uses C's
`isalpha`, and the UTF-8 bytes of `键` (`0xE9 …`) are **not letters under any locale**.
So `local 键_密钥 = "api_key"` is a **syntax error**:

```lua
local 键 = 1     -- ✗ 语法错误，整份插件加载失败
local key = 1    -- ✓
local 说明 = "密钥"  -- ✓ 字符串里的中文随便写
-- 注释里的中文也随便写 ✓
```

**The cost is asymmetric**: Lua reports `<name> expected near '<\233>'`,
and seeing that message makes it hard to think "it is because a Chinese variable name was used", while the symptom is that **the panel and the menu both disappear**
(`on_load` never even runs). This repository encountered this once on 2026-09-24—
**not a single line** of the two built-in plugins had ever executed, yet the code looked "finished".

**A way that does not rely on memory**: there is a test case in `src-tauri/src/lua/mod.rs`
(`内置插件都能被_lua_编译`) that compiles each `plugins/*/main.lua` one by one.
For plugins written outside the repository, check with `luac -p your-plugin/main.lua`—
`lua -e "assert(loadfile('main.lua'))"` is equivalent, and only one command is needed.

⚠️ This rule **only** governs names. Lua allows Chinese comments, strings, and string field names
(`{ label = "提交信息" }`, whose key is the ASCII word `label`); new code comments inside the Nota repository
still follow the project convention of using concise English.
⚠️ Writing it as `t.中文键` does not work either: that is syntactic sugar, and `名字` in `t.名字` is also an identifier.

### 0.7 `require`: the plugin's own multiple files ✅ (as of 2026-09-27)

There **is a `require`** in the sandbox, but it is installed by the host (`lua/mod.rs::装require`),
and **only recognizes `.lua` within the plugin's own directory**:

```lua
local chart = require("chart")      -- <插件目录>/chart.lua
local 色    = require("ui.palette")  -- <插件目录>/ui/palette.lua（`.` = 目录分隔）
local kit   = require("kit")         -- <插件目录>/kit/init.lua
```

| Difference from the real `require` | Consequence |
|---|---|
| Only recognizes `.lua` (**a .so can never be obtained**) | Plugins may not have C extensions—that would be a way to bypass the entire sandbox |
| Only within the plugin's own directory (the same measure as `nota.fs.*`) | `require("/etc/passwd")` and `require("../别的插件/x")` error out immediately; **plugins cannot `require` each other** |
| No `package` / `package.path` | The search path is fixed (only the two forms above), and plugins cannot change it |
| Circular require **errors** (not a stack overflow) | The error directly says "`x` required itself again during evaluation" |
| Module names **must be ASCII** | The same reason as §0.6, but worse here: **the error message itself becomes garbled** |

⚠️ **A module is evaluated only once**, and the second time you get **the same table** (not "a table that looks the same")—
the semantics of the real `require`. So state stored in a module (caches, registries) stays alive across calls,
and can be used with confidence. A module that returns nothing is, per the old rule of the real `require`, **treated as `true`**.

⚠️ **`.so` / `package` / `io` / `os` / `debug` none of them came back**: what was added is **one function**,
not that standard library (`docs/12` §5.9 has this account).

⚠️ **Every split-out `.lua` must be added to `PAIRS` of `tools/doc-sync-check.sh`** (at the "split"
step): that gate only scans `src` and `src-tauri/src`, and **does not look at `plugins/`**; plugins rely entirely on that table
being written item by item, and the gate cannot know by itself "how many `.lua` a plugin directory should have". In writing statistics this pitfall was hit twice
(the whole directory was left unregistered + the two split-out files were left unregistered); the full account is in `docs/11` §1.3.1.

---

## 1. Identity (always available)

These three items are available without requesting any capability (`api/mod.rs:41-43`).

| Field | Type | Value | Source |
|---|---|---|---|
| `nota.version` | string | The version of the **host application**, currently `"0.1.0"` | `env!("CARGO_PKG_VERSION")`, fixed at compile time |
| `nota.api_version` | string | The **API version**, currently `"v2.8"` | `NOTA_PLUGIN_API_VERSION` |
| `nota.plugin_id` | string | The id declared in the manifest **verbatim** (`"nota.git"`, **not normalized**) | Manifest |

⚠️ Three "versions" need to be distinguished: the `api` field and `nota.api_version` in the manifest are **the same thing** (ABI),
`nota.version` is the version of the **application**, and `version` in the manifest is the version of **the plugin itself**.
For details, see `docs/11` §4.4.

⚠️ `nota.plugin_id` and the id in the event channel **are not the same string**:
`nota.git` is `nota-git` in the channel (§4.1).

---

## 1.1 `nota.assets` (always available, read-only)

The plugin's bundled JSON, templates, and other text resources are read through here:

```lua
local text = nota.assets.read("profiles/modern-vim.json")
local profile, why = nota.json.decode(text)
```

- Paths can only be **relative paths within the plugin installation directory**; absolute paths, `..`, and symlinks that escape the directory are all rejected.
- Read-only, no writing provided; a single file is capped at 1 MiB.
- Does not read the user workspace. Workspace files can still only go through `nota.fs`.
- Adding this member does not change `nota.api_version = 2`; it does not expand access to user data.

---

## 2. `nota.log` (always available)

```lua
nota.log.info(msg)
nota.log.warn(msg)
nota.log.error(msg)
```

| Parameter | Type | Description |
|---|---|---|
| `msg` | **Any Lua value** (`mlua::Value`) | Only one parameter |

**Return value**: none.
**Failure**: cannot fail—the return value of `eprintln!` is discarded (the `nota.log` family of `api/mod.rs`).
**Where it goes**: the host's **stderr**, prefixed with `[nota:<插件 id>]` + level:

```
[nota:nota.git] INFO 开始刷新
[nota:nota.git] WARN 首次刷新改动失败：...
```

⚠️ **By default not a single line is printed** (as of 2026-09-25): this family and the host's own logs go through **the same debug gate**
(`src-tauri/src/log.rs`), and **can only be seen when started with `NOTA_DEBUG=1`**. So:

- When writing plugins, **do not** expect `nota.log.*` to let the user see anything—it has never been visible to users
(it only goes to stderr), and now it is **not visible by default either**;
- To speak to the user, use `nota.ui.notify` (§8.1)—but that requires the `ui.notify` capability;
- When debugging yourself, open the gate first; `docs/06` §3.1 is that manual.

The rendering rules of `msg` (`value_to_text()`, `api/mod.rs`):
`nil` → `"nil"`, boolean → `true/false`, integer/float → decimal, string → verbatim,
**other types → the debug string of `format!("{other:?}")`**.
⚠️ When the gate is closed, this rendering **is never called at all** (the arguments of the `日志!` macro do not enter formatting),
so it will not be a performance burden.

⚠️ **The second argument is not printed**: `nota.log.info("a", "b")` only outputs `a`.
To concatenate strings, use `..` yourself (`tostring()` values that may be `nil` first).

---

## 3. `nota.command.register(name, fn)` (always available)

```lua
nota.command.register("refresh", function(args) … return { ok = true } end)
```

| Parameter | Type | Description |
|---|---|---|
| `name` | string | Command name. **An empty string is rejected** |
| `fn` | function | Callback. **Takes one parameter `args`** (the JSON sent from the frontend converted to a Lua value) |

**Return value**: none.
**Failure**: both cases **throw a Lua error** (`api/mod.rs:141-152`).

| Case | Exact error text |
|---|---|
| `name == ""` | `命令名不能为空` |
| A command with the same name is already registered | `插件 {id} 重复注册命令 \`{name}\`` |

⚠️ **Overwriting a same-named command is deliberately an error** (`api/mod.rs:148-152`): it is most likely a copy-paste that missed an edit,
and silent overwriting would make people spend a long time debugging "clicking it runs another function".
**No conflict between two plugins**—the command table is one per plugin (`api/mod.rs:119-121` is stored into
the registry's `nota_commands`).

**When the callback is invoked**: `f.call::<Value>(args)` (`lua/mod.rs:359-374`)—
**just one parameter**, and **the return value is serialized back to the frontend** (the rules in §0.5).
Throwing an error inside the callback → the host wraps it as `Lua 出错（插件 {id}）：{message}`.

⚠️ **Registration timing**: any time is fine (including at the top level of the chunk), but registering only in `on_load` is the most reliable—
`on_load` If one error is thrown, the entire plugin is judged as failed, and at that point even the commands that were registered cannot be called (`docs/11` §5.4).

⚠️ **When the frontend calls a command, it must pass the `plugin` parameter** (the registrant's id): a command name is unique only **inside the plugin**.
Inferring which plugin it is from the command name means that when two plugins have the same name, it will **silently call the other plugin** (`docs/11` §7).

---

## 4. `nota.event` (always available)

```lua
nota.event.emit("git:status", { is_repo = true, branch = "main", entries = {} })
```

| Parameter | Type | Description |
|---|---|---|
| `name` | string | Event name; **the latter part is defined by the plugin itself** |
| `payload` | any Lua value | Goes through `lua_to_json` (§0.5) |

**Return value**: none.
**Failure**: invalid event names throw before dispatch; a Tauri frontend emit failure is returned as a Lua error. Plugin subscribers receive delivery through the independent event bus.

### 4.1 ⚠️ Channel name = `plugin:<归一化 id>:<name>`

```rust
let channel = format!("plugin:{plugin_id}:{name}");   // api/mod.rs:180
```

Here `plugin_id` is not the literal string from the manifest, but the version that has gone through `channel_id()`
(`manifest.rs:251-261`): **non-alphanumeric characters (except `-` and `_`) are mapped to `-`**.
Therefore:

| id in the manifest | Prefix of the event name |
|---|---|
| `nota.git` | `plugin:nota-git:` |
| `my_plugin` | `plugin:my-plugin:` |
| `git` | `plugin:git:` |

⚠️ **Why normalization is mandatory**: Tauri event names **do not accept dots** (only alphanumerics and
`-` / `/` / `:` / `_` are allowed); sending it as-is yields a message
`only alphanumeric, '-', '/', ':', '_' permitted for event names`。
This is the scene of **BUG-3**—it belongs to the "**loads successfully, silently fails**" category:
everything looks normal in the plugin list, and the error only appears the first time an event is sent (the lesson from `docs/07` §2).

⚠️ **Normalization causes name collisions**: `nota.git` and `nota-git`, two valid ids, occupy the same channel,
so `discover()` will **directly judge the later one as a load failure** (`docs/11` §1.4).

### 4.2 Plugin subscriptions and host events

```lua
local subscription = nota.event.on("host:document-activated", function(payload)
  nota.log.info("active document " .. tostring(payload.id))
end)
nota.event.off(subscription)
```

`nota.event.on(channel, callback)` accepts an exact channel beginning with `plugin:` or `host:`. A plugin may keep at most 64 subscriptions. `nota.event.off(id)` returns `true` when a subscription existed and unsubscribes the worker only if no other handler still uses that channel.

Host channels currently published are:

| Channel | Payload |
|---|---|
| `host:document-opened` | `{id, path}` |
| `host:document-activated` | `{id}` |
| `host:document-closed` | `{id}` |
| `host:workspace-changed` | `{path}` or `null` |
| `host:settings-changed` | `{}` |
| `host:read-only-changed` | `{readOnly}` |

The event bus delivers to subscribed workers asynchronously. `nota.event.emit` sends to both plugin subscribers and the frontend event channel. `plugin:*` and `host:*` are public collaboration channels; do not put secrets in payloads.

### 4.3 `nota.timer` (always available)

| Function | Behavior |
|---|---|
| `nota.timer.after(ms, callback)` | Run `callback()` once after `ms` milliseconds. Returns a timer id |
| `nota.timer.every(ms, callback)` | Run `callback()` repeatedly. Returns a timer id |
| `nota.timer.cancel(id)` | Cancel one timer; returns whether it existed |

Delays must be 10 ms through 86,400,000 ms (24 hours). Each plugin may keep at most 32 active timers. Callbacks run on the plugin worker, not on the UI thread, and each callback rearms the 10,000,000-instruction execution budget. Disabling, reloading or uninstalling a plugin discards all of its timers.

---

## 5. `nota.document` (requires `document.read` or `document.write`)

⚠️ Two levels of checks: the **table** requires `read | write` (`api/mod.rs:94`);
**the members in the table** are each checked again (in `document.rs`, one `if` each for read and write).
Therefore, a plugin that requests only `document.read` gets a `nota.document` that does **not** have the `set_text` member.

Writing uses `nota:document-edit` intents. `set_text` / `append_text` synchronize the mirror and emit `replace-all`; `insert_at_cursor` does not touch the mirror and emits `insert-at-cursor`. The frontend commits one real ProseMirror or CodeMirror transaction for either operation.

### 5.1 Read (`document.read`)

| Function | Returns | When there is no active document |
|---|---|---|
| `nota.document.get_text()` | string | **`""`**（`document.rs:32-37`） |
| `nota.document.get_path()` | string \| **nil** | **`nil`**（`document.rs:42-47`） |
| `nota.document.get_title()` | string | **`""`**（`document.rs:51-56`） |
| `nota.document.get_revision()` | integer | **`0`**（`document.rs:60-65`） |
| `nota.document.is_dirty()` | boolean | **`false`**（`document.rs:69-74`） |
| `nota.document.stats()` | table | A snapshot of an **empty document**: `chars=0` / `words=0` / `lines=0` / `revision=0` / `path=nil` (⚠️ `clock_ms` **is still provided**, see below) |
| `nota.document.get_selection()` | table \| **nil** | **`nil`** (⚠️ **different** from the entries above, see below) |

⚠️ **`get_selection()`'s `nil` is not the same thing as the "empty values" above**:
* `nil` = **I don't know**—there is no active document, **or** the editor has not reported yet (just opened, editor not mounted yet);
* `{ text = ""; empty = true }` = I know; the cursor is a point and nothing is selected;
* `{ text = ""; empty = false }` = I know; an **atomic element** (image, formula) is selected.

⚠️ So **do not use `text == ""` in place of `empty`**: in the latter two cases `text` is empty,
and `text` cannot distinguish them, while the code paths they should take are exactly opposite. ⚠️ `nil` and an empty table also **must not be conflated**—
if they are merged into one, the plugin cannot decide "whether to fall back to `get_text()` and compute it itself."

⚠️ **Reads never throw**: when there is no active document, give "empty" rather than an error. This is deliberate—
"asking a question that cannot be answered right now" and "exceeding authority" are two different things; the former should not make the plugin throw,
otherwise checking state in `on_load` would turn into "plugin load failure" (the same lesson as §7.3).

⚠️ **What `revision` is for**: a monotonically increasing integer; in `sync()` it only
`+1` **when the text has actually changed** (`document/mod.rs:220-230`). Plugins use it to determine "is what I saw last time still the current one?"
⚠️ It is **not** the document's global version number; it belongs to this document itself.

⚠️ **`stats()` was added for plugins that "need to compute speed"** (2026-09-26; the first user was
`plugins/stats`). It provides six things at once:

| Field | What it is | When the document is empty |
|---|---|---|
| `chars` | **Code point count** (`chars()`), the same measure as the "N characters" in the status bar (the frontend is `[...text].length`) | `0` |
| `words` | **"Characters/words" count** (added 2026-09-27): **one Chinese character counts as 1 + a run of consecutive English letters/digits counts as 1 word** (`document.rs::词数`) | `0` |
| `lines` | Number of `split('\n')` paragraphs | **`0`** (⚠️ not 1—an empty document has no lines) |
| `revision` | Same as `get_revision` | `0` |
| `path` | Same as `get_path` | `nil` |
| `clock_ms` | Milliseconds since Nota started | **Still provided** (it is a process clock, unrelated to whether there is a document) |

⚠️ **`clock_ms` is the only one of these six that "could not originally be obtained"**: in the sandbox there is **no `os`**
(removed by `lua/mod.rs`'s hardening list), so plugins previously could not obtain **time in any form**—
and this is exactly the origin of the item in `docs/13` §13.3a about "the probe conclusion is cached, and the plugin itself cannot override it."
Add a `stats()`, rather than **opening a `os.time` for the sandbox**: opening `os` also opens
`os.exit` and `os.execute` (the table in `docs/12` §6), and the cost is far more than one timestamp.

⚠️ It is a **monotonic clock** (from `Instant`), **not wall-clock time**: what plugins have always needed is only
"how much time passed between two points," whereas wall clocks get adjusted by time sync, time zones, and daylight saving time (the difference can even be negative,
and the plotted curve runs backward). The name deliberately **is not `now`**—that would make people think it can be used to display "what time it is now."
⚠️ The starting point is the **single process-wide instance** in `OnceLock` (taking the current `Instant::now` as zero each time
makes the difference computed from two calls meaningless).

⚠️ It counts **the backend mirror** (the copy pushed up by the frontend `nota_doc_sync`), not the file on disk;
moreover, the frontend path has a **500ms debounce**, so this number lags by at most half a second. That is enough for "sample once per second,"
but do not use it as "which character the user has typed up to right now."

### 5.1a `chars` and `words` are two different things (2026-09-27)

⚠️ **Why there is a second length field**: that day the user specifically said, "**Note: if it is English, words must be counted**"
—the `chars` measure is correct for Chinese but **wrong** for English: `hello` is 5 "characters,"
so writing one English sentence inflates the reading four or five times, and "characters/minute" is meant to be shown to people.

`words`'s rule is **deliberately just one rule** (no tokenizer, no dictionary, no token counting—the user explicitly said
"if the token splitter takes too much code, then don't use it"):

| A segment of input | Counts as |
|---|---|
| Consecutive ASCII letters/digits (`hello` / `Nota2`) | **1** |
| An ASCII apostrophe within it does not split the word (`don't`) | **1** (not 2) |
| All other **non-whitespace** characters (Chinese characters, full-width punctuation, emoji) | **1** each |
| ASCII punctuation and whitespace | **0** (`Hello, world!` is **2**) |

⚠️ **Three known inaccuracies** (deliberate; before changing them, read the top of `document.rs::词数`):
hyphens **split words** (`well-known` counts as 2) / non-ASCII punctuation such as em dashes and curly quotes **counts as 1** /
code and URLs are not recognized (`https://a.b/c` will be split into several words).

⚠️ **`chars` has not been deleted**: it is still the sole source of the "code point count" quantity (after `plugins/stats` was replaced with
`words`, it temporarily has no other consumers, but it is a general quantity, not a dedicated opening made for one plugin).
⚠️ **Do not display the two mixed together**: on the same UI area, either use all "characters/words" or all "N characters."


The frontend synchronizes `nota_doc_set_active` and flushes the live editor text before plugin commands and panel renders, so the normal UI entry points return the document the user is viewing. Direct calls that bypass those entry points can still observe the debounced mirror; use `get_revision()` and the optional expected revision when a stale snapshot must be rejected.

### 5.2 Write (`document.write`)

| Function | Parameter | Returns | Failure |
|---|---|---|---|
| `nota.document.set_text(text, expected_revision?)` | string, optional integer | none | No active document, read-only mode or revision mismatch throws |
| `nota.document.append_text(tail, expected_revision?)` | string, optional integer | none | Same as above |
| `nota.document.insert_at_cursor(text)` | string | **boolean** | Returns `false` when not sent; read-only mode throws |

**Side effects (only for `set_text` / `append_text`)**: after modifying the backend mirror, emit:

```json
{ "id": <document id>, "op": "replace-all", "text": "<complete text>", "origin": "plugin" }
```

The frontend cancels queued synchronization and applies the replacement as one undoable transaction. The optional `expected_revision` must come from `get_revision()` or `stats().revision`; omitting it preserves the single-argument v2.6 API shape.

Whole-document replacement is now undoable in one step. For "insert a sentence at the cursor", use `nota.document.insert_at_cursor(text)`: it does not modify the mirror and lets the editor commit a real transaction, preserving undo, cursor and scroll position.

⚠️ But **plugins still cannot obtain the cursor offset**; this is **deliberate**: the Markdown character offset coordinate system
**does not exist** at block boundaries (inserting text at the start of a list item adds `- `, and inserting text between two paragraphs adds a blank line),
so if it were provided, it would certainly be used to splice incorrectly. The measurement is pinned in the third group of `tests/caret-snapshot.test.ts`,
and the design explanation is in `docs/05` §5.2b. **If you want to change the body text, submit an intent; do not splice strings yourself.**

⚠️ **Except for "insert a paragraph," nothing else exists yet**: replacing a selection, surrounding a selection, and deleting by offset are all absent—
the `op` field is reserved for the future (when the frontend encounters an unknown `op`, it will **drop it** and will not force `text` as an insertion).
The `plugins/ai/main.lua:108-116` style of "read the full text, splice it yourself, then `set_text`" is still correct
for **whole-document replacement** cases (in append mode, first check whether the last character is `\n`, then decide how many blank lines to add),
but it should not be used for "insert a sentence at the cursor."

⚠️ **There is one step in `sync()` worth knowing**: it re-derives the title from the body
(`document/mod.rs:228` calls `derive_title`), and sets `dirty` to `true`.
So when a plugin writes the document once, **the tab title may change along with it** (in cases where the first `# ` heading in the body changes).

⚠️ `append_text` still reads the full mirror, appends in memory, synchronizes it, and emits a replacement. For large documents this remains O(full text) per call.

---

## 6. `nota.fs` (requires `fs.read` or `fs.write`)

⚠️ The table requires `fs.read | fs.write` (`api/mod.rs:94`); `read` / `exists` / `list` /
`root` / `relative` / `open` belong to
`fs.read`, and `write` / `remove` belong to `fs.write` (the two `if` starting from `fs.rs:27-28`).

### 6.1 ⭐ Fence: this is the host's **only** security boundary

The file header of `fs.rs:1-14` says it very directly: "**This is the only security boundary in this repository; it cannot rely only on 'looking right'**."
All adjudication is in `resolve_in(root, given)` (`fs.rs:117-167`)—**a pure function, not dependent on Tauri**,
so it has 5 unit tests (`fs.rs:169-233`).

**Three steps, none may be omitted**:

| Step | What it does | Original error text rejected |
|---|---|---|
| ① | **Must be a relative path**. Absolute paths are always rejected | `nota.fs 只接受工作区内的相对路径，收到绝对路径 \`{given}\`` |
| ② | **`..` is resolved segment by segment before being handed to the filesystem** (using only `canonicalize` cannot block the "write a new file" path); if `..` pops past the stack bottom, it means it escaped | `路径 \`{given}\` 跑到工作区外面去了` |
| ③ | **Compare the normalized result once more** to prevent symlinks. If the file does not exist yet (new file), fall back to comparing the **parent directory** | `路径 \`{given}\` 经符号链接指向了工作区外面` |

(Division of labor between ② and ③: ② handles paths that "do not yet exist", ③ handles paths that "already exist, but some middle segment is a symlink".
`fs.rs:6-8` explains why ② is necessary: without it, `fs.write("../../.bashrc", …)`
slips out right through the gap of "the file does not exist".)

**Which tree is the root of the fence** (changed 2026-10-10):

**Workspace root → if no workspace is open, fall back to the directory containing the active document** (`fs.rs::工作根` / `挑根`),
**the same shape** as that `working目录` in `nota.git`. ⚠️ This fallback was added because a user reported
"**cannot find workspace**" (with a screenshot of the AI panel: they had directly opened a `.md` without "opening a folder",
so the "files readable by AI" list showed nothing) — **the document's directory is exactly the one the user just opened by hand**,
which is the same boundary as `nota.git` allowing commands to run inside it; the fence itself is not relaxed by a single word (it still only accepts relative
paths, and `..` and symlinks are still rejected as before).

**When neither exists** (no folder open, **and** the document has never been saved to disk):

```lua
nota.fs.read("a.md")
-- 抛：没有工作区、当前文档也没存过盘，nota.fs 不可用
```

⚠️ Note that this is still a **rejection**, not a relaxation — when "not even a single directory can be pointed to", relaxing would mean abandoning the fence.

The 5 test cases pin down exactly these four: `普通相对路径能过`, `点开头的清除掉但不越界`,
`绝对路径直接拒`, `用点点爬出去要拒` (including "looping around inside is legal"),
`符号链接指向外面要拒`.

### 6.2 Functions

| Function | Capability | Returns | Failure |
|---|---|---|---|
| `nota.fs.read(path)` | `fs.read` | string (full file contents) | Path adjudication fails → throws (one of the three messages in §6.1); cannot read / not valid UTF-8 → throws `读文件失败 {path}：{source}` |
| `nota.fs.exists(path)` | `fs.read` | boolean | ⚠️ **Path adjudication runs first**: out of bounds still throws, it will not return `false` |
| `nota.fs.list(path)` | `fs.read` | **sorted** string array | not a directory / cannot read → throws `读文件失败 {path}：{source}` |
| `nota.fs.root()` | `fs.read` | string (absolute path of the fence root) | no workspace and the active document has never been saved to disk → throws `没有工作区、当前文档也没存过盘，nota.fs 不可用` |
| `nota.fs.relative(path)` | `fs.read` | string \| nil (workspace-relative path separated by `/`) | no fence root, path does not exist, out of bounds, or not valid UTF-8 → `nil` |
| `nota.fs.open(path)` | `fs.read` | none | path adjudication fails or not a file → throws; event cannot be sent → throws |
| `nota.fs.write(path, text)` | `fs.write` | none | **automatically creates parent directories** (`fs.rs:79-82` calls `ensure_dir`); cannot write → throws `写文件失败 {path}：{source}` |
| `nota.fs.remove(path)` | `fs.write` | none | cannot delete → throws `写文件失败 {path}：{source}` |

⚠️ **`root` / `relative` / `open` are a set of interfaces added for plugins to open documents inside the workspace; the capability is still
`fs.read`, the fence is not expanded**:

- `root()` returns the absolute path of the fence tree from §6.1; plugins should treat it as **display or debug information**,
and should not concatenate absolute paths themselves and pass them to other interfaces.
- `relative(path)` accepts the **absolute path** given by `nota.document.get_path()`, and also accepts workspace-relative
paths. It goes through the same fence and only returns the normalized relative path; when it cannot prove the path is inside the fence, it returns `nil`.
- `open(path)` does not load the document directly, nor does it bypass the frontend. It first verifies per §6.1 that the target really is a file inside the fence,
then sends `nota:open-document` with payload `{ "path": "<绝对路径>" }`. After the frontend receives it, it goes through the normal
`openPath` path, so save prompts, tabs, recent documents and other behaviors are exactly the same as when the user opens it manually.
- These three functions only change the ABI's **member set** and do not bump `api_version`: old plugins that do not call them are unaffected.

⚠️ **The sorting of `list` is Rust's byte order** (`fs.rs:67`'s `out.sort()`),
for Chinese names this is UTF-8 byte order (≈ code point order), not pinyin. **Do not assume "directories come first"** —
it sorts files and directories **mixed together**, and does not indicate which is a directory.

⚠️ **`remove` only deletes files** (`std::fs::remove_file`, `fs.rs:93`): giving it a directory will fail,
and **there is no recursive deletion**. ⚠️ Deleted means deleted, **no recycle bin** —
this is the concrete meaning of `fs.write`'s "granting it = trusting the plugin to perform destructive operations" (`docs/11` §3.2).

⚠️ **What does not exist**: `mkdir` (`write` also creates parent directories, which is the only path that creates directories),
`rename`, `copy`, reading directory trees. For these you must go through `nota.git` (if it really is an operation in the repository)
or wait for later rounds.

### 6.3 ⚠️⚠️ This fence only governs calls that go through `nota.fs` — but **the other knives were already taken away on 2026-09-22**

**First, the present (from 2026-09-22)**: the plugin's Lua state **does not have** `io` / `os` / `package` /
`loadfile` / `dofile` / `debug`, so the route of "using `io.open` to bypass the fence"
**is already closed**. The adjudication in §6.1 **is now the plugin's real filesystem permission boundary**.

⚠️ `require` is the **only** one in this series that was restored on 2026-09-27 (multi-file plugins, §0.7),
but it **only looks for `.lua` inside this plugin's own directory**: it cannot read `/etc/shadow`, nor can it leave its own directory.
So the statement above still holds — **the route that bypasses the fence is still closed**; what changed is "how many
source files a plugin can have".

**Now, why this was once fake** (kept as a lesson): mlua's `Lua::new()` claims to be a "safe subset",
but in reality it only means "cannot load C modules" — `io` / `os` / `package` **are all present**. So before that,
a plugin that only requested `ui.notify` could still `io.open("/etc/passwd")`, `os.execute("rm -rf ~")`,
and the adjudication in §6.1 was only **a constraint on calls that go through `nota.fs`**, and did not mean the plugin had no other routes.

⚠️ For the complete measured evidence and mechanism of this point, see `docs/12` §5; the defect number is `docs/07` BUG-10.
**Plugin authors only need to know the conclusion**: to touch files, request `fs.read` / `fs.write`,
**there is no bypass**; "reading by bypassing the fence" is impossible.

---

## 7. `nota.git` (requires `process.git`)

Single-layer criterion: `manifest.has(Capability::ProcessGit)` → the entire `nota.git` table (`api/mod.rs:98`).
On Windows, all `nota.git` operations are launched windowless by the host, so no `cmd` console window flashes up.

### 7.1 The three fence rules

| # | Content | Where |
|---|---|---|
| 1 | **Can only start the single process `git`**, not a general subprocess | `git.rs:18`, `git.rs:166-167` |
| 2 | **Working directory locked**: prefer the workspace root; if no workspace is open, fall back to **the directory containing the active document** | `挑工作目录()` (`git.rs:230-237`) + `working_dir()` (`git.rs:212-223`) |
| 3 | **Reject arguments that redirect the target directory**: `-C` / `--git-dir` / `--work-tree` / `--namespace`, **the equals-sign form is also rejected** | `禁止的参数` (`git.rs:53`), start of `run_git()` (`git.rs:171-186`) |

The necessity of rule 3 is written in `git.rs:22-23`: **locking only the cwd is not enough** —
a single `git -C /elsewhere` gets around the cwd.

⚠️ **Known boundary (not a vulnerability, but a record, `git.rs:25-27`)**: subcommands like `git config --global`
that write the user's **global configuration** **cannot be blocked**, because at the argument level they cannot be distinguished from the legitimate
`git config --get`. So the actual meaning of `process.git` is
**"can do to this machine what git can do"**; when installing a plugin, trust it at that scale.

**Environment variables set on every run** (`git.rs:192-194`), so that interactive prompts do not freeze the UI:

| Variable | Value |
|---|---|
| `GIT_TERMINAL_PROMPT` | `0` |
| `GIT_PAGER` | `cat` |
| `GIT_EDITOR` | `true` |

### 7.2 ⭐ Two kinds of failure must be kept separate

**This is the most important table in this section.** For the same `nota.git`, failures fall into two categories,
**one throws an error, the other returns a result table** (`git.rs:29-41`):

| Which category | When | Behavior |
|---|---|---|
| **Call error** (plugin wrote it wrong) | passed `-C` / `--git-dir` / `--work-tree` / `--namespace` (including the `--git-dir=/x` form); argument is not a string | **throws a Lua error**, exact text below |
| **Environment not satisfied** (environment does not provide it) | no workspace open **and** no directory of the active document; `git` not installed | **returns a result table normally**: reason in `stderr`, `code` non-zero |

Exact text of call errors (`git.rs:174-184`, `git.rs:247-251`):

| Situation | Exact text |
|---|---|
| passed a forbidden argument | `nota.git 不接受 \`{arg}\`：它会把操作目标改到工作区之外` |
| `--git-dir=/x` form | `nota.git 不接受 \`{head}=…\`：它会把操作目标改到工作区之外` |
| argument is not a string | `nota.git.run 的参数只能是字符串，收到 {type_name}` |

⚠️ **Why they must be kept separate** (`git.rs:33-37`):
a call error is the **plugin author's** problem, and they must see it; **it must not be disguised as a normal git run**;
whereas "this directory is not a git repository" and "`git status` fails in a nonexistent repository" are **the same kind of thing**,
and the plugin should handle them the same way.

### 7.3 ⚠️ Not keeping them separate causes real incidents (the scene of BUG-2)

`working_dir()` **used to** directly `Err` for "no working directory". And the git plugin's `on_load` ending
needs to refresh the status once — so **"the user has not opened a folder yet" was displayed as "this plugin failed to load"**:
a glaring "failed" line in the sidebar, while the plugin itself had nothing written wrong.

The fix is on both ends:

| End | What was done |
|---|---|
| **Host** | `挑工作目录()` returns `Err(String)` instead of throwing, and the caller folds it into a result table (`git.rs:225-237`). That test case is called `两个都没有是环境不具备不是插件坏` (`git.rs:301-308`) |
| **Plugin** | `plugins/git/main.lua:189-192` wraps it once more with `pcall` + `nota.log.warn` — the comment states this is **deliberate**: so that "any new kind of environment failure the host adds in the future" will never again turn into a misjudgment |

### 7.4 The six functions and the **key names of the returned table** (⚠️ there is a pitfall)

| Function | Arguments | Returned table |
|---|---|---|
| `nota.git.run(argv)` | **string array** (Lua array, positional arguments) | `{ code, stdout, stderr, ok }` |
| `nota.git.status()` | none | `{ code, raw, stderr }` |
| `nota.git.parse_status(raw)` | the `raw` string given by `status()` | `{ branch, entries = { { index, work, path, orig?, state } … } }` |
| `nota.git.log_graph(n)` | line limit (optional, default 60, clamped to 1–200) | `{ code, ok, stderr, rows = { { art, hash?, parent?, refs?, subject? } … } }` |
| `nota.git.diff(staged)` | `staged`: `true` adds `--cached` (optional, default `false`) | `{ code, text, stderr }` |
| `nota.git.repo_root()` | none | **string** (absolute path of the repository root) or **`nil`** |

The argv actually run by `status` and `diff`:

```rust
["status", "--porcelain=v1", "-z", "-b"]        // git.rs:89
["diff", "--no-color"] (+ "--cached")           // git.rs:107-110
["rev-parse", "--show-toplevel"]                // git.rs:128
```

⚠️ `--porcelain=v1 -z` is a **stable format for programs to read** (no colors, no paging).
The separator of `-z` is **NUL, not newline** (so paths can contain spaces and newlines);
after splitting by NUL, also note that **rename/copy is followed by one extra path**.

⚠️⚠️ **From 2026-09-26, the job of splitting these two texts is in the host, not in the plugin**:

| Function | What it does for the plugin | Why not let the plugin do it |
|---|---|---|
| `parse_status(raw)` | split by NUL, recognize the extra segment for rename, classify by the two characters `index` / `work` | classification is the source of the criterion for "what each of these four words means", while the **wording** (`已暂存` / `已修改`) is the plugin's business |
| `log_graph(n)` | run `git log --graph`, split graph lines and fields, recognize connector lines, take the first parent commit | the format string and the parsing are **a pair** (see `图格式` in `git.rs`); written separately they drift; and both of these can be pinned down by unit tests |

So in `plugins/git/main.lua` the former `parse_status` / `get_log` / `split_row`
**have all been deleted**, and the call site is changed to a single line `nota.git.parse_status(r.raw)`.
This is the way out when "Lua plugins cannot be split (no `require`) + the 1000-line limit" collide:
**move back to the host what the host should do** (the variable-name point in `docs/11` §is about the other half).

**Four kinds of status, not a single character may be made up** (the `state` field has exactly these four values,
the classification criterion is in `git.rs::归类`, the words and colors are in the plugin's `STATES` table):

| `state` | When | Words / tone in the plugin's table |
|---|---|---|
| `untracked` | `??` | `未跟踪` / `muted` |
| `staged` | only the `index` column has text | `已暂存` / `success` |
| `staged-dirty` | both the `index` and `work` columns have text | `已暂存且有新改动` / `warn` |
| `modified` | only the `work` column has text | `已修改` / `warn` |

⚠️ `entries` is a **Lua array** (indices start at **1**, `ipairs` / `#` are counted this way);
the `orig` entry **only has this key for rename/copy** (when absent it is `nil`,
which is exactly what the plugin writes as `e.orig and T("原名：%s", e.orig) or ""`).
⚠️ **Do not use `state` as two booleans for "workspace/staging area"**: it has already compressed the two columns into four cases.

`log_graph`'s `rows` is also a Lua array, one item per line:

| Key | Who has it | Description |
|---|---|---|
| `art` | all of them | the graph line on the left, **verbatim string** (spaces are part of the drawing, do not `trim`) |
| `hash` | only commit lines | ⚠️ **absence of this key = this is a pure connector line** (the two characters in the graph are not any commit). The criterion is "whether `hash` is present", not "whether the text is empty" |
| `parent` | commit lines | short hash of the **first parent commit**; **for a root commit it is the empty string `""`**, not a missing field |
| `refs` | commit lines | branch/tag labels, **the parentheses and spaces on both ends have already been removed** (`HEAD -> main`) |
| `subject` | commit lines | commit title |

⚠️ The key of a merge commit leads to the **first parent** (`parent` is it),
the route for "what changed between it and another parent" **does not exist** — for that you must assemble `run({ "diff", A, B })` yourself.
⚠️ **The plugin must get the direction right itself**: `git log` is sorted **from newest to oldest**, so directly taking
"the one clicked first → the one clicked later" to run `git diff A B` will make "red = deleted" half false.
`plugins/git/main.lua::set_compared` uses `git merge-base --is-ancestor` to decide and then puts the order right;
that is the only place for this criterion.

⚠️⚠️ **Note: the `ok` key is not present in every table.** The construction points of the result table differ:

| Who | `code` | Key for getting text | `stderr` | **`ok`** |
|---|---|---|---|---|
| `run` success | process exit code | `stdout` | ✅ | ✅ `code == 0` |
| `status` success | process exit code | `raw` | ✅ | ❌ **no such key** |
| `diff` success | process exit code | `text` | ✅ | ❌ **no such key** |
| `log_graph` | process exit code | `rows` | ✅ | ✅ `code == 0` |
| `parse_status` | **no `code`** | `entries` / `branch` | — | — |
| the several "no working directory" cases above | **`-1`** | each respective key = **`""`** (except `parse_status`: it does not touch git and has no such entry) | ✅ reason | ✅ `false` |

(`git.rs:69-74` / `:91-95` / `:112-116` / `没有工作目录的结果()` `:146-157`.)

**So for failure checks, always use `r.code ~= 0`, not `r.ok`.**
On the success path of `status()` / `diff()`, `r.ok` is **`nil`** (a falsy value),
writing `if r.ok then` would judge "success" as "failure".

⚠️ `parse_status` is the **only pure function** (a piece of text in, a table out; it touches neither git nor disk),
so it **has no such thing as failure**, and therefore has no `code` / `ok` / `stderr` keys—
it belongs to the same category as the `nota.diff` table (§11.2).

⚠️ Empirical evidence of the current state: in `plugins/git/main.lua`, failure is judged using `r.code`
（`refresh` / `review_blocks` / `panel_content` / `commit` / `init_repo` / `set_identity`
and elsewhere), and the two places that write `r.ok` are both **the two tables where `ok` was filled in by hand in full**
(`run_diff`'s `nota.git.run`, `graph_blocks`'s `nota.git.log_graph`).
So this caveat **has not been triggered today**. It is the kind of caveat where "the next person writes `if r.ok` out of habit and gets it wrong".

⚠️ **Why the result table for "no working directory" must fill in the empty strings in full** (`git.rs:141-145`):
the table the plugin receives must look **the same as on success**; a missing key would make the Lua side fail during `..` concatenation at
`attempt to concatenate a nil value`—**that is exactly how you disguise an environment problem as a plugin bug**.

⚠️ `repo_root()` is the only one that "returns `nil` when it can't get it": if the working directory is unknown,
or `rev-parse` is nonzero (not a repository), it returns `nil`, **without throwing** (`git.rs:122-134`).
So `plugins/git/main.lua:159-161` directly `return { path = nota.git.repo_root() }`—
`path` may be `nil`, and the frontend must be able to handle it.

⚠️ **`repo_root()` returns `stdout.trim()`'d** (`git.rs:132`),
while the text of the other three functions **is all as-is, not trimmed**.

---

## 8. `nota.ui` (requires **any one** of `ui.notify` / `ui.panel` / `ui.menu`)

This table has five members in total: `notify` (§8.1) · `register_panel` (§8.2) · `register_menu` (§8.3)
· **`refresh` and `review`** (both under `ui.panel`, §8.6).

### 8.1 `nota.ui.notify(msg, level)` — requires `ui.notify`

| Parameter | Type | Description |
|---|---|---|
| `msg` | string | required |
| `level` | string (optional) | normalized, see below |

**Return value**: none. **Failure**: emitting the event fails → throws `发通知失败：{e}` (`ui.rs:48`).

**`level` normalization table** (`normalise_level()`, `ui.rs:188-201`):

| Passed in | Result |
|---|---|
| `"warn"` or `"warning"` | `warn` |
| `"error"` | `error` |
| `"success"` | `success` |
| **Anything else** (including `nil`, misspelled words) | `info` |

⚠️ **Anything unrecognized is treated as `info`, without error**—this is deliberate (`ui.rs:186-187`):
"don't turn a plugin's typo into an error; that would make people read a stack trace over an inconsequential notification level".

**The event emitted** (`ui.rs:38-52`): `nota:notify` — **this is the only one of the three `nota.ui` that pushes an event**

```json
{ "plugin": "nota.git", "message": "已提交", "level": "success" }
```

⚠️ The `plugin` field is **the raw id from the manifest** (not normalized—normalization is only applied to the **event name**).

⚠️⚠️ **It is a "push", so there is a timing race**: calling `notify` in `on_load`,
at that moment the WebView is not up yet, **and this notification is silently dropped** (Tauri's `emit`
returns success for a channel with no listeners). To report things like "plugin loaded", use `nota.log.info`.

### 8.2 `nota.ui.register_panel(spec)` — requires `ui.panel`

```lua
nota.ui.register_panel({
  id = "git", title = "Git", location = "right",
  render = function() return { { kind = "text", text = "现在是这样" } } end,
})
```

| `spec` field | Required? | Default | Description |
|---|---|---|---|
| `id` | **required** | — | missing → throws `register_panel 需要 \`id\` 字段` |
| `title` | optional | **`id`** | the name shown on the sidebar |
| `icon` | optional | `nil` | |
| `location` | optional | **`"right"`** | `"right"` = the right-side plugin bar; **other values do not error**, but that panel falls into the right bar's "no place to land" group (used to surface "a declared panel that nobody wants") |
| `render` | optional | `nil` | **if omitted, it is an empty panel**. If provided, it is a function **called fresh on every pull**, returning a list of content blocks (§8.5) |
| `wide` | optional | `false` | `true` → when this page is spread into the **editor area** it takes more width (`nota.ui.review`, §8.6). ⚠️ **only affects the spread-into-editor-area spot**: the 260px-wide tab in the plugin bar ignores this value. Use it for panels like "preview" that need room for the picture (`plugins/slidev`) |
| `live` | optional | `false` | `true` → the host shouts "time to re-pull" **every second**, i.e. this page's `render` **runs once per second** (`heartbeat.rs`, `docs/12` §4.7a). Use it for panels that "need to move with time" (`plugins/stats`) |

⚠️ **`render` is "run fresh", not "computed once at load"**—it is a function, not a table,
and the host re-calls it every time it needs the panel content (`ui.rs`'s `面板内容()`, with a test case pinning this down).
So inside it must be the state **at this moment**: ask git when git is needed, read settings when settings are needed.
Caching the result in a `local` and returning that gives the symptom "the panel shows something from a few minutes ago,
and it looks correct"—both built-in plugins hard-code this rule at the top of their files.

⚠️ **`live` only affects how often `render` is pulled; it changes no other semantics**. On the host side there is only
**one** per-second heartbeat thread, and it **only shouts at pages with `live`**—without that filter the git panel
would spawn a subprocess every second (`docs/12` §4.6). Keep three costs in mind together:

1. **Things in `render` run once per second.** What runs in `plugins/stats` is a few arithmetic operations
(all in memory), so it doesn't matter; if someday you want to add a subprocess or network request to `render`,
look back at this line first.
2. **It runs on the plugin worker** (`docs/12` §4.7), so the shorter the better—a slow live render delays that plugin's own next request.
3. ⚠️ **Live-panel refresh is not the timer API.** API v2.7 provides explicit `nota.timer` callbacks (`§4.3`); `live = true` remains the host-owned invalidation path. For elapsed time use `nota.document.stats().clock_ms`, not an incrementing counter.

**Return value**: none. **Failure**: missing `id` → throws (table above); **`id` duplicates one already declared by this plugin → throws**
`插件 {id} 重复注册面板 \`{id}\``.

⚠️⚠️ **It does not emit events; it writes the registry (BUG-13).** `register_panel` / `register_menu`
follow "**declaration is state → pull**": the content is written into the Lua registry's `nota_panels`,
and after mounting, the frontend calls `nota_plugin_panels` to **pull** once. The original two events
(`nota:plugin-panel` / `nota:plugin-menu`) **have been deleted**—

**why it must be this way**: registration happens **at plugin load time** (the `setup()` stage),
while frontend subscription happens **after mounting**. Pushing would inevitably miss, and **miss silently**—
the UI looks normal, it is just forever empty, with no trace in the logs.
The criterion in one sentence: **a design that needs "idempotence" or "replay" as a fallback usually means the state is stored twice.**
(This repo really did write a version following "bookkeeping + replay", which was overturned on landing, see `docs/07` BUG-13.)

⚠️ **`id` duplicate registration errors on the spot, it does not silently overwrite.** The reason is the same as `nota.command.register`:
it is mostly a copy-paste that missed an edit; silent overwriting would make people spend a long time debugging "clicking it runs another function";
the panel side has one more layer—a duplicate name makes two frontend cards fight over the same key.
(⚠️ Before 2026-09-22 this behavior was **the opposite**; back then the docs said "duplicate registration does not error".)

### 8.3 `nota.ui.register_menu(spec)` — requires `ui.menu`

```lua
nota.ui.register_menu({ label = "提交…", command = "commit", menu = "plugins" })
```

| `spec` field | Required? | Default | Description |
|---|---|---|---|
| `label` | **required** | — | missing → throws `register_menu 需要 \`label\` 字段`. **Also the duplicate-name criterion** (registering the same `label` twice → throws) |
| `command` | **required** | — | missing → throws `register_menu 需要 \`command\` 字段`. **Must be a command name registered by this plugin**—when the frontend clicks, it calls back to the host by this name, and the host then asks the plugin for it |
| `menu` | optional | **`"plugins"`** | which menu to put it under. ⚠️ **currently only `"plugins"` is recognized**, see below |
| `accelerator` | optional | `nil` | shortcut key, written the same way as built-in menus (`"Ctrl+Shift+K"`) |
| `prompt` | optional | `nil` | ask once before clicking, same as the table in §8.5 (**fields are exactly the same**) |

**Return value**: none. **Failure**: missing field → throws (table above); `label` duplicate → throws
`插件 {id} 重复注册菜单 \`{label}\``.

**Writes the registry just like `register_panel` — does not emit events (BUG-13)**,
lands in `nota_menus`, pulled by `nota_plugin_menus`.

**✅ Wired into the menu bar on 2026-09-24** (`docs/07` item 42): the pulled entries are merged into
**one "Plugins" column**, inserted before "About". The merging and placement rules are in
`src/ui/pluginMenus.ts` (including "what to do if `menu` writes another value"), with three key points:

| Thing | Rule |
|---|---|
| `menu = "plugins"` | goes into the "Plugins" column |
| `menu` writes another value | **not silently dropped**: still placed in the "Plugins" column, with the label suffixed "(wanted to attach to the "X" column, not yet supported)", **and it is grayed out** |
| Criterion for grayed out | just one: whether its id is in `App.tsx`'s `menuHandlers`. **Not there = gray**—no second criterion opened just for plugins |

⚠️ **Handling key conflicts**: `accelerator` goes through the **same** index as built-in menus
(`ui/accel.ts::buildAccelIndex`, because what it gets is the same menu array),
so the rule is also the same: **first come, first served**; on a collision, name the two commands in `console.warn`,
**the earlier one takes effect**. The "Plugins" column is placed before "About", i.e. after all built-in columns,
so **built-in keybindings always win**—plugins cannot occupy `Ctrl+B`, they only get a warning.

⚠️ The `command` field **is not validated**: writing an unregistered name does not error on the spot,
and only on click do you get `插件 {id} 没有注册命令 \`{name}\``. **You need to register the command before registering the menu.**

### 8.4 ⚠️ Existence of the table: two layers of criteria

| Layer | Criterion |
|---|---|
| **the `nota.ui` table** | `ui.notify` **or** `ui.panel` **or** `ui.menu` — `装_ui吗()` (`api/mod.rs:301-310`) |
| **members in the table** | each judged again (`ui.rs:35` / `:56` / `:61`) |

**The two layers multiply**: a plugin that only requests `ui.panel` has the table, `register_panel` is present,
but `register_menu` is `nil` (calling it gives `attempt to index a nil value`).

⚠️ **So however many `ui.*` criteria the second layer lists, the first layer must list the same number.** This is the only place that is **manually maintained**,
and the only place that has ever missed something:

⚠️ **BUG-8: these two layers once did not match.** The `api/mod.rs` condition **missed `ui.menu`**,
so a plugin requesting **only** `ui.menu` could not even get `nota.ui`, and the `ui.menu` capability was effectively useless.
Both built-in plugins request `ui.panel`, so it was never exposed.

**✅ Fixed on 2026-09-22**, and the fix was not "just add a `||`", but **making the two layers share one source**:
the first layer's criteria are generated from a capability list, and the number of items in that list must also match the number of criteria in `ui.rs`.
The criteria were also extracted into a pure function so test cases can pin it down (`build()` needs a real `AppHandle`, which cannot be constructed,
while this judgment is pure):

```rust
/// ⚠️ `ui.rs` 里每多一个 `manifest.has(Capability::Ui…)`，这里就要多一项。
/// 两处是**相乘**的关系：里面那个判据决定"表里有没有这个函数"，
/// 外面这个决定"表本身在不在"。漏一个就是 BUG-8。
const UI能力: [Capability; 3] = [Capability::UiNotify, Capability::UiPanel, Capability::UiMenu];  // api/mod.rs:301-305
fn 装_ui吗(manifest: &Manifest) -> bool { UI能力.iter().any(|c| manifest.has(*c)) }                // api/mod.rs:308-310
```

`api/mod.rs:102-110` now keeps a comment specifically recording this, and its last sentence is the most important thing to note in this section:
**"If there are criteria inside, there must be criteria outside too—the two are multiplicative, one cannot replace the other."**

There are 4 regression test cases (`lua::api::tests`, so `cargo test` goes from 32 to 36 cases,
the count is only recorded in `docs/06`):

| Test case | What it pins down |
|---|---|
| `lua::api::tests::每一条_ui_能力都能单独装出_nota_ui` | **Regression for BUG-8**: iterate `UI能力` item by item to build the list, each one must be able to install `nota.ui` on its own |
| `lua::api::tests::没申请_ui_能力就不装_nota_ui` | Reverse: when no `ui.*` is requested, there **should not** be a table (install tables by capability, not empty shells) |
| `lua::api::tests::ui_能力清单要和_ui_rs_对得上` | the number of items in `UI能力` must equal the number of occurrences of `manifest.has(Capability::Ui…)` in `ui.rs`—**Rust has no reflection, this cannot be derived, so we settle for pinning the "count"** (both the comment and the assertion message state "this is a reminder, not a proof"); if anyone in the future adds a fourth `ui.*` criterion to `ui.rs`, it will fail |
| `lua::api::tests::能力的_serde_名字与_parse_说同一套话` | the two sets of names in `#[serde(rename)]` and `Capability::parse()` use the same convention |

⚠️ Thus "**adding a new `ui.*` capability**" becomes something the compiler/test cases participate in:
add a criterion to `ui.rs` → mismatch → test case fails → go add an item to `UI能力` → the outer layer picks it up automatically.
`docs/08` §6 follows this same path when discussing changes like adding capabilities.

### 8.5 Panel DSL: what `render` returns

A content block is a table, and the `kind` field determines which kind it is. **Only the following**
(`src/ui/panel-nodes.ts::normalise` is the source of truth):

| `kind` | Fields | Drawn as |
|---|---|---|
| `heading` | `text` | a small line of bold heading |
| `text` | `text`, `tone` | a paragraph of body text, colored according to `tone` |
| `fields` | `items = { { label, value, tone } … }` | several rows of label on the left, value on the right (settings, status) |
| `list` | `items = { { title, subtitle, badge, tone } … }` | a column of entries, `subtitle` / `badge` optional |
| `buttons` | `items = { { label, command, args, prompt, style, disabled } … }` | a row of buttons, clicking calls `command` |
| `toggle` | `label`, `value`, `command`, `arg`, `args` | a row of switches; on toggle, put the boolean into `args[arg]` and call `command`. |
| `select` | `label`, `value`, `options = { { label, value } … }`, `command`, `arg`, `args` | a row of self-drawn select boxes; after selection, put the value into `args[arg]` and call `command`. |
| `file` | `label`, `buttonLabel`, `accept`, `command`, `arg`, `args` | after the user actively selects a local text file, put `{ name, text }` into `args[arg]`; does not expand the plugin's filesystem permissions. |
| `empty` | `text` | a centered line "there is nothing here" |
| `separator` | — | a separator line |
| `message` | `text`, `from`, `copy` | one message in a question-and-answer exchange (2026-09-24, requested by the AI dialog). ⚠️ `copy = true` → the host draws a "Copy" button under that sentence (added 2026-10-10: the plugin API has no clipboard, and "take this answer away" is the most-used button in a modern dialog) |
| `diff` | `items = { { op, text } … }` | a block of additions/deletions diff (2026-09-24) |
| `input` | `arg`, `submit`, `submit_label`, `placeholder`, `hint`, `multiline`, `chips` | input box + send button (2026-09-24). ⚠️ `chips` (added 2026-10-10) is the row of small buttons in the card, with exactly the same shape as `buttons`'s `items` |
| `tabs` | `items = { { label, active, pick, close } … }`, `new = { command, args, title }` | **a row of tabs** (added 2026-10-10, requested by the AI plugin's conversations): click the text to switch to it, click the small cross on the right to close it, and the "＋" at the end means "one more". ⚠️ A tab is **two things** (switch / close), so it is a `kind` (same reason as `graph` back then); `close = null` means **do not draw that cross** |
| `hero` | `title`, `subtitle` | the empty-state line of **large text + small text** (added 2026-10-10): this is what a modern AI dialog draws when not a single message has been exchanged. ⚠️ The difference from `empty` is **weight**: that one is small gray text saying "there is nothing here", this one says "this screen is now here to get you started" |
| `frame` | `url`, `alive`, `height` | Embed a **local dev server** view (2026-09-25, requested by `nota.devserver`, §13). Starting 2026-10-31, the iframe allows `fullscreen` / `autoplay`, and uses `contain: layout paint style` to isolate continuous animations inside the frame |
| `heatmap` | `title`, `unit`, `days`, `to`, `weeks` | A **heatmap** with one cell per day (2026-09-27, requested by the long-term ledger of writing statistics): one column per week, starting from Monday, with the last column drawn up to the day `to`. ⚠️ `days` is **a single string**, not one item per day—the host's panel node limit (200) cannot hold 26 weeks; for the shape see `ui/heatmap.ts::读热力记录`. ⚠️ It **does not know "today"**; the right end is determined by `to` |
| `graph` | `items = { { art, text, tone, picked, bond, pick } … }` | A **commit tree** (2026-09-26, requested by the git plugin, see below) |
| `network` | `nodes = { { id, label, kind, group, focus, action } … }`, `edges = { { source, target, both } … }` | A **note relationship graph** (2026-10-31, requested by the knowledge graph plugin): the host handles force-directed layout, zooming, panning, node dragging, search, adjacency highlighting, and click actions. ⚠️ `kind` only recognizes `note` / `missing`; `action` has the same shape as an ordinary button action and may be `null` |
| `chart` | `value`, `unit`, `label`, `caption`, `points`, `xTicks`, `yTicks` | A block of **animated numbers + a curve** (2026-09-26, requested by writing statistics, §14.4). ⚠️ `points` is a **plain numeric array**, not coordinate pairs: x is divided evenly by index, and y is normalized by **this sequence's own min/max** (**not hardcoded to 0**—the two kinds of curves, "speed starts from 0" and "cumulative word count starts from some nonzero value", have different baselines to begin with). ⚠️ **Fewer than two points means no curve is drawn** (a single point is drawn as a horizontal line across the whole width, which reads like "constant speed"). ⚠️ When **max = min** in this segment, the curve sits at the midline, not against the bottom (against the bottom it reads like "it dropped to zero"). ⚠️ `value = ""` means "this cell **has no number**" (draw a dash), **not `0`**—writing `0` means "there is a conclusion, it's just that no typing was happening". ⚠️ **Ticks on both axes** (added 2026-09-27, user: "the horizontal and vertical axis ticks must be labeled"): `xTicks` is `{ { at = 0.5, label = "-3 分" } … }`, `at` is a **0–1 ratio**, and `label` is a one-line string from the plugin itself (time, `-N 分`, `现在`); if omitted, there are no horizontal-axis ticks (**a normal state, not broken**). `yTicks` **usually does not need to be written**—when empty, the host derives three levels from the extrema of `points` (`ui/chart-ticks.ts`); write it for charts where "the vertical axis is not the data itself". ⚠️ Ticks are drawn as **true values**: positions are computed from the data, labels are the real numbers—the line labeled 100 is at height 100 |
| `cards` | `title`, `items = { { icon, value, unit, caption, points } … }`, `total = { label, value, unit }` | A series of **record cards** (added 2026-10-04, requested by writing statistics, §14.4). The layout comes from two sports-watch "workout record" screenshots the user provided that day: **one record per rounded box**, with a round icon on the left (`icon` takes `round` / `today` / `long` / `doc` / `record`, unrecognized ones are drawn as a stopwatch), a large number + a line of small text on the right; the line `total` below the box is the **summary**. ⚠️ The division of labor with `fields` is **primary vs. secondary**: one large number with a line of small text uses `cards`, several peer-level readings use `fields`; the division of labor with `share` is **destination**: `cards` is drawn in the panel, `share` is the image that can be sent out. ⚠️ `total` is **not the sum of the entries**—the intervals of the three records contain one another (long-term ⊇ today ⊇ this round), so adding them up gives a meaningless number (writing statistics provides "the whole document", and the label **deliberately does not say "total"**). ⚠️ `points` and `chart` have the same shape (**plain numeric array**), folded into a 36px-high **narrow curve** with **no ticks** (that height cannot fit them); fewer than two points means no drawing (same as the `chart` rule). ⚠️ When `title` is an empty string, **that small heading line is not drawn**—with `items` empty there is no box on screen to serve as its title, but `total` is still drawn (it is the only number on that kind of screen) |
| `share` | `title`, `subtitle`, `date`, `label`, `value`, `unit`, `points`, `xTicks`, `stats`, `foot`, `file` | A **share image** (a 1080×1350 card, added 2026-09-27, requested by writing statistics, §14.4). ⚠️ **The plugin only supplies fields; everything drawn is the host's** (`ui/share-card.ts`): layout, color scheme, branding, and that curve compressed by a power function all live in the host—for the same reason as "the host does not understand Markdown" (the plugin says **what**, the host says **how to display it**). ⚠️ `stats` is **at most three** `{ { k, v, small } … }` (the layout is exactly three cells; there is no room for a fourth, so extras are dropped); `v` is a **string** (formatting is the plugin's business, same as `chart.value`). ⚠️ `file` is only a **suggested** filename; the host sanitizes it again (the string from the plugin goes into the "Save As" dialog). ⚠️ The **vertical-axis ticks on the card are derived by the host from `points`** (`xTicks` is what the plugin supplies), because that axis has been compressed by `pow(比, 0.42)`—without compression, a platform sitting at 20–30 characters/minute would be squashed into a straight line against the bottom |

`tone` takes `normal` / `muted` / `success` / `warn` / `danger` (`info` `error`
`warning` is an alias, see below). `style` takes `normal` / `primary` / `danger`.

**The three kinds newly added on 2026-09-24**:

| | Description |
|---|---|
| `message` | ⚠️ **Left and right were swapped on 2026-10-10**: `from = "user"` is **a bubble aligned to the right** (light background, rounded corners, max width 88%), `from = "ai"` is **aligned to the left with no bubble** (answers are usually long, and wrapping them in a background color would turn the whole column into one big color blotch). **An unrecognized `from` is treated as `ai`**. Text **preserves line breaks** (`white-space: pre-wrap`), and long words are hard-wrapped. ⚠️ The limit is wider than other blocks (20000 characters, see below). ⚠️ When `copy = true`, an extra "Copy" button appears below (**done by the host**: `navigator.clipboard`) |
| `diff` | Five kinds of `op` (see the table in §11.3): `del` red background `-`, `add` green background `+`, `ctx` context (no color), `hunk` blue text, `meta` gray text—**an unrecognized `op` is treated as `add`**. It is `<pre>`: **leading spaces are preserved**, and long lines **do not wrap** (horizontal scrolling, since 2026-09-26; the same applies to the editor copy). ⚠️ It is **only a display block**—it does not understand the format of `nota-diff`, nor does it know what happens when a button is clicked |
| `input` | If either `arg` / `submit` is missing, **the whole block is not drawn** (same rule as `prompt`: if asking would not let it be sent anyway, better not to show it). `multiline = true` → `textarea` (**Enter inserts a newline, Ctrl/Cmd+Enter sends**); otherwise single-line (**Enter sends**). The send action is just "invoke the `submit` command with argument `{ [arg] = 输入 }`"—**no different from a button**, except the value comes from the input box. ⚠️ **Drawn as a rounded card** (2026-10-10): the box, that row of `chips`, and the send button are housed in the same shell (`.panel-input-wrap`), and the send button is **a round button + an arrow** (`submit_label` becomes its `title` / `aria-label`). ⚠️ Each item in `chips` **is, like `buttons`, "click and run a command"**, not "toggle the mode for this round"—for that effect, the plugin must remember the state itself and draw it as `style = "primary"` |
| `graph` | The **only block where each end of a line is a clickable thing** (added 2026-09-26, requested by the commit tree of the git plugin): `art` is the screenshot line on the left (**drawn as-is in monospace, spaces do not wrap**), `text` is the string of text on the right, and the row `picked = true` gets a background color; `bond` / `pick` are two actions, **each of which may be `null`** (that end is then drawn as plain text—⚠️ **deliberately different** from the `buttons` rule "without `command` it is also drawn gray": on the tree, "this end has no action" is a normal state, and drawing it gray would cover the whole tree with gray blocks). An action is `{ command, args, title }`: **no `prompt`** (clicks on the tree are all "take a look"), **no `label`** (that string is content, not a button name), and `title` is only used as a mouse tooltip. ⚠️ It **is not a canvas**: the item content is still entirely strings supplied by the plugin and escaped by React; there is no path that can turn them into HTML or attributes |
| `network` | A **host-drawn canvas relationship graph** (added 2026-10-31, requested by the knowledge graph plugin). The plugin only submits nodes and edges; colors are derived from the document/UI theme, the first-level directory determines the hue, `missing` nodes are drawn as hollow circles, and `focus` nodes use the accent color. Interactions include wheel zoom, dragging the background to pan, dragging nodes, search dimming, hovering to highlight adjacent nodes, and clicking / Enter to execute `action`. ⚠️ **`nodes` / `edges` are each capped at 800 items**, while other panel arrays remain at 200; dangling edges and self-loops are discarded by the frontend. ⚠️ Only the label text supplied by the plugin is drawn in the canvas; there is no HTML injection path |
| `frame` | The **only place where external content is embedded into the DOM**, so the opening is here, and it is only opened this wide. ⚠️⚠️ **`url` can only be filled in by the host**: it is useless for the plugin to write `url` in its own `render`—the host wipes it out entirely and fills it in according to "**this plugin's own devserver session**" (`lua/api/devserver.rs::填_frame`). So the route of "embedding someone else's page" **does not exist**: no session, no address. ⚠️ The frontend checks once more (only `http://localhost:…` / `127.0.0.1` are recognized; anything else is treated as "no address")—that is not meant to guard against plugins, but because this JSON may also come from elsewhere (hand-edited data, tests). ⚠️ CSP also pins it down (`tauri.conf.json`'s `frame-src` lists only these two hosts). ⚠️ `alive = false` means the session has been closed; `height` only accepts numbers, clamped between 120–2000 |

⚠️ `message` / `diff` / `input` **look like things that "can talk and can modify documents" inside the plugin,
but none of them is a capability granted by the host**: `message` and `diff` only draw, and `input` merely turns a piece of text
into an argument for a command invocation. **There is no path in the panel DSL that can bypass the capability list.**
`frame` is the only opening that "comes from outside", and its address is **filled in by the host** (see above).

⚠️ **An unrecognized `kind` is faithfully drawn as "unknown content block"**, not silently dropped,
nor guessed as to which kind it is—so do not write names that are not in the table above, and do not expect it to look like any particular one.
If a field has the wrong type, it **falls back to the default value** (`text` being a number → empty string), and the whole block does not disappear.

**Three hard rules** (the full rationale is in the header of the `panel-nodes.ts` file):

1. **There is no path that can turn a string into HTML or an attribute.** Throughout the text there is no
`dangerouslySetInnerHTML`; extra keys stuffed in by the plugin **are never carried onto the DOM**.
Rich text in panels is not "for later", it is **not being done**—if expressiveness is needed, add a new `kind`.
2. **`args` is carried as-is; the host does not parse it**: its shape is the contract between the plugin and its own commands.
3. **Limits are enforced on both sides**: the host truncates sizes (text 20000 characters, 200 items per block, 6 levels of nesting),
and the frontend truncates once more (to guard against hand-edited data). Exceeding them is **truncation, not an error**.

⚠️ **That text limit was raised from 4000 to 20000 on 2026-09-24** (`ui.rs::面板文本上限`):
one `message` is the model's **entire answer**, and 4000 characters would be **silently truncated** on long answers
(leaving only a `…`), while the user would think the model only wrote that much. After raising it to 20000,
the frontend's fallback (`panel-nodes.ts::消息上限`) was also set to the same number; the plugin side itself
further keeps it below 15000, so that the sentence "there is more content below" is said by **the plugin**
(see the comment on `messages_blocks` in `plugins/ai/main.lua`).

**`prompt`: ask once before clicking** (panel buttons and menu items **share** this set of fields):

| Field | Required? | Description |
|---|---|---|
| `arg` | **Required** | The answer goes into `args[arg]`. **If `arg` is missing, the entire `prompt` is treated as not written**—if asking would not let it be sent anyway, better not to show it |
| `label` | Optional | The line of text above the input box, defaults to `"请输入"` |
| `placeholder` / `hint` | Optional | Placeholder / the explanatory line below |
| `secret` | Optional | `true` → input box is masked (`type=password`). **Only masks the display of the input box; does not change how it is stored**—`nota.settings` is plaintext |
| `secondArg` | Optional | **The second value** goes into `args[secondArg]` (added 2026-09-26) |
| `secondLabel` | Optional | The line of text above the second input box. ⚠️ **It is also the switch for "whether to ask for a second one"** |
| `secondPlaceholder` | Optional | Placeholder for the second box |

⚠️ **Second field: it only counts if both `secondArg` and `secondLabel` are given; giving only one is the same as giving none**
(`second*` treats all three as empty strings, and only one line is drawn on the box). The reason is the same as the `arg` rule: without the key name,
there is nowhere to put the value the user fills in; and the host's `PromptDialog` is "only draw the second line if `secondLabel` is given",
so if only the key name is given, that value would be silently dropped. There is only one place for the check: `plugin/mod.rs::读提示`.

**Why add it**: the two values Git needs (`user.name` + `user.email`) are **a pair**,
and asking in two separate steps would produce an intermediate state of "name filled in but email not filled in", which is not a valid state.
**And it stops there**: three or more values should be the plugin's own settings page (`nota.settings`),
not a dialog that keeps growing longer.

⚠️ **When the user cancels, the command is not invoked at all**, not "receives an empty value".
So the command does not need to handle the "not filled in" case—**unless** this command can also be invoked from elsewhere.
(There is only one implementation of this rule: `src/ui/plugin-prompt.ts::问参数`; both the panel and the menu go through it,
so that the same "cancel" does not have two interpretations in two places.)

⚠️ **The panel button's `prompt` is normalized in the frontend, and the menu item's `prompt` is normalized in the host**
(the menu path does not go through the frontend whitelist). **The field names on both sides must be the same**, because they ultimately
all go into the same `问参数`—change one and forget the other, and the symptom is "it can ask in the menu but not in the panel".
Currently both sides use **camelCase** (`secondArg`, not `second_arg`):
the host struct carries `#[serde(rename_all = "camelCase")]` (`plugin/mod.rs`),
and `lua/api/ui.rs` has two test cases pinning it down (`两个字段的_prompt_读得回来` /
`第二个字段只给一半等于没给`).

**A ready-made example with two fields** (the `plugins/git/main.lua::panel_content` section):

```lua
prompt = {
  arg = "name",  label = T("Git 身份"),  placeholder = T("名字，比如：张三"),
  hint = T("git 拿它给每次提交署名"),
  secondArg = "email", secondLabel = T("邮箱"), secondPlaceholder = T("you@example.com"),
}
```

### 8.6 `nota.ui.refresh(id)` / `nota.ui.show(id)` / `nota.ui.review(id)` / `nota.ui.stream(text)` — same as above, all require `ui.panel`

The first two are supplements to the "declare it is state → pull" path (same as §8.2): **they do not push content, only push "it should be re-pulled"**.
The third is **the only one that pushes content**, discussed separately below.

| Function | Parameters | What it does |
|---|---|---|
| `refresh(id)` | Panel id (optional; omitted = your plugin's only panel) | Tells the UI "the content of my panel has changed"—the frontend **re-pulls** `nota_plugin_panel_content` upon receiving it (`render` runs immediately, §8.2). ⚠️ No need to call it when the panel page **is not open**: it will be pulled fresh when switching over (`ui/PluginDock.tsx`). ⚠️ It is an **invalidation signal, carrying no content**: the criterion is "drop it, and opening the panel is still correct" |
| `show(id)` | Panel id (required) | Opens the right-side plugin bar and switches to this panel. The host first confirms that it is a panel of this plugin **already registered**, then sends `nota:plugin-panel-focus`; the frontend is only responsible for switching pages, and the content is still pulled as an ordinary `panel_content`. This is used by default when a plugin opens its own main panel, e.g. the knowledge graph menu item. ⚠️ No new capability is needed; it still belongs to `ui.panel` |
| `review([id])` | Panel id; **pass `nil` to collapse** | Expands **this already-registered** panel into the **editor area** for viewing (`ui/ReviewPane.tsx`)—the plugin bar is only 260px wide, which is too narrow for previews and long conversations. ⚠️ When switching views from the host UI, expanding collapses the sidebar, and switching back to the sidebar collapses the editor area; when the plugin calls this function directly, it only changes the editor-area cell. ⚠️ **Collapsing must also be said by the plugin itself** (`review(nil)`): the host cannot collapse it, because it does not know what those buttons on the panel mean. ⚠️ `register_panel`'s `wide` determines how wide it is when expanded (§8.2) |
| `stream(text)` | One text snapshot; an empty string explicitly clears the preview | This sends content, not just a refresh. It powers live generation previews. See below. |

⚠️ **The sidebar and the editor area can switch to each other, and no extra command needs to be written by the plugin**: the right-side panel title bar has a
"Open in editor area" button, and the editor-area panel title bar has a "Sidebar" button. The latter invokes the host's own
`nota_plugin_review_close` and locate to the same panel, so the plugin can still back out when it is stuck in a long command.

#### ⚠️⚠️ `stream` is the **only exception** to "declarations pull, occurrences push" (BUG-13)

The rule was originally "**declarations are state** (what the panel looks like, which menus it has) go by **pull**, **occurrences** (a notification, a refresh)
go by **push**", and the pushed ones **only report 'something happened', without content** (the sentence at the top of `bridge/payloads.ts`).
`stream` breaks the second rule: **what it carries is the content itself**.

**Why break it**: while this command is running (one HTTP request, a few seconds), the host keeps **holding the plugin lock**
(`commands/plugin.rs::nota_plugin_call` from entering the function to leaving it), and `nota_plugin_panel_content`
wants **the same lock** — so in the meantime, the frontend shouting "re-pull" **cannot get back at all**; `refresh()` is a dead end here.

```
nota_plugin_call        → 拿锁 ────────────── 发请求、读回包 ────────────── 放锁
nota_plugin_panel_content →                    等锁 ⏳（一直等到上面放锁）
```

**So it can only go the other way: the host** pushes **to the frontend.** The channel is `nota:plugin-stream`, the payload is `{plugin, text}`,
received by `PluginDock.tsx` and **drawn directly at the end of the content in that panel column**.

Four rules:

* **What is pushed is 'the full text up to this moment'**, not the increment of this small segment. Neither side should accumulate on its own — accumulating on one side while the connection drops will cause misalignment.
  An empty string explicitly clears the temporary text. On success, a plugin
  may keep the final preview until its refreshed panel content arrives; the
  panel clears it after that pull, avoiding a blank transition frame.
* **Keep only the last 8000 characters** (`ui.rs::实时上限`). It is **temporary display data**,
not a second "panel content" outlet — real content still has to go through `render`.
* **When finishing, you still have to `refresh()` once**, otherwise what remains on the panel is only the last glimpse.
* **Do not use it for anything else**: what is passed in **does not go through `render`**, so it also lacks the §8.5 set of node validation
(the frontend handles it as one `message`). To display structured content, that is `render`'s job.

⚠️ The only one currently using it is the AI plugin (`plugins/ai/request.lua::stream_request`); the current push interval is 32 milliseconds.
⚠️ All three are managed by `ui.panel` (the same matter as `register_panel`), and no extra capability is needed.

---

## 9. `nota.http` — requires `network.http`

```lua
local r = nota.http.post({
  url = "https://api.example.com/v1/chat/completions",
  headers = { authorization = "Bearer " .. key },
  body = { model = "gpt-4o-mini", messages = { { role = "user", content = "你好" } } },
  timeout_ms = 120000,
})
```

| Spec field | Default | Description |
|---|---|---|
| `url` | **Required** | Missing → throw. See the address fence below |
| `method` | Depends on call name | `get` / `post` fill it in automatically; if `request` is not filled in, it is `GET` |
| `headers` | Empty | Values accept only **text/number/boolean**; receiving a table → throw (report the error as early as possible) |
| `body` | Empty | String = send as-is; **table = send as JSON**, and automatically add `content-type: application/json` |
| `timeout_ms` | 30 000 | **Upper limit 180 000**; if exceeded, **truncate to the limit** without error (writing a very large number means "may be very slow"); `0` → throw. ⚠️⚠️ **It measures 'each step', not 'the whole thing'** (the rule changed on 2026-10-10, see below) |

⚠️⚠️ **`timeout_ms` measures each step** (changed on 2026-10-10, caused by a sentence reported by a user
`读响应失败（响应体上限 …）：timeout: global`): **DNS resolution / connection establishment / waiting for response headers /
between two pieces of data while reading the response body**, each step may be silent for at most this long. It is **not** "the whole thing from start to finish
may only take this long".

⇒ A long answer that **streams for five minutes** will not be cut off (as long as data keeps coming); only when the other side **goes completely silent**
will it fail, and that failure will **state clearly** which tier it was (`读响应超时（180 秒之内没有收到新数据）`
/ `响应体超了上限（…）` / `读响应失败：…` — the three tiers are stated separately; previously it was the same sentence,
so "timeout" looked like "the response is too large").

⚠️ The former "overall time limit for the whole thing" was suitable for question-and-answer, but wrong for **streaming**: a long answer has data every second,
yet it would still be cut off at second N by the overall time limit, while the server did nothing wrong. The implementation of per-step timing and that regression case
(a stub server that slowly emits 30 chunks and whose total duration exceeds the time limit) are in the `http.rs` file header and `http/tests.rs`
(case name: `慢慢吐的长回答不该被总时限掐掉`).

Three call names: `nota.http.request(spec)`, `nota.http.get(url或spec)`, `nota.http.post(url或spec)`.
**Returns a table**:

| Key | Description |
|---|---|
| `code` | HTTP status code (integer) |
| `text` | The response body string **as-is** |
| `json` | ⚠️ **This key exists only when the response body can be parsed as JSON**: the parsed table, with array indices **starting from 1** |

⚠️ **4xx/5xx are not errors.** The host has turned off ureq's `http_status_as_error`,
so messages such as quota exhausted or wrong key will come back **as-is** in `code` + `text` / `json`,
for the caller to read and display. Only "cannot connect / timeout / invalid address" throw.

⚠️ **If `json` cannot be parsed, this key is not provided, and it is not treated as an error** — 4xx often returns a whole page of HTML,
and in that case what should be read is the passage in `text`, not a "JSON parse failure" that points the cause in the wrong place.
**With it, there is no need to dig through JSON in Lua**: Lua has no JSON library, and using pattern matching to extract
escapes such as `\n` will definitely be wrong (the AI plugin relies on it to read `r.json.choices[1].message.content`).

**Two fences**:

| Fence | Rule |
|---|---|
| Address | `https://` is allowed by `network.http`. Every plain `http://` address is rejected unless `[plugin]` separately declares `allowInsecureHttp = true`. The separate flag is shown in the extension permission list. This is intentionally stricter than the old implicit loopback exception. |
| Size | Request body 1 MiB, response body 2 MiB (**exceeding counts as failure**, not truncation); at most 5 redirects |

⚠️ **It is blocking**: the call happens in `spawn_blocking`'s thread (`mlua`'s `send` feature),
so the UI will not freeze — but a call has to wait until the other side replies.
For long-form generation, it is recommended to raise `timeout_ms` to over a hundred thousand (`plugins/ai/request.lua` uses **180 000**:
it measures "each step"; filling in the upper limit only affects "how long the other side stays silent before it is judged failed").

⚠️ **`nota.http` cannot obtain `ctx`** (it does not touch documents or settings). A plugin that can send HTTP
and can also read the full text at the same time is equivalent to adding an unnecessary amplifier to this channel (the comment in `http.rs::build`).

### 9.1 `nota.http.stream(spec, on_chunk)` — give while receiving (added 2026-10-04)

> Before 2026-10-04, this section said "**no streaming**". Item 58 ("display while generating") added it.
> What was added is **one function**, not a change to `request` — the three paragraphs above (`code` / `text` / `json`)
> were not changed by a single word, and **existing plugins are unaffected**.

```lua
local r = nota.http.stream(spec, function(chunk)
  buf = buf .. chunk                      -- ⚠️ chunk 不是一行，甚至不是一句
  while true do
    local nl = string.find(buf, "\n", 1, true)
    if not nl then break end
    local line = string.sub(buf, 1, nl - 1)
    buf = string.sub(buf, nl + 1)
    -- …… 按行处理 line
  end
  return true                             -- ⚠️ 只有返回 false 才算"我要中断"
end)
```

| | `request` / `get` / `post` | `stream` |
|---|---|---|
| When it comes back | The whole thing has arrived | `on_chunk` is called once for each chunk received |
| Return value | `{code, text, json}` | The above three ＋ **`chunks = N`** (how many chunks were handed over in total) |
| Interruption | —— | The callback returns **`false`** |
| Extra key on the result table | —— | **`aborted = true`**, present only when it was actually interrupted |

Four things **plugin authors must know**:

* ⚠️ **Chunk boundaries are neither line boundaries nor guaranteed to fall on character boundaries** — **the host covers the UTF-8 crossing**
(`http.rs::切出完整段` accumulates enough for one complete character before handing it over), so on the plugin side **the smallest unit is one character**.
But "one line of `data:` spanning two chunks" is **common**, so the `buf` in the example above is necessary, not a nicety.
* ⚠️ **Only when the callback returns `false` is it an interruption** (the user/plugin no longer wants it). Returning another value,
or simply not returning (`nil`), both mean **continue**.
* ⚠️ **`data: [DONE]` Don't stop it even if you see it**: the end of an SSE stream is naturally the server closing the connection.
If you treat it as an "interruption", the result table will gain an extra `aborted`, and that is **not** the fact.
* ⚠️ **The same address fence, the same size cap (2 MiB), the same `timeout_ms` semantics**——
the two paths go through the same `build()`. Streaming **relaxes none of them**.
⚠️ And that semantics has been **stepwise** since 2026-10-10: the segment that reads the response body measures "between two chunks of data"
(see the two paragraphs below the table in §9). ⇒ **The streaming path benefits the most**: a long answer that streams for five minutes only needs to
keep streaming and it won't fail—previously it would be cut off at the total time limit (the
`timeout: global` reported by the user on 2026-10-10 was exactly that).

OpenAI-compatible chat streams use SSE lines such as
`data: {"choices":[{"delta":{"content":"Hello"}}]}` and terminate with
`data: [DONE]`. DeepSeek reasoning models send `delta.reasoning_content`
fragments before the final `delta.content` fragments. The AI extension treats
the reasoning field only as a progress signal and displays “Thinking…”, rather
than exposing private reasoning text. Both fields are deltas; content fragments
must be appended instead of treating each payload as a cumulative snapshot.
Fields named `content` or `reasoning_content` may be `null` on frames that do
not carry that kind of text. The final usage object is metadata and is not
answer text.

⚠️ **`stream` does not draw text onto the UI by itself**. To "display while generating", you have to call
`nota.ui.stream` in the callback (§8.6)—**two things, two functions**: `nota.http.stream` is "don't wait for it all at once",
`nota.ui.stream` is "draw this segment first". Why the latter must be a **push** rather than `refresh`,
the diagram in §8.6 explains clearly.

⚠️ **It does not error when the other side doesn't support streaming**: it returns an ordinary whole-block JSON with not a single `data:` line,
in which case `r.text` / `r.json` is that response (the same as the `request` path)—so the caller
**must not** assume "going through `stream` means you definitely got SSE". `plugins/ai/request.lua::M.ask`
those three lines are written exactly for this: when not a single character is received, **fall back to requesting the whole block again**.

---

## 10. `nota.settings` —— requires `settings.own`

```lua
local key = nota.settings.get("api_key")      -- 没设过 → nil
nota.settings.set("api_key", "sk-…")          -- 立刻落盘
nota.settings.set("api_key", nil)             -- 删掉这一项（不报错）
local all = nota.settings.all()               -- 一张普通表
```

**One file per plugin**: `~/.config/nota/plugin-settings/<安全化后的 id>.toml`
(`nota.ai` → `nota.ai.toml`), **file 0600, directory 0700**.

| Rule | Description |
|---|---|
| Key name | **Only ASCII letters, digits, and underscores**, and **no dots**. `a.b` is a nested table in TOML, so the shape changes when read back → throw |
| Value type | Text / number / boolean. **Tables are not allowed** (to store a structure, serialize it to text yourself) |
| When to persist | **Write immediately on every `set`**. There is no "save everything on exit", and therefore no "lose settings on crash" |
| Scope | Can only touch **its own file**—`build()` gets this plugin's id, other plugins' settings are out of reach |

### 10.1 ⚠️⚠️ This file has had **two writers** since 2026-10-04

| Who | When | Through where |
|---|---|---|
| The plugin itself | `nota.settings.set(k, v)` | `lua/api/settings.rs` → persist immediately |
| **The host** | The user drags that slider in "Settings → Extensions" | `commands/plugin.rs::nota_plugin_setting_set` → the same persist function |

The host half is for plugins that **declare `[[settings]]` in their manifest** (for the shape and hard rules see
`docs/11` §2.5): that cell's UI is drawn by the host, and the value is written by the host too. A plugin with both openings **open at the same time
is normal** (writing statistics is like this: the slider in the window belongs to the host, the other keys belong to itself),
the keys are each their own, the file is the same one.

**Consistency relies on a process-level registry** (`lua/api/settings.rs::注册表()`):
`plugin id → Arc<Mutex<存储>>`, the two writers get **the same copy in memory**, and neither can see
"one copy on disk, another in memory". Three rules:

1. **Lock order**: the registry lock is the **outer** one, used only to fetch `Arc`, released once fetched;
the storage lock is the inner one. **You must not go back and ask for the registry lock while holding the storage lock.**
2. **Don't write to disk if the value hasn't changed**: the host side calls over on every `onChange` (very dense while dragging the slider),
the same-value comparison blocks it before writing to disk.
3. **Key validity is the only gate**: `键规则()` is shared by both writers (the host writing in and the plugin writing in
go through the same `写进格`). The host side **has one more gate**—it only accepts keys declared in the manifest,
writing an undeclared key errors out directly ("never declared" is not "forgot", see `docs/11` §2.5).

⚠️ After the host writes, it emits a `nota:plugin-panel` (`EVENT_PANEL_DIRTY`, with `id = nil` in the payload):
"this page should be re-pulled". The plugin **reads that value fresh on every shot** (not read once and cached in `on_load`),
so the next shot after dragging the slider is the new value—this is the entire mechanism behind that cell "being visible immediately after dragging".

⚠️ **Plaintext, no encryption.** This is a deliberate trade-off: the key has to live together with the plugin's runtime environment,
and whatever that environment can read, anyone who can read the plugin files can read too—encryption can only hide the key on the same machine,
it can't stop people who can actually read these files. **What it stops is "other users on this machine"** (via 0600),
and "settings accidentally pasted into an issue" (via UI masking). For the full rationale see `docs/12` §Plugin Settings.

⚠️ **`set(k, nil)` is "delete", not "store a nil"**—there is no such thing as `nil` in TOML.
After deletion `get` returns to `nil`, and the plugin side usually should fall back to its own default value.

---

## 11. `nota.diff` —— change blocks and unified diff (always available)

> Added 2026-09-24. Implements `src-tauri/src/lua/api/diff.rs` (487 lines, including 13 test cases).

**A pure-function table of "text in, text out"**, requiring no capability: it doesn't touch documents, doesn't touch disk,
doesn't touch the network, and you can't do anything outside the manifest with it (same category as `nota.log`).

Three functions, two formats: `parse` / `apply` recognize **change blocks written by the model** (§11.1, §11.2),
`parse_unified` recognizes **the `git diff` set** (§11.3). ⚠️ **Don't mix up** the two formats,
their fault-tolerance directions are opposite (one "treat as body text if unrecognized", one "drop if unrecognized").

### 11.1 What a change block looks like

A piece of ordinary text, with a fenced block appended at **the very end**:

~~~text
我把第二句改短了。

```nota-diff
- 他慢慢地走了过来。
+ 他走过来。
```
~~~

**Three rules** (the `diff.rs` file header has the same table, and `plugins/ai/prompt.lua`'s
system prompt has it too—**change one place, change three places**):

| # | Rule | Why |
|---|---|---|
| 1 | **Failure = nothing done**: either give the new full text, or give a one-line reason, **never give a half-done result** | "Half-changed" is much worse than "not changed": the user pressing Ctrl+Z doesn't even know which step to go back to |
| 2 | The `-` lines must be **verbatim identical to a contiguous segment** in the document (the leading `-` and the single space right after it are stripped, `-foo` is also accepted) | The model often changes punctuation and adds spaces. Better to report "not found" than to guess with an approximate piece of text |
| 3 | **No `-` line = append to the end of the document** | If there's no anchor, don't guess the position |

**Text outside the fence** (`正文`) is "the passage that can be read directly"—it's two separate things from the change:
the body text is drawn as a `message` in the conversation, the change is drawn as a `diff` block.

Fault-tolerant spots (**all are "treat as ordinary text / ignore if unrecognized", no error**):

- The closing ` ``` ` **is accepted even if omitted** (everything up to the end of the text counts as the change block);
- Fence lines **may have whitespace before and after** (only counts if the whole line is equal after `trim`);
- **An empty change block counts as not written** (the model occasionally draws an empty block to mean "no change needed");
- Lines inside the fence that are neither `-` nor `+` are **counted (`bad`) and not treated as changes**—most likely the model mixed in
a sentence of explanation, or the line is missing its leading marker. The panel must **report this count truthfully**, not silently swallow it;
- Multiple fences = multiple changes, **applied in order of appearance**; the second one searches forward from the previous anchor first,
and if not found **searches from the beginning again** (the model wrote the order backwards);
- **CRLF documents** strip `\r` per line before matching, and add it back when joining; the newline style follows the original text,
the trailing newline is kept if present (and one is added if lines were appended to the end).

### 11.2 The two functions

```lua
-- ⚠️ 局部名一律 ASCII（§0.6）：`local 新全文` 是**语法错**，不是"能跑但取不到"。
local p = nota.diff.parse(answer)        -- { text = 正文, hunks = {...}, bad = 坏行数 }
local new_text, why = nota.diff.apply(nota.document.get_text(), p.hunks)
```

| Function | Parameter | Returns |
|---|---|---|
| `parse(answer)` | A piece of text | `{ text = 正文, hunks = {...}, bad = 数字 }`. ⚠️ When there are no change blocks, `hunks` is **an empty table, not `nil`**, so the caller doesn't need to branch |
| `apply(text, hunks)` | The full document text ＋ the `hunks` given by `parse` | On success gives **the new full text**; on failure gives `nil, why` |

The shape of each `hunk` is `{ del = {"…"}, add = {"…"} }` (an array of lines, **the two sides can have different line counts**:
`add` empty = pure deletion, `del` empty = pure insertion).

⚠️ **`apply` failure is a "return value", not a thrown error** (`nil, 原因` two values): `没找到` is a
**normal result** (the user changed the document, while the model was looking at an old version), and the command side should draw it as a conversation
message, not as a "command error". The reason sentence is plain Chinese, of the form:

> Change #1 could not find matching original text (the `-` lines must be verbatim identical to a contiguous segment in the document), e.g. `他慢慢地走了过来。`

⚠️ If something that is neither a table nor a string appears in `hunks` → **throw an error** (that's the caller's bug, not the model's
format problem, so it goes through another channel: see §0.2).

### 11.3 `nota.diff.parse_unified` —— another format: the `git diff` set

```lua
local files = nota.diff.parse_unified(git_output)
-- { { path = "a.md", added = true, deleted = false, lines = { { op = "del", text = "…" }, … } }, … }
```

**It is not the same format as the one in §11.1**, and don't expect one function to recognize both: `diff.rs` handles
**change blocks written by the model** (may omit fences, may mix in a sentence of explanation), while this handles the `---` / `+++` / `@@`
emitted by `git diff` / `diff -u` (**machine-generated**, it won't write it wrong, it only produces unexpected lines).
The two share only two things: **they hang under the same `nota.diff`** (the author only needs to remember one name),
**they output the same shape** (a five-tuple, see below, i.e. the lines that the `kind = "diff"` content block needs).

| Return field | Description |
|---|---|
| `path` | The path shown to the user: **already stripped of `a/`, the `b/` prefix, and the trailing tab** |
| `added` | This file is **newly added** (`--- /dev/null`) |
| `deleted` | This file is **deleted entirely** (`+++ /dev/null`, in which case `path` is the old path) |
| `lines` | Line by line, **five kinds of `op`** (table below). ⚠️ **An empty array = this really has not a single line** (normally only appears in the unparseable case of "the two are identical"); binary files now **also** have three lines to show |

The five values of `op` (since 2026-09-26, aligned with the diff view of the Folio Git extension):

| `op` | What it is | Drawn as |
|---|---|---|
| `del` / `add` | The replaced original line / the replacement new line | Red background strikethrough / green background underline |
| `ctx` | The **unchanged** part in the hunk (context) | Body text color, **no decoration at all** |
| `hunk` | `@@ -1,4 +1,4 @@`—only marks "which segment changed" | Blue text |
| `meta` | `diff --git` / `index` / `---` / `+++` / `\ No newline …` | Gray text |

⚠️ `text` for `del` / `add` / `ctx` **does not include the leading marker** (the UI adds `+` / `-` / space itself),
for `hunk` / `meta` it is **the whole line verbatim**.

**Three rules** (the `unified_diff.rs` file header has the same table):

| # | Rule | Why |
|---|---|---|
| 1 | Only recognize `---` / `+++` for paragraphs opened by `diff --git` | A deleted line can perfectly well look like `--- 这一行` (the original text is `-- 这一行`). The criterion is not "looks like a file header", but "it appears after `diff --git` and before the first `@@`". Cost: **a bare `diff -u` (without a `diff --git` line) parses to empty**—better not to draw than to treat body text as a file header |
| 2 | **Context lines are drawn too** (semantics changed 2026-09-26) | Previously only `del` / `add` were recognized, at the cost of not being able to see "which segment changed"—and the lines right next to the change are exactly what you need to judge "whether this change is right". Now they're drawn along with the hunk, **the quota is counted by drawn lines** (the comment on `MAX_TOTAL` on the plugin side says this). ⚠️ To add another kind of `op` you **must change the frontend first**: `PanelDiffLine`'s `op` is a five-way union, and extra values are **silently treated as `add`** (drawn green) |
| 3 | Paths must disable git's escaping | By default `core.quotePath=true` writes Chinese filenames as `"\344\270\255…"`, and `+++` lines also carry quotes, so the `b/` prefix can't be stripped. The host uniformly adds `-c core.quotePath=false` in `nota.git` (§7) |

⚠️ It is likewise a **pure function, requires no capability, doesn't touch documents**—one piece of text in, one table out.

### 11.4 ⚠️ Why this lives in the host, not in the AI plugin

It grew up together with the AI plugin, but **it is not AI-exclusive**:

1. Any plugin that "suggests changing the document to this" needs the same thing, and that block on the UI
`kind = "diff"`'s rendering **has long been the host's** (it's in the whitelist of §8.5).
One format implemented in two places will drift sooner or later, and the symptom of drift is "two lines that are clearly identical, yet it says not found";
2. It is **the only place that can corrupt the user's document**, so it must be pinned down line by line with unit tests.
On the Rust side one `#[test]` is enough; written in Lua it would need a host environment built first;
those 13 test cases of `diff.rs` are what pins it down (that round `cargo test` went from 121 to 134;
⚠️ that's the number **at the time**, the total is only recorded in `docs/06`, **the current value there is authoritative**);
3. The AI plugin's file also has to stay under the 1000-line cap (`docs/09` §4)—moving these 200 lines away is
**splitting by responsibility** (the plugin handles conversation, the host handles format), not to pad the line count.

⚠️ **`nota.diff` is only "parsing and applying"**: it **doesn't touch documents**. The line that writes it in
(`nota.document.set_text`) is always in the **plugin's** hands, which means—**the user always has to click
to confirm**. This is a product principle written down since the first version of this project (**AI output must not land directly in
the document**, for an example see the paragraph at the top of §14.2): the model makes mistakes, and "the document was quietly changed,
and the user only finds out after pressing Ctrl+Z" is the worst kind of mistake.

---

## 12. `nota.i18n` —— the plugin's own copy (always available)

> Added 2026-09-25. Implements `src-tauri/src/lua/api/i18n.rs` (including 6 test cases),
> how the language is chosen is in `src-tauri/src/lang.rs`.

The user's exact words that round were:

> Optimize the UI internationalization system. Support multiple languages. Plugins support it too. **Plugins must include English**.
> If the app language is in the plugin's language list, **use it directly**; otherwise, show "this plugin does not support your language",
> and **use English**.

### 12.1 There is only one rule: **the key is the original text, and a missing key falls back to the original text**

```lua
local T = function(s) return s end          -- 模块级存根（那时 `nota` 还没到手）
-- … on_load 的**第一件事**：
T = function(fmt, ...)
  local s = nota.i18n.text(fmt) or fmt      -- 查不到就用自己写的那句
  if select("#", ...) > 0 then return string.format(s, ...) end
  return s
end
```

`nota.i18n.text(key)` returns **`nil`** when not found (not an empty string, not the key name)—so the idiomatic
`or 原文` catches it. Three consequences:

1. The table **only writes the keys that need translating**: in `lang/zh-CN.toml` it's `"Stop preview" = "停止预览"`.
⚠️ **Since 2026-09-28 English is the original text** (decided by the user), so the translation table is usually **the Chinese one**,
the English one is not written; for plugins whose author's original text is Chinese it's the reverse (`zh-CN.toml` is almost empty,
writing a `name` is enough);
2. "This entry is missing from the table", "the language file is broken", "`langs` was never declared" all three cases degrade to
**the same behavior**: seeing the original text the author wrote. This is more solid than "the host provides a fallback"—a fallback needs something to fall back on,
and **the host doesn't know the plugin's keys**;
3. Authors **enter at zero cost**: they do not need to first learn a naming convention like `panel.title`.

⚠️ The cost is stated plainly: **changing the source text is equivalent to changing a key**, and that translation will **silently become invalid** (manifesting as falling back to
the source text, with no error). So the keys in the translation table are "the source text at that moment"—`tools/i18n-check.sh` ③ is exactly
for checking this (present in the table but not found in the code = dead key = FAIL).

⚠️ Lua **identifiers must not contain non-ASCII characters**: `local 一句 = …` is a **syntax error**,
not "it runs but is nonstandard" (§0.6). The language itself allows Chinese comments and strings, but new code comments
in the Nota repository still use concise English per project convention.

### 12.2 The four members

| Member | What it is |
|---|---|
| `app_lang` | Which language the host is currently speaking (`zh-CN` / `en`…). **Always present**, even if `langs` is not declared |
| `lang` | The name of the table actually used this time (`"zh-CN"`). ⚠️ **When `langs` is not declared, it is `nil`**—"no room for negotiation" does not mean "not knowing what language one is speaking" |
| `ok` | Whether the application language **is in the manifest's `langs`**. When `false`, the UI must show the message "This plugin does not support your language" |
| `text(key)` | Retrieve a piece of text. Not found → `nil` |

⚠️⚠️ **`ok` only looks at the manifest, not whether the file exists.** File missing → table is empty → everything under that language is source text,
which is **exactly** how `langs = ["en"]`, a plugin that ships no tables at all, should behave. Using file absence to determine
`ok = false` would make such plugins wrongly display "This plugin does not support your language", which is exactly backwards.
Failure to read the file will **log one entry** (through the debug gate, visible only when `NOTA_DEBUG=1`).
⚠️ Corollary: **`ok` is "manifest membership", not "translations complete"**—a
`zh-CN.toml` with only three lines of translation still counts as `ok = true`.

### 12.3 `langs` and negotiation (the host side)

Write `langs = ["zh-CN", "en"]` in the manifest. Three rules:

| Rule | Why |
|---|---|
| **Must include `en`** | English is the fallback when nothing matches. ⚠️ Precisely, it is **`lang.rs`'s `插件兜底`** (= `en`)—since 2026-09-26 the host has **another `应用兜底`** (**the application's own** landing point: where the UI lands when "follow system" is set in settings and the system language cannot be recognized. On 2026-09-26 it went through a round trip of `en` → `zh-CN` → `en`, and today it is also `en`; 📌 after the 2026-09-28 frontend language flip it **no longer has conditions**, see `docs/11` §2.4). That one is **unrelated to plugins**: **the fallback seen on the plugin side is always `en`**, and whatever value `应用兜底` takes does not affect this section. Authors can always write English but cannot write all languages—this is not "English first", it is "there must always be one that everyone must provide" (if missing, the host directly judges this manifest **invalid**) |
| Languages in the manifest **do not require** corresponding files | Absence means "everything under this language is source text", no error |
| **Without `langs`, no negotiation** | That message will not appear in the plugin bar; the source text from `main.lua` is always shown—third-party plugins do as they please, and this is the freedom left to them |

**How matching works** (`lang.rs::匹配`, the same set on both sides):

- Language tags are always compared in **BCP-47 hyphenated form** (`zh-CN`): writing `zh_CN` in the manifest is also accepted; file names
must still use the canonical form (`lang/zh-CN.toml`)—otherwise the same language would exist under several spellings at once;
- **Exact first, then by primary language prefix**: application `zh-CN`, plugin only `zh` → match (and vice versa);
- ⚠️ Prefix matching **only falls back to the "coarser" side** (`zh-CN` matches `zh`), and **does not** do the guess where `zh` matches
`zh-CN`: the text of `zh` may not be written for `zh-CN` (it may use `zh-TW`'s wording),
and if guessed wrong, the user sees **another kind of Chinese**, which is more baffling than seeing English.

**Where that message appears**: next to the page title in the plugin bar on this page + at the top of the panel. The text is produced by the **frontend**
(the entry in the Chinese table, which today lives in `src/i18n/zh-ui.ts`—`zh.ts` is just the aggregate exit for the four tables).

⚠️⚠️ **A counterintuitive corollary**: plugins **must** include `en`, and there are only two application languages (`zh-CN` / `en`)—
so **when the application language is `en`, that message cannot appear** (matching `en` always succeeds). Today it actually appears only under
the single combination "English-source plugin (`langs = ["en"]`) + Chinese UI". **The English version of that message
therefore cannot be produced for now**—it is kept for when languages are added later.

### 12.4 Where the tables are and what they are called

```text
plugins/你的插件id/
  plugin.toml        langs = ["zh-CN", "en"]
  lang/
    zh-CN.toml       # 只有译文；英语那份不写（见下）
  main.lua
```

- File names are **canonicalized language tags** (`zh-CN.toml`);
- ⚠️ **The English `lang/en.toml` is no longer written** (since 2026-09-28): English is the **source text**,
and every day that table lived it was merely copying the text from `main.lua`. The copies in the four built-in plugins
were all deleted during the flip. ⚠️ `langs` **still must include `en`** (the requirement from the previous table is unchanged),
it is just **no longer required to have a corresponding file**—the rule "languages in the manifest do not require corresponding files"
now holds especially for `en`;
- A table is a **flat** `键 = "字"` file (TOML). ⚠️ Keys may contain `=` and may be quoted,
but **do not** write nested tables—`lang::读语言文件` only accepts the flat level;
- **Reserved key `name`** = what this plugin **is called under this language** (the page title in the plugin bar and the row in the plugin list
are both overridden by it over the manifest's `name`). ⚠️ It **does not override the id**: the id is identity; event channels,
command names, and ledgers all depend on it, and not a single character may vary with language;
- **Reserved key `description`** (added 2026-09-27) = this plugin's **description under this language** (the small line in the plugin list). The rules are identical to `name`: it only overrides the manifest's `description` and **cannot change the id**; the primary language is English, so write English in the manifest and move Chinese into `lang/zh-CN.toml`; **the English table usually does not need to write these two entries** (`langs` in the three tables of §12.3 only governs language; reserved keys only govern name and description—two separate matters);
- `%` in translations is written as `%%` (the plugin's `T` goes through `string.format`, see the stub in §12.1).
⚠️ The **number and order of placeholders must match the source text** (`T` passes the **translation** to `string.format`
and then feeds in the source text's arguments; missing one causes misalignment); but **width may be changed according to the target language's conventions**—
the date in the writing statistics is a ready example: the source text `"%d-%02d-%02d %02d:%02d"` (for English
`2026-09-28 19:45`), Chinese writes `"%d年%d月%d日 %02d:%02d"` (`9月28日` does not zero-pad,
as decided on 2026-09-28).

### 12.5 ⚠️ Changing language requires a restart

`应用语言` is **computed once at startup** (`lib.rs` reads settings → `lang::有效语言` → stuffed into
`HostContext.应用语言` / `AppState.app_lang`), and plugins load their tables in `on_load`.
The frontend follows the host (`nota_app_lang`), so both sides switch together, and there will be no intermediate state of "English UI, Chinese plugin"
The rationale is written in `settings/general.rs::language`.

### 12.6 It **requires no capabilities**

Same criterion as `nota.diff`: it only reads the `lang/<tag>.toml` in **the plugin's own directory**—that is
a file the author ships, not the user's documents, not an arbitrary path. ⚠️ Plugins **cannot** use it to read other paths:
`text` accepts a **key**, and the host assembles the path itself (`dir/lang/<规范过的 tag>.toml`).

---

## 13. `nota.devserver` — start a local development server (requires `process.devserver`)

> Added 2026-09-25. The mechanism is implemented in `src-tauri/src/devserver.rs` (946 lines),
> and this table is in `src-tauri/src/lua/api/devserver.rs`.
> On Windows, the development server process is likewise started from `proc::background_command` and uses
> `CREATE_NO_WINDOW`, and no console window will pop up for background Node / npm / npx.

### 13.1 It is a **general mechanism**, not a backdoor for a particular plugin

"Preview the current document" is **not only Slidev**: Marp, mdBook, VitePress, and self-written static site
generators all need the same set—pick a free port, write the current document as the entry, start the process, wait for it to be reachable, embed it in the panel.
So **the mechanism stays in the host, commands and wording belong to the plugin**. `plugins/slidev/` is the first to use it (and is the built-in
live example).

### 13.2 ⚠️ The capability permits "that one command in the manifest"

The program name and argument template are written in the `[devserver]` section of `plugin.toml`, installed with the plugin and subject to
signature verification together; **the Lua side cannot supply a second program name**—`start` only accepts "which document" (same as `nota.git`):

```toml
[devserver]
cmd           = "npx @slidev/cli"     # 整条写成一句，面板上显示的就是这一句
cmd_env       = "NOTA_SLIDEV_CMD"     # 调试旋钮：能整条换掉 cmd
args          = ["{entry}", "--port", "{port}", "--no-open"]
entry         = ".nota-slidev-{doc}.md"
probe_args    = ["--version"]
probe_env     = { npm_config_offline = "true" }
project_marker = "node_modules/@slidev/theme-"
```

⚠️ `project_marker` is a **coarse** ruler: it only answers "is there such a thing in the root" (in the example above,
"is there a `@slidev/theme-*` directory"), and cannot answer "is **the one the document needs** present". The latter **differs from document to
document** (a `theme: seriph` document and a document without a theme do not need the same package), and cannot be written into
the manifest—so it is an input parameter **passed on each call**, see §13.3b.

⚠️ Conversely: a **signed malicious plugin** can still write that command as anything. This gate blocks
"a plugin secretly starting other processes", **not "a plugin doing bad things"**—the latter is governed by the trust decision at the installation step
(`docs/12`). **Do not treat this layer as a sandbox.**

### 13.3 Six functions

| Function | Parameters | What it does | Does it wait |
|---|---|---|---|
| `probe{}` | — | Get an **already-probed conclusion** (no network, no server) | **Does not wait**—if there is no conclusion, first return "checking" |
| `probe{root=}` | directory | Same as above, and specify which directory to use as the project root | Does not wait |
| `probe{need=}` | relative path | Same as above, and additionally asks: "does this path exist in the project root **or any of its parent directories**" (§13.3b) | Does not wait |
| `probe{force=true}` | — | Whether this machine **can** run it **right now**, **probed on the spot** | At most 20 seconds |
| `start{doc=, vars=}` | document id; optional manifest argument variables | Start the server and return only after its port is reachable. | At most 180 seconds |
| `status()` | — | The current session (`nil` if not running) | Immediately |
| `open_in_browser()` | — | Hand **this session's** address to the system browser | Immediately |
| `log()` | — | The last 30 lines of process output | Immediately |
| `stop()` | — | Tear down (kill the entire process tree + delete the entry file) | Immediately |

⚠️⚠️ **`start` blocks** (deliberately the opposite of its predecessor: the predecessor was called by a Tauri synchronous command, and waiting would freeze
the UI, so waiting was pushed to frontend polling; now this path goes through plugin commands, which are already on `spawn_blocking`
and can afford to wait, so that 500ms polling and its races are gone together). **Do not `start` in `on_load`**—
plugin loading is synchronous, and waiting 180 seconds there would stall startup.

`vars` supplies values for manifest argument placeholders. A placeholder that
occupies an entire `[devserver] args` item is omitted when its value is absent.
For example, `args = ["--theme", "{theme_arg}"]` only passes the theme value
when `start{vars={theme_arg="none"}}` is used. Values never pass through a
shell and always remain one argv item.

### 13.3a The two modes of `probe`, and the four modes of `state`

⚠️ **The difference between `probe{}` and `probe{force=true}` is "who is waiting"**, split apart only on 2026-09-26
(cause: a synchronous probe in the panel's `render` would make that page **render nothing**, normally 1.3 seconds,
worst case 20 seconds, `docs/07` BUG-36):

- **`probe{}` does not wait.** If there is a conclusion, return it; otherwise return `state = "checking"` and start the probe in the background. When it finishes, the host emits a panel invalidation and the frontend refetches that page. API v2.7 now provides `nota.timer` and `nota.event.on` for plugin-owned delayed work and host notifications, but this probe cache remains host-owned so a panel render never blocks for a probe.
- **`probe{force=true}` waits** (at most 20 seconds). Used when "the user just clicked" (`start`,
the "recheck" button on the panel): the conclusion given at that moment must be **the current one**.

`state` has **four** words in total, do not treat it as three:

| `state` | Meaning |
|---|---|
| `ready` | Probe succeeded: the command is available and the project root is found |
| `missing` | Probe succeeded, but **it cannot run**: the command does not exist / the directory is not that project's |
| `unknown` | **No conclusion** (no response within 20 seconds)—⚠️ the wording **must not** imply "not installed" |
| `checking` | **Not a conclusion**, but "probing in the background". ⚠️ Only `probe{}` can produce this mode |

⚠️ **The `checking` table only carries `state` / `command` / `root`**, and **deliberately does not give**
`version` / `detail` / `marker_found` / `need_found`: things not yet observed must not be placed in the fact table in advance.
⚠️ **Conclusions are cached, but the cache does not expire**—the plugin side has no reliable time available (the sandbox has **no `os`**;
`nota.document.stats().clock_ms` was only added on 2026-09-26, and this cache predates it, §5.1). What displaces old conclusions
is **user action**: changing the project root triggers a re-probe (discard if `root` does not match), and `force = true` can also displace it.
See the section on `docs/12` for details.

### 13.3b `need`: the plugin asks "what else does this document lack"

**"The machine can run it" and "this document can run" are two different things.** The former is what `probe{}` has always answered (is the command present,
is the project root correct); the latter was only added on 2026-09-26, prompted by a real user test:

```text
[nota] $ npx @slidev/cli /home/lqy/.nota-slidev-1.md --port 32791 --no-open
The theme "@slidev/theme-default" was not found and cannot prompt for installation
```

the panel said "can run" (the project indeed had `node_modules/@slidev/theme-`), and the process exited by itself two seconds later.
Cause: that document did not specify a theme at all ⇒ Slidev needs `@slidev/theme-default`, but what was installed was
`theme-seriph`—**"there is a `@slidev/theme-*`" and "there is the one the document needs" are not the same thing**.

```lua
-- 插件把自己要问的东西**拼成一条相对路径**交上去（Slidev 那份就是这么写的）
nota.devserver.probe({ need = "node_modules/@slidev/theme-default" })
```

The report has one more field, `need_found`, **three modes, do not read it as two**:

| `need_found` | Meaning |
|---|---|
| `nil` | **Not asked** (`need` was not passed this time, or what was passed is not a valid relative path) |
| `true` | Asked, **present** |
| `false` | Asked, **absent** |

⚠️ **`nil` and `false` must be kept separate**: forcing `false` into a `nil` situation is equivalent to the host drawing the conclusion
"it is missing something" on the plugin's behalf. The plugin's `describe_probe` also relies on this field to distinguish "the theme package this document needs
is not installed" from "only asked 'is it a project'" (the two sentences differ, and that field in the fact table differs too).

⚠️ **Relative path, and counted downward from the project root**: the host will look for it **together with each level of parent directories**
(Node resolving `node_modules` goes up level by level from the current directory). The host **only answers "present or not"**,
and does not explain what that thing is—"this is a theme" is for the plugin to know.
⚠️ Absolute paths, `..`, backslashes, and empty segments are all **not answered** (counted as "not asked"): there is no legitimate use for that path,
and the criterion is in `devserver/probe.rs::合法的相对路径`.
⚠️ **Why not let the plugin find it itself**: `nota.fs` is under the **workspace root** and **does not accept absolute paths**,
so the plugin cannot walk up the document's parent directories; the document's absolute path is only in the host's hands.

⚠️ The cache is computed **by (project root + what is being asked)**: switching to another document on the same machine (the required package changes)
triggers a re-probe—so two `probe{}` calls in the same panel `render` give **the conclusion for each respective one**.

⚠️ **One plugin has at most one session** (the key is the plugin id). ⚠️ The entry file is written in **the document's own directory**
(the server uses its parent directory as the project root, so that `![](./img.png)` resolves correctly), starting with a dot (it should not be conspicuous in the user's
file tree).

### 13.4 `kind = "frame"`: embed the view into the panel

In the panel, writing one `{ kind = "frame", height = 320 }` block is enough—⚠️ **`url` does not need to be written, and writing it has no effect**:
The host will erase it, then fill it in according to "this plugin's own session" (the `frame` row in the table in §8.5 has the complete
reason). Without a session there is no address, so the "embed someone else's page" route **does not exist**.

⚠️ "Open in browser" uses `open_in_browser()` (the address of this plugin's own session, which belongs to
`process.devserver`), **not** `nota.ui.open_url`—the latter only allows `https`,
and **deliberately** does not allow `http://localhost` (the note at the end of §8).

---

## 14. Four live examples (by line number)

> ⚠️ Line numbers drift as the file changes. When they do not match, **find by function name**.
> ⚠️⚠️ **2026-10-09: the source code is in the plugin repository `Nota-plugins`** (at the same level as the main repository, see
> §1 and `docs/11` §1.1); it is no longer under `plugins/` in this repository.
> **The line numbers in the table below were counted there on that day**—the previous version corresponded to the file from 2026-09-29, before `diff.lua` was split off,
> **before** the split, and the whole section was off by about two hundred lines (this table has never been recounted).

### 14.1 `Nota-plugins/plugins/git/main.lua` (799 lines + `diff.lua` 270 lines)—"how exactly to write a plugin"

> ⚠️ This one grew quickly on 2026-09-26 (commit tree / `git init` / Git identity), and on 2026-09-29, according to
> the line-count rule, **the entire diff preview block** was moved to `diff.lua` in the same directory (`docs/12` §5.9).
> Therefore, for the rows below marked with `diff.lua`, the line numbers are those of **that file**.

| Line | Content | What is worth learning |
|---|---|---|
| **`59-61`** | **Three display states: `show_graph` / `picked` / `compared`** | ⚠️⚠️ **The section in the whole file that should be read first** (2026-10-09). These four declarations (including the `show_diff` of `diff.lua`) were once crammed into the same block and were **deleted as a whole block** when the file was split: an undeclared name **is not a syntax error**—it is just a global assignment, and since a plugin has one Lua state, the name cannot collide with anyone else's—so it **survived for ten days**, until the user opened the commit tree and `#nil` threw `attempt to get length of a nil value (global 'picked')` on the spot. Criterion: `Nota-plugins/tools/git-panel-test.lua` + `tools/undeclared-globals.lua` |
| `80-85` | The table of `STATES` | **Four kinds of `state` → one plain-language sentence + one tone; the criterion exists in only this one place**. Previously `describe` and `tone_of` each wrote their own set of `if`, so changing one and forgetting the other produced "the list says staged, but the color is a warning color" |
| `82-84` | `label` **is also data** | `refresh` stuffs it into `e.describe` and broadcasts it to other plugins—translating it means other plugins also read the translation; this is **intentional** (one interface should have only one language) |
| `87-101` | `describe(entry)` / `count_untracked(entries)` | ⚠️ Both only consult that table and do not determine the state themselves |
| `109-139` | `refresh(nota, silent)` | **`silent` parameter**: when `on_load`, the user has not opened a folder yet, so "not a git repository" is only natural and **should not pop up a warning** |
| `110` | Use `r.code ~= 0` to determine failure | The caveat in §7.4—the table of `status()` **does not have `ok`** |
| `116` | `nota.ui.notify("这里不是 git 仓库：" .. r.stderr, "warn")` | Pass along git's raw error **following one's own words** |
| `126` | `nota.git.parse_status(r.raw)` | ⚠️ **Originally 40 lines of hand-written splitting; moved to the host on 2026-09-26** (§7.4) |
| `136` | `nota.event.emit("git:status", parsed)` | ⚠️ The channel's real name is `plugin:nota-git:git:status`; ⚠️ today **no one on the backend is listening** (§4.2) |
| `139` | `nota.ui.refresh()` | The sentence pushed to the **interface**. It is two different things from the previous line: `event` is for plugins, `refresh` is for the interface |
| `102-123` (`diff.lua`) | `run_diff(nota, argv)` | Run git once to get the diff text, `r.ok` (the table of `run` has this key) |
| `143-241` (`diff.lua`) | `diff_blocks(nota, text, cmd, untracked)` | Five kinds of `op` are colored by category; ⚠️ the number of untracked files is mentioned separately here, otherwise "there is a new file but it cannot be found in the diff" looks like a bug |
| `242-255` (`diff.lua`) | `diff_section(nota, …)` | ⚠️ **Must be written after `diff_blocks`**: that is `local function`; if written before, the call will be compiled into a **global** lookup—loading still succeeds, but drawing the diff reports `attempt to call a nil value` |
| `175` | `MAX_GRAPH = 60` | The tree draws at most 60 lines; the upper limit **is also clamped once more on the host side** (`log_graph`'s `n` is clamped to 1–200) |
| `182-212` | `row_text` / `is_picked` / `bond_action` | The string of text on the **right** of a tree row (short hash + branch label + title) and the key on the **left**. ⚠️ The root commit (`parent == ""`) **also has a key**, it just leads to the "empty tree" (`git show`) |
| `214-266` | `graph_blocks(nota)` | ⚠️ Does only two things: what sentence this row should say, and which command to run when clicked. **How to split the graph lines and how to recognize connector rows is entirely the host's business** (§7.4) |
| `221` | `rev-parse --verify -q HEAD` determines "there is no first commit yet" | **Does not recognize git's English sentence**—that sentence changes with version and language; recognizing it amounts to treating a translation as a protocol |
| `279-285` | `set_compared(nota, a, b)` | ⚠️ **Get the direction right**: use `merge-base --is-ancestor` to put earlier ones first, otherwise "red = deleted" is half false (§7.4) |
| `319-338` | `not_repo_blocks()` | **The right column and the edit area share one copy** (if each wrote its own, adding a button would require remembering to add it in two places). The "Initialize repository" button inside is the first step of "do everything inside the interface" |
| `340-352` | `has_identity(nota)` | The criterion is the **exit code** of `git var GIT_AUTHOR_IDENT`, not recognizing that **localized** error message |
| `354-376` | `review_blocks(nota)` | The copy in the edit area: **draws only the diff** (what the user asked for on 2026-09-25: "preview directly in the edit area"); when a key in the tree is clicked, what unfolds is **that pair**, not the working-tree copy |
| `378-526` | `panel_content(nota)` | Runs fresh on every read. ⚠️ The three places that "need human action" each provide a way out: not a repository → "Initialize repository"; identity not configured → "Fill in identity…"; there are changes → "Commit…" |
| `417-460` | The identity section + the `prompt` of the two fields | Cannot wait until commit fails to say it (by then the user is already thinking "is this feature broken?"). For how to write the two fields, see §8.5 |
| `528-559` | `M.commit(nota, message)` | First `add -A`, then `commit -m`; ⚠️ the identity gate is **after** `add` (if `add` does not succeed, it means this is not a repository at all, and saying "fill in identity first" then answers the wrong question); ⚠️ `"nothing to commit"` is separately recognized as "no changes to commit", **not an error** |
| `590-606` | `init_repo` command | `nota.git.run({ "init" })`—⚠️ **do not hard-code the branch name** (`git init` itself listens to `init.defaultBranch`, which is the user's configuration) |
| `608-627` | `set_identity` command | Both must be filled in; `git config` **does not carry `--global`** (writes `.git/config` into this repository, does not touch `~/.gitconfig`)—global configuration is a shared resource on the user's machine, and it is inappropriate for an editor plugin to change it on the user's behalf |
| `735-760` | Two `register_panel` | `id = "git"` (`location = "right"`) and `id = "review"` (`location = "main"`). ⚠️ `location` says **where this block belongs**, not "unfold it now"—unfolding is done by the `review_diff` command. ⚠️ `"right"` is the default value, written out only for readability: it originally wrote `"sidebar"`, and after that page was moved away it became BUG-14 (the panel does not appear anywhere) |
| `762-787` | Two `register_menu` | ⚠️ The two menu items point respectively to the **already registered** commands `commit` / `refresh`; "Commit…" carries `prompt`, **the same copy as the button on the panel** |
| **`789-792`** | **`pcall(refresh, nota, true)` + `nota.log.warn`** | **The section in the whole file most worth applying**: the call at the end of `on_load` must have a fallback, otherwise "the environment is not available" becomes "plugin failed to load" (§7.3). ⚠️ Also precisely because `refresh` will reach `notify`, and at `on_load` the frontend has not started yet—see the push/pull reminder in §8.1 |
| `795-798` | Empty `on_unload` | There is no state to persist—**leaving it empty is the correct approach**; there is no need to deliberately fill in content |

### 14.2 `Nota-plugins/plugins/ai/` - prompt, requests, chat, storage and panel

> Major revision on 2026-09-24: changed from "one question and one answer + preview" to **a multi-conversation dialog + a change block appended at the end**.
> The **format and implementation of the change block were moved to §11**; only two forwarding lines remain in this block.
>
> ⚠️ **Another revision on 2026-10-10** (the user: "Modify the AI plugin…… make it more modern, similar to this" +
> "**Put API and other settings in a dedicated window**" + "**Manage conversations with tabs, at the top**", referencing the
> AI panel of `markra-ref` in the workspace): the panel changed shape (**conversation tabs at the top** + the empty-state `hero`
> + preset small buttons and a circular send button in the rounded input card + "Copy" on each message + below the last answer
> "Retry"), and **the entire five-cell settings block was moved to "Settings → Extensions"** (the host draws it according to the
> five `[[settings]]` sections under `plugin.toml`, see `docs/11` §2.5). ⇒ This plugin **has become the first example of "using both ways of writing settings"**:
> today it only **reads** settings (`util.read_setting`) and does not write a single byte.
>
> The extension is split by responsibility into **eight Lua modules**.
> The dividing line is "**who touches what**"—this is also the most worth-learning part of this family (`docs/12` §5.9):
>
> | File | What it manages | What it touches |
> |---|---|---|
> | `main.lua` | Plugin shell: `on_load` / command registration / menu and panel declarations | Touches nothing; only handles wiring |
> | `util.lua` | Shared vocabulary: setting keys and default values, `read_setting` / `join_url` / `len` / `cut` / `trim` / `clean_error` / `now_ms` / **`stream_on`** | Read-only settings |
> | **`request.lua`** | **Send one request** (split out from `chat.lua` on 2026-10-04): the two paths of whole-segment/streaming, assembling the spec, parsing the response packet | Network (the only place) |
> | **`prompt.lua`** | System instructions, document identity, history labels and extension format notes | Pure prompt assembly |
> | `chat.lua` | Conversation state (`chats` / `cur` / `next_id`), `M.send`, parsing and applying change blocks, several state-changing commands | Document + network (via `request`) |
> | `store.lua` | Conversation **persistence**: a custom line format + encoding/decoding | `nota.data` |
> | `scope.lua` | "Files readable by AI": list `.md`, toggle, splice into the system message | `nota.fs` (read-only) |
> | `panel.lua` | Draw the conversation as the column of content blocks in the right sidebar | **Read-only, does not change a single byte** |
>
> ⚠️ **The dependency direction is one-way**: `request` / `chat` / `scope` / `store` / `panel` → `util`;
> `chat` → `request` / `scope` / `store`. **There are no reverse edges**—`store` does not know about anything
> above "conversation" (it only moves strings), and `request` does not know about "conversation" either (what it receives is a message table).
>
> ⚠️ **The split point is not "cut it in half arbitrarily"**; it is **something that still makes sense when taken out on its own**: `request.lua`
> viewed alone is "how to talk to an OpenAI-compatible interface", and the remaining half of `chat.lua` is
> "what is in a conversation and how to store it". The **trigger** for the split was the 300–800 line rule in `docs/09` §4—
> the batch of code for item 58 pushed `chat.lua` from 744 to 977, leaving only 23 lines to 1000.

`main.lua` (328 lines) block by block:

| Line | Content | What is worth learning |
|---|---|---|
| `1-95` | File header | Talks to any OpenAI-compatible interface (**key stored in plaintext**), the two-part structure of one answer, **AI output must not be written directly into the document**, multiple conversations (**persisted** since 2026-10-04), **variable names must not use Chinese** (§0.6)—plus **that "seven files" table** (the table above was copied from here) |
| `96-118` | Wiring and copy | `local util/chat/panel/store/scope/request = require(...)`; ⚠️ **The first thing to do after splitting is this**: each of those files has its own `T`, and in `on_load` you must **register them one by one with `bind_text`** — **missing one does not raise an error**; it just means the English in that block is not translated on the Chinese UI. ⚠️ There **used to be a `save_setting` here** (writing `api_key` / `base_url` / …) — after the five-cell settings moved to the settings page, **the whole block was deleted**; see below |
| `119-318` | `on_load` | In order: bind `T` (one by one for the six modules) → **`chat.load(nota)` reads the previous conversation back** (order matters: when the panel first pulls content, that record must already be in hand) → register commands (five presets / `send` / `new_chat` / `switch_chat` / `close_chat` / `reopen_chat` / `del_chat` / `expand_msg` / `toggle_scope` / **`toggle_scope_view`** / **`toggle_closed_view`** / **`retry_last`** / `apply_patch` / `discard_patch` / `review_patch`) → `register_panel` (`render = function() return panel.content(nota) end`, the "run now" item in §8.2) → put the five presets plus "New conversation" into the menu. ⚠️ **Every command body is only two or three lines** (call `chat.xxx` or `panel.xxx` and then `nota.ui.refresh()`): the logic lives in the modules, and the shell only does the wiring |
| `319-328` | `on_unload` | ⚠️ **Keys and conversations are deliberately not deleted**: uninstalling the plugin should not throw away what the user entered or the records they chatted (settings and conversations are already on disk) |

The most worthwhile places to look at in `chat.lua` / `request.lua` / `panel.lua`:

| File · Line | What is worth learning |
|---|---|
| `chat.lua 68-84` | Limits: `SHOW_MSGS` / `SHOW_DIFF_LINES` / `MAX_CHATS` / `HISTORY_MAX`. ⚠️ Every number is "the panel cannot fit it / sending it is too expensive", and each states what happens when it is exceeded |
| `chat.lua 85-126` | `PRESET_ORDER` + `PRESETS`. ⚠️ The order is **written as a separate array** instead of iterating with `pairs`: `pairs` order is not guaranteed, so that row of buttons on the UI would change position every time it is reopened, and no error would be raised. ⚠️ The preset `ask` writes **the sentence the user would say** — it must appear in the conversation as a user message |
| `prompt.lua` | Owns the stable system prompt, compact GFM contract, current-document block, history labels and extension format notes. The diff contract is mirrored in `diff.rs` and §11. |
| `chat.lua 201-329` | Conversation state. ⚠️ Identity uses **numbers**, not indexes (after one is deleted, all indexes shift forward, while the panel buttons store numbers); an out-of-range index **falls back to the first one** without an error; ⚠️ identity is also **closure-clean** (when `chat_is_fresh` changes `cur`, it must recognize the id, otherwise the "freshness" of two conversations will contaminate each other) |
| `chat.lua 421-495` | `M.send` — **all network paths are collected in this one function** (the network part is now just one line of `request.ask`). Failures also **stay in the conversation** (`role = "error"`), rather than "the panel flashes and the entered content is lost"; ⚠️ if the new reply **has no change block → the previous one is invalidated** (if it is kept, the "Apply" clicked a few turns later will be the outdated one). ⚠️ The fourth parameter `again` (added 2026-10-10) = "**no longer append a user message to the conversation**"; "Retry" goes through it — **do not copy a `send` inside `retry_last`**: if you copy a second one, one of them will definitely drift |
| `chat.lua` send/stream completion | `request.ask(...)` streams full snapshots. On failure, clear the temporary preview explicitly; on success, keep it until the refreshed panel replaces it. Half replies (`r.partial`) still enter the transcript. See §9.1. |
| `chat.lua 510-539` | `M.retry_last` (added 2026-10-10): discard the **last answer** and resend using the previous user message. ⚠️ The criterion is "**the last item is `assistant`**" — if the end is an error explanation, do not offer it (retrying once gives the same result); ⚠️ that **pending change is also invalidated** (it most likely came from this answer, and retrying will bring a new one) |
| `panel.lua 502-` | `M.content`: the order of the whole column (**tabs → model row → messages/empty state → pending changes → input card → two secondary toggles → the two expanded blocks → "where are the settings"**). ⚠️ Those two blocks (readable files / closed conversations) are **collapsed by default**, and the state lives in this module (`show_scope` / `show_closed`, same as `diff.lua`'s `show_diff`): when expanded, each takes half the screen, while the main focus should only be "messages + input box" |
| `request.lua 56-79` | Section comment: **two paths, one table** (when each of whole-response / streaming is used). ⚠️ The **output shape of the two paths is exactly the same**, so `chat.lua::M.send` does not need to know which path was taken — the decision is made only once in `M.ask` |
| `request.lua 80-97` | `build_spec`. ⚠️ ⚠️ **`stream = true` is written only on the streaming path**: if the whole-response path writes it, some services will switch back to an SSE body, and that path **has no line-by-line parsing code**, so parsing the whole thing as JSON only yields "not JSON". One fewer key written means one fewer place that can go wrong on both sides |
| `request.lua 104-126` | `preflight`: **the two checks that both paths must perform** are extracted into one place — the symptom of missing one copy is "on the streaming path, the address lacks `https` and a stack trace is thrown directly at the user" |
| `request.lua 245-331` | `stream_request`. ⚠️ Four details are all indispensable: **`buf` accumulates until a newline before it counts as a line** (block boundaries are not line boundaries), `
` 要掐（SSE 就是 `\r\n`）、**`[DONE]` does not stop** (that is the server's wrap-up, not an interruption), **what is pushed is the full text, not an increment** |
| `request.lua 336-352` | `M.ask` — **the decision of "which path this round takes" is made only here**. ⚠️ The criterion for falling back to the whole-response path is `partial == ""`: **once any text has been received, do not fall back** (that is "the answer was cut off halfway"; sending again would request the same passage twice, and on usage-billed services this costs real money) |
| `panel.lua 495-578` | `M.content(nota)`: settings → conversation list → messages → pending changes → **readable files** → presets → input box. ⚠️ **When there is no key, not even the input box is drawn**: if it were drawn, the user would type something, press send, wait a few seconds, and get "no key has been entered yet" |
| `panel.lua 176-270` | How a message is drawn. ⚠️ The assistant message displays **the body text after removing the change block** (the change block is drawn separately below; if both places drew it, what the user needs to read would be sandwiched in between); ⚠️ the number `clip(body, 15000)` is **aligned with both ends** (the fallback for a piece of text on both the host and the frontend is 20000, see §8.5) |
| `panel.lua 402-494` | `settings_blocks`: **five rows of current state + five buttons** (since 2026-10-04, the fifth row is the current state of "display while generating", and the fifth button toggles it). ⚠️ `secret = true` masks **the display of the input box** and does not change storage (§10) |

⚠️ **Testing it end to end requires a stub service**: `tools/stub-openai.py` (can use `--mode stream` to generate SSE,
the recipe is in `docs/06` §5.13); **the logic of the streaming path** is additionally run headlessly by `tools/ai-stream-test.lua`
(stub host, millisecond level). The two paths do not verify the same thing; see the file header of that script.

### 14.3 `plugins/slidev/main.lua` (508 lines) — "how to write a plugin that needs an external tool"

> Added 2026-09-25: **a plugin split out from the program itself** (before that, `slidev.rs` /
> `commands/slidev.rs` / the three frontend files were all part of the host). It is the first sample of the generic mechanism `process.devserver`
> and also the most complete example of **that copy-writing approach** (§12).

| Block | What is worth learning |
|---|---|
| File header | "**Delete this directory, and 'Preview' leaves no trace in Nota**" — the criterion for splitting out a plugin (the user's own words), and "request four capabilities, each of which must have a place where it is actually used" |
| `local T` stub + rebinding in `on_load` | The complete version of the approach in §12.1: **rebinding must be the first thing `on_load` does** (`nota` only arrives at that point); in the translation, `%` must write `%%` |
| The installed-or-not block | Call `nota.devserver.probe{}` (**without waiting**, §13.3a) to get a **`Probe` fact table** (`state` / `version` / `command` / `root` / `marker_found` / `need_found` / `detail` — ⚠️ **there is no `message`**; ⚠️ `state` has **four** words, and `checking` can only be produced by the non-waiting path), and then the plugin's own `describe_probe` translates it into **five levels** + one plain-language sentence + a fact table. ⚠️ **The verdict belongs to the plugin, the facts belong to the host**: the sentence "`x` not found" in `detail` is the host's original text, and the plugin **branches on it** (command not found = probably Node is not installed; command exists but fails offline = probably Slidev is not installed), so changing the wording on one side requires thinking about the other side (the branch at `devserver.rs`); at `missing` it is **not a hard block** — the button changes to "Try anyway" (probing is an educated guess, not proof), and there is another "Re-detect" button next to it; **the two "not installed" levels also have an extra "See installation guide on the official site"** (`open_guide` command → `nota.ui.open_url`, added 2026-09-26, `docs/07` BUG-35). ⚠️ **The `checking` level gets only one button** ("Detect now" = the `probe{force=true}` path), and **does not draw the fact table** — things that have not been seen yet must not be put on display. ⚠️ The fifth level (`notheme`, added 2026-09-26) goes through the `need` path in §13.3b above: the `theme:` in the document frontmatter is translated into a package name and submitted for query (`theme: none` is not queried, and paths containing `/` are not queried either); if it is missing, say "the theme package required by this document is not installed" and give two options: install it or change the document — ⚠️ this level **does not provide** "See installation guide on the official site" (that guide on the official site cannot fix "missing a package"), but it is still "Try anyway" |
| Start preview | `nota.devserver.start{ doc = id }` — ⚠️ **it blocks until the port is reachable**, so this path must be initiated by a **command** (commands run on `spawn_blocking`), and **must not be called in `on_load`** |
| Panel | `register_panel{ wide = true, render = … }`: one `kind = "frame"` block (`url` is filled in by the host, §13.4) + status + buttons; "Open in browser" goes through `nota.devserver.open_in_browser()` |
| Shutdown | The "Stop preview" button on the panel calls `stop()`; ⚠️ the plugin's `on_unload` **deliberately does nothing** — the session belongs to the host, and when the process exits, `RunEvent::Exit` → `stop_all()` cleans up as a fallback (killing the entire process group). ⚠️ **There is no `nota.ui.review`**: this plugin does not spread anything into the editor area (that is used by the AI plugin's change preview, §8.6) |

### 14.4 `plugins/stats/main.lua` (**current count on 2026-10-07**: 902 lines + `ticks.lua` 269 + `share.lua` 262 + `ledger.lua` 170 + `long.lua` 172 + `cards.lua` **155** + `plugin.toml` 91 lines) — "how to write a plugin that needs to move with time"

> Added 2026-09-26, **changed to "one round" in the second round on the same evening** (user: "The ECG references a sports watch's exercise
> record. There is a start, pause, and stop"), **the third round on 2026-09-27 added "today's ledger" and the share image**
> (user: "ECG sharing supports the all-day state, and should also support the state of a particular record. Also the horizontal and vertical axes'
> tick marks should be labeled"), **the fifth round on 2026-10-04 changed the panel itself to the sports-watch layout**
> (the user sent two screenshots of "exercise records" + one word "reference", and settled the layout: one record per
> **box**, buttons reduced to one toggle), **later on 2026-10-04, the sixth round: the large-number window changed to an adjustable Δt**
> (user: "Count typing speed, not globally, but the number of characters typed within a certain delta t.
> This delta t can be changed on the extension's settings page, default 5 seconds. It should be a slider, from 1 second to
> 1 minute.") — this batch also gave **the host, for the first time, the ability to "draw a settings cell for a plugin"**
> (`[[settings]]` + `settings.own`, see `docs/11` §2.5). Writing statistics is **the smallest of the four built-in plugins**
> (four capabilities, no network, no menu), and the only one that is `live = true`.
> What makes it worth using as a sample is not "how the feature is done", but **that it got the "real-time" path working and wrote
> the cost on its own head**.
>
> ⚠️ It is **the most complete example of "panel buttons"**: five states with **seven** buttons in total (`idle` 1 /
> `running` 2 / `paused` 2 / `done` 1 / `share` 1), all relying on `kind = "buttons"`
> + `nota.command.register`, **buttons consume no capabilities**. ⚠️ The fifth round merged "Start recording / Go another
> round" and "Pause / Resume" **into one toggle** (user: "Combine into one toggle: 'Start/Pause/
> Resume' one button plus 'End'") — the reason for merging is not just one fewer button: the original two different sentences
> **went through the same branch of code** (`start`); on the state diagram they were originally two names for the same action;
> after merging into one toggle, "this one pushes this round forward by one step" is one row in the `TOGGLE` table.
>
> ⚠️ **It is the only one of the four that persists to disk** (since the third round): a plain-text ledger appended by day
> (`days.txt`, `nota.data` + `data.own` capabilities). A round's ledger **still lives only in memory**
> — a round is "the exercise just now"; it would be strange if it were still there after a restart.
>
> ⚠️ **It was split into four parts on 2026-09-27, and a fifth part was added on 2026-10-04** (`main.lua` +
> `ticks.lua` ＋ `ledger.lua` ＋ `long.lua` ＋ `cards.lua`）：
> that day the host had just learned `require` (`docs/12` §5.9), and this plugin's `main.lua` was right up against the 1000-line
> hard line (999 lines, "to add a line you must first delete a line"). The first thing split off was **the only part that does not touch state** —
> ticks and "how numbers are written" (`num_text` / `clock_span` / `date_text` / `stamp_text` / `spread` /
> `three_ticks` / `round_tick` / `clock_tick` / `day_ticks` / `window_ticks` →
> `ticks.lua`, after the split `main.lua` was 910 lines); **on the same day it was split twice more by the same criterion** —
> the file-format half of `days.txt` (`ledger.lua` 170 lines) and the long-term ledger algorithm (`long.lua`
> 172 lines, how the window is determined, how the daily average is calculated), finally `main.lua` was **938 lines** (it later grew back,
> because the features of the third and fourth rounds were all added to it itself). ⚠️ The latter two times **encountered no new problems** — `require`
> mechanism was right the first time, and that is exactly what was gained by using "the only part that does not touch state" as the first user.
> ⚠️ **The fifth round (2026-10-04) split it again, with exactly the same criterion**: this batch changed the panel to the sports-watch
> layout, and `main.lua` hit 1055 lines (exceeding the 1000-line hard line), so "② small-text data overview +
> ④ record card" were moved to `cards.lua` (141 lines, `main.lua` fell back to 985).
> ⚠️ This part is **different** from the previous four: it needs to read `main.lua`'s state, so it uses **an explicitly passed-in
> `ctx` table** (`main.lua`'s `card_ctx()`) instead of an upvalue — `require` is one-way, and referencing back
> would be a cycle. ⚠️ `ctx` **may only read**: if those functions wrote back, it would become "state hidden in parameters",
> which is exactly what the criterion "split off the only part that does not touch state" is meant to avoid.
> ⚠️ `ticks.lua` **does not recognize `nota`**: on the translation side, its own `T` is first a "return as-is" stub,
> Replaced by `main.lua` inside `on_load` (`nota` was not yet available at module load time).
> ⚠️⚠️ **Every `.lua` that gets split out must be added to `tools/doc-sync-check.sh`'s `PAIRS`**, and
> **add it at the "split" step**—that gate (⑤) only scans `src` and `src-tauri/src`, and **does not look at
> `plugins/`**; plugins rely entirely on `PAIRS` to write each entry one by one. This pitfall has been hit **twice on this one plugin**
> (09-26 the entire directory was left unregistered, 09-27 `ledger`/`long` two files were left unregistered), see `docs/11` §1.3.1 for details.
> ⚠️ It was also the target of that rename: **plugin name "Writing ECG" → "Writing Stats", directory `plugins/heartbeat/`
> → `plugins/stats/`, id `nota.heartbeat` → `nota.stats`, panel id `heartbeat` → `stats`**
> (user 2026-09-27: "rename the ECG plugin, call it Writing Stats plugin" + "it's fine, you can change it later, there are no users yet").
> ⚠️ **The id is a storage key** (data directory, enabled state, and provenance records are all indexed by it); changing it should have come with a one-time migration;
> this time, because "there are no users yet", it was **deliberately not written**—if there are real users in the future and the id is changed then, a migration must be written first.

| Area | What is worth learning |
|---|---|
| File header | Three things were written into one table: **what to add on the host side** (`heartbeat.rs` + `nota.document.stats()`, the latter gained a `words` on 2026-09-27) / **what was added on the plugin side** (from round three: two **generic** tables, `nota.time` and `nota.data`—not a dedicated opening made for this plugin; the reasoning is in the file headers of `lua/api/time.rs` / `api/data.rs`). ⚠️ The reasoning in the sentence "**do not add a timer to Lua**" is the core: giving a plugin a timer is equivalent to changing "**the plugin is called to run**" into "**the plugin can wake itself up**", and all four of locks, threads, errors, and disabling would have to be redefined (`docs/12` §4.7a) |
| **Round** | ⚠️ **Before round two it was "automatic continuous timing"**: as long as the panel was open it collected, with no start and no end. Now it is a **four-state state machine**: `idle → running ⇄ paused → done →` ("another round") `running`. ⚠️ `done` is the state that **keeps the results for people to see**, not a reset—the curve and those numbers are all still there, and only pressing "another round" goes through `reset_round()`. ⚠️ **Pause is a "state", not "something stopped"**: the host still pulls every second and `tick` is still called, only that branch does not accumulate |
| What makes the table stop | ⚠️ **Switching documents = automatic pause** (not termination): the raw material is `stats().words`, that is, the "characters/words" count of **the current document**; after switching away, that number no longer has anything to do with the start of this round, and continuing to collect would record a fabricated increment. "Pause" was chosen over "terminate" because the user is most likely just taking a look at another file. ⚠️ For two new documents that have never been saved, `path` is both an empty string and **cannot be distinguished**; in that case it does not pause (a known rough edge, written in the file header) |
| When it is not open | ⚠️ When the panel is **not displayed**, the frontend does not pull (`docs/12` §4.6: only the active page is pulled), so `tick` does not run either. ⚠️⚠️ This **is not the same as "pause"**: during that time it still goes into the **total and duration** (the user really is writing), but **no points are recorded and no peak is computed**—there is no sampling in between, and drawing it would produce a fake spike (counting five minutes' worth as "300 characters typed in this second"). So the gap branch (`GAP_MS`) **only accumulates** |
| What is counted | ⚠️ **It does not read the keyboard**. It counts how much more `stats().words` is than last time. Hence four rules: characters typed in other windows do not count / deleted characters do not count / **one Chinese character and one English word each count as 1** / **pasting a large block counts** (`words` is the only length signal the host provides; it cannot be distinguished, and it should not be forcibly distinguished). ⚠️ These four rules are written in the table in the file header, not scattered in the code—they are **the definition of this thing**. <br>⚠️ **Before 2026-09-27 it read `stats().chars` (code points)**; the user explicitly asked that day to change it to count by word ("note, if it is English, count words")—the rules and costs are in §5.1a. ⚠️ Therefore in `days.txt` **numbers on old dates are code points and numbers on new dates are character/word counts**; two conventions in the same file: **no conversion was done and no version field was added** (there were no users then, and `days.txt` is this machine's own record), but **do not compare old data with today's** |
| The s on the chart | The user's exact words were "s is the typing quantity", while each point here plots **the instantaneous speed at that moment** (characters/minute). The reason is "a cumulative curve is a line that keeps going up, not like an ECG". ⚠️ **The big number and the last point on the curve are deliberately not the same number**: the big number is the **time-weighted average** over the most recent Δt seconds (stable, answering "how fast now"), while the curve is per-sample (jumpy, answering "how it went just now"). If this sentence is not written down, the next person will go "fix" it |
| The big number has two meanings | In `running`/`paused` it is **the most recent Δt seconds** (it needs to be "real-time", and the round average barely moves right after starting), while in `done` it switches to the **whole-round** average (the label changes accordingly to "this round's average speed")—the same data with a different window, exactly what a sports watch does (look at current pace while running, average pace when done) |
| ⭐ **Δt window** (round six, 2026-10-04) | User: "do not count globally, count **the typing quantity within a certain delta t**" + "this delta t can be changed on the extension's settings page, default 5 seconds... it is a slider, selectable from 1 second to 1 minute". So that hard-coded `WINDOW_MS = 60000` was replaced with a settings entry: a `[[settings]]` in the manifest (the host draws the slider, §2.5 of `docs/11`), and on the plugin side `window_ms()` **reads `nota.settings.get("window_seconds")` fresh on every shot**. ⚠️ **Read fresh, do not cache**: after the host writes it, it sends a "should re-pull" signal; if cached, the user would have to restart after dragging the slider—"dragged it and nothing happened" is exactly the behavior this entry should least have (test (24a) pins this: change the window at the same moment, and the reading must change on the spot). ⚠️ **Never trust numbers from outside**: the settings file can be edited directly by the user with an editor, writing `0` / `"五秒"` / `999` / or simply deleting that line; none of these may **be allowed** to make this shot compute an absurd division—they all go through "if it is not a number, default to 5 seconds, then clamp into 1..60" (`window_ms()`, with test (24b) pinning each case). ⚠️ **The default value exists on both sides** (`default` in the manifest and that `DEFAULT_WINDOW_S` in the plugin): the manifest copy is for drawing the UI, the plugin copy is the fallback when the file is corrupted; the symptom of the two being inconsistent is "the slider can be dragged to 60, but the plugin computes with 20", which is completely invisible in the UI |
| **Freeze** | ⚠️⚠️ In `paused` the big number **directly uses the frozen value** (`frozen_rate`), and **must not call `average_rate` again**. Reason: during pause not a single sample is deleted, and the "most recent Δt seconds" window is computed by `now`, so as the second hand moves, samples slide out—without freezing it would **drop by itself right before the user's eyes** (measured 69 → 53 and still dropping; not dropping to a dash, but sliding all the way). ⚠️ This bug was caught by `tools/stats-state-test.lua`; it is not visible in the frame when the window opens. ⚠️ After round six there is one more of **the same family** (the (23) group): right after "continue", `live` is `nil`, and `shown = live or frozen_rate` will bring out **the old value from before the pause** (in Lua `0` is true and `nil` is false)—so "continue", like "start", must clear that value |
| Sampling | `take_sample` first checks the state (if it is not `running`, return directly and only reset the baseline), then checks three "restart" conditions: **document switched** (`path` changed) / **first time** (`last_t == nil`) / **gap** (`GAP_MS` elapsed). ⚠️ The gap rule is not fussiness: without resetting, five minutes' worth would be counted into the interval of **the last** sample, producing a fake spike on the curve. ⚠️ Two careful divisions: `dt <= 0` (pulled twice within the same millisecond → `inf`) and `add < 0` (a large deletion dragging the average speed down). ⚠️ **Accumulation happens before the gap check**—this is exactly where the convention "gaps also count toward the total" lands |
| How weighting is computed | ⚠️ What is stored is `{t, dt, add}` and **not** the computed speed: average speed must be **time-weighted** (`(add1+add2)/(dt1+dt2)`); storing speeds and then averaging them is wrong—sampling intervals are unequal (the heartbeat is once per second, but the moment the user switches over there is an extra pull), and computing speed first and then averaging biases toward the segments with short intervals. ⚠️ The whole-round average goes through `total_add / elapsed_ms` and **not** by summing `samples`: `samples` keeps only three minutes, and **deliberately excludes the gap segments** |
| Too short, no number | If the sample span is insufficient, return `nil` and the panel draws a dash. ⚠️ **Both places use it** (the most recent Δt seconds and the whole round): three characters in two seconds multiplies out to 90 characters/minute, which is not anyone's writing speed, it is a division. ⚠️ **The threshold is `min(Δt, MIN_SPAN_MS)`, not a hard-coded 10 seconds**: if hard-coded, then when Δt is dragged to the 1-second notch a number would never appear (requiring 10 seconds of samples to compute an average for a 1-second window is equivalent to the lower half of this slider being broken). Conversely, when Δt is dragged to 60 seconds the threshold is still 10 seconds—**not** "however large the window is, you must wait for a span that large": that would make the user drag to 60 and then sit staring at a dash for a minute (test (24c) pins both ends) |
| Buttons | `开始记录`/`暂停`/`继续`/`再来一轮`/`终止`/`制作本轮分享图`/`制作今日分享图`/`返回`—⚠️ The first four are **four faces of the same toggle**, and the table in `TOGGLE` picks one face by `phase`. ⚠️ This section moved into `share.lua` on 2026-10-04 (`share.buttons_for(ctx, phase)` / `share.share_buttons(ctx)`): it and the share-image card are two halves of the same thing (**what to put on this screen**), and crossing 1000 lines together with `main.lua` was the direct reason for splitting it out; when moving it, the same rule as `ticks.lua`/`cards.lua` was followed—**read-only**, `ctx` is a value table the host builds on the fly, and the module does not write back. ⚠️ The panel **draws only the buttons that can currently be pressed**; a grayed-out button is worse than not drawing it. ⚠️ The two share buttons also have a layer of **the plugin's own** criteria (`needs`: `can_share`)—**when there is nothing to share, that button does not appear at all** (`total_add == 0`'s round, no writing yet today); the reason is written in the sentence above `SHARE_BUTTONS`: a button that "only yields an empty message when clicked" is worse than a gray button. ⚠️ `needs` **is not sent to the frontend**; the plugin itself filters it out in `buttons_for`. ⚠️ Every command first changes the state, then calls `nota.ui.refresh(PANEL_ID)` to make this page redraw **immediately** (otherwise it would have to wait for the next heartbeat, and pressing it would feel unresponsive) |
| **The panel's four blocks** (round five, 2026-10-04) | The order is ① heatmap ② small-text data overview ③ buttons ④ record cards. ⚠️ The user's reference was those two **sports watch** screens, so ④ is **one box per record** (`kind = "cards"`: round icon + big number + small text, with the summary on the line below)—**the formerly separate curve block (`kind = "chart"`) was folded into this round's card** (a narrow 36px-high curve with no scale: that height cannot fit "which minute"). ⚠️ The big numbers of the three records **are each a different thing**, and this is intentional: this round's end is **speed** (the user's first sentence was "big red number/minute"), while today's and long-term ends are **character counts**—they are "accounts", not "how fast right now"; if this round were also changed to a character count, this panel would no longer have "how fast now" anywhere. ⚠️ The "whole document" number **appears only once, in the summary line below the record cards** (previously it was written once in this block and once on the share image—the same number written in two places will sooner or later have one place forgotten). ⚠️ When there is not a single record, **that summary line is still sent**: on the idle screen it was originally the only number—(the following item changed that)📌 **2026-10-07 (user's exact words "default to the watch interface") changed one thing**: **the idle screen is also laid out as the same watch face**; the four lines of small text in ② (all 0) and the this-round card in ④ (big number shows `0`, curve empty, small text "this round · 0 characters · 0 seconds") used to be **skipped entirely** in idle, leaving only one explanatory sentence + one button on the screen, so you could not tell what this panel was for. ⇒ **The four phases are now "the same watch face, just different numbers"** (a real watch also shows 00:00 when powered on). ⚠️ The idle big number **must not go through `num_text(shown)`** (in idle `shown` is `nil` and would be drawn as a dash—that is the shape of `running` just starting, not "not started yet"). 📌 **Second sentence the same day: "'long-term records' should also be shown by default"**⇒ **The heatmap in ① was also changed**: previously there was a `st.days <= 0` on `share.lua::long_blocks`, and "not a single character written" meant that block was not sent at all—now **an empty ledger is still drawn** (a whole field of empty cells + "in the last N weeks, you wrote 0 characters on 0 days"). ⚠️ The only criterion that has not changed is "even the date cannot be read" (when `long.stats` gives `nil`, still not a single block is sent: without a date axis the cells cannot be laid out). ⚠️ The threshold for the long-term **record card** is as before (`days >= 2`, the same as the share button) |
| `render` | ⚠️ **Runs fresh on every pull** (§8.2), so what is stored in `local` is only **history** (`samples`) and **accumulators**, with no "computed results". ⚠️ It uses **five** panel blocks: `cards` (round five's ④; `value = ""` expresses "no conclusion yet", and **must not write 0**, which would mean "there is a conclusion, just not typing") / `heatmap` (the long-term ledger, sent by `long_blocks()`) / `fields` (the three lines of small text in ②) / `buttons` / `text` (§8.5)—⚠️ After round five **it no longer uses `chart`, nor `separator`**: the formerly separate curve block was folded into this round's record card (the narrow curve in `cards`). ⚠️ The `chart` block type **still exists** (the whitelist in §8.5 is a shared vocabulary, not this plugin's list), it just has **no consumers at the moment** |
| A necessary honesty | `{ kind = "text", tone = "muted", text = T("只在面板开着的时候记录。") }`. ⚠️ **Without writing it, a user who switches away for half an hour and comes back will see an empty curve, and there will be nothing on the panel explaining why that stretch is empty**—when the panel is **not displayed**, the frontend does not pull (`docs/12` §4.6: only the active page is pulled), so what this plugin records is "the time the user spent staring at this panel", not "the complete history of this document" |
| Registration | `register_panel{ live = true, render = … }`—⚠️ **That line `live = true` is the entire source of "real-time"**; delete it and this panel degrades to "pull once only when switching over" (see the three costs in §8.2 as well) |
| **Two ledgers** (round three) | ⚠️ "This round" and "today" are **two** ledgers, and their conventions must be the same before they dare to sit side by side: both accumulate in that branch `running` of `take_sample` (the same line of code feeds both). They differ in only three places: the ledger is **in memory vs persisted**, the curve is **per-sample vs per-minute** (today's is a bucket of "how many characters were written in which minute"), and the horizontal-axis labels are **relative vs clock time**. ⚠️ **Pause is not counted** (that branch returns early)—that is what the four words "net typing time" mean |
| **Crossing midnight** (round three) | Today's ledger is bucketed by `nota.time.now().ymd`, and when the day changes, the previous ledger is **saved first, then a new one is opened**. ⚠️ A round **counts on the day it started**: starting at 22:00 and ending at 00:30 the next day, this round's character count and round count land on **the previous day** (the user's intuition at the time was "I have not written anything today"). This criterion is in `roll_day()`, and the first section of the tests pins it |
| **`days.txt`** (round three) | ⚠️ **Plain text, human-readable, directly deletable**: one header line (`d <ymd> <字数> <毫秒> <轮数> <峰值>`) + one line per minute (`m <ymd> <当天的第几分钟> <字数>`), with one line `v1` in the file header. The reason for choosing it over a binary library ("wherever there is state the user cannot see, the cost must be written down") is in the `lua/api/data.rs` file header. ⚠️ If the user deletes it, **nothing breaks**: today's ledger starts over, and old charts are unaffected |
| ⚠️ **The order of `prune_days`** (round three) | Keep only the most recent `KEEP_DAYS` (7) days. ⚠️ It **must be defined before `load_ledger`**: Lua declares before use, and writing it later makes it an undeclared global name—the symptom is that **people who can read the ledger back cannot load the plugin instead** (`attempt to call a nil value`), while people with an empty ledger are all fine, so it never shows up on the development machine. This bug was caught by `tools/stats-state-test.lua` (the groups that load the real `days.txt`) |
| **Share image** (round three) | The plugin **only provides fields** (`kind = "share"`, one of the sixteen panel block types); the host draws it (`ui/share-card.ts`, 1080×1350). ⚠️ Two ranges, two cards: `share_round` (this round) / `share_day` (today), sharing one variable `share_scope`—⚠️ It **covers `phase`**, and `phase` does not move at all, so after viewing the image, pressing "back" returns to exactly the screen you were on. ⚠️ When entering this screen, **persist once first**: the numbers on the card come from memory (already the latest), but "the last image seen before closing Nota" and "the numbers on the ledger after restart" should be the same copy |
| **The two-axis scale on the card** (round three) | ⚠️ The horizontal axis is **provided by the plugin** (`x_ticks`); the vertical axis is **inferred by the host from the extremes** (that axis is compressed by `pow(比, 0.42)`, positions are not equally spaced, but every tick label is a **true value**, same principle as a logarithmic axis) |
| **Make the scale like an "instrument ruler"** (round four, 2026-09-27) | User: "I want that scale to look like an instrument ruler" + "if it is the whole day, then use one hour as the unit for the horizontal-axis ruler" + "at the hour, use a slightly larger font to mark which hour it is". It landed as three things: ① this round's card is still **three ticks** (`开始 / N 分 / 结束`; only when a round runs to a whole hour is the middle tick rewritten as "2 hours" and given `big`); ② **today's card switches to an hourly ruler** (`ticks.day_ticks`: choose 1/2/3/4/6/8/12 hours per tick by span, every tick is **on the hour** and carries `big = true`)—⚠️ **if fewer than two ticks fit, fall back to three ticks**: when only seven or eight minutes have been written today, the hourly ruler has only one `22:00`, which is harder to read than the scale; ③ both cards carry `x_minor = 4` (subdivide between major ticks into 4 cells = one cell per 15 minutes, but **minor cells have only lines, no text**). ⚠️ `big` and `x_minor` are both **semantic**: "this tick is on the hour" / "how many cells a major tick is subdivided into"—**font size and line length belong to the host** (`ui/share-card.ts`: `24` → `30`, `大单位` only recognizes `=== true`) |
| **The two quirks of `three_ticks`** | ⚠️ ① **Later writes win**: when there are few points, "middle" and "last" land in the same slot; keeping the middle would make the right end unable to say "end" (what is replaced is **the entire tick item**, not just the label—otherwise the "small text" `big = nil` would be left behind); ② `label_of` can return a string or return `{ label = …, big = true }`, which is how "on the hour" is carried |
| **Why the whole "today" set may or may not be present** | When `nota.time` cannot be obtained (`pcall` fails), **the entire today set does not appear**, rather than showing a fake date—"a ledger that writes the wrong date is much worse than no ledger" (the comment at `wall_clock()`). ⚠️ Capability-wise this can never happen (`nota.time` requires no capability); it is written to follow the same rule as `document.stats()`: **if you cannot get it, do not say it** |
| **How it was verified** | ⚠️ This batch's behavior is all about "**how time moves**", and the four branches `GAP_MS` (15 seconds), `MIN_SPAN_MS` (10 seconds), crossing midnight, and 7-day trimming **cannot be set up by hand-clicking**. So the main force is the **headless state test** `tools/stats-state-test.lua` (stubbing `nota`, with the clock advanced by the test itself, **24 groups / 198 assertions**, covering the conventions of the two ledgers, the bytes of `days.txt`, the fields and scales of the two cards, crossing midnight, reload and trimming, the whole-day hourly ruler, and **fresh reading and clamping of the Δt window**); the window-opening pass only checks "whether it draws correctly". ⚠️ After the plugin split out `ticks.lua`, this test **gained one line `package.path`** (the host's `require` is in the sandbox, and the real Lua `require` has to add `plugins/stats/` to the search path itself), and before every `load` it clears `package.loaded.ticks` / `long` / `ledger` / `cards` / **`share`** (in the sandbox each plugin gets a fresh Lua, and the cache does not cross instances anyway; these five each have a stub for `T`, and if not cleared they cross-contaminate). ⚠️⚠️ **Its assertions are written in Chinese, and the Chinese comes from `lang/zh-CN.toml`**: after the plugin was changed on 2026-09-28 to "write English in code, put Chinese in the table", the line `i18n.text` in the stub **kept returning `nil`**, so `T()` all fell back to the English original, while the assertions were written in Chinese—**the entire test silently rotted for 67 assertions** (it is not among those four gates, so nobody noticed). On 2026-10-04 it was fixed so that **the stub really reads that table**: thus the Chinese in the assertions is evidence of two things at once—"this original sentence is in the table" and "the translation is this sentence". ⚠️ **Changing copy (English original or translation) must change this in the same batch**. ⚠️ The four groups in round six (24a–24d) verify the **host writes, plugin reads** entry: the test's stub gained a `opts.settings` (`{ get = … }`), so "dragging the slider" in the headless test is just **swapping in a settings table and pushing another shot**—which is exactly why it can be verified without opening a window. How to run: `docs/06` §5.29b |
| Copy | `local T` stub + rebinding in `on_load`, using the simplest form from §12.1 (the same one as the other three built-in plugins). `langs = ["zh-CN", "en"]` in `plugin.toml`—⚠️ **must include `en`** (the fallback when nothing matches; without it the host judges this manifest invalid) |

---

## 15. Quick reference: capability → function

| Capability (literal in the manifest) | Unlocks |
|---|---|
| *(Not required)* | `nota.version` / `nota.api_version` / `nota.plugin_id` / **`nota.assets.read`** (§1.1) / `nota.log.{info,warn,error}` / `nota.command.register` / `nota.event.{emit,on,off}` / `nota.timer.{after,every,cancel}` / `nota.diff.parse` / `nota.diff.apply` / `nota.diff.parse_unified` (§11) / **`nota.i18n.*`** (§12) / **`nota.time.now()`** (§16.1) / **`nota.json.decode`** (§17) |
| **`data.own`** | **`nota.data.dir` / `read` / `write` / `remove`** (§16.2) — ⚠️ only the **plugin's own** directory is allowed through; this is not the same thing as `fs.*`
| `document.read` | `nota.document.get_text` / `get_path` / `get_title` / `get_revision` / `is_dirty` / **`stats`** / **`get_selection`** (§5.1; ⚠️ returns the **selected text segment**, not an offset) |
| `document.write` | `nota.document.set_text(text, expected_revision?)` / `append_text(tail, expected_revision?)` (undoable `replace-all`) / `insert_at_cursor` (does not modify the mirror; editor commits a real transaction) |
| `fs.read` | `nota.fs.read` / `exists` / `list` / `root` / `relative` / `open` |
| `fs.write` | `nota.fs.write` / `remove` |
| `process.git` | `nota.git.run` / `status` / `parse_status` / `log_graph` / `diff` / `repo_root` |
| **`process.devserver`** | **`nota.devserver.probe` (`{}` does not match, `{force=true}` matches, §13.3a) / `start` / `status` / `open_in_browser` / `log` / `stop`** (§13; ⚠️ what is allowed through is **the one command in the list**) |
| `network.http` | `nota.http.request` / `get` / `post` (§9) / **`stream`** (§9.1, added 2026-10-04) |
| **`ai.context.read`** | **`nota.ai.format_context`**（§19） |
| **`ai.context.write`** | **`nota.ai.add_format_context` / `clear_format_context`**（§19） |
| `ui.notify` | `nota.ui.notify` |
| `ui.panel` | `nota.ui.register_panel` / `refresh` / **`show`** / `review` / **`stream`** (+ `render` panel DSL, §8.5; + `wide`; + **`live`**) |
| `ui.menu` | `nota.ui.register_menu` （+ `prompt`） |
| `settings.own` | `nota.settings.get` / `set` / `all` （§10） |

⚠️ The **existence of the table** and the **existence of the members in the table** are two separate layers; see `docs/11` §3.4 and §8.4 of this document.
⚠️ This table describes **the visibility of the host API**, not "the upper limit of what a plugin can do" —
For those side channels such as `io` / `os`, see `docs/12` §5.

---

## 16. `nota.time` and `nota.data` (added 2026-09-27)

The two sections are written together because they are **two halves of the same thing**: writing statistics needs to keep the "today" ledger
(`docs/07` item 65, second round), and then it was discovered that the plugin lacks two things — **"which day today is"**
and **"where to store this string of ledger entries"**. Neither should be improvised from what is already available.

⚠️ The capability requirements of the two sections are **intentionally different**: `nota.time` is always available, while `nota.data` requires applying for
`data.own`. See the beginning of each for the criteria.

### 16.1 `nota.time.now()` — wall clock (**requires no capability**)

```lua
local t = nota.time.now()
-- t = {
--   now_ms = 1780000473000,   -- Unix 毫秒（墙钟）
--   day_start_ms = 1779984000000, -- **本地**今天 0 点的 Unix 毫秒
--   ymd = "2026-09-27",       -- 按天分桶的**键**
--   y = 2026, mo = 9, d = 27, -- 本地年月日
--   hh = 22, mi = 14, ss = 33, -- 本地时分秒
--   wday = 6,                 -- 星期几，**0 = 周一**……6 = 周日
--   tz_offset_min = 480,      -- 本地相对 UTC 的分钟数（东八区 = 480）
-- }
```

| Field | Type | Purpose |
|---|---|---|
| `now_ms` | integer | Timestamp records and compute "how long ago" |
| `day_start_ms` | integer | Determine whether a record counts as "today" (`now_ms >= day_start_ms`; it changes by itself at the moment of crossing midnight) |
| `ymd` | string `"YYYY-MM-DD"` | The **key** for bucketing by day. ⚠️ It is already a string; compare it directly with `==` or `<`, **no need to parse it again** |
| `y` `mo` `d` `hh` `mi` `ss` | integer | Assemble a human-readable date. ⚠️ `mo` / `d` / `hh` **do not pad with leading zeros**; if you need something like `22:14`, you must do the `string.format("%02d", t.hh)` yourself |
| `wday` | integer 0–6 | **0 = Monday**, 6 = Sunday. ⚠️ This starting point is **fixed** (it is used for table lookup in `time.rs`); changing the starting point would shift "Wednesday" by a whole day, and that kind of error is only visible on specific dates |
| `tz_offset_min` | integer | Lets you see the machine's time zone at a glance when troubleshooting "why is the date wrong". ⚠️ It is a **by-product**, not an independent piece of identity information |

#### ⚠️ Why one call returns a whole set instead of separate `now_ms()` / `today()`

Because of **crossing midnight**. If it were split into several functions, the plugin might get "yesterday" from the first one and
"today" from the second; the two sets of values would contradict each other, and it would be impossible to tell which half was wrong. So there is only one entry point,
and those cells in the table are **guaranteed to come from the same instant** (the paragraph at the top of the `time.rs` file).

#### ⚠️ Why it is the **local** date, not UTC

`plugin/package.rs::今天()` uses UTC; there it only records a `added_at` entry in the trust table (**signature verification does not read it,
and the UI does not display it**), so being off by a day does not matter. Here it is **completely different**: this date will be drawn into the **share image**,
and the user will send it out — "today is September 26" being off by one day is the kind of error that is only pointed out
**after it has been shared with others**. So this is one place where it is worth pulling in chrono.

#### ⚠️ It requires no capability, but it is not "cost-free" either

It does not read documents, does not read the disk, and does not read any of the user's data — it just reports the system clock; the criteria are the same as
those two tables `nota.diff` / `nota.i18n` (see the list at the top of `api/mod.rs`).

⚠️ Conversely, **it cannot tell the plugin "where the user is"**: the time zone offset is a by-product of "this machine's local time at this moment".
If you really want to ask for a name like `Asia/Shanghai`, it is not here, and a separate capability will have to be opened in the future.

#### Why it cannot be computed by itself in the sandbox

`os` / `date` / `require` are all on the **removed** whitelist (`lua/mod.rs::硬化的_lua()`).
The only other time available to the plugin is the `clock_ms` provided by `nota.document.stats()` —
That is a **monotonic clock** (milliseconds since application start): taking differences is correct, but it **cannot answer "what day is it now"**,
it starts from 0, has no time zone, no epoch, and keeps ticking upward one tick at a time even across midnight.

### 16.2 `nota.data` — the plugin's **own copy of the data** (requires `data.own`)

```lua
nota.data.dir                     -- 字符串：那座目录本身的路径
nota.data.read(name)              -- → 文本 / nil（**文件不在就是 nil，不报错**）
nota.data.write(name, text)       -- → true
nota.data.remove(name)            -- → true（**本来就没有也是 true**）
```

The location is fixed at:

```text
$XDG_DATA_HOME/nota/plugin-data/<插件 id>/
# 本机就是 ~/.local/share/nota/plugin-data/nota.stats/
```

⚠️ `<插件 id>` must pass through `paths::安全文件名` (all non-ASCII is replaced with `_`), so even if the id
has `/` mixed in, it cannot carry out a path.

#### Why open a separate table instead of using the two existing ones

| Existing | Why it doesn't work |
|---|---|
| `nota.fs` | It is **enclosed within a tree** (`resolve_in`: after canonicalize it must fall under that tree). ⚠️ As of 2026-10-10 that tree is **workspace root → the directory containing the active document** (see the paragraph in §6.1), so it still works when "no folder is open, only a single document is open" |
| `nota.settings` | That is **settings**: the types it can store are deliberately small (text, numbers, booleans, **no tables, no arrays**). But a writing record is naturally **a series** of records; using the settings file as a database turns it into a blob with no schema |

So this is a **third thing**: a directory + a series of text files. The plugin defines its own format (if it wants to store JSON, it
assembles it itself), and the host only guarantees "**this is yours, others cannot touch it, and it survives restarts**".

#### Why "a series of text files" instead of "a key-value store"

Because the first user that needed it (writing statistics) wanted **a per-day appended ledger**, and text files
have the advantage of being **understandable to a human on the spot and directly deletable**. A binary store would turn "plugin data" into a black box that users
cannot troubleshoot. ⚠️ Paired with this is the rule in `paths::plugin_data_dir`: **deleting this
directory only means that plugin's memory is gone** (today's records start from scratch), and not a single byte of the document body is
affected — plugin data **must not** become something where "deleting it loses the document".

#### Three hard boundaries

1. **Names accept only ASCII letters, digits, and `.` `-` `_`**, length ≤ 64, no separators, and must not be
`.` / `..`. ⚠️ **Deliberately different** from `settings.rs::键合法吗`: here `.` is additionally allowed
— data files are **files**, and a name like `day-2026-09-27.txt` having a suffix is perfectly normal; settings keys
must not contain dots because TOML treats them as nested-table syntax. ⚠️ **Subdirectories are not supported** — to categorize, please
use filename prefixes yourself (`day-2026-09-27.txt`); once multi-level paths are allowed, the "directory traversal" topic
would have to be answered again here, and there is no real requirement for it.
2. **Writes are atomic**: first write `<名字>.tmp` (fsync), then rename. When the plugin crashes in the middle of writing to disk,
what the user sees should be "the previous ledger", not a truncated ledger. ⚠️ The suffix is **added by the host**,
so the plugin cannot use it to overwrite someone else. ⚠️ The write order is **fsync then rename**; the reverse
could, on power loss, produce an empty file where "the name already points to the new file while the content is still in the page cache".
⚠️ Permissions 0600, directory 0700, the same set as `plugin-settings`.
3. **A single read or write is capped at 1 MiB**. This is **foolproofing**, not defense against malice — the plugin can already call once per second,
and without a cap a buggy loop could fill the user's disk. ⚠️ When the limit is exceeded, **an error is reported and not a single byte
is written** (the check happens before `ensure_dir`, so not even the directory is created). To really store something larger
(such as an image), you must first decide where to store it; that is another decision.

#### ⚠️ Three places that "look like they should error but actually don't"

| Case | Result | Why |
|---|---|---|
| The file for `read` does not exist | `nil` | "Never recorded yet, starting from zero" is a **normal state**, not an error. ⚠️ But **failing to read it** (permissions, not UTF-8, over the limit) **must error**: those two cases mean the opposite things ("this ledger is broken, the user should know" vs "never recorded yet"), and silently merging them into one would **treat a broken ledger as a new day** |
| The file for `remove` does not exist | `true` | The same rule as `settings.set(k, nil)`: the semantics of `remove` is "**guarantee it is not there**", not "delete an existing file" |
| The directory does not exist yet | Create | `write` will first `ensure_dir`. ⚠️ Only `write` creates it — `read` / `remove` do not (reading a directory that does not exist yet should yield `nil`) |

#### ⚠️ It is not the same thing as `fs.*`; the two capabilities are **two doors**

`data.own` **only grants access to the one directory above**. With it installed, the user's documents are **still unreachable** —
the `fs` pair encloses the workspace, while this one encloses the plugin's own corner. Only with **both** is it
"can write anything"; with only this one, the plugin cannot even reach the door of the document directory.

⚠️ This is also the source of the criterion for the row "**plugin reads and writes arbitrary paths**" in `docs/10` §11.2:
there are altogether **three mutually independent** places where a plugin can touch the disk (the workspace / its own settings file / its own data
directory); there is no fourth, and no one of them can be exchanged for another.

#### ⚠️ The first-layer criterion (`lua/api/mod.rs`)

```rust
if manifest.has(Capability::DataOwn) {
    set(nota.set("data", data::build(lua, &manifest.meta.id)?), lua)?;
}
```

⭐ This one **has no second layer** (compare `nota.ui`, where each of the four capabilities is judged once): this table has just four functions,
**all four appear together and disappear together** — because they enclose the same directory, unlike `ui.*` where the four capabilities
each govern one thing. When `data.own` is not requested, `nota.data` is `nil`, not an empty table that "errors only when called".

---

## 17. `nota.json` (always available, added 2026-10-04)

```lua
local v, why = nota.json.decode('{"a":[1,2,"三"]}')
if v == nil then
  nota.log.warn("读不出来：" .. why)
end
-- v.a[1] == 1、v.a[2] == 2、v.a[3] == "三"（⚠️ 数组下标从 1 起）
```

`nota.json.encode(value)` is the inverse and is always available. Tables with consecutive numeric keys encode as JSON arrays; other tables encode as JSON objects. Use it when a string field must contain JSON, such as an OpenAI `tool` message or a tool-call argument.

| Parameter | Return |
|---|---|
| A piece of **text** | Success: **one value** (table / string / number / boolean); failure: **`nil, "原因"`** (a plain Chinese sentence with the error location) |

⭐ **Requires no capability.** It does not know about documents, does not touch the disk, does not go online — the criterion is the same as `nota.diff` /
`nota.time` / `nota.i18n`: this one merely "views a piece of text as a table", and there is no new door to open.

#### ⚠️ Failure **does not throw**; it returns `nil, 原因` — this is deliberate

The two channels in §0.2: **environment failures return, author mistakes throw**. "This text is not valid JSON" is an **environment**
issue (the response is the gateway's HTML error page, the model added an extra comma), and the plugin should be able to **catch it and say something human**,
rather than letting a stack trace float in front of the user. Therefore:

| What is passed in | Result |
|---|---|
| `"{"` (half of it) | `nil, "…第 2 个字符处就断了…"` |
| `"不是 JSON"` | `nil, "…"` |
| `{a = 1}` (**a table**) | **Throws** — the author wrote the parameter wrong |
| `true` | **Throws** — same as above |
| `"123"` | `123` (a number) — ⚠️ the top level of valid JSON can be a number |
| `"null"` | a `nil`, **no second return value** — ⚠️ see below |

⚠️ **When the top level is `null`, what is returned is "a `nil` with no reason"**, which looks **very much like** a failure:
in this case `local v, why = nota.json.decode(s)` while `v == nil` and `why == nil`.
The criterion is **`why == nil` means "it really was parsed, and the answer really is `null`"**.
(Merging it with failure into one is not acceptable: `null` is a **normal** JSON value,
"the response is `null`" and "the response is not JSON" are two different things, and the plugin reacts to them completely differently.)

#### ⚠️ Why add it (instead of letting the plugin write its own decoder)

The host **is already doing this** (`lua/api/http.rs::json_to_lua` — `r.json` is what it provides),
and a plugin hand-writing another copy is writing the same thing twice. And **no one would notice if the hand-written copy broke**:
it would be wrong only on some particular escape or some particular nesting, the few test cases would happen not to touch it,
and the symptom would be "occasionally one answer shows up as garbled text".

`nota.json.encode` follows the same array/object rule as host request bodies. Empty Lua tables encode as JSON objects, not arrays.

⚠️ It is a **pure function**: parsing the same text twice yields two unrelated tables, and modifying one
does not affect the other (no shared state).

---

## 18. `nota.process` — requires `system.exec`

```lua
local r = nota.process.run({
  command = "git",
  args = { "status", "--short" },
  timeout_ms = 10000,
})
```

The only allowed commands are `git`, `pandoc`, and `slidev`. A path or another command is rejected. Arguments are strings, at most 64 entries, 4096 bytes each and 32 KiB together. `stdin` is optional and capped at 1 MiB.

`cwd` is optional. It defaults to the workspace root, or to the saved active document directory when no workspace is open. An explicit cwd may be relative or absolute but must canonicalize inside that same sandbox. Symlink escapes are rejected. The timeout defaults to 30 seconds and clamps at 300 seconds.

Success returns `{ok, command, cwd, stdout, stderr, stdout_truncated, stderr_truncated}`. A nonzero exit code is represented by `ok = false`; a missing executable returns `{ok = false, error}`; a timeout also includes `timed_out = true`.

---

## 19. `nota.storage` — requires `state`

```lua
nota.storage.set("preferences", { theme = "dark", columns = { 1, 2 } })
local value = nota.storage.get("preferences", {})
nota.storage.delete("preferences")
nota.storage.clear()
```

Storage belongs to one extension at `plugin-data/<id>/storage.json`. Keys are ASCII letters, digits, `.`, `-`, or `_`, up to 64 bytes. Values use the same JSON conversion as `nota.http` bodies and `nota.json.encode`.

Writes use a private temporary file, `fsync`, and rename. The directory is mode 0700, the file mode 0600, and the complete JSON object is capped at 1 MiB. `get` returns the supplied fallback (or nil) when a key is missing. `delete` and `clear` return whether anything changed.

This is the structured state API. `nota.data` remains available for file-oriented plugins and is not replaced.

---

## 20. `nota.mcp` — requires `mcp.client`

The client is outbound only. It connects to Streamable HTTP MCP servers on `localhost`, `127.0.0.1`, or `::1`; remote hosts are rejected. It does not reopen Nota's removed public MCP server or create a listening socket.

```lua
local listed = nota.mcp.tools("http://127.0.0.1:3000/mcp")
if listed.ok then
  local called = nota.mcp.call("http://127.0.0.1:3000/mcp", "read_file", {
    path = "README.md",
  })
end
```

The first request performs MCP `initialize`, stores `Mcp-Session-Id` when supplied, and sends `notifications/initialized`. JSON and `text/event-stream` replies are both accepted. Responses are capped at 2 MiB and requests use a 30-second timeout.

`request(url, method, params)` exposes the lower-level JSON-RPC method. `tools(url)` calls `tools/list` and adds the returned `tools` array at the top level. `call(url, name, arguments)` calls `tools/call`. All three return `{ok = true, result = ...}` or `{ok = false, error = ...}` so MCP failures remain structured values for the extension.
