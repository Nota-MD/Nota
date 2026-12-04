/** Versioned KaTeX rendering into one reusable preview/render target. */

import type { KatexOptions } from "katex";

import { renderCommonStyle } from "./katex-runtime";
import { raiseGetClearMessage } from "./math-view-source";

const renderVersions = new WeakMap<HTMLElement, number>();
let sharedKatexSheet: CSSStyleSheet | null | undefined;

function katexStyleSheet(doc: Document): CSSStyleSheet | null {
  if (sharedKatexSheet !== undefined) return sharedKatexSheet;
  const runtimeCss = doc.getElementById("nota-katex-runtime-style")?.textContent ?? "";
  if (!runtimeCss) return null;
  const shadowStyle = `${runtimeCss}
:host { color: inherit; font-style: normal; }
.nota-katex-shadow-surface { display: inline-block; color: inherit; }
`;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(shadowStyle);
    sharedKatexSheet = sheet;
  } catch {
    sharedKatexSheet = null;
  }
  return sharedKatexSheet;
}

function previewSurface(target: HTMLElement): HTMLElement | null {
  if (!target.classList.contains("nota-math-preview") || typeof target.attachShadow !== "function") {
    return null;
  }
  const runtimeCss =
    target.ownerDocument.getElementById("nota-katex-runtime-style")?.textContent ?? "";
  if (!runtimeCss) return null;
  const root = target.shadowRoot ?? target.attachShadow({ mode: "open" });
  let surface = root.querySelector<HTMLElement>("[data-nota-katex-surface]");
  if (surface) return surface;

  const sheet = katexStyleSheet(target.ownerDocument);
  if (sheet) {
    root.adoptedStyleSheets = [sheet];
  } else {
    const style = target.ownerDocument.createElement("style");
    const nonce =
      target.ownerDocument.querySelector<HTMLStyleElement | HTMLScriptElement>(
        "style[nonce], script[nonce]",
      )?.nonce ?? "";
    if (nonce) style.nonce = nonce;
    style.textContent = `${runtimeCss}
:host { color: inherit; font-style: normal; }
.nota-katex-shadow-surface { display: inline-block; color: inherit; }
`;
    root.append(style);
  }

  surface = target.ownerDocument.createElement("span");
  surface.className = "nota-katex-shadow-surface";
  surface.dataset.notaKatexSurface = "";
  const noteSlot = target.ownerDocument.createElement("slot");
  root.append(surface, noteSlot);
  return surface;
}

function enforceStyle(
  element: Element,
  properties: ReadonlyArray<readonly [property: string, value: string]>,
): void {
  if (typeof HTMLElement === "undefined" || !(element instanceof HTMLElement)) return;
  for (const [property, value] of properties) {
    element.style.setProperty(property, value, "important");
  }
}

function enforceKatexLayout(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".katex-mathml").forEach((element) => {
    enforceStyle(element, [
      ["position", "absolute"],
      ["width", "1px"],
      ["height", "1px"],
      ["overflow", "hidden"],
      ["clip-path", "inset(50%)"],
    ]);
  });
  root.querySelectorAll<HTMLElement>(".base").forEach((element) => {
    enforceStyle(element, [
      ["display", "inline-block"],
      ["position", "relative"],
      ["width", "min-content"],
      ["white-space", "nowrap"],
    ]);
  });
  root.querySelectorAll<HTMLElement>(".vlist-t").forEach((element) => {
    enforceStyle(element, [
      ["display", "inline-table"],
      ["border-collapse", "collapse"],
      ["table-layout", "fixed"],
    ]);
  });
  root.querySelectorAll<HTMLElement>(".vlist-r").forEach((element) => {
    enforceStyle(element, [["display", "table-row"]]);
  });
  root.querySelectorAll<HTMLElement>(".vlist").forEach((element) => {
    enforceStyle(element, [
      ["display", "table-cell"],
      ["position", "relative"],
      ["vertical-align", "bottom"],
    ]);
  });
  root.querySelectorAll<HTMLElement>(".vlist > span").forEach((element) => {
    enforceStyle(element, [
      ["display", "block"],
      ["height", "0"],
      ["position", "relative"],
    ]);
  });
  root.querySelectorAll<HTMLElement>(".vlist > span > span").forEach((element) => {
    enforceStyle(element, [["display", "inline-block"]]);
  });
  root.querySelectorAll<HTMLElement>(".vlist-s").forEach((element) => {
    enforceStyle(element, [
      ["display", "table-cell"],
      ["vertical-align", "bottom"],
    ]);
  });
  root.querySelectorAll<HTMLElement>(".mspace").forEach((element) => {
    enforceStyle(element, [["display", "inline-block"]]);
  });
}

export function createEmptyMathPosition(inline: boolean, text: string): HTMLElement {
  const card = document.createElement(inline ? "span" : "div");
  card.className = "nota-math-note";
  card.textContent = text;
  return card;
}

export function drawLatestMath(
  target: HTMLElement,
  source: string,
  option: KatexOptions,
): Promise<void> {
  if (target.dataset.source === source && target.dataset.state !== "") {
    return Promise.resolve();
  }
  target.dataset.source = source;
  const version = (renderVersions.get(target) ?? 0) + 1;
  renderVersions.set(target, version);
  target.dataset.state = "loading";
  return renderCommonStyle(source, previewSurface(target) ?? target, option)
    .then(() => {
      if (renderVersions.get(target) !== version) return;
      enforceKatexLayout(previewSurface(target) ?? target);
      target.dataset.state = "ok";
    })
    .catch((error: unknown) => {
      if (renderVersions.get(target) !== version) return;
      target.dataset.state = "error";
      target.textContent = raiseGetClearMessage(error);
    });
}

export function clearLatestMath(target: HTMLElement): void {
  renderVersions.set(target, (renderVersions.get(target) ?? 0) + 1);
  target.replaceChildren();
  previewSurface(target)?.replaceChildren();
  target.dataset.state = "";
  delete target.dataset.source;
}
