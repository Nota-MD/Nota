import { readFileSync } from "node:fs";

import {
  completeHtmlTagInput,
  insideMarkdownFence,
  isHtmlTagLanguage,
} from "../src/editor/html-tag-complete";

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
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message}\n      expected=${JSON.stringify(expected)}\n      actual=${JSON.stringify(actual)}`,
    );
  }
}

console.log("\n[HTML tag completion]");

testCase("block tags gain an indented empty body", () => {
  const source = "  <div";
  equal(
    completeHtmlTagInput(source, source.length, source.length, ">"),
    {
      from: source.length,
      to: source.length,
      insert: ">\n      \n  </div>",
      selection: source.length + 8,
    },
    "block completion",
  );
});

testCase("inline containers close on the same line", () => {
  equal(
    completeHtmlTagInput("<span", 5, 5, ">"),
    {
      from: 5,
      to: 5,
      insert: "></span>",
      selection: 6,
    },
    "inline completion",
  );
});

testCase("a ProseMirror paragraph keeps multiline HTML on one source line", () => {
  equal(
    completeHtmlTagInput("<div", 4, 4, ">", { indentBlockBodies: false }),
    {
      from: 4,
      to: 4,
      insert: "></div>",
      selection: 5,
    },
    "paragraph completion",
  );
});

testCase("void elements remain unclosed", () => {
  equal(completeHtmlTagInput("<br", 3, 3, ">"), null, "br");
  equal(completeHtmlTagInput("<img", 4, 4, ">"), null, "img");
  equal(completeHtmlTagInput("<hr", 3, 3, ">"), null, "hr");
});

testCase("typing slash after the tag name self-closes", () => {
  equal(
    completeHtmlTagInput("<source", 7, 7, "/"),
    {
      from: 7,
      to: 7,
      insert: "/>",
      selection: 9,
    },
    "self close",
  );
});

testCase("existing closing tags do not duplicate", () => {
  const source = "<div></div>";
  equal(completeHtmlTagInput(source, 4, 4, ">"), null, "existing close");
});

testCase("quoted greater-than signs are not treated as tag ends", () => {
  const source = `<div title=">">`;
  equal(completeHtmlTagInput(source, 12, 12, ">"), null, "opening already complete");
});

testCase("non-empty selections remain untouched", () => {
  equal(completeHtmlTagInput("<div", 1, 4, ">"), null, "selection");
});

testCase("closing and declaration syntaxes remain untouched", () => {
  equal(completeHtmlTagInput("</div", 5, 5, ">"), null, "closing tag");
  equal(completeHtmlTagInput("<!DOCTYPE", 9, 9, ">"), null, "declaration");
  equal(completeHtmlTagInput("<!-- note", 9, 9, ">"), null, "comment");
});

testCase("Markdown fences exclude HTML completion", () => {
  const source = "```html\n<div\n```";
  equal(insideMarkdownFence(source, source.indexOf("<div") + 4), true, "inside fence");
  equal(insideMarkdownFence("<div", 4), false, "outside fence");
});

testCase("HTML-like CodeMirror languages are explicit", () => {
  for (const language of ["html", "htmlmixed", "xml", "svg", "vue"]) {
    equal(isHtmlTagLanguage(language), true, language);
  }
  equal(isHtmlTagLanguage("markdown"), false, "markdown");
  equal(isHtmlTagLanguage("javascript"), false, "javascript");
});

testCase("editable WYSIWYG, source and HTML block paths install the shared rule", () => {
  const assemble = readFileSync(`${process.cwd()}/src/editor/assemble.ts`, "utf8");
  const source = readFileSync(`${process.cwd()}/src/editor/source.ts`, "utf8");
  const codeBlock = readFileSync(`${process.cwd()}/src/editor/code-block-cm.ts`, "utf8");
  if (!assemble.includes("htmlTagCompletionInput(htmlTagAutocomplete)")) {
    throw new Error("WYSIWYG completion is not mounted");
  }
  if (
    !readFileSync(`${process.cwd()}/src/editor/html-tag-input.ts`, "utf8").includes(
      "{ indentBlockBodies: false }",
    )
  ) {
    throw new Error("WYSIWYG completion can insert newlines into one paragraph");
  }
  if (!source.includes("completeHtmlTagInput(")) {
    throw new Error("source completion is not mounted");
  }
  if (!codeBlock.includes("isHtmlTagLanguage(language)")) {
    throw new Error("HTML source-editor completion is not language-gated");
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
