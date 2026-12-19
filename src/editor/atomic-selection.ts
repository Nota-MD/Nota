import { NodeSelection, Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

const selectionClass = "nota-in-text-selection";
const atomicSelector = ".nota-math-render";
const typingSurfaceSelector = ".cm-editor, input, textarea";

function hasAtomicContent(target: HTMLElement): boolean {
  return target.querySelector("mjx-container, svg, .nota-math-result") !== null;
}

function atomicTarget(dom: Node | null): HTMLElement | null {
  if (!(dom instanceof HTMLElement)) return null;
  if (dom.matches(atomicSelector)) return dom;
  return dom.querySelector<HTMLElement>(atomicSelector);
}

function markTarget(target: HTMLElement | null, marked: Set<HTMLElement>): void {
  if (!target || marked.has(target) || !hasAtomicContent(target)) return;
  target.classList.add(selectionClass);
  marked.add(target);
}

function clearAtomicSelection(root: HTMLElement): void {
  for (const target of root.querySelectorAll<HTMLElement>(`.${selectionClass}`)) {
    target.classList.remove(selectionClass);
  }
}

function rangeContainsNode(range: Range, target: Node): boolean {
  const targetRange = target.ownerDocument?.createRange();
  if (!targetRange) return false;
  targetRange.selectNode(target);
  return (
    range.compareBoundaryPoints(Range.START_TO_START, targetRange) <= 0 &&
    range.compareBoundaryPoints(Range.END_TO_END, targetRange) >= 0
  );
}

function syncAtomicSelection(view: EditorView): void {
  const root = view.dom;
  clearAtomicSelection(root);

  const ownerDocument = root.ownerDocument;
  const active = ownerDocument.activeElement;
  if (
    active instanceof Element &&
    root.contains(active) &&
    active.closest(typingSurfaceSelector)
  ) {
    return;
  }

  const marked = new Set<HTMLElement>();
  const selection = ownerDocument.getSelection();
  let domSelectionHandled = false;
  if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
    const range = selection.getRangeAt(0);
    if (root.contains(range.startContainer) || root.contains(range.endContainer)) {
      domSelectionHandled = true;
      for (const target of root.querySelectorAll<HTMLElement>(atomicSelector)) {
        if (rangeContainsNode(range, target)) markTarget(target, marked);
      }
    }
  }

  if (domSelectionHandled) return;

  const editorSelection = view.state.selection;
  if (editorSelection instanceof NodeSelection) {
    markTarget(atomicTarget(view.nodeDOM(editorSelection.from)), marked);
  }
}

export const atomicSelection = $prose(
  () =>
    new Plugin({
      key: new PluginKey("nota-atomic-selection"),
      view: (editorView) => {
        let frame = 0;
        const schedule = () => {
          if (frame) return;
          frame = window.requestAnimationFrame(() => {
            frame = 0;
            syncAtomicSelection(editorView);
          });
        };
        editorView.dom.ownerDocument.addEventListener(
          "selectionchange",
          schedule,
        );
        schedule();
        return {
          update: (view, previous) => {
            if (view.state.doc !== previous.doc || view.state.selection !== previous.selection) {
              schedule();
            }
          },
          destroy: () => {
            if (frame) window.cancelAnimationFrame(frame);
            editorView.dom.ownerDocument.removeEventListener(
              "selectionchange",
              schedule,
            );
            clearAtomicSelection(editorView.dom);
          },
        };
      },
    }),
);
