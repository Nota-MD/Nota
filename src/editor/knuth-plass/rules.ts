const NBSP = new Set(["\u00a0", "\u202f", "\u2060"]);

const NO_LINE_START = new Set([
  "\u3001",
  "\u3002",
  "\u3009",
  "\u300b",
  "\u300d",
  "\u300f",
  "\u3011",
  "\u3015",
  "\u3019",
  "\u301b",
  "\u2019",
  "\u201d",
  "\u2026",
  "\u2014",
  "\uff01",
  "\uff09",
  "\uff0c",
  "\uff0e",
  "\uff1a",
  "\uff1b",
  "\uff1f",
  "\uff3d",
  "\uff5d",
  ",",
  ".",
  ";",
  ":",
  "!",
  "?",
  ")",
  "]",
  "}",
  "%",
]);

const NO_LINE_END = new Set([
  "\u3008",
  "\u300a",
  "\u300c",
  "\u300e",
  "\u3010",
  "\u3014",
  "\u3016",
  "\u3018",
  "\u301a",
  "\u2018",
  "\u201c",
  "\uff08",
  "\uff3b",
  "\uff5b",
  "(",
  "[",
  "{",
]);

export function isCjkGrapheme(text: string): boolean {
  const codePoint = text.codePointAt(0);
  if (codePoint === undefined) return false;
  return (
    (codePoint >= 0x2e80 && codePoint <= 0x303f) ||
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x31f0 && codePoint <= 0x31ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff00 && codePoint <= 0xffef) ||
    (codePoint >= 0x20000 && codePoint <= 0x2fa1f)
  );
}

export function isBreakableSpace(text: string): boolean {
  if (!text) return false;
  for (const character of text) {
    if (NBSP.has(character) || !/\s/u.test(character)) return false;
  }
  return true;
}

function containsNoBreak(text: string): boolean {
  for (const character of text) {
    if (NBSP.has(character)) return true;
  }
  return false;
}

export function canBreakBetween(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (containsNoBreak(left) || containsNoBreak(right)) return false;
  if (NO_LINE_END.has(left) || NO_LINE_START.has(right)) return false;
  if (left === right && (left === "\u2014" || left === "\u2026")) return false;
  return true;
}
