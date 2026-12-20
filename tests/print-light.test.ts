/** 打印与 PDF 的浅色主题闸门。 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  documentThemeLooksDark,
  parseCssColor,
  printableThemeCss,
  relativeLuminance,
  removeDarkPreferenceBlocks,
} from "../src/styles/theme-contrast";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

console.log("\n【打印与 PDF 浅色主题】");

testCase("CSS 颜色解析与亮度", () => {
  const white = parseCssColor("#fff");
  const dark = parseCssColor("#242424");
  assertValue(white && dark, "常见十六进制颜色应能解析");
  assertValue(relativeLuminance(white) > 0.9, "白色亮度应接近 1");
  assertValue(relativeLuminance(dark) < 0.1, "深灰色亮度应接近 0");
  assertValue(parseCssColor("rgb(100% 100% 100%)") !== null, "百分比 RGB 应能解析");
  assertValue(parseCssColor("var(--paper)") === null, "无法求值的颜色不要猜");
});

testCase("内置浅色与深色文档主题走同一条判据", () => {
  for (const id of ["adwaita", "github"]) {
    const dir = join(process.cwd(), "src/styles/themes", id);
    const light = readFileSync(join(dir, "theme.css"), "utf8");
    const dark = readFileSync(join(dir, "dark.css"), "utf8");
    assertValue(!documentThemeLooksDark(light), `${id} 浅色不应被拦截`);
    assertValue(documentThemeLooksDark(`${light}\n${dark}`), `${id} 深色应被拦截`);
  }
});

testCase("声明 color-scheme 深色的用户主题也会被拦截", () => {
  assertValue(documentThemeLooksDark(":root { color-scheme: dark; }"), "color-scheme: dark");
  assertValue(
    !documentThemeLooksDark(":root { color-scheme: light dark; --doc-bg: #fff; }"),
    "同时支持浅色时不应只按 dark 关键字误判",
  );
});

testCase("printing accepts adaptive themes only while the app is in light mode", () => {
  const adaptive = [
    ":root { --doc-bg: #ffffff; --doc-fg: #161616; }",
    "@media (prefers-color-scheme: dark) { :root { --doc-bg: #161616; --doc-fg: #f4f4f4; } }",
  ].join("\n");
  assertValue(documentThemeLooksDark(adaptive), "adaptive dark branch should still be detected");
  const light = printableThemeCss(adaptive, true);
  assertValue(light !== null, "adaptive theme should print in light mode");
  assertValue(!light.includes("prefers-color-scheme"), "dark media block was not removed");
  assertValue(!documentThemeLooksDark(light), "stripped print CSS is not light");
  assertValue(printableThemeCss(adaptive, false) === null, "adaptive theme printed in dark mode");
  assertValue(
    printableThemeCss(":root { --doc-bg: #fff; --doc-fg: #111; }", false) !== null,
    "explicit light theme should print in either UI mode",
  );
  assertValue(
    printableThemeCss(":root { --doc-bg: #111; --doc-fg: #fff; }", true) === null,
    "explicit dark theme should remain blocked",
  );
  assertValue(
    !removeDarkPreferenceBlocks(adaptive).includes("@media"),
    "nested dark preference media was not removed",
  );
});

testCase("only real printing uses the light gate; PDF may use any theme", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/useExport.ts"), "utf8");
  assertValue(source.includes("const getPrintThemeCSS"), "缺少打印主题闸门");
  assertValue(source.includes("if (themeCss === null) return"), "打印入口没有在深色时停止");
  assertValue(!source.includes("if (printThemeCss === null) return"), "PDF 入口仍受打印闸门限制");
  assertValue(source.includes("const printThemeCss = pdf ? await readThemeCss() : undefined"), "PDF 没有直接读取主题");
  assertValue(source.includes('themeCss: pdf ? ""'), "PDF 仍会把活动文档主题传给 Pandoc");
});

testCase("printing guidance explains the adaptive-light exception", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/useExport.ts"), "utf8");
  const translations = readFileSync(join(process.cwd(), "src/i18n/zh-ui.ts"), "utf8");
  assertValue(source.includes("Printing supports an explicit light theme"), "缺少打印提示");
  assertValue(translations.includes("PDF 导出不受此限制"), "中文提示未翻译");
});

testCase("打印布局恢复普通文档流并保留分页规则", () => {
  const source = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/export.ts"), "utf8");
  assertValue(source.includes("display: block !important"), "打印时仍保留 flex 编辑器布局");
  assertValue(source.includes("height: auto !important"), "打印时仍限制为视口高度");
  assertValue(source.includes("overflow: visible !important"), "打印内容仍可能被滚动容器裁掉");
  assertValue(source.includes("padding: 0 !important"), "编辑器内边距仍进入打印版式");
  assertValue(source.includes("page-break-after: avoid"), "标题后可能留下孤立标题");
  assertValue(source.includes("display: table-header-group"), "跨页表格没有重复表头");
  assertValue(source.includes("white-space: pre-wrap !important"), "长代码行仍会被裁切");
  assertValue(source.includes("pinExportedImageSizes(pm)"), "导出图片没有固定作者指定宽度");
  assertValue(source.includes("list-style: disc outside !important"), "打印列表没有退回原生圆点");
  assertValue(source.includes("list-style: decimal outside !important"), "打印有序列表没有退回原生编号");
  assertValue(source.includes("li:not(.task-list-item)::before"), "打印列表仍会绘制遮罩伪元素");
  const browser = readFileSync(join(process.cwd(), "src-tauri/src/pdf_render.rs"), "utf8");
  assertValue(
    browser.includes("--no-pdf-header-footer"),
    "Chromium print-to-PDF still adds browser headers and footers",
  );
  assertValue(
    !browser.includes("--print-to-pdf-no-header"),
    "the obsolete header flag is still used",
  );
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail > 0) process.exitCode = 1;
