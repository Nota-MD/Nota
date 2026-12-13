import { readFileSync } from "node:fs";
import { join } from "node:path";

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

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

console.log("\n[Distribution frontend hardening]");

testCase("official profile keeps hardening disabled", () => {
  const official = JSON.parse(read("distributions/official/distribution.json"));
  assert(official.hardening?.level === "none", "official hardening changed");
});

testCase("build-dist forwards only the profile-selected hardening level", () => {
  const build = read("tools/build-dist.mjs");
  assert(build.includes("NOTA_HARDENING: profile.hardening.level"), "hardening level is not forwarded");
  assert(build.includes("NOTA_HARDENING_REPORT"), "hardening report path is missing");
  assert(build.includes('createHash("sha256")'), "hardening seed is not derived from stable input");
  assert(!build.includes("randomBytes"), "hardening seed must not use a random generator");
  assert(build.includes("normalize-linux-packages.sh"), "Linux bundles are not normalized");
});

testCase("hardening is import-safe and leaves debug behaviour alone", () => {
  const script = read("tools/harden-frontend.mjs");
  assert(script.includes("ignoreImports: true"), "dynamic imports are not protected");
  assert(script.includes("debugProtection: false"), "debug protection must stay disabled");
  assert(script.includes("selfDefending: false"), "self defending code is not allowed");
  assert(script.includes("manifest.json"), "first-party chunks are not selected from the Vite manifest");
});

testCase("release build runs hardening after Vite and before packaging", () => {
  const packageJson = JSON.parse(read("package.json"));
  const build = packageJson.scripts.build as string;
  assert(
    build.indexOf("vite build") < build.indexOf("tools/harden-frontend.mjs"),
    "hardening does not run after Vite",
  );
  assert(
    build.indexOf("tools/harden-frontend.mjs") < build.indexOf("check-woff2-assets"),
    "hardening order is wrong",
  );
});

testCase("Linux packages use reproducible metadata", () => {
  const normalizer = read("tools/normalize-linux-packages.sh");
  const workflow = read(".github/workflows/release.yml");
  assert(normalizer.includes("SOURCE_DATE_EPOCH"), "package timestamps are not fixed");
  assert(normalizer.includes("normalize_mtimes"), "payload mtimes are not normalized");
  assert(normalizer.includes("use_source_date_epoch_as_buildtime"), "RPM build time is not fixed");
  assert(normalizer.includes("_binary_payload w9.xzdio"), "RPM compression is not fixed");
  assert(
    normalizer.includes('if [[ "$version" == *-* ]]') &&
      normalizer.includes("changelog.Debian.gz") &&
      normalizer.includes("changelog.gz"),
    "native and prerelease Debian changelog names are not selected by version",
  );
  assert(workflow.includes("Configure reproducible build metadata"), "release builds lack fixed metadata");
  assert(workflow.includes('git show -s --format=%ct "$GITHUB_SHA"'), "release epoch is not commit-derived");
});

testCase("stable releases publish to the stable updater channel", () => {
  const manifest = read("tools/make-update-manifest.mjs");
  const workflow = read(".github/workflows/release.yml");
  assert(manifest.includes('version.includes("-") ? "unstable" : "stable"'), "channel is not version-derived");
  assert(workflow.includes("--prerelease=false") && workflow.includes("--latest"), "stable release channel is not selected");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
