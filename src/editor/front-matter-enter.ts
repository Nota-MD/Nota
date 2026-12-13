import { Fragment } from "@milkdown/kit/prose/model";
import { Selection, type Command } from "@milkdown/kit/prose/state";
import { $shortcut } from "@milkdown/kit/utils";

import { frontMatterEnterAction } from "./front-matter";

export function createFrontMatterEnterShortcut(
  hasFrontMatter: () => boolean,
  onFrontMatterStart: () => void,
): Command {
  return (state, dispatch) => {
    const { selection } = state;
    if (!selection.empty || selection.$from.depth !== 1) return false;
    if (selection.$from.parent.type.name !== "paragraph") return false;
    if (selection.$from.parentOffset !== selection.$from.parent.content.size) return false;

    const action = frontMatterEnterAction(
      selection.$from.parent.textContent,
      selection.$from.index(0) === 0,
      hasFrontMatter(),
    );
    if (!action) return false;
    if (!dispatch) return true;

    const paragraphType = state.schema.nodes.paragraph;
    const ruleType = state.schema.nodes.hr;
    if (!paragraphType || !ruleType) return false;
    const start = selection.$from.before(1);
    const end = selection.$from.after(1);
    const paragraph = paragraphType.create();
    const tr = state.tr;

    if (action === "front-matter") {
      tr.replaceWith(start, end, paragraph);
      tr.setSelection(Selection.near(tr.doc.resolve(start), 1));
      dispatch(tr.scrollIntoView());
      onFrontMatterStart();
      return true;
    }

    const rule = ruleType.create();
    tr.replaceWith(start, end, Fragment.fromArray([rule, paragraph]));
    tr.setSelection(Selection.near(tr.doc.resolve(start + rule.nodeSize), 1));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

export const createFrontMatterEnterRule = (
  hasFrontMatter: () => boolean,
  onFrontMatterStart: () => void,
) =>
  $shortcut(() => ({
    Enter: {
      key: "Enter",
      onRun: () => createFrontMatterEnterShortcut(hasFrontMatter, onFrontMatterStart),
      priority: 120,
    },
  }));
