/** Windows 主题目录、内置兜底与两个“打开主题文件夹”入口。 */

import { readFileSync } from "node:fs";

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
  assertValue(text.includes(part), `${message}：缺少 ${JSON.stringify(part)}`);
}
const read = (path: string) => readFileSync(path, "utf8");

console.log("\n【主题目录】");

testCase("启动时自动创建 themes/document 与 themes/ui", () => {
  const paths = read("src-tauri/src/paths.rs");
  contains(paths, 'config_dir()?.join("themes").join("document")', "文档主题目录不是 themes/document");
  contains(paths, 'config_dir()?.join("themes").join("ui")', "界面主题目录不是 themes/ui");
  contains(paths, "pub fn ensure_theme_directories()", "缺少启动建目录函数");
  contains(read("src-tauri/src/lib.rs"), "ensure_theme_directories()", "启动流程没有调用建目录");
});

testCase("两个入口分别打开文档主题与界面主题目录", () => {
  const commands = read("src/ui/commands.ts");
  const appearance = read("src/ui/settings/panes/AppearancePane.tsx");
  const docPane = read("src/ui/settings/panes/DocThemePane.tsx");
  contains(commands, "Open Document Themes Folder…", "菜单文档主题入口不明确");
  contains(appearance, "Interface themes folder…", "界面主题入口不明确");
  contains(appearance, "Document themes folder…", "外观页的文档主题入口不明确");
  contains(docPane, "Document themes folder…", "文档主题页入口不明确");
});

testCase("document theme folder row can rescan copied themes", () => {
  const docPane = read("src/ui/settings/panes/DocThemePane.tsx");
  contains(docPane, "onRefreshThemes", "document theme page has no refresh callback");
  contains(docPane, '>{t("Refresh")}</ActionButton>', "document theme page has no refresh button");
  contains(read("src/App.tsx"), "onRefreshThemes={() => void refreshThemes()}", "refresh callback is not wired");
});

testCase("文档主题页用自绘选择框，并按明暗模式写对应设置", () => {
  const docPane = read("src/ui/settings/panes/DocThemePane.tsx");
  contains(docPane, "<Select", "当前主题不是选择框");
  contains(docPane, "value={generateEffectid}", "选择框没有显示当前生效主题");
  contains(docPane, "dark_document_theme: id", "深色模式没有写独立深色主题");
  contains(docPane, "onChange({ document_theme: id })", "浅色模式没有写普通文档主题");
});

testCase("内置 Adwaita 先显示，目录打开时重扫，界面主题可手动刷新", () => {
  const startup = read("src/ui/useStartup.ts");
  contains(startup, "BUILTIN_DOC_THEMES", "没有内置主题首帧兜底");
  contains(startup, "themeList.length > 0 ? themeList : BUILTIN_DOC_THEMES", "空清单没有兜底");
  const menuBar = read("src/ui/MenuBar.tsx");
  contains(menuBar, 'menu.dynamic === "themes"', "主题菜单打开时没有重扫");
  contains(menuBar, "onRefreshThemes", "主题重扫回调未接线");
  const styles = read("src/ui/useUiStyles.ts");
  contains(styles, "refreshStyles", "界面主题没有重扫入口");
  contains(styles, "setScan((value) => value + 1)", "界面主题重扫没有触发 effect");
});

testCase("user theme changes reload UI and document CSS without restart", () => {
  const watcher = read("src-tauri/src/theme_watch.rs");
  const lib = read("src-tauri/src/lib.rs");
  const events = read("src/bridge/ipc-events.ts");
  const uiStyles = read("src/ui/useUiStyles.ts");
  const docTheme = read("src/ui/useDocTheme.ts");
  const inventory = read("src/ui/useDocThemeInventory.ts");

  contains(watcher, 'app_for_worker.emit("nota:themes-changed", ())', "watcher does not emit a theme change event");
  contains(watcher, "RecursiveMode::Recursive", "nested theme assets are not watched");
  contains(watcher, "user_themes_dir", "document theme directory is not watched");
  contains(watcher, "user_ui_styles_dir", "UI theme directory is not watched");
  contains(lib, "theme_watch::ThemeWatch::start", "theme watcher is not started at application startup");
  contains(events, 'themesChanged: "nota:themes-changed"', "frontend event name is missing");
  contains(uiStyles, "on(events.themesChanged", "UI styles do not react to file changes");
  contains(docTheme, "on(events.themesChanged", "active document CSS does not react to file changes");
  contains(inventory, "on(events.themesChanged", "document theme inventory does not react to file changes");
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail) process.exitCode = 1;
