cask "nota-md" do
  version "0.20.1-unstable"
  sha256 arm:   "fcab4c3589f42bca87de75307114be869efb20451828b2a3ae8937b7c52a5d1c",
         intel: "72ce0e40cc238b6b3858ddd2a3bb4a6d20a6be1c5bba5cf4a587bcab705ccdb5"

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
