import type { EditorState } from "@milkdown/kit/prose/state";
import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";

import {
  caretHeightInLine,
  caretTopInLine,
  readFontSize,
  type CaretCoordinate,
  type CaretMeasurement,
} from "@/editor/caret-geometry";
import { watchCaretLayout } from "@/editor/caret-layout";
import {
  acquireCaretOverlay,
  type CaretOverlayHandle,
} from "@/editor/caret-overlay";
import { textCaretOwner } from "@/editor/caret-ownership";
import { CompositionCaretTracker } from "@/editor/composition-caret";

export { caretHeightInLine, caretTopInLine } from "@/editor/caret-geometry";
export type { CaretCoordinate } from "@/editor/caret-geometry";

const imeComposingClass = "nota-ime-composing";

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
    if (
      ![coordinate.left, coordinate.top, coordinate.bottom].every(Number.isFinite)
    ) {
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
  if (parent.type.spec.code && parent.type.name !== "notaLinkSource") {
    return false;
  }
  // `notaSyntax` is an inline marker atom owned by the paragraph. The caret
  // legitimately sits between two marker characters there.
  return !parent.type.spec.atom || parent.type.name === "notaSyntax";
}

/** Inner editors (formula input, code-block CodeMirror) own their caret. */
export function innerEditorOwnsCaret(
  active: Element | null,
  root: HTMLElement,
): boolean {
  if (
    root.classList.contains("nota-inline-math-input-focused") ||
    root.classList.contains("nota-inline-math-editing") ||
    (root.ownerDocument.querySelector?.(".nota-inline-math-editing") ?? null) !==
      null
  ) {
    return true;
  }
  if (!active || active === root || !root.contains(active)) return false;
  return textCaretOwner(active) !== null;
}

function hideCursor(cursor: CaretOverlayHandle): void {
  cursor.hide();
}

function hideCursorNow(cursor: CaretOverlayHandle): void {
  cursor.hideNow();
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

function fontSizeAtPosition(view: EditorView, position: number): number {
  try {
    const domPosition = view.domAtPos(position, 1);
    return readFontSize(domPosition.node, view.dom);
  } catch {
    return readFontSize(null, view.dom);
  }
}

function showCaretAtCoordinate(
  cursor: CaretOverlayHandle,
  view: EditorView,
  coordinate: CaretCoordinate,
  fontSize: number,
  parentType: string,
  animate: boolean,
): void {
  const editorArea = view.dom.getBoundingClientRect();
  if (
    coordinate.bottom < editorArea.top ||
    coordinate.top > editorArea.bottom
  ) {
    hideCursor(cursor);
    return;
  }
  const naturalHeight = Math.max(12, coordinate.bottom - coordinate.top);
  const height = caretHeightInLine(parentType, naturalHeight, fontSize);
  const top = caretTopInLine(
    naturalHeight,
    height,
    coordinate.top,
    fontSize,
  );
  cursor.show(
    { left: coordinate.left, top, height },
    animate,
    { top: editorArea.top, bottom: editorArea.bottom },
  );
}

function arrangeMeasurement(
  cursor: CaretOverlayHandle,
  view: EditorView,
  measurement: CaretMeasurement,
  animate: boolean,
): void {
  showCaretAtCoordinate(
    cursor,
    view,
    measurement.coordinate,
    measurement.fontSize,
    view.state.selection.$head.parent.type.name,
    animate,
  );
}

function arrangeCursorAtRect(
  cursor: CaretOverlayHandle,
  view: EditorView,
  rect: DOMRect,
  side: "before" | "after",
  fontSize: number,
  animate: boolean,
): void {
  const coordinate: CaretCoordinate = {
    left: side === "after" ? rect.right : rect.left,
    top: rect.top,
    bottom: rect.bottom,
  };
  showCaretAtCoordinate(
    cursor,
    view,
    coordinate,
    fontSize,
    view.state.selection.$head.parent.type.name,
    animate,
  );
}

function arrangeCursor(
  cursor: CaretOverlayHandle,
  view: EditorView,
  composition: CompositionCaretTracker,
  animate = true,
): void {
  const active = view.dom.ownerDocument.activeElement;
  if (
    view.isDestroyed ||
    !view.hasFocus() ||
    innerEditorOwnsCaret(active, view.dom)
  ) {
    hideCursor(cursor);
    return;
  }

  try {
    if (view.composing || composition.isActive) {
      const measured = composition.measure(view.dom.ownerDocument.getSelection());
      if (measured) {
        arrangeMeasurement(cursor, view, measured, false);
      } else {
        hideCursorNow(cursor);
      }
      return;
    }

    if (!shouldShowBodyCaret(view.state)) {
      hideCursor(cursor);
      return;
    }

    const syntaxBoundary = inlineSyntaxBoundary(view.state);
    if (syntaxBoundary) {
      const rect = markerTextRect(view, syntaxBoundary);
      const element = view.nodeDOM(syntaxBoundary.position);
      if (rect && element instanceof Element) {
        arrangeCursorAtRect(
          cursor,
          view,
          rect,
          syntaxBoundary.side,
          readFontSize(element, view.dom),
          animate,
        );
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
          const fontSize = readFontSize(element, view.dom);
          const height = caretHeightInLine("paragraph", rect.height, fontSize);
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
      for (const [position, assoc] of [
        [head - delta, -1],
        [head + delta, 1],
      ] as const) {
        if (position < 0 || position > view.state.doc.content.size) continue;
        try {
          candidates.push(view.coordsAtPos(position, assoc));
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
    showCaretAtCoordinate(
      cursor,
      view,
      coordinate,
      fontSizeAtPosition(view, head),
      view.state.selection.$head.parent.type.name,
      animate,
    );
  } catch {
    hideCursor(cursor);
  }
}

export function blinkingCaretPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const cursor = acquireCaretOverlay();
      const composition = new CompositionCaretTracker(view.dom);

      let frame = 0;
      let scrollSettleTimer = 0;
      let layoutSettleTimer = 0;
      let animateMotion = true;
      let scrolling = false;
      let layoutMoving = false;

      const cancelFrame = () => {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
      };
      const arrangeNow = (animate: boolean) => {
        if (!view.isDestroyed) {
          arrangeCursor(cursor, view, composition, animate);
        }
      };
      const scheduleComposition = () => {
        cancelFrame();
        frame = requestAnimationFrame(() => {
          frame = 0;
          arrangeNow(false);
        });
      };
      const refreshNewValue = () => {
        frame = 0;
        arrangeNow(animateMotion && !scrolling && !layoutMoving);
      };
      const safeArrange = () => {
        if (!frame) frame = requestAnimationFrame(refreshNewValue);
      };
      const afterScroll = () => {
        scrolling = true;
        animateMotion = false;
        if (scrollSettleTimer) window.clearTimeout(scrollSettleTimer);
        scrollSettleTimer = window.setTimeout(() => {
          scrollSettleTimer = 0;
          scrolling = false;
          animateMotion = !layoutMoving;
          safeArrange();
        }, 140);
        cancelFrame();
        arrangeNow(false);
      };
      const afterLayout = () => {
        layoutMoving = true;
        animateMotion = false;
        if (layoutSettleTimer) window.clearTimeout(layoutSettleTimer);
        layoutSettleTimer = window.setTimeout(() => {
          layoutSettleTimer = 0;
          layoutMoving = false;
          animateMotion = !scrolling;
          safeArrange();
        }, 140);
        cancelFrame();
        arrangeNow(false);
      };
      const windowBlur = () => {
        composition.clear();
        view.dom.classList.remove(imeComposingClass);
        animateMotion = true;
        hideCursor(cursor);
      };
      const onFocusOut = () => {
        if (!view.hasFocus()) {
          composition.clear();
          view.dom.classList.remove(imeComposingClass);
          animateMotion = true;
        }
        safeArrange();
      };
      const beginComposition = (event: CompositionEvent) => {
        composition.begin(event.data ?? "");
        view.dom.classList.add(imeComposingClass);
        animateMotion = false;
        scheduleComposition();
      };
      const updateComposition = (event: CompositionEvent) => {
        composition.update(event.data ?? "");
        view.dom.classList.add(imeComposingClass);
        animateMotion = false;
        scheduleComposition();
      };
      const endComposition = (event: CompositionEvent) => {
        composition.update(event.data ?? "");
        cancelFrame();
        view.dom.classList.remove(imeComposingClass);
        let attempts = 0;
        const settle = () => {
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (view.isDestroyed) return;
            if (view.composing && attempts < 12) {
              attempts += 1;
              settle();
              return;
            }
            composition.clear();
            animateMotion = !scrolling && !layoutMoving;
            safeArrange();
          });
        };
        settle();
      };

      const rollActionContainer = view.dom.closest(".editor-pane");
      const resizeObserver =
        typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver(safeArrange);
      const stopLayoutWatch = watchCaretLayout(view.dom, afterLayout);

      view.dom.addEventListener("focusin", safeArrange);
      view.dom.addEventListener("focusout", onFocusOut);
      view.dom.addEventListener("compositionstart", beginComposition);
      view.dom.addEventListener("compositionupdate", updateComposition);
      view.dom.addEventListener("compositionend", endComposition);
      rollActionContainer?.addEventListener("scroll", afterScroll, {
        passive: true,
      });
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
          cancelFrame();
          if (scrollSettleTimer) window.clearTimeout(scrollSettleTimer);
          if (layoutSettleTimer) window.clearTimeout(layoutSettleTimer);
          scrolling = false;
          layoutMoving = false;
          stopLayoutWatch();
          composition.destroy();
          view.dom.removeEventListener("focusin", safeArrange);
          view.dom.removeEventListener("focusout", onFocusOut);
          view.dom.removeEventListener("compositionstart", beginComposition);
          view.dom.removeEventListener("compositionupdate", updateComposition);
          view.dom.removeEventListener("compositionend", endComposition);
          view.dom.classList.remove(imeComposingClass);
          rollActionContainer?.removeEventListener("scroll", afterScroll);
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
