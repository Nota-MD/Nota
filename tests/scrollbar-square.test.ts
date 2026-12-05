import { readFileSync } from "node:fs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const app = readFileSync("src/styles/app.css", "utf8");
const cde = readFileSync("src/styles/external-themes/cde/theme.css", "utf8");

const globalBar = app.match(/\*::-webkit-scrollbar\s*\{([^}]*)\}/)?.[1] ?? "";
const globalThumb = app.match(/\*::-webkit-scrollbar-thumb\s*\{([^}]*)\}/)?.[1] ?? "";
const activeThumb =
  app.match(/\*::-webkit-scrollbar-thumb:hover,\s*\*::-webkit-scrollbar-thumb:active\s*\{([^}]*)\}/)?.[1] ??
  "";
assert(/width:\s*14px\s*;/.test(globalBar), "the global scrollbar is not wide enough");
assert(/border-radius:\s*0\s*;/.test(globalThumb), "the global scrollbar thumb is not square");
assert(!/border-radius:\s*999px/.test(globalThumb), "the global scrollbar thumb is still rounded");
assert(/border:\s*4px solid transparent\s*;/.test(globalThumb), "the resting thumb is too thin");
assert(/border-width:\s*2px\s*;/.test(activeThumb), "the hovered thumb does not become wider");
assert(!/scrollbar-color\s*:/.test(app), "standard scrollbar colors override WebView2 pseudo-elements");
assert(!/scrollbar-width\s*:\s*thin/.test(app), "standard thin scrollbars override WebView2 pseudo-elements");
assert(
  !readFileSync("src/styles/panel.css", "utf8").includes("scrollbar-width: thin"),
  "panel tabs still use the Windows-native scrollbar renderer",
);

const cdeThumb =
  cde.match(/\[data-ui-style="cde"\] ::-webkit-scrollbar-thumb\s*\{([^}]*)\}/)?.[1] ?? "";
assert(/border-radius:\s*0\s*;/.test(cdeThumb), "the CDE scrollbar thumb is not square");

console.log("Scrollbar thumbs are square");
