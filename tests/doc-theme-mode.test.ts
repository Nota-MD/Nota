/** 文档主题按 id 原样生效，不因界面是深色就偷偷改成 `*-dark`。 */

import type { Settings } from "../src/bridge/ipc";
import { readFileSync } from "node:fs";
import { generateEffectOfDocumentTheme } from "../src/ui/useDocTheme";

let passed = 0;
let failure = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed += 1;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    failure += 1;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

function settings(partShare: Record<string, unknown>): Settings {
  return partShare as unknown as Settings;
}

console.log("\n【文档主题与界面明暗】");

testCase("document background covers the full editor gutter", () => {
  const editorCss = readFileSync("node_modules/@nota-md/core/src/styles/editor.css", "utf8");
  const appCss = readFileSync("src/styles/app.css", "utf8");
  assertValue(
    /\.editor-mount\s*\{[^}]*background:\s*var\(--doc-bg\)/s.test(editorCss),
    "the editor mount leaves centered page gutters transparent",
  );
  assertValue(
    /\.app-main\s*\{[^}]*background:\s*var\(--doc-bg,\s*var\(--bg\)\)/s.test(appCss),
    "the main editor column can expose the WebView surface",
  );
});

testCase("深色界面下选择 Adwaita 仍使用 Adwaita", () => {
  const s = settings({
    document_theme: "adwaita",
    appearance: { dark_theme_separate: false, dark_document_theme: "" },
  });
  assertValue(generateEffectOfDocumentTheme(s, "dark") === "adwaita", "被自动换成了深色配对");
});

testCase("显式开启单独深色主题时才使用 dark_document_theme", () => {
  const s = settings({
    document_theme: "adwaita",
    appearance: { dark_theme_separate: true, dark_document_theme: "adwaita-dark" },
  });
  assertValue(generateEffectOfDocumentTheme(s, "dark") === "adwaita-dark", "显式深色槽没有生效");
  assertValue(generateEffectOfDocumentTheme(s, "light") === "adwaita", "浅色下不该使用深色槽");
});

testCase("直接选择带 dark 的主题时按所选 id 生效", () => {
  const s = settings({
    document_theme: "minimal-dark",
    appearance: { dark_theme_separate: false, dark_document_theme: "" },
  });
  assertValue(generateEffectOfDocumentTheme(s, "light") === "minimal-dark", "id 被界面明暗改写");
});

testCase("Adwaita 深色补丁覆盖浅色表头、隔行底色和行内代码底", () => {
  const css = readFileSync("src/styles/themes/adwaita/dark.css", "utf8");
  assertValue(/th\s*\{[^}]*background:\s*#333333/s.test(css), "表头仍是浅色底");
  assertValue(
    /tbody tr:nth-child\(even\)\s*\{[^}]*background:\s*#292929/s.test(css),
    "隔行底色没有深色覆盖",
  );
  assertValue(/code\s*\{[^}]*background:\s*#343434/s.test(css), "行内代码底没有深色覆盖");
  assertValue(!css.includes("#f0f0ef"), "深色补丁仍引用浅色表头值");
});

testCase("正文高亮色不继承深色界面主题", () => {
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor.css", "utf8");
  const pane = /\.editor-pane\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  assertValue(pane.includes("--find-hit:"), "编辑区没有自己的查找普通命中色");
  assertValue(pane.includes("--find-current:"), "编辑区没有自己的查找当前命中色");
  assertValue(pane.includes("--mark-bg:"), "编辑区没有自己的 ==高亮== 底色");
  assertValue(pane.includes("--mark-bg: #ffd84d;"), "==高亮== 没有使用清晰的黄色");
  assertValue(pane.includes("--mark-fg: #1a1a1a;"), "黄色高亮没有使用可读的深色文字");
});

testCase("front matter is an inline themed CodeMirror block, not a sticky banner", () => {
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor.css", "utf8");
  const component = readFileSync("src/ui/FrontMatterBanner.tsx", "utf8");
  const assemble = readFileSync("node_modules/@nota-md/core/src/editor/assemble.ts", "utf8");
  const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const banner = /\.editor-frontmatter\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const source = /\.editor-frontmatter-source\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const scroller =
    /\.editor-frontmatter-source \.cm-scroller\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ??
    "";
  const base = readFileSync("node_modules/@nota-md/core/src/styles/theme/base.css", "utf8");
  assertValue(component.includes("new EditorView"), "front matter is not a CodeMirror editor");
  assertValue(component.includes("yaml()"), "front matter has no YAML language mode");
  assertValue(component.includes("syntaxHighlighting(yamlHighlight)"), "YAML uses fixed light colors");
  assertValue(
    packageJson.dependencies?.["@codemirror/lang-yaml"] !== undefined,
    "YAML CodeMirror mode is not declared",
  );
  assertValue(assemble.includes("insertHrInputRule"), "Milkdown still converts three dashes before Enter");
  assertValue(assemble.includes("createFrontMatterEnterRule("), "Enter does not share the block rule handler");
  assertValue(!banner.includes("position: sticky"), "front matter still sticks to the viewport");
  assertValue(banner.includes("position: relative;"), "front matter is not in the document flow");
  assertValue(
    banner.includes("color: var(--doc-fg, CanvasText);"),
    "front matter does not prefer the active document foreground",
  );
  assertValue(
    source.includes(
      "background: color-mix(in srgb, var(--doc-fg, CanvasText) 6%, var(--doc-bg, Canvas));",
    ),
    "CodeMirror block does not use the document surface",
  );
  assertValue(
    component.includes("var(--code-keyword, var(--doc-fg, CanvasText))"),
    "YAML syntax colors can become unreadable when theme code tokens are absent",
  );
  assertValue(
    source.includes("border-radius: var(--radius);"),
    "source block does not follow the active theme radius",
  );
  assertValue(
    scroller.includes("max-height: none;") && scroller.includes("overflow: visible;"),
    "front matter still uses a fixed internal height",
  );
  assertValue(
    !/\.editor-frontmatter-source[^{]*\{[^}]*(?:^|[;{]\s*)(?:height|max-height):\s*(?:\d|min\(|max\()/m.test(
      css,
    ),
    "front matter contains a fixed pixel or viewport height",
  );
  assertValue(base.includes("color-scheme: light;"), "浅色外壳没有声明 color-scheme");
  assertValue(base.includes("color-scheme: dark;"), "深色外壳没有声明 color-scheme");
});

testCase("source mode leaves wrapping and horizontal overflow to CodeMirror", () => {
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor.css", "utf8");
  const source = readFileSync("node_modules/@nota-md/core/src/editor/source.ts", "utf8");
  const content =
    /\.editor-pane-source \.editor-mount \.cm-content\s*\{([\s\S]*?)\n\}/.exec(
      css,
    )?.[1] ?? "";
  assertValue(
    !content.includes("white-space: pre-wrap") &&
      !content.includes("overflow-wrap: anywhere"),
    "forced CSS wrapping bypasses CodeMirror's line-wrapping extension",
  );
  assertValue(
    css.includes(".editor-pane-source .editor-mount .cm-content.cm-lineWrapping") &&
      /\.cm-content\.cm-lineWrapping\s*\{[^}]*flex:\s*1 1 auto;[^}]*width:\s*auto;[^}]*max-width:\s*none;[^}]*min-width:\s*0;/s.test(
        css,
      ),
    "wrapped source content cannot fill the editor without a document-page width cap",
  );
  assertValue(
    source.includes('overflow === "wrap" ? EditorView.lineWrapping : []'),
    "source wrapping is not controlled by a CodeMirror compartment",
  );
  assertValue(
    css.includes(".cm-editor.nota-source-horizontal .cm-scroller") &&
      css.includes("overflow-x: auto !important"),
    "horizontal source mode has no scrollbar surface",
  );
});

if (failure > 0) process.exit(1);
console.log(`\n${passed} passed, 0 failed`);
