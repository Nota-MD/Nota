import {
  bundledUiStylesFor,
  distributionDefaultUiStyle,
  platformUiStyle,
  scopedDistributionAccent,
  uiPlatform,
} from "../src/styles/distribution-theme";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

console.log("\n[Distribution theme policy]");

testCase("platform defaults use one native style", () => {
  equal(platformUiStyle("linux"), "adwaita", "Linux style");
  equal(platformUiStyle("macos"), "macos", "macOS style");
  equal(platformUiStyle("windows"), "windows", "Windows style");
  for (const platform of ["linux", "macos", "windows"] as const) {
    equal(
      distributionDefaultUiStyle({ uiStyle: "platform" }, platform),
      platformUiStyle(platform),
      `${platform} platform profile`,
    );
  }
});

testCase("a distribution can select an exact or locked style", () => {
  equal(
    distributionDefaultUiStyle({ uiStyle: "adwaita", lockUiStyle: true }, "windows"),
    "adwaita",
    "locked style",
  );
  equal(
    distributionDefaultUiStyle({ uiStyle: "cde" }, "linux"),
    "cde",
    "custom style",
  );
});

testCase("each platform package advertises only its bundled native style", () => {
  equal(bundledUiStylesFor("platform", "linux"), ["adwaita"], "Linux bundle");
  equal(bundledUiStylesFor("platform", "macos"), ["macos"], "macOS bundle");
  equal(bundledUiStylesFor("platform", "windows"), ["windows"], "Windows bundle");
  equal(bundledUiStylesFor("adwaita", "windows"), ["adwaita"], "explicit profile style");
  equal(bundledUiStylesFor("cde", "macos"), ["macos"], "external theme fallback");
});

testCase("user agents map to the intended desktop", () => {
  equal(uiPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), "macos", "macOS");
  equal(uiPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows", "Windows");
  equal(uiPlatform("Mozilla/5.0 (X11; Linux x86_64)"), "linux", "Linux");
});

testCase("distribution color is scoped to its default style", () => {
  const branding = { uiStyle: "platform", primaryColor: "#315a8a" };
  equal(
    scopedDistributionAccent("", platformUiStyle("linux"), branding, "linux"),
    "#315a8a",
    "brand color on the default style",
  );
  equal(
    scopedDistributionAccent("", platformUiStyle("windows"), branding, "linux"),
    null,
    "brand color leaked to Windows style on Linux",
  );
  equal(
    scopedDistributionAccent("", "adwaita", branding, "windows"),
    null,
    "brand color leaked from Windows to Adwaita",
  );
});

testCase("explicit user colors keep global precedence", () => {
  const branding = { uiStyle: "platform", primaryColor: "#315a8a" };
  equal(
    scopedDistributionAccent("#ff5500", "macos", branding, "linux"),
    "#ff5500",
    "user accent on a non-default style",
  );
  equal(
    scopedDistributionAccent("#ff5500", "adwaita", branding, "linux"),
    "#ff5500",
    "user accent on the default style",
  );
});

if (failed > 0) process.exitCode = 1;
console.log(`\n${passed} passed, ${failed} failed`);
