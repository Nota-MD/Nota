


































































import { $prose } from "@milkdown/kit/utils";
import {
  Plugin,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import {
  Fragment,
  Mark,
  type MarkType,
  type Node as PMNode,
  type NodeType,
} from "@milkdown/kit/prose/model";
import { DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import {
  findActiveMarkRange,
  inlineSyntaxAndEscapeDecorations,
  inlineSyntaxNodeSpec,
  markHintLiteral,
  normalizeInlineBlock,
  normalizeInlineBlockAt,
  noticeClass,
  noticeTable,
  type SyntaxMarkerRange,
  type SyntaxNodeAttribute,
} from "./mark-hint-source";
import { inlineEscapeSpec } from "./inline-escape";
import {
  backspaceEmptyInlinePair,
  backspaceInlineDelimiter,
  deleteEmptyInlinePairForward,
  deleteInlineDelimiter,
  inputInlineDelimiter,
  insertPlainInlineText,
  markHintKey,
  moveInlineCaret,
  type MarkHintState,
} from "./inline-edit";

const composingEditors = new WeakSet<EditorView>();

export {
  findActiveMarkRange,
  inlineSyntaxNodePlugins,
  inlineSyntaxNodeSpec,
  noticeClass,
  noticeTable,
} from "./mark-hint-source";
export {
  backspaceEmptyInlinePair,
  backspaceInlineDelimiter,
  deleteEmptyInlinePairForward,
  deleteInlineDelimiter,
  inputInlineDelimiter,
  insertPlainInlineText,
  markHintKey,
  moveInlineCaret,
} from "./inline-edit";

export function scanOneParagraph(
  doc: PMNode,
  offset: number,
  type: MarkType,
): { from: number; to: number } | null {
  const position = doc.resolve(offset);
  const parent = position.parent;

  if (!parent.inlineContent) return null;


  const children: { from: number; withValue: boolean }[] = [];
  let length = 0;
  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    const width = child.isText === true ? ((child.text as string).length) : child.nodeSize;





    children.push({ from: length, withValue: type.isInSet(child.marks) !== undefined });
    length += width;
  }
  if (length <= 0) return null;


  const withValue = (j: number): boolean => {
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child && j >= child.from) return child.withValue;
    }
    return false;
  };

  const blockFirst = position.start();
  const cursor = Math.min(Math.max(offset - blockFirst, 0), length);












  if (!((cursor < length && withValue(cursor)) || (cursor > 0 && withValue(cursor - 1)))) return null;

  let from = cursor;
  let to = cursor;
  while (from > 0 && withValue(from - 1)) from--;
  while (to < length && withValue(to)) to++;
  return { from: blockFirst + from, to: blockFirst + to };
}









let reportPassMissingName = false;

function checkMissingName(marks: Record<string, MarkType | undefined>): void {
  if (reportPassMissingName) return;
  const missing = noticeTable.filter(({ name }) => !marks[name]).map(({ name }) => name);
  if (!missing.length) return;
  reportPassMissingName = true;
  console.warn(
    `[nota] Inline mark hints are unavailable because these marks are missing: ${missing.join(", ")}. ` +
      "Hint table: src/editor/mark-hint.ts. The italic mark id is `emphasis`, not `em`.",
  );
}









export function splitMarkCharacter(symbolNumber: string): string[] {
  return Array.from(symbolNumber);
}



export const markHintRefresh = "nota-mark-hint-refresh";









export interface InlineCompositionAnchor {
  name: string;
  side: "before" | "after";
  markerFrom: number;
  markerTo: number;
}


export function inlineCompositionAnchor(
  state: EditorState,
  syntaxType: NodeType,
): InlineCompositionAnchor | null {
  if (!state.selection.empty) return null;
  const position = state.selection.from;
  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  for (const { name } of noticeTable) {
    const type = marks[name];
    if (!type) continue;
    const active = findActiveMarkRange(state.doc, position, type, syntaxType);
    if (!active) continue;
    if (active.leftMarker && position === active.leftMarker.from) {
      return {
        name: name,
        side: "before",
        markerFrom: active.leftMarker.from,
        markerTo: active.leftMarker.to,
      };
    }
    if (active.rightMarker && position === active.rightMarker.to) {
      return {
        name: name,
        side: "after",
        markerFrom: active.rightMarker.from,
        markerTo: active.rightMarker.to,
      };
    }
  }
  return null;
}






export function pinCompositionOutsideMarker(
  view: EditorView,
  anchor: InlineCompositionAnchor,
): void {
  const markerPosition =
    anchor.side === "after" ? anchor.markerTo - 1 : anchor.markerFrom;
  const marker = view.nodeDOM(markerPosition);
  if (!(marker instanceof Element) || !marker.parentNode) return;
  const index = Array.prototype.indexOf.call(
    marker.parentNode.childNodes,
    marker,
  );
  if (index < 0) return;
  const root = view.root as {
    getSelection?: () => globalThis.Selection | null;
  };
  const selection = root.getSelection ? root.getSelection() : null;
  if (!selection) return;
  try {
    selection.collapse(
      marker.parentNode,
      anchor.side === "after" ? index + 1 : index,
    );
  } catch {

  }
}







export function relocateComposedText(
  state: EditorState,
  anchor: InlineCompositionAnchor,
  committed: string,
  syntaxType: NodeType,
): Transaction | null {
  if (!committed || !state.selection.empty) return null;
  const type = (state.schema.marks as Record<string, MarkType | undefined>)[
    anchor.name
  ];
  if (!type) return null;
  const caret = state.selection.from;
  const active = findActiveMarkRange(state.doc, caret, type, syntaxType);
  if (!active) return null;

  if (anchor.side === "after") {
    if (!active.rightMarker || caret > active.to) return null;
    const from = caret - committed.length;
    if (from < active.from) return null;
    if (state.doc.textBetween(from, caret, "\uFFFC", "\uFFFC") !== committed) {
      return null;
    }
    const tr = state.tr.delete(from, caret);
    const insertAt = tr.mapping.map(active.rightMarker.to, 1);
    tr.setStoredMarks([]);
    tr.insertText(committed, insertAt, insertAt);
    tr.setSelection(TextSelection.create(tr.doc, insertAt + committed.length));
    return tr;
  }

  if (!active.leftMarker || caret > active.to) return null;
  if (state.doc.textBetween(active.from, caret, "\uFFFC", "\uFFFC") !== committed) {
    return null;
  }
  const insertAt = active.leftMarker.from;
  const tr = state.tr.delete(active.from, caret);
  tr.setStoredMarks([]);
  tr.insertText(committed, insertAt, insertAt);
  tr.setSelection(TextSelection.create(tr.doc, insertAt + committed.length));
  return tr;
}


export function listSyntaxMarkers(doc: PMNode, syntaxType: NodeType): SyntaxMarkerRange[] {
  const single: SyntaxMarkerRange[] = [];
  doc.descendants((node, position) => {
    if (node.type !== syntaxType) return true;
    const attrs = node.attrs as Partial<SyntaxNodeAttribute>;
    single.push({
      from: position,
      to: position + node.nodeSize,
      text: typeof attrs.symbol === "string" ? attrs.symbol : "*",
      syntax: typeof attrs.syntax === "string" ? attrs.syntax : "",
      side: attrs.side === "right" ? "right" : "left",
    });
    return false;
  });
  const output2: SyntaxMarkerRange[] = [];
  for (const marker of single) {
    const last = output2.at(-1);
    if (
      last &&
      last.to === marker.from &&
      last.syntax === marker.syntax &&
      last.side === marker.side
    ) {
      last.to = marker.to;
      last.text += marker.text;
    } else {
      output2.push({ ...marker });
    }
  }
  return output2;
}









function syncInlineMarkers(
  state: EditorState,
  syntaxType: NodeType,
  allowSelection = false,
): Transaction | null {
  if (!state.selection.empty && !allowSelection) return null;
  const marks = state.schema.marks as Record<string, MarkType | undefined>;
  const activeMarks: Mark[] = [];
  const missingByKey = new Map<string, {
    position: number;
    text: string;
    syntax: string;
    side: "left" | "right";
  }>();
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
      const active = findActiveMarkRange(
        state.doc,
        cursor,
        type,
        syntaxType,
      );
      if (!active) continue;
      if (
        state.selection.empty &&
        state.selection.from >= active.from &&
        state.selection.from <= active.to
      ) {
        activeMarks.push(type.create());
      }
      if (!active.leftMarker) {
        const item = {
          position: active.from,
          text: active.left,
          syntax: name,
          side: "left" as const,
        };
        missingByKey.set(
          `${item.syntax}:${item.position}:${item.side}`,
          item,
        );
      }
      if (!active.rightMarker) {
        const item = {
          position: active.to,
          text: active.right,
          syntax: name,
          side: "right" as const,
        };
        missingByKey.set(
          `${item.syntax}:${item.position}:${item.side}`,
          item,
        );
      }
    }
  }
  const missing = Array.from(missingByKey.values());

  const uniqueActiveMarks = activeMarks.filter(
    (mark, index, all) => all.findIndex((other) => other.eq(mark)) === index,
  );
  const atomBefore = state.selection.$from.nodeBefore;
  const atomAfter = state.selection.$from.nodeAfter;
  const adjacentMarks =
    atomBefore && !atomBefore.isText && atomBefore.marks.length
      ? atomBefore.marks
      : atomAfter && !atomAfter.isText
        ? atomAfter.marks
        : [];
  const marksToStore =
    uniqueActiveMarks.length > 0 ? uniqueActiveMarks : adjacentMarks;
  const storedChanged = !Mark.sameSet(state.storedMarks ?? [], marksToStore);
  if (!missing.length && !storedChanged) return null;

  const selectionFrom = state.selection.from;
  const selectionTo = state.selection.to;
  let fromShift = 0;
  let toShift = 0;
  const tr = state.tr;
  for (const item of missing.sort((a, b) => b.position - a.position)) {
    const mapped = tr.mapping.map(item.position, 1);
    if (mapped < selectionFrom || (item.side === "left" && mapped === selectionFrom)) {
      fromShift += item.text.length;
    }
    if (mapped < selectionTo) toShift += item.text.length;
    const nodes = Array.from(item.text).map((symbol) =>
      syntaxType.create({
        syntax: item.syntax,
        side: item.side,
        symbol,
      }),
    );
    tr.insert(mapped, Fragment.fromArray(nodes));
  }
  if (tr.docChanged) {
    const clampPosition = (position: number): number =>
      Math.max(0, Math.min(tr.doc.content.size, position));
    const from = TextSelection.near(
      tr.doc.resolve(clampPosition(selectionFrom + fromShift)),
      1,
    );
    const to = TextSelection.near(
      tr.doc.resolve(clampPosition(selectionTo + toShift)),
      -1,
    );
    tr.setSelection(
      TextSelection.create(
        tr.doc,
        Math.min(from.from, to.from),
        Math.max(from.from, to.from),
      ),
    );
    tr.setMeta("addToHistory", false);
  }
  if (storedChanged) tr.setStoredMarks(marksToStore);
  return tr.docChanged || storedChanged ? tr : null;
}

function pinDomCaretAt(view: EditorView, position: number): void {
  if (view.isDestroyed || view.composing || composingEditors.has(view)) return;
  const point = view.domAtPos(position, 1);
  window
    .getSelection()
    ?.setBaseAndExtent(point.node, point.offset, point.node, point.offset);
}

function pinDomCaretAfterInput(view: EditorView): void {
  const position = view.state.selection.from;
  queueMicrotask(() => pinDomCaretAt(view, position));
  requestAnimationFrame(() => pinDomCaretAt(view, position));
}









export function createMarkHintPlugin(
  syntaxType: NodeType,
  escapeType?: NodeType,
): Plugin {
  let compositionAnchor: InlineCompositionAnchor | null = null;
  let compositionTimer: number | null = null;
  const pinDomCaret = (view: EditorView, position: number) => {
    const markerAt = (pos: number): Element | null => {
      const node = view.nodeDOM(pos);
      return node instanceof Element && node.classList.contains(noticeClass) ? node : null;
    };
    const before = position > 0 ? markerAt(position - 1) : null;
    const after = markerAt(position);
    const marker = before ?? after;
    if (!marker?.parentNode) {
      pinDomCaretAt(view, position);
      return;
    }
    const index = Array.prototype.indexOf.call(marker.parentNode.childNodes, marker);
    if (index < 0) return;
    const selection = window.getSelection();
    const at = before ? index + 1 : index;
    selection?.setBaseAndExtent(marker.parentNode, at, marker.parentNode, at);
  };
  return new Plugin({
      key: markHintKey,
      view: () => {
        return {
          destroy() {
            if (compositionTimer !== null) {
              window.clearTimeout(compositionTimer);
              compositionTimer = null;
            }
          },
        };
      },
      props: {
        decorations: (state) =>
          markHintKey.getState(state)?.decorations ??
          DecorationSet.empty,
        handleKeyDown: (view, event) => {
          if (event.isComposing || view.composing) return false;
          if (
            event.key === "\\" &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            const syntaxType = view.state.schema.nodes.notaSyntax;
            const escapeType = view.state.schema.nodes.notaEscape;
            if (!syntaxType) return false;
            const tr = inputInlineDelimiter(
              view.state,
              syntaxType,
              view.state.selection.from,
              view.state.selection.to,
              "\\",
              escapeType,
              true,
            );
            if (tr) {
              event.preventDefault();
              view.dispatch(tr.scrollIntoView());
              return true;
            }
          }
          if (event.key === "Delete") {
            const tr =
              deleteEmptyInlinePairForward(view.state, syntaxType) ??
              deleteInlineDelimiter(view.state, syntaxType);
            if (tr) {
              event.preventDefault();
              view.dispatch(tr);
              return true;
            }
          }
          if (
            !event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            (event.key === "ArrowLeft" ||
              event.key === "ArrowRight" ||
              event.key === "Home" ||
              event.key === "End")
          ) {
            const tr = moveInlineCaret(view.state, syntaxType, event.key);
            if (tr) {
              view.dispatch(tr);
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                requestAnimationFrame(() => {
                  if (!view.isDestroyed) pinDomCaret(view, view.state.selection.from);
                });
              }
              return true;
            }
          }
          if (event.key !== "Backspace") return false;
          const literalBefore = view.state.selection.$from.nodeBefore;
          if (
            view.state.selection.empty &&
            literalBefore?.type.name === "notaLiteral" &&
            literalBefore.attrs.symbol === "\\"
          ) {
            event.preventDefault();
            const caret = view.state.selection.from;
            const tr = view.state.tr.delete(
              caret - literalBefore.nodeSize,
              caret,
            );
            tr.setSelection(
              TextSelection.create(
                tr.doc,
                caret - literalBefore.nodeSize,
              ),
            );
            view.dispatch(tr.scrollIntoView());
            return true;
          }
          const tr =
            backspaceEmptyInlinePair(view.state, syntaxType) ??
            backspaceInlineDelimiter(view.state, syntaxType, escapeType);
          if (!tr) return false;
          view.dispatch(tr);
          return true;
        },
        handleDOMEvents: {
          beforeinput: (view, rawEvent) => {
            const event = rawEvent as InputEvent;
            if (
              view.composing ||
              event.isComposing ||
              event.inputType !== "insertText" ||
              event.data !== "\\"
            ) {
              return false;
            }
            const syntaxType = view.state.schema.nodes.notaSyntax;
            const escapeType = view.state.schema.nodes.notaEscape;
            if (!syntaxType) return false;
            const tr = inputInlineDelimiter(
              view.state,
              syntaxType,
              view.state.selection.from,
              view.state.selection.to,
              event.data,
              escapeType,
              true,
            );
            if (!tr) return false;
            event.preventDefault();
            view.dispatch(tr.scrollIntoView());
            return true;
          },
          compositionstart: (view) => {
            composingEditors.add(view);
            compositionAnchor = inlineCompositionAnchor(view.state, syntaxType);
            // Do not move the DOM selection here. WebKitGTK anchors the IME
            // candidate window before dispatching compositionstart; changing
            // the selection inside this handler leaves the preedit detached.
            // The committed text is relocated outside the markers in
            // compositionend below.
            return false;
          },
          compositionend: (view, event) => {
            composingEditors.delete(view);
            const anchor = compositionAnchor;
            const committed = event.data ?? "";
            compositionAnchor = null;
            if (compositionTimer !== null) {
              window.clearTimeout(compositionTimer);
            }
            const settle = (attempt = 0) => {
              compositionTimer = window.setTimeout(() => {
                compositionTimer = null;
                if (view.isDestroyed) return;


                if (view.composing && attempt < 5) {
                  settle(attempt + 1);
                  return;
                }
                const relocated = anchor
                  ? relocateComposedText(view.state, anchor, committed, syntaxType)
                  : null;
                const tr = relocated ?? view.state.tr;
                tr.setMeta(markHintRefresh, true);
                view.dispatch(tr.scrollIntoView());
              }, 40);
            };
            settle();
            return false;
          },
        },
      },
      state: {
        init: (_config, state): MarkHintState => ({
          suppressedAt: null,
          decorations: inlineSyntaxAndEscapeDecorations(
            state,
            syntaxType,
            escapeType,
          ),
        }),
        apply: (tr, value, _oldState, state): MarkHintState => {
          const own = tr.getMeta(markHintKey) as number | null | undefined;
          let suppressedAt = value.suppressedAt;
          let refresh = false;
          if (own !== undefined) {
            suppressedAt = own;
            refresh = true;
          } else if (tr.docChanged) {
            suppressedAt = null;
            refresh = true;
          } else if (tr.selectionSet) {
            const samePoint =
              value.suppressedAt !== null &&
              tr.selection.from === value.suppressedAt;
            if (!samePoint) suppressedAt = null;
            refresh = !samePoint;
          }
          if (tr.getMeta(markHintRefresh) === true) refresh = true;

          return refresh
            ? {
                suppressedAt,
                decorations: inlineSyntaxAndEscapeDecorations(
                  state,
                  syntaxType,
                  escapeType,
                  suppressedAt,
                ),
              }
            : value;
        },
      },
      appendTransaction: (transactions, oldState, newState) => {




        if (transactions.some((tr) => tr.getMeta("composition") != null)) {
          return null;
        }
        if (transactions.some((tr) => tr.getMeta(markHintLiteral) === true)) {
          return null;
        }
        const marks = newState.schema.marks as Record<string, MarkType | undefined>;
        checkMissingName(marks);

        if (transactions.some((tr) => tr.selectionSet)) {
          const oldSelection = oldState.selection;
          let depth = oldSelection.$from.depth;
          while (
            depth > 0 &&
            !oldSelection.$from.node(depth).isTextblock
          ) {
            depth--;
          }
          if (oldSelection.$from.node(depth).isTextblock) {
            let oldBlock = oldSelection.$from.before(depth);
            for (const transaction of transactions) {
              oldBlock = transaction.mapping.map(oldBlock);
            }
            let newDepth = newState.selection.$from.depth;
            while (
              newDepth > 0 &&
              !newState.selection.$from.node(newDepth).isTextblock
            ) {
              newDepth--;
            }
            const newBlock = newState.selection.$from.node(newDepth)
              .isTextblock
              ? newState.selection.$from.before(newDepth)
              : null;
            if (oldBlock !== newBlock) {
              const normalized = normalizeInlineBlockAt(
                newState,
                syntaxType,
                oldBlock,
                escapeType,
              );
              if (normalized) return normalized;
            }
          }
        }

        if (
          transactions.some(
            (tr) =>
              tr.docChanged ||
              tr.selectionSet ||
              tr.getMeta(markHintRefresh) === true,
          )
        ) {
          const normalized = normalizeInlineBlock(newState, syntaxType, escapeType);
          if (normalized) return normalized;
        }
        const selectionMarkChanged = transactions.some((tr) =>
          tr.steps.some(
            (step) =>
              step.toJSON().stepType === "addMark" ||
              step.toJSON().stepType === "removeMark",
          ),
        );
        return syncInlineMarkers(
          newState,
          syntaxType,
          selectionMarkChanged,
        );
      },
  });
}







export const literalInlineInput = (autoPair: boolean) => $prose(
  () =>
    new Plugin({
      props: {
        handleTextInput: (view, from, to, text) => {
          if (
            view.composing ||
            text.length !== 1 ||
            !"*_=~^`$\\".includes(text) ||
            view.state.selection.$from.parent.type.spec.code
          ) {
            return false;
          }
          const syntaxType = view.state.schema.nodes.notaSyntax;
          const escapeType = view.state.schema.nodes.notaEscape;
          if (text === "\\") {



            if (syntaxType) {
              const tr = inputInlineDelimiter(
                view.state,
                syntaxType,
                from,
                to,
                text,
                escapeType,
                true,
              );
              if (tr) {
                view.dispatch(tr.scrollIntoView());
                pinDomCaretAfterInput(view);
                return true;
              }
            }
            const tr = insertPlainInlineText(view.state, from, to, text);
            view.dispatch(tr.scrollIntoView());
            return true;
          }
          if (syntaxType) {
            const tr = inputInlineDelimiter(
              view.state,
              syntaxType,
              from,
              to,
              text,
              escapeType,
              false,
              autoPair,
            );
            if (tr) {
              view.dispatch(tr.scrollIntoView());
              pinDomCaretAfterInput(view);
              return true;
            }
          }
          view.dispatch(view.state.tr.insertText(text, from, to).scrollIntoView());
          pinDomCaretAfterInput(view);
          return true;
        },
      },
    }),
);

export const markHint = $prose((ctx) =>
  createMarkHintPlugin(inlineSyntaxNodeSpec.type(ctx), inlineEscapeSpec.type(ctx)),
);
