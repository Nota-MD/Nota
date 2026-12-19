/** Versioned MathJax rendering into one reusable preview/render target. */

import type { MathRenderOptions } from "./math-options";

import { renderCommonStyle } from "./mathjax-runtime";
import { raiseGetClearMessage } from "./math-view-source";

const renderVersions = new WeakMap<HTMLElement, number>();
let sharedMathJaxSheet: CSSStyleSheet | null | undefined;
const renderedTargets = new Map<
  HTMLElement,
  { source: string; option: MathRenderOptions }
>();
let themeListenerView: Window | null = null;

function redrawTargetsForTheme(): void {
  for (const [target, entry] of [...renderedTargets]) {
    if (!target.isConnected) {
      renderedTargets.delete(target);
      continue;
    }
    delete target.dataset.source;
    delete target.dataset.state;
    void drawLatestMath(target, entry.source, entry.option);
  }
}

function watchThemeChanges(target: HTMLElement): void {
  const view = target.ownerDocument?.defaultView ?? null;
  if (!view || view === themeListenerView) return;
  themeListenerView?.removeEventListener(
    "nota-doc-theme-changed",
    redrawTargetsForTheme,
  );
  themeListenerView = view;
  themeListenerView.addEventListener(
    "nota-doc-theme-changed",
    redrawTargetsForTheme,
  );
}

const shadowCss = `:host { color: inherit; font-style: normal; }
.nota-mathjax-surface {
  display: inline-block;
  max-width: none;
  color: inherit;
  line-height: 1.2;
  letter-spacing: normal;
  word-spacing: normal;
}
.nota-mathjax-surface mjx-container { display: inline-block; max-width: none; margin: 0; color: inherit; }
.nota-mathjax-surface mjx-container[display="true"] { display: block; margin: 0; text-align: center; }
.nota-mathjax-surface svg { display: inline; max-width: none; }
.nota-mathjax-surface .nota-math-result { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; }
.nota-mathjax-surface .nota-math-result-display { display: flex; width: 100%; }
.nota-mathjax-surface .nota-math-error-message {
  padding: 0 0.18em;
  background: #ffff00;
  color: #cc0000;
  font-family: var(--font-math, serif);
  line-height: 1.25;
  white-space: pre-wrap;
}
.nota-mathjax-surface [data-mml-node="merror"] { fill: #cc0000; stroke: #cc0000; }
.nota-mathjax-surface [data-mml-node="merror"] rect[data-background] {
  fill: #ffff00;
  stroke: none;
}
`;

function mathJaxStyleSheet(): CSSStyleSheet | null {
  if (sharedMathJaxSheet !== undefined) return sharedMathJaxSheet;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(shadowCss);
    sharedMathJaxSheet = sheet;
  } catch {
    sharedMathJaxSheet = null;
  }
  return sharedMathJaxSheet;
}

function previewSurface(target: HTMLElement): HTMLElement | null {
  if (!target.classList.contains("nota-math-preview") || typeof target.attachShadow !== "function") {
    return null;
  }
  const root = target.shadowRoot ?? target.attachShadow({ mode: "open" });
  let surface = root.querySelector<HTMLElement>("[data-nota-mathjax-surface]");
  if (surface) return surface;

  const sheet = mathJaxStyleSheet();
  if (sheet) {
    root.adoptedStyleSheets = [sheet];
  } else {
    const style = target.ownerDocument.createElement("style");
    const nonce =
      target.ownerDocument.querySelector<HTMLStyleElement | HTMLScriptElement>(
        "style[nonce], script[nonce]",
      )?.nonce ?? "";
    if (nonce) style.nonce = nonce;
    style.textContent = shadowCss;
    root.append(style);
  }

  surface = target.ownerDocument.createElement("span");
  surface.className = "nota-mathjax-surface";
  surface.dataset.notaMathjaxSurface = "";
  const noteSlot = target.ownerDocument.createElement("slot");
  root.append(surface, noteSlot);
  return surface;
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
  option: MathRenderOptions,
): Promise<void> {
  if (target.dataset.source === source && target.dataset.state !== "") {
    return Promise.resolve();
  }
  renderedTargets.set(target, { source, option });
  watchThemeChanges(target);
  const surface = previewSurface(target);
  if (surface) {
    target.replaceChildren();
    surface.replaceChildren();
  }
  target.dataset.source = source;
  const version = (renderVersions.get(target) ?? 0) + 1;
  renderVersions.set(target, version);
  target.dataset.state = "loading";
  return renderCommonStyle(source, surface ?? target, option)
    .then((error) => {
      if (renderVersions.get(target) !== version) return;
      target.dataset.state = error ? "error" : "ok";
    })
    .catch((error: unknown) => {
      if (renderVersions.get(target) !== version) return;
      target.dataset.state = "error";
      target.replaceChildren();
      const message = document.createElement("span");
      message.className = "nota-math-error-message";
      message.textContent = raiseGetClearMessage(error);
      target.append(message);
    });
}

export function clearLatestMath(target: HTMLElement): void {
  renderedTargets.delete(target);
  renderVersions.set(target, (renderVersions.get(target) ?? 0) + 1);
  target.replaceChildren();
  previewSurface(target)?.replaceChildren();
  target.dataset.state = "";
  delete target.dataset.source;
}
