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

class FakeStyleElement {
  dataset: Record<string, string> = {};
  nonce = "";
  textContent = "";
  removed = false;

  getAttribute(name: string): string | null {
    return name === "nonce" ? this.nonce || null : null;
  }

  remove(): void {
    this.removed = true;
  }
}

class FakeInlineStyleElement {
  readonly style: { readonly length: number; cssText: string };
  private readonly attributes = new Map<string, string>();

  constructor() {
    const state = { text: "" };
    this.style = {
      get length() {
        return state.text ? 1 : 0;
      },
      get cssText() {
        return state.text;
      },
      set cssText(value: string) {
        state.text = value;
      },
    };
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setStyleAttribute(value: string): void {
    this.attributes.set("style", value);
  }
}

function fakeChtmlTarget(
  existing?: FakeStyleElement,
  inlineStyles: FakeInlineStyleElement[] = [],
) {
  const pageNonce = "page-nonce";
  const source = new FakeStyleElement();
  source.nonce = pageNonce;
  const styles = existing ? [existing] : [];
  const doc = {
    querySelector(selector: string) {
      return selector === "style[nonce], script[nonce]" ? source : null;
    },
    createElement() {
      return new FakeStyleElement();
    },
    head: {
      querySelector() {
        return styles.find((style) => style.dataset.notaMathjax) ?? null;
      },
      append(style: FakeStyleElement) {
        styles.push(style);
      },
    },
  } as unknown as Document;
  const target = {
    ownerDocument: doc,
    getRootNode: () => doc,
    querySelectorAll: (selector: string) => (selector === "[style]" ? inlineStyles : []),
    innerHTML: "",
  } as unknown as HTMLElement;
  return { target, styles };
}

const firstChtml = fakeChtmlTarget();
assert(
  !renderMath("\\LaTeX", firstChtml.target, { fontFamily: "IBM Plex Math" }),
  "CHTML rendering reported an unexpected error",
);
assert(firstChtml.styles.length === 1, "CHTML did not inject its stylesheet");
assert(
  firstChtml.styles[0]!.nonce === "page-nonce",
  "injected CHTML stylesheet does not inherit the page CSP nonce",
);
assert(
  firstChtml.styles[0]!.textContent.includes("mjx-c {") &&
    firstChtml.styles[0]!.textContent.includes("width: 0"),
  "injected CHTML stylesheet is missing glyph layout rules",
);
assert(
  firstChtml.styles[0]!.textContent.includes("clip-path: none !important") &&
    firstChtml.styles[0]!.textContent.includes("mjx-mi > mjx-c"),
  "custom-font CHTML glyphs still use MathJax metric clipping",
);

const staleChtml = new FakeStyleElement();
staleChtml.dataset.notaMathjax = "nota-mathjax-chtml";
staleChtml.textContent = "stale";
const replacementChtml = fakeChtmlTarget(staleChtml);
renderMath("\\LaTeX", replacementChtml.target, { fontFamily: "IBM Plex Math" });
assert(staleChtml.removed, "stale CHTML stylesheet without a nonce was not replaced");
assert(
  replacementChtml.styles.filter((style) => !style.removed).length === 1 &&
    replacementChtml.styles.at(-1)!.nonce === "page-nonce",
  "replacement CHTML stylesheet does not carry the page CSP nonce",
);

const blockedKerning = new FakeInlineStyleElement();
blockedKerning.setStyleAttribute("margin-right: -0.325em;");
const inlineMath = fakeChtmlTarget(undefined, [blockedKerning]);
renderMath("\\LaTeX", inlineMath.target, { fontFamily: "IBM Plex Math" });
assert(
  blockedKerning.style.length === 1 &&
    blockedKerning.style.cssText.includes("margin-right: -0.325em"),
  "CSP-blocked MathJax inline styles were not restored through CSSOM",
);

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
