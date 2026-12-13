export interface HtmlTagCompletion {
  from: number;
  to: number;
  insert: string;
  selection: number;
}

const voidTags = new Set([
  "area",
  "base",
  "br",
  "col",
  "command",
  "embed",
  "hr",
  "img",
  "input",
  "keygen",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const indentTags = new Set([
  "applet",
  "blockquote",
  "body",
  "button",
  "div",
  "dl",
  "fieldset",
  "form",
  "frameset",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "html",
  "iframe",
  "layer",
  "legend",
  "object",
  "ol",
  "p",
  "select",
  "table",
  "ul",
]);

const htmlLanguages = new Set(["html", "htmlmixed", "svg", "vue", "xml"]);

export function isHtmlTagLanguage(language: string): boolean {
  return htmlLanguages.has(language.trim().toLowerCase());
}

export function insideMarkdownFence(source: string, position: number): boolean {
  const before = source.slice(0, position);
  let fence = "";
  for (const line of before.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (!marker) continue;
    if (!fence) fence = marker[0]!;
    else if (marker[0] === fence) fence = "";
  }
  return fence !== "";
}

function lineIndent(source: string, position: number): string {
  const lineStart = source.lastIndexOf("\n", position - 1) + 1;
  return /^[ \t]*/.exec(source.slice(lineStart, position))?.[0] ?? "";
}

function segmentOutsideQuotes(source: string): string {
  let output = "";
  let quote = "";
  for (const character of source) {
    if (quote) {
      if (character === quote) quote = "";
      output += " ";
    } else if (character === '"' || character === "'") {
      quote = character;
      output += " ";
    } else {
      output += character;
    }
  }
  return quote ? "" : output;
}

function openingTagAt(
  source: string,
  position: number,
): { start: number; tag: string } | null {
  const start = source.lastIndexOf("<", position - 1);
  if (start < 0) return null;
  const beforeCaret = source.slice(start, position);
  if (beforeCaret.includes(">") || /^<\s*[!/?]/.test(beforeCaret)) return null;
  const tag = /^<([a-z][a-z0-9:-]*)\b/i.exec(beforeCaret)?.[1];
  if (!tag) return null;
  if (segmentOutsideQuotes(beforeCaret) === "") return null;
  if (/\/\s*$/.test(beforeCaret)) return null;
  return { start, tag: tag.toLowerCase() };
}

function alreadyClosed(source: string, tag: string, position: number): boolean {
  return new RegExp(`</${tag}\\s*>`, "i").test(source.slice(position));
}

/**
 * Complete HTML tags at an insertion boundary.
 *
 * This follows the CodeMirror closeTag behavior used by Typora: void elements
 * remain unclosed, block containers gain an indented empty body, and existing
 * closing tags suppress duplicate insertion.
 */
export function completeHtmlTagInput(
  source: string,
  from: number,
  to: number,
  typed: string,
  options: { indentBlockBodies?: boolean } = {},
): HtmlTagCompletion | null {
  if (from !== to || from < 0 || from > source.length) return null;
  const opening = openingTagAt(source, from);
  if (!opening) return null;

  if (typed === "/") {
    const beforeCaret = source.slice(opening.start, from);
    if (/\s/.test(beforeCaret.slice(opening.tag.length + 1))) return null;
    const insert = "/>";
    return {
      from,
      to,
      insert,
      selection: from + insert.length,
    };
  }

  if (typed !== ">" || voidTags.has(opening.tag)) return null;
  if (alreadyClosed(source, opening.tag, from)) return null;

  const indent = lineIndent(source, opening.start);
  if (options.indentBlockBodies !== false && indentTags.has(opening.tag)) {
    const innerIndent = `${indent}    `;
    const insert = `>\n${innerIndent}\n${indent}</${opening.tag}>`;
    return {
      from,
      to,
      insert,
      selection: from + 1 + 1 + innerIndent.length,
    };
  }

  const insert = `></${opening.tag}>`;
  return {
    from,
    to,
    insert,
    selection: from + 1,
  };
}
