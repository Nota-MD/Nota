import { readFileSync } from "node:fs";

import {
  resolveChromePolicy,
  visibilityPatchLeavesMode,
} from "../src/ui/chrome-policy";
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

testCase("standard mode keeps the individual visibility settings", () => {
  const policy = resolveChromePolicy("standard", base);
  assertValue(!policy.statusBarOpen, "standard status bar should follow settings");
  assertValue(!policy.menuBarOpen, "standard menu bar should follow settings");
  assertValue(policy.toolbarMode === "always", "standard toolbar should follow settings");
  assertValue(!policy.compactStatusBar, "standard status bar is not compact");
});

testCase("simplified mode keeps navigation and compacts the status bar", () => {
  const policy = resolveChromePolicy("simplified", base);
  assertValue(policy.statusBarOpen, "simplified should keep the status bar");
  assertValue(policy.menuBarOpen, "simplified should keep the menu bar");
  assertValue(policy.toolbarMode === "hover", "simplified should use the hover toolbar");
  assertValue(policy.compactStatusBar, "simplified status bar should be compact");
});

testCase("minimal mode hides the status bar and formatting toolbar", () => {
  const policy = resolveChromePolicy("minimal", base);
  assertValue(!policy.statusBarOpen, "minimal should hide the status bar");
  assertValue(policy.menuBarOpen, "minimal keeps the menu mounted for top-edge reveal");
  assertValue(policy.toolbarMode === "never", "minimal should hide the formatting toolbar");
  assertValue(!policy.compactStatusBar, "minimal has no compact status bar");
});

testCase("explicit visibility commands return an overridden mode to standard", () => {
  assertValue(
    visibilityPatchLeavesMode("minimal", { show_status_bar: false }),
    "minimal status-bar command should restore standard mode",
  );
  assertValue(
    visibilityPatchLeavesMode("simplified", { toolbar: "always" }),
    "simplified toolbar command should restore standard mode",
  );
  assertValue(
    visibilityPatchLeavesMode("simplified", { show_menu_bar: false }),
    "simplified menu command should restore standard mode",
  );
  assertValue(
    !visibilityPatchLeavesMode("standard", { show_status_bar: false }),
    "standard mode should keep explicit visibility in standard mode",
  );
  assertValue(
    !visibilityPatchLeavesMode("minimal", { reading_speed: 500 }),
    "unrelated appearance changes must not leave minimal mode",
  );
});

testCase("minimal mode reveals the shared menu at the top edge", () => {
  const css = readFileSync("src/styles/app.css", "utf8");
  assertValue(
    /\.app\[data-chrome-mode="minimal"\] \.zen-top\s*\{[\s\S]*?position:\s*absolute/.test(css),
    "minimal mode does not remove the top bar from the layout",
  );
  assertValue(
    css.includes('.app[data-chrome-mode="minimal"] .zen-top:hover .toolbar'),
    "minimal mode has no top-edge hover reveal",
  );
  assertValue(
    css.includes('.app[data-chrome-mode="minimal"] .zen-top:focus-within .toolbar'),
    "minimal mode has no keyboard-focus reveal",
  );
});

testCase("interface mode reduces secondary Preferences pages", () => {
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
