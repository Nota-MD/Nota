import type { EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

/** Literal Markdown punctuation that has not become a syntax node yet. */
export const syntaxTextClass = "nota-syntax-text";

const syntaxPunctuationPattern = /([*_~=^`])\1*/gu;

/**
 * Find delimiter runs that need a deterministic font shaping path.
 *
 * Adwaita Sans substitutes repeated punctuation through contextual alternates.
 * WebKitGTK can then rasterize adjacent glyphs with different apparent weight
 * even when their layout rectangles match. The decoration changes only the
 * font shaping path; it does not change the document or Markdown semantics.
 */
export function plainSyntaxRanges(
  text: string,
): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  for (const match of text.matchAll(syntaxPunctuationPattern)) {
    const from = match.index;
    let slashes = 0;
    for (let i = from - 1; i >= 0 && text[i] === "\\"; i--) slashes++;
    if (slashes % 2 === 1) continue;
    ranges.push({ from, to: from + match[0].length });
  }
  return ranges;
}

/** Decorate delimiter runs only in the text block holding the selection. */
export function inlineSyntaxDecorations(state: EditorState): DecorationSet {
  const decorations: Decoration[] = [];
  const { $from } = state.selection;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).isTextblock) depth--;
  const block = $from.node(depth);
  if (!block.isTextblock) return DecorationSet.empty;

  const blockStart = $from.start(depth);
  let offset = 0;
  block.forEach((child) => {
    const excluded = child.marks.some(
      (mark) => mark.type.name === "inlineCode" || mark.type.name === "link",
    );
    if (child.isText && !excluded) {
      const text = child.text ?? "";
      for (const range of plainSyntaxRanges(text)) {
        decorations.push(
          Decoration.inline(
            blockStart + offset + range.from,
            blockStart + offset + range.to,
            { class: syntaxTextClass },
          ),
        );
      }
    }
    offset += child.nodeSize;
  });
  return DecorationSet.create(state.doc, decorations);
}
