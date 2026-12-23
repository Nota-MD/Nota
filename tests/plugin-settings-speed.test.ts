import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;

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

const pane = readFileSync("src/ui/settings/panes/PluginSettingsPane.tsx", "utf8");
const command = readFileSync("src-tauri/src/commands/plugin.rs", "utf8");

testCase("text settings commit from a local debounced draft", () => {
  check(pane.includes("function DebouncedText"), "debounced text wrapper is missing");
  check(pane.includes("350"), "text debounce delay is missing");
  check(pane.includes("onBlur={commit}"), "text settings do not flush on blur");
  check(
    pane.includes("onKeyDown={(event)") &&
      pane.includes('event.key === "Enter"') &&
      pane.includes("!event.nativeEvent.isComposing"),
    "single-line text settings do not commit safely on Enter",
  );
});

testCase("ordinary extension settings do not wait for plugin metadata", () => {
  check(
    command.includes('declaration_2.kind == "select"'),
    "metadata refresh is not limited to option-bearing settings",
  );
  check(
    /if declaration_2\.kind == "select" \|\| !declaration_2\.change_command\.is_empty\(\) \{\s*client\.refresh_metadata\(\)\?;\s*}/.test(
      command,
    ),
    "plain text, numeric and toggle settings still refresh plugin metadata",
  );
});

testCase("extension setting persistence runs on a blocking worker", () => {
  check(
    command.includes("pub async fn nota_plugin_setting_set"),
    "setting save still runs synchronously",
  );
  check(
    command.includes("tauri::async_runtime::spawn_blocking(move ||"),
    "setting persistence is not off the Tauri main thread",
  );
});

if (failed > 0) process.exit(1);
console.log(`${passed} passed, 0 failed`);
