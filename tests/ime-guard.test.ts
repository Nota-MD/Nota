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

const source = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/ime-guard.ts`, "utf8");
const assemble = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/assemble.ts`, "utf8");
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

testCase("ordinary input clears both the post-composition grace and stuck composition", () => {
  if (!source.includes("input.composing = false")) {
    throw new Error("a missed compositionend leaves ProseMirror composing forever");
  }
  if (!source.includes("compositionEndedAt = -2e8")) {
    throw new Error("the stale post-composition timestamp is not cleared");
  }
  if (
    !source.includes("if (!event.key || modifierKeys.has(event.key)) return;") ||
    !source.includes('event.inputType === "insertText"')
  ) {
    throw new Error("line-start English keys still carrying stale IME metadata are swallowed");
  }
  if (
    !source.includes('new EventConstructor("compositionend"') ||
    !source.includes('view.dom.addEventListener("beforeinput", beforeinput, true)') ||
    !source.includes('view.dom.addEventListener("blur", blur, true)')
  ) {
    throw new Error("companion IME plugins are not reset on stale composition");
  }
  if (source.includes("linuxWebKit") || !source.includes("webkitImeKeyGuard")) {
    throw new Error("the post-composition guard is still limited to Linux");
  }
});

testCase("keys and input events still owned by the IME remain untouched", () => {
  for (const marker of [
    "event.isComposing",
    '"insertCompositionText"',
    '"deleteCompositionText"',
    '"insertFromComposition"',
  ]) {
    if (!source.includes(marker)) {
      throw new Error(`IME-owned input is no longer excluded: ${marker}`);
    }
  }
});

testCase("real WebKit E2E covers missed compositionend, blur and immediate English handoff", () => {
  const webkit = read("e2e/webkit.mjs");
  for (const marker of [
    "ordinary English input was swallowed after a missed compositionend",
    "blur left ProseMirror stuck in composition state",
    "the first ordinary English key on a new line after compositionend was swallowed",
  ]) {
    if (!webkit.includes(marker)) {
      throw new Error(`WebKit regression coverage is missing: ${marker}`);
    }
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
    ["node_modules/@nota-md/core/src/editor/math-view.ts", "editor.view.composing"],
    ["node_modules/@nota-md/core/src/editor/diagram-view.ts", "editor.view.composing"],
    ["node_modules/@nota-md/core/src/editor/video-view.ts", "event.isComposing || event.keyCode === 229"],
    ["node_modules/@nota-md/core/src/editor/image-markdown-input.ts", "event.keyCode === 229"],
    ["node_modules/@nota-md/core/src/editor/html-block-view.ts", "event.isComposing || event.keyCode === 229"],
  ] as const;
  for (const [file, marker] of guarded) {
    if (!read(file).includes(marker)) {
      throw new Error(`${file} can consume keys owned by IME composition`);
    }
  }
  if (
    !/sourceBootstrap\.addEventListener\("keydown", \(event\) => \{\s*if \(event\.isComposing \|\| event\.keyCode === 229\) return;/s.test(
      read("node_modules/@nota-md/core/src/editor/diagram-view.ts"),
    )
  ) {
    throw new Error("diagram bootstrap can consume Escape owned by IME composition");
  }
});

testCase("inline delimiter caret pinning pauses during composition", () => {
  const markHint = read("node_modules/@nota-md/core/src/editor/mark-hint.ts");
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
