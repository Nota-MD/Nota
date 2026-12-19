






import { coreTranslate as t } from "./core-host";
import type { codeBlockEditor } from "./code-block-cm";
import { createCommandTable } from "./math-commands";
import type { MathRenderOptions } from "./math-options";
import { renderCommonStyle } from "./mathjax-runtime";
import {
  createProposalBox,
  useOptionDrawPreview,
  type CreateProposalBox,
} from "./math-suggest";

const numberLearnLanguage = new Set(["math", "latex", "tex"]);

export function isMathCodeLanguage(language: string): boolean {
  return numberLearnLanguage.has(language.trim().toLowerCase());
}

export interface NumberLearnCodeOutput {
  readonly element: HTMLElement;
  sameStep: (source: string) => void;
}

export interface MathCodeSuggestions {
  feed: (source: string, cursor: number) => void;
  keypress: (event: KeyboardEvent) => boolean;
  close: () => void;
  destroy: () => void;
}

export function createMathCodeSuggestions(
  options: MathRenderOptions,
  getEditor: () => codeBlockEditor | null,
  getLanguage: () => string,
  commit: (source: string, cursor: number) => void,
): MathCodeSuggestions {
  let proposal: CreateProposalBox | null = null;
  const placeProposal = (element: HTMLElement) => {
    const editor = getEditor();
    if (!editor) return;
    editor.view.requestMeasure({
      key: element,
      read: (view) => {
        const cursor = view.state.selection.main.head;
        return {
          coords: view.coordsAtPos(cursor),
          width: element.getBoundingClientRect().width || 360,
          height: element.getBoundingClientRect().height || 240,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        };
      },
      write: (measure) => {
        if (!element.isConnected || element.hidden) return;
        const { coords, width, height, viewportWidth, viewportHeight } = measure;
        const left = coords
          ? Math.max(8, Math.min(coords.left, viewportWidth - width - 8))
          : 8;
        let top = coords ? coords.bottom + 4 : 40;
        if (top + height > viewportHeight - 8) {
          top = Math.max(8, (coords?.top ?? top) - height - 6);
        }
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
      },
    });
  };
  const ensureProposal = (): CreateProposalBox => {
    if (proposal) return proposal;
    const table2 = createCommandTable(
      Object.keys(options.macros ?? {}).length > 0,
    );
    proposal = createProposalBox({
      table2,
      inline: false,
      position: placeProposal,
      drawPreview: useOptionDrawPreview(options),
      receiveBelowAfter: (next) => {
        const editor = getEditor();
        if (!editor) return;
        editor.setText(next.source);
        editor.setSelection(next.cursor, next.cursor);
        commit(next.source, next.cursor);
        editor.clusterFocus();
      },
      reportActivity: (id) => {
        const target = getEditor()?.view.contentDOM;
        if (!target) return;
        if (id) target.setAttribute("aria-activedescendant", id);
        else target.removeAttribute("aria-activedescendant");
      },
    });
    const source2 = getEditor()?.view.contentDOM;
    const view = source2?.ownerDocument.defaultView;
    const mathFont = source2
      ? view?.getComputedStyle(source2).getPropertyValue("--font-math").trim()
      : "";
    if (mathFont) proposal.element.style.setProperty("--font-math", mathFont);
    document.body.append(proposal.element);
    return proposal;
  };
  const close = () => proposal?.close4();

  return {
    feed: (source, cursor) => {
      if (!isMathCodeLanguage(getLanguage())) {
        close();
        return;
      }
      ensureProposal().feed(source, cursor);
    },
    keypress: (event) => {
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        !isMathCodeLanguage(getLanguage()) ||
        !proposal?.keypress(event.key).consume
      ) {
        return false;
      }
      event.preventDefault();
      event.stopPropagation();
      return true;
    },
    close,
    destroy: () => {
      proposal?.close4();
      proposal?.element.remove();
      proposal = null;
    },
  };
}


export function createNumberLearnCodeOutput(options: MathRenderOptions = {}): NumberLearnCodeOutput {
  const element = document.createElement("pre");
  element.className =
    "nota-code-math-preview nota-code-theme-surface nota-source-surface md-fences ty-contain-cm";
  element.contentEditable = "false";
  const output = document.createElement("div");
  output.className = "nota-code-math-render";
  element.append(output);
  let representNumber = 0;

  return {
    element,
    sameStep: (source) => {
      const source2 = source.trim();
      const selfOfRepresentNumber = ++representNumber;
      if (!source2) {
        element.hidden = true;
        element.dataset.state = "empty";
        output.textContent = `< ${t("Empty Math Block")} >`;
        return;
      }
      element.hidden = false;
      element.dataset.state = "loading";
      output.textContent = "";
      void renderCommonStyle(source2, output, { ...options, displayMode: true, throwOnError: false })
        .then((error) => {
          if (selfOfRepresentNumber === representNumber) {
            element.dataset.state = error ? "error" : "ready";
          }
        })
        .catch(() => {
          if (selfOfRepresentNumber !== representNumber) return;
          element.dataset.state = "error";
          output.textContent = source2;
        });
    },
  };
}







export function convertMathCodeBlocks(markdown: string): string {
  const rows = markdown.split("\n");
  const output: string[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const line = rows[i] ?? "";
    const openingFence = line.match(/^\s*(`{3,}|~{3,})\s*([^\s{]+)?/);
    const fence = openingFence?.[1];
    const language = openingFence?.[2] ?? "";
    if (!fence || !isMathCodeLanguage(language)) {
      output.push(line);
      continue;
    }

    const fenceChar = fence[0] === "\u0060" ? "\u0060" : "~";
    const close = new RegExp(`^\\s*${fenceChar}{${fence.length},}\\s*$`);
    let end = i + 1;
    while (end < rows.length && !close.test(rows[end] ?? "")) end += 1;
    if (end >= rows.length) {
      output.push(line);
      continue;
    }

    output.push("$$", ...rows.slice(i + 1, end), "$$");
    i = end;
  }

  return output.join("\n");
}
