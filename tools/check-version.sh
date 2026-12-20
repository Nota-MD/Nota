#!/usr/bin/env bash
# Application version sources must agree. Nota Core is versioned independently.
# Optional first argument is a release tag for the application package.
set -euo pipefail
cd "$(dirname "$0")/.."

pkg=$(node -p 'require("./package.json").version')
cargo=$(sed -n 's/^version *= *"\([^"]*\)"/\1/p' src-tauri/Cargo.toml | head -1)
tauri=$(node -p 'require("./src-tauri/tauri.conf.json").version')
core=$(node -p 'require("./package.json").dependencies["@nota-md/core"]')

echo "package.json:           $pkg"
echo "src-tauri/Cargo.toml:   $cargo"
echo "src-tauri/tauri.conf:   $tauri"
echo "@nota-md/core:          $core"

[ "$pkg" = "$cargo" ] || { echo "FAIL: Cargo.toml version differs from package.json" >&2; exit 1; }
[ "$pkg" = "$tauri" ] || { echo "FAIL: tauri.conf.json version differs from package.json" >&2; exit 1; }

node -e '
const value = process.argv[1] ?? "";
const semver = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
if (!semver.test(value)) process.exit(1);
' "$core" || { echo "FAIL: Nota Core version is not valid semver: $core" >&2; exit 1; }

if [ "${1:-}" != "" ]; then
  tag=${1#v}
  [ "$tag" = "$pkg" ] || {
    echo "FAIL: tag $1 does not match source version $pkg" >&2
    exit 1
  }
fi

echo "OK: application versions match: $pkg; Nota Core dependency: $core"
