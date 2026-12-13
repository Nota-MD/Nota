






import { $nodeSchema } from "@milkdown/kit/utils";
import { TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import {
  Fragment,
  Mark,
  type MarkType,
  type Node as PMNode,
  type NodeType,
} from "@milkdown/kit/prose/model";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { markTable } from "./inline-marks";
import { inlineSyntaxDecorations } from "./plain-syntax";
import {
  inlineTextSegments,
  parseInlineDelimiters,
  type InlineMarkName,
} from "./inline-delimiter";


export const noticeClass = "nota-syntax-marker";






















export const noticeTable: readonly { name: string; left: string; right: string }[] = [
  { name: "strong", left: "**", right: "**" },
  { name: "emphasis", left: "*", right: "*" },
  { name: "inlineCode", left: "`", right: "`" },
  { name: "strike_through", left: "~~", right: "~~" },
  ...markTable.map((spec) => ({
    name: spec.label,
    left: spec.left,
    right: spec.right,
  })),
];

export interface SyntaxNodeAttribute {
  syntax: string;
  side: "left" | "right";
  symbol: string;
}









export const inlineSyntaxNodeSpec = $nodeSchema("notaSyntax", () => ({
  inline: true,
  group: "inline",
  atom: true,
  marks: "",
  selectable: false,
  attrs: {
    syntax: { default: "" },
    side: { default: "left" },
    symbol: { default: "*" },
  },
  parseDOM: [
    {
      tag: `span.${noticeClass}`,
      getAttrs: (dom: HTMLElement | string) => ({
        syntax: typeof dom === "string" ? dom : (dom.dataset.syntax ?? ""),
        side: typeof dom === "string" ? "left" : (dom.dataset.side ?? "left"),
        symbol: typeof dom === "string" ? "*" : dom.textContent ?? "*",
      }),
    },
  ],
  toDOM: (node: PMNode) => {
    const attrs = node.attrs as SyntaxNodeAttribute;
    return [
      "span",
      {
        class: `${noticeClass} nota-syntax-hidden`,
        "data-syntax": attrs.syntax,
        "data-side": attrs.side,
      },
      attrs.symbol,
    ];
  },
  parseMarkdown: {
    match: () => false,
    runner: () => {},
  },
  toMarkdown: {
    match: (node: PMNode) => node.type.name === "notaSyntax",
    runner: () => {},
  },
}));


export const inlineSyntaxNodePlugins = inlineSyntaxNodeSpec.flat() as unknown as MilkdownPlugin[];

interface InlineSourceSegment {
  text: string;
  marks: readonly InlineMarkName[];
}

interface InlineSourceSnapshot {
  source: string;
  /** Document offset relative to the block start → visible source offset. */
  at: Map<number, number>;
  segments: readonly InlineSourceSegment[];
}

function noticeName(name: string): InlineMarkName {
  return name as InlineMarkName;
}

function supportedInlineMarks(
  marks: Record<string, MarkType | undefined>,
): Set<InlineMarkName> {
  return new Set(
    noticeTable
      .filter((spec) => marks[spec.name])
      .map((spec) => noticeName(spec.name)),
  );
}

export function inlineSyntaxAndEscapeDecorations(
  state: EditorState,
  syntaxType: NodeType,
  escapeType?: NodeType,
  _suppressedAt: number | null = null,
): DecorationSet {
  const base = inlineSyntaxDecorations(state);
  const decorations: Decoration[] = [];
  const activeMarkers = new Set<number>();
  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  const cursors = state.selection.empty
    ? [state.selection.from]
    : [
        state.selection.from,
        state.selection.to,
        state.selection.from + 1,
        state.selection.to - 1,
      ].filter(
        (position) =>
          position >= 0 && position <= state.doc.content.size,
      );
  for (const { name } of noticeTable) {
    const type = marks[name];
    if (!type) continue;
    for (const cursor of cursors) {
      const active = findActiveMarkRange(state.doc, cursor, type, syntaxType);
      for (const marker of [active?.leftMarker, active?.rightMarker]) {
        if (!marker) continue;
        for (let position = marker.from; position < marker.to; position++) {
          activeMarkers.add(position);
        }
      }
    }
  }

  for (const position of activeMarkers) {
    decorations.push(
      Decoration.node(position, position + 1, {
        class: "nota-syntax-active",
      }),
    );
  }

  if (!escapeType) {
    return decorations.length ? base.add(state.doc, decorations) : base;
  }

  state.doc.descendants((node, position) => {
    if (node.type !== escapeType) return true;
    const caret = state.selection.from;
    if (caret >= position - 1 && caret <= position + node.nodeSize + 1) {
      decorations.push(
        Decoration.node(position, position + node.nodeSize, {
          class: "nota-escape-active",
        }),
      );
    }
    return false;
  });
  return decorations.length ? base.add(state.doc, decorations) : base;
}

function markNamesOn(
  node: PMNode,
  marks: Record<string, MarkType | undefined>,
): InlineMarkName[] | null {
  const allowed = new Set(noticeTable.map((spec) => spec.name));
  if (node.marks.some((mark) => !allowed.has(mark.type.name))) return null;
  return noticeTable
    .filter((spec) => marks[spec.name]?.isInSet(node.marks))
    .map((spec) => noticeName(spec.name));
}

function sameMarks(a: readonly InlineMarkName[], b: readonly InlineMarkName[]): boolean {
  return a.length === b.length && a.every((mark, index) => mark === b[index]);
}

function pushSegment(
  segments: InlineSourceSegment[],
  text: string,
  marks: readonly InlineMarkName[],
): void {
  if (!text) return;
  const previous = segments.at(-1);
  if (previous && sameMarks(previous.marks, marks)) {
    segments[segments.length - 1] = {
      text: previous.text + text,
      marks,
    };
  } else {
    segments.push({ text: text, marks });
  }
}

/**
 * Rebuild the exact delimiter-bearing source represented by one paragraph.
 *
 * Syntax nodes are presentation artifacts and are deliberately ignored here.
 * The semantic marks serialize back to their canonical delimiters, while any
 * literal punctuation that survived an edit remains ordinary text.
 */
export function serializeInlineBlock(
  parent: PMNode,
  syntaxType: NodeType,
  marks: Record<string, MarkType | undefined>,
): InlineSourceSnapshot | null {
  let source = "";
  let previous: InlineMarkName[] = [];
  let documentOffset = 0;
  const at = new Map<number, number>();
  const segments: InlineSourceSegment[] = [];

  const emit = (side: "left" | "right", names: readonly InlineMarkName[]): void => {
    for (const name of names) {
      const spec = noticeTable.find((item) => item.name === name);
      if (spec) source += side === "left" ? spec.left : spec.right;
    }
  };

  at.set(0, 0);
  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    if (child.type === syntaxType) {
      at.set(documentOffset, source.length);
      documentOffset += child.nodeSize;
      at.set(documentOffset, source.length);
      continue;
    }
    if (!child.isText) return null;
    const current = markNamesOn(child, marks);
    if (current === null) return null;

    const closing = previous.filter((mark) => !current.includes(mark)).reverse();
    const opening = current.filter((mark) => !previous.includes(mark));
    emit("right", closing);
    emit("left", opening);
    previous = current;

    const text = child.text ?? "";
    const sourceStart = source.length;
    for (let offset = 0; offset <= text.length; offset++) {
      at.set(documentOffset + offset, sourceStart + offset);
    }
    source += text;
    pushSegment(segments, text, current);
    documentOffset += child.nodeSize;
  }
  emit("right", previous.slice().reverse());
  return { source, at, segments };
}

function sameSegments(
  left: readonly InlineSourceSegment[],
  right: readonly InlineSourceSegment[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (segment, index) =>
        segment.text === right[index]?.text &&
        sameMarks(segment.marks, right[index]?.marks ?? []),
    )
  );
}

function inlineNodes(
  schema: EditorState["schema"],
  segments: readonly InlineSourceSegment[],
  parsed: ReturnType<typeof parseInlineDelimiters>,
  escapeType?: NodeType,
): PMNode[] {
  const nodes: PMNode[] = [];
  let offset = 0;
  for (const segment of segments) {
    const marks = segment.marks
      .map((name) => schema.marks[name])
      .filter((mark): mark is MarkType => mark !== undefined)
      .map((mark) => mark.create());
    let local = 0;
    while (local < segment.text.length) {
      const escape = parsed.escapes.find((item) => item.at === offset + local);
      if (escape && escapeType) {
        nodes.push(escapeType.create({ symbol: escape.symbol }, null, marks));
        local++;
        continue;
      }
      const nextEscape = escapeType
        ? parsed.escapes.find(
            (item) =>
              item.at > offset + local &&
              item.at < offset + segment.text.length,
          )
        : undefined;
      const end = nextEscape
        ? nextEscape.at - offset
        : segment.text.length;
      nodes.push(schema.text(segment.text.slice(local, end), marks));
      local = end;
    }
    offset += segment.text.length;
  }
  return nodes;
}

/**
 * Add the visible delimiter characters for the mark under the caret. These
 * are character-sized inline nodes so the caret can stop on either side of a
 * delimiter or between the two stars in `**`.
 */
function addActiveMarkersToTransaction(
  tr: Transaction,
  syntaxType: NodeType,
): void {
  const marks = tr.doc.type.schema.marks as Record<string, MarkType | undefined>;
  const inserts: Array<{
    position: number;
    syntax: string;
    side: "left" | "right";
    text: string;
  }> = [];
  for (const { name } of noticeTable) {
    const type = marks[name];
    if (!type) continue;
    const active = findActiveMarkRange(
      tr.doc,
      tr.selection.from,
      type,
      syntaxType,
    );
    if (!active) continue;
    if (!active.leftMarker) {
      inserts.push({
        position: active.from,
        syntax: name,
        side: "left",
        text: active.left,
      });
    }
    if (!active.rightMarker) {
      inserts.push({
        position: active.to,
        syntax: name,
        side: "right",
        text: active.right,
      });
    }
  }
  if (!inserts.length) return;
  const caretBefore = tr.selection.from;
  let caretShift = 0;
  for (const item of inserts.sort((a, b) => b.position - a.position)) {
    if (item.position <= caretBefore) caretShift += item.text.length;
    const nodes = Array.from(item.text).map((symbol) =>
      syntaxType.create({ syntax: item.syntax, side: item.side, symbol }),
    );
    tr.insert(item.position, Fragment.fromArray(nodes));
  }
  tr.setSelection(TextSelection.create(tr.doc, caretBefore + caretShift));
}

export interface InlineRewrite {
  /** Offsets in the canonical visible source, not ProseMirror document positions. */
  from: number;
  to: number;
  insert: string;
  /** Optional source caret after the edit, used by paired delimiter input. */
  caret?: number;
}

export const markHintLiteral = "nota-mark-hint-literal";

export function rewriteInlineBlock(
  state: EditorState,
  syntaxType: NodeType,
  edit: InlineRewrite,
  escapeType?: NodeType,
): Transaction | null {
  const { $from } = state.selection;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).isTextblock) depth--;
  const parent = $from.node(depth);
  if (!parent.isTextblock || parent.type.spec.code) return null;

  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  const parentStart = $from.start(depth);
  const snapshot = serializeInlineBlock(parent, syntaxType, marks);
  if (!snapshot) return null;
  const enabled = supportedInlineMarks(marks);

  const start5 = edit.from;
  const end = edit.to;
  if (start5 === undefined || end === undefined || start5 > end) return null;
  const nextSource =
    snapshot.source.slice(0, start5) +
    edit.insert +
    snapshot.source.slice(end);
  const next = parseInlineDelimiters(nextSource, enabled);
  const nodes = inlineNodes(
    state.schema,
    inlineTextSegments(next, enabled),
    next,
    escapeType,
  );
  const tr = state.tr.replaceWith(
    parentStart,
    parentStart + parent.content.size,
    Fragment.fromArray(nodes),
  );
  const caretSource = Math.max(
    0,
    Math.min(nextSource.length, edit.caret ?? start5 + edit.insert.length),
  );
  const caret = parentStart + (next.sourceToText[caretSource] ?? next.text.length);
  tr.setSelection(TextSelection.create(tr.doc, Math.max(0, Math.min(tr.doc.content.size, caret))));
  addActiveMarkersToTransaction(tr, syntaxType);
  const exactCaret = caretInsideSourceMarker(
    tr,
    parentStart,
    caretSource,
    syntaxType,
  );
  if (exactCaret !== null) {
    tr.setSelection(TextSelection.create(tr.doc, exactCaret));
  }
  setStoredInlineMarks(tr, syntaxType);
  return tr;
}

function activeInlineMarks(
  state: Pick<EditorState, "doc" | "schema" | "selection">,
  syntaxType: NodeType,
): Mark[] {
  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  const activeMarks: Mark[] = [];
  for (const { name } of noticeTable) {
    const type = marks[name];
    if (!type) continue;
    const active = findActiveMarkRange(
      state.doc,
      state.selection.from,
      type,
      syntaxType,
    );
    if (
      active &&
      state.selection.from >= active.from &&
      state.selection.from <= active.to
    ) {
      activeMarks.push(type.create());
    }
  }
  return activeMarks.filter(
    (mark, index, all) => all.findIndex((other) => other.eq(mark)) === index,
  );
}

function setStoredInlineMarks(tr: Transaction, syntaxType: NodeType): void {
  tr.setStoredMarks(
    activeInlineMarks(
      {
        doc: tr.doc,
        schema: tr.doc.type.schema,
        selection: tr.selection,
      },
      syntaxType,
    ),
  );
}

function caretInsideSourceMarker(
  tr: Transaction,
  parentStart: number,
  sourceOffset: number,
  syntaxType: NodeType,
): number | null {
  const parent = tr.doc.nodeAt(parentStart - 1);
  if (!parent?.isTextblock) return null;
  const marks = tr.doc.type.schema.marks as Record<string, MarkType | undefined>;
  const snapshot = serializeInlineBlock(parent, syntaxType, marks);
  if (!snapshot) return null;
  const near = Math.min(
    Math.max(tr.selection.from, parentStart),
    parentStart + parent.content.size,
  );

  for (const { name } of noticeTable) {
    const type = marks[name];
    if (!type) continue;
    const active = findActiveMarkRange(tr.doc, near, type, syntaxType);
    if (!active) continue;
    const contentStart = snapshot.at.get(active.from - parentStart);
    const contentEnd = snapshot.at.get(active.to - parentStart);
    if (contentStart === undefined || contentEnd === undefined) continue;

    const right = active.rightMarker;
    if (
      right &&
      sourceOffset >= contentEnd &&
      sourceOffset <= contentEnd + right.text.length
    ) {
      return right.from + sourceOffset - contentEnd;
    }
  }
  return null;
}

function normalizedInlineReplacement(
  state: EditorState,
  syntaxType: NodeType,
  escapeType: NodeType | undefined,
  parent: PMNode,
  parentStart: number,
): Transaction | null {
  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  const snapshot = serializeInlineBlock(parent, syntaxType, marks);
  if (!snapshot) return null;
  const enabled = supportedInlineMarks(marks);
  const parsed = parseInlineDelimiters(snapshot.source, enabled);
  const segments = inlineTextSegments(parsed, enabled);
  if (sameSegments(snapshot.segments, segments)) return null;

  const nodes = inlineNodes(state.schema, segments, parsed, escapeType);
  return state.tr.replaceWith(
    parentStart,
    parentStart + parent.content.size,
    Fragment.fromArray(nodes),
  );
}

function textblockBefore(
  state: EditorState,
  position: number,
): { parent: PMNode; parentStart: number; nodePosition: number } | null {
  const nodePosition = Math.max(0, Math.min(state.doc.content.size, position));
  const parent = state.doc.nodeAt(nodePosition);
  if (!parent?.isTextblock) return null;
  return { parent, parentStart: nodePosition + 1, nodePosition };
}

/**
 * Normalize a specific text block after the caret has left it. The current
 * selection may now be in another paragraph, so this path intentionally leaves
 * the selection and its active marker insertion to the ordinary transaction
 * handling.
 */
export function normalizeInlineBlockAt(
  state: EditorState,
  syntaxType: NodeType,
  nodePosition: number,
  escapeType?: NodeType,
): Transaction | null {
  const target = textblockBefore(state, nodePosition);
  if (!target || target.parent.type.spec.code) return null;
  return normalizedInlineReplacement(
    state,
    syntaxType,
    escapeType,
    target.parent,
    target.parentStart,
  );
}

/**
 * Re-parse the current paragraph whenever its meaningful text/mark projection
 * changed. This is the semantic half of the renderer; `appendTransaction`
 * separately adds the visible delimiter nodes for the active mark.
 */
export function normalizeInlineBlock(
  state: EditorState,
  syntaxType: NodeType,
  escapeType?: NodeType,
): Transaction | null {
  if (!state.selection.empty) return null;
  const { $from } = state.selection;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).isTextblock) depth--;
  const parent = $from.node(depth);
  if (!parent.isTextblock || parent.type.spec.code) return null;
  const parentStart = $from.start(depth);
  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  const snapshot = serializeInlineBlock(parent, syntaxType, marks);
  if (!snapshot) return null;
  const tr = normalizedInlineReplacement(
    state,
    syntaxType,
    escapeType,
    parent,
    parentStart,
  );
  if (!tr) return null;
  const enabled = supportedInlineMarks(marks);
  const parsed = parseInlineDelimiters(snapshot.source, enabled);
  const cursorSource = snapshot.at.get(state.selection.from - parentStart) ?? snapshot.source.length;
  const caret =
    parentStart + (parsed.sourceToText[cursorSource] ?? parsed.text.length);
  tr.setSelection(TextSelection.create(tr.doc, Math.max(0, Math.min(tr.doc.content.size, caret))));
  addActiveMarkersToTransaction(tr, syntaxType);
  const exactCaret = caretInsideSourceMarker(
    tr,
    parentStart,
    cursorSource,
    syntaxType,
  );
  if (exactCaret !== null) {
    tr.setSelection(TextSelection.create(tr.doc, exactCaret));
  }
  setStoredInlineMarks(tr, syntaxType);
  return tr;
}





























export interface SyntaxMarkerRange {
  from: number;
  to: number;
  text: string;
  syntax: string;
  side: "left" | "right";
}

export interface ActiveMarkRange {
  name: string;
  left: string;
  right: string;
  from: number;
  to: number;
  leftMarker: SyntaxMarkerRange | null;
  rightMarker: SyntaxMarkerRange | null;
}








export function findActiveMarkRange(
  doc: PMNode,
  position: number,
  type: MarkType,
  syntaxType: NodeType,
): ActiveMarkRange | null {
  const at = doc.resolve(position);
  let depth = at.depth;


  while (depth > 0 && at.node(depth).type === syntaxType) depth--;
  const parent = at.node(depth);
  if (!parent.inlineContent) return null;

  const rows: Array<{
    from: number;
    to: number;
    marked: boolean;
    syntax: SyntaxNodeAttribute | null;
  }> = [];
  let offset = at.start(depth);
  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    const syntax = child.type === syntaxType ? child : null;
    const attrs = syntax?.attrs as Partial<SyntaxNodeAttribute> | undefined;
    rows.push({
      from: offset,
      to: offset + child.nodeSize,
      marked: child.isText && !syntax && type.isInSet(child.marks) !== undefined,
      syntax: syntax
        ? {
            syntax: typeof attrs?.syntax === "string" ? attrs.syntax : "",
            side: attrs?.side === "right" ? "right" : "left",
            symbol: typeof attrs?.symbol === "string" ? attrs.symbol : "*",
          }
        : null,
    });
    offset += child.nodeSize;
  }

  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]!.marked) continue;
    const begin = i;
    let end = i;
    while (end + 1 < rows.length && rows[end + 1]!.marked) end++;

    const contentFrom = rows[begin]!.from;
    const contentTo = rows[end]!.to;
    const markerGroup = (
      index: number,
      direction: -1 | 1,
      side: "left" | "right",
    ): SyntaxMarkerRange | null => {
      const first = rows[index];
      const spec = noticeTable.find((item) => item.name === type.name);
      const expected = spec
        ? Array.from(side === "left" ? spec.left : spec.right).length
        : 0;
      if (
        first?.syntax?.syntax !== type.name ||
        first.syntax.side !== side
      ) {
        return null;
      }
      let edge = index;
      while (
        rows[edge + direction]?.syntax?.syntax === type.name &&
        rows[edge + direction]?.syntax?.side === side &&
        Math.abs(edge - index) + 1 < expected
      ) {
        edge += direction;
      }
      const ordered =
        direction < 0
          ? rows.slice(edge, index + 1)
          : rows.slice(index, edge + 1);
      return {
        from: ordered[0]!.from,
        to: ordered.at(-1)!.to,
        text: ordered.map((row) => row.syntax?.symbol ?? "*").join(""),
        syntax: type.name,
        side,
      };
    };
    const adjacentSyntaxMarker = (
      start5: number,
      direction: -1 | 1,
      side: "left" | "right",
    ): SyntaxMarkerRange | null => {
      for (
        let index = start5;
        rows[index]?.syntax?.side === side;
        index += direction
      ) {
        if (rows[index]?.syntax?.syntax === type.name) {
          return markerGroup(index, direction, side);
        }
      }
      return null;
    };
    const leftMarker =
      begin > 0 ? adjacentSyntaxMarker(begin - 1, -1, "left") : null;
    const rightMarker =
      end + 1 < rows.length
        ? adjacentSyntaxMarker(end + 1, 1, "right")
        : null;
    // Nested marks produce adjacent marker groups (`***1***`). At the outer
    // edge the cursor is still inside every nested mark, even if its own
    // two-star group closed one node earlier. Extend the hit area through the
    // adjacent marker cluster; otherwise selecting the outer edge removes the
    // emphasis markers first and turns a triple-star edit into a strong-only
    // edit before Backspace ever reaches the nested reducer.
    let leftBoundary = contentFrom;
    for (let row = begin - 1; row >= 0 && rows[row]?.syntax?.side === "left"; row--) {
      leftBoundary = rows[row]!.from;
    }
    let rightBoundary = contentTo;
    for (
      let row = end + 1;
      row < rows.length && rows[row]?.syntax?.side === "right";
      row++
    ) {
      rightBoundary = rows[row]!.to;
    }
    if (position >= leftBoundary && position <= rightBoundary) {
      const spec = noticeTable.find((item) => item.name === type.name);
      if (!spec) return null;
      return {
        name: spec.name,
        left: spec.left,
        right: spec.right,
        from: contentFrom,
        to: contentTo,
        leftMarker,
        rightMarker,
      };
    }
    i = end;
  }
  return null;
}
