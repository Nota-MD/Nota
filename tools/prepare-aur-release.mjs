import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const projectUrl = "https://github.com/Nota-MD/Nota";
const run = promisify(execFile);

function parseArguments(argv) {
  const result = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || !value) {
      throw new Error("usage: prepare-aur-release.mjs --tag <tag> --output <dir>");
    }
    result.set(key.slice(2), value);
  }
  return result;
}

export function archVersion(version) {
  const normalized = version.replace(
    /-(alpha|beta|rc|unstable)(?:[.-]?([0-9]+))?/gi,
    (_match, label, number) => `${label.toLowerCase()}${number ?? ""}`,
  );
  if (!/^[0-9A-Za-z][0-9A-Za-z._+]*$/.test(normalized)) {
    throw new Error(`version cannot be represented as an Arch pkgver: ${version}`);
  }
  return normalized;
}

async function download(url, destination) {
  await run("curl", [
    "--fail",
    "--location",
    "--retry",
    "3",
    "--retry-all-errors",
    "--connect-timeout",
    "20",
    "--output",
    destination,
    url,
  ]);
}

async function sha256(path) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function renderPackage(templateDir, outputDir, replacements) {
  await mkdir(outputDir, { recursive: true });
  let pkgbuild = await readFile(join(templateDir, "PKGBUILD.in"), "utf8");
  for (const [token, value] of Object.entries(replacements)) {
    pkgbuild = pkgbuild.replaceAll(`@${token}@`, String(value));
  }
  const unresolved = pkgbuild.match(/@[A-Z0-9_]+@/);
  if (unresolved) throw new Error(`unresolved template token: ${unresolved[0]}`);
  await writeFile(join(outputDir, "PKGBUILD"), pkgbuild);
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const packageJson = JSON.parse(
    await readFile(join(repoRoot, "package.json"), "utf8"),
  );
  const version = packageJson.version;
  const tag = args.get("tag") ?? `v${version}`;
  if (tag !== `v${version}`) {
    throw new Error(`release tag ${tag} does not match source version ${version}`);
  }

  const outputRoot = resolve(args.get("output") ?? join(repoRoot, "artifacts", "aur"));
  const staging = await mkdtemp(join(tmpdir(), "nota-aur."));
  try {
    const sourceArchive = join(staging, "source.tar.gz");
    const license = join(staging, "LICENSE");
    const x86Deb = join(staging, "x86_64.deb");
    const armDeb = join(staging, "aarch64.deb");
    const releaseBase = `${projectUrl}/releases/download/${encodeURIComponent(tag)}`;

    await Promise.all([
      download(`${projectUrl}/archive/refs/tags/${encodeURIComponent(tag)}.tar.gz`, sourceArchive),
      download(`${projectUrl}/raw/${encodeURIComponent(tag)}/LICENSE`, license),
      download(`${releaseBase}/Nota_${version}_amd64.deb`, x86Deb),
      download(`${releaseBase}/Nota_${version}_arm64.deb`, armDeb),
    ]);

    const replacements = {
      PKGVER: archVersion(version),
      UPSTREAM_VERSION: version,
      TAG: tag,
      SOURCE_SHA256: await sha256(sourceArchive),
      LICENSE_SHA256: await sha256(license),
      DEB_X86_64_SHA256: await sha256(x86Deb),
      DEB_AARCH64_SHA256: await sha256(armDeb),
    };
    await renderPackage(
      join(repoRoot, "packaging", "aur", "nota-md"),
      join(outputRoot, "nota-md"),
      replacements,
    );
    await renderPackage(
      join(repoRoot, "packaging", "aur", "nota-md-bin"),
      join(outputRoot, "nota-md-bin"),
      replacements,
    );
    console.log(`Prepared AUR packages for ${version} in ${outputRoot}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && basename(process.argv[1]) === "prepare-aur-release.mjs") {
  await main();
}
