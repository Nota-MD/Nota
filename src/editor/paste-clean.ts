





















































import { LanguageFromExtension } from "./lang-guess";


export interface SanitizePastedHtmlResult {

  html: string;

  languageClue: string | null;
}











const literalBlockTags = new Set([
  "script",
  "style",
  "head",
  "title",
  "meta",
  "link",
  "base",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "canvas",
  "select",
  "option",
  "optgroup",
  "textarea",
  "button",
  "input",
]);








const ignoredTags = new Set([
  "html",
  "body",
  "span",
  "font",
  "small",
  "big",
  "abbr",
  "cite",
  "q",
  "time",
  "label",
  "section",
  "article",
  "header",
  "footer",
  "aside",
  "nav",
  "main",
  "form",
  "fieldset",
  "legend",
  "address",
  "hgroup",
  "center",
  "wbr",
]);













const allowedTagAttributes: Readonly<Record<string, readonly string[]>> = {
  a: ["href", "title"],
  img: ["src", "alt", "title"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan"],
  ol: ["start"],
  pre: ["data-language"],
};


const emptyElements = new Set([
  "br",
  "img",
  "hr",
  "wbr",
  "input",
  "meta",
  "link",
  "area",
  "col",
  "source",
  "track",
  "base",
]);







const inlineTagNames = new Set([
  "p",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "blockquote",
  "pre",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "hr",
  "br",
  "details",
  "summary",
  "figure",
  "figcaption",
  "caption",
  "dl",
  "dt",
  "dd",
]);






const blockContainerTags = new Set([
  "p",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "td",
  "th",
  "dt",
  "dd",
]);








const replaceName: Readonly<Record<string, string>> = {
  ins: "u",
  strike: "s",
  b: "strong",
  i: "em",
};








const htmlStyleToMark: readonly (readonly [RegExp, string])[] = [
  [/font-weight\s*:\s*(?:bold|bolder|[6-9]\d0)\b/i, "strong"],
  [/font-style\s*:\s*italic\b/i, "em"],
  [/text-decoration(?:-line)?\s*:[^;]*\bunderline\b/i, "u"],
  [/text-decoration(?:-line)?\s*:[^;]*\bline-through\b/i, "s"],
  [/vertical-align\s*:\s*super\b/i, "sup"],
  [/vertical-align\s*:\s*sub\b/i, "sub"],
  [/background(?:-color)?\s*:\s*(?!transparent|none|inherit|initial|unset)[^;]+/i, "mark"],
];




interface ParsedTag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attributeString: string;
}


interface StackItem {
  name: string;









  shouldEmitTag: boolean;
  replacementTags: string[];
}





export function sanitizePastedHtml(html: string): SanitizePastedHtmlResult {
  const languageClue = findLanguageClue(html);
  let output = "";
  let i = 0;
  const stack: StackItem[] = [];

  let skippedTagDepth = 0;
  let skippedTagName = "";
  const n = html.length;

  while (i < n) {
    const left = html.indexOf("<", i);
    if (left < 0) {
      if (skippedTagDepth === 0) output += decodeText(html.slice(i));
      break;
    }


    if (!/[a-zA-Z!/?]/.test(html[left + 1] ?? "")) {
      if (skippedTagDepth === 0) output += decodeText(html.slice(i, left + 1));
      i = left + 1;
      continue;
    }
    if (skippedTagDepth === 0) output += decodeText(html.slice(i, left));

    if (html.startsWith("<!--", left)) {
      const complete = html.indexOf("-->", left + 4);
      i = complete < 0 ? n : complete + 3;
      continue;
    }
    if (html[left + 1] === "!" || html[left + 1] === "?") {
      const complete = html.indexOf(">", left);
      i = complete < 0 ? n : complete + 1;
      continue;
    }

    const tail = findTagEnd(html, left);
    if (tail < 0) {

      if (skippedTagDepth === 0) output += decodeText(html.slice(left));
      break;
    }
    const tag = parseTag(html.slice(left, tail + 1));
    i = tail + 1;
    if (!tag) continue;


    if (skippedTagDepth > 0) {
      if (tag.name === skippedTagName) {
        if (tag.closing) skippedTagDepth--;
        else if (!tag.selfClosing) skippedTagDepth++;
      }
      continue;
    }
    if (literalBlockTags.has(tag.name)) {
      if (!tag.closing && !tag.selfClosing) {
        skippedTagDepth = 1;
        skippedTagName = tag.name;
      }
      continue;
    }


    const hasNamespace = tag.name.includes(":");

    if (tag.closing) {
      const closed = closeTagStack(stack, tag.name, output);
      output = closed.output;
      if (closed.found && closed.shouldEmitTag) output += `</${tag.name}>`;
      continue;
    }


    const isEmpty = emptyElements.has(tag.name) || tag.selfClosing;


    const shouldEmitTag = !hasNamespace && !ignoredTags.has(tag.name);
    const replacementTags = tagReplacements(tag, hasNamespace);
    if (shouldEmitTag) output += renderTag(tag, languageClue);
    for (const replacement of replacementTags) output += `<${replacement}>`;
    if (!isEmpty) {
      stack.push({ name: tag.name, shouldEmitTag, replacementTags });
    }
  }



  while (stack.length > 0) {
    const item = stack.pop()!;
    for (let i = item.replacementTags.length - 1; i >= 0; i--) {
      output += `</${item.replacementTags[i]}>`;
    }
    if (item.shouldEmitTag) output += `</${item.name}>`;
  }
  return { html: output, languageClue };
}










function decodeText(text: string): string {
  return text.replace(/</g, "&lt;");
}


function findTagEnd(source: string, start: number): number {
  let quote = "";
  for (let i = start + 1; i < source.length; i++) {
    const character = source[i]!;
    if (quote !== "") {
      if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === ">") return i;
  }
  return -1;
}


function parseTag(source: string): ParsedTag | null {
  const m = /^<\s*(\/?)\s*([a-zA-Z][\w:.-]*)([\s\S]*?)(\/?)\s*>$/.exec(source);
  if (!m) return null;
  const normalizedName = m[2]!.toLowerCase();
  return {
    name: replaceName[normalizedName] ?? normalizedName,
    closing: m[1] === "/",
    selfClosing: m[4] === "/",
    attributeString: m[3] ?? "",
  };
}


function parseAttributes(source: string): [string, string | null][] {
  const attributes: [string, string | null][] = [];
  const pattern =
    /\s([a-zA-Z_:][\w:.-]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    const name = match[1]!.toLowerCase();
    let value = match[2] ?? null;
    if (
      value !== null &&
      (value.startsWith('"') || value.startsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    attributes.push([name, value]);
  }
  return attributes;
}


function tagReplacements(tag: ParsedTag, hasNamespace: boolean): string[] {





  if (
    !hasNamespace &&
    inlineTagNames.has(tag.name) &&
    !blockContainerTags.has(tag.name)
  ) return [];
  const computedStyle = parseAttributes(tag.attributeString).find(
    ([name]) => name === "style",
  )?.[1];
  if (!computedStyle) return [];
  const replacements: string[] = [];
  for (const [pattern, tagName] of htmlStyleToMark) {
    if (pattern.test(computedStyle)) replacements.push(tagName);
  }
  return replacements;
}







function renderTag(tag: ParsedTag, languageClue: string | null): string {
  const allowedAttributes = allowedTagAttributes[tag.name];
  if (!allowedAttributes) return `<${tag.name}>`;
  const keep: string[] = [];
  for (const [name, value] of parseAttributes(tag.attributeString)) {
    if (allowedAttributes.includes(name) && value !== null) {
      keep.push(`${name}="${escapeAttribute(value)}"`);
    }
  }
  if (tag.name === "pre" && !keep.some((value) => value.startsWith("data-language"))) {



    const clue = findLanguageClue(tag.attributeString) ?? languageClue;
    if (clue) keep.push(`data-language="${escapeAttribute(clue)}"`);
  }
  return keep.length > 0 ? `<${tag.name} ${keep.join(" ")}>` : `<${tag.name}>`;
}


function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}












function closeTagStack(
  stack: StackItem[],
  name: string,
  output: string,
): { output: string; found: boolean; shouldEmitTag: boolean } {
  let matchingIndex = -1;
  for (let index = stack.length - 1; index >= 0; index--) {
    if (stack[index]!.name === name) {
      matchingIndex = index;
      break;
    }
  }
  if (matchingIndex < 0) {
    return { output, found: false, shouldEmitTag: false };
  }
  const shouldEmitTag = stack[matchingIndex]!.shouldEmitTag;
  for (let index = stack.length - 1; index >= matchingIndex; index--) {
    const replacementTags = stack[index]!.replacementTags;
    for (let replacement = replacementTags.length - 1; replacement >= 0; replacement--) {
      output += `</${replacementTags[replacement]}>`;
    }
  }
  stack.length = matchingIndex;
  return { output, found: true, shouldEmitTag };
}






















export const languageNameTable: Readonly<Record<string, string>> = {
  python: "python", python3: "python",
  javascript: "javascript", typescript: "typescript",
  jsx: "jsx", tsx: "tsx",
  rust: "rust", golang: "go", go: "go",
  ruby: "ruby", php: "php", perl: "perl", lua: "lua",
  java: "java", kotlin: "kotlin", scala: "scala", groovy: "groovy",
  c: "c", cpp: "cpp", "c++": "cpp", csharp: "csharp", "c#": "csharp",
  objectivec: "objectivec", "objective-c": "objectivec", objc: "objectivec",
  swift: "swift", pascal: "pascal", fortran: "fortran", cobol: "cobol",
  basic: "basic", vbnet: "vbnet", "vb.net": "vbnet", "visual-basic": "vbnet",
  haskell: "haskell", elixir: "elixir", erlang: "erlang", clojure: "clojure",
  ocaml: "ocaml", fsharp: "fsharp", "f#": "fsharp", dart: "dart", julia: "julia",
  nim: "nim", zig: "zig", crystal: "crystal", solidity: "solidity",
  gdscript: "gdscript", cypher: "cypher", odin: "odin",
  assembly: "nasm", nasm: "nasm",

  verilog: "verilog", vhdl: "vhdl", glsl: "glsl", hlsl: "hlsl", wgsl: "wgsl",

  html: "html", xml: "xml", svg: "svg", mathml: "mathml",
  vue: "markup", svelte: "markup",
  cshtml: "cshtml", jinja: "jinja2", jinja2: "jinja2", handlebars: "handlebars",

  json: "json", json5: "json5", yaml: "yaml", toml: "toml", ini: "ini",
  hcl: "hcl", terraform: "hcl", nix: "nix", dockerfile: "dockerfile",
  docker: "dockerfile", makefile: "makefile", make: "makefile", cmake: "cmake",
  nginx: "nginx", systemd: "systemd", properties: "properties",
  gitignore: "gitignore", editorconfig: "editorconfig",
  protobuf: "protobuf", proto: "protobuf", graphql: "graphql", gql: "graphql",

  sql: "sql", psql: "sql", pgsql: "sql", postgres: "sql", postgresql: "sql",
  mysql: "sql", sqlite: "sql", tsql: "sql", plsql: "plsql", promql: "promql",

  markdown: "markdown", mkd: "markdown", latex: "latex", asciidoc: "asciidoc",
  adoc: "asciidoc", rest: "rest", rst: "rest", wiki: "wiki", csv: "csv",
  log: "log", diff: "diff", patch: "diff", regex: "regex", regexp: "regex",
  mermaid: "mermaid", plantuml: "plantuml", puml: "plantuml",

  shell: "bash", sh: "bash", bash: "bash", zsh: "bash",
  powershell: "powershell", pwsh: "powershell", batch: "batch", bat: "batch",
  vim: "vim", viml: "vim", tcl: "tcl", awk: "awk",
};




















export function findLanguageClue(s: string): string | null {
  const find =
    /(?:highlight-source-|language-|lang-|brush:\s*|data-language\s*=\s*["']|data-lang\s*=\s*["'])([A-Za-z][\w+#.-]*)/i.exec(
      s,
    );
  if (!find) return null;
  const recordNumber = find[1]!;
  return LanguageFromExtension(recordNumber) ?? languageNameTable[recordNumber.toLowerCase()] ?? null;
}
