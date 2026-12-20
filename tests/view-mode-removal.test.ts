/** Split preview is removed from the type, command table, editor and styles. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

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

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

function read(...parts: string[]): string {
  return readFileSync(join(process.cwd(), ...parts), "utf8");
}

console.log("\n[Split mode removal]");

testCase("ViewMode has only WYSIWYG and source", () => {
  const types = read("src", "bridge", "types.ts");
  const viewModes = read("src", "ui", "view-modes.ts");
  assertValue(
    types.includes('export type ViewMode = "wysiwyg" | "source";'),
    "ViewMode still contains a third mode",
  );
  assertValue(
    viewModes.includes('["wysiwyg", "source"]') &&
      !viewModes.includes("split"),
    "view-mode labels or order still contain split",
  );
});

testCase("split command, shortcut and menu state are gone", () => {
  const commands = read("src", "ui", "commands.ts");
  const handlers = read("src", "ui", "useCommandTable.ts");
  const checks = read("src", "ui", "useMenus.ts");
  for (const source of [commands, handlers, checks]) {
    assertValue(!source.includes("modeSplit"), "a split command path remains");
  }
  assertValue(!commands.includes('"Alt+2"'), "Alt+2 is still assigned to split preview");
});

testCase("the second preview editor and its synchronization chain are gone", () => {
  const pane = read("src", "ui", "EditorPane.tsx");
  const factories = read("src", "ui", "pane-editors.ts");
  const handles = read("src", "ui", "useEditorHandle.ts");
  for (const source of [pane, factories, handles]) {
    for (const token of [
      "createPreviewEditor",
      "previewHandleRef",
      "previewSentenceHandleRef",
      "PREVIEW_DEBOUNCE_MS",
    ]) {
      assertValue(!source.includes(token), `${token} still exists`);
    }
  }
  assertValue(!pane.includes('mode === "split"'), "EditorPane still branches on split");
});

testCase("split layout CSS is gone while source and typewriter styles remain", () => {
  const css = read("node_modules", "@nota-md", "core", "src", "styles", "editor.css");
  assertValue(!css.includes("editor-pane-split"), "split pane layout CSS remains");
  assertValue(!css.includes("editor-preview"), "split preview marker CSS remains");
  assertValue(
    css.includes(".editor-pane.nota-typewriter .editor-mount .ProseMirror"),
    "typewriter layout was lost with the split cleanup",
  );
});

testCase("the old i18n key is gone and the remaining mode key stays", () => {
  const chinese = read("src", "i18n", "zh-ui.ts");
  assertValue(!chinese.includes('"Split Preview"'), "dead split translation remains");
  assertValue(chinese.includes('"Source Mode"'), "source-mode translation was removed");
});

console.log(`\n通过 ${passed} 条，失败 ${failed} 条`);
if (failed > 0) process.exitCode = 1;
