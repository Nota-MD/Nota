import {
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

import {
  codeCaretHeight,
  readFontSize,
  type CaretCoordinate,
} from "@/editor/caret-geometry";
import { watchCaretLayout } from "@/editor/caret-layout";
import {
  acquireCaretOverlay,
  type CaretOverlayHandle,
} from "@/editor/caret-overlay";
import { CompositionCaretTracker } from "@/editor/composition-caret";

const sharedCaretClass = "nota-shared-caret";
const composingClass = "nota-shared-caret-composing";

function fontSizeAt(view: EditorView, position: number): number {
  try {
    const domPosition = view.domAtPos(position, 1);
    return readFontSize(domPosition.node, view.contentDOM);
  } catch {
    return readFontSize(null, view.contentDOM);
  }
}

function showCaretAt(
  caret: CaretOverlayHandle,
  view: EditorView,
  coordinate: CaretCoordinate,
  fontSize: number,
  animate: boolean,
): void {
  const editor = view.dom.getBoundingClientRect();
  if (coordinate.bottom < editor.top || coordinate.top > editor.bottom) {
    caret.hide();
    return;
  }
  const naturalHeight = Math.max(1, coordinate.bottom - coordinate.top);
  const height = codeCaretHeight(naturalHeight, fontSize);
  const top = coordinate.top + (naturalHeight - height) / 2;
  const left = Math.max(
    editor.left,
    Math.min(coordinate.left, editor.right - 1),
  );
  caret.show(
    { left, top, height },
    animate,
    { top: editor.top, bottom: editor.bottom },
  );
}

function drawCaret(
  caret: CaretOverlayHandle,
  view: EditorView,
  animate: boolean,
  composition: CompositionCaretTracker,
): void {
  const selection = view.state.selection.main;
  if (!view.hasFocus) {
    caret.hide();
    return;
  }

  const composing = view.composing || composition.isActive;
  if (composing) {
    const measured = composition.measure(view.dom.ownerDocument.getSelection());
    if (!measured) {
      caret.hideNow();
      return;
    }
    showCaretAt(
      caret,
      view,
      measured.coordinate,
      measured.fontSize,
      false,
    );
    return;
  }

  if (!selection.empty) {
    caret.hide();
    return;
  }
  const coordinate = view.coordsAtPos(selection.head, selection.assoc || 1);
  if (!coordinate) {
    caret.hide();
    return;
  }
  showCaretAt(
    caret,
    view,
    coordinate,
    fontSizeAt(view, selection.head),
    animate,
  );
}

export function sharedCodeMirrorCaret() {
  return [
    EditorView.editorAttributes.of({ class: sharedCaretClass }),
    ViewPlugin.fromClass(
      class {
        private readonly caret = acquireCaretOverlay();
        private readonly composition: CompositionCaretTracker;
        private frame = 0;
        private scrollSettleTimer = 0;
        private layoutSettleTimer = 0;
        private animateMotion = true;
        private scrolling = false;
        private layoutMoving = false;
        private stopLayoutWatch: () => void = () => undefined;
        private resizeObserver: ResizeObserver | null = null;

        constructor(private readonly view: EditorView) {
          this.composition = new CompositionCaretTracker(view.contentDOM);
          view.dom.addEventListener("focusin", this.schedule);
          view.dom.addEventListener("focusout", this.onFocusOut);
          view.dom.addEventListener("compositionstart", this.beginComposition);
          view.dom.addEventListener("compositionupdate", this.updateComposition);
          view.dom.addEventListener("compositionend", this.endComposition);
          view.scrollDOM.addEventListener("scroll", this.whileScrolling, {
            passive: true,
          });
          window.addEventListener("scroll", this.whileScrolling, true);
          this.stopLayoutWatch = watchCaretLayout(view.dom, this.afterLayout);
          if (typeof ResizeObserver !== "undefined") {
            this.resizeObserver = new ResizeObserver(this.schedule);
            this.resizeObserver.observe(view.dom);
          }
          this.schedule();
        }

        update(update: ViewUpdate): void {
          if (
            update.selectionSet ||
            update.docChanged ||
            update.geometryChanged ||
            update.focusChanged
          ) {
            this.schedule();
          }
        }

        private readonly arrangeNow = (animate: boolean): void => {
          if (this.view.dom.isConnected && !this.scrolling) {
            drawCaret(
              this.caret,
              this.view,
              animate,
              this.composition,
            );
          }
        };

        private readonly cancelFrame = (): void => {
          if (this.frame) cancelAnimationFrame(this.frame);
          this.frame = 0;
        };

        private readonly scheduleComposition = (): void => {
          this.cancelFrame();
          this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            this.arrangeNow(false);
          });
        };

        private readonly schedule = (): void => {
          if (!this.view.dom.isConnected || this.scrolling) return;
          if (this.frame) return;
          this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            if (!this.view.dom.isConnected || this.scrolling) return;
            drawCaret(
              this.caret,
              this.view,
              this.layoutMoving ? false : this.animateMotion,
              this.composition,
            );
          });
        };

        private readonly afterLayout = (): void => {
          this.layoutMoving = true;
          this.animateMotion = false;
          if (this.layoutSettleTimer) {
            window.clearTimeout(this.layoutSettleTimer);
          }
          this.layoutSettleTimer = window.setTimeout(() => {
            this.layoutSettleTimer = 0;
            this.layoutMoving = false;
            this.animateMotion = !this.scrolling;
            this.schedule();
          }, 140);
          this.cancelFrame();
          this.arrangeNow(false);
        };

        private readonly whileScrolling = (): void => {
          this.scrolling = true;
          this.animateMotion = false;
          this.caret.hideNow();
          this.cancelFrame();
          if (this.scrollSettleTimer) {
            window.clearTimeout(this.scrollSettleTimer);
          }
          this.scrollSettleTimer = window.setTimeout(() => {
            this.scrollSettleTimer = 0;
            this.scrolling = false;
            this.animateMotion = !this.layoutMoving;
            this.schedule();
          }, 140);
        };

        private readonly onFocusOut = (): void => {
          if (!this.view.hasFocus) {
            this.composition.clear();
            this.view.dom.classList.remove(composingClass);
            this.animateMotion = true;
          }
          this.schedule();
        };

        private readonly beginComposition = (
          event: CompositionEvent,
        ): void => {
          this.composition.begin(event.data ?? "");
          this.view.dom.classList.add(composingClass);
          this.animateMotion = false;
          this.scheduleComposition();
        };

        private readonly updateComposition = (
          event: CompositionEvent,
        ): void => {
          this.composition.update(event.data ?? "");
          this.view.dom.classList.add(composingClass);
          this.animateMotion = false;
          this.scheduleComposition();
        };

        private readonly endComposition = (
          event: CompositionEvent,
        ): void => {
          this.composition.update(event.data ?? "");
          this.cancelFrame();
          this.view.dom.classList.remove(composingClass);
          let attempts = 0;
          const settle = () => {
            this.frame = requestAnimationFrame(() => {
              this.frame = 0;
              if (!this.view.dom.isConnected) return;
              if (this.view.composing && attempts < 12) {
                attempts += 1;
                settle();
                return;
              }
              this.composition.clear();
              this.animateMotion = !this.scrolling && !this.layoutMoving;
              this.schedule();
            });
          };
          settle();
        };

        destroy(): void {
          this.cancelFrame();
          if (this.scrollSettleTimer) {
            window.clearTimeout(this.scrollSettleTimer);
          }
          if (this.layoutSettleTimer) {
            window.clearTimeout(this.layoutSettleTimer);
          }
          this.stopLayoutWatch();
          this.resizeObserver?.disconnect();
          this.composition.destroy();
          this.view.dom.removeEventListener("focusin", this.schedule);
          this.view.dom.removeEventListener("focusout", this.onFocusOut);
          this.view.dom.removeEventListener(
            "compositionstart",
            this.beginComposition,
          );
          this.view.dom.removeEventListener(
            "compositionupdate",
            this.updateComposition,
          );
          this.view.dom.removeEventListener(
            "compositionend",
            this.endComposition,
          );
          this.view.dom.classList.remove(composingClass);
          this.view.scrollDOM.removeEventListener("scroll", this.whileScrolling);
          window.removeEventListener("scroll", this.whileScrolling, true);
          this.caret.destroy();
        }
      },
    ),
  ];
}
