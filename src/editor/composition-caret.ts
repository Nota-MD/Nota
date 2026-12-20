import {
  readFontSize,
  type CaretCoordinate,
  type CaretMeasurement,
} from "@/editor/caret-geometry";

const trackedNodeLimit = 16;
const textNodeType = 3;
const elementNodeType = 1;

function clampOffset(offset: number, length: number): number {
  if (!Number.isFinite(offset)) return length;
  return Math.max(0, Math.min(length, Math.round(offset)));
}

function occurrenceStarts(text: string, data: string): number[] {
  const starts: number[] = [];
  let from = 0;
  while (data && from <= text.length - data.length) {
    const index = text.indexOf(data, from);
    if (index < 0) break;
    starts.push(index);
    from = index + Math.max(1, data.length);
  }
  return starts;
}

/**
 * Resolve the visible IME endpoint inside a text node.
 *
 * Platform IMEs can leave DOM selection or the native caret at the start of
 * the preedit while the composition text advances. The browser still commits
 * the preedit into the focused text node, so the end of the current
 * composition string is the stable insertion point on every platform.
 */
export function compositionEndOffset(
  text: string,
  selectionOffset: number | null,
  data: string,
): number {
  const fallback = clampOffset(selectionOffset ?? text.length, text.length);
  if (!data) return fallback;
  const starts = occurrenceStarts(text, data);
  if (starts.length === 0) return fallback;
  if (selectionOffset === null) {
    const last = starts[starts.length - 1] ?? 0;
    return clampOffset(last + data.length, text.length);
  }

  for (const start of starts) {
    if (selectionOffset >= start && selectionOffset <= start + data.length) {
      return clampOffset(start + data.length, text.length);
    }
  }

  let best = starts[0] ?? 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const start of starts) {
    const end = start + data.length;
    const distance =
      selectionOffset < start
        ? start - selectionOffset
        : selectionOffset > end
          ? selectionOffset - end
          : 0;
    if (distance < bestDistance) {
      best = start;
      bestDistance = distance;
    }
  }
  return clampOffset(best + data.length, text.length);
}

function validRect(rect: DOMRect): boolean {
  return (
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.bottom) &&
    rect.bottom > rect.top
  );
}

function coordinateAtTextBoundary(
  node: Text,
  offset: number,
): CaretCoordinate | null {
  const doc = node.ownerDocument;
  const text = node.nodeValue ?? "";
  const position = clampOffset(offset, text.length);
  const range = doc.createRange();
  try {
    if (position > 0) {
      range.setStart(node, position - 1);
      range.setEnd(node, position);
      const rects = Array.from(range.getClientRects()).filter(validRect);
      const rect =
        rects[rects.length - 1] ??
        (validRect(range.getBoundingClientRect())
          ? range.getBoundingClientRect()
          : null);
      if (rect) {
        return { left: rect.right, top: rect.top, bottom: rect.bottom };
      }
    } else if (text.length > 0) {
      range.setStart(node, 0);
      range.setEnd(node, 1);
      const rects = Array.from(range.getClientRects()).filter(validRect);
      const rect =
        rects[0] ??
        (validRect(range.getBoundingClientRect())
          ? range.getBoundingClientRect()
          : null);
      if (rect) {
        return { left: rect.left, top: rect.top, bottom: rect.bottom };
      }
    }
    range.setStart(node, position);
    range.collapse(true);
    const collapsed = range.getBoundingClientRect();
    if (validRect(collapsed)) {
      return {
        left: collapsed.left,
        top: collapsed.top,
        bottom: collapsed.bottom,
      };
    }
  } catch {
    // Transient composition nodes can disappear between events.
  }
  return null;
}

function firstTextNode(node: Node, root: HTMLElement): Text | null {
  if (node.nodeType === textNodeType) return node as Text;
  for (const child of Array.from(node.childNodes)) {
    if (!root.contains(child)) continue;
    const found = firstTextNode(child, root);
    if (found) return found;
  }
  return null;
}

function lastTextNode(node: Node, root: HTMLElement): Text | null {
  if (node.nodeType === textNodeType) return node as Text;
  const children = Array.from(node.childNodes).reverse();
  for (const child of children) {
    if (!root.contains(child)) continue;
    const found = lastTextNode(child, root);
    if (found) return found;
  }
  return null;
}

function coordinateAtDomBoundary(
  node: Node,
  offset: number,
  root: HTMLElement,
): CaretCoordinate | null {
  if (node.nodeType === textNodeType) {
    return coordinateAtTextBoundary(node as Text, offset);
  }
  if (node.nodeType !== elementNodeType) return null;
  const children = node.childNodes;
  const forwardChild = children[offset] ?? null;
  const backwardChild = children[offset - 1] ?? null;
  if (forwardChild) {
    const text = firstTextNode(forwardChild, root);
    if (text) return coordinateAtTextBoundary(text, 0);
  }
  if (backwardChild) {
    const text = lastTextNode(backwardChild, root);
    if (text) return coordinateAtTextBoundary(text, text.length);
  }
  const text = lastTextNode(node, root);
  return text ? coordinateAtTextBoundary(text, text.length) : null;
}

function addTextNodes(
  node: Node,
  root: HTMLElement,
  target: Text[],
  limit = trackedNodeLimit,
): void {
  if (target.length >= limit) return;
  if (node.nodeType === textNodeType) {
    if (root.contains(node)) target.push(node as Text);
    return;
  }
  for (const child of Array.from(node.childNodes)) {
    if (target.length >= limit) return;
    addTextNodes(child, root, target, limit);
  }
}

export class CompositionCaretTracker {
  private data = "";
  private active = false;
  private recent: Text[] = [];
  private observer: MutationObserver | null = null;

  constructor(private readonly root: HTMLElement) {
    root.addEventListener("beforeinput", this.captureTarget, true);
  }

  get isActive(): boolean {
    return this.active;
  }

  get compositionData(): string {
    return this.data;
  }

  begin(data: string): void {
    this.active = true;
    this.data = data;
    this.recent = [];
    this.connectObserver();
    this.captureSelection();
  }

  update(data: string): void {
    this.active = true;
    this.data = data;
    this.connectObserver();
    this.captureSelection();
  }

  clear(): void {
    this.active = false;
    this.data = "";
    this.recent = [];
    this.observer?.disconnect();
  }

  measure(selection: Selection | null): CaretMeasurement | null {
    if (!this.active && !this.data) return null;
    const nodes: Text[] = [];
    this.addBoundaryNode(selection?.focusNode, nodes);
    this.addBoundaryNode(selection?.anchorNode, nodes);
    for (const node of this.recent) {
      if (nodes.length >= trackedNodeLimit) break;
      if (
        node.isConnected &&
        this.root.contains(node) &&
        !nodes.includes(node)
      ) {
        nodes.push(node);
      }
    }

    if (this.data) {
      for (const node of nodes) {
        const text = node.nodeValue ?? "";
        if (!text.includes(this.data)) continue;
        const selectionOffset =
          selection?.focusNode === node
            ? selection.focusOffset
            : selection?.anchorNode === node
              ? selection.anchorOffset
              : null;
        const offset = compositionEndOffset(text, selectionOffset, this.data);
        const coordinate = coordinateAtTextBoundary(node, offset);
        if (coordinate) {
          return {
            coordinate,
            fontSize: readFontSize(node, this.root),
          };
        }
      }
    }

    if (selection?.focusNode && this.root.contains(selection.focusNode)) {
      const coordinate = coordinateAtDomBoundary(
        selection.focusNode,
        selection.focusOffset,
        this.root,
      );
      if (coordinate) {
        return {
          coordinate,
          fontSize: readFontSize(selection.focusNode, this.root),
        };
      }
    }

    for (const node of this.recent) {
      if (!node.isConnected || !this.root.contains(node)) continue;
      const coordinate = coordinateAtTextBoundary(node, node.length);
      if (coordinate) {
        return {
          coordinate,
          fontSize: readFontSize(node, this.root),
        };
      }
    }
    return null;
  }

  destroy(): void {
    this.clear();
    this.root.removeEventListener("beforeinput", this.captureTarget, true);
  }

  private readonly captureTarget = (event: Event): void => {
    if (!this.active) return;
    const input = event as InputEvent;
    const ranges =
      typeof input.getTargetRanges === "function"
        ? input.getTargetRanges()
        : [];
    for (const range of ranges) {
      this.recordNode(range.startContainer);
      this.recordNode(range.endContainer);
    }
  };

  private readonly captureSelection = (): void => {
    const selection = this.root.ownerDocument.getSelection();
    this.recordNode(selection?.focusNode ?? null);
    this.recordNode(selection?.anchorNode ?? null);
  };

  private addBoundaryNode(node: Node | null | undefined, target: Text[]): void {
    if (!node || node.nodeType !== textNodeType) return;
    const text = node as Text;
    if (
      text.isConnected &&
      this.root.contains(text) &&
      !target.includes(text)
    ) {
      target.push(text);
    }
  }

  private recordNode(node: Node | null): void {
    if (!node) return;
    const nodes: Text[] = [];
    addTextNodes(node, this.root, nodes, 4);
    for (const text of nodes) {
      this.recent = [
        text,
        ...this.recent.filter((entry) => entry !== text),
      ].slice(0, trackedNodeLimit);
    }
  }

  private connectObserver(): void {
    if (this.observer || typeof MutationObserver === "undefined") return;
    this.observer = new MutationObserver((records) => {
      if (!this.active) return;
      for (const record of records) {
        if (record.type === "characterData") {
          this.recordNode(record.target);
        } else {
          for (const node of Array.from(record.addedNodes)) {
            this.recordNode(node);
          }
        }
      }
    });
    this.observer.observe(this.root, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  }
}
