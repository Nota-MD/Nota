import { TextSelection } from "@milkdown/kit/prose/state";
import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";

import { completeHtmlTagInput } from "./html-tag-complete";

export function htmlTagCompletionInput(enabled: boolean) {
  return $prose(
    () =>
      new Plugin({
        props: {
          handleTextInput(view, from, to, text) {
            if (!enabled || from !== to || (text !== ">" && text !== "/")) {
              return false;
            }
            const resolved = view.state.doc.resolve(from);
            if (
              resolved.parent.type.name !== "paragraph" ||
              resolved.parent.type.spec.code ||
              resolved.marks().some((mark) => mark.type.spec.code)
            ) {
              return false;
            }
            const paragraph = resolved.parent;
            const localFrom = resolved.parentOffset;
            const completion = completeHtmlTagInput(
              paragraph.textBetween(0, paragraph.content.size, "\n", "\uFFFC"),
              localFrom,
              localFrom,
              text,
              { indentBlockBodies: false },
            );
            if (!completion) return false;
            const base = resolved.start();
            const tr = view.state.tr.replaceWith(
              base + completion.from,
              base + completion.to,
              view.state.schema.text(completion.insert),
            );
            tr.setSelection(
              TextSelection.create(tr.doc, base + completion.selection),
            );
            view.dispatch(tr.scrollIntoView());
            return true;
          },
        },
      }),
  );
}
