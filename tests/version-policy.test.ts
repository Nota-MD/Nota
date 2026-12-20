/** Desktop releases and the npm Core package keep independent versions. */

import { readFileSync } from "node:fs";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const read = (path: string) => readFileSync(path, "utf8");

console.log("\n[Version policy]");

testCase("the desktop version sources remain locked together", () => {
  const source = read("tools/check-version.sh");
  assert(
    source.includes('"$pkg" = "$cargo"') &&
      source.includes('"$pkg" = "$tauri"'),
    "desktop version equality checks were removed",
  );
  assert(
    source.includes('tag=${1#v}') && source.includes('"$tag" = "$pkg"'),
    "the release tag no longer validates the desktop version",
  );
});

testCase("the Core package version is validated independently", () => {
  const source = read("tools/check-version.sh");
  assert(
    !source.includes("Nota Core version differs from package.json"),
    "Core is still forced to match the desktop version",
  );
  assert(
    source.includes("Nota Core version is not valid semver") &&
      source.includes("application versions match"),
    "Core does not have an independent semver check",
  );
});

testCase("the desktop shell consumes Core as a published npm dependency", () => {
  const manifest = JSON.parse(read("package.json")) as {
    dependencies?: Record<string, string>;
    workspaces?: unknown;
  };
  const dependency = manifest.dependencies?.["@nota-md/core"] ?? "";
  const semver =
    /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  assert(
    semver.test(dependency),
    "the desktop shell does not pin a published Core version",
  );
  assert(
    manifest.workspaces === undefined,
    "the desktop shell still declares a local Core workspace",
  );
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
