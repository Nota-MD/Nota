# 09 · 文档同步政策与代码→文档映射表（强制）

> 最后同步：2026-11-14
>
> **本文是硬的。** `AGENTS.md` §0.2 说"改完代码必须同步文档"，
> 那份"必须"具体指什么、要动哪几份，就是本文这张表。
>
> 自检：本地跑 `tools/doc-sync-check.sh`；CI 跑
> `DOC_SYNC_BASE=<base> tools/doc-sync-check.sh --ci`。退出码非零就是没过。

---

## 1. 政策

**改了代码没改对应文档 = 没做完。** 不是"下次一起补"。

三条前提：

1. **以代码为准。** 文档与代码冲突时，先改文档，不要为了迁就文档去改代码
   （除非代码确实是错的——那就先改代码，再改文档，同一批）。
2. **同一批。** 代码与文档在**同一次改动**里完成，不要留"待补"的文档欠账。
3. **改的是结论，不是措辞。** 表里的映射告诉你**哪几份文档的结论被这次改动推翻了**，
   而不是"去这几份文件里随便改两个字"。

**什么算"改了代码"**：任何落在本文 §2 表左边一列的改动。包括改一个函数的返回形状、
改一个设置项的键名、加一条命令、加一个前端文件。

**什么时候不用跑**：只改注释、只改 markdown 文档、只改 `.gitignore`。
除此之外都要跑。

---

## 2. 代码 → 文档映射表

这张表同时是 `tools/doc-sync-check.sh` 的 `PAIRS` 来源。**加文件必须同时加一行**
（脚本会检测"有源文件、表里没它"）。

### 2.1 后端

| 源 | 必须同批更新 | 为什么 |
|---|---|---|
| `settings/download.rs` | `03` `07A` | 下载前缀替换规则：语法、顺序应用、应用与插件更新共用；界面入口在普通「设置 → 通用 → 下载」 |
| `update.rs` / `remote.rs` / `commands/update.rs` | `01` `02` `04` `07A` | 应用更新：Release 内 `latest.json`、安装类型与架构分流、官方地址围栏、SHA-256、可终止下载、各平台等待旧进程退出后的覆盖安装与自动重启；`remote.rs` 同时服务插件仓库 |
| `plugin/updater.rs` | `02` `04` `11` | 插件更新：清单 `[update] manifest`、多插件仓库、版本比较、摘要与签名者连续性、原子替换 |
| `ui/SoftwareUpdatePane.tsx` | `02` `04` `05` | 「关于 → 软件更新」界面；前端只触发命令，不持有可传 URL 的接口。订阅 `nota:update-progress`，显示百分比、已下载 / 总大小与阶段；下载阶段提供终止按钮，安装成功后自动关闭当前窗口交给外部脚本重启 |
| `src-tauri/src/main.rs` | `06` | 入口只有一个函数，变了说明启动方式变了 |
| `src-tauri/build.rs` | `01` `06` | 编译期诊断信息与 Tauri 构建配置；声明 `dist/` 变更会触发前端资源重新嵌入，避免 release 保留旧哈希资源 |
| `src-tauri/src/lib.rs` | `01` `02` `04` `05` | 启动顺序、命令注册表、窗口事件——四份都记了。⚠️ `nota_frontend_ready` 的**用途**（不是「重放插件 UI 注册」，是「WebView 从这一刻起能收事件」）在 `02` 与 `05` 都有，改它要动两处。⚠️ `on_page_load` 同时服务主窗口与不初始化 `AppState` 的日志窗口，读应用状态必须走 `try_state` |
| `src-tauri/src/error.rs` | `02` `03` | 枚举变体与 Display 文案是对外行为 |
| `src-tauri/src/log.rs` | `01` `02` `06` | **调试输出的总闸门**（2026-09-25 新增）：`NOTA_DEBUG` 读一次缓存住 ＋ `日志!` 宏。⚠️ 改它等于改「后端默认打不打东西」这条**用户可观察**的行为——`06` §3.1／§3.4 是它的说明书，`01` 的启动失败表里有几格写着"只记一笔"，指的就是这条闸门 |
| `src-tauri/src/cli.rs` | `01` `02` `10` | 2026-09-25 新增：**命令行参数里挑"要打开的文件"**（`nota 笔记.md` / 文件管理器的"用 Nota 打开"）。⚠️ 纯函数、**不判存在性也不读文件**——挑出来之后由前端那条开文档的路照常报错（理由在模块头）。⚠️ 只认第一个非选项参数；多路径的语义没人定过。`docs/10` §9 那格的状态跟着它走。⚠️ **2026-09-27 起多了第二个参数 `要开新窗口()` ＋ 常量 `新窗口选项`（`--new-window`）**：`commands/window.rs` 用**常量**拼命令、`lib.rs` 用**同一个常量**判"整关跳过单实例"，所以那个串只许在常量那一处写。⚠️ 判据是 **`OsStr` 整串相等**，不是 `to_string_lossy` 之后的 `contains`——后者会把 `--new-windowish` 也认成新窗口（与 `single_instance.rs` 路径按原始字节传同一条口径） |
| `src-tauri/src/lang.rs` | `01` `03` `11` | UI language policy: `SUPPORTED_LANGUAGES`, `LANGUAGE_NAMES`, `PLUGIN_FALLBACK`, `APP_FALLBACK`, `AUTO`, `primary_language`, normalization, matching, locale-file loading, and effective-language selection. This is the only place that defines a valid application language. The two fallbacks remain separate concepts even when their current values match. |
| `src-tauri/src/paths.rs` | `02` `03` | XDG 落盘位置是用户可见的事实 |
| `src-tauri/src/state.rs` | `01` `03` | `AppState` 的字段与**锁序不变量**写在这两份里 |
| `src-tauri/src/single_instance.rs` | `01` `02` `06` `10` | Single-instance claim and forwarding: `claim()`, `Claim::First`, `Claim::Forwarded`, `Listener`, `Endpoint`, `Payload`, and `cleanup()`. Uses a Unix socket rather than a lock file, forwards paths as raw bytes, treats an empty frame as a valid window-raise request, and runs before Tauri window creation. |
| `src-tauri/src/file_move.rs` | `02` `04` `07` `10` | **重命名 / 移动的唯一实现**（2026-09-27，`docs/10` §1「文件重命名 / 移动」）。⚠️ 改它要连带改：`04` 的「文件」菜单那两条（它们是唯一入口）、`07` 那条（成品的失败口径）、`10` §1 那格（它登记的是"做完了没有"）。⚠️ **三条硬口径**（绝不覆盖 / 跨设备走临时文件 / 失败不留半个）与**三条不做**（不猜名字 / 不挪目录 / 不服软链接）就是它的全部行为，12 条用例逐条钉着；⚠️ 跨设备判据是 `ErrorKind::CrossesDevices`，**别按"Linux 的 18"改**（Windows 同类是 17）。⚠️ 三笔跟着搬的账户（最近 / 表格列宽 / 监视基准）**不在这个文件里**，见 `commands/document.rs::挪过去` |
| `src-tauri/src/url_scheme.rs` | `01` `02` `06` `10` | **`nota://` 的注册**（2026-09-27；**解析**在 `cli.rs`，两半的接口就是"桌面项把 URL 当参数送进来"）。⚠️ 它会写用户家目录里的 `.desktop`（`$XDG_DATA_HOME/applications/nota-url-handler.desktop`）**并调用 `xdg-mime`**——改这里等于改"Nota 启动时碰不碰用户的桌面配置"，`01` 的启动顺序与 `06` §6 的隔离跑法都按这条写的。⚠️ 失败只记日志不拦启动 |
| `src-tauri/src/focus/mod.rs` | `01` `02` `06` `07` `10` | **强制专注的账本**（2026-09-26）——⚠️ **核心功能，不是插件**（用户原话「注意啊，这不是插件。这是核心功能」）。改这里要连带改：`01` 的启动顺序那一节（`FocusState` **不进 `AppState`** ＋ 那个一秒一拍的裸线程）、`02` 的逐文件一节、`06` §5.28 的跑法与四个判定点、`07` §1 第 66 项。⚠️ **三条不变量**（宽限期内不欠账 / 警报中账本冻结 / 冷却要攒回复活线）就是这个功能的全部正确性，13 条用例逐条钉着；⚠️ 余额按**整数毫秒**算（一秒一拍、浮点累加会漂）；⚠️ 发事件与开窗必须在**放开锁之后** |
| `src-tauri/src/focus/alarm.rs` | `02` `06` `07` | **警报窗与那一声响**（2026-09-26）。⚠️ **开与关都认 `阶段` 一个真相源**：计时线程每一拍 `对账` 一次，`确认` **不**自己关窗。⚠️ 改这里之前先读 `02` 里 **BUG-41** 那一段——这一段设计曾经只写在文件头里、代码里从没实现过，症状是「点了『我回来了』红屏关不掉」，而注释读起来跟真的一样 |
| `src-tauri/src/heartbeat.rs` | `02` `11` `12` `13` | **面板心跳**（2026-09-26）：声明了 `live` 的面板每秒被重拉一次，这就是用户要的「实时」的**全部**机制。⚠️ 改这里要连带改四处：`12` §4.6（它给"面板内容一次拉"那条口径加了一档，代价写在那儿）、`11`（面板声明多一个 `live`）、`13` §8.2、`02`。⚠️ **不给 Lua 加 timer** 是刻意的选择，不是欠账 |
| `src-tauri/src/settings/` | `03` `04` `10` | 设置项一改，UI 文档与外观轴矩阵都要跟着动。2026-09-24 起按界面页拆域文件：`files.rs` / `editor.rs` / `image.rs` / `markdown.rs` / `export.rs` / `appearance.rs` / `general.rs` / `focus.rs` / `document.rs` / `keys.rs`；**2026-10-18 新增 `download.rs`**，存调试模式里的 `[download].replacements`，由应用更新和插件更新共用。老字段仍留在 `mod.rs` 顶层，避免旧设置文件静默丢值 |
| `src-tauri/src/document/mod.rs` | `03` `05` | 文档模型 + "前端是唯一真相"那条口径 |
| `src-tauri/src/document/draft_tests.rs` | `03` `05` | **文档持久化测试**（2026-11-01）：CRLF 往返、新文件换行符、未编辑保存逐字节不变、草稿覆盖原文件但不写盘、源文件缺失时降级为未命名恢复 |
| `src-tauri/src/document/title.rs` | `03` `05` | **标题从哪来**（2026-10-04 从 `document/mod.rs` 拆出，那边过了 800 行）：`derive_title`（front matter → 一级标题 → 文件名 → 「未命名 N」）＋ `front_matter_title` ＋ `first_heading` ＋ `strip_atx`。⚠️ 拆缝是**纯文本进、标题出**——不认识 `DocId`、不碰仓库、不取锁。⚠️ `strip_atx` 是「什么算标题」在 **Rust 侧**的那一份，与 `editor/atx.ts` **同构**，两边一起改 |
| `src-tauri/src/draft.rs` | `02` `03` `04` `05` | **独立恢复副本**（2026-11-01）：数据目录 `drafts/*.json`，稳定草稿 id、正文、原路径、编码与换行符；原子写入、坏记录跳过、最多 100 份。它是安全副本，不是自动保存原文件，也不改用户文档目录 |
| `src-tauri/src/commands/mod.rs` | `02` | 只有 `pub mod` 声明，加了子模块就加一行 |
| `src-tauri/src/diagnostics.rs` | `02` `04` | **「关于 → 故障排除」那一页要的两组信息**（2026-10-04 新增）：**编译信息**（什么时候、在哪台机器上、用什么工具链编出来的）与**本机信息**（现在跑着它的这台机器）。⚠️ **这两组说的是两个不同机器的事实**，混起来是这一页最容易犯的错——`version` / `build_time` / `rustc` 那几格是**打包那台机器**的，`os_pretty` / `kernel` / `gtk_runtime` / `webkit_runtime` 是**用户手上这台**的，判据与那张表在模块头。⚠️ **编译期那一半不在这儿采**：`build.rs` 写好 `OUT_DIR/build_info.rs`，这里 `include!` 进来（为什么见那个文件的文件头：运行时的机器不是编译时的机器）。⚠️ **一条口径：取不到就写空串，前端画成「—」**——这一页的存在理由是"出事时一次问清楚"，它自己绝不能因为缺一条而整页空白。⚠️ 字段名 **snake_case 直接过 JSON**（本仓惯例，同 `bridge/types.ts`），加一格两边同批加。⚠️ `gtk_runtime` 用 `gtk::major_version()` 那三个封装，`webkit_runtime` 只能走 `webkit2gtk::ffi`（那个 crate 没有安全封装），是 `unsafe` 但三个 getter 无参无副作用。📌 **2026-10-16（朋友清单第 10 条「『本机信息』Windows 上面无法显示」）**：`发行版()` 与 `内核版本()` 从"只有 Linux 那一支"改成**按平台分三支**——Linux 照旧 `os-release` ＋ `uname`；macOS 走 `sw_vers`；Windows 走 **`cmd /C ver`**（`wmic` 在 Win11 上已被移除，别换回去）并从同一个串里抠内部版本号。⚠️ 顺手按 `cfg` 把 Windows 那边两条 `dead_code` 收干净（0 警告） |
| `src-tauri/src/commands/diagnostics.rs` | `02` `04` | `nota_diagnostics` 一条（2026-10-04）。⚠️ **异步 ＋ `spawn_blocking`**：采集要起 `uname` 子进程（2 秒超时），而 Tauri 的同步命令跑在**主线程**上——在那儿等就是把界面冻住，理由与 `nota_pandoc_probe` 一模一样。⚠️ 可能返回 `Err` 只有一种情形：那个阻塞任务自己 panic 了（每条信息取不到是空串，不是错误） |
| `src-tauri/src/commands/document.rs` | `02` `04` `10` | 命令签名 + 界面入口 + 对标矩阵 |
| `src-tauri/src/commands/draft.rs` | `02` `03` `04` `05` `10` | **草稿命令**（2026-11-01）：保存、列表、恢复、丢弃，以及把文档与草稿 id 对上。恢复始终生成脏标签；干净内容不保留副本 |
| `src-tauri/src/commands/focus.rs` | `02` `04` `10` | 强制专注那**六条**命令（2026-09-26）：`nota_focus_get` / `_start` / `_stop` / `_ack` / `_beep` / `_close_alarm`。⚠️ **这一层没有判据**（只转发 ＋ `广播`）；⚠️ `close_alarm` **前端一个调用点都没有**（给调试和退出用的，收窗归 `focus/alarm.rs::对账`） |
| `src-tauri/src/commands/workspace.rs` | `02` `04` `07` `10` | 树节点与 `WorkspaceExcerpt` 是前端契约。⚠️ 2026-09-28 起 `nota_workspace_tree` 多收一个 `TreeOptions`（排序 / 过滤 / 隐藏文件，逐格回落到 `[files]`）：**口径随请求走**。📌 2026-10-23 加 `nota_workspace_excerpts`：批量读每份文件开头 16 KiB 取标题与下一段，异步阻塞线程、路径过工作区围栏。⚠️ `.git` / `node_modules` 永远跳过，目录永远排在文件前面 |
| `src-tauri/src/commands/settings.rs` | `02` `04` | |
| `src-tauri/src/commands/plugin.rs` | `02` `04` | 加/改命令要同批改 `02` 的命令表与 `04` 的控件表 |
| `src-tauri/src/commands/theme.rs` | `02` `04` `10` | 主题的列/取 CSS/拿目录，以及 ZIP 导入四条命令。读取 CSS 仍只收 id；导入命令收用户刚选中的包路径并在阻塞线程解包。 |
| `src-tauri/src/theme_import.rs` | `02` `04` `08` | 主题导入分派：官方 Nota 包继续识别 `ui/`、`ui-styles/`、`document/`、`themes/`；目录、CSS 与平铺 Typora ZIP 交给原生导入器。统一限制路径、符号链接、文件数与体积，并原子替换 |
| `src-tauri/src/theme_import/typora.rs` | `02` `03` `04` `06` `08` | **Typora 原生导入**（2026-11-01）：原始 CSS/资源原样复制，`.nota-themes.json` 只登记入口；加载时展开 `@import`、内联资源、选择字体 WOFF2 内嵌源。`*.user.css` 按 Typora 语义作为旁路覆盖，不进入主题列表；缺失的可选 import 被忽略。不把第三方 CSS 改写成 Nota 格式 |
| `src-tauri/src/commands/menu.rs` | `02` `04` | 只有 `nota_native_menu_apply` 一条。⚠️ 返回值是**"挂上了没有"**，前端据此决定藏不藏自绘菜单栏——**不要**改成按平台判断（那样 macOS 上建失败会两道菜单都没了） |
| `src-tauri/src/commands/window.rs` | `02` `04` `10` | **窗口自身的控制**：调试日志、开发者工具、新进程窗口。⚠️ 调试日志与编辑器完全隔离，使用 `--debug-log-window` 独立进程；完全无 WebView 时保留 `--debug-log` 快照模式。⚠️ 「在新窗口中打开」也是再起一份进程，不是 `WebviewWindowBuilder`。空路径在新窗口命令里也判一次。加/改命令要连带改 `02`、`04`、`10` 和命令总数 |
| `src-tauri/src/proc.rs` | `02` `06` `07` | **跑外部程序的那一层**（2026-09-25 从 `slidev.rs` 抽出来——pandoc 导出也要跑外部程序，不该让「导出」依赖「有 Slidev 那个文件」）：`split_command`（⚠️ **只按空白分词**，不管引号）、`command_or_default`、`background_command` / `hide_console_window`（Windows 统一 `CREATE_NO_WINDOW`，避免 Git、系统信息、Pandoc、更新器闪 cmd 黑框）、`spawn_retrying`（⚠️ `ETXTBSY` 等一下再试，见 `docs/06` §3.9；并兜底设置无窗标志）、`run_capture(program, args, RunOpts)`（`process_group(0)` 起、可选喂 stdin、带超时，超时**杀整个进程组**）、`Ran` 四档、`kill_group`。⚠️ **`NoProgram` 单独一档**：「没装」和「跑砸了」是两件事，判据不同（前者给安装指引，后者把报错原文端出来）。⚠️ 任何运行期子进程都必须从 `background_command` 起；写单测的假命令**必须是真脚本文件**：`sh -c '…'` 和 `printf` 都会被 `split_command` 拆坏 |
| `src-tauri/src/pandoc.rs` | `02` `05` `06` `10` | **借系统里那个 pandoc 导出格式表所声明的格式**（当前十种，含自定义导出器可用的 MediaWiki / reStructuredText / Textile）。⚠️ Nota **不自带也不下载**它——只探测；⚠️ **不存路径**，每次现探；⚠️ 正文走 **stdin**、`cwd` 与 `--resource-path` 都指向文档目录，**不往用户目录里写中间文件**；⚠️ PDF 还要一个排版引擎，没找到**不等于**出不了 PDF；⚠️ 子进程补 UTF-8 环境并扫描成功时的 `WARNING` |
| `src-tauri/src/pandoc_format.rs` | `02` `05` `06` `10` | **Ten-format Pandoc vocabulary**: `Format`, `from_id`, `to`, `id`, `extension`, `display_name`, `ALL`, `FormatInfo`, and `format_table()`. MediaWiki, reStructuredText, and Textile are shared with custom exporters. This is the only format table: menu ids, `pandoc --to=`, and output extensions must stay aligned. |
| `src-tauri/src/settings/export.rs` | `02` `03` `04` `06` | **`[export]` 设置**：默认目录、全局导出后定位、共享 Pandoc 参数与 `custom_exporters`。自定义项保存 id / 名称 / 底层格式 / 自身参数 / 样式文件 / 定位开关；字段缺失补九种默认模板，显式空数组保留“全部删除”。旧设置缺字段可读，且有 Rust 单测 |
| `src-tauri/src/settings_import.rs` | `02` `04` `14` | Settings package inspection and transactional import: archive path allowlists, size limits, sensitive-item policy, staging, backups and rollback |
| `src-tauri/src/distribution_profile.rs` | `01` `02` `14` | Compile-time Distribution Profile identity and defaults generated by `build.rs`; official and organization builds share this path |
| `src-tauri/src/distribution_bootstrap.rs` | `01` `02` `14` | First-run bundled extension installation and organization extension defaults; package validation remains authoritative |
| `src-tauri/src/commands/distribution.rs` | `02` `04` `14` | Distribution onboarding, branding and legal resource commands with locale fallback |
| `src-tauri/src/pandoc_probe.rs` | `02` `05` `06` `10` | pandoc 的**探测那一半**（2026-09-29 从 `pandoc.rs` 拆出，那一份当时 836 行）：`ProbeState`（`Ready`/`Missing`/`Unknown`，kebab-case 过 IPC）· `PandocProbe` · `probe()` · `find_engine()` · `装好了那句` · `tail_of`/`first_line`。⚠️ 拆的线是「**这台机器现在能不能用／真的去转一份文档**」——探测不碰文档（唯一输入是命令名），导出不判断装没装（把结论当既成事实），连失败通道都不同。⚠️ **探测结论不存盘**（`pandoc.rs` 文件头那条"存的是探测结论，不是路径"讲的是设置项那一侧）。⚠️ 名字在 `pandoc.rs` 里**原样转出**，`commands/pandoc.rs` 的路径没变；⚠️ 那 7 条探测/找引擎用例**仍留在 `pandoc.rs` 的 `mod tests`**（它们用的假 `pandoc` 助手在那边），拆家时只搬代码没搬用例 |
| `src-tauri/src/pdf_print.rs` | `02` `05` `06` `10` | **Nota 自带的 PDF 排版与 Linux 系统打印**，**只有 Linux 有**。静默排版仍可用 WebKitGTK 的 `Print to File` 后端；系统打印先生成 PDF，再优先调用独立的 GTK4 helper，失败后走 XDG `org.freedesktop.portal.Print`。GNOME 使用 GTK4 portal，KDE 跟随 Plasma；两者都不可用时明确报错，**不再回退 WebKitGTK/GTK3 对话框**。⚠️ WebKitGTK 2.52 没有 PDF API；静默打印的 `PrintSettings` 必须同时设 `printer` 与 `output-uri`，窗口只 `realize()` 不 `show()` |
| `src-tauri/src/gtk4_dialogs.rs` | `02` `06` | **GTK4 次级对话框 helper 的父进程接口**：定位同目录的 `nota-gtk4-dialogs`，用临时 JSON 请求文件调用文件选择或打印子命令，回收 JSON 结果。⚠️ GTK3 主进程不能同时初始化 GTK4，因此必须走独立进程；helper 缺失或失败时由调用方决定是否退回 XDG portal |
| `src-tauri/src/bin/nota-gtk4-dialogs.rs` | `02` `06` | **GTK4 次级对话框的平台选择器**：Linux 转交 `gtk4_dialogs_helper.rs`，Windows 保留一个有效但不执行的入口。GTK4 实现只处理 `file` 与 `print` 两个子命令；不得在这里加载编辑器状态或插件 |
| `src-tauri/src/pdf_render.rs` | `02` `05` `06` `10` | **HTML → PDF 外部渲染链**：依次探测 Chromium 系、WeasyPrint、wkhtmltopdf，再回落 Linux `pdf_print.rs`。Linux 候选同时包含 PATH 命令与 `/opt/google/chrome/chrome`、`/opt/microsoft/msedge/msedge` 等常见绝对安装路径；临时 HTML 与浏览器 profile 由 RAII 整目录清理 |
| `src-tauri/src/format_keys.rs` | `01` `02` `04` `06` `07` `10` | **`Ctrl+B` / `Ctrl+I` 的遗留 GTK 事件桥**（2026-09-28 新增，BUG-49 排查产物）：捕获相位的 `GtkEventControllerKey` 仍保留并把按键发到 `nota:format-key`。⚠️ 当前快捷键正确性由前端 `ui/useMenus.ts` 的完整判据决定；不要再把旧结论“WebKitGTK 在 DOM 前吃掉按键”写成当前事实。是否删除这层桥仍需连同 `lib.rs`、事件频道与测试一起决定 |
| `src-tauri/src/commands/pandoc.rs` | `02` `04` `05` | `nota_pandoc_probe` / `nota_pandoc_export` 两条。⚠️ 两条都**异步**（探测要起进程、导出最长 180 秒，走 `spawn_blocking`）——同步命令跑在主线程上，在里面等就是冻界面。⚠️ PDF **两条路**（用户 2026-09-25 定：两条都留、pandoc 优先）：pandoc 失败且 `pdf_print::available()` 时改走自带那套；返回值 `route` 说明这次走的哪条、`note` 是给用户看的中文。⚠️ **提示条是纯文本**，`note` 里不许出现 `**强调**`（会原样显示）。⚠️ `一句话()` 摘要时**跳过以冒号结尾的标题行**——本仓报错是「结论行 + 换行 + 病因」，只取第一行会得到「pandoc 没能生成 PDF：」这种**半句空的**提示语 |
| `src-tauri/src/devserver.rs` | `02` `11` `12` | **开发服务器的通用机制**（2026-09-25 从 `slidev.rs` 提出来——Slidev 那天起是一个**拓展**，而"挑端口、写入口、起进程、杀进程组、探活"任何"预览当前文档"的拓展都要用）：`挑端口` / `写入口` / `起` / **等到端口通**（默认 180 秒）/ `收摊`。⚠️ **能力放行的是清单里那一条命令**：程序名与参数模板写在 `plugin.toml` 的 `[devserver]` 段、随插件过签名校验，`start` **不收 `cmd` 参数**——这条边界要同批写进 `12`（⚠️ 它挡的是"偷偷起别的进程"，**不是沙箱**）。⚠️ `start` **会阻塞**，与它的前身故意相反（前身由同步命令调着，等就是冻界面）——这条差别改这里就要改 `12` 与 `13` 的 `nota.devserver` 一节。⚠️ 2026-09-26 破 1000 行，**探测那一半拆去了 `devserver/probe.rs`**（`probe` / `Probe` / `ProbeState` 仍从这个文件 `pub use` 转发，对外路径没变） |
| `src-tauri/src/devserver/probe.rs` | `02` `11` `12` | **探测那一半**（2026-09-26 从 `devserver.rs` 拆出，当时 1039 行）：`探`（装没装，不联网、不起服务器）/ `marker_installed`（项目根及各层父目录里有没有那个标记）/ `need` 那条"**这份文档还缺什么**"（`need_found`）——⚠️ **纯函数，不留状态、不起会话**。⚠️ `need` 的口径（相对路径、往上找、非法路径一律不回答）要在 `13` §13.3b 与 `02` 里说清；`need_found` **三档**（没问 `nil` / 有 / 没有），⚠️ 别当布尔用——插件那边靠这一格分辨两句话（`11`） |
| `src-tauri/src/lua/api/i18n.rs` | `13` `11` `12` | `nota.i18n`（2026-09-25）：`app_lang` / `lang` / `ok` / `text(key)`，**不需要任何能力**。⚠️ 两条口径改这里就要同批改 `13` §12 与 `11` §2.4：**`ok` 只看清单里有没有这门语言**（文件缺失退化成"全是原文"，不算不支持）、**缺键给 `nil`**（插件的 `or 原文` 接住）。⚠️ 保留键 `name` 覆盖清单里的 `name`、**不覆盖 id** |
| `src-tauri/src/lua/api/devserver.rs` | `13` `12` `11` | `nota.devserver`（2026-09-25，需 `process.devserver`）：`probe` / `start` / `status` / `open_in_browser` / `log` / `stop`。⚠️ 是**通用机制**不是给某个插件的后门；⚠️ 面板里 `kind = "frame"` 的地址**由宿主填**（`填_frame`，只指向插件自己那场会话）——这一条要同批写进 `13` 的 §8.5 |
| `src-tauri/src/lua/api/unified_diff.rs` | `13` `11` | `nota.diff.parse_unified`（2026-09-25）：**unified diff** 的解析，输出与 `kind = "diff"` 同形状。⚠️ 与 `diff.rs` 的改动块**不是一个格式**；三条规矩（只为 `diff --git` 段落认 `---`/`+++`、上下文行不画、路径靠 `-c core.quotePath=false`）改这里就要改 `13` §11 |
| `src-tauri/src/native_menu.rs` | `01` `02` `04` | 可选的系统原生菜单：默认 Nota 自绘，外观设置可切系统；macOS 使用顶端应用菜单，Windows/Linux 交给窗口系统/GTK。空树卸载，创建失败回退自绘。⚠️ 这里没有菜单定义，树由前端推来 |
| `src-tauri/src/text_encoding.rs` | `02` `03` | **文件编码**（2026-10-16 新建，2026-11-01 接入 `Document`）：BOM → 合法 UTF-8 → `chardetng`；文档保存规范化编码名，打开/重载自动探测，保存按原编码写回。UTF-16 显式生成 code unit 与 BOM。 |
| `src-tauri/src/themes.rs` | `02` `03` `08` | 文档主题的发现与读盘。⛔ **不随包内置外部编辑器主题**（版权），但允许用户导入本机 Typora 主题。传统目录和 Typora 集合清单都参与发现；CSS 在读取时展开 import、内联资源。⚠️ `check_id` 是安全边界，`ui_styles.rs` 复用 |
| `src-tauri/src/ui_styles.rs` | `02` `03` `04` `08` | **界面风格的发现与读盘**，与 `themes.rs` 并行：安装包只列 Adwaita，其余通过 `~/.config/nota/themes/ui/` 安装；自动匹配系统桌面主题已移除。⚠️ 不限域；用户 CSS 原样注入前交给 `theme_assets.rs` 内联相对图标/字体资源。内置档没有独立 CSS 文件；Yaru、CDE 等外置主题不登记 |
| `src-tauri/src/theme_assets.rs` | `02` `08` | **主题相对资源内联**（2026-10-17）：`url()` 相对 CSS 文件解析，支持图标与字体等扩展为 data URI；只读主题根内，失败单条跳过 |
| `src-tauri/src/commands/ui_style.rs` | `02` `04` `08` | `nota_ui_styles` / `nota_ui_style_css` / `nota_ui_styles_open_dir` 三条（2026-09-26）。⚠️ 与 `commands/theme.rs` 同一套口径：**入参是 id 不是路径**、最后那条**连"打开"一起做完**（`plugin-opener`，绕开 ACL / BUG-27）、目录**用到时才建** |
| `src-tauri/src/cups.rs` | `02` `04` `06` | **最小 CUPS/IPP 客户端**：Unix socket 上执行 `CUPS-Get-Printers` / `CUPS-Get-Default` / `Print-Job`。⚠️ 不依赖 `lpstat` / `lp`；PDF 必须经过 CUPS 驱动链，不能发 raw PDF；发送完不要 `shutdown(Write)`。 |
| `src-tauri/src/print_job.rs` | `02` `04` `06` | **应用内打印**：把 CUPS/IPP 结果转成打印环境；PDF 预览仍静默印＋poppler；`系统打印()` 起系统对话框；`投递()` 走 `cups.rs`。⚠️ 预览与投递同一份 PDF，poppler 只调用不打包。 |
| `src-tauri/src/commands/print.rs` | `02` `04` | 打印接线：`supported` / `printers` / `prepare` / `system` / `send`。⚠️ `prepare` 与 `system` 必须 `async`。 |
| `src-tauri/src/commands/export.rs` | `01` `02` `04` `10` | 导出与打印的 **IO 那半**（2026-09-24）：**四条**——`nota_export_write`（写一段文本到指定路径）／`nota_export_write_bytes`（**二进制**：前端先 base64、宿主解码再写，分享卡存 PNG 走它）／`nota_export_reveal`（在文件管理器里定位）／`nota_export_print`（写成 HTML → 交给系统默认程序）。⚠️ 2026-09-27 第九遍重数时这四条才第一次凑齐（`_write_bytes` 上线起就没进过表）。⚠️ **这一层不认识 Markdown 也不认识 HTML**——生成在前端（`editor/export.ts`），搬过来就是把渲染引擎实现两遍。⚠️ 打印落点跟**文档自己的目录**（相对路径的图片才解析得对），固定名 `.nota-print.html`、点号开头默认隐藏；⚠️ 打印**不是** `window.print()`（WebKitGTK 上点不出来、也不是同步返回），如实把"交给系统、在那边按 Ctrl+P"两步都告诉用户。📌 **2026-10-16（朋友清单第 14 条「『打印』功能绑定浏览器而非使用默认打开方式」）**：Windows 那一支改走 `ShellExecuteW(…, "print", …)`——那是**"打印"这个动词**，系统直接弹它自己的打印对话框；动词没注册才退回"打开"。⚠️ **别的平台没有等价物**（`xdg-open` 没有 print 动词），Linux / macOS 那支 `cfg` 后**恒 `false`**，行为一个字没变。⚠️ 两条口径一起守：**用系统自己的打印对话框**（分页、双面、页码范围白拿，见 `docs/04` 快捷键那栏）＋**不引第三方打印组件**（理由在 `docs/07` 第 122 项） |
| `src-tauri/src/commands/image.rs` | `02` `04` `10` | **`nota_image_place` ＋ `nota_image_data_url`**：前者落图并返回 Markdown 地址；后者给编辑区显示本地图片，限制 32MB、只读主目录/文档/桌面/下载，返回 data URL。文档目录与规则仍从宿主拿，重活走 `spawn_blocking`。 |
| `src-tauri/src/commands/image_upload.rs` | `02` `04` `10` | 「上传图片」那三条命令 ＋ **手动与自动两条路共用的那一次上传**（2026-09-26）：`nota_image_upload_get` / `_set` / `_one`。⚠️ **三道闸缺一不可**（`enabled` / `auto` / 文档 front matter 里的 `nota-auto-upload`），少一道就是「没传」——而「没传」必须**什么都不发生**。⚠️ **网络图片永远不自动上传**（没有开关）：自动去取别人的地址 = 替用户访问一个第三方；手动勾选时才走 `remote_field`。⚠️ **上传失败绝不能把图弄丢**：自动那条路在 `place` **之后**跑（成功才换 `src`），手动那条**反过来**（先传、失败才 `place`）——两条方向不同、结果一样：**文档里总有一条能用的地址**。⚠️ 配置**每次都从盘上读**、不进 `AppState`（它小、用户会手改、缓存要多一把新锁） |
| `src-tauri/src/image.rs` | `02` `03` `10` | **插入图片那一整块的分发点**（2026-09-26 新增，同日沿职责拆成四份）：本文件只放**类型**（`来源` / `规则` / `计划` / `做了` / `结果`）与常量（`认得的后缀`），实现分在 `image/address.rs` / `image/target.rs` / `image/plan.rs`，用例在 `image/tests.rs`。⚠️ 下面那几行 `pub use` 让**对外路径照旧**（`crate::image::放置` 这种），所以拆的时候一个调用点都没改。⚠️ **三条口径写在本文件头，子文件里不许抄第二份**：`prefer_relative` 只朝一个方向动（绝对→相对）、同内容不重复写、`apply_to_remote` 默认关（联网动作要用户显式同意）。⚠️ 本文件**不放实现** |
| `src-tauri/src/image/address.rs` | `02` `10` | 地址算术：`是网络地址`（只认 http/https，不认 `data:`）、`转义地址`（**只**动 空格/`"`/`<`/`>`/`` ` ``，本地路径另加 `?` `#` 与**落单的** `%`——`%20` 里的 `%` 再转一次会得到 `%2520`，那是把好地址改坏）、`相对路径`（一律 `/` 分隔）、`加点点斜杠`、`规则适用`。⚠️ 纯粹字符串活：**不碰磁盘、不读设置、不联网** |
| `src-tauri/src/image/target.rs` | `02` `03` `10` | 落点与文件名：`目标目录`（五个插入动作各自的目录；**四个复制动作都要文档存过盘**，没存过就**报错不猜**）＋ `定名`（同内容复用、不同内容加 `-1`）。⚠️ 「指定路径」是相对路径时按**文档目录**算，不按进程工作目录 |
| `src-tauri/src/image/plan.rs` | `02` `10` | 算计划 ＋ 落地：`算计划` 是**纯函数**（不碰磁盘、不联网，所以能逐条测），`落地` 执行它，下载走**注进来的** `取网络`——只有 `放置` 把它接成真网络。⚠️ **本模块唯一碰网络的地方是 `取网络字节`**：`http://` 放行（与 `lua/api/http.rs` 的 https-only **故意相反**——文档里的图片地址是用户自己写的，网上大量老图就是明文 http），有上限（16 MiB）、有超时（30 秒）、不跟认证头 |
| `src-tauri/src/image/tests.rs` | `02` | 上面这一块的用例（**26** 条，含 1 条直接调私有函数的；2026-09-26 第二批又加了一条）。⚠️ **按功能分组、不按子模块分组**：多数用例走的是"算计划 ＋ 落地"这一整条路，硬切开反而测不到接口之间那一段。⚠️ 只直接调了一条私有函数（`从地址猜名字`，为此是 `pub(super)`），其余一律走公开接口 |
| `src-tauri/src/upload.rs` | `02` `03` `10` | **「这张图送到用户自己填的那台服务器上」的算式与设置**（2026-09-26 新增）：`上传设置`（八个字段）· `上传方法`（`post` = multipart / `put` = 裸字节）· `解析请求头`（一行一条，`自己算的头不许用户写`）· `多部件体_文件` / `多部件体_表单`（**自己拼的**，不开 `ureq` 的 `multipart` feature——那会把 `mime_guess` 与 `getrandom` 拖进依赖树）· `从响应取地址`（按点路径取，取出来不是地址就不写进文档）· `前件里的键`（`nota-auto-upload`，**必须是一个完整的键**，不带点不带嵌套）。⚠️ **不预设任何服务商**：这一支里没有 `smms` / `picgo` / `imgur` / `oss` / `cos` 这些名字，一个都没有，测试里钉着这件事——预设一张表等于把"这条数据会发给谁"藏进一次下拉选择里，而且那张表得跟着各家 API 改版维护。⚠️ 配置在 `~/.config/nota/image-upload.toml`，**0600 建、目录 0700**（`OpenOptions::mode`，不是"先建再 chmod"——那中间有一个窗口），**不许并进 `settings.toml`**。⚠️ 与 `lua/api/http.rs` 的 https-only **故意相反**：这里 `http://` 放行 |
| `src-tauri/src/upload/net.rs` | `02` `10` | 真把请求发出去：**`upload` 这一块里唯一碰网络的地方**。算式全在 `upload.rs`（纯函数），这里只做三件事——把算式的结果塞进一个 ureq 请求、发出去、把响应体交给 `从响应取地址`。⚠️ 三条底线与 `lua/api/http.rs` 相同：**有超时、有响应体大小上限、不跟着跳到别的域**（上限比 `image/plan.rs` 的下载上限大一倍，理由不同：那张图要进文档，这张是用户自己选的要发到自家服务器）。⚠️ **请求头里的 token 只进请求、不进任何一句话**：每一处错误文案都只带地址与服务端的回话，绝不拼请求头——否则一次失败就把用户的密钥印在提示条上、日志里、以及他贴给别人看的截图里 |
| `src-tauri/src/upload/tests.rs` | `02` | 上面这一块的用例（**28 条**），含 `不预设任何服务商`（钉住那件事）与 `设置文件是_0600`（权限）两条。⚠️ 起真服务器的那几条用的是 `std::net::TcpListener` 手写的假图床（读请求、抄下发回来），**没有引任何 HTTP 测试依赖** |
| `src-tauri/src/plugin/mod.rs` | `01` `02` `11` | 宿主的发现/加载/派发/卸载流程。⚠️「声明是状态 → 拉」的判据写在 `panels()` 的文档注释里，`05` §5.3 与 `07` BUG-13 引它，**三处要一起改**。⚠️ 2026-09-25 起还管**装 / 卸 / 停用 / 信任**（`装` / `装_检查完再搬` / `装_记账并加载` / `卸` / `信` / `信任表`）——那套流程的口径在 `11` §1.6，**改一处要连带改那一节**（它是对外的契约，不只是内部实现）。⚠️ 2026-09-26 起 `PluginPanel` 多一格 **`live`**，`跟着动的面板()` 是心跳**唯一**的读侧——改它要连带改 `heartbeat.rs` 与 `12` §4.6。📌 2026-11-01 起 `set_extensions_enabled()` 管全局停机：保留 `Installed` 单项账本，关闭时真丢 Lua 状态，重开按账本恢复 |
| `src-tauri/src/plugin/watch.rs` | `04` `06` `11` `12` | **Lua 拓展自刷新**（2026-11-01）：只有开发者模式和 `general.lua_hot_reload` 同时开启才运行；监听 `.lua` / `plugin.toml`，防抖后事务式重载。失败保留旧 Lua 状态并发错误事件。 |
| `src-tauri/src/plugin/types.rs` | `03` `05` `11` | **插件对外声明的形状**（2026-09-29 从 `mod.rs` 拆出，那一份当时 819 行）：`PluginInfo` / `信任记录` / `PluginPanel` / `PluginMenuItem` / `PluginPrompt` / `ReviewKind` / `ReviewAction` / `ReviewState`。⚠️ 拆的线是「**说给别人的形状**（字段名要穿过 IPC，`serde` 那一串属性就是为这来的）／宿主自己的动作」——`REG_PANELS` / `REG_MENUS` / `EVENT_*` 那几条常量**留在 `mod.rs`**，它们也是"两处要说同一个字符串"，但那是宿主两边的事。⚠️ `mod.rs` 里 `pub use types::*;` 转出，所以 `crate::plugin::PluginInfo` 这类老路径一个字没变。⚠️ 改这里的字段名**不是**改一个 Rust 结构那么大：前端（`bridge/types.ts` / `ui/panel-nodes.ts` / `ui/plugin-prompt.ts`）与插件作者写的 Lua 都按这些名字说话，改一次要**两处同批** |
| `src-tauri/src/plugin/manifest.rs` | `03` `11` `12` | 清单格式与**能力表**是插件的对外契约。⚠️ `find_manifests` **跳过点开头的目录**（`plugin/mod.rs::装` 的临时目录 `.装到一半-<pid>` 就在插件目录里，不跳的话一个半路死掉的安装会在下次启动变成一个幽灵插件） |
| `src-tauri/src/plugin/trust.rs` | `02` `03` `11` | TOFU trust store: `TrustedKey` and `TrustStore` (`contains`, `entries`, `insert`, `insert_memory`, `today`, `civil_date`). Verification proves package integrity; this store answers who signed it. The package module re-exports these types so `package::TrustStore::load()` remains the shared path. Persistence and trust rules are described in `03` section 7.6. |
| `src-tauri/src/plugin/install.rs` | `02` `11` | **装 / 卸 / 停用 / 信任**（2026-09-25 从 `mod.rs` 拆出，那边当时 938 行）：`impl PluginHost` 的那几段 ＋ `在用户目录里` / `把包写进` / `搬进落点` 三个自由函数（➕ 4 条用例钉回滚）。⚠️ **对外的口径在 `11` §1.6**（硬拒只有一条、未知签名者也装得进来、停用 = 真卸载），改流程要连带改那一节；⚠️ `搬进落点` 的顺序（旧挪开 → 新的进 → 删旧 → 失败挪回）**不许简化成"先删再搬"**，理由在它的文档注释里 |
| `src-tauri/src/plugin/package.rs` | `02` `06` `11` | `.nota-plugin` unpacking and signature verification. The digest algorithm also exists in `tools/pack-plugin.py`; algorithm or packaging constant changes must update both implementations and `11` section 1.6.2. |
| `src-tauri/src/plugin/installed.rs` | `02` `03` `11` | 已装清单（`$XDG_CONFIG_HOME/nota/plugins.toml`）：开关、来路（验签结论 + 指纹 + **公钥**）。⚠️ `没记过时开不开()` = `cfg!(debug_assertions)`：**删掉这个文件 = 恢复出厂**，而两档构建的"出厂"不一样（`11` §1.6.8）。⚠️ 存公钥不存指纹，理由在字段注释里 |
| `src-tauri/src/plugin/export.rs` | `02` `07` `11` | **把一个已装插件打回成 `.nota-plugin` 包**（2026-09-27 新增，323 行）：`PluginHost::导出`／`导出默认名`。⚠️ 与 `package.rs` 那句「包是只读的」**不冲突**——那条管**造包**（作者侧、要私钥）；这条管**把磁盘上已有的那份原样收拢**，一个字节都不签。⚠️ 包里**没有**插件设置与插件数据（它们本来就不在插件目录里，见 `paths.rs`）。用途：内置插件卸不掉，导出是把它拷出去改的唯一一条路 |
| `src-tauri/src/plugin/settings_decl.rs` | `02` `11` `13` | **`[[settings]]` 那一格：插件声明、宿主画**（2026-10-04 从 `manifest.rs` 拆出，391 行）：`SettingDecl` ／ `check_settings()`（五条硬规矩）／ `夹紧()` ＋ `小数位()`。⚠️ **它是插件设置"两个写者"那条契约的宿主半边**（另一个写者是插件自己，`lua/api/settings.rs`）：`11` §2.5 写作者怎么声明、`13` §10.1 写两个写者之间的三条纪律、`03` 那张文件表写落盘位置——**三处要说同一件事**。⚠️ 现在只有 `range` 一种控件；加下一种要动的六处列在 `11` §2.5。⚠️ 写了 `[[settings]]` **必须**同时申请 `settings.own`（反方向不报） |
| `src-tauri/src/lua/mod.rs` | `01` `12` | 一插件一状态、沙箱边界画在哪。⚠️ 2026-09-27 加 `装require`（插件多文件）之后 909 行——差一点就顶线，所以 `require` 那一组用例搬去了下面那份 |
| `src-tauri/src/lua/require_tests.rs` | `01` `12` | `require` 那一组用例（2026-09-27 从 `mod.rs` 的 `mod tests` 里搬出来，**只搬行数不搬内容**）：两种模块写法、只求值一次、`nil`→`true`、名字校验、软链逃逸、循环依赖、找不到、以及「补 `require` ≠ 把 `package` 装回来」。⚠️ 它**往临时目录里写文件**造模块，一条一目录 |
| `src-tauri/src/lua/tests.rs` | `01` `12` | `lua/mod.rs` 那一组用例（**7** 条，2026-09-29 从 `mod.rs` 的 `mod tests` 里搬出来，**只搬行数不搬内容**——那一份当时 913 行，过了 §4 那条 800）：沙箱（BUG-10 的回归，把"必须在"与"必须不在"两半都钉住）· 内置插件能不能被 `Lua` 编译（扫 `plugins/` 里真插件，**该插件目录下每一份 `.lua`**）· **多文件插件的 `require` 链真的跑得通**（2026-09-29 加：用宿主那个 `装require` 把每个兄弟模块求一次值）· 能力白名单（不许有 `io`/`os`/`package`/`debug`、跑不了 `os.execute`）。⚠️ 与 `require_tests.rs` 是**两拨**，互不相干。⚠️ 插件那两条是**分层的**：前一条只编译不执行，后一条才跑 `require`，别合并 |
| `src-tauri/src/lua/api/ui/tests.rs` | `01` `12` | `lua/api/ui.rs` 那一组用例（**20** 条，2026-09-29 从 `ui.rs` 的 `mod tests` 里搬出来）：通知层级归一化 · 面板/菜单注册与读回（BUG-13 的回归）· `prompt` 两个字段 · 面板内容剥成 JSON 的三条上限与截断。⚠️ 它是 `ui` 的**子模块**（`lua/api/ui/tests.rs`），不是同级文件——这一组用到 `normalise_level` / `截断` / 三个上限这些**私有项**，改成同级就得放宽可见性 |
| `src-tauri/src/dev_bridge.rs` | `01` `02` `03` `05` `07A` | Authenticated Host Control: Argon2 password, IP/CIDR whitelist, session expiry/revocation, JSON/Host validation, reload and document methods, WebView command forwarding, real preview rendering and bounded editor input playback. |
| `src-tauri/src/dev_bridge/security.rs` | `02` `03` `07A` | Pure password hashing, CIDR matching, whitelist normalization and listener bind policy; unit tested without constructing Tauri state. |
| `src-tauri/src/dev_bridge/input.rs` | `02` `05` | Pure `input.play` validation for action count, supported action types and text budget. |
| `src-tauri/src/commands/dev_bridge.rs` | `02` `04` `07A` | Five bridge lifecycle/response commands. Enable requires developer mode and saves the listener configuration only after validation. |
| `src-tauri/src/mcp/mod.rs` | `01` `02` `07A` | Private module gate only. The public MCP server and socket transport were removed; internal document tools remain for Host Control. |
| `src-tauri/src/mcp/host.rs` | `02` | Testable live-document host abstraction reused by authenticated Host Control. |
| `src-tauri/src/mcp/tools.rs` | `02` `07A` | Five internal document operations reused by `documents.*` Host Control methods. |
| `src/ui/DeveloperBridgeDialog.tsx` | `02` `04` `07A` | Five-stage randomized bridge warning, credential/whitelist form and runtime status row. |
| `src/ui/useDevBridgeHost.ts` | `02` `05` | WebView command forwarding, real `exportHtml` preview rendering and authenticated editor input playback for Host Control. |
| `src/ui/devBridgeInput.ts` | `02` `05` | Bounded DevKit input action player: native text insertion, keyboard and shortcut dispatch, waits, clicks, editor commands and cancellation. Screen capture is excluded. |
| `src/ui/devBridgeInputTypes.ts` | `02` `05` | Editor handle contract used by the authenticated DevKit input player. |
| `src/ui/devBridgeRecording.ts` | `01` `02` `03` `05` `07A` | Captures trusted editor text, composition commits, keys and shortcuts into a bounded playback-compatible action script; ignores synthetic playback events and records pauses. |
| `src/styles/developer-bridge.css` | `04` | Developer bridge warning dialog, randomized keypad, credential form and runtime status styles. |
| `src-tauri/src/lua/api/mod.rs` | `12` `13` | 能力→子表的装配规则 |
| `src-tauri/src/lua/api/ai.rs` | `13` `11` `10` | `nota.ai` 的 append-only Markdown format context. It exposes only extension notes; protected system instructions are not readable. |
| `src-tauri/src/lua/api/document.rs` | `13` `05` | `nota.document` 的成员。⚠️ 2026-09-26 多了 **`stats()`**（`chars` / `lines` / `clock_ms`），2026-09-27 又多了 **`words`**（字/词数，写作统计改读它）：它是写作统计**唯一**的原料，也是沙箱里唯一拿得到的时间（不给 `os`——那等于同时给出 `os.exit` 与 `os.execute`）。改它要连带改 `13` §5.1 **与 `plugins/stats/main.lua`** |
| `src-tauri/src/lua/api/fs.rs` | `13` | 工作区内的路径裁决是安全边界 |
| `src-tauri/src/lua/api/git.rs` | `13` `11` | ⚠️ 两类失败的区分（调用错误 vs 环境不具备）写在 `13` |
| `src-tauri/src/lua/api/ui.rs` | `13` `04` `02` `05` `11` | ⚠️ 2026-09-22 起**不再是「三个方法都发事件」**：`notify` 推事件，`register_panel`/`register_menu` 写 registry 供宿主拉。改这里要连带读侧（`plugin/mod.rs`）与 `11` 的插件作者文档。⚠️ 2026-09-24 起 `register_panel` 多了 `render`（面板 DSL 的入口，形状定义在前端 `ui/panel-nodes.ts`）、`register_menu` 多了 `prompt`。⚠️ 2026-09-26 起 `register_panel` 还多了 **`live`**（面板心跳：宿主每秒喊一次「该重拉了」）——改它要连带改 `heartbeat.rs`、`13` §8.2、`11`、`12` §4.6 |
| `src-tauri/src/lua/api/http.rs` | `13` `12` `02` `06` | **`nota.http`**（2026-09-24 落地，backlog 第 12 项）：ureq 3.4.0 + rustls，**阻塞**所以整条命令走 `spawn_blocking`。⚠️ 四条对外口径改任一条都要同步文档：`https` 随便 / `http` **只放行回环**（`检查地址`，按**主机名**判）、**4xx/5xx 不是错误**（`http_status_as_error(false)`）、返回 `{code, text}` 且**能解析时另给 `json`**（`json_to_lua`，数组下标**从 1 起**）、`timeout_ms` 默认 30s/上限 180s（超了截断不报错）。⚠️ `写了_content_type` 那条防的是**重复 content-type 头**（`Request::builder().header()` 是追加）。⚠️ **2026-10-04 加 `stream`**（`docs/07` 第 58 项，流式）：读一块交一块，**绝不把半个汉字交出去**（`切出完整段`），回调返回 `false` 才算中断（结果表上才有 `aborted`），函数**自己回来以后**再给结果表 `{ok, code, text, json, chunks=N}`。推给面板那条**推送**通道为什么必须存在（拉那条路被锁挡住）见 `lua/api/ui.rs::实时表` |
| `src-tauri/src/lua/api/http/tests.rs` | `13` `12` `02` `06` | `http.rs` 的用例（跟着主文件走）。⚠️ 钉的那几条里最要紧的是 **`流式的每一块都不切半个汉字`**：sink 的"攒够一段完整 UTF-8 再交出去"是流式那条路上**唯一**没法在 Lua 侧验的事（`tools/ai-stream-test.lua` 那种桩宿主是插件自己按字符切的，验不到宿主那一侧） |
| `src-tauri/src/lua/api/json.rs` | `13` `11` | **`nota.json`**（2026-10-04 加，第 58 项那一批的副产品）：`decode(text)`——**不需要任何能力**的纯解码表（与 `diff` / `time` / `i18n` 同类）。⚠️ **成功给一个值、失败给 `nil, "原因"`**（不是抛）；传表或布尔**抛**（那是作者把参数写错了，属另一条失败通道）。⚠️ 加它的理由：宿主本来就在把 JSON 变成 Lua 表（`http.rs::json_to_lua`），插件再自己写一个解码器等于同一件事写两遍，而**手写的那一份坏了不会有人发现**。⚠️ 只解不编（`encode` 没做）：插件要往外发 JSON 时用的是"表体当 JSON 发"那条路 |
| `src-tauri/src/lua/api/settings.rs` | `13` `12` `07` | **`nota.settings`**（2026-09-24 落地，backlog 第 13 项）：一个插件一个**明文** TOML，`~/.config/nota/plugin-settings/<id>.toml`，文件 0600 / 目录 0700。⚠️ **明文是决定不是欠账**，理由在 `12` §4.5，**不要把它"修"成加密**。⚠️ 键名只认 ASCII 字母数字下划线且不含点、`set(k, nil)` 是删除、每次 `set` 立刻落盘 |
| `src-tauri/src/lua/api/time.rs` | `13` `11` `12` | **`nota.time`**（2026-09-27 新增，211 行 / 4 条用例）：`now()` 一次给**一整套**（`now_ms` / `day_start_ms` / `ymd` / 六个数字 / `wday` / `tz_offset_min`）。⚠️ **不需要任何能力**（判据同 `diff` / `i18n`：只报系统时钟）。⚠️ **必须是本地日期**：这个值会画进**分享图**，UTC 在东八区凌晨 0～8 点差一天。⚠️ **一次调用＝一个瞬间**是整件事的判据（分成几个入口会让插件跨零点拿到自相矛盾的两套值）。⚠️ 用例**钉不变量不钉具体值**（钉死了就把测试绑在这台机器的时区上），`本地零点毫秒` 抽成泛型就是为了能用 `FixedOffset` 写断言 |
| `src-tauri/src/lua/api/data.rs` | `13` `11` `12` | **`nota.data`**（2026-09-27 新增，370 行 / 5 条用例，需 `data.own`）。⚠️ **它是第三块能碰磁盘的地方**，与 `fs.*`（围用户工作区）、`settings.own`（围自己的设置文件）互相独立——这一条围的是**插件自己的数据目录**。⚠️ **`名字合法吗` 那条用例是安全用例不是格式用例**（名字是插件给的，拿它拼路径就是任意路径写入口），所以 `../x` / `a/b` / `/etc/passwd` / 中文名逐个钉住。⚠️ **读不出来要报错、读不到给 `nil`**——合并成一种就会把坏账当成新的一天 |
| `src-tauri/src/lua/api/diff.rs` | `13` `11` `12` `07` `06` | **`nota.diff`**（2026-09-24 新增，487 行 / 13 条用例）：**改动块**（`` ```nota-diff `` 围栏、`-` 原文 / `+` 新话）的解析与应用，纯函数、**不需要任何能力**（`build()` 只做包装，核心的 `解析`/`应用` 不认识 Lua，所以能被单测按住）。⚠️ **契约改一处要改三处**：本文件 ＋ `plugins/ai/main.lua` 的 `SYSTEM_PROMPT` ＋ `13` §11。⚠️ 三条不许松的：**失败＝什么都没做**（不给半截结果）、`-` 行要**连续且逐字一致**、没有 `-` 行＝**追加到文末** |

### 2.2 前端

| 源 | 必须同批更新 | 为什么 |
|---|---|---|
| `src/main.tsx` | `06` | |
| `src/App.tsx` | `02` `04` | 全局状态都在 `04`。⚠️ 快捷键**不在这里另写一张表**了（2026-09-23 起由 `ui/accel.ts` 从 `commands.ts` 派生），改键位不该再动这个文件（⚠️ 2026-09-27 晚起这里多了一步**叠加**——`应用键位覆盖` 拿 `settings.keys.overrides` 叠上去，出厂表仍在 `commands.ts`，所以那条规矩不变）。⚠️ 2026-09-24 又搬走**五块**（1016 → 864 行）：菜单判据与快捷键分发在 `ui/useMenus.ts`、两个对话框的答案状态在 `ui/useDialogs.ts`、导出与打印在 `ui/useExport.ts`、文档主题三件事在 `ui/useDocTheme.ts`、"把命令送进编辑器"在 `ui/useEditorCommands.ts`——**改"灰不灰/勾没勾"、改导出、改主题切换都不该再动这个文件**。⚠️ 拆的是职责不是行数：那一批同时往里加了工具栏与查找条的接线，一次不减反增，**行数不是验收口径**。⚠️ 2026-09-25：**`openPath` 被挪到"启动"那个 effect 的上面**（命令行带来的文件要开它）——挪回去就是 `Cannot access 'openPath' before initialization`，白屏（理由写在函数头上） |
| `src/bridge/ipc.ts` | `02` `05` `04` | **命令调用通道**。⚠️ 命令组也在 `docs/01`「两条通道」里有一张逐组清单：**加一条命令要动四处**（本文件、`lib.rs` 注册表、`docs/01` 的分组与总数、`docs/02`）。⚠️ 2026-09-26 起**形状全部搬去了 `bridge/types.ts`**；2026-10-17 起**事件订阅与频道名搬去了 `bridge/ipc-events.ts`**（本文件新增打印接口后到 1006 行）。`ipc.ts` 再导出 `on` / `events`，调用点不变。 |
| `src/bridge/ipc-events.ts` | `02` `05` `04` | **事件订阅与频道名**（2026-10-17 从 `ipc.ts` 拆出，218 行）。⚠️ 只放「发生类」事件——声明类走 `api.plugin.panels()` / `menus()` 拉（BUG-13）。改频道名必须同批对 Rust 发送端的字符串。 |
| `src/bridge/types.ts` | `02` `05` | **前端这一侧的协议形状**（2026-09-26 从 `ipc.ts` 拆出，那边 1035 行顶破硬线）：与 Rust 结构体一一对应的全部 `interface` / `type`。⚠️ **只有形状、没有行为**——它**不 import `@tauri-apps/api`**，所以纯展示组件与测试都能安全地 import。⚠️ `ipc.ts` 末尾有 `export * from "./types"`，**调用方不知道拆过**。⚠️ **2026-09-27 又拆了一次**（本文件 1009 行、① 闸 FAIL）：事件载荷那一段去了 `payloads.ts`，缝是"命令的返回类型 vs 推过来的事件"，末尾 `export * from "./payloads"`。⚠️ 拆完 **967 行**，还在 900 的 WARN 线上——**再往里加东西前先想清楚** |
| `src/bridge/payloads.ts` | `02` `05` | **事件载荷的形状**（2026-09-27 从 `types.ts` 拆出，69 行）：`NotifyPayload` / `PanelDirtyPayload` / `DocumentChangedPayload` / `FileChangedPayload`——`ipc.ts` 的 `on` / `events` 那几条**推过来**的消息长什么样。⚠️ **拆的线就是这两半的分工**：命令是"我问一句、宿主答一句"，事件是"此刻发生了一件事"。⚠️ 唯一那个 `import type { DocId }` 编译后一行不剩（与 `types.ts` 那点循环引用在运行期不存在）。⚠️ **事件里不塞内容**：载荷只报"发生了"，内容要用的时候去拉（`FileChangedPayload` 那段注释、`watch.rs`、BUG-13 同一路） |
| `src/editor/caret-snapshot.ts` | `05` `07` | **选区上报**（2026-10-04 新建，`docs/07` 第 14 项）：`读选区快照` ＋ `选区快照插件`（`$prose` 薄壳）＋ `建选区快照插件`（裸 `Plugin`，好让测试直接驱动 `spec.view`、不必有 DOM）。报 `{ text, empty }`——**选中的那段字，不是偏移量**。⚠️⚠️ **文件头那张量测表是它存在的全部理由**：Markdown 偏移**在块边界上不存在**（列表项开头插字会多出 `- `、两段之间插字会多出空行），照偏移拼接**必然**与编辑器真实结果不符；量测钉在 `tests/caret-snapshot.test.ts` 第三组，**改之前先读**。⚠️ 改正文只有一条路：把**意图**交给编辑器（`insert_at_cursor` → `nota:document-edit` → 一次真事务）。⚠️ `empty` 不能省（选中图片/公式时 `text` 为空、选区不空）；⚠️ 签名去重 ＋ `EditorPane` 的 250ms 防抖，两层缺一层就是「光标动一下打一次 IPC」 |
| `src/editor/create.ts` | `05` | Milkdown 装配（所见即所得）。⚠️ 2026-09-26 起它也是 **front matter 那四个口子**所在地（建实例的初始文本 / `setMarkdown` / `getMarkdown` / `onChange`），见下一行。⚠️ `destroy()` 不得清空共享 `.editor-mount`；React StrictMode 的旧实例清理可能晚于新实例挂载 |
| `src/editor/assemble.ts` | `05` | **装配一个编辑器实例**（2026-10-07 从 `create.ts` 整块搬出——那边那天 1006 行，第 89 项）：`.config()` 那一段 ＋ 整条 `.use()` 插件链（620 行）。⚠️ 切点按职责：`create.ts` 管"实例建好之后怎么用"，这里管**一次性地把一切装上去**（ctx 初值 / 序列化器 / 输入规则 / NodeView / 可选插件）。⚠️ 收**一个参数对象**（三个开关 ＋ 六个设置 ＋ 四个回调），不收位置参数。⚠️ **两样必须走回调不能传值**：`取前置块`（拼回去的必须是**这一刻**那一段）与 `记账列宽`（`setMarkdown` 要读活的那张表）。⚠️⚠️ **`.use()` 的顺序就是语义**（`$inputRule` 先中者赢 / schema 登记与解析转换器的先后 / `handlePaste` 按插件顺序问），搬的时候一字未改，动顺序前先把那条注释读完。⚠️ **`.nota-editor-root` 必须先接入页面再创建编辑器**，否则 WebKit 可能拿不到已挂载的 ProseMirror。📌 **2026-10-07 往那条链上加了一个 `.use(readOnly ? [] : [移动键位])`**（`Alt+↑`/`Alt+↓`）：⚠️ 它**必须自己接**（`baseKeymap` 已经绑了 `joinUp`/`joinDown`，见 `editor/move-block.ts` 与 `docs/06` §5.55 ④）；⚠️ **只给可编辑实例**（与 `markHint` 同一条） |
| `src/editor/blink-caret.ts` | `05` `04` | **正文闪烁光标**：覆盖层在 `.ProseMirror` 之外，不进入文档 DOM。公式边界直接读取 math_inline NodeView 的 client rect，使用闭 `$` 右缘作为正文光标锚点，避免 LaTeX/CJK 主题把 `coordsAtPos` 推到段落底部。内部输入、CodeMirror 和公式编辑态仍会停绘。判据 `tests/blink-caret.test.ts` 15 条 |
| `src/editor/caret-overlay.ts` | `05` `04` | Shared caret renderer used by ProseMirror and CodeMirror. It owns the single visible caret element, blink timing and delayed handoff between editors. |
| `src/editor/code-caret.ts` | `05` `04` | CodeMirror adapter that submits caret coordinates to the shared overlay and hides native cursors while retaining native IME composition behavior. |
| `src/editor/command-table.ts` | `05` | **命令白名单的实体**（2026-09-28 从 `create.ts` 搬出）：`Record<EditorCommand, …>` ＋ `跑命令`。⚠️ `h1`~`h6` 在 `跑命令` 里单独分流；📌 **2026-10-17 起同层标题是开关**：当前块已是 H1 时再点 H1 走 `turnIntoTextCommand`，H2 点 H1 仍改成 H1。派发只管命令、不管焦点。📌 **`undo` 先执行 `undoInputRule`**，没有输入规则可撤时才走普通 history；否则自动更正后的一次撤销会删掉整段刚输入的文字（BUG-80）。2026-10-07 的六个选择/移动命令仍在。 |
| `src/editor/inline-caret.ts` | `02` `05` `06` | **行内原子边界的光标坐标唯一入口**（2026-11-01）：`exactTextSelection`、`textblockDepthFrom`、`adjacentSyntaxTarget`。⚠️ `TextSelection.near` 可能合法地吸进行内原子的 `text*` 内容；公式源码在节点前后退出、语法原子跨越必须使用精确坐标。新增行内 NodeView 的边界处理时应复用这里。 |
| `src/editor/front-matter.ts` | `05` `07` `10` | **开头那段 YAML front matter 的拆分与拼回**（2026-09-26，BUG-39）：进编辑器前把那段**原文切片**切下来（`拆前置块`），出边界时原样拼回（`拼回前置块`）——**编辑器从头到尾看不见它**。⚠️ 病根是 **CommonMark 里 `---` 首先是分割线**，front matter 在文档树里根本不是节点，所以「打开再存盘」会把它毁掉（`---`/`theme: seriph`/`---` → `---` ＋ 空行 ＋ `## theme: seriph`，**静默丢数据**）。⚠️ 认它要**三条同时成立**（首行整行 `---` ＋ 找得到闭栏 `---`/`...` ＋ 中间几行像 YAML 映射），**判据保守**、已知误伤与"为什么两害相权取其轻"写在文件头。⚠️ 是**原文切片不是拼行**（CRLF / 行尾空格 / 缩进一个字节不变）；⚠️ **围栏后面那几行空行也算前置块**（不留住，正文开头那个空行会被编辑器规范化掉，第 56 项同族）。⚠️ `setMarkdown` 必须**重新切一次**（不然切模式会沿用上一份文档的 front matter）；⚠️ **只读实例也切**（分屏预览 / 导出只该画正文）；⚠️ **源码模式（CodeMirror）不经过这里**。⚠️ **没有**做成所见即所得里可编辑的节点——要不要做是 `07` 第 64 项，**待用户拍板** |
| `tests/find.test.ts` | `02` `06` | **53 条**（2026-10-06 建 42 条，2026-10-07（第 95 项）加 6 条——`正则写坏了` 那个新出口：坏正则**当场认出来**而不是等 `new RegExp` 抛；2026-10-16 第十七组再加 5 条——通配符；BUG-67 的账）：测 `editor/find.ts`——纯匹配（字面量 ／ 大小写 ／ 整词（`\p{L}`，汉字算词字符）／ 正则与**零宽**）＋ **`算匹配` 的文档偏移**（判据是 `doc.textBetween(命中.start, 命中.end)` **必须正好等于查询串**，不是"命中几个"；⚠️ 对照组把 `pos + m.start` 改回 `pos + 1 + m.start` 重跑，**42 条里 16 条红**）＋ 插件状态机（就近命中 ／ 环形走位 ／ 文档变了重算与下标夹回 ／ 清除）＋ 装饰区间与「当前」类 ＋ 替换当前／全部替换（`reverse` 那条）＋ **通配符那五条**（`a*b` 跨空格命中一串／`a?b` 只配一个／不开时是字面量／其它元字符仍字面量／正则优先）。⚠️ **不建 DOM**（`替换*` 那两条用假 view：只给 `state` 与 `dispatch`），滚动与屏幕上的高亮不在它射程里 |
| `tests/source-mark.test.ts` | `02` `06` | **28 条**（2026-09-30，新文件，BUG-57）：测 `editor/source-mark.ts` 的 `试摘定界符`——**纯字符串判断，不 import CodeMirror、不建 view**，所以这一份是那批里唯一测得动的。四组：① 八族（`**`／`*`／`~~`／`` ` ``／`==`／`^`／`~`／`<u>`）各拨一遍（**判据是"拨完那段文字长什么样"**，用 `套改动` 把改动套回原文再比，另加返回的选区范围）；② 嵌套／歧义一律「不动」（`***甲***`、`~~甲~~` 里套下标、`**粗体**` 里选中 `*粗体*`）；③ 边界（空选区／只有半边／跨行／**拨两下回到原样**——把返回的选区再喂进去包一层）；④ **读 `src/editor/source.ts` 的源码文本对账**（数 `切换行内标记(view,` 出现 8 次、链接那一行仍在 `wrapSelection` 上）。⚠️ **前三组是真跑、第四组是读文件**——所以它**必须在仓库根目录跑**（`cwd` 一换第④组就红，那不是误报）。⚠️ **它证明不了**「按一下 `Ctrl+B` 真的会走到这儿」（没有 jsdom、没有真按键链）——那半截是**开窗量的**，十条账见 `docs/06` §5.43 |
| `tests/key-conflicts.test.ts` | `02` `06` | **19 条**（2026-10-04，新文件，BUG-58）：测 `editor/key-conflicts.ts`——**名单 ↔ CodeMirror 那两张键位表**的对账。三组：① 撞车必须**在那唯一的名单里**（`撞车键位`，**并且要求「撞车数 ≥ 5」**——判据本身失效时它会红）；② 反向：`撞车键位` 里不许有 CodeMirror 根本没有的死条目；③ **楔子**：`Mod-u` 必须在名单里、且菜单里 `Ctrl+U` 确实是 `fmt.underline`。📌 **2026-10-07 从 21 条减到 19 条**：原来那一组查的是第二份名单 `故意不摘`（`Alt-ArrowUp` / `Alt-ArrowDown`）——那天那两个 handler 接上了（`editor/move-block.ts`），两条**照当时写下的约定**挪进 `撞车键位`，那一组整组删掉（经过在 `docs/06` §5.55 ③、那两条键的实测在同节 ④）。⚠️ 跑法与 `for` 里那三十几份相同（**不需要** `--alias:@=./src` 与任何 loader）；⚠️ **它证明不了**「真按下去键会不会到」——那半截是开窗量的（`06` §5.47 ②），它只管「名单没有漏、也没有多」 |
| `tests/select.test.ts` | `02` `06` | **25 条**（2026-10-07 新建）：测 `editor/select.ts` 那**两组纯函数**——一、`选词区间` / `选句区间`（吃一段纯文本 ＋ 一个字符偏移）：词里/贴词尾/空白里三条判据、词尾那一点（`Ctrl+D` 最常撞上的位置）、连字符与小数点、`snake_case`、中文（**只钉"包含关系"**——`Intl.Segmenter` 的分词结果是环境给的）；二、`选句区间`：句读（含半角 `!?;`）、**刚写完那一句**（贴着句读后面）、逗号不算句读、小数点躲开、换行算句读但**不选进去**；三、PM 层那三个（`行区间` / `词区间` / `句区间`，吃一棵 `Schema` 建的文档 ＋ 位置）：块首那几个字符的换算、空段落、**代码块一律 `null`**、行内原子**占一个字符**（`leafText` 那口径错了会**静默切错位置**）、硬换行、非文本块。⚠️ **它证明不了**「键按下去真的选上了没有」（`选行`/`选词`/`选句`/`删词` 要一份真的 `EditorView`，本仓没有 jsdom）——那半截是开窗量的，四条见 `docs/06` §5.55 ④。⚠️ 跑法与 `for` 里那三十几份相同（**不需要** `--alias:@=./src`、也不要 loader） |
| `tests/move-block.test.ts` | `02` `06` | **20 条**（2026-10-07 新建）：测 `editor/move-block.ts` 的 `算移动`（纯算术）——顶层块上下换位、列表项在**它所属那一层**里换位、嵌套列表找**最深**那层、两头到边给 `null`、表格返回 `null`、光标落在搬完那一块里。⚠️ **它证明不了**「按下去真的搬了」与「`baseKeymap` 那两条真被自己接住了」——那半截是开窗量的（`docs/06` §5.55 ④ 有"搬一次=少一个空行、来回一趟=原样"那条实测）。⚠️ 跑法与 `for` 里那三十几份相同 |
| `tests/link-edit.test.ts` | `02` `06` | **35 条**（2026-10-07 新建，第 96 ＋ 102 项）：测 `editor/link-edit.ts` 那三层——一、`链接落点` / `源文链接` / `摘源文链接`（**纯字符串**）：两头空白、名称为空时用地址顶上、地址为空与危险协议都退回纯文字（含 `java\t`＋`script:` 那种绕过写法）、自家锚点与 `mailto:` 放行；二、`源文链接区间`（整篇文本 ＋ 偏移）：**两端都算**、一句话里两条各回各的、嵌套/含空格/跨行的一律不认；三、PM 层那三个（吃一棵 `Schema` 建的文档）：光标在链接里/两端/不在、代码块 `null`、**一条链接被别的标记切成两个节点时合并成一条**、行内原子占一个位置、两条不同地址挨着时交界算前一条；四、`建链接事务` / `摘链接事务` **真派一遍看那棵树**（真 `EditorState`，不需要 DOM）：换成链接、空光标插入、**链接完成后的新字符留在链接外**、**不留存储标记**、危险/空地址落纯文字、两头都空不派事务、摘链接只掉标记不掉字。⚠️ **它证明不了**「框弹出来了没有、点链接那一下有没有反应」（那要真的 `EditorView`，本仓没有 jsdom）——那半截是开窗量的，`docs/06` §5.59。⚠️ 跑法与 `for` 里那三十几份相同（**不需要** `--alias:@=./src`、也不要 loader） |
| `src/editor/source.ts` | `05` `04` `10` | 源码模式（CodeMirror 6）。⚠️ **分屏是单向的**那条口径在 `05` §3.1，别把它挪到别处。⚠️ 它的键位表**摘掉了与界面快捷键撞车的几条**（`撞车键位`，2026-09-25，BUG-26；⚠️ **2026-10-04 那份名单搬去了 `src/editor/key-conflicts.ts`**）：CodeMirror 的默认键位和 `ui/commands.ts` **两边都会执行**（CM 只 `preventDefault`、不 `stopPropagation`），实测出**五条**——⚠️ **分两类**：四条"两边都跑"（看结果就能查）＋ **一条"应用被放行"**（`Mod-u`，BUG-58，只能看 `e.defaultPrevented`，症状是"什么都不发生"= 和"功能没做"长得一样）。**往 `ui/commands.ts` 加 accel 时要顺手对一遍 `@codemirror/commands` 的 `defaultKeymap` / `historyKeymap`**，撞了就加进那个集合——⚠️ 这一句现在**有机器看着**：`tests/key-conflicts.test.ts` **19 条**。📌 **2026-10-07 照这条规矩办了一次**：`Alt+↑` / `Alt+↓`（CM 的 `moveLineUp` / `moveLineDown`）那天接上了（`editor/move-block.ts`），两条从第二份名单挪进 `撞车键位`——源码模式的移动改由应用侧那条命令调 CM 自己那两个函数（`source-commands.ts`） |
| `src/editor/key-conflicts.ts` | `02` `05` `06` | **CodeMirror 默认键位里与本应用撞车的那几条**（101 行，2026-10-04 从 `source.ts` 拆出，BUG-58）：`撞车键位`（摘掉：`Mod-/` `Mod-i` `Shift-Mod-k` `Mod-z` `Mod-y` **`Mod-u`** ＋ **2026-10-07 挪进来的 `Alt-ArrowUp` / `Alt-ArrowDown`** —— 那两条那天接上了「上移/下移该行」，而**键位只能有一个主人**：两条实现的边界判据哪天差一点点，症状就是"同一个动作在菜单里和键上结果不同"）。⚠️ **2026-10-07 起只剩这一份名单，没有"例外"那一档**（原来的第二份 `故意不摘` 撤了，撤的理由与那两条键的实测都记在 `docs/06` §5.55 ③）。⭐ **拆出来的理由**：名单原来只有人眼在看，于是漏了一条 `Mod-u`（CM 的 `undoSelection` **带 `preventDefault`** ⇒ `ui/useMenus.ts` 那句 `if (e.defaultPrevented) return;` 把整颗键放行 ⇒ **什么都不发生**，与「功能没做」长得一模一样，躲了四个月）。⚠️ 它**纯**（不 import CodeMirror、不 import DOM），所以 `tests/key-conflicts.test.ts` 能拿 CodeMirror 自己那两张表**反过来查**这份名单。⚠️ 两类症状（「两边都跑」看结果 / 「被放行」只能看 `e.defaultPrevented`）的完整对照在 `02` 的 `source.ts` 那一节与 `06` §5.47 |
| `src/editor/source-commands.ts` | `05` `04` | **源码模式的命令落点**（2026-10-07 从 `source.ts` 搬出）：`applyCommand` 与文本小工具；对外只有 `applyCommand`，且不 import `source.ts`。⚠️ 行内标记开关判据只在 `source-mark.ts`。📌 **2026-10-17 起标题按钮也是开关**：选区所有非空行都已是同一串标题前缀时，再点同层会清掉前缀退回正文。 |
| `src/editor/review.ts` | `05` `04` | **Rendered review diff policy** (2026-11-22): line/block LCS plus inline code-point diff, size limits, shared CSS classes and view-mode switching. Preview output never mutates the document. |
| `src/editor/review-prose.ts` | `05` `04` | **WYSIWYG in-place review** (2026-11-22): same-type plain-text blocks use inline delete decorations and inline insert widgets; inserted slices preserve the target's rendered text marks. Structural or rich blocks fall back to whole-block red/green. The added rich DOM still uses `DOMSerializer`, so NodeView-only content remains a known fallback limit. |
| `src/editor/review-source.ts` | `05` `04` | **Source-mode rendered review** (2026-11-22): line-based delete decorations and inserted block widgets. It shares the line diff and visual classes with WYSIWYG review. |
| `src/editor/select.ts` | `05` `02` `04` `10` | **「选择」那一族**（2026-10-07 新建，337 行）：选当前行 / 选当前词 / 选当前句 / 选词并删（`Ctrl+L` / `Ctrl+D` / `Ctrl+E` / `Ctrl+Shift+D`，菜单里是「编辑 → 选择 ▸」那四条）。**三层分法**（第一层纯文本 ＋ 偏移：`选词区间` / `选句区间`；第二层 PM 文档 ＋ 位置：`行区间` / `词区间` / `句区间`；第三层 `选行` / `选词` / `选句` / `删词` 吃一个 `Editor`）——分开是为了**判据能被测**（本仓没有 jsdom，第三层建不出真的 `EditorView`，只能开窗目检）。⚠️ **两种模式共用前两层**（源码那边 `source-commands.ts` 调的是同一对函数）：另写一份"哪个字算一个词"迟早变成"切一下模式，同一个词选得不一样"。⚠️ "哪个字算词"交给 **`Intl.Segmenter`**（中文分词是**环境**给的、ICU 版本不同会变，所以用例只钉 ASCII，中文只钉"包含关系"）。⚠️ 那条最常撞上的边界：光标**贴着词尾**（刚敲完一个词）时选的**是刚过去的那个词**，不是下一个——半开区间 `[from, to)` 里词尾那一点不在词里，判据写在 `选词区间` 上。⚠️ 代码块返回 `null`（那一格的选区归块里那颗 CodeMirror 管）。⚠️ 它**不改 schema、不挂插件**，落选区的**只有** `选行` 那一层。用例 **25 条**在 `tests/select.test.ts`；开窗那半（真按键）在 `docs/06` §5.55 ④ |
| `src/editor/move-block.ts` | `05` `02` `04` `10` | **`Alt+↑` / `Alt+↓`：上移 / 下移光标所在的块**（2026-10-07 新建，235 行）。⚠️ **搬的是什么分两档**：光标在**列表项**里搬那一个列表项（找**最深**的那一层列表），别处搬**顶层块**——"在列表里按 `Alt+↑` 结果整个列表跳走了"是用户想不明白的那种错。⚠️ **表格里什么都不做**（没做行/列的挪动，照做"整张表上移"才是最坏的：用户想挪一行、跳走的是整张表）。⚠️ **两头到边就是不动**（不绕回去——按住连按会把内容送走且看不出是哪一下越过去的；列表项也不会"掉出列表"变成段落）。⚠️⚠️ **这两颗键必须自己接**：`baseKeymap` 把 `Alt-ArrowUp` / `Alt-ArrowDown` 绑给了 `joinUp` / `joinDown`（合并相邻两段），它会先跑、还 `preventDefault` ⇒ 全局那条 accel（`ui/useMenus.ts` 的 `e.defaultPrevented` 闸）整颗放行 ⇒ 不接的话用户按下去看到的是"两段被并成一段"（**同族第四例**，见 `docs/06` §5.55 ④）。⚠️ **只给可编辑实例**（`assemble.ts` 里与 `markHint` 同一条：只读那两份没有"用户在按键盘"这回事）。⚠️ 纯算术在 `算移动`（吃 `PMNode` ＋ 位置 ＋ 方向，吐一份"删哪儿、插哪儿、光标落哪"的计划），调用方照着派一笔事务即可——用例 **20 条**在 `tests/move-block.test.ts` |
| `src/editor/source-find.ts` | `05` `04` | **源码模式的查找**（2026-09-28 从 `source.ts` **整块**搬出来的——那天给插入表格的模板套 `t()`，`source.ts` 顶到 1001 行、撞①那条 1000 行硬上限）。搬的是一整块职责：一份状态（`源码查找状态`，查询＋命中表＋当前下标）、一组效果（`设/走/清查找效果`）、一层装饰（`查找装饰`，只改 class 不进文档），加上 `查找状态()` 与 `源码选中()` 两个小工具。⚠️ 结构刻意与 `find.ts` 那套**同形**（那边的匹配插件），唯一的实质差别是这里的偏移量**就是文档偏移**（整篇就是一条字符串），不必逐节点换算；匹配本身仍然调 `find.ts` 的 `在文本里找匹配`。⚠️ 自己写是因为 `@codemirror/search` 不在 `node_modules` 里。⚠️ `查找装饰` 里那句 `sort: true` 不能删——`Decoration.set` 要求区间有序，不排会**抛异常**（不是画错，是崩） |
| `src/editor/source-mark.ts` | `05` `04` `07` | **源码模式里"行内标记能不能摘掉"那个纯函数**（2026-09-30 新建，159 行，BUG-57）：`试摘定界符(文, from, to, before, after)` 判选中的文字是不是已经带着同一对定界符（`**甲**`），是的话给出"摘掉"的两条改动**与摘完的选区**，不是的话给 `null`（调用方照旧包一层）。⚠️ **三种结果不是两种**：`null` ＝ 没带标记、`{结果:"不动"}` ＝ 认出来了但**一颗字都不动**（`***甲***` 那种嵌套，文本层分不清该摘哪一对，而"包一层"会得到 `*****甲*****`）、`{结果:"摘"}` ＝ 带改动与选区。**后两者合并就是把用户正文改坏**，理由写在文件头。⚠️ 它是**纯字符串**函数（不 import CodeMirror），分出来就为了 `tests/source-mark.test.ts` 能直接测——判据是那份测试，不是开窗手敲。⚠️ 八族的调用点在 `source.ts` 的 `切换行内标记`；**链接不走它**（右定界符里带地址，开关语义要单独拍板） |
| `src/editor/instant-render.ts` | `05` `04` `10` | 即时渲染的块级标记。⚠️ **`Decoration.node` 而不是 widget**。⚠️ 标题回车成块后不显示 `H1`…`H6` 徽标；标题提示由 `heading-on-enter.ts` 在回车前处理。任务项**不给短横**那条例外也在这里 |
| `src/editor/task-list.ts` | `05` `04` `10` | 任务项复选框：靠 `mousedown` 判命中装订线 + `setNodeMarkup` 翻 `checked`。⚠️ **不改 schema、不改 `toDOM`**——DOM 钩子 `data-checked` 是 `preset-gfm` 本来就给的（`07` 第 36 项的旧写法说它没给，那是错的，见 `07` §4） |
| `src/editor/atx.ts` | `05` `03` `10` | **「什么算标题」的唯一判据**（宽松/严格两套正则 + `宽松标题层数`）。⚠️ 三个调用点都往这儿问，不各自写正则；Rust 侧同构实现在 `document/title.rs::strip_atx`，两边判据要一起改 |
| `src/editor/lax-heading.ts` | `05` `03` `07` | 宽松模式的**序列化那一半**：`不转义行首井号`。⚠️ **显示那半边删过一次（2026-09-26）又回来（2026-09-29），但没回到这个文件**：26 号删掉是因为用户说「应该作为标识符的 `#` 不要变换位置和大小」；29 号用户改口要它按标题排，装饰于是搬进了 `src/editor/heading-on-enter.ts`；**30 号那份长相又被推翻一次**（用户要"和 `# 你好` 一样，回车才成块"），现在是**两档一律只加粗**，见上一格。⚠️ 换回的是 `Decoration.inline`（只作用在正文那段文字上、井号不套），**不是**当年那个整段包 `<h1>` 的 `Decoration.node`——用户 26 号那句就是冲着后者来的。⚠️ **文件名留着**（改名要连带动 `tools/doc-sync-check.sh` 那份映射，剩下这一半内容没变）；⚠️ **"认不认宽松井号"没有取消**，`atx.ts` / 源码模式 / 大纲 / 后端 `strip_atx` 四处照旧走宽松口径。⚠️⚠️ **宽松模式一个字节都不改**这条不变量在这里，改之前先读它文件头 |
| `src/editor/math-delim.ts` | `05` `04` `10` | **行内公式用几个 `$`，存盘照原样写回去**（2026-09-27 新增；**2026-10-04 加第四格 `不转义美元`**，**419 行**）：用户拍了「保留」之后，`$$x$$` 存盘**还是 `$$x$$`**（前一天是 `$x$`）。⭐ **三处缺一不可、缺哪一处都静默失效**（不报错、屏幕上一点变化都看不出来）：① 解析那趟一个 `$remark` 标注插件，照**源码偏移**数出开头几个 `$` 写进 mdast 的 `data`；② `math_inline` 的规格**多一个 `dollars` 属性**（默认 1）＋ 两个 `runner` 搬它；③ 序列化按这个数**选一条上游现成的处理器**（`mathToMarkdown({singleDollarTextMath:false})`，不自己拼 `"'$'".repeat(n)`——那会绕开上游首尾补空格与"值里的换行防块级陷阱"两段）。⚠️⚠️ **⛔ 别拿 `mathInlineSchema.extendSchema` 改那份规格**：`@milkdown/plugin-math@7.5.9` 自己嵌了一份 `@milkdown/utils@7.5.9`，那份 `extendSchema` 是**另一套实现**——把节点**挪到 `nodesCtx` 末尾**（顶层 7.22.1 那份才是 `upsertById` 就地替换），两份写的是**同一个 `nodesCtx`**。所以这里用的是顶层 `$nodeSchema`（顺带多个好处：它带 `.key`，测试取得出来）。⚠️ 代价如实记：`math_inline` 从此**有** `attrs` 了，`tests/math-view.test.ts` 里"连 attrs 都没有"那条量的是**上游那份**。⚠️ 打字那条路**不走 ①**（`math-input.ts` 当场盖章），粘贴/拖拽拿不到这个数、落到默认 1（有意）。⚠️ **2026-10-04 的第四格**（BUG-59）：上游把**正文里每一颗 `$`** 都转义（`价格 100$ 起` ⇒ `价格 100\$ 起`），这一层放回来；判据是"这一段的 `$` 全在这一颗文本节点里"，算不清的一律不动。判据 `tests/math-delim.test.ts` **47 条**。⚠️⚠️ **2026-10-04 的第五格 `收严公式` 当天就撤回了**（那一条判"值紧挨着空格的 `$…$` 还原成正文"；用户当天下午在分屏预览里发现它把 `$ \LaTeX $` 也判成了普通文字，拍了「整条撤回」——那 131 行与 `create.ts` 那条 `.use()` 全删，行为**回到上游默认：任何 `$…$` 都是公式**）。⚠️ **撤回是知情的**：所见即所得里存一次盘会把值两端的空格 trim 掉（`$ \LaTeX $` ⇒ `$\LaTeX$`），分屏与源码模式逐字节不动；两条出路（另记一处"值两边有没有空格"、或维持现状）见 `05` §4.17 ⑦ 与 `07` BUG-62。⚠️ 它当初**顺带治好过** backlog 第 54 项那个例子（`价格 $100 和 $200 元`），**撤回之后那一项退回未修**；⚠️ **2026-10-04 晚第 54 项已另行修好**（`editor/math-currency.ts`，在**解析那一侧**包的是分词器上那条 `mathText`，与这一格无关） |
| `src/editor/math-currency.ts` | `05` `07` `10` | **`$` 当钱写的时候不算公式**（2026-10-04 新建，**283 行**，`docs/07` 第 54 项）：`价格 $100 和 $200 元` 原来会在屏幕上凭空冒出一块公式（⚠️ **存盘字节原样**，只是看着不对）。⭐ **它包的是分词器，不是 mdast 那一层**——mdast 那层只有"上游已经配好的那一对"，算不出"配错了该退到哪里"，硬凑的典型后果是把 `50，公式 ` 吃进公式里；包在 tokenizer 上**退回正文 = 把这一对否掉**，剩下交给 micromark 自己重扫（它本来就会在下一颗 `$` 上再试一次）。⚠️ **口径不是 backlog 上原先记的那句**「`$` 后紧跟数字就不认」——那句话单独用会误伤真公式（`$2+2$ 和 $x$` ⇒ 第一颗被拒之后**它右边那颗顶上当开定界符**，`2+2$ 和 ` 整段成了公式），现在是**门槛 ＋ Pandoc 第 2、3 条**（门槛：开头**只有一颗** `$` 且右边**紧跟一颗数字**；过门之后要「闭的右边紧跟数字」**或**「闭的左边是空白」）。⚠️ **`$ \LaTeX $` 连门都进不来 ⇒ 照旧渲染**（§4.17 ⑦ 那条撤回的口径**一个字节没被碰**）。⚠️ **挂法三件事，少一件就静默失效**：① 从 `this.data("micromarkExtensions")` **现场取**上游那条 `mathText`（⚠️ 不自己 import `micromark-extension-math` 造一条——那条构造的行为取决于 `remark-math` 拿到的选项，自己造就得抄选项，抄错了是静默的）；② 包一层（影子 `effects` **O(1)** 记下开头几颗 `$`、第一颗非 `$`、最后两颗）；③ 把上游那条**按名字停掉**（`disable: {null: ["mathText"]}`）——⚠️ 不停掉的话我们 `nok` 之后会在同一位置再问它一次，它来者不拒、又配成了公式；⚠️ **代价是我们自己那条不能叫这个名字**（停用按名字查），所以包装那份的 `name` 要去掉。⚠️ **必须排在 `remark-math` 后面**（`create.ts` 里 `.use(math)` 在前）——排在前面表里还没有上游那条，这个插件就白挂了；⚠️ **这条约束测试量得到**（`tests/math-currency.test.ts` 最后那组直接读 `create.ts`）。⚠️ **已知差别两条**（用户拍板「写进已知差别、不要开关」）：改变已存文档的解析结果／`$100 和 200$ 元` 认不出来、**照旧是公式**。⚠️ 判成正文那一对**不会被写成 `\$`**（那是 `math-delim.ts` 第四格 `不转义美元` 管的，**靠它兜着**，不是这一层保证的）。判据 `tests/math-currency.test.ts` **23 条** |
| `src/editor/syntax-escape.ts` | `05` `07` `02` | 保留旧的专项字符恢复函数供独立用例使用。2026-11-03 起生产序列化改由 `text-handlers.ts` 的纯文本策略直接输出 `node.value`，不再依赖这一层逐字符去掉上游反斜杠，因此 `[TOC]`、`[foo]`、行中括号与提示块文本都逐字节保留。判据 `tests/syntax-escape.test.ts` **14 条** |
| `src/editor/math-input.ts` | `05` `04` `10` | **行内公式的打字规则**（2026-09-26）：`$$x$$` 与 `$x$` 当场变成一颗 `math_inline`。⚠️ 换掉了上游 `mathInlineInputRule`（它认不出 `$$…$$`，用户敲到 `A$$bb$` 那一下尾巴就够匹配了，等他补最后一个 `$` 已经是另一段文字——**"行内 `$$…$$` 打不出来"的根因在这儿，与解析器无关**），`create.ts` 按引用把它 `.filter()` 掉。⚠️ `$…$` 多一道守卫（前面还是 `$` 时 `null` 让开）；口径是"**解析器怎么读我就怎么转**"，两行有意留着的 ✘ 与"输入规则只看光标前 500 字符"这条差别在文件头。⚠️ **2026-09-27 起 `$$x$$` 存盘还是 `$$x$$`**（前一天这里写的是"会变成 `$x$`，待用户拍板"）——用户拍了「保留」，机制在 `math-delim.ts`（这个文件只是**盖章**：两条规则各带一个 `dollars` 参数，当场知道敲了几个 `$`），用例 **36 条**在 `tests/math-input.test.ts`（⚠️ 2026-10-04 加了两件：**守卫二**「值紧挨着空白不算公式」（⚠️ **当天就整条撤回了**，与 `math-delim.ts` 那第五格一起——两侧一把尺子，只撤一边就成了"打字不转、打开又渲染"；现在**只剩一道守卫**）与第四组**块公式回车才建**；2026-11-02 加光标位于闭符左侧时的补提交） |
| `src/editor/math-commands.ts` | `05` `02` `10` | **LaTeX 命令候选的那张表与四个纯函数**（2026-10-04 新增，用户「加 LaTeX 命令补全」的**纯逻辑那一半**，435 行）：`建命令表(有physics)`（手写一列 ＋ 从 KaTeX 的 `PHYSICS_MACROS` 推 216 条 physics，参数个数取 `#n` 的**最大下标**）、`找当场(源, 光标)`（光标往前扫字母、前面**奇数颗**反斜杠才算命令头——`\\` 是换行不是命令头）、`挑候选(表, 词, 上限)`（**只做前缀匹配，不做模糊**：`frc` 不许匹配 `\frac`）、`套用(...)`（光标落进第一个 `{}`）。⚠️ **`\div` 两处同名**（手写表是除号、KaTeX physics 是散度，而 `macros` 覆盖内建），开 physics 时**后者顶掉前者**——代价是看不到「÷」那条提示，测试里有一条专钉它。⚠️ `候选上限` **故意等于 `常用名` 的条数**（原为 8 < 10，有两条 `常用` 被静默截掉，已改）。⚠️ **弹窗高度只认这一个数**（2026-10-04 目检：CSS 那条按估算配的 `max-height: 220px` 实际只装得下九条，已删，BUG-63）。⚠️ **样本必须「单独立得住」**：留空串吃的是「跟名字一样」那条兜底，`\right` 离了配对的 `\left` 标不出来 ⇒ KaTeX 把红字报错画进那一格（BUG-64，样本已改成 `\left. x \right)`）。判据 `tests/math-commands.test.ts` **35 条**；怎么摆给人看是 `math-suggest.ts` 的事 |
| `src/editor/math-suggest.ts` | `05` `02` `10` | **命令候选弹窗那一棵 DOM 树**（2026-10-04 新增，379 行）：建元素、跟着输入换内容、↑↓ 移、回车/Tab 收、点一条也收、Escape **只收弹窗**、←→/Home/End 收起来但**不吃键**。⚠️ **挂在公式自己的 NodeView 那棵树里**（绝对定位），不像 `lang-picker.ts` 那样挂 `document.body`——白拿主题变量、不必算屏幕坐标，而且**假 DOM 跑得动**（`tests/fake-dom.ts` 没有 `body`／`window`／`getComputedStyle`，挂 body 那条路在测试里一步都走不了）。⚠️ 这一层**不碰文档**：算出来的新源码经 `收下后` 交回 `math-view.ts`，**键盘与鼠标走同一个口子**（早先键盘那一路漏喊 `收下后`，症状是"按回车没反应"，见 `docs/07` BUG-60）。⚠️ 行内那档用 `span` 建（整棵 NodeView 活在一个 `<span>` 里，`div` 是非法嵌套）。⚠️ 预览画不出来**吞掉**不抛（`\sqrt[3]{}` 那种半截样本画不出来，不能打断用户的输入）。判据 `tests/math-suggest.test.ts` **27 条** |
| `src/editor/mark-hint.ts` | `05` `04` `10` | **全部行内标记的提示插件与状态机**：定界符逐字符有文档位置，光标可停在 `**1*|*`；完整 `**1**` 输入后的落点是右组之后。非活动 token 保留在文档树、用 decoration 零宽隐藏，闭组前后两个边界不会塌成一个。定界符输入同步整段解析，不再延迟；stock emphasis/strong/inline-code 输入规则已过滤。IME 组字事务不重写段落，误落边界仍会移回外侧。只给可编辑实例装 |
| `src/editor/inline-edit.ts` | `05` `02` | 行内源码的方向键、退格、Delete、定界符与普通文本输入状态机。反斜杠用 `insertPlainInlineText`，不原子化相邻 `$`；关闭 `auto_pair` 时每键只写一个字符，开启时按 Typedown 配对。删除一个可见定界符后同步重解析剩余源码，避免仍合法的粗体／斜体整段退成字面文本；未配对 Markdown 标点仍是普通文本，不转成 `notaLiteral`。行为由纯 `EditorState` 与真 mark-hint 插件用例验证 |
| `src/editor/mark-hint-source.ts` | `05` `02` `10` | 行内 `notaSyntax` 规格、活动标记扫描、整段源码重建与归一化事务；负责把完整字面定界符提升为 mark 并维护逐字符可见标记 |
| `src/editor/selection-range.ts` | `05` `02` | 编辑器无关的 `{anchor, head}` 选区范围与夹取函数，供 ProseMirror / CodeMirror 共用 |
| `src/editor/text-tab.ts` | `05` `02` | 普通文本的 Tab / Shift+Tab：空段落插入可见缩进并保持光标在内侧，表格与列表仍走各自结构语义 |
| `src/ui/editor-selection-memory.ts` | `05` `04` | 按文档 id 与编辑模式保存/恢复跨编辑器选区范围；切换标签或源码/所见即所得后回到原位置 |
| `src/editor/diagram-render.ts` | `05` `04` `10` | Mermaid 渲染与主题：读取正文实际字体、字号、明暗和强调色；mindmap 与 flowchart 共用主题变量，边标签显式前景/背景以修复长箭头标签裁切或透明 |
| `src/editor/mark-hint-source.ts` | `05` `02` | **行内语法节点与整段源码重建**：`notaSyntax` 原子规格、Markdown serializer 排除、可见节点序列化回源码、禁用标记过滤和整段重解析。非活动 token 由 `nota-syntax-hidden` decoration 零宽隐藏但不出文档树，保持 Typedown 式的两侧光标边界。普通内容始终是文本节点；构建行内节点时不再把任何标点自动替换为 `notaLiteral`。它不依赖视图状态，因此可以在 Node 测试里直接验证；主插件只调用这里的事务构造入口。⚠️ 四处重写入口都拒绝 `parent.type.spec.code`：`code_block` 也是 textblock，漏判会把代码尾部复制成正文段落 |
| `src/editor/plain-syntax.ts` | `05` `04` | **未完成 Markdown 标点段的字形稳定层**：只装饰光标所在文本块中的连续标点段，关闭上下文连字与字距而不改文档。用于消除 Adwaita Sans＋WebKitGTK 的相邻星号/等号抗锯齿权重差；代码与链接内容跳过 |
| `src-tauri/src/lua/api/assets.rs` | `13` `11` | **插件自带资源的只读访问**：`nota.assets.read(path)` 限定在插件安装目录内，拒绝绝对路径、`..` 和逃逸软链，单文件上限 1 MiB；供 JSON 配置档等静态资源使用 |
| `src/editor/atom-space.ts` | `05` `04` `10` | 敲在**行内原子节点**（公式、图片、硬换行）后面的空格按回普通空格（2026-09-26 目检发现：行内公式后的空格存盘是 **U+00A0**，`cat -A` 里 `M-BM- `）。⚠️ 根因是 **WebKit**（怕空格挨着非文本元素被折叠，改用 NBSP，代价是那颗 NBSP 成了文档里的字符）。⚠️ 修法是**包一层 `handlers.text`**（`create.ts` 的 `.config()`，与 `不转义行首井号` 套着）；⚠️⚠️ **前两版都是错的**：拦在编辑器里（`handleTextInput`）会让那颗空格在紧跟着的下一次编辑里丢掉；挂 `$remark` 插件是**静默空操作**（unified 的 `stringify()` 不跑转换器）。⚠️ 那张「行内原子」表里的名字是 **mdast 的节点名**（`inlineMath` / `image` / **`break`**）——硬换行是 `break` **不是 `html`**，写错不报错、只是一直不生效。⚠️ 代价：编辑器里那颗仍是 NBSP（`Ctrl+F` 搜不到、复制带 NBSP）。⚠️ 不是这次引入的，是行内公式一直有的老毛病 |
| `src/editor/text-handlers.ts` | `05` | **普通文本按原值序列化**：2026-11-03 起 `textHandlerChain()` 不调用上游 `state.safe()`，不自动添加任何反斜杠，也不创建字面原子节点。用户已有的反斜杠原样保留；仅保留 WebKit 在真行内原子之后生成的 NBSP→普通空格规范化。GFM 表格单元格里的字面 `|` 用 `&#124;` 字符引用避免切列，不使用 `\|`。 |
| `src/editor/lang-icons-real.ts` | `05` `04` `10` | **语言图标的真图那一半**（2026-09-26）：`refractor` 的 id → `src/assets/lang-icons/` 里 93 颗 vscode-icons 的 SVG（tag `v12.19.0`，**逐字节**搬，MIT，`tools/fetch-lang-icons.sh` 抓/`--verify` 对 `SHA256SUMS`，版权正文 `THIRD-PARTY.md` §6）。⚠️ **那批 .svg 一个字节都不许改**。⚠️ 少一个语言不是错（400 个 id 多数一辈子不会有人贴）；⚠️ 一组不是一行一个语言。⚠️ 走 **data URI 的 `background-image`**，不把 `<svg>` 插进 DOM：这批图里好几份都定义 `id="a"`（渐变引用）会**互相串色**，而且下拉里一次摆几十颗等于为几十个外来字符串开口子。⚠️ 彩色图标**不跟主题变**，也**不要**用 `mask-image` 刷色 |
| `src/editor/inline-marks.ts` | `05` `04` `10` | **高亮 / 上标 / 下标 / 下划线**四种行内标记的整套（2026-09-27 新建，901 行）：`$markSchema` 四颗 mark ＋ `$remark` 解析标注 ＋ 各自的 `toMarkdown` 处理器 ＋ 输入规则 ＋ 存盘那侧的 `handlers.text`。⚠️ 这四种都没有原生 markdown 语法（`==高亮==` 是扩展，另三个是 HTML 标签），**四层缺一层都是静默失败**。⚠️⚠️ `标记规格` 里 **`标签`（PM mark 名／`CommandState` 的键）与 `html标签`（编辑区真正渲染的元素名）是两个东西**——原来一位两用会让编辑区渲染出 `<highlight>` 这种自造元素并丢掉 `<sup>`/`<sub>` 的排版（2026-09-27 拆开）。⚠️ 开关只有三个（`highlight`/`superscript`/`subscript`），**下划线没有开关**（有意）。⚠️ 判据 `tests/inline-marks.test.ts` 37 条（叠加 / 半重叠 / 配对守卫）|
| `src/editor/html-block.ts` | `05` `04` `10` | **块级裸 HTML 与 HTML 注释的文档节点**（2026-09-27 新建）。⭐ **修的是真缺陷：整篇文档打不开**——独占一行的 HTML 在 mdast 里是 root 的直属孩子，而 preset 的 `htmlSchema` 是行内节点 / `doc.content` 是 `"block+"`，`createAndFill` 失败；**文件以一行裸 HTML 开头**就够了。⚠️ 行内的一个字节都不动，判据是"父节点在 `块级容器`（四种，**穷举**）里"。源码只住在 `attrs.value`，显示由 `html-block-view.ts` 接管。⚠️ 判据 `tests/html-block.test.ts` 15 条 |
| `src/editor/html-block-view.ts` | `05` `04` `10` | **块级 HTML 的安全渲染与就地源码编辑**（2026-10-25 新建）：DOMPurify 白名单、独立 URL 闸门、本地相对图片解析、NodeView 的渲染/源码两态，以及不进入 Markdown 的编辑控件。📌 **2026-11-01**：源码态外层复用代码/LaTeX 的 `md-fences ty-contain-cm nota-source-surface` 三件套，去掉 HTML 专用 `5.5em` 最小高度和垂直居中；单行与多行布局跟代码框一致；远程图片首次加载后用 CORS `fetch` 缓存为内存 data URL（LRU 32 项），NodeView 重建时直接复用。📌 **2026-10-31**：悬停时与块级 LaTeX 共用浅灰底、细边框和 `HTML </>` 标签；渲染区改用普通指针。判据 `tests/html-block-view.test.ts` 12 条。 |
| `src/ui/debug-log.ts` | `02` `04` `07A` | **前端生命周期日志桥**（2026-10-25 新建）：把启动、工作区、会话恢复、编辑器、文档、主题和插件事件追加到宿主调试日志；只接受标量上下文，主动排除按键、滚动、正文、选区和凭据。 |
| `src/editor/github-alert.ts` | `04` `05` `10` | **GitHub Alerts 装饰**：只给引用块加屏幕类，不改 Markdown 源码；支持 NOTE / TIP / IMPORTANT / WARNING / CAUTION |
| `src/editor/smart-punctuation.ts` | `05` `04` `10` | **智能标点与引号配对**（2026-09-27 新建，2026-10-23 扩展）：横线与省略号仍走三条输入规则；引号改由 `handleTextInput` 统一接管补另一边、越过闭符、选区包裹和撒号，直引号也遵守同一套方向与奇偶判断。引号输入规则必须保持移除，否则它会先落单颗字符、让配对插件看不到原选区。`render` 档仍只画不写，导出那条路不许传。⚠️⚠️ **改之前先读 `是横线骨架行`**：没有它，敲 `---` 时第二颗减号就会被换掉。⚠️ `规则选项` 的 `inCodeMark: false` 必须写。判据 `tests/smart-punctuation.test.ts` **43 条** |
| `src/editor/auto-correct.ts` | `05` `04` `10` | **自动更正**（2026-09-27 新建）：一张固定的英文错拼表（四十来条）＋ 一条输入规则。⭐ **入表判据一条：小写形式在英文里不是一个词**（`cant` / `wont` / `wether` / `lets` / `its` 全不收）。⚠️ 触发字符是普通空格、Tab 与 contenteditable 生成的 NBSP（`teh,` 仍要等用户敲空白）；不做语法检查、不做句首大写、不碰中文。📌 **2026-11-01 浏览器 E2E 抓到 BUG-80**：旧规则不认 NBSP，且 `InputRule` 的 `end` 被误当成触发字符插入后的坐标，替换会留下半截字符；现在显式捕获并保留原空白。⚠️ 判据 `tests/auto-correct.test.ts` **21 条**，主路径另由 `e2e/main.ts` 验证。 |
| `src/editor/url-link.ts` | `05` `04` `10` | **Bare URLs, explicit links and pasted URLs** (2026-09-28): explicit links commit when the user types `)`, crosses an auto-paired closer, or leaves complete syntax. When the closer is already auto-inserted, a complete destination schedules a short debounced commit; later typing cancels it so `github.co` can become `github.com` without splitting the final character outside the link. Bare explicit domains gain `https://`; relative paths and anchors remain; dangerous protocols are rejected. `linkBoundarySpec` keeps trailing text out of the mark. Tests: `tests/url-link.test.ts` (51). |
| `src/editor/keyboard-experience.ts` | `05` `04` `10` | **键盘体验优化**（2026-11-05 新建，设置默认关）：链接边界先显示不可编辑预览；点击或按方向键后显示原生 input，透明字色覆盖只读着色镜像，既保证 WebKitGTK 聚焦与插入符，又分别显示标签、URL 与标点。逐帧等待 widget 挂载后聚焦。文档变化强制退出编辑态；光标仍在自动预插闭括号前时不得提前转换。链接尾部未激活源码编辑时，普通文本输入按 `link.to` 显式派事务，校正 WebKit 偏一位的 DOM 插入点。编辑态暂停正文自绘光标并在块上隐藏 Vim 块光标。Enter/失焦/越界提交并写回 link mark。宽度按实际像素测量并复测。输入期间不改文档，链接不原子化。图片同样按时显示源码框。判据 `tests/keyboard-experience.test.ts` **16 条**。 |
| `src/editor/link-source-reveal.ts` | `05` `02` | **Typora-style inline link source editing**: while the caret or pointer touches a link, replace the run with a normal inline `notaLinkSource` node containing `[label](href)`. Labels keep link emphasis, destinations keep body ink with an underline, and punctuation stays subdued. Single click selects through the inline source path; Ctrl/Cmd-click opens the destination. Native selection, IME, Ctrl+A and undo remain available. Leaving the run parses it back into a link mark. |
| `src/editor/auto-pair.ts` | `05` `04` `10` | **可选括号与引号配对**（2026-11-01 新建）：半角/常用全角括号、直引号与智能弯引号、只跨插件插入的闭符、空对退格、选区包裹、Tab/Shift+Tab 跨越；开关 `settings.editor.auto_pair` **默认关**，同一开关授权 Markdown 定界符配对。IME 组字期间不动文档，`compositionend` 后延迟恢复普通输入的配对语义。判据 `tests/auto-pair.test.ts` **13 条**，真实编辑器路径和 IME 事件在 `e2e/main.ts`。 |
| `src/editor/paste.ts` | `05` `04` `10` | **粘贴的分发口**（2026-09-28 新建，约 185 行）：⚠️⚠️ **必须排在 `@milkdown/plugin-clipboard` 前面**（PM 按顺序问 `handlePaste`，第一个返回 `true` 的赢，上游那条总会返回 `true`）。四条：网址 → 包链接；有 HTML → 洗净；像代码 → 认语言包代码块（上限 50KB）；其余交给上游（**粘 Markdown 源码 → 富文本**是上游 `parser(text)` 的事，留了记号别补坏）|
| `src/editor/paste-clean.ts` | `05` `04` `10` | **洗粘进来的 HTML**（2026-09-28 新建，约 630 行）：整块删（`script`/`style`/`head`）/ 丢壳（`span`/`font`/`section`，⚠️ `div` 刻意不丢）/ 样式换语义标签。⚠️ 不用 `DOMParser`（没有 jsdom 就不是纯函数、测不了），代价是畸形 HTML 处理不了。⚠️ `<pre>` 的 `data-language` 是**着色活下来的唯一通道**；⚠️⚠️ **两张表**：扩展名族查 `lang-guess.ts` 的 `扩展名表`、语言长名族（`lang-python` / `data-language="rust"`）查本文件的 `语言名表`——只查前者一个都落空，且**不报错**。⚠️ 判据 `tests/paste-clean.test.ts` 25 条 |
| `src/editor/lang-guess.ts` | `05` `04` `10` | **猜代码语言**（2026-09-28 新建，约 490 行）：`按文件名线索` 优先于 `按内容猜语言`，都认不出给空串；另有 `按扩展名推语言`（110 个 id）与粘贴那道闸 `像代码`。⚠️ `像代码` 的三条否决（中文正文 / 少于两行 / 打分不够）错了的症状是「用户粘一段散文进来变成了代码块」；⚠️ 命令行判据按行计分，词表刻意剔掉 `go` / `make` / `node`。⚠️ 判据 `tests/lang-guess.test.ts` 31 条，第八组拿 `refractor.listLanguages()` 核表里每个 id 真的存在 |
| `src/editor/file-kind.ts` | `05` `04` `10` | **这一份是什么类型、该用哪种模式打开**（2026-09-28 新建，约 145 行，纯函数）：`MARKDOWN后缀`（六种，全仓唯一一份）· `后缀()`（⚠️ 挡住 `.bashrc` 那种"点开头就是整个名字"）· `大文件阈值`（⚠️ 是判断不是量出来的）· `降级缘由`（⚠️ `path` 可以是 `null`；⚠️ **两条缘由分开返回**）· `实际模式`。⚠️ 真值源仍是 Rust 的 `commands/workspace.rs::is_markdown`，`tests/file-kind.test.ts` 第一组**读那份 Rust 源码**逐个对（两边编译器都不吭声的那种错只能这么盯）。⚠️ 与 `ui/useFileDrop.ts` 的 `文本后缀` **不是一张表**，别合并。判据 **14** 条 |
| `src/editor/emoji.ts` | `05` `04` `10` | **Emoji 短代码 ＋ 补全面板**（2026-09-27 新建，约 924 行）：**503 条**短代码（十一个分类，最大一档「表情」103 条）＋ 一条输入规则（敲下 `:smile: ` 的空格当场变 😄）＋ 一颗挂在 `document.body` 上的候选面板。⚠️ **一个开关管两件事**（`settings.editor.emoji_autocomplete`：替换 + 面板）——两者都是"编辑器在用户的 emoji 输入上插手"，拆开只会让人"关掉一个还弹另一个"。⚠️ **`输入规则正则` 是导出常量**（`/:([a-zA-Z0-9_+-]{1,}):[ \t]$/`），测试拿同一条去核表里的每一条——防"面板选得到、永远敲不出来"的死行；量词 `{1,}` 不是 `{2,}`（表里有 `:x:` / `:v:`）。⚠️ **面板只画不改**（`Plugin.view` ＋ `replaceChildren`，文档树一个字节都不动；坐标 `coordsAtPos` 现算）；鼠标走 `mousedown` ＋ `preventDefault()`（否则 WebKit 抢焦点、光标丢），键盘走 `handleKeyDown`。⚠️ **`apply` 里先读 `tr.getMeta(emoji补全键)`**：上下键只改高亮、没改文档，走重算会被前缀重置回 0（症状"按 ↓ 没反应"）。⚠️ **只读实例不挂面板**（分屏预览点击也会弹），输入规则照挂。⚠️ 导出那条路**不受影响**（`editor/export.ts` 建的是 `readOnly` 实例）。⚠️ 判据 `tests/emoji.test.ts` 32 条 |

| `src/editor/heading-on-enter.ts` | `05` `04` `02` | **Typora 式标题**（2026-09-26）：输入期只是段落 ＋ 正文加粗（前缀画在装订线里、不进文档流），**回车才成块**。The pending-heading decoration scanner now skips `table_cell` and `table_header`, so values such as `#ffffff` remain literal cell text instead of becoming H1 previews. |
| `src/editor/table-input.ts` | `05` `04` `10` | **表格快捷输入**（2026-09-26）：`\| a \| b \|` ＋ 回车 ＋ 分隔行 ＋ 回车 → 真表格（`07` 第 55 项①那一半）。⚠️ **2026-09-27 深夜量出一条：敲收尾竖线那条路（输入规则）此前根本走不通**（BUG-51）——真窗口里手打的表格行空格**全是 U+00A0**（WebKit 在**行末**插空格会改用不换行空格），所以 `是空白` 与输入规则的正则都得把它当空白；而那道「匹配有没有盖住整段」的闸还要**`归一空白` 之后再比**（`prosemirror-inputrules` 拼出来的匹配串与文档原文只差这一颗字符，逐字比会在**正当**情况下为假）。⚠️ **文档里那颗 NBSP 一个字节都不动**（`insertText` 换回空格那条路试过，见 `atom-space.ts` 那堵墙）。验法在 `docs/06` §5.36 |
| `src/editor/table-pipe.ts` | `05` `07` | 保留独立的旧转义恢复判据与 39 条测试，供历史回归和后续结构化 GFM 表格处理参考。生产 `handlers.text` 已改为原值文本策略，不再自动生成行首反斜杠；表格单元格内的真实 `|` 由字符引用保护。 |
| `src/editor/table-tab.ts` | `05` `07` `02` | **表格里的 `Tab` / `Shift+Tab`**（2026-10-04 新建，264 行，第 55 项 ②③）：⚠️ 上游 `preset-gfm` 的 `tableKeymap` **已经绑了这两颗键**（`NextCell` = `["Mod-]", "Tab"]`、`PrevCell` = `["Mod-[", "Shift-Tab"]`，各自转手调一次 `goToNextCell(±1)`），所以"中间那一格"两个方向**本来就有人办**——本文件只接上游那条命令**撂挑子**的两种现场：**最后一格 `Tab`**（`TableMap.nextCell` 越界给 `null` ⇒ 键落到 `@milkdown/plugin-indent` 手里，往格子里塞两颗**会写进文件**的空格 ⇒ 现在在下面加一行、光标进新行第一格）与**第一格 `Shift+Tab`**（上游 `indent` 只绑 `Tab` ⇒ 键落到浏览器手里，而它的默认动作是「**把焦点移出编辑器**」，页面上看不出变化、接着打的字却落到别处 ⇒ 现在**吃掉这颗键**、什么都不做）。⚠️ **加行不用上游 `addRow`**：它按 `tableRole` 找节点，而 `preset-gfm` 那条独立的表头行 `table_header_row` 与 `table_row` 摊出**同一个 `"row"`**、抢同一个槽位、**谁在 `schema.nodes` 里靠后谁赢**（那个次序不归本仓管）——真落到表头行上拼出来的是 schema 不合法的文档，所以走 `行格类型`「**先认名字**（与 `preset-gfm` 源码同名）、认不到才退回角色表」。⚠️⚠️ **"认键"得看 `keyCode`**：GTK/X11 上 `Shift+Tab` 送到网页里的根本不是 `Tab`——X 发的是另一个 keysym `ISO_Left_Tab`（`0xFE20`），WebKit 给不出名字，于是 `event.key` 是 `"Unidentified"`（`code` 也是空的），只有 `keyCode` 还是 `9`；上游 `prosemirror-keymap` 认键正是先查 `keyNames[event.keyCode]`。**这一条是"单测全绿、到真窗口却是坏的"那个故事的出处**（只比 `event.key === "Tab"` 的那一版，`Shift+Tab` 会被放行给浏览器 ⇒ 焦点静默飞出，`docs/06` §5.48 记着六位判官）。⚠️ 表格之外一律放行（表格外的 `Tab` 照旧缩进）；⚠️ **不改上游 `tableKeymap`**、**不给 `CellSelection` 写特例**、**不碰源码模式**。⚠️ 挂载点在 `create.ts` 的 `.use()` 链上，排在 `配对处理` **后面**、`indent` **前面**（见 `docs/05` §4.21）|
| `src/editor/table-enter.ts` | `05` `07` `02` | **表格普通回车**（2026-10-23 新建，38 行）：用 `$shortcut` priority 110 接管裸 `Enter`；中间格走下一格，末格复用 `表格Tab处理` 加行，`Mod+Enter` 仍退出表格，`Shift+Enter` 仍软换行。判据并入 `tests/table-tab.test.ts`。 |
| `src/editor/table-context.ts` | `05` `04` `02` | 表格结构命令：按行列数重建当前表、只对当前列设置左/中/右对齐、上下移动行、左右移动列、复制表格与格式化表格源码。列宽拖动已移除；这里不保存任何列宽。对齐判据在 `tests/table-align.test.ts`。 |
| `src/editor/empty-paragraph.ts` | `05` `06` | **空段落不写 `<br />`**（2026-09-26 第二轮）：把空段落从序列化里整条跳过 ＋ `文档别导出空根` 兜住"整篇皆空段落"（**两条必须成对，拆开一个就让空文档的分屏右栏卡在「正在准备编辑器…」**）。⚠️ 实测：本仓默认配置下上游本来也不写，这条是把行为**钉死**；空文档存盘实测 0 字节 |
| `src/editor/diagram-view.ts` | `05` `04` `10` | **Mermaid 图表的 NodeView**（2026-09-26）：全仓**第二个** `$view`，负责源码编辑态、预览、文档属性同步与事件边界。⚠️ 渲染失败绝不回写文档。2026-10-31 把 Mermaid 渲染、主题读取和 LRU 缓存拆到 `diagram-render.ts`，主文件只保留视图生命周期。📌 **2026-11-04**：图表源码的 CodeMirror 与加载前 textarea 接入 `code-block-boundary.ts` 的四向首尾退出 |
| `src/editor/diagram-render.ts` | `05` `02` | **Mermaid 渲染层**：串行化全局 Mermaid 配置、按正文纸面读取明暗与主题色、生成 mindmap 配色、LRU 结果缓存和失败清理。宽度上限取 `viewBox` 自然宽；渲染结果仍只交给调用方，不写文档 |
| `src/editor/live-toc.ts` | `02` `04` `05` | Display-only live rendering for a standalone `[TOC]` paragraph. Headings are collected from the current document, links jump within the editor, and Markdown source remains unchanged. |
| `src/editor/html-sanitize-policy.ts` | `02` `05` | 块级 HTML 的标签、属性、危险标签与 URL 白名单；测试直接读取纯策略，不加载 DOMPurify |
| `src/editor/html-sanitize.ts` | `02` `05` | DOMPurify 的按需运行层；仅首次渲染 HTML 块时加载，主编辑器启动不解析净化库 |
| `src/editor/lang-icon-registry.ts` | `02` `05` | 93 个真实语言图标的异步注册层；首帧先用轻量字母徽章，chunk 到货后原位升级为 logo，打开语言选择器时等待完整表 |
| `src/editor/math-view.ts` | `05` `04` `10` | **公式就地编辑与预览**：开合面板、源码写回、行内/块级预览；行内源码按真实字形像素测量并在字体稳定后重测。行内源码为空时完全不显示预览框，首个字符进入后才创建 KaTeX 预览。每次源码输入保持输入框焦点和光标位置，避免正文覆盖光标落到闭 `$` 后。`$$` 公式块的 CodeMirror 接入与普通代码块相同的四向首尾退出。预览按源码缓存，只读实例继续只画上游 `toDOM` |
| `src/editor/math-inline-preview.ts` | `05` `04` | **行内公式视口层预览**：预览挂到 `document.body`，按公式包围盒中心与底边定位；监听视口滚动／缩放并只接受可见状态。固定定位不进入段落或编辑器滚动溢出，因此不产生下方空行；盒内 flex 居中，KaTeX 另写明居中与 `margin`。假 DOM 用例覆盖首次显示、锚点计算和脱离文档流 |
| `src/editor/math-inline-input.ts` | `05` `04` | **行内公式源码边界与焦点**：左右键只在源码起止边沿退出到 `$` 外侧，判断 `selectionStart/End` 并阻止同一按键继续冒泡覆盖 ProseMirror 选区；输入框聚焦与公式面板编辑态分别给 `.ProseMirror` 加类，正文闪烁光标只要看到任一编辑态就停绘，避免焦点争夺时双光标 |
| `src/editor/math-inline-boundary.ts` | `05` `04` | **正文到公式源码的键盘入口**：折叠光标位于公式右侧边界时，Left 将公式改成 NodeSelection；NodeView 检测 TextSelection→NodeSelection 的边沿后把焦点交给 LaTeX 源码框。贴边本身只显示源码，不抢焦点，因此先得到 `$…$|ABC`，再按 Left 才进入源码编辑 |
| `src/editor/math-inline-measure.ts` | `05` `02` | 行内公式源码框按 `max-content` 尺子测得的实际像素宽度收缩，空值为 1px 光标槽；尺子与源码框统一字距/词距，字体稳定或后续加载后重测。NodeView 首次挂载后的微任务与动画帧补绘也在这里 |
| `src/editor/math-inline-events.ts` | `05` `02` | **公式源码框原生输入事件与 IME 守卫**：组合期间不派发文档事务，`compositionend` 后提交一次最终值；组合态按键不触发公式退出或命令候选 |
| `src/editor/math-render-target.ts` | `05` `02` | KaTeX 目标写入的竞态保护：单调版本只允许最新一次源码设置 `ok` / `error`，供正文格和悬浮预览共用 |
| `src/editor/math-view-source.ts` | `05` `02` | 公式源码的纯读写层：行内节点从内容读取、块节点从 `attrs.value` 读取，写回时按节点类型选择替换内容或节点属性；另提供只读上游 DOM 与错误文本。不持有 NodeView 状态，由 `math-view.ts` 调用 |
| `src/editor/code-block.ts` | `05` `04` `10` | 代码块 NodeView：语言选择器 / 复制 / 折叠。📌 **2026-10-31**：CodeMirror、HTML 预览、KaTeX 数学预览和完整语言表全部按需；只有代码块进入视口或获得焦点时才加载 CodeMirror，远处代码块保留可输入 textarea。代码框开头 Backspace 仍通过 `code-block-lift.ts` 拆回正文。📌 **2026-11-04**：只有源码绝对开头 `←` / `↑`、绝对末尾 `→` / `↓` 越块；中间位置由内部编辑器消费。点击/聚焦 math 围栏会启动 KaTeX 预览 |
| `src/editor/code-block-meta.ts` | `05` `02` `10` | Extends the CommonMark code node with the complete fence info string. `lang` remains the selector language and `meta` preserves the remaining GFM info string through editing, Markdown serialization and exported `data-meta` |
| `src/editor/gfm-table.ts` | `05` `02` `10` | Normalizes GFM table rows before they enter the ProseMirror table schema. Header width is authoritative: short rows gain empty cells, long rows are truncated, and header-only tables remain valid without a synthetic body row |
| `src/editor/code-block-change.ts` | `05` `02` | 代码块 PM→CM 文本同步的最小改动算法：前后缀、UTF-16 代理对和前后缀重叠；单独成薄模块让主包无需加载 CodeMirror。`code-block-cm.ts` 原样转出供旧测试使用 |
| `src/editor/code-block-boundary.ts` | `05` `02` `06` | **源码块首尾的光标退出事务**（2026-11-03）：只有源码偏移 0 的 `←` / `↑` 与源码末尾的 `→` / `↓` 越块；普通代码、LaTeX/Math 围栏、Mermaid 和 `$$…$$` 公式块共用，CodeMirror 与加载前 textarea 使用同一规则。没有相邻文本块时插入空段落。中间位置始终留在内部编辑器 |
| `src/ui/useSelectableUiText.ts` | `03` `04` | **开发者界面文字选择桥**（2026-11-04）：`debug_mode && select_ui_text` 时给根元素写 `data-ui-text-selectable="true"`，关闭后写回 `"false"`；生产默认外壳不可选。正文、CodeMirror、输入框不受开关影响 |
| `src/editor/refractor-runtime.ts` | `05` `02` `07A` | **长尾代码语言表的按需加载层**（2026-10-31 新建）：共享 `import("refractor/all")`，失败允许重试；选择器打开或当前代码块语言未注册时才加载。普通文档只保留 common 62 种，避免数百种解析器常驻网页进程。判据 `tests/refractor-runtime.test.ts` 5 条。 |
| `src/editor/code-block-lift.ts` | `02` `05` `06` | 代码框开头 Backspace 的纯节点转换：`code_block` → 按行拆出的 `paragraph[]`，空行保留；`code-block.ts` 与 `tests/code-block-lift.test.ts` 共用 |
| `src/editor/deferred-snapshot.ts` | `02` `03` `05` `06` | **大文件源码输入的延迟全文快照**（2026-10-25 新建）：连续 CodeMirror 事务只重置一个定时器，到期读取一次 `getMarkdown()`；`cancel()` 清卸载路径，`flush()` 供显式立即交付。⚠️ 保存、导出、切模式必须直接读编辑器，不能等待该定时器。判定不变量在 `tests/deferred-snapshot.test.ts` |
| `src/editor/code-block-cm.ts` | `05` `07` `02` | **代码块里的 CodeMirror 实例**：三个纯函数＋ `创建代码块编辑器()`。⚠️ 两把 `同步中` 锁防回声，自动换行走 `Compartment`。📌 **2026-11-04**：第一行任意列的 `←` / `↑` 走 `leaveHeadCell`，最后一行任意列的 `→` / `↓` 走 `leaveTailCell`；单行块同时属于首尾，加载中的 textarea 同样接四颗键。其余源码行导航仍归 CodeMirror。2026-11-08 起反引号不再进入 `closeBrackets`；Chromium 实键测试验证一个反引号保持字面，括号仍补成 `()`。📌 **2026-10-23 字体**：scroller/content/line 显式用 `var(--font-mono)` |
| `src/editor/lang-picker.ts` | `05` `04` | 代码块那颗语言下拉的**自绘弹层**（2026-09-25）。⚠️ 原生 `<select>` 的 `<option>` 内容是纯文字，**弹层里放不了图标**，所以只能自己画——代价是打字跳转 / 上下键 / 开场滚动 / Escape / 点外面关全得自己补。⚠️ 挂 `document.body`（否则被编辑区滚动容器算进可滚范围）→ 编辑区外、PM 看不见它、**必须自己在 `destroy` 里收**、文档主题 token 够不到（开场从按钮身上抄）。⚠️ 两个实测坑：`scroll` 在**捕获阶段**能收到弹层自己的滚动（"滚动就关"会把刚开的弹层当场关掉，且只在当前语言排后面时才发作）；`高亮` 不能用 `scrollIntoView`（连带滚祖先，同样触发那条） |
| `src/editor/fence-lang.ts` | `05` `04` `02` `10` | 输入 ``` 后的语言前缀补全：普通段落中输入 `mat` 即出现 `math` / `mathematica` / `matlab`，确认后才换成代码块。⚠️ Enter / Tab / Space / 点击才提交，确认前不改文档。📌 **2026-10-25**：按键走编辑区 DOM capture，避免候选显示时 Enter 被普通换行抢走；输入法合成中的 Enter 仍放行。📌 **2026-10-31**：候选首次显示时按需加载完整表并原地重画。弹层挂 `document.body`、按光标定位，↑↓ / Esc / 点外关闭都在插件内收口。判据 `tests/fence-lang.test.ts` 6 条。 |
| `src/editor/lang-icon.ts` | `05` `04` | 语言图标：**字母缩写徽章**（底色＝语言约定色，字色按底色亮度算）。⚠️ 400 个语言没有任何图标集覆盖得全，所以"没图标怎么办"是主路径。⚠️ **2026-09-26 起徽章只是兜底**：先问 `lang-icons-real.ts` 要真图（用户当天指定 vscode-icons：「只支持热门语言即可。但是要画真图标」），问不到才回落。⚠️ 2026-09-25 那句「不含任何厂商图形」的由来（用户口径「不用署名的」）仍然成立，只是现在**许可走 MIT ＋ 版权声明放 `THIRD-PARTY.md`**，所以那条路通了。⚠️ 加语言只动 `颜色表` 一处，对比色同一步算出来 |
| `src/editor/command-state.ts` | `05` `04` | **光标状态的只读观察者**（2026-09-24）：`CommandState` 的形状（`bold/italic/strike/inlineCode/block/inTable/hasSelection` ＋ **2026-10-16 加的 `overtype`**）是工具栏高亮与菜单灰项的第二条判据的契约。⚠️ 它**从不派事务**，只在签名变化时回调；⚠️ **加字段必须同时改三处**：形状、`空状态`、以及 `签名()`——⚠️ 2026-10-16 就漏了 `签名()`（症状：状态栏那个 `OVR` **永远不出现**，因为"变了没有"这一关先把它滤掉了）；⚠️ "当前是哪种列表"靠 `list_item` 的父节点与 `attrs.checked` 判，理由在文件头 |
| `src/editor/overtype.ts` | `05` `04` | **覆写模式**（2026-10-16 新建，用户朋友清单第 12 条「INSERT 键无法使用」）：`覆写插件()` 把"现在是不是覆写"存在**插件 state** 里（`PluginKey<boolean>`），`Insert` 那颗键只翻它、**不改文档**；真打字时若开着且是**单个普通字符**（不组字、不是多字上屏、不在行尾）就把右侧那一个字符顶掉。⚠️ **它必须排在 `history` 之前**（`assemble.ts`）——排后面的话"一次覆写"会被拆成两笔历史。⚠️ 开关是**元数据不是文档改动**，所以状态栏那个 `OVR` 靠 `command-state.ts::签名` 发现它（见上一行）。⚠️ 覆盖粒度是**字符**（与 `code-block-cm.ts` 里 CM 那套无关） |
| `src/ui/font-check.ts` | `04` `02` | **首选字体在不在**（2026-10-17）：系统字体用画布量宽度的三兜底判据；`首选字体` 从 CSS 抠 `--font-doc` 第一项。📌 `Nota WenQuanYi Bitmap Song` 是随包字体，`是随包字体()` 直接判可用并触发 `document.fonts.load`，不再要求系统安装。 |
| `src/ui/print-browser.ts` | `04` `06` | **系统打印入口**（2026-11-01）：Windows 把完整导出 HTML 注入离屏 iframe，调用 WebView2/Chromium 原生打印；保留 iframe 到 `afterprint`，避免 `print()` 提前返回时撤掉打印文档。Linux 对应的 GTK 对话框在 `print_job.rs` / `pdf_print.rs` |
| `src/ui/useQuitGuard.ts` | `04` `02` | **退出前把没存的那几份问一遍**（2026-10-16 新建，朋友清单第 7／16 条「退出软件时对更改进行保存/弹窗」）：订 `nota:close-requested` → 列出脏的那几份 → 问 →（选"全部保存"的）逐份 `saveDoc` → `api.window.quit()`。⚠️ **它与宿主那一半是一对**：`src-tauri/src/lib.rs` 的 `WindowEvent::CloseRequested` 先 `prevent_close()` 再发那条事件，判据（`confirm_unsaved` ＋ 镜像里有没有未保存）写在那里；**只改一边的症状是"叉点了没反应"或"根本没问就退了"**。⚠️ **"取消"＝不收尾**（不回发任何东西）。⚠️ 订阅只挂一次、文档表与存盘函数经 ref 走（每打一个字 `docs` 都是新对象）；文案用模块级 `t(...)`（这一层不画东西，不需要重渲染订阅）。⚠️ **存不上就不退**，与 `closeDoc` 同一条判据 |
| `src/editor/code-preview.ts` | `05` `04` | **HTML 代码块下面那块预览**（2026-10-16 新建，122 行，用户点名「如果代码框语言是html的话，在下面可以直接显示预览，类似流程图那样」）：纯函数 `是HTML(语言)`（`html` / `htm` / `xhtml`，归一化在这一处）＋ `建HTML预览()`（返回 `{元素, 同步, 销毁}` 给 NodeView 用）。⚠️ **沙箱那一条是最要紧的**：`sandbox="allow-scripts"` 而**不给** `allow-same-origin`——两个一起给等于没沙箱（iframe 能自己摘掉那个属性）。⚠️ `srcdoc` 一写就是一个新文档，所以要**去抖 300ms**（否则打一个字就重置一次滚动与表单）。⚠️ **它是编辑时零件**：`.nota-code-preview` 必须在 `editor/export.ts` 的 `整块删掉` 名单里（漏了的话导出的 PDF 里会嵌一份 iframe）。判据 `tests/code-preview.test.ts` **14 条**（纯函数那一半）＋ 开窗目检（`docs/06` §5.67） |
| `tests/code-preview.test.ts` | `02` `06` | **14 条**（2026-10-16 新建）：测 `editor/code-preview.ts::是HTML` 的三组——认得出的三个（`html`/`htm`/`xhtml`）、大小写与两端空白、以及**不该认的那些**（`htmlbars`、`htmlish`、`xml`、`vue`、`markdown`、空串）。⚠️ 中间那一组是"写错的样子全都静默"的那一类：只认小写 ⇒ 预览根本不出现；写成 `startsWith("html")` ⇒ `htmlbars` 也会冒出一个空白框。⚠️ **建 DOM 的那一半测不了**（要真 `document`），沙箱属性与去抖在开窗那一半量 |
| `src/editor/insert.ts` | `05` | 几条**非命令式**的编辑动作：`转成任务列表` / `清除格式` / `表格删行删列删表` / `插公式块`（2026-09-26 加，`docs/07` 第 52 项）。⚠️ 用 `prosemirror-tables` 的**裸函数**（`deleteRow(state, dispatch)`），不是 gfm 的 `deleteSelectedCellsCommand`——后者要 `CellSelection`，而菜单进来时只有普通光标。⚠️ `插公式块` 同理：`@milkdown/plugin-math` **没有插入命令**，而**不能用 `setBlockType`**（它会把当前段落的文字留成内容，而 `math_block` 存盘读 `attrs.value` → 字从文件里消失） |
| `src/editor/headings.ts` | `02` `05` `10` | **大纲抽取**（2026-09-27 新建，约 100 行）：`extractOutline` ＋ `OutlineItem` 从 `src/ui/outline.ts` **整段搬来**。⚠️ 搬家的理由是**依赖方向**——`src/editor/` 从不 import `@/ui/`，而「内容目录」这条命令（`editor/toc.ts`）与侧栏「大纲」页要的是**同一份判据**；留在 `ui/` 那边就得让编辑器反向依赖界面层。⚠️ 两个消费者：`ui/Sidebar.tsx` 的「大纲」页 与 `editor/toc.ts` 的「内容目录」。⚠️ `ui/outline.ts` **文件名没改**（"outline" 仍与侧栏那一页对得上），只留 `countText` / `Counts` / `isCjk`。⚠️ 已知的宽松模式分歧照旧：`#标签`（井号后没空格）在宽松档下**文档树里是段落**，那句正则仍把它算进大纲 |
| `src/editor/toc.ts` | `05` `02` `10` | **内容目录（TOC）的纯文本那半**（2026-09-27 新建，约 200 行）：`生成目录` / `锚点` / `算目录块` / `找目录` / `替换目录` / `是目录标记`。⚠️ 形状是**一段普通 markdown 列表**，两头用导出常量 `目录开始标记` / `目录结束标记`（`<!-- nota:toc -->` / `<!-- /nota:toc -->`）夹住——**不是粒子节点**：要能在源码模式里看见、能整个删掉，也不必碰 schema。⚠️ **它是快照，不会自己变新**（有意为之，理由写在文件头：实时更新要么加 NodeView 要么每次按键全文序列化，且"程序替用户改他写的东西"违背本仓对 `lax-heading.ts` 那条"存盘会改字"的立场）；**再点一次命令 = 原地更新**。⚠️ 锚点走 GitHub 口径（转小写 / 去标点 / 空白转 `-` / 重名加 `-1`）；**编辑区里点目录链接不跳**（与 `footnote.ts` 的"不跳转"同一个边界口径），**导出的 HTML 里能跳**（`editor/export.ts` 给 `h1..h6` 补 `id`）。⚠️ 与侧栏大纲**同源**，都用 `editor/headings.ts` 的 `extractOutline`。⚠️ 判据 `tests/toc.test.ts` 22 条 |
| `src/editor/find.ts` | `05` `04` | **一份匹配逻辑，两个编辑器用**（2026-09-24）：纯函数 `在文本里找匹配` + ProseMirror 那侧的装饰插件（源码侧的适配器在 `source.ts`）。⚠️ 三件事写在文件头，改之前先读：① 逐**文本节点**匹配而不是把全文拼起来（拼起来会造出跨块命中）；② 零宽命中一律丢（否则 `全部替换` 原地打转）；③ 高亮**只是装饰**，不进文档、不进撤销栈。📌 **2026-10-16 加了通配符**（用户朋友清单第 9 条）：`FindOptions.wildcard` ＋ `通配符转正则()`——`*` 配任意多、`?` 配恰好一个，判据是**先转义整条查询、再把那两颗换回来**（顺序反了的话 `.` 之类就跟着变成元字符了）；⚠️ 它与正则那颗**互斥**（`FindBar` 的 `失灵` 判据管着） |
| `src/editor/scroll-into-view.ts` | `05` `04` `10` | **把正文位置滚进视野**：`滚动到位置` / `滚动到可见`，以及 `读滚动比例` / `读元素滚动比例`。后一个直接吃 `scroll` 事件的滚动容器，供高频滚动记账使用，避免每个触摸板事件都反查容器并读取计算样式。⚠️ **不用 `tr.scrollIntoView()`**——PM 读浏览器选区，点侧栏/查找条时会静默不滚；也**不用 `元素.scrollIntoView()`**，那会把整个 WebView 一起滚。 |
| `src/editor/writing-modes.ts` | `05` `04` | **专注 / 打字机**（2026-09-24）：PM 插件 + 两个编辑器共用的 DOM 小工具（`找滚动容器` / `滚到正中`）。⚠️ 专注模式压暗的是**同层兄弟**（另一种"除当前行外全部压暗"的写法在嵌套下必错，`opacity` 不会因为子元素又亮回来而恢复）；⚠️ 源码那一侧的压暗靠 CSS 的 `:not()`，只发当前行**一颗**装饰（见 `source.ts`）。2026-11-28 adds deferred centering and a pure viewport-padding calculation used by `mode-scroll.test.ts`. Focus decorations now mark only the caret path; CSS dims the remaining siblings. |
| `src/editor/focus-scope.ts` | `05` `04` `07A` | **Focus scope ranges**: paragraph mode keeps the current text block bright; sentence mode splits plain text on Chinese and English terminal punctuation, decimal points, domains, closing marks and whitespace. The same pure range calculation feeds ProseMirror inline dim decorations and CodeMirror mark decorations. |
| `src/editor/large-doc.ts` | `02` `06` | Long-document thresholds shared by viewport virtualization and future optional-feature suspension. `tests/large-doc-performance.test.ts` checks the threshold boundary and the benchmark wiring. |
| `src/editor/viewport-visibility.ts` | `02` `06` | Shared near-viewport observer, deferred registration and scroll-settled work queue. Math, diagrams, media, HTML and code blocks must use it instead of private observers. |
| `src/editor/lazy-prism.ts` | `02` `06` | Viewport-driven syntax highlighting for long documents, with eager behavior retained below the large-document threshold. |
| `src/editor/heading-id.ts` | `02` `06` | Parse-time heading ids and heading-only debounced updates. `tests/heading-id.test.ts` verifies duplicate ids and transaction scoping. |
| `src/editor/markdown-change.ts` | `02` `05` | Debounced change delivery without the stock listener's initial serialization. |
| `src/editor/math-view-deferred.ts` | `02` `06` | Long-document formula NodeView tier controller. It creates lightweight virtual and rendered states and promotes to the full editor only for the active formula. |
| `src/editor/image-attrs.ts` | `05` `04` | **图片装载兜底**（2026-09-24）：上游 `preset-commonmark` 少写 `\|null`，不带 title 的图**装载时被整节点丢掉**（存盘丢图）。挂 `$remark` 插件在 mdast 上抹 `null`。⚠️ `create.ts` 里 `.use(补全图片属性)` 不许删；只读实例也要走这条路。文件头有实测记录 |
| `src/editor/video-view.ts` | `05` `04` `10` | **图片/视频 NodeView**：视频判据仍按后缀；📌 本地图片先解析绝对路径，再走宿主 `nota_image_data_url` 取 data URL；相对路径用 `CreateOptions.文档路径`，源码不变。修掉 asset 协议在中文路径/SVG/dev server 下的破图。`tests/image-source.test.ts` 6 条专测路径。 |
| `src/editor/math-macros.ts` | `05` `10` `04` | **数学宏表**（2026-09-24）：physics 的 108 条宏 + 每条的样例 + `PHYSICS_EQUIVALENTS` 对照表，交给 `create.ts` 的 `katexOptionsCtx`。⚠️ KaTeX 官方无 physics、`katex-physics`（2019、无 LICENSE 文件）**刻意没引**，这是 Nota 自己写的表。⚠️ 三条硬约束（参数带花括号 / **KaTeX 的宏完全不支持可选参**——上一版这条写错了 / 星号不吃）与默认关的理由（重定义 `\div` `\Re` `\Im`）在文件头；**做不到的写法**逐条在 `10` §11.1。⚠️ 改表要连带改 `10` §11 与试验台的 `#math` 场景（它把每条真渲染一遍，**并且比对照表**） |
| `src/editor/export.ts` | `05` `10` | **导出 HTML**（2026-09-24）。⚠️ 走**同一条渲染路径**：起一个只读 Milkdown 实例、摘它渲染出来的 DOM——`DOMSerializer` 那条路会丢掉宽松模式下的标题显示与任务项方框，导出对不上屏幕。⚠️ 摘零件**分两半**（**2026-09-27 定的**）：**装饰**按 `^nota-` 前缀一条规则洗掉（不是拿正则洗字符串）；**容器**（行号 `.nota-code-gutter`、语言选择器 `.nota-code-lang-wrap`、图表按钮条与源码框、公式面板与悬浮预览）**摘了类名元素还在**，必须逐个登记进 `整块删掉`——漏一个就跟着导出走。⚠️ 摘之前 `await 等异步渲染`，离屏子树钉 `data-ui-mode="light"`。⚠️「含样式」嵌**三份** `?inline`（`theme/base.css` ＋ `editor.css` ＋ `katex.min.css`）＋限域文档主题（压在最后），不是另写一份——另写就是第二个真相源。⚠️ **三份的名单是 2026-09-27 定下来的**：编辑区拿的十来份 CSS 里，`code-block.css` / `math.css` / `marks.css` / `diagram.css` 的规则几乎全挂在 `.nota-*` 上、摘完一条不命中 |
| `src/ui/useExport.ts` | `02` `04` `10` | 导出与打印的编排。⚠️ 正文**从编辑器拿，不是从 `doc.text`**；主题取不到**不算失败**。📌 2026-10-25 新增 `导出自定义(id)`：按设置中的格式/参数/样式文件/定位开关运行，并与 `导出为(id)` 共用 Pandoc 探测和 PDF 浅色闸门。`pandocGate` 会保留等待中的自定义配置。默认落点仍是设置目录 → 文档目录 → 保存对话框。 |
| `src/ui/useExportFeature.ts` | `02` `04` | `useExport` 的稳定默认设置包装：设置尚未到岸时使用 `启动导出设置`，避免对象和菜单身份每帧变化；对外同时交出最终 `exportSettings` 与完整导出出口 |
| `src/ui/export-templates.ts` | `02` `04` `06` | **自定义导出器模板与命令 id**：九种默认模板、可添加模板、`自定义导出命令(id)`、按格式生成 `--reference-doc` / `--css` / `--include-in-header` 参数。样式路径统一为 `/` 并按双引号转义 |
| `src/ui/export-menu.ts` | `02` `04` `06` | **动态导出菜单**：固定 PDF / HTML 两档 / 图片在前，分隔线后按用户顺序列出自定义导出器；每次设置数组变化都重建菜单 |
| `src/ui/settings/panes/ExportPane.tsx` | `02` `04` `06` | **Typora 式导出设置**：固定项与自定义项两段、添加模板弹窗、删除/排序/改名、格式参数、样式文件、定位开关；嵌套弹窗使用 `data-modal-layer` 让外层设置焦点陷阱让路 |
| `src/ui/SidebarContextMenu.tsx` | `02` `04` `06` | **文件侧栏操作弹层**：操作标题与关闭按钮、新建/打开/刷新、列表与树形切换、当前目录、路径复制与文件定位；与菜单栏和子菜单共享 `--radius-sm` 外壳圆角。未打开工作区时菜单仍可从空文件页唤出，新建文件夹、搜索与刷新置灰，新建文档和打开文件夹可用 |
| `src/ui/useSettingsFile.ts` | `02` `04` | 设置文件的两件事（2026-09-24 从 `App.tsx` 搬出）：`openConfigDir` / `resetSettings`，落点是「偏好设置 → 通用 → 高级设置」那一组。⚠️ **恢复默认把后端返回的那一份整个换上去**，前端不自己拼默认值（拼了会出现「恢复之后有几项还是老值」，且只在那几项上）；⚠️ 打开那个目录走 `api.settings.openDir()`——**路径的取法与「打开」这一步都在后端**，前端既不该拼 `~/.config/nota`，也不该自己拿路径去调 `plugin-opener`（Tauri 的 ACL，BUG-27） |
| `src/ui/useUiMode.ts` | `02` `04` `10` | **"现在到底是浅色还是深色"的唯一判据**（2026-09-25 新增）：`ui_mode` 三档解析成 `"light"` / `"dark"`，**订阅 `matchMedia`**（只有 `auto` 那档挂监听）。⚠️ 抽出来是因为有三个问的人（「外观」那两张缩略图、「文档主题」那页显示的哪套、`useDocTheme`/`useZoom` 取哪份），各写一份就会出现"面板说深色、缩略图是浅色"。⚠️ 别改成直接读 `settings.ui_mode`——那就把 `auto` 那档吃掉了。⚠️ 它只管**界面**的明暗；文档主题那条由 `useDocTheme.ts` 的 `深色专用在生效` 接着判 |
| `src/ui/useAppearance.ts` | `02` `04` `10` | **「外观」那两条轴的接线**（2026-09-25 新增）＋ **2026-09-27 起把缩放那三档的动作转出去**（放大/缩小/实际大小 → `App.tsx` → `ui/useCommandTable.ts`；转的是同一个 `useMemo` 过的对象，别再包一层）：界面主题落进 `<html>` ＋ 缩放落到 webview。⚠️ `applyTheme` 的**退订函数必须交出去**（BUG-7：不接返回值就是每次设置变化再挂一个 `matchMedia`，旧的从不移除，而 `paint()` 幂等所以症状不明显）。⚠️ 两条轴同住一页、落点却完全不同（写 DOM 属性 / 调 webview），合成一处的理由是"改外观那一页时知道代码在哪"。⚠️ **`[appearance]` 那半张表不在这里**（各有各的读者）；**文档主题也不在这里**（`useDocTheme.ts`，2026-09-23 那条界面/文档的线）。⚠️ 调用位置**必须在 `updateSettings` 之后**（缩放的滚轮档要落盘） |
| `src/ui/useZoom.ts` | `02` `04` `10` | **界面缩放 ＋ 键盘那三档**（2026-09-25 新增，把 `appearance.zoom` 与 `ctrl_wheel_zoom` 接上；**2026-09-27 加 `view.zoomIn/zoomOut/zoomReset`**）。⚠️ 键盘与滚轮共用 `应用缩放(值)`，但键盘那三档**不看** `ctrl_wheel_zoom`、**不跟** `ctrl_wheel_target` 走（理由在文件头：那两格管的是滚轮）。⚠️ 复位是 `Ctrl+Shift+0`——`Ctrl+0` 是本仓「正文」，撞车由 `tools/menu-harness` 的 `#accel` 场抓到。⚠️ 走 **`webview.setZoom()`** 而不是 CSS（这条应用 `100vh` 撑满，CSS 放大后内容比窗口高、底边被切；判据表在文件头）。⚠️ Ctrl+滚轮**自己写**：实测这一套 WebKitGTK 不因 Ctrl+滚轮缩放页面，不存在重叠。⚠️ 滚轮是热路径：**立刻改、攒 400ms 再落盘**，累加按"已经落到 webview 上的值"算（按设置算会连滚五格只动一格）。⚠️ 写回 `appearance` 要**整张表**一起给，设置还没到就什么都不写。⚠️ 上限下限与 `AppearancePane` 里那个 `NumberInput` 的 min/max/step **必须一致** |
| `src/ui/useDocTheme.ts` | `02` `04` `10` | 文档主题的应用 / 切换 / 打开主题文件夹。⚠️ 与 `applyTheme`（界面主题）**分开**：界面主题纯写属性、文档主题要取回来 + 限域、是异步的。⚠️ 取 CSS 那条有 `alive` 标志。⚠️「只作用于编辑区」的保证在 `styles/doc-theme.ts`。⚠️ **槽**（`useDocThemeSlot`）让 `dark_theme_separate` 打开后读写同一个深色槽。📌 **2026-10-25**：删除 `minimal/adwaita/latex → *-dark` 的隐式配对；界面深色不再改写用户选择的浅色文档主题，判据 `tests/doc-theme-mode.test.ts`。📌 **2026-11-22**：系统明暗、界面风格和主题重绘都会重算选区自适应色板。 |
| `src/ui/useChromeVisibility.ts` | `02` `04` | 状态栏 / 格式化工具栏的显隐（2026-09-25 从 `App.tsx` 搬出）。⚠️ 两条都**不是 state 而是 `settings.appearance` 的派生值**：原来各有一份内存 state，而设置页那两个同名开关没有任何读取者，于是"菜单里关掉重启就回来、设置里关掉什么都不发生"。⚠️ **不要退回 state**——再存一份就得再对齐一次，而"对齐"总会被某条路径漏掉（`docs/07` §2）。⚠️ 写回时 `appearance` 要**整张表**一起给：`updateSettings` 只做顶层浅合并。⚠️ 工具栏那一格是**三档**（`ToolbarMode`：`always` / `hover` / `never`，**默认 `never`**），「悬停」那一档是本文件里一段**量鼠标位置的窥视带**（主区 top 到工具栏下沿），不是 CSS `:hover`——判据表在文件头，改档位要连带 `04` §3.5 的设置页与 `07` 第 2 项。⚠️ **2026-10-04 多了一个出口 `收起工具栏`**（第 49 项）：工具栏右端那颗 × 走它，内容是 `setChrome({ toolbar: "never" })`——**与菜单 `view.toolbarNever` 一个字不差**（`tests/bar-close.test.ts` 组二钉着这一条）。放这儿而不是在 `FormatBar` 里现写箭头，因为"工具栏的显隐"这个状态的主人就是这一份 |
| `src/ui/useToasts.ts` | `02` `04` | 提示条（右下角 toast）的宿主（2026-09-25 从 `App.tsx` 搬出，本文件当时 958 行）。⚠️ 只管**什么时候消失**，文案照旧由调用方给：`error` 8 秒、其余 3.2 秒、**`ttlMs === 0` 是不自动消失**（给“描述状态、不是描述刚做的那件事”的提示用——目前唯一调用点是开机读设置失败，BUG-23） |
| `src/ui/useFocusDim.ts` | `02` `04` `07` `10` | **专注模式压多暗那一档落到 `<html>` 上**（2026-10-04 新增，第 45 项，照 VMark 窗口版补的）。三档 `standard` / `strong` / `stronger` 写 `data-focus-dim`，CSS 按属性选 `--focus-dim`。⚠️ **与 `ui/useCodeBlockPrefs.ts` 同一个手法**（`data-*` 上 `<html>`，不重建编辑器），**默认那一档不落属性**。⚠️ `默认档` 必须与 Rust `FocusDim::Standard`（那个 `#[default]`）**同名**——不一致的症状是"启动第一帧按一个值画、读回来自己跳一下"，不报错、只在慢机器上看得见。⚠️ 这一格**不在 `[focus]` 表里**（那是强制专注那本账），它是 `[appearance]` 的字段。⚠️ 验法**不用截图**：`tests/focus-dim.test.ts` 读五个源码文件把名字对上；压暗本身好不好看仍是目检（`docs/06` §5）。 |
| `src/ui/useLiveTextCounts.ts` | `02` `04` `07A` | Keeps the latest debounced text counts for the active document. The editor publishes counts directly, and the StatusBar ignores snapshots from any other tab. |
| `src/ui/useWindowTitle.ts` | `02` `04` `07` `10` | **窗口标题跟着当前文档走**（2026-09-25 新增，第 51 项）。`{标题}{ •} — Nota`，没开文档是 `Nota`。⚠️ **不是 `document.title`**：原生窗口标题是建窗时的一份拷贝，WebView 之后怎么改自己的 `document.title` 都传不出去，必须 `setTitle`。⚠️ 取后端的 `title`（四条回退算出来的）而不是路径的文件名，为的是和标签栏同一个字符串。⚠️ 验法**不用截图**，读 `WM_NAME` 即可（`docs/06` §5.19）。⚠️ 这一改**动了工装**：`docs/06` §5.3 那套「按名找主窗口」的写法同日改掉了。
| `src/ui/useImmersive.ts` | `02` `04` `05` `07` `10` | **沉浸模式：专注 ＋ 全屏合成的那一件事**（2026-09-25 从 `App.tsx` 搬出，那次是用户说"全屏模式和专注模式也不是那么的好…没有让用户更专注的作用"）。⚠️ 两条**共用一套外壳规则**（`.app[data-zen]`，CSS 在 `styles/app.css` 的「沉浸模式」一节），区别只有"动不动窗口、压不压暗正文"。⚠️ 全屏那一格**从窗口读回来**（`isFullscreen()` ＋ 订阅 `onResized`）：`F11` 只是进全屏的一条路，WM 快捷键/双击标题栏都不经过这里，只翻内存那个值会让菜单的勾和窗口分叉。⚠️ `Esc` 要先让给浮层（`有浮层` 入参）；⚠️ 三条出路（键位 / `Esc` / 鼠标顶到窗口最上面）与进沉浸那条 6 秒提示都写在文件头 |
| `src/ui/tree-options.ts` | `02` `04` `07` `10` | **文件树的口径**（2026-09-28 新建，76 行）：三格——排序档 / 过滤档 / 隐藏文件，`读口径` / `口径键` / `缺省口径`。⚠️ 三格有**三个使用点**（`App.tsx`、`ui/useDocuments.ts`、`ui/Sidebar.tsx`），各写一遍就会有"某个入口的排序跟别的不一样"。⚠️ 口径**随请求递给宿主**（`commands/workspace.rs::TreeOptions`），不让宿主自己读设置——设置是"先改内存再写盘"的，时序上后端可能还拿着旧值。⚠️ `口径键` 是给依赖数组用的字符串指纹（`读口径` 每次返回新对象）。⚠️ `缺省口径` 必须与宿主 `Files::default` 逐格一致（启动那几百毫秒走它），`tests/tree-options.test.ts` 第三组读 Rust 源码对名字与默认值 |
| `src/ui/useAutosave.ts` | `02` `03` `04` `07` `10` | 自动保存的**定时那一半**（2026-09-25）：`autosave_seconds` 停笔 N 秒判是否写原文件；独立草稿计时器在停笔 1.5 秒后保存恢复副本，不受“自动保存关闭”影响。⚠️ 原文件写入仍只走 `saveDoc`，草稿写入走 `api.draft.save`；两者写的是不同位置，不能合并 |
| `src/ui/useDocuments.ts` | `02` `04` `07` | 文档的**开 / 新建 / 存 / 关 / 重载 / 切页**（2026-09-25 从 `App.tsx` 搬出）。⚠️ **切页一律走 `切换文档`**——「切换文件时自动保存」在那儿，而且必须在 `setActiveId` **之前**存（顺序反了会把两份文档的正文互换）；`closeDoc` 那处直接 `setActiveId` 是有理由的例外。⚠️ **`saveDoc` / `切换文档` 读文档列表走 `docsRef`、依赖数组里不放 `docs`**：`openPath` 的身份被 `App.tsx` 的启动 effect 挂着，身份一抖那条 effect 就反复重跑（2026-09-25 踩过，见 `docs/07` §4）。⚠️ `saveDoc` **返回"存上了没有"**，调用方必须看：关一份有未保存改动的文档时，「保存并关闭」那条路上"没存上"与"存上了"差着一整个文件的内容，失败还照关就是把它偷偷降级成「丢弃并关闭」。⚠️ 那个三选一走 `extraLabel`（保存并关闭 / 丢弃并关闭 / 取消），有第三个按钮时**默认焦点给 extra**（`ConfirmDialog`），重载那条**不给** `extraLabel`（语义就是"以磁盘那份为准"）。⚠️ 2026-09-28 起 `loadDir` / `openFolder` 取树时带上当前口径，依赖数组里放的是 `ui/tree-options.ts` 那个**字符串指纹**而不是 `settings` |
| `src/ui/useFileKindMode.ts` | `04` `07` | **这一份该用哪种模式打开**（2026-09-28 新建，约 195 行）：每份只判一次 ＋ 提示条 ＋ 解除降级，判据全在 `editor/file-kind.ts`。⚠️ **只判一次**（长度会变，跟着变会让编辑器在用户打字时自己换模式）；⚠️ 降级压过用户的设置，所以**必须有"用户手动切模式 = 解除这一份"这条出口**（`App.tsx` 的 `updateSettings` 调 `解除降级`）。⚠️ 它**不回答**"这一份是不是 Markdown"：那由 `ui/EditorArea.tsx` 按路径现算 |
| `src/ui/useClipboard.ts` | `02` `04` `05` | **剪贴板四条**（2026-09-25 从 `App.tsx` 搬出）：剪切 / 复制 / 粘贴 / 复制为 Markdown。⚠️ 前三条**不进 `EditorCommand` 白名单**——那张表的判据是"编辑动作（作用在文档上、进撤销栈）"，而它们只读；真正落到文档上的那一下转交 `insertText`。⚠️ 「剪切」**先复制成功再删**，反了会丢字。⚠️ 读系统剪贴板可能被 WebKit 拒（宿主没开权限），被拒时给的话是"请按 Ctrl+V"——那条路走 WebView 自己那条，永远可用。⚠️ 「复制为 Markdown」拿的是**整篇源码**（`getMarkdown()`）、不看选区，没有编辑区时静默返回 |
| `src/ui/useEditorCommands.ts` | `02` `04` `05` | 「把一条菜单命令送进编辑器」（2026-09-24 从 `App.tsx` 搬出）：`run` 转交 ＋「插入链接」先问参数。⚠️ 「插入图像」2026-09-26 **搬去了 `ui/useImageInsert.ts`**（它不只是"问一句再转交"，还要过宿主落盘、挂两个全局监听）。⚠️ 转交时**必须看 `runCommand` 的返回值**，不看它用户只会看到"点了没反应"。⚠️ 传的是 `editorRef` **本体**（身份稳定）不是 `.current`。📌 **2026-10-07 改了两处（第 96 ＋ 102 项）**：① 问的那一句从 `askPrompt`（一行 URL）换成 `askLink`（两个字段），预填规则是"光标处那条链接的现值 → 否则当前选中的文字"；② **`run("link")` 改道**到「插入链接」——格式化工具栏那颗 🔗 走的正是 `按钮.cmd` 这条路（`ui/FormatBar.tsx`），不改道的话它照旧调上游那条 toggle，结果是**给选中的文字挂上一条空 `href` 的链接**。⚠️ 命令表里那条 `link` 本体**留着**（它是"再点一次＝去掉链接"那种 toggle 语义的另一种形态），但界面今天一条路都不走它 |
| `src/ui/useImageInsert.ts` | `02` `04` `05` | **把一张图弄进文档的三条路**（2026-09-26）：对话框 / **粘贴** / **拖入**，三条共用 `落一张`（`api.image.place` → `run("image", {src, alt})` → 按宿主回的**事实**报一句）。⚠️ **粘贴挂在 `document` 的捕获阶段**且只在目标是编辑区里时动手（编辑器会把剪贴板里的图片二进制丢掉；不在编辑区时**一律放行**）。⚠️ **拖入走 Tauri 的 `onDragDropEvent`**（`dragDropEnabled: true` 之下 HTML5 `drop` 拿不到文件），只认"编辑区有焦点"。⚠️ 剪贴板来的图**必须落盘**（宿主退回「复制到 ./assets」），有一句专门说明——这是全仓唯一一处「设置说的和做的不一样」。⚠️ **勾了「上传」时方向反过来**（2026-09-26 第二批加，`api.image.uploadOne`）：**先传、失败才 `place`**——成功就直接写 URL、磁盘上不留第二份；而宿主那条自动路是 `place` **之后**才传。两条方向相反、结果相同：**文档里总有一条能用的地址** |
| `src/ui/EmojiDialog.tsx` | `04` `02` | **「插入 Emoji」那个挑选框**（2026-09-27 新建，约 200 行）：搜索框 ＋ 11 个分类按钮 ＋ 网格，回车选第一条。⚠️ **搜索做子串 `includes`，与补全面板的"只做前缀"故意不一致**（面板是边打边筛，这个框是"我知道我要找什么"；理由写在文件头）。⚠️ 它**只回一个字符**、**不碰文档**：`askEmoji()` 不带请求参数，插哪儿由 `App.tsx` 的 `插入Emoji` 交给 `run("insertText", …)`。⚠️ 11 个分类名走 `分类文案(一类)` 的 `switch` 写成**字面量 `t("表情")`**：`tools/i18n-check.sh` 只认字面量，`t(变量)` 会让这 11 条英文被算成"废键"（FAIL）；⚠️ 也**不能**把 `editor/emoji.ts` 加进检查器的 `文案表文件` 名单（那里的中文是**数据**，进去会把 503 条表项全算成键） |
| `src/editor/footnote.ts` | `05` `10` | **脚注的编号分配 ＋ 插入事务**（2026-09-27 新建，约 190 行）：`脚注事务(state)` 是**纯函数**（吃 `EditorState`、吐 `Transaction \| null`，不碰 DOM），`插脚注(editor)` 只负责 dispatch。⚠️ **这一格不缺节点**——`footnote_reference` / `footnote_definition` 是 `preset-gfm` 自带的，解析与序列化都是上游的，CSS 也早在第 71 项那批写好；缺的只有「从零插一条」。⚠️ **编号取「最小未用正整数」不是「最大加一」**（删过之后补洞，不留洞），**源码模式引的是同一个 `下一个脚注标签`**。⚠️ **两条 `null` 出口**：schema 里没有那两颗节点（没挂 gfm）、光标在**代码块**里（`code_block` 的 content 是 `text*`，硬插会被 `canReplace` 拒而**抛错**）。⚠️ **不重排编号、不跳转、定义一律补在文末**三条边界写在 `docs/05` §4.16。⚠️ 判据 `tests/footnote.test.ts` 30 条 |
| `src/ui/AppDialogs.tsx` | `04` `02` | **浮层那一族的总装**（2026-09-27 新建，约 70 行）：pandoc 面板 ＋ 确认框 / 输入框 / 插图框 / Emoji 选择框。⚠️ **只为 1000 行硬线**从 `App.tsx` 搬出（加了 Emoji 之后 1024 行）；搬的是"浮在正文之上、跟哪份文档无关的一层"。⚠️ 只收**一个 `对话框` 对象**（`ui/useDialogs.ts` 那套 promise 式问答），不摊成十来个 props——漏一个就有一个框**永远关不掉**，且不报错。⚠️ **这里的顺序就是层叠顺序**（后画的盖住先画的） |
| `src/ui/CommandPalette.tsx` | `04` `05` | **统一命令面板**（2026-11-22）：`Ctrl+Shift+P`，搜索框、结果列表、键盘漫游、焦点陷阱和快捷键提示。⚠️ 命令来源是完整菜单表，不另维护动作表；主题、最近文件和插件项都从同一张动态菜单进入。⚠️ 命令执行后先关闭面板，再走 `resolvePick` 与既有 handler。 |
| `src/ui/command-palette.ts` | `04` `05` | **命令面板纯逻辑**：展开菜单叶子、合并主题动态项、去重、搜索评分和跳过禁用项。⚠️ 禁用的命令保留为灰项，作为可发现性提示；Enter 与点击都不会执行。 |
| `src/ui/FirstRunGuide.tsx` | `03` `04` `07A` | **首次启动引导**（2026-11-14）：固定三页，分别是功能概览、简短须知、许可证与第三方声明；许可证复用 `LicenseDialog`。引导在窗口揭幕后由 `useStartup` 打开，跳过、关闭或完成都会写入 `general.onboarding_seen`。不得加入自动轮播、联网内容或强制停留 |
| `src/ui/ImageDialog.tsx` | `02` `04` | **「插入图像」那个框**（2026-09-26）：本地文件 / 网络地址两页 ＋ 替代文字，本地那页带「浏览…」。⚠️ **它不自己算路径**——落点与写法全在 `src-tauri/src/image.rs`（那边 26 条用例），在这儿再算一遍 = 两份实现。⚠️ 所以框里那句说明**只说"看设置"、不预告落点**。⚠️ Esc / 点遮罩 / 主字段为空 三条与另两个自绘框一致。⚠️ 2026-09-26 第二批加了一个**「上传到服务器」勾选框**（默认不勾，且**只有配了服务器才画出来**）：勾了就先走 `uploadOne`，见上一行 |
| `src/ui/file-picker.ts` | `02` `04` | **文件选择入口和回退队列**：先调用系统原生选择器，IPC 不可用时才进入应用内 Promise 队列；筛选、保存后缀、Unix / Windows 盘符根与 UNC 路径算法可独立测试。⚠️ 业务写盘不在这里，选择结果仍交给各命令域。 |
| `src/ui/FilePickerDialog.tsx` | `02` `04` | **应用内文件选择器回退界面**：位置栏、路径栏、文件列表、隐藏文件、新建文件夹、覆盖确认和键盘导航。⚠️ 必须随界面主题变化；新增文件入口都走 `@/ui/file-picker`，优先复用系统搜索、最近文件与书签。 |
| `src/styles/file-picker.css` | `04` | 文件选择器的壳、位置栏、列表、状态栏与宽度断点。⚠️ 只使用主题变量，CDE 等外置主题通过变量获得方角与配色，不需要组件内主题分支。 |
| `src-tauri/src/commands/file_picker.rs` | `02` | **文件选择器只读宿主能力**：列出常用位置、一层目录与新建文件夹。⚠️ 不读文件正文、不保存业务文件；非 UTF-8 路径与隐藏文件判断按平台处理。 |
| `src-tauri/src/commands/native_dialog.rs` | `02` `06` | **系统原生文件选择器**：统一打开、保存和选择目录。Linux 先调用 `nota-gtk4-dialogs`，失败后走 XDG Desktop Portal；Windows/macOS 由 `rfd` 调用各自原生对话框。不得恢复 Linux 的 GTK3/zenity 回退 |
| `tests/file-picker.test.ts` | `02` `06` | 自绘选择器的路径、筛选、保存后缀和依赖契约：`package.json`、`Cargo.toml`、`lib.rs` 与能力清单都不得再出现原生 dialog 插件。 |
| `src/styles/theme-contrast.ts` | `02` `04` `10` | **文档主题明暗判据**：解析 `color-scheme`、`--doc-bg` 与前景色亮度，不按主题 id 写特例。⚠️ 打印和 PDF 的浅色闸门用它；认不出颜色时不阻止，避免误伤浅色主题。 |
| `tests/print-light.test.ts` | `06` `10` | 打印 / PDF 浅色规则：内置深色主题必须被识别，打印与 PDF 共用闸门，PDF 不把活动主题 CSS 交给 Pandoc，中文提示明确要求选择浅色主题。 |
| `src/editor/math-code.ts` | `02` `05` `10` | `math` / `latex` / `tex` 围栏的数学语义：编辑器生成 KaTeX 预览，Pandoc 输入把围栏改为 `$$…$$`。文件里的 Markdown 字节不改。 |
| `src/editor/export-assets.ts` | `02` `05` | 把导出 CSS 的本地字体和图片资源内联成 data URL，保证导出的 HTML/PDF 离开 Nota 后仍能显示 KaTeX 公式。 |
| `tests/math-code.test.ts` | `05` `06` | 数学围栏语言别名、Pandoc 转换、波浪线围栏、未闭合围栏、普通代码保护，以及数学源码区只在选区落进本块时展开的回归。 |
| `tests/export-menu.test.ts` | `02` `04` `06` | 6 条：九种默认模板、添加模板中的 PDF、固定/自定义菜单顺序、样式文件参数、设置页两段与工具栏、命令表动态处理器。 |
| `tests/menu-visual.test.ts` | `04` `06` | 4 条：三类菜单统一圆角、侧栏操作弹层结构与当前列表/树形按钮，以及未打开工作区时文件页仍能打开右键菜单并禁用工作区专属动作。 |
| `tests/export-render.test.ts` | `05` `06` | 导出样式层、KaTeX 字体内联、HTML 预览保留规则、流程图框线居中与数学围栏输出。 |
| `tests/startup-visible.test.ts` | `04` `06` `07A` | **16 条**：主窗口隐藏预热、无网页加载动画、编辑器可输入且文档主题就绪后显示、任务栏入口延后、字体诊断延后到揭幕后、Milkdown 根节点先接入、旧实例不清空替代实例、大型主题只保留一份绘制缓存、macOS 开关跟随主题色。 |
| `tests/panel-motion.test.ts` | `04` `06` | **4 条**：左右栏使用绝对定位与 `transform` 合成层，编辑区按 data 属性一次让宽，右栏宽版宽度同步，减少动态效果时关闭面板过渡。 |
| `tests/onboarding.test.ts` | `03` `04` `07A` | **7 条**：设置默认值、旧设置兼容、揭幕后触发、三页上限、许可证复用、关闭持久化、关于窗重开入口和中英文字符串对账。 |
| `src/ui/EditorPane.tsx` | `05` | "那个 div 从不被 React 重渲染"是硬约束。⚠️ 2026-09-24 起句柄上还有**查找五条**与 `focus`；`onCommandState` / `onFindStatus` / 两个写作开关**都走 ref 读**（不重建实例），只有 `doc.id` / `mode` / `strict` 才重挂。⚠️ **2026-10-07 拆过（第 89 项）：1171 → 800 行**，搬出去六份（下面六行）——每份都是一件事，**边界是"搬出去的那几件事别再搬回来"**（文件头那张表列着谁在哪儿）。⚠️ 拆的是**六个不同的缝**，不是按行数对半砍。📌 2026-11-01：Vim 指示器若引擎回调尚未到达，用 `vimInput.enabled` 推导初始 `-- NORMAL --`；否则新进程窗口会只显示块光标而没有模式标签。📌 2026-11-28：typewriter mode measures the pane with `ResizeObserver` and republishes its scroll clearance after resize. |
| `e2e/perf.ts` | `06` | Real-editor long-document benchmark. Generates mixed or rich documents or loads an external fixture; records open, typing, frame latency, long-jump and point-to-point scroll timings, DOM counts, heap, plugin decorations and optional observer/mutation diagnostics. Run through `npm run bench:large-doc`. |
| `tools/bench-large-doc.mjs` | `06` | Headless Chromium driver for `e2e/perf.ts`; builds the existing E2E bundle, runs each configured size sequentially and writes a JSON report. It never installs or replaces application packages. |
| `src/ui/VimStatusOverlay.tsx` | `04` `05` | **Vim 模式提示的 body portal**（2026-11-01）：跟随 `.editor-pane` 可视矩形固定在左下角、标签栏上方；正文滚动时不动，`ResizeObserver` 跟随侧栏/窗口尺寸。⚠️ 不要再放回滚动容器里做绝对定位 |
| `src/ui/element-inspector.tsx` | `04` `07A` | **开发者元素悬停检查**（2026-11-01）：只在 `debug_mode` 与 `general.element_inspector` 同时开启时工作；body portal、`pointer-events:none`，显示计算字体/颜色/尺寸/内边距，并避开视口边缘 |
| `src/styles/element-inspector.css` | `04` `07A` | **元素悬停检查的外观**：目标轮廓与信息卡，固定定位、零指针命中、上层 `z-index` |
| `src/ui/FrontMatterBanner.tsx` | `04` `05` | 正文上方那条 **YAML front matter 横幅**（2026-10-04 第 64 项；2026-10-07 从 `EditorPane.tsx` 拆出，第 89 项，333 行）。⚠️ **改的路只有一条**：`runCommand("frontMatter", …)`——那段文本归编辑器那一侧持有，这里绝不自己拼一份存起来（两处各存一份的话，插件整篇替换文本之后横幅里那份就成了旧的）。⚠️ 文本由外面**推**进来（`同步(markdown)` 走 `useImperativeHandle`），**不进 React 状态**：每敲一下重渲染整棵树，而且"编辑器报来的"与"React 记着的"两份会互相追。⚠️⚠️ **切源码模式时它照样挂着**（那一档只渲染 `null`）——状态要一直跟着，否则切回来是切走那一刻的旧内容；**不要**改成"源码模式下不渲染这个组件"。⚠️ 输入框**受控但不跟文档走**（回声识别靠 `前置块基准Ref`），无脑覆盖会把用户正打的字顶掉。⚠️ 「删除」是**两击确认**（`删除确认毫秒` 4 秒），不是弹窗——为一行 YAML 把 `useDialogs` 那一套从 `App` 一路传进来不值当 |
| `src/ui/pane-editors.ts` | `05` | **那三个实例各传哪些选项**（2026-10-07 从 `EditorPane.tsx` 拆出，第 89 项，239 行）：`建所见即所得编辑器` / `建源码编辑器` / `建预览编辑器`。⚠️ 三种口径：`physics` / `inlineMarks` / `标点` / `自动更正` / `emoji` / `智能符号` / `strict` **只有所见即所得那一份传**；预览那一份要跟主编辑器**逐项一致**（否则 `==甲==` 左边高亮、右边光秃秃，用户会以为分屏坏了），但**不传 `自动更正`**（只读，是死代码）、**不传 `emoji` / `智能符号`**（只读里弹补全面板只是噪声）。⚠️ **造了不负责拆** |
| `src/ui/useEditorSettings.ts` | `05` `04` | **设置 → 编辑器开关**（2026-10-07 从 `EditorPane.tsx` 拆出，第 89 项，92 行）：`use编辑器开关(markdown)` → `{行内扩展, 标点, 自动更正}`。⚠️ 依赖**逐字段**、不是整个 `markdown` 对象（挂整个对象的话改任何一个设置都会重建编辑器，撤销栈与光标一起没）。⚠️ 六个标点字段**一律重建**（热更新会静默不生效）。⚠️ `undefined` 落回出厂值，其中 `自动更正 = true` |
| `src/ui/useEditorSettings.ts`（2026-11-01） | `05` `04` | 同一入口现在还收 `markdown.autolink` 与 `editor.auto_pair`，输出自动链接、基础括号配对的实例级开关；任一改变都会重建编辑器。两者默认值都是开。 |
| `src/ui/useEditorHandle.ts` | `05` | **十三条句柄命令的转发**（2026-10-07 从 `EditorPane.tsx` 拆出，第 89 项，98 行）。⚠️ 每一条都带 `?.` ＋ 安全默认值，**它绝不抛**——建 / 拆实例那一瞬间落进来一条命令，抛出去会把整棵 React 树带走。⚠️ `setMarkdown` 那一格还要更新 `最新文本Ref` 并推给预览句柄。⚠️ 与 `EditorPane.tsx` 是**类型上的环**（`import type` 会被擦掉） |
| `src/ui/useCursorSnapshot.ts` | `05` `07` | **选区快照 → 后端镜像**（2026-10-04 第 14 项；2026-10-07 从 `EditorPane.tsx` 拆出，第 89 项，103 行）：报来一份选区就**压 250ms** 再推 `api.doc.cursor`。⚠️ 编辑器那边去重的键是"快照变没变"，这里的键是"多久没推过了"——只挪光标不改字不触发 `sync`，所以"光标停在哪儿"完全靠这一条。⚠️ 推失败**只吞掉**（给插件看的旁路，下一笔事务自愈）。⚠️ **清定时器由外面在清理函数里调**：挂载一拆，那一笔会打在**已经换掉的那份文档**的 id 上 |
| `src/ui/TopBar.tsx` | `04` `02` | 顶栏（纯展示；2026-09-23 从 `App.tsx` 拆出）。⚠️ `hideMenuBar` 的真假来自**后端返回值**，别按平台判 |
| `src/ui/TabBar.tsx` | `04` `02` | 标签栏（纯展示）。⚠️ "关之前要不要存盘"**不在这里**——`confirmReq` 在 `App.tsx`。⚠️ **2026-09-27 起有右键菜单**（目前只有一条「在新窗口中打开」）：**不是"把标签搬过去"**（新窗口是另一个进程，旧窗口这份照旧开着），**没有路径的标签那一条是灰的**，弹层复用 `MenuPopup` 但锚点是自己搭的零高度 `.tab-menu-anchor`（`styles/app.css`），关闭走 `mousedown` ＋ `resize`/`scroll`，`onContextMenu` 里必须 `preventDefault()`。⚠️ **2026-10-04 起这是全应用唯一的例外**：`ui/ContextMenu.tsx` 在 window 的**捕获相位**装了一个全局右键监听（**先**跑），`判落点` 里"已被认领 → **不弹**"那一档**连 `preventDefault` 都不做**，就是给这里让路。⚠️ 那一档要是被当成"外壳"处理，右键一个标签就什么都不弹，标签上这份菜单（连同"在新窗口中打开"）从此消失，而且**不报错** |
| `src/ui/useWindowControls.ts` | `02` `04` `10` | **窗口自身的三件事**（2026-09-27）：置顶 ＋ 开发者工具 ＋ **开新窗口**。⚠️ 放一起的理由是它们**只动窗口**（不碰文档也不碰界面）。⚠️ **第三件与前两件性质不同**：前两件动的是**这一个**窗口，第三件是**再起一份进程**，所以它**没有可读回来的状态**、也不需要同步。⚠️ **置顶那个勾必须从窗口读回来**（`isAlwaysOnTop()` ＋ 挂载时一次 ＋ 每次拿到焦点再一次）——用户可能在窗口管理器里自己勾了"总在最前"；⚠️ **开发者工具不留勾**（WebKitGTK 没有可读接口，硬记一定分叉）。⚠️ 传的是**路径不是文档 id**（新窗口那边根本没有这个 id） |
| `src/ui/MenuBar.tsx` | `04` `10` | 菜单栏骨架（`07` 第 40 项）。⚠️ 条目表在 `ui/commands.ts`，这里只管**"哪一栏开着"**；栏里的内容与键盘导航在下面两个文件里。新增菜单项要同时看 `10` 的对标矩阵 |
| `src/ui/MenuPopup.tsx` | `04` | 一层弹层 + 飞出层。⚠️ 子菜单 **portal 到 `body` ＋ `position: fixed`** 那条（父弹层 `overflow-y:auto` 会裁掉它）与"只支持一层子菜单"都写在文件头。⚠️ **2026-09-30 多了一个可选 `heading`**（状态栏那个「字数统计」菜单用它标出"这是哪个菜单"，用户图4 里那一行）：它**不是条目**——收的是**键**、在里面翻译、**不占漫游序号**（当成条目会让上下键多停一格、`aria-activedescendant` 指到一个不是选项的东西上）。⚠️ **2026-10-04 起 `SubMenu`（连 `SubMenuProps`）导出给右键菜单用**（`ui/ContextMenu.tsx` 的三栏：「复制为」/「段落」/「插入」）：那边和这里是**一模一样的东西**，重写一份要把 BUG-17 那条"划过开的 vs 点开的"、坐标系那两条裁剪坑、`focusItem` 那个"state 没变所以 effect 不跑"的坑**全再踩一遍**。⚠️ 它自己**不认位置**，`anchor` 由调用方量好传进来（菜单栏那边量的是父项，右键那边量的是父行） ⚠️ **2026-10-11 多了一格 `top`**（为状态栏那个拼写菜单）：它在弹层最上面留一块（现在装的是**搜索框**），⚠️ **有 `top` 时给漫游钩子 `enabled: false`**（否则开菜单就把焦点按到第一条条目上，输入框里打不进字）。⚠️ 同日还加过一格 `stickyLast`（把最后一行钉在底部），**2026-10-16 随拼写菜单那条「全局设置…」一起删了**——但那条结论值得留着：`position: sticky` 在 WebKit 上**钉不住**（正值负值都试过，`docs/06` §5.63）。 |
| `src/ui/useMenuRovingFocus.ts` | `04` | 漫游 tabindex。⚠️ 吃掉的键**必须 `stopPropagation`**（子菜单套在父弹层里，不拦住父层会把同一个键再处理一遍）；`focusItem` vs `setFocusedIndex` 的差别也在这里。⚠️ **2026-10-04 起右键菜单也用它，而且用它够不到的东西是用两个回调补的**：图标行整排只算**一个**落点，排内 ←→ 走 `onRight(item, index)` / `onLeft()`；⚠️ `onLeft` **一个参数都不收**（签名就那样），所以那边靠一面镜像 `focusedIndex` 的 ref 才知道"现在在哪一排"。⚠️ 别为这件事再写第二套 keydown（派发顺序、焦点落点都要跟它抢，等于把整个 hook 重写一半） |
| `src/ui/context-menu.ts` | `02` `04` `06` | **右键菜单的内容表与落点判据**（2026-10-04 新增，约 270 行）。**纯数据 ＋ 纯函数，不 import React**——分出一份的理由不是"太长"，而是这一份**最容易静默坏掉**：id 打错一个字符不报错，只让菜单里那一条**永远灰着**，而"少了一条能点的"肉眼几乎看不出来。所以 `tests/context-menu.test.ts`（`06`）在 node 里直接读它、逐条对账（本仓没有 vitest/jsdom）。`判落点` 吃三个布尔吐四档（`不弹` / `输入框` / `编辑器` / `外壳`），⚠️ **顺序要紧**：认领 → 输入框 → 编辑器 → 外壳；⚠️ `输入框` 排在 `编辑器` **前面**是反直觉且必须的（公式源码框、图表源码框、代码块语言框都住在 `.editor-pane` 里，见 `ui/accel.ts` 那条 2026-09-26 的教训），且**不许**和 `accel.ts::isOutsideEditor` 合并——那两个问的是两件事、答案故意相反。⚠️ `外壳` 那一档是用户 2026-10-04 选定的「只拦不弹」（另两个选项是"弹一份大半置灰的最小菜单"与"顺带把文件树的重命名/删除做出来"），**代价如实写进了 `04`**：右键侧栏什么都不发生。⚠️ 条目表大量**借 `MENUS` 的现成 id**（借 id ＝ 共用译文，另起一组 id 会让同一个 "Paste" 在表里出现两次、迟早漂）；两份子菜单的父项 `ctx.paragraph` / `ctx.insert` 则是**右键菜单独有**的、`MENUS` 里没有。⚠️ `表里全部id()` 只给测试用（它自己摊 `给行`，不手抄第二份清单）。📌 **2026-10-07：`条目行()` 多了第三个参数 `摊平`**——"把子菜单的壳摘掉、只留它自己那一条"，目前**只有输入框那一档用**：`edit.select` 在编辑菜单里成了子菜单的父项，而输入框那一档要的是**全选**那一条（`ContextMenu.tsx::落到输入框` 里那个 `execCommand("selectAll")`），放一层子菜单渲染出去的话输入框上右键会飞出一层"选当前词"这种编辑区命令——点了什么也不会发生。⚠️ 摊平的是**结构不是名字**（标签与 id 仍然从 `MENUS` 里 `取条目`）——另起一份平行条目表就意味着同一个 "Select" 要写两遍 |
| `src/ui/ContextMenu.tsx` | `02` `04` | **右键菜单那一层**（2026-10-04 新增，约 700 行）：上半是组件 `ContextMenu`（window **捕获相位**的 `contextmenu` 监听 ＋ 分流 ＋ 派发），下半是弹层 `ContextMenuPanel`。⚠️ **为什么要整个接管**：WebKitGTK 那份原生菜单（英文 `Cut / Copy / Paste / Paste As Plain Text / … / Inspect Element`）的文案来自它自己的 gettext 目录、受**进程 locale** 控制，**和 Nota 的语言设置（`src/i18n/`）没有半点关系**——那份表管不着它，所以它改不动，只能拦掉重画（先例：`ui/TabBar.tsx:143` 早就这么干过，那边的注释原话是"不拦的话 WebKitGTK 会弹它自己那份默认菜单"）。⚠️ **图标行整排只算一个漫游落点**（`useMenuRovingFocus` 是线性的，塞不下"一行四颗、←→ 在行内走"）：排里当前那一颗拿 `tabIndex=0`、其余 `-1`，←→ 由 `onRight`/`onLeft` 经 `行内下一格`（**不绕回**）翻格，↑↓ 照旧交给那个 hook。⚠️ 图标按钮**必须** `onMouseDown` 里 `preventDefault`：用户是"**先选中、再右键**"的，不拦就把编辑区的选区抢走，"加粗"会变成"在原地插两个星号"。⚠️ 输入框那一档走**另一套实现**（`落到输入框`，**不经过** `menuHandlers`）：打开时要**先记下 `selectionStart/End`**（漫游钩子一开就把焦点挪到菜单第一项上），点条目时再还回去——否则撤销/重做/全选那三条 `execCommand` 全都作用在菜单按钮上，等于全废。⚠️ 写剪贴板一律走 `editor/code-block.ts` 的 `writeClipboard`（本仓**唯一**一条写剪贴板的路），不许另写第三条。⚠️ 它是**组件不是 hook**（hook 返回的元素不会自己进树），`App.tsx` 里画一次；没开时返回 `null`，画出来的东西 portal 到 `document.body`；关闭走 `mousedown` ＋ `resize`/`scroll`（捕获），判据是 `data-context-menu` 而不是面板 ref（子菜单也 portal 出去，和面板没有 DOM 亲缘关系） |
| `src/ui/context-menu-spell.ts` | `02` `04` | Spell-check context actions, split from `ContextMenu.tsx` so implementation and menu-presentation limits stay separate. |
| `src/editor/markdown-syntax-style.ts` | `02` `05` | Resolves document-dominant Markdown syntax (Setext, bullet marker, ordered delimiter) with settings as fallback, then maps it to remark stringify options. |
| `src/editor/caret-ownership.ts` | `02` `05` | Shared caret-owner boundary for native inputs, CodeMirror and embedded source editors. Document caret and table navigation handlers must defer to the returned inner surface. |
| `src/editor/caret-commander.ts` | `02` `05` | Registered caret-command dispatcher. Keyboard and embedded-editor handlers resolve through this layer instead of independently consuming navigation. |
| `src/editor/math-view-registry.ts` | `02` `05` | Registers inline/block math NodeViews after the implementation moved out of `math-view.ts`; keeps Milkdown plugin assembly separate from the NodeView implementation. |
| `src/editor/math-view-dom.ts` | `02` `05` | Creates the math NodeView DOM surfaces and delimiter renderer, keeping `math-view.ts` within the hard line limit. |
| `src/ui/AppSettingsSurface.tsx` | `02` `04` | Thin app-level owner for the deferred Settings dialog and its standalone-window lifecycle. |
| `src/ui/SettingsWindow.tsx` | `02` `04` | Standalone Preferences root: loads settings, applies appearance, and mounts developer inspection and selectable-text bridges. |
| `src/ui/AboutWindow.tsx` | `02` `04` | Standalone About root with the same full-window presentation contract as Settings. |
| `src/settings-window.tsx` | `02` `04` | Lightweight WebView entry for standalone Preferences. |
| `src/about-window.tsx` | `02` `04` | Lightweight WebView entry for standalone About. |
| `src-tauri/src/settings_watch.rs` | `01` `02` `04` | Reloads settings changed by utility processes and broadcasts `nota:settings-changed` to the main editor. |
| `src-tauri/src/editor_window_host.rs` | `01` `02` `04` | Loopback-only editor ownership channel. Registers a PID-scoped control endpoint, answers liveness checks, focuses the editor, and forwards delegated update or quit requests to the editor renderer. |
| `src-tauri/src/settings_window_host.rs` | `01` `02` `04` | Owner-scoped Settings control channel. Reuses only the Settings process attached to the requesting editor and closes the Settings process when that editor disappears. |
| `src-tauri/src/webview_security.rs` | `01` `02` `04` | Applies WebView2 accelerator and DevTools policy from developer settings. Native browser DevTools shortcuts stay unavailable unless developer mode and WebView shortcuts are both enabled. |
| `src-tauri/src/window_host.rs` | `01` `02` `04` | Shared process/window host for editor, Settings, About and debug-log roles, including readiness and per-role page selection. |
| `src/styles/dialog-close.css` | `04` | Shared theme-aware close control for dialogs, separated from the general overlay stylesheet. |
| `src-tauri/src/plugin/manifest/tests.rs` | `02` | Shared manifest test module, including API compatibility and setting-lock validation. |
| `src/editor/diagram-size.ts` | `02` `05` | Fits Mermaid diagrams inside both editor width and height. |
| `src/editor/code-vim.ts` | `02` `05` `06` | Vim extension for embedded CodeMirror source editors. |
| `src-tauri/src/theme_import/typora/tests.rs` | `02` `06` | Typora theme-import regression tests. |
| `src/ui/useMenuTable.ts` | `02` `04` | **菜单表 ＋「最近文件」那一层 ＋ 用户改过的键位**（2026-10-04 从 `App.tsx` 搬出；那次本文件 998 行、离 1000 硬线只剩 2 行，而右键菜单那批还要往里加）。⚠️ 搬的时候只把 `全部菜单` / `最近` 换成入参，一行逻辑没动；判据同 `ui/useCommandTable.ts` 那几次——**它自己有一份完整的理由可写**，所以值得单独一个文件，不是因为长。⚠️ 它交出去的这一份是**全应用唯一一份**对外发出去的菜单表（自绘菜单 `TopBar`、按键分发 `buildAccelIndex`、macOS 那条原生菜单栏、设置里那张快捷键表**一起**跟着变），所以键位覆盖叠在**这一处**、而不是每个消费方各自记得去查一次。⚠️ 没改过时 `应用键位覆盖` 原样返回入参（保住引用），依赖里多一个对象不会让菜单的身份抖动。⚠️ 入参里 `覆盖` 的两个 `?.` **不是啰嗦**：类型上 `keys` 不是可选的，但**跑起来的后端可能是旧的**（前端资源与二进制不是永远同步装着），少一个就是启动即白屏 |
| `src/ui/hints.ts` | `02` `04` `06` | **功能提示的注册表**（2026-10-06 新建）。纯数据＋两个纯函数（`提示id们` / `找提示` / `该显示吗`），**判定规则只有三条**：上下文成立 ＋ 没被静音 ＋ （首次型）没看过。⚠️ 「不再显示」勾选框与设置页开关**写的是同一个值**（`hints.<id>`）——两处各存一份必然对不上。⚠️ 用户 2026-10-06 那条「**提示要确定**」的机器判据就是 `tests/hints.test.ts` 里"每条的 `条件` 不许空着"。⚠️ **报错类不进表**（「报错不是文案」） |
| `src/ui/useModalTrap.ts` | `04` | 弹层的键盘封闭：Tab **两个方向都夹住**（首尾互跳）＋ `focusin` 兜底 ＋ Esc（2026-10-04 新增，第 50 项：先在 `SettingsDialog` 落地的那套抽出来给 `ConfirmDialog` / `PromptDialog` 共用）。⚠️ **组字期间一律不接**（`isComposing` / `keyCode 229`）——那是 `PromptDialog` 当年"Esc 绑输入框不绑 window"的原话理由，抽共用时必须带上。⚠️ 面板里**没有 portal** 是前提（"在面板外"＝"该拉回来"）；哪页要弹浮层得先来这里开口子。`陷阱落点` 是纯函数，`tests/modal-trap.test.ts` 钉着 |
| `src/ui/useTablistKeys.ts` | `04` | 页签（`role="tablist"`）的方向键：←→/Home/End **挪焦点不切换**（手动激活——文档标签页每切一次要重挂编辑器），Enter 由页签里那颗 `<button>` 自己点（2026-10-04 新增，第 50 项）。⚠️ 只在**焦点已经在页签上**时拦；`页签下一个` 是纯函数，`tests/tablist-keys.test.ts` 钉着。五处消费者：`TabBar` / `Sidebar` / `PluginDock` / `EmojiDialog` / `ImageDialog` |
| `src/editor/diagram-node.ts` | `10` | 图表（` ```mermaid `）的节点、schema 与转换。除解析器和专用输入规则外，2026-10-23 增加事务级转换：任何语言为 `mermaid` 的普通代码块都会保留源码并换成图表节点，修复通用代码块规则抢先时 mindmap 等图不渲染的问题。⚠️ 渲染仍是 `diagram-view.ts` 的职责，mermaid 在那边动态 import。 |
| `src/editor/math-schema.ts` | `05` `10` | 数学节点的轻量 schema（2026-10-23）：保留节点、remark 转换与序列化，不静态导入 KaTeX。📌 2026-11-01（BUG-81）：行内公式解析用 `addNode` 直接加入；`closeNode()` 会清空 Milkdown 当前 mark，破坏 `**a$x$b**` |
| `src/editor/katex-runtime.ts` | `05` `10` | 窗口揭幕后预热 KaTeX 与 mhchem；公式真正被编辑时立即按需加载，不能因揭幕事件已错过而永久等待。核心编辑器首帧仍不等数学引擎 |
| `src/editor/micromark-math-html-placeholder.ts` | `02` `05` | 替换 remark 数学未使用的 HTML 渲染分支，防止静态 KaTeX 回到首屏 |
| `src/ui/DeferredUi.tsx` | `02` `04` `10` | 设置对话框、右侧拓展栏与文件选择器的按需加载边界 |
| `src/ui/ReviewPane.tsx` | `04` `05` `02` | **把插件的一个面板摊到编辑区里**（2026-09-25）：外壳 + 顶上那条「← 回到文档」；`data-review` 是给 CSS 的开关（`styles/review.css`）。⚠️ 内容照样是宿主拉来的面板 JSON（走 `PanelBody`）——**它不认识插件**，"哪个插件画什么"一律不在这里判。⚠️ 拆与收都由插件发起（`nota.ui.review(id)` / `(nil)`）：宿主收不了，它不知道那些按钮是什么意思 |
| `src/i18n/index.ts` | `04` `11` | **界面国际化的前端那一半**（2026-09-25）：`t(原文, …)` / `语言()` / `定语言()` / `useT()` / **`use语言()`**（最后那个 2026-09-26 加）。⚠️⚠️ **2026-09-28 翻转：键就是英文原文、缺键用原文**（用户定的方向——**英语才是主语言，中文是翻译包**；此前键是中文原文、译文进 `en*.ts`）。于是**英语没有表**（英语是原文，没翻的还是英语，英语界面永远完整），中文表在 `zh-*.ts`；中文缺哪条退回英语，照样读得懂。⚠️ 代价与插件那边（`lua/api/i18n.rs`）**同一条**：**改了英文原文＝改了一个键**，那条中文**静默失效**（退回英文、不报错）。⚠️ 组件里**必须 `useT()`**，直接调模块级的 `t` 没人通知它重画；⚠️ **要画字用 `useT()`，把语言当依赖（推原生菜单、重算某个 memo）用 `use语言()`**——拿 `useT()` 去干后者会多一个没人看的 `t`，被 `noUnusedLocals` 拦下；⚠️ 语言由 `nota_app_lang` 在启动时报来，**改语言要重启**；⚠️ 那个 `兜底 = "en"` 与宿主 `src-tauri/src/lang.rs::应用兜底` **必须同值**。⚠️ **代码里不该再有中文的界面文字**（出现了就是漏网，`tools/i18n-check.sh` ④ 拦），账由那道闸数——现跑现看，别照抄某个数。⚠️ 改这套规矩就要同批改 `11` §2.4 与 `13` §12——两边是**同一条规矩**，用户只需要记一次 |
| `src/i18n/zh.ts` | `04` `11` | **中文表的汇总出口**（2026-09-28 由 `en.ts` 翻转而来；2026-09-26 从 985 行的单文件拆开，见 §4）：本文件只剩**文件头** ＋ `export const 中文表 = { ...界面表, ...设置表, ...运行表 }`，真条目在下面三份。⚠️ **新的条目不许再堆进这个文件**，就近加进对应那一份。⚠️ 它是 `tools/i18n-check.sh` 的比对基准：**代码里有、表里没有 = 欠账**（列出，不算错）；**表里有、代码里找不到 = 废键（FAIL）**——后者意味着原文改过或键写错了，那条中文**没有生效**。⚠️ 那道闸按 `src/i18n/zh*.ts` 扫（拆之前只读那一个文件），取每个文件**第一个 `= {` 之后**的内容当表体——所以这四份里都不许再出现第二个 `export const 中文表`，文件头里也**不许**出现 `= {`（注释里举例也不行） |
| `src/i18n/zh-ui.ts` | `04` `11` | 中文表**第一份**：界面骨架（菜单栏、插件栏、编辑区预览、编辑器那一层、界面上那些小件），导出 `界面表`。⚠️ 拆成几份**只是因为 1000 行硬上限**（`tools/doc-sync-check.sh` ①），**规矩不在这几份里**——键是英文原文、只放**中文与英文写法不一样**的条目，规矩全在 `zh.ts` 的文件头，加条目之前先读那一段。📌 **2026-10-07 加了五条**：`Paste as Plain Text` / `Select Line` / `Select Word` / `Select Sentence` / `Delete Word`。⚠️ 后四条**故意不自称"行/词/句"那种短词**——翻译表是**按英文原文当键**的（同名就是同一格），而 `"Word"` 已经被查找条占了（那是「全词」），撞上去两边一起变味；用**「当前」**把话说全，顺便把"选的是光标所在那一个"写进标签里 |
| `src/i18n/zh-settings.ts` | `04` `11` | 中文表**第二份**：偏好设置那十页（`ui/settings/panes/`），导出 `设置表`。⚠️ 这一片九成是**说明句**（`help=` 那一栏、页底那段 `Note`），正常断句、末尾不加句号；**提示条 / 报错 / 空态**反过来，一律完整句子、**加句号**。⚠️ 规矩同上，见 `zh.ts` 文件头 |
| `src/i18n/zh-runtime.ts` | `04` `11` | 中文表**第三份**：钩子（`ui/use*.ts`）与运行时报错、状态栏那些消息，导出 `运行表`。⚠️ 以 `{0}` 这类占位符收尾的那几条**不加句号**（句号会被拼进参数的值后面）。⚠️ 规矩同上，见 `zh.ts` 文件头 |
| `src/styles/gate.css` | `04` | **「没装某样东西」那块面板**的样式（`.gate-*`；2026-09-25 从 `slidev.css` 改名——这套形状不专属于 Slidev，pandoc 那条路也用）。⚠️ **必须在 `app.css` 之后加载**（要盖掉 `.confirm-dialog` 的 440px 宽度，同权重靠顺序） |
| `src/styles/diff.css` | `04` `05` | **增删对照**（`.diff-del` 红底/删除线、`.diff-add` 绿底/下划线）。⚠️ 插件栏的 `kind = "diff"` 与编辑区的改动预览**共用这一份**，改配色两处一起变——这是有意的（同一次改动在两处长得不一样最容易被当成数据不一致） |
| `src/styles/review.css` | `04` `05` | 编辑区审阅外观：整块删除与新增，以及 2026-11-22 新增的段内文字删除和插入。`Result` 模式隐藏删除内容并移除新增底色。 |
| `src/styles/heatmap.css` | `04` | **热力图那一块的皮**（2026-09-27 新增，83 行）。⚠️ **另开一份是因为 `dock.css` 当时 971 行、顶着 1000 行硬线**（同 `share.css` / `marks.css` 那两次拆）。⚠️ **列宽是弹性的**（`flex: 1`）：面板那一栏能从 260px 拖宽，写死像素的话拖宽之后整块图缩在左上角。⚠️ 格子深浅走 **`color-mix` 兑透明**、不写死五个颜色（同 `dock.css` 里 `.pg-row.is-picked` 那条：兑透明才不会被底色的深浅两套吃掉） |
| `src/styles/share.css` | `04` | **分享图那一块面板的皮**（2026-09-27 新增，61 行）：`.panel-share` / `.panel-share-img` / `.panel-share-actions` / `.panel-share-note`。⚠️ **另开一份是因为 `dock.css` 当时 961 行、贴着 1000 行硬线**（同 `marks.css` 那次拆）。⚠️ **卡片自己的配色不在这里**——那张 SVG 塞在 `<img>` 里、继承不到任何 CSS 变量（由 `PanelBody` 的 `useCardPalette()` 读 `<html data-ui-mode>` 决定）。⚠️ 要在 `dock.css` 之后加载（借那边的 `.panel-btn`） |
| `src/ui/nativeMenu.ts` | `04` | 菜单树 → `NativeMenuNode[]`。⚠️ **只做形状转换，不重算"该不该灰"**——那是 `App.tsx` 的 `disabledCommands`。`checked` 的 `undefined` 与 `false` **不是一回事**（普通项 vs 可勾未勾） |
| `src/ui/accel.ts` | `04` `05` | **快捷键的唯一真相源**。⚠️ 判键名**优先 `e.code`**（Shift 之下 `e.key` 是上档字符，`Ctrl+Shift+1` 曾经因此永远不成立，见 `07` §4）；`Ctrl` 在 macOS 上指 ⌘。界面上的键位文字由 `formatAccel` 出，改它要连带改 `04` §4 那张表 |
| `src/ui/PandocPanel.tsx` | `04` `02` | pandoc **没探通**时那个面板（2026-09-25，照着「装没装」那块写、**共用同一套 CSS 类**——`styles/gate.css`；2026-09-25 那套类从 `slidev-*` 改名为 `gate-*`，理由就在那份样式的文件头：形状不专属于 Slidev）。⚠️ 只在 `missing` / `unknown` 时出现：探通了**不弹面板**（那时面板上只有一个「开始导出」按钮，白点一下），直接进保存对话框。⚠️ 必须说清 **PDF 有第二条路**：没装 pandoc 但 `fallback_pdf` 为真时主按钮是**「用 Nota 自己排版导出」**而不是「去官网」——用户手上有能出 PDF 的工具，面板不该把它藏起来；⚠️ 其余情况**永远再留一条「仍然试一次」**（探测是有根据的猜测）。⚠️ 不用 `window.confirm`/`alert`（阻塞 WebView、打断输入法组合态） |
| `src/ui/AboutDialog.tsx` | `04` `02` | 「关于 Nota」按 GNOME 关于窗组织。首页 ＋ **六页**（软件更新 / 故障排除 / 权限 / 鸣谢 / 法律信息 / 许可证全文）＋ 外链行。法律信息里的许可证链接改为**同一窗口内翻页**，不再叠一层小对话框；关于页同时提供「新手引导」，独立关于窗口也能重新打开引导。故障排除、权限表与双页高度滚动规则保持原样。⚠️ 壳与别的框共用，`about-*` 只负责内页。 |
| `src/ui/LicenseDialog.tsx` | `04` `02` | 许可证全文与复用正文。⭐ 全文不抄第二份：走 Vite `?raw` 读取仓库根 `LICENSE`。关于窗口直接复用导出的 `LicenseText` 作为子页；首次引导仍可使用 `LicenseDialog` 模态壳。 |
| `src/ui/useFocusSession.ts` | `04` `02` | **强制专注那一档的接线**（2026-09-28 从 `App.tsx` 整块搬出，见 §4）：`useForceFocus` ＋ `useFocusAlarmSound` ＋ `useFocusIntro` ＋ `useFocusTrace` → 一个出口。⚠️⚠️ **和 `ui/useImmersive.ts` 那个「专注」无关**（那边是收起外壳，这边是记账）；⚠️ 调用位置必须在 `askConfirm` / `updateSettings` **之后**、`useImmersive` **之前**；⚠️ `切换强制专注` 的身份稳定性是硬要求（要喂给原生菜单栏），依赖里只放 `专注运行中` 那个布尔 |
| `src/ui/useStatusBar.ts` | `04` `02` | **状态栏那一堆 props 的接线**（2026-09-30 从 `App.tsx` 搬出，那次 `App.tsx` 1003 行越了 1000 硬线，见 §4）。回答的全是同一个问题——**"界面上这几个开关各读写设置里的哪一格"**：`appearance.status_metric`（那一格显示哪个统计量）／`editor.spellcheck`（`A✓` 那颗的**第二个入口**，第一个是设置页）／~~`settings.view_mode`~~（源码那颗）——**2026-10-07 起模式是会话内状态**（家在 `ui/useFileKindMode.ts`，值由 `App.tsx` 传进来），这一格改成"传进来的那个 `viewMode` ＋ `设模式`"，设置里没有它了／`sidebarOpen`（侧栏那颗，与菜单项、快捷键、侧栏 `×` 共用同一个 setter）。⚠️ **它一个 `useState` 都没有**（文件头那段）：这正是 `StatusBar.tsx` 那条"不要第三个真相"在这一层的落法——四格值的家分别在传进来的参数指的地方。⚠️ 哪天有人加一个 `useState` 来"记住上次选的"，症状是"菜单里选了、勾也动了，重开又变回去"。⚠️ 两条写回 patch 都**先把那张表铺开**（`updateSettings` 只做顶层浅合并，`{appearance:{status_metric}}` 会把另外十几格一起抹掉）；两条各判一次空而不是 `!` 断言（设置没读回来时点一下，断言的症状是当场炸）。⚠️ 返回值的类型是 `ComponentProps<typeof StatusBar>`——**不是手抄一份**：手抄的那份分家时 `tsc` 在两边都不报错，只在运行时表现为某个开关点了没反应。⚠️ **2026-10-04 多收一格 `设界面`**（第 49 项）：状态栏右端那颗 × 走它（`onHide: () => 设界面({ show_status_bar: false })`），而 `App.tsx` 交给它的**就是那个 `setChrome`**——所以那颗 × 与菜单「视图 → 状态栏」写的是同一格。⚠️ **故意让调用方把 setter 递进来、而不是在这儿铺一遍 `appearance` 的展开**：铺了就是同一个设置的第二条写路（上面那段"不要第三个真相"的同一条理由）。⚠️ × 写死 `false`、菜单那条写 `!statusBarOpen`——**这个差异是有意的**（× 只关不开：它不在屏幕上时若写 `!`，点它会把栏打开） |
| `src/ui/useLiveSelection.ts` | `02` `04` `06` | **实时选区快照的 UI 状态**（2026-11-01）：切换文档清空；状态栏在非空文字选区时显示选区词数，后端镜像仍走独立去抖。 |
| `src/ui/commands.ts` | `04` `05` | **菜单项 → 动作**的唯一映射表，也是**快捷键表**（`ui/accel.ts` 反过来查它）。⚠️ 它调 `EditorHandle` 上的方法而不是直接碰 Milkdown，见 `05`。⚠️ 「主题」那栏的条目与勾是**合成**的（`themeEntries`/`themeChecks`/`resolvePick`），自绘与原生两边共用。⚠️ 「视图」那一栏**分两段**（2026-09-27 用户点名要的那条线）：线上面管「外壳上画出什么」、线下面管「正文那一块怎么呈现」。**2026-10-04（第 49 项）把 `view.statusBar` 与 `view.menuBar` 从下面那段挪了上来**——它们原来夹在「打字机模式」与「全屏」中间，读起来像同一族的第三种写作模式。⚠️ **往这一栏加条目之前先想清楚它属于哪一组**（插错边那条线就变成一条没有意义的横杠），`tests/bar-close.test.ts` 组三把这一段钉住了（红了先看它那条 `说明`）。⚠️ **2026-10-04（右键菜单那批）多了一条 `edit.delete`**：删除选区的**唯一**入口，`handler` 就是 `run("insertText", { text: "" })`（和「剪切」差的就是那一步写剪贴板，理由在 `05`）。⚠️ **故意不给 `accel`**：`Delete` / `Backspace` 这两个键 ProseMirror 自己处理得很好（合并相邻段落、列表项降级、表格里删单元格…），在 `MENUS` 里再绑一遍等于**同一条路两个实现**，而命令表那条**会先跑**——于是"按 Delete 删一个字"这种最基础的手感要由我们负责。⚠️ 同批还多出四个**只给右键菜单用**的导出：`取条目(id)`、`摊条目(ids)`（id 数组 → `MenuEntry[]`，跳过 `"sep"`、查不到的整条**静默丢掉**）、`右键段落项` / `右键插入项`（两份子菜单的父项，`MENUS` 里**没有**）。⚠️ 那两条的 `label`（`"Paragraph"` / `"Insert"`）**必须住在这个文件里**：`tools/i18n-check.sh` 只在 `ui/commands.ts` 这几份里认 `label:`，搬到别处那两个键会被判成废键、闸门 FAIL。📌 **2026-10-07（「选择」那批）两处**：① `edit.select` 从**一条名叫 `Select` 的灰条**变成**子菜单的父项**（四条：选行 `Ctrl+L` / 选词 `Ctrl+D` / 选句 `Ctrl+E` / 选词并删 `Ctrl+Shift+D`）——⚠️ 父项**不进 `useCommandTable.ts` 那张表**，子菜单父项的亮灰由"有没有一条能点的孩子"决定；⚠️ 四条 id **故意写全**（`edit.selectLine` 而不是 `edit.line`），因为右键菜单"输入框那一档"会摊平了用它们、而那一档的 `edit.select` 要的是**全选**。② 新增 `edit.pastePlain`（`Ctrl+Shift+V`）：⚠️ **它与 `edit.paste` 走同一段代码**（本仓的粘贴本来就是纯文本：`readText()` → `insertText` → PM 的 `pasteText`，Milkdown 的剪贴板插件**没有**定义 `clipboardParser`）——留着这颗键是因为**它是肌肉记忆**（Word/VSCode/浏览器都有），按了没反应会被当成"不支持"。⚠️ 本文件现在 **799 行**，离 800 那条 WARN 只剩 1 行（拆法见 `docs/07`） |
| `src/ui/SidebarResizer.tsx` | `04` | **侧栏右缘那条可以拖的把手**（2026-09-30 新建，**111 行**；用户照 Typora 点名：「侧边栏右侧可以自由拖动」）：`侧栏宽默认` 240 ／ `侧栏宽最小` 180 ／ `侧栏宽最大` 480 ＋ 纯函数 `夹侧栏宽` ＋ 组件 `SidebarResizer({ onCommit })`。⚠️ **拖动期间直接写 `<html>` 上那条 `--sidebar-width`、松手才落盘**（`updateSettings({ appearance: { …appearance, sidebar_width } })`）——这是 `ui/useZoom.ts` 立下的先例；每挪一像素派一次设置会把设置文件写穿，而中途那些值都是要作废的。⚠️ 它**渲染在 `.sidebar` 里面、作为最后一个子元素**（量 `parentElement` 的左缘；所以 `.sidebar` 必须 `position: relative`）。⚠️ 三条边界：夹住（拖成 0 宽＝把侧栏弄丢）、`pointerup`／`pointercancel` 都收尾、`setPointerCapture` ＋ `user-select: none`。⚠️ **只做这一条边**：右侧插件栏宽度还是死的（用户点名的只有侧栏） |
| `src/ui/DockResizer.tsx` | `04` | **侧栏右缘那条可以拖的把手**（2026-09-30 新建，**111 行**；用户照 Typora 点名：「侧边栏右侧可以自由拖动」）：`侧栏宽默认` 240 ／ `侧栏宽最小` 180 ／ `侧栏宽最大` 480 ＋ 纯函数 `夹侧栏宽` ＋ 组件 `DockResizer({ onCommit })`。⚠️ **拖动期间直接写 `<html>` 上那条 `--sidebar-width`、松手才落盘**（`updateSettings({ appearance: { …appearance, sidebar_width } })`）——这是 `ui/useZoom.ts` 立下的先例；每挪一像素派一次设置会把设置文件写穿，而中途那些值都是要作废的。⚠️ 它**渲染在 `.sidebar` 里面、作为最后一个子元素**（量 `parentElement` 的左缘；所以 `.sidebar` 必须 `position: relative`）。⚠️ 三条边界：夹住（拖成 0 宽＝把侧栏弄丢）、`pointerup`／`pointercancel` 都收尾、`setPointerCapture` ＋ `user-select: none`。⚠️ **只做这一条边**：右侧插件栏宽度还是死的（用户点名的只有侧栏） |
| `src/ui/Sidebar.tsx` | `04` | 侧栏两页：文件（工作区树）/ 大纲；工作区扫描、列表/树形切换、拖宽与折叠仍在本文。2026-10-25 把文件页右键操作弹层拆去 `SidebarContextMenu.tsx`，`Sidebar` 只提供指针位置、工作区与回调；空工作区不再提前拦截 `contextmenu` |
| `src/ui/SidebarFiles.tsx` | `02` `04` | **侧栏文件页的扁平列表**：工作区递归扫描、文件摘要分批加载、新文件输入行和文件名/摘要搜索。右键菜单、页签、大纲、底栏和树形视图仍归 `Sidebar.tsx`。 |
| `src/ui/file-icon.ts` | `04` `06` | **侧栏文件类型图标**（2026-11-01）：Markdown / 代码 / 图片 / 普通文档 / 未知文件五类；未知、无后缀和隐藏文件统一兜底。 |
| `src/ui/useSettingsWindow.ts` | `02` `04` `10` | 设置浮层的开关、目标页与更新通知入口 |
| `src/ui/PluginDock.tsx` | `04` `10` `02` `11` | 右侧插件栏：**页签式，一次只画一页**（2026-09-24 用户要求"一个拓展独占一页、两个不能同时开"）＋「插件」页的清单/没有落脚处。⚠️ 只拉活动页：非活动页的 `render` 不会被调、事件也只重拉活动页（代价见文件头）。⚠️ 面板**已有实际内容**（第 15 项落地），「面板内容尚未接入」那句空态已经删掉 |
| `src/ui/pluginText.ts` | `04` | **插件在界面上那几句人话**（2026-09-27 新建，136 行）：来源／签名／语言／能力名／位置名。⚠️ 起因是同一句话要在**两个界面**上出现（右侧插件栏 ＋ 设置里的「拓展」页），谁抄第二份，往后就是「改一处、另一处不动」，而那种不一致**不报错**。⚠️ **只有文案**（没有 JSX、没有状态、不碰 `api`）；⚠️ **全是函数不是模块级常量表**（模块级求值时 `t` 还没订阅；而 `tools/i18n-check.sh` 只数为字面量写出来的 `t(…)`）|
| `src/ui/PanelBody.tsx` | `04` `11` `13` | **面板内容块的渲染层**（2026-09-24）：**十六种** `kind` 各画成什么（`frame` 是 2026-09-25 为开发服务器加的，地址由宿主填；`graph` 是 2026-09-26 的提交树；`chart` / `heatmap` / `share` / `cards` 是 2026-09-26/27 与 **2026-10-04** 给写作统计的，见 `04`）。`message`/`diff` 只画，`input` 是**唯一**的输入控件（发出去＝调 `submit` 命令，参数 `{ [arg] = 输入 }`，跟按钮零区别）。⚠️ 面板按钮的 `prompt` 在这里走 `plugin-prompt.ts::问参数`。⚠️ 这里**永远不许**出现 `dangerouslySetInnerHTML`——"字符串变不成 HTML"是这条路的全部保证。⚠️ `share` 那一块的结果**走行内一行、不走 toast**（用户正盯着那张图看，toast 会自己消失） |
| `src/ui/smooth-stream.ts` | `04` `11` `13` | **Generic visual release policy for plugin streams**: code-point pacing, fractional frame carry, a bounded backlog age and catch-up rate. It has no extension-specific branch; any `nota.ui.stream` payload uses the same renderer. |
| `src/ui/share-card.ts` | `02` `04` `06` | **国际主义网格版 1080×1350 分享图**（2026-10-31 重做）：纯色纸面、顶部色条、作者身份、整数标尺、大数字和三栏指标。预览、PNG 与剪贴板共用同一个 `shareCardSvg`。头像 data URL 直接嵌入 SVG，二维码矩阵由 `qrcode` 生成后写成局部 path；两者都不请求外部资源 |
| `src/ui/share-card-identity.ts` | `02` `04` | **分享身份持久化**：`{name, avatar, includePromotion}` 存 localStorage，默认无姓名、无头像、不启用官网二维码。头像协议白名单、姓名去控制字符，经 `useSyncExternalStore` 同步到所有分享入口 |
| `src/ui/avatar-crop.ts` / `src/ui/AvatarCropDialog.tsx` | `02` `04` | **头像圆形裁切**：纯几何负责 cover 缩放、拖动边界和可见比例；弹层负责拖动、缩放控件、圆形遮罩与 512×512 输出 |
| `src/ui/nota-mark.ts` | `02` `04` | **把 Nota 的标识嵌进别人的 SVG**（2026-09-27 新增，99 行）：`src-tauri/icons/nota.svg` 走 Vite `?raw` 读成字符串 → 去掉 XML 声明/注释/外壳 → 拼成一段能塞进分享图的 `<svg x= y= …>`。⚠️ **改图标只需改那一份 `.svg`**。⚠️ 同一张图上有**两个**图标，所以每个实例的 id 都带前缀（同名 id 在同一份文档里浏览器只认第一个，两个图标恰好一样只是运气）；⚠️ 外面套 `<clipPath>` 裁到图标自己的圆角底衬上——不裁的话深色卡片上会是一个**白色方块**（图标四周留白是白的） |
| `src/ui/heatmap.ts` | `02` `04` `06` | **长期记录的热力图**（2026-09-27 新增，256 行）：Contribution Graph 那种一格一天的小方格，写作统计要的（用户原话「类似 Contribution Graph 那样的热力图，记录长期数据。仅记录打字数」）。⚠️ **只算格子的位置，不画**（与 `ui/chart-ticks.ts` 同一条分工：插件说数据、这里说版式、`PanelBody.tsx` 画），所以"哪一格是哪一天"能脱离 React 单独测。⚠️ 三条口径：**一列 = 一周、从周一起**；**最后那一列到 `止` 那天为止、下面留空**（把未来几天画成"0 字"是编数据）；**缺的那些天当 0 不当"没有"**（热力图回答的是"最近勤不勤"，空白格正是答案的一半）。⚠️ 它**不认识"今天"**（右端由插件给的 `止` 定）。⚠️ 列数夹在 8~53；记录走**一个字符串**（`面板节点上限` 200 逼得插件不能一天一项地发）。⚠️ 月份标签（`9月`/`Sep`）走 `Intl`、语言取全局那一份——**不写死「月」**，因为这张图是要发出去的 |
| `src/ui/PanelControls.tsx` | `04` `13` | **所有插件面板共用的交互控件**：`toggle` / `select` / `file`，复用设置页控件；文件导入只读取用户主动选择的单个文本文件并交给插件 |
| `src/ui/chart-ticks.ts` | `02` `04` | **图上的刻度**（2026-09-27 新增，118 行）：`读刻度` ＋ `推纵刻度` ＋ `格式化数`。⚠️ **两条轴分工不同**——纵轴只有数据知道上下界、横轴只有插件知道（序号对应哪一刻）。⚠️ 位置是 **0~1 的比例**不是像素。⚠️ 刻度在面板里只能是 **HTML 覆盖层**，不能是 SVG `<text>`（那块 SVG 写着 `preserveAspectRatio="none"`，文字会被一起拉变形）。⚠️ `share-card.ts` 只从这里 import `格式化数` 与类型，**纵刻度的推法各写各的** |
| `src/ui/ShareCard.tsx` | `02` `04` `06` | **分享图那一块的唯一实现**：`useShareCard`（预览/存盘/剪贴板共用渲染链）＋ `ShareCardPreview`＋ `ShareCardBlock`。2026-10-31 起面板版本增加头像选择、作者名和官网二维码开关；二维码只在启用时动态加载，身份变化会实时重画预览 |
| `src/ui/focus-summary.ts` | `02` `04` `06` `07` | **一轮专注的读数与那张卡**（2026-09-27 新增，265 行，用户点名「做一下专注模式结束后的总结功能…并且像心电图那样也支持导出」）：`记一笔` / `抽稀` / `造总结` / `专注率` / `说时刻` / `文件时刻` / `横刻度` / `造分享卡`。⚠️ **宿主一行没改**——计时线程每秒广播的那份快照里已经有 `elapsed_ms` / `focused_ms` / `away_total_ms` / `alarms` / `balance_ms`，这一轮的全部账目都在里面；真正缺的只有一条曲线。⚠️ 三条判据：**采样上限 900 之后把间隔翻倍、相邻两点取余额大的那个**（保峰；代价是"扣到底"可能记成"还没到底"，所以卡片上另有**警报次数**当判据）；**专注率的分母是「专注＋离开」**（警报冻住那段账本不动，算进去等于因为"警报响了"而拉低专注率，而警报恰恰是他**回来过**的证据）；**分母为 0 时返回 `null` 而不是 0%**（画破折号；画 0% 是假话）。⚠️ 卡片右上的时刻**走 `t()` 一条格式串**（`{0}年{1}月{2}日 {3}`），不按语言写 `if`。⚠️ 判据 `tests/focus-summary.test.ts` **34 条** |
| `src/ui/useFocusTrace.ts` | `02` `04` `07` | **强制专注这一轮的轨迹 ＋ 结束时交总结**（2026-09-27 新增）：把每秒那一个快照攒成一条余额曲线，`running` 从 true 掉到 false 那一下造出 `总结` 交给上层。⭐ **为什么必须在前端攒**：宿主 `nota_focus_stop` 会把账本清成空快照（`focus::停下` → `快照::空()`），所以"这一轮到底怎么样"只能在结束**之前**就留着。⚠️ 三条坑写在文件头：曲线存 `useRef`（每秒 `setState` 白跑，而且 `setState` 进依赖会**转成死循环**——`记一笔` 对同一秒返回的是新数组）；`在跑` 那个 ref 是**挂载时那一发空快照**的补丁（否则一进来就被判成"刚结束"）；`收起` 之后 `结算` 要清干净 |
| `src/ui/FocusSummaryDialog.tsx` | `02` `04` `06` `07` | **一轮专注结束后那份报告**（2026-09-27 新增）：左边五格（本轮时长 / 专注 / 离开 / 警报 / 专注占比）、右边分享卡预览、底下三颗按钮（保存分享图 / 复制分享图 / 知道了）。⚠️ **它不是 `useDialogs` 那一族**：那四个框都是"问一句、等一个答案"，而这个框**不问任何事**——它是一份看完点掉的报告，硬塞进那个 Promise 形状就得凭空造一个谁也不读的返回值。所以由 `App.tsx` 直接持有、不走 `askXxx`。⚠️ 外壳借 `.confirm-*`，但 `role` 是 **`dialog` 而不是 `alertdialog`**（后者是"打断你、必须回答"，这一份是用户自己按了"停止专注"之后的回执）。⚠️ **只接 Esc、不接 Enter**（Enter 交给按钮自己：焦点在「知道了」上是关掉、在「保存分享图」上是存图）。⚠️ ⚠️ `App.tsx` 里它**必须排在 `useImmersive` 之前**：`有浮层` 要数进 `专注总结`，否则总结框开着按 Esc 会连沉浸模式一起退掉 |
| `src/ui/panel-nodes.ts` | `11` `13` | **面板 DSL 的真相源**（2026-09-24）：`normalise()` 把宿主发来的那份 JSON 收成 `PanelNode[]`。⚠️ **形状校验只在这一层**（宿主只管"是 JSON + 大小上限"，它连 `kind` 有几种都不知道）；⚠️ 认不出的 `kind` **如实显示**、字段类型不对**退回默认值**、插件塞的别的键**一概不往 DOM 上带**。⚠️ **`消息上限` = 20000**，跟宿主那个 `面板文本上限` 是同一个数、改要一起改 |
| `src/ui/panel-markdown.tsx` | `04` `11` `13` | Safe Markdown renderer for AI panel messages. It supports headings, emphasis, links, lists, tables, inline code and fenced code without raw HTML injection. Link destinations use an explicit safe-protocol gate. |
| `src/ui/panel-dock-state.ts` | `04` `11` `02` | **插件栏那三份凭据住在组件外面**（2026-10-10，`07` 第 111 项）：关掉插件栏 = `PluginDock` 被卸载、state 全丢；而插件的一条命令跑着时宿主握着 `plugins` 锁，`nota_plugin_panel_content` 要的正是同一把锁 ⇒ 重开时那次"重拉"回不来（用户报的「关掉面板再打开就找不到了」）。这里装着 `记忆`（`起始页` 三态 / `记住内容表` 抹 `busy`）与纯函数 `这一页画什么`。判据 `tests/panel-dock-state.test.ts`（44 条） |
| `src/ui/credits.ts` | `02` `04` | **「关于 → 鸣谢」那一页的名单**（2026-10-10 从 `ui/AboutDialog.tsx` 搬出并补全：用户「将 Codemirror 等引入的 BSD/MIT 库写入鸣谢」）。逐条对着 `THIRD-PARTY.md` §1/§2 抄，**两份同批改**。⚠️ 写成函数收 `t` 进来现调（同 `ui/pluginText.ts`） |
| `src/ui/panel-data-nodes.ts` | `13` | **面板里四种数据块的形状**（2026-10-10 从 `ui/panel-nodes.ts` 拆出：那一份被 `tabs` / `hero` 两批新 `kind` 顶到 1010 行、过了 1000 硬线）。只有**类型**——`PanelChart` / `PanelShare` / `PanelShareStat` / `PanelHeatmap` / `PanelCard` / `PanelCardsTotal` / `PanelCards` / `PanelCardIcon`。⚠️ 拆的线是「形状 vs 收窄」：把 JSON 收成这些形状的函数还留在 `panel-nodes.ts`（它们挨着总派发）。⚠️ 它**不许 import `panel-nodes.ts`**（连类型也不行，那边反向 `import type` 它 = 环）；⚠️ `panel-nodes.ts` 里 `export type { … } from` 原样转出，`PanelBody` / `ShareCard` / `focus-summary` 的 import 一行没改 |
| `src/ui/PanelNetwork.tsx` | `04` `05` `13` | 知识图谱 `kind = "network"` 的惰性 Canvas 渲染器：节点/边校验、力导向布局、缩放平移、拖拽、搜索、悬停邻接高亮和点击动作；插件只供数据，颜色、命中和 DOM 归宿主 |
| `src/ui/CardIcon.tsx` | `04` `02` | 记录卡圆图标从 `PanelBody.tsx` 拆出的纯展示组件，为主面板降到 1000 行硬线以下 |
| `src/ui/pluginMenus.ts` | `04` `13` | **插件菜单项 → 菜单栏「插件」栏**（2026-09-24，第 42 项）：id 是合成的 `__plugin:<插件>:<命令>`，走既有的 `resolvePick` → `menuHandlers` 老路。⚠️ `menu` 写别的值**不静默丢掉**（灰掉 + 后缀写明想挂哪栏）；⚠️ 返回值每次都是新数组，调用方**必须** `useMemo`（下游牵着原生菜单重建）。📌 总开关关闭时同时摘掉内部「视图 → 拓展栏」 |
| `src/ui/plugin-prompt.ts` | `04` `13` | **"点之前先问一句"的唯一实现**（2026-09-24）：`问参数()` 把 `prompt` 弹成宿主的输入框、把答案并进 `args[arg]`。⚠️ 面板按钮与菜单项**共用**它——"取消就什么都不发生"这条只在它里面写一次 |
| `src/ui/usePlugins.ts` | `02` `04` | 插件这份状态的编排（2026-09-24 从 `App.tsx` 搬出）：拉插件/面板/菜单 + 处理函数表 + 出错提示。⚠️ 菜单栏拿到的是 `带插件栏(MENUS, 菜单项们)` 的结果，**不是常量 `MENUS`**。⚠️ 2026-09-26：这一层的文案一律走**模块级的 `t`**（全在动作/回调里现取，不是渲染路径，所以不需要订阅），**只有 `menus` 那条 memo 例外**——它存的是**已经翻好的字符串**，因此多一条 `use语言()` 依赖（漏了它的症状是语言变了插件栏名与那句后缀不跟着变）。📌 2026-11-01 起吃 `extensionsEnabled`，关闭时清空运行态并停掉 Vim 输入适配器，重开时统一重拉 |
| `src/styles/dock.css` | `04` | **右侧插件栏的骨架**（2026-09-24 从 `app.css` 拆出，那时 1043 行）：栏头、页签、栏内分区、面板容器、`frame` 块。⚠️ **2026-09-29 按功能拆成四份**（用户当天给的新尺子"300–800、按功能拆"，见 §4）：骨架（本行）＋ `panel.css` ＋ `panel-data.css` ＋ `plugin-list.css`；拆的线是「**在画栏，还是在画插件给的内容**」，不是按行数对半砍。⚠️ 四份都必须在 `app.css` 之后加载（同权重靠顺序） |
| `src/styles/panel.css` | `04` | **面板内容块**（2026-09-29 从 `dock.css` 拆出）：标题、正文、字段表、列表、对话三块、语气色、认不出 / 读不出来的那两块。⚠️ 这里是插件给的 JSON 的落点，⚠️ 不许有任何一条规则把插件给的**字符串**变成视觉 |
| `src/styles/panel-data.css` | `04` | **面板里的数据块**（2026-09-29 从 `dock.css` 拆出）：提交树（`kind = "graph"`）、曲线刻度（`kind = "chart"`）与**记录卡**（`kind = "cards"`，2026-10-04 加，版式出自用户给的两张运动手表截图）。⚠️ 刻度文字走 HTML 而不是 SVG 的 `<text>`——那个 svg 横竖不等比，字会被拉扁 |
| `src/styles/plugin-list.css` | `04` | **已装插件清单**（2026-09-29 从 `dock.css` 拆出）：`.plugin-*` ＋ 已信任的签名者（`.trust-*`）。⚠️ 偏好设置「拓展」那一页穿的是同一套类名 |
| `src/ui/ConfirmDialog.tsx` | `04` `02` | 自绘确认框，替掉 `window.confirm`（`07` 第 29 项）。⚠️ 它是**受控组件**：`open` 与答案都从 `App.tsx` 走，自己不持有状态 |
| `src/ui/Home.tsx` | `04` `10` | 主页那一屏也在对标矩阵里 |
| `src/ui/SpellMenu.tsx` | `04` `02` | **状态栏那个「选择拼写检查语言」菜单**（2026-10-11 新建，用户贴 Typora 的截图说「**学学人家的菜单，你也这么做**」）：小标题 ＋ 「自动检测语言」与「不使用拼写检查」两项＋一整列**本地语名字 ＋ 短码**（现从 `nota_spell_dictionaries` 拉，能滚）＋底下一条「全局设置…」。⚠️ 它自己问一次词典、自己拿一份 `useState`，正是为了不破坏 `StatusBar.tsx` / `useStatusBar.ts` 那两份「一个 `useState` 都没有」的规矩。 |
| `src/ui/spell-langs.ts` | `04` `02` | **语言目录**（2026-10-11 新建）：标签（`de_DE`）→ **本地语名字**（`Deutsch`）＋ **短码**（`DE-CH`）。两份界面（状态栏那个菜单与设置页那一格）共用这一份。⚠️ 名字**不走 `t()`**；⚠️ 带地区的那些**必须**缀上后缀（`en_AG` → `English (AG)`）——不缀的话左一列是一排一模一样的 `English`。 |
| `src/ui/popup-scroll.ts` | **“这一发 `scroll` 是弹层自己在滚”**（2026-10-11 新建，约 45 行）：修的是用户报的那个缺陷——「选择拼写检查语言的列表**无法下滑**，一下滑就直接消失」。根因是三处“弹层开着时滚一下就关掉”的监听（`StatusBar` / `ContextMenu` / `TabBar`）**没把自己也算出去**：用户在菜单里拨滚轮 → 滚的是菜单内部 → 同一个事件照样冒到 `window` 的捕获相 → 菜单当场关掉、焦点掉回正文。判据：`event.target`（`scroll` 的目标就是**正在滚的那个元素**）能不能在 `.menu-popup` / `.menu-sub` / `[data-context-menu]` 里找到祖先。 |
| ~~`src/ui/settings/open-request.ts`~~ | ~~`04` `02`~~ | ⚠️ **2026-10-16 整份删掉了**（`PAIRS` 那一行同批删）：状态栏拼写菜单底下那条「全局设置…」是它**唯一**的投递方，而用户要求把那条按钮去掉——没有投递方的信箱就是"没人写、有人读"的死账。⚠️ 教训记在 `ui/SpellMenu.tsx` 文件头：**入口是为了某一处而建的，那一处没了就该整条收掉**，别留着等下一次 |
| `src/ui/StatusBar.tsx` | `04` `07` | **2026-09-30 照 Typora 重做**（用户原话「修改下栏逻辑。这是 Typora。其中左边圆圈是显示/隐藏侧边栏；第二个是切换代码/所见即所得模式。右边一个极简的统计 token 的显示区」）：**左边两颗开关**（侧栏开合：关着＝空心圆圈 `nota-sidebar-toggle-symbolic`、开着＝左向折角 `nota-sidebar-collapse-symbolic`；源码/所见即所得：`</>`，源码模式时点亮）＋ **右边那一格统计量 ＋ 它两侧悬停才出现的两颗按钮** ＋ 强制专注的余额那一格（**只在跑着时出现**）。⚠️ **删掉的显示**（用户答「其余全删」）：文件路径、`● 已修改`、模式名、`严格`、字符数、行数、「约几分钟」——**数一个没少**，只是改成各自有落点；`● 已修改` 的落点是窗口标题（`ui/useWindowTitle.ts`）。⚠️ 2026-09-24 那条「都是只读指示，不是开关」**在这一版不适用**（现在这些都是开关，用户点名"点一下切过去"），**但"不自己存状态"照旧**：侧栏开合住在 `App.tsx` 的 `sidebarOpen`、模式住在 `ui/useFileKindMode.ts` 那条 `useState`（2026-10-07 前是 `settings.view_mode`）、显示哪一个统计量住在 `appearance.status_metric`、拼写开关住在 `editor.spellcheck`，这里只画形状、把点击原样交出去（接线在 `ui/useStatusBar.ts`）。⚠️ 源码那颗在**分屏**下不亮（它的语义是"是不是源码"），点它从分屏进源码。⚠️ **BUG-45**（2026-09-27 修）仍然有效：`if (!doc)` 那一支照样要画 `<FocusMeter>`（主页开着强制专注时余额得看得见），两颗按钮也照画（侧栏开关在主页上有用）；"就绪"两个字 2026-09-30 删了。⚠️ **同日晚的「再修改一下底栏的逻辑」那一批**（用户五张图）：① 左边那颗 `A✓`（`nota-spellcheck-symbolic`）开「选择拼写检查语言」菜单；② 右边那颗上下双箭头（`nota-unfold-more-symbolic`）开「字数统计」菜单，**四项各带当前值**（图4：`≤1 分钟` / `1 行` / `0 词` / `0 字符`），点一项就把那一格换成它（写 `appearance.status_metric`）；③ 那一格**平时只有统计量**，指针进到这条栏里才补上这两颗（CSS `:hover` ＋ `:focus-within`）。⚠️ **图3 那个语言列表故意没做**：WebKitGTK 没有"枚举已安装词典"的接口（`commands/webview.rs` 只有开/关），所以菜单里**只有两项**——`自动检测语言`（＝开）与 `不使用拼写检查`（＝关），它们是同一个布尔的两种说法；不摆一串点不动的语言名。⚠️ 菜单**往上弹**（锚 `position: fixed` 零高度、放在**底栏顶边**，`bottom: calc(100% + 5px)`）：这条栏贴着窗口底边，照菜单栏那套往下弹是弹到窗口外面去。⚠️ **2026-10-04 补了右端那颗 ×**（`.status-btn.statusbar-close`，`docs/07` 第 49 项）：`title`/`aria-label` 都是「收起状态栏」，回调是 `useStatusBar` 递进来的 `onHide`。⚠️ 它是**最右端的最后一个孩子、且是 `.status-right` 的孩子**（不是 `footer` 的第三个孩子）——这一栏是 `justify-content: space-between`，加第三个孩子会把字数那一格从右端挤到中间。⚠️ 它**不跟** `.status-aux` 那一族（不是悬停才出现的）：收掉这一栏是这一栏的正事，藏起来等于没有出口。⚠️ CSS 里只覆盖 `color`（`--fg-faint` → 悬停 `--fg`），尺寸/悬停底色全走 `.status-btn`，**与侧栏/插件栏那两颗同一套长相** |
| `src/ui/Toasts.tsx` | `04` | |
| `src/ui/ErrorBoundary.tsx` | `04` | |
| `src/ui/FormatBar.tsx` | `04` `05` | 格式化工具栏（`07` 第 2 项，2026-09-24）。⚠️ 它**只是一个入口**：每颗按钮把一条 `EditorCommand` 交给 `EditorPaneHandle.runCommand`。⚠️ 快捷键提示**从 `MENUS` 派生**；源码模式下一颗都不亮。📌 **2026-10-25 起所有按钮均使用 SVG**，H1/H2/H3 由 Nota 自绘，不再依赖界面字体；`format-glyph` 只作为新命令的短文字兜底。⚠️ 2026-10-04 右端补了一颗直接调 `onHide` 的 ×；“亮不亮”与右键菜单共用 `按钮亮着` |
| `src/ui/Icon.tsx` | `02` `04` | 界面图标：`data-icon` 输出逻辑 ID，并拼出 `--icon-<id>` 主题变量；`--icon-base` 是随包默认图。主题无需改组件即可换图标。2026-10-25 新增 H1/H2/H3 与源码标记图标；CDE 通过同名变量换成硬边像素版 |
| `src/ui/FindBar.tsx` | `04` `05` | 查找与替换条（`07` 第 4 项，2026-09-24）。⚠️ 它是**显示端 + 输入端**：命中数一律是编辑器报上来的 `status`，本地再算一份迟早两边不一样。⚠️ Esc 由查找条自己处理并带 `isComposing` 判据（中文用户按 Esc 是收候选框）；⚠️ 按钮一律 `onMouseDown` 拦默认行为（否则点完开关焦点就转移了，"替换"连点第二下会落空） |
| `src/ui/PromptDialog.tsx` | `04` `02` | 自绘单行输入框，替掉 `window.prompt`（**WebKitGTK 上默认关掉、静默返回 null**）。⚠️ 与 `ConfirmDialog` 同一个形状（受控、由 `App.tsx` 兑现 Promise），按钮顺序/Esc/点遮罩三条行为与它保持一致 |
| `src/ui/useMenus.ts` | `04` `02` | **菜单与快捷键的接线**（2026-09-24 从 `App.tsx` 搬出）：三条判据（有没有处理函数 / `needsDoc` / `光标条件`）→ 灰项 + 勾 + 键位分发 + 原生菜单推送，**一个出口喂三个消费者**。⚠️ `workspace` 那些开关是**按值**传进来的（对象字面量每次渲染都是新身份，拿它当依赖会让原生菜单每渲染重推一次）。⚠️ 2026-09-26：多了一条**语言依赖**（`use语言()`）——`nativeMenu.ts` 是纯函数、拿不到 `useT`，语言换了它不会自己重推；今天语言还要重启才生效，所以这条依赖**此刻**推不出差别，它挡的是**以后**：哪天热切语言做了，漏掉它的症状是"窗口里换了、原生菜单栏还停在旧语言"。📌 **2026-10-07 加了「剪贴板键放行」那一道**（`剪贴板键` 那个集合 ＋ `onKey` 里那段 `closest(".nota-code-cm")`）：焦点在**代码块里那颗 CodeMirror** 时，`Ctrl+C`/`X`/`V`/`Shift+V` 归里层那个编辑器——不放过的话，下面那句 `preventDefault()` 会把**浏览器的默认动作**一起按死（`copy`/`cut`/`paste` 三个事件根本发不出来）。⚠️ 判据按 **id** 不按按键（`pastePlain` 也要一起放行）；⚠️ 认的是 `nota-code-cm` 那个类名而**不是** `.cm-editor`（源码模式也是 `.cm-editor`，按那个认会把源码模式一起放进来，而那几颗键在源码模式一直好用）。症状与实测在 `docs/06` §5.55 ② |
| `src/ui/useDialogs.ts` | `04` `02` | 两个自绘对话框"谁在等答案"的 Promise 拼接（2026-09-24 从 `App.tsx` 搬出）。⚠️ **一次只可能有一个**（每个框后面是单个 ref，不是队列） |
| `src/ui/settings/SettingsDialog.tsx` | `04` | 偏好设置那个框的**壳**：左栏（搜索 + 十页 + 「完成」）+ 右栏；页面顺序由 `ORDER` 定（⚠️ 加一页要同时改 `SECTIONS` / `ORDER` / `页名` 三处，漏了 `ORDER` 的症状是"这一页点不到"，不报错）。⚠️ 搜索是就地过滤，靠 `QueryProvider` 把查询喂给每一行 |
| `src/ui/settings/primitives.tsx` | `04` | 偏好设置的原语（行 / 组 / 下拉 / 开关 / 滑杆 / 搜索框 / 图标）。⚠️ 加控件时「能不能被 `<label htmlFor>` 指」要在 `LABELABLE_TAGS` 那处判 |
| `src/ui/settings/panes/` | `04` | 偏好设置页面一页一个文件，加共用的 `props.ts`。2026-10-19 起常规页仍为文件 / 编辑器 / 图像 / Markdown / 导出 / 外观 / 文档主题 / 快捷键 / 强制专注 / **插件设置** / **拓展管理** / 通用；开发者模式开启后动态追加 **高级设置** 与 **开发者模式** 两页。下载替换规则移入通用页；`AdvancedPane.tsx` 只保留诊断窗口、设置文件和恢复默认；`DebugPane.tsx` 管理开发者模式状态；`PluginSettingsPane.tsx` 只画插件声明的控件。`ImageUploadGroup.tsx` 仍不是页面，而是「图像」页内一组 |
| `src/ui/settings/ColorPicker.tsx` | `04` | 自绘主题色选择器：9×5 色板、方向键、自定义十六进制输入、portal 定位，无原生颜色对话框 |
| `src/styles/color-picker.css` | `04` | 自绘色板触发器、弹层、格子与自定义输入的样式，全部使用主题变量 |
| `src/ui/settings/panes/ShortcutsPane.tsx` | `04` | 快捷键一览。⚠️ 条目**从 `MENUS` 读**，别抄成静态表——那就是第二份真相源 |
| `src/ui/settings/panes/ImageUploadGroup.tsx` | `04` | **「上传服务器」那一组**（住在「图像」页里，2026-09-26 加）：`api.image.uploadGet` / `uploadSet`，**每改一项立刻写一次盘**。⚠️ **它不走 `paneWriter`，全仓唯一一组这样做的**：值在 `~/.config/nota/image-upload.toml`（0600，装着令牌）而不在 `settings.toml`，所以**自己读、自己写、自己存一份 state**；于是「恢复出厂默认」**故意不碰这一组**（把令牌一起清掉是那种「点了一下才发现」的损失）。⚠️ 写失败**退回上一个值**并说一句 |
| `src/ui/settings/panes/ExtensionsPane.tsx` | `04` | **「拓展管理」页**：安装、启停、导出、卸载和更新。2026-10-18 起**不再内嵌插件设置**；与右侧「插件」栏共用 `usePlugins` |
| `src/ui/settings/panes/PluginSettingsPane.tsx` | `04` `11` | **「插件设置」页**：只按插件清单的 `[[settings]]` 画 `range` / `text` / `toggle`，不认插件 id，不写 `settings.toml` |
| `src/ui/settings/panes/DebugPane.tsx` | `04` `07A` | **仅开发者模式显示的「开发者模式」页**：打开实时调试日志、设置文件目录、元素悬停检查、默认关闭的 Lua 拓展自刷新与关闭开发者模式；关闭开发者模式会同时关闭 Lua 自刷新。下载替换规则在通用页。 |
| `src/ui/settings/panes/DebugPane.tsx` | `04` `07A` | **仅开发者模式显示的「开发者模式」页**：显示模式状态、诊断窗口入口与关闭按钮；与「高级设置」分开 |
| `src/ui/DebugLogWindow.tsx` | `02` `04` | `windows/debug-log.html` 独立窗口：每 400ms 拉日志增量并实时滚动。固定英文、黑底等宽、无主题继承、无翻译；支持全文复制与 `.log` 导出。 |
| `src/ui/diagnostics-text.ts` | `02` `04` | 调试日志窗口的 `Show Diagnostics` 覆盖层：把编译、工具链和运行时信息排成固定英文文本；Windows 显示 WebView2，Linux 显示 GTK/WebKitGTK，不把另一平台字段混进来。 |
| `src/styles/debug-log.css` | `04` | 调试日志窗口专用样式：只使用纯黑 `#000`、纯白 `#fff` 和白色边框，方角、等宽、不读取任何界面或文档主题变量。 |
| `src-tauri/src/debug_log.rs` | `02` `04` | 纯 Rust 保底模式：把持久调试日志复制为临时 `.log` 并交系统默认查看器，不初始化 Tauri/WebView。 |
| `src-tauri/src/log.rs` | `02` `04` | `日志!` 在调试闸门开启时同时写 stderr 与数据目录中的 `nota-debug.log`；提供与写入共用锁的增量读取。 |
| `src/ui/export-image.ts` | `02` `04` | 当前文档图片导出：用导出 HTML 在离屏 iframe 中完成布局，再经 SVG foreignObject 与 canvas 生成纵向 PNG；不引入第二套 Markdown 排版。 |
| `src/ui/useMenuFeatures.ts` | `02` `04` | 菜单里的跨文档工作流：新建窗口、快速打开、保存全部、定位、侧栏搜索、删除、只读模式和侧栏搜索信号。 |
| `src/ui/outline.ts` | `02` `05` `06` `07A` | 字数统计纯函数。2026-10-25 改为单遍 UTF-16 扫描，ASCII 走整数快路径，代理对仍按一个码点计数；5.18 MB 样例实测约 1.89 秒降至 0.12 秒。判据 `tests/count-text.test.ts` 9 条，含旧算法差分与百万字符样例 |
| `src/ui/view-modes.ts` | `04` | 三种编辑模式的**显示名**与出厂顺序（**45 行**）。⚠️ **2026-09-30 删掉了短名那一列**（原来是一长一短 `{ short, full }`，短的专给状态栏那格字）：状态栏改成一颗 `</>` 图标之后短名没有读者了，于是 `VIEW_MODE_LABELS` 直接是 `Record<ViewMode, string>`；随之从 `zh-ui.ts` 删掉 `"Source"` / `"Split"` 两条中文（**留着就是废键，`i18n-check` ③ 会 FAIL**）。⚠️ **2026-10-07 起这张表一个读者都没有**（偏好设置里那个「编辑模式」下拉删了），**文件照旧留着**——它是"加第四种模式"时唯一会当场编译不过的地方（理由写在它文件头，别当死代码清掉）。⚠️ 只是名字表，**不含切换逻辑**——切换 2026-10-07 起走 `ui/useFileKindMode.ts` 的 `设模式`（以前是 `App.tsx` 的 `updateSettings({ view_mode })`，那条路随字段一起没了） |
| `src/styles/doc-theme.ts` | `04` `05` `08` | **文档主题的限域注入器**：用 `CSSStyleSheet` 解析后把每条选择器收到 `.editor-pane` 之下（`:root`/`html`/`body` **改写成** `.editor-pane`，不是加前缀）。⚠️ **这一步就是"文档主题碰不到外壳"的全部保证**，六条规则写在它顶上；新增 at 规则的处理要连带改 `04` §3.3。📌 **2026-11-04**：在限域前补窄范围 Typora 结构别名：`thead` → `tr[data-is-header]`、`.md-inline-math`、`.md-table-wrap`、任务列表、Alert、HTML 块、`figure` 表格和 `#write.first-line-indent`；Typora 正文块对齐兜底为 `start`，标题保持主题选择。📌 **2026-11-14**：绘制结果只缓存最后一份，避免数 MB 的导入主题同时保留源 CSS 与四份限域结果。📌 **2026-11-22**：选区色板从主题色派生，保证填充相对页面至少 2.5:1、文字 4.5:1、描边 3:1；表格选区共用同一色板。 |
| `src/editor/inline-delimiter.ts` | `05` `02` | **GFM 行内定界符解析**：含 `*` / `_` 的普通段落直接调用 micromark 生成的标准 AST，遵循 delimiter run、左/右 flanking 与嵌套规则；Nota 专有语法继续走扩展规则。反斜杠只转义 ASCII 标点，LaTeX 命令保持原样。完整结构才提升为 mark，未闭合字符保留普通文本。判据 `tests/inline-delimiter.test.ts` 8 条 |
| `src/styles/themes/cde.css` | `04` | **CDE 文档主题迁移源**：深底浅字、方角、无装饰线；不在 `themes.rs::BUILTIN`，不编进安装包。 |
| `src/styles/external-themes/cde/theme.css` | `04` `08` | **完全外置的 CDE 界面风格包入口**：只在用户把它安装为 `cde.css` 后由通用界面风格机制加载；同目录 `assets/` 中的图标、字体与许可证全部自包含，不得静态导入或编译进主程序。 |
| `src/ui/DialogClose.tsx` | `04` | **所有模态对话框共用的右上角关闭按钮**：统一 `Close` 可读名称、16px `nota-close-symbolic` 图标；`.dialog-close` 提供 32px 点击区、主题圆角、悬停/按下态与焦点环。新增对话框时必须同时渲染它 |
| `src/styles/themes/adwaita/{README.md,theme.css,dark.css}` | `04` | **只读内置 Adwaita 文档主题**。2026-10-18 起安装包仅内置 `adwaita` / `adwaita-dark`，用户目录不能覆盖这两个 id。README 写明禁止修改，并列出 Linux/macOS/Windows 的用户主题目录；用户主题可带相对 CSS 资源和同目录许可证。其他官方主题源码留作独立仓库迁移，不随包。 |
| `src/styles/themes/adwaita/theme.css` | `04` `10` | Adwaita 文档主题浅色那一份：纸面、标题、正文、引用、表格、代码和图片规则。 |
| `src/styles/themes/adwaita/dark.css` | `04` `10` | Adwaita 文档主题深色颜色补丁：暗面变量，以及浅色主题里写死的表头、隔行底色、行内代码和引用暗面覆盖。判据在 `tests/doc-theme-mode.test.ts`。 |
| `src/styles/diagram.css` | `04` `05` | 图表那块的皮：`.nota-diagram-preview` 的三种 `data-state`（空态 / 错误卡 / 画好的）、居中与「别溢出」。⚠️ 这里那条 `max-width: 100%` **只管内联样式还没改的那一帧**——**真正生效的上限在 `editor/diagram-view.ts`**（按 `viewBox` 自然宽取 `min(100%, 自然宽)`），只写 `100%` 会让小图被容器宽等比放大 |
| `src/styles/math.css` | `04` `05` | **公式那棵树**（2026-09-26）：源码区、半透明分隔符、KaTeX 渲染区、预览框与命令候选。行内公式根节点、面板和输入框统一 `white-space: nowrap`、`overflow-wrap: normal`、`word-break: normal`、正文 `line-height` 与 baseline，阻止 LaTeX/CJK 主题的段落断行规则把 `$…$` 拆开或撑高；`$` 继承正文字体字号。块公式仍在源码区下方显示独立预览。⚠️ KaTeX 自己那份 CSS 只管 `.katex`；命令候选族必须保留 `[hidden] { display: none }` |
| `src/styles/video.css` | `04` `05` | **视频那颗播放器**（2026-09-28 新建，60 行）：宽度上限、圆角、两条 `:fullscreen` 保险。⚠️ 只有三条规则——视频的长相是浏览器给的，任何一条都可能盖住原生控件的定位。⚠️ 文档主题里那条 `video` 是**导出**那条路唯一的落点（`nota-` 类名会被摘掉），改一处要想着另一处 |
| `src/styles/marks.css` | `04` `05` | **"光标所在的标记"那两类提示的皮**：`.nota-srcmark` 管块级装订线；`.nota-markhint` 管行内标记 widget。2026-10-25 起引用、无序列表与代码围栏使用 `--nota-source-*-icon` 指向的自绘 SVG，位置 `top:50% + translateY(-50%)`，主题可替换图形；两类都不进文档、不参与导出 |
| `src/styles/theme.css` | `04` `08` | 界面那两条轴的**唯一入口**：2026-09-26 起只剩四行 `@import`（原 1117 行顶破 1000 行硬线，就地拆成 `theme/` 下四份）。⚠️ **四份的顺序是承重的**：`base` → `shape` → `color` → `extras`，`base` 与 `shape` 的选择器权重都是 (0,1,0)、靠"后来居上"决胜，调换顺序会让**所有风格的圆角与控件高静默失效**；`extras` 必须在最后。⚠️ 全仓"见 `theme.css` 的某个变量"那些注释**仍然成立**（变量还是从这条路进来的），所以拆完不必去改它们。⛔ 文档主题一个变量都不许经这里中转 |
| `src/styles/theme/base.css` | `04` `08` | 拆出来的第 ① 份：`:root` 公共量（两条轴本身）＋ `[data-ui-mode]` 两段。⚠️ `--font-ui` / `--font-mono` / `--font-doc` 三条字体栈**定义在这里**，⛔ `--font-ui` 不许出现衬线（用户 2026-09-24：「绝对不要用衬线字体做UI字体」；`doc-sync-check.sh` ⑥ 会查）；`--font-doc` 可以是衬线但**只有 `.editor-pane` 下的正文能引**（同 ⑥ 之二，白名单是 `theme/` + `editor.css` + `themes/`）。⚠️ 2026-09-24 按「默认风格轻快一点」调过底色/边框/强调色，并把 Adwaita 的圆角/间距/控件高各放松一格，原值写在注释里 |
| `src/styles/theme/shape.css` | `04` `08` | 拆出来的第 ② 份：**轴一（形状）**，七档风格各一段（`[data-ui-style="x"]`）：圆角、间距、控件高、动效、阴影。⚠️ **一个颜色都不许写进来**——写死颜色这一档就配不了暗色。⚠️ 内置档 id 在这里出现，是**三份抄本之二**（另两份是 `ui_styles::BUILTIN_IDS` 与 `AppearancePane.tsx` 的 `STYLE_ORDER`），`tools/doc-sync-check.sh` ⑦ 查三份是否一致。⚠️ `backdrop-filter` 在 WebKitGTK 上**实测静默失效**，所以 `--material-bg` 的 alpha 一律是 0.97，规范里的模糊半径存在 `--material-blur` 里等哪天能用 |
| `src/styles/theme/color.css` | `04` `08` | 拆出来的第 ③ 份：**轴一 × 轴二（颜色）**，七档 × 明暗 = **14 段**都要有（`[data-ui-style="x"][data-ui-mode="y"]` 双属性块），`yaru` 与 `yaru-blue` 当年共用形状那一段（⚠️ 那一档 2026-10-07 已删——写法本身留着当范例）。⚠️ 2026-09-24 加的 `--find-hit` / `--find-current` **单独两个变量而不是复用 `--accent`**：高亮要盖在**正文**上，两者在暗色下的合适值差得很远。⚠️ 规范里的强调色**次色/按下色故意没有 token 化**（全仓共用一条 `filter: brightness(0.94/0.88)`），理由与欠账记在 `04` §3.2c |
| `src/styles/theme/extras.css` | `04` | 拆出来的第 ④ 份：变量表达不了的那几件事，**唯一带组件选择器的一份**，必须在最后加载（它要盖住的正是前面定下来的值） |
| `src/styles/ui-style.ts` | `04` `08` | **用户导入的界面风格的注入器**（2026-09-26）：把那份 CSS 塞进一个固定 `<style id="nota-user-ui-style">`，**追加到 `<head>` 末尾**。⚠️⚠️ **这里故意什么都不改写**（`doc-theme.ts` 那边相反，那边必须限域）——界面风格要改的就是整个外壳，套一层 `.editor-pane` 前缀等于把用户那份文件整个废掉，而且**不报错**。于是"同名覆盖内置"这条规则的全部实现就是**文档顺序**：后者胜出，一条冲突检测代码都不用写。⚠️ 没有解析也就没有校验，语法错由 WebKit 自己丢那一条，不做二次报错；⚠️ 用**一个固定的 style 元素**替换而不是每次 append（否则来回切风格会堆出一串，而且越早的越靠前越容易被盖住，症状是"我改了文件、重启没生效"） |
| `src/styles/inline-style.ts` | `01` | **运行时 `<style>` 的统一注入器**（2026-10-29）：复用固定 id，并从页面现有 style/script 复制 Tauri CSP nonce。⚠️ 发行版里没有 nonce 的动态 style 会出现 `style.sheet === null`；文档主题与用户界面主题都会静默退回默认配色。已有无 nonce 元素要重建，不能只补属性 |
| `src/ui/useUiStyles.ts` | `02` `04` `08` | 用户导入的界面风格的**清单 / 注入 / 打开目录**（2026-09-26，按 `useDocTheme` 的先例单独一个 hook：要问后端、是异步的）。⚠️ **判据是"这一档有没有文件"，不是"是不是内置那七档之一"**——用户放一个 `adwaita.css` 就是覆盖内置，那时 `data-ui-style` 仍是 `adwaita` 但那份 CSS 得取回来；这个信息只有清单的 `builtin` 那格有，所以清单必须先拿到手。⚠️ 清单是**状态不是事件**（同 `panels` / `themes`）：运行期间往目录里丢文件**不会**触发通知，要重开应用。⚠️ 取失败**安静退回内置那套**（文件被删是很平常的事），但**必须真的把注入的那份撤掉**，否则用户看到"我删了文件、风格还在"。⚠️ 与 `useAppearance` / `useDocTheme` 三方分工写在文件头上 |
| `src/ui/useBootReveal.ts` | `02` `04` | 主窗口揭幕：窗口先隐藏预热，设置、界面风格 CSS、编辑器实例与当前文档主题都就绪，且编辑器已聚焦后才调用宿主显示；没有网页加载层，也不等 `document.fonts.ready`。⚠️ 正常路径由编辑器就绪揭幕，5 秒计时器只作初始化失败兜底；首帧白闪由窗口 `backgroundColor` 消除。 |
| `src/bridge/types-runtime.ts` | `02` `05` | Pandoc 导入格式 / 导入结果与更新下载进度三类运行时边界形状；`types.ts` 原样再导出 |
| `src/styles/update-debug.css` | `02` `04` | 软件更新进度条与独立诊断窗口样式；在 `overlay.css` 之后加载 |
| `src/styles/icons.css` | `04` | 图标遮罩原语：`.icon` 是 **`mask-image` + `background-color: currentColor`**，`mask-image` 消费 `--icon-override`（由 `--icon-<逻辑名>` 生成）并回落到默认图；`.icon-missing` 画虚线框、`.btn-with-icon` 给图标与文字那道 `gap`。主题覆盖规则不再写进这里 |
| `src/styles/applyTheme.ts` | `04` | 轴 → `<html>` 属性的写入口（**两条走 `data-*` 属性，第三条「主题色」走内联 `--accent` / `--accent-fg`**：前两条是"选哪一格"、离散，第三条是一支连续的量，1677 万种颜色写不成选择器格。理由在文件头） |
| `src/styles/accent.ts` | `04` `08` | **第三条外观轴「主题色」的纯函数**（2026-09-26，用户：「这个主题只包含一个 UI 的设计样式……而不包含主题颜色」）：`parseAccent`（认 `#rgb` / `#rrggbb`、前导 `#` 可省、短写法**逐位翻倍**；认不出来一律 `null` = 跟随风格，不抛异常）＋ `相对亮度` / `对比度`（WCAG 那两条）＋ `accentFg`（强调色上那行字用黑还是白）＋ `accentVars`（返回 `null` = 调用方要把上一次写的**摘掉**）。⚠️⚠️ **`accentFg` 的判据是一个亮度阈值 0.25，不是"挑对比度高的那个"**——第一版是后者，拿 `color.css` 那 15 对一量**有 7 对不一致**（含 Adwaita 的旗舰蓝 `#3584e4`，会翻成黑字）；0.25 是从出厂值里"读"出来的（白字那侧最高 0.238、深字那侧最低 0.258）。⚠️ 本文件**不碰 DOM**，所以 `tests/accent.test.ts` 能在 node 里跑 |
| `src/styles/app.css` | `04` | **外壳骨架**：全局 reset、窗口骨架、沉浸模式、工具条、按钮原语。⚠️ ⚠️ 2026-09-29 按功能拆成五份**（那一份当时 836 行，用户当天给的新尺子）：骨架与 reset（本行）＋ `menubar.css`（菜单栏与弹层）＋ `tabs-status.css`（标签栏与状态栏）＋ `home.css`（主页与最近打开）＋ `toast.css`（提示条）。⚠️ **`app.css` 必须是五份里第一个加载的**（那段 `*` / `html, body` 的 reset 是别人的底子）。⚠️ **不含正文编辑区**（`editor.css`），也**不含左侧栏**（`sidebar.css`），**更不含四个对话框与 Emoji 补全面板**（`overlay.css`）。2026-09-27 拆出浮层那一族之后从 1040 行回到 748 行（**当晚 826 行**：`.tab-menu-anchor` 与同批几处）。⚠️ 2026-09-27 晚多了 `.tab-menu-anchor`（标签栏右键菜单的锚）：`position: fixed` ＋ **尺寸必须是 0**——`MenuPopup` 自己带 `top: calc(100% + 5px)`，锚有高度就会把菜单推走；⚠️ 父层不能有 `transform`/`filter`/`contain`（`.app` 只有 `position: relative`，安全）。📌 **2026-11-04**：`body` 统一 `user-select: none`，只给正文 `.ProseMirror`、CodeMirror、表单控件与 contenteditable 恢复 `text`；禁止再逐个按钮补禁选。开发者开关通过 `html[data-ui-text-selectable="true"]` 临时全局放开 |
| `src/styles/menubar.css` | `04` | **菜单栏**（2026-09-29 从 `app.css` 拆出，**209 行**）：`.menubar` / `.menu-popup` 那一整棵树。⚠️ 2026-09-30 多了 `.menu-heading`（`MenuPopup` 那个可选 `heading` 的画法，状态栏「字数统计」菜单顶上那一行）。⚠️ 同批那条 `prefers-reduced-motion` 里**加上了 `.status-menu-anchor .menu-popup`**：状态栏那个菜单往上弹的动画写的是 0,2,0 的选择器，压得过底下那条 0,1,0 的 `animation: none`——不补上它，关掉动画的用户照样会看见这一条在动 |
| `src/styles/tabs-status.css` | `04` | **标签栏与状态栏**（2026-09-29 从 `app.css` 拆出，**231 行**）。⚠️ `.tab-menu-anchor` 在这里，尺寸必须是 0。📌 **2026-09-30 起这两条挂在 `.app-main` 里**（不再是 `.app` 的直接子项）：用户照 Typora 要「注意下方变化」= **侧栏要通到窗口底**，而这两条原来横跨整个窗口宽、正好占了侧栏底下那一段。⚠️ 不是"标签栏跑到正文下面去了"——它原先就在正文下方（`.tabbar` 上是 `border-top`）。同批删掉 `.status-mode` / `.status-strict` / `.status-dirty` 三条规则（那三格不画了），加了 `.status-btn`（20×20 的两颗开关，`[data-on]` 用**文字色**点亮而不是底色——底色已经被悬停占了）与 `.status-count`（`cursor: default`：那格的信息全在 `title` 里）。⚠️ **同日晚又加了四组**（悬停那两颗 ＋ 那个菜单）：`.status-aux`（**`opacity: 0`**，由 `.statusbar:hover` 与 `.statusbar:focus-within` 两条打开）、`.status-count-group`（`gap: 2px`，比 `.status-right` 那个 12px 小得多——这三样是**一件事**，12px 会把它们推成三件不相干的东西）、`.status-menu-anchor`（与 `.tab-menu-anchor` 同一套的零高度 `fixed` 锚，**唯一不同是往上弹**：`bottom: calc(100% + 5px)` ＋ `right: 0` ＋ `transform-origin: bottom right` ＋ `animation-name: menu-popup-in-up`）与那个 `@keyframes menu-popup-in-up`。⚠️ **用 `opacity` 而不是 `display: none` / `visibility: hidden`**：后两者会让这两颗在**键盘上**也一起消失（Tab 走不到、读屏念不到）；也正因 `opacity:0` 的元素照样能聚焦，`:focus-within` 那条是**必需**的。⚠️ 副作用一条（明写在 CSS 里）：**点左边那两颗开关之后，右边这两颗也会一直亮着**（焦点还在这一栏里），这是"焦点在这一栏内"的字面意思，拆细要动 JS、不值。⚠️ **2026-10-04 加了 `.statusbar-close`**（第 49 项那颗 ×，`color: var(--fg-faint)` ＋ 悬停 `--fg`）：**只覆盖颜色两项**，尺寸与悬停底色全走 `.status-btn`——**四栏那四颗 × 必须同一套长相**（`sidebar.css` 的 `.sidebar-close` / `dock.css` 的 `.dock-close` / `bars.css` 的 `.format-bar-close`），一颗有叉一颗没有、或者三颗长得不一样，都像三个人做的 ⛔ **2026-10-11：那一句「四栏那四颗 ×」已过时**——`sidebar.css` 的 `.sidebar-close` 与 `dock.css` 的 `.dock-close` 都删了（用户同一句话），今天只剩**两颗**：`.format-bar-close` 与 `.statusbar-close`。 |
| `src/styles/home.css` | `04` | **主页**与「最近打开」（2026-09-29 从 `app.css` 拆出） |
| `src/styles/toast.css` | `04` | **提示条**（2026-09-29 从 `app.css` 拆出）。⚠️ `z-index: 80`：菜单之上、确认框之下 |
| `src/styles/overlay.css` | `04` | **浮层那一族**（2026-09-27 新建，313 行，按职责从 `app.css` 拆出——加了 Emoji 选择框之后那份 1040 行、破 1000 行硬线）：确认框 / 输入框 / 插图框 / Emoji 选择框 / Emoji 补全面板。⚠️ **四个框必须待在同一个文件里**（共用遮罩与层叠顺序）。⚠️ **必须在 `app.css` 之后加载**：`.emoji-cat` 要盖掉 `.btn` 的内边距，靠"后来居上" |
| `src/styles/command-palette.css` | `04` | 命令面板的遮罩、搜索框、结果行、勾选标记、禁用态和快捷键提示。⚠️ 全部使用主题变量；面板层高于普通弹层，低于右键菜单。 |
| `src/styles/window-id.css` | `04` | Hold-to-show window identifier layer; split out of `overlay.css` to keep the dialog stylesheet below the hard line limit. |
| `src/styles/sidebar.css` | `04` | **左侧栏**：栏本身、文件树、大纲、拖动把手与空态。`.sidebar-empty-state` 只在侧栏 `:hover` 或 `:has(:focus-visible)` 时显示，鼠标点击残留的普通焦点不常驻。保留 6px 拖动命中区、160ms 开合动画与 `prefers-reduced-motion` 关动画。 |
| `src/styles/settings.css` | `04` | 偏好设置框的**壳与版式**。⚠️ **在 `app.css` 之后加载**，遮罩 `.confirm-backdrop` 的底子还在那边；框体**不再复用** `.confirm-dialog`（那套是给 320–440px 窄框写的）。2026-09-23 从 `app.css` 拆出，**2026-09-29 又按功能拆成三份**（那一份当时 962 行）：壳与版式（本行）＋ `settings-controls.css` ＋ `settings-widgets.css` |
| `src/styles/settings-controls.css` | `04` | 设置框里的**控件原语**（2026-09-29 从 `settings.css` 拆出）：下拉、开关、滑块、单选、输入框、按钮排、明暗缩略图。⚠️ 只管控件长什么样，摆在哪一栏在 `settings.css` |
| `src/styles/settings-widgets.css` | `04` | 设置框里的三块**专用小件**（2026-09-29 从 `settings.css` 拆出）：`?` 气泡、快捷键那一页。⚠️ 气泡被 `overflow` 裁切这件事是目检抓到的，改之前读注释 |
| `src/styles/editor.css` | `04` | 正文编辑区的**壳与版式**：编辑区本体、分屏、正文列宽、段首缩进、**写作模式**（`.nota-dim` / `.cm-editor.nota-focus`）。2026-09-22 从 `app.css` 拆出，**2026-09-29 又按功能拆成三份**（那一份当时 945 行）：外壳与版式（本行）＋ `editor-inline.css` ＋ `editor-blocks.css`。⚠️ **正文列宽那条 2026-10-09 起默认不生效**（`max-width: var(--content-width, none)`，变量只在开了「限制正文宽度」时才由 `ui/EditorPane.tsx` 写）——照旧别把 `hr` 也限宽（那会让分割线只剩左半截）；⚠️ **代码块上下都是 30px**（2026-09-26 照 Typora，原来是 `0 0 30px`），与相邻段落 `margin` **取大的那个**（不是相加）；⚠️ `.nota-lang-icon--logo`（透明底 + vscode-icons 真图）与 `.nota-lang-icon`（底色 + 字母徽章）是两套互相矛盾的 `background-*`，**别合到一条规则里**。📌 **2026-11-04**：`.ProseMirror { width: 100% }` 防止它作为 flex 项在 Typora `margin:0 auto` 下按内容收缩，导致空文档光标居中。📌 **2026-11-28**：`.nota-typewriter` applies the measured top and bottom padding to ProseMirror and CodeMirror content. |
| `src/styles/editor-inline.css` | `04` `05` | **行内那一层**（2026-09-29 从 `editor.css` 拆出）：高亮 / 上标 / 下标 / 下划线、裸 HTML 与注释、脚注、智能标点的仅显示转换。⚠️ 与 `marks.css` 分工：那边是光标旁的提示，这边是标记生效后的样子 |
| `src/styles/editor-blocks.css` | `04` `05` | **块级那一层**（2026-09-29 从 `editor.css` 拆出）：代码块、任务列表复选框、普通表格、分隔线与引用。列宽拖动手柄已移除。⚠️ 必须排在 `code-block.css` 之前。📌 **2026-11-04**：统一源码面的 CodeMirror 强制 `text-align:left`，防止 Typora 图表面板的居中规则影响源码 |
| `src/styles/bars.css` | `04` | **编辑区上方那几条横条**（2026-09-24）：格式化工具栏 + 查找替换条 + **两个编辑器共用的命中高亮**（`.nota-find-hit` / `.nota-find-current`）。⚠️ 单独一份而不是塞进 `app.css`：那几条贴着编辑区、跟着 `mode` 走，外壳那套不跟。⚠️ **2026-10-04 加了 `.format-bar-close`**（第 49 项那颗 ×）：`position: sticky; right: 0` ＋ 不透明底色 `--bg-subtle`（粘住的元素要盖住从它底下滚过去的按钮），详见 §2 里 `ui/FormatBar.tsx` 那一行 |
| `tests/modal-trap.test.ts` | `02` `06` | **9 条**（2026-10-04，新文件，第 50 项）：测 `ui/useModalTrap.ts` 的 `陷阱落点`——没有格子／焦点在外面（`null`、容器自己、页面别处）／**首尾互跳两个方向都夹住**／格子中间放行（`自然移动`）。⚠️ 它**证明不了**钩子真挂上了监听、真的 `focus()` 了那个格子、`可聚焦` 的 `offsetParent` 过滤——那要真 DOM ＋ 真事件循环（本仓没有 jsdom），账在 `docs/06` §5.45 |
| `tests/tablist-keys.test.ts` | `02` `06` | **6 条**（2026-10-04，新文件，第 50 项）：测 `ui/useTablistKeys.ts` 的 `页签下一个`——空表给 `-1`／不认的键给 `-1`／Home·End／左右与绕圈／只有一颗时原地。⚠️ **「手动激活」那条口径（方向键只挪焦点、Enter 由 `<button>` 自己点）不在纯函数层面**，由"钩子压根不接 `onSelect`"这件事保证 |
| `tests/math-commands.test.ts` | `02` `06` | **35 条**（2026-10-04，新文件）：测 `editor/math-commands.ts` 的**纯逻辑**——一、表本身（两份规模、名字不重复、**`\div` 那条同名顶替**、每条都成形、`常用` 恰好 10 条且 `<= 候选上限`、physics 参数个数、关掉 physics 时 `\vb` 不在）；二、`找当场`（反斜杠**奇偶**判据——`\\` 不是命令头、`\\\` 是；数字与汉字不算字母；光标在词中间）；三、`挑候选`（前缀、短优先、大小写不敏感、**不模糊**、截断、每次返回新数组）；四、`套用`（光标落进**第一个** `{}`、无洞的命令、右边的字母留着）；组一里另有一条**样本单独立得住**（出现了 `\right` 就得有 `\left` 配着——⚠️ 判据**不能用 `includes`**，`\rightarrow` 里就含着 `\right`；它只查配对规矩，**证明不了**「渲染得成不成功」，那要真 DOM）。⚠️ **它不碰 DOM、也不碰文档**——弹窗怎么画是 `math-suggest.test.ts`，写回文档是 `math-view.test.ts` |
| `tests/math-suggest.test.ts` | `02` `06` | **27 条**（2026-10-04，新文件）：测 `editor/math-suggest.ts` 那一层——一、开与合（起手藏着、喂空词就收）；二、键盘（Escape **只收弹窗**、↑↓ 到头就停、回车与 Tab 走**同一个收下口子**、←→/Home/End 收起来不吃键）；三、鼠标（`mousedown` 先 `preventDefault` 再收）；四、无障碍（`role=option`／`aria-selected`／`aria-activedescendant` **报给调用方**）；五、预览（同一条命令只画一次 ＋ 画不出来**吞掉**）；六、physics 角标 ＋ `span`·`div` 两档。⚠️ 假 DOM 里 `katex.render` 会炸，所以 `画预览` 是**注入**的——这一层量的不是「KaTeX 画得对不对」 |
| `tests/math-view.test.ts` | `02` `06` | **前端第一批可运行测试**（2026-09-26 建；⚠️ **2026-10-07（第 89 项）拆成两份**：这一份留**「公式节点自己」五组**——① 真插件规格（源码在内容里还是在 `attrs.value` 里）② 取源码与写回（真 `toMarkdown`）③ 用户报的那串 `$$␣` ④ 真插件的两条线（装饰 ＋ `appendTransaction`）⑤ NodeView 的逻辑（假 DOM）。现为 **42 条**；2026-11-02 增加行内预览首次显示、脱离文档流、视口中心定位、盒内居中、源码边界 Left/Right、内部焦点与公式面板编辑态判据。「公式之外围」三组在 `tests/math-wiring.test.ts`，两份共用 `math-fixture.ts`） |
| `tests/math-wiring.test.ts` | `02` `06` | **20 条**（2026-10-07，第 89 项拆出来的新文件）：**公式节点之外围**那三组——`insert.ts::插公式块`（「插入 → 公式」那一下）／ 序列化不给行首井号加反斜杠（`lax-heading.ts`）／ 命令补全弹窗的接线（`math-suggest.ts` 那一层；它自己那份测试在 `math-suggest.test.ts`，这里量的是「NodeView 把它挂上、敲进去它自己开」）。⚠️ **20 ＋ 31 ＝ 51，与拆之前一条不差**；两份共用 `tests/math-fixture.ts`（真 `Ctx` ＋ 真 `Schema` ＋ 假 NodeView 支架）。⚠️ 拆的**触因是行数**（1024 越了 1000 那条硬线），不是跑得慢——两份都还是 0.1 秒上下 |
| `tests/math-fixture.ts` | `02` `06` | 不是测试，是上面两份**共用的地基**（真 `Schema` ＋ `ParserState`/`SerializerState` ＋ 造 `EditorState` 的小工具）。⚠️ 它**没有 `main`**、单独跑没有意义；改它等于同时动那两份，两边都要重跑 |
| `tests/video-view.test.ts` | `02` `06` | **12 条**（2026-09-28）：测 `editor/video-view.ts`。三组——① **判据**（带查询串／片段、大小写、`.bashrc` 那种没后缀的、图片一律不认、`.mov`/`.mkv`/`.avi` **有意**不认）② **那张后缀单子本身**（必须小写、不带点、无重复——写成 `".mp4"` 或 `"MP4"` 的后果是**永远判不出来**，而没有东西会抱怨）③ ⚠️ **读源码查三处接线**：`create.ts` 真的 `.use(视频视图)` 了 / `main.tsx` 真的引了 `video.css` / 三份文档主题里真的有那条 `video`——这三处漏一处的症状**全是静默的**。⚠️ 本仓没有测试框架（跑法见 `06` §6.3）；⚠️ NodeView 本体（真 DOM、播放、拖动、全屏）**这四条一条都盖不住**，账在 `07` 第 87 项 |
| `tests/video-view.test.ts` | `02` `06` | **2026-11-01 追加 1 条**：图片直接删除按钮、失败告警节点与导出排除接线；真实 DOM 由浏览器 E2E 覆盖。 |
| `tests/file-icon.test.ts` | `04` `06` | **3 条**：Markdown 专用图标、代码/图片/文档分类、隐藏与未知后缀兜底。 |
| `tests/image-source.test.ts` | `02` `06` | **6 条**（2026-10-17）：Unix/Windows 绝对路径、相对路径按文档目录、file URL 解码、网络/data/blob/asset 不碰、未存盘文档不猜路径。⚠️ 不测 `convertFileSrc`（已不用）；真窗口已验证中文路径 SVG 能显示。 |
| `tests/mark-hint.test.ts` | `02` `06` | **17 条**：测 `editor/mark-hint.ts` 的纯位置扫描、提示表 mark id 与多字符标记逐字符拆分。加粗的 `**` 必须成为两颗字符节点，不能退化为不可分文字块 |
| `tests/mark-hint-syntax.test.ts` | `02` `06` | **21 条**：从 `mark-hint.test.ts` 按职责拆出的语法节点与事务生命周期判据——真实语法节点、serializer 排除、代码块排除、连续输入与退格后的整段重解析、活动标记和光标落点 |
| `tests/inline-editing-rewrite.test.ts` | `02` `05` `06` | **20 条**：行内标记整段重解析、Typedown 定界符输入与撤销。覆盖近期同宽闭符优先、光标内源码不改变粗体语义、删除单个定界符或正文星号后立即保留合法粗体／斜体、未配对星号不被序列化成反斜杠、连续星号、自动补全关闭时只写单字符、空对整对退格，以及输入 `~` 后一次撤销不叠加历史临时定界符 |
| `tests/plugin-vim-engine.test.ts` | `02` `05` | **17 条**：Vim 状态机的普通/插入/可视模式、操作符、寄存器、宏、点重复与 vimrc 映射；新进程窗口启用 Vim 时初始状态必须是 `-- NORMAL --`，停用时没有指示器；模式提示的 body portal 锚定编辑区右下角 |
| `tests/plugin-api-version.test.ts` | `02` `06` | API compatibility policy: startup directory scans retain incompatible manifests as failed entries, minor compatibility is one-way, major changes are rejected, and the frontend surfaces a visible error. |
| `src/ui/plugin-api.ts` | `04` `11` | Pure API-version comparison and the localized guidance shown for incompatible extension versions. |
| `tests/element-inspector.test.ts` | `04` `06` `07A` | **16 条**：元素选择器、字体/颜色/盒模型摘要、上下翻转与视口夹紧，以及开发者模式开关、Rust 默认值和浮层命中契约 |
| `tests/color-picker.test.ts` | `04` `06` | **4 条**：9×5 色板合法性、无原生颜色输入、键盘/自定义输入和样式接线 |
| `tests/theme-import.test.ts` | `04` `06` `08` | **11 条**：ZIP/CSS 与 Typora 文件夹入口、官方包与原生布局、原样复制、Typora 根选择器映射、字体声明识别、变量桥、正文对齐、CodeMirror token、表头、`figure` 表格以及常见内容结构映射 |
| `tests/block-keys.test.ts` | `02` `05` `06` | **8 条**：引用开头空格/退格、引用中的空行退格、空列表项 Enter 退出、空表格退格删除，以及 Vim 前置放行契约 |
| `tests/debug-log-window.test.ts` | `02` `04` `06` | **8 条**：独立日志入口、400ms 增量跟随、纯黑白样式、持久日志命令、生命周期记录，以及 Linux 调试进程显示后显式把 GTK 焦点交给 WebView 并在 XWayland 激活后重试 |
| `tests/code-block-lift.test.ts` | `02` `06` | **4 条**：非空代码逐行转段落、空代码转空段落、空白行保留、非代码块不转换；不建 DOM |
| `tests/refractor-runtime.test.ts` | `02` `06` | **5 条**：运行层导入时不自动加载完整语言表、基础表保持 62 个名字、主动请求后注册到至少 200 个名字、标记就绪、重复请求复用完成状态 |
| `tests/icon-theme.test.ts` | `02` `04` `06` | **7 条**：主题图标覆盖链、CDE 映射、源码标记 SVG 接线与垂直居中、外置主题边界，以及所有自绘 CDE 图标存在且为 16 格源 |
| `tests/math-input.test.ts` | `02` `06` | **36 条**（2026-09-26 建 16 条，2026-09-27 加三组，**2026-10-04 加守卫二与第四组**，**2026-11-02 加光标两侧闭符补提交**）：测 `editor/math-input.ts` 的输入规则与 `commonStyleCommit` 插件，逐行对着**真解析器**（`remark-parse` ＋ `remark-math`）的口径。⚠️ 它是这个文件"口径是'解析器怎么读我就怎么转'"那条规矩的机器判据。⚠️ **2026-09-27 换了地基 ＋ 加了三组**：schema 从**上游**那份换成**本仓**那份（`ctx.get(行内公式规格.key)(ctx)`），三组新用例钉 `dollars` 真的盖了章（2 / 1）＋ `$$x$$` 存盘**原样**（⚠️ 2026-09-27 之前这里写的是"存盘会变成 `$x$`"）。⚠️⚠️ **它自己栽过一次**：那个假 `addNode` 只收前三个参数、把第四个（`{data:{dollars}}`）**扔了**，于是"跑了真 `runner`"是假的；而拿上游规格建 schema 时 `createAndFill` 对陌生属性名**静默忽略**，所以两处叠起来**不报错**。改它之前先看 `docs/06` §6.3 末那条 📌 |
| `tests/heatmap.test.ts` | `02` `06` | **20 条**（2026-09-27）：测 `ui/heatmap.ts` 的 `算热力` / `读热力记录`。⚠️ 挡的五件事写在文件头，头两条是"错的图**看着完全正常**"那一类：**格子错位**（热力图上没有数字，9 月 3 号的 1200 字画到 9 月 2 号那一格上，没有任何肉眼可见的症状）与**最后一列画出了"未来"**（今天才周三、后面四格却是 0——那不是"没写"，是"还没到"）。⚠️ 还有一条**只在部分时区偏**的坑：`new Date("2026-09-27")` 按 **UTC** 解析，东八区会退到前一天早上八点、整张图偏一格，开发机上可能看不出来。⚠️ **它需要 `--alias:@=./src`**（这份模块要问"界面在说哪种语言"，那句话在 `src/i18n`），但**不需要** `--loader:.svg=text`，跑法在 `docs/06` §6.3 |
| `tests/math-delim.test.ts` | `02` `06` | **47 条**（2026-09-27 建；**2026-10-04 加第六、七、八、九组**）：测 `editor/math-delim.ts`——**行内公式用几个 `$`、存盘照原样写回去**（用户 2026-09-27 拍的「保留」）。五组：`数开头美元` 与 `读美元数` 的纯函数 / **那两个插件真跑一遍**（顶层 `await`，拿 `nodesCtx` 的名单证明"**就地替换、位置没挪**"——这是选用顶层 `$nodeSchema` 而不是 `plugin-math` 那份 `extendSchema` 的全部理由）/ 解析那趟标数 / 存盘按数选处理器 / 端到端往返。⚠️ 它**不建 Editor**，但三处里有**两处**（规格替换、handler 生效）是拿真 `Ctx` ＋ 真 `ParserState`/`SerializerState` 跑出来的；**建 `Editor` 那条路（`$remark` 有没有挂上 `remarkCtx`、`.use()` 的先后）没验**。⚠️ 里面那台 schema 是**手搓的最小版**（少了 `inlineCode` 就当场炸、后面几条跟着报假错），不是编辑器真正用的 commonmark 预设。⚠️ **第九组**是 2026-10-04 加的、**当天改过一次**：上午钉的是第五格（`收严公式`：值紧挨着空格的 `$…$` 还原成正文），**下午那条整条撤回**，于是这一组反了过来——现在钉的是「**贴空格的 `$…$` 照旧是公式**」＋「往返会把值两端的空格 trim 掉」那份**代价**（`$ \LaTeX $` ⇒ `$\LaTeX$`，**知情**，见 `07` BUG-62 与 `05` §4.17 ⑦）。⚠️ 第四格（`不转义美元`）那几条**没动**，所以「第六、七、八组」那 29 条与上一版逐条相同 |
| `tests/syntax-escape.test.ts` | `02` `06` | **14 条**：真 `unified()` ＋ 真 `remark-parse` ＋ 真 `remark-stringify` 验证生产文本策略。覆盖 `[TOC]`、`[!NOTE]`、`[foo]`、行中括号、Markdown 标点、用户已有反斜杠全部按原值输出，真链接／脚注节点不受影响，以及 GFM 表格单元格用 `&#124;` 而不是 `\|` 保护竖线。⚠️ 不含真编辑器 DOM；真编辑器行为由 EditorState 与 mark-hint/math 用例覆盖。 |
| `tests/math-currency.test.ts` | `02` `06` | **23 条**（2026-10-04 新建，`docs/07` 第 54 项）：测 `editor/math-currency.ts` 的**六组**——`是数字` / `是空白` 两个纯函数（⚠️ 空白那一条要认清 micromark 那套**负数码**：`32` 是真空格、`-1` 虚拟空格、`-2` Tab、`-3/-4/-5` 三种换行）／ `该判成正文` 的**真值表逐行**（门槛不过的一律 `false`，过门之后按 Pandoc 那两条）／ **真 `unified()` ＋ `真 remark-math` 跑一遍**（`价格 $100 和 $200 元` ⇒ 全文正文、`$50，公式 $x+y$ 里` ⇒ 正文 ＋ 一颗公式 `x+y`、`$ \LaTeX $` ⇒ **照旧是公式**）／ **对照组**（摘掉我们这一层就复现出病——⚠️ 这一组是分清真修好和"本来就不冒公式"的唯一办法）／ **边界**（`$$…$$` 不进门、全角数字不当钱、判成正文那一对**不被写成 `\$`**）／ **最后那一组直接读 `src/editor/create.ts` 的源码文本**：`.use(收严美元)` 必须排在 `.use(math)` 之后。⚠️ 它**不建 `Editor`**（那要真 DOM），三处里"`$remark` 有没有挂上 `remarkCtx`"这一处盖不住。⚠️ 它**不用** `--alias:@=./src`、也不要 loader |
| `tests/panel-cards.test.ts` | `02` `06` | **37 条**（2026-10-04 新建，第五轮：写作统计面板改成运动手表那套版式）：测 `ui/panel-nodes.ts` 里 `kind = "cards"` 那一块的收窄——六组：① 完整三条（`points` 里的 `0` **要留着**，那是"这一分钟没打"）／② 五个图标名 ＋ 那个兜底（`stopwatch`、`7`、没写 → `record`）／③ 字段类型（`title: 42` → `"42"`、`value: 1240` → `"1240"`——**走的是全文件同一份 `文本()`**，表与 `null` 才丢成空串）／④ `points` 只留有限数字 ＋ 留**最后** 200 个（⚠️ 丢的是最老的）／⑤ `total` 缺了是 `null`（不画那一行）、是空表是三个空串（画破折号）——**两件事**／⑥ 边界（一个字段都不给的块仍是 `cards`、`items` 不是数组 → 空、条数封顶 200）＋ 同一个数组里邻居的块不受影响。⚠️ 它**不建 DOM、不开窗**（`PanelBody.tsx` 那一半画得对不对它一条都证明不了）；⚠️ 它**不用** `--alias:@=./src`、也不要 loader（`tsconfig.json` 的 `paths` 够用） |
| `tests/smooth-stream.test.ts` | `02` `04` `06` | **15 checks for the generic stream renderer**: baseline pacing, deadline catch-up, reset and invalid inputs, plus source/CSS wiring guards. |
| `tests/panel-controls.test.ts` | `02` `06` | **10 条**（2026-10-31 新建）：通用面板 `toggle` / `select` / `file` 的收窄、无效选择项过滤、JSON 默认类型、导入按钮标签；并从源码确认插件 iframe 带 `allowFullScreen` / `allow="fullscreen; autoplay"`，Slidev 画布有 `contain: strict` |
| `tests/list-indent.test.ts` | `02` `06` | **16 条**（2026-10-04 新建，`docs/07` 第 47 项）：量「严格模式的第二条差异：列表里的缩进对齐」——**五组**：① 子列表那一档（`10. aaa` 后面接 **2 格** `1. ccc` **不是**子列表、那一行成同级项且编号被顺排成 `11.`；接 **4 格**才是；`- aaa` 那一档内容首列是 2）；② **缩进不是文档树里的量**（`1. aaa` 接 2 格与接 3 格**解析出同一棵树**；`schema.nodes.list_item.spec.content === "paragraph block*"`；`attrs.indent` 不存在）——⚠️ **整个第 47 项"原先猜的两条判据路都够不着它"这个结论就靠这一组钉着**；③ **序列化那三档**（`1.` / `10.` / `100.` ⇒ 3 / 4 / 5 格）；④ **逐字节往返**（两条不变 ＋ 三条会变，见 `docs/07` 第 56 项第 ⑤ 条）；⑤ **源码文本级**：`create.ts` 里那条 `strict` 根本**没接进**列表这条路（所以"与严格模式无关"是量出来的，不是推的）。⚠️ **schema 是手搓的最小版**（三种列表节点逐字段抄 `preset-commonmark`），不是编辑器真正用的那一份。⚠️ 它**不用** `--alias:@=./src`、也不要 loader |
| `tests/caret-snapshot.test.ts` | `02` `06` | **10 条**（2026-10-04 新建，`docs/07` 第 14 项）：测 `editor/caret-snapshot.ts` 的**三组**——① `读选区快照`（行内选区读得出、`empty` 与 `text` 是两件事、**块结构不影响这一层**）；② 插件**只报变了的**（挂载时报一次初值、重复事务不重复报）；③ ⚠️⚠️ **事实记录：按 markdown 偏移拼接重建不出光标处插入**——行内 ✔、**两段之间 ✘**（少一个段落）、**列表项开头 ✘**（少一个 `- `）、**引用块里那个换行 ✘**（两段粘成一句）。⚠️ 这一组是**永久量测**，不是回归测试：真序列化器的行为变了它就该红，**红了要重新想那条设计，不是改断言**。⚠️ 它用的是**真 `Schema` ＋ 真 `ParserState`/`SerializerState` ＋ 真 `EditorState`/`Transform`**（全部来自 `@milkdown/kit`），但**不建 DOM、不建 `Editor`**，所以能纯 node 跑；⚠️ 不要换手搓 schema——换了第三组就量不出真序列化器的行为了 |
| `tests/blink-caret.test.ts` | `02` `04` `06` | **14 条**：用真 ProseMirror schema 与 EditorState 验证空选区、隔离、活动语法原子与 view 覆盖层；并测标题、普通正文、图片超高坐标的高度上限和顶部对齐，以及原生 caret 透明、公式输入／编辑态停绘、主题色、530 ms 低频定时器、减少动态效果常亮和只给可编辑实例接线 |
| `tests/table-tab.test.ts` | `02` `06` | **67 条**（2026-10-04 新建，2026-10-23 补普通回车）：测 `editor/table-tab.ts` 与 `editor/table-enter.ts`——四道闸 / 中间格与边界的 Tab 现场 / 加行坐标与节点类型 / X11 认键，以及普通回车在中间格挪下一格、末格加行、表格外放行。⚠️ `TextSelection.near()` 有容差，`+2` 只靠纯函数钉；真窗口键位链仍要开窗。 |
| `tests/bar-close.test.ts` | `02` `06` | **13 条**（2026-10-04 新建，`docs/07` 第 49 项）：测「**每个可关的面板都有一颗就地的 ×**」这条口径——**三组**：① 四栏（侧栏 / 插件栏 / 格式化工具栏 / 状态栏）各**恰好**一颗带 `close` 的 className、四颗画的是同一个图标 `nota-close-symbolic`、每颗的 `title` 与 `aria-label` **是同一个键**、那四条键在 `i18n/zh-ui.ts` 里都译了**且都以「收起」开头**（同句式）、四个 class 在各自那份 CSS 里都有规则；② 那条链子接满了（`FormatBar` 的 `onHide` → `EditorArea` 的 `收起格式化栏` → `App.tsx` 接成 `useChromeVisibility` 的 `收起工具栏`），以及**两个入口写的是同一句**（`收起工具栏` 与菜单 `view.toolbarNever` 都是 `setChrome({ toolbar: "never" })`）；⚠️ 状态栏那颗**只关不开**（`设界面({ show_status_bar: false })`，不是 `!`——写 `!` 的话，× 不在屏幕上的那种状态下点它会把栏打开）；③ **读 `MENUS` 的结构**：视图菜单按 `"sep"` 切段，含 `view.statusBar` 那一段必须正好是 `[toggleDock, toolbar, statusBar, menuBar]`，且 `focusMode` / `typewriter` / `readOnly` / `modeWysiwyg` **不在**这一段里。⚠️ **三组读的都是源码文本与数据表，不开窗**——它保证的是「这台机器接对了」，**证明不了**「点下去真的收起来了」（本仓没有 jsdom）；那半截的账在 `docs/06` §6.2。⚠️ 组三红了先读那条 `说明`：往「外壳上画出什么」那一族**加**了一条就更新期望值，加的是别的东西说明**放错了边**。⚠️ 它**不用** `--alias:@=./src`、也不要 loader（esbuild 按 `tsconfig.json` 的 `paths` 自己解 `@/…`） |
| `tests/empty-doc-save.test.ts` | `02` `06` | **8 条**（2026-09-27）：测 `editor/empty-paragraph.ts` 那条**保镖**（`文档别导出空根`）——**空文档存盘必须 0 字节**（用户 2026-09-27 拍板）。⚠️ 它钉的是**两种形状**（段落自己没有孩子 ＝ 新建文档那条走占位符；段落里有颗空文本节点 ＝ 敲了字又退格那条走正常路），以及**保镖那条不许丢**：空文档序列化**不能抛错**（从前是 `mdast-util-to-markdown` root handler 的 `node.children.some`，症状是「正在准备编辑器…」永远不停）。⚠️ 改 `empty-paragraph.ts` 的 `toMarkdown.runner` 必须同批跑这一份。⚠️ 两份规格是从 `ctx.get(nodesCtx)` **取**的（不是手抄），而 `docSchema` 与 `paragraphSchema` **长得不一样**（前者是 `$node`、后者是 `$nodeSchema` 元组），栽过一次，坑记在 `docs/06` §6.3 末那条 📌 |
| `tests/context-menu.test.ts` | `02` `06` | **30 条**（2026-10-04 新建，右键菜单那批；⚠️ **同一天开窗口检时从 27 长到 30**）：测 `ui/context-menu.ts` ＋ **读两份源码文本对账**。八组：① `判落点` 的四档 ＋ **两条顺序**（认领优先于一切；输入框优先于编辑器——公式源码框就住在编辑区里）；② **id 对账**：`表里全部id()` 摊出来的每一条都能在 `MENUS` 里查到（⚠️ 那两条右键菜单**独有**的父项 `ctx.paragraph` / `ctx.insert` 要摘出去，摘法不手抄、拿 `给行` 现摊；`edit.copyAs` **不摘**——它在 `MENUS` 里、编辑菜单里也有它）；③ **处理器对账**：右键菜单里**点得动**的每一条，`src/ui/useCommandTable.ts` 的源码里都得有 `"id":`，且子菜单父项**不该**有；④ **输入框那一档**的实现住在 `ui/ContextMenu.tsx::落到输入框`，对着那份文件的 switch 逐条查（`edit.select` 就是**只在那边**有的那一条）；⑤ `行内下一格`（不绕回／跳灰／到头停住）；⑥ `整行灰`（图标行全灰才算灰、子菜单父项**子项全灰**才算灰）；⑦ `给行`（外壳与「不弹」都返回空、输入框档不含图标行、编辑器档三排＋两栏、开发者工具只在开发模式）；⑧ **`这一档的灰`**（2026-10-04 开窗口检补的：**输入框那一档一个都不灰**、其余三档**原样透传同一份对象**，外加一条与组④配对的「输入框那六条一条不多一条不少」）。⚠️ 组⑧ 钉的正是那次目检抓出来的缺陷：输入框那六条**不过命令表**，套上菜单栏那份 `disabledCommands` 会把「有实现、点得动」的 `edit.select` 画成灰的（用户看到的是一行淡字，键盘 `End` 还会落到它前一条上）。⚠️ **组②③④拦的是同一种已经发生过的坏法**：id 打错一个字符／加了一条菜单忘了实现，症状都是"那一条**永远灰着**"——不报错、不崩，而"菜单里少了一条能点的"肉眼几乎看不出来。⚠️ 它**不开窗、不建 DOM**（本仓没有 jsdom），画出来长什么样、键盘走不走得通、`execCommand` 在输入框上到底能不能用——**一条都盖不住**，那几笔账在 `docs/06` §5.54（**同日已开窗量掉**，见那一节）。⚠️ **它不 import `ContextMenu.tsx`**（那个文件一路引到 `ui/Icon.tsx` 的 `import.meta.glob`，node 里跑不了），所以组④读的是源码文本。⚠️ 它**需要** `--alias:@=./src`，**不需要**任何 loader |
| `tests/hints.test.ts` | `02` `06` | **10 条**（2026-10-06 新建，第 94 项那批）：三组——① 表本身自洽（id 不重复不空 / **每条都写清了触发条件** / 类型只有两种 / 文案取得到且非空——⚠️ 文案那次是**函数**，钉的就是"别在模块级求值"）；② `该显示吗` 那三条规则（上下文 / 静音 / 首次型只看一次，外加"当场型不受看过影响"与"认不出的 id 不许抛"）；③ 口径——**报错文案不许混进表**（用一个正则捞"clipboard/refused/failed"这类词）。⚠️ 它**证明不了**提示出现的时机对不对、屏幕长什么样、静音值有没有落盘 |
| `tests/lang-icons.test.ts` | `02` `06` | **14 条**（2026-09-26）：拿 `src/assets/lang-icons/` 的**真文件列表**与 `refractor` 的**真语言 id** 对账（测 `editor/lang-icons-real.ts`）：表里的图标名都得有那个文件、`图标组` 里的 id 都得是 prism 真认得的、`file_type_` 前缀不许漏。⚠️ 抓取与核验那一半在 `tools/fetch-lang-icons.sh`（`--verify` 对 `SHA256SUMS`），这一份只管**映射表** |
| `tests/atom-space.test.ts` | `02` `06` | **19 条**（2026-09-26）：测 `editor/atom-space.ts` 的判据（**文本节点开头那颗 NBSP ＋ 前一个兄弟是行内原子** ⇒ 换成普通空格；文字/链接/段首/中间那颗一律不动）＋ 包装那层**有没有从 `parent` 里正确找到前一个兄弟**（含 `parent` 为 `undefined` 那一次）＋ **一条源码级断言**：`atom-space.ts` 里**不许出现裸的 U+00A0**（只许写成 `\u00a0`）。⚠️ 那条不是洁癖：第一版就是注释里举例时手一抖把真 NBSP 贴进了源码，看是看不出来的；这一版**又踩了一次**。⚠️ **这份测试盖不住真正栽过的那个坑**：第二版挂的 `$remark` 插件测试全绿却根本没被调用——判据只能是**开窗打字 ＋ 读落盘字节**（`docs/06` §5.22 那组 A/B） |
| `tests/share-card.test.ts` | `02` `06` | **18 条**（2026-10-31 重写）：国际主义骨架 / 作者姓名 / 头像 data URL 与圆形裁切 / 身份清洗 / 圆形裁切几何与保留比例 / 二维码开关 / 曲线与整数标尺 / 横轴细刻度 / 热力图 / 转义 / 深浅色 / 空值 / 文件名 / base64。仍需 `--loader:.svg=text` 与 `--alias:@=./src`；证明 SVG 结构与裁切几何，不证明浏览器像素 |
| `tests/chart-ticks.test.ts` | `02` `06` | **12 条**（2026-09-27）：测 `ui/chart-ticks.ts` 的 `推纵刻度` / `读刻度` / `格式化数`。⚠️ 它钉的是一条**看着不像坏**的坏：刻度上的数字错十倍（`格式化数(109.5)` 曾经写成 `"11"`——去尾零的正则把**整数末尾的零**也吃了），图还是那张图、只是读出来的数不对，**没有人会去怀疑刻度**。⚠️ 另外两组是"插件给的坏刻度不许把整块图带崩"（`null` / `at` 是字符串 / 标签是一整句话 ⇒ 坏项丢掉、好项照画，但**丢掉的档不补**——补一档等于替插件编一个位置）。⚠️ **它不读文件，在哪儿跑都行**（不像 `lang-icons` / `accent` 那两份要找仓库根） |
| `tests/focus-summary.test.ts` | `06` `07` | **34 条**（2026-09-27）：测 `src/ui/focus-summary.ts` 的六组——记一笔（同一秒就地更新 / `running` 一掉就清空）／ 抽稀（保峰 / 单数尾巴原样留）／ 总结与专注率（分母不含警报冻住那段 / 两 0 时是 `null` 不是 0）／ 两个时刻（`说时刻` 补零、`文件时刻` 纯 ASCII）／ 横刻度（少于两点不给刻度）／ 造分享卡（标题副标题 / 三格抬头 / 页脚）。⚠️ 它钉的是**三件写错也不会报错**的事：同一秒追加而不是就地更新（曲线横轴比真实时间密——而"多密"正是这条曲线要传达的东西）、抽稀取平均把峰磨圆、专注率把警报那段算进分母。⚠️ 跑它要 **`--alias:@=./src`**（它 import 了 `@/ui/useForceFocus` 的 `说时长`） |
| `tests/instant-render.test.ts` | `02` `06` | **3 条**：测 `editor/instant-render.ts::块标记`。标题块必须返回 `null`；引用、列表和代码块仍回显标记；任务项不叠短横。旧的 `H1`…`H6` 徽标用例已于 2026-10-25 删除 |
| `tests/inline-marks.test.ts` | `02` `06` | **37 条**（2026-09-27）：测 `editor/inline-marks.ts` 的 `切文本`（源码切段）/ `行内标记转换器`（哪些片段该变节点）/ 四颗规格的往返。⚠️ schema 是**手搓的最小版**，不是编辑器真正用的 commonmark 预设——所以"与真 preset 混排"这一条盖不住。⚠️ 里面记了**三处**踩过的工装坑（第三处 2026-09-27 夜）：`unified().parse()` **不跑转换器**（要 `runSync`）；`ParserState.addNode` 的第一参必须是 PM 的 NodeType（传字符串当场 `TypeError`，而它把异常 `console.error` 吞掉，症状是那颗节点**静默消失**）；⚠️ 第三处是**假绿**——那条链从来没 `.use(remarkGfm)`，而产品链有（`create.ts` 的 `.use(gfm)`），于是"`~下~` 不许被改写成 `~~下~~`"那三条断言测的根本不是产品那条路，一直绿（BUG-48，详见 `docs/06` §6.3 末条 📌） |
| `tests/html-block.test.ts` | `02` `06` | **18 条**（2026-09-27）：测 `editor/html-block.ts`——NodeView 注册键 / `是注释` / `块HTML转换`（含 Milkdown 的 `paragraph(html)` 包装） / 真 `unified()` ＋ 真 `ParserState`/`SerializerState` 的往返。 |
| `tests/html-block-view.test.ts` | `02` `06` | **12 条**（2026-10-25）：HTML 标签 / 属性白名单，`href` / `src` 地址分流，整块编辑入口、结束编辑勾号、焦点离开自动退出、HTML 链接优先打开，以及远程图片 data URL 缓存接线。⚠️ 真实 DOMPurify DOM 结果由应用窗口验收。 |
| `tests/table-align.test.ts` | `02` `06` | **3 条**（2026-10-25）：表格对齐只更新当前列，同时覆盖表头与数据格；已是目标值时返回空；表格直属段落继承单元格对齐。 |
| `tests/mode-scroll.test.ts` | `05` `06` | **6 条**（2026-10-25，2026-11-28 expanded）：模式切换前记录旧实例滚动比例，新实例优先恢复这个值，并在接手后消费一次；高频滚动记账从事件目标直接读比例并按动画帧合并；typewriter mode reserves half a viewport for both edges and defers centering until native scrolling has settled. |
| `tests/deferred-snapshot.test.ts` | `02` `05` `06` | **9 条判定**（2026-10-25）：连续输入只保留一个定时器并读取最新全文；实例失效时不交付；`cancel()` 清掉待执行任务；`flush()` 立即读取当前状态；源码事务使用轻量活动回调，`EditorPane` 接上该回调、卸载取消、到期从当前实例取全文。 |
| `tests/count-text.test.ts` | `02` `06` `07A` | **9 条**（2026-10-25）：空文、ASCII、撇号/连字符、CJK 混排、emoji 码点、空行；200 份混合文本与旧算法逐字段差分；百万字符样例。用于防止大文件统计重新退化为逐字符分配与动态正则 |
| `tests/doc-theme-mode.test.ts` | `02` `04` `10` | **4 条**（2026-10-25）：深色界面不隐式替换浅色文档主题；显式深色槽按明暗生效；直接选择 `*-dark` 时保持所选 id；Adwaita 深色补丁覆盖表头、隔行底色与行内代码底。 |
| `tests/github-markdown.test.ts` | `04` `06` | **GitHub Markdown 兼容面**：GFM 核心节点、嵌套徽章往返、远程图片 CSP、五种 Alert 与公式/Mermaid/HTML 接线对账 |
| `tests/smart-punctuation.test.ts` | `02` `06` | **43 条**（2026-09-27 建，2026-10-23 补引号配对）：纯函数与 Rust 默认值对账 / `扫标点` 边界与位置换算 / 引号配对事务（开引号成对、闭符跳越、选区包裹、撒号、直引号）/ 装配条数。⚠️ 横线主路径与真窗口按键链仍需开窗；引号主路径已有 `EditorState` 事务判据，但没有真 DOM 输入事件。 |
| `tests/table-input.test.ts` | `02` `06` | **39 条**（2026-09-27 深夜，BUG-51）：六组——拆单元格（两侧边框不算格子 / 末尾那个空格子要留着 / 偏移指回原行）／ 判分隔行（含「`---` 自己不是分隔行」那道闸）／ 判两行（列数对不上就是不成表）／ **NBSP 回归**（真窗口里手打的表格行空格全是 U+00A0：格子拆得出、分隔行认得出、表头文字里不许留 NBSP）／ 那道「匹配盖住整段」的闸（**BUG-51 的真凶**：ASCII 盖得住、NBSP 那颗也算盖住、段落长过窗口时照样挡住）／ 输入规则那条正则。⚠️ 它**证明不了**真窗口里敲下去会不会建表——那半截在 `docs/06` §5.36（这一条就是「单测全绿、真窗口不动」的典型） |
| `tests/auto-correct.test.ts` | `02` `06` | **21 条**（2026-09-27；2026-11-01 加一条）：遍历整张表、`改词` 的大小写三档、入表判据、词尾正则。📌 词尾空白现在覆盖普通空格 / Tab / NBSP，并另测“捕获到的空白必须原样写回”，对应 BUG-80 的两个实现错误。主路径与一次撤销由 `npm run test:e2e` 在真实 DOM 中验证。 |
| `tests/woff2-fonts.test.ts` | `02` `06` | **3 条**：普通 WOFF2/WOFF/TTF 回退收敛、Data URI 中 base64 分号不截断 `src`、没有 WOFF2 时保持原样交给构建闸门报错。 |
| `tests/footnote.test.ts` | `02` `06` | **30 条**（2026-09-27）：四组——编号分配（最小未用／补洞／非数字标签只占位）／ 源文与文档树两路扫标签 ／ **逐字节往返**（真 `unified()` ＋ 真 `ParserState`/`SerializerState` ＋ 真 schema，含「定义排在引用前面」与「空定义多一个尾随空格」）／ `脚注事务`（引用插在光标处、定义落在文末、定义里是空段落、光标在定义里、连插两条的**嵌套**是如实的）／ 两个 `null` 出口。⚠️ 那两颗节点的形状是**照抄** `preset-gfm`（`group`/`inline`/`atom`/`content`/`defining`/`attrs`）——不照抄的话「能不能插」验不出真结果。⚠️ `doc` 的 `toMarkdown` **不许自己 `closeNode()`**（同 `html-block.test.ts` 记的那个坑）。⚠️ **没验的**：真编辑器的 schema、`toDOM`（要 DOM）、跳转（压根没做）、源码模式那条纯文本路径 |
| `tests/emoji.test.ts` | `02` `06` | **32 条**（2026-09-27）：七组——表的账（无重名 / 全小写合规 / **每一条查得回自己** / 11 个分类都有条目 / 规模在 200–800 之间 / 别名同分类）、`查短代码`、`找Emoji`（**只做前缀** / 有上限 / 大小写 / `eyes` 找不到 `heart_eyes`）、带冒号、`认前缀`（8 条边界，含"刚打出 `:` 认不出"这条**现状**）、`采用候选`（`hi :sm` → `hi 😄` / 越界给 `null`）、装配（该挂时 1 条 / 关掉时 0 条）。⚠️ **那一组"拿 `输入规则正则` 核表里每一条"是有意的**：同一条常量两边用，才防得住"面板选得到、敲不出来"的死行。⚠️ **"敲 `:smile: ` 当场变 😄"这条主路径没验**（要真 `Editor.make()` ＋ 真 DOM，本仓没有 jsdom）；⚠️ **面板在真窗口里长什么样、点得到点不到也没验**——两者列进开窗目检 |

| `tests/toc.test.ts` | `02` `06` | **22 条**（2026-09-27）：四组——**锚点**（6 条：大小写 / 标点 / 空标题落 `section` / 重名加 `-1` / 中文与标点）／**生成目录**（7 条：层级、多级缩进、空大纲给 `null`）／**找与替换**（3 条：标记成对才认、只有一半按"没有"处理、替换只动中段）／**目录事务**（6 条：无标记时插在光标那一层之后、已有标记原地更新、内容一模一样时**不派事务**、标记顺序反了给 `null`）。⚠️ 手搓最小 schema（形状逐条照抄 `preset-commonmark/lib/index.js`）＋ 真 `unified()` ＋ 真 `remarkStringify`。⚠️⚠️ 工装坑有两个，都写进了注释：① `remark-stringify` 默认吐 `*`，测试那份**必须加 `{ bullet: "-" }`** 才与生产（`create.ts` 里的 `bullet: "-" as const`）对齐，否则断言的是"存盘会变样"的假象；② 读列表项文字要 `firstChild?.textContent` 而**不是** `textContent`——`list_item` 的 content 是 `paragraph block*`，直接读会把嵌套子列表的文字一起吸进来。⚠️ **没验的**：真编辑器的 schema（要 `Editor.make()` ＋ 真 DOM，本仓没有 jsdom）、`editor/export.ts` 里"摘标记 ＋ 补 `id`"那两段——列进开窗目检 |
| `tests/keymap.test.ts` | `02` `06` | **54 条**（2026-09-27，与设置里「快捷键」那一页同批落地）：**三组**——一、写回设置的文本（`accelToText` 出来的串**必须能被 `parseAccel` 读回同一个键位**：⚠️ **这条是承重的**，它俩但凡有一边不闭合，用户改完重启那条快捷键就**静默失效**——不报错、界面上还写着新键位；顺序写死成 `Ctrl+Shift+Alt+K` 是因为 `formatAccel`（显示用）在 mac 上出 `⌥⇧⌘`，而存盘那串必须**哪台机器都读得回来**）/ 二、三种"不该绑"（光按修饰键 / 写不回去的键名（含**空格**与 `+`——`parseAccel` 会 `trim` 每一段，`"Ctrl+ "` 读回来只剩 `Ctrl`，是个残废）/ 不带修饰的单字符；⚠️ 判据**不能**写成"必须带修饰键"，全仓默认键位里就有 `F8` / `F9` / `F11` 三条）/ 三、`应用键位覆盖` 怎么叠到菜单上（没改过时**原样返回入参**保住引用（`App.tsx` 靠它喂原生菜单栏）/ 空串 ＝ 把 `accel` **整个摘掉**（不是设成空串：菜单上那颗 `formatAccel("")` 会画出一个空格子）/ 认不出的 id 静默丢弃 / 子菜单里的项也改得到 / 展开时 `submenu` 字段不能丢）。⚠️ **它证明不了**真按一下键会怎么样（录制那半截是 `ShortcutsPane` 里的 `window.addEventListener("keydown")`，要真 DOM ＋ 真键盘事件）、也证明不了界面画得对不对、更不碰 `settings.toml`（那一侧是 `settings/keys.rs` 的五条 Rust 用例）。⚠️ 跑它要 `--alias:@=./src` |
| `tests/command-palette.test.ts` | `02` `06` | **4 条**（2026-11-22）：菜单展开与去重、主题动态项、搜索评分、禁用项键盘跳过，以及快捷键、处理器、浮层、中文文案的静态接线。 |
| `tests/review-inline.test.ts` | `02` `06` | **6 条**（2026-11-22）：英文插入、CJK 替换、代理对字符边界、相同文本、超大批量回退，以及 ProseMirror 内联装饰接线。 |
| `tests/doc-typography.test.ts` | `02` `06` | **11 条**：测 `styles/doc-typography.ts`——文档主题那四个可调项（行距 / 段距 / 字体 / 字号）到四个 CSS 变量的映射，含"**只有打开的项才写**"那条（关着的一项写成"等于默认值"会顶掉主题那套）。⚠️ **它长期不在任何名册里**：`tests/` 目录下有它、`docs/06` §6.3 那个 `for` 循环里没有、那张条数表里也没有——**从来就没被跑过也没被数过**，而 ⑤ 那个闸**不扫根目录的 `tests/`**，所以一点提示都没有（2026-09-27 才补进名册；`chart-ticks` / `instant-render` 是同一种漏，这是第三份） |
| `tests/fake-dom.ts` | `02` `06` | 只够跑逻辑的**假 DOM**（2026-09-26）：够 NodeView 那层建面板、挂事件、量 `textContent` 与焦点，**不实现布局与 CSS**。⚠️ 别拿它当"DOM 测过了"：它答不了"KaTeX 排出来对不对""半透明看起来对不对"（那两件只能开窗看） |
| `tests/accent.test.ts` | `02` `06` | **18 条**（2026-09-26 建 14 条，2026-09-27 加到 18）：测 `styles/accent.ts`。四组——`parseAccent` 认哪几种写法 / **`accentFg` 必须重现 `color.css` 那 15 对**（**这一组直接 `readFileSync` 读那份 CSS，不在这里抄表**；还钉着"白字那侧最高 0.238、深字那侧最低 0.258"这两个数，因为 0.25 那条线就是从它们中间取的） / 几个必须记牢的点（黄配深字、浅色模式那几个蓝配白字） / `accentVars` 的两个变量与 `null`。⚠️ **它盖不住"`applyTheme` 有没有真写进 `<html>`、面板有没有接上"**——那两条的判据只有**开窗看颜色**（`docs/06` §5.27，2026-09-26 已开窗验过） |
| `tests/table-pipe.test.ts` | `02` `06` | **39 条**（2026-09-27 建；**2026-10-04 改判据重写**）：测 `editor/table-pipe.ts`——`段落会跨行` 的判据 ＋ `不转义行首竖线` 包装那层 ＋ **逐字节往返**（真 `unified()` ＋ 真 `ParserState`/`SerializerState`，带一条「不挂这一层就复现出病」的对照）＋ **真表格那一路**（只用 remark，判据是「解析结构不变」：表格没散架、格子里的 `|` 没被放回来）。⚠️ 写它踩过四个坑（**不传 `原文` 是假绿**、schema 少了 `hardBreak` 在解析那步就抛、`inline: true` 不能漏、引号陷阱），全在它文件头；⚠️ 它**证明不了**的也写在那儿（建整条 `Editor` 那条路没验、「表格出不来」那后半截复现不出来） |
| `tests/sidebar-resize.test.ts` | `02` `06` | **12 条**（2026-09-30，新文件）：测 `ui/SidebarResizer.tsx`——第一组**读源码对账**（`theme/base.css` 的 `--sidebar-width`、TS 的 `侧栏宽默认`、`appearance.rs` 的 `Default` **三处必须同值**，外加"`Appearance` 上有 `#[serde(default)]`"与"默认值落在区间**里面**"），第二组 `夹侧栏宽`（区间内原样／两个边界算合法／太窄夹到最小／太宽夹到最大／小数取整／**`NaN` 退回默认**／夹两次幂等），第三组只钉"那个组件确实导出了"。⚠️ **它证明不了**拖动本身（指针捕获、实时写变量、松手落盘、`col-resize` 光标）——那要真 React ＋ 真指针事件，本仓没有 jsdom；跑法与目检清单在 `docs/06` §5.40。⚠️ `180/480` 这两个边界是**判断**，不是量出来的 |
| `tests/status-metric.test.ts` | `02` `06` | **10 条**（2026-09-30，新文件）：测**「状态栏显示哪一个统计量」那条轴**——这条轴上的值有**四个名字**分居四个文件、两种语言，彼此**没有任何编译期或运行期的联系**。三组：① Rust 枚举 ↔ TS 字面量（`Character` 少个 `s` 那种拼错**整份设置读不进来**、`rename_all` 少了落盘成大驼峰前端认不出、结构体级 `#[serde(default)]` 少了老设置文件读崩、字段名前后端逐字相同）；② Rust 的 `#[default]` ↔ `ui/useStatusBar.ts` 的 `?? "words"`（不一致的症状是"启动那一瞬间先显示另一个数、随后自己跳一下"，不报错、只在慢机器上看得见）；③ `StatusBar.tsx` 的 `菜单次序` 覆盖全部四项、不重复、**四个 i18n 键在代码里以字面量出现**、那一格与菜单共用 `四个[metric]`。⚠️ **第三组那条字面量检查拦的是一种已经发生过的坏法**：把四个键收进一张表再用 `t(表[m], 数)`，`tools/i18n-check.sh`（扫字面量）就再也看不见它们，中文表里那四行被判成废键、整个闸门 FAIL——实测踩过一次。⚠️ **它证明不了**：悬停那两颗真的会出现（CSS `:hover`，要真指针）、点一下菜单真的改了显示（要真 React）、菜单长得跟图4 一样（宽度/间距/往上弹都在 CSS 里）。⚠️ 读的是 `ui/useStatusBar.ts` 而**不是** `App.tsx`——那一格 2026-09-30 晚从 App 搬走了，再搬家时这份测试要跟着改（它报红不是误报） |
| `tests/status-metric.test.ts` | `02` `06` | **2026-11-01 增至 11 条**：追加选区词数主格、App→useStatusBar→StatusBar 的实时选区接线，以及空光标时回退全文统计。 |
| `tests/heading-on-enter.test.ts` | `02` `06` | **25 条**：includes a regression for `#ffffff` and `#161616` inside table cells. |
| `tests/heading-toggle.test.ts` | `02` `06` | **5 条**（2026-10-17 新文件）：测 `command-table.ts::同层标题` 的开关判据——H1 上点 H1、H2 上点 H2 为真；H2 点 H1、正文点 H1 为假；层数越界不会和正常层误配。真命令派发在 `跑命令`：真走 `turnIntoTextCommand`，假走 `wrapInHeadingCommand`。开窗已按 H1 按钮两次验证：先退回正文、再恢复 H1。 |
| `tests/font-bundle.test.ts` | `02` `06` | **7 条**：完整 WQY Bitmap Song EBDT TTF 源文件与约 653KB WOFF2 运行时容器同时存在；两者分别有登记哈希，WOFF2 带 `wOF2` 签名；`cde.css` 用同一字体覆盖中文与西文、界面统一 Regular；打印框禁掉原生圆角 select / number spinner；许可、说明与安装包隔离齐全。 |
| `tests/cde-menu-fidelity.test.ts` | `02` `06` | **11 条**：钉住 CDE 菜单的 Motif 整数几何（0px pulldown margin、1px 边、20px 行、15px accelerator pad、无空图标槽）、状态栏向上弹、F10/方向键导航、跨栏悬停、指针离开解除 armed、子菜单 Esc 单层取消、关于窗 16px 点阵网格、代码块按钮切换，以及启动揭幕不等待 `document.fonts.ready`、设置先应用而其余 IPC 并行。 |
| `tests/settings-export.test.ts` | `02` `04` `06` | **9 条**：设置包是带清单的标准 ZIP；程序项和每个插件的设置、数据与安装包分别可选；含令牌项默认不选；目录遍历跳过符号链接和依赖缓存；命令已注册且默认后缀是 `.nota-backup`；导入先打开文件选择器，再自动检查所选包。 |
| `tests/settings-persistence.test.ts` | `03` `06` `14` | **4 checks**: atomic settings replacement, backend patch merging, prevention of stale full snapshots across windows, and onboarding-only completion. |
| `tests/lang-guess.test.ts` | `02` `06` | **31 条**（2026-09-28）：测 `editor/lang-guess.ts`——`按文件名线索` ／ `按内容猜语言`（`#!/bin/bash` / `package main` / `fn main()`）／ `按扩展名推语言`（110 个 id）／粘贴那道闸 `像代码`。⚠️ 第八组拿 `refractor.listLanguages()` 核表里**每一个 id 真的存在**——写错一个**不报错**，只是"这个语言永远认不出来"。⚠️ `像代码` 那几条否决（中文正文 / 少于两行 / 打分不够）错了的症状是「用户粘一段散文进来变成了代码块」，所以它们是这份测试里最该看住的一批 |
| `tests/paste-clean.test.ts` | `02` `06` | **25 条**（2026-09-28）：测 `editor/paste-clean.ts` 的洗标签三件事（整块删 / 丢壳 / 样式换语义标签）＋ **语言线索那两张表**（扩展名族查 `lang-guess.ts` 的 `扩展名表`、语言长名族查本文件的 `语言名表`——只查前者时 `lang-python` 与 `data-language="rust"` **一个都落空**，症状只是"粘进来的代码块没有语言"）＋ 栈上"开标签输出过没有"那笔账（漏了会让闭合标签漏出来：`<span>甲</span>` 洗成 `甲</span>`）。⚠️ **没用 `DOMParser`**（没有 jsdom 就不是纯函数、测不了），代价是畸形 HTML 处理不了，如实写在文件头 |
| `tests/url-link.test.ts` | `02` `06` | **42 条**：测裸 URL、邮箱 / `mailto:`、显式 Markdown 链接判据、危险协议、尾标点与边界；验证手工输入、跨过自动预插闭括号、文档变化兜底三条提交路径，并钉住光标仍在自动 `)` 之前时不得提前转换。真实 DOM 输入、粘贴、显式链接续写与关闭状态由浏览器 E2E 覆盖。 |
| `tests/keyboard-experience.test.ts` | `02` `06` | **15 条**：真 ProseMirror state 验证链接内部/两端、链接外、非空选区与图片 NodeSelection/相邻空光标；验证预览态、显式激活态、源码输入框与隐藏原链接、图片节点装饰类名、`[标签](地址)` 顺序与源码回写；另查设置、插件、点击分支与 CSS 接线。 |
| `tests/auto-pair.test.ts` | `02` `06` | **13 条**：空选区补对、原生闭符不误吞、单词前不自动包、选区包裹、弯引号、英文撒号、URL/行内代码排除；另含 IME 提交括号、多字符提交、闭符越过、文字前不包、选择区包裹。真实键盘、序列化和 composition 事件另由 E2E 覆盖。 |
| `tests/file-kind.test.ts` | `02` `06` | **14 条**（2026-09-28）：测 `editor/file-kind.ts`。⚠️ **第一组是承重的**：后缀表在 TS 与 Rust 两边各有一份（`commands/workspace.rs::is_markdown`），写错一个字母**两边的编译器都不吭声**，症状是"同一份 `.txt` 从菜单打开是一回事、拖进来是另一回事"——所以那一组**去读 Rust 源码**逐个对，并先钉住"读出来的条数够"（正则写坏时读成空数组，空数组与空数组也是"相等"，会静静地过）。⚠️ 还有一条**源码级断言**：`ui/useFileDrop.ts` 与 `ui/useDocuments.ts` 必须**引**这张表、不许再抄一遍（收表之前它们**已经不一致了**）。⚠️ 边缘那两条（`.bashrc`、没有后缀）是这一格最容易写错的地方 |
| `tests/front-matter.test.ts` | `02` `06` | **32 条、五组**（2026-10-04 新建，`docs/07` 第 64 项「front matter 可编辑」）：测 `editor/front-matter.ts`——① 那个**保守**的三段判据（首行 `---` ＋ 有一个闭栏 `---`/`...` ＋ 正文像映射，`像映射` 把纯文字块挡在外面）；② **逐字节往返**（`拆前置块` ∘ `拼回前置块` 是恒等，CRLF / `...` 闭栏 / 空行都算）；③ 改内文的三种形状；④ `换前置块` / **删除**（`null` 那一支）；⑤ `前置块行数`。⭐ **它当场抓到一个老 off-by-one**：文件正好停在闭栏那一行时切片末尾**没有**换行，`split` 会多数一行（症状是大纲多扫一行 `---`，不是标题所以从来没露出来）——修法与理由写在那个函数上。⚠️ 它**不用** `--alias:@=./src`、也不要 loader（只 import 一个纯模块） |
| `tests/focus-dim.test.ts` | `02` `06` | **15 条、四组**（2026-10-04 新建，`docs/07` 第 45 项）：测**「专注模式压多暗」那条轴**——这条轴上的值有**五个名字**分居五个文件、三种语言，彼此**没有任何编译期或运行期的联系**（Rust 枚举 / `rename_all` 落盘的词 / TS 联合类型 / 设置页三颗单选的排列 / CSS 那三个数）。四组：① Rust（三个变体、`#[default]` 在 `Standard` 上、`rename_all`、`Appearance` 那一格默认值、**`focus.rs` 里不许出现它**——两件同名不同物的事）；② 前端（类型三个词、`useFocusDim` 的 `默认档` 与 Rust 默认**同名**、`data-focus-dim` 的写与摘）；③ 设置页三颗单选的**值 ＋ 顺序**（`options` 里的字面量没有类型约束，拼错一个是静默的）；④ CSS（`:root` 那一档 ＋ 两条 `html[data-focus-dim=…]`，三个数**由大到小**＝由浅到深，`var(--focus-dim)` 全文件**恰好两处**、写死的 `opacity: 0.x` 一处都不该剩）。⚠️ **第四组第一版按"从哪儿到哪儿"切片，切错了**：`.nota-focus-on` 这个名字先出现在第二条选择器的 `:not(…)` 里，切出来只有一条、测试自己误报——改成全文件数数，这条教训写在测试文件里。⚠️ **它证明不了**：压暗那一帧长什么样（目检的事）、`data-focus-dim` 真落到 `<html>` 上了没（那要挂 React）、三颗单选真点得动（要 DOM） |
| `tests/window-title.test.ts` | `02` `06` | **8 条、三组**（2026-10-04 新建，第 51 项那条轴 ＋ 第 45 项那个开关）：测 `ui/useWindowTitle.ts` 的 `窗口标题`——① 带文件名（`我的笔记 — Nota`；脏时 `我的笔记 • — Nota`，**两个分隔符之间的空格数逐字钉住**；空串走"没有文档"那一支）；② `show_filename_in_titlebar = false`（恒为 `Nota`，**两种开关值在"没文档"时给同一个答案**——防的是拼出半截 ` — Nota`）；③ `应用名` 与 `src-tauri/tauri.conf.json` 的 `"title"` **逐字相同**（那是建窗时交给窗口系统的拷贝，不一致就是一个看得见的闪）。⚠️ **之所以只测这个纯函数**：`setTitle` 的结果是**窗口管理器画出来的字**，无头流程里截图上读不到。⚠️ **它证明不了**：`setTitle` 真发出去了没（这里一行 IPC 都没有）、脏标志与标签栏那颗点是不是同步的（要挂组件） |
| `tests/tree-options.test.ts` | `02` `06` | **9 条**（2026-09-28）：测 `ui/tree-options.ts`。⚠️ 第二组是 `口径键` 的**存在理由**：`读口径` 每次返回新对象，拿它当 `useEffect` 依赖等于"每次渲染都重取一遍已经展开的目录"。⚠️ 第三组**读 Rust 源码**把 `TreeSort` / `FileFilter` 三档两档的名字（`kebab-case` 有没有写、变体名、默认变体）与 `缺省口径` 逐个对——`rename_all` 少一行，线上取值会变成 `"Modified"`，而失败的那一格是 `Option<TreeSort>`，**整条 `tree` 命令报错**、症状是"整个文件树打不开"，跟"排序"这个动作看不出关系 |
| `src/editor/link-edit.ts` | `05` `02` `04` `10` | **链接**这一族（2026-10-07 新建，第 96 ＋ 102 项）：`装链接`（`linkSet`，把"名称 ＋ 地址"写进文档）与 `摘链接`（`linkRemove`，**只摘标记、文字一个字节不动**）。**三层**：纯字符串（`链接落点` / `源文链接区间` / `源文链接` / `摘源文链接`）→ PM 文档 ＋ 位置（`链接区间` / `建链接事务` / `摘链接事务`）→ 一个 `Editor`。⚠️ **它为什么非得存在**：上游那条 `toggleLinkCommand` 拆开是 `toggleMark(link, {href})`——**一个字符都不插**，空光标时只设 `storedMarks`，所以"光标停在空处点插入链接，屏幕上什么都不会出现"；这一份补的正是"把文字一起写进去"（第 102 项要的就是它）。⚠️⚠️ **地址那道闸**：地址为空、或者过了 `url-link.ts::危险协议`（`javascript:` 那一族），**不写链接、落纯文字**——用户填的字一个都不丢，一条能执行的链接一个都不许进文档；口径与自动识别那一路**同一个答案**。⚠️ 名称为空时**用地址顶上**（空名字的链接点不着也看不见）。⚠️ **连续的同地址兄弟节点要合成一条**；**代码块给 `null`**；建链接事务只摘 link 存储标记，不清空加粗等其他格式。⚠️ 源码模式那一侧调的是**同一组纯函数**（`source-commands.ts` 那两个 `case`）。用例 **35 条**在 `tests/link-edit.test.ts`；开窗那半在 `docs/06` §5.59 |
| `src/ui/LinkDialog.tsx` | `04` `02` | **「链接」那个框**（2026-10-07 新建，第 96 ＋ 102 项）：两个字段「链接显示名称」＋「链接内容」。⚠️ **它不是 `PromptDialog`**：那个框的主字段是**第一个**（清空 = 取消），而链接的主字段是**第二个**（地址空着这条链接就没有意义，而名字空着是正常的——会用地址顶上），判据正好是反的；而且它还多一颗**「去掉链接」**（只在"本来就在一条链接上"时画），那是**第三条路**（不写新的、也不取消），`PromptDialog` 的返回值放不下。⚠️ 规矩与另外三个自绘框逐字一致（遮罩 `mousedown` ＝ 取消、`Esc` ＝ 取消、第一个框自动聚焦并**全选**、主字段清空 ＝ 取消）。⚠️ **它自己不碰编辑器**：只把"名称 ＋ 地址"或"去掉"交回去，怎么写全在 `editor/link-edit.ts` |
| `src/ui/useLinkClick.ts` | `04` `02` `05` | **正文里点一下链接那件事**（2026-10-07 新建，第 96 项）：默认普通链接单击 → 链接框；「键盘体验优化」开启时只阻止 `<a>` 导航并让编辑器保留光标，源码节点由 `link-source-reveal.ts` 在原位展开。`Ctrl`/`⌘`＋单击 → 系统浏览器；裸 HTML 块里的链接优先直接打开。⚠️ 只读靠 `contenteditable` 认；`preventDefault` 不能省；读的是 `getAttribute("href")` 而不是解析后的 `锚.href`。 |

### 2.3 插件与工程

| 源 | 必须同批更新 | 为什么 |
|---|---|---|
| ⚠️ `plugins/*`（**2026-10-09 起在插件仓库**） | —— | 插件源码与它的工装搬去了独立仓库 `Nota-plugins`（与主仓库同级、独立 git；那边自己的闸是 `tools/check.sh`，**按目录扫**所以不会漏登记）。⇒ 这三行原本的映射（清单/入口/文案表 ↔ `11`/`13`）**从本表删掉**：文件不在本仓库，`tools/doc-sync-check.sh` 的 ② 会静默跳过它们。⚠️ 插件改动与 `docs/11`–`13` 的同步从那天起**靠人**（那三份讲的是宿主给插件的 API，插件实现改动很少推翻它们） |
| `src-tauri/Cargo.toml` / `package.json` | `06` `THIRD-PARTY.md` | 依赖与版本。⚠️ 加/删依赖就要同步第三方清单（它记了每个直接依赖的**许可证**） |
| `src-tauri/tauri.conf.json` | `01` `06` | ⚠️ CSP 只在这儿写，见 `AGENTS.md` §4b。📌 `bundle.resources` 把字体版权与修改说明复制到安装包 `licenses/`；字体本体由前端 dist 打包。 |
| `vite.config.ts` / `tsconfig.json` | `06` | ⚠️ `@/` 别名两处必须一致；Vite 使用相对基址、独立 HTML 入口并关闭 modulepreload 包装，兼容 Windows WebView2 的自定义协议 |
| `windows/index.html` | `06` | |
| `.github/workflows/release.yml` | `06` | 六格打包矩阵。⚠️ 平台/架构/`--bundles` 为什么是这么分的，`06` §2.4 有一整节，两边要一起改 |
| `tools/*` | `06` `09`（工具自己改规则时） | |
| `e2e/main.ts` / `e2e/index.html` | `02` `06` | 浏览器 E2E 页面：加载真实编辑器、CSS 与 NodeView，执行光标、公式、链接识别、括号配对、智能标点、自动更正、Emoji 与脚注场景。⚠️ 它是 Chromium 页面级验证，不替代 WebKitGTK / fcitx5 / 原生对话框的人工验收。 |
| `e2e/run.mjs` / `e2e/vite.config.ts` / `e2e/tsconfig.json` | `06` | E2E 构建、类型检查、静态服务、Chrome/CDP 调度与退出清理；新增或改名场景要同步 §5.74 的运行方式与场景表。 |

### 2.4 任何改动都可能连带的两份

| 文档 | 什么时候必须动 |
|---|---|
| `docs/07-feature-status.md` | 某项功能从空壳变成能用（或反过来）、修掉一个 BUG、backlog 顺序变了 |
| `docs/10-feature-matrix.md` | `docs/10` 矩阵里任何一格的状态变了。⚠️ **改状态就同时改 §1 的计数** |

> ⚠️ 这两份是**最容易漏**的——它们不在"改了哪个文件"的映射里，
> 因为它们记的是**行为**而不是**代码位置**。改完代码要问一句：
> "用户现在能多做什么？" 能答出来的话，`07` 和 `10` 就要动。

---

## 3. `tools/doc-sync-check.sh` 查什么

脚本是**启发式**的，抓的是"**结构性**的漂移"，抓不到语义写错。
它要在有问题时报警，但误报不能多到让人想把它关掉——所以只报它真的确定的事。

| 检查 | 判据 | 失败时 |
|---|---|---|
| **① 行数上限** | `.rs` / `.ts` / `.tsx` / `.lua` / `.css` / `.sh`：**≥ 1000 行报错**；⚠️ **2026-09-29 起 WARN 线从 900 收到 800**——用户当天的新口径：「不要每个代码文件都 1000 行、998 行这样，要宽松一些，比如 300、500、800 这样，根据功能拆分」（`docs/07` 第 89 项） | ≥800 警告、≥1000 报错；**按功能拆，不对半砍** |
| **② 文档新鲜度** | 本地按 mtime 提示；`--ci` + `DOC_SYNC_BASE` 时按 `git diff BASE...HEAD`：PAIRS 里的源改了，就必须有映射文档同批修改 | 本地 WARN；CI 对确定性漂移 FAIL |
| **③ 文档引用存在性** | 代码与 `AGENTS.md` 里 `docs/NN-*.md` 的引用，文件必须存在 | 报错，指出谁引用了不存在的文档 |
| **④ backlog 编号存在性** | 代码里 `docs/07` 第 N 项的引用，编号必须在 `07` §3 表里存在 | 报错 |
| **⑤ 源文件已被登记** | `src-tauri/src/**/*.rs` 与 `src/**/*.{ts,tsx,css}` 每个文件都要出现在 `AGENTS.md` §2 或本文 §2 里 | 警告，提示加一行 |
| **⑥ 界面无衬线** | `src/styles/*.css`（**不含 `themes/` 那个子目录**）与 `windows/index.html` 的每一行，出现 `serif` 而不带 `sans-` → 失败（**注释行**与**定义 `--font-doc` 的整条声明**豁免）；另有**一条间接判据**：`--font-doc` 只许出现在 `theme/`（2026-09-26 拆四份之前是 `theme.css` 一个文件名）/ `editor.css` / `themes/`（**注释里提到不算**） | 报错，指出文件与行号 |
| **⑦ 界面风格 id 三份一致**（2026-09-26 新增） | 内置界面风格的 id 有**三份抄本**：`ui_styles.rs::BUILTIN_IDS`（权威）、`theme/shape.css` 里的 `[data-ui-style="…"]` 选择器、`AppearancePane.tsx` 的 `STYLE_ORDER`。两两比一遍，**三份必须完全一致**。⚠️ **`auto` 不算**——它是"跟随系统"这个伪 id，由 `resolveStyle()` 落成具体风格，自己**没有**形状段，`shape.css` 里找不到它是**对的**（这条判据第一次跑就报了它，遂加过滤） | 报错，指出是哪个 id 在哪一份里缺了 |
| **⑧ 样式表可解析**（2026-09-26 新增） | `src/styles/**/*.css` 每份都过一遍 PostCSS 的 parse。⚠️ 这一条的**来历值得记住**：`theme.css` 拆四份那天，文件头注释中间夹了一个 `*/`，其后的注释没有起始符——PostCSS **拒收整份文件**，于是应用**整个样式表没了**（画面上是一张 vite 报错叠层），而 **①~⑦ 全绿**：它们数行数、查登记、比 id，**都不解析 CSS**。教训是"**这份文件是不是合法 CSS，只有解析器知道**" | 报错，指出文件与行列；⚠️ 依赖 `node` ＋ `node_modules/postcss`（仓库 devDependency 里本来就有），取不到时**跳过并说明**，不假装查过 |

**② 本地用 mtime；CI 不用 mtime**。⚠️ **旧理由在 2026-09-24 当天过期了**：本仓库**现在
是 git 仓库**（被初始化过、已有提交，`git status` 正常）。原先写的是"当前不是 git 仓库，
`git status` 会失败"——那句话当时是真的，现在不是。
2026-10-17 起有两种模式：本地继续用 mtime 做即时提醒；CI 传
`DOC_SYNC_BASE=<base>` 与 `--ci`，改用 `git diff BASE...HEAD`。CI 里没有
“碰过但没改”的假警报，也不依赖 checkout 的 mtime。CI 模式下，PAIRS 里的源文件
出现在 diff、但映射文档不在 diff，是 **FAIL**，不再只是 WARN。

### ④ 为什么值得单独查

代码里有二十多处注释在写"见 `docs/07` 第 N 项"。**backlog 是有编号的、编号是永久的**，
所以插一项、删一项、重排一次，都会让散落各处的注释指向错误的地方——
而这类错误**不会让任何东西编不过**，只会让人按图索骥找到一段不相干的说明。
脚本查的是"编号存在"，不查"编号指的是不是同一件事"（那只能靠人）。

### ⑥ 为什么值得单独查

用户 2026-09-24 的原话是「**绝对不要**用衬线字体做UI字体」——"绝对"这个词
是 Nota 要求自己加机器判据的门槛：**能查的规矩才有资格叫硬规矩**。

这条查的是**两条路**，因为出问题的是第二条：
- **字面**：某条 `font-family` 里写了 `serif`（或写了宋体/Georgia 这类衬线族名）。
- **间接**：`font-family: var(--font-doc)` 这种引用——一个字面 `serif` 都不含。
  2026-09-24 就是这里漏的：工具栏上代表斜体那个字形引了 `--font-doc`，
  于是界面上的一个字母是**宋体**画的；而那时"界面不许衬线"还没人查。

脚本只认字面与这一条已知的间接引用，**不能当类型系统用**：换个变量名中转
（`--font-x: var(--font-doc)`）它就看不见了。所以 §5 里那条"已知漏网"
才是这套东西的诚实底线。

⚠️ **这条检查自己出过两次误报**，两次都是把正当的东西报成越界，
两次都改的是脚本而不是源码——记在这里，免得下次有人照着"消 WARN"的思路把源码改坏：

| 误报 | 为什么 | 怎么修的 |
|---|---|---|
| `theme.css` 里**定义 `--font-doc` 的那一行**被报成衬线 | 那条声明是**折成两行**的：`--font-doc: "Noto Serif CJK SC", …,` 与 `"Songti SC", serif;`。原先的豁免是"含 `--font-doc` 的行跳过"，可第二行上根本没有这四个字 | 改用 awk 从含 `--font-doc` 那行起、跳过**整条声明**（到以 `;` 收尾那行为止），并把输出拼回 `文件:行号:` 前缀 |
| `bars.css` 里那条 ⛔ 注释被报成"引了 `--font-doc`" | 间接判据是**按文件**报的（`grep -l`），而解释"这里为什么不能引 `--font-doc`"的说明文字里必然写着这个名字 | 间接判据也**跳过注释行**（`:[0-9]+:[ \t]*(/\*|\*)`），改成先 `grep -n` 过滤、再 `cut` 出文件名 |

⚠️ 两次的教训是同一条：**这条检查会读到自己**。以后往 `theme.css` / `bars.css`
里写"解释这条规矩"的注释时，脚本已经会跳过注释与 `--font-doc` 的声明——
但**新写法**（比如把字体栈拆成三行）仍可能再次触发误报。改脚本前先在这里记一笔。

---

## 4. 行数规则（2026-09-29 起：目标 300–800）

口径与 `AGENTS.md` §0.6 一致：**任何 `.rs` / `.ts` / `.tsx` / `.lua` / `.css` / `.sh` 文件不得超过 1000 行**（① 闸的 FAIL 线，未变）。

⚠️ **2026-09-29 用户给了新尺子**（原话：「不要每个代码文件都 1000 行，998 行这样，要宽松一些。比如 300、500、800 这样。根据功能拆分。」）：**目标是每个文件落在 300–800 行**，① 闸的 WARN 线**从 900 收到 800**（`docs/07` 第 89 项）。

- **≥800 就该拆**，不要等到 1000——两级阈值的分工没变，只是上面那道线降了 100 行。
- ⚠️ **FAIL 线暂时留在 1000**：一步收到 800 会让当时那 20 个文件当场全红，「0 FAIL」这条纪律就没了意义。**清完这 20 个之后**再把 FAIL 收到 900。
- **300 那一侧不是硬线**：它说的是「别把一份职责摊得太碎」，没有闸门管它。新拆出来的文件只有几十行也算正常（`ui/AppDialogs.tsx`、`styles/share.css` 都不到 100 行）——**拆的依据是"这里有一条缝"，不是"凑够 300"**。
- 拆分要**沿职责**拆，不要沿行数对半砍。
- `src/styles/app.css` **是例外的一类**：它是纯样式，没有逻辑可拆，
  那 800 多行里绝大部分是选择器。真要动它，按「外壳 / 侧栏 / 编辑区 / 状态栏」分文件
  ——**侧栏那一份、编辑区上方那两条已经这样拆出去了**（`sidebar.css` / `bars.css`，2026-09-24），
  前提是**同时改 `main.tsx` 的 import**（脚本查不到 import 是否断了，
  所以改完要 `npx vite build` 确认）。

**当前最大值**（2026-09-29 `wc -l` 现数，扫描范围与 ① 闸同：`src-tauri/src` / `src` / `plugins` / `tools` 下的 `.rs` `.ts` `.tsx` `.lua` `.css` `.sh`）：
**过 800 的 9 个**（2026-09-29 深夜现数，**从 20 降到 9**）：
`tools/menu-harness/main.tsx` **943** · `plugins/stats/main.lua` 938 · `src/editor/source.ts` 935 ·
`src/App.tsx` 932 · `src/editor/emoji.ts` 924 · `src/editor/create.ts` 910 ·
`src/editor/inline-marks.ts` 901 · `src/editor/math-view.ts` 884 · `src/ui/EditorPane.tsx` 866。
（⚠️ 这一行是 **2026-09-29** 的现数，**已经过期**——最新一批的现数见下面那条 📌 **2026-10-04**。）

📌 **2026-10-04 现数（照 Typora 改公式那一批收工时）**：**过 800 的 10 个**——
`src/App.tsx` **978** · `src/editor/source.ts` **976** · `src/editor/math-view.ts` **958** ·
`tools/menu-harness/main.tsx` **943** · `plugins/stats/main.lua` **938** · `src/editor/emoji.ts` **924** ·
`src/editor/create.ts` **914** · `src/editor/inline-marks.ts` **901** · `src/editor/auto-pair.ts` **973** ·
`src/ui/EditorPane.tsx` **872**。
⚠️ **本批动过的是 `math-view.ts`（884 → 958，＋74）与 `create.ts`（910 → 914）**：那一批给公式源码框加了一层
「命令候选弹窗」（接线那一小段 ＋ 注释），行数上涨**不是新写了一大块逻辑**，而是**这一格本来就在那儿、注释也多**。
⚠️ 它离 **1000 硬线只剩 42 行**——**下一批再往 `math-view.ts` 里加东西就要先拆**（拆法照 §4 那段：候选弹窗那一层已经独立成
`math-suggest.ts`，剩下能搬的是**面板与悬浮预览那两格**）。⚠️ 本批新增的两份（`math-commands.ts` **421** ／ `math-suggest.ts` **379**）
都在 300–800 的目标带里，**没有**新添 WARN。

📌 **2026-10-04 下午（撤回第五格 ＋ BUG-58 那一批）现数**：**过 800 的还是 10 个**——`src/App.tsx` **978** · `src/editor/math-view.ts` **958** · `tools/menu-harness/main.tsx` **943** · `src/editor/source.ts` **938** · `plugins/stats/main.lua` **938** · `src/editor/emoji.ts` **924** · `src/editor/create.ts` **912** · `src/editor/inline-marks.ts` **901** · `src/editor/auto-pair.ts` **889** · `src/ui/EditorPane.tsx` **872**。
⚠️ **本批只动了一个过 800 的文件，而且是往下动**：`src/editor/source.ts` **976 → 938**（拆出去的那份名单，见 §2.2 新增的 `src/editor/key-conflicts.ts` **101 行**）。⚠️ 这正是那条「顶破才发现」的反面：**上一次（BUG-57）涨到 976、离硬线只剩 24 行时记下了那条缝，这一批就照着它搬了**——名单 ＋ 文件头那半篇「为什么」整体搬走，`source.ts` 里只剩一句 `.filter()` 调用。⚠️ 顺带把「漏一条就静默失效」这件事**变成了可以单测的东西**（`tests/key-conflicts.test.ts` 21 条，不需要 CodeMirror 的真按键链）。
⚠️ 目标带（300–800）本批新添的只有 `key-conflicts.ts`（101 行，在带里），**没有新添 WARN**。

📌 **2026-09-30**（下栏照 Typora 重做那一批）**这 9 个一个都没动**，但 `src/App.tsx`
**932 → 965**（那一批把标签栏与状态栏两颗节点**建在 App 里**、经 `接线.底部` 交给
`EditorArea`，同时删掉了原来排在 `.app-body` 外面那两块）：仍在 800–1000 之间，**照旧是待办**。
⚠️ 同批 `src/ui/EditorArea.tsx` 318 ／ `src/ui/StatusBar.tsx` 193 ／ 新文件
`src/ui/SidebarResizer.tsx` 111 —— 都在目标带里。

📌⚠️ **2026-09-30 深夜（BUG-57 那一批）：`src/editor/source.ts` 935 → 976**。
涨的是 `切换行内标记` 那一个函数与它的注释（八族行内标记从"只包不摘"改成**开关**）。
⚠️ **这一批同样没有拆它**，而且**是刻意的**：涨出来的那一块**绝大多数是注释**，
真正的判据（那一份纯字符串的判断）已经**当场分去新文件 `src/editor/source-mark.ts`**
（159 行，见 §2.2）了——这正是"按功能拆"那条尺子的用法（判据另立一份、能单测），
而不是攒到 1000 再动。⚠️ 但**它现在离硬线只剩 24 行**：下一个往它里面加东西的人，
先按这条缝搬——`wrapSelection` / `切换行内标记` / `清除行内标记` / `insertAtCursor`
这一族（源码模式的**文本级编辑动作**，四个都是"给一段文本、换一段文本"，与 CodeMirror
只有 `view.state` 一层关系），整块可以落去 `source-inline.ts`（⚠️ **这条缝是这一批
看过代码之后写的、还没人真拆过**）。本批**先做了一次去重**：`切换行内标记` 的注释原来
把 `source-mark.ts` 文件头那套理由又讲了一遍，删到只剩"这里做什么 ＋ 判据在哪"
（`auto-pair.ts` 那批就是被两份同样的叙事坑过，见上面那一格）。

📌⚠️ **2026-09-30 深夜（BUG-54 二次结清那一批）：多出第 10 个 —— `src/editor/auto-pair.ts`
738 → 889**（⚠️ 涨的绝大部分是**文档**：文件头 §2.3 补写 ＋ `收尾事务` 的 jsdoc）。
**这一批没有拆它**，理由写在 `docs/07` §4 那一行：这一批正落着一个用户报了两回的缺陷，
拆文件会把函数与判据的落点同时挪动，风险与收益不匹配。⚠️ 本批**已经先做了一次去重**
（§2.3 与 jsdoc 讲的是同一件事，从 907 压到 889）。**下一个动它的人，先搬再改**——按功能拆的缝是
**括号配对那一族**（`配对表` / 四条判据 / `Tab` 跳出右半边）与 **`*` 落标记那一族**
（`自配对表` / `要补标记` / `收尾事务` / `尾巴带标记` / `到此为止事务`），
两族之间只共用一个 `现场` 与那个插件落点（⚠️ **这条缝是本批看过代码之后写的、还没人真拆过**）。

📌 **2026-09-30 深夜（侧栏开合动画那一批，第 91 项）**：`src/App.tsx` 965 → **975**、
`src/styles/sidebar.css` 298 → **337**、`src/ui/Sidebar.tsx` 555 → **572**。
⚠️ 三份**都还在目标带里**（最大的是 `App.tsx` **975**），**本批没有拆**——这一批改的是
"那一栏还在不在树上"，判据全靠开窗拍的帧序列（`docs/06` §5.44），midway 挪文件会让
帧与代码对不上；半路挪文件也会让"这一帧到底跑的是哪一版"说不清。涨出来的也**绝大多数是注释**（那条动画为什么只动 `width`、
为什么拖动那一路要停掉），不是新逻辑。⚠️ 但 **`App.tsx` 离 1000 那条硬线只剩 25 行**，
下一个动它的人先看 §2 里 `src/App.tsx` 那一行写着的几条缝。

📌 **2026-10-07 现数（第 89 项那三刀收工时）**：**过 800 的 13 个**——
`src/App.tsx` **999**（⚠️⚠️ **离 1000 那条硬线只剩 1 行**：下一个动它的人**必须先拆再改**，
缝见 §2 里 `src/App.tsx` 那一行）· `src/editor/math-view.ts` **958** · `tools/menu-harness/main.tsx` **949** ·
`src/editor/emoji.ts` **924** · `src/editor/auto-pair.ts` **912** · `src/ui/panel-nodes.ts` **908** ·
`src/editor/inline-marks.ts` **901** · `plugins/stats/main.lua` **899** · `tools/doc-sync-check.sh` **896**
（⚠️ **闸门自己也在名单上**，它没有给自己豁免）· ~~`tools/stats-state-test.lua` **898**~~（⚠️ 2026-10-09 搬去插件仓库，本表不再列）·
`src/bridge/types.ts` **877** · `src/bridge/ipc.ts` **868** · `src/ui/PanelBody.tsx` **849**。
⚠️ 上一版（2026-10-04）记的是 **10 个**，多出来的三份**都不是本批涨的**（`panel-nodes` / `bridge/*` / `App.tsx`
是别的批次推上去的）——这一格**没有闸门**，只能靠人现数。
⚠️ **本批拆掉的是三份源码 ＋ 一份测试**（第 89 项）：`src/editor/create.ts` **1006 → 502** ·
`src/editor/source.ts` **1048 → 637** · `src/ui/EditorPane.tsx` **1171 → 800**（⚠️ 正好压在 WARN 线上，
**不算拆干净**）· `tests/math-view.test.ts` **1024 → 584**（＋ 新立 `tests/math-wiring.test.ts` 416）。
📌 同批做的事：**① 的扫描面补上了 `tests/`**——那份 1024 行的测试此前**从来没被报过**，
扫描面一修它当场就冒出来了（这一条比拆那三刀本身更值得记：**闸门漏掉一整片目录**）。

📌 **2026-10-07 第二批现数（「选择」＋ `Alt+↑/↓` ＋ 整行剪贴那一批收工时）**：**过 800 的还是 13 个**
（名单同上，逐个现数只有两处动了：`tools/doc-sync-check.sh` **896 → 908**——本批往 `PAIRS` 里补了五行；
其余十二份**本批一个都没碰**）。⚠️ **本批新增两份都在目标带里**：`src/editor/select.ts` **337** ／
`src/editor/move-block.ts` **235**（外加两份测试 **324** / **416**），**没有新添 WARN**。
⚠️ **本批碰过的文件里有两个要盯**：`src/ui/commands.ts` **799**——**离 800 那条 WARN 只剩 1 行**
（下一个往 `MENUS` 里加条目的人**先拆再改**：能搬的是那一栏里与「主题」「最近文件」无关的**静态条目段**，
或者把 `编辑` 那一栏单独落去 `ui/menus-edit.ts`）；`src/editor/code-block-cm.ts` **729**（本批 +235，
整行剪贴那一层），也在往线上走。

📌 **2026-09-29 清掉的那 11 个**（同一批，用户点名的「按功能拆分」）：

| 原文件 | 拆前 | 拆成 |
|---|---|---|
| `src/styles/dock.css` | 971 | 栏骨架 ＋ `panel.css` / `panel-data.css` / `plugin-list.css` |
| `src/styles/settings.css` | 962 | 框体版式 ＋ `settings-controls.css` / `settings-widgets.css` |
| `src/styles/editor.css` | 945 | 外壳版式 ＋ `editor-inline.css` / `editor-blocks.css` |
| `src/styles/app.css` | 836 | 骨架 ＋ `menubar.css` / `tabs-status.css` / `home.css` / `toast.css` |
| `src-tauri/src/lua/mod.rs` | 913 | 用例搬去 `lua/tests.rs`（代码不动） |
| `plugins/git/main.lua` | 997 | 差异预览那一整块搬去同目录 `diff.lua`（`require`，插件多文件的第二个用户；见 `docs/12` §5.9） |
| `plugins/ai/main.lua` | 997 | 按「谁只读 / 谁碰网络」拆成三份：`util.lua` 107（公共词汇）＋ `chat.lua` 486（对话＋请求＋改动块）＋ `panel.lua` 328（只读渲染），本文件留 271（插件外壳）。`require` 的第三个用户；见 `docs/12` §5.9 |
| `src-tauri/src/plugin/package.rs` | 875 | 信任库那一段搬去 `plugin/trust.rs` |
| `src-tauri/src/lua/api/ui.rs` | 867 | 用例搬去子模块 `lua/api/ui/tests.rs`（代码不动） |
| `src-tauri/src/pandoc.rs` | 836 | 探测那一半搬去 `pandoc_probe.rs` |
| `src-tauri/src/plugin/mod.rs` | 819 | 那批"给前端看的形状"搬去 `plugin/types.rs` |

⚠️ 两次拆的是**用例**（`lua/mod.rs` / `lua/api/ui.rs`），九次拆的是**职责**（四次 `.css` ＋ `git/main.lua` ＋ `ai/main.lua` ＋ `package.rs` / `pandoc.rs` / `plugin/mod.rs`）。
用例那两次的差别只有一处：`lua/mod.rs` 的搬成**同级文件**，`ui.rs` 的搬成**子模块**
——后者要用到 `normalise_level` 这类私有项，同级就得放宽可见性（理由写在
`lua/api/ui/tests.rs` 文件头）。

⚠️ **比 2026-09-26 那一版长了不少**（那版最大是 `App.tsx` 990、过 900 的只有三条）：这几天里
`plugins/*.lua` 三份、`styles/*.css` 三份、`lua/mod.rs`、`menu-harness/main.tsx` 都跨过了 800。
⚠️ **其中五份本来就在 800–900 之间**（`math-view.ts` / `package.rs` / `ui.rs` / `pandoc.rs` / `plugin/mod.rs`）——
它们**上一版尺子（900）看不见**，换成 800 才第一次被点出来，这正是改尺子的意义。
⚠️ **按用户的新口径，这 20 个是一个待办清单**（`docs/07` 第 89 项），不是"已知且可接受"。
📌 **2026-09-29 那一批清掉 11 个之后，同一句话照旧成立**：剩下那 9 个仍是**待办**，不是收工。
📌 **2026-10-04 深夜（第 14 项那一批）现数的几个数**：`src/editor/source.ts` **994**
（离硬线 6 行，⚠️ **下一个要动的是它**）、`src/App.tsx` **983**、`src/editor/create.ts`
**957**、`src/ui/EditorPane.tsx` **935**、`src/editor/math-view.ts` **958**、
`src/editor/emoji.ts` **924**、`src/editor/inline-marks.ts` **901**、`src/editor/auto-pair.ts`
**889**，以及 ⚠️ **本批新进 WARN 区的 `src/bridge/ipc.ts` 813**（那一格此前写着 432，
早就过期了——`events` 那个对象后来长成十几条、每条都带一段说明，涨的全是注释）。
⚠️ **本批拆出一份、新建一份**：`src-tauri/src/document/title.rs`（**114**，从 `document/mod.rs`
拆出——那份从 **755**（`git show HEAD:` 那一版数的）涨到 **872**、破了 800，拆完回到 **780**）与新文件
`src/editor/caret-snapshot.ts`（**138**）。⚠️ 这一列的老规矩照旧：**数是数出来的**
（`wc -l`），上面这一行当场数的。
📌 **2026-09-26 晚（`docs/07` 第 52 项）又动了三个数**：`App.tsx` 989 → **990**、
`create.ts` 794 → **797**、`source.ts` 854 → **860**；`insert.ts` 163 → **217** 是那条命令本体。
📌 **同一天更晚（宽松标题「光标所在段不套」那一批）**：`lax-heading.ts` 174 → **241**
（长的大头是几段「为什么」，代码只多十来行）、`create.ts` 797 → **801**（那一行挂载改成了带参工厂）。
⚠️ 这一列**第三次**被同一批注记追上了——`wc -l` 是硬事实，别信上一条。
📌 **2026-09-28（图片语法指向视频那一批）**：`create.ts` 996 → **1010**（本批往里加了一条
`.use(视频视图)` 与那条 import，**同一批就把它顶破了 1000 那条硬线**）——于是把
**命令白名单整块拆去新文件 `src/editor/command-table.ts`**（`COMMANDS` 表 ＋
`跑命令(editor, name, payload?)`，186 行，内容一个字节没改），拆完 `create.ts` **885** 行。
⚠️ 这是**同一份文件的第二次**（第一次是 2026-09-26 的 `create-types.ts`，1036 行；
2026-09-27 那次拆的是 `text-handlers.ts`，同样因为 `create.ts` 破了线）——**它是本仓
最容易再撞线的那个文件**，下次再往里加东西先想清楚该往哪儿放。
⚠️ 拆的是它、不是别处，理由写在 `command-table.ts` 文件头：这一段**没有线头**
（谁都不认识它、它也不认识谁，只吃一个 `editor` 与一个 payload）。

📌 **2026-09-27（竖线那一批）**：`create.ts` 988（**加第五层时到过 1011、破了 1000 那条硬线**，于是把那串文本处理器整块拆去新文件 `src/editor/text-handlers.ts`，见 §4）、`source.ts` 998、`plugins/git/main.lua` 999、`plugins/ai/main.lua` 997、`App.tsx` 970——**过 900 的已经是一排**（`emoji.ts` 924 / `inline-marks.ts` 901 / `en-settings.ts` 923 / `dock.css` 971 / `editor.css` 945 / `settings.css` 962 / `lua/mod.rs` 910 / `menu-harness/main.tsx` 945），⚠️ **下一个要动的先看 `source.ts` 与那两个 `.lua`**。

**这一列又过期了一次**——它上面自己写着「刻舟求剑」。
**`ipc.ts` 不在这一列了**——见下面那次拆分。
📌 **2026-09-26 LaTeX 那一批已收工**：`src/editor/math-view.ts` 收在 **747** 行
（那批在校对时它还在 738），`src/editor/create.ts` 因为接了两处线，785 → **794**。
两个数都是那批收笔之后现数的。
📌 **同一天的开窗复核又动了它一次**：`math-view.ts` 747 → **770**（`渲染.addEventListener("mousedown")` 那条 ＋ 解释它为什么非有不可的注释，见 `docs/07` §2 BUG-37），所以上面那行里它的数也跟着挪了位置。`create.ts` 没动，仍是 **794**。
⚠️ 这一列**同一天里已经过期过两次**（上传那批把 `app.css` 从 865 推到 886、
`settings.css` 从 821 推到 842）；它不是数错了，是刻舟求剑。

**2026-09-26 这一次拆的是三条超硬线的**（都是当天新写的东西长出来的，不是老账）：

| 文件 | 拆前 | 拆后 | 怎么拆的 |
|---|---|---|---|
| `src-tauri/src/image.rs` | **1232** | `image.rs` 195 ＋ `image/address.rs` ｜ `image/target.rs` ｜ `image/plan.rs` ＋ `image/tests.rs` 574 | **沿职责**：类型 / 地址算术 / 落点与命名 / 计划与落地 / 用例。对外路径靠 `image.rs` 的 `pub use` 保持不变，**一个调用点都没改** |
| `src/bridge/ipc.ts` | **1035** | `ipc.ts` 411 ＋ `bridge/types.ts` 652 | 本节下面早就写着"天然的缝是类型与调用两半"，照它拆的。`ipc.ts` 末尾 `export * from "./types"`，**调用点一处没改** |
| `src/bridge/types.ts` | **1009** | `types.ts` 967 ＋ `bridge/payloads.ts` 69 | **沿职责**：命令的返回类型 vs 推过来的事件载荷。⚠️ 这一条是**我自己顶破的**——那天给「段首缩进」加两个字段（＋10 行），把一个**原本就只剩 1 行余量**的 999 行文件推过线，① 闸当场 FAIL。⚠️ 教训写在下面那条 ⚠️ 里 |
| `src-tauri/src/devserver.rs` | **1039** | `devserver.rs` 733 ＋ `devserver/probe.rs` 370 | **沿职责**：「问这台机器能不能跑」与「起一场会话」。⚠️ 前一半是纯函数（不留状态），后一半有会话状态、有 `Drop`、有日志环。`probe` / `Probe` / `ProbeState` 用 `pub use` 转发，`crate::devserver::probe(…)` 这条路径没变 |

⚠️ **第三条是"查出来的"不是"想拆"**：这一批给宿主加 `probe{need=}` 那三条用例，
把 946 顶到 1039，`tools/doc-sync-check.sh` 的 ① 当场 FAIL（**它是唯一会拦住这件事的
那道闸**——不跑它，这个文件会一直待在 1000 上面）。⚠️ 沿用上面那条老规矩：
**加文件就加 PAIRS 一行 ＋ `docs/09` §2 一行**，这一次两处都齐（键 `devserver/probe.rs`）。

📌 **2026-09-28 又一次「顶破才发现」**（`src/editor/source.ts`）：那天给「插入表格」的模板套 `t()`
（插出来的表头该跟着界面语言走），它从 1000 行走到 **1001**，① 当场 FAIL。拆的是**查找那一整块职责**
——一份状态（查询 ＋ 命中表 ＋ 当前下标）、三条效果（设/走/清）、一层装饰（只改 class，不进文档），
加上 `查找状态()` 与 `源码选中()` 两个小工具，整块搬去新文件 `src/editor/source-find.ts`（112 行），
`source.ts` 回落到 **919 行**。⚠️ 出口只有 `查找字段` / `查找装饰` / 三条效果 / `查找状态` / `源码选中`
这几个名字，`source.ts` 原样 `import` 回去，**用法一字未改**（`docs/05` 与 `docs/04` 同批更新）。
⚠️ 老规矩照旧：**加文件就加 `PAIRS` 一行 ＋ `docs/09` §2 一行**，这一次两处都齐。
⚠️ 它与上面那几条的教训是同一个：**① 闸是唯一会在 1000 行上拦住你的闸**，在它 FAIL 之前只有
900 行那道 WARN 会提前喊；`source.ts` 是**一边改文案一边长起来的**，所以看到「快到 1000」就该拆。

📌 **2026-10-04（写作统计那两批）一次拆了两份，两份都是"被自己新加的东西顶破的"**：

| 文件 | 拆前 | 拆后 | 怎么拆的 |
|---|---|---|---|
| `plugins/stats/main.lua` | **1061** | `main.lua` 899 ＋ `plugins/stats/share.lua` 262 | **沿职责**：「**这一屏上摆什么**」——按钮表（`TOGGLE` / `SHARE_BUTTONS`）＋ 分享卡那两块字段 ＋ 长期热力图。⚠️ 这是**同一天的第二刀**：上午那次拆出 `cards.lua`（`main.lua` 985），下午加 Δt 那一格又顶回 1061 |
| `src-tauri/src/plugin/manifest.rs` | **1077** | `manifest.rs` 732 ＋ `src-tauri/src/plugin/settings_decl.rs` 391 | **沿职责**：清单的**公共部分**（`[plugin]` / `[devserver]` / 能力表）／「**宿主替插件画一格设置**」的全部（结构体 ＋ 夹紧 ＋ 校验 ＋ 它的九条用例）。`manifest.rs` 里 `pub use` 转出，`plugin::manifest::SettingDecl` 老路径没变 |

⚠️ 两份都是**本批自己顶破的**（往 `main.lua` 塞面板版式、往 `manifest.rs` 塞 `[[settings]]`），
所以**同批就拆了、没有留到下一批**——1000 那条是硬线，留着就是让 ① 一直红着。
⚠️ `share.lua` 那一片又一次用**只读 `ctx` 表**（第五轮 `cards.lua` 起的做法，见 `docs/12` §5.9），
判据和边界都写在它的文件头。⚠️ 老规矩两处都齐：**`PAIRS` 一行 ＋ `docs/09` §2 一行**。

📌 **2026-09-28 同一批里的第二次「没撞线先拆」**（`src/App.tsx`，998 → **932**）：那一批要塞进去的东西不多（「关于」框重做 ＋ `*` 自配对），但 998 离硬线只剩 2 行。拆的是**两整档职责**，不是对半砍：① 「关于」那一摊——界面重做进新文件 `src/ui/AboutDialog.tsx`（`ui/useAbout.ts` 整份删掉，内容搬过去、状态并进 `ui/useDialogs.ts`，因为 `ui/AppDialogs.tsx` 早就拿着那个对象了）；② **强制专注那一整档**进新文件 `src/ui/useFocusSession.ts`（新文件 **130 行**，含文件头那篇说明；⚠️ 别把「搬走了 73 行」当成这两半的数——**这一批 `App.tsx` 是 +13 −79**）——四个 hook（`useForceFocus` /`useFocusAlarmSound` / `useFocusIntro` / `useFocusTrace`）收成一个出口，`App.tsx` 那边只剩一句解构。⚠️ **教训与上面 `en.ts` 那条一模一样**：998 是 ① 的 WARN 区（900 以上就报），它**不是 FAIL**，所以「反正还没 FAIL 就再加几行」这个念头是错的——那一批如果只加不拆，加完就在 1000 上下徘徊。⚠️ 同批还改了三处**同一件事的第二个真相源**，顺手对齐了：`tools/doc-sync-check.sh` 的 `PAIRS`、`AGENTS.md` §2、本文件 §2 三处都换成了 `AboutDialog.tsx` / `useFocusSession.ts`（⑤ 闸会点名）。⚠️ 另记一笔：`ui/AboutDialog.tsx` 里的助记键走 HTML `accesskey`，**在 WebKitGTK 上认不认没开窗验过**，记在 `docs/07` 的账里。

⚠️ **2026-09-27 补一条更尖的教训**：`bridge/types.ts` 那天是 **999 行**——
差 1 行就 FAIL，而 ① 闸只报 WARN（900 以上才 WARN，1000 才 FAIL）。**"快到 1000"
这个 WARN 是唯一会提前喊的**：看到它就该顺手拆，别等下一个往里加字段的人
（那个人多半只是想加一行，却发现自己在拆文件）。

⚠️ **同一天还有一次是"没撞线就先拆"的**：`src/i18n/en.ts`（英文文案表，见 §2.2）在
**985 行**时拆成 `en.ts`（文件头 ＋ 汇总导出）＋ `en-ui.ts` / `en-settings.ts` /
`en-runtime.ts`。它**没到 1000**，是 ① 那条 **900 行 WARN 区**先报的——两级阈值的分工
正是为这种情形设的：**900 是"该想怎么拆"，1000 是"不许再长"**；等 FAIL 才动手就已经
晚了一步（它是当天一边铺界面一边长起来的）。拆的线是**界面的哪一面**（骨架 / 设置 /
运行时消息），不是行数对半砍。⚠️ **三份新文件只登记进了 §2.2，`PAIRS` 那一行还没加**——
那个缺口记在 §5。（📌 2026-09-28 补：这几份当天跟着语言翻转改了名——`en.ts` → `zh.ts`、
`en-ui.ts` / `en-settings.ts` / `en-runtime.ts` → `zh-ui.ts` / `zh-settings.ts` / `zh-runtime.ts`；
正文记的是当时的名字，见 §2.2 现名。）

⚠️ **两条教训**（都是这一次踩出来的，属于重演风险很高的一类）：
- **用例搬到 `image/tests.rs` 之后，`use super::*` 不再自动带来 `Path` / `Result` / `NotaError`**
  ——那些原本是**父模块的 `use`**，glob 会一并带过来，父模块不再 import 它们时就断了。
  同一批还暴露一条：子模块里**私有**的辅助函数（`内容短名`）父模块的测试够不着，
  得 `pub(super)`。拆完第一遍编译报了 29 个错，全是这两类。
- **`tools/doc-sync-check.sh` 的 ② 只认 PAIRS 里列了的文件**：`ipc.ts` 拆出 `types.ts`
  之后，新文件既不进 ② 也不进 ⑤ 的视野——直到有人手动 `find` 一遍才看得见。
  **加文件就加 PAIRS 一行**，同批在 `docs/09` §2 加一行（脚本顶上那句"两边必须一致"）。
  同一遍顺手补齐了**七份早就存在、却一直没进 PAIRS 的文件**（`image` 那一批除外）：
  `lua/api/diff.rs` · `editor/lang-icon.ts` · `editor/lang-picker.ts` · `ui/useAppearance.ts` ·
  `ui/useUiMode.ts` · `ui/useWindowTitle.ts` · `ui/useZoom.ts`。

**上一遍的最大值**（2026-09-25 **第四遍 `wc -l`**；前三遍是那天接「外观」那 6 个死字段、
当晚复核、以及 BUG-33 那批收工前数的。⚠️ **同一天里几个会话都在写同一个仓库，
上面哪一列都会当天过期**，所以**下面这列是日志闸门那批收工前那一刻的数**。
扫描范围与检查器一致：
`src/` ＋ `src-tauri/src/` ＋ `plugins/` ＋ `tools/`）：
`src/App.tsx` **960 行**、`src/bridge/ipc.ts` 936 行、`plugins/ai/main.lua` 902 行、
`src-tauri/src/plugin/package.rs` 875 行、`src/editor/source.ts` 839 行、
`src/styles/app.css` 838 行、`src-tauri/src/pandoc.rs` 834 行、
`src/styles/settings.css` 821 行、`src/styles/editor.css` 765 行、
`src/styles/dock.css` 755 行、`tools/menu-harness/main.tsx` 751 行、
`src-tauri/src/lua/api/ui.rs` 710 行。

⚠️ **过 900 的还是那三条**（都在 WARN 区，没到 1000 的硬线）：
`src/App.tsx` 960、`src/bridge/ipc.ts` 936、`plugins/ai/main.lua` 902。
⚠️ 这一遍里 `App.tsx` 又长了 8 行（952 → 960）、`ipc.ts` 长了 4 行（932 → 936），
**都是 BUG-34 那处修复的注释与自带 `catch`**——不是新功能。⚠️ `App.tsx`
**离硬线只剩 40 行**，下次往里加东西**先拆**（缝在 BUG-33 那一行下面）。
⚠️ **这一列的教训**：它是"当前"值，所以**任何一天只要有别的会话在写，它就会过期**。
不是数错了，是刻舟求剑——真要动它，先 `wc -l` 一遍再抄，**别递推**。
- **`App.tsx` 与 `ipc.ts` 都换了名次**（更早一轮是 `ipc.ts` 920 居首、`App.tsx` 904）：
  `App.tsx` 长上去的是外观那批的接线（**一度到 934**，把界面主题与缩放搬进
  `ui/useAppearance.ts` 之后回到 926）。⚠️ 2026-09-25 晚那批（BUG-33）又把它从
  946 带到 **952**——**只加了六行**（key 前缀那三行注释 ＋ 换文档归零那三行），
  机理那一大段**故意留在 `docs/04`**，因为是它快顶到硬线了。⚠️ **它就是下一个该拆的**：
  按 `docs/07` 那条老记录，剩下的缝是**渲染那段外壳**（`return` 里那 200 来行：
  顶栏 / 侧栏 / 标签栏 / 状态栏 / 三个面板的摆位）——**拆的时候别顺手改行为**；
- **`ipc.ts` 是上一批长上去的**（751 → 922：插件装卸/信任那四条命令 + 三个类型），
  天然的缝仍是「类型」与「调用」两半（类型那半谁都能 import、也不依赖
  `@tauri-apps/api`），拆的时候 `ui/panel-nodes.ts` 那种"形状只在
  一端定义"的规矩不受影响；
- `plugins/ai/main.lua` 是**老账**：它 2026-09-24 白天因为顶破 1000 被拆过一次
  （把改动块的解析与应用搬去 `lua/api/diff.rs`，1066 → 872），晚上加 `clean_error`
  又回到 902，**登记在 `docs/07` §4**。**下一次往里加东西之前先拆**——
  按职责分，候选是这两块：
- **对话状态机**（`chats` / `cur` / `reset_chat` / `find_chat` / `title_from` ＋
  `new_chat` / `switch_chat` / `del_chat` 三个命令，约 150 行）——它和"面板怎么画"
  没有关系，是纯粹的数据结构；
- **面板渲染**（`settings_blocks` / `chats_blocks` / `messages_blocks` /
  `patch_blocks` / `panel_content`，约 270 行）——四个 `*_blocks` 只往一张表里塞
  块，彼此不调用。
⚠️ 拆的时候照着白天那次的做法：**先想清楚"这条接口将来还有谁用"**再动手。
改动块的解析当初搬去宿主，就是因为"那份格式不是 AI 专有的、而且它唯一会改坏
文档"——不是为凑行数（`main.lua:224-237` 那段注释就是当时的理由）。
⚠️ `App.tsx` 2026-09-24 **沿职责拆了五次**（`ui/useMenus.ts` + `ui/useDialogs.ts` + `ui/useExport.ts`
+ `ui/useDocTheme.ts` + `ui/useEditorCommands.ts`），1016 → 864——**但同批又长回 918，
此后一路涨到 998**，因为那批同时往里加了工具栏与查找条的接线；
2026-09-25 又拆了六块（`useChromeVisibility` / `useToasts` / `useDocuments` /
`useClipboard` / `useImmersive`，见 `AGENTS.md` §2）才回到 **892**，
而同一天下午的插件那一批又把它顶到 **904**（只加了三行：多解构一个 `信任`、
多传一个 prop——**它离 900 只差三个字的距离**）。
**"拆了"和"变小了"不是同一件事**，行数不是拆分的目标。
⚠️ 这一行**每次拆完/长文件之后要重数**（上面这组是 `wc -l` 出来的），不要凭印象递推——
下面那段「同一节里写出两个数」就是凭印象写出来的。

⚠️ 本节的 `app.css` 行数**曾经在同一节里写出两个数**（一处 706、一处 704），
实测 704。原因就是"一个数是凭印象写的、另一个是 `wc -l` 出来的"——
**同一个数要写两遍的地方，第二遍必须复制第一遍，不许重新估**。
（那之后 `app.css` 又拆过两次，现在是 646——**这条教训比那个数本身重要**。）
（`tools/doc-sync-check.sh` 查的是"有没有超 1000"，**查不出这种自相矛盾**，
所以这种错只能靠人：写在两处的同一个数，改的时候要一起改。）

---

## 5. 已知的漏网（诚实登记）

启发式检查抓不到以下情况，**这些只能靠人**：

| 类别 | 例子 |
|---|---|
| **语义写错** | 文档说"失败返回 `Err`"，代码实际返回结果表——mtime 检查看不出来 |
| **状态填乐观** | 把"代码写了"填成 ✅。⚠️ 这是本项目**最危险**的一类，`docs/10` §10 专门写了判定标准 |
| **计数漂移** | `07` §3 或 `10` §1 的表格加了一行但总数没改。脚本不数行 |
| **跨文件不一致** | `vite.config.ts` 与 `tsconfig.json` 的 `@/` 别名不一致（表现是"tsc 过了、vite 挂了"） |
| **注释里的编号语义** | 见 §3 ④ 末尾 |
| **⚠️ 行号过期** | 文档写"`applyTheme.ts:73` 是 `dataset.uiMode`"，而那个文件后来加了 9 行——`73` 现在是 `};`。**这类错 2026-09-22 一次核对就抓出 8 处**（全在 `docs/08`，都是 `applyTheme.ts` / `theme.css` 的行号整体偏移）。**成因不是"忘了更新"，是"当时就是估的"** |
| **同一个数写在两处** | `docs/09` §4 自己就犯过：上面写 `app.css` 706 行、下面写 704（实测 704）。脚本查"有没有超 1000"，查不出自相矛盾 |
| **衬线字体绕过 ⑥** | ⑥ 只认字面 `serif` 与 `var(--font-doc)` 这两种写法。中间再套一层变量（`--font-x: var(--font-doc)`）或走 JS 内联 `style` 注入，它都看不见——**但后者更好挡**：`src/` 下的 `.ts/.tsx` 里写 `fontFamily` 用 grep 就能发现，加断言前先查一遍 |
| **新文件只登记了一半** | 2026-09-26 从文案表拆出的那三份（`en-ui.ts` / `en-settings.ts` / `en-runtime.ts`，2026-09-28 翻转后改叫 `zh-ui.ts` / `zh-settings.ts` / `zh-runtime.ts`）：`docs/09` §2 有行，而 `tools/doc-sync-check.sh` 的 `PAIRS` 里没有。后果是 ② 不检查这三份的 mtime；⑤ **照旧报绿**——它的判据本来就是"`AGENTS.md` §2 **或**本文 §2 有一处即可"，所以**天生**看不见 `PAIRS` 那一半（⚠️ 加上 ⑤ 用的是 `grep -qF` 子串匹配，§2 行里出现那个路径就够了，见 §5.1 末尾那一条）。**加新文件要两处都加**（§4 末尾那条老规矩），只加一处**不会**被闸门拦住 |

发现漏网时**在 `docs/07` §4 的漂移登记表里记一笔**，不应默默修掉——
"这一类是怎么漏的"比"这一处修好了"更值钱。

### 5.1 ⚠️ 反向的一类：mtime 会**误报**（2026-09-25 起不再删掉，逐条登记）

§3 ② 那条判据**天生分不清"碰过"和"改过"**，所以有一类 WARN 是**假警报**：
源文件改了**注释**（或改了文档压根没写的东西），映射的文档 mtime 没跟上，
它就报"这份文档的结论可能被推翻了"。

按 §3 ② 的规矩，这类**不许靠改脚本消掉**、也**不许 `touch` 文档假装跟上了**
（那等于把一条真报警也一起弄哑），只能**在这里逐条写清楚为什么不用改**：

| 本批（2026-09-25 日志闸门）出现过的 mtime WARN | 核过之后 |
|---|---|
| `src-tauri/src/lib.rs` → `docs/04` | 本批在这里动的是 `pub mod log;`、开机那句 `日志!`、以及 `nota_startup_file` 的签名。`docs/04` 里 `lib.rs` 的内容只有原生菜单那条链（`apply()` → `App::set_menu`），**没被碰到**；而 `nota_startup_file` 的语义变化 `docs/04` **当场补了**（那张"两种读不出来"的表）→ **这条是假警报，不改** |
| `src-tauri/src/native_menu.rs` → `docs/04` | 只把 `leaf_accel` 里那行 `eprintln!` 换成 `日志!`。`docs/04` 关于它的结论是"**禁用项拿不到加速键**"（印在 `resolvePick` 那一带），与那行日志无关，**依然成立** → **假警报，不改** |
| `src/App.tsx` → `docs/04` | 本批确实改了行为（BUG-34 的自带 `catch`），所以这条**报对了**：`docs/04` 同批补了那张表，改完就消 |
| `src-tauri/src/state.rs` → `docs/03` | 本批在该文件的 `settings_problem` 注释里补了"那行 stderr 归闸门管"。这条也**报对了**：`docs/03` 同批补了同一句话，改完就消 |
| **`src/bridge/ipc.ts` → `docs/05`（本批收工后唯一还红着的一条）** | `ipc.ts` 本批只改了一处 **JSDoc**（`startupFile` 会 reject）。`docs/05` 是**编辑器桥**，通篇没有 `startupFile` / `nota_startup_file`（命令表在 `docs/01` 「两条通道」与 `docs/02`），**这份文档确实没有该改的地方** → **假警报，留着** |

**本批（2026-09-26 上传那批）的 mtime WARN，逐条核过**：

| 报的什么 | 核过之后 |
|---|---|
| `src/bridge/ipc.ts` / `src/bridge/types.ts` → `docs/02` · `docs/05` | 新增的是三个上传命令的**调用与类型**。`docs/02` 同批加了 `upload/` 与 `commands/image_upload.rs` 两行（**报对了，已跟**）；`docs/05` 是**编辑器桥**，它写的是插入那条链（§4.9），上传只在"勾选框怎么影响那条链"这一点上相关——**同批也补了**（`docs/05` §4.9 的流程图里加了手动/自动两岔） |
| `src/ui/useImageInsert.ts` / `src/ui/ImageDialog.tsx` → `docs/02` · `docs/04` · `docs/05` | 这三份本批**都真改了**：`docs/02` 补了三条命令与两个新模块的行、`docs/04` 改写了「图像」页那两行（页底 `Note` ＋ 新增下半那一组）、`docs/05` 补了上传两岔。**报对了，已跟** |
| `src/ui/settings/primitives.tsx` / `src/ui/settings/panes/ImagePane.tsx` / `src/styles/settings.css` / `src/styles/app.css` → `docs/04` | 上传那一组的控件与样式、以及页脚改写。`docs/04` 同批改写了「图像」页，**报对了，已跟** |
| `src/editor/math-view.ts` / `src/styles/math.css` → ⑤「没登记」 | ⚠️ **这一条 2026-09-26 已清**（LaTeX 那批收笔后补了正式登记行：`docs/09` §2 ＋ `AGENTS.md` §2 ＋ `tools/doc-sync-check.sh` 的 `PAIRS`）。⚠️ **但它留下了一条要一直记着的判据边界**：⑤ 用的是 `grep -qF` 的**子串**匹配，所以当时**写下这个警告的这句话本身就让警告消失了**——那张表里一旦出现这两个路径，⑤ 就**当它们是登记过的**。这不是"修好了"，是"判据被自己的说明文字骗过去了"（与 §6 那条"注释里出现 `serif` 会被自己绊倒"是同一类）。**看 ⑤ 报绿不等于登记行写了**，要查就打开 §2 数行 |

**本批（2026-09-26 LaTeX 那批）的 WARN，逐条核过**：

| 报的什么 | 核过之后 |
|---|---|
| `src/main.tsx` → `docs/06` | 新增的是那条 `import "./styles/math.css"`（与 `main.tsx` 里其它样式 import 同族的接线）。`docs/06` 本批新增了 §6.3（前端测试怎么跑）＋ 改了 §6 开头那句"前端一条测试都没有"，**已经跟** |
| `src/editor/create.ts` → `docs/05` | 新增的是 `.use(mathView)` 与它那条 import（**接线**，由主会话补的）。`docs/05` 是编辑器桥，本批新增 §4.6b 整节，**已经跟** |
| `src/editor/math-view.ts` → `docs/05` · `docs/04` · `docs/10` | 三份都真改了：`docs/05` 新增 §4.6b、表里加了 `./math-view` 那一行；`docs/04` 在「数学公式那一组」那一格说明"就地改不在设置里"；`docs/10` §5 那两格说明改写（状态不变）。**报对了，已跟** |
| `tests/math-view.test.ts` / `tests/fake-dom.ts` → `docs/02` · `docs/06` | `docs/06` §6.3 就是为它们写的；`docs/02` / `AGENTS.md` §2 加了 `tests/` 那一行。**报对了，已跟** |
| `src/styles/math.css` → `docs/04` · `docs/05` | 样式那半：`docs/05` §4.6b 与 `docs/04` 都提到了它。**报对了，已跟** |

⚠️ **这一批有一条与"报不报"无关的收获**：`tests/` 在**仓库根**，而 ⑤ 只扫 `src/` 与
`src-tauri/src/`——所以**根下的 `tests/` 漏登记不会报错**。那两行是**人记着**补的，
不是闸门逼出来的；下次往 `tests/` 加文件时别等闸门提醒（`docs/06` §6.3 末尾也写着这句）。

⚠️ **本批同时清掉的一批旧 WARN**：因为 `docs/02` / `docs/06` 的**测试总数与测试表整表重跑**（278 → 308、39 个文件 → 40 个），
原先那几条"测试数过期"引起的 mtime WARN 一并消失——**这是重跑带来的副产品，不是 `touch` 出来的**。

⚠️ **这一节要一直留着**，因为它记的是**判据的边界**，不是某一批的流水账：
下次看到一堆 mtime WARN 时，先问"这是**结论被推翻**，还是**只碰了注释**"，
前者去改文档，后者写进这张表。⚠️ **两个都会让终端变红**，可它们要的处置正好相反。

### 怎么少写几个过期的行号

**行号是最脆的一类引用**：改一行注释，后面全偏。三条口径：

1. **优先引符号名，不引行号。** 写"`硬化的_lua()` 里列的 `必须为空的全局`"比写
   "`lua/mod.rs:118`"强得多——符号改名会被编译器抓到，行号不会。
2. **非要写行号，就当场 `grep` 出来，不许凭印象。** 那次抓出的 8 处里，
   没有一处是"行号曾经对过、后来漂了"的判断依据——**它们从一开始就是估的**。
   `grep -n` 一行命令的事，估出来的数没有任何理由比它准。
3. **做了会让行号整体移动的改动（加注释、拆函数）时，一并核一遍引用到该文件的行号。**
   `grep -rn '文件名:行号' docs/` 能一次列出来。

---

## 6. 提交前

```sh
cd /home/lqy/项目/30_计算机/30-01_一些AI编程项目/Nota
bash tools/doc-sync-check.sh          # 文档同步自检
podman exec -u 1000 -w "$PWD/src-tauri" tauri-dev cargo test
podman exec -u 1000 -w "$PWD" tauri-dev npx tsc --noEmit
podman exec -u 1000 -w "$PWD" tauri-dev npx vite build
```

四条都过才算做完。⚠️ 前三条过了**不代表性对**——见 §5。
| `spell/mod.rs` + `spell/native.rs` + `spell/store.rs` + `spell/tests.rs` | 拼写检查的独立后端（2026-10-11）：`Backend` trait ＋ **纯 Rust 引擎**（`native.rs` 的 zspell，主路）＋ enchant/hunspell 命令行（退路）＋ 词典从哪儿来（`store.rs`：用户目录 ＋ 系统目录 ＋ `.zip` 导入）＋ 用户词表/忽略。宿主八条命令（`nota_spell_check` / `nota_spell_suggest` / `nota_spell_dictionaries` / `nota_spell_dict_dir` / `nota_spell_dict_reveal` / `nota_spell_dict_import` / `nota_spell_word_add` / `nota_spell_word_ignore`）。⚠️ **安装包里一本词典都不带**（用户 2026-10-11 拍板） |
