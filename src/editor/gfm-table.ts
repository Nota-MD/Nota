import { tableSchema } from "@milkdown/kit/preset/gfm";
import type { MarkdownNode } from "@milkdown/kit/transformer";

function emptyCell(): MarkdownNode {
  return {
    type: "tableCell",
    children: [],
  } as MarkdownNode;
}

function normalizedRows(node: MarkdownNode): MarkdownNode[] {
  const rows = (node.children ?? []) as MarkdownNode[];
  const header = rows[0];
  if (!header) return [];
  const columnCount = header.children?.length ?? 0;
  if (columnCount === 0) return [];
  return rows.map((row, index) => {
    const cells = (row.children ?? []) as MarkdownNode[];
    return {
      ...row,
      align: node.align,
      isHeader: index === 0,
      children: Array.from(
        { length: columnCount },
        (_, column) => cells[column] ?? emptyCell(),
      ),
    } as MarkdownNode;
  });
}

export const gfmTable = tableSchema.extendSchema((previous) => (ctx) => ({
  ...previous(ctx),
  content: "table_header_row table_row*",
  parseMarkdown: {
    match: ({ type }) => type === "table",
    runner: (state, node, type) => {
      state.openNode(type);
      state.next(normalizedRows(node));
      state.closeNode();
    },
  },
}));
