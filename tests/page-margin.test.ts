import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

const rust = read("src-tauri/src/settings/mod.rs");
const bridge = read("src/bridge/types-app-settings.ts");
const pane = read("src/ui/EditorPane.tsx");
const area = read("src/ui/EditorArea.tsx");
const settingsPane = read("src/ui/settings/panes/EditorPane.tsx");
const css = read("node_modules/@nota-md/core/src/styles/editor.css");

const fields = [
  "limit_page_margin",
  "page_margin_top",
  "page_margin_bottom",
  "page_margin_left",
  "page_margin_right",
];
for (const field of fields) {
  if (!rust.includes(`pub ${field}:`)) {
    throw new Error(`Rust settings are missing ${field}`);
  }
  if (!bridge.includes(`${field}:`)) {
    throw new Error(`TypeScript settings are missing ${field}`);
  }
}

if (
  !rust.includes("limit_page_margin: false") ||
  !rust.includes("page_margin_top: 48") ||
  !rust.includes("page_margin_bottom: 120") ||
  !rust.includes("page_margin_left: 56") ||
  !rust.includes("page_margin_right: 56")
) {
  throw new Error("page margin defaults diverge from the current editor layout");
}

if (
  !area.includes("limitPageMargin={settings?.limit_page_margin ?? false}") ||
  !area.includes("pageMarginTop={settings?.page_margin_top ?? 48}")
) {
  throw new Error("settings are not passed into the editor pane");
}

if (
  !settingsPane.includes('t("Limit page margins")') ||
  !settingsPane.includes("settings.page_margin_top") ||
  !settingsPane.includes("settings.page_margin_bottom") ||
  !settingsPane.includes("settings.page_margin_left") ||
  !settingsPane.includes("settings.page_margin_right")
) {
  throw new Error("the Editor settings page does not expose all page margins");
}

if (
  !pane.includes('data-page-margin={limitPageMargin ? "on" : undefined}') ||
  !pane.includes('["--editor-page-margin-top" as string]') ||
  !pane.includes('["--doc-page-width" as string]: "none"')
) {
  throw new Error("the editor pane does not apply the page margin settings");
}

if (
  !css.includes('.editor-pane[data-page-margin="on"] .editor-mount .milkdown') ||
  !css.includes('.editor-pane[data-page-margin="on"] .editor-mount .ProseMirror') ||
  !css.includes('.editor-pane[data-page-margin="on"] .editor-mount .cm-content')
) {
  throw new Error("WYSIWYG and source mode do not share the page margin layout");
}

console.log("Editor page margins: 9 checks passed");
