#!/usr/bin/env node

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import ts from "typescript";

const root = process.cwd();
const sourceRoot = join(root, "src");

function walk(directory, output = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path, output);
    else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".d.ts")
    ) {
      output.push(path);
    }
  }
  return output;
}

const files = walk(sourceRoot);
const fileSet = new Set(files);

function resolveModule(from, specifier) {
  let base;
  if (specifier.startsWith("@/")) base = join(sourceRoot, specifier.slice(2));
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
  else return null;
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

const graph = new Map();
const packageViolations = [];
const boundaryViolations = [];

for (const file of files) {
  const display = relative(root, file);
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const runtimeDependencies = [];

  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const specifier = statement.moduleSpecifier.text;
    const typeOnly = Boolean(statement.importClause?.isTypeOnly);

    if (specifier.startsWith("@tauri-apps/") && !display.startsWith("src/bridge/")) {
      packageViolations.push(`${display}:${source.getLineAndCharacterOfPosition(statement.pos).line + 1}: ${specifier}`);
    }

    if (!typeOnly && display.startsWith("src/editor/") && /^@\/ui(?:\/|$)/.test(specifier)) {
      boundaryViolations.push(`${display}: editor must not import UI modules (${specifier})`);
    }
    if (
      display.startsWith("src/editor/") &&
      /^(?:@\/bridge|@\/i18n)(?:\/|$)/.test(specifier)
    ) {
      boundaryViolations.push(
        `${display}: editor core must use its host interface instead of ${specifier}`,
      );
    }
    if (
      !typeOnly &&
      display.startsWith("src/bridge/") &&
      /^@\/(?:editor|ui)(?:\/|$)/.test(specifier)
    ) {
      boundaryViolations.push(`${display}: bridge may only type-import editor/UI modules (${specifier})`);
    }
    if (
      !typeOnly &&
      (display.startsWith("src/i18n/") || display.startsWith("src/styles/")) &&
      /^@\/(?:editor|ui)(?:\/|$)/.test(specifier)
    ) {
      boundaryViolations.push(`${display}: low-level modules must not import editor/UI modules (${specifier})`);
    }

    if (!typeOnly) {
      const target = resolveModule(file, specifier);
      if (target) runtimeDependencies.push(target);
    }
  }
  graph.set(file, runtimeDependencies);
}

const cycles = [];
const visiting = new Set();
const visited = new Set();
const stack = [];

function visit(node) {
  if (visiting.has(node)) {
    const start = stack.indexOf(node);
    if (start >= 0) cycles.push(stack.slice(start).concat(node));
    return;
  }
  if (visited.has(node)) return;
  visiting.add(node);
  stack.push(node);
  for (const dependency of graph.get(node) ?? []) visit(dependency);
  stack.pop();
  visiting.delete(node);
  visited.add(node);
}

for (const file of files) visit(file);

const uniqueCycles = new Map();
for (const cycle of cycles) {
  const shown = cycle.map((file) => relative(root, file));
  const key = [...new Set(shown)].sort().join("|");
  if (!uniqueCycles.has(key)) uniqueCycles.set(key, shown);
}

console.log("Architecture audit");
console.log(`Source files: ${files.length}`);
console.log(`Direct Tauri imports outside src/bridge: ${packageViolations.length}`);
for (const violation of packageViolations) console.log(`  FAIL ${violation}`);
console.log(`Layer boundary violations: ${boundaryViolations.length}`);
for (const violation of boundaryViolations) console.log(`  FAIL ${violation}`);
console.log(`Runtime import cycles: ${uniqueCycles.size}`);
for (const cycle of uniqueCycles.values()) console.log(`  FAIL ${cycle.join(" -> ")}`);

if (packageViolations.length || boundaryViolations.length || uniqueCycles.size) {
  process.exitCode = 1;
}
