




















































































import { $inputRule, $prose } from "@milkdown/kit/utils";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import type { NodeType } from "@milkdown/kit/prose/model";
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { mathBlockSchema, mathInlineSchema } from "./math-schema";

import {
  dollarCountAttribute,
  mathDelimiterAttribute,
  type MathDelimiter,
} from "./math-delim";






export const singleDollarPattern = /(?:\$)([^$]+)(?:\$)$/;


export const doubleDollarPattern = /\$\$([^$]+)\$\$$/;


export const latexParenMath = /\\\(([\s\S]*?)\\\)$/;


export const latexBracketMath = /\\\[([\s\S]*?)\\\]$/;










export function shouldChangeCommonStyle(textBeforeCaret: string): boolean {
  return textBeforeCaret !== "$";
}

export interface MathAroundCursor {
  source: string;
  start: number;
  end: number;
  dollars: number;
  delimiter: MathDelimiter;
}

function escapedAt(text: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor--) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

function unescapedIndex(text: string, needle: string, from: number): number {
  for (
    let at = text.indexOf(needle, from);
    at >= 0;
    at = text.indexOf(needle, at + 1)
  ) {
    if (!escapedAt(text, at)) return at;
  }
  return -1;
}

/** Recognize a formula whose closing delimiter is to the right of the caret. */
export function mathSourceAroundCursor(
  text: string,
  cursor: number,
): MathAroundCursor | null {
  const right = text.slice(cursor);
  const left = text.slice(0, cursor);
  const closes: Array<{
    close: string;
    open: string;
    delimiter: MathDelimiter;
    dollars: number;
  }> = [
    { close: "$$", open: "$$", delimiter: "dollar", dollars: 2 },
    { close: "$", open: "$", delimiter: "dollar", dollars: 1 },
    { close: "\\)", open: "\\(", delimiter: "paren", dollars: 1 },
    { close: "\\]", open: "\\[", delimiter: "bracket", dollars: 1 },
  ];
  for (const candidate of closes) {
    if (right.startsWith(candidate.close)) {
      const start = left.lastIndexOf(candidate.open);
      if (start < 0 || start + candidate.open.length >= cursor) continue;
      if (escapedAt(text, start)) continue;
      const source3 = text.slice(start + candidate.open.length, cursor);
      if (!source3) continue;
      return {
        source: source3,
        start,
        end: cursor + candidate.close.length,
        dollars: candidate.dollars,
        delimiter: candidate.delimiter,
      };
    }

    const start = cursor - candidate.open.length;
    if (
      start < 0 ||
      text.slice(start, cursor) !== candidate.open ||
      escapedAt(text, start)
    ) {
      continue;
    }
    const closeAt = unescapedIndex(text, candidate.close, cursor);
    if (closeAt < 0) continue;
    const source3 = text.slice(cursor, closeAt);
    if (!source3) continue;
    return {
      source: source3,
      start,
      end: closeAt + candidate.close.length,
      dollars: candidate.dollars,
      delimiter: candidate.delimiter,
    };
  }
  return null;
}








function previousChar(state: EditorState, start: number): string {
  if (state.doc.resolve(start).parentOffset === 0) return "";
  return state.doc.textBetween(start - 1, start);
}














function replaceBecomeCommonStyle(
  spec: NodeType,
  state: EditorState,
  start5: number,
  end: number,
  source3: string,
  dollarDollar: number,
  delimiter: MathDelimiter = "dollar",
  keepCaretInside = false,
): Transaction | null {
  const node = spec.createAndFill({
    [dollarCountAttribute]: dollarDollar,
    [mathDelimiterAttribute]: delimiter,
  });
  if (!node) return null;
  const tr = state.tr.replaceRangeWith(start5, end, node);
  tr.insertText(source3, start5 + 1);
  const inserted = tr.doc.nodeAt(start5);
  if (!inserted) return null;
  tr.setSelection(
    keepCaretInside
      ? NodeSelection.create(tr.doc, start5)
      : TextSelection.create(tr.doc, start5 + inserted.nodeSize),
  );
  return tr;
}








export const commonStyleInput = [
  $inputRule((ctx) =>
    new InputRule(latexBracketMath, (state, match, start, end) =>
      replaceBecomeCommonStyle(mathInlineSchema.type(ctx), state, start, end, match[1] ?? "", 1, "bracket"),
    ),
  ),
  $inputRule((ctx) =>
    new InputRule(latexParenMath, (state, match, start, end) =>
      replaceBecomeCommonStyle(mathInlineSchema.type(ctx), state, start, end, match[1] ?? "", 1, "paren"),
    ),
  ),
  $inputRule((ctx) =>
    new InputRule(doubleDollarPattern, (state, match, start, end) =>
      replaceBecomeCommonStyle(mathInlineSchema.type(ctx), state, start, end, match[1] ?? "", 2, "dollar"),
    ),
  ),
  $inputRule((ctx) =>
    new InputRule(singleDollarPattern, (state, match, start, end) =>
      shouldChangeCommonStyle(previousChar(state, start))
        ? replaceBecomeCommonStyle(mathInlineSchema.type(ctx), state, start, end, match[1] ?? "", 1, "dollar")
        : null,
    ),
  ),
];







export function completeInlineMathAtCursor(state: EditorState, spec: NodeType): Transaction | null {
  const { empty, $from } = state.selection;
  if (!empty || !$from.parent.inlineContent) return null;
  if ($from.marks().some((mark) => mark.type.spec.code)) return null;
  for (let depth = $from.depth - 1; depth > 0; depth--) {
    if ($from.node(depth).type.spec.code) return null;
  }

  const textBeforeCaret = $from.parent.textBetween(
    0,
    $from.parentOffset,
    "\n",
    "\n",
  );
  let source3 = "";
  let dollars = 0;
  let delimiter: MathDelimiter = "dollar";
  let startInParagraph = -1;

  const latexBracket = latexBracketMath.exec(textBeforeCaret);
  const latexParen = latexParenMath.exec(textBeforeCaret);
  const double = doubleDollarPattern.exec(textBeforeCaret);
  if (latexBracket?.index !== undefined) {
    source3 = latexBracket[1] ?? "";
    dollars = 1;
    delimiter = "bracket";
    startInParagraph = latexBracket.index;
  } else if (latexParen?.index !== undefined) {
    source3 = latexParen[1] ?? "";
    dollars = 1;
    delimiter = "paren";
    startInParagraph = latexParen.index;
  } else if (double?.index !== undefined) {
    source3 = double[1] ?? "";
    dollars = 2;
    delimiter = "dollar";
    startInParagraph = double.index;
  } else {
    const single = singleDollarPattern.exec(textBeforeCaret);
    if (
      single?.index !== undefined &&
      shouldChangeCommonStyle(
        startInParagraph === 0
          ? ""
          : textBeforeCaret[single.index - 1] ?? "",
      )
    ) {
      source3 = single[1] ?? "";
      dollars = 1;
      delimiter = "dollar";
      startInParagraph = single.index;
    }
  }
  if (startInParagraph < 0) {
    const whole = $from.parent.textBetween(
      0,
      $from.parent.content.size,
      "\n",
      "\n",
    );
    const around = mathSourceAroundCursor(whole, $from.parentOffset);
    if (!around) return null;
    return replaceBecomeCommonStyle(
      spec,
      state,
      $from.start() + around.start,
      $from.start() + around.end,
      around.source,
      around.dollars,
      around.delimiter,
      true,
    );
  }

  const start5 = $from.start() + startInParagraph;
  const end = $from.start() + $from.parentOffset;
  return replaceBecomeCommonStyle(spec, state, start5, end, source3, dollars, delimiter);
}

export const commonStyleCommit = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey("nota-math-inline-commit"),
      appendTransaction: (transactions, _oldState, newState) => {
        if (!transactions.some((tr) => tr.docChanged)) return null;
        return completeInlineMathAtCursor(newState, mathInlineSchema.type(ctx));
      },
    }),
);












export const emptyBlockHeader = /^\$\$\s*$/;




























export function replaceEmptyMathBlockOnEnter(
  view: EditorView,
  blockType: NodeType,
): boolean {
  if (!view.editable) return false;

  const { state } = view;
  const { $from, empty } = state.selection;
  if (!empty) return false;

  const paragraph = $from.parent;
  if (paragraph.type.name !== "paragraph") return false;

  for (let d = $from.depth - 1; d > 0; d--) {
    const nodeName = $from.node(d).type.name;
    if (nodeName === "table_cell" || nodeName === "table_header") return false;
  }

  if (!emptyBlockHeader.test(paragraph.textContent)) return false;


  const atEnd = $from.parentOffset === paragraph.content.size;
  const betweenDoubleDollar =
    paragraph.textContent === "$$" && $from.parentOffset === 1;
  if (!atEnd && !betweenDoubleDollar) return false;

  const emptyBlock = blockType.createAndFill({ value: "" });
  if (!emptyBlock) return false;

  const start = $from.before($from.depth);
  const tr = state.tr.replaceWith(start, start + paragraph.nodeSize, emptyBlock);
  tr.setSelection(NodeSelection.create(tr.doc, start));
  tr.scrollIntoView();
  view.dispatch(tr);
  return true;
}

















export const mathBlockOnEnter = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey("nota-math-block-on-enter"),
      props: {
        handleKeyDown: (view, event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            view.composing
          ) {
            return false;
          }
          return replaceEmptyMathBlockOnEnter(view, mathBlockSchema.type(ctx));
        },
      },
    }),
);
