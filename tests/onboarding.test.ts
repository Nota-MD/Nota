/** Startup guide, software notice and About credit contracts. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { shouldShowStartupGuide } from "../src/ui/startup-onboarding";

let passed = 0;
let failed = 0;

function test(name: string, body: () => void): void {
  try {
    body();
    passed += 1;
    console.log(`  ok ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function source(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

console.log("\n[Startup guide and notices]");

test("the default official launch never opens a guide", () => {
  assert(!shouldShowStartupGuide(false, "default"), "official default guide still opens");
  assert(!shouldShowStartupGuide(false, "disabled"), "disabled onboarding still opens");
  assert(shouldShowStartupGuide(false, "before-default"), "distribution prelude is lost");
  assert(shouldShowStartupGuide(false, "after-default"), "distribution epilogue is lost");
  assert(shouldShowStartupGuide(false, "replace-welcome"), "distribution replacement is lost");
  assert(!shouldShowStartupGuide(true, "before-default"), "completed onboarding reopens");
});

test("startup delegates first-launch visibility to the explicit policy", () => {
  const startup = source("src/ui/useStartup.ts");
  assert(startup.includes("shouldShowStartupGuide("), "startup does not use the policy");
  assert(
    startup.includes("distribution.onboarding.mode"),
    "startup ignores the distribution mode",
  );
  assert(
    !startup.includes("if (!s.general.onboarding_seen)"),
    "startup still opens the bundled guide directly",
  );
});

test("settings retain the one-time marker for explicit distribution onboarding", () => {
  const rust = source("src-tauri/src/settings/general.rs");
  assert(rust.includes("pub onboarding_seen: bool"), "missing persisted flag");
  assert(rust.includes("onboarding_seen: false"), "first launch flag changed unexpectedly");
  assert(rust.includes("old.onboarding_seen"), "missing old-settings regression");
});

test("the manual Getting Started guide is one compact page", () => {
  const guide = source("src/ui/FirstRunGuide.tsx");
  assert(guide.includes('t("A quick look")'), "feature overview is missing");
  assert(guide.includes('t("Write Markdown. See the document.")'), "guide title is missing");
  assert(!guide.includes("software-notice."), "software notice still lives in the guide");
  assert(!guide.includes("LicenseText"), "license page still duplicates About");
  assert(!guide.includes("profileLegal"), "distribution legal text still duplicates About");
});

test("the software usage notice lives on an About page", () => {
  const about = source("src/ui/AboutDialog.tsx");
  const zh = source("src/ui/software-notice.zh.html");
  const en = source("src/ui/software-notice.en.html");
  const translations = source("src/i18n/zh-ui.ts");
  assert(about.includes('page === "notice"'), "About has no usage-notice page");
  assert(about.includes('t("Usage Notice")'), "usage-notice row is missing");
  assert(about.includes("software-notice.zh.html?raw"), "Chinese notice is not bundled");
  assert(about.includes("software-notice.en.html?raw"), "English notice is not bundled");
  assert(zh.includes("Nota 软件使用须知"), "missing Chinese notice title");
  assert(en.includes("Nota Software Notice"), "missing English notice title");
  assert(translations.includes('"Usage Notice": "软件使用须知"'), "notice label is untranslated");
});

test("About keeps manual access to the compact guide", () => {
  const about = source("src/ui/AboutDialog.tsx");
  const dialogs = source("src/ui/AppDialogs.tsx");
  const utility = source("src/ui/useUtilityWindows.tsx");
  const translations = source("src/i18n/zh-ui.ts");
  assert(about.includes("onOpenGuide"), "About has no manual guide entry");
  assert(about.includes('t("Getting started")'), "manual guide row is missing");
  assert(translations.includes('"Getting started": "使用说明"'), "manual guide label is stale");
  assert(dialogs.includes("openFirstRun()"), "main About cannot open the guide");
  assert(utility.includes("DeferredFirstRunGuide"), "standalone About cannot open the guide");
});

test("Nota is the first credit and carries its BSD license", () => {
  const credits = source("src/ui/credits.ts");
  const nota = credits.indexOf('name3: "Nota"');
  const tauri = credits.indexOf('name3: "Tauri"');
  assert(nota >= 0, "Nota is missing from Credits");
  assert(tauri > nota, "Nota is not the first credit");
  assert(
    credits.slice(nota, tauri).includes('license: "BSD-2-Clause"'),
    "Nota license is not stated as BSD-2-Clause",
  );
});

test("About keeps the license inside the same window", () => {
  const about = source("src/ui/AboutDialog.tsx");
  const css = source("src/styles/overlay.css");
  assert(about.includes("LicenseText"), "About does not reuse the canonical license body");
  assert(!about.includes("<LicenseDialog"), "About still opens a nested license dialog");
  assert(about.includes('setPage("license")'), "license link does not navigate in-place");
  assert(css.includes(".first-run-notice-text"), "About software notice has no layout rule");
});

test("remote distribution onboarding failure remains explicit", () => {
  const guide = source("src/ui/FirstRunGuide.tsx");
  const command = source("src-tauri/src/commands/distribution.rs");
  const profile = source("tools/distribution-profile.mjs");
  assert(guide.includes('custom?.status === "unavailable"'), "no unavailable state");
  assert(guide.includes('t("Retry")'), "no retry action");
  assert(command.includes('source_type == "remote"'), "runtime remote source missing");
  assert(command.includes("crate::remote::fetch"), "remote HTML bypasses the shared transport");
  assert(profile.includes('type === "remote"'), "profile remote source missing");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
