#!/usr/bin/env node

import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, join, resolve } from "node:path";

import JavaScriptObfuscator from "javascript-obfuscator";

const level = process.env.NOTA_HARDENING ?? "none";
if (level === "none") process.exit(0);
if (!["standard", "strict"].includes(level)) {
  console.error(`Unknown NOTA_HARDENING level: ${level}`);
  process.exit(2);
}

const root = process.cwd();
const assetRoot = resolve(root, "dist", "assets");
const manifestPath = resolve(root, "dist", ".vite", "manifest.json");
const version = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version;
const seed =
  process.env.NOTA_HARDENING_SEED ??
  createHash("sha256").update(`nota\0${version}`).digest("hex").slice(0, 32);

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  console.error(`Frontend hardening requires Vite's manifest: ${String(error)}`);
  process.exit(1);
}

const firstPartyFiles = new Set(
  Object.values(manifest)
    .filter(
      (entry) =>
        typeof entry.src === "string" &&
        (entry.src.startsWith("src/") || entry.src.startsWith("windows/")),
    )
    .map((entry) => basename(entry.file)),
);

const options = {
  compact: true,
  controlFlowFlattening: level === "strict",
  controlFlowFlatteningThreshold: level === "strict" ? 0.35 : 0,
  deadCodeInjection: level === "strict",
  deadCodeInjectionThreshold: level === "strict" ? 0.1 : 0,
  debugProtection: false,
  disableConsoleOutput: false,
  identifierNamesGenerator: "hexadecimal",
  ignoreImports: true,
  renameGlobals: false,
  seed,
  selfDefending: false,
  sourceMap: false,
  splitStrings: level === "strict",
  splitStringsChunkLength: 10,
  stringArray: true,
  stringArrayEncoding: ["base64"],
  stringArrayThreshold: level === "strict" ? 0.65 : 0.35,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  transformObjectKeys: level === "strict",
  unicodeEscapeSequence: false,
};

const report = {
  level,
  seed,
  files: [],
  skipped: [],
  beforeBytes: 0,
  afterBytes: 0,
};

for (const name of [...firstPartyFiles].sort()) {
  if (!name.endsWith(".js")) continue;
  const path = join(assetRoot, name);
  const before = statSync(path).size;
  const source = readFileSync(path, "utf8");
  const result = JavaScriptObfuscator.obfuscate(source, options);
  const output = result.getObfuscatedCode();
  writeFileSync(path, output);
  const after = Buffer.byteLength(output);
  report.beforeBytes += before;
  report.afterBytes += after;
  report.files.push({ name: basename(path), before, after });
}

rmSync(resolve(root, "dist", ".vite"), { recursive: true, force: true });

if (report.files.length === 0) {
  console.error("Frontend hardening selected no first-party JavaScript chunks");
  process.exit(1);
}

const reportPath = process.env.NOTA_HARDENING_REPORT;
if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

const growth = report.afterBytes - report.beforeBytes;
const percent = report.beforeBytes === 0 ? 0 : (growth / report.beforeBytes) * 100;
console.log(
  `Frontend hardening ${level}: ${report.files.length} chunks, ${growth >= 0 ? "+" : ""}${growth} bytes (${percent.toFixed(1)}%), ${report.skipped.length} vendor/large chunks skipped`,
);
