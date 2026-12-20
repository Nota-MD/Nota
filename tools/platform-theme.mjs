import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const SUPPORTED_BUILTIN_UI_STYLES = Object.freeze([
  "adwaita",
  "macos",
  "windows",
]);

const PLATFORM_UI_STYLES = Object.freeze({
  linux: "adwaita",
  macos: "macos",
  windows: "windows",
});

const FILTERED_CSS_SUFFIXES = Object.freeze([
  "/styles/theme/shape.css",
  "/styles/theme/color.css",
  "/styles/theme/extras.css",
  "/styles/tabs-status.css",
]);

const ADWAITA_FONTS_SUFFIX = "/styles/theme/adwaita-fonts.css";
const THEME_ENTRY_SUFFIX = "/styles/theme.css";
const THEME_ENTRY_FILES = ["base.css", "shape.css", "color.css", "extras.css"];
const STYLE_NAMED_KEYFRAME = /@(?:-webkit-)?keyframes\s+[^\{]*?(?:^|[-_])(adwaita|ghub|macos|plasma|typora|windows10|windows|yaru)\s*$/i;

export function distributionPlatformFamily(buildPlatform) {
  const value = String(buildPlatform || "").toLowerCase();
  if (value.includes("windows") || value.startsWith("win")) return "windows";
  if (value.includes("darwin") || value.includes("macos") || value.includes("apple")) {
    return "macos";
  }
  if (value.includes("linux")) return "linux";
  return value;
}

export function platformUiStyle(buildPlatform) {
  return (
    PLATFORM_UI_STYLES[distributionPlatformFamily(buildPlatform)] ??
    PLATFORM_UI_STYLES.linux
  );
}

export function bundledUiStyle(configuredStyle, buildPlatform) {
  const configured =
    typeof configuredStyle === "string" ? configuredStyle.trim() : "";
  if (SUPPORTED_BUILTIN_UI_STYLES.includes(configured)) return configured;
  return platformUiStyle(buildPlatform);
}

function skipComment(css, index) {
  if (css[index] !== "/" || css[index + 1] !== "*") return index;
  const end = css.indexOf("*/", index + 2);
  return end < 0 ? css.length : end + 2;
}

function skipString(css, index) {
  const quote = css[index];
  if (quote !== '"' && quote !== "'") return index;
  let cursor = index + 1;
  while (cursor < css.length) {
    if (css[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (css[cursor] === quote) return cursor + 1;
    cursor += 1;
  }
  return css.length;
}

function skipTrivia(css, index) {
  let cursor = index;
  while (cursor < css.length) {
    if (/\s/.test(css[cursor])) {
      cursor += 1;
      continue;
    }
    if (css[cursor] === "/" && css[cursor + 1] === "*") {
      cursor = skipComment(css, cursor);
      continue;
    }
    break;
  }
  return cursor;
}

function scanTopLevelDelimiter(css, start) {
  let parentheses = 0;
  let brackets = 0;
  let cursor = start;
  while (cursor < css.length) {
    if (css[cursor] === "/" && css[cursor + 1] === "*") {
      cursor = skipComment(css, cursor);
      continue;
    }
    if (css[cursor] === '"' || css[cursor] === "'") {
      cursor = skipString(css, cursor);
      continue;
    }
    const character = css[cursor];
    if (character === "(") parentheses += 1;
    else if (character === ")" && parentheses > 0) parentheses -= 1;
    else if (character === "[") brackets += 1;
    else if (character === "]" && brackets > 0) brackets -= 1;
    if (parentheses === 0 && brackets === 0) {
      if (character === "{") return { kind: "block", index: cursor };
      if (character === ";") return { kind: "statement", index: cursor };
    }
    cursor += 1;
  }
  return { kind: "end", index: css.length };
}

function matchingBrace(css, openIndex) {
  let depth = 0;
  let cursor = openIndex;
  while (cursor < css.length) {
    if (css[cursor] === "/" && css[cursor + 1] === "*") {
      cursor = skipComment(css, cursor);
      continue;
    }
    if (css[cursor] === '"' || css[cursor] === "'") {
      cursor = skipString(css, cursor);
      continue;
    }
    if (css[cursor] === "{") depth += 1;
    if (css[cursor] === "}") {
      depth -= 1;
      if (depth === 0) return cursor;
    }
    cursor += 1;
  }
  return -1;
}

function splitSelectorList(selectorList) {
  const selectors = [];
  let start = 0;
  let parentheses = 0;
  let brackets = 0;
  let cursor = 0;
  while (cursor < selectorList.length) {
    if (selectorList[cursor] === "/" && selectorList[cursor + 1] === "*") {
      cursor = skipComment(selectorList, cursor);
      continue;
    }
    if (selectorList[cursor] === '"' || selectorList[cursor] === "'") {
      cursor = skipString(selectorList, cursor);
      continue;
    }
    const character = selectorList[cursor];
    if (character === "(") parentheses += 1;
    else if (character === ")" && parentheses > 0) parentheses -= 1;
    else if (character === "[") brackets += 1;
    else if (character === "]" && brackets > 0) brackets -= 1;
    if (character === "," && parentheses === 0 && brackets === 0) {
      selectors.push(selectorList.slice(start, cursor).trim());
      start = cursor + 1;
    }
    cursor += 1;
  }
  const tail = selectorList.slice(start).trim();
  if (tail) selectors.push(tail);
  return selectors;
}

function selectorAllowed(selector, allowedStyles) {
  const pattern =
    /data-ui-style\s*=\s*(?:"([a-z0-9-]+)"|'([a-z0-9-]+)'|([a-z0-9-]+))/gi;
  let match;
  while ((match = pattern.exec(selector)) !== null) {
    const id = match[1] ?? match[2] ?? match[3] ?? "";
    if (!allowedStyles.has(id.toLowerCase())) return false;
  }
  return true;
}

function filterRules(css, allowedStyles) {
  let output = "";
  let cursor = 0;
  while (cursor < css.length) {
    cursor = skipTrivia(css, cursor);
    if (cursor >= css.length) break;
    const start = cursor;
    const delimiter = scanTopLevelDelimiter(css, start);
    if (delimiter.kind === "statement") {
      const statement = css.slice(start, delimiter.index).trim();
      cursor = delimiter.index + 1;
      if (statement) output += `${statement};\n`;
      continue;
    }
    if (delimiter.kind === "end") {
      const tail = css.slice(start).trim();
      if (tail) output += tail;
      break;
    }
    const prelude = css.slice(start, delimiter.index).trim();
    const close = matchingBrace(css, delimiter.index);
    if (close < 0) return css;
    const body = css.slice(delimiter.index + 1, close);
    cursor = close + 1;
    if (!prelude) continue;
    if (prelude.startsWith("@")) {
      const keyframeStyle = STYLE_NAMED_KEYFRAME.exec(prelude)?.[1]?.toLowerCase();
      if (keyframeStyle && !allowedStyles.has(keyframeStyle)) continue;
      const filteredBody = filterRules(body, allowedStyles);
      if (filteredBody.trim()) {
        output += `${prelude} {\n${filteredBody.trimEnd()}\n}\n`;
      }
      continue;
    }
    const selectors = splitSelectorList(prelude).filter((selector) =>
      selectorAllowed(selector, allowedStyles),
    );
    if (selectors.length > 0) {
      output += `${selectors.join(",\n")} {\n${body.trim()}\n}\n`;
    }
  }
  return output;
}

export function filterPlatformCss(css, allowedStyle) {
  const style =
    typeof allowedStyle === "string" ? allowedStyle.trim().toLowerCase() : "";
  if (!SUPPORTED_BUILTIN_UI_STYLES.includes(style)) {
    throw new Error(`unsupported bundled UI style: ${String(allowedStyle)}`);
  }
  return filterRules(css, new Set([style]));
}

export function platformUiCssPlugin(selectedStyle) {
  const style =
    typeof selectedStyle === "string" ? selectedStyle.trim().toLowerCase() : "";
  if (!SUPPORTED_BUILTIN_UI_STYLES.includes(style)) {
    throw new Error(`unsupported bundled UI style: ${String(selectedStyle)}`);
  }
  return {
    name: "nota-platform-ui-css",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0].replaceAll("\\", "/");
      if (path.endsWith(THEME_ENTRY_SUFFIX)) {
        const themeDir = resolve(dirname(path), "theme");
        let combined = "";
        for (const file of THEME_ENTRY_FILES) {
          const sourcePath = resolve(themeDir, file);
          this.addWatchFile(sourcePath);
          combined += `\n${filterPlatformCss(readFileSync(sourcePath, "utf8"), style)}`;
        }
        return { code: combined, map: null };
      }
      if (path.endsWith(ADWAITA_FONTS_SUFFIX)) {
        return style === "adwaita" ? null : { code: "", map: null };
      }
      if (!FILTERED_CSS_SUFFIXES.some((suffix) => path.endsWith(suffix))) {
        return null;
      }
      return { code: filterPlatformCss(code, style), map: null };
    },
  };
}
