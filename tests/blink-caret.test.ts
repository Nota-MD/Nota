/**
 * Body caret overlay and blink styles.
 *
 * Real ProseMirror schemas and EditorStates verify caret eligibility and ensure
 * that the implementation does not reintroduce input-blocking widget decorations.
 */

import { Schema } from "@milkdown/kit/prose/model";
import type { Node as PMNode } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { readFileSync } from "node:fs";

import {
  caretHeightInLine,
  caretTopInLine,
  blinkingCaretPlugin,
  inlineMathBoundary,
  inlineSyntaxBoundary,
  shouldShowBodyCaret,
  usableCaretCoordinate,
} from "@nota-md/core/editor/blink-caret";
import { compositionEndOffset } from "@nota-md/core/editor/composition-caret";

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

function assertValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    heading: { group: "block", content: "inline*", attrs: { level: { default: 1 } } },
    code_block: { group: "block", content: "text*", code: true, marks: "" },
    math_block: { group: "block", content: "text*", atom: true, marks: "" },
    math_inline: { group: "inline", inline: true, content: "text*", atom: true, marks: "" },
    notaLinkSource: {
      group: "inline",
      inline: true,
      content: "text*",
      code: true,
      marks: "",
    },
    notaSyntax: { group: "inline", inline: true, atom: true, selectable: false, marks: "" },
    text: { group: "inline" },
  },
});

function document(...blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

function paragraph(text3: string): PMNode {
  return schema.nodes.paragraph.create(null, text3 ? schema.text(text3) : null);
}

function makeEditorState(doc: PMNode, selection = 1): EditorState {
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, selection),
    plugins: [blinkingCaretPlugin()],
  });
}

console.log("\n[Body blinking caret]");

testCase("a collapsed selection in a paragraph produces a caret", () => {
  const editorState = makeEditorState(document(paragraph("正文")));
  equal(shouldShowBodyCaret(editorState), true, "a paragraph should show the caret");
});

testCase("a collapsed selection in a heading also produces a caret", () => {
  const heading = schema.nodes.heading.create({ level: 1 }, schema.text("标题"));
  const editorState = makeEditorState(document(heading), 2);
  equal(shouldShowBodyCaret(editorState), true, "a heading should show the caret");
});

testCase("heading carets follow heading text size while body carets keep line height", () => {
  equal(caretHeightInLine("heading", 48, 18), 48, "heading caret does not follow heading text height");
  equal(caretHeightInLine("paragraph", 30, 18), 30, "body caret is shortened incorrectly");
  equal(caretHeightInLine("heading", 12, 18), 12, "small line boxes should not be compressed further");
});

testCase("carets beside tall inline atoms occupy one line", () => {
  equal(caretHeightInLine("paragraph", 720, 18), 22, "image height was mistaken for caret height");
  equal(caretTopInLine(720, 22, 180, 18), 180, "the caret before a tall atom is not at the line top");
  equal(caretTopInLine(30, 30, 180, 18), 180, "ordinary body caret top is shifted");
});

testCase("carets at inline-mark boundaries fall back to body coordinates", () => {
  equal(
    usableCaretCoordinate([
      { left: 100, top: 20, bottom: 20 },
      { left: 98, top: 18, bottom: 42 },
    ])?.left,
    98,
    "zero-height marker coordinates do not trigger fallback",
  );
  equal(
    usableCaretCoordinate([null, { left: 10, top: 0, bottom: 18 }])?.bottom,
    18,
    "valid coordinates are discarded",
  );
  equal(usableCaretCoordinate([null, undefined]), null, "the implementation should not guess without valid coordinates");
});

testCase("selected text does not draw an extra caret", () => {
  const doc = document(paragraph("选中我"));
  const editorState = makeEditorState(doc);
  const selected = editorState.apply(
    editorState.tr.setSelection(TextSelection.create(doc, 1, 4)),
  );
  equal(shouldShowBodyCaret(selected), false, "a collapsed caret is shown while text is selected");
});

testCase("code blocks and math blocks delegate caret drawing to inner editors", () => {
  const code = makeEditorState(document(schema.nodes.code_block.create(null, schema.text("x"))));
  const math = makeEditorState(document(schema.nodes.math_block.create(null, schema.text("x"))));
  equal(shouldShowBodyCaret(code), false, "code blocks should not show the body caret");
  equal(shouldShowBodyCaret(math), false, "math blocks should not show the body caret");
});

testCase("carets between inline syntax markers remain in the body layer", () => {
  const marker = schema.nodes.notaSyntax.create();
  const state = makeEditorState(
    document(schema.nodes.paragraph.create(null, [schema.text("Typora"), marker, marker])),
    8,
  );
  equal(shouldShowBodyCaret(state), true, "the `Typora|**` boundary still hides the caret");
});

testCase("both sides of inline syntax atoms use real character boundaries", () => {
  const marker = schema.nodes.notaSyntax.create();
  const paragraph = schema.nodes.paragraph.create(null, [
    schema.text("word"),
    marker,
  ]);
  const doc = document(paragraph);
  const beforeMarker = 1 + schema.text("word").nodeSize;
  const before = EditorState.create({
    doc,
    selection: TextSelection.create(doc, beforeMarker),
  });
  const after = EditorState.create({
    doc,
    selection: TextSelection.create(doc, beforeMarker + marker.nodeSize),
  });
  equal(
    JSON.stringify(inlineSyntaxBoundary(before)),
    JSON.stringify({ position: beforeMarker, side: "before" }),
    "star left edge was not identified",
  );
  equal(
    JSON.stringify(inlineSyntaxBoundary(after)),
    JSON.stringify({ position: beforeMarker, side: "after" }),
    "star right edge was not identified",
  );
});

testCase("link source nodes still use the body caret layer", () => {
  const source = schema.nodes.notaLinkSource.create(
    null,
    schema.text("[github](https://github.com)"),
  );
  const state = makeEditorState(
    document(schema.nodes.paragraph.create(null, [source])),
    3,
  );
  equal(shouldShowBodyCaret(state), true, "link source nodes hide the body caret");
});

testCase("math-boundary carets use node coordinates instead of theme line-box coordinates", () => {
  const formula = schema.nodes.math_inline.create(null, schema.text("LaTeX"));
  const paragraph = schema.nodes.paragraph.create(
    null,
    [schema.text("ABC"), formula],
  );
  const doc = document(paragraph);
  const after3 = 1 + paragraph.content.size;
  const after = EditorState.create({
    doc,
    selection: TextSelection.create(doc, after3),
  });
  equal(
    JSON.stringify(inlineMathBoundary(after)),
    JSON.stringify({ position: after3 - formula.nodeSize, side: "after" }),
    "the boundary after the closing `$` was not recognized",
  );
  const before3 = after3 - formula.nodeSize;
  const before = EditorState.create({
    doc,
    selection: TextSelection.create(doc, before3),
  });
  equal(
    JSON.stringify(inlineMathBoundary(before)),
    JSON.stringify({ position: before3, side: "before" }),
    "the boundary before the opening `$` was not recognized",
  );
});

testCase("the plugin uses a view overlay and registers no ProseMirror decorations", () => {
  const plugin = blinkingCaretPlugin();
  assertValue(typeof plugin.spec.view === "function", "the plugin has no view");
  equal(plugin.spec.props?.decorations, undefined, "input-blocking decorations were registered again");
});

testCase("IME preedit endpoints stay at the end of the composition text", () => {
  equal(
    compositionEndOffset("z'x'h'y", 0, "z'x'h'y"),
    7,
    "a stale selection at the preedit start pulled the caret backward",
  );
  equal(
    compositionEndOffset("abcni", 3, "ni"),
    5,
    "a composition in the middle of a text node did not end after the preedit",
  );
  equal(
    compositionEndOffset("nini", 0, "ni"),
    2,
    "a repeated preedit was placed at the wrong occurrence",
  );
  equal(
    compositionEndOffset("abcdef", 3, ""),
    3,
    "an empty composition update discarded the real selection offset",
  );
});

console.log("\n[Caret styles]");

const css = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/styles/editor.css`, "utf8");
const assemble = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/assemble.ts`, "utf8");
const blinkSource = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/blink-caret.ts`, "utf8");
const overlaySource = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/caret-overlay.ts`, "utf8");

testCase("the native caret is hidden and the overlay follows the accent color", () => {
  assertValue(css.includes("caret-color: transparent"), "the native caret is not hidden");
  assertValue(css.includes("background: var(--accent)"), "the caret does not follow the theme accent");
  assertValue(css.includes(".nota-blink-caret-dim"), "the low-power blink state is missing");
  assertValue(overlaySource.includes("setInterval"), "the low-frequency blink timer is missing");
});

testCase("the overlay stays outside the body DOM and follows focus and selection", () => {
  const source = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/blink-caret.ts`, "utf8");
  assertValue(css.includes("position: fixed"), "the overlay is not fixed-positioned");
  assertValue(css.includes("display: none"), "the overlay is not hidden by default");
  assertValue(source.includes("view.hasFocus()"), "editor focus is not checked");
  assertValue(
    overlaySource.includes("document.body.append(cursor)"),
    "the overlay is not mounted outside every editor",
  );
  assertValue(!source.includes("Decoration.widget("), "ProseMirror widgets are still used");
  assertValue(!source.includes("decorations("), "ProseMirror decorations are still registered");
});

testCase("IME composition keeps the shared caret at the preedit endpoint", () => {
  const codeCaretSource = readFileSync(
    `${process.cwd()}/node_modules/@nota-md/core/src/editor/code-caret.ts`,
    "utf8",
  );
  const codeBlockSource = readFileSync(
    `${process.cwd()}/node_modules/@nota-md/core/src/editor/code-block-cm.ts`,
    "utf8",
  );
  assertValue(
    blinkSource.includes('const imeComposingClass = "nota-ime-composing"'),
    "the IME composition marker is missing",
  );
  assertValue(
    blinkSource.includes("new CompositionCaretTracker(view.dom)") &&
      codeCaretSource.includes(
        "new CompositionCaretTracker(view.contentDOM)",
      ),
    "ProseMirror and CodeMirror do not share the composition tracker",
  );
  assertValue(
    blinkSource.includes('addEventListener("compositionstart", beginComposition)'),
    "compositionstart does not begin preedit tracking",
  );
  assertValue(
    blinkSource.includes(
      'addEventListener("compositionupdate", updateComposition)',
    ) &&
      blinkSource.includes("composition.update(event.data ?? \"\")"),
    "compositionupdate does not refresh the preedit endpoint",
  );
  assertValue(
    blinkSource.includes('addEventListener("compositionend", endComposition)'),
    "compositionend does not settle the shared caret",
  );
  assertValue(
    blinkSource.includes("composition.measure(") &&
      codeCaretSource.includes("composition.measure("),
    "the shared caret does not measure the active composition text",
  );
  assertValue(
    blinkSource.includes("Candidate-window IMEs do not put preedit text in the DOM") &&
      codeCaretSource.includes("Candidate-window IMEs do not expose preedit text in the DOM"),
    "candidate-window composition hides the caret instead of falling back to editor selection",
  );
  assertValue(
    !blinkSource.includes("view.dom.classList.contains(imeComposingClass)") &&
      !codeCaretSource.includes("view.composing || !selection.empty)"),
    "composition still hides the shared caret instead of locating its endpoint",
  );
  assertValue(
    blinkSource.includes("const afterScroll = () => {") &&
      blinkSource.includes("arrangeNow(false)") &&
      blinkSource.includes("animateMotion = !layoutMoving;"),
    "scrolling does not retarget the overlay caret without position animation",
  );
  assertValue(
    codeCaretSource.includes("this.caret.hideNow()") &&
      codeCaretSource.includes("this.animateMotion = false;") &&
      codeCaretSource.includes("this.scrolling = false;"),
    "CodeMirror scrolling does not retarget the shared caret without animation",
  );
  assertValue(
    !codeCaretSource.includes("nota-shared-caret-scrolling") &&
      !css.includes("nota-shared-caret-scrolling") &&
      !css.includes(".nota-shared-caret-composing .cm-cursor"),
    "scrolling or composition still exposes CodeMirror's native cursor",
  );
  assertValue(
    codeCaretSource.includes(
      'window.addEventListener("scroll", this.whileScrolling, true)',
    ),
    "CodeMirror caret ignores scrolling from its outer editor",
  );
  assertValue(
    blinkSource.includes("let scrolling = false;") &&
      blinkSource.includes(
        "arrangeNow(animateMotion && !scrolling && !layoutMoving)",
      ) &&
      codeCaretSource.includes(
        "this.layoutMoving ? false : this.animateMotion",
      ) &&
      codeCaretSource.includes("this.cancelFrame()"),
    "caret refreshes can still animate while momentum scrolling is active",
  );
  assertValue(
    blinkSource.includes("view.composing && attempts < 12"),
    "compositionend does not wait for ProseMirror to receive the committed text",
  );
  assertValue(
    !css.includes(".ProseMirror.nota-ime-composing") &&
      !codeBlockSource.includes("imeNativeCaret") &&
      codeBlockSource.includes("sharedCodeMirrorCaret()"),
    "IME composition restores a native caret or bypasses the shared layer",
  );
  assertValue(
    blinkSource.includes("watchCaretLayout(view.dom, afterLayout)") &&
      codeCaretSource.includes(
        "watchCaretLayout(view.dom, this.afterLayout)",
      ),
    "the shared caret does not follow panel and viewport layout shifts",
  );
  for (const file of [
    "node_modules/@nota-md/core/src/editor/blink-caret.ts",
    "node_modules/@nota-md/core/src/editor/code-caret.ts",
    "node_modules/@nota-md/core/src/editor/caret-overlay.ts",
    "node_modules/@nota-md/core/src/editor/caret-geometry.ts",
    "node_modules/@nota-md/core/src/editor/caret-layout.ts",
    "node_modules/@nota-md/core/src/editor/composition-caret.ts",
  ]) {
    const source = readFileSync(`${process.cwd()}/${file}`, "utf8");
    assertValue(
      !source.includes("data-platform") &&
        !source.includes("navigator.userAgent") &&
        !source.includes("target_os"),
      `${file} reintroduced a platform-specific caret path`,
    );
  }
});

testCase("the body overlay hides while inner editors draw their own caret", () => {
  assertValue(
    blinkSource.includes("export function innerEditorOwnsCaret"),
    "inner-editor focus is not recognized",
  );
  assertValue(
    blinkSource.includes("textCaretOwner(active)") &&
      readFileSync(
        `${process.cwd()}/node_modules/@nota-md/core/src/editor/caret-ownership.ts`,
        "utf8",
      ).includes('".nota-keyboard-link-source"'),
    "inputs and CodeMirror are not part of the shared inner-caret predicate",
  );
  assertValue(
    blinkSource.includes("innerEditorOwnsCaret(active, view.dom)"),
    "inner-editor focus is not checked before drawing the body caret",
  );
  assertValue(
    blinkSource.includes("nota-inline-math-input-focused"),
    "the body overlay is not explicitly hidden while the formula source is focused",
  );
});

testCase("reduced motion keeps the caret statically visible", () => {
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assertValue(reduced.includes("opacity: 1"), "the caret is not kept fully visible");
  assertValue(reduced.includes("transition: none"), "caret movement ignores reduced motion");
  assertValue(reduced.includes("opacity: 1"), "the static caret is invisible");
});

testCase("caret movement follows the smooth-caret setting", () => {
  assertValue(
    css.includes("--caret-motion-duration: 190ms") &&
      css.includes("left var(--caret-motion-duration) var(--ease-out)") &&
      css.includes("top var(--caret-motion-duration) var(--ease-out)"),
    "the shared caret motion duration is missing",
  );
  assertValue(
    css.includes(".nota-blink-caret.nota-blink-caret-jump") &&
      overlaySource.includes("const jumpClass") &&
      overlaySource.includes("Math.abs(box.top - this.box.top) > 1") &&
      overlaySource.includes("animateStraightPath(") &&
      overlaySource.includes("cubicBezierEase(") &&
      overlaySource.includes("ownerChanged || lineChanged") &&
      overlaySource.includes("motionDistance > maximumMotionDistance"),
    "the smooth caret cannot cross editor or line boundaries on a straight path",
  );
  assertValue(
    overlaySource.includes("show(box: CaretBox, animate?: boolean, clip?: CaretClip)") &&
      overlaySource.includes('dataset.smoothCaret === "on"') &&
      overlaySource.includes("!smoothMotion ||") &&
      blinkSource.includes("scrollSettleTimer") &&
      readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/code-caret.ts`, "utf8").includes(
        "scrollSettleTimer",
      ),
    "scrolling can still animate the caret behind the text",
  );
  const codeCaretSource = readFileSync(
    `${process.cwd()}/node_modules/@nota-md/core/src/editor/code-caret.ts`,
    "utf8",
  );
  assertValue(
    !blinkSource.includes("boundedTop") &&
      !codeCaretSource.includes("Math.min(coordinate.top, editor.bottom - height)"),
    "a caret crossing the viewport edge is still pinned inside the editor",
  );
  assertValue(
    overlaySource.includes("interface CaretClip") &&
      overlaySource.includes("cursor.style.clipPath") &&
      blinkSource.includes("{ top: editorArea.top, bottom: editorArea.bottom }") &&
      codeCaretSource.includes("{ top: editor.top, bottom: editor.bottom }"),
    "the moving caret is not clipped to the editor viewport",
  );
  assertValue(
    codeCaretSource.includes("const top = coordinate.top + (naturalHeight - height) / 2"),
    "the CodeMirror caret uses the full line box and can sit above the glyphs on Windows",
  );
  assertValue(
    css.includes('html[data-smooth-caret="on"] .nota-blink-caret') &&
      css.includes("left var(--caret-motion-duration) var(--ease-out)"),
    "the setting cannot enable smooth caret movement",
  );
  assertValue(
    readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/code-caret.ts`, "utf8").includes(
      "acquireCaretOverlay()",
    ) &&
      readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/code-caret.ts`, "utf8").includes(
        "EditorView.editorAttributes.of({ class: sharedCaretClass })",
      ) &&
      css.includes(".cm-editor.nota-shared-caret .cm-cursor") &&
      css.includes(".cm-editor.nota-shared-caret .cm-content") &&
      css.includes("caret-color: transparent !important"),
    "CodeMirror does not delegate its caret to the shared smooth-caret layer",
  );
  for (const file of [
    "node_modules/@nota-md/core/src/editor/source.ts",
    "node_modules/@nota-md/core/src/editor/code-block-cm.ts",
    "src/ui/FrontMatterBanner.tsx",
  ]) {
    assertValue(
      readFileSync(`${process.cwd()}/${file}`, "utf8").includes("sharedCodeMirrorCaret()"),
      `${file} does not mount the shared CodeMirror caret`,
    );
  }
  const appearance = readFileSync(
    `${process.cwd()}/src/styles/applyTheme.ts`,
    "utf8",
  );
  assertValue(
    appearance.includes("root.dataset.smoothCaret") &&
      appearance.includes("settings.editor.smooth_caret") &&
      appearance.includes("settings.appearance.smooth_caret"),
    "the editor settings layer does not publish the smooth-caret setting",
  );
  const pane = readFileSync(
    `${process.cwd()}/src/ui/settings/panes/EditorPane.tsx`,
    "utf8",
  );
  assertValue(
    pane.includes("const smoothCaretEnabled = e.smooth_caret ?? settings.appearance.smooth_caret ?? true") &&
      pane.includes("checked={smoothCaretEnabled}") &&
      pane.includes("editor: { ...e, smooth_caret }") &&
      pane.includes("appearance: { ...settings.appearance, smooth_caret }"),
    "the smooth-caret setting has no editor Preferences control",
  );
});

testCase("decoration-only focus updates do not restart the caret", () => {
  const source = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/blink-caret.ts`, "utf8");
  assertValue(
    source.includes("view.state.doc === previousState.doc") &&
      source.includes("view.state.selection.eq(previousState.selection)"),
    "focus-mode updates recompute and restart the caret during opacity transitions",
  );
});

testCase("all platforms use the single shared caret overlay", () => {
  assertValue(
    !css.includes('html[data-platform="windows"]') &&
      css.includes(".nota-blink-caret.nota-blink-caret-on") &&
      css.includes(".cm-editor.nota-shared-caret .cm-cursor") &&
      css.includes("visibility: hidden !important"),
    "a platform branch still restores the native caret or hides the shared overlay",
  );
  assertValue(
    css.includes('html[data-caret-blink="steady"] .nota-blink-caret.nota-blink-caret-on') &&
      css.includes("--caret-opacity-motion-duration: 160ms"),
    "step, fade and steady styles no longer share one overlay",
  );
  const layout = readFileSync(
    `${process.cwd()}/node_modules/@nota-md/core/src/editor/caret-layout.ts`,
    "utf8",
  );
  assertValue(
    layout.includes('".app-body"') &&
      layout.includes('".app-main"') &&
      layout.includes('".editor-pane"') &&
      layout.includes("data-sidebar-open") &&
      layout.includes("data-dock-open") &&
      layout.includes("requestAnimationFrame") &&
      layout.includes("previous !== undefined") &&
      !layout.includes("fonts?.ready.then"),
    "layout changes do not repaint the fixed caret during panel motion",
  );
});

testCase("caret blinking style is configurable and fades only in macOS mode", () => {
  const pane = readFileSync(`${process.cwd()}/src/ui/settings/panes/EditorPane.tsx`, "utf8");
  const settings = readFileSync(`${process.cwd()}/src/styles/applyTheme.ts`, "utf8");
  assertValue(
    pane.includes('t("Step (Windows/Linux)")') &&
      pane.includes('t("Fade (macOS)")') &&
      pane.includes('t("Steady (no blinking)")') &&
      pane.includes("caret_blink_style"),
    "Editor Preferences lacks the caret blinking choices",
  );
  assertValue(
    /label=\{t\("Caret blinking"\)\}[\s\S]*?layout="stacked"[\s\S]*?description=/.test(
      pane,
    ),
    "the wide caret blinking choices still share one row with their description",
  );
  assertValue(
    settings.includes('root.dataset.caretBlink = settings.editor.caret_blink_style ?? "step"'),
    "the selected caret blinking style is not published",
  );
  assertValue(
    css.includes("--caret-opacity-motion-duration: 160ms") &&
      css.includes(".nota-blink-caret.nota-blink-caret-on.nota-blink-caret-dim"),
    "fade mode does not animate the caret opacity",
  );
  const overlay = readFileSync(`${process.cwd()}/node_modules/@nota-md/core/src/editor/caret-overlay.ts`, "utf8");
  assertValue(
    overlay.includes('dataset.caretBlink === "steady"'),
    "steady mode still starts the blink timer",
  );
  assertValue(
    overlay.includes("const sameBox =") &&
      overlay.includes(
        "if (!wasShown || !sameBox || ownerChanged) this.restartBlink(cursor)",
      ),
    "unchanged position refreshes restart the caret fade and create an opacity spike",
  );
});

testCase("native startup surface is painted before the WebView appears", () => {
  const config = JSON.parse(
    readFileSync(`${process.cwd()}/src-tauri/tauri.conf.json`, "utf8"),
  ) as { app?: { windows?: Array<{ backgroundColor?: string }> } };
  assertValue(
    config.app?.windows?.[0]?.backgroundColor === "#fafafb",
    "the window has no neutral first-frame background",
  );
});

testCase("only editable instances mount the blinking-caret plugin", () => {
  assertValue(
    assemble.includes(".use(readOnly ? [] : [$prose(() => blinkingCaretPlugin())])"),
    "the plugin is not wired",
  );
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
