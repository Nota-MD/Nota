import type { EditorView } from "@milkdown/kit/prose/view";
import "katex/dist/katex.min.css";

import { createEditor, type EditorHandle } from "@/editor/create";
import "@/styles/theme.css";
import "@/styles/editor.css";
import "@/styles/editor-inline.css";
import "@/styles/editor-blocks.css";
import "@/styles/code-block.css";
import "@/styles/marks.css";
import "@/styles/diagram.css";
import "@/styles/math.css";
import "@/styles/video.css";
import "@/styles/github-alert.css";

declare global {
  interface Window {
    __notaDemoView?: EditorView;
  }
}

const root = document.querySelector<HTMLElement>("#nota-demo-editor");
const loading = document.querySelector<HTMLElement>("#nota-demo-loading");
if (!root) throw new Error("The Nota demo mount is missing");

let editor: EditorHandle | null = null;

const codeEditorsReady = import("@/editor/code-block-cm").catch((error: unknown) => {
  console.error("[nota] optional code editor warmup failed", error);
});

void Promise.all([
  createEditor({
    root,
    host: {
      translate: (source) => source,
      spellCheck: async () => [],
      imageDataUrl: async (path) => {
        const response = await fetch(path);
        if (!response.ok) throw new Error(`Could not load ${path}`);
        const blob = await response.blob();
        return await new Promise<string>((resolveRead, rejectRead) => {
          const reader = new FileReader();
          reader.addEventListener("load", () => resolveRead(String(reader.result)));
          reader.addEventListener("error", () => rejectRead(reader.error));
          reader.readAsDataURL(blob);
        });
      },
    },
    initialMarkdown: `# Field notes

Formatting is **part of the writing**. It takes shape while you type, then recedes into the page.

> Source marks appear only where the caret is.

Type a Markdown shortcut, or enter a complete HTML fragment such as \`<div>hello</div>\` and press Enter.

Inline math is $E = mc^2$.

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3}
$$
`,
    autoLinks: true,
    autoPair: true,
    htmlTagAutocomplete: true,
    keyboardExperience: true,
    defaultIndent: 2,
    emoji: true,
    selfActionMoreCorrect: true,
    onCommandState: () => undefined,
    onViewReady: (view) => {
      window.__notaDemoView = view;
    },
  }),
  codeEditorsReady,
]).then(([created]) => {
  editor = created;
  loading?.remove();
  root.classList.add("is-ready");
});

window.addEventListener("pagehide", () => {
  editor?.destroy();
  editor = null;
  delete window.__notaDemoView;
});
