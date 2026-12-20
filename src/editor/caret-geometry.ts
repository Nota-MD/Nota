export interface CaretCoordinate {
  left: number;
  top: number;
  bottom: number;
}

export interface CaretMeasurement {
  coordinate: CaretCoordinate;
  fontSize: number;
}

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
  const safeHeight = Number.isFinite(naturalHeight)
    ? Math.max(12, naturalHeight)
    : 12;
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

/** CodeMirror reports the full line box; keep the visible caret glyph-sized. */
export function codeCaretHeight(
  naturalHeight: number,
  fontSize: number,
): number {
  const natural = Number.isFinite(naturalHeight)
    ? Math.max(1, naturalHeight)
    : 1;
  if (!Number.isFinite(fontSize) || fontSize <= 0) return natural;
  return Math.max(1, Math.min(natural, fontSize * 1.25));
}

/** Read the real font size at a DOM position rather than its editor base. */
export function readFontSize(node: Node | null, fallback: Element): number {
  let element: Element | null = null;
  if (node) {
    if (node.nodeType === 1) {
      element = node as Element;
    } else {
      const parent = node.parentNode;
      element = parent && parent.nodeType === 1 ? (parent as Element) : null;
    }
  }
  const target = element ?? fallback;
  try {
    const size = Number.parseFloat(getComputedStyle(target).fontSize);
    if (Number.isFinite(size) && size > 0) return size;
  } catch {
    // Detached transient nodes can fail style lookup.
  }
  try {
    const fallbackSize = Number.parseFloat(getComputedStyle(fallback).fontSize);
    if (Number.isFinite(fallbackSize) && fallbackSize > 0) return fallbackSize;
  } catch {
    // The caller supplies a visible numeric fallback.
  }
  return 16;
}
