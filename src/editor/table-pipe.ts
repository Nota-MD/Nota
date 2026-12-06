





















































































































import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";


type StringConvertOption = ReturnType<typeof remarkStringifyOptionsCtx._typeInfo>;

type textHandler = NonNullable<NonNullable<StringConvertOption["handlers"]>["text"]>;


type MdastNode = {
  type: string;
  value?: string;
  children?: MdastNode[];
};








const escapedPipeAtLineStart = /(^|\n)\\(\|)(?=[\t :-])/g;


const HARD_BREAK_NODE = "break";







const separatorLinePattern = /^[\s|:-]*-[\s|:-]*$/;


export type TableSeparatorEvidence =
  | { shape: "known"; line: string }
  | { shape: "never a separator row" }
  | { shape: "uncertain" };







function containsLineBreak(node: MdastNode): boolean {
  if (node.type === HARD_BREAK_NODE) return true;
  if ((node.value ?? "").includes("\n")) return true;
  return (node.children ?? []).some(containsLineBreak);
}







export function nextPhysicalLine(
  node: MdastNode,
  parent: MdastNode | undefined,
): TableSeparatorEvidence {
  const siblings = parent?.children;
  if (!Array.isArray(siblings)) return { shape: "uncertain" };
  let foundNode = false;
  let collectingLine = false;
  let line = "";
  for (const sibling of siblings) {
    if (sibling === node) {
      foundNode = true;
      continue;
    }
    if (!foundNode) continue;
    if (sibling.type === HARD_BREAK_NODE) {
      if (!collectingLine) {
        collectingLine = true;
        line = "";
        continue;
      }
      return { shape: "known", line };
    }
    if (sibling.type !== "text") {


      if (!collectingLine) {
        if (containsLineBreak(sibling)) return { shape: "uncertain" };
        continue;
      }





      return { shape: "never a separator row" };
    }
    const text = sibling.value ?? "";
    if (!collectingLine) {
      const firstBreak = text.indexOf("\n");
      if (firstBreak < 0) continue;
      collectingLine = true;
      const remaining = text.slice(firstBreak + 1);
      const nextBreak = remaining.indexOf("\n");
      if (nextBreak >= 0) {
        return { shape: "known", line: remaining.slice(0, nextBreak) };
      }
      line = remaining;
    } else {
      const nextBreak = text.indexOf("\n");
      if (nextBreak >= 0) {
        return { shape: "known", line: line + text.slice(0, nextBreak) };
      }
      line += text;
    }
  }

  if (!foundNode) return { shape: "uncertain" };


  return { shape: "known", line: collectingLine ? line : "" };
}






export function isTableSeparatorRow(node: MdastNode, parent: MdastNode | undefined): boolean | null {
  const evidence = nextPhysicalLine(node, parent);
  if (evidence.shape === "uncertain") return null;
  if (evidence.shape === "never a separator row") return false;
  return separatorLinePattern.test(evidence.line);
}







export function preserveEscapedTablePipes(source?: textHandler): textHandler {
  return (node, parent, state, info) => {
    if (!source) return node.value ?? "";
    const output = source(node, parent, state, info);

    if (state.stack.includes("tableCell")) return output;
    if (!output.includes("\\|")) return output;
    const localLine = output.split("\n");


    if (localLine.length !== ((node as MdastNode).value ?? "").split("\n").length) return output;
    const parentNode = parent as MdastNode | undefined;
    return output.replace(
      escapedPipeAtLineStart,
      (wholeMatch, prefix: string, escapedPipe: string, offset: number) => {


      const lineNumber =
        output.slice(0, offset + prefix.length + 1).split("\n").length - 1;


      const nextLine = localLine[lineNumber + 1];
      const like = nextLine === undefined
        ? isTableSeparatorRow(node as MdastNode, parentNode)
        : separatorLinePattern.test(nextLine);
      return like === false ? prefix + escapedPipe : wholeMatch;
      },
    );
  };
}
