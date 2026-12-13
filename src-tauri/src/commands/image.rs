use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::State;

use crate::commands::image_upload::{
    auto_upload, auto_upload_applies, document_has_key, document_location, read_settings,
};
use crate::document::DocId;
use crate::error::{NotaError, Result};
use crate::image::{self, ImageSource, InsertionRule};
use crate::state::AppState;

const PASTE_LIMIT: usize = 16 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ImageSourceInput {
    Path { path: String },

    Url { url: String },

    Base64 { data: String, ext: Option<String> },
}

#[derive(Debug, Serialize)]
pub struct PlacementResult {
    pub src: String,

    #[serde(rename = "savedTo")]
    pub saved_to: Option<String>,

    #[serde(rename = "did")]
    pub operation: image::PlacementOperation,

    #[serde(rename = "action")]
    pub action: String,

    #[serde(rename = "upload")]
    pub upload_result: Option<UploadResult>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind")]
pub enum UploadResult {
    #[serde(rename = "ok")]
    Success { url: String },

    #[serde(rename = "failed")]
    Failure { error: String },
}

#[tauri::command]
pub async fn nota_image_place(
    state: State<'_, AppState>,
    doc_id: Option<DocId>,
    source: ImageSourceInput,
) -> Result<PlacementResult> {
    let (document_directory, document_name) = document_location(&state, doc_id)?;
    let rule = {
        let s = state
            .settings
            .lock()
            .map_err(|_| NotaError::other("The settings lock is poisoned; restart Nota"))?;
        InsertionRule::from_settings(&s.image)
    };

    let parsed_source = parse_source(source)?;

    let action = action_name(&rule.action);

    let uploadsettings = read_settings().await?;
    let should_auto_upload = auto_upload_applies(
        &uploadsettings,
        &parsed_source,
        document_has_key(&state, doc_id)?,
    );

    let placement_directory = document_directory.clone();
    let (parsed_source, placement) = tauri::async_runtime::spawn_blocking(move || {
        let r = image::place(
            &parsed_source,
            &rule,
            placement_directory.as_deref(),
            document_name.as_deref(),
        );
        (parsed_source, r)
    })
    .await
    .map_err(|error| NotaError::other(format!("Could not start the image task: {error}")))?;
    let placement = placement?;

    let upload_result = if should_auto_upload {
        Some(
            auto_upload(
                uploadsettings,
                parsed_source,
                document_directory,
                placement.saved_to.clone(),
            )
            .await,
        )
    } else {
        None
    };

    let mut src = placement.src;
    let upload_result = match upload_result {
        Some(upload_result_item) => {
            if let UploadResult::Success { url } = &upload_result_item {
                src = url.clone();
            }
            Some(upload_result_item)
        }
        None => None,
    };

    Ok(PlacementResult {
        src,
        saved_to: placement.saved_to,
        operation: placement.operation,
        action,
        upload_result,
    })
}

pub(crate) fn parse_source(s: ImageSourceInput) -> Result<ImageSource> {
    match s {
        ImageSourceInput::Path { path } => {
            let p = std::path::PathBuf::from(&path);
            if p.as_os_str().is_empty() {
                return Err(NotaError::other("No image path was provided"));
            }
            Ok(ImageSource::LocalFile(p))
        }
        ImageSourceInput::Url { url } => {
            if !image::is_network_address(&url) {
                return Err(NotaError::other(format!(
                    "\"{url}\" is not an HTTP or HTTPS URL"
                )));
            }
            Ok(ImageSource::NetworkAddress(url))
        }
        ImageSourceInput::Base64 { data, ext } => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(data.as_bytes())
                .map_err(|error| {
                    NotaError::other(format!(
                        "Could not read image data from the clipboard: {error}"
                    ))
                })?;
            if bytes.is_empty() {
                return Err(NotaError::other("The clipboard image is empty"));
            }
            if bytes.len() > PASTE_LIMIT {
                return Err(NotaError::other(format!(
                    "This image is {:.1} MB, above the {:.0} MB limit. Save it as a file and insert that file.",
                    bytes.len() as f64 / 1048576.0,
                    PASTE_LIMIT as f64 / 1048576.0
                )));
            }
            Ok(ImageSource::Clipboard {
                bytes,
                extension_2: ext.unwrap_or_else(|| "png".to_string()),
            })
        }
    }
}

const IMAGE_DISPLAY_LIMIT: u64 = 32 * 1024 * 1024;

fn image_piece_mime(path_3: &Path) -> &'static str {
    match path_3
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

fn image_roots() -> Vec<PathBuf> {
    [
        dirs::home_dir(),
        dirs::document_dir(),
        dirs::desktop_dir(),
        dirs::download_dir(),
    ]
    .into_iter()
    .flatten()
    .filter_map(|p| p.canonicalize().ok())
    .collect()
}

fn inside_image_root(path_3: &Path, roots_2: &[PathBuf]) -> bool {
    roots_2.iter().any(|root_2| path_3.starts_with(root_2))
}

fn read_as_data_url(path_3: &str) -> Result<String> {
    let path_3 = PathBuf::from(path_3);
    let real = path_3.canonicalize().map_err(|error| {
        NotaError::other(format!(
            "Could not open image {}: {error}",
            path_3.display()
        ))
    })?;
    let metadata_2 = std::fs::metadata(&real)
        .map_err(|error| NotaError::other(format!("Could not read image metadata: {error}")))?;
    if !metadata_2.is_file() {
        return Err(NotaError::other("The image path is not a file"));
    }
    if metadata_2.len() > IMAGE_DISPLAY_LIMIT {
        return Err(NotaError::other(format!(
            "The image is {:.1} MB, above the 32 MB display limit",
            metadata_2.len() as f64 / 1048576.0
        )));
    }
    if !inside_image_root(&real, &image_roots()) {
        return Err(NotaError::other(
            "Image access is limited to the home, document, Desktop, and Downloads directories",
        ));
    }
    let bytes = std::fs::read(&real)
        .map_err(|error| NotaError::other(format!("Could not read the image: {error}")))?;
    let engine_2 = base64::engine::general_purpose::STANDARD;
    Ok(format!(
        "data:{};base64,{}",
        image_piece_mime(&real),
        engine_2.encode(bytes)
    ))
}

#[tauri::command]
pub async fn nota_image_data_url(path: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || read_as_data_url(&path))
        .await
        .map_err(|error| NotaError::other(format!("The image read task failed: {error}")))?
}

fn image_source_path(source: &str) -> Result<PathBuf> {
    let path_3 = PathBuf::from(source);
    if !path_3.is_absolute() {
        return Err(NotaError::other("The image path must be absolute"));
    }
    if !path_3.is_file() {
        return Err(NotaError::other("The image path is not a file"));
    }
    path_3
        .canonicalize()
        .map_err(|error| NotaError::other(format!("Could not resolve the image path: {error}")))
}

fn image_target_path(target: &str) -> Result<PathBuf> {
    let path_3 = PathBuf::from(target);
    if !path_3.is_absolute() {
        return Err(NotaError::other("The image destination must be absolute"));
    }
    let parent = path_3
        .parent()
        .ok_or_else(|| NotaError::other("The image destination has no parent directory"))?;
    if !parent.is_dir() {
        return Err(NotaError::other(
            "The image destination directory does not exist",
        ));
    }
    Ok(path_3)
}

fn copy_image_file(source: &str, target: &str) -> Result<String> {
    let parsed_source = image_source_path(source)?;
    let target_2 = image_target_path(target)?;
    if parsed_source == target_2 {
        return Err(NotaError::other(
            "The image source and destination are the same",
        ));
    }
    std::fs::copy(&parsed_source, &target_2)
        .map_err(|error| NotaError::other(format!("Could not copy the image: {error}")))?;
    Ok(target_2.to_string_lossy().into_owned())
}

fn move_image_file(source: &str, target: &str) -> Result<String> {
    let parsed_source = image_source_path(source)?;
    let target_2 = image_target_path(target)?;
    if parsed_source == target_2 {
        return Ok(target_2.to_string_lossy().into_owned());
    }
    if target_2.exists() {
        return Err(NotaError::other("The image destination already exists"));
    }
    if std::fs::rename(&parsed_source, &target_2).is_err() {
        std::fs::copy(&parsed_source, &target_2)
            .map_err(|error| NotaError::other(format!("Could not move the image: {error}")))?;
        std::fs::remove_file(&parsed_source).map_err(|error| {
            NotaError::other(format!("Could not remove the old image: {error}"))
        })?;
    }
    Ok(target_2.to_string_lossy().into_owned())
}

fn delete_image_file(source: &str) -> Result<()> {
    let parsed_source = image_source_path(source)?;
    std::fs::remove_file(&parsed_source)
        .map_err(|error| NotaError::other(format!("Could not delete the image: {error}")))
}

#[tauri::command]
pub async fn nota_image_file_copy(source: String, target: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || copy_image_file(&source, &target))
        .await
        .map_err(|error| NotaError::other(format!("The image copy task failed: {error}")))?
}

#[tauri::command]
pub async fn nota_image_file_move(source: String, target: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || move_image_file(&source, &target))
        .await
        .map_err(|error| NotaError::other(format!("The image move task failed: {error}")))?
}

#[tauri::command]
pub async fn nota_image_file_delete(source: String) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || delete_image_file(&source))
        .await
        .map_err(|error| NotaError::other(format!("The image delete task failed: {error}")))?
}

fn action_name(a: &crate::settings::image::InsertImageAction) -> String {
    use crate::settings::image::InsertImageAction as A;
    match a {
        A::None => "none",
        A::CopyToCurrentDir => "copy-to-current-dir",
        A::CopyToAssets => "copy-to-assets",
        A::CopyToDocAssets => "copy-to-doc-assets",
        A::CopyToCustom => "copy-to-custom",
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_mime_from_extension() {
        assert_eq!(image_piece_mime(Path::new("a.PNG")), "image/png");
        assert_eq!(image_piece_mime(Path::new("a.jpeg")), "image/jpeg");
        assert_eq!(image_piece_mime(Path::new("a.svg")), "image/svg+xml");
        assert_eq!(
            image_piece_mime(Path::new("a.unknown")),
            "application/octet-stream"
        );
    }

    #[test]
    fn required_root_contains_image_path() {
        let root_2 = std::env::temp_dir().join(format!("nota-image-root-{}", std::process::id()));
        std::fs::create_dir_all(root_2.join("inside")).unwrap();
        std::fs::write(root_2.join("inside/a.png"), b"x").unwrap();
        let root_2 = root_2.canonicalize().unwrap();
        let inner = root_2.join("inside/a.png");
        assert!(inside_image_root(&inner, std::slice::from_ref(&root_2)));
        assert!(!inside_image_root(
            Path::new("/etc/passwd"),
            std::slice::from_ref(&root_2)
        ));
        let _ = std::fs::remove_dir_all(root_2);
    }

    fn boundary_2(s: ImageSourceInput) -> Result<ImageSource> {
        parse_source(s)
    }

    #[test]
    fn accepts_only_network_addresses() {
        assert!(boundary_2(ImageSourceInput::Url {
            url: "https://a/b.png".into()
        })
        .is_ok());
        assert!(boundary_2(ImageSourceInput::Url {
            url: "/home/u/x.png".into()
        })
        .is_err());
        assert!(boundary_2(ImageSourceInput::Url { url: "".into() }).is_err());
    }

    #[test]
    fn image_path_cannot_be_empty() {
        assert!(boundary_2(ImageSourceInput::Path { path: "".into() }).is_err());
        assert!(boundary_2(ImageSourceInput::Path {
            path: "/home/u/x.png".into()
        })
        .is_ok());
    }

    #[test]
    fn clipboard_base64_preserves_bytes_and_extension() {
        let ok = base64::engine::general_purpose::STANDARD.encode([1u8, 2, 3]);
        let r = boundary_2(ImageSourceInput::Base64 {
            data: ok.clone(),
            ext: Some("png".into()),
        })
        .unwrap();
        match r {
            ImageSource::Clipboard { bytes, extension_2 } => {
                assert_eq!(bytes, vec![1, 2, 3]);
                assert_eq!(extension_2, "png");
            }
            other => panic!("应该是剪贴板：{other:?}"),
        }

        assert!(boundary_2(ImageSourceInput::Base64 {
            data: "这不是 base64！！".into(),
            ext: None,
        })
        .is_err());

        assert!(boundary_2(ImageSourceInput::Base64 {
            data: "".into(),
            ext: None,
        })
        .is_err());
    }

    #[test]
    fn parses_insert_image_action() {
        use crate::settings::image::Image;
        let table_2 = [
            ("none", crate::settings::image::InsertImageAction::None),
            (
                "copy-to-current-dir",
                crate::settings::image::InsertImageAction::CopyToCurrentDir,
            ),
            (
                "copy-to-assets",
                crate::settings::image::InsertImageAction::CopyToAssets,
            ),
            (
                "copy-to-doc-assets",
                crate::settings::image::InsertImageAction::CopyToDocAssets,
            ),
            (
                "copy-to-custom",
                crate::settings::image::InsertImageAction::CopyToCustom,
            ),
        ];
        for (name_2, value_2) in table_2 {
            assert_eq!(action_name(&value_2), name_2);
            let text_2 = toml::to_string_pretty(&Image {
                insert_action: value_2,
                ..Default::default()
            })
            .unwrap();
            assert!(
                text_2.contains(&format!("insert_action = \"{name_2}\"")),
                "设置里写出去的与命令里报的不是一套：{name_2}\n{text_2}"
            );
        }
    }
}
