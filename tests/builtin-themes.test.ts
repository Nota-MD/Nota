import { readFileSync } from "node:fs";
import { join } from "node:path";

import { documentThemeLooksDark } from "../src/styles/theme-contrast";

let passed = 0;
let failed = 0;

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function check(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

function testCase(name: string, run: () => void): void {
  try {
    run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}`);
    console.log(`  ${error instanceof Error ? error.message : String(error)}`);
  }
}

testCase("Typora is not bundled as an interface style", () => {
  check(!read("src/bridge/types.ts").includes('"typora"'), "frontend style type still bundles Typora");
  check(!read("src-tauri/src/ui_styles.rs").includes('"typora"'), "backend discovery still bundles Typora");
  check(!read("src/ui/settings/panes/AppearancePane.tsx").includes('"typora"'), "appearance picker still bundles Typora");
  check(!read("src/styles/theme.css").includes('@import "./theme/typora.css"'), "Typora stylesheet is still imported");
});

testCase("macOS and Windows 11 interface styles are bundled", () => {
  const backend = read("src-tauri/src/ui_styles.rs");
  const types = read("src/bridge/types.ts");
  const picker = read("src/ui/settings/panes/AppearancePane.tsx");
  for (const id of ["macos", "windows"]) {
    check(backend.includes(`"${id}"`), `${id} backend`);
    check(types.includes(`"${id}"`), `${id} frontend type`);
    check(picker.includes(`${id}: {`), `${id} picker`);
  }
});

testCase("macOS follows the macbetter system-theme scale", () => {
  const shape = read("src/styles/theme/shape.css");
  const color = read("src/styles/theme/color.css");
  const extras = read("src/styles/theme/extras.css");
  const macShape = /\[data-ui-style="macos"\]\s*\{([\s\S]*?)\n\}/.exec(shape)?.[1] ?? "";
  const macColors =
    color.match(/\[data-ui-style="macos"\]\[data-ui-mode="(?:light|dark)"\][\s\S]*?\n\}/g) ?? [];

  check(macShape.includes("--control-height: 28px"), "macOS desktop controls should be 28px");
  check(macShape.includes("--radius-sm: 6px"), "macOS small radius should be 6px");
  check(macShape.includes("--radius: 8px"), "macOS control radius should be 8px");
  check(macShape.includes("--radius-lg: 12px"), "macOS group radius should be 12px");
  check(macShape.includes("--material-blur: 28px"), "macOS material blur should be 28px");
  check(macShape.includes("--material-saturate: 180%"), "macOS material saturation should be 180%");
  check(macColors.length >= 2, "macOS light and dark palettes are incomplete");
  check(macColors.some((block) => block.includes("--bg: #f2f2f7")), "macOS light canvas is not system gray");
  check(macColors.some((block) => block.includes("--bg: #1c1c1e")), "macOS dark canvas is not system black");
  check(extras.includes("-webkit-font-smoothing: antialiased"), "macOS text smoothing is missing");
  check(
    extras.includes("line-height: calc(var(--control-height) - 2px)"),
    "macOS single-line fields are not optically centered",
  );
  check(
    /\[data-ui-style="macos"\] :is\(\.menu-popup, \.menu-sub\)[\s\S]*?border-radius: 12px/.test(extras),
    "macOS menus do not use the 12px system radius",
  );
  check(macShape.includes("--btn-font-weight: 510"), "macOS buttons should use the SF Pro 510 weight");
  check(macShape.includes("--window-radius: 16px"), "macOS windows should use the 16px system radius");
  const macLight = macColors.find((block) => block.includes("--bg: #f2f2f7")) ?? "";
  const macDark = macColors.find((block) => block.includes("--bg: #1c1c1e")) ?? "";
  check(
    macLight.includes("--material-bg: rgba(240, 240, 240, 0.97)"),
    "macOS light menu material does not follow Puppertino",
  );
  check(
    macDark.includes("--material-bg: rgba(58, 58, 62, 0.97)"),
    "macOS dark menu material does not follow Puppertino",
  );
  check(
    macLight.includes("--focus-ring-color: rgba(0, 136, 255, 0.5)"),
    "macOS light focus ring does not follow Puppertino",
  );
  check(
    extras.includes("Puppertino 2.0 macOS 27-derived"),
    "macOS theme lost its Puppertino material layer",
  );
  check(
    extras.includes("box-shadow: 0 0 0 var(--focus-ring-width) var(--focus-ring-color)"),
    "macOS controls lost the outer focus band",
  );
  check(extras.includes("border-radius: 7px"), "macOS scrollbar thumb does not use the capsule shape");
});

testCase("GitHub light and dark document themes are bundled", () => {
  const backend = read("src-tauri/src/themes.rs");
  const startup = read("src/ui/useStartup.ts");
  for (const id of ["github", "github-dark"]) {
    check(backend.includes(`id: "${id}"`), `${id} backend entry`);
    check(startup.includes(`id: "${id}"`), `${id} first-frame fallback`);
  }
});

testCase("GitHub document theme has complete light, dark and code palettes", () => {
  const root = join(process.cwd(), "src/styles/themes/github");
  const light = read(join(root, "theme.css"));
  const dark = read(join(root, "dark.css"));
  for (const token of [
    "--doc-bg",
    "--doc-fg",
    "--doc-line-height",
    "--code-comment",
    "--code-keyword",
    "--code-string",
    "--code-number",
    "--code-function",
    "--code-attr",
    "--code-tag",
  ]) {
    check(light.includes(`${token}:`), `missing ${token}`);
  }
  check(light.includes("background: var(--github-inline-code);"), "inline code surface");
  check(light.includes("border-left: 0.25em solid var(--border-strong);"), "quote rule");
  check(dark.includes("--doc-bg: #0d1117;"), "dark background");
  check(dark.includes("--link: #4493f8;"), "dark link color");
  check(!documentThemeLooksDark(light), "GitHub light incorrectly detected as dark");
  check(documentThemeLooksDark(`${light}\n${dark}`), "GitHub dark not detected");
});

if (failed > 0) process.exit(1);
console.log(`\n${passed} passed, 0 failed`);
