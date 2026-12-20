import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (error) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

console.log("\n[Quit guard]");

testCase("each unsaved document title is quoted before the list is abbreviated", () => {
  const source = readFileSync("src/ui/useQuitGuard.ts", "utf8");
  assert(
    source.includes('const names = dirty.map((document) => t("\\"{0}\\"", document.title));'),
    "unsaved document titles are still rendered without quotation marks",
  );
  assert(
    source.includes("names.slice(0, 3)"),
    "the quoted names no longer retain the three-name abbreviation",
  );
});

testCase("the Chinese quit dialog wraps document titles in corner quotes", () => {
  const translations = readFileSync("src/i18n/zh-ui.ts", "utf8");
  assert(
    translations.includes('"\\"{0}\\"": "「{0}」"'),
    "the Chinese quit dialog does not use localized quotation marks",
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
