import { readFileSync } from "node:fs";

import { renderMath, renderMathToHtml } from "../src/editor/mathjax-engine";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const wordmark = renderMathToHtml("\\LaTeX", { displayMode: true });
assert(!wordmark.error, "valid LaTeX wordmark was reported as an error");
assert(wordmark.html.includes("<mjx-container"), "MathJax did not emit an mjx-container");
assert(wordmark.html.includes("<svg"), "MathJax did not emit SVG output");
assert(wordmark.html.includes('data-mml-node="math"'), "MathJax output lacks the math tree");
assert(!wordmark.html.toLowerCase().includes("katex"), "MathJax output still contains KaTeX markup");

const invalid = renderMathToHtml("\\frac{a}", { displayMode: true });
assert(invalid.error, "an incomplete fraction was not reported as an error");
assert(
  invalid.html.includes('data-mml-node="mfrac"'),
  "the renderable fraction was discarded instead of being kept",
);
assert(
  invalid.html.includes("nota-math-error-message"),
  "the partial result has no error message",
);
assert(
  invalid.html.includes("Missing argument for \\frac"),
  "the error message was lost or escaped incorrectly",
);

const unclosed = renderMathToHtml("x^{", { displayMode: true });
assert(unclosed.error, "an unclosed group was not reported as an error");
assert(
  unclosed.html.includes('data-mml-node="msup"') ||
    unclosed.html.includes('data-mml-node="mrow"'),
  "a recoverable superscript did not keep its renderable part",
);

const target = { innerHTML: "" } as unknown as HTMLElement;
assert(!renderMath("E=mc^2", target), "valid math should not report an error");
assert(target.innerHTML.includes("<math") || target.innerHTML.includes("data-mml-node"), "MathJax did not write the target");

const renderTarget = readFileSync("src/editor/math-render-target.ts", "utf8");
assert(
  renderTarget.includes("const surface = previewSurface(target)") &&
    renderTarget.includes("renderCommonStyle(source, surface ?? target, option)"),
  "MathJax does not render through the shared preview surface",
);
assert(
  renderTarget.includes('attachShadow({ mode: "open" })'),
  "preview isolation is missing",
);
assert(
  renderTarget.includes("data-nota-mathjax-surface"),
  "preview has no MathJax surface marker",
);

console.log("MathJax renders SVG, preserves recoverable parts and reports fixed error styling");
