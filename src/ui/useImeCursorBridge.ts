import { useEffect } from "react";

import { api } from "@/bridge/ipc";

export interface ImeCaretRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MeasuredCaret {
  rect: ImeCaretRect;
  path: "range" | "character" | "line" | "control";
}

function textControl(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const control = target.closest<HTMLElement>(
    "input, textarea, [contenteditable='true'], [contenteditable='plaintext-only']",
  );
  if (!control) return null;
  if (
    (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) &&
    (control.disabled || control.readOnly)
  ) {
    return null;
  }
  return control;
}

const lineSelector =
  "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th, [data-ime-line]";

function nearbyCharacterCaretRect(
  control: HTMLElement,
  selection: Selection,
): ImeCaretRect | null {
  const node = selection.focusNode;
  if (!node || node.nodeType !== Node.TEXT_NODE || !control.contains(node)) return null;
  const text = node.textContent ?? "";
  if (!text) return null;
  const offset = Math.max(0, Math.min(text.length, selection.focusOffset));
  const start = offset > 0 ? offset - 1 : 0;
  const end = offset > 0 ? offset : Math.min(1, text.length);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const rect = range.getBoundingClientRect();
  if (!(rect.height > 0)) return null;
  return normalizeRect({
    left: offset > 0 ? rect.right : rect.left,
    top: rect.top,
    width: 1,
    height: rect.height,
  });
}

function contentEditableLineCaretRect(
  control: HTMLElement,
  selection: Selection,
): ImeCaretRect | null {
  if (!selection.focusNode || !control.contains(selection.focusNode)) return null;

  const focus = selection.focusNode;
  const offset = selection.focusOffset;
  const beside =
    focus.nodeType === Node.ELEMENT_NODE
      ? (focus.childNodes[offset] ?? focus.childNodes[offset - 1] ?? focus)
      : focus;
  const element =
    beside.nodeType === Node.ELEMENT_NODE
      ? (beside as Element)
      : beside.parentElement;
  const line = element?.closest<HTMLElement>(lineSelector);
  if (!line || !control.contains(line)) return null;

  const rect = line.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  const trailingBreak = Array.from(line.children).find((child) =>
    child.classList.contains("ProseMirror-trailingBreak"),
  );
  const probeText = document.createTextNode("\u200b");
  // ProseMirror keeps an empty paragraph open with a trailing <br>. Appending
  // after it measures the next visual line, placing the native IME window one
  // line too low. Put the caret probe in the paragraph's real inline flow.
  line.insertBefore(probeText, trailingBreak ?? null);
  const probeRange = document.createRange();
  probeRange.selectNodeContents(probeText);
  const probe = probeRange.getBoundingClientRect();
  probeText.remove();
  const top = probe.height > 0 ? probe.top : rect.top;
  const height = probe.height > 0 ? probe.height : rect.height;
  return normalizeRect({
    left: rect.left,
    top,
    width: 1,
    height,
  });
}

function caretRect(control: HTMLElement): MeasuredCaret | null {
  const selection = document.getSelection();
  if (
    control.isContentEditable &&
    selection?.focusNode &&
    control.contains(selection.focusNode)
  ) {
    const range = document.createRange();
    try {
      range.setStart(selection.focusNode, selection.focusOffset);
      range.collapse(true);
      const rects = range.getClientRects();
      const rect = rects.item(rects.length - 1) ?? range.getBoundingClientRect();
      if (rect.height > 0) {
        const normalized = normalizeRect(rect);
        if (normalized) return { rect: normalized, path: "range" };
      }
    } catch {
      // Fall back to the editor box when the browser exposes a transient range.
    }
    const nearby = nearbyCharacterCaretRect(control, selection);
    if (nearby) return { rect: nearby, path: "character" };
    const line = contentEditableLineCaretRect(control, selection);
    if (line) return { rect: line, path: "line" };
  }

  const rect = control.getBoundingClientRect();
  const normalized = normalizeRect(rect);
  return normalized ? { rect: normalized, path: "control" } : null;
}

export function normalizeRect(rect: {
  left: number;
  top: number;
  width: number;
  height: number;
}): ImeCaretRect | null {
  const values = [rect.left, rect.top, rect.width, rect.height];
  if (!values.every(Number.isFinite)) return null;
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  };
}

/**
 * WebKitGTK can keep IME candidates at a stale document position after the
 * editor scrolls. Send the current viewport caret rectangle to the native
 * input context whenever the caret can move or the page can shift.
 */
export function useImeCursorBridge(debug = false): void {
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;

    let focused: HTMLElement | null = null;
    let frame = 0;
    let last = "";
    let unavailable = false;
    const settleTimers = new Set<number>();
    const viewport = window.visualViewport;

    const send = () => {
      frame = 0;
      if (!focused?.isConnected || unavailable) return;
      const measured = caretRect(focused);
      if (!measured) return;
      const { rect, path } = measured;
      const key = `${rect.x}:${rect.y}:${rect.width}:${rect.height}`;
      if (key === last) return;
      last = key;
      if (debug) {
        const selection = document.getSelection();
        void api.debugLog
          .write(
            "ime",
            JSON.stringify({
              path,
              rect,
              focus: focused.tagName,
              focusClass: focused.className,
              anchor: selection?.anchorNode?.nodeName ?? null,
              focusNode: selection?.focusNode?.nodeName ?? null,
              anchorOffset: selection?.anchorOffset ?? null,
              focusOffset: selection?.focusOffset ?? null,
            }),
          )
          .catch(() => undefined);
      }
      void api.webview.imeCursor(rect).catch(() => {
        // Browser previews and non-WebKit platforms may not expose this hook.
        unavailable = true;
      });
    };

    const schedule = () => {
      if (!focused || frame) return;
      frame = requestAnimationFrame(send);
    };
    const schedulePassive = () => schedule();
    const focusIn = (event: FocusEvent) => {
      focused = textControl(event.target);
      last = "";
      schedule();
    };
    const focusOut = (event: FocusEvent) => {
      const next = textControl(event.relatedTarget);
      focused = next;
      last = "";
      if (next) schedule();
    };
    const scroll = () => {
      if (!focused) return;
      last = "";
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      schedule();
    };
    const beforeFirstCommit = (event: Event) => {
      const keyboard = event instanceof KeyboardEvent ? event : null;
      const input = event instanceof InputEvent ? event : null;
      if (
        keyboard &&
        (keyboard.ctrlKey ||
          keyboard.metaKey ||
          keyboard.altKey ||
          keyboard.key.length !== 1)
      ) {
        return;
      }
      if (
        input &&
        !(
          input.inputType === "insertCompositionText" ||
          input.inputType === "insertText"
        )
      ) {
        return;
      }
      const control = textControl(event.target);
      if (!control) return;
      focused = control;
      last = "";
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      const notify = () => {
        last = "";
        send();
      };
      notify();
      for (const delay of [24, 80]) {
        const timer = window.setTimeout(() => {
          settleTimers.delete(timer);
          notify();
        }, delay);
        settleTimers.add(timer);
      }
    };

    document.addEventListener("focusin", focusIn, true);
    document.addEventListener("focusout", focusOut, true);
    document.addEventListener("selectionchange", schedulePassive, true);
    document.addEventListener("input", schedulePassive, true);
    document.addEventListener("keydown", beforeFirstCommit, true);
    document.addEventListener("beforeinput", beforeFirstCommit, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", scroll);
    viewport?.addEventListener("scroll", scroll);
    viewport?.addEventListener("resize", scroll);
    focused = textControl(document.activeElement);
    schedule();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      for (const timer of settleTimers) window.clearTimeout(timer);
      settleTimers.clear();
      document.removeEventListener("focusin", focusIn, true);
      document.removeEventListener("focusout", focusOut, true);
      document.removeEventListener("selectionchange", schedulePassive, true);
      document.removeEventListener("input", schedulePassive, true);
      document.removeEventListener("keydown", beforeFirstCommit, true);
      document.removeEventListener("beforeinput", beforeFirstCommit, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", scroll);
      viewport?.removeEventListener("scroll", scroll);
      viewport?.removeEventListener("resize", scroll);
    };
  }, [debug]);
}
