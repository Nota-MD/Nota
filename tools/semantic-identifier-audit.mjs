#!/usr/bin/env node

/**
 * Find likely literal-translation identifiers without changing source.
 *
 * This is a candidate finder, not an English-quality oracle. A finding must be
 * reviewed against its declaration and call sites before it is renamed.
 *
 * Usage:
 *   node tools/semantic-identifier-audit.mjs --check
 *   node tools/semantic-identifier-audit.mjs --details
 *   node tools/semantic-identifier-audit.mjs --update
 *   node tools/semantic-identifier-audit.mjs --root ../Nota-plugins --details
 */

import fs from "node:fs";
import path from "node:path";

const codeExtensions = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".rs",
  ".lua",
]);
const ignoredDirectories = new Set([
  ".git",
  "_site",
  "dist",
  "node_modules",
  "public",
  "target",
  "vendor",
]);
const genericTokens = new Set([
  "about",
  "active",
  "after",
  "all",
  "back",
  "before",
  "block",
  "boundary",
  "broadcast",
  "broken",
  "call",
  "can",
  "change",
  "character",
  "close",
  "compute",
  "contain",
  "convert",
  "correct",
  "cross",
  "current",
  "cut",
  "data",
  "deep",
  "default",
  "derive",
  "description",
  "directory",
  "document",
  "drop",
  "each",
  "edit",
  "empty",
  "enter",
  "escape",
  "extract",
  "file",
  "find",
  "first",
  "front",
  "full",
  "get",
  "give",
  "group",
  "has",
  "help",
  "incoming",
  "inner",
  "inside",
  "into",
  "is",
  "item",
  "json",
  "land",
  "leave",
  "line",
  "list",
  "lower",
  "main",
  "middle",
  "missing",
  "name",
  "need",
  "next",
  "not",
  "null",
  "number",
  "old",
  "one",
  "only",
  "out",
  "page",
  "package",
  "part",
  "passed",
  "passive",
  "person",
  "point",
  "position",
  "previous",
  "print",
  "question",
  "read",
  "real",
  "record",
  "render",
  "replace",
  "request",
  "required",
  "return",
  "sample",
  "schedule",
  "segment",
  "sentence",
  "service",
  "single",
  "source",
  "start",
  "static",
  "still",
  "store",
  "stream",
  "success",
  "surface",
  "table",
  "take",
  "target",
  "text",
  "that",
  "thread",
  "three",
  "two",
  "upper",
  "use",
  "validate",
  "value",
  "walk",
  "web",
  "when",
  "width",
  "word",
  "write",
]);
const literalTranslationPhrases = [
  "active_thread",
  "all_when_lower",
  "and_e_number",
  "assert_value_insert_one",
  "at_image",
  "at_run_is",
  "bone_frame",
  "boundary_segment",
  "broken_drop",
  "call_point",
  "can_not",
  "can_web",
  "cold_missing",
  "convert_main",
  "deep_all",
  "each_at_run_is_after_text_deep_all_is_empty",
  "each_sentence_land",
  "empty_name_zero",
  "enter_field_length",
  "enter_not",
  "few_text_is_work",
  "forget_drop",
  "full_missing",
  "give_out",
  "group_character_service_stream",
  "half_current",
  "into_port_write_at_item_target_root_inner",
  "item_pair",
  "item_should",
  "is_and_method",
  "make_give",
  "main_return_land",
  "main_side",
  "main_machine",
  "must_required",
  "need_zan",
  "not_compute",
  "not_dynamic",
  "not_can",
  "not_link",
  "not_is",
  "number_description",
  "out_incoming",
  "passive_position",
  "parse_sentence",
  "passed_lv",
  "passed_not_json",
  "overflow_length_text",
  "ordinal_how_many",
  "read_not",
  "read_not_two",
  "request_four_link",
  "replace_pass_of_that",
  "required_is",
  "return_car",
  "ruler_inch",
  "sample_is",
  "service_only",
  "service_none",
  "should_is",
  "start_and",
  "start_is_request_request",
  "static_package",
  "take_out",
  "that_one",
  "thread_is_close_drop_infer_store",
  "thread_is_infer_store_file",
  "upper_thread",
  "use_that",
  "walk_deep",
  "web_reverse",
  "when_empty",
  "vision_frequency",
  "width_thread",
  "word_data",
  "write_return",
  "active_dynamic_document",
  "assert_value_point_texture",
  "block_html_convert",
  "character_segment",
  "combine_write",
  "desktop_surface_item",
  "heavy_new_value",
  "item_work_left",
  "multiple_not_check_question",
  "new_value_combine_write",
  "new_value_middle_paragraph",
  "pinch_tail",
  "replace_become",
  "small_data_position",
  "speed_main_point_piece",
  "toward_return_one_sentence",
  "walk_spirit",
  "source_sample",
];

function parseArguments(argv) {
  const roots = [];
  let baseline = "tools/semantic-identifier-baseline.json";
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--root") {
      const value = argv[index + 1];
      if (!value) throw new Error("--root requires a directory");
      roots.push(value);
      index += 1;
    } else if (argument === "--baseline") {
      const value = argv[index + 1];
      if (!value) throw new Error("--baseline requires a file");
      baseline = value;
      index += 1;
    }
  }
  return {
    roots: roots.length > 0 ? roots : ["src", "src-tauri/src", "tests"],
    baseline,
    check: argv.includes("--check"),
    update: argv.includes("--update"),
    details: argv.includes("--details"),
    json: argv.includes("--json"),
  };
}

function collect(directory, files = [], exclusions = new Map()) {
  if (!fs.existsSync(directory)) return files;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name)) {
        exclusions.set(entry.name, (exclusions.get(entry.name) ?? 0) + 1);
      } else {
        collect(filePath, files, exclusions);
      }
      continue;
    }
    if (codeExtensions.has(path.extname(entry.name))) files.push(filePath);
  }
  return files;
}

function maskSource(source) {
  const output = source.split("");
  const blank = (from, to) => {
    for (let cursor = from; cursor < to; cursor += 1) {
      if (output[cursor] !== "\n" && output[cursor] !== "\r") {
        output[cursor] = " ";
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
    const character = /^(?:b)?'(?:\\.|\\u\{[0-9a-fA-F]+\}|[^'\\\r\n])'/.exec(
      source.slice(index),
    );
    if (character) {
      blank(index, index + character[0].length);
      index += character[0].length;
      continue;
    }
    const quote = source[index];
    if (quote === '"' || quote === "'" || quote === "`") {
      let cursor = index + 1;
      while (cursor < source.length) {
        if (source[cursor] === "\\") cursor += 2;
        else if (source[cursor] === quote) {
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

function identifierParts(identifier) {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replaceAll(".", "_")
    .toLowerCase()
    .split("_")
    .filter(Boolean);
}

function candidateReason(identifier, isTest) {
  const normalized = identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replaceAll(".", "_")
    .toLowerCase();
  const phrase = literalTranslationPhrases.find((value) =>
    normalized.includes(value),
  );
  if (phrase) return `known literal-translation phrase: ${phrase}`;

  const parts = identifierParts(identifier);
  const repeated = parts.find(
    (part, index) => index > 0 && part === parts[index - 1],
  );
  if (repeated) return `repeated component: ${repeated}`;

  // Generic English words are common in legitimate descriptive names. Length
  // alone is not evidence of translation; the reviewed phrase list and
  // repeated components are the deterministic regression gate. Broader
  // semantic review belongs to the model-assisted audit workflow.
  return "";
}

function lineAt(source, offset) {
  let lineCount = 1;
  for (let index = 0; index < offset; index += 1) {
    if (source.charCodeAt(index) === 10) lineCount += 1;
  }
  return lineCount;
}

function declarationPatterns(file) {
  const patterns = [
    /\b(?:fn|struct|enum|trait|type|const|static|mod|class|interface|namespace)\s+([A-Za-z_][A-Za-z0-9_]*)/g,
    /\b(?:function|var)\s+([A-Za-z_][A-Za-z0-9_]*)/g,
    /\b(?:const|let|var)\s+([A-Za-z_][A-Za-z0-9_]*)/g,
  ];
  if (file.endsWith(".rs")) {
    patterns.push(
      /^\s*(?:pub(?:\([^)]*\))?\s+)?([a-z_][A-Za-z0-9_]*)\s*:/gm,
    );
  }
  if (file.endsWith(".lua")) {
    patterns.push(
      /^\s*(?:local\s+)?function\s+([A-Za-z_][A-Za-z0-9_.]*)/gm,
      /^\s*local\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/gm,
    );
  }
  return patterns;
}

function auditFile(file) {
  const source = fs.readFileSync(file, "utf8");
  const masked = maskSource(source);
  const findings = [];
  const seen = new Set();
  for (const pattern of declarationPatterns(file)) {
    pattern.lastIndex = 0;
    for (const match of masked.matchAll(pattern)) {
      const identifier = match[1];
      if (!identifier || identifier.length < 3) continue;
      const offset = (match.index ?? 0) + match[0].lastIndexOf(identifier);
      const before = source.slice(Math.max(0, offset - 120), offset);
      const isTest =
        before.includes("#[test]") ||
        /\b(?:test|it|describe)\s*\(/.test(before);
      const reason = candidateReason(identifier, isTest);
      if (!reason) continue;
      const key = `${file.split(path.sep).join("/")}:${identifier}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        file: file.split(path.sep).join("/"),
        line: lineAt(source, offset),
        identifier,
        scope: isTest ? "test" : "production",
        reason,
      });
    }
  }
  if (file.endsWith(".rs")) {
    for (const match of source.matchAll(/^\s*fn\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) {
      const identifier = match[1];
      if (!identifier) continue;
      const key = `${file.split(path.sep).join("/")}:${identifier}`;
      if (seen.has(key)) continue;
      const reason = candidateReason(identifier, true);
      if (!reason) continue;
      const offset = (match.index ?? 0) + match[0].lastIndexOf(identifier);
      seen.add(key);
      findings.push({
        file: file.split(path.sep).join("/"),
        line: lineAt(source, offset),
        identifier,
        scope: "test",
        reason,
      });
    }
  }
  return findings.sort((left, right) =>
    left.line === right.line
      ? left.identifier.localeCompare(right.identifier)
      : left.line - right.line,
  );
}

function loadBaseline(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`baseline does not exist: ${file}`);
  }
  const baseline = JSON.parse(fs.readFileSync(file, "utf8"));
  if (baseline.schemaVersion !== 1 || typeof baseline.entries !== "object") {
    throw new Error(`unsupported baseline schema in ${file}`);
  }
  return baseline;
}

function writeBaseline(file, roots, findings, previous = { entries: {} }) {
  const entries = {};
  for (const finding of findings) {
    const key = `${finding.file}:${finding.identifier}`;
    entries[key] = previous.entries[key] ?? {
      file: finding.file,
      identifier: finding.identifier,
      reason: finding.reason,
      owner: "unassigned",
      status: "needs-semantic-review",
      removeWhen: "Review the declaration and call sites, then rename semantically",
    };
  }
  const baseline = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    generatedFrom: roots,
    note:
      "A baseline entry records unresolved migration debt. It does not mean the identifier passed semantic review.",
    entries,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`);
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const exclusions = new Map();
  const files = options.roots.flatMap((root) =>
    collect(root, [], exclusions),
  );
  if (files.length === 0) {
    throw new Error(`no eligible files found in: ${options.roots.join(", ")}`);
  }

  const findings = files.flatMap(auditFile);
  if (options.json) console.log(JSON.stringify(findings, null, 2));
  if (options.details && !options.json) {
    for (const finding of findings) {
      console.log(
        `${finding.file}:${finding.line}: ${finding.identifier} ` +
          `[${finding.scope}] ${finding.reason}`,
      );
    }
  }

  const excluded = [...exclusions.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([name, count]) => `${name}(${count})`)
    .join(", ");
  const summary = JSON.stringify({
    scope: options.roots,
    filesScanned: files.length,
    filesExcludedByDirectory: excluded || "none",
    candidates: findings.length,
    baseline: options.baseline,
  });
  if (options.json) console.error(summary);
  else console.log(summary);

  if (options.update) {
    const previous = fs.existsSync(options.baseline)
      ? loadBaseline(options.baseline)
      : { entries: {} };
    writeBaseline(options.baseline, options.roots, findings, previous);
    console.log(`Updated ${options.baseline}`);
    return;
  }

  if (!options.check) return;
  const baseline = loadBaseline(options.baseline);
  const known = new Set(Object.keys(baseline.entries));
  const additions = findings.filter(
    (finding) => !known.has(`${finding.file}:${finding.identifier}`),
  );
  const current = new Set(
    findings.map((finding) => `${finding.file}:${finding.identifier}`),
  );
  const stale = [...known].filter((key) => !current.has(key));

  for (const finding of additions) {
    console.error(
      `NEW ${finding.file}:${finding.line}: ${finding.identifier} ` +
        `[${finding.scope}] ${finding.reason}`,
    );
  }
  for (const key of stale) {
    console.log(`RESOLVED ${key} (remove it from the baseline)`);
  }
  console.log(
    JSON.stringify({
      baselineEntries: known.size,
      newCandidates: additions.length,
      resolvedBaselineEntries: stale.length,
      status: additions.length === 0 ? "pass" : "fail",
    }),
  );
  if (additions.length > 0) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(
    `semantic identifier audit failed to run: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  process.exitCode = 2;
}
