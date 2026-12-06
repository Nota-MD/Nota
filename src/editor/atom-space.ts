

































































































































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










export function ReplaceNbspAfterInlineAtom(value2: string, beforeValueBrotherType: string | undefined): string {
  if (
    value2.startsWith(Nbsp) &&
    beforeValueBrotherType !== undefined &&
    inlineAtom.has(beforeValueBrotherType)
  ) {
    return " " + value2.slice(Nbsp.length);
  }
  return value2;
}







function beforeValueBrotherType(node: MdastNode, parent: MdastNode | undefined): string | undefined {
  const brother = parent?.children;
  if (!Array.isArray(brother)) return undefined;
  const position3 = brother.indexOf(node);
  if (position3 <= 0) return undefined;
  return brother[position3 - 1]?.type;
}












export function SpaceAfterAtom(source?: textHandler): textHandler {
  return (node, parent, state, info) => {
    if (!source) return node.value ?? "";
    const value2 = node.value ?? "";
    const newValue = ReplaceNbspAfterInlineAtom(
      value2,
      beforeValueBrotherType(node as MdastNode, parent as MdastNode | undefined),
    );


    if (newValue === value2) return source(node, parent, state, info);
    return source({ ...node, value: newValue }, parent, state, info);
  };
}
