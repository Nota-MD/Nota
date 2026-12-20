import { readFileSync } from "node:fs";

import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, NodeSelection, TextSelection } from "@milkdown/kit/prose/state";

import { keyboardEntryPosition } from "@nota-md/core/editor/code-block-boundary";
import {
  createTypedDiagramBlock,
  deleteDiagramBeforeEmptyTextBlock,
  imageTableConvertReplace,
  isMermaidFenceLanguage,
  mermaidSourceForLanguage,
} from "@nota-md/core/editor/diagram-node";

let passed = 0;
let failed = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (error) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

console.log("\n[Mermaid diagram aliases]");

testCase("sequence and flow fence aliases are recognized", () => {
  for (const language of [
    "mermaid",
    "sequence",
    "sequence-diagram",
    "sequenceDiagram",
    "flow",
    "flow-chart",
    "flowchart",
    " FLOWCHART ",
    "stateDiagram-v2",
    "classDiagram",
    "erDiagram",
    "gantt",
    "mindmap",
    "gitGraph",
    "architecture-beta",
  ]) {
    assert(isMermaidFenceLanguage(language), `${language} was not recognized`);
  }
  assert(!isMermaidFenceLanguage("typescript"), "ordinary code language was captured");
  assert(!isMermaidFenceLanguage(""), "empty language was captured");
});

testCase("external diagram fences enter the same frame", () => {
  const tree = {
    type: "root",
    children: [
      { type: "code", lang: "plantuml", value: "@startuml\nA -> B\n@enduml" },
      { type: "code", lang: "dot", value: "digraph { A -> B }" },
    ],
  };
  imageTableConvertReplace(tree as never);
  assert(tree.children[0]?.type === "diagram", "PlantUML fence did not enter the diagram frame");
  assert(tree.children[1]?.type === "diagram", "Graphviz fence did not enter the diagram frame");
  assert(
    (tree.children[0] as { data?: { language?: string } }).data?.language === "plantuml",
    "PlantUML engine marker was lost",
  );
  assert(
    (tree.children[1] as { data?: { language?: string } }).data?.language === "graphviz",
    "Graphviz engine marker was lost",
  );
});

testCase("sequence and flow fences convert to diagram nodes", () => {
  const tree = {
    type: "root",
    children: [
      { type: "code", lang: "sequence", value: "sequenceDiagram\nA->>B: hi" },
      { type: "code", lang: "flowchart", value: "flowchart TD\nA-->B" },
      { type: "code", lang: "ts", value: "const x = 1" },
    ],
  };
  imageTableConvertReplace(tree as never);
  assert(tree.children[0]?.type === "diagram", "sequence fence was not converted");
  assert(tree.children[1]?.type === "diagram", "flowchart fence was not converted");
  assert(tree.children[2]?.type === "code", "ordinary code fence was converted");
});

testCase("typed diagram fences wait for Enter and use the shared alias gate", () => {
  const source = readFileSync("node_modules/@nota-md/core/src/editor/diagram-node.ts", "utf8");
  const view = readFileSync("node_modules/@nota-md/core/src/editor/diagram-view.ts", "utf8");
  assert(
    !source.includes("new InputRule("),
    "diagram fence still commits before Enter",
  );
  assert(
    source.includes("export const diagramFenceEnter = $prose(") &&
      source.includes('event.key !== "Enter"'),
    "diagram fence has no Enter-only entry point",
  );
  assert(
    source.includes("const language = match ? diagramLanguageFromFence(match[1]) : null;"),
    "typed diagram aliases do not share the language gate",
  );
  assert(view.includes("drawExternal(languageName, source2)"), "external diagrams bypass the shared frame");
});

testCase("a typed Mermaid fence stays text until Enter creates the empty diagram", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
      diagram: {
        content: "text*",
        group: "block",
        atom: true,
        attrs: {
          value: { default: "" },
          identity: { default: "" },
          language: { default: "mermaid" },
        },
      },
    },
  });
  const fence = "```mermaid";
  const paragraph = schema.nodes.paragraph?.create(null, schema.text(fence));
  assert(paragraph, "paragraph fixture is missing");
  const doc = schema.nodes.doc?.create(null, [paragraph]);
  assert(doc, "document fixture is missing");
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, fence.length + 1),
  });
  const entry = createTypedDiagramBlock(state);
  assert(entry, "Enter did not create a diagram transaction");
  const next = state.apply(entry.transaction);
  assert(
    next.doc.firstChild?.type.name === "diagram",
    "typed fence did not become a diagram on Enter",
  );
  assert(
    next.selection instanceof NodeSelection,
    "new diagram did not start with a node selection",
  );
  assert(
    next.doc.firstChild?.attrs.value === "" &&
      next.doc.firstChild?.attrs.language === "mermaid",
    "new Mermaid diagram did not start empty with its language",
  );

  const code = schema.nodes.paragraph?.create(null, schema.text("```js"));
  assert(code, "ordinary code fence fixture is missing");
  const codeDoc = schema.nodes.doc?.create(null, [code]);
  assert(codeDoc, "ordinary code fence document is missing");
  const codeState = EditorState.create({
    schema,
    doc: codeDoc,
    selection: TextSelection.create(codeDoc, 6),
  });
  assert(
    createTypedDiagramBlock(codeState) === null,
    "ordinary code fence was converted to a diagram",
  );
});

testCase("sequence and flow aliases supply the missing Mermaid header", () => {
  assert(
    mermaidSourceForLanguage("sequence", "A->>B: hello") === "sequenceDiagram\nA->>B: hello",
    "sequenceDiagram header was not supplied",
  );
  assert(
    mermaidSourceForLanguage("flowchart", "A-->B") === "flowchart TD\nA-->B",
    "flowchart header and direction were not supplied",
  );
  assert(
    mermaidSourceForLanguage("sequence", "sequenceDiagram\nA->>B: hello") ===
      "sequenceDiagram\nA->>B: hello",
    "an existing sequenceDiagram header was duplicated",
  );
  assert(
    mermaidSourceForLanguage("mermaid", "对象A->对象B：你好") ===
      "sequenceDiagram\n对象A->对象B：你好",
    "headerless mermaid sequence syntax was not inferred",
  );
  assert(
    mermaidSourceForLanguage("mermaid", "A-->B") === "flowchart TD\nA-->B",
    "headerless mermaid flow syntax was not inferred",
  );
  assert(
    mermaidSourceForLanguage("mermaid", "flowchart LR\nA-->B") === "flowchart LR\nA-->B",
    "mermaid flowchart with an explicit header was duplicated",
  );
  assert(
    mermaidSourceForLanguage("mermaid", "sequenceDiagram\nA->>B: hello") ===
      "sequenceDiagram\nA->>B: hello",
    "mermaid sequence with an explicit header was duplicated",
  );
});

testCase("Backspace in an empty paragraph after a diagram removes that diagram", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
      diagram: {
        content: "text*",
        group: "block",
        atom: true,
        attrs: {
          value: { default: "" },
          identity: { default: "" },
          language: { default: "mermaid" },
        },
      },
    },
  });
  const diagram = schema.nodes.diagram?.create({
    value: "not valid",
    identity: "diagram-test",
    language: "mermaid",
  });
  const paragraph = schema.nodes.paragraph?.create();
  const doc = schema.nodes.doc?.create(null, [diagram, paragraph]);
  assert(doc, "fixture document was not created");
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 3),
  });
  const transaction = deleteDiagramBeforeEmptyTextBlock(state);
  assert(transaction, "Backspace did not produce a diagram-deletion transaction");
  assert(
    transaction.doc.childCount === 1 &&
      transaction.doc.firstChild?.type.name === "paragraph",
    "diagram deletion did not leave the empty paragraph",
  );
  assert(
    transaction.selection.empty && transaction.selection.from === 1,
    "the caret did not remain at the start of the surviving paragraph",
  );
});

testCase("arrow keys enter a diagram from adjacent paragraphs", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
      diagram: {
        content: "text*",
        group: "block",
        atom: true,
        attrs: {
          value: { default: "" },
          identity: { default: "" },
          language: { default: "mermaid" },
        },
      },
    },
  });
  const paragraph = schema.nodes.paragraph;
  const diagram = schema.nodes.diagram;
  assert(paragraph && diagram, "fixture node types are missing");
  const before = paragraph.create(null, schema.text("before"));
  const image = diagram.create({
    value: "graph TD; A-->B",
    identity: "diagram-entry",
    language: "mermaid",
  });
  const after = paragraph.create(null, schema.text("after"));
  const doc = schema.nodes.doc?.create(null, [before, image, after]);
  assert(doc, "fixture document was not created");
  assert(
    keyboardEntryPosition(
      EditorState.create({
        schema,
        doc,
        selection: TextSelection.create(doc, 7),
      }),
      "ArrowDown",
    ) === before.nodeSize,
    "ArrowDown from the preceding paragraph did not target the diagram",
  );
  assert(
    keyboardEntryPosition(
      EditorState.create({
        schema,
        doc,
        selection: TextSelection.create(doc, before.nodeSize - 1),
      }),
      "ArrowRight",
    ) === before.nodeSize,
    "ArrowRight from the preceding paragraph did not target the diagram",
  );
  assert(
    keyboardEntryPosition(
      EditorState.create({
        schema,
        doc,
        selection: TextSelection.create(doc, before.nodeSize + image.nodeSize + 1),
      }),
      "ArrowUp",
    ) === before.nodeSize,
    "ArrowUp from the following paragraph did not target the diagram",
  );
  assert(
    keyboardEntryPosition(
      EditorState.create({
        schema,
        doc,
        selection: TextSelection.create(doc, before.nodeSize + image.nodeSize + 1),
      }),
      "ArrowLeft",
    ) === before.nodeSize,
    "ArrowLeft from the following paragraph did not target the diagram",
  );
  const view = readFileSync("node_modules/@nota-md/core/src/editor/diagram-view.ts", "utf8");
  assert(
    view.includes('dom.addEventListener("nota-code-block-focus", focusSource)') &&
      view.includes('dom.removeEventListener("nota-code-block-focus", focusSource)'),
    "diagram keyboard entry does not focus and clean up its source editor",
  );
  assert(
    view.includes("dom.addEventListener(\"mousedown\", handleDiagramMouseDown)") &&
      view.includes("dom.removeEventListener(\"mousedown\", handleDiagramMouseDown)") &&
      view.includes("sourceShell.contains(target)"),
    "left-clicking the diagram frame outside its preview does not enter source mode",
  );
});

testCase("diagram errors use the dedicated Mermaid 11 bomb and never discard invalid source", () => {
  const view = readFileSync("node_modules/@nota-md/core/src/editor/diagram-view.ts", "utf8");
  const renderer = readFileSync("node_modules/@nota-md/core/src/editor/diagram-render.ts", "utf8");
  const bomb = readFileSync(
    "node_modules/@nota-md/core/src/editor/mermaid-error-diagram.ts",
    "utf8",
  );
  const create = readFileSync("node_modules/@nota-md/core/src/editor/create.ts", "utf8");
  const css = readFileSync("node_modules/@nota-md/core/src/styles/diagram.css", "utf8");
  assert(
    renderer.includes('from "@/editor/mermaid-error-diagram"') &&
      renderer.includes("mermaidErrorDiagramSvg(clearMessage, editNumber)") &&
      !renderer.includes("errorBombPaths"),
    "render failures do not use the isolated Mermaid 11 error diagram",
  );
  assert(
    bomb.includes("viewBoxWidth: 2412") &&
      bomb.includes("viewBoxHeight: 512") &&
      bomb.includes("maxWidth: 512") &&
      bomb.includes('"Syntax error in text"') &&
      bomb.includes("mermaid version ${version}"),
    "the classic Mermaid 11 bomb geometry or labels changed",
  );
  assert(
    view.includes("if (result2.imageShape)") &&
      view.includes("installRenderedSvg(preview, result2.imageShape)") &&
      view.includes("fitDiagramToPreview()") &&
      view.includes('detail.className = "nota-diagram-error-detail"') &&
      view.includes("detail.textContent = `ERROR: ${result2.clearMessage}`"),
    "the diagram view does not show the native bomb with its full error message",
  );
  assert(
    css.includes(".error-icon") &&
      css.includes(".error-text") &&
      css.includes(".nota-diagram-error-detail") &&
      css.includes("fill: var(--danger);") &&
      css.includes("stroke: var(--danger);") &&
      !css.includes(".error-frame"),
    "the error bomb and message do not follow the document danger color",
  );
  assert(
    renderer.includes("clearRemoveRemnantKeep(editNumber)") &&
      view.includes("your source is untouched in the document"),
    "Mermaid render failure leaks generated nodes or discards the source",
  );
  assert(
    view.includes("pendingDiagramFlushes.add(firstDispatch)") &&
      view.includes("export function flushPendingDiagramSources"),
    "pending diagram source cannot be flushed before serialization",
  );
  const flushAt = create.indexOf("flushPendingDiagramSources();");
  const serializeAt = create.indexOf("serializer(view.state.doc)", flushAt);
  assert(
    flushAt >= 0 && serializeAt > flushAt,
    "getMarkdown does not flush pending diagram source before serializing",
  );
  assert(
    view.includes("if (isSaveShortcut(event))") &&
      view.includes("firstDispatch();"),
    "saving while the diagram source has focus can persist stale text",
  );
});

testCase("Mermaid SVG styles inherit the page CSP nonce", () => {
  const renderer = readFileSync("node_modules/@nota-md/core/src/editor/diagram-render.ts", "utf8");
  const view = readFileSync("node_modules/@nota-md/core/src/editor/diagram-view.ts", "utf8");
  assert(
    renderer.includes('import { pageNonce } from "@/styles/inline-style"') &&
      renderer.includes("style.nonce = nonce") &&
      renderer.includes("element.style.cssText = cssText"),
    "Mermaid does not attach the page nonce or restore blocked inline styles",
  );
  assert(
    view.includes("installRenderedSvg(preview, result2.imageShape)") &&
      !view.includes("preview.innerHTML = result2.imageShape"),
    "diagram frames still insert raw Mermaid SVG markup without CSP handling",
  );
});

testCase("Mermaid 11 bomb stays isolated from the Mermaid 13 dependency", () => {
  const source = readFileSync(
    "node_modules/@nota-md/core/src/editor/mermaid-error-diagram.ts",
    "utf8",
  );
  const dependency = JSON.parse(
    readFileSync("node_modules/mermaid/package.json", "utf8"),
  ) as { version: string };
  assert(
    source.includes("Mermaid 11.12.0 error diagram compatibility renderer") &&
      source.includes("without modifying or downgrading the installed Mermaid package"),
    "the Mermaid 11 port is not documented as an isolated compatibility module",
  );
  assert(dependency.version === "13.0.0", "Mermaid was downgraded instead of keeping 13.x");
  assert(
    !source.includes("@mermaid-js/mermaid-core") && !source.includes("node_modules/mermaid"),
    "the compatibility module edits or patches the installed Mermaid 13 package",
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;

