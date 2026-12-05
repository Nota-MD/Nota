cask "nota-md" do
  version "0.20.0-unstable"
  sha256 arm:   "7ebcdc11420799e7097dd3937d7959af0c7aa02d198264c4bea5584630f19a50",
         intel: "c0512df6f8eff4461e37cc1b1f1e7c777473a2b39fa3d6034843df91b68929ce"

  on_arm do
    url "https://github.com/Nota-MD/Nota/releases/download/v#{version}/Nota_#{version}_aarch64.dmg"
  end
  on_intel do
    url "https://github.com/Nota-MD/Nota/releases/download/v#{version}/Nota_#{version}_x64.dmg"
  end

  name "Nota"
  desc "Local-first WYSIWYG Markdown editor with Lua extensions"
  homepage "https://nota-md.github.io/"

  livecheck do
    skip "Use the first stable release before submitting the Cask upstream"
  end

  auto_updates true
  depends_on macos: ">= :catalina"

  app "Nota.app"

  caveats <<~EOS
    Current Nota macOS packages are unsigned and not notarized.
    Verify SHA256SUMS.txt before bypassing Gatekeeper for a test build.
  EOS

  zap trash: [
    "~/Library/Application Support/io.github.nota.Nota",
    "~/Library/Caches/io.github.nota.Nota",
    "~/Library/Logs/Nota",
    "~/Library/Preferences/io.github.nota.Nota.plist",
    "~/Library/Saved Application State/io.github.nota.Nota.savedState",
    "~/Library/WebKit/io.github.nota.Nota",
  ]
end
