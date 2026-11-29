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

testCase("Typora is registered as a bundled interface style", () => {
  check(read("src/bridge/types.ts").includes('"adwaita" | "typora"'), "frontend style type");
  check(read("src-tauri/src/ui_styles.rs").includes('["adwaita", "typora"]'), "backend discovery");
  check(read("src/ui/settings/panes/AppearancePane.tsx").includes('"typora"'), "appearance picker");
  check(read("src/styles/theme.css").includes('@import "./theme/typora.css"'), "stylesheet import");
});

testCase("Typora interface theme covers light and dark without touching document CSS", () => {
  const css = read("src/styles/theme/typora.css");
  check(css.includes('[data-ui-style="typora"][data-ui-mode="light"]'), "light palette");
  check(css.includes('[data-ui-style="typora"][data-ui-mode="dark"]'), "dark palette");
  check(css.includes("--switch-on: var(--accent);"), "accent-driven switches");
  check(css.includes("--tabbar-height: 30px;"), "compact tab strip");
  check(!css.includes(".ProseMirror"), "interface theme styles document content");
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
