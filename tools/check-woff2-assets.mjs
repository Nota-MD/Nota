import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const root = "dist/assets";
const entries = await readdir(root, { withFileTypes: true });
const legacy = entries
  .filter((entry) => entry.isFile() && [".ttf", ".otf", ".woff"].includes(extname(entry.name).toLowerCase()))
  .map((entry) => entry.name);
if (legacy.length) {
  throw new Error(`legacy font assets remain in dist: ${legacy.join(", ")}`);
}

for (const entry of entries) {
  if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".css") continue;
  const css = await readFile(join(root, entry.name), "utf8");
  const legacyReference = css.match(/url\([^)]*\.(?:ttf|otf|woff)(?:[?#][^)]*)?\)/i);
  if (legacyReference) {
    throw new Error(`legacy font reference remains in ${entry.name}: ${legacyReference[0]}`);
  }
}

const katexFonts = entries.filter(
  (entry) => entry.isFile() && entry.name.startsWith("KaTeX_") && entry.name.endsWith(".woff2"),
);
if (katexFonts.length < 19) {
  throw new Error(`KaTeX WOFF2 assets are incomplete: found ${katexFonts.length}, expected 19`);
}

console.log("WOFF2 font assets: OK");
