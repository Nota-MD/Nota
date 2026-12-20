/**
 * 更新器契约：清单、安装类型、固定来源和前端入口必须一起存在。
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    fail++;
    console.log(`  ✘ ${name}`);
    console.log(`      ${e instanceof Error ? e.message : String(e)}`);
  }
}

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

function read(...paragraph: string[]): string {
  return readFileSync(join(...paragraph), "utf8");
}

console.log("\n【更新器契约】");

testCase("应用清单覆盖五种安装包，开发构建走重建命令", () => {
  const manifest = JSON.parse(read("update", "latest.json")) as {
    schema: number;
    channel: string;
    channels: Record<string, {
      version: string;
      release_url: string;
      packages: Record<string, { url: string; sha256: string; file: string }>;
    } | null>;
   };
  const currentVersionLocal = (
    JSON.parse(read("src-tauri", "tauri.conf.json")) as { version: string }
  ).version;
  assertValue(manifest.schema === 2, "schema 不是 2");
  assertValue(manifest.channel === "unstable", "默认清单渠道不是 unstable");
  assertValue("stable" in manifest.channels && "unstable" in manifest.channels, "缺少 stable/unstable 渠道映射");
  const unstable = manifest.channels.unstable;
  assertValue(unstable, "缺少 unstable 清单");
  assertValue(
    unstable.release_url.endsWith(`/v${unstable.version}`),
    `清单版本 ${manifest.version} 与 release_url 不一致；当前包版本为 ${currentVersionLocal}`,
  );
  for (const kind of ["deb", "rpm", "appimage", "exe", "exeinstall"]) {
    assertValue(unstable.packages[`${kind}-x86_64`], `缺少 ${kind}-x86_64`);
  }
  for (const [kind, asset] of Object.entries(unstable.packages)) {
    assertValue(
      asset.url.startsWith("https://github.com/Nota-MD/Nota/releases/download/"),
      `${kind} 指向了非官方地址`,
    );
    assertValue(asset.sha256.length > 0 && asset.file.length > 0, `${kind} 缺少摘要或文件名`);
  }
});

testCase("宿主固定清单地址且不信任前端 URL", () => {
  const source = read("src-tauri", "src", "update.rs");
  assertValue(
    source.includes("UPDATE_MANIFEST_URL") && source.includes("distribution_profile"),
    "编译期清单地址缺失",
  );
  assertValue(source.includes("UPDATE_RELEASE_PREFIX"), "编译期 Release 前缀围栏缺失");
  assertValue(source.includes("Sha256::digest"), "SHA-256 校验缺失");
  const bridge = read("src", "bridge", "ipc.ts");
  assertValue(!bridge.includes('invoke<UpdateStatus>("nota_update_check", { url'), "前端仍可传 URL");
  assertValue(
    source.includes("ReleaseChannel::Stable") && source.includes("ReleaseChannel::Prerelease"),
    "updater does not separate stable and prerelease releases",
  );
  const commands = read("src-tauri", "src", "commands", "update.rs");
  assertValue(
    commands.includes("s.updates.release_channel"),
    "update commands do not read the saved release channel",
  );
});

testCase("macOS 自更新使用带 Ed25519 签名的 app ZIP", () => {
  const manifest = read("tools", "make-update-manifest.mjs");
  const keygen = read("tools", "update-keygen.mjs");
  const signing = read("tools", "update-signing.mjs");
  const workflow = read(".github", "workflows", "release.yml");
  const update = read("src-tauri", "src", "update.rs");
  const signature = read("src-tauri", "src", "update", "signature.rs");
  const macos = read("src-tauri", "src", "update", "macos.rs");
  assertValue(manifest.includes('kind: "macapp"'), "更新清单没有 macOS app 包类型");
  assertValue(manifest.includes("signUpdateBytes"), "更新清单没有给 macOS 包签名");
  assertValue(keygen.includes("NOTA_APP_UPDATE_PRIVATE_KEY"), "缺少更新签名密钥生成器");
  assertValue(signing.includes('"ed25519"'), "更新签名工具不是 Ed25519");
  assertValue(workflow.includes("-mac.zip"), "Release 没有生成 macOS 自更新 ZIP");
  assertValue(
    (workflow.match(/bundles: dmg,app/g) ?? []).length === 2,
    "macOS matrix must bundle dmg and app together; a dmg-only build deletes the .app",
  );
  assertValue(
    workflow.includes("mdutil -a -i off") && workflow.includes("hdiutil detach -force"),
    "macOS packaging does not guard the DMG step against hdiutil eject flakes",
  );
  assertValue(update.includes("InstallKind::MacApp"), "宿主没有 macOS 安装类型");
  assertValue(update.includes("signature::verify"), "宿主安装前没有验证更新签名");
  assertValue(signature.includes("verify_strict"), "Ed25519 验证没有走严格模式");
  assertValue(macos.includes("AppTranslocation"), "macOS 安装器没有拒绝 App Translocation");
  assertValue(macos.includes("ditto"), "macOS 更新包没有使用 ditto 解包");
  assertValue(macos.includes("open -n -W"), "macOS 更新器没有等待新版本启动确认");
});

testCase("应用更新可终止，并在安装后自动重启", () => {
  const source = read("src-tauri", "src", "update.rs");
  const commands = read("src-tauri", "src", "commands", "update.rs");
  const bridge = read("src", "bridge", "ipc.ts");
  const pane = read("src", "ui", "SoftwareUpdatePane.tsx");
  const quitGuard = read("src", "ui", "useQuitGuard.ts");
  const remote = read("src-tauri", "src", "remote.rs");
  assertValue(remote.includes("fetch_with_progress_cancellable"), "下载循环没有取消检查");
  assertValue(commands.includes("nota_update_cancel"), "缺少取消命令");
  assertValue(bridge.includes('cancel: () => invoke<void>("nota_update_cancel")'), "前端取消桥缺失");
  assertValue(pane.includes('t("Cancel Download")'), "更新页没有终止下载按钮");
  assertValue(
    pane.includes("api.window.requestUpdateInstall()"),
    "the update does not enter the editor-owned install path",
  );
  assertValue(
    quitGuard.includes("await api.update.install()") &&
      quitGuard.includes("await confirmUnsaved("),
    "the editor does not confirm unsaved content before installing",
  );
  assertValue(quitGuard.includes("await api.window.quit()"), "the editor does not quit after installing");
  assertValue(!pane.includes("getCurrentWindow().close()"), "安装后仍只关闭主窗口");
  assertValue(source.includes("ShellExecuteW"), "Windows 安装器没有走原生 ShellExecuteW");
  assertValue(source.includes('"/P /UPDATE /R"'), "Windows 安装器没有用被动进度、覆盖和重启参数");
  assertValue(source.includes("while kill -0"), "Linux 包更新没有等待旧进程退出");
  assertValue(source.includes("nohup"), "Linux 包更新没有重新启动应用");
});

testCase("安装完成后的自动关闭拥有窗口 ACL 权限", () => {
  const capabilities = JSON.parse(read("src-tauri/capabilities/default.json")) as {
    permissions: string[];
  };
  assertValue(
    capabilities.permissions.includes("core:window:allow-close"),
    "缺少 core:window:allow-close，更新后会停在重启步骤",
  );
});

testCase("插件清单声明更新源且复用现有包校验", () => {
  const manifest = read("src-tauri", "src", "plugin", "manifest.rs");
  const updater = read("src-tauri", "src", "plugin", "updater.rs");
  assertValue(manifest.includes("pub struct UpdateSpec"), "插件清单没有 [update] 结构");
  assertValue(updater.includes("latest.json") || updater.includes("UpdateRepository"), "插件仓库解析缺失");
  assertValue(updater.includes("Sha256::digest"), "插件包 SHA-256 缺失");
  assertValue(updater.includes("host.install_2"), "插件更新没有复用原子安装流程");
  assertValue(updater.includes("source.signer"), "缺少签名者连续性检查");
});

testCase("主题没有接入自动更新命令", () => {
  const bridge = read("src", "bridge", "ipc.ts");
  const themeStart = bridge.indexOf("theme: {");
  const themeEnd = bridge.indexOf("uiStyle: {", themeStart);
  assertValue(themeStart >= 0 && themeEnd > themeStart, "找不到主题 API 段");
  assertValue(!bridge.slice(themeStart, themeEnd).includes("update"), "主题 API 出现了更新入口");
});

testCase("Release 资产按平台分组，latest.json 最后上传", () => {
  const workflow = read(".github", "workflows", "release.yml");
  const order = read("tools", "order-release-assets.sh");
  const normalizer = read("tools", "normalize-linux-packages.sh");
  assertValue(workflow.includes("order-release-assets.sh"), "Release 工作流没有调用排序脚本");
  const win = order.indexOf('upload_group "${win_x64[@]}"');
  const linux = order.indexOf('upload_group "${linux_x64[@]}"');
  const winArm = order.indexOf('upload_group "${win_arm64[@]}"');
  const linuxArm = order.indexOf('upload_group "${linux_arm64[@]}"');
  const latest = order.lastIndexOf('upload_group "$dir/latest.json"');
  assertValue(win >= 0 && win < linux && linux < winArm && winArm < linuxArm && linuxArm < latest, "平台上传顺序不正确");
  assertValue(order.includes('gh release view "$tag"'), "草稿 Release 没有通过 gh 解析 id");
  assertValue(
    workflow.includes("cancel-in-progress: true") &&
      workflow.includes("group: release-${{ github.ref_name }}"),
    "release runs are not serialized per tag, so a re-pushed tag can upload twice",
  );
  assertValue(
    order.includes("--clobber"),
    "release asset re-upload does not replace same-name assets, so a retry fails",
  );
  assertValue(order.includes('releases/$release_id'), "草稿 Release 资源没有使用数字 id 查询");
  assertValue(!order.includes('releases/tags/$tag'), "草稿 Release 仍在调用会返回 404 的 tags 接口");
  assertValue(
    workflow.includes("find dist -type f ! -name SHA256SUMS.txt"),
    "校验清单仍包含自身",
  );
  assertValue(
    workflow.includes('"$(basename "$file")"'),
    "校验清单仍使用 CI 内部的目录路径，下载后无法直接校验",
  );
  assertValue(workflow.includes("package-lint:"), "the release workflow lacks Linux package validation");
  assertValue(
    workflow.includes("lintian --fail-on error,warning"),
    "lintian does not block publication on warnings",
  );
  assertValue(
    workflow.includes('docker exec "$rpm_lint_container" rpmlint'),
    "the release workflow does not run rpmlint",
  );
  assertValue(
    workflow.includes("needs: package-lint"),
    "checksums do not depend on Linux package validation",
  );
  assertValue(
    workflow.includes("## Package metadata validation") &&
      workflow.includes("gh release edit"),
    "validated tool versions are not written to the Release notes",
  );
  assertValue(
    order.includes("package-lint-report.txt"),
    "the package validation report is not published",
  );
  assertValue(
    workflow.includes("fedora:44") && workflow.includes("rpmlint"),
    "RPM linting does not run under Fedora's packaging policy",
  );
  assertValue(
    normalizer.includes("changelog.Debian.gz"),
    "the DEB normalizer does not use Debian's changelog filename",
  );
  assertValue(
    normalizer.includes("rpm2archive -n"),
    "the RPM normalizer is not portable to Ubuntu build hosts",
  );
  const aur = read(".github", "workflows", "aur.yml");
  assertValue(
    aur.includes("startsWith(github.event.release.tag_name, 'v')"),
    "the AUR workflow still runs for non-version placeholder releases",
  );
  const verify = read(".github", "workflows", "verify.yml");
  assertValue(
    verify.includes("repository: Nota-MD/Nota-plugins") &&
      verify.includes("ref: main"),
    "cross-repository metadata checkout can fall back to the stale default branch",
  );
});

if (fail > 0) {
  console.error(`\n${fail} 项失败`);
  process.exitCode = 1;
} else {
  console.log(`\n${pass} passed, 0 failed`);
}
