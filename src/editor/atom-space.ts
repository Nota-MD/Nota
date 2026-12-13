

































































































































import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";





export const Nbsp = "\u00a0";








type StringConvertOption = ReturnType<typeof remarkStringifyOptionsCtx._typeInfo>;

type textHandler = NonNullable<NonNullable<StringConvertOption["handlers"]>["text"]>;


interface MdastNode {
  type?: string;
  value?: string;
  children?: MdastNode[];
}





















const inlineAtom = new Set([
  "inlineMath",
  "image",
  "break",
  "notaSyntax",
  "notaEscape",
  "notaLiteral",
]);










export function replaceNbspAfterInlineAtom(value2: string, previousSiblingType: string | undefined): string {
  if (
    value2.startsWith(Nbsp) &&
    previousSiblingType !== undefined &&
    inlineAtom.has(previousSiblingType)
  ) {
    return " " + value2.slice(Nbsp.length);
  }
  return value2;
}







function previousSiblingType(node: MdastNode, parent: MdastNode | undefined): string | undefined {
  const siblings = parent?.children;
  if (!Array.isArray(siblings)) return undefined;
  const position3 = siblings.indexOf(node);
  if (position3 <= 0) return undefined;
  return siblings[position3 - 1]?.type;
}












export function SpaceAfterAtom(source?: textHandler): textHandler {
  return (node, parent, state, info) => {
    if (!source) return node.value ?? "";
    const value2 = node.value ?? "";
    const updatedValue = replaceNbspAfterInlineAtom(
      value2,
      previousSiblingType(node as MdastNode, parent as MdastNode | undefined),
    );


    if (updatedValue === value2) return source(node, parent, state, info);
    return source({ ...node, value: updatedValue }, parent, state, info);
  };
}
