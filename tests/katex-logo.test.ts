import katex from "katex";
import { readFileSync } from "node:fs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const html = katex.renderToString("\\LaTeX", {
  displayMode: true,
  throwOnError: false,
});

assert(
  html.includes("<mtext>LaTeX</mtext>"),
  "the accessible text for \\LaTeX is not the official LaTeX wordmark",
);
assert(
  (html.match(/class="vlist-t/g) ?? []).length >= 2,
  "the official \\LaTeX logo no longer uses its nested vertical layout",
);
assert(
  html.includes("vlist-t2"),
  "the lowered E in the official \\LaTeX logo is missing",
);
assert(
  html.includes("size3"),
  "the raised A in the official \\LaTeX logo is missing",
);

const renderTarget = readFileSync("src/editor/math-render-target.ts", "utf8");
assert(
  renderTarget.includes("renderCommonStyle(source, previewSurface(target) ?? target, option)"),
  "KaTeX does not render through the DOM path that preserves inline layout styles",
);
assert(
  !renderTarget.includes("htmlRoot.innerHTML = html"),
  "KaTeX layout is assembled through HTML style attributes again",
);

console.log("KaTeX preserves the official \\LaTeX logo layout");
