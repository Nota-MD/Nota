use std::path::Path;

use serde::Serialize;

use crate::error::Result;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PathKind {
    Dir,

    File,

    Missing,
}

#[tauri::command]
pub fn nota_paths_kind(paths: Vec<String>) -> Result<Vec<PathKind>> {
    Ok(paths.iter().map(|p| classify_2(p)).collect())
}

fn classify_2(path_3: &str) -> PathKind {
    match std::fs::metadata(Path::new(path_3)) {
        Ok(m) if m.is_dir() => PathKind::Dir,
        Ok(_) => PathKind::File,
        Err(_) => match std::fs::symlink_metadata(Path::new(path_3)) {
            Ok(m) if m.is_dir() => PathKind::Dir,
            Ok(_) => PathKind::File,
            Err(_) => PathKind::Missing,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_kind_distinguishes_directories_and_files() {
        let temp_2 = std::env::temp_dir().join(format!("nota-paths-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp_2);
        std::fs::create_dir_all(&temp_2).unwrap();
        let file_3 = temp_2.join("一篇.md");
        std::fs::write(&file_3, "# 标题\n").unwrap();

        let result_3 = nota_paths_kind(vec![
            temp_2.to_string_lossy().into_owned(),
            file_3.to_string_lossy().into_owned(),
            temp_2.join("没有这个").to_string_lossy().into_owned(),
        ])
        .unwrap();

        assert_eq!(
            result_3,
            vec![PathKind::Dir, PathKind::File, PathKind::Missing]
        );
        let _ = std::fs::remove_dir_all(&temp_2);
    }

    #[test]
    fn path_kind_keeps_missing_paths_in_order() {
        assert!(nota_paths_kind(vec![]).unwrap().is_empty());

        let result_3 =
            nota_paths_kind(vec!["/绝对不存在/甲".into(), "/绝对不存在/乙".into()]).unwrap();
        assert_eq!(result_3.len(), 2);
        assert!(result_3.iter().all(|k| *k == PathKind::Missing));
    }

    #[test]
    fn serializes_path_kind() {
        for (kind_2, expected_2) in [
            (PathKind::Dir, "\"dir\""),
            (PathKind::File, "\"file\""),
            (PathKind::Missing, "\"missing\""),
        ] {
            assert_eq!(serde_json::to_string(&kind_2).unwrap(), expected_2);
        }
    }
}
