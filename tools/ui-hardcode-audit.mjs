#!/usr/bin/env node

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const styleRoot = join(root, "src", "styles");
const excludedDirectories = new Set(["theme", "themes", "external-themes"]);
const intentionalColorFiles = new Set([
  "debug-log.css",
  "editor.css",
  "focus.css",
  "share.css",
]);

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!excludedDirectories.has(entry.name)) files.push(...walk(path));
    } else if (entry.name.endsWith(".css")) {
      files.push(path);
    }
  }
  return files;
}

function walkSource(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSource(path));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      files.push(path);
    }
  }
  return files;
}

function isComment(line) {
  const trimmed = line.trim();
  return trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("//");
}

const radiusViolations = [];
const fontSizeViolations = [];
const inlineStyleViolations = [];
const colorWarnings = [];
const shadowWarnings = [];

for (const file of walk(styleRoot)) {
  const display = relative(root, file);
  const lines = readFileSync(file, "utf8").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (isComment(line)) continue;

    const radius = /border-radius:\s*([^;]+);/.exec(line);
    if (radius) {
      const value = radius[1].trim();
      const allowed =
        !/\bmax\(/.test(value) &&
        (value.includes("var(") ||
          value === "inherit" ||
          value === "0" ||
          value === "0px" ||
          value === "1px" ||
          value === "50%");
      if (!allowed) {
        radiusViolations.push(`${display}:${index + 1}: ${line.trim()}`);
      }
    }

    const fontSize = /font-size:\s*[0-9.]+px/.exec(line);
    if (fontSize && !display.endsWith("debug-log.css")) {
      fontSizeViolations.push(`${display}:${index + 1}: ${line.trim()}`);
    }

    const withoutVariableFallbacks = line.replace(/var\([^)]*\)/g, "var()");
    const intentionalColor = intentionalColorFiles.has(display.split("/").at(-1));
    if (!intentionalColor && /(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\()/.test(withoutVariableFallbacks)) {
      colorWarnings.push(`${display}:${index + 1}: ${line.trim()}`);
    }
    if (
      !intentionalColor &&
      /box-shadow:/.test(line) &&
      /(#[0-9a-fA-F]{3,8}\b|rgba?\(|rgb\()/.test(withoutVariableFallbacks)
    ) {
      shadowWarnings.push(`${display}:${index + 1}: ${line.trim()}`);
    }
  }
}

for (const file of walkSource(join(root, "src"))) {
  const display = relative(root, file);
  if (display.endsWith("editor/export.ts")) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (isComment(line)) continue;
    if (
      /borderRadius:\s*["'`]?\d/.test(line) ||
      /fontSize:\s*["'`]?\d+(?:\.\d+)?px/.test(line)
    ) {
      inlineStyleViolations.push(`${display}:${index + 1}: ${line.trim()}`);
    }
  }
}

console.log("Interface hardcode audit");
console.log(`Scope: ${relative(root, styleRoot)} (theme definition directories excluded)`);

console.log(`\nRadius violations: ${radiusViolations.length}`);
for (const violation of radiusViolations) console.log(`  FAIL ${violation}`);

console.log(`\nFont-size px violations: ${fontSizeViolations.length}`);
for (const violation of fontSizeViolations) console.log(`  FAIL ${violation}`);

console.log(`\nInline numeric style violations: ${inlineStyleViolations.length}`);
for (const violation of inlineStyleViolations) console.log(`  FAIL ${violation}`);

console.log(`\nLiteral colors (review warnings): ${colorWarnings.length}`);
for (const warning of colorWarnings) console.log(`  WARN ${warning}`);

console.log(`\nLiteral shadows (review warnings): ${shadowWarnings.length}`);
for (const warning of shadowWarnings) console.log(`  WARN ${warning}`);

if (
  radiusViolations.length > 0 ||
  fontSizeViolations.length > 0 ||
  inlineStyleViolations.length > 0
) {
  process.exitCode = 1;
}
