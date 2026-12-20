/** HTML / PDF 导出中代码、公式、图表与 HTML 预览的接线判据。 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cssAssetMime } from "@nota-md/core/editor/export-assets";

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

console.log("\n【导出渲染完整性】");

testCase("export keeps the complete document style layer with MathJax rules", () => {
  const source = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/export.ts"), "utf8");
  assertValue(source.includes('import("@/styles/editor-inline.css?inline")'), "inline layer is missing");
  assertValue(source.includes('import("@/styles/editor-blocks.css?inline")'), "block layer is missing");
  assertValue(source.includes('import("@/styles/diagram.css?inline")'), "diagram layer is missing");
  assertValue(source.includes('"mjx-container { display: inline-block'), "MathJax base styles are missing");
  assertValue(source.includes(".nota-math-error-message"), "MathJax error styles are missing");
});

testCase("MathJax loads lazily in SVG mode without injecting KaTeX CSS", () => {
  const main = readFileSync(join(process.cwd(), "src", "main.tsx"), "utf8");
  const runtime = readFileSync(
    join(process.cwd(), "node_modules", "@nota-md", "core", "src", "editor", "mathjax-runtime.ts"),
    "utf8",
  );
  const engine = readFileSync(
    join(process.cwd(), "node_modules", "@nota-md", "core", "src", "editor", "mathjax-engine.ts"),
    "utf8",
  );
  assertValue(!main.toLowerCase().includes("katex"), "main still imports KaTeX");
  assertValue(
    runtime.includes('import("./mathjax-engine")'),
    "MathJax is not loaded lazily",
  );
  assertValue(
    engine.includes('@mathjax/src/js/output/svg.js'),
    "MathJax is not configured for SVG output",
  );
  assertValue(!engine.toLowerCase().includes("katex"), "the runtime still refers to KaTeX");
});

testCase("MathJax error colors are fixed across themes", () => {
  const styles = readFileSync(
    join(process.cwd(), "node_modules", "@nota-md", "core", "src", "styles", "math.css"),
    "utf8",
  );
  assertValue(
    styles.includes('mjx-container [data-mml-node="merror"]'),
    "MathJax error nodes are not styled",
  );
  assertValue(
    styles.includes("background: #ffff00"),
    "error messages do not use the fixed yellow background",
  );
  assertValue(
    styles.includes("color: #cc0000"),
    "error messages do not use the fixed red text color",
  );
  assertValue(!styles.toLowerCase().includes(".katex"), "KaTeX selectors remain in math.css");
});

testCase("inline MathJax previews isolate their layout from host page styles", () => {
  const source = readFileSync(
    join(process.cwd(), "node_modules", "@nota-md", "core", "src", "editor", "math-render-target.ts"),
    "utf8",
  );
  assertValue(source.includes("attachShadow({ mode: \"open\" })"), "preview has no shadow boundary");
  assertValue(source.includes("adoptedStyleSheets = [sheet]"), "preview styles are not adopted");
  assertValue(source.includes("data-nota-mathjax-surface"), "preview has no dedicated MathJax surface");
  assertValue(
    source.includes("background: #ffff00") && source.includes("color: #cc0000"),
    "preview error colors are not fixed across themes",
  );
  assertValue(
    source.includes("const surface = previewSurface(target)") &&
      source.includes("renderCommonStyle(source, surface ?? target, option)"),
    "preview does not render through the shared surface",
  );
});

testCase("font and image assets keep the correct data URL MIME", () => {
  assertValue(cssAssetMime("font.woff2") === "font/woff2", "woff2");
  assertValue(cssAssetMime("font.woff?v=1") === "font/woff", "woff query string");
  assertValue(cssAssetMime("diagram.svg#x") === "image/svg+xml", "SVG");
  assertValue(cssAssetMime("unknown.bin") === null, "不认识的资源保持原样");
});

testCase("HTML 导出保留沙箱预览，PDF/打印不保留", () => {
  const exportSource = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/export.ts"), "utf8");
  const caller = readFileSync(join(process.cwd(), "src/ui/useExport.ts"), "utf8");
  assertValue(exportSource.includes('sel === ".nota-code-preview" && includeHtmlPreviews'), "没有条件保留");
  assertValue(exportSource.includes('"nota-code-preview-frame"'), "预览类名会被前缀清洗");
  assertValue(caller.includes("includeHtmlPreviews: true"), "HTML 导出没有打开预览");
  const occurrences = caller.match(/includeHtmlPreviews:\s*true/g)?.length ?? 0;
  assertValue(occurrences === 1, "只有 HTML 导出能打开预览；打印与 PDF 必须保持关闭");
});

testCase("HTML 导出仍保留 iframe 的 sandbox 与 srcdoc", () => {
  const source = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/export.ts"), "utf8");
  assertValue(source.includes('frame?.getAttribute("srcdoc")'), "没有确认 srcdoc");
  assertValue(!source.includes('removeAttribute("sandbox")'), "不许移除沙箱");
  assertValue(!source.includes('removeAttribute("srcdoc")'), "不许清空预览正文");
});

testCase("流程图与数学围栏的生成物保留框线", () => {
  const source = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/export.ts"), "utf8");
  const diagram = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/styles/diagram.css"), "utf8");
  assertValue(source.includes('"nota-diagram"'), "导出的流程图类名被清掉");
  assertValue(source.includes('math.className = "md-math-code"'), "数学围栏没有生成专用块");
  assertValue(source.includes(".md-math-code {"), "数学围栏没有框线样式");
  assertValue(
    /\.nota-diagram-preview\s+svg\s*\{[^}]*margin:\s*0 auto/s.test(diagram),
    "流程图没有默认居中",
  );
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail > 0) process.exitCode = 1;
