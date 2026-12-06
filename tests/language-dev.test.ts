import {
  findTranslationSources,
  placeholderError,
  setDevTranslations,
  setLanguage,
  t,
} from "@/i18n";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: ${String(actual)} !== ${String(expected)}`);
  }
}

console.log("\n[Language pack development]");

testCase("dev translations override the base language", () => {
  setLanguage("en");
  setDevTranslations({ File: "Archive" });
  equal(t("File"), "Archive", "dev translation");
  equal(findTranslationSources("Archive").includes("File"), true, "reverse lookup");
});

testCase("missing dev entries fall back to the source text", () => {
  setLanguage("en");
  setDevTranslations({});
  equal(t("Settings"), "Settings", "source fallback");
});

testCase("dynamic interface counters remain discoverable", () => {
  setLanguage("en");
  setDevTranslations({});
  t("About {0} minutes", 12);
  equal(
    findTranslationSources("About 12 minutes").includes("About {0} minutes"),
    true,
    "placeholder lookup",
  );
});

testCase("placeholder mismatches are rejected", () => {
  setLanguage("en");
  setDevTranslations({});
  equal(placeholderError("{0} words", "{0} Wörter"), null, "matching placeholder");
  const error = placeholderError("{0} words", "Wörter");
  equal(error !== null, true, "missing placeholder is rejected");
});

testCase("disabling the overlay restores the base language", () => {
  setLanguage("en");
  setDevTranslations({ File: "Archive" });
  setDevTranslations(null);
  equal(t("File"), "File", "base translation after disable");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
