import type { EditorState } from "@milkdown/kit/prose/state";
import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";

import {
  acquireCaretOverlay,
  type CaretOverlayHandle,
} from "@/editor/caret-overlay";
import { textCaretOwner } from "@/editor/caret-ownership";
const imeComposingClass = "nota-ime-composing";

/**
 * Keep carets inside a text line.
 *
 * Headings keep the caret proportional to their own text metrics. Inline
 * images and other tall atoms can make `coordsAtPos` report the whole atom
 * height; that is not a caret, so pathological heights fall back to one body
 * text line.
 */
export function caretHeightInLine(
  _nodeType: string,
  naturalHeight: number,
  baseFontSize: number,
): number {
  const safeHeight = Number.isFinite(naturalHeight) ? Math.max(12, naturalHeight) : 12;
  if (!Number.isFinite(baseFontSize) || baseFontSize <= 0) {
    return safeHeight;
  }
  const bodyLineHeight = Math.max(12, baseFontSize * 1.2);
  if (safeHeight > Math.max(64, baseFontSize * 3)) {
    return Math.round(Math.min(safeHeight, bodyLineHeight));
  }
  return safeHeight;
}

/**
 * Pathological caret heights are anchored at the top of the atom instead of
 * being centered inside it. Centering a text-height caret in a tall image puts
 * it halfway down the image, far from the text boundary the user is editing.
 */
export function caretTopInLine(
  naturalHeight: number,
  caretHeight: number,
  coordinateTop: number,
  baseFontSize: number,
): number {
  if (
    !Number.isFinite(naturalHeight) ||
    !Number.isFinite(baseFontSize) ||
    baseFontSize <= 0 ||
    naturalHeight > Math.max(64, baseFontSize * 3)
  ) {
    return coordinateTop;
  }
  return coordinateTop + (naturalHeight - caretHeight) / 2;
}

export interface CaretCoordinate {
  left: number;
  top: number;
  bottom: number;
}

export interface InlineMathBoundary {
  position: number;
  side: "before" | "after";
}

export interface InlineSyntaxBoundary {
  position: number;
  side: "before" | "after";
}

/** Locate a collapsed caret immediately before or after inline math. */
export function inlineMathBoundary(state: EditorState): InlineMathBoundary | null {
  if (!state.selection.empty) return null;
  const { $from } = state.selection;
  const before = $from.nodeBefore;
  if (before?.type.name === "math_inline") {
    return { position: state.selection.from - before.nodeSize, side: "after" };
  }
  const after = $from.nodeAfter;
  if (after?.type.name === "math_inline") {
    return { position: state.selection.from, side: "before" };
  }
  return null;
}

/** Locate a collapsed caret immediately before or after a source marker atom. */
export function inlineSyntaxBoundary(state: EditorState): InlineSyntaxBoundary | null {
  if (!state.selection.empty) return null;
  const { $from } = state.selection;
  const before = $from.nodeBefore;
  if (before?.type.name === "notaSyntax") {
    return {
      position: state.selection.from - before.nodeSize,
      side: "after",
    };
  }
  const after = $from.nodeAfter;
  if (after?.type.name === "notaSyntax") {
    return { position: state.selection.from, side: "before" };
  }
  return null;
}

/** Pick the first coordinate that has a real horizontal and vertical box. */
export function usableCaretCoordinate(
  candidates: readonly (CaretCoordinate | null | undefined)[],
): CaretCoordinate | null {
  for (const coordinate of candidates) {
    if (!coordinate) continue;
    if (![coordinate.left, coordinate.top, coordinate.bottom].every(Number.isFinite)) {
      continue;
    }
    if (coordinate.bottom > coordinate.top) return coordinate;
  }
  return null;
}


export function shouldShowBodyCaret(state: EditorState): boolean {
  const selection = state.selection;
  if (!selection.empty) return false;
  const parent = selection.$head.parent;
  // Link source text is code-like so Markdown punctuation stays literal, but
  // it is edited directly in the document and still needs the body caret.
  if (parent.type.spec.code && parent.type.name !== "notaLinkSource") return false;
  // `notaSyntax` is an inline marker atom owned by the paragraph. The caret
  // legitimately sits between two marker characters there, so it must still
  // be drawn by the document layer.
  return !parent.type.spec.atom || parent.type.name === "notaSyntax";
}

/** Inner editors (formula input, code-block CodeMirror) draw their own caret. */
export function innerEditorOwnsCaret(
  active: Element | null,
  root: HTMLElement,
): boolean {
  if (
    root.classList.contains("nota-inline-math-input-focused") ||
    root.classList.contains("nota-inline-math-editing") ||
    (root.ownerDocument.querySelector?.(".nota-inline-math-editing") ?? null) !== null
  ) {
    return true;
  }
  if (!active || active === root || !root.contains(active)) return false;
  return textCaretOwner(active) !== null;
}

function hideCursor(cursor: CaretOverlayHandle): void {
  cursor.hide();
}

function markerTextRect(
  view: EditorView,
  boundary: InlineSyntaxBoundary,
): DOMRect | null {
  const element = view.nodeDOM(boundary.position);
  if (!(element instanceof Element)) return null;
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const rects = Array.from(range.getClientRects()).filter(
    (rect) => rect.width > 0 && rect.height > 0,
  );
  return boundary.side === "after" ? (rects.at(-1) ?? null) : (rects[0] ?? null);
}

function arrangeCursorAtRect(
  cursor: CaretOverlayHandle,
  view: EditorView,
  rect: DOMRect,
  side: "before" | "after",
  animate: boolean,
): void {
  const editorArea = view.dom.getBoundingClientRect();
  if (rect.bottom < editorArea.top || rect.top > editorArea.bottom) {
    hideCursor(cursor);
    return;
  }
  const naturalHeight = Math.max(12, rect.height);
  const baseFontSize = Number.parseFloat(getComputedStyle(view.dom).fontSize);
  const height = caretHeightInLine(
    view.state.selection.$head.parent.type.name,
    naturalHeight,
    baseFontSize,
  );
  const top = caretTopInLine(
    naturalHeight,
    height,
    rect.top,
    baseFontSize,
  );
  cursor.show(
    {
      left: side === "after" ? rect.right : rect.left,
      top,
      height,
    },
    animate,
    { top: editorArea.top, bottom: editorArea.bottom },
  );
}

function arrangeCursor(
  cursor: CaretOverlayHandle,
  view: EditorView,
  animate = true,
): void {
  const active = view.dom.ownerDocument.activeElement;
  if (
    view.isDestroyed ||
    view.dom.classList.contains(imeComposingClass) ||
    !view.hasFocus() ||
    innerEditorOwnsCaret(active, view.dom) ||
    !shouldShowBodyCaret(view.state)
  ) {
    hideCursor(cursor);
    return;
  }

  try {
    const syntaxBoundary = inlineSyntaxBoundary(view.state);
    if (syntaxBoundary) {
      const rect = markerTextRect(view, syntaxBoundary);
      if (rect) {
        arrangeCursorAtRect(cursor, view, rect, syntaxBoundary.side, animate);
        return;
      }
    }

    const mathBoundary = inlineMathBoundary(view.state);
    if (mathBoundary) {
      const element = view.nodeDOM(mathBoundary.position);
      if (element instanceof Element) {
        const rects = Array.from(element.getClientRects());
        const rect = mathBoundary.side === "after" ? rects.at(-1) : rects[0];
        if (rect && rect.height > 0) {
          const baseFontSize = Number.parseFloat(getComputedStyle(element).fontSize);
          const height = caretHeightInLine("paragraph", rect.height, baseFontSize);
          const editorArea = view.dom.getBoundingClientRect();
          cursor.show(
            {
              left: mathBoundary.side === "after" ? rect.right : rect.left,
              top: rect.top,
              height,
            },
            animate,
            { top: editorArea.top, bottom: editorArea.bottom },
          );
          return;
        }
      }
    }

    const head = view.state.selection.head;
    const candidates: (CaretCoordinate | null | undefined)[] = [];
    for (const assoc of [1, -1]) {
      try {
        candidates.push(view.coordsAtPos(head, assoc));
      } catch {
        candidates.push(null);
      }
    }
    // Inline syntax atoms use `display: contents`, so the exact boundary can
    // have no DOM box in WebKit. Walk onto the nearest real text character.
    for (let delta = 1; delta <= 4; delta++) {
      for (const [position2, assoc] of [
        [head - delta, -1],
        [head + delta, 1],
      ] as const) {
        if (position2 < 0 || position2 > view.state.doc.content.size) continue;
        try {
          candidates.push(view.coordsAtPos(position2, assoc));
        } catch {
          candidates.push(null);
        }
      }
    }
    const coordinate = usableCaretCoordinate(candidates);
    if (!coordinate) {
      hideCursor(cursor);
      return;
    }
    const editorArea = view.dom.getBoundingClientRect();
    if (coordinate.bottom < editorArea.top || coordinate.top > editorArea.bottom) {
      hideCursor(cursor);
      return;
    }
    const naturalHeight = Math.max(12, coordinate.bottom - coordinate.top);
    const baseFontSize = Number.parseFloat(getComputedStyle(view.dom).fontSize);
    const height = caretHeightInLine(
      view.state.selection.$head.parent.type.name,
      naturalHeight,
      baseFontSize,
    );
    const top = caretTopInLine(
      naturalHeight,
      height,
      coordinate.top,
      baseFontSize,
    );
    cursor.show(
      {
        left: coordinate.left,
        top,
        height,
      },
      animate,
      { top: editorArea.top, bottom: editorArea.bottom },
    );
  } catch {
    hideCursor(cursor);
  }
}








export function blinkingCaretPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const cursor = acquireCaretOverlay();

      let frame = 0;
      let scrollSettleTimer = 0;
      let animateMotion = true;
      let scrolling = false;
      const refreshNewValue = () => {
        frame = 0;
        if (!view.isDestroyed) {
          arrangeCursor(cursor, view, animateMotion);
        }
      };
      const safeArrange = () => {
        if (scrolling) {
          if (frame) cancelAnimationFrame(frame);
          frame = 0;
          if (!view.isDestroyed) arrangeCursor(cursor, view, false);
          return;
        }
        if (!frame) frame = requestAnimationFrame(refreshNewValue);
      };
      const afterScroll = () => {
        scrolling = true;
        animateMotion = false;
        if (scrollSettleTimer) window.clearTimeout(scrollSettleTimer);
        scrollSettleTimer = window.setTimeout(() => {
          scrollSettleTimer = 0;
          scrolling = false;
          animateMotion = true;
          safeArrange();
        }, 140);
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        if (!view.isDestroyed) arrangeCursor(cursor, view, false);
      };
      const windowBlur = () => {
        hideCursor(cursor);
      };
      // The detached overlay cannot track IME preedits reliably. WebKit may
      // keep the DOM selection at composition start while candidates advance,
      // leaving the custom caret behind. Use the native caret until the IME
      // commits, then resume the stable overlay for ordinary typing.
      const beginComposition = () => {
        view.dom.classList.add(imeComposingClass);
        cursor.hideNow();
      };
      const endComposition = () => {
        if (frame) cancelAnimationFrame(frame);
        let attempts = 0;
        const settle = () => {
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (view.isDestroyed) return;
            if (view.composing && attempts < 5) {
              attempts += 1;
              settle();
              return;
            }
            view.dom.classList.remove(imeComposingClass);
            arrangeCursor(cursor, view);
          });
        };
        settle();
      };
      const rollActionContainer = view.dom.closest(".editor-pane");
      const resizeObserver =
        typeof ResizeObserver === "undefined" ? null : new ResizeObserver(safeArrange);

      view.dom.addEventListener("focusin", safeArrange);
      view.dom.addEventListener("focusout", safeArrange);
      view.dom.addEventListener("compositionstart", beginComposition);
      view.dom.addEventListener("compositionupdate", beginComposition);
      view.dom.addEventListener("compositionend", endComposition);
      rollActionContainer?.addEventListener("scroll", afterScroll, { passive: true });
      window.addEventListener("resize", safeArrange);
      window.addEventListener("scroll", afterScroll, true);
      window.addEventListener("blur", windowBlur);
      window.addEventListener("focus", safeArrange);
      document.addEventListener("selectionchange", safeArrange);
      resizeObserver?.observe(view.dom);
      safeArrange();

      return {
        update(view, previousState) {
          // Focus mode updates only change decorations. Recomputing the caret
          // here restarts its blink phase in the same frame as the document's
          // opacity transition, which makes the transition visibly hitch.
          if (
            view.state.doc === previousState.doc &&
            view.state.selection.eq(previousState.selection)
          ) {
            return;
          }
          safeArrange();
        },
        destroy() {
          if (frame) cancelAnimationFrame(frame);
          if (scrollSettleTimer) window.clearTimeout(scrollSettleTimer);
          scrolling = false;
          view.dom.removeEventListener("focusin", safeArrange);
          view.dom.removeEventListener("focusout", safeArrange);
          view.dom.removeEventListener("compositionstart", beginComposition);
          view.dom.removeEventListener("compositionupdate", beginComposition);
          view.dom.removeEventListener("compositionend", endComposition);
          view.dom.classList.remove(imeComposingClass);
          rollActionContainer?.removeEventListener("scroll", afterScroll);
          window.removeEventListener("resize", safeArrange);
          window.removeEventListener("scroll", afterScroll, true);
          window.removeEventListener("blur", windowBlur);
          window.removeEventListener("focus", safeArrange);
          document.removeEventListener("selectionchange", safeArrange);
          resizeObserver?.disconnect();
          cursor.destroy();
        },
      };
    },
  });
}
