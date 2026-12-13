import { readFileSync } from "node:fs";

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

const source = readFileSync(`${process.cwd()}/src/editor/ime-guard.ts`, "utf8");
const assemble = readFileSync(`${process.cwd()}/src/editor/assemble.ts`, "utf8");
const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, "utf8");

console.log("\n【IME composition guard】");

testCase("restores a textblock pruned by deleteCompositionText", () => {
  if (!source.includes('"deleteCompositionText"')) {
    throw new Error("the WebKit delete phase is not guarded");
  }
  if (!source.includes("restorePrunedComposition(view, links)")) {
    throw new Error("the pruned composition ancestors are not restored");
  }
});

testCase("clears the stale WebKit post-composition timestamp for ordinary keys", () => {
  if (!source.includes("compositionEndedAt = -2e8")) {
    throw new Error("the stale post-composition timestamp is not cleared");
  }
  if (!source.includes("event.keyCode === 229")) {
    throw new Error("consumed IME keys are not excluded");
  }
  if (!source.includes("event.isComposing")) {
    throw new Error("active IME keyboard events are not excluded");
  }
  if (source.includes("linuxWebKit") || !source.includes("webkitImeKeyGuard")) {
    throw new Error("the post-composition guard is still limited to Linux");
  }
});

testCase("installs both guards only for editable editors", () => {
  if (
    !assemble.includes(
      ".use(readOnly ? [] : [compositionPruneGuard, webkitImeKeyGuard])",
    )
  ) {
    throw new Error("IME guards are missing from the editable editor");
  }
});

testCase("capture-phase inner-editor shortcuts yield to IME composition", () => {
  const guarded = [
    ["src/editor/math-view.ts", "editor.view.composing"],
    ["src/editor/diagram-view.ts", "editor.view.composing"],
    ["src/editor/video-view.ts", "event.isComposing || event.keyCode === 229"],
    ["src/editor/image-markdown-input.ts", "event.keyCode === 229"],
    ["src/editor/html-block-view.ts", "event.isComposing || event.keyCode === 229"],
  ] as const;
  for (const [file, marker] of guarded) {
    if (!read(file).includes(marker)) {
      throw new Error(`${file} can consume keys owned by IME composition`);
    }
  }
  if (
    !/sourceBootstrap\.addEventListener\("keydown", \(event\) => \{\s*if \(event\.isComposing \|\| event\.keyCode === 229\) return;/s.test(
      read("src/editor/diagram-view.ts"),
    )
  ) {
    throw new Error("diagram bootstrap can consume Escape owned by IME composition");
  }
});

testCase("inline delimiter caret pinning pauses during composition", () => {
  const markHint = read("src/editor/mark-hint.ts");
  for (const marker of [
    "const composingEditors = new WeakSet<EditorView>()",
    "composingEditors.add(view)",
    "composingEditors.delete(view)",
    "view.composing || composingEditors.has(view)",
  ]) {
    if (!markHint.includes(marker)) {
      throw new Error(`missing IME caret guard: ${marker}`);
    }
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
