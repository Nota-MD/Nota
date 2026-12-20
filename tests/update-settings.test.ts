/** Update settings and interactive notification contracts. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

function read(...paragraph: string[]): string {
  return readFileSync(join(...paragraph), "utf8");
}

console.log("\n[Update settings and notifications]");

testCase("update settings are persisted", () => {
  const rust = read("src-tauri", "src", "settings", "updates.rs");
  const types = read("src", "bridge", "types-settings.ts");
  const dialog = read("src", "ui", "settings", "SettingsDialog.tsx");
  const general = read("src", "ui", "settings", "panes", "GeneralPane.tsx");
  const command = read("src-tauri", "src", "commands", "settings.rs");
  assertValue(rust.includes("check_on_startup"), "Rust lacks the startup-check field");
  assertValue(rust.includes("notify_when_available"), "Rust lacks the update-notification field");
  assertValue(rust.includes("notification_position"), "Rust lacks the notification-position field");
  assertValue(rust.includes("release_channel"), "Rust lacks the release-channel field");
  assertValue(rust.includes("ReleaseChannel"), "Rust lacks the release-channel type");
  assertValue(types.includes("export interface UpdateSettings"), "the frontend lacks update-settings types");
  assertValue(!dialog.includes('| "updates"'), "the settings sidebar still has a standalone Updates page");
  assertValue(!dialog.includes("<UpdatePane"), "the standalone Updates page is still wired");
  assertValue(general.includes('title={t("Updates")}'), "the General page lacks the updates group");
  assertValue(general.includes('label={t("Release channel")}'), "General lacks the release-channel selector");
  assertValue(
    general.includes('{ value: "stable", label: t("Stable") }') &&
      general.includes('{ value: "prerelease", label: t("Prerelease") }'),
    "General does not expose both release channels",
  );
  assertValue(
    general.includes("<SoftwareUpdatePane autoCheck={false} />"),
    "the General page lacks the manual update action",
  );
  assertValue(
    command.includes("*current = next.clone();") &&
      command.indexOf("*current = next.clone();") < command.indexOf("current.save()"),
    "saving settings does not publish the new settings object to shared state",
  );
});

testCase("notification toggle depends on startup checks", () => {
  const general = read("src", "ui", "settings", "panes", "GeneralPane.tsx");
  assertValue(
    general.includes("disabled={!settings.updates.check_on_startup}"),
    "the notification switch is not dependent on startup checks",
  );
  assertValue(!general.includes('title={t("License")}'), "the General page still duplicates the license group");
});

testCase("notifications support position and actions", () => {
  const general = read("src", "ui", "settings", "panes", "GeneralPane.tsx");
  const toasts = read("src", "ui", "Toasts.tsx");
  const css = read("src", "styles", "toast.css");
  assertValue(general.includes('label={t("Notification position")}'), "notification position is missing from General");
  assertValue(toasts.includes("data-position"), "notification container has no position attribute");
  assertValue(toasts.includes("ToastAction"), "notifications have no action type");
  assertValue(toasts.includes("toast-action"), "notifications have no action button");
  assertValue(css.includes('[data-position="top-center"]'), "top-centered notification styles are missing");
});

testCase("startup checks run once after settings load", () => {
  const hook = read("src", "ui", "useUpdateNotifications.ts");
  assertValue(hook.includes("started.current"), "duplicate startup checks are not prevented");
  assertValue(hook.includes("check_on_startup"), "the startup-check switch is not read");
  assertValue(hook.includes("notify_when_available"), "the notification switch is not read");
});

testCase("review update opens About directly on Software Update", () => {
  const app = read("src", "App.tsx");
  const hook = read("src", "ui", "useUpdateNotifications.ts");
  const dialogs = read("src", "ui", "useDialogs.ts");
  const dialogHost = read("src", "ui", "AppDialogs.tsx");
  const about = read("src", "ui", "AboutDialog.tsx");
  const aboutWindow = read("src", "ui", "AboutWindow.tsx");
  assertValue(
    app.includes('dialog.openAbout("softwareUpdate")') &&
      app.includes("enabled: !settingsOnly && !aboutOnly") &&
      app.includes("useUpdateNotifications({"),
    "the update notification does not open the requested About page",
  );
  assertValue(
    hook.includes('label: t("Review Update")') && hook.includes("onClick: openUpdatePage"),
    "the update toast action is not connected to page navigation",
  );
  assertValue(
    dialogs.includes("aboutPage: AboutPage") &&
      dialogs.includes("openAbout: (page?: AboutPage) => void"),
    "dialog state cannot retain an About page",
  );
  assertValue(
    dialogHost.includes('key={aboutPage ?? "home"}') &&
      dialogHost.includes("initialPage={aboutPage}"),
    "the embedded About dialog ignores the requested page",
  );
  assertValue(
    about.includes("useState<AboutPage>(initialPage)") &&
      dialogs.includes('value === "softwareUpdate"'),
    "the About dialog cannot parse and open the Software Update page directly",
  );
  assertValue(
    aboutWindow.includes('window.location.search') && aboutWindow.includes("initialPage={aboutPageFromParam"),
    "the standalone About window loses the requested page",
  );
});

testCase("app language command matches the frontend bridge", () => {
  const command = read("src-tauri", "src", "commands", "settings.rs");
  const bridge = read("src", "bridge", "ipc.ts");
  assertValue(bridge.includes('invoke<AppLang>("nota_app_lang")'), "the frontend language command changed");
  assertValue(
    command.includes('#[tauri::command(rename = "nota_app_lang")]'),
    "the backend language command does not match the frontend command",
  );
});

testCase("the menu bar renderer setting switches between Nota and the native menu", () => {
  const rust = read("src-tauri", "src", "settings", "appearance.rs");
  const types = read("src", "bridge", "types-settings.ts");
  const pane = read("src", "ui", "settings", "panes", "AppearancePane.tsx");
  const app = read("src", "App.tsx");
  const hooks = read("src", "ui", "useMenus.ts");
  assertValue(rust.includes("MenuBarRenderer"), "Rust lacks the menu renderer enum");
  assertValue(rust.includes("menu_renderer: MenuBarRenderer::Nota"), "the menu default is not Nota");
  assertValue(types.includes('export type MenuBarRenderer = "nota" | "system"'), "frontend renderer type is wrong");
  assertValue(pane.includes('label={t("Menu bar rendering")}'), "Appearance no longer exposes the native menu choice");
  assertValue(
    app.includes('const configuredMenuRenderer = settings?.appearance.menu_renderer ?? "nota";'),
    "the app does not honor the saved menu renderer",
  );
  assertValue(hooks.includes('menuRenderer === "system"'), "the menu hook ignores the renderer setting");
  assertValue(hooks.includes("nativeMenuSignature"), "the native menu has no stable signature and can flicker");
  assertValue(hooks.includes("appliedNativeMenu"), "the native menu does not skip duplicate applications");
  assertValue(hooks.includes("window.setTimeout"), "native menu changes are not coalesced into one frame");
});

testCase("maximized and fullscreen never force the Nota menu", () => {
  const rust = read("src-tauri", "src", "settings", "appearance.rs");
  const types = read("src", "bridge", "types-settings.ts");
  const pane = read("src", "ui", "settings", "panes", "AppearancePane.tsx");
  const immersive = read("src", "ui", "useImmersive.ts");
  const hooks = read("src", "ui", "useMenus.ts");
  const app = read("src", "App.tsx");
  const appCss = read("src", "styles", "app.css");
  assertValue(
    !rust.includes("pub force_nota_menu_when_expanded"),
    "Rust still has the removed expanded-window menu fallback",
  );
  assertValue(
    !types.includes("force_nota_menu_when_expanded"),
    "frontend settings still have the removed expanded-window menu fallback",
  );
  assertValue(
    !pane.includes("Force Nota menu when maximized or full screen"),
    "Appearance still shows the removed expanded-window menu fallback switch",
  );
  assertValue(!immersive.includes("isMaximized()"), "maximized state is still read without a consumer");
  assertValue(!hooks.includes("effectiveMenuRenderer"), "a menu-renderer override still exists");
  assertValue(hooks.includes("zenChromeActive"), "full screen no longer controls zen chrome");
  assertValue(
    !app.includes("expandedWindow") && !app.includes("maximized || fullscreen"),
    "window expansion is still connected to the menu renderer",
  );
  assertValue(app.includes("zenChromeActive"), "zen chrome is not connected to the shell");
  assertValue(
    appCss.includes(".app[data-zen=\"true\"] .zen-top:hover .toolbar"),
    "reaching the top edge does not reveal the custom toolbar in fullscreen",
  );
});

testCase("Settings uses one shared presentation and keeps legacy fields readable", () => {
  const rust = read("src-tauri", "src", "settings", "appearance.rs");
  const types = read("src", "bridge", "types-settings.ts");
  const pane = read("src", "ui", "settings", "panes", "AppearancePane.tsx");
  const dialog = read("src", "ui", "settings", "SettingsDialog.tsx");
  const app = read("src", "App.tsx");
  const windowHook = read("src", "ui", "useSettingsWindow.ts");
  const css = read("src", "styles", "settings.css");
  const windowCommand = read("src-tauri", "src", "commands", "window.rs");
  assertValue(rust.includes("SettingsWindowStyle"), "Rust lacks the settings presentation enum");
  assertValue(
    rust.includes("settings_window_style: SettingsWindowStyle::Embedded"),
    "Settings does not default to the embedded card",
  );
  assertValue(
    types.includes('export type SettingsWindowStyle = "full" | "embedded" | "external"'),
    "frontend settings lack all three presentations",
  );
  for (const label of ["Full window", "Embedded card", "Separate window"]) {
    assertValue(pane.includes(`t("${label}")`), `Appearance does not expose ${label}`);
  }
  assertValue(
    dialog.includes('settings.appearance.settings_window_style === "full"'),
    "the settings dialog ignores the saved presentation style",
  );
  assertValue(
    dialog.includes("const [openingWindowStyle] = useState") &&
      dialog.includes("openingWindowStyle === \"full\" ? \"full\" : \"embedded\""),
    "the settings dialog does not keep its opening presentation for the current session",
  );
  assertValue(
    dialog.includes("standalone"),
    "Settings has no standalone mode",
  );
  assertValue(
    !app.includes('settings.appearance.settings_window_style !== "external"'),
    "changing the Preferences presentation closes or rebuilds the open dialog",
  );
  assertValue(
    windowHook.includes('next && !open && style === "external"'),
    "an already-open Preferences surface can still spawn a second window",
  );
  assertValue(css.includes('.settings-shell[data-settings-window-style="full"]'), "full-window styles are missing");
  assertValue(windowCommand.includes("nota_window_open_settings"), "the standalone Settings command is missing");
  assertValue(
    windowCommand.includes("window_host::launch_settings(std::process::id())"),
    "standalone Settings is not bound to the current editor",
  );
  assertValue(
    !windowCommand.includes("create_settings_window"),
    "Windows still creates the settings WebView in the main process",
  );
  assertValue(windowCommand.includes("nota_window_open_about"), "About does not reuse the utility window path");
  assertValue(windowCommand.includes("nota_window_prepare_about"), "About has no prewarm path");
  assertValue(
    read("src-tauri", "src", "window_host.rs").includes(
      'Self::Settings => "windows/settings.html"',
    ),
    "the shared window host has no Settings page entry",
  );
  assertValue(
    read("src-tauri", "src", "lib.rs").includes('window.label() == "about"'),
    "closing About still destroys instead of hiding for reuse",
  );
  assertValue(
    dialog.includes("{!standalone && <DialogClose"),
    "standalone Settings still shows a duplicate inline close button",
  );
  assertValue(
    read("src", "ui", "AboutDialog.tsx").includes("{!standalone && ("),
    "standalone About still shows a duplicate inline close button",
  );
});

testCase("source mode keeps monospace and configurable line overflow", () => {
  const css = read("node_modules", "@nota-md", "core", "src", "styles", "editor.css");
  const source = read("node_modules", "@nota-md", "core", "src", "editor", "source.ts");
  const pane = read("src", "ui", "settings", "panes", "EditorPane.tsx");
  const types = read("src", "bridge", "types-settings.ts");
  assertValue(
    /\.editor-pane-source \.editor-mount \.cm-scroller[\s\S]*?font-family:\s*var\(--font-mono\),\s*var\(--font-cjk-ui\)\s*!important/s.test(
      css,
    ),
    "source mode can still lose its monospace or CJK fallback",
  );
  assertValue(
    source.includes("sourceOverflowCompartment") &&
      source.includes('overflow === "wrap" ? EditorView.lineWrapping : []'),
    "source wrapping is not a live CodeMirror compartment",
  );
  assertValue(
    /\.editor-pane-source \.editor-mount \.cm-scroller\s*\{[^}]*overflow-x:\s*hidden\s*!important/s.test(css) &&
      /\.cm-editor\.nota-source-horizontal \.cm-scroller\s*\{[^}]*overflow-x:\s*auto\s*!important/s.test(
      css,
    ),
    "source mode cannot switch between wrapped and horizontal overflow",
  );
  assertValue(
    /\.cm-content\.cm-lineWrapping\s*\{[^}]*flex:\s*1 1 auto;[^}]*width:\s*auto;/s.test(
      css,
    ),
    "the wrapping class is overridden by the source content's flex-shrink rule",
  );
  assertValue(types.includes('export type SourceOverflow = "wrap" | "horizontal"'), "frontend lacks source overflow settings");
  assertValue(pane.includes('t("Wrap long lines downward")'), "Editor settings lack downward wrapping");
  assertValue(pane.includes('t("Allow horizontal scrolling")'), "Editor settings lack horizontal scrolling");
  assertValue(
    /\.editor-pane-source \.editor-mount \.cm-content\s*\{[^}]*font-synthesis:\s*weight style\s*!important/s.test(
      css,
    ),
    "source-mode bold text cannot synthesize a missing bold face",
  );
});

testCase("preset exporter arguments are editable and the template picker is custom", () => {
  const pane = read("src", "ui", "settings", "panes", "ExportPane.tsx");
  const rust = read("src-tauri", "src", "settings", "export.rs");
  assertValue(rust.includes("pub base_args: String"), "custom exporters lack editable base arguments");
  assertValue(pane.includes("currentCustom.base_args"), "preset exporter arguments are not editable");
  assertValue(!pane.includes("<select"), "adding from a template still uses a native select");
  assertValue(pane.includes("<Select"), "adding from a template does not use the custom select");
  const colorPicker = read("src", "ui", "settings", "ColorPicker.tsx");
  const controls = read("src", "styles", "settings-controls.css");
  assertValue(
    colorPicker.includes('className="stg-input"') &&
      /\.stg-input\s*\{[^}]*color:\s*var\(--fg\)/s.test(controls),
    "accent hex values do not use the settings foreground color",
  );
});

testCase("Adwaita control, switch and surface sizes match the design", () => {
  const shape = read("src", "styles", "theme", "shape.css");
  const color = read("src", "styles", "theme", "color.css");
  for (const token of [
    "--control-height: 34px",
    "--switch-w: 48px",
    "--switch-h: 26px",
    "--switch-knob: 22px",
    "--radius-lg: 12px",
    "--radius-sm: 6px",
  ]) {
    assertValue(shape.includes(token), `Adwaita design token is missing: ${token}`);
  }
  assertValue(color.includes("--accent: #1c71d8"), "Adwaita light accent is not #1c71d8");
  assertValue(color.includes("--sidebar-surface: #28282c"), "Adwaita dark sidebar surface is wrong");
  assertValue(color.includes("--settings-window-bg: #242424"), "Adwaita dark Settings background is wrong");
});

testCase("Yaru dark and system windows share one orange accent", () => {
  const color = read("src", "styles", "theme", "color.css");
  const controls = read("src", "styles", "settings-controls.css");
  const yaruDark = color.slice(
    color.indexOf('[data-ui-style="yaru"][data-ui-mode="dark"]'),
    color.length,
  );
  assertValue(yaruDark.includes("--accent: #e95420"), "Yaru dark accent is not the system orange");
  assertValue(yaruDark.includes("--radio-on: #e95420"), "Yaru dark radios use another orange");
  assertValue(
    controls.includes('.stg-radio-item input[type="radio"]:checked') &&
      controls.includes("radial-gradient"),
    "radio controls still use WebKitGTK rendering and can split their rings",
  );
});

if (fail > 0) {
  console.error(`\n${fail} failed`);
  process.exitCode = 1;
} else {
  console.log(`\n${pass} passed, 0 failed`);
}
