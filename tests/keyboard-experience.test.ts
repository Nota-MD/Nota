/**
 * Keyboard-experience source reveal for links and images.
 *
 * The feature is intentionally a decoration-only layer. These tests use real
 * ProseMirror schemas and EditorStates so position arithmetic is exercised
 * without requiring a browser or opening the application.
 */

import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { readFileSync } from "node:fs";

import {
  keyboardExperience,
  keyboardExperienceActive,
  keyboardExperienceDecorations,
  keyboardImageSourceClass,
  keyboardLinkEditingBlockClass,
  keyboardLinkHrefAttribute,
  keyboardLinkHiddenClass,
  keyboardLinkMarkerClass,
  keyboardLinkPreviewClass,
  keyboardLinkSourceMarkers,
  keyboardLinkSourceText,
  linkTailInputPosition,
  parseKeyboardLinkSource,
  sourceImageAtCaret,
  sourceLinkAtCaret,
} from "@nota-md/core/editor/keyboard-experience";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass++;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    fail++;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function equal(actual: unknown, expected: unknown, description: string): void {
  if (actual !== expected) {
    throw new Error(`${description}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    text: { group: "inline" },
    image: {
      group: "inline",
      inline: true,
      atom: true,
      attrs: { src: { default: "" } },
    },
  },
  marks: {
    link: {
      attrs: { href: {} },
      inclusive: false,
    },
  },
});

const linkType = schema.marks.link!;
const imageType = schema.nodes.image!;

function linkState(position: number): EditorState {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [
      schema.text("GFM", [linkType.create({ href: "https://github.com" })]),
      schema.text(" tail"),
    ]),
  ]);
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, position),
  });
}

console.log("Keyboard experience");

testCase("link source appears at the start, inside, and immediately after the link", () => {
  for (const position of [1, 3, 4]) {
    equal(sourceLinkAtCaret(linkState(position))?.href, "https://github.com", `position ${position}`);
  }
});

testCase("normal text outside the link does not reveal source", () => {
  equal(sourceLinkAtCaret(linkState(5)), null, "first trailing character");
  equal(sourceLinkAtCaret(linkState(9)), null, "paragraph end beyond trailing text");
});

testCase("only the visual link tail forces following text outside the label", () => {
  equal(linkTailInputPosition(linkState(1)), null, "link start");
  equal(linkTailInputPosition(linkState(2)), null, "inside label");
  equal(linkTailInputPosition(linkState(4)), 4, "immediately after label");
  equal(linkTailInputPosition(linkState(5)), null, "already in trailing text");
});

testCase("a nonempty selection stays in its normal rendered form", () => {
  const base = linkState(1);
  const selection = TextSelection.create(base.doc, 1, 2);
  equal(sourceLinkAtCaret(EditorState.create({ schema, doc: base.doc, selection })), null, "selected label");
});

testCase("image selection reveals its source target", () => {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("A"), imageType.create(), schema.text("B")]),
  ]);
  const state = EditorState.create({
    schema,
    doc,
    selection: NodeSelection.create(doc, 2),
  });
  equal(sourceImageAtCaret(state)?.from, 2, "selection start");
  equal(sourceImageAtCaret(state)?.to, 3, "selection end");
});

testCase("empty carets on either side of an image reveal the same source target", () => {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("A"), imageType.create(), schema.text("B")]),
  ]);
  for (const position of [2, 3]) {
    const state = EditorState.create({
      schema,
      doc,
      selection: TextSelection.create(doc, position),
    });
    equal(sourceImageAtCaret(state)?.from, 2, `position ${position} start`);
    equal(sourceImageAtCaret(state)?.to, 3, `position ${position} end`);
  }
});

testCase("active link hides its rendered mark and inserts a source editor widget", () => {
  const state = linkState(2);
  const before = state.doc.textContent;
  let renders = 0;
  const decorations = keyboardExperienceDecorations(state, () => {
    renders++;
    return {
      dom: {} as HTMLElement,
      stopEvent: () => true,
      sync: () => {},
      destroy: () => {},
    };
  }, true).find();
  equal(decorations.length, 3, "block class, hidden mark, source widget");
  const block = decorations.find(
    (item) =>
      (item.type as { attrs?: { class?: string } }).attrs?.class ===
      keyboardLinkEditingBlockClass,
  );
  equal(block !== undefined, true, "active block marker");
  const hidden = decorations.find(
    (item) =>
      (item.type as { attrs?: { class?: string } }).attrs?.class ===
      keyboardLinkHiddenClass,
  );
  const widget = decorations.find((item) => item.from === item.to);
  equal((hidden?.type as { attrs?: { class?: string } }).attrs?.class, keyboardLinkHiddenClass, "hidden class");
  equal(widget !== undefined, true, "source widget");
  equal(renders, 1, "one source editor");
  equal(state.doc.textContent, before, "document text");
});

testCase("inactive boundary keeps the real link and shows a non-editable source preview", () => {
  const state = linkState(4);
  const decorations = keyboardExperienceDecorations(state).find();
  equal(decorations.length, 1, "one preview decoration");
  const decorationType = decorations[0]?.type as {
    attrs?: Record<string, string>;
  } | undefined;
  equal(decorationType?.attrs?.class, keyboardLinkPreviewClass, "preview class");
  equal(
    decorationType?.attrs?.[keyboardLinkHrefAttribute],
    "https://github.com",
    "preview href",
  );
});

testCase("newly completed link stays in preview mode; explicit navigation activates the editor", () => {
  const state = linkState(4);
  equal(keyboardExperienceActive(true, true, true, state), false, "typing `)` stays safe for the next character");
  equal(keyboardExperienceActive(false, false, true, state), true, "click or arrow activates source editing");
  equal(keyboardExperienceActive(false, false, false, state, true), true, "explicit activation");
});

testCase("image decoration carries the class consumed by the source textarea CSS", () => {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [imageType.create()]),
  ]);
  const state = EditorState.create({
    schema,
    doc,
    selection: NodeSelection.create(doc, 1),
  });
  const decorations = keyboardExperienceDecorations(state).find();
  equal(decorations.length, 1, "one node decoration");
  const decorationType = decorations[0]?.type as { attrs?: { class?: string } } | undefined;
  equal(decorationType?.attrs?.class, keyboardImageSourceClass, "class");
});

testCase("link marker class is shared by both visual boundaries", () => {
  equal(keyboardLinkMarkerClass, "nota-keyboard-link-source", "class");
});

testCase("visual markers preserve GFM's [label](destination) order", () => {
  const [opening, closing] = keyboardLinkSourceMarkers("https://github.com");
  equal(`${opening}GFM${closing}`, "[GFM](https://github.com)", "source order");
});

testCase("source text can be edited and parsed back into the same link", () => {
  const source = keyboardLinkSourceText({
    from: 1,
    to: 4,
    label: "gfm",
    href: "https://github.com",
  });
  equal(source, "[gfm](https://github.com)", "source");
  const parsed = parseKeyboardLinkSource(source);
  equal(parsed?.label, "gfm", "label");
  equal(parsed?.href, "https://github.com", "href");
});

testCase("the optional plugin is not installed when disabled", () => {
  equal(keyboardExperience(false).length, 0, "disabled plugin list");
});

testCase("the editor, settings and click path are wired to the same switch", () => {
  const assemble = readFileSync("node_modules/@nota-md/core/src/editor/assemble.ts", "utf8");
  const area = readFileSync("src/ui/EditorArea.tsx", "utf8");
  const pane = readFileSync("src/ui/EditorPane.tsx", "utf8");
  const create = readFileSync("node_modules/@nota-md/core/src/editor/create.ts", "utf8");
  const clicks = readFileSync("src/ui/useLinkClick.ts", "utf8");
  const settingsPane = readFileSync("src/ui/settings/panes/EditorPane.tsx", "utf8");
  const rustSettings = readFileSync("src-tauri/src/settings/editor.rs", "utf8");

  equal(
    assemble.includes("linkSourceReveal") &&
      assemble.includes("linkSourceNodePlugins"),
    true,
    "Textus-style link source plugin",
  );
  equal(area.includes("keyboard_experience"), true, "settings passed to editor");
  equal(
    create.includes("options.keyboardExperience ?? true"),
    true,
    "standalone editor defaults keyboard experience on",
  );
  equal(
    area.includes("settings?.editor?.keyboard_experience ?? true"),
    true,
    "editor area fallback defaults keyboard experience on",
  );
  equal(pane.includes("keyboardExperience"), true, "editor option");
  equal(clicks.includes("if (keyboardExperience)"), true, "click keeps editing");
  equal(
    clicks.includes("if (keyboardExperience) return;"),
    true,
    "ordinary link click keeps the native inline source selection",
  );
  equal(settingsPane.includes("keyboard_experience"), true, "settings switch");
  equal(rustSettings.includes("pub keyboard_experience: bool"), true, "persisted setting");
  equal(
    rustSettings.includes("keyboard_experience: true"),
    true,
    "new settings default keyboard experience on",
  );
});

testCase("styles reveal both media kinds without touching document text", () => {
  const marks = readFileSync("node_modules/@nota-md/core/src/styles/marks.css", "utf8");
  const source = readFileSync("node_modules/@nota-md/core/src/editor/keyboard-experience.ts", "utf8");
  const reveal = readFileSync("node_modules/@nota-md/core/src/editor/link-source-reveal.ts", "utf8");
  const linkEdit = readFileSync("node_modules/@nota-md/core/src/editor/link-edit.ts", "utf8");
  const video = readFileSync("node_modules/@nota-md/core/src/styles/video.css", "utf8");
  equal(marks.includes(".nota-keyboard-link-source"), true, "link source style");
  equal(marks.includes(".nota-link-source-label"), true, "link-source label style");
  equal(
    marks.includes("caret-color: var(--accent) !important"),
    true,
    "source caret escapes the transparent editor caret rule",
  );
  equal(
    marks.includes("--nota-rendered-link-color"),
    true,
    "source label uses the rendered link color",
  );
  equal(marks.includes(".nota-keyboard-link-source-ruler"), true, "pixel-width ruler");
  equal(marks.includes(".nota-keyboard-link-source-mirror"), true, "styled source mirror");
  equal(
    marks.includes("-webkit-text-fill-color: transparent"),
    true,
    "input text sits over the mirror",
  );
  equal(
    marks.includes("-webkit-appearance: none") &&
      marks.includes("background: transparent !important") &&
      marks.includes("border-radius: 0"),
    true,
    "the link source input can expose native WebKit field chrome",
  );
  equal(source.includes("fitInlineSourceWidth"), true, "source uses measured text width");
  equal(source.includes("input.size ="), false, "source no longer uses character columns");
  equal(source.includes("if (!box.isConnected) return;"), true, "detached widget is not measured");
  equal(source.includes('input.addEventListener("focus", resize)'), true, "refocus remeasures");
  equal(source.includes("redrawAfterMount"), true, "reattach remeasures");
  equal(source.includes("event.stopPropagation()"), true, "source events do not reach Vim");
  equal(source.includes("handleDOMEvents"), true, "click can focus the source surface");
  equal(source.includes("keyboardLinkPreviewClass"), true, "whole preview is a click target");
  equal(
    source.includes("linkTailInputPosition(view.state)"),
    true,
    "WebKit DOM drift is corrected at the link tail",
  );
  equal(source.includes('pendingDirection = "position"'), true, "click uses the link selection");
  equal(
    reveal.includes("Math.min(end - 1, start + 2)"),
    true,
    "ArrowRight enters the visible source after its opening bracket in one step",
  );
  equal(source.includes("focusLatestWhenReady"), true, "focus waits across layout frames");
  equal(
    source.includes("focusLatestWhenReady(view, direction)"),
    true,
    "the first Left at a link edge does not focus the new source editor",
  );
  equal(source.includes('"nota-focus-link-source"'), true, "direct source focus event");
  equal(
    source.includes(".setMeta(VIM_INPUT_META, true)"),
    true,
    "source commits survive Vim transaction filtering",
  );
  equal(marks.includes(".nota-keyboard-link-label"), true, "label uses link emphasis");
  equal(marks.includes(".nota-keyboard-link-href"), true, "href uses the link source style");
  equal(reveal.includes('class: "nota-link-source-href"'), true, "inline destination styling");
  for (const selector of [
    ".nota-link-source-href",
    ".nota-keyboard-link-href",
    '.nota-keyboard-link-preview::before',
    '.nota-keyboard-link-preview::after',
  ]) {
    const start = selector.startsWith(".nota-keyboard-link-preview")
      ? marks.indexOf(selector)
      : marks.lastIndexOf(selector);
    const open = marks.indexOf("{", start);
    const close = marks.indexOf("}", open);
    const style = start >= 0 && open > start && close > open
      ? marks.slice(open, close)
      : "";
    equal(
      /color:\s*var\(\s*--nota-inline-link-color,\s*var\(\s*--nota-rendered-link-color,\s*var\(\s*--link\s*\)\s*\)\s*\)\s*;/.test(
        style,
      ),
      true,
      `${selector} does not use the theme link color`,
    );
  }
  const syntaxStart = marks.lastIndexOf(".nota-link-source-syntax");
  const syntaxOpen = marks.indexOf("{", syntaxStart);
  const syntaxClose = marks.indexOf("}", syntaxOpen);
  const syntaxStyle =
    syntaxStart >= 0 && syntaxOpen > syntaxStart && syntaxClose > syntaxOpen
      ? marks.slice(syntaxOpen, syntaxClose)
      : "";
  equal(
    /color:\s*var\(--doc-fg,\s*var\(--fg\)\)\s*;/.test(syntaxStyle),
    true,
    "Markdown brackets use the normal document text color",
  );
  equal(
    /\.nota-keyboard-link-source-mirror,[\s\S]*?\.nota-keyboard-link-source\s*\{[^}]*--nota-rendered-link-color[\s\S]*?var\(\s*--link\s*\)/s.test(
      marks,
    ),
    true,
    "the keyboard-link mirror does not inherit the theme link color",
  );
  equal(
    source.includes("--nota-inline-link-color") &&
      source.includes("renderedInlineLinkColor(view, anchor ?? null)") &&
      linkEdit.includes("getComputedStyle(element).color") &&
      linkEdit.includes("color:var(--link)"),
    true,
    "link source editing does not snapshot a theme-specific rendered link color",
  );
  const docTheme = readFileSync("src/styles/doc-theme.ts", "utf8");
  equal(
    docTheme.includes("--nota-rendered-link-color") &&
      docTheme.includes("https://nota.invalid/"),
    true,
    "the document theme does not publish its rendered link color",
  );
  equal(
    marks.includes(".nota-keyboard-link-editing-block"),
    true,
    "source mode suppresses Vim block cursor",
  );
  equal(marks.includes(".nota-keyboard-link-original"), true, "rendered link hidden while editing source");
  equal(video.includes(".nota-keyboard-media-source"), true, "image source style");
  equal(video.includes("display: block;"), true, "image source becomes visible");
});

testCase("form controls keep their own undo and redo shortcuts", () => {
  const accel = readFileSync("src/ui/accel.ts", "utf8");
  const start = accel.indexOf("export function isOutsideEditor");
  const next = accel.indexOf("export function", start + 1);
  const helper = accel.slice(start, next < 0 ? undefined : next);
  equal(
    helper.indexOf('el.closest("input, textarea, select")') <
      helper.indexOf('el.closest(".editor-pane")'),
    true,
    "an input inside the editor pane still reaches the app shortcut layer",
  );
  equal(
    helper.includes("[contenteditable='true'], [contenteditable='plaintext-only']"),
    true,
    "ordinary contenteditable controls are not excluded",
  );
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
