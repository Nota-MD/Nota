#!/usr/bin/env bash
# 版本号必须只有一个事实：package.json / Cargo.toml / tauri.conf.json。
# Optional first argument is a release tag; test releases use the `unstable` suffix.
set -euo pipefail
cd "$(dirname "$0")/.."

pkg=$(node -p 'require("./package.json").version')
cargo=$(sed -n 's/^version *= *"\([^"]*\)"/\1/p' src-tauri/Cargo.toml | head -1)
tauri=$(node -p 'require("./src-tauri/tauri.conf.json").version')
core=$(node -p 'require("./packages/nota-core/package.json").version')

echo "package.json:           $pkg"
echo "src-tauri/Cargo.toml:   $cargo"
echo "src-tauri/tauri.conf:   $tauri"
echo "packages/nota-core:     $core"

[ "$pkg" = "$cargo" ] || { echo "FAIL: Cargo.toml version differs from package.json" >&2; exit 1; }
[ "$pkg" = "$tauri" ] || { echo "FAIL: tauri.conf.json version differs from package.json" >&2; exit 1; }
[ "$pkg" = "$core" ] || { echo "FAIL: Nota Core version differs from package.json" >&2; exit 1; }

if [ "${1:-}" != "" ]; then
  tag=${1#v}
  [ "$tag" = "$pkg" ] || {
    echo "FAIL: tag $1 does not match source version $pkg" >&2
    exit 1
  }
fi

echo "OK: versions match: $pkg"
