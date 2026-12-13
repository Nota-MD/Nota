/**
 * Text serialization is deliberately literal.
 *
 * Ordinary text is returned as stored. The editor never calls the upstream
 * safe serializer for text, never adds backslashes, and never replaces source
 * characters with inline atoms. Explicit user backslashes remain untouched.
 *
 * The only exception is GFM table-cell text. It uses the upstream safe text
 * handler so literal pipes and backslashes survive the cell grammar. In
 * particular, a pipe is written as `\|`, and a pipe preceded by literal
 * backslashes has those backslashes escaped as well.
 *
 * The WebKit NBSP that appears immediately after a real inline atom is still
 * normalized to an ordinary space as before.
 */

import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";

import { replaceNbspAfterInlineAtom } from "./atom-space";


type StringConvertOption = ReturnType<typeof remarkStringifyOptionsCtx._typeInfo>;

export type textHandler = NonNullable<NonNullable<StringConvertOption["handlers"]>["text"]>;

interface TextNodeLike {
  type?: string;
  value?: string;
  children?: TextNodeLike[];
}

function previousSiblingType(
  node: TextNodeLike,
  parent: TextNodeLike | undefined,
): string | undefined {
  const siblings = parent?.children;
  if (!Array.isArray(siblings)) return undefined;
  const index = siblings.indexOf(node);
  return index > 0 ? siblings[index - 1]?.type : undefined;
}

/**
 * Text is written exactly as stored. In particular the editor never asks the
 * Markdown serializer to add backslashes and never replaces source characters
 * with inline atoms. The only normalization retained here is the WebKit NBSP
 * immediately following a real inline atom.
 */
function literalTextWithoutEscapes(source?: textHandler): textHandler {
  return (node, parent, state, info) => {
    let value = node.value ?? "";
    const parentNode = parent as TextNodeLike | undefined;
    const inTableCell =
      parentNode?.type === "tableCell" ||
      state.stack.includes("tableCell");
    if (inTableCell && source) {
      value = source(node, parent, state, info);
    } else if (!parentNode || !("type" in parentNode) || parentNode.type !== "code") {
      value = value.replace(
        /^(#{1,6})([ \u00a0]+)/,
        (_match: string, markers: string, spaces: string) =>
          markers + spaces.replaceAll("\u00a0", " "),
      );
    }
    const previous = previousSiblingType(
      node as TextNodeLike,
      parentNode,
    );
    return replaceNbspAfterInlineAtom(value, previous);
  };
}

/** Return the literal-text policy, with table cells using the safe serializer. */
export function textHandlerChain(source?: textHandler): textHandler {
  return literalTextWithoutEscapes(source);
}
