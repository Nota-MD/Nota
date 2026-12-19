import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const plugin = readFileSync(join(root, "src/editor/text-selection.ts"), "utf8");
const assemble = readFileSync(join(root, "src/editor/assemble.ts"), "utf8");
const css = readFileSync(join(root, "src/styles/editor.css"), "utf8");

if (!assemble.includes(".use(textSelection)")) {
  throw new Error("the text selection plugin is not installed");
}
if (
  !plugin.includes("node.type.spec.code || node.type.spec.atom") ||
  !plugin.includes("Decoration.inline")
) {
  throw new Error("text selection decorations must skip atomic and code content");
}
if (!css.includes("background-size: 100% calc(var(--doc-line-height, 1.75) * 1em)")) {
  throw new Error("text selection does not follow the document line height");
}
if (
  !css.includes(
    "padding-block: calc(var(--doc-line-height, 1.75) * 0.5em)",
  )
) {
  throw new Error("text selection vertical margin does not use half the line height");
}
if (
  !css.includes(".nota-text-selection::selection") ||
  !css.includes("background: transparent !important")
) {
  throw new Error("native selection still paints through the custom text selection");
}

console.log("Text selection: 5 checks passed");
