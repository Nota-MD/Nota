/** The final editable line is virtual and never becomes Markdown whitespace. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  needsProseTrailingLine,
  sourceTrailingEdit,
  sourceWithTrailingLine,
  sourceWithoutTrailingLine,
} from "../src/editor/trailing-line";

let passed = 0;
let failed = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed += 1;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function equal<T>(actual: T, expected: T, description: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(`${description}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

console.log("\n[Virtual trailing line]");

testCase("an empty source document needs no second empty row", () => {
  equal(sourceWithTrailingLine(""), "", "empty source");
  equal(sourceWithTrailingLine("\n\n"), "", "blank-only source");
  const trailing = readFileSync(join(process.cwd(), "src/editor/source.ts"), "utf8");
  assertValue(
    trailing.includes("sourceWithTrailingLine(initialMarkdown)"),
    "source editor does not install its virtual final line",
  );
});

testCase("editing back to no content removes the virtual second row", () => {
  equal(sourceTrailingEdit(""), null, "empty editor");
  equal(
    JSON.stringify(sourceTrailingEdit("\n")),
    JSON.stringify({ from: 0, to: 1, insert: "" }),
    "one remaining newline",
  );
  equal(
    JSON.stringify(sourceTrailingEdit("\n\n")),
    JSON.stringify({ from: 0, to: 2, insert: "" }),
    "several remaining newlines",
  );
  equal(
    JSON.stringify(sourceTrailingEdit("abc")),
    JSON.stringify({ from: 3, to: 3, insert: "\n" }),
    "non-empty final row",
  );
  equal(sourceTrailingEdit("abc\n"), null, "existing virtual final row");
  const source = readFileSync(join(process.cwd(), "src/editor/trailing-line.ts"), "utf8");
  assertValue(
    source.includes("CodeMirrorTransaction.addToHistory.of(false)"),
    "collapsing the placeholder pollutes undo history",
  );
});

testCase("a non-empty source document gets one clickable final empty row", () => {
  equal(sourceWithTrailingLine("abc"), "abc\n", "plain text");
  equal(sourceWithTrailingLine("abc\n"), "abc\n", "existing final row");
  equal(sourceWithTrailingLine("abc\n\n\n"), "abc\n", "only one final row");
});

testCase("the virtual source newline is excluded from saved text", () => {
  equal(sourceWithoutTrailingLine("abc\n"), "abc", "one virtual row");
  equal(sourceWithoutTrailingLine("abc\n\n\n"), "abc", "extra empty rows");
  equal(sourceWithoutTrailingLine(""), "", "empty document");
});

testCase("WYSIWYG appends only when the final paragraph has content or is absent", () => {
  equal(
    needsProseTrailingLine({
      type: { name: "paragraph" },
      content: { size: 0 },
    }),
    false,
    "empty final paragraph",
  );
  equal(
    needsProseTrailingLine({
      type: { name: "paragraph" },
      content: { size: 3 },
    }),
    true,
    "non-empty final paragraph",
  );
  equal(
    needsProseTrailingLine({
      type: { name: "heading" },
      content: { size: 3 },
    }),
    true,
    "heading final block",
  );
  equal(needsProseTrailingLine(null), true, "empty document tree");
});

testCase("the WYSIWYG plugin is mounted and the initial model is normalized", () => {
  const assemble = readFileSync(join(process.cwd(), "src/editor/assemble.ts"), "utf8");
  const create = readFileSync(join(process.cwd(), "src/editor/create.ts"), "utf8");
  assertValue(
    assemble.includes(".use(trailingLinePlugin)"),
    "the ProseMirror trailing-line plugin is not mounted",
  );
  assertValue(
    create.includes("ensureProseTrailingLine(view.state)"),
    "the initially parsed WYSIWYG document is not normalized",
  );
  assertValue(
    !assemble.includes("@milkdown/kit/plugin/trailing"),
    "the upstream trailing plugin can add a competing line",
  );
});

testCase("source callbacks and saved text never report the virtual newline", () => {
  const source = readFileSync(join(process.cwd(), "src/editor/source.ts"), "utf8");
  assertValue(
    source.includes(
      "onChange?.(sourceWithoutTrailingLine(u.state.doc.toString()))",
    ),
    "source change notifications include placeholder whitespace",
  );
  assertValue(
    /getMarkdown:\s*\(\)\s*=>\s*sourceWithoutTrailingLine\(view\.state\.doc\.toString\(\)\)/s.test(
      source,
    ),
    "source save text includes placeholder whitespace",
  );
});

console.log(`\n通过 ${passed} 条，失败 ${failed} 条`);
if (failed > 0) process.exitCode = 1;
