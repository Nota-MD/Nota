#[cfg(any(target_os = "macos", test))]
use std::fs;
#[cfg(any(target_os = "macos", test))]
use std::path::{Component, PathBuf};
use std::path::Path;

use crate::error::{NotaError, Result};

#[cfg(any(target_os = "macos", test))]
const APP_TRANSLOCATION: &str = "AppTranslocation";
#[cfg(any(target_os = "macos", test))]
const MAX_UPDATE_ENTRIES: usize = 6000;
#[cfg(any(target_os = "macos", test))]
const MAX_UPDATE_EXTRACTED_BYTES: u64 = 512 * 1024 * 1024;

#[cfg(any(target_os = "macos", test))]
pub(crate) fn app_bundle_from_executable(executable: &Path) -> Option<PathBuf> {
    let macos = executable.parent()?;
    if macos.file_name()?.to_str()? != "MacOS" {
        return None;
    }
    let contents = macos.parent()?;
    if contents.file_name()?.to_str()? != "Contents" {
        return None;
    }
    let bundle = contents.parent()?;
    if bundle.extension().and_then(|value| value.to_str()) != Some("app") {
        return None;
    }
    Some(bundle.to_path_buf())
}

#[cfg(any(target_os = "macos", test))]
fn launch_block_reason(bundle: &Path) -> Option<&'static str> {
    let mut components = bundle.components();
    let at_volume_root = matches!(components.next(), Some(Component::RootDir))
        && matches!(
            components.next(),
            Some(Component::Normal(name)) if name.to_str() == Some("Volumes")
        );
    if at_volume_root {
        return Some(
            "Nota is running from a disk image. Move it to the Applications folder to enable automatic updates.",
        );
    }
    if bundle
        .to_string_lossy()
        .split('/')
        .any(|part| part == APP_TRANSLOCATION)
    {
        return Some(
            "Nota is running from App Translocation. Move it to the Applications folder to enable automatic updates.",
        );
    }
    None
}

#[cfg(target_os = "macos")]
pub(crate) fn current_app_ready() -> bool {
    current_app_bundle().is_ok()
}

#[cfg(target_os = "macos")]
pub(crate) fn platform_install_kind() -> super::InstallKind {
    if let Ok(executable) = std::env::current_exe() {
        if executable
            .to_string_lossy()
            .contains(&format!("target{}", std::path::MAIN_SEPARATOR))
        {
            return super::InstallKind::Dev;
        }
        if app_bundle_from_executable(&executable).is_some() {
            return super::InstallKind::MacApp;
        }
    }
    super::InstallKind::Dev
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn current_app_ready() -> bool {
    true
}

#[cfg(target_os = "macos")]
fn current_app_bundle() -> Result<PathBuf> {
    let executable = std::env::current_exe().map_err(|error| {
        NotaError::other(format!("Could not locate the current executable: {error}"))
    })?;
    let bundle = app_bundle_from_executable(&executable).ok_or_else(|| {
        NotaError::other("Nota is not running from a macOS application bundle")
    })?;
    if let Some(reason) = launch_block_reason(&bundle) {
        return Err(NotaError::other(reason));
    }
    fs::canonicalize(&bundle)
        .map_err(|error| NotaError::other(format!("Could not resolve the application bundle: {error}")))
}

#[cfg(any(target_os = "macos", test))]
fn update_nonce() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    format!("{}-{nanos}", std::process::id())
}

#[cfg(any(target_os = "macos", test))]
fn validate_archive_entries(archive: &Path) -> Result<()> {
    let file = fs::File::open(archive).map_err(|error| {
        NotaError::other(format!("Could not open the macOS update archive: {error}"))
    })?;
    let mut zip = zip::ZipArchive::new(file).map_err(|error| {
        NotaError::other(format!("The macOS update is not a readable ZIP archive: {error}"))
    })?;
    if zip.len() > MAX_UPDATE_ENTRIES {
        return Err(NotaError::other(format!(
            "The macOS update contains too many entries ({})",
            zip.len()
        )));
    }
    let mut total = 0_u64;
    for index in 0..zip.len() {
        let entry = zip.by_index(index).map_err(|error| {
            NotaError::other(format!("Could not read macOS update entry {}: {error}", index + 1))
        })?;
        let name = entry.name().replace('\\', "/");
        let relative = name.trim_end_matches('/');
        if relative.is_empty()
            || relative.starts_with('/')
            || relative
                .split('/')
                .any(|part| part.is_empty() || part == "." || part == "..")
        {
            return Err(NotaError::other(format!(
                "The macOS update contains an unsafe path: {name}"
            )));
        }
        total = total.saturating_add(entry.size());
        if total > MAX_UPDATE_EXTRACTED_BYTES {
            return Err(NotaError::other(
                "The extracted macOS update exceeds the allowed size",
            ));
        }
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn writable_parent(parent: &Path) -> Result<()> {
    let probe = parent.join(format!(".nota-update-probe-{}", update_nonce()));
    let file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
        .map_err(|error| {
            NotaError::other(format!(
                "Could not write next to the current application bundle. Move Nota to a writable Applications folder: {error}"
            ))
        })?;
    drop(file);
    let _ = fs::remove_file(&probe);
    Ok(())
}

#[cfg(target_os = "macos")]
pub(crate) fn preflight() -> Result<()> {
    let bundle = current_app_bundle()?;
    let parent = bundle
        .parent()
        .ok_or_else(|| NotaError::other("The application bundle has no parent directory"))?;
    writable_parent(parent)
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn preflight() -> Result<()> {
    Err(NotaError::other(
        "macOS application updates can only be installed on macOS",
    ))
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn install_after_exit(_archive: &Path, _expected_version: &str) -> Result<()> {
    Err(NotaError::other(
        "macOS application updates can only be installed on macOS",
    ))
}

#[cfg(target_os = "macos")]
pub(crate) fn install_after_exit(archive: &Path, expected_version: &str) -> Result<()> {
    let target = current_app_bundle()?;
    let parent = target
        .parent()
        .ok_or_else(|| NotaError::other("The application bundle has no parent directory"))?;
    validate_archive_entries(archive)?;
    writable_parent(parent)?;

    let nonce = update_nonce();
    let staging = parent.join(format!(".nota-update-{nonce}"));
    fs::create_dir(&staging).map_err(|error| {
        NotaError::other(format!(
            "Could not create the macOS update staging directory: {error}"
        ))
    })?;
    let extract = staging.join("extract");
    if let Err(error) = fs::create_dir(&extract) {
        let _ = fs::remove_dir_all(&staging);
        return Err(NotaError::other(format!(
            "Could not create the macOS update extraction directory: {error}"
        )));
    }

    let prepared = (|| -> Result<PathBuf> {
        let output = crate::proc::background_command("/usr/bin/ditto")
            .args(["-x", "-k"])
            .arg(archive)
            .arg(&extract)
            .output()
            .map_err(|error| {
                NotaError::other(format!("Could not start ditto for the update archive: {error}"))
            })?;
        if !output.status.success() {
            return Err(NotaError::other(format!(
                "Could not extract the macOS update: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            )));
        }

        let apps = fs::read_dir(&extract)
            .map_err(|error| {
                NotaError::other(format!("Could not inspect the extracted update: {error}"))
            })?
            .filter_map(std::result::Result::ok)
            .map(|entry| entry.path())
            .filter(|path| {
                path.is_dir()
                    && path.extension().and_then(|value| value.to_str()) == Some("app")
            })
            .collect::<Vec<_>>();
        if apps.len() != 1 {
            return Err(NotaError::other(format!(
                "The macOS update must contain exactly one application bundle, found {}",
                apps.len()
            )));
        }
        verify_app_bundle(&apps[0], expected_version)?;

        let staged = parent.join(format!(".nota-update-{nonce}.app"));
        fs::rename(&apps[0], &staged).map_err(|error| {
            NotaError::other(format!(
                "Could not stage the macOS update beside the application: {error}"
            ))
        })?;
        Ok(staged)
    })();

    let staged = match prepared {
        Ok(path) => path,
        Err(error) => {
            let _ = fs::remove_dir_all(&staging);
            return Err(error);
        }
    };
    let _ = fs::remove_dir_all(&staging);

    let backup = parent.join(format!(".nota-update-{nonce}.backup.app"));
    let work = crate::paths::cache_dir()?.join("updates");
    fs::create_dir_all(&work).map_err(|error| {
        NotaError::other(format!("Could not create the update helper directory: {error}"))
    })?;
    let script = work.join(format!("apply-{nonce}.sh"));
    let log = work.join("install.log");
    fs::write(&script, APPLY_SCRIPT)
        .map_err(|error| NotaError::other(format!("Could not write the macOS update helper: {error}")))?;
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).map_err(|error| {
            NotaError::other(format!("Could not secure the macOS update helper: {error}"))
        })?;
    }

    let mut command = crate::proc::background_command("/usr/bin/nohup");
    command
        .arg("/bin/sh")
        .arg(&script)
        .arg(std::process::id().to_string())
        .arg(&target)
        .arg(&staged)
        .arg(&backup)
        .arg(&log)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    if let Err(error) = crate::proc::spawn_retrying(&mut command) {
        let _ = fs::remove_dir_all(&staged);
        return Err(NotaError::other(format!(
            "Could not start the macOS update helper: {error}"
        )));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn plist_value(plist: &Path, key: &str) -> Result<String> {
    let output = crate::proc::background_command("/usr/bin/plutil")
        .args(["-extract", key, "raw", "-o", "-"])
        .arg(plist)
        .output()
        .map_err(|error| {
            NotaError::other(format!("Could not read application metadata: {error}"))
        })?;
    if !output.status.success() {
        return Err(NotaError::other(format!(
            "Could not read {key} from the application bundle: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[cfg(target_os = "macos")]
fn verify_app_bundle(bundle: &Path, expected_version: &str) -> Result<()> {
    let plist = bundle.join("Contents/Info.plist");
    let identifier = plist_value(&plist, "CFBundleIdentifier")?;
    if identifier != crate::distribution_profile::IDENTIFIER {
        return Err(NotaError::other(format!(
            "The macOS update bundle identifier `{identifier}` does not match this application"
        )));
    }
    let version = plist_value(&plist, "CFBundleShortVersionString")?;
    if version.trim_start_matches('v') != expected_version.trim_start_matches('v') {
        return Err(NotaError::other(format!(
            "The macOS update version `{version}` does not match `{expected_version}`"
        )));
    }
    let output = crate::proc::background_command("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict", "--verbose=2"])
        .arg(bundle)
        .output()
        .map_err(|error| {
            NotaError::other(format!("Could not verify the macOS application signature: {error}"))
        })?;
    if !output.status.success() {
        return Err(NotaError::other(format!(
            "The macOS update application has an invalid code signature: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
const APPLY_SCRIPT: &str = r#"#!/bin/sh
set -u
pid="$1"
target="$2"
staged="$3"
backup="$4"
log="$5"
while kill -0 "$pid" 2>/dev/null; do
  /bin/sleep 0.2
done
{
  /bin/date '[%Y-%m-%d %H:%M:%S] applying macOS update'
  if /bin/mv "$target" "$backup" && /bin/mv "$staged" "$target"; then
    :
  else
    if [ -e "$backup" ] && [ ! -e "$target" ]; then
      /bin/mv "$backup" "$target"
    fi
    exit 1
  fi
  /usr/bin/open -n -W "$target" >/dev/null 2>&1 &
  waiter=$!
  /bin/sleep 8
  if kill -0 "$waiter" 2>/dev/null; then
    /bin/rm -rf "$backup"
    exit 0
  fi
  /bin/rm -rf "$target"
  /bin/mv "$backup" "$target"
  /usr/bin/open -n "$target" >/dev/null 2>&1
} >>"$log" 2>&1
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write as _;

    #[test]
    fn finds_the_application_bundle_from_the_executable() {
        let executable = Path::new("/Applications/Nota.app/Contents/MacOS/nota");
        assert_eq!(
            app_bundle_from_executable(executable),
            Some(PathBuf::from("/Applications/Nota.app"))
        );
        assert!(app_bundle_from_executable(Path::new("/tmp/nota")).is_none());
    }

    #[test]
    fn rejects_disk_image_and_translocated_launches() {
        assert!(launch_block_reason(Path::new("/Volumes/Nota/Nota.app")).is_some());
        assert!(launch_block_reason(Path::new(
            "/private/var/folders/aa/AppTranslocation/123/d/Nota.app"
        ))
        .is_some());
        assert!(launch_block_reason(Path::new("/Applications/Nota.app")).is_none());
    }

    #[test]
    fn validates_update_archive_paths() {
        let root = std::env::temp_dir().join(format!("nota-update-test-{}", update_nonce()));
        fs::create_dir_all(&root).unwrap();
        let valid = root.join("valid.zip");
        let mut writer = zip::ZipWriter::new(fs::File::create(&valid).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("Nota.app/Contents/Info.plist", options).unwrap();
        writer.write_all(b"plist").unwrap();
        writer.finish().unwrap();
        assert!(validate_archive_entries(&valid).is_ok());

        let invalid = root.join("invalid.zip");
        let mut writer = zip::ZipWriter::new(fs::File::create(&invalid).unwrap());
        writer.start_file("../escape", options).unwrap();
        writer.write_all(b"escape").unwrap();
        writer.finish().unwrap();
        assert!(validate_archive_entries(&invalid).is_err());
        let _ = fs::remove_dir_all(root);
    }
}
