import { readFileSync } from "node:fs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const app = readFileSync("src/styles/app.css", "utf8");
const cde = readFileSync("src/styles/external-themes/cde/theme.css", "utf8");

const globalBar = app.match(/\*::-webkit-scrollbar\s*\{([^}]*)\}/)?.[1] ?? "";
const hoveredBar =
  app.match(/\*::-webkit-scrollbar:hover\s*\{([^}]*)\}/)?.[1] ?? "";
const globalThumb = app.match(/\*::-webkit-scrollbar-thumb\s*\{([^}]*)\}/)?.[1] ?? "";
const hoveredThumb =
  app.match(/\*::-webkit-scrollbar-thumb:hover\s*\{([^}]*)\}/)?.[1] ?? "";
const activeThumb =
  app.match(/\*::-webkit-scrollbar-thumb:active\s*\{([^}]*)\}/)?.[1] ?? "";
assert(/width:\s*14px\s*;/.test(globalBar), "the global scrollbar is not wide enough");
assert(/border-radius:\s*0\s*;/.test(globalThumb), "the global scrollbar thumb is not square");
assert(!/border-radius:\s*999px/.test(globalThumb), "the global scrollbar thumb is still rounded");
assert(/border:\s*4px solid transparent\s*;/.test(globalThumb), "the resting thumb is too thin");
assert(/background:\s*transparent\s*;/.test(globalBar), "the resting scrollbar track paints a slab");
assert(
  /background:\s*color-mix\(/.test(hoveredBar) &&
    /box-shadow:\s*inset/.test(hoveredBar),
  "hovering the scrollbar track does not add the Typora-style shadow",
);
assert(
  /border-width:\s*2px\s*;/.test(hoveredThumb) &&
    /box-shadow:[\s\S]*0 0 6px/.test(hoveredThumb),
  "the hovered thumb does not widen and gain a shadow",
);
assert(
  /border-width:\s*2px\s*;/.test(activeThumb) &&
    /box-shadow:[\s\S]*0 0 9px/.test(activeThumb),
  "dragging the thumb does not deepen its shadow",
);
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
