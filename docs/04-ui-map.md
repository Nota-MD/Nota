# 04 — Interface Map: Control Tree, Per-Control Callbacks, and Appearance

> Last synced: 2026-11-14

> **2026-12-23 Force Focus removal:** the Force Focus account, alarm window,
> settings page, IPC commands, events, status-bar meter and summary dialog were
> temporarily removed. Historical references below are retained as design
> history unless explicitly marked current.

This document expands the interface layer by layer according to the JSX structure of `src/App.tsx`, then maps each interactive control to its callback,
the `api.*` it ultimately reaches (or which shortcut key), and **whether it actually works right now or is just an empty shell**.

⚠️ **Do not assume a button works**: the "Status" column in this document and `docs/07-feature-status.md` are two views of the same
judgment; when the two disagree, `docs/07` takes precedence (it carries the schedule), but **code is the final source of truth**.

The interface layer has no native control tree (this is the biggest difference from Folio): the entire interface is HTML/CSS inside a WebView,
styles are in `src/styles/app.css` (**the two trees in the left sidebar are in `src/styles/sidebar.css`**,
**the right plugin bar is in `src/styles/dock.css`** (its skeleton; the panel content blocks, the data blocks inside panels, and the plugin manifest were split by function on 2026-09-29 into `panel.css` / `panel-data.css` / `plugin-list.css`),
**the four dialogs and the Emoji completion panel family are in `src/styles/overlay.css`**—split out from `app.css` on 2026-09-27 per the 1000-line
rule), all colors and dimensions go through the variables in `src/styles/theme.css`.

### ⚠️ Global convention: **Shell text is not draggable/selectable**

Starting 2026-11-04, `body` defaults to `user-select: none`; the text of menus, tab bar, status bar, sidebar,
plugin bar, settings pages, dialogs, and toast bars can no longer be dragged into a blue selection. The body `.ProseMirror`,
CodeMirror, `input` / `textarea` / `select`, and `contenteditable` areas explicitly restore
`user-select: text`; the user's own body text and input are unaffected. Existing local rules that "explicitly require copyability"
such as debug logs and settings export paths continue to override the default. The developer mode page also has a default-off
"Interface text selectable" toggle, which only when `debug_mode && select_ui_text` sets the root element's
`data-ui-text-selectable` to `true`, temporarily opening up the entire shell. Do not patch button by button anymore.
`user-select`。

Standalone Preferences mounts the same developer bridges as the main editor:
`general.select_ui_text` controls the root selectable-text attribute, and
`general.element_inspector` mounts the hover inspector in that window. Developer
settings must work in the dedicated Settings process, not only in the editor
process.

The settings-package export surface loads its inventory once per opening.
Checkbox changes therefore cannot be overwritten by a callback identity change.
When Preferences uses the standalone presentation, the export surface occupies
that window instead of nesting another centered card.

Opening a standalone Preferences window first asks the registered Settings
process to show, unminimize and focus itself. Only when no live control endpoint
exists does Nota launch a new Settings process.

### ⚠️ Global convention: **Interface copy is always in Chinese, no mixing of Chinese and English**

Set by the user on 2026-09-22, original words: "Be careful not to mix Chinese and English like he did." In the interface cited as a counterexample,
the "Help" menu was almost entirely in English except for the last three lines, while the other five menus were almost entirely in Chinese,
looking like "these few were added later and never got translated." See the menu section of `docs/02` for the counterexample and item-by-item comparison.

Implementation points:

- **Proper nouns are written in their original form**: `Markdown`, `LaTeX`, `Pandoc`, `Git` are **names**, not words, and do not count as mixing.
- **Brand names are written as-is**: `Nota`.
- **Menu items, buttons, prompts, and empty-state copy are always in Chinese**—the "Copy" column of every table below in this document is these.
- ⚠️ **Glance over this rule when adding new strings**. This rule previously existed only in habit and was never written down;
the current state is clean (`src/` + `src-tauri/src/` all checked), **keeping it clean depends on checking continuously, not having checked once**.
- ⚠️ **"Always in Chinese" has long applied only to documentation** (starting 2026-09-26 the interface follows the language, and starting 2026-09-28
**the original text was translated into English**): the original string in code is **written in English**, wrapped in `t(...)` to look up
the Chinese table `src/i18n/zh*.ts`; keys not in the table **use English as-is** (so the English interface is always complete).
⚠️ Therefore today there **should be no Chinese interface text in code**—if it appears, it slipped through,
and column ④ of `tools/i18n-check.sh` catches this (Chinese literals in `.tsx` not wrapped in `t(...)` count as FAIL).
The coverage account **is checked by running it live** (that number moves with the code itself).
⚠️ When adding a new piece of interface text, besides choosing words per the points above, you must also **wrap it in `t(...)` and add an entry to the table in the same batch**:
unwrapped sentences will show Chinese in the English interface, and they **will not** appear in the "not yet translated" account (that account requires
`t("…")` to exist first)—so ④ "hardcoded Chinese leak" of `tools/i18n-check.sh` starting 2026-09-26
**counts as FAIL** (that day the last two real leaks were cleared: `aria-label` in `FormatBar`, and
`正在准备编辑器…` in `EditorPane`).

> ⚠️ **2026-09-27 added a related convention**: plugins are **always called "拓展" (extension) in the interface** (user's original words: "I said, this feature is uniformly called 拓展")—`plugin` stays only in code (English is the primary language, Chinese is the translation pack), so terms like "已装拓展" (installed extensions) and "拓展文件夹" (extension folder) **no longer contain English**; the two interfaces (right plugin bar / the "拓展" page in settings) share the same copy from `ui/pluginText.ts`.

### ⚠️ Global convention two: **Symbols in interface copy must not carry `U+FE0F` (VS16)**

Measured on 2026-09-25. The same "warning" symbol has two forms of writing, the only difference being whether there is an extra
**variation selector** at the end (`U+FE0F`, VS16, meaning "render as emoji"):

| Form | Code points | Result measured in WebKitGTK |
|---|---|---|
| `⚠️` | `U+26A0 U+FE0F` | **Takes up space but draws nothing**: leaves about 17px of blank indentation, **not a single pixel of ink** |
| `⚠` | `U+26A0` | `Noto Sans CJK` produces a **monochrome** glyph, drawn with the text color—follows the theme |

The criterion is pixel-by-pixel: cropping that region on the settings box of the dark shell and making a histogram, **there is nothing but the background color**
(the adjacent same-width "has text" control region has a max brightness of 235; its max-235 pixel comes from the edge of the neighboring Chinese character);
cranking that region to full contrast (`-level 10%,40%`) and looking again, it is still pure background color.
⚠️ **This incidentally rules out a convenient explanation**: this container **is not** missing fonts capable of drawing this code point
(`fc-match ':charset=26a0'` returns `Noto Sans CJK`, and in the same container `pango-view`
can also draw it)—so **it is not "no font", it is WebKit taking the emoji presentation path**.
Switching to the form without VS16, the same spot immediately draws a triangle (verified by screenshot).

Implementation points:

- **In interface copy (`help=` / `Note` / buttons / menus), always write the one without VS16.**
On 2026-09-25, **28 occurrences** across the nine settings pages (six files in `src/ui/settings/panes/*.tsx`) were fixed.
- ⚠️ This is not just about "whether it can be seen": **a colored emoji is a block of color that does not follow the theme**,
and this repository's rule is "not a single hardcoded color value is allowed" (`theme.css` file header).
Monochrome glyphs take `currentColor`, which is correct in both light and dark shells.
- **`⚠️` in source comments does not need to be changed** (it is not drawn). But when writing new copy, do not casually copy the comment form
into strings—**the two forms look almost identical in the editor**, indistinguishable by eye, only detectable by tooling.
- Monochrome symbols like `✓` (`U+2713`) never had this problem; use them as-is.
⚠️ But it also showed a similar face once: on 2026-09-24 the checkmark in the menu "disappeared", root cause being **the container has no font covering
`U+2713`** (that one is recorded in `docs/07` §4)—**two causes of the same shape**: one missing font, one wrong path.

---

## 1. Control Tree

Indentation indicates DOM nesting. Those marked with `() 组件` are React components in separate files.
⚠️ Starting 2026-09-23, `App.tsx` **no longer inlines any components** (`TopBar` / `TabBar` were split into same-named files, see `02`),
so the word "inline" will no longer appear in this tree.

⚠️ **There is another layer outside the tree: the native window title** (starting 2026-09-25, `docs/07` §3 item 51).
It is not in the DOM, nor drawn by any component; it is the title bar drawn by the window manager:
`{当前文档的 title}{有未保存改动时一个 ` •`} — Nota`, and when no document is open it is `Nota`.
The landing point is `src/ui/useWindowTitle.ts` (`getCurrentWindow().setTitle()`).
⚠️ Two easy mistakes: ①**Changing `document.title` has no effect**—the native title is a copy made at window creation,
it cannot be passed out; ②it takes the backend's `title` (**the same string as the tab bar §2.4**,
both coming from the four fallbacks of `derive_title()`), not fetching the filename live from `path`—
otherwise the same document would be called two different names in the tab bar and the taskbar.
⚠️ When it changes it **affects tooling**: window-finding scripts written assuming "title is always Nota" break (`docs/06` §5.3 / §5.19).

```text
ErrorBoundary                       (ui/ErrorBoundary.tsx)  兜住渲染期崩溃
└─ div.app
   ├─ TopBar                        (TopBar.tsx)    <header class="toolbar">
   │  ├─ span.toolbar-brand          文案「Nota」
   │  ├─ MenuBar                    (ui/MenuBar.tsx)  <div class="menubar" role="menubar">
   │  │  ├─ div.menu-root           每栏一个
   │  │  │  ├─ button.menu-title     「文件」「编辑」「段落」「格式」「视图」「主题」「插件」「关于」
   │  │  │  │                        ⚠️「插件」那一栏**是插件的**（2026-09-24）：一条插件菜单都没有
   │  │  │  │                        时它整栏不存在，插在「关于」之前，见 §2.1b
   │  │  │  │                        ⚠️ 展开时加 `.menu-title-open`；同时只开一栏
   │  │  │  └─ div.menu-popup        该栏展开时的弹层（`role="menu"`）
   │  │  │     ├─ button.menu-item   label + 可选 `span.menu-accel`（快捷键提示）
   │  │  │     │                     ⚠️ 灰不灰由 `disabled` 推（来自 App 的 `menuHandlers`），
   │  │  │     │                     勾没勾由 `checked` 推（`menuChecks` / `themeChecks`），
   │  │  │     │                     **没有第三个标志位**；危险项加 `.menu-item-danger` 画红
   │  │  │     ├─ span.menu-check    可勾项的勾形；不可勾项留一个等宽空位（防文字跳动）
   │  │  │     ├─ span.menu-arrow   右侧的 ▸；**没有子菜单的项也占这个宽度**（对齐用）
   │  │  │     └─ div.menu-sep       role="separator"
   │  │  │        ↳ 有子菜单的项外面套一层 div.menu-item-root，展开时加 `.menu-item-open`，
   │  │  │          并在该项右边 portal 出一个 div.menu-sub
   │  │  │          ⚠️ **只支持一层子菜单**（`SubMenu` 自己不认 `submenu`）。
   │  │  │          VMark 那边最深也是一层；要加第二层先读 `MenuPopup.tsx` 的文件头
   │  └─ button.btn.toolbar-dock-toggle  「插件」     aria-pressed = dockOpen
   │                                   ⚠️ 靠 `margin-left: auto` 推到最右，没加 spacer 元素
   │
   ├─ div.app-body
   │  ├─ Sidebar                    (ui/Sidebar.tsx)  <aside class="sidebar">  ⚠️ 2026-09-30 起**一直在树上**：收起时是 `class="sidebar sidebar-collapsed"`（宽度 240→0 走 160ms，见 §2.2）
   │  │  ├─ div.sidebar-head
   │  │  │  ├─ nav.sidebar-tabs      role="tablist"   ⚠️ ←→/Home/End 挪焦点（不切换，`ui/useTablistKeys.ts`）
   │  │  │  │  ├─ TabButton          「文件」
   │  │  │  │  └─ TabButton          「大纲」
   │  │  │  （⛔ 2026-09-24 到 2026-10-11 之间这里有一颗 `button.sidebar-close`，
   │  │  │   用户 2026-10-11 让删掉：「**侧栏上面的 × 可以删掉**」——
   │  │  │   收起侧栏的入口仍然有两个：状态栏左端那颗圆圈、菜单「视图 → 侧边栏」）
   │  │  ├─ div.sidebar-body
   │  │     ├─ [tab=tree, 默认] FileList / FileTree
   │  │     │  ├─ div.sidebar-empty  「还没打开文件夹。…」＋ button.btn「打开文件夹…」
   │  │     │  ├─ p.sidebar-empty    「这个文件夹里没有 Markdown 文件。」
   │  │     │  ├─ ul.file-list → button.file-list-btn  默认扁平文件列表
   │  │     │  └─ ul.tree → TreeRow  底栏切换后的树形视图
   │  │     └─ [tab=outline] ul.outline → li.outline-row
   │  │        ├─ button.outline-twisty  「▸」折叠三角（只有带子标题的行才有，其余留同宽占位）
   │  │        ├─ span.outline-item     标题文本（**纯文本，不可点**）
   │  │        └─ span.outline-folded-count  折起来的条数
   │  │        └─ p.sidebar-empty    「这份文档还没有标题。」
   │  │  ├─ div.sidebar-footer（仅文件页）
   │  │  │  ├─ button.sidebar-footer-btn  新建文档
   │  │  │  ├─ span.sidebar-workspace     工作区名
   │  │  │  ├─ button.sidebar-more        更多操作菜单
   │  │  │  └─ button.sidebar-view-toggle 列表 / 树形视图
   │  │  └─ SidebarResizer          (ui/SidebarResizer.tsx)  ⚠️ **必须是 `.sidebar` 的最后一个子元素**
   │  │     └─ div.sidebar-resizer   贴右缘的一条 6px 把手，`cursor: col-resize`
   │  │                              ⚠️ 它靠 `parentElement` 量这一栏的左缘（见 §2.2）
   │  │
   │  ├─ main.app-main
   │     ├─ FindBar                 (ui/FindBar.tsx)  仅 `findOpen` 时渲染
   │     │  │                       ⚠️ 带 `key={`find-${activeDoc.id}`}`：换文档 = 换条子（查询跟着清）
   │     │  │                       ⚠️ **前缀不能省**——同层里 EditorPane 那个 key 也是 doc.id，
   │     │  │                       撞键会让关掉的条子留在 DOM 里不消失（BUG-33，见 §2.2a 末）
   │     │  └─ div.find-bar[role=search]  > div.find-row × 2
   │     │     ├─ input.find-input    「查找」/「替换为」
   │     │     ├─ span.find-count     「N / M」或「无结果」（空查询时不画）。⚠️ **2026-10-07（第 95 项）**：正则写坏了的时候
   │     │     │                      这一格改成 **`Invalid regex`**（`.find-count[data-bad]`），输入框同时带 `data-bad`/`aria-invalid`
   │     │     │                      ——**当场认出来**，不再等 `new RegExp` 抛（那个异常此前被 `try` 吞掉、屏幕上什么都不说）
   │     │     ├─ button.find-toggle  「Aa」「全词」「.*」**「✻」**，data-on 表示按下
   │     │     │                      ⚠️ 「✻」是**通配符**（2026-10-16 加，朋友清单第 9 条）：`*`
   │     │     │                      配任意多、`?` 配恰好一个；它与「.*」（正则）**互斥**
   │     │     ├─ button.find-btn     「↑」「↓」「✕」
   │     │     └─ button.find-btn-wide 「替换」「全部替换」
   │     │
   │     ├─ FormatBar                (ui/FormatBar.tsx)  仅 `formatBarOpen` 时渲染
   │     │  └─ div.format-bar → button.fmt-btn  × N ＋ **button.format-bar-close**（末尾那颗「×」）
   │     │     ⚠️ 高亮（data-on）只在所见即所得下有意义；源码模式下整条不画高亮
   │     │     ⚠️ 每颗按钮的 `title` 与 `aria-label` 是**同一句**「名字（快捷键）」，**渲染时**才翻
   │     │        （`TITLES` 那张表在**组件体里**逐条 `t(...)`，括号由 `提示()` 拼——中文全角、英文半角；那是排版，不入表）
   │     │     ⚠️ 那颗「×」**在 `.format-bar` 里面**（不是外面另起一条），靠 `position: sticky; right: 0`
   │     │        钉在右端——这一条是 `overflow-x: auto` 的，跟着内容滚出去的话，"按钮太多"的时候反而找不着它（§2.3）
   │     │
   │     ├─ EditorPane              (ui/EditorPane.tsx)   有活动文档时
   │     │  │                       ⚠️ 外壳是 div.editor-pane-<mode>，三种模式摆的格子不同
   │     │  ├─ div.editor-loading    「正在准备编辑器…」（ready=false 时才有）
   │     │  ├─ div.editor-mount      **React 永不往里渲染**，Milkdown 或 CodeMirror 独占
   │     │  │                        （⚠️ **只在开了「限制正文宽度」时**才有内联 --content-width；
   │     │  │                         默认不写 ⇒ 正文列铺满编辑区，2026-10-09）
   │     │  │                        wysiwyg → Milkdown ／ source、split → CodeMirror
   │     │  └─ div.editor-mount.editor-preview   **只有 split 才有**，只读的 Milkdown
   │     │                            ⚠️ 不给 --content-width（那一半本来就窄）；aria-readonly
   │     ├─ Home                    (ui/Home.tsx)         没有活动文档时
   │        ├─ div.home-main
   │        │  ├─ h1.home-title      「Nota」
   │        │  ├─ p.home-lead        「所见即所得的 Markdown 编辑器」
   │        │  └─ div.home-actions
   │        │     ├─ button.home-action  「新建文档」 + 「Ctrl+N」
   │        │     ├─ button.home-action  「打开文件」 + 「Ctrl+O」
   │        │     └─ button.home-action  「打开文件夹」 + 「把一整个目录当工作区」
   │        └─ aside.home-side
   │           ├─ h2.home-side-title 「插件」
   │           ├─ p.home-hint        「没有发现插件。」（plugins 为空时）
   │           ├─ ul.home-plugins → li.home-plugin
   │           │   ├─ span.home-plugin-name
   │           │   └─ span.home-plugin-state  「已加载」/「已禁用」/「失败」
   │           └─ p.home-warn        「有 N 个插件没能加载，详情见右侧「插件」栏。」
   │     │
   │     ├─ TabBar                  (TabBar.tsx)    仅 docs.length > 0 时渲染
   │     │  └─ div.tabbar[role=tablist] → div.tab[role=tab]   ⚠️ ←→/Home/End 挪焦点不切换（第 50 项；切一次要重挂编辑器）
   │     │     ├─ button.tab-label         （.tab-dot 小圆点 + 文档标题）
   │     │     └─ button.tab-close         「×」
   │     │
   │     └─ StatusBar               (ui/StatusBar.tsx)  <footer class="statusbar">
   │        ├─ span.status-left       两枚按钮：侧栏开关（○ / ‹）＋ 源码↔所见即所得（`</>`）
   │        └─ span.status-right      FocusMeter（只在强制专注跑着时画）＋ 一个字数列
   │           │                      ⚠️ 字数那一格的详情走 `title`（悬停才看）
   │           └─ button.status-btn.statusbar-close  「×」（**最右端**，2026-10-04 补，§2.5）
   │                                  ⚠️ **它是 `.status-right` 的最后一个孩子**，不是 `footer` 的第三个孩子
   │                                  ——这一栏是 `justify-content: space-between`，加第三个孩子会把字数那一格
   │                                  从右端挤到中间去
   │                                  ⚠️ 它**不跟** `.status-aux` 那一族（不是悬停才出现的）：关掉这一栏是这一栏的正事
   │
   ├─ PluginDock                    (ui/PluginDock.tsx)  <aside class="plugin-dock">
   │  │                              ⚠️ `dockOpen` 为 false 时**整个不渲染**
   │  ├─ nav.dock-head
   │  │  ├─ span.dock-title           活动页的标题（面板的 `title`，或「插件」）
   │  │  │  （⛔ 这里原有 `button.dock-close` 那颗「×」，用户 2026-10-11
   │  │  │   让删掉：「**拓展的哪个叉也可以关掉**」——收起插件栏的入口仍然是
   │  │  │   菜单「视图 → 插件栏」与右上角那颗 `Extensions`）
   │  ├─ nav.dock-tabs                (role=tablist) ⚠️ ←→/Home/End 挪焦点（第 50 项）；**2026-09-24 新增**：一页签一个插件
   │  │  ├─ button.dock-tab[role=tab]      每个 `location === "right"` 的面板一个，
   │  │  │                                  `data-active` / `aria-selected` 标当前页，
   │  │  │                                  title「由插件 <id> 提供」
   │  │  └─ button.dock-tab.dock-tab-plugins  「插件」（页签排在最右，斜体）→ 插件清单页
   │  └─ div.dock-body                ⚠️ **一次只画一页**（用户要求"两个拓展不能同时占用"）
   │     ├─ section.dock-panels        (当前页是某个插件面板时)
   │     │  └─ article.panel           ⚠️ `key` = `<插件>/<面板 id>`：换页时整棵子树换掉，
   │     │     │                          `input` 块里的草稿不会跟着跑到另一页去
   │     │     └─ div.panel-body       ⚠️ 四态：p.panel-pending「正在读取…」（仅第一次）／
   │     │        │                    p.panel-error（插件的 `render` 抛错，红字，role=alert）／
   │     │        │                    p.panel-empty「插件没有给出内容。」／
   │     │        └─ PanelBody        (ui/PanelBody.tsx) **十种**内容块（2026-09-24）：
   │     │           ├─ h4.panel-heading          heading
   │     │           ├─ p.panel-text.tone-*       text
   │     │           ├─ dl.panel-fields → div.panel-field > dt / dd.tone-*
   │     │           ├─ ul.panel-list → li.panel-item.tone-*
   │     │           │   └─ div.panel-item-main > span.panel-item-title / span.panel-item-badge
   │     │           │      + div.panel-item-sub
   │     │           ├─ div.panel-buttons → button.btn.panel-btn（+ btn-primary / btn-danger）
   │     │           │   ⚠️ 没写 `command` 的按钮画成灰的（title 里写明为什么），**不消失**
   │     │           ├─ div.panel-msg.panel-msg-{user|ai}      message（谁说的决定靠左/靠右）
   │     │           │   └─ div.panel-msg-who + div.panel-msg-text（pre-wrap，保留换行）
   │     │           ├─ pre.panel-diff → span.panel-diff-line.panel-diff-{del|add}   diff
   │     │           │   ⚠️ `<pre>`：**行首空格保留**；`.panel-diff-line` 用悬挂缩进
   │     │           │      （`text-indent: -12px`）让折行的第二行对齐到内容、不顶到 `-` 号
   │     │           ├─ div.panel-input → textarea/input.panel-input-box + div.panel-input-foot
   │     │           │   └─ button.btn.btn-primary.panel-input-send ＋ span.panel-input-hint  input
   │     │           │   ⚠️ 多行框：回车换行、**Ctrl/Cmd+Enter 发送**；单行框：回车发送
   │     │           ├─ p.panel-empty / hr.panel-sep
   │     │           └─ p.panel-unknown          认不出的 kind：**如实画一句「不认识」**
   │     ├─ section.dock-orphans       (仅"位置没有落脚处"的面板存在时)
   │     │  ├─ h4.dock-subtitle        「没有落脚处」
   │     │  ├─ p.dock-hint             「这些面板声明的位置目前还没有对应的地方…」
   │     │  └─ p.dock-orphan → span.dock-orphan-where  （声明的位置原文）
   │     ├─ h4.dock-subtitle.dock-subtitle-row  「已装插件」＋ button.plugin-install「从文件安装…」
   │     ├─ p.sidebar-empty            「没有装插件。用上面的「从文件安装…」装一个。」
   │     ├─ ul.plugins → li.plugin.plugin-{state}
   │     │  ├─ div.plugin-head > span.plugin-name / span.plugin-version
   │     │  ├─ div.plugin-id → span.plugin-origin（「自装/内置 · 已验证/未知签名者/未签名」）
   │     │  ├─ p.plugin-desc          （有 description 才渲染）
   │     │  ├─ p.plugin-error         （有 error 才渲染，标红）
   │     │  ├─ div.plugin-caps > span.cap  × N
   │     │  └─ div.plugin-actions     （.plugin-action；「卸载」那颗带 .plugin-action-danger）
   │     └─ section.dock-trust         （信任表非空才渲染，2026-09-25）
   │        ├─ h4.dock-subtitle       「已信任的签名者」
   │        ├─ p.dock-hint            「这些指纹签的包都当成「已验证」…」
   │        └─ p.trust-row → span.trust-key（指纹，等宽）/ span.trust-name
   │
   ├─ (PandocPanel)                 (ui/PandocPanel.tsx)  仅 `pandocGate` 非空时渲染
   │  └─ div.confirm-backdrop > div.confirm-dialog.gate-panel
   │     ├─ h2.confirm-title          「导出 ⟨格式名⟩」
   │     ├─ div.gate-status → span.gate-mark（✓/!/?/转圈）+ p.gate-message
   │     ├─ pre.gate-detail           后端给的原文（`command not found` 之类），空则不画
   │     ├─ dl.gate-facts             命令 / 版本 / 排版引擎（后两行按条件画）
   │     └─ div.confirm-actions
   │        ├─ div.gate-side          「重新检测」＋（主按钮不是「仍然试一次」时）「仍然试一次」
   │        ├─ button.btn              「取消」
   │        └─ button.btn.btn-primary  主按钮（按状态换，见 §2.6e）
   │
   ├─ (SettingsDialog)              (ui/settings/SettingsDialog.tsx)  仅 `settingsWindow.open`
   ├─ (ImageDialog)                 (ui/ImageDialog.tsx)  仅 `imageReq` 非空（2026-09-26）
   │  └─ div.confirm-backdrop > div.confirm-dialog.prompt-dialog（⚠️ **复用提示框那套类**）
   │     ├─ div.image-src-tabs[role=tablist] → button × 2   「本地文件」/「网络地址」
   │     │     ⚠️ 是**两个页签**（选中的那颗带 `.btn-primary`），不是下拉
   │     ├─ label.prompt-label + div.image-src-row
   │     │     ├─ input.prompt-input   本地那页是路径、网络那页是网址（**同一个 state**，
   │     │     │                       placeholder 与标签跟着换；空着提交 = 取消）
   │     │     └─ button.btn「浏览…」  ⚠️ **只在「本地文件」那页画**，走插件对话框选文件
   │     │                             （过滤器 8 种后缀，见 `docs/03` §9.1）；选完顺手用
   │     │                             文件名去掉后缀补进替代文字（**只是默认值**）
   │     ├─ label + input              替代文字（可留空，两页共用）
   │     ├─ p.prompt-hint              「插入后怎么落地看『设置 → 图像 → 插入图片时』」
   │     │                             ＋**文档没存过盘时多一句**（那四个"复制到…"要文档目录，
   │     │                             宿主会报错，先说出来比让用户撞一次好）
   │     └─ div.confirm-actions → button.btn「取消」+ button.btn.btn-primary「插入」
   │        ⚠️ 「插入」**不置灰**：地址空着点它 = 取消（同 `PromptDialog` 那条口径）
   │        ⚠️ `Esc` / 点遮罩 = 取消；`Enter` = 提交（都只挂在输入框自己身上）
   │
   ├─ (LinkDialog)                  (ui/LinkDialog.tsx)  仅 `linkReq` 非空（2026-10-07，第 96 ＋ 102 项）
   │  └─ div.confirm-backdrop > div.confirm-dialog.prompt-dialog（⚠️ **复用提示框那套类**）
   │     ├─ h2.confirm-title「超链接」
   │     ├─ label.prompt-label「链接显示名称」+ input#nota-link-label.prompt-input
   │     │     ⚠️ **挂载即聚焦并全选**（里面填的是**已有的那一条**，用户多半只改一个词）
   │     ├─ label.prompt-label「链接地址」+ input#nota-link-href.prompt-input
   │     │     ⚠️ **主字段是这一个**：地址空着点确定 = **取消**（一个点不动的空链接
   │     │        在正文里看不出坏）；「显示名称」空着是**正常**的（会用地址顶上）
   │     └─ div.confirm-actions → button.btn「去掉链接」（**只在编辑已有链接时画**）
   │                                + button.btn「取消」+ button.btn.btn-primary
   │                                  （新建时写「插入」、编辑时写「确定」）
   │        ⚠️ 「去掉链接」是**第三条路**：文字留着、只摘掉链接标记
   │        ⚠️ `Esc` / 点遮罩 = 取消；`Enter` = 提交（都只挂在输入框自己身上）
   │        ⚠️ **它自己不碰编辑器**：怎么写全在 `editor/link-edit.ts`
   │
   ├─ (EmojiDialog)                 (ui/EmojiDialog.tsx)  仅 `emojiOpen`（2026-09-27）
   │    （脚注没有框：`para.footnote` 是一条**不弹窗**的命令，见 `editor/footnote.ts`）
   │  └─ div.confirm-backdrop > div.confirm-dialog.emoji-dialog
   │     ├─ h2.confirm-title「插入 Emoji」
   │     ├─ input#nota-emoji-search.prompt-input  搜索框（`onChange` 即筛，挂载即聚焦）
   │     ├─ div.emoji-cats[role=tablist] → button.btn.emoji-cat × 12
   │     │     ⚠️ 「全部」＋ 11 个分类；当前那一颗带 `.btn-primary`。
   │     │     不摆「全部」的话，进了某个分类就出不来（只能关掉框重开）
   │     ├─ 二选一：div.emoji-grid → button.emoji-cell × N
   │     │           （`span.emoji-glyph` 字符 ＋ `span.emoji-name` `:短代码:`）
   │     │         ／ p.prompt-hint「没有匹配的 Emoji。」（筛空时）
   │     └─ div.confirm-actions → button.btn「取消」
   │        ⚠️ **回车 = 选第一条**（⚠️ **没有**"上下键高亮"这一层，理由在文件头）；
   │           点某一格 = 选那一条；`Esc` / 点遮罩 = 取消
   │        ⚠️ 它**只回一个字符**，插到哪儿由 `App.tsx` 的 `插入Emoji` 交给
   │           `run("insertText", …)` —— 框里不碰文档
   │        ⚠️ 这里的**搜索是子串 `includes`**，与编辑区那块补全面板的"只做前缀"
   │           **故意不一致**（理由写在 `ui/EmojiDialog.tsx` 文件头）；搜索串两头
   │           各去掉一个冒号（用户很自然会带着 `:` 打）
   │
   ├─ (ConfirmDialog)               (ui/ConfirmDialog.tsx)  仅 `confirmReq` 非空
   │  └─ div.confirm-backdrop > div.confirm-dialog
   │     ├─ h2.confirm-title / p.confirm-message
   │     └─ div.confirm-actions → button.btn「取消」+ button.btn.btn-primary
   │
   ├─ (PromptDialog)                (ui/PromptDialog.tsx)  仅 `promptReq` 非空（2026-09-24）
   │  └─ div.confirm-backdrop > div.confirm-dialog.prompt-dialog
   │     ├─ h2.confirm-title / label.prompt-label × 1~2（第二个只在给了 secondLabel 时）
   │     ├─ input.prompt-input × 1~2   ⚠️ **挂载即聚焦**；Enter = 确定，Esc = 取消
   │     │                             ⚠️ `secret` 时主输入框是 `type="password"`（**只遮屏幕**）
   │     │                             ⚠️ 插件面板/菜单项的 `prompt` 走的也是这个框
   │     ├─ p.prompt-hint              （有 hint 才画）
   │     └─ div.confirm-actions → button.btn「取消」+ button.btn.btn-primary
   │
   └─ Toasts                        (ui/Toasts.tsx)  仅 items 非空时渲染
      └─ div.toasts[role=status] → div.toast.toast-{level}
         ├─ span.toast-message
         └─ button.toast-close      「×」
```

⚠️⚠️ **2026-09-30: the tab bar and status bar moved from "the bottom two horizontal bars of the app" into `main.app-main`**
(the user held up a Typora screenshot and said "note the change below"). Originally they were **after** `div.app-body` and spanned the entire window width;
now they only span **the body column**, with the left given to the sidebar and the right to the plugin bar—**so the sidebar and plugin bar now extend all the way
down to the window bottom**, while the tab bar/status bar stop in the middle section between them. Three things change accordingly:

- `.app` is still a vertical flex (zen-top → app-body → …), **but the bottom two are no longer its children**,
but rather the **last two** children of `.app-main` (passed in `App.tsx` as the "bottom" slot to `EditorArea`,
see §2.4). ⚠️ The nodes are created in `App.tsx` and drawn in `<main>` of `EditorArea`—because
`<main>` (with `data-review` and the hover-word-lookup ref) is drawn by `EditorArea`, and whoever draws `<main>`
is the one entitled to insert children into it.
- **The two focus-mode CSS rules still work**: `.app[data-zen="true"] .tabbar/.statusbar { display: none }`
is a **descendant** selector; children that moved position are still descendants. ⚠️ But the `.app-main[data-review="true"] > …` group
(`styles/review.css`) uses **direct child** exclusion—the last two children are not in the exclusion list,
**so they still draw in preview mode**, which is intentional (preview is about the body, not hiding the bottom bar too).
- ⚠️ **The `border-top` direction of `.tabbar` has not changed**; above it is now the body; the border line does not need to change.
⚠️ But the **height of `.sidebar` / `.plugin-dock` is now determined by `app-body` down to the window bottom**,
and their own right border grows to the bottom accordingly—this is part of "looking like Typora", not a missed change.

---

## 2. Per-Control Table

### 2.1 Top Bar (`TopBar`) and Menu Bar

📌 **2026-10-25 top bar**: Adwaita toolbar container hard cap 28px, menu items 24px, menu font size 14px; colors continue to be determined by
the current theme's `--toolbar-*` variables, no hardcoded light/dark. The sidebar keeps the theme's own original surface,
right angles, and separation method, without adding extra overlay shadows.

⚠️ **Starting 2026-09-23 the top bar has only three things left**: the brand text, the menu bar, and the rightmost "Plugins" toggle.
The original four buttons (New/Open/Open Folder/Save) **were all deleted**—they are now all in the "File" menu,
one entry in only one place, not keeping a copy in two places (with two copies, one will inevitably rot first).

| Control | Copy | Callback → Final Action | Current Status |
|---|---|---|---|
| Brand | `Nota` | None | Plain text |
| Menu bar | Seven columns | See §2.1b | ✅ Drawn, can open/close |
| Button (rightmost) | Plugins | `setDockOpen(v => !v)`—**pure frontend, does not go through backend** | ✅ Measured: on→off, body area width fills in accordingly. ⚠️ State **is not persisted**, restart returns to default (**off**, see the two `boolean` defaults in §2.5). `title` switches between "Collapse plugin bar" / "Expand plugin bar" with state |

### 2.1b Menu Bar (`ui/MenuBar.tsx` + `ui/commands.ts`)

**The skeleton is static, the state is derived.** Each column and item is listed in `MENUS` of `src/ui/commands.ts`
, **but it does not have a single `disabled` flag**. The criterion is:

```
App.tsx 的 menuHandlers 里有没有这个 id ──有──> 能点
                                        ──没有─> 灰
```

The reason for this rule is written in the `commands.ts` file header: **hand-written flags will inevitably rot**
(adding an implementation but forgetting to flip the flag, or flipping the flag when the implementation was long deleted—neither reports an error, they just make the interface lie).
Using "whether there is a handler" as the criterion makes inconsistency **impossible**: the interface will never claim a capability it cannot deliver.

**Command palette (2026-11-22).** `Ctrl+Shift+P` opens the shell command
palette. Results are derived from the same effective menu tree used by the
native and custom menu bars, so recent files, document themes, custom exporters,
and enabled extension commands appear automatically. Disabled commands remain
visible as unavailable entries. Search covers the localized title, menu path,
command id, and accelerator; Up/Down skip unavailable entries. Running a result
closes the palette and follows the existing `resolvePick` dispatcher. The old
Quick Open action remains available inside the palette but no longer owns the
global shortcut.

**What is built-in and clickable is exactly the ids present in `menuHandlers`, not one more.** The authoritative
set is the current `useCommandTable.ts` return object, not a hand-copied count
in this document. It excludes dynamic plugin entries (`__plugin:...`) and recent
files generated by `ui/recentMenu.ts`.
📌 **Starting 2026-09-24, also add the items declared by plugins** (`ui/pluginMenus.ts` synthesizes
`__plugin:<插件>:<命令>`, see the column below):

| Column | Clickable ids |
|---|---|
| File | `file.new` · `file.open` · `file.openFolder` · `file.reload` · **`file.rename` · `file.move`** (2026-09-27, `docs/10` §1 "File rename / move"—⚠️ **the only two in this column that actually change filenames on disk**, the rest change content) · `file.save` · `file.saveAs` · `file.close` · `file.preferences` · **`file.importDocx` · `file.importRtf` · `file.importLatex` · `file.importEpub` · `file.importOdt`** (2026-10-19, import converted to Markdown by Pandoc then creates a new unsaved document) · **`file.exportHtmlPlain` · `file.exportHtmlStyled` · `file.print`** (2026-09-24) |
| Edit | `edit.undo` · `edit.redo` · `edit.copyAsMarkdown` · **`edit.findReplace`** (2026-09-24) |
| Paragraph | `para.h1`…`para.h6` · `para.text` · `para.table` · `para.codeBlock` · `para.quote` · `para.ol` · `para.ul` · `para.task` · `para.hr` · **ten table items** (`para.tableRowAbove`…`para.tableAlignRight`, 2026-09-24) · **`para.footnote`** (2026-09-27, **no accelerator**—it touches two places at once and brings the cursor to the end of the document, it is the "go back and add a note after writing a paragraph" action, not on the fingers of the typing flow) · **`para.toc`** (2026-09-27, "Table of Contents (TOC)"; **no accelerator**. ⚠️ **Whether it lights up depends on whether the whole document has headings**—the criterion is `hasHeadings` of `command-state.ts` (the only criterion in this table that looks at the whole document, scanning only top level), not judged by the command itself: if judged in the command, the menu would be lit but clicking would do nothing. ⚠️ Clicking again = **update in place**, not insert a second copy) · **five GitHub Alerts under `para.alertMenu`** (the parent item only expands a submenu; all five child items have real handlers and support insertion in nested text blocks such as lists and quotes) |
| Format | `fmt.bold` · `fmt.italic` · `fmt.code` · `fmt.strike` · **`fmt.link` · `fmt.image` · `fmt.clear`** (2026-09-24) · `fmt.superscript` / `fmt.subscript` / `fmt.highlight` / `fmt.underline` (2026-09-27) · **`fmt.emoji`** (2026-09-27, **no accelerator**—picking a character is not worth occupying a global key binding) |
| View | `view.toggleSidebar` · `view.outline` · `view.fileTree` · `view.toggleDock` · **`view.toolbarAlways` · `view.toolbarHover` · `view.toolbarNever`** (starting 2026-09-25, the original `view.formatBar` was replaced with a three-level submenu) · `view.statusBar` · **`view.menuBar`** (added 2026-09-28, `Alt+M`—⚠️ **it is the only item in this column that "cannot be clicked after being hidden"**, so the key binding is not optional; for the reason see the appearance page row in §3 and the `ui/useChromeVisibility.ts` file header) · **`view.zoomIn` · `view.zoomOut` · `view.zoomReset`** (added 2026-09-27) · **`view.focusMode` · `view.typewriter`** · `view.fullscreen` · `view.modeWysiwyg` · `view.modeSource` |
| ⚠️ The **segmentation** of the View column (the line the user specifically requested on 2026-09-27, two items moved on 2026-10-04) | Above the line governs **"what is drawn on the shell"** (the sidebar family | plugin bar · formatting toolbar · **status bar · menu bar**), below the line governs **"how the body block is presented"** (three edit modes / read-only / focus / typewriter). ⚠️ **`view.statusBar` and `view.menuBar` were originally sandwiched between "Typewriter Mode" and "Fullscreen"** (i.e., in the lower section), and were moved up on 2026-10-04 item 49—the reason and that test (`tests/bar-close.test.ts` group three) are written in the comment at `ui/commands.ts`. ⚠️ **Before adding anything to this column, think clearly about which group it belongs to**: if inserted on the wrong side, that line becomes a meaningless horizontal bar |
| Theme | **Dynamic**, does not go through `menuHandlers`: **document themes** (Adwaita light/dark built into the installer + those in the user directory) + "No theme (built-in)" + "Open theme folder…" |
| **Plugins** | **Dynamic** (2026-09-24): menu items declared by plugins, ids are synthesized `__plugin:<插件>:<命令>`. ⚠️ **When there is not a single plugin menu item, this column does not exist at all** (no empty "Plugins" column appears) |

📌 **Full audit of menu leaves (2026-10-31)**: `tests/menu-features.test.ts` traverses **125 static leaves** plus three dynamic routes: recent files, document themes, and plugins; each one must have its own command handler, and contexts where it cannot be done must be greyed out, not lit and silently returning. Nested block insertion for GitHub Alerts additionally has `tests/github-alert-edit.test.ts` real-state tests and windowed re-verification.
| About | `about.about` |

The last column is changed to "About", keeping only "About Nota". The standalone help page, the `F1` entry,
`help.html`, the help window command, and the install help button in the Pandoc panel have all been deleted; the plugin bar
is still inserted before "About". The Pandoc missing panel keeps the detection info, re-check, and "Try anyway".

#### The "Plugins" column (2026-09-24, `docs/07` item 42)

Position is **fixed before "About"**: the last column is "about this application", which by convention stays at the end.
(When "About" cannot be found, append at the end—**do not silently drop it**; a menu column vanishing into thin air is much harder to diagnose than a wrong position.)

⚠️ **Why not insert into the existing columns**: `register_menu` accepts a `menu` field,
but **currently only `plugins` is recognized**. Once the act of inserting two third-party entries into "File" is done,
users cannot tell which items are Nota's own and which were stuffed in by plugins—when a problem occurs, they do not even know "who to go to".
⚠️ Entries written with other `menu` values **are not silently dropped**: they still appear in this column, with the label followed by
"(wants to attach to the 'X' column, not yet supported)", and they are **greyed out**.

⚠️ **The shortcut collision criterion is first-come-first-served** (`accel.ts::buildAccelIndex`),
and the plugin column is assembled **after all built-in columns**, so **built-in shortcuts always win**.
On collision `console.warn` makes a sound, no error, no crash—`docs/13` §8.3.

⚠️ **Plugin menu items and built-in items go through the same chain** (`resolvePick` → `menuHandlers[id]`),
**no separate branch is opened for plugins**. So the "grey or not" criterion is the same for both sides:
whether this id exists in `menuHandlers`.

⚠️ **The "ask before clicking" of plugin menu items shares one implementation with the panel button**
(`ui/plugin-prompt.ts::问参数`): if the user cancels ⇒ **the command is not called at all**,
not "call with an empty argument" (that would make git receive an empty commit message). See §2.6d.

⚠️ **"Cut/Copy/Paste/Select All" are not in this table**: they are handed to the WebView native handling,
wiring them up ourselves would only break the system clipboard behavior.

⚠️ **Starting 2026-09-28 the "Paste" side has an extra layer of its own interception** (`src/editor/paste.ts`, see
`docs/05` §4.19)—**it is not a command and does not go into this table**, but rather in ProseMirror's
`handlePaste` first asks, **before** `@milkdown/plugin-clipboard`: is the clipboard
a URL / a chunk of HTML / a chunk of code? ⚠️ **Order is everything here** (the PM asks in plugin order
`handlePaste`, and the first one to return `true` wins, while that upstream one **always** returns `true`) —
the upstream behavior of "paste Markdown source → rich text" is **left exactly as it was, untouched**.

⚠️ **In the same column, as of 2026-09-25 only "Image…" and "Other formats…" are greyed out**, `menuHandlers`
has no key for them — **this is not an omission**: images need a raster renderer (pandoc can't provide one), and the "Other formats…" entry
is not decided yet. PDF / Word / ODT / RTF / LaTeX / Epub / OPML — **those seven are already wired up** — using the system's
pandoc (probe first when clicked, see §2.6e and `ui/useExport.ts`); Nota neither embeds it nor downloads it.
⚠️ The print entry **is not "print inside the app"**: it is "export the styled copy + hand it to the system default program to open",
and the prompt spells out both steps. See §6 and `docs/10` §3.

⚠️ **`fmt.clear` and the ten table entries give "no response" in source mode**
(`runCommand` returns `false`): CodeMirror has no document tree there, so these can't be done,
and `App.tsx` toasts "this operation is not available in the current editing mode" instead of silently doing nothing.
⚠️ **`fmt.link` used to be on this list too, but is not as of 2026-10-07**: the source-mode side gained
two `case`, `linkSet` / `linkRemove` (writing `[名称](地址)` / removing that pair of brackets),
which call **the same set of pure functions** as WYSIWYG (`editor/link-edit.ts`).
**"Grey" and "clicking does nothing" are two different things**: the former means "this feature isn't built", the latter means
"this feature can't be done on the other pathway" — the menu item is lit in both modes,
because it works on **at least one** pathway.
⚠️ `disabledCommands` has one more criterion: an entry marked `needsDoc` with no active document is **also grey**.
⚠️ And there is a **third criterion** (added 2026-09-24, in the `光标条件` table of `ui/useMenus.ts`):
"is the cursor in a suitable position at this moment" — the ten table entries require `commandState.inTable`,
`fmt.clear` requires `hasSelection`. ⚠️ It **only takes effect in `commandState !== null`**
(source mode can't read cursor state, and greying the menu with a guessed value is worse than not greying it).

✅ **The shortcut table is exactly the `accel` column of this table** (as of 2026-09-23): `ui/accel.ts`'s
`buildAccelIndex(MENUS)` iterates it into a `键位签名 → 命令 id` table, and `App.tsx`'s
`keydown` only does table lookups. **There is no second table** — this is why all of §4 was rewritten.

⚠️ **"Theme" is the only dynamic column** (`MenuSpec.dynamic === "themes"`): the entries come from
`nota_doc_themes()`, whatever the user drops into the theme directory is what's there, and it can't be copied into a static table.
**This column holds only document themes; none of them can change the shell** — the line the user drew on 2026-09-23,
see §3.3 for details. Built-in themes the user has overridden are marked "（已自定义）" after the name.

⚠️ **Close the popup with `mousedown`, not `click`**: `click` waits for the mouse button to come up, and during that interval
the popup is still open, which looks like "I clicked once and it didn't close". This has the same origin as `ConfirmDialog`.

⚠️ **"Opened by clicking" and "switched to by hovering" are not the same thing (BUG-17, fixed 2026-09-25)**:
📌 **2026-10-19: top-level menus changed to strict click-to-toggle.** When "File" is already open, moving the mouse to
"Edit" only moves the pointer; the original menu stays open; you must click "Edit" to switch. This was corrected per CDE
real-machine behavior, and the earlier hover-to-switch-column logic has been removed.
Now **only "opened by clicking" is closed by clicking**, and a click on one switched to by hovering / arrow keys counts as **confirmation**.
⚠️ The criterion is a two-frame pixel diff; the recipe is in `docs/06` §5.18.

📌 **2026-10-19: menu operation logic aligned with Motif.**

- `F10` enters the menu bar; pressing it again exits. Once inside, use `←` / `→` (and `Home` / `End`)
to move between top-level columns, and `↓` / Enter / Space to open the current column. F10 itself does not pop up a menu directly,
consistent with the default `<KeyUp>F10` accelerator of Motif `XmCreateMenuBar`.
- When the pointer leaves the popup, lands on a greyed item or a separator, the previous armed highlight is cleared immediately; no
stale selected row is left "still sunken after the mouse has long left".
- In a submenu, pressing `Esc` only `popdownOne`: first collapse the current submenu and return focus to the parent item; press again
to collapse the whole menu chain. `Tab` still leaves the entire chain.
- While a menu is open, moving the mouse to another top-level column **does not steal the current column's armed appearance**; that only moves the pointer,
and a click is what switches columns.

📌 **2026-10-19: toolbar code-block button and CDE About-window font.** The code-block button is now a visible
toggle: when the cursor is not in a code block it turns into one; when already in a code block it reverts to a normal paragraph. In the old implementation, the second
click made upstream `createCodeBlockCommand` return `false`, so the button looked clickable but nothing changed.
Under the CDE theme, the About window, version number, mnemonics, tables and subpage body text uniformly use a 16px native bitmap grid;
`0.85/0.9em` would leave the EBDT font without a matching strike and fall back to a smoothed system font. The About window's trailing
`›/↗` is also changed to a CSS hard-edged arrow, no longer relying on a fallback character.

✅ **`accel` is both a hint and a real binding** (as of 2026-09-23). The sentence above used to be true,
now it's the other way around: `accel` is the single source of truth, and `App.tsx` dispatches according to it. Getting `accel` wrong
therefore produces this symptom — **the key shown on the menu doesn't work, and another key starts doing the job**.
This is why it must warn at build time (duplicate keybindings and spellings muda can't recognize are both `console.warn`).

⚠️ **The boundary of `isOutsideEditor`: it only recognizes "outside the body"** (2026-09-26, a by-product of the BUG-37 visual inspection).
The criterion is `el.closest(".editor-pane") ? false : …` — **the `Ctrl+A` inside the editor is not its concern**, and the menu table has **no `Ctrl+A` at all** (only the undo/redo/cut/copy/paste family).
⚠️ Don't casually change it to "`input`/`textarea` inside the editor also count as outside": **that would also break `Ctrl+S` in the source box** (edit in the formula source box and press save — the status bar stays at "modified" and nothing on disk changes; tested and reverted the same day). ⚠️ That is a 2026-09-24 field record: **the criterion hasn't changed a single character, but as of 2026-09-30 the "modified" dot is drawn on the tab** (`.tab-dot`), no longer in the status bar (§2.5)

### 2.1c Menu bar rendering (custom-drawn by default, switchable to system) — as of 2026-09-23

**Nota's custom-drawn menu is used by default**, ensuring a consistent look across all three platforms; "Appearance → Show menu bar → Menu bar style"
can switch to the system native one instantly. System mode uses the top-of-screen menu on macOS, and on Windows/Linux hands it to the window
system/GTK; if creation fails it automatically falls back to custom drawing. As of 2026-10-24, it has been confirmed on a real Linux/GTK window that the native menu
can mount, expand, dispatch commands, and switch back to custom drawing.

📌 **2026-11-08 Windows code-block geometry fix:** language picker keeps the
CSS bottom anchor as a fallback, but its final `top` is measured from
`pre.getBoundingClientRect()` relative to the real `offsetParent` after render.
Resize, scroll and editor updates reschedule measurement. Chromium E2E verifies
the picker's top stays within 1.5px of the code block's painted bottom edge.

📌 **2026-12-12 expanded-window renderer override removed:** the frontend no
longer reads `isMaximized()` and never swaps a saved system menu for the Nota
bar. `menu_renderer` applies unchanged in normal, maximized and full-screen
windows. `zenChromeActive` keeps collapsing the shell for focus mode and full
screen, and the `Appearance` page no longer contains the force switch.

```text
MENUS (唯一真源，和上面同一份)
  └─ buildNativeTree(MENUS, disabled, checks, themes, currentTheme)   ui/nativeMenu.ts
       └─ api.nativeMenu.apply(nodes) → nota_native_menu_apply        bridge/ipc.ts
            └─ native_menu.rs::apply() → AppHandle::set_menu
                 └─ 点了 → on_menu_event → emit("nota:native-menu", id)
                      → App.tsx 订阅 → resolvePick(id) → menuHandlers[id]
```

⚠️ **`apply()` returns `Ok(false)` when native menu creation fails, not an error**. The frontend uses this return value
to decide whether to hide the custom-drawn menu bar (`TopBar`'s `hideMenuBar`) — **only hide when the backend says it really mounted
successfully**. So if mounting ever fails on any platform, it degrades to the custom-drawn menu rather than "no menu at all".

⚠️ **macOS: the same payload must not be `set_menu` again** (2026-11-23). `AppHandle::set_menu`
tears down the currently open system menu. A cursor/`commandState` jitter makes `disabledCommands`
**a new `Set` identity**, the effect runs again — and if the tree's enabled/checked **content hasn't changed** but it still
`apply`, the top-bar File flashes open and closed and can't be clicked into. `ui/nativeMenu.ts::nativeMenuPayloadKey`
plus the skip against the last successful fingerprint in `ui/useMenus.ts` (with a short debounce) pins this down; the unit test is in
`tests/menu-features.test.ts`。

⚠️ **The code uses `cfg!`, not `#[cfg]`**, so this code still passes type checking on Linux too.
Otherwise, macOS-only code would **never have been compiled** on the dev machine —
and then blow up with a pile of errors all at once on packaging day.

⚠️ **Greyed-out menu items never carry shortcuts** (`leaf_accel()` returns `None` for disabled items).
This isn't laziness: **AppKit includes even disabled items in shortcut matching**, so a greyed `⌘C` will
eat the system copy, and a greyed `⌥↑/⌥↓` will eat paragraph navigation. This has actually happened.

⚠️ **Native menu ids use the same set of strings as the custom-drawn menu** (like `file.save`),
so `resolvePick(id)` works for both — **the native one does not start a separate set of ids**.

⚠️ **Native menu text is translated "at the moment of pushing"** (added 2026-09-26). `ui/nativeMenu.ts` is a set of
**pure functions, not a component**, so it uses the **module-level** `t`: the menu tree is built once in the `ui/useMenus.ts` effect
and pushed via `api.nativeMenu.apply()`, **and is fixed once built** — changing the language won't re-push it on its own.
That debt is settled on **dependencies**: `use语言()` was added to the dependencies of the effect that pushes the menu (in `i18n/index.ts`
that "**treat language as a dependency**" hook; it and `useT()` are two different things — the former doesn't draw text, it only makes the effect re-run,
the latter is for "needing to draw text" and does the subscription along the way). Today the language still requires a **restart** to take effect, so this dependency **at this moment**
makes no observable difference; what it guards against is **hot-switching the language in the future**: the symptom of missing it is "the window has already switched language, but the native menu bar is still in
the old language", and nobody would think to check the dependency array in a place like that.

### 2.1d Context menu (`ui/ContextMenu.tsx`) — **fully taken over** as of 2026-10-04

**The menu that needs changing is not one we draw.** The one that pops up when you right-click anywhere
`Cut / Copy / Paste / Paste As Plain Text / Delete / Select All / Insert Emoji /
Font ▸ / Insert Unicode Control Character ▸ / Inspect Element` is **WebKitGTK's own**:
the text comes from WebKit's gettext catalog and is determined by the **process locale**, having
**nothing whatsoever to do** with Nota's own language setting (`src/i18n/`). ⚠️ **Setting the UI language to Chinese will not make the native menu Chinese** —
this is written here so nobody investigates in that direction next time. The only way to make it Chinese is: **intercept it entirely and draw it ourselves**.

The repo has long had a precedent for **being able to intercept** this (`ui/TabBar.tsx`'s `onContextMenu`, whose comment reads verbatim
"if not intercepted, WebKitGTK will pop up its own default menu"), and this batch merely generalizes that approach to the whole app.

**Routing: one listener, four tiers** (the criterion is in `ui/context-menu.ts::判落点`, **pure functions, no React import**)

| Tier | Criterion | Behavior |
|---|---|---|
| **No popup** | Lands somewhere **already claimed** (currently only the tab bar, where `TabBar` handles right-click itself in the bubbling phase) | ⚠️ **Neither `preventDefault` nor draw a menu** — the listener is on the **capture phase** and TabBar is on the **bubbling phase**; capture runs first, so intercepting starves it, and the user sees "right-clicking a tab produces nothing" |
| **Input field** | Target is `input` / `textarea` | Short menu: Undo / Redo / ─ / Cut / Copy / Paste / ─ / Select All (**plain text rows, no icons**) |
| **Editor** | Target is inside `.editor-pane` (including `.ProseMirror` / `.cm-editor`) | Full menu (see below) |
| **Shell** | Everything else (plugin bar, panel blank areas…) | **Intercept only, no popup**; the sidebar file page is the exception, received by `Sidebar.tsx`'s own context menu |

⚠️ **The sidebar file page** has a local context menu, redone on 2026-10-25 following Typora as an action popup: title row + close button at top right; the file operation group includes New File, New Folder, Search, Open Folder, Refresh; below that an icon group toggles list/tree; then the current directory with Copy Path and Open File Location. **Right-clicking the empty file page still works when no workspace is open**: New Document and Open Folder are available, while the workspace-only New Folder, Search and Refresh are greyed out. `SidebarContextMenu.tsx` is responsible for this tree, and the menu body, submenus and it uniformly use `--radius-sm` rounded corners.

⚠️ **`输入框` must come before `编辑器`**, and not arbitrarily: **the formula source box / chart source box /
code-block language box are all `input` / `textarea` inside `.editor-pane`** — reversed, they fall into the editor tier
and get a menu related to the body text (`docs/02`'s `ui/accel.ts` is the same pitfall, hit on 2026-09-26).

⚠️ **The difference between `不弹` and "Shell" is "who is responsible for intercepting"**: Shell is intercepted by us, just not drawn; `不弹` is where we
**don't even intercept**, leaving it to the original handler. Both must exist and cannot be merged.

**What the editor tier looks like** (following the Typora reference, but only including actions Nota **actually has**)

```text
┌──────────────────────────────────┐
│  ✂  ⧉  📋  🗑      ← 剪切 复制 粘贴 删除
│  复制为                          ▸ │  → Markdown / 纯文本 / HTML
├──────────────────────────────────┤
│  B  I  </>  🔗     ← 加粗 斜体 行内代码 链接
│  ❝  •≡  1≡   ☑     ← 引用 无序 有序 任务
├──────────────────────────────────┤
│  段落                            ▸ │  → H1..H6 / 正文 / 引用 / 三种列表 / 代码块
│  插入                            ▸ │  → 表格 图片 链接 公式块 代码块 分割线 脚注 目录 Emoji
└──────────────────────────────────┘
```

- **The icon row is not a separate set**: it reads the **module-private** `按钮` table of `ui/FormatBar.tsx`
(so icons, glyphs and **lit state** are identical to the toolbar — the B is lit when the cursor is in bold).
⚠️ **Only read its `icon` / `按钮亮着` / `字形类` / `提示`**, **never read `cmd`**: `cmd` is
the `onCommand` → `EditorCommand` path, and `menuHandlers` used here are **two different paths**,
mixing them means "clicking does nothing".
- **Grey state is supplied from outside** (`disabledCommands`, the same one as the menu bar) — the menu itself **does not judge a second time**:
judging twice will inevitably disagree one day.
- **All ids of the two submenus "Paragraph" / "Insert" are already in `MENUS`**, with no new commands.
⚠️ The repo has **no "Insert" top-level menu**; that one is a **combination unique to the context menu**, and being unaligned with the menu bar is intentional.
- **Dev mode adds one more "Developer Tools"** (when `import.meta.env.DEV` is true) — the native menu's
`Inspect Element` is intercepted by us, so a door must be left for development. **This entry does not exist in release builds.**

**The input-field tier** (`ui/ContextMenu.tsx::落到输入框`): Undo/Redo/Select All use the input field's own
`document.execCommand("undo"/"redo"/"selectAll")` (they are standard behavior on input fields, with no substitute);
Copy/Cut go through `src/editor/code-block.ts`'s `写剪贴板()` — ⚠️ **the only path in the whole repo that writes the clipboard,
do not write a third one** (its own header comment says "two paths each writing their own copy is the same action with two results");
⚠️ **Cut writes to the clipboard first and deletes only after success**, and the order is never reversed — otherwise, if the clipboard path fails,
**the user's content is gone**. When paste can't read the clipboard, it **degrades to the prompt "Please press Ctrl+V"** (reusing `useClipboard`'s
wording, not inventing a second sentence).

⚠️ **The input-field tier gets a different grey list from the other tiers** (`ui/context-menu.ts::这一档的灰`, a defect caught by
window inspection on 2026-10-04): the menu bar's `disabledCommands` (`ui/useMenus.ts`) criterion is "is this entry
in the command table", while the six input-field entries **don't go through the command table at all** — they live in `ContextMenu.tsx::落到输入框`.
Two rulers measuring two things, and the consequence of stacking them is that **`edit.select` (Select All) is drawn grey**, even though it clearly has an implementation and is clickable
(it is **by design** not wired into the command table: Select All in the editing area goes through ProseMirror's native one). ⚠️ The keyboard is affected too —
`findEdgeEnabled` skips greyed items, so `End` lands on the second-to-last item `Paste`.
**So the input-field tier greys out nothing, and the other three tiers pass that list through as-is.**
📌 **2026-10-07: `edit.select` became a submenu parent in the Edit menu** (Select Current Line/Word/Sentence + Delete Current Word, those four entries),
while the input-field tier still wants **the Select All entry**. So `ui/context-menu.ts::条目行` gained a third parameter
**`摊平`** — strip the submenu shell and keep only the parent item's own entry (`条目行(输入框条目, "输入框", true)`).
⚠️ The consequence of not flattening is **not an error**: right-clicking the input box pops out a layer of **editor-area commands** such as "select current word",
and clicking anything does nothing (those four handlers only recognize the editor area). ⚠️ What gets flattened is **structure, not names**:
labels and ids are still taken from `MENUS`.
⚠️ The same reasoning has a second case, just not hit yet: the `edit.undo` / `edit.copy` family carries `needsDoc`,
**when no document is open the whole family is grayed out** — yet at that time the input boxes in the settings panel still open and should still be undoable.

⚠️ **One of the three `execCommand` in the input-box tier can destroy the document, so a guard was added** (measured with the window open the same day):
letting "Select All" land in the code block's language search box **selects the entire body text in blue** — one more keystroke then replaces the whole document.
The root cause is that focus was not returned at that moment (see the next line: the language selector unmounts the input box), so `execCommand` acts on
somewhere else. The fix is for `ui/ContextMenu.tsx::还焦` to **return a boolean**; `undo` / `redo` / `select` / cut /
paste **ask this first, and do nothing if focus was not returned**. ⚠️ This is a **guard**, not a new fallback: in the normal case not a single character changes.

**Keyboard path**: ↑↓ moves between rows (`ui/useMenuRovingFocus.ts`, linear roaming);
**a whole row of icons counts as one landing point**, ←→ within a row moves across cells (`行内下一格`, **no wrap-around**), Home/End go to the ends;
Enter executes, Esc closes, ← goes back to the previous submenu level. ⚠️ Why this detour: that hook is **linear**
and cannot fit "four per row, ←→ moving within a row". Submenus have only **one level**, consistent with `MenuPopup`.

⚠️ **While the menu is open, the code block's language selector must yield** (the line at the top of `editor/lang-picker.ts::全局按键`
`document.querySelector("[data-context-menu]")`, measured with the window open on 2026-10-04): that selector's key listener
is attached at **`document`'s capture phase**, so it receives keys **before** the menu layer (React, listening on the root container, **bubble** phase),
and two consequences were measured — `Enter` is taken by it first (which also unmounts the input box, connecting to the "destroys the document" consequence above),
`Esc` **closes both the selector and the menu** (the user thinks only the top layer was closed).
⚠️ `[data-context-menu]` is the unified marker for "this belongs to the context-menu overlay set" (`ui/useModalTrap.ts`
recognizes it too): the main body and the submenus portaled out each carry one.

⚠️ **"The shell only intercepts, never pops up" was explicitly chosen by the user on 2026-10-04** (the other two options were "pop up a minimal menu mostly grayed out"
and "also do file-tree rename/delete"). **The cost, stated honestly: right-clicking the sidebar does "nothing happens".**
This is not an omission — those positions **currently have no right-click action** to offer; the file-tree family is another feature
(`docs/07` item 77).

⛔ **Explicitly not done in this batch**: **"Paste as Plain Text"** (Typora has it in that column; Nota does not have this capability —
`ui/useClipboard.ts` can only read/write text/HTML). Better to omit it than to include one that is always grayed out.
📌 **Added 2026-10-07**: this item **was done** (`edit.pastePlain`, `Ctrl+Shift+V`, that row in the Edit menu).
⚠️ In implementation it goes through the **same path** as `edit.paste` (`剪贴板.粘贴()`) — because this app's paste only ever inserts plain text anyway
(Milkdown's clipboard plugin has no `clipboardParser`); back then "does not have this capability" meant **cannot distinguish** the two kinds of paste.
This item is kept because that key is muscle memory. ⚠️ On WebKitGTK it pops up "the system does not allow reading the clipboard from the menu,
please press Ctrl+V to paste" — that is the environment having revoked `navigator.clipboard.readText()`'s permission,
**not this item being unimplemented** (the write-clipboard path works; see `docs/06` §5.55 for the actual test).

📌 **A counter-evidence visual check for each of the three tiers (right-click input box / right-click sidebar / right-click tab) was shot on 2026-10-04 itself**,
the actual-shot ledger (including the six defects caught and fixed with the window open, the item-by-item results of the four `execCommand`, and the **still-unmeasured**
section) is in `docs/06` §5.54. ⚠️ **What is unmeasured must not be treated as verified**.

### 2.1e The **frontmost segment** that appears when right-clicking a misspelled word (2026-10-11)

```
┌──────────────────────────────────┐
│  hello                           │  ← 建议（`nota_spell_suggest` 现拉的，0~N 条）
│  ──────────────────────────────  │
│  Add to dictionary               │  ← 落盘：`dictionaries/user-words.txt`
│  Ignore                          │  ← 只在本次运行里有效
│  ──────────────────────────────  │
│  ✂  ⧉  📋  ⊗                     │  ← 下面是原来那一份，一个字没动
│  Copy As                        ▸│
│  …                               │
└──────────────────────────────────┘
```

**The criterion is the class name on the DOM, not a callback from the editor side**: the wavy underline is
`Decoration.inline(…, { class: "nota-spell-error" })`（`editor/spell-check.ts`），
rendered by ProseMirror as a real `<span>`, so `ContextMenu.tsx`'s line
`el.closest(".nota-spell-error")` recognizes it. ⚠️ The callback route **does not work** here:
this listener is attached at the **window capture phase**, running before any listener on the editor DOM — the menu is already fully open
before the editor side wakes up. ⚠️ There is also a more fundamental reason: the ids of those commands on the menu are **created on the spot**
(`spell.replace:2` means "the 2nd item in that column of suggestions at this moment"), which **cannot go into `MENUS`**
(that table's shape is `id → () => void`, which cannot express "which word").

⚠️ **Among the three actions, one pair must be kept separate**: "Add to dictionary" writes to disk and counts as correct from then on; "Ignore" is valid only for this run
(reopening the app marks it again). If merged, whichever one the user clicks is a **guess**, and both directions are hard to self-check —
"I clearly ignored it, why is it marked again" / "I said this word is correct, why is it marked again in another document".

⚠️ **The two action names are translated by the caller and passed in** (`t("Add to dictionary")` is written in `ContextMenu.tsx`
), while **the suggestion items are used as-is, without `t()`**: those are real words looked up from the dictionary, not copy — some day a
suggestion happens to equal a piece of UI text (a real word like `Ignore` can absolutely exist), and running it through translation would turn it into something else.

⚠️ **Suggestions arrive asynchronously** (one IPC round trip + one dictionary lookup): the menu is first drawn in the "no suggestions" version
(the two actions are clickable **immediately**), and the frontmost segment is filled in after they arrive. ⚠️ The user may close it in between,
so that `setState` must check "is the scene still there".

⚠️ The misspelled word itself **is not drawn** (the menu pops up right on top of it), and **no blank space is drawn when there are no suggestions**
(an empty bottom looks broken). These two criteria are in the "Spelling" group of `tests/context-menu.test.ts`.

### 2.2 Sidebar (`Sidebar`)

| Control | Copy | Callback → final action | Current status |
|---|---|---|---|
| **The 220ms open/close** (2026-11-28) | No new control — it is the collapse/expand action itself | `sidebarOpen` / `dockOpen` write to the data attribute of `.app-body`; `.app-main` yields the width only once, and after the left/right columns are absolutely positioned, `transform: translate3d(...)` slides them in and out on the compositing layer, no longer changing `width` or `margin` frame by frame | ✅ Changed to compositing-layer animation after user feedback of insufficient frame rate on open/close. When the left column is collapsed it keeps its full width and only translates out of the viewport; Tab and screen readers are still blocked by `inert`; ⚠️ **dragging the handle still has no animation** (`transition: none` in `body.resizing-col`, follows the pointer pixel by pixel); ⚠️ not played under `prefers-reduced-motion`. `tests/panel-motion.test.ts` pins down "do not animate width" |
| **Navigation layer rework** (2026-10-23) | File page bottom bar: + / workspace name / ⋮ / list-tree toggle | Click to switch views; the ⋮ menu offers new, open folder, refresh | Flat list by default, tree view still retained. The current file uses a full-row light-background selected state in both views, and the outline marks the current section following the body selection. Sidebar surface, corner radius and shadow are fully handed back to theme variables; the program default is still the original edge-flush square-cornered bar |
| Tab | Files | `setTab("tree")` (**only changes local state**, does not go through the backend) | ✅ Default page |
| Tab | Outline | `setTab("outline")` | ✅ Works (content is read-only) |
| File list · file | Type icon + file name + parent directory | `onOpenFile(combinePath(workspace, path))`; subdirectories are read in batches by `loadDir()` and expanded into the same flat list | Default view. Root-level files appear first, deeper files are filled in afterwards; at most 512 directories are read, and when reading fails or the cap is hit, a notice at the bottom says the list is incomplete. 📌 2026-11-01: Markdown / code / image / document / unknown files have different icons; binary suffixes do not read a summary, non-UTF-8 text reads the summary using the detected encoding. 📌 2026-12-06: tree and list rows use the shared `combinePath()`, so Windows drive/UNC roots keep `\` separators and do not produce `\\?\D:\folder/child.md`; the workspace command normalizes the root again on the host side |
| File page bottom bar · + | New document | `onNewFile()` → `newDoc()` | Permanent entry on the file page |
| File page bottom bar · ⋮ | More actions | Menu contains "New document", "Open folder…", "Refresh"; `Esc` or clicking outside the menu collapses it | Open folder reuses the callback of the button in the empty state; refresh re-reads the workspace |
| File page bottom bar · view button | No text, three horizontal lines toggle the indent form | Switches between the default list and the original file tree | Both share the current-path highlight; the view choice is sidebar session state and is not written to settings |
| File tree · file | File name | `onOpenFile(`${workspace}/${node.path}`)` → `openPath()` → `api.doc.open()` | ✅ **Opens on click** (`TreeNodeRow` of `Sidebar.tsx` has `onClick`); `title` shows the assembled absolute path. ⚠️ `docs/07` item 25 and the "file tree" row of `docs/10` §2 both say "clicking does not open / read-only display", **which does not match the code**, see §7 |
| File tree · directory | Directory name | `onToggleDir(path)`, on first expand `loadDir()` → `api.workspace.tree(dir, 1, 口径)` | ✅ **Expandable** (since 2026-09-24: fetches that level on demand, and the fetched child nodes are cached in `FileTree`'s local state, not written back to App's tree). ⚠️ If it cannot be read, red text is written under that row (`.tree-error`), **not silently turned into an "empty directory"**. ⚠️ **Since 2026-09-28 it carries the current criteria** (sort / filter / hidden files, `ui/tree-options.ts`); when the criteria change, `FileTree` uses the `口径键` effect to **clear the `kids` cache and re-fetch each still-open path** (keeping the expanded state) — without clearing, you get "the top level is sorted by the new rules but expanded directories are still in the old order" |
| File tree · empty state | "No folder opened yet. …" + "Open folder…" | Button → `onOpenFolder()` → the same `openFolder()` as "File → Open folder…" | ✅ Added 2026-09-24. **Before that this section had only one sentence and nothing clickable** — the UI told people to open a folder, but the path existed only in the menu |
| File tree · empty state | "File list is empty" | None | ✅ **2026-10-25 aligned with Typora**: not shown while the mouse is in the editor area; appears after moving into the sidebar |
| Outline · item | "▸" collapse triangle | `toggle(item.line)` (**only changes local state**) | ✅ 2026-09-24. It collapses "headings deeper than it", and `aria-expanded` follows along; while collapsed, the right side shows how many items are inside |
| Outline · item | Heading text | `onJump(item)` → `跳到标题({ line, index })` of `EditorPane` → `create.ts` / `source.ts` | ✅ **Wired up and fixed on 2026-09-25** (`docs/07` item 48). ⚠️ That cell previously said "not wired", **which was wrong** — the button was already `<button>` and the click was already dispatching a transaction; what was actually broken was **scrolling**: see the next paragraph. The landing point is that heading in the body, and in WYSIWYG the **heading lands at the top of the viewport** (consistent with VSCode / Typora) |
| Outline · empty state | "Outline content is empty" | None | ✅ **2026-10-25 aligned with Typora**: shares the same hover/keyboard-focus display rules as the file page empty state |
| **That handle on the right edge** | No copy, no icon — **it is just that edge** | `pointerdown` → `setPointerCapture`; `pointermove` interleaves one width write of `--sidebar-width` into `<html>`; `pointerup`/`pointercancel` → `onCommit(宽)` → `updateSettings({ appearance: { …appearance, sidebar_width: 宽 } })` | ✅ **Added 2026-09-30** (user's exact words "the right side of the sidebar can be dragged freely", against a Typora screenshot). ⚠️ The component is `ui/SidebarResizer.tsx` and **must be the last child of `.sidebar`**: it measures this column's left edge via `parentElement.getBoundingClientRect()`, and only measures accurately when placed after the scrollable `sidebar-body`. ⚠️ The width is clamped to **180~480**, with the clamping written in two places on the frontend (the handle itself + `applyTheme.ts` when reading settings), and **the Rust side does not validate the number** (hand-editing the settings file can produce 9999, see `docs/03` §5.6b). ⚠️ Those two places **must also both have the "fall back to 240 if not a number" safety net** (the `applyTheme` half was added on 2026-09-30; for the reason and consequence see the `--sidebar-width` paragraph below). ⚠️ **Nothing is persisted during dragging**; settings are written once on release — same origin as the `ui/useZoom.ts` rule "don't wear out the settings file on the hot path". ⚠️ **The hit area is only 6px wide**, and the 2px accent line only appears on hover/drag (`body.resizing-col` turns the cursor into `col-resize` and disables selection). ⚠️ **"It can be dragged" cannot be verified in a headless window** (no jsdom, pointer capture cannot be fabricated), so those three frames in §5.40 are the **only** evidence; the pure-function half (clamping the width, the three 240 same-value cases) is in `tests/sidebar-resize.test.ts` |

⚠️ **Between 2026-09-27 and 28 the tabs had a third one**: "**Document list**" (= recently opened files,
`Ctrl+Shift+2`, `docs/07` item 76). **Deleted by the user by name on 2026-09-28** ("**<文档列表> this column
can be deleted**"), so it is not in this table. Also deleted in the same batch: "View → Document List" in the menu,
that keybinding (`Ctrl+Shift+2`, left empty ever since), the three i18n keys and one set of styles that served only that page
(`.sidebar-list` / `.sidebar-item*`). ⚠️ **That list still exists** (the "File" menu submenu + the home page),
so what was deleted is the entry point, not the data—see the paragraph above §2.2 and the `ui/Sidebar.tsx` file header.

⚠️ **The pit where clicking the outline does not scroll (fixed 2026-09-25, `docs/07` item 48) deserves a separate note**,
because its symptoms look like "this feature was never built":

- **Symptom**: click a section in the outline, and the view does not move at all; **click the same section again immediately, and only then does it scroll over**.
- **Root cause**: ProseMirror's `EditorView.scrollToSelection()` does not use the position in the transaction to compute
coordinates; instead it first reads the **browser's current selection** (`selectionToDOM()`), and if that node is not in
the editor, it skips the whole thing. But at the moment the sidebar button is clicked, browser focus has already moved to the button,
so the `editorOwnsSelection()` starting with `selectionToDOM()` is false and it returns early—the DOM selection was never
written into the editor at all, and nothing that should have scrolled scrolled. **The reason clicking twice in a row works** is that the previous
`view.focus()` had already put the DOM selection back into the body text for it.
- **Fix**: do not look at the selection; scroll directly by DOM position (`src/editor/scroll-into-view.ts`).

⚠️ **Trackpad scroll accounting**: the editing area directly uses the `target` of `scroll` events to read the ratio, and coalesces consecutive events within the same animation frame into one; the positioning of the table floating bar also goes through the same one-frame coalescing. This way, when the trackpad produces hundreds of scroll events per second, not every event re-queries the scroll container, reads computed styles, or triggers a React positioning pass.
- ⚠️ **The same root cause also holds back find**: at the moment find is clicked, focus is in the find bar's **input box**,
so matches are always "selected but not scrolled to", which on long documents amounts to invisible results. Fixed together in the same batch.
- ⚠️ **The source mode side was never broken** (CodeMirror scrolls by line height itself and does not read the browser selection).
- For the verification method and coordinates, see `docs/06` §5.20.

⚠️ **The `key` prefix on the find bar (BUG-33 fixed 2026-09-25) is another one in the same batch that "looks like the feature was never built"**,
and the mechanism is worth recording in full, because **when it breaks it does not report an error, does not log, and does not crash**:

- **Symptom**: `Esc` closes the find bar, but the bar **is still drawn on screen** (it just loses the focus ring); pressing `Ctrl+H` again
stacks another one on top—toggle it a few times and you get a few bars. ⚠️ The previous version recorded this as "`Esc` cannot close the find bar",
fooled by this layer: **"closed but not erased" and "not closed" look the same on screen**.
- **Root cause**: the `main.app-main` layer has three slots (find bar / formatting toolbar / editing area),
and the find bar and the editing area **both write `key={activeDoc.id}`**—the same value. The middle slot defaults to `false`,
so React cannot match them **by position** and can only fall back to the **lookup by key value** path; and that `{键值 → fiber}`
is a **Map, where a key collision overwrites**: the overwritten old fiber is neither reused nor **deleted**,
so its DOM node stays in `.app-main` forever. **Each toggle leaks one node.**
⚠️ The biggest contrast: state, focus, and `clearFind()` **are all correct**—only the DOM was not erased.
- **Fix**: add a prefix to the find bar's key (`find-<id>`); it still resets on document change as before, but no longer collides with the editing area.
⚠️ **Sibling keys at the same level must be distinct from one another**; this is a hard React requirement, not a style preference; violating it produces **only
a warning in the development console**, and the packaged app has no devtools—so in this repo this rule
can only be guarded by code review and this page. The `App.tsx` line also says above it "do not omit the prefix".
- **Why it "could not be reproduced" at first**: following the original sequence of actions (`Ctrl+H` → type `丙7` → `Esc` →
switch to "source mode") twice in a row worked fine. **The real reproduction condition is simply "toggle more than twice"**—
each toggle leaks one node, so of course opening it only once shows nothing; and that earlier record happened to open it only once.
- **Criterion**: `Ctrl+H` → `Esc` for 3 rounds, capturing one frame at each step. Before the fix, "1st open" and "5th open"
differed by **137147** pixels; after the fix, "1st open" and "3rd open" differ by only **0.009**, and between two "close"s
it is a clean **0**. ⚠️ Control group: the "open" and "close" frames differ by **91941.7** pixels.
- For the run method and coordinates, see `docs/06` §5.20.

⚠️ **The "Plugins" page moved from this column to the right side on 2026-09-22** (`PluginDock`, see §2.2b).
This is not a casual change of position: **the left side is document navigation, the right side is the tool surface**, and the two have **different usage rhythms**—
navigation is something you keep looking at while writing, while tool panels are opened only occasionally. The user made the call on the same day; see `docs/10` §5.

### 2.2b Right-side plugin column (`PluginDock`)

| Control | Text | Callback → final action | Current status |
|---|---|---|---|
| Title | The name of the active page (the panel's `title`, or "Plugins") | None | ✅ |
| Close | "×" | `setDockOpen(false)`, **the entire `<aside>` is no longer rendered** | ✅ Tested in practice |
| **Tabs** | One per right-side panel + "Plugins" | Clicked → switch page (**only that page is drawn**) | ✅ **Since 2026-09-24 (user requirement: one extension occupies one page exclusively; two must not be open at the same time)**. ⚠️ **Since 2026-09-25 this column no longer contains built-in pages**: Slidev has been an ordinary plugin since that day and goes through `register_panel` (§2.8), and the hand-written page `@slidev` in `PluginDock` was deleted. **Acceptance criterion**: delete `plugins/slidev/`, and nothing related to it should remain in this column |
| **Live messages** | Any temporary `nota.ui.stream` text on the active panel | Releases characters smoothly, follows the bottom until the user scrolls up, offers "Back to latest", and keeps Markdown rendering in the same message surface | Generic across extensions; no AI-specific branch |
| **Formula result cells** | Computed table cells | Unselected results inherit the cell font, ink and painted background; selecting a formula cell hides the result overlay and reveals its source in the cell and `fx` bar. While editing a formula, clicking a cell inserts its reference and dragging inserts the selected range | Prevents size/color jumps, duplicate source text and manual reference typing |
| Panel · content | Determined by the plugin's `render` (see below) | Button clicked → `问参数` → `plugin.call` | ✅ **Real content since 2026-09-24** (`docs/07` item 15 settled). 📌 Previously this said "Panel content is not yet connected." |
| **Panel · text being generated** (`实时表`) | The text pushed over by the plugin (drawn as a `message`) | None (**not a button, it is content**) | ✅ **Added 2026-10-04** (`docs/07` item 58, "display while generating"). ⚠️ See the separate paragraph below |
| **Panel · view switch** | A four-corner expand icon at the right end of the active panel's title bar | Clicked → `nota_plugin_review_open` → the same panel spreads into the editing area; the "Sidebar" in the editing area's title bar switches it back | ✅ **Added 2026-10-31**. This is a **generic capability provided by the host**; the plugin does not need to register a second command itself; the graph menu defaults to the sidebar |
| Panel · no place to land | Panel name + the `location` it declares | None | ⚠️ Only appears when a panel declares a location other than `right`, and it is listed **on the "Plugins" page**. **Its reason for existing is "declared things do not silently disappear"** |
| Installed plugins · each item | Name / version / id / **origin + signature verification result** / description / error / capability chips | None | ✅ Since 2026-09-25, to the right of the `id` line there is "self-installed/built-in · verified/unknown signer/unsigned" (`来源说明()`) |
| Installed plugins · row buttons | "Disable"/"Enable", "Uninstall", "Trust" | `动作.启停` / `动作.卸` / `动作.信任` (implementation entirely in `ui/usePlugins.ts`) | ✅ **No longer read-only since 2026-09-25**. ⚠️ "Uninstall" is drawn only when `removable` (= installed by the user); "Trust" is drawn only when `signature === "unknown"` |
| "Install from file…" on the title row | Changes to "Installing…" only after installation | `动作.装`: opens the system file picker (falls back to the in-app UI on failure) → `plugin.install` → **re-fetches the manifest once** (does not read state, see below) → if the signer is unknown, **immediately** asks whether to trust it | ✅ 2026-09-25; since 2026-10-23 the picker prefers the system-native search, recent files, and bookmarks. ⚠️ The **fingerprint on that confirmation dialog is passed in by the caller** (`动作.信任(id, 指纹?)`): `plugins` is a snapshot of that render frame, and a just-installed plugin **is not in it yet**—it used to be looked up live here, so it always showed "(unknown)" (BUG-28, `docs/07`). ⚠️ The fingerprint string shown is **recomputed by the host from the public key in the package**, and is character-for-character identical to what the author side's `tools/pack-plugin.py --verify` reports (`docs/06` §5.16) |
| Installed plugins · empty state | "No plugins installed. Use 'Install from file…' above to install one." | None | ✅ |
| **Trust management** | Local trust store plus user-editable signer name, fingerprint, Rename and Forget actions | `action.renameTrust` stores a local display label; `action.revokeTrust` removes that fingerprint from `trusted-keys.toml` after confirmation | ✅ The package ships no trusted signers. New trust records start unnamed instead of copying an extension name or showing trust time; existing records can be renamed. Forgetting a signer changes affected extensions back to "Unknown signer" but does not uninstall them. |

⚠️ **After enable/disable / install/uninstall, `plugin.panels()` and `menus()` must be re-fetched**—
since 2026-09-25 **disabling is a real uninstall** (there is no Lua state), so that plugin's panels and menu items disappear from the manifest
together; `ui/usePlugins.ts::跑` folds "finish → re-fetch" into a single path, and all four actions go through it.

#### ⚠️ One page per tab: why not "stack them" (2026-09-24)

The user's exact words: "Each extension should occupy its own window… each extension on the right gets its own dedicated panel, and two extension panels
must not be open at the same time."

Before the change they were **drawn stacked** (in one column from top to bottom: the Git block, the AI block, sharing one scrollbar).
**That was not "styles not tuned properly"; it was the very fact of two things sharing one scrollbar that was wrong**: panels grow on their own
(one round of Q&A on the AI page is several screens), and the result of stacking is that the two contents squeeze each other out of view,
and what the user wants to see is often off screen.

The current rules:

- **A row of tabs at the top left** (`.dock-tabs`), one for each `location === "right"` panel,
plus one "Plugins" page (the installed-plugin list = for diagnostics). **Only one page is rendered at a time**;
- the tabs **are always there**, even if there is only one panel—they are the only clue that "there is something else here";
if hidden, the user would think this column is just called that name;
- ⚠️ **Pages that are not visible are not refreshed** (only the current page is pulled). At the instant of switching over, one pull happens on the spot,
and with a slow API there will be a brief flash of "Reading…". This is a **deliberate trade-off**: continuously pulling all pages in the background would mean that
panels the user does not open are also spending time (pulling the AI page is equivalent to re-running `render`).
The full rationale and cost are written in the header of the `PluginDock.tsx` file.
- Tabs are **not persisted** (reopening the app returns to the first page).

⚠️ **Text that is currently being generated (`实时表`) is deliberately not filtered by "current page"** — this item and the one above,
"Pages that are not visible are not refreshed", **look contradictory but are actually not the same thing**: `nota:plugin-panel` (invalidation signal)
is fed only to **the current page**; if it is lost, the next switch over will pull once on the spot; whereas what `nota:plugin-stream` delivers is
**the content itself**; once lost, it can never be retrieved again (it is not state, and there is no such thing as "pull it again next time").
Therefore it is stored by **plugin id** in a table; whoever comes is accepted, and it is drawn only on that page.
⚠️ In that table, **the cell is cleared when real content is successfully pulled** (`set实时表`) — that temporary text
ends here, and what remains on the panel is the real thing pulled back by `render`.

#### Panel content: the following content blocks

The plugin provides a `render` function in `register_panel`, and the host **calls it on demand and fetches immediately** (pulling once every time it is opened);
the frontend renders according to a whitelist (the complete field table is subject to `docs/13` §8.5, plus a `unknown` fallback):

| `kind` | Rendered as |
|---|---|
| `heading` | A small heading |
| `text` | A paragraph, colored by `tone` |
| `fields` | One "label → value" per line (`<dl>`) |
| `list` | A column with title / subtitle / badge |
| `buttons` | A row of buttons. `style` recognizes only `primary` / `danger` |
| `empty` | A line saying "no content" |
| `separator` | A separator line |
| `message` | One item in a Q&A (`from = user` left-aligned / `ai` right-aligned, preserving line breaks) — 2026-09-24 |
| `diff` | Addition/deletion comparison: `del` with a red background and `-`, `add` with a green background and `+` — 2026-09-24 |
| `input` | Input box + send key (Enter inserts a newline in multiline mode, Ctrl+Enter sends) — 2026-09-24 |
| `heatmap` | A **heatmap** with one cell per day — 2026-09-27, the long-term ledger of writing statistics. One column per week, starting from Monday; the last column is drawn up to the day `to` (drawing the future days that have not yet arrived as "0 words" would be fabricating data). ⚠️ The positions of the cells are computed in `ui/heatmap.ts`; this only draws them |
| `frame` | A `iframe` (`.panel-frame`) — **the only place in the entire repository that "embeds external content into the DOM"** — 2026-09-25. ⚠️ **The address is filled in by the host; the plugin cannot supply it** (`lua/api/devserver.rs::填_frame`): only `http://localhost:*` / `127.0.0.1` are recognized, the CSP entry `frame-src` pins it down, and the height is clamped between 120–2000. When `alive = false`, what is drawn is "this development server is no longer there" rather than a blank box |
| `graph` | A commit tree — 2026-09-26. **The only kind where "each end of a row is a clickable thing"**: on the left, clicking the screenshot line of `art` shows "what this commit changed"; on the right, clicking `text` selects it (select two → compare between the two). ⚠️ That is **a drawing, not a canvas**: the content is still entirely strings supplied by the plugin and escaped by React; when either `bond`/`pick` is missing, that end is drawn as **plain text** (not a grayed-out button — "this end has no action" is a normal state on the tree). The complete field table is in `docs/13` §8.5 |
| `network` | A **note relationship graph** — 2026-10-31. The host uses Canvas for force-directed layout, zooming, panning, node dragging, search, and adjacency highlighting; the plugin supplies only nodes and edges. Clicking a node that has `action` goes through ordinary plugin commands; the knowledge graph plugin then opens the document via `nota.fs.open`. ⚠️ The outer canvas layer uses a **fixed visible height** + `ResizeObserver` to update only the bitmap size; the CSS height must not be written the other way around, otherwise it forms a `ResizeObserver` feedback loop (in a real window this manifests as the entire graph going blank with continuous errors). ⚠️ `nodes` / `edges` each have an upper limit of 800; dangling edges and self-loops are discarded on the frontend |

| `chart` | A large number + a curve — 2026-09-26. **The only thing in the panel that moves**, redrawn every second following the heartbeat. ⚠️ The ticks are an **HTML overlay drawn on top**, not SVG text: the panel's SVG has `preserveAspectRatio="none"` written on it (it must be squashed to follow the column width), and the `<text>` inside it would be distorted along with it. ⚠️ The vertical ticks are derived on the frontend from the extremes of the points (`ui/chart-ticks.ts`); the horizontal ticks are supplied by the plugin (`xTicks`; if not written, there are none) — both are "marked at nonlinear positions, but each mark is the true value". ⚠️⚠️ **That row of ticks makes way for the vertical-axis sidebar via `--chart-gutter` (34px), and "making way" uses two different properties on the two axes**: the graph itself and the vertical-tick sidebar use `padding-left` (that sidebar is a `svg` child element of `static`), while **the row of horizontal ticks must use `margin-left`** — each of its steps is a `position:absolute`, and the containing block of an absolutely positioned element is the parent element's **padding box**; `left:0` falls on the **outer edge of the padding**, and `padding-left` has no effect on it at all. What was seen as-is when opening the window on 2026-09-27: the graph made way by 34px, the horizontal-axis labels did not, so the first label (`-4 秒`) was **a full sidebar width of 34px to the left** of the curve's starting point, the middle step (`at:50%`) was 17px to the left, and the last one was exactly right (it is anchored by `right`). After the fix, everything is aligned (numerical reconciliation is in `docs/06` §5.32). **When adding a new tick layer, choose the property according to this rule.** |
| `cards` | A series of **record cards** — 2026-10-04. The layout comes from two sports-watch "workout records" screenshots provided by the user: **one rounded box per record** (a round icon on the left + a large number + a line of small text), and the line below the box is the **summary**. ⚠️ The division of labor with `fields` is primary vs. secondary (one large number with one line of small text goes here; several peer-level readings go there); the division of labor with `share` is destination (this is drawn in the panel; that is an image that can be sent out). ⚠️ `points` and `chart` have the same shape, folded into a 36px-high **narrow curve** with **no ticks** (that height cannot fit them); fewer than two points are not drawn. ⚠️ `total` is not the sum of the individual entries (the intervals of the three records overlap each other); when `title` is empty, **that line of small heading is not drawn**, but the summary is still drawn. The complete field table is in `docs/13` §8.5 |
| `share` | A **1080×1350 International Typographic Style grid share image** — redone on 2026-10-31. Solid-color paper, accent color bar at the top, strict rule lines, oversized numbers, and three-column metrics; the author's avatar/name is at the top of the page, and an optional Nota official website QR code is at the bottom. Below the preview are, in order, avatar selection, author name, and the QR code toggle, and only then "Save as image" / "Copy to clipboard". ⚠️ The author identity is persisted by `ui/share-card-identity.ts` and synchronized to writing statistics and focus summaries; the avatar accepts only PNG/JPEG/WebP data URLs, and the QR code is loaded dynamically only when the user turns on the toggle. ⚠️ Drawing the card and rasterizing are still the same `shareCardSvg`; what you see in the preview is the exported image. ⚠️ The result **does not go through a toast but through an inline line**; the accent color still follows the user's theme color |

The avatar editing chain for the share image (2026-10-31):

| Control | Behavior | Criterion |
|---|---|---|
| Circular avatar button | Clicking opens the system file dialog, accepting only PNG / JPEG / WebP (≤ 8 MiB) | After selecting an image, it is **not replaced immediately**; it first enters the crop box |
| Crop box | A circular mask overlaid on a 320×320 square canvas; drag the image, use the slider, or use the scroll wheel to zoom 100–300%; displays "Circular crop · 512×512" and the approximate percentage of the original image | A default square image displays about 79%; at 100% of the original width and height, it means the circular area occupies about 78.5% of the original image |
| Use this crop | Generate a 512×512 JPEG data URL from the currently visible area, write it into the share identity | The preview and the final SVG use the same data URL |
| Creator | Edit the username directly, up to 48 characters | Write to localStorage, and the share image is still there the next time it is opened |
| Official website QR code | Off by default; only after it is turned on is `qrcode` dynamically loaded and drawn into the page footer | When off, do not request the module and do not draw the QR code |

⚠️ **For an unrecognized `kind`, faithfully draw a line saying "I don't recognize this kind of content block (kind = …)"**,
do not silently drop it—that is **a clue for plugin authors**. Likewise, **a button without `command` is drawn gray**
rather than disappearing ("a line is missing here").

⚠️ **`input` is "the only input control in the panel", and it is not a form**: one value at a time,
sending it = calling the `submit` command with parameter `{ [arg] = 输入 }`, **no different from a button** (only the value comes from the input box).
If you want one parameter, use `prompt` on the button (`docs/13` §8.3 / §8.5); if you want the user to speak in the conversation,
use `input` + `message` (that is how the AI panel is built).

📌 **2026-10-10: the AI panel was changed to the batch of modern chat dialogs, and the DSL gained three things** (the user: "Make it more modern,
like this" + "manage conversations with tabs, at the top"):
**① `tabs`** (the tabs at the top: click the text to switch, click the small × on the right to close, click the "+" at the end to create a new one);
**② `hero`** (the large line of text + small text in the empty state; this is how the opening screen of a modern chat dialog is drawn);
**③ `input.chips`** (the row of small buttons in the input card—preset shortcuts) + the send key changed to **a circular arrow**
(`submit_label` became its `title` / `aria-label`). ⚠️ At the same time `message` gained a `copy`:
**the copying is done by the host** (frontend `navigator.clipboard`); the plugin API set has no clipboard.
⚠️ The left/right sides of messages were also **swapped**: the user is on the right in a light-background bubble, the AI is on the left without a bubble (previously it was "write names on both sides,
both aligned left"—that was overturned by the user's "more modern" remark).

⚠️ **`diff` only draws, it does not understand formats**: the `nota-diff` contract lives in the host (`docs/13` §11),
and this frontend part is only responsible for drawing `op = "del"/"add"` in red and green. So "what a clicked button writes into the document"
**is the plugin's business**; the frontend does not participate.

⚠️ **Strings in the panel never reach HTML**: every block is named JSX, and strings given by the plugin only appear in
child node positions; attributes are only literals written by Nota itself. **There is no (and never should be)
`dangerouslySetInnerHTML` here**, so "a plugin stuffing `<script>` into the panel" is structurally impossible.

#### ⭐ The three "ways out" on the Git page (2026-09-26)—a template to copy

The user's requirement on 2026-09-26 was "the interface must allow git init. **Make sure it is fully operable via GUI**".
The way this sentence was implemented is worth copying by other plugins: **every "stuck" state on the panel must come with a button that moves it forward**,
rather than a blank area or a line saying "please go run it in the terminal…" (that is equivalent to cutting the feature in half).

| What state the panel is in right now | What is drawn | What that button does |
|---|---|---|
| This directory **is not a git repository** | "This is not a git repository" + a line "create a repository and you can view changes, compare diffs, and commit here" | **"Initialize repository"** (primary button) → `git init`; there is also a "Try again" (the repository may have been created elsewhere, so it must be able to rediscover it) |
| It is a repository, but **no Git identity is set** | A warning "this repository has not set a Git identity (name and email); git will refuse to commit" | **"Fill in identity…"** (primary button) → pops up a box with **two fields** (name + email), written into this repository's `.git/config` |
| It is a repository and the identity is complete | Branch name + change list + "Refresh" / "Commit…" | "Commit…" pops up a one-field box asking for the commit message |

⚠️ **Those two screens' right column and the editor area share one copy** (`not_repo_blocks()`): if each were written separately,
adding a button would require remembering to add it in two places. ⚠️ **Warnings must be given before committing**, not only after the commit fails—
by then the user is already thinking "is this feature broken?". ⚠️ **The identity is written into the repository locally and does not touch `~/.gitconfig`**:
global configuration is a shared resource on the user's machine, and it is inappropriate for an editor plugin to change it on their behalf; the cost is that every new repository must be filled in again
(`docs/11`'s capability table records "can change global configuration" as an unavoidable known boundary—here we **actively do not cross the boundary**).
⚠️ This machine has **no global git identity**, so the second pane is not a hypothetical state.

⚠️ **The commit tree is collapsed by default** and is expanded via the "commit tree" button on the panel (`MAX_GRAPH = 60` line).
⚠️ Starting 2026-09-26, the diff pane **does not wrap** (horizontal scrolling): diffs are meant to be **read horizontally**,
and once wrapped into a blob, "where this line changed" becomes impossible to see.

⚠️ **Failures in every part of the panel content must be visible**: `render` throws → the panel shows the plugin's error in red text;
`render` returns empty → "The plugin did not provide any content." (**Empty is not an error**: no folder open, no changes
means no content); declared but no `render` → a one-line explanation. **None of these four cases may be a blank area.**

#### **Refreshing** panel content

When the plugin knows its content has changed, it emits `nota.ui.refresh(id)` → the host sends `nota:plugin-panel`
→ `PluginDock` **re-fetches**. ⚠️ That event carries **not a single byte of content**; it is only a hint,
and **losing it does not affect correctness** (when the panel is not open, nobody receives this shot anyway, and when it opens, a fetch always happens).
**No content in the event**—that would return to the BUG-13 shape: two sources of truth, and a missed shot causes a silent fork.

⚠️ Starting 2026-09-24, **only the currently active page re-fetches**: when the event arrives, first check "is it from the active panel's owner",
and if not, drop it directly. Other plugins' pages do not fetch—they are not displayed, so fetching would be pointless (a fetch happens anyway when switching to them).

⚠️ During re-fetch, **old content is retained** (no white flash); when two refreshes happen in succession, **an earlier request returning later will not overwrite the newer one**
(the request sequence number ref in `PluginDock` exists precisely for this).

✅ **Panels declared by plugins themselves have been accessible since 2026-09-22.** Previously the backend emitted panels as events
(`nota:plugin-panel`) while the frontend had no subscribers at all (BUG-13); now it is changed to
**registering into the plugin's Lua registry (`nota_panels`) + host pulling on demand** (`nota_plugin_panels`),
the same paradigm as `nota_commands`. In a real window test, the Git panel appears at the top of the bar.
⚠️ **Reverting to events is guaranteed to miss**: registration happens **when the plugin loads**, while frontend subscription happens **after mount**, so a direct connection is guaranteed to miss, and to miss silently.

⚠️ **This bar has no keyboard shortcut of its own**; all three entry points are "clicks": the toggle in the top bar, the × in the bar,
and the menu bar "View → Plugin Bar" (a checkable item whose checked state follows `dockOpen`).

📌 **Opening the bar slides in, it does not hard-cut** (2026-10-16, the user's exact words: "**when the extension panel opens, it also needs
an animation, don't hard-cut**"). The implementation is in the `.plugin-dock` section of `styles/dock.css`,
and **what slides is `margin-right`, not `transform`**: this bar is the last flex item in `.app-body`,
so a negative right margin pushes itself out past the window's right edge, while `flex: 1`'s body column gradually widens—thus
"the panel slides in" and "the body column yields" are **the same animation** (using `translateX` would move only the visuals without moving the layout,
and the body column would jump to its final width on the first frame). ⚠️ The sliding-out half relies on `body { overflow: hidden }`
to clip it; **do not** add `overflow: hidden` to this bar (that would clip away the drag handle on the left edge).
⚠️ The distance uses `--dock-slide` (overridden by `data-wide="true"` in the widened tier); using `--dock-width`
would make a wide panel slide only halfway. ⚠️ **Closing the bar is still a hard cut** (this bar is conditionally rendered and unmounts on close:
animating it too would require keeping it **mounted at all times**, and that would also change the "unopened panels do not refresh" rule
—the user asked for the opening moment, so do not casually change closing as well).
⚠️ When the system has "reduce motion" enabled, this animation is turned off (same as the two places: menu / toast).
Measured: clicking `Extensions` in the top bar in a headless window, three frames captured show the bar's left edge at **866 → 842 → 840px**
(converted by reading pixels line by line with `magick … txt:`), and from the third frame on it stays put.

⚠️ **Between 2026-09-27 and 28 there was a third page here, "Document List"** (recently opened files).
The two items that added it are **item 8** (list UI) and **item 9** (recent-file storage/retrieval,
the backend half) of `docs/07` §3; **the order cannot be reversed**: without storage/retrieval, the list is an empty shell. Both pages were completed (`docs/07` item 76),
and **the next day the user pointed at a screenshot and had this page deleted** ("**this <文档列表> bar can be deleted**")—along with the menu's
"View → Document List", the keybinding `Ctrl+Shift+2`, and that whole set of styles.
⚠️ That list **did not disappear**: it remains in the "File" menu's submenu and on the home page (`ui/recentMenu.ts`, `ui/Home.tsx`),
and the data is still read by `ui/useSession.ts` from the host-side car—that page was always just the third entry point to the same data.

✅ **Both sidebar pages have keyboard shortcuts**: `Ctrl+Shift+1` switches to outline, `Ctrl+Shift+3` switches to file tree
(both keys also open the sidebar). Before 2026-09-28 there was also a "Document List" page in between (`Ctrl+Shift+2`),
and after the page was deleted **that keybinding is left empty**—no menu item occupies it anymore, see §4.2. The "Plugins" toggle in the right bar still can only be clicked.

### 2.3 Editing Area

| Control | Text | Callback → Final Action | Current Status |
|---|---|---|---|
| Loading hint | "Preparing editor…" | None (shown when `ready === false`) | ✅ |
| front matter notice bar | "This document begins with a front matter block (the lines wrapped by `---`). It is not displayed and cannot be edited in WYSIWYG, and is preserved as-is on save—to edit it, switch to source mode." | None (display only, `role="note"`, class name `.editor-frontmatter-note`). ⚠️ **The criterion is "this document really has a front matter block"**: `EditorPane` calls `editor/front-matter.ts::拆前置块` once (`拆前置块(initial).前置块 !== null`), and it is drawn **only when in WYSIWYG + has front matter + not in source mode**. | ✅ (2026-09-26, BUG-39; see `docs/05` §4.12) <br>⚠️ **It is the only hint that "front matter is not displayed"**—remove it, and the user will not know where the first few lines of the file went. ⚠️ **Not drawn in source mode** (there it is visible and editable anyway). |
| Editor body | — | Milkdown owns that DOM; ordinary document text changes go through **300ms → `api.doc.sync()`**, and after exceeding 200,000 characters it switches to 1-second sync, with whole-table document pull-back limited to at least once every 1.5 seconds | ✅ Usable, see `docs/05` for the chain |
| Body insertion caret | No text | `editor/blink-caret.ts` and `editor/code-caret.ts` drive one `.nota-blink-caret` overlay on `document.body`; ProseMirror, source mode, code blocks and front matter all hide their native caret on every platform. Ordinary geometry follows `coordsAtPos` and actual DOM font size; tall inline atoms are clamped back to one line. During IME composition `composition-caret.ts` locates the preedit string end inside the changed DOM text, so the overlay follows `z'x'h'y|` instead of staying at composition start. `caret-layout.ts` recomputes positions throughout sidebar, dock, zoom and font-layout transitions. It stays solid when reduced motion is requested | Implemented and covered by unit/static checks; Windows WebView2 real-device retest remains required for Microsoft Pinyin and sidebar motion. The overlay must remain outside the editor DOM because `Decoration.widget` previously blocked input |
| Heading **during input** (`#` not yet Enter) | No text—`#` is just ordinary characters, position and font size unchanged while the caret remains in the paragraph (the text after the hashes is **body bold**, with the prefix drawn in the gutter). When the caret truly leaves the paragraph, the temporary block is rendered with heading typography and the prefix is hidden; clicking inside restores editing form. The lenient tier (`#你好`) follows the same rules as `# 你好`. **Only Enter changes the Markdown node into a real heading** and starts the next paragraph | `editor/heading-on-enter.ts`. The upstream "space makes a heading" rule remains removed. The editing-state boundary includes the entire paragraph range so clicking existing text after inserting `# ` does not incorrectly switch it into rendered form | ✅ focused unit tests plus Chromium E2E |
| Heading **Backspace at line start** | No text | Still `editor/heading-on-enter.ts`, `标题行首退格`: when the caret is at the **very beginning** of the heading text, pressing `Backspace` (or `Delete`) **reverts to a paragraph in one step**. ⚠️ Upstream `downgradeHeadingCommand` **demotes level by level** (`###`→`##`→`#`→paragraph), which the user explicitly rejected: "pressing Backspace before any heading should uniformly delete all heading levels directly, rather than going from ### to ## then #". So this file uses `$shortcut` to override that upstream rule with `priority: 60`. ⚠️ **Unrelated to strict mode** (the user has not enabled strict mode, and this still takes effect). ⚠️ It and the row above are **a pair of opposite-direction actions**; when changing one, check the other first. ⚠️ **It does not change the bytes in the file**: paragraph `# 你好` and heading `# 你好` serialize to the same string | ✅ (2026-09-26), see `docs/05` §4.9b |
| Task item checkbox | No text (the box is drawn in the **left outer gutter** of the list item) | Click the box → `editor/task-list.ts` hits by geometry → `setNodeMarkup` toggles `checked` | ✅ Can be checked (real-window test on 2026-09-22); gutter width uses `--task-check-gutter` |
| The strip at the bottom-right corner of a code block | Inside the block, bottom-right: "Collapse", "Copy"; the language dropdown (shows "Plain Text" when no language is specified, or the language name when specified) **is not on this strip**—it flies separately, see the right column | NodeView at the same place (`editor/code-block.ts`): copy goes through `navigator.clipboard` with fallback `execCommand`, and **the UI text changes to "Copied" / "Copy failed" within 1200ms**; collapse **lives only in this view and is not written into the document**. 📌 **2026-10-25**: pressing Backspace at the start of a code block removes the code block, converting non-empty code line by line into body paragraphs without losing content, and a single undo restores it | ✅ (real-window test on 2026-09-22, write-back verified again on 2026-09-25). ⚠️ That strip belongs to `opacity: 0` and **only lights up when the mouse enters the code block**. ⚠️ **Code blocks have 30px top and bottom spacing** (2026-09-26, following Typora; previously `0 0 30px`)—with adjacent paragraphs' `margin` it **takes the larger one** (not the sum). 📌 **2026-12-25**: `editor-blocks.css` sets `margin: 30px 0` symmetrically so the top gap matches the 30px language-picker slot below; Chromium E2E verifies equal gaps in the default, Adwaita, and GitHub document themes; WebKit verifies the default layout. <br>⚠️ The language dropdown's appearance is custom-drawn; starting 2026-10-06 the collapse target is `.cm-editor` |
| The language dropdown **below** the code block | Language dropdown (the same control as the previous row, **different position**): **icon + language name**; clicking opens a 400-item list, and **each row is also "icon + name"** | Lives **outside the bottom border** of `pre`: `.nota-code-lang-wrap` is `position: absolute; top: auto; bottom: -24px; right: 8px; height: 24px`, and the positioning ancestor is `pre`. 📌 **2026-11-08 Windows fix**: WebView2's percentage positioning of `top: 100%` creates an extra gap between the code block and the language box, while WebKitGTK does not; after switching to bottom-edge anchoring, both ends sit flush against the code block's bottom border. **It does not occupy document flow**, and on hover it overlays the first line of the next paragraph—intentionally so, since a permanent placeholder would leave a gap below every code block. The expanded list is **custom-drawn** (`editor/lang-picker.ts`), mounted on `document.body`, `position: fixed`, and **flips upward** when there is not enough room | ✅ (real-window test on 2026-09-25, user's exact words: "adjust the position of the language selection box. It's at the lower right of the code block, below"). ⚠️ When moving it out, two things **must be changed along with it**, or it breaks: ①`langWrap.contentEditable = "false"` must be written explicitly (previously inherited from `.nota-code-bar`); ②the `inChrome` criterion in `code-block.ts` must **include both bar and langWrap**; if only bar is checked, clicking the dropdown will be treated by ProseMirror as "clicked the editing area". ⚠️ Collapse/Copy **did not move along**—the user explicitly chose "move only the language selection box". <br>⚠️ **Why it must be custom-drawn**: the native `<select>`'s `<option>` content model is **plain text**, so images/icons placed inside are not rendered, while the user requires "icons even inside the popup"—a hard constraint. The cost is that everything the native control provided for free must be reimplemented (type-to-jump / up-down keys / scroll to current item on open / Escape / click-outside-to-close), and **all have been reimplemented**. <br>⚠️ **Icons have been real images since 2026-09-26**: popular languages use the 93 **vscode-icons** SVGs from `editor/lang-icons-real.ts` (MIT; the user said that day "only popular languages need to be supported. But real icons must be drawn"), falling back to `editor/lang-icon.ts`'s **letter badges** (background = language's conventional color) only when not found. ⚠️ They go through `background-image`'s data URI and **not** by inserting `<svg>` into the DOM—several of those images define `id="a"`, and inlining them into the same document would **cross-contaminate colors**. <br>⚠️ While the popup is open, **the closed box must stay lit** (`:has(.nota-lang-open)`): moving the mouse from the button into the popup leaves the code block, and without this rule you get "box fades out, popup still there" |
| Typing three or more backticks followed by a language prefix | 普通段落里输入 3 个及以上反引号加语言前缀，在光标下方显示最多三个候选；`mat` 显示 `math` / `mathematica` / `matlab`，每行带语言图标 | `editor/fence-lang.ts`'s ProseMirror plugin; the candidate box is mounted on `document.body`, `position: fixed`, positioned by the caret's viewport coordinates. Before confirmation the paragraph is still ordinary text; only after Enter / Space / click is it replaced with `code_block(language)`; Tab inserts a literal tab instead of committing. Four- and five-backtick GFM fences use the same completion path. 📌 Starting 2026-10-31, the full language table is loaded on demand when candidates first appear; basic candidates are shown first and redrawn in place after loading completes | ✅ Real-window test on 2026-10-24: typing ```mat 出现三项，Enter 后得到 `math` code block and continuing to type code directly; 2026-12-20 four-backtick E2E and 6 pure-logic tests passed |
| The **text itself** inside a code block (a row added as item 101 on 2026-10-06) | Not a control, but **two side-by-side DOM layers**: `<code class="nota-code-text">` (hidden, ProseMirror's contentDOM) + `.cm-editor` (visible, CodeMirror). **What the user sees and clicks is the CM layer** | Inside the NodeView built by `code-block.ts`; CSS in `styles/code-block.css`'s `.nota-code-text` (keeps the layout box, moves it off-canvas and `visibility: hidden`, key properties `!important`, `pointer-events` and native selection both disabled) + `code-block-cm.ts`'s `EditorView.theme` (padding zeroed, caret/selection use `--accent` / `--bg-active`). Since 2026-12-20, focused editor selections use CodeMirror's `drawSelection()` rectangles: lines that continue through a newline fill to the right edge, the last line stops at the selected character, and the line-number gutter stays untouched. Unfocused code blocks restore native document selection so whole-document and reverse drag selections still cross them. | 🟡 **The code is there and the criteria (`tests/code-block-editing.test.ts`, 33 cases) are there, but the feel half (pairing, Enter continuation, `Tab`, `Ctrl+Z`)** has not been clicked through in a real window**—see the cell at `docs/10` and item 101 of `docs/07`. ⚠️ The existence of the two text layers **is not redundancy**: save/undo/find read the hidden layer, see `docs/05` §4.24. 📌 2026-10-31: the hidden layer must not stay at the origin pretending to be "zero-size"—WebKitGTK counts it into the native selection and draws it again below the visible code; even if an external GitHub theme changes `#write pre code` to `display:inline`, moving it off-canvas, `visibility:hidden` and `user-select:none!important` remain hidden, and the isolation window has been re-verified with the GitHub theme |
| Diagram block (` ```mermaid `） | 上方 CodeMirror 源码框（共用普通代码块的语言选择器），下方独立渲染区；空块只显示紧凑的“空”，语法错误保留 Mermaid 11 原生炸弹图并在下方显示完整 `ERROR: ...` | `editor/diagram-view.ts` 的 NodeView：源码经 **250ms** 防抖写回 `attrs.value`，失焦/`Esc`/保存立即落；CM 负责输入、配对、Tab 与剪贴板，撤销和重做转给 ProseMirror。输入 Mermaid 围栏后节点被选中并聚焦源码，紧邻空段落退格会删除整张图，`ArrowUp`/`ArrowDown` 可从相邻段落进入源码，左键点击图表容器下沿也会进入源码。Mermaid 在渲染前读取正文实际 `--font-doc`、字号、强调色与 `--danger`；错误炸弹和说明文字使用文档危险色。生成的 SVG `<style>` 在连接 DOM 前复制页面 CSP nonce，被拦截的内联样式通过 CSSOM 恢复，生产 CSP 下节点和连线不会退回黑色默认值。⚠️ 渲染失败绝不写回文档，非法源码按原样保存 | ✅ 真实 WebKit E2E 覆盖方向键进入、原生炸弹、完整错误详情、`--danger` 颜色、非法源码保留和源码编辑器聚焦；浏览器 E2E 另覆盖 mindmap/flowchart 标签、主题字体继承、标签可见性和真实 CSP 回归 |
| Claim after mount | No text | `EditorPane` calls `api.doc.settle(id, text)` once after `focus()` | ✅ The step that fixed BUG-12, see `docs/03` §4.2 |
| Search highlight | No text (match background `--find-hit` / current match `--find-current`) | **Decorations** for `editor/find.ts` (WYSIWYG) and `source.ts` (source), present in both modes; commands come from `FindBar` above | ✅ (2026-09-24), see `docs/05` §4.3. ⚠️ **Which character the background is drawn on** now has criteria (2026-10-06, `tests/find.test.ts` **53 cases**: `doc.textBetween(命中)` must equal the query string—this is what caught BUG-67's "shifted back by one"); **whether color actually appears on screen** is still verified by eye in a real window |
| Dim sibling blocks | No text (`opacity: var(--focus-dim)`, standard tier `0.32`) | Focus mode, a **decoration** of `editor/writing-modes.ts`; does not modify the document or enter the undo stack. ⚠️ This is only **half** of focus mode—the other half is collapsing the shell, see §2.10. 📌 **2026-10-04 (item 45) that number was changed to a configurable three-tier value** (`appearance.focus_mode_dim`, `ui/useFocusDim.ts` writes `<html data-focus-dim>`, the two dimming selectors—WYSIWYG's `.nota-dim` and source mode's `.cm-editor.nota-focus …`—**read the same variable**; the symptom of writing a number in each is "flipping the switch only changes half of it") | ✅ (2026-09-24), see `docs/05` §4.4 |
| Source-mode overflow | `editor.source_overflow = "wrap" / "horizontal"`, default `wrap` | Settings > Editor exposes "Wrap long lines downward" and "Allow horizontal scrolling". `wrap` installs `EditorView.lineWrapping`; `horizontal` keeps each source line on one row and enables the scroller. `EditorPane` updates the CodeMirror `Compartment` while the document remains mounted, so the switch takes effect immediately and preserves selection and history. ⚠️ Source CSS must restore `flex: 1 1 0; width: 0; min-width: 0` on `.cm-content.cm-lineWrapping`; otherwise the higher-specificity `flex-shrink: 0` leaves the content at its long-line width and CodeMirror has no narrower box to wrap into. | Browser E2E verifies a long line wraps, loses `cm-lineWrapping` in horizontal mode, and gains sideways overflow |
| Source-mode line numbers | Shared `data-code-line-numbers` switch; the gutter sits immediately before the source column | `editor/source.ts` passes `EditorView.cspNonce.of(pageNonce(document))` to every CodeMirror instance. Without the nonce, Tauri blocks CodeMirror's runtime base theme on both macOS and Windows, so `.cm-scroller` loses its row flex layout and the gutter becomes a block above the content. | Real CSP iframe regression verifies the style nonce, `display:flex`, row direction, gutter rules and the first-row baseline; Chromium E2E also checks Windows source and code modes |
| Focus scope | `editor.focus_scope = "paragraph" / "sentence"`, default `paragraph` | Settings > Editor exposes two choices. Paragraph keeps the current block bright. Sentence keeps the sentence around the caret bright and dims other text in the same block; terminal punctuation includes `。！？!?…；;` and sentence-ending periods while decimal points and domains stay intact. Both WYSIWYG and source mode use `editor/focus-scope.ts`. Embedded CodeMirror surfaces for ordinary code, LaTeX, Mermaid and HTML ignore the document scope and always keep only CodeMirror's active line bright. | Needs real-window retest |
| Current line marker | No text (in source mode, other lines are dimmed) | Typewriter mode's `Decoration.line` (on the source side there is only **one** decoration) | ✅ (2026-09-24) |
| Empty state (`Home`) | "New Document" + "Ctrl+N" | `onNew` → `newDoc()` | ✅ |
| Empty state (`Home`) | "Open File" + "Ctrl+O" | `onOpen` → `openViaDialog()` | ✅ |
| Empty state (`Home`) | "Open Folder" + "Use an entire directory as the workspace" | `onOpenFolder` → `openFolder()` | ✅ |
| Empty state (`Home`) | Plugin status list + failure count | None | ✅ Read-only; making failures **prominent** is intentional—silent failures make people think they installed something wrong |

⚠️ `EditorPane` is mounted by `App.tsx` using `key={activeDoc.id}`: **switching documents = the entire component remounts**.
⚠️ **Split on 2026-10-07 (item 89, 1171 → 800 lines)**: this section still describes "what the editing area looks like",
but six blocks moved to their own files—`ui/FrontMatterBanner.tsx` (the front matter banner above) ·
`ui/pane-editors.ts` (which options each of the three instances passes) · `ui/useEditorSettings.ts` (Settings → editor shape) ·
`ui/useEditorHandle.ts` (**forwarding of the 13 outer commands**, i.e. `EditorPaneHandle` itself) ·
`ui/useCursorSnapshot.ts` (selection snapshot pushed to the backend, item 14).
⚠️ For the responsibilities and pitfalls of each item, refer to the lines in `docs/02`; this section does not copy them again.
This is deliberate (to avoid writing "replace document A's undo stack with B's"), see `docs/05`.


⚠️ **2026-10-16: an HTML preview block was added below the code block** (user: "if the code box language is html,
the preview can be displayed directly below, similar to a flowchart"). It lives **outside** `pre` (the NodeView is now
`div.nota-code-wrap > pre ＋ 预览`), and **appears only when the language is `html` / `htm` / `xhtml`**;
for other languages it occupies not a single pixel. ⚠️ The sandbox enables only `allow-scripts` and **does not grant** `allow-same-origin`
(granting both is equivalent to no sandbox); `srcdoc` is debounced by 300ms (one write = one document swap). ⚠️ It is an **editing-time
component**: it is in `editor/export.ts`'s `整块删掉` list, and exported HTML / PDF **does not** contain this block.
Acceptance criteria: the 14 items of `tests/code-preview.test.ts` plus visual inspection by opening the window (`docs/06` §5.67); the implementation and the three ⚠️
are written in `docs/05` §4.28.

📌 **2026-12-14 editor and settings batch**: source mode uses the full editor
width instead of the WYSIWYG paper column. Its line-number gutter sits inside
the left paper margin immediately before the content, follows the first visual
row of a wrapped line, and is explicitly pinned against theme-level vertical
centering. Typewriter gutter padding stays in sync. Deleting content down to
only the virtual final newline collapses the editor to one empty row instead
of showing a phantom line 2.
Settings help dots are portalled and clamped to the viewport, while dictionary
languages use the full stacked row. A Mermaid fence selects its new node and
focuses the source; Backspace in the following empty paragraph deletes it.
Syntax errors retain the official Mermaid 11.12.0 bomb diagram in an isolated
Core compatibility module, with the document `--danger` color and the complete
parser message shown below it as `ERROR: ...`, while valid diagrams continue to
use Mermaid 13.0.0 without patching it. The exact invalid source is flushed
before `Ctrl/Cmd+S` serialization.
In WYSIWYG paragraphs, `Shift+Enter` inserts a plain soft line break inside
the current paragraph and serializes it as a single `
` (no trailing
backslash). A single source newline renders as a line break within the same
paragraph with no paragraph spacing; only a blank line starts a new paragraph.
An empty diagram renders the compact "Empty" state instead of a long
explanation card. Left-clicking anywhere in the diagram frame, including the lower edge outside the preview surface, enters source editing; interactive buttons, links, inputs and the source editor itself keep their native behavior. Diagram and LaTeX-block source controls reuse the ordinary
code-block language picker; choosing another language converts the block back
to that code language, and no Collapse/Copy buttons are added. Fenced
`math` / `latex` / `tex` language names are preserved exactly as entered, and
the code frame remains visible after confirming the language instead of being
replaced by a preview-only block.
The update-available toast action opens About directly on Software Update,
including a separately hosted About window. "Settings interface mode" now
controls only the Preferences page set: it never changes the menu bar,
sidebar, tabs, dock, status bar, toolbar, or other application chrome. Typora
theme parsing also covers doubled `#write`, CodeMirror 5 containers, TOC and
language controls, and export-only `.typora-export` rules. Extension management
now uses Chrome-style top tabs (Extensions / Updates / Trust management) and
card grids; each card has a toggle, an expandable permission list, and Settings opens that extension's declared
settings in place. The Trust tab does not display a permanent count badge. Trust records use editable local signer names, do not show a
trust date, and no longer copy the extension name into the signer label.
The permission list separates ordinary `network.http` from the explicit
`allowInsecureHttp` declaration: the latter appears as its own warning row
whenever a manifest enables plain HTTP. Text and multiline extension settings
use local drafts with a 350 ms debounce and flush on blur or Enter; ordinary
settings do not wait for plugin metadata.
Editable persona rows use one fixed action track across collapsed, editing and
creating states, and the create row includes both Cancel and Create.

📌 **2026-12-13 editor and Windows batch**: source mode restores the same
56px top paper margin as the document and suppresses CodeMirror's dotted focus
outline. A complete block-level HTML fragment typed or pasted as plain text
becomes an HTML block; inline-only fragments stay text. Backspace from the
paragraph below a code block lands after its final source character. Windows
document text falls back to Microsoft YaHei or SimHei instead of Songti.
Interface styles copy `--icon-nota-*` declarations ahead of oversized embedded
font rules so the selected theme keeps its icons. On touch layouts, tapping a
different paragraph after typing a complete literal pair such as `**1**`
promotes that departed paragraph before the new caret settles.

📌 **2026-12-20 theme diagnostics**:

- The missing-font prompt checks the first preferred document font against
  both installed families and `@font-face` declarations bundled by the loaded
  theme. Later platform fallbacks no longer trigger false warnings when the
  bundled primary font is present.
- Theme import normalizes percent-encoded file names and Windows backslashes
  before copying CSS dependencies, so bundled fonts and icons resolve even when
  a theme package was authored on another platform.
- Interface styles hoist both `--icon-nota-*` and `--nota-source-*`
  declarations ahead of oversized font rules. The external Adwaita package
  supplies 37 interface icon mappings; controls without a matching declaration
  intentionally retain Nota's built-in icon.

📌 **2026-12-13 Nota Core host boundary**: the editor surface can now run from
the built `@nota-md/core` package. The Nota UI supplies translation, debug,
spell-check, image and theme-scoping adapters through `NotaCoreHost`; no visible
control or UI route changed.

### 2.3b Plugin preview in the editing area (`ui/ReviewPane.tsx`) — since 2026-09-25

**User's exact words**: "Require allowing preview directly in the Markdown editing area. Deletions use a red background + strikethrough;
additions use a green background + underline."

Before that, changes could only be laid out in the 260px column on the right, and a diff is something you **read side by side**—a line's original text and
changed text squeezed into 260px would wrap into a mess, while "is this change correct" depends precisely on seeing the whole surrounding context. So it occupies **the main text area**.

| Aspect | Fact |
|---|---|
| How it is laid out | The plugin calls `nota.ui.review(id)` (its panel must already have been `register_panel`, otherwise it reports "cannot lay out into the editing area"). The **host** (`plugin::ReviewState`) records "this cell is now laid out", then emits `nota:plugin-review`. ⚠️ **Only one block is laid out at a time**: `ReviewState::set` first clears the entire table |
| Who collapses it | The "Back to text" button at the top → `api.plugin.reviewClose(plugin)`, **without going through the plugin**. The reason is that the user must be able to exit even when the plugin is stuck in a slow call (the host still holds the `plugins` lock). ⚠️ Collapsing **does not mean the changes were applied**—that button's `title` says exactly this |
| What is drawn inside | **Still `PanelBody`**, the same kind of content block as the right column, the same `kind`, the same `panel-*` class. So the plugin **needs not a single new API line**; buttons / `diff` / `input` are the same implementation on both sides and will not drift |
| Title | `插件名 · 面板标题`, both names are **obtained by lookup** (the two lists `plugins` / `panels`). If not found, fall back to the **id**—**do not** skip drawing the whole block just because the lookup failed; that looks like the UI is broken. Composition lives in `ReviewPane.tsx`'s own `预览标题()` (`App.tsx` is close to the 1000-line limit) |
| Who owns the state | The **host**, not this component. It is **purely presentational**: it receives the two ids `plugin` / `panel`, fetches the content, and draws it. ⚠️ If the component kept an "I am open" `useState` internally, it would be gone after a refresh, and "the AI proposed changes and I am reviewing them" should not be wiped out by a hot reload (the same lesson as BUG-13) |
| Language mismatch | When the plugin declares `langs` but no match is found, an extra line `.panel-lang` "This plugin does not support your language" appears at the top of the main text. ⚠️ The criterion is **the same one** as in the plugin bar (`langs` non-empty + `lang_ok` false), **do not guess again in the frontend based on `lang`** |
| The red/green inside | See below |
| Which version is laid out | **The plugin decides, not "always lay out the working-tree version"**. The Git page is the example: after clicking a key in the tree on the panel (or selecting two commits), the editing area lays out **the diff between that pair of commits**; clicking "Clear selection" returns to the working-tree version. For the reason see `plugins/git/main.lua::review_blocks`: what the user means by "preview directly in the editing area" is **what is being viewed at this moment** |
| Relationship with the sidebar | **Two views of the same panel**. The expand button in the right sidebar enters the editing area; the "Sidebar" button here collapses the editing area and returns to the same page. Panels such as the graph and Vim preferences can therefore switch between the narrow column and the large canvas. ⚠️ When switching to the editing area, the plugin bar collapses, to avoid squeezing "full screen" back into half a screen |
| When it is not a repository | It lays out **the same screen as the right column** ("This is not a git repository" + "Initialize repository"), not a blank. ⚠️ A blank looks broken |

⚠️ **The `diff` block does not wrap** (since 2026-09-26, `styles/diff.css` in `white-space: pre`
+ horizontal scrolling): a diff is something **read horizontally**; once "which column changed" wraps into a mess, it cannot be seen.
The cost is horizontal scrolling; the two places (right column and editing area) follow **the same rule**, for the same reason as above—if one wraps and the other does not,
the user will think they are two different pieces of content.

⚠️ **The implementation of the red-background strikethrough / green-background underline is in `styles/diff.css`, and only there**:
the same change is drawn in **two places** (the `kind = "diff"` block in the right column and here), and the
size, background color, and decoration in both places must be exactly identical—if one place has red-background strikethrough and the other gray text, the user will think they are two different things.
The decorations are **deliberately two kinds** (deletion = strikethrough, addition = underline): with background color alone, users with red-green color vision deficiency cannot tell which side is which.

⚠️ The background colors are **solid-color variables** (`--diff-del-bg` / `--diff-add-bg`, `theme.css` has light and dark sets),
**not `color-mix` blended here**—the blended version was so light in the dark shell that it was invisible, which is exactly how it was before 2026-09-25.

⚠️ **Why this block does not share the "pull" mechanism with `PluginDock`**: that one **stores a table** keyed by panel
(it needs to switch back and forth between tabs without flashing white), whereas here **only one block is laid out** and it is gone once closed. The trade-off is written there:
**extract when a third caller appears**, do not extract for two.

### 2.3c Direct in-editor rendered review

Plugin reviews and external disk changes also use an inline review mode. The
editor remains mounted and unchanged while decorations show the proposal.

| Area | Behavior |
|---|---|
| Same-type text blocks | Changed characters use inline red delete styling; inserted text uses inline green widgets with the target's rendered inline marks. Unchanged text remains ordinary text. |
| Structural or rich blocks | The old block is marked deleted and the target block is rendered as a read-only insertion widget. |
| Diff | Shows both deleted and inserted content. |
| Result | Hides deleted content and removes insertion backgrounds, leaving the target appearance. |
| Source mode | Uses the same red/green decisions over source lines. |
| Safety | Review transactions are blocked. Accepting is a normal editor edit; closing or rejecting never applies anything. |

Full-document host writes from the shell, including disk reload and an
extension apply action, close the active in-place review before replacing the
body. This keeps the review filter from rejecting the write and prevents a
pre-replacement synchronization timer from restoring the old text afterward.

Large inline comparisons fall back to whole-block review. Rich inserted blocks
still use `DOMSerializer`, so NodeView-only content such as KaTeX or Mermaid
remains a current rendering limitation.

### 2.4 Tab bar (`TabBar`)

⚠️ **Since 2026-09-30 it spans only the main text column** (it used to span the entire window width): in the DOM it is
the **second-to-last** child of `main.app-main`, placed after the editing area / home page and before the status bar (§2.5).
In `App.tsx` these two nodes are passed to `EditorArea` as the "bottom" slot—**because whoever draws `<main>`
has the right to insert children into it**, and `<main>` (with `data-review`, with the ref for hover word lookup) is drawn by `EditorArea`.
This layer is marked in `docs/02`'s JSX sketch.

| Control | Text | Callback → final action | Current status |
|---|---|---|---|
| Tab title | Document title (a small dot in front when dirty, `title="有未保存的改动"`) | `onSelect` → `setActiveId(id)`; ⚠️ the backend-side sync **is not here**—`App.tsx` has an effect watching `activeId` that calls `api.doc.setActive` (the fix for BUG-6 is that piece, see below) | ✅ Works |
| Close | `×` (`title="关闭"`) | `closeDoc(id)`: `doc.dirty && settings.confirm_unsaved` → `askConfirm({title:"有未保存的改动", confirmLabel:"丢弃并关闭", danger:true})` → `api.doc.close()` → `refreshDocs()` → active switches to the last document in the list | ✅ Works |
| Right-click tab | "Open in new window" `Ctrl+Alt+N` / "Move to another window…" `Ctrl+Alt+M` | The former starts another process and opens the path; the latter opens a fixed-width window ID input box, auto-submits once the full ID is entered, and the source tab closes only after the target confirms opening | ✅ Verified with two real windows on 2026-11-14; target focus is controlled by `appearance.focus_after_window_transfer` |

⚠️ **Four rules for the context menu (2026-09-27)** (details in the `TabBar.tsx` file header):

- **The popup reuses `MenuPopup`, but the anchor is self-built**: `.menu-popup` itself carries
`position: absolute; top: calc(100% + 5px)` (that is "hanging below the menu bar row"),
so the context menu is wrapped in a **zero-height** fixed-position container (`.tab-menu-anchor`,
`styles/app.css`). Reusing rather than writing another one is to get keyboard roaming / `Esc` / close-on-outside-click
for free. ⚠️ **Do not add `transform` / `filter` / `contain` to `.app` or any ancestor**
—once an ancestor of `fixed` has those three, the anchor is no longer relative to the viewport.
- **It is not "moving the tab over"**: the new window is **another process**, the document tables on both sides are independent,
and this document **stays open as before** in the old window. So this menu does not need to know what happens to the original tab afterward.
- **The item is grayed out for tabs without a path** (newly created, never saved to disk): a new process can only read from disk by path,
and cannot get the in-memory text. The criterion is in `开菜单`, and the host side (`commands/window.rs`)
**also checks once**—the command is an externally exposed path.
- **Closing relies on `mousedown` rather than `click`**, and additionally `resize` / `scroll` each attach a listener
(the menu is positioned at the mouse point, and it becomes wrong as soon as the window moves).

⚠️ **The "active document" is two pieces of state, aligned by one effect**: the frontend's `activeId`
(determines which one is drawn) and the backend's `active` (the one the plugin `nota.document.*` reads).
Clicking a tab changes only the former, so `App.tsx` contains a `useEffect` that watches `activeId` to call
`api.doc.setActive`—**placed in an effect rather than patched onto `onSelect`**, in order to also cover the
`open` / `new` / `close` paths (calling it an extra time is harmless).
This is the fix for BUG-6 (plugins reading/writing the wrong document after switching tabs).

### 2.5 Status bar (`StatusBar`) — redone after Typora on 2026-09-30 (the hover half was added the same evening)

📌 **2026-11-01**: the main count cell of the status bar changes to "N words selected" when a non-empty text selection exists,
and hovering shows the selection's character count at the same time; with an empty cursor or only atomic nodes selected, it continues to show full-document statistics.
The document encoding name is appended to the end of the statistics hover tooltip, to make it easy to confirm the actual encoding such as GBK / UTF-8.

📌 **Live count source**: the editor publishes debounced word, character, line
and reading-time counts directly for the active document. The StatusBar uses
those values immediately; the backend mirror remains a fallback, not the update
clock for visible counts. This prevents the number from freezing when document
mirror refreshes lag or are skipped.

⚠️⚠️ **The spec of this cell was completely replaced on 2026-09-30**. The user took three Typora screenshots + one sentence:
"Revise the bottom bar logic. The left circle shows/hides the sidebar; the second one toggles between code/WYSIWYG mode.
On the right, a minimal token statistics display area." **Two toggles on the left, one number on the right**, everything in between empty—
Before that, it was a **read-only information strip**, eight cells (path / ● modified / mode name / strict / words / characters / lines / minutes).
Where each of the deleted cells went is shown in the second table below—**what was deleted is "writing it again in the bottom bar", not the functionality**.

📌 **Evening of 2026-09-30, second batch for the same cell** (the user provided five more images): "**Normally as in Figure 1,
when the mouse moves into the area, as in Figures 2, 3, 4, 5 (which statistic is displayed can be changed in the 'Word Count' small menu)**".
The five steps in the images are:

| Figure | What state | How this version implements it |
|---|---|---|
| 1 | Normal | That cell has only one number (default "N words") |
| 2 | Mouse rests in this bar | Those **two extra ones appear**: spell check (`A✓`) and up/down arrows (word count menu). ⚠️ Normally they are hidden by `opacity: 0`; the criterion is in `styles/tabs-status.css` |
| 3 | Click the spell check one | One-level menu (**redone on 2026-10-11 following Typora**, see §2.5b below): small heading "Select Spell Check Language" + "Detect Language Automatically" + "Do Not Use Spell Check" + a full column of languages (**localized language name on the left, short code on the right**, scrollable). ⚠️ **The "Global Settings…" item at the bottom was deleted on 2026-10-16** (user: "I think there shouldn't be a 'Global Settings' button here") |
| 4 | Click the arrow one | One-level "Word Count" menu, **four items each with the current value** listed |
| 5 | Mouse rests on an item in the menu | Normal hover highlight (`.menu-item:hover`, already present) |

### 2.5b Spell check menu (the `A✓` in the status bar) — redone on 2026-10-11 following Typora

The user posted a screenshot of Typora's "Select Spell Check Language" and said "**Learn from their menu and do the same**".
The shape of that screenshot: a small heading line at the top → `✓ 自动检测语言` → `不使用拼写检查` → separator →
**a full column of languages (localized language name on the left, short code on the right, scrollable)** → separator → a "Global Settings…" item at the very bottom. <br>⚠️ **On 2026-10-16 the user looked at the screenshot and specifically asked to delete that last item**: in that menu **every cell is an option for the one thing—spell check**, whereas "open the settings window" is **an entry point for another thing**; in the same batch the chain laid down for it was removed too (`MenuPopup::stickyLast`, the one-off mailbox `ui/settings/open-request.ts`).

**The rounded box at the top is a search box, not a heading** (the user added this point when wrapping up on 2026-10-11: "**There should also be a search box at the top**"):
Typing filters the language list, **comparing all three** (localized language name `Deutsch` / short code `DE-CH` / raw tag `de_CH`; case and hyphens are always normalized)—
all three search methods genuinely exist; missing any one of them means a whole class of people cannot find their own language; when nothing matches, say right there "No matching languages".

⚠️️ **Why it is a `top` of `MenuPopup` rather than a `heading`**: it must be able to receive keyboard input, and the search box ran into an unavoidable contradiction in this menu.
Tried one by one (the full empirical record is in `docs/06` §5.63):

| Attempt | Result |
|---|---|
| After opening the menu, `focus()` focus to the search box | ❌ Overridden by the focus laid down by the roving hook during the layout phase |
| `focus()` once more on the next frame (matching the render when the dictionary list arrives asynchronously) | ❌ Still overridden |
| `focus()` in the callback ref (commit phase) | ❌ Still overridden |
| **Do not seed at the source**: when `top` is present, give the roving hook `enabled: false` | ✅ |

⚠️ The symptom of all three failures is the same: **the menu is open, there is not a single character in the search box, and the body text has not changed**
—all the characters went into the item selected by focus (buttons do nothing to text). ⚠️ Another lesson: the blue ring around an item in the list
**does not mean DOM focus is on it** (`.menu-item-open` is drawn according to the hook's `focusedIndex`), so "it looks like the item has focus"
cannot be taken as evidence.

**How each of the three things maps onto our system** (the full criteria are written in the `ui/SpellMenu.tsx` file header): `自动检测语言` = `spellcheck = true` + `spellcheck_langs = []` (follow system); `不使用拼写检查` = `spellcheck = false` (**the language cell does not change**); checking a language = adding/removing it in `spellcheck_langs` (multiple languages can be checked) and turning it on. ⚠️ **There is no fifth item** (the original item ④ was "Global Settings…" = open the settings window and land on the "Editor" page; the user specifically asked to delete it on 2026-10-16).

⚠️ **The language list is queried live** (`nota_spell_dictionaries`, only became possible in the 2026-10-11 batch): list only those actually present on this machine plus those already checked.
Draw it even when there is not a single dictionary (just one explanatory line)—an empty area makes people think the menu is broken more than saying "there are no dictionaries on this machine yet". ⚠️ The original wording also included "+ that exit", and after the exit was deleted only the explanatory half remains.

⚠️ **Localized language names do not go through `t()`** (`ui/spell-langs.ts`): the whole point of a "localized language name table" is precisely to **not be affected by the UI language**
—under a Chinese UI it should still say `Deutsch`; after translating it to "German", someone who only knows German would instead fail to recognize it.

⚠️️ **Three things only measured by actually opening the window** (all recorded in `docs/06` §5.63):
**(a)** "Pin to bottom" **cannot use `position: sticky`**—it does not take effect on WebKit (even scrolling to the bottom you cannot see that line); instead make the popup a `flex` column and let only the middle part scroll (`MenuPopup`'s `stickyLast`). ⚠️ **This item was deleted together with that button on 2026-10-16**, but **the conclusion is kept**: I personally verified that `position: sticky` cannot be pinned on WebKit; whoever wants to make something pinned next time can cite this directly and need not step on it again;

**(c) ⚠️️ In the menu, one scroll makes it disappear and focus falls back to the body** (a defect reported by the user after wrapping up on 2026-10-11:
"The list for selecting the spell check language **cannot scroll down**; as soon as I scroll it disappears and focus returns to the workspace").
The root cause is not that list (it could always scroll), but that **"close on any scroll while the popup is open"** listener (`window` capture phase):
it did not exclude itself, so **the menu scrolling itself also counted as "something moved underneath"**. ⚠️ This was not visible before because **none of those menus could scroll**.
Fix: new file `ui/popup-scroll.ts` (see `event.target`; `scroll`'s target is **the element that is actually scrolling**),
wire up the same listener in three places together: this one (`StatusBar`), the context menu (`ContextMenu`, whose two-column submenu can scroll by itself),
and the tab bar menu (`TabBar`, which has only one item today and cannot scroll, but the same pit should not be left behind). The test is in the eleventh group of `tests/context-menu.test.ts`.
**(b)** Checking a language at that time **could not be written to disk**—the two callbacks each took an old snapshot to build the patch, and the later one wiped out the earlier one; now it goes through only one `onChangeSpell` (one `updateSettings`).

⚠️ The thing on the same axis as it **was done on 2026-10-11**: the user asked on 2026-09-30 "can we find a BSD-compatible
engine implemented in-process"—the landing point is `src-tauri/src/spell/native.rs` (pure Rust zspell, **compiled into the program**),
and the "which languages to list" cell was overturned along with it (previous item).

| Control | Text | Data source → action | Current status |
|---|---|---|---|
| Left · first toggle | No text, one icon: when the sidebar is **open** it is `‹` (`nota-sidebar-collapse-symbolic`) / when **closed** it is a hollow circle (`nota-sidebar-toggle-symbolic`) | `sidebarOpen`; click it → `setSidebarOpen(v => !v)` | ✅ **Added 2026-09-30**. ⚠️ **Shares the same state** with the menu "View → Show/Hide Sidebar", "`Ctrl+Shift+L`", and the sidebar's own `×`—four entry points, one result. ⚠️ `aria-pressed` follows `sidebarOpen` (screen readers rely on it; the icon has no text) |
| Left · second toggle | No text, one `</>` (`nota-insert-code-symbolic`) | Click it → `设模式(viewMode === "source" ? "wysiwyg" : "source")` (`ui/useFileKindMode.ts`'s exit) | ✅ **Added 2026-09-30**. ⚠️ **It "switches to the other mode", not "switches to source"**: clicking it in source mode returns to WYSIWYG. ⚠️ Lit (`data-on` → accent color) means **currently in source mode**. ⚠️ It changes **the same session-only state** as the menu "View → Source Mode / WYSIWYG" (not persisted since 2026-10-07; that `设模式` also incidentally lifts this one's large-file downgrade) |
| Right | **One number**: default `N 词` (Chinese counted by character). **Which one is displayed is determined by settings** | `countText(doc.text, appearance.reading_speed)`'s `words` / `characters` / `lines` / `readingMinutes`, which one is taken depends on `appearance.status_metric` | ✅ **Changed to "minimal" on 2026-09-30**: previously four numbers side by side (words / characters / lines / minutes), now only one remains on the bar. ⚠️ Hovering `title` is still **a full one-sentence detail**: `{0} words · {1} characters · {2} lines · about {3} min`—**works for both Chinese and English** (Chinese by character, English by word; both counts are in the same sentence). The user's original words: "Whatever, it needs to work for both Chinese and English. Hovering shows detailed information." ⚠️ The reading-speed divisor still takes effect (in `title` and on the minutes item in the menu); when `appearance.reading_speed` is 0 it is calculated as the default 382, for the same reason as before. ⚠️ **New in the later batch**: which item that cell displays is determined by `appearance.status_metric` (`words` / `characters` / `lines` / `minutes`, default `words`), and there is only **one entry point** to change it—the small menu popped up by the arrow on the right (no settings-page control; the criterion is the same as `sidebar_width`) |
| Right · far right (**appears only on hover**) | No text, one up/down double arrow (`nota-unfold-more-symbolic`) | Click it → pop up the "Word Count" menu: `≤1 分钟` / `1 行` / `0 词` / `0 字符` (**four items each with the current value**, the selected one checked) → pick one → `updateSettings({ appearance: { status_metric } })` | ✅ **Added on the evening of 2026-09-30** (Figures 4, 5). ⚠️ Placed **to the right** of that one number, on the opposite side from the spell check one. ⚠️ The menu **pops upward** (this bar hugs the bottom edge of the window); the anchor is a zero-height `.status-menu-anchor`—the same approach as the tab bar context menu anchor, with only the "upward" part different; the reason is in `styles/tabs-status.css` |
| Right · far left (**appears only on hover**) | No text, one `A✓` (`nota-spellcheck-symbolic`) | Click it → pop up the spell check menu (`自动检测语言` (rewritten as `Languages: …` when a language is configured) / `不使用拼写检查`, the two items are mutually exclusive) → `updateSettings({ editor: { spellcheck } })` | ✅ **Added on the evening of 2026-09-30** (Figures 2, 3). ⚠️ It is **the second entry point for that switch on the settings page**; both places read and write the same cell `editor.spellcheck`, and when the value changes the `ui/useSpellcheck.ts` effect flips it on WebKitGTK. ⚠️ **Both items are grayed out when settings have not been read back** (do not flip the engine with an assumed value). ⚠️ **The language list is not placed in this small menu** (a dozen-plus items will not fit in this small menu); languages are on the settings page—but the **wording** of the first item will state which languages are currently attached. |
| Right · first cell | "Force Focus" + balance progress bar, hover tooltip with three tiers | `FocusState` (`nota:focus-state`, emitted once per second) | ✅ Added 2026-09-26; **after 2026-09-30 it is the only thing on the bar that is not a statistic**—the user specifically said "delete all the rest. **Except the force focus balance, shown when needed**". ⚠️ Still **not drawn at all and takes no space when not running**; ⚠️ **it is placed to the left of the statistics cell** (the bottom bar from right to left is "number / focus"—something that "appears only when needed" should not push around the always-visible number). The bar width is calculated proportionally and clamped to `[0,1]`, see §2.11 |
| `OVR` small label (**appears only when overwrite mode is on**) | Three letters `OVR` (`.status-ovr`), no button, not clickable | `commandState.overtype` (`ui/useStatusBar.ts` passes through the `光标` cell) | ✅ **Added 2026-10-16** (friend's checklist item 12 "INSERT key does not work"): press `Insert` to toggle overwrite; when on, typing a character **overwrites the one on the right** (`editor/overtype.ts`). ⚠️ This status bar cell is the **only** visible place for "whether overwrite is currently on" (that key has no menu item). ⚠️ The switch lives in plugin state and **does not modify the document**, so it is discovered via `command-state.ts::签名`—`docs/09` §2.2 records the symptom of that cell being missed (on but never shown) |
| The "Extensions" toggle (**appears only when the entire top bar is not drawn**) | One `nota-columns-symbolic` + hover tooltip "Show / Hide Extensions Bar" | `插件栏` (`useStatusBar` connects the second entry point): `开: dockOpen` / `切换: setDockOpen(v => !v)` | ✅ **Added 2026-10-16**: it originally only lived at **the far right of the top bar**, and the top bar is **entirely `return null`** when `hideMenuBar` (§2.1)—not moving it over would mean "once the menu bar is hidden, the extensions bar can never be opened again". ⚠️ **Three entry points, one state** ("View → Extensions Bar" + the one in the top bar + this one). ⚠️ The criterion is `usingNativeMenu || !menuBarOpen`, **verbatim the same** as that boolean in `TopBar` (see the two comment lines in `src/App.tsx`) |
| **Right · the "×" at the far right end** (2026-10-04, item 49) | No text, one `nota-close-symbolic`. `title` / `aria-label` are both "Collapse Status Bar" | Click it → `useStatusBar`'s `onHide` → `设界面({ show_status_bar: false })`, and `设界面` is exactly that `setChrome` of `App.tsx` —**it writes the same cell as the menu "View → Status Bar"** | ✅ **Added 2026-10-04** (the wording of `docs/07` item 49: "every closable panel has an in-place ×, and the three entry points converge on the same setter"). ⚠️ **Only closes, does not open** (the menu item is the toggle): if `!` is written while that × is not on screen, clicking it would **open the bar**. ⚠️ It **does not follow** the two hover-only ones (`.status-aux`): closing this bar is this bar's own business. ⚠️ **Placed inside `.status-right`** (not as `footer`'s third child), otherwise `space-between` would push the word count cell to the middle. ⚠️ **Reopening is only possible via the menu** (this bar has no "come back" entry point—unlike the menu bar which has a separate `Alt+M`; hiding the status bar does not affect any other entry point) |
| When there is no document | **Still draw those two toggles + the × at the right end**, leaving only the focus cell on the right | — | ⚠️ **Must not write the word "Ready" anymore**: that sentence, along with "left half shows path / unsaved", was deleted entirely (see below). ⚠️ **The lesson of BUG-45 still holds**: when there is no document, **both toggles + the focus balance must be drawn**, omitting only the statistics cell. ⚠️ **The three new things added on the evening of 2026-09-30 (that one number + the two hover-only ones) are omitted together**—they all describe "**how much content this document** has", and with no body text there is nothing to toggle. ⚠️ Do not casually keep the spell check one: `editor.spellcheck` itself is global, but toggling it where there is no document produces no observable result, and leaving it there only makes people think it is broken. ⚠️ **That × is not omitted**: it is about "whether this bar is drawn", unrelated to whether there is a document (same as the two toggles) |

⚠️ **The deleted cells and their respective new landing points**:

| Originally in the bottom bar | Where it is now |
|---|---|
| Document path / "Unsaved" | **No replacement**—the tab shows the file name, and so does the window title (`ui/useWindowTitle.ts`); writing it again in the bottom bar would be a third copy |
| "● Modified" | Same as above; that small dot is on the **tab** (`.tab-dot`, `TabBar.tsx`). ⚠️ It disappears after saving—**this is `dirty`'s only visible exit**; do not delete it as decoration |
| Mode name ("WYSIWYG" / "Source" / "Split") | Changed to **the on / off of that `</>` toggle**: from "telling you which mode" to "press to switch mode". ⚠️ The name itself **now only appears on those three items in the "View" menu** (since 2026-10-07—the earlier one was set in the **Preferences → Editor → Editing Mode** dropdown, which was deleted along with "mode no longer persisted") |
| "Strict" | The settings page "Markdown → Strict Mode" cell is enough; it is off by default and is a minority setting, so keeping a permanent "off" is like turning the status bar into a list of switches |
| "N characters" "N lines" "about N minutes" | **Merged into the `title` of that one number on the right** (expanded only on hover). ⚠️ The counting logic has not changed by a single character; what changed is only "how many are drawn on the bar" |

⚠️ **The "short name" column of `ui/view-modes.ts` was deleted in the same batch**: it was originally written for the first cell of the status bar,
and since the bottom bar no longer displays the mode name, this column has **no readers at all** (keeping it would be a dead column with a comment saying "for the status bar"
while the status bar no longer uses it). The same table now has only the `VIEW_MODE_LABELS` column
—**do not add a second column back**.
⚠️ **Since 2026-10-07 even that column has no readers**: its reader was originally the "Preferences → Editor → Editing Mode"
dropdown (deleted along with mode no longer being persisted). That file **was not deleted**; the reason for keeping it is that the `Record<ViewMode, string>` in the table below
is **the only place that will fail to compile on the spot when adding a fourth mode**—the reason is written in
that file's header; do not clean it up just because "nobody imports it".

⚠️ **Stop writing "six items"/"four items"**: `AGENTS.md` §2 and `docs/10` §4 both used to say "six items" (of which
the list that `docs/10` itself gave had only four items), and the 2026-09-24 round changed it to "four items" — **that was the previous accounting**.
The number on the bar now is **one**, with details in the hover. See §7.

⚠️ Both the count and the outline consume **`doc.text` — the backend mirror** (the result of `api.doc.list()`),
not the editor's live text, so while typing they move only **one debounce cycle late**; about 300ms for ordinary documents, up to about 1.5 seconds for large files.
For the definitions and error margins, see `docs/05` §Outline and Word Count.

### 2.5b Degradation notices (type recognized by file name / large files) — since 2026-09-28

**No new controls are drawn in this section**; it records "why sometimes, when you open a file, the mode differs from
the one written in the settings". The criteria are in `editor/file-kind.ts`, and the handling is in `ui/useFileKindMode.ts`.

| Case | Notice (English original; for Chinese see `i18n/zh-ui.ts`) | Afterwards |
|---|---|---|
| The suffix **does not belong** to the Markdown family (outside the six kinds, `.py` / `.json` …) | `“{0}” is not a Markdown file, so it opened in Source mode.` | Always switch to **source mode**, and **do not attach** Markdown grammar or coloring (`editor/source.ts`'s `纯文本`) |
| It is Markdown but **exceeds 200,000 characters** | `“{0}” is very large ({1} characters), so it opened in Source mode to keep typing responsive.` | Switch to **source mode** (Markdown grammar stays attached — it really is Markdown) |

⚠️ Three definitions that differ from elsewhere:

1. **The notice pops up only once, when it becomes the foreground document** (`ui/useFileKindMode.ts`'s `提示过`) —
dragging five files in at once and popping one notice for each of the other four would be spam; and when the user switches over is exactly when he needs
to know "why is this in source mode".
2. **Each document is judged only once** (what is judged is **how large it was at the moment of opening**). The criteria include "how long the document is", and length changes —
if it followed along, the symptom would be **the editor switching itself to source mode while you write**.
3. **Degradation overrides the setting, but a manual mode switch by the user releases this document** (`App.tsx`'s `updateSettings`
line). ⚠️ The `</>` toggle in the bottom bar reporting on / off reflects the **actual** mode (see §2.5) — that is not "the setting failed to take effect".
⚠️ **Before 2026-09-30** this sentence said "the first cell on the right of the status bar shows the actual mode"; that cell (the mode name)
was removed in the same batch, the criteria did not change, only the outlet changed from "writing a name" to "a light".

### 2.6 Notice bar (`Toasts`)

| Control | Text | Callback | Current status |
|---|---|---|---|
| Message | Arbitrary | None | ✅ |
| Close | `×` (`title="关掉"`) | `onDismiss(id)` → remove from the list | ✅ |

Behavior: `toast(message, level, ttlMs?)` generates a local id and then appends (⚠️ **since 2026-09-25 this whole thing lives in
`ui/useToasts.ts`**; `App.tsx` only destructures the three names `toasts` / `toast` / `dismiss`);
`error` lives 8000ms, the rest 3200ms;
⚠️ **`ttlMs === 0` = does not disappear automatically**, it only waits for the user to click that ×. Currently the **only** place using it is
failure to read settings at startup (see the "Startup" paragraph below): it describes a **state**, not "something just done";
if it went away by itself after 8 seconds, the user looking back would still see a setting that "changed itself back to default", which amounts to saying nothing.
`role="status" aria-live="polite"`. ⚠️ **Draw it ourselves instead of using `window.alert`**:
alert **blocks the entire WebView**; popping an alert halfway through typing in the editor interrupts the IME composition state.
⚠️ **The same definition now covers the whole repository**: the only former exception was
`window.confirm` in `closeDoc`, which since 2026-09-22 has been replaced by the self-drawn `ui/ConfirmDialog.tsx` (see below).

**What it looks like (a CSS section only added on 2026-09-25)**: before this, `.toasts` / `.toast` had **not a single style rule**,
and what you saw on screen was the browser default style (a full-width white bar, a UA-drawn ×), which neither followed the theme
nor looked like "a notification that goes away by itself". The current styles are in `styles/toast.css` (the section split out of `app.css` on 2026-09-29), and the rules are:

| Item | Value | Why |
|---|---|---|
| Position | Fixed to the bottom-right corner, 16px from the edges, `z-index: 80`; when the bottom bar is visible, add the status bar and tab bar heights on top | The bottom-right corner does not compete with the body text for space; `80` is below dialogs and above panels; notifications must not cover the bottom tabs or the status bar |
| Container | `pointer-events: none` (the card restores itself) | An empty column should not eat clicks on the editing area underneath — otherwise that bottom-right area can never be clicked |
| Card | Max width 360px, a 3px color strip on the left | The color strip is the **only** level signal; the background follows `--bg-raised` and does not invent its own color set |
| Color strip | Default `--fg-faint`, plus `.toast-warn` / `.toast-error` / `.toast-success` | The four `level` are in `ui/Toasts.tsx` |
| Animation | `toast-in` entrance; **not played** under `prefers-reduced-motion` | Same as above, respect the system setting |
| Message | `overflow-wrap: anywhere` | Error messages often contain a long path; without wrapping it would push itself off screen |

### 2.6b Confirmation dialog (`ConfirmDialog`) — since 2026-09-22

| Control | Text | Callback → final action | Current status |
|---|---|---|---|
| Title | Given by the caller (e.g. "Unsaved changes") | None | ✅ |
| Body | Given by the caller (e.g. ""Untitled 1" has not been saved; closing will lose these changes.") | None | ✅ |
| "Cancel" | "Cancel" | `onAnswer(false)` | ✅ Default focus is **not** on it |
| Confirm button | Given by the caller (default "OK"); dangerous actions are drawn red with `.btn-danger` | `onAnswer(true)` | ✅ **Auto-focused** |

Keyboard: `Esc` → cancel, `Enter` → confirm; clicking the background (`mousedown` lands on the backdrop) → cancel.
⚠️ **Since 2026-10-04 focus is trapped inside the dialog** (item 50): Tab / Shift+Tab **wrap around** within the dialog,
and `focusin` as a fallback pulls escaped focus back to the dialog container (`.confirm-dialog` with `tabIndex={-1}`),
implemented in the shared `ui/useModalTrap.ts` (extracted from the set `SettingsDialog` first had on 2026-09-25).
⚠️ **That hook, when it claims `Esc`, does `stopPropagation`** (added in the same batch on 2026-10-04, reason in the hook):
it is bound to window's **capture** phase; without intercepting, the same `Esc` after bubbling would also reach other
`window` listeners — with two dialogs stacked, **one `Esc` closes both** (caught by `docs/06` §5.49).
⚠️ **It is a controlled component**: it does not hold "open or not" itself, nor the answer — in `App.tsx`
`askConfirm()` returns a `Promise<boolean>`, which is fulfilled by the button click (`answerConfirm`).
⚠️ `confirmResolve` is **a single ref, not a queue**: today all call sites are triggered directly by user actions
(closing a document), so there is no concurrency; if two really did pop up concurrently, the later one would leave the earlier one's Promise hanging forever.
⚠️ **Since 2026-09-24 these two refs and this pair of `useState` have moved together to `ui/useDialogs.ts`**
(`askConfirm` / `answerConfirm` / `askPrompt` / `answerPrompt` + two `*Req`) —
there is only one reason for the move: `App.tsx` was up against the 1000-line limit, and this block knows nothing about "who is asking, asking what".
**The `ConfirmDialog` component itself has not changed**, it is still controlled, and `onAnswer` still takes those two callbacks.

### 2.6d Single-line input box (`ui/PromptDialog.tsx`) — since 2026-09-24

Used when `fmt.link` / `fmt.image` need to ask "what is the address". The shell is the same as the confirmation dialog
（`.confirm-backdrop` + `.confirm-dialog`）。

📌 **Since 2026-09-24 it has one caller + plugins**: the format menu's "Insert Image" (since 2026-09-26 replaced by
`ui/ImageDialog.tsx`, see below), and **plugins** (the `prompt` declared by panel buttons and menu items,
all going through `ui/plugin-prompt.ts::问参数`).

⚠️ **Since 2026-09-26 "Insert Image" no longer asks in this box**: it was replaced by `ui/ImageDialog.tsx`
(see §2.6e), because inserting an image has two sources, and "what happens after insertion" depends on settings — a
single-line input box cannot hold that. So in the table below, the row "the image one is 'Image' / 'Image address' plus 'Alt text'"
**is of historical significance only**. ⚠️ **Since 2026-10-07 "Hyperlink" also no longer asks in this box**: it was replaced by
`ui/LinkDialog.tsx` (two fields + a "Remove link" button, see §2.6i), because that command's primary field
(the address) is exactly the reverse of this box's primary field (**the first**). ⇒ **Today only the plugin side still goes through this box**:
the `prompt` declared by panel buttons and menu items (`ui/plugin-prompt.ts::问参数`). None of the
"Insert…" items in the menu **use it at all** (hyperlink → §2.6i, image → §2.6f).

| Control | Text | Callback → final action | Current status |
|---|---|---|---|
| Title / label | Given by the caller (e.g. "Hyperlink" / "Link address"; the image one is "Image" / "Image address", plus "Alt text"; the plugin one is `prompt.label`, and for buttons the button's text is used as the title) | None | ✅ |
| Input box | `placeholder` given by the caller | `Enter` → confirm, `Esc` → cancel | ✅ **Focused on mount** |
| Second field | Drawn only when `secondLabel` is given (the image's "Alt text"; **the plugin's `prompt` has only one field**) | Same as above | ✅ |
| `secret` | Draws the primary input as a password box (dots) | None | ✅ Added 2026-09-24, for plugins that need an API key |
| "Cancel" / confirm button | Same as the confirmation dialog | `onAnswer(null)` / `onAnswer(value, second)` | ✅ |

⚠️ **`secret` only masks the screen**: the value itself is still handed over as-is and **stored as-is in plaintext in the plugin's settings file**
(`docs/12` §4.5). It is not for encryption, it is so that people nearby cannot see the value.
⚠️ When `secret` is present, `autoComplete="off"` **is required**: the WebView's password manager will pop up asking
"Do you want to remember this", and what is entered here is an **API key**, not a login password — once that popup appears,
the user first has to figure out "does this count as my account password".
⚠️ **The UI does not say this box is "secure"** — it only blocks people nearby.

⚠️ **An empty primary field = treated as cancel** (`value.trim() === "" → null`), **not** sending an empty string.
The plugin path relies on exactly this: it simultaneously prevents "git receiving an empty commit message" and
"the AI sending an empty string as a question to the internet". ⚠️ **Cancel ⇒ the command is not called at all**, not "called with an empty argument".

⚠️ `Enter` / `Esc` are attached to **the input box itself**, **not bound to `window`** (unlike the confirmation dialog):
pressing `Esc` in the input box should mean "dismiss the IME candidate window"; binding it to `window` to grab `keydown`
would swallow that keypress — a Chinese user pressing Esc to cancel character selection would instead lose the whole dialog.
⚠️ **Since 2026-10-04 there is an extra layer here** (item 50): the focus trap is attached by `ui/useModalTrap.ts`
(along with an Esc — **not accepted during composition, both `isComposing`/229 check**, so the reason above still holds;
it fills the hole of "pressing Esc while focus is on a button"). Both Esc paths lead to `onAnswer(null)`, and repeated calls are idempotent.

⚠️ **Why not just use `window.prompt`**: it is **disabled by default on WebKitGTK**,
and the call **silently returns `null`** — clicking "Format → Hyperlink" does nothing, and it looks like that menu item is broken.
This is the entire reason this section exists, and it is **two symptoms, the same mistake** as the `window.confirm` above:
using the browser's modal dialogs for something a desktop app should draw itself.
⚠️ Like the confirmation dialog, it is **controlled**, with all state in `ui/useDialogs.ts` (see the end of §2.6b).

**Why draw it ourselves**: `window.confirm` **blocks the entire WebView**, and "closing a document that has not been saved"
can happen at any time, and mostly happens right after the user has just typed — it would interrupt the Chinese IME composition state.
This is the same reason as `Toasts` avoiding `alert`, except that side did it first and this side missed it (`docs/07` item 29).

### 2.6c Slidev "installed or not" — ⛔ since 2026-09-25 **the host no longer has this panel**

⚠️ **The `ui/SlidevPanel.tsx` described in this section has been deleted**. Since 2026-09-25 Slidev is an **extension**
(`plugins/slidev/`), and the whole "installed or not" judgment and wording moved into the plugin's own panel
(`nota.ui.register_panel` + `nota.ui.review`, see §2.2b and `docs/13` §8).
On the host side only the **mechanism** remains (`devserver.rs`: probe, start, health-check, tear down), and what `devserver::probe`
returns as `Probe` **contains not a single human-readable sentence** — the sentences are written by the plugin itself.

Therefore: **to change the "installed or not" UI, change `plugins/slidev/main.lua`, not here.**
Delete `plugins/slidev/` entirely and this feature should cease to exist altogether (this is exactly the acceptance criterion for "splitting out the extension",
and the `ui/PluginDock.tsx` file header says the same thing). The confirmation-dialog-shaped block in the host **was kept** —
the pandoc path still uses it (§2.6e), only the CSS class was renamed from the then `slidev-*` to `gate-*`
(`styles/gate.css`: the shape is not exclusive to Slidev).

### 2.6e pandoc "installed or not" panel (`ui/PandocPanel.tsx`) — since 2026-09-25

When you click "File → Export → PDF… / Word… / the other items", if **pandoc has not been probed successfully** you see this first.
The shell borrows the confirmation dialog set (`.confirm-backdrop` + `.confirm-dialog.gate-panel`), styles in `styles/gate.css`
(⚠️ not `styles/slidev.css` — that name disappeared along with the §2.6c panel; pandoc uses this shape too,
so the name should not be tied to Slidev). Reason: Nota cannot convert those formats itself; it borrows the pandoc in the system to convert,
so the first thing after clicking is **probing** — do not make the user wait through a failure for nothing. If installed, **this panel does not appear** and it goes straight to the save dialog.

| State | Symbol | Primary button | Current status |
|---|---|---|---|
| Detecting (`probe === null`, only on "Re-detect") | `.is-busy` spinner | "Detecting…" **disabled** | ✅ Verified |
| `ready` (pandoc present on this machine) | `.is-ok` green ✓ | "Start exporting ⟨format name⟩" | ⚠️ Unreachable (if probed successfully the panel does not open); if it really is reached there must still be a path |
| `missing` + **built-in PDF available** (target is PDF and `fallback_pdf`) | `.is-warn` orange ! | **"Export with Nota's own layout"** | ✅ Verified (`NOTA_PANDOC_CMD` points to a nonexistent command) |
| Other `missing` | `.is-warn` orange ! | "Go to the official site for the installation guide" | ✅ Same tier as above, with a non-PDF format |
| `unknown` | `.is-ask` gray ? | "Try anyway" | Same as Slidev: probing produced no result |

⚠️ **It must make clear that PDF has a second path**: PDF is the only format in the format table with a fallback; the user has a tool that can produce PDF,
and the panel should not hide it — so when pandoc is not installed and `fallback_pdf` is true, **the primary button is its own set**,
not "go to the official site". ⚠️ Conversely, **"Try anyway" is always kept** (except when the primary button already is it):
probing is an **educated guess**, not proof (pandoc may be installed outside PATH, and `NOTA_PANDOC_CMD` can point to it too).

| Control | Content | When drawn |
|---|---|---|
| `pre.gate-detail` | The command's own output (`command not found` etc., **not rewritten**) | `detail !== ""` |
| `dl.gate-facts` | **Command** · **Version** (drawn only if obtained) · **Layout engine** (drawn only when the target is PDF) | `probe.command !== ""` |

⚠️ The wording of the layout engine row is "**not found in PATH**", not "not present" — the engine may be outside PATH,
which does not constitute a verdict of "cannot produce PDF" (the `pdf_engine` comment in `pandoc.rs` says the same thing).

Keyboard: `Esc` → close; `Enter` → trigger the primary button; click the overlay → close. ⚠️ The listener is bound to `window`'s **capture phase**
(focus may not have landed yet), and the focus effect's dependencies include `primary.label` — when the conclusion changes, the primary button is a different button.

⚠️ **All the judgment wording is in the backend-written `message`** (Chinese), and the frontend does not rewrite a single word — the wording comes from
`pandoc.rs`, not from the already-deleted panel in §2.6c.

⚠️ **The "Detecting" segment is the only place in this shape that uses a disabled button instead of a busy state**: probing takes up to 20 seconds
(the upper limit for a custom command hanging; normally one or two seconds), during which the panel stays open and the primary button is "Detecting…" and disabled.
The reason is that the user has no other choice at this moment, and the panel itself is the explanation that "work is in progress".

### 2.6f Insert Image (`ui/ImageDialog.tsx`) — since 2026-09-26

The dialog you see after clicking "Format → Image" or that toolbar icon (of the three entry points, only this one "asks for parameters",
The other two are **Paste** and **Drag-in**; they do not prompt, see the end of §2.6f).

The shell still borrows the confirmation-dialog set (`.confirm-backdrop` + `.confirm-dialog.prompt-dialog` — ⚠️ **deliberately reusing
the prompt box's classes**, so it looks like that box and has only one set of keyboard behaviors). Three fields:

| Field | Content | Notes |
|---|---|---|
| Source | Two **tabs**: "Local file" / "Network address" (`div.image-src-tabs[role=tablist]`, the selected one carries `.btn-primary`) | ⚠️ Not a dropdown: the two paths are completely different downstream (the local one can use "Browse…" to pick a file, the network one must download) |
| Address | `input.prompt-input` (the label and `placeholder` change with the tab) | ⚠️ **Both tabs share the same state**: switching tabs does **not** clear what has been typed (so the user does not have to retype after picking the wrong tab). Submitting empty = **Cancel**, same rule as `PromptDialog` |
| Alt text | `input.prompt-input`, may be left empty | After picking a file via "Browse…", fill it in with the filename minus extension **only if it is still empty** (just a default value) |

| Control | When it is drawn | Notes |
|---|---|---|
| `button.btn` "Browse…" | **Only on the "Local file" tab** | Uses the system file picker (falls back to the in-app UI on failure), filter has 8 extensions (same set as `image.rs::认得的后缀`, the mapping table is in `docs/03` §9.1). ⚠️ Cancel returns `null`, which is not an error |
| `p.prompt-hint` | Always | Only says **what the setting currently is**, does not predict which address will ultimately be written — predicting would require recomputing the host's formula here (file header lines 12–21) |
| Second sentence in the hint | **Only when this document has never been saved** | Those four "copy to…" actions all need a document directory, and the host will **error**; better to say so up front than let the user hit it once. The criterion is `request.文档存过盘` passed in from the frontend |

⚠️ **Not a single character in this box counts as a path**: whether `./assets` is written as `assets/x.png` or `./assets/x.png`,
what to do when names collide, whether network images should be downloaded — **all of it is in the host** (`src-tauri/src/image.rs`,
about thirty test cases over there). Recomputing it here would be two implementations, and they will eventually diverge.
⚠️ So what it returns to the host is a three-way choice of **"where the image comes from"** (`{kind:"path"}` / `{kind:"url"}` /
`{kind:"base64"}`), not an address.

⚠️ **The other two entry points do not go through this box** (`ui/useImageInsert.ts`): **Paste** (`Ctrl+V` an image)
and **Drag-in** (drag a file in from the file manager). They have no "ask for parameters" step and drop an image directly.
⚠️ These two paths **cannot be fed** in headless X (synthetic input cannot produce a real clipboard image, nor XDND),
so the on-device acceptance status of this section is **not verified** — recorded truthfully in the `docs/07` §4 cell.

### 2.6g "About Nota" (`ui/AboutDialog.tsx`) — 2026-09-28 redone following GNOME's About window

Standalone About mounts the same language-development overlay as the main and
Settings windows, including its stylesheet. With Developer Mode and language
development enabled, every ordinary About row label is a 700 ms edit target
while its arrows and click behavior remain unchanged. Visible accelerator
suffixes such as `(W)` are ignored only after exact translation lookup fails,
so ordinary source strings ending in parentheses still keep exact-match
precedence.

On 2026-09-28 the user gave a screenshot of GNOME "Terminal"'s About window, with the exact words "Make the About screen like this. Use 0.3 for the version, leave the website blank for now."
So it went from a `ConfirmDialog` (about twenty lines of body text, `hideCancel: true`) to a **real dialog**:
**home page + subpages + two rows of external links**, `src/ui/AboutDialog.tsx`.
⚠️ That `ConfirmDialog` was **costed out** back then (the old file `ui/useAbout.ts`'s header said "split it when we actually need section jumps / collapsible /
icon-bearing content") — **that day has come**, `ui/useAbout.ts` is **deleted entirely**, and its state is merged into `ui/useDialogs.ts`
(`ui/AppDialogs.tsx` already held that object, so `App.tsx` did not gain a single line).

⚠️ **On 2026-10-04 this page was changed again per three sentences from the user**:
> "Troubleshooting records build info (e.g. build timestamp, machine, build tool dependencies)"
> "Legal info shows 'BSD-2-Clause License' as a hyperlink; clicking opens a window that displays it independently"
> "Troubleshooting is for storing build info and local machine info. Add a dedicated new column called permission list. Show permission descriptions and notes in table form."

The three sentences landed in three places: **Troubleshooting became a page of machine info**, **permissions got their own page and became a table**,
**the license name became a hyperlink that opens another box**. The overall rule is the same-period sentence "delete the big blocks of useless AI-flavored descriptions under the various menus"
(the user chose **"delete all"** for the deletion scope), so this page and the explanatory copy in the settings pages were cleared out in **the same batch**.

| Location | Content | Current status |
|---|---|---|
| Home page | Logo (128×128, embedded using the `ui/nota-mark.ts` approach) + `Nota` + **`Leo Lee`** + **version pill** | ✅ If the version number cannot be obtained, draw "Unknown" first. 📌 **2026-10-19: clicking the version pill five times in a row within 2.5 seconds toggles developer mode**; when enabled, two pages "Advanced Settings" and "Developer Mode" appear in the settings left column respectively, and when disabled both pages immediately leave the visible navigation. The person name and copyright are from the same source in four places (this page / legal info / LICENSE / Cargo authors) |
| The two **rows** on the home page | "Website `(W)`" "Report Issue `(R)`", with `↗` at the row end, clicking hands off to the system browser (`openUrl`) | 🟡 **Today both URL constants are empty strings, so the two rows are not drawn at all** (rule ②: drawing a button that does nothing when clicked is more like being broken than having one fewer row). Fill in `src/ui/AboutDialog.tsx` and the two constants above appear; ⚠️ **no prompt is shown** when it fails to open (this item does not change the document nor affect what the user is doing) |
| The six **rows** on the home page | "Software Update `(U)`" "Troubleshooting `(T)`" "Permission List `(P)`" "Usage Notice `(N)`" "Credits `(C)`" "Legal Info `(L)`", with `›` at the row end, navigating into subpages | ✅ In the subpage the top row is "‹ Back", and the × in the top-right corner is always present |
| Home page · Getting Started | A separate row "Getting Started `(G)`", opening the compact optional guide | ✅ The official build no longer opens it at startup; only an explicit distribution onboarding mode can do so |
| Home page · Software Update | "Software Update `(U)`" navigates into `ui/SoftwareUpdatePane.tsx`; the update-available toast action opens this page directly instead of stopping at the About home page. Shows current version, manifest version, install type, download progress and update method | 🧪 Experimental feature. Both checking and applying the replacement go through the host `nota_update_check` / `nota_update_install`; during the download phase `nota_update_cancel` can be called to terminate, the frontend cannot pass a URL, and dev builds only show the rebuild command. The manifest is read from the current Release's `latest.json` asset; the fixed entry point discovers the latest eligible release via the GitHub Releases API. Eligibility requires a versioned `v<digit...>` tag and a `latest.json` asset, so non-versioned test Releases cannot cause update failures. The host pushes chunked download progress via `nota:update-progress`; checking and installing each have an in-process single-flight gate. The pane requests installation through the owning editor. The editor confirms unsaved documents before installing; standalone Settings delegates to that editor and cannot install or restart independently. After the package is ready, the external process waits for Nota to exit, replaces it, and restarts the editor without a utility-window role. macOS shows a dedicated application-bundle install type and reports blockers when Nota is running from a disk image or App Translocation, or when the build/package lacks the Ed25519 update signature. The download replacement rules are in the regular "Settings → General → Downloads". |
| Subpage · Troubleshooting | **Two tables**: **Build info** (package version / build time / build host / build platform / target triple / build profile + `rustc` `cargo` `node` `npm` `tauri` `webkit2gtk` `gtk` `mlua` eight version rows) and **Local machine info** (OS / kernel / architecture / GTK version / WebKitGTK version) | ✅ Changed to this on 2026-10-04 (user: "records build info (e.g. build timestamp, machine, build tool dependencies)" + "for storing build info and local machine info"). ⚠️ Data comes from `api.diagnostics.collect()` (`src-tauri/src/diagnostics.rs`), **pulled only when navigating to this page** (pulling on opening the box would be wasted), and not re-pulled once pulled. ⚠️ **Empty strings are drawn as "—"** — the reason this page exists is to "ask everything at once when something goes wrong", so it must never be blank because one item is missing. ⚠️ The eight **program names and package names** in the left column are **deliberately not translated**. ⚠️ It used to hold the permission list, which **has been moved wholesale to "Permission List"** |
| Subpage · Permission List | **One two-column table** (**Permission description** ｜ **Notes**), ten rows, with the rules and sources below the table | ✅ A page newly opened on 2026-10-04 (user: "Add a dedicated new column called permission list. Show permission descriptions and notes in table form"). ⚠️ It used to be a list of "name + a paragraph" inside Troubleshooting. ⚠️⚠️ **This table must be `table-layout: fixed` + give the left column `width`** (`.about-table-2col`, `overlay.css`): relying only on the default auto layout, that shared `overflow-wrap: anywhere` squeezes each cell's min-content width down to one character, and the two columns **get squashed into a lump with the right column pressed right against the left** (caught by visual inspection on 2026-10-04, recorded on site in `docs/06` §5.49) |
| Subpage · Usage Notice | Localized `software-notice.zh.html` / `software-notice.en.html` rendered in the same About window | ✅ Moved out of startup onboarding on 2026-12-13 to remove the repeated launch interruption |
| Subpage · Credits | A **table beginning with Nota (BSD-2-Clause)**, then Tauri / React / Milkdown·ProseMirror / KaTeX / Mermaid / mlua·Lua / vscode-icons / Pandoc / **SCOWL** | ✅ Nota is first so modified distributions retain the upstream project and license attribution without adding another credit. ⚠️ Only list things actually used and user-visible; the complete dependency manifest remains `THIRD-PARTY.md` |
| Subpage · Legal Info | License hyperlink and copyright line, opening the canonical license in the same About window | ✅ The license body is read from the repository root `LICENSE`; distribution-specific terms remain on this page when supplied |

⚠️⚠️ **The "Permission List" table is a "declaration"; the implementation is elsewhere in code — if the two do not match, it is a lie.**
Sources fall into three categories: the first three rows = `src-tauri/capabilities/default.json`'s `permissions` (copied item by item);
row 4 = `src-tauri/tauri.conf.json`'s `assetProtocol.scope` and `csp` in the same file;
the rest = what our own `#[tauri::command]` actually does. **If any of the above is changed, this table must be changed in the same batch**.
⚠️ The row in the table "the three things forced focus uses" (① knowing whether it is the current window; ② popping up a topmost fullscreen window; ③ making a sound)
and the explanatory popup on first entering forced focus (end of §2.11) **say the same thing; the wording in both places must be consistent, and changing one requires changing both**.

⚠️ **On 2026-10-04 two blocks were deleted from this page**; do not go looking for them in old docs again:
① **the seven items under "explicitly not requested"** (the old doc said "these seven are what the user really wants to know") —
the user chose **delete all** this round; those seven items count as "explanatory copy" and are gone along with their three source notes;
② **the line at the bottom of the Credits page "For the full list (including respective licenses) see THIRD-PARTY.md"**.
⚠️ If it really must be mentioned, mention it at the one place currently in `src/ui/AboutDialog.tsx`; there is no trace of it anywhere else now.

⚠️ **Two implementation rules** (both in `AboutDialog.tsx`'s file header):
① **The table is built at render time, not as a module-level constant** — `t("…")` only has correct translations once the language is settled;
at module-level evaluation the language is not yet settled, and afterwards **nothing will notify it to recompute** (same as the `ui/PluginDock.tsx::能力名` item);
② **The two marks at the row end are text glyphs, not icons** (`›` / `↗`, plus the back `‹`) — among this repo's 96 Folio icons
there is no chevron / external-link arrow (`ui/Icon.tsx`'s name table has neither), and adding a resource for one character is not worth it.

⚠️ **The license box** (`ui/LicenseDialog.tsx`, added 2026-10-04): the full text is read via Vite's `?raw`
from **the `LICENSE` at the repo root**, **no second copy is made**. ⚠️ It opens **in-process** —
handing off to the system browser would require `opener:allow-open-url`, and actually opening an OS window would require adding `core:window:allow-create`
or similar capabilities; this path touches neither (that judgment is recorded in `docs/10`'s permission table).
⚠️ It and the About box **both have z-index 200**, ordered by DOM order (it is drawn **after** the About box),
so `Esc` **must have ownership**, otherwise a single `Esc` closes both layers at once. ⚠️ Here **both guards are required**,
and **missing one leaks** (actually hit during visual inspection on 2026-10-04, see `docs/06` §5.49):
① when `ui/useModalTrap.ts` claims `Esc` it **needs `stopPropagation`** — it is bound to window's
**capture** phase; without intercepting, the same `Esc` would still finish bubbling and land on the `AboutDialog` item;
② the line "return if the license is open" in `AboutDialog`'s `Esc` effect is **the second guard**,
handling "the focus/event path bypassing the `useModalTrap` step". ⚠️ With only ② written, the symptom is
"one `Esc` makes both layers disappear" — which is exactly what that batch of visual inspection caught.

⚠️ **The mnemonic-key parentheses use HTML `accesskey`** (`Alt+W` / `Alt+R` / `Alt+T` / `Alt+P` / `Alt+C` / `Alt+L`).
The `Alt` combinations occupied by this repo's menu bar are `M` / `P` / `↑` / `↓` / `1`–`5` (`ui/commands.ts`); these letters are all free and do not collide.
⚠️ **Whether `accesskey` is actually recognized on WebKitGTK has not been verified by opening a window** — recorded in `docs/07`'s ledger.

⚠️ The shell (`.confirm-backdrop` / `.confirm-dialog`) is **shared** with other boxes: it looks the same and behaves the same
(`Esc` off, click-mask off, `Esc` in a subpage also **closes the entire box** rather than returning to the home page),
the styling should not have two sets (the "the five sections use the same shell layer" passage in the `src/styles/overlay.css` file header). This file only adds those few items in `.about-*`.

⚠️ **The two CSS rules for scrolling and line wrapping were moved over from `.confirm-message`, not re-shot** (2026-09-28):
The "Troubleshooting" page has about twenty entries, so **the body area scrolls on its own** (`.about-page-body`'s `max-height: 55vh`
+ `overscroll-behavior: contain`), and **the title row and the back button do not scroll along**—you still need to be able to press back halfway through scrolling;
this item is the key to whether that page is usable. ⚠️ Those two values were originally added to `.confirm-message` for **this box**
(it was a single message at the time); after this page moved away, that item **stays as before**—the first-explanation passage in `ui/useFocusIntro.ts`
and the trust-signature passage in `ui/usePlugins.ts` are also not short, and `askConfirm` is a public layer,
**do not read it as "only the About box is using it"** (the two comments in `src/styles/overlay.css` were corrected in the same batch on 2026-09-28).
⚠️ **The scroll area must leave `padding-right`** (`.about-page-body` and `.lic-text` are 12px each, 2026-10-04):
WebKitGTK on this machine uses **overlay scrollbars** (no track, directly on top of the content); without leaving space,
**the last character of the longest line gets covered by that bar**. `scrollbar-gutter` cannot control overlay scrollbars.
⚠️ **Focus must be reassigned once when switching pages** (to "the topmost button on the current page": × on the home page, back on a subpage)—
otherwise, after navigating into a subpage, focus remains on the button from the previous page that was unloaded, and `Tab` will recount from the beginning of the document.

📌 **Extension updates in 0.7.0-beta**: an "Extension Updates" row is added at the top of the same page, providing "Check for Updates" and
"Update All"; when a new version is detected for a single plugin, an "Update to …" appears on that plugin's row. Check results come from
`nota_plugin_updates`, and installation comes from `nota_plugin_update`. A plugin must first declare in its own manifest
`[update] manifest`; one `latest.json` can describe multiple plugins at the same time. Themes do not get automatic updates.

### 2.8 Slidev Preview — ⛔ as of 2026-09-25 it is **no longer a page of the host**

⚠️ **The entire chain described in this section has been moved away**: `ui/SlidevPreview.tsx`, that page's `@slidev`
(the hand-written built-in page in `PluginDock`), and "Open in New Window" (`nota_slidev_open_window`) have all been deleted.
Now the preview is simply **an ordinary panel declared by the plugin**—`plugins/slidev/main.lua` uses
`nota.ui.register_panel` to declare a block, and inside the panel it places a content block of `kind = "frame"`,
with the address filled in by the host (`lua/api/devserver.rs::填_frame`). The user's exact words were
"put a few features that not everyone can use into extensions, and then if the extension is deleted, that feature will completely cease to exist."

So this section now records only **the remaining bit of host shape**:

| Aspect | Fact |
|---|---|
| Entry | The plugin's own menu item (`nota.ui.register_menu`, placed in the "Plugins" menu) + the panel in the plugin bar. ⚠️ **The `view.slidev` entry in `ui/commands.ts` has also been deleted** (a comment was left there explaining where it went)—it is no longer in the "View" menu |
| That `frame` block | **The only place in the whole repo that "embeds external content into the DOM"** (see `panel-nodes.ts` and `styles/dock.css::.panel-frame`): only `http://localhost:*` / `127.0.0.1` are allowed through, the CSP's `frame-src` pins it down, and the height is clamped between 120 and 2000 |
| View large image | Goes through **the user's own browser**: `nota.devserver.open_in_browser()`, ⚠️ **takes no parameters**; the address is the one the host itself assembles in `status`—the plugin does not even get a chance to express "I want to open X". ⚠️ This and `nota.ui.open_url` are **two different gates, do not merge them**: the latter's boundary is the **protocol** (only `https://` is allowed through; `http://` is deliberately blocked there), while the former's boundary is **ownership** (it can only be its own session). For the reason, see the comment in the plugin panel section: full-screen presentation and presenter view (dual screen) **only exist in a real browser**; an iframe embedded in a panel cannot provide them. ⚠️ **As of 2026-09-26 this plugin also requests `ui.open_url`**—but **not** for this "view large image": it is used only for "Go to the official site to see the installation guide" on the two tiers of "Slidev is not installed on this machine" (`https://sli.dev/guide/`, `docs/07` BUG-35). **The two gates each go their own way, do not merge them casually** |
| What is in the panel | **Three states** (since 2026-09-26; the third state was added back). **Running**: a line "Previewing" ("Title" · port N) + `frame` (height 520) + two buttons "Stop Preview" and "Open in Browser" + a sentence "Editing the document will automatically re-render". **Not running**: the sentence with the probe conclusion (possibly with `detail`) + the last 12 lines of the log + the buttons "Start Preview" / "Try Anyway" and "Recheck"; ⚠️ **on the two tiers where the probe says "it cannot run", there is also a "Go to the official site to see the installation guide" button**. **Not yet probed**: a sentence "Checking whether Slidev is available on this machine… (up to 20 seconds)" + "This page will update itself once the check is done. If you cannot wait, click the 'Check Now' button below." + a "Check Now" button—⚠️ **this state does not draw the fact table** (things that have not been looked at yet must not be put up there), and **it is the first frame when the tab is opened** (before `docs/07` BUG-36 was fixed, this frame was blank). It is all in `plugins/slidev/main.lua`; **to change the UI, change it there** |
| Fails to start | Present **Slidev's own output** (the last 30 lines, `devserver.rs::LOG_TAIL`) to the user. Only it can accurately explain causes such as a missing theme or a port already in use |

⚠️ **The 180 seconds of waiting for the port** (`devserver.rs::START_TIMEOUT`) is covered by **the plugin's `start` call**:
`nota.devserver.start` is **blocking**, so the plugin must have a busy state on its own panel. On the host side **there is no spinner**,
because at that time the host is merely waiting for a `spawn_blocking` thread.

⚠️ The preview is opened **for a particular document**: switching to another tab **does not touch it**, nor does it pour another document's body into it.
The criterion is in the plugin (it compares `nota.document.get_title()` with the one it stored); the host does not make that judgment for it.

⚠️ **It reads an entry file that Nota writes and feeds on the fly**: `devserver.rs`'s `写入口`—if there is a document directory, it is
written next to the document; otherwise it falls back to the data directory, with the file name carrying `doc_id` (`DevServerSpec::entry_name`).
Whenever the body changes, the whole file is rewritten (the `推给预览` in `nota_doc_sync` / `nota_doc_settle`),
and hot reload is handled by Slidev's own Vite. **Not a single byte of the user's own `slides.md` or saved settings is touched**
(this is exactly the compromise between "the preview must be real-time" and "must not modify the user's files").

### 2.9 Icons (`ui/Icon.tsx` + `styles/icons.css`) — since 2026-09-24

The action graphics in the UI come from **the 96 icons in Folio's `actions/`**, copied byte for byte into
`src/assets/icons/` (source/license/why they could be moved, see `THIRD-PARTY.md` §5).
Folio and Nota belong to the same author; these assets originally used the `folio-*` naming, and as of 2026-11-24
they were unified with Nota's self-drawn icons as `nota-*`, with the source and license records unchanged.
There are only two code files: `ui/Icon.tsx` (about 130 lines, name table + lookup + missing-image fallback)
and `styles/icons.css` (the mask drawing method for `.icon`).

| Aspect | Fact |
|---|---|
| Usage | `<Icon name="nota-format-text-bold-symbolic" />`, `size` defaults to 16 |
| Names | The `图标名` type = a hand-written `as const` tuple in `Icon.tsx`. **Using a wrong name will not pass `tsc`** (the key of `import.meta.glob` is `string`; without hand-writing this table there is no type protection) |
| Missing images | Checked one by one at startup; if any are missing, `console.error` once and draw `.icon-missing` (dashed box)—**visible**, not silently blank |
| Coloring | The 355 hard-coded `fill="#2e3436"` (GTK dark gray) occurrences in the SVG **do not participate in rendering**: `.icon` extracts them with `background-color: currentColor` + `mask-image`, so the icons **follow `color`** (hover / `data-on` / light and dark all follow along) |
| Mask declarations | The stylesheet and inline icon style use one `-webkit-mask-*` declaration set, which covers WebKitGTK, WKWebView, WebView2 and Chromium. Do not add the unprefixed alias beside it: duplicate declarations for one mask can leave stale composited layers after navigation repaints. `isolation: isolate` keeps the mask layer stable while sibling rows change color. |
| Accessibility | Icons are always `aria-hidden="true"`, with the name written on the button's `aria-label`. ⚠️ **`.sr-only` is deliberately absent**: adding it would require managing another layer of "text nodes being read twice"; there are few buttons here, so `aria-label` is simpler |

📌 **2026-12-19 icon compositing:** The mask pipeline is platform-neutral.
`.icon` uses `isolation: isolate`, and `vite.config.ts` emits every
`src/assets/icons/*.svg` as a URL asset rather than inlining it into a CSS
custom property. The Extensions navigation entry uses the same
`nota-plugin-symbolic` mask as every other settings row. There is no
`data-platform` icon selector.

**Which controls use icons and which are still text**:

| Uses icons | Still text |
|---|---|
| Toolbar: bold / italic / strikethrough / unordered list / ordered list / code block / clear formatting / link / image / **quote / task list / H1 / H2 / H3** | Menu bar (menu items are text by nature). 📌 **Since 2026-10-17 the heading buttons are toggles**: if the current block is already the same heading level, clicking again reverts it to body text; clicking H1 on an H2 still changes it to H1. 📌 **2026-10-25**: H1/H2/H3 are also changed to Nota self-drawn SVG, no longer using UI font glyphs; CDE provides a hard-edged pixel version |
| The × for collapsing the sidebar, the "Open Folder…" in the sidebar empty state, the × in the plugin bar, **the × at the right end of the formatting toolbar, the × at the right end of the status bar** (2026-10-04, item 49), the × on tabs, the × on the toast, the × on the find bar | Menu bar (menu items are text by nature) |

📌 **2026-11-22**: The bottom floating formatting toolbar no longer hard-codes pill-shaped rounded corners. The container uses
`--format-bar-radius: var(--radius)`, and the paragraph selector and toolbar buttons use
`var(--radius-sm)`, so styles such as Adwaita, Carbon, and CDE all get their own matching rounded corners.
| **The few in the bottom bar** (2026-09-30): `nota-sidebar-toggle-symbolic` (hollow circle) / `nota-sidebar-collapse-symbolic` (`‹`) / `nota-insert-code-symbolic` (`</>`) / **the two that appear only on hover**: `nota-spellcheck-symbolic` (`A✓`) / `nota-unfold-more-symbolic` (up-down double arrow) | ⚠️ **Since 2026-09-30 the status bar has moved from this column to the left column**—it is now **entirely graphical** (four buttons + one character-count column); the three `nota-*` are **drawn by ourselves following Typora** (see below) |

⚠️ **H1/H2/H3 are no longer text**: Folio's set has no corresponding action icons, so on 2026-10-25
three SVGs were self-drawn for Nota. The letter H and the digits are all made of paths, so the byte shapes do not change when switching UI themes or fonts.
**Chinese characters cannot go this route**—"引" and "任" were originally Chinese glyphs, and at 16px the strokes blur into a blob,
so on 2026-09-24 they were replaced with two self-drawn ones (`nota-quote` / `nota-task`, see below).
⚠️ The current row of the toolbar is entirely graphical; if a newly added command temporarily has no icon, `format-glyph` serves only as a short-text fallback.
**Which are moved in and which are self-drawn depends on the source list, not the prefix**: both types of files are now called
`nota-*`. For source and license records, see `THIRD-PARTY.md` §5.

⚠️ **Only action icons are moved in, not application icons**: Folio's `apps/` application icon was not copied in.
Nota's face is the user-reverse-engineered `src-tauri/icons/nota.svg`.

#### The nine in the left column of the settings dialog (merged in on 2026-09-24, two replaced on 2026-09-25)

**Before 2026-09-24** this was a different set: `ui/settings/primitives.tsx` had its own copy of `Icon`
(including the `IconName` type), 5 hand-drawn thin-line icons on a 24-cell grid, stroked and unfilled.
It **no longer exists**—the ten pages now use the same set as the app (`SettingsDialog.tsx`'s `SECTIONS`
gives the names, and the `Icon.tsx` name table closes it out), so the whole app presents one face.
⚠️ The previous version of this section still talked about "two sets coexisting, two same-named `Icon`, and those two reasons for the keyboard icon,"
which was the state **before the merge**; the keyboard icon was later drawn as its own icon (`nota-keys-symbolic`),
and the drawing-method layer was resolved by "unifying the nine icons to 16-cell filled."

**2026-09-25 replaced two icons** (raised by the user after seeing the finished result):

| Page | Before | Now | Why replaced |
|---|---|---|---|
| Markdown | `nota-format-show-marks-symbolic` (paragraph mark `¶`) | `nota-markdown-symbolic` (**MD** in a box) | `¶` means "show editing marks"—that is **another setting**, not what the Markdown page is about |
| Document theme | `nota-page-guides-symbolic` (page + pagination guide lines) | `nota-doc-theme-symbolic` (**Aa** in a box) | Pagination guide lines are about "printing/page numbers," unrelated to "the body text's font and color scheme" |

The user's exact words: "For the icon on the left of markdown you can draw an MD, put it in a box" "Document theme
you shouldn't use this one either." The lesson is **no matter how good the icon looks, it's useless if it points at the wrong thing**: the choice must be
corroborated by that page's body text (the Markdown page is about syntax, the document theme page is about fonts and color schemes).

⚠️ These two icons therefore **must be drawn at 20px and used at 20px**: cramming two letters into a box makes them two black blobs at 16 cells
(measured), so the one in the left column `<Icon>` explicitly sets `size={20}`—the other seven of the nine
are clear at both 16 and 20. ⛔ **Do not put Chinese characters** in the box (the user rejected "引" and "任" as icons on 2026-09-24).
⚠️ They **do not belong** to Folio's 96 icons and are not bound by "not a single byte may be changed"—see
the newly added paragraph in `THIRD-PARTY.md` §5.

#### The four icons in the bottom bar (2026-09-30, drawn after Typora)

**The user said "draw two Nota icons after Typora,"** referring to the two on the left of Typora's bottom bar: **a hollow circle**
(toggle sidebar) and a **left-pointing angle bracket**. Realized as `nota-sidebar-toggle-symbolic` (hollow circle,
drawn when the sidebar is **closed**) and `nota-sidebar-collapse-symbolic` (`‹`, drawn when the sidebar is **open**).

⚠️ **Two more were added the same evening** (the batch from the user's "modify the bottom bar logic again"): the `nota-spellcheck-symbolic` that
**appears only on hover** on either side of the statistics on the right (`A✓`, spell-check toggle) and
`nota-unfold-more-symbolic` (up/down double arrow, expands the "word count" mini-menu). For the shapes see
Figure 2 in §2.5 above. These two come from the same source as the previous two, and the four decisions below **apply to each one individually**.

| Decision | Why |
|---|---|
| ⛔ **Did not port Folio's `sidebar-*-symbolic`** | Once you pick Typora's shapes you have to draw them yourself: Folio's two are "sidebar + arrow," a different look from "hollow circle / single angle bracket." ⚠️ Moreover, Folio's two belong to the **app icon** category (`sidebar-show` / `sidebar-hide`), and per the spirit of "only port action icons" in the note above §2.9, they should be drawn yourself too |
| Drawing follows the `.icon` approach (`mask-image` + `currentColor`) | Consistent with the other 96+ icons: **only alpha participates in rendering**, and color follows the CSS `color`—so hover, `data-on`'s accent color, and light/dark themes **none need to be written separately** |
| The hollow circle is **stroke only**, no fill | Typora's is hollow; ⚠️ if filled, at 16px it is indistinguishable from "a dot," and the criterion for the two in the bottom bar is **shape** (the bottom bar has no text) |
| `‹` uses **strokes** rather than the font's `‹` character | A font glyph's weight / baseline / left-right padding are all determined by the font, and at 16px it will **misalign** with the hollow circle (two icons in the same row, one fat and one thin, is the most conspicuous). Drawn as paths, they are all governed by the 16-cell grid |

⚠️ These four, like the two `nota-markdown-symbolic` above, **do not belong to Folio's 96 icons**
(for source and license see `THIRD-PARTY.md` §5). ⚠️ **In `docs/02`'s icon ledger they each occupy a row**,
and in `tools/doc-sync-check.sh`'s `PAIRS` they each occupy a row too—when adding an icon these three places (plus `Icon.tsx`'s
name table) **must be changed in all four places**; miss one and the checker will FAIL.

⚠️ The two hover icons **have an additional** criterion (unrelated to shape): they are controlled by `.status-aux`'s `opacity`
and **the shape must still be correct**—`opacity: 0` is not `display: none`, and if drawn wrong it is
visible even in a full-page screenshot like `FOLIO_SNAPSHOT` (that kind of image has no pointer, and the two are always in the transparent
state, so they are actually **invisible**; to truly verify them you must screenshot **while hovering**, see `docs/06` §5.1).

⚠️ Verified in a real window (the Xvfb procedure in `docs/06` §5.1): `-webkit-mask-*` takes effect in WebKitGTK,
the 9 in the toolbar, and the × in the sidebar/plugin bar/tabs are all **graphics**, not boxes.

### 2.6h Insert Emoji (`ui/EmojiDialog.tsx`) — from 2026-09-27

The box you see after clicking the menu "Format → Insert Emoji…" (⚠️ **no accelerator key**; the reason is written in
the `ui/commands.ts` line: it is a "pick a character" action, and occupying a global key is not worth it).
The shell borrows the confirmation-box set (`.confirm-backdrop` + `.confirm-dialog.emoji-dialog`), with three parts:

| Component | Content | Description |
|---|---|---|
| Search box | `input#nota-emoji-search.prompt-input` | `onChange` filters immediately, **focused on mount**; a leading and trailing colon are each stripped from the search string (users naturally type with `:`), and it is lowercased |
| Categories | 12 `button.btn.emoji-cat` in `div.emoji-cats[role=tablist]` | "All" + 11 categories, the current one carrying `.btn-primary`. ⚠️ **"All" is mandatory**: without it, once the user enters a category they cannot get out (they can only close the box and reopen it) |
| Grid | `button.emoji-cell` × N in `div.emoji-grid` | Each cell is `span.emoji-glyph` (character) + `span.emoji-name` (`:短代码:`). When the filter is empty this block is replaced by `p.prompt-hint` "No matching Emoji." |

⚠️⚠️ **Its search semantics are deliberately different from the completion panel in the editor area**: here it does **substring** `includes`,
while the panel **does prefix only**. The reason is the two scenarios—here the user is **searching** ("I want to find an emoji but don't know
which shortcode to type"), so giving a few more candidates is better than fewer; the panel is **filter-as-you-type**, and a `a` after `:` doing substring
would match hundreds of entries and get in the way. ⚠️ So it does not reuse `找Emoji`, and goes directly through `includes` on `Emoji表`.

⚠️ **It has no "up/down keys highlight, Enter selects the current one" layer** (Enter = **select the first**): that layer requires maintaining
a selected index, and its benefit (one fewer mouse click) does not hold in a box where "I'm looking for something." ⚠️ The panel side
**must** have up/down keys—that is in the typing flow, where the hands are not on the mouse.

⚠️ **This box does not touch the document at all**: it returns only **one character**, and where to insert it is handed by `App.tsx`'s
`插入Emoji` to `run("insertText", …)`—the same semantics as "Insert Image" (the box does not hold the editor).
⚠️ Three behaviors are consistent with the other three boxes: `Esc` cancels, clicking the overlay cancels, clicking "Cancel" cancels (giving `null`).

⚠️ **The 11 category names are each written as a literal `t("表情")`** (the `switch` of `分类文案`):
`tools/i18n-check.sh` only recognizes literals in the source; writing them as `t(变量)` would make those 11 English strings count as
"dead keys" (FAIL); ⚠️ also **must not** add `editor/emoji.ts` to the checker's "table-stored keys" list—
the Chinese there is **data** (category names), and adding it would count all 503 table entries as keys.

### 2.6i The "Link" box (`ui/LinkDialog.tsx`) — from 2026-10-07

The user's exact words on 2026-10-07: "Update the hyperlink logic: inserting a link brings up a window: 'Link display name'
and 'Link content.' If you single-click a link it also shows this window." (`docs/07` items 96 + 102 merged into one task.)

The shell still borrows the confirmation-box set (`.confirm-backdrop` + `.confirm-dialog.prompt-dialog`—⚠️ **deliberately reusing
the prompt box's class**), so it looks like that box and has only one set of keyboard behaviors. Two fields:

| Field | Content | Description |
|---|---|---|
| Link display name | `input#nota-link-label.prompt-input` | **Focused and fully selected on mount** (what's filled in is often "the existing one"). May be left empty—when written to the document **the address takes its place** (a link with an empty name cannot be clicked or seen on screen) |
| Link address | `input#nota-link-href.prompt-input` | ⚠️ **This is the primary field**: leaving it empty and clicking OK = **cancel** (same semantics as `PromptDialog` / `ImageDialog`), because a link written with an empty `href` does nothing when clicked, which is more confusing than plain text |

| Control | When drawn | Description |
|---|---|---|
| `button.btn.btn-primary` "Insert" / "OK" | Always | Says "Insert" when creating, "OK" when editing an existing link—the same button, two labels |
| `button.btn` "Remove link" | **Only when "already on a link"** (the criterion is the `editing` in the request) | **A third path**: neither write a new one nor cancel, but **strip the markup and keep the text**. ⚠️ Placed **leftmost** (away from the finger the user presses OK with), and **no `btn-danger`**—it will not lose text |
| `button.btn` "Cancel" | Always | Cancel **changes nothing at all** |

⚠️ **It does not touch the editor itself**: it only hands back "name + address" or "remove" (the `ui/useDialogs.ts`
Promise-style Q&A, the fifth box); how to write it is all in `editor/link-edit.ts` (same semantics as "Insert Image").

**Both entry points lead to this box**:

1. **Insert**—the menu `fmt.link` (`Ctrl+K`) and the 🔗 in the formatting toolbar (`ui/useEditorCommands.ts`'s
`插入链接`). ⚠️ The toolbar one goes through the `按钮.cmd` path (the original `link` command), so
`run("link")` **reroutes** at that layer to this box—without rerouting, it would still call the upstream toggle,
attaching a link with an **empty `href`** to the selected text. Prefill rule: if the cursor is already on a link → fill in its
current value (`editing` is also true); otherwise use **the currently selected text** as the display name.
2. **Single-click the link in the body** (`ui/useLinkClick.ts`)—the box is filled with **this link's current value**,
and `editing` is true (hence the extra "Remove link"). ⚠️ **`Ctrl` (or `⌘`) + single-click** takes another path:
handed to the system browser (`openUrl`), **no box**; ⚠️ if it cannot open, **show a red toast**
("Cannot open browser: …", same semantics as the "Go to website" button—this is an action the user just took,
and it cannot go silent, see the environment note in `docs/06` §5.59).
⚠️ **The read-only side is not wired**: the offscreen instance used for export (criterion taken from `contenteditable`).

⚠️ **`Esc` / clicking the overlay = cancel; `Enter` = submit**, both attached only to the input box itself (not bound to
`window`—pressing `Esc` in an input box first means "dismiss the IME candidate window," and binding window would swallow that).
⚠️ Once this box opens, `Esc` belongs to it (`App.tsx`'s `有浮层` counts `linkReq`), and it will not incidentally exit
immersive mode along with it.

### 2.6j System printing (2026-11-01 replaces the self-drawn print box)

`文件 → 打印…` / `Ctrl+P` first generate a complete HTML with the current light document theme, then:

| Platform | Print interface opened | Implementation |
|---|---|---|
| Linux | GTK4 system print dialog; falls back to the XDG print portal on failure | `nota_print_system` → `pdf_render` generates PDF → `nota-gtk4-dialogs print` → `org.freedesktop.portal.Print` |
| macOS | Native WKWebView print sheet with preview | `nota_print_system` → `print_native.rs` opens a dedicated Tauri WKWebView and invokes `window.print()` |
| Windows | WebView2/Chromium native print preview | Offscreen restricted iframe calls `contentWindow.print()` |

⚠️ Linux no longer falls back to WebKitGTK/GTK3's `PrintOperation::run_dialog`; when neither the GTK4 helper
nor the print portal is available, it reports an explicit error. Both platforms retain system capabilities such as printer, paper, orientation, copies, and page range, and no longer show Nota's self-drawn
print parameters and PDF thumbnail box. Per-page PDF preview still belongs to "Export → PDF" and is not mixed into the system print flow.
⚠️ The native box's UI language is determined by the platform print component and may not follow Nota's UI language.
⚠️ The PDF/CUPS low-level commands that the self-drawn printing relied on are kept for now as internal capabilities and do not participate in `Ctrl+P`.

### 2.6k Optional guide and software notice (`ui/FirstRunGuide.tsx`)

The default official build no longer opens a guide at startup. `startup-onboarding.ts`
shows the guide only for an explicit organization mode: `before-default`,
`after-default` or `replace-welcome`. The official `default` mode and a
`disabled` distribution never open it automatically.

The remaining guide is one compact quick-look page and is available manually
from About → Getting started. It describes in-place typesetting, ordinary
Markdown files, optional themes/extensions, and the lack of accounts or
telemetry. It no longer duplicates the license or the full software notice.

The complete software usage notice moved to About → Usage Notice. That page
embeds the localized `software-notice.*.html` document in the same About
window. License text remains on About → Legal. Credits start with Nota itself
under BSD-2-Clause, so modified distributions retain the upstream attribution
without adding a separate row.

### 2.7 Crash screen (`ErrorBoundary`)

| Control | Text | Callback | Current status |
|---|---|---|---|
| Title | "Something went wrong with the interface" | None | ✅ |
| Description | "The content you are editing is still stored in the backend and has not been lost. …" | None | ✅ Consistent with §Where the truth is: a crash loses the frontend copy (the truth), while the backend mirror remains. ⚠️ But the mirror lags by at most one debounce cycle, so **the last ~300ms of keystrokes may not have reached the mirror** (`docs/03` §1.1) |
| Details | `error.message` + component stack | None | ✅ |
| Button | "Try to continue" | `setState({error:null, info:null})` | ✅ |

In addition, `installErrorHooks()` (called once in `main.tsx`) logs `unhandledrejection` and
`window.error` to the console—after packaging there is no devtools, and at that point such errors go to the journal.

### 2.10 Immersive mode (the shared shell rules for focus / fullscreen) — from 2026-09-25

The user's exact words: "Your current fullscreen mode and focus mode aren't that good either, so optimize them a bit,
because right now they don't actually help the user focus more."

Before the change these were two separate things: **fullscreen only enlarged the window** (menu bar / sidebar / plugin bar / tab bar /
status bar all still present), and **focus only dimmed non-current paragraphs** (the shell was untouched). But what actually gets in the way when writing
is precisely those horizontal bars and vertical columns—so both were changed, and **merged into one thing**.

| | Window | Body |
|---|---|---|
| Fullscreen (`F11`) | True fullscreen | Unchanged |
| Focus (`F8`) | Unchanged | Dims non-current paragraphs (`editor/writing-modes.ts`, see §2.3) |

**What gets collapsed** (same for both): menu bar / sidebar / plugin bar / tab bar / **status bar**.
⚠️ What is collapsed is **whether it is drawn** (`display: none`), not "unmounted"—which page the sidebar is on, which panel the plugin bar has open,
which tabs are open must all come back exactly as they were on exit; unmounting and remounting would forget them all (verified in a real window).

⚠️⚠️ **After the tab bar/status bar moved into `main.app-main` on 2026-09-30, this rule still holds**
(the rule is `.app[data-zen="true"] .tabbar/.statusbar`, a **descendant selector**; the children changed parents but are still descendants).
⚠️ This was deliberately checked after the move, because **its failure mode is very quiet**: CSS does not error, it is just that in focus mode
the two bottom bars are still there—and "two bars still left in focus mode" is easily taken as "that's just how it is."
⚠️ Below there is also an **opposite** one: `.app-main[data-review="true"] > …` (`styles/review.css`)
uses the **direct-child** exclusion method, and the last two children are not in the exclusion list, **so in plugin preview state they are still drawn**
—this is intentional (what is previewed is the body, not hiding the bottom bar too).

The criterion is **one** attribute on `.app`: `data-zen` (computed by `zenChromeActive(专注, 全屏, 正在强制Nota菜单)`:
`专注 ∨ (全屏 ∧ ¬正在强制Nota菜单)`, `undefined` = this attribute does not appear).
The CSS is in the "Immersive mode" section of `styles/app.css`; the fullscreen/focus state is still in `ui/useImmersive.ts`,
and whether `data-zen` is attached is called by `App.tsx` via `zenChromeActive` (see the 2026-11-23 note in the menu bar part of §2.3).
⚠️ **Only this one attribute**: if each of the two modes attached a class, every rule in the CSS would have to be written twice,
and an error like "only one of them was written" would be invisible to anyone.

#### How to bring back the top bar

The menu bar is **the only place among the things immersive mode collapses that says "how to exit"**, so it truly cannot be absent:

- Leave a narrow strip **`--zen-peek` (6px)** high at the top of the window (`.zen-top`); the top bar normally **slides outside the window**
(`translateY(-100%)`); when the mouse touches that narrow strip, it slides back;
- ⚠️ The hover criterion is attached to **the container of that narrow strip**, not to the top bar itself — after the top bar slides back it covers
that narrow strip; if it were attached to the top bar, any pointer movement would cause "leave the narrow strip → retract → touch the narrow strip again", jittering back and forth;
attached to the ancestor, the pointer landing anywhere within any of its descendants still counts as "still inside";
- ⚠️ That narrow strip must be **clearly shorter than the top bar** (6px vs `--toolbar-height` 38px): raise it even slightly and users
trying to click the topmost line of the body text will pull the menu bar down.

#### Three exits

| Exit | For whom |
|---|---|
| `F8` / `F11` | People who remember the keybinding (the keybinding is in `ui/commands.ts`) |
| `Esc` | People who can't remember — **this one is the precondition for this UI daring to hide the menu** |
| Mouse pushed to the very top of the window | People who only have a mouse. ⚠️ **Strictly speaking this one is "reveal the way out" rather than "exit in one step"**: the pointer touches that 6px narrow strip, the menu bar slides back, and only then clicking "View → Focus Mode / Full Screen" actually exits. The original text of that hint when entering immersion is "Move the mouse to the top of the window to bring back the menu bar" — **it promises to bring back the menu bar, not to exit**; the documentation must not describe it as a third one-click exit |

⚠️ `Esc` **yields first to overlays**: when the settings / confirmation dialog / input box / pandoc "installed or not" panel is open,
that press belongs to them (the `有浮层` input parameter of `ui/useImmersive.ts`, listed one by one in `App.tsx:460-464`
— **four**: `settingsOpen` / `confirmReq` / `promptReq` / `pandocGate` — **add an overlay and you add a line here**).
⚠️ Since 2026-09-25 the list has **one fewer**: the Slidev "installed or not" is no longer a host overlay (§2.6c).
The menu is not in the list — it closes itself.
⚠️ When entering immersion, show a **6-second** hint bar stating these three paths (the default 3.2 seconds is too short; this sentence needs to be read once).

⚠️ **"Mouse pushed to the very top of the window → menu bar slides back" and the user turning off the menu bar themselves are two different things**
(2026-09-28): the former is a CSS rule during immersion (`.app[data-zen]`, the top bar slides out of the window and is then brought back by that 6px
strip), the latter is the setting `appearance.show_menu_bar` (the `Alt+M` cell). In `App.tsx` the two are
**combined into the same boolean** and handed to `TopBar` (`hideMenuBar={usingNativeMenu || !menuBarOpen}`);
`TopBar` only knows "whether to draw that top strip". ⚠️ So **after the user turns off the menu bar themselves and then enters immersion**,
that recall strip **recalls nothing** — it isn't broken; that bar was turned off in the first place; among the three exits from immersion
there are still `F8`/`F11`/`Esc`, two of which don't rely on it.

⚠️ **The checkmark in the full-screen cell is read back from the window** (`isFullscreen()` + subscribing to `onResized`),
not remembered in memory: `F11`, the window manager's shortcut, macOS's green light, and double-clicking the title bar can all enter full screen,
and only the first goes through our code. Flipping only the in-memory value produces the symptom "the checkmark in the menu diverges from the window's real state".
⚠️ On this chain "failure" is **silent** (if it can't be read, keep the status quo) — it is not a user-initiated action,
and reporting an error would leave nothing to remedy.

### 2.11 Forced Focus (`ui/FocusMeter.tsx` + `ui/FocusAlarmWindow.tsx`) — since 2026-09-26

⚠️⚠️ **This is a core feature, not a plugin** (user, 2026-09-26: "Note this: this is not a plugin. This is a core feature"):
it needs window focus, an always-on-top window, and sound output — all three are outside the plugin sandbox (`docs/12` §4.7a).
The account model's accounting is in `docs/03` §5.6, the settings page is in §3.5, and that one window-opening field test is in `docs/06` §5.28.

**There is only one entry point**: menu "View → Forced Focus" (`view.forceFocus`, `checkable: true`).
⚠️ **It deliberately has no shortcut**: this key **opens a full-screen window that steals focus**, and the cost of an accidental press is one notch higher than other menu items;
moreover `F8` is already taken by the "Focus Mode" item above (the two adjacent comments in `ui/commands.ts` nail this down).
⚠️ **Putting it under "View" is a compromise**: this feature does not belong to View, but opening a separate column for it ("Focus") would only make the menu bar
have one more column holding a single item; the other entries in this column (status bar / full screen) are also "how the app is arranged", so it barely counts as the same category.

**The status bar cell (`FocusMeter`)**

⚠️ **Since 2026-09-30, it is the only thing in the right half of the bottom bar that is "not a statistic"** (user named it: "Delete everything else.
**Except show the forced focus balance when needed**") — see §2.5 for the bottom bar redesign.

| Control | Text | Data source | Current status |
|---|---|---|---|
| Bottom-right bar · placed to the **left** of the statistics cell | "Forced Focus" + a **balance progress bar** | `FocusState` (`nota:focus-state`, one emission per second) | ✅ 2026-09-26. ⚠️ **When not running, this cell is not drawn at all** (`state === null` or `running: false`), it takes no space. ⚠️ **BUG-45** (fixed 2026-09-27): **it must also be drawn when no document is open** — the criterion is "this cell is about **what account the app is keeping for you**, not how many words this document has", so it appears with `focus.running` and **does not disappear with `doc`**. ⚠️ After the redesign this criterion **matters even more**: with no document, the "word count" cell is also not drawn, and at that point the only living thing the right half can have **is it**. ⚠️ The order is "focus → statistics" (left to right), **deliberately**: something that appears only when needed should not push around the number that is always shown |
| Same cell · hover tooltip | Three tiers: "You're writing, the balance is growing (cap N minutes). Start/stop via 'View → Forced Focus'." / "The balance is being deducted. Return to Nota to stop the deduction." / "The balance has been deducted to zero, the alarm has already sounded." | Same state | ✅ |

⚠️ **The progress bar width is computed proportionally and clamped to `[0, 1]`**: on the host side the balance can no longer go out of range, but this cell is **drawn** —
if one day the host misses the clamp, the on-screen symptom would be a red bar **overflowing the status bar**, and that is not the kind of error that is "obvious at a glance".
The cost of clamping is zero.

⚠️ **The settings page shows not a single word of session state** (how much balance right now, how many times it has sounded); for the reason see the row in §3.5.

**Alarm window (`ui/FocusAlarmWindow.tsx`, `windows/focus-alarm.html`)**

⚠️ It is a **second window**, not in the tree of §1 — `main.tsx` reads
`data-window="focus-alarm"` on the standalone HTML and then branches. Help, logs, and alarms each have independent entry points, to avoid Windows
WebView2 losing the initial fragment attached by the host when creating the window under a custom protocol.

| Control | Text | Callback → final action | Current status |
|---|---|---|---|
| Whole red screen · large text | "Come back to writing right now" (⚠️ the original text in the code is exactly `Back to Writing` — the user wanted the English original; translation is only "allowed"; **before** the 2026-09-28 language flip it was written in Chinese first and put into the English table; now the Chinese is in `zh-ui.ts`) | None | ✅ |
| Subtitle | "The account balance has been deducted to zero." / On the Nth time: "This is alarm number N this round." | None | ✅ |
| Hint line | "Click the button below to go back to writing; the balance starts accumulating from zero again." | None | ✅ |
| Button | "I'm back" → after clicking becomes "Going back now…" and locks | `nota_focus_ack` → host `focus::确认`: **phase returns to focus, balance stays at 0, with cooldown** | ✅ |

⚠️ **It is labeled "I'm back" rather than "Got it"**: it is not "dismiss a hint", it is **claiming that you have returned to the editor**.
⚠️ **Clicking does not top up the balance**, and this fact **is written on the window** (that's what the hint line is for) — if it weren't written clearly,
users would click once, find the balance still 0, and think the software miscalculated. With the combination of balance staying at 0 + cooldown,
the shortcut of "trigger the alarm, click once, get 5 minutes for free, keep triggering" disappears by itself.
⚠️ **The window has no title bar** (`.decorations(false)`), **no close button, no minimize**: leaving a "later"
would be leaving a back door. ⚠️ **But Alt+F4 is kept, and must be kept** — a window that steals focus, is always on top, is full screen,
and cannot be closed is malware behavior, not a self-discipline tool. If the user really presses it, **it still counts** (see below).
⚠️ `Esc` is equivalent to clicking that button — **it is not a back door**; it goes through the same `ack`.

⚠️⚠️ **The window does not `close()` itself** (that file header says "especially **do not** `close()` yourself"): closing the window is done by the host
**reconciling by phase on every tick** (`alarm::对账`). ⚠️ **Alt+F4 / the window manager closing it directly also counts** — in `lib.rs`'s
`Destroyed` dispatch there is this entry; without it the most painful kind of failure occurs: **the window is closed, the phase is still stuck at alarm,
and the next tick opens another one**; the user presses Alt+F4 a few times and several windows pop up, and he will think the software is broken (and he'd be right).
⚠️ This is exactly **half of BUG-41**: the host thought the frontend would close the window, the frontend thought the host would close the window, **both sides were waiting for the other**,
and the symptom was "clicking 'I'm back' doesn't close the red screen; the button stays at 'Going back now…'". **Only discovered during the window-opening field test on 2026-09-26**,
see `docs/07` §2.

⚠️ **First-time explanation dialog** (`ui/useFocusIntro.ts`): shown once on first entering forced focus, explaining what this is,
what system permissions it uses, and that it doesn't touch any user data; `[focus] introduced` is persisted to pin "show only once" (for the reason see `docs/03` §5.6).
⚠️ **It can still be looked up afterwards, but since 2026-10-04 only one place remains**: there used to be **three places** saying the same thing — the settings page's
`Note` at the bottom of the "Forced Focus" page (§3.5), the entry in the "About Nota → Troubleshooting" page (§2.6g),
and this dialog itself. In that round the user chose **delete all** ("delete the large blocks of useless AI-flavored descriptions under the various menus"),
the first two **were both deleted** (the permissions entry was moved at the same time to the "Permission List" page §2.6g), **now only this dialog remains**.
⚠️ That dialog is a **consent form**, not a description — the user has to nod here, so it **is not in that batch's deletion scope**.
To restore those two places, they can be found in `git` (`Note` of `ui/settings/panes/FocusPane.tsx`,
the seven entries in `src/i18n/zh-ui.ts`).

⚠️ **The sound chain is in `ui/useFocusAlarmSound.ts`, deliberately not here**: it subscribes to **events**
(`nota:focus-beep`, the moment it sounds), whereas this hook subscribes to **state** (one emission per second) —
the division of labor between the two channels is written in `bridge/ipc.ts`. ⚠️ **This hook must not be attached again in the alarm window**: the host's single shot `emit`
is sent to **all windows**, and subscribing on both sides means the same alarm sounds twice.

**The summary after it ends (`ui/FocusSummaryDialog.tsx`) — added 2026-09-27**

⚠️ Requested by the user by name: "Make a summary feature after focus mode ends, i.e., display the situation of this focus session,
and also support export like an ECG."

| Control | Text | Callback → final action | Current status |
|---|---|---|---|
| Title | "This focus session has ended" | None | ✅ 2026-09-27 |
| Left · five cells | Session duration / Focus / Away / Alarms / **Focus ratio** | None | ✅. ⚠️ The focus ratio cell draws "—" when **both numbers are 0** rather than **0%** — drawing 0% would be saying he never focused once, which is a lie (`ui/focus-summary.ts::专注率`) |
| Right | **Preview** of that 1080×1350 International Typographic Style share card | None | ✅. Uses the **same** `ui/ShareCard.tsx` as the writing statistics, therefore sharing author identity and the QR code toggle |
| Buttons ×3 | "Save share image" / "Copy share image" / "Got it" (**default focus**) | First two → `useShareCard` (save as / to clipboard); third → close | ✅. ⚠️ The result **stays in the dialog** (a line below the buttons), not a toast |

⚠️ **It is not of the `useDialogs` family**: those four dialogs (confirm / input / image / Emoji) all "ask a question,
wait for an answer" (`askXxx` returns a Promise, `answerXxx` fulfills it), whereas this dialog **asks nothing** — it is
a report you read and dismiss; forcing it into that Promise shape would require inventing a return value nobody reads. So it is
held directly by `App.tsx` (the `结算` given by `ui/useFocusTrace.ts`), **not going through `askXxx`**.
⚠️ **The shell borrows `.confirm-*`, but `role` is `dialog` rather than `alertdialog`**: the latter is
"interrupt you, must answer" (like closing an unsaved document), whereas this one is a receipt after the user pressed "Stop Focus" themselves.
⚠️ **Only handles `Esc`, not `Enter`** (Enter is left to the button itself: with focus on "Got it" it closes, on
"Save share image" it saves the image); ⚠️ **In `App.tsx` it must come before `useImmersive`** — that
`有浮层` must be counted into `专注总结`, otherwise pressing `Esc` with the dialog open would exit immersion mode along with it.
⚠️ **The data in this dialog is not accumulated by itself**: the curve is kept by `ui/useFocusTrace.ts` all the way to the last snapshot
(the host `停下` clears the ledger into an empty snapshot); the accounting and criteria are in `docs/06` §5.28.

---

> 📌 **2026-10-10: exported code blocks must be "rebuilt" into `<pre><code>`** (`editor/export.ts::摘正文`)
> — after code blocks were switched to CodeMirror, `pre` contains both the real `<code>` **and** the entire CM DOM layer,
> and picking out parts can't remove the latter (it is **content**, not a part) ⇒ code appears twice in the exported file, and `<pre>`
> contains `<div>` (the user-reported "Pandoc doesn't recognize it"). Now `pre` keeps only `<code>`, with the language written as standard
> `class="language-xxx"`. For the criterion see the ⑨th stroke of the row in `docs/07` §4.

## 3. Appearance: four mutually independent axes

⚠️ The title of this section is referenced by code comments. **The criterion is reproducible, not based on impression**:

```sh
grep -rn "docs/04" src/ src-tauri/src/ \
  --include=*.ts --include=*.tsx --include=*.css --include=*.rs | grep -i "外观\|04-ui-map"
```

the output on 2026-09-23 was **four places**: `src/bridge/ipc.ts` (the type annotation of `UiStyle`),
`src/styles/theme.css` (file header), `src-tauri/src/settings/mod.rs` (file header + `UiStyle`
doc comment, one each; in that 2026-09-23 instance, this module was still the single file `settings.rs`).
When changing the title or relocating this section, change them together.

📌 **This line once also counted `applyTheme.ts` as a referencing party, which was wrong** — the file header of `src/styles/applyTheme.ts`
never mentions `docs/04` anywhere. The error at the time was "padding the count by impression": seeing three files related to appearance,
it was assumed all three referenced this section. **It is the same flaw as those four in `docs/07` §4.**

⚠️ The sentence "all four are indispensable" in `theme.css` and the "four places" here **are two different things**:
the places to touch when adding a **new value** to some axis count `theme.css` + the enum of `settings/mod.rs` +
the detection table of `applyTheme.ts` + this section.

### 3.1 What the four axes are

⚠️ **This section numbers from 1 to 4**; the "**three appearance axes**" mentioned in code comments and `AGENTS.md`
refers to **①②③** (**excluding** the document theme, because the user drew the line explicitly on 2026-09-23:
"This is document style, not interface style"). Both ways of counting are correct, just with different scopes — `docs/03` §5.2 has the same comparison table.

📌 **Current fact as of 2026-12-20: CDE is not a built-in interface style.** The source supports three
native built-ins (`adwaita`, `macos`, `windows`) and retains historical style definitions for external
reference, while each platform package compiles only its selected native style. CDE's CSS, icons, bitmap fonts, and license all live in
`src/styles/external-themes/cde/` and are installed through the generic user interface style mechanism. Core code,
static entry points, and the Rust binary must not contain `cde` branches or CDE-specific resources. The earlier
CDE paragraphs below are design history; current behavior is governed by this paragraph, `ui_styles.rs::SUPPORTED_BUILTIN_IDS`, generated `BUNDLED_UI_STYLES`, and
`tests/icon-theme.test.ts`.

📌 **2026-10-19: The CDE theme has only one classic color scheme.** `ui_mode` in settings may still be
`light` or `dark`, but the external CDE CSS makes both attribute values hit the same set of colors; the light and dark tiers
are completely identical in content. This is the theme file's own decision; the main program has no `if theme == "cde"`-like
branches.

📌 **2026-10-19: Menu fonts separately prefer the original system version.** The CJK glyphs of the top menu bar and dropdown menus
first use `local("WenQuanYi Bitmap Song 16px")`, falling back to the theme-adapted version when the system doesn't have it;
Latin glyphs such as shortcuts still use the adapted version. The original font only references the system installation and is not distributed with the theme.


| Axis | Settings field | DOM attribute | Which element it is written on | What it governs |
|---|---|---|---|---|
| **Interface style** | `ui_style` |
⚠️ **2026-10-16 added the eighth tier `cde`** (the look of CDE / Motif back in the day): **not a single rounded corner**,
3D relies on **hard-edged bevels** (light top-left, dark bottom-right) rather than shadows, controls are short with tight spacing, the accent color is magenta
(colors **measured point by point from the user's CDE screenshot**: window face `#4992A7`, bevel light `#ADCED7`, bevel dark/outer frame `#244953`, peach accent `#EDA870`, selected row `#C6B2A8` — using the "default color scheme" screenshot he provided later; the earlier Firefox theme is void).

⚠️ **Third addition in the same batch (user pointed at the image)**: ① **The menu bar row must also have 3D buttons** ("Shouldn't this also be a 3D button?"
— `文件 编辑 段落…` raised one by one, and the column with the menu open **sinks in**); ② **The current page in the extensions bar is also
**a raised square button** ("and this too"); ③ **Scrollbars use CDE's official set** (light trough + teal thumb + small triangles at both ends,
which is exactly the image the user provided) + his sentence "**every theme should specifically define a sidebar theme**". ⚠️ These three paragraphs are this project's
**first time writing component patches for a particular style tier** (style blocks elsewhere only provide variables): variables can't govern "whether this row should have borders and bevels",
so it can only be written by selector, **always with the `[data-ui-style="cde"]` prefix** (the other seven tiers don't move a single pixel); if a second tier is really to be done
Patches like these are extracted into `theme/<id>.css`. The scrollbar set is a `::-webkit-scrollbar` private family
(WebKitGTK does not recognize the standard `scrollbar-color`).

⚠️ **The same batch also added "it must stay sunken while pressed, and stay sunken as long as it is on"** (user: "from raised to sunken, **it is continuous**
and does not disappear as soon as my mouse moves away"): `shape.css` has one extra `--bevel-sunken` (swaps the two bevel colors),
the consumer is in `app.css`, and the criterion line carries four markers—`:active` (currently pressed) + `.btn-on` /
`[data-on="true"]` / `[aria-pressed="true"]` (**currently on**). ⚠️ All three markers must be listed:
they are the spellings from three eras (the top-bar toggle / the toolbar family / the one for screen readers),
and the symptom of recognizing only one is "the neighboring toggle responds when pressed, but this one does not."
⚠️ A variable `--bevel` was added for it (its only consumer is `.btn` in `app.css`)—this is the "3D bevel" axis
being used for the first time; it is undefined by default ⇒ `none` ⇒ **not a single pixel changes in the other seven presets**. The dark preset is custom-made,
and there is only one criterion: **the relative relationship of the bevel must not flip** (if it flips, every control looks pressed).

📌 **Two explanations and fixes from real-machine feedback on 2026-10-17**: ① In the screenshot the right side is the CDE shell, but the body is still
LaTeX—this is because the two axes are independent by design: `ui_style = "cde"` only changes the shell; to see the full CDE you must also set
`document_theme` to `cde`; it will not secretly change the document theme when the user has already chosen LaTeX. ② The current machine
`ui_font_size = 20`, while the native font strike of `Nota GB16ST Bitmap` is 16px; when the browser scales a 16px bitmap
up to 20px, it loses the crisp pixel-grid edges. The AI extension panel is a high-density area, so the body text and fields are now limited to
`min(1em, 16px)` with a line height of 1.6, while the shell still follows the user's 20px; a true full-interface 20px hard bitmap requires the font file
itself to provide a 20px strike; CSS cannot fake it.

⚠️ **The same batch fixed a real defect: `ui_font_size` originally only affected the editor area** (user:
"the font control here can only control the editor area, not all the text in the entire interface"). The root cause is that it only fed
`body { font-size }`, while the interface has another **25 hardcoded `font-size: Npx`** (menus, toolbars,
code-block widgets, hint bars…) none of which moved; the body text did move, because what it inherits is the body copy.
The fix has two steps: apply `--ui-font-size` to **`html`** (`1rem` is now equal to it, and the default 15px is exactly the same as before
the change) + replace those 25 px values with `rem` (12px → 0.8rem, the same conversion; use `rem` rather than `em`,
because `em` compounds relative to the parent element). ⚠️ **It has a different division of labor from "interface zoom"**: zoom changes the rendering scale of the entire WebView
(icons and spacing scale together), while font size only moves text—the user's sentence "if it is 'interface zoom', it changes all
font sizes" describes a **side effect** of zoom, not its definition.
| `data-ui-style` | `<html>` | **A complete design language**: control shapes, corner radii, spacing, control heights, shadows, font stack. ⚠️ It is **not** a synonym for "theme" |
| **Light/dark** | `ui_mode` | `data-ui-mode` | `<html>` | Light/dark. When `auto`, follow the system (`prefers-color-scheme`). **Holds under any style** |
| **Theme color** | `appearance.accent` | (**no DOM attribute**) | **Inline** `--accent` / `--accent-fg` / `--switch-on` on `<html>` | **Accent color in one place** (added 2026-09-26). Empty string = follow the current style's built-in factory color. ⚠️ It has **a different source and a different landing point** from the previous two: it does not write `data-*`, it changes inline CSS variables, so **one line overrides 14 slots**. ⚠️ **The third variable `--switch-on` was added on 2026-09-30**: the user reported "the toggle on the right is still orange"—the color swatch followed, but the toggle did not (each style writes its own literal value in `color.css` and does not reference `--accent`); the full story is in the `styles/accent.ts::accentVars` section |
| **Document theme** | `document_theme` | (**no DOM attribute**) | A `<style>` injected into `<head>` | **Only affects the body text**. See §3.3—it is **not** the third CSS variable axis; its application method is completely different from the previous two |

Values:

| Axis | Values | Landing point |
|---|---|---|
| `data-ui-style` | `auto` / `adwaita` / `macos` / `windows`, plus any valid id in the user directory | Each official package compiles only its target's native style: Linux ships Adwaita, macOS ships `macos`, and Windows ships `windows`. Other built-in ids remain source definitions and are available as externally imported themes; Typora is never bundled. |
| `data-ui-mode` | `auto` / `light` / `dark` | `auto` is resolved by `matchMedia("(prefers-color-scheme: dark)")` |
| `--accent` (inline) | Empty string / `#rgb` / `#rrggbb` (case-insensitive, `#` may be omitted) | Empty string = **follow the style**: `applyTheme` uses `removeProperty` to **remove** the inline value, letting the factory color in the 14-slot selector take effect. Anything unrecognizable is treated as an empty string (`parseAccent` in `styles/accent.ts`), **no error is raised and no cleanup is done when saving**—the same policy as `ui_style`: one typo should not make the entire settings file unreadable. ⚠️ `--accent-fg` (white/near-black over the accent color) is **not stored**; it is computed on the fly by `accentFg()` based on relative luminance, with a threshold of 0.25 (derivation and cost in `docs/03` §5.2b) |
| `document_theme` (setting) | The ids of the built-in **seven** (light `minimal` / `adwaita` / `latex` + dark `minimal-dark` / `adwaita-dark` / `latex-dark` + **`cde`**) + file names in the user directory | ⚠️ **`cde` was added on 2026-10-17**: the **dark background, light text** family (canvas `#686F82` measured from real-machine screenshots, body text `#F2F1EE`), square corners, no decorative lines, `--font-doc` prefers **DianSong** (`WenQuanYi Bitmap Song` / `Zpix` / `Fusion Pixel`). ⚠️ It **has no dark pairing** (it is itself dark). ⚠️ When the preferred font is not installed, **show a message** (`ui/font-check.ts`; the criterion is measuring width on the canvas, not `document.fonts.check()`—which is almost always true for system fonts). **Empty string = no theme**; in that case the `<style>` is removed entirely, and the editor area reverts to the neutral style in `editor.css`. ⚠️ **It does not write any DOM attribute**. ⚠️ **The built-in set was replaced on 2026-09-26** (the original six `paper`/`blueprint`/`mist`/`print`/`ink`/`pine` were all deleted): on older machines the field may contain an **id that no longer exists**; in that case `useDocTheme.ts` quietly falls back to no theme without raising an error, and the settings page cell displays the id as-is with a note "this set cannot be found." ⚠️ **Three dark presets were added back on 2026-10-16** (friend's list item 11 "editor dark/light follows theme"): `useDocTheme.ts` gains an extra `深色配对` table—**when the interface is dark and the user has not separately specified `dark_document_theme`**, `minimal`/`adwaita`/`latex` automatically switch to their own dark presets (only effective for these three built-ins; user themes are untouched). 📌 **Late 2026-10-17 (continued): DianSong selection—the final choice was "the TTF transcription of WenQuanYi Bitmap Song."**

📌 **2026-12-20 missing-font prompt removal (overrides the `document_theme` row and every historical prompt statement below)**:
Missing preferred fonts fall back silently. Nota no longer opens a confirmation
or notification dialog for a missing document-theme font. Font loading
diagnostics remain limited to internal debug logging after window reveal.

📌 **2026-10-18 bundling policy (overrides the `document_theme` row in the table above)**:
the installer only bundles `adwaita` and `adwaita-dark`. Minimal, LaTeX, CDE, and their corresponding dark presets
no longer go into `themes.rs::BUILTIN`; the source code is kept as the source for migration to an independent official theme repository. Themes that users place in
`~/.config/nota/themes/` are still discovered as usual; values in old settings that point to removed built-in ids will quietly
fall back to no theme.

📌 **2026-10-25 further overrides the "dark pairing" note in the `document_theme` row of the table above**:
the document theme takes effect as-is according to the id in the settings, and is not automatically switched to `*-dark` just because the interface is in dark mode. When a dark
document is needed, the user explicitly selects `adwaita-dark`, or turns on "Appearance → Dark mode → Use a separate set" and
specifies a dark document theme. Adwaita Dark's own table headers, alternating row backgrounds, inline code, and blockquotes also now use dark-side colors.

📌 **2026-10-18 font distribution boundary (overrides the old record above)**: the WQY bitmap font is distributed only with the external
CDE theme package, located at `src/styles/external-themes/cde/assets/fonts/`;
the license text is in the same directory as the font. The Nota installer no longer carries this font or its license resources.
When the user has not installed the external CDE theme, the core application does not register this font family.

The user first pointed out "the one in the screenshot looks like sans-serif"—**correct**: Zpix / Ark Pixel are **pixel sans-serif**
(uniform stroke width, no serifs); only the "bitmap feel" matched. The real machine is **Song** (thin horizontals, thick verticals, with serifs).
But **the original PCF cannot be used in WebKitGTK** (bitmap fonts are rejected by fontconfig's `no-bitmap` rule),
so the final choice was the community's **`WenQuanYi Bitmap Song 16px` (TTF)** converted from the same glyph set:

- The glyphs are exactly that bitmap Song—**thin horizontals, thick verticals, with serifs**;
- Designed for **16px**, so `--doc-font-size: 1em` + interface font size 16px is exactly the native size;
- Fallback order: `WenQuanYi Bitmap Song 16px` → the PCF name → NanoDianWangSong → Zpix → Noto Serif CJK → serif.

⚠️ Cost: the TTF version is a **vector transcription**, so the edges have a little anti-aliasing (not hard pixel edges like Zpix)—but **it is Song**.
If one day a "hard-edge bitmap Song" is needed, one would have to convert each pixel of the BDF/PCF into a square outline to make a TTF (feasible, but that is a separate matter).


User: "But does it have Chinese? You can also try NanoDianSong or other bitmap Song fonts. **Just find the one that works best and use it**"
+ "Note that **the UI theme should also use this**." All three were installed into `~/.local/share/fonts` and compared window by window (strokes examined at 4× zoom):

| Candidate | Appearance | Conclusion |
|---|---|---|
| `WenQuanYi Bitmap Song 16px` (community-made **vector TTF version**) | Smooth Song typeface (thick verticals, thin horizontals, with serifs), **not bitmap** | Good-looking, but not the CDE flavor |
| `NanoDyongWongSong` (NanoDianWangSong) | True bitmap, but strokes are **two pixels thick** and the glyphs are a bit rough | "Heavier" than the real machine; less readable than Zpix at small sizes |
| **`Zpix` (Zpix)** | True bitmap, **one-pixel thin strokes**, clean | **Choose it**: closest to the fine bitmap in the real-machine screenshots, covers GB2312+, OFL license |

So **both `--font-doc` and `--font-ui` prefer Zpix** (the second and third choices remain NanoDianWangSong / WenQuanYi Bitmap Song as fallbacks).
⚠️ **The UI also uses the same one** is what the user specifically asked for ("note that the UI theme should also use this")—in the Chinese interface, the menus/toolbars/
dialog text are all bitmap (verified by screenshots: `文件 编辑 段落…` clearly has bitmap strokes).
⚠️ **Latin letters still use the system sans-serif**: these Chinese bitmap fonts do not include (or WebKit does not recognize) Latin glyphs,
so in the English interface `File / Edit / Paragraph` is smooth—this is not a failure to take effect; the font itself simply lacks those glyphs.

📌 **Late 2026-10-17: the 3D texture was redefined based on "6× magnified pixels"** (user: "CDE's 3D texture seems
not like ours"). After magnifying the real-machine screenshots 6×, three places that had been **assumed wrong** became clear:

1. **The bevel is 1px, not 2px**: a bright line on the top-left, a dark line on the bottom-right, and the face in between;
2px turns into a "double outline" and actually looks less like it.
2. **Buttons have no outer black line**: the face sits directly against the background (`--btn-border: transparent`),
and the edge is just those two 1px light/dark lines.

📌 **2026-10-19: CDE buttons stay raised on hover.** When the mouse only moves without clicking, the button face, border, and
bevel do not change; only `:active`, `data-on`, or a persistently on state flips it to sunken. Menu items can still
use hover highlighting, but switching between top-level menus requires a click.
3. **The text is white, not black**: the menu bar, buttons, and dialog labels **are all white text** on the teal face.
Previously it was assumed "black on teal," and the whole vibe was wrong. ⚠️ White text against `#4992A7` is only about 3.0:1,
below the AA threshold used elsewhere—but that is how the real machine is (and it uses **bitmap fonts**, whose thicker strokes are easier to read).
"Looks like CDE" and "passes AA" conflict in this preset; we chose looks-like.
4. In addition, the **peach separator line** under the menu bar (2px and very noticeable on the real machine) was also added.

⚠️ **How far font testing got**: `xfonts-wqy` (WenQuanYi Bitmap Song) is in **PCF bitmap format**,
and Debian/Fedora fontconfig **rejects bitmap fonts** by default, so WebKit cannot use it either—after installing it,
the app still shows "missing font" (which is **correct**). So **Zpix (Zpix, TTF/OFL)** was installed as a supplement;
it sits in second place in the theme font stack, and after installation **the prompt no longer appears** and the body text takes on that bitmap Song flavor (verified by screenshot).
⚠️ The missing-font criterion was also corrected accordingly: it now checks **whether any font in this family is usable**,
not just the first one—the font stack has always meant "if the preferred one is absent, use the next."

📌 **2026-10-17: this preset was redefined against four real CDE screenshots** (the user put four screenshots in "Desktop" and said
"imitate the interface style, **not the interface layout**"). Six colors measured point by point:

| Measured on the real machine | Value | Applied as |
|---|---|---|
| Title bar (the most eye-catching strip) | `#EDA870` | `--accent`, used for the **bar header** (see below) |
| Menu bar / window face | `#4992A7` | `--bg` (`--bg-subtle` one shade darker replaces that groove) |
| Text canvas (the blue-gray editor area) | `#686F82` | `--bg-sunken` (only for "sunken" faces, **not as paper**) |
| Window frame / outer frame | `#7D593B` (brown) | `--border-strong` + hard shadow |
| Scrollbar trough | `#C6B2A8` | Scrollbar background |
| Frame gray | `#999999` | Spare neutral border |

⚠️ How "style, not layout" is applied: **do not copy CDE's window arrangement**; only dye **the places that carry the same role**
in CDE's colors—the role of the title bar is "who this section is now," and in our interface that is
**the sidebar header / extension panel header** (so they are now peach bars: black text + 2px bevel), as well as **the current tab**
(also peach). The menu bar row was already 3D buttons; this time the bevel was changed from **1px to 2px**—
Motif's bevel is a two-pixel light band + a dark band; 1px just "outlines it," while 2px has that gritty feel.

⚠️ The same batch also adjusted several places to match the real machine: **popovers and dialogs are also teal** (previously left white, which is a modern look);
**the font is set to Helvetica / Nimbus Sans** (CJK fallback retained); menu hover changed to **brighten**
(the semi-transparent black on the teal background was almost invisible); the scrollbar trough changed to warm gray, and the triangle arrows changed to brown.

📌 **Final correction the same day: the above "menu as individual buttons" and "2px bevel" have both been overturned by the four real-machine images.**
The menu in the text editor screenshot is **one continuous teal band** with items laid out flat; only the cell under hover/open is sunken.
After magnifying the settings dialog to the pixel level, a raised key is **1px light on the top-left, 1px dark on the bottom-right**, with the face directly against the background and no outer black line;
when pressed, a warm gray face with a reversed bevel, persisting until the toggle is turned off. The current implementation is concentrated in the fully external
`styles/external-themes/cde/theme.css`: the peach hard-cap top bar, continuous menu band, two-tone window frame,
bar-header title strips, format/status/dialog buttons, sunken input areas, and popovers are all uniformly covered by this layer.

📌 **Final landing point for bitmap fonts**: ordinary outline TTFs (including versions that convert bitmap glyphs into square outlines)
are still anti-aliased by WebKit. The final `Nota GB16ST Bitmap` is a TTF with **EBDT/EBLC 16×16
1-bit strikes**; FreeType measured `pixel_mode=1`, and the menus, body text, AI panel, and titles
are all hard-pixel Song typeface when magnified. Both the CDE font stack in `styles/theme/shape.css` and
`--font-doc` in `styles/themes/cde.css` prefer it. The font **is not distributed with the package**;
when all preferred theme fonts are missing, `ui/font-check.ts` still shows the prompt.

📌 **2026-10-17 follow-up (this item takes precedence): the previous paragraph's "not distributed with the package" is now void.**
The Regular/Bold TTFs of `Nota GB16ST Bitmap` are now placed in `src/assets/fonts/`, loaded by
`@font-face` in `styles/cde.css` and included in the frontend installer; the copyright and GPL-2.0
font embedding exception text are placed in the same directory and copied by `tauri.conf.json` into the installer's `licenses/`.
`ui/font-check.ts` directly judges bundled fonts as available and no longer treats "not installed on the system" as missing.
Its `unicode-range` covers only CJK; Western text falls back to Noto Sans / Noto Serif, avoiding HZK
half-width glyphs making Western text too bold and abnormally wide. `font-synthesis:none` forbids 600 weight from being synthetically bolded,
and CDE document titles default to 400 weight.

📌 **2026-10-17 second consolidation (this item takes precedence): interface Regular and body Bold are separated.**
In the real-machine screenshot the interface title was still 600, so the browser selected the 700 bitmap for CJK, making the whole screen one notch heavier
than the original CDE machine. Now `@font-face` is split into `Nota GB16ST Bitmap` (declares only 400) and
`Nota GB16ST Bitmap Bold` (declares only 700): the CDE shell, except for `.ProseMirror` body text, uniformly uses
`font-weight:400`, and card titles that explicitly write 600 can only hit Regular; document `strong`
separately attaches Bold. Western text still uses Noto Sans / Noto Serif and does not touch HZK half-width glyphs.

📌 **2026-10-17 third consolidation: switch to the complete font from the first screenshot.**
The above two fixes for HZK/GB16ST are both void. The real problem was not font weight, but that the CJK-only font we extracted
is broken on the Western cmap: the font previewer sees misaligned half-width glyphs when reading the file directly,
and in the app `unicode-range` hides it. Now the external theme package uses
`src/styles/external-themes/cde/assets/fonts/Nota-WenQuanYi-Bitmap-Song-EBDT-16px.ttf`
an editable source file generated from the complete 16px WQY PCF, with 16×16 EBDT/EBLC bitmaps for both ASCII and CJK;
CSS actually loads a lossless WOFF2 container of the same font,
`Nota-WenQuanYi-Bitmap-Song-EBDT-16px.woff2` (about 653KB), to shorten theme data inlining and
WebView cold-start parsing time. Both the interface and documents choose
the same family and no longer use `unicode-range` to exclude Western text; CDE is fixed to the native 16px grid,
`font-synthesis:none` and the shell uniformly use 400, forbidding extra synthetic bolding. The WQY copyright, full GPL text, and
source notes are placed in the same directory as the font; the manifest is recorded in `THIRD-PARTY.md` §9.

📌 **Theme icons are also CSS variables**: `Icon` outputs `data-icon="<逻辑名>"` and concatenates it into
`--icon-<逻辑名>`; the theme CSS only needs to declare
`--icon-nota-close-symbolic: url("../任意相对路径/close.svg")`.
Resource paths are relative to the theme CSS file and may be shared within the `themes/ui/` root; the backend
`theme_assets.rs` uniformly inlines images and fonts as data URIs. The CDE external theme's self-drawn 16-slot
hard-edge icons are placed in `src/styles/external-themes/cde/assets/icons/`, provided by the theme's own
`theme.css` are connected through the same set of variables.

📌 **Fixed 2026-10-16: hardcoded colors in document themes turn into black text on a dark background in dark mode** (user-reported "in dark mode some themes' bold text looks like this" plus a line "**suggest not hardcoding colors**"). Root cause: three light themes hardcoded `#000000` / `#16191c` on `strong`, while the dark patch only covered the six `h1..h6` — so bold text became invisible on the dark paper. The fix follows the user's line: `strong` changed to `color: inherit` (in light mode nearly indistinguishable from the original black, in dark mode it automatically brightens); in the same batch, the hardcoded vertical bar `#000` and text color `#3a3a3a` of the `latex` blockquote were changed together to `currentColor` / `inherit` (same root cause). ⚠️ **Rule**: coloring text in document themes must always go through variables or `inherit`; hardcoding a color value is equivalent to planting a landmine in each of the three dark tiers. ⚠️ Two same-kind spots not touched today (no errors, just ugly in dark mode): the `#f7f7f7` family of background colors for `th` in the three themes, and the light background of `adwaita` inline code blocks — they don't involve invisible text (light background with dark text is still readable), left for when some dark theme needs fine polishing.

⚠️ The three dark ones are **color patches** (`themes.rs` puts the same-named light `concat!` in front), layout has only one copy |

The write actions of the first two axes are in `applyTheme(settings)` (`src/styles/applyTheme.ts`), by
the one in `ui/useAppearance.ts`, `useEffect(() => { if (settings) applyTheme(settings); }, [settings])`
triggered (⚠️ **moved in from `App.tsx` on 2026-09-25**, the caller is still `App.tsx`; the unsubscribe function must be handed out,
BUG-7). It also sets `--editor-font-size` onto the inline style of `document.documentElement`,
and writes `data-editor-font-size="custom|auto"` on the root element. Only when "Appearance → Editor font size" has actually been adjusted
is it `custom`; switching back to auto must **remove** the inline value, letting `theme.css`'s `:root` default take over.
`--ui-font-size` continues to manage only the shell; the editor body inherits from `.editor-pane`'s base font size; do not write back
length multiplications like `calc(length * number)`, WebKitGTK will silently judge them invalid.

⚠️ **User font size must override the theme's absolute root font size**: some document themes (e.g. GitHub) write both
`--doc-font-size: 16px` and the body root's `font-size: 16px`; only changing `.editor-pane`'s inheritance base
will not take effect. `editor.css` therefore, at `data-editor-font-size="custom"`, takes over the body root font size as
`1em` (or the em multiplier the user writes in "Document theme → Body size multiplier"), and with
`data-doc-font-size="custom"` overrides the absolute `px` the theme writes directly on the body root. When both are off, the
theme fully controls the default font size. Verified 2026-11-01 in an isolated window with the GitHub light theme: appearance font size
18 → 29px, body size multiplier 102% → 150% both immediately change the on-screen headings and body, and persist correctly.
**Document themes go through a different effect** (needs async CSS fetch), see §3.3.

⚠️ **The same page also has two items not belonging to this section**: **Zoom** (`appearance.zoom` + `ctrl_wheel_zoom`
+ **`ctrl_wheel_target`**) and
**View mode** (⚠️ since 2026-10-07 it is **no longer in settings**, the `view_mode` part is at the end of this section).
First zoom — it
**writes no DOM attributes, nor CSS variables**, but calls `webview.setZoom()` — so it is not in the "four axes"
table above; it takes a completely different path (`ui/useZoom.ts`). Why not CSS: this app
is filled by `100vh`; after CSS scaling the content is taller than the window, and the bottom edge gets clipped.

⚠️ **The Ctrl+wheel pair is two cells, not one** (**second cell added 2026-09-26**): `ctrl_wheel_zoom`
only controls "whether it takes effect"; **what changes** is decided by `ctrl_wheel_target` — `"font_size"` (**default**,
adjusts editor font size 12~32px, 1px per step) or `"zoom"` (adjusts whole-page zoom 50~300%, 10% per step).
⚠️ **The default is font size**, counterintuitive to the switch's name (`..._zoom`), so the settings page lays them out as
**switch on top, dropdown below** ("Hold Ctrl and use wheel" → "Wheel changes what"), making this cell visible.
The font-size tier **conveniently turns on `appearance.custom_font_size` and immediately writes the root's
`data-editor-font-size="custom"`** — without turning it on that number doesn't count, and the theme's absolute font size will keep
overriding it, making the wheel look like a broken feature. Full spec in `docs/03` §5.6b.

⚠️ **Since 2026-09-27 zoom also has a third entry: keyboard** ("View → Zoom In / Zoom Out / Actual Size",
`Ctrl+=` / `Ctrl+-` / `Ctrl+Shift+0`, `docs/07` item 75). It **does not write a separate set** —
`ui/useZoom.ts` extracts `应用缩放(值)` (clamp → `webview.setZoom` → debounce 400ms persist),
the wheel and the three menu entries **call the same function**. Two specs differing from the wheel are written at that file's header:
**does not look at `ctrl_wheel_zoom`** (that cell only controls whether the wheel takes effect), **does not follow `ctrl_wheel_target`**
(that cell only controls whether the wheel changes font size or zoom). ⚠️ Keybindings go through `commands.ts`'s `accel`,
dispatched by the keydown of `useMenus` (**any key handled is always `preventDefault`**; ⚠️ **since 2026-09-29 the reverse is also wired** — what the editor has already handled is not taken over again, the criterion being the first line of that listener `if (e.defaultPrevented) return;`, cause see BUG-53) —
this is not a formality: WebKitGTK has its own whole-page zoom; attaching a separate listener won't block it, and it would zoom two steps at once.

**View mode** (`wysiwyg` / `source` / `split`) isn't even "appearance": it decides how many panes the editor
shows, whose word counts, so it doesn't go in this table (`docs/03` §5.2 also marks it "not an appearance axis").
⚠️ **Since 2026-10-07 it isn't even a settings item**: `view_mode` retired from `Settings` (the mode became
**in-session state, not persisted**, always `wysiwyg` on every launch, user's exact words "please set default startup to
WYSIWYG") — the dropdown on the "Editor" page was deleted in the same batch, now only the three "View" menu entries and the status bar
`</>` remain. See `docs/03` §5.2 last paragraph.

⚠️ `guessDesktop()` currently **always returns an empty string** (WebKitGTK doesn't tell JS the desktop environment),
so `auto` actually always falls back to Adwaita. The code comment states: once the XDG portal's
`color-scheme` is wired up, switch to reading the portal's value.

### 3.1b ⚠️ Size constants not belonging to the four axes

In `theme.css`, besides the four axes' variables, there is also a set of **layout constants**. They **don't change with any style**,
hardcoded in `:root`:

| Variable | Value | Used by |
|---|---|---|
| `--sidebar-width` | `240px` (⚠️ **mutable since 2026-09-30**, see below) | Left sidebar |
| `--dock-width` | `260px` | **Right plugin bar** (added 2026-09-22) |
| `--toolbar-height` | `38px` (⚠️ **this cell is the exception, see below**) | Toolbar |
| `--statusbar-height` | `26px` | Status bar |
| `--zen-peek` | `6px` | The narrow strip that **recalls the top bar** in immersive mode (§2.10, added 2026-09-25). ⚠️ It and `--toolbar-height` are a pair: that strip must be clearly shorter than the top bar |

⚠️⚠️ **`--sidebar-width` is the only one in this group with a settings item** (2026-09-30,
`appearance.sidebar_width`): when dragging the handle at the sidebar's right edge it is rewritten pixel by pixel, persisted on release,
written back by `styles/applyTheme.ts` on next launch. ⚠️ In `:root` this `240px` is now a
**fallback value** — it still must equal the three 240s of `SidebarResizer.tsx`'s `侧栏宽默认`, `appearance.rs`'s
`Default` (`tests/sidebar-resize.test.ts`'s first group watches this),
but **it is no longer the criterion for "the UI is actually 240"**. Other constants in the three-axes section remain as before.

⚠️ **This cell's write entry has an extra "if not a number, fall back to factory value"** (added 2026-09-30): `applyTheme.ts`
when reading `appearance.sidebar_width` first passes through `Number.isFinite`; if not a number (backend didn't provide this cell)
it writes `240`. ⚠️ **Without this fallback, more than this cell is harmed**: the computed `NaN` gets
**actually written in** by `setProperty("--sidebar-width", "NaNpx")` — it overrides the above `240px`
(i.e. this cell's own fallback value) while itself being invalid, so the whole `width` declaration becomes invalid,
falls back to `auto`, and the sidebar width is instead stretched by content (measured up to **486px**). Looks **neither like 240
nor like an error**. ⚠️ The same gap in `SidebarResizer.夹侧栏宽` had a fallback from the start,
after filling in the `applyTheme` spot on 2026-09-30, the criteria at both places are finally complete (the numbers and range "three
240s, 180~480" see §2.2 that row). ⚠️ The time it was hit was **running an old binary** (backend didn't recognize
this cell), but the fallback handles the "value not obtained" category, not just that one source.

⚠️ **Why `--dock-width` is 20px wider than `--sidebar-width`, not the same value**:
plugin cards have name + version + capability tags, denser than a file tree of "one filename per line".
**Keeping the two values separate is deliberate; saving one variable isn't worth it.** ⚠️ This refers to **factory values**: after dragging the sidebar
it can be wider than the plugin bar, or narrower — the two numbers no longer have a fixed relative size.

⚠️⚠️ **`--toolbar-height` is no longer a pure constant since 2026-09-26**: among those six system appearance drafts,
Adwaita's headerbar is 44px, Yaru's is 40px. Its **default value is still `base.css`'s `:root` (38px)**,
but in `theme/shape.css` the adwaita and yaru blocks **each override it**. The criterion is **only adjust upward**:
the drafts' 44 / 40 are larger than our 38, use them; **Breeze's 32, Win11's 32, Win10's 30 are all not used** —
those three are smaller than our 38, and our top bar holds 26–36px controls; copying them would clip them.
⚠️ It is **not** the OS title bar height: this app's window is `decorations: true` (system-drawn frame),
`--toolbar-height` is our own content row. So "the draft's title bar / window corner radius / window buttons /
window outer shadow" these four categories **simply can't land** — those are drawn by the window manager, not CSS, see §3.2c.

⚠️ **When changing these values, two places will go wrong along with them, and neither errors**:
① In `marks.css`, `pre.nota-srcmark::before`'s `right: calc(100% + 15px)` writes
`pre`'s padding (14px) and border (1px) **as literals** — when changing `pre`'s padding, change along
(⚠️ this rule moved 2026-09-26 from `app.css`／`editor.css` to `marks.css`,
`editor.css`'s code block section still records this pair's relationship);
② right-clicking the plugin bar changes width, which changes the body area width; `.milkdown`'s column width
(`--content-width`) depends on this — width changed, column width not changed, body column stays that wide
(left-aligned since 2026-09-25; centered before that; **since 2026-10-09 this variable defaults to unset = full width**,
so only those with "Limit body width" on will encounter this). ⚠️ No matter which tier, it is **not centered**.
Both are the "wrong but invisible" kind; scan `grep -rn "calc(100% + 15px)" src/styles/` before changing.

### 3.2 Two-dimensional multiplication: `theme.css`'s organization convention

```text
[data-ui-mode="…"]    只设**颜色**变量
[data-ui-style="…"]   只设**形状**变量
两者相乘（同时挂在 <html> 上，各自命中）
```

| Category's variables | Who sets | Specifically what |
|---|---|---|
| Color | `[data-ui-mode]` (including `:root`'s light fallback) | `--bg` `--bg-subtle` `--bg-raised` `--bg-hover` `--bg-active` `--fg` `--fg-muted` `--fg-faint` `--border` `--border-strong` `--accent` `--accent-fg` **`--link`** `--danger` `--warn` `--success` `--shadow` `--doc-bg` `--doc-fg` `--code-comment` `--code-keyword` `--code-string` `--code-number` `--code-function` `--code-attr` `--code-tag` `--find-hit` `--find-current` | ⚠️ **`--link` was added 2026-10-06** (BUG-66): link color in body text, default `var(--accent)`. Added because **the "no document theme" tier originally had not a single `a` rule**, links fell back to the browser default blue (`#0000EE`), unreadable in dark mode; and the three document themes each write **bare `a`**, so the default rule in `editor.css` uses `:where(…)` to **flatten the specificity**, letting the theme win via runtime injection order. ⚠️ **Underline is on by default** (user decided 2026-10-06); copied from VMark is the "outline ring on keyboard `:focus-visible`" item.
| Shape | `[data-ui-style]` | `--radius-sm` `--radius` `--radius-lg` `--control-height` `--spacing` `--toolbar-height` `--toolbar-shadow` `--btn-font-weight` `--switch-w` `--switch-h` `--switch-knob` `--switch-travel` `--material-blur` `--material-saturate` `--press-scale` (`--press-scale` only macos provides a value; `--material-*` the four material styles each provide one; macos / ghub / plasma / windows / windows10 additionally swap the `--font-ui` font stack — ⚠️ **only write generic names like "Segoe UI", not proprietary Win11 font names like `Segoe UI Variable`**; proprietary fonts aren't distributed with the package, see §3.2c) |
| Color **(exception)** | `[data-ui-style="x"][data-ui-mode="y"]` (**two attributes**, placed at the end of the file) | Styles with a genuine identifying color: ghub's cool gray-blue border and `#0d1117` canvas, plasma's Breeze blue, yaru's orange, yaru-blue's Yaru blue, adwaita/macos/windows/windows10's system blue. ⚠️ Those 14 cells also provide the **buttons and switches** two families (`--btn-bg` three states + `--btn-border`, `--switch-on` / `--switch-off` / `--switch-knob-bg`) — ⚠️ they are **not** generic quantities, other uses see §3.2c. ⚠️ macos's two cells additionally provide three things **only usable by selectors**: `--menu-fill` and `--menu-fill-fg` (menu highlight and the text on it), and `--press-scale` pairing value only it provides. ⚠️ **Write one copy each for light and dark**, **seven styles × two modes = 14 cells**, **not one cell may be missing** (⚠️ before 2026-10-07 it was eight styles 16 cells: that day the user said "only Yaru is needed, Yaru Blue is not needed", `yaru-blue` whole tier deleted). ⚠️ **Note**: the shape section can **list two selectors sharing** (`yaru-blue` was written this way back then) — when adding an accent-color variant of the same language, follow this style, don't copy the corner radius again |

⚠️ **Do not write colors into the `[data-ui-style]` section**. Once a color is hardcoded in a style, that style
can't be paired with dark mode — and "I want macOS style + dark" is an inevitable requirement. The reverse is also true:
the `[data-ui-mode]` section only handles colors, **must not change corner radius or behavioral dimensions**.

**What about exceptions**: styles with a genuine identifying color are written as **two-attribute selectors** (`[data-ui-style][data-ui-mode]`),
placed at the end of the file. It is more specific than single-attribute selectors, stably overriding the two sections above, while **still being multiplicative** —
every one of the 14 cells is defined, no combination of "that style paired with dark is unreadable" exists.

⚠️ **Accent color must be given together with `--accent-fg` (the text on it).** A light accent color with white text is unreadable,
this is the most error-prone cell among the 14. Today's lowest cell is **Yaru light** (white text with `#e95420`,
contrast 3.1:1) — **deliberately kept**, because Ubuntu's own default button is drawn this way; changing it wouldn't be Yaru anymore.

⚠️ **That tier was originally called Yaru Blue (`yaru-blue`, added 2026-09-24 / deleted 2026-10-07**, user's exact words "only Yaru is needed, Yaru Blue is not needed") — it **is not a color Nota configured**: Ubuntu's `index.theme` writes
`X-Yaru-Accent-Name=blue` / `X-Yaru-Accent-Color=#0073E5`, the dark one uses its
contrast-optimized tier `#2a95ff`. The user explicitly asked for this tier ("e.g. yaru, yaru blue, macOS, windows, plasma, etc.").
⚠️ The previous version here said "the only pre-announced exception hasn't been written into CSS yet" (referring to yaru's orange). **Now it's written in**,
and more than one tier. The yaru comment in `theme.css` is the same thing, updated together.

⚠️ **Since 2026-09-25, `theme.css` has an extra section at the end of component selectors only for macos** (the only such section in the whole file).
The variable table can't express three things, which can only land on selectors: **material** (`background` + `backdrop-filter`,
plus a layer of `@supports` fallback), **"changing the background color requires changing the text on it too"** (menu highlight is the whole system blue,
the checkmark column, shortcut keys, and arrow on top each have their own color; not changing them together means blue text on blue background),
**animations that only take effect under a certain condition** (`prefers-reduced-motion` / `prefers-reduced-transparency`).
Three hard rules:

- **Every line carries the `[data-ui-style="macos"]` prefix** — the other 13 cells not a single byte touched.
- **What can be expressed with variables goes back to the two sections above**, must not be scattered here. The criterion is simple: would this value
also make sense in another style? If yes, it's a variable.
- **Not going into this section means that behavior only exists in macos**, this is **deliberate**: the whole system-blue menu highlight,
the scale-down on press, the menu "growing in place" rather than "sliding down from above", are all platform traits;
leaking them to other styles makes a mishmash. So a style-specific selector appearing in `theme.css`
is itself not a bad smell; the bad smell is **every style having its own section**.

⚠️ **`@supports (backdrop-filter)` does not equal "it will actually blur".** This repo runs on WebKitGTK,
measured: `@supports` reports support, actually not a single pixel blurs — probing the glass alpha to 0.55,
the body text under the menu is still **clearly readable as-is**. So that glass layer's alpha is the only defense against "text on text",
set to 0.97 (a measured number, not a casually picked "looks transparent enough"), ⚠️ **don't lower it further**.
⚠️ Headless visual inspection (`docs/06` §5) **can't verify blur**: measured on Xvfb it doesn't blur.
What can be verified is only "is it still readable with blur gone" — and that happens to be the more important half.

📌 **2026-12-13 macOS visual refresh:** the macOS-only branch follows the
macbetter system theme's desktop scale: 28px controls, 6/8/12px radii,
28px material blur at 180% saturation, `#f2f2f7` / `#1c1c1e` canvas colors,
system-gray sidebar surfaces, and 12px menus with 24px rows. macbetter is
Apache-2.0; this uses its published design values, not a runtime dependency or
copied component bundle.

📌 **2026-12-25 Puppertino layer:** the macOS branch now also adapts Puppertino
2.0 (MIT) macOS 27 tokens and rule patterns: system fills and separators,
menu/select edge rims, material blur at 20px/180%, 510-weight push buttons,
3.5px focus bands, 16px window radius and capsule scrollbars. The material
alphas stay near opaque because WebKitGTK reports backdrop-filter support
without actually blurring; this preserves text legibility while keeping the
Puppertino geometry and hierarchy.

`src/styles/app.css` (and `menubar.css` / `tabs-status.css` / `home.css` / `toast.css` / `sidebar.css` / `bars.css` / `editor.css` split out from it /
`settings.css` (+ `settings-controls.css` / `settings-widgets.css` split out from it) /
`editor.css` (+ `editor-inline.css` / `editor-blocks.css` split out from it) /
`gate.css` / `diff.css` / `review.css` / `dock.css` (+ split out from it
`panel.css` / `panel-data.css` / `plugin-list.css`）/ `marks.css` /
`math.css` / `diagram.css` / **`overlay.css`** / `share.css` / `heatmap.css`）
the iron rule (written at each file's header): **colors and sizes always go through variables**,
hardcoded color values or corner radii should not appear there — hardcoding one means supporting one fewer style combination.

⚠️ **`marks.css` is the skin for the two kinds of "marker at cursor" hints** (split out 2026-09-26):
`.nota-srcmark` (block-level/formula's `#` `>` ` ``` ` `$`, **absolutely positioned floating marker**, drawn in the gutter without consuming width)
+ `.nota-markhint` (**inline** bold/italic's `**` `*`, `::before`/`::after` +
`content: attr(data-markhint)`, ⚠️ **consuming width** is a deliberate tradeoff, reason see `docs/05` §4.11).
⚠️ **Since 2026-10-05 the right symbol no longer uses `::after`, switched to `Decoration.widget(…, {side:-1})`** (`docs/07` BUG-65) —
`::after` would block the cursor **to the left** of the right symbol; reason and Typora's two images in `docs/05` §4.11.
⚠️ Both **share the same recipe** (`--fg-faint` + 0.16s fade-in + non-selectable + no mouse events),
⚠️ **neither may be multiplied by `opacity` again** (deleted from `.nota-srcmark` on 2026-09-25, reason in that item's comment);
⚠️ Symbols **go through attributes, not CSS**; when adding a third kind of hint, do not write the literal into `content`.

⚠️ **In `editor.css`, on 2026-09-27 a family of "inline markup appearances" was added** (highlight / superscript / subscript /
underline + raw HTML / comments + footnotes); for the mechanism see `docs/05` §4.13; here we only record **where they land**:
`mark` (highlight, `--mark-bg` / `--mark-fg`), `sup` / `sub` (`.75em` + `vertical-align`,
**do not set the font size yourself**—that typography comes with the tag, see the entry in `docs/05` §4.13 about "`标签` and `html标签`
are two different things"), `u` (underline color goes through `--fg-faint`),
`.nota-html-block` (raw HTML block, rendered by the security whitelist; only comments and source-edit mode continue to use
monospace + `--bg-subtle` background. In the resting state, block borders and `HTML </>` labels are not shown; when the mouse enters or the block gains
keyboard focus, a light gray background, a thin border, and a source-toggle label are shown. The HTML rendering area uses the normal pointer and no longer shows
the text I-beam),
`span[data-type="html"]` (inline HTML),
`sup[data-type="footnote_reference"]` / `dl[data-type="footnote_definition"]` (footnotes).
✅ **On the evening of 2026-09-27, a window was opened and it was confirmed that this family really renders** (highlight yellow background, underline, superscript raised, subscript lowered,
block-level comment italic lighter; screenshots `B1-乙.md.png` / `E4` / `G3`). Starting 2026-10-25, ordinary block-level HTML
is rendered safely, preserving the above markup and footnote styles.
📌 **2026-11-01 inline markup gains IME boundaries**: when the cursor in cases like `==1==|` stops outside the closing marker,
Chinese composition input will not bring new characters into the highlight/bold. During composition the plugin does not rewrite the paragraph; after it ends, if WebKit
mistakenly stuffs `event.data` inside the adjacent marker, only then is it moved back outside the closing marker. Composing correctly inside the marker
is unaffected. For the criterion see `tests/inline-editing-rewrite.test.ts`.
📌 **Same day, unified cursor-across-atom rules**: Left / Home can pass through real syntax atoms to reach the true start of the line;
at the start of inline formula source, Left, and at the end, Right, both return directly to the body text; the three delimiters use the same coordinate semantics.
📌 **2026-11-02**: the inline formula preview is no longer an absolutely positioned element within the paragraph, but is attached to the viewport layer and positioned by the formula center; the preview box itself does not participate in document flow, and its content is centered with flex. This way it is drawn on first entry into edit mode, and it will not stretch the editor scroll height into a fake blank line.
⚠️ **This family must be written in `editor.css` rather than `marks.css`**: the export path (`editor/export.ts`)
embeds only three CSS files—`theme/base.css` + `editor.css` + `katex.min.css`—**`marks.css` /
`code-block.css` / `math.css` / `diagram.css` are entirely absent**. Writing the appearance into
`marks.css` has the consequence that **those four kinds of markup have no styling at all in the exported HTML**.

⚠️ **In the same batch there is also a pair of even more "invisible" appearances**: in the "convert only when displaying" tier of smart punctuation,
`.nota-smart-hide` (the original text is compressed to **0 width**) and `.nota-smart-show` (the widget draws a stand-in),
are also in `editor.css`. ⚠️ Both are each one line in `editor.css`, but **they are not purely decorative**:
the two decorative halves (`Decoration.inline` + `Decoration.widget`) must work with CSS to both
"hide the original text" and "show the stand-in"; the symptoms of missing one half are respectively "the original text is still there" and "`--–`".
⚠️ The reason for using `font-size: 0` rather than `display: none` (cursor coordinate conversion) is written in
the paragraph at `editor.css`. ⚠️ One point different from the family above: the `Render` tier **cannot reach export at all**
(`editor/export.ts` creates a separate instance and directly takes `pm.innerHTML`, while `create-types.ts`'s
`标点` cell explicitly says export must not pass it), so its landing point choosing `editor.css` is merely "following this family
in placement", not forced by the export constraint.

To add a new value on a new axis, **all three places are indispensable**: `theme.css`, the enum of `src-tauri/src/settings/mod.rs`,
and this section.

### 3.2b What the default cell looks like (adjusted for "light and brisk" on 2026-09-24)

The user's two sentences that day: "**The default style can be made a bit lighter and brisker.**" "**Absolutely do not use serif fonts as UI fonts.**"
Both land on **the default cell**, that is, `ui_style = auto` + `ui_mode = auto`—
⚠️ and `auto` on this machine lands on **Adwaita + follow system**
(`guessDesktop()` always returns an empty string, see §3.1; `adwaita` is also the fallback when it cannot be detected).

**The direction of adjustment is "the places that look heavy", not redrawing a color scheme**. What each of the three tiers changed:

| Tier | Changed | From → To | Why |
|---|---|---|---|
| Light (`:root`) | `--bg-subtle` | `#f6f7f9` → `#f7f9fc` | The background of those horizontal bars in the toolbar/status bar is grayer than the body text, making the whole bar look sunken |
| | `--border` | `rgba(0,0,0,.11)` → `rgba(0,0,0,.08)` | The full-screen 1px lines are the main source of "heaviness"; lightening one tier keeps the layering |
| | `--accent` | `#2a5e9e` → `#2f6fd0` | The original value was dark navy blue, too heavy as a control color. ⚠️ With white text 4.9:1 (AA threshold 4.5) |
| Dark | `--bg` / `--bg-subtle` / `--bg-raised` | `#1b1d21` one tier → `#1e2126` / `#262a31` / `#2d323a` | The original background was close to pure black, so panels could only be separated by bright lines, and too many lines made it busy |
| | `--border` | `rgba(255,255,255,.12)` → `.10` | After the background is moved brighter, the lines can be pulled back |
| | `--doc-bg` | `#1b1d21` → `#1e2126` | Follows `--bg`; if not, the edit area would show a color-block boundary in dark mode |
| Adwaita shape | `--radius-sm/--radius/--radius-lg` | `4/6/10` → `5/8/12` | One tier looser than GNOME's own version |
| | `--control-height` / `--spacing` | `30` / `8` → `32` / `10` | Same as above |

⚠️ **Why change the Adwaita tier instead of adding a new "light and brisk" style**:
`auto` lands here, that is, "the default appearance" is it. **If a new style were added,
people who already have `auto` saved would see no change at all**, which amounts to not changing anything. The cost is that
`[data-ui-style="adwaita"]` and GNOME's real values **are no longer identical value by value**—
the original values are recorded in the comment of the paragraph at `theme.css` (`4/6/10/30/8`);
before changing it back, first read that sentence "the default tier is for people who have never chosen a style, not for GNOME users to compare against".

⚠️ **Two boundaries we dare not cross further** (both written in code comments):
the light version of `--border` **has a lower bound of `.06`**—any lower and it becomes invisible on an ordinary screen at 100% zoom;
"cannot see the boundary" is harder to use than "a bit heavy"; the dark `--bg` **has an upper bound of `#2a2e34`**—
any higher and it collides with `--bg-raised`, and the "floating up" layer cannot be seen.

#### "The default cell" also includes **the panels' initial toggles** (user request on 2026-09-24)

The user's third sentence: "**Do not expand two menus by default when opening the app.**"

This means the left sidebar and the right plugin bar **are both closed at startup** (the two `useState` initial values of `sidebarOpen` / `dockOpen`
changed from `true` to `false`, `App.tsx`).

⚠️ **What was overturned is the default value, not the rule that "the plugin should be on the right"**: the plugin bar is still on the right,
still has three entry points (the "Plugins" button in the top bar / the × in the bar / the menu "View → Plugin Bar"),
what is turned off is only **the state at the moment of startup**—what you should see first when opening the app is a clean body of text,
not a strip on each side. After collapsing, that cell's width is fully returned to the body text.

⚠️ **Making it "remember the last appearance" is another matter**: it is the same kind of thing as which page is selected in the left sidebar,
it is **the state while viewing**, not a property of the document (the two entries in §2.5 are written in more detail than here).
If it really needs to be persisted, it should go together with the `content_width` batch, not as a separate item.

#### ⛔ UI fonts must not use serif (machine-checked)

This is a **hard rule**, not a style preference. It entered the code once and was cleaned up once:

- Where it appeared was `.format-glyph-italic` in `bars.css`—for the `I` glyph in the toolbar
it set `font-family: var(--font-doc)`, while `--font-doc` is the **document** body font stack,
whose first non-empty item is a serif (Songti / the Song typeface family). **Using it to draw glyphs in the UI is itself wrong**,
even if only for a single letter.
- Now that `I` **is an icon** (`nota-format-text-italic-symbolic`), the whole rule was deleted,
and a ⛔ comment was left in place explaining why it cannot come back.

**Item ⑥** of `tools/doc-sync-check.sh` checks exactly this, blocking both paths:

1. **Direct writing** `serif`: scan all lines in `src/styles/*.css` and `windows/index.html`
that "contain `serif` but are not `sans-serif`" (comment lines and the `--font-doc` line itself are exempt—
`--font-doc` **may be** serif; it is for body text).
2. **Detour** `var(--font-doc)`: check under `src/styles`, apart from `theme.css` / `editor.css`,
**who references `--font-doc`**. ⚠️ The second one is the path that actually had a problem—
when item ⑥ was first added, only the first one was written, and writing styles like `.format-glyph-italic` could still pass.

### 3.2c 2026-09-26: six system-appearance drafts turned into themes (including **four things that could not be implemented**)

That day the user successively provided six parameter drafts for "the native appearance of such-and-such system" (macOS acrylic / KDE Breeze /
Windows 11 Mica / **Windows 10 Acrylic** / Ubuntu Yaru (orange and blue tiers) / Adwaita),
each giving specific px and hex. This section records **which one was adopted as-is, which one had its value changed, and which one simply cannot be done**—
because "changed according to the draft" and "changed into something viewable" are two different things; if not written down, someone will copy the draft again next time.

#### ✅ Adopted as-is

Shapes and colors (**14 cells**—the Yaru blue tier was deleted after that day, see below) were re-taken according to the draft; the per-tier values are in the respective comments of `theme/shape.css` and `theme/color.css`
(the line above each says "Draft: …"). Three **newly added slots**:

- **`windows10` as a whole tier**—the specific styles go **from six tiers to seven** (together with the "follow system" `auto`,
there are nine items in the list; ⚠️ the sixteen cells count these **eight** tiers, excluding `auto`). ⚠️ It is **a coexisting generation**,
not a replacement for `windows`: the draft specifically states "not Mica", right angles + acrylic, which is indeed different from Win11's small rounded corners +
Mica. ⚠️ On 2026-09-26, `ui_style` was changed from an enum to `String` (the user-imported-draft
  path), so these historical source definitions live in the CSS/source tables, not in a Rust enum; they are not packaged unless a distribution explicitly selects them.
- **The `--btn-*` family** (`--btn-bg` / `--btn-bg-hover` / `--btn-bg-active` / `--btn-border`):
the draft gives "the button's own background and stroke", while the generic quantities (the `--bg-hover` batch) **are also used by the file tree,
menus, and input boxes**; changing them directly would drag along a whole area. ⚠️ **What Adwaita gives is `transparent`**—
in its scheme, ordinary buttons are **flat with no background**, and only float up a layer on hover / press.
- **The `--switch-*` family**: switch sizes and colors differ per tier (48×24 / 44×22 / 42×22 / 40×20),
whereas `settings.css` previously had hardcoded 36×14 + `left: 18px`. ⚠️ The default value **is pixel-for-pixel equal** to before the change
(see the formula above `--switch-travel` in `base.css`). ⚠️ **Added 2026-09-30**: in this family,
`--switch-on` was previously hardcoded per tier, causing switches not to follow after the user set a theme color; now when the user
**explicitly sets a theme color**, it is overridden inline by `accent.ts::accentVars`. 📌 **2026-11-14**:
the two macOS tiers were also changed to `var(--accent)`, so when no custom theme color is set, switches follow the macOS system blue,
no longer separated from the overall accent color. Other styles may still keep their own factory switch colors.
- **`--material-bg` / `--material-blur` / `--material-saturate`**: glass background color and blur radius.

#### ⚠️ Values that were changed (**not typos, but calculated**)

**① The secondary grays in the drafts generally fail AA (4.5:1) in light mode.** This repo has a hard rule:
`--fg-faint` and `--fg-muted` must meet the standard on **the most unfavorable background layer** (in light mode that is `--bg`).
The grays given in the drafts (`#86868b`, `#666666`…) are mostly around 4.0. The handling is **one unified rule**:
**use the draft's gray if it is sufficient; if not, take "the closest value that just passes 4.5"**, then move `--fg-muted` **one more tier outward** from it
(darker in light mode, brighter in dark mode), ensuring the two layers **stay ordered** and both meet the standard. Final values (the measured contrast on the most unfavorable layer is in parentheses):

| Tier | Light `--fg-faint` / `--fg-muted` | Dark `--fg-faint` / `--fg-muted` |
|---|---|---|
| macOS | `#5e5e62`(5.62) / `#6c6c71`(4.55) | `#b1b1b4`(5.64) / `#9e9ea2`(4.52) |
| Breeze | `#586263`(5.61) / `#657171`(4.52) | `#aeb4ba`(5.66) / `#9fa6ad`(4.81·draft original value) |
| Windows 11 | `#606060`(5.67) / `#6e6e6e`(4.60·draft original value) | `#a4a4a4`(5.60) / `#949494`(4.60·draft original value) |
| Windows 10 | `#606060`(5.62) / `#666666`(5.13·draft original value) | `#a4a4a4`(5.60) / `#999999`(4.90·draft original value) |
| Yaru (⚠️ "Yaru blue" was originally listed alongside it; deleted with that tier on 2026-10-07) | `#5e6272`(5.66) / `#6b7183`(4.54) | `#b7bbc3`(5.64) / `#a4a9b4`(≈4.5) |
| Adwaita | `#606061`(5.67) / `#6f6f70`(4.53) | `#b1b1b5`(5.63) / `#9e9ea3`(4.51) |

⚠️ **`--btn-bg` does not participate in this check**: WCAG 1.4.3 excludes "disabled controls",
and the button background is not the layer that carries body text anyway. Do not use it to pad this table.

**② The places where the accent color stands in front of text (knowingly violating, listed one by one).** The drafts' accent colors paired with their own text
fail 4.5:1 in several tiers when calculated. The handling **differs per tier**; there is no unified solution:

| Tier | How handled | Why |
|---|---|---|
| Adwaita light `#3584e4` + white text = **3.77:1** | **Adopted as-is, not changed** | It is GNOME's own accent color, and it is **the default landing point of `auto`**; changing it would make people who never chose a style see a GNOME that is not GNOME |
| Yaru orange `#e95420` + white text = **3.1:1** | **Adopted as-is, not changed** (it has been this way all along, already registered) | Ubuntu's own default button is drawn exactly like this; changing it would no longer be Yaru |
| Breeze light: draft `#3daee9` + white = 2.49:1 | **Do not use the draft's value**; keep the original darker `#1d7fb8` | 2.49 is too low; it cannot be explained by "that is the style" |
| Win11 dark: draft `#4cc2ff` + dark text | **Switch to another value from the draft, `#0078d4` + white text** (4.53:1) | The same draft has a tier that passes |
| ~~Yaru blue light: draft `#208fe9` + white = 3.40:1~~ (tier deleted 2026-10-07) | **Use the draft's own hover tier `#1979c7`** | Another tier in the same draft, still Yaru blue |
| ~~Yaru blue dark: draft `#208fe9`~~ (tier deleted 2026-10-07) | **Adopted as-is**, but `--accent-fg` uses dark `#06203a` (4.84:1) | Dark text is correct on a dark background; this tier is a rare "dark background + dark text" combination in this repo; calculate before changing `--accent-fg` |

> ⚠️⚠️ **The hover / pressed states of `--accent` are not tokenized.** The draft explicitly gives hover / pressed accent colors for five tiers,
> but this repo's `.btn-primary:hover` / `:active` use **a style-independent**
> `filter: brightness(0.94)` / `brightness(0.88)`. On the two tiers with **dark background + dark text**,
> pressing toward darker would **crush the text contrast** (calculated: for the deleted Yaru blue tier, dark hover down to `#1463a4` leaves only 2.63:1).
> Therefore those five sets of hover/pressed colors **were deliberately not implemented**—this is **technical debt**, not "already done".
> To hook them up, hover/pressed must first be turned into tokens as well (14 cells × 3 states); that is another matter.

**③ The opacity of `--material-bg` is all raised to 0.97.** The draft gives 0.90–0.98, but **this machine's
WebKitGTK silently ignores `backdrop-filter`**—measured: at opacity 0.55 the text behind is "clearly readable as-is",
at 0.88 it can still be read, and **0.97 is a safe floor**. So it is better to look somewhat solid than to make fake glass that "looks transparent but is not actually blurred".
The blur radii in the draft **are copied verbatim into `--material-blur` and stored** (3/4/6/18px), to take effect directly when one day it really blurs.

**④ `--font-ui` writes only generic names, not proprietary font names.** The user himself explained: "Some of the above you do not need to reference,
for example fonts; the fonts are proprietary fonts, and using them directly would infringe". So none of the fonts in the draft
`Segoe UI Variable` / `Segoe MDL2 Assets` / `SF Pro` / `Breeze Sans` / `Ubuntu Sans`
**came in**; the original generic stack is used (`Segoe UI` is a generic name on Windows, and **is not distributed with the package**).
**No font files were added to the repository.**

#### ⛔ Four things that cannot be done (**do not pretend they were done**)

The first few items in all six drafts are "window rounded corners / title bar height / window buttons / window outer shadow,"
as well as "the window's overall acrylic/Mica blur." These four categories **cannot be done by this application**, for the same reason:

**the window is `decorations: true`** (`src-tauri/tauri.conf.json`) — the border, rounded corners, outer shadow,
title bar, and those three window buttons **are all drawn by the window manager**, not in our DOM. CSS cannot touch them,
and `--toolbar-height` is not the title bar either (see §3.1b). The **only** place we can do material is the **overlay** we draw ourselves
(`.menu-popup` / `.menu-sub`), so that `@supports` section is attached only to menus.

⚠️ **Therefore, for those "window-level" parameters in the drafts, this repository never writes "implemented"**: they are written into the docs and into comments
marked as "owned by the WM, this application cannot change it," rather than slapping on an approximate rounded corner to make up the numbers.

⚠️ Two other **structural differences** are also recorded here to avoid repeated discussion:

- **`--toolbar-height` must not be arbitrarily reduced by default**; on 2026-10-25 the user converged continuously according to Typora, and the final hard upper limit for the Adwaita toolbar container is **28px**, with menu items at 24px and font size at 14px. This is an exception explicitly specified by the user;
- **Yaru is deliberately not in the material list**: its draft explicitly states "opaque, no blur,"
so the two lists of `theme/extras.css` (`@supports` and `prefers-reduced-transparency`)
list only four: macos / plasma / windows / windows10.

### 3.3 How axis four (document theme) is implemented — **it is not the third CSS variable axis**

⚠️⚠️ **Rewritten once on 2026-09-23; the conclusion of the previous version is entirely void.** The previous version of this section discussed
"installing the theme that comes with an external editor": scanning three directories (Nota's own + the external editor's bundled one + its flatpak one), expanding
`@import`, inlining the font `url()` as a `data:` URL, and then **promoting** the theme's `:root` variables
**to global** so that the `--nota-bridge-*` at the end of `theme.css` bridges them to the shell.

**The user rejected this entire approach on 2026-09-23**, for two reasons (quotations paraphrased in their original meaning):

1. The user decided "do not bundle external editor themes, it would infringe copyright" and "do not support external themes for now."
—— Because of copyright issues, that entire compatibility chain (three directories, import expansion, font inlining, `base64` dependency)
**was all deleted**.
2. "This is document style, not interface style; it should not affect the UI theme."
—— That "promote to global + bridge" was exactly the root cause of **the lower half of the face changing along with it**: choose a light document theme,
and the sidebar, menus, and plugin bar all become bright together, leaving half the application bright and half dark. The bridge was removed too.

So axis four is **not** "the third CSS variable axis"; it is not the same kind of thing as axis one / axis two / axis three:

| | Axis one / axis two / axis three (interface appearance) | Axis four (document theme) |
|---|---|---|
| Where values come from | Enumeration, fixed at compile time | Three built-in sets + **files the user drops into the directory** (runtime) |
| Landing point | `data-ui-*` attribute on `<html>` | A `<style id="nota-doc-theme">` injected into `<head>` |
| Scope | The entire shell | **Only below `.editor-pane`** |
| Relationship with the other | The two **multiply** | **Completely unrelated to axis one / axis two**, sharing not a single variable |

**Pipeline** (`src/styles/doc-theme.ts` + `src-tauri/src/themes.rs`):

```
启动时 nota_doc_themes() → DocThemeInfo[]（id / name / builtin）
选了某条 → updateSettings({document_theme: **id**}) → settings 落盘 + setSettings
          → `ui/useDocTheme.ts` 的 effect 拿 id 去 api.theme.css(id) 取回**文本**
          → scopeDocThemeCss()：new CSSStyleSheet().replaceSync() 让浏览器解析
            （**不用正则切 CSS**），然后逐条改写选择器
          → 注进 <style id="nota-doc-theme">（追加到 <head> 末尾）
```

**Scoping rules** (this step is a security boundary, not beautification):

1. Anything already containing `.editor-pane` is **passed through as-is** — wrapping it again would produce `.editor-pane .editor-pane h1`,
which would never match;
2. When `:root` / `html` / `body` appear alone, they are **rewritten as** `.editor-pane` (**not prefixed**)
—— they refer to "the root of the body tree";
3. Everything else gets the `.editor-pane ` prefix;
4. `@media` / `@supports` are **drilled into** (the selectors inside must be scoped as well);
5. `@font-face` / `@keyframes` / `@page` are passed through as-is (their contents are not selectors);
6. `@import` / `@charset` and unrecognized at-rules are **dropped**.

📌 **Rule 2 is the key to this bug fix.** The previous version **promoted** `:root`'s variables **to global** for the shell to consume;
this version **rewrites them to the editor area**, so the variables can no longer escape. **"Letting some theme modify the shell" is exactly what this version is meant to block.**

📌 This scoping is **enforced mechanically**, not relying on self-discipline when writing themes — even mistakes in theme files cannot leak into the interface.
`themes.rs` also has a corresponding regression test (`内置主题不碰界面变量`) that watches the three built-in sets
to ensure the names `--ui-font-size` / `--font-ui` / `--sidebar-width` / `--nota-bridge` do not appear.

📌 **Scoping governs "where a theme can modify"; there is another place in the opposite direction: one rule in `editor.css` deliberately **overrides** the theme.**
When the very first block at the top of the document is a heading, it does not take its own top margin (**BUG-42**, 2026-09-26, a defect reported by the user):
`.editor-mount .ProseMirror > :is(h1, h2, h3, h4, h5, h6):first-child { margin-top: 0 }`——
3 class/element pairs versus the theme's 2, so **the theme cannot override it**. The reason is that the semantics of that `margin-top` is "how far from the previous paragraph,"
and the first block of the document **has no previous paragraph**; the theme has nothing to say here.
⚠️ This is the **only** exception of this kind; think carefully about the cost before adding a second one: this exception means
**the statement "a document theme must be able to modify everything in the editor area" (original wording in `docs/05`) has boundaries** ——
the more boundaries there are, the more they become pitfalls that theme authors cannot discover. The count and criteria are in the BUG-42 row of `docs/07` §2.

**The three built-in sets** are in `src/styles/themes/*.css`, and `include_str!` is compiled into the binary — so
**the theme menu is not empty on a newly installed machine**, and not a single third-party CSS is bundled (copyright).

⚠️ These six files are written as **ordinary document CSS**, **without any scope prefix** (`h1 { … }` is exactly `h1`),
relying on the rule above to attach them uniformly. A theme consists of two parts:

- **Changing tokens** in `:root`: `--doc-bg` / `--doc-fg` / `--border` / `--bg-subtle` /
  `--radius` / `--code-*` / `--select-text-*` / `--font-doc` / `--doc-font-size` /
`--doc-line-height`. ⚠️ The editor area skeleton styles in `editor.css` are **written using tokens**,
so changing tokens can swap the code block background, border, and rounded corners together, **without having to fight editor.css over selector specificity**
(and you cannot win: that side is `.editor-mount .ProseMirror`, two selectors);
- Writing the typography that `editor.css` **does not cover**: headings, links, blockquotes, tables, horizontal rules, lists.

⚠️ **On 2026-09-28, the `img` entry in the three themes gained an extra `video`** (written as `img, video { … }`):
the style of that player in the editor area is in `src/styles/video.css`, while the **export** path
**strips all** class names starting with `nota-` (`editor/export.ts`) — videos there only recognize **element selectors**,
so the size rule must also be written in the **document theme**. All three must have it, and `tests/video-view.test.ts`
the third group watches it (the symptom of missing one is "after exporting some themes, videos span the full width," only discovered when sharing screenshots).
⚠️ Semantically it is the same rule as `img` (do not overflow the body column, rounded corners follow the theme), so it is written in the same
selector list, without a separate rule.

⚠️ **`--code-*` must come with each theme.** The code block background color is chosen by the theme; reusing the interface one would produce
"dark background with dark text." This is also watched by a test.

⚠️ **The fallback for `--select-text-*` must be the two system colors `highlight` / `highlighttext`**,
and cannot be omitted: when `--x` does not exist, `background: var(--x)` makes the entire declaration invalid and fall back to `unset`
(that is, `transparent`), with the symptom that **the selection is invisible**.

**Source mode is also on this line** (2026-09-23):

- `editor/source.ts`'s highlighting and themes (`notaHighlight` / `notaTheme`) **do not hardcode a single color value**,
they all go through the tokens above—so when the document theme changes or the UI light/dark changes, source mode follows along.
⚠️ **Do not add color constants there**; adding them is equivalent to opening another source of drift;
- **The height chain of the editor area is "write `height: 100%` at all three layers"; this is the fix for BUG-15** (2026-09-24):
`.editor-mount` → `.milkdown` → `.ProseMirror` layer by layer `height: 100%`, `.milkdown`
sets `display: flex; flex-direction: column`, `.ProseMirror` takes `flex: 1`,
left and right padding **belongs to `.milkdown`** (`padding: 0 56px`, that gutter line),
top and bottom padding belongs to `.ProseMirror` (`padding: 48px 0 120px`). ⚠️ **Must be `height`, cannot be
`min-height`**: under `min-height` the box gets stretched taller by the body text, and when the document is short the lower half of the screen is **dead**
(clicking does nothing, cannot click, and the cursor cannot go there)—the old version's symptoms were exactly this,
clicking y=500 / y=700 had no response at all. ⚠️ Source mode (`.editor-pane-source`) is **not** in this chain;
it has its own `height: 100%; overflow: auto`; when changing it, look at it separately from the chain above.

**User themes** go in `~/.config/nota/themes/document/<id>/theme.css`. **Adwaita / Adwaita Dark are two read-only built-in ids**; files with the same name in the user directory are ignored; only other ids can be added as user themes. The old flat CSS is no longer read; user themes are still not wiped on upgrade. ⚠️ `themes.rs::check_id` is the security boundary here: **ids only allow ASCII letters and digits
and `-` `_`**, because the path is built from it (`<主题目录>/<id>/theme.css`). Whitelist rather than blacklist—
harder to bypass than "filter out `..`". The cost is that **Chinese filenames cannot be used**; this is an intentional trade-off:
the display name is written in the file (the menu shows Chinese); the filename is just a key.

⚠️ The command's input parameter is **an id, not a path** (`nota_doc_theme_css(id)`), so the frontend **simply does not have**
the ability to "make the backend read an arbitrary file". The previous version passed a path + a directory prefix check—that version had no vulnerability,
but "passing an id" is **structurally impossible to get wrong**.

⚠️ **`applyDocTheme(null)` means "no theme"**: it is not injecting an empty CSS block, it is **removing that `<style>`
element**. So "No theme (built-in)" returns to Nota's own styles, not "bare HTML with no styles".
⚠️ When the id cannot get CSS (the user deleted that file), **quietly take the null path**, do not pop an error—
switching machines and cleaning the disk both cause this situation; it is not an error that should interrupt the user.

### 3.4 Switching the UI: all four axes are connected

| Axis | UI switch | How to change it |
|---|---|---|
| Axis one (UI style) | ✅ **Yes**: Preferences → Appearance → UI style (dropdown) + the "Style folder…" button on the right | `updateSettings({ui_style})`. Each platform package lists **only its compiled native style**, plus styles imported by the user. Users can add tiers themselves by dropping `<id>/theme.css` into `~/.config/nota/themes/ui/`. Legacy `auto` / `platform` values normalize to the compiled native style, and a retired built-in id without a matching user theme falls back to it. |
| Axis two (light/dark) | ✅ **Yes**: Preferences → Appearance → Light/dark (two **thumbnails**) + Follow system preference (toggle) | `updateSettings({ui_mode})`. Also in that section is the UI font size (slider) |
| Axis three (accent color) | ✅ **Yes**: Preferences → Appearance → Accent color (a `<input type="color">` + "Follow style" button) | `updateSettings({accent})`. ⚠️ "Follow style" writes the value back as **an empty string** (not the current color)—writing a color "pins" it, and it will not change when the style changes. ⚠️ Unrecognized values are **not silently swallowed**: a red line appears right next to the input box: "(Unrecognized "…", treated as follow style)". ⚠️ This color **only controls the accent color** (buttons/selected state/focus ring); the background colors controlled by the light/dark axes do not move at all |
| Axis four (document theme) | ✅ **Yes**: menu bar "Theme" column | `updateSettings({document_theme: id})`, ⚠️ **starting 2026-09-25 it is "written into the currently effective slot"**—when `dark_theme_separate` is on under dark mode, it writes `appearance.dark_document_theme`. The checkmark in the menu and the display on the settings page are both **the effective set**; the criterion is in `ui/useDocTheme.ts` |

📌 **2026-12-20 platform interface bundling:** official builds use
`branding.uiStyle: "platform"` and compile only the matching native style:
Adwaita on Linux, macOS on macOS, and Windows 11 on Windows. Distribution
profiles may instead set one concrete built-in `uiStyle` and
`lockUiStyle: true`; the host reapplies that style on load and save, and the
Appearance selector is disabled. A distribution `primaryColor` is scoped to
its default style, so it cannot recolor user-installed themes. An explicit
user accent still wins.

⚠️ **Placing the UI theme and the document theme separately is intentional**, not arbitrary: on 2026-09-23 the user explicitly requested that the UI theme and the document theme
Separated. The previous version crammed both into the "Theme" menu, which made it look like "the Theme menu governs the whole application."

⚠️ **Half of the "Appearance" page was dead before 2026-09-25**: `zoom` (scale the entire interface),
`ctrl_wheel_zoom`、`custom_font_size`、`reading_speed`、`dark_theme_separate`、
`dark_document_theme` six items **stored values with no reader whatsoever** (measured: `zoom` 100→300, the interface
does not move a single pixel). Now each item is wired up; for the landing points see the row in `docs/10` §11.2.

⚠️ **Preferences has neither "OK" nor "Cancel"** (see the file header of `ui/settings/SettingsDialog.tsx`):
appearance must be adjusted while watching, and every change lands directly into `updateSettings` (memory first, then disk).
Since it takes effect immediately, a "Cancel" would either lie (it cannot undo what has already been written to disk) or require building a whole
"stage-and-rollback" mechanism—not worth it for a button that has no value.

### 3.5 Layout of the preferences dialog (rebuilt 2026-09-24; **from 2026-10-19, 12 regular pages, with "Advanced Settings" and "Developer Mode" shown only in developer mode**)

📌 **2026-12-13: Settings interface mode reduces Preferences only.** Standard
exposes every section. Simplified hides Shortcuts and Advanced. Minimal keeps
General, Editing and Appearance only. If developer mode is enabled, Advanced
stays reachable in every mode so its status row can turn developer mode off
directly. It does not control the menu bar or any other application-shell
control; those follow their own explicit visibility settings. The page policy is
`ui/settings/section-policy.ts`.

📌 **2026-12-19 compact Settings defaults:** The standalone Settings window opens
at 820x580, and the embedded Settings card caps at the same 820x580 size before
viewport-relative clamping. The window remains resizable. This is a shared size
default rather than a platform-specific visual branch.

> ⚠️ Source of the layout: on 2026-09-23 the user requested "make that preference list the same layout as VMark,"
> the reference source is outside the repository at `../vmark-ref` (**ISC**; for provenance and license boundaries see `docs/10` §11.3).
> ⚠️ **Two gaps remain after 2026-09-27** (`docs/07` §3 **item 45**): the VMark version is a **standalone window**
> (its own title bar), left column **11 sections**, shortcuts **editable**; the Nota version is an **overlay layer** on the main window, **11 pages**.
> ⚠️ **The "shortcuts read-only" gap was closed that same day** (the user explicitly asked for "do it, add a 'Shortcuts' block in settings,"
> see the "Shortcuts page" row below)—**stop saying "all three are still undone" from old memory**; that would make the next person
> implement something that already exists. Read that cell before touching this section.

```text
┌──────────────┬────────────────────────────────────┐
│ [搜索设置…]  │  外观                              │
│ ▸ 文件       │  界面风格            [下拉 ▾]      │
│   编辑器     │  明暗               [浅][深]       │
│   图像       │  跟随系统偏好          ( ●—)       │
│   Markdown   │  主题色            [█] 跟随风格   │
│   导出       │  界面              ──●────  15px    │
│   外观       │                                    │
│   文档主题   │                                    │
│   快捷键     │                                    │
│   强制专注   │                                    │
│   拓展       │                                    │
│   通用       │                                    │
│ [ 完成 ]     │                                    │
└──────────────┴────────────────────────────────────┘
```

| Position | What it is |
|---|---|
| Left column | Search plus File / Editor / Image / Markdown / Export / Appearance / Document Themes / Shortcuts / Force Focus / Plugin Settings / Extension Management / General. Developer Mode is appended only when enabled. Update controls belong to General. Order and icons live in `SettingsDialog.tsx` under `ORDER` and `SECTIONS`. |
| Right column | The current page. One **row** = a label on the left (optionally with a line of small text) + a control on the right; several rows form one **group** |
| Keyboard | `Esc` turns it off; **`Tab` / `Shift+Tab` cycle within the panel** (focus trap, added 2026-09-25). ⚠️ This panel is marked `aria-modal="true"`, and before that it had **only Escape as a keyboard handler**—pressing Tab could send focus to the **editable body text behind the panel**, after which typed characters went straight into the document, invisible to the user behind the panel (`docs/07` BUG-21). ⚠️ The panel has **no portal** (the settings primitive does not pop `MenuPopup`), so "focus outside the panel" equals "should be pulled back"; if any page is later changed to a floating layer, this gate must be opened for it |
| "File" page | Startup options / outline / save & restore / file tree / drag-and-drop / default extension / record history / ask me before closing. ⚠️ Since 2026-09-24 this page holds "Auto Save" and "Ask me before closing"—they **live in top-level fields** (not in the `[files]` table); moving them into the table would silently reset values in old settings files to defaults; the UI does not reflect this distinction. <br>📌 **2026-10-16: `confirm_unsaved` finally has a second reader.** Since 2026-09-22 it only governed "closing a tab"; **closing the whole window never asked** (this is exactly what friend-list items 7/16 reported). Now it also governs window closing: the host reads it in `CloseRequested` (`src-tauri/src/lib.rs::关窗前要问`); if it is on and the mirror has unsaved changes, it blocks that shot and hands it to the frontend to ask "Save all and quit / Quit without saving / Cancel" (`ui/useQuitGuard.ts`). ⚠️ **The two are one switch, not two**—turning it off makes "ask on tab close, don't ask on window close" disappear together, which is exactly the semantics this setting should have. Each listed document title is wrapped in localized quotation marks: corner brackets in Chinese and straight quotes in English. |
| "File" page · "On startup" | **Three progressive levels**, **actually effective since 2026-09-27** (before that `files.startup` was a **decoration**: nothing read it, and the startup section unconditionally restored everything = always behaved as the third level). ① **Automatically create new after opening** (`new-file`, **default**)—a blank page; ② **Automatically open last files after opening** (`last-file`)—restore those last tabs; ③ **Automatically open last files and folders after opening** (`last-session`)—tabs **plus** the file tree in the left sidebar. ⚠️ The help for that group deliberately states that **"folders" means the file tree in the left sidebar**—calling it "directory" would make people think it means "the last save location used." ⚠️ **Default behavior changed on 2026-09-27**: people who never touched this item now start with "a blank page" instead of "everything" (that is exactly the meaning of the first level, and has always been `StartupAction`'s `Default`). ⚠️ The first level is **not "do nothing"**: the "Recent" list and scroll positions are still read (that is a feature governed by another setting and should not be dragged down by the startup level); ⚠️ the folder to restore in the third level is **read back from the session sidecar** (`session.rs::会话.workspace`, the fifth of the five items); on the host side the workspace is only a `Mutex<Option<PathBuf>>` and is necessarily empty on cold start—the recorded entry is persisted in `nota_workspace_open` / `close` |
| "Appearance" page | UI style / light-dark / follow system preference / **theme color** / **font size** / **zoom** (+ **Ctrl+wheel** two cells: whether it takes effect + which number it changes) / show status bar / **show menu bar** (+ **menu bar style** dropdown: Nota-drawn / system native) / word count / formatting toolbar / **dark mode**. ⚠️ **The two "Ctrl+wheel" cells have been two controls since 2026-09-26** (switch "use wheel while holding Ctrl" + dropdown "what the wheel changes," **default changes font size**, and turning font size switches to "Custom"), inside the "Zoom" group, right below the zoom input box; for the specification see `docs/03` §5.6b. ⚠️ **The "theme color" group was added 2026-09-26** (`appearance.accent`, between "follow system preference" and "font size"): a native color picker + "follow style" button, **follow style = write the value back as an empty string**, and unrecognized values show red text beside it (`styles/accent.ts`'s `parseAccent`; for the specification and derivation see `docs/03` §5.2b). ⚠️ Note it is not the same as "UI style": **style provides the default value, this item is the override value**, and it overrides `--accent` / `--accent-fg` / `--switch-on` **three variables** (the third added 2026-09-30: user reported "the right-side switch is still orange"—the color block followed, the switch did not; see the file header of `styles/accent.ts`). ⚠️ The first three groups write **top-level fields** (`ui_style` / `ui_mode` / `ui_font_size`; `accent` **is in the `[appearance]` table**, do not move it to top level following the first three groups), the rest are in the `[appearance]` table—moving them into the table would silently reset values in old settings files to defaults (there is a whole passage in the file header). ⚠️ **Before 2026-09-25 six items on this page were dead**: `zoom` / `ctrl_wheel_zoom` / `custom_font_size` / `reading_speed` / `dark_theme_separate` / `dark_document_theme` stored values that nobody read (measured: `zoom` 100→300, the interface does not move a single pixel). Now the landing points are respectively `ui/useZoom.ts` / `styles/applyTheme.ts` / `ui/outline.ts`＋`StatusBar` / `ui/useDocTheme.ts`; item by item see `docs/10` §11.2. The "dark mode" group has two things: use a separate set (switch) + which set that is (dropdown, **empty string = follow light theme**). ⚠️ **The "show menu bar" group was added 2026-09-28** (`appearance.show_menu_bar`, placed adjacent to "show status bar," both grouped between "interface zoom" and "word count"): a switch, **on by default**; the same group adds a `menu_renderer` dropdown, **default Nota-drawn**, switchable to system native, and switching immediately mounts or unmounts the native menu. On 2026-12-12 the expanded-window fallback was removed: `menu_renderer` now applies unchanged when the window is maximized or full screen. ⚠️ **Its default being opposite to "formatting toolbar" is intentional** (the commands on the toolbar are all findable in the menu; the menu bar is the **master entry** for commands: Recent, Export, and Extension Management are only in it, and hiding it by default equals giving new users an empty interface). ⚠️ Turning this cell off **from the settings page also triggers that "how to turn it back on" hint** (the hint hangs on the effect in `ui/useChromeVisibility.ts` that watches the field jump, not in the menu item's handler); this is intentional: people who turn it off from the settings page **equally** need to know `Alt+M`. ⚠️ **On 2026-09-30 this page gained a field "not drawn in the UI"**: `appearance.sidebar_width`—**there is no control for it in the settings page**; the only entry is dragging the handle on the right edge of the sidebar (the row in §2.2). **This is deliberate**: that edge is itself a control, and adding a number box would mean two entries for the same number, and of two entries one will inevitably rot first. ⚠️ So in the future, to verify "whether the sidebar width is actually persisted," **do not look at the settings page** (it does not show it); look at `[appearance]`'s `sidebar_width` in `~/.config/nota/settings.toml`. ⚠️ **2026-10-04 (item 45, two groups added following VMark screenshots)**: ① **"Window" group**—`appearance.show_filename_in_titlebar` (a switch, **on by default**): "write the file name in the title bar"; after turning it off the window title is always `Nota`, ⚠️ **that `•` dirty flag also becomes invisible** (it is concatenated into the title, landing point `ui/useWindowTitle.ts`; the other unsaved landing point is the tab dot `ui/TabBar.tsx`, already recorded on the field). ② **"Focus mode" group**—`appearance.focus_mode_dim` (three-level radio `标准` / `强` / `更强`, **default standard**): `F8` how dark non-focused content is dimmed in focus mode, written the same way as the other three appearance axes as **writing `data-*` of `<html>`** (`ui/useFocusDim.ts`; **the default level does not land an attribute**), the value is in `styles/editor.css`'s `--focus-dim`, and `tests/focus-dim.test.ts` pins the five names together. ⚠️ It is **not in the `[focus]` table**—that is the ledger for forced focus (`settings/focus.rs`); this cell is a field of `[appearance]`; do not confuse two things that share a name but are different |
📌 **2026-11-02 font size override**: if an imported Typora theme hardcodes `html { font-size: … }`,
"Font size → Custom" will take over both the `.editor-pane` baseline and the body relative font size; when "Auto" is selected
it shows the unified recommended value of 15px and hands control back to the document theme. Dragging the slider immediately switches to Custom;
the last custom value is retained but will not be shown as the recommended value. For the criterion see `tests/zoom-scope.test.ts`.

| "Document theme" page | **Read-only**: which set is currently in effect + "Open theme folder…". ⚠️ It shows **the set in effect** (in dark mode with "dark mode → use a separate set" on, it is `appearance.dark_document_theme`, not `document_theme`); the criterion is two pure functions (`ui/useDocTheme.ts`); in that case **an extra group** "a different set is used in dark mode" appears, in which a row "used in light mode" also reports **the other set** (added 2026-09-25. ⚠️ That row is not decoration—**delete it and the whole group cannot render**; for the reason see the `:has()` entry at the end of this section). ⚠️ **This page deliberately has no selector**: the only entry for switching themes is the "Theme" menu; two sources of truth would silently diverge. ⚠️ **Two things on 2026-10-04** (items 41 / 43): ① "Open theme folder…" **rescans the list after returning successfully** (the `重扫` cell of `useDocTheme` → `api.theme.list()`)—dropping in a new `.css` no longer requires a restart; **no polling is done**. ② The "dark mode" group (on the "Appearance" page) gains a gray note: the three built-in sets are **read-only**; to modify one, place a `.css` with the **same name** in the theme folder—**explanation only, no automation** (no "click to write the file") |
📌 **2026-12-13 current Document Themes page:** the older "read-only / no selector" account in the preceding row is obsolete. The page has a current-theme selector plus folder, refresh and import actions. Its four document typography adjustments—custom line height, paragraph spacing, body font and body font size—are one `Document Typography` group rather than four separate groups. The selector writes the currently effective light or dark slot through the same rules as the Theme menu.

📌 **2026-11-01 theme entry update**: the Appearance page and the Document Theme page both provide "Import Typora theme…" and "Import ZIP or CSS…". The former directly selects a flat Typora theme folder and copies the CSS, `@import`, fonts, and images as-is; the latter can continue to import official Nota theme packages, or select a single Typora CSS. After import both lists refresh immediately, and the Document Theme page and the Theme menu read and write the same settings. The five built-in Typora 1.14.9 sets `github` / `newsprint` / `night` / `pixyll` / `whitey`, as well as LaTeXTypora's `latex` / `latex-dark` / `latex-dev-dark`, have all been actually imported and switched in a window. On 2026-12-14 the selector parser was reconciled against Typora exports: repeated `#write` keeps specificity on one ProseMirror root, CodeMirror 5 theme wrappers map to CodeMirror 6, TOC/language/diagram/alert/HTML/footnote nodes use their Nota equivalents, and HTML export applies `.typora-export` selectors plus the Typora variable bridge while the editor excludes export-only rules.
| Right extension bar (left edge) | **The 6px handle on the left edge can be dragged** (2026-10-11, user: "the left side of the extension menu can also be dragged"): during dragging it writes `<html>`'s `--dock-width` directly, and only persists to `appearance.dock_width` on release (200~560, factory 260). ⚠️ It is a **mirrored** pair with the one on the right edge of the sidebar (that one measures the left edge, this one measures the right edge). ⚠️ The × to the right of the title **was removed on 2026-10-11** (there are two ways to collapse: the `Extensions` switch at the top / the View menu) |
| "Editor" / "Image" / "Export" pages | For fields and groups see the three file headers: `settings/editor.rs` / `image.rs` / `export.rs`. **On 2026-10-25 the "Export" page was changed to a Typora-style two-section structure**: above the divider are five fixed items—General, PDF, HTML, Unstyled HTML, Image—with no add/delete/reorder buttons shown; below the divider are custom exporters such as Word, OpenDocument, RTF, Epub, LaTeX, MediaWiki, reStructuredText, Textile, OPML. The bottom toolbar provides add, delete, move up, move down, rename; the add dialog selects from templates, and new items can edit name, Pandoc arguments, style file, and "locate after export." ⚠️ These items share the same array and order with "File → Export"; changing settings immediately changes the menu. ⚠️ The fixed PDF is still subject to the light document theme gate; custom PDF also reuses the same gate |
| 　·"Editor" page → "Spell check" group | Switch + **the language block** (created 2026-10-10, heavily revised 2026-10-11): a list that **can check multiple languages** + a "add custom tag" cell + the **"where do dictionaries come from"** section below ("Import dictionary pack (.zip)…" / "Show dictionary directory in folder" two buttons + directory path + a hint about "three ways out" + the result of the last import). "Follow the system" is a native `.stg-switch` toggle matching the other settings switches, not a checkbox; turning it on clears the explicit language list. ⚠️ The list is drawn **in two tiers**: **those available on this machine** (from `nota_spell_dictionaries`) and **common but not installed** (checkable, with "not installed" written beside them—making them unclickable would make users think "this software does not support German"). ⚠️ **When the switch is off the whole block is not drawn** |
| "Image" page · three groups, six items | **Since 2026-09-26 every item is actually in use** (before that these six fields **had not a single consumer**—storable, ineffective, `docs/07` item 62). Three groups: **① "When inserting images"** a dropdown with five levels (`无特殊操作` / `复制到当前目录` / `复制到 ./assets` / `复制到 ./$(filename).assets` / `复制到指定路径`) + a "specified path" input row **drawn only when the fifth level is selected**; **② "which images the above rule applies to"** two checkboxes (local / network); **③ "image syntax preference"** three checkboxes. ⚠️ `$(filename)` refers to the **document name** (`笔记.md` → `笔记.assets/`), **not the image name**—that would become one directory per image. ⚠️ "Images at network locations" is **unchecked by default**, because checking it means "may download from the network on insert." ⚠️ That "specified path" row is **conditionally rendered** (`insert_action === "copy-to-custom"`), not grayed out—inserting while it is empty **raises an error telling you to fill it in**, and does not silently fall back to another directory |
| "Image" page → "Auto-escape URL on insert" | When enabled, spaces in file names are written as `%20`, for example `a%20b.jpg`. Local images can still be previewed normally: the local path is resolved during preview, but the original image address in the document is preserved. |
| "Image" page · the "Upload server" group in the lower half | **Added in the second batch on 2026-09-26** (`ui/settings/panes/ImageUploadGroup.tsx`): master switch / address / method (`post` multipart · `put` raw bytes) / field name / request headers (one per line) / which cell to take from the response (dot path) / content type / field name for network images, plus a **computed** "will it auto-upload on this machine right now." ⚠️ **It is not in `settings.toml`**; it is in `~/.config/nota/image-upload.toml` (**0600**, because the request headers column holds the user's token)—so this group **does not go through `paneWriter`**; it reads, writes, and keeps its own state by itself, the only group in the whole repository that does so. ⚠️ Therefore "General → Restore factory defaults" **deliberately does not touch this group**: wiping the user's token along with it is that kind of "only noticed after clicking" loss. ⚠️ **No provider is preset** (no names like smms / PicGo / imgur); address, method, field name, request headers, and which cell to take must all be filled in by the user—for the reason and boundaries see the second-category row in `docs/10` §11.2 |
| "Image" page · the `Note` paragraph at the bottom | ⚠️ **This paragraph was rewritten in the second batch on 2026-09-26; the old sentence "there is no 'upload service settings' here, and there never will be" no longer exists—do not look for it from old memory**. Now it states the **authorization specification**: off by default, no provider preset, usable only after the user explicitly configures it; at the same time it writes on the page that "this file is 0600, it holds the token, and it will not go into `settings.toml`" (users have the right to know where their credentials land). ⚠️ Also changed in the same batch are the ironic passage in the `ImagePane.tsx` file header, and the test case in `settings/image.rs`—its original name was `没有上传服务这一项`, now it is `图片设置里不许出现上传与密钥`: **the object it watches has changed** (no longer "upload settings must not exist," but "upload settings and keys must not be moved into the 0644 `settings.toml`"); when changing it, do not just change the name—change what it tests back as well |
| The Markdown page | **Most groups among the ten pages** (**seven groups**, since 2026-09-27): syntax preference / extended syntax / smart punctuation / **auto-correct** / code block / math / spaces and line breaks. ⚠️ It is **not an appearance axis**, so it was not put on the "Editor" page (that one governs how many panes, how wide, how often to save to disk). ⚠️ **Before 2026-09-27 most entries on this page only stored values and were not yet wired**—that day the six smart punctuation cells were wired (new consumer `src/editor/smart-punctuation.ts`) and **the "auto-correct" group was newly added** (`auto_correct`). 📌 **2026-11-01**: browser E2E has confirmed that with auto-correct on, both a normal trailing space and the browser-generated NBSP trigger replacement, and a single undo restores the original text (BUG-80). ⚠️ **One cell still has no consumer**: `unicode_punctuation` (it governs the **parsing** side); item-by-item registration is in `docs/10` §11.2 |
| The math formula group | The physics switch **is only written into `Settings`**; the rendering side is in `editor/math-macros.ts` (macro table) + `editor/create.ts` (set `katexOptionsCtx` in `.config`). ⚠️ **This page only governs the macro table matter**: the formula block's "click to edit in place + semi-transparent `$` / `$$`" is not in settings and has no switch; landing points `editor/math-view.ts` + `styles/math.css`. 📌 **2026-10-25**: the block formula edit state uses an equidistant four-sided upper source area and a lower `Math` preview box; the preview participates in the document flow and the formula is centered; inline formulas still use a short floating layer. The source box and the code box share `--font-mono`. 📌 **2026-11-01**: for inline formula source, pressing Left at the start exits to before the formula, and pressing Right at the end exits to after the formula; `$…$`, `\(…\)`, `\[…\]` share exact boundary coordinates. 📌 **2026-12-25**: ArrowUp/ArrowDown in the inline formula source consume the visible command suggestion list first; when no suggestions are open they exit editing and move the caret to the previous/next visual line (soft-break lines or adjacent paragraphs) instead of jumping to the input start/end. When no adjacent line exists the key is consumed and focus stays in the source input. Chromium and WebKit E2E cover suggestion selection, no-suggestion movement, and both layouts. The command table now covers common commands including `\LaTeX`, `\TeX`, fonts, functions, relations, arrows, and delimiters, with up to 20 matches per prefix. The CM Unicode font master of the LaTeX theme is converted to WOFF2 at build time. ⚠️ The command suggestion popup is likewise not in settings; its line limit is determined by `math-commands.ts::候选上限` |
| The Shortcuts page | **Editable on this page since 2026-09-27** (previously a read-only overview; `docs/07` item 45 (c) was settled that day). Entries are read from `menus` (the `App.tsx` copy, **already overlaid with the user's key overrides**; `walkMenuItems` depth-first + `formatAccel`), so `Ctrl+Shift+C` in submenus is also included, displayed as `⌘⇧C` on macOS. ⚠️ One row = one **bindable** command: on the right is a **record button** (click to enter recording, the next key combination is captured, `Esc` cancels) + a "restore default" cell; those without a key binding show **"Not set"**—that is exactly the path of "adding a key binding to a command that originally had none" (all bindable commands are in the table, not just those with existing bindings). ⚠️ **Conflicts are rejected on the spot** and it states clearly who that key binding now belongs to (no "first come, first served": silently assigning it to someone else would make the user think the change succeeded, **the UI would be lying to them**); the cost is that **two commands cannot swap key bindings**; to swap, one must first be cleared to "Not set." ⚠️ What is persisted is the **delta**: only the entries the user has touched go into `settings.toml`'s `[keys.overrides]`; the source of truth for the whole table remains `ui/commands.ts`—so adding new commands or changing default key bindings does not require the user's snapshot to be upgraded along with it (for the reason and the "value written as empty string = this command has no shortcut" level see the `settings/keys.rs` file header) |
| "Extensions Management" page | Chrome-style manager with Extensions, Updates and Trust management tabs. The Trust tab does not show a permanent count badge. Extension cards show identity, signature/origin, capability chips, errors, a direct enable switch, install/export/remove actions, an update action when available, and a Settings button that opens only that extension's declared settings before returning to the grid. A "Show permission list" control expands each capability into its localized name, raw identifier and human-readable description. `allowInsecureHttp` is displayed separately from `network.http`. Trust management edits local signer labels without showing trust dates or extension ownership. Shares the same `usePlugins` data with the right extension column. Built-in extensions remain non-removable and disabled extensions remain unloaded. |
| "Plugin Settings" page | Standalone settings page (`PluginSettingsPane.tsx`) renders declared text, multiline, range, toggle and select controls without knowing plugin ids. Text values stay in a local draft and commit after 350 ms, blur, Enter, or unmount, so each keystroke does not perform IPC, disk IO, metadata refresh or panel redraw. Ordinary text/toggle/range writes are persisted off the Tauri main thread and do not refresh plugin metadata. Values remain in `plugin-settings/<id>.toml`. |
| "Forced Focus" page | **Added 2026-09-26** (`ui/settings/panes/FocusPane.tsx`, 180 lines). Four groups: **Account** (total focus duration / alert duration) / **Weights** (how much is added per 1 minute of focus / how much is deducted per 1 minute away) / **Grace** (how many seconds after switching away before deduction starts + a grayed-out one) / **Alert** (sound the alert). ⚠️ On this page, **the `description` of every entry is not decoration**: in the user's model, "total focus duration" is **not** "how long to sit this round" but **the account's cap**, and "alert duration" is **not** "how often it sounds" but **how much is granted at the start**—describing them as "timers" would state the design of this feature backwards. ⚠️ **Not a single word of session state appears on this page** (the current balance, how many times it has sounded—these live only in memory and change every second; the outlet is the status bar cell in §2.11): showing a number that ticks every second on a settings page would make the whole page repaint, whereas the user comes to this page to **change parameters**. ⚠️ The `Note` at the bottom of the page is **what the user explicitly asked for** ("clearly tell the user what system permissions this may use, and guarantee that it will not steal any of your data"); it, the two entries in "About", and the explanation dialog shown on first entry **say the same thing and must be changed together in all three places** (§2.6g / §2.11) |
| "Forced Focus" page · "These apps don't count as slacking off" | ⚠️⚠️ **Grayed out, and this cell is not "not done yet"—it is "decided not to do it"**. The user cut it on 2026-09-26 ("No need to open the grace list. Just delete this feature, period"), and the field has been completely removed from `settings/focus.rs`. Keeping it rather than hiding it is to **tell the user "you can't find this path not because you failed to find it"**. ⚠️ **Its `title` says "decided not to do it"**, unlike the already-wired "Restore Draft" action; for why it is not done, see `docs/03` §5.6 |
| General page | Interface language / Extensions / Updates / Downloads / Settings package / Reset. The Extensions switch stops and hides all extensions without deleting their packages or per-extension enabled state. Updates contains startup checks, availability notifications, notification position and the manual update action. Download replacement rules use a stacked full-width layout, with the description above a fixed-size non-resizable textarea; each line is either a literal prefix or `/regex/flags => replacement`, with `$1` captures and `g` replace-all. Network failures name the rewritten URL. Settings packages use a `.nota-backup` ZIP with `manifest.json` and are not application installers. Each extension can independently export settings, data and its installable `.nota-plugin`; import opens the file picker immediately, then inspects the backup before applying anything. |
| "Developer Mode" page | **Shown only in developer mode**: shows that it is currently enabled, and provides debug logs, the settings file directory, turning off developer mode, "Element Hover Inspector", "Recording assistant", "Lua Extension Auto-Refresh", and "Developer Bridge". The Recording assistant switch is a persisted developer setting (`general.recording_assistant`, off by default) in the shared Settings dialog, so it is available in both the embedded and standalone Settings windows. The View menu and `Ctrl+Alt+R` only execute start/stop and export while Developer Mode and the recording setting are both enabled; the ordinary General page does not expose the switch. Element inspection is off by default; when enabled, hovering shows the actual font, color, size, padding, and selector. Lua auto-refresh is also off by default; when enabled, it watches `.lua` / `plugin.toml` and reloads transactionally, keeping the old version on failure. The developer bridge is off by default and shows running status, port, session count, and "Disconnect All Connections"; the enable dialog first shows five permission warnings, each accepting only a randomly specified digit, with the digit key positions reshuffled each time, followed by a debug password of at least 8 characters, a port, and an IP/CIDR allowlist. The real window has been verified frame by frame for the five-step confirmation, the form, the running status, and revocation. Turning off developer mode also stops the bridge, recording assistant, and auto-refresh together. Logs scroll in real time in a separate `--debug-log-window` process, with a fixed English plain black-background white-text style deliberately disjoint from the product theme, supporting full-text copy and export of `.log`; the `Show Diagnostics` at the top overlays the current window with compilation, system, toolchain, and Windows WebView2 / Linux GTK information. The auxiliary process does not load the editor or plugins and will not hold up the main window; when the WebView cannot start at all, the `--debug-log` snapshot mode is still available. The log process has no `AppState`; the shared page load callback may configure the WebView security policy only when the state exists, otherwise the window will panic before ready. "Restore Factory Settings" belongs to the General page. 📌 The Linux debug window explicitly `grab_focus()` to the WebView after it is shown, and retries after XWayland activation, to avoid the top level appearing active while fcitx5/Rime has no input context. |
| "General" page · "Interface Language" | One dropdown: `自动（跟系统走）` + host-provided built-in and installed language packs. Built-in labels are translated in the current UI. `dev` is an ordinary language choice when language development is enabled; it does not display a synthetic `dev-<base>` label. Selecting a language resolves and applies its table immediately. A dev pack's `base`/`base-from` is used only as its fallback pack; if that pack does not exist, English is used. Import, Refresh and Open language pack folder remain below the selector. Malformed packs appear as inline diagnostics and are not selectable. |
| Developer Mode page · "Language pack development" | Group shown below **Selectable interface text**. Enabling the switch selects `dev`; the user may switch away manually. The dev overlay and in-place editing are active only while `dev` is selected. The first enable creates `dev` from the effective interface language; later enables keep the existing pack. Accepted edits update subscribed interface text immediately and are broadcast to standalone Settings/About WebViews. The source row and multiline translation field wrap instead of truncating. Cards are 360–760px and scroll within the viewport. Ctrl/Cmd+Z and redo remain local to the field. Inactive cleanup is idempotent and emits no language-store notification, preventing an unstable `reportError` prop from creating React nested updates. Native system menus are drawn outside the WebView and are not translated in place. |
| Interface text hold editor | With language-pack development mode active, hold ordinary interface text with the primary pointer for 700 ms. A thin accent progress line appears after 120 ms; movement over 6 px, releasing, scrolling, or window blur cancels. On completion a flat in-place editor opens below the target (or above near the bottom), matching the target font. `Enter` applies, `Esc` cancels, and clicking elsewhere applies valid content. Document text, CodeMirror, inputs, textareas and selects never participate |
| "Files" page · the "File Tree / File Library" group | Three cells: **Show hidden files** (toggle) / **Which files to show** (`只显示 Markdown 和纯文本` / `全部显示`) / **Sort order** (`按名字（A→Z）` / `最近修改的在前` / `最近创建的在前`, **added 2026-09-28**). ⚠️ **Before 2026-09-28, two cells in this group were dead**: `show_hidden` and `tree_filter` had been on the interface since 2026-09-24, while the two checks on the host side were **hardcoded** (always skip names starting with a dot, read-only markdown)—toggling them was as good as not toggling. Wiring them up in the same batch is **paying off debt**, not a new feature. ⚠️ The wording of the three sort cells writes "newest first" into the labels: if it only said "by modification time", users would get a reversed order and think sorting was broken (the host-side tradeoff is written on `settings/files.rs::TreeSort`: **only the name option is ascending**, both time options are newest first; **directories always come before files**). ⚠️ Turning on hidden files **will not** reveal `.git` and `node_modules`—they are always skipped (the user flips this switch for `.github` / `.env`; exposing `.git/objects` would make this switch useless), and the `node_modules` in that help line on the settings page says exactly this. ⚠️ **The policy is passed to the host with every tree-fetch request** (a whole paragraph at the top of `ui/tree-options.ts` explains why the host is not allowed to read the settings itself: the settings path "changes memory first, then writes to disk", so the backend may still be holding stale values) |
| "Files" page · "Auto Save" | **Wired on 2026-09-25**, each of the two options in one place: `autosave_seconds` (N seconds after you stop typing) goes through `ui/useAutosave.ts`, and `[files].autosave_on_switch` (save before switching pages) is in `切换文档` of `ui/useDocuments.ts`. ⚠️ **Both options go through `saveDoc`**, the same path as `Ctrl+S`; a successful auto-save shows no prompt, a failure still prompts. 📌 **2026-11-01** adds a separate draft timer: saves to `data_dir()/drafts/` 1.5 seconds after you stop typing or after 5 seconds of continuous input, and can be recovered even when auto-save is off and the document is not yet named; it does not modify the original file |
| "Files" page · "Restore Draft" | ✅ **Wired on 2026-11-01**: the button is no longer gray. It reads copies in `data_dir()/drafts/` that have not yet been restored to the current tab; after confirmation it first restores the original path, and if the original file does not exist, opens it as an unnamed dirty tab; the source file is not touched before saving. Saving / reloading / deleting / explicitly discarding clears the corresponding copy |
| Editor section · "Auto save when switching files" | ⚠️ **The three paths of "switching pages"**: clicking a tab, opening a file, and creating a new document all count; **closing a document does not**—that path has its own "Save and Close", and if the user chooses "Discard and Close", saving again here would do the opposite of their choice (the reason is written next to the `closeDoc` line) |
| Editor section · ~~"Edit Mode"~~ | ⚠️ **This cell is gone as of 2026-10-07**: the mode became **session state, not persisted** (the user's exact words: "Please set the default startup to WYSIWYG"), `view_mode` retired from `Settings`, and that dropdown along with its group was removed from `panes/EditorPane.tsx`—`VIEW_MODE_LABELS` of `ui/view-modes.ts` has had no readers since (that table **was not deleted**, kept as a compile-time safeguard for "adding a fourth mode"; the reason is in its file header). ⚠️ Its history before deletion: the three names came from that table; **since 2026-09-30 that table has only this one column** (there used to be another column of short names for the status bar cell; after the lower bar was changed to look like Typora that cell was gone, the short names had **no readers at all**, and were deleted in the same batch) |
| Editor section · "Page margins" | Toggle `limit_page_margin` plus `Top margin`, `Bottom margin`, `Left margin` and `Right margin` number inputs (0–400px), shown only while the toggle is on. Applies to the WYSIWYG and source editor padding via `data-page-margin="on"` and `--editor-page-margin-*`; it does not affect print or PDF margins. |
| Editor section · "Default Indent" | ✅ **Wired on 2026-11-01**: `default_indent` (1–8, default 2) goes directly into Milkdown `indentConfig`, and pressing Tab in ordinary body text inserts the corresponding number of spaces. It no longer pretends to be the configuration for "automatic list / blockquote indentation"; the serialization width of lists themselves is still determined by the Markdown markers. `align_indent` has no independent semantics that can round-trip, and has been removed together with the control |
| Editor section · "Paragraph First-Line Indent" | **Added 2026-09-27** (`paragraph_indent` + `paragraph_indent_chars` of `settings/editor.rs`). It forms **its own group below** the "Default Indent" group, with two cells: a toggle + width `NumberInput`, and **the width cell is gray when it is off**. ⚠️⚠️ It is **not the same thing** as the "Default Indent" group above: that one governs "how many spaces to automatically insert into the file" (lists / blockquotes / indented blocks, written next to the `default_indent` line), while this one only governs **how many cells it looks** indented by and **writes not a single space into the file**—the landing point is `--para-indent` on `<html>` (`styles/applyTheme.ts` writes/removes) + a `.editor-mount .ProseMirror > p { text-indent: var(--para-indent, 0) }` in `styles/editor.css`. ⚠️ Only **top-level** `p` are indented: paragraphs inside blockquotes / list items / table cells / code blocks are not indented. ⚠️ The 1–8 range is **clamped in two places**. ⚠️ **It is absent from export and print**—those take the file itself, and indentation is a visual property; this boundary **awaits the user's decision**, see item 68 of `docs/07` and `docs/03` §5.6c |

| Editor section · Symbol pairing | **Removed 2026-10-30**: the "Smart Symbol Completion" setting is no longer shown, and the `smart_symbols` field along with all auto-completion/pairing plugins in the editor have been removed. `match_brackets`, `match_markdown`, and `smart_symbols` in the old `settings.toml` are ignored as unknown keys and do not affect settings loading. |
| Editor section · Auto pairing | **Optional feature, off by default**: the toggle in the "Auto Pairing" settings group controls half-width/common full-width brackets, straight quotes and smart curly quotes, and Markdown delimiters such as `*` `_` `$` `~`. When enabled, it covers closing-delimiter completion, closing delimiters inserted only across plugins, backspace on empty pairs, selection wrapping, and Tab/Shift+Tab spanning; it does not intervene in code, links, URLs, or IME composition. Backticks are always entered literally as a single character and are not automatically completed into inline code. When disabled, each keypress writes strictly only the character the user pressed. The field is `editor.auto_pair`. |
| Editor section · HTML tag completion | **On by default** through `editor.html_tag_autocomplete`. Typing `>` after an opening tag inserts its closing tag. Void elements remain unclosed, existing closing tags suppress duplicates, non-empty selections are ignored, and source/HTML block editors add an indented body for block containers. WYSIWYG paragraphs keep the fragment on one source line because a ProseMirror paragraph has no embedded newline. |
| Appearance · Settings window presentation | **Three options, embedded by default**: `full` fills the area below the menu, `embedded` keeps a centered card, and `external` opens native Preferences. Linux and macOS reuse a hidden in-process WebView; Windows always launches a dedicated `--settings-window` process using the console-free process launcher. The child uses a separate WebView2 data directory, bypasses single-instance, restores its taskbar entry, shows/focuses after navigation, and native close exits only that process. |
| Export · Custom exporters | Both the nine presets and newly added items can modify `base_args`; `--from`, `--to`, and the output path are still provided by Nota. The template selector uses a self-drawn menu. The equivalent customization for importers should be implemented as a separate import direction and must not directly reuse the exporter array |
| Source mode layout and fonts | **Fills the editing area**: `.editor-pane-source` uses a vertical flex column; CodeMirror owns vertical scrolling. Long-line overflow follows `editor.source_overflow`: wrap uses CodeMirror line wrapping, horizontal uses the sideways scroller. Source mode uses the full available width instead of the WYSIWYG paper column. Its line-number gutter sits inside a 32px left margin immediately before the text and follows the line-height map so the first number aligns with the first visual row of wrapped content; no extra gutter top padding is added. `.cm-content.cm-lineWrapping` uses `flex: 1 1 auto`, `width: auto`, `max-width: none`, and `min-width: 0`. The nonzero width is required on WebView2; zero-width flex sizing collapsed the editor to one narrow character column on Windows. CodeMirror's active-line class remains available to focus-mode dimming, but its background is transparent so an empty final line cannot paint a strip below the document. `editor/trailing-line.ts` keeps one terminal newline as the clickable final row only while content exists; deleting back to blank collapses it to one row without adding cleanup to undo history. The shared line-number setting controls both embedded code editors and source mode; source gutters use `--source-line-number`. |
| Editor section · Keyboard experience optimization | **Optional feature, on by default**: toggle field `editor.keyboard_experience`. When enabled, `[` and `](地址)` are shown when the cursor is inside a link or at its left/right endpoint, and a Markdown source box is shown for images under NodeSelection or an adjacent empty cursor; a normal click on a link stays in the editor and does not open the link settings box. Ctrl/Cmd+click opens a Markdown link in the system browser. Raw HTML links use the same rule: a normal click enters the HTML block's source editor, and Ctrl/Cmd+click opens the address. Read-only preview and export do not attach this interaction. |

📌 **2026-11-01 (BUG-81)**: The math formula settings themselves add no new controls; the fix happened in the editor parsing layer.
Documents like `**a$x$b**`, where "a formula is embedded in an emphasis container", must be displayed and saved as-is; links, inline code,
and images likewise must not be rewritten by inline-marker normalization; browser E2E already covers formulas/links/code inside bold and
formulas inside links.

⚠️ **The two light/dark thumbnails use real tokens, not painted-on colors**: each carries its own
`data-ui-style` / `data-ui-mode`, and those two sections in `theme.css` are **bare attribute selectors**,
so the thumbnails pick up the real variables of that cell (even the style's identifying color is correct).
⚠️ **But the "theme color" axis itself cannot be picked up**: that section of `[data-ui-mode]` **redeclares
`--accent`**, and redeclaration cuts off inheritance, so the custom accent color does not reach down. The fix is to **write the inline variables
again on the thumbnail** (`ModeSwatch` accepts the `accent` prop precisely for this)—
⚠️ The symptom of missing this line is "the thumbnail always shows the style's built-in color, different from the actual interface",
**with no error** (`AppearancePane.tsx`). The criterion comes from
`ui/useUiMode.ts` (light/dark, **subscribed to system preference**) + `resolveStyle()` of `applyTheme.ts`
(style)—**the same set as the real appearance**. ⚠️ Before 2026-09-25 this page wrote its own `matchMedia`
subscription (`useResolvedAppearance`), while `useDocTheme` wrote another one for the same thing;
now both sides go through `useUiMode`. That change also deleted `resolveAppearance()`—it computed both axes together
and returned them, for use by this page; after switching to `useUiMode` it **has no readers**.
⚠️ So "hardcoding two color values into the thumbnail" is wrong: it is the one place that would not follow the style,
and that is exactly what the user uses to make the judgment.

⚠️ **Search is in-place filtering, not navigation**: when the query is non-empty, all ten pages are rendered **stacked**, and each row compares its own label
and description; non-matches return `null` and do not enter the DOM; when no row in a group remains,
`.stg-group:not(:has(.stg-row))` collapses the whole group. ⚠️ In search state, the left column **highlights no section**.

⚠️⚠️ **That `:has()` also takes effect in non-search state, becoming a silent well** (hit in practice on 2026-09-25):
In `settings.css`, next to it, it originally said "never matches in non-search state—every group has at least one row",
**that sentence was wrong**. The "another set is used in dark mode" group in `DocThemePane` at the time had **only one `<Note>`**,
so the whole group **was silently not drawn**—nothing on the interface, **not a single word in the console**,
and on the React side the component still rendered (tried with a temporary `<pre>`: sibling nodes present, group absent).
📌 Disposition: attach a real `SettingRow` row to that group (the "used in light mode" mentioned above),
and change that comment to **the truthful statement**—"every group has at least one row" is **a precondition, not a guarantee**.
⚠️ **Transferable**: a collapse like `display: none` **has no feedback channel**—unlike an error, unlike a crash,
even "something is missing" can only be discovered if you already know something should be there. **When writing a hiding rule for a container,
either restrict it to the real condition (here it should have been `.settings-shell[data-searching] &`),
or name it in the documentation: "newly added groups that only hold descriptions will replay this scene".**
⚠️ There are **three kinds** of text per row that can be "compared", see `primitives.tsx::SettingRow`:
`label` + `description` (both drawn) + `searchText` (**participates in filtering only, not drawn**).
The last kind is for text that would become noise if attached to every row but that users really do search for—
the **menu name** (the group title already says "File") and the **raw accel** in the shortcuts section are both in this kind.
⚠️ What is searched is the **raw form** like `Ctrl+S`, not the string on screen: macOS displays it as `⌘S`,
and if users actually copy from the screen, they would fail to find it.

⚠️ The "×" to the right of the search box **is drawn by Nota itself**, replacing the one built into `<input type="search">`:
**in WebKitGTK, clicking that one does not dispatch `input`**, so React's `value`
does not move at all, and the next render writes the text back (observed: the blue focus ring disappears, the text remains). So in CSS
`::-webkit-search-cancel-button { display: none }`, and `SearchField` attaches its own
`onClick={() => onChange("")}`. ⚠️ This is also a kind of "**looks usable**" fake—
the button can be drawn, can be clicked, but just does not take effect.

⚠️ **`htmlFor` only for labelable controls** (`LABELABLE_TAGS` of `ui/settings/primitives.tsx`):
pointing at `<button>` is a double error—`htmlFor` dangles, and clicking the label text **actually triggers that action**.

⚠️ The theme column **does not rescan the directory**: `api.theme.list()` pulls once at startup and then stays fixed.
Dropping a new `.css` into the theme directory **requires a restart to appear in the menu** (item 41 of `docs/07`).

### 3.6 Referenced interface screenshots (2026-09-24)

The user sent several **interface screenshots of another editor** (several pages of preferences, the main window, the right-click mini toolbar, the File menu),
with the exact words "**You can refer to its interface design.**" Below are **the conclusions drawn from looking at these images**,
split into "followed" and "saw clearly but **deliberately did not follow**"—⚠️ the latter is the truly useful part of this section,
because "why we didn't do it" will be forgotten after a while.

**Followed**:

| Seen | What Nota did |
|---|---|
| In the small toolbar, "link / image / list / code" are **graphics**, not text | The 9 items in the toolbar are replaced with icons (the table in §2.9) |
| The X that collapses the panel is an **icon**, not the character `×` | The × in all five places — sidebar / plugin bar / tab page / hint bar / find bar — is replaced with `nota-close-symbolic` |
| The section names in the left column of the settings window **have a small icon in front of them** | **Nota already had this** (originally hand-written in `ui/settings/primitives.tsx`; merged into the same set used by the app on 2026-09-24, see §2.9) — it was not added by copying these screenshots; it was only noticed that both sides had it when looking at the screenshots |

**Seen but not followed**:

| What was seen | Why it was not followed |
|---|---|
| Bold/italic use the **letters** `B` `I` themselves, not icons | Nota replaced them with icons. There are two reasons: ① among those 96 icons, `format-text-bold/italic` already existed; ② letters require choosing a **font** to draw them, and that `.format-glyph-italic` in `bars.css` is exactly how it got pulled onto a serif font (the ⛔ paragraph in §3.2b) — the letter-based approach **has already caused a problem once** in Nota |
| The **floating mini toolbar** that pops up on right-click | **Not done**. It is a second toolbar that "appears only when text is selected", which amounts to writing the toolbar's state machine again (positioning, flipping, collapsing on blur, interfering with scroll position). The current toolbar is always present in the top bar, so this requirement already has a place. ⚠️ If it is really to be done, the location is `ui/FormatBar.tsx`, but **read this paragraph first** |
| There are two very small toggles in the lower-left corner of the status bar (source mode and the like) | ⚠️ **This item was recorded as "not done" at the time, but the decision was reversed and it was done on 2026-09-30** (the user specifically requested it with three Typora screenshots, see §2.5). The reason for not doing it at the time was "the status bar should only hold read-only information" — that guideline **became void as of 2026-09-30**: the lower bar is now **two toggles on the left + one number on the right**. ⚠️ But that half-sentence judgment at the time is still worth keeping: **once toggles start, they cannot be stopped** — so there is only one number left, and the details were moved into hover, precisely to keep the lower bar from turning into a row of toggles plus a row of numbers |
| Several groups in preferences such as "syntax extensions / code blocks / spaces and line breaks" | Listed item by item in `docs/10` §11.2, **not done** (the row in §3.5 also points to the same place) |

⚠️ **Two lines that must not be crossed** (also mentioned in the preceding sections):

1. **Interface copy must not contain statements like "same as some editor"**. What is referenced is the **approach**,
and what is written into the interface is Nota's own wording.
2. **Screenshots are for reference only; do not copy their graphic assets, and do not bundle their themes**
(set by the user on 2026-09-23: "do not bundle themes from external editors, it would infringe copyright"). The icons come from Folio (`THIRD-PARTY.md` §5),
and are unrelated to these screenshots.

### 3.2a Continuous input feedback in the editing area (2026-10-23)

This batch adds no controls; what changed is the behavior after controls land in the editing area:

- After selecting text, pressing `*` / `_` / `~` / `^` / backtick wraps the selection in a pair of markers and keeps the selection
selected; pressing again stacks them into a double pair, and `=` directly forms double equals the first time. Cross-paragraph and code regions are not taken over.
- Smart quotes will supply the other side at the start of a line or at the left boundary; if the cursor is before the automatically supplied closing quote and the key is pressed again, it only
moves past it; typing a quote after selecting text wraps the selection. A single quote after a letter is still treated as an apostrophe.
- A bare `Enter` in a table changes from "exit the table" to moving to the next cell, adding a row at the last cell; `Mod+Enter`
still exits the table, and `Shift+Enter` is still a soft line break.
- Heading font weight is no longer imposed by the editor: heading tokens in source mode are only responsible for color; in WYSIWYG,
`h1…h6` falls back to inheritance, and the document theme's heading rules then determine the font weight, while browser synthetic bold is disabled.
- Table column-width dragging has been removed entirely; ordinary tables still use equal-width automatic layout.
- When a menu submenu appears, it first tries the right side; if there is not enough room on the right and there is space on the left, it expands to the left, and the animation origin flips to the top-right corner accordingly.
- After the cursor enters a table, a structural shortcut bar the same width as the table is shown above it: adjust row/column count, align the current column left / center / right, with the delete button at the far right;
the right-click menu inside the table gains a "Table" submenu that centralizes insert, move, delete, copy, and formatting commands.
- Software update download shows a percentage, downloaded / total size, and switches to the installation stage when complete.
- Auto-pairing uses conservative context: `_` inside words and link regions are not completed; `^` and `=` participate only when the corresponding
superscript / highlight feature is enabled.

All three places reuse the existing settings of the editor menu; no new buttons or theme-specific branches were added. Static criteria have passed,
and the per-key feedback in a real window is still listed in the unified window-opening acceptance.


---

## 4. Shortcut key table

**This table is computed, not hand-written** (redone on 2026-09-23). The true source is the
`accel` field of each menu item in `ui/commands.ts`; `ui/accel.ts` traverses it into an
index of `键位签名 → 命令 id`:

⚠️ **As of 2026-09-27, the phrase "single source of truth" needs a qualification**: the few entries the user changed
on the "Shortcuts" page are stored in `[keys.overrides]` of `settings.toml` (**a delta**, containing only what was changed),
**effective keybindings = the table in `commands.ts` overlaid with this delta** — the overlay happens only in `App.tsx`
(the `useMemo` of that `菜单`), **do not overlay again elsewhere** (the symptom of overlaying once in each of two places is
"the settings page shows the new keybinding, but pressing it still runs the old one"). So `MENUS` in the diagram below
**after keybindings have been changed** refers to "the menu table after overlay":

```text
commands.ts 的 MENUS ＋ settings.keys.overrides（只放动过的）
  └─ 叠加（App.tsx 的 `菜单`）
       └─ buildAccelIndex(菜单)          ui/accel.ts，useMemo 里跑一次
       └─ Map<"ctrl+shift+s", "file.saveAs">
            └─ App.tsx 的 keydown：查表 → 命中就 preventDefault → 调 menuHandlers[id]
```

The entire decision chain of `keydown` (order is priority):

1. `e.isComposing || e.keyCode === 229` → pass through (**during IME composition, not a single key is captured**)
2. Use `eventAccel(e)` to compute a signature and look it up in the index; if not found → pass through (**do not preventDefault**)
3. `isOutsideEditor(e.target)` → pass through. Form controls are checked before `.editor-pane`, so `Ctrl+N`, `Ctrl+Z` and other app commands do not run from search boxes, translation fields, settings inputs or other text controls even when those controls are overlaid inside the editor area. Ordinary contenteditable controls pass through too; ProseMirror and CodeMirror retain their own editor paths
4. `disabledCommands.has(id)` → pass through (**shortcuts for grayed-out items are also disabled**, see below)
5. If there is a handler, `preventDefault()` and then call it

⚠️ **Step 2, "if not found, pass through", is a deliberately left opening**: `Ctrl+X` / `Ctrl+C` / `Ctrl+V`
(cut/copy/paste) **deliberately have no handler**, so they are not found and are passed through to the system clipboard.
**Changing this to "swallow anything with a modifier key" would break the system clipboard**.

⚠️ **But `Ctrl+B` / `Ctrl+I` / `Ctrl+Z` are "found"** (`fmt.bold` / `fmt.italic` /
`edit.undo` all have handlers), so they **no longer** pass through to the editor; they go through Nota's own
`runCommand`. ⚠️ Earlier this said "`Ctrl+B/I/Z` belongs to ProseMirror"; that was from when the menu bar did not yet have
handlers, and **it is no longer correct** — sentences of this kind, "correct back then, wrong now", are the hardest to spot,
because they still read smoothly.

⚠️ **They are all "toggles", and the two modes each implement them separately** (2026-09-30, BUG-57): the WYSIWYG side
works on the **document tree** (`toggleMark`), while the source/split side works on **characters** — `切换行内标记` of `source.ts`
asks `source-mark.ts` "does the selected text already carry this pair of delimiters",
and if so **removes** them rather than wrapping another layer (unrecognized nesting is left untouched). So **the same command in the two modes
looks from the interface like "press again to cancel"**; that consistency is pieced together from the respective criteria of the two places, not shared
from a single implementation.

⚠️ **Step 4 means "gray = the shortcut is gone too"**. It looks like a defect, but this is the only coherent guideline:
if a menu item is grayed out (for example "Save" when there is no active document) but its shortcut still works, the user will
think the graying is a rendering mistake. **Before changing this, the definition of gray must first be made clear**.

### 4.1 What can actually be pressed now

There is only one criterion: **`accel` has a value, and `menuHandlers` contains this id**.
The numbers below are **computed** (verified on 2026-09-23), not copied by hand:

```sh
# 带 accel 的条目 ∩ 命令表里有处理函数的 id —— 「能用」那一半
node -e 'const fs=require("fs");const re=/id:\s*"([^"]+)"((?:(?!id:)[\s\S])*?)accel:\s*"([^"]+)"/g;const c=fs.readFileSync("src/ui/commands.ts","utf8");const a=fs.readFileSync("src/ui/useCommandTable.ts","utf8");const hs=new Set([...a.matchAll(/^\s*"((?:file|edit|para|fmt|view|help)\.[A-Za-z0-9]+)":/gm)].map(x=>x[1]));let m,o=[],b=[];while((m=re.exec(c)))(hs.has(m[1])?o:b).push(m[1]+"="+m[3]);console.log("能用 "+o.length+": "+o.join(" | "));console.log("按不动 "+b.length+": "+b.join(" | "))'
```

⚠️ **The file name in the script was changed once on 2026-09-27**: the handler table was moved on 2026-09-26 from `src/App.tsx`
to `src/ui/useCommandTable.ts`, but the script did not follow, so **the entire table was computed as "cannot be pressed"** (on the `App.tsx`
side there was only one call site of `const menuHandlers = useCommandTable({…})`, and not a single `"xxx":` key).
**The criterion is "whether there is a handler", not "which file it is in"** — so this path must follow the table.

⚠️ **If the number above grows, it means someone added an implementation** — keep this together with the fact that the numbers in this document are "computed"
Understanding: **The result is the result; the spec is "whether there is a handler"**.

| Shortcut | Command id | Action |
|---|---|---|
| `F11` | `view.fullscreen` | Toggle fullscreen |
| `Ctrl+N` | `file.new` | New document |
| `Ctrl+O` | `file.open` | Open (prefer the system file picker) |
| `Ctrl+S` | `file.save` | Save; if there is no path, show "Save As" |
| `Ctrl+Shift+S` | `file.saveAs` | **Force** showing "Save As" |
| `Ctrl+W` | `file.close` | Close (goes through unsaved-changes confirmation) |
| `Ctrl+,` | `file.preferences` | Open preferences |
| `Ctrl+Shift+P` | `file.commandPalette` | Open the unified command palette. Commands come from the full menu tree; disabled items are kept as grayed-out items; search matches titles, menu paths, command ids, and shortcuts. ⚠️ `file.quickOpen` can still be run from the palette, but does not occupy a global key. |
| `Ctrl+P` | `file.print` | **Print** (added 2026-09-24; **as of 2026-10-16 the default key is `Ctrl+P`**, the user explicitly said "the default print shortcut is Ctrl+P"). ⚠️ It is "export the styled HTML + hand it to the system default program"; the prompt explains both steps. ⚠️ **It was originally `Alt+Shift+P`**: `Ctrl+P` had long been taken by "Quick Open", and the print entry is **more general** (`Ctrl+P` is the general convention), so on 2026-10-16 print was given `Ctrl+P` (see the row below). ⚠️ On Windows this entry now brings up **the system's own print dialog** (`ShellExecuteW(…, "print", …)`); Linux/macOS still go through the default program, see the cell in `docs/09` §2.1 |
| Caret blinking | `editor.caret_blink_style = "step" / "fade" / "steady"` | All platforms use the shared Nota overlay. Step toggles visibility, fade animates opacity with the macOS breathing rhythm, and steady keeps the caret visible while stopping the blink timer. The three long choices use the stacked settings-row layout so their description keeps a readable column. Position-only refreshes preserve an in-progress fade; only a newly visible or moved caret restarts the blink phase. |
| Focus transition | WYSIWYG paragraph focus switches immediately | Paragraph opacity changes take effect immediately (`transition: none`) for 0.21.1-unstable because the previous cross-fade flickered to full opacity while switching paragraphs. Source and embedded code lines retain their shared transition. A monotonic paragraph fade is tracked as the follow-up `FOCUS-FADE` |
| Native node copy | Ctrl+C over a selected opaque node | Node selections serialize the selected node to Markdown before clipboard writing. This covers formulas, diagrams, HTML blocks, rules and other boxes with no plain text selection. |
| macOS native chrome | Native titlebar follows the active window type | The main editor titlebar uses `--doc-bg`; embedded Settings, standalone Settings and About use `--bg`. Colors are converted to RGB and applied to the NSWindow background with the matching light/dark window theme. |
| `Ctrl+Z` / `Ctrl+Y` | `edit.undo` / `edit.redo` | Undo / Redo. ⚠️ The two modes each use their own history (last item of §4.2) |
| `Ctrl+Shift+C` | `edit.copyAsMarkdown` | Copy as Markdown. ⚠️ The shortcut is in a **submenu**: the submenu that flies out from the `edit.copy` item |
| `Ctrl+Shift+V` | `edit.pastePlain` | **Paste as plain text** (added 2026-10-07). ⚠️ It takes **the same path** as `edit.paste` (this app's paste only ever inserts plain text anyway; Milkdown has no `clipboardParser`); this entry is kept because that key is muscle memory. ⚠️ On WebKitGTK, `navigator.clipboard.readText()` is blocked by permissions → show "Please press Ctrl+V" (**this is the environment, not a missing implementation of this entry**) |
| `Ctrl+L` / `Ctrl+D` / `Ctrl+E` / `Ctrl+Shift+D` | `edit.selectLine` / `edit.selectWord` / `edit.selectSentence` / `edit.deleteWord` | **Select current line / Select current word / Select current sentence / Delete current word** (added 2026-10-07, following Typora's habits; the menu is in the "Edit → Select ▸" submenu). ⚠️ "Line" is **not the same thing** in the two modes: source mode uses CodeMirror's own `selectLine` (**including the trailing newline**), while WYSIWYG is **one paragraph** (excluding it). ⚠️ When the cursor is right at the **end of a word/sentence**, it selects the one **just passed** (the position most often hit). ⚠️ **Inside code blocks these four take a different path**: `Ctrl+L` / `Ctrl+D` / `Ctrl+Shift+D` are handled **by the CodeMirror inside the block itself** (`code-block-cm.ts`, sharing the same criterion as `select.ts`), and `Ctrl+E` (select sentence) **is done by neither side** (there is no concept of a "sentence" in code); ⚠️ **clicking those four in the menu does nothing inside code blocks** (the menu takes the PM path, and that cell is not its owner), recorded in `docs/07` |
| `Ctrl+F` | `edit.find` | **Find only** (added 2026-10-06, item 95). ⚠️ **Before this, the key was not bound at all**—that day the user explicitly said "remember to do ctrl f search. It needs to support regular expressions", and **the engine and toggles were already in place** (`editor/find.ts`'s `FindOptions.regex` + the `.*` on the find bar); all that was missing was this key |
| `Ctrl+H` | `edit.findReplace` | **Find and Replace** (added 2026-09-24). ⚠️ **As of 2026-10-06 the two keys share one bar, and the only difference is "whether to draw the replace row"**: `Ctrl+F` does not draw it (`useFindBar`'s `替换行`), `Ctrl+H` does |⚠️ It only **opens** the bar, it does not toggle "open/closed"—when focus is inside the bar this key **cannot receive** the event (the criterion in `isOutsideEditor`); in that case use Esc to close | ⚠️ **2026-10-06 (items 95/105)**: ① `Ctrl+F` is **newly bound** (`edit.find`, opens only the Find row), `Ctrl+H` includes the replace row (`useFindBar`'s `替换行` + `FindBar`'s `显示替换`); ② when regex is on, **"Whole word" is grayed out and its value does not participate** (`\b` does the same thing); ③ the find bar's appearance was adjusted per the user's "not pretty" comment: **the toggles got a resting state** (previously plain text, so you could not tell they were clickable or which one was on), **the focus ring changed from pure accent color to a lighter version** (using `box-shadow` instead of border—a thicker border would shift the row of toggles next to it), and the spacing between the two rows went from 3 to 6px. 📌 **Card-ification was also done that day**: `.find-bar` is now a card with `width: fit-content` + right-aligned + rounded corners/stroke/`--shadow`, no longer spanning the full row. ⚠️ **The narrow-window tier has not been measured yet**.
| `Ctrl+Shift+L` | `view.toggleSidebar` | Show/hide sidebar (checkable item) |
| `Ctrl+Shift+1` | `view.outline` | Open the sidebar and switch to **Outline** (checkable item) |
| `Ctrl+Shift+3` | `view.fileTree` | Open the sidebar and switch to **File Tree** (checkable item) |
| `Alt+1` / `Ctrl+/` | `view.modeWysiwyg` / `view.modeSource` | **Two editing modes** (checkable items, choose one of two). ⚠️ The key families are deliberately not unified, see the comment in `commands.ts`: `Ctrl+/` follows the common key for "source mode" (changing it would break the muscle memory of people familiar with it), while `Alt+1` was arranged by Nota itself. <br>⚠️ **`Ctrl+/` once collided with CodeMirror's `toggleComment`** (fixed 2026-09-25, BUG-26): pressing it in source mode **wraps the cursor's line in a pair of `<!-- -->`** (CodeMirror's default keymap has a `Mod-/` entry, so both run). The same family also includes `Ctrl+I` / `Ctrl+Shift+K` / `Ctrl+Z` / `Ctrl+Y`, four in total, now removed by `editor/source.ts`'s `撞车键位`—**when adding more accels to this table, go back and check against it**, see `docs/02` §`src/editor/source.ts` |
| `Ctrl+1`…`Ctrl+6` | `para.h1`…`para.h6` | Headings 1 through 6 |
| `Ctrl+0` | `para.text` | Body paragraph |
| `Ctrl+Shift+M` | `para.mathBlock` | **Math block** (actually pressable since 2026-09-26, `docs/07` item 52). ⚠️ It inserts an **empty** `$$` block and selects the whole block (the source box opens immediately)—`@milkdown/plugin-math` **has no insert command**; this one is self-written in `editor/insert.ts` |
| `Ctrl+Shift+K` / `Ctrl+Shift+Q` / `Ctrl+Shift+[` / `Ctrl+Shift+]` | `para.codeBlock` / `para.quote` / `para.ol` / `para.ul` | Code block / Blockquote / Ordered list / Unordered list |
| `Ctrl+Shift+X` | `para.task` | Task list (since 2026-09-24 `para.task` also has a handler) |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+\`` / `Alt+Shift+5` | `fmt.bold` / `fmt.italic` / `fmt.code` / `fmt.strike` | Bold / Italic / Inline code / Strikethrough |
| `Ctrl+U` | `fmt.underline` | Underline (`<u>`, see the family in §4.13). ⚠️ **This row was added 2026-10-04**: this entry **had been listed in the menu for a long time**, but previously **did not work** in source mode—it was hijacked by CodeMirror's `undoSelection` (`Mod-u`) for a full four months (BUG-58; root cause and measurement method in `docs/07` BUG-58 and `docs/06` §5.47 ②). ⚠️ The WYSIWYG side **was always fine** (there is no CodeMirror there) |
| `Ctrl+K` | `fmt.link` | Insert hyperlink—**shows a two-field dialog** ("Link display name" + "Link target", see §2.6i). ⚠️ When the cursor is already on a link, the dialog is pre-filled with **that link's current values** and has an extra "Remove link" button (**no longer** the "click again = remove" toggle semantics; changed 2026-10-07, see `docs/07` items 96 + 102) |
| `Ctrl+\` | `fmt.clear` | Clear inline styles. ⚠️ Only enabled when **there is a selection** (the criterion in `光标条件`) |
| `F8` / `F9` | `view.focusMode` / `view.typewriter` | **Focus mode / Typewriter mode** (checkable items, added 2026-09-24), see `docs/05` §4.4 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+Shift+0` | `view.zoomIn` / `view.zoomOut` / `view.zoomReset` | **Zoom in / Zoom out / Actual size** (added 2026-09-27, `docs/07` item 75). ⚠️ It takes **the same path as the scroll wheel** (`ui/useZoom.ts`'s `应用缩放`), but **does not consult** `ctrl_wheel_zoom` / `ctrl_wheel_target`—those two cells govern the wheel. ⚠️ Reset is **not** `Ctrl+0`: `Ctrl+0` means "body text" in this repo (the row above), and the test bench `#accel` caught the collision, so the reset key was changed |
| `Alt+↑` / `Alt+↓` | `edit.moveLineUp` / `edit.moveLineDown` | **Move line up / Move line down** (wired up 2026-10-07; previously on the "does not work" list in §4.2, the debt recorded in `docs/07`). ⚠️ It moves **the block the cursor is in**: inside a list item it moves that list item, elsewhere it moves the top-level block; ⚠️ **not done inside tables** (no row/column moving was implemented, and "move the whole table up" would be the worst), ⚠️ **at the edge it simply does not move** (no wrap-around). ⚠️⚠️ In WYSIWYG these two keys **must be handled ourselves**—`baseKeymap` binds them to `joinUp`/`joinDown` (joining two adjacent paragraphs) and `preventDefault`; without handling them the user sees "two paragraphs merged into one" (`editor/move-block.ts`, measured in `docs/06` §5.55). ⚠️ Source mode uses CodeMirror's own `moveLineUp/Down` |
| `Alt+M` | `view.menuBar` | **Hide / show menu bar** (added 2026-09-28, `docs/07` item 78). ⚠️ **This entry cannot be without a key**: once the menu bar is hidden, it is itself the only place in the UI that says "the menu bar can be brought back" (once it is hidden, that sentence is gone too). ⚠️ `Alt+M` is **a free slot** (`Alt+1` is an editing mode, `Alt+↑/↓` is move line, there is no other `Alt+字母`). ⚠️ The moment it is hidden, a prompt appears, and the two paths written in the text are **this key** and "Settings → Appearance → Show menu bar" |

**59 entries in total** (computed, **re-run 2026-10-07**; **52 on 2026-10-04**;
**the 7 on 2026-10-07** = `edit.pastePlain` + the four "Select" entries + `edit.moveLineUp/Down`
—the last two were **moved over from the "does not work" list below**; corresponding to **3** non-working entries).
⚠️ **50 → 51 was later on 2026-09-28**: added `view.menuBar` (`Alt+M`, hide/show menu bar,
user-specified, see the table below and §3 Appearance page). ⚠️ It is **the only command in this table where "if it does not work there is no other way
back"** (it is itself on the thing being hidden), which is why it was given a key; the other half of the same matter
(the prompt shown when hiding) is in the file header of `ui/useChromeVisibility.ts`.
⚠️ **51 → 50 was earlier on 2026-09-28**: `view.docList` (`Ctrl+Shift+2`) was removed from the menu
together with the sidebar page (user-specified, see §2.2)—**not** because it stopped working, but because it no longer exists.
⚠️ **On 2026-09-27 it went from 42 / 8 to 51 / 5**: the 9 extra entries were wired up in several batches that day (the `fmt.superscript` family, footnotes, zoom…), and the 3 fewer non-working entries were `fmt.underline` / `view.docList` / `view.devtools`—**they had handlers long ago**; they had been counted as "non-working" because that script was still reading `src/App.tsx` (see the ⚠️ above). ⚠️ **These two numbers must be re-run with the script above, do not copy them by hand.**⚠️ In this table **the 16 paragraph and formatting entries only lit up on 2026-09-23**—
their handlers had been written back in the menu-bar batch (`run("bold")` and the like), but §4.1 at the time only listed
12 entries, leaving this batch out. **The reason for the omission was that it was copied by hand at the time, not computed**—so now the
algorithm is written above.

⚠️ **The implementations of these commands are not the same in the two editing modes**: WYSIWYG goes through ProseMirror's
`callCommand`, source mode goes through `source.ts::applyCommand`'s **text operations**.
`Ctrl+Z` is especially obvious: **the undo stacks on the two sides are not connected**, so switching modes is equivalent to clearing history (`docs/05` §3.1).

### 4.2 Items grayed out by state

**As of 2026-10-25 there are no permanently grayed-out items.** The entries that previously lacked implementations have been wired up:

| Entry | Behavior |
|---|---|
| `file.newWindow` | New blank window in a new process |
| `file.quickOpen` | If a workspace is open, open sidebar file search; otherwise open the file picker |
| `file.saveAll` | Save all dirty documents in sequence; stop on cancel or failure |
| `file.revealInFolder` | Reveal the current file in the system file manager |
| `file.showInSidebar` | If necessary, open the file's directory and switch to the file sidebar |
| `file.delete` | After confirmation, delete the file on disk, close the tab, and clear the recent record |
| `file.exportImage` | Generate a vertical PNG of the current document via the same rendering path as HTML export |
| `edit.copyImage` | Copy the single image at the cursor or in the selection |
| `fmt.comment` | Wrap the selection in an HTML comment; run again to remove it |
| `view.search` | Open sidebar file search |
| `view.readOnly` | Rebuild the body as a read-only instance: selectable and copyable, but not editable |

`file.recent` is grayed out only when there are **no recent files**; once records exist it becomes a real submenu, not a permanent placeholder.
Removed: the export formats are already fully enumerated as fixed items, so this placeholder with undefined behavior is no longer displayed.

### 4.3 Focus and Boundaries

⚠️ `isOutsideEditor` checks for `input` / `textarea` / `select` /
`[contenteditable='true']`, **and is not inside `.editor-pane`**. The editor's own
ProseMirror DOM is also `contenteditable`, so that "not inside the editing area" exception
cannot be omitted—without it, not a single shortcut would work inside the editor.

⚠️ The listener is attached to `window` and **installed only once** (the `accelIndex` produced by `useMemo`
is stable), but changes to `menuHandlers` / `disabledCommands` cause the effect to reinstall—
the new closure needs to see the new `docs`. This is functionally correct, but it must not be treated as "runs only once over the entire lifecycle."

### 4.4 Pitfalls of Key Notation

⚠️⚠️ **It checks `e.code`, not `e.key`** (`CODE_TO_KEY` of `ui/accel.ts`).
When you hold Shift and press the number row, `e.key` receives the **shifted character** (Shift+1 is `"!"`),
so `Ctrl+Shift+1` can **never be found** on `e.key`. This was once two dead-code shortcuts
that did nothing when pressed, and it was completely invisible from statically reading the code.

⚠️ **The number row in `CODE_TO_KEY` was once missing, and it was silent**: after
`Digit1`…`Digit9` were missing, the code fell back to `e.key`, and **without Shift, `e.key` happens to
be exactly `"1"`**—`Ctrl+1` still worked, the hole was covered up, and only `Ctrl+Shift+1` would expose it.
After the fix, it is watched by the test bench's `#accel` scenario (30 keybindings + 9 display items).

⚠️ **Arrow keys only recognize `UP`/`DOWN`, and never recognize the two glyphs `↑`/`↓`**—muda's
`parse_code` accepts Code names like `ARROWUP`, but uniquely does not accept glyphs for arrows.
`Alt+↑` (move the line up) is written as `Alt+↑`; the conversion step is in `src-tauri/src/native_menu.rs`.

⚠️ **On macOS, `Ctrl` must be written as `CmdOrCtrl`**. muda's `CTRL` on macOS is
**the real Control key**, whereas users press ⌘—so `native_menu.rs` translates `Ctrl+`
uniformly to `CmdOrCtrl+`. The frontend display must change accordingly (`formatAccel` outputs `⇧⌘S`),
**otherwise what the menu displays will not match what is actually pressed**.

⚠️ **Plugins can also declare `accelerator`, and on collision, first come first served** (2026-09-24).
`buildAccelIndex` iterates over the **assembled menu table**, and the plugin section is assembled **after all built-in sections**
(`docs/13` §8.3), so **built-in keybindings always win**; on collision it logs `console.warn` once,
without erroring or crashing. ⚠️ **Moving the plugin section earlier would cause problems**—it would let some plugin's `Ctrl+S`
steal the save shortcut, and only when that plugin is installed.
⚠️ Plugin-declared keybindings **do not appear on the "Shortcuts" page** (`ShortcutsPane` reads the `App.tsx`
**menu table**, whereas the plugin entries are **synthesized separately** and fed only to the menu bar and dispatch; ⚠️ after 2026-09-27
that page **no longer reads the constant `MENUS`**, but rather the `menus` with user overrides layered on—so the reason "why that page
does not list plugin keybindings" **is now only "plugin entries are not in that table"**; do not explain it with "it reads a constant" anymore).
For the rationale, see the `ui/commands.ts` section of `docs/02`.


---

## 5. Where State Lives (check this table before changing the UI)

`App.tsx` is the **sole** state orchestration point; all `useState` in the UI live in this one component
(the `tab` in `Sidebar` that says "which page is current" **is controlled**—it lives here, see below).

⚠️ **Since 2026-09-24 there are six exceptions, none of which are in `App.tsx`**: the "who is waiting for an answer" of the two custom dialogs
(`ui/useDialogs.ts`, §2.6b), the menu's three criteria (`ui/useMenus.ts`),
**export and print** (`ui/useExport.ts`), **document theme apply/switch/open directory** (`ui/useDocTheme.ts`),
**the plugin's three lists + running a plugin command** (`ui/usePlugins.ts`),
plus a stateless `ui/useEditorCommands.ts` ("send a menu command into the editor").
They were moved out because `App.tsx` was hitting the 1000-line limit (`AGENTS.md` §0.4),
and they **have nothing to do with the shell skeleton**—one only handles "ask a question and wait for an answer," one only handles "grayed out or not, checked or not,"
one only handles "generate an HTML file and write it to disk," one only handles "fetch the theme CSS, scope it, inject it,"
one only handles "where the plugin's three things come from, and how menu items become clickable things."

⚠️📌 **`usePlugins.ts` differs from the previous blocks: it moved state, not just actions.**
The two `useState` `plugins` / `panels` were moved over together with the plugin menu items,
so the table below **dropped from 20 to 18** (recounted on 2026-09-24). **Run `grep` once before changing this table.**

⚠️ **Two more blocks added on 2026-09-26**: **forced focus** (`ui/useForceFocus.ts`—`state` a single `useState`,
**shared between the main window and the alert window**, because it subscribes to the host's `FocusState`: four commands `start` / `stop` /
`ack` + one state) and **alert sound** (`ui/useFocusAlarmSound.ts`, subscribing to the **event** `nota:focus-beep`).
⚠️ These two blocks have a special property: **they hold a mirror of backend state**; the source of truth is in the host's timer thread
(`focus/mod.rs`)—so the frontend **makes no judgments at all**. If it judged again (e.g., "I'll also pop up my own dialog when the balance is below zero"),
the two sides would become inconsistent, and users would have no way to troubleshoot that kind of failure.
⚠️ For this same reason, **it does not go into `settings`**: the balance, phase, and how long this round has been sitting are all **session state**,
changing every second and starting over on restart (the `[focus]` table contains only those six knobs, see `docs/03` §5.6).
⚠️ That UI element is in the **status bar** (§2.11), **not on the settings page**—displaying a number that ticks every second on the settings page would cause the whole page to repaint.

**18 `useState`** (counted by `grep`, recounted on 2026-09-24):

| State | Type | Who changes it |
|---|---|---|
| `docs` | `Document[]` | `refreshDocs()` (`api.doc.list()`): startup, new, open, save, close, **and after editor debounce sync** |
| `activeId` | `DocId \| null` | new/open/close, and clicking a tab (`setActiveId` is passed directly to `TabBar`). ⚠️ As soon as it changes, an effect fires to call `api.doc.setActive` (BUG-6) |
| `settings` | `Settings \| null` | Read once at startup + **`updateSettings()` modifies it**. ⚠️ It is no longer "read once and never touched again": call sites include the "Theme" menu (document theme), **every row of every page** in preferences (disk writes go through `SettingsDialog`'s `paneWriter`), and those instant toggles on the Appearance page. ⚠️ **It is a whole-object replacement** (`nota_settings_set` receives the complete object), so even changing one item requires passing the whole object back |
| `workspace` | `string \| null` | Read once at startup + open folder |
| `tree` | `TreeNode[]` | `refreshTree()`, changes with `workspace` |
| `plugins` / `panels` / plugin menu items (in `ui/usePlugins.ts`, **not here**) | — | 📌 **Moved away on 2026-09-24**. All three are pulled in the same `Promise.all` (`list()` / `panels()` / `menus()`)—they answer the same question ("what is installed right now"), and splitting them into three calls only creates more intermediate states. ⚠️ **All are pull-based, not event-based** (BUG-13), see §2.2b |
| `面板内容` (in `PluginDock.tsx`, **not here**) | `Record<string, 面板状态>` | One per panel, four states. ⚠️ Lives in `PluginDock`'s own home and **is not lifted up**: the content is "what was pulled back from the plugin at this moment", and no one else needs it |
| `toasts` (in `ui/useToasts.ts`, **moved on 2026-09-25**) | `Toast[]` | `toast()` adds, timer or user clicking × subtracts |
| `sidebarOpen` | `boolean` (**default `false`**) | Menu bar "View" column, `Ctrl+Shift+L` |
| `sidebarTab` | `"tree" \| "outline"` | **Controlled**: `Sidebar` no longer holds it itself; clicking a tab, the menu bar "Outline/File Tree", and `Ctrl+Shift+1/3` all modify it here |
| `statusBarOpen` | `boolean` (default `true`) | Menu bar "View → Status Bar" + **the × at the right end of the status bar** (added 2026-10-04, item 49—both go through the same `setChrome`, except that × only writes `false` and does not toggle). ⚠️ **As of 2026-09-25 it is no longer state here**: the value is a derived value of `settings.appearance.show_status_bar` (`ui/useChromeVisibility.ts`), and changing it goes through `updateSettings`—before that, the menu and the settings page each had their own same-named toggle and did not affect each other (see `docs/07` §2) |
| `dockOpen` | `boolean` (**default `false`**) | The "Plugins" toggle in the top bar, the × in the right column, and the menu bar "View → Plugin Bar". ⚠️ **In memory only, not written to `settings`**—like which page is selected in the left column, it is "state while viewing", not a document property. Reset on refresh |
| `themes` | `DocThemeInfo[]` | **Read only once at startup** `api.theme.list()`. ⚠️ Therefore, dropping a new `.css` into the theme directory requires a restart to be visible (`docs/07` item 41) |
| `settingsOpen` | `boolean` (default `false`) | Menu "File → Preferences", `Ctrl+,`; closed by "Done" in `SettingsDialog` or the × in the upper right |
| `formatBarOpen` | `boolean` (**default `false`**) | Derived from `settings.appearance.toolbar` (`ui/useChromeVisibility.ts`) + **the × at the right end of the toolbar** (added 2026-10-04, item 49: it and `view.toolbarNever` in the menu write the **same** `setChrome({ toolbar: "never" })`, see `ui/useChromeVisibility.ts`'s `收起工具栏`). ⚠️ **As of 2026-09-25 it is no longer a boolean**: that cell in the settings file is a **three-way** `ToolbarMode` (`always` / `hover` / `never`), **default `never`** (user request), and here it is the simplification of "whether this mode is currently drawn". ⚠️ The menu corresponds to **three sub-items** (`view.toolbarAlways` / `view.toolbarHover` / `view.toolbarNever`, see §2.1b), not one checkable item; the "hover" mode is implemented by an **8px** trigger strip (`顶部触发带`, pressed against the top 8px of the **main area**, not the top of the window—going to click the menu should not incidentally pop up a toolbar). ⚠️ **Do not confuse it with the 6px `--zen-peek` in §2.10**: one summons the toolbar at the top of the main area (a constant in JS), the other summons the menu bar at the top of the window (a CSS variable), and the two numbers are intentionally different. ⚠️ The hover mode **pushes the body text down** (the toolbar is in the document flow, not an overlay)—"blocking content while viewing" is worse than "content jumping a bit". The rationale is all in the `useChromeVisibility.ts` file header |
| `findOpen` | `boolean` (default `false`) | Menu "Edit → Find and Replace", `Ctrl+H` opens; `Esc` / the ✕ on the bar closes (`App.tsx::关查找`, which also clears highlights and returns focus to the editor) |
| `findStatus` | `FindStatus` | **Reported by the editor** (`EditorPane`'s `onFindStatus`); `App.tsx` does not compute it itself. ⚠️ When switching documents/modes, the editor reports `空查找状态` once—it does not keep the previous copy |
| `focusMode` / `fullscreen` (**in `ui/useImmersive.ts` as of 2026-09-25**) | `boolean` (both default `false`) | Menu "View → Focus Mode / Full Screen", `F8` / `F11`. ⚠️ **Explicitly not written to `settings`**: same category as `dockOpen`, it is "state while viewing". ⚠️ **The truth of `fullscreen` is not in memory**: it is read back from the window every time (`isFullscreen()` + `onResized` mirror); the symptom of keeping a local boolean is "the user pressed `F11` or the window manager full-screened itself, and the checkmark in the menu is still wrong". The two modes are combined into the same `data-zen`, see §2.10 |
| `typewriter` | `boolean` (default `false`) | Menu "View → Typewriter Mode", `F9`. Same as above, not written to `settings`. ⚠️ **It did not move together with focus mode**—typewriter mode only involves the editor half (`editor/writing-modes.ts`) and does not touch the shell, so staying in `App.tsx` is actually shorter. 📌 **2026-11-28**: active typewriter mode adds half-viewport scroll clearance above and below both WYSIWYG and source content, then centers after native scrolling settles. |
| `commandState` | `CommandState \| null` | **Cursor state reported from the WYSIWYG side** (`EditorPane`'s `onCommandState`). ⚠️ In source mode and when there is no document, it reports `null`—**not an empty state**; the two have different meanings (see `docs/05`) |
| (`confirmReq` / `promptReq` / `imageReq`) | — | ⚠️ **Not here as of 2026-09-24**, moved to `ui/useDialogs.ts` (see above); `imageReq` is the third self-drawn dialog added on 2026-09-26 (image insertion), with the same shape as the other two: one `useState` + one resolve ref |

**4 `useRef`** (`App.tsx`; `MenuBar` itself also has one `barRef` internally, see the last paragraph of the table below):

| ref | type | what it does |
|---|---|---|
| `editorRef` | `EditorPaneHandle` | Imperative channel: `getMarkdown()` (force sync before saving), `setMarkdown()` (plugin modified the document), `focus()`, `runCommand()` (**all three entry points come in through here**: selecting from the self-drawn menu, shortcut hit, `nota:native-menu` sent from the native menu) |
| `activeIdRef` | `DocId \| null` | **For event subscription**. The subscribing effect should not be reinstalled just because `activeId` changed, so the callback reads the ref instead of the value in the closure |
| `mainRef` | `HTMLElement \| null` | **Added 2026-09-25**, points to `<main class="app-main">`. Used only to measure where its top is—the trigger strip for the format toolbar's "show on hover" mode is calculated from it |
| `formatBarRef` | `HTMLDivElement \| null` | Points to the root element of `FormatBar`. Determining "is the pointer still over the toolbar" requires its **real bottom edge** (that position changes with whether the find bar is open, the UI style, and zoom); computing a copy from constants would mean storing the same number in two places |
| (`confirmResolve` / `promptResolve`) | — | ⚠️ **Not here as of 2026-09-24**, moved to `ui/useDialogs.ts`. There, the two refs are **one each, neither is a queue**; the rationale is in §2.6b |
| (`run` / `gateRun`) | — | ⚠️ **No longer exist as of 2026-09-25**: those two "does this one still count" sequence numbers lived in `ui/useSlidev.ts`, and that file was deleted along with Slidev moving into the plugin. Races like clicking the menu twice while a preview is in flight are now managed by **the plugin itself** (`plugins/slidev/main.lua`) |

⚠️ `MenuBar.tsx` also has a `barRef` (attached to `.menubar`), used to determine "this time `mousedown`
whether the click landed outside the menu" → if so, close the popup layer.

⚠️ **After `settings` is modified, `setSettings(...)` must put the new copy back into state** (`updateSettings`
does exactly this), otherwise neither `applyTheme` nor the `ui/useDocTheme.ts` effect will rerun—
the symptom is "the setting was saved, but the UI did not change".

---

## 6. Reconciliation with `api.*` (which commands the frontend has not used yet)

Among the **49 methods** exported by `src/bridge/ipc.ts` (recounted 2026-09-26: doc 11 / workspace 4 /
appLang 1 / settings 5 / nativeMenu 1 / export 3 / **image 4** / pandoc 2 / theme 3 /
plugin 13 / frontendReady 1 / startupFile 1), **4 have never been called**.
They are not dead code—they are hooks the backend has already built but the frontend has not wired up yet:

| command | who would use it |
|---|---|
| `api.doc.get` | Fetch the latest state of a single document (instead of pulling the whole table) |
| `api.doc.hasUnsaved` | ⚠️ **Today it is only used as a mirror** (the statement "is there anything unsaved" on the host side uses the **mirror** criterion): the actual shot that blocks window closing reads **the host's own** copy of `DocumentStore::has_unsaved()` (`src-tauri/src/lib.rs::关窗前要问`), while the frontend layer judges **the copy on the editor tree** (`ui/useQuitGuard.ts` uses `docs.filter(d => d.dirty)`). Judging in both places is not duplication; see the batch around item 122 in `docs/07` |
| `api.workspace.close` | Close the workspace (clears only the fence, **does not close documents**)—⚠️ **today, after opening a folder, there is no way to close it** |
| `api.plugin.findCommand` | Reconcile "which plugin this command belongs to". ⚠️ There is no UI entry point; it is a diagnostic hook |

📌 **As of 2026-09-24, `api.plugin.call` has come off this table** (`ui/usePlugins.ts::调`,
both the panel button and the plugin menu item go through it), and `api.plugin.panelContent` was wired up in the same batch.
**Item 42 (wiring the plugin menu into the menu bar) was settled the same day**—that note saying "still waiting for item 42" can be struck out.

📌 **As of 2026-09-25, `api.plugin.setEnabled` has also come down** (the enable/disable toggle on the plugin row),
newly wired up in the same batch are `plugin.review` / `plugin.reviewClose` (that preview block in the editor),
`export.reveal` (locate the file after export), `pandoc.probe` / `pandoc.export`,
`settings.openDir` / `settings.reset`、`appLang`。

📌 **The upload batch on 2026-09-26 changed `image` from 1 to 4**: `api.image.uploadGet` / `uploadSet` /
`uploadOne` were wired up in the same batch (respectively in `ui/useImageInsert.ts`—asking the host "can this document be uploaded,
is it auto-uploaded"; `ui/settings/panes/ImageUploadGroup.tsx`—reading and writing that group of eight fields;
`ui/ImageDialog.tsx`—the "upload first, fall back to disk only on failure" path for that checkbox on the dialog).
⚠️ The number changed from 46 to 49, but **the "4 never called" did not change at all**—all three newly added ones were
wired up in the same batch (this is the difference between this batch and the kind of batch where "the backend is built first and the frontend is wired up slowly"):
`api.doc.get` / `api.doc.hasUnsaved` / `api.workspace.close` / `api.plugin.findCommand`
The four were verified with `grep` on 2026-09-26, and the call count is still 0.

📌 **As of 2026-09-26, `api.image.place` has also come down** (`ui/useImageInsert.ts`, all three entry points
—dialog / paste / drag-in—go through it). ⚠️ It is **not** "send an address to the backend": what the frontend hands over is
**"where the image comes from"**; the host manages the destination, copying, and downloading, and returns an address that can be written directly into Markdown
(see §2.6f). ⚠️ It and the three upload commands above are **the host commands that themselves go out to the network** (`place`'s
network image path, the request actually sent in `uploadOne`, both with a maximum of 30 seconds), so they must be
asynchronous—`docs/06` §3.1. ⚠️ The plugin path (`api.plugin.call` → `nota.http`) does not count
as part of this: in that case the network request is initiated by **the plugin itself**.
⚠️ **Before 2026-09-26 this sentence said "the only one"**—after that batch of uploads landed it no longer held (when it was written, uploads had not been done yet).
It has been changed so that next time nobody infers from it that "only `place` will go out to the network."

⚠️ **Already wired up** (this reconciliation table previously listed them as "unused"; clarified item by item so they are not copied back):
`api.doc.setActive` (the effect of BUG-6), `api.doc.reload` (menu "Reload from Disk"),
`api.settings.set` (theme switching), **`api.settings.problem`**
(the fourth item pulled in the startup section, wired up on 2026-09-25: when a non-empty value is obtained, show a **non-auto-dismissing** notification,
and the backend's `nota_settings_problem` is the only UI outlet for failure to read settings at startup),
**`api.startupFile`** (the fifth item in the startup section, wired up on 2026-09-25: `nota 笔记.md` /
the path brought in by the file manager's "Open with Nota"; once obtained, hand it to `openPath`—**the open action is not written
separately here**), `api.plugin.panels` / `api.plugin.menus`
(pulled once at startup, the fix for BUG-13), the three `api.theme.*` items, `api.frontendReady`,
**`api.nativeMenu.apply`** (`ui/useMenus.ts`, whose return value determines whether to hide the custom-drawn menu bar),
**`api.export.write` / `api.export.print`** (both in `ui/useExport.ts`).

⚠️ **Those eight `api.slidev.*` items are gone** (2026-09-25): Slidev moved into the plugin, `ui/useSlidev.ts`
was deleted, and the backend deleted that entire group of eight commands. The mechanism the host now provides for previews is in `devserver.rs`, which
**registers not a single command**—the plugin goes through `nota.devserver.*` (the Lua side).

⚠️ **"The startup file cannot be opened" has two kinds, and the notifications are not the same** (2026-09-25, BUG-34):

| What is broken | Who finds it first | What the user sees |
|---|---|---|
| The **file name** is not valid UTF-8 | The **host**; `nota_startup_file` rejects directly (`NotaError::NonUtf8Path`) | "Cannot open the file given on the command line: the path is not valid UTF-8: …"—**shown in place, does not enter `openPath`** |
| The file name is fine, but the **content** is not valid UTF-8 | When the frontend `openPath` reads it in | "Failed to read file …: the content is not valid UTF-8 text" |

⚠️ **That `startupFile` shot carries its own `catch`; it is not optional**: it is no longer in the settings group
`Promise.all`; instead, after settings arrive, wait for this item first, then decide whether to "open the command-line file" or "create a blank document / restore the session according to the startup profile."
If it rejects, fall back directly to the default startup profile—a file that cannot be opened should not drag down
the editor's first frame. Before changing this code, read the comment next to the `ui/useStartup.ts` shot.

⚠️ **Panels and menus declared by plugins do not go through events; they are pulled via the two commands above** (BUG-13, 2026-09-22).
They used to be the two events `events.pluginPanel` / `events.pluginMenu`, and in `App.tsx` there was
**no listener**—the key point is not "forgot to write the subscription," but that **subscribing would not help either**: registration happens when the plugin loads,
and subscription happens after mount, so the timing necessarily misses it; moreover, for a channel with no listeners, Tauri's `emit` **succeeds silently**.
⚠️ **Item 16 is void** (that "record + replay" design was wrong, not unfinished).
**Item 17 is still open**, but it is not the same root: that one is about **data-type** events having no consumer
(the `plugin:<id>:<name>` channel is the right answer for occurrence-type data; what is missing is only the subscriber side).

In `docs/07` §3, the following are also directly related to the table above: **Item 2** (the toolbar's format buttons—⚠️
the menu bar's "Paragraph" and "Format" columns can already deliver most of it; what is missing is **a persistent toolbar**),
**Item 3** (the Insert menu—`para.table` / `para.codeBlock` / `para.hr` can already be clicked in the menu,
but images/links/formulas/charts are not yet available), **Item 10** (the settings dialog),
**Item 18** (the plugin enable/disable switch, which depends on Item 10),
**Item 20** (autosave wired to `autosave_seconds`—⚠️ **settled on 2026-09-25**,
both profiles are wired; see the "File" page row above),
**Item 26** (the "Discard Changes and Reload" entry—⚠️ **settled on 2026-09-25**:
this originally said "the menu only calls `api.doc.reload`, which is different from 'discard changes'"; **that sentence was wrong**.
`useDocuments.ts`'s `reloadDoc`, when there are unsaved changes, **first shows "Discard and Reload"**,
and only after confirmation goes through `api.doc.reload`—the "discard" semantics are right there. The menu is that entry),
**Item 41** (the theme list is not rescanned).
⚠️ **Item 42 (wiring plugin menus into the menu bar) was settled on 2026-09-24**—the paragraph above still mentions it; that sentence is void.

---


## 7. ✅ Four inconsistencies with `07` / `10` (**all settled, 2026-09-22**)

`docs/09` §1 Item 1: **when documentation and code disagree, code prevails**; fix the documentation in the same batch and record it in `docs/07` §4
drift register. The four places where, when this document was written, **the code did not match those two documents** have been fixed in the same batch by the holders of `docs/07`/`docs/10`/
`AGENTS.md`. **The table below is kept as-is; only "what should be changed" is replaced with "how it was actually changed"**—
it records "the common cause of these four places," which is more useful than recording "fixed."

| # | What the documentation said at the time | What the code was | How it was actually changed |
|---|---|---|---|
| 1 | `docs/07` Item 25: "Clicking a file in the file tree opens it… currently the tree is read-only; clicking does not open"; `docs/10` §2 same row: "the tree can list files, but **clicking a file does not open it**" | The file branch of `Sidebar.tsx::TreeNodeRow` (line 130) has `onClick={() => onOpenFile(…)}`, wired all the way to `App.tsx::openPath()` → `api.doc.open()`; **clicking opens it** | `docs/07` Item 25 **keeps its number**, is settled, and states "this item was originally written wrong from my impression"; the cell in `docs/10` §2 was changed to ⚠️ **still 🟡 rather than ✅**—according to `10`'s own rule, ✅ requires "someone has clicked it in the UI," and this round only verified the wiring; nobody actually tested clicking |
| 2 | `AGENTS.md` §2 and `docs/10` §4: "word count… **six items** (characters / words / lines / reading minutes)" | `StatusBar.tsx` renders only **four items**: `{words} 词`, `{characters} 字符`, `{lines} 行`, `约 N 分钟` | Both places were changed to **four items** (the `docs/10` cell even lists only four items itself—**the list was right, the number was wrong**, a typical case of writing without counting). ⚠️ **As of 2026-09-30 this number has changed again**: the bottom bar now has only **one** number (`N 词`), and the details of the four numbers go into the hover `title` (§2.5). **"How many items" is now the wrong question**—when writing this cell in the future, write "one number on the bar, four items on hover"; do not invent another Arabic numeral |
| 3 | `docs/10` §7: "Document themes (body text only) ⬜ — there is not a single document-theme CSS" | ⚠️⚠️ **The "what the code was" in this cell is fabricated.** It said "`app.css:690/700` already has `github` and `newsprint`"—**`grep -rn 'github\|newsprint' src/styles/*.css` returns 0 lines**; those two lines are rules from `.home-*`. The original document's statement "there is not a single one" **was correct** | Rewritten according to the facts on 2026-09-23: the document theme system was **newly built in that batch** (installing user themes + menu bar switching), status **✅**, and the §1 count has been recalculated. ⚠️ The lesson from this cell is written in `docs/07` §4: **corrections of the form "actually X already has Y" must include a reproducible search command and output**—at the time there were no search results at hand, and the line numbers were fabricated |
| 4 | The comments/error messages of `docs/07` BUG-3 and `plugin/mod.rs`: "`.` **and `_`** are both written as `-` in the event name" | `channel_id()` line 258: **`_` is kept as-is** (it was already in Tauri's allowed set of event names); only invalid characters such as `.` are replaced with `-`. There is a test pinning it: `channel_id("a_b-c") == "a_b-c"` | **All three places** were changed to mention only `.`: the comment and error message in `plugin/mod.rs`, the `channel_id()` doc comment in `manifest.rs` (lines 245–255), and `docs/07` BUG-3. At the same time, added "`nota_git` and `nota-git` **do not collide**" |

Another minor flaw has also been fixed: the "Open Recent File" cell in `docs/10` §2 originally said "see §3 Item 9,"
which referred to **this document's own** §3 (that is "Editing and Formatting"); what should actually be referenced is **`docs/07` §3 Item 9**.

> ⚠️ **The common cause of these four places is the same**: they **were all filled in based on first impressions**; not one was "forgot to update."
> Two places wrote "can do" as "not done"; one place recorded the allowed character set too broadly;
> **and one place (cell 3) was "to correct the previous place, fabricated a correction that had never been checked"**—the worst of the four kinds of error.
> Therefore the rule in `docs/10` §10 Item 3 must be enforced **in both directions**:
> before filling in ✅, click it once; **before filling in ⬜/🟡, `grep` it once**.
> And the verification method must look at **several lines of context**, not only the line hit by `grep`—
> this round has already made a mistake on this point once; see the first drift record in `docs/07` §4 for details.

## Component shape contract (2026-12-06)

Extension panels are host-rendered and therefore use the same shape tokens as
the shell. The AI conversation tabs, extension dock tabs, plugin badges, input
cards, charts, heatmaps and network surfaces use `--radius-sm`, `--radius`,
`--radius-lg` or `--radius-pill`. CDE and Windows 10 set the pill token to zero,
so semantic pills also become square under those styles.

`npm run audit:ui-hardcode` centrally checks component CSS outside theme
definition directories. Literal component radii and `px` font sizes fail.
Literal `0`, `1px` hairlines and `50%` circles remain allowed because they are
not decorative rounding. Literal colors and shadows are reported as review
warnings rather than automatically rewritten; alarm, share-card and debug-log
surfaces intentionally own some fixed values.

Scrollbar feedback follows Typora without replacing the existing square-thumb
contract: the resting track is transparent, hovering the scrollbar rail adds a
very light wash and inset shadow, the hovered thumb widens and gains a soft
edge shadow, and the active thumb deepens the shadow while dragging. Sidebar
and dock separators use the same three levels through a hover wash, divider
shadow and `resizing-sidebar` / `resizing-dock` state, so the opposite panel
handle is not lit while one divider is dragged. CDE overrides the generic
scrollbar shadow with its own beveled theme treatment.

## 0.22.0-unstable interface synchronization

- Appearance exposes menu-bar visibility, menu-bar rendering and the
  Preferences presentation radio group again. Presentation changes apply the
  next time Preferences opens.
- Editor adds the Knuth-Plass line-breaking switch, enabled by default.
- Developer Mode adds Recording Assistant. Its View menu commands and
  `Ctrl+Alt+R` toggle are unavailable unless Developer Mode and the assistant
  switch are both enabled; export is unavailable until a recording exists.
- Touchpad pinch gestures change whole-page zoom in ten-point steps and do not
  alter editor text size. Real Ctrl+wheel still follows its configured target.
- Formula surfaces use MathJax. Theme changes re-render visible formulas, and
  `math`, `latex` and `tex` fences keep their entered language while sharing
  LaTeX rendering and command completion. Formula-fence previews also rerender
  in place after a document theme switch. Themes that supply a custom
  `--font-math`, such as IBM Documentation, select CHTML; its stylesheet
  inherits the Tauri style nonce, and MathJax's inline positioning and TeX
  kerning declarations are re-applied through CSSOM so WebView2 CSP does not
  widen `\LaTeX` glyphs.
- Settings pages are centered horizontally inside the available pane.
