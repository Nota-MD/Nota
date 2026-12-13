# Flathub packaging

This directory contains the application metadata and a development manifest.
The development manifest builds the local checkout and is not acceptable for a
Flathub submission because it does not yet include offline npm and Cargo
dependency sources.

## Local validation

Install `org.gnome.Platform//49`, `org.gnome.Sdk//49`, the Rust SDK extension and
the Node 22 SDK extension, then run from the repository root:

```sh
flatpak-builder --user --install --force-clean --share=network \
  build-flatpak packaging/flathub/io.github.nota.Nota.yml
flatpak run io.github.nota.Nota
flatpak-builder --run build-flatpak packaging/flathub/io.github.nota.Nota.yml \
  appstreamcli validate /app/share/metainfo/io.github.nota.Nota.metainfo.xml
flatpak-builder --run build-flatpak packaging/flathub/io.github.nota.Nota.yml \
  desktop-file-validate /app/share/applications/io.github.nota.Nota.desktop
```

## Submission conversion

Before opening the Flathub pull request:

1. Replace the `type: dir` source with the stable release Git tag and commit.
2. Generate `node-sources.json` from `package-lock.json`.
3. Generate `cargo-sources.json` from `src-tauri/Cargo.lock`.
4. Add those files to `sources` and remove network from the build.
5. Run `flatpak-builder-lint manifest` and `flatpak-builder-lint repo`.
6. Verify the updater does not try to replace the Flatpak installation.
7. Confirm file dialogs, printing, sound, external links and plugin HTTP access.
8. Replace the provisional release entry with the stable release and date.

Do not submit the development manifest directly.
