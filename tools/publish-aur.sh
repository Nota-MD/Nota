#!/usr/bin/env bash
set -euo pipefail

package_dir=${1:?usage: publish-aur.sh <generated-package-dir>}
aur_key=${AUR_SSH_PRIVATE_KEY_FILE:-}
known_hosts=${AUR_KNOWN_HOSTS_FILE:-"$(cd "$(dirname "$0")/.." && pwd)/packaging/aur/known_hosts"}

[[ -f "$package_dir/PKGBUILD" && -f "$package_dir/.SRCINFO" ]] || {
  echo "AUR package directory must contain PKGBUILD and .SRCINFO" >&2
  exit 2
}
[[ -n "$aur_key" && -f "$aur_key" ]] || {
  echo "AUR_SSH_PRIVATE_KEY_FILE must point to the CI deployment key" >&2
  exit 2
}
[[ -f "$known_hosts" ]] || {
  echo "AUR known-hosts file is missing: $known_hosts" >&2
  exit 2
}

package_name=$(
  set -a
  # shellcheck disable=SC1091
  source "$package_dir/PKGBUILD"
  printf '%s' "$pkgname"
)
remote="ssh://aur@aur.archlinux.org/${package_name}.git"
worktree=$(mktemp -d "${TMPDIR:-/tmp}/nota-aur-push.XXXXXX")
trap 'rm -rf "$worktree"' EXIT

export GIT_SSH_COMMAND="ssh -i ${aur_key} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=${known_hosts} -o ConnectTimeout=20"

if ! git clone "$remote" "$worktree/repository"; then
  rm -rf "$worktree/repository"
  git init -b master "$worktree/repository"
  git -C "$worktree/repository" remote add origin "$remote"
fi

cp "$package_dir/PKGBUILD" "$package_dir/.SRCINFO" "$worktree/repository/"
git -C "$worktree/repository" config user.name "Nota Release Bot"
git -C "$worktree/repository" config user.email "github-actions[bot]@users.noreply.github.com"
git -C "$worktree/repository" add PKGBUILD .SRCINFO

if git -C "$worktree/repository" diff --cached --quiet; then
  echo "${package_name}: AUR metadata is already current"
  exit 0
fi

set -a
# shellcheck disable=SC1091
source "$package_dir/PKGBUILD"
set +a
git -C "$worktree/repository" commit -m "Update to ${pkgver}-${pkgrel}"
git -C "$worktree/repository" push origin HEAD:master
