import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { EditorView } from "@milkdown/kit/prose/view";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { EditorView as CodeMirrorView } from "@codemirror/view";
import { createElement, createRef, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import type { Document as NotaDocument } from "@/bridge/ipc";
import type { Settings } from "@/bridge/types";
import { createEditor, type EditorHandle } from "@nota-md/core/editor/create";
import type { NotaCoreHost } from "@nota-md/core/editor/core-host";
import { createSourceEditor } from "@nota-md/core/editor/source";
import { applyDocTheme } from "@/styles/doc-theme";
import { imageOnlyFromClipboardHtml } from "@/ui/useImageInsert";
import { PanelMarkdown } from "@/ui/panel-markdown";
import { TableToolbar } from "@/ui/TableToolbar";
import { TabBar } from "@/ui/TabBar";
import { ZoomHud } from "@/ui/ZoomHud";
import { ErrorBoundary } from "@/ui/ErrorBoundary";
import { LanguageDevLayer } from "@/ui/LanguageDevLayer";
import { useT } from "@/i18n";
import {
  FrontMatterBanner,
  type FrontMatterBannerHandle,
} from "@/ui/FrontMatterBanner";
import { showZoomHud } from "@/ui/zoom-hud-state";
import { useClipboard } from "@/ui/useClipboard";
import type { EditorPaneHandle } from "@/ui/EditorPane";
import { useImeCursorBridge } from "@/ui/useImeCursorBridge";
import { useZoom } from "@/ui/useZoom";
import readmeMarkdown from "../README.md?raw";
import adwaitaThemeCss from "../src/styles/themes/adwaita/theme.css?raw";
import githubThemeCss from "../src/styles/themes/github/theme.css?raw";
import githubDarkCss from "../src/styles/themes/github/dark.css?raw";

import "@nota-md/core/base.css";
import "@/styles/theme.css";
import "@/styles/app.css";
import "@nota-md/core/editor.css";
import "@/styles/tabs-status.css";

type TestResult = {
  name: string;
  passed: boolean;
  detail: string;
};

function ImeBridgeProbe() {
  useImeCursorBridge(false);
  return null;
}

function ZoomGestureProbe({ settings }: { settings: Settings }) {
  useZoom(settings, async () => {});
  return null;
}

function ClipboardProbe({
  sink,
}: {
  sink: { current: ReturnType<typeof useClipboard> | null };
}) {
  const editorRef = {
    current: {
      selection: () => editor?.selection() ?? null,
      getMarkdown: () => editor?.getMarkdown() ?? "",
      runCommand: (name: Parameters<EditorPaneHandle["runCommand"]>[0], payload?: Parameters<EditorPaneHandle["runCommand"]>[1]) =>
        editor?.runCommand(name, payload) ?? false,
    } as unknown as EditorPaneHandle,
  };
  sink.current = useClipboard({
    editorRef,
    run: (name, payload) => {
      editor?.runCommand(name, payload);
    },
    toast: () => {},
    pasteImage: async () => false,
  });
  return null;
}

const host = document.querySelector<HTMLElement>("#editor");
const report = document.querySelector<HTMLElement>("#nota-e2e-report");
if (!host || !report) throw new Error("E2E page is missing its editor or report mount");
const editorHost = host;
const resultReport = report;

// The production shell intercepts editor links so the WebView never navigates
// away from the document. Mirror that contract in this isolated Core harness.
editorHost.addEventListener(
  "click",
  (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('.ProseMirror a[href]')) event.preventDefault();
  },
  true,
);

let nativeRequestSequence = 0;
const nativeWaiters = new Map<string, () => void>();
let mockClipboardText = "";
let mockClipboardHtml = "";
function resetMockClipboard(): void {
  mockClipboardText = "";
  mockClipboardHtml = "";
}
const imagePreviewReads: string[] = [];
const webviewZoomValues: number[] = [];
const imagePreviewDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8WQAAAAASUVORK5CYII=";
Object.assign(window, {
  __notaE2E: {
    signalNativeKey(name: string) {
      nativeWaiters.get(name)?.();
    },
    signalNativePointer(name: string) {
      nativeWaiters.get(name)?.();
    },
    signalNativeDrag(name: string) {
      nativeWaiters.get(name)?.();
    },
  },
});

let editor: EditorHandle | null = null;
let editorView: EditorView | null = null;
const e2eCoreHost: NotaCoreHost = {
  translate: (source) => source,
  spellCheck: async () => [],
  imageDataUrl: async (path) => {
    imagePreviewReads.push(path);
    if (path.includes("%20")) throw new Error("escaped path is absent");
    return imagePreviewDataUrl;
  },
};
mockIPC((command, arguments2) => {
  if (command === "nota_spell_check") return [];
  if (command === "nota_debug_log_write") return undefined;
  if (command === "nota_spell_suggest") return [];
  if (command === "nota_image_data_url") {
    const path = (arguments2 as { path?: unknown } | undefined)?.path;
    if (typeof path === "string") {
      imagePreviewReads.push(path);
      if (path.includes("%20")) throw new Error("escaped path is absent");
    }
    return imagePreviewDataUrl;
  }
  if (command === "plugin:clipboard-manager|read_text") return mockClipboardText;
  if (command === "plugin:clipboard-manager|write_text") {
    const text = (arguments2 as { text?: unknown } | undefined)?.text;
    mockClipboardText = typeof text === "string" ? text : "";
    mockClipboardHtml = "";
    return null;
  }
  if (command === "plugin:clipboard-manager|write_html") {
    const payload = arguments2 as { html?: unknown; altText?: unknown } | undefined;
    mockClipboardHtml = typeof payload?.html === "string" ? payload.html : "";
    mockClipboardText = typeof payload?.altText === "string" ? payload.altText : "";
    return null;
  }
  if (command === "plugin:webview|set_webview_zoom") {
    const value = (arguments2 as { value?: unknown } | undefined)?.value;
    if (typeof value === "number") webviewZoomValues.push(value);
    return null;
  }
  return null;
});

function sleep(ms = 0): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function nextFrames(count = 2): Promise<void> {
  for (let index = 0; index < count; index++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  await sleep(0);
}

async function waitFor<T extends Element>(selector: string, timeout = 5000): Promise<T> {
  const started = performance.now();
  for (;;) {
    const found = document.querySelector<T>(selector);
    if (found) return found;
    if (performance.now() - started > timeout) {
      const preview = document.querySelector<HTMLElement>(".nota-diagram-preview");
      const detail = preview
        ? `; diagram state=${preview.dataset.state ?? "unset"} text=${JSON.stringify(
            preview.textContent?.slice(0, 500) ?? "",
          )}`
        : "";
      throw new Error(`Timed out waiting for ${selector}${detail}`);
    }
    await sleep(20);
  }
}

async function mount(
  markdown: string,
  options: {
    autoLinks?: boolean;
    autoPair?: boolean;
    defaultIndent?: number;
    keyboardExperience?: boolean;
    knuthPlass?: boolean;
    vim?: boolean;
  } = {},
): Promise<HTMLElement> {
  editor?.destroy();
  editorView = null;
  editorHost.replaceChildren();
  editor = await createEditor({
    root: editorHost,
    host: e2eCoreHost,
    initialMarkdown: markdown,
    autoLinks: options.autoLinks ?? true,
    autoPair: options.autoPair ?? false,
    defaultIndent: options.defaultIndent ?? 2,
    emoji: true,
    onViewReady: (view) => {
      editorView = view;
    },
    onCommandState: () => undefined,
    selfActionMoreCorrect: true,
    keyboardExperience: options.keyboardExperience ?? false,
    knuthPlass: options.knuthPlass ?? true,
    vimInput: options.vim
      ? {
          config: {
            kind: "vim",
            enabled: true,
            plugin: "nota.vim",
            profile: null,
          },
        }
      : undefined,
  });
  const prose = await waitFor<HTMLElement>(".ProseMirror");
  editor.focusAtStart();
  await nextFrames();
  return prose;
}

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  return target.dispatchEvent(event);
}

async function typeText(text: string): Promise<void> {
  for (const character of text) {
    if (!document.execCommand("insertText", false, character)) {
      throw new Error(`Browser refused to insert ${JSON.stringify(character)}`);
    }
    // Let ProseMirror repaint its DOM selection before the next synthetic
    // insert. Back-to-back execCommand calls can otherwise reuse a stale range.
    await nextFrames(1);
  }
  await nextFrames();
}

async function pasteText(text: string, html = ""): Promise<void> {
  const data = new DataTransfer();
  data.setData("text/plain", text);
  if (html) data.setData("text/html", html);
  const event = new ClipboardEvent("paste", {
    bubbles: true,
    cancelable: true,
    clipboardData: data,
  });
  const target = document.querySelector<HTMLElement>(".ProseMirror");
  if (!target) throw new Error("The editor has no ProseMirror target");
  target.dispatchEvent(event);
  await nextFrames();
}

async function composeText(text: string): Promise<void> {
  const target = document.querySelector<HTMLElement>(".ProseMirror");
  if (!target) throw new Error("The editor has no ProseMirror target");
  target.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  await typeText(text);
  target.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: text }));
  await sleep(140);
  await nextFrames();
}

async function requestNativeKey(name: string): Promise<void> {
  const requestId = `${name}@${++nativeRequestSequence}`;
  document.documentElement.dataset.e2eNativeKey = requestId;
  await new Promise<void>((resolveSignal) => nativeWaiters.set(requestId, resolveSignal));
  nativeWaiters.delete(requestId);
  delete document.documentElement.dataset.e2eNativeKey;
  await nextFrames();
  await sleep(150);
}

async function requestNativePointer(x: number, y: number): Promise<void> {
  const requestId = `pointer:${x},${y}@${++nativeRequestSequence}`;
  document.documentElement.dataset.e2eNativePointer = requestId;
  await new Promise<void>((resolveSignal) => nativeWaiters.set(requestId, resolveSignal));
  nativeWaiters.delete(requestId);
  delete document.documentElement.dataset.e2eNativePointer;
  await nextFrames();
  await sleep(100);
}

async function requestNativeDrag(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): Promise<void> {
  const requestId =
    `drag:${startX},${startY},${endX},${endY}@${++nativeRequestSequence}`;
  document.documentElement.dataset.e2eNativeDrag = requestId;
  await new Promise<void>((resolveSignal) => nativeWaiters.set(requestId, resolveSignal));
  nativeWaiters.delete(requestId);
  delete document.documentElement.dataset.e2eNativeDrag;
  await nextFrames();
  await sleep(100);
}

async function openInlineMath(index = 0): Promise<HTMLInputElement> {
  const deadline = performance.now() + 5000;
  let render: HTMLElement | undefined;
  for (;;) {
    render = document.querySelectorAll<HTMLElement>(
      ".nota-math-inline .nota-math-render",
    )[index];
    if (render || performance.now() > deadline) break;
    await sleep(20);
  }
  assert(
    render,
    `inline math ${index} did not render; markdown=${JSON.stringify(editor?.getMarkdown())}; ` +
      `html=${JSON.stringify(document.querySelector(".ProseMirror")?.innerHTML)}`,
  );
  render.dispatchEvent(
    new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: render.getBoundingClientRect().left + 4,
      clientY: render.getBoundingClientRect().top + 4,
    }),
  );
  render.dispatchEvent(
    new MouseEvent("mouseup", {
      bubbles: true,
      cancelable: true,
      button: 0,
    }),
  );
  render.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
    }),
  );
  await nextFrames();
  const input = await waitFor<HTMLInputElement>(".nota-math-panel input.nota-math-source");
  input.focus();
  await nextFrames();
  return input;
}

async function clickOutsideEditor(): Promise<void> {
  const outside = document.createElement("div");
  outside.style.position = "fixed";
  outside.style.inset = "0 auto auto 0";
  outside.style.width = "1px";
  outside.style.height = "1px";
  document.body.append(outside);
  outside.dispatchEvent(
    new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
    }),
  );
  await nextFrames(4);
  outside.remove();
}

function installTestStyleNonce(nonce: string): () => void {
  const source = document.createElement("style");
  source.setAttribute("nonce", nonce);
  source.nonce = nonce;
  document.head.append(source);
  return () => source.remove();
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${describe(expected)}, got ${describe(actual)}`);
  }
}

function describe(value: unknown): string {
  if (value instanceof Element) {
    return `<${value.tagName.toLowerCase()}${value.id ? `#${value.id}` : ""}${
      value.className ? `.${String(value.className).replaceAll(" ", ".")}` : ""
    }>`;
  }
  if (value instanceof Node) return value.nodeName;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function serialized(): string {
  return editor!.getMarkdown().replace(/\n$/, "");
}

function contentBlocks(prose: Element): Element[] {
  const blocks = Array.from(prose.children);
  const last = blocks.at(-1);
  if (last?.tagName === "P" && !last.textContent?.trim()) blocks.pop();
  return blocks;
}

function readableWhitespace(value: string): string {
  return value.replace(/\u00a0/g, " ");
}

const tests: Array<{ name: string; run: () => Promise<void> }> = [
  {
    name: "inactive developer language does not create nested React updates",
    async run() {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);

      function Probe() {
        useT();
        const [tick, setTick] = useState(0);
        useEffect(() => {
          if (tick >= 60) return undefined;
          const frame = requestAnimationFrame(() => setTick((value) => value + 1));
          return () => cancelAnimationFrame(frame);
        }, [tick]);
        const settings = {
          general: {
            debug_mode: true,
            language_dev_mode: true,
            language: "auto",
          },
        } as unknown as Settings;
        return createElement(LanguageDevLayer, {
          settings,
          reportError: () => undefined,
        });
      }

      flushSync(() => {
        root.render(
          createElement(ErrorBoundary, null, createElement(Probe)),
        );
      });
      await sleep(300);
      root.unmount();
      host.remove();
      if (document.querySelector(".crash")) {
        throw new Error("developer language layer triggered the React error boundary");
      }
    },
  },
  {
    name: "zoom HUD appears in the top right with both directions and reset",
    async run() {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      let plus = 0;
      let minus = 0;
      let reset = 0;
      try {
        flushSync(() => root.render(createElement(ZoomHud)));
        showZoomHud(
          "125%",
          () => {
            plus += 1;
          },
          () => {
            minus += 1;
          },
          () => {
            reset += 1;
          },
        );
        await nextFrames();
        const hud = await waitFor<HTMLElement>(".zoom-hud");
        const rect = hud.getBoundingClientRect();
        assert(rect.right > window.innerWidth - 24, `zoom HUD is not at the top right: ${rect.right}`);
        assert(rect.top >= 45, `zoom HUD overlaps the menu bar: ${rect.top}`);
        assertEqual(
          Array.from(hud.children).map((element) => element.className || element.tagName).slice(0, 3).join(","),
          "OUTPUT,zoom-hud-minus,zoom-hud-plus",
          "zoom HUD control order",
        );
        assertEqual(hud.querySelector("output")?.textContent, "125%", "zoom percentage");
        hud.querySelector<HTMLButtonElement>(".zoom-hud-plus")?.click();
        hud.querySelector<HTMLButtonElement>(".zoom-hud-minus")?.click();
        hud.querySelector<HTMLButtonElement>(".zoom-hud-reset")?.click();
        assertEqual(JSON.stringify([plus, minus, reset]), JSON.stringify([1, 1, 1]), "zoom actions");
      } finally {
        flushSync(() => root.unmount());
        host.remove();
      }
    },
  },
  {
    name: "wide documents use a centered Typora-style page column",
    async run() {
      const prose = await mount("A wide document keeps comfortable side margins.");
      const pane = prose.closest<HTMLElement>(".editor-pane");
      assert(pane, "editor pane is missing");
      const previousWidth = pane.style.width;
      const previousFlex = pane.style.flex;
      pane.style.width = "1800px";
      pane.style.flex = "0 0 1800px";
      await nextFrames(3);
      const page = prose.getBoundingClientRect();
      const shell = pane.getBoundingClientRect();
      assert(page.width <= 1121, `page column is too wide: ${page.width}px`);
      assert(
        Math.abs(page.left - shell.left - (shell.right - page.right)) < 2,
        `page column is not centered: left=${page.left - shell.left} right=${shell.right - page.right}`,
      );
      pane.style.width = previousWidth;
      pane.style.flex = previousFlex;
    },
  },
  {
    name: "simple GFM tables size to their content",
    async run() {
      const prose = await mount("| 1 | 2 |\n| --- | --- |\n|  |  |");
      const table = await waitFor<HTMLTableElement>(".ProseMirror table");
      await nextFrames();
      const tableWidth = table.getBoundingClientRect().width;
      const proseWidth = prose.getBoundingClientRect().width;
      assert(
        tableWidth < proseWidth - 160,
        `a small table still spans the editor: table=${Math.round(tableWidth)} editor=${Math.round(proseWidth)}`,
      );
    },
  },
  {
    name: "ordinary table toolbar keeps Typora-style table controls",
    async run() {
      await mount("| A | B |\n| --- | --- |\n| one | two |");
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      const commands: string[] = [];
      try {
        flushSync(() => {
          root.render(
            createElement(TableToolbar, {
              visible: true,
              documentKey: 1,
              run: (command) => {
                commands.push(command);
              },
            }),
          );
        });
        const toolbar = await waitFor<HTMLElement>(".table-toolbar");
        assertEqual(
          toolbar.querySelectorAll(".table-toolbar-btn").length,
          6,
          "the table toolbar lost its grid, alignment, more or delete controls",
        );
        assertEqual(
          document.querySelector(".sheet-formula-bar"),
          null,
          "the removed spreadsheet formula bar returned",
        );
        toolbar.querySelector<HTMLButtonElement>(
          '[aria-label="Adjust table size"]',
        )?.click();
        await nextFrames();
        assert(
          document.querySelector(".table-size-picker") !== null,
          "the table size picker did not open",
        );
        toolbar.querySelector<HTMLButtonElement>(
          '[aria-label="More table actions"]',
        )?.click();
        await nextFrames();
        const more = await waitFor<HTMLElement>(".table-toolbar-menu");
        assert(more.textContent?.includes("Add Row Above"), "row actions are missing");
        assert(more.textContent?.includes("Delete Table"), "delete table is missing");
        more.querySelector<HTMLButtonElement>("button")?.click();
        await nextFrames();
        assertEqual(commands[0], "tableRowAbove", "the toolbar action was not dispatched");
      } finally {
        flushSync(() => root.unmount());
        host.remove();
      }
    },
  },
  {
    name: "Typora regression: code and CodeMirror surfaces inherit the document palette",
    async run() {
      document.documentElement.dataset.uiMode = "light";
      document.documentElement.dataset.uiStyle = "adwaita";
      applyDocTheme(`
        :root {
          --doc-bg: #ffffff;
          --doc-fg: #161616;
          --fg: #161616;
          --fg-muted: #525252;
          --border: #d0d0d0;
          --bg-subtle: #f4f4f4;
          --accent: #0f62fe;
        }
        pre {
          border: 0;
          background: #262626;
          color: #f4f4f4;
        }
      `);
      try {
        const comparePalette = (
          label: string,
          code: HTMLElement,
          codeText: HTMLElement,
          source: HTMLElement,
          sourceText: HTMLElement,
        ) => {
          const codeStyle = getComputedStyle(code);
          const codeTextStyle = getComputedStyle(codeText);
          const sourceStyle = getComputedStyle(source);
          const sourceTextStyle = getComputedStyle(sourceText);
          assertEqual(
            codeStyle.backgroundColor,
            "rgb(38, 38, 38)",
            "the document theme's dark code background was replaced by the light UI palette",
          );
          assertEqual(
            codeStyle.color,
            "rgb(244, 244, 244)",
            "the document theme's light code text was replaced by the light UI palette",
          );
          assertEqual(
            sourceStyle.backgroundColor,
            codeStyle.backgroundColor,
            `${label} source background differs from code: code=${codeStyle.backgroundColor} source=${sourceStyle.backgroundColor}`,
          );
          assertEqual(
            sourceStyle.color,
            codeStyle.color,
            `${label} source color differs from code: code=${codeStyle.color} source=${sourceStyle.color}`,
          );
          assertEqual(
            sourceStyle.borderColor,
            codeStyle.borderColor,
            `${label} source border differs from code: code=${codeStyle.borderColor} source=${sourceStyle.borderColor}`,
          );
          assertEqual(
            sourceTextStyle.color,
            codeTextStyle.color,
            `${label} source text differs from code text: code=${codeTextStyle.color} source=${sourceTextStyle.color}`,
          );
        };

        await mount(
          ["```c", "int value = 1;", "```", "", "```math", "x^2", "```"].join("\n"),
        );
        const mathCode = await waitFor<HTMLElement>(
          ".nota-code-wrap:not(.nota-code-math) > pre",
        );
        const mathCodeText = await waitFor<HTMLElement>(
          ".nota-code-wrap:not(.nota-code-math) .cm-content",
        );
        const mathRender = await waitFor<HTMLElement>(".nota-code-math-render");
        const mathRect = mathRender.getBoundingClientRect();
        mathRender.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: mathRect.left + 8,
            clientY: mathRect.top + 8,
          }),
        );
        const math = await waitFor<HTMLElement>(
          ".nota-code-wrap.nota-code-math-editing > pre",
        );
        const mathText = await waitFor<HTMLElement>(
          ".nota-code-wrap.nota-code-math-editing .cm-content",
        );
        comparePalette("LaTeX", mathCode, mathCodeText, math, mathText);

        await mount(
          ["```c", "int value = 2;", "```", "", "<div>html surface</div>"].join(
            "\n",
          ),
        );
        const htmlCode = await waitFor<HTMLElement>(
          ".nota-code-wrap:not(.nota-code-math) > pre",
        );
        const htmlCodeText = await waitFor<HTMLElement>(
          ".nota-code-wrap:not(.nota-code-math) .cm-content",
        );
        const htmlToggle = await waitFor<HTMLButtonElement>(
          ".nota-html-source-toggle",
        );
        htmlToggle.click();
        const htmlSource = await waitFor<HTMLElement>(
          ".nota-html-source-mode pre.nota-html-source",
        );
        const htmlText = await waitFor<HTMLElement>(
          ".nota-html-source .cm-content",
        );
        assertEqual(
          htmlSource.tagName,
          "PRE",
          "HTML source is not on the shared pre code surface",
        );
        assert(
          htmlSource.classList.contains("nota-source-surface"),
          "HTML source is missing the shared source-surface class",
        );
        comparePalette(
          "HTML",
          htmlCode,
          htmlCodeText,
          htmlSource,
          htmlText,
        );
      } finally {
        applyDocTheme(null);
        document.documentElement.dataset.uiMode = "light";
        document.documentElement.dataset.uiStyle = "adwaita";
      }
    },
  },
  {
    name: "document-specific Markdown syntax survives editor normalization",
    async run() {
      const source = [
        "Setext heading",
        "==============",
        "",
        "+ one",
        "+ two",
        "",
        "1) first",
        "2) second",
      ].join("\n");
      await mount(source);
      await nextFrames(3);
      assertEqual(
        serialized(),
        source,
        "editor rewrote valid setext headings, plus bullets or parenthesis ordered markers",
      );
    },
  },
  {
    name: "document tabs reorder through pointer dragging",
    async run() {
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:0;top:0;width:600px;z-index:-1";
      document.body.append(host);
      const root = createRoot(host);
      let reordered: [number, number, "before" | "after"] | null = null;
      const docs = [1, 2, 3].map((id) => ({
        id,
        title: `Tab ${id}`,
        path: `/tmp/${id}/README.md`,
        text: "",
        draft_id: `draft-${id}`,
        encoding: "utf-8",
        line_ending: "lf",
        dirty: false,
        revision: 0,
      })) as NotaDocument[];
      try {
        flushSync(() => {
          root.render(
            createElement(TabBar, {
              docs,
              activeId: 1,
              onSelect: () => {},
              onClose: () => {},
              onOpenInNewWindow: () => {},
              onMoveToWindow: () => {},
              onReorder: (source, target, place) => {
                reordered = [source, target, place];
              },
            }),
          );
        });
        await nextFrames();
        const tabs = Array.from(host.querySelectorAll<HTMLElement>(".tab"));
        assertEqual(tabs.length, 3, "tab harness size");
        const first = tabs[0]!.getBoundingClientRect();
        const second = tabs[1]!.getBoundingClientRect();
        tabs[0]!.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            button: 0,
            pointerId: 9,
            clientX: first.left + 8,
            clientY: first.top + first.height / 2,
          }),
        );
        window.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            cancelable: true,
            pointerId: 9,
            clientX: second.right - 2,
            clientY: second.top + second.height / 2,
          }),
        );
        window.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            pointerId: 9,
            clientX: second.right - 2,
            clientY: second.top + second.height / 2,
          }),
        );
        await nextFrames();
        assertEqual(
          JSON.stringify(reordered),
          JSON.stringify([1, 2, "after"]),
          "pointer drag did not produce the target order",
        );
      } finally {
        flushSync(() => root.unmount());
        host.remove();
      }
    },
  },
  {
    name: "Left from bold content start traverses both opening stars to paragraph start",
    async run() {
      const prose = await mount("**1**");
      press(prose, "ArrowLeft");
      press(prose, "ArrowLeft");
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "Z**1**",
        "Left did not traverse the opening marker in source character order",
      );
    },
  },
  {
    name: "the nearest strong delimiter closes the run before later stars",
    async run() {
      const prose = await mount(
        "**Tauri 2*. Approach **Typora** spiritually.",
      );
      const strong = prose.querySelector<HTMLElement>("p > strong");
      assert(strong, "the nearest strong delimiter did not create strong text");
      assertEqual(
        strong.textContent,
        "Tauri 2*. Approach ",
        "the strong run ended at the wrong delimiter",
      );
      assert(
        prose.textContent?.endsWith("Typora** spiritually."),
        `the remaining stars were not preserved literally: ${
          JSON.stringify(prose.textContent)
        }`,
      );
    },
  },
  {
    name: "Typora theme colours bridge into document paper and code tokens",
    async run() {
      applyDocTheme(`
        :root {
          --bg-color: #ffffff;
          --text-color: #111111;
          --code-bg-color: #fbfaf7;
          --syntax-keyword-color: #2f3c61;
        }
        pre.md-fences .cm-keyword { color: var(--syntax-keyword-color); }
      `);
      document.documentElement.dataset.editorFontSize = "custom";
      document.documentElement.style.setProperty("--editor-font-size", "26px");
      try {
        await mount("```js\nconst answer = 42;\n```\n\n```mermaid\ngraph TD; A[Start] --> B[End];\n```");
        const keyword = await waitFor<HTMLElement>(
          ".nota-code-cm .token.keyword",
          10_000,
        );
        const preview = await waitFor<HTMLElement>(".nota-diagram-preview");
        const paper = getComputedStyle(
          document.querySelector<HTMLElement>(".editor-pane")!,
        ).getPropertyValue("--doc-bg").trim();
        const code = getComputedStyle(keyword.closest("pre")!)
          .getPropertyValue("--code-bg-color")
          .trim();
        const token = getComputedStyle(keyword).color;
        const diagramPaper = getComputedStyle(preview).backgroundColor;
        const bodySize = getComputedStyle(
          document.querySelector<HTMLElement>(".ProseMirror")!,
        ).fontSize;
        assertEqual(paper, "#ffffff", "Typora document paper was not bridged");
        assertEqual(code, "#fbfaf7", "Typora code background was not bridged");
        assertEqual(token, "rgb(47, 60, 97)", "Typora syntax colour was not applied");
        assertEqual(diagramPaper, "rgb(255, 255, 255)", "diagram inherited the UI paper");
        assertEqual(bodySize, "26px", "custom editor size lost to the Typora root");
      } finally {
        delete document.documentElement.dataset.editorFontSize;
        document.documentElement.style.removeProperty("--editor-font-size");
        applyDocTheme(null);
      }
    },
  },
  {
    name: "invalid Mermaid keeps the native Mermaid 11 bomb in the document danger color",
    async run() {
      applyDocTheme(`
        :root {
          --danger: #123456;
        }
      `);
      try {
        const source = "flowchart TD\n  A[Start --> B[End]";
        await mount(["```mermaid", source, "```"].join("\n"));
        const preview = await waitFor<HTMLElement>(
          '.nota-diagram-preview[data-state="error"]',
          15_000,
        );
        const detail = preview.querySelector<HTMLElement>(".nota-diagram-error-detail");
        const icons = Array.from(
          preview.querySelectorAll<SVGGraphicsElement>(".error-icon"),
        );
        const messages = Array.from(
          preview.querySelectorAll<SVGGraphicsElement>(".error-text"),
        );
        const title = messages[0];
        const version = messages[1];
        const svg = title?.ownerSVGElement;
        assert(
          icons.length === 6 && title && version && svg && detail,
          "the native Mermaid 11 error diagram or its detail is incomplete",
        );
        const viewBox = svg.viewBox.baseVal;
        assert(
          viewBox.width === 2412 && viewBox.height === 512,
          `the Mermaid 11 error viewBox changed: ${JSON.stringify(viewBox)}`,
        );
        assertEqual(title.textContent, "Syntax error in text", "native error title changed");
        assert(
          version.textContent?.startsWith("mermaid version 13."),
          `native Mermaid version label is wrong: ${JSON.stringify(version.textContent)}`,
        );
        const iconBoxes = icons.map((icon) => icon.getBBox());
        const iconRight = Math.max(...iconBoxes.map((box) => box.x + box.width));
        const messageBoxes = messages.map((message) => message.getBBox());
        const messageLeft = Math.min(...messageBoxes.map((box) => box.x));
        const messageRight = Math.max(...messageBoxes.map((box) => box.x + box.width));
        assert(messageLeft > iconRight, "the native error text overlaps the bomb");
        assert(messageRight <= viewBox.width, "the native error text is clipped");
        assert(
          Number.parseFloat(svg.style.width) <= 512.5,
          `the native error diagram ignored Mermaid 11 max-width: ${svg.style.width}`,
        );
        assert(!preview.querySelector(".error-frame"), "a custom error card replaced the native diagram");
        const probe = document.createElement("span");
        probe.style.color = "var(--danger)";
        preview.append(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        for (const icon of icons) {
          assertEqual(getComputedStyle(icon).fill, expected, "the bomb icon ignored --danger");
        }
        for (const message of messages) {
          assertEqual(getComputedStyle(message).fill, expected, "the error text ignored --danger");
        }
        assertEqual(
          detail.textContent,
          `ERROR: ${preview.title}`,
          "the visible Mermaid error detail does not match the parser message",
        );
        assertEqual(
          getComputedStyle(detail).color,
          expected,
          "the visible Mermaid error detail ignored --danger",
        );
        assert(
          serialized().includes(source),
          `invalid Mermaid source was rewritten: ${JSON.stringify(serialized())}`,
        );
      } finally {
        applyDocTheme(null);
      }
    },
  },
  {
    name: "document selection clips formulas and diagrams while code keeps native selection",
    async run() {
      const previousLineNumbers =
        document.documentElement.dataset.codeLineNumbers;
      document.documentElement.dataset.codeLineNumbers = "on";
      try {
        await mount(
          [
            "Math, code, and diagrams.",
            "",
            "$$",
            "\\int_0^1 x^2 dx = \\frac{1}{3}",
            "$$",
            "",
            "```python",
            "total = 1 + 2",
            "total += 3",
            "```",
            "",
            "```mermaid",
            "flowchart LR",
            "  A[Write] --> B[Render]",
            "```",
          ].join("\n"),
        );
        const svg = await waitFor<SVGSVGElement>(
          ".nota-diagram-preview svg",
          15_000,
        );
        await waitFor<HTMLElement>(
          ".nota-code-cm .cm-content",
          15_000,
        );
        const codePre = await waitFor<HTMLElement>(
          ".nota-code-wrap > pre",
          15_000,
        );
        const codeLine = await waitFor<HTMLElement>(
          ".nota-code-cm .cm-line",
          15_000,
        );
        const codeNumber = await waitFor<HTMLElement>(
          ".nota-code-cm .cm-gutterElement",
          15_000,
        );
        const mathRender = await waitFor<HTMLElement>(
          ".nota-math-render",
          15_000,
        );
        const mathBlock = mathRender.closest<HTMLElement>(".nota-math-block");
        assert(mathBlock, "the rendered display formula has no block wrapper");

        const view = editorView;
        assert(view, "editor view is unavailable");
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(
              view.state.doc,
              1,
              view.state.doc.content.size - 1,
            ),
          ),
        );
        await nextFrames(4);

        const probe = document.createElement("span");
        probe.style.backgroundColor =
          "var(--nota-selection-bg, var(--select-text-bg-color, Highlight))";
        probe.style.color =
          "var(--nota-selection-ink, var(--select-text-font-color, highlighttext))";
        document.body.append(probe);
        const expectedBackground = getComputedStyle(probe).backgroundColor;
        const expectedInk = getComputedStyle(probe).color;
        probe.remove();
        const codeProbe = document.createElement("span");
        codeProbe.style.backgroundColor =
          "color-mix(in srgb, var(--fg) 16%, transparent)";
        document.body.append(codeProbe);
        const expectedCodeBackground =
          getComputedStyle(codeProbe).backgroundColor;
        codeProbe.remove();

        const selectionBackground = (element: Element) =>
          getComputedStyle(element, "::selection").backgroundColor;
        const selectionInk = (element: Element) =>
          getComputedStyle(element, "::selection").color;
        const transparent = "rgba(0, 0, 0, 0)";

        assertEqual(
          selectionBackground(codePre),
          transparent,
          "the code fence itself still paints a document-wide selection bar",
        );
        assertEqual(
          selectionBackground(codeLine),
          expectedCodeBackground,
          "embedded CodeMirror text does not use the code selection surface",
        );
        assertEqual(
          selectionBackground(codeNumber),
          transparent,
          "a CodeMirror line number paints a selection background",
        );
        const node = svg.querySelector<SVGGElement>(".node");
        const nodeLabel = node?.querySelector<SVGTextElement>("text");
        assert(node && nodeLabel, "the Mermaid node or its SVG label is missing");
        assertEqual(
          selectionBackground(nodeLabel),
          expectedBackground,
          "Mermaid node labels do not use the document selection color",
        );
        assertEqual(
          selectionInk(nodeLabel),
          expectedInk,
          "Mermaid selected text does not use the selection ink",
        );
        const nodeBox = node.getBoundingClientRect();
        const labelBox = nodeLabel.getBoundingClientRect();
        assert(
          labelBox.width > 0 && labelBox.width < nodeBox.width * 0.9,
          `the Mermaid selection stayed as wide as its node: ` +
            `label=${labelBox.width} node=${nodeBox.width}`,
        );

        assert(
          mathRender.classList.contains("nota-in-text-selection"),
          "the display formula was not marked as atomically selected",
        );
        const mathTarget =
          mathRender.querySelector<HTMLElement>(
            ":scope > mjx-container, :scope > .nota-math-result",
          ) ?? mathRender;
        assert(
          mathTarget.getBoundingClientRect().width <
            mathBlock.getBoundingClientRect().width * 0.8,
          "the LaTeX selection covers the entire block instead of the formula",
        );
      } finally {
        if (previousLineNumbers === undefined) {
          delete document.documentElement.dataset.codeLineNumbers;
        } else {
          document.documentElement.dataset.codeLineNumbers = previousLineNumbers;
        }
        applyDocTheme(null);
      }
    },
  },
  {
    name: "Typora themes keep one code surface and the default math engine",
    async run() {
      const previousLineNumbers = document.documentElement.dataset.codeLineNumbers;
      document.documentElement.dataset.codeLineNumbers = "on";
      applyDocTheme(`
        :root {
          --bg-color: #ffffff;
          --surface-color: #ffffff;
          --text-color: #111111;
          --code-bg-color: #fbfaf7;
          --monospace: "DejaVu Sans Mono", monospace;
        }
        .cm-s-inner {
          background-color: #ffffff;
        }
        pre.md-fences {
          background-color: #fbfaf7;
          border: 1px solid #d0d0d0;
          padding: 1em 1.2em;
        }
        pre.md-fences.ty-contain-cm .md-fences-adv-panel .ty-cm-lang-input {
          background-color: #dbeafe;
          border: 1px solid #93c5fd;
        }
      `);
      try {
        await mount(
          [
            "```python",
            "jlfds",
            "",
            "jhkj",
            "```",
            "",
            "$$",
            "\\LaTeX\\:support.",
            "$$",
          ].join("\n"),
        );
        const code = await waitFor<HTMLElement>(
          ".nota-code-wrap > pre.md-fences",
          15_000,
        );
        const cm = await waitFor<HTMLElement>(
          ".nota-code-wrap .cm-editor",
          15_000,
        );
        const languageWrap = await waitFor<HTMLElement>(
          ".nota-code-wrap .nota-code-lang-wrap",
          15_000,
        );
        const languageInput = await waitFor<HTMLInputElement>(
          ".nota-code-wrap .nota-code-lang-input",
          15_000,
        );
        const math = await waitFor<HTMLElement>(
          '.nota-math-block mjx-container[jax="SVG"]',
          15_000,
        );
        assertEqual(
          getComputedStyle(cm).backgroundColor,
          "rgba(0, 0, 0, 0)",
          "the Typora CodeMirror surface painted a second background inside the code frame",
        );
        assertEqual(
          getComputedStyle(code).backgroundColor,
          "rgb(251, 250, 247)",
          "the Typora code-frame background was lost",
        );
        assertEqual(
          getComputedStyle(languageWrap).backgroundColor,
          "rgba(0, 0, 0, 0)",
          "the Typora language input style was painted on its wrapper",
        );
        assertEqual(
          getComputedStyle(languageInput).backgroundColor,
          "rgb(219, 234, 254)",
          "the Typora language input style did not reach the actual input",
        );
        const cmView = CodeMirrorView.findFromDOM(cm);
        assert(cmView, "the embedded code editor view is unavailable");
        cmView.dispatch({
          selection: { anchor: 0, head: cmView.state.doc.length },
        });
        await nextFrames(4);
        const selectionLayer = cm.querySelector<HTMLElement>(".cm-selectionLayer");
        const selectionParts = Array.from(
          cm.querySelectorAll<HTMLElement>(
            ".cm-selectionLayer .cm-selectionBackground",
          ),
        )
          .map((element) => ({
            rect: element.getBoundingClientRect(),
            background: getComputedStyle(element).backgroundColor,
          }))
          .filter((part) => part.rect.width > 0 && part.rect.height > 0)
          .sort((left, right) => left.rect.top - right.rect.top);
        const gutter = cm.querySelector<HTMLElement>(".cm-gutters");
        const content = cm.querySelector<HTMLElement>(".cm-content");
        assert(
          selectionLayer && gutter && content && selectionParts.length >= 3,
          "the code block lost CodeMirror's full-line selection rectangles",
        );
        const gutterRight = gutter.getBoundingClientRect().right;
        const contentWidth = content.getBoundingClientRect().width;
        const firstSelection = selectionParts[0]!;
        const lastSelection = selectionParts.at(-1)!;
        assert(
          selectionParts.every((part) => part.rect.left >= gutterRight - 1),
          "the code-block selection painted over the line-number gutter",
        );
        assert(
          firstSelection.rect.width >= contentWidth * 0.75,
          "a selected line that continues past the newline did not fill the line",
        );
        assert(
          lastSelection.rect.width < firstSelection.rect.width * 0.5,
          "the final partial line was stretched across the whole code block",
        );
        assert(
          selectionParts.every((part) => part.background !== "rgba(0, 0, 0, 0)"),
          "the code-block selection layer was transparent",
        );
        assert(
          math.querySelector("svg"),
          "a Typora theme without --math-font lost the default MathJax SVG output",
        );
        const render = math.closest<HTMLElement>(".nota-math-render");
        assert(render, "the math renderer is missing");
        assert(
          !getComputedStyle(render).getPropertyValue("--font-math").includes("DejaVu Sans Mono"),
          "the Typora monospace font leaked into the math font",
        );
      } finally {
        if (previousLineNumbers === undefined) {
          delete document.documentElement.dataset.codeLineNumbers;
        } else {
          document.documentElement.dataset.codeLineNumbers = previousLineNumbers;
        }
        applyDocTheme(null);
      }
    },
  },
  {
    name: "reverse pointer selection crosses an embedded code block",
    async run() {
      await mount(
        [
          "Before the blocks.",
          "",
          "```python",
          "total = 1 + 2",
          "total += 3",
          "```",
          "",
          "After the blocks.",
        ].join("\n"),
      );
      await nextFrames(4);
      const codeContent = await waitFor<HTMLElement>(
        ".nota-code-cm .cm-content",
        15_000,
      );
      const codeLine = await waitFor<HTMLElement>(
        ".nota-code-cm .cm-line",
        15_000,
      );
      assertEqual(
        codeContent.getAttribute("contenteditable"),
        "false",
        "an unfocused embedded CodeMirror remained a nested editing host",
      );
      const paragraphs = Array.from(
        document.querySelectorAll<HTMLElement>(".ProseMirror > p"),
      );
      const before = paragraphs.find(
        (paragraph) => paragraph.textContent?.includes("Before the blocks."),
      );
      const after = paragraphs.find(
        (paragraph) => paragraph.textContent?.includes("After the blocks."),
      );
      assert(
        before && after,
        "the reverse-selection fixture did not render both surrounding paragraphs",
      );
      const start = after.getBoundingClientRect();
      const end = before.getBoundingClientRect();
      await requestNativeDrag(
        start.right - 3,
        start.top + start.height / 2,
        end.left + 3,
        end.top + end.height / 2,
      );
      await nextFrames(4);
      const view = editorView;
      assert(view, "editor view is unavailable");
      const selection = view.state.selection;
      const selectedText = view.state.doc.textBetween(
        selection.from,
        selection.to,
        "\n",
        "\n",
      );
      assert(
        selectedText.includes("After the blocks.") &&
          selectedText.includes("total = 1 + 2") &&
          selectedText.includes("Before the blocks."),
        `reverse pointer selection did not cross the code block: ` +
          `range=${selection.from}-${selection.to} text=${JSON.stringify(selectedText)}`,
      );
      const domSelectedText = window.getSelection()?.toString() ?? "";
      assert(
        domSelectedText.includes("total = 1 + 2"),
        `reverse pointer selection stopped at the code DOM boundary: ` +
          `dom=${JSON.stringify(domSelectedText)}`,
      );
      assert(
        document.querySelector(".ProseMirror .nota-text-selection") !== null,
        "the custom text selection highlight did not render",
      );
      assertEqual(
        codeContent.getAttribute("contenteditable"),
        "false",
        "crossing the code block incorrectly turned on its editing host",
      );
      const codeRect = codeLine.getBoundingClientRect();
      await requestNativePointer(
        codeRect.left + 8,
        codeRect.top + codeRect.height / 2,
      );
      await nextFrames(4);
      assertEqual(
        codeContent.getAttribute("contenteditable"),
        "true",
        "clicking the code block did not restore its editable host",
      );
      assert(
        codeContent === document.activeElement ||
          codeContent.contains(document.activeElement),
        `clicking the code block did not focus CodeMirror: active=${
          document.activeElement?.className ?? document.activeElement?.tagName ?? "none"
        }`,
      );
    },
  },
  {
    name: "Shift Enter inserts one plain newline inside the paragraph",
    async run() {
      const prose = await mount("hello");
      const view = editorView;
      assert(view, "editor view is unavailable");
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 6)),
      );
      view.focus();
      assert(
        !press(prose, "Enter", { shiftKey: true, code: "Enter" }),
        "Shift+Enter was not consumed by the editor",
      );
      await nextFrames();
      await typeText("world");
      const paragraph = view.state.doc.firstChild;
      assert(
        paragraph?.type.name === "paragraph" &&
          paragraph.childCount === 3 &&
          paragraph.child(1).type.name === "hardbreak" &&
          paragraph.child(1).attrs.isInline === true &&
          Array.from({ length: view.state.doc.childCount }, (_, index) =>
            view.state.doc.child(index),
          ).filter((child) => child.content.size > 0).length === 1,
        `Shift+Enter split the paragraph instead of inserting a soft line break: ` +
          `markdown=${JSON.stringify(serialized())} doc=${JSON.stringify(view.state.doc.toJSON())}`,
      );
      assertEqual(
        serialized(),
        "hello\nworld",
        "Shift+Enter did not serialize as one plain newline",
      );
      const breaks = prose.querySelectorAll('br[data-type="hardbreak"]');
      assertEqual(breaks.length, 1, "Shift+Enter did not render one line break");
    },
  },
  {
    name: "a single newline stays a soft line break inside one paragraph",
    async run() {
      const prose = await mount("你好\n\n你好\n你好");
      await nextFrames();
      const blocks = contentBlocks(prose);
      assertEqual(blocks.length, 2, "single newline was split into an extra paragraph");
      const second = blocks[1];
      assert(
        second instanceof HTMLElement &&
          second.querySelectorAll('br[data-type="hardbreak"]').length === 1,
        "single newline did not render as one line break in its paragraph",
      );
      assertEqual(
        serialized(),
        "你好\n\n你好\n你好",
        "single newline did not round-trip through Markdown",
      );
    },
  },
  {
    name: "bold closing markers render after the caret at the inner boundary",
    async run() {
      await mount("**1**");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 3, head: 3 }),
        "caret did not start at the bold content boundary",
      );
      await requestNativeKey("arrow-right-inner");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 4, head: 4 }),
        "Right did not stop between the two closing stars",
      );
      await requestNativeKey("arrow-right-outer");
      await nextFrames();
      editor!.insertAtCursorPlace("X");
      await nextFrames();
      assertEqual(serialized(), "**1**X", "Right did not exit the closing marker boundary");
    },
  },
  {
    name: "Right crosses a closing italic star at the end of the line",
    async run() {
      const prose = await mount("*memory*");
      press(prose, "End");
      await requestNativeKey("arrow-left-before-final-italic-star");
      const marker = prose.querySelector<HTMLElement>(
        '.nota-syntax-marker[data-syntax="emphasis"][data-side="right"]',
      );
      assert(marker, "closing italic star is missing");
      const markerRange = document.createRange();
      markerRange.selectNodeContents(marker);
      const markerRect = markerRange.getBoundingClientRect();
      assertEqual(
        getComputedStyle(marker).fontSize,
        getComputedStyle(prose).fontSize,
        "source marker uses a different font size from its line",
      );
      const caretBefore = document
        .querySelector<HTMLElement>(".nota-blink-caret")
        ?.getBoundingClientRect();
      assert(
        caretBefore && caretBefore.left <= markerRect.left + 1,
        "caret did not start on the left side of the final italic star",
      );

      await requestNativeKey("arrow-right-after-final-italic-star");
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 9, head: 9 }),
        "Right did not move the document selection past the final italic star",
      );
      const caretAfter = document
        .querySelector<HTMLElement>(".nota-blink-caret")
        ?.getBoundingClientRect();
      assert(
        caretAfter && caretAfter.left >= markerRect.right - 1,
        `painted caret did not follow the selection past the final italic star: ${
          caretAfter ? `${caretAfter.left}/${markerRect.right}` : "missing"
        }`,
      );
      editor!.insertAtCursorPlace("X");
      await nextFrames();
      assertEqual(serialized(), "*memory*X", "typed text entered the closing italic mark");
    },
  },
  {
    name: "pinch gestures zoom the page without changing editor text size",
    async run() {
      const host = document.createElement("div");
      document.body.append(host);
      const reactRoot = createRoot(host);
      const documentRoot = document.documentElement;
      const previousFont = documentRoot.style.getPropertyValue("--editor-font-size");
      const previousMode = documentRoot.dataset.editorFontSize;
      const internals = (
        window as unknown as {
          __TAURI_INTERNALS__?: { metadata?: unknown };
        }
      ).__TAURI_INTERNALS__;
      const previousMetadata = internals?.metadata;
      const settings = {
        ui_font_size: 15,
        appearance: {
          zoom: 100,
          ctrl_wheel_zoom: false,
          ctrl_wheel_target: "font_size",
          custom_font_size: false,
        },
      } as unknown as Settings;
      try {
        mockWindows("main");
        flushSync(() => {
          reactRoot.render(createElement(ZoomGestureProbe, { settings }));
        });
        await nextFrames(4);
        webviewZoomValues.length = 0;

        const first = new WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: -10,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
          cancelable: true,
        });
        const second = new WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: -10,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
          cancelable: true,
        });
        window.dispatchEvent(first);
        window.dispatchEvent(second);
        await nextFrames(2);
        assert(first.defaultPrevented, "the first pinch event reached native zoom");
        assert(second.defaultPrevented, "the second pinch event reached native zoom");
        assertEqual(
          webviewZoomValues.at(-1),
          1.1,
          "pinch did not step whole-page zoom to 110%",
        );
        assertEqual(
          documentRoot.style.getPropertyValue("--editor-font-size"),
          previousFont,
          "pinch changed editor font size",
        );

        flushSync(() => {
          reactRoot.render(
            createElement(ZoomGestureProbe, {
              settings: {
                ...settings,
                appearance: {
                  ...settings.appearance,
                  ctrl_wheel_zoom: true,
                },
              } as Settings,
            }),
          );
        });
        await nextFrames(3);
        webviewZoomValues.length = 0;
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Control",
            bubbles: true,
            cancelable: true,
          }),
        );
        const ctrlWheel = new WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: -100,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
          cancelable: true,
        });
        window.dispatchEvent(ctrlWheel);
        await nextFrames(2);
        assert(ctrlWheel.defaultPrevented, "physical Ctrl+wheel reached native zoom");
        assertEqual(
          webviewZoomValues.length,
          0,
          "physical Ctrl+wheel ignored the configured font-size target",
        );
        assertEqual(
          documentRoot.style.getPropertyValue("--editor-font-size"),
          "16px",
          "physical Ctrl+wheel did not change editor font size",
        );
        window.dispatchEvent(
          new KeyboardEvent("keyup", {
            key: "Control",
            bubbles: true,
            cancelable: true,
          }),
        );

        webviewZoomValues.length = 0;
        window.dispatchEvent(new Event("gesturestart", { cancelable: true }));
        const gesture = new Event("gesturechange", {
          cancelable: true,
        }) as Event & { scale: number };
        gesture.scale = 1.2;
        window.dispatchEvent(gesture);
        await nextFrames(2);
        assert(gesture.defaultPrevented, "WebKit pinch reached native zoom");
        assertEqual(
          webviewZoomValues.at(-1),
          1.3,
          "WebKit pinch did not snap page zoom to 130%",
        );
        window.dispatchEvent(new Event("gestureend", { cancelable: true }));
      } finally {
        reactRoot.unmount();
        host.remove();
        if (internals) internals.metadata = previousMetadata;
        if (previousFont) {
          documentRoot.style.setProperty("--editor-font-size", previousFont);
        } else {
          documentRoot.style.removeProperty("--editor-font-size");
        }
        if (previousMode === undefined) delete documentRoot.dataset.editorFontSize;
        else documentRoot.dataset.editorFontSize = previousMode;
      }
    },
  },
  {
    name: "tap into another paragraph promotes the complete literal pair it leaves",
    async run() {
      await mount("Target paragraph");
      const view = editorView;
      assert(view, "editor view is unavailable");
      const paragraph = view.state.schema.nodes.paragraph;
      assert(paragraph, "paragraph node is unavailable");
      const literal = paragraph.create(
        null,
        view.state.schema.text("**1**"),
      );
      const insert = view.state.tr.insert(0, literal);
      insert.setSelection(TextSelection.create(insert.doc, 5));
      insert.setMeta("nota-mark-hint-literal", true);
      view.dispatch(insert);

      const target = [...document.querySelectorAll<HTMLElement>(".ProseMirror p")]
        .find((element) => element.textContent === "Target paragraph");
      assert(target, "target paragraph is missing");
      const rect = target.getBoundingClientRect();
      await requestNativePointer(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      assertEqual(
        document.querySelector(".ProseMirror strong")?.textContent,
        "1",
        "literal bold source did not promote after the caret left its paragraph: " +
          `html=${document.querySelector(".ProseMirror")?.innerHTML ?? ""} ` +
          `selection=${JSON.stringify(editor!.selectionRange())}`,
      );
      assertEqual(
        serialized(),
        "**1**\n\nTarget paragraph",
        "touch promotion changed unrelated Markdown source",
      );
    },
  },
  {
    name: "Backspace before a bold closing marker deletes text, not the marker group",
    async run() {
      await mount("**abc**");
      await nextFrames();
      for (let index = 0; index < 3; index++) {
        await requestNativeKey(`arrow-right-${index}`);
        await nextFrames();
      }
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 6, head: 6 }),
        "caret did not reach the bold content end",
      );
      await requestNativeKey("backspace");
      await nextFrames();
      assertEqual(serialized(), "**ab**", "Backspace removed the whole bold marker group");
      assertEqual(
        document.querySelector(".ProseMirror strong")?.textContent,
        "ab",
        "bold formatting was lost with the deleted character",
      );
    },
  },
  {
    name: "Delete at a bold inner boundary does not flash the closing stars",
    async run() {
      await mount("**abc**");
      await nextFrames();
      for (let index = 0; index < 3; index++) {
        await requestNativeKey(`arrow-right-delete-${index}`);
        await nextFrames();
      }
      await requestNativeKey("delete");
      await nextFrames();
      assertEqual(serialized(), "**abc*", "Delete did not remove exactly one closing star");
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 6, head: 6 }),
        "Delete moved the caret away from the content boundary",
      );
    },
  },
  {
    name: "Delete at a bold opening marker removes one source character",
    async run() {
      const prose = await mount("**the**");
      press(prose, "Home");
      await nextFrames();
      await requestNativeKey("delete");
      await nextFrames();
      assertEqual(
        serialized(),
        "*the**",
        "Delete did not remove exactly one opening star",
      );
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 2, head: 2 }),
        "Delete did not leave the caret after the remaining literal star",
      );
    },
  },
  {
    name: "Backspace at a bold opening marker removes one source character",
    async run() {
      await mount("**the**");
      await nextFrames();
      await requestNativeKey("backspace-opening-bold");
      await nextFrames();
      assertEqual(
        serialized(),
        "*the**",
        "Backspace did not remove exactly one opening star",
      );
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 2, head: 2 }),
        "Backspace did not leave the caret after the remaining literal star",
      );
    },
  },
  {
    name: "Backspace after a closing marker removes exactly one star and keeps the caret after it",
    async run() {
      const prose = await mount("**men**");
      press(prose, "End");
      await nextFrames();
      await requestNativeKey("backspace-after-bold");
      await nextFrames();
      assertEqual(serialized(), "**men*", "Backspace did not leave one literal closing star");
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 7, head: 7 }),
        "caret jumped back into the bold content after deleting one closing star",
      );
    },
  },
  {
    name: "Left from outside a bold mark, then through its closing group",
    async run() {
      const prose = await mount("**the**");
      press(prose, "End");
      await nextFrames();
      await requestNativeKey("arrow-left-from-bold-end");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 7, head: 7 }),
        "first Left did not stop between the two closing stars",
      );
      assertEqual(
        document.querySelectorAll('.nota-syntax-marker[data-side="right"]').length,
        2,
        "closing marker pair disappeared on entering its inner side",
      );
      await requestNativeKey("arrow-left-into-bold");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 6, head: 6 }),
        "second Left did not stop before the whole closing group",
      );
      await requestNativeKey("arrow-left-into-text");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 5, head: 5 }),
        "third Left did not enter the bold text by one character",
      );
    },
  },
  {
    name: "Left from following text reveals the closing group before entering it",
    async run() {
      const prose = await mount("**the**a");
      press(prose, "End");
      await nextFrames();
      assert(
        prose.querySelectorAll(
          '.nota-syntax-marker[data-side="right"]:not(.nota-syntax-active)',
        ).length > 0,
        "closing delimiter nodes disappeared when the caret left the mark",
      );
      await requestNativeKey("arrow-left-following-bold");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 8, head: 8 }),
        "first Left did not stop outside the revealed closing group",
      );
      assertEqual(
        prose.querySelectorAll(
          '.nota-syntax-marker[data-side="right"]:not(.nota-syntax-active)',
        ).length,
        0,
        "revealed closing group remained visually hidden",
      );
      await requestNativeKey("arrow-left-inside-bold-close");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 7, head: 7 }),
        "second Left did not stop between the closing stars",
      );
      await requestNativeKey("arrow-left-before-bold-close");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 6, head: 6 }),
        "third Left did not stop before the closing group",
      );
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "**theZ**a",
        "Left did not traverse the closing group in Typedown source order",
      );
    },
  },
  {
    name: "typing after bold preserves its hidden closing group boundaries",
    async run() {
      const prose = await mount("**the**a");
      press(prose, "End");
      await typeText("b");
      await nextFrames();
      assert(
        prose.querySelectorAll(
          '.nota-syntax-marker[data-side="right"]:not(.nota-syntax-active)',
        ).length > 0,
        "editing following text removed the hidden closing delimiter nodes",
      );
      await requestNativeKey("arrow-left-after-following-edit-1");
      await nextFrames();
      await requestNativeKey("arrow-left-after-following-edit-2");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "**the**Zab",
        "typing after bold collapsed the caret boundary outside its closing group",
      );
    },
  },
  {
    name: "inserting an empty HTML comment focuses its editable body",
    async run() {
      await mount("");
      assert(editor!.runCommand("comment"), "comment command was rejected");
      const content = await waitFor<HTMLElement>(".nota-html-source .cm-content");
      await nextFrames();
      assert(
        content.closest(".nota-html-block")?.contains(document.activeElement),
        "the inserted comment did not enter source editing",
      );
      await typeText("note");
      await nextFrames();
      assertEqual(
        serialized(),
        "<!-- note -->",
        "typing did not begin inside the HTML comment",
      );
    },
  },
  {
    name: "HTML source editor keeps its code beside the line-number gutter",
    async run() {
      const previousLineNumbers =
        document.documentElement.dataset.codeLineNumbers;
      document.documentElement.dataset.codeLineNumbers = "on";
      try {
      const html = `<p align="center">
  <a href="https://github.com/Nota-MD/Nota/releases">
    <img alt="Release" src="https://img.shields.io/badge/release-v0.13.0--beta-e95420?style=flat-square">
  </a>
  <a href="LICENSE">
    <img alt="License" src="https://img.shields.io/badge/license-BSD--2--Clause-2e3440?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota/releases">
    <img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%7C%20Windows-5e6272?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota-plugins">
    <img alt="Extensions" src="https://img.shields.io/badge/extensions-Nota--plugins-6f42c1?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota-themes">
    <img alt="Themes" src="https://img.shields.io/badge/themes-Nota--themes-eda870?style=flat-square">
  </a>
</p>`;
      await mount(html);
      const toggle = await waitFor<HTMLButtonElement>(".nota-html-source-toggle");
      toggle.click();
      await waitFor(".nota-html-source .cm-editor");
      await nextFrames();
      const source = document.querySelector<HTMLElement>(".nota-html-source");
      const scroller = document.querySelector<HTMLElement>(
        ".nota-html-source .cm-scroller",
      );
      const content = document.querySelector<HTMLElement>(
        ".nota-html-source .cm-content",
      );
      const gutter = document.querySelector<HTMLElement>(
        ".nota-html-source .cm-gutters",
      );
      assert(source && scroller && content && gutter, "HTML source editor is incomplete");
      assertEqual(source.tagName, "PRE", "HTML source editor is not a pre surface");
      assert(
        source.classList.contains("nota-source-surface") &&
          source.classList.contains("nota-code-theme-surface"),
        "HTML source editor is missing the shared code theme surface",
      );
      const sourceRect = source.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const gutterRect = gutter.getBoundingClientRect();
      assertEqual(scroller.scrollTop, 0, "HTML source editor opened scrolled away from line 1");
      assert(
        contentRect.top - sourceRect.top < 40,
        `HTML code starts ${Math.round(contentRect.top - sourceRect.top)}px below its source surface`,
      );
      assert(
        Math.abs(contentRect.top - gutterRect.top) < 40,
        `HTML code and line numbers disagree: content=${Math.round(contentRect.top)}, gutter=${Math.round(gutterRect.top)}`,
      );
      } finally {
        if (previousLineNumbers === undefined) {
          delete document.documentElement.dataset.codeLineNumbers;
        } else {
          document.documentElement.dataset.codeLineNumbers = previousLineNumbers;
        }
      }
    },
  },
  {
    name: "failed HTML badge images fall back to their visible labels",
    async run() {
      await mount(`<p align="center">
  <a href="https://example.com/releases"><img alt="Release" src="http://127.0.0.1:1/release.svg"></a>
  <a href="https://example.com/platforms"><img alt="Platforms" src="http://127.0.0.1:1/platforms.svg"></a>
</p>`);
      await waitFor('.nota-html-render[data-state="ready"]');
      const deadline = performance.now() + 3000;
      while (
        document.querySelectorAll(".nota-html-image-fallback").length < 2 &&
        performance.now() < deadline
      ) {
        await sleep(25);
      }
      const fallbacks = Array.from(
        document.querySelectorAll<HTMLElement>(".nota-html-image-fallback"),
      ).map((element) => element.textContent);
      assertEqual(
        JSON.stringify(fallbacks),
        JSON.stringify(["Release", "Platforms"]),
        "failed HTML badge images did not expose their alt labels",
      );
      assertEqual(
        document.querySelectorAll(".nota-html-render img:not([hidden])").length,
        0,
        "broken HTML image glyphs remained visible behind the labels",
      );
    },
  },
  {
    name: "extended inline HTML tags survive block sanitization",
    async run() {
      await mount(
        `<p><bdo dir="rtl">abc</bdo> <cite>cite</cite> <dfn>dfn</dfn> ` +
          `<ruby>漢<rp>(</rp><rt>kan</rt><rp>)</rp></ruby> ` +
          `<strike>strike</strike> <time datetime="2026-12-12">today</time> ` +
          `<tt>tt</tt> one<wbr>two</p>`,
      );
      const render = await waitFor<HTMLElement>('.nota-html-render[data-state="ready"]');
      for (const tag of [
        "bdo",
        "cite",
        "dfn",
        "rp",
        "rt",
        "ruby",
        "strike",
        "time",
        "tt",
        "wbr",
      ]) {
        assert(render.querySelector(tag), `sanitized HTML dropped <${tag}>`);
      }
      assertEqual(
        render.querySelector("bdo")?.getAttribute("dir"),
        "rtl",
        "bdo direction was dropped",
      );
      assertEqual(
        render.querySelector("time")?.getAttribute("datetime"),
        "2026-12-12",
        "time datetime was dropped",
      );
    },
  },
  {
    name: "typed block HTML renders after Enter",
    async run() {
      const prose = await mount("");
      await typeText("<div>hello html</div>");
      press(prose, "Enter");
      await nextFrames(8);
      const render = await waitFor<HTMLElement>('.nota-html-render[data-state="ready"]');
      assertEqual(render.textContent?.trim(), "hello html", "typed HTML did not render its content");
      assertEqual(
        serialized(),
        "<div>hello html</div>",
        `typed HTML changed its source: ${JSON.stringify(serialized())}`,
      );
      const active = document.activeElement;
      assert(
        active?.closest(".nota-html-block") === null,
        "the caret stayed inside the HTML block instead of the paragraph after it",
      );
    },
  },
  {
    name: "bold delimiters stay paired while typing inside a level-one heading",
    async run() {
      const prose = await mount("# ");
      await typeText("**first**");
      const strong = prose.querySelector<HTMLElement>("h1 strong");
      assert(
        strong,
        `heading did not promote complete bold delimiters: ` +
          `markdown=${JSON.stringify(serialized())} html=${JSON.stringify(prose.innerHTML)}`,
      );
      assertEqual(
        strong.textContent,
        "first",
        `heading wrapped the wrong text as bold: markdown=${JSON.stringify(serialized())}`,
      );
      assertEqual(serialized(), "# **first**", "heading bold delimiters were split or duplicated");
      assert(prose.querySelector("h1 strong") !== null, "heading no longer renders a strong span");
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 10, head: 10 }),
        "caret did not settle after the complete closing marker",
      );
    },
  },
  {
    name: "an inherited bold mark does not add literal markers to a heading",
    async run() {
      const prose = await mount("");
      const trace: Array<Record<string, unknown>> = [];
      press(prose, "b", { ctrlKey: true });
      trace.push({
        step: "bold",
        markdown: serialized(),
        html: prose.innerHTML,
        text: prose.querySelector("p")?.textContent,
        selection: editor!.selectionRange(),
      });
      await typeText("#");
      trace.push({
        step: "hash",
        markdown: serialized(),
        html: prose.innerHTML,
        text: prose.querySelector("p")?.textContent,
        selection: editor!.selectionRange(),
      });
      await typeText(" ");
      await nextFrames();
      trace.push({ step: "space", markdown: serialized(), html: prose.innerHTML });
      await typeText("何以起源");
      trace.push({ step: "body", markdown: serialized(), html: prose.innerHTML });
      press(prose, "Enter");
      await nextFrames();
      trace.push({ step: "enter", markdown: serialized(), html: prose.innerHTML });
      assertEqual(
        serialized(),
        "# 何以起源",
        `heading gained literal bold delimiters: ${JSON.stringify(trace)}`,
      );
      assertEqual(
        prose.querySelector("h1 strong"),
        null,
        "heading content kept a redundant strong mark",
      );
    },
  },
  {
    name: "optional Markdown pairing inserts, skips and removes its closing marker",
    async run() {
      const prose = await mount("", { autoPair: true });
      await typeText("*word");
      await nextFrames();
      assertEqual(serialized(), "*word*", "typed emphasis did not auto-pair");
      const emphasis = prose.querySelector<HTMLElement>("em");
      assert(emphasis, "auto-paired emphasis did not render");
      assertEqual(emphasis.textContent, "word", "auto-pair wrapped the wrong text");

      const empty = await mount("", { autoPair: true });
      await typeText("*");
      assertEqual(
        empty.textContent,
        "**",
        "empty Markdown pair was not inserted",
      );
      press(empty, "Backspace");
      await nextFrames();
      assertEqual(serialized(), "", "Backspace left half of the empty Markdown pair");

      const backtick = await mount("", { autoPair: true });
      await typeText("`");
      assertEqual(
        backtick.textContent,
        "`",
        "a single backtick in ordinary Markdown was auto-completed",
      );
      await typeText("word`");
      assertEqual(
        serialized(),
        "`word`",
        "literal backticks did not form a code span after the closing keystroke",
      );
    },
  },
  {
    name: "Left repeatedly reaches the start of a bold word inside a level-one heading",
    async run() {
      const prose = await mount("# **first**");
      press(prose, "End");
      await nextFrames();
      for (let index = 0; index < 9; index++) {
        await requestNativeKey(`arrow-left-${index}`);
        await nextFrames();
      }
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(serialized(), "# Z**first**", "heading caret got trapped inside the opening stars");
    },
  },
  {
    name: "heading and body expose the same strong delimiter boundaries",
    async run() {
      const snapshot = (root: HTMLElement) => ({
        strong: root.querySelector<HTMLElement>("strong")?.textContent ?? null,
        left: root.querySelectorAll(
          '.nota-syntax-marker[data-side="left"]',
        ).length,
        right: root.querySelectorAll(
          '.nota-syntax-marker[data-side="right"]',
        ).length,
        activeLeft: root.querySelectorAll(
          '.nota-syntax-marker[data-side="left"].nota-syntax-active',
        ).length,
        activeRight: root.querySelectorAll(
          '.nota-syntax-marker[data-side="right"].nota-syntax-active',
        ).length,
      });

      const body = await mount("alpha **Markdown** omega");
      press(body, "End");
      await nextFrames();
      for (let index = 0; index < 8; index++) {
        await requestNativeKey(`arrow-left-heading-parity-body-${index}`);
        await nextFrames();
      }
      const bodyState = snapshot(body);

      const heading = await mount("# alpha **Markdown** omega");
      press(heading, "End");
      await nextFrames();
      for (let index = 0; index < 8; index++) {
        await requestNativeKey(`arrow-left-heading-parity-h1-${index}`);
        await nextFrames();
      }
      const headingState = snapshot(heading);

      assertEqual(headingState.strong, "Markdown", "heading strong text changed");
      assertEqual(
        JSON.stringify(headingState),
        JSON.stringify(bodyState),
        "heading used a different strong rendering or delimiter boundary state",
      );
      assertEqual(
        headingState.activeRight,
        2,
        "heading did not expose both closing delimiter characters",
      );
    },
  },
  {
    name: "highlight Left traverses opening delimiters in source order",
    async run() {
      await mount("==1==");
      await nextFrames();
      await requestNativeKey("arrow-left-highlight-inner");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 2, head: 2 }),
        "first Left did not stop between the opening highlight markers",
      );
      await requestNativeKey("arrow-left-highlight-outer");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 1, head: 1 }),
        "second Left did not leave the opening highlight marker",
      );
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "Z==1==",
        "Left did not traverse the highlight opening delimiter in source order",
      );
    },
  },
  {
    name: "typing a star after an emphasis closing run keeps the new star",
    async run() {
      const prose = await mount("*1*");
      press(prose, "End");
      await nextFrames();
      await typeText("*");
      assert(
        serialized().endsWith("*"),
        `typing a second closing star swallowed it: ${JSON.stringify(serialized())}`,
      );
    },
  },
  {
    name: "typing and deleting a backslash between closing stars keeps bold source",
    async run() {
      await mount("**Typora**");
      editor!.restoreSelection({ anchor: 11, head: 11 });
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 11, head: 11 }),
        "End did not collapse at the paragraph end",
      );
      await requestNativeKey("arrow-left-before-backslash");
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 10, head: 10 }),
        "Left did not stop between the closing bold stars",
      );
      await requestNativeKey("text-\\");
      await sleep(60);
      await nextFrames();
      assertEqual(
        serialized(),
        "**Typora*\\*",
        "typing a backslash did not remain between the closing stars",
      );
      const typedSelection = editor!.selectionRange();
      assert(
        typedSelection.anchor === typedSelection.head,
        `typing a backslash left a non-collapsed selection: ${JSON.stringify(typedSelection)}`,
      );
      await requestNativeKey("backspace-after-backslash");
      await sleep(60);
      await nextFrames();
      assertEqual(
        serialized(),
        "**Typora**",
        "Backspace did not restore the original bold source",
      );
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 10, head: 10 }),
        "Backspace did not leave the caret between the restored closing stars",
      );
    },
  },
  {
    name: "Ctrl+B reveals both bold delimiter groups around the selected text",
    async run() {
      const prose = await mount("spiritually.");
      editor!.restoreSelection({ anchor: 1, head: 13 });
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 1, head: 13 }),
        "keyboard did not select the paragraph text before Ctrl+B",
      );
      await requestNativeKey("ctrl-b");
      await sleep(60);
      await nextFrames();
      assertEqual(
        serialized(),
        "**spiritually.**",
        "Ctrl+B did not apply bold to the selected text",
      );
      const visibleMarkers = prose.querySelectorAll(
        ".nota-syntax-marker.nota-syntax-active",
      );
      assertEqual(
        visibleMarkers.length,
        4,
        "Ctrl+B left one or both bold delimiter groups hidden",
      );
    },
  },
  {
    name: "Ctrl+A then Ctrl+B bolds every text block",
    async run() {
      await mount("你好\n\nworld");
      await requestNativeKey("ctrl-a");
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(60);
      await nextFrames();
      assertEqual(
        serialized(),
        "**你好**\n\n**world**",
        "Ctrl+B did not format the whole-document selection",
      );
      const selected = editor!.selectionRange();
      assert(
        selected.anchor !== selected.head,
        "Ctrl+B collapsed the whole-document selection",
      );
    },
  },
  {
    name: "Ctrl+B over several paragraphs keeps the paragraph count",
    async run() {
      const lines = [
        "Version 0.0",
        "Nota 是完全的自由软件，使用 BSD 2 Clause 作为发行使用的许可证。",
        "这是Nota软件的用户须知，您",
      ];
      const markdown = lines.join("\n\n");
      const prose = await mount(markdown);
      editor!.restoreSelection({
        anchor: 1,
        head:
          1 +
          lines.reduce((length, line) => length + Array.from(line).length, 0) +
          2 * (lines.length - 1),
      });
      await nextFrames();
      const paragraphsBefore = contentBlocks(prose).filter(
        (block) => block.tagName === "P",
      ).length;
      await requestNativeKey("ctrl-b");
      await sleep(60);
      await nextFrames();

      assertEqual(
        serialized(),
        `**${[
          "Version 0.0",
          "Nota 是完全的自由软件，使用 BSD 2 Clause 作为发行使用的许可证。",
          "这是Nota软件的用户须知，您",
        ].join("**\n\n**")}**`,
        "Ctrl+B changed the source or introduced a separator blank line",
      );
      assertEqual(
        contentBlocks(prose).filter((block) => block.tagName === "P").length,
        3,
        `Ctrl+B changed the paragraph count: before=${paragraphsBefore}, ` +
          `html=${prose.innerHTML}, markdown=${JSON.stringify(serialized())}`,
      );
      const paragraphBoxes = Array.from(
        prose.querySelectorAll<HTMLElement>("p"),
      ).map((paragraph) => paragraph.getBoundingClientRect());
      for (let index = 1; index < paragraphBoxes.length; index++) {
        const gap = paragraphBoxes[index]!.top - paragraphBoxes[index - 1]!.bottom;
        assert(
          gap < 48,
          `Ctrl+B introduced an oversized paragraph gap: ${JSON.stringify(
            paragraphBoxes.map((box) => box.toJSON()),
          )}`,
        );
      }
    },
  },
  {
    name: "Ctrl+B on the final paragraph does not append a blank block",
    async run() {
      const heading = "Nota 软件使用须知";
      const version = "版本： Version 0.0（2026/11/12）";
      const body =
        "Nota 是完全的自由软件，采用 BSD 2 Clause 许可证发行。其原版本如下，相比之下，本文不具有法律效力，仅供参考：";
      const prose = await mount(`# ${heading}\n\n${version}\n\n${body}`);
      const bodyStart = heading.length + version.length + 5;
      editor!.restoreSelection({
        anchor: bodyStart,
        head: bodyStart + body.length,
      });
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(80);
      await nextFrames();

      assertEqual(
        serialized(),
        `# ${heading}\n\n${version}\n\n**${body}**`,
        "Ctrl+B changed the final paragraph source",
      );
      assertEqual(
        contentBlocks(prose).length,
        3,
        `Ctrl+B appended a block: ${Array.from(prose.children)
          .map((child) => child.tagName)
          .join(",")}`,
      );
    },
  },
  {
    name: "Ctrl+B through a trailing empty paragraph keeps one separator",
    async run() {
      const heading = "Nota 软件使用须知";
      const version = "版本： Version 0.0（2026/11/12）";
      const body =
        "Nota 是完全的自由软件，采用 BSD 2 Clause 许可证发行。其原版本如下，相比之下，本文不具有法律效力，仅供参考：";
      const prose = await mount(`# ${heading}\n\n${version}\n\n${body}\n\n`);
      const bodyStart = heading.length + version.length + 5;
      editor!.restoreSelection({
        anchor: bodyStart,
        head: Number.MAX_SAFE_INTEGER,
      });
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(80);
      await nextFrames();

      assertEqual(
        serialized(),
        `# ${heading}\n\n${version}\n\n**${body}**`,
        "Ctrl+B turned the trailing empty paragraph into visible content",
      );
      assertEqual(
        contentBlocks(prose).length,
        3,
        `the trailing empty block survived Ctrl+B: ${Array.from(prose.children)
          .map((child) => child.tagName)
          .join(",")}`,
      );
    },
  },
  {
    name: "Ctrl+B does not expand an existing empty paragraph",
    async run() {
      const heading = "Nota 软件使用须知";
      const version = "版本： Version 0.0（2026/11/12）";
      const body =
        "Nota 是完全的自由软件，采用 BSD 2 Clause 许可证发行。其原版本如下，相比之下，本文不具有法律效力，仅供参考：";
      const prose = await mount(`# ${heading}\n\n${version}\n\n${body}`);
      const versionStart = heading.length + 3;
      editor!.restoreSelection({ anchor: versionStart, head: versionStart });
      press(prose, "Enter");
      await nextFrames();
      const empty = prose.querySelectorAll<HTMLElement>("p")[0];
      assert(empty && empty.textContent === "", "test setup did not create an empty paragraph");
      const emptyBefore = empty.getBoundingClientRect();
      const blocksBefore = prose.children.length;

      const bodyStart = versionStart + version.length + 5;
      editor!.restoreSelection({
        anchor: bodyStart,
        head: bodyStart + body.length,
      });
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(80);
      await nextFrames();

      const emptyAfter = empty.getBoundingClientRect();
      assertEqual(
        prose.children.length,
        blocksBefore,
        "Ctrl+B added a block around the existing empty paragraph",
      );
      assert(
        Math.abs(emptyAfter.height - emptyBefore.height) < 1,
        `Ctrl+B expanded the existing empty paragraph: ` +
          `before=${JSON.stringify(emptyBefore.toJSON())}, ` +
          `after=${JSON.stringify(emptyAfter.toJSON())}`,
      );
    },
  },
  {
    name: "Ctrl+B from a paragraph boundary does not create a blank paragraph",
    async run() {
      const heading = "Nota 软件使用须知";
      const version = "版本： Version 0.0（2026/11/12）";
      const body =
        "Nota 是完全的自由软件，采用 BSD 2 Clause 许可证发行。其原版本如下，相比之下，本文不具有法律效力，仅供参考：";
      const prose = await mount(`# ${heading}\n\n${version}\n\n${body}`);
      const bodyStart = heading.length + version.length + 5;
      editor!.restoreSelection({
        anchor: bodyStart - 1,
        head: bodyStart + body.length,
      });
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(80);
      await nextFrames();

      assertEqual(
        serialized(),
        `# ${heading}\n\n${version}\n\n**${body}**`,
        "a boundary-anchored selection changed the block separators",
      );
      assertEqual(
        contentBlocks(prose).length,
        3,
        "a boundary-anchored Ctrl+B inserted a blank paragraph",
      );
    },
  },
  {
    name: "Ctrl+B above an existing empty paragraph keeps the gap stable",
    async run() {
      const heading = "Nota 软件使用须知";
      const version = "版本： Version 0.0（2026/11/12）";
      const body =
        "Nota 是完全的自由软件，采用 BSD 2 Clause 许可证发行。其原版本如下，相比之下，本文不具有法律效力，仅供参考：";
      const prose = await mount(`# ${heading}\n\n${version}\n\n${body}`);
      const bodyStart = heading.length + version.length + 5;
      editor!.restoreSelection({
        anchor: bodyStart + body.length,
        head: bodyStart + body.length,
      });
      press(prose, "Enter");
      await nextFrames();

      const blocksBefore = prose.children.length;
      const bodyElement = prose.querySelectorAll<HTMLElement>("p")[1];
      const emptyElement = prose.querySelectorAll<HTMLElement>("p")[2];
      assert(bodyElement && bodyElement.textContent === body, "body paragraph is missing");
      assert(emptyElement && emptyElement.textContent === "", "Enter did not add an empty paragraph");
      const bodyBefore = bodyElement.getBoundingClientRect();
      const emptyBefore = emptyElement.getBoundingClientRect();

      editor!.restoreSelection({
        anchor: bodyStart,
        head: bodyStart + body.length,
      });
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(80);
      await nextFrames();

      const bodyAfter = bodyElement.getBoundingClientRect();
      const emptyAfter = emptyElement.getBoundingClientRect();
      assertEqual(
        prose.children.length,
        blocksBefore,
        "Ctrl+B inserted another paragraph above the existing empty one",
      );
      assert(
        Math.abs(emptyAfter.height - emptyBefore.height) < 1 &&
          Math.abs(
            (emptyAfter.top - bodyAfter.bottom) -
              (emptyBefore.top - bodyBefore.bottom),
          ) < 1,
        `Ctrl+B changed the existing paragraph gap: ` +
          `bodyBefore=${JSON.stringify(bodyBefore.toJSON())}, ` +
          `emptyBefore=${JSON.stringify(emptyBefore.toJSON())}, ` +
          `bodyAfter=${JSON.stringify(bodyAfter.toJSON())}, ` +
          `emptyAfter=${JSON.stringify(emptyAfter.toJSON())}`,
      );
    },
  },
  {
    name: "only one editor surface keeps a visible selection",
    async run() {
      const source = [
        "```js",
        "alpha",
        "beta",
        "```",
        "",
        "```ts",
        "gamma",
        "delta",
        "```",
        "",
        "body",
      ].join("\n");
      await mount(source);
      editor!.restoreSelection({ anchor: 2, head: 2 });
      await waitFor<HTMLElement>(".nota-code-cm .cm-content", 15000);
      let secondCodePosition = -1;
      editorView!.state.doc.forEach((node, offset) => {
        if (node.type.name === "code_block" && offset > 0 && secondCodePosition < 0) {
          secondCodePosition = offset + 2;
        }
      });
      assert(secondCodePosition > 0, "second code block position is unavailable");
      editor!.restoreSelection({
        anchor: secondCodePosition,
        head: secondCodePosition,
      });
      const deadline = performance.now() + 15000;
      while (document.querySelectorAll(".ProseMirror .cm-editor").length < 2) {
        assert(performance.now() < deadline, "second code editor did not load");
        await sleep(20);
      }
      const cmNodes = Array.from(document.querySelectorAll<HTMLElement>(".ProseMirror .cm-editor"));
      assert(cmNodes.length >= 2, `expected two code editors, got ${cmNodes.length}`);
      const cmViews = cmNodes
        .map((node) => CodeMirrorView.findFromDOM(node))
        .filter((view): view is CodeMirrorView => view !== null);
      assert(cmViews.length >= 2, "a code block CodeMirror view is unavailable");
      const visibleParts = (editorIndex: number) =>
        Array.from(
          cmNodes[editorIndex]!.querySelectorAll<HTMLElement>(
            ".cm-selectionLayer .cm-selectionBackground",
          ),
        ).filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        }).length;

      cmViews[0]!.focus();
      cmViews[0]!.dispatch({
        selection: { anchor: 0, head: cmViews[0]!.state.doc.length },
      });
      await nextFrames(4);
      assert(visibleParts(0) > 0, "first code block did not show its selection");

      cmViews[1]!.focus();
      cmViews[1]!.dispatch({
        selection: { anchor: 0, head: cmViews[1]!.state.doc.length },
      });
      await sleep(60);
      await nextFrames(4);
      assertEqual(
        visibleParts(0),
        0,
        "the first code block kept a selection box after focus moved to the second block",
      );
      assert(visibleParts(1) > 0, "the focused code editor lost its selection");
      const activeLine = cmNodes[1]!.querySelector<HTMLElement>(".cm-line.cm-activeLine");
      if (activeLine) {
        const background = getComputedStyle(activeLine).backgroundColor;
        assert(
          background === "rgba(0, 0, 0, 0)" || background === "transparent",
          `active-line tint still shows under the selection: ${background}`,
        );
      }

      editor!.focusAtStart();
      const bodyEnd = editorView!.state.doc.content.size - 1;
      editor!.restoreSelection({ anchor: bodyEnd - 4, head: bodyEnd });
      await sleep(60);
      await nextFrames(4);
      assert(
        document.querySelectorAll(".nota-text-selection").length > 0,
        "prose selection did not render after leaving the code block",
      );
      assertEqual(
        visibleParts(1),
        0,
        "the code block kept its selection box after returning to prose",
      );
      cmViews[1]!.focus();
      cmViews[1]!.dispatch({
        selection: { anchor: 0, head: 4 },
      });
      await sleep(60);
      await nextFrames(4);
      assertEqual(
        document.querySelectorAll(".nota-text-selection").length,
        0,
        "the prose selection box stayed visible while a code block was selected",
      );
      assert(visibleParts(1) > 0, "the focused code editor lost its selection");
    },
  },
  {
    name: "Ctrl+B hides ProseMirror trailing helpers before the next paragraph",
    async run() {
      const heading = "Nota 软件使用须知";
      const version = "版本： Version 0.0（2026/11/12）";
      const body =
        "Nota 是完全的自由软件，采用 BSD 2 Clause 许可证发行。其原版本如下，相比之下，本文不具有法律效力，仅供参考：";
      const prose = await mount(
        `# ${heading}\n\n${version}\n\n${body}\n\n下一段`,
      );
      const bodyStart = heading.length + version.length + 5;
      editor!.restoreSelection({
        anchor: bodyStart,
        head: bodyStart + body.length,
      });
      await nextFrames();
      await requestNativeKey("ctrl-b");
      await sleep(80);
      await nextFrames();

      const bodyParagraph = prose.querySelectorAll<HTMLElement>("p")[1];
      const nextParagraph = prose.querySelectorAll<HTMLElement>("p")[2];
      assert(bodyParagraph && nextParagraph, "the paragraph fixture is incomplete");
      const separator = bodyParagraph.querySelector<HTMLElement>(
        '.nota-syntax-marker[data-side="right"] ~ img.ProseMirror-separator',
      );
      const trailingBreak = bodyParagraph.querySelector<HTMLElement>(
        "br.ProseMirror-trailingBreak",
      );
      assert(separator && trailingBreak, "ProseMirror did not create its trailing helpers");
      assertEqual(
        getComputedStyle(separator).display,
        "none",
        `the separator can still occupy a line under WebKit: ` +
          `html=${bodyParagraph.innerHTML}`,
      );
      assertEqual(
        getComputedStyle(trailingBreak).display,
        "none",
        "the trailing break can still occupy a line under WebKit",
      );
      const bodyRect = bodyParagraph.getBoundingClientRect();
      const nextRect = nextParagraph.getBoundingClientRect();
      assert(
        nextRect.top - bodyRect.bottom < 20,
        `the next paragraph gained a blank layout line: ` +
          `body=${JSON.stringify(bodyRect.toJSON())}, ` +
          `next=${JSON.stringify(nextRect.toJSON())}`,
      );
    },
  },
  {
    name: "Ctrl+B and the Bold command create visible boundaries at a collapsed caret",
    async run() {
      await mount("ab");
      editor!.restoreSelection({ anchor: 2, head: 2 });
      await requestNativeKey("ctrl-b");
      await nextFrames();
      assertEqual(
        serialized(),
        "a****b",
        "Ctrl+B did not create a visible empty bold pair",
      );
      await typeText("x");
      await nextFrames();
      assertEqual(serialized(), "a**x**b", "bold did not wrap text typed inside the empty pair");
      assert(editor!.runCommand("bold"), "Bold command did not toggle the active run");
      await nextFrames();
      assertEqual(
        serialized(),
        "axb",
        `Bold command from inside bold did not unwrap the whole run ` +
          `(selection=${JSON.stringify(editor!.selectionRange())}, ` +
          `strong=${document.querySelectorAll(".ProseMirror strong").length})`,
      );

      await mount("ab");
      editor!.restoreSelection({ anchor: 2, head: 2 });
      assert(editor!.runCommand("bold"), "Bold command rejected a collapsed caret");
      await nextFrames();
      assertEqual(
        serialized(),
        "a****b",
        "toolbar Bold command did not create a visible empty pair without a selection",
      );
    },
  },
  {
    name: "editing list items keeps native circle and number geometry",
    async run() {
      for (const fixture of [
        { markdown: "- ABC\n- DEF" },
        { markdown: "1. ABC\n2. DEF" },
      ]) {
        const prose = await mount(fixture.markdown);
        const item = await waitFor<HTMLElement>("li");
        const markerBefore = getComputedStyle(item, "::before");
        const before = {
          listStyleType: getComputedStyle(item).listStyleType,
          content: markerBefore.content,
          height: markerBefore.height,
          top: markerBefore.top,
          width: markerBefore.width,
        };
        editor!.restoreSelection({ anchor: 3, head: 3 });
        await nextFrames();
        const markerAfter = getComputedStyle(item, "::before");
        const after = {
          listStyleType: getComputedStyle(item).listStyleType,
          content: markerAfter.content,
          height: markerAfter.height,
          top: markerAfter.top,
          width: markerAfter.width,
        };
        assert(
          !item.classList.contains("nota-srcmark"),
          "entering a list item still swaps in a pseudo source marker",
        );
        assertEqual(
          JSON.stringify(after),
          JSON.stringify(before),
          "the list marker style changed when editing began",
        );
        assert(
          Math.abs(item.getBoundingClientRect().left - prose.getBoundingClientRect().left) < 80,
          "entering the list item moved its content box",
        );
      }
    },
  },
  {
    name: "nested italic and bold keep all three delimiters on each side",
    async run() {
      const prose = await mount("***local***");
      editor!.restoreSelection({ anchor: 9, head: 9 });
      await nextFrames();
      assertEqual(
        serialized(),
        "***local***",
        "nested bold and italic source changed before navigation",
      );
      assertEqual(
        prose.querySelectorAll(
          '.nota-syntax-marker[data-side="left"].nota-syntax-active',
        ).length,
        3,
        "the opening bold/italic delimiter run lost a character",
      );
      assertEqual(
        prose.querySelectorAll(
          '.nota-syntax-marker[data-side="right"].nota-syntax-active',
        ).length,
        3,
        "the closing bold/italic delimiter run lost a character",
      );
    },
  },
  {
    name: "Home reaches the real paragraph start inside a mark",
    async run() {
      const prose = await mount("**1**");
      press(prose, "ArrowRight");
      press(prose, "ArrowRight");
      press(prose, "Home");
      editor!.insertAtCursorPlace("H");
      await nextFrames();
      assertEqual(serialized(), "H**1**", "Home did not reach the paragraph start");
    },
  },
  {
    name: "holding Left through a link source exits without bouncing back inside",
    async run() {
      const prose = await mount("[github](https://github.com)你好", {
        keyboardExperience: true,
      });
      editor!.restoreSelection({ anchor: 7, head: 7 });
      await nextFrames();
      for (let index = 0; index < 40; index++) {
        await requestNativeKey(`arrow-left-link-${index}`);
        await nextFrames();
      }
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 1, head: 1 }),
        "continuous Left did not settle at the paragraph start",
      );
      assertEqual(
        serialized(),
        "[github](https://github.com)你好",
        "continuous Left changed the link source",
      );
      assert(
        document.querySelector(".nota-keyboard-link-source") === null,
        "continuous Left left focus trapped in the link source input",
      );
      assert(prose.isConnected, "continuous Left destroyed the editor");
    },
  },
  {
    name: "link source arrows step one visible character at each boundary",
    async run() {
      await mount("nihao[github.com](github.com)", {
        keyboardExperience: true,
      });
      await nextFrames(4);
      editor!.restoreSelection({ anchor: 6, head: 6 });
      await nextFrames(3);
      assert(
        document.querySelector(".nota-link-source") !== null,
        "the link source was not visible at the link start",
      );
      assertEqual(editor!.selectionRange()?.anchor, 6, "link source start moved");

      await requestNativeKey("arrow-right-link-opening-bracket");
      assertEqual(
        editor!.selectionRange()?.anchor,
        8,
        "one Right did not cross into the link source after its opening bracket",
      );
      assert(
        document.querySelector(".nota-link-source") !== null,
        "moving into the link source collapsed it immediately",
      );

      await requestNativeKey("arrow-left-link-opening-bracket");
      assertEqual(
        editor!.selectionRange()?.anchor,
        6,
        "one Left did not return to the link source boundary",
      );
      assert(
        document.querySelector(".nota-link-source") !== null,
        "leaving the link source body collapsed the source at its boundary",
      );

      await requestNativeKey("arrow-left-before-link");
      assertEqual(
        editor!.selectionRange()?.anchor,
        5,
        "one Left did not leave the link source",
      );
      assertEqual(
        document.querySelector(".nota-link-source"),
        null,
        "the link source stayed visible after the caret moved before it",
      );
      assertEqual(
        serialized(),
        "nihao[github.com](github.com)",
        "arrow navigation changed the link source",
      );
    },
  },
  {
    name: "text typed before a visible link source stays outside the link",
    async run() {
      await mount("Before\n\n[github](https://github.com)", {
        keyboardExperience: true,
      });
      const rendered = await waitFor<HTMLAnchorElement>(
        '.ProseMirror a[href="https://github.com"]',
      );
      const rect = rendered.getBoundingClientRect();
      rendered.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: rect.left + 1,
          clientY: rect.top + rect.height / 2,
        }),
      );
      await waitFor<HTMLElement>(".nota-link-source");
      const clickedCaret = editor!.selectionRange()?.anchor ?? null;
      assert(clickedCaret !== null, "clicking the link did not place an inline caret");
      editor!.restoreSelection({
        anchor: Math.max(1, clickedCaret - 1),
        head: Math.max(1, clickedCaret - 1),
      });
      await nextFrames(2);
      await typeText("你好");
      await nextFrames(4);
      assertEqual(
        serialized(),
        "Before\n\n你好[github](https://github.com)",
        "text before the visible link source changed the link",
      );
      assertEqual(
        document.querySelector(".nota-link-source")?.textContent ?? null,
        "[github](https://github.com)",
        "the prefix remained inside the link source shell",
      );
    },
  },
  {
    name: "text typed after a visible link source stays outside the link",
    async run() {
      await mount("Before\n\n[github](https://github.com)", {
        keyboardExperience: true,
      });
      const rendered = await waitFor<HTMLAnchorElement>(
        '.ProseMirror a[href="https://github.com"]',
      );
      const rect = rendered.getBoundingClientRect();
      rendered.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: rect.left + 1,
          clientY: rect.top + rect.height / 2,
        }),
      );
      const visibleSource = await waitFor<HTMLElement>(".nota-link-source");
      const clickedCaret = editor!.selectionRange()?.anchor ?? null;
      assert(clickedCaret !== null, "clicking the link did not place an inline caret");
      const view = editorView;
      assert(view, "editor view is unavailable");
      let sourcePosition = -1;
      view.state.doc.descendants((node, position) => {
        if (sourcePosition >= 0) return false;
        if (node.type.name === "notaLinkSource") {
          sourcePosition = position;
          return false;
        }
        return true;
      });
      const sourceNode = sourcePosition >= 0 ? view.state.doc.nodeAt(sourcePosition) : null;
      assert(
        sourceNode,
        `the visible link source is not represented in the document: ` +
          `doc=${JSON.stringify(view.state.doc.toJSON())}, ` +
          `source=${visibleSource.outerHTML}`,
      );
      const sourceEnd = sourcePosition + sourceNode.nodeSize;
      editor!.restoreSelection({ anchor: sourceEnd, head: sourceEnd });
      await nextFrames(2);
      const restoredSelection = editor!.selectionRange();
      await typeText("你好");
      await nextFrames(4);
      assertEqual(
        serialized(),
        "Before\n\n[github](https://github.com)你好",
        `text after the visible link source changed the link source: ` +
          `clicked=${clickedCaret}, sourceEnd=${sourceEnd}, ` +
          `restored=${JSON.stringify(restoredSelection)}, ` +
          `docSize=${editorView?.state.doc.content.size}, ` +
          `doc=${JSON.stringify(editorView?.state.doc.toJSON())}, ` +
          `source=${visibleSource.outerHTML}`,
      );
      const source = document.querySelector<HTMLElement>(".nota-link-source");
      if (source) {
        assertEqual(
          source.textContent,
          "[github](https://github.com)",
          `following text was inserted into the visible link source: ${JSON.stringify({
            markdown: serialized(),
            selection: editor!.selectionRange(),
            source: source.outerHTML,
            prose: document.querySelector(".ProseMirror")?.innerHTML,
          })}`,
        );
        const outside = document.createElement("div");
        document.body.append(outside);
        outside.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
        await nextFrames(3);
        outside.remove();
      }
      const link = document.querySelector<HTMLAnchorElement>(
        '.ProseMirror a[href="https://github.com"]',
      );
      assert(link, "the link did not return to its rendered form");
      assertEqual(link.textContent, "github", "following text inherited the link mark");
      assert(
        document.querySelector(".nota-link-source") === null,
        "the stale source shell remained after following text was inserted",
      );
    },
  },
  {
    name: "first Left at a link tail stops after the closing parenthesis",
    async run() {
      await mount("[github](https://github.com)你", {
        keyboardExperience: true,
      });
      await waitFor<HTMLElement>(".nota-link-source");
      editor!.restoreSelection({ anchor: Number.MAX_SAFE_INTEGER, head: Number.MAX_SAFE_INTEGER });
      await nextFrames();
      assertEqual(
        document.querySelector(".nota-link-source"),
        null,
        "moving outside the link did not restore its rendered form",
      );
      await requestNativeKey("arrow-left-to-link-tail");
      await nextFrames();
      const source = await waitFor<HTMLElement>(".nota-link-source");
      assertEqual(
        source.textContent,
        "[github](https://github.com)",
        "first Left did not reveal the full link source",
      );
      const range = document.createRange();
      range.selectNodeContents(source);
      const closing = Array.from(range.getClientRects()).at(-1);
      const caret = document
        .querySelector<HTMLElement>(".nota-blink-caret-on")
        ?.getBoundingClientRect();
      assert(
        closing && caret && caret.left >= closing.right - 1,
        `first Left placed the caret before the closing parenthesis: ` +
          `caret=${caret?.left ?? "missing"}, closing=${closing?.right ?? "missing"}`,
      );
      assertEqual(
        serialized(),
        "[github](https://github.com)你",
        "revealing the link tail changed the Markdown source",
      );
    },
  },
  {
    name: "Right at a revealed link tail advances over the following character",
    async run() {
      await mount("[github.com](github.com)\u3002", {
        keyboardExperience: true,
      });
      await nextFrames(3);
      editor!.restoreSelection({
        anchor: Number.MAX_SAFE_INTEGER,
        head: Number.MAX_SAFE_INTEGER,
      });
      await nextFrames(3);
      const view = editorView;
      assert(view, "editor view is unavailable");
      let linkFrom = -1;
      let linkTo = -1;
      let href = "";
      view.state.doc.descendants((node, position) => {
        if (linkFrom >= 0) return false;
        const link = node.marks.find((mark) => mark.type.name === "link");
        if (!link) return true;
        linkFrom = position;
        linkTo = position + node.nodeSize;
        href = String(link.attrs.href ?? "");
        return false;
      });
      assert(linkFrom >= 0, "the rendered link was not found");
      const sourceType = view.state.schema.nodes.notaLinkSource;
      assert(sourceType, "the link source node type is unavailable");
      const source = "[github.com](github.com)";
      const sourceNode = sourceType.create(
        { href, title: "", label: "github.com", color: "" },
        view.state.schema.text(source),
      );
      const replace = view.state.tr.replaceWith(
        linkFrom,
        linkTo,
        sourceNode,
      );
      const tail = linkFrom + sourceNode.nodeSize - 1;
      replace.setSelection(TextSelection.create(replace.doc, tail));
      view.dispatch(replace);
      await nextFrames(2);
      assert(
        document.querySelector(".nota-link-source") !== null,
        "the link source did not open at its tail",
      );

      await requestNativeKey("arrow-right-link-tail-full-stop");
      await nextFrames(2);
      assertEqual(
        document.querySelector(".nota-link-source"),
        null,
        "the link source stayed visible",
      );
      assertEqual(
        editor!.selectionRange()?.anchor,
        1 + (view.state.doc.firstChild?.content.size ?? 0),
        "Right did not move past the following full stop",
      );
      assertEqual(
        serialized(),
        "[github.com](github.com)\u3002",
        "Right at the link tail changed the Markdown source",
      );
    },
  },
  {
    name: "link source is edited in place before the destination closes",
    async run() {
      await mount("[github](https://github.com)你好", {
        keyboardExperience: true,
      });
      editor!.restoreSelection({ anchor: 4, head: 4 });
      await nextFrames();
      const source = await waitFor<HTMLElement>(".nota-link-source");
      assertEqual(
        source.textContent,
        "[github](https://github.com)",
        "the linked run was not replaced by editable Markdown source",
      );
      await nextFrames();
      assert(
        document.querySelector(".nota-blink-caret-on") !== null,
        "link source editing hid the body caret",
      );
      editor!.restoreSelection({
        anchor: 2 + (source.textContent?.length ?? 0) - 1,
        head: 2 + (source.textContent?.length ?? 0) - 1,
      });
      await nextFrames();
      await typeText("x");
      await nextFrames();
      assertEqual(
        source.textContent,
        "[github](https://github.comx)",
        "typing before the closing parenthesis did not edit the destination",
      );
      editor!.restoreSelection({ anchor: 1, head: 1 });
      await nextFrames();
      assertEqual(
        serialized(),
        "[github](https://github.comx)你好",
        "leaving the source did not parse the edited destination back into a link",
      );
    },
  },
  {
    name: "Ctrl+A in a link source selects the whole document before delete",
    async run() {
      await mount("[github](https://github.com)你好", {
        keyboardExperience: true,
      });
      editor!.restoreSelection({ anchor: 4, head: 4 });
      await nextFrames();
      await waitFor(".nota-link-source");
      await requestNativeKey("ctrl-a");
      await nextFrames();
      await requestNativeKey("delete");
      await nextFrames();
      assertEqual(
        serialized(),
        "",
        "Ctrl+A inside link source selected only the link and left trailing text",
      );
    },
  },
  {
    name: "Enter recognizes a bare URL before creating the next paragraph",
    async run() {
      const prose = await mount("");
      await typeText("https://example.com");
      press(prose, "Enter");
      await nextFrames();
      const link = await waitFor<HTMLAnchorElement>('a[href="https://example.com"]');
      assertEqual(link.textContent, "https://example.com", "URL text changed during auto-linking");
      await typeText("next");
      await nextFrames();
      assertEqual(link.textContent, "https://example.com", "following text joined the link");
      assert(
        serialized().includes("next"),
        `following text was not inserted into the next paragraph: ${serialized()}`,
      );
    },
  },
  {
    name: "Typora regression: typing a bare-domain GFM link preserves its destination",
    async run() {
      await mount("", { autoLinks: false });
      await typeText("[GFM](github.com)");
      await sleep(1500);
      assertEqual(
        document.querySelector('.ProseMirror a[href="github.com"]'),
        null,
        "a complete link entered display mode while its caret was still present",
      );
      await waitFor<HTMLElement>(".nota-explicit-link-draft-label");
      assertEqual(
        serialized(),
        "[GFM](github.com)",
        "bare-domain destination was rewritten",
      );
      await clickOutsideEditor();
      const link = await waitFor<HTMLAnchorElement>('a[href="github.com"]');
      assertEqual(link.textContent, "GFM", "link label changed");
      editor!.focus();
      editor!.restoreSelection({
        anchor: Number.MAX_SAFE_INTEGER,
        head: Number.MAX_SAFE_INTEGER,
      });
      await typeText("f");
      await nextFrames();
      assertEqual(
        serialized(),
        "[GFM](github.com)f",
        "text typed after the source was not preserved",
      );

      await mount("", { autoLinks: false });
      await typeText("[github](.com)");
      await sleep(1500);
      assertEqual(
        document.querySelector('.ProseMirror a[href=".com"]'),
        null,
        "the `.com` draft entered display mode without leaving",
      );
      await clickOutsideEditor();
      const dotCom = await waitFor<HTMLAnchorElement>('a[href=".com"]');
      assertEqual(dotCom.textContent, "github", "the `.com` label changed");
      assertEqual(
        serialized(),
        "[github](.com)",
        "the valid `.com` destination was rewritten",
      );
    },
  },
  {
    name: "Typora regression: empty explicit link renders its label and survives leaving the source",
    async run() {
      await mount("", {
        autoLinks: false,
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("[github]");
      assertEqual(serialized(), "[github]", "plain brackets became a link too early");
      assertEqual(
        document.querySelector(".nota-explicit-link-draft-label"),
        null,
        "plain brackets received link styling",
      );

      await typeText("(");
      await sleep(4000);
      assertEqual(
        serialized(),
        "[github]()",
        "the auto-paired empty destination changed its Markdown source",
      );
      const label = await waitFor<HTMLElement>(".nota-explicit-link-draft-label");
      assertEqual(label.textContent, "github", "draft link styled the wrong text");
      const labelStyle = getComputedStyle(label);
      assert(
        labelStyle.textDecorationLine.includes("underline"),
        "empty destination label is not underlined",
      );
      const anchorProbe = document.createElement("a");
      anchorProbe.href = "https://example.com";
      anchorProbe.textContent = "link";
      anchorProbe.style.position = "absolute";
      document.querySelector<HTMLElement>(".ProseMirror")!.append(anchorProbe);
      assertEqual(
        labelStyle.color,
        getComputedStyle(anchorProbe).color,
        "empty destination label does not use the link color",
      );
      anchorProbe.remove();

      await clickOutsideEditor();
      const link = await waitFor<HTMLAnchorElement>(
        '.ProseMirror a[href=""]',
      );
      assertEqual(link.textContent, "github", "empty link label changed");
      assertEqual(
        serialized(),
        "[github]()",
        "leaving the empty link source lost its destination syntax",
      );
      assertEqual(
        document.querySelector(".nota-explicit-link-draft-label"),
        null,
        "draft decoration remained after the link was committed",
      );
    },
  },
  {
    name: "clicking a rendered link reveals source at the pointer",
    async run() {
      await mount("[github](https://github.com) 你好", {
        keyboardExperience: true,
      });
      editor!.restoreSelection({
        anchor: Number.MAX_SAFE_INTEGER,
        head: Number.MAX_SAFE_INTEGER,
      });
      await nextFrames(2);
      const link = await waitFor<HTMLAnchorElement>(
        '.ProseMirror a[href="https://github.com"]',
      );
      const rect = link.getBoundingClientRect();
      link.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }),
      );
      await nextFrames(3);
      const source = await waitFor<HTMLElement>(".nota-link-source");
      assertEqual(
        source.textContent,
        "[github](https://github.com)",
        "clicking the rendered link did not reveal editable Markdown source",
      );
      assertEqual(
        Array.from(
          source.querySelectorAll(".nota-link-source-label:not(.nota-link-source-syntax)"),
        )
          .map((part) => part.textContent ?? "")
          .join(""),
        "github",
        "link label lost its independent inline style",
      );
      assertEqual(
        Array.from(source.querySelectorAll(".nota-link-source-href"))
          .map((part) => part.textContent ?? "")
          .join(""),
        "https://github.com",
        "link destination lost its independent inline style",
      );
      const labelStyle = getComputedStyle(
        source.querySelector<HTMLElement>(".nota-link-source-label")!,
      );
      const hrefStyle = getComputedStyle(
        source.querySelector<HTMLElement>(".nota-link-source-href")!,
      );
      const syntaxStyle = getComputedStyle(
        source.querySelector<HTMLElement>(".nota-link-source-syntax")!,
      );
      assert(
        labelStyle.textDecorationLine.includes("underline") &&
          hrefStyle.textDecorationLine.includes("underline"),
        "link label and destination are not both underlined",
      );
      assert(
        !syntaxStyle.textDecorationLine.includes("underline"),
        "link punctuation inherited the destination underline",
      );
      const selection = editor!.selectionRange();
      assert(
        selection !== null &&
          selection.anchor > 1 &&
          selection.anchor < source.textContent.length + 2,
        `clicking the rendered link lost the inline caret: ${JSON.stringify({
          selection,
          source: source.outerHTML,
        })}`,
      );
    },
  },
  {
    name: "auto-paired explicit link commits without retyping the closing parenthesis",
    async run() {
      await mount("", {
        autoLinks: false,
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("[github](github.com");
      await sleep(1500);
      assertEqual(
        document.querySelector(".ProseMirror a"),
        null,
        "the auto-paired link displayed before the caret left",
      );
      await clickOutsideEditor();
      const link = await waitFor<HTMLAnchorElement>(
        '.ProseMirror a[href="github.com"]',
        2000,
      );
      assertEqual(link.textContent, "github", "the auto-closed link label changed");
      assertEqual(
        serialized(),
        "[github](github.com)",
        "the auto-closed destination changed",
      );
      editor!.focus();
      editor!.restoreSelection({
        anchor: Number.MAX_SAFE_INTEGER,
        head: Number.MAX_SAFE_INTEGER,
      });
      await typeText("after");
      assertEqual(
        serialized(),
        "[github](github.com)after",
        "text after the auto-closed link entered the link",
      );
    },
  },
  {
    name: "auto-paired explicit links release the caret for text, space and Enter",
    async run() {
      const prose = await mount("", {
        autoLinks: true,
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("[GFM](https://example.com)");
      assertEqual(
        serialized(),
        "[GFM](https://example.com)",
        "the link source changed before the caret left",
      );
      await typeText("after");
      await nextFrames();
      const link = document.querySelector<HTMLAnchorElement>(
        'a[href="https://example.com"]',
      );
      assert(
        link,
        `the auto-paired link did not render: markdown=${JSON.stringify(serialized())} ` +
          `selection=${JSON.stringify(editor!.selectionRange())} ` +
          `source=${JSON.stringify(document.querySelector(".nota-link-source")?.textContent ?? null)}`,
      );
      assertEqual(link.textContent, "GFM", "the auto-paired link did not render");
      assertEqual(
        serialized(),
        "[GFM](https://example.com)after",
        "the auto-paired link source was not canonicalized",
      );

      assertEqual(
        serialized(),
        "[GFM](https://example.com)after",
        "text typed after the auto-paired link did not leave source mode",
      );

      await requestNativeKey("space-after-auto-paired-link");
      await typeText("next");
      await requestNativeKey("enter-after-auto-paired-link");
      await typeText("paragraph");
      await nextFrames();
      assertEqual(
        serialized(),
        "[GFM](https://example.com)after next\n\nparagraph",
        "Space or Enter remained trapped in the completed link",
      );
      assert(
        prose.querySelector('a[href="https://example.com"]') !== null,
        "the completed link never returned to display mode",
      );
    },
  },
  {
    name: "Enter after a completed link source creates the next paragraph in display mode",
    async run() {
      await mount("", {
        autoLinks: true,
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("[GFM](https://example.com)");
      await nextFrames();
      assertEqual(
        serialized(),
        "[GFM](https://example.com)",
        "completed link source changed before Enter",
      );
      await requestNativeKey("enter-after-completed-link");
      await nextFrames(3);
      assertEqual(
        document.querySelector(".nota-link-source"),
        null,
        "Enter left the completed link in source mode",
      );
      assert(
        document.querySelector('a[href="https://example.com"]') !== null,
        "Enter did not return the completed link to display mode",
      );
      await typeText("paragraph");
      await nextFrames();
      assertEqual(
        serialized(),
        "[GFM](https://example.com)\n\nparagraph",
        "Enter after the link did not create a new paragraph",
      );
    },
  },
  {
    name: "Chinese text after an explicit link returns its source to display mode",
    async run() {
      const prose = await mount("", {
        autoLinks: false,
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("[链接示例](https://example.com)");
      await nextFrames(3);
      await composeText("你好");
      await nextFrames(4);
      assert(
        prose.querySelector('a[href="https://example.com"]') !== null,
        `the link stayed in source mode after Chinese text: markdown=${JSON.stringify(serialized())} ` +
          `source=${JSON.stringify(document.querySelector(".nota-link-source")?.textContent ?? null)}`,
      );
      assertEqual(
        serialized(),
        "[链接示例](https://example.com)你好",
        "Chinese text after the link changed its Markdown source",
      );
    },
  },
  {
    name: "IME text at the right edge of a visible link source does not loop",
    async run() {
      await mount("[github](https://github.com)", {
        keyboardExperience: true,
      });
      const source = await waitFor<HTMLElement>(".nota-link-source");
      const sourceEnd = (source.textContent?.length ?? 0) + 3;
      editor!.restoreSelection({ anchor: sourceEnd, head: sourceEnd });
      await composeText("你好");
      await nextFrames(4);
      assert(
        document.querySelector('.ProseMirror a[href="https://github.com"]') !== null,
        `the link source did not settle after IME input: markdown=${JSON.stringify(serialized())} ` +
          `source=${JSON.stringify(document.querySelector(".nota-link-source")?.textContent ?? null)}`,
      );
      assertEqual(
        serialized(),
        "[github](https://github.com)你好",
        "IME text at the visible source edge changed the document",
      );
    },
  },
  {
    name: "Typora regression: bare-domain explicit link keeps preceding text untouched",
    async run() {
      await mount("", { autoLinks: false, autoPair: true });
      await typeText("int main[gfm](github.com)");
      await clickOutsideEditor();
      const links = [...document.querySelectorAll<HTMLAnchorElement>(".ProseMirror a")];
      assertEqual(
        links.length,
        1,
        `the valid GFM link was not recognized: ${JSON.stringify(serialized())}`,
      );
      assertEqual(links[0]?.textContent, "gfm", "link label absorbed surrounding text");
      assertEqual(links[0]?.getAttribute("href"), "github.com", "destination changed");
      assertEqual(
        serialized(),
        "int main[gfm](github.com)",
        "the preceding text or bare-domain source changed",
      );
    },
  },
  {
    name: "typing a Mermaid fence waits for Enter before creating the diagram",
    async run() {
      await mount("");
      await nextFrames(3);
      const fenceText = "```mermaid";
      for (let index = 0; index < fenceText.length; index += 1) {
        if (!document.execCommand("insertText", false, fenceText[index]!)) {
          throw new Error(`Browser refused to insert ${JSON.stringify(fenceText[index])}`);
        }
        await sleep(12);
        assertEqual(
          serialized(),
          fenceText.slice(0, index + 1),
          `typing ${JSON.stringify(fenceText[index])} at index ${index} reordered the fence: ` +
            `selection=${JSON.stringify(editor!.selectionRange())}`,
        );
      }
      await nextFrames(4);
      assertEqual(
        serialized(),
        "```mermaid",
        "typing the Mermaid language converted the fence before Enter",
      );
      assertEqual(
        document.querySelector(".nota-diagram"),
        null,
        "a diagram node appeared before Enter",
      );

      await requestNativeKey("enter-mermaid-fence");
      await waitFor<HTMLElement>(".nota-diagram-editing", 15_000);
      await nextFrames(4);
      assert(
        document.querySelector(".nota-diagram") !== null,
        "Enter did not create the Mermaid diagram",
      );
      const source = await waitFor<HTMLElement>(
        ".nota-diagram-cm .cm-content",
        15_000,
      );
      assert(
        source === document.activeElement || source.contains(document.activeElement),
        "the new Mermaid diagram did not focus its source editor",
      );
    },
  },
  {
    name: "Left from the paragraph after Mermaid enters its source editor",
    async run() {
      await mount(
        [
          "```mermaid",
          "flowchart TD",
          "  A[Start] --> B[End]",
          "```",
          "",
          "after",
        ].join("\n"),
      );
      await nextFrames(8);
      const view = editorView;
      assert(view, "editor view is unavailable");
      let afterPosition = -1;
      view.state.doc.descendants((node, position) => {
        if (node.type.name === "paragraph" && node.textContent === "after") {
          afterPosition = position;
          return false;
        }
        return true;
      });
      assert(afterPosition >= 0, "the paragraph after Mermaid was not found");
      editor!.restoreSelection({
        anchor: afterPosition + 1,
        head: afterPosition + 1,
      });
      await nextFrames(3);

      await requestNativeKey("arrow-left-into-mermaid");
      const frame = await waitFor<HTMLElement>(".nota-diagram-editing", 15_000);
      const source = await waitFor<HTMLElement>(
        ".nota-diagram-cm .cm-content",
        15_000,
      );
      await nextFrames(4);
      assert(
        frame.contains(source) && frame.contains(document.activeElement),
        `Left did not focus the Mermaid source: active=${
          document.activeElement?.tagName ?? "none"
        }`,
      );
      assert(
        !(view.state.selection instanceof NodeSelection),
        "Left selected the diagram instead of entering source mode",
      );
      const codeView = CodeMirrorView.findFromDOM(source);
      assert(codeView, "could not find the Mermaid CodeMirror view");
      assertEqual(
        source.getAttribute("contenteditable"),
        "true",
        "the focused Mermaid source was not an editable host",
      );
      codeView.dispatch({ selection: { anchor: 1 } });
      await nextFrames();
      await requestNativeKey("arrow-right-inside-mermaid-source");
      assertEqual(
        codeView.state.selection.main.head,
        2,
        "ArrowRight was intercepted instead of moving inside the Mermaid source",
      );
      await requestNativeKey("arrow-left-inside-mermaid-source");
      assertEqual(
        codeView.state.selection.main.head,
        1,
        "ArrowLeft was intercepted instead of moving inside the Mermaid source",
      );
      await requestNativeKey("arrow-down-inside-mermaid-source");
      const afterDown = codeView.state.selection.main.head;
      assert(
        afterDown > 1,
        `ArrowDown did not move inside the Mermaid source: cursor=${afterDown}`,
      );
      await requestNativeKey("arrow-up-inside-mermaid-source");
      assertEqual(
        codeView.state.selection.main.head,
        1,
        "ArrowUp did not return to the Mermaid source line",
      );
    },
  },
  {
    name: "entering a rendered diagram from its lower edge keeps link source visible",
    async run() {
      await mount(
        [
          "[github](github.com)",
          "",
          "```mermaid",
          "flowchart TD",
          "  A[Start] --> B[End]",
          "```",
        ].join("\n"),
        { keyboardExperience: true },
      );
      editor!.restoreSelection({ anchor: 4, head: 4 });
      await nextFrames(3);
      const source = await waitFor<HTMLElement>(".nota-link-source");
      assertEqual(
        source.textContent,
        "[github](github.com)",
        "link source did not open",
      );
      const diagram = await waitFor<HTMLElement>(".nota-diagram-preview");
      const diagramFrame = diagram.closest<HTMLElement>(".nota-diagram");
      assert(diagramFrame, "the rendered diagram has no diagram frame");
      const rect = diagramFrame.getBoundingClientRect();
      const bottomTarget =
        document.elementFromPoint(rect.left + 8, rect.bottom - 1) ?? diagramFrame;
      bottomTarget.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: rect.left + 8,
          clientY: rect.top + 8,
        }),
      );
      await nextFrames(2);
      assert(
        diagramFrame.classList.contains("nota-diagram-editing"),
        "left-clicking the lower edge of the rendered diagram did not enter source mode",
      );
      assert(
        !diagram.querySelector(".nota-code-bootstrap-error"),
        "the diagram source editor failed to load",
      );
      const diagramText = await waitFor<HTMLElement>(
        ".nota-diagram .cm-content",
        15_000,
      );
      diagramText.focus();
      await nextFrames(4);
      const diagramRoot = diagram.closest<HTMLElement>(".nota-diagram");
      const active = document.activeElement as HTMLElement | null;
      assert(
        diagramRoot?.classList.contains("nota-diagram-editing"),
        `focusing the Mermaid source collapsed its editing state; active=${active?.className ?? active?.tagName ?? "none"} in-diagram=${active ? diagramRoot?.contains(active) : false}`,
      );
      assert(
        document.querySelector(".nota-link-source") !== null,
        "entering a Mermaid source editor collapsed the link source",
      );
      const diagramCode = CodeMirrorView.findFromDOM(diagramText);
      assert(diagramCode, "could not find the clicked Mermaid CodeMirror view");
      assertEqual(
        diagramText.getAttribute("contenteditable"),
        "true",
        "the clicked Mermaid source was not an editable host",
      );
      diagramCode.dispatch({ selection: { anchor: 1 } });
      await nextFrames();
      await requestNativeKey("arrow-right-after-clicking-mermaid");
      assertEqual(
        diagramCode.state.selection.main.head,
        2,
        "arrow keys were intercepted after clicking into Mermaid",
      );
    },
  },
  {
    name: "pasting a URL inside an explicit link destination completes it without nesting a link",
    async run() {
      await mount("", {
        autoLinks: true,
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("[github](");
      assertEqual(serialized(), "[github]()", "auto-paired link destination");
      await pasteText("https://github.com");
      await nextFrames(3);
      assertEqual(
        serialized(),
        "[github](https://github.com)",
        "pasted destination was rewritten",
      );
      assertEqual(
        document.querySelectorAll(".ProseMirror a").length,
        0,
        "pasted destination nested an auto-link inside the explicit link draft",
      );
      await clickOutsideEditor();
      const link = await waitFor<HTMLAnchorElement>(
        '.ProseMirror a[href="https://github.com"]',
        2000,
      );
      assertEqual(link.textContent, "github", "completed pasted link label");
      assertEqual(
        document.querySelector(".nota-link-source"),
        null,
        "completed pasted link remained in source mode",
      );
      editor!.focus();
      editor!.restoreSelection({
        anchor: Number.MAX_SAFE_INTEGER,
        head: Number.MAX_SAFE_INTEGER,
      });
      await typeText("after");
      await nextFrames();
      assertEqual(
        serialized(),
        "[github](https://github.com)after",
        "text after the pasted link was absorbed",
      );
    },
  },
  {
    name: "a URL-labelled explicit link renders beside Chinese text",
    async run() {
      await mount("", { autoLinks: false, autoPair: true });
      await typeText("CDE是上个世纪[https://zh.wikipedia.org/wiki/CDE](https://zh.wikipedia.org/wiki/CDE)留下");
      await nextFrames();
      const link = await waitFor<HTMLAnchorElement>(
        'a[href="https://zh.wikipedia.org/wiki/CDE"]',
      );
      assertEqual(
        link.textContent,
        "https://zh.wikipedia.org/wiki/CDE",
        "URL-labelled explicit link text changed",
      );
      assertEqual(
        serialized(),
        "CDE是上个世纪<https://zh.wikipedia.org/wiki/CDE>留下",
        "URL-labelled explicit link source changed or was not serialized as a canonical link",
      );
    },
  },
  {
    name: "Enter recognizes an email as a mailto link",
    async run() {
      const prose = await mount("");
      await typeText("hi@nota.app");
      press(prose, "Enter");
      await nextFrames();
      const link = await waitFor<HTMLAnchorElement>('a[href="mailto:hi@nota.app"]');
      assertEqual(link.textContent, "hi@nota.app", "email display text changed");
    },
  },
  {
    name: "Space and paste use the same automatic-link rules",
    async run() {
      await mount("", { autoPair: true, keyboardExperience: true });
      await typeText("www.example.com");
      await requestNativeKey("space-auto-link");
      const spaced = await waitFor<HTMLAnchorElement>(".ProseMirror a");
      assertEqual(spaced.getAttribute("href"), "https://www.example.com", "www link href");
      await mount("");
      await pasteText("hi@nota.app");
      const pasted = await waitFor<HTMLAnchorElement>('a[href="mailto:hi@nota.app"]');
      assertEqual(pasted.textContent, "hi@nota.app", "pasted email display text changed");
      await mount("");
      const mixed = "See https://mixed.example.com, mail mixed@example.com";
      await pasteText(mixed);
      await nextFrames();
      assertEqual(
        serialized(),
        "See <https://mixed.example.com>, mail <mixed@example.com>",
        "mixed plain-text paste was not serialized as links",
      );
      assert(
        document.querySelector('a[href="https://mixed.example.com"]') !== null,
        "URL inside pasted prose was not linked",
      );
      assert(
        document.querySelector('a[href="mailto:mixed@example.com"]') !== null,
        "email inside pasted prose was not linked",
      );
    },
  },
  {
    name: "customized paste paths are undoable in one step",
    async run() {
      const cases = [
        "See https://a.example and https://b.example",
        "# Pasted heading\n\n- pasted item",
        "name\tvalue\none\t1\ntwo\t2",
        "export const first = 1;\nexport const second = 2;",
      ];
      for (const source of cases) {
        const prose = await mount("before");
        editor!.restoreSelection({ anchor: 7, head: 7 });
        const before = serialized();
        await pasteText(source);
        const after = serialized();
        assert(after !== before, `paste special case did not change the document: ${source}`);
        press(prose, "z", { ctrlKey: true, code: "KeyZ" });
        await nextFrames(2);
        assertEqual(serialized(), before, `one Ctrl+Z did not undo paste: ${source}`);
      }
    },
  },
  {
    name: "Enter keeps Chinese trailing punctuation outside an auto-link",
    async run() {
      const prose = await mount("");
      await typeText("https://example.com，");
      press(prose, "Enter");
      await nextFrames();
      const link = await waitFor<HTMLAnchorElement>('a[href="https://example.com"]');
      assertEqual(link.textContent, "https://example.com", "Chinese comma joined the link");
      assert(
        serialized().includes("<https://example.com>，"),
        `Chinese comma was lost from Markdown: ${serialized()}`,
      );
    },
  },
  {
    name: "disabling automatic links leaves URL and email text unchanged",
    async run() {
      const prose = await mount("", { autoLinks: false });
      await typeText("https://example.com hi@nota.app");
      await pasteText("https://paste.example.com");
      press(prose, "Enter");
      await nextFrames();
      assertEqual(document.querySelectorAll(".ProseMirror a").length, 0, "links were created while disabled");
    },
  },
  {
    name: "Tab uses the configured indentation width",
    async run() {
      await mount("", { defaultIndent: 4 });
      await typeText("x");
      await requestNativeKey("tab-indent");
      assertEqual(
        readableWhitespace(serialized()),
        "x    ",
        "Tab did not insert four configured spaces",
      );
    },
  },
  {
    name: "Tab on an empty paragraph keeps the line and inserts indentation",
    async run() {
      const prose = await mount("", { defaultIndent: 2, autoPair: false });
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 1, head: 1 }),
        "empty document caret is not inside the first paragraph",
      );
      press(prose, "Tab");
      assertEqual(readableWhitespace(serialized()), "  ", "empty Tab transaction was followed by another edit");
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 3, head: 3 }),
        "Tab placed the caret before its indentation",
      );
      await nextFrames();
      assertEqual(
        JSON.stringify(editor!.selectionRange()),
        JSON.stringify({ anchor: 3, head: 3 }),
        "a deferred editor transaction moved the caret back before typing",
      );
      const caretSelection = window.getSelection();
      assertEqual(
        caretSelection?.anchorOffset,
        2,
        `DOM caret stayed before Tab indentation: node=${caretSelection?.anchorNode?.nodeName} ` +
          `parent=${(caretSelection?.anchorNode?.parentNode as HTMLElement | null)?.innerHTML}`,
      );
      await requestNativeKey("text-x");
      assertEqual(
        readableWhitespace(prose.textContent ?? ""),
        "  x",
        "Tab on an empty line removed or replaced the paragraph",
      );
    },
  },
  {
    name: "Vim insert mode accepts text in an empty document",
    async run() {
      const prose = await mount("", { vim: true });
      press(prose, "i");
      await waitFor('.ProseMirror[data-vim-mode="insert"]');
      await typeText("x");
      assertEqual(serialized(), "x", "Vim insert mode rejected the first character");
    },
  },
  {
    name: "Vim native keyboard input enters insert mode and accepts text",
    async run() {
      await mount("", { vim: true });
      await requestNativeKey("text-i");
      await waitFor('.ProseMirror[data-vim-mode="insert"]');
      await requestNativeKey("text-x");
      assertEqual(serialized(), "x", "native Vim insert mode rejected physical keyboard input");
    },
  },
  {
    name: "bracket pairing inserts, skips and wraps using one setting",
    async run() {
      await mount("", { autoPair: true });
      await typeText("(");
      assertEqual(serialized(), "()", "opening parenthesis did not insert its pair");
      await typeText("x)");
      assertEqual(serialized(), "(x)", "typed closing parenthesis duplicated the pair");

      await mount("word", { autoPair: true });
      editor!.runCommand("selectLine");
      await nextFrames();
      await typeText("(");
      assertEqual(serialized(), "(word)", "bracket did not wrap the selected text");

      await mount("", { autoPair: true });
      await typeText("【");
      await typeText("中");
      assertEqual(serialized(), "【中】", "full-width bracket pairing failed");
    },
  },
  {
    name: "Backspace removes an empty auto-pair in one step",
    async run() {
      const prose = await mount("", { autoPair: true });
      await typeText("(");
      assertEqual(serialized(), "()", "test setup did not create an empty pair");
      press(prose, "Backspace");
      await nextFrames();
      assertEqual(serialized(), "", "Backspace left half of the empty bracket pair");
    },
  },
  {
    name: "Tab and Shift+Tab cross an adjacent bracket without editing",
    async run() {
      const prose = await mount("", { autoPair: true });
      await typeText("(");
      await typeText("x");
      press(prose, "Tab");
      await typeText("Y");
      assertEqual(serialized(), "(x)Y", "Tab did not cross the closing bracket");

      const reversed = await mount("", { autoPair: true });
      await typeText("(");
      press(reversed, "Tab", { shiftKey: true });
      await typeText("Z");
      assertEqual(serialized(), "Z()", "Shift+Tab did not cross the opening bracket");
    },
  },
  {
    name: "disabling bracket pairing leaves typed brackets alone",
    async run() {
      await mount("", { autoPair: false });
      await typeText("(");
      await typeText("x");
      assertEqual(serialized(), "(x", "brackets were paired while the setting was disabled");
    },
  },
  {
    name: "input-method brackets pair after composition ends",
    async run() {
      await mount("", { autoPair: true });
      await composeText("（");
      assertEqual(serialized(), "（）", "committed opener did not get a partner");
      await composeText("你好");
      await composeText("）");
      assertEqual(serialized(), "（你好）", "committed closer did not step over the partner");
    },
  },
  {
    name: "the shared caret stays active through the preedit",
    async run() {
      const prose = await mount("");
      const cursor = document.querySelector<HTMLElement>(".nota-blink-caret");
      assert(cursor, "the editor did not create its caret overlay");

      prose.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true, data: "" }),
      );
      await typeText("N");
      await nextFrames();
      assert(
        prose.classList.contains("nota-ime-composing"),
        "the editor did not record IME composition",
      );
      assert(
        cursor.classList.contains("nota-blink-caret-on"),
        "the shared caret disappeared during IME composition",
      );

      prose.dispatchEvent(
        new CompositionEvent("compositionend", { bubbles: true, data: "N" }),
      );
      await nextFrames();
      assert(
        !prose.classList.contains("nota-ime-composing"),
        "the editor kept the IME caret after composition ended",
      );
      assertEqual(serialized(), "N", "the committed preedit was not kept exactly once");
    },
  },
  {
    name: "smart quote pairing keeps apostrophes and original closers intact",
    async run() {
      await mount("", { autoPair: true });
      await typeText('"hello"');
      assertEqual(serialized(), "“hello”", "straight quote keys did not form one curly pair");

      await mount("", { autoPair: true });
      await typeText("don't");
      assertEqual(serialized(), "don’t", "single quote after a word became a pair instead of an apostrophe");

      await mount("", { autoPair: true });
      await typeText("https://example.com/a(b");
      assertEqual(
        document.querySelector(".ProseMirror")?.textContent,
        "https://example.com/a(b",
        "bracket pairing changed a URL",
      );
    },
  },
  {
    name: "first pointer press on rendered inline math retains source focus",
    async run() {
      await mount("$x$");
      const render = await waitFor<HTMLElement>(
        ".nota-math-inline .nota-math-render",
      );
      render.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      render.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      render.dispatchEvent(
        new MouseEvent("mouseup", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      render.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      await nextFrames(3);
      const input = await waitFor<HTMLInputElement>(
        ".nota-math-panel input.nota-math-source",
      );
      assertEqual(
        document.activeElement,
        input,
        "the first pointer press opened inline math but did not retain source focus",
      );
    },
  },
  {
    name: "Right at inline math source end exits before following text",
    async run() {
      await mount("$x$");
      const input = await openInlineMath();
      input.setSelectionRange(input.value.length, input.value.length);
      press(input, "ArrowRight");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(serialized(), "$x$Z", "following text was appended inside the formula");
    },
  },
  {
    name: "the first slash or backslash in empty inline math keeps its visible caret slot",
    async run() {
      for (const [character, nativeKey, expected] of [
        ["/", "text-/", "$/$"],
        ["\\", "text-\\", "$\\$"],
      ] as const) {
        await mount("$ $");
        const input = await openInlineMath();
        input.value = "";
        input.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "deleteContentBackward",
          }),
        );
        await nextFrames();
        const emptyRect = input.getBoundingClientRect();
        input.focus();
        input.setSelectionRange(0, 0);
        await requestNativeKey(nativeKey);
        await nextFrames();

        assertEqual(input.value, character, `${JSON.stringify(character)} was changed in the source input`);
        assertEqual(input.selectionStart, 1, `${JSON.stringify(character)} lost the source caret`);
        assertEqual(document.activeElement, input, `${JSON.stringify(character)} moved focus out of the formula`);
        assertEqual(serialized(), expected, `${JSON.stringify(character)} changed the serialized source`);

        const opening = await waitFor<HTMLElement>(".nota-math-delim");
        const closing = await waitFor<HTMLElement>(".nota-math-delim-close");
        const filledRect = input.getBoundingClientRect();
        const metrics = JSON.stringify({
          emptyWidth: emptyRect.width,
          filledWidth: filledRect.width,
          clientWidth: input.clientWidth,
          scrollWidth: input.scrollWidth,
          openingRight: opening.getBoundingClientRect().right,
          inputLeft: filledRect.left,
          inputRight: filledRect.right,
          closingLeft: closing.getBoundingClientRect().left,
        });
        assert(
          filledRect.width > emptyRect.width + 1,
          `${JSON.stringify(character)} kept the one-pixel empty slot: ${metrics}`,
        );
        assert(
          input.scrollWidth <= input.clientWidth + 1,
          `${JSON.stringify(character)} is clipped inside the source input: ${metrics}`,
        );
        assert(
          opening.getBoundingClientRect().right <= filledRect.left + 1,
          `${JSON.stringify(character)} overlaps the opening delimiter: ${metrics}`,
        );
        assert(
          filledRect.right <= closing.getBoundingClientRect().left + 1,
          `${JSON.stringify(character)} overlaps the closing delimiter: ${metrics}`,
        );
      }
    },
  },
  {
    name: "Typora regression: a single dollar stays literal until the closing delimiter appears",
    async run() {
      await mount("", { autoPair: true, keyboardExperience: true });
      await requestNativeKey("text-$");
      await nextFrames();
      assertEqual(serialized(), "$", "the opening dollar was auto-paired");
      assertEqual(
        document.querySelector(".nota-math-inline"),
        null,
        "an incomplete formula was created too early",
      );
      await requestNativeKey("text-\\");
      await nextFrames();
      assertEqual(serialized(), "$\\", "the incomplete formula gained a closing dollar");
      await typeText("l");
      await nextFrames();
      assertEqual(serialized(), "$\\l", "formula content changed before the closer");
      assertEqual(
        document.querySelector(".nota-math-inline"),
        null,
        "the incomplete formula became a node before the closer",
      );

      await requestNativeKey("text-$");
      await nextFrames(3);
      assert(document.querySelector(".nota-math-inline"), "the inline math node disappeared");
      assertEqual(serialized(), "$\\l$", "the closing dollar did not complete the formula");
    },
  },
  {
    name: "Typora regression: typing an opening dollar before existing source closes an inline formula",
    async run() {
      await mount("\\LaTeX$", {
        autoPair: true,
        keyboardExperience: true,
      });
      editor!.restoreSelection({ anchor: 1, head: 1 });
      await nextFrames();
      await typeText("$");
      await nextFrames(3);
      assert(
        document.querySelector(".nota-math-inline"),
        `the existing closing dollar was not reused: ${JSON.stringify({
          markdown: serialized(),
          html: document.querySelector(".ProseMirror")?.innerHTML,
        })}`,
      );
      assertEqual(serialized(), "$\\LaTeX$", "the inline formula source changed");
    },
  },
  {
    name: "inline math commits IME text once after composition ends",
    async run() {
      await mount("$ $");
      const input = await openInlineMath();
      input.value = "";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
      await nextFrames();
      const before = serialized();

      input.focus();
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      input.value = "\\LaTeX";
      input.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          data: "\\LaTeX",
          inputType: "insertCompositionText",
          isComposing: true,
        }),
      );
      const composingEnter = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      });
      input.dispatchEvent(composingEnter);
      await nextFrames();
      assertEqual(serialized(), before, "formula source was committed during IME composition");
      assertEqual(composingEnter.defaultPrevented, false, "Enter was stolen from the IME");
      assertEqual(document.activeElement, input, "IME composition lost the source input");

      input.dispatchEvent(
        new CompositionEvent("compositionend", { bubbles: true, data: "\\LaTeX" }),
      );
      await nextFrames();
      assertEqual(serialized(), "$\\LaTeX$", "committed IME text was not written exactly once");
      assertEqual(input.selectionStart, input.value.length, "caret did not remain after committed text");
    },
  },
  {
    name: "Left at inline math source start exits before the formula",
    async run() {
      await mount("$x$");
      const input = await openInlineMath();
      input.setSelectionRange(0, 0);
      press(input, "ArrowLeft");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(serialized(), "Z$x$", "text before the formula was appended inside the formula");
    },
  },
  {
    name: "ArrowUp and ArrowDown move from inline math source to adjacent lines",
    async run() {
      const scenarios = [
        { source: "above\n$\\LaTeX$\nbelow", upLine: 0, downLine: 2 },
        { source: "above\n\n$\\LaTeX$\n\nbelow", upLine: 0, downLine: 4 },
        { source: "above\n\nbefore $\\LaTeX$ after\n\nbelow", upLine: 0, downLine: 4 },
      ] as const;
      for (const scenario of scenarios) {
        for (const move of [
          { key: "ArrowUp", line: scenario.upLine },
          { key: "ArrowDown", line: scenario.downLine },
        ] as const) {
          await mount(scenario.source, { autoPair: true, keyboardExperience: true });
          const input = await openInlineMath();
          input.setSelectionRange(input.value.length, input.value.length);
          assertEqual(
            press(input, move.key),
            false,
            `${move.key} was not consumed by the inline math source`,
          );
          await nextFrames();
          assertEqual(
            document.activeElement,
            editorView?.dom,
            `${move.key} did not return focus to the document`,
          );
          assert(
            !document.querySelector(".nota-math-inline.nota-math-editing"),
            `${move.key} left the inline math source editor open for ${JSON.stringify(scenario.source)}`,
          );
          editor!.insertAtCursorPlace("Z");
          await nextFrames();
          const after = serialized();
          const lines = after.split("\n");
          assert(
            lines[move.line]?.includes("Z"),
            `${move.key} did not land on line ${move.line}: ${JSON.stringify(lines)}`,
          );
          assertEqual(
            after.replace("Z", ""),
            scenario.source,
            `${move.key} changed the document while moving`,
          );
        }
      }
      await mount("$\\LaTeX$", { autoPair: true, keyboardExperience: true });
      let input = await openInlineMath();
      input.setSelectionRange(2, 2);
      assertEqual(
        press(input, "ArrowUp"),
        false,
        "ArrowUp was not consumed when no previous line exists",
      );
      await nextFrames();
      assertEqual(
        document.activeElement,
        input,
        "ArrowUp moved focus out when no previous line exists",
      );
      assertEqual(
        input.selectionStart,
        2,
        "ArrowUp jumped to the input edge when no previous line exists",
      );

      await mount("$\\LaTeX$", { autoPair: true, keyboardExperience: true });
      input = await openInlineMath();
      input.setSelectionRange(2, 2);
      assertEqual(
        press(input, "ArrowDown"),
        false,
        "ArrowDown was not consumed for the trailing line",
      );
      await nextFrames();
      assertEqual(
        document.activeElement,
        editorView?.dom,
        "ArrowDown did not move to the trailing line",
      );
      assert(
        !document.querySelector(".nota-math-inline.nota-math-editing"),
        "ArrowDown left the inline math editor open when moving to the trailing line",
      );
    },
  },
  {
    name: "inline LaTeX suggestions consume arrows before moving lines",
    async run() {
      await mount("above\n$1$\nbelow", { autoPair: true, keyboardExperience: true });
      const input = await openInlineMath();
      input.value = "\\f";
      input.setSelectionRange(2, 2);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: "f" }),
      );
      await nextFrames(2);
      const popup = await waitFor<HTMLElement>(".nota-math-suggest");
      assert(!popup.hidden, "suggestions did not open for \\f");
      const selectedName = () =>
        popup.querySelector<HTMLElement>(".nota-math-suggest-on .nota-math-suggest-name")
          ?.textContent ?? "";
      assert(
        popup.querySelectorAll(".nota-math-suggest-item").length >= 2,
        "expected multiple \\f suggestions",
      );
      const beforeNavigation = serialized();
      const firstSelected = selectedName();
      assertEqual(
        press(input, "ArrowDown"),
        false,
        "ArrowDown was not consumed by inline suggestions",
      );
      await nextFrames();
      assertEqual(document.activeElement, input, "ArrowDown left the inline math source");
      assert(
        selectedName() !== firstSelected,
        "ArrowDown did not move the suggestion selection",
      );
      assertEqual(
        serialized(),
        beforeNavigation,
        "suggestion navigation changed the document",
      );

      input.value = "\\LaTeX";
      input.setSelectionRange(6, 6);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: "X" }),
      );
      await nextFrames(2);
      assert(!popup.hidden, "the \\LaTeX suggestion did not open");
      const names = Array.from(
        popup.querySelectorAll<HTMLElement>(".nota-math-suggest-name"),
      ).map((item) => item.textContent ?? "");
      assert(names.includes("\\LaTeX"), `\\LaTeX candidate is missing: ${JSON.stringify(names)}`);
      assertEqual(
        press(input, "ArrowDown"),
        false,
        "ArrowDown was not consumed for the \\LaTeX candidate",
      );
      await nextFrames();
      assertEqual(
        document.activeElement,
        input,
        "ArrowDown left the inline math source while suggestions were open",
      );

      input.value = "\\zzz";
      input.setSelectionRange(4, 4);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: "z" }),
      );
      await nextFrames(2);
      assert(popup.hidden, "suggestions stayed open for an unknown command");
      assertEqual(
        press(input, "ArrowDown"),
        false,
        "ArrowDown was not consumed without suggestions",
      );
      await nextFrames();
      assertEqual(
        document.activeElement,
        editorView?.dom,
        "ArrowDown did not return focus to the document without suggestions",
      );
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      const lines = serialized().split("\n");
      assert(
        lines[2]?.includes("Z"),
        `ArrowDown did not move to the next line without suggestions: ${JSON.stringify(lines)}`,
      );
    },
  },
  {
    name: "Backspace after inline math removes only the closing delimiter",
    async run() {
      await mount("$\\LaTeX$");
      const input = await openInlineMath();
      input.setSelectionRange(input.value.length, input.value.length);
      press(input, "ArrowRight");
      await nextFrames();

      await requestNativeKey("backspace");
      assertEqual(serialized(), "$\\LaTeX", "Backspace did not remove exactly the closing delimiter");
      assert(
        !document.querySelector(".nota-math-inline"),
        "the unmatched formula source stayed atomic after its closing delimiter was removed",
      );
    },
  },
  {
    name: "Delete before inline math removes only the opening delimiter",
    async run() {
      await mount("$\\LaTeX$");
      const input = await openInlineMath();
      input.setSelectionRange(0, 0);
      press(input, "ArrowLeft");
      await nextFrames();

      await requestNativeKey("delete");
      assertEqual(serialized(), "\\LaTeX$", "Delete did not remove exactly the opening delimiter");
      assert(
        !document.querySelector(".nota-math-inline"),
        "the unmatched formula source stayed atomic after its opening delimiter was removed",
      );
    },
  },
  {
    name: "alternate inline math delimiters share the same caret boundaries",
    async run() {
      for (const [source, expected] of [
        ["\\(x\\)", "Z\\(x\\)"],
        ["\\[x\\]", "Z\\[x\\]"],
      ] as const) {
        await mount(source);
        const input = await openInlineMath();
        input.setSelectionRange(0, 0);
        press(input, "ArrowLeft");
        await nextFrames();
        editor!.insertAtCursorPlace("Z");
        await nextFrames();
        assertEqual(serialized(), expected, `${source} did not keep its delimiter or left boundary`);
      }
    },
  },
  {
    name: "Escape exits inline math before the next input",
    async run() {
      await mount("$x$");
      const input = await openInlineMath();
      press(input, "Escape");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(serialized(), "$x$Z", "Escape did not move the caret outside the formula");
    },
  },
  {
    name: "inline math inside a bold span keeps following text in that span",
    async run() {
      await mount("**a$x$b**");
      const input = await openInlineMath();
      press(input, "ArrowRight");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "**a$x$Zb**",
        "text typed after the formula escaped its enclosing bold span; " +
          `formula-parent=${JSON.stringify(document.querySelector(".nota-math-inline")?.parentElement?.outerHTML)}`,
      );
    },
  },
  {
    name: "bold spans keep embedded inline code and links intact",
    async run() {
      await mount("**a `code` b**");
      assert(
        document.querySelector("strong code") !== null,
        "inline code moved outside the bold span",
      );
      assertEqual(serialized(), "**a `code` b**", "bold span with inline code changed");

      await mount("**a [链接](https://example.com) b**");
      assert(
        document.querySelector("strong a[href]") !== null,
        "link moved outside the bold span",
      );
      assertEqual(
        serialized(),
        "**a [链接](https://example.com) b**",
        "bold span with link changed",
      );
    },
  },
  {
    name: "inline text types share one line height",
    async run() {
      applyDocTheme("code { line-height: 1.8; }");
      try {
        const prose = await mount(
          "plain\n\n`code`\n\n$e=mc^2$\n\n**bold**\n\n*italic*\n\n==mark==\n\n~~strike~~\n\n[link](https://example.com)\n\n<kbd>K</kbd>\n\nH<sub>2</sub>O\n\nx<sup>2</sup>",
        );
        await waitFor<HTMLElement>(".nota-math-inline .nota-math-render");
        await nextFrames(4);
        const paragraphs = contentBlocks(prose);
        assertEqual(paragraphs.length, 11, "the inline-height fixture changed shape");
        const heights = paragraphs.map((paragraph) => paragraph.getBoundingClientRect().height);
        const baseline = heights[0]!;
        const failures = heights
          .map((height, index) => ({ index, height, delta: height - baseline }))
          .filter(({ delta }) => Math.abs(delta) > 1)
          .map(({ index, height, delta }) => `${index}:${height.toFixed(2)}(${delta.toFixed(2)})`);
        assertEqual(
          failures.join(","),
          "",
          `inline text changed paragraph line height; baseline=${baseline.toFixed(2)}, ` +
            `details=${JSON.stringify(
              [9, 10].map((index) => {
                const paragraph = paragraphs[index];
                if (!paragraph) return null;
                return {
                  index,
                  height: paragraph.getBoundingClientRect().height,
                  children: Array.from(paragraph.children).map((child) => {
                    const style = getComputedStyle(child);
                    return {
                      tag: child.tagName,
                      className: child.className,
                      display: style.display,
                      fontSize: style.fontSize,
                      lineHeight: style.lineHeight,
                      verticalAlign: style.verticalAlign,
                      height: child.getBoundingClientRect().height,
                    };
                  }),
                };
              }),
            )}, ` +
            `html=${JSON.stringify(prose.innerHTML)}`,
        );
      } finally {
        applyDocTheme(null);
      }
    },
  },
  {
    name: "code blocks keep a visible caret and a stable mono font",
    async run() {
      try {
        for (const zoom of [1, 1.25, 1.5]) {
          document.documentElement.style.zoom = String(zoom);
          await mount("```js\nABCD\n```");
          editor!.restoreSelection({ anchor: 2, head: 2 });
          const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
          const line = await waitFor<HTMLElement>(".nota-code-cm .cm-line");
          const before = getComputedStyle(line);
          const beforeSize = before.fontSize;
          const beforeFamily = before.fontFamily;
          await nextFrames();
          content.focus();
          await sleep(260);
          await nextFrames(4);
          const after = getComputedStyle(line);
          const ownCaret = await waitFor<HTMLElement>(
            ".nota-blink-caret.nota-blink-caret-on",
          );
          const caretStyle = getComputedStyle(ownCaret);
          const nativeCaret = getComputedStyle(content).caretColor;
          assertEqual(
            content.dataset.notaCaretBuild,
            "inline-mark-v8",
            `code block is missing the WebView2 inline caret guard at zoom=${zoom}`,
          );
          assertEqual(
            after.fontSize,
            beforeSize,
            `code font size changed when the block gained focus at zoom=${zoom}`,
          );
          assertEqual(
            after.fontFamily,
            beforeFamily,
            `code font family changed when the block gained focus at zoom=${zoom}`,
          );
          assert(
            caretStyle.display !== "none" && ownCaret.getBoundingClientRect().width > 0,
            `focused code block has no visible caret at zoom=${zoom} ` +
              `(height=${ownCaret.style.height || "auto"}, ` +
              `active=${document.activeElement?.className || document.activeElement?.tagName}, ` +
              `selection=${JSON.stringify(editor!.selectionRange())})`,
          );
          assert(
            nativeCaret === "transparent" ||
              /^rgba\([^)]*,\s*0\)$/.test(nativeCaret),
            `native code block caret is still visible at zoom=${zoom}: ${nativeCaret}`,
          );
          const caretHeight = Number.parseFloat(ownCaret.style.height);
          const glyphLimit = Number.parseFloat(after.fontSize) * 1.25 + 0.5;
          assert(
            Number.isFinite(caretHeight) && caretHeight <= glyphLimit,
            `embedded code block caret is taller than its glyph box at zoom=${zoom}: ` +
              `caret=${ownCaret.style.height}, font=${after.fontSize}, limit=${glyphLimit}`,
          );
          const lineBox = line.getBoundingClientRect();
          const caretBox = ownCaret.getBoundingClientRect();
          assert(
            caretBox.top >= lineBox.top - 2 &&
              caretBox.bottom <= lineBox.bottom + 2 &&
              caretBox.left >= lineBox.left - 2 &&
              caretBox.left <= lineBox.right + 2,
            `embedded code block caret escaped its source line at zoom=${zoom}: ` +
              `line=${JSON.stringify(lineBox.toJSON())}, ` +
              `caret=${JSON.stringify(caretBox.toJSON())}`,
          );
        }
      } finally {
        document.documentElement.style.zoom = "";
      }
    },
  },
  {
    name: "code block line numbers align with every source line",
    async run() {
      const source = Array.from(
        { length: 20 },
        (_, index) => `const value${index + 1} = ${index + 1};`,
      ).join("\n");
      document.documentElement.dataset.codeLineNumbers = "on";
      await mount(`\`\`\`js\n${source}\n\`\`\``);
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
      content.focus();
      await waitFor<HTMLElement>(".nota-code-cm .cm-line");
      await nextFrames(4);
      const scroller = await waitFor<HTMLElement>(".nota-code-cm .cm-scroller");
      const gutter = await waitFor<HTMLElement>(".nota-code-cm .cm-gutters");
      assertEqual(
        getComputedStyle(scroller).display,
        "flex",
        "the CodeMirror scroller is not laid out as a row",
      );
      assertEqual(
        getComputedStyle(scroller).flexDirection,
        "row",
        "the gutter and code content are stacked vertically",
      );
      assertEqual(
        getComputedStyle(scroller).flexWrap,
        "nowrap",
        "the gutter can wrap onto a separate row",
      );
      assert(
        Math.abs(
          gutter.getBoundingClientRect().top -
            content.getBoundingClientRect().top,
        ) < 2,
        "the gutter starts above or below the code content",
      );
      const lines = Array.from(
        document.querySelectorAll<HTMLElement>(".nota-code-cm .cm-line"),
      );
      const numbers = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".nota-code-cm .cm-lineNumbers .cm-gutterElement",
        ),
      ).filter((element) => element.textContent?.trim());
      assert(lines.length >= 20, "the source fixture lost code lines");
      assert(numbers.length >= lines.length, "the gutter lost line numbers");
      const failures = lines.flatMap((line, index) => {
        const number = numbers.find(
          (element) => element.textContent?.trim() === String(index + 1),
        );
        if (!number) return [`${index + 1}:missing`];
        const delta =
          number.getBoundingClientRect().top - line.getBoundingClientRect().top;
        return Math.abs(delta) <= 1
          ? []
          : [
              `${index + 1}:${delta}` +
                `(line=${getComputedStyle(line).lineHeight},` +
                `gutter=${getComputedStyle(number).lineHeight},` +
                `height=${number.getBoundingClientRect().height})`,
            ];
      });
      assertEqual(
        failures.join(","),
        "",
        "line numbers do not share source-line tops",
      );
      delete document.documentElement.dataset.codeLineNumbers;
    },
  },
  {
    name: "Windows line numbers stay aligned in Chromium source and code modes",
    async run() {
      const root = document.documentElement;
      const previousPlatform = root.dataset.platform;
      const previousZoom = root.style.zoom;
      const previousLineNumbers = root.dataset.codeLineNumbers;
      root.dataset.platform = "windows";
      root.dataset.codeLineNumbers = "on";
      root.style.zoom = "1.25";
      try {
        editor?.destroy();
        editor = null;
        editorHost.replaceChildren();
        const pane = document.createElement("div");
        pane.className = "editor-pane editor-pane-source";
        pane.style.width = "520px";
        const mountPoint = document.createElement("div");
        mountPoint.className = "editor-mount";
        pane.append(mountPoint);
        editorHost.append(pane);
        const source = createSourceEditor({
          root: mountPoint,
          initialMarkdown: "# one\n\ntwo\n\nthree",
          sourceOverflow: "wrap",
        });
        try {
          source.focusAtStart();
          await nextFrames(4);
          const scroller = await waitFor<HTMLElement>(
            ".editor-pane-source .cm-scroller",
          );
          const content = await waitFor<HTMLElement>(
            ".editor-pane-source .cm-content",
          );
          const lines = Array.from(
            document.querySelectorAll<HTMLElement>(
              ".editor-pane-source .cm-line",
            ),
          );
          const numbers = Array.from(
            document.querySelectorAll<HTMLElement>(
              ".editor-pane-source .cm-lineNumbers .cm-gutterElement",
            ),
          ).filter((item) => item.textContent?.trim());
          assert(lines.length >= 5, "source fixture lost its blank lines");
          assert(numbers.length >= lines.length, "source gutter lost line numbers");
          for (const [index, line] of lines.entries()) {
            const number = numbers.find(
              (item) => item.textContent?.trim() === String(index + 1),
            );
            assert(number, `source line ${index + 1} has no number`);
            const lineBox = line.getBoundingClientRect();
            const numberBox = number.getBoundingClientRect();
            assert(
              Math.abs(numberBox.top - lineBox.top) <= 2,
              `source line ${index + 1} misaligned on Windows: line=${lineBox.top}, number=${numberBox.top}`,
            );
            assert(
              numberBox.left > scroller.getBoundingClientRect().left + 10 &&
                numberBox.right <= content.getBoundingClientRect().left + 1,
              `source line ${index + 1} is not beside the content: ${JSON.stringify({
                number: numberBox.toJSON(),
                scroller: scroller.getBoundingClientRect().toJSON(),
                content: content.getBoundingClientRect().toJSON(),
              })}`,
            );
          }
        } finally {
          source.destroy();
          editorHost.replaceChildren();
        }

        const code = Array.from(
          { length: 12 },
          (_, index) => `const value${index + 1} = ${index + 1};`,
        ).join("\n");
        await mount(`\`\`\`js\n${code}\n\`\`\``);
        const codeContent = await waitFor<HTMLElement>(
          ".nota-code-cm .cm-content",
        );
        codeContent.focus();
        await nextFrames(5);
        const gutter = await waitFor<HTMLElement>(
          ".nota-code-cm .cm-gutters",
        );
        const codeLines = Array.from(
          document.querySelectorAll<HTMLElement>(".nota-code-cm .cm-line"),
        );
        const codeNumbers = Array.from(
          document.querySelectorAll<HTMLElement>(
            ".nota-code-cm .cm-lineNumbers .cm-gutterElement",
          ),
        ).filter((item) => item.textContent?.trim());
        assert(
          Math.abs(
            gutter.getBoundingClientRect().top -
              codeContent.getBoundingClientRect().top,
          ) <= 2,
          "Windows code gutter starts away from the code content",
        );
        for (const [index, line] of codeLines.entries()) {
          const number = codeNumbers.find(
            (item) => item.textContent?.trim() === String(index + 1),
          );
          assert(number, `code line ${index + 1} has no number`);
          const lineBox = line.getBoundingClientRect();
          const numberBox = number.getBoundingClientRect();
          assert(
            Math.abs(numberBox.top - lineBox.top) <= 2,
            `code line ${index + 1} misaligned on Windows: line=${lineBox.top}, number=${numberBox.top}`,
          );
          assert(
            numberBox.right <= lineBox.left + 1,
            `code line ${index + 1} number is not beside the code text`,
          );
        }
      } finally {
        editor?.destroy();
        editor = null;
        editorHost.replaceChildren();
        root.dataset.platform = previousPlatform ?? "";
        if (previousPlatform === undefined) delete root.dataset.platform;
        root.style.zoom = previousZoom;
        if (previousLineNumbers === undefined) delete root.dataset.codeLineNumbers;
        else root.dataset.codeLineNumbers = previousLineNumbers;
      }
    },
  },
  {
    name: "an empty code block starts its first caret at the text origin",
    async run() {
      document.documentElement.style.zoom = "1.25";
      try {
        await mount("```js\n\n```");
        editor!.restoreSelection({ anchor: 1, head: 1 });
        const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
        const line = await waitFor<HTMLElement>(".nota-code-cm .cm-line");
        content.focus();
        await sleep(260);
        await nextFrames(4);
        const ownCaret = await waitFor<HTMLElement>(
          ".nota-blink-caret.nota-blink-caret-on",
        );
        assert(
          getComputedStyle(ownCaret).display !== "none" &&
            ownCaret.getBoundingClientRect().width > 0,
          `empty code block never displayed its first caret ` +
            `(active=${document.activeElement?.className || document.activeElement?.tagName}, ` +
            `selection=${JSON.stringify(editor!.selectionRange())})`,
        );
        const nativeCaret = getComputedStyle(content).caretColor;
        assertEqual(
          content.dataset.notaCaretBuild,
          "inline-mark-v8",
          "empty code block is missing the WebView2 inline caret guard",
        );
        assert(
          nativeCaret === "transparent" ||
            /^rgba\([^)]*,\s*0\)$/.test(nativeCaret),
          `native caret is still visible in an empty code block: ${nativeCaret}`,
        );
        const lineBox = line.getBoundingClientRect();
        const caretBox = ownCaret.getBoundingClientRect();
        assert(
          caretBox.top >= lineBox.top - 2 &&
            caretBox.bottom <= lineBox.bottom + 2 &&
            caretBox.left >= lineBox.left - 2 &&
            caretBox.left <= lineBox.right + 2,
          `empty code block caret started outside its text line: ` +
            `line=${JSON.stringify(lineBox.toJSON())}, ` +
            `caret=${JSON.stringify(caretBox.toJSON())}`,
        );
      } finally {
        document.documentElement.style.zoom = "";
      }
    },
  },
  {
    name: "code block surfaces stay inside the editor width",
    async run() {
      await mount("```js\nconst value = 42;\n```");
      const pane = await waitFor<HTMLElement>(".editor-mount");
      const codeBlock = await waitFor<HTMLElement>(".ProseMirror pre");
      const editor = await waitFor<HTMLElement>(".nota-code-cm");
      await nextFrames();
      const paneRect = pane.getBoundingClientRect();
      const blockRect = codeBlock.getBoundingClientRect();
      const editorRect = editor.getBoundingClientRect();
      assert(
        pane.scrollWidth <= pane.clientWidth + 1,
        `hidden code content expanded the editor width: ${pane.scrollWidth} > ${pane.clientWidth}`,
      );
      assert(
        blockRect.left >= paneRect.left - 1 &&
          blockRect.right <= paneRect.right + 1,
        `code block escaped the editor bounds: block=${JSON.stringify(blockRect.toJSON())} pane=${JSON.stringify(paneRect.toJSON())}`,
      );
      assert(
        editorRect.width > 0 && editorRect.width <= blockRect.width,
        `CodeMirror surface has an invalid width: ${editorRect.width} vs ${blockRect.width}`,
      );
    },
  },
  {
    name: "code blocks keep equal top and bottom spacing",
    async run() {
      for (const [label, theme] of [
        ["default", null],
        ["Adwaita", adwaitaThemeCss],
        ["GitHub", githubThemeCss],
      ] as const) {
        applyDocTheme(theme);
        try {
          await mount("before\n\n```js\nconst value = 42;\n```\n\nafter");
          await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
          await nextFrames(2);
          const prose = await waitFor<HTMLElement>(".ProseMirror");
          const paragraphs = Array.from(prose.children).filter(
            (element) => element.tagName === "P",
          );
          const beforeParagraph = paragraphs.find(
            (element) => element.textContent === "before",
          );
          const afterParagraph = paragraphs.find(
            (element) => element.textContent === "after",
          );
          assert(beforeParagraph, `${label}: before paragraph is missing`);
          assert(afterParagraph, `${label}: after paragraph is missing`);
          const pre = await waitFor<HTMLElement>(".ProseMirror pre");
          const before = beforeParagraph.getBoundingClientRect();
          const after = afterParagraph.getBoundingClientRect();
          const box = pre.getBoundingClientRect();
          const topGap = box.top - before.bottom;
          const bottomGap = after.top - box.bottom;
          const style = getComputedStyle(pre);
          assertEqual(style.marginTop, "30px", `${label}: code block top margin`);
          assertEqual(style.marginBottom, "30px", `${label}: code block bottom margin`);
          assert(
            Math.abs(topGap - bottomGap) <= 1,
            `${label}: code block spacing differs: top=${topGap}px bottom=${bottomGap}px`,
          );
        } finally {
          applyDocTheme(null);
        }
      }
    },
  },
  {
    name: "code blocks pair brackets but keep a single backtick literal",
    async run() {
      await mount("```js\n\n```");
      let content = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      content.focus();
      await nextFrames();
      await typeText("`");
      let line = await waitFor<HTMLElement>(".nota-code-cm .cm-line");
      assertEqual(line.textContent, "`", "a single backtick was auto-completed");

      await mount("```js\n\n```");
      content = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      content.focus();
      await nextFrames();
      await typeText("(");
      line = await waitFor<HTMLElement>(".nota-code-cm .cm-line");
      assertEqual(line.textContent, "()", "ordinary bracket pairing stopped working");
    },
  },
  {
    name: "empty math fences show only the source surface",
    async run() {
      await mount("```math\n\n```");
      const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
      pre.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math .cm-content", 10000);
      const preview = await waitFor<HTMLElement>(".nota-code-math-preview");
      await nextFrames();
      assert(
        preview.hidden,
        "empty math fence still rendered a second preview surface",
      );
    },
  },
  {
    name: "typing a new display math block keeps the formula",
    async run() {
      const prose = await mount("");
      editor!.focusAtStart();
      await typeText("$");
      await typeText("$");
      const beforeEnter = serialized();
      assertEqual(beforeEnter, "$$", "typing the double-dollar opener did not reach one paragraph");
      assert(
        !press(prose, "Enter"),
        `display-math Enter was not consumed: text=${JSON.stringify(prose.textContent)}, ` +
          `html=${prose.innerHTML}`,
      );
      await sleep(500);
      const content = document.querySelector<HTMLElement>(
        ".nota-math-source-shell .cm-content, .nota-math-source",
      );
      assert(
        content,
        `display math source did not open: serialized=${JSON.stringify(serialized())}, ` +
          `math=${document.querySelectorAll(".nota-math").length}, ` +
          `blocks=${document.querySelectorAll(".nota-math-block").length}`,
      );
      await nextFrames();
      const emptyPreview = await waitFor<HTMLElement>(
        ".nota-math-editing.nota-math-block .nota-math-preview[data-state='empty']",
      );
      assertEqual(
        emptyPreview.textContent,
        "< Empty Math Block >",
        "the empty display math block does not use the shared placeholder",
      );
      const view =
        content.matches(".cm-content") ? CodeMirrorView.findFromDOM(content) : null;
      if (view) {
        view.dispatch({
          changes: { from: 0, insert: "x^2+y^2=z^2" },
          selection: { anchor: "x^2+y^2=z^2".length },
        });
        view.focus();
      } else {
        content.focus();
        await typeText("x^2+y^2=z^2");
      }
      await sleep(300);
      assert(
        !!document.querySelector(".nota-math-block"),
        "the display math node disappeared while typing",
      );
      assert(
        serialized().includes("x^2+y^2=z^2"),
        `display math source was lost: ${serialized()}`,
      );
      const preview = document.querySelector<HTMLElement>(".nota-math-preview");
      assert(
        preview &&
          preview.querySelector(".nota-math-note") === null &&
          preview.shadowRoot?.querySelector("mjx-container") !== null,
        "the empty placeholder remained visible beside the rendered formula",
      );
    },
  },
  {
    name: "a document theme custom math font re-renders formulas with CHTML",
    async run() {
      applyDocTheme(null);
      try {
        await mount("before\n\n$$\nx^2 + \\frac{a}{b}\n$$");
        await waitFor<HTMLElement>(
          '.nota-math-block .nota-math-render mjx-container[jax="SVG"]',
          15_000,
        );

        applyDocTheme(
          ':root { --font-math: "IBM Plex Math", "Cambria Math", serif; }',
        );
        const container = await waitFor<HTMLElement>(
          '.nota-math-block .nota-math-render mjx-container[jax="CHTML"]',
          15_000,
        );
        const glyph = await waitFor<HTMLElement>(
          ".nota-math-block .nota-math-render mjx-c",
        );
        await nextFrames(2);
        assert(
          getComputedStyle(glyph).fontFamily.includes("IBM Plex Math"),
          `the custom math font was not applied: ${getComputedStyle(glyph).fontFamily}`,
        );
        assert(
          container.querySelector("svg") === null,
          "the custom-font formula still used SVG glyph paths",
        );
        const { exportHtml } = await import("@nota-md/core/editor/export");
        const exported = await exportHtml("$$\nx^2\n$$", {
          styled: true,
          themeCss:
            ':root { --font-math: "IBM Plex Math", "Cambria Math", serif; }',
          title: "Custom math font",
        });
        assert(
          exported.includes('jax="CHTML"'),
          "the exported document fell back to SVG paths",
        );
        assert(
          exported.includes('mjx-container[jax="CHTML"]'),
          "the exported document omitted the CHTML font override",
        );
      } finally {
        applyDocTheme(null);
      }
    },
  },
  {
    name: "custom CHTML math applies layout CSS and preserves LaTeX kerning",
    async run() {
      applyDocTheme(null);
      const clearNonce = installTestStyleNonce("nota-e2e-nonce");
      try {
        await mount("before\n\n$$\n\\LaTeX\n$$");
        await waitFor<HTMLElement>(
          ".nota-math-block .nota-math-render mjx-container",
          15_000,
        );
        applyDocTheme(':root { --font-math: "DejaVu Sans", serif; }');
        await waitFor<HTMLElement>(
          '.nota-math-block .nota-math-render mjx-container[jax="CHTML"]',
          15_000,
        );
        const sheet = document.head.querySelector<HTMLStyleElement>(
          'style[data-nota-mathjax="nota-mathjax-chtml"]',
        );
        assert(
          sheet?.nonce === "nota-e2e-nonce",
          `CHTML style lost the page CSP nonce: ${JSON.stringify(sheet?.nonce ?? null)}`,
        );
        const glyphs = Array.from(
          document.querySelectorAll<HTMLElement>(
            ".nota-math-block .nota-math-render mjx-c",
          ),
        );
        assertEqual(glyphs.length, 5, "the LaTeX formula lost a glyph");
        await nextFrames(4);
        const firstStyle = getComputedStyle(glyphs[0]!);
        assertEqual(
          firstStyle.display,
          "inline-block",
          "CHTML glyph layout CSS did not apply",
        );
        assertEqual(
          firstStyle.textAlign,
          "right",
          "CHTML zero-width glyph boxes did not apply",
        );
        assertEqual(
          firstStyle.clipPath,
          "none",
          "custom CHTML glyphs are still clipped to MathJax font metrics",
        );
        const mspaces = Array.from(
          document.querySelectorAll<HTMLElement>(
            ".nota-math-block .nota-math-render mjx-mspace",
          ),
        );
        assert(
          mspaces.some(
            (space) => Number.parseFloat(getComputedStyle(space).marginRight) < 0,
          ),
          "intentional negative TeX kerning did not apply",
        );
        const boxes = glyphs.map((glyph) => glyph.getBoundingClientRect());
        for (let index = 1; index < boxes.length; index += 1) {
          assert(
            boxes[index]!.left > boxes[index - 1]!.left,
            `custom-font glyphs ${index - 1} and ${index} collapsed out of order`,
          );
        }
        const fontSize = Number.parseFloat(firstStyle.fontSize);
        const span = boxes.at(-1)!.right - boxes[0]!.left;
        assert(
          span < fontSize * 4.5,
          `custom-font LaTeX wordmark expanded to ${span}px at ${fontSize}px`,
        );
        const render = document.querySelector<HTMLElement>(
          ".nota-math-block .nota-math-render",
        );
        assert(render, "the rendered display formula is missing");
        render.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
        let shadowSheet: HTMLStyleElement | null = null;
        for (let attempt = 0; attempt < 100 && !shadowSheet; attempt += 1) {
          await nextFrames(1);
          const preview = document.querySelector<HTMLElement>(
            ".nota-math-block .nota-math-preview",
          );
          shadowSheet =
            preview?.shadowRoot?.querySelector<HTMLStyleElement>(
              'style[data-nota-mathjax="nota-mathjax-chtml"]',
            ) ?? null;
        }
        assert(
          shadowSheet?.nonce === "nota-e2e-nonce",
          `CHTML shadow style lost the page CSP nonce: ${JSON.stringify(shadowSheet?.nonce ?? null)}`,
        );
      } finally {
        clearNonce();
        applyDocTheme(null);
      }
    },
  },
  {
    name: "CHTML and CodeMirror source styles survive a real Tauri-style CSP",
    async run() {
      const frame = document.createElement("iframe");
      frame.title = "MathJax CSP regression";
      frame.style.position = "fixed";
      frame.style.left = "-10000px";
      frame.style.width = "1000px";
      frame.style.height = "700px";
      frame.src = "/csp.html";
      let status = "";
      let detail = "";
      try {
        document.body.append(frame);
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline) {
          const report =
            frame.contentDocument?.querySelector<HTMLElement>("#nota-csp-report");
          status = report?.dataset.status ?? "";
          if (status === "passed") break;
          if (status === "failed") {
            detail = report?.dataset.report ?? report?.textContent ?? "unknown failure";
            break;
          }
          await sleep(50);
        }
      } finally {
        frame.remove();
      }
      assert(
        status === "passed",
        `MathJax CSP regression failed: ${detail || status || "timeout"}`,
      );
    },
  },
  {
    name: "Windows LaTeX fence keeps CHTML styling across theme switches under a page CSP nonce",
    async run() {
      applyDocTheme(null);
      const root = document.documentElement;
      const previousPlatform = root.dataset.platform;
      root.dataset.platform = "windows";
      const clearNonce = installTestStyleNonce("nota-e2e-nonce");
      try {
        await mount("```math\n\\LaTeX\n```");
        const ibmFontTheme =
          ':root { --font-math: "DejaVu Math TeX Gyre", "Noto Sans Math", serif; }';
        const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
        pre.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
        await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10_000);
        await waitFor<HTMLElement>(
          '.nota-code-math-preview mjx-container[jax="SVG"]',
          15_000,
        );
        applyDocTheme(ibmFontTheme);
        const container = await waitFor<HTMLElement>(
          '.nota-code-math-preview mjx-container[jax="CHTML"]',
          15_000,
        );
        await nextFrames(6);
        const glyphs = Array.from(container.querySelectorAll<HTMLElement>("mjx-c"));
        assertEqual(glyphs.length, 5, "the LaTeX fence lost a glyph");
        const sheet = document.head.querySelector<HTMLStyleElement>(
          'style[data-nota-mathjax="nota-mathjax-chtml"]',
        );
        assert(
          sheet?.nonce === "nota-e2e-nonce",
          `CHTML fence style lost the page CSP nonce: ${JSON.stringify(sheet?.nonce ?? null)}`,
        );
        const style = getComputedStyle(glyphs[0]!);
        assertEqual(style.display, "inline-block", "CHTML fence layout CSS did not apply");
        assertEqual(style.textAlign, "right", "CHTML fence glyph boxes did not apply");
        assertEqual(
          style.clipPath,
          "none",
          "the LaTeX fence glyphs are still clipped to MathJax font metrics",
        );
        const mspaces = Array.from(container.querySelectorAll<HTMLElement>("mjx-mspace"));
        assert(
          mspaces.some(
            (space) => Number.parseFloat(getComputedStyle(space).marginRight) < 0,
          ),
          "the LaTeX fence did not apply its negative kerning",
        );
        const boxes = glyphs.map((glyph) => glyph.getBoundingClientRect());
        const fontSize = Number.parseFloat(style.fontSize);
        const span = boxes.at(-1)!.right - boxes[0]!.left;
        assert(
          span < fontSize * 4.5,
          `the LaTeX fence expanded to ${span}px at ${fontSize}px`,
        );
        applyDocTheme(null);
        await waitFor<HTMLElement>(
          '.nota-code-math-preview mjx-container[jax="SVG"]',
          15_000,
        );
        applyDocTheme(ibmFontTheme);
        await waitFor<HTMLElement>(
          '.nota-code-math-preview mjx-container[jax="CHTML"]',
          15_000,
        );
      } finally {
        if (previousPlatform === undefined) delete root.dataset.platform;
        else root.dataset.platform = previousPlatform;
        clearNonce();
        applyDocTheme(null);
      }
    },
  },
  {
    name: "clicking a rendered math fence enters its source editor",
    async run() {
      await mount("```math\nx^2\n```");
      const render = await waitFor<HTMLElement>(".nota-code-math-render", 10000);
      render.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      await nextFrames();
      assert(
        content === document.activeElement || content.contains(document.activeElement),
        "clicking the rendered formula did not focus its source editor",
      );
    },
  },
  {
    name: "Down from the paragraph before a math fence enters its source editor",
    async run() {
      const prose = await mount("before\n\n```math\nx^2\n```");
      editor!.restoreSelection({ anchor: 1, head: 1 });
      await nextFrames();
      press(prose, "ArrowDown");
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      await nextFrames();
      assert(
        content === document.activeElement || content.contains(document.activeElement),
        "Down did not enter the math fence from the preceding paragraph",
      );
    },
  },
  {
    name: "latex and tex fence aliases preserve their own language",
    async run() {
      for (const language of ["latex", "tex"]) {
        await mount("");
        await typeText("```" + language);
        const prose = document.querySelector<HTMLElement>(".ProseMirror");
        assert(prose, "editor is missing");
        press(prose, "Enter");
        await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
        await nextFrames();
        assert(
          serialized().startsWith("```" + language + "\n"),
          `${language} fence was rewritten: ${JSON.stringify(serialized())}`,
        );
      }
    },
  },
  {
    name: "empty code fences show a translucent language placeholder",
    async run() {
      await mount("```\n\n```");
      const field = await waitFor<HTMLInputElement>(".nota-code-lang-input");
      assertEqual(field.value, "", "empty language is rendered as a real value");
      assert(field.placeholder.length > 0, "empty language has no placeholder");
    },
  },
  {
    name: "single-line code sources have no phantom trailing line",
    async run() {
      for (const source of [
        "```js\nconst value = 42;\n```",
        "```math\n\\\\LaTeX\n```",
        "```js\r\nconst value = 42;\r\n```",
        "```math\r\n\\\\LaTeX\r\n```",
      ]) {
        await mount(source);
        const pre = await waitFor<HTMLElement>(".ProseMirror pre");
        pre.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
        await waitFor<HTMLElement>(".nota-code-cm .cm-line", 10000);
        await nextFrames();
        const lines = Array.from(
          document.querySelectorAll<HTMLElement>(".nota-code-cm .cm-line"),
        );
        assertEqual(
          lines.length,
          1,
          `single-line source rendered ${lines.length} CodeMirror lines: ${JSON.stringify(lines.map((line) => line.textContent))}`,
        );
      }
    },
  },
  {
    name: "math and latex fenced code blocks render MathJax previews",
    async run() {
      for (const language of ["math", "latex", "tex"]) {
        await mount(`\`\`\`${language}\n\\\\LaTeX\n\`\`\``);
        const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
        pre.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
        await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math .cm-content", 10000);
        const preview = await waitFor<HTMLElement>(
          ".nota-code-wrap.nota-code-math .nota-code-math-preview",
          5000,
        );
        await sleep(3000);
        assertEqual(
          preview.dataset.state,
          "ready",
          `${language} fence preview state; text=${JSON.stringify(preview.textContent)}; hidden=${preview.hidden}`,
        );
        const mathjax = preview.querySelector<HTMLElement>("mjx-container");
        assert(mathjax, `${language} fence reached ready without a MathJax tree`);
        assert(
          mathjax.querySelector("svg path"),
          `${language} fence preview has no rendered SVG paths`,
        );
      }
    },
  },
  {
    name: "a LaTeX fence shows only rendered math after the caret leaves",
    async run() {
      await mount("before\n\n```latex\n\\LaTeX\n```\n\nafter");
      const wrap = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math");
      const source = await waitFor<HTMLElement>(
        ".nota-code-wrap.nota-code-math > pre",
      );
      const rendered = await waitFor<HTMLElement>(
        ".nota-code-wrap.nota-code-math .nota-code-math-preview",
      );
      await waitFor<HTMLElement>(
        ".nota-code-wrap.nota-code-math .nota-code-math-render mjx-container",
        10_000,
      );
      await nextFrames(3);
      assert(
        !wrap.classList.contains("nota-code-math-editing"),
        "a LaTeX fence opened its source editor before focus",
      );
      assertEqual(
        getComputedStyle(source).display,
        "none",
        "the resting LaTeX block kept its source frame visible",
      );
      assert(
        getComputedStyle(rendered).display !== "none",
        "the resting LaTeX preview is not visible",
      );

      rendered.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math-editing");
      const content = await waitFor<HTMLElement>(
        ".nota-code-wrap.nota-code-math .nota-code-cm .cm-content",
        10_000,
      );
      await nextFrames(3);
      source.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      content.focus();
      await nextFrames(3);
      assert(
        getComputedStyle(source).display !== "none",
        "entering math source mode hid the source frame",
      );

      editor!.restoreSelection({ anchor: 1, head: 1 });
      await nextFrames(5);
      assert(
        !wrap.classList.contains("nota-code-math-editing"),
        "leaving the LaTeX source kept its editing frame open",
      );
      assertEqual(
        getComputedStyle(source).display,
        "none",
        "the LaTeX code block remained after the caret left",
      );
      assert(
        getComputedStyle(rendered).display !== "none",
        "rendered LaTeX disappeared after the caret left",
      );
      assert(
        rendered.querySelector("mjx-container"),
        "the rendered LaTeX preview lost its MathJax output",
      );
    },
  },
  {
    name: "Left and Up at the code block start move back to the document",
    async run() {
      for (const language of ["js", "latex", "tex", "mermaid"]) {
        const body =
          language === "js"
            ? "const x = 1;"
            : language === "mermaid"
              ? "graph TD; A[Start] --> B[End];"
              : "\\LaTeX";
        await mount(`before\n\n\`\`\`${language}\n${body}\n\`\`\``);
        const editorSelector =
          language === "mermaid" ? ".nota-diagram-cm .cm-content" : ".nota-code-cm .cm-content";
        if (language === "mermaid") {
          const preview = await waitFor<HTMLElement>(
            ".nota-diagram-preview",
            5000,
          );
          preview.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              button: 0,
            }),
          );
        } else if (language !== "js") {
          const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
          pre.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              button: 0,
            }),
          );
        }
        const content = await waitFor<HTMLElement>(editorSelector, 10000);
        const codeView = CodeMirrorView.findFromDOM(content);
        assert(codeView, `could not find the ${language} CodeMirror view`);
        const enterSourceEditor = async () => {
          if (language === "mermaid") {
            const preview = await waitFor<HTMLElement>(".nota-diagram-preview");
            preview.dispatchEvent(
              new MouseEvent("mousedown", {
                bubbles: true,
                cancelable: true,
                button: 0,
              }),
            );
          } else if (language !== "js") {
            const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
            pre.dispatchEvent(
              new MouseEvent("mousedown", {
                bubbles: true,
                cancelable: true,
                button: 0,
              }),
            );
          }
          await nextFrames();
          codeView.focus();
        };
        const focusAt = (position: number) => {
          codeView.dispatch({ selection: { anchor: position } });
          codeView.focus();
        };
        const middle = Math.min(1, Math.max(0, codeView.state.doc.length - 1));
        await enterSourceEditor();
        focusAt(middle);
        await requestNativeKey(`arrow-left-${language}-code-block-middle`);
        await nextFrames();
        assert(
          content.contains(document.activeElement),
          `Left inside the ${language} code block escaped before the source head; ` +
            `cursor=${codeView.state.selection.main.head}, active=${document.activeElement?.className}`,
        );

        focusAt(0);
        const before = serialized();

        await requestNativeKey(`arrow-left-${language}-code-block-start`);
        await nextFrames();
        assert(
          document.activeElement !== content && !content.contains(document.activeElement),
          `Left at the ${language} code block start did not leave CodeMirror`,
        );
        assertEqual(serialized(), before, `Left at the ${language} code block start changed the document`);

        await enterSourceEditor();
        focusAt(middle);
        await requestNativeKey(`arrow-up-${language}-code-block-middle`);
        await nextFrames();
        assert(
          content.contains(document.activeElement),
          `Up inside the ${language} code block escaped before the source head; ` +
            `cursor=${codeView.state.selection.main.head}, active=${document.activeElement?.className}`,
        );

        focusAt(0);
        await requestNativeKey(`arrow-up-${language}-code-block-start`);
        await nextFrames();
        assert(
          document.activeElement !== content && !content.contains(document.activeElement),
          `Up at the ${language} code block start did not leave CodeMirror`,
        );
        assertEqual(serialized(), before, `Up at the ${language} code block start changed the document`);
      }
    },
  },
  {
    name: "Right and Down at any code block end move forward to the document",
    async run() {
      for (const language of ["js", "latex", "tex", "mermaid"]) {
        const body =
          language === "js"
            ? "const x = 1;"
            : language === "mermaid"
              ? "graph TD; A[Start] --> B[End];"
              : "\\LaTeX";
        await mount(`\`\`\`${language}\n${body}\n\`\`\`\n\nafter`);
        const editorSelector =
          language === "mermaid" ? ".nota-diagram-cm .cm-content" : ".nota-code-cm .cm-content";
        if (language === "mermaid") {
          const preview = await waitFor<HTMLElement>(
            ".nota-diagram-preview",
            5000,
          );
          preview.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              button: 0,
            }),
          );
        } else if (language !== "js") {
          const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
          pre.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              button: 0,
            }),
          );
        }
        const content = await waitFor<HTMLElement>(editorSelector, 10000);
        const codeView = CodeMirrorView.findFromDOM(content);
        assert(codeView, `${language} CodeMirror view is missing`);
        const enterSourceEditor = async () => {
          if (language === "mermaid") {
            const preview = await waitFor<HTMLElement>(".nota-diagram-preview");
            preview.dispatchEvent(
              new MouseEvent("mousedown", {
                bubbles: true,
                cancelable: true,
                button: 0,
              }),
            );
          } else if (language !== "js") {
            const pre = await waitFor<HTMLElement>(".nota-code-wrap.nota-code-math > pre");
            pre.dispatchEvent(
              new MouseEvent("mousedown", {
                bubbles: true,
                cancelable: true,
                button: 0,
              }),
            );
          }
          await nextFrames();
          codeView.focus();
        };
        const focusAt = (position: number) => {
          codeView.dispatch({ selection: { anchor: position } });
          codeView.focus();
        };
        const sourceEnd = codeView.state.doc.length;
        const lastInside = Math.max(0, sourceEnd - 1);

        await enterSourceEditor();
        focusAt(lastInside);
        await requestNativeKey(`arrow-right-${language}-code-block-inside`);
        await nextFrames();
        assert(
          content.contains(document.activeElement),
          `Right inside the ${language} code block escaped before the source tail; ` +
            `cursor=${codeView.state.selection.main.head}, active=${document.activeElement?.className}`,
        );

        focusAt(sourceEnd);
        const before = serialized();
        await requestNativeKey(`arrow-right-${language}-code-block-end`);
        await nextFrames();
        assert(
          document.activeElement !== content && !content.contains(document.activeElement),
          `Right at the ${language} code block end did not leave CodeMirror`,
        );
        assertEqual(serialized(), before, `Right at the ${language} code block end changed the document`);

        await enterSourceEditor();
        focusAt(lastInside);
        await requestNativeKey(`arrow-down-${language}-code-block-inside`);
        await nextFrames();
        assert(
          content.contains(document.activeElement),
          `Down inside the ${language} code block escaped before the source tail; ` +
            `cursor=${codeView.state.selection.main.head}, active=${document.activeElement?.className}`,
        );

        focusAt(sourceEnd);
        await requestNativeKey(`arrow-down-${language}-code-block-end`);
        await nextFrames();
        assert(
          document.activeElement !== content && !content.contains(document.activeElement),
          `Down at the ${language} code block end did not leave CodeMirror`,
        );
        assertEqual(serialized(), before, `Down at the ${language} code block end changed the document`);
      }
    },
  },
  {
    name: "double-dollar formula blocks use the same four-direction exits",
    async run() {
      const prose = await mount("before\n\n$$\nE=mc^2\n$$\n\nafter");
      const selectFormula = async () => {
        editor!.focusAtStart();
        press(prose, "End");
        await nextFrames();
        await requestNativeKey(`arrow-down-into-double-dollar-${Math.random()}`);
      };

      await selectFormula();
      const content = await waitFor<HTMLElement>(".nota-math-source-shell .cm-content", 10000);
      const codeView = CodeMirrorView.findFromDOM(content);
      assert(codeView, "double-dollar formula CodeMirror view is missing");
      const before = serialized();
      const focusAt = (position: number) => {
        codeView.dispatch({ selection: { anchor: position } });
        codeView.focus();
      };
      const sourceEnd = codeView.state.doc.length;

      focusAt(0);
      await requestNativeKey("arrow-left-double-dollar-start");
      await nextFrames();
      assert(
        document.activeElement !== content && !content.contains(document.activeElement),
        "Left at the double-dollar formula start did not leave its source editor",
      );

      await selectFormula();
      await waitFor<HTMLElement>(".nota-math-source-shell .cm-content", 10000);
      focusAt(0);
      await requestNativeKey("arrow-up-double-dollar-start");
      await nextFrames();
      assert(
        document.activeElement !== content && !content.contains(document.activeElement),
        "Up at the double-dollar formula start did not leave its source editor",
      );

      await selectFormula();
      await waitFor<HTMLElement>(".nota-math-source-shell .cm-content", 10000);
      focusAt(sourceEnd);
      await requestNativeKey("arrow-right-double-dollar-end");
      await nextFrames();
      assert(
        document.activeElement !== content && !content.contains(document.activeElement),
        "Right at the double-dollar formula end did not leave its source editor",
      );

      await selectFormula();
      await waitFor<HTMLElement>(".nota-math-source-shell .cm-content", 10000);
      focusAt(sourceEnd);
      await requestNativeKey("arrow-down-double-dollar-end");
      await nextFrames();
      assert(
        document.activeElement !== content && !content.contains(document.activeElement),
        "Down at the double-dollar formula end did not leave its source editor",
      );
      assertEqual(serialized(), before, "double-dollar navigation changed the document");
    },
  },
  {
    name: "typing __1__ keeps two underscore markers and strong content",
    async run() {
      const prose = await mount("你好");
      press(prose, "End");
      await nextFrames();
      await typeText("__1__");
      await nextFrames();
      assertEqual(serialized(), "你好__1__", "typed underscore strong changed the source");
      const strong = prose.querySelector("strong");
      assert(strong && strong.textContent === "1", "typed underscore strong did not render");
      const markers = Array.from(
        prose.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        markers.length >= 4 && markers.every((text) => text === "_"),
        `underscore strong rendered wrong markers: ${JSON.stringify(markers)}`,
      );
    },
  },
  {
    name: "Enter replaces selected text with a paragraph break",
    async run() {
      await mount("a你好b");
      let view = editorView;
      assert(view, "editor view is unavailable");
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, 2, 4),
        ),
      );
      view.focus();
      await nextFrames();
      await requestNativeKey("enter-replace-selected-text");
      await nextFrames();
      assertEqual(
        serialized(),
        "a\n\nb",
        "Enter did not replace the selection with a paragraph break",
      );

      await mount("你好");
      view = editorView;
      assert(view, "editor view is unavailable");
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, 1, 3),
        ),
      );
      view.focus();
      await nextFrames();
      await requestNativeKey("enter-replace-whole-paragraph");
      await nextFrames();
      assertEqual(
        serialized(),
        "",
        "Enter did not replace a whole-paragraph selection with a break",
      );
      assertEqual(
        editorView!.state.doc.textContent,
        "",
        "selected text survived Enter",
      );
    },
  },
  {
    name: "Backspace in an empty math block deletes the block",
    async run() {
      const prose = await mount("before\n\n$$\n\n$$\n\nafter");
      editor!.focusAtStart();
      press(prose, "End");
      await nextFrames();
      await requestNativeKey("arrow-down-empty-math-block");
      const content = await waitFor<HTMLElement>(
        ".nota-math-source-shell .cm-content",
        10000,
      );
      const view = CodeMirrorView.findFromDOM(content);
      assert(view, "math block CodeMirror view is missing");
      view.dispatch({ selection: { anchor: 0 } });
      view.focus();
      await nextFrames();
      await requestNativeKey("backspace-empty-math-block");
      await nextFrames();
      assertEqual(
        document.querySelectorAll(".nota-math-block").length,
        0,
        "Backspace in an empty math block did not remove the block",
      );
      assertEqual(
        serialized(),
        "before\n\nafter",
        "deleting an empty math block changed neighbouring text",
      );
    },
  },
  {
    name: "Backspace in an empty Mermaid block deletes the block",
    async run() {
      await mount("before\n\n```mermaid\n\n```\n\nafter");
      const preview = await waitFor<HTMLElement>(".nota-diagram-preview", 5000);
      preview.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      const content = await waitFor<HTMLElement>(".nota-diagram-cm .cm-content", 10000);
      const view = CodeMirrorView.findFromDOM(content);
      assert(view, "diagram CodeMirror view is missing");
      view.dispatch({ selection: { anchor: 0 } });
      view.focus();
      await nextFrames();
      await requestNativeKey("backspace-empty-mermaid-block");
      await nextFrames();
      assertEqual(
        document.querySelectorAll(".nota-diagram").length,
        0,
        "Backspace in an empty diagram did not remove the block",
      );
      assertEqual(
        serialized(),
        "before\n\nafter",
        "deleting an empty diagram changed neighbouring text",
      );

      await mount("before\n\n```js\n\n```\n\nafter");
      const codeContent = await waitFor<HTMLElement>(
        ".nota-code-cm .cm-content",
        10000,
      );
      const codeView = CodeMirrorView.findFromDOM(codeContent);
      assert(codeView, "code block CodeMirror view is missing");
      codeView.dispatch({ selection: { anchor: 0 } });
      codeView.focus();
      await nextFrames();
      await requestNativeKey("backspace-empty-code-block");
      await nextFrames();
      assertEqual(
        document.querySelectorAll(".nota-code-wrap").length,
        0,
        "Backspace in an empty code block did not remove the block",
      );
      assertEqual(
        serialized(),
        "before\n\nafter",
        "deleting an empty code block changed neighbouring text",
      );
    },
  },
  {
    name: "math blocks enter from the paragraph below with ArrowUp and ArrowLeft",
    async run() {
      for (const [key, request] of [
        ["ArrowUp", "arrow-up-math-block-entry"],
        ["ArrowLeft", "arrow-left-math-block-entry"],
      ] as const) {
        await mount("$$\nE=mc^2\n$$\n\nbelow");
        const view = editorView;
        assert(view, "editor view is unavailable");
        const paragraphPosition = view.state.doc.child(0).nodeSize + 1;
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, paragraphPosition),
          ),
        );
        view.focus();
        await nextFrames();
        await requestNativeKey(request);
        const started = performance.now();
        let focused = false;
        while (performance.now() - started < 4000) {
          const active = document.activeElement;
          if (
            active instanceof HTMLElement &&
            active.closest(".nota-math-block") !== null
          ) {
            focused = true;
            break;
          }
          await sleep(20);
        }
        assert(
          focused,
          `${key} in the paragraph below did not focus the math block source`,
        );
        assertEqual(
          serialized(),
          "$$\nE=mc^2\n$$\n\nbelow",
          `${key} entering the math block changed the document`,
        );
      }
    },
  },
  {
    name: "Enter exits an empty code block and Mod-Enter splits adjacent blocks",
    async run() {
      await mount("```js\n\n```");
      const emptyContent = await waitFor<HTMLElement>(
        ".nota-code-cm .cm-content",
        10000,
      );
      const emptyView = CodeMirrorView.findFromDOM(emptyContent);
      assert(emptyView, "empty code block CodeMirror view is missing");
      emptyView.dispatch({ selection: { anchor: 0 } });
      emptyView.focus();
      await nextFrames();
      await requestNativeKey("enter-empty-code-block-exit");
      await nextFrames();
      assert(
        !emptyContent.contains(document.activeElement),
        "Enter in an empty code block kept focus inside CodeMirror",
      );
      assertEqual(
        editorView!.state.doc.childCount,
        2,
        "leaving an empty code block did not insert a following paragraph",
      );
      assertEqual(
        editorView!.state.doc.child(1).type.name,
        "paragraph",
        "the block after the empty code block is not a paragraph",
      );

      await mount("```js\na\n```\n```js\nb\n```");
      const firstContent = await waitFor<HTMLElement>(
        ".nota-code-cm .cm-content",
        10000,
      );
      const firstView = CodeMirrorView.findFromDOM(firstContent);
      assert(firstView, "first adjacent code block CodeMirror view is missing");
      firstView.dispatch({ selection: { anchor: firstView.state.doc.length } });
      firstView.focus();
      await nextFrames();
      const beforeChildren = editorView!.state.doc.childCount;
      press(firstContent, "Enter", { ctrlKey: true });
      await nextFrames();
      assert(
        !firstContent.contains(document.activeElement),
        "Mod-Enter kept focus inside the first adjacent code block",
      );
      assertEqual(
        editorView!.state.doc.childCount,
        beforeChildren + 1,
        "leaving adjacent code blocks did not create a paragraph between them",
      );
      assertEqual(
        editorView!.state.doc.child(1).type.name,
        "paragraph",
        "the inserted separator between adjacent code blocks is not a paragraph",
      );
      assertEqual(
        editorView!.state.doc.child(1).attrs.transient,
        true,
        "the inserted separator between adjacent code blocks is not transient",
      );
      assertEqual(
        serialized(),
        "```js\na\n```\n\n```js\nb\n```",
        "adjacent code block separation changed the Markdown",
      );
    },
  },
  {
    name: "a transient separator disappears after switching blocks",
    async run() {
      await mount("```js\na\n```\n```js\nb\n```");
      const firstContent = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      const firstView = CodeMirrorView.findFromDOM(firstContent);
      assert(firstView, "first adjacent code block CodeMirror view is missing");
      firstView.dispatch({ selection: { anchor: firstView.state.doc.length } });
      firstView.focus();
      await nextFrames();
      const beforeChildren = editorView!.state.doc.childCount;
      press(firstContent, "Enter", { ctrlKey: true });
      await nextFrames();
      assertEqual(
        editorView!.state.doc.childCount,
        beforeChildren + 1,
        "Mod-Enter did not create the transient separator",
      );
      const prose = await waitFor<HTMLElement>(".ProseMirror");
      press(prose, "ArrowDown", { code: "ArrowDown" });
      await nextFrames(4);
      assertEqual(
        editorView!.state.doc.childCount,
        beforeChildren,
        "the transient separator survived switching to the next code block",
      );
      assertEqual(
        editorView!.state.doc.child(1).type.name,
        "code_block",
        "the second code block did not move back after separator removal",
      );
    },
  },
  {
    name: "typing into a transient separator commits the paragraph",
    async run() {
      await mount("```js\na\n```\n```js\nb\n```");
      const firstContent = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      const firstView = CodeMirrorView.findFromDOM(firstContent);
      assert(firstView, "first adjacent code block CodeMirror view is missing");
      firstView.dispatch({ selection: { anchor: firstView.state.doc.length } });
      firstView.focus();
      await nextFrames();
      press(firstContent, "Enter", { ctrlKey: true });
      await nextFrames();
      await typeText("note");
      assertEqual(
        editorView!.state.doc.child(1).attrs.transient,
        false,
        "typing did not commit the transient separator",
      );
      assertEqual(
        serialized(),
        "```js\na\n```\n\nnote\n\n```js\nb\n```",
        "committed separator did not serialize as a real paragraph",
      );
      const prose = await waitFor<HTMLElement>(".ProseMirror");
      press(prose, "ArrowDown", { code: "ArrowDown" });
      await nextFrames(4);
      assertEqual(
        editorView!.state.doc.child(1).type.name,
        "paragraph",
        "typed paragraph disappeared after moving to the next block",
      );
    },
  },
  {
    name: "underscore strong and emphasis keep underscore source markers",
    async run() {
      const prose = await mount("__bold__ and _italic_");
      await nextFrames();
      const markers = Array.from(
        prose.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        markers.length > 0,
        "underscore marks did not render source markers",
      );
      assert(
        markers.every((text) => text.length > 0 && /^_+$/.test(text)),
        `underscore markers were normalized: ${JSON.stringify(markers)}`,
      );
      assertEqual(
        serialized(),
        "__bold__ and _italic_",
        "underscore delimiters were rewritten",
      );
    },
  },
  {
    name: "LaTeX suggestions consume vertical arrows in a math block",
    async run() {
      const prose = await mount("before\n\n$$\nx\n$$");
      editor!.focusAtStart();
      press(prose, "End");
      await nextFrames();
      await requestNativeKey("arrow-down-into-math-suggestions");
      const content = await waitFor<HTMLElement>(
        ".nota-math-source-shell .cm-content",
        10000,
      );
      const view = CodeMirrorView.findFromDOM(content);
      assert(view, "math fence CodeMirror view is missing");
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: "\\f" },
        selection: { anchor: 2 },
      });
      view.focus();
      await nextFrames();
      await sleep(250);
      const suggestions = document.querySelector<HTMLElement>(".nota-math-suggest");
      assert(
        suggestions,
        `LaTeX suggestion root is missing; editor=${view.state.doc.toString()} ` +
          `mathHtml=${document.querySelector(".nota-math")?.outerHTML ?? "none"}`,
      );
      assert(!suggestions.hidden, "LaTeX suggestion root stayed hidden");
      const before = content.getAttribute("aria-activedescendant");
      const beforeDoc = serialized();

      assert(!press(content, "ArrowDown"), "ArrowDown was not consumed by LaTeX suggestions");
      await nextFrames();
      const afterDown = content.getAttribute("aria-activedescendant");
      assertEqual(document.activeElement, content, "ArrowDown moved focus out of the formula");
      assert(afterDown !== before, "ArrowDown did not move the LaTeX selection");

      assert(!press(content, "ArrowUp"), "ArrowUp was not consumed by LaTeX suggestions");
      await nextFrames();
      assertEqual(document.activeElement, content, "ArrowUp moved focus out of the formula");
      assertEqual(serialized(), beforeDoc, "vertical navigation changed the formula source");
    },
  },
  {
    name: "the LaTeX limits suggestion renders an operator example",
    async run() {
      const prose = await mount("before\n\n$$\nx\n$$");
      editor!.focusAtStart();
      press(prose, "End");
      await nextFrames();
      await requestNativeKey("arrow-down-into-math-suggestions-for-limits");
      const content = await waitFor<HTMLElement>(
        ".nota-math-source-shell .cm-content",
        10000,
      );
      const view = CodeMirrorView.findFromDOM(content);
      assert(view, "math fence CodeMirror view is missing");
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: "\\li" },
        selection: { anchor: 3 },
      });
      view.focus();
      await nextFrames();
      await sleep(250);
      const popup = await waitFor<HTMLElement>(".nota-math-suggest");
      assert(!popup.hidden, "LaTeX suggestion root stayed hidden");
      const row = Array.from(
        popup.querySelectorAll<HTMLElement>(".nota-math-suggest-item"),
      ).find(
        (item) =>
          item.querySelector(".nota-math-suggest-name")?.textContent ===
          "\\limits",
      );
      assert(row, "the \\limits suggestion is missing");
      await sleep(120);
      const sample = row.querySelector<HTMLElement>(
        ".nota-math-suggest-sample",
      );
      assert(sample, "the \\limits suggestion has no preview");
      assert(
        sample.querySelector("mjx-container") !== null,
        `the \\limits preview did not render: ${sample.innerHTML}`,
      );
      assertEqual(
        sample.querySelector(".nota-math-error-message")?.textContent ?? "",
        "",
        "the \\limits preview rendered a MathJax error",
      );
      assertEqual(
        sample.querySelector('[data-mjx-error]')?.textContent ?? "",
        "",
        "the \\limits preview contains a MathJax error node",
      );
    },
  },
  {
    name: "Mermaid labels use the document font without clipping theme colors",
    async run() {
      document.documentElement.style.setProperty(
        "--font-doc",
        '"Noto Serif", "Times New Roman", serif',
      );
      await mount(
        [
          "```mermaid",
          "flowchart TD",
          "  A[Choose Your Markdown Editor] --> B{Which}",
          "  B -->|Nota| C[$0.00]",
          "  B -->|Typora| D[$14.99]",
          "```",
        ].join("\n"),
      );
      const svg = await waitFor<SVGSVGElement>(
        '.nota-diagram-preview[data-state="ok"] svg',
        15000,
      );
      for (const label of ["Nota", "Typora", "$0.00", "$14.99"]) {
        assert(
          (svg.textContent ?? "").includes(label),
          `Mermaid SVG lost label text ${JSON.stringify(label)}`,
        );
      }
      const visibleLabel = Array.from(
        svg.querySelectorAll<SVGTextElement>(".node text, .edgeLabel text"),
      ).find(
        (element) =>
          element.textContent?.replace(/\s+/g, "") === "ChooseYourMarkdownEditor",
      );
      assert(
        visibleLabel,
        `Mermaid did not render the themed SVG label: ` +
          `${svg.querySelector(".node")?.outerHTML.slice(0, 1800) ?? "no node"}`,
      );
      assert(
        getComputedStyle(visibleLabel).fontFamily.includes("Noto Serif"),
        `Mermaid ignored the document font: ${getComputedStyle(visibleLabel).fontFamily}`,
      );
      document.documentElement.style.removeProperty("--font-doc");
    },
  },
  {
    name: "Mermaid long-arrow edge labels retain Yes and No text",
    async run() {
      await mount(
        [
          "```mermaid",
          "flowchart TD",
          "  A[Start] --> B{Condition?}",
          "  B -- Yes --> C[Action 1]",
          "  B -- No --> D[Action 2]",
          "  C --> E[End]",
          "  D --> E",
          "```",
        ].join("\n"),
      );
      const svg = await waitFor<SVGSVGElement>(
        '.nota-diagram-preview[data-state="ok"] svg',
        15000,
      );
      for (const label of ["Start", "Condition?", "Yes", "No", "Action 1", "Action 2", "End"]) {
        assert(
          (svg.textContent ?? "").includes(label),
          `Mermaid long-arrow SVG lost label ${JSON.stringify(label)}: ${svg.innerHTML}`,
        );
      }
      const edgeLabels = Array.from(svg.querySelectorAll<SVGGElement>("g.edgeLabel"));
      assertEqual(
        edgeLabels.filter((label) => /Yes|No/.test(label.textContent ?? "")).length,
        2,
        "Mermaid did not render two edge label groups",
      );
      for (const label of edgeLabels) {
        const text = label.querySelector<HTMLElement>("span, div, text");
        assert(text, "Mermaid edge label has no text element");
        const style = getComputedStyle(text);
        assert(style.visibility !== "hidden", "Mermaid edge label is hidden");
        assert(style.opacity !== "0", "Mermaid edge label is transparent");
        assert(style.color !== "rgba(0, 0, 0, 0)", "Mermaid edge label text is transparent");
        const rect = label.getBoundingClientRect();
        assert(
          rect.width > 0 && rect.height > 0,
          `Mermaid edge label collapsed to ${rect.width}x${rect.height}`,
        );
        const svgRect = svg.getBoundingClientRect();
        assert(
          rect.right > svgRect.left &&
            rect.left < svgRect.right &&
            rect.bottom > svgRect.top &&
            rect.top < svgRect.bottom,
          `Mermaid edge label lies outside the visible SVG: label=${JSON.stringify({
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          })} svg=${JSON.stringify({
            left: svgRect.left,
            top: svgRect.top,
            right: svgRect.right,
            bottom: svgRect.bottom,
          })}`,
        );
      }
    },
  },
  {
    name: "Mermaid scales wide diagrams into the preview width",
    async run() {
      const prose = await mount(
        "```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```",
      );
      prose.closest<HTMLElement>(".milkdown")?.style.setProperty("--content-width", "360px");
      const svg = await waitFor<SVGSVGElement>(
        '.nota-diagram-preview[data-state="ok"] svg',
        15000,
      );
      await nextFrames(3);
      const block = svg.closest<HTMLElement>(".nota-diagram");
      assert(block, "diagram block wrapper is missing");
      assert(
        block.getBoundingClientRect().width > 600,
        `diagram was constrained to the prose measure: ${block.getBoundingClientRect().width}px`,
      );
      const preview = svg.closest<HTMLElement>(".nota-diagram-preview");
      assert(preview, "diagram preview frame is missing");
      const previewStyle = getComputedStyle(preview);
      const availableWidth =
        preview.clientWidth -
        (Number.parseFloat(previewStyle.paddingLeft) || 0) -
        (Number.parseFloat(previewStyle.paddingRight) || 0);
      const svgRect = svg.getBoundingClientRect();
      const previewRect = preview.getBoundingClientRect();
      assert(
        svgRect.width <= availableWidth + 1,
        `diagram SVG is clipped horizontally: svg=${svgRect.width}, available=${availableWidth}`,
      );
      assert(
        svgRect.left >= previewRect.left && svgRect.right <= previewRect.right + 1,
        "diagram SVG extends outside its preview frame",
      );
    },
  },
  {
    name: "Adwaita Mermaid nodes keep separate fill, border and text colors",
    async run() {
      applyDocTheme(adwaitaThemeCss);
      await mount(
        "```mermaid\nflowchart TD\n  A[Start] --> B{Condition?}\n  B -- Yes --> C[Action]\n```",
      );
      const svg = await waitFor<SVGSVGElement>(
        '.nota-diagram-preview[data-state="ok"] svg',
        15000,
      );
      await nextFrames(3);
      const shape = svg.querySelector<SVGElement>(".node rect, .node polygon, .node path");
      const label = svg.querySelector<SVGTextElement>(".node text, .node tspan, .node foreignObject");
      assert(shape, "Mermaid node shape is missing");
      assert(
        label,
        `Mermaid node label is missing: ${svg.querySelector(".node")?.outerHTML ?? svg.outerHTML}`,
      );
      const fill = getComputedStyle(shape).fill;
      const stroke = getComputedStyle(shape).stroke;
      const textFill = getComputedStyle(label).fill;
      assert(
        fill !== "rgb(0, 0, 0)" && fill !== "none",
        `Adwaita node fill collapsed to black/none: fill=${fill} stroke=${stroke} text=${textFill}`,
      );
      assert(
        textFill !== fill,
        `Adwaita node text and fill are the same color: fill=${fill} text=${textFill}`,
      );
      applyDocTheme(null);
    },
  },
  {
    name: "Mermaid scales a tall diagram to show the complete graph",
    async run() {
      await mount(
        [
          "```mermaid",
          "flowchart TD",
          "  A[Start] --> B{Condition?}",
          "  B -- Yes --> C[Action 1]",
          "  B -- No --> D[Action 2]",
          "  C --> E[More work]",
          "  D --> F[More checks]",
          "  E --> G[Final action]",
          "  F --> G",
          "  G --> H[End]",
          "```",
        ].join("\n"),
      );
      const svg = await waitFor<SVGSVGElement>(
        '.nota-diagram-preview[data-state="ok"] svg',
        15000,
      );
      await nextFrames(3);
      const preview = svg.closest<HTMLElement>(".nota-diagram-preview");
      assert(preview, "diagram preview frame is missing");
      const style = getComputedStyle(preview);
      const availableHeight =
        preview.clientHeight -
        (Number.parseFloat(style.paddingTop) || 0) -
        (Number.parseFloat(style.paddingBottom) || 0);
      const svgRect = svg.getBoundingClientRect();
      const previewRect = preview.getBoundingClientRect();
      assert(
        svgRect.height <= availableHeight + 1,
        `tall diagram still extends below the frame: svg=${svgRect.height}, available=${availableHeight}`,
      );
      assert(
        svgRect.top >= previewRect.top && svgRect.bottom <= previewRect.bottom + 1,
        "tall diagram is vertically clipped by the preview frame",
      );
      assert(
        preview.scrollHeight <= preview.clientHeight + 1,
        `tall diagram still needs an inner vertical scrollbar: ${preview.scrollHeight} > ${preview.clientHeight}`,
      );
    },
  },
  {
    name: "Typora regression: failed images show an inline warning",
    async run() {
      await mount("![bad-image](data:image/png;base64,not-an-image)");
      const warning = await waitFor<HTMLElement>(".nota-media-error:not([hidden])");
      assert(
        warning.textContent?.includes("data:image/png"),
        `image failure warning did not identify the source: ${warning.textContent}`,
      );
      assertEqual(serialized(), "![bad-image](data:image/png;base64,not-an-image)", "warning changed Markdown");
    },
  },
  {
    name: "Typora regression: HTML containing only an image enters the Markdown image model",
    async run() {
      const image =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8WQAAAAASUVORK5CYII=";
      await mount(`<img src="${image}" alt="html-image" title="HTML" />`);
      const rendered = await waitFor<HTMLImageElement>(".nota-image img");
      assertEqual(rendered.getAttribute("alt"), "html-image", "HTML image alt changed");
      assertEqual(
        serialized(),
        `![html-image](${image} "HTML")`,
        "HTML-only image did not use the Markdown image model",
      );
    },
  },
  {
    name: "HTML image dimensions survive the image model",
    async run() {
      const svg =
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1254\" height=\"1254\" viewBox=\"0 0 1254 1254\"><rect width=\"1254\" height=\"1254\" fill=\"red\"/></svg>";
      const image =
        `data:image/svg+xml;base64,${btoa(svg)}`;
      await mount(`<p align="center"><img src="${image}" alt="sized" width="92" /></p>`);
      const rendered = await waitFor<HTMLImageElement>(".nota-image img");
      assertEqual(rendered.getAttribute("width"), "92", "HTML image width was discarded");
      const wrapper = rendered.closest<HTMLElement>(".nota-image");
      const editorBox = document.querySelector<HTMLElement>(".ProseMirror")?.getBoundingClientRect();
      const wrapperBox = wrapper?.getBoundingClientRect();
      assert(
        editorBox &&
          wrapperBox &&
          Math.abs(
            wrapperBox.left + wrapperBox.width / 2 -
              (editorBox.left + editorBox.width / 2),
          ) <= 2,
        "standalone images are not centered in the document column: " +
          `editor=${JSON.stringify(editorBox?.toJSON())}, ` +
          `wrapper=${JSON.stringify(wrapperBox?.toJSON())}, ` +
          `display=${wrapper ? getComputedStyle(wrapper).display : "missing"}, ` +
          `margin=${wrapper ? getComputedStyle(wrapper).marginInline : "missing"}`,
      );
      const box = rendered.getBoundingClientRect();
      assert(
        Math.abs(box.width - 92) <= 1 && Math.abs(box.height - 92) <= 1,
        `sized HTML image rendered at ${box.width.toFixed(1)}x${box.height.toFixed(1)}`,
      );
      assert(
        serialized().includes('width="92"'),
        "saving the sized image discarded its width",
      );
    },
  },
  {
    name: "URL-escaped local images retry the decoded path",
    async run() {
      imagePreviewReads.length = 0;
      const source = "/tmp/nota%20preview.png";
      await mount(`![encoded](${source})`);
      const rendered = await waitFor<HTMLImageElement>(".nota-image img");
      await sleep(50);
      assertEqual(
        rendered.getAttribute("src"),
        imagePreviewDataUrl,
        "decoded image path was not rendered",
      );
      assertEqual(
        JSON.stringify(imagePreviewReads),
        JSON.stringify([source, "/tmp/nota preview.png"]),
        "preview did not retry the decoded path after the original failed",
      );
      assertEqual(
        serialized(),
        `![encoded](${source})`,
        "preview fallback changed the Markdown source",
      );
    },
  },
  {
    name: "Typora regression: typing an auto-paired image destination creates an image node",
    async run() {
      await mount("", {
        autoPair: true,
        keyboardExperience: true,
      });
      await typeText("![图片](/home/lqy/图片/头像.jpg");
      await sleep(340);
      await waitFor<HTMLElement>(".nota-image");
      assertEqual(
        serialized(),
        "![图片](/home/lqy/图片/头像.jpg)",
        "image Markdown source changed during conversion",
      );
      assertEqual(
        document.querySelector(".nota-explicit-link-draft-label"),
        null,
        "image syntax was mistaken for a link draft",
      );
    },
  },
  {
    name: "Typora regression: an invalid image source leaves image mode without a stale warning",
    async run() {
      await mount(
        "![pixel](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8WQAAAAASUVORK5CYII=)",
      );
      const image = await waitFor<HTMLImageElement>(".nota-image img");
      image.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      const source = await waitFor<HTMLTextAreaElement>(".nota-image.is-selected .nota-image-source");
      const invalid = "!public-relations/images/头像.jpg)";
      source.value = invalid;
      source.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: ")",
        }),
      );
      await nextFrames(3);
      assertEqual(image.hidden, true, "invalid source kept the old image visible");
      assertEqual(
        document.querySelector<HTMLElement>(".nota-media-error")?.hidden,
        true,
        "invalid source kept the old image warning",
      );

      source.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await nextFrames(4);
      assertEqual(
        serialized(),
        invalid,
        "invalid image source was rewritten instead of returning to text",
      );
      assertEqual(
        document.querySelector(".nota-image"),
        null,
        "invalid image source remained an image node",
      );
      assertEqual(
        document.querySelector(".nota-media-error"),
        null,
        "invalid image source left a stale warning node",
      );
    },
  },
  {
    name: "image-only clipboard HTML enters the image placement path",
    async run() {
      const candidate = imageOnlyFromClipboardHtml(
        '<p><img src="blob:http://localhost:5273/image-id" alt="capture"></p>',
      );
      assertEqual(candidate?.src, "blob:http://localhost:5273/image-id", "clipboard image source");
      assertEqual(candidate?.alt, "capture", "clipboard image alt text");
      const fileCandidate = imageOnlyFromClipboardHtml(
        '<img src="file:///home/user/%E7%B2%98%E8%B4%B4%E7%9A%84%E5%9B%BE%E5%83%8F.png" alt="/home/user/粘贴的图像.png">',
      );
      assertEqual(
        fileCandidate?.src,
        "file:///home/user/%E7%B2%98%E8%B4%B4%E7%9A%84%E5%9B%BE%E5%83%8F.png",
        "file URL clipboard image source",
      );
      assertEqual(
        imageOnlyFromClipboardHtml(
          '<p><img src="blob:http://localhost:5273/image-id">caption</p>',
        ),
        null,
        "HTML with visible text must keep the normal rich paste path",
      );
    },
  },
  {
    name: "selected image has a direct delete control",
    async run() {
      await mount(
        "![pixel](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8WQAAAAASUVORK5CYII=)",
      );
      const image = await waitFor<HTMLImageElement>(".nota-image img");
      image.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
      );
      await nextFrames();
      const remove = await waitFor<HTMLButtonElement>(".nota-image.is-selected .nota-media-delete");
      remove.click();
      await nextFrames();
      assertEqual(serialized(), "", "delete button did not remove the image node");
    },
  },
  {
    name: "leaving inline math inside link text keeps following text linked",
    async run() {
      await mount("[$x$](https://example.com)");
      const input = await openInlineMath();
      press(input, "ArrowRight");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "[$x$Z](https://example.com)",
        "text after the formula escaped its enclosing link",
      );
    },
  },
  {
    name: "right at the end of adjacent inline math stops between formulas",
    async run() {
      await mount("$a$\\(b\\)");
      const input = await openInlineMath();
      press(input, "ArrowRight");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "$a$Z\\(b\\)",
        "leaving the first formula skipped or entered the adjacent formula",
      );
    },
  },
  {
    name: "Home exits an inline formula and reaches the paragraph content start",
    async run() {
      const prose = await mount("**$x$**");
      const input = await openInlineMath();
      press(input, "ArrowRight");
      await nextFrames();
      press(prose, "Home");
      await nextFrames();
      editor!.insertAtCursorPlace("Z");
      await nextFrames();
      assertEqual(
        serialized(),
        "**Z$x$**",
        "Home stopped at the formula instead of the paragraph content start",
      );
    },
  },
  {
    name: "Backspace at a heading content start returns it to a paragraph",
    async run() {
      const prose = await mount("### 标题");
      press(prose, "Backspace");
      await nextFrames();
      await typeText("Z");
      assertEqual(serialized(), "Z标题", "the heading marker was not removed in one step");
    },
  },
  {
    name: "Space at a quote open head removes every quote layer",
    async run() {
      const prose = await mount("> > 引用");
      press(prose, " ");
      await nextFrames();
      await typeText("Z");
      assertEqual(serialized(), "Z引用", "quote layers remained, or the space leaked into text");
    },
  },
  {
    name: "Typing a quote prefix and space creates a blockquote",
    async run() {
      const prose = await mount("");
      await typeText(">");
      press(prose, " ");
      await nextFrames();
      await typeText("quote");
      assertEqual(serialized(), "> quote", "the quote prefix did not create a blockquote");
    },
  },
  {
    name: "Enter commits a pending heading prefix and starts the next paragraph",
    async run() {
      const prose = await mount("");
      await typeText("# 标题");
      press(prose, "Enter");
      await nextFrames();
      await typeText("next");
      assertEqual(
        serialized(),
        "# 标题\n\nnext",
        "pending heading did not commit on Enter or swallowed the following paragraph",
      );
    },
  },
  {
    name: "One space after a plain heading marker is preserved exactly once",
    async run() {
      const prose = await mount("");
      await typeText("#");
      await requestNativeKey("space");
      assertEqual(serialized(), "# ", "the first space was not preserved once");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "#", "one Backspace removed more than the heading space");
      assertEqual(
        prose.textContent,
        "#",
        "the editor view and serialized Markdown disagree after Backspace",
      );
    },
  },
  {
    name: "Empty pending heading does not inherit a previous strong mark",
    async run() {
      await mount("");
      await typeText("#");
      await requestNativeKey("space");
      await typeText("int");
      assertEqual(serialized(), "# int", "the pending heading title was not inserted as plain text");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "# in", "the first Backspace removed more than one title character");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "# i", "the second Backspace removed more than one title character");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "# ", "deleting the heading title removed the prefix");
      const clearedMarks = editorView?.state.storedMarks?.map((mark) => mark.type.name) ?? [];
      await requestNativeKey("text-i");
      await requestNativeKey("text-n");
      await requestNativeKey("text-t");
      assertEqual(
        serialized(),
        "# int",
        `retyping a cleared heading inherited a ghost strong mark: ` +
          `stored=${JSON.stringify(clearedMarks)}, ` +
          `doc=${JSON.stringify(editorView?.state.doc.toJSON())}, ` +
          `selection=${JSON.stringify(editor?.selectionRange())}`,
      );
    },
  },
  {
    name: "Backspace removes one heading space even when several were typed",
    async run() {
      await mount("");
      await typeText("#");
      await requestNativeKey("space");
      await requestNativeKey("space");
      await requestNativeKey("space");
      assertEqual(serialized(), "#   ", "multiple heading spaces were not preserved");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "#  ", "Backspace removed more than one heading space");
    },
  },
  {
    name: "Backspace removes one hash at a time before heading text",
    async run() {
      const prose = await mount("");
      await typeText("###");
      assertEqual(serialized(), "###", "multiple hashes were not preserved");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "##", "Backspace removed the whole hash prefix");
      await typeText(" ");
      assertEqual(serialized(), "## ", "Space was not inserted once into the pending heading");
      await requestNativeKey("backspace");
      assertEqual(serialized(), "##", "Backspace removed the hash along with the heading space");
      assertEqual(prose.textContent, "##", "the editor DOM and Markdown disagree");
    },
  },
  {
    name: "Inline math delimiters share the prose line box",
    async run() {
      const fontProperties = [
        "fontFamily",
        "fontSize",
        "fontStyle",
        "fontWeight",
        "fontStretch",
        "fontVariant",
        "lineHeight",
      ] as const;

      for (const markdown of [
        "$\\LaTeX$ price",
        "$ $ price",
        "# $\\LaTeX$ price",
        "**a$\\LaTeX$b**",
      ]) {
        await mount(markdown);
        await sleep(220);
        await openInlineMath();

        const paragraph = document.querySelector<HTMLElement>(
          ".ProseMirror :is(p, h1, strong):has(.nota-math-inline)",
        );
        assert(paragraph, `${markdown}: formula owner was not found`);

        const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
        let proseText: Text | null = null;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest(".nota-math-inline")) continue;
          const index = node.textContent?.search(/[bp]/) ?? -1;
          if (index >= 0) {
            proseText = node as Text;
            break;
          }
        }
        assert(proseText, `${markdown}: prose text was not found`);
        const text = proseText.textContent!;
        const range = document.createRange();
        range.setStart(proseText, text.search(/[bp]/));
        range.setEnd(proseText, text.search(/[bp]/) + 1);
        const literalRect = range.getBoundingClientRect();

        const delimiters = [
          ...document.querySelectorAll<HTMLElement>(
            ".nota-math-inline.nota-math-editing .nota-math-delim",
          ),
        ];
        assertEqual(delimiters.length, 2, `${markdown}: formula delimiters disappeared`);
        const delimiterStyle = getComputedStyle(delimiters[0]!);
        for (const delimiter of delimiters) {
          const rect = delimiter.getBoundingClientRect();
          assert(
            Math.abs(literalRect.height - rect.height) <= 1,
            `${markdown}: delimiters use a different height (${literalRect.height}px vs ${rect.height}px)`,
          );
          assert(
            Math.abs(literalRect.top - rect.top) <= 1 &&
              Math.abs(literalRect.bottom - rect.bottom) <= 1,
            `${markdown}: delimiters use a different baseline`,
          );
        }

        const source = await waitFor<HTMLInputElement>(
          ".nota-math-inline .nota-math-source",
        );
        const sourceStyle = getComputedStyle(source);
        for (const property of fontProperties) {
          assertEqual(
            sourceStyle[property],
            delimiterStyle[property],
            `${markdown}: source and delimiter ${property} differ`,
          );
        }
      }
    },
  },
  {
    name: "trailing backslash stays compact before the closing dollar",
    async run() {
      await mount("$x$");
      const input = await openInlineMath();
      input.value = "x\\";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "\\" }));
      await nextFrames();

      const root = await waitFor<HTMLElement>(".nota-math-inline");
      const closing = await waitFor<HTMLElement>(".nota-math-delim-close");
      const inputBox = await waitFor<HTMLElement>(".nota-math-inline .nota-math-source");
      const sourceRight = inputBox.getBoundingClientRect().right;
      const closingLeft = closing.getBoundingClientRect().left;
      assert(root.classList.contains("nota-math-trailing-backslash"), "trailing-backslash state was not applied");
      assertEqual(input.value, "x\\", "the source input gained a display-only byte");
      assertEqual(closing.textContent, "$", "the closing delimiter changed text");
      assert(
        closingLeft - sourceRight < 1.5,
        `visual gap remains before closing dollar: ${closingLeft - sourceRight}px`,
      );
      assertEqual(
        [...editor!.getMarkdown()].filter((character) => character === "\\").length,
        1,
        "the display gap changed the serialized source",
      );
    },
  },
  {
    name: "LaTeX typography keeps inline dollar-source-dollar tightly packed",
    async run() {
      applyDocTheme(`
        html { font-size: 11pt; }
        body { line-height: 1.38; }
        #write {
          text-align: justify;
          line-break: auto;
          overflow-wrap: break-word;
          hyphens: auto;
        }
        p { margin: 0; text-indent: 1.55em; }
        #write :is(p):lang(zh) { line-height: 1.68; line-break: strict; }
      `);
      const previousMathFont = document.body.style.getPropertyValue("--font-math");
      const previousLetterSpacing = document.body.style.letterSpacing;
      const previousWordSpacing = document.body.style.wordSpacing;
      const previousLineHeight = document.body.style.lineHeight;
      document.body.style.setProperty("--font-math", "monospace");
      document.body.style.letterSpacing = "0.12em";
      document.body.style.wordSpacing = "0.2em";
      document.body.style.lineHeight = "2";
      try {
        await mount("$\\sum_{1}^{2}\\LaTeX$");
        await openInlineMath();
        await nextFrames();
        const panel = await waitFor<HTMLElement>(".nota-math-inline .nota-math-panel");
        const delimiters = [...panel.querySelectorAll<HTMLElement>(".nota-math-delim")];
        const input = await waitFor<HTMLInputElement>(".nota-math-inline .nota-math-source");
        const ruler = await waitFor<HTMLElement>(".nota-math-inline .nota-math-ruler");
        const preview = await waitFor<HTMLElement>(
          "body > .nota-math-preview.nota-math-preview-floating.nota-math-preview-visible",
        );
        const previewMath = preview.shadowRoot?.querySelector<HTMLElement>("mjx-container");
        assert(previewMath, "inline MathJax preview has no rendered tree");
        const previewMathBox = previewMath.getBoundingClientRect();
        assert(
          previewMathBox.width > previewMathBox.height,
          `inline LaTeX preview collapsed into a wrapped column: ${previewMathBox.width.toFixed(1)}x${previewMathBox.height.toFixed(1)}`,
        );
        const surface = preview.shadowRoot?.querySelector<HTMLElement>(
          "[data-nota-mathjax-surface]",
        );
        assert(surface, "inline MathJax preview has no isolated surface");
        const surfaceStyle = getComputedStyle(surface);
        assertEqual(surfaceStyle.letterSpacing, "normal", "MathJax preview inherited letter spacing");
        assert(
          surfaceStyle.wordSpacing === "normal" || surfaceStyle.wordSpacing === "0px",
          `MathJax preview inherited word spacing: ${surfaceStyle.wordSpacing}`,
        );
        assert(preview.getBoundingClientRect().width > 0, "inline LaTeX preview has no visible width");
        assertEqual(delimiters.length, 2, "inline formula did not expose two delimiters");
        const left = delimiters[0]!.getBoundingClientRect();
        const right = delimiters[1]!.getBoundingClientRect();
        const source = input.getBoundingClientRect();
        const leftGap = source.left - left.right;
        const rightGap = right.left - source.right;
        assert(
          leftGap < 1.5 && rightGap < 1.5,
          `inline formula has a layout gap: left=${leftGap.toFixed(2)}px right=${rightGap.toFixed(2)}px ` +
            `source=${source.width.toFixed(2)}px`,
        );
        const rulerWidth = ruler.getBoundingClientRect().width;
        assert(
          Math.abs(source.width - rulerWidth) < 2,
          `source input width ${source.width.toFixed(2)}px drifted from its ruler ${rulerWidth.toFixed(2)}px`,
        );
        input.value = "\\LaTeX";
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "\\LaTeX" }));
        await nextFrames(3);
        const logoBox = previewMath.getBoundingClientRect();
        assert(
          logoBox.width < 100,
          `the \\LaTeX logo still spreads across ${logoBox.width.toFixed(1)}px`,
        );
        assert(
          logoBox.height < 40,
          `the \\LaTeX logo still occupies ${logoBox.height.toFixed(1)}px of height`,
        );
        input.value = "";
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
        await nextFrames();
        const emptySource = input.getBoundingClientRect();
        const emptyRight = delimiters[1]!.getBoundingClientRect();
        const emptyRightGap = emptyRight.left - emptySource.right;
        assert(emptySource.width <= 2, `empty source retained a blank slot: ${emptySource.width.toFixed(2)}px`);
        assert(
          emptyRightGap < 1.5,
          `empty formula retained a gap before closing dollar: ${emptyRightGap.toFixed(2)}px`,
        );
      } finally {
        applyDocTheme(null);
        document.body.style.setProperty("--font-math", previousMathFont);
        document.body.style.letterSpacing = previousLetterSpacing;
        document.body.style.wordSpacing = previousWordSpacing;
        document.body.style.lineHeight = previousLineHeight;
      }
    },
  },
  {
    name: "source mode does not paint an active-line strip",
    async run() {
      editor?.destroy();
      editor = null;
      editorHost.replaceChildren();
      const pane = document.createElement("div");
      pane.className = "editor-pane editor-pane-source";
      const root = document.createElement("div");
      root.className = "editor-mount";
      pane.append(root);
      editorHost.append(pane);
      const source = createSourceEditor({ root, initialMarkdown: "" });
      try {
        source.focusAtStart();
        await nextFrames(3);
        const line = await waitFor<HTMLElement>(".cm-line");
        const content = await waitFor<HTMLElement>(".cm-content");
        const placeholder = await waitFor<HTMLElement>(".cm-placeholder");
        const nativeCaret = getComputedStyle(content).caretColor;
        assert(
          nativeCaret === "transparent" ||
            /^rgba\([^)]*,\s*0\)$/.test(nativeCaret),
          `source mode keeps a second native caret: ${nativeCaret}`,
        );
        assertEqual(
          getComputedStyle(
            await waitFor<HTMLElement>(".cm-cursor"),
          ).visibility,
          "hidden",
          "source mode keeps the CodeMirror caret visible beside the shared caret: " +
            JSON.stringify({
              editor: content.closest(".cm-editor")?.className ?? "",
              cursor:
                document.querySelector<HTMLElement>(".cm-cursor")?.outerHTML ??
                "",
            }),
        );
        const lineBox = line.getBoundingClientRect();
        const placeholderBox = placeholder.getBoundingClientRect();
        assert(lineBox.height >= placeholderBox.height, `empty source line collapsed: ${lineBox.height}px`);
        const activeLine = await waitFor<HTMLElement>(
          ".cm-line.cm-activeLine",
        );
        const activeStyle = getComputedStyle(activeLine);
        assert(
          activeStyle.backgroundColor === "rgba(0, 0, 0, 0)" ||
            activeStyle.backgroundColor === "transparent",
          `empty source mode paints the active line: ${activeStyle.backgroundColor}`,
        );
        const contentStyle = getComputedStyle(content);
        assert(
          parseFloat(contentStyle.paddingTop) >= 40,
          `source mode lost its top paper margin: ${contentStyle.paddingTop}`,
        );
        const editorStyle = getComputedStyle(content.closest<HTMLElement>(".cm-editor")!);
        assert(
          editorStyle.outlineStyle === "none" || editorStyle.outlineWidth === "0px",
          `source mode paints a focus frame: ${editorStyle.outlineStyle} ${editorStyle.outlineWidth}`,
        );
        assertEqual(
          activeStyle.borderBottomWidth,
          "0px",
          "empty source active line has a border",
        );
        assertEqual(
          activeStyle.boxShadow,
          "none",
          "empty source active line has a shadow",
        );
        const placeholderStyle = getComputedStyle(placeholder);
        assertEqual(placeholderStyle.borderBottomWidth, "0px", "source placeholder has a border");
        assertEqual(placeholderStyle.boxShadow, "none", "source placeholder has a shadow");
        source.setMarkdown("# Nota\n\nThis is a test.");
        source.focusAtStart();
        await nextFrames(3);
        const nonEmptyActive = await waitFor<HTMLElement>(
          ".cm-line.cm-activeLine",
        );
        const nonEmptyStyle = getComputedStyle(nonEmptyActive);
        assert(
          nonEmptyStyle.backgroundColor === "rgba(0, 0, 0, 0)" ||
            nonEmptyStyle.backgroundColor === "transparent",
          `non-empty source mode paints the active line: ${nonEmptyStyle.backgroundColor}`,
        );
      } finally {
        source.destroy();
        editorHost.replaceChildren();
      }
    },
  },
  {
    name: "source mode wraps long lines and can switch to horizontal scrolling",
    async run() {
      editor?.destroy();
      editor = null;
      editorHost.replaceChildren();
      const pane = document.createElement("div");
      pane.className = "editor-pane editor-pane-source";
      pane.style.width = "520px";
      const root = document.createElement("div");
      root.className = "editor-mount";
      pane.append(root);
      editorHost.append(pane);
      const source = createSourceEditor({
        root,
        initialMarkdown: `## ${"很长的一行源码".repeat(180)}`,
        sourceOverflow: "wrap",
      });
      try {
        source.focusAtStart();
        await nextFrames(4);
        const content = await waitFor<HTMLElement>(".cm-content");
        const line = await waitFor<HTMLElement>(".cm-line");
        const scroller = await waitFor<HTMLElement>(".cm-scroller");
        assert(
          content.classList.contains("cm-lineWrapping"),
          `source wrapping is disabled: class=${content.className}`,
        );
        const wrappedHeight = line.getBoundingClientRect().height;
        assert(
          wrappedHeight > parseFloat(getComputedStyle(line).lineHeight) * 2,
          `long source line did not wrap: height=${wrappedHeight}`,
        );
        assert(
          content.getBoundingClientRect().width > scroller.clientWidth * 0.8,
          `source content collapsed to a narrow column: ${content.getBoundingClientRect().width} vs ${scroller.clientWidth}`,
        );
        assert(
          scroller.scrollWidth <= scroller.clientWidth + 1,
          `wrapped source still overflows horizontally: ${scroller.scrollWidth} > ${scroller.clientWidth}`,
        );

        source.setSourceOverflow("horizontal");
        await nextFrames(4);
        assert(
          !content.classList.contains("cm-lineWrapping"),
          "horizontal source mode still has CodeMirror line wrapping",
        );
        assert(
          scroller.scrollWidth > scroller.clientWidth + 1,
          `horizontal source mode has no sideways overflow: ${scroller.scrollWidth} <= ${scroller.clientWidth}`,
        );
      } finally {
        source.destroy();
        editorHost.replaceChildren();
      }
    },
  },
  {
    name: "Packaged Linux shell and GitHub document themes expose their intended palettes",
    async run() {
      const html = document.documentElement;
      const previousStyle = html.dataset.uiStyle;
      const previousMode = html.dataset.uiMode;
      try {
        html.dataset.uiStyle = "adwaita";
        html.dataset.uiMode = "light";
        await nextFrames(2);
        const lightShell = getComputedStyle(html);
        assertEqual(lightShell.getPropertyValue("--toolbar-height").trim(), "28px", "Adwaita toolbar");
        assertEqual(lightShell.getPropertyValue("--radius").trim(), "8px", "Adwaita radius");
        assertEqual(lightShell.getPropertyValue("--accent").trim(), "#1c71d8", "Adwaita accent");
        html.dataset.uiMode = "dark";
        await nextFrames(2);
        const darkShell = getComputedStyle(html);
        assertEqual(darkShell.getPropertyValue("--bg").trim(), "#222226", "Adwaita dark shell");
        assertEqual(darkShell.getPropertyValue("--accent").trim(), "#78aeed", "Adwaita dark accent");

        applyDocTheme(githubThemeCss);
        const prose = await mount("## GitHub\n\nA [link](https://example.com) and `code`.\n\n> quote");
        const heading = await waitFor<HTMLElement>(".ProseMirror h2");
        const link = await waitFor<HTMLAnchorElement>('.ProseMirror a[href="https://example.com"]');
        const code = await waitFor<HTMLElement>(".ProseMirror code");
        const quote = await waitFor<HTMLElement>(".ProseMirror blockquote");
        assert(getComputedStyle(heading).borderBottomWidth === "1px", "GitHub heading rule");
        assertEqual(getComputedStyle(link).color, "rgb(9, 105, 218)", "GitHub link color");
        assert(
          getComputedStyle(code).backgroundColor !== "rgba(0, 0, 0, 0)",
          "GitHub inline code lost its surface",
        );
        assert(
          Number.parseFloat(getComputedStyle(quote).borderLeftWidth) > 0,
          "GitHub quote rule",
        );
        assert(prose.isConnected, "GitHub theme editor unmounted");

        applyDocTheme(`${githubThemeCss}\n${githubDarkCss}`);
        await nextFrames(3);
        const pane = await waitFor<HTMLElement>(".editor-pane");
        assertEqual(
          getComputedStyle(pane).getPropertyValue("--doc-bg").trim(),
          "#0d1117",
          "GitHub dark document background",
        );
      } finally {
        applyDocTheme(null);
        html.dataset.uiStyle = previousStyle ?? "";
        html.dataset.uiMode = previousMode ?? "";
      }
    },
  },
  {
    name: "smooth caret movement follows the editor setting",
    async run() {
      await mount("abcdefghijklmnopqrstuvwxyz");
      editor!.restoreSelection({ anchor: 2, head: 2 });
      const caret = await waitFor<HTMLElement>(".nota-blink-caret");
      const previous = document.documentElement.dataset.smoothCaret;
      try {
        document.documentElement.dataset.smoothCaret = "on";
        await sleep(500);
        const caretTransition = getComputedStyle(caret);
        assert(
          caretTransition.transitionDuration.includes("0.19s"),
          `smooth caret mode has no bounded movement transition: ` +
            `duration=${caretTransition.transitionDuration}, property=${caretTransition.transitionProperty}, ` +
            `class=${caret.className}, ` +
            `attribute=${document.documentElement.dataset.smoothCaret}, ` +
            `matched=${caret.matches('html[data-smooth-caret="on"] .nota-blink-caret')}, ` +
            `durationToken=${getComputedStyle(document.documentElement).getPropertyValue("--caret-motion-duration")}, ` +
            `reduced=${window.matchMedia("(prefers-reduced-motion: reduce)").matches}`,
        );
        await sleep(250);
        const startLeft = caret.getBoundingClientRect().left;
        editor!.restoreSelection({ anchor: 12, head: 12 });
        await nextFrames(2);
        await sleep(60);
        const movingLeft = caret.getBoundingClientRect().left;
        await sleep(250);
        const targetLeft = caret.getBoundingClientRect().left;
        assert(
          targetLeft > startLeft + 20,
          `smooth caret did not move far enough: ${startLeft} -> ${targetLeft}`,
        );
        assert(
          movingLeft > startLeft + 1 && movingLeft < targetLeft - 1,
          `smooth caret jumped instead of animating: ${startLeft} -> ${movingLeft} -> ${targetLeft}`,
        );
        assert(
          !caret.classList.contains("nota-blink-caret-jump"),
          "cross-line motion guard remained active during same-line movement",
        );
        document.documentElement.dataset.smoothCaret = "off";
        await nextFrames(2);
        const disabled = getComputedStyle(caret);
        assert(
          disabled.transitionProperty === "none" ||
            disabled.transitionDuration === "0s",
          "disabling smooth caret mode still animates movement",
        );
      } finally {
        if (previous === undefined) delete document.documentElement.dataset.smoothCaret;
        else document.documentElement.dataset.smoothCaret = previous;
      }
    },
  },
  {
    name: "smooth caret uses Bezier timing on a straight path between text lines",
    async run() {
      await mount("# 链接\n\n0123456789 仓库");
      const headingPosition = editor!.selectionRange().head;
      const body = await waitFor<HTMLElement>(".ProseMirror p");
      const bodyText = document.createRange();
      bodyText.selectNodeContents(body);
      const bodyRect = bodyText.getBoundingClientRect();
      await requestNativePointer(
        bodyRect.right - 4,
        bodyRect.top + bodyRect.height / 2,
      );
      const bodyPosition = editor!.selectionRange().head;
      const caret = await waitFor<HTMLElement>(".nota-blink-caret");
      const previous = document.documentElement.dataset.smoothCaret;
      try {
        document.documentElement.dataset.smoothCaret = "on";
        editor!.restoreSelection({ anchor: headingPosition, head: headingPosition });
        await sleep(250);
        const startBox = caret.getBoundingClientRect();
        editor!.restoreSelection({ anchor: bodyPosition, head: bodyPosition });
        await nextFrames(1);
        const textRect = bodyText.getBoundingClientRect();
        await sleep(60);
        const movingBox = caret.getBoundingClientRect();
        await sleep(250);
        const targetBox = caret.getBoundingClientRect();
        const horizontalProgress =
          (movingBox.left - startBox.left) / (targetBox.left - startBox.left);
        const verticalProgress =
          (movingBox.top - startBox.top) / (targetBox.top - startBox.top);
        assert(
          movingBox.left > startBox.left + 1 &&
            movingBox.left < targetBox.left - 1,
          "cross-line caret did not animate horizontally: " +
            `${startBox.left} -> ${movingBox.left} -> ${targetBox.left}`,
        );
        assert(
          targetBox.top >= textRect.top - 1 &&
            targetBox.bottom <= textRect.bottom + 1,
          "cross-line caret did not finish inside the target text line: " +
            `text=${JSON.stringify(textRect.toJSON())}, ` +
            `caret=${JSON.stringify(targetBox.toJSON())}`,
        );
        assert(
          movingBox.top > startBox.top + 1 &&
            movingBox.top < targetBox.top - 1,
          "cross-line caret jumped vertically instead of gliding between lines: " +
            `${startBox.top} -> ${movingBox.top} -> ${targetBox.top}`,
        );
        assert(
          Math.abs(horizontalProgress - verticalProgress) < 0.08,
          "cross-line caret left the straight path between its endpoints: " +
            `horizontal=${horizontalProgress.toFixed(3)}, ` +
            `vertical=${verticalProgress.toFixed(3)}`,
        );
      } finally {
        if (previous === undefined) delete document.documentElement.dataset.smoothCaret;
        else document.documentElement.dataset.smoothCaret = previous;
      }
    },
  },
  {
    name: "smooth caret crosses between the document and a code block",
    async run() {
      await mount("before\n\n```js\nconst value = 1;\n```");
      editor!.restoreSelection({ anchor: 7, head: 7 });
      const caret = await waitFor<HTMLElement>(".nota-blink-caret");
      const previous = document.documentElement.dataset.smoothCaret;
      try {
        document.documentElement.dataset.smoothCaret = "on";
        await sleep(500);
        const start = caret.getBoundingClientRect();
        const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
        content.focus();
        await nextFrames(1);
        await sleep(60);
        const moving = caret.getBoundingClientRect();
        await sleep(250);
        const target = caret.getBoundingClientRect();
        assert(
          moving.left > start.left + 1 || moving.left < start.left - 1 ||
            moving.top > start.top + 1 || moving.top < start.top - 1,
          "caret did not leave the document position when entering a code block",
        );
        assert(
          (moving.left > Math.min(start.left, target.left) - 1 &&
            moving.left < Math.max(start.left, target.left) + 1) ||
            (moving.top > Math.min(start.top, target.top) - 1 &&
              moving.top < Math.max(start.top, target.top) + 1),
          "caret jumped instead of animating across the editor boundary",
        );
        assert(
          Math.abs(moving.left - target.left) > 1 ||
            Math.abs(moving.top - target.top) > 1,
          "caret reached the code-block destination immediately instead of animating",
        );
        editor!.restoreSelection({ anchor: 7, head: 7 });
        await nextFrames(1);
        await sleep(60);
        const returning = caret.getBoundingClientRect();
        await sleep(250);
        const returned = caret.getBoundingClientRect();
        assert(
          Math.abs(returning.left - returned.left) > 1 ||
            Math.abs(returning.top - returned.top) > 1,
          "caret jumped instead of animating from the code block back to the document",
        );
      } finally {
        if (previous === undefined) delete document.documentElement.dataset.smoothCaret;
        else document.documentElement.dataset.smoothCaret = previous;
      }
    },
  },
  {
    name: "code-block caret follows the outer editor scroll",
    async run() {
      await mount(
        `Paragraph before\n\n\`\`\`html\n<p>First line</p>\n<p>Second line</p>\n\`\`\`\n\n${Array.from(
          { length: 24 },
          (_, index) => `Paragraph ${index + 1}`,
        ).join("\n\n")}`,
      );
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
      content.focus();
      await sleep(250);
      const caret = await waitFor<HTMLElement>(".nota-blink-caret");
      const before = caret.getBoundingClientRect().top;
      const previousScroll = window.scrollY;
      try {
        window.scrollTo(0, previousScroll + 40);
        window.dispatchEvent(new Event("scroll"));
        await sleep(220);
        const after = caret.getBoundingClientRect().top;
        assert(
          before - after > 20,
          `code-block caret ignored outer scrolling: ${before} -> ${after}`,
        );
      } finally {
        window.scrollTo(0, previousScroll);
      }
    },
  },
  {
    name: "caret follows editor scrolling without sticking to old coordinates",
    async run() {
      await mount(
        Array.from({ length: 80 }, (_, index) => `Paragraph ${index + 1}`).join(
          "\n\n",
        ),
      );
      const pane = await waitFor<HTMLElement>(".editor-pane");
      const caret = await waitFor<HTMLElement>(".nota-blink-caret");
      const previousHeight = pane.style.height;
      try {
        // The production shell constrains the pane and scrolls its contents.
        // The E2E page otherwise lets the pane grow with the whole document.
        pane.style.height = "520px";
        editor!.restoreSelection({ anchor: 2, head: 2 });
        await sleep(250);
        const before = caret.getBoundingClientRect().top;
        pane.scrollTop = 40;
        pane.dispatchEvent(new Event("scroll"));
        await sleep(220);
        const after = caret.getBoundingClientRect().top;
        assert(
          before - after > 20,
          "caret remained at its pre-scroll coordinate: " +
            JSON.stringify({
              before,
              after,
              scrollTop: pane.scrollTop,
              active: document.activeElement?.className ?? document.activeElement?.tagName,
              caretClass: caret.className,
              caretTop: caret.style.top,
              paneTop: pane.getBoundingClientRect().top,
              paneBottom: pane.getBoundingClientRect().bottom,
            }),
        );
        assert(
          after >= pane.getBoundingClientRect().top - 1 &&
            after <= pane.getBoundingClientRect().bottom,
          `caret was repositioned outside the editor after scrolling: ${after}`,
        );
      } finally {
        pane.style.height = previousHeight;
        pane.scrollTop = 0;
      }
    },
  },
  {
    name: "caret movement frame-rate diagnostic",
    async run() {
      const text = "abcdefghijklmnopqrstuvwxyz".repeat(20);
      await mount(text);
      const caret = await waitFor<HTMLElement>(".nota-blink-caret");
      const html = document.documentElement;
      const previous = html.dataset.smoothCaret;
      const measure = async (enabled: boolean) => {
        html.dataset.smoothCaret = enabled ? "on" : "off";
        editor!.restoreSelection({ anchor: 1, head: 1 });
        if (enabled) await sleep(500);
        await nextFrames(3);
        const intervals: number[] = [];
        const work: number[] = [];
        await new Promise<void>((resolve) => {
          let last = performance.now();
          let frame = 0;
          const tick = (now: number) => {
            if (frame > 0) intervals.push(now - last);
            last = now;
            const workStarted = performance.now();
            editor!.restoreSelection({
              anchor: 1 + ((frame * 3) % text.length),
              head: 1 + ((frame * 3) % text.length),
            });
            void caret.offsetLeft;
            work.push(performance.now() - workStarted);
            frame += 1;
            if (frame >= 121) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        const sorted = [...intervals].sort((a, b) => a - b);
        const total = intervals.reduce((sum, value) => sum + value, 0);
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
        const workSorted = [...work].sort((a, b) => a - b);
        const workAverage = work.reduce((sum, value) => sum + value, 0) / work.length;
        const workP95 =
          workSorted[Math.min(workSorted.length - 1, Math.floor(workSorted.length * 0.95))] ?? 0;
        return {
          frames: intervals.length,
          fps: intervals.length ? (1000 * intervals.length) / total : 0,
          p95,
          max: sorted.at(-1) ?? 0,
          over33ms: intervals.filter((value) => value > 33.4).length,
          workAverage,
          workP95,
          theoreticalFpsAverage: 1000 / workAverage,
          theoreticalFpsP95: 1000 / workP95,
        };
      };
      try {
        const immediate = await measure(false);
        const smooth = await measure(true);
        await sleep(240);
        console.log(
          `[benchmark] caret immediate=${JSON.stringify(immediate)} smooth=${JSON.stringify(smooth)}`,
        );
        assert(
          getComputedStyle(caret).transitionDuration.includes("0.19s"),
          "caret diagnostic did not leave smooth mode enabled",
        );
        assert(
          smooth.fps >= 45,
          `smooth caret frame rate fell below 45 FPS: ${smooth.fps.toFixed(1)}`,
        );
      } finally {
        if (previous === undefined) delete html.dataset.smoothCaret;
        else html.dataset.smoothCaret = previous;
      }
    },
  },
  {
    name: "Typora theme keeps headings centred and body text start-aligned",
    async run() {
      applyDocTheme(`
        :root { --text-color: #222222; }
        #write {
          max-width: 420px;
          margin: 0 auto;
          text-align: center;
        }
        p { text-align: center; }
        h1 { text-align: center; }
      `);
      try {
        await mount("# Centred title\n\nLeft body");
        await nextFrames();
        const heading = await waitFor<HTMLElement>(".ProseMirror h1");
        const paragraph = await waitFor<HTMLElement>(".ProseMirror p");
        assertEqual(getComputedStyle(heading).textAlign, "center", "theme heading alignment was lost");
        assertEqual(
          getComputedStyle(paragraph).textAlign,
          "start",
          "Typora body paragraph inherited the theme's centre alignment",
        );
        assert(
          document.querySelector<HTMLElement>(".ProseMirror")!.getBoundingClientRect().width > 0,
          "themed ProseMirror root collapsed to zero-width content",
        );
      } finally {
        applyDocTheme(null);
      }
    },
  },
  {
    name: "smart punctuation waits for Enter before making a horizontal rule",
    async run() {
      await mount("");
      await typeText("a--b");
      assertEqual(serialized(), "a–b", "typed double dash did not become an en dash");

      const ruleProse = await mount("");
      await typeText("Body");
      await requestNativeKey("enter");
      await typeText("---");
      assert(ruleProse.querySelector("hr") === null, "three dashes became a rule before Enter");
      await requestNativeKey("enter");
      assert(ruleProse.querySelector("hr") !== null, "three dashes did not create a horizontal rule");
      assert(!editor!.getMarkdown().includes("–"), "horizontal-rule dashes were converted to a dash");
    },
  },
  {
    name: "three dashes at the start become front matter only after Enter",
    async run() {
      await mount("");
      await typeText("---");
      assert(
        !editor!.getMarkdown().includes("---\n\n---"),
        "front matter appeared before Enter",
      );
      await requestNativeKey("enter");
      assertEqual(editor!.getMarkdown(), "---\n\n---\n\n", "empty YAML front matter");
      assert(
        document.querySelector(".editor-frontmatter-source .cm-editor") === null,
        "the raw editor harness unexpectedly mounted the front matter UI",
      );
    },
  },
  {
    name: "front matter is an editable YAML CodeMirror that scrolls with the document",
    async run() {
      const host = document.createElement("div");
      host.className = "editor-pane";
      host.style.height = "180px";
      host.style.position = "fixed";
      host.style.inset = "16px auto auto 16px";
      host.style.width = "560px";
      host.style.zIndex = "1000";
      const mount = document.createElement("div");
      const filler = document.createElement("div");
      filler.style.height = "600px";
      host.append(mount, filler);
      document.body.append(host);
      const root = createRoot(mount);
      const bannerRef = createRef<FrontMatterBannerHandle>();
      let written: string | null = null;
      try {
        flushSync(() => {
          root.render(
            createElement(FrontMatterBanner, {
              show: true,
              writeFrontMatter: (body) => {
                written = body;
              },
              ref: bannerRef,
            }),
          );
        });
        flushSync(() => bannerRef.current?.sameStep("---\n\n---\n\nBody"));
        const source = await waitFor<HTMLElement>(".editor-frontmatter .cm-editor");
        const content = source.querySelector<HTMLElement>(".cm-content");
        assert(content, "YAML front matter has no CodeMirror content");
        assertEqual(
          getComputedStyle(source.closest<HTMLElement>(".editor-frontmatter")!).position,
          "relative",
          "front matter still uses sticky positioning",
        );
        content.blur();
        const contentRect = content.getBoundingClientRect();
        await requestNativePointer(contentRect.left + 8, contentRect.top + 8);
        await nextFrames();
        const activeAfterClick = document.activeElement as HTMLElement | null;
        assert(
          document.activeElement === content || source.contains(document.activeElement),
          `clicking the YAML surface did not focus CodeMirror; active=${activeAfterClick?.className ?? activeAfterClick?.tagName ?? "none"}`,
        );
        assert(source.classList.contains("cm-focused"), "YAML CodeMirror lacks its focus state");
        const nativeCaret = source.querySelector<HTMLElement>(".cm-cursor-primary");
        assert(nativeCaret, "YAML CodeMirror lost its internal cursor node");
        const caretLayer = source.querySelector<HTMLElement>(".cm-cursorLayer");
        assert(caretLayer, "YAML CodeMirror lost its cursor layer");
        assert(
          getComputedStyle(nativeCaret).visibility === "hidden",
          "YAML native caret is still visible beside the shared caret",
        );
        const sharedCaret = await waitFor<HTMLElement>(
          ".nota-blink-caret.nota-blink-caret-on",
        );
        assert(
          sharedCaret.getBoundingClientRect().height > 0,
          "YAML CodeMirror did not show the shared caret",
        );
        content.focus();
        document.execCommand("insertText", false, "title: Nota");
        await nextFrames(3);
        assertEqual(written, "title: Nota", "YAML edits were not written back");
        const remove = source
          .closest(".editor-frontmatter")
          ?.querySelector<HTMLButtonElement>(".editor-frontmatter-del");
        assert(remove, "front matter delete control is missing");
        assert(
          remove.scrollWidth <= remove.clientWidth,
          "front matter delete label overflows its button",
        );
        remove.click();
        await nextFrames();
        assertEqual(remove.dataset.arming, "true", "first delete click did not arm");
        remove.click();
        await nextFrames();
        assertEqual(written, null, "second delete click did not remove front matter");
        const before = source.getBoundingClientRect().top;
        host.scrollTop = 120;
        await nextFrames(2);
        assert(
          source.getBoundingClientRect().top < before - 40,
          "front matter did not scroll away with the document",
        );
      } finally {
        flushSync(() => root.unmount());
        host.remove();
      }
    },
  },
  {
    name: "auto correction replaces a misspelling and one undo restores it",
    async run() {
      await mount("");
      const trace = [serialized()];
      for (const character of "x teh") {
        await typeText(character);
        trace.push(serialized());
      }
      await requestNativeKey("space");
      trace.push(serialized());
      assertEqual(
        readableWhitespace(serialized()),
        "x the ",
        `misspelling was not corrected on the trailing space; trace=${JSON.stringify(trace)}`,
      );
      editor!.runCommand("undo");
      await nextFrames();
      assertEqual(
        readableWhitespace(serialized()),
        "x teh ",
        "one undo did not restore the original misspelling",
      );
    },
  },
  {
    name: "emoji autocomplete opens and accepts with the keyboard",
    async run() {
      const prose = await mount("");
      await typeText(":sm");
      const panel = await waitFor<HTMLElement>(".nota-emoji-pop");
      const choices = panel.querySelectorAll(".nota-emoji-item");
      assert(choices.length >= 2, "emoji autocomplete did not offer enough candidates");
      const firstSelected = panel.querySelector(".nota-emoji-item.is-on")?.textContent ?? "";
      press(prose, "ArrowDown");
      await nextFrames();
      const secondSelected = panel.querySelector(".nota-emoji-item.is-on")?.textContent ?? "";
      assert(firstSelected !== secondSelected, "ArrowDown did not move the emoji selection");
      press(prose, "Enter");
      await nextFrames();
      assert(!editor!.getMarkdown().includes(":sm"), "accepted emoji left the shortcode prefix in the document");
    },
  },
  {
    name: "footnote command inserts a reference, definition, and editable body",
    async run() {
      await mount("正文");
      editor!.runCommand("footnote");
      await nextFrames();
      await typeText("注");
      const markdown = editor!.getMarkdown();
      assert(markdown.includes("[^1]"), "footnote reference was not serialized");
      assert(/\[\^1\]:\s*注/.test(markdown), `footnote definition did not receive typed text: ${markdown}`);
      assert(document.querySelector('sup[data-type="footnote_reference"]') !== null, "reference node was not rendered");
      assert(document.querySelector('dl[data-type="footnote_definition"]') !== null, "definition node was not rendered");
    },
  },
  {
    name: "code block language uses one input for both label and search",
    async run() {
      await mount("```c\n\n```");
      const field = await waitFor<HTMLInputElement>(".nota-code-lang-input");
      assertEqual(field.value, "c", "the collapsed language label was not in the input");
      assertEqual(
        document.querySelector(".nota-code-lang"),
        null,
        "the separate dropdown trigger still exists",
      );

      field.focus();
      await nextFrames();
      const popup = await waitFor<HTMLElement>(".nota-lang-popup");
      const fieldRect = field.getBoundingClientRect();
      const popupRect = popup.getBoundingClientRect();
      assert(
        Math.abs(fieldRect.left - popupRect.left) <= 1 &&
          Math.abs(fieldRect.width - popupRect.width) <= 1,
        `the language list is not the same box as its input: ` +
          `field=${JSON.stringify(fieldRect.toJSON())}, ` +
          `popup=${JSON.stringify(popupRect.toJSON())}`,
      );
      assertEqual(
        getComputedStyle(field).textAlign,
        "center",
        "the focused language field is not centered",
      );
      assertEqual(
        popup.querySelector(".nota-lang-search, .nota-lang-input"),
        null,
        "the popup repeats the search input",
      );

      field.value = "py";
      field.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "py",
        }),
      );
      await nextFrames();
      const python = popup.querySelector<HTMLElement>('[data-lang="python"]');
      assert(python, `language search did not expose python: ${popup.textContent}`);
      python.click();
      await nextFrames();
      assertEqual(field.value, "python", "the selected language did not stay in the input");
      assert(
        editor!.getMarkdown().startsWith("```python"),
        `selected language was not written to the fence: ${editor!.getMarkdown()}`,
      );
      assertEqual(
        document.querySelector(".nota-lang-popup"),
        null,
        "the result list stayed open after selection",
      );
    },
  },
  {
    name: "committing a fence language focuses the new code block",
    async run() {
      const prose = await mount("");
      await typeText("```py");
      await waitFor<HTMLElement>(".nota-fence-lang-popup");
      press(prose, "Enter");
      await nextFrames(6);
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
      await nextFrames(2);
      await typeText("fn");
      await nextFrames();
      assertEqual(
        serialized(),
        "```python\nfn\n```",
        `fence language commit left the caret outside the block; active=${
          document.activeElement?.className || document.activeElement?.tagName
        }; html=${JSON.stringify(prose.innerHTML)}`,
      );
      assertEqual(
        document.activeElement,
        content,
        "the embedded code editor did not receive focus after language commit",
      );
    },
  },
  {
    name: "Tab in a fence language suggestion inserts a real tab",
    async run() {
      const prose = await mount("");
      await typeText("```ma");
      await waitFor<HTMLElement>(".nota-fence-lang-popup");
      press(prose, "Tab", { code: "Tab" });
      await nextFrames();
      assertEqual(
        document.querySelector(".nota-fence-lang-popup"),
        null,
        "Tab left the fence language suggestion open",
      );
      assertEqual(
        editorView!.state.doc.firstChild?.type.name,
        "paragraph",
        "Tab committed the language suggestion instead of inserting a tab",
      );
      assertEqual(
        editorView!.state.doc.firstChild?.textContent,
        "```ma\t",
        "Tab did not insert a real tab character",
      );
    },
  },
  {
    name: "four-backtick fence language commits like a three-backtick fence",
    async run() {
      const prose = await mount("");
      await typeText("````py");
      await waitFor<HTMLElement>(".nota-fence-lang-popup");
      press(prose, "Enter");
      await nextFrames(6);
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
      await nextFrames(2);
      await typeText("fn");
      await nextFrames();
      assertEqual(
        serialized(),
        "```python\nfn\n```",
        "a four-backtick language fence did not become an editable code block",
      );
      assertEqual(
        document.activeElement,
        content,
        "a four-backtick fence did not focus its new code editor",
      );
    },
  },
  {
    name: "empty code block paints no focus frame",
    async run() {
      await mount("```\n\n```");
      await nextFrames(6);
      const wrap = await waitFor<HTMLElement>(".nota-code-wrap");
      const pre = wrap.querySelector<HTMLElement>("pre");
      const cm = wrap.querySelector<HTMLElement>(".cm-editor");
      const content = wrap.querySelector<HTMLElement>(".cm-content");
      const pane = document.querySelector<HTMLElement>(".editor-pane");
      assert(pre && cm && content && pane, "the empty code block is incomplete");
      const detail = {
        wrap: getComputedStyle(wrap).border,
        pre: getComputedStyle(pre).border,
        preOutline: getComputedStyle(pre).outline,
        cm: getComputedStyle(cm).border,
        cmOutline: getComputedStyle(cm).outline,
        content: getComputedStyle(content).border,
        contentOutline: getComputedStyle(content).outline,
        pane: getComputedStyle(pane).border,
        paneOutline: getComputedStyle(pane).outline,
        wrapWidth: wrap.getBoundingClientRect().width,
        paneWidth: pane.getBoundingClientRect().width,
        cmWidth: cm.getBoundingClientRect().width,
      };
      for (const [key, value] of Object.entries(detail)) {
        if (typeof value === "string" && /rgb\(0, 0, 0\)|#000|dotted/.test(value)) {
          throw new Error(`black frame on ${key}: ${JSON.stringify(detail)}`);
        }
      }
    },
  },
  {
    name: "Backspace from below enters a code block after its final character",
    async run() {
      const prose = await mount("```js\ncode\n```");
      await nextFrames(6);
      editor!.restoreSelection({ anchor: 7, head: 7 });
      await nextFrames();
      press(prose, "Backspace");
      await nextFrames(8);
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
      await nextFrames(2);
      assertEqual(
        document.activeElement,
        content,
        `Backspace below a code block did not focus its source editor; selection=${JSON.stringify(
          editor!.selectionRange(),
        )}`,
      );
      await typeText("|");
      assertEqual(
        serialized(),
        "```js\ncode|\n```",
        "Backspace below a code block put the caret before its final character",
      );
    },
  },
  {
    name: "bare fence Enter focuses the new code block",
    async run() {
      const prose = await mount("");
      await typeText("```");
      const beforeEnter = serialized();
      press(prose, "Enter");
      await nextFrames(6);
      const afterEnter = serialized();
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content");
      await nextFrames(2);
      await typeText("x");
      await nextFrames();
      assertEqual(
        serialized(),
        "```\nx\n```",
        `bare fence Enter left the caret outside the block; before=${JSON.stringify(
          beforeEnter,
        )}; after=${JSON.stringify(afterEnter)}; active=${
          document.activeElement?.className || document.activeElement?.tagName
        }; html=${JSON.stringify(prose.innerHTML)}`,
      );
      assertEqual(
        document.activeElement,
        content,
        "the embedded code editor did not receive focus after a bare fence",
      );
    },
  },
  {
    name: "code block language picker is flush with the painted bottom edge across browser zooms",
    async run() {
      for (const zoom of [1, 1.25, 1.5]) {
        document.documentElement.style.zoom = String(zoom);
        await mount("```c\n#include <stdio.h>\nint main()\n```\n");
        const pre = await waitFor<HTMLElement>(".ProseMirror pre");
        const language = await waitFor<HTMLElement>(".nota-code-lang-wrap");
        await nextFrames(4);
        await sleep(250);
        const preBox = pre.getBoundingClientRect();
        const languageBox = language.getBoundingClientRect();
        const gap = languageBox.top - preBox.bottom;
        assert(
          Math.abs(gap) <= 1.5,
          `language picker detached at zoom=${zoom}: gap=${gap}, ` +
            `pre=${JSON.stringify({ top: preBox.top, bottom: preBox.bottom })}, ` +
            `language=${JSON.stringify({ top: languageBox.top, bottom: languageBox.bottom })}`,
        );
        const rightInset = preBox.right - languageBox.right;
        assert(
          Math.abs(rightInset - 8 * zoom) <= 2,
          `language picker misaligned at zoom=${zoom}: ` +
            `inset=${rightInset}, expected=${8 * zoom}`,
        );
      }
      document.documentElement.style.zoom = "";
    },
  },
  {
    name: "a large structured document exports within budget",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const sections = Array.from({ length: 16 }, (_, sectionIndex) => {
        const heading =
          sectionIndex === 0
            ? "# The Cathedral and the Bazaar"
            : `# Section ${sectionIndex + 1}`;
        const paragraphs = Array.from({ length: 8 }, (_, paragraphIndex) => {
          const index = sectionIndex * 8 + paragraphIndex + 1;
          return [
            `Paragraph ${index} keeps *emphasized* text and a [reference](https://example.com/${index}).`,
            "",
            `> Quotation ${index} keeps the bazaar argument and enough prose to survive export.`,
            "",
            "> Given enough eyeballs, all bugs are shallow.",
          ].join("\n");
        }).join("\n\n");
        return `${heading}\n\n${paragraphs}`;
      });
      const largeMarkdown = sections.join("\n\n");
      const started = performance.now();
      const html = await exportHtml(largeMarkdown, {
        styled: true,
        title: "The Cathedral and the Bazaar",
        lightOutput: true,
      });
      const elapsed = performance.now() - started;
      const exported = new DOMParser().parseFromString(html, "text/html");
      assertValueForEasterEgg(
        largeMarkdown.includes("Given enough eyeballs, all bugs are shallow."),
      );
      assertEqual(exported.querySelectorAll("h1").length, 16, "the export lost top-level sections");
      assertEqual(
        exported.querySelector("h1")?.textContent,
        "The Cathedral and the Bazaar",
        "the export lost its title",
      );
      assert(exported.querySelectorAll("p").length > 100, "the exported body was truncated");
      assert(
        exported.querySelectorAll("em").length >= 50,
        "the export flattened original emphasis",
      );
      assert(
        exported.querySelectorAll("blockquote").length >= 20,
        "the export lost its quotations",
      );
      assert(exported.querySelectorAll("a").length >= 20, "the export lost its links");
      assert(
        exported.body.textContent?.includes("Given enough eyeballs, all bugs are shallow.") === true,
        "the export lost the known fixture phrase",
      );
      assert(html.startsWith("<!DOCTYPE html>"), "the export is not a complete HTML document");
      assert(html.includes("<style>"), "the styled export did not include its CSS");
      assert(html.includes('data-nota-output="print"'), "the print output marker is missing");
      assert(html.length > largeMarkdown.length, "the export is smaller than its source");
      assert(
        elapsed < 15_000,
        `large export took ${Math.round(elapsed)}ms; budget is 15000ms`,
      );
    },
  },
  {
    name: "image export rasterizes a styled document to PNG",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const { htmlToPngBase64 } = await import("@/ui/export-image");
      const html = await exportHtml(
        [
          "# Image export",
          "",
          "A paragraph with **bold** text, `code`, and \u4e2d\u6587.",
          "",
          "- first",
          "- second",
        ].join("\n"),
        {
          styled: true,
          themeCss: githubThemeCss,
          title: "Image export",
        },
      );
      let base64 = "";
      try {
        base64 = await htmlToPngBase64(html);
      } catch (error) {
        throw new Error(
          `styled HTML rasterization failed: ${String(error)}; htmlLength=${html.length}`,
        );
      }
      const decoded = new Image();
      decoded.src = `data:image/png;base64,${base64}`;
      await decoded.decode();
      assert(decoded.naturalWidth >= 800, "exported PNG lost the document width");
      assert(decoded.naturalHeight > 100, "exported PNG lost the document height");
      const canvas = document.createElement("canvas");
      canvas.width = decoded.naturalWidth;
      canvas.height = decoded.naturalHeight;
      const context = canvas.getContext("2d");
      assert(context, "could not inspect the exported PNG");
      context.drawImage(decoded, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let darkPixels = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (
          pixels[index]! < 160 &&
          pixels[index + 1]! < 160 &&
          pixels[index + 2]! < 160
        ) {
          darkPixels += 1;
          if (darkPixels >= 40) break;
        }
      }
      assert(darkPixels >= 40, "the exported PNG contains no rendered document text");
    },
  },
  {
    name: "HTML export carries the editor page margins and zoom",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const html = await exportHtml("Layout proof", {
        styled: true,
        title: "Layout proof",
        pageLayout: {
          margins: { top: 48, right: 56, bottom: 120, left: 24 },
          scale: 1.25,
        },
      });
      assert(
        html.includes("@page { margin: 12.70mm 14.82mm 31.75mm 6.35mm; }"),
        "HTML export lost the four page margins",
      );
      assert(
        html.includes('data-export-page-margins="custom"'),
        "HTML export lost its custom margin marker",
      );
      assert(
        html.includes("padding: 48px 56px 120px 24px"),
        "screen HTML export lost its page padding",
      );
      assert(html.includes("zoom: 1.25;"), "HTML export lost the document zoom");
    },
  },
  {
    name: "HTML export materializes Knuth-Plass breaks and Liang hyphens",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const html = await exportHtml(
        "pneumonoultramicroscopicsilicovolcanoconiosis",
        {
          styled: true,
          title: "KP export",
          pageLayout: { scale: 1, contentWidth: 320 },
        },
      );
      assert(
        html.includes('class="nota-kp-export"'),
        "export did not materialize a Knuth-Plass paragraph",
      );
      assert(
        html.includes('class="nota-kp-break"'),
        "export did not materialize static line breaks",
      );
      assert(
        html.includes('class="nota-kp-hyphen"'),
        "export did not materialize a Liang discretionary hyphen",
      );
      assert(
        html.includes("font-kerning: normal"),
        "export lost the kerning/ligature rendering contract",
      );
    },
  },
  {
    name: "print export waits for block HTML rendering",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const html = await exportHtml("<div><strong>Ready HTML</strong></div>\n", {
        styled: true,
        title: "HTML export",
        lightOutput: true,
      });
      assert(
        html.includes("Ready HTML"),
        "print export lost the rendered block HTML content",
      );
      assert(
        !html.includes("Rendering HTML"),
        "print export captured the asynchronous HTML placeholder",
      );
      assert(
        !html.includes("data-nota-local-image"),
        "print export captured an unresolved local image placeholder",
      );
    },
  },
  {
    name: "README print export preserves image size and HTML centering",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const exported = new DOMParser().parseFromString(
        await exportHtml(readmeMarkdown, {
          styled: true,
          title: "README print export",
          lightOutput: true,
        }),
        "text/html",
      );
      const icon = exported.querySelector<HTMLImageElement>(
        'img[alt="Nota icon"]',
      );
      assert(icon, "README print export lost the Nota icon");
      assertEqual(icon.getAttribute("width"), "92", "README icon width was discarded");
      assertEqual(icon.style.width, "92px", "README icon did not pin its width for printing");
      assertEqual(icon.style.maxWidth, "100%", "README icon can exceed the printable width");
      assert(
        icon.closest(".nota-image") !== null,
        "README icon lost its centered Markdown image container",
      );
      assert(
        exported.querySelector('.nota-html-render [align="center"]') !== null,
        "README HTML centering was flattened during export",
      );
    },
  },
  {
    name: "GFM tables normalize short rows, long rows and empty bodies",
    async run() {
      await mount("| a | b |\n| --- | --- |\n| x |");
      let cells = document.querySelectorAll(".ProseMirror table tbody td");
      assertEqual(cells.length, 2, "a short body row was not padded");
      assertEqual(cells[1]?.textContent, "", "the padded table cell is not empty");

      await mount("| a | b |\n| --- | --- |\n| x | y | z |");
      cells = document.querySelectorAll(".ProseMirror table tbody td");
      assertEqual(cells.length, 2, "a long body row was not truncated to the header width");

      await mount("| a | b |\n| --- | --- |");
      const rows = document.querySelectorAll(".ProseMirror table tr");
      assertEqual(rows.length, 1, "a header-only GFM table gained a fake body row");
    },
  },
  {
    name: "GFM tight and loose lists have distinct spacing",
    async run() {
      const gap = async (markdown: string) => {
        await mount(markdown);
        const items = document.querySelectorAll<HTMLElement>(".ProseMirror li");
        assert(items.length >= 2, "list fixture lost an item");
        return {
          gap:
            items[1]!.getBoundingClientRect().top -
            items[0]!.getBoundingClientRect().bottom,
          margin: Number.parseFloat(getComputedStyle(items[1]!).marginTop),
        };
      };
      const tight = await gap("- a\n- b");
      const loose = await gap("- a\n\n- b");
      assert(
        loose.margin > tight.margin + 5,
        `loose list spacing is indistinguishable from tight spacing: ${JSON.stringify({ tight, loose })}; ` +
          (document.querySelector(".ProseMirror")?.innerHTML ?? ""),
      );
    },
  },
  {
    name: "task-list export uses semantic checkboxes",
    async run() {
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const html = await exportHtml("- [x] done\n- [ ] todo\n", {
        styled: true,
        title: "Task export",
        lightOutput: true,
      });
      const exported = new DOMParser().parseFromString(html, "text/html");
      const checkboxes = exported.querySelectorAll<HTMLInputElement>(
        'li.task-list-item > input[type="checkbox"]',
      );
      assertEqual(checkboxes.length, 2, "exported task list lost its checkbox elements");
      assertEqual(checkboxes[0]?.checked, true, "completed task was exported unchecked");
      assertEqual(checkboxes[1]?.checked, false, "incomplete task was exported checked");
      assertEqual(
        exported.querySelectorAll("[data-item-type='task']").length,
        0,
        "editor-only task markers leaked into exported HTML",
      );
    },
  },
  {
    name: "code fences preserve the full GFM info string",
    async run() {
      const source = "```ruby some <extra>\nmodule Foo\n```";
      await mount(source);
      assertEqual(serialized(), source, "code fence metadata changed during editing");
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const exported = new DOMParser().parseFromString(
        await exportHtml(source, {
          styled: true,
          title: "Code metadata",
          lightOutput: true,
        }),
        "text/html",
      );
      assertEqual(
        exported.querySelector("code")?.getAttribute("data-meta"),
        "some <extra>",
        "exported code lost its metadata",
      );
    },
  },
  {
    name: "Typora math dollars, live TOC, callouts, and GFM code colors render",
    async run() {
      await mount([
        "[TOC]",
        "",
        "# Intro",
        "",
        "> [!note] Custom note",
        "> Body",
        "",
        "> [!abstract]",
        "> Alias body",
        "",
        "```gfm",
        "# Heading",
        "",
        "**bold**",
        "```",
        "",
        "This expression uses `\\$` to display a dollar sign: $\\sqrt{\\$4}$",
        "",
        "To split <span>$</span>100 in half, we calculate $\u200b100/2$",
      ].join("\n"));
      await nextFrames(4);

      await nextFrames(4);
      const toc = document.querySelector<HTMLElement>(".nota-live-toc");
      assert(toc, "live TOC did not render");
      assert(toc.textContent?.includes("Intro") === true, "live TOC did not include the heading");
      assert(
        document.querySelectorAll(".nota-github-alert").length === 2,
        "callout aliases did not produce two alert shells",
      );
      assert(
        document.querySelector(".nota-github-alert-abstract") !== null,
        "abstract callout alias is missing",
      );
      const noteMarker = document.querySelector<HTMLElement>(".nota-github-alert-marker-note");
      assert(noteMarker, "note callout marker missing");
      assert(
        getComputedStyle(noteMarker, "::before").content.includes("ⓘ"),
        `note callout icon missing: ${getComputedStyle(noteMarker, "::before").content}`,
      );
      assert(
        getComputedStyle(noteMarker, "::after").content.includes("Note"),
        `note callout title missing: ${getComputedStyle(noteMarker, "::after").content}`,
      );
      assert(
        document.querySelectorAll(".nota-math-inline").length === 2,
        "escaped or HTML-wrapped dollars split the math nodes",
      );
      assert(
        document.querySelectorAll(
          '.nota-math-inline .nota-math-error-message, .nota-math-inline [data-mml-node="merror"]',
        ).length === 0,
        "MathJax reported an error for a dollar escape",
      );
      assert(
        document.querySelectorAll(".nota-code-cm .token").length > 0,
        "gfm fenced code has no syntax colors",
      );
      const markdown = serialized();
      assert(markdown.includes("[TOC]"), "live TOC changed the Markdown source");
      assert(markdown.includes("> [!abstract]"), "callout alias gained an escape on save");
      const { exportHtml } = await import("@nota-md/core/editor/export");
      const exported = new DOMParser().parseFromString(
        await exportHtml(markdown, {
          styled: true,
          title: "TOC export",
          lightOutput: true,
        }),
        "text/html",
      );
      assert(
        exported.querySelector(".nota-live-toc") !== null,
        "export removed the rendered live TOC",
      );
      assert(
        exported.querySelectorAll(".nota-live-toc-item").length >= 1,
        "export flattened the live TOC items",
      );
      assert(
        exported.body.textContent?.includes("[TOC]") === false,
        "export left the [TOC] source marker visible beside the rendered TOC",
      );
    },
  },
  {
    name: "AI panel messages render safe Markdown",
    async run() {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          createElement(PanelMarkdown, {
            text: [
              "## Answer",
              "",
              "Use **bold**, `code`, a [link](https://example.com), and:",
              "",
              "- first",
              "- second",
              "",
              "```ts",
              "const value = 1;",
              "```",
              "",
              "<script>window.__notaUnsafe = true</script>",
            ].join("\n"),
          }),
        );
      });
      await nextFrames();
      assert(host.querySelector(".panel-md-heading") !== null, "Markdown heading did not render");
      assert(host.querySelector("strong")?.textContent === "bold", "Markdown bold did not render");
      assert(host.querySelector("code")?.textContent === "code", "inline code did not render");
      assert(host.querySelector("ol, ul") !== null, "Markdown list did not render");
      assert(host.querySelector("pre code")?.textContent === "const value = 1;", "fenced code did not render");
      assert(host.querySelector("a")?.getAttribute("href") === "https://example.com", "link did not render");
      assert(!host.querySelector("script"), "raw HTML reached the AI message DOM");
      assert(
        host.textContent?.includes("<script>window.__notaUnsafe = true</script>") === true,
        "raw HTML was not preserved as escaped text",
      );
      flushSync(() => root.unmount());
      host.remove();
    },
  },
  {
    name: "sequence and flow fences render as diagrams without type headers",
    async run() {
      await mount(
        [
          "```sequence",
          "对象A->>对象B: 你好",
          "对象B-->>对象A: 你好",
          "```",
          "",
          "```flow",
          "A[Start] --> B[End]",
          "```",
        ].join("\n"),
      );
      const deadline = performance.now() + 12_000;
      while (
        document.querySelectorAll('.nota-diagram-preview[data-state="ok"]').length < 2 &&
        performance.now() < deadline
      ) {
        await sleep(50);
      }
      assertEqual(
        document.querySelectorAll(".nota-diagram").length,
        2,
        "sequence or flow fence did not enter the diagram frame",
      );
      assertEqual(
        document.querySelectorAll('.nota-diagram-preview[data-state="ok"]').length,
        2,
        `sequence or flow diagram failed to render: ${JSON.stringify(document.querySelector(".ProseMirror")?.innerHTML)}`,
      );
      assert(
        serialized().includes("```sequence") && serialized().includes("```flow"),
        `diagram alias source was rewritten on save: ${JSON.stringify(serialized())}`,
      );
    },
  },
  {
    name: "inline LaTeX suggestions are not clipped inside a table cell",
    async run() {
      await mount(["| A |", "| --- |", "| $x$ |"].join("\n"));
      const input = await openInlineMath();
      input.value = "\\frac";
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "c" }));
      await nextFrames(3);

      const popup = await waitFor<HTMLElement>(".nota-math-suggest");
      const item = await waitFor<HTMLElement>(".nota-math-suggest-item");
      const sample = await waitFor<HTMLElement>(".nota-math-suggest-sample");
      const popupRect = popup.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const sampleRect = sample.getBoundingClientRect();
      const style = getComputedStyle(popup);
      assertEqual(popup.parentElement, document.body, "suggestion popup is still trapped inside the table");
      assertEqual(style.position, "fixed", "suggestion popup is not in the viewport stacking layer");
      assert(Number(style.zIndex) >= 39, `suggestion popup z-index is too low: ${style.zIndex}`);
      assertEqual(style.overflow, "visible", "suggestion root still clips an overflow axis");
      assert(itemRect.right <= popupRect.right + 1, "suggestion row is clipped by its scroll box");
      assert(sampleRect.right <= popupRect.right + 1, "MathJax sample is clipped by the suggestion panel");
    },
  },
  {
    name: "table navigation does not steal ArrowLeft from inline math source",
    async run() {
      await mount("| A |\n| --- |\n| $x+y$ |");
      const input = await openInlineMath();
      assertEqual(document.activeElement, input, "inline math source did not receive focus");
      const before = input.selectionStart;
      await requestNativeKey("arrow-left-table-math-source");
      await nextFrames(2);
      assertEqual(
        document.activeElement,
        input,
        "ArrowLeft moved table focus out of the inline math source",
      );
      assert(
        input.selectionStart !== null && input.selectionStart < (before ?? 0),
        `ArrowLeft did not move the inline math caret: before=${before} after=${input.selectionStart}`,
      );
    },
  },
  {
    name: "pending heading keeps source styling while the caret is inside",
    async run() {
      await mount("");
      await typeText("# 下载代理");
      await nextFrames();
      assert(
        document.querySelector(".nota-heading-pending") !== null,
        "typed heading did not enter the pending source state",
      );
      await requestNativeKey("arrow-left");
      assert(
        document.querySelector(".nota-heading-pending") !== null,
        "moving the caret inside a pending heading rendered it prematurely",
      );
      assert(
        document.querySelector(".nota-heading-rendered-block") === null,
        "pending heading switched to its rendered block while the caret was inside",
      );
    },
  },
  {
    name: "pending heading promotes after leaving and stays rendered on return",
    async run() {
      await mount("下载代理\n\n正文");
      editor!.restoreSelection({ anchor: 1, head: 1 });
      await nextFrames(2);
      await typeText("# ");
      await nextFrames(2);
      assert(
        document.querySelector(".nota-heading-pending") !== null &&
          document.querySelector(".nota-heading-rendered-block") === null,
        "pending heading was not in its editing state while focused",
      );

      const view = editorView;
      assert(view, "editor view is unavailable");
      const secondParagraphStart = view.state.doc.child(0).nodeSize + 1;
      editor!.restoreSelection({
        anchor: secondParagraphStart,
        head: secondParagraphStart,
      });
      await nextFrames(4);
      assert(
        view.state.doc.firstChild?.type.name === "heading",
        "pending heading did not become a real heading after the caret left",
      );
      assert(
        document.querySelector(".nota-heading-pending") === null,
        "pending heading retained inline editing styling after the caret left",
      );
      assert(
        document.querySelector(".ProseMirror h1") !== null,
        "promoted heading is not rendered with heading typography",
      );

      editor!.restoreSelection({ anchor: 2, head: 2 });
      await nextFrames(3);
      assertEqual(
        document.querySelector(".nota-heading-pending"),
        null,
        "returning the caret restored the pending source state",
      );
      assert(
        document.querySelector(".ProseMirror h1") !== null,
        "returning the caret removed the heading block",
      );
      assertEqual(
        serialized(),
        "# 下载代理\n\n正文",
        "promoting the heading changed the document source",
      );
    },
  },
  {
    name: "link source collapses after clicking outside the editor",
    async run() {
      await mount("Before\n\n[Nota](https://example.com) after", { keyboardExperience: true });
      const link = await waitFor<HTMLElement>(".ProseMirror a, .nota-link-source");
      if (link.matches("a")) {
        await requestNativeKey("arrow-down");
        await requestNativeKey("arrow-right");
      }
      await nextFrames(3);
      assert(
        document.querySelector(".nota-link-source") !== null,
        "clicking the link did not reveal its source",
      );
      const outside = document.createElement("div");
      document.body.append(outside);
      outside.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
      await nextFrames(3);
      assert(
        document.querySelector(".nota-link-source") === null,
        "link source remained visible after clicking outside",
      );
      assert(
        document.querySelector(".ProseMirror a") !== null,
        "collapsed link did not return to link form",
      );
      outside.remove();
    },
  },
  {
    name: "explicit and source link labels share one theme color",
    async run() {
      await mount("Before\n\n[One](https://a.com) and [Two](https://b.com)", {
        keyboardExperience: true,
      });
      await waitFor<HTMLElement>(".ProseMirror a");
      await requestNativeKey("arrow-down");
      await requestNativeKey("arrow-right");
      await nextFrames();
      const pane = await waitFor<HTMLElement>(".editor-pane");
      pane.style.setProperty("--link", "rgb(12, 34, 56)");
      pane.style.setProperty("--link-color", "rgb(255, 0, 0)");
      await nextFrames();
      const sourceLabel = await waitFor<HTMLElement>(".nota-link-source-label");
      const rendered = await waitFor<HTMLElement>(".ProseMirror a");
      assertEqual(
        getComputedStyle(sourceLabel).color,
        getComputedStyle(rendered).color,
        `source and rendered links use different colors: source=` +
          `${sourceLabel.closest(".nota-link-source")?.outerHTML ?? "missing"}, ` +
          `rendered=${rendered.outerHTML}`,
      );
      assertEqual(
        getComputedStyle(sourceLabel).color,
        "rgb(12, 34, 56)",
        "link source ignored the unified --link token",
      );
    },
  },
  {
    name: "a plugin-style whole-document replacement is undone in one step",
    async run() {
      await mount("用Nota写作");
      const before = serialized();
      const applied = editor!.replaceAllFromHost("用 Nota 写作");
      await nextFrames();
      assert(applied, "whole-document host replacement was not applied");
      assertEqual(serialized(), "用 Nota 写作", "whole-document replacement was not applied");
      editor!.runCommand("undo");
      await nextFrames();
      assertEqual(serialized(), before, "one undo did not restore the original document");
    },
  },
  {
    name: "a host replacement clears an active change preview before applying",
    async run() {
      await mount("before");
      editor!.setReview(
        {
          title: "Change preview",
          text: "after",
          accept: null,
          reject: null,
        },
        "diff",
      );
      await nextFrames();
      assert(
        document.querySelector(".nota-review") !== null,
        "the change preview did not become active",
      );
      const applied = editor!.replaceAllFromHost("after");
      await nextFrames();
      assert(applied, "whole-document host replacement was rejected");
      assertEqual(
        serialized(),
        "after",
        "an active preview blocked the host document replacement",
      );
      assert(
        document.querySelector(".nota-review") === null,
        "the host replacement left stale preview decorations active",
      );
    },
  },
  {
    name: "paragraph focus switches opacity without a full-opacity flash",
    async run() {
      const prose = await mount("Paragraph one.\n\nParagraph two.\n\nParagraph three.");
      editor!.setWritingModes({ focus: true, typewriter: false, focusScope: "paragraph" });
      editor!.restoreSelection({ anchor: 1, head: 1 });
      await nextFrames(16);

      const paragraphs = Array.from(
        prose.querySelectorAll<HTMLElement>(":scope > p"),
      ).filter((paragraph) => paragraph.textContent?.trim() !== "");
      assertEqual(paragraphs.length, 3, "paragraph focus fixture changed shape");
      const opacity = (element: HTMLElement) =>
        Number.parseFloat(getComputedStyle(element).opacity);
      const settled = paragraphs.map(opacity);
      assert(settled[0]! > 0.98, `focused paragraph started dim: ${settled[0]}`);
      assert(settled[1]! < 0.5, `unfocused paragraph started bright: ${settled[1]}`);

      const second = editorView!.state.doc.child(0).nodeSize + 1;
      editor!.restoreSelection({ anchor: second, head: second });
      await nextFrames(2);
      assert(opacity(paragraphs[0]!) < 0.5, "previous paragraph did not settle dim");
      assert(opacity(paragraphs[1]!) > 0.98, "focused paragraph did not settle bright");
    },
  },
  {
    name: "Knuth-Plass wraps WYSIWYG paragraphs without changing the source",
    async run() {
      const paragraph = "\u7532\u4e59\u4e19\u4e01".repeat(40);
      const source = `${paragraph}\n\nsecond paragraph`;
      await mount(source);
      const block = await waitFor<HTMLElement>(
        ".nota-kp-block[data-nota-kp='ready']",
        5000,
      );
      const breaks = block.querySelectorAll(".nota-kp-break br");
      assert(breaks.length > 0, "Knuth-Plass did not create visual line breaks");
      assertEqual(
        getComputedStyle(block).whiteSpace,
        "pre",
        "Knuth-Plass did not disable browser wrapping",
      );
      assertEqual(serialized(), source, "Knuth-Plass changed the Markdown source");

      await mount(source, { knuthPlass: false });
      await nextFrames(2);
      assertEqual(
        document.querySelector(".nota-kp-block"),
        null,
        "Knuth-Plass decorations remained after the setting was disabled",
      );
    },
  },
  {
    name: "copy and paste inside the document keeps rich text",
    async run() {
      await mount("你好 **世界**");
      const view = editorView;
      assert(view, "editor view is unavailable");
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3)),
      );
      await nextFrames();
      const copied = editor!.selection();
      assert(
        copied && copied.text.includes("你好"),
        `selection did not expose the copied text: ${JSON.stringify(copied)}`,
      );
      const end = view.state.doc.child(0).nodeSize - 1;
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, end)),
      );
      view.focus();
      await nextFrames();
      editor!.runCommand("insertClipboard", copied);
      await nextFrames();
      assertEqual(
        serialized(),
        "你好 **世界**你好",
        `copy/paste inside the document lost the copied content: copied=${JSON.stringify(copied)} doc=${JSON.stringify(view.state.doc.toJSON())}`,
      );
    },
  },
  {
    name: "pasting Markdown source keeps every soft newline and escape",
    async run() {
      const source = [
        "* 行首星号优先列表，不是强调",
        "*foo*bar",
        "foo_bar_baz",
        "a_*b*_c",
        "***triple***",
        "**a *b* c**",
        "\\*not italic\\*",
      ].join("\n");
      await mount("");
      await pasteText(
        source,
        `<meta charset="utf-8"><div>${source}</div>`,
      );
      await nextFrames();
      const prose = await waitFor<HTMLElement>(".ProseMirror");
      const view = editorView;
      assert(view, "editor view is unavailable");
      assert(
        view.state.doc.firstChild?.type.name === "bullet_list",
        `pasted Markdown did not become a list: doc=${JSON.stringify(view.state.doc.toJSON())}`,
      );
      let listBreaks = 0;
      view.state.doc.descendants((node) => {
        if (node.type.name === "hardbreak") listBreaks += 1;
        return true;
      });
      assertEqual(
        listBreaks,
        6,
        `pasted Markdown lost soft line breaks: markdown=${JSON.stringify(serialized())} doc=${JSON.stringify(view.state.doc.toJSON())}`,
      );
      assertEqual(
        prose.querySelectorAll('br[data-type="hardbreak"]').length,
        6,
        "pasted Markdown did not render six soft line breaks",
      );
      const escapeNodes = Array.from(
        prose.querySelectorAll<HTMLElement>(".nota-escape-char"),
      );
      assertEqual(escapeNodes.length, 2, "pasted Markdown lost escaped punctuation");
      assert(
        !Array.from(prose.querySelectorAll("em")).some((node) =>
          node.textContent?.includes("not italic"),
        ),
        `escaped stars became emphasis: html=${prose.innerHTML}`,
      );
      const firstMarkdown = serialized();
      assert(
        firstMarkdown.includes("a_*b*_c"),
        `pasted Markdown rewrote a_*b*_c: ${JSON.stringify(firstMarkdown)}`,
      );
      assert(
        firstMarkdown.includes("\\*not italic\\*"),
        `pasted Markdown lost escaped stars: ${JSON.stringify(firstMarkdown)}`,
      );
      let current = firstMarkdown;
      for (let cycle = 0; cycle < 3; cycle += 1) {
        const host = document.createElement("div");
        document.body.append(host);
        const sourceEditor = createSourceEditor({
          root: host,
          initialMarkdown: current,
          sourceOverflow: "wrap",
        });
        const sourceMarkdown = sourceEditor.getMarkdown();
        sourceEditor.destroy();
        host.remove();
        await mount(sourceMarkdown);
        const roundProse = await waitFor<HTMLElement>(".ProseMirror");
        assert(
          !Array.from(roundProse.querySelectorAll("em")).some((node) =>
            node.textContent?.includes("not italic"),
          ),
          `source/WYSIWYG cycle ${cycle + 1} turned escaped stars into emphasis: markdown=${JSON.stringify(serialized())} html=${roundProse.innerHTML}`,
        );
        assertEqual(
          roundProse.querySelectorAll('br[data-type="hardbreak"]').length,
          6,
          `source/WYSIWYG cycle ${cycle + 1} lost line breaks`,
        );
        assertEqual(
          serialized(),
          firstMarkdown,
          `source/WYSIWYG cycle ${cycle + 1} changed the Markdown source`,
        );
        current = serialized();
      }

      await mount("before");
      const undoSource = [
        "* 行首星号优先列表，不是强调",
        "*foo*bar",
        "foo_bar_baz",
        "a_*b*_c",
        "***triple***",
        "**a *b* c**",
        "\\*not italic\\*",
      ].join("\n");
      editor!.restoreSelection({ anchor: 7, head: 7 });
      await pasteText(
        undoSource,
        `<meta charset="utf-8"><div>${undoSource}</div>`,
      );
      await nextFrames();
      assert(
        serialized().includes("foo_bar_baz"),
        `undo fixture paste did not insert markdown: ${JSON.stringify(serialized())}`,
      );
      const undoProse = await waitFor<HTMLElement>(".ProseMirror");
      press(undoProse, "z", { ctrlKey: true, code: "KeyZ" });
      await nextFrames(2);
      assertEqual(
        serialized(),
        "before",
        "one Ctrl+Z did not undo pasted Markdown",
      );

      await mount("");
      await pasteText(
        undoSource,
        `<meta charset="utf-8"><div>${undoSource}</div>`,
      );
      await nextFrames();
      assert(serialized().length > 0, "empty-document undo fixture paste failed");
      press(await waitFor<HTMLElement>(".ProseMirror"), "z", {
        ctrlKey: true,
        code: "KeyZ",
      });
      await nextFrames(2);
      assertEqual(serialized(), "", "one Ctrl+Z did not undo pasted Markdown in an empty document");

      await mount("before");
      editor!.restoreSelection({ anchor: 7, head: 7 });
      await pasteText(
        undoSource,
        `<meta charset="utf-8"><div>${undoSource}</div>`,
      );
      await nextFrames();
      editor!.runCommand("undo");
      await nextFrames(2);
      assertEqual(
        serialized(),
        "before",
        "the edit.undo command did not undo pasted Markdown",
      );
    },
  },
  {
    name: "pasted plain text keeps a single soft newline through clipboard DOM parsing",
    async run() {
      await mount("");
      await pasteText("hello\nworld");
      await nextFrames();
      assertEqual(serialized(), "hello\nworld", "plain text paste changed the soft newline");
      const prose = await waitFor<HTMLElement>(".ProseMirror");
      assertEqual(
        prose.querySelectorAll('br[data-type="hardbreak"]').length,
        1,
        "plain text paste lost its rendered line break",
      );
    },
  },
  {
    name: "nested blockquote exit keeps the list item and its content",
    async run() {
      await mount("- > quote");
      const initialNested = JSON.stringify(editorView!.state.doc.toJSON());
      let quoteStart = -1;
      editorView!.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === "quote") quoteStart = pos;
        return true;
      });
      assert(quoteStart >= 0, `fixture did not contain quote text: ${initialNested}`);
      editor!.restoreSelection({ anchor: quoteStart, head: quoteStart });
      await nextFrames();
      await requestNativeKey("backspace-exit-quote-in-list");
      await nextFrames();
      const afterQuote = editorView!.state.doc;
      assert(
        afterQuote.firstChild?.type.name === "bullet_list",
        `leaving a blockquote removed the enclosing list: initial=${initialNested} after=${JSON.stringify(afterQuote.toJSON())}`,
      );
      assertEqual(
        serialized(),
        "- quote",
        `leaving a nested blockquote left unexpected content: source=${JSON.stringify(serialized())}`,
      );
    },
  },
  {
    name: "a fenced code block can be created inside a list item",
    async run() {
      const prose = await mount("- item");
      press(prose, "End");
      await nextFrames();
      await requestNativeKey("enter-new-list-item");
      await typeText("```js");
      await waitFor<HTMLElement>(".nota-fence-lang-popup");
      press(prose, "Enter");
      await nextFrames(6);
      const afterFence = JSON.stringify(editorView!.state.doc.toJSON());
      let fenceBlock = false;
      editorView!.state.doc.descendants((node) => {
        if (node.type.name === "code_block") fenceBlock = true;
        return true;
      });
      assert(
        fenceBlock,
        `committing a fence inside a list item did not create a code block: doc=${afterFence} markdown=${JSON.stringify(serialized())}`,
      );
      await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      await typeText("x");
      await nextFrames();
      const view = editorView!;
      let nestedCode = false;
      view.state.doc.descendants((node, pos) => {
        if (node.type.name !== "code_block") return true;
        const resolved = view.state.doc.resolve(pos);
        for (let depth = resolved.depth; depth > 0; depth -= 1) {
          if (resolved.node(depth).type.name === "list_item") nestedCode = true;
        }
        return true;
      });
      assert(
        nestedCode,
        `typing a fenced block inside a list item did not create a nested code block: ${serialized()}`,
      );
    },
  },
  {
    name: "native keyboard exits a code block between adjacent code blocks",
    async run() {
      await mount("```js\na\n```\n```js\nb\n```");
      const content = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      const codeView = CodeMirrorView.findFromDOM(content);
      assert(codeView, "first adjacent code block CodeMirror view is missing");
      codeView.dispatch({ selection: { anchor: codeView.state.doc.length } });
      codeView.focus();
      await nextFrames();
      await requestNativeKey("arrow-down-adjacent-code");
      await nextFrames(4);
      const view = editorView!;
      assertEqual(
        view.state.doc.child(1).type.name,
        "paragraph",
        "ArrowDown did not create a separator between adjacent code blocks",
      );
      await typeText("note");
      await nextFrames();
      assertEqual(
        serialized(),
        "```js\na\n```\n\nnote\n\n```js\nb\n```",
        "typing a separator between adjacent code blocks failed",
      );

      await mount("```js\n\n```\n```js\nb\n```");
      const emptyContent = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      const emptyView = CodeMirrorView.findFromDOM(emptyContent);
      assert(emptyView, "empty adjacent code block CodeMirror view is missing");
      emptyView.focus();
      await nextFrames();
      await requestNativeKey("enter-empty-adjacent-code-block");
      await nextFrames(4);
      assertEqual(
        editorView!.state.doc.child(1).type.name,
        "paragraph",
        "Enter in an empty code block did not create a separator before the next block",
      );

      await mount("```js\na\n```\n```js\nb\n```");
      const filledContent = await waitFor<HTMLElement>(".nota-code-cm .cm-content", 10000);
      const filledView = CodeMirrorView.findFromDOM(filledContent);
      assert(filledView, "filled adjacent code block CodeMirror view is missing");
      filledView.dispatch({ selection: { anchor: filledView.state.doc.length } });
      filledView.focus();
      await nextFrames();
      await requestNativeKey("enter-code-block-new-line");
      await nextFrames();
      await requestNativeKey("enter-code-block-exit-empty-line");
      await nextFrames(4);
      const afterDoubleEnter = serialized();
      const between = editorView!.state.doc.child(1).type.name;
      assertEqual(
        between,
        "paragraph",
        `pressing Enter twice did not leave a non-empty code block between adjacent blocks: ` +
          `markdown=${JSON.stringify(afterDoubleEnter)} active=${document.activeElement?.className ?? document.activeElement?.tagName ?? "none"}`,
      );
      await typeText("inserted");
      await nextFrames();
      assert(
        serialized().includes("inserted"),
        `typing between adjacent code blocks after Enter exit failed: ${serialized()}`,
      );
    },
  },
  {
    name: "inline code typed in the middle of bold keeps structure and moves the caret",
    async run() {
      await mount("**abcd**");
      const initialInline = JSON.stringify(editorView!.state.doc.toJSON());
      editor!.restoreSelection({ anchor: 5, head: 5 });
      await nextFrames();
      const beforeInline = JSON.stringify({ doc: editorView!.state.doc.toJSON(), range: editor!.selectionRange() });
      editor!.runCommand("inlineCode");
      await nextFrames();
      const afterMark = JSON.stringify({ doc: editorView!.state.doc.toJSON(), range: editor!.selectionRange() });
      await typeText("x");
      await nextFrames();
      assertEqual(
        serialized(),
        "**ab`x`cd**",
        `typing inline code in the middle of bold produced the wrong Markdown: initial=${initialInline} before=${beforeInline} afterMark=${afterMark} now=${JSON.stringify({doc: editorView!.state.doc.toJSON(), range: editor!.selectionRange()})}`,
      );
      const prose = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        prose.querySelector("strong code") !== null,
        `inline code was not nested inside bold: ${JSON.stringify(prose.innerHTML)}`,
      );
      const before = editor!.selectionRange();
      await requestNativeKey("arrow-left-inline-code-in-bold");
      await nextFrames();
      const after = editor!.selectionRange();
      assert(
        after.anchor < before.anchor,
        `caret did not move inside nested bold and inline code: ` +
          `${JSON.stringify({ before, after })}`,
      );
      await typeText("Z");
      await nextFrames();
      assert(
        serialized().includes("Z"),
        `typing after moving the caret inside nested marks failed: ${serialized()}`,
      );

      await mount("**abcd**");
      editor!.restoreSelection({ anchor: 5, head: 5 });
      await nextFrames();
      await typeText("`x`");
      await nextFrames();
      assertEqual(
        serialized(),
        "**ab`x`cd**",
        "typing literal backticks in the middle of bold produced the wrong Markdown",
      );
      const literalProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        literalProse.querySelector("strong code") !== null,
        `typed inline code was not nested inside bold: ${JSON.stringify(literalProse.innerHTML)}`,
      );

      await mount("**abcd**");
      editor!.restoreSelection({ anchor: 4, head: 6 });
      await nextFrames();
      editor!.runCommand("inlineCode");
      await nextFrames();
      assertEqual(
        serialized(),
        "**a`bc`d**",
        "wrapping selected text with inline code inside bold produced the wrong Markdown",
      );
      const selectedProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        selectedProse.querySelector("strong code") !== null,
        `selected inline code was not nested inside bold: ${JSON.stringify(selectedProse.innerHTML)}`,
      );
      const selectedBefore = editor!.selectionRange();
      await requestNativeKey("arrow-right-inline-code-selection");
      await nextFrames();
      const selectedAfter = editor!.selectionRange();
      assert(
        selectedAfter.anchor !== selectedBefore.anchor ||
          selectedAfter.head !== selectedBefore.head,
        `caret did not move after wrapping inline code in bold: ` +
          `${JSON.stringify({ selectedBefore, selectedAfter })}`,
      );
    },
  },
  {
    name: "underscore emphasis and strong keep underscore markers and move the caret",
    async run() {
      await mount("");
      await typeText("__bold__");
      await nextFrames();
      assertEqual(serialized(), "__bold__", "typed underscore strong changed its source");
      const strongProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        strongProse.querySelector("strong")?.textContent === "bold",
        `typed underscore strong did not render a strong element: ${strongProse.innerHTML}`,
      );
      const strongMarkers = Array.from(
        strongProse.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        strongMarkers.length >= 4 && strongMarkers.every((text) => text === "_"),
        `underscore strong rendered wrong markers: ${JSON.stringify(strongMarkers)}`,
      );
      const beforeStrong = editor!.selectionRange();
      await requestNativeKey("arrow-left-underscore-strong");
      await nextFrames();
      const afterStrong = editor!.selectionRange();
      assert(
        afterStrong.anchor < beforeStrong.anchor,
        `caret did not move through underscore strong: ` +
          `${JSON.stringify({ beforeStrong, afterStrong })}`,
      );

      await mount("");
      await typeText("_italic_");
      await nextFrames();
      assertEqual(serialized(), "_italic_", "typed underscore emphasis changed its source");
      const emphasisProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        emphasisProse.querySelector("em")?.textContent === "italic",
        `typed underscore emphasis did not render an em element: ${emphasisProse.innerHTML}`,
      );
      const emphasisMarkers = Array.from(
        emphasisProse.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        emphasisMarkers.length >= 2 && emphasisMarkers.every((text) => text === "_"),
        `underscore emphasis rendered wrong markers: ${JSON.stringify(emphasisMarkers)}`,
      );
      const beforeEmphasis = editor!.selectionRange();
      await requestNativeKey("arrow-left-underscore-emphasis");
      await nextFrames();
      const afterEmphasis = editor!.selectionRange();
      assert(
        afterEmphasis.anchor < beforeEmphasis.anchor,
        `caret did not move through underscore emphasis: ` +
          `${JSON.stringify({ beforeEmphasis, afterEmphasis })}`,
      );

      await mount("你好");
      press(await waitFor<HTMLElement>(".ProseMirror"), "End");
      await nextFrames();
      await typeText("__粗体__和_斜体_");
      await nextFrames();
      assertEqual(
        serialized(),
        "你好__粗体__和_斜体_",
        "typing CJK underscore marks changed the source",
      );
      const cjkProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(cjkProse.querySelector("strong")?.textContent === "粗体", "CJK underscore strong missing");
      assert(cjkProse.querySelector("em")?.textContent === "斜体", "CJK underscore emphasis missing");
      const textPosition = (needle: string, inside = 1): number => {
        let found = -1;
        editorView!.state.doc.descendants((node, pos) => {
          if (found < 0 && node.isText && node.text?.includes(needle)) {
            found = pos + node.text.indexOf(needle) + Math.min(inside, needle.length);
          }
          return true;
        });
        return found;
      };
      const strongPos = textPosition("粗体");
      assert(strongPos >= 0, "CJK underscore strong text position was not found");
      editor!.restoreSelection({ anchor: strongPos, head: strongPos });
      await nextFrames();
      const activeStrongMarkers = Array.from(
        cjkProse.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        activeStrongMarkers.length > 0 &&
          activeStrongMarkers.every((text) => /^_+$/.test(text)),
        `CJK underscore strong active markers used stars or disappeared: ${JSON.stringify(activeStrongMarkers)}`,
      );
      const emphasisPos = textPosition("斜体");
      assert(emphasisPos >= 0, "CJK underscore emphasis text position was not found");
      editor!.restoreSelection({ anchor: emphasisPos, head: emphasisPos });
      await nextFrames();
      const activeEmphasisMarkers = Array.from(
        cjkProse.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        activeEmphasisMarkers.length > 0 &&
          activeEmphasisMarkers.every((text) => /^_+$/.test(text)),
        `CJK underscore emphasis active markers used stars or disappeared: ${JSON.stringify(activeEmphasisMarkers)}`,
      );
      const beforeCjkMove = editor!.selectionRange();
      await requestNativeKey("arrow-left-underscore-cjk");
      await nextFrames();
      const afterCjkMove = editor!.selectionRange();
      assert(
        afterCjkMove.anchor < beforeCjkMove.anchor,
        `caret did not move inside CJK underscore emphasis: ` +
          `${JSON.stringify({ beforeCjkMove, afterCjkMove })}`,
      );

      await mount("___local___");
      await nextFrames();
      assertEqual(serialized(), "___local___", "loaded nested underscore marks changed source");
      const nestedProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        nestedProse.querySelector("strong em, em strong") !== null,
        `nested underscore bold/italic did not render: ${nestedProse.innerHTML}`,
      );
      const nestedPos = textPosition("local");
      assert(nestedPos >= 0, "nested underscore text position was not found");
      editor!.restoreSelection({ anchor: nestedPos, head: nestedPos });
      await nextFrames();
      const nestedMarkers = Array.from(
        nestedProse.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        nestedMarkers.length > 0 && nestedMarkers.every((text) => /^_+$/.test(text)),
        `nested underscore active marks showed asterisks: ${JSON.stringify(nestedMarkers)}`,
      );
      const beforeNestedMove = editor!.selectionRange();
      await requestNativeKey("arrow-left-underscore-nested");
      await nextFrames();
      const afterNestedMove = editor!.selectionRange();
      assert(
        afterNestedMove.anchor < beforeNestedMove.anchor,
        `caret did not move inside nested underscore marks: ` +
          `${JSON.stringify({ beforeNestedMove, afterNestedMove })}`,
      );

      await mount("", { autoPair: true });
      const autoTrace: string[] = [];
      for (const char of "_word_") {
        await typeText(char);
        autoTrace.push(`${char}:${serialized()}`);
      }
      await nextFrames();
      assertEqual(
        serialized(),
        "_word_",
        `auto-paired underscore emphasis changed the source: ${JSON.stringify(autoTrace)}`,
      );
      const autoEmProse = await waitFor<HTMLElement>(".ProseMirror");
      assert(
        autoEmProse.querySelector("em")?.textContent === "word",
        `auto-paired underscore emphasis did not render: ${autoEmProse.innerHTML}`,
      );
      const autoEmMarkers = Array.from(
        autoEmProse.querySelectorAll<HTMLElement>(".nota-syntax-marker"),
      ).map((marker) => marker.textContent ?? "");
      assert(
        autoEmMarkers.length === 0 || autoEmMarkers.every((text) => /^_+$/.test(text)),
        `auto-paired underscore emphasis showed asterisks: ${JSON.stringify(autoEmMarkers)}`,
      );

      await mount("", { autoPair: true });
      await typeText("__bold__");
      await nextFrames();
      assertEqual(serialized(), "__bold__", "auto-paired underscore strong changed the source");
    },
  },
  {
    name: "shell clipboard copies and pastes rich text through the Tauri fallback",
    async run() {
      await mount("你好 **世界**。");
      resetMockClipboard();
      const sink: { current: ReturnType<typeof useClipboard> | null } = { current: null };
      const mountPoint = document.createElement("div");
      document.body.append(mountPoint);
      const root = createRoot(mountPoint);
      const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
      try {
        flushSync(() => root.render(createElement(ClipboardProbe, { sink })));
        await nextFrames();
        const clipboard = sink.current;
        assert(clipboard, "clipboard probe did not mount");
        Object.defineProperty(navigator, "clipboard", {
          value: undefined,
          configurable: true,
        });
        editor!.restoreSelection({ anchor: 1, head: 3 });
        await nextFrames();
        assert(await clipboard.copy(), "clipboard copy returned false");
        assert(
          mockClipboardText === "你好" && mockClipboardHtml.includes("你好"),
          `copy did not write both text and HTML: text=${JSON.stringify(mockClipboardText)} html=${JSON.stringify(mockClipboardHtml)}`,
        );
        const end = editorView!.state.doc.child(0).nodeSize - 1;
        editor!.restoreSelection({ anchor: end, head: end });
        await nextFrames();
        await clipboard.pasteFromClipboard();
        await nextFrames();
        assertEqual(
          serialized(),
          "你好 **世界**。你好",
          "shell clipboard paste did not insert the copied text",
        );
      } finally {
        if (originalClipboard) {
          Object.defineProperty(navigator, "clipboard", originalClipboard);
        } else {
          delete (navigator as { clipboard?: unknown }).clipboard;
        }
        root.unmount();
        mountPoint.remove();
        resetMockClipboard();
      }
    },
  },
];

function assertValueForEasterEgg(value: unknown): asserts value {
  if (!value) throw new Error("the bazaar easter egg disappeared from the E2E bundle");
}

function encodeResult(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function writeReport(results: TestResult[]): void {
  const failed = results.filter((result) => !result.passed);
  resultReport.dataset.status = failed.length === 0 ? "passed" : "failed";
  resultReport.dataset.count = String(results.length);
  resultReport.dataset.report = encodeResult(results);
  resultReport.textContent = results
    .map((result) => `${result.passed ? "PASS" : "FAIL"} ${result.name}${result.passed ? "" : `\n  ${result.detail}`}`)
    .join("\n");
}

async function main(): Promise<void> {
  const results: TestResult[] = [];
  const only = new URLSearchParams(window.location.search).get("only")?.trim() ?? "";
  const selected = only ? tests.filter((test) => test.name.includes(only)) : tests;
  if (!selected.length) throw new Error(`No E2E scenario matched ${JSON.stringify(only)}`);
  for (const test of selected) {
    document.title = `RUNNING ${test.name}`;
    resultReport.textContent = `RUNNING ${test.name}`;
    try {
      await test.run();
      results.push({ name: test.name, passed: true, detail: "" });
    } catch (error) {
      results.push({
        name: test.name,
        passed: false,
        detail: error instanceof Error ? error.stack ?? error.message : String(error),
      });
    }
  }
  editor?.destroy();
  writeReport(results);
}

if (new URLSearchParams(window.location.search).get("webkitProbe") === "1") {
  let frontMatterRoot: ReturnType<typeof createRoot> | null = null;
  let frontMatterHost: HTMLElement | null = null;
  let frontMatterBody = "";
  let webkitSource: ReturnType<typeof createSourceEditor> | null = null;
  let imeBridgeRoot: ReturnType<typeof createRoot> | null = null;
  let imeBridgeHost: HTMLElement | null = null;
  Object.assign(window, {
    __notaWebkitProbe: {
      async mount(markdown = "", options: Parameters<typeof mount>[1] = {}) {
        await mount(markdown, options);
        return serialized();
      },
      async pasteClipboard(text: string, html = "") {
        await pasteText(text, html);
        return serialized();
      },
      async openInlineMathSource(markdown = "$x$", options = {}) {
        await mount(markdown, options);
        const input = await openInlineMath();
        input.setSelectionRange(input.value.length, input.value.length);
        return document.activeElement === input;
      },
      async setInlineMathSource(value: string, cursor = value.length) {
        const input = document.querySelector<HTMLInputElement>(
          ".nota-math-inline .nota-math-source",
        );
        if (!input) return null;
        input.focus();
        input.value = value;
        input.setSelectionRange(cursor, cursor);
        input.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertText",
            data: value.slice(-1),
          }),
        );
        await nextFrames(2);
        const popup = document.querySelector<HTMLElement>(".nota-math-suggest");
        return {
          hidden: popup?.hidden ?? true,
          names: Array.from(
            document.querySelectorAll<HTMLElement>(".nota-math-suggest-name"),
          ).map((item) => item.textContent ?? ""),
          selected:
            popup?.querySelector<HTMLElement>(
              ".nota-math-suggest-on .nota-math-suggest-name",
            )?.textContent ?? "",
          activeId: input.getAttribute("aria-activedescendant"),
          focus: document.activeElement === input,
          markdown: serialized(),
        };
      },
      undoShortcut() {
        const target = document.querySelector<HTMLElement>(".ProseMirror");
        if (!target) return false;
        const event = new KeyboardEvent("keydown", {
          key: "z",
          code: "KeyZ",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      },
      async prepareLiteralParagraphForPointerPromotion() {
        await mount("Target paragraph");
        const view = editorView;
        if (!view) throw new Error("editor view is unavailable");
        const paragraph = view.state.schema.nodes.paragraph;
        if (!paragraph) throw new Error("paragraph node is unavailable");
        const literal = paragraph.create(
          null,
          view.state.schema.text("**1**"),
        );
        const insert = view.state.tr.insert(0, literal);
        insert.setSelection(TextSelection.create(insert.doc, 5));
        insert.setMeta("nota-mark-hint-literal", true);
        view.dispatch(insert);
        return true;
      },
      knuthPlassState() {
        const block = document.querySelector<HTMLElement>(".nota-kp-block");
        return {
          markdown: serialized(),
          found: block !== null,
          breaks: block?.querySelectorAll(".nota-kp-break br").length ?? 0,
          whiteSpace: block ? getComputedStyle(block).whiteSpace : "",
        };
      },
      markdown: serialized,
      html: () => document.querySelector(".ProseMirror")?.innerHTML ?? "",
      applyTheme(css: string | null) {
        applyDocTheme(css);
        return true;
      },
      selectCodeBlockAll() {
        const dom = document.querySelector<HTMLElement>(".nota-code-cm");
        const view = dom ? CodeMirrorView.findFromDOM(dom) : null;
        if (!view) return false;
        view.dispatch({
          selection: { anchor: 0, head: view.state.doc.length },
        });
        return true;
      },
      inputState: () =>
        editorView
          ? {
              composing: editorView.composing,
              compositionEndedAt: (
                editorView as unknown as {
                  input?: { compositionEndedAt?: number };
                }
              ).input?.compositionEndedAt,
            }
          : null,
      selectionRange: () => editor?.selectionRange() ?? null,
      selectAll() {
        const view = editorView;
        if (!view) throw new Error("editor view is unavailable");
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(
              view.state.doc,
              1,
              view.state.doc.content.size - 1,
            ),
          ),
        );
        return true;
      },
      restoreSelection: (anchor: number, head: number) =>
        editor?.restoreSelection({ anchor, head }),
      showChangePreview: (text: string) => {
        editor?.setReview(
          {
            title: "Change preview",
            text,
            accept: null,
            reject: null,
          },
          "diff",
        );
        return document.querySelector(".nota-review") !== null;
      },
      replaceAllFromHost: (markdown: string) =>
        editor?.replaceAllFromHost(markdown) ?? false,
      domSelection: () => {
        const selection = window.getSelection();
        return selection
          ? {
              anchor: selection.anchorOffset,
              focus: selection.focusOffset,
              anchorText: selection.anchorNode?.textContent ?? "",
              anchorParent:
                selection.anchorNode?.parentElement?.outerHTML ?? "",
            }
          : null;
      },
      setMarkdown: (markdown: string) => editor?.setMarkdown(markdown),
      focus: () => editor?.focus(),
      destroy: () => editor?.destroy(),
      mountSource(markdown: string) {
        webkitSource?.destroy();
        webkitSource = null;
        editor?.destroy();
        editor = null;
        editorHost.replaceChildren();
        const pane = document.createElement("div");
        pane.className = "editor-pane editor-pane-source";
        pane.style.width = "520px";
        const root = document.createElement("div");
        root.className = "editor-mount";
        pane.append(root);
        editorHost.append(pane);
        webkitSource = createSourceEditor({
          root,
          initialMarkdown: markdown,
          sourceOverflow: "wrap",
        });
        webkitSource.focusAtStart();
        return true;
      },
      sourceState() {
        const content = document.querySelector<HTMLElement>(".cm-content");
        const line = document.querySelector<HTMLElement>(".cm-line");
        const scroller = document.querySelector<HTMLElement>(".cm-scroller");
        const lineNumber = [...document.querySelectorAll<HTMLElement>(
          ".cm-lineNumbers .cm-gutterElement",
        )].find(
          (element) =>
            element.textContent?.trim() &&
            element.getBoundingClientRect().height > 0,
        );
        const lineBox = line?.getBoundingClientRect();
        const numberBox = lineNumber?.getBoundingClientRect();
        const contentBox = content?.getBoundingClientRect();
        const scrollerBox = scroller?.getBoundingClientRect();
        return {
          lineWrapping: content?.classList.contains("cm-lineWrapping") ?? false,
          lineHeight: line ? Number.parseFloat(getComputedStyle(line).lineHeight) : 0,
          lineBoxHeight: lineBox?.height ?? 0,
          contentWidth: contentBox?.width ?? 0,
          scrollWidth: scroller?.scrollWidth ?? 0,
          clientWidth: scroller?.clientWidth ?? 0,
          lineTop: lineBox?.top ?? 0,
          lineNumberTop: numberBox?.top ?? 0,
          lineNumberLeft: numberBox?.left ?? 0,
          lineNumberRight: numberBox?.right ?? 0,
          contentLeft: contentBox?.left ?? 0,
          scrollerLeft: scrollerBox?.left ?? 0,
        };
      },
      sourceMarkdown: () => webkitSource?.getMarkdown() ?? null,
      mountImeBridge() {
        imeBridgeRoot?.unmount();
        imeBridgeHost?.remove();
        imeBridgeHost = document.createElement("div");
        document.body.append(imeBridgeHost);
        imeBridgeRoot = createRoot(imeBridgeHost);
        flushSync(() =>
          imeBridgeRoot!.render(createElement(ImeBridgeProbe)),
        );
        return "__TAURI_INTERNALS__" in window;
      },
      destroyImeBridge() {
        imeBridgeRoot?.unmount();
        imeBridgeRoot = null;
        imeBridgeHost?.remove();
        imeBridgeHost = null;
      },
      setSourceOverflow(overflow: "wrap" | "horizontal") {
        webkitSource?.setSourceOverflow(overflow);
        return true;
      },
      destroySource() {
        webkitSource?.destroy();
        webkitSource = null;
        editorHost.replaceChildren();
      },
      resetImagePreviewReads: () => {
        imagePreviewReads.length = 0;
      },
      imagePreviewReads: () => [...imagePreviewReads],
      async mountFrontMatter(markdown = "") {
        editor?.destroy();
        editor = null;
        editorHost.replaceChildren();
        frontMatterRoot?.unmount();
        frontMatterHost?.remove();
        frontMatterBody = "";

        frontMatterHost = document.createElement("div");
        frontMatterHost.className = "editor-pane";
        frontMatterHost.style.position = "fixed";
        frontMatterHost.style.inset = "16px auto auto 16px";
        frontMatterHost.style.width = "560px";
        frontMatterHost.style.zIndex = "1000";
        const mountPoint = document.createElement("div");
        frontMatterHost.append(mountPoint);
        document.body.append(frontMatterHost);

        frontMatterRoot = createRoot(mountPoint);
        const bannerRef = createRef<FrontMatterBannerHandle>();
        flushSync(() => {
          frontMatterRoot!.render(
            createElement(FrontMatterBanner, {
              show: true,
              writeFrontMatter: (body) => {
                frontMatterBody = body ?? "";
              },
              ref: bannerRef,
            }),
          );
        });
        flushSync(() => bannerRef.current?.sameStep(markdown));
        await nextFrames(3);
        return true;
      },
      frontMatterState() {
        const source = document.querySelector<HTMLElement>(
          ".editor-frontmatter .cm-editor",
        );
        const caret = source?.querySelector<HTMLElement>(".cm-cursor-primary");
        const layer = source?.querySelector<HTMLElement>(".cm-cursorLayer");
        const shared = document.querySelector<HTMLElement>(
          ".nota-blink-caret.nota-blink-caret-on",
        );
        const caretStyle = caret ? getComputedStyle(caret) : null;
        const layerStyle = layer ? getComputedStyle(layer) : null;
        const box = caret?.getBoundingClientRect();
        const sharedBox = shared?.getBoundingClientRect();
        return {
          body: frontMatterBody,
          focused: source?.classList.contains("cm-focused") === true,
          active: document.activeElement?.className ?? document.activeElement?.tagName ?? "",
          caret: Boolean(caret),
          display: caretStyle?.display ?? "",
          border: caretStyle?.borderLeftWidth ?? "",
          color: caretStyle?.borderLeftColor ?? "",
          visibility: caretStyle?.visibility ?? "",
          animation: layerStyle?.animationName ?? "",
          width: box?.width ?? 0,
          height: box?.height ?? 0,
          shared: Boolean(shared),
          sharedWidth: sharedBox?.width ?? 0,
          sharedHeight: sharedBox?.height ?? 0,
        };
      },
      destroyFrontMatter() {
        frontMatterRoot?.unmount();
        frontMatterRoot = null;
        frontMatterHost?.remove();
        frontMatterHost = null;
      },
    },
  });
} else {
  void main().catch((error: unknown) => {
    resultReport.dataset.status = "failed";
    resultReport.dataset.count = "0";
    resultReport.dataset.report = encodeResult([
      {
        name: "E2E harness",
        passed: false,
        detail: error instanceof Error ? error.stack ?? error.message : String(error),
      },
    ]);
    resultReport.textContent = `FAIL E2E harness\n${String(error)}`;
  });
}
