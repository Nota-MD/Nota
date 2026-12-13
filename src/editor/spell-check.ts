























import { Plugin, PluginKey } from "@milkdown/prose/state";
import { Decoration, DecorationSet } from "@milkdown/prose/view";
import type { EditorState } from "@milkdown/prose/state";
import type { EditorView } from "@milkdown/prose/view";

import { coreSpellCheck } from "./core-host";


const SETTLE_MS = 600;


const maxPerCall = 2000;


let language = "";


let isOpen = true;


const activeViews = new Set<EditorView>();


export function setSpellCheckLanguage(next: string): void {
  language = next;
}








export function setSpellCheckEnabled(on: boolean): void {
  if (isOpen === on) return;
  isOpen = on;
  for (const view of activeViews) rechecks.get(view)?.();
}


const spellingErrorClass = "nota-spell-error";








export function findView(node: Node): EditorView | null {
  for (const view of activeViews) {
    if (view.dom.contains(node)) return view;
  }
  return null;
}







const rechecks = new WeakMap<EditorView, () => void>();


export function recheckSpelling(view: EditorView): void {
  rechecks.get(view)?.();
}


export function replaceSpellSuggestion(view: EditorView, from: number, to2: number, createProposal: string): void {
  view.dispatch(view.state.tr.insertText(createProposal, from, to2).scrollIntoView());
}


export function currentLanguageLabel(): string {
  if (language) return language;



  const guess = (typeof navigator !== "undefined" && navigator.language) || "";






  const likeLanguage = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]+)*$/;
  const clean = guess.replace(/-/g, "_");
  return likeLanguage.test(clean) ? clean : "en_US";
}


function shouldJumpPass(nodeName: string): boolean {
  return (
    nodeName === "code_block" ||
    nodeName === "code_inline" ||
    nodeName === "math_inline" ||
    nodeName === "math_block" ||
    nodeName === "link" ||
    nodeName === "html_block"
  );
}

















function findSpellRanges(text: string): Array<{ word: string; start: number; end: number }> {
  const ranges: Array<{ word: string; start: number; end: number }> = [];



  const wholeParagraph = /[A-Za-z][A-Za-z'’]*(?:-[A-Za-z][A-Za-z'’]*)*/g;
  const oneParagraph = /[A-Za-z][A-Za-z'’]*/g;
  for (const m of text.matchAll(wholeParagraph)) {
    const wholeParagraphText = m[0];
    const base = m.index ?? 0;

    if (!wholeParagraphText.includes("-")) {
      const word = wholeParagraphText.replace(/['’]+$/, "");
      if (word.length >= 2) ranges.push({ word, start: base, end: base + word.length });
      continue;
    }

    for (const p of wholeParagraphText.matchAll(oneParagraph)) {
      const word = p[0].replace(/['’]+$/, "");
      if (word.length < 3) continue;
      const start = base + (p.index ?? 0);
      ranges.push({ word, start, end: start + word.length });
    }
  }
  return ranges;
}


function collectSpellRanges(state: EditorState) {
  const ranges: Array<{ word: string; from: number; to: number }> = [];
  state.doc.descendants((node, pos, parent) => {
    if (!node.isText || !node.text) return true;
    if (parent && shouldJumpPass(parent.type.name)) return false;
    for (const { word, start, end } of findSpellRanges(node.text)) {
      ranges.push({ word, from: pos + start, to: pos + end });
    }
    return true;
  });
  return ranges;
}

function groupRangesByWord(list: Array<{ word: string; from: number; to: number }>) {
  const searchReference = new Map<string, Array<{ from: number; to: number }>>();
  for (const { word, from, to } of list) {
    const plural = searchReference.get(word);
    if (plural) plural.push({ from, to });
    else searchReference.set(word, [{ from, to }]);
  }
  return searchReference;
}








const key = new PluginKey<DecorationSet>("nota-spell");

export function createSpellCheckPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, oldValue) {


        const newValue = tr.getMeta(key) as DecorationSet | undefined;
        if (newValue) return newValue;

        return oldValue.map(tr.mapping, tr.doc);
      },
    },
    props: {
      decorations(state) {
        return key.getState(state) ?? DecorationSet.empty;
      },
    },
    view(view) {
      let timer: number | null = null;
      let requestGeneration = 0;


      const clearDecorations = () => {
        view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty).setMeta("addToHistory", false));
      };

      const checkDocument = async () => {

        if (!isOpen) {
          clearDecorations();
          return;
        }
        const requestId = ++requestGeneration;
        const ranges = collectSpellRanges(view.state);
        if (ranges.length === 0) {
          clearDecorations();
          return;
        }
        const searchReference = groupRangesByWord(ranges);
        const words = [...searchReference.keys()].slice(0, maxPerCall);
        let misspelledIndices: number[];
        try {
          misspelledIndices = await coreSpellCheck(
            currentLanguageLabel(),
            words,
          );
        } catch {

          return;
        }


        if (requestId !== requestGeneration) return;
        const misspelledWords = new Set(misspelledIndices.map((i) => words[i]));
        const decoration: Decoration[] = [];
        for (const [word, paragraphs] of searchReference) {
          if (!misspelledWords.has(word)) continue;
          for (const { from, to } of paragraphs) {
            decoration.push(Decoration.inline(from, to, { class: spellingErrorClass }));
          }
        }
        const nextDecorations = DecorationSet.create(view.state.doc, decoration);




        view.dispatch(
          view.state.tr
            .setMeta(key, nextDecorations)
            .setMeta("addToHistory", false),
        );
      };

      const scheduleCheck = () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => void checkDocument(), SETTLE_MS);
      };



      rechecks.set(view, () => {
        if (timer !== null) window.clearTimeout(timer);
        void checkDocument();
      });
      activeViews.add(view);


      scheduleCheck();
      return {
        update(view, oldValueState) {
          if (!view.state.doc.eq(oldValueState.doc)) scheduleCheck();
        },
        destroy() {
          if (timer !== null) window.clearTimeout(timer);
          rechecks.delete(view);
          activeViews.delete(view);
        },
      };
    },
  });
}
