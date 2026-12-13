# Homebrew packaging

The Homebrew token `nota` is already occupied by another product, so the
official Cask token for this project is `nota-md`.

## Development tap

Create a `homebrew-nota` tap, place this Cask under `Casks/`, and test:

```sh
brew audit --cask --new Casks/nota-md.rb
brew style Casks/nota-md.rb
brew install --cask ./Casks/nota-md.rb
brew uninstall --cask nota-md
```

The checked-in Cask targets the current unstable release. Before the first
stable release:

1. update `version`;
2. replace both SHA-256 values from `SHA256SUMS.txt`;
3. verify the installed bundle identifier is `io.github.nota.Nota`;
4. repeat audit, install, launch and uninstall tests;
5. submit the stable Cask to `Homebrew/homebrew-cask`.

The macOS packages must preferably be Developer ID signed and notarized before
the upstream submission. `auto_updates true` is retained because Nota has its
own updater; Homebrew and the in-app updater must not be allowed to race.
