import type { MathRenderOptions } from "./math-options";

type MathJaxEngine = typeof import("./mathjax-engine");

let enginePromise: Promise<MathJaxEngine> | null = null;
let windowShownPromise: Promise<void> | null = null;
let loadedEngine: MathJaxEngine | null = null;

function awaitWindowShown(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (document.documentElement.dataset.windowShown === "true") return Promise.resolve();
  windowShownPromise ??= new Promise((resolve) => {
    window.addEventListener("nota-window-shown", () => resolve(), { once: true });
  });
  return windowShownPromise;
}

function getEngine(afterWindow = false): Promise<MathJaxEngine> {
  enginePromise ??= (afterWindow ? awaitWindowShown() : Promise.resolve()).then(
    async () => {
      loadedEngine = await import("./mathjax-engine");
      return loadedEngine;
    },
  );
  return enginePromise;
}

function customMathFont(target: HTMLElement): string | undefined {
  const doc = target.ownerDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return undefined;
  const family = view
    .getComputedStyle(target)
    .getPropertyValue("--font-math")
    .trim();
  if (!family) return undefined;
  const base = view
    .getComputedStyle(doc.documentElement)
    .getPropertyValue("--font-math")
    .trim();
  return family === base ? undefined : family;
}

export function preHotMath(): void {
  void getEngine(true).catch((error: unknown) => {
    console.warn("[nota] MathJax preload failed; rendering will retry on demand:", error);
    enginePromise = null;
  });
}

export async function renderCommonStyle(
  source: string,
  target: HTMLElement,
  option: MathRenderOptions = {},
): Promise<boolean> {
  const engine = await getEngine(false);
  const fontFamily = option.fontFamily ?? customMathFont(target);
  return engine.renderMath(
    source,
    target,
    fontFamily ? { ...option, fontFamily } : option,
  );
}

export async function renderCommonStyleHtml(
  source: string,
  option: MathRenderOptions = {},
): Promise<string> {
  const engine = await getEngine(false);
  return engine.renderMathToHtml(source, option).html;
}

export function cachedMathJaxCss(): string {
  return loadedEngine?.mathJaxChtmlCss() ?? "";
}
