#!/usr/bin/env node

/**
 * Detect and optionally decode Unicode escapes inside Rust test regions.
 *
 * Test data and failure messages should be readable UTF-8. Escaping every
 * Chinese character as \u{...} hides intent and makes assertion failures
 * difficult to diagnose. Raw strings and comments are left untouched.
 *
 * Usage:
 *   node tools/rust-test-unicode-audit.mjs --check
 *   node tools/rust-test-unicode-audit.mjs --write
 *   node tools/rust-test-unicode-audit.mjs --details
 */

import fs from "node:fs";
import path from "node:path";

const root = "src-tauri/src";
const checkOnly = process.argv.includes("--check");
const write = process.argv.includes("--write");
const details = process.argv.includes("--details");
const escapePattern = /\\u\{([0-9a-fA-F]{1,6})\}/g;

function collect(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(file, files);
    else if (entry.name.endsWith(".rs")) files.push(file);
  }
  return files;
}

function maskCommentsAndRawStrings(source) {
  const output = source.split("");
  const blank = (from, to) => {
    for (let index = from; index < to; index += 1) {
      if (output[index] !== "\n" && output[index] !== "\r") {
        output[index] = " ";
      }
    }
  };
  let index = 0;
  while (index < source.length) {
    if (source.startsWith("//", index)) {
      const end = source.indexOf("\n", index + 2);
      const stop = end < 0 ? source.length : end;
      blank(index, stop);
      index = stop;
      continue;
    }
    if (source.startsWith("/*", index)) {
      let depth = 1;
      let cursor = index + 2;
      while (cursor < source.length && depth > 0) {
        if (source.startsWith("/*", cursor)) {
          depth += 1;
          cursor += 2;
        } else if (source.startsWith("*/", cursor)) {
          depth -= 1;
          cursor += 2;
        } else {
          cursor += 1;
        }
      }
      blank(index, cursor);
      index = cursor;
      continue;
    }
    const raw = /^(?:b?r)(#*)"/.exec(source.slice(index));
    if (raw) {
      const closer = `"${raw[1]}`;
      const end = source.indexOf(closer, index + raw[0].length);
      const stop = end < 0 ? source.length : end + closer.length;
      blank(index, stop);
      index = stop;
      continue;
    }
    const character = /^(?:b)?'(?:\\.|\\u\{[0-9a-fA-F]+\}|[^'\\\r\n])'/.exec(
      source.slice(index),
    );
    if (character) {
      blank(index, index + character[0].length);
      index += character[0].length;
      continue;
    }
    const quote = source.startsWith('b"', index)
      ? index + 1
      : source[index] === '"'
        ? index
        : -1;
    if (quote >= 0) {
      let cursor = quote + 1;
      while (cursor < source.length) {
        if (source[cursor] === "\\") cursor += 2;
        else if (source[cursor] === '"') {
          cursor += 1;
          break;
        } else {
          cursor += 1;
        }
      }
      blank(index, cursor);
      index = cursor;
      continue;
    }
    index += 1;
  }
  return output.join("");
}

function matchingBrace(masked, open) {
  let depth = 0;
  for (let index = open; index < masked.length; index += 1) {
    if (masked[index] === "{") depth += 1;
    else if (masked[index] === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return masked.length - 1;
}

function testRanges(file, source) {
  if (
    file.split(path.sep).join("/").includes("/tests/") ||
    file.endsWith("/tests.rs") ||
    file.endsWith("_tests.rs")
  ) {
    return [[0, Number.MAX_SAFE_INTEGER]];
  }
  const masked = maskCommentsAndRawStrings(source);
  const ranges = [];
  let position = 0;
  while ((position = masked.indexOf("#[cfg(test)]", position)) >= 0) {
    const open = masked.indexOf("{", position);
    if (open < 0) break;
    ranges.push([position, matchingBrace(masked, open)]);
    position = open + 1;
  }
  return ranges;
}

function decodeNormalStrings(source, ranges) {
  const inRange = (offset) =>
    ranges.some(([start, end]) => offset >= start && offset <= end);
  let output = "";
  let copiedThrough = 0;
  let index = 0;
  while (index < source.length) {
    const character = /^(?:b)?'(?:\\.|\\u\{[0-9a-fA-F]+\}|[^'\\\r\n])'/.exec(
      source.slice(index),
    );
    if (character && inRange(index)) {
      const decoded = character[0].replace(escapePattern, (_, hex) =>
        String.fromCodePoint(Number.parseInt(hex, 16)),
      );
      output += source.slice(copiedThrough, index) + decoded;
      index += character[0].length;
      copiedThrough = index;
      continue;
    }
    if (source.startsWith("//", index)) {
      const end = source.indexOf("\n", index + 2);
      index = end < 0 ? source.length : end;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const end = source.indexOf("*/", index + 2);
      index = end < 0 ? source.length : end + 2;
      continue;
    }
    const raw = /^(?:b?r)(#*)"/.exec(source.slice(index));
    if (raw) {
      const closer = `"${raw[1]}`;
      const end = source.indexOf(closer, index + raw[0].length);
      index = end < 0 ? source.length : end + closer.length;
      continue;
    }
    const start = source.startsWith('b"', index)
      ? index + 1
      : source[index] === '"'
        ? index
        : -1;
    if (start < 0) {
      index += 1;
      continue;
    }
    let cursor = start + 1;
    while (cursor < source.length) {
      if (source[cursor] === "\\") {
        const escape = /^\\u\{([0-9a-fA-F]{1,6})\}/.exec(
          source.slice(cursor),
        );
        if (escape && inRange(cursor)) {
          const character = String.fromCodePoint(
            Number.parseInt(escape[1], 16),
          );
          output += source.slice(copiedThrough, cursor) + character;
          cursor += escape[0].length;
          copiedThrough = cursor;
        } else if (source[cursor + 1] === "\\") {
          cursor += 2;
        } else {
          cursor += 2;
        }
        continue;
      }
      if (source[cursor] === '"') break;
      cursor += 1;
    }
    index = cursor + 1;
  }
  return output + source.slice(copiedThrough);
}

function countEscapes(source, ranges) {
  let matches = [];
  for (const [start, end] of ranges) {
    const rangeText = source.slice(start, end);
    matches = matches.concat(
      [...rangeText.matchAll(escapePattern)].map((match) => ({
        offset: start + (match.index ?? 0),
        escape: match[0],
      })),
    );
  }
  return matches;
}

const offenders = [];
for (const file of collect(root)) {
  const source = fs.readFileSync(file, "utf8");
  const ranges = testRanges(file, source);
  const matches = countEscapes(source, ranges);
  if (matches.length === 0) continue;
  offenders.push({ file, count: matches.length });
  if (details) {
    for (const match of matches) {
      const line = source.slice(0, match.offset).split("\n").length;
      console.log(`${file}:${line}: ${match.escape}`);
    }
  }
  if (write) {
    const decoded = decodeNormalStrings(source, ranges);
    fs.writeFileSync(file, decoded);
  }
}

for (const offender of offenders) {
  console.log(`${offender.file}: ${offender.count}`);
}
console.log(
  JSON.stringify({
    root,
    filesScanned: collect(root).length,
    filesWithEscapes: offenders.length,
    escapes: offenders.reduce((total, item) => total + item.count, 0),
    mode: write ? "write" : checkOnly ? "check" : "report",
  }),
);

if (checkOnly && offenders.length > 0) process.exitCode = 1;
