/** External plugin writes must replace the editor without losing to pending local sync. */

import { readFileSync } from "node:fs";

let pass = 0;
let fail = 0;

function ok(value: boolean, label: string): void {
  if (value) pass++;
  else {
    fail++;
    console.log(`  FAIL ${label}`);
  }
}

const events = readFileSync("src/ui/useAppEvents.ts", "utf8");
const editor = readFileSync("src/ui/EditorPane.tsx", "utf8");
const handle = readFileSync("src/ui/useEditorHandle.ts", "utf8");
const editorArea = readFileSync("src/ui/EditorArea.tsx", "utf8");
const create = readFileSync("node_modules/@nota-md/core/src/editor/create.ts", "utf8");
const review = readFileSync("src/styles/review.css", "utf8");
const theme = readFileSync("node_modules/@nota-md/core/src/styles/theme/base.css", "utf8");

ok(
  events.includes('p.op === "replace-all"') &&
    events.includes("replaceAllFromHost(p.text)") &&
    events.includes("void refreshDocs()"),
  "plugin and MCP document changes use the undoable host transaction path and refresh metadata",
);
ok(
  editor.includes("sourceSnapshotRef.current?.cancel()") &&
    handle.includes("cancelPendingSync();") &&
    handle.includes("replaceAllFromHost(markdown)"),
  "host replacement cancels queued synchronization and applies through the editor handle",
);
ok(
  create.includes("view.state.tr.replace(") &&
    create.includes("new Slice(doc.content, 0, 0)"),
  "WYSIWYG host replacement is one undoable ProseMirror transaction",
);
const replacementStart = create.indexOf("replaceAllFromHost: (markdown: string)");
const replacementEnd = create.indexOf("focus: clusterFocus", replacementStart);
const replacement = create.slice(replacementStart, replacementEnd);
const previewClear = replacement.indexOf("if (previewMiddleQuestion(view.state))");
const documentReplace = replacement.indexOf("const tr = view.state.tr.replace(");
ok(
  previewClear >= 0 &&
    replacement.includes("setPreview(view, null)") &&
    replacement.includes("removeViewMode(view.dom)") &&
    documentReplace > previewClear,
  "host replacement clears an active preview before the document transaction",
);
ok(
  editorArea.includes("const succeeded = await plugin.configure") &&
    editorArea.includes("if (succeeded) await plugin.receivePreview()"),
  "a successful review command closes the stale diff overlay",
);
ok(
  review.includes("color: var(--doc-fg)") &&
    review.includes("color-mix(in srgb, var(--success) 24%, transparent)"),
  "review additions keep theme foreground contrast on tinted backgrounds",
);
ok(
  theme.includes("--diff-del-bg: rgb(229 115 115 / 19%)") &&
    theme.includes("--diff-add-bg: rgb(110 192 138 / 18%)"),
  "dark diffs use translucent theme-aware color layers",
);

console.log(`Plugin document replacement: ${pass} checks passed, ${fail} failed`);
if (fail > 0) process.exit(1);
