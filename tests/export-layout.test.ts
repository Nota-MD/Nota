/** Export page margins and zoom share one layout contract across formats. */

import { readFileSync } from "node:fs";

import type { Settings } from "@/bridge/ipc";
import {
  browserPrintMargins,
  documentExportLayout,
} from "@/ui/export-layout";
import { browserPrintHtml } from "@/ui/print-browser";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function settings(patch: Partial<Settings> = {}): Settings {
  return {
    limit_page_margin: false,
    page_margin_top: 48,
    page_margin_bottom: 120,
    page_margin_left: 56,
    page_margin_right: 56,
    appearance: { zoom: 100 },
    ...patch,
  } as Settings;
}

const read = (path: string) => readFileSync(path, "utf8");

console.log("\n[Export layout]");

testCase("zoom always reaches exports while disabled margins stay unset", () => {
  const layout = documentExportLayout(
    settings({
      content_width: 740,
      appearance: { zoom: 125 } as Settings["appearance"],
    }),
  );
  assert(layout.scale === 1.25, "zoom scale is missing");
  assert(layout.contentWidth === 740, "KP export width is missing");
  assert(layout.margins === undefined, "disabled page margins were exported");
});

testCase("enabled page margins and zoom form one layout object", () => {
  const layout = documentExportLayout(
    settings({
      limit_page_margin: true,
      page_margin_top: 40,
      page_margin_right: 50,
      page_margin_bottom: 60,
      page_margin_left: 70,
      content_width: 810,
      appearance: { zoom: 150 } as Settings["appearance"],
    }),
  );
  assert(layout.scale === 1.5, "zoom scale is wrong");
  assert(layout.contentWidth === 810, "KP export width is wrong");
  assert(
    JSON.stringify(layout.margins) === JSON.stringify({ top: 40, right: 50, bottom: 60, left: 70 }),
    "page margins are wrong",
  );
});

testCase("out-of-range margins and zoom are clamped before export", () => {
  const layout = documentExportLayout(
    settings({
      limit_page_margin: true,
      page_margin_top: -1,
      page_margin_right: 999,
      page_margin_bottom: Number.NaN,
      page_margin_left: 42,
      appearance: { zoom: 999 } as Settings["appearance"],
    }),
  );
  assert(layout.scale === 3, "zoom was not clamped to the editor range");
  assert(layout.margins?.top === 0, "negative margin was not clamped");
  assert(layout.margins?.right === 400, "large margin was not clamped");
  assert(layout.margins?.bottom === 0, "non-finite margin was not reset");
  assert(layout.margins?.left === 42, "valid margin changed");
});

testCase("the KP export measure is bounded independently of zoom", () => {
  const layout = documentExportLayout(
    settings({
      content_width: 9999,
      appearance: { zoom: 200 } as Settings["appearance"],
    }),
  );
  assert(layout.scale === 2, "zoom scale changed");
  assert(layout.contentWidth === 1200, "KP export width was not clamped");
});

testCase("browser print receives all four margins in millimeters", () => {
  const margins = browserPrintMargins({
    margins: { top: 48, right: 56, bottom: 120, left: 24 },
    scale: 1,
  });
  assert(margins, "browser print margins are missing");
  assert(Math.abs(margins.topMm - 12.7) < 0.001, "top margin conversion");
  assert(Math.abs(margins.bottomMm - 31.75) < 0.001, "bottom margin conversion");
  const html = browserPrintHtml(
    "<html><head></head><body>x</body></html>",
    "a4",
    false,
    12,
    margins,
  );
  assert(html.includes("margin: 12.7mm 14.817mm 31.75mm 6.35mm;"), "asymmetric print shorthand");
});

testCase("browser print preserves large custom margins up to the editor limit", () => {
  const html = browserPrintHtml(
    "<html><head></head><body>x</body></html>",
    "a4",
    false,
    12,
    { topMm: 105.833, rightMm: 105.833, bottomMm: 105.833, leftMm: 105.833 },
  );
  assert(html.includes("margin: 105.833mm;"), "custom browser margins were truncated to the legacy limit");
});

testCase("the Core HTML exporter emits @page, screen padding and zoom", () => {
  const source = read("node_modules/@nota-md/core/src/editor/export.ts");
  assert(source.includes("@page { margin:"), "HTML export has no @page margins");
  assert(source.includes('data-export-page-margins="custom"'), "HTML export has no custom page marker");
  assert(source.includes("zoom: ${scale};"), "HTML export has no zoom rule");
});

testCase("all main export paths pass the shared layout", () => {
  const source = read("src/ui/useExport.ts");
  assert(source.includes("pageLayout,"), "export paths do not receive pageLayout");
  assert(source.includes("browserPrintMargins(pageLayout)"), "browser print does not receive margins");
  assert(source.includes("pageLayout,"), "Pandoc export does not receive layout");
  const feature = read("src/ui/useExportFeature.ts");
  assert(feature.includes("documentExportLayout(settings)"), "layout is not derived from live settings");
  const app = read("src/App.tsx");
  assert(app.includes("settings,\n    exportSettings: settings?.export"), "App does not feed settings to export");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
