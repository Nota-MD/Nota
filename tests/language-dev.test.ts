import {
  findTranslationSources,
  placeholderError,
  setDevTranslations,
  setLanguage,
  t,
} from "@/i18n";
import { readFileSync } from "node:fs";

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

testCase("language-pack controls live on the Developer Mode page", () => {
  const debugPane = readFileSync(
    "src/ui/settings/panes/DebugPane.tsx",
    "utf8",
  );
  const extensionsPane = readFileSync(
    "src/ui/settings/panes/ExtensionsPane.tsx",
    "utf8",
  );
  equal(
    debugPane.includes('title={t("Language pack development")}'),
    true,
    "Developer Mode group",
  );
  equal(
    debugPane.includes("onImportLanguagePack") &&
      debugPane.includes("onExportLanguagePack"),
    true,
    "file actions",
  );
  equal(
    extensionsPane.includes("Language pack development"),
    false,
    "duplicate extension-page group",
  );
  const selectable = debugPane.indexOf('t("Selectable interface text")');
  const language = debugPane.indexOf('t("Language pack development")');
  const shortcuts = debugPane.indexOf('t("Enable WebView default shortcuts")');
  equal(
    selectable >= 0 && selectable < language && language < shortcuts,
    true,
    "language-pack group order",
  );
});

testCase("language-pack editor restores native text selection", () => {
  const css = readFileSync("src/styles/language-dev.css", "utf8");
  const input = css.slice(
    css.indexOf(".nota-language-dev-input"),
    css.indexOf(".nota-language-dev-source"),
  );
  const source = css.slice(
    css.indexOf(".nota-language-dev-source"),
    css.indexOf(".nota-language-dev-actions"),
  );
  equal(input.includes("user-select: text"), true, "input selection");
  equal(
    source.includes("-webkit-user-select: text"),
    true,
    "WebKit source selection",
  );
});

testCase("input placeholders are valid language-edit targets", () => {
  setLanguage("zh-CN");
  setDevTranslations(null);
  t("Search settings…");
  equal(
    findTranslationSources("搜索设置…").includes("Search settings…"),
    true,
    "placeholder reverse lookup",
  );
  const layer = readFileSync("src/ui/LanguageDevLayer.tsx", "utf8");
  equal(
    layer.includes("translatableElementText(candidate)"),
    true,
    "placeholder extraction",
  );
  const ignored = layer.slice(
    layer.indexOf("const ignoredSelector"),
    layer.indexOf("].join"),
  );
  equal(ignored.includes('"input"'), false, "input fields are not ignored");
  equal(ignored.includes('"textarea"'), false, "textareas are not ignored");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
