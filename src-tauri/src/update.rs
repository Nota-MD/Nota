use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{NotaError, Result};
use crate::remote;
use crate::settings::updates::ReleaseChannel;

mod macos;
mod signature;

const MANIFEST_LIMIT: u64 = 1024 * 1024;
const PACKAGE_LIMIT: u64 = 256 * 1024 * 1024;
const MANIFEST_TIMEOUT: Duration = Duration::from_secs(30);
const PACKAGE_TIMEOUT: Duration = Duration::from_secs(600);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallKind {
    Dev,
    Deb,
    Rpm,
    AppImage,
    Exe,
    #[serde(rename = "exeinstall")]
    ExeInstall,
    #[serde(rename = "macapp")]
    MacApp,
}

impl InstallKind {
    pub fn id(self) -> &'static str {
        match self {
            Self::Dev => "dev",
            Self::Deb => "deb",
            Self::Rpm => "rpm",
            Self::AppImage => "appimage",
            Self::Exe => "exe",
            Self::ExeInstall => "exeinstall",
            Self::MacApp => "macapp",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallBlocker {
    DevBuild,
    MissingPackage,
    MoveToApplications,
    MissingSigningKey,
    MissingSignature,
}

#[derive(Debug, Clone, Deserialize)]
struct ChannelManifest {
    version: String,
    release_url: String,
    notes: String,
    packages: BTreeMap<String, ReleaseAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct UpdateEnvelope {
    schema: u32,
    channels: BTreeMap<String, Option<ChannelManifest>>,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubRelease {
    tag_name: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Clone, Deserialize)]
struct ReleaseAsset {
    url: String,
    sha256: String,
    file: String,
    #[serde(default)]
    signature: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub current_version: String,
    pub latest_version: String,
    pub package_kind: InstallKind,
    pub available: bool,
    pub can_install: bool,
    pub install_blocker: Option<InstallBlocker>,
    pub release_url: String,
    pub notes: String,
    pub asset_name: Option<String>,
    pub install_command: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub message: String,
    pub restart_required: bool,
    pub delegated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub phase: String,
    pub downloaded: u64,
    pub total: Option<u64>,
}

pub fn current_install_kind() -> InstallKind {
    if let Ok(value_2) = std::env::var("NOTA_PACKAGE_KIND") {
        if let Some(kind_line) = match value_2.to_ascii_lowercase().as_str() {
            "deb" => Some(InstallKind::Deb),
            "rpm" => Some(InstallKind::Rpm),
            "appimage" => Some(InstallKind::AppImage),
            "exe" => Some(InstallKind::Exe),
            "exeinstall" => Some(InstallKind::ExeInstall),
            "macapp" => Some(InstallKind::MacApp),
            "dev" => Some(InstallKind::Dev),
            _ => None,
        } {
            return kind_line;
        }
    }
    cfg!(debug_assertions)
        .then_some(InstallKind::Dev)
        .or_else(|| {
            std::env::var_os("APPIMAGE")
                .filter(|value_2| !value_2.is_empty())
                .map(|_| InstallKind::AppImage)
        })
        .unwrap_or_else(platform_install_kind)
}

#[cfg(any(target_os = "windows", test))]
fn is_portable_executable_name(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    let name = name.to_ascii_lowercase();
    name.ends_with(".exe") && (name.contains("-portable.exe") || name.contains("_portable.exe"))
}

fn platform_install_kind() -> InstallKind {
    #[cfg(target_os = "windows")]
    {
        if let Ok(exe) = std::env::current_exe() {
            let has_portable_marker = exe.parent().is_some_and(|directory_2| {
                directory_2
                    .join(format!(
                        "{}-portable.marker",
                        crate::distribution_profile::BINARY_NAME
                    ))
                    .is_file()
            });
            if has_portable_marker || is_portable_executable_name(&exe) {
                return InstallKind::Exe;
            }
            if exe
                .to_string_lossy()
                .contains(&format!("target{}", std::path::MAIN_SEPARATOR))
            {
                return InstallKind::Dev;
            }
        }
        InstallKind::ExeInstall
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(exe) = std::env::current_exe() {
            if exe
                .to_string_lossy()
                .contains(&format!("target{}", std::path::MAIN_SEPARATOR))
            {
                return InstallKind::Dev;
            }
        }
        for package in [
            crate::distribution_profile::PACKAGE_NAME,
            crate::distribution_profile::BINARY_NAME,
        ] {
            if name_zero_success_work("dpkg-query", &["-W", package]) {
                return InstallKind::Deb;
            }
            if name_zero_success_work("rpm", &["-q", package]) {
                return InstallKind::Rpm;
            }
        }
        let emit_line_half = fs::read_to_string("/etc/os-release")
            .unwrap_or_default()
            .to_ascii_lowercase();
        if emit_line_half.contains("debian") || emit_line_half.contains("ubuntu") {
            InstallKind::Deb
        } else if emit_line_half.contains("fedora")
            || emit_line_half.contains("rhel")
            || emit_line_half.contains("centos")
            || emit_line_half.contains("suse")
        {
            InstallKind::Rpm
        } else {
            InstallKind::Dev
        }
    }
    #[cfg(target_os = "macos")]
    return macos::platform_install_kind();
    #[cfg(not(any(
        target_os = "windows",
        target_os = "linux",
        target_os = "macos"
    )))]
    {
        InstallKind::Dev
    }
}

#[cfg(target_os = "linux")]
fn name_zero_success_work(program_2: &str, args_2: &[&str]) -> bool {
    crate::proc::background_command(program_2)
        .args(args_2)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status_2| status_2.success())
}

pub fn check(replacements: &str, channel: ReleaseChannel) -> Result<UpdateStatus> {
    let manifest_2 = get_manifest(replacements, channel)?;
    validate_channel_manifest(&manifest_2)?;
    let kind_line = current_install_kind();
    let package = select_package(&manifest_2, kind_line);
    let current_2 = env!("CARGO_PKG_VERSION");
    let has_new_version = version_greater(&manifest_2.version, current_2);
    let character_produce_name = package.map(|p| p.file.clone());
    let install_blocker = if !has_new_version {
        None
    } else if kind_line == InstallKind::Dev {
        Some(InstallBlocker::DevBuild)
    } else if package.is_none() {
        Some(InstallBlocker::MissingPackage)
    } else if kind_line == InstallKind::MacApp && !macos::current_app_ready() {
        Some(InstallBlocker::MoveToApplications)
    } else if kind_line == InstallKind::MacApp && !signature::configured() {
        Some(InstallBlocker::MissingSigningKey)
    } else if kind_line == InstallKind::MacApp
        && package.and_then(|asset| asset.signature.as_ref()).is_none()
    {
        Some(InstallBlocker::MissingSignature)
    } else {
        None
    };
    Ok(UpdateStatus {
        current_version: current_2.to_string(),
        latest_version: manifest_2.version,
        package_kind: kind_line,
        available: has_new_version,
        can_install: install_blocker.is_none(),
        install_blocker,
        release_url: normalize_release_page_url(&manifest_2.release_url),
        notes: manifest_2.notes,
        asset_name: character_produce_name,
        install_command: by_install_name_zero_say_name(kind_line),
    })
}

pub fn install(
    replacements: &str,
    channel: ReleaseChannel,
    enter_read: impl FnMut(DownloadProgress),
    cancelled: impl Fn() -> bool,
) -> Result<InstallResult> {
    if cancelled() {
        return Err(NotaError::other("Update download was cancelled"));
    }
    let manifest_2 = get_manifest(replacements, channel)?;
    if cancelled() {
        return Err(NotaError::other("Update download was cancelled"));
    }
    validate_channel_manifest(&manifest_2)?;
    let kind_line = current_install_kind();
    if kind_line == InstallKind::Dev {
        return Err(NotaError::other(format!(
            "Development builds do not install updates automatically. Run: {MAIN_DEV_UPDATE_COMMAND}"
        )));
    }
    if !version_greater(&manifest_2.version, env!("CARGO_PKG_VERSION")) {
        return Err(NotaError::other("Nota is already up to date"));
    }
    let package = select_package(&manifest_2, kind_line).ok_or_else(|| {
        NotaError::other(format!(
            "The update manifest has no package for {}",
            kind_line.id()
        ))
    })?;
    if !is_official_download_url(&package.url) {
        return Err(NotaError::other(
            "The update package is not hosted on the official Nota release",
        ));
    }
    if kind_line == InstallKind::MacApp {
        macos::preflight()?;
    }
    only_line(
        kind_line,
        package,
        &manifest_2.version,
        replacements,
        enter_read,
        cancelled,
    )
}

fn validate_channel_manifest(manifest_2: &ChannelManifest) -> Result<()> {
    if !is_version_string(&manifest_2.version) {
        return Err(NotaError::other(
            "The update manifest contains an invalid version",
        ));
    }
    Ok(())
}

fn is_version_string(version: &str) -> bool {
    let version = version.trim_start_matches('v');
    !version.is_empty()
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'))
}

fn is_versioned_release_tag(tag: &str) -> bool {
    tag.strip_prefix('v')
        .and_then(|version| version.chars().next())
        .is_some_and(|first| first.is_ascii_digit())
}

fn release_is_eligible(release: &GithubRelease, channel: ReleaseChannel) -> bool {
    !release.draft
        && is_versioned_release_tag(&release.tag_name)
        && match channel {
            ReleaseChannel::Stable => !release.prerelease,
            ReleaseChannel::Prerelease => release.prerelease,
        }
        && release
            .assets
            .iter()
            .any(|asset| asset.name == "latest.json")
}

fn get_manifest(replacements: &str, channel: ReleaseChannel) -> Result<ChannelManifest> {
    let manifest_url = crate::distribution_profile::UPDATE_MANIFEST_URL.ok_or_else(|| {
        NotaError::other("This Nota distribution does not provide an update manifest")
    })?;
    let bytes = get_network(manifest_url, replacements, MANIFEST_LIMIT, MANIFEST_TIMEOUT)?;
    let releases: Vec<GithubRelease> = serde_json::from_slice(&bytes)
        .map_err(|e| NotaError::other(format!("Could not parse the update release index: {e}")))?;
    let release = releases
        .into_iter()
        .find(|release| release_is_eligible(release, channel))
        .ok_or_else(|| {
            let name = match channel {
                ReleaseChannel::Stable => "stable",
                ReleaseChannel::Prerelease => "prerelease",
            };
            NotaError::other(format!("No {name} Nota release is available"))
        })?;
    let manifest_asset = release
        .assets
        .iter()
        .find(|asset| asset.name == "latest.json")
        .ok_or_else(|| NotaError::other("The selected Nota release has no update manifest"))?;
    let manifest_bytes = get_network(
        &manifest_asset.browser_download_url,
        replacements,
        MANIFEST_LIMIT,
        MANIFEST_TIMEOUT,
    )?;
    let envelope: UpdateEnvelope = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| NotaError::other(format!("Could not parse the update manifest: {e}")))?;
    if envelope.schema != 2 {
        return Err(NotaError::other(format!(
            "Unsupported update manifest version: {}",
            envelope.schema
        )));
    }
    let channel_name = match channel {
        ReleaseChannel::Stable => "stable",
        ReleaseChannel::Prerelease => "unstable",
    };
    envelope
        .channels
        .get(channel_name)
        .and_then(Clone::clone)
        .ok_or_else(|| {
            NotaError::other(format!("The update manifest has no {channel_name} channel"))
        })
}

fn get_network(
    address_2: &str,
    replacements: &str,
    fetch_limit: u64,
    overflow_is: Duration,
) -> Result<Vec<u8>> {
    remote::fetch(address_2, replacements, fetch_limit, overflow_is)
}

fn select_package<'a>(
    manifest_2: &'a ChannelManifest,
    kind_line: InstallKind,
) -> Option<&'a ReleaseAsset> {
    manifest_2.packages.get(kind_line.id()).or_else(|| {
        let add_construct = std::env::consts::ARCH;
        manifest_2
            .packages
            .get(&format!("{}-{add_construct}", kind_line.id()))
    })
}

fn only_line<F>(
    kind_line: InstallKind,
    package: &ReleaseAsset,
    target_version: &str,
    replacements: &str,
    mut enter_read: impl FnMut(DownloadProgress),
    cancelled: F,
) -> Result<InstallResult>
where
    F: Fn() -> bool,
{
    let file_3 = download_to_temp(
        package,
        kind_line,
        replacements,
        &mut enter_read,
        &cancelled,
    )?;
    if cancelled() {
        let _ = fs::remove_file(&file_3);
        return Err(NotaError::other("The update download was cancelled"));
    }
    enter_read(DownloadProgress {
        phase: "installing".to_string(),
        downloaded: fs::metadata(&file_3).map(|m| m.len()).unwrap_or(0),
        total: fs::metadata(&file_3).ok().map(|m| m.len()),
    });
    match kind_line {
        InstallKind::Deb => {
            by_schedule_deb_by_install(&file_3)?;
            Ok(InstallResult {
                message: "The update is ready. Nota will install it and restart after the current process exits.".to_string(),
                restart_required: true,
                delegated: false,
            })
        }
        InstallKind::Rpm => {
            by_schedule_rpm_by_install(&file_3)?;
            Ok(InstallResult {
                message: "The update is ready. Nota will install it and restart after the current process exits.".to_string(),
                restart_required: true,
                delegated: false,
            })
        }
        InstallKind::AppImage => {
            replace_appimage_after_exit(&file_3)?;
            Ok(InstallResult {
                message: "The update has been downloaded. Nota will replace the current build and restart after exit.".to_string(),
                restart_required: true,
                delegated: false,
            })
        }
        InstallKind::ExeInstall => {
            start_dynamic_windows_by_install_start(&file_3)?;
            Ok(InstallResult {
                message:
                    "The installer has started. Nota will exit and restart after installation."
                        .to_string(),
                restart_required: true,
                delegated: false,
            })
        }
        InstallKind::Exe => {
            replace_portable_update_after_exit(&file_3)?;
            Ok(InstallResult {
                message: "The portable update has been downloaded. Nota will replace the current build and restart after exit.".to_string(),
                restart_required: true,
                delegated: false,
            })
        }
        InstallKind::MacApp => {
            macos::install_after_exit(&file_3, target_version)?;
            Ok(InstallResult {
                message: "The update has been downloaded. Nota will replace the application bundle and restart after exit.".to_string(),
                restart_required: true,
                delegated: false,
            })
        }
        InstallKind::Dev => unreachable!("The development build stopped before downloading"),
    }
}

const MAIN_DEV_UPDATE_COMMAND: &str =
    "git pull --ff-only && npm ci && npm run build && cd src-tauri && cargo build --release";

fn download_to_temp<F>(
    package: &ReleaseAsset,
    kind_line: InstallKind,
    replacements: &str,
    enter_read: &mut impl FnMut(DownloadProgress),
    cancelled: &F,
) -> Result<PathBuf>
where
    F: Fn() -> bool,
{
    if !is_official_download_url(&package.url) {
        return Err(NotaError::other(
            "The update package is not hosted on the official Nota release",
        ));
    }
    let mut last_reported_download = 0_u64;
    let bytes = remote::fetch_with_progress_cancellable(
        &package.url,
        replacements,
        PACKAGE_LIMIT,
        PACKAGE_TIMEOUT,
        || cancelled(),
        |download_2, total_length| {
            if should_report_progress(download_2, last_reported_download, total_length) {
                last_reported_download = download_2;
                enter_read(DownloadProgress {
                    phase: "downloading".to_string(),
                    downloaded: download_2,
                    total: total_length,
                });
            }
        },
    )?;
    let summary = format!("{:x}", Sha256::digest(&bytes));
    if summary != package.sha256.to_ascii_lowercase() {
        return Err(NotaError::other(format!(
            "Update package verification failed: expected {}, received {summary}",
            package.sha256
        )));
    }
    if kind_line == InstallKind::MacApp {
        signature::verify(&bytes, package.signature.as_deref())?;
    }
    let directory_2 = std::env::temp_dir().join("nota-update");
    fs::create_dir_all(&directory_2).map_err(|e| {
        NotaError::other(format!(
            "Could not create the update temporary directory: {e}"
        ))
    })?;
    let file_3 = directory_2.join(safe_filename(&package.file));
    fs::write(&file_3, bytes)
        .map_err(|e| NotaError::other(format!("Could not write the update package: {e}")))?;
    Ok(file_3)
}

fn should_report_progress(now: u64, previous: u64, total_length: Option<u64>) -> bool {
    if now == 0 || previous == 0 {
        return true;
    }
    match total_length.filter(|total| *total > 0) {
        Some(total) => now.saturating_mul(100) / total != previous.saturating_mul(100) / total,
        None => now.saturating_sub(previous) >= 512 * 1024,
    }
}

fn safe_filename(name: &str) -> String {
    let name = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("nota-update.pkg");
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || ".-_".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect()
}

#[cfg(target_os = "linux")]
fn by_schedule_deb_by_install(file_3: &Path) -> Result<()> {
    by_schedule_linux_package_by_install("pkexec apt-get install -y \"$2\"", file_3)
}

#[cfg(not(target_os = "linux"))]
fn by_schedule_deb_by_install(_file: &Path) -> Result<()> {
    Err(NotaError::other(
        "Debian packages can only be installed on Linux",
    ))
}

#[cfg(target_os = "linux")]
fn by_schedule_rpm_by_install(file_3: &Path) -> Result<()> {
    let an_install = "if command -v dnf >/dev/null 2>&1; then \
                pkexec dnf install -y \"$2\"; \
                elif command -v zypper >/dev/null 2>&1; then \
                pkexec zypper --non-interactive install \"$2\"; \
                else pkexec rpm -Uvh --replacepkgs \"$2\"; fi";
    by_schedule_linux_package_by_install(an_install, file_3)
}

#[cfg(not(target_os = "linux"))]
fn by_schedule_rpm_by_install(_file: &Path) -> Result<()> {
    Err(NotaError::other(
        "RPM packages can only be installed on Linux",
    ))
}

#[cfg(target_os = "linux")]
fn by_schedule_linux_package_by_install(an_install_action: &str, file_3: &Path) -> Result<()> {
    let exe = std::env::current_exe()
        .map_err(|e| NotaError::other(format!("Could not locate the current executable: {e}")))?;
    let call_current = format!(
        "while kill -0 \"$1\" 2>/dev/null; do sleep 1; done; \
         {an_install_action} >>\"$4\" 2>&1 && \
         nohup \"$3\" >>\"$4\" 2>&1 &"
    );
    let date_only = std::env::temp_dir().join("nota-update-install.log");
    crate::proc::background_command("sh")
        .args(["-c", &call_current, "nota-update"])
        .arg(std::process::id().to_string())
        .arg(file_3)
        .arg(exe)
        .arg(date_only)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| NotaError::other(format!("Could not start the update installer: {e}")))
}

fn replace_appimage_after_exit(new_file: &Path) -> Result<()> {
    let current_2 = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .ok_or_else(|| {
            NotaError::other("APPIMAGE is not set, so the current AppImage cannot be replaced")
        })?;
    let call_current = "while kill -0 \"$1\" 2>/dev/null; do sleep 1; done; \
                mv -f \"$3\" \"$2\" && chmod +x \"$2\" && \
                nohup \"$2\" >/tmp/nota-update-restart.log 2>&1 &";
    let mut command = crate::proc::background_command("sh");
    command
        .args(["-c", call_current, "nota-update"])
        .arg(std::process::id().to_string())
        .arg(&current_2)
        .arg(new_file)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    crate::proc::spawn_retrying(&mut command)
        .map(|_| ())
        .map_err(|e| {
            NotaError::other(format!(
                "Could not start the AppImage replacement process: {e}"
            ))
        })
}

#[cfg(target_os = "windows")]
fn start_dynamic_windows_by_install_start(file_3: &Path) -> Result<()> {
    use std::ffi::c_void;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOW;

    fn wide(value: &std::ffi::OsStr) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;

        value.encode_wide().chain(std::iter::once(0)).collect()
    }

    let verb = wide(std::ffi::OsStr::new("open"));
    let installer = wide(file_3.as_os_str());
    let parameters = wide(std::ffi::OsStr::new("/P /UPDATE /R"));
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut::<c_void>() as _,
            verb.as_ptr(),
            installer.as_ptr(),
            parameters.as_ptr(),
            std::ptr::null(),
            SW_SHOW,
        )
    };
    if result as isize <= 32 {
        return Err(NotaError::other(format!(
            "Could not start the Windows installer (ShellExecuteW returned {})",
            result as isize
        )));
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn start_dynamic_windows_by_install_start(_file_2: &Path) -> Result<()> {
    Err(NotaError::other(
        "The Windows installer can only run on Windows",
    ))
}

#[cfg(target_os = "windows")]
fn replace_portable_update_after_exit(file_3: &Path) -> Result<()> {
    start_portable_update_script(file_3)
}

#[cfg(not(target_os = "windows"))]
fn replace_portable_update_after_exit(_file_2: &Path) -> Result<()> {
    Err(NotaError::other(
        "The Windows portable update can only run on Windows",
    ))
}

#[cfg(target_os = "windows")]
fn start_portable_update_script(file_3: &Path) -> Result<()> {
    let exe = std::env::current_exe()
        .map_err(|e| NotaError::other(format!("Could not locate the current executable: {e}")))?;
    let update_script_path = std::env::temp_dir().join("nota-apply-update.ps1");
    let call_current = format!(
        "$p={}; Wait-Process -Id $p -ErrorAction SilentlyContinue; \
         $s='{}'; $d='{}'; \
         if ($s -match '\\.zip$') {{ \
           $t=Join-Path $env:TEMP 'nota-update-extract'; \
           Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue; \
           Expand-Archive -LiteralPath $s -DestinationPath $t -Force; \
           $r=Get-ChildItem $t -Recurse -Filter 'nota.exe' | Select-Object -First 1; \
           if (-not $r) {{ throw 'portable package does not contain nota.exe' }}; \
           Copy-Item -Path (Join-Path $r.DirectoryName '*') -Destination (Split-Path $d) -Recurse -Force; \
         }} else {{ Move-Item -LiteralPath $s -Destination $d -Force }}; \
         Start-Process -FilePath '{}'",
        std::process::id(),
        ps(file_3),
        ps(&exe),
        ps(&exe),
    );
    fs::write(&update_script_path, call_current)
        .map_err(|e| NotaError::other(format!("Could not write the update script: {e}")))?;
    let mut command = crate::proc::background_command("powershell");
    command
        .args([
            "-NoProfile",
            "-WindowStyle",
            "Hidden",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(update_script_path)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    crate::proc::spawn_retrying(&mut command)
        .map(|_| ())
        .map_err(|e| NotaError::other(format!("Could not start the Windows update script: {e}")))
}

#[cfg(target_os = "windows")]
fn ps(path_3: &Path) -> String {
    path_3.to_string_lossy().replace('\'', "''")
}

fn by_install_name_zero_say_name(kind_line: InstallKind) -> String {
    match kind_line {
        InstallKind::Deb => "pkexec apt-get install -y <downloaded .deb>".to_string(),
        InstallKind::Rpm => "pkexec dnf install -y <downloaded .rpm>".to_string(),
        InstallKind::AppImage => "Replace the current AppImage after exit and restart".to_string(),
        InstallKind::Exe => "Replace the portable executable after exit and restart".to_string(),
        InstallKind::ExeInstall => {
            "Run the NSIS installer with /UPDATE to replace the build and restart".to_string()
        }
        InstallKind::MacApp => {
            "Replace the signed macOS application bundle after exit and restart".to_string()
        }
        InstallKind::Dev => MAIN_DEV_UPDATE_COMMAND.to_string(),
    }
}

fn is_official_download_url(address_2: &str) -> bool {
    crate::distribution_profile::UPDATE_RELEASE_PREFIX
        .is_some_and(|prefix| address_2.starts_with(prefix))
}

fn normalize_release_page_url(address_2: &str) -> String {
    if crate::distribution_profile::UPDATE_RELEASE_PAGE
        .is_some_and(|page| address_2.starts_with(page))
    {
        address_2.to_string()
    } else {
        crate::distribution_profile::UPDATE_RELEASE_PAGE
            .unwrap_or("https://github.com/Nota-MD/Nota/releases")
            .to_string()
    }
}

pub fn version_greater(candidate: &str, current: &str) -> bool {
    let (candidate_core, candidate_prerelease) = parse_version(candidate);
    let (current_core, current_prerelease) = parse_version(current);
    if candidate_core != current_core {
        return candidate_core > current_core;
    }
    match (
        candidate_prerelease.is_empty(),
        current_prerelease.is_empty(),
    ) {
        (true, true) => false,
        (true, false) => true,
        (false, true) => false,
        (false, false) => prerelease_is_greater(&candidate_prerelease, &current_prerelease),
    }
}

fn parse_version(version: &str) -> ([u64; 3], Vec<String>) {
    let version = version.trim_start_matches('v');
    let (core, prerelease) = version.split_once('-').unwrap_or((version, ""));
    let mut data = [0; 3];
    for (i, segment) in core.split('.').take(3).enumerate() {
        data[i] = segment.parse().unwrap_or(0);
    }
    (
        data,
        prerelease
            .split('.')
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect(),
    )
}

fn prerelease_is_greater(candidate: &[String], current: &[String]) -> bool {
    for (left, right) in candidate.iter().zip(current) {
        let (left_number, right_number) = (left.parse::<u64>().ok(), right.parse::<u64>().ok());
        let compare = match (left_number, right_number) {
            (Some(left), Some(right)) => left.cmp(&right),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => left.cmp(right),
        };
        if compare != std::cmp::Ordering::Equal {
            return compare == std::cmp::Ordering::Greater;
        }
    }
    candidate.len() > current.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(version_greater("0.8.0-beta", "0.7.0-beta"));
        assert!(version_greater("0.7.0-beta.1", "0.7.0-beta"));
        assert!(version_greater("0.7.0", "0.7.0-beta.9"));
        assert!(!version_greater("0.7.0-beta", "0.7.0-beta"));
        assert!(!version_greater("0.6.9", "0.7.0-beta"));
    }

    fn release(tag_name: &str, prerelease: bool, manifest: bool) -> GithubRelease {
        GithubRelease {
            tag_name: tag_name.to_string(),
            prerelease,
            draft: false,
            assets: if manifest {
                vec![GithubAsset {
                    name: "latest.json".to_string(),
                    browser_download_url: "https://example.com/latest.json".to_string(),
                }]
            } else {
                vec![]
            },
        }
    }

    #[test]
    fn only_versioned_releases_with_manifests_are_update_sources() {
        assert!(release_is_eligible(
            &release("v0.20.11", false, true),
            ReleaseChannel::Stable
        ));
        assert!(!release_is_eligible(
            &release("nota-core-electron-probe", true, false),
            ReleaseChannel::Prerelease
        ));
        assert!(!release_is_eligible(
            &release("v0.20.12-unstable", true, false),
            ReleaseChannel::Prerelease
        ));
        assert!(!release_is_eligible(
            &release("v0.20.12-unstable", true, true),
            ReleaseChannel::Stable
        ));
    }

    #[test]
    fn validates_release_download_urls() {
        assert!(is_official_download_url(
            "https://github.com/Nota-MD/Nota/releases/download/v0.7.0-beta/a.deb"
        ));
        assert!(!is_official_download_url("https://example.com/a.deb"));
        assert!(!is_official_download_url(
            "https://github.com/other/Nota/releases/download/x/a"
        ));
    }

    #[test]
    fn safe_filename_strips_paths() {
        assert_eq!(safe_filename("../../evil.deb"), "evil.deb");
        assert_eq!(safe_filename("a b?.AppImage"), "a_b_.AppImage");
    }

    #[test]
    fn download_progress_is_throttled_by_percent_or_half_megabyte() {
        assert!(should_report_progress(1, 0, Some(100)));
        assert!(!should_report_progress(1, 1, Some(100)));
        assert!(should_report_progress(2, 1, Some(100)));
        assert!(!should_report_progress(600_000, 100_000, None));
        assert!(should_report_progress(512 * 1024 + 100_000, 100_000, None));
    }

    #[test]
    fn install_kind_serializes() {
        let json = serde_json::to_string(&InstallKind::ExeInstall).unwrap();
        assert_eq!(json, "\"exeinstall\"");
        assert_eq!(
            serde_json::to_string(&InstallKind::MacApp).unwrap(),
            "\"macapp\""
        );
        assert_eq!(
            serde_json::to_string(&InstallBlocker::MissingSigningKey).unwrap(),
            "\"missing-signing-key\""
        );
    }

    #[test]
    fn detects_single_file_portable_executable_names() {
        assert!(is_portable_executable_name(Path::new(
            "C:/Users/me/Downloads/Nota_0.20.8-unstable-rc2_x64-portable.exe"
        )));
        assert!(is_portable_executable_name(Path::new(
            "/tmp/Nota_0.20.8_x64_PORTABLE.EXE"
        )));
        assert!(is_portable_executable_name(Path::new("nota_portable.exe")));
        assert!(!is_portable_executable_name(Path::new(
            "C:/Program Files/Nota/nota.exe"
        )));
        assert!(!is_portable_executable_name(Path::new("portable.txt")));
    }

    #[test]
    fn parses_update_manifest() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../update/latest.json");
        let text = fs::read_to_string(path).unwrap();
        let envelope: UpdateEnvelope = serde_json::from_str(&text).unwrap();
        assert_eq!(envelope.schema, 2);
        let manifest = envelope
            .channels
            .get("unstable")
            .and_then(Clone::clone)
            .expect("unstable channel missing");
        validate_channel_manifest(&manifest).unwrap();
        for (kind, package) in &manifest.packages {
            assert!(
                is_official_download_url(&package.url),
                "{kind} 的地址不在官方 Release：{}",
                package.url
            );
            assert!(!package.sha256.is_empty(), "{kind} 缺少 SHA-256");
            assert!(!package.file.is_empty(), "{kind} 缺少文件名");
        }
    }

    #[test]
    fn cancellation_happens_before_network_access() {
        let result = install("", ReleaseChannel::Prerelease, |_| {}, || true);
        assert!(result.unwrap_err().to_string().contains("cancelled"));
    }
}
