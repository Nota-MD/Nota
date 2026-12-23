/** 菜单里原先永久灰着的功能已经接到真实处理器。 */

import { readFileSync } from "node:fs";

import {
  MENUS,
  NO_THEME,
  THEMES_DIR,
  resolvePick,
  themeEntries,
  walkMenuItems,
} from "../src/ui/commands";
import { buildNativeTree, nativeMenuPayloadKey } from "../src/ui/nativeMenu";
import { recentItem, recentPath } from "../src/ui/recentMenu";
import { zenChromeActive } from "../src/ui/useMenus";

let pass = 0;
let fail = 0;
function testCase(name: string, body: () => void): void {
  try {
    body();
    pass++;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    fail++;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}
function assertValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function contains(text: string, part: string, message: string): void {
  assertValue(text.includes(part), `${message}：缺少 ${part}`);
}

const root = process.cwd();
const read = (path: string) => readFileSync(`${root}/${path}`, "utf8");
const commandTable = read("src/ui/useCommandTable.ts");

console.log("\n【菜单灰项接线】");

testCase("除按状态出现的最近文件外，不再有永久灰项", () => {
  const implemented = new Set(
    [...commandTable.matchAll(/"((?:file|edit|para|fmt|view|about|tab)\.[^"]+)":/g)].map((m) => m[1]),
  );
  const items = [];
  walkMenuItems(MENUS, (item) => items.push(item));
  const missing = items
    .filter((item) => !item.submenu && !implemented.has(item.id))
    .map((item) => item.id);
  if (missing.join(",") !== "file.recent") {
    throw new Error(`剩余永久灰项：${missing.join(", ") || "无"}`);
  }
});

testCase("窗口、快速打开、保存全部、定位和删除均已接线", () => {
  for (const id of [
    "file.newWindow",
    "file.quickOpen",
    "file.saveAll",
    "file.revealInFolder",
    "file.showInSidebar",
    "file.delete",
    "file.exportImage",
    "edit.copyImage",
    "fmt.comment",
    "view.search",
    "view.readOnly",
  ]) {
    contains(commandTable, `"${id}":`, id);
  }
  const functionAble = read("src/ui/useMenuFeatures.ts");
  contains(functionAble, "api.doc.delete", "删除动作");
  contains(read("src/bridge/ipc.ts"), "nota_doc_delete", "删除 IPC");
  contains(read("src-tauri/src/commands/document.rs"), "nota_doc_delete", "删除命令");
});

testCase("快速打开与搜索共用侧栏搜索信号", () => {
  const functionAble = read("src/ui/useMenuFeatures.ts");
  const app = read("src/App.tsx");
  contains(functionAble, "setSearchRequest((n) => n + 1)", "搜索信号自增");
  contains(app, "searchRequest={menuFeatures.searchRequest}", "Sidebar 搜索请求");
  contains(read("src/ui/Sidebar.tsx"), "setSearching(true)", "侧栏打开搜索框");
});

testCase("只读模式接到 Milkdown 与源码编辑器，并有菜单勾", () => {
  const pane = read("src/ui/EditorPane.tsx");
  const editors = read("src/ui/pane-editors.ts");
  const menus = read("src/ui/useMenus.ts");
  contains(pane, "readOnly: onlyReadMode", "主窗格只读参数");
  contains(editors, "readOnly", "编辑器构造参数");
  contains(menus, '"view.readOnly": readOnly', "菜单勾状态");
 contains(menus, "readOnly: boolean", "菜单接线字段");
});

testCase("注释、复制图片和图片导出使用真实编辑器/导出链", () => {
  const types = read("node_modules/@nota-md/core/src/editor/create-types.ts");
  const table = read("node_modules/@nota-md/core/src/editor/command-table.ts");
  const source = read("node_modules/@nota-md/core/src/editor/source-commands.ts");
  const clipboard = read("src/ui/useClipboard.ts");
  const exportImage = read("src/ui/export-image.ts");
  contains(types, '| "comment"', "注释命令类型");
  contains(table, "comment: (e)", "所见即所得注释实现");
  contains(source, 'case "comment"', "源码注释实现");
  contains(clipboard, "ClipboardItem", "复制图片");
  contains(exportImage, "htmlToPngBase64", "HTML 转 PNG");
  contains(exportImage, "new XMLSerializer()", "图片导出未按 XML 序列化 SVG 内容");
  contains(exportImage, "svgDataUrl", "图片导出未使用可解码的 SVG data URL");
  assertValue(
    !exportImage.includes("doc.body.innerHTML"),
    "图片导出把 HTML 原文直接拼进 SVG 会导致 EncodingError",
  );
  contains(read("src/ui/useExport.ts"), "exportImage", "图片导出接线");
});

testCase("图片右键复制直接使用命中的图片，并有原生剪贴板兜底", () => {
  const menu = read("src/ui/ContextMenu.tsx");
  const clipboard = read("src/ui/useClipboard.ts");
  const app = read("src/App.tsx");
  const capability = read("src-tauri/capabilities/default.json");
  contains(menu, 'const contextImage = el.closest("img")', "右键图片没有保存命中元素");
  contains(menu, "copyImage(currentMenuScene.image)", "复制命令仍从 DOM 选区重新猜图片");
  contains(app, "copyImage: cutPasteBoard.copyImageSlice", "右键菜单没有拿到复制图片实现");
  contains(clipboard, "writeImageNative", "没有 Tauri 原生图片剪贴板兜底");
  contains(clipboard, "writeImage(imageResource)", "没有调用原生图片剪贴板写入");
  contains(capability, "clipboard-manager:allow-write-image", "没有开放原生图片剪贴板权限");
});

testCase("粘贴优先识别图片，剪贴板快捷键不绕进菜单文本通道", () => {
  const clipboard = read("src/ui/useClipboard.ts");
  const images = read("src/ui/useImageInsert.ts");
  const menus = read("src/ui/useMenus.ts");
  const capability = read("src-tauri/capabilities/default.json");
  contains(clipboard, "if (await pasteImage()) return;", "菜单粘贴没有先识别图片");
  contains(clipboard, "readBrowserClipboard()", "菜单粘贴没有读取富文本剪贴板");
  contains(clipboard, 'run("insertClipboard", rich)', "富文本粘贴近没有走 ProseMirror 剪贴板路径");
  contains(clipboard, "writeHtml(content.html, content.text)", "富文本复制没有原生 HTML 兜底");
  contains(images, "await readImage()", "没有从宿主读取图片剪贴板");
  contains(images, "dropOneImage({ kind: \"base64\"", "剪贴板图片没有走落盘链");
  contains(images, "new DOMParser()", "image-only clipboard HTML was not parsed");
  contains(images, "fetch(imageOnly.src)", "blob image was not converted before placement");
  contains(images, "dropOneImage({ kind: \"url\"", "remote clipboard image bypassed image settings");
  contains(images, 'dropOneImage({ kind: "path"', "file URL images bypassed the copy settings");
  contains(images, 'addEventListener("drop"', "dragged rich images bypassed the copy settings");
  contains(menus, "if (cutPasteBoardKey.has(id)) return;", "快捷键仍被菜单文本粘贴通道截获");
  contains(capability, "clipboard-manager:allow-read-image", "没有开放原生图片剪贴板读取权限");
  contains(capability, "clipboard-manager:allow-write-html", "没有开放原生 HTML 剪贴板写入权限");
});

testCase("无定义的其他格式占位已移除，不再伪装成功能", () => {
  const commands = read("src/ui/commands.ts");
  assertValue(!commands.includes("file.exportOther"), "仍保留 Other Formats 占位");
});

testCase("GitHub Alert children are wired and work in nested textblocks", () => {
  const alert = read("node_modules/@nota-md/core/src/editor/github-alert-edit.ts");
  assertValue(!alert.includes("$from.depth !== 1"), "Alert still rejects paragraphs inside lists or quotes");
  contains(alert, "githubAlertTransaction(view.state, kind)", "menu does not use the testable transaction path");
  contains(alert, "const depth = $from.depth", "Alert does not use the current textblock depth");
  for (const id of [
    "para.alertNote",
    "para.alertTip",
    "para.alertImportant",
    "para.alertWarning",
    "para.alertCaution",
  ]) {
    contains(commandTable, `"${id}":`, `Alert child ${id} has no real handler`);
  }
});

testCase("sidebar context actions target the selected directory and can delete", () => {
  const sidebar = read("src/ui/Sidebar.tsx");
  const menu = read("src/ui/SidebarContextMenu.tsx");
  const documents = read("src/ui/useDocuments.ts");
  const workspaceDelete = read("src/ui/useWorkspaceDelete.ts");
  const app = read("src/App.tsx");
  contains(sidebar, "data-directory-path={absolute}", "folder target is not recorded");
  contains(sidebar, "onNewFile(undefined, targetDirectory ?? workspace)", "tree creation ignores the folder");
  contains(menu, 'targetDirectory ?? undefined', "context menu does not pass its target folder");
  contains(menu, 't("Delete…")', "context menu has no delete action");
  contains(documents, "combinePath(targetDirectory, textItemName)", "new file ignores the target folder");
  contains(workspaceDelete, "api.workspace.deletePath(path)", "workspace delete is not wired");
  contains(app, "onDeletePath={(path) => void deletePath(path)}", "App does not connect deletePath");
});

testCase("list conversion keeps the only empty paragraph in a list item", () => {
  const empty = read("node_modules/@nota-md/core/src/editor/empty-paragraph.ts");
  contains(empty, 'parentType === "root"', "empty-paragraph patch still breaks list item structure");
});

testCase("dynamic theme and recent entries all resolve to executable routes", () => {
  const themes = themeEntries([
    { id: "adwaita", name: "Adwaita", builtin: true },
    { id: "custom", name: "Custom", builtin: false },
  ]).filter((entry): entry is Exclude<typeof entry, "sep"> => entry !== "sep");
  for (const entry of themes) {
    assertValue(resolvePick(entry.id).kind !== "command", `theme entry ${entry.id} has no route`);
  }
  assertValue(resolvePick(NO_THEME).kind === "theme", "No Theme route is missing");
  assertValue(resolvePick(THEMES_DIR).kind === "themes-dir", "theme folder route is missing");

  const recent = recentItem(["/tmp/a.md"]).filter(
    (entry): entry is Exclude<typeof entry, "sep"> => entry !== "sep",
  );
  for (const entry of recent) {
    if (!entry.id.startsWith("file.recent:")) continue;
    assertValue(recentPath(entry.id) === "/tmp/a.md", "recent route lost its path");
  }
  contains(commandTable, "recent.map((path) => [recentItemid(path)", "recent routes have no handlers");
});

testCase("identical native menu trees share a stable payload key", () => {
  const disabled = new Set<string>(["file.reload"]);
  const checks = { "view.statusBar": true } as Record<string, boolean>;
  const themes = [{ id: "adwaita", name: "Adwaita", builtin: true }];
  const a = buildNativeTree(MENUS, disabled, checks, themes, "adwaita");
  const b = buildNativeTree(MENUS, new Set(disabled), { ...checks }, themes, "adwaita");
  assertValue(
    nativeMenuPayloadKey(a) === nativeMenuPayloadKey(b),
    "same enabled/checked payload must fingerprint identically",
  );
  const changed = buildNativeTree(MENUS, new Set(), checks, themes, "adwaita");
  assertValue(
    nativeMenuPayloadKey(a) !== nativeMenuPayloadKey(changed),
    "enabling a previously disabled item must change the fingerprint",
  );
});

testCase("full screen and focus mode zen the shell without a menu override", () => {
  assertValue(zenChromeActive(true) === true, "focus mode must use zen chrome");
  assertValue(zenChromeActive(false) === false, "fullscreen alone must not change chrome");
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail) process.exitCode = 1;
