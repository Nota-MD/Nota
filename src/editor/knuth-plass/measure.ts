import type { Node as PMNode } from "@milkdown/kit/prose/model";

import { isBreakableSpace, isCjkGrapheme } from "./rules";
import type { KpAlignment, KpUnit } from "./types";

export interface MeasuredParagraph {
  readonly units: readonly KpUnit[];
  readonly contentWidth: number;
  readonly firstIndent: number;
  readonly alignment: KpAlignment;
  readonly signature: string;
}

interface Grapheme {
  readonly text: string;
  readonly index: number;
}

let segmenter: Intl.Segmenter | null = null;
let measureContext: CanvasRenderingContext2D | null | undefined;

function graphemes(text: string): Grapheme[] {
  if (typeof Intl.Segmenter === "function") {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (part) => ({
      text: part.segment,
      index: part.index,
    }));
  }
  const result: Grapheme[] = [];
  let index = 0;
  for (const character of Array.from(text)) {
    result.push({ text: character, index });
    index += character.length;
  }
  return result;
}

function context(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;
  if (typeof document === "undefined") {
    measureContext = null;
    return null;
  }
  measureContext = document.createElement("canvas").getContext("2d");
  return measureContext;
}

function styleKey(style: CSSStyleDeclaration): string {
  return `${style.fontStyle}|${style.fontWeight}|${style.fontSize}|${style.fontFamily}|${style.letterSpacing}`;
}

function fontFor(style: CSSStyleDeclaration): string {
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

function firstLineIndent(
  style: CSSStyleDeclaration,
  width: number,
): number {
  const raw = style.textIndent.trim();
  if (!raw || raw === "none") return 0;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  const pixels = raw.endsWith("%") ? (width * value) / 100 : value;
  return Math.max(0, Math.min(pixels, width * 0.5));
}

function eligibleTextblock(node: PMNode): boolean {
  if (!node.isTextblock) return false;
  if (node.type.name !== "paragraph" && node.type.name !== "heading") {
    return false;
  }
  let hasText = false;
  let onlyText = true;
  node.forEach((child) => {
    if (child.isText) hasText = true;
    else onlyText = false;
  });
  return onlyText && hasText;
}

export function measureParagraph(
  node: PMNode,
  dom: HTMLElement,
): MeasuredParagraph | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (!eligibleTextblock(node)) return null;

  const text = node.textContent;
  if (!text || text.length > 6_000) return null;
  if (/[\t\n\r]/u.test(text) || /^\s|\s$/u.test(text)) return null;

  const style = getComputedStyle(dom);
  const align = style.textAlign;
  if (align !== "left" && align !== "start" && align !== "justify") return null;

  const rect = dom.getBoundingClientRect();
  const padding =
    (Number.parseFloat(style.paddingLeft) || 0) +
    (Number.parseFloat(style.paddingRight) || 0);
  const border =
    (Number.parseFloat(style.borderLeftWidth) || 0) +
    (Number.parseFloat(style.borderRightWidth) || 0);
  const contentWidth = rect.width - padding - border;
  if (!Number.isFinite(contentWidth) || contentWidth < 40) return null;

  const canvas = context();
  if (!canvas) return null;

  const units: KpUnit[] = [];
  const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let current: Node | null = walker.nextNode();
  while (current) {
    const content = current.textContent ?? "";
    if (content) {
      const parent =
        current.parentElement instanceof HTMLElement ? current.parentElement : dom;
      const childStyle = getComputedStyle(parent);
      canvas.font = fontFor(childStyle);
      const letterSpacing =
        Number.parseFloat(childStyle.letterSpacing) || 0;
      const fontSize =
        Number.parseFloat(childStyle.fontSize) || 16;
      const childKey = styleKey(childStyle);
      for (const grapheme of graphemes(content)) {
        const width = Math.max(
          0,
          canvas.measureText(grapheme.text).width + letterSpacing,
        );
        const from = offset + grapheme.index;
        units.push({
          text: grapheme.text,
          from,
          to: from + grapheme.text.length,
          width,
          fontSize,
          cjk: isCjkGrapheme(grapheme.text),
          whiteSpace: isBreakableSpace(grapheme.text),
          styleKey: childKey,
        });
      }
      offset += content.length;
    }
    current = walker.nextNode();
  }
  if (offset !== text.length) return null;

  const firstIndent = firstLineIndent(style, contentWidth);
  const alignment: KpAlignment = align === "justify" ? "justify" : "ragged";
  return {
    units,
    contentWidth,
    firstIndent,
    alignment,
    signature: `${contentWidth}|${firstIndent}|${alignment}|${styleKey(style)}|${dom.className}|${text.length}`,
  };
}
