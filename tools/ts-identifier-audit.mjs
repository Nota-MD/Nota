#!/usr/bin/env node
/**
 * Audit TypeScript identifiers without scanning comments or string literals.
 *
 * Usage:
 *   node tools/ts-identifier-audit.mjs
 *   node tools/ts-identifier-audit.mjs --check
 *
 * `--check` exits with status 1 while any CJK identifier declaration remains.
 */

import fs from "node:fs";
import path from "node:path";
import * as ast from "typescript/ast";
import { API, ScriptKind, ScriptTarget } from "typescript/sync";

const roots = ["src", "tests"];
const checkOnly = process.argv.includes("--check");
const cjkPattern = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

function collectFiles(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) collectFiles(filePath, files);
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(filePath);
  }
  return files;
}

function declarationKind(identifier) {
  const parent = identifier.parent;
  if (!parent || !("name" in parent) || parent.name !== identifier) return null;
  if (ast.isVariableDeclaration(parent) || ast.isBindingElement(parent)) return "variable";
  if (ast.isParameterDeclaration(parent)) return "parameter";
  if (
    ast.isFunctionDeclaration(parent) ||
    ast.isMethodDeclaration(parent) ||
    ast.isGetAccessorDeclaration(parent) ||
    ast.isSetAccessorDeclaration(parent)
  ) {
    return "function_or_method";
  }
  if (
    ast.isTypeAliasDeclaration(parent) ||
    ast.isInterfaceDeclaration(parent) ||
    ast.isClassDeclaration(parent) ||
    ast.isEnumDeclaration(parent) ||
    ast.isTypeParameterDeclaration(parent)
  ) {
    return "type";
  }
  if (
    ast.isPropertyDeclaration(parent) ||
    ast.isPropertyAssignment(parent) ||
    ast.isPropertySignatureDeclaration(parent) ||
    ast.isMethodSignatureDeclaration(parent) ||
    ast.isEnumMember(parent)
  ) {
    return "property";
  }
  if (
    ast.isImportSpecifier(parent) ||
    ast.isImportClause(parent) ||
    ast.isNamespaceImport(parent)
  ) {
    return "import";
  }
  if (ast.isShorthandPropertyAssignment(parent)) return "shorthand_property";
  return null;
}

const totals = {
  files: 0,
  filesScanned: 0,
  declarations: 0,
  occurrences: 0,
  uniqueDeclarations: new Set(),
  uniqueIdentifiers: new Set(),
  kinds: {},
};
const offenders = [];
const api = new API();

for (const root of roots) {
  let rootDeclarations = 0;
  let rootOccurrences = 0;
  for (const filePath of collectFiles(root)) {
    totals.filesScanned += 1;
    const source = fs.readFileSync(filePath, "utf8");
    const scriptKind = filePath.endsWith(".tsx") ? ScriptKind.TSX : ScriptKind.TS;
    const retained = api.createSourceFile(
      filePath,
      source,
      {
        scriptKind,
        scriptTarget: ScriptTarget.Latest,
      },
    );
    let fileDeclarations = 0;
    let fileOccurrences = 0;

    const visit = (node) => {
      if (ast.isIdentifier(node) && cjkPattern.test(node.text)) {
        fileOccurrences += 1;
        totals.occurrences += 1;
        totals.uniqueIdentifiers.add(node.text);
        const kind = declarationKind(node);
        if (kind) {
          fileDeclarations += 1;
          totals.declarations += 1;
          totals.uniqueDeclarations.add(node.text);
          totals.kinds[kind] = (totals.kinds[kind] ?? 0) + 1;
        }
      }
      node.forEachChild(visit);
    };
    try {
      visit(retained.sourceFile);
    } finally {
      retained.dispose();
    }

    if (fileOccurrences > 0) {
      totals.files += 1;
      rootDeclarations += fileDeclarations;
      rootOccurrences += fileOccurrences;
      offenders.push({
        file: filePath,
        declarations: fileDeclarations,
        occurrences: fileOccurrences,
      });
    }
  }
  console.log(
    JSON.stringify({
      scope: root,
      filesScanned: collectFiles(root).length,
      offenders: offenders.filter((entry) => entry.file.startsWith(root)).length,
      declarations: rootDeclarations,
      occurrences: rootOccurrences,
    }),
  );
}
api.close();

const summary = {
  scope: roots,
  filesScanned: totals.filesScanned,
  offenders: totals.files,
  declarations: totals.declarations,
  occurrences: totals.occurrences,
  uniqueDeclarations: totals.uniqueDeclarations.size,
  uniqueIdentifiers: totals.uniqueIdentifiers.size,
  kinds: totals.kinds,
};
console.log(JSON.stringify({ scope: "total", ...summary }));

if (process.argv.includes("--details")) {
  offenders
    .sort((left, right) => right.declarations - left.declarations)
    .forEach((entry) => console.log(JSON.stringify(entry)));
}

if (checkOnly && totals.declarations > 0) process.exit(1);
