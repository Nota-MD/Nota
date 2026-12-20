import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
let failed = 0;

function read(...parts: string[]): string {
  return readFileSync(join(...parts), "utf8");
}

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

console.log("\n[Native platform regressions]");

testCase("Windows source mode keeps a nonzero unbounded wrapping content width", () => {
  const css = read("node_modules", "@nota-md", "core", "src", "styles", "editor.css");
  const block =
    /\.editor-pane-source \.editor-mount \.cm-content\.cm-lineWrapping\s*\{([\s\S]*?)\n\}/.exec(
      css,
    )?.[1] ?? "";
  equal(block.includes("width: auto;"), true, "wrapping content width");
  equal(/(?:^|\n)\s*width:\s*0;/.test(block), false, "zero width still present");
  equal(
    block.includes("max-width: none;"),
    true,
    "unbounded source width",
  );
});


testCase("Windows CJK fallback stays sans instead of Songti", () => {
  const base = read("node_modules", "@nota-md", "core", "src", "styles", "theme", "base.css");
  const latex = read("src", "styles", "themes", "latex.css");
  const typography = read("src", "styles", "doc-typography.ts");
  equal(
    base.includes('"Songti SC", "Microsoft YaHei", "SimHei", sans-serif;'),
    true,
    "default document font still falls through to generic serif",
  );
  equal(latex.includes('"SimSun"'), false, "LaTeX theme still names SimSun");
  equal(
    typography.includes('"Microsoft YaHei", "SimHei", sans-serif'),
    true,
    "sans document font does not carry the Windows CJK fallback",
  );
});

testCase("settings and about windows are not restored at startup", () => {
  const startup = read("src", "ui", "useStartup.ts");
  equal(startup.includes("session?.windows?.settings"), false, "settings restore");
  equal(startup.includes("session?.windows?.about"), false, "about restore");
});

testCase("selected opaque nodes fall back to Markdown for Ctrl+C", () => {
  const create = read("node_modules", "@nota-md", "core", "src", "editor", "create.ts");
  equal(create.includes("NodeSelection"), true, "node selection import");
  equal(create.includes("ctx.get(serializerCtx)(sel.node)"), true, "node serializer fallback");
  equal(create.includes('return { text: markdown, html: dom.innerHTML };'), true, "clipboard payload");
});

testCase("language store exposes a changing snapshot for dev translations", () => {
  const store = read("src", "i18n", "index.ts");
  equal(store.includes("let revision = 0"), true, "revision");
  equal(store.includes("useSyncExternalStore(subscribeRead, () => revision"), true, "hook snapshot");
});

testCase("Windows print uses the WebView2 system print window", () => {
  const backend = read("src-tauri", "src", "commands", "print.rs");
  const preview = read("src-tauri", "src", "print_preview.rs");
  equal(backend.includes('"native-preview"'), true, "native preview backend");
  equal(preview.includes("WebviewWindowBuilder"), true, "WebView2 print window");
  equal(preview.includes("ShowPrintUI"), true, "system print UI");
  equal(preview.includes("COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM"), true, "system dialog");
  equal(preview.includes("msedge.exe"), false, "must not launch Edge");
});

testCase("official distributions choose platform interface defaults", () => {
  const settings = read("src-tauri", "src", "settings", "mod.rs");
  const appearance = read("src-tauri", "src", "settings", "appearance.rs");
  equal(settings.includes('cfg!(target_os = "macos")'), true, "macOS interface default");
  equal(settings.includes('cfg!(target_os = "windows")'), true, "Windows interface default");
  equal(settings.includes('"macos"'), true, "macOS style");
  equal(settings.includes('"windows"'), true, "Windows style");
  equal(
    appearance.includes("menu_renderer: MenuBarRenderer::Nota"),
    true,
    "platform style defaults must not silently change the menu renderer",
  );
});

testCase("macOS titlebar follows document and utility window themes", () => {
  const window = read("src-tauri", "src", "commands", "window.rs");
  const hook = read("src", "ui", "useNativeTitlebarColor.ts");
  const app = read("src", "App.tsx");
  const settings = read("src", "ui", "SettingsWindow.tsx");
  equal(window.includes("nota_window_set_titlebar_color"), true, "titlebar command");
  equal(window.includes("set_background_color"), true, "native window color");
  equal(hook.includes('source === "document" ? "--doc-bg" : "--bg"'), true, "theme source");
  equal(
    app.includes('settingsWindow.open || settingsOnly ? "ui" : "document"'),
    true,
    "editor and embedded settings titlebar",
  );
  equal(settings.includes('useNativeTitlebarColor(\n    "ui"'), true, "settings titlebar");
});

testCase("macOS print has dedicated support and icon compositing stays generic", () => {
  const print = read("src-tauri", "src", "commands", "print.rs");
  const icons = read("src", "styles", "icons.css");
  const vite = read("vite.config.ts");
  const pluginIcon = read("src", "assets", "icons", "nota-plugin-symbolic.svg");
  equal(print.includes('cfg!(target_os = "macos")'), true, "macOS print support");
  equal(
    icons.includes('data-platform="macos"'),
    false,
    "icon rendering still has a macOS-only branch",
  );
  equal(icons.includes("isolation: isolate"), true, "masked icons lack isolated compositing");
  equal(
    vite.includes("assetsInlineLimit") && vite.includes("/src/assets/icons/"),
    true,
    "icon SVGs are still inlined into CSS custom properties",
  );
  equal(pluginIcon.includes("<path"), true, "extension icon has no drawable path");
  equal(/d="[^"]*A\d/.test(pluginIcon), false, "extension icon returned to arc commands");
  const colors = read("src", "styles", "theme", "color.css");
  const toast = read("src", "styles", "toast.css");
  equal(colors.includes("--danger: #ff3b30"), true, "macOS light danger color");
  equal(colors.includes("--danger: #ff453a"), true, "macOS dark danger color");
  equal(
    /\.btn-primary:disabled,[\s\S]*?\.btn-danger:disabled\s*\{[^}]*color:\s*var\(--fg-faint\)/s.test(
      toast,
    ),
    true,
    "disabled primary/danger labels",
  );
});

testCase("Settings opens in a compact default window", () => {
  const host = read("src-tauri", "src", "window_host.rs");
  const size = /Self::Settings\s*=>\s*\(([\d.]+),\s*([\d.]+)\)/.exec(host);
  equal(Boolean(size), true, "Settings window size is missing");
  const width = Number(size?.[1]);
  const height = Number(size?.[2]);
  equal(width <= 900, true, `Settings window is too wide: ${width}`);
  equal(height <= 640, true, `Settings window is too tall: ${height}`);

  const css = read("src", "styles", "settings.css");
  const shell = /\.settings-shell\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const embeddedWidth = /width:\s*min\((\d+)px,\s*94vw\)/.exec(shell)?.[1];
  const embeddedHeight = /height:\s*min\((\d+)px,\s*88vh\)/.exec(shell)?.[1];
  equal(Number(embeddedWidth) <= 900, true, `embedded Settings card is too wide: ${embeddedWidth}`);
  equal(Number(embeddedHeight) <= 640, true, `embedded Settings card is too tall: ${embeddedHeight}`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
