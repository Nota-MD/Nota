import { readFileSync } from "node:fs";

import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";

import { keyboardEntryPosition } from "../src/editor/code-block-boundary";
import {
  deleteDiagramBeforeEmptyTextBlock,
  imageTableConvertReplace,
  isMermaidFenceLanguage,
  mermaidSourceForLanguage,
} from "../src/editor/diagram-node";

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

testCase("typed sequence and flow fences use the same alias gate", () => {
  const source = readFileSync("src/editor/diagram-node.ts", "utf8");
  const view = readFileSync("src/editor/diagram-view.ts", "utf8");
  assert(
    source.includes("new InputRule(/^```([A-Za-z][A-Za-z0-9-]*)$/"),
    "diagram input rule is still hard-coded to mermaid",
  );
  assert(
    source.includes("const language = diagramLanguageFromFence(match[1]);") &&
      source.includes("if (!language) return null;"),
    "typed diagram aliases do not share the language gate",
  );
  assert(view.includes("drawExternal(languageName, source2)"), "external diagrams bypass the shared frame");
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

testCase("Up and Down enter a diagram from either adjacent paragraph", () => {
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
        selection: TextSelection.create(doc, before.nodeSize + image.nodeSize + 1),
      }),
      "ArrowUp",
    ) === before.nodeSize,
    "ArrowUp from the following paragraph did not target the diagram",
  );
  const view = readFileSync("src/editor/diagram-view.ts", "utf8");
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

testCase("diagram errors keep the native bomb and never discard invalid source", () => {
  const view = readFileSync("src/editor/diagram-view.ts", "utf8");
  const renderer = readFileSync("src/editor/diagram-render.ts", "utf8");
  const create = readFileSync("src/editor/create.ts", "utf8");
  assert(
    renderer.includes("document.querySelector(`#d${editNumber} svg`)?.outerHTML"),
    "the native Mermaid bomb SVG is discarded before it can be displayed",
  );
  assert(
    view.includes("if (result2.imageShape)") &&
      view.includes("preview.innerHTML = result2.imageShape") &&
      view.includes("fitDiagramToPreview()"),
    "the diagram view does not show the native error graphic",
  );
  assert(
    renderer.includes("errorBkgColor: theme.danger") &&
      renderer.includes("errorTextColor: theme.danger"),
    "the native bomb and message do not follow the document danger color",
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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;

