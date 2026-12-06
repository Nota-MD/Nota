import type { Toast } from "@/ui/Toasts";
import { api } from "@/bridge/ipc";
import {
  findView,
  heavyNewValueCheckCombineWrite,
  replaceSpellSuggestion,
} from "@/editor/spell-check";
import {
  ADD_TO_DICTIONARY_COMMAND,
  IGNORE_WORD_COMMAND,
  spellReplaceCommandPrefix,
} from "@/ui/context-menu";

export interface CombineWriteScene {
  element: HTMLElement;
  word: string;
  createProposalPlural: string[];
}

export function dropToCombineWrite(
  id: string,
  scene: CombineWriteScene | null,
  toast: (message: string, level?: Toast["level"]) => void,
): void {
  if (!scene || !scene.element.isConnected) return;
  const view = findView(scene.element);
  if (!view) return;

  if (id === ADD_TO_DICTIONARY_COMMAND || id === IGNORE_WORD_COMMAND) {
    const action =
      id === ADD_TO_DICTIONARY_COMMAND
        ? api.spell.wordAdd(scene.word)
        : api.spell.wordIgnore(scene.word);
    void action
      .then(() => heavyNewValueCheckCombineWrite(view))
      .catch((error) => toast(String(error), "error"));
    return;
  }

  if (!id.startsWith(spellReplaceCommandPrefix)) return;
  const index = Number(id.slice(spellReplaceCommandPrefix.length));
  const replacement = scene.createProposalPlural[index];
  if (!replacement) return;
  const from = view.posAtDOM(scene.element, 0);
  replaceSpellSuggestion(view, from, from + scene.word.length, replacement);
}
