import {
  NOTA_CORE_VERSION,
  createNotaCore,
  type EditorHandle,
} from "@nota-md/core";
import "@nota-md/core/styles.css";
import "./style.css";

interface ElectronProbeResult {
  passed: boolean;
  coreVersion: string;
  markdown: string;
  selected: string | null;
  strongText: string | null;
  tauriGlobals: string[];
  hostCalls: {
    translations: number;
    spellChecks: number;
    debugEvents: number;
    themeScopes: number;
  };
  error?: string;
}

declare global {
  interface Window {
    __notaElectronResult?: ElectronProbeResult;
  }
}

const hostCalls: ElectronProbeResult["hostCalls"] = {
  translations: 0,
  spellChecks: 0,
  debugEvents: 0,
  themeScopes: 0,
};

let editor: EditorHandle | null = null;

function waitFor(selector: string, timeout = 10_000): Promise<Element> {
  const deadline = performance.now() + timeout;
  return new Promise((resolve, reject) => {
    const poll = () => {
      const element = document.querySelector(selector);
      if (element) {
        resolve(element);
        return;
      }
      if (performance.now() > deadline) {
        reject(new Error(`Timed out waiting for ${selector}`));
        return;
      }
      requestAnimationFrame(poll);
    };
    poll();
  });
}

async function run(): Promise<ElectronProbeResult> {
  const root = document.querySelector<HTMLElement>("#editor");
  if (!root) throw new Error("Electron editor root is missing");

  editor = await createNotaCore({
    root,
    initialMarkdown: "# Electron host\n\nA **detached** editor core.",
    autoLinks: true,
    autoPair: true,
    htmlTagAutocomplete: true,
    keyboardExperience: true,
    defaultIndent: 2,
    emoji: true,
    selfActionMoreCorrect: true,
    host: {
      translate: (source, ...parameters) => {
        hostCalls.translations += 1;
        return parameters.reduce(
          (text, value, index) => text.replace(`{${index}}`, String(value)),
          source,
        );
      },
      debug: () => {
        hostCalls.debugEvents += 1;
      },
      spellCheck: async () => {
        hostCalls.spellChecks += 1;
        return [];
      },
      imageDataUrl: async () => {
        throw new Error("The Electron probe has no local image loader");
      },
      scopeThemeCss: (css) => {
        hostCalls.themeScopes += 1;
        return css;
      },
    },
  });

  await waitFor(".ProseMirror strong");
  const initialStrong =
    document.querySelector(".ProseMirror strong")?.textContent ?? null;
  editor.setMarkdown("Electron probe\n\n");
  editor.focusAtStart();
  editor.runCommand("bold");
  editor.insertAtCursorPlace("core");
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  const markdown = editor.getMarkdown();
  const selected = editor.selection()?.text ?? null;
  const strongText =
    document.querySelector(".ProseMirror strong")?.textContent ?? null;
  const tauriGlobals = [
    "__TAURI__",
    "__TAURI_INTERNALS__",
    "__TAURI_METADATA__",
  ].filter((key) => key in window);

  const result: ElectronProbeResult = {
    passed:
      markdown.includes("**core**") &&
      initialStrong === "detached" &&
      strongText === "core" &&
      tauriGlobals.length === 0 &&
      NOTA_CORE_VERSION === "0.21.1-unstable-rc3",
    coreVersion: NOTA_CORE_VERSION,
    markdown,
    selected,
    strongText,
    tauriGlobals,
    hostCalls,
  };

  editor.destroy();
  editor = null;
  return result;
}

void run()
  .then((result) => {
    window.__notaElectronResult = result;
  })
  .catch((error: unknown) => {
    window.__notaElectronResult = {
      passed: false,
      coreVersion: NOTA_CORE_VERSION,
      markdown: "",
      selected: null,
      strongText: null,
      tauriGlobals: [],
      hostCalls,
      error: error instanceof Error ? error.stack ?? error.message : String(error),
    };
  });
