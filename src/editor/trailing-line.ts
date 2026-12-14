import {
  Transaction as CodeMirrorTransaction,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";

const trailingLineKey = new PluginKey<boolean>("nota-trailing-line");

interface BlockLike {
  type: { name: string };
  content: { size: number };
}

/** WYSIWYG keeps one editable empty paragraph after the last non-empty block. */
export function needsProseTrailingLine(lastNode: BlockLike | null): boolean {
  return (
    lastNode === null ||
    lastNode.type.name !== "paragraph" ||
    lastNode.content.size > 0
  );
}

/** Append the virtual ProseMirror line without putting it in undo history. */
export function ensureProseTrailingLine(state: EditorState): Transaction | null {
  if (!needsProseTrailingLine(state.doc.lastChild)) return null;
  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return null;
  return state.tr
    .insert(state.doc.content.size, paragraph.create())
    .setMeta("addToHistory", false)
    .setMeta("nota-trailing-line", true);
}

/**
 * The editor model always ends in an empty paragraph. The Markdown serializer
 * already omits empty root paragraphs, so that line never reaches disk.
 */
export const trailingLinePlugin = $prose(
  () =>
    new Plugin<boolean>({
      key: trailingLineKey,
      state: {
        init: (_config, state) => needsProseTrailingLine(state.doc.lastChild),
        apply: (transaction, value, _oldState, state) =>
          transaction.docChanged
            ? needsProseTrailingLine(state.doc.lastChild)
            : value,
      },
      appendTransaction: (transactions, _oldState, state) => {
        if (
          !transactions.some((transaction) => transaction.docChanged) ||
          !trailingLineKey.getState(state)
        ) {
          return null;
        }
        return ensureProseTrailingLine(state);
      },
    }),
);

/** Source mode uses a final newline as its clickable empty line. */
export function sourceWithTrailingLine(text: string): string {
  const body = sourceWithoutTrailingLine(text);
  return body.length === 0 ? "" : `${body}\n`;
}

/** Remove the virtual newline from the text that is persisted or reported. */
export function sourceWithoutTrailingLine(text: string): string {
  return text.replace(/(?:\r?\n)+$/, "");
}

function sourceNeedsTrailingLine(text: string): boolean {
  return text.length > 0 && !/(?:\r?\n)$/.test(text);
}

export function sourceTrailingEdit(
  text: string,
): { from: number; to: number; insert: string } | null {
  if (text.length === 0) return null;
  if (sourceWithoutTrailingLine(text).length === 0) {
    return { from: 0, to: text.length, insert: "" };
  }
  if (sourceNeedsTrailingLine(text)) {
    return { from: text.length, to: text.length, insert: "\n" };
  }
  return null;
}

/** Keep the source editor's final line present after an edit consumes it. */
export function sourceTrailingLine(): Extension {
  return EditorView.updateListener.of((update) => {
    if (!update.docChanged) return;
    const view = update.view;
    if (sourceTrailingEdit(view.state.doc.toString()) === null) return;

    queueMicrotask(() => {
      if (!view.dom.isConnected) return;
      const change = sourceTrailingEdit(view.state.doc.toString());
      if (!change) return;
      view.dispatch({
        changes: change,
        annotations: CodeMirrorTransaction.addToHistory.of(false),
      });
    });
  });
}
