import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const read = (path: string) => readFileSync(path, "utf8");
const app = read("src/App.tsx");
const appCss = read("src/styles/app.css");
const sidebarCss = read("src/styles/sidebar.css");
const dockCss = read("src/styles/dock.css");

console.log("\n[Panel motion]");

testCase("panel state is published on the app body", () => {
  assert(app.includes('data-sidebar-open={sidebarOpen ? "true" : undefined}'), "sidebar state is missing");
  assert(app.includes('data-dock-open={dockOpen ? "true" : undefined}'), "dock state is missing");
  assert(
    /\.app-body\[data-sidebar-open="true"\]\s*>\s*\.app-main\s*\{[^}]*margin-left:/s.test(appCss),
    "the editor does not reserve space for the left panel",
  );
  assert(
    /\.app-body\[data-dock-open="true"\]\s*>\s*\.app-main\s*\{[^}]*margin-right:/s.test(appCss),
    "the editor does not reserve space for the right panel",
  );
});

testCase("editor margins follow the panel motion", () => {
  const main = /(?:^|\n)\.app-main\s*\{([\s\S]*?)\}/.exec(appCss)?.[1] ?? "";
  assert(
    /transition:\s*margin-left\s+var\(--panel-motion-duration\)\s+var\(--ease-out\)/s.test(main),
    "the editor reveals an unpainted strip before the sidebar arrives",
  );
  assert(
    /margin-right\s+var\(--panel-motion-duration\)\s+var\(--ease-out\)/s.test(main),
    "the editor reveals an unpainted strip before the dock arrives",
  );
  assert(
    /\.app-body\s*\{[^}]*background:\s*var\(--bg\)/s.test(appCss),
    "the panel reveal gap has no theme background",
  );
});

testCase("left panel slides without a forced WebKit layer", () => {
  assert(/\.sidebar\s*\{[^}]*position:\s*absolute;/s.test(sidebarCss), "sidebar is still a flex sibling");
  assert(/\.sidebar\s*\{[^}]*transform:\s*translateX\(0\)/s.test(sidebarCss), "sidebar has no transform");
  assert(!/\.sidebar\s*\{[^}]*will-change:\s*transform/s.test(sidebarCss), "sidebar manually promotes a WebKit layer");
  assert(!/\.sidebar\s*\{[^}]*contain:\s*layout paint/s.test(sidebarCss), "sidebar paint containment clips or blackens the WebKit layer");
  const collapsed = /\.sidebar-collapsed\s*\{([\s\S]*?)\}/.exec(sidebarCss)?.[1] ?? "";
  assert(collapsed.includes("transform: translateX"), "collapsed sidebar does not slide out");
  assert(!/\bopacity\s*:/.test(collapsed), "collapsed sidebar fades a newly initialized WebKit layer");
  assert(
    /visibility:\s*hidden/.test(collapsed) &&
      /visibility 0s linear var\(--panel-motion-duration\)/.test(collapsed),
    "collapsed sidebar remains as a ghost after the slide-out transition",
  );
  const sidebarRule = /(?:^|\n)\.sidebar\s*\{([\s\S]*?)\}/.exec(sidebarCss)?.[1] ?? "";
  assert(!/transition:\s*width\b/.test(sidebarRule), "sidebar still animates width");
});

testCase("inert sidebar keeps an opaque surface", () => {
  assert(
    /\.app\s+\.sidebar\[inert\]\s*\{[^}]*opacity:\s*1/s.test(sidebarCss),
    "the generic inert opacity makes the sidebar transparent over the document",
  );
});

testCase("right panel slides without a forced WebKit layer", () => {
  assert(/\.plugin-dock\s*\{[^}]*position:\s*absolute;/s.test(dockCss), "dock is still a flex sibling");
  assert(/\.plugin-dock\s*\{[^}]*transform:\s*translateX\(0\)/s.test(dockCss), "dock has no transform");
  assert(!/\.plugin-dock\s*\{[^}]*will-change:\s*transform/s.test(dockCss), "dock manually promotes a WebKit layer");
  assert(!/\.plugin-dock\s*\{[^}]*contain:\s*layout paint/s.test(dockCss), "dock paint containment clips or blackens the WebKit layer");
  const collapsed =
    /\.plugin-dock\.plugin-dock-collapsed,[\s\S]*?\{([\s\S]*?)\}/.exec(dockCss)?.[1] ?? "";
  assert(collapsed.includes("transform: translateX(100%"), "collapsed dock does not slide out");
  assert(!/\bopacity\s*:/.test(collapsed), "collapsed dock fades a newly initialized WebKit layer");
  assert(!/\bvisibility\s*:/.test(collapsed), "collapsed dock hides its paint layer");
  const dockRule = /(?:^|\n)\.plugin-dock\s*\{([\s\S]*?)\}/.exec(dockCss)?.[1] ?? "";
  assert(!/transition:\s*width\b/.test(dockRule), "dock still animates width");
});

testCase("reduced motion disables panel transitions", () => {
  assert(
    /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.sidebar,[\s\S]*?\.plugin-dock,[\s\S]*?\.app-main[\s\S]*?transition:\s*none/s.test(
      dockCss,
    ),
    "reduced motion leaves panel transitions enabled",
  );
});

testCase("panel drag handles gain a hover shadow and deepen while dragging", () => {
  assert(
    /\.sidebar-resizer:hover\s*\{[^}]*background:\s*color-mix\(/s.test(sidebarCss),
    "the sidebar resize hit area has no hover wash",
  );
  assert(
    /\.sidebar-resizer:hover::after\s*\{[^}]*box-shadow:/s.test(sidebarCss),
    "the hovered sidebar divider has no shadow",
  );
  assert(
    /body\.resizing-sidebar \.sidebar-resizer::after\s*\{[^}]*box-shadow:/s.test(
      sidebarCss,
    ),
    "the dragged sidebar divider does not deepen its shadow",
  );
  assert(
    /\.dock-resizer:hover::after\s*\{[^}]*box-shadow:/s.test(dockCss),
    "the hovered dock divider has no shadow",
  );
  assert(
    /body\.resizing-dock \.dock-resizer::after\s*\{[^}]*box-shadow:/s.test(
      dockCss,
    ),
    "the dragged dock divider does not deepen its shadow",
  );
  assert(
    read("src/ui/SidebarResizer.tsx").includes(
      'classList.add("resizing-col", "resizing-sidebar")',
    ) &&
      read("src/ui/DockResizer.tsx").includes(
        'classList.add("resizing-col", "resizing-dock")',
      ),
    "drag state classes do not distinguish the active divider",
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
