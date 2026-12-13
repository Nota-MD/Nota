#!/usr/bin/env bash
# Normalize Tauri's Linux package metadata before validation and publication.
#
# Tauri's RPM writer does not emit changelog or build-host tags, does not mark
# documentation files as documentation, and derives a capitalized filename
# from productName while RPM package names must be lowercase. Its Debian writer
# also derives the changelog directory from productName, which disagrees with
# the package name when productName contains uppercase characters.
#
# This script repacks the generated payload with the system packaging tools so
# the published artifacts satisfy lintian and rpmlint without suppressing
# diagnostics. It never changes application code or bundle contents.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
bundle_dir=${1:?usage: normalize-linux-packages.sh <bundle-directory> <version>}
version=${2:?usage: normalize-linux-packages.sh <bundle-directory> <version>}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

shopt -s globstar nullglob

source_date_epoch=${SOURCE_DATE_EPOCH:-}
if [[ -z "$source_date_epoch" ]]; then
  source_date_epoch=$(git -C "$repo" show -s --format=%ct HEAD 2>/dev/null || true)
fi
if [[ ! "$source_date_epoch" =~ ^[0-9]+$ ]]; then
  echo "package normalization: SOURCE_DATE_EPOCH must be a Unix timestamp" >&2
  exit 2
fi
export SOURCE_DATE_EPOCH=$source_date_epoch
export TZ=UTC

normalize_mtimes() {
  local root=$1
  find "$root" -exec touch -h -d "@$source_date_epoch" {} +
}

normalize_deb() {
  local source=$1
  local package
  local root="$work/deb-root"
  local output

  output="$(dirname "$source")/$(basename "$source")"

  package=$(dpkg-deb -f "$source" Package)
  [[ -n "$package" ]] || {
    echo "package normalization: DEB has no package name: $source" >&2
    return 1
  }

  rm -rf "$root"
  dpkg-deb -R "$source" "$root"

  # Tauri writes changelog.gz beside a directory named after productName.
  # Debian policy requires it below the lowercase package name.
  local product_doc_dir="$root/usr/share/doc/Nota"
  local package_doc_dir="$root/usr/share/doc/$package"
  if [[ -d "$product_doc_dir" ]]; then
    mkdir -p "$package_doc_dir"
    while IFS= read -r -d '' file; do
      local relative=${file#"$product_doc_dir"/}
      install -Dm644 "$file" "$package_doc_dir/$relative"
    done < <(find "$product_doc_dir" -type f -print0)
    rm -rf "$product_doc_dir"
  fi

  if [[ "$version" == *-* ]]; then
    if [[ -f "$package_doc_dir/changelog.gz" ]]; then
      mv "$package_doc_dir/changelog.gz" "$package_doc_dir/changelog.Debian.gz"
    fi
  elif [[ -f "$package_doc_dir/changelog.Debian.gz" ]]; then
    mv "$package_doc_dir/changelog.Debian.gz" "$package_doc_dir/changelog.gz"
  fi

  while IFS= read -r -d '' binary; do
    if file -b "$binary" | grep -q '^ELF'; then
      strip --strip-unneeded "$binary"
    fi
  done < <(find "$root" -type f -perm /111 -print0)

  if [[ -d "$root/usr/share/man" ]]; then
    find "$root/usr/share/man" -type f -regex '.*\.[1-9][a-z]*$' \
      -exec gzip -9n {} \;
  fi

  (
    cd "$root"
    find . -path ./DEBIAN -prune -o -type f -print0 \
      | LC_ALL=C sort -z \
      | xargs -0 md5sum \
      | sed 's#  \./#  #'
  ) >"$root/DEBIAN/md5sums"

  normalize_mtimes "$root"

  dpkg-deb --root-owner-group -Zxz --build "$root" "$work/package.deb" >/dev/null
  rm -f "$source"
  mv "$work/package.deb" "$output"
}

normalize_rpm() {
  local source=$1
  local arch
  local rpm_name
  local rpm_version
  local release=1
  local prerelease
  local root="$work/rpm-root"
  local topdir="$work/rpmbuild"
  local spec="$topdir/SPECS/nota.spec"
  local output_name
  local output
  local package_dir

  arch=$(rpm -qp --qf '%{ARCH}' "$source")
  rpm_name=$(rpm -qp --qf '%{NAME}' "$source")
  case "$arch" in
    i386|i486|i586|i686) arch=i686 ;;
    amd64) arch=x86_64 ;;
    arm64) arch=aarch64 ;;
  esac

  if [[ "$version" == *-* ]]; then
    rpm_version=${version%%-*}
    prerelease=${version#*-}
    release="${prerelease//-/.}.1"
  else
    rpm_version=$version
  fi

  rm -rf "$root" "$topdir"
  mkdir -p "$root" "$topdir"/{BUILD,BUILDROOT,RPMS,SOURCES,SPECS,SRPMS}
  rpm2archive -n "$source" | tar -xf - -C "$root"

  # Release builds are normally stripped before bundling, but debug packages
  # and future toolchain changes can retain symbols. Strip executable ELF
  # payload files so the resulting package is self-contained.
  while IFS= read -r -d '' binary; do
    if file -b "$binary" | grep -q '^ELF'; then
      strip --strip-unneeded "$binary"
    fi
  done < <(find "$root" -type f -perm /111 -print0)
  normalize_mtimes "$root"

  # Documentation and manual pages are installed explicitly so rpmbuild marks
  # them with the documentation file attribute and compresses manual pages.
  rm -rf "$root/usr/share/doc" "$root/usr/share/man"

  {
    cat <<EOF
Name: $rpm_name
Epoch: 0
Version: $rpm_version
Release: $release
Summary: WYSIWYG Markdown editor with Lua extensions
License: BSD-2-Clause
URL: https://nota-md.github.io/
BuildArch: $arch
AutoReqProv: yes
Requires: webkit2gtk4.1
Requires: gtk3
%global debug_package %{nil}
%global use_source_date_epoch_as_buildtime 1
%global clamp_mtime_to_source_date_epoch 1

%description
Nota is a local-first WYSIWYG Markdown editor with Lua extensions.

%prep

%build

%install
rm -rf %{buildroot}
mkdir -p %{buildroot}
cp -a "$root"/. %{buildroot}/
install -Dm644 "$repo/README.md" %{buildroot}%{_docdir}/$rpm_name/README.md
install -Dm644 "$repo/THIRD-PARTY.md" %{buildroot}%{_docdir}/$rpm_name/THIRD-PARTY.md
install -Dm644 "$repo/LICENSE" %{buildroot}%{_docdir}/$rpm_name/LICENSE
install -Dm644 "$repo/packaging/linux/copyright" %{buildroot}%{_docdir}/$rpm_name/copyright
install -Dm644 "$repo/packaging/linux/nota.1" %{buildroot}%{_mandir}/man1/nota.1
install -Dm644 "$repo/packaging/linux/nota-gtk4-dialogs.1" %{buildroot}%{_mandir}/man1/nota-gtk4-dialogs.1
find %{buildroot} -exec touch -h -d "@$source_date_epoch" {} +

%files
%defattr(-,root,root,-)
%dir %{_docdir}/$rpm_name
%doc %{_docdir}/$rpm_name/README.md
%doc %{_docdir}/$rpm_name/THIRD-PARTY.md
%doc %{_docdir}/$rpm_name/LICENSE
%doc %{_docdir}/$rpm_name/copyright
%{_mandir}/man1/nota.1*
%{_mandir}/man1/nota-gtk4-dialogs.1*
EOF

    find "$root" -type f -o -type l | LC_ALL=C sort | while IFS= read -r file; do
      relative=${file#"$root"}
      printf '/%s\n' "${relative#/}"
    done

    printf '\n%%changelog\n'
    sed "s/@VERSION@/0:$rpm_version-$release/" "$repo/packaging/linux/rpm-changelog"
  } >"$spec"

  rpmbuild -bb \
    --define "_topdir $topdir" \
    --define "_buildhost ${NOTA_RPM_BUILD_HOST:-${NOTA_BUILD_HOST:-nota-distribution-build}}" \
    --define "_binary_payload w9.xzdio" \
    "$spec"

  output_name="$rpm_name-$rpm_version-$release.$arch.rpm"
  package_dir=$(dirname "$source")
  output="$package_dir/$output_name"
  rm -f "$source"
  find "$topdir/RPMS" -type f -name '*.rpm' -exec mv {} "$output" \;
  [[ -f "$output" ]] || {
    echo "package normalization: rpmbuild produced no package" >&2
    return 1
  }
}

for package in "$bundle_dir"/**/*.deb; do
  normalize_deb "$package"
done

for package in "$bundle_dir"/**/*.rpm; do
  normalize_rpm "$package"
done
