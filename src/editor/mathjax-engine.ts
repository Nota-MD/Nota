import { mathjax } from "@mathjax/src/js/mathjax.js";
import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import { CHTML } from "@mathjax/src/js/output/chtml.js";
import { SVG } from "@mathjax/src/js/output/svg.js";

import "@mathjax/src/js/input/tex/action/ActionConfiguration.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/js/input/tex/amscd/AmsCdConfiguration.js";
import "@mathjax/src/js/input/tex/bbox/BboxConfiguration.js";
import "@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/js/input/tex/braket/BraketConfiguration.js";
import "@mathjax/src/js/input/tex/bussproofs/BussproofsConfiguration.js";
import "@mathjax/src/js/input/tex/cancel/CancelConfiguration.js";
import "@mathjax/src/js/input/tex/cases/CasesConfiguration.js";
import "@mathjax/src/js/input/tex/centernot/CenternotConfiguration.js";
import "@mathjax/src/js/input/tex/color/ColorConfiguration.js";
import "@mathjax/src/js/input/tex/colortbl/ColortblConfiguration.js";
import "@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js";
import "@mathjax/src/js/input/tex/empheq/EmpheqConfiguration.js";
import "@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js";
import "@mathjax/src/js/input/tex/extpfeil/ExtpfeilConfiguration.js";
import "@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js";
import "@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js";
import "@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js";
import "@mathjax/src/js/input/tex/noundefined/NoUndefinedConfiguration.js";
import "@mathjax/src/js/input/tex/physics/PhysicsConfiguration.js";
import "@mathjax/src/js/input/tex/setoptions/SetOptionsConfiguration.js";
import "@mathjax/src/js/input/tex/tagformat/TagFormatConfiguration.js";
import "@mathjax/src/js/input/tex/textcomp/TextcompConfiguration.js";
import "@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js";
import "@mathjax/src/js/input/tex/unicode/UnicodeConfiguration.js";
import "@mathjax/src/js/input/tex/units/UnitsConfiguration.js";
import "@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js";
import "@mathjax/src/js/input/tex/verb/VerbConfiguration.js";

import type { MathRenderOptions } from "./math-options";

const packages = [
  "base",
  "action",
  "ams",
  "amscd",
  "bbox",
  "boldsymbol",
  "braket",
  "bussproofs",
  "cancel",
  "cases",
  "centernot",
  "color",
  "colortbl",
  "configmacros",
  "empheq",
  "enclose",
  "extpfeil",
  "gensymb",
  "mathtools",
  "mhchem",
  "newcommand",
  "noundefined",
  "physics",
  "setoptions",
  "tagformat",
  "textcomp",
  "textmacros",
  "unicode",
  "units",
  "upgreek",
  "verb",
];

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

interface MathDocument {
  convert(source: string, options: { display: boolean }): unknown;
  outputJax?: {
    styleSheet(document: MathDocument): unknown;
  };
}

interface MathEngine {
  readonly document: MathDocument;
  readonly output: "chtml" | "svg";
}

const engines = new Map<string, MathEngine>();
const maxEngines = 4;

function optionKey(options: MathRenderOptions): string {
  const macros = options.macros ?? {};
  return [
    options.fontFamily ? "chtml" : "svg",
    ...Object.keys(macros)
      .sort()
      .map((name) => `${name}=${macros[name]}`),
  ].join("\n");
}

let latestChtmlCss = "";

export function mathJaxChtmlCss(): string {
  return latestChtmlCss;
}

function chtmlCss(document: MathDocument): string {
  const sheet = document.outputJax?.styleSheet(document);
  if (!sheet) return "";
  const css = adaptor
    .textContent(sheet as never)
    .replace(/@font-face[^{]*\{[^}]*\}\s*/g, "");
  const fontRule = `
mjx-container[jax="CHTML"],
mjx-container[jax="CHTML"] mjx-math,
mjx-container[jax="CHTML"] mjx-math *:not(mjx-break) {
  font-family: var(--font-math) !important;
}
`;
  latestChtmlCss = `${css}\n${fontRule}`;
  return latestChtmlCss;
}

function engineFor(options: MathRenderOptions): MathEngine {
  const key = optionKey(options);
  const cached = engines.get(key);
  if (cached) return cached;
  const tex = new TeX({
    packages,
    macros: { ...(options.macros ?? {}) },
  });
  const output: "chtml" | "svg" = options.fontFamily ? "chtml" : "svg";
  const outputJax =
    output === "chtml" ? new CHTML() : new SVG({ fontCache: "none" });
  const document = mathjax.document("", {
    InputJax: tex,
    OutputJax: outputJax,
  }) as unknown as MathDocument;
  const engine = { document, output };
  if (engines.size >= maxEngines) {
    const oldest = engines.keys().next().value;
    if (oldest !== undefined) engines.delete(oldest);
  }
  engines.set(key, engine);
  return engine;
}

export interface MathRenderResult {
  readonly html: string;
  readonly error: boolean;
  readonly css?: string;
}

function renderRaw(
  source: string,
  options: MathRenderOptions = {},
): MathRenderResult {
  if (!source.trim()) return { html: "", error: false };
  const engine = engineFor(options);
  const node = engine.document.convert(source, {
    display: options.displayMode === true,
  });
  const html = adaptor.outerHTML(node as never);
  const error =
    html.includes("data-mjx-error") || html.includes("<merror");
  return {
    html,
    error,
    ...(engine.output === "chtml" ? { css: chtmlCss(engine.document) } : {}),
  };
}

function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function errorMessageFrom(html: string): string {
  const attribute = /data-mjx-error="([^"]*)"/.exec(html)?.[1];
  if (attribute) return decodeHtml(attribute);
  const title = /<merror[^>]*title="([^"]*)"/.exec(html)?.[1];
  return title ? decodeHtml(title) : "Invalid equation";
}

function balanceSource(source: string, closeBracket: boolean): string {
  let braces = 0;
  let brackets = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "{") braces += 1;
    else if (char === "}" && braces > 0) braces -= 1;
    else if (char === "[") brackets += 1;
    else if (char === "]" && brackets > 0) brackets -= 1;
  }
  const suffix =
    (closeBracket && brackets > 0 ? "]".repeat(brackets) : "") +
    "}".repeat(braces);
  return suffix ? `${source}${suffix}` : source;
}

function removeExtraClosers(source: string): string {
  let braces = 0;
  let output = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (char === "\\") {
      output += char + (source[index + 1] ?? "");
      index += 1;
      continue;
    }
    if (char === "{") {
      braces += 1;
      output += char;
      continue;
    }
    if (char === "}") {
      if (braces > 0) {
        braces -= 1;
        output += char;
      }
      continue;
    }
    output += char;
  }
  return output;
}

function recoveryCandidates(source: string, message: string): string[] {
  const closeBracket = /closing '\]'|MissingCloseBracket/i.test(message);
  const balanced = balanceSource(source, closeBracket);
  const stripped = removeExtraClosers(source);
  const candidates: string[] = [];
  const add = (value: string) => {
    if (value !== source && !candidates.includes(value)) candidates.push(value);
  };
  const missingArgument = /Missing argument|MissingArgFor/i.test(message);
  const missingClose = /Missing close|Extra open brace|MissingCloseBrace/i.test(
    message,
  );
  const extraClose = /Extra close brace/i.test(message);

  if (missingArgument) {
    add(`${balanced}{}`);
    add(`${balanced}{}{}`);
    add(`${source}{}`);
    add(`${source}{}{}`);
  }
  if (missingClose) {
    add(balanced);
    add(`${balanced}{}`);
  }
  if (extraClose) {
    add(stripped);
    add(`${stripped}{}`);
  }
  add(balanced);
  add(`${balanced}{}`);
  add(`${source}{}`);
  return candidates;
}

function partialMathHtml(
  partial: string,
  message: string,
  display: boolean,
): string {
  const mode = display ? " nota-math-result-display" : "";
  return `<span class="nota-math-result nota-math-result-error${mode}">${partial}<span class="nota-math-error-message">${escapeHtml(message)}</span></span>`;
}

export function renderMathToHtml(
  source: string,
  options: MathRenderOptions = {},
): MathRenderResult {
  const initial = renderRaw(source, options);
  if (!initial.error) return initial;
  const message = errorMessageFrom(initial.html);
  for (const candidate of recoveryCandidates(source, message)) {
    const repaired = renderRaw(candidate, options);
    if (repaired.error) continue;
    return {
      html: partialMathHtml(
        repaired.html,
        message,
        options.displayMode === true,
      ),
      error: true,
      ...(repaired.css ? { css: repaired.css } : {}),
    };
  }
  return initial;
}

export function renderMath(
  source: string,
  target: HTMLElement,
  options: MathRenderOptions = {},
): boolean {
  const result = renderMathToHtml(source, options);
  if (result.error && options.throwOnError === true) {
    throw new Error("MathJax could not parse the formula");
  }
  if (result.css) applyChtmlCss(target, result.css);
  target.innerHTML = result.html;
  if (result.css) fitChtmlGlyphs(target);
  return result.error;
}

function fitChtmlGlyphs(target: HTMLElement, scheduleFonts = true): void {
  const doc = target.ownerDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return;

  for (const space of target.querySelectorAll<HTMLElement>("mjx-mspace")) {
    for (const side of ["marginLeft", "marginRight"] as const) {
      if (Number.parseFloat(space.style[side]) < 0) {
        space.style[side] = "0em";
      }
    }
  }

  const context = doc.createElement("canvas").getContext("2d");
  if (!context) return;
  const measurements = new Map<string, number>();
  for (const glyph of target.querySelectorAll<HTMLElement>("mjx-c")) {
    const text = glyph.textContent ?? "";
    if (!text) continue;
    const style = view.getComputedStyle(glyph);
    const fontSize = Number.parseFloat(style.fontSize);
    const fontFamily = style.fontFamily;
    if (!Number.isFinite(fontSize) || fontSize <= 0 || !fontFamily) continue;
    const key = `${fontSize}|${style.fontStyle}|${style.fontWeight}|${fontFamily}|${text}`;
    let width = measurements.get(key);
    if (width === undefined) {
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${fontFamily}`;
      width = context.measureText(text).width / fontSize;
      measurements.set(key, width);
    }
    glyph.style.paddingRight = `${Math.max(0, width).toFixed(4)}em`;
  }

  if (scheduleFonts && doc.fonts?.ready) {
    void doc.fonts.ready.then(() => {
      if (target.isConnected) fitChtmlGlyphs(target, false);
    });
  }
}

function applyChtmlCss(target: HTMLElement, css: string): void {
  const doc = target.ownerDocument;
  if (!doc) return;
  const root = target.getRootNode?.();
  const styleId = "nota-mathjax-chtml";
  if (typeof ShadowRoot !== "undefined" && root instanceof ShadowRoot) {
    let style = root.querySelector<HTMLStyleElement>(
      `style[data-nota-mathjax="${styleId}"]`,
    );
    if (!style) {
      style = doc.createElement("style");
      style.dataset.notaMathjax = styleId;
      root.append(style);
    }
    if (style.textContent !== css) style.textContent = css;
    return;
  }
  let style = doc.head.querySelector<HTMLStyleElement>(
    `style[data-nota-mathjax="${styleId}"]`,
  );
  if (!style) {
    style = doc.createElement("style");
    style.dataset.notaMathjax = styleId;
    doc.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
}
