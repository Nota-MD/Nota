

































import { editorViewCtx } from "@milkdown/kit/core";
import type { Editor } from "@milkdown/kit/core";
import type { Node as PMNode } from "@milkdown/kit/prose/model";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";








export const footnoteReferenceNodeName = "footnote_reference";
export const footnoteDefinitionNodeName = "footnote_definition";











export function sourceFootnoteLabels(sourceText: string): string[] {
  const labels: string[] = [];
  for (const match of sourceText.matchAll(/\[\^([^\]\s]+)\]/g)) {
    if (match[1]) labels.push(match[1]);
  }
  return labels;
}


export function documentFootnoteLabels(doc: PMNode): string[] {
  const labels: string[] = [];
  doc.descendants((node) => {
    if (
      node.type.name !== footnoteReferenceNodeName &&
      node.type.name !== footnoteDefinitionNodeName
    ) {
      return true;
    }
    const label = node.attrs.label;
    if (typeof label === "string" && label !== "") labels.push(label);
    return true;
  });
  return labels;
}














export function nextFootnoteLabel(existingLabels: Iterable<string>): string {
  const collection = new Set(existingLabels);
  for (let n = 1; ; n++) {
    const candidate = String(n);
    if (!collection.has(candidate)) return candidate;
  }
}
























export function createFootnoteTransaction(state: EditorState): Transaction | null {
  const referenceNodeType = state.schema.nodes[footnoteReferenceNodeName];
  const definitionNodeType = state.schema.nodes[footnoteDefinitionNodeName];
  const paragraphType = state.schema.nodes.paragraph;
  if (!referenceNodeType || !definitionNodeType || !paragraphType) return null;
  if (state.selection.$from.parent.type.name === "code_block") return null;

  const label = nextFootnoteLabel(documentFootnoteLabels(state.doc));
  const reference = referenceNodeType.create({ label });
  const definition = definitionNodeType.create({ label }, paragraphType.create());

  const tr = state.tr.replaceSelectionWith(reference);



  const fixedMeaningPosition = tr.doc.content.size;
  tr.insert(fixedMeaningPosition, definition);



  tr.setSelection(TextSelection.near(tr.doc.resolve(fixedMeaningPosition + 2)));
  tr.scrollIntoView();
  return tr;
}








export function insertFootnote(editor: Editor): void {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const tr = createFootnoteTransaction(view.state);
    if (!tr) return;
    view.dispatch(tr);
    view.focus();
  });
}


export function findFootnotePosition(
  doc: PMNode,
  kind: typeof footnoteReferenceNodeName | typeof footnoteDefinitionNodeName,
  label: string,
): number | null {
  let found: number | null = null;
  doc.descendants((node, position) => {
    if (
      node.type.name === kind &&
      String(node.attrs.label ?? "") === label
    ) {
      found = position;
      return false;
    }
    return true;
  });
  return found;
}

const footnoteNavigationKey = new PluginKey("nota-footnote-navigation");







export const footnoteNavigation = $prose(
  () =>
    new Plugin({
      key: footnoteNavigationKey,
      props: {
        handleClick(view, _position, event) {
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const reference = target.closest(
            `sup[data-type="${footnoteReferenceNodeName}"]`,
          );
          if (reference instanceof HTMLElement) {
            const label = reference.dataset.label ?? "";
            const destination = findFootnotePosition(
              view.state.doc,
              footnoteDefinitionNodeName,
              label,
            );
            if (destination === null) return false;
            view.dispatch(
              view.state.tr
                .setSelection(
                  TextSelection.near(
                    view.state.doc.resolve(destination + 2),
                  ),
                )
                .scrollIntoView(),
            );
            view.focus();
            return true;
          }

          const definition = target.closest(
            `dl[data-type="${footnoteDefinitionNodeName}"]`,
          );
          if (!(definition instanceof HTMLElement) || !target.closest("dt")) {
            return false;
          }
          const label = definition.dataset.label ?? "";
          const destination = findFootnotePosition(
            view.state.doc,
            footnoteReferenceNodeName,
            label,
          );
          if (destination === null) return false;
          view.dispatch(
            view.state.tr
              .setSelection(NodeSelection.create(view.state.doc, destination))
              .scrollIntoView(),
          );
          view.focus();
          return true;
        },
      },
    }),
);
