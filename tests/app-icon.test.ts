import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src-tauri/src/lib.rs", "utf8");

assert.match(
  source,
  /default_window_icon\(\)\s*\.cloned\(\)/,
  "the application icon is not read from the bundled icon resources",
);
assert.match(
  source,
  /for window in app\.webview_windows\(\)\.into_values\(\)[\s\S]*?window\.set_icon\(icon\.clone\(\)\)/,
  "the bundled icon is not applied to every application window",
);

console.log("Application icon: source window icon is applied explicitly");
