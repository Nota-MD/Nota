import { readFileSync } from "node:fs";

import {
  SUPPORTED_BUILTIN_UI_STYLES,
  bundledUiStyle,
  filterPlatformCss,
  platformUiCssPlugin,
} from "../tools/platform-theme.mjs";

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

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const read = (path: string) => readFileSync(path, "utf8");
const styleSelector = (id: string) => `data-ui-style="${id}"`;

console.log("\n[Platform UI theme bundling]");

testCase("official builds select exactly one native style per target", () => {
  assert(bundledUiStyle("platform", "x86_64-unknown-linux-gnu") === "adwaita", "Linux must bundle Adwaita");
  assert(bundledUiStyle("platform", "x86_64-apple-darwin") === "macos", "macOS must bundle macOS");
  assert(bundledUiStyle("platform", "x86_64-pc-windows-msvc") === "windows", "Windows must bundle Windows 11");
  assert(bundledUiStyle("macos", "x86_64-unknown-linux-gnu") === "macos", "a concrete profile style must override the target default");
  assert(bundledUiStyle("cde", "x86_64-pc-windows-msvc") === "windows", "a custom theme must keep one native fallback style");
});

testCase("CSS filtering keeps only the selected style and generic rules", () => {
  const sample = `
    :root { --shared: 1; }
    [data-ui-style="adwaita"] { --style: adwaita; }
    [data-ui-style="macos"] { --style: macos; }
    [data-ui-style="windows"] { --style: windows; }
    @supports (backdrop-filter: blur(1px)) {
      [data-ui-style="macos"] .menu,
      [data-ui-style="windows"] .menu { color: red; }
      .generic { color: blue; }
    }
    @media (prefers-reduced-motion: reduce) {
      [data-ui-style="macos"] .button { transition: none; }
      .button { transition: none; }
    }
  `;
  const windows = filterPlatformCss(sample, "windows");
  assert(windows.includes("--shared: 1"), "generic root variables were removed");
  assert(windows.includes(styleSelector("windows")), "the selected Windows style was removed");
  assert(!windows.includes(styleSelector("adwaita")), "Adwaita leaked into a Windows build");
  assert(!windows.includes(styleSelector("macos")), "macOS leaked into a Windows build");
  assert(windows.includes(".generic"), "generic nested rules were removed");
  assert(windows.includes("@media (prefers-reduced-motion: reduce)"), "generic media rules were dropped");
});

testCase("source theme tables filter down to each platform style", () => {
  const files = [
    "src/styles/theme/shape.css",
    "src/styles/theme/color.css",
    "src/styles/theme/extras.css",
    "src/styles/tabs-status.css",
  ];
  for (const style of SUPPORTED_BUILTIN_UI_STYLES) {
    for (const file of files) {
      const source = read(file);
      const filtered = filterPlatformCss(source, style);
      for (const other of [
        ...SUPPORTED_BUILTIN_UI_STYLES,
        "ghub",
        "plasma",
        "typora",
        "windows10",
        "yaru",
      ]) {
        if (other === style) continue;
        assert(
          !filtered.includes(styleSelector(other)),
          `${file} kept ${other} in a ${style} build`,
        );
      }
    }
  }
});

testCase("the Vite plugin strips unused platform CSS and Adwaita font assets", () => {
  const windowsPlugin = platformUiCssPlugin("windows");
  const watched: string[] = [];
  const entry = windowsPlugin.transform.call(
    { addWatchFile: (path: string) => watched.push(path) },
    "",
    `${process.cwd()}/src/styles/theme.css`,
  );
  assert(entry && entry.code.includes('data-ui-style="windows"'), "theme entry did not keep Windows");
  assert(!entry.code.includes('data-ui-style="macos"'), "theme entry kept macOS");
  assert(!entry.code.includes('data-ui-style="adwaita"'), "theme entry kept Adwaita");
  assert(!entry.code.includes("menu-in-macos"), "theme entry kept a macOS-only keyframe");
  assert(watched.length === 3, "theme subtrees are not in Vite's watch set");

  const shapeId = "/tmp/repo/src/styles/theme/shape.css";
  const shape = windowsPlugin.transform(
    '[data-ui-style="adwaita"]{a:b}[data-ui-style="windows"]{c:d}',
    shapeId,
  );
  assert(shape && shape.code.includes('data-ui-style="windows"'), "Windows style was not retained");
  assert(!shape.code.includes('data-ui-style="adwaita"'), "the plugin did not remove Adwaita");

  const fontId = "/tmp/repo/src/styles/theme/adwaita-fonts.css";
  assert(
    windowsPlugin.transform("@font-face{font-family:'Adwaita Sans'}", fontId)?.code === "",
    "Windows still embeds the Adwaita font stylesheet",
  );
  const adwaitaPlugin = platformUiCssPlugin("adwaita");
  assert(
    adwaitaPlugin.transform("@font-face{font-family:'Adwaita Sans'}", fontId) === null,
    "the Adwaita build lost its bundled fonts",
  );
});

testCase("frontend, Rust, and distribution builds share the selected style", () => {
  const vite = read("vite.config.ts");
  const buildDist = read("tools/build-dist.mjs");
  const rustBuild = read("src-tauri/build.rs");
  const uiStyles = read("src-tauri/src/ui_styles.rs");
  const settings = read("src-tauri/src/settings/mod.rs");
  const appearance = read("src/ui/settings/panes/AppearancePane.tsx");

  assert(vite.includes("platformUiCssPlugin(bundledUiStyleId)"), "Vite does not filter platform CSS");
  assert(vite.includes("__NOTA_UI_STYLES__"), "Vite does not publish the compiled style list");
  assert(buildDist.includes("NOTA_UI_STYLE: bundledUiStyleId"), "Distribution builds do not pass the selected style");
  assert(rustBuild.includes("BUNDLED_UI_STYLES"), "Rust does not generate the packaged style list");
  assert(
    uiStyles.includes("SUPPORTED_BUILTIN_IDS") &&
      uiStyles.includes("crate::distribution_profile::BUNDLED_UI_STYLES"),
    "Rust discovery is not limited to the compiled style",
  );
  assert(
    settings.includes("is_retired_builtin") &&
      settings.includes("user_style_exists"),
    "existing settings can retain a style that the platform package omitted",
  );
  assert(
    appearance.includes("activeBundledUiStyles") &&
      appearance.includes("STYLE_ORDER"),
    "the settings fallback still advertises every platform style",
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
