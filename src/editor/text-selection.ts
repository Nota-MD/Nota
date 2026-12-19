import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

const textSelectionKey = new PluginKey<DecorationSet>("nota-text-selection");
const textSelectionClass = "nota-text-selection";

function textSelectionDecorations(state: EditorState): DecorationSet {
  if (state.selection.empty) return DecorationSet.empty;
  const { from, to } = state.selection;
  const decorations: Decoration[] = [];

  state.doc.nodesBetween(from, to, (node, position) => {
    if (node.type.spec.code || node.type.spec.atom) return false;
    if (!node.isText) return true;
    const start = Math.max(from, position);
    const end = Math.min(to, position + node.nodeSize);
    if (start < end) {
      decorations.push(
        Decoration.inline(start, end, { class: textSelectionClass }),
      );
    }
    return false;
  });

  return DecorationSet.create(state.doc, decorations);
}

export const textSelection = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: textSelectionKey,
      state: {
        init: (_config, state) => textSelectionDecorations(state),
        apply: (transaction, value, _oldState, state) =>
          transaction.docChanged || transaction.selectionSet
            ? textSelectionDecorations(state)
            : value.map(transaction.mapping, transaction.doc),
      },
      props: {
        decorations: (state) =>
          textSelectionKey.getState(state) ?? DecorationSet.empty,
      },
    }),
);
