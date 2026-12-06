import {
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

import { acquireCaretOverlay, type CaretOverlayHandle } from "@/editor/caret-overlay";

const sharedCaretClass = "nota-shared-caret";
const composingClass = "nota-shared-caret-composing";
const scrollingClass = "nota-shared-caret-scrolling";

function drawCaret(
  caret: CaretOverlayHandle,
  view: EditorView,
  animate: boolean,
): void {
  const selection = view.state.selection.main;
  if (!view.hasFocus || view.composing || !selection.empty) {
    caret.hide();
    return;
  }
  const coordinate = view.coordsAtPos(selection.head, selection.assoc || 1);
  if (!coordinate) {
    caret.hide();
    return;
  }
  const editor = view.dom.getBoundingClientRect();
  if (coordinate.bottom < editor.top || coordinate.top > editor.bottom) {
    caret.hide();
    return;
  }
  const naturalHeight = Math.max(1, coordinate.bottom - coordinate.top);
  const fontSize = Number.parseFloat(getComputedStyle(view.contentDOM).fontSize);
  const height = Number.isFinite(fontSize) && fontSize > 0
    ? Math.max(1, Math.min(naturalHeight, fontSize * 1.25))
    : naturalHeight;
  const top = coordinate.top + (naturalHeight - height) / 2;
  const left = Math.max(editor.left, Math.min(coordinate.left, editor.right - 1));
  caret.show(
    { left, top, height },
    animate,
    { top: editor.top, bottom: editor.bottom },
  );
}

export function sharedCodeMirrorCaret() {
  return [
    EditorView.editorAttributes.of({ class: sharedCaretClass }),
    ViewPlugin.fromClass(
      class {
        private readonly caret = acquireCaretOverlay();
        private frame = 0;
        private scrollSettleTimer = 0;
        private animateMotion = true;

        constructor(private readonly view: EditorView) {
          view.dom.addEventListener("focusin", this.schedule);
          view.dom.addEventListener("focusout", this.schedule);
          view.dom.addEventListener("compositionstart", this.beginComposition);
          view.dom.addEventListener("compositionend", this.endComposition);
          view.scrollDOM.addEventListener("scroll", this.whileScrolling, {
            passive: true,
          });
          window.addEventListener("scroll", this.whileScrolling, true);
          window.addEventListener("resize", this.schedule);
          this.schedule();
        }

        update(update: ViewUpdate): void {
          if (update.selectionSet || update.docChanged || update.geometryChanged) {
            this.schedule();
          }
        }

        private readonly schedule = (): void => {
          if (this.frame) return;
          this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            if (!this.view.dom.isConnected) return;
            drawCaret(this.caret, this.view, this.animateMotion);
          });
        };

        private readonly whileScrolling = (): void => {
          this.animateMotion = false;
          this.view.dom.classList.add(scrollingClass);
          this.caret.hideNow();
          if (this.frame) {
            cancelAnimationFrame(this.frame);
            this.frame = 0;
          }
          if (this.scrollSettleTimer) window.clearTimeout(this.scrollSettleTimer);
          this.scrollSettleTimer = window.setTimeout(() => {
            this.scrollSettleTimer = 0;
            this.view.dom.classList.remove(scrollingClass);
            this.animateMotion = true;
            this.schedule();
          }, 140);
        };

        private readonly beginComposition = (): void => {
          this.view.dom.classList.add(composingClass);
          this.caret.hide();
        };

        private readonly endComposition = (): void => {
          window.setTimeout(() => {
            this.view.dom.classList.remove(composingClass);
            this.schedule();
          }, 0);
        };

        destroy(): void {
          if (this.frame) cancelAnimationFrame(this.frame);
          if (this.scrollSettleTimer) window.clearTimeout(this.scrollSettleTimer);
          this.view.dom.classList.remove(scrollingClass);
          this.view.dom.classList.remove(composingClass);
          this.view.dom.removeEventListener("focusin", this.schedule);
          this.view.dom.removeEventListener("focusout", this.schedule);
          this.view.dom.removeEventListener("compositionstart", this.beginComposition);
          this.view.dom.removeEventListener("compositionend", this.endComposition);
          this.view.scrollDOM.removeEventListener("scroll", this.whileScrolling);
          window.removeEventListener("scroll", this.whileScrolling, true);
          window.removeEventListener("resize", this.schedule);
          this.caret.destroy();
        }
      },
    ),
  ];
}
