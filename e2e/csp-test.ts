import { renderMath } from "@nota-md/core/editor/mathjax-engine";
import {
  installRenderedSvg,
  render as renderMermaid,
} from "@nota-md/core/editor/diagram-render";
import { createSourceEditor } from "@nota-md/core/editor/source";
import "@nota-md/core/base.css";
import "@nota-md/core/editor.css";

const reportElement = document.querySelector<HTMLElement>("#nota-csp-report");
if (!reportElement) throw new Error("CSP E2E report mount is missing");
const report = reportElement;

const expectedNonce = "nota-e2e-csp";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function nextFrames(count = 2): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

function assertChtmlStyles(
  target: Element,
  stylesRoot: ParentNode,
  label: string,
): void {
  const sheet = stylesRoot.querySelector<HTMLStyleElement>(
    'style[data-nota-mathjax="nota-mathjax-chtml"]',
  );
  assert(sheet, `${label}: CHTML stylesheet is missing`);
  assert(
    sheet.nonce === expectedNonce,
    `${label}: CHTML stylesheet lost the page nonce (${JSON.stringify(sheet.nonce)})`,
  );

  const glyph = target.querySelector<HTMLElement>("mjx-c");
  assert(glyph, `${label}: CHTML glyph is missing`);
  const glyphStyle = getComputedStyle(glyph);
  assert(
    glyphStyle.display === "inline-block",
    `${label}: CHTML glyph display is ${JSON.stringify(glyphStyle.display)}`,
  );
  assert(
    glyphStyle.textAlign === "right",
    `${label}: CHTML glyph alignment is ${JSON.stringify(glyphStyle.textAlign)}`,
  );

  const kerning = target.querySelector<HTMLElement>("mjx-mspace");
  assert(kerning, `${label}: TeX kerning node is missing`);
  const marginRight = Number.parseFloat(getComputedStyle(kerning).marginRight);
  assert(
    marginRight < 0,
    `${label}: negative TeX kerning was blocked by CSP (${marginRight}px)`,
  );

  const block = target.querySelector<HTMLElement>("mjx-block");
  assert(block, `${label}: MathJax block layout node is missing`);
  const marginTop = Number.parseFloat(getComputedStyle(block).marginTop);
  assert(
    marginTop > 0,
    `${label}: MathJax block positioning was blocked by CSP (${marginTop}px)`,
  );
}

async function assertSourceEditorStyles(): Promise<void> {
  const root = document.documentElement;
  root.dataset.codeLineNumbers = "on";
  const pane = document.querySelector<HTMLElement>("#nota-csp-source");
  const mount = pane?.querySelector<HTMLElement>(".editor-mount");
  assert(mount, "source editor mount is missing");

  const source = createSourceEditor({
    root: mount,
    initialMarkdown: "# one\n\ntwo\n\nthree",
    sourceOverflow: "wrap",
  });
  try {
    source.focusAtStart();
    await nextFrames(4);

    const scroller = mount.querySelector<HTMLElement>(".cm-scroller");
    const content = mount.querySelector<HTMLElement>(".cm-content");
    const line = mount.querySelector<HTMLElement>(".cm-line");
    const number = Array.from(
      mount.querySelectorAll<HTMLElement>(
        ".cm-lineNumbers .cm-gutterElement",
      ),
    ).find((element) => element.textContent?.trim() === "1");
    assert(scroller && content && line && number, "source editor DOM is incomplete");

    const codeMirrorSheets = Array.from(
      document.head.querySelectorAll<HTMLStyleElement>("style"),
    ).filter(
      (sheet) =>
        !sheet.dataset.notaMathjax &&
        sheet.textContent?.includes(".cm-lineNumbers .cm-gutterElement"),
    );
    assert(codeMirrorSheets.length > 0, "CodeMirror did not inject its stylesheet");
    assert(
      codeMirrorSheets.every((sheet) => sheet.nonce === expectedNonce),
      `CodeMirror stylesheet lost the page nonce (${JSON.stringify(
        codeMirrorSheets.map((sheet) => sheet.nonce),
      )})`,
    );

    const scrollerStyle = getComputedStyle(scroller);
    const alignedToStart = ["flex-start", "start", "flow-start"].includes(
      scrollerStyle.alignItems,
    );
    assert(
      scrollerStyle.display === "flex" &&
        scrollerStyle.flexDirection === "row" &&
        alignedToStart,
      `CodeMirror scroller layout was blocked: display=${scrollerStyle.display}, ` +
        `direction=${scrollerStyle.flexDirection}, align=${scrollerStyle.alignItems}`,
    );

    const numberStyle = getComputedStyle(number);
    assert(
      numberStyle.minWidth === "20px" &&
        numberStyle.textAlign === "right" &&
        numberStyle.whiteSpace === "nowrap",
      `CodeMirror gutter rules were blocked: width=${numberStyle.minWidth}, ` +
        `align=${numberStyle.textAlign}, white-space=${numberStyle.whiteSpace}`,
    );

    const lineBox = line.getBoundingClientRect();
    const numberBox = number.getBoundingClientRect();
    assert(
      Math.abs(numberBox.top - lineBox.top) <= 2,
      `source line number is detached from its line: line=${lineBox.top}, number=${numberBox.top}`,
    );
    assert(
      numberBox.right <= content.getBoundingClientRect().left + 1,
      "source line number is not immediately before the content",
    );
  } finally {
    source.destroy();
    delete root.dataset.codeLineNumbers;
  }
}

async function assertMermaidStyles(): Promise<void> {
  const host = document.createElement("pre");
  host.className = "nota-diagram-preview";
  document.body.append(host);
  try {
    const result = await renderMermaid(
      "flowchart LR\n  A[Start] --> B[End]",
      {
        mode: "light",
        accent: "#1c71d8",
        danger: "#c01c28",
        fontFamily: "sans-serif",
        fontSize: 16,
        key: "csp-test",
      },
    );
    assert(result.state === "ok", "Mermaid CSP render failed");
    const svg = installRenderedSvg(host, result.imageShape);
    assert(svg, "Mermaid CSP SVG is missing");
    await nextFrames();

    const styles = Array.from(svg.querySelectorAll<SVGStyleElement>("style"));
    assert(
      styles.every((style) => style.nonce === expectedNonce),
      `Mermaid style lost the page nonce (${JSON.stringify(
        styles.map((style) => style.nonce),
      )})`,
    );
    const shape = svg.querySelector<SVGElement>(".node rect, .node polygon, .node path");
    assert(shape, "Mermaid node shape is missing under CSP");
    const fill = getComputedStyle(shape).fill;
    assert(
      fill !== "rgb(0, 0, 0)" && fill !== "none",
      `Mermaid node fill collapsed under CSP: ${fill}`,
    );
    const edge = svg.querySelector<SVGElement>(".edgePath .path, .flowchart-link");
    assert(edge, "Mermaid edge path is missing under CSP");
    assert(
      getComputedStyle(edge).fill === "none",
      `Mermaid edge path was filled under CSP: ${getComputedStyle(edge).fill}`,
    );
  } finally {
    host.remove();
  }
}

async function run(): Promise<void> {
  const light = document.querySelector<HTMLElement>("#nota-csp-light");
  assert(light, "light DOM mount is missing");
  assert(
    !renderMath("\\LaTeX", light, { displayMode: true, fontFamily: "serif" }),
    "light DOM CHTML formula reported an error",
  );
  await nextFrames();
  assertChtmlStyles(light, document.head, "light DOM");

  const host = document.querySelector<HTMLElement>("#nota-csp-shadow");
  assert(host, "shadow DOM mount is missing");
  const shadow = host.attachShadow({ mode: "open" });
  const surface = document.createElement("span");
  surface.className = "nota-mathjax-surface";
  shadow.append(surface);
  assert(
    !renderMath("\\LaTeX", surface, { displayMode: true, fontFamily: "serif" }),
    "shadow DOM CHTML formula reported an error",
  );
  await nextFrames();
  assertChtmlStyles(surface, shadow, "shadow DOM");

  const svgTarget = document.querySelector<HTMLElement>("#nota-csp-svg");
  assert(svgTarget, "SVG mount is missing");
  assert(!renderMath("\\LaTeX", svgTarget, { displayMode: true }), "SVG formula reported an error");
  const svg = svgTarget.querySelector<SVGSVGElement>("svg");
  assert(svg, "SVG output is missing");
  assert(
    svg.style.verticalAlign !== "",
    "SVG inline alignment was blocked by CSP",
  );

  await assertSourceEditorStyles();
  await assertMermaidStyles();

  report.dataset.status = "passed";
  report.dataset.report = "passed";
  report.textContent = "passed";
}

void run().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  report.dataset.status = "failed";
  report.dataset.report = message;
  report.textContent = message;
});
