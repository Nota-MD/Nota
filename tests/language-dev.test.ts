import {
  applyLanguage,
  findTranslationSources,
  placeholderError,
  registerLanguageTranslations,
  setDevTranslations,
  setLanguage,
  t,
  translationForSourceIn,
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

testCase("an external language table is installed with its locale id", () => {
  setLanguage("en");
  setDevTranslations(null);
  applyLanguage("ja", { File: "ファイル" });
  equal(t("File"), "ファイル", "external translation");
  equal(t("Settings"), "Settings", "external source fallback");
  applyLanguage("en", {});
});

testCase("the dev editor can resolve its base pack without the dev overlay", () => {
  setLanguage("en");
  setDevTranslations({ File: "Archive" });
  equal(translationForSourceIn("zh-CN", "File"), "文件", "built-in base pack");
  equal(translationForSourceIn("en", "File"), "File", "English base pack");
  registerLanguageTranslations("ja", { File: "ファイル" });
  equal(translationForSourceIn("ja", "File"), "ファイル", "external base pack");
  equal(translationForSourceIn("ko", "File"), "File", "missing base fallback");
  setDevTranslations(null);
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
  equal(
    debugPane.includes(
      'help={t(\n            "When Nota uses the native system menu,',
    ),
    true,
    "native-menu translation limitation is not explained",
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
  const layer = readFileSync("src/ui/LanguageDevLayer.tsx", "utf8");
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
  equal(
    layer.includes('<span aria-hidden="true">“</span>') &&
      layer.includes(
        "<code data-language-source={item.source}>{item.source}</code>",
      ) &&
      layer.includes(
        '<span aria-hidden="true">”/“</span>',
      ) &&
      layer.includes(
        "translationForSourceIn(baseLanguage, item.source)",
      ) &&
      layer.includes('<span aria-hidden="true">”</span>'),
    true,
    "English source and base-pack original are quoted as a pair",
  );
  const pairStart = css.indexOf(".nota-language-dev-pair");
  const pair = css.slice(
    pairStart,
    css.indexOf(".nota-language-dev-input", pairStart),
  );
  equal(
    pair.includes(".nota-language-dev-pair > span") &&
      pair.includes("flex: none;"),
    true,
    "quotes cannot be collapsed by long translations",
  );
  equal(
    pair.includes("flex-wrap: wrap") &&
      pair.includes("white-space: pre-wrap") &&
      !pair.includes("white-space: nowrap"),
    true,
    "long source and base-language text are truncated instead of wrapped",
  );
  const hook = readFileSync("src/ui/useLanguageDev.ts", "utf8");
  equal(
    hook.includes("api.languagePacks") &&
      hook.includes("registerLanguageTranslations") &&
      hook.includes("api.languagePacks.list") &&
      hook.includes('return "en"') &&
      hook.includes("return base"),
    true,
    "the editor resolves the dev base pack and falls back to English",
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
  const css = readFileSync("src/styles/language-dev.css", "utf8");
  const input = css.slice(
    css.indexOf(".nota-language-dev-input"),
    css.indexOf(".nota-language-dev-source"),
  );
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
  equal(
    ignored.includes('".nota-language-dev-input"'),
    true,
    "the active translation input is not a hold target",
  );
  equal(
    ignored.includes('".nota-language-dev-ui"'),
    false,
    "the language editor's own text remains editable",
  );
  equal(
    layer.includes('event.target.closest(".nota-language-dev-ui")'),
    true,
    "long-press starts inside the language editor",
  );
  equal(
    layer.includes('[data-language-source]'),
    true,
    "the English source stays editable after translation",
  );
  equal(
    layer.includes("input.current?.focus({ preventScroll: true })") &&
      layer.includes('targetNode?.closest(".nota-language-dev-ui")') &&
      layer.includes('data-modal-layer="true"'),
    true,
    "the modal focus trap can steal the translation input",
  );
  equal(
    layer.includes('["z", "y"].includes(event.key.toLowerCase())') &&
      layer.includes("event.preventDefault();") &&
      layer.includes("withHistory(current, event.target.value)") &&
      layer.includes("current.historyIndex + (redo ? 1 : -1)"),
    true,
    "edit-window undo does not use its local history",
  );
  equal(
    layer.includes("<textarea") &&
      layer.includes("field.scrollHeight") &&
      layer.includes("Math.min(240, Math.max(52, field.scrollHeight))"),
    true,
    "long translation strings do not wrap and grow vertically",
  );
  equal(
    input.includes("overflow-wrap: anywhere") &&
      input.includes("white-space: pre-wrap") &&
      input.includes("max-height: 240px"),
    true,
    "translation textarea can wrap and scroll long values",
  );
});

testCase("menu accelerator suffixes still resolve to interface sources", () => {
  setLanguage("zh-CN");
  setDevTranslations(null);
  t("Website");
  equal(
    findTranslationSources("网站 (W)").includes("Website"),
    true,
    "accelerator suffix blocked source lookup",
  );
  setLanguage("en");
});

testCase("long-press progress stays visible above the open editor", () => {
  const css = readFileSync("src/styles/language-dev.css", "utf8");
  const hold = /\.nota-language-dev-hold\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const panel = /\.nota-language-dev-panel\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const holdZ = Number(/z-index:\s*(\d+)/.exec(hold)?.[1]);
  const panelZ = Number(/z-index:\s*(\d+)/.exec(panel)?.[1]);
  equal(holdZ > panelZ, true, "hold progress is hidden behind the editor");
  equal(hold.includes("pointer-events: none"), true, "hold progress intercepts input");
});

testCase("interface settings expose external language-pack sources", () => {
  const generalPane = readFileSync(
    "src/ui/settings/panes/GeneralPane.tsx",
    "utf8",
  );
  for (const action of [
    "api.languagePacks.importPath",
    "refreshLanguagePacks",
    "api.languagePacks.openDir",
  ]) {
    equal(generalPane.includes(action), true, action);
  }
  const languageGroup = generalPane.slice(
    generalPane.indexOf('title={t("Interface language")}'),
    generalPane.indexOf('title={t("Extensions")}'),
  );
  equal(
    languageGroup.includes('t("Import…")') &&
      languageGroup.includes('t("Refresh")') &&
      languageGroup.includes('t("Open language pack folder…")'),
    true,
    "language-pack action labels",
  );
  equal(
    generalPane.includes("api.appLangFor(next)") &&
      languageGroup.includes("switchLanguage(language)") &&
      !languageGroup.includes("In use right now"),
    true,
    "language selection is not persisted behind an Automatic explanation",
  );
});

testCase("standalone About mounts the language editor", () => {
  const about = readFileSync("src/ui/AboutWindow.tsx", "utf8");
  const entry = readFileSync("src/about-window.tsx", "utf8");
  equal(
    about.includes("<LanguageDevLayer"),
    true,
    "About menu text is not editable",
  );
  equal(
    entry.includes('import "./styles/language-dev.css";'),
    true,
    "About window omits language editor styles",
  );
});

testCase("language editor preserves focus and supports nested cards", () => {
  const layer = readFileSync("src/ui/LanguageDevLayer.tsx", "utf8");
  const css = readFileSync("src/styles/language-dev.css", "utf8");
  const generalPane = readFileSync(
    "src/ui/settings/panes/GeneralPane.tsx",
    "utf8",
  );
  equal(
    layer.includes(
      'autoFocus: !element.closest(".menu-popup, .menu-sub, .menubar")',
    ),
    true,
    "menu language editing steals focus before the user clicks",
  );
  equal(
    layer.includes("nested ? [...current, nextEditor] : [nextEditor]") &&
      layer.includes('data-active={active}'),
    true,
    "editing text inside a language card replaces the original card",
  );
  equal(
    layer.includes("flushSync(() =>") &&
      layer.includes("setDevTranslations(result.entries)"),
    true,
    "accepted translations are not flushed before the editor closes",
  );
  equal(
    css.includes("max-height: calc(100vh - 16px)") &&
      css.includes("overflow-y: auto"),
    true,
    "language card cannot scroll within the viewport",
  );
  equal(
    layer.includes("Math.min(760, Math.max(160, window.innerWidth - 16))"),
    true,
    "language editor still collapses to a narrow fixed width",
  );
  equal(
    generalPane.includes(": t(language.label)") &&
      !generalPane.includes("dev-${"),
    true,
    "language menu names are not localized or rewritten as dev-*",
  );
  const commands = readFileSync("src-tauri/src/commands/settings.rs", "utf8");
  equal(
    commands.includes("nota_app_language_for") &&
      commands.includes('label: crate::language_dev::DEV_ID.to_owned()'),
    true,
    "dev is not exposed as an ordinary language choice",
  );
  const menuBar = readFileSync("src/ui/MenuBar.tsx", "utf8");
  const contextMenu = readFileSync("src/ui/ContextMenu.tsx", "utf8");
  equal(
    menuBar.includes('closest?.(".nota-language-dev-ui")') &&
      contextMenu.includes('closest?.(".nota-language-dev-ui")'),
    true,
    "focus entering the language card dismisses its source menu",
  );
});

testCase("developer language is opt-in through the language selector", () => {
  const debugPane = readFileSync("src/ui/settings/panes/DebugPane.tsx", "utf8");
  const layer = readFileSync("src/ui/LanguageDevLayer.tsx", "utf8");
  const hook = readFileSync("src/ui/useLanguageDev.ts", "utf8");
  equal(
    debugPane.includes('language: language_dev_mode\n                      ? "dev"'),
    true,
    "enabling language development does not select the dev pack",
  );
  equal(
    layer.includes('settings.general.language === "dev"') &&
      hook.includes('settings.general.language === "dev"'),
    true,
    "dev overlay still activates without the dev language selection",
  );
});

testCase("dev translation updates rerender subscribed interface text", () => {
  const store = readFileSync("src/i18n/index.ts", "utf8");
  const hook = readFileSync("src/ui/useLanguageDev.ts", "utf8");
  equal(
    store.includes("let revision = 0") &&
      store.includes("revision += 1") &&
      store.includes("useSyncExternalStore(subscribeRead, () => revision"),
    true,
    "language notifications retain the same snapshot and can be skipped by React",
  );
  equal(
    store.includes(
      "if (entries === null && devTranslations === null) return;",
    ),
    true,
    "clearing an already inactive dev overlay must not notify React",
  );
  equal(
    hook.includes("reportErrorRef.current = reportError") &&
      hook.includes("reportErrorRef.current(") &&
      hook.includes("}, [enabled]);"),
    true,
    "an unstable reportError callback must not retrigger the dev overlay effect",
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
