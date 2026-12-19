import { readFileSync } from "node:fs";

import { resolveChromePolicy } from "../src/ui/chrome-policy";
import { visibleSettingsSections } from "../src/ui/settings/section-policy";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  ok ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  fail ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const base = {
  show_status_bar: false,
  show_menu_bar: false,
  toolbar: "always" as const,
};

console.log("\n[chrome policy]");

testCase("application shell visibility follows only its explicit settings", () => {
  const policy = resolveChromePolicy(base);
  assertValue(!policy.statusBarOpen, "status bar should follow its explicit switch");
  assertValue(!policy.menuBarOpen, "menu bar should follow its explicit switch");
  assertValue(policy.toolbarMode === "always", "toolbar should follow its explicit mode");

  const hook = readFileSync("src/ui/useChromeVisibility.ts", "utf8");
  const policySource = readFileSync("src/ui/chrome-policy.ts", "utf8");
  assertValue(
    !hook.includes("chrome_mode") && !policySource.includes("ChromeMode"),
    "the settings interface mode still feeds application-shell visibility",
  );
});

testCase("settings interface mode no longer styles or gates application chrome", () => {
  const css = readFileSync("src/styles/app.css", "utf8");
  const app = readFileSync("src/App.tsx", "utf8");
  assertValue(
    !css.includes("data-chrome-mode"),
    "application chrome still has mode-dependent CSS",
  );
  assertValue(
    !app.includes("chromeMode") && !app.includes("data-chrome-mode"),
    "application shell still reads the settings interface mode",
  );
  assertValue(
    app.includes("showDock={extensionsEnabled}") &&
      app.includes("{docs.length >= 2 && ("),
    "dock or tab visibility is still restricted by the settings interface mode",
  );
});

testCase("settings interface mode reduces secondary Preferences pages", () => {
  const pane = readFileSync("src/ui/settings/panes/AppearancePane.tsx", "utf8");
  assertValue(
    pane.includes('t("Settings interface mode")') &&
      pane.includes("does not change the menu bar, sidebar, tabs, dock, status bar, toolbar"),
    "the setting is not described as settings-only",
  );
  const standard = visibleSettingsSections("standard", {
    extensionsEnabled: true,
    developerMode: false,
  });
  assertValue(standard.includes("advanced"), "standard should expose advanced settings");
  assertValue(standard.includes("shortcuts"), "standard should expose shortcuts");

  const simplified = visibleSettingsSections("simplified", {
    extensionsEnabled: true,
    developerMode: false,
  });
  assertValue(!simplified.includes("shortcuts"), "simplified should hide shortcuts");
  assertValue(!simplified.includes("advanced"), "simplified should hide advanced settings");
  assertValue(simplified.includes("filesOutput"), "simplified should keep file settings");

  const minimal = visibleSettingsSections("minimal", {
    extensionsEnabled: true,
    developerMode: false,
  });
  assertValue(
    minimal.join(",") === "general,editing,appearance",
    `minimal should keep only core pages: ${minimal.join(",")}`,
  );
});

testCase("settings interface mode radios align with the shared control column", () => {
  const pane = readFileSync("src/ui/settings/panes/AppearancePane.tsx", "utf8");
  const css = readFileSync("src/styles/settings.css", "utf8");
  const start = pane.indexOf('t("Settings interface mode")');
  const end = pane.indexOf('title={t("Accent color")}', start);
  const group = start >= 0 && end > start ? pane.slice(start, end) : "";
  assertValue(
    group.includes("<SettingRow>") && !group.includes('layout="stacked"'),
    "the settings interface mode radios are still detached from the control column",
  );
  const page = /\.settings-page\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  assertValue(
    page.includes("margin-inline: auto;"),
    "the settings page column remains pinned to the left in a full window",
  );
});

testCase("developer mode keeps its settings page reachable in reduced modes", () => {
  for (const mode of ["simplified", "minimal"] as const) {
    assertValue(
      visibleSettingsSections(mode, {
        extensionsEnabled: true,
        developerMode: true,
      }).includes("advanced"),
      `${mode} hides the developer mode switch while it is enabled`,
    );
  }
});

if (fail > 0) process.exit(1);
console.log(`\n${pass} passed, ${fail} failed`);
