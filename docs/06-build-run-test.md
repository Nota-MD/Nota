# 06 · 依赖、构建、运行、调试与测试

> 最后同步：2026-11-14
>
> 本文是 `AGENTS.md` §3 的**展开**。§3 给的是"三条命令"，这里讲**为什么是这三条**、
> 每一步的已知陷阱、不接显示器怎么看界面、以及 `cargo test` 里那 599 条各钉住了什么。
>
> ⚠️ **测试数只在本文记数（Rust 当前 690 ／ 前端当前 1769）**，别处一律写"见 `docs/06`"。
>
> ⚠️⚠️ **2026-10-09：插件源码与它的工装搬去了独立仓库**（`Nota-plugins`，与主仓库
> 同级）。⇒ 本文里凡是写 **`tools/pack-plugin.py` / `tools/stats-state-test.lua` /
> `tools/ai-stream-test.lua` / `tools/stub-openai.py` / `tools/stub-slidev.py`** 的命令，
> 都要在**那个仓库的根目录**跑（那几份文件 2026-10-09 起不在本仓库）。插件那边自己的
> 闸是 `bash tools/check.sh`；宿主怎么找到插件见 `docs/11` §1.1。
> ⚠️ **这个数别照抄——以现跑为准**（`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l`
> 与 `cargo test --lib` 报的 `N passed` 两半互证）。同一目录可能有别的会话在改，
> 本文这段 2026-09-27 当天就落后过两次（见 §6.2 那段"当前 N 条"）。
> 理由见 `docs/07` §4 第二条漂移登记：这个总数已经漂过一次了。

---

## 1. 依赖

### 1.1 系统包（容器里那份）

**只在构建/运行时要，不随 Nota 分发。** 许可证与分发口径见 `THIRD-PARTY.md` §3。

```sh
# 一次性。容器里跑，`-u 0` 免密（宿主的 sudo 要密码）
podman exec -u 0 tauri-dev dnf install -y gcc gcc-c++ make pkgconf-pkg-config \
    webkit2gtk4.1-devel openssl-devel libappindicator-gtk3-devel librsvg2-devel \
    nodejs npm git
```

| 包 | 干什么 | 少了它会怎样 |
|---|---|---|
| `gcc` / `gcc-c++` / `make` / `pkgconf-pkg-config` | 编译 Rust 与 `mlua` 的 vendored Lua 源码 | `cargo test` 第一句就失败 |
| `webkit2gtk4.1-devel` | Tauri 在 Linux 上的 WebView | ⚠️ **Tauri 2 用的是 webkit2gtk **4.1**，与 Folio 的 `webkitgtk-6.0` 不是同一个 ABI**，装错那个照样编不过 |
| `openssl-devel` | TLS | 构建期报 `openssl-sys` 找不到 |
| `libappindicator-gtk3-devel` | 托盘图标（Tauri 的可选件） | 构建期链接失败 |
| `librsvg2-devel` | 图标渲染 | 同上 |
| `nodejs` / `npm` | 前端工具链（容器里是 Node **v22.23.1**） | `npx vite build` 无从谈起 |
| `git` | 内置 Git 插件的**运行时**依赖 —— `nota.git` 是起 `git` 子进程，不是 libgit2（为什么见 `docs/13` §`nota.git` 文件头） | 插件加载**成功**，但每次调用返回一张 `code != 0` 的结果表、`stderr` 写「找不到 `git` 命令，请先安装 git」 |

容器里另有 `Xvfb` / `xdotool` / `ImageMagick(import)`，**无头目检要用**（见 §5）。
它们不在上面那条安装命令里——是 toolbox 镜像自带的，`podman exec tauri-dev command -v Xvfb xdotool import` 可确认。

### 1.2 Rust crates（`src-tauri/Cargo.toml`）

**许可证不在这里记**——那份清单在 `THIRD-PARTY.md` §1，两处不要各写一份。

| crate | 声明 | 在这里做什么 |
|---|---|---|
| `tauri` | `2`, features `["protocol-asset", "devtools"]` | 宿主框架：窗口、IPC、WebView。`protocol-asset` 给 `asset:` 协议（CSP 里那个 `asset:` 源）；`devtools` 让 **debug 构建**能开 WebView 检查器（配合 `capabilities/default.json` 的 `core:webview:allow-internal-toggle-devtools`） |
| `tauri-plugin-fs` | `2` | 前端直接读写文件的通道。⚠️ **注册了但没给权限**——`capabilities/default.json` 里**没有**它的任何 permission。原则写在那个文件的 `description` 里：能用 Nota 自己的 `#[tauri::command]` 走通的，就不开插件权限 |
| `tauri-plugin-opener` | `2` | 用系统默认程序打开 URL。开了 `opener:allow-open-url` |
| `serde` / `serde_json` | `1` / `1` | 序列化。插件命令的入参出参走 JSON（`commands/plugin.rs` 文件头解释了为什么不定自定义类型） |
| `argon2` / `rand_core` | `0.5` / `0.6` (`getrandom`) | Developer bridge password hashing and OS-backed random salts/session tokens |
| `tiny_http` | `0.12` | Authenticated Host Control HTTP listener. It is bound only while developer mode and the bridge setting are enabled |
| `tauri-plugin-screenshots` | `2.2` | Window enumeration and capture for the authenticated `capture.window` method |
| `toml` | `0.9` | 读两个 TOML：插件清单 `plugin.toml` 与用户设置 `settings.toml` |
| `mlua` | `0.12`, features `["lua54", "vendored", "serialize", "send"]` | Lua 5.4 插件运行时。四个 feature 各有用处，逐条见 §1.4 之后那段 |
| `thiserror` | `2` | `NotaError` 的样板代码 |
| `dirs` | `6` | 探 XDG 目录。**只在 `paths.rs` 里用**——散落的 `dirs::config_dir()` 是将来换存法时最先烂掉的地方 |
| `ureq` | `3`（默认 feature：`rustls` + `webpki-roots` + `flate2`） | **只给 `nota.http` 用，也就是只给插件用**（2026-09-24）。选它是因为它是**同步**的——插件那一侧本来就是一条阻塞的 Lua 调用，宿主放进 `spawn_blocking` 即可；换 `reqwest` 得把 async 引到 Lua 桥的每一层。⚠️ 默认 feature 就**不依赖系统 OpenSSL**（容器里不用装 `libssl-dev`），而**开 `native-tls` 会把系统库拖回来**。见 `docs/13` §9 |
| `notify` | `8` | ⚠️ **零引用**，见 §1.4 |
| `similar` | `3` | ⚠️ **零引用**，见 §1.4 |
| `shlex` | `1` | ⚠️ **零引用**，见 §1.4 |
| `tauri-build` | `2`（`[build-dependencies]`） | 构建期代码生成，`build.rs` 里就一句 `tauri_build::build()` |
| `libc` | `0.2`（`[target.'cfg(unix)'.dependencies]`） | `window_registry::process_alive`：Unix 上用 `kill(pid, 0)` 清掉已死进程的窗口登记。⚠️ **不要**挂在 `target_os = "linux"` 下——macOS 也是 `unix`，Linux-only 声明会让本机 macOS `cargo check` 报 `cannot find crate \`libc\`` |

#### `mlua` 的四个 feature，每一个都是必需的

| feature | 不加会怎样 |
|---|---|
| `lua54` | 默认是 Lua 5.5/最新；`Lua 5.4` 是 Nota 对外承诺的版本（`AGENTS.md` §1） |
| `vendored` | 把 Lua 5.4 源码编进二进制，不依赖系统 `liblua`——**容器里根本没有 `liblua`** |
| `send` | ⚠️ **`Lua` 要放进 Tauri 的托管状态（跨线程），不加这个 feature 整个结构编不过**。而报错信息**不会提到** `send` 这个 feature。这条也写在 `AGENTS.md` §4b |
| `serialize` | `commands/plugin.rs` 用 `mlua::LuaSerdeExt`（`to_value` / `from_value`）在 JSON 与 Lua 值之间转 |

### 1.3 npm 依赖（`package.json`）

| 包 | 干什么 |
|---|---|
| `@milkdown/kit` | 编辑器内核总包：ProseMirror + remark 的封装。`preset/commonmark`、`preset/gfm`、若干 `plugin/*` 都从它进 |
| `@milkdown/plugin-prism` | 代码块语法高亮。⚠️ **必须显式写进 `package.json`** ——它不在 `@milkdown/kit` 的 `exports` 转发表里，而且**不是** kit 的传递依赖，漏了就是一句 `Cannot find module`（`AGENTS.md` §4b） |
| `refractor` | `plugin-prism` 底下的高亮引擎（Prism 的 hast 封装）。⚠️ **2026-09-22 起成了"直接被使用"的包**：`src/editor/create.ts` 里有一句 `import "refractor/all"`，用来把语言表从 36 种补到 400 个名字。判据同 `plugin-prism`：`src/` 里有一句 `import "x"`，`x` 就得在 `package.json` 里 |
| `@milkdown/plugin-math` | 数学公式（内部带 `remark-math` 与 `katex`）。⚠️ **依赖装了、没有插入入口**，与图表同属 backlog 第 3 项 |
| `@milkdown/plugin-diagram` | Mermaid 图表的**节点与输入规则**：`` ```mermaid `` 围栏 → `diagram` 节点（`atom`，源码存在 `attrs.value` 里）。⚠️ **它自己不画图**——`toDOM` 只有一句 `dom.textContent = code`，全包没有一处 `mermaid.render`。画的那一半是本仓的 `src/editor/diagram-view.ts`（2026-09-26）。**它也是那堆超大 chunk 的来源**（见 §4） |
| `mermaid` | 真正画图的那个（10.9.8）。⚠️ **显式列在 `package.json` 里**，不是蹭 `plugin-diagram` 的嵌套依赖——理由写在 `src/editor/diagram-view.ts` 文件头：那个包的 `exports` 只声明了 `"."`，任何子路径 import 会被 `tsc` 与 `vite` 双双拒掉 |
| `katex` | 公式渲染。⚠️ **本行已过期过一次**：原文写的是"`src/` 里没有任何一处直接 import 它"。2026-09-22 起 `src/main.tsx` **确实 import 了它的样式**（`katex/dist/katex.min.css`）——那行之前是漏的，后果见 `docs/05` §2.2。列在 `package.json` 里的另一个作用是把版本钉在 `^0.16.11` |
| `dompurify` | **块级 HTML 安全渲染**。2026-10-25 起 `editor/html-block-view.ts` 直接 import；虽然此前通过 `@milkdown/kit` / Mermaid 传递安装，但直接使用必须直接声明。配置只放行文档标签与属性，再叠一层 URL 闸门 |
| `@codemirror/state` · `view` · `commands` | **源码模式**（`src/editor/source.ts`）的状态容器 / 视图 / 键位表与撤销栈。⚠️ 与 Milkdown **并列**的一套，不是它的插件——见 `docs/05` §2.5 |
| `@codemirror/lang-markdown` · `@lezer/highlight` | Markdown 的语法切分与高亮标签。`language` 那半边（`syntaxHighlighting` / `HighlightStyle`）也从 `@codemirror/language` 进 |
| `@codemirror/language` | 把 token 映射成样式的机制（`notaHighlight`） |
| `react` / `react-dom` | 界面框架（React 19，`main.tsx` 用 `createRoot`） |
| `qrcode` | 分享图中可选的 Nota 官网二维码。用户打开开关后才动态加载；二维码矩阵写成 SVG path，不请求外部服务 |
| `@tauri-apps/api` | `invoke` / `listen`。**只在 `src/bridge/ipc.ts` 里用** |
| `@tauri-apps/plugin-fs` | ⚠️ 装了但**没给权限**，与上面对应的 Rust 侧同理 |
| `@tauri-apps/plugin-opener` | 用系统程序打开链接 |
| `@tauri-apps/cli`(dev) | `tauri dev` / `tauri build`，`package.json` 的 `app` / `app:build` 脚本调它 |
| `@vitejs/plugin-react`(dev) | Vite 的 React 支持（快刷新） |
| `vite`(dev) | 构建器。⚠️ 固定端口 `5273`、`strictPort: true`，理由见 §2.3 |
| `typescript`(dev) | `tsc --noEmit`。开了 `noUnusedLocals` / `noUnusedParameters` / `noUncheckedIndexedAccess` |
| `@types/node` / `@types/react` / `@types/react-dom` / `@types/qrcode`(dev) | 类型 |

### 1.4 ⚠️ 三个声明了但没用上的 crate

`notify` / `similar` / `shlex` 在 `src-tauri/src/` 下**零处引用**（口径与处置建议见
`THIRD-PARTY.md` §4，那里有"当初为什么加、现状、留着还是删掉"的完整表）。

**这一节与 `docs/06` 的依赖清单是同一件事的两面**，别只改一处：
`docs/09-doc-sync-policy.md` §2.3 钉着"`Cargo.toml` 变了要同批改 `06` 与 `THIRD-PARTY.md`"。

---

## 2. 构建与运行

### 2.1 为什么必须 `-u 1000`

**宿主（这台 Fedora）没有构建工具链**：`gcc` / `cargo` / `rustc` 全无。所以一切构建都在
toolbox 容器 `tauri-dev` 里跑。容器里有两个用户身份可选，**日常一律用 uid 1000**：

| | `-u 0`（root） | `-u 1000`（日常用户） |
|---|---|---|
| 用途 | **只用来装包**（`dnf install`，免密） | **一切构建与运行** |
| 产物归属 | 归 root | 归 uid 1000 |

用 root 构建的后果是 `src-tauri/target/` 与 `dist/` 里出现 root 拥有的文件，
**之后以 uid 1000 跑 `cargo build` 会因权限失败**——而报错长得像"编译错误"，
不像权限问题。修起来要整目录 `chown`。所以：**装包用 `-u 0`，其余一律 `-u 1000`。**

⚠️ **2026-09-26 亲历一次，把症状和修法记全。** 当时 `dist/` 已经被 root 写过，于是**在宿主上**跑的 `npx vite build` 以这一行收场：

```
[vite:prepare-out-dir] EACCES, Permission denied: /home/lqy/项目/…/Nota/dist/assets
```

注意它是**在 `2438 modules transformed` 之后**才炸的，而且出现在 `error during build:` 下面、带着一串 rollup 的调用栈——**看着像插件／打包错误，其实是权限问题**，很容易往错的方向查。死在的那一步是「清空输出目录」。当场修：

```sh
podman exec -u 0 -w "$PWD" tauri-dev chown -R 1000:1000 dist
```

⚠️ 顺带记一个可用的事实：**这台宿主机上是有 Node 的** —— `npx tsc --noEmit` 与 `npx vite build` 在宿主上跑得通（`cargo` / `tauri` 跑不通，那两个才非容器不可）。所以前端两条命令不一定要进容器；但**只要 `dist/` 曾被容器 root 写过，宿主这条就必炸**，先 `chown` 再跑。

### 2.2 四条日常命令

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

`$PWD` 就是仓库根——`podman exec -w` 收的是**容器内**路径，而仓库在容器里
就是同一个绝对路径（toolbox 容器把 `$HOME` 挂进去了）。

四条命令与 `docs/09` §6 的"提交前四条"一致。`package.json` 里的脚本对照：

| 脚本 | 实际命令 | 说明 |
|---|---|---|
| `dev` | `vite` | 只起前端 |
| `build` | `tsc --noEmit && vite build` | ②③ 的合并版 |
| `typecheck` | `tsc --noEmit` | ② |
| `app` | `tauri dev` | ④，tauri 会自己按 `beforeDevCommand` 起 vite |
| `app:build` | `tauri build` | 出安装包，见 §2.4 |

⚠️ **在容器外直接 `cargo build` 会失败**（没有 GTK/WebKit 开发头）。

### 2.3 ⚠️ 两个必踩的运行坑

**① debug 二进制钉死在 `devUrl` 上。**
`src-tauri/tauri.conf.json` 的 `build.devUrl` 是 `http://localhost:5273`，
而 `cargo build` 出来的 debug 二进制是**按 dev 模式**编的——它启动后去连这个地址。
没有 vite 在跑时：

```sh
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev ./target/debug/nota    # ✗ 别这么跑
```

现象是**窗口开了、内容区一片空白**（WebKit 自己那页会显示
`Could not connect to localhost: Connection refused`），
而 ⚠️ **终端 stderr 里一句提示都没有**——所以这个问题不能靠日志发现，只能事先知道。
要跑单文件二进制就**先**起 vite：

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npx vite      # 让它先起来
# 另一个终端：
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev ./target/debug/nota
```

或者直接用 `npm run app`，让 tauri 自己起。

**② 端口必须是 5273，被占了就直接失败。**
`vite.config.ts` 里 `strictPort: true`：端口被占时 vite **直接退出**而不是悄悄换一个。
这是刻意的——换端口会让 `devUrl` 指向空处，症状会变成上面那个"白屏 + 零日志"，
比一句端口冲突难查得多。

### 2.4 打包

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npm run app:build            # = tauri build
podman exec -u 1000 -w "$PWD" tauri-dev npx tauri build --bundles deb # 只打 deb，验证配置用
```

#### 六种安装包，以及**为什么只能在各自的系统上打**

目标是：Windows x86_64 / arm64 的 `setup.exe`、macOS Intel / Apple Silicon 的 `.dmg`、
Linux x86_64 / arm64 的 `.deb` + `.rpm` + `.AppImage`。**六格，两类。**

**两类里的第一类：跨不过去的。** Windows 的 `setup.exe` 由 **NSIS** 生成、
macOS 的 `.dmg` 由 **`hdiutil`** 生成，两个都是原生工具，Linux 上没有；
Linux 三种反过来要 `dpkg-deb` / `rpmbuild` / linuxdeploy。
这不是配置问题，是工具链的硬约束。
⚠️ 但**"编译"和"打包"要分开看**：Windows 的**可执行文件**在 Linux 上是编得出来的
（`x86_64-pc-windows-gnu`，见下面 §2.4 末尾），跨不过去的是**安装程序**那一步。

**第二类是能省的：架构。** Windows 那一格一条 runner 就能出 x64 和 arm64
（只是换了 `--target`，SDK 是同一套）；而 macOS 那两格**必须分开**，
因为 `macos-15-intel` 是 Intel 机器、`macos-latest` 是 Apple Silicon，
dmg 只能在对应的机器上打——**交叉那一步 Tauri 不做**。

所以落点是 `.github/workflows/release.yml`，六格矩阵。
⚠️ Linux release runners use **Ubuntu 24.04** because the GTK4 4.14 dialog
helper cannot be built against Ubuntu 22.04's GTK 4.6. This raises the practical
glibc baseline for released Linux binaries.

The release workflow patches Tauri's linuxdeploy GTK hook after packaging,
rewrites the AppDir, and replaces the draft release asset. Patching the Tauri
tool cache before packaging is not sufficient because the bundler can copy a
fresh hook into the AppDir.
The hook forces GDK to X11, so it must also replace an inherited
`GTK_IM_MODULE=wayland` with the bundled XIM module. It also restricts GIO to
the modules inside the AppDir. Without those two steps, a Debian or Fedora host
can mix newer GIO or Wayland modules with the Ubuntu libraries in the AppImage
and crash during startup.

⚠️ 工作流里 **`--bundles` 一定要给**。配置里写的是 `"targets": "all"`，
在 Windows 上 `all` 会连 **MSI** 一起打，而目标是 exe 安装程序（NSIS）。
收包路径也**用的是产物目录**（`src-tauri/target/<三元组>/release/bundle/**`）
而不是 `target/release/bundle`——带 `--target` 时 Tauri 换目录，
写死路径在 CI 上会一个文件都收不到。

#### `bundle` 段里每一项为什么是那样

| 键 | 值 | 为什么 |
|---|---|---|
| `targets` | `"all"` | 本地想打哪种就打哪种（配合 `--bundles`），CI 上用 `--bundles` 收窄 |
| `category` | `"Productivity"` | ⚠️ **必须是 Tauri 2 那张枚举里的值**。可选项是 `Business` / `DeveloperTool` / `Education` / `GraphicsAndDesign` / `Music` / `Photography` / `Productivity` / `Utility` / … **没有 `Office`**。写错不会在 `cargo build` 时报——⚠️ **编到最后一刻**才 `failed to build bundler settings: invalid category`，等于多等一轮（见 §2.4 末尾那条实测） |
| `resources` | `{}` | **当前发布策略：安装包不随附插件**。开发态另从同级 `Nota-plugins` 仓库发现；只有重新决定随包时才加目录映射，且键必须是目录、不能带 glob |
| `icon` | 6 个（见 `icons/`） | Tauri 各平台各取所需：Windows 要 `.ico`、macOS 要 `.icns`、Linux 要 `.png` |
| `windows.nsis` | `languages: [SimpChinese, English]` + 语言选择器 | 中文用户双击安装看到中文。⚠️ 界面文案一律中文，但**安装器的是语言选择器**，两种都列出来让用户选 |
| `windows.nsis.installMode` | `both` | 安装时选择“当前用户”或“所有用户”；分别在 `%LOCALAPPDATA%` 与 `%ProgramFiles%` 下安装，并保留自定义安装目录页 |

应用内更新调用 NSIS 时使用 `/S /UPDATE /R`。`/UPDATE` 跳过“是否卸载旧版本”
的交互，`/R` 在静默覆盖完成后启动新版本；外部 PowerShell 先等待当前 Nota
进程退出，因此不会覆盖仍在运行的二进制。Linux deb/rpm 同样先等待进程退出，
再经 `pkexec` 安装并启动原路径；AppImage 与便携 ZIP 由替换脚本完成同一流程。
| `macOS.minimumSystemVersion` | `10.15` | 与 `tauri` 2.x 的 WebView 要求对齐 |
| `linux.deb.depends` | `libwebkit2gtk-4.1-0` / `libgtk-3-0` | Tauri 会自动填大部分，Nota 补的是**运行期真正要的那两个 soname** |
| `linux.rpm.depends` | `webkit2gtk4.1` / `gtk3` | 同上，rpm 的包名和 deb 不一样 |

#### 插件在打包后从哪儿扫（当前：发布包不随附）

2026-10-11 起 `bundle.resources = {}`：发布包**没有**资源目录插件，只加载用户安装的
`.nota-plugin`。开发态从同级 `Nota-plugins` 仓库发现官方插件，展开见 `docs/11` §1.1。
下面保留 BUG-11 的弯路，作为“若重新随包”时的验收警告。

⚠️ **2026-09-23 之前这里是坏的**：`bundle` 段**没有 `resources` 键**，
那份 `plugins/` 根本不会被塞进包里，`resource_dir.join("plugins")` **永不命中**，
release 下也不走 `debug_assertions` 分支。**开发期看不出来**（走的是仓库目录），
只有真装一次包才会发现"一个内置插件都没有"。

⚠️⚠️ **修法改了三版，前两版都"看起来成了"**。这一节保留这条弯路，是因为**它的失败方式很隐蔽**：

| 版本 | 写法 | 实际打出来什么 |
|---|---|---|
| ① 数组 | `["../../Nota-plugins/plugins/**/*"]`（独立仓库之前是 `"../plugins/**/*"`） | 目标路径由 `resource_relpath()` 算，它把 `..` **映射成 `_up_`** → `_up_/plugins/...`，`resource_dir.join("plugins")` 命不中 |
| ② 映射 + glob | `{"../../Nota-plugins/plugins/**/*": "plugins/"}` | **目录名对了、里面是错的**：`plugins/main.lua` + `plugins/plugin.toml` ——**只取文件名**，两个插件的 `main.lua` 互相盖掉一个。根因在 `tauri-utils` 的 `resources.rs`：glob 且 dest 非空时目标就是 `dest.join(path.file_name())`，树被**拍平**（源码注释自己写着 "preserving the file name as it is"） |
| ③ ~~映射~~（**2026-10-11 起不要了，见下**） | `{"../../Nota-plugins/plugins": "plugins"}`（独立仓库之前写的是 `"../plugins"`；⚠️ 键相对 `src-tauri/`，所以是两级 `..`） | ✅ 走的是 `Walk` 分支：`dest.join(path.strip_prefix(pattern))`，**保留结构**。实测包里是 `usr/lib/Nota/plugins/ai/{plugin.toml,main.lua}` + `git/` 各自一份 |

**判据：`**键要写成目录，不要写 glob**`。要吃"某几个文件"而不是"整棵目录"时，
📌 **2026-10-11：这条映射整个删了**（用户：「安装包内默认不分发拓展。重新编译」）——
拓展在**独立仓库** `Nota-plugins` 里、有自己的发布节奏，塞进主程序包里等于把两个东西
的发版绑死；而且四个内置插件里有一个（AI）要填密钥、一个（Slidev）要另装 node 工具链，
"装上就有一堆用不了的东西"比"装上什么都没有、要去装拓展"更让人困惑。
⇒ 现在安装包里**一份拓展都没有**，用户自己装（「设置 → 拓展 → 从文件安装」或把
`plugins/` 放到 exe 旁边）。上面那三行**留着当历史**：把这条映射加回来时，
**必须走 ③ 那个写法**（glob 会被拍平、数组会映射成 `_up_`）。

（以下是当年的两条反例，留着不动）这条不成立——那时得逐条列出来（`{"../../Nota-plugins/plugins/git/main.lua": "plugins/git/main.lua"}`），
因为 glob 那一支没有保留结构的能力。

**验证方法**（三条缺一不可，只做第一条会漏掉上面的版本②）：

```sh
cd /tmp && ar x <包>.deb && tar tf data.tar.gz | grep plugins   # ⚠️ 别停在这一步，见下
# ✅ 要看到 ai/ 与 git/ 各自的子目录：
#    usr/lib/Nota/plugins/ai/plugin.toml
#    usr/lib/Nota/plugins/ai/main.lua
#    usr/lib/Nota/plugins/git/plugin.toml
#    usr/lib/Nota/plugins/git/main.lua
```

⚠️ **`grep plugins` 这一步本身不够**：上面那个"版本②"**也能** grep 到
`usr/lib/Nota/plugins/…`。**要看全量清单**
（`tar tf data.tar.gz`，不加管道）——平的布局在完整清单里一眼就能看出来。
⚠️ **宿主是 Fedora，没有 `dpkg-deb`**（`command not found`），容器里也没有——
用 `ar` + `tar` 拆，`ar` 和 `tar` 都是标准工具。
⚠️ 这三版都发生在 **deb** 上；rpm / AppImage 走的是同一份 `bundle.resources`
与同一段 bundler 代码，**但没有逐平台验过**。

#### 图标：**矢量母版在 `icons/nota.svg`**（2026-09-23 换过两次，第二次是最终稿）

`src-tauri/icons/nota.svg` 是**唯一的手写源**，其余全部由它派生：

⚠️ **2026-10-16 起是三步**（第 ② 步是那次加的，见下面"白底"那段）：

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

⚠️⚠️ **"四角是不是透明的"这件事必须验**（上面那条 `magick -format` 就是在验它）：
白底那种毛病**在自己机器上是看不出来的**（浅色主题、浅色桌面下，"白底 + 浅卡片"
跟"透明 + 浅卡片"长得一样），只有落到深色任务栏的用户那儿才现形
（用户朋友 2026-10-11 报的「图标裁切问题：没有裁切好透明底」正是这个）。

`nota.svg` declares the numeric intrinsic size `1254x1254` together with
`viewBox="0 0 1254 1254"`. WebKitGTK treats percentage SVG dimensions loaded
through an image data URL as zero-sized, which made Markdown images disappear.
The explicit dimensions keep direct icon generation and WebView image loading
both reliable while the viewBox preserves proportional scaling.

⚠️ `tauri icon` 会把 `android/` 和 `ios/` 也一并生成，而 Nota 不做移动端，
留着会让人以为 Nota 有手机版。

**设计稿的来历**：用户自己画的（蓝色 `N` + 光标竖条 + 折角纸 + 三行文字），
本仓库里那份 SVG 是**照图逆向**出来的，不是设计稿的原生文件。

⚠️ **2026-09-23 换过两版**：第一版是照第一张图逆向的；用户随后把重画的稿子
放进下载文件夹，第二版（也就是现在这份）是照着它落的。两版的**设计意图没变**，
差别都在几何与用色上——底衬由"采样出来的超椭圆路径"换成**普通圆角矩形 `rx=250`**、
纸的圆角 `A52 → A70`、`N` 改成"fill + 同色 stroke + `stroke-linejoin: round`"、
光标条由渐变改成**平色 `#4f82fb`**。**具体逐条差异记在 `icons/nota.svg` 的文件头里**，
改图标之前先读那一段。

⚠️ 母版里那层浅灰底占画布约 **74%**，所以在 32px 这种小尺寸下会比较"小一圈"
（四周留白多）——这是**忠实于原图**的做法；需要图形更满时，把底衬那个 `<rect>` 整体放大即可。

⚠️ `tools/gen-squircle.py` 是给**第一版**那条采样路径（逼近超椭圆 `n=4.4`，
每象限 6 段贝塞尔）用的，第二版底衬换成了普通圆角矩形，**这个脚本暂时没有调用点了**。
留着没删：原图那个底衬确实是超椭圆的形状，若哪天要更贴原图，还得靠它重新采样。
⚠️ 那条路径是**采出来的数据**不是可读参数，手改不动；脚本默认参数跑出来的那条
与第一版里现存的那条**逐字符一致**（用脚本对着 SVG 反查过）。

#### Windows 交叉编译：**在 ASCII 挂载路径下能出安装程序**

本机（Fedora）没有 Windows 工具链。实测的结论分三层，**第一层最容易误判**。

**① 目标必须是 `x86_64-pc-windows-gnu`，`msvc` 在这台机器上走不通。**
⚠️ Tauri 文档和网上都主推 `cargo-xwin` + `msvc`，那条路在这里**失败得极像"代码写坏了"**：

```text
error[E0514]: found crate `core` compiled by an incompatible version of rustc
error[E0514]: found crate `compiler_builtins` compiled by an incompatible version of rustc
error: cannot find macro `include_str` in this scope
error[E0405]: cannot find trait `Clone` in this scope
error: requires `sized` lang_item
…（`serde_core` 一个包就 5883 个报错）
```

⚠️ **根因跟代码一行关系都没有**：本机 rustc 是 Fedora 打过补丁的 RPM
（sysroot 在 `/usr`，**没有 rustup**），编译器哈希与 `static.rust-lang.org`
发的 `rust-std` 对不上。`E0514` 于是把 `core` 判成"别的编译器编的"，
**凡是从 `core` 来的东西全部找不到**——`Ok` / `Err` / `Clone` / `Sized` /
`include_str!` / `derive` / `assert!` 一起消失，每个包都塌成一堆 E0425/E0405。
出现 `cannot find macro panic` 时，先确认有没有 E0514——原因不在代码里。

⚠️ 而且 **msvc 在 Fedora 上无解**：`dnf list rust-std-static*` 里只有
`*-windows-gnu` / `wasm32*` / `none` / `uefi`，**没有任何 msvc**。
手动解进去的那份 std 现在挪到了容器的 `/root/msvc-std-rejected`（留作证据，不要装回去）。

**② `windows-gnu` 是 Fedora 自带的，版本戳天然对得上，编得出来。**

```bash
podman exec -u 0 tauri-dev dnf install -y \
  rust-std-static-x86_64-pc-windows-gnu mingw64-gcc mingw64-winpthreads
```

`rust-std-static-x86_64-pc-windows-gnu` 是 Fedora 自己编的（`rpm -qf` 查得到，
不像解进去的那份"不属于任何包"），所以没有 E0514；`mingw64-gcc` 提供链接器。
实测（`cargo-xwin` 那套完全不用装）：

```bash
cd src-tauri && cargo build --release --target x86_64-pc-windows-gnu   # 约 4 分半
```

得到 `src-tauri/target/x86_64-pc-windows-gnu/release/nota.exe`，
`file` 认它是 **PE32+ executable for MS Windows 5.02 (GUI), x86-64**；当前
stripped release build is about 15 MB.

Desktop builds declare the library as `rlib` only. Nota has no mobile target, and
building the unused `cdylib` on `windows-gnu` can fail in GNU ld with an export
ordinal overflow. The executable links the `rlib` directly; the portable
launcher still embeds `nota.exe`, `WebView2Loader.dll`, and the payload marker.

⚠️ **这不是 CI 出的那个包**：这里是 mingw（gnu），CI 用 msvc。
**mingw 编过 ≠ msvc 编过**，所以它不能当替身。它唯一的价值是
**在本地提前发现"这段代码在 Windows 上根本编不过"**（比如误用了 unix 专有的 API）。

**③ NSIS 本体能跑，但路径里不能有中文。**

容器里的 `makensis` 是 Linux 原生版，不需要 Wine。不过 2026-10-18 实测：
从 `/home/lqy/项目/…/Nota` 直接打包会在 `Running makensis` 之后报
`FATAL: main argv conversion failed!`。手写的 `.nsi` 里只有 ASCII，真正的问题是
生成脚本把含中文的绝对源码路径写进了 argv。

解决办法是给同一个目录加一个 ASCII 绑定挂载：

```bash
podman exec -u 0 tauri-dev mkdir -p /work/nota
podman exec -u 0 tauri-dev mount --bind "$PWD" /work/nota
podman exec -u 1000 -w /work/nota tauri-dev \
  npm run tauri build -- --target x86_64-pc-windows-gnu --bundles nsis
```

这样 `std::env::current_dir()` 和生成的 `installer.nsi` 都是 `/work/nota/...`，
0.8.0-beta 的 `Nota_0.8.0-beta_x64_setup.exe` 已用这条路径实际生成。便携版由
`tools/make-windows-portable.sh` 生成：Nota 自己的 Win32 启动器嵌入运行时归档，
带 Nota 图标与 `asInvoker` 清单，首次运行解到当前用户的
`%LOCALAPPDATA%\Nota\Portable\<版本>`，不请求管理员权限，也不显示 7-Zip
安装器身份。

`aarch64-pc-windows-*` 的 std 在 Fedora 仓库里仍没有，Windows arm64 继续交给 CI。
CI 仍是签名与 arm64 的权威出处；本地 gnu 包用于功能验收和更新链路测试。

---

### 2.5 AUR packages

Arch Linux packages are generated from the reviewed templates under
`packaging/aur/`. `nota-md` builds from the tagged source archive. `nota-md-bin`
extracts the official Debian data payload, including `nota`,
`nota-gtk4-dialogs`, the desktop entry and icons.

The package names are intentionally not `nota`: that AUR package belongs to an
unrelated project. Both Nota packages therefore declare a conflict with the
existing `/usr/bin/nota` owner.

After a GitHub release is published, `.github/workflows/aur.yml` regenerates
checksums and `.SRCINFO`, validates the PKGBUILDs and pushes `nota-md` followed
by `nota-md-bin`. AUR authentication uses the `AUR_SSH_PRIVATE_KEY` Actions
secret and the pinned host key in `packaging/aur/known_hosts`.

## 3. 调试旋钮

### 3.1 后端打出来的那几行

后端**没有日志框架**，全部是 `eprintln!` 到 stderr。⚠️ 但从 **2026-09-25** 起，
**默认一行都不打**（用户要求）：宿主是给人用的桌面程序，双击图标进来的人
看不到 stderr，从终端跑的人也会被「载入 2 个插件」这类行刷得以为哪里不对。

**想看就先开调试闸门**：

```sh
NOTA_DEBUG=1 npm run tauri dev
```

闸门只有一处实现：`src-tauri/src/log.rs`（一个 `OnceLock` 缓存的环境变量 ＋
`日志!` 宏）。下面这些调用点**全走它**。⚠️ **新加 stderr 输出也走 `日志!`**，
不要再写裸 `eprintln!`——那会把"默认静默"这条规矩一点点漏掉。

⚠️ **同一份二进制上实测过三遍**（2026-09-25，无头 `:96`，日志各存在
`/tmp/nota-ol-{A,B,C}.log`）。⚠️ 三遍里**都**有那两行 `MESA-EGL: warning: DRI3 …`——
那是 Xvfb 上 Mesa 自己打的，**不是应用打的**，别把它当成"闸门漏了"：

| 环境变量 | stderr 里应用自己的行 |
|---|---|
| 不设（默认） | **0 行**（140 字节，全是 Mesa 那两行） |
| `NOTA_DEBUG=0` | **0 行** —— "关"是字面意义上的关，不是"只认 1" |
| `NOTA_DEBUG=1` | `[nota] 调试模式（NOTA_DEBUG）…` ＋ `[nota] WebKitGTK 使用默认 DMA-BUF/GPU 渲染` ＋ `[nota] 载入 2 个插件` |

| 位置 | 打出什么 | 什么时候看它 |
|---|---|---|
| `log.rs`（`run()` 开头） | `[nota] 调试模式（NOTA_DEBUG）；下面这些行默认不输出…` | **闸门开着的第一句**。没看到它，就说明变量没传进来（设在了另一个终端、或者写成了 `NOTA_DEBUG=0`） |
| `lib.rs` `run()` | `[nota] 载入 N 个插件` | **启动第一句该看的**。N 比预期少，就是有插件没被扫到（清单读不了会另打一行） |
| `plugin/mod.rs` `discover()` | `[nota] 插件清单读不了：{e}` | ⚠️ **清单解析失败的插件不会出现在插件列表里**，只在这里有一行。现象是"装了插件但列表里没有它" |
| `lua/mod.rs`（卸载） | `[nota] 插件 {id} 的 on_unload 出错：{e}` | 退出时。卸载报错只记不抛，不卡卸载流程 |
| `lua/api/mod.rs`（`nota.log` 那一族） | `[nota:{插件 id}] INFO/WARN/ERROR {消息}` | 插件的 `nota.log.*`。多插件同时刷输出时靠前缀分清是谁。⚠️ **插件别拿它当用户提示**——默认不输出；要对用户说话走 `nota.ui.notify` |
| `lib.rs` `setup()` | `[nota] 读设置失败，本次用默认值：{e}` | 一份坏掉的 `settings.toml` **不会**让应用打不开。⚠️ 但**用户看到的是启动 toast**（BUG-23 的修法），这一行只给开发者（`state.rs::settings_problem`） |
| `lib.rs` `配置_webkit_渲染器()` | `[nota] WebKitGTK 使用默认 DMA-BUF/GPU 渲染`；`NOTA_SAFE_RENDERING=1` 时改成安全回退提示 | 默认启用 GPU；只有旧驱动崩溃时才用安全回退 |
| ~~`lib.rs` `nota_startup_file()`~~ | ⚠️ **这一处 2026-09-25 撤了** | 命令行那个文件名不是合法 UTF-8 时，现在改成**报错给前端**（`NotaError::NonUtf8Path`）→ 启动那段弹一条提示条。原来那句 stderr 静默的后果是"双击了没反应"，记在 `docs/07` §2 |
| `lua/api/settings.rs` | `[nota] 插件设置文件读不了（本次当空的用）：{路径}：{e}` | 插件的 `settings.toml` 坏了，插件拿到一张空表 |
| `native_menu.rs` `leaf_accel()` | `[nota] 原生菜单：菜单项 {} 的快捷键 "…" 转不成原生写法，这一项不带快捷键` | 菜单项**照样能点**，只是没有快捷键——界面上看不出异常 |

⚠️ **"默认静默"不等于"用户什么都看不到"**：真正该让用户知道的失败**都有界面出口**
（启动 toast、提示条、侧栏插件页那行红字）。判据是一句话——
**用户看了也不知道该做什么的，才收进闸门。**

### 3.2 前端打出来的那几行

| 位置 | 打出什么 |
|---|---|
| `src/App.tsx` 启动那一段的握手 `catch` | `[nota] frontendReady 失败：` —— 握手失败不影响使用，只记一笔 |
| `src/ui/ErrorBoundary.tsx:30` | `[nota] 渲染出错：` + `componentStack` |
| `src/ui/ErrorBoundary.tsx:64` | `[nota] 未处理的 Promise 拒绝：` |
| `src/ui/ErrorBoundary.tsx:67` | `[nota] 全局错误：` |

⚠️ **这几行没有进 §3.1 那道调试闸门**（2026-09-25 定）：它们压根不出现在终端里
（Tauri **不转发** WebView 的控制台），而"要看它得先按 Ctrl+Shift+I 开 devtools"
这个动作**本身就等于调试模式**——所以前端不必再加一个开关。

`installErrorHooks()` 在 `src/main.tsx` 里**在渲染之前**调——理由写在那个文件的注释里：
**打包后的应用没有 devtools，那时未捕获的 Promise 拒绝就是彻底静默的。**

⚠️ **`src/main.tsx` 里那串 CSS import 的次序是有讲究的，不能按字母排**：
`theme.css` 打头，`app.css` 跟上（它那段 `*` / `html, body` 的 reset 是所有人的底子），
然后 `menubar.css` / `tabs-status.css` / `home.css` / `toast.css`（**2026-09-29 从 `app.css` 拆出的四份**，
彼此之间不承重，但都在 `app.css` 之后）`sidebar.css` / `dock.css` / `panel.css` / `panel-data.css` /
`plugin-list.css`（同一天从 `dock.css` 拆出的三份）/ `gate.css` /
`settings.css` / `settings-controls.css` / `settings-widgets.css`（同一天从 `settings.css` 拆出的两份）/
`editor.css` / `editor-inline.css` / `editor-blocks.css`（同一天从 `editor.css` 拆出的两份，⚠️ 这两份**必须继续排在 `code-block.css` 与 `marks.css` 之前**）/ `diagram.css` / `diff.css` / `review.css` / `bars.css` / `icons.css`
**一律在 `app.css` 之后**（⚠️ 这里原来写的是 `slidev.css`——那份 2026-09-25 改名成了
`gate.css` 并**挪到了 `dock.css` 之后**，见 `docs/04` §2.6e；`diff.css` / `review.css`
是 2026-09-25 新加的；`diagram.css`（图表那块的错误卡 / 空态 / 预览壳）是
**2026-09-26** 加的，插在 `editor.css` 之后——它要盖的是 `editor.css` 里
`.ProseMirror` 那一族给块级节点定的默认样式）。它们的选择器都有和 `app.css`
重叠的部分（`.confirm-dialog` 的宽度、`.ProseMirror` 那棵树、`.app-main` 的 `flex`、
折叠三角与缩进那几条），**同权重靠顺序取胜**。其中 `editor.css` 那条最要命：
顺序反了，正文区的字号、行高、代码块底色会被外壳那几条整片盖掉，而**没有任何报错**。
`icons.css`（2026-09-24 加的，那套图标的遮罩画法）与上面几份**没有重叠的选择器**，
接在 `bars.css` 后面只是照这条规矩来；它**没有** `.sr-only`（可读名字走 `aria-label`），
不能因为看着少了点什么就补回去。全文件**最后一行**是 `katex/dist/katex.min.css`，
理由见 `docs/05` §2.2（少了它公式只有 HTML 没有排版）。

这些都在 WebView 的控制台里，要看它得先开 devtools（见 §3.3）。

### 3.3 WebView 检查器

`tauri.conf.json` 依赖里 `tauri` 开了 **`devtools`** feature，
`capabilities/default.json` 里开了 `core:webview:allow-internal-toggle-devtools`。
所以 **debug 构建**里可以开 WebView 检查器（默认快捷键 **Ctrl+Shift+I**），
看控制台、看 DOM、看 `data-ui-*` 三个属性有没有落上（`applyTheme` 的效果）。

⚠️ 检查器只在 debug 构建里有。release 包里前端出错就只剩 §3.2 那三行
——而它们在 release 里也没有地方显示，所以**发布前一定要在 debug 里过一遍**。

### 3.4 环境变量

| 变量 | 作用 | 值 |
|---|---|---|
| `RUST_BACKTRACE` | Rust panic 的栈 | `1`（或 `full`）。⚠️ 宿主的 panic 多半在 `setup()`，这时**只有**这一条能给出位置 |
| `GDK_BACKEND` | 强制 GTK 走哪个后端 | `x11`。无头目检时要（§5） |
| `WEBKIT_DISABLE_COMPOSITING_MODE` | 关掉 WebKit 的合成层 | `1`。⚠️ **Xvfb 下不开它常常抓到一片黑**：没有 GPU 合成器时 WebKit 的加速路径会渲染不出来 |
| `NOTA_SAFE_RENDERING` | 给旧 WebKit/驱动启用软件渲染兼容回退 | `1` / `true` / `yes` / `on`。⚠️ 默认不设＝保留 DMA-BUF/GPU；回退会显著降低帧率 |
| `TAURI_DEV_HOST` | 让 vite 监听一个可达的 host，并把 HMR 挂到 5274 | 由 `vite.config.ts` 读（`process.env.TAURI_DEV_HOST`）。只在容器/远程开发时才需要 |
| `TAURI_ENV_DEBUG` | 由 tauri 在 dev 时自己设 | `vite.config.ts` 用它决定**不压缩 + 出 sourcemap**。所以 dev 构建的 JS 是可读的 |
| **`NOTA_DEBUG`** | **打开后端调试输出**（2026-09-25 加，见 §3.1） | `1` / `true` / `yes` / `on`（不分大小写）。⚠️ **默认关着，关着时后端一个字都不打**。它只管 stderr——前端的 `console.*` 不走它（那要看 devtools，§3.3） |
| `NOTA_SLIDEV_CMD` | **换掉 Slidev 的启动命令**（空格分词） | 默认 `npx @slidev/cli`（⚠️ 2026-09-24 去掉了 `--yes`：它的意思是「别问，直接下几百 MB」，正是"点了菜单半天没反应"的成因）。⚠️ **2026-09-25 起这个变量名由插件自己报**：`plugins/slidev/plugin.toml` 的
`[devserver] cmd_env = "NOTA_SLIDEV_CMD"`，读到它的仍然是 `proc::command_or_default` 那一处
（`manifest.rs:253` 的 `DevServerSpec::command`），探测与启动跑的是**同一条命令**。用途照旧：不下载真 Slidev 也能验那条链（指向 `tools/stub-slidev.py`，见 §5.7） |
| `NOTA_PANDOC_CMD` | 换掉探测/调用 pandoc 的命令 | 同形状（`proc.rs::command_or_default` 读它）。⚠️ **探测和导出共用同一条命令**，所以改它两边一起变 |

⚠️ **应用自己读的自定义变量就三个**（2026-09-25 更正；这句话以前写的是
"只有 `NOTA_SLIDEV_CMD` 一个"，`NOTA_PANDOC_CMD` 加进来之后就成了过期信息）：
`NOTA_DEBUG` / `NOTA_SLIDEV_CMD` / `NOTA_PANDOC_CMD`——全部**只在一处读**
（`log.rs::开着()`、`proc.rs::command_or_default`）。Folio 那边有十几个
`FOLIO_*` 变量，这边的口径是**每加一个都要有"不改代码就能验一条链"的理由**，
而不是留一堆旋钮。排查主要靠 §3.1（开 `NOTA_DEBUG`）与 §5 的抓图。

> `tools/open-window.sh` 自己还认 `NOTA_CONTAINER` / `NOTA_DISPLAY` /
> `NOTA_PORT` / `NOTA_WINDOW_LOG` / `NOTA_GDK_BACKEND`。宿主有 Wayland socket 时
> 默认走原生 Wayland，`--wayland` / `--x11` 可强制；`--stop` 保存实际 Nota PID，
> 不会因 `podman exec` 外层进程先退出而漏杀。
> 📌 **2026-11-01 容器内必须加 `NO_AT_BRIDGE=1`**：容器虽然能看到宿主 D-Bus
> socket，但 AT-SPI 握手可能收不到回复；GTK 打一条 `dbind-WARNING` 后，Wayland
> 下的 WebKit 进程会继续段错误（实测退出码 139）。`tools/open-window.sh` 只对
> 容器开发实例关闭无障碍桥；正式安装包不受影响。开窗成功应以
> `editor ready; showing main window` 和窗口可见为准，不能只看前面的日志行。

### 3.5 前端热重载（HMR）

`npm run app` 时 vite 带 HMR：改 `src/**` 存盘即刷新，**不用重启 tauri**。

⚠️ **改 `plugins/**` 不在其列。** `vite.config.ts` 的 `server.watch.ignored` 明确忽略
`**/src-tauri/**`；而 `plugins/` 不在监听范围内。debug 构建确实会扫仓库根的 `plugins/`
（`paths.rs:54`，`cfg!(debug_assertions)` 那条分支），所以**改完 Lua 不用重编 Rust**
——但**要重启应用**，因为插件只在 `setup()` 里加载一次
（`lib.rs` 的 `PluginHost::discover`）。

### 3.6 顺手的两条

```sh
# 后端只跑某一条测试（中文测试名可以直接当过滤串）
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test 通道名

# 看真实落盘的设置（三条外观轴的存法）
cat ~/.config/nota/settings.toml
```

### 3.7 ⚠️ 三条测试用例自己造的坑（踩过，2026-09-22）

**现象**：`cargo test` 突然有两条失败，报的是这个：

```
panicked at src/lua/api/mod.rs:298:10:
called `Result::unwrap()` on an `Err` value: Os { code: 13, kind: PermissionDenied, ... }
```

失败点在 `造清单()` 里 `std::fs::write(dir.join("plugin.toml"), ...)` 那一句，
而**跟能力、跟清单格式、跟这次改动一点关系都没有**。

**根因**：那几条用例往 `std::env::temp_dir()` 下写 `nota-api-test-<名字>/`，
而**曾经有一次 `cargo test` 是用 `-u 0`（root）跑的**——那几个目录就成了 `root:root`。
之后用 `-u 1000` 跑，`remove_dir_all` 失败（**被 `let _ =` 吞掉了，连一行输出都没有**），
紧接着 `create_dir_all` 撞上 root 的目录，`PermissionDenied`。

**修法**（先确认，再动手）：

```sh
podman exec -u 1000 tauri-dev ls -ld /tmp/nota-api-test-*     # 看 owner 是不是 root
podman exec -u 0    tauri-dev rm -rf /tmp/nota-api-test-*     # 只有清掉才要 root
```

**两条规矩**：

- ⚠️ **跑 `cargo test` 一律 `-u 1000`。** `-u 0` 只给 `dnf install` 用（`docs/06` §2）。
  用 root 跑一次测试，就会给后面每一次留下一样 root 的目录。
- ⚠️ **报错位置离根因很远时，先怀疑环境而不是先读代码。** 这条的失败点在
  "写一个临时文件"，而真相是"那个目录属于 root"——**中间隔着一次被 `let _ =`
  吃掉的失败**。`let _ =` 在这里是对的（"目录不存在"是正常情况），
  但它会让失败现场静默，所以**看到 PermissionDenied 就先 `ls -ld` 看一眼 owner**。

### 3.8 ⚠️⚠️ 容器与宿主**共用 PID 命名空间**：容器里的 `pkill` 会打死宿主 shell

**现象**：在容器里跑带 `pkill` 的脚本，`podman exec` 报 **退出码 144**，
而且**发起命令的那条宿主命令行里，排在后面的命令静默不执行**——
`echo`、`cat`、`ls` 一个都没输出，看起来像工具坏了。

```sh
# 这样写就会中招：heredoc 里的模式串出现在**宿主**自己的 cmdline 里
podman exec -u 1000 tauri-dev bash -c 'pkill -f "tauri dev"; …'
echo "这行会不会执行 —— 看运气"
```

**根因**（2026-09-22 查清）：`tauri-dev` 这个容器**和宿主共享 PID 命名空间**
（工具链容器为了能用宿主 D-Bus/X11 往往会带上 `--pid=host` 一类设置）。
于是容器里的 `pkill -f 'tauri dev'` 能看见**宿主进程**——而"发起命令的那个宿主 shell"
的命令行里恰好含有这串模式（脚本用 heredoc 写在同一条命令里），
于是它**匹配了自己、把自己打死了**。

⚠️ **此前把这个现象误记成"podman 报了假的退出码，忽略即可"——那是错的。**
它是真的把父进程杀了，只是**在脚本跑完之前还是之后有随机性**：

| 那次 `pkill` 的结果 | 脚本本身 | 观察到的现象 |
|---|---|---|
| 脚本先跑完 | 完整跑完，日志齐全 | 只有退出码 144，看着像"podman 的问题" |
| 先打到父进程 | **连带被杀**，日志文件根本没生成 | 退出码 144 **且**截图/日志全无 |

`verify8` 是前者、`verify9` 是后者——**同一个写法，两次结果不同**，
所以"忽略退出码"这个经验一直没被证伪。

**规矩（两条，都要照做）**：

1. ⚠️ **验证脚本一律用 Write 工具直接落盘**，不要用 heredoc 从宿主命令行写。
   这样模式串**只出现在脚本文件里**，不会出现在任何一条宿主命令行里。
   跑法就是干净的一句：`podman exec -u 1000 tauri-dev bash /tmp/xxx.sh`。
2. ⚠️ **成败看日志文件，不看退出码。** 脚本里把每一步都 `echo` 出来重定向到
   `/tmp/vN.log`，跑完读那个文件。退出码 0 与 144 都说明不了什么。

⚠️ 还有一条相关的自匹配：`pgrep -af '<模式>'` / `pkill -f '<模式>'` 会匹配
**发起它的那个 shell 自己**。`[t]arget/debug/nota` 这种方括号写法能绕开
**同一个命令行里的自匹配**，但**绕不开上面这条**（模式串出现在别处，比如 heredoc
正文里）。所以方括号是补丁，**Write 落盘才是治法**。

---

### 3.9 ⚠️ 并行跑测试随机报 `Text file busy (os error 26)`（已修，2026-09-25）

**现象**：`cargo test --lib` 并行跑，十几回里有**一两回**坏一两条，报的是：

```
---- pandoc::tests::相对路径的图片按文档目录找 stdout ----
panicked at src/pandoc.rs:776:10: 应该成功:
  Other("起 `/tmp/nota-pandoc-test-cwd-bin-531328/假pandoc` 失败：Text file busy (os error 26)")
```

⚠️ **`--test-threads=1` 连跑三回全绿**，而失败的那几条**与被改动的代码毫无关系**——
这就是最早的分辨依据：**并行坏、串行绿的，先怀疑机制，别改测试**。

**根因**（2026-09-25 查出来的，**不是测试写错了**）：

> `fork` 会把整个 fd 表复制一份给孩子，而 close-on-exec 要等**那个孩子自己 `exec`
> 的那一刻**才生效——在那之前，它手里攥着我们早先写脚本时那个可写 fd 的副本。
> 于是"写脚本 → `close` → `chmod` → `spawn`"这条路上，只要**另一条线程**在我们
> `write` 的那一刻恰好 `fork` 了一次，那个孩子就能让我们的 `execve` 吃 `ETXTBSY`
> （`execve` 的 `deny_write_access` 判的是"这个 inode 有没有人开着写"），
> 而那个孩子的 `exec` 排在前面还是后面**全看调度器**。

复现是拿 Python 做的（四条线程各跑 150 轮 `write`+`chmod`+`fork`+`exec`）：不重试时
600 轮里错 **13~34** 轮；而**先写成 `s.tmp` 再 `rename` 进去没用**——`rename` 换的是
名字、不是 inode，攥着旧 fd 的孩子照样拦。📌 这一条也顺手排除了"把夹具写得更小/更快"
这类改法：窗口不在我们的线程里，改夹具一点用都没有。

**修法**：`proc.rs::spawn_retrying`——碰 `ETXTBSY` 等一小下再试（5 + 20 + 60 毫秒）。
两个 `spawn` 的地方都走它（`run_capture` 与 `devserver` 起进程那一处；⚠️ 后者原来写作
`slidev::spawn_with`，那个文件 2026-09-25 并进了 `devserver.rs`）。⚠️ 这**不是**在掩错误：
`ETXTBSY` 本来就是暂时状态（另一头可能是编辑器正在存那个包装脚本、包管理器正在装它），
真错误（权限不对、格式不对、目录不存在）报的是别的 errno，**一次都不会重试**。

**判据**：`proc::tests::文件正被别人写着时等一下再起` 把那个随机状态**做成确定的**
（自己拿着可写 fd 不放、另一条线程 40ms 后放掉）。把它短路掉，它就如实报
`Failed("… Text file busy (os error 26)")`；修好之后 `cargo test --lib` 并行连跑
**16 回全绿**（199 条；⚠️ 那时还没算上插件装卸那一批，到 2026-09-25 末是 226，**2026-09-26 是 247、当晚 278、第二批收工 308**——见 §6）。

---

## 4. 已知的构建噪音

**下面这些都不是问题，不要为它们改代码：**

| 输出 | 说明 |
|---|---|
| `Gtk-Message: Failed to load module "canberra-gtk-module"` | 容器里没装 `libcanberra-gtk3`（事件音效）。**纯装饰**，与应用功能无关 |
| `Gtk-Message: Failed to load module "pk-gtk-module"` | 同上一类，容器里没装 `PackageKit-gtk3-module`（软件包集成那一套）。**纯装饰**，2026-09-27 开窗时才见到这一条 |
| `(!) Some chunks are larger than 500 kB after minification.` | 见下 |
| `warning: unused ...`（若出现） | 目前 `cargo test` 是**零警告**；一旦有警告，先当真的处理 |

**超大 chunk 警告**是**已知且已登记**的欠账，不是配置错误：

| chunk | 体积 |
|---|---|
| `flowchart-elk-definition` | 1,451 kB |
| `index`（主包） | 1,373 kB |
| `mindmap-definition` | 543 kB |
| 外加 `flowDiagram` / `sequenceDiagram` / `ganttDiagram` / `c4Diagram` 等十几个 20–85 kB 的 |

⚠️ 那十几个 chunk **全部来自 mermaid**（`mermaid` 是显式依赖，见 §1.3；
`@milkdown/plugin-diagram` 只是把 `mermaid` 当依赖带着）。
⚠️ **2026-09-26 更正**：这一段原来写着「来自 `@milkdown/plugin-diagram` 自带的 mermaid」，
并建议"如果一直不做图表插入，可以考虑先把 `plugin-diagram` 摘掉"——**图表那天做了**
（`` ```mermaid `` 围栏 → 渲染，落点 `src/editor/diagram-view.ts`），所以那条建议
**已经作废，不要再照它摘包**：摘掉等于把图表功能删掉。
处置意见改为 `docs/07` backlog **第 27 项**（前端代码拆分）那一条：
按需加载（`import()` 动态引入 `mermaid`），让这几个大 chunk 不压在首屏上。
调 `build.chunkSizeWarningLimit` 去消警告不可取，那只是把警告藏起来，体积并没有变。

---

## 5. 无头目检（容器里没有显示器时）

`docs/07` §1 那张"真的能用"表，验法一栏写的就是 `docs/06` §5 ——**就是这一节**。
这一节整节是**在容器里实测过的**（2026-09-22），不是设想的流程。

### 5.1 四步

⚠️⚠️ **第 ② 步（起 vite）和第 ③ 步是二选一的，不是都要做**（2026-09-27 标注）：
本节写的是**连着 vite 跑**的路子（改前端热更新、不用重建），而 **§5.30 那条
"改了前端就必须 `npm run build`"说的是另一条路**——**直接跑 `./target/debug/nota`
吃的是 `dist/`**。两条本身不矛盾，但**照着本节四步一步一步抄下来会以为"起了 vite
就够了"**：如果 `dist/` 是旧的、你又没起 vite，看到的就是旧界面（那种"改了没生效"
最容易被当成没改对）。**判据很简单**：起了 vite 走开发服务器；没起就必须先
`npm run build`。⚠️ 本节早先那句"⚠️ 必须先起"只在**这条路子**里成立。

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

**读到的画面**：窗口**居中**，尺寸 1100×760（`tauri.conf.json` 里写的
`width`/`height`），左侧「文件 / 大纲」两页，中间主页，右侧插件栏，底部状态栏。
第一轮抓到的图里，插件栏里两个内置插件都是**「已加载」**。
⚠️ 2026-09-22 起插件栏在**右**边（原先在左侧第三页），左侧只剩两页；
窗口大小没变，所以「中间那栏」的像素宽度比原来窄了 260px。

⚠️ **窗口位置跟屏幕大小走，不能照抄某个数**：`1400x900` 的屏上量到 `(150,70)`，
`1500x1050` 的屏上量到 `(200,145)`。**每次先 `xdotool getwindowgeometry` 量一遍**
（它给的是**客户区左上角**；无 WM 时没有边框，所以那个数就是内容原点）。
尺寸 1100×760 是 `tauri.conf.json` 定死的，这个值可以照用。

⚠️ **等窗口不能只等 180 秒。** 起应用那一步若是 `cargo run`，而上一轮又跑过
`cargo test`，**两边交替会让构建产物互相作废，于是每次都在从零重编**——
实测 463/529 → 529/529 用了将近 4 分钟。等 180 秒的脚本会在这时候放弃并打印
「没等到窗口」，**但编译照常在后台跑完、窗口随后就起来了**。所以：
要么等够（`for i in $(seq 1 120)`），要么脚本超时后别急着重启，
先 `pgrep -af 'target/debug/nota'` + `xdotool search --name Nota` 看一眼——
**很可能 app 已经在跑了**，那就接上去接着驱动，不必再花四分钟。

⚠️ `-screen 0` **必须比窗口大**（1100×760）。用 `900x700` 试过：窗口被裁，
抓到的是一片白，看不出是加载失败还是被裁——会因此在错误的怀疑方向上花掉大量时间。

### 5.2 ⚠️ 两个坑

**① 不能走 GNOME 的截图 D-Bus。**
`org.gnome.Shell.Screenshot.ScreenshotWindow` 对**非 shell 调用者**返回 `AccessDenied`
——它只认 GNOME Shell 自己。所以抓真桌面这条路是堵的，**走 Xvfb + `import`**。
（`import` 是 ImageMagick 的；容器里有 `import` / `convert` / `magick` 三个入口。）

**② 没有窗口管理器，`xdotool windowactivate` 一定失败。**
Xvfb 起的是**裸 X 服务器，没有 WM**，所以：

```sh
xdotool windowactivate <id>
# Your windowmanager claims not to support _NET_ACTIVE_WINDOW, so the attempt to
# activate the window was aborted.
# xdo_activate_window on window:<id> reported an error
```

**用 `windowfocus` 代替**——它走 `X_SetInputFocus`，不需要 WM。
`getactivewindow` 同样会因缺 `_NET_ACTIVE_WINDOW` 而失败，
**要看当前焦点用 `xdotool getwindowfocus`**。

### 5.3 ⚠️ 第三个坑：`search --name Nota` 会返回一堆窗口

实测 `xdotool search --name Nota` 从来不只回一行。**主窗口混在一堆 GTK 内部窗口里**，
而且 ⚠️ **2026-09-25 起主窗口的名字不再恒为 `Nota`**（第 51 项：标题跟着当前文档走，
见 §5.19），所以"按名字认窗口"这条路**从根上就不该走**。

在这一台（`:96`，`nota /tmp/nota-fixture/words.md`）实测到的一组：

| 窗口 | 名字 | 几何 | 是什么 |
|---|---|---|---|
| `8388609` | `nota` | **10×10，不可见** | GTK 的内部窗口 |
| `8388658` | `nota` | **10×10，不可见**（在 -100,-100） | GTK 的内部窗口 |
| `8401590` | `nota` | 931×52，在 (312,101) | 又一个内部窗口（浮层一类） |
| `8388611` | `字数样张 — Nota` | **1100×760，在 (151,92)** | **这才是主窗口** |

⚠️ **四个的 `WM_CLASS` 与 `_NET_WM_PID` 完全一样**（都是 `"nota", "Nota"`、同一个 PID），
所以 `--class` / `--pid` **也筛不出来**，只能按几何挑。
⚠️ 而 `--name '^Nota$'` 之所以还能**顺带**命中主窗口，是因为 xdotool 的 `--name`
连 `WM_CLASS` 一起匹配（`res_class` 正是 `Nota`）——**这是巧合，不是判据**。

⚠️ **对那个 10×10 的窗口调 `windowfocus` 会报 `BadMatch`**：

```
X Error of failed request:  BadMatch (invalid parameter attributes)
  Major opcode of failed request:  42 (X_SetInputFocus)
```

它不是因为 `windowfocus` 不能用，而是因为那个窗口**不可见**（`X_SetInputFocus`
要求目标 viewable）。所以选窗口**按几何挑，不要按名字挑**。

⚠️ **门槛别用 `-gt 100`**：上表那个 931×52 的内部窗口比 100 宽得多，
按这个条件它会**排在主窗口前面被选中**（`break` 取第一个命中的），
而它就是那个 `windowfocus` 会报 `BadMatch` 的东西。
判据用 `tauri.conf.json` 里写死的那两个下限（`minWidth: 560` / `minHeight: 400`）
——**比最小尺寸还小的窗口，不可能是主窗口**，这句话是配置说了算的：

```sh
# 挑那个不小于窗口最小尺寸的
W=$(xdotool search --name 'Nota' | while read w; do
      eval "$(xdotool getwindowgeometry --shell "$w")"
      [ "$WIDTH" -ge 560 ] && [ "$HEIGHT" -ge 400 ] && echo "$w" && break
    done)
xdotool windowfocus "$W"        # ✔ 成功
```

⚠️ **读标题验事的时候不用挑窗口**：`xdotool getwindowname <id>` 直接读 `WM_NAME`，
**不需要 WM、不需要窗口可见**，比截图那一路稳（截图还得有个 WM 把标题栏画出来
才看得见——`:96` 上跑着 Openbox，别的显示号上未必有）。见 §5.19。

### 5.4 驱动界面

```sh
# 点「新建文档」（坐标按 1400x900 的 root 量；窗口在 (150,70)）
xdotool mousemove 668 290 click 1
sleep 3                                   # ⚠️ 给 ProseMirror 挂载留时间
xdotool type --delay 30 "# Hello Nota"    # ASCII 可以
```

⚠️ **坐标要"量"，不要"估"**（2026-09-22 因此走过一次弯路，前后试了五个脚本）。

`import -window root` 出的文件是 1500×1050，但**按截图目测读出的坐标
和真实像素对不上**：标签栏真在 `y≈862`，按看图估的 820 去点——那一行还是
**编辑区**，于是"点了没反应"。接着一路怀疑到 `onClick` 没接上，而
`src/App.tsx:500` 那个 `onClick={() => props.onSelect(d.id)}` 一直是好的。
**这一段自始至终没有 BUG，错的是测量用的坐标。**

要按坐标点之前，先裁一小块放大核一遍：

```sh
# ⚠️ ImageMagick 7 里 convert 会打一条 deprecated 警告，用 magick
podman exec tauri-dev magick /tmp/shot.png -crop 500x65+200+840 +repage -scale 300% /tmp/crop.png
```

裁块里"目标在第几行第几列"是能直接数出来的，除回去就是真实坐标。

📌 判据：**点击"没反应"时，先证明坐标对得上，再怀疑代码。** 同一个脚本里
顶栏那个 `插件` 按钮一点就动（侧栏整块消失），这说明合成点击本身有效，
问题只可能在落点上。

📌 另一条：**"悬停没反馈"不一定是没收到指针事件**——要看那个元素
**有没有 `:hover` 规则**。`.tab-label` 就没有（只有 `.tab-close:hover` 有，
见 `app.css:661`），拿它当探针等于没测。

📌 **"这个装饰到底落到 DOM 上了没有"——别猜，加一条临时 CSS 问它。**
2026-09-26 实测：宽松标题那条装饰（`lax-heading.ts`，`Decoration.node` + `nodeName`）
在开窗里看着"怎么都不生效"，一路怀疑到 `$prose` 的装配方式、缓存键、主题里
`h1` 与内层 `p` 的字号继承——**真正分清楚只用了三步**：往 `src/styles/editor.css`
末尾**临时**加一条 `h1.nota-lax-heading { outline: 4px solid red !important; }`，
⚠️ **那两个名字都过期了**（2026-09-30）：`h1.nota-lax-heading` 已删，现在要问的类名是
`.nota-heading-pending`，加的行照旧挂 `h1` 也没什么用——它作用在**段落**上，写成
`.ProseMirror .nota-heading-pending { outline: 4px solid red !important; }` 才问得对。
三步本身（临时规则→重启→截图看红框）与下面那句"问完就删"**一个字没变**：
重新起一次应用（或等 HMR），把光标挪出那一段，截图看**有没有红框**。
有红框 = 装饰在、问题在样式；没红框 = 装饰根本没算上，往插件那边查。
⚠️ **问完就删**：`src/styles/editor.css` 的 mtime 会因此变新，
`tools/doc-sync-check.sh` 的 ② 会照旧报一条 WARN（脚本只比 mtime，不看内容）。

📌 **先确认编辑器在哪个模式，再看画面对不对。** 同一轮里"装饰、面板怎么都没反应"
的真正原因是**窗口在源码模式**（那是 2026-10-07 之前的事：当时模式落在
`settings.toml` 的 `view_mode` 里，隔离配置写着 `"source"`）——源码模式下
根本没有 WYSIWYG 那一层，屏幕上是一篇纯文本，**整轮结论作废**。
判据在**状态栏左二那颗 `</>`**（点亮 = 源码模式；分屏下不亮，那是它的口径），
**别靠"正文长什么样"猜**：源码模式里 `#abc` 也会被语法高亮着色，看着挺像渲染过的。
⚠️ **2026-10-07 起没有"配置里预置模式"这条路了**：`view_mode` 已从设置里退休，
任何实例起来**都是所见即所得**（用户点名要的默认值）。要进源码模式只能在窗口里
当场切（`Ctrl+/` 或菜单「视图 → 源码」）——**而那个切换不再落盘**，重启又回所见即所得。

⚠️ **`xdotool type` 打不了中文。** 实测报：

```
Invalid multi-byte sequence encountered
xdo_enter_text_window reported an error
```

裸 Xvfb 没有输入法、也没有配 CJK 的键盘映射，`xdotool` 给多字节字符找不到 keysym。
所以**中文场景（`# 中文标题`、IME）没法用这条路验**——
硬件键盘或另一种输入注入方式才能覆盖。能验的是：点击、菜单、ASCII 打字、
渲染结果、字数统计变化、脏标记亮起。
⚠️ **指望这条流程去结 `docs/07` 的 IME 类缺陷是错的方向**：BUG-5 最后是
**用户在真机上打了一段中文**才结掉的（2026-09-23），无头流程至今也验不了它。

✅ **2026-09-25 更正一半：中文是能打进去的，缺的是 `LANG` / `LC_ALL`。**
上面那个 `Invalid multi-byte sequence` **不是 Xvfb 没有 CJK 键盘映射**，
是 `podman exec` 进去的 shell 没带 UTF-8 的 locale（本仓默认 `LANG=C`）。
补上就能打，实测把一整篇含中文的 Markdown 逐行打进了源码模式的 CodeMirror
（`第二块：Typora 的 js-sequence-diagrams 语法。` 一字不差）：

```sh
podman exec -u 1000 -e LANG=C.UTF-8 -e LC_ALL=C.UTF-8 -e DISPLAY=:99 tauri-dev \
    xdotool type --delay 25 -- "一段中文"
```

⚠️ **但 IME 那条结论不变**：这走的是"直接注入字符"，**不经过输入法**，
所以"打拼音选字""候选框"这类缺陷**照旧验不了**——上面那段话从"中文全都打不了"
缩小成"只有 IME 打不了"。📌 老规矩：**"这条路易不通"也要拿最小反例核一遍**，
否则一句当年"对得很合理"的话会一直挡着后面的人。

⚠️ **同批另一条纯手滑的坑：`xdotool type --file <文件>` 不会把换行翻译成 Return。**
整篇内容会被打成**一行**（实测：一篇 35 行的 `.md` 打进去变成 2 行、所有围栏和空行
都粘进了正文）。要按行来：

```sh
while IFS= read -r line; do
  [ -n "$line" ] && xdotool type --delay 25 -- "$line"
  xdotool key --clearmodifiers Return; sleep 0.15
done < 文件.md
```

⚠️ **在**所见即所得**里逐行打 Markdown 是靠不住的**：打到 ```` ``` ```` 会当场触发
代码块输入规则，后面几行会被吃掉（实测只进了标题和第一段）。要灌 Markdown，
**先 `Ctrl+/` 进源码模式再打**（那边是 CodeMirror 纯文本，围栏和空行都原样收下），
打完切回来即可。这也解释了 `docs/06` §5.6 那条"用试验台省事"的建议：
**灌长文本本来就该走源码模式或文件，不该指望在富文本里模拟逐字输入。**

⚠️⚠️ **2026-09-23 起反过来又多了一种情况：宿主的 `fcitx5` 会来抢合成按键，
连 ASCII 都打不进去了。** 用户把 IME 修好之后，`fcitx5` 就常驻在宿主上；
容器与宿主**共用 PID 命名空间**（本文件 §3.7 那条），所以：
`podman exec -u 1000 tauri-dev pgrep -a fcitx5` **看得到它**，
而跑在 `:99` 上的 Nota **也被它接管了**（⚠️ 中间那条路——XIM 还是会话 DBus——
**没往下追**，但现象只可能是它）——于是 `xdotool type "ctrl+shift"`
打出来的搜索框里是**「传统人力+」**（被当拼音组了词），
而且**一旦那次组合还开着，后面所有按键都不进输入框**（`BackSpace` 删不掉、
`Escape` 也不管用）。⚠️ **症状极具迷惑性**：不报错、不退出、窗口状态正常，
只是"打字没反应"——很容易误判成"焦点没给对"或者"这个输入框坏了"。
**判据**（照这个顺序查）：① `pgrep -a fcitx5`；② 看输入框里出现的是不是
**一串看着有道理的汉字**——是，就基本可以确定是它。

**绕法**：起应用时把 GTK 的输入法上下文钉死成"没有输入法"那个：

```sh
podman exec -d -u 1000 -w "$PWD/src-tauri" \
    -e DISPLAY=:99 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
    tauri-dev ./target/debug/nota
```

实测这样 `xdotool type` 恢复正常（本轮开窗复验过）。
⚠️ **宿主的 `fcitx5` 不能动**（那是用户正在用的东西），只能在 **Nota 自己起的进程**上设。
⚠️ 这一条也**不构成**"IME 验不了"的理由——它只说明**这条路验不了 IME**，
而 BUG-5 是**在真机上验的**，两回事。

清理：

```sh
# ⚠️⚠️ 按**显式 PID** 收场，不要 pkill -f：容器与宿主共用 PID 命名空间，
# 宽匹配会打死宿主的 shell（§3.8 记过两次）
podman exec -u 1000 tauri-dev pgrep -af 'target/debug/nota'   # 先看 PID
podman exec -u 1000 tauri-dev kill <pid>                      # 逐个 kill
```

⚠️ 别 `pkill -f ".*"` 这种宽匹配——容器里可能还有**别的会话**在跑构建。

### 5.5 不看画面还能拿到的信息

`import` 之外，另两条不需要眼睛的路：

```sh
# 启动那五行日志（§3.1）——插件数量、清单读不了的原因都在这儿
podman exec -u 1000 -w "$PWD/src-tauri" -e DISPLAY=:99 -e GDK_BACKEND=x11 \
    tauri-dev ./target/debug/nota 2>&1 | head -20

# 前端有没有起来：让 vite 打请求日志（vite 默认会打）
# 或看 ⑤ 里那张图是不是白屏
```

### 5.6 菜单试验台（`tools/menu-harness/`）

**要问"菜单/快捷键在某个状态下长什么样、键按下走哪一项"时用它**，
比开窗省事得多——⚠️ **不是"送不进按键"**（`xdotool key` 一直好使，§5.4 整节都在讲怎么送），
而是**开窗那条路又慢又脆**：要等 WebKit 起来、坐标每次得量、界面状态得自己造，
而试验台是个普通网页，系统 Chrome 无头就能跑脚本 + 截图，改一次跑一次几秒钟。
📌 2026-09-25 更正：这里原先写的是"Xvfb 里 `xdotool` 送不进按键"——**是句过头话**，
照它办会让人以为开窗根本驱动不了（于是**该开窗验的事也拿试验台糊过去**）。
真实约束只有两条：**IME 打不了**（§5.4 末）、**长文本要逐行打且最好在源码模式里打**。

它把 `src/ui/` 里的**真组件**挂进一个网页（`@` 别名照抄根配置，**不是复制品**），
用 `location.hash` 选场景，把结果打进页面上一块 `<pre>`——**断言就是读那几行**。

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npx vite build --config tools/menu-harness/vite.config.ts
python3 -m http.server 8777 --directory tools/menu-harness/dist
google-chrome --headless --disable-gpu --screenshot=/tmp/x.png \
  --window-size=1280,900 --virtual-time-budget=3000 'http://127.0.0.1:8777/#accel'
```

⚠️ **URL 里不带 `dist/`**——服务的根已经是它了（这一步出错过）。
⚠️ **容器与宿主共用网络命名空间**，宿主上的 Chrome 直接连 `127.0.0.1:8777` 就行。
⚠️ 场景表、断言条数、以及**它抓到过什么**都记在 `tools/menu-harness/README.md`，
不在这儿重复。⚠️ 它是工装，**不参与根 `vite.config.ts` 的构建**，也不进任何 npm script。

⚠️ **它证明不了"在真 Tauri 窗口里按下去真响"**——只证明"表推得对、DOM 长对"。
两条都要，见 §6.2 最后一行。

**读结果用 `--dump-dom` ＋ 正则，别截图读字**（2026-09-26 起改的读法）：断言全打进
`<pre id="harness-report">`，所以

```sh
google-chrome --headless --disable-gpu --virtual-time-budget=15000 --dump-dom \
  'http://127.0.0.1:8777/#frontmatter' \
  | python3 -c 'import sys,re,html; print(html.unescape(re.search(r"<pre id=\"harness-report\"[^>]*>(.*?)</pre>",
                sys.stdin.read(), re.S).group(1)))'
```

比 `--screenshot` 省事：截图里那些字得靠眼睛认，`--dump-dom` 里的 `FAIL` 是**精确字符串**，
可以逐条 grep。⚠️ 两条实测的坑：① **正则要认属性**（那块 `<pre>` 带 `style=`，
写成 `<pre id="harness-report">` 一条都抓不到，样子跟"场景没跑"一样）；
② **要起真编辑器的场景（`#frontmatter`）得给足 `--virtual-time-budget`**——8 秒不够、15 秒够，
纯函数场景 3 秒就行。⚠️ 页面**整页空白 + 控制台一条 `TypeError`** 是"试验台腐坏"的典型现场，
`--dump-dom` 一眼就能看出来（`#root` 是空的）——见下面那条。

⚠️⚠️ **它是工装，不在类型检查范围内——这是个会静默腐坏的坑（2026-09-26 撞实了）**：
根 `tsconfig.json` 的 `include` 只有 `["src", "vite.config.ts"]`，**不含 `tools/`**；
而 `vite build` **只转译不检查**。于是产品组件改一个必填 prop，试验台**编译得过、运行时白屏**：
`MenuBar` 自 2026-09-24 起要求 `menus`，这里一直没传，`props.menus.map` 当场抛，
**整页空白了两天没人发现**（那一批"改产品代码时这个试验台会跟着一起新"的话，当时是假的）。
**规矩**：**改了 `src/ui/` 里任何组件的 props，就顺手跑一次**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npx tsc --noEmit -p tools/menu-harness
```

那份配置（`tools/menu-harness/tsconfig.json`）就一件事：把 `tools/` 拉进类型检查，
`extends` 根那份、`@/*` 别名照旧。⚠️ 它**故意不进** `npm run typecheck`——那条命令是
"产品代码干不干净"的闸门，工装坏了不该把闸门染红。2026-09-26 一开就再抓出两条静默失效：
`byLabel` 返回 `HTMLElement` 让 `exportBtn.disabled` 恒 `undefined`（**一条永远为真的假断言**）、
`Sidebar` 缺 `onJumpOutline`。⚠️ 同一条道理对**我自己写的断言**也成立：样本写错一条，
断言就永远为真（那天就写错了一条，改对了才报红）。

**这一批（2026-09-24）**：键位表 **32 条全对**、构建无警告。原先 **30 条**，
新加的正是 `F8`（专注模式）与 `F9`（打字机模式）——理由是**容器里按不出这两个键**
（原因见 §5.11 陷阱一），既然开窗验不了，就得让表自己说话。
⚠️ 这两条此前**一条断言都没有**：容器里按不出来，表里也没人问，于是两边都没覆盖到。

**这一批（2026-09-26）**：新增 **`#frontmatter` 场景**（BUG-39 的判据，见 §5.23）——
① 纯函数 15 条边界断言（CRLF、`...` 收尾、无闭栏、空块 `---\n---`、非首行、列表型、
"一份全是 `键: 值` 的散文会被误认"那条已知边界）；② **真 `createEditor` 进→出逐字节相同**
（⚠️ 这条是纯函数断言替不了的：正文过一遍 mdast 会不会被规范化，只有真实例答得上来）；
③ 只读实例（分屏预览／导出那条路）出来的文本**不含 `theme`**。**20/20 通过**。
既有场景（`#accel` / `#native` / `#sidebar` / `#sidebar-empty` / `#submenu` / 默认）**全绿**，
`#sidebar` 同批补了一条「点第 2 行大纲 → 回调 1 次，给的是 `{"line":1,"index":1}`」。

---

### 5.7 验 Slidev 预览那条链（`tools/stub-slidev.py`）—— ⚠️ **本节已过期，见下面的"搬迁"**

⚠️⚠️ **2026-09-25：预览整条链搬进了插件**，本节原来一步一步点的那些地方**大半不存在了**。
不删掉是因为**下面那两条实测教训照旧有效**（`xdotool type` 打不进编辑器、无头环境里
叉窗口会让应用直接死），而且**要验的东西没变，只是"在哪一层验"变了**：

| 原来在哪 | 现在在哪 |
|---|---|
| 菜单「视图 → Slidev 预览」 | 插件声明的菜单项，落在菜单栏的**「插件」那一栏**（`register_menu`，见 `plugins/slidev/main.lua`） |
| 「装没装」是宿主的一块浮层（`ui/SlidevPanel.tsx`） | 插件**自己的面板**（`nota.ui.register_panel`，`location = "right"`、`wide = true`），那几句话由插件写 |
| 预览开在插件栏里一页（内置页 `@slidev`） | 面板里的一个 `kind = "frame"` 块，地址由宿主填 |
| 「另开窗口」→ 960×720 的 `nota_slidev_open_window` | 「用浏览器打开」→ `nota.devserver.open_in_browser()`（全屏演示与演讲者视图只有真浏览器有） |
| 收摊走 `slidev::stop` ＋ `close_window` | 面板上那颗「停止预览」→ `nota.devserver.stop()`；进程退出时宿主 `stop_all()` 兜底 |

⚠️ **宿主那半仍然可验、而且有单测**：`devserver.rs` 的十二个用例（§6 那张表）盖住了
挑端口 / 写入口 / 写不进去时退回数据目录 / 整份覆盖 / 日志环 / 向上找 `node_modules` /
命令不存在时报人话 / 收摊之后进程真没了。**要跑那一条链，用替身起应用照样可行**：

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

⚠️ **2026-09-25 那批搬迁之后，这条链没有在无头 X 里重跑过一遍**——上面这一版是
按新形状**改写**的操作步骤，不是"跑过一遍记下来的"。谁去跑，请把结果写回这里；
⚠️ **别把"没跑过"写成"验过了"**。已经**确有**的是：`devserver.rs` 那十二个单测、
面板 DSL 与 `frame` 那一条 CSP/白名单在 `docs/13` 有据、以及下文那两条**踩过的坑**。

⚠️ **为什么要用菜单而不是打字制造改动：`xdotool type` 打不进那个编辑器**（2026-09-23 实测）。
`windowfocus` 成功、`Ctrl+Shift+L` 这种应用级快捷键**也能生效**，但往正文里打字就是不进——
新建的空文档尤其明显（点编辑区那一下多半落在「正文以下的留白」上，正是 BUG-15 那条）。
**所以这条路不必再试**：用**菜单**制造文档改动（「段落 → 水平分割线」最省事），一样能验同步——
入口文件是**整份覆盖**的，所以"改完正文之后入口文件里出现那个 `***`"就是同步通了。
入口文件在哪：有文档目录就写在文档旁边、否则退到 `~/.local/share/nota/slidev/`
（名字是 `.nota-slidev-<doc_id>.md`，**点开头**，文件管理器默认不显示）。

⚠️ **以下两条都实测过**：

1. **`xdotool search --name` 找一个刚开出来的窗口常常找不到，用 `--pid`**。
   新窗口的标题由 WebKit 加载页面之后才定下来，刚开出来那几百毫秒里**还没有名字**——
   按名字搜会得到空，看起来像"窗口没开"。按 `--pid <应用的 pid>` 搜就稳。
   ⚠️ 2026-09-25 起预览**不再开第二个窗口**了，所以这条现在只对"将来又有哪个窗口"有用。
2. **在这个无头环境里，用 `xdotool windowclose` 叉掉任何一个窗口都会让应用直接死掉**，日志尾巴是：
   ```
   Gdk-WARNING: The program 'nota' received an X Window System error.
   The error was 'BadDrawable (invalid Pixmap or Window parameter)'.
     (Details: ... request_code 14 (core protocol) ...)
   ```
   ⚠️ **这不是预览窗的问题**：**叉主窗口也一样死**（A/B 验过，2026-09-23 又复验了一次）。裸 Xvfb + 没有窗口管理器
   的环境里 GDK 撞上 X 错误就 `abort`，Drop 不跑、子进程留在原地。
   ⚠️ **这条今天仍然要记住，但"叉预览窗"那个案例已经不存在了**（2026-09-25 起没有预览窗）。
   真机上要验的**反向**那件事（"浏览器那一页关掉，Nota 这边照旧"）也不在容器里办得到。
   （留下的替身进程按 pid 手动 `kill` 掉，不要用 `pkill -f`——见 §3.7。）

---

### 5.8 验「装没装」那个面板的四格画面（⚠️ 现在指的是 **pandoc** 那一块）

⚠️ **本节原先是 Slidev 的**（`docs/04` §2.6c）。2026-09-25 起那块面板搬进了插件，
**宿主这一侧只剩 pandoc 那一块用同一个形状**（`docs/04` §2.6e）——所以下面这张表
**逐格照旧，但考的是 `NOTA_PANDOC_CMD`**。

它的四格状态**取决于 `NOTA_PANDOC_CMD` 指向什么**，所以四格都能在本机画出来——
⚠️ 但**画出来 ≠ 真装了一份 pandoc**，"真装"那一格只有真装才算（见 §6.2 最后一条）。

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

| 想要哪一格 | `NOTA_PANDOC_CMD` 给什么 | 期望看见 |
|---|---|---|
| **检测中**（`gate-spin`） | 三选一都行，**点下去立刻截图** | 转圈 ＋ 那句"正在检测"＋一颗**按不动**的「检测中…」 |
| **`missing` ＋ 有自带 PDF**（`.is-warn`） | `nota-根本没有这个命令`，且点是 **PDF** | 橘色 `!`，主按钮**「用 Nota 自己排版导出」** |
| `missing`，其余格式 | 同上，点是 Word / RTF / ePub… | 橘色 `!`，主按钮**「去官网看安装指南」** |
| **`unknown`**（`.is-ask`） | 一个挂住不动的命令 | **等满 20 秒**才出灰色 `?`，主按钮**「仍然试一次」**（⚠️ 它不是"没装"，是"没问出结果"） |
| **`ready`**（`.is-ok`） | 系统里那个真 pandoc | ⚠️ **到不了这儿**——探通了**不出面板**，直接进保存对话框。这一格由 §5.15 那条"两条路都点通"盖住 |

⚠️ **`printf` 那一招在这儿不适用**：pandoc 的探测问的是 `--version`，
拿 `printf 1.2.3` 去顶替能让它"报出版本"，但那是**画出来的 `ready`**，
而 `ready` 这一格在今天的产品里根本不会画（不开面板）——所以这张表**没有"画的 ready"那一行**。

⚠️ 点下去之后走的就是 §5.15 那条导出链，逐条对照那几步即可。

⚠️ **探测起过的进程不会留下孤儿**：超时那条路走 `kill_group`，杀的是**整个进程组**。
验完可以核一遍——`pgrep -af stub- | grep -v pgrep` 应该是空的
（⚠️ **别用 `pkill -f` 清场**，见 §3.7）。

### 5.9 改前端时的四条目检经验（2026-09-24）

**① 「改了没生效」先看 vite 的 HMR 日志，不必猜缓存，也不必怀疑 Rust。**

```sh
podman exec -u 1000 tauri-dev tail -30 /tmp/nota-vite.log
```

⚠️ 实测过的现场：`lax-heading.ts` 中间层多了一个 `}`，vite 报
`Transform failed … Unexpected "}"`，HMR 推不过去、**界面就停在上一版上**——
症状是"改了源码界面一点反应都没有"，看着像逻辑错。这条日志是当时唯一能说明问题的信息。

⚠️ **同时排除一个错误猜测**：debug 二进制**确实**连 `devUrl`（§2.3 那条是对的），
不是吃 `dist/`——vite 日志里能看到它对 `/src/…` 的请求与 HMR 推送。
所以「改了源码」和「界面变了」之间**不需要 `npx vite build`**；
真没生效时看日志，别急着重新构建。

**② 打开文件要用「点」的方式，不能靠打字。** `xdotool type` 打不了中文（§5.4），
所以验中文内容时**不走打字这条路**——把测试文件先放进 `/tmp/nota-home`
（`HOME` 指向它，见 §5.1 那条启动命令），然后 Ctrl+O → 点列表里那一行 → `Return`。
⚠️ 点之前按 §5.4 裁块核一遍坐标；⚠️ 文件**必须**在 `/tmp/nota-home` 底下，
否则对话框里列不出来（它列的是 `HOME` 那一带）。

**③ 「存盘没改字」这类断言只能比字节。** 屏幕上显示对**证明不了**这条——
第一版宽松模式就是这样漏过去的：显示一切正常，序列化时序列化器给行首井号加了个 `\#`。
做法：打开文件 → Ctrl+S → 比 md5，**存前存后要一样**：

```sh
podman exec -u 1000 tauri-dev md5sum /tmp/nota-home/<那个文件>.md
```

⚠️ **两种模式各存一次**都要一样：宽松（默认）与严格。
严格那一次把 `/tmp/nota-home/.config/nota/settings.toml` 里的
`strict_markdown` 改成 `true`（界面上拨那个开关也行，改完编辑器会**当场重建**）。
⚠️ "看了看，没变"不能当证据——这条不变量（`docs/03` §5.5）就是靠这个命令守的。

⚠️ **2026-09-26 补两条，都是"白按了几轮"换来的：**

**(a) 这个"存前存后 md5 一样"必须是端到端的，不能拿裸 `remark-parse` →
`remark-stringify` 的探针代替。** 同一天拿**同一个表格样本**跑两条路，结论**相反**——
裸探针给 `| 1 |   |` / `| - | - |`（看着"只多一个空格"），真窗口给
`| 1 | <br /> |` / `| ------ | ------ |`。`<br />` 是**过 ProseMirror 那一层才产生的**
（`preset-commonmark` 给空段落写的那条序列化，推导见 `docs/05` §4.7），裸探针根本
走不到那里。**裸探针只够快速排掉纯 stringify 选项那一类**（`bullet` / `rule`）。
⚠️ 反过来也成立：真窗口这条路**幂等**（连按三次 `Ctrl+S`，md5 不变），
所以"字节变了"与"越存越多"是两件事，别混。

**(b) 按键要真的进 WebView，得先给窗口输入焦点。** 做法是
`xdotool windowfocus <id>`（无窗口管理器时 `windowactivate` 会直接报
`_NET_ACTIVE_WINDOW` 不支持），然后用**不带** `--window` 的 `xdotool key`；
⚠️ 用 `--window` 发的合成事件只对 **GTK 那一层**有效——`Ctrl+S` 这种**菜单加速器**
照样触发（所以"保存成功"证明不了按键进了 WebView），而 **WebView 里的 `End` /
`Return` / 打字会被丢掉**。2026-09-26 就是栽在这里：`Ctrl+S` 明明生效，`Return`
却像没按，症状是"文件没变"，看着像功能坏了。
⚠️ 判据是**屏幕上真出现了那个改动**（裁块看图），不是"文件时间戳变了"。

**④ 合成键鼠事件只往自己起的窗口里发。** ⚠️ 用户正在用的窗口**一个都不能碰**——
`xdotool` 没有"发给哪个窗口"的判据，只能靠脚本自行保证（本节的流程默认
`DISPLAY=:99` 是自己起的 Xvfb，就没有这个问题）。

### 5.10 验导出与打印（2026-09-24，**已开窗点过**）

⚠️ **先纠一句自己写错的话**：这一节原先写着「原生对话框 `xdotool` 看不见它的控件、
也点不准」——**机制写反了**。实测（2026-09-24）：那个 `@tauri-apps/plugin-dialog`
起的「保存为」**看得见、按钮按得中**（鼠标事件按坐标派发，**不需要焦点**）。真正拦人的
是**键盘**：裸 Xvfb 没有窗口管理器，输入焦点一直留在应用窗口上，`xdotool type`
打进的是**编辑器**——实测把一条路径打进了正文，状态栏字数当场跟着变。

**能跑通的跑法（这一批导出与打印就是靠它验完的）：**

```sh
# 1) 菜单里点「导出 HTML（含样式）」/「打印」，等原生对话框起来
# 2) 指名把焦点给对话框本体，再打字、再回车：
DLG=$(DISPLAY=:99 xdotool search --name '导出 HTML' | tail -1)
DISPLAY=:99 xdotool windowfocus "$DLG"
DISPLAY=:99 xdotool type --delay 30 '/tmp/nota-export-test.html'
DISPLAY=:99 xdotool key Return
podman exec -u 1000 tauri-dev ls -l /tmp/nota-export-test.html
```

⚠️ **`windowfocus` 那一步不能省**，也不能用 `tail -1` 任取一个窗口——按**几何**挑，
桩窗口的情况见 §5.3。（对话框也一样：`search --name '导出 HTML'` 可能多命中，
挑不到就先把全部窗口的几何打出来看。）

⚠️ `--delay` 要给够（30ms 起）：`type` 打得太快，GTK 的输入框会**丢字符**。

**① 生成那一段（也能验）。** `导出HTML()` 是纯函数式的：给一段 Markdown 要回一份
HTML 字符串。它**不弹框、不落盘**，所以在开发者工具（§3.3）里直接 await 就能看结果：

```js
const m = await import("/src/editor/export.ts");
(await m.导出HTML("# 标题\n\n正文", { styled: true, title: "试" }))
```

⚠️ 那个 `strict: false` **2026-09-26 已经删掉了**（`导出选项` 上不再有这一格），
传了会被 TS 挡下来。原来那两档现在指的同一件事，见 `docs/02` 的 `导出HTML` 一节。

⚠️ 重点核三处：**含样式那份里没有 `nota-` 开头的 class**；**行号、语言选择器、
图表的按钮条与源码框都不在里面**（容器型零件，不是靠前缀规则洗掉的，见下面 ③）；
**`<style>` 段有三份**（`theme/base.css` ＋ `editor.css` ＋ `katex.min.css`）再叠主题。

**② 落盘那一段（能验）。** 打印的落点是**确定**的：文档同目录下的
`.nota-print.html`。所以点一次菜单 → 系统默认程序打开之后：

```sh
podman exec -u 1000 tauri-dev ls -l -a /tmp/nota-home/<文档目录>/.nota-print.html
```

⚠️ 它是个**点开头的隐藏文件**，`ls` 不加 `-a` 看不见——找不到时先想到这一点。
⚠️ "系统默认程序"是否真的被拉起来了，看进程（`xdg-open` 或它拉起的浏览器），
**"没弹窗"不等于失败**：容器里可能就没有配默认程序。

**这一批点出来的实测值**（细节与判据记在 `docs/07` §1 与 §3 第 1 项）：

| 项 | 值 |
|---|---|
| 导出对话框标题 / 预填名 / 筛选器 | 「导出 HTML（含样式）」/ `nota-export-test.html` / HTML |
| 导出落盘 | 22990 字节，`<style>` 段 = `editor.css` 的字节，正文是 `<body class="editor-pane">…<div class="ProseMirror"><p>aa</p><p>bb</p>` |
| 打印落盘 | 同尺寸 `22990` 字节的 `.nota-print.html`，**写在文档自己的目录里** |

**③ 真 PDF 目检（2026-09-27 加，查「导出的东西正不正常」最快的一条路）。**
`导出HTML()` 返回的是字符串，**看一眼字符串判断不了排版**——代码块有没有底色、
公式画了几遍、图表画出来没有，都得到纸上才看得见。所以：**让应用自己写一份
`.nota-print.html`，再拿浏览器把它印成 PDF，最后转成 PNG 用眼睛看。**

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

⚠️ **`windowfocus` 不能用 `windowactivate` 替**：`windowactivate` 要 WM 支持
`_NET_ACTIVE_WINDOW`，而裸 Xvfb **没有窗口管理器**，会直接报错。XTEST 按键送的是
**焦点窗口**，所以必须先 `windowfocus`；`xdotool key --window <id>` 走的是
`XSendEvent`，GTK 常常直接忽略。

⚠️ **前端改了要 `npx vite build`**：调试二进制加载的是 `dist/`（`tauri.conf.json`
的 `frontendDist: "../dist"`），不是别人那个 5273 端口上的 vite dev server。

⚠️ **这一趟要核的清单**（用户 2026-09-27 报的就是头两条）：
**行号 / 语言选择器 / 图表按钮条 / 公式源码面板这些编辑零件不在纸上**、
**公式只画一遍**、代码块有浅底与 token 配色、任务项的方框在、表格有边框、
图表是**浅色**的（白纸上一张深色图 = 离屏子树没钉 `data-ui-mode="light"`）。

### 5.11 三个"看着像代码坏了、实际是环境"的陷阱（2026-09-24）

**陷阱三（2026-09-24 验插件时遇到的）：容器里跑着 `fcitx5`，`xdotool type` 送进去的
字符串会被输入法吃掉。** 症状是"应用的输入框把 ASCII 变成了中文"——
看起来像 `PromptDialog` 的输入处理坏了。

```
podman exec -u 1000 tauri-dev pgrep -af fcitx     # → /usr/bin/fcitx5
```

实测：`xdotool type "qwen2.5:7b"` 落进输入框的是 **`全文。5:7b`**——`qwen` 被
按拼音转成了「全文」，半角的 `.` 被转成了全角 `。`。⚠️ **应用这边没错**
（同一串字符走别的路径、以及 `sk-abc-12345` 这种纯字母数字，都是原样进去的）。

⚠️ **判别办法**：落进去的文本里出现**全角标点或汉字**，就是输入法，不是代码。

⚠️⚠️ **2026-09-26 更正：「逐键送」不管用**。这一节原先写的是"用
`xdotool key --clearmodifiers` 逐键送就能绕开"——**实测不行**。逐键送
`z h a n g` 进 `PromptDialog` 的输入框，一个字符都不落（`hang` 那一次倒是
被转成了「行」，说明键是到了、被 IME 收走了）。输入法抢的是 **XIM 这一层**，
而 `--clearmodifiers` 只管修饰键，管不到 XIM。

**真正的绕法是把输入法上下文钉死成"没有输入法"**（`tauri-dev` 那条内存里
早就记着，本节 §5.1 和末尾也有同一份），**只加在 Nota 自己起的进程上**：

```sh
-e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none -e QT_IM_MODULE=none
```

实测（2026-09-26）：加上这三个之后，`xdotool key --clearmodifiers --delay 100
Z h a n g space S a n` 落进输入框的是**一字不差的 `Zhang San`**，
`@` 用 `shift+2` 送也正常（`@` 直接写会报 `No such key name '@'`）。

⚠️ **但要记住另一条真结论**：`nota.settings` 落盘的内容**不经过输入法那层**，
所以"键盘送歪了"和"存歪了"是两件事，**界面上的字不能用来判存盘对不对**——
判据是那份 TOML。哪天只是想验落盘，就**别跟输入法较劲**，直接读文件
（本节验 `nota.settings` 就是这么做的：`cat ~/.config/nota/plugin-settings/nota.ai.toml`
拿到的是**逐字节正确**的 `api_key = "sk-abc-12345"`）。

⚠️ **同类的还有 `Esc`**：`fcitx5` 也抓它，所以无头目检里"按 Esc 关不掉对话框"
**不等于**对话框的 Esc 处理坏了。换成点「取消」那颗按钮验。

⚠️ **点不中的时候别猜坐标，验一下**。"点上去没反应"在无头目检里是最费时间的一种
错觉——2026-09-26 我为此在提交树上白试了四轮，最后发现是 y 差 8 个像素。
**可靠办法**：点之前先截图，点完再截一张，拿 `compare -metric AE` 数变化像素：

```sh
import -window root /tmp/pre.png; xdotool mousemove X Y click 1; sleep 2
import -window root /tmp/post.png
compare -metric AE /tmp/pre.png /tmp/post.png null:   # 0 = 这一下根本没进去
```

⚠️ **变化 0 就是没打中**（本节的 `提交树` 按钮就是这么定位到的：扫到
`x=1134 y=366` 才出现 4538 的跳变）。⚠️ **但工具栏的悬停提示会让数字非零**——
所以判据是"**跳变够大**"（一整块新内容通常是几千），不是"非零"。
⚠️ 而**内容变了之后所有行的 y 都会跟着挪**（比如选中一颗提交会多插一行
「已选：…」），**每点一次都要重新量**。

**陷阱一：`xdotool` 送 `F8` 时自己带了一个 `Alt`。** 现象是"按 `F8` 状态不变"。
把**真实到达的按键**打出来看：

```js
window.addEventListener("keydown", e => console.log(e.key, e.code,
  e.ctrlKey, e.shiftKey, e.altKey), true);
```

得到 `key=F8 code=F8 ctrl=false shift=false alt=true` —— 应用算出的键位是
`--a:f8`，而菜单里写的是 `F8`（`--:f8`）——**对不上是对的**。同一时刻 `Ctrl+H`
到达的是 `ctrl=true … alt=false`（所以它一直好用）。

⚠️ **判据**：界面"没反应"时，**先把到达的 key/code/修饰键打出来**，再谈机制；
不要从"没反应"直接推"绑定坏了"。`src/ui/accel.ts` 用 `e.code` 优先于 `e.key`
正是为了少受这类污染。

⚠️ **这一族问题的后果，2026-09-25 记一笔**：沉浸模式那两条（`F8` 专注 / `F11` 全屏）
在本容器里**按不出效果**，所以那一批目检**走的是菜单**（点的是同一批处理函数），
而 `Esc` 是**真按键**（`docs/07` §4 那条漂移登记里记着这次的口径）。
⚠️ **要复验就点菜单，别在 `xdotool key F8` 上耗时间。**

**陷阱二：本容器的字体栈里没有一个字有 `✓`（U+2713）。** 现象是「视图」菜单里
`状态栏`（状态上是开着）后面**一个勾都没有**，看着像 `checks` 那条线断了。
判据是**临时把 `✓` 换成 ASCII**（一行改动、HMR 立刻生效）：

```tsx
<span className="menu-check">{entry.checkable && checks[entry.id] ? "Y" : "-"}</span>
```

换完勾**全出来了、状态也全对**（`状态栏 Y` / `打字机模式 -` / `专注模式 Y`）——
于是问题只剩字形。核实：`fc-list ':charset=2713'` 在本容器里只列出 **Outfit**，
而界面字体栈（`system-ui` / `Noto Sans CJK SC`…）没有一个覆盖 U+2713；
`.menu-check` 的 `flex:none; width:12px` 又让它**占着位置但不画**，所以看起来是"空白"。

⚠️ **两条可迁移**：① 查"界面少了个东西"时，**先把"状态对不对"和"字形画不画得出来"
分开**，否则很容易去改一个本来正确的组件；② 容器里的字体集是**运行时环境**，
`✓`/`⚠` 这类符号在真机上不一定同样表现——截图里看不见一个符号，**先怀疑字体**。

⚠️ 换 ASCII 的那次是**临时改动，已逐字节还原**（`diff` 过）；运行中的窗口里可能
还留着调试浮层 / 调试标签，**刷新窗口就没了**。
⚠️ "系统默认程序"是否真的被拉起来了，看进程（`xdg-open` 或它拉起的浏览器），
**"没弹窗"不等于失败**：容器里可能就没有配默认程序。

### 5.12 验插件那四件（2026-09-24，**已开窗点过**）

**① 面板里的坐标会随窗口/字号漂，点之前要先裁一块核一遍。** 这一批碰到的实例：
`插件`菜单的**行距是 30px**（不是按 20px 估出来的那个值），于是"点总结"点在了下一项「续写」上——
预览里写着「预览：续写」。⚠️ **症状不是报错，是"功能对了但名字不对"**，
很容易被当成"菜单项与命令对不上"这种真 bug 去查。核坐标的做法见 §5.4。

**② 出网那一格要花真钱、也依赖真密钥。** AI 面板点一次预设就是一次真实请求
（本批用的是用户自己填在 `plugin-settings/nota.ai.toml` 里的密钥）。
⚠️ 所以**不能连着点**，也不适合作"看看界面画得对不对"的手段——**界面那一半可以用别的方式看**
（`render` 是现跑的，改一行 Lua 再刷新面板就能验）。
⚠️ 反过来，这一格的价值就在它**不是桩**：桩能证明"请求发出去了"，
真接口才能证明"整条链通"（TLS、超时、JSON 解析、错误路径）。

**③ 设置落盘那一格，判据只能是那份 TOML，不能看界面。** 界面上显示 `deepseek-chat`
只能说明**状态回来了**；"存下去的是什么"要 `cat` 出来看（为什么不能用界面上的字当判据，
见 §5.11 陷阱三）：

```sh
podman exec -u 1000 tauri-dev cat ~/.config/nota/plugin-settings/nota.ai.toml
podman exec -u 1000 tauri-dev stat -c '%a %n' ~/.config/nota/plugin-settings/nota.ai.toml
```

⚠️ **验完把值改回去**：这一格改的是**用户的**密钥/地址/模型（放在他的 `$HOME` 下），
不是测试夹具。本批把模型改成 `deepseek-chat` 验完又改回了原值。

**④ Git 那一格可以在容器里造真仓库验，不必碰用户的仓库。**

```sh
mkdir -p /tmp/nota-gitdemo && cd /tmp/nota-gitdemo && git init -q && echo 一号 > 笔记.md
git add -A && git -c user.email=t@t -c user.name=t commit -qm init
```

⚠️ 提交动作**要往仓库里写东西**（`git add -A` + `commit`），所以**只能拿这种一次性仓库验**。
判据是两处：`git log --oneline` 里有没有那条提交信息、面板是不是**当场**变成了
「没有未提交的改动。」（后者验的是"面板每次现拉"，不是快照）。

**这一批点出来的实测值**（细节与判据记在 `docs/07` §1）：

| 项 | 值 |
|---|---|
| 插件栏里两个插件 | `nota.ai`（AI 助手 0.1.0）/ `nota.git`（Git 版本控制 0.1.0），能力标签与 `plugin.toml` 逐项对得上 |
| 「插件」菜单 | 五条 AI 预设 + 一条分隔线 + Git 两条（`提交…` / `刷新改动`） |
| `nota.settings` 落盘 | `model = "deepseek-chat"`（换成 `deepseek-flash` 又改回），文件 0600 / 目录 0700，注释头保留；Esc 与「取消」都不写 |
| `nota.http` | 续写真的回来了。⚠️ 2026-09-24 晚那一版把面板改成了**多对话＋末尾附改动块**，所以这一格现在的判据是「普通文本＋一块 diff」而不是「预览」——新的走法见 §5.13（用桩离线跑，不必花真钱） |
| Git 提交 | 一次性仓库里 `3781221 第二份笔记`，状态栏与面板同步 |

### 5.13 验 AI 那条链（`tools/stub-openai.py`，2026-09-24；**2026-10-04 加 `stream` 模式**，**离线，不要密钥**）

§5.12 ② 说过：AI 那一格用真接口是要**花真钱**的，不适合作"看看界面画得对不对"的手段。
2026-09-24 晚补了这条路：**起一个假的 OpenAI 兼容接口**，整条链（拼请求 → HTTP →
解 JSON → 拆改动块 → 画面板 → 应用进文档）除了"模型本身"以外**全都真跑一遍**。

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

⚠️ **这一条是本节最容易忘的**（§5.12 ③ 同样的提醒）。2026-09-24 那一批就是靠
`nota.ai.toml.bak-<时间戳>` 备份还原的——**改之前先 `cp` 一份**。

**桩的几种模式**（`STUB_MODE`，每一种对应一条要验的路径）：

| 模式 | 桩回什么 | 验的是 |
|---|---|---|
| `replace`（默认） | 一段普通文本 ＋ 末尾一块 `-`/`+` | 主路径：一红一绿，点「应用改动」文档真变 |
| `insert` | 只有 `+` 行 | 追加到文末（续写那类预设） |
| `twohunks` | 两块改动 | 多处改动按顺序各改各的 |
| `bad` | 改动块里混一行既不 `-` 也不 `+` | 面板如实写"有 N 行…忽略掉了" |
| `dirty` | `-` 引一行文档里**没有**的 | ⚠️ **失败路径**：点应用要报错、**文档一个字都不能动** |
| `nofence` | 只有普通文本，没有围栏 | 不该画出「应用改动」那颗按钮 |
| **`stream`**（2026-10-04 加） | **SSE**（`data: {…}` 一帧一帧往外吐，最后 `data: [DONE]`），而且**分块写** | 「边生成边显示」（第 58 项）：面板上的字**一点一点往外冒**。⚠️ 见下 |

⚠️ **`stream` 那两种"不认流式"的情形要分别试**（两条路在插件那侧的收尾不一样）：

| 试法 | 期望 |
|---|---|
| 用 `STUB_MODE=stream`，插件开关**开着** | 字一块一块出来；结束时面板上那段临时的字被真内容替换（`nota.ui.stream("")` 那一声） |
| 用 `STUB_MODE=replace`（**非 stream 的任何模式**），插件开关**开着** | 桩**根本不认流式**、回一份普通 JSON ⇒ 插件**自动退回**整段收。⚠️ 面板上**一个字都不该冒**（`tools/ai-stream-test.lua` 第 (2) 段钉的就是这条），最后整段出现 |
| 用 `STUB_MODE=stream`，插件开关**关掉** | 走的还是 `post`：桩那一侧会看到请求体里**没有** `stream` 这个键 |

`stream` 那三个旋钮（都是环境变量，配上面那条 `STUB_MODE=stream` 一起用）：
`STREAM_SLICE`（每个 HTTP 分块多少**字节**，默认 23）、`STREAM_PAUSE`（两块之间停多久，默认 0.03 秒）、
`STREAM_DELTA`（一帧里几个**字**，默认 5）。⚠️ **故意按字节切**：这样"一帧 JSON 横跨两块"
才会真发生——那正是流式那条路最容易写错的地方（`buf` 攒到换行才算一行）。

⚠️ **逻辑那一半不必开窗**：`tools/ai-stream-test.lua`（桩宿主，不是桩服务）
把六个场景（块边界切碎一帧／对方不认流式／`[DONE]` 之后再来的帧／答到一半断了／
开关关着／设置项没了）跑一遍，毫秒级，跑法：

```sh
podman exec -u 1000 -w "$PWD" tauri-dev lua tools/ai-stream-test.lua
```

⚠️ 两个桩**验的不是一件事**，别混：上面这个替的是**宿主**（验"Lua 这边拆得对不对"），
`stub-openai.py` 替的是**服务**（验"整条链子通不通"）。前者验不到"宿主分块读真的不会劈开
汉字"（那是 `http.rs` 的活，用例在 `lua/api/http/tests.rs`），后者验不到"对方不认流式"
这种分支（除非改桩）。

⚠️ 桩**从请求里那份文档现取**改动块的内容（请求体里 `──── 当前文档全文开始/结束 ────`
之间），所以"逐字一致"必然成立——它不会因为文档改了而失配。
每次请求的**原文**写在 `STUB_LOG`（默认 `/tmp/stub-openai-last.json`），
"请求里到底发出去了什么"要看这个文件，不能靠猜。

⚠️⚠️ **`cargo build` 会把插件源码拷一份进 `src-tauri/target/debug/plugins/`**
（那是 `bundle.resources` 在 debug 下的副产物），而 `paths::builtin_plugins_dirs()`
（`src-tauri/src/paths.rs`）里**开发态那几档排在它前面**（2026-09-25 修的顺序：
先扫 `NOTA_PLUGINS_DIR` / 同级插件仓库 / 老落点，最后才是资源快照），去重是"先到先得"
——所以**改完 Lua 存盘、重启应用就生效，不用重编**；`target/debug/plugins/` 那份快照
是死代码，忽略它。
⚠️ **本文这一段曾经写反过**（写成"先扫资源目录、再扫仓库"，那是 2026-09-25 之前那个
坑的样子）：照那版理解，人会以为"改 Lua 必须重编"，而真相是**必须重启**（不重编）。
顺带这一批当下也被它误导过一次（改了 `title_from` 没生效，其实是没重启）。
⚠️ **2026-10-09 起源码在插件仓库**（`Nota-plugins`）：改的是那边的文件，宿主扫的还是
那几档（同级仓库那一档），"存盘 ＋ 重启应用"这条不变。

### 5.14 验前端弹层的四条工装（2026-09-25，验代码块语言下拉那一批）

**① `xdotool` 只装在 `tauri-dev` 容器里，宿主上没有**（宿主上只有 ImageMagick 的
`import`）。所以送键送鼠标一律走 `podman exec`。⚠️ **危险的写法是宿主上那串
`xdotool … 2>/dev/null`**：它把「命令不存在」（退出码 127）**连错误一起吞了**，
命令看起来"跑过了"，按键其实**一次都没送出去**——症状正好是"点了没反应"，
于是很容易反过来去查代码。上一批在这上面白查过一轮。

```sh
command -v xdotool                                        # 宿主上：没有
podman exec -u 1000 tauri-dev command -v xdotool          # 容器里：有
```

⚠️ **一条"没报错"的 `xdotool` 不等于它送到了**：先核在哪一侧。⚠️ 用 `;` 串起来的
链要**显式 `export DISPLAY`**，否则只有第一条带环境——实测
`xdotool mousedown 1; sleep 0.3; xdotool mouseup 1` 里 `mouseup` 是丢 DISPLAY 的
（表现是"按下去没抬起来"）。

**② 界面下方那块黑方块是原生 GTK tooltip，不是网页里的弹层。** 上一批把它当成
"弹层没画出来"，连查了六个假设（固定/绝对定位、400 个子元素、内联
`background:red` + `z-index:99999`、借用主题变量……全部正常）。判据只有一条：
**截 `root`，不是截应用窗口**。

```sh
podman exec -u 1000 -e DISPLAY=:96 tauri-dev import -window root /tmp/shots/root.png
```

⚠️ `import -window <应用窗口 id>` 截的是**屏幕那一块区域**，override-redirect 的
窗口（原生 tooltip 就是这一类）**不在里面**，所以应用窗口截图里它就是一块黑；
`root` 把整屏合起来截，才看得到里面的字——那次是「代码语言」，即按钮的 `title`。
⚠️ **可迁移的那半条**：本容器里 `title` 会弹出**真窗口**，所以凡是"按钮下面莫名
多一块方东西"，先想 tooltip，别先想 CSS。

**③ "弹层开没开"用采点比色断言，别靠眼睛。** 弹层底色与纸面底色不同，取固定一点比色：

```sh
podman exec -u 1000 -e DISPLAY=:96 tauri-dev sh -c \
  'import -window root /tmp/p.png; \
   convert /tmp/p.png -format "%[pixel:p{500,620}]" info:'
# 开 → rgb(238,231,216)（--bg-raised）   关 → rgb(251,247,239)（纸面）
```

比眼力可靠，也能塞进"点完等 0.3s 再抓"的反复流程里。
⚠️ **别只截一张末态就下结论**——"开了又秒关"和"从来没开"在单张截图里长得一样。
区分办法是**探针分两次读**：同步读一次（当场）、延迟 0.8s 再读一次。那次实测
同步读到的矩形有效、延迟读到的已经 `连接=false 父=无 [0,0 0x0]`，才把"没画出来"
改判成"建了又被销毁"（真因见 `docs/07` §4 那批那条——是 `scrollIntoView` 触发的
滚动被"滚动就关"的窗口级监听吃掉了）。

**④ 清场要在容器里按 `DISPLAY` 筛，宿主上读不到容器进程的 `/proc/<pid>/environ`。**
宿主上那个文件对容器进程是 root-only，所以"在宿主上遍历 PID、筛 `DISPLAY=:96`"
这条路**会静默匹配不到任何东西**——上一批因此没杀干净，两个实例叠在同一块屏上，
被我当成了渲染错位。放进容器里做：

```sh
podman exec -u 1000 tauri-dev sh -c 'for p in $(pgrep -x nota); do \
  grep -qa "DISPLAY=:96" /proc/$p/environ && echo $p; done'
```

⚠️ 容器与宿主**共用 PID 命名空间**（本文件 §3.8 那条），所以**永远不要
`pkill -f <宽泛模式>`**，只按上面筛出来的具体 PID 杀。

⚠️ **另外一条这一批碰到的**：CSS 改动 vite 会**当场热替换**，但**改了 NodeView
那个 TS 模块（`editor/code-block.ts`）本批是要重启应用才生效的**。别把它当成
"代码写错了"——先按 §5.9 ① 看 `/tmp/nota-vite.log` 有没有 `Transform failed`，
没有就重开应用再验。

### 5.15 验 pandoc 那七种导出与两条 PDF 路（2026-09-25，**已开窗点过**）

这一批验的是「文件 → 导出 → PDF / Word / RTF / EPUB / LaTeX / OpenDocument / OPML」
七条，以及 PDF 那条**兜底**（pandoc 走不通时改用 Nota 自带的 WebKit 打印）。
起法照 §5.1 四步，另外三处和以前不同：

```sh
podman exec -d -u 1000 -w /tmp/nota-pandoc-test \
    -e DISPLAY=:94 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    -e XDG_CONFIG_HOME=/tmp/nota-xdg/config -e XDG_DATA_HOME=/tmp/nota-xdg/data \
    -e GTK_IM_MODULE=gtk-im-context-simple \
    tauri-dev /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota/src-tauri/target/debug/nota \
    /tmp/nota-pandoc-test/测试.md
```

⚠️ **`XDG_CONFIG_HOME` / `XDG_DATA_HOME` 指到 `/tmp` 下的隔离目录**：`/home/lqy` 是
**bind mount 进容器**的（见「本机是 Fedora」那条记忆），不隔离就等于在动用户**真的**
那份 `~/.config/nota`（里面有明文密钥）。这一批全部在这套隔离目录里跑。

⚠️ **`GTK_IM_MODULE=gtk-im-context-simple`**：容器里跑着 `fcitx5`（§5.11 陷阱三），
`xdotool type` 送进去的 ASCII 会被当拼音吃掉。这一批**又踩到了**，而且症状比上次更
阴：要打的 `/tmp/nota-pandoc-test/out.docx` 变成
**`/特没谱/你哦他盘动词托尔斯泰/呸毗。docx`**——`nota` 被拆成 `n-o-t-a` 拼成了汉字。
两条绕法：① 起应用时把这个变量设上（本次用的）；② **不用键盘**——把应用的 `cwd`
设在目标目录里，对话框起来就在那儿，直接点 `Save`（本次后半程用的就是这条）。

⚠️ **`xwininfo` / `wmctrl` / `xxd` 容器里都没有**。窗口树改用
`xdotool search --onlyvisible --name ''` 再逐个 `getwindowgeometry --shell`；
看文件头用 `head -c 4 | od -An -tx1` 或 `od -An -c`。

**这一批点出来的实测值**（容器里 `pandoc 3.7.0.2`，PATH 里**没有**任何 LaTeX 引擎）：

| 情形 | 点/看到什么 | 落盘 |
|---|---|---|
| pandoc 装好、探测 `ready` | 点「Word (.docx)…」→ **直接进保存对话框**（**没有**面板）：标题「导出 Word 文档」、预填 `导出测试.docx`、筛选器「Word 文档」 | 11453 字节，头 `50 4b 03 04`（zip）；`word/document.xml` 里的文字 = 正文原文；`word/media/rId9.png` = 那张图 |
| 同上，点「PDF…」 | 同样直接进对话框，预填 `导出测试.pdf` / 筛选器「PDF」 | 69476 字节，`%PDF-1.4`，`/Producer (Skia/PDF m145)` = **WebKit 那条路**，1 页、1 张图 |
| `NOTA_PANDOC_CMD=/nonexistent-pandoc-xyz`（`missing` 那一档） | 点「PDF…」→ **出面板**：标题「导出 PDF」、符号 `!`、正文「没找到 `/nonexistent-pandoc-xyz`。七种文档格式（PDF / Word / RTF / EPUB / LaTeX / OpenDocument / OPML）都由它来转…」、详细框里四条装法、事实两行（命令｜排版引擎「没在 PATH 里找到」）、按钮「重新检测」「取消」**「用 Nota 自己排版导出」** | 点主按钮 → 保存对话框 → `Replace` → 69476 字节，同样的 Skia PDF |
| 正文里写了 `![](./根本没有这张.png)` | 导 docx **照样成功**（退出码 0、文件也在） | 出文件，但提示条多一句警告（见下） |

**提示条原文照登两段（这就是"如实说走哪条路"那条设计的成品）：**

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

⚠️ **`missing` 那一档的面板上，主按钮是「用 Nota 自己排版导出」不是「去官网看安装指南」**
——这是对的，不是写错了：这台机器上 pdf 兜底在（Linux），所以"没装 pandoc"对 PDF 来说
不是死路。非 PDF 的六种在主按钮的位置才会是「去官网」。

#### 这一批才踩出来的三条

**① 语言环境不是 UTF-8 时，pandoc 会静默丢掉中文名的资源（已修）。** 第一次导出来的
docx 只有 10900 字节、`word/media/` 是**空的**。隔离出来的过程：

```sh
# 容器默认（LANG 未设 → POSIX），同一份文档：
pandoc -t docx --resource-path=/tmp/nota-pandoc-test -o /tmp/probe.docx 测试.md
#   [WARNING] Could not fetch resource ./点.png: replacing image with description
#   退出码 0
# 换成 UTF-8 语言环境：三张图（含中文名那张）全进去了
LANG=C.UTF-8 LC_ALL=C.UTF-8 pandoc ...   # → word/media 三个
```

⚠️ 三条合起来才要命：**退出码是 0**、**只是一句 WARNING**（在 `stderr` 里）、**图被换成
替换文字**。修在 `pandoc.rs::补语言环境`：只在"当前语言环境不是 UTF-8"时给子进程补
`LC_ALL=C.UTF-8`（用户的 `zh_CN.UTF-8` 不动）。**修完在同一台机器上复验**：还是没设
`LANG` 的那个容器，docx 变成 11453 字节、`word/media/rId9.png` 在里面。

**② 退出码 0 ≠ 全都做成了。** 上面那条的第 4 行——图没找到时 pandoc **成功返回**，
所以"看退出码"这一条判据漏得掉一整类失败。现在成功那一路也扫一遍 `stderr` 里带
`WARNING` 的行，塞进提示条（就是上面第二段提示条）。⚠️ 只挑 `warning` 那几行、
最多三条：成功时的 `stderr` 里多数是无关杂音。

**③ 提示语里那半句空的，一眼就该当 bug。** 修语言环境之前，兜底那条提示条读到的是
**「pandoc 那条路没走通（pandoc 没能生成 PDF：）」**——括号里**一个字的病因都没有**。
成因是 `一句话()` 取的是"第一行非空"，而本仓的报错是「结论行 + 换行 + 病因」那个形状，
第一行以冒号结尾。⚠️ **可迁移的一条**：所有"摘要一行报错"的代码都有这个坑；
判据很简单——**提示条上出现"冒号后面是空的"，就是它**（修在
`commands/pandoc.rs::一句话`，跳过以 `:` / `：` 结尾的标题行）。

#### 一件只记在代码里、这里只留指针的事

⚠️ `pdf_print.rs` 那条路上，**先按名字猜着写的 `gtk_print_settings_set_output_uri(…)`
编译期全过、链接期才炸**（`undefined reference`）——libgtk-3 根本没有导出那个符号
（`nm -D --defined-only /usr/lib64/libgtk-3.so | grep gtk_print_settings_set_output`
只有 `..._set_output_bin`）。结论与修法写在 `pdf_print.rs` 里 `KEY_URI` 那格注释上，
**可迁移的一句是**：判"某个 C 函数在不在"，**不能只看绑定的 `.rs` 里有没有声明**，
要 `nm -D` 去 `.so` 里查；而且**这类错 `cargo test --lib` 是照过不误的**（库目标不链接
那个二进制），只有 `cargo build` 才炸。

### 5.16 验装卸 / 信任 / 硬拒那一整条链（2026-09-25，**已开窗点过**）

这一节是 `docs/10` 里「插件装卸与签名」那一格 ✅ 的实证。**它的第一要务是别碰用户的
配置目录**：装 / 卸 / 信任三件事都会写 `$XDG_CONFIG_HOME/nota/`，而开发机上那就是
用户**真的**那份（里面还可能有 `plugin-settings/nota.ai.toml` 那种存着明文密钥的文件）。

#### ① 隔离三个 XDG，然后在那上面起应用

```sh
X=/tmp/nota-xdg
rm -rf $X && mkdir -p $X/config/nota $X/data/nota/plugins $X/cache
podman exec -u 1000 -e DISPLAY=:95 -e GDK_BACKEND=x11 \
  -e XDG_CONFIG_HOME=$X/config -e XDG_DATA_HOME=$X/data -e XDG_CACHE_HOME=$X/cache \
  -w "$PWD" tauri-dev ./src-tauri/target/debug/nota
```

⚠️ **`-e GDK_BACKEND=x11` 不能省**（§5.1 那条配方里**一直有**，本节的命令块是手拼的，
手拼就漏了它）。省掉它**不会报错**，后果是「看起来什么都没发生」：这个容器把
`/run/user/1000` 整个挂了进来，那里有一个**活的** `wayland-0`——宿主跑的是
**GNOME Wayland**（`/run/user/1000/.mutter-Xwaylandauth.*` 就是它的 XWayland 凭据）。
于是 GDK **默认选了 Wayland 后端**，把窗口开到**宿主真实的那个桌面**上去，
而 `:95` 这个无头 X 上从头到尾**一个 toplevel 都不会有**：进程活着、`WebKitWebProcess`
在跑（还吃着 CPU）、跟 vite 的 `ESTAB` 也在、GTK 主循环老老实实停在
`poll_schedule_timeout`、`import -window root` 截出来**纯黑**、`xdotool search`
在每个 `:9x` 上都只找得到几个 1x1 的辅助窗——**日志里一行错都没有**。
📌 **判据**：`ss -xp` 里能对上这个进程某个 fd 的对端是 `/run/user/1000/wayland-0`，
就等于它**根本没连 X**（真连上 X 的话对端长这样：`/tmp/.X11-unix/X95`）。
⚠️ **一次失败别急着怀疑代码**：这个坑的症状和「前端崩了」「窗口被藏起来了」一模一样，
2026-09-25 为此绕了大半个小时，而真凶只是一条环境变量。

⚠️ **三个都要给**。只给 `XDG_CONFIG_HOME` 的话，插件本体（`data/nota/plugins`）照样
落到**用户的** `~/.local/share/nota/plugins` 里——那正是最不该动的地方。
起之前先确认没有别的 `nota` 进程在这个 display 上（`pgrep -x nota` 看 PID 再对
`/proc/<pid>/environ` 里的 `XDG_CONFIG_HOME`），本机 `DISPLAY=:0` 上那个是用户的，
**不要碰**。

#### ② 造夹具：一条真签名、一条改过的、一条没签名的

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

⚠️ **夹具在容器里造、也在容器里用**——但理由是"图省事"，**不是"两边不共享"**。
本节原来写着「`/tmp` 在宿主和容器之间**不共享**」，**这句是错的**（2026-09-25 实测更正）：
`tauri-dev` 与宿主用的是**同一个 tmpfs**——`stat -c '%d %i' /tmp` 在两边都回 `50 1`，
容器里 `touch /tmp/标记-$$`，宿主 `ls /tmp/标记-*` 立刻看得见。
所以夹具在哪边造都行，文件框里要填的也是**同一个路径**。
📌 **教训**：容器共享什么、不共享什么，**一律以 `podman inspect` 的挂载表 ＋ `stat` 的
`dev/ino` 为准**，别凭印象——这条笔记当初就是凭印象写的，还顺手引去了 §5.2（那里也没说这事）。

⚠️ **`plugin.toml` 必须带 `[plugin]` 段**，顶层直接写 `id = "…"` 会被清单解析拒掉。
这条不是猜的，是这一次撞上的：界面上弹的是
「插件清单有误（`…/.装到一半-<pid>/plugin.toml`）：TOML parse error … missing field `plugin`」
——**装不进去，但应用不崩，而且临时目录名把病灶说清楚了**（`.装到一半-<pid>`）。

#### ③ 四步，每步都有硬判据

| 装什么 | 界面上的样子 | 磁盘上要验的 |
|---|---|---|
| `signed.nota-plugin` | 行上标「自装 · **未知签名者**」；随后自动弹出「信任这个签名者？**指纹：<16 位十六进制>**」 | `config/nota/plugins.toml` 里 `signature = "unknown"` ＋ `key_id` ＋ `public_key`；`data/nota/plugins/nota.demo/` 里**只有 `main.lua` 和 `plugin.toml`**（签名块**不落进来**） |
| 点「信任」 | 行上标变「**已验证**」，「信任」那颗按钮消失；toast「信任了 <指纹>」；面板下方「已信任的签名者」列出「指纹 ＋ 名字」 | 多出 `config/nota/trusted-keys.toml`：`[keys.<指纹>]` 三栏；账本里 `signature = "verified"` |
| `tampered.nota-plugin` | **红 toast「签名对不上——这个包在签完之后被改过，或者签名块是坏的。不装（这是唯一一条硬拒的路径）」** | 数据目录**一点没动**，也没留下 `.装到一半-*` |
| `unsigned.nota-plugin` | 标「**未签名**」，**没有**「信任」按钮，也没有确认框 | 账本里 `signature = "unsigned"`，且 `key_id` / `public_key` **两栏直接不出现**（没签名的包三样都是空的） |

**指纹那一栏是这套东西的要害**，所以它被验了两遍：界面弹出来的
`d3aff3dd9ce4a1f3` 与 `tools/pack-plugin.py --verify` 报的**逐字符相同**。
⚠️ **这条比它看起来重要**：Python 侧（作者打包用）和 Rust 侧（宿主验签用）是**两套
独立的实现**（`tools/pack-plugin.py` 与 `plugin/package.rs`），摘要规则写错一个字节，
两边都会"自洽"地算出各自的指纹。**只有拿同一份包在两边各算一次，才能证明它们一致。**

📌 **整条链在重编过的二进制上又原样跑了一遍**（2026-09-25 18:40 之后——重编本来就是
为了验 ⑤① 那个落盘）。四步的样子与上表逐条一致，另外把两处**磁盘原文**抄下来钉死
（这两个文件里都只有**公开**数据：公钥和指纹本来就是给人核对的东西）：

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

⚠️ **两处 `public_key` 逐字符相同**这件事本身就是判据：账本记的是"这个包**当时**是谁签的"，
信任表记的是"**这把钥匙**我信了"——**信任挂在钥匙上，不挂在包上**（所以 ④ 那一步用
没签名的包盖掉之后，信任表一个字都不用动）。
⚠️ 段里出现的那把假钥匙的**私钥**（`/tmp/nota-fixture/k.pem`）从头到尾只活在 `/tmp`，
永远不入库、不进文档——这段抄进来的只有公钥。

#### ④ 用没签名的包盖掉已签名的那份，能看清"标注跟着谁走"

同一 id 再装一次是**原地升级**。用 `unsigned.nota-plugin` 覆盖之后：
行标注从「已验证」变「未签名」、账本里 `signature` 也跟着变，而
**`trusted-keys.toml` 一个字都没动**。这是对的——**信任是钥匙的性质，不是包的性质**；
真去改信任表反而是错的。

#### ⑤ 同一批修出来的三条

**① 弹性：`plugins.toml` 里那笔账的 `added_at` 一直是空的（已修）。**
`信任的钥匙::记下` 里写的是 `String::new()`，于是 TOFU 表里那栏永远是 `""`——
一张"我什么时候信的这把钥匙"都答不上来的信任表。现在填 `package.rs::今天()`：
**只用 `std`**（`SystemTime` ＋ 一段 `civil_from_days` 换算），不引 `chrono`、
不碰 `unsafe`。⚠️ 代价是**它算的是 UTC 的今天**：UTC+8 的用户在本地凌晨 0 点到 8 点
之间信任一把钥匙会记成前一天。这一栏界面不显示、验签不读，所以值当。
📌 用例只能验"填了、形状对"，**落盘那一半留给实机**——`记下` 会 `save()`，
而 `save()` 写的是**用户真的**那份信任表；所以用例走的是新拆出来的
`记下不落盘`（同一文件里的私有函数）。
✅ **落盘那一半 2026-09-25 已实机点过**：就是上面那段磁盘原文里的
`added_at = "2026-09-25"`（在隔离的 `XDG_CONFIG_HOME` 上，用户那份一个字没动）。

**② 真 bug：装完自动问的那一句，指纹永远显示「（未知）」。**
`usePlugins.ts::信任它` 里用 `plugins.find(...)` 现查指纹，而 `plugins` 是**这一次
渲染的快照**——「装」调它的那一刻，新插件**还不在快照里**，于是
`p?.key_id ?? "（未知）"` 走了兜底分支。**而指纹是那张对话框上唯一要给人看的东西**
（信任按指纹判，名字不算数），所以这个 bug 的观感是"它问了，但问了个寂寞"。
修法：指纹**由调用者传进来**（`装它` 手里有刚拉回来的清单，列表里那颗「信任」
正在渲染这一行，两处都拿得到）。⚠️ 可迁移的一条：**`useCallback` 闭包里的 state
是那一帧的**，"刚操作完的那个东西还不在里面"是这一类 bug 最常见的形状。

**③ 环境陷阱：`xdotool type` 打进文件框的中文路径会被输入法吃掉。**
本机跑着 fcitx5，`xdotool type "/tmp/nota-fixture/x.nota-plugin"` 到了输入框里变成
**`/特没谱/你哦他发/x.nota-plugin`**（拼音把 `tmp`、`nota-fixture` 都转成了汉字）。
LANG/LC_ALL 那条老办法（§5.4）**治不了这个**——它不是编码问题。
**解法是绕开逐键输入**：

```sh
printf '%s' "/tmp/nota-fixture/signed.nota-plugin" | xclip -selection clipboard
xdotool key --window $DLG ctrl+l; xdotool key --window $DLG ctrl+a
xdotool key --window $DLG ctrl+v; xdotool key --window $DLG Return
```

⚠️ **判据**：文件框的地址栏里出现**汉字**，就是这个坑（路径里本来不该有汉字）。
同理，**凡是往界面里"打字"的验证，能用剪贴板就别用 `xdotool type`**。

---


---

### 5.17 验自动保存（2026-09-25，**已开窗点过**）

自动保存是这一批唯一"没有画面证据、只有盘上证据"的功能：**成不成看 mtime 和字节**，
不看界面。三条判据都在无头 `:96` ＋ 隔离 `XDG_*` 上真点过。

#### ① 造一次"真改动"：点菜单，不要打字

⚠️ **`xdotool type` 在这个应用上不可靠**（§5.11 那条已经记过一次）。实测两种不灵：
打完字屏幕上**一个字都没多**、光标也没动；以及关闭设置框之后**头一次点击只把窗口
焦点拿回来、光标并不进编辑器**——那之后的 `xdotool type` 全落空。

可靠的做法是**点菜单**：`段落 → 水平分割线`（菜单栏 `(280,111)`，弹层里那一项
`(326,576)`）会真的插一条 `---` 进去，`onChange` 照常触发。判据是**标签栏和状态栏上
那个「● 已修改」**（分别在 `(161,728)` 和状态栏左端）——它出现就说明改动进了文档。
⚠️ 想用打字的话：**先点两下**再用放大截图确认光标真在编辑器里，然后才 `xdotool type`。

#### ② 到点真的写盘 / 关着真的不写

```sh
stat -c '%y %s' /tmp/nota-fixture/words.md    # 记下 mtime 与大小
# 造一次改动 → 等 >N 秒 → 再看一次；对照实验：把「自动保存」拨回「关闭」再走一遍
```

⚠️ 缩短一次实验的等待：`settings.toml` 里 `autosave_seconds` 最短那档是 **30 秒**，
所以一轮正负对照要 ~90 秒。⚠️ 夹具**先备份**（`cp x.md /tmp/x-before.md`）。

#### ③ "成功那一下不弹提示条"＝连拍求帧间差

"某个东西没有出现"没法用一张截图证明，用连拍：

```sh
mkdir -p /tmp/burst && rm -f /tmp/burst/*.png
for i in $(seq -w 0 30); do
  podman exec -u 1000 -e DISPLAY=:96 tauri-dev import -window root /tmp/burst/$i.png
  sleep 1.5
done
```

然后把每帧和"最早的"和"最晚的"各比一次（`magick compare -metric AE a.png b.png null:`）。
**判读**：如果全程只有**两个**取值（本例是 **0** 与 **20.302**，那是光标闪烁），
说明画面只有两个状态；存盘那一刻那个状态切换（脏点消失）差 **613.9 px**。
**提示条一旦出现会是上万像素且多出一个状态**——没有第三个状态，就是没弹过。

#### ④ 查"某个 effect 是不是在空转"：读 `/proc/<pid>/stat` 的 jiffies

这条抓的是**没有画面的性能 BUG**（本例：一个 effect 每次列表刷新都重跑，把 CLI 那份
文件反复重新打开）。`ps` 的 `%cpu` 是**开机到现在的均值**，看不出来；要读瞬时增量：

```sh
PID=$(podman exec -u 1000 tauri-dev pgrep -x nota | head -1)
podman exec -u 1000 tauri-dev sh -c \
  'A=$(awk "{print \$14+\$15}" /proc/'$PID'/stat); sleep 6; \
   B=$(awk "{print \$14+\$15}" /proc/'$PID'/stat); echo $((B-A))"'
```

`100` 个 tick = 1 CPU 秒。实测同一个进程：**修好后 3**（≈0.5 %）／**把那一行依赖加回去
447**（≈74 % 单核）／**去掉 1**。⚠️ **改一行依赖就能做 A/B**——Vite 的 HMR 会当场
把改动推上去，不需要重启进程，所以"改前/改后"量的是**同一个进程**，排除了启动开销。

#### ⑤ 崩溃在现场留下的唯一东西是日志最后一行

无头实例整套窗口消失时，`import -window root` 拿到的是**纯黑**。这时先看进程还在不在
（`pgrep -x nota`），再看启动时那份重定向日志的**最后一行**——本例是 glibc 的
`malloc(): unaligned tcache chunk detected`（原生堆损坏，**不是 panic、不是 JS 异常**，
前端那些兜底一条都不会响）。⚠️ 别把它当成"窗口关掉了"：日志里没有 Rust panic
也没有 `Failed to` 之类的交代，那就不是应用层主动退的。

### 5.18 验菜单交互与「打开文件夹」（2026-09-25，BUG-17 / BUG-27）

#### ① 菜单项坐标怎么量（**别靠肉眼读数**）

菜单是浮层、位置跟着窗口走，而 `-crop` 之后**眼睛读出来的 y 值经常差二十几像素**——
本批第一轮就是照着肉眼值点的，点在了旁边那一行上，白白怀疑了一轮"划过去也开不了"。
两条能用的办法：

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

⚠️ **`import -window root` 出来的坐标就是屏幕坐标**（窗口左上角在哪，菜单就在哪个绝对
坐标上），不需要再换算。

#### ② BUG-17 的判据：**划过一帧、单击一帧，量两帧差**

```sh
xdotool mousemove 180 111 click 1          # 开「文件」菜单
sleep 1
xdotool mousemove 250 573                  # 划过带子菜单的那一项（导出）
sleep 0.6; import -window root /tmp/a.png  # 甲帧：划过
xdotool click 1
sleep 1.0; import -window root /tmp/b.png  # 乙帧：单击之后
magick compare -metric AE /tmp/a.png /tmp/b.png null:
```

实测：修前 **43068.9 px**（子菜单整块消失）；修后 **87.3 px**（只剩光标闪烁那一档，
见 §5.17 ④ 那张表）；再点第二下才关（**43319.2 px**）。
⚠️ **必须"划过之后停半秒再拍甲帧"**：`xdotool mousemove` 之后浏览器还没派发
`mouseenter` 时拍到的甲帧是"还没开"，那两帧差就变成别的东西了。

菜单栏那一份（划过另一栏再点它）用同一个套路，但判据换成**与「全关」基准帧的差**：
菜单开着时差 **61363 px**，第二下点击后回到基准（**365.9 px**）。

#### ③ 「这一步真的跑到了吗」——临时探针提示条

`打开主题文件夹` / `打开文件夹` 这类命令**成功时没有任何界面反应**（只有失败才弹
提示条），所以"点了一下、没有错误条"证明不了命令跑到了。本批用的办法是**把返回值
临时吐成一条提示条**：

```ts
// 改完记得改回来（本批两处都改回来了）
toast(`【临时探针】${await api.theme.openDir()}`, "success");
```

截图上就能读到 `【临时探针】/tmp/nota-xdg/config/nota/themes`——**既证明命令跑了，
也证明它算出来的目录是对的**（隔离 `XDG_*` 下正是那两条路径）。⚠️ Vite 的 HMR 当场
生效，不用重启进程；**探针必须在同一批里撤掉**，否则它会留在仓库里假装是个功能。

#### ④ 「打开文件夹」在容器里的结论只有一半

容器里有 `xdg-open`（`/usr/bin/xdg-open`）但**没有文件管理器**，所以"弹出了文件管理器
窗口"这一步在这里**验不了**。能验的是：ACL 不再拦（修前必弹 `opener.open_path not
allowed`）、命令返回的路径正确、应用不报错。⚠️ 真机上应当再点一次确认。

---

### 5.19 验窗口标题跟着文档走（2026-09-25，**已开窗点过**）

第 51 项的验法。**这一步不需要截图、也不需要挑窗口**——标题就在 `WM_NAME` 里：

```sh
# 把这一份容器里的 shell 当模板用（DISPLAY 换成本轮的显示号）
xdotool search --name 'Nota' | while read w; do
  n=$(xdotool getwindowname "$w" 2>/dev/null)
  [ -n "$n" ] && echo "$w  [$n]"
done
```

⚠️ 这会列出**所有**带 `Nota` 字样的窗口（一堆名字是 `nota` 的内部窗口），
主窗口那行**是哪个**看名字就知道（它的名字是完整标题）。别用
`xdotool search --name '^Nota$'` 去**定位**主窗口——理由与更强的几何判据在 §5.3。

四个状态都要看，缺一个就不算验过：

| 状态 | 怎么造 | 标题应当是 |
|---|---|---|
| 开着文档、没改动 | `nota /tmp/nota-fixture/words.md` | `字数样张 — Nota` |
| 开着文档、有改动 | 点进正文敲一个字（**别存**） | `字数样张 • — Nota` |
| 没开文档 | 在干净文档上按 `Ctrl+W` | `Nota` |
| 再打开 | `Ctrl+O` → 在应用内选择器的路径栏粘路径 → `Enter` → 选中文件 → `Open` | 回到第一行 |

⚠️ "敲一个字"那一步**记得 `Ctrl+Z` 撤销**，并核对夹具没被动过
（`md5sum /tmp/nota-fixture/words.md`，基线 `82cab6dea322f837f53b2145b10cdf67`）。
本批四个状态的字面读数依次是 `字数样张 • — Nota` / `字数样张 — Nota` / `Nota` /
`字数样张 — Nota`，`Ctrl+Z` 之后 `•` 当场消失。

⚠️ **`Ctrl+O` 现在打开的是应用内选择器**。路径写进顶部路径栏，按 `Enter`
进入目录；文件行上双击可直接打开。旧的 `Ctrl+L` 只适用于已经移除的 GTK 原生对话框。

⚠️ **主窗口的标题变了，别处依赖"标题恒为 Nota"的工装要跟着改**：本节的 §5.3 就是
一处（那一节按名挑窗口的写法本批改掉了）。

### 5.20 验大纲跳转 / 查找滚动 / 打字机，以及查找条的 key 泄漏（2026-09-25）

这里三件事共用一套动作，所以写在一节里：**滚没滚**（第 48 项 ＋ 查找）、
**打字机模式滚到正中**、以及 **BUG-33 那个"关掉的查找条不消失"**。
三者的判据都是**两帧像素**（`magick compare -metric AE`），因为它们的症状
全都是"屏幕上少了/多了点什么"，而这类毛病**看日志一个字都看不到**。

**夹具**：`/tmp/nota-fixture/ol.md`（`md5 53b8b0931c564baf799dadd262e09b9e`）。
形状是 `# 第一节` ＋ 12 段填充、`## 第一小节`、`## 第二小节`、`## 第二节`、
`## 第三节`（里面有 `丙1`…`丙8`，查找用得上）。跑完记得核对 md5 没变。

**开窗**：按 §5.1 那四步（隔离 `XDG_*` ＋ Xvfb `:96`）。本节的读数都在
1100×760、窗口左上角 `(151,92)` 的几何下量的：

| 要点的东西 | 绝对坐标 | 备注 |
|---|---|---|
| 菜单栏 | y ≈ **111** | 文件≈171 / 编辑≈244 / 段落≈308 / 格式≈354 / **视图≈401** / 主题≈451 / 插件≈503 / 帮助≈555 |
| 「视图」弹出层 | x ≈ **400** | 项 y：侧边栏≈149、大纲≈177、文件树≈203、~~文档列表≈232~~（**这一项 2026-09-28 已删**，下面每一条要再上移约 28px）、搜索≈259、插件栏≈296、**格式化工具栏≈324**、`view.slidev` 的下一项起≈353…（⚠️ **这串数录于 2026-09-25 之前**，那天删掉了中间的「Slidev 预览」一项，所以**"所见即所得"往下每一条都要再往上挪约 27px**——逐项点之前**先裁块核一遍**，别抄旧数） |
| 「插件」弹出层 | x ≈ **503** | 插件自己声明的菜单项（`__plugin:<插件>:<命令>`）。⚠️ 栏目本身在**没有任何插件菜单时不存在**（不画一栏空的）。`plugins/slidev/` 装好时是「开始 Slidev 预览」/「停止 Slidev 预览」两项。⚠️ 这一栏的坐标**没有录过**——要用就现量 |
| 大纲里的行 | x ≈ **198** | 第一节≈189、第一小节≈214、第二小节≈242、第二节≈270、第三节≈296 |
| 查找条的查询框 | x 687–995、y ≈ **141** | 条子横跨窗口正文区 |

⚠️ **「格式化工具栏」不是一条开关，是一个子菜单**（始终显示 / 鼠标悬停时显示 /
始终不显示）——点它只会展开下一层，**别拿它当"点一下就切换"用**（本批在这上面
白点过一轮）。

**① 大纲跳转（所见即所得）**：点一节，看正文有没有滚、滚到哪儿。

| 动作 | AE（`magick compare -metric AE 前 后 null:`） | 说明 |
|---|---|---|
| 点「第三节」（在最下面） | **46704.7** | 滚过去了 |
| 点「第一小节」 | **48348.1** | 同上 |
| 点「第一节」（已经在视野里） | 顶到顶部就算对 | ⚠️ **"没动"也是正确结果**，别拿它当失败 |

⚠️ **落点是"标题贴在视野顶部"**（和 VSCode / Typora 一致），不是"能看见就行"。
⚠️ **必须点两次才算验过**：这个 bug 原来的症状就是**第一下不滚、第二下才滚**
（根因见 `docs/04` §2.2a），所以只点一次会得到一个假的 ✅。
源码模式（「视图 → 源码模式」，y≈407）走一遍同样的动作，判据一样。

**② 查找的命中要滚进视野**：文档拉到最上面 → `Ctrl+H` → **点一下查询框**（见下面的
坑）→ 打 `丙7`。命中应当出现在**底边**附近并可见，AE ≈ **46015.5**。
⚠️ 记这个数的时候正文在文档顶部、命中在屏幕外，所以这一条真的在验"滚进来了"。

**③ 打字机模式滚到正中**（「视图 → 打字机模式」，y≈532）：同一个光标位置，
关着 vs 开着，AE ≈ **45538.3**。⚠️ 别指望它和"顶部对齐"那两档一样——它把光标
那一行摆到**容器正中**，是另一档手感。

**④ BUG-33：关掉的查找条会不会消失。** 这是本节最值得照着做的一条，因为
**它一次就能看出"泄漏"和"没泄漏"的区别**：

```sh
# 点进正文 → 然后 CTRL+H / ESC 各三次，每步拍一帧
for i in 1 2 3; do
  xdotool key ctrl+h; sleep 1; import -window root /tmp/shot/开$i.png
  xdotool key Escape; sleep 1; import -window root /tmp/shot/关$i.png
done
```

| 比哪两帧 | 修前 | 修后 |
|---|---|---|
| 第 1 次开 vs 最后一次开 | **137147**（摞了三条） | **0.009**（量化噪声，等于同一张画面） |
| 两次「关」之间 | — | **0**（干净） |
| 开 vs 关（**对照组**） | — | **91941.7** |

⚠️ **对照组不能省**：没有它，"两次开几乎一样"也可能是"这个判据根本看不见那条子"。
⚠️ 泄漏的**视觉特征**是：条子还在，但**没有焦点框**（焦点已经被 `关查找` 还给编辑区了）。
📌 本批修法：查找条的 key 加前缀（`find-<id>`），机理与"为什么当初没能复现"记在
`docs/04` §2.2a 末尾、BUG 本身在 `docs/07` §2 BUG-33。

⚠️ **本节撞到的四个环境坑，记下来省得下一个人再撞**：

1. **`F8` / `F9` 送不进应用**（专注模式 / 打字机模式）。`xdotool key F8` 在这个
   WebKitGTK ＋ Xvfb 组合下没有反应，而**菜单点得动**——所以这两项要验就用
   「视图」菜单里那两行（y≈503 / 532）。同理别用 `xdotool key` 去碰其它功能键，
   先拿菜单试一次。
2. **`Ctrl+H` 之后必须点一下查询框再打字**。焦点这会儿还在正文里，直接打就把
   字**打进文档了**（本批真弄脏过一次，`Ctrl+Z` 救回来的，之后核了夹具 md5）。
3. **`xdotool type` 打不了中文**（`Invalid multi-byte sequence encountered`）：
   要走 `xdotool key U4E19 7`（`丙7`）这种写法，或者用纯 ASCII 的查询词。
4. **别把 `kill` 和别的命令写在同一个 `bash -c` 里**：匹配 `debug/nota` 的
   `ps | grep` 会**命中调用者自己那条命令行**，结果是把自己的 shell 干掉
   （`exit 144`，本批踩了两次）。要杀实例就单发一条，并且用
   `ps -eo pid,cmd | grep "[t]arget/debug/not[a]"` 这种带方括号的写法。

📌 本批把上面那串动作收成了一个 `/tmp/nota-gui.sh`（`start` / `stop` / `click` /
`key` / `shot` 五个子命令，**放在 `/tmp`，不进仓库**）——它只是把本节这些命令
包了一层，别把它当成项目的一部分。

### 5.21 验编辑手感那五件（2026-09-26，**已开窗点过**）

标题回车成块 / 表格输入 / Mermaid 图表 / 三套新主题 / 分割线全行。
五件的判据都是**截图里看得见的东西**（标题变大了没、表格出没出、图是不是
自然尺寸、三套主题长得一不一样、横线有多长），所以这一节记的是**动作与读数**。

**开窗**：按 §5.1 那四步。本节读数在 **1100×760、窗口左上角 `(150,70)`** 的几何下量：

| 要点的东西 | 绝对坐标 |
|---|---|
| 菜单栏（y ≈ **91**） | 文件≈182 / 编辑≈238 / 段落≈294 / 格式≈350 / **视图≈370** / **主题≈423** / 插件≈475 / 帮助≈522 |
| 「主题」弹出层里的项 | 无主题≈130 / **极简≈164** / **Adwaita≈192** / **LaTeX≈220** / 打开主题文件夹…≈248 |
| 正文第一行 | x ≈ 250 起 |

⚠️ **上面这串数与 §5.20 那张表对不上**（那边记的是「视图≈401 / 主题≈451」），
**这不是笔误**：两次的窗口位置、字号档都可能不同，而这几个栏目**没有固定的
屏幕坐标**。**用之前先裁一条 `1080x30+0+80` 看一眼栏目落在哪儿**，别抄。
⭐ **点「主题」的正确姿势是两步**：先点 (423,91) 把菜单**开出来**，再点条目——
一次性直接点条目会落进正文（本节在这上面白点过一轮，因为上一条脚本的点击
已经把菜单关掉了）。

**① 标题回车成块**（`editor/heading-on-enter.ts`）——四帧：

| 步骤 | 屏幕上应当看到 |
|---|---|
| 打 `# Hello` | **还是普通段落**，`#` 与一个空格画在左侧装订线里、正文**加粗** |
| 再按回车 | 变成 **h1**（大字），装订线里那个灰 `#` 还在 |
| 同一刻 | 下面**多出一个空段落**，光标在那儿 |
| 在 h1 行首按退格 | 退回**普通段落**（⚠️ 这一条是上游给的，见 `docs/07` §1 那一行） |

**② 表格输入**（`table-input.ts`）：`| name | qty |` ＋ 回车，再 `| --- | --- |` ＋ 回车
→ 真表格（表头 `name`/`qty`、下面一空行、光标在第一格）。

**③ 分割线**（`---` ＋ 回车）：横线**从正文左沿拉到右沿**。判据是**长度**——
用 `magick 图.png -crop 1x1+198+<y> -format "%[fx:mean]" info:` 这类采样，
或者直接量那一条的起止像素（本节量到 **198 → 1195**，改之前只有左边一小截）。

**④ Mermaid**：打 ` ```mermaid ` ＋ 回车，然后**逐行**打
`graph TD` / `A[Start] --> B[End]`。
⚠️ **别用 `xdotool type --file`**：它在 textarea 里**把换行吞掉**，
`graph TD\nA[Start] --> B[End]` 会变成一行，mermaid 报
`Expecting 'NEWLINE', got 'NODE_STRING'`——**这条报错本身反而把错误卡验了**
（错误卡上有人话 ＋ mermaid 原文）。正确姿势是
`xdotool type 'graph TD'` ＋ `xdotool key Return` ＋ `xdotool type 'A[Start] --> B[End]'`，
每行一条命令。
⚠️ 另外 `A --> B` 里有 `>`，**写进 `bash -c` 会被当成重定向**（报
`bash: line N: B: No such file or directory`）——**把脚本写到宿主的 `/tmp` 再
`podman exec … bash /tmp/xxx.sh` 跑**，别跟引号较劲。§5.11 已经有一条同源的坑。

**⑤ 三套主题**：菜单里是 **无主题 / 极简 / Adwaita / LaTeX / 打开主题文件夹…**。
逐套点，每套选中后应当弹一条「文档主题已换成「X」」，而且三套**肉眼可辨**：
极简＝白纸＋衬线＋方角、Adwaita＝无衬线＋蓝色引用竖条＋圆角、LaTeX＝标题居中。

⚠️ **本节四个新踩的环境坑**：

1. **改完前端代码不要指望 HMR。** 本节改了 `editor/diagram-view.ts` 之后，
   重新 `import` 拿到的仍是**旧行为**，`Ctrl+R` 也刷不动 WebView。
   **唯一可靠的做法是杀掉实例、按原命令重启二进制**
   （重启后落在欢迎页 → `Ctrl+N` 新建文档 → 再走一遍流程）。
2. **`import -window root` 抓不到光标本身。** 想验"光标是不是在闪"时，
   连拍若干帧再比邻近两帧的像素（本节探到第 4→5 帧的 `mean` 从 `0.954232`
   变到 `0.961281`，约 12 个全黑像素的差，与"画了一条光标"相符）。
   ⚠️ **这是启发式、不是证明**——无 WM 的 Xvfb 里没有光标绘制这回事，
   别把这类读数写成"验过了"。
3. **窗口要按几何挑，别按名字。** `xdotool search --name` 会返回一堆窗口
   （§5.3），挑 **宽高 ≥ 560×400** 的那个；本节那次的 id 是 `2097156`。
4. **`convert` 会打弃用告警**（`use "magick"`）。功能正常，只是噪音，
   别把它当成出错。

📌 **本节用到的脚本也放在 `/tmp`，不进仓库**（与 §5.20 末尾那条同一条规矩）。

### 5.22 验"行内原子后面那颗空格"存成了什么（2026-09-26，**开窗读过字节**）

**要验的是什么**：行内公式（`$x$`）后面紧跟一个空格，**存盘写出去的必须是普通空格
（`0x20`）**，不是 WebKit 塞进去的 **U+00A0**。做法与边界见 `docs/05` §4.11 ②。

**为什么单列一节**：这一条**没法靠单元测试判**——它要真 WebKit ＋ 真打字。
`tests/atom-space.test.ts` 那 19 条测的是判据本身，**它全绿的时候这个功能可能一次都没生效**
（第二版挂 `$remark` 插件就是这样：测试全绿、`tsc` 干净、开窗不报错，**转换器根本没被调用**）。
唯一判据是**读落盘的那几个字节**。

**开窗**：按 §5.1 那四步，⚠️ **那两行环境变量一个都不能省**（`:98`、隔离三个 XDG）：

```sh
DISPLAY=:98 GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 XDG_CONFIG_HOME=/tmp/nota-ax/config XDG_DATA_HOME=/tmp/nota-ax/data GTK_IM_MODULE=gtk-im-context-simple   nohup ./target/debug/nota /tmp/nota-ax/t4.md > /tmp/nota-ax/log.txt 2>&1 &
```

⚠️ **省掉 `GDK_BACKEND=x11` / `WEBKIT_DISABLE_COMPOSITING_MODE=1` 的后果是"没有窗口"**：
进程活着、`WebKitWebProcess` 也在、日志一句错都不报，**就是没有 X 窗口**（`xdotool search` 只找到 root）。
本次在这上面白等了 1 分多钟才回头照抄 §5.1——**这一节的命令直接抄，别自己简化**。

**动作**（`xdotool`，挑 ≥560×400 的那个窗口）：

```text
点进正文 → Ctrl+A → Delete
打 `A` → 打 `$bb$` → 敲**空格** → 打 `BCD`（⚠️ 紧跟着再敲字，是"空格会不会丢"的那一步）
Esc → Ctrl+S
```

**判据（`od -c` / `hexdump -C` 读宿主上那份文件）**：

```text
A   $   b   b   $       B   C   D  \n     ← 对：`$` 与 `B` 之间是 0x20
A   $   b   b   $ 302 240   B   C   D  \n  ← 错：`302 240` 就是 U+00A0（C2 A0）
```

⚠️⚠️ **必须同时做一次"摘掉那个包装"的对照**，否则分不清"是包装生效了"还是
"这次 WebKit 没插 NBSP"。摘法：把 `create.ts` 里 `原子后的空格(...)` 那一层去掉
（`text: 不转义行首井号(prev.handlers?.text)`），重启实例，**跑同一条动作**。
2026-09-26 这一对读数是：

```text
装着包装：  A$bb$ BCD        （0x20）
摘掉包装：  A$bb$\302\240BCD  （C2 A0）
```

**顺带读到的一条**：硬换行（`Shift+回车`）后面**WebKit 不插 NBSP**——打
`X$cc$` ＋ `Shift+回车` ＋ `Y`，落盘是 `X$cc$\` ＋ 换行 ＋ `Y`，一个 `302 240` 都没有。
所以"行内原子"那张表里的 `break` 那一条**至今没有实测触发过**（它按上游 `toMarkdown`
的名字写对了，属于防守；真要验它，得先造出一份"硬换行后面真有一颗 NBSP"的文件）。

📌 本节脚本放在 `/tmp`（`nota-ax-setup.sh` / `nota-ax-drive.sh`），不进仓库（与 §5.20 / §5.21 同一条规矩）。

### 5.23 验 front matter 存盘（2026-09-26，**开窗读过落盘字节**）

**验的是哪一件**：BUG-39 的修法到底成没成——**打开一份带 YAML front matter 的文件、什么都不改、直接
存盘，开头那一段是否逐字节还在**。这条只能开窗读字节，因为缺陷本身就是"存盘那一刻才发生"的。

**夹具**（放在宿主上，容器与宿主共享 `/home/lqy`）：

```text
/home/lqy/nota-slidev-探/with-theme.md      ← `---\ntheme: seriph\n---\n\n# 写了主题的一份\n\n正文一页\n`
存盘前 md5：09ca065a66f754dc264f6159c355e518
```

⚠️ 夹具**故意带三样东西**：① `theme:`（Slidev 插件要读的那一行）；② 围栏后面**一个空行**
（正文开头那个空行会不会被规范化掉，是第 56 项同族的老账）；③ 中文标题（确认正文照旧渲染）。

**怎么起**（无头 `:98`，**隔离 `XDG_CONFIG_HOME` / `XDG_DATA_HOME`**，不碰用户真实配置）：

```bash
cd src-tauri && DISPLAY=:98 GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  XDG_CONFIG_HOME=/tmp/nota-ax/config XDG_DATA_HOME=/tmp/nota-ax/data \
  GTK_IM_MODULE=gtk-im-context-simple \
  nohup ./target/debug/nota /home/lqy/nota-slidev-探/with-theme.md > /tmp/nota-sl-s2.log 2>&1 &
```

⚠️ **驱动与截图一律走容器**（宿主上没有 `xdotool` / `import`）：

```bash
podman exec -u 1000 -e DISPLAY=:98 tauri-dev bash -lc 'xdotool key --clearmodifiers ctrl+s; import -window <id> /tmp/x.png'
```

**动作与判据**（`md5sum` 读宿主上那份文件；⚠️ 每次 `Ctrl+S` 之后都读一次）：

```text
打开夹具        → 正文顶上画出那条 front matter 说明条，`# 写了主题的一份` 渲染成一级标题
Ctrl+S          → md5 09ca065a66f754dc264f6159c355e518   ← 与存盘前**一字不差**
Ctrl+/ 源码模式 → Ctrl+S → md5 同上
Alt+1 回所见即所得 → Ctrl+S → md5 同上                    ← 三次全同，**连围栏后那个空行都在**
Alt+2 分屏      → 左侧源码看得见 front matter，右侧只读预览**不显示**它
```

⚠️ **改之前**同样是这条动作，结果是 `---` ＋ 空行 ＋ **`## theme: seriph`**（收尾围栏被吃、那一行落成
setext 标题）——`od -c` 一读就看见。**"改之前"这一栏没有单独重跑**：它是追根因时撞出来的读数，
BUG-39 那一行记着。

**顺带做的第二件事（用户的原始报障）**：插件栏 → `Slidev` 页签。判据是那面板上的一行字：

```text
改之前： 这份文档没写主题，Slidev 要的默认主题 `@slidev/theme-default` 没装。
改之后： 已检测到 Slidev 53.0.0，可以打开预览。
        命令  npx @slidev/cli     版本 53.0.0     项目根 /home/lqy/nota-slidev-探
        主题包  找到了 `@slidev/theme-seriph`
```

⚠️ **这一行顺带推翻了一句旧话**：`docs/07` §1 那张表里原来写着「`ready` 那一格仍然没在界面上见过」
——`ready` 的**画面**这次见到了（面板给的是「开始预览」＋ 一张事实表，**没有** `missing` 那两颗按钮）。
⚠️ **但它只说明"探测"通过**：点「开始预览」才真去起 `npx @slidev/cli`（第一次要下几百 MB），
**那一步没做**——"真 Slidev 一次都没跑通过"这条欠账原封不动。

**顺带读到的一笔小账**（**决定不改**）：状态栏的字数把 front matter 也算进去（显示 `15 词 39 字符 8 行`）。
口径在 `ui/outline.ts`（见 `docs/05` §8.2），几行元数据多算几个字，不动。

📌 本节脚本放在 `/tmp`（`nota-sl-launch.sh` / `nota-sl-drive.sh`），**不进仓库**（与 §5.20 / §5.21 / §5.22 同一条规矩）。
⚠️ 那两份脚本是在**宿主**上跑 `.target/debug/nota` 的（宿主能跑容器里编出来的二进制、X socket 共享），
但**里面调 `xdotool` / `import` 的那几行必须走 `podman exec`**——宿主没这两个命令，直接跑会看到
`xdotool: 未找到命令`，而**应用本身照样起来了**（这是个会让人误判"没验成"的坑）。

### 5.24 验 git 那一批的九格画面（2026-09-26，**已开窗点过**）

验的是用户点名的三件事——**界面能 `git init`、界面能设 Git 身份、提交树**——加上
它们带出来的整条链。**九格全部亲眼过了一遍**，而且每一格都用**落盘的东西**判对错，
不看界面上写了什么。

**夹具**（两份，各管一半）：

| 路径 | 是什么 | 用来验 |
|---|---|---|
| `/tmp/nota-git-裸/新文档.md` | **不是** git 仓库的空目录 | 非仓库那一屏、`git init`、`填身份…`、第一次提交 |
| `/home/lqy/nota-git-树/a.md` | 6 颗提交含**一次 `--no-ff` 合并**、工作区有一处未提交改动、**没配身份** | 提交树的合并连接线、点图线看 diff、选两颗比区间 |

**跑法**（整行照抄，别手拼——`GDK_BACKEND` 漏了会静默开到用户真实桌面上，见 §5.1）：

```sh
podman exec -u 1000 -d -w "$PWD/src-tauri" \
  -e DISPLAY=:98 -e GDK_BACKEND=x11 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 -e LANG=zh_CN.UTF-8 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none -e QT_IM_MODULE=none \
  -e XDG_CONFIG_HOME=/tmp/nota-目检-配置 -e XDG_DATA_HOME=/tmp/nota-目检-数据 \
  tauri-dev bash -lc './target/debug/nota "/tmp/nota-git-裸/新文档.md" > /tmp/nota-gui.log 2>&1'
```

⚠️⚠️ **`XDG_CONFIG_HOME` / `XDG_DATA_HOME` 那一行是必需的，不是讲究**。
漏掉它，应用读的就是 `/home/lqy/.config/nota/settings.toml`——**那是用户的真配置**
（`~/.config/nota/plugin-settings/nota.ai.toml` 里还有明文 API 密钥）。
2026-09-26 我漏过一次：**这次没造成写入**（那份文件的 mtime 停在 14:31，我启动在 17:00 之后；
`~/.local/share/nota` 下所有时间戳也都 ≤ 13:49），但那是**运气**——判据是
`stat -c %y` 对上没对上，**不是"看着没事"**。顺手把 stdout 落进文件
（`> /tmp/nota-gui.log 2>&1`），不然 JS / 宿主的报错全丢。

**九格**（每一格的判据都是"落盘的字节"，不是画面）：

| # | 动作 | 判据 |
|---|---|---|
| 1 | 打开非仓库目录里的文档 | 面板给「这里不是 git 仓库」＋「初始化仓库」「再试一次」两颗 |
| 2 | 点「初始化仓库」 | `ls -a` 里有 `.git`、`rev-parse --is-inside-work-tree` 是 `true`、分支 `master` |
| 3 | 点「填身份…」 | 弹出的是**两个字段**的框：`Git 身份`／占位符 `名字，比如：张三`，`邮箱`／占位符 `you@example.com`，提示行 `git 拿它给每次提交署名` |
| 4 | 填 `Zhang San` / `zhang@example.com` 后点「确定」 | `.git/config` 里长出 `[user] name = Zhang San` / `email = zhang@example.com`；⚠️ `git config --global user.name` **是空的**（只写仓库本地，没碰 `~/.gitconfig`）；面板上那条身份警告消失＋底部 toast「Git 身份已记在这个仓库里」 |
| 5 | 点「提交…」填 `First note` 后点「确定」 | `git log --format='%h\|%an\|%ae\|%s'` → `561c341\|Zhang San\|zhang@example.com\|First note`（**署名用的就是第 4 格刚写进去的那份**） |
| 6 | 点「提交树」 | 树上 6 颗提交 ＋ 2 条纯连接线行（`\`、`/`）；**与宿主那条命令的输出逐字一致**（下一段） |
| 7 | 点某一行的**图线**那颗键 | 摊出「第一次提交 561c341（全部内容都算新加的）」＋整份 `git show` 的 diff ＋「清空选择」 |
| 8 | 点两行**右边的字** | 两行都高亮、多出一行「已选：1583864、32b98f1」、多出「32b98f1 → 1583864 之间」一段；⚠️ 我故意**先点新的后点旧的**，它自己摆正成了"旧 → 新"（`set_compared` 里那次 `merge-base --is-ancestor`） |
| 9 | 点「在编辑区看」＋「清空选择」 | 编辑区那一份摊的**与右栏逐字相同**（两处共用 `compared_blocks`）；点「清空选择」之后回到工作区那一份差异 |

⚠️ **第 6 格差点被我判成"图线配错了"**：我手跑的是
`git log --oneline --graph --all`，那与宿主**不是同一条命令**——宿主跑的是
`log --graph --date-order --no-color -n <n> <格式串>`（`src-tauri/src/lua/api/git.rs`）。
`--date-order` 会**换掉行的顺序**（我这次 d9d8ce9 和支线那两颗的先后就反了）。
比对的正确做法是**照抄宿主那一行**：

```sh
git -C /home/lqy/nota-git-树 log --graph --date-order --no-color -n 60 \
    --format="%x1f%h%x1f%p%x1f%d%x1f%s"
```

逐字对上之后：**图的形状、`* |` / `| *` 与提交的配对、连接线行，全都正确**。
⚠️ **教训**：验"渲染对不对"时，**参照物必须与代码里那条命令同一个**，
否则你会花半天在一个不存在的 bug 上（我为此在提交树上白试了四轮坐标）。

📌 **本节脚本不进仓库**（与 §5.20–5.23 同一条规矩）。夹具也不进仓库，
但它们**比脚本值钱**：`/home/lqy/nota-git-树` 是"带合并的提交树"唯一的现成样本，
下次要验树别再自己现搭。

**这一轮读到的两处漏字**（**没改**，记在 `docs/07` 的欠账里）：

1. 还没第一次提交时，分支标题显示的是 git 自己那句 **`No commits yet on master`**
   ——中文界面里的一句英文。根因：`解析状态`（`lua/api/git.rs`）把
   `git status --porcelain=v1 -b` 那行 `##` 后面的东西**整段原样**当分支名用了。
   ⚠️ 这句**不是**本地化问题（实测 `LANG=zh_CN.UTF-8` 下 git 也照印英文），
   而是"**把一句给人看的话当数据**"——它随 git 版本会变。
   结构化的判据是现成的：`git symbolic-ref --short HEAD`（还没提交也答得出 `master`）
   与 `git rev-parse --verify -q HEAD`（退出码 1 = 还没有提交）。
2. 树上那一行里带 git 原始装饰 `HEAD -> master`（同一个根因：`%d` 的原文）。

两处都是"英语漏进中文界面"，**与 BUG-38 同一族，但 i18n 那一步收不了它们**：
2026-09-26 界面铺满文案表之后这两句仍在，因为它俩压根不是"缺一条译文"，
而是**把 git 的输出当数据**——把 `No commits yet on master` 抄进文案表也没用，
git 一升级那句就变。⚠️ 处置登记在 `docs/07` §3 末尾，属于插件那条线的活。

### 5.25 验标题徽标与「从磁盘重新加载」（2026-09-26，**已开窗点过、量过像素、读过落盘字节**）

验的是两件：① 用户要的**标题装订线里那颗 `H1`…`H6` 徽标**（原话「标题输入后，前面的半透明 “#”
改成 H 几的这样的小图标吧」）；② BUG-40（重载之后凭空「已修改」）的修法成没成。

**起实例：`/tmp/nota-97-启动.sh`**（**不进仓库**，与 §5.20~5.24 同一条规矩）。它是一条
`podman exec … tauri-dev bash -lc 'cd <仓库> && ./src-tauri/target/debug/nota <文档>'`，
隔离 `XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_CACHE_HOME` 三个变量全传（§5.24 那条规矩的下一档）。

⚠️⚠️ **这一节要记的头等大事是"窗口根本不出现"那个坑**，本轮为它花了最久：

```text
症状   进程活着、WebKit 子进程在、`xdotool search --name "."` 只回一个根窗口
       ——没有任何 nota 窗口。日志（/tmp/nota-97.log）里一行错都没有。
判据   容器里 `XDG_RUNTIME_DIR=/run/user/1000` 是**宿主的**，里面**有** `wayland-0`。
       于是 GTK 走 Wayland、把窗口开到**用户真实的桌面会话**上去了。
修法   起实例时必须同时给 `GDK_BACKEND=x11` 与 `WAYLAND_DISPLAY=<一个不存在的名字>`
       （脚本里用的是 `nota-disable`）。只给 `DISPLAY` 不够。
```

⚠️ **这条不只是"看不到窗口"**：不挡的话窗口会出现在用户自己的屏幕上——本仓有多个会话在写、
用户也可能正在用机器，那是**往别人的桌面丢窗口**。起无头实例一律照上面的三件套给全。

📌 **另一条环境坑（本脚本第一版起不来）**：脚本里**别用中文变量名**。容器里跑它的那个 shell
把 `文档=/tmp/…` 这一行当成**要执行的命令**，报「没有那个文件或目录」——现象看着像路径写错，
其实是变量名不合法。项目代码标识符使用英文，新增或重写的注释使用简洁英语；
**shell 脚本的变量名和函数名老老实实用 ASCII**。

**① 标题徽标**（夹具 `/tmp/nota-目检-夹具/en.md`：`# H-one` / `## H-two` / `### H-three` 三级
阶梯 ＋ 一张两列表）——点进正文，光标停在哪一级就画哪一级：

```text
点第一行（H-one）   → 装订线里一颗 `H1`   （截图 01b-H1放大.png）
Down ×1（H-two）    → 一颗 `H2`，`H1` 那颗当场消失（截图 02-Down一次.png）
Down ×1（H-three）  → 一颗 `H3`          （截图 03-H3.png）
```

⚠️ **判据是像素，不是"看着像"**。三帧各裁同一块装订线（`46×40+155+<y>`）之后
`magick -fuzz 3% -trim -format "%wx%h"`：

```text
shot0（H1）→ 19x15+27+9
shot1（H2）→ 19x15+27+7
shot2（H3）→ 19x15+27+4
```

**三档外接盒一模一样 `19×15`**——这正是"标记不跟着块字号跳"那条硬要求（`marks.css` 里
`font-size: calc(var(--ui-font-size) * 0.85)` 那一大段注释）的判据；只裁文字那 12×10 三帧也全同。
⚠️ **反证不能省**（§BUG-21 那条教训）：`shot1` 里光标在 `H-two` 上，**同一块位置**（H-one 那一行）
`-fuzz 3% -trim` 只剩 **1×1**、颜色标准差 **0**——证明"光标一走标记就没了"这件事**真的**发生了，
而不是那块位置压根没被拍到。

**② 重载（BUG-40）**——夹具 `/tmp/nota-目检-夹具/tbl.md`：

```text
夹具正文        | a | b |  /  |---|---|  /  | 1 | 2 |         md5 a5361180a6b1c278ae4150855b2851fb
点进正文 → File → Reload from Disk
重载之后        状态栏干净：`WYSIWYG 6 words 31 characters 5 lines`，**没有 Modified**
                （截图 12-重载后状态栏.png；对照组是重载之前的 10-重载前状态栏.png，同样干净）
                此刻磁盘**仍是一字不差**的 a5361180… —— 重载不写盘
再按 Ctrl+S    → md5 8ebf20a61b5fcb94dd23ea118c3635eb
                `od -c`：`|---|---|` 变成 `| - | - |`，**末尾多一个换行**
```

⚠️ **最后那一步是故意做的，别读成"重载把文件改了"**：它证明的是两件事——① **规范化真的存在**
（所以 `settle` 那条分支确实被走到了，不是"碰巧没差别"这条假绿）；② **"打开再存、字节变了"
是存量行为**（第 56 项那一族，表格列宽按内容重算 ＋ 尾空行），**与重载无关**。

⚠️ **本轮没验到的一格**（BUG-40 修法②）：那个"去抖窗口里判脏读到旧值"是**按代码推的**，
手工复现不出来——从聚焦正文到把 `File` 菜单点开，墙钟早过了 300 ms 去抖。要真验它得在一帧之内
完成"打字 ＋ 触发重载"，那是**改工装**的活，不是改应用的。

📌 **两条与上文验法不同的地方，记一笔免得后人按老脚本找**：本节全部动作都在**容器里**跑
（`/tmp/nota-97-启动.sh` 起实例、另一条 `podman exec` 送 `xdotool` 与 `import`，
截图再 `podman cp` 出来），不是 §5.23 那种"宿主直接跑二进制"的写法——两种都行，别混着抄。
⚠️ 宿主上**没有** `xdotool` / `import`（`xdotool: 未找到命令`），所以驱动那半必须走 `podman exec`。
⚠️ **这一轮还踩到一次旧坑**：新起的实例一度读了用户**真实**的 `~/.config/nota/settings.toml`
（症状是界面变英文 ＋ 分屏模式），因为前一次启动漏了隔离变量。**起 GUI 一律带隔离 `XDG_*`。**
⚠️ 同轮另记一条纪律事故：一次清理用了宽泛的 `pkill -f`，**把自己的 shell 杀了**（exit 144）——
容器与宿主共享 PID 命名空间，**只按明确 PID 杀**。

### 5.26 给每一档界面风格出一张截图（2026-09-26，**已开窗抓过 16 张**）

用户要求「每一个主题给我一个截图」。做法是**每档风格起一次实例、抓一张**——
不是为了好看，是"**风格是拿 CSS 变量乘出来的**"这件事只有把七档并排看才发现得了几处不对。

**驱动脚本：`/tmp/nota-主题截图.sh`**（同样**不进仓库**）。要点：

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

四条硬要求，每一条都对应一次真实教训：

| 要求 | 为什么 |
|---|---|
| **`XDG_CONFIG_HOME` / `XDG_DATA_HOME` 必须隔离** | 容器把 `/home/lqy` 直接挂进去，不隔离就是在**改用户真实的 `settings.toml`**（§5.25 尾段那次事故同一个坑） |
| **只按 pidfile 里的号杀** | 共用 PID 命名空间；`pkill -x nota` 会把**别的会话**开的实例一起杀掉。让 `sh -c 'echo $$ > pidfile; exec nota'` 记下号，下一轮照号收 |
| **`toolbar = "always"`** | 默认是 `never`（工具栏平时不显示），不出图就看不出按钮那一族（`--btn-*`）长什么样 |
| **全程不放声音、不发任何按键** | 只开窗与抓图；用户家里有人在睡觉 |

⚠️ **窗口位置不能照抄**：`1400x900` 的屏上量到 `(150,70)`，屏更大时窗口跟着居中挪（§5.1）。
换屏尺寸就先用 `xdotool getwindowgeometry` 量一次再裁。

⚠️ **`import` 抓的是整张 root**：所以**一个屏只跑一个实例**（本轮用 `:96`，把 `:97`/`:98`/`:99` 留给别的会话）。

⚠️⚠️ **这一节真正的价值是"它抓出了一个 CSS 语法错"**：第一次抓图时画面里是
vite 的报错叠层（`theme.css:31:9: Unknown word`）——`theme.css` 拆四份时在文件头的
注释中间夹了一个 `*/`，第 31 行之后的注释没有起始符，**整份入口文件不生效**。
`doc-sync-check.sh` 全绿（它数行数、查登记，**不解析 CSS**），所以**"CSS 拆完要真的开一次窗"**
是本轮买来的规矩。事后补了一道机器判据：把 `src/styles/**/*.css` 全过一遍 postcss 解析。

### 5.27 验「主题色」（2026-09-26，**已开窗、量过像素、读过合成的颜色**）

「主题色」那条轴（`appearance.accent`，见 `docs/03` §5.2b）**代码里能测的部分很少**：
`tests/accent.test.ts` 盖的是纯逻辑（认不认得出、前景色给哪个），它**测不了**
`applyTheme` 有没有真把变量写上去、也测不了设置页有没有接上。**那两件事只有开窗看。**
判据不是"看着像"，是**量像素**。

**驱动脚本：`/tmp/nota-主题色截图.sh`**（不进仓库；同 §5.26 的四条硬要求——隔离 XDG、
只按 pidfile 杀、不放声音、一个屏一个实例）。配置基线是**跟着风格那一版**改的：
把 `accent = "…"` 插到 `[appearance]` 表里（下面那条坑就是踩出来的）。

#### 三个判据点，逐个说清看什么

| # | 看哪儿 | 怎么算"对" |
|---|---|---|
| ① | **菜单栏底下的工具栏**里那个按下去的按钮（`.format-btn[data-on="true"]`） | 它的 `background` / `border` 是 `var(--accent)`、`color` 是 `var(--accent-fg)`（`bars.css:63-64`）——**一个控件同时验两个变量**，是这个特性最省事的判据点 |
| ② | 状态栏左边那颗「严格」标记（`.status-strict`，`color: var(--accent)`） | 只有 `strict_markdown = true` 时才画。它验的是"强调色真的流到了别处"，不是孤例 |
| ③ | 设置对话框「外观」页那一格 | 取色框里是不是那个色；「跟随风格」按钮在 `accent === ""` 时是不是**灰的**；认不出的值时旁边有没有**红字** |

#### 像素怎么量（这一步是决定性的，别省）

```sh
# ① 同一个文档、同一档风格，只改 accent 两个值，抓两张
compare -metric AE 跟随风格.png 蓝.png null: 2>&1   # → 0
```

**`accent = ""` 与 `accent = "#3584e4"` 抓出来的两张图，像素差是 `0`。** 这就是
"跟随风格"的定义：把内联值摘掉之后，露出来的**正好**是该风格自带的那个出厂色，
不是"另一个碰巧接近的颜色"。换个方式说——**这一条同时验了 `removeProperty`
那半条路**（只写不摘的话这里必然不为 0）。

再换一个**差得远**的颜色（黄 `#ffd400`）抓一张，然后数色：

```sh
convert 黄.png -format %c histogram:info: | grep -i 'ffd400'   # → 601 像素
convert 黄.png -format %c histogram:info: | grep -i '3584e4'   # → 0
convert 跟随风格.png -format %c histogram:info: | grep -i '3584e4'  # → 581 像素
```

**`#3584e4` 一个不剩、`#ffd400` 出现 601 处**——强调色是**覆盖**不是**叠加**。

#### 前景色（`--accent-fg`）怎么验——量图标的描边

按钮上那颗图标是**描边图形**，颜色是 `currentColor`，所以它的采样值就是
`--accent-fg` 和底下填充色**混过**的结果。读出来对比：

| 强调色 | 图标描边采样值 | 说明 |
|---|---|---|
| 蓝 `#3584e4` / 跟随风格 | `srgb(229,240,252)` | 白字底，往 `#ffffff` 混 |
| 黄 `#ffd400` | `srgb(46,43,22)` | 近黑底（`#10131a`），往黑混 |

**一个亮一个暗，说明白/近黑那条翻档真的发生了**，不是所有颜色都配同一种字色。

#### 三条踩出来的坑

| 坑 | 症状 | 处置 |
|---|---|---|
| ⚠️⚠️ **改了 Rust 设置结构体却只跑了 `cargo test`、没跑 `cargo build`** | **整个窗口一片空白**（一张纯色 `#FAFAFB`），控制台**一个字都不报**。根因：前端是新的（读 `settings.appearance.accent`）、二进制是旧的（不发这个键）→ `parseAccent(undefined)` → `undefined.trim()` TypeError → **React 根本没挂上**。`cargo test` 不会重建 app 二进制 | **加字段之后先 `cargo build`**（28 秒）。这条差点让我去怀疑刚写的 CSS、怀疑另一个会话的改动、怀疑 PostCSS，全查了一圈才想到。**判据要前置**：抓完图先数颜色数（正常一千多种，空白图只有一两种），别等着看图 |
| ⚠️ **`accent = "…"` 追加到 `settings.toml` 末尾** | 值落在 `[general]` 表里（TOML 里"末尾"属于**最后一个**表头），等于没设；第二次改成"贴着末尾再加一行"又造出**重复键**，整个文件解析失败 | 用 `awk` **先删掉任何已有的 `accent` 行、再插在 `dark_document_theme` 后面**（那行在 `[appearance]` 里）。⚠️ 判据是"起得来 + 取色框里是这个色"，不是"文件里有这行字" |
| ⚠️ **把警告写在 `SettingRow` 的 `help=` 里** | 目检时那句「（认不出「red」，按跟随风格处理）」**一个字都看不见**——`help` 渲染成 hover 提示，不悬停就没有 | 改成行内的 `<span className="stg-warn">`（`settings.css`）。**用户看得见的警告必须内联**，这条与 §5.9 那批经验同源 |

#### ★ 顺带验掉的：内联强调色**打不打得过"用户导入的风格"**

这一条是**同批真跑过**的（`docs/08` §A 那条"导入的样式只管形状、颜色交给轴"的契约
不能只写在文档里）：造一份导入档 `~/.config/nota/themes/ui/zz-check.css`
（品红 `--accent: #c2185b` ＋ 大圆角 `--radius: 16px`），把 `ui_style` 指到 `zz-check`，
再分两次跑：

| `accent` 的值 | 画面里 `#C2185B` | `#FFD400` | `#FFF5FB`（导入档的 `--bg`） | 结论 |
|---|---|---|---|---|
| `"red"`（**认不出**） | **397 px** | 0 | 3629 px | 认不出 ⇒ 当"跟随风格" ⇒ 露出**导入档自带**的那个强调色；内置 adwaita 的 `#3584E4` **一处都没有**（0 px），说明整档风格确实换掉了 |
| `"#ffd400"` | **0** | **421 px** | 3629 px | 内联**打得过导入档**；而底色那 3629 px 一个没动 ⇒ **覆盖的只有强调色** |

⚠️ 两行合起来才是完整的判据：**第一行证"导入档生效了"**（否则 `#C2185B` 与 `#FFF5FB`
一个都不该出现），**第二行证"内联赢"**（否则 `#FFD400` 不该出现）。⚠️ 只做第二行会
分不清"覆盖成功了"和"导入档压根没加载"。留存的两张图在 `~/nota-导入档-跟随风格.png`
与 `~/nota-导入档-覆盖.png`。

⚠️ **驱动脚本也是"只按 pidfile 杀"的那一套**（同 §5.26 四条硬要求）；
⚠️ 那个 `zz-check.css` 夹具是**临时的**，验完连同隔离配置一起删掉即可——
**别把它写进任何文档当路径**（写成路径的话，下一次照做的人会找不到）。

### 5.28 验「强制专注」与它结束后的总结（2026-09-26 **四个判定点全过**；2026-09-27 **补总结框五条**）

强制专注（第 66 项，见 `docs/07` §1）是**核心功能**不是插件（用户原话：「注意啊，这不是插件。这是核心功能」），
而它的全部内容都在**插件碰不到的地方**：抢焦点、置顶窗、出声。所以 `focus/` 那 23 条用例
（`docs/07` §2 的 BUG-41 就是这一批）盖住的只是**账本算法**——
"`always_on_top` 真兑现了吗""红屏真的压在别的程序上面吗""点了按钮窗真的没了"，**只有开窗知道**。

#### 配置基线：把三个时长压到几秒就能看见

拿**隔离配置**（`XDG_CONFIG_HOME=/tmp/nota-目检-配置`，同 §5.27 那四条硬要求）改 `[focus]`：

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

⚠️ `drain_per_minute` 是**唯一**能让这件事在半分钟内跑完的旋钮：出厂值 `1.0` 意味着
走神要**整整一分钟**才扣掉一分钟额度，而"走神 60 秒"在目检里既慢又不好确认。
⚠️ 这是**改配置**不是改代码，所以这条目检路径**不受默认值影响**。

#### 四个判定点，逐个说清看什么

| # | 看哪儿 | 怎么算"对" |
|---|---|---|
| ① | **首次说明弹窗**（`introduced = false` 时） | 菜单「视图 → 强制专注」之后弹出来，讲清要哪三样系统能力（抢焦点 / 置顶窗 / 出声）以及**不读键盘、不截屏、不外传**；两个按钮是 `Cancel` 与 `I Understand — Start`。⚠️ 这一屏是**代价告知**，不是装饰——用户要的功能就是"抢走你此刻的焦点" |
| ② | **状态栏那一格余额表**（`FocusMeter`） | 专注中在**涨**：`Focus ▓ 1:06` 这种读数，与 `gain_per_minute = 1.0` 对得上。⚠️ 它**只在 `running` 时渲染**，没在跑就该**整格不在**，不是显一个 `0:00` |
| ③ | **警报窗** | 切走 2 秒（宽限）之后再等，一个**整块红屏 ＋ 大白字 ＋ `I'm Back`** 的窗出现在最上面，标题是 `Back to writing`。⚠️ `xprop -id <win>` 里要有 **`_NET_WM_STATE_FULLSCREEN`**——这是"抢焦点"那条路真的走了系统接口的证据 |
| ④ | **点 `I'm Back`** | 红屏**一拍（≤1 秒）之内消失**，主窗回来，余额**从 0 重新攒**（`0:02`）。⚠️ **这一条是修完 BUG-41 才过的**：修之前按钮变成「这就回去…」就永远停在那儿 |

#### 抢焦点怎么造：另起一个 GTK 窗（2026-09-27 换的）

真桌面上用户自己切窗口就完了；无头屏上**没有别的程序可切**，得自己造一个。
⚠️ **原来这一节写的是"再起一个 Nota 实例"，2026-09-27 换成了一个 20 行的 GTK 窗**：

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

⚠️ **为什么不再"再起一个 Nota"**：那会撞上**单实例机制**
（`src-tauri/src/single_instance.rs`，socket 落在 `data_dir()`）——第二份进程会
`std::process::exit(0)`，前台跑时表现为**"秒退、退出码 0"**，看着像崩溃；就算用
隔离 XDG 绕开，它也会把整套插件、文档、语言协商再拉一遍。**为了抢个焦点，代价大得
离谱**，一个 20 行的 GTK 窗干净得多。
⚠️ **`GDK_BACKEND=x11` 不能省**：这台机器上装了 Wayland，GTK 默认会去连
`WAYLAND_DISPLAY`，而我们跑在裸 Xvfb 上——不显式指 x11 的话窗**静默不出现**
（进程活着、`xdotool search` 找不到、日志里一个字都没有）。

⚠️⚠️ **反过来那一条，2026-09-30 真踩过：目检收工必须把自己起的实例退掉。**
留着它在跑，`nota.sock` 就还在听——**下次开窗的人（通常是用户本人）启动时会被
转交给那个看不见的实例，然后自己 `exit(0)`**，前台表现就是上面那句"秒退、退出码 0"。
用户看到的现象是**"现在开不了窗口"**，而"肇事者"在某个 Xvfb 上活得好好的、
日志里一个字都没有。查法：

```sh
pgrep -af 'target/debug/nota'        # 还有谁在跑
ss -lx | grep nota                   # 谁在听那个 socket
tr '\0' '\n' < /proc/<PID>/environ | grep -E '^(DISPLAY|GDK_BACKEND)='
```

⚠️ 最后那条是**分辨"谁起的"**：`DISPLAY=:93` 这种就是自己目检留下的，`DISPLAY=:0`
是用户本人那份——**后者一律不许碰**。退的时候按 pid：`kill <PID>`，
⚠️ **永远不要 `pkill -f`**（模式串会连自己的 shell 一起匹配上，退出码 144）。
socket 文件本身**不用手动删**：`抢占()` 在转交失败后直接 `remove_file` 再 `bind`，
残留一个文件是无害的。

#### ⚠️ 菜单很长，别按坐标点 —— 用键盘定位

⚠️ **本批实测踩到的**：「视图」菜单会长到**超出屏幕**（「强制专注」是**最后一项**，
打开菜单时它落在视口外、要滚动才看得见），于是"照着上一张截图的坐标点"会
**点在别的条目上**——而且**不会有任何报错**：菜单关掉、界面什么都没变。本批照坐标
点了**两次**才反应过来（第一次点空）。

```sh
xdotool mousemove <菜单栏那一项>; xdotool click 1   # 打开菜单
xdotool key End                                     # 跳到最后一项（= 强制专注）
xdotool key Return                                  # 触发
```

⚠️ 判据是**菜单里那一项左侧有没有 ✓**（它是 `checkable: true`）——它比"看屏幕上
多了什么"可靠得多，本批那两次点空全靠它才认出来。

#### ⚠️ 裸 Xvfb 上量不出来的那条（**如实记，留待真桌面**）

| 现象 | 为什么 | 谁去核 |
|---|---|---|
| `xprop` 里**只有 `_NET_WM_STATE_FULLSCREEN`，没有 `_NET_WM_STATE_ABOVE`** | ⑨ 置顶是**窗口管理器**的活儿，而裸 Xvfb **没有 WM**，`_NET_WM_STATE` 这些就没人替它兑现 | **用户在自己桌面上核**（代码里 `.always_on_top(true)` 是照 Tauri 的正常写法传的） |
| 窗出来是 **800×600 在 `0,0`**，不是全屏 | 同上：全屏也要 WM 配合（`1400x900` 的屏上它没铺满） | 同上。⚠️ 但**红屏确实盖在了主窗上面**，所以"看得见"这件事是验过的 |
| `xdotool getactivewindow` 直接失败：`windowmanager claims not to support _NET_ACTIVE_WINDOW` | 同上（没有 WM 就没有那套协议） | 不需要核——这是**目检工具**的限制，不是产品行为 |

#### 没验成的两条（别把它们写成"验过了"）

- ⚠️ **警报声音：零证据。** 测试期间用户要求不出声（家里有人睡），配置里 `sound = false`；
  且容器里**连 `aplay` / `canberra-gtk-play` 都没有**，兜底那条 `系统提示音()` 本来就是空的
  （日志里是 `GStreamer element autoaudiosink not found`）。所以"响不响、像不像警报"
  **这一段完全没验**——验过的只是"这几行代码在设置开着的时候会被调到"。
  ⚠️ **主路径是前端合成**（`nota:focus-beep` → `ui/useFocusAlarmSound.ts`），宿主那条只是兜底。
- ⚠️ **置顶（`always_on_top`）**：见上表，裸 Xvfb 无 WM 无法兑现。

#### 总结框怎么验（2026-09-27 加，**用户点名**）

强制专注**结束后**那份报告（`ui/FocusSummaryDialog.tsx`，用户原话「做一下专注模式
结束后的总结功能就是将这一次专注模式的情况显示出来，并且像心电图那样也支持导出」）。
流程：① 起一轮 → ② **等 ≥ 5 秒**（`最短总结秒`，比它短**故意不弹**——判据在
`ui/focus-summary.ts` 文件头） → ③ 再点一次「视图 → 强制专注」（✓ 消失） → ④ 框自己弹出来。

| # | 看哪儿 | 怎么算"对" |
|---|---|---|
| ① | 框本身 | 标题「这一轮专注结束了」；左边**五格**（本轮时长 / 专注 / 离开 / 警报 / 专注占比）；右边一张分享卡预览；底下三颗按钮（保存分享图 / 复制分享图 / 知道了） |
| ② | 五个读数 | 与配置对得上。⚠️ **本批实测那一轮是 55 秒**（`total_minutes = 3`、`gain_per_minute = 1.0`、窗口全程有焦点）⇒ 专注 `0:55`、离开 `0:00`、警报 `0`、专注占比 `100%` |
| ③ | 卡片预览 | 大字是**专注时长**（不是总时长）；三格是 `本轮时长` / `专注占比` / `警报次数`；右上时刻是**这一轮结束**那一刻（不是"现在"——所以框开着放十分钟，卡上的时间不会跟着走） |
| ④ | 「复制分享图」 | 框里出现**「已复制到剪贴板」**。⚠️ **这一条是"导出那一半通了"的判据**：它证明 canvas 光栅化真的跑完并拿到了位图，不只是画了个预览 |
| ⑤ | 「保存分享图」 | 弹出 **GTK 另存为**窗，默认文件名 `nota-focus-YYYYMMDD-HHMM.png`。⚠️ **默认目录是进程的 cwd**——本批跑在仓库根，所以它默认落在**仓库里**；验收时**别手滑回车**，会往仓库里写图 |

⚠️ **本批没验到的一格（如实记）**：那个另存为对话框**没走完**——`xdotool type` 在这台
机器上打出来的是乱码（键盘映射被输入法那一套装上了，实测输入
`/tmp/nota-focus-check.png` 出来的是十几个不相干的中文），所以**"真存下去那张 PNG
长什么样"没有留档**。有证据的是另外两半：**卡片渲染**（`/tmp/nota-总结预览.ts` 用
`rsvg-convert` 出了中／英、浅／深三张，与框里 `<img>` 走的是同一个 `分享图SVG`）
与**光栅化 ＋ 剪贴板**（上面第 ④ 条）。要补齐就照本节重跑一遍、用鼠标点着改名。
⚠️ **修后复验的那一格**：BUG-45（主页不画余额）修完之后要重看一眼——**没打开文档时
开着专注，状态栏右边该有 `Focus ▓`**。这一格在改动前是空的，是本批目检时撞出来的。

#### 收尾

⚠️ **只按 pidfile 杀**（同 §5.26/§5.27 三条硬要求）：这个容器**共用宿主 PID 命名空间**，
`pkill -f nota` 会顺手打死别的会话的实例（`:97` / `:98` / `:99` 上常常还有别人的）；
**永远不要** `pkill -x nota`，也不要碰 `fcitx5`。
⚠️ 隔离配置目录 `/tmp/nota-目检-配置` 是**共用约定名**（本文 §5.27 与别处都用它），
别的会话可能也在用，删之前先看一眼谁在上面跑。
⚠️ **本次那几张图是临时的**（抓在 `/tmp/目检-图/` 里、看完即删，**没留进 `~`**）——
留存的两张只有写作统计的 `~/nota-心电图-目检-1.png` / `-2.png`（§5.29）。
所以上面这些读数是**当时眼看的**，不是可复算的像素差；**要复算请照着本节重跑一遍**。

### 5.29 验「写作统计」（2026-09-26，**已开窗、两帧对过数**）

写作统计（第 65 项，见 `docs/07` §1）**是个插件**——用户特意点过名：
「注意心电图，那是个插件哦」。所以它有一半在**宿主**、一半在**插件**：

| 哪一半 | 落在哪 | 干什么 |
|---|---|---|
| 插件那半 | `plugins/stats/` | 攒每分钟字数、画 s-t 曲线、排版 |
| 宿主那半 | `src-tauri/src/heartbeat.rs` | ⚠️ **面板声明了 `live` 就每秒重拉一次内容**——这一条是"实时"的全部机制 |

⚠️ **验它的难点不在画面，在"有没有数"**：空白文档进去，大红字是 `0`，曲线是平的——
**看着像坏的，其实是没打字**。所以要先造字，而且要造得**前后不一样**，否则两帧一样也说明不了什么。

#### 跑法：一个屏、一个实例、隔一段时间抓两帧

同 §5.28 的四条硬要求（隔离 XDG / 显式 `DISPLAY=:97` ＋ `GDK_BACKEND=x11` /
`WAYLAND_DISPLAY=nota-disable` / 只按 pidfile 杀）。然后：

```sh
# ① 起实例（打开一份非空文档），把右栏切到「写作统计」页签
# ② 隔 15 秒抓第一帧
DISPLAY=:97 import -window root /tmp/帧1.png
# ③ 用 xdotool 往编辑器里打一段字（十几秒，字数要跟前面那一段明显不同）
# ④ 再抓一帧
DISPLAY=:97 import -window root /tmp/帧2.png
```

#### 判据：**四个数一起动**才算"实时"

两张留存的图在 **`~/nota-心电图-目检-1.png`** 与 **`~/nota-心电图-目检-2.png`**：

| 读数 | 帧 1 | 帧 2 | 说明 |
|---|---|---|---|
| 大红字（字/分钟） | **275** | **342** | 它算的是**滑动窗口**里的速率，所以打了字就该抬起来——⚠️ 光看一帧**证明不了它在动** |
| 曲线峰数 | **8** | **11** | s-t 图真的在**接着画**，不是一张画好就不动的静态图 |
| `Watched for` | 21s | 37s | 面板自己的计时在走 ⇒ **宿主每秒重拉那一句真的在跑** |
| `Whole document` | **116** | **231** | ⚠️ 这一条最要紧：它跟**状态栏那个字数**同一个口径（`docs/04` 状态栏那一行）——数不一致就说明插件自己另算了一套，那种错**不会报错，只会悄悄多一个字或少一个字** |

⚠️ **四个数里只要有一个不动，就说明"实时"那半截断了**，而不是"打字不够"——先去看
`heartbeat.rs` 那一秒一次的重拉有没有被真的调到（面板 `plugin.toml` 里有没有 `live`）。
⚠️ **别只看第一帧就下结论**：一帧只能证明"面板画出来了"，**证明不了它是活的**。

### §5.37 `--mcp` 的三条路（2026-09-29，修「不停新建窗口」时量的）

⚠️ 这三场**不用窗口自动化**——要看的恰恰是"窗有没有**多**出来"。判据是
**窗口条数** ＋ **退出码** ＋ **代理进程还在不在**。隔离环境同 §5.28；
⚠️ 跑 `nota --mcp` 那一份要跟宿主**同一套 `XDG_*`**（socket 落在
`$XDG_RUNTIME_DIR/nota.sock`，两边不一致就等于"没人听"，A 场会假绿）。

```sh
# 数窗口（容器里跑；:93 是我自己那台 Xvfb）
podman exec -u 1000 -e DISPLAY=:93 -e XAUTHORITY= -e LANG=C.UTF-8 tauri-dev sh -c '
for id in $(xdotool search --onlyvisible --name "."); do
  printf "%s | %s\n" "$id" "$(xdotool getwindowname $id)"
done'
```

| 场 | 怎么摆 | 判据（2026-09-29 实测值） |
|---|---|---|
| **A 一份 Nota 都没跑** | `./target/debug/nota --mcp < /dev/null` | `stderr` 一句"Nota 没在跑…"、**退出码 2**、**窗口 0 个**。⚠️ 老代码在这一场会**开出一个「未命名 1」的窗口**——那就是 bug 本身 |
| **B 有 Nota 在跑** | 先起一份，再喂一段真握手（`initialize` ＋ `notifications/initialized` ＋ `tools/list` ＋ `tools/call`） | 回包里有 `serverInfo` 与五个工具、`nota_info` 报出活动文档；**窗口仍是 1 个**；`nota --mcp` 那一份**自己退出**（stdio 关了它就结束） |
| **C 宿主被 `kill -9`** | 起一份代理（`stdin` 用 fifo 挂着**不关**），再 `kill -9` 那个 Nota | 代理**当场退出**（退出码 0）、窗口 0 个。⚠️ 老写法在这一场**僵住不醒**：实测要等到有人往它 stdin 里写点东西才动 |

⚠️ **C 场的关键是 stdin 不关**：`< /dev/null` 会把老写法也放过（stdin 一 EOF，那个
`join` 就返回了），于是量不出"代理僵着"这一半。
⚠️ 三场的账记在 `docs/07` 的 **BUG-55**；口径写在 `docs/02` 的 `mcp/mod.rs` 一节。

### 5.45 本批的验法（第 27 / 31 / 32 / 41 / 43 / 50 / 63 项，2026-10-04，⚠️ **没开窗**）

本批七条里**没有一条是"观感"类**，所以判据都落在不进窗口就能钉住的地方；
但要说清楚**哪些是真量出来的、哪些没有**。

**① 第 27 项（体积）——量的是构建产物，不是运行时。**
`npx vite build` 前后各跑一遍，比 `dist/assets/` 里同名 chunk 的大小：
主包 `index-*.js` **3219.11 → 2441.54 kB**（gzip **1053.50 → 792.52**）；
新增两个**异步** chunk `all-*.js` **506.87 kB**（refractor 全量表）、
`mermaid.core-*.js` **265.57 kB**——它们在产物里是独立文件、由动态 `import()`
拉起，**不挡首屏**。⚠️ `mindmap-definition-*.js`（543.22）与
`flowchart-elk-definition-*.js`（1451.68）**前后都在**（那是 mermaid 自己的
按需分包），所以 `(!) Some chunks are larger than 500 kB` 那条警告**依旧会打出**——
**看到它别当成没做**。
⚠️ **没验的**：真窗口里点开一个 ```mermaid 块看图（动态 import 那条路只有
构建产物为证）；真窗口里代码高亮的冷启动表现（`refractor/all` 异步到了以后
高亮才全——**那个时序窗口写进了 `code-block.ts` 的加载块**，判据：只有
"冷启动第一帧还没到 ＋ 文档里正好有长尾语言块"时会看到纯文本，编辑即补上）。

**② 第 50 项（焦点陷阱 / 页签方向键）——纯逻辑 15 条，DOM 那一半没验。**
`tests/modal-trap.test.ts` **9 条**（没有格子／焦点在外面／首尾互跳两个方向／
格子中间放行）＋ `tests/tablist-keys.test.ts` **6 条**（边界／Home·End／绕圈）。
⚠️ **没验的**（两份测试的文件头都写着）：真浏览器里 Tab 的默认挪动、
`可聚焦` 的 `offsetParent` 过滤、`focusin` 兜底真的把焦点拉回来了——
那要真 DOM ＋ 真事件循环，本仓没有 jsdom。**"在无头窗口里按 200 次 Tab
焦点还在框里"这条本批没跑**（跑法可照 §5.43 的配方补）。

**③ 第 63 项（front matter 判据合并）——5 条新用例。**
`tests/toc.test.ts` 的「二½」组：真 front matter 跳过且行号按整篇算 ／
`...` 收尾 ／ **BUG-32 现场原文**（两条 `---` 夹散文，标题一个不丢）／
`---` 没闭合的残缺文件 ／ 闭合且像映射＝与编辑器同一份判定。**全过**。

**④ 第 31 / 32 / 41 / 43 项——判据是 `tsc` ＋ 闸，不是测试。**
31（删死代码）与 32（改注释）编译过即成立；41 的判据是**接线**（`重扫` 那一格
真的被 `openThemesDir` 成功回调调到——`tsc` 钉住形状，跑通要真窗口点一次
「打开主题文件夹…」**本批没点**）；43 是纯文案（`i18n-check.sh` 钉住两表对齐）。

**⑤ 四道闸（本批收工时跑的就是这棵工作树）**：`bash tools/doc-sync-check.sh`、
`npx tsc --noEmit`（0）、`bash tools/i18n-check.sh`（OK）、
`podman exec -u 1000 … cargo test --lib`（**562 / 0**，本批没动 Rust）。
前端 **38 份 958 条**全过（跑法 §6.3；本批 34 ＋ 4 份单列的**都跑了**——本批 `table-pipe` 24 → 39、`math-delim` 23 → 43）。

> ⚠️ **一句话**：本批能钉住的部分（类型、测试、构建产物、四道闸）**全绿**；
> 涉及真窗口的三条（41 的点击、50 的 Tab 实按、27 的出图）**如实记着"没跑"**，
> 不许在别处写成已验。

## 6. 测试清单

```sh
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test
```

⚠️ **`-u 1000` 不能省**（也建议显式带 `-e HOME=/home/lqy`）。`podman exec` 默认是
**root、`HOME=/root`**，而以 root 跑一次测试会让下一次以 1000 跑的同一批用例**永久失败**：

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
⚠️ **是 6 条，不是两条。** 这条笔记最早只记了当时看见的那两条；2026-09-25 又踩一次才发现凡是拿**写死的目录名**当临时目录的用例**全都会红**——`lua/api/settings.rs` 四条、`lua/api/mod.rs` 两条。判据仍是路径，不是数量。

根因不在代码：这几条用例的临时目录名是**写死的**（`/tmp/nota-settings-test-<名>`、
`/tmp/nota-api-test-<名>`），开头那步 `remove_dir_all` + `create_dir_all` 是为了
"上一次跑剩的"而写的——**但删不掉 root 建的目录**，于是 `create_dir_all` 撞在
一个还在的 root 目录上。⚠️ **症状和"代码坏了"一模一样**（`PermissionDenied`、
两条用例、报在 `.unwrap()`），但代码本身没有问题。修法是清掉那几个目录：

```sh
podman exec -u 0 tauri-dev sh -c \
  'rm -rf /tmp/nota-settings-test-* /tmp/nota-api-test-* /tmp/nota-proc-test-*'
```

📌 **一眼分辨**：报错路径里出现 `/tmp/nota-(settings|api|proc)-test-`，就是这条；
真的代码缺陷不会有这种路径。⚠️ 顺带一句：**跑测试用 `-u 1000` 不只是「别弄脏 /tmp」**，
它还是「同一批用例明天还能跑」的前提。

**当前 599 条，全过**（2026-10-06 深夜现跑，`cargo test --lib` 报 `599 passed; 0 failed`，
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` 也是 599 —— **两半互证**）。
⚠️ **这一遍是 `tests/find.test.ts`（BUG-67 那笔账）顺带重跑的**——那一批**只动 `.ts` 与文档，
一条 Rust 用例都没加**；上一版写的 562（2026-09-30 深夜）与现在的 599 差 **37 条**，
那 37 条来自这中间**别的批次**（本仓并行会话记在 `docs/07` §4 里），
⚠️ **别读成"这一批加了 Rust 用例"**。
⚠️ 再往前的账（**562 条**，2026-09-30 深夜现跑，`cargo test --lib` 报 `562 passed; 0 failed`，
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` 也是 562 —— **两半互证**）。
⚠️ **这一遍是 BUG-57 那一批顺带重跑的**（那批**只动 `.ts`**，一条 Rust 用例都没加）：
上一版写的 560 与现在的 562 差**两条**，那两条**不是本批写的**，是**同时段别的会话**
（本仓并行会话记在 `docs/07` §4 里）——⚠️ **别读成"BUG-57 那批加了 Rust 用例"**。
⚠️ **再上一遍是下栏那一批顺带重跑的，那批本身一条 Rust 用例都没加**（`appearance.rs` 只多了
一个字段与它的默认值）：上一版写的 559 与现在的 560 差**一条**，那一条是 **2026-09-29
`lua/api/` 拆文件那一批**带进来的（`lua/mod.rs` 的 6 条搬进新的 `lua/tests.rs` 时成了 7 条，
mtime 09-29 20:36，比那一版的记账晚）。⚠️ 所以这不是"本批涨了"，是**上一版少记了一条**。
⚠️ 这个数是**只算 Rust 那一半**——前端另有 **1047** 条（四十份）、跑法完全不同，见 §6.3。⚠️ **它一天里涨了
五次**：317 → 397（09-26 晚，80 条里只有 4 条是「主题色」那批的）→ 428（09-27
白天，其中 6 条是「英文按词统计」那批）→ **490**（文件移动那批 19 条 ＋ 同时段别的会话 ~43 条）
→ **492**（同时段别的会话，不是那批加的）→ **501** → **505** → **547**（MCP 登记批）
→ **557**（同时段别的会话）→ **559**（2026-09-29，本批那两条「`--mcp` 连不上／会话断了」的用例）
→ **560**（2026-09-30 实测；那 +1 不是当天哪一批写的，见上）→ **562**（2026-09-30 深夜，
BUG-57 那批顺带现跑；⚠️ 那 +2 **也不是那一批写的**——那批只动 `.ts`）→ **599**（2026-10-06 深夜，
`tests/find.test.ts` 那批顺带现跑；⚠️ 那 +37 **同样不是那一批写的**——那批只动 `.ts` 与文档）。
⚠️ **501 里那 9 条是两批**：**5 条是「快捷键」那批的**（`settings/keys.rs` 那五条：
只存差量的形状、空串与"不在表里"是两件事、`[keys.overrides]` 写的是一层套一层、
老设置文件没有这一节也能读、改过的键位能存能读）；**另外 4 条是「启动三档」那批的**
（`settings/files.rs` 的 `老取值_folder_还能读成第三档` ＋ `session.rs` 的三条工作区用例。
⚠️ 启动三档**不是只加 Rust 用例**——它的主战场是前端的 `useStartup.ts` 与设置页，见 §5.34）。
⚠️ **最后那 4 条（501 → 505）是同一天晚些时候的「标签页右键 → 在新窗口中打开」那批**，
**全在 `cli.rs`（12 → 16）**：新窗口选项认得出来（位置不拘）／程序自己的路径不算选项
（**零号参数不算**）／普通启动不是新窗口（`--new-windowish` 不算，要**整串**相等）／
新窗口选项不妨碍挑出要打开的文件。⚠️ **带用例的文件数没变**（还是 59 个），
因为加的是已有文件里的用例。
⚠️ **最后这 54 条（505 → 559）**里 33 条是 **MCP 那三个文件**（`mcp/mod.rs` 20 ＋ `mcp/tools.rs` 13，`mcp/host.rs` 0——它是 trait 与真实现，判据在别人那儿），5 条是 **`plugin/export.rs`**（导出那个包里有哪几样、默认名从哪儿来），剩下几条是同时段别的会话加的。⚠️ **带用例的文件数 59 → 62**。
⚠️ 同一个仓库同一目录可能有多个会话在改，这条数一律以现跑为准，别照抄任何一处文档上的数。

📌 **逐文件明细在 `docs/02-modules.md` 的「测试现状」表里**（那张表的数比这里慢——
它是另一个会话在**别的时刻**排的，**以现跑为准**）。
本文只记**总数 + 增量来源**；两份对不上时，**以现跑的两个数为准**。

**最近一笔增量是 +29（上传图片那批，2026-09-26 第二批）**：

| 来源 | 条 |
|---|---|
| `upload/tests.rs`（新文件：算式 / 请求头 / 多部件体 / 从响应取地址 / 前件 / 0600 权限 / 不预设服务商） | +28 |
| `image/tests.rs` 25 → 26 | +1 |

⚠️ **同一批的另外 1 条不在这儿**：同一天早些时候拆「两个兜底」那批让 `lang.rs` 7 → 8
（新用例 `两个兜底不是同一个值`，⚠️ **2026-09-26 下午改名成 `两个兜底是两个概念_今天恰好同值`**），
**当时漏记在这份增量表里**，现在补上——所以 278 → 308 是这两批合起来的结果（+29 ＋ 1）。
⚠️ **改名那次顺带要说清的一件事：那条用例不能顺手删掉。** 它原来是
`assert_ne!(应用兜底, 插件兜底)`，加上去就是为了钉住"两个兜底**没被合并成一个常量**"；
同一天下午 `应用兜底` 按它自己注释里写下的条件翻回 `en`（与 `插件兜底` 同值），
`assert_ne!` 当场变红。**红的原因是值变了，不是那个概念不用管了**，所以改成
`assert_eq!` 两个值各钉一条：`插件兜底` 钉死 `en`（用户点名要的，不能改），
`应用兜底` 钉住"今天是 `en`"并写明**它凭什么可以再改**。
📌 2026-09-28 补：前端语言那天翻了（**英语是原文、中文是翻译包**）之后，
`应用兜底` 的那个前提条件（"英语表覆盖齐了"）**不用看了**——英语界面由构造保证完整。

⚠️ **这一批的用例与 `image` 那批同一个道理，但多了一条**：`upload` 那一块算错了同样
"不会崩、只会写出用户没要的字节"，而且它**会真的把字节发出去**（不可逆）。所以除了
纯函数那些，还有一条 `不预设任何服务商` 钉着"这一支里不许出现 smms / picgo / imgur
那种名字"，和一条 `设置文件是_0600` 钉权限。⚠️ 真发请求的那几条**没有引任何 HTTP
测试依赖**：它们用 `std::net::TcpListener` 手写一个假图床（读请求、抄一行回来）。
⚠️ `net.rs` 里的错误文案有一条硬规矩——**只带地址与服务端的回话，绝不拼请求头**
（拼了就会把用户的令牌印在提示条、日志、以及他贴给别人看的截图里）。

**再往前一笔增量是 +31（插图那批，2026-09-26）**：

| 来源 | 条 |
|---|---|
| `image/tests.rs`（新文件，`image.rs` 拆出来的那半边） | +25 |
| `commands/image.rs`（新文件，命令层：三种来源形状、剪贴板必落盘、字段名写死英文） | +4 |
| `settings/image.rs` 2 → 4（五档插入动作的写法、老设置的 `none` / `copy-to-assets` 仍然认得） | +2 |

⚠️ **这一批的用例密度是有意的**：`image.rs` 那一块全是**算得出来、但算错了不会报错**的东西
（一条地址写成 `assets/x.png` 还是 `./assets/x.png`、名字撞了加 `-1`、同内容的文件复不复用、
`%20` 会不会被转成 `%2520`）。**它们不会让应用崩，只会写出用户没要的字节**——
那种错在界面上看不出，只能靠用例钉。⚠️ 也正因为这样，**这些用例全是纯函数的**：
网络那一支是**注进去的**（`落地(&计划, …, &取网络)`），所以整个 `image` 模块
**没有一条用例会真的联网**。

**再往前一笔增量是 +3**（同日稍后，`plugin/package.rs` 11 → 14）：

| 来源 | 条 |
|---|---|
| 日期那一栏：`天数换成公历日期`（纪元零点 / 负数 / 世纪闰 / 普通年四个点）、`今天长得像个日期`（只钉形状——钉具体哪一天的话明天就红）、`记下的钥匙带日期` | +3 |

⚠️ 这三条是从「验装卸那一条链」里长出来的（见 §5.16 ⑤①）。**日期换算那条值得自己写用例**：`div_euclid` / `rem_euclid` 在负数上的行为是这段算术最容易栽的地方，而它只在 1970 年以前才露馅——那种日期我们永远不会真去算，所以只能靠用例钉。

**再往前的增量是 +24（插件装卸/签名那一批）**：

| 来源 | 条 |
|---|---|
| `plugin/package.rs`：解包 / 摘要 / 验签 / 上限 / 信任库。**这些用例此前从未编译过**（见下） | +11 |
| `plugin/installed.rs`：账本读写、两档默认值、指纹 | +8 |
| `plugin/install.rs`：`把包写进` / `搬进落点`（含回滚） | +4 |
| `plugin/manifest.rs`：5 → 6 | +1 |

⚠️ **"grep 数与 cargo 数相等"这条判据今天恢复了，但它 2026-09-25 白天假过一次**：
`plugin/package.rs` 与 `plugin/installed.rs` 当时写好了却**没有在 `plugin/mod.rs`
里声明 `mod`**，于是
`grep -r '#\[test\]' src-tauri/src --include=*.rs | wc -l` 数得到而
`cargo test` 跑不到，两个数差 18。那一批补上 `mod package; mod installed; mod install;`
之后差额归零（那天两个数都是 226）。⚠️ **2026-09-26 复跑：两个数都是 308**——
⚠️ 下面这一段记的是那天**前一批**（i18n ＋ Slidev 拆插件）对两个数做的事，
**插图那批的 +31 记在上面**；两批合起来才是 247 → 278。那一批做的是：
**减** `slidev.rs` 9 ＋ `slidev_probe.rs` 10（那两个文件整个删了）、
**加** `devserver.rs` 12 ＋ `lua/api/unified_diff.rs` 10 ＋ `lang.rs` 7 ＋
`lua/api/i18n.rs` 6 ＋ `lua/api/devserver.rs` 3，另加 `paths.rs` 与
`settings/general.rs` 各一条（逐文件表在 `docs/02` 的「测试现状」）。
📌 **以后再出现差额，先去看 `plugin/mod.rs` 的 `mod` 声明齐不齐**——那正是当初的病灶。
📌 一句话：**"写了但不跑"的用例比没有用例更坏**，它会让人以为那一块是被测过的。

**再往前的增量**（留着是为了记住"同一个数要抄几处"这个病）：

- **168 → 199**：`pandoc::tests` 18 ＋ `commands::pandoc::tests` 4 ＋ `pandoc_format::tests` 1
  ＋ `proc::tests` 9（从 `slidev.rs` 拆出来时带走的，那边 10 → 9）
  —— ⚠️ 这段差额的账当时**没有算平**（记的 199 与逐项相加差 8 条），
  **别拿它当依据**：以逐文件表为准。
- **157 → 168**：把每个文件的 `#[test]` 数与 `cargo test --lib -- --list` 逐个对过，
  五处对不上——`settings/appearance.rs` 3 → **5**、`settings/mod.rs` 8 → **10**、
  `commands/workspace.rs` 3 → **4**，外加 `cli.rs`（**4**）与 `error.rs`（**2**）**整行没登记**。
- 更早：**设置模块按界面上的页拆成八个文件**后那一族从 5 条长到 **32** 条；
  **AI 改动块**带来 `lua::api::diff::tests` 13 条（见 §5.13）；
  **插件落地**带来 31 条（`lua::api::ui::tests` 6 → 18、新增 `lua::api::http::tests` 9、
  新增 `lua::api::settings::tests` 7、`lua::tests` 4 → 5、新增 `paths::tests` 2）；
  再往前是 **physics 默认值** 1 条、`slidev_probe` 10 条、导出/打印 5 条、严格模式 3 条。

另有**两个 test target 是 0 条**：
`src/main.rs`（只是个壳）与 Doc-tests（`nota_lib` 没有文档测试）。
`tests/` 目录下**没有一个 Rust 集成测试**（`tests/fixtures/` 仍然是空的），
所以下面这 599 条**全部是单元测试**。
⚠️ **2026-09-26 起前端有可运行的测试了**：`tests/` 下 **四十份、共 1047 条**（📌 **2026-10-04 深夜现数**，一份一份跑出来的；逐份见 §6.3）＋ `tests/fake-dom.ts`
（只够跑逻辑的假 DOM）。它**不在这 599 条里**（那是 `cargo test` 的数），也不是
"前端有测试框架了"——`package.json` 里**仍然没有**测试框架、也没有测试脚本，
跑法是 `npx esbuild` ＋ `node` 两条命令（**§6.3**）。

> ⚠️ 记数只在本文记（Rust 690 ／ 前端 1744）。别处提到测试数一律写"见 `docs/06`"。
> 核实：`podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test --lib`。

### 6.1 逐条

**`settings::tests`（10）—— 四条外观轴怎么落盘，加 physics 的默认值，加"七页不许漏"，加坏文件的备份**

| 测试 | 钉住什么 |
|---|---|
| `默认设置能往返序列化` | `Settings` 存了再读要一模一样。同时钉住 `content_width` 的默认值是 **760** |
| `文件不存在时回默认而不是报错` | 首次启动没有 `settings.toml` 是正常状态。⚠️ 与"文件存在但解析不了要报错"是**两回事**——后者静默回默认会让人以为设置被吞了 |
| `设置文件不存在时给默认值且不留备份` | 上面那条的**下半句**：文件不存在时**不许**留下 `settings.toml.bak`——什么都没读到，没什么可备份 |
| `读不懂的设置会先留一份备份` | ⚠️ **BUG-23 的回归锁**：解析失败时原文件要先拷成 `settings.toml.bak`（**逐字节一致**），并且错误文案里要说清副本在哪。不留的话，用户第一次动设置就把它整份覆盖掉——"我的设置自己变回默认了，还回不去" |
| `枚举落盘用_kebab_风格` | **存法即接口**：存的是 `ui_style = "macos"`，不是 `"Macos"`。改 `serde` 属性会打破所有已存的设置文件 |
| ~~`编辑模式也走_kebab_而且默认是所见即所得`~~ | ⚠️ **2026-10-07 已删**（模式改成会话内状态、`view_mode` 从 `Settings` 退休，见 `docs/03` §5.2 末段）。它盯的那两件事没有了：落盘名不再是接口；默认值只剩前端一处。⚠️ 但**"老设置文件里残留的 `view_mode` 必须被忽略"这件事照旧有人盯**——下面那条 `老设置文件里没有那七张表时全是默认值` 的样例里故意留着 `view_mode = "split"` |
| `physics_默认是关的且能往返` | ⚠️ 钉的是**默认关**这一个事实（它会重定义 `\div` `\Re` `\Im`，见 `docs/10` §11.1）。默认值写错两边的症状都是静默的：开着的默认会让"没开过这个开关的用户"遇到公式变形，而**宏表本身在前端**，后端一条断言都拦不住它 |
| `七页设置能整份往返` | **每一项**都改成非默认的值再往返。⚠️ 只改一个字段的测试会漏掉"某张表压根没被序列化"这种错——七张表里漏掉一张，症状是那一页的设置每次重启都回默认 |
| `标量写在表前面否则_toml_会拒收` | ⚠️⚠️ **结构体字段顺序的守门员**。TOML 要求"标量在前、表在后"；七张表哪天被挪到 `ui_style` 前面，`save()` 会在**写盘那一刻**报 `values must be emitted before tables`，而 `load()` 照样能读——那是一个只在保存路径上炸的缺陷。让它在这里炸 |
| `老设置文件里没有那七张表时全是默认值` | ⚠️⚠️ **整个拆分里最重要的一条**：用户在 `~/.config/nota/settings.toml` 里存的是 2026-09-24 之前的形状（只有那十个顶层键），新版本读它时那十条必须**原样认出来**、七张新表取默认——而不是"解析失败 → 回默认 → 用户的偏好没了" |

**`settings/` 那七个页文件（22）—— 拆开之后各页自己的落盘规矩**

⚠️ 这张表**只给用例名，逐条解说尚未补**。用例名本身写得足够具体，要动某一块时按名字读源码即可。

| 文件 | 条 | 用例 |
|---|---|---|
| `settings/appearance.rs` | **9** | `缩放默认一百而不是零` · `字号只有一份而这个布尔只是算不算数` · `工具栏默认不显示是故意的`（⚠️ 默认是 `ToolbarMode::Never`，与直觉相反——理由写在那个枚举上） · `工具栏三档在设置文件里是这三个词`（`always` / `hover` / `never`） · `老设置文件里的那个布尔被忽略而不是报错`（老的 `show_toolbar = true` 不报错、也不猜） · **`主题色默认跟随风格`** · **`主题色原样存取不改写`** · **`主题色写着一个认不出来的值也不许把设置读死`** · **`老设置文件里没有主题色那一格也能读`**（2026-09-26 「主题色」那一批加的 4 条。⚠️ 四条钉的都是「读得回来 / 读不死」，它们**测不了**这个颜色有没有被画到界面上——那件事只有开窗，见 §5.27） |
| `settings/editor.rs` | 3 | `两个缩进不是同一个东西` · `默认换行符是_lf_且落盘是_kebab` · `缺项的_editor_表能补出默认` |
| `settings/export.rs` | 2 | `空串就是自动` · `没有_pandoc_这一项` |
| `settings/files.rs` | 3 | `枚举落盘是_kebab_而且符号类取值不用裸符号` · `默认值符合预期` · `老设置文件里没有_files_表时能补出默认` |
| `settings/general.rs` | 3 | `通用里没有遥测也没有服务器` · `调试模式默认关` · `语言默认跟系统走` |
| `settings/image.rs` | 4 | `插图默认不动磁盘` · `五个插入动作的写法是老设置也认得的那一套` · `老设置文件里没有的项补默认` · `图片设置里不许出现上传与密钥` |
| `settings/markdown.rs` | 5 | `符号类取值落盘用名字而不是裸符号` · `智能标点默认是输入时转换并且能三档往返` · `两个缩进值得分开且默认不同` · `默认值逐项符合预期` · `缺项的_markdown_表能补出默认` |

⚠️ 其中三条是**边界表的代码锚点**（`没有_pandoc_这一项` · `图片设置里不许出现上传与密钥` ·
`通用里没有遥测也没有服务器`）：它们盯的是"这件事 Nota 不做"那句话。⚠️ **删掉用例等于把那条
边界交回给注释**——§11.2 那张表里每一条不做的事，都该有这样一个地方钉着。

⚠️ **但那三句话各自的含义要跟着口径走**（2026-09-25 改过一条）：`没有_pandoc_这一项` 现在
盯的是**不存路径**（存下来的会过期，每次现探），**不是**"不许提 Pandoc 这个词"——七种格式
2026-09-25 起真的借系统里那个 pandoc 转，`docs/10` §11.2 那条「不做 Pandoc」是**窄的**
（内嵌 / 下载 / 替用户装不做）。用例自己的注释里写着这条。

**`plugin::manifest::tests`（5）—— 清单的校验规则**

| 测试 | 钉住什么 |
|---|---|
| `好清单能解析出能力` | 正常路径；同时钉住 `entry` 的**默认值**是 `main.lua` |
| `通道名里的点要换成连字符` | `channel_id("nota.git") == "nota-git"`，`"a_b-c"` 原样不动（**别把 `_` 也换掉**），且归一结果一定只含 `[A-Za-z0-9_-]`。这是 BUG-3 的回归锁 |
| `api_版本不符要拒载` | `api = 99` 必须给出 `PluginApiMismatch { wanted: 99, have: 1 }`。⚠️ **精确匹配不是 `>=`**，理由见 `docs/11` |
| `entry_不许逃出插件目录` | `entry = "../../evil.lua"` 要拒。清单是插件自带的，这是**门口**那道 |
| `不认识的能力要报错而不是静默忽略` | `capabilities = ["fs.everything"]` 要报错且错误里**带上那个名字**。静默忽略会变成"作者以为申请到了、实际没有" |

**`lua::api::tests`（4）—— `nota.ui` 这张表装不装（BUG-8 的回归锁）**

⚠️ 这四条是**为一处真缺陷**加的。`build()` 要真的 `AppHandle`，构造不出来，
所以按 `AGENTS.md` §4 的口径把判据剥成了纯函数 `装_ui吗()`，再钉住它。

| 测试 | 钉住什么 |
|---|---|
| `每一条_ui_能力都能单独装出_nota_ui` | **BUG-8 的回归锁**：遍历 `UI能力`，每条单独申请都要能装出 `nota.ui`。曾经判据漏了 `ui.menu`，只申请它的插件拿到 `nil`，`register_menu` 直接 `attempt to index a nil value` |
| `没申请_ui_能力就不装_nota_ui` | 反向：没申请任何 `ui.*` 就是 `nil`——"按能力装表、不装空壳"这条不能松 |
| `ui_能力清单要和_ui_rs_对得上` | ⚠️ **两处判据是相乘的**：`ui.rs` 里每个函数判一次"表里有没有它"，`api/mod.rs` 里判一次"表本身在不在"。这条用 `include_str!("ui.rs")` 数 `ui.rs` 里 `manifest.has(Capability::Ui…)` 的处数，与 `UI能力` 数组的长度比对——**谁加第四个 `ui.*` 判据就会红**，红的信息会指出该往哪儿补 |
| `能力的_serde_名字与_parse_说同一套话` | `#[serde(rename)]` 与 `Capability::parse()` 是**各写各的**两套名字，任一处改了另一处没改，插件清单就会"写得进、读不出"。这条把三条 `ui.*` 能力逐个往返一遍 |

**`lua::tests`（5）—— 沙箱里到底有什么（BUG-10 的回归锁）+ 内置插件编不编得过**

⚠️ 前四条是**为一处真缺陷**加的，而且是本轮**最严重**的一条：第一道闸曾经是假的。
所以这里既有"结果"的用例，也有"输入"的用例，还有一条**专门记录 mlua 事实**的用例。
第五条是插件落地那一轮补的，钉的是**Nota 自己的产物**，见下。

| 测试 | 钉住什么 |
|---|---|
| `沙箱里不该有的全局一个都不能有` | **BUG-10 的回归锁**：遍历 `必须为空的全局`（`io`/`os`/`package`/`require`/`dofile`/`loadfile`/`debug`），每个都必须是 `nil`。**谁把 `硬化的_lua()` 换回 `Lua::new()`，这条立刻红** |
| `mlua_的_default_safe_含_io_和_os` | ⚠️ **这条是"事实记录"，不是"要求"**：断言的是 `Lua::new()` 里 `io`/`os`/`package`/`require` **确实存在**、只有 `debug` 不在。哪天 mlua 收紧了默认值它会红——**红了别急着删**，那说明本文件顶上那段的前提没了，要重新判一次 `硬化的_lua()` 该怎么写 |
| `白名单里不许有_io_os_package_debug` | 钉**输入**：`插件标准库()` 不含那四个，但含 `coroutine`/`table`/`string`/`math`（后者是防止哪天被一并删掉）。结果错可能是白名单开宽了，也可能是 base 库连带进来的——**两处都可能出错，所以两边都钉** |
| `插件跑不了_os_execute` | **端到端那一下**：在硬化过的 `Lua` 里跑 `os.execute("touch …")` 必须报"`os` 是 `nil`"，且**事后确认文件没被建出来**。只断言 `is_nil()` 也够，但这条更接近插件作者的真实动作，失败时的报错也更好懂 |
| `内置插件都能被_lua_编译` | ⚠️ **钉的是"Nota 自己的产物"**：`plugins/` 里的 Lua **只有应用启动那一刻才会被编译**，单元测试从来没碰过它们。所以那里写错一个字母，代价是"用户一开应用发现插件没了"，而提交前看不到任何红。⚠️ 同时把一条 Lua 的语言事实变成断言：**标识符不能写中文**（`local 键 = 1` 是**语法错**，不是"能跑但取不到"；注释和字符串里的中文不受影响）。这条就是替 Lua 把这句话说清楚——它自己报的是 `'<name>' expected near '<\233>'`，看到那句很难想到"这里用了中文变量名" |

> 📌 **为什么值得为一条 bug 加四条用例**（前四条是 BUG-10 的，第五条是插件那一轮另加的）：
> 这个洞的形态是"**信任了一个库的安全标签**"，
> 而这类错误**不会被编译器、也不会被别的用例抓到**——`Lua::new()` 编得过、跑得通、
> 插件行为看起来正常。唯一的防线就是有人明确写下"`io` 必须不存在"并让它可执行。
> `mlua_的_default_safe_含_io_和_os` 那条看起来尤其反常（它在断言一个**坏的**事实），
> 但它的价值正在于此：**把"库的 safe 不等于安全"这件事变成一条会红的断言。**
>
> 📌 **`内置插件都能被_lua_编译` 属于同一类**：`plugins/` 是两个
> 真的 Lua 文件，而它们的生命周期里**没有编译期**——检查只发生在应用启动那一刻。
> 所以这条用例是给它们补一个"编译期"。

**`lua::api::fs::tests`（5）—— 工作区围栏（本仓最早的那道安全边界）**

| 测试 | 钉住什么 |
|---|---|
| `普通相对路径能过` | 基本路径解析 |
| `点开头的清除掉但不越界` | `./子目录/./a.md` 规范化成 `子目录/a.md` |
| `绝对路径直接拒` | `/etc/passwd` 一律拒——允许了就等于允许写 `/etc` |
| `用点点爬出去要拒` | ⚠️ **围栏的正题**：拒的是"写一个**还不存在**的文件"，那条路走不了 `canonicalize`。同时钉住"在里面绕一圈是合法的"（`子目录/../里面.md` 要过）——**围栏误伤的代价是插件在合法路径上失败** |
| `符号链接指向外面要拒` | 建一个指向工作区外的软链再试。造不出软链（平台不支持）就跳过 |

**`lua::api::git::tests`（6）—— 两条围栏 + 工作目录裁决**

| 测试 | 钉住什么 |
|---|---|
| `重定向目标目录的参数要拒` | `-C` 要拒。只锁 cwd 不够，`git -C /elsewhere` 一句话就绕过去了 |
| `等号写法的重定向同样要拒` | `--git-dir=/x` / `--work-tree=/x` 也要拒（`split_once('=')` 那半） |
| `普通参数不该被围栏误伤` | `git status --porcelain=v1` 不能被拦。⚠️ 这里 `git` 自己失败没关系，**这条只确认围栏没拦** |
| `开了工作区就用工作区` | 工作区优先于文档所在目录 |
| `没工作区就退到文档所在目录` | 退路 |
| `两个都没有是环境不具备不是插件坏` | ⚠️ **BUG-2 的现场**。这条以前是抛错的，而 git 插件的 `on_load()` 结尾要刷一次状态——于是"用户还没打开文件夹"被显示成"这个插件加载失败"。它必须是**函数值**（`Err` 的字符串），由调用方折成一张 `code != 0` 的结果表 |

**`lua::api::ui::tests`（18）—— 面板/菜单项的往返 + 面板内容的往返（BUG-13 的回归锁）**

前六条是**为一处真缺陷**加的：病灶是**写的一侧和读的一侧各写各的**
（`register_panel` 往 registry 里写，`plugin::读面板` 读出来），
所以这几条**故意让两头都参与**——只测一头永远测不出来。

后十二条是**面板内容**（`render`）那一半的同一回事：`register_panel` 把
`render` 存进 registry，`面板内容()` 现调它、剥成 JSON 再交给前端。
⚠️ 这几条也**故意让两头都参与**：只测一头测不出"存进去时把 `render` 弄丢了"。

| 测试 | 钉住什么 |
|---|---|
| `通知层级归一化` | `warn`/`warning` → `warn`，`error`/`success` 原样，**认不出的一律 `info`**。⚠️ 插件的笔误不该变成一次报错——那会让人为一个无关紧要的通知层级去读栈 |
| `注册的面板读得回来` | **BUG-13 的回归锁**：注册一个面板要能原样读回，且 `location` 不写时**默认到右侧插件栏**（`sidebar` 这个值来自插件栏还挂在左栏的时期） |
| `面板不写_title_就拿_id_顶上` | `title` 是可选的，但读回来不能是空串——拿 `id` 顶上 |
| `面板重名要报错` | 同一个 id 注册两次要报「重复注册面板」，⚠️ 而且**不能留下不完整的注册**（报错之后读回来还是一个） |
| `没声明过就读回空表` | 没申请能力的插件，registry 里压根没这个键——**读回空表，不是报错**。报错会让"装了但不带面板的插件"看起来像坏了 |
| `注册的菜单项读得回来` | 同一条路走菜单项：`menu` 不写默认挂在 `plugins` 下；同时钉住 `accelerator` 和 `prompt` **不写就是没有**（不是空壳） |
| `菜单项的_prompt_读得回来` | 「提交…」要的就是这个：点了先弹框问提交信息，答完才跑命令。⚠️ 走真的 Lua 源码（`lua.load(...)`）而**不是**手搭 `mlua::Table`——插件作者写的是源码，两条路之间差着 Lua 自己的表构造。同时钉住 `secret` 默认 `false`、`hint` 不写给空串（不是 panic） |
| `没有_arg_的_prompt_当没写` | 没有 `arg` 的 `prompt`（用户填的值没地方放）**当没写**：值送不出去，弹框也没有意义。⚠️ 与"用户按了取消"是两回事，前端那边见 `docs/04` §2.6d |
| `面板渲染出来的内容读得回来` | **内容那一半的回归锁**：`heading`/`list`/`buttons` 三种节点原样读回，`badge`、`command` 这些字段一个不少 |
| `每次读都重新跑一遍_render` | ⚠️ **这条钉的是"内容每次都是现跑的"**：连读三次要拿到「第 1 次」「第 2 次」「第 3 次」。面板内容不是快照——git 的改动列表每次都得现问 git。做成"注册时跑一次存起来"的话，界面上会一直显示应用刚启动那一刻的改动，而且**看着像是对的** |
| `渲染抛错时报的是插件自己的错` | `render` 里 `error("磁盘满了")` → **一句人话**，不是一个裸的 Lua 栈：错误里要同时有插件自己那句话和「渲染失败」这个定位 |
| `没有_render_的面板如实说没有` | 注册了面板但没写 `render` → 报「没有提供 `render`」，不是给一张空内容 |
| `没有的面板要报出来而不是给空` | id 压根没声明过 → 报「没有声明面板」。⚠️ 与上一条是**两种病**，报的话也不能一样，否则插件作者分不清是"忘了写 render"还是"面板名写错了" |
| `render_不是函数当场就报` | `render` 写成了表 → **注册时就报**，不拖到用户打开面板。拖到那时候，报错的地方（前端一个渲染失败）离病因（插件里把 `render` 写成了表）已经很远了 |
| `超长文本截断且不劈开汉字` | 按**字符**截到 `面板文本上限`，且一个汉字不该被劈成半个；截断处留一个 `…` 当记号 |
| `过不了_json_的值变成_null` | 函数、userdata 这些过不了 JSON 的值**替换成 `null` 而不是变成假字符串**（`"[function]"` 那种）；同一个表里别的字段不受影响。⚠️ 键名只能是 ASCII——Lua 的标识符不含汉字，`回调 = …` 是**语法错**不是"能跑但取不到" |
| `自引用的表不会打穿栈` | 自引用的表走到 `面板层数上限` 就停，最后是 `null`——不是栈溢出。⚠️ 这不是防恶意输入，是防调用方的疏忽 |
| `一层的项数有上限` | 一个数组超过 `面板节点上限` 就截。**这同样不是防恶意输入，是防调用方的疏忽**：一个插件把整个目录树铺进面板，前端会卡死 |

**`lua::api::http::tests`（9）—— 只有插件能发请求，那围栏就得在这里**

⚠️ 这九条里**前四条是安全用例**，不是格式用例。`nota.http` 是本仓第二个
真正的安全边界（第一个是 `lua::api::fs`），而它的形状特别容易写反：
"看着像回环、实为外网"。

| 测试 | 钉住什么 |
|---|---|
| `只放行_https_和回环的_http` | ⚠️ **这条是这一整个模块里最该在的一条**：明文 http 会把插件的 API key 和文档内容一起发在裸链路上，唯一的例外是本机回环（给 Ollama / LM Studio 这类跑在自己机器上的服务留的口子，流量根本不出这台机器）。放行 `https://…`、`http://127.0.0.1`、`http://localhost`、`http://[::1]`；挡掉外网 `http://`、局域网 `192.168.x`、`0.0.0.0`、`ftp://`、`file://`、以及**没写协议头的** |
| `取主机要能拆出端口和_userinfo` | `example.com:8443` → `example.com`，`user:pw@example.com` → `example.com`，`[::1]:8080` → `::1`，主机名小写化。⚠️ 其中一条是安全用例：`127.0.0.1@evil.com` 的主机是 **`evil.com`**，不是 `127.0.0.1`——判反了就是一个"看着像回环、实为外网"的口子 |
| `主机名骗不过回环判定` | `127.0.0.1.evil.com`、`localhost.evil.com`、`notlocalhost` 都不是本机。⚠️ 判据是**整个主机名等于**，不是"包含" |
| `方法只有那六个` | `GET`/`POST`/`PUT`/`PATCH`/`DELETE`/`HEAD` 在里面，`CONNECT`/`TRACE` 不在 |
| `超时截到上限` | 不写 → 默认 30 s；写 5 s → 5 s；写 600 s → **截到 `最长超时`（180 s）而不是报错**（插件写个大数，意思是"可能很慢"）；写 0 → 报错（0 是没意义的超时） |
| `两种写法都归一化` | `get("url")` 与 `get{url=…}` 归一到同一张表；方法是**就地写进那张表**的（所以插件手里那份也变了）；⚠️ 插件自己写的 `method` **不被覆盖**；认不出的类型（给了个整数）要报错，不能静默按 `GET` 发出去 |
| `认得插件自己写的_content_type` | 插件自己写了 `content-type` 就得认出来——不然表体那一下会补出**第二个** content-type 头（`Request::builder().header()` 是**追加**不是替换），而这正是本模块实测踩到的那个 bug。大小写不同也算同一个头（HTTP 头名不区分大小写） |
| `响应是_json就拆好放进去` | 响应体是 JSON 就一并拆好放 `json` 键里——AI 插件读 `choices[1].message.content` 靠它。⚠️ 这条同时钉住**下标从 1 起**：写成 0 起的话数组第一个元素会静默丢掉，而插件那边看到的是"模型没给出回答" |
| `不是_json就没有_json这个键` | HTML 错误页、空体这种 → **没有 `json` 这个键**，`code` 和 `text` 照旧。这是"别把解析失败当错误"那条注释的落点——4xx/5xx 的响应体要能到插件手里 |

**`lua::api::settings::tests`（7）—— 插件自己的那份设置怎么落盘**

⚠️ 这些用例走的是**真的文件**，不 mock。这一格的全部价值就是"关掉应用再打开还在"，
而内存里的表当然会通过所有内存里的用例。

| 测试 | 钉住什么 |
|---|---|
| `写下去的值读得回来` | 基本来回：字符串、整数写下去要从盘上原样读回 |
| `文件头那段注释不影响读` | 文件头是 Nota 自己塞的一段注释——**它不能影响读回来**。这句话看着理所当然，但它就是"往 TOML 里塞了一段自己写的东西"的那条边界 |
| `设置文件是_0600` | ⚠️ 文件里会有明文密钥，权限必须是 `0600`，**覆盖写之后还是 `0600`**。⚠️ `#[cfg(unix)]`，Windows 上不跑 |
| `坏文件当空的用而不是报错` | 手改坏的设置该表现为「回到默认值」，**不该让插件加载失败**。⚠️ 与"文件不存在"是同一档处理，但和 `settings/mod.rs` 里"文件存在却解析不了要报错"是**两回事**——见本文 §6.1 第一条 |
| `键里不许有点和怪字符` | 键只收 ASCII 词、不含点。⚠️ 因为 TOML 里 `a.b = 1` **等价于** `a = { b = 1 }`——键里带点会写进去读不回来。空键、非 ASCII 键（`模型`）都要报错 |
| `只收三种标量` | `nil` = 删掉这个键；`bool`/`integer`/`number`/`string` 收；表要报错且错误里带上「只支持」。⚠️ 复合值收下的话，插件那边的设置文件会长成它自己都不认识的样子 |
| `手改出来的复合值读回来是文本不是_nil` | 用户手改出来的数组/表：**读回来不能变成 `nil`**。变成 `nil` 的后果是插件以为"这个键没设过"，于是写回默认值把用户写的东西盖掉——**一次静默的数据丢失，而且看起来像是插件自身出了问题** |

**`lua::api::diff::tests`（13）—— AI 改动块：这是唯一会改坏用户文档的地方**

⚠️ **为什么这些值得用 Rust 单测钉**（而不是写在插件里）：改动块的解析与应用会
**直接重写用户的文档**，而它是"逐字找到那几行"才动手的——错一步就是"文档被改坏、
用户按了 Ctrl+Z 才发现"。写成 Lua 的话得先造一个宿主环境才能测；写成 Rust 纯函数，
一条 `#[test]` 就够。搬家的理由见 `docs/13` §12.2。

| 测试 | 钉住什么 |
|---|---|
| `一段普通文本加末尾一块改动` | 基本形状：正文与改动块拆开，`-`/`+` 各归各位 |
| `对不上就整体放弃并说清原因` | ⚠️ **最要紧的一条**：`-` 行在文档里找不到时**返回 `Err` 而不是改一半**。这条是"失败＝什么都没做"那条约定的回归锁 |
| `不连续的行不算数` | 要删的那几行必须在文档里**连续**。不连续就当没找到——**不许"跳着找"**，那会把不相干的两段拼在一起 |
| `只有加号就追加到文末` | 纯追加（续写那类预设靠它）。⚠️ 只有 `+` 行时**没有定位依据**，所以行为只能定成"缀到末尾" |
| `两块改动按顺序各改各的` | 多个围栏＝多处改动，逐个应用 |
| `顺序写反了也还能用` | 模型把两块改动的顺序写反时**照旧能应用**（按位置找，不按顺序依赖） |
| `坏行只数出来不当改动` | 既不是 `-` 也不是 `+` 的行：**数出来给用户看**，但**不当成改动**（面板上那句"有 N 行…忽略掉了"就是它） |
| `没有围栏就是普通文本` | 回答里没有改动块时 `hunks` 是**空表不是 `nil`**——调用方不用分情况 |
| `少写收尾围栏也认` | 模型忘写收尾围栏是常事，认下来 |
| `空改动块当没写` | 空的围栏块不算一处改动（否则会出现一块"什么都没改"的待应用改动，用户点它没有任何效果） |
| `crlf_文档也能改且不改风格` | ⚠️ CRLF 的文档改完**还是 CRLF**。不改风格是因为：换个行尾符会让整篇文件的 diff 全红，用户下一眼看到的是"整个文件都改了" |
| `纯删除和删末尾行` | `-` 行没有对应 `+` 行＝删除；删到文件末尾这种边界 |
| `删空行` | 空行也是"一整行"，照样要能逐字匹配上 |

**`paths::tests`（2）—— 插件 id 怎么变成文件名（安全用例）**

⚠️ 这两条是**安全用例，不是格式用例**：`plugin_settings_file` 的入参来自插件清单，
而清单是**插件自己带的文件**。它一旦不设防，`nota.settings.set` 就是一个任意路径写入。

| 测试 | 钉住什么 |
|---|---|
| `插件id里的路径分隔符出不了文件名` | 九个恶意 id（`nota/../../etc/passwd`、`../../x`、`a\b`、`\0`、`..`、`...`、空串…）归一之后**不含分隔符**、**不是空名**、**不是纯点的名字**。⚠️ 判据只能钉这三条**结果**，钉不了"里面含不含 `..`"——因为 `nota/../../etc/passwd` 会被归一成 `nota_.._.._etc_passwd`，它**含** `..` 但那两个点已经只是普通字符了。会出事的形状只有"含分隔符"和"整名都是点"这两种 |
| `正常的插件id原样保留` | `nota.ai`、`nota_git-2` 一个字符都不该变——变了会让老用户的设置文件找不到 |

**`document::tests`（15）—— 标题推导 + 文档表的三条口径**

| 测试 | 钉住什么 |
|---|---|
| `标题优先取_front_matter` | front matter 里的 `title` 压过正文一级标题 |
| `没有_front_matter_时取第一个标题` | 任意级别（`##` 也算）的第一个标题；**结尾的 `##` 要剥掉** |
| `代码块里的井号不算标题` | 围栏代码块里的 `# 注释` 不能被当成标题 |
| `井号后没空格严格模式不算标题` | ⚠️ 严格模式（`strict = true`）下 `#标签` **不是**标题。它是 2026-09-24 改的那条（原名 `井号后没空格不是标题`，那时只有一种口径）：**同一段文本在两种模式下的结论必须不同**，这条钉住严格那一半（回退到「未命名 7」） |
| `井号后有空格两种模式都算标题` | ⚠️ **两种口径的交点**：`# 标签` 在宽松和严格下**都是**标题。谁把宽松的正则放宽到「井号后面可有可无空白都算标题」、或者把严格的判据挪进宽松，这条就红 |
| `切换严格模式会重算标题` | **BUG 类的锁**：`set_strict_markdown()` 之后文档表里那份推导标题要**跟着变**（标签页标题是后端按当前口径算的）。⚠️ 它盯着「漏了重算」这种错——界面上的症状是「设置里改了、标签页还是旧标题」，不报错 |
| `建仓时就把标题口径定下来` | ⚠️ **2026-09-24 那个真缺陷的回归锁**：`DocumentStore::new(STRICT)` 建出来的仓里 `#标签` 不算标题，`new(LAX)` 建出来的算。它钉的是**构造函数那个参数真的落到 `derive_title` 上**——之前开机时设置到不了文档仓（会传它的构造函数没人调用），正是从这里漏过去的 |
| `取不到就回退到文件名或未命名` | 文件名（不含 `.md`）→ 都没有就 `未命名 {id}` 两档 |
| `同步相同内容不动_revision` | ⚠️ **内容没变就不涨 `revision`**。前端是去抖 300ms 推的，每次都涨会让"有没有变"这件事失去意义 |
| `同一路径只打开一份` | 重复 `open` 同一路径要返回**同一个 id**，不许开两个标签 |
| `存盘后_dirty_归零且另外存能改路径` | 存盘三件事一起钉：`dirty` 归零、内容真的落盘、"另存"要改掉 `path` |
| `没路径又没另存要报错` | 新建的未命名文档直接 `save(None)` 必须报错，不能自行猜一个路径 |
| `未命名序号不会被打字抹掉` | **BUG-9 的回归锁**：新建两份未命名文档，序号是 0 和 1；在第一份里打字（触到 `sync` 的重算标题那条路）之后，**序号仍然是 0**。⚠️ 它钉的是"序号在建文档那一刻就定死了"——如果谁改成"每次重算标题时问一下计数器"，第一份的名字会在用户打出第一个字之后自己变掉，这条就红 |
| `装载时的规范化不算用户改动` | **BUG-12 的回归锁**：`settle` 之后 `dirty` 必须是 `false`、`revision` 不涨。⚠️ 这条第一版**红过**：第一版的 `settle` 在 `text == doc.text` 时早退，而真实流程里编辑器那次规范化**已经先走 `sync` 把文本推上来了**，于是走到 `settle` 时两者已经相等、早退、脏标记没清掉。**早退那行不能加回去** |
| `未命名文档空的不脏` | 新建的文档一个字都没有时 `dirty` 就是 `false`。⚠️ 与上面那条合起来才是完整的口径：**`dirty` 是"和上次认领的干净文本比出来的"，不是"发生过 sync"** |

**`commands::workspace::tests`（4）—— 文件树的形状**

| 测试 | 钉住什么 |
|---|---|
| `认领的_markdown_后缀` | `.md` / `.MD`（**大小写要认**）/ `.markdown` 算，`.rs` / `.pd` 不算。⚠️ 这份后缀表要与 `docs/03` 一致；**`App.tsx` 打开对话框的过滤器曾经少一个 `.mdx`**（backlog 第 28 项，2026-09-22 已修——两处都补上了） |
| `文件树只列_markdown_并且目录在前` | 排序口径：目录在前、按名字（**不区分大小写**）、跳过点开头（`.git`）与非 md（`b.png`） |
| `depth_为_1_时不给子节点` | `depth=1` 时 `children` 是 `None`（**不是空数组**）；`depth=2` 才递归一层 |
| `目录读不动时报错而不是给空数组` | ⚠️ **BUG-24 的回归锁**：读不动的目录必须返回 `Err`，而且错误是那句能给人看的文案（`读文件失败`）。**吞成空数组就是 BUG-24**——界面上看起来是"这个文件夹是空的"。用例挑的是**不存在的目录**而不是改权限：权限位拦不住 root，那样这条会时灵时不灵 |

**`commands::export::tests`（5）—— 导出的落盘口径**

⚠️ 这一组**不碰 HTML**（HTML 由前端生成，见 `docs/05` §4.5）——它管的是
**落点**和**透明**这两件事。

| 测试 | 钉住什么 |
|---|---|
| `打印落点跟着文档目录走` | 有文档路径 → 落**文档自己那个目录**下的 `.nota-print.html`。⚠️ 这样定是有原因的：正文里 `![](./img.png)` 是相对路径，换个目录图片就全丢 |
| `没有文档路径就落到系统临时目录` | 未保存的新文档没有"自己的目录"，只能落临时目录（文件名前缀 `nota-print-`） |
| `标题里的分隔符会被换掉而不是拼出子目录` | `/` `\` `:` 等全换成 `-`：不换的话 `title = "a/b"` 会在用户目录里**凭空造出子目录** |
| `标题洗成空串或只剩横杠时不留下无信息也不留下隐藏文件` | ⚠️ 这条修出过一个真 bug：`清文件名("/")` 得到的是 `-` 而不是空串，于是造出一个**名字带点、又没有任何信息**的文件。判据是"空串**或者**全是横杠"都算没信息 → 用「未命名」 |
| `写出去的字节与给进来的一模一样` | `nota_export_write` 是**只透明**的接口：不补 `\n`、不改编码、不加 BOM。⚠️ 与严格模式那条口径同源（用户 2026-09-23：「如果关闭，存盘不要自动修复」） |

**`cli::tests`（4）—— `nota 笔记.md` 里那个路径怎么挑出来**

⚠️ 这一组是**纯函数**的判据（`首个要打开的文件`）：**不判存在性、也不读文件**——
挑出来的能不能读，是打开文档那条路的事。⚠️ 只认**第一个**非选项参数。

| 测试 | 钉住什么 |
|---|---|
| `只有程序自己时没有要打开的文件` | 只有 `argv[0]`、或者压根没有参数 → `None`（双击图标启动就是这种） |
| `第一个非选项参数就是要打开的文件` | 第一个不带头（`-` / `--`）的参数就是它 |
| `选项被跳过而它后面那个路径仍然算数` | ⚠️ **见到选项不能放弃**：`nota --verbose -x a.md` 里的 `a.md` 照样算数；而只给选项（`nota --verbose`）仍然是 `None` |
| `不判存在性也不读文件` | ⚠️ 路径**不存在也照样挑出来**（`/绝对不存在/的/文件.md` → `Some`）——存在性不在这一层判；空串不算路径 |

**`error::tests`（2）—— `NotaError` 落到用户眼前的那句话**

| 测试 | 钉住什么 |
|---|---|
| `io_错误翻成中文` | 四个 `ErrorKind` 各翻成一句中文（`路径不存在` / `没有权限` / `内容不是合法的 UTF-8 文本` / `那是一个文件夹，不是文件`）。⚠️ 钉的不是"翻译得漂亮"，是**用户看到的那句话是中文**——**BUG-25** 的症状正是"(中文路径) 失败：stream did not contain valid UTF-8" |
| `没见过的_io_错误保留原文` | 没见过的 `kind` **原样留着**：那句英文是排查线索，一律换成"读文件失败"就等于把它丢了。反过来这一条也钉住：翻过之后**不许再露出英文原文**，而路径必须在文案里 |

**`native_menu::tests`（6）—— 原生菜单兜底那份键位表**

⚠️ 这一组盯的是**全仓唯一一处"抄表"**：`to_native_accel` 把 `commands.ts` 里的
`Ctrl+…` 写法翻成 muda 认的 `CmdOrCtrl+…`。翻错了**不报错**，只是那一条按下去没反应——
而"按下去没反应"正是这个仓库最难发现的一种失效，所以这里测得很细。

| 测试 | 钉住什么 |
|---|---|
| `全部键位都转得出来` | 逐条核对那张**手抄**的 50 条表。⚠️ 箭头那两条是例外：`commands.ts` 写的是字形 `↑`/`↓`，**muda 不认字形**，得翻成 `Up`/`Down` |
| `手抄的表和_commands_ts_一样多` | 只挡"键位涨了、表没跟"这一种漂移。⚠️ **它挡不住"两处一起忘"**——2026-09-23 加三种编辑模式时条数 48→50，而测试当时还是绿的（表里那 48 条自洽、断言也只是常量比常量）。真要同步，回去 `grep -c "accel:" src/ui/commands.ts` |
| `ctrl_转成_cmdorctrl_而不是真的_control` | ⚠️ 直接照抄 `"Ctrl+S"` 给 macOS，菜单上画 ⌘S 而实际绑到**真的 Control 键**。断言必须**整个相等**——曾经写的 `!contains("Ctrl+")` 对一个**正确**的实现也报错（`CmdOrCtrl+S` 里本来就含这个子串），只会误导人 |
| `拿不准的一律不放行` | 认不出来就给 `None`（这条没有快捷键），**不是**猜出来的字符串；多字节键名（`Ctrl+€`）不许 panic |
| `灰掉的项不带快捷键` | ⚠️ **这是功能性的，不是风格偏好**：macOS 上禁用的菜单项照样吃自己的键位，灰着的 ⌘C 会把复制粘贴弄坏 |
| `分隔线不看别的字段` | `sep: true` 的项不吃 `label`；且 `enabled` 的**默认值必须是 `true`**——否则整份菜单全是灰的 |

**`themes::tests`（6）—— 文档主题的发现、围栏与"不许碰外壳"**

⚠️ 这一组 2026-09-23 换过一次（上一版是为外部编辑器主题兼容写的，那版作废）。
**最重要的一条是 `内置主题不碰界面变量`**，它不是普通的用例，是**一条设计约束的机器判据**。

| 测试 | 钉住什么 |
|---|---|
| `内置主题的_id_与文件名一一对应` | `BUILTIN` 表里的 `id` 真能在 `src/styles/themes/` 下找到同名文件（⚠️ 名字写错、或者 CSS 文件被改名，这条先红） |
| ⚠️⚠️ `内置主题不碰界面变量` | 逐份扫内置 CSS，**不许出现** `--ui-font-size` / `--font-ui` / `--sidebar-width` / `--dock-width` / `--toolbar-height` / `--statusbar-height` / `--zen-peek` / `--shadow` / `--nota-bridge`。**它就是「文档主题碰不到外壳」这条线的机器判据**——没有它，哪天有人在主题里加一条界面变量，谁都不会发现 |
| `内置主题都带自己的一套代码高亮` | 每份都要有 `--code-*`。⚠️ 代码块底色是主题挑的，缺了会"深底配深字" |
| `拒绝形状不对的_id` | `check_id()` 挡住 `../x`、`a/b`、空串、超长、中文——**这是文档主题唯一的围栏**，路径是拿它拼的 |
| `取一份不存在的主题要报错而不是给空串` | ⚠️ 静默降级成"没样式的裸 HTML"是这里最坏的结果，用户根本不知道是自己把文件删了 |
| `目录不存在时清单只剩内置的` | ⚠️ **"用户目录空的"不是错**——没装过任何主题的机器就是这种情况，返回的还是那六条 |

**`proc::tests`（9）—— 起外部进程那三件小事**

⚠️ 这一组是 2026-09-25 从 `slidev.rs` 的用例表里**分出来**的（连同 `proc.rs` 这个文件）：
原来那张表里的 `杀的是进程组而不是那个壳` 现在住在这里，名字也改成了 `给的是整个进程组`。
除最后一条外全是**真起进程**（`printf` / `sleep` 当夹具），没有 mock——这一层的全部风险
就在"真程序在真系统上怎么反应"。

| 测试 | 钉住什么 |
|---|---|
| `拆命令按空白分词` | ⚠️ **只按空白分词、不认引号**，而且**探测与真正起进程共用这一个拆法**——两边不同，面板就会替一条根本跑不起来的命令打包票。空命令返回 `None`（不是"跑一个空程序"） |
| `给的是整个进程组` | ⚠️ 进程链是三层（`sh` → `npm exec` → `node`），只杀 child 会留下 node 继续占着端口。`kill -TERM -<pid>` 那个**负号**是关键 |
| `环境变量优先于默认值` | 调试旋钮（`NOTA_*_CMD`）优先，其次默认值。⚠️ 只验"没设时给默认值"那半——环境变量是进程级的，另一半由各调用方自己覆盖 |
| `跑到程序自己的输出` | `Done { ok, stdout, stderr }` 那一档的基本形状 |
| `找不到程序是单独一档` | 「PATH 里没有它」必须与「跑了但失败」分开：前者该引用户去装，后者该把程序自己的输出端出来 |
| `退出码非零时把输出留下来` | 失败时**用户要看的是那个程序自己说的话**，不是一句"失败了" |
| `挂住的命令会超时而不是一直等` | 超时后**杀整个进程组**（不然界面上那个面板一直转）。⚠️ `Child::wait` 没有时限，所以 `RunOpts` 里超时是必填 |
| `标准输入喂得进去` | 正文从标准输入走（pandoc 那条路靠它），且喂完要**显式关掉**——"读完 stdin 才开工"的程序要看到 EOF |
| `文件正被别人写着时等一下再起` | ⚠️ **本批新加的那条**：自己拿着可写 fd 不放、另一条线程过一会儿放掉，把"`ETXTBSY` 是暂时的"做成确定状态。短路掉重试那行，它就如实报 `Text file busy (os error 26)`（见 §3.9） |

**`devserver::tests`（12）—— 开发服务器的机制（挑端口 / 写入口 / 探活 / 收摊）**

⚠️ 这一组**不碰真 Slidev**（第一次要下几百 MB），也**不起 GUI**：
测的都是"在本地就能做完的那几件"。端到端那条链（起进程 → 探活 → **交给插件面板里的
`frame`** → 同步 → 收摊）见 §5.7 用替身验。
📌 2026-09-25：`slidev.rs`（10 条）与 `slidev_probe.rs`（10 条）**合成这一个文件**，
「拆命令行 / 杀进程组 / 带超时跑一次」那一族搬去了 `proc::tests`（上一张表，9 条），
所以这一组是 **12 条**——⚠️ **不是把旧的两张表（10 ＋ 10）拼起来**：
合并时按"宿主这边现在还剩哪几件事"重数过，其中探测那一族的判据大半已经搬进插件了。
⚠️ 探测那一族（有/没有 `node_modules/@slidev/theme-*`、`--version` 认没认出来）
现在只留了最核心的一条 `标记目录要往上找`——**判据本身搬进了插件**
（`plugins/slidev/main.lua` 的 `describe_probe`），宿主返回的 `Probe`
**一句人话都没有**，所以"哪句话该说点什么"不在这里测了。

| 测试 | 钉住什么 |
|---|---|
| `挑出来的端口两套栈都能绑` | `pick_port()` 拿到的口子 v4/v6 上都得是空的。⚠️ Slidev 只绑 `[::1]`，而别的工具可能只占 v4——只试一套就会挑中一个用不了的口。<br>⚠️ **它带重试（连试 10 个端口），不是冗余**：这条会和机器上**别的东西**抢端口。2026-09-24 实测——`--test-threads=1` 连跑 6 次全绿，4 线程时约 **3/4 会红**（红的总是 v4 那句 `AddrInUse`），清掉当时还在跑的 `nota` + `vite` + `Xvfb` 之后，6 次全量并行跑又全绿。**机制没查清**：当时 `ss -ltnp` 只报出**测试自己刚绑上的那个 `[::1]`**，而同一容器里用 Python 验过 `[::1]:P` 与 `127.0.0.1:P` 互不影响（两种绑定顺序都成功），所以"看得见的那个占用者把它挡住了"讲不通——剩下的解释是**看不见的 TIME_WAIT**（`ss -ltnp` 只列监听者，一个还占着本地端口的 TIME_WAIT 连接照样能让 `bind` 报 `EADDRINUSE`），但没验到。<br>⚠️ **所以这条测试能钉的只有"某一次两套栈都能绑上"**：真要红，得连试 10 个端口都失败，那时 panic 里会带上每一个端口的 v6/v4 错误 |
| `入口写在项目根里` | 入口落在**文档自己的目录**（外部工具拿入口的父目录当项目根，`![](./img.png)` 才解析得对），名字按清单里的模板（`.nota-slidev-7.md`），内容**逐字**是刚写进去的那份 |
| `项目根写不进去时退回数据目录` | 未存盘 / 只读目录 → 退到数据目录（`paths::data_dir()`）。⚠️ **不报错**，这是"新建的空文档也能预览"的全部依据 |
| `没声明入口文件时不写文件` | 清单里没有 `entry`（`spec(None)`）→ **一个文件都不许写**，返回 `None`。⚠️ 这条不是凑数：`entry` 是**可选项**，没有它就不该凭空造文件 |
| `入口名字跟着文档走_不会互相覆盖` | 名字里带文档 id：两份文档先后开预览不会互相盖掉；且**点开头**（文件管理器默认不显示） |
| `启动命令的环境变量旋钮优先` | 那个变量在本测试进程里不存在 → 退回清单里那条（`npx @slidev/cli`）。⚠️ 变量名由**插件报**（`cmd_env`），不是宿主写死的 |
| `日志环只留最后几行` | 报错要能整段端给人看，但**不能无限涨**：环里只留最后 `LOG_TAIL`（30）行，且**留的是末尾那一段**（不是开头那一段） |
| `标记目录要往上找` | ⚠️ 这一条是从旧 `slidev_probe` 那边留下来的**唯一**判据：文档放在项目的**子目录**里（最常见的放法）也要认得出 `node_modules/@slidev/theme-*`。⚠️ Node 解析 `node_modules` 就是一层层往上找的。⚠️ 前缀要**逐字**匹配：`xx-theme-` 不算 |
| `没在跑的时候问什么都是空的` | 空状态四件事都不报错：`status` 给 `None`、`log_tail` 给空串、`stop` 是空操作 |
| `文档变了只刷盯着它的那一场` | 正文变了要**整份重写**入口（⚠️ 追加会让外部工具每改一次正文就多出一份幻灯片），而且**只重写盯着这份文档的那一场**——别的文档变了，一个字都不许动。⚠️ 收摊时入口文件要删掉 |
| `命令不存在时报的是人话` | 命令不存在 → `Missing`，而且 `detail` 里**要点名那句命令**，不是丢一个 `Os { code: 2 }`。⚠️ **"要点名"这条是宿主的**：具体怎么说成人话归插件 |
| `收摊之后进程真没了` | 杀的是**整个进程组**（`kill_tree`）：验完要确实核对进程没了 |

**`lang::tests`（8）—— 「这台机器现在该用哪种语言」**

⚠️ 这一族是**纯函数**，一个进程都不起。⚠️ `lang.rs` 是**唯一权威**
（`支持的语言` / `语言名` / `插件兜底` / `应用兜底` / `自动 = "auto"` 都在这儿）：
前端 `src/i18n/index.ts` 与 Lua 那两份都从它取口径——**改这里要同批看那两处**。
⚠️ **两个兜底是两个概念**（2026-09-26 拆开）：`插件兜底` 是对插件作者的要求、
`应用兜底` 是应用自己的落点。两个值今天都是 `en`，**但那是巧合、不是同一个常量**——
下面那两行表把这件事钉住。

| 测试 | 钉住什么 |
|---|---|
| `归一化` | `zh_CN.UTF-8` → **`zh-CN`**。⚠️ 环境变量里全是下划线和编码后缀，**直接拿字符串比永远匹配不上**——所以这条必须钉住 |
| `语言名和语言表一一对应` | `支持的语言`（顺序 = 选择器的顺序）与 `语言名`（**自称**，endonym）**不许有一方多出来**。⚠️ 漏一个的症状是那一项在下拉里没有名字 |
| `两个兜底都必须在支持的语言里` | **两个**兜底常量都必须真的在表里（原名 `兜底语言必须在支持的语言里`；拆成两个常量之后，名字里也写明了"两个"）。⚠️ 兜底指向一个不存在的语言 = 用户看到一片空 |
| `两个兜底是两个概念_今天恰好同值` | ⚠️ **这条的名字 2026-09-26 下午改过（原名 `两个兜底不是同一个值`），而且不能整条删掉。** 它钉的是"两个兜底**没被合并成一个常量**"：`插件兜底` 钉死 `en`（对插件作者的要求，用户点名要的，不能改），`应用兜底` 钉住"今天是 `en`"并写明**它凭什么可以再改**——2026-09-26 那天跟着前端那张英文表的覆盖面走（表当天铺满整个界面，所以它从 `zh-CN` 翻回 `en`）；📌 2026-09-28 原文翻成英语之后，**那层依赖没有了**（英语界面由构造保证完整）。⚠️ 原来靠 `assert_ne!` 钉，两者同值之后 `assert_ne!` 当场变红；**红的是值，不是那个概念**——看到它红别去删用例，先读 `lang.rs` 里那两段文档注释 |
| `匹配_精确在前_前缀兜底` | 先精确（`zh-CN`）；不中才**只往粗了走**（`zh-CN` 能匹配 `zh`，**反过来不行**）。⚠️ 方向写反了会把 `zh` 的插件文案给 `zh-TW` 的用户 |
| `有效语言_自动跟系统但不认识的落到应用兜底` | 设定是 `auto` 时看系统；系统那个不认识 → 落 `应用兜底`（**不是**落第一项）。⚠️ 名字里那个"应用"指的是 `应用兜底` 那个常量，**不是"应用语言"** |
| `有效语言_手动选的认不出就落到应用兜底` | 手选的 tag 不在表里也照样落 `应用兜底`——不报错、不给空 |
| `读语言文件_只收平的字符串` | `lang/<tag>.toml` 里**只收平铺的字符串键值**：嵌套表 / 数组 / 数字要拒。⚠️ 语言包是"一张平表"，不是通用 TOML |

⚠️ **"清单里的 `langs` 必须含 `en`"这条不在这一族**——它在
`plugin/manifest.rs::from_meta` 里（拒载时给的理由写着「英语是必须有的兜底」），
⚠️ **而且目前没有一条用例钉着它**（`manifest.rs` 的**六**条里没有这一条——2026-09-26 现数）。要动那段逻辑，
先补一条。

**`lua::api::i18n::tests`（6）—— `nota.i18n` 那四条口径**

| 测试 | 钉住什么 |
|---|---|
| `不声明langs就不协商也不提示` | 清单里没写 `langs` → 这一家**不参与协商**，面板上也不出那句「此插件不支持您的语言」 |
| `命中的语言用那一份_没命中就用英语并说一句` | 应用语言在 `langs` 里 → 用 `lang/<tag>.toml`；不在 → 用英语，并让 `ok = false`（那句提示的**唯一**依据） |
| `缺文件只退回原文_不把话说过头` | ⚠️ **`ok` 只看清单里有没有这门语言**：声明了 `zh-CN` 而 `lang/zh-CN.toml` 不在，**不算不支持**——那一份退化成"全是原文"，`ok` 照样是 `true` |
| `表里没有那条键时text给nil` | ⚠️ **缺键给 `nil`**，不是给键名、也不是给空串：插件的写法是 `nota.i18n.text(s) or s`，所以"表里少一条"只是那一条退回原文，不会整块不显示 |
| `没声明langs时lang是nil而app_lang还在` | `nota.i18n.lang` 是 `nil`（这一家不参与），而 `app_lang` **永远有值**——两个字段问的不是同一件事 |
| `文件名按规范写法找` | 找的是**规范化之后**的 tag（`zh-CN`），不是系统原样给的那个（`zh_CN.UTF-8`）。⚠️ 与 `lang::归一化` 是同一条口径的两端 |

**`lua::api::unified_diff::tests`（10）—— 「把一段 unified diff 读成两种行」**

⚠️ 订正一处想当然：这一族**不是**"从两份文本算 diff"，而是**解析**一段已经存在的
unified diff（git 的输出）。所以它的用例大半是在对付**格式本身的怪癖**，
不是算法。行怎么画（红底删除线 / 绿底下划线）在 `styles/diff.css`，两处共用
（见 `docs/04` §2.3b）。

| 测试 | 钉住什么 |
|---|---|
| `两个文件各归各的` | 一段里有多块 `diff --git` 时要分开，别把两份文件的改动混成一坨 |
| `被删掉的一行长得像文件头也不能认成文件头` | ⚠️ 最要命的一条：正文里一行**恰好长得像** `--- a/x` / `+++ b/x` 时不许当成分隔。判据是"在 hunk 里就还是正文" |
| `删掉的文件用旧路径` | 整个文件被删时 `+++ /dev/null`，路径要退回**旧**的那个，否则界面上显示 `/dev/null` |
| `纯改名用新名字` | 只改名、没有内容改动 |
| `路径后面那个制表符要掐掉` | git 在路径后面会补一个制表符，掐不干净就会带进界面 |
| `末尾没换行那行不算改动` | `\ No newline at end of file` 那个标记不是一行内容 |
| `二进制和只有模式变化都算认出来了只是没行可画` | ⚠️ **认出来了 ≠ 有行可画**：二进制补丁与"只有权限位变了"都该被识别成"这里有一处改动"，只是行列表是空的——**不能当成"没改动"** |
| `git_的二进制补丁体不当正文` | `GIT binary patch` 后面那一大段 base64 不许当正文画出来 |
| `不是_diff_的文本给空表` | 一段普通文本 → 空表（**不是报错**） |
| `没有名字的那块不画` | 拿不到路径的块不硬画一个空标题 |

**`image::tests`（25）＋ `commands::image::tests`（4）—— 插图那条链：地址怎么写、文件往哪放**

⚠️ 这两块合起来是**全仓第三大的用例族**（25 ＋ 4），值得说清它们**为什么这么多**：
`image.rs` 管的全是「算得出来、算错了也**不报错**」的东西——一条地址写成
`assets/x.png` 还是 `./assets/x.png`、名字撞了加不加 `-1`、同内容的文件复不复用、
`%20` 会不会被转成 `%2520`。这些错**不会让应用崩，只会写出用户没要的字节**，
在界面上看不出，只能靠用例钉。

📌 **整个模块没有一条用例会真的联网**：网络那一支是**注进去的**
（`落地(&计划, …, &取网络)` 那个参数），所以 `image/plan.rs` 里"下载"那一支也能离线测。

| 测试 | 钉住什么 |
|---|---|
| `网络地址只认_http_和_https` | 只看前缀（大小写不敏感）；`data:` / `file:` / `C:\…` / 相对路径**一律算本地** |
| `转义不碰中文但会收拾空格` | 空格转成 `%20`，中文**不转**（转了地址就没法看了） |
| `已经编码过的地址不会再被转一遍` | ⚠️ 这条最值钱：`%20` 再转一次就成了 `%2520`（地址从此打不开） |
| `网络地址里的问号井号是定界符不能转` | `?` `#` 在**网络**地址里是查询串与锚点、在**本地**路径里是普通字符——同一个字符两种待遇 |
| `相对路径会往上退` | 从文档目录出发算到目标的那条 `../` 路径 |
| `相对路径算不了就给空` | ⚠️ 算不出来（不同盘符等）时**给空**，不硬编一条错的 |
| `点点斜杠只加在没点开头的前面` | `assets/x.png` → `./assets/x.png`；`../x.png` **不加** |
| `五个动作各自的落点` | `.` / `assets/` / `<文档名>.assets/` / 用户那条，逐个对路径 |
| `没存盘的文档做不了复制动作` | ⚠️ **报错，不猜目录**：猜出来的目录（当前工作目录 / 主目录）会在用户下次存盘时变成一个谁也想不到的地方多出一堆图片 |
| `指定路径空着就报错不猜` | 同上，空串不悄悄退回别的目录 |
| `指定路径相对时按文档目录算` | ⚠️ 不按**进程的工作目录**算——那是应用的目录，跟用户看着的那个文件夹没关系 |
| `同内容不重复写` | ⚠️ 同内容 = 就是它，复用已有的那份，**别在用户的文件夹里堆一堆一模一样的图** |
| `名字里的路径与怪字符会被剔掉` | URL 末段里混进 `../`、控制字符、`:` `*` `?` 这类时**剔除而不报错**（"报错让用户改个 URL"毫无意义） |
| `从地址猜名字取末段或摘要` | 末段当名字；认不出后缀的（`/img/12345`）用内容摘要补一个 `.png` |
| `默认设置下什么都不动` | 动作是「无特殊操作」＋ 规则不适用时**一个字节都不写盘** |
| `优先相对路径只朝一个方向动` | ⚠️ 只有用户给的是**绝对**路径才换算；本来就是相对的**原样保留**——反过来会把用户手打的 `./img/x.png` 改成绝对路径 |
| `复制到_assets_的计划` | 计划本身就长对了（`算计划` 是纯函数，能直接断言） |
| `开关关掉就不动手` | `apply_to_local` / `apply_to_remote` 关掉时那条规则不生效 |
| `剪贴板必须落盘` | ⚠️ 剪贴板**没有"原处"**，所以动作是「无特殊操作」时退回「复制到 ./assets」——**全仓唯一一处"设置说的和做的不一样"**，界面上要专门说一句 |
| `剪贴板的后缀认不出就退回_png` | 认不出的后缀一律当 `png`（那是个封闭集合） |
| `复制之后写的是相对路径` | ⚠️ **自己弄到磁盘上的那份总是相对路径**，不看 `prefer_relative`——写成绝对等于白复制 |
| `加点点斜杠与转义在复制那一支也生效` | 三个语法偏好对"复制出来的那一份"同样管用 |
| `下载走的是注进来的那个取网络` | ⚠️ 下载那一支是**注进去的**，所以整个模块**没有一条用例会真的联网** |
| `剪贴板落的盘与同内容复用` | 同一张图粘两次：一条地址、一份文件 |
| `不落盘时一个字节都不写` | 端到端那一路的"不动"档 |
| `commands/image.rs`：`地址要真的是网络地址` | ⚠️ 命令层**再挡一次**：`kind: "url"` 但里面不是 http(s) 的，当错误处理 |
| `commands/image.rs`：`空路径不是路径` | 空串路径报错，不落到"相对文档目录的空串"上 |
| `commands/image.rs`：`剪贴板的字节要解得开且不是空的` | base64 解不开 / 解出来是空 → 报错（**不是**写一个 0 字节的文件） |
| `commands/image.rs`：`动作名字与设置里写出去的那一套一致` | ⚠️ 回前端的 `action` 字符串必须与 `settings/image.rs` 落盘用的那套 kebab-case 一模一样——不然界面按 `action` 认的那一句就永远不会出现 |
| `settings/image.rs`：`插图默认不动磁盘` | ⚠️ 默认必须是 `none`：默认值错了的症状是"用户没选过复制，文件夹里却多出一个 assets 目录" |
| `settings/image.rs`：`五个插入动作的写法是老设置也认得的那一套` | ⚠️ 2026-09-26 之前的设置文件里只可能出现 `none` / `copy-to-assets`，**加选项不该让它们读不出来**（读不出来 = 整份设置退回默认 + 启动一条提示条） |
| `settings/image.rs`：`图片设置里不许出现上传与密钥` | ⚠️ **2026-09-26 第二批改名并改了口径**：原来叫 `没有上传服务这一项`（那时上传确实没做），现在是**上传做了、但设置故意放在另一个文件里**（`~/.config/nota/image-upload.toml`，0600，装着令牌）——所以它挡的是「**把带令牌的那一组搬进 0644 的 `settings.toml`**」。⚠️ 与 `docs/10` §11.2 第二类那行是同一件事的两面，改一处要连另一处一起改 |

### 6.2 这些测试**没**覆盖什么

⚠️ "全过"不等于"哪都没问题"。**十条**已知的空白：

| 空白 | 为什么 |
|---|---|
| **`HostContext` 相关的一切** | 它要一个**真的 `AppHandle`**，构造不出来。所以 `nota.document.*` / `nota.ui.*` 发事件那几条路**没有单元测试**——这正是 `AGENTS.md` §4 那条"**别把安全边界写在 `HostContext` 里面**"的由来：写了就没法测 |
| **`HostContext` 之外的插件加载流程** | `PluginHost::discover` / `LuaPlugin::load` 都要 `HostContext`。所以"插件真能被加载"只能在 §5 开窗（或至少起 Xvfb）验 |
| **前端** | ⚠️ **2026-09-26 起这一格收窄了，但没有消失**：`tests/math-view.test.ts` 那 38 条盖住的是**纯逻辑**（源码在哪、写回哪、NodeView 收到事件后做什么），**React 组件、编辑器生命周期、CSS 一条都没盖住**——那三样仍然只靠 `tsc --noEmit` + §5 抓图 **+ §5.6 那个试验台**。⚠️ 试验台那几场里，**`#math`（physics 宏表逐条真渲染）与 `#sidebar` / `#sidebar-empty`（折叠、那颗 ×、空态那颗按钮）是唯一能"问"出结论的地方**——它们证明的是"表推得对、DOM 长对"，**证明不了**在真 Tauri 窗口里按下去真响 |
| **文档主题的限域逻辑** | `styles/doc-theme.ts::scopeDocThemeCss()`（把选择器收到 `.editor-pane` 之下、`:root`/`html`/`body` 改写成锚点、`@media` 下钻）**一条测试都没有**，而它是「文档主题碰不到外壳」这条线的全部实现。原因是前端没有测试运行器。**今天的判据是间接的**：Rust 那侧 `内置主题不碰界面变量` 只保证**内置那三套的 CSS 里没写界面变量**；"限域算法本身对不对"仍然只能靠人看版式（换主题后看外壳有没有变、编辑区有没有生效） |
| **"关掉一个真窗口"这个动作** | ⚠️ **在容器里验不了**：裸 Xvfb + 没有窗口管理器的环境里，关**任何**窗口都会让应用撞上 `BadDrawable` 直接 `abort`（**关主窗口也一样**，A/B 验过），`Destroyed` 回调根本没机会跑。详见 §5.7 第二个坑。⚠️ 2026-09-25 起"预览窗"那个案例**整个没有了**（预览不再开第二窗口），所以这一条今天泛指"将来任何真窗口的关闭路径" |
| **插件面板那整条链（含 `frame`）** | ⚠️ `HostContext` 那条空白的**推论**：`register_panel` / `nota.ui.review` / `nota.devserver.*` 全都要 `AppHandle`，所以「面板能不能真摊到编辑区」「`frame` 那块 iframe 真加载了没有」「语言对不上那一句画在哪儿」**一条单测都没有**。`PanelBody` / `panel-nodes.ts` / `ReviewPane.tsx` 是前端，而前端没有测试运行器（见上）。今天能证明的只有"宿主返回的 JSON 是合法的、有上限的"这一半 |
| **`挑出来的端口两套栈都能绑` 里那条重试** | ⚠️ 它是 2026-09-24 为了**止住并行跑时的偶发红**加的：那次现象是 v4 绑不上、`ss` 又只看得见测试自己的 v6，**真机制没查清**（猜测是看不见的 TIME_WAIT）。重试让这条测试不再对"机器上别的东西"负责，代价是**它也可能盖住 `pick_port` 真坏掉的那一次**——兜底只剩 panic 里"连试 10 个端口全失败"这句。真要看它，得在**没别的应用在跑**的机器上单线程跑（`--test-threads=1`） |
| **「真装了一份 Slidev」那一格** | ⚠️ **本仓最老的欠账**（`docs/07` 第 44 项）：不管探测还是预览，所有证据要么来自 `tools/stub-slidev.py`、要么来自"没装"那一档。`ready` 那一格**从没在真装过的机器上点过**——本机没有真 Slidev，而装它要几百 MB（`npx @slidev/cli` 一次 53.0.0 的下载）。所以"装了之后能不能开预览"这件事，仍然只有替身作证 |
| **"在真窗口里按下去真响"** | §5.6 那个试验台把快捷键的**表**验到条条不差，但它验不了 Tauri 窗口里 `keydown` 真被送达、也验不了 macOS 原生菜单真挂上去了。这两件事**目前一件都没验过**（原生菜单那份代码在 Linux 上连执行都没执行过） |
| **插图那三条入口里的「粘贴」与「拖入」** | ⚠️ 2026-09-26 新加的一格。`ui/useImageInsert.ts` 那两条路**在无头环境里根本喂不进去**：合成输入造不出真的剪贴板图片（`clipboardData.items` 里得有 `image/*` 的 file），Xvfb 上也发不出 XDND 拖放。所以"它们到底能不能用"今天**一个字都没有证据**——`image.rs` 那 26 条钉的是**算式**（给定什么输入、该写出哪条地址、该不该落盘），不是"粘贴事件收得到"。⚠️ 对话框那一条路（`ImageDialog`）**理论上能点**（它就是个普通框），但**那批也没开窗点过**——如实记在 `docs/07` 第 62 项 |

---

### 6.3 前端的测试怎么跑（2026-09-26 起，**不装任何包**）

⚠️ **本仓没有 vitest / jsdom，也不为这件事装包**——所以前端的测试是"用现成的
`esbuild` ＋ `node` 手工跑"的几份普通 TS 文件：

```sh
npm test
# 等价于 bash tools/test-frontend.sh
```

2026-10-17 起测试名册**自动扫** `tests/*.test.ts`，不再维护手抄 `for` 名单；
📌 2026-10-31 新增长尾代码语言表测试 `tests/refractor-runtime.test.ts`（5 条）：它直接钉住“导入运行层不加载 `refractor/all`、主动请求后扩展到 400 个名字”。完整名册由脚本自动发现；分享图重做后本次实跑为 **115 套 / 至少 1792 条**（`share-card` 从旧版式的 46 条改为 18 条结构与裁切几何判据）。
📌 2026-11-22 新增 `command-palette` (4 assertions) and `review-inline`
(6 assertions). The first covers menu-derived search and disabled-command
navigation; the second covers Unicode-safe inline review diff and its fallback.
The release workflow runs the release checks before packaging; `verify.yml` keeps
the routine no-native-dependency checks used on ordinary pushes.
下面保留早期逐名列表作为历史跑法。

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
mkdir -p /tmp/nota-测试
for n in math-view math-wiring math-commands math-suggest mark-hint math-input math-currency lang-icons atom-space accent chart-ticks instant-render math-delim inline-marks html-block smart-punctuation auto-correct emoji footnote toc doc-typography empty-doc-save table-input table-pipe lang-guess paste-clean url-link file-kind tree-options video-view heading-on-enter sidebar-resize status-metric source-mark modal-trap tablist-keys list-indent key-conflicts syntax-escape table-tab bar-close caret-snapshot front-matter focus-dim window-title panel-cards context-menu hints code-block-editing code-preview find select move-block link-edit panel-dock-state; do
  npx esbuild tests/$n.test.ts --bundle --platform=node --format=esm \
    --outfile=/tmp/nota-测试/$n.mjs && node /tmp/nota-测试/$n.mjs
done       # 全过退出码 0；有不过的列出名字并退 1
```

⚠️ **循环里那个名字列表是穷举的**（少了谁就悄没声地不跑谁）：2026-09-27 补进了
`chart-ticks` 与 `instant-render`——这两份此前**建好了却没人跑、也没进任何文档**
（见本节末那条 📌）。**同一天又补进了 `doc-typography`**：它也是这个毛病
（`tests/` 下有、`for` 里没有、本节那张条数表里也没有，见下面那条 📌）。
加 `tests/*.test.ts` 时**顺手把它加进这个 `for`**。

⚠️ **`tests/` 不在 `tsc` 的 `include` 里**（`tsconfig.json` 只有 `["src", "vite.config.ts"]`），
而 `esbuild` 只剥类型、**不做检查**——所以**测试文件里的类型错，日常那三道闸一道都照不到**。
新写一份时单独核一遍：

```sh
npx tsc --noEmit --strict --skipLibCheck --target es2022 --module esnext \
  --moduleResolution bundler --lib es2022,dom,dom.iterable --types node \
  --noUncheckedIndexedAccess tests/<那一份>.test.ts
```

⚠️ 三条注意：① `Cannot find module "@/…"` 是**假警**——命令行给不了 `paths` 映射
（`tsconfig.json` 里那条 `@/*`），要核带 `@/…` 的测试得临时写一份 tsconfig；
② **现存几份本来就带着类型错**（例如 `heading-on-enter.test.ts` 那句 `d.type`：
`prosemirror-view` 的类型声明里 `Decoration.type` 是私有的，运行时才挂得上），
所以它**不是闸**、也别拿它去当闸（一放上去就是一片红）；③ 它值当的地方是**新写的文件**：
2026-10-06 `find.test.ts` 当场被它抓到两处（`props.decorations` 的 `this: Plugin`、
返回类型是基类 `DecorationSource` 而没有 `.find()`）。
⚠️ **2026-10-04（右键菜单那批）补进一份**（`context-menu` **27 → 30**，`docs/04` §2.1d）：
它是**当批写、当批进名册**那一类（不是"漏了没进"）；拿 `ls tests/*.test.ts` 对过一遍，
一个不差。⚠️ 它**需要** `--alias:@=./src`、**不需要**任何 loader。⚠️ **它刻意不 import
`ui/ContextMenu.tsx`**——那个文件一路引到 `ui/Icon.tsx` 的 `import.meta.glob`，
在 node 里跑不起来；所以它的组④是**读那份源码的文本**对着 switch 逐条查。
⚠️ 同批还有一节与之配套的**目检记录**（§5.54）——**当批就开窗实拍过了**（`:98` Xvfb ＋ 隔离
`XDG_*`），四个不确定点逐条量完，顺带抓出并修掉**六个缺陷**（其中一条会毁文档：焦点没还原时
`selectAll` 选中的是**整篇正文**）。⚠️ **这一份测试也同批从 27 条长到 30 条**——多出来的那一组
钉的正是目检抓到的第一个缺陷（**输入框那一档套了菜单栏的灰名单**，于是"有实现的全选被画成灰的"）。
⚠️ 所以上面那句"目检配方"的口径变了：**§5.54 现在是"量过什么、还欠什么"的账本**，不是待办清单。
⚠️ **2026-10-04（第五轮：写作统计面板改成运动手表那套版式）补进一份**（`panel-cards`
**37**，`kind = "cards"` 那个新块的形状收窄）：当批写、当批进名册；这一次拿
`ls tests/*.test.ts` 对出来的结果是**五十一份**（其中四份不在上面那个 `for` 里，各有各的开关，
见本节末）。⚠️ 它**不需要** `--alias:@=./src`（它 import 的 `ui/panel-nodes.ts` 里那些 `@/…`，
esbuild 按 `tsconfig.json` 的 `paths` 自己解），也不要任何 loader。
⚠️ **2026-10-04 深夜再补进一份**（`caret-snapshot` **10**，`docs/07` 第 14 项新建的
选区上报那一份）：当批写、当批进名册；这一次拿 `ls tests/*.test.ts` 对出来的结果是
**四十七份**（其中四份不在上面那个 `for` 里，各有各的开关，见本节末）。⚠️ 它**不需要**
`--alias:@=./src`（它 import 的是 `@milkdown/kit/prose/*` 与 `@milkdown/kit/transformer`，
都是真包名、不走 `@/…`），也不要任何 loader。⚠️ **它是本仓第二份把真 `@milkdown/kit`
打进 bundle 的**（第一份是 `video-view`，产物 830kb、慢一点是正常的）——但它**不建 DOM**、
**不建 `Editor`**，用的是「真 `Schema` ＋ 真 `ParserState`/`SerializerState` ＋ 真 `EditorState`」，
所以还是能在纯 node 里跑。第三组那份量测（`docs/05` §5.2b）**必须**跑在这条路上，
换成手搓 schema 就量不出真序列化器的行为。
⚠️ **2026-10-04 晚补进三份**（`math-currency` **23** ／ `list-indent` **16** ／ `syntax-escape` **13**）：
前两份是第 54 项 `$` 判据 ＋ 第 47 项列表缩进那一批、第三份是第 56 项那一族收尾时加的
**序列化第七层**（`[TOC]` / `[!NOTE]` 不再被加上反斜杠）：当批写、当批进名册（不是"漏了没进"那一类）；这一次拿
`ls tests/*.test.ts` 对出来的结果是**四十五份**（其中四份不在上面那个 `for` 里，各有各的开关，
见本节末）。⚠️ 两份**都不需要** `--alias:@=./src`、也不要任何 loader。
⚠️ **2026-10-04 又补进一份**（`bar-close` **13**，第 49 项「四栏那颗就地 ×」那批新建的
"长相一致 ＋ 汇到同一个 setter ＋ 视图菜单里那一族挨着"三组）：当批写、当批进名册
（不是"漏了没进"那一类）；这一次拿 `ls tests/*.test.ts` 对出来的结果是**四十三份**
（其中四份不在上面那个 `for` 里，各有各的开关，见本节末）。⚠️ 它**不需要** `--alias:@=./src`、
也不要任何 loader——⚠️ **本批现场核过一次**：拿本节那条命令跑它 13 条全绿（它 import 了
`@/ui/commands`，而 esbuild 按 `tsconfig.json` 的 `paths` 自己解 `@/…`）。
⚠️ **2026-10-04 下午补进一份**（`key-conflicts` **21**，BUG-58 那批新建的"名单 ↔ CodeMirror 那张表"
对账测试）：当批写、当批进名册（不是"漏了没进"那一类）；这一次拿 `ls tests/*.test.ts` 对出来的
结果是**四十一份**（其中四份不在上面那个 `for` 里，各有各的开关，见本节末）。⚠️ 它**不需要**
`--alias:@=./src`（与 `for` 里那三十几份一样，esbuild 自己按 `tsconfig.json` 的 `paths` 解 `@/…`）
——本批现场核过一遍。
⚠️ **2026-10-04 深夜补进两份**（`math-commands` **35** ／ `math-suggest` **27**，用户第三条要求
「加 LaTeX 命令补全」的两层纯逻辑测试）：当批写、当批进名册；这一次拿 `ls tests/*.test.ts`
对出来的结果是**四十份**（其中四份不在上面那个 `for` 里，各有各的开关，见本节末）。
⚠️ **2026-10-04 补进两份**（`modal-trap` 9 ／ `tablist-keys` 6，第 50 项那两个新钩子的纯逻辑测试）：当批写、当批进名册（不是"漏了没进"那一类）；这一次拿 `ls tests/*.test.ts` 对出来的结果是**三十八份**（其中四份不在上面那个 `for` 里，各有各的开关，见本节末）。
⚠️ **2026-09-27 深夜又补进四份**（`slash` 49 ／ `doc-typography` 11 ／ `empty-doc-save` 8 ／ `table-input` 39）：其中**前两份此前正文里写着「已经补进 `for`」，代码块里其实没有**——这一次是拿 `ls tests/*.test.ts` 逐个对出来的（那一版是二十四份，一个不差）。⚠️ 同一条命令 2026-09-27 又对了一遍，多出 `table-pipe` 一份（二十五份）——**并且把那三条重名的尾巴（`slash` / `doc-typography` / `empty-doc-save` 各多写了一遍）清掉了**：重复写不报错、只是白跑一遍，而它正是"这一串是手抄的"的指纹。
⚠️ **2026-09-28 又补进六份**（`auto-pair` 28 ／ `lang-guess` 31 ／ `paste-clean` 25 ／
`url-link` 29 ／ `file-kind` 14 ／ `tree-options` 9）：**这六份是"建好了却从没进过
名册"那一类里最大的一笔**——它们连 `docs/09` §2 都没登记（`docs/07` §4 记过两笔：
2026-09-27 那两份、2026-09-28 的前四份），而 ⑤ 那个闸**只扫 `src-tauri/src` 与
`src`、根本不看 `tests/`**，所以它们**没有任何一道闸看着**。这一次是拿
`ls tests/*.test.ts` 与这个 `for` 逐个对出来的（对完是**三十一份**，一个不差）。
⚠️ **2026-09-28 稍后又补进一份**（`video-view` **12**）：它是新写的、当批就进了名册
（不是"漏了没进"那一类），所以这一次拿 `ls tests/*.test.ts` 对出来的结果是**三十二份**。
⚠️ 这一份**只要 `--alias:@=./src`**（它 import 了 `@/editor/video-view`，而那个模块
又拉进了 `@milkdown/kit/preset/commonmark`——这是本仓测试里**唯一**一份会把整个 preset
打进 bundle 的，产物 800 多 kb，跑起来慢一点是正常的，不是卡住了）。
⚠️ 同批做的一件事：把 `docs/09` §2 已有、而 `tools/doc-sync-check.sh` 的 `PAIRS`
**没抄过去**的 43 行一次补齐（后端 8 ／ 前端 20 ／ 测试 15）——那张表自称是
`docs/09` §2 的机读副本，实际长期只是手抄的片段，后果是 ② 那条检查**静默漏过
一整片文件**。⚠️ 补的时候**一条新映射都没编**，全部照抄 `docs/09` §2 已有的字面行
（猜映射的症状是"改 A 文件却提示 B 文档过期"，比漏报更坏——它会教人忽略 WARN）。
⚠️ **仍然没进 `PAIRS` 的还有约五十个源文件**（`src-tauri/src/diff.rs`、
`src/ui/useSession.ts` 那一批）：它们在 `AGENTS.md` §2 里登记着、⑤ 过，但 ② 管不到
——补齐它们要先在 `docs/09` §2 里定映射，登记在 `docs/07` §4。
⚠️ 这六份**都不用额外开关**（`--alias:@=./src` 也不必：esbuild 按 `tsconfig.json`
的 `paths` 自己解 `@/…`）。

⚠️ **不在上面那个循环里的有四份**，各有各的原因：

- **`share-card`**：要**多两个开关**（`ui/nota-mark.ts` 走 Vite 的 `?raw` 去读
  `src-tauri/icons/nota.svg`，还 import 了 `@/…` 别名）：
- **`heatmap`**：要 `--alias:@=./src`（它 import 的模块里有 `@/…`），但**不需要**
  `--loader:.svg=text`（不碰那枚 SVG）。
- **`focus-summary`**：同 `heatmap`，也只要 `--alias:@=./src`（2026-09-27 加；它
  import 了 `ui/useForceFocus.ts` 的 `说时长`，那个模块里带 `@/…`）。
- **`keymap`**：同 `heatmap`，也只要 `--alias:@=./src`（2026-09-27 加，与设置里
  「快捷键」那一页同批；它 import 的是 `ui/accel.ts` 与 `ui/commands.ts`，
  两个都从 `@/…` 进）。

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

⚠️ 少任何一个开关的报错都**不像**"开关没给"：漏 `--loader:.svg=text` 是
`Unexpected "<"`（esbuild 拿默认的 js loader 去解析 SVG）；漏 `--alias:@=./src`
是 `Could not resolve "…"`。⚠️ **只有 `share-card` 那一份两样都要**（它是唯一
一份 import 了带 `?raw` 的模块的）：另外三份**只要 `--alias:@=./src`**。
⚠️ 本节早先写过"**全仓只有这一份测试需要它们**"——那句话**2026-09-27 起过期了**，
现在是**四份**（`heatmap` / `focus-summary` / `keymap` 各要其中一样）。这句话留着
是因为它当初对应的判断（"`?raw` 只有一处"）本身没错，**错的只是"只有一份测试
会碰到别名"**。

**六十份、共 1529 条**（📌 **2026-10-10（插件栏记忆 / pandoc 主题 / 鸣谢那批）现数**：
**60 份一份一份跑完**（`files` 那个复算脚本：`ls tests/*.test.ts | wc -l` ＝ 60，`for` 里多加一份，`share-card` 要 `--loader:.svg=text`、`heatmap` / `focus-summary` / `keymap` 要 `--alias:@=./src`），**全部 exit=0 / 0 失败**。
⚠️ 本批只加了一份：`panel-dock-state` **44 条**（插件栏那三份凭据的记忆 ＋ 「这一页该画什么」那个纯函数；⚠️ 它的第 ⑤ 组**读 `src/ui/PluginDock.tsx` 的源码文本**对账——本仓没有 jsdom，组件那一层只能这么钉，先例是 `context-menu` / `bar-close`）。⚠️ **总数 1485 → 1529，份数 59 → 60**。
⚠️ 复算脚步见下面那条 📌 第 ⑤ 条的脚本（本轮用的就是它，逐份打印条数与 exit 码）。
**五十九份、共 1485 条**（📌 **2026-10-07 当天最晚那一批（「链接」那个框）现数**：
**59 份一份一份跑完**（`for` 里 55 份 ＋ 单列那 4 份各自的开关），**全部 exit=0 / 0 失败**。
本批只有一笔：新加 `link-edit` **34 条**（链接那一族的纯判据——`链接落点` 的三条规则
（名称空 → 用地址顶上 ／ 地址空与危险协议 → 落纯文字）／`源文链接区间` 的两端都算与
「嵌套/含空格/跨行的一律不认」／PM 层那三个区间（代码块给 `null`、**同地址的两个节点
合成一条**、行内原子占一格）／`建链接事务` 与 `摘链接事务` **真派一遍看那棵树**）。
⚠️ **总数 1451 → 1485，份数 58 → 59**；其余 58 份的读数与上一版逐份相同——但这一遍
**全部真跑过**（不是"沿用上一版读数"）。
⚠️ **解析收尾行的写法要认五种，不止两种**：`通过 N 条` / `通过 N，` / `N 过 / M 败` /
`过 N，败 M` / `N 条通过`——本仓的文档只提过前两种**语序**，本批按那个口径写统计脚本时
**55 份里有 18 份解析不出、被静默当成"0 条"**（总数一度算成 965）。教训与 `docs/07` §4
那条同族：**统计脚本先拿"每份都打印出条数"自检一遍**，别拿总数去反推。

**五十八份、共 1451 条**（📌 **2026-10-07（「选择」那批 ＋ 代码块整行剪贴）现数**：
**58 份一份一份跑完**（`for` 里 54 份 ＋ 单列那 4 份各自的开关），**全部 exit=0 / 0 失败**。
本批的账**四处**：① 新加 `select` **25 条**（选词/选句那几组纯判据：光标贴词尾、
贴句号、小数点、换行不选进去、代码块给 `null`——⚠️ **中文那几条只钉"包含关系"**，
因为分词结果**是环境给的**）；② 新加 `move-block` **20 条**（`算移动` 的计划——
列表项那一格 ／ 表格里给 `null` ／ 到边给 `null` ／ **两块不等高**时插点跟着邻块走）；
③ `key-conflicts` **21 → 19**（`故意不摘` 那份名单撤了、那两条挪进了 `撞车键位`，
名单少了两个成员——**键位只能有一个主人**）；④ `code-block-editing` **21 → 31**
（补上整行剪贴那十组：空选区按整行 ／ **末尾那一行删的是它前面那个换行** ／
有选区时交回默认 ／ 多光标的判据）。⚠️ **总数 1398 → 1451，份数 56 → 58**；
⚠️ 这一遍也顺手补了一处**名册漏记**：`code-block-editing` 从进名册起就没出现在下面
那张逐份表里（`for` 里有它，表里没有）。

**五十六份、共 1398 条**（📌 **2026-10-07 现数**：56 份一份一份跑完，**全部 exit=0**；本批的账见下面那条 📌——`math-view` 拆成 `math-view` 31 ＋ `math-wiring` 20，`find` 42 → 48。⚠️ 上一版：**五十五份、共 1392 条**（📌 **2026-10-06 深夜（BUG-67 的账）当场把 55 份全跑了一遍**（`for` 里 51 份 ＋ 单列那 4 份各自的开关），**全部 0 失败**；那一版**新加一份** `find` **42 条**（查找与替换的纯逻辑与偏移：`在文本里找匹配` 的字面量 ／ 大小写 ／ 整词（⚠️ 汉字算词字符，用的是 `\p{L}` 不是 `\w`）／ 正则与**零宽**（`^`、`a*` 一律丢，且不许卡死）＋ **`算匹配` 的文档偏移**——⚠️ **这一组就是 BUG-67 的判据**：判据一律写成 `doc.textBetween(命中.start, 命中.end)` **必须正好是用户查的那串字**（不写成"命中数等于几"：那个 off-by-one 只动"压在哪个格子上"，命中数照样对）；再往下是插件状态机（就近命中 ／ 环形走位 ／ 文档变了重算与下标夹回 ／ 清除）／ 装饰的区间与"当前"类 ／ 替换当前与全部替换（**从后往前换**那条 `reverse`）。⚠️ **对照组**：把 `算匹配` 改回 `pos + 1 + m.start` 重跑，**42 条里 16 条当场红**（含「区间必须是 `4-5`」与「`textBetween` 读出来正好是那颗字」）——所以这一份真能抓住那个 bug，不是"绿着好看"）。上一版是下面那一行「五十四份、共 1350 条」。

**五十四份、共 1350 条**（📌 **2026-10-06（第 101 项「代码块换成 CodeMirror 编辑」那批）当场把 54 份全跑了一遍**（`for` 一遍 ＋ 单列那 4 份各自的开关），**全部 0 失败**；本批**新加一份** `code-block-editing` **21 条**（`算最小改动` 的字符边界——emoji 不许被切成半个 ／ `分色` 的区间拼回去要逐字等于原文 ／ `回车续行` 的三档落点与"空括号展开"；⚠️ 它当场抓到一个真坑：`"([{".indexOf("")` 回的是 `0`，于是"光标停在一行纯空白后面"那一格会被当成"上一行以 `(` 结尾"、凭空多进一级）；⚠️ **总数 1329 → 1350，份数 53 → 54**。⚠️ 这一遍是拿 `tests/*.test.ts` 逐个 bundle ＋ node 跑出来的，`share-card` 那一份加了 `--loader:.svg=text`）：

**五十三份、共 1329 条**（📌 **2026-10-06（第 94 项「提示机制」那批）**新加 `hints` **10 条**；⚠️ 其余 52 份**没有逐份重跑**，读数沿用上一版。上一版：**五十二份、共 1319 条**（📌 **2026-10-04（右键菜单那批的**开窗口检**）只重跑了动过的那一份**：`context-menu` **27 → 30**（0 失败）——新增的「组五：这一档拿哪份灰名单」三条钉的正是目检抓出来的缺陷（**输入框那一档不该套菜单栏的 `disabledCommands`**，否则 `edit.select` 那条"有实现、点得动"的条目会被画成灰的，键盘 `End` 还会落到它的前一条上）；⚠️ **其余 51 份这一遍没有逐份重跑**，读数沿用上一版（**别把这一遍当成"整份名册又重跑过"**，本仓有过这个教训）；⚠️ **总数 1316 → 1319，份数 52 不变**；实拍账见 §5.54）：

**五十二份、共 1316 条**（📌 **2026-10-04（右键菜单那一批）当场把 52 份全跑了一遍**（`for` 里 48 份 ＋ 单列 4 份），**全部 0 失败**；本批**只新加一份** `context-menu` **27 条**（右键菜单那批的纯逻辑对账——四档分类 ／ **id 对账**（表里每一条 id 都查得到）／ **处理器对账**（点得动的每一条都有实现）／ 输入框那一档的实现住在哪 ／ 行内换格 ／ 整行灰 ／ `给行` 的形状；⚠️ 它**读两份源码文本**，不开窗、不建 DOM）；⚠️ **总数 1289 → 1316，份数 51 → 52**；其余 51 份的读数**是这一遍逐份跑出来的**、与上一版相同）：

**五十一份、共 1289 条**（📌 **2026-10-04（第五轮：写作统计面板改成运动手表那套版式）当场把 51 份全跑了一遍**（`for` 里 47 份 ＋ 单列 4 份），**全部 0 失败**；本批**新加一份** `panel-cards` **37 条**（`kind = "cards"` 的形状收窄：五个图标名与兜底 ／ `文本()` 把数写成字、表与 `null` 才丢成空串 ／ `points` 只留有限数字且留**最后** 200 个 ／ `total` 的 `null` 与"三个空串"是**两件事**）；⚠️ **总数 1252 → 1289，份数 50 → 51**；其余 50 份的读数**是这一遍逐份跑出来的**、与上一版相同）：

**五十份、共 1252 条**（📌 **2026-10-04（第 64 项 front matter 可编辑 ＋ 第 45 项外观那两格）当场把 50 份全跑了一遍**（`for` 里 46 份 ＋ 单列 4 份），**全部 0 失败**；本批**新加三份**：`front-matter` **32 条**（⭐ 它当场抓到一个老 off-by-one：文件正好停在闭栏那一行时 `前置块行数` 多数一行——`docs/07` 第 64 项）、`focus-dim` **15 条**（专注压暗那条轴的**五个名字**分居五个文件／三种语言，读源码对账）、`window-title` **8 条**（`窗口标题` 那个纯函数 ＋ `应用名` 与 `tauri.conf.json` 的 `title` 逐字相同）；⚠️ **总数 1197 → 1252，份数 47 → 50**；其余 47 份的读数**与下面那一遍逐份相同**（📌 **2026-10-04 深夜（第 14 项「选区上报」那一批）当场把 47 份全跑了一遍**（`for` 里 43 份 ＋ 单列 4 份），**全部 0 失败**；本批**只新加一份** `caret-snapshot` **10 条**（选区上报 —— 读快照 ／ 插件只报变了的 ／ **⚠️ 第三组是那张量测表**：按 markdown 偏移拼接**重建不出**光标处插入，四组真值逐条钉住）；⚠️ **总数 1187 → 1197，份数 46 → 47**；其余 46 份的读数**与下面那一遍逐份相同**（📌 **2026-10-04 晚（序列化第七层 `syntax-escape`）当场把 46 份全跑了一遍**（`for` 里 42 份 ＋ 单列 4 份），**全部 0 失败**；本批**新加一份**：`syntax-escape` **13 条**（行首 `[TOC]` / `[!NOTE]` 不被加反斜杠——分三组：该放回来的 ／ 名字不在册的一律照旧 ／ 判据的立足点「有配对定义时它根本是链接」；⚠️ **它同时把 `table-pipe` / `math-delim` / `atom-space` 三份重跑过一遍**，那条链加了一层）；⚠️ **总数 1174 → 1187，份数 45 → 46**；其余 45 份的读数**与下面那一遍逐份相同**（`for` 一遍把 41 份全跑了，0 失败）；📌 **2026-10-04 晚（第 54 项 `$` 判据 ＋ 第 47 项列表缩进那一批）当场把 45 份全跑了一遍**（`for` 里 41 份 ＋ 单列 4 份），**全部 0 失败**；本批**新加两份**：`math-currency` **23 条**（`$` 当钱不算公式——真值表 ／ 门槛 ／ Pandoc 那两条 ／ 与 `$ \LaTeX $` 不冲突 ／ "摘掉我们这一层就复现出病"的对照 ／ `create.ts` 里挂载顺序，⚠️ **它读源码文本**，不开窗）、`list-indent` **16 条**（列表缩进的五组量测——子列表那一档本来就严 ／ 缩进不是树里的量 ／ 序列化三档 3-4-5 格 ／ 逐字节往返 ／ `create.ts` 里 `strict` 没接进这条路）；⚠️ **总数 1135 → 1174，份数 43 → 45**；其余 43 份的读数**与下面那一遍逐份相同**（`for` 一遍把 41 份全跑了，0 失败）；📌 **2026-10-04（第 49 项「四栏那颗就地 ×」那一批）当场把 43 份全跑了一遍**（`for` 里 39 份 ＋ 单列 4 份），**全部 0 失败**；本批**只新加一份** `bar-close` **13 条**（四栏那颗 × 的口径——长相一致 ／ 汇到同一个 setter ／ 视图菜单里那一族挨着；⚠️ 它读**源码文本与 `MENUS` 结构**，不开窗）；⚠️ **总数 1122 → 1135，份数 42 → 43**；其余 42 份的读数**与下面那几遍逐份相同**（`for` 一遍把 39 份全跑了，0 失败）；📌 **2026-10-04（第 55 项 ②③「表格里的 `Tab`／`Shift+Tab`」那一批）当场把 42 份全跑了一遍**（`for` 里 38 份 ＋ 单列 4 份），**全部 0 失败**；本批**只新加一份** `table-tab` **58 条**（表格里的 `Tab` / `Shift+Tab`：四道闸 ／ 四种现场 ／ 加行那一段的坐标与节点类型 ／ 三种输入形状的认键——⚠️ **它同时是"单测全绿、真窗口却是坏的"那个故事的出处**，真窗口那半见 §5.48）；⚠️ **总数 1064 → 1122，份数 41 → 42**；其余 41 份的读数**与下面那几遍逐份相同**（`for` 一遍把 38 份全跑了）；📌 **2026-10-04 下午（「撤回第五格 ＋ BUG-58」那一批）当场把 41 份全跑了一遍**（`for` 里 37 份 ＋ 单列 4 份），**全部 0 失败**；本批动了 2 份、新加 1 份：`math-delim` **51 → 47**（第五格那三组撤掉，第九组改成"贴空格的 `$…$` 照旧是公式"）、`math-input` **28**（守卫二那几条改成"只剩一道守卫"，条数没变）、新增 `key-conflicts` **21**（名单 ↔ CodeMirror 那两张表对账，BUG-58）；⚠️ **总数 1047 → 1064，份数 40 → 41**；其余 38 份的读数与下面那几遍逐份相同——⚠️ **"其余 38 份沿用旧读数"这件事本批是逐份跑出来的，不是照抄**：`for` 那一遍把 37 份全跑了（0 失败）；📌 **2026-10-04 深夜（「照 Typora 改公式那三件事」那一批）当场把 40 份全跑了一遍**（`for` 里 36 份 ＋ 单列 4 份），**全部 0 失败**；本批动了 5 份、新加 2 份：`math-view` **41 → 51**（第八组：命令补全弹窗的接线）、`math-delim` **43 → 51**（第五格 `收严公式`，第九组）、`math-input` **19 → 28**（守卫二 ＋ 第四组「块公式回车才建」）、新增 `math-commands` **35**、`math-suggest` **27**；⚠️ **总数 958 → 1047，份数 38 → 40**；其余 35 份的读数与上一遍逐份相同；📌 **2026-10-04 晚（「还是会自动插入斜杠」第二报那一批）又当场把 38 份全跑了一遍**：`table-pipe` **24 → 39**、`math-delim` **23 → 43**，其余三十六份与下面那两遍的读数逐份相同；📌 **2026-10-04 这一批当场把 38 份全跑了一遍**（`for` 里 34 份 ＋ 单列 4 份），全部 0 失败；本批动了 3 份：`toc` **22 → 27**（front matter 判据合并的「二½」组 5 条）、新增 `modal-trap` **9**、`tablist-keys` **6**——其余 35 份沿用 2026-09-30 晚那一遍的数，**只有这三份是现跑的**；📌 **2026-09-30 晚当场一份一份跑出来的**；⚠️ 上一版是同一批早先那份「三十四份、855 条」，那一版把新增的 `status-metric` **10** 条算进去了，另有一笔**补账**：`heading-on-enter` 在名册里写着 **16**，现跑是 **19**——那一批 📌 自己写的是 19 条、表格里却停在 16，**两处对不上，以现跑的为准**；见本节末那几条 📌。⚠️ **2026-09-30 深夜里只有 `auto-pair` 那一份又跑了一遍**（BUG-54 二次结清，**50 → 57**），其余三十四份沿用上面那一次的数——**这一份要单独看，别当成"整份名册又重跑过"**；⚠️ **同一天再晚一些又只有 `source-mark` 这一份跑过**（BUG-57 新建，**28 条**），其余三十五份**照旧沿用上面那一次的数**——**这一份也要单独看**）：
📌 **2026-10-17 现跑**：`auto-pair` 从 **57** 增到 **63**（闭括号智能跳过、
自配对的 `_` / `~` / 反引号 / `=` 真实 schema 链路）；新增
`heading-toggle.test.ts` **5 条**（同层标题再按一次退回正文）与
`font-bundle.test.ts` **7 条**（外置 CDE 主题包的 TTF 源文件、WOFF2 运行时容器、CSS、许可与安装包隔离对账）
＋ `cde-menu-fidelity.test.ts` **11 条**（Motif pulldown 的 0px 内边距、20px 行高、
15px accelerator pad、向上弹的状态栏菜单、F10/方向键菜单栏导航、指针离开解除 armed、
子菜单 Esc 只收一层、关于窗 16px 点阵网格、代码块按钮切换，以及启动揭幕不再等待整套字体）
＋ `image-source.test.ts` **6 条**（本地图片路径解析）。
＋ `settings-export.test.ts` **5 条**（设置包 ZIP、程序/插件分开选择、敏感项、
符号链接边界与 IPC 接线）。
随后按自动生成名册复跑，当前全量前端是 **74 份 / 至少 1639 条，全部 exit=0**。
📌 **2026-10-23 现跑**：前端全集 **84 份 / 至少 1699 条，全部 exit=0**。
本轮 `smart-punctuation` **36 → 43**、`table-tab` **58 → 67**（并入普通回车），
并新增 `selection-marks.test.ts` **7 条**。TypeScript 与国际化检查同批通过；
本轮按要求没有构建安装包，也没有开窗逐键复验。
下面那行仍是早期快照，历史读数不改。

📌 **2026-10-25 现跑**：前端全集 **98 份 / 至少 1769 条，全部 exit=0**。
本轮新增 HTML 安全渲染、当前列对齐、模式切换滚动恢复、文档主题明暗选择与日志
生命周期判据；TypeScript、`cargo check --lib`、国际化、文档同步和生产构建同批通过。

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
`context-menu` **30**（⚠️ 2026-10-04 开窗口检那天从 **27** 长到 30，见本节顶上新加的那一条 📌）。
⚠️ `key-conflicts` **21 → 19**、`code-block-editing` **21 → 31**、`select` / `move-block` 是本批新增
（📌 **2026-10-07**，见本节顶上那一条；⚠️ `code-block-editing` 此前**在 `for` 里、却漏在这张表里**，本批补上）。
📌 **2026-11-04**：`code-block-editing` 实测 **41 条**，覆盖源码绝对首尾四向退出、
首块/末块自动创建空段落、CodeMirror 加载前 textarea 的块内方向移动，以及普通代码、
数学围栏、Mermaid 和 `$$` 公式块。定向浏览器场景同时验证块内中间位置不会退出。
⚠️ `link-edit` **34** 是本批新增（📌 **2026-10-07 当天更晚那一批「链接」那个框**，见本节顶上
那一条；⚠️ 跑法与 `for` 里那几十份相同——**不需要** `--alias:@=./src`、也不要任何 loader）。
📌 **2026-10-07 现数：五十六份、共 1398 条**（一份一份跑，56 份 **exit=0**；`for` 里那份数是
**五十二份**——`math-wiring` 刚加进去，它两条开关都不要）。**本批的账只有两处**：
① `tests/math-view.test.ts` 那一份 **1024 行**的测试**按职责切成两半**
（第 89 项拆 `editor/math-view.ts` 时顺带拆的；⚠️ 触因是**行数**——1024 越了 1000 那条硬线，
而它此前**一直被 ① 闸漏掉**：那时的 `find` 扫不到 `tests/`，同批把扫描面修了，它才露出来）：
`math-view` 收 **31 条**（「公式节点自己」那五组：真插件规格 / 取源码与写回 / 用户报的
那串 `$$␣` / 真插件的两条线 / NodeView 的逻辑）、新文件 `math-wiring` 收 **20 条**
（「公式之外围」那三组：`插公式块` 命令 / 序列化不给行首井号加反斜杠 / 命令补全弹窗的接线），
两份共用的地基抽成 `tests/math-fixture.ts`。⚠️ **两半加起来 51，与拆之前一条不差**
（20 ＋ 31 ＝ 51），拆完两条路各自单独跑（⚠️ 不是为了提速：两份都还是 0.1 秒上下）。
② `find` 42 → **48**（同批给 `正则写坏了` 那个新出口补的 6 条，
见 `docs/07` 第 95 项）。⚠️ 现数时又抓到一处**旧数写错**：`docs/02` 那张表里
`math-delim` 写着 **51**、现数是 **47**（不是本批动的），这一版按现数重排。
⚠️ 上一版是五十五份、1392 条（📌 **2026-10-06 深夜**现数）。
📌 **2026-10-04 下午起 `for` 里有 37 份**（历次 31 → 32 → 34 → 36 → **37**，这个数每次加文件都会变）；
⚠️ **同一天稍后（第 55 项 ②③ 那一批）又加进 `table-tab` ⇒ 38 份**（它不要 `--alias`
也不要 loader，走最普通那条路）；
⚠️ **同一天再晚一些（第 49 项那一批）又加进 `bar-close` ⇒ 那次是 39 份**（同上，两条都不要）；
⚠️ **2026-10-04 晚（第 54 项 ＋ 第 47 项那一批）又加进 `math-currency` 与 `list-indent` ⇒ 那次是 41 份**
（同上，两条都不要）；⚠️ **同一天再晚一些（序列化第七层那一批）又加进 `syntax-escape` ⇒ 现数是 42 份**（同上，两条都不要）；
⚠️ **同一天深夜（第 14 项那一批）又加进 `caret-snapshot` ⇒ 那次是 43 份**（同上，两条都不要）；
⚠️ **2026-10-04（第 64 项 ＋ 第 45 项那一批）又加进 `front-matter` / `focus-dim` / `window-title` ⇒ 那次是 46 份**（同上，两条都不要）；
⚠️ **2026-10-04（第五轮：写作统计面板那一批）又加进 `panel-cards` ⇒ 那次是 47 份**（同上，两条都不要）；
⚠️ **2026-10-04（右键菜单那一批）又加进 `context-menu` ⇒ 现数是 48 份**（⚠️ 它**要** `--alias:@=./src`、不要 loader，
走的是 `for` 里那三十几份同样的路）；⚠️ **本批把 48 份逐个跑了一遍，0 失败**——上面那个"五十二份、共 1316 条"
就是这一遍的数；
⚠️ **2026-10-06 深夜（BUG-67 那批）又加进 `find` ⇒ 现数是 51 份**（它**不要** `--alias:@=./src`、也不要
loader，走最普通那条路；⚠️ 与 `math-view` / `video-view` 一样会把 `@milkdown/kit` 打进 bundle，产物 760kb 是正常的）。
⚠️ 这一次是拿 `ls tests/*.test.ts` 与这个 `for` **逐个比**出来的（`comm` 对一遍）：除那四份单列的以外**一个不差**——
对完 `for` 里 51 份、`tests/` 下 55 份。⚠️ 同一条命令也确认了**没有重名的尾巴**（那串是手抄的，重复写不报错、
只是白跑一遍，正是"手抄"的指纹）。
下面这一段是**更早那一遍**的落点，留着当历史。
⚠️ **"0 失败"这一遍是那一次跑的三十五份全部成立**（**当时** `for` 里那 31 份 ＋ 四份单列的
`share-card` 46 / `heatmap` 20 / `focus-summary` 34 / `keymap` 54）。⚠️ **加进 `source-mark`
之后 `for` 里有 32 份**（它不需要 `--alias` 也不需要 loader，走最普通那条路），
但那 **32 份一起跑**这一遍**本批没跑**——本批只单独跑了 `source-mark`（**28 条 0 失败**），
理由与 `auto-pair` 那一次相同：**只动了一个文件就不重跑整份名册**。⚠️ **上一版那两笔红
这一遍没有出现**：那时 `heatmap` 19/20、`share-card` 45/46 各挂一条，理由是"容器里那个
Node 的 ICU 把 `8月` 格式化成 `Aug`"（这两份测的是"月份标签跟着界面语言走"）。
这一遍是**在宿主上跑的**（`npx` / `node` 都是宿主的），宿主的 locale 是中文，于是那两条
自然过了。⚠️ **所以"全绿"这句话只在宿主上成立**——进容器跑仍可能挂那两条，
而**那不是回归**（`docs/02` 早记着这一笔）。
⚠️ **上面那串是 2026-09-30 晚的数**；紧跟的这几段是**历史账**，末尾那个 793 是
2026-09-28 那一批的落点，**不是**现在的 868——留着是因为它记着每一份是怎么进来的。
2026-09-28 那一批：**657 → 793**，多出来的那 148 条
＝ 这一批新进名册的六份
（28+31+25+29+14+9=136）＋ 新写的 `video-view` **12** 条。
⚠️ 这三十二份的条数**是当场一份一份跑出来的**（全 `0 失败`），不是照抄上一版的数：
2026-09-27 这一遍 `share-card` 35→46、`accent` 14→18、`chart-ticks` 11→12、
`math-input` 16→19（`$$` 那三组新用例），另加新的两份 `math-delim` 23、
`inline-marks` 21（高亮/上标/下标/下划线，**现已 37**，见本节末那条 📌）与 `html-block` 14（块级裸 HTML ＋ 注释），
`heatmap` 20 是那一批建好之后**头一次**进这份清单；2026-09-27 的下一批又加了
`smart-punctuation` 32（智能标点）与 `auto-correct` 20（自动更正）；再下一批加了
`emoji` 32（短代码表 ＋ 补全面板）；再下一批加了 `footnote` 30（脚注的编号分配 ＋ 插入事务 ＋ 往返）；
再下一批加了 `toc` 22（目录的锚点算法 ＋ 生成 ＋ 事务）；再下一批加了 `slash` 49
（斜杠菜单：表的账 ＋ 筛项 ＋ 认查询 ＋ 采用 ＋ 插件那四条键）；**这一批加了
`focus-summary` 34**（强制专注结束后的总结：记一笔 ／ 抽稀 ／ 总结与专注率 ／
两个时刻 ／ 横刻度 ／ 造分享卡——⚠️ 它**不在上面那个 `for` 里**，跑法见本节前面对
那四份的单列），那 **34** 是当场跑出来的；**2026-09-27 深夜这一批又加了 `table-input` 39**（BUG-51：手打表格那几行在这边算不算表格行 ＋ NBSP 回归 ＋ 那道「匹配盖住整段」的闸，见 §5.36），并把 `smart-punctuation` 从 **32** 补到 **36**（横线骨架那道守卫的 4 条）——**总数 590 → 633**；**再下一批加了 `table-pipe` 24**（行首那颗多余的 `\|`，见本节末那条 📌），**总数 633 → 657**；
**2026-09-28 这一批又加了六份**（`auto-pair` 28 ／ `lang-guess` 31 ／ `paste-clean` 25 ／ `url-link` 29 ／
`file-kind` 14 ／ `tree-options` 9）——**总数 657 → 793**，六份的条数同样是当场跑出来的（**同一天稍后 793 → 805**，加的是新写的 `video-view` 12 条）
（⚠️ 六份的条数 **2026-09-28 当场跑出来是 `0 失败`**；但要说清一件事：**照本节
这份文档跑，这六份此前一次都不会被跑到**——它们不在上面那个 `for` 里、不在本节这张
表里、也不在 `docs/09` §2 里，而 ⑤ 那个闸不扫 `tests/`，所以**文档上没有任何一条
命令会执行它们**。它们此前跑没跑过、跑绿过没有，**没有记录可查**——这一批是头一次
把它们写进一个跑得出来的地方）。**同一天稍后又加了 `video-view` 12**——那一份是新写的、
当批就进了名册（不是"漏了没进"那一类），12 条同样是当场跑出来的。
📌 **2026-09-30 深夜再加一份 `source-mark` 28 条**（BUG-57「选中已经加粗的文字再按 `Ctrl+B`
会再加两颗星」那一批，875 → **903**，份数 35 → **36**；⚠️ 本批**只写这一份、只跑这一份**，
其余 35 份的条数一个没动，理由与上面 `auto-pair` 那一次相同）。
**2026-10-04 晚这一批**（「还是会自动插入斜杠」第二报：BUG-52 判据重写 ＋ 新 BUG-59 `不转义美元`）：`table-pipe` 24 → **39**、`math-delim` 23 → **43**（各自新增的组见本节末那条 📌 与 `docs/02`），**总数 903 → 958**，份数不变（38 份）——⚠️ 这一遍是**把 `for` 里 34 份 ＋ 单列 4 份一份一份现跑出来的**（全 `0 失败`），其余三十六份的读数与上一遍逐份相同。
**① 这一份测的是「选中的那一段文字本身带不带这一对定界符」，不是快捷键**：
`editor/source-mark.ts` 里那个 `试摘定界符` 是**纯字符串函数**（不 import CodeMirror、
不碰 view），输入是「整篇文本 ＋ from/to ＋ 一对定界符」，输出三路——
`null`＝**没带**（调用方照旧包一层）、`{结果:"不动"}`＝**认出来了但一颗字都不动**、
`{结果:"摘", 改动, 选区}`＝**摘掉**。三组 28 条：① 八族（`**`／`*`／`~~`／`` ` ``／`==`／`^`／`~`／
`<u>`）各拨一遍；② 嵌套/歧义一律「不动」（`***甲***`、`~~甲~~` 里套下标、`**粗体**` 里选中
`*粗体*`）；③ 边界（空选区 ／ 只有半边 ／ 跨行 ／ **拨两下回到原样**）。
**② 为什么把判断抽成单独一个文件**：`editor/source.ts` 当时 **976 行**、离 1000 硬线只剩 24 行，
`wrapSelection` 那种「就地改 view」的写法**测不了**（本仓没有 jsdom），而这条判据的难点
全在**边界**上（`***甲***` 该不该摘、拖选与双击选词是两种几何形态），
抽出来才有一条一条钉住的余地。见 `docs/09` §4 那条缝。
**③ 它证明不了什么**（文件头明写着）：没有 jsdom、没有真按键链，所以
「`Ctrl+B` 真的走到 `切换行内标记`」这一节是**读 `source.ts` 的源码文本对账**（数
`切换行内标记(view,` 出现几次、链接那一行还在不在 `wrapSelection` 上），
**不是真按了一遍**；⚠️ **开窗目检本批没做**（见 `docs/07` BUG-57 那条）。
**④ 加这一份改的还是那五处**（本节 `for` 与上面那张条数表、`AGENTS.md` §2、
`docs/09` §2 与 `PAIRS`、`docs/02`）。

📌 **2026-09-30 又加一份 `heading-on-enter` 16 条**（第 90 项「输入时先不放大」，
820 → **836**，份数 32 → **33**）——这一份是**新写的、当批就进了名册**，
`for` 循环、上面这张表、`docs/02`、`AGENTS.md` §2、`docs/09` §2 与 `PAIRS` 六处**同批都改了**
（"加一份要改五处"那条规矩的第六处是 `PAIRS`，见本节前面那段）。

📌 **2026-09-30 同一天又加一份 `sidebar-resize` 12 条**（下栏照 Typora 重做那一批，
836 → **855**，份数 33 → **34**；⚠️ 里面还含一笔**补账**：`auto-pair` **43 → 50**，
那是 2026-09-29 BUG-54 那一批加的 7 条、当时只动了那一个文件**没重跑名册**，
所以这个数在文档里一直停在 43 上。这一遍是**一份一份现跑出来的**，
`ls tests/*.test.ts` 对下来是 34 份、一个不差）。
**① 这一份测的不是拖动、是"夹宽度"与"三个 240 同值"**：`夹侧栏宽` 那七条（区间内原样／
两个边界算合法／太窄夹到最小／太宽夹到最大／小数取整／`NaN` 退回默认／夹两次幂等），
以及第一组那四条**读源码对账**的——用户拖出来的宽度这条链上有**三个"240"**
（`theme/base.css` 的 `--sidebar-width`、`SidebarResizer.tsx` 的 `侧栏宽默认`、
`appearance.rs` 的 `Default`），分居三个文件三种语言，**谁改一个另外两处都不会吭声**，
症状是"出厂宽度在冷启动之后跳一下"。
**② 为什么 `NaN` 那条是承重的**：`Math.min/max` 遇到 `NaN` **安静地返回 `NaN`**，
而 `NaN` 写进 CSS 变量等于那一格失效 → 侧栏退回 CSS 里那个 240，
**看着像"拖动没生效"，不像报错**——这正是本仓最讨厌的那种"看着好好的"。
**③ 拖动本身**（指针捕获、实时写变量、松手落盘、`col-resize` 光标）**这一份一条都没验**：
要真 React ＋ 真指针事件，本仓没有 jsdom。跑法与目检清单在 §5.40。

📌 **2026-09-30 晚又加一份 `status-metric` 10 条**（「底栏照 Typora 再改一次」那一批，
855 → **868**，份数 34 → **35**；⚠️ 里面还含一笔**补账**：`heading-on-enter` 名册里写着 16、
现跑是 19，见上面那条 📌 与本节末尾那段）。
**① 这一份测的是"一条轴上的四个名字"，不是那个菜单本身**：`Words`/`Characters`/`Lines`/`Minutes`
这四个值分居**四个文件、两种语言**（Rust 枚举 / `#[serde(rename_all)]` 序列化出来的字面量 /
`src/bridge/types-settings.ts` 的 TS 联合类型 / `ui/StatusBar.tsx` 里 `菜单次序` 的排列 ＋
`ui/useStatusBar.ts` 里读回来那个 `?? "words"`），**它们之间没有任何编译期或运行期的联系**。
三组：① 四处名字同集合 ＋ `rename_all` ＋ 结构体级 `#[serde(default)]` ＋ 字段名前后端逐字相同；
② Rust 的 `#[default]` 与接线里那个兜底**同值**（不一致的症状是"启动那一瞬间先显示另一个数、
随后自己跳一下"，不报错、只在慢机器上看得见）；③ `菜单次序` 覆盖全部四项、不重复、
**四个 i18n 键在代码里以字面量出现**、那一格与菜单共用 `四个[metric]`。
**② 第三组那条"字面量"检查拦的是一种已经发生过的坏法**：把四个键收进一张表再用
`t(表[m], 数)`，`tools/i18n-check.sh`（它扫的是字符串字面量）就再也看不见它们，
中文表里那四行被判成废键、**整个闸门 FAIL**。实测踩过一次，所以这条断言留着。
**③ 它读的是源码文件（`readFileSync`），不是 import**——与 `sidebar-resize.test.ts` 同一套，
所以**必须在仓库根目录跑**（`cwd` 一换就读不到，那条会显示成"失败"）。⚠️ 读的是
`ui/useStatusBar.ts` 而**不是** `App.tsx`：那一格 2026-09-30 晚从 App 搬走了
（1003 行越了 1000 硬线），**再搬家时这份测试要跟着改**——它报红不是误报。
**④ 它证明不了什么**（文件头明写着）：悬停那两颗真的会出现（要真指针）、点一下菜单真的
改了显示（要真 React）、菜单长得跟参考图4 一样（宽度/间距/往上弹都在 CSS 里）。
**⑤ 加这一份改的还是那五处**（本节 `for` 与条数表、`AGENTS.md` §2、`docs/09` §2 与
`PAIRS`、`docs/02`），⚠️ 本批**另加了第六处**：`tools/doc-sync-check.sh` 的 `PAIRS` 里
那两枚新图标（`nota-spellcheck-symbolic` / `nota-unfold-more-symbolic`）各占一行。

📌 **2026-09-28（「智能符号补全」那一批，`auto-pair` 36 → 43，总数 813 → 820）**：用户原话「自动补全 `*`、`[` 这种在设置中搞一个选项，**智能符号补全**。**默认为开**」。三件事同批：① `[` **从「不收」改成「收」**（进 `配对表`，另加一张只有它的 `可升级表`——`[|]` 再敲一颗 ⇒ `[[|]]`，没有它 `[[页面]]` 打不出来）；② **一个开关管整条插件**（`Settings.editor.smart_symbols`，界面「智能符号补全」，**默认开**；关掉 = `配对处理()` 返回 `[]` = 这条插件不装），它**取代了 `match_brackets` / `match_markdown` 那两条死开关**（存了值从来没有代码读过）；③ 设置页那两组并成一组一格。⚠️ 这一批**只动 `auto-pair.ts` 这一份测试**（36 → 43：第七组 5 条 `[` ＋ 第十组 2 条开关），其余 31 份条数一个没变，总数 813 → **820**；`docs/09` §2 / `docs/10` / `docs/05` §4.20c / `docs/03` §5.6d / `docs/04` §3.5 / `AGENTS.md` §2 同批跟着改了。

📌 **2026-09-28（`*` 自配对那一批，`auto-pair` 28 → 36，总数 805 → 813）**：用户那天报了两件事，
后半句是「写一个算法判断比如输入一个 `*` 自动补全另一个」。做法是在 `editor/auto-pair.ts` 里
**单开一张 `自配对表`**（里面只有 `*`）＋ 一条 `要补标记()` 判据（补一对 / 升级 / 跳过），
**没有并进 `配对表`**（并进去会让 `要跳过` / `要删成对` / `要跳` 三条同时匹配到它）。
⚠️ 这一批**只动了 `auto-pair.ts`**，别的条数一个没变；32 份的**总数**因此从 805 走到 **813**，
`docs/09` §2 / `docs/10` / `docs/05` §4.20b 同批跟着改了。

📌 **2026-09-27（设置里的「快捷键」那一批，新建 `keymap.test.ts` 54 条，512→566）**：
这一批加**两样**东西——一份新测试 `keymap`（可写回的键位文本 ＋ 覆盖表怎么叠到
菜单上），以及把 **`doc-typography` 那一份补进名册**。补的理由与 `chart-ticks` /
`instant-render` 一模一样：`tests/` 目录下有它、`for` 里没有、本节那张条数表里
也没有——**它从来就没被跑过、也没被数过**，而 ⑤ 那个闸**不扫根目录的 `tests/`**，
所以一点提示都没有。补进来之后上一版的"二十份 501 条"对不上差 **11** 条，
正是它。⚠️ 所以现在这个数（22 份 566 条）与上一版之间那 **+65** 里，
**11 条不是新写的**，是补数。

📌 **2026-09-27 晚（空文档存盘那一条，新建 `empty-doc-save.test.ts` 8 条，566→574）**：
这一份是**给一条判据配的测试**，不是给新功能配的——"空文档存盘要 0 字节"（用户当晚
拍板）从前**没有任何自动化的东西看着**，而它恰好有**两种形状**（见 §5.31 ④），
其中一种一直在往用户文件里写 7 个字节。⚠️ 它进的是**主循环**（不需要 `--alias`
也不需要 `--loader:.svg=text`：它只 import `@milkdown/*` 与 `../src/editor/empty-paragraph`）。
⚠️ **写这份测试时踩了一个坑，记在这儿省得下次再踩**：`preset-commonmark` 的
`paragraphSchema` 是 `$nodeSchema` 那个**元组**（`.node(ctx)()` 才跑得起来），
而 **`docSchema` 不是**——它是 `$node` 的产物，**它自己就是插件函数**
（`docSchema.ctx(...)` 当场 `is not a function`）。见 `tests/empty-doc-save.test.ts` 里
`跑元组插件` / `跑裸插件` 两个小助手。

📌 **2026-09-27 夜（BUG-48 那一条，`inline-marks` 21→37，574→590；同批修掉一条
"测试工装与产品链路不一致"的假绿）**：
这 **+16** 条全加在 `tests/inline-marks.test.ts` 一份里，分三处：**第五组**（手工建的
叠加文档，测"打字"那条路）8 条——那张矩阵里的嵌套组合 ＋ **半重叠**（高亮 `[0,2)` ＋
上标 `[1,3)`，中间那个字两层都有；这是一种 markdown 表达不了的形状，三组都是
"序列化器自己拆成相邻两组，且拆完稳定"）＋ 一条**如实钉住已知边界**的用例
（内容本身就是定界符时不往返）；**第二组** 2 条（配对守卫：行内节点不算边界 ＋
上游的 `strong` 也不算）；**第三组** 3 条（孤立波浪号不被转义、`~下~` 不被改写成
`~~下~~`）＋ 第四组那张矩阵的几条补全。
⚠️⚠️ **这一批最值得记的不是那 16 条断言，是它们起初为什么绿**：那份测试的
`unified()` 链**从来没 `.use(remarkGfm)`**，而产品链有（`create.ts` 的 `.use(gfm)`）——
于是三条"`~下~` 不许被改写成 `~~下~~`"的断言**测的根本不是产品那条路**，一直绿。
补上 `.use(remarkGfm, GFM选项)` 之后当场变红。⚠️ **判据：工装里 `.use(remarkGfm, …)`
喂的必须是产品那个导出常量 `GFM选项`**（`create.ts` 的 `.config()` 里
`ctx.update(remarkGFMPlugin.options.key, …)` 喂的是同一个）——两边各写一份字面量的话，
改了一边另一边不会跟着变，这份测试又成了自说自话。⚠️ 同族的前一例是 `html-block.ts`
那批（工装少一句 `.use()`，见 `docs/05` §4.14 ④），**症状一样：全绿，而产品是坏的**。
⚠️ 顺手记一条**反例**：`docs/05` §4.14 里那句"`tests/inline-marks.test.ts` **21** 条
一直全绿"是**历史陈述**（BUG-46 那次绕过了 `.use()`），**不用跟着改成 37**——
它说的是当时那个数。

⚠️ **加了新的一份要跟着改四处**：本节这个数、`AGENTS.md` §2 的 `tests/` 那一行、
`docs/09` §2 的 `tests/*` 登记行、`docs/02`（⑤ 那个闸**不扫根目录的 `tests/`**，
所以漏了不会有任何提示）。⚠️ **还有第五处，闸门管不着**：上面那个 `for` 里的名字。
⚠️ 那份"没被跑过也没被数过"的名单**今天已经出现三次**（`chart-ticks` /
`instant-render` / `doc-typography`），三次都是**加文件的人忘了这第五处**。
加完一份测试，最省事的自查是 `ls tests/*.test.ts` 与 `for` 里那串名字**对着数一遍**。

⚠️ **宿主上就能跑**（`npx` 与 `node` 都有），不需要容器、不需要开窗。
⚠️ **它跑得很快、也不写任何文件**（除了那个 `/tmp` 下的产物）。

**为什么这么写**（设计在 `tests/math-view.test.ts` 的文件头，别改：那几条是从依赖里查出来的
约定）：不建 Editor、不碰真 DOM——用一颗真 `Ctx` 把**真插件自己那份节点规格**取出来，
再用它建一颗**真的 ProseMirror `Schema`**。于是"源码在内容里还是在属性里""存盘时
`toMarkdown` 读哪一个"这两条**全是真代码在答**（真 `toMarkdown.runner`），而不是我在测试里
另写一份假设。NodeView 那一层喂 `tests/fake-dom.ts`，那个假 DOM **不实现布局与 CSS**。

⚠️ **别把它当成"以后前端都能这么测"**：能被这么测的只有**不碰 DOM 布局的纯逻辑**。
React 组件、编辑器生命周期、以及"半透明看起来对不对"这一类，仍然只能开窗看（§5）。
⚠️ **加前端测试时要跟着改的三处**：这份文件（§6 的这个数）、`AGENTS.md` §2 的
`tests/` 那一行、`docs/09` §2（`tests/*` 的登记行，⑤ 不扫根目录的 `tests/`，
所以漏了不报错——**要人记着**）。
📌 **2026-09-26 照这三处走过一遍**（第六组「插公式块」4 条进来那次）：
本文这两处、`AGENTS.md` §2、`docs/09` §2 两行（`math-view.ts` 与 `tests/math-view.test.ts`），
外加 `docs/02` 两处。**三处一处都不许漏**——漏了不会有任何提示。
📌 **同一天第二次（第七组「宽松标题」5 条，28→32→38）**：同一条路又走了一遍，
⚠️ 顺手记下这次多出来的一处——`docs/05` §2.1c 附近写着 `宽松标题显示` 的挂法，
**插件从 `$prose` 结果变成了带参工厂**（`宽松标题显示(!!readOnly)`），那儿也要跟。
📌 **同一天第三次（`#你好` 不变大 ＋ 行内 `$$…$$` ＋ 行内标记提示 ＋ 真图标 ＋ 原子后那颗空格，38→41 并多出四份）**：
`math-view` 涨到 **41**，另外四份是新建的（`mark-hint` 18 / `math-input` 16 / `lang-icons` 14 /
`atom-space` 12）。⚠️ 这一批里两份测试各钉住一条**曾经悄悄错掉的**事：`mark-hint` 那份对的是
"斜体 mark 的 id 是 `emphasis` 不是 `em`"（错了的症状是"提示不出现、不报错"），
`atom-space` 那份对的是"全仓 U+00A0 只许来自 `\u00a0` 这个转义"（别的写法会让一个不可见字符
悄悄混进源码）。⚠️ **同批 `math-view.test.ts` 的第七组换了内容**：原来钉的是 `宽松标题显示`
（把 `#你好` 按 `h1` 排版的那个装饰），那个插件 2026-09-26 被删掉了，于是那一格
换成**同一个文件里剩下那一半**——`不转义行首井号`（它此前一条用例都没有）。
⚠️ 那一组递进去的是**假的**原文处理器，所以钉的是**本函数的判据**，不是"上游行为没变"。
📌 **同一天第四次（原子后那颗空格：测试从 12 条改到 19 条，101→108）**：
这一个改动**代码先后换了三版**，前两版都被开窗实测否掉（拦在编辑器里 ⇒ 那颗空格会在
紧跟着的下一次编辑里丢掉；挂 `$remark` 插件 ⇒ **转换器一次都没被调用**，静默空操作），
第三版包的是 `handlers.text`。⚠️ **测试跟着换了两次形状**：第一版测的是 `handleTextInput`／
`handleKeyDown` 两个 ProseMirror 钩子（12 条），现在是纯函数判据 ＋ 包装那层找前一个兄弟（19 条）。
⚠️ **这三版的教训**：第二版那个 `$remark` 插件**测试全绿、`tsc` 干净、开窗不报错**，
唯独**没有被调用**——所以这一条的判据只能是**开窗打字 ＋ 读落盘字节**，跑法见 §5.22。
⚠️ 顺手把本节顶上那句 `§6 那 308 条` 改成 **317**（同一批的 Rust 计数已经涨到 317 了）。
📌 **同一天第五次（「主题色」那一批新建 `accent.test.ts`，14 条，108→122）**：
走的是同一条路（本节两处 ＋ `AGENTS.md` §2 ＋ `docs/09` §2 ＋ `docs/02` 两处）。
⚠️ **这一份有个别处没有的形状**：它 `readFileSync` 去读 `src/styles/theme/color.css`，
把**出厂那 15 对强调色的前景色**断言成 `accentFg()` 算出来的那个——也就是
**测试和一份 CSS 数据文件绑着**。这不是洁癖，是那次真逮住了东西：第一版 `accentFg`
用的是"挑对比度大的那个"（看着最合理），跑起来跟出厂配色表 **15 对里 7 对** 打架。
⚠️ 于是它的失效方式是**"改了风格批次就红"**，不是"改了这个模块才红"——见到它红
先去看 `color.css` 那 15 对，别急着改测试。⚠️ 它的**盲区**写在文件头：
**测不了 `applyTheme` 有没有真把变量写上去、也测不了设置页有没有接上**，
那两件事只有开窗看（§5.27）。⚠️ **顺带记一条环境坑**：这次 `cargo test --lib` 报
**4 failed**，全是 `/tmp/nota-settings-test-*` 的 `PermissionDenied`——上一次有人
**用 `-u 0` 跑测试**，在 `/tmp` 里留下四个属主 524288、权限 0700 的目录，
之后 `-u 1000` 的跑法全写不进去。清掉即好。**这类失败看起来完全像回归。**
📌 **2026-09-27（写作统计分享图那一批，新建 `share-card.test.ts` 34 条，122→156）**：
同一条路（本节两处 ＋ `AGENTS.md` §2 的 `tests/` 行 ＋ `docs/09` §2 ＋ `docs/02`）。
⚠️ **这一份的形状又与别的不一样**：它是**唯一**一份需要
`--loader:.svg=text` ＋ `--alias:@=./src` 的（上面单列了跑法），因为它 import 的
`ui/share-card.ts` 会一路 import 到 `ui/nota-mark.ts`，而那里有一句
`import 源 from "../../src-tauri/icons/nota.svg?raw"`。⚠️ 两条踩过的坑记在这儿：
**① `--alias:@=./src` 的值是相对路径，必须从仓库根跑**（从别处跑会报
`Could not resolve`）；**② `--loader:.svg=text` 不能省**，省了的报错是
`Unexpected "<"`——看着像文件写坏了，其实只是 esbuild 拿 js loader 去解析了 SVG。
⚠️ 这一份里几条"刻意钉住的怪口径"记在 `docs/09` §2 那行（0 个点 / 恰好 1 个点 /
四处 `text-anchor="end"` / `" Q "` 只数 `fill="none"` 那一条），改 `share-card.ts`
之前先看那一行，别把钉住的当噪声删掉。
⚠️ 它**盖不住"真存下去那张 PNG 长什么样"**——那只能开窗看（§5.32）。
📌 **同一天第二批（`chart-ticks.test.ts` 11 条 ＋ `instant-render.test.ts` 17 条，156→185）**：
⚠️ 那两个数都是**当时那一刻**的（`chart-ticks` 后来涨到 **12 条**、合集到当天收尾是 **247 条**，
以本条下面第三批那一行为准；现数见 `docs/02` §测试那张逐文件表）：
⚠️ 这两份是**建成之后一直没人登记、也没人跑**的（`chart-ticks` 是我这一批新建的，
`instant-render` 是 2026-09-26 另一批留下的）。症状很轻——**不跑也不会有人发现**：
`docs/06` 那个 `for` 里没有它们、`AGENTS.md` §2 的 `tests/` 行没有它们、
`docs/09` §2 没有登记行、`tools/doc-sync-check.sh` 的 PAIRS 里也没有它们，
于是三道闸**全是绿的**。✅ 这一批补齐了这四处，并把那个 `for` 改成穷举的那 8 份。
⚠️ **`chart-ticks` 那两份新用例钉的是一条真错过的**：`格式化数(109.5)` 曾经写成
`"11"`（去尾零的正则把**整数末尾的零**也吃了），后果是**刻度上的数差十倍**而图看着
一点没变——发现它靠的不是测试，是开窗看纵轴刻度时盯着那个数不对（§5.32）。
📌 **同一天第三批（`math-delim.test.ts` 新建 23 条，并把 `heatmap` 补进登记，185→247）**：
测的是**行内公式"用几个 `$`"**（用户 2026-09-27 拍了「保留」，机制在
`editor/math-delim.ts`，那条 ⚠️⚠️ 在 `docs/05` §4.6c）。⚠️ **这一批最值钱的不是那 23 条
本身，而是它逮住了两处"测试自己在骗自己"**：
**①** `math-input.test.ts` 里那个假 `addNode` 只收前三个参数，把第四个（`{data:{dollars}}`）
**扔掉了**——测试看着"跑了真 `runner`"，其实那一步的信息根本没出来，于是"`$$` 保留"
那条**一直失败**、看着像产品没改；补上第四个参数才对。
**②** 那个文件原来拿的是**上游**那份 `math_inline` 规格建 schema（`createAndFill` 对
陌生的属性名是**静默忽略**的），所以就算不补第 ① 条也**不会报错**——两处叠起来，
"新属性根本没被搬"这件事在测试里是完全看不出来的。
⚠️ 于是这一批把那份 schema 换成了**本仓那份**（`ctx.get(行内公式规格.key)(ctx)`），
并新加了一类的判据：**把那两个插件真的跑起来**（顶层 `await`），再拿 `nodesCtx` 里的
名单逐项对比——因为"就地替换还是挪到末尾"这件事（`extendSchema` 的两份实现不一样）
**不跑起来是看不见的**，而那正是 `math-delim.ts` 里那段注释的全部理由。
📌 **同一天第四批（`focus-summary.test.ts` 新建 34 条，247→281；全仓二十份 501 条）**：
测的是**强制专注结束后的总结**（用户 2026-09-27 点名「做一下专注模式结束后的总结
功能就是将这一次专注模式的情况显示出来，并且像心电图那样也支持导出」，机制在
`ui/focus-summary.ts`）。⚠️ **这一份的形状又是新的**：它**不在上面那个 `for` 里**，
但**也不与 `share-card` 同组**——它只要 `--alias:@=./src` 一样，**不需要**
`--loader:.svg=text`（它 import 的 `ui/useForceFocus.ts` 不碰那枚 SVG 的 `?raw`）。
于是这一批把本节顶上那句"不在循环里的有两份"改成**三份**，并把那句
"全仓只有这一份测试需要它们"标注为**过期**（见本节那一段）。
⚠️ **它钉的三件事都是"写错了也不报错"的**：① **同一秒就地更新而不是追加**
（每秒那一路上有两个来源——计时线程的广播 ＋ 命令的即时回执——撞在同一秒是常态，
追加会让曲线的横轴比真实时间密，而"多密"正是这条曲线要传达的东西）；② **抽稀取
余额大的那个**（平均一下就把"扣空／攒满"两个尖角磨圆了）；③ **专注率的分母是
「专注 ＋ 离开」**（把警报冻住那段算进分母，等于因为"警报响了"而拉低专注率，
而警报恰恰是他**回来过**的证据）。⚠️ 另有两组钉的是**文案口径**而不是算数：
卡片第三格是「**警报次数**」不是「警报」（`small` 是个裸字符串、**表达不了单复数**，
英文那边会印出 `Alarm 1 times`——真印出来过，见 §5.28 那一批），以及三格的抬头
**都是四字**（并列的三格，长短不一看着像没对齐）。

📌 **2026-09-27 深夜（BUG-51 那一条：新文件 `table-input.test.ts` 39 条，590 → 633）**：
**① 新文件要动五处**（本节那个 `for` 与它的条数表、`AGENTS.md`、`docs/09`、`docs/02`）。
⚠️ 这一次拿 `ls tests/*.test.ts` 对了一遍，才发现**上面那个 `for` 少了四份**（`slash` / `doc-typography` / `empty-doc-save` / `table-input`），已补齐。
**② 数条数不能只认一种收尾行**：二十四份里有十八份印 `通过 N 条`，`math-input` / `atom-space` / `empty-doc-save` 三份印 `N 过 / M 败`——本轮先用一种写法统计，**静默少算 46 条**（587 而不是 633），差点又写进文档。
**③ 有几份必须在仓库根目录跑**：`atom-space.test.ts` 有一条断言是 `readFileSync` 去读 `src/editor/atom-space.ts` 的源码（「U+00A0 只许来自 `\u00a0`」），**cwd 一换就读不到文件、那条会显示成「失败」**（本轮在 `/tmp` 下跑过一次，白紧张一场）。
**④ 这一份的判据只盖住「一行文字算不算表格行」**：真窗口里敲下去会不会建表是**另一条路**（`prosemirror-inputrules` 怎么拼匹配串），所以 §5.36 那半截目检省不得——BUG-51 本身就是「三十九条单测全绿、真窗口一动不动」。

📌 **2026-09-27（行首那颗多余的 `\|`：新文件 `table-pipe.test.ts` 24 条，633 → 657；同批 Rust 505 → 559）**：
**① 新文件要动五处**，照旧（本节那个 `for` 与它的条数表、`AGENTS.md` §2、`docs/09` §2 与 `PAIRS`、`docs/02`）。
⚠️ 顺带**把那三条重名的尾巴清掉了**（`slash` / `doc-typography` / `empty-doc-save` 在上面的 `for` 里各多写了一遍）——重复写不报错、只是白跑一遍，而它正是"这一串是手抄的"的指纹。
**② 数条数这一遍又栽了一次，症状与上次不同**：本轮先按 `通过 N 条` 数，得到的是 **488 而不是 657**——两种错叠在一起：`tail -1` 取到的是收尾行里**第二个**数字（`通过 24 条，失败 0 条` 的 `0`），而这一遍的收尾行有**三种**写法（`通过 N 条，失败 0 条` ／ `通过 N，失败 0` ／ `N 过 / M 败`）。⚠️ **靠谱的读法：只看最后一行非空输出，取它的第一个数字**——三种写法都成立（复算脚本见下面那条 📌 第 ⑤ 条）。
**③ 这一份的判据收得极紧**（病根是行首 `|` 前面那颗反斜杠，来自上游 `mdast-util-gfm-table` 的 unsafe 表）：只有"这一段物理上只能占一行"时才把反斜杠**去掉**（⚠️ 说反了就等于"只给单行段落补反斜杠"，正好是病根；2026-09-29 改），`tableCell` 里一律不动——理由与残留写在 `src/editor/table-pipe.ts` 文件头，⚠️ **测试里必须自己把 `mdast-util-to-markdown` 的 `defaultHandlers.text` 传进去当"原文"**，不传等于连上游的转义一起省了，会造出"格子被劈成三格"的假象（这一次真踩了，见 `tests/table-pipe.test.ts` 文件头第 1 条）。
**④ 四道闸不含 `cargo test`——这一条今天真出了事**：把界面词统一成「拓展」时，`src-tauri/src/lang.rs` 里一条 `#[test]` 的断言消息把**变量名**（`插件兜底`）也一起改成了 `拓展兜底`，于是 `cargo test --lib` **编不过**（`cannot find value 拓展兜底 in this scope`），而四道闸（两条 `tsc` ＋ `i18n-check` ＋ `doc-sync-check`）**全绿**——它们一条都不碰 Rust。⚠️ **改了带 `#[test]` 的 Rust 文件，就必须自己跑一次 `cargo test --lib`**，别等提交前。
**⑤ 复算条数的脚本**（本轮现场用的，纯 `bash` ＋ 现成的 `esbuild`，不装包）：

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

📌 **2026-09-30（第 90 项：`heading-on-enter.test.ts` 新文件，**当天改过两轮**，最终 19 条；份数 32 → 33，总数 820 → 839）**：
**① 这一份测的是「扫描 ＋ 装什么装饰」，不是插件本身。** 最终这 19 条分四组：**扫哪些
区间**（`算装饰条目(doc, strict)`，按位置断言）／**已经是标题块的不再进装饰**（这一条
就是"写完了没有"的全部判据）／**严格档不许认 `#你好`**／**所有条目一视同仁**套同一个
类名。⚠️ 只读文档、不碰视图，所以不需要真编辑器；但**要一份真 Schema**
（`doc/paragraph/text/atom/heading` ＋ `strong` 标记），判据是按位置算的，拿假对象糊不过去。
⚠️ **也正因为不碰视图，"回车真的成块了、真的开出了下一段"它证明不了**——那个函数要一份
真 `EditorView`，只能开窗量，见 §5.39。
**② 这一天两轮的落点完全不同，别混**：第一轮（09-29 晚报那句「输入时，先不放大」）测的是
"正在写的那一段先不放大"（`待装饰` 里有 `待成块`/`级数`、`建装饰集` 收一个 `正在写的段`
参数）；第二轮用户那句「**类似 `# 你好`。就是不回车只是显示加粗，回车变成标题。**」把那条
路整个推翻（`docs/05` §4.9c），测试跟着重写——`待装饰` 瘦成 `{起, 止}`、那个参数没了、
类名只剩一个。
⚠️ **两个坑第一轮踩过、第二轮还在**：`.join()` 默认拿逗号连（断言里写的是空格，所以
一律 `.join(" ")`）；以及**别把两档的判断写在同一个断言里**（一旦写错，另一组也跟着红，
看着像两处 bug）。
⚠️ **第一轮那条 `#   标题` 的结论这一轮反了**：那时按本地的 `/^(#{1,6}) /` 算"多出来的
空格算正文"（于是"正文从第 3 位起"）；现在判据换成 `atx.ts::atxPrefix`（`\s*` 贪婪），
**三颗空格整段算前缀**，正文从第 5 位起。旧稿的结论别照抄。
**③ 这一份是"加一份要改五处"的又一例，两轮都改了**（本节 `for` 与条数表、`AGENTS.md` §2、
`docs/09` §2 与 `tools/doc-sync-check.sh` 的 `PAIRS`、`docs/02`）。⚠️ 顺带把本节 `for`
循环里那串名字又对了一遍（`ls tests/*.test.ts` 逐份比），对完是 **33 份**——四个要额外
开关的（`share-card` / `heatmap` / `focus-summary` / `keymap`）不在 `for` 里，各有各的
单列命令。
**④ 真窗口那一遍见 §5.39**——⚠️ 那一节的六帧是**第一轮**拍的，其中 ⑤ 那一步的判据已反，
**第二批没有重拍**（节首那段警告写着哪几帧还能用、以及新长相加了哪一步还没量的）。

---

## 7. 提交前

`docs/09` §6 那张表就是本节，**四条都过才算做完**：

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
bash tools/doc-sync-check.sh                                          # 文档同步 + 行数上限
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test          # §6
podman exec -u 1000 -w "$PWD" tauri-dev npx tsc --noEmit
podman exec -u 1000 -w "$PWD" tauri-dev npx vite build
```

⚠️ **前三条过了不代表性对。** `doc-sync-check.sh` 是启发式的，只抓结构性漂移
（行数、mtime、引用是否存在），**抓不到"文档里的语义写错了"**。它筛不出来的那几类
列在 `docs/09` §5。

### 5.30 ⚠️⚠️ 前端走的是**开发服务器那条 URL**，不是 `dist/`（2026-09-27 晚更正）

⚠️ **本节 2026-09-26 写错过一次**——原来那句是「直接跑二进制吃的是 `dist/`，改了前端就必须
`npm run build`」，**结论是反的**。当时那件事本身没记错（改完 `src/` 里的东西、重启实例，
行为一点没变），错的是**归因**。下面按 2026-09-27 晚在真窗口上量到的三条判据更正，
**错的那句留在本节末尾，免得下次又照着它推**。

**症状**：改完 `src/` 里的东西，重启实例，**行为一点没变**。看着像"代码写错了"，
于是去改代码——改得更错。当时连着布了三个探针（一个 `getMarkdown` 早退、两个
序列化分支），**一个都没出现在产物里**，才回头去查这件事。

**根因：真正的开关是一个 Cargo 特性，不是构建档位**——`custom-protocol`：

- `tauri-2.11.6/build.rs`：`let dev = !has_feature("custom-protocol"); println!("cargo:dev={dev}")`；
- `tauri-build-2.6.3::is_dev()` 读的就是这个 `DEP_TAURI_DEV`；
- `tauri::is_dev() = !cfg!(feature = "custom-protocol")`；
- `manager/mod.rs::get_app_url`：`#[cfg(dev)]` 走 `devUrl`，否则才轮到 `frontendDist`、再兜底 `tauri://localhost`。

⚠️ **本仓 `src-tauri/Cargo.toml` 里根本没有 `[features]` 段**（`strings` 也能佐证：编出来的
二进制里带着 `http://localhost:5273`）⇒ `custom-protocol` 永远不亮 ⇒ `cfg(dev)` **恒真**
⇒ **调试版和 `--release` 版都去连 `devUrl`**，**跟 `dist/` 没有一点关系**。

**当场可复现的三条判据**（都只读）：

```sh
ss -tnp | grep 5273                             # 实例的 WebKitNetworkPr 与 [::1]:5273 是 ESTABLISHED
curl -s http://localhost:5273/ | head -5        # 回来的是 dev HTML：里面看得见 /@react-refresh、/@vite/client
grep -o 'assets/index-[^"]*' dist/index.html    # dist/ 那份引用 /assets/index-<hash>.js，与上面不是同一个文件
```

⇒ **裸二进制要能起来，vite 必须在 5273 上听着**（`vite.config.ts` 的 `strictPort: true`
钉死这个端口，`package.json` 的 `"dev": "vite"`）。**不是**"必须 `npm run build`"。

⚠️ **那 2026-09-26 那次是怎么坑的？** 当时布的三个探针在 `dist/assets/*.js` 里一个都没有——
**那只证明"构建从没跑过"**，证明不了"屏幕上那个旧行为是旧包造成的"。当时那件事的成因到
今天也没再复现，所以**别再拿"吃 `dist/`"去解释任何一次"改了没生效"**（下面那条
`tsc` 拦构建倒是真的，先查它）。

**仍然成立的那一半（`tsc` 能把整条构建拦下）**：`npm run build` 的脚本是 **`tsc --noEmit && vite build`**。
`tsc` 失败 ⇒ **`vite build` 根本不跑** ⇒ 退出码非 0、`dist/` 时间戳一动不动。
当时摘掉一行 `.use(...)` 却忘了摘对应的 `import`，`tsc` 报 TS6133（声明未使用），
**整条构建被拦下**，而屏幕上只看到"构建失败了"几个字，
`dist/` 还是上一版——于是"A/B 实验"的两侧跑的其实是同一份代码。

**自检（养成习惯）**：

```sh
curl -s http://localhost:5273/ | grep -c '@vite/client'   # 1 = dev 那份在听着，屏幕上就是它
npm run build                                             # 类型闸门 ＋ 打包产物（发布/打包才需要）
```

`package.json` 用 override 把传递依赖 `source-map-js` 固定到 **1.2.2**，修掉事件循环
DoS 高危项。`npm audit` 仍有 6 条 low，来自 KaTeX / Mermaid / remark-math；上游暂无
无破坏升级路径，不能为了清零强行升大版本。

**2026-11-07 single-instance transport:** the old `\0nota-mcp\n` session frame
was removed together with the public `--mcp` entry. The Unix socket now carries
only path frames. Authenticated developer access uses Host Control on a separate
HTTP listener.

**2026-11-08 Chromium geometry smoke:** `NOTA_E2E_ONLY='language picker'
npm run test:e2e` mounts a real code block and compares the language picker's
`getBoundingClientRect()` against the painted code-block bottom edge. This is
the focused WebView2-equivalent check for the Windows-only detached-picker
regression. Result: **1/1 passed**; the top gap was within the 1.5px tolerance.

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

⚠️ 想确认"屏幕上那一版是不是我刚改的"，**看 5273 那个 URL，别去翻 `dist/`**。
反过来，想确认"打包产物里有没有我这一版"，才看 `dist/` 与 `npm run build` 的退出码。

⚠️ **本节原来那句错的**（留着当反例）："**直接跑二进制 = 认准 `dist/`**，想省掉构建就
只能用 `npm run tauri dev`"。真相是反的：**裸二进制连的就是 dev URL**，所以
"vite 没在 5273 上听着"才是它起不来/白屏的原因，而不是"没跑 `npm run build`"。

### 5.31 验「空段落不写 `<br />`」与「标题行首退格」（2026-09-26 第二轮）

这两条都要**在编辑器里真的敲**，不能拿现成的文件去开——理由如下。

**① 空段落**

⚠️ **反例陷阱**：拿一个内容是 `甲\n\n<br />\n\n乙` 的**文件**去打开再存盘，
是**测不出来**的——解析侧的 `remarkPreserveEmptyLinePlugin` 在装载时就把那行
`<br />` 摘掉了，文档里根本没有空段落。**必须在编辑器里敲出来**：

```sh
xdotool type "甲"; xdotool key Return; xdotool key Return; xdotool type "乙"
xdotool key ctrl+s
od -c <文件>          # 期望 甲\n\n乙\n —— 出现 <br /> 就是没生效
```

**② 空文档这一侧同样要验**，而且**要看分屏右栏**：

```sh
: > 空.md             # 真正的 0 字节（新建文档就长这样）
# 打开它，看右栏
```

- 右栏显示「Write your Markdown here…」= 正常；
- 右栏**停在「正在准备编辑器…」**（可能只剩残影）= **序列化崩了**。
  ⚠️ 这个故障**不弹错误框**、左栏还是好的，只在右栏露馅——只看左栏会漏掉。
  它对应的堆栈是 `mdast-util-to-markdown` root handler 的
  `undefined is not an object (evaluating 'node.children.some')`。
- 再敲一个字、删掉、`Ctrl+S`：文件应当是 **0 字节**（不是 `<br />`）。

**③ A/B 的正确做法**（这一批踩过两次坑）：

摘 `.use(X)` 时**必须同时摘掉 `X` 的 `import`**，否则 `tsc --noEmit` 报 TS6133
把整条构建拦下，`dist/` 不动，A/B 两侧变成同一份代码（详见 §5.30）。
**每次改完先看 `dist/assets/index-*.js` 的时间戳变了没有**，再启动。

**④ ⚠️⚠️ 「空文档存盘」有**两种形状**，②里那条判据只管住了其中一种（2026-09-27）**

用户 2026-09-27 拍板：**空文档存盘要落 0 字节**。而 ② 那句"敲一个字、删掉、`Ctrl+S`
应当是 0 字节"只覆盖了下面第一条路，另一条一直是 **7 字节**：

| 空文档长什么样 | 走到哪条 | 从前落盘 | 现在 |
|---|---|---|---|
| 段落**自己就没有孩子**（**新建文档**就长这样，或整篇只有一个空行） | `empty-paragraph.ts` 那个"保镖"占位 | **`<br />`＋换行＝7 字节** | **0 字节** |
| 段落里有一颗**空文本节点**（敲了字又退格删掉） | 正常那条 `state.next()`（段落被跳过） | 0 字节 | 0 字节 |

⚠️ **7 字节会露在界面上**：状态栏因此读「1 words **7** characters 2 lines」
（字符数是按正文算的，说明它真的进了文档）。2026-09-27 开窗那一轮就是这么发现
`docs/07` 里挂着的那条待拍板项的。**修法一个字符**：占位节点的值 `"<br />"` → `""`
（`empty-paragraph.ts`，那里写着为什么不能改成"什么都不加"——那样当场抛
`Cannot read properties of undefined (reading 'some')`）。

**这么验**（两条腿，都要走）：

```sh
# ① 不开窗：新增的 tests/empty-doc-save.test.ts（8 条，跑法见 §6.3）
#    两种形状 + "一个 <br /> 都不许漏出来" + "空文档序列化不抛错" 都钉在里面
# ② 开窗：新建文档 → 直接 Ctrl+S → od -c 那个文件 → 期望空（0 字节）
#    再看状态栏：不该再出现「1 words 7 characters」
```

摘 `.use(X)` 时**必须同时摘掉 `X` 的 `import`**，否则 `tsc --noEmit` 报 TS6133
把整条构建拦下，`dist/` 不动，A/B 两侧变成同一份代码（详见 §5.30）。
**每次改完先看 `dist/assets/index-*.js` 的时间戳变了没有**，再启动。

### 5.29b 验「写作统计」的「一轮」（2026-09-26 第二轮，**无头 ＋ 开窗各一遍**）

用户第二轮的原话：「心电图参考运动手表的运动记录。有一个开始、暂停、终止。」
这一批把插件从"面板开着就一直跑"改成**显式的四个状态**（`idle` / `running` /
`paused` / `done`），面板上多出「开始记录 / 暂停 / 继续 / 终止 / 再来一轮」五颗按钮。

**① 无头那一遍（主力）——`tools/stats-state-test.lua`**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev lua tools/stats-state-test.lua
# → ALL PASS（203 条断言，几毫秒）
#   ⚠️ 断言数**脚本自己报**（2026-10-07 起：末尾那行 `ALL PASS（N 条断言）`）。
#   组数仍然是数出来的：`grep -c '^-- ('`。以前连断言数也得数（`grep -c '^  ok'`），
#   而"数法"每批各不相同——同一天两处写下的数就对不上过，所以改成让它自己报。
```

⚠️ **必须从仓库根跑**（脚本按自己的位置算路径），而 2026-09-27 插件拆出
`plugins/stats/ticks.lua` 之后，脚本开头多了一行 `package.path`：宿主那个 `require`
是**沙箱里**的（只在插件自己目录里找），而这里跑的是**真的 Lua `require`**，不自己
加搜索路径就会报 `module 'ticks' not found`。同一处还清掉了 `package.loaded.ticks`
——沙箱里每加载一份插件就是一份新的 Lua（`lua/mod.rs` 一次 `硬化的_lua()`），
缓存本来就不跨实例，不清的话第二份实例会拿到第一份那个已经绑好译文的模块。
⚠️ 2026-10-04 一天里插件拆了两刀（面板改版的 `cards.lua`、Δt 那一格的 `share.lua`），
所以那份清缓存清单现在是**五行**（`ticks` / `long` / `ledger` / `cards` / `share`）
——⚠️ **每拆一份 `.lua` 就要回来加一行**，漏了它的症状是"两份实例互相串味"
（`T` 的桩被别人绑走）。

⚠️ **为什么主力是它而不是开窗**：这一批的行为全在"**时间怎么走**"上，而
`GAP_MS`（15 秒断档）与 `MIN_SPAN_MS`（10 秒不出数）两条分支**靠手点摆不出来**
——那得掐着秒表点。桩掉 `nota` 之后时钟由测试自己推，每条分支都能精确摆到。
它覆盖：四个状态的按钮、本轮字数/时长的累加、**换文档自动暂停**、
**暂停期间打字不算**、**断档只累加不落点不算峰值**、终止结算、
`done` 不再累加、再来一轮清零、以及**暂停时大数字冻住**。

⚠️⚠️ **桩里那句 `i18n.text` 从前一律返回 `nil`**（插件那条 `T()` 拿不到译文就退回
原文），所以断言里写的是中文——而 2026-09-28 插件翻成"**代码里写英语原文、中文进
`lang/zh-CN.toml`**"之后，`T()` 退回的是**英语**，那些中文断言于是**整份静默烂掉**
（**67 条 FAIL**，一直没人发现：它不在那四道闸里）。**2026-10-04 改成桩真读那张表**
（`read_lang()` 解析 `"原文" = "译文"` 行）：断言里的中文从此同时是两件事的证据——
"这句原文在表里"和"译文就是这句"。⚠️ 反过来说：**改文案（英语原文或译文）必须同批
改这个测试**，而且**表里少一条这里当场红**。

⚠️⚠️ **它当场抓到一个开窗看不出来的 bug**：大数字在暂停时本该冻住，第一版写成
"算得出就用算的"，而暂停期间样本一个都没删、滑动窗口又按 `now` 算，于是那个数
在用户眼皮底下自己往下掉（开窗实测 69 → 53，还在降）。开窗那一帧看着"正常"
——**这种 bug 只有把两条时间线摆开才看得见**。测试第 (10) 段就是它的回归测试。

**② 开窗那一遍（管"画得对不对"）**

跑法同 §5.29（隔离 `XDG_*` ＋ Xvfb :95 ＋ `import -window root`）。这一遍要看的是
无头测试管不到的东西：**布局、文案、按钮的样子**。四个屏各截一张：

⚠️ **2026-10-04 那四屏已经作废**（版式整块换掉了，见下），现在的四屏是：

| 屏 | 该看到什么 |
|---|---|
| `idle` | ① **「长期记录」那张热力图 ＋ 那句人话**（⚠️ 2026-10-07 起**空账本也照画**：一整片空格子 ＋「最近 8 周，你在 0 天里写下了 0 个字」——以前没账就整块不发）② **四行小字，全是 0**（本轮写了 0 字 / 记录时长 0 秒 / 峰值速度 0 字/分钟 / 速度窗口 最近 N 秒）③ 一句「还没开始。按「开始记录」，这一轮写了多少字、用了多久、什么速度，就都算起来了。」④ **一颗**蓝色的「开始记录」⑤ **「写作记录」那张本轮卡在，大数写 `0`、曲线是空的**（小字「本轮 · 0 字 · 0 秒」）⑥ 底下那行「整份文档 N 字」⑦ 最后那行灰字「只在面板开着的时候记录。」⚠️ **①②⑤ 是 2026-10-07 加的**（用户两句原话：「默认手表界面哦」＋「"长期记录"也要默认显示哦」）：这一屏以前只有一句说明 ＋ 一颗按钮，现在**和跑着时是同一块表盘、只是所有数都是 0**（真手表开机也是 00:00） |
| `running` | ① 热力图 ② 三行小字（本轮写了 / 记录时长 / 峰值速度）③「暂停」＋「终止」④ **三张卡**：本轮（大数＝最近 **Δt 秒**、卡里一条**逐秒**窄曲线）／今日／长期 ＋ 底下那行汇总 ＋「制作本轮分享图」「制作今日分享图」 |
| `paused` | 同上，但本轮那个大数**定住不动**，多一行「已暂停。这期间打的字不算进这一轮——按「继续」接着算。」，开关变「继续」 |
| `done` | 本轮那条卡的大数换成**整轮**平均、卡里的曲线换成**整轮每分钟**那一条，开关变「再来一轮」，「终止」消失 |

⚠️ **判据是"一条记录一个圆角框"**：三张卡的外框、圆角、左边那颗圆图标（本轮＝秒表／
今日＝日历／长期＝格子）与底下那行汇总，都是这一批新加的东西——**无头测试一条都
测不到它们**（它只看字段），所以这一遍必须开窗。

⚠️ **点按钮只要坐标对，不需要焦点**（鼠标事件按坐标派发，§5.10）；但**打字要焦点**，
而且**输入法那三个变量一个都不能少**（§5.11 陷阱三），否则 `xdotool type` 打进去的
中文会被 `fcitx5` 吃掉。

⚠️ 窗口位置每次起都可能不同（这一次是 `150,70`）。**页签/按钮的中心先量再用**：
把截图裁一条放大（`magick 截图.png -crop 300x34+X+Y +repage -scale 400% 出.png`），
照着眼点。这一批第一次点页签就是**点在两颗页签之间的空白上**，看着像"点了没反应"。

⚠️ **曲线在"一个采样点都没有 / 跨度是 0"时是一条压在中线上的横线 ＋ 底下一块
面积填充**（`PanelBody.tsx` 的 `跨度 > 0 ? … : 0.5` —— 那是刻意的："一直平着"
不能画成"掉到零了"）。初看像"涂了一整块粉色"，**去改之前先读那一段注释**。

---

### 5.29c 验「Δt 速度窗口」那一格（2026-10-04 第六轮，**两遍都跑完了**）

用户原话：「统计打字速度，不要统计全局的，应该统计某一个德尔塔 t 内的打字数量。
这个德尔塔 t 可以在拓展的设置页面更改，默认为 5 秒。应该是一个托条，从 1 秒到 1 分钟可选。」

这一批改的是**大数字往回看多久**：原来写死的 60 秒换成一格设置（宿主画在
「设置 → 拓展」那一页上的滑杆）。**无头那一遍与开窗那一遍都跑完了**（见 ②），
判据不再是空的。

**① 无头那一遍（已跑，绿）**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev lua tools/stats-state-test.lua   # → ALL PASS（24 组 / 203 条）
```

新增的第 (24) 组四小节，验的都是**"宿主写、插件读"那一格**——它不需要开窗，因为
"拖滑杆"在测试里就是**换一张 settings 表再推一枪**：

| 小节 | 摆的是什么 | 钉住的判据 |
|---|---|---|
| (24a) | 同一时刻先后用 5 秒 / 20 秒两个窗口各推一枪 | 读数**当场跟着变**（这一格不许缓存）；停下那一屏读的是冻住的值 `0`，不是现算的 |
| (24b) | 设置表里写 `0` / `999` / `"五秒"` / `12.4` / `20.6` / 根本没有 | 一律夹进 1..60 并取整（`0`→1、`999`→60、`"五秒"`→5、`12.4`→12、`20.6`→21）；**没有 `nota.settings` 时退回 5 秒**，而且那一屏的字段块照发 |
| (24c) | Δt = 60 与 Δt = 5（默认）各一次，样本跨度故意给得比窗口短 | 门槛是 **`min(Δt, 10 秒)`**：60 秒那一档 10 秒就出数（不是"要等满 60 秒"），5 秒那一档 5 秒就出数（不是"要等 10 秒"） |
| (24d) | 完全不给 `opts.settings` | 走 `DEFAULT_WINDOW_S`，不报错——**老测试一条都没被这一格带崩** |

⚠️ **"这一格不许缓存"是有意的**：宿主写完设置会发一条 `nota:plugin-panel`
（意思是"该重拉了"），但那条消息**只在用户拖滑杆时来**——插件重启、用户拿编辑器
手改设置文件都不来。所以插件那侧**每一枪现读**（`window_ms()`），缓存的话"手改文件
之后没反应"这种问题会一直躲着。

⚠️ **改文案要同批改这里**：这一批往 `lang/zh-CN.toml` 加了三句
（`Speed window` / `last %d s` / 那句 help），它们同时被面板那一行（`cards.lua` 的
第 4 行）和这份测试的断言引用——表里少一条这里当场红。

**② 开窗那一遍（✅ 2026-10-04 夜跑完，四件全过）**

跑法：Xvfb `:94` 起在容器里（`Xvfb :94 -screen 0 1400x900x24`，宿主没有 Xvfb），
`podman exec -u 1000` 带 `DISPLAY=:94`、`GDK_BACKEND=x11`、
`XDG_RUNTIME_DIR`/`XDG_CONFIG_HOME`/`XDG_DATA_HOME` 三样**都指到 `/tmp/nota-vis-窗口/`**
（⚠️ 只隔离 `XDG_CONFIG_HOME` 不够：单实例的那把 socket 在 `XDG_RUNTIME_DIR` 里，
不隔离的话新实例会去找你正在用的那个 Nota），`GTK_IM_MODULE=gtk-im-context-simple`、
`XMODIFIERS=@im=none`（⚠️ 不传这两样，宿主的 fcitx5 会接管这块屏，`xdotool type`
打出来的是一串汉字）。截图在宿主上取（`DISPLAY=:94 magick import -window root`），
按键用容器里的 `xdotool`。设置页是 `Ctrl+,`（`file.preferences`，那一条在 File 菜单
里被挤到滚动区外面，点不到——**用快捷键**）。

| # | 摆的是什么 | 看到的 |
|---|---|---|
| ① | 打开「设置 → 拓展」，滚到写作统计那一行 | 底下多出**一行**：标题「Speed window」、小字「Writing Stats」（是哪个拓展声明的）、那句 help、一根滑杆、右边读数「5s」——**默认就是 5**（[图](/tmp/nota-extpage2.png)） |
| ② | 滑杆拖到最右，再拖回最左 | 读数 **60s → 1s**，全程不用重启；每拖一次盘上立刻落 `~/.config/nota/plugin-settings/nota.stats.toml` 的 `window_seconds`（写成 `60.0` / `1.0`，**是个浮点数**——Lua 那边只有 double，见 `docs/13` §10.1）；关掉设置页再打开，滑杆还停在 1s（说明是从文件读回来的，不是留存的界面状态） |
| ③ | 开始记录 → 打一串字 → 停手等 5 秒 | Δt = **1 秒**时停下后大数字当场掉到 **0 words/min**（停在「Speed window: last 1 s」）；把窗改成 **60 秒**、同样的打法同样停 5 秒，大数字是 **30 words/min**（「last 60 s」）。**这就是这一格要的效果**：窗口越小越跳、越大越平 |
| ④ | 拿编辑器把那份文件改成 `window_seconds = 999` | 面板照常出数，字段块读「last **60** s」——**夹进上界了，没白屏** |
| ④b | 把那一行**删掉**，重开 Nota | 面板照常，字段块读「last **5** s」——**退回默认值了**（[图](/tmp/nota-restart3.png)） |

⚠️ **④ 有个前提要说清楚**：这一格是**每一枪现读**的（`window_ms()`），但读的是
**宿主内存里的那张设置表**，不是每次都去读盘。所以**手改文件、不退插件是不生效的**
（盘上那份只在插件载入时读一次）。②里"关掉设置页再打开滑杆还在 1s"能成立，是因为
拖滑杆那一路走的是宿主自己的写接口，内存里本来就同步了。这一条无头那一遍也一样
（测试里就是"换一张 settings 表再推一枪"）——**别把它读成"改了文件立刻生效"**。
⚠️ 第 ④ 条是**故意挑恶劣输入**：那份文件是明文、用户随时能改（`docs/13` §10.1）。
⚠️ 面板上那两处读数（字段块那行小字、大数字）都要**先开始记录**才出现——空面板上
看不出来。

---

### 5.32 验「心电图分享图（两档范围）」与「横纵刻度」（2026-09-27，**已开窗、读过错盘的 PNG 字节**）

用户这一天的两句：「**分享支持全日状态，也应该支持某一次的记录的状态**」与
「**另外横纵坐标的刻度要标，现在是没有的**」。代码那一半当天写完，
**这一节是那批欠下的界面判据**（`docs/07` 第 65 项第三轮写着「⚠️ 开窗目检还没有做，
本批的界面判据是空的，如实记在这里」——就是这一节补的）。

跑法与 §5.29 同源：**Xvfb 在容器里**（`Xvfb :95`，`xdotool` 也只有容器里有）、
**截图在宿主上取**（两边 `/tmp/.X11-unix` 是同一个，`DISPLAY=:95 magick import -window root`），
隔离的 `XDG_CONFIG_HOME=/tmp/nota-vis/config`、`XDG_DATA_HOME=/tmp/nota-vis/data`。

⚠️ **两件容易忘的事**：①`GDK_BACKEND=x11` ＋ `WAYLAND_DISPLAY=none`（不然连不上 Xvfb）；
②**输入法那三个变量**（`GTK_IM_MODULE=gtk-im-context-simple` / `XMODIFIERS=@im=none`），
少了它们 `xdotool type` 打进去的中文会被宿主的 `fcitx5` 吃掉。⚠️ 这一批**不需要打字**
（`days.txt` 里已经有当天那一行），所以只用到点击。

**① 两档范围：两颗按钮都在，而且都带 `needs`**

面板上「开始记录」旁边是「制作今日分享图」，点下去出现的是**今日**那张卡
（三格是「今日写了 34 字 / 今日时长 1:42 / 今日峰值 2038 字/分」，标题下那行是
「今天，你写下了 34 个字」）。本轮那颗按钮只在 `done` 那一屏出现（§5.29b 那四屏）。

⚠️ **验到的一处"该没有就没有"**：这一遍的实例在**当天还没有账目**时，「制作今日分享图」
**根本不出现**（不是灰的）。两颗按钮的 `needs` 都真实生效。

**② 存盘：真文件、真尺寸、真字节**

| 作用域 | 界面上按的 | 落盘 | 尺寸 | 字节 |
|---|---|---|---|---|
| 本轮 | 「制作分享图」→「保存为图片」 | `nota-stats-round-<时间戳>.png` | 1080×1350 | **128,634** |
| 今日 | 「制作今日分享图」→「保存为图片」 | `nota-stats-day-2026-09-27.png` | 1080×1350 | **113,050** |
| 今日 | 同上 →「复制到剪贴板」 | 剪贴板里的 `image/png` | — | **113,050**（与上一条**逐字节相同**） |

⚠️ 存盘对话框里**默认文件名**就是插件建议的那个（`nota-stats-day-2026-09-27.png`），
所以"建议名 → 消毒 → 落到文件名"这条链整条在真窗口里走通了。
⚠️ **剪贴板那一条是这次最值的一格**：它证明了「预览 / 存盘 / 剪贴板**是同一个函数**」
——不是"我看预览画得对"这种间接判断，是**两份字节完全相等**。
⚠️ 取剪贴板用容器里的 `xclip -selection clipboard -t image/png -o`（`TARGETS` 里
真列着 `image/png`）。⚠️ **只读了字节数，没有解码**（诚实记一笔）。
⚠️ `nota.data` 的落点也顺手核过：`<XDG_DATA_HOME>/nota/plugin-data/nota.stats/days.txt`，
当天那两行是 `d 2026-09-27 34 102385 2038 1` / `m 2026-09-27 695 34`（与面板上的数同口径）。

**③ 两套配色：一次 A/B，用像素说话**

`当前卡色()` 读的是 `<html data-ui-mode>`，所以换个明暗就能把另一半走一遍：

| 界面明暗 | 存的哪张 | 大数字与曲线的颜色（**从 PNG 里数的**） |
|---|---|---|
| 深（`ui_mode` 默认 `auto`，这台机器落到深） | `round.png` / `day.png` | `#4F82FB`（11,808 个像素） |
| 浅（把隔离配置里写成 `ui_mode = "light"`、重启） | `light-day.png`（91,798 字节） | `#2F63D8`（11,913 个像素） |

⚠️ 数法：`magick 卡.png -crop 500x200+120+250 +repage -colors 16 -format %c histogram:info:-`
——那一块正好罩着大数字，量化到 16 色之后**头两名就是底色和强调色**，取的就是它。
⚠️ 这一步**必须换明暗重启**才有意义：写成"浅色那套常量看着也对"不算数，要的是
**同一个 `<html data-ui-mode>` 真的换了、卡片跟着换**。⚠️ 顺带钉住的两条：
副标题在真图里是 **`WRITING STATS`**（设计稿的 `text-transform:uppercase` 由渲染层补的，
SVG 不认那个属性），浅色那张的三格指标、页脚、`Nota` 标识都在位。

**④ 横纵刻度：一个真错、一个真错位**

- **错一（数错十倍）**：开窗看纵轴刻度时发现中线那档写的是 `11`，而它该是 `110`。
  根因是 `格式化数` 去尾零的正则把**整数末尾的零**也吃了（`(109.5).toFixed(0)` → `"110"`
  → `"11"`）。⚠️ **图看着一点没变**——这是"标着 11 的线其实在 110"那种坏，
  只能靠**盯着那个数**发现。回归用例已进 `tests/chart-ticks.test.ts`（那 4 条是**它头四条**，
  该文件现在共 **12 条**）。
- **错二（横轴标签整排偏左）**：`.panel-chart-xticks` 的每一档是 `position:absolute`，
  而绝对定位元素的包含块是父元素的**内边距盒**——那条"让开纵轴边栏 34px"的
  `padding-left` **对它完全无效**。这一条是**量出来的**，不是看出来的：

  | 档 | 修之前（相对曲线起点的列偏移） | 修之后 |
  |---|---|---|
  | 第一档（`at:0`，`start` 锚） | **+34px**（整整一条边栏） | 0 |
  | 中间那档（`at:0.5`，`middle` 锚） | **+17px**（错一半——锚在中间，只偏半个边栏） | 0 |
  | 最后一档（`at:1`，`end` 锚） | 0（`right` 那侧本来就不受左边距影响） | 0 |

  ⚠️ **中间那档错一半**这件事本身就是判据：如果三档错的量一样，那更可能是"整排平移"；
  错量随锚点而变，指的就是**左边距没让开**。改法是 `padding-left` → `margin-left`
  （`src/styles/dock.css` 那条 `.panel-chart-xticks`，注释就地写着）。

**⑤ 这一遍顺手牵出来的两处设计稿保真度问题**（都不在用户那两句话里，是照着设计稿对出来的）

1. **深色卡的强调色原来是浅色那个值**——设计稿两个 `.html` 里的 `--accent` 本来就
   不是同一个值（深 `#4f82fb` / 浅 `#2f63d8`），代码里两套都写成了 `#2f63d8`，
   于是深色卡的大数字与曲线比设计稿**暗一档**。照设计稿改回，并加了一组用例
   （「两套强调色不许是同一个值」）。
2. **副标题少了 `uppercase`**——设计稿靠 CSS，SVG 的 `<text>` 不认，照原样送就少一档。
   改由渲染层转（插件继续送人能读的 `Writing Stats`）。

**⑥ 这一遍的诚实缺口**（不要读成"都验过了"）

- **面板上那一排刻度的字没有被逐字读过**：验证靠的是**列偏移的数值对账**（上表）
  与缩放截图目视，没有把每一档的文案抄下来核对。
- **剪贴板只读了 `TARGETS` 与字节数**，没有把 PNG 解出来看。
- **浅色那张是在"重启后的干净实例"上验的**（要改 `ui_mode` 只能重启），
  所以它验的是"这一整套色对不对"，**没有**验"开着面板切明暗会不会实时跟着换"
  （那条靠 `PanelBody` 里那个 `MutationObserver`，只有代码可读，没有界面判据）。
- **本轮那张卡的两套配色只验了深色那一半**（浅色那一遍只做了今日那张）。
- ⚠️ **`magick` 能直接渲染 SVG**（这台机器上挂着 librsvg）：想在真开窗之前先看
  "这张 SVG 长什么样"，`magick in.svg out.png` 比开窗快得多。⚠️ 但那条路**量不了
  真界面的字宽**——卡片的量宽有两种（真 canvas / `估宽` 兜底），
  用 `magick -density 72 pango:'…'` 量出来的 advance 与卡片自己量的能差几个像素，
  所以**位置这件事仍然以开窗截图为准**。

---

### 5.33 验「文件重命名 / 移动」（2026-09-27，**没开窗，只有无头那一半**）

`docs/07` 第 77 项、`docs/10` §2 那格。**如实说：这一批的界面判据是空的**——
下面「① 无头」那一半真跑了，**「② 开窗」那一半一次都没跑过**（所以那格填的是 🟡）。

**① 无头（已跑，任何一次改这一带都要跑）**

```sh
podman exec -u 1000 -w "$PWD" tauri-dev cargo test --lib --manifest-path src-tauri/Cargo.toml
```

⚠️ **`-u 1000` 不能省**（`-u 0` 会在 `/tmp` 里留下 root 文件，之后所有 `-u 1000` 的跑法
报 `PermissionDenied`，看着像回归）。本批收尾值是 **490 passed / 0 failed**，其中这一项
**19 条**：`file_move.rs` 12 · `document/mod.rs` 3 · `session.rs` 2 · `table_width.rs` 2。

⚠️ **其中一条是"真跨设备"的，它会真的往 `/dev/shm` 里写东西**（`/tmp` 与 `/dev/shm`
在这台机器上是两个设备：dev 50 与 dev 27）。它验的是"`rename` 报 `EXDEV` 时那条回退路
走得通"，**换一台机器（比如 `/tmp` 与 `$HOME` 同一个设备）它会静默变成一次普通的 `rename`**
——用例里写明了这一点，所以别把"跑绿了"当成"回退路验过了"。

```sh
stat -c '%d %n' /tmp /dev/shm   # 两个数不同 = 这条用例真的在验回退
```

**② 开窗（⚠️ 没做，留在这里给下一次）**

跑法与 §5.32 同源（Xvfb 在容器里、截图在宿主上取、`GDK_BACKEND=x11` ＋ 那三个输入法变量）。
要找的四件事，**判据全是盘上的字节与文件名**（不是界面提示条）：

1. **改名**：菜单「文件 → 重命名…」，框里**预填着当前文件名并且是全选的**，
   改成 `b.md` 回车 → 那个目录里 `a.md` 没了、`b.md` 在，**内容逐字节不变**
   （`sha256sum` 对一下）；标签上的标题跟着变成 `b`。
2. **移动**：菜单「文件 → 移动…」，挑一个别的目录 → 文件真的过去了，**文件名没变**。
3. **重名被拒**：目标目录里先放一个 `b.md`，再改名 → **提示条报错，而 `a.md` 一个字节都没动**
   （这条最容易验错：要**回头看源文件还在不在**，只看"报错了"不够）。
4. **带着未保存改动改名**：打几个字（不存）→ 改名 → 标签上的「•」**还在**
   （`dirty` 不许被清掉），再 `Ctrl+S` → 写进的是**新名字那个文件**。

⚠️ **顺手值得看一眼的两处**：改完名之后「最近文件」那两个入口（⚠️ 2026-09-28 起是**两个**：「文件」菜单那一层子菜单与主页那一块——侧栏第三页当天删了）里那条
**跟没跟着改名**；以及改名前滚动到文档中间、改名后**滚动位置还在不在**。
两处的实现都是"失败只记日志、不拦改名"，所以它们在界面上的表现是**这次改名成功了、
但那两笔账没跟上**——那种失败**不报错**，只能靠看。

---

### 5.34 验「改键位 ＋ 启动三档 ＋ 标签页右键开新窗口」（2026-09-27，**没开窗，只有无头那一半**）

用户 2026-09-27 点名要的三件（原话「**那你就不用做了，只搞一个标签页就好。标签页支持
右键之后选择在新窗口中打开。不用考虑拖回来的情况了。btw，有一个内容就是允许用户选择
新启动的时候，"打开上次打开过的文件和目录"。总共有三个选项……**」），外加此前拍板的
「快捷键自定义」。`docs/07` 第 80 项 ＋ 第 45 项 ③、`docs/10` §2/§5 那两格 ＋ §11.2。

⚠️ **如实说：这三件一次窗都没开过**——所以 `docs/07` §1 那三行与 `docs/10` 那两格
填的都是 🟡，不是 ✅。下面「① 无头」那一半真跑了（三件都跑），
**「② 开窗」那一半一次都没跑**。

**① 无头（已跑，任何一次改这一带都要跑）**

```sh
# Rust 那一半（§6 的 599 条）
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test --lib

# 前端那一半：本批新建的 keymap 那一份（要别名，且只要别名）
npx esbuild tests/keymap.test.ts --bundle --platform=node --format=esm \
  --alias:@=./src --outfile=/tmp/nota-测试/keymap.mjs && node /tmp/nota-测试/keymap.mjs
```

⚠️ **`-u 1000` 不能省**（同 §5.33：`-u 0` 会在 `/tmp` 里留下 root 文件，
之后所有 `-u 1000` 的跑法报 `PermissionDenied`，看着像回归）。

本批这 **16 条 Rust 用例**分在三处，各自钉的东西不一样：

| 文件 | 条 | 钉住什么 |
|---|---|---|
| `cli.rs` | 12 → **16** | `--new-window` **认得出来**：位置不拘、**整串**相等（`--new-windowish` 不算）、零号参数（程序自己的路径）不算选项、它**不妨碍**同一行里挑出要打开的文件 |
| `settings/keys.rs` | **5** | 键位覆盖**怎么存**：只存差量、空串与"不在表里"是两件事（`[keys.overrides]` 是**一层套一层**的表）、老设置文件没有这一节也读得出来、改过的键位能存能读 |
| `settings/files.rs` 4 ＋ `session.rs` 3 | **7** | 启动三档**读得对**：`startup` 三个取值、`Default` 是第一档、**老取值 `folder` 还能读成第三档**（`alias`，见下）；以及工作区那三条"接上哪个目录／空目录／失败不掀翻启动" |

⚠️ **为什么老取值那条要单独留一条用例**：第三档 2026-09-27 从 `folder` 改名成
`last-session`（老名字说的是"打开文件夹"，而它真正干的是"连文件带文件夹一起接上"
——按老名字实现的话，第三档会比第二档**少**恢复标签）。但用户盘上那份 `settings.toml`
里可能**已经存着** `startup = "folder"`（设置页那三档一直是可点的，只是点了没用）。
`#[serde(alias = "folder")]` 就是为这个留的：删掉它，那一份设置**整份读不出来**，
宿主会走"留一份备份 + 退回默认"，用户看到的是"我的偏好全没了"。

前端那一半 `tests/keymap.test.ts` **54 条**，三组判据（逐条写在文件头）：
`accelToText` 写出来的文本**能被 `parseAccel` 读回来**（读不回来 ＝ 用户改完重启静默失效）／
三种"不该绑"（光按修饰键、写不回去的键名、不带修饰的单字符）／覆盖表怎么叠到菜单上
（没改过、换成别的、**空串＝摘掉**、认不出的 id）。

⚠️ **这两半各自证明不了什么，别把"绿了"当"能用"**：
`keymap` 那份测的是"从一条 `Accel` 到文本"，**"真按一下键会怎么样"它一条都没碰**
（录制那段是 `ShortcutsPane` 里的一个 `window.addEventListener("keydown", …)`，
要真 DOM ＋ 真键盘事件）；撞车提示、录制态样式、按钮该不该出现，也都在它之外。
Rust 那 16 条钉的是**解析与存盘**，不碰界面。启动三档的主战场其实是前端的
`ui/useStartup.ts`（它现在读这一档、当入参递给 `接上会话`）——**那一段没有单元测试**，
理由同 §6.2 那条"前端"空白（没有测试运行器，`useStartup` 要真 `invoke`）。

**② 开窗（✅ 2026-09-27 晚跑完；下面 A/B/C 三张单子已逐条走过一遍）**

跑法与 §5.26 那套同源（Xvfb `:93` 起在容器里、隔离 `XDG_CONFIG_HOME`/`XDG_DATA_HOME`/
`XDG_CACHE_HOME` 到 `/tmp/nota-534/…`、只按 pidfile 里的号杀）。⚠️ **隔离不能省**：容器把
`/home/lqy` 直接挂进去，不隔离就是在**改用户真实的那份 `settings.toml`**——而这三件
**恰好全是改设置文件的**。

⚠️ **与那套跑法有一处出入，如实记**：这一轮**往自己的 Xvfb `:93` 发过合成按键**
（`xdotool type` / `xdotool key`）。§5.26 那句"不发合成按键"是**对用户那台 `:0`** 说的，
那条禁令**一个字没变**（永远不碰 `:0`、不碰别的会话的 `:94`/`:95`）。声音照旧：
**一次都没放**（`[focus] sound` 这一轮压根没碰）。⚠️ 工装另外三条坑：`xdotool type`
打不出多字节（文件名只能用 ASCII）、**没有窗口管理器**（`xdotool windowfocus` 报
BadMatch；按键要落在 webview 上得让指针停在它上面）、GTK 窗格约 **560px 最小宽度**。

**这一轮的三条硬结果**（逐条证据在第 ③ 段）：

- **A（改键位）**：八条**全部**在窗口里走过——那一页把没键位的命令也列出来、按下「录制」
  进听键态、敲一个**已被占用的键当场被拒**并说出这个键位现在归谁、改完**按新键位命令真跑**、
  **重启还在**、单条重置、清空成「未设置」、全部恢复默认；收工盘上 `[keys.overrides]`
  **只留差量**。
- **B（启动三档）**：三档**各重启一次**全部符合——第一档白纸一张且「打开最近文件」
  一条不少、第二档标签连顺序与前台都照旧且侧栏没有那棵树、第三档连工作区一起回来；
  老值 `startup = "folder"` 也真读成第三档。⚠️ **第一步换成了手写侧车**：工装里 GTK 那个
  选文件夹的框驱动不动（`Ctrl+O` ＋ `Ctrl+L` 手打路径弹「无法显示文件夹内容」），
  所以工作区是**手写进隔离侧车 `session.toml` 的 `workspace`**，不是从界面开出来的——
  被判的那一半（`ui/useStartup.ts` 怎么用这一档）不受影响。
- **C（标签右键）**：`ps` 里真多出 `--new-window /tmp/nota-534/doc/丙.md` 的进程、
  两窗各开着那一份、没路径的标签那一条是灰的、没有 WebKit 自带菜单抢戏、
  点外面 / Esc / 改窗口大小都关得掉。⚠️ **C-7（贴右边缘往回收）没量到**，理由见那一条。

**A. 改键位（设置 → 「快捷键」那一页）**

1. **列的是全部可绑定的命令**，不只是已经有键位的：没键位的显示「未设置」，
   一样按菜单分组，全局搜索框也搜得到。⚠️ 子菜单父项（「导出」本身那种）与合成条目
   （主题、最近文件）**不该出现**。
2. **条目和键位是读出来的**：先把某条改了、再回这一页看，显示的是**改过之后**的键位
   （不是出厂那个）。macOS 上该显示 `⌘⇧C` 而不是 `Ctrl+Shift+C`。
3. **录制**：点「改键位」→ 按一组新键 → 当场显示新的键位文本；**光按一个修饰键、
   按一个写不回去的键名、按一个不带修饰的单字符**——这三样都该被拒（不静默存下来）。
4. **撞车当场拒绝**：按一个**已经归别人**的键位 → 弹的那句话要**说出这个键位现在归谁**，
   并且**没有**改成功。⚠️ 这条是本页最要紧的一条：静默归了别人的话，用户会以为
   "改成功了"，按下去却跑了另一个命令——**界面在骗他**。
   ⚠️ 有意的取舍：**两条命令不能交换键位**（想换得先清掉一条），别把这条当缺陷。
5. **真按下去命令真跑**：改完把窗口关掉、重新起一个（不是重启应用也行，见下），
   **按新键位**那条命令真执行（挑一条看得见效果的，比如「粗体」）。
6. **重启还在**：退出 → 再起 → 新键位仍然生效；盘上 `settings.toml` 里
   `[keys.overrides]` 那一节**只有你动过的那几条**（是差量，不是整张表）。
7. **空串 ＝ 摘掉**：把某条的键位清掉 → 显示「未设置」，而且**老键位按下去不再触发**。
8. **「全部恢复默认」**：那一节被清空、表回到出厂键位。

**B. 启动三档（设置 → 「文件」→「启动选项」）**

先造状态，再逐档验：开 `a.md` 与 `b.md` 两个标签、把前台切到 `b.md`、
打开一个文件夹当工作区 → 退出。然后**只改 `startup` 这一项**，逐档重启：

| 档（界面上的字） | 起来之后该看到什么 |
|---|---|
| **打开空白文档**（默认） | 一个空白文档（不是"什么都没有"），侧栏**没有**那棵树 |
| **恢复上次打开的文件** | `a.md` 与 `b.md` **都在**、**顺序与前台**都照旧，侧栏**没有**那棵树 |
| **恢复上次的文件和文件夹** | 上面那两样 **＋** 侧栏那棵树 |

⚠️ **两处最容易漏的**：**① 第一档底下「打开最近文件」不该是空的**（"不恢复上次的"
说的是自动恢复，不是把记录清了）；**② 第三档改名这件事**——手改 `settings.toml`
写成老值 `startup = "folder"`，起来之后该是**第三档**（`alias` 那条用例管的）。
⚠️ **顺带要说清一个行为变更**：2026-09-27 之前这三档是**摆设**（没有一处读它，而前端
无条件恢复标签与工作区 ＝ 永远按第三档办）。所以"从没动过这一项"的人，升级后启动
从"什么都有"变成"一张白纸"——**那是第一档，也是 `StartupAction::default()` 一直以来的值**，
是用户点名要的。这一条值得在窗口里**亲眼确认一次**，因为它改的是每个人每天第一次看到的东西。

**C. 标签页右键 →「在新窗口中打开」**

1. 右键一个**有路径的**标签 → 弹出一条菜单，只有「在新窗口中打开」这一条。
2. 点它 → 进程表里多一个**带 `--new-window`** 的进程：
   `ps -eo pid,args | grep nota | grep -v grep`（⚠️ **别用 `pgrep -f`**，容器与宿主
   共用 PID 命名空间，宽泛匹配会伤到**别的会话**和用户自己的实例）。
3. 新窗口里**开着那一份**（文件名与内容一致），而**原窗口里那一份照旧开着、一个字节没动**
   ——这条菜单**不是"把标签搬过去"**：新窗口是**另一个进程**，两边文档表各自独立。
4. ⚠️ **新窗口那一份不持有单实例 socket**：再**普通**启动一次，转交给的仍然是**第一份**
   （不是这个新窗口）。例外**只开在 `lib.rs`**（`cli::要开新窗口(…)` 为真就跳过抢占），
   `single_instance.rs` 一行没动。代价写在 `docs/09` / `docs/10` 里：新窗口收不到
   `nota:second-instance`。
5. 右键一个**没有路径的**标签（新建的、从没存过盘的）→ 那一条**是灰的**。
   判据在 `TabBar.tsx` 的 `开菜单` 里，宿主那边（`commands/window.rs`）**也判一次**——
   命令是对外开着的一条路，别指望调用方都守规矩。
6. ⚠️ 右键时**没有 WebKitGTK 自带菜单抢戏**（`onContextMenu` 里 `preventDefault()`），
   **也没有菜单栏的菜单跟着弹出来**。
7. ⚠️ **贴右边缘右键 → 菜单往回收**：**这一条在工装里没量到**（是"没量到"，不是"没有"）。
   没有窗口管理器时 GTK 给窗格定了大约 **560px 的最小宽度**——`xdotool windowsize … 250`
   被静默改成 560（`xdotool getwindowgeometry` 看得出来），而一两个标签的右键点永远够不到
   `window.innerWidth - 232`。代码（`TabBar.tsx::开菜单` 里那条 `Math.min`）与判据都在，
   等下次在**有窗口管理器**的机器上补量。
8. 点别处 / 按 Esc / 滚一下 / 改窗口大小 → 菜单关掉（`mousedown` 而不是 `click`、
   `resize` 与 `scroll` 各一个监听）。

⚠️ **锚点那个 CSS 是这一批最容易被"优化"坏的一处**：`.menu-popup` 自己带
`position: absolute; top: calc(100% + 5px)`，也就是"挂在菜单栏那一栏下面"；右键菜单
要落在**鼠标那一点**上，所以外面套了一个**零高度**的定点容器（`.tab-menu-anchor`）。
⚠️ **别给 `.app` 或任何祖先加 `transform` / `filter` / `contain`**——`position: fixed`
的祖先一旦有那三样，`fixed` 就不再相对视口，菜单会跑到别处去（今天 `.app` 只有
`position: relative`，是安全的）。

**③ 这一轮在窗口里撞出来的东西**（单子上没有、只有真起窗才看得见的）

**起窗第一件事：编辑器整块起不来**——界面上是「正在准备编辑器…」永远不停 ＋ 一条
「编辑器启动失败」的提示条。这就是 **BUG-46**：`$markSchema` / `$nodeSchema` 返回的是
**元组** `[schemaCtx, plugin]`，而前半截那个 ctx 元素**自己也是插件**，不把它 `.use()`
进去，名字就进不了 ctx 容器，`editor.create()` 抛 `Context "highlight" not found` 直接
终止。⚠️ **它藏得深有三条理由**：类型检查过得去；`tests/inline-marks.test.ts` 是直接
`一.ctx(ctx)` 调的，**绕过了 `.use()`**，所以测试全绿；失败提示**明明在屏幕上**，
只是没人去看。两处规格（`editor/inline-marks.ts` 的 mark 规格、`editor/html-block.ts`
的块级规格）都改了，⚠️ 那两处 `as unknown as` **不能删**。

**第二个：四个行内标记按钮全是死的**（**BUG-47**）——按下「高亮 / 上标 / 下标 / 下划线」
一个字都不变。根因是 `$command(key, cmd)` 返回**单插件**，`plugin.key = cmdKey` 与
`create(cmdKey, command)` 都写在**它自己的 body 里**，只有 `.use()` 过才会跑；没 `.use()`
就 `.key === undefined`，点下去在 `container.get(undefined)` 上 TypeError，而这声响
落在 `editor.action` 里、没有 try/catch，于是**界面上什么都没有**。修法是补一句
`.use(行内标记命令)`，**它不受设置里那个行内扩展开关管**（那颗开关管的是解析，
这四条是命令）。

**修完的复验（字节判据）**：拿一份内容正是 `abc`（4 字节）的文档，全选之后按一下键、
存盘、数字节——落盘 **8 / 11 / 6 / 6**，对应的正是 `==abc==` / `<u>abc</u>` / `^abc^`
/ `~abc~`（`Ctrl+Shift+H` / `Ctrl+U` / `Ctrl+.` / `Ctrl+Shift+.`），界面上黄底、
`<u>`、上标、下标也都画对了。

**同批量出来的两条边界**：

| 键 | 结果 |
|---|---|
| `Ctrl+Shift+H` / `Ctrl+U` / `Ctrl+.` / `Ctrl+Shift+.` | ✅ 都活（上面那四个字节增量） |
| `Ctrl+Z` | ✅ 撤销有效 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+Shift+0` | ✅ 缩放 **100 → 110 → 120 → 100**，界面跟着变，WebKit 那条自带的整页缩放**没有**叠上来 |
| `Ctrl+B` / `Ctrl+I` | ✅ **2026-09-28 修好了**（**BUG-49**）。原来那一条是 ❌「WebKitGTK 在派发到 DOM 之前就吃掉了——`ui/useMenus.ts` 那条 `window.addEventListener("keydown", …)` 永远收不到；wry 不暴露 WebView 组件，GTK 那一层也拦不到」。⚠️ **当年那句「拦不到」只对了一半**：菜单加速键（冒泡末端查）确实拦不到，但**捕获阶段**的 `GtkEventControllerKey`（GTK 3.24 起）一定早于 WebView——修法就是它，见下面那条 📌 |
| ↳ 那一行还留下一条没变的判据 | ⚠️ **没有数据损坏**：存盘前后 `hello` 还是 `hello`（PM 的 DOM 观察者不吃 `<b>`）。⚠️ 当年那个「`Ctrl+U` 有用」的对照是**假象**——那是 **WebKit 自己**执行了 `execCommand underline` 插了 `<u>`，而 PM 恰好认 `<u>`；`Ctrl+B` / `Ctrl+I` 输在 PM **不认** `<b>` / `<i>` |

**顺带又看见一条老现象**（不是新缺陷）：**空白文档存盘落的是字面 `<br />` ＋ 换行**
（7 字节）——所以状态栏读「1 words 7 characters 2 lines」。这正是 §5.31 与 `docs/07`
里挂着的那条**待拍板项**（§5.31 那条判据写的是"应当是 0 字节"），证据这次补在这里。
📌 **2026-09-27 晚已按用户拍板结清**（"改成存 0 字节"）：根因是"保镖"占位符的值
漏到了文件里，改法、两种形状的对照表、两条腿的验法都写在 §5.31 ④，测试钉在
`tests/empty-doc-save.test.ts`（8 条）。

⚠️ **单子上没被这一段点到的条目，当成"还没量"**——例如 C-6 的后半（右键时**菜单栏那份
菜单**会不会也跟着弹）、A-2 里 macOS 的 `⌘⇧C` 显示（这台机器没有 macOS）。
⚠️ 另：这一轮也顺手把 §5.30 那条**写错的**「直接跑二进制吃的是 `dist/`」更正了，
判据（`ss` / `curl` / `strings`）就在那一节里。

---

### 5.35 验「行内标记的往返」（BUG-48 ＋ BUG-50，2026-09-27 夜，**两半都开窗量过**）

这一轮是用户「**现在就做**」点名的那条（BUG-48），顺带量出并修掉 BUG-50。
**两份判据各量了一半**：解析/存盘那一半（`甲.md` / `丙.md`）走"写好文件 → 打开 →
`Ctrl+S` → 比字节"，打字那一半（`乙.md`）走"空文件 → 逐字敲 → `Ctrl+S` → 比字节"。

**跑法**（我自己的 Xvfb `:93` ＋ 隔离 `XDG_*`，⚠️ 两条 env 是这一轮新踩出来的，见下面）：

```sh
podman exec -d -u 1000 -e DISPLAY=:93 -e GDK_BACKEND=x11 \
  -e WAYLAND_DISPLAY=nonexistent-wayland -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -e XDG_CONFIG_HOME=/tmp/nota-93/cfg -e XDG_DATA_HOME=/tmp/nota-93/data \
  -e XDG_CACHE_HOME=/tmp/nota-93/cache -w "$PWD/src-tauri" \
  tauri-dev sh -c 'echo $$ > /tmp/nota-93/pid; exec ./target/debug/nota /tmp/nota-93/卷/甲.md > /tmp/nota-93/开.log 2>&1'
# 存盘：podman exec -u 1000 -e DISPLAY=:93 tauri-dev sh -c 'xdotool key --clearmodifiers ctrl+s; sleep 3'
```

**这一轮的三份硬结果**：

| 卷 | 量的是哪条路 | 内容 | 结果 |
|---|---|---|---|
| `甲.md` | 打开 → 存盘（BUG-48 的 ①②） | 63 字节，含 `==a^b^c==` / `H~2~O 和 a ~ b` / `F ~~d<u>u</u>d~~ F` | **63 字节不变**，md5 `8240779de0dfad20f0c23bff8c7a5f61` 存前存后一致（修前这一趟会写出 `H~~2~~O` 与 `a \~ b`） |
| `乙.md` | **逐字敲** → 存盘（打字那半） | 空文件里敲五行：`==a^b^c==`、`H~2~O`、`a ~ b`、`==x==^y^`、`^a<u>b</u>a^`（每行之间两个回车） | **48 字节**，存回来的**逐字节就是敲进去的那五行**（没有 `~~` 重写、没有 `\~` 转义）；截图上五行各自渲染正确（高亮/下标/字面波浪号/上标/行内下划线） |
| `丙.md` | 打开 → 存盘（**BUG-50**） | 51 字节：`<u>下==高==下</u>` ＋ `<u>纯下划线</u>` ＋ `==下==` | 界面上第一行是**真下划线**（`高` 带高亮底色）、**没有字面 `<u>`**；存盘后 **51 字节**、md5 `9d0751e2e278b69391341396571b035b` 存前存后一致 |

⚠️ **`丙.md` 那一条要说清楚它为什么值得开窗**：BUG-50 的症状**只存在于渲染那一层**，
"字节不变"这条判据在**修之前也是绿的**（两颗 `<u>` 是行内 HTML 原子节点，被原样保着）。
所以判据只能是**截图上看有没有字面标签**——这正是 `docs/10` §1.4「看见 ≠ 验收」的
反面用法：**这一条只能靠看见**。

⚠️⚠️ **两个环境陷阱，都是这一轮真踩到的（可迁移）**：

1. **容器里起窗必须显式 `-e GDK_BACKEND=x11`**（＋ `-e WAYLAND_DISPLAY=nonexistent-wayland`）。
   漏了它，GDK 会挑中**宿主那套活着的 Wayland**，于是**窗口出现在用户真实的桌面上**，
   而 `:93` 这个 Xvfb 上什么都没有（症状：进程在、`import -window root` 拍出来一片黑、
   `xdotool search` 找不到顶层窗）。⚠️ 这一条尤其要紧：**同一个容器里跑着用户的真实
   会话**，漏一个 env 就等于往人家屏幕上开窗。发现后当批 kill 掉重来。
2. **要让 ASCII 不被输入法搅，得钉 `-e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none`**。
   漏了它的症状很怪：`xdotool type 'H~2~O'` 落进去的是 `啊~ b` 这种——**按键被中文
   输入法吃掉了**。⚠️ 只加在自己起的进程上，不动宿主。⚠️ 另：`bash` **不认中文变量名**
   （`卷=/tmp/…` 报「没有那个文件或目录」、`for 行 in …` 报 not a valid identifier），
   脚本里一律用 ASCII 名——这一轮为此白跑了一趟。

⚠️ **这一轮也顺手记下一条工装教训（"假绿"那一族的最新一例）**：`tests/inline-marks.test.ts`
的 `unified()` 链**从来没挂 `remark-gfm`**，而产品挂了，于是三条"`~下~` 不许被改写成
`~~下~~`"的断言**测的不是产品那条路**。修法是工装改用**产品同一个导出常量**
（`.use(remarkGfm, GFM选项)`）。判据写在 §6.3 那条 📌 里。

---

### 5.36 验「手打一张表」（BUG-51，2026-09-27 深夜，**开窗量过**）

用户报的就是这一句：**手打一张表，最后那根收尾竖线敲下去什么都不发生**。

**被测的是两条路**（它们走**完全不同的代码**，所以必须分开量）：

- **路 1（坏的）**：打一行 `| 1 | 2 | 3 |`、回车，再打 `| --- | --- | --- |`——
  最后那根 `|` 落下时由**输入规则**当场把这两行换成一张表。
- **路 2（一直好的）**：同样打好两行，在**第二行末尾按回车**——这条走的是**回车规则**。
  ⚠️ 用户说「能用」说的就是它，所以**走查时按回车建过一次表就以为全好了**，这一轮就这么放过了一次。

**跑法**（我自己那台 Xvfb `:93` ＋ 隔离 `XDG_*`，与 §5.35 同一套）：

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

⚠️ `xdotool` 那一条 exec **必须**带 `-e DISPLAY` 与 `-e LANG`：不带前者是
`DISPLAY environment variable is empty`，不带后者（打中文时）是
`Invalid multi-byte sequence encountered`。

**量到的三件事**：

1. **落盘字节是纯 ASCII**（这是「文档没被改写」的硬证据）：**路 1** 建成的表 `Ctrl+S`
   存下来就是三行 `| 1 | 2 | 3 |` ／ `| - | - | - |` ／ `|   |   |   |`，**42 字节、
   0 颗** `302 240`（`/tmp/nota-93/e6.md`；**路 2** 存下来同样 42 字节，见 `biao.md`）。
   ⚠️ **编辑态里那颗 U+00A0 确实存在**（探针实读到 `段=| ---\u00a0`），但它在**判据看到的那一份**里，
   不在文档里。
2. **老功能没被弄坏**（同一次开窗、同一份文件）：`e7.md` 里 `a--b` 仍是 `a–b`、
   独占一行的 `---` 仍是分割线、下面那张 `| a | b |` 表照建——40 字节、0 颗 NBSP。
   放宽判据认 NBSP **没有**把智能标点那道横线骨架守卫弄坏。
3. **回读一致**：把存下来的文件用产品同一套 `unified()` ＋ `remark-gfm` 读一遍，
   第一颗节点是 `table`（不是 `paragraph`）。

**那一步探针**（⚠️ 只读不改文档）：在 `表格输入规则` 的 handler 里临时打一行
`console.log(JSON.stringify({配, 段}))`，从窗口日志里读出来的是
`配=| --- |`、`段=| ---\u00a0`——**同一颗位置上文档是不换行空格、匹配串是刚敲的竖线**，
于是那道「匹配有没有盖住整段」的闸为假、规则静默退场。探针的原件备份在
`/tmp/table-input.正式.ts`，量完照原样还原（`git diff` 里只剩判据那两处改动）。

⚠️ **这一轮踩的两颗，都不是产品缺陷，但都会让「改完看着没生效」**：

- **vite 的 transform 缓存**：改完 `src/editor/*.ts` 直接开窗，窗口里跑的**可能还是旧代码**
  （前端是从开发服务器拉的，不是 `dist/`，见 §5.30）。做法：改完先
  `curl -s http://localhost:5273/src/editor/table-input.ts | grep -c '匹配盖住整段'`，
  看得见新名字再开窗。⚠️ 那个开发服务器是**别人起的、要复用**（pid 48404），**别重启它**。
- **`for` 循环里数条数**：二十五份测试的收尾行**不是同一种写法**（见 §6.3 末条 📌），
  只认一种会**静默少算**；另有三份必须在**仓库根目录**跑（`atom-space.test.ts` 会 `readFileSync`
  读源码，cwd 一换那条就「失败」）。

**闸门**（四条，本批跑完文档后）：`npx tsc --noEmit` **0** ／
`npx tsc --noEmit -p tools/menu-harness` **0** ／ `bash tools/i18n-check.sh` **OK** ／
`bash tools/doc-sync-check.sh` **0 FAIL**（警告见 §7）。

---

### 5.37 验「`Ctrl+B` / `Ctrl+I`」与「`*` 收尾落标记」（BUG-53 ＋ BUG-54，2026-09-29，**开窗量过**）

用户报的就是这两句：**`CtrlB、I没工作，下划线工作**」＋「**现在智能补全的\*啥的会自动前加斜杠所以没有用**」。
两条都在无头 `:93` 上、**所见即所得模式**里量过，结论与账在 `docs/07` 的 BUG-53 / BUG-54 那两行。

**⚠️⚠️ 这一轮最大的坑：那份无头实例的 `view_mode` 是 `source`。**
源码模式走的是 CodeMirror，**压根不跑 Milkdown 那一套插件**——于是：

- 自动配对完全不存在（打 `x*` 得到 2 个字，**闭星号根本没插**），
- `Ctrl+B` 那条「两条监听互相抵消」的坑**也不会出现**（CodeMirror 没绑 `Mod-b`，一直好使），

两头都看着像「修了没生效」。**上一轮就是这样把 BUG-54 判成「窗口里没生效」的**，其实当时的证据全是源码模式下的正常行为。
**做法**：动手之前先看一眼**状态栏左二那颗 `</>`**（点亮 = 源码模式；分屏下不亮）。
⚠️ **这一段的两条做法 2026-10-07 起都变了**：① 原来还能
`grep '^view_mode' "$XDG_CONFIG_HOME/nota/settings.toml"` —— 那个键已从设置里退休，
grep 永远是空的，**别拿"grep 不到"当"现在是默认模式"的证据**；② 原来 `Ctrl+/`
**会把结果写回 `settings.toml`**（本轮就是按了一次，把实例留在了源码模式，下一次
启动照着 `source` 起来，于是有「重启之后又不灵了」这个症状）——现在那个切换
**只活在会话里**，重启一律所见即所得，这条老症状不会再出现。

**跑法**（与 §5.35 / §5.36 同一套：自己的 Xvfb `:93` ＋ 隔离 `XDG_*` ＋ `NOTA_DEBUG=1`）：

```sh
# 1) 起实例（脚本见 §5.32 那份 /tmp/起-nota-93.sh）
#    ⚠️ 2026-10-07 起不用再"先停实例再 sed view_mode 那一行"了：那个键已退休、
#    起实例一律所见即所得。（老做法留下这条账：sed 现在做了也没用，键被 serde 忽略。）
# 2) 敲字：先 windowfocus ＋ 点编辑区，再 type；截图用 import -window "$W"
```

⚠️ **三个合成输入上的硬规矩**（本轮各踩过一次）：

- **`xdotool key --window "$W" …` / `type --window "$W"` 一律没用**：那是 `XSendEvent`，WebKit **不认**，
  敲下去一个字都不进（症状是「字符数 0、文档纹丝不动」）。要用 **XTEST 真事件**：先 `xdotool windowfocus --sync "$W"`
  （bare Xvfb ＋ openbox 下 `windowactivate` 会报 `XGetWindowProperty[_NET_ACTIVE_WINDOW] failed`，别用它），
  然后 `xdotool key` / `xdotool type` **不带 `--window`**。
- **坐标要按窗口算，不能按屏幕算**：窗口在屏幕的 `+151+92` 上，`xdotool mousemove 400 110` 落在**屏幕**坐标上、
  正好是菜单栏的「Format」，于是每敲一次字就弹一次格式菜单。要写 `xdotool mousemove --window "$W" 400 120`。
- **脚本文件里别用中文变量名**：容器里 `bash` 的 locale 让 `字串=…` 这种赋值报
  `command not found` ＋ `Invalid multi-byte sequence encountered`。变量名一律用 ASCII。

**怎么读结果**：

- **`Ctrl+B`**：选中「粗体字」按一次 → 变粗、状态栏 **8 字符**（`**粗体字**` ＋ 换行）；`Ctrl+I` 对「斜体字」→
  变斜、**6 字符**。⚠️ **「一次按键就生效」本身就是判据**：若两条监听都还在跑，一次按下会抵消成「什么都没发生」。
- **`*` 收尾**：打 `x*abc*` → `x` 正体、`abc` **斜体**；那两颗星仍然看得见，但它们是**即时渲染画的灰标记**
  （`x` 与标记的字色不一样）。⚠️ **别只看所见即所得那一屏**：切到源码模式（`Ctrl+/`）读到的才是落盘形状——
  本轮读到的是干净的 `x*abc*`、**一颗反斜杠都没有**。
- ⚠️ **源码模式里那两颗 `*` 是 CodeMirror 的语法高亮画成「小号灰上标」的**，看上去既像有个空格、又像少了字符。
  看不清就裁一块放大：`magick /tmp/shot.png -crop 260x40+20+65 +repage -scale 400% /tmp/zoom.png`。

⚠️ **一条不太显眼但会卡死后续测量的**：截图进程 `import -window <旧窗口 id> …` 在窗口被热重载换掉之后会**永远挂着**，
它会拖住 X 连接——之后 `xdotool search` 全部超时（退出码 124），看着像「X 服务器死了」。做法是
`pgrep -ax import` 找出那个 pid、`kill` 掉（**别用 `pkill -f`**，见 §3.7），X 当场就回来了。

**闸门**（本批跑完文档后）：`npx tsc --noEmit` **0** ／ `npx vite build` **过** ／
`bash tools/i18n-check.sh` **OK** ／ `bash tools/doc-sync-check.sh` **0 FAIL** ／
`tests/auto-pair.test.ts` **50 条全绿**。
⚠️ **上面那一行是 2026-09-29 那一刻的数**（当批的记录，不改：那天确实是 50）。**2026-09-30 深夜
BUG-54 二次结清之后是 57 条**，见本节末那条 📌。
⚠️ **前端那一遍在哪台机器上跑，结果不一样**（2026-09-29 两处都量过）：

| 在哪跑 | Node | `heatmap` | `share-card` |
|---|---|---|---|
| **宿主** | **v24.18.0** | **20 条全过** | **46 条全过** |
| **容器**（`podman exec -u 1000 … tauri-dev`） | **v22.23.1** | 20 条**挂 1** | 46 条**挂 1** |

挂的那两条都是**月份标签**——期望 `8月`、实际 `Aug`，根因是那个 Node 的 **small-icu 包里没有
中文月份名**，`Intl.DateTimeFormat("zh-CN")` 回落成英文。

⚠️⚠️ **判据不能只看 `icu_small` 那个布尔**：两边的 `node -e
'console.log(process.config.variables.icu_small)'` **都是 `true`**，行为却不一样——
宿主那份 small-icu 里有中文月份（`month:"long"` → `八月`），容器那份没有（→ `August`）。
所以这一条要**连 Node 版本一起看**。这两份 import 的 `src/i18n.ts` 与 `src/ui/heatmap.ts`
**在 HEAD 上就是干净的、本批一个字没动**。

---

### 5.38 验「`| 1 | 2 | 3 |` 切一个来回会不会多出反斜杠」（BUG-52，2026-09-29，**开窗量过**）

这一条 2026-09-27 修完只有 24 条单测、**没开窗**，本节把它补上。脚本留在
`/tmp/起-52.sh`（起隔离实例并打开夹具）与 `/tmp/切一个来回.sh`（跑那五步），随时可重跑。

**夹具**（`/tmp/nota-gui/夹具-52.md`，下面是**跑之前**的字节，md5 `547b47cb72985200f336d3fe9b8b1407`；
跑完 `Ctrl+S` 之后它会变成 `a25e524f2143f0dc23732dbe4fd8af10`——就是下面 §判据里那一行，想重跑先按这段内容还原）：

```markdown
| 1 | 2 | 3 |

普通一段，用来垫着。

| 甲 | 乙 |
| --- | --- |
| 1 | 2 |
```

第一行是**普通段落**（后面没有分隔行）——正是用户报的那一行；最后那张是**真表格**，
用来验"修了之后真表格还成不成得了表"。

**五步**：起隔离实例（自己的 `XDG_*`、`:93`、`GDK_BACKEND=x11`）打开夹具 → 点进正文 →
`Ctrl+/`（切源码，状态栏变 `Source`）→ **`Alt+1`**（切回所见即所得，状态栏变 `WYSIWYG`）→ `Ctrl+S`。

**判据两条，都过**：
- **那一行一个反斜杠都没有**：源码那一帧里就是 `| 1 | 2 | 3 |`，`Ctrl+S` 之后磁盘上第一行仍是它；
- **真表格没散架**：切回来之后甲/乙那张仍是表格，落盘也是表格。

⚠️ **唯一被动过的一行是已知遗留，不是这一批的缺陷**：`| --- | --- |` → `| - | - |`
（`docs/05` §4.7 那张表里本来就有的「列宽按该列最长的单元格重算」）。`diff -u` 报的就是
这一行，其余**逐字节相同**，md5 `547b47cb…` → `a25e524f…`（两次跑同一个值，是确定的）。

⚠️ **`Ctrl+/` 不是开关**——它是「视图 → 源码模式」那颗**单选项**的键位（`commands.ts` 里
`view.modeSource`，与 `view.modeWysiwyg` / `view.modeSplit` 并列），**再按一次仍然是切到源码模式**。
第一版脚本按"开关"写，于是"切回来"那一帧的状态栏还写着 `Source`——**差一点把一次"没验证"记成"验证过"**。
**回所见即所得是 `Alt+1`**（`view.modeWysiwyg`）。⚠️ 判据是状态栏右下角那个词（`WYSIWYG` / `Source`），
别靠正文长相猜。

### 5.39 验「宽松标题：输入期只加粗、回车才成块」（第 90 项，2026-09-30）

⚠️⚠️ **这一节当天改过两次，先读这段再照表跑。** 第一批做的是 09-29 晚报那句
（`docs/07` §3 第 90 项）：宽松档 `#你好` **按该级标题字号排**，只在你"正在写这一段"
的时候先不放大。**当天第二批把它整个推翻了**——用户原话「**类似 `# 你好`。就是不回车
只是显示加粗，回车变成标题。**」，两条路于是合并（判据与代价见 `docs/05` §4.9c）。
**下面那张表里 ⑤ 那一步的判据已经反了**，旧六帧里有一帧量的是**已经删掉的行为**。

脚本留在 `/tmp/起-90.sh`（起隔离实例：自己的 `XDG_*` ＋ `Xvfb :93`）与
`/tmp/敲-90.sh` / `/tmp/敲-90b.sh`（跑下面那六步，每步抓一帧），随时可重跑。
⚠️ 起实例那条命令里那三个环境变量（`GTK_IM_MODULE=gtk-im-context-simple`、
`XMODIFIERS=@im=none`、`QT_IM_MODULE=none`）**不是可选项**——不关掉容器里的 fcitx5，
`xdotool` 送进去的键会被它按 XIM 吃掉，症状是"回车像没按、字母缺几个、文档卡在 3 个字 2 行"，
**看着像自己的代码把编辑器写死了**（同一个坑见 §5.11 陷阱三）。

**六步**（每步抓一帧，存 `~/图片/nota-标题放大时机-20260930/`）。
⚠️ 右列是**旧六帧对新行为还有没有效**——生效的不用重拍，失效的那一帧**本批没有重拍**：

| 步 | 动作 | 新行为下该看到什么 | 旧帧 |
|---|---|---|---|
| ① | 空段落里敲 `hello`（控制组） | 普通正文 | ✅ |
| ② | 回车，敲 `#abc`（**宽松**那条：井号后没空格） | **正文字号**，只有那行文字**加粗** | ✅ 视觉一致 |
| ③ | 回车 | **变成标题块**（装订线里冒出 `H1` 徽标），字号这时才跳 | ✅ 视觉一致，**成因不同** |
| ④ | 点回那一行（只读，不敲字） | **不缩**，仍是标题 | ✅ |
| ⑤ | 点进 `#abc` 行尾，敲一个 `d` | **不缩**——它已经是标题块了，那是往标题里加字 | ❌ **`90-4-往已有的那行敲字.png` 量的是已删掉的行为** |
| ⑥ | 回车，敲 `# foo`（**严格**那条，井号后带空格）→ 再回车 | 打的时候**只加粗、字号不动**；回车后成真标题 | ✅ |

**判据两条**：
- **输入期那两帧（②⑥前半）字号与正文一致**——放大只发生在**按下回车**那一刻；
- **③ 与 ⑤ 现在指向同一件事**：`#abc` 回车之后它是**真标题块**，所以点回去不缩、
  往里面敲字也不缩（旧行为下 ⑤ 会缩回正文，那正是被推翻的那条判据的另一面）。

⚠️ **③ 那一帧要看的是"徽标在不在"，不是"字号变没变"。** 这一点最容易看走眼：
旧行为下 `#abc` 回车后**仍然是段落**（只是装饰按该级字号排），新行为下它是**真标题块**
——两者在 ③ 那一刻**字号看起来一模一样**，差别只在装订线里那颗 `H1` 徽标
（`instant-render.ts` 画的，见 `docs/04`）。分不清就会把"新旧行为都过了"当成过关。

⚠️ **新长相加了一步该量、但本批没量的**：`#abc` 回车成块后**存盘**，文件里应当是
`# abc`——**多一颗空格**（标题节点固定是"井号 ＋ 空格 ＋ 正文"，见 `docs/05` §4.9c
那条"代价一处"）。那是"宽松模式一个字节都不改"**唯一的例外**，而它只由**用户按下的
回车**产生。⚠️ **本批（第二批）只改了代码与文档，没有开窗跑这一节**——上面那张表是新
行为该看到的样子，不是量过的结果。

⚠️ **别拿 `import -window root` 的像素去猜字号**：帧是给人看的证据，判据本身在
`tests/heading-on-enter.test.ts` 那 19 条里（扫描范围与类名都是按位置断言的）。
⚠️ 单测**盖不住**这一条的另一半：装饰挂没挂上、屏幕上有没有变化、回车有没有真的换成
标题块并开出下一段，只有真窗口能证（那个函数要一份真 `EditorView`，测试里没有视图）——
所以本节这些帧与那一份测试是**两条腿**，§6.3 那条 📌 的 ② 说的就是这个。

📌 **2026-10-17 补验 H1 按钮开关**：CDE 隔离实例打开 `UNIX®.md`，光标放到
H1 标题里，点一次 `H1` —— 标题的 `H1` 徽标与放大字号同时消失，变成正文；
再点一次 `H1`，徽标与标题字号一起恢复。场景截图在本次临时目录
`/tmp/nota-cde-ui/h1-off2.png` 与 `h1-on-again2.png`，`tests/heading-toggle.test.ts`
另钉 5 条纯判据。源码模式对选区逐行走同一套判断。

### 5.40 验「下栏照 Typora 重做 ＋ 侧栏右缘拖动」（2026-09-30，**开窗量过**）

用户 2026-09-30 的原话（三张 Typora 截图一起给的）：

> **修改下栏逻辑。这是 Typora。其中左边圆圈是显示/隐藏侧边栏；第二个是切换
> 代码/所见即所得模式。右边一个极简的统计 token 的显示区。侧边栏如图 2。
> 注意下方变化。并且侧边栏右侧可以自由拖动（如图 3）**

⚠️ 这一节有两件事要分开量：**下栏那两颗按钮 ＋ 一格词数**（点一下就该有反应）
与**侧栏那条可以拖的边**（拖着不放才看得出来）。前者开窗点几下就够，
后者是这一批唯一一件**没有单测看着的行为**（`tests/sidebar-resize.test.ts` 只钉
"夹宽度"与"三个 240 同值"，指针捕获、实时写变量、松手落盘一条都没验，见 §6.3 那条 📌）。

**起实例**同 §5.39（自己的 `XDG_*` ＋ `Xvfb :93` ＋ 那三个 IME 环境变量；
⚠️ 不关 fcitx5 的话点击看着像丢了，而这一节**全靠点击**）。

**一、下栏的样子（三帧）**：

| 步 | 动作 | 该看到什么 | 帧 |
|---|---|---|---|
| ① | 起实例，侧栏**关着** | 下栏**左下角是一颗空心圆圈**；第二颗是 `</>`；**右边只有「N 词」**；⚠️ **没有路径、没有 `● 已修改`、没有模式名、没有「严格」、没有字符数/行数** | `40-1-侧栏关着.png` |
| ② | 点那颗圆圈 | 侧栏**摊开**，那颗**当场变成左向折角 ‹** | `40-2-侧栏开着.png` |
| ③ | 点 `</>` | 进源码模式，`</>` **变成强调色**；再点回所见即所得 | `40-3-源码模式点亮.png` |

**判据两条**：
- **① 那"没有"的一串**是这一批的重点（用户答「其余全删」）——照 Typora 那张图
  一格一格对，**多出来的任何一格都是没删干净**；
- **② 那颗按钮换了形状**才算过。⚠️ 只验"侧栏开了"不够：这一批有一半是
  **图标跟着状态变**（关着＝空心圆圈、开着＝左向折角，用户给的三张图里就差这一处），
  两颗图标换错方向（开着的时候还画圆圈）是这一格最容易犯的错。

**二、那格词数的悬停**：鼠标**停住**在上面约 1 秒 → 弹出
「N 词 · M 字符 · K 行 · 约 J 分钟」。
⚠️ 用 `xdotool mousemove` 之后**要等**：`title` 提示不是即时弹的（实测 **2.5 秒**够）。
⚠️ 那个提示框由 **WebKitGTK 自己画**（不是我们画的 DOM），`import -window root`
**抓得到**——2026-09-30 实测抓到了（`40-7-悬停词数.png`；空文档那一份显示
`0 words · 0 characters · 0 lines · about 1 min`）。⚠️ 但**别把它当硬判据**：
它画在窗口**外面**（那一帧里提示框整个落在窗口下缘之下）、位置由窗管摆，
换个环境就不一定抓得到。抓不到时**不要**就此判"提示没接上"，换个判据：
`FOLIO_EVAL_JS` 那一路在本仓叫 `nota_dev_*`（见 §5.4），或者只看那一格的
`title` 属性在不在（悬停行为本身是浏览器的活，不是我们的代码）。

**三、拖侧栏右缘**（三帧）：

| 步 | 动作 | 该看到什么 | 帧 |
|---|---|---|---|
| ④ | 指针移到侧栏右缘（**命中区是那一栏最右 6px**，见 `styles/sidebar.css`） | 光标变 **`col-resize`**（左右双箭头），边缘出现**一条强调色竖线**（宽 **2px**，不是那 6px 全涂色） | `40-4-悬停把手.png` |
| ⑤ | 按住往右拖到约 380px 宽（**不松手**） | 侧栏**当场跟着变宽**，正文跟着让位；整窗口光标都是 `col-resize`、拖蓝选中**没有发生** | `40-5-拖动中.png` |
| ⑥ | 松手，然后**重开实例** | 宽度**还是刚才那个**（≈380） | `40-6-重开还在.png` |

**判据两条**：
- **⑤ 拖动期间正文不许被选中**——不关 `user-select` 的话整屏文字会被拖蓝，
  而那是这一格唯一一处"看着像坏了"的表现；
- **⑥ 重开还在**才算整条链通了（`--sidebar-width` → 松手落盘 → `applyTheme` 写回）。
  ⚠️ **只验 ⑤ 会把"没落盘"放过去**：变量是写在 `<html>` 上的，当场一定生效，
  落盘那段错了也一样好看。

⚠️ **拖到最窄/最宽要停在 180 / 480，不是 0**（`夹侧栏宽`）：往左拖过头，侧栏
**不许消失**——拖成 0 宽等于把它弄丢了，而丢的方式是"看不见"，用户找不回来。
⚠️ 这一条**单测里量的是函数**（`tests/sidebar-resize.test.ts` 第二组），
窗口里要确认的只是"那一刀真的接在那条拖动路径上"：往左猛拖到底，侧栏还剩一条窄边。

**实测（2026-09-30，本机 `:93`；窗口在根坐标 `150,70`、1100×760）**：

| 帧 | 量到的 | 结论 |
|---|---|---|
| ① | 左下角 ○ ＋ `</>`，右边只有 `0 words`；路径 / `● 已修改` / 模式名 /「严格」/ 字符 / 行**一格都没有** | 过 |
| ② | 侧栏右缘落在 **x=389**（左缘 150）⇒ **宽 239 ≈ 出厂 240**；那栏一直画到 y=830（窗口底），TabBar 与 StatusBar 只剩正文那一列；图标变成 ‹ | 过 |
| ③ | `</>` 由灰变 **`#78AEED`**（强调色） | 过 |
| ③b | 鼠标停在词数那格 2.5 秒 | 弹出 **`0 words · 0 characters · 0 lines · about 1 min`**（那个框画在窗口下缘**之外**） | `40-7-悬停词数.png` |
| ④ | 命中区 x=383~389；悬停时 **x=387~388** 出 2px 的 `#78AEED` 竖线 | 过（2px ＝ CSS 里的 2px ⇒ 本机 **DPR=1**） |
| ⑤ | 按住拖到根坐标 530：右缘 529 ⇒ **宽 379**；正文区（x 600~640）取样只有 `#222226`，**没有拖蓝** | 过 |
| ⑤b | 继续往左猛拖到 x=40：右缘停在 **329** ⇒ **宽 179 ≈ 下限 180**，侧栏**没有消失** | 过 |
| ⑥ | 松手后 `settings.toml` 里出现 **`sidebar_width = 381`**；杀进程重开、再点开侧栏，右缘 530 ⇒ **宽 380** | 过（整条链通了） |

⚠️ 量宽度那条命令（跳变点就是侧栏右缘）：

```sh
magick /tmp/frame.png -crop 1400x1+0+450 +repage txt:- |
  awk -F"[,:]" 'NR>1{print $1, $3}' | awk '{c=$2; if(c!=p){print $1, c; p=c}}'
```

⚠️ **陷阱一：这一节要验第 ⑥ 帧，`cargo build` 不能省**。2026-09-30 第一次跑
这一节时，`target/debug/nota` 还是前一天 21:59 编的，而 `appearance.rs` 里的
`sidebar_width` 是当天 20:18 才加的；当时只跑了 `npm run build`（那是**前端**的），
于是后端整个不认识这一格——**拖照样拖、松手照样松，落盘那一发悄悄没发生**，
重开必回旧值。⚠️ **第 ⑥ 帧是唯一抓得住它的那一帧**（前五帧一定全好看）。
旁证是那时侧栏宽度为 **486px**（既不是 240 也不是 480）：后端不给这一格 ⇒
`applyTheme` 算出 `NaN` ⇒ `setProperty("--sidebar-width", "NaNpx")` 把
`theme/base.css` 里那个 240 **顶掉**、自己又不合法 ⇒ `width` 整条声明失效、
退回 `auto`，宽度由内容（那句 "No folder is open yet…"）撑开。
同批已给 `applyTheme.ts` 补上 `Number.isFinite` 兜底（见 `docs/07` §4），
所以**再量出 486 就说明那道兜底被谁摘了**；但**"二进制是旧的"这一条兜底治不了**，
只能 `cargo build`。判新旧就一句：`ls -l --time-style=full-iso
src-tauri/target/debug/nota` 的 mtime 该**晚于** `src-tauri/src/settings/appearance.rs`。
⚠️ 顺带：这一节的截图坐标都是**根坐标**（`xdotool` 与 `import` 都吃这个），
而 `import` **抓不到鼠标指针**——④ 那帧的量法是量那条竖线，不是量光标形状。

---

### 5.41 验「底栏悬停才出现的那两颗 ＋ 两个小菜单」（2026-09-30 晚，⚠️ **没跑**）

用户当晚的原话（五张参考图一起给的）：

> **再修改一下底栏的逻辑。平时如图1，当鼠标移到区域内时，如图2,3,4,5**
> （可以在"字数统计"小菜单修改是显示哪一个统计量）

⚠️⚠️ **这一节是"该验什么"的清单，不是"验过了"的记录**——截至写下这一行为止
**一次都没跑过**。改动本身只过了**静态**那几道（`npx tsc --noEmit`、
`node` 跑 `tests/status-metric.test.ts` 10 条、`bash tools/i18n-check.sh`、
`bash tools/doc-sync-check.sh`），它们**一条都不碰渲染、不碰指针、不碰 CSS**。
具体没验的三件（`tests/status-metric.test.ts` 文件头那段也写着）：

1. **鼠标移进这一栏，两颗按钮真的会现形吗**——判据是 `styles/tabs-status.css`
   里 `.status-aux` 的 `opacity: 0` 与 `.statusbar:hover` / `:focus-within`
   两条。⚠️ **这一条只能靠悬停着截图**：`.status-aux` 用的是 `opacity` 不是
   `display`，**普通整页截图里它们也是"透明但占位"的**，画错了看不出来。
   ⚠️ `import` / `FOLIO_SNAPSHOT` 那一套**抓不到鼠标指针**，也不产生"指针停在哪"
   这件事——要用 `xdotool mousemove` 把指针挪进去、**停住再截**（§5.40 那套
   合成输入的先例）。
2. **两个小菜单弹出来的方向对不对**——`StatusBar.tsx` 里量的是**底栏顶边**，
   `.status-menu-anchor .menu-popup` 写的是 `bottom: calc(100% + 5px)`。
   ⚠️ 量错一行就会**弹到窗口外面去**（这条栏贴着窗口底边），而这是个
   **一截图就看得出来**的错：菜单该在那一栏的**上面**。
3. **点一项真的换了那一格吗**——`onPickMetric` → `updateSettings` →
   重渲染这条链中间那一跳（真 React 渲染）没有测试看着。⚠️ **验收口诀同 §5.40 的
   陷阱一**：改完 `appearance.rs` 必须 `cargo build`，否则落盘那一发悄悄不发生，
   症状是"菜单里选了、当场也变了、重开又弹回 `0 词`"。
   判新旧仍是 `ls -l --time-style=full-iso src-tauri/target/debug/nota` 的 mtime
   该晚于 `src-tauri/src/settings/appearance.rs`。

⚠️ 还有一件**已知做不了**的，别当成漏验：参考图3 那个**很长的语言列表**
（English (US) / Deutsch / Français …）**故意没做**——WebKitGTK 没有"枚举已安装
词典"的接口（`commands/webview.rs` 只暴露开/关），所以那个菜单里只有
`自动检测语言`（＝开）与 `不使用拼写检查`（＝关）两项。
⚠️ 这一件事与"要不要自己带一个拼写引擎"是**同一条轴**，还等用户拍板；
在那之前**别照着图3 把那串语言名摆上去**——摆了就是画饼。

---

### 5.42 再验「`*` 那一对真的落成斜体、盘上真的没有反斜杠」（BUG-54 二次，2026-09-30 深夜，**开窗量过**）

用户那一天的原话：**「还是会自动插入斜杠。渲染仍未成功。」**（附截图：`*你好*` 是正体、两颗星都在）。
⚠️ **同一条 BUG 他报了两回**，所以这一遍是**逐字节量过的**，不是"看着像斜体"。

跑法与 §5.37 同一套（自己的 Xvfb `:93` ＋ 隔离 `XDG_*` ＋ `NOTA_DEBUG=1`），
⚠️ **两份坑都又踩了一遍，照旧记着**：① 中文 `xdotool type` 要带 `LANG=C.UTF-8`
（不带是 `Invalid multi-byte sequence encountered`，一个字都进不去）；
② 动手前先确认是**所见即所得**——源码模式走 CodeMirror、**压根不跑 Milkdown 插件**，
自动配对在那一边**不存在**，看着就像"修了没生效"。

**隔离实例**：`XDG_CONFIG_HOME=/tmp/nota-vis-0930/config`、`XDG_DATA_HOME=…/data`
（**新建的空目录 ⇒ 起实例就是所见即所得**；2026-10-07 起**任何**实例都是这样，不用先改配置）；
二进制是 `src-tauri/target/debug/nota`，前端由 vite（`:5273`）热供 ——
⚠️ **本批只改了 `.ts`，不必 `cargo build`**（但改了 Rust 就必须重建，见 §5.40 陷阱一）。

**两条路各量一遍，判据是"剪贴板里的字节"**（不是截图）：选中全部 → `Ctrl+C` →
容器里 `xclip -selection clipboard -o | od -c`。

| # | 现场 | 怎么敲的 | 剪贴板里的字节 | 结论 |
|---|---|---|---|---|
| ③ | `x*你好` —— **第三颗星不敲**（用户报的就是这条） | 敲 `x`，敲 `*`（自动补出闭星号），再用 `xdotool type` 打 `你好` | `x * 344 275 240 345 245 275 * \n` | **`x*你好*`、零个反斜杠** ✓ |
| ① | `abc*abc*` —— 三颗键全敲 | 在一行已有的 `abc` 后面打 `*abc*` | `a b c * a b c *` | **零个反斜杠** ✓ |

⚠️ **`od -c` 里那两串八进制数就是中文**：`344 275 240` = `你`、`345 245 275` = `好`——
**一条反斜杠（`134`）都没有**，而修之前这里会出现 `\ *`。

**屏幕上**（所见即所得那一屏，`magick -crop … -scale 350%` 放大看的）：

- 两行都是 **`x` 正体 ＋ `你好` 斜体**、`abc` 正体 ＋ `abc` 斜体；
- 每一个定界符旁边有一颗**灰的 `*`**——那是即时渲染画的标记（**星号没被吃掉**，
  用户想改回字面星号仍看得见它在哪儿）；
- ⚠️ 切到源码模式（`Ctrl+/`）读到的形状与上表逐字相同，**源码模式里那两颗星是
  CodeMirror 的语法高亮画成小号灰上标**，看着既像多了个空格又像少了字符，
  看不清就裁一块放大（同 §5.37 那条）。

**收工**：实例已 `kill`（先 `pgrep -af 'target/debug/nota'` 认准 PID，**没用 `pkill -f`**），
`ss -lx | grep nota` 与 `pgrep` 两边都空了、`/run/user/1000/nota.sock` 也没了。
⚠️ **这一步不是客套**：起完不退，下一次**普通启动**会被单实例机制静默转交
（`exit(0)`、无输出、无窗口），症状就是用户报过的「**开不了窗口**」。

#### 2026-10-17 扩展：`_` / `~` / 反引号 / `=` 的开窗复验

这一遍用 `DISPLAY=:99`、新的 `XDG_CONFIG_HOME` / `XDG_DATA_HOME` 起
`src-tauri/target/debug/nota`，前端由 `vite :5273` 热供。逐行键入后，
**选中全部 → `Ctrl+C` → `xclip -selection clipboard -o`** 读到：

```text
x`code`
x*abc*
x~2~
x==hi==
x**bold**
```

屏幕上分别显示行内代码、斜体、下标、高亮与粗体；定界符不再作为字面文字留下。
⚠️ **这一遍当场抓到并修掉一个真问题**：反引号最初只把第一个字符包成
`inlineCode`，继续输入会落成 ``x`c`ode``。原因是 `inlineCode` mark 不是右侧
inclusive 的，`storedMarks` 在一笔事务后没有继续续上；现在 `appendTransaction`
在光标紧贴行内代码尾巴时重新续 mark，直到用户再敲反引号才收笔。修复后同一输入
落盘是干净的 ``x`code` ``。截图是
`/tmp/nota-smart-ui3/window-clean.png`（本次临时实例，未作为仓库资产保存）。

### 5.43 验「八个行内标记是**开关**，不是"只会包"」（BUG-57，2026-09-30 深夜，**开窗量过**）

用户那一天的原话：**「现在选中已经加粗的文本，再按 `Ctrl+B`，会再加两个 `*`。应该是去掉。
类似的，`Ctrl+I`、`U`，排查代码。此问题仅源码或分栏模式有。」**
跑法与 §5.42 同一套（自己的 Xvfb `:93` ＋ 隔离 `XDG_*`，本批目录 `/tmp/nota-vis-b57`），
⚠️ **两份坑照旧**：中文 `xdotool type` 要带 `LANG=C.UTF-8`（本批**全程只用 ASCII 的 `x`／`y`**，
所以没撞上）；动手前先确认在**源码模式**（这一次是 `Ctrl+/` 从所见即所得切过去的）。

**判据是"剪贴板里的字节"，不是截图**：每次动手前后都 `Ctrl+A` → `Ctrl+C` →
容器里 `xclip -selection clipboard -o | od -c`。**中文那几串八进制数这里没有**——
本批刻意用单字母 `x`／`y`，读数一眼能看出来。

**每一轮的"选中"也是量过的**：`Ctrl+Home` ＋ `Right`×n ＋ `Shift+Right`，
按 `Ctrl+B` 之前先 `Ctrl+C` 一次，确认剪贴板里**只有那个字母**（不是"看着像选中了"）。

| # | 动手之前 | 敲的什么 | 剪贴板里的字节 | 结论 |
|---|---|---|---|---|
| ① | `**x**`，选中 `x` | `Ctrl+B` | `x` | **摘掉了** ✓（修之前这里是 `****x****`） |
| ② | `x`（① 的结果） | 再 `Ctrl+B` | `* * x * *` | **又包回去** ✓（拨两下回到原样） |
| ③ | `*y*`，选中 `y` | `Ctrl+I` | `y` | **摘掉了** ✓ |
| ④ | `y`（③ 的结果） | 再 `Ctrl+I` | `* y *` | **又包回去** ✓ |
| ⑤ | `<u>x</u>`，选中 `x` | **菜单 Format → Underline** | `x` | **摘掉了** ✓ |
| ⑥ | `==x==`，选中 `x` | `Ctrl+Shift+H` | `x` | **摘掉了** ✓ |
| ⑦ | `x`（⑥ 的结果） | 再 `Ctrl+Shift+H` | `= = x = =` | **又包回去** ✓ |
| ⑧ | `**x**`，**整段**选中 | `Ctrl+B` | `x` | **摘掉了** ✓（这是另一种几何形态：定界符**在选区里**） |
| ⑨ | `***x***`，选中 `x` | `Ctrl+B` | `* * * x * * *` | **一颗字都没动** ✓（歧义那一路，**没有**变成 `*****x*****`） |
| ⑩ | `x`，选中 `x` | `Ctrl+U` | `x` | ⚠️ **没反应** ✗ —— 见下 |

**⑧ 与 ⑨ 是这份账里最该留意的两行**：它们正好是 `editor/source-mark.ts` 里那两种几何形态
（`**|x|**` 与 `|**x**|`）和那第三种结果（`{结果:"不动"}`）。⚠️ ⑨ 尤其重要——
**它要是判错了，得到的是一个不可逆的 `*****x*****`**，本批**实测不是**。

⚠️ **⑩ 是这一遍新撞出来的，与 BUG-57 不是同一条病**（已登记 **BUG-58**）：
**`Ctrl+U` 这颗键根本到不了应用**——源码模式与所见即所得两边都按过，**文档一个字节不变**
（`x` 还是 `x`）；而**同一条命令走菜单（⑤）是好的**。⚠️ 同一次量的另外三颗
（`Ctrl+B` ①、`Ctrl+I` ③、`Ctrl+Shift+H` ⑥）**都到得了**，所以不是"Ctrl 那一族全废了"，
**死掉的恰好是 U 这一颗**——WebKit 内建编辑命令里 B / I / U 是一组，
而 `src-tauri/src/format_keys.rs` 那层捕获控制器**只拦了 B 和 I**（文件里那张表的
`0x0062` / `0x0069` 两条）。⚠️ **这与 `docs/10` 里"`Ctrl+U` 按下去 +7 字节"那笔旧账对不上**——
旧账记的是 2026-09-27、**未见得是同一种到达路径**（`docs/07` BUG-49/53 那两行写着：
当年那个"下划线有用"是 **WebKit 自己**执行 `execCommand` 插的 `<u>`，而 PM 恰好认 `<u>`），
**本批量到的是"一个字都没变"**，两种说法**只能以现量的为准**，但那笔旧账**不删**
（编号与历史照旧留着）。⚠️ **这一条本批没往下查**（它是键位到达的问题，
与"开关"那套判据无关），要么把 U 补进 `format_keys.rs` 那张表，要么走用户那条
「快捷键可改」自己换一颗——**两条都要用户点头**。
📌 **2026-10-04 下午补记（结论反了，别照上面那两句动手）**：这两条出路**都已作废**。
写 `tests/key-conflicts.test.ts` 时当场查出来——根因**不是** `format_keys.rs`（与这颗键无关，
所见即所得那边本来就是好的），而是 `source.ts` 那份撞车名单**漏了 `Mod-u`**：CodeMirror 的
`historyKeymap` 里那条 `undoSelection` 带 `preventDefault: true`，`ui/useMenus.ts` 那句
`if (e.defaultPrevented) return;` 于是**放行整颗键**，而它本身是空操作 ⇒ 屏幕上"什么都没发生"。
⚠️ 上面那句「WebKit 自己执行 `execCommand`」的解释**也跟着作废**（同一个键在**两种模式下**
量了两次，源码模式才是这次那条路）。**修后复验的读数见 §5.47 ②**：名单补上 `Mod-u` 之后，
源码模式里按 `Ctrl+U`，正文当场变成 `<u>下划线</u>`（占位词被选中），存盘落的是那串字节。

**收工**：实例已 `kill`（先 `pgrep -af 'target/debug/nota'` 认准 PID，**没用 `pkill -f`**；
⚠️ 认准的那一步这次**不是走过场**——`/proc/<pid>/environ` 里先确认了
`DISPLAY=:93` ＋ `XDG_CONFIG_HOME=/tmp/nota-vis-b57/config` 才动手，
宿主机上可能还有用户自己在 `:0` 上的窗口），`ss -lx | grep nota` 与 `pgrep` 两边都空了、
`/run/user/1000/nota.sock` 也没了。⚠️ 理由同 §5.42 末尾：起完不退，
下一次**普通启动**会被单实例机制静默转交（`exit(0)`、无输出、无窗口）。

### 5.44 验「侧栏开合那 160ms 真的在跑、而拖动没被它拖慢」（2026-09-30 深夜，**开窗量过**）

判据就一条：**两个方向都要拍到"既不是 240 也不是 0"的中间帧**——只看首尾两帧的话，
"加了动画"和"没加"长得一模一样。另加一条反向判据：**拖动那条路不许因此慢半拍**。

跑法同 §5.43（自己的 Xvfb `:93` ＋ 隔离 `XDG_CONFIG_HOME`，脚本 `/tmp/nota-vis-c/`，
帧在 `/tmp/nota-vis-c/shots/`），量的是**侧栏右缘那条 1px 边框的 x 坐标**。

**① 收起（`Ctrl+Shift+L`）—— 每一帧都是从按下那一刻起算**

| 时刻 | 右缘 x |
|---|---|
| 102ms | **222** |
| 169ms | **81** |
| 396ms | **6** |
| 619ms（终态） | **0** |

⚠️ **中间那两帧才是重点**：没有 `transition` 的话四帧会是同一个数（要么 240 要么 0）。
终态是干净的编辑区底色 `(34,34,38)` 通到底，**没有残留的 6px 把手**（`border-right-width`
跟着一起收了，见 `styles/sidebar.css`）。

**② 展开（同一个键）**：抓到的第一帧 **5** → 终态 **240**（＝ `theme/base.css` 里
`--sidebar-width` 的那个 240）。

**③ 拖动那一路（不许有阻尼）**，同一个实例里接着量：

| 动手 | 落点 | 盘上 |
|---|---|---|
| 在 x=236 按住 | 400 | `sidebar_width = 400` |
| 按住不动 0.6s | 360 | `sidebar_width = 360` |
| **按住不放**，把指针从 360 一把甩到 180，**80ms 后**取一帧 | **180** | `sidebar_width = 180` |

⚠️ **最后一行是判据**：`transition` 若还挂在拖动上，80ms 时那条边应该还走在 360→180
中间（160ms 缓动的一半上下），量到 **180** 就说明
`body.resizing-col .sidebar { transition: none }` 真生效了。
⚠️ x=240 那一下**点空过**：把手的命中区是右缘**往里** 6px（`right: 0; width: 6px`），
x=240 正好在区外——这与 §5.40 里那条注意是同一件事。
⚠️ 第一次拖完读到的 400 是**截图赶在重排之前**的假象（按住不动 0.6s 再读就是 360），
**别当成"拖完会漂"**。

⚠️ **本批没量到的两条，不许当成已验**：① `@media (prefers-reduced-motion: reduce)`
那一段只是照 `docs/04` §3.2（toast）＋ `menubar.css` / `extras.css` 的惯例写上的，
**没在开窗里把系统设置改成 reduce 试过**；② 折叠态那颗 `inert`（Tab 焦点与读屏进不去）
**没有实际按 Tab 走过一遍**。

**收工**：实例已 `kill`（`pgrep -af 'target/debug/nota'` 认 PID →
`/proc/<pid>/environ` 里确认 `DISPLAY=:93` ＋ `XDG_CONFIG_HOME=/tmp/nota-vis-c/config`
才动手，**没用 `pkill -f`**）。⚠️ 事后 `pgrep` 还剩一条 **`DISPLAY=:0`** 的——
**那是用户自己的窗口，没碰**。

### 5.46 验「照 Typora 改公式那三件事」（2026-10-04 深夜，**三件都开窗点过**）

本批（`docs/07` BUG-60/61/62 ＋ 目检抓到的 BUG-63/64）的判据一半在纯逻辑测试里、
一半只能开窗看。窗口按 §5.1 那四步起在 **`:93`**，另加两条本批特有的：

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

⚠️ `XDG_RUNTIME_DIR` 那一换**必须在起进程时给**（`single_instance.rs::socket路径` 读它），
事后换没用。⚠️ `GTK_IM_MODULE=gtk-im-context-simple` ＋ `XMODIFIERS=@im=none` 是 §5.4
那条（宿主 `fcitx5` 会抢合成按键）——本批**要打中文**（`$ 你好 $`），不设这一对连 ASCII
都可能被组词吃掉。⚠️ `LANG`/`LC_ALL=C.UTF-8` 也是 §5.4 那条（`xdotool type` 打多字节要它）。

**① 空格判据（BUG-62）——过，⚠️⚠️ 但这一条当天下午就被整条撤回了**（用户当天在这条判据上
撞上 `$ \LaTeX $` 不再渲染，拍了「整条撤回」；`收严公式` 已删干净）。**下面这段读数只对
2026-10-04 上午那一刻有效**，撤回之后的行为与它的相反，见 §5.47。留着它是因为：它记着
"这条判据**确实**按设计工作过"——撤回**不是**因为它没生效，而是因为它生效得太宽。

夹具里三条（`- $ 你好 $` / `- $你好 $` / `- $ 你好$`）
打开就是**普通文字**，`价格 $100 和 $200 元` 也是；`$x^2+\alpha$` 照旧渲染成公式。
⚠️ **打字那条路单独量了一次**：在行尾敲 `$ 你好 $`（`xdotool type`），屏幕上留着的
就是那五个字符、**没变成公式**（这一条是"解析器怎么读我就怎么转"那条口径的另一半）。
⚠️ 存盘这条走 `Ctrl+S` 之后 `cat` 盘上的文件：那三行**逐字节没动**。

**② 空的 `$$`（BUG-61）——过。** 行尾敲 `$$` ＋**一颗空格**：那行留着一串 `$$ `（**没**建块，
旧行为是当场变成一块空白公式）。接着敲**回车**：建出一个空块公式，源码框里是
`$$\n$$\n`、中间一行是提示「空的公式块·点一下就能写 LaTeX」，光标落在中间那一行。

**③ 命令候选弹窗——过（两种形态）。** 块公式与行内公式的源码框里各敲一个 `\`：都弹出
常用十列（`\frac` 旁边画着分数线、`\right` 画着一个自适应的右括号、字号与列宽都没顶出
正文列）。敲 `\fr` 筛成一条、敲 `\sq` 筛成一条（**筛选之后选中回到第一条**）、回车收下
（源码变 `\sqrt{}`、**光标落在 `{}` 里**、弹窗收起、面板留在编辑态）、鼠标点一条同样收下
（收完光标仍在源码框里 —— **焦点没被 ProseMirror 顶掉**）。行内那一档弹窗是**行内 `span`**
那一棵，贴在源码下面，形态与 Typora 那张截图同型。

**⚠️ 目检当场抓到的两处（都已修，`docs/07` BUG-63／64）**：
- **只装得下九条**：`math.css` 那条 `max-height: 220px` 是照"一条约 21px"估的，
  真窗口里按截图量出来**一条 24.7px**（`\frac` 那条最高、`\alpha` 那条最矮，取的是行距）
  ⇒ 220px 放九条；第十条 `\theta` 在框外，而按 ↓ 到第十条时**列表不滚**——选中"消失"了
  （截图里十行一条高亮都没有）。删掉那条上限后同一窗口复验：十行全在，
  按九下 ↓ 高亮**停在 `\theta` 上**。
- **`\right` 那行是红的**：预览那一格画出来的是 KaTeX 的 `ParseError` 红字
  （样本吃的是"空串 = 跟名字一样"的兜底，而 `\right` 离了配对的 `\left` 立不住）。
  样本换成 `\left. x \right)` 之后那一格画出一个右括号。

⚠️ **本批没量到的（不许当成已验）**：`Tab` 收下那一颗（只点了回车）、`Escape` **第一下
只收弹窗**（那一下是弹窗与面板一起收的，没分两步看）、physics 开着时那个**小角标**、
候选列贴到**正文右边界**时会不会顶出去。

⚠️ **夹具上踩的一个坑（不是缺陷）**：夹具里写过一行"只有一个 `$$` 加空格"，
结果**后面整篇都被当成一块块级公式**（`remark-math` 的 flow 数学没闭合就吃到文末），
屏幕上剩下的部分成了一行红色的 KaTeX 报错。⚠️ 这是**上游解析器的行为**、与本批无关
（`收严公式` 只管 `inlineMath`），但要验"空的 `$$` 别成公式"**不能靠文件里的 `$$`**——
那一条是**输入规则**，得在窗口里敲。

**收工**：那两份实例都按显式 PID `kill` 掉（每次先 `tr '\0' '\n' < /proc/<pid>/environ`
确认 `DISPLAY=:93` ＋ `XDG_RUNTIME_DIR=/tmp/nota-93` 才动手，**没用 `pkill -f`**）。
⚠️ `pgrep -af 'target/debug/nota'` 里那条 **`DISPLAY=:0`** 的**是用户自己的窗口，全程没碰**；
`:93` 那份 Xvfb 留着（下次目检还用得上）。

### 5.47 验「撤回第五格」＋「BUG-58 结清」（2026-10-04 下午，**两件都开窗量过**）

本批两件事都是**用户当天报的**（①「突然正常输入也没法预览LaTeX了」②BUG-58），两件的判据
都不在纯逻辑测试里——①是"屏幕上渲不渲染"、②是"一颗键到不到得了应用"。窗口按 §5.1 那四步
起在 **`:93`**，另加 §5.46 那两条（`XDG_RUNTIME_DIR` 必须**起进程时**换、`GTK_IM_MODULE=simple`
＋ `XMODIFIERS=@im=none`）。

⚠️ **本批踩的一个坑，值得单独记**（两次栽在同一处）：`pgrep -af 'target/debug/nota'` 会
**同时命中包着它的那个 `bash -c`**（命令行里带着同一串字面量），于是"确认 `environ` 之后再
`kill`"那条规矩**核错了进程**——`/proc/<pid>/environ` 里没有 `XDG_RUNTIME_DIR=/tmp/nota-b58/run`，
`&&` 链断掉，旧实例没死。接着**第二次起实例被单实例 socket（`/tmp/nota-b58/run/nota.sock`）
转交给那个旧实例**，于是"新起的那份"根本没出现——量出来的东西是**上一份实例的状态**
（那一次是"源码模式里按 `Ctrl+U`"，实际跑在一个所见即所得的实例里，读数作废）。
⚠️ **认进程要认 cmdline 那一栏**：真进程长 `./src-tauri/target/debug/nota /tmp/…`，
两个 `bash -c` 包装层长 `…/shell-snapshots/snapshot-bash-….sh`。**先 `pgrep -af` 打印全文、
看清哪一行是二进制**，再 `kill <PID>`。

**① 第五格撤回：过。** 夹具 `/tmp/nota-math/试.md`（`$\LaTeX$` / `$ \LaTeX $` /
`甲 $E=mc^2$ 乙` / `$$\int_0^1 x\,dx$$` / `价格 100$ 起`），**分屏模式**打开：

| 看哪 | 撤回**前** | 撤回**后** |
|---|---|---|
| 右栏 `$ \LaTeX $` 那一行 | **不渲染**（原样的字面文字） | **渲染成 LaTeX 徽标** |
| 右栏 `$\LaTeX$` | 渲染 | 渲染（没变） |

⚠️ **同一条也验了打字那条路**（判据与解析那侧同一把尺子，两侧必须一起撤）：在源码模式里敲
`$ 你好 $`，屏幕上留着的就是那几个字符、**没变成公式**——与实际行为一致。
⚠️ **还量了"撤回的代价"**（要如实记，不是"撤回就没事了"）：
- **所见即所得**里打开夹具、`Ctrl+S` 存盘，`diff` 盘上的文件：`$ \LaTeX $` ⇒ **`$\LaTeX$`**（里外两颗空格没了）。
- **分屏**与**源码**模式里同样存一次：`diff` **没有输出**（逐字节一样）——那两条路不经过序列化。
⚠️ 这两条合起来才是"代价"的完整形状：**空格只在所见即所得那条路上会掉**。用户拍的是
"渲染优先"，方案（另记一处"值两边有没有空格"）留在 `docs/07` §3 第 54 项。

**② BUG-58：过（源码模式那颗 `Ctrl+U` 真到得了应用了）。** 夹具 `/tmp/nota-b58/fix.md`
（一个字节的正文：`<u>x</u>`；`view_mode = "source"` 写在
`$XDG_CONFIG_HOME/nota/settings.toml` 里）。
⚠️ **2026-10-07 起那份配置预置不通了**（`view_mode` 已退休）：要复现这一轮，
起来之后先按 `Ctrl+/` 切进源码模式，再点进正文——那一下是会话内切换，照旧可用。
四步：

1. 起窗口，`xdotool` 点进正文那一行 —— 截图：`<u>x</u>`，光标在行首（**盘上也是这三个字节**）。
2. 按 `Ctrl+U` —— 截图：正文变成 **`<u>` ＋「下划线」三个字（反白选中）＋ `</u>` ＋ `<u>x</u>`**。
3. 按 `Ctrl+S` —— `od -c /tmp/nota-b58/fix.md`：
   `< u > 344 270 213 345 210 222 347 272 277 < / u > < u > x < / u > \n`
   （`344 270 213 345 210 222 347 272 277` 就是「下划线」三个字的 UTF-8）。
4. 收工：`kill` 掉那个 PID（先核 `environ`）。

⚠️ **那三个字是"占位词"，不是"用户打进去的字"**——`editor/source.ts` 里
`切换行内标记(view, "<u>", "</u>", t("Underline"))` 的最后一个参数，空选区时
`@codemirror/commands` 的 `wrapSelection` **插进去并选中它**（截图里反白那一段就是它）。
⚠️ **所以这一条判据是"屏幕上变了字"**，而不只是"按下去没报错"：`Ctrl+U` 若还被 CodeMirror
抓在手里，跑的是 `undoSelection`，那是一个**空操作**——**文件一个字节都不会变**。
⚠️ 这正好补上 BUG-58 首量（§5.43 ⑩）里那句"文档一个字节不变"的**反面读数**。

⚠️ **本批没量到的（不许当成已验）**：
- **所见即所得那一侧的 `Ctrl+U`**：首量（§5.43 ⑩）与本次复验都在源码模式。⚠️ 不过那边
  **本来就没有 CodeMirror**，`撞车键位` 这份名单根本不参与——没量是因为**没有可变量的东西**，
  不是因为"应该没事"。
- **真按键链上的 `e.defaultPrevented`**：本次量的是**结果**（字变了），没再打一遍探针；
  "被放行"这个机理是 2026-10-04 早先量 `document.title` 那一次定的（§5.43 ⑩）。
- **`Alt+↑` / `Alt+↓`**（`故意不摘` 那两条）：本批只核了"它们**仍然**在名单里、且**真的**在撞车"
  （`tests/key-conflicts.test.ts` 第三组），没开窗按。

### 5.48 验「表格里的 `Tab` / `Shift+Tab`」（第 55 项 ②③，2026-10-04，**九条现场都开窗量过**）

窗口按 §5.1 那四步起在 **`:93`**，另加 §5.46 那两条（`XDG_RUNTIME_DIR` 要**起进程时**换、
`GTK_IM_MODULE=gtk-im-context-simple` ＋ `XMODIFIERS=@im=none`）。`xdotool` / `import`
都在容器里跑（宿主没装）。夹具 `/tmp/nota-tab55/表.md`：

```markdown
# 表格 Tab 目检

| 甲 | 乙 |
| --- | --- |
| a | b |

末尾一段。
```

⚠️ **先立基线**：第一次 `Ctrl+S` 会把分隔行 `| --- | --- |` 规整成 `| - | - |`（**所见即所得的
序列化**，与本次改动无关），此后**没有改动的存盘是逐字节 no-op**。所有读数都是**盘上的字节**：
`md5sum` ＋ 正文一起看，⚠️ 另外每步都看 `mtime` 有没有往前走——**"存盘失败"与"存了个没改动的"
是同一个 md5**，只看 md5 分不开。

| # | 现场（点哪儿 · 敲什么） | 期望 | 实测（盘上的字节） |
|---|---|---|---|
| ① | 点数据行第一格正中 `(300,344)` → `Tab` | 光标挪到右边那格，**文件一个字节不动** | md5 `5d068a37` → `5d068a37` ✓；随后打 `1` 落进右边那格（`\| a \| 1 \|`） |
| ② | 接着 `Shift+Tab` → 打 `2` | 挪回左边那格，文件不动 | md5 不变 ✓；`2` 落进左边那格（`\| 2 \| 1 \|`） |
| ③ | 点数据行**最后一格**正中 `(700,344)` → `Tab` | 在表末尾**加出一行**，光标落在新行第一格 | 盘上多出 `\|   \|   \|`（md5 `9811d43b`）✓；打 `3` 落进新行第一格（`\| 3 \|   \|`） |
| ④ | 点**表头第一格** `(300,274)` → `Shift+Tab` → 打 `9` | **这一颗键被吃掉**、什么都不发生（**但焦点必须留在编辑器里**） | md5 不变 ✓；`9` **仍落进同一格**（`\| 甲9 \| 乙 \|`）——这就是"焦点没飞出去"的判据 |
| ⑤ | 点数据行第一格 → `Shift+Tab` → 打 `4` | 上游的绕行：跨行回到**表头最后一格** | md5 不变 ✓；`4` 落进表头第二格（`\| 甲9 \| 4 \|`） |
| ⑥ | 点末尾段落正中 `(270,473)` → `Tab` | **表格外照旧缩进**（`indent` 的两颗空格） | 段落变成 `末尾一段  。`（md5 `16f024f3`）✓ |

⚠️ **③ 是"新增一行"的判据，不是"没报错"**：加出来的那一行在盘上就是字面 `|   |   |`；而 `Tab`
若还落在 `indent` 手里，盘上多出来的是**两颗空格**（`| 乙␣␣ |`）——两个 md5 完全不同。

⚠️ **④ 是"焦点"的判据**：键被吃掉这件事**在文件上没有任何痕迹**，所以判据只能是"吃掉之后接着
打的字还落在同一格里"。这一条第一次量的时候是**红的**（打进去的 `9`／`T` 全都不见），也正是它
把下面那个坑勾出来的。

#### ⚠️ 本批真正花时间的：这颗键在真窗口里根本不是它看起来的样子

第一版判据是 `if (event.key !== "Tab") return false;`——**单元测试 55 条全绿，到窗口里整颗
`Shift+Tab` 是坏的**。抓它的办法：**往页面里塞一条临时调试条**（`position:fixed` 的 `<pre>`，
记 `window` **冒泡阶段**的 `keydown`（这时 `event.defaultPrevented` 已经是"有没有人拦"的答案）
＋ `focusin` / `focusout`）。第一次读数（截图逐行看）：

```
key=Shift shift=true 默认被拦=false target=DIV.ProseMirror editor ProseMirror-focused
focusout from=DIV to=BUTTON          ← 焦点真的飞出去了
focusin  to=BUTTON
key=Unidentified shift=true 默认被拦=false target=DIV.ProseMirror editor
```

⇒ **`event.key` 不是 `"Tab"`，是 `"Unidentified"`**。原因是 **GTK/X11 把 `Shift+Tab` 发成另一个
keysym `ISO_Left_Tab`（`0xFE20`）**，WebKit 给不出名字（`event.code` 也是空的），只有
`event.keyCode` 还是 `9`。上游 `prosemirror-keymap` 认键是先查 `keyNames[event.keyCode]`，
所以**它认得**（"中间那一格"两个方向本来就是它办的），而只比 `event.key` 的那一版把整颗键放行
了——交给浏览器的默认动作，就是"把焦点移出编辑器"。改成
`event.key !== "Tab" && event.keyCode !== 9` 之后再拍同一处：

```
key=Unidentified shift=true 默认被拦=true  target=DIV.ProseMirror editor ProseMirror-focused
```

（`focusout` / `focusin` 那两行**不再出现**，④ 那一格里打的 `9` 也真的落在了格子里。）

⚠️ **探针自己踩的两个坑，记下来省下一次**：
- **宿主没有 `xdotool` / `import`**，一律 `podman exec -u 1000 -e DISPLAY=:93 tauri-dev …`。
  在宿主直接调只会得到 `未找到命令`——⚠️ **那行错与容器里的真实输出混在一起**，第一遍就是
  这么把"存盘那一步没跑"误读成"文件没改动"的。
- 调试条是 `position:fixed; top:0`，攒到十几行就有 ~200px 高，**正好盖住表头那一行**：后面
  几次点击全落在它身上（读数里冒出来的 `target=BUTTON.status-btn status-aux` 就是焦点跑到
  底栏那个开关上了）。给它加 `pointer-events:none` 之后立刻恢复。

⚠️ **本批没量到的（不许当成已验）**：
- **`CellSelection`**（拖选多格 / 点中格子边缘选整格）：⚠️ 点边选整格**真会发生**——本批有两次
  点 `(588,344)` 就落在列边界上（调试条显示 `resize-cursor`），读数当场作废。那条路上 `Tab`
  的行为**本批没量**（单测里也没有：`goToNextCell` 自己认得 `CellSelection`，本条的判据一个字
  都没为它加）。
- **源码模式**：那边 `Tab` 没有任何人绑，本条也只动了所见即所得这一边（第 55 项说的是表格）。
- **`Mod-]` / `Mod-[`**（上游那两条同族键位）：没按。

---

### 5.49 验「关于那四页 ＋ 许可证框 ＋ 设置页那批『全删』」（2026-10-04，**开窗量过，抓出两个真缺陷**）

这一批的代码是「关于」重排（用户三句话）＋ 设置页解释性文案「全删」。
⚠️ 它是**纯删减 ＋ 换排版**，四道闸一个都盖不住"删完之后每一页看着还顺不顺眼"，
所以**必须开窗**。这一节就是那次的现场。

#### 跑法

窗口起在 **`:94`**（`Xvfb :94 -screen 0 1400x900x24`，宿主上那个进程；
⚠️ `/tmp/.X11-unix` 两边是同一个，所以**截图在宿主取、`xdotool` 在容器里跑**）：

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

⚠️ 隔离 `XDG_RUNTIME_DIR` 那条**照旧不能省**（`nota.sock` 单实例，见 §5.28）；
⚠️ 收工**必须把自己这份实例退掉**，否则下次开窗的人（通常是用户本人）会把窗口
交给那个看不见的实例然后 `exit(0)`（§5.28 那条）。

进「关于」的路：菜单栏 `关于 → 关于 Nota`（`about.about` **没有助记键**，
所以只能点菜单——`Alt+M` 先开菜单栏不必要，那一栏默认就画着）。

#### ① 「关于」首页 ＋ 三个子页

| 画面 | 看到什么 |
|---|---|
| 首页 | 大图标 ＋ `Nota` ＋ 「Nota 贡献者」＋ 版本胶囊 `0.3.0`；下面**四行**：故障排除 `(T)` / 权限列表 `(P)` / 鸣谢 `(C)` / 法律信息 `(L)`，行尾 `›` |
| 故障排除 | **两张表**，小标题「编译信息」「本机信息」；数据是真的（下表） |
| 权限列表 | 表头「权限说明 ｜ 备注」＋ 十条 |
| 鸣谢 | 只有条目（Tauri / React / Milkdown·ProseMirror / KaTeX / Mermaid / mlua·Lua / vscode-icons …），**底下那句 `THIRD-PARTY.md` 的指引没了** |
| 法律信息 | 蓝色带下划线的「**BSD-2-Clause 许可证**」＋ 「版权所有 (c) 2026, Nota 贡献者」 |

「故障排除」这一遍**实测值**（这台机器、这一份 `debug` 构建，是判据也是留档）：

| 格 | 值 |
|---|---|
| 包版本 | `0.3.0` |
| 编译时间 | `2026/10/4 19:17:07` |
| 编译主机 | `toolbx` |
| 编译平台 | `Linux 7.2.7-200.fc44.x86_64` |
| 目标三元组 | `x86_64-unknown-linux-gnu` |
| 构建档案 | `debug` |
| `rustc` / `cargo` | `1.98.1 (…Fedora 1.98.1-1.fc44)` ／ `1.98.1 (…1.98.1-1.fc44)` |
| `node` / `npm` | `v22.23.1` ／ `10.9.8` |
| `tauri` / `webkit2gtk` / `gtk` / `mlua` | `2.11.6` ／ `2.0.2` ／ `0.18.2` ／ `0.11.1` |
| 操作系统 / 内核 / 架构 | `Fedora Linux 44 (Toolbx Container Image)` ／ `7.2.7-200.fc44.x86_64` ／ `x86_64` |
| GTK 版本 / WebKitGTK 版本 | `3.24.52` ／ `2.52.5` |

⚠️ **两组数说的是两台不同的机器**——「编译信息」是**打包那台**（`build.rs` 在编译期
写死进 `OUT_DIR/build_info.rs`），「本机信息」是**用户手上这台**（每次现采）。
在容器里跑出来的「编译主机 `toolbx`」正是"容器那台"的直接证据。

#### ② 许可证框

点那个超链接 → **进程内**开出第二层框：标题「BSD-2-Clause 许可证」、正文是
**真的 BSD-2 全文**（`Redistribution and use in source and binary forms…`、
两条 `Redistributions…`、整段 `THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS…`
的大写免责声明），右下角一颗「关闭」。
⚠️ 全文来自**仓库根那份 `LICENSE`**（`?raw`），所以"框里的字与文件里的字一致"
这件事**不是靠人抄对**的——框里根本没有第二份。

#### ③ ⚠️⚠️ 抓到的两个真缺陷（当场修掉，都在这一节里）

**缺陷 A —— 「权限列表」那张两张皮的表（右列紧贴着左列）**

第一遍开出来的样子：左列被压到**四五个字宽**，右列紧贴着它排，两列的字连成一句
（`用默认程` ＋ `正文里点到外部链接…` 读起来像一句话）。表本身**合法**，就是读不了。

根因是两条 CSS 撞在一起：`.about-table th, .about-table td` 上那条共用的
`overflow-wrap: anywhere` 把每个单元格的 **min-content 宽度压到一个字**，
而 `table-layout: auto` 于是把左列压到最小、右列紧贴。修法是让列宽**不再由内容反推**：

```css
.about-table-2col { table-layout: fixed; }
.about-table-2col thead th:first-child,
.about-table-2col tbody td:first-child { width: 32%; padding-right: 16px; }
```

改完同一页重拍：表头「权限说明 ｜ 备注」在位，两列各占各的。

**缺陷 B —— 一次 `Esc` 把两层框一起关掉**

「法律信息」→ 点超链接（许可证框开在关于框上）→ 按一次 `Esc`：
**两层一起没了**。按设计只该关上面那层。

根因：`ui/useModalTrap.ts` 认领 `Esc` 时只 `preventDefault()`、**没有
`stopPropagation()`**。它绑在 window 的**捕获**阶段，而 `AboutDialog` 那条
"关掉整个框"的监听器绑在 window 的**冒泡**阶段——`stopPropagation` 会掐掉整段
遍历（包括冒泡阶段对同一个 window 的那次访问），所以加了它就够。
`AboutDialog` 里那句「许可证开着就 return」是**第二道**，留着，两道都要有。

修完重拍：`Esc` → 许可证框没了、**关于框还在原来那一页**（法律信息）；
「关闭」按钮那条路本来就对（回去也是法律信息那页）。

**缺陷 C —— 浮层滚动条压住每行最后一个字**

「故障排除」的 `rustc …(Fedora 1.98.1-1.fc44)` 那一行、许可证正文每一行的**末字**
都被那根浮层滚动条压着（WebKitGTK 在这台机器上是**没有轨道的浮层条**）。
给两个滚动区各留一条 `padding-right: 12px`（`.about-page-body` / `.lic-text`）。
⚠️ `scrollbar-gutter` 管不了浮层条，只能用留白。

#### ④ 设置页那批「全删」：**十一页逐页开窗看过**

`Ctrl+,` 进设置，左栏十一项**逐项点过并各拍一帧**：
文件 / 编辑器 / 图像 / Markdown / 导出 / 外观 / 文档主题 / 快捷键 / 强制专注 / 拓展 / 通用。

判据是**反过来的**——不是"看着好看"，而是**每一页都只剩「设置名 ＋ 控件」**，
一段灰字都没有。逐页确认的结论：十一页全部只剩名字与控件，
`help` 气泡（标签后面那颗 `?`）、`description`（标签下面的小字）、`<Note>` 三段
一个不留。⚠️ 三处**故意留着**，别当漏网：

| 留着的 | 为什么它不是"描述" |
|---|---|
| 「通用 → 界面语言」标签下那行「现在实际在用：zh-CN（这一格存的是设置，可能是「自动」）」 | 它是**当前状态**，随宿主报来的语言变 |
| 「外观 → 界面风格」那颗 `?`（组标题上的） | 里面是"**当前**用的是 X：一句话"，导入档走另一支；值不是字面量 |
| 「文档主题 → 四项作用范围」那一组（一行 `Value`：「只影响显示，文件一个字节都不写」） | 一句话、说的是**后果**（改这儿不动文件），不是描述也不是推荐 |

⚠️ 同批**修回**的两条（`ImageUploadGroup` 里被误删的**错误回执**）：
「上传设置读不出来：…」与「刚才那次没存成：…」。
⚠️ **它们是报错不是文案**：那一组读失败时不画控件、静默 `return null`，
用户看到的是"这一组不在这台机器上"；写失败时只把值弹回去，用户看到的是
"我改的东西自己变回来了"——**两样都像 Nota 坏了，而不像一次可解释的失败**。
删描述那批**不许碰它们**。

#### 没量到的（不许当成已验）

- **`accesskey` 那对括号**（`Alt+T` / `Alt+P` / `Alt+C` / `Alt+L` 到底认不认）：
  这一遍全程用鼠标点的，**没按过那些组合键**。账仍在 `docs/07`。
- **深色以外的界面风格**下这几个框长什么样：只在主机默认那一档看过。
- **「关于」的窄窗 / 大字号**：没把窗口缩小或调大字号再拍。

### 5.54 验「右键菜单整个接管」（2026-10-04，✅ **开窗实拍过了**）

这一批（`docs/04` §2.1d）把 WebKitGTK 那份英文原生菜单**整个拦掉、自己画**。
`tests/context-menu.test.ts` 那 30 条只对账**表对不对**（id 查不查得到、有没有处理器），
**它不开窗、不建 DOM**——画出来什么样、键盘走不走得通、`execCommand` 能不能用，
一条都盖不住。下面这份是**真窗口量出来的账**（`:98` Xvfb ＋ 隔离 `XDG_*`，
配方见本节末）。⚠️ **量出来的第一件事不是"四条命令能不能用"，是六个缺陷**——
它们全是"四道闸全绿"时看不见的那一类。

> ⚠️ **`docs/07` 第 93 项 ⑩ 原来写着"两条只开窗能结的账，本批一笔没结"。这一节就是那两笔的结法。**
> 修完的复验帧留在 `/tmp/nota-目检-右键/`（`01-…` ～ `101-…`），下文引到的帧号都是那批。

#### 0. 开窗第一步抓出来的三条缺陷（都已修，都拍到了前／后两帧）

| # | 症状（量到的画面） | 根因 | 修法 |
|---|---|---|---|
| ① | **模态框里菜单画在遮罩底下**：设置框里右键，菜单画出来却被灰罩盖住，只有一小块露在外面 | `.context-menu` 借的是 `.menu-sub`，而那份 `z-index` 是 `--z-popup`（40），在 `.confirm-backdrop` 的 200 之下 | 新增 `--z-context-menu: 300`（右键菜单**故意**比模态高一档）＋ `.context-sub` 单独一条——子菜单 portal 到 `document.body`，与本体没有 DOM 亲缘关系，**继承不到**本体那条 |
| ② | **菜单里键盘焦点一格都不亮**：`Esc` 能关掉菜单（说明键真的到了），屏幕上却看不出焦点在谁身上 | `menubar.css` 那条 `.menu-item-open` 的注释写着"键盘走到哪一项、哪一项的子菜单开着"，**可三处算这个类的地方都只认"子菜单开着"**；图标行那边更彻底——借的是 `bars.css` 给工具栏的 `:focus-visible`，而菜单一开是**脚本** `focus()` 上去的，WebKit 不把它当"键盘操作"，那一圈根本不画（开窗放大 300% 量过：剪刀那颗干干净净） | 三处（`MenuPopup` 平铺项 / `MenuPopup::SubMenu` / `ContextMenu`）把"键盘走到"也也算进 `.menu-item-open`；图标行另挂 `data-current` 属性 ＋ 一条画**焦点圈**的 CSS（画圈不画底色——那一颗可能同时是 `data-on`，改底色会把"这个标记亮着"盖掉） |
| ③ | **`Esc` 收起菜单之后，打的字一个都进不去正文**（`xdotool type X`、字数统计一动不动；原生那份菜单没有这个毛病） | 菜单为了键盘漫游会把 DOM 焦点播种到自己第一项上，收起时**没人还回来**，焦点掉在 `<body>` 上 | `ContextMenu` 加一个 `原焦点` ref（**按落在哪一档挑**，不去读 `document.activeElement`——右键**不会**让正文先拿到焦点），收起时按 `isConnected` 守卫着还回去 |

#### 0.5 ⚠️ 目检工装自己的一条坑：HMR **不重跑** `useEffect(…, [])`

半路加临时探针时踩到的：监听体改了，**跑的还是旧闭包**——表现成"我的修改没生效"，
而临时探针时灵时不灵（`closest(".ProseMirror")` 一度返回 null，让我误判"目标不在正文里"）。
**破法：重启实例**（`kill <PID>` 后按同一套隔离环境重开）。
⚠️ 这一条也解释了上面缺陷② 一度被误判成"按键没送到"。
⚠️ `src/ui/ContextMenu.tsx` 里那两条临时探针**已删净**，`npx tsc --noEmit` 干净。

#### 1. 四档分类（正着来 ＋ **反着来**）

| # | 正着来 | 结果 | 反着来（**这条才是关键**） | 结果 |
|---|---|---|---|---|
| 1 | 正文里右键 → 中文菜单：三排图标 ＋「复制为…」＋「段落 / 插入」 | ✅ 帧 45／63 | 屏幕上**不许**出现 `Cut` / `Copy` / `Inspect Element` 那半截英文 | ✅ 一次都没出现 |
| 2 | **输入框**里右键 → 短菜单、**没有图标行** | ✅ 帧 72／79／88（代码块的语言搜索框——它**住在编辑区里**，正好验"输入框优先于编辑器"那条顺序） | 同上 | ✅ |
| 3 | **侧栏 / 状态栏 / 菜单栏空白**处右键 → **什么都不发生** | ✅ 帧 63／64（用户拍板的取舍，见 `docs/04`） | 不许出现任何菜单 | ✅ 一次都没画 |
| 4 | **标签页**上右键 → 只弹 `TabBar` 那一份 | ✅（那一条本来就在） | **不许两份叠一起** | ✅ 帧 61——"捕获相位 vs 冒泡相位"那处协调唯一的证据 |

#### 2. 输入框那一档：四条 `execCommand` **逐条**在真窗口里试过

| 要测的 | 判据（看得见的行为） | 结果 |
|---|---|---|
| `copy` | 选中一段 → 右键复制 → 右下角出「Copied to clipboard」，且**选中那段还在**（说明 `还焦` 把选区还原了） | ✅ 帧 98／99 |
| `undo` | 搜索框里敲 `hello` → 右键撤销 → 框**空回去** | ✅ 帧 96／97（`Home` 让高亮落在 Undo 上，回车） |
| `selectAll` | 右键全选 → **那一框的字**全被选中；再敲一个字，选中那段被**替换**（不是追加） | ✅ 帧 82／83（设置搜索框）、帧 92／93（语言搜索框：框里只剩新敲的那个字） |
| `redo` | —— | ⚠️ **没单独量**：它和 `undo` 在同一个 `case` 分支里，只有命令名不同 |
| 粘贴（`readText()` ＋ 换掉） | 清空那个框 → 右键粘贴 → 刚复制的字**回来了** | ✅ 帧 100／101（`readText()` **没有被拒**，那一档没有退化成"请按 Ctrl+V"） |

#### 3. ⚠️ 第四个缺陷：输入框那一档**套错了灰名单**（已修）

**症状**（帧 67 放大）：输入框档的短菜单里，最后一条 **`Select` / 全选是灰的**，
而**它其实有实现**（`ui/ContextMenu.tsx::落到输入框` 里那三条 `execCommand` 就有一条是它）。
连带的一个可观察后果：键盘 `End` **不落在最后一条上**，而落在倒数第二条 `Paste`
（`findEdgeEnabled` 会跳过灰项）。

**根因**：菜单的灰名单是 `ui/useMenus.ts` 算的（"命令表里有没有处理器 / 要不要文档 /
光标条件"），而输入框那一档的六条**根本不经过命令表**，实现住在 `ContextMenu.tsx` 自己身上。
两把尺子量两件事，叠在一起正好把 `edit.select` 按灰——它是**按设计**没接进命令表的那一条
（编辑区里的全选走 ProseMirror 原生那套，`tests/context-menu.test.ts` 里有一条测试专门钉着"别顺手接"）。

**修法**：`ui/context-menu.ts` 新增纯函数 `这一档的灰(位置, 灰)`——**输入框那一档一个都不灰**，
其余三档原样透传；`ContextMenu` 在渲染时按 `开.落点` 挑一次。
⚠️ 同一个道理还有第二种情形，只是今天还没撞上：`edit.undo` / `edit.copy` 那一族带 `needsDoc`，
**没有打开文档时整族都灰**——可那时候设置面板里的输入框照样打得开、照样该能撤销。

**复验**：帧 79（`End` 落在 **Select** 上，且它不再是淡字）。

#### 4. ⚠️ 第五个缺陷：焦点没还成时 `selectAll` **选中的是整个文档**（已修）

**症状**（帧 80）：在代码块的语言搜索框里让「全选」落地，**整篇正文**（标题、段落、代码块）
全部被选蓝——再打一个字就是**全篇替换**。这不是"少了个功能"，是**会毁文档**。

**根因**：那三条 `execCommand` 作用在**当前聚焦的那个可编辑元素**上。那一刻焦点没还成
（见第 5 条：选择器把输入框卸载了），`activeElement` 停在别处，于是 `selectAll` 落到文档上。

**修法**：`还焦()` 改成**有返回值**——`isConnected` 为假就如实回答"没还成"，
`undo/redo/select` 与 `换掉()`（剪切/粘贴那条路）**先问这一句，没还成就什么都不做**。
⚠️ 这是一道**守卫**、不是一条新退路：正常情形（框还在）行为一个字没变。

#### 5. ⚠️ 第六个缺陷：语言选择器**抢按键**（已修）

**症状**：在代码块的语言搜索框里右键、用键盘，
- `Enter`：**一边收语言、一边关掉选择器**，菜单里那条命令轮到自己时输入框已经被卸载（→ 接上第 4 条的毁文档后果）；
- `Escape`：**选择器和菜单一起关掉**（帧 88／89：一次 `Esc` 两层都没了）。

**根因**：`editor/lang-picker.ts::全局按键` 挂在 **`document` 的捕获阶段**，
而菜单那一层是 React（监听挂在根容器、**冒泡**阶段）——同一个键，选择器**先**收到。

**修法**：`全局按键` 开头加一句"右键菜单开着就整个让路"，判据是 `data-context-menu`
（这一族浮层的统一标记，`ui/useModalTrap.ts` 认的也是它）。

**复验**：帧 92／93（`Enter` 只归菜单：「全选」真的把那一框的字选上、语言**没**被改）、
帧 94（一次 `Esc` 只关菜单，选择器还开着）、帧 95（**没有菜单时选择器照旧好用**：
`↓` ＋ `Enter` 把语言设成 graphql——这条是防"守卫把选择器一起弄瘸了"）。

#### 6. 键盘真按一遍（`xdotool` 走 ↑↓←→ Home End Esc）

- 图标行：`←→` 在**排内**翻格、到头**停住不绕回**（帧 32～37）；`↑↓` 在**排与排之间**走；
- 文字条目：`↓` 逐条走、`Home`/`End` 跳**首／末**条；
- 子菜单：`→` 展开（Heading 1 起亮）→ `↓↓` 走到 Heading 3 → `←` 收起并把高亮**还给父项**（帧 36～45）；
- 菜单栏那一栏：`↓` 之后 Italic 高亮；**一次 `Esc` 只关菜单、第二次才关底下的对话框**（帧 24／25）。

#### 7. 第二轮补量（2026-10-05，**上面那五条欠账里结掉四条**）

第一遍收工时列了五条"仍然没量的"。2026-10-05 又开了一轮窗（同一套配方，`:99` Xvfb ＋
隔离 `XDG_*`，帧留在 `/tmp/nota-目检-右键2/帧/`），**四条结清、一条仍然结不了**：

| # | 要量的 | 怎么量（这一遍的做法） | 结果 |
|---|---|---|---|
| ① | **`redo` 单独按一遍** | 用查找条的 Find 框：打 `zzq` → 右键·`Home`·`Enter`（撤销，框空）→ 右键·`Home`·`Down`·`Enter`（重做） | ✅ **`zzq` 回来了**（帧 06／07／08）。⚠️ 第一遍用的是**设置搜索框**，这一遍换成**查找条的 Find 框**——另一条输入框，顺带把"输入框那一档"又多覆盖了一处 |
| ② | **右键前后编辑器选区有没有被改** | 正文里 `Ctrl+A` 全选 → `Ctrl+C` → 记剪贴板 md5 → **在选区里右键**（拍帧确认菜单真弹出来）→ `Esc` → 再 `Ctrl+C` → 比 md5 | ✅ **前后同一个 md5**（`bcb001d2…`，8067 字节，帧 02）。⚠️ 这一遍是**逐字节**的（`docs/07` 第 93 项 ⑩ 那句"没做逐字节对照"就此作废） |
| ③ | **深色以外的风格 / 非默认字号**下菜单长什么样 | 隔离盘里写 `ui_style = "macos"` ＋ `ui_font_size = 20`，重启后右键、再展开「段落」子菜单 | ✅ **两帧都对**（帧 14／16）：菜单与子菜单跟着字号放大、没有裁切、右侧美国风蓝胶囊也在。⚠️ 顺带记一笔：**这一遍隔离盘里落的是浅色**（`ui_mode` 默认 `auto`、跟系统走，隔离环境里它落哪一档不稳——本会话另一轮冒烟就落在深色），所以原文"只在深色那档看过"这句本身也不牢靠 |
| ④ | **`edit.delete`（🗑）与物理 `Delete` 键不冲突** | 正文里点好光标 → 连按 5 次 `Delete` → 看字数与画面 → `Ctrl+Z` | ✅ **就是普通的向前删**（1775 → 1771 词，画面按预期少字，`Ctrl+Z` 回 1775，帧 09／10／11）。`edit.delete` **没有 `accel`**，所以物理键根本走不到它 |

⚠️ **仍然没量到的一条**（如实记，**不许**当成已验）：

- **`navigator.clipboard.readText()` 被拒时那一档长什么样**：两遍都**没被拒**（右键那一下
  本身就是用户激活，WebKit 直接给了），所以"退化成请按 Ctrl+V"那条路**仍然只有代码、没有画面**。
  要真把它逼出来得让那次读**失败**，这一轮没找到不改代码的办法。

⚠️ **这一轮踩到的工装坑（下次直接看这里）**：`settings.toml` 里
**`ui_style` / `ui_mode` / `ui_font_size` 是顶层字段，不在 `[appearance]` 子表里**
（`[appearance]` 只有 `custom_font_size` / `zoom` / …那些）。第一遍按"外观页一整个 `[appearance]`"
写成子表，serde **不报错、静默忽略**，于是界面上看到的还是默认值——白白多跑了一轮重启。
`docs/03` §5.3 那份示例本来就是平铺写法，是对的。

#### 跑法（照 §5.49 那套：自己的 Xvfb ＋ 隔离 `XDG_*`）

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

⚠️ **收工清单**（这一批漏过一次）：`kill` 掉自开的那份 Nota 实例 ＋ `Xvfb :98`，
两样都**必须**杀干净（理由见第 2 步那条）。

### 5.55 验「行内标记提示：右符号画在光标左边」（2026-10-05，✅ **开窗量过**，**BUG-65**）

**用户试用时报的**（原话一字不改）：「**光标无法移动到右边 `*` 的右侧。因为这里 `*` 不是实体了**」
——`*你好*` 落成真斜体之后，光标停在斜体**终点**时看起来卡在右 `*` 的左边。
这一节是把它**量成三条判据**的过程；结论与修法写在 `docs/07` §2 的 **BUG-65** 那一行。

**跑法**（自己的屏 ＋ 复用宿主那台 vite；⚠️ 别用用户在 `:0` 上的实例）：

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

**三条判据**（都跑在无头 `:90`，帧留在 `/tmp/nota-光标/帧/`）：

| # | 动作 | 判据 | 结果 |
|---|---|---|---|
| ① | 新文档 → 打 `*你好*` → `End` → **连拍 6 帧**（`import`，间隔 ~0.13s） | 光标会闪，只有几帧抓得到；抓到的帧里看**它画在右 `*` 的哪一侧** | ⚠️ **在左边**——6 帧里 3 帧有光标，**每一帧都落在 `好` 与右 `*` 之间**（拼图 `/tmp/nota-光标/帧/连拍-拼.png`） |
| ② | 新文档 → 打 `*你好*` → **点在右 `*` 右边一点** → 打 `Q` | 切源码模式 `Ctrl+A`/`Ctrl+C`，`od -c` 读字节：`Q` 在 `*你好*` 的**里**还是**外** | ✅ **在外**（`* 你好 * Q`）——所以**够得到**，不是"被挡住" |
| ③ | 新文档 → 打 `*你好*` → `Home` → 连按 5 次 `→` → 打 `W` | 同上 | ✅ **在外**（`* 你好 * W`） |

⚠️ **①②③ 合起来的结论**：**功能上光标够得到**（点、箭头、行尾直接打字，三条路打出来的字都在斜体外），
**画得不对**——光标停在标记终点时被 `::after` 挡在左边。也就是说这一条**不是"刻不了字"，是"光标的位置在撒谎"**：
屏幕上看着还在斜体里，打出来的字却落在外面。

⚠️ **顺带撞见的一条旧账现形**：这一遍的标签栏标题写着 **`测试*你好*X`**——`*` 被带进了标签页标题，
正是 `docs/07` §2 的 **BUG-56**（标题里的行内标记原样露进标签/大纲）。

⚠️ **收工清理**：`kill` 掉自开的那份 Nota（**按 PID，绝不 `pkill -f`**——本轮就因为 `pkill -f` 匹配到自己那条命令行而自杀过一次）
＋ 自己起的那块 `Xvfb :90`。宿主上那台 vite 是**给桌面上的实例**用的，**别杀**。

#### 5.55b 修后复验（同一天，✅ 已修，**BUG-65**）

口径由用户**拿 Typora 的两张图**当场定：**符号照常显示，光标要能在它两侧移动**——
图 1 是 `*你好*|`（光标在右符号**右边**）、图 2 是 `*你好|*`（光标在右符号**左边**），
**两张里两颗符号都在**；光标走开才消失。

**落地是改画法，不是"躲开不画"**：左符号仍旧走 `::before`；**右符号改成
`Decoration.widget(段.到, …, { side: -1 })`**——`prosemirror-view` 对 `side` 的定义是
"**画在光标左边、在那里插进去的内容落在 widget 后面**"。

📌 **2026-10-23 后续修正**：左侧 `::before` 在粗体里仍会继承黑体排版，用户看截图后
要求符号必须是"半透明的实体"。现在左右两颗都改为真实文字 `Decoration.widget`，
统一传 `marks: []`；`side:-1` 的光标位置口径不变。开窗复核时，粗体 `**处置方法**`
两侧星号均显示为常规字重、淡色的独立字符。

⚠️⚠️ **中途翻过一次车，留在这里当反面**：当天**先**做的是"段尾那一格整个不画"
（`扫一段` 收紧，注释写成"光标的位置在撒谎"）。**当天就被用户拿 Typora 的图推翻了**——
Typora 那里是**照常显示**的，躲开不画不是它的做法。已回退，`扫一段` 的边界口径回到原样。

**复验**（同一套配方，帧在 `/tmp/nota-光标3/帧/`，连拍拼图 `拼2.png`）：

| # | 光标在哪 | 应该（照 Typora） | 实拍 |
|---|---|---|---|
| ① | **段尾**（刚打完 `*你好*` 那一格） | 两颗都画，光标在右符号**右边** | ✅ **`*你好*|`** |
| ② | **段中**（`你` 与 `好` 之间） | 两颗都画，光标在符号之间 | ✅ **`*你|好*`** |

⚠️ **功能侧同时复核**：源码模式读到的是干净的 `*你好*`（一个反斜杠都没有）；
在段尾打字落在斜体**外面**——与 `side:-1` 那句"插进去的内容落在 widget 后面"一致。
⚠️ **判据**：`tests/mark-hint.test.ts` **19 条**（新增“多字符标记拆成独立字符”）。

### 5.56 验「代码块里换成 CodeMirror 编辑」（第 101 项，2026-10-06，⚠️ **手感那半开窗量过，`Tab` 与 `Ctrl+Z` 两条没验成**）

**起窗**（⚠️ 无头模式**不要**用 `tools/open-window.sh --headless`——那个分支把 Xvfb
起在**宿主**上，而宿主这条链上没有 `Xvfb`；起在**容器里**就行）：

```sh
R=/home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
podman exec -d -u 1000 tauri-dev sh -c 'Xvfb :95 -screen 0 1400x900x24 > /tmp/xvfb95.log 2>&1'
podman exec -d -u 1000 -e DISPLAY=:95 -e GDK_BACKEND=x11 \
  -e GTK_IM_MODULE=gtk-im-context-simple -e XMODIFIERS=@im=none \
  -w "$R/src-tauri" tauri-dev ./target/debug/nota > /tmp/nota-headless.log 2>&1
```

⚠️⚠️ **两个操作要点，不遵守会得到一堆假结论**：

① `xdotool windowfocus` 会把 DOM 焦点**打回外层的 `.ProseMirror`**，所以
   **每一条动作序列都要重新点一次代码块**（`xdotool mousemove 580 215 click 1`）
   把焦点交回 CodeMirror；否则你量到的是"ProseMirror 在打字"，而它看起来**一模一样**
   （文本照样出现在代码块里）。
② 裸 Xvfb 没有窗口管理器，`xdotool windowactivate` 会报
   `windowmanager claims not to support _NET_ACTIVE_WINDOW`，**用 `windowfocus`**。

**七格判据与实拍**（帧在 `/tmp/nota-cm-verify/`）：

| # | 怎么按 | 应该 | 实拍 |
|---|---|---|---|
| ① | 代码块里敲 `f(` | 补成 `f()`，光标在两个括号之间 | ✅ `f()`（`40-pair.png`） |
| ② | 代码块里敲一个反引号 | 补成一对 | ✅ 两个反引号 |
| ③ | 上一行以左花括号结尾，回车 | 新行**缩进 4 格** | ✅ `41-full.png` 里那颗 `z` 在 4 格处 |
| ④ | `Backspace` | 删掉前一个字符 | ✅ `42-bs.png` |
| ⑤ | 切源码模式读 markdown | 读到代码块里那段原文 | ✅ `46-source.png` 读到 ``` ``` \n () \n ``` ``` |
| ⑥ | 空行上按 `Tab` | 缩进一级 | ⚠️ **没看出来**（帧 `43-tab.png` 与按之前像素一致） |
| ⑦ | `Ctrl+Z` | 只撤一步 | ⚠️ **没读出来撤的是哪一步**（状态确实变了：光标位置动了） |
| ⑧ | 点块下面那一条的「**折叠**」 | 收成**一行**（框还在，只是高度塌到一行） | ✅ **2026-10-06 第二轮**：修好之后过的（修之前它**只翻按钮文案、画面一个像素都不动**——就是 BUG-69） |

⚠️ **同一次量出来的一条最贵的坑**（它曾经让整个代码块哑掉，**症状是"能打字"**）：
代码块的 `pre` 上**必须**自己写 `contentEditable = "false"`。不写时，WebKitGTK 在
**嵌套 contenteditable** 下把外层 `.ProseMirror` 当作 `document.activeElement`，
而 `@codemirror/view` 的 `get hasFocus()` 判的正是"activeElement 等于它自己的
内容元素"——CodeMirror 于是**永远认为自己没焦点**：光标不画、`Backspace` 不动、
`Tab` 插一个制表符、回车按在行首；**而打字照常**（那是浏览器直接写 DOM，
不经过键位表），所以第一眼看上去像是别的毛病。
**量法**：临时把 `EditorView.theme` 的 `"&.cm-focused"` 换成
`outline: 3px solid red`，点一下代码块——有红框才是 CM 拿到了焦点。
机制写在 `docs/05` §4.24，坑本身登记在 `docs/07` 第 101 项。

⚠️ **第二轮（2026-10-06）补的三条操作要点**，都是这一轮真踩到的：

1. **`.nota-code-bar`（折叠/复制）平时是 `opacity: 0` 的**，`xdotool` 不 hover 就
   看不见它、也点不中。顺序是：`xdotool mousemove <块中心>` → 等 1 秒 →
   `import` 拍一张 → **从那张帧里读按钮的屏幕坐标**再点。
   ⚠️ 拿它当"点不上"处理之前先拍一张确认——这一轮就是在这一步白点了一次。
2. **GTK 的气泡提示（tooltip）是独立窗口、会赖在屏幕上**：鼠标从按钮上移开之前
   它不刷新，于是"按钮明明已经翻成「折叠」、气泡还写着「展开这一段代码」"。
   **判据看画面（块有没有收成一行），别看气泡。**
3. **`import -window root` 会把探针浮层、气泡一起拍进去**。临时探针最省事的落点
   不是 `console.log`（本仓的窗口日志里**读不到** webview 的控制台），而是
   **往 `document.body` 上挂一块 `position: fixed` 的浮层**把要量的数字画出来，
   拍完就撤（`git checkout` 那份文件即可）。⚠️ 浮层记得**只占上面一小条**，
   否则它会把要看的区域盖住。

📌 **第二轮量出来的：BUG-68（"代码块不是框了"）在这个提交上复现不出来** ——
`getComputedStyle(pre).backgroundColor` = `rgb(56,56,56)`、`borderTop` =
`1px solid rgb(76,76,76)`、`borderRadius` = `4px`，`.cm-editor` 是
`rgba(0,0,0,0)`（**没有**盖住框）。亮/暗、带/不带
`WEBKIT_DISABLE_COMPOSITING_MODE`、长行折行**四种组合框都在**。
读数与"别在这个假设上瞎改"那条写在 `docs/07` 的 BUG-68 行里。

### 5.57 验「选择那四条 ＋ `Alt+↑/↓` ＋ 代码块整行剪贴 ＋ 纯文本粘贴」（2026-10-07，✅ **开窗按过**）

**起窗**（容器里那块 `:99` 常年留着，这份记录沿用 §5.56 那套；⚠️ 主窗 id 是 **2097155**，
`xdotool search --name Nota` 会多回两个（一个是 GTK 的隐藏窗、一个是探针浮层那个），
**认那个 2097155**）：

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

**四组判据与实拍**：

| # | 怎么按 | 应该 | 实拍 |
|---|---|---|---|
| ① | 光标停在一段中间，`Ctrl+L` | 整段选中 | ✅ 所见即所得与源码模式**都过**；⚠️ 源码那边**含末尾换行**（`selectLine` 的既有语义），所见即所得不含 |
| ② | 光标**贴着词尾**，`Ctrl+D` | 选**刚过去**那个词 | ✅（这条是最常撞的落点）；源码模式同一颗键选的同一个词 |
| ③ | 光标**贴着句号**，`Ctrl+E` | 收**刚过去那一句**、带句号 | ✅ 源码模式选到的是 `甲句一。`（含句号） |
| ④ | `Ctrl+Shift+D` | 删掉那个词（有选区时删选区） | ✅ 两种模式各一遍；删完光标落在删掉那一段的**开头** |
| ⑤ | `Alt+↓` 再 `Alt+↑` | 搬下去、搬回来，**邻居一个字节不动** | ✅ 一轮往返之后文档与剪贴板里的原文逐字相同（这是本批最要紧的一条：`baseKeymap` 的 `joinUp` 没抢到） |
| ⑥ | 编辑菜单 | 看得见「粘贴为纯文本」「选择 ▸（选当前行/词/句/删除当前词）」「上移该行」「下移该行」 | ✅（`选择 ▸` 那一层能飞出四条） |
| ⑦ | 代码块里 `Ctrl+D` / `Ctrl+Shift+D` | 由**块里那颗 CodeMirror** 接 | ✅（选区归它管；⚠️ **菜单里点那四条在代码块里不动**——如实记在 `docs/07`） |
| ⑧ | 代码块里空选区 `Ctrl+C` / `Ctrl+X` | 整行进剪贴板（`Ctrl+X` 删掉那一行） | ✅ **剪贴板内容逐字节对过**；⚠️ `Ctrl+X` 只少**一行**（第二遍被 `记按键` 挡掉了） |
| ⑨ | `Ctrl+V` | 照常粘贴 | ✅（本应用的粘贴本来就只进纯文本） |
| ⑩ | 菜单里点「粘贴为纯文本」 | …… | ⚠️ **弹了提示**：「系统不允许从菜单读剪贴板，请按 Ctrl+V 粘贴」——**环境如此**（WebKitGTK 把 `navigator.clipboard.readText()` 关在权限后面），不是这一条没做；写剪贴板那条路是通的 |

⚠️ **两条量法上的教训**（这一轮真踩到的）：

- **状态栏那颗 ⟨⟩ 图标的横坐标会随侧栏开合变**（侧栏关着时 ≈108、开着时 ≈162/171，
  量到的两个值只差几像素，所以点之前先拍一张确认）。第一次切换编辑模式就是**点空了**，
  于是 `Ctrl+E` 在所见即所得里跑了一遍、看起来像"源码模式选句坏了"——**先确认模式真的换过去了**，
  再判键位。切换的可靠路子是**菜单**（视图 → 源码模式 = `Ctrl+/`；所见即所得 = `Alt+1`），
  别拿坐标点那颗图标。
- **块里那颗 CodeMirror 拿到焦点时 `xdotool windowfocus` 会把焦点打回外层**（§5.56 ①）：
  每一条动作序列之前**重新点一下那个代码块**。

⚠️ **本批没量到的**（不许当成已验）：代码块里**右键菜单**那几条（走的是另一条路）；
`Alt+↑/↓` 在**表格里**（设计上就是"不动"，但没在真窗口里按过）；以及
**别的 WebKit 版本上 `copy`/`cut` 是不是也派发两遍**（`记按键` 那层是按"会重复"设计的，
不重复时第一遍照常落——两种环境下都对，但只在 WebKitGTK 上实测过）。

---

### 5.58 验「源码模式 / 分屏预览的源码区**选不中字**」（BUG-71，2026-10-07，✅ **开窗取色量过**）

用户原话：「还有，源码模式/分屏预览的源码部分没法选中部分文本。」

这一格**不是"选区没做出来"，是"做出来了但看不见"**——所以量法不是"看有没有选中"，
而是**同时**取两边的证据：**状态那一侧**（选区到底在不在）与**像素那一侧**（屏幕上是什么色）。
两边分开量，才把病灶夹到"当前行的底色把选择层盖住了"这一条上。

**起窗**（同 §5.56/§5.57 那一套，只是这次开在 `:99`）：容器里起 Xvfb（`1400x900x24 -nolisten tcp`）、
`npx vite` 在 5273 上跑着（调试二进制要 devUrl）、`./target/debug/nota --new-window 样张.md`，
环境变量带**隔离的 XDG**（`XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_RUNTIME_DIR` 指到
`/tmp/nota-源选/{cfg,dat,run}`）——这样**永远不会碰到用户自己那份配置**。
窗口几何每次现量（本次 1100×760 @ 150,70）；窗口 id 用 `xdotool search --name "Nota"` 取。

| # | 怎么量 | 结果 |
|---|---|---|
| ① | 源码模式里拖选第一段（`mousedown` → 中间一次 `mousemove` → 终点 → `mouseup`，每步之间 `sleep`），**修之前**取色 | 选区带那几个像素是 **`#f3f3f5`**（＝当前行底色 `--bg-subtle`）——**和没选一模一样**；**失焦**那一瞬间才看得见带子 |
| ② | 同一次拖选按 `Ctrl+C` | 剪贴板里是**拖过的那半行**「用来拖选测试的，里面有中文和 」——⚠️ **这就是"选区其实在"的铁证**：CM 的空选区会**整行**复制，拿到半行只可能是拖出来的 |
| ③ | WebKit 检查器（`Ctrl+Shift+I`，源码在 `src-tauri/Cargo.toml` 的 `devtools` feature 里装着）读 CM 内部 | `.cm-selectionBackground` **1 颗**、行内样式 `left:154px; top:75.375px; width:210px; height:21px`、计算色 **`rgba(0,0,0,0.075)`**（＝ `--bg-active`）；`.cm-selectionLayer` 的 **`z-index: -2`** ⇒ **选择层垫在行背景底下**，行背景一旦不透明，落在它上面的选区就是"画了、但被盖住" |
| ④ | 修后（浅色）：源码模式拖选同一段，取色 | 选中带 **`#e2e2e2`**、同一条行上没选中的部分是 **`#f4f4f4`**；按行扫段，带子从 **x=304 到 520**（＝拖选范围，文字起点就是内容左边距） |
| ⑤ | 修后：切「视图 → 分屏预览」，在**左栏**拖选 | 同样可见（左栏就是同一个 `createSourceEditor`） |
| ⑥ | 修后：所见即所得里点进**代码块**拖选 | 带子 **`#d6d6d8`**（＝ `--bg-active` 叠在代码块底 ＋ 活动行淡底上）、x=228→332 正好落在那一行文字上 |
| ⑦ | 修后：换 **Yaru ＋ 深色**（设置 → 外观），源码模式聚焦一行 | 当前行 **rgb(53,53,53)**、纸面 **rgb(44,44,44)**、拖选带 **rgb(73,73,73)**；`Ctrl+F` 把焦点交给查找条（编辑器失焦）→ **当前行回到纸面 44**（配对规则还活着） |

⚠️ **两条操作上的坑，下一轮不用再踩**：

- **HMR 只重画 React，不重建 `EditorView`**：主题是**建实例时**注入 CM 的，所以改完 `source.ts` /
  `code-block-cm.ts` 里那两段主题之后，热更那一下**屏幕上是旧色**（看着像"改了没用"）。
  让它生效的可靠办法是**切一次模式**（`Alt+1` ↔ `Ctrl+/`）——编辑器实例重建，新主题才进去。
  这一条对"量"和"验"都成立：先切模式，再取色。
- **`--new-window` 起的那一份不占单实例的坑**（`src-tauri/src/cli.rs` 模块头：这个选项是
  "别看单实例"的意思）：所以测试窗口在跑的时候 `$XDG_RUNTIME_DIR/nota.sock` **没有主人**，
  这时再 `nota 文件.md`（**不带** `--new-window`）**不会**把文件送进那扇窗，而是**自己开一扇新窗**
  （本次实测：两个进程、两扇窗，`xdotool getwindowpid` 各不相同）。要往已有窗口送文件，
  得走应用自己的入口（`Ctrl+O` / 拖进来）。⚠️ 但隔离 XDG 的测试实例**永远送不进用户那扇窗**
  （它连的是自己那份 `XDG_RUNTIME_DIR` 里的 sock）——这一点是"测试不碰用户"的全部依仗。

⚠️ **取色的两条命令**（都在容器里，`magick` 那边有）：

```
magick 帧.png -crop 1x1+X+Y +repage txt:- | tail -1          # 单点取色
magick 帧.png -crop 1400x1+0+Y +repage txt:- | tail -n +2 \  # 整行扫：报某个色号的区间
  | awk -F"[#,)]" '{x=$1+0; c=$6; sub(/ .*/,"",c); if (c=="E2E2E2") {if(!s)s=x; e=x; n++}} \
      END {print s, e, n}'
```

⚠️ **本批没量到的**（不许当成已验）：**用户自导入的界面风格**下的读数（只量了内置的浅色与
Yaru 深色两档）；**别的 WebKit 版本**上选择层是不是也压在行背景底下（`z-index: -2` 是 CM
按层序自己算的，理论上与浏览器无关，但只在本机 WebKitGTK 上看过）；以及
**BUG-72**（切源码模式时撞上一次错误边界，四次没复现——现场与线索记在 `docs/07` 那一行）。

---

### 5.59 验「链接」那个框：插入 / 单击编辑 / 去掉 / 危险协议 / `Ctrl`＋单击 / 只读那一侧（2026-10-07，✅ **开窗按过**）

用户 2026-10-07 20:0x 的原话：「超链接的逻辑更新一下：插入链接出现一个窗口："链接显示名称"
和"链接内容"。如果单击链接则也显示这个窗口。」（`docs/07` 第 96 ＋ 102 项。）

**起窗**（同 §5.56–§5.58 那一套）：容器里起 Xvfb（`1400x900x24 -nolisten tcp`）、
用**用户那台已经在跑的 `npx vite`**（5273，⚠️ 别动它），
`./target/debug/nota --new-window /tmp/nota-链接/样张.md`，环境变量带**隔离的 XDG**
（`XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_RUNTIME_DIR` 指到 `/tmp/nota-链接/{cfg,dat,run}`）
——这样**永远不会碰到用户自己那份配置**。主窗 id 本次是 **2097156**（1100×760 @ 150,70）。

样张（五段，正文里那条链接是**从盘上读进来**的，不是打出来的）：

```markdown
# 链接测试

见 [Nota 官网](https://nota.app) 这一行。

第二段：这里是一个普通段落，用来试「插入链接」。

第三段：没有链接。
```

| # | 怎么按 | 应该 | 实拍 |
|---|---|---|---|
| ① | **单击**「Nota 官网」那四个字 | 弹框，**两个框里都是这条链接的现值**，多一颗「去掉链接」 | ✅ 帧 01：`Link` / `Link display name` = `Nota 官网`、`Link URL` = `https://nota.app`，**第一个框全选着**，按钮是 `Remove Link` / `Cancel` / `OK` |
| ② | 框里按 `Esc` | 取消，**一个字都不动** | ✅ 帧 02；盘上那份文件与打开时逐字节相同 |
| ③ | 单击 → 在第一个框里打字改名 → 点 `OK` → `Ctrl+S` | 正文里那几个字跟着变、**还是链接**；写回文档是**一笔真编辑** | ✅ 帧 04：`见 Nota 主页 这一行。`（蓝字带下划线）；盘上是 `见 [Nota 主页](https://nota.app) 这一行。` |
| ④ | 上一步之后 `Ctrl+Z` | **一步**退回改名之前 | ✅ 帧 05：回到 `Nota 官网`（`Ctrl+Y` 重做，帧 06 存盘又变 `主页`） |
| ⑤ | 单击 → 点「去掉链接」 | **文字留着、链接没了** | ✅ 帧 07：`见 Nota 主页 这一行。`（正文色、没有下划线），状态栏字数 **40 → 37**（地址不再算进字数）；`Ctrl+Z` 一步回来（帧 08） |
| ⑥ | 第二段里**双击选中一个词** → `Ctrl+K` → 只填「链接内容」→ 点 `Insert` | 框里**显示名称预填着选中的那两个词**；落进正文是**真链接** | ✅ 帧 09（框里 `Link display name` = `这里`，URL 框空着、没有 `Remove Link` 那颗）；帧 10 正文里 `这里` 成了链接；存盘后盘上是 `第二段：[这里](<https://example.com/a b>)是一个普通段落…`（⚠️ 地址里有空格，序列化器写了 `<…>` 那种合法写法） |
| ⑦ | 第三段末尾 `Ctrl+K` → 显示名称填「点我」、地址填 `javascript:alert(1)` → `Insert` | **不许写成链接**；用户填的字不许丢 | ✅ 帧 12：正文里是纯文字的「点我」（正文色、点不动）；盘上是 `第三段：没有链接。点我`——**一个链接标记都没有** |
| ⑧ | `Ctrl`＋单击那条链接 | 不弹框、**窗口也不许跳走** | ✅ 帧 13：还是那份文档（⚠️ 那一行被 WebKit 自己选上了，是它 `Ctrl`＋单击的选择行为，不拦）；⚠️ **系统浏览器那一步在容器里量不出来**（`xdg-open` 是 `distrobox-host-exec` 的符号链接，自己返回 0、什么都不说）——只能验到"没跳走、没弹框" |
| ⑨ | `Alt+2` 切分屏 → 在**右侧只读预览**里点那条链接 | **什么都不发生**（那儿改不了，也不该弹框） | ✅ 帧 15：没有框、没有跳转（左栏是源码模式，`[Nota 主页](https://nota.app)` 老老实实是字符） |
| ⑩ | `LANG=zh_CN.UTF-8` 重开一扇窗，再点那条链接 | 中文界面下那几个新键要真的翻出来 | ✅ 帧 16：`超链接` / `链接显示名称` / `链接地址` / `去掉链接` / `取消` / `确定`；帧 17（新建那一路）：`显示在正文里的文字`（placeholder）/ `https://example.com，或 #本页锚点` / `插入` |
| ⑪ | **格式化工具栏那颗 🔗**（⚠️ 它一直默认藏着，这一遍在隔离配置里写 `[appearance] toolbar = "always"` 把它显出来）：空光标处点它 | 弹**同一个框**、两个框都空着、按钮是「插入」 | ✅ 帧 21。⚠️ **这一格是本批最该单独验的一处**：那颗按钮走的是 `按钮.cmd`（即 `run("link")`），本批在 `ui/useEditorCommands.ts` 的 `run` 里把它**改道**到「插入链接」——不改道的话它照旧调上游那条 toggle，会给选中的文字挂上一条**空 `href`** 的链接 |
| ⑫ | 在上一步的框里按 `Esc`，双击第二段里那两个字（光标落进一条已有的链接），再点那颗 🔗 | 框里是**这条链接的现值**、多一颗「去掉链接」 | ✅ 帧 22（`链接显示名称` = `这里`、`链接地址` = `https://example.com/a b`、按钮 `去掉链接` / `取消` / `确定`）——说明**工具栏这条路也读得到"光标处那条链接"**（它读的是 DOM 选区，与 PM 状态无关） |

⚠️ **量法上的一条**：这一批的判据**全在"看见了什么"**上（框里填的是不是现值、正文里那几个字
是不是蓝的、盘上那份 markdown 长什么样），**没有一条是取色**——所以帧之外的硬证据是
**存盘之后 `cat` 出来的盘上原文**（第 ③⑥⑦ 帧各自对过）。

📌 **2026-10-07 20:4x 补量（用户当天追了一句「ctrl单击链接打开」）**：**`Ctrl`＋单击
真的叫起系统浏览器这一格，量到底了**——而且量出来的第一件事是**它当时根本不可能开**：
这台开发容器里 `/usr/local/bin/xdg-open` 是指向 `/usr/bin/distrobox-host-exec` 的符号
链接，而那一层是坏的——`host-spawn`（distrobox 用它把命令送到宿主）**静默退 127**
（`--verbose` 也只追到 `host-spawn --no-pty echo hi` 那一行，什么都没有打印），
`flatpak-spawn --host` 又不可用（没有 `org.freedesktop.Flatpak`）。⇒ **容器里所有
「用浏览器打开」的动作都是死的**：新加的 `Ctrl`＋单击、`关于 → 鸣谢` 点项目名、
pandoc 面板那颗「去官网」——三个症状一模一样，都是"点了什么都没有"。⚠️ 这也把
上一份交接里那条**悬案**结掉了（那条一直想问用户 "回 A/B/C"）。

**修的是环境不是代码**（判据：宿主那台有 Chrome、`xdg-open` 正常、默认浏览器
`google-chrome.desktop`；容器里够得到宿主会话总线上的 `xdg-desktop-portal`）：
`/usr/local/bin/xdg-open` 换成一段六行脚本——把 URI 交给
`org.freedesktop.portal.OpenURI.OpenURI`（总线在 `/run/host/run/user/<uid>/bus`），
失败才退回原来那个符号链接的目标；脚本里还留一行调用记录 `/tmp/xdg-open.log`。
**量到的三件事**：① 直接调门户，返回 `(objectpath '/org/freedesktop/portal/desktop/request/1_606/t',)`
（**收下了**，不是错误）；② 脚本自己跑一次，`sh -x` 追到的那条 `gdbus` 命令行与退出码 0；
③ **在应用里 `Ctrl`＋单击那条链接**（帧 31／32：不弹框、不跳走、**也没有红提示**），
容器里那份调用记录里出现 `uid=1000 argv=https://nota.app` ⇒ **那一下真的走到了 xdg-open**。
⚠️ **应用侧同批改了一处**：`openUrl` 失败不再吞掉（见 `docs/05` §4.26 ⑤），
失败会弹「打不开浏览器：…」——这一条正是"下一次再坏时不必再靠猜"的账。
⚠️ **没量到的**：宿主那边**浏览器标签页确实弹出来了没有**（我看不到用户的屏幕——
门户收下了请求、后台是宿主自己的 xdg-desktop-portal，据实记着）。

⚠️ **本批其余没量到的**（不许当成已验）：
**用户自己那份配置下的观感**（起的是隔离 `XDG`，所以第一次那扇窗是
**英语界面**——中文那几张帧是另起一扇带 `LANG=zh_CN.UTF-8` 的窗拍的）；
**菜单里那条「格式 → 超链接」**（⚠️ 它走的是 `ui/useCommandTable.ts` 那条路，与 ⑥ 的
`Ctrl+K` **同一个 handler**（快捷键那一路本来就从 `menuHandlers` 派发），但**没有单独点过
菜单项**）；以及**鼠标悬停在那条链接上有没有别的反应**（今天没有 hover 那层）。

---

### 5.60 交叉编译一次 Windows（第 110 项，2026-10-10，⚠️ **只到 `cargo check`**）

**为什么有这一节**：用户 2026-10-10 追加了一句「另外，做Windows编译尝试」。这类事情
**最容易变成"跑一遍、看它红了、然后忘掉"**，所以跑法与当时的下场都记在这儿，
下次谁再试不必从零查。

```sh
# ① 目标 ＋ 一个 C 交叉编译器（⚠️ 依赖里有 `ring`，它的构建脚本要 x86_64-w64-mingw32-gcc）
podman exec -u 1000 tauri-dev bash -lc 'rustup target add x86_64-pc-windows-gnu'
podman exec -u 0    tauri-dev bash -lc 'dnf install -y mingw64-gcc'

# ② 编译（⚠️ 换个 target 目录：别去抢用户那份 `target/` 的锁）
podman exec -u 1000 -e CARGO_TARGET_DIR=/tmp/nota-win-check \
  -w <仓库>/Nota/src-tauri tauri-dev \
  bash -lc 'cargo check --target x86_64-pc-windows-gnu --message-format short'
```

⚠️ **为什么用 `-gnu` 而不是 `-msvc`**：这一步是在 Linux 上做的，而 MSVC 那套要
`link.exe` 与一堆 Windows SDK 的东西；`-gnu` 只需要 mingw。**这不是"Windows 上真怎么编"的
答案**——真要出安装包得在 Windows 上跑（或配一套完整的交叉链接环境）。

**第一次的下场：17 个编译错，全在 `src-tauri/src` 自己身上**（依赖那层**一个错都没有**，
也就是说树本身是可移植的）：`diagnostics.rs` 6 个（`gtk::` / `webkit2gtk::` 是
`[target.'cfg(target_os = "linux")'.dependencies]` 底下的，代码没加 `cfg`）、
`single_instance.rs` 8 个 ＋ `mcp/mod.rs` 3 个（`std::os::unix` 那一套）、
`cli.rs` 1 个（`OsString::from_vec`）。

**修法**：按 `#[cfg(unix)]` / `#[cfg(target_os = "linux")]` 分档，并给别的平台写
**"这一格明确没做"的桩**（细节与判据见 `docs/07` 第 110 项）。⚠️ **判据是那两条**：
`cargo check --target x86_64-pc-windows-gnu` **0 error / 0 warning**，
而 Linux 上 `cargo test --lib` 仍然 **612 passed / 0 failed**（分档不许弄坏主场）。
⚠️ **当时没做的**：`cargo build`（真链接）、在 Windows 上跑。📌 **2026-10-10 晚补上了真链接那一半**
（用户：「尝试编译编写版本exe测试用」）：`cargo build --release --target x86_64-pc-windows-gnu`
**4 分 39 秒**出了 `nota.exe`（PE32+ GUI x86-64，35 MB）＋ 必须挨着它放的 `WebView2Loader.dll`。
⚠️⚠️ **别漏了 `--features tauri/custom-protocol`**——这是第一次踩出来的坑：Tauri 判"dev 还是成品"
的判据是 `tauri` 那个 crate 的 `custom-protocol` 特性（它自己 build.rs 里就一句
`let dev = !custom_protocol;`），**只加 `--release` 不开它，仍然按 dev 编**：窗口去连
`tauri.conf.json` 里的 `devUrl`（`http://localhost:5273`），在 Windows 上就是**一打开
"localhost 拒绝连接"**（用户 2026-10-10 报的那一句）。判据是编完当场能核的一行：
`target/<三元组>/release/build/tauri-*/output` 里的 `cargo:dev=`——`true` 是错的那版、
`false` 才是成品（实测：21:36 那次 `true`、22:10 带特性那次 `false`）。
⚠️ 另外两条：**前端要先在宿主上 `npx vite build`**（它被 `generate_context!` 在编译期嵌进 exe），
而 `bundle.resources` 那份映射**只有 `tauri build` 的打包器会做**——纯 `cargo build` 出来的
exe，插件得**手动把 `Nota-plugins/plugins` 拷到 exe 旁边**（运行期按 `resource_dir()` 找）。

📌 **2026-11-01 Windows 后台命令必须无窗启动**：GUI 进程启动 `git`、`cmd /C ver`、
Pandoc、PowerShell 或 `taskkill` 时，Windows 默认会给控制台程序新建一个黑框。所有运行期
命令现在统一走 `proc::background_command`，Windows 分支设置 `CREATE_NO_WINDOW`；
`spawn_retrying` 再兜底设置一次。新增运行期进程时**不要直接写 `Command::new`**，
`tests/windows-process.test.ts` 会拒绝绕过。交叉编译判据：
`cargo check --target x86_64-pc-windows-gnu --lib` **0 error / 0 warning**。

### 5.61 验「跑着的时候关掉插件栏、再打开」（第 111 项，2026-10-10，⚠️ **一半验成、一半没验成**）

**要验的是什么**：插件（这里用 AI）的一条命令正在跑的时候关掉右侧插件栏、再打开，
那一栏**还认不认得出来**（用户原话：「AI插件运行中关掉插件面板再打开就找不到了」）。

**配方**（都在容器里，⚠️ 隔离 `XDG_*`、按 PID 收工，别碰用户那台）：

1. 造一个**慢慢回话的假 OpenAI 端点**（`/tmp/nota-验111/假API.py`）：**`content-length` ＋
   一小块一 flush ＋ 每块之间 `sleep 0.7`**，一共 35 块（≈24 秒）。⚠️ **别用 chunked、
   也别靠"说完关连接"**——那两种写法在应用这边都不是"边到边给"（见末段）。
2. 配置：`XDG_CONFIG_HOME=/tmp/…/配置` 下 `nota/plugin-settings/nota.ai.toml` 写
   `base_url = "http://127.0.0.1:8791/v1"` / `model` / `api_key` / **`stream = "0"`**
   ——关掉流式，让那一轮就是**一个占住十几秒的整段请求**（这一条正是"锁被占着"的现场）。
3. `Xvfb :99 -screen 0 1600x1000x24` ＋ `./target/debug/nota /tmp/…/文稿.md`（带
   `WEBKIT_DISABLE_COMPOSITING_MODE=1`）。
4. 点右上角 **Extensions** 开栏 → 点 AI 面板里那颗预设（**Summarize**，坐标当场从
   `import -window root` 的截图里读，别照抄上一次的：面板一滚，那颗按钮就换位置了）。
5. **+3 秒**点栏头那颗 **×** 关栏 → **+4 秒**再点 Extensions 开栏 → 立刻截图。

**看到什么**：重开的那一帧里，面板**当场就是原来那份内容**（顶部那排对话标签、`Model:
fake-slow` 那一行、输入卡片、下面那两句），**不是**一句「Loading…」。

**⚠️ 没验成的那一半**：真·流式（`nota.ui.stream` 推文字）在这个假服务器上三次都没成
——v1 用 `transfer-encoding: chunked`（curl 收得干干净净，应用那边**一整轮都没结束**）、
v2 用 HTTP/1.0 ＋ 不发长度 ＋ 说完关连接（应用把**整份正文**当成"不认流式"的响应，
插件就退到整段那条路去解 JSON，报「did not return JSON」）、v3 用 `content-length`
＋ 小块 flush（**与宿主单测里那个桩服务器同一套写法**，可那一轮仍然走了"整段"那条路）。
所以第 111 项里"**拉不回来时也要把正在吐的字画出来**"那一条，判据只有
`tests/panel-dock-state.test.ts` 的第 ② 组（含一条明写的对照）。⚠️ 要接着查的话从
`src-tauri/src/lua/api/http.rs::流式` 的 `切出完整段`（什么时候才把一块交给回调）查起。

**收工时**：测试实例、假端点、Xvfb 都**按 PID** 杀掉（⚠️ 那台机器上还有用户自己的实例，
`kill` 之前先 `tr '\0' '\n' < /proc/$p/environ | grep DISPLAY` 认一遍）。

### 5.62 验「拼写检查：自己画的波浪线 ＋ 错词右键 ＋ 换词典的来源」（2026-10-11，✅ **开窗逐条拍过**）

**要验的是什么**：第 119 项那条链的**收尾**（引擎换成我们自己的之后）：
① 波浪线还画不画得出来；② 连字符词**不许**被误标；③ 错词上右键弹出来的那段
（建议 / 加入词典 / 忽略）**真的动了文档与用户词表**；④ 设置页那一格列的是
**真有的词典**，装词典那两条按钮在。

**配方**（都在容器里，⚠️ 隔离 `XDG_*`、按 PID 收工，别碰用户那台）：

1. `Xvfb :99 -screen 0 1600x1000x24`（已经有一只长跑的就直接用）。
2. `XDG_CONFIG_HOME=/tmp/…/cfg XDG_DATA_HOME=… XDG_CACHE_HOME=… XDG_RUNTIME_DIR=…`
   ＋ `DISPLAY=:99`，`./target/debug/nota /tmp/…/spell.md`。
   ⚠️ 文稿里要**同时**放错词与几类连字符词，一句就够：
   `helllo wrold thiss is a mispelled sentance with state-of-the-art Wi-Fi e-mail words.`
   ＋ 第二行一句**全对**的（`Hello world, this sentence is fine and well-known too.`）。
3. 等 8~9 秒（编辑器起来 ＋ 那条 600 ms 去抖），`import -window root` 收第一帧。
4. `xdotool mousemove <错词中心> click 3` 收第二帧（菜单）；再点其中一条，收第三帧。

**看到了什么**（逐条）：

* **波浪线**：第一行四个错词（`helllo` / `wrold` / `thiss` / `mispelled`…）都有线，
  第二行一个都没有。✅
* ⚠️ **连字符那一条是本批最值钱的判据**：`state-of-the-art` / `Wi-Fi` / `e-mail` /
  `well-known` **全都没有被标**——而它们整段送去查一定是错的（SCOWL 那份 `.dic` 里
  一个带 `-` 的词条都没有，`grep -c -- "-" en_US.dic` 是 **0**）。修法在切词那一侧
  （按 `-` 拆开、段里少于 3 个字母的不查）。
* **右键**：菜单最前面多出「建议 / Add to dictionary / Ignore」三段，**下面原来那份
  一个字没动**。点建议 `hello` → 正文里 `helllo` 当场变成 `hello` 且线消失；
  点「Add to dictionary」→ `wrold` 的线消失，`…/cfg/nota/dictionaries/user-words.txt`
  里**真多了一行 `wrold`**（`cat` 核过）。✅
* **设置页**：编辑器页 → 拼写检查 → 语言那一格列出的是**容器里那 25 本系统词典**
  （`en_AG` … `en_ZW`），底下「Import dictionary (.zip)…」「Show dictionary folder」
  两颗 ＋ 目录路径 `/tmp/…/cfg/nota/dictionaries` ＋ 那句三条出路的提示。✅

**⚠️ 这一路上量出来的两条坑**（都记进了代码的文件头）：

1. **`navigator.language` 不一定是一门语言**：容器里 `LANG=C.UTF-8`，跟随系统那一档
   发出去的是 `nota_spell_check(lang="C")`，而"没有 `C` 这门语言" ⇒ **一条线都没有**，
   看着像整个坏了。修法是认不出像语言标签就退到 `en_US`（`当前语言标签`）。
2. **给 Rust 加了命令之后必须 `cargo build`**（第 119 项那条同款教训，这里是它的第二次）：
   这一轮 `vite build` 与 `cargo build` 是**并发**跑的，而 debug 构建把 `dist` **编进二进制**
   ——`vite` 后跑完就会拿到旧前端。所以顺序是**先 `vite build`、再 `cargo build`**，
   而且改了前端之后要 `touch build.rs` 逼它重编（只改 `dist` 时 `tauri-build` 不认它是变化）。


### 5.63 验「照 Typora 重做的那个拼写菜单」（2026-10-11 收尾，✅ **开窗逐条拍过**）

**要验的是什么**：用户贴了一张 Typora 的「选择拼写检查语言」截图（还说「学学人家的菜单，
你也这么做」，收尾时又补「上面还应该有个搜索框」），我们要确认四件事：
① 菜单的形状对不对；② 顶上那个搜索框**能不能打字、能不能筛**；③ 底部那条
「全局设置…」是不是**钉着**的；④ 勾一门语言**真写进设置**。

📌 **2026-10-16 后记：这一节里的 ③ 与 "钉住的" 那件事都作废了**——用户当天看截图
点名「我认为这里不应该有"全局设置"的按钮」，那条出口连同 `MenuPopup::stickyLast`
一起删了（本节留下的**结论**仍然有效：`position: sticky` 在 WebKit 上钉不住，
下次要做钉住的东西直接引第 1 条）。⚠️ 这一节**按当时的现场原样保留**（它是那一天
的读数），只在头上挂这一条后记。

**配方**（都在容器里，⚠️ 隔离 `XDG_*`、按 PID 收工）：`Xvfb :99` ＋
`./target/debug/nota 一份带错词的 .md`，指针移到状态栏右端、点那颗 `A✓`（坐标从那帧
`import -window root` 的截图里现读），然后 `import -window root` 逐帧收。

**看到了什么（逐条）**：小标题那格其实是**搜索框**、下面「✓ 自动检测语言」「不使用拼写
检查」、一条分隔线、一整列「`English (AG)` … `EN-AG`」（左名字右短码、能滚）、最底下
**钉住的**「Global settings…」。打字 `de` → 那一列当场筛成「没有匹配的语言」（容器里
只有 `en_*`）；点「全局设置…」→ 设置窗打开并**落在「编辑器」页**；勾 `English (AG)`
→ 盘上写成 `spellcheck_langs = ["en_AG"]`。✅

**⚠️⚠️ 这一路上量出来的三件事**（前两件是真缺陷，第三件是教训）：

1. **「钉在底部」不能用 `position: sticky`**：`bottom: 0` 与 `bottom: -5px` 都试过，
   WebKit 上**都不生效**——滚到底也见不到那一行（负值那次还把元素顶到滚动口外面）。
   改法：`MenuPopup` 在 `stickyLast` 时把**最后一行**摘到 `.menu-body` 外面，
   弹层变成 `flex` 列、只让中间那块滚（`docs/04` §2.5b）。
2. **勾一门语言写不进磁盘**：那一层要同时改两样（`spellcheck` ＋ `spellcheck_langs`），
   而两个回调各拿一份**同一时刻的旧设置快照**拼 patch —— 后一次把前一次抹回去了。
   症状是"勾了、勾号也动了、重开又是空的"。改法：合并成**一次**
   `updateSettings`（`ui/useStatusBar.ts::onChangeSpell`）。
3. **搜索框抢焦点抢了三轮**：`useEffect` 里 `focus()`、下一帧再 `focus()`、回调 ref 里
   `focus()`——**全被 `MenuPopup` 那个漫游钩子在 layout 阶段播种的焦点盖掉**
   （症状：菜单开着、搜索框空的、正文也没变，字全进了那条被选中的条目）。
   最后是**从源头不播种**（有 `top` 时给钩子 `enabled: false`）才成。
   ⚠️ 顺带记一条：列表里那圈蓝边是照 `focusedIndex` 画的，**不等于 DOM 焦点在那儿**。

**收工时**：测试实例按 PID 杀掉（⚠️ **不许 `pkill -f`**）。

### 5.65 验「2026-10-16 第二批：通配符 / INSERT / 打印 / 真隐藏菜单栏 / 深色主题」（✅ 五条开窗验过）

| # | 现象（用户原话） | 怎么修的 | 怎么验的 |
|---|---|---|---|
| 9 | 「**功能:通配符支持**」 | 查找条多一颗 `✻`：`*` 配任意多、`?` 配恰好一个（`find.ts::通配符转正则`，**先转义再换回通配符**）；⚠️ 与 `.*`（正则）那颗**互斥** | `tests/find.test.ts` 第十七组（5 条）：`a*b` 命中一串、`a?b` 只配一个、不开通配符时是字面量、其它元字符仍是字面量、正则优先 |
| 12 | 「**INSERT 键无法使用**」 | 那颗键现在切**覆写模式**（`editor/overtype.ts`：新文件，开关住在插件 state 里）；覆写开着时敲一个普通字符**顶掉右边那一个**。⚠️ 组字/多字上屏/行尾一律照常插入 | 无头窗：光标在 `abc\|def` 上按 `Insert` 再打 `X` → 盘上 `abcXef`；再按一次 `Insert`（关掉）打 `Y` → `abcYXef`；状态栏多出一个 `OVR` 小标（截图核过） |
| 14 | 「『打印』功能**绑定浏览器**而非使用默认打开方式」 | 那条路本来就是"交给默认程序"，而 Windows 上 `.html` 的默认程序就是浏览器 ⇒ 多一个标签页。现在 Windows 走 **`ShellExecuteW(…, "print", …)`**（`commands/export.rs::交给系统打印`）＝**直接把打印对话框叫出来**；动词没注册就退回"打开" | 交叉编 Windows **0 警告**；Linux 上那条 `cfg` 分支恒为 `false`（照旧走默认程序） |
| — | 「**隐藏菜单栏只能这样，并不是真的隐藏**」（截图：顶上留着一条空壳，只剩「拓展」） | 原来只把 `<MenuBar>` 摘掉、**壳照旧画着**。现在 `TopBar` 在 `hideMenuBar` 时**整条返回 `null`**；⚠️ 那颗「插件栏」开关因此也没了，同一批把它**挪进状态栏**（只在顶栏藏着时才画，判据与 `TopBar` 逐字同一个布尔） | 无头窗（`show_menu_bar = false`）：顶栏**整条不见**、正文升到窗口顶；状态栏左边多出那颗两栏图标（截图核过） |
| 11 | 「**功能:编辑器暗色/浅色跟随主题**」（截图：深色界面配一整张白纸） | ⚠️ **机制早就有了**（`appearance.dark_theme_separate` ＋ `dark_document_theme`）——**缺的是可选项**：三套内置主题全是浅色。这一批补了 `极简（深色）` / `Adwaita（深色）` / `LaTeX（深色）`（各是一层**颜色补丁**，由 `themes.rs` 把浅色那份 `concat!` 进去）；并让 `生效的文档主题` 在**深色 ＋ 没单独指定**时自动用配对的深色档（只对那三套内置主题生效） | 无头窗（`light_dark = "dark"` ＋ 文档主题 `minimal`）：正文纸面是**深色**、标题是浅色（截图核过）；`cargo test --lib themes` 6 条全过 |

**⚠️ 这一批踩到的两个坑（都值得记）**：

1. **签名漏一格 = 界面永远不更新**：`Insert` 只翻插件的 meta、**不改文档**，而
   `command-state.ts::签名`（"变了没有"的比对）没带上 `overtype`——于是状态栏那个
   `OVR` 永远不出现。加上之后立刻就好。⚠️ 那条签名自己的注释早就写着"加字段时
   两边一起加"，这次还是漏了：**加与文档无关的字段时最容易忘了它**。
2. **dev server 起在哪儿／够不够新**：`npx vite` **必须跑在容器里**（app 的
   `localhost:5273` 是容器的 loopback）；而且那个跑了好几天没重启的实例会把
   `?raw` 的转换**缓存住**——"源码明明换了、窗口里还是老图标"就是它。

### 5.64 验「朋友那份清单里的第一批（2026-10-16，✅ 六条开窗验过）」

**这一批的来路**：用户把朋友在 **Windows** 上试用的一份清单（十七条）＋ 六张现象截图
发了过来（`~/下载/Nota 现象截图/`）。这一节只记**当场做完并验过**的那几条，
其余的按"要动的面"排在 `docs/07` 第 122 项那一行里。

| # | 现象（朋友原话） | 怎么修的 | 怎么验的 |
|---|---|---|---|
| 4 | 「按下两次星号键**另一边只补全出了一个**」 | 段首那颗 `*` 是**故意的项目符号**、不配对（`auto-pair.ts` ⑤ 条），于是他打第二颗时现场是 `*\|`，落到"补一对"只补右边一颗 ⇒ 屏幕上留着 `**\|*`。新增一条判据 `前是段首` ＋ 一个动作 **「补齐」**（`*\|` ⇒ `**\|**`） | 无头窗里打 `**bold`，盘上写出来的是 `**bold**`（改之前是 `***bold`）；`tests/auto-pair.test.ts` 58 条全过 |
| 13 | 「**代码块语言类型重复**」（图里 `arm-asm` 与 `armasm` 挨着） | 真图那张表里**每一组就是同一门语言的几种写法**，于是 `markdown`/`md`、`plaintext`/`plain`/`text`/`txt` 各占一行。新增 `代表语言(id)`（取组里第一个），下拉**一行一族**；搜索仍认别名（打 `armasm` 筛得出那一行） | `tests/lang-icons.test.ts` 第七组（三条）；列表从 93 行降到 70 出头 |
| 15 | 「我认为在代码块一开始按下 BACKSPACE 应该删掉代码块」 | 那颗键原来**什么都不做**（CM 光标已在 0、没有字可删）。现在：空选区 ＋ 偏移 0 ⇒ 把这**一块**拆成一行一段的**正文段落**（一个字都不丢，**一笔事务**，撤销一次回得来）。⚠️ 缩进那几行存盘会写成 `&#x20;`（序列化器防"4 个空格又变回代码块"，是它对） | 无头窗：点进代码块 → `Ctrl+Home` → `Backspace` → 块没了、三行代码成了三段正文；`Ctrl+Home` 再打 `MARK`，落点在第一段开头 |
| 10 | 「"本机信息"Windows上面无法显示」（那张图里 OS / 内核 / GTK 全是「—」） | `diagnostics.rs` 原来只有 Linux 那一支（`/etc/os-release` ＋ `uname -r`）。现在按平台分三支：Linux 不变；macOS 走 `sw_vers`；Windows 走 `cmd /C ver`（`wmic` 在 Win11 上已被移除）并从同一个串里抠出内部版本号 | 交叉编 Windows **0 警告**（顺手把那边两条 dead_code 按 `cfg` 收干净） |
| 2 | 「跟随系统在 win 上面是英文，（第一次打开就是英文）」 | 系统语言原来**只读 `LC_ALL`/`LC_MESSAGES`/`LANG`**，而 Windows 上没有这三个变量 ⇒ 落到 `en`。现在先问 `sys-locale`（各平台走官方接口：Windows `GetUserDefaultLocaleName` / macOS `NSLocale` / Linux 仍是那三个变量），环境变量那条留着当第二道 | 两个平台都编过；`cargo test --lib` 全绿（既有那几条判据吃的是"给进来的语言"，不受影响） |
| 14 | 「**多次点击工具栏的引用按钮**会导致这种结果」（截图：**左边一排套着的竖线**） | 上游那三条命令（`wrapInBlockquote` / `wrapInBulletList` / `wrapInOrderedList`）底下是 prosemirror 的 `wrapIn`，它**无条件往外面再裹一层**——点五下就长五层。改成**切换**：已在里面就抬出一层（引用用 `lift`、列表用 `liftListItem`），不在就包一层 | 工具栏：引用连点 5 下 → 存盘只有 **一层** `>`；无序列表点两下 → 开、关；有序列表同理 |
| 1 | 「**图标裁切问题**：没有裁切好透明底」 | 图标 PNG 四角是**不透明的白**（`rgba(254,254,254,255)`）——Chrome/IM 光栅化时铺的白底。`docs/06` §2.4 的配方补了"洪水填充抠白"那一步，全套图标重新出 | 四角 `alpha=0`、卡片 `#f9f8f7` 不透明（`magick -format` 逐点验过）；128/512/ico 三处都查了 |

**另外两条是当天新加的（不在那份清单里）**：

1. **沉浸模式里顶栏与悬停工具栏叠在一起**（用户：「这种时候会有一级标题和引用同时存在」的
   同一条消息里报的：「有下方工具栏时，操作上方的那个工具栏会有如图所示的问题」）。
   判据：沉浸模式下主区从**窗口顶**开始，而悬停档的工具栏也钉在主区顶端 ⇒ 两条都占
   最上面那 38px。修法：沉浸时工具栏整体下移一条顶栏的高度
   （`styles/bars.css` 的 `.app[data-zen="true"] …`）。
   ⚠️ 中间试过"把触发带一起下移"（JS 读 `--toolbar-height`），**那一版让工具栏够不着**
   （指针落在带里了、它却不出来），退回"只挪画笔不挪判据"。
2. **标题徽标压在引用块的竖线上**（用户：「这种时候会有一级标题和引用同时存在」）：
   徽标宽约 2.1em、而引用块左内边距只有 1em/1.1em。修法：
   `blockquote:has(> .nota-srcmark-h)` 那一族的引用块**加宽到 2.6em**
   （⚠️ 这一条**不包 `:where()`**，它要压过主题的 `padding` —— 修冲突不是排版口味）。

**收工时**：测试实例按 PID 杀掉（⚠️ **不许 `pkill -f`**——这一批又踩了一次：
`pkill -f "vite --port 5273"` 把自己那条 shell 一起打死了，退出码 143）。
⚠️ **另一个坑记在这里**：dev 用的 `npx vite` **必须跑在容器里**（app 的
`localhost:5273` 是容器的 loopback）——在宿主机上起的那几个，窗口里看到的是
**Connection refused**；而宿主机上那个"老 vite"进程（2026-10-11 起的）虽然还被
容器连着，但它对 `?raw` 那道转换**缓存住了旧图标**，于是"源码明明换了、窗口里还是
老图"，重启那个 dev server 才对上。


**⚠️️ 收尾之后用户又报了一条（已修、当日重测）**：
「选择拼写检查语言的列表**无法下滑**，一下滑就直接消失，焦点返回工作区」。

根因：拼写菜单**自己可以滚**（语言那一长列），而 `StatusBar.tsx` 里那条“弹层开着时滚一下就关掉”的监听
是 **`window` 捕获相 + 不分谁在滚**，于是：拨一下滚轮 → 滚的是菜单内部 → 事件照样冒上去 → 菜单当场关掉（焦点跟着掉回正文）。
⚠️ **同一个坑在 `ContextMenu`（那两栏子菜单自己就能滚）与 `TabBar`（今天只有一条）里也有**，三处一起修。

修法：新文件 `ui/popup-scroll.ts::弹层自己在滚(目标)`——`scroll` 的目标就是**正在滚的那个元素**，
能在 `.menu-popup` / `.menu-sub` / `[data-context-menu]` 里找到祖先就放行；文档级滚动的目标是 `document`（**没有 `closest`**），照旧关。
⚠️ 上面那条“`position: sticky` 钉不住”当初没量得更清楚，原因也在这里：指针一离开状态栏，菜单就被这条监听关了，
看不到滚动后的样子。

判据（无头 `:99`）：菜单开着，指针停在那一列语言上**连续下滚 14 格**：菜单不关、列表一路滚到底（最后一条 `English (ZW)`）、
搜索框与「Global settings…」两头**照旧钉着**。单元测试在 `tests/context-menu.test.ts` 第十一组（四条）。

### 5.66 验「退出前那一问」＋ 顺手撞出来的 BUG-74（2026-10-16，✅ 开窗走完全程）

**要验的是什么**（用户朋友清单第 7／16 条「退出软件时对更改进行保存/弹窗」）：
点窗口的叉之后**不许直接退**——要先问、按答案存盘、存不上就不退。

#### ① 怎么把"点叉"这一下在无头窗口里造出来

`Xvfb :99` 里**没有窗口管理器**，所以既没有标题栏的叉、`Alt+F4` 也没人接。
`xdotool` 的 `windowclose` 走的是 `XDestroyWindow`（**绕过** `WM_DELETE_WINDOW`，
也就绕过 Tauri 的 `CloseRequested`），**验不了这一条**。

能用的那条路是**自己发一条 `WM_DELETE_WINDOW` 客户端消息**（就是窗口管理器点叉时
做的事）。容器里没有 `python3-xlib`，用 `ctypes` 直接调 `libX11` 二十来行就够：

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

⚠️ `XSendEvent` 那个 `XEvent*` 按 192 字节申请一块缓冲再 `memmove` 进去（那条联合体
比 `XClientMessageEvent` 大），不然会写坏栈。窗口 id 从 `xdotool search --pid <pid>`
拿，**认名字**：主窗叫 `a — Nota`（脏了会变成 `a • — Nota`）。

#### ② 走完的那条路（逐帧）

1. 启动（隔离 `XDG_*`）→ `xdotool mousemove 800 400 click 1` 把光标点进正文 →
   `xdotool type "hello world"` → 标题变成 **`a • — Nota`**（有未保存 = 宿主那份
   镜像也脏了，`关窗前要问` 的第二个条件成立）；
2. 发 `WM_DELETE_WINDOW` → **窗口没退**，中间弹出一个框：标题 `Has unsaved changes`、
   正文 `Still unsaved: a. Save before quitting?`、三颗按钮
   **`Cancel` / `Save All and Quit` / `Discard and Quit`**（截图那一帧）；
3. 点中间那颗 → 进程退出（`pgrep -x nota` 只剩用户自己那一个），盘上
   `a.md` 是 **`helloSECOND`**（第一轮敲的 `hello world` ＋ 第二轮追加的 `SECOND`），
   日志最后一行 `[nota] 退出（前端确认过）`。

⚠️ **判据为什么是这三样一起看**："框弹出来了"只证明拦住了；"进程没了"只证明退了；
**只有"盘上真是刚敲进去的那几个字"才证明那次退出走的是"全部保存"而不是"丢弃"**。
⚠️ 反过来那条路（`Discard and Quit`）也点过：进程退出、**盘上仍是旧内容**
（`a.md` 那一份没被改写）——两条路的差别就在这一处。

#### ③ 顺手撞出来的 BUG-74：只有两颗按钮

第一轮跑出来的那一帧**只有 `Cancel` 与 `Discard and Quit`**——而代码里明明给了
`extraLabel`。查下去是 `ui/AppDialogs.tsx` 往 `ConfirmDialog` 上是**逐个字段铺**的，
`extraLabel` **不在名单上**（`title` / `message` / `confirmLabel` / `danger` /
`hideCancel` 五个在，第六条漏了）。⚠️ 于是 2026-09-25 那个「保存并关闭」
**四个星期里一次都没在屏幕上出现过**，而且**它是静默的**：类型不报错（铺字段本来
就不要求铺全）、界面也看不出少了一颗。补上那一行之后同一帧里三颗都在（见 ② 那帧）。
⚠️ **这一条给下一轮的教训**：`ConfirmRequest` 加字段就回来补一行；更稳的写法是
`{...confirmReq}`（两份形状只差一个 `onAnswer`）。

⚠️ **改前端之后仍必须重新链接**：`npm run build`（或 `npx vite build`）→
`cargo build --release`。📌 **2026-10-31 起** `build.rs` 已声明
`cargo:rerun-if-changed=../dist`，不再需要手工 `touch src-tauri/build.rs`；
此前 `tauri-build` 只看构建脚本是否重跑，光改 `dist` 会继续嵌入旧资源，症状是
“某个前端改动在、另一个改动没生效”——**两次不同的读数是两套代码**。

#### ④ 「打开那一栏」的动效怎么量（2026-10-16 加）

用户要求「拓展界面打开时要求也有一个动画，别硬切」。⚠️ **动画的帧抓不到就要有别的读数**
——`import` 一次要几十毫秒，所以我们抓的是**栏的左缘落在哪一列**，不是"看着像在动"：

```sh
xdotool mousemove <右上那颗 Extensions 的根坐标> click 1
for i in 1 2 3; do import -window root /tmp/dock$i.png; done     # 连拍三帧
sleep 1; import -window root /tmp/dock4.png                        # 落位那一帧
# 从某一行的像素变化里读左缘（y 随便挑一条横穿栏的线，比如 520）：
magick /tmp/dock$i.png -crop 1100x1+250+520 +repage txt:- |
  awk -F'[,: ]+' 'NR>1 { if ($4 != prev && prev != "") print $1, prev, $4; prev=$4 }' | head -6
```

读数（同一次点击的三帧 ＋ 落位帧）：左缘 **866 → 842 → 840 → 840**。⚠️ 判据是
**"前两帧各不相同、第三帧起不再动"**；三帧一模一样就说明动画没生效（或者压根没点中）。
⚠️ 别拿"视觉上看着滑了"当判据——192ms 的位移在连拍里只有一两帧，截图反而容易漏。

⚠️ **同族的坑**：`xdotool mousemove X Y click 1` 的坐标是**根窗口坐标**，而
`import -crop` 出来那张图上是**窗口内坐标**——先 `xdotool getwindowgeometry <id>`
把偏移（本机 `250,120`）加上去。直接拿裁剪图上的像素当点击坐标，那一下会点进编辑区，
然后你会以为"动画没触发"。

### 5.67 验「HTML 代码块下面的预览」（2026-10-16，✅ 开窗验过）

用户点名：「还有一个小修改：**如果代码框语言是html的话，在下面可以直接显示预览，
类似流程图那样**」。

**配方**：隔离 `XDG_*` 的桩文档里放两段围栏——一段 ` ```html ` （一个带内联样式的
`div` ＋ 一句中文）、一段 ` ```javascript `（对照组，**不该有**预览）。启动、
`import -window root` 抓帧。

**看到了什么**：`html` 那块下面是**一张白底的框**（240px 高、圆角、`--border` 描边），
里面画着预览里的标题（`<h3>`）与那段绿字——**内联样式生效了**，
说明它是真在 iframe 里渲染，不是把 HTML 当文本显示；`javascript` 那块下面
**什么都没有**（`.nota-code-preview` 是 `hidden`，一个像素都不占）。
⚠️ 同帧里还能看到代码块自己那三样挂件**位置没变**（悬停时左下角 `Collapse`/`Copy`、
右下角 `HTML` 语言框）——那一层 `div.nota-code-wrap` 是 2026-10-16 加 HTML 预览时
套上去的，最容易的坏法就是把它那三样的落点一起挪走。

**live 更新那一条**（预览会跟着你打字变）：点进那段代码、`End`、敲 `<hr>`，
等 300ms 以上再抓一帧——预览里**多出一条横线**。⚠️ 判据是"变了"，不是"没崩"：
不去抖/不重写 `srcdoc` 的坏法正好是"代码改了、框里还是旧的"，而那种静态帧
（只看一张图）**完全看不出来**。

⚠️ **这一条没验的**：`allow-scripts` 那半边（桩文档里没放 `<script>`）——真要验得写一段
会动的脚本，而且"脚本跑了没有"在静帧上很难判；这里只核了**属性写对了**
（`sandbox="allow-scripts"` 且**没有** `allow-same-origin`，见 `docs/05` §4.28 ②）。

### 5.68 验「应用内打印框」（2026-10-17，✅ 开窗走完预览与翻页）

> 📌 **2026-11-01 已改默认路径**：下面的自绘框不再由 `Ctrl+P` 打开；Linux 直接使用
> GTK 原生打印，Windows 直接使用 WebView2 原生打印。该节保留为自绘打印与 PDF 预览的
> 历史实测记录；当前入口与代码判据见 `tests/windows-print.test.ts`。

用户拍板的路：「**你让它做成PDF然后再预览**，这样问题就基本解决了」。

**配方**：容器里 `Xvfb :99` ＋ `npx vite --port 5273`（⚠️ **debug 二进制加载的是
这个 dev server，不是 `dist/`**——这一条今天又踩了一次：没起 vite 时窗口里只有一行
`Could not connect to localhost`）＋ 一份制造出多页的 `.md`（8 节、每节一段长文）。
进窗口 → 点正文 → `Ctrl+P`。

**看到了什么**：

- 左半是一张**真纸**：标题、正文、引用块、第二节全在，排版与编辑器里那份一致
  （它就是"含样式导出"那条渲染路径出的 HTML 印出来的）。
- 右下角一行 `↑ 第 1 / 3 页 ↓`；点 `↓` → **第 2 / 3 页**，纸也换了。
- 右半：标题、打印机（这台机器上 `lpstat` 一个都没有 → 一行
  "This machine has no printer — export to PDF instead."）、Paper A4、
  Orientation Portrait、Margins 12、Copies 1、Page range。
- ⚠️ 没有打印机时「打印」是**灰的**（`disabled`），不会假装发出去。

**这一路撞到的两件事**（都进代码注释了）：

1. **页码条会被滚出屏幕**：第一版把 `overflow: auto` 挂在整个左半上，而 A4 竖过来
   比那块区域高 ⇒ 页码条跟着滚走，"第几页"看不见了。改成"纸在自己的 `.print-canvas`
   里滚、页码条在外面固定"。
2. **容器里没有 poppler**：`pdfinfo` / `pdftoppm` 都不在，第一次点下去只得到
   "这台机器上没有 pdfinfo（poppler-utils）"。`dnf install poppler-utils` 之后才通。
   ⚠️ 这三段里**只有"出 PDF"是我们的代码**，另外两段（数页/出图、投递）都是系统程序
   ——和 `pandoc`/`git` 同一条先例：只调用、不打包。

**没验的**（如实记）：**真正投给打印机那一步**没走通——这台机器 `lpstat -p -d`
报的是 `No destinations added`（一台打印机都没配），所以 `lp` 那条只能靠代码判据
（参数拼法、`request id` 解析）；有打印机的机器上第一次用请看一眼 CUPS 队列。

📌 **2026-10-17 后续（CDE 原生控件）**：用户截图指出打印框里纸张/方向仍是
白底圆角选择框、数字输入仍带白色微调器。原因是 CDE 只改了 `background`，
没有 `appearance:none`，WebKit 原生皮肤仍盖在上面。现在外置
`styles/external-themes/cde/theme.css`
直接关闭 select/number spinner 原生外观，使用方角凹槽与两段 5px 硬边箭头。
在 `DISPLAY=:99`、CDE 配置下重新 `Ctrl+P` 开窗确认：纸张、方向都是方角青绿凹槽，
焦点是点阵虚线框，边距/份数输入不再出现白色 spinner。截图在
`/tmp/nota-cde-print/print.png`。

📌 **同日再补（无 CUPS / 无打印机）**：打印环境现在不是裸数组，而是
`{ cups_available, cups_client_available, printers }`。CUPS 服务按
`/run/cups/cups.sock` / `/var/run/cups/cups.sock` 判断，`lpstat` 只表示应用内
能否枚举；因此“系统有打印机、容器里没 cups-client”不会再被误报成“没有 CUPS”。
三种提示分别是：服务没有 / 服务在但缺 `lpstat` / 有客户端但没有配置打印机。
后两种主按钮**可点**并变成「系统打印…」，按钮先建离屏 iframe 调 `print()`，
失败才退回 WebKitGTK 系统打印对话框命令。实机系统设置列出 L3150 时，
界面应显示“CUPS 正在运行，但缺少 lpstat 客户端……「系统打印…」仍可显示打印机”，
而不是“没有检测到 CUPS”。

### 5.69 验「CDE 文档风格 ＋ 首选字体缺失提示」（2026-10-17，✅ 开窗拍到）

用户：「还有注意模仿 **CDE 默认的文档风格**，以及**点宋**。你可以选一个点宋软链接。
加一个修改：**如果主题首选的字体系统中没有，弹窗提示**」。

**配方**：隔离 XDG，`ui_style = "cde"`、`document_theme = "cde"`，一份普通 Markdown。
容器里 `fc-list | grep -i "bitmap song\|点阵"` **一支都没有**——这正好是缺字体那次
提示的现场。

**看到了什么**：

- 正文那一块是**蓝灰画布**（`#686F82`）、浅色字、方角、标题没有装饰线：
  和另外三套"白纸"文档主题一眼分得开。
- 一进来弹一句：**"Missing font — The 'CDE' theme prefers 'WenQuanYi Bitmap Song',
  which is not installed on this machine. The editor is using a fallback font."**
  框本身也吃 CDE 那一档（青绿底、桃色 OK 键）。
- 点掉之后编辑照常，字号/排版是兜底字体（本机是 Noto Sans CJK）——**如实**。

**判据落在哪儿**：`ui/font-check.ts` 用**画布量宽度**（同一串中英混排，先用
`monospace/serif/sans-serif` 各量一次，再拿「候选, 兜底」量一次，差 >0.5px 就算有）；
⚠️ **不能用 `document.fonts.check()`**——它答的是"这个 `@font-face` 加载没有"，
对系统已装字体几乎恒真，用它就永远不会提示。⚠️ 提示**一次会话里同一套主题的同一支
字体只弹一次**（模块级 `Set`，键是 `id|字体`）。

⚠️ **今天没做的**：点宋**没有随包分发**（也没有可软链的目标——这台机器上根本没装）。
主题里点名了三个常见的点宋/像素宋（文泉驿点阵宋、Zpix、Fusion Pixel），
装上任一之后重新选一次主题就会用上；没装时那条提示就是它存在的理由。

📌 **2026-10-17 后续：上面“没有随包分发”已经作废。**
`Nota GB16ST Bitmap` Regular/Bold 两份 TTF 已放进 `src/assets/fonts/`，
由外置主题的 `@font-face` 加载；许可正文与修改说明与该字体同目录，不进入
Nota 安装包资源。
因此 CDE 首次打开**不应再弹缺字体**。`tests/font-bundle.test.ts` 钉住
“字体文件／CSS 声明／许可映射”三件事同时在。

📌 **同日二次目检（界面偏粗）**：Regular 与 Bold 现在分成两个家族，界面家族
只有 400；CDE 外壳除正文 `.ProseMirror` 外的所有后代统一 400，文档 `strong`
才使用 Bold 位图。西文继续回落 Noto Sans / Noto Serif。`font-bundle` 用例同时
钉住“界面统一 Regular、正文除外”这条选择器，防止以后某个 600 标题又把
700 位图带回来。

📌 **同日三次目检（以本条为准）：GB16ST 废弃，改用完整 WQY TTF。**
字体管理器里第一张图对应的文件是
`WenQuanYi.Bitmap.Song.16px.ttf`；第二张图里那支 `Nota GB16ST Bitmap` 的
西文半角表本来就是残的。现在仓库直接放完整 TTF
`src/styles/external-themes/cde/assets/fonts/Nota-WenQuanYi-Bitmap-Song-EBDT-16px.ttf`。该文件由
完整 16px PCF 生成，ASCII 与 CJK 都带 EBDT/EBLC 位图；CDE 固定原生 16px 网格，
`font-synthesis:none` 禁止合成粗体。真窗口 `Ctrl+P` 复验：`L3150`、`A4`
与中文标签都显示为同一套点阵，西文字宽恢复正常。
字体同目录放 WQY 版权、GPL-2.0 全文与来源说明，安装包 `licenses/` 也复制同一组。

📌 **同日 CUPS/IPP 实连（以本条为准）**：打印框不再执行 `lpstat` / `lp`。
宿主直连 `/run/cups/cups.sock`，实窗已列出系统里的 `L3150`，按钮从
“系统打印…”切回“打印”。⚠️ 调试时踩到一个协议坑：Rust 发送完请求后若
`shutdown(Write)`，CUPS 会回 `Content-Length: 95` 但**正文 0 字节**；
保持写半边打开、用 `Connection: close` 收完整响应后才拿到 95 字节 IPP 正文。
这行注释和回归判据在 `cups.rs::发请求`。

📌 **同日真实打印排障（raw 是错误方向）**：普通 PDF 任务被 CUPS 的 Epson PPD
过滤链拒绝，`lpstat -l` 为 `Filter failed`；本机 `epson-escpr-wrapper` 的
`ldd` 显示缺 `libcupsimage.so.2`。IPP 属性同时表明打印机的
`document-format-preferred = application/pdf`，但 raw PDF 实测被打印机当文本
直接吐出 `%PDF-1.4` 和乱码，证明这里的“preferred”不能绕过 PPD 光栅化。
正确修法是安装当前 Debian 包 `libcupsimage2t64`（旧发行版是
`libcupsimage2`），让 `epson-escpr-wrapper` 的 CUPS raster → ESC/P-R 链恢复；
`ldd` 后 `not found` 应为空。Nota 继续提交 `application/pdf` 给 CUPS，
**不要使用 `application/vnd.cups-raw`**。

📌 **同日补记（3D 质感与点宋）**：真机截图放大 6 倍之后，三件事被推翻重做——
斜面 **2px → 1px**、按钮**去掉外圈黑线**、字**黑 → 白**（菜单栏/按钮/标签全是白字）；
另外补了菜单栏底下那条 2px 桃色分隔线。字体那头：`xfonts-wqy`（文泉驿点阵宋）是
**PCF**，fontconfig 默认拒绝点阵字体，WebKit 用不了 ⇒ 装上仍然弹"缺字体"（**判得对**）；
换成 **Zpix（TTF／OFL，主题栈第二位）** 之后提示消失、正文真的变成点阵宋的样子。
⚠️ 因此 `font-check` 的判据改成"**这一族里有没有任意一支能用**"，不是只看第一支。
⚠️ 这两支字体是**装在 `~/.local/share/fonts` 里**的（对这台机器生效），
**没有**进仓库、也没有随包分发。

📌 **同日最终目检（真 EBDT 点阵）**：把 HZK16 的 16×16 原始字模写成
TTF 的 **EBDT/EBLC** 表后，`ftdump` 显示 `EBDT` / `EBLC` 与 `fixed size 16×16`，
FreeType 对“中 / 文 / A”返回 `pixel_mode=1`（MONO）。无头 `:99` 里用
`ui_style = "cde"`、`document_theme = "cde"` 开窗，菜单、正文、AI 面板、
当前页签与标题均显示硬像素；格式栏的 `B` 点下后移到别处仍保持暖灰凹面。
⚠️ **开发期踩到的一个坑**：新字体名已写进 `shape.css`，但长时间运行的 Vite
仍持有旧 CSS 模块，fontconfig 调试日志里完全看不到新家族；重启 Vite 后立刻命中。
因此目检“换字体没生效”时先看 `FC_DEBUG=1` 有没有请求目标家族，再判断字体表。

📌 **同日主题图标目检**：CDE 格式栏换成 22 枚自绘 16 格硬边图标；粗体、斜体、
下划线、代码、链接、图片、列表、引用、任务与关闭键均在真窗口里看过。
另做一次反证：在隔离配置的 `themes/ui/` 下新建一个测试风格，把
`--icon-nota-close-symbolic: url("./shared-assets/custom-close.svg")` 指向
**与主题 ID 不同名**的共享目录；重启后状态栏关闭键变成方框 + 叉，证明后端确实按
CSS 文件目录解析相对资源，而不是要求 `<主题id>/icons/`。

### 5.70 验「源码标记 SVG、标题按钮与代码框开头退格」（2026-10-25，✅ 开窗与纯节点测试）

**现场**：隔离 XDG、`ui_style = "cde"`、`toolbar = "always"`，无头 `DISPLAY=:99`，
打开包含标题、引用、段落与 Rust 围栏的同一份 Markdown。

**看到了什么**：

1. 光标进入引用块后，左侧源码标记不再显示字体字符 `>`，而是 CDE 自绘的
   双引号像素图标；图形与引用块的纵向中心对齐。默认主题对应使用
   `nota-source-quote-symbolic.svg`，接口相同、外观不是字体。
2. 格式工具栏的 H1/H2/H3 已换成自绘路径图标，数字不再随界面字体变形；
   CDE 提供独立的 16 格硬边版本。
3. 点进非空 Rust 代码框，`Ctrl+Home` 后按 Backspace：代码框外壳消失，
   三行代码分别成为正文段落，一个字符未丢；按一次 `Ctrl+Z`，原代码框恢复。

**判据**：`tests/code-block-lift.test.ts` 4 条（多行、空块、空白行、非代码块），
`tests/instant-render.test.ts` 3 条，`tests/heading-on-enter.test.ts` 20 条，
`tests/icon-theme.test.ts` 核对新增图标源与 CDE 映射；`npx tsc --noEmit`、
`npm run build` 通过。

### 5.71 验「调试终端、灰项接线与图片导出」（2026-10-25）

调试日志窗口用真实前端入口 `windows/debug-log.html` 在 Chromium 中渲染；宿主调用由
隔离注入返回一份诊断样例。目检结果是固定英文报告、等宽只读区域、顶部
“Copy All”与“Export .log”两个动作，以及深色界面下可读的滚动区。

图片导出没有只看静态代码：在 Chromium 中调用正式 `htmlToPngBase64()`，输入一份
带标题、段落与表格的导出 HTML，返回 base64 以 PNG 头 `iVBORw0KGgoA` 开始。
首版使用 blob URL 时 canvas 报 `SecurityError: Tainted canvases may not be exported`，
改成 SVG data URL 后通过；这是该实现必须保留的细节。

**判据**：`tests/menu-features.test.ts` 6 条、`tests/debug-log-window.test.ts`
8 条与 `tests/diagnostics-text.test.ts` 3 条；全量前端 90 份、至少 1722 条通过。
`tsc`、生产构建、国际化、
文档同步与 `cargo check` 通过。实时日志截图见 `/tmp/nota-debug-log.png`；
`Show Diagnostics` 的 Windows 字段截图见
`/tmp/nota-debug-diagnostics-windows.png`。

📌 **2026-11-01 Linux 输入焦点复验**：直接启动隔离的
`nota --debug-log-window`，窗口出现后按 `Tab`、`Enter` 能从日志页切到诊断页，
证明键盘事件确实进入 WebView。此前只调用顶层 `set_focus()`，XWayland 下会出现
窗口标题已激活但 GTK 输入法上下文没有落到子 WebView 的状态；现在与主窗口共用
`grab_focus()`，并延迟 60ms 再确认一次。

**启动门限**：在空 `XDG_*`、`DISPLAY=:98`、无窗口管理器的隔离环境里轮询
`xwininfo`，只认主窗口几何从 `-10000,-10000` 变成屏幕内坐标的时刻。当前前端
三测为 **1.769 / 1.790 / 1.840 秒**；已安装 0.9.0 发布版基线为
**1.497 / 1.504 / 1.518 秒**。窗口就绪事件仍排在
`handle.focusAtStart()` 之后，前端测试同时钉住“没有加载动画、未等待字体”。

### 5.72 验「正文闪烁光标」（2026-10-25）

WebKitGTK 在部分环境中不保证原生插入光标闪烁。`editor/blink-caret.ts` 现在在
`.ProseMirror` 之外建 `.nota-blink-caret` 覆盖层，用 `coordsAtPos()` 跟随普通
文本空选区；`styles/editor.css` 隐藏原生 caret，并用主题 `--accent` 画 2px 光标。

⚠️ **第一版把光标做成 `Decoration.widget`，能看见但打不进字**。ProseMirror 会给
widget 写 `contenteditable=false`，WebKitGTK 在紧邻它的折叠选区上无法接收输入。
覆盖层必须留在文档 DOM 之外；测试同时禁止 `Decoration.widget` 和 `decorations()`
重新出现。动画周期 1.06 秒，系统请求减少动态效果时取消动画并保持光标可见。

代码块、公式块和图表块的父节点分别带 `code` 或 `atom` 规格，因此不显示正文覆盖层，
内部 CodeMirror / NodeView 的光标不会被覆盖。只读的预览与导出实例不安装该插件。

**判据**：`tests/blink-caret.test.ts` 9 条，覆盖普通段落与标题、非空选区、代码块、
公式块、CSS 动画、焦点限制、只读隔离和“不得重新使用 Widget”的回归；全量前端
**92 份 / 至少 1734 条**通过，`tsc --noEmit` 与 `vite build` 通过。另在
`DISPLAY=:99` 的无头窗口里实际键入 `INPUT-OK`，文字进入正文；间隔 0.55 秒抓两帧，
确认覆盖层一帧隐藏、一帧显示。截图保存在本机 `/tmp/nota-input-fixed.png`、
`/tmp/nota-overlay-a.png` 与 `/tmp/nota-overlay-b.png`，不进入仓库。

### 5.73 验「数学围栏空隙、菜单与自定义导出器」（2026-10-25）

数学围栏源码区原先由 `view.hasFocus()` 保持展开；该值只表示正文编辑器有焦点，
光标移到下方段落后仍会留下隐藏的源码区高度。现在改为检查当前选区是否落在
`code_block` 的文档区间内。无头窗口里打开只有 ` ```math ` 的文档，点击下方空白
再键入 `A`，`A` 紧接公式框后的正常段距出现。

菜单侧统一菜单栏弹层、子菜单和侧栏操作弹层的 `--radius-sm` 圆角；侧栏文件页
改为带“操作”标题、关闭按钮、操作组、列表/树形图标组、当前目录和文件动作的
Typora 式弹层。导出设置分成固定项与自定义项两段：固定项为通用、PDF、HTML、
无样式 HTML、图片；下方九种默认导出器可增删、排序和改名，并即时同步到
「文件 → 导出」。

**判据**：`tests/math-code.test.ts` 6 条、`tests/menu-visual.test.ts` 4 条、
`tests/export-menu.test.ts` 6 条；全量前端 **94 份 / 至少 1744 条**通过；
Rust 定向测试 `settings::export::tests` 4 条与 `pandoc_format::tests` 1 条通过；
`tsc --noEmit`、`cargo check --lib`、生产构建通过。实际窗口截图保存在本机
`/tmp/nota-math-gap-fixed2-typed.png`、`/tmp/nota-export-settings.png` 与
`/tmp/nota-export-menu.png`，不进入仓库。

### 5.74 浏览器 E2E：编辑器边界与原先只有单测的功能（2026-11-02）

**运行方式**：

```sh
npm run test:e2e
npm run test:webkit
# Both engines for DOM-facing changes:
npm run test:dom
```

`e2e/run.mjs` 先对 `e2e/tsconfig.json` 做类型检查，再用仓库自己的 Vite 构建
`e2e/` 页面，随后启动系统 Chrome/Chromium、通过 CDP 等待页面主动报告结果。
页面加载的是真实 `createEditor()`、真实 CSS、ProseMirror、KaTeX、CodeMirror
与 NodeView；Tauri IPC 只替换到编辑器启动所需的空命令，不复制编辑器逻辑。
`CHROME_BIN` 可指定浏览器。

DOM-facing changes must pass both engines. WebKitGTK has different
contenteditable caret placement, NBSP insertion, `beforeinput` ordering,
selection APIs, and IME composition behavior. Chromium coverage alone is not
accepted for editor input, caret, selection, clipboard, drag/drop, or inline
NodeView changes.

本轮已扩到 **51 个场景**。表格保留首批 34 项；新增项覆盖：Vim 空文档插入、空段落 Tab、
隐藏定界符的外侧停点与编辑后边界保持、起始定界符逐字符导航、左右组 Delete、起始组 Backspace、`*1*` 右侧新增星号、`**1*|*` 字符级光标、
闭合标记左侧退格只删正文、闭合标记后单星回退、从右组外侧左移不钻入星号、边界 Delete 单星删除、Mermaid 文档字体与长箭头 `Yes`/`No` 标签、外部改动正文内预览等。

| # | 场景 | 判据 |
|---|---|---|
| ① | `**1**` 正文起点连续 Left | 先停在 `**|1**`，再跨过两颗真实语法原子；输入后得到 `Z**1**` |
| ② | `**1**` 中按 Home | 到真正行首，输入后得到 `H**1**` |
| ③ | 行内公式源码末尾按 Right | 退出公式，后续 `Z` 位于 `$…$` 外 |
| ④ | 行内公式源码开头按 Left | 退出公式，后续 `Z` 位于 `$…$` 前 |
| ⑤ | `\(x\)` 与 `\[x\]` 重复左右边界 | 两种分隔符保持原文，退出行为与 `$…$` 一致 |
| ⑥ | 行内公式末尾输入 `\` | 闭 `$` 与源码至少隔开 1px；输入值和序列化字节都不增加空格 |
| ⑦ | 输入 `a--b`，另开文档输入 `---` | 前者成为 `a–b`；后者仍生成 `<hr>`，没有被智能标点抢掉 |
| ⑧ | 输入 `teh` 后按真实空格，再撤销一次 | 自动更正为 `the`，一次撤销恢复 `teh`；NBSP 同样触发 |
| ⑨ | 输入 `:sm`，按 Down、Enter | 候选面板真实出现，键盘移动高亮并采用候选 |
| ⑩ | 执行 `footnote` 命令并输入定义 | 角标与定义都进入 DOM，Markdown 往返保留 `[^1]` / `[^1]: 注` |
| ⑪ | 行内公式源码按 Escape | 退出公式，后续输入落在 `$…$` 外 |
| ⑫ | `**a$x$b**` 中从公式末尾 Right 后输入 | 得到 `**a$x$Zb**`，加粗与公式都不被截断 |
| ⑬ | `**a \`code\` b**` 与 `**a [链接](…) b**` 打开 | 行内代码、链接仍在 `strong` 内，Markdown 逐字不变 |
| ⑭ | 链接文字里的行内公式退出后输入 | 得到 `[$x$Z](…)`，后续文字仍属于链接 |
| ⑮ | `$a$\(b\)` 两个相邻公式 | 从第一个公式末尾 Right 后输入 `Z`，停在两公式之间 |
| ⑯ | `**$x$**` 中从公式末尾按 Home | 到段落内容起点，得到 `**Z$x$**` |
| ⑰ | `### 标题` 内容开头按 Backspace | 一次退回普通段落，输入得到 `Z标题` |
| ⑱ | `> > 引用` 最开头按空格 | 一次移除全部引用层，空格不写入正文 |
| ⑲ | 输入 `# 标题` 后按 Enter，再输入 `next` | 回车才成块，并开出独立下一段 |
| ⑳ | 打开 JavaScript 围栏并聚焦代码块 | 聚焦前后字号/字体不变，出现可见的 2px CodeMirror 光标 |
| ㉑ | 插入损坏的 data URL 图片 | 媒体下方出现就地加载失败告警，Markdown 源文不变 |
| ㉒ | 选中图片并点击右上角删除按钮 | 图片节点被删除，序列化结果为空 |
| ㉓ | 行尾输入 URL 后按 Enter | Enter 前先成为链接，随后正常开出下一段 |
| ㉔ | 输入邮箱后按 Enter | 生成 `mailto:` 链接，显示文字仍是邮箱 |
| ㉕ | `www.` 后按空格，再粘贴邮箱 | 两条入口使用同一自动链接规则 |
| ㉖ | URL 后紧接中文逗号再按 Enter | 逗号留在链接外，Markdown 只出现一次 |
| ㉗ | 关闭自动链接后输入并粘贴网址 | 普通文字保持普通文字，上游 Markdown 不再补链接 |
| ㉘ | 输入半角/全角左括号、选区包裹 | 自动补闭符，选区被包住 |
| ㉙ | 自动补出的空括号按 Backspace | 一次删除左右两侧 |
| ㉚ | 光标在括号边界按 Tab / Shift+Tab | 只移动光标，不修改文档 |
| ㉛ | 关闭基础括号配对 | 输入左括号不再自动补右边 |
| ㉜ | 输入双引号、英文撒号，并在 URL 中输入左括号 | 直引号生成一对弯引号，`don't` 保留撒号，URL 不被配对 |
| ㉝ | 默认缩进改为 4 后按真实 Tab | 正文插入四个空格，而不是两格 |
| ㉞ | 通过 composition 事件提交 `（`、中文、`）` | preedit 期间不改文档；上屏后先补 `）`，再输入 `）` 时跨过已有闭符 |

自动更正这轮 E2E 抓出 **BUG-80** 的两处旧实现错误：规则只认普通空格/Tab，
而浏览器会生成 NBSP；同时 `InputRule` 的结束坐标被当成“触发字符插入后”，
导致 `teh` 会被替换成 `theh`。现在规则捕获并保留原空白，`undo` 也先执行
`undoInputRule`，因此一次撤销不会删除整段刚输入的文字。

本轮扩展场景又抓到 **BUG-81**：行内标记归一化只检查段落顶层，`strong` 里的公式
会被原始字符串重建吃掉；公式节点用 `closeNode()` 解析时还会清空 Milkdown 当前
mark 集，把 `**a$x$b**` 截成 `**a**$x$b`。两处已同批修正，单测与 E2E 均有覆盖。

⚠️ **边界**：这套 E2E 运行在 Chrome 的普通网页里，不启动 Rust/Tauri，
也不替代 WebKitGTK 真窗口、系统文件选择器、原生打印、真实输入法候选窗与 OS 快捷键验证。
它的用途是把“真实 DOM + 真实编辑器装配 + 键盘事件 + 序列化”这一段自动化；
composition 场景只模拟标准事件序列，平台相关部分仍按 §5 的开窗配方记录。

### 5.75 构建期字体只输出 WOFF2（2026-11-01）

`vite.config.ts` 挂了 `woff2OnlyFonts()` 构建插件：

1. Vite 生成 bundle 后，把仍被 CSS 引用的 TTF/OTF 转成 WOFF2；
2. 每个 `@font-face` 的多个 `src` 只保留第一个 WOFF2，删除 WOFF/TTF 回退；
3. 清除所有未被 CSS 引用的旧字体资产；
4. 如果处理完仍有 `url(...woff|ttf|otf)`，构建立即失败；
5. `node tools/check-woff2-assets.mjs` 在构建末尾复核整个 `dist/assets`。

源码目录可以保留 TTF/OTF 母版用于许可审计和重新生成，但安装包只带 WOFF2。
新字体若只有 WOFF、没有 WOFF2 源，构建会报错，不会静默保留旧格式。

### 5.76 2026-11-01 本轮人工验收单（E2E 盖不住的部分）

完整清单单独放在
[manual-test-2026-11-01.md](reference/manual-test-2026-11-01.md)：
共 **15 项**，预计 **15–20 分钟**，每一项都写了可直接照做的输入、按键和通过标准。

`docs/06` 不再内嵌这份清单，避免一份几千行的开发文档把实际只有一页的验收步骤埋掉。

### 5.77 Typora 原生主题兼容测试（2026-11-01）

测试对象来自本机已解包的 Typora 1.14.9 与下载的 `LatexTypora-2.1.4`，没有把第三方 CSS
复制进仓库。

1. 把 Typora 的整个 `resources/style/themes/` 目录作为原生主题文件夹导入。
   系统识别出 `github`、`newsprint`、`night`、`pixyll`、`whitey` 五套。
2. 对安装目录与源目录逐个计算 SHA-256：五份 CSS 全部 **BYTE-IDENTICAL**。
3. 在隔离 Xvfb 窗口中依次切换五套主题并截图。`night` 初次测试发现正文颜色被
   Nota 基础层压暗；把 Typora 的 `html` / `body` / `#write` / 普通选择器统一提升到
   `.editor-pane .editor-mount .ProseMirror` 后复测，正文对比度和深色代码块恢复。
4. 对 `LatexTypora-2.1.4` 整目录执行同样导入。识别 `latex`、`latex-dark`、
   `latex-dev-dark` 三套；源 CSS 与安装副本同样逐字节一致。三套都实际加载，
   LaTeX 字体、分节编号、版心、深浅配色和代码块正常。
   WebKitGTK 的 `document.fonts` 状态逐项确认 `New Computer Modern`、
   `New Computer Modern Sans` 与 `New Computer Modern Mono` 均为 `loaded`；
   `pixyll` / `github` / `newsprint` 的 Merriweather / Open Sans / PT Serif 也均为
   `loaded`，计算样式落在主题声明的首选字体上。
5. 测试还覆盖 `@import` 链：`latex-dark.css → latex.css → latex_fonts/embedded-fonts.css`。
   安装目录中的原始 import 语句没有改写；运行期加载时才展开并内联资源。

证据截图在
[showcase-2026-11-01/typora-themes](../artifacts/showcase-2026-11-01/typora-themes)。

⚠️ **边界**：Typora 自己特有的文件树、megamenu、快速打开等外壳控件不会决定 Nota 外壳；
导入主题只作用于正文。正文里的 Typora 类名与 `#write` 已映射，但第三方主题若专门依赖
Typora 编辑器内部 DOM（例如独有的代码框工具栏节点），那部分会保留 Nota 自己的控件。

## Release artifact size

The release profile uses `opt-level = "s"`, fat LTO, one codegen unit, symbol
stripping and abort unwinding. Formula parsing remains in the extension package;
the core gains only the narrow table bridge.
