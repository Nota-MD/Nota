#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

let ts;
try {
  ts = (await import("typescript")).default;
} catch {
  console.error(
    "pseudo-english audit failed to start: the `typescript` package is missing. Run `npm install` first.",
  );
  process.exit(2);
}

const roots = ["src", "tests", "src-tauri/src"];
const sourceExtensions = new Set([".rs", ".ts", ".tsx"]);
const details = process.argv.includes("--details");
const checkOnly = process.argv.includes("--check");
const update = process.argv.includes("--update");
const baselinePath = "tools/pseudo-english-baseline.json";

const highConfidenceSuffixes = [
  "_number_description",
  "_missing_middle",
  "_one_schedule",
  "_convert_main",
  "_inner_start",
  "_package_word_data",
  "_one_render",
];

function collect(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "target" || entry.name === "node_modules") continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(file, files);
    else if (sourceExtensions.has(path.extname(entry.name))) files.push(file);
  }
  return files;
}

function maskRust(source) {
  const output = source.split("");
  let index = 0;
  const blank = (from, to) => {
    for (let cursor = from; cursor < to; cursor += 1) {
      if (output[cursor] !== "\n" && output[cursor] !== "\r") output[cursor] = " ";
    }
  };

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

    const character = /^(?:b)?'(?:\\.|\\u\{[0-9a-fA-F]+\}|[^'\\\r\n])'/.exec(
      source.slice(index),
    );
    if (character) {
      blank(index, index + character[0].length);
      index += character[0].length;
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
    if (source[index] === '"' || source.startsWith('b"', index)) {
      let cursor = source[index] === '"' ? index + 1 : index + 2;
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

function rustIdentifiers(source) {
  return maskRust(source).match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) ?? [];
}

function typescriptIdentifiers(file, source) {
  const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
  const identifiers = [];
  const isDeclaration = (identifier) => {
    const parent = identifier.parent;
    if (!parent || !("name" in parent) || parent.name !== identifier) return false;
    return (
      ts.isVariableDeclaration(parent) ||
      ts.isBindingElement(parent) ||
      ts.isParameter(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isArrowFunction(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isTypeParameterDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isEnumMember(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent)
    );
  };
  const visit = (node) => {
    if (ts.isIdentifier(node) && isDeclaration(node)) identifiers.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return identifiers;
}

function hasRepeatedSegment(identifier) {
  const segments = identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split("_")
    .filter(Boolean);
  return segments.some(
    (segment, index) => index > 0 && segments[index - 1] === segment,
  );
}

function isHighConfidence(identifier) {
  return (
    highConfidenceSuffixes.some((suffix) => identifier.endsWith(suffix)) ||
    identifier === "parse_same_one" ||
    hasRepeatedSegment(identifier)
  );
}

function isNumericSuffix(identifier) {
  return /_[2-9]$/.test(identifier);
}

const offenders = [];
let numericSuffixCount = 0;
for (const root of roots) {
  if (!fs.existsSync(root)) continue;
  for (const file of collect(root)) {
    const source = fs.readFileSync(file, "utf8");
    const identifiers = [
      ...new Set(
        file.endsWith(".rs")
          ? rustIdentifiers(source)
          : typescriptIdentifiers(file, source),
      ),
    ].sort();
    const matches = identifiers.filter(isHighConfidence);
    numericSuffixCount += identifiers.filter(isNumericSuffix).length;
    if (matches.length) {
      offenders.push({ file: file.split(path.sep).join("/"), identifiers: matches });
    }
  }
}

if (details) {
  for (const offender of offenders) {
    console.log(`${offender.file}: ${offender.identifiers.join(", ")}`);
  }
}

const current = Object.fromEntries(
  offenders.map((offender) => [offender.file, offender.identifiers]),
);

if (update) {
  const baseline = {
    generated_at: new Date().toISOString(),
    scope: roots,
    note: "Legacy pseudo-English identifiers accepted as migration debt. Entries must be removed module by module; this file must not be used as proof that the migration is complete.",
    files: current,
  };
  fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`Updated ${baselinePath}`);
  process.exit(0);
}

const currentCount = offenders.reduce(
  (total, entry) => total + entry.identifiers.length,
  0,
);

if (checkOnly) {
  let baseline;
  try {
    baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  } catch {
    console.error(
      `pseudo-English audit failed to start: cannot read ${baselinePath}. Run the audit without --check to create the baseline.`,
    );
    process.exit(2);
  }
  const added = [];
  for (const [file, identifiers] of Object.entries(current)) {
    const allowed = new Set(baseline.files?.[file] ?? []);
    for (const identifier of identifiers) {
      if (!allowed.has(identifier)) added.push(`${file}: ${identifier}`);
    }
  }
  if (added.length) {
    console.error("New pseudo-English identifiers:");
    for (const item of added) console.error(`- ${item}`);
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      files: offenders.length,
      identifiers: currentCount,
      numericSuffixCandidates: numericSuffixCount,
      newIdentifiers: 0,
    }),
  );
  console.log("No new pseudo-English identifiers.");
  process.exit(0);
}

console.log(
  JSON.stringify({
    files: offenders.length,
    identifiers: currentCount,
    numericSuffixCandidates: numericSuffixCount,
  }),
);

if (offenders.length) process.exit(1);
