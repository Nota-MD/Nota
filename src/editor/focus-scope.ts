export type FocusScope = "paragraph" | "sentence";

export interface SentenceRange {
  from: number;
  to: number;
}

const immediateTerminators = new Set(["。", "！", "？", "!", "?", "…", "；", ";", "．"]);
const closingMarks = new Set(["”", "’", '"', "'", "）", ")", "】", "]", "》", "」", "』"]);

function isWhitespace(char: string | undefined): boolean {
  return char !== undefined && /\s/u.test(char);
}

function isCjk(char: string | undefined): boolean {
  return char !== undefined && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char);
}

function endsAtDot(text: string, index: number): boolean {
  const next = text[index + 1];
  if (next === undefined) return true;
  if (isWhitespace(next) || isCjk(next) || closingMarks.has(next)) return true;
  return !/[\p{L}\p{N}_]/u.test(next);
}

function boundaryEndAt(text: string, index: number): number | null {
  const char = text[index];
  if (char === undefined) return null;
  if (char === ".") {
    if (!endsAtDot(text, index)) return null;
  } else if (!immediateTerminators.has(char)) {
    return null;
  }

  let end = index + 1;
  while (
    end < text.length &&
    (immediateTerminators.has(text[end]!) || text[end] === "." || closingMarks.has(text[end]!))
  ) {
    end += 1;
  }
  while (end < text.length && isWhitespace(text[end])) end += 1;
  return end;
}

/**
 * Return the sentence containing a text offset. Sentence mode splits on
 * terminal punctuation while treating newlines as ordinary whitespace.
 */
export function sentenceRangeAt(text: string, offset: number): SentenceRange {
  const cursor = Math.max(0, Math.min(text.length, Math.trunc(offset)));
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const end = boundaryEndAt(text, index);
    if (end === null) continue;
    if (cursor <= end) return { from: start, to: end };
    start = end;
  }
  return { from: start, to: text.length };
}
