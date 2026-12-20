import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  prepareDistributionSource,
  selectDistributionDiffs,
  validateDistributionProfile,
} from "../tools/distribution-profile.mjs";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass++;
    console.log(`  PASS ${name}`);
  } catch (error) {
    fail++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

console.log("\n[Distribution Profile]");

testCase("official is an explicit profile with its own identity", () => {
  const profile = JSON.parse(read("distributions/official/distribution.json"));
  assert(profile.schemaVersion === 1, "official schema version");
  assert(profile.kind === "official", "official kind");
  assert(profile.id === "official", "official id");
  assert(profile.identity.identifier === "io.github.nota.Nota", "official identifier");
  assert(profile.identity.dataDirectory === "nota", "official data directory");
  assert(profile.updates.manifestUrl.includes("Nota-MD/Nota"), "official update channel");
  assert(profile.branding.uiStyle === "platform", "official UI style follows the platform");
  assert(profile.branding.lockUiStyle === false, "official UI style is user-selectable");
  assert(!("trustedSigners" in profile.extensions), "official package carries trusted signers");
  assert(profile.onboarding.source.type === "local", "official onboarding source");
  assert(profile.hardening.level === "none", "official hardening is off");
});

testCase("organization profile has isolated identity and static onboarding", () => {
  const profile = JSON.parse(read("distributions/example-university/distribution.json"));
  assert(profile.kind === "organization", "organization kind");
  assert(profile.identity.identifier !== "io.github.nota.Nota", "identifier isolation");
  assert(profile.identity.dataDirectory !== "nota", "data directory isolation");
  assert(profile.onboarding.mode === "before-default", "onboarding placement");
  assert(profile.legal.distributionLicense, "distribution license");
  assert(profile.onboarding.source.type === "local", "local onboarding source");
  assert(profile.branding.lockUiStyle === false, "example UI style is user-selectable");
  assert(profile.hardening.level === "none", "example hardening is off");
  assert(
    profile.onboarding.source.guide.en === "assets/onboarding-en.html",
    "local guide path moved into source",
  );
  const guide = read("distributions/example-university/assets/onboarding-en.html");
  const notice = read("distributions/example-university/assets/notice-en.html");
  for (const html of [guide, notice]) {
    assert(!/<script\b/i.test(html), "script injection");
    assert(!/<iframe\b/i.test(html), "iframe injection");
    assert(!/\son[a-z]+\s*=/i.test(html), "event-handler injection");
  }
});

testCase("profile tooling validates unknown fields, HTTPS, assets, and extension hashes", () => {
  const tool = read("tools/distribution-profile.mjs");
  assert(tool.includes("unknown field"), "unknown field validation");
  assert(tool.includes('parsed.protocol !== "https:"'), "HTTPS validation");
  assert(tool.includes("SHA-256 does not match"), "extension hash validation");
  assert(tool.includes("must not use the official identifier"), "official identity guard");
  assert(tool.includes("safeStaticHtml"), "static onboarding validation");
  assert(tool.includes("remoteOnboardingKeys"), "remote onboarding schema");
  assert(tool.includes("hardeningKeys"), "hardening schema");
  assert(tool.includes("localizedUrls"), "localized remote URLs");
  assert(tool.includes("lockUiStyle"), "immutable UI-style schema");
  assert(tool.includes("branding.uiStyle is required"), "locked style validation");
  assert(!tool.includes("trustedSigners"), "distribution profiles can still carry trusted signers");
});

testCase("profile build reuses Tauri's config merge path and preserves a dry-run check", () => {
  const build = read("tools/build-dist.mjs");
  const release = read(".github/workflows/release.yml");
  const preview = read(".github/workflows/build.yml");
  assert(build.includes('["tauri", "build", "--config", configPath'), "tauri merge path");
  assert(build.includes("NOTA_DISTRIBUTION_PROFILE"), "build-time profile injection");
  assert(
    build.includes("bundledUiStyle(") &&
      build.includes("profile.branding.uiStyle") &&
      build.includes("NOTA_UI_STYLE: bundledUiStyleId"),
    "distribution builds do not select a single platform UI style",
  );
  assert(build.includes("--dry-run"), "dry-run validation");
  assert(
    !build.includes("config.build.frontendDist =") &&
      read("src-tauri/tauri.conf.json").includes('"frontendDist": "../dist"'),
    "frontendDist keeps the base config's relative path; an absolute Windows path becomes a URL",
  );
  assert(
    release.includes("nota.exe has no embedded frontend assets"),
    "Windows packaging rejects an executable without the embedded frontend",
  );
  assert(build.includes("prepareDistributionSource"), "build does not prepare patched source");
  assert(build.includes("cwd: buildRoot"), "Tauri still compiles the unpatched source tree");
  assert(
    build.includes('shell: process.platform === "win32"') &&
      build.includes("command.error"),
    "Windows matrix jobs cannot launch the .cmd shim used by npx",
  );
  assert(
    release.includes("npm run build:dist -- official") &&
      release.includes("--target \"${{ matrix.target }}\"") &&
      !release.includes("tauri-apps/tauri-action"),
    "release packages still bypass per-target distribution builds",
  );
  assert(
    preview.includes("npm run build:dist -- official") &&
      !preview.includes("run: npx tauri build"),
    "preview packages still bypass the distribution build",
  );
  const draftGate = release.slice(
    release.indexOf("Create draft release"),
    release.indexOf("Build distribution packages"),
  );
  assert(
    draftGate.includes("shell: bash"),
    "Windows matrix jobs run the bash draft-release script in PowerShell",
  );
  const macUpload = release.slice(
    release.indexOf("Upload macOS package"),
    release.indexOf("Create Windows portable EXE"),
  );
  assert(
    !macUpload.includes("mapfile") && macUpload.includes("-print -quit"),
    "macOS Bash 3.2 cannot execute a mapfile-based DMG upload",
  );
});

testCase("distribution profiles apply one or more source diffs in an isolated copy", () => {
  const profileDirectory = mkdtempSync(join(tmpdir(), "nota-profile-diffs-"));
  const sourceRoot = mkdtempSync(join(tmpdir(), "nota-source-diffs-"));
  try {
    cpSync("distributions/official", profileDirectory, { recursive: true });
    mkdirSync(join(profileDirectory, "patches"), { recursive: true });
    writeFileSync(
      join(profileDirectory, "patches", "one.patch"),
      [
        "--- a/example.txt",
        "+++ b/example.txt",
        "@@ -1,2 +1,2 @@",
        " alpha",
        "-beta",
        "+gamma",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(profileDirectory, "patches", "two.diff"),
      [
        "--- a/example.txt",
        "+++ b/example.txt",
        "@@ -1,2 +1,2 @@",
        " alpha",
        "-gamma",
        "+delta",
        "",
      ].join("\n"),
    );
    const raw = JSON.parse(readFileSync(join(profileDirectory, "distribution.json"), "utf8"));
    raw.diffs = [
      { name: "first", platforms: ["macos", "windows"], path: "patches/one.patch" },
      { name: "second", path: "patches/two.diff" },
    ];
    const profile = validateDistributionProfile(raw, profileDirectory);
    assert(profile.diffs.length === 2, "profile did not retain both diffs");
    assert(
      selectDistributionDiffs(profile.diffs, "aarch64-apple-darwin").length === 2,
      "macOS did not select both diffs",
    );
    assert(
      selectDistributionDiffs(profile.diffs, "x86_64-unknown-linux-gnu").length === 1,
      "platform filtering selected a macOS/Windows-only diff on Linux",
    );

    writeFileSync(join(sourceRoot, "example.txt"), "alpha\nbeta\n");
    const patched = prepareDistributionSource(
      sourceRoot,
      profile.diffs,
      "aarch64-apple-darwin",
    );
    try {
      assert(patched.root !== sourceRoot, "patched build reused the working tree");
      assert(readFileSync(join(patched.root, "example.txt"), "utf8") === "alpha\ndelta\n", "diffs were not applied in order");
      assert(readFileSync(join(sourceRoot, "example.txt"), "utf8") === "alpha\nbeta\n", "source working tree was modified");
    } finally {
      patched.cleanup();
    }
  } finally {
    rmSync(profileDirectory, { recursive: true, force: true });
    rmSync(sourceRoot, { recursive: true, force: true });
  }
});

testCase("distribution diff validation rejects unsafe or malformed patches", () => {
  const profileDirectory = mkdtempSync(join(tmpdir(), "nota-profile-bad-diff-"));
  try {
    cpSync("distributions/official", profileDirectory, { recursive: true });
    mkdirSync(join(profileDirectory, "patches"), { recursive: true });
    writeFileSync(join(profileDirectory, "patches", "bad.patch"), "not a diff\n");
    const raw = JSON.parse(readFileSync(join(profileDirectory, "distribution.json"), "utf8"));
    raw.diffs = [{ name: "bad", path: "patches/bad.patch" }];
    let rejected = false;
    try {
      validateDistributionProfile(raw, profileDirectory);
    } catch {
      rejected = true;
    }
    assert(rejected, "malformed unified diff was accepted");
    raw.diffs = [{ name: "escape", path: "../outside.patch" }];
    rejected = false;
    try {
      validateDistributionProfile(raw, profileDirectory);
    } catch {
      rejected = true;
    }
    assert(rejected, "a diff outside the distribution directory was accepted");
  } finally {
    rmSync(profileDirectory, { recursive: true, force: true });
  }
});

testCase("extension program export remains a separate .nota-plugin operation", () => {
  const pluginExport = read("src-tauri/src/plugin/export.rs");
  const settingsWindow = read("src/ui/SettingsWindow.tsx");
  assert(pluginExport.includes("default_package_name"), "extension package name");
  assert(pluginExport.includes("SIGNATURE_FILE"), "signature preservation path");
  assert(!pluginExport.includes("plugin-settings"), "user settings must not enter extension code");
  assert(settingsWindow.includes("Export extension"), "extension manager export action");
  assert(settingsWindow.includes('"nota-plugin"'), "extension package filter");
});

testCase("installed extensions enforce signer continuity on every upgrade", () => {
  const install = read("src-tauri/src/plugin/install.rs");
  assert(install.includes("validate_signer_continuity"), "continuity validator");
  assert(install.includes("unsigned replacement is not allowed"), "unsigned upgrade guard");
  assert(install.includes("replacement is signed by"), "different signer guard");
});

testCase("extension trust is local, empty by default, and revocable", () => {
  const trust = read("src-tauri/src/plugin/trust.rs");
  const build = read("src-tauri/build.rs");
  const pane = read("src/ui/settings/panes/ExtensionsPane.tsx");
  const ipc = read("src/bridge/ipc.ts");
  assert(!trust.includes("EXTENSION_TRUSTED_SIGNERS"), "trust store merges bundled signers");
  assert(!build.includes("EXTENSION_TRUSTED_SIGNERS"), "build embeds trusted signers");
  assert(trust.includes("pub fn remove(&mut self"), "trust store cannot revoke a signer");
  assert(ipc.includes("nota_plugin_trust_remove"), "revoke command is not exposed");
  assert(pane.includes("action.revokeTrust"), "trust management has no forget action");
  assert(pane.includes("Nota ships with no trusted signers"), "trust management does not explain its local-only policy");
});

console.log(`\nDistribution Profile: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
