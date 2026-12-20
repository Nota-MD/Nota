import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  loadDistributionProfile,
  prepareDistributionSource,
  serializableProfile,
} from "./distribution-profile.mjs";
import { bundledUiStyle } from "./platform-theme.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requested = process.argv[2];
if (!requested || requested.startsWith("-")) {
  console.error("usage: npm run build:dist -- <profile-id-or-directory> [tauri build options]");
  process.exit(2);
}

const profile = loadDistributionProfile(requested);
const passthrough = process.argv.slice(3);
const dryRun = passthrough.includes("--dry-run");
const explicitTarget = passthrough.find((value) => value.startsWith("--target="));
const targetIndex = passthrough.indexOf("--target");
const buildTarget =
  explicitTarget?.slice("--target=".length) ??
  passthrough[targetIndex + 1] ??
  "";
const buildPlatform =
  process.env.NOTA_BUILD_PLATFORM ??
  (buildTarget || `${process.platform}-${process.arch}`);
const bundledUiStyleId = bundledUiStyle(
  profile.branding.uiStyle,
  buildPlatform,
);
const prepared = prepareDistributionSource(root, profile.diffs, buildPlatform);
process.on("exit", prepared.cleanup);
const buildRoot = prepared.root;
const output = join(root, "src-tauri", "target", "distribution-build", profile.id);
const resourceRoot = join(output, "distribution");
const iconRoot = join(output, "icons");
rmSync(output, { recursive: true, force: true });
mkdirSync(resourceRoot, { recursive: true });
mkdirSync(iconRoot, { recursive: true });

const copyAsset = (asset, destination) => {
  if (!asset) return null;
  const target = join(resourceRoot, destination);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(asset.absolute, target);
  return destination;
};

const runtime = serializableProfile(profile);
runtime.resources = {
  logo: copyAsset(profile.branding.logo, "logo" + (profile.branding.logo?.relative.endsWith(".png") ? ".png" : ".svg")),
  icon: copyAsset(profile.branding.icon, "icon" + (profile.branding.icon?.relative.endsWith(".png") ? ".png" : ".svg")),
  bootstrap: copyAsset(profile.bootstrap.backup, "bootstrap.nota-backup"),
  distributionLicense: copyAsset(profile.legal.distributionLicense, "LICENSE-DISTRIBUTION.txt"),
  notices: Object.fromEntries(
    Object.entries(profile.legal.notice).map(([locale, asset]) => [
      locale,
      copyAsset(asset, `notice-${locale}.html`),
    ]),
  ),
  guides: Object.fromEntries(
    Object.entries(
      profile.onboarding.source.type === "local"
        ? profile.onboarding.source.guide
        : {},
    ).map(([locale, asset]) => [
      locale,
      copyAsset(asset, `onboarding-${locale}.html`),
    ]),
  ),
  bundledExtensions: profile.extensions.bundled.map((item) => {
    const target = join(resourceRoot, "extensions", basename(item.package.relative));
    mkdirSync(dirname(target), { recursive: true });
    cpSync(item.package.absolute, target);
    return { package: `extensions/${basename(target)}`, sha256: item.sha256 };
  }),
};
runtime.branding.logo = runtime.resources.logo;
runtime.branding.icon = runtime.resources.icon;
runtime.legal.distributionLicense = runtime.resources.distributionLicense;
runtime.legal.notice = runtime.resources.notices;
if (runtime.onboarding.source.type === "local") {
  runtime.onboarding.source.guide = runtime.resources.guides;
}
runtime.extensions.bundled = runtime.resources.bundledExtensions;
writeFileSync(
  join(resourceRoot, "distribution.json"),
  `${JSON.stringify(runtime, null, 2)}\n`,
);

let iconFiles = [
  "icons/32x32.png",
  "icons/128x128.png",
  "icons/128x128@2x.png",
  "icons/icon.png",
  "icons/icon.ico",
  "icons/icon.icns",
];
if (profile.branding.icon) {
  const icon = spawnSync(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["tauri", "icon", profile.branding.icon.absolute, "--output", iconRoot],
    {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );
  if (icon.error) {
    console.error(`distribution icon generation failed: ${icon.error.message}`);
    process.exit(1);
  }
  if (icon.status !== 0) process.exit(icon.status ?? 1);
  iconFiles = [
    join(iconRoot, "32x32.png"),
    join(iconRoot, "128x128.png"),
    join(iconRoot, "128x128@2x.png"),
    join(iconRoot, "icon.png"),
    join(iconRoot, "icon.ico"),
    join(iconRoot, "icon.icns"),
  ];
} else {
  iconFiles = iconFiles.map((path) => join(root, "src-tauri", path));
}

const base = JSON.parse(readFileSync(join(buildRoot, "src-tauri", "tauri.conf.json"), "utf8"));
const config = structuredClone(base);
config.productName = profile.identity.productName;
config.identifier = profile.identity.identifier;
config.mainBinaryName = profile.identity.binaryName;
// Keep the base config's relative `frontendDist` ("../dist"). The build always
// starts in `buildRoot`, so the same relative path resolves inside the isolated
// copy. Never make this absolute: a Windows path such as `D:\a\Nota\Nota\dist`
// parses as a URL with the `d:` scheme, Tauri then treats the frontend as a
// remote URL, embeds an empty asset table and ships an app that exits at once.
config.app.windows[0].title = profile.identity.productName;
config.bundle.publisher = profile.identity.publisher;
config.bundle.homepage = profile.identity.website;
config.bundle.copyright = profile.legal.copyright ?? undefined;
// The Debian synopsis is this short description. Lintian rejects a synopsis
// that starts with the package name (`description-starts-with-package-name`),
// and every profile's package name is derived from `productName`, so the
// product name must stay out of the leading position. The long description
// still names the product.
config.bundle.shortDescription = "WYSIWYG Markdown editor with Lua extensions";
config.bundle.longDescription = `${profile.identity.productName} is a WYSIWYG Markdown editor with Lua extensions.`;
config.bundle.icon = iconFiles;
config.bundle.resources = { [resourceRoot]: "distribution" };
const configPath = join(output, "tauri.conf.json");
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

const profilePath = join(resourceRoot, "build-profile.json");
writeFileSync(profilePath, `${JSON.stringify(runtime, null, 2)}\n`);
const hardeningReport = join(output, "hardening-report.json");
const hardeningSeed =
  process.env.NOTA_HARDENING_SEED ??
  profile.hardening.seed ??
  createHash("sha256")
    .update(`${profile.id}\0${config.version}`)
    .digest("hex")
    .slice(0, 32);
const gitEpoch = spawnSync("git", ["show", "-s", "--format=%ct", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).stdout?.trim();
const sourceDateEpoch =
  process.env.SOURCE_DATE_EPOCH ??
  (/^\d+$/.test(gitEpoch ?? "") ? gitEpoch : "0");
const buildHost = process.env.NOTA_BUILD_HOST ?? "nota-distribution-build";
const bundleDirectory = buildTarget
  ? join(root, "src-tauri", "target", buildTarget, "release", "bundle")
  : join(root, "src-tauri", "target", "release", "bundle");
const buildEnvironment = {
  ...process.env,
  NOTA_DISTRIBUTION_PROFILE: profilePath,
  NOTA_HARDENING: profile.hardening.level,
  NOTA_HARDENING_SEED: hardeningSeed,
  NOTA_HARDENING_REPORT: hardeningReport,
  SOURCE_DATE_EPOCH: sourceDateEpoch,
  NOTA_BUILD_HOST: buildHost,
  NOTA_BUILD_PLATFORM: buildPlatform,
  NOTA_UI_STYLE: bundledUiStyleId,
  CARGO_TARGET_DIR: join(root, "src-tauri", "target"),
  TZ: "UTC",
};

const buildArgs = passthrough.filter((value) => value !== "--dry-run");
if (dryRun) {
  console.log(`distribution profile: ${profile.id}`);
  console.log(`generated config: ${configPath}`);
  console.log(`generated resources: ${resourceRoot}`);
  console.log(`frontend hardening: ${profile.hardening.level}`);
  console.log(`frontend hardening seed: ${hardeningSeed}`);
  console.log(`bundled UI style: ${bundledUiStyleId}`);
  console.log(`source date epoch: ${sourceDateEpoch}`);
  console.log(`future hardening report: ${hardeningReport}`);
  console.log(
    `source diffs: ${prepared.selected.length === 0 ? "none" : prepared.selected.map((diff) => diff.name).join(", ")}`,
  );
  process.exit(0);
}
const command = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tauri", "build", "--config", configPath, ...buildArgs],
  {
    cwd: buildRoot,
    stdio: "inherit",
    env: buildEnvironment,
    shell: process.platform === "win32",
  },
);
if (command.error) {
  console.error(`distribution build failed: ${command.error.message}`);
  process.exit(1);
}
if (command.status !== 0) process.exit(command.status ?? 1);

if (process.platform === "linux") {
  const normalize = spawnSync(
    "bash",
    [
      join(buildRoot, "tools", "normalize-linux-packages.sh"),
      bundleDirectory,
      config.version,
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: buildEnvironment,
    },
  );
  if (normalize.status !== 0) process.exit(normalize.status ?? 1);
}
