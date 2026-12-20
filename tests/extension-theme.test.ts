import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
let failed = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function css(name: string): string {
  return readFileSync(join("src", "styles", name), "utf8");
}

function coreCss(name: string): string {
  return readFileSync(join("node_modules", "@nota-md", "core", "src", "styles", name), "utf8");
}

console.log("\n[Extension surface theme tokens]");

testCase("AI conversation tabs follow the interface radius token", () => {
  const panel = css("panel.css");
  const tab = /\.panel-tab\s*\{([\s\S]*?)\}/.exec(panel)?.[1] ?? "";
  assert(tab.includes("border-radius: var(--radius-sm)"), "panel-tab is not themed");
  assert(!/\.panel-tab\s*\{[^}]*border-radius:\s*[0-9]/s.test(panel), "panel-tab has a literal radius");
});

testCase("extension dock tabs and pills follow shape tokens", () => {
  const dock = css("dock.css");
  assert(dock.includes("border-radius: var(--radius-sm) var(--radius-sm) 0 0"), "dock tab radius is hardcoded");
  assert(dock.includes("border-radius: var(--radius-pill)"), "dock marker pill radius is hardcoded");
});

testCase("plugin badges and extension chart surfaces follow shape tokens", () => {
  const plugins = css("plugin-list.css");
  const data = css("panel-data.css");
  assert(plugins.includes("border-radius: var(--radius-pill)"), "plugin badge is not a theme pill");
  assert(!data.includes("border-radius: 4px"), "panel data still has a literal 4px radius");
  assert(!data.includes("border-radius: 10px"), "panel data still has a literal 10px radius");
});

testCase("zero-radius profiles can remove pill rounding", () => {
  const base = coreCss("theme/base.css");
  const shape = css("theme/shape.css");
  const cde = css("external-themes/cde/theme.css");
  assert(base.includes("--radius-pill: 999px"), "base pill token is missing");
  assert(shape.includes("--radius-pill: 0"), "Windows 10 pill override is missing");
  assert(cde.includes("--radius-pill: 0"), "CDE pill override is missing");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
