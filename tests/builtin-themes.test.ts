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
