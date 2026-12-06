use std::path::{Path, PathBuf};

use crate::error::{io_message, NotaError, Result};

pub fn one_dynamic(from: &Path, to: &Path) -> Result<()> {
    if same_file(from, to) {
        return Ok(());
    }

    let metadata_2 = std::fs::symlink_metadata(from).map_err(|e| {
        NotaError::other(format!(
            "Could not inspect {}: {}",
            from.display(),
            io_message(&e)
        ))
    })?;
    if metadata_2.is_dir() {
        return Err(NotaError::other(format!(
            "\"{}\" is a folder; Nota only moves files",
            from.display()
        )));
    }

    if to.symlink_metadata().is_ok() {
        return Err(NotaError::other(format!(
            "\"{}\" already exists; choose another name",
            to.display()
        )));
    }

    if let Some(service) = to.parent() {
        if !service.as_os_str().is_empty() {
            crate::paths::ensure_dir(service)?;
        }
    }

    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),

        Err(e) if is_cross_device_error(&e) => move_across_filesystems(from, to),
        Err(e) => Err(NotaError::other(format!(
            "Could not move \"{}\" to \"{}\": {}",
            from.display(),
            to.display(),
            io_message(&e)
        ))),
    }
}

fn same_file(value_4: &Path, value_2: &Path) -> bool {
    match (
        std::fs::canonicalize(value_4),
        std::fs::canonicalize(value_2),
    ) {
        (Ok(a), Ok(b)) => a == b,
        _ => value_4 == value_2,
    }
}

fn is_cross_device_error(e: &std::io::Error) -> bool {
    matches!(e.kind(), std::io::ErrorKind::CrossesDevices)
}

fn move_across_filesystems(from: &Path, to: &Path) -> Result<()> {
    let temp_2 = temp_target(to);

    if let Err(e) = std::fs::copy(from, &temp_2) {
        let _ = std::fs::remove_file(&temp_2);
        return Err(NotaError::other(format!(
            "Could not copy \"{}\" to \"{}\": {}",
            from.display(),
            to.display(),
            io_message(&e)
        )));
    }

    if let Err(e) = std::fs::rename(&temp_2, to) {
        let _ = std::fs::remove_file(&temp_2);
        return Err(NotaError::other(format!(
            "\"{}\" was copied but could not be renamed to \"{}\": {}",
            from.display(),
            to.display(),
            io_message(&e)
        )));
    }

    if let Err(e) = std::fs::remove_file(from) {
        return Err(NotaError::other(format!(
            "Copied to \"{}\", but the original \"{}\" could not be deleted ({}). Both files remain; delete one manually.",
            to.display(),
            from.display(),
            io_message(&e)
        )));
    }
    Ok(())
}

fn temp_target(to: &Path) -> PathBuf {
    let name = to
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    to.with_file_name(format!(".{name}.nota-move{}", std::process::id()))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Sandbox(PathBuf);

    impl Sandbox {
        fn new(name: &str) -> Self {
            let data_directory_value =
                std::env::temp_dir().join(format!("nota-挪-{}-{name}", std::process::id()));
            let _ = std::fs::remove_dir_all(&data_directory_value);
            std::fs::create_dir_all(&data_directory_value).unwrap();
            Self(data_directory_value)
        }

        fn path_3(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }

        fn write_2(&self, name: &str, content_2: &str) -> PathBuf {
            let p = self.path_3(name);
            std::fs::write(&p, content_2).unwrap();
            p
        }
    }

    impl Drop for Sandbox {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn move_replaces_source_with_target() {
        let sandbox = Sandbox::new("基本");
        let from = sandbox.write_2("旧.md", "正文");
        let to = sandbox.path_3("新.md");

        one_dynamic(&from, &to).unwrap();

        assert!(!from.exists(), "源应当没了");
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "正文");
    }

    #[test]
    fn refuses_to_overwrite_existing_target() {
        let sandbox = Sandbox::new("别覆盖");
        let from = sandbox.write_2("甲.md", "甲的正文");
        let to = sandbox.write_2("乙.md", "乙的正文");

        let error = one_dynamic(&from, &to).unwrap_err().to_string();

        assert!(
            error.contains("already exists"),
            "expected a clear conflict reason: {error}"
        );
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "甲的正文");
        assert_eq!(
            std::fs::read_to_string(&to).unwrap(),
            "乙的正文",
            "目标一个字都不许变"
        );
    }

    #[test]
    fn refuses_broken_symlink_target() {
        let sandbox = Sandbox::new("坏链接");
        let from = sandbox.write_2("甲.md", "甲的正文");
        let to = sandbox.path_3("坏.md");
        std::os::unix::fs::symlink(sandbox.path_3("压根没有这个"), &to).unwrap();

        one_dynamic(&from, &to).unwrap_err();

        assert!(from.exists(), "拒绝之后源要还在");
        assert!(to.symlink_metadata().is_ok(), "那条链接也要还在");
    }

    #[test]
    fn moving_to_same_path_is_noop() {
        let sandbox = Sandbox::new("没改名");
        let from = sandbox.write_2("甲.md", "正文");

        one_dynamic(&from, &from).unwrap();
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "正文");
    }

    #[test]
    fn lexical_alias_of_same_file_is_noop() {
        let sandbox = Sandbox::new("别名");
        let from = sandbox.write_2("甲.md", "正文");
        let alias_path = sandbox.0.join(".").join("甲.md");

        one_dynamic(&from, &alias_path).unwrap();
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "正文");
    }

    #[test]
    fn missing_source_reports_path() {
        let sandbox = Sandbox::new("源没了");
        let error = one_dynamic(&sandbox.path_3("没有这个.md"), &sandbox.path_3("新.md"))
            .unwrap_err()
            .to_string();
        assert!(
            error.contains("没有这个.md"),
            "错误里要带上是哪个文件：{error}"
        );
    }

    #[test]
    fn file_add_not_move() {
        let sandbox = Sandbox::new("是目录");
        let from = sandbox.path_3("一个目录");
        std::fs::create_dir_all(&from).unwrap();

        let error = one_dynamic(&from, &sandbox.path_3("新目录"))
            .unwrap_err()
            .to_string();
        assert!(error.contains("folder"), "{error}");
        assert!(from.is_dir(), "挡住之后目录要还在");
    }

    #[test]
    fn creates_missing_target_directory() {
        let sandbox = Sandbox::new("建目录");
        let from = sandbox.write_2("甲.md", "正文");
        let to = sandbox.path_3("子").join("深一层").join("甲.md");

        one_dynamic(&from, &to).unwrap();
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "正文");
    }

    #[test]
    fn cross_device_move_preserves_content_and_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let sandbox = Sandbox::new("搬");
        let from = sandbox.write_2("甲.md", "正文");

        std::fs::set_permissions(&from, std::fs::Permissions::from_mode(0o600)).unwrap();
        let to = sandbox.path_3("新.md");

        move_across_filesystems(&from, &to).unwrap();

        assert_eq!(std::fs::read_to_string(&to).unwrap(), "正文");
        assert!(!from.exists(), "源要删掉（不然那是「复制」不是「挪」）");
        assert_eq!(
            std::fs::metadata(&to).unwrap().permissions().mode() & 0o777,
            0o600
        );

        let leftovers: Vec<_> = std::fs::read_dir(&sandbox.0)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.contains("nota-挪"))
            .collect();
        assert!(leftovers.is_empty(), "临时文件不该留下：{leftovers:?}");
    }

    #[test]
    fn failed_cross_device_move_leaves_no_target() {
        let sandbox = Sandbox::new("复制失败");
        let to = sandbox.path_3("新.md");

        move_across_filesystems(&sandbox.path_3("没有这个.md"), &to).unwrap_err();

        assert!(to.symlink_metadata().is_err(), "目标名上不许出现东西");
        let leftovers: Vec<_> = std::fs::read_dir(&sandbox.0)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert!(leftovers.is_empty(), "临时文件也要清掉：{leftovers:?}");
    }

    #[test]
    fn recognizes_cross_device_error_codes() {
        let e = std::io::Error::from_raw_os_error(18);
        assert!(is_cross_device_error(&e), "Linux 的 EXDEV(18) 要认出来");
        let other = std::io::Error::new(std::io::ErrorKind::PermissionDenied, "x");
        assert!(!is_cross_device_error(&other));
    }

    #[test]
    fn real_cross_device_move_uses_copy_and_remove() {
        use std::os::unix::fs::MetadataExt;

        let sandbox = Sandbox::new("真跨设备");
        let from = sandbox.write_2("甲.md", "正文");

        let that_edit = PathBuf::from("/dev/shm");
        if !that_edit.is_dir() {
            eprintln!("跳过：这台机器上没有 /dev/shm");
            return;
        }
        let same_set_passive = match (std::fs::metadata(&from), std::fs::metadata(&that_edit)) {
            (Ok(a), Ok(b)) => a.dev() == b.dev(),
            _ => true,
        };
        if same_set_passive {
            eprintln!("跳过：/dev/shm 与临时目录在同一个设备上");
            return;
        }

        let to = that_edit.join(format!("nota-挪真跨-{}-甲.md", std::process::id()));
        let _ = std::fs::remove_file(&to);
        let result_3 = one_dynamic(&from, &to);
        let content_2 = std::fs::read_to_string(&to).unwrap_or_default();
        let _ = std::fs::remove_file(&to);

        result_3.unwrap();
        assert_eq!(content_2, "正文");
        assert!(!from.exists());
    }
}
