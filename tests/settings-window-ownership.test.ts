import { readFileSync } from "node:fs";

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

function contains(text: string, part: string, description: string): void {
  if (!text.includes(part)) throw new Error(`${description}: missing ${JSON.stringify(part)}`);
}

const read = (path: string) => readFileSync(path, "utf8");
const host = read("src-tauri/src/editor_window_host.rs");
const settingsHost = read("src-tauri/src/settings_window_host.rs");
const windowHost = read("src-tauri/src/window_host.rs");
const windowCommands = read("src-tauri/src/commands/window.rs");
const runtime = read("src-tauri/src/lib.rs");
const updateCommands = read("src-tauri/src/commands/update.rs");
const quitGuard = read("src/ui/useQuitGuard.ts");
const updatePane = read("src/ui/SoftwareUpdatePane.tsx");

console.log("\n[Settings window ownership]");

testCase("a Settings process requires a live owning editor", () => {
  contains(runtime, "rejected Settings window without an owning editor", "missing owner rejection");
  contains(runtime, "editor_window_host::is_alive(owner_pid)", "missing editor liveness check");
  contains(host, "\"ping\"", "missing editor liveness response");
  contains(windowHost, "NOTA_WINDOW_OWNER_PID", "missing owner identity");
  contains(settingsHost, "settings-window-{owner_pid}.state", "Settings reuse is not owner-scoped");
});

testCase("Settings closes when its editor disappears", () => {
  contains(settingsHost, "editor_window_host::is_alive(owner_pid)", "missing owner watcher");
  contains(settingsHost, "watcher.exit(0)", "orphan Settings does not close");
});

testCase("only an editor can launch Settings", () => {
  contains(
    windowCommands,
    "Preferences can only be opened from an editor window",
    "missing editor-only launch policy",
  );
  contains(windowHost, "launch_settings(owner_pid", "missing owner-aware launch wrapper");
  contains(windowHost, ".env(OWNER_ENV, owner_pid.to_string())", "owner PID is not passed");
});

testCase("Settings delegates updates to the editor before installation", () => {
  contains(updateCommands, "request_update(owner_pid)", "Settings installs updates locally");
  contains(
    windowCommands,
    "EVENT_UPDATE_INSTALL_REQUESTED",
    "embedded update requests do not reach the editor",
  );
  contains(updatePane, "api.window.requestUpdateInstall()", "update pane bypasses ownership");
  contains(quitGuard, "events.updateInstallRequested", "editor does not handle delegated updates");
  contains(quitGuard, "events.updateInstallState", "editor does not publish update completion");
  contains(updatePane, "events.updateInstallState", "update pane does not restore completion state");
  const confirmation = quitGuard.indexOf('await confirmUnsaved("update")');
  const installation = quitGuard.indexOf("await api.update.install()");
  if (confirmation < 0 || installation < 0 || confirmation > installation) {
    throw new Error("unsaved confirmation must happen before installation");
  }
  contains(quitGuard, "installed.restartRequired", "editor does not quit after update install");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
