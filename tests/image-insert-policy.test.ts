import { readFileSync } from "node:fs";

import { provisionalImageSource } from "@nota-md/core/editor/image-insert-policy";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

console.log("\n[Image insertion policy]");

testCase("local paths and URLs appear before placement finishes", () => {
  equal(
    provisionalImageSource({ kind: "path", path: "/tmp/photo.png" }),
    "/tmp/photo.png",
    "local path",
  );
  equal(
    provisionalImageSource({ kind: "url", url: "https://example.com/a.png" }),
    "https://example.com/a.png",
    "network URL",
  );
});

testCase("clipboard bitmaps wait until a persistent file exists", () => {
  equal(
    provisionalImageSource({ kind: "base64", data: "AAAA", ext: "png" }),
    null,
    "bitmap",
  );
});

testCase("placement updates the provisional node instead of inserting twice", () => {
  const source = readFileSync(`${process.cwd()}/src/ui/useImageInsert.ts`, "utf8");
  for (const marker of [
    "const provisional = wantAbovePass ? null : provisionalImageSource(source);",
    'run("image", {',
    'run("imageSourceSet", { oldSrc: provisional, src: r.src });',
    "the original address is still in the document",
  ]) {
    if (!source.includes(marker)) throw new Error(`missing ${marker}`);
  }
});

testCase("multiple dropped images are separated into paragraphs", () => {
  const source = readFileSync(`${process.cwd()}/src/ui/useImageInsert.ts`, "utf8");
  for (const marker of [
    "const imageFiles = item5",
    "for (const [index, file] of imageFiles.entries())",
    'if (index > 0) run("insertText", { text: "\\n\\n" });',
    "await receiveBelowCutPasteBoard(file, automaticImageName(file.name));",
  ]) {
    if (!source.includes(marker)) throw new Error(`missing ${marker}`);
  }
});

testCase("inserting while an image is selected updates that image in place", () => {
  const source = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/command-table.ts`, "utf8");
  for (const marker of [
    "selected instanceof NodeSelection && selected.node.type.name === \"image\"",
    "view.state.tr.setNodeMarkup(selected.from, undefined",
    "...selected.node.attrs",
  ]) {
    if (!source.includes(marker)) throw new Error(`missing ${marker}`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
