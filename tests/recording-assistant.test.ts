import { readFileSync } from "node:fs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const general = readFileSync("src-tauri/src/settings/general.rs", "utf8");
const settings = readFileSync("src/bridge/types-settings.ts", "utf8");
const pane = readFileSync("src/ui/settings/panes/DebugPane.tsx", "utf8");
const commands = readFileSync("src/ui/commands.ts", "utf8");
const menus = readFileSync("src/ui/useMenus.ts", "utf8");
const assistant = readFileSync("src/ui/useRecordingAssistant.ts", "utf8");
const recorder = readFileSync("src/ui/devBridgeRecording.ts", "utf8");
const app = readFileSync("src/App.tsx", "utf8");
const advancedPane = readFileSync("src/ui/settings/panes/AdvancedPane.tsx", "utf8");
const generalPane = readFileSync("src/ui/settings/panes/GeneralPane.tsx", "utf8");
const settingsWindow = readFileSync("src/ui/SettingsWindow.tsx", "utf8");

assert(general.includes("pub recording_assistant: bool"), "Rust lacks the recording assistant setting");
assert(general.includes("recording_assistant: false"), "recording assistant is not off by default");
assert(settings.includes("recording_assistant: boolean"), "frontend settings lack recording_assistant");
assert(pane.includes("settings.general.recording_assistant"), "Developer Mode page does not expose the setting");
assert(
  pane.includes('title={t("Developer Mode")}') &&
    pane.includes('title={t("Recording assistant")}'),
  "recording assistant is no longer grouped inside Developer Mode",
);
assert(
  advancedPane.includes("{debugMode && <DebugPane"),
  "Advanced settings does not gate the Developer Mode page",
);
assert(
  settingsWindow.includes("debugMode={settings.general.debug_mode}"),
  "standalone Settings does not expose Developer Mode",
);
assert(
  !generalPane.includes("recording_assistant"),
  "recording assistant leaked into ordinary General settings",
);
assert(commands.includes('id: "view.recordInput"'), "recording toggle command is missing");
assert(commands.includes('accel: "Ctrl+Alt+R"'), "recording toggle has no default shortcut");
assert(commands.includes('id: "view.exportRecording"'), "recording export command is missing");
assert(menus.includes("recordingAssistant"), "menu wiring does not gate the recording commands");
assert(menus.includes('"view.recordInput": recordingActive'), "recording menu check is missing");
assert(assistant.includes("startDevBridgeRecording"), "recording assistant does not start the existing recorder");
assert(assistant.includes("stopDevBridgeRecording"), "recording assistant does not stop the existing recorder");
assert(assistant.includes("saveFile"), "recording assistant does not open a save dialog");
assert(assistant.includes("api.export.write"), "recording assistant does not write the input file");
assert(assistant.includes("ignoreShortcut"), "recording assistant does not exclude its own stop shortcut");
assert(recorder.includes("args.ignoreShortcut"), "recorder does not honor the ignored shortcut");
assert(app.includes("useRecordingAssistant"), "App does not connect the recording assistant");
assert(
  app.includes("settings?.general.debug_mode && settings.general.recording_assistant"),
  "recording assistant is not gated by Developer Mode and its setting",
);

console.log("Recording assistant is wired through Developer Mode, commands and export");
