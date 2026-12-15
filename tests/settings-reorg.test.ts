/** Settings information architecture and developer-mode contracts. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    fail++;
    console.log(`  ✘ ${name}`);
    console.log(`      ${e instanceof Error ? e.message : String(e)}`);
  }
}

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

function read(...paragraph: string[]): string {
  return readFileSync(join(...paragraph), "utf8");
}

console.log("\n[Settings organization]");

testCase("settings pages group related panes into seven entries", () => {
  const dialog = read("src", "ui", "settings", "SettingsDialog.tsx");
  const extensions = read("src", "ui", "settings", "panes", "ExtensionsPane.tsx");
  const policy = read("src", "ui", "settings", "section-policy.ts");
  for (const id of ["general", "editing", "appearance", "filesOutput", "extensions", "shortcuts", "advanced"]) {
    assertValue(policy.includes(`| "${id}"`), `${id} page is missing`);
  }
  assertValue(dialog.includes('editing: t("Editing")'), "editing page has no label");
  assertValue(dialog.includes('filesOutput: t("Files & Output")'), "files/output page has no label");
  assertValue(dialog.includes('extensions: t("Extensions")'), "extensions page has no label");
  assertValue(extensions.includes("<PluginSettingsPane"), "extension settings are not wired into extension cards");
  assertValue(dialog.includes("<ExtensionsPane"), "extension management page is not wired");
  assertValue(dialog.includes("<EditorPane"), "editor settings are not wired into editing");
  assertValue(dialog.includes("<MarkdownPane"), "Markdown settings are not wired into editing");
  assertValue(dialog.includes("<AppearancePane"), "appearance settings are not wired");
  assertValue(dialog.includes("<DocThemePane"), "document themes are not wired into appearance");
  assertValue(dialog.includes("<FilesPane"), "file settings are not wired into files/output");
  assertValue(dialog.includes("<ImagePane"), "image settings are not wired into files/output");
  assertValue(dialog.includes("<ExportPane"), "export settings are not wired into files/output");
});

testCase("extensions use Chrome-style tabs, cards, toggles and in-card settings", () => {
  const extensions = read("src", "ui", "settings", "panes", "ExtensionsPane.tsx");
  const styles = read("src", "styles", "plugin-list.css");
  assertValue(
    extensions.includes('className="extension-manager-tabs"') &&
      extensions.includes('t("Updates")') &&
      extensions.includes('t("Trust management")'),
    "extension manager lacks top-level Updates and trust tabs",
  );
  assertValue(
    extensions.includes('className="extension-grid"') &&
      extensions.includes("<Toggle") &&
      extensions.includes("Extension settings") &&
      extensions.includes("setSettingsPluginId(plugin.id)"),
    "extension cards lack Chrome-style controls or a settings entry",
  );
  assertValue(
    styles.includes(".extension-grid") &&
      styles.includes(".extension-card") &&
      styles.includes(".extension-manager-tabs"),
    "extension manager card or tab styles are missing",
  );
});

testCase("trusted signer names are editable and omit dates or extension names", () => {
  const extensions = read("src", "ui", "settings", "panes", "ExtensionsPane.tsx");
  const plugins = read("src", "ui", "usePlugins.ts");
  const ipc = read("src", "bridge", "ipc.ts");
  const command = read("src-tauri", "src", "commands", "plugin.rs");
  const trust = read("src-tauri", "src", "plugin", "trust.rs");
  const install = read("src-tauri", "src", "plugin", "install.rs");
  assertValue(
    !extensions.includes("added_at") && !extensions.includes("Trusted on {0}"),
    "trust management still annotates trust time",
  );
  assertValue(
    extensions.includes("action.renameTrust") &&
      plugins.includes("api.plugin.renameTrust") &&
      ipc.includes("nota_plugin_trust_rename") &&
      command.includes("nota_plugin_trust_rename") &&
      trust.includes("pub fn rename("),
    "signer names are not user-editable end to end",
  );
  assertValue(
    install.includes('insert(&key_id, "", &work_need)'),
    "new trust records still copy the extension name into the signer label",
  );
  assertValue(
    plugins.includes("allowEmpty: true") &&
      read("src", "ui", "SettingsWindow.tsx").includes("allowEmpty: true") &&
      read("src", "ui", "PromptDialog.tsx").includes("!allowEmpty"),
    "a custom signer label cannot be cleared back to unnamed",
  );
});

testCase("numeric settings leave room for values and units", () => {
  const controls = read("src", "styles", "settings-controls.css");
  const input = /\.stg-input-num\s*\{([\s\S]*?)\n\}/.exec(controls)?.[1] ?? "";
  const unitInput =
    /\.stg-number \.stg-input-num\s*\{([\s\S]*?)\n\}/.exec(controls)?.[1] ?? "";
  assertValue(input.includes("width: 10ch"), "numeric inputs are too narrow for units");
  assertValue(unitInput.includes("padding-right: 27px"), "numeric units crowd the digits");
});

testCase("document typography omits the redundant scope disclaimer", () => {
  const pane = read("src", "ui", "settings", "panes", "DocThemePane.tsx");
  assertValue(
    !pane.includes("Scope of the four items above"),
    "document typography still renders the obsolete scope group",
  );
  assertValue(
    !pane.includes("Display only — the file is untouched"),
    "document typography still renders the redundant file-untouched copy",
  );
});

testCase("document typography keeps its four adjustments in one group", () => {
  const pane = read("src", "ui", "settings", "panes", "DocThemePane.tsx");
  assertValue(
    pane.includes('title={t("Document Typography")}'),
    "document typography has no shared settings group",
  );
  for (const label of [
    "Custom line height",
    "Custom paragraph spacing",
    "Custom body font",
    "Custom body font size",
  ]) {
    assertValue(pane.includes(`label={t("${label}")}`), `${label} row is missing`);
  }
  for (const oldTitle of ["Line height", "Paragraph spacing", "Body font", "Body font size"]) {
    assertValue(
      !pane.includes(`title={t("${oldTitle}")}`),
      `${oldTitle} still has its own settings group`,
    );
  }
});

testCase("standalone settings confirms destructive actions with Nota dialogs", () => {
  const window = read("src", "ui", "SettingsWindow.tsx");
  assertValue(!window.includes("window.confirm"), "standalone settings still opens the WebView confirm dialog");
  assertValue(window.includes("<ConfirmDialog"), "standalone settings has no in-app confirm dialog");
  assertValue(window.includes("askConfirm({"), "destructive actions do not use the shared confirmation path");
});

testCase("advanced settings stay reachable and developer tools are gated", () => {
  const dialog = read("src", "ui", "settings", "SettingsDialog.tsx");
  assertValue(dialog.includes("<AdvancedPane"), "the advanced settings page is not wired");
  assertValue(dialog.includes("debugMode={debugMode}"), "developer mode is not passed to advanced settings");
  const advanced = read("src", "ui", "settings", "panes", "AdvancedPane.tsx");
  assertValue(
    advanced.includes("debugMode && <DebugPane"),
    "developer tools are not gated inside advanced settings",
  );
  assertValue(advanced.includes("onOpenConfigDir"), "advanced settings lack config-directory access");
  assertValue(advanced.includes("onResetSettings"), "advanced settings lack factory reset");
});

testCase("five version clicks toggle developer mode", () => {
  const about = read("src", "ui", "AboutDialog.tsx");
  assertValue(about.includes("versionClicks"), "version click counting is missing");
  assertValue(about.includes("length < 5"), "the five-click threshold is missing");
  assertValue(about.includes("onSetDebugMode"), "the debug-mode callback is missing");
});

testCase("download replacement rules live on the Advanced page", () => {
  const advanced = read("src", "ui", "settings", "panes", "AdvancedPane.tsx");
  assertValue(advanced.includes("settings.download.replacements"), "download replacement input is missing");
  assertValue(
    advanced.includes('layout="columns"') &&
      advanced.includes('className="stg-download-rules"'),
    "download rules do not use the requested left-label/right-editor layout",
  );
  const controls = read("src", "styles", "settings-controls.css");
  assertValue(
    controls.includes(".stg-download-rules .stg-textarea") &&
      controls.includes("resize: none"),
    "download rules textarea is still user-resizable",
  );
});

testCase("Developer mode owns diagnostics and turns off from its status row", () => {
  const debug = read("src", "ui", "settings", "panes", "DebugPane.tsx");
  assertValue(debug.includes("debug_mode: false"), "there is no way to disable developer mode");
  assertValue(debug.includes("openDebugLog"), "the debug log entry is missing");
  assertValue(debug.includes("disableDeveloperMode"), "the enabled row has no turn-off action");
  assertValue(debug.includes('t("Turn Off")'), "the turn-off button is not labelled clearly");
});

testCase("application and extension updates both use replacement rules", () => {
  const remote = read("src-tauri", "src", "remote.rs");
  const appUpdate = read("src-tauri", "src", "update.rs");
  const pluginUpdate = read("src-tauri", "src", "plugin", "updater.rs");
  assertValue(remote.includes("settings::download::rewrite_address"), "the download layer does not apply replacement rules");
  assertValue(appUpdate.includes("replacements"), "application updates do not pass replacement rules");
  assertValue(pluginUpdate.includes("replacements"), "extension updates do not pass replacement rules");
});

testCase("debug settings dynamically control the backend log gate", () => {
  const settings = read("src-tauri", "src", "commands", "settings.rs");
  const logs = read("src-tauri", "src", "log.rs");
  assertValue(settings.includes("log::set_debug_mode"), "saving settings does not synchronize the log gate");
  assertValue(logs.includes("pub fn set_debug_mode"), "the log module has no runtime switch");
});

testCase("workspace commands synchronize in-memory state", () => {
  const workspace = read("src-tauri", "src", "commands", "workspace.rs");
  assertValue(
    workspace.includes("*state.workspace.lock().unwrap() = Some(canonical.clone())"),
    "opening a workspace does not update in-memory state",
  );
  assertValue(
    workspace.includes("*state.workspace.lock().unwrap() = None"),
    "closing a workspace does not clear in-memory state",
  );
});

testCase("Lua hot reload is an opt-in developer setting", () => {
  const debug = read("src", "ui", "settings", "panes", "DebugPane.tsx");
  const general = read("src-tauri", "src", "settings", "general.rs");
  const settings = read("src-tauri", "src", "commands", "settings.rs");
  const watcher = read("src-tauri", "src", "plugin", "watch.rs");
  assertValue(debug.includes('t("Lua extension auto-reload")'), "developer pane is missing the hot-reload switch");
  assertValue(debug.includes("settings.general.lua_hot_reload"), "switch does not write the setting");
  assertValue(general.includes("pub lua_hot_reload: bool"), "Rust setting field is missing");
  assertValue(general.includes("lua_hot_reload: false"), "hot reload is not disabled by default");
  assertValue(settings.includes("previous.general.debug_mode && previous.general.lua_hot_reload"), "developer mode is not part of listener control");
  assertValue(settings.includes("watch.set_enabled(app, lua_hot_reload)"), "settings do not control the listener");
  assertValue(watcher.includes("host.reload_dir(&dir)"), "watcher is not connected to transactional reload");
});

testCase("the extension master switch hides entries, stops runtime work and preserves install state", () => {
  const general = read("src", "ui", "settings", "panes", "GeneralPane.tsx");
  assertValue(general.includes('t("Enable extensions")'), "the General page lacks the extension master switch");
  assertValue(general.includes("settings.general.extensions_enabled"), "the master switch is not connected to settings");

  const dialog = read("src", "ui", "settings", "SettingsDialog.tsx");
  const policy = read("src", "ui", "settings", "section-policy.ts");
  assertValue(dialog.includes("visibleSettingsSections"), "settings pages do not use the visibility policy");
  assertValue(policy.includes("options.extensionsEnabled ||"), "settings pages are not gated by the master switch");
  assertValue(policy.includes('id !== "extensions"'), "extensions remains visible when disabled");

  const plugins = read("src", "ui", "usePlugins.ts");
  assertValue(plugins.includes("if (!extensionsEnabled)"), "disabling extensions does not clear runtime state");
  assertValue(plugins.includes("withPluginDock(MENUS, extensionsEnabled ? menuItems : [], extensionsEnabled)"), "extension menus are not gated");
  assertValue(plugins.includes("useEditorInput(extensionsEnabled ? plugins : [])"), "editor input adapters remain active when extensions are disabled");

  const app = read("src", "App.tsx");
  assertValue(
    app.includes("{extensionsEnabled && (") && app.includes("open={dockOpen}"),
    "the extension dock can still render while extensions are disabled",
  );
  assertValue(
    app.includes("showDock={extensionsEnabled}") && !app.includes("chromeMode"),
    "the dock entry is still gated by the settings interface mode",
  );

  const host = read("src-tauri", "src", "plugin", "mod.rs");
  assertValue(host.includes("pub fn set_extensions_enabled"), "the host has no global extension switch");
  assertValue(host.includes("self.extensions_enabled && self.installed.is_enabled(id)"), "the master switch is not part of callability");
  assertValue(
    host.includes("self.plugins[i].shutdown()") &&
      host.includes("PluginEntry::disabled(manifest, language_2)"),
    "disabling extensions does not stop plugin workers",
  );
  assertValue(host.includes("self.installed.is_enabled(&id)"), "re-enabling does not restore the saved enabled state");

  const settings = read("src-tauri", "src", "settings", "general.rs");
  assertValue(settings.includes("extensions_enabled: true"), "extensions do not default to enabled");
});

if (fail > 0) {
  console.error(`\n${fail} failed`);
  process.exitCode = 1;
} else {
  console.log(`\n${pass} passed, 0 failed`);
}
