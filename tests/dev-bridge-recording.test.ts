import { readFileSync } from "node:fs";

import { DevBridgeInputRecorder } from "../src/ui/devBridgeRecording";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const recorder = new DevBridgeInputRecorder(1_000, {
  maxActions: 20,
  maxDurationMs: 10_000,
  waitThresholdMs: 80,
});
recorder.recordText("你", 1_050);
recorder.recordText("好", 1_150);
recorder.recordKey("Enter", [], 1_250);
recorder.recordShortcut("Ctrl+B", 1_500);
const script = recorder.finish(1_600);

assert(script.actions[0]?.type === "focus", "recording does not start with editor focus");
const text = script.actions.find((action) => action.type === "text");
assert(text?.type === "text" && text.text === "你好", "text input was not coalesced");
assert(text.interval > 0, "recorded text interval was not preserved");
assert(
  script.actions.some((action) => action.type === "wait" && action.ms >= 80),
  "recording omitted a human pause",
);
assert(
  script.actions.some((action) => action.type === "key" && action.key === "Enter"),
  "special key was not recorded",
);
assert(
  script.actions.some((action) => action.type === "shortcut" && action.keys === "Ctrl+B"),
  "shortcut was not recorded",
);
assert(!script.truncated, "short recording was unexpectedly truncated");

const source = readFileSync("src/ui/devBridgeRecording.ts", "utf8");
assert(source.includes("event.isTrusted"), "recording accepts synthetic playback events");
assert(source.includes("beforeinput"), "recording does not capture text input");
assert(source.includes("compositionend"), "recording does not capture IME text");
assert(
  readFileSync("src/ui/useDevBridgeHost.ts", "utf8").includes("nota_host_input_record_start"),
  "the recording host commands are not wired",
);

console.log("DevKit input recording is normalized and bounded");
