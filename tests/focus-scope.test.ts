import { readFileSync } from "node:fs";

import { sentenceRangeAt } from "@nota-md/core/editor/focus-scope";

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

function assertValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function equal(actual: unknown, expected: unknown, message: string): void {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  if (left !== right) throw new Error(`${message}: expected ${right}, got ${left}`);
}

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, "utf8");

console.log("\n[Focus scope]");

testCase("English punctuation selects the sentence around the caret", () => {
  const text = "One. Two! Three?";
  equal(sentenceRangeAt(text, 6), { from: 5, to: 10 }, "second sentence range");
  equal(sentenceRangeAt(text, 2), { from: 0, to: 5 }, "first sentence range");
});

testCase("Chinese punctuation selects the sentence around the caret", () => {
  const text = "第一句。第二句！第三句？";
  equal(sentenceRangeAt(text, 5), { from: 4, to: 8 }, "Chinese second sentence");
});

testCase("decimal points and domain names are not sentence boundaries", () => {
  const text = "Version 3.14 uses example.com. Next sentence.";
  const first = sentenceRangeAt(text, text.indexOf("14"));
  equal(first, { from: 0, to: text.indexOf("Next") }, "decimal or domain split");
});

testCase("newlines do not split sentence mode", () => {
  const text = "First line\nstill one sentence. Next.";
  equal(sentenceRangeAt(text, text.indexOf("still")), { from: 0, to: 31 }, "newline split");
});

testCase("sentence end punctuation and following whitespace stay with the sentence", () => {
  const text = "Alpha?!!  Beta.";
  equal(sentenceRangeAt(text, 5), { from: 0, to: 10 }, "punctuation run");
});

testCase("text without terminal punctuation remains one sentence", () => {
  const text = "No terminal punctuation here";
  equal(sentenceRangeAt(text, 7), { from: 0, to: text.length }, "fallback range");
});

testCase("settings, editor wiring and CSS expose paragraph and sentence scopes", () => {
  const rust = read("src-tauri/src/settings/editor.rs");
  const types = read("src/bridge/types-settings.ts");
  const settingsPane = read("src/ui/settings/panes/EditorPane.tsx");
  const pane = read("src/ui/EditorPane.tsx");
  const area = read("src/ui/EditorArea.tsx");
  const modes = read("node_modules/@nota-md/core/src/editor/writing-modes.ts");
  const source = read("node_modules/@nota-md/core/src/editor/source.ts");
  const css = read("node_modules/@nota-md/core/src/styles/editor.css");

  assertValue(rust.includes("pub enum FocusScope"), "Rust focus scope enum is missing");
  assertValue(
    /focus_scope: FocusScope::Paragraph/.test(rust),
    "paragraph is not the default focus scope",
  );
  assertValue(
    types.includes('export type FocusScope = "paragraph" | "sentence"'),
    "frontend focus scope type is missing",
  );
  assertValue(
    settingsPane.includes('value: "sentence"') &&
      settingsPane.includes("focus_scope") &&
      settingsPane.includes("Focus range"),
    "settings do not expose the focus range",
  );
  assertValue(
    area.includes('settings?.editor?.focus_scope ?? "paragraph"') &&
      pane.includes("focusScope") &&
      modes.includes("focusSentenceModeClass") &&
      source.includes("focusScope === \"sentence\""),
    "focus scope is not wired through both editors",
  );
  assertValue(
    css.includes(".nota-focus-sentence-off") &&
      css.includes(".nota-focus-sentence .cm-line"),
    "sentence dim CSS is missing",
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
