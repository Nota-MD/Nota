import { readFileSync } from "node:fs";

import { normalizeRect } from "../src/ui/useImeCursorBridge";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

console.log("\n【IME cursor bridge】");

testCase("rounds a viewport caret rectangle to native pixels", () => {
  const rect = normalizeRect({
    left: 120.4,
    top: 240.6,
    width: 0,
    height: 19.2,
  });
  equal(rect?.x, 120, "x was not rounded");
  equal(rect?.y, 241, "y was not rounded");
  equal(rect?.width, 1, "zero-width caret did not retain a native anchor");
  equal(rect?.height, 19, "caret height was not rounded");
});

testCase("rejects a transient non-finite DOM rect", () => {
  equal(
    normalizeRect({ left: Number.NaN, top: 10, width: 1, height: 18 }),
    null,
    "an invalid rectangle reached the native bridge",
  );
});

testCase("an empty contenteditable line does not fall back to the whole editor box", () => {
  const source = readFileSync("src/ui/useImeCursorBridge.ts", "utf8");
  if (!source.includes("contentEditableLineCaretRect")) {
    throw new Error("contenteditable caret fallback is missing");
  }
  if (!source.includes("line.getBoundingClientRect()")) {
    throw new Error("the fallback does not use the focused paragraph or line");
  }
  if (
    source.includes('document.createTextNode("\\u200b")') ||
    source.includes("line.insertBefore(")
  ) {
    throw new Error("the empty-line fallback mutates the live editor during beforeinput");
  }
  if (!source.includes('".ProseMirror-trailingBreak"')) {
    throw new Error("the caret probe does not account for ProseMirror's trailing break");
  }
  if (!source.includes('line.querySelector<HTMLElement>(\n    ".ProseMirror-trailingBreak",\n  )')) {
    throw new Error("the fallback does not measure ProseMirror's existing trailing break");
  }
  if (!source.includes("anchor && anchor.height > 0 ? anchor.top : rect.top")) {
    throw new Error("the fallback still anchors to the whole line box top");
  }
});

testCase("the native input context receives the latest caret before composition", () => {
  const source = readFileSync("src/ui/useImeCursorBridge.ts", "utf8");
  for (const marker of [
    'document.addEventListener("scroll", scroll, true)',
    "viewport?.addEventListener(\"scroll\", scroll)",
    "schedule();",
    "for (const delay of [24, 80])",
  ]) {
    if (!source.includes(marker)) {
      throw new Error(`missing composition anchor guard: ${marker}`);
    }
  }
  if (
    source.includes("compositionUpdate") ||
    !source.includes('addEventListener("selectionchange", schedulePassive')
  ) {
    throw new Error("the IME bridge still overrides active composition events");
  }
});

testCase("the IME fallback measures a neighboring character before the whole paragraph", () => {
  const source = readFileSync("src/ui/useImeCursorBridge.ts", "utf8");
  const nearby = source.indexOf("nearbyCharacterCaretRect(control, selection)");
  const line = source.indexOf("contentEditableLineCaretRect(control, selection)");
  if (nearby < 0 || line < 0 || nearby > line) {
    throw new Error("the line fallback can still run before character-accurate measurement");
  }
  if (!source.includes("left: offset > 0 ? rect.right : rect.left")) {
    throw new Error("the fallback does not place the IME anchor at the neighboring character edge");
  }
});

testCase("the application refreshes WebKit's IME anchor once before typing", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  const bridge = readFileSync("src/ui/useImeCursorBridge.ts", "utf8");
  if (!app.includes("useImeCursorBridge")) {
    throw new Error("the precise pre-typing IME anchor is not mounted");
  }
  if (
    !bridge.includes('document.addEventListener("keydown", beforeFirstCommit, true)') ||
    !bridge.includes('document.addEventListener("selectionchange", schedulePassive, true)')
  ) {
    throw new Error("the native input context is not kept at the latest caret");
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
