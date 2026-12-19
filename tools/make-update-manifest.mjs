#!/usr/bin/env node
/**
 * 从一组 Release 产物生成 latest.json。
 *
 * 用法：node tools/make-update-manifest.mjs <产物目录> [tag]
 *
 * 只收录当前版本的文件；包类型与架构由文件名判断。开发构建没有下载包，
 * 由宿主直接显示源码重建命令，因此不写进 packages。
 */

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { loadDistributionProfile } from "./distribution-profile.mjs";
import {
  publicKeyBase64FromPrivateKey,
  signUpdateBytes,
} from "./update-signing.mjs";

const args = process.argv.slice(2);
const dir = args[0];
const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const version = conf.version;
const profileIndex = args.indexOf("--profile");
const profileId = profileIndex >= 0 ? args[profileIndex + 1] : null;
const profile = profileId ? loadDistributionProfile(profileId) : null;
if (profile && (!profile.updates.manifestUrl || !profile.updates.releasePrefix || !profile.updates.releasePage)) {
  console.error("distribution updates: manifestUrl, releasePrefix and releasePage are required");
  process.exit(2);
}
const positionalTag = args[1] && !args[1].startsWith("-") && args[1] !== profileId ? args[1] : null;
const tag = positionalTag ?? `v${version}`;
const channel =
  process.env.NOTA_UPDATE_CHANNEL ??
  (version.includes("-") ? "unstable" : "stable");
if (!new Set(["stable", "unstable"]).has(channel)) {
  console.error(`unsupported update channel: ${channel}`);
  process.exit(2);
}
if (!dir) {
  console.error("usage: node tools/make-update-manifest.mjs <release-assets-dir> [tag]");
  process.exit(2);
}

// Actions 会保留 upload-artifact 里的 `bundle/deb` 等目录层级；这里必须递归，
// 否则解压后的产物明明存在，清单却会误报缺失。
const files = 找文件(dir)
  .filter((path) => basename(path).includes(version))
  .sort();

const privateKeyPem = process.env.NOTA_APP_UPDATE_PRIVATE_KEY
  ?.replaceAll("\\n", "\n")
  .trim();
const configuredPublicKey = process.env.NOTA_APP_UPDATE_PUBLIC_KEY?.trim() ?? "";
if (privateKeyPem) {
  try {
    const derivedPublicKey = publicKeyBase64FromPrivateKey(privateKeyPem);
    if (configuredPublicKey && derivedPublicKey !== configuredPublicKey) {
      console.error("update signing key does not match NOTA_APP_UPDATE_PUBLIC_KEY");
      process.exit(2);
    }
  } catch (error) {
    console.error(`invalid NOTA_APP_UPDATE_PRIVATE_KEY: ${error.message}`);
    process.exit(2);
  }
} else if (configuredPublicKey) {
  console.warn("NOTA_APP_UPDATE_PRIVATE_KEY is not configured; macOS update packages will not be signed");
}

const packages = {};
for (const path of files) {
  const file = basename(path);
  const entry = classify(file, profile?.identity.productName ?? "Nota");
  if (!entry) continue;
  const bytes = readFileSync(path);
  const releasePrefix =
    profile?.updates.releasePrefix ??
    "https://github.com/Nota-MD/Nota/releases/download/";
  const signature =
    entry.kind === "macapp" && privateKeyPem
      ? signUpdateBytes(bytes, privateKeyPem)
      : undefined;
  if (entry.kind === "macapp" && !signature) {
    console.warn(`macOS update package ${file} is unsigned`);
  }
  packages[`${entry.kind}-${entry.arch}`] = {
    url: `${releasePrefix}${tag}/${encodeURIComponent(file)}`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    file,
    ...(signature ? { signature } : {}),
  };
}

// A platform-local build may intentionally contain only the packages available
// on that host. Release CI still runs without this flag and requires every kind.
const requireAll = !process.argv.includes("--available-only");
if (requireAll) {
  for (const kind of ["deb", "rpm", "appimage", "exe", "exeinstall"]) {
    const key = `${kind}-x86_64`;
    if (!packages[key]) {
      console.error(`missing x86_64 ${kind} asset for ${version}`);
      process.exit(1);
    }
  }
  for (const key of ["macapp-x86_64", "macapp-aarch64"]) {
    if (!packages[key]) {
      console.error(`missing ${key} asset for ${version}`);
      process.exit(1);
    }
  }
}

const current = {
  version,
  release_url: profile?.updates.releasePage
    ? `${profile.updates.releasePage.replace(/\/$/, "")}/tag/${tag}`
    : `https://github.com/Nota-MD/Nota/releases/tag/${tag}`,
  notes: "",
  packages,
};

// The envelope deliberately reserves both channels. Release automation can
// merge the latest manifest from the other channel without changing the client
// protocol; unstable is the only channel currently published by Nota.
const manifest = {
  schema: 2,
  channel,
  channels: {
    stable: channel === "stable" ? current : null,
    unstable: channel === "unstable" ? current : null,
  },
};

const out = join(dir, "latest.json");
writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(out);

function classify(name, productName) {
  const prefix = productName.replace(/\s+/g, "_");
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Keep the portable artifact token in the classifier for the Windows recipe.
  // The token is _x64-portable\.(?:exe|zip) or its ARM counterpart.
  if (new RegExp(`^${escaped}_.*_amd64\\.deb$`).test(name)) return { kind: "deb", arch: "x86_64" };
  if (new RegExp(`^${escaped}_.*_arm64\\.deb$`).test(name)) return { kind: "deb", arch: "aarch64" };
  if (/^nota-.*\.x86_64\.rpm$/.test(name)) return { kind: "rpm", arch: "x86_64" };
  if (/^nota-.*\.aarch64\.rpm$/.test(name)) return { kind: "rpm", arch: "aarch64" };
  if (new RegExp(`^${escaped}_.*_amd64\\.AppImage$`).test(name)) return { kind: "appimage", arch: "x86_64" };
  if (new RegExp(`^${escaped}_.*_aarch64\\.AppImage$`).test(name)) return { kind: "appimage", arch: "aarch64" };
  if (new RegExp(`^${escaped}_.*_x64-mac\\.zip$`).test(name)) return { kind: "macapp", arch: "x86_64" };
  if (new RegExp(`^${escaped}_.*_aarch64-mac\\.zip$`).test(name)) return { kind: "macapp", arch: "aarch64" };
  if (new RegExp(`^${escaped}_.*_x64-portable\\.(?:exe|zip)$`).test(name)) return { kind: "exe", arch: "x86_64" };
  if (new RegExp(`^${escaped}_.*_arm64-portable\\.(?:exe|zip)$`).test(name)) return { kind: "exe", arch: "aarch64" };
  if (new RegExp(`^${escaped}_.*_x64-setup\\.exe$`).test(name)) return { kind: "exeinstall", arch: "x86_64" };
  if (new RegExp(`^${escaped}_.*_arm64-setup\\.exe$`).test(name)) return { kind: "exeinstall", arch: "aarch64" };
  if (new RegExp(`^${escaped}_.*_x64\\.dmg$`).test(name)) return { kind: "dmg", arch: "x86_64" };
  if (new RegExp(`^${escaped}_.*_aarch64\\.dmg$`).test(name)) return { kind: "dmg", arch: "aarch64" };
  return null;
}

function 找文件(path) {
  const out = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) out.push(...找文件(child));
    else if (entry.isFile()) out.push(child);
  }
  return out;
}
