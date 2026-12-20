/** Linux/Windows 原生打印：版面 HTML 与 WebView2 打印入口。 */

import { readFileSync } from "node:fs";

import { browserPrintHtml } from "../src/ui/print-browser";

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

console.log("\n【Windows 自绘打印】");

testCase("浏览器打印 HTML 注入纸张、方向、边距与颜色调整", () => {
  const a4 = browserPrintHtml("<html><head></head><body>x</body></html>", "a4", false, 12);
  contains(a4, "@page { size: 210mm 297mm; margin: 12mm; }", "A4 纵向");
  const landscape = browserPrintHtml("<html></html>", "letter", true, 8);
  contains(landscape, "size: 279.4mm 215.9mm", "Letter 横向");
  contains(landscape, "print-color-adjust: exact", "打印颜色");
  const clamped = browserPrintHtml("<p>x</p>", "a4", false, 999);
  contains(clamped, "margin: 60mm", "边距上限");
  assertValue(clamped.startsWith("<style data-nota-browser-print>"), "没有 head 时样式应放最前面");
});

testCase("Ctrl+P enters native system printing without an in-app dialog", () => {
  const exportSource = read("src/ui/useExport.ts");
  contains(exportSource, "await api.print.backend()", "没有读取原生打印后端");
  contains(exportSource, "await api.print.system({", "Linux 没有调用 GTK 系统打印");
  contains(exportSource, 'backend === "native-preview"', "Windows 没有进入原生预览后端");
  contains(exportSource, 'backend === "pdf"', "Linux PDF 原生后端未分流");
  contains(exportSource, 'backend === "native"', "macOS 原生打印后端未分流");
  assertValue(!exportSource.includes("openPrint("), "打印入口仍在打开自绘打印框");
});

testCase("Windows prints through WebView2 system print UI without opening Edge", () => {
  const exportSource = read("src/ui/useExport.ts");
  contains(exportSource, "if (await api.print.supported())", "打印入口没有检查后端");
  const realExport = exportSource.slice(
    exportSource.indexOf("const realExport"),
    exportSource.indexOf("const exportAs"),
  );
  contains(
    realExport,
    'backend === "native-preview"',
    "PDF export ignores the Windows native preview backend",
  );
  contains(
    realExport,
    "await api.print.system({",
    "PDF export does not request native Windows printing",
  );
  const bridge = read("src/bridge/ipc-export.ts");
  contains(bridge, 'invoke<PrintBackend>("nota_print_backend")', "IPC 没有后端查询");
  const rust = read("src-tauri/src/commands/print.rs");
  contains(rust, 'cfg!(target_os = "linux")', "Linux 未标记支持");
  contains(rust, 'cfg!(target_os = "windows")', "Windows 未标记支持");
  contains(rust, 'cfg!(target_os = "macos")', "macOS 未标记支持");
  contains(rust, "pub fn nota_print_backend()", "缺少后端命令");
  contains(rust, '"native-preview"', "Windows 后端不是 native-preview");
  const preview = read("src-tauri/src/print_preview.rs");
  contains(preview, "WebviewWindowBuilder", "没有创建 Nota 自己的打印 WebView2 窗口");
  contains(preview, "ShowPrintUI", "没有打开 WebView2 系统打印窗口");
  contains(preview, "COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM", "没有选择 Windows 系统打印 UI");
  contains(preview, "ExecuteScript", "旧版 WebView2 缺少窗口内打印兜底");
  assertValue(!preview.includes("msedge.exe"), "Windows 打印仍会启动 Edge");
  assertValue(!preview.includes("--new-window"), "Windows 打印仍会新开 Edge 窗口");
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail) process.exitCode = 1;
