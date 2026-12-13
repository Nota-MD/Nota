use std::path::{Path, PathBuf};

use crate::error::{NotaError, Result};
use crate::settings::image::InsertImageAction;

use super::address::{encode_markdown_address, prefix_relative_path, relative_path, rule_applies};
use super::target::{
    content_segment_name, define_name, extract_name_from_address, target_directory,
};
use super::{
    ImageSource, InsertionRule, PlacementOperation, PlacementOutcome, PlacementPlan,
    RECOGNIZED_EXTENSIONS,
};

const MAX_DOWNLOAD_BYTES: u64 = 16 * 1024 * 1024;

const DOWNLOAD_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

pub fn resolve_placement_path(
    source_2: &ImageSource,
    rule: &InsertionRule,
    document_directory: Option<&Path>,
    document_name: Option<&str>,
) -> Result<PlacementPlan> {
    let network_2 = source_2.is_network_2();
    let is_use = rule_applies(network_2, rule.apply_to_local, rule.apply_to_remote);

    let action_2 = if source_2.requires_placement() && rule.action == InsertImageAction::None {
        InsertImageAction::CopyToAssets
    } else if is_use {
        rule.action
    } else {
        InsertImageAction::None
    };

    let target_2 = target_directory(
        action_2,
        document_directory,
        document_name,
        &rule.custom_dir,
    )?;

    let Some(directory_2) = target_2 else {
        let source_address = match source_2 {
            ImageSource::NetworkAddress(u) => render_markdown_address(u, true, rule),
            ImageSource::LocalFile(p) => render_provided_path(p, document_directory, rule)?,
            ImageSource::Clipboard { .. } => {
                unreachable!("Clipboard images are always written to disk")
            }
        };
        return Ok(PlacementPlan::KeepInPlace { source_address });
    };

    Ok(match source_2 {
        ImageSource::LocalFile(p) => PlacementPlan::Copy {
            from: p.clone(),
            to: directory_2,
        },
        ImageSource::NetworkAddress(u) => PlacementPlan::Download {
            source_address: u.clone(),
            to: directory_2,
        },
        ImageSource::Clipboard { bytes, extension_2 } => {
            let extension_2 =
                if RECOGNIZED_EXTENSIONS.contains(&extension_2.to_ascii_lowercase().as_str()) {
                    extension_2.to_ascii_lowercase()
                } else {
                    "png".to_string()
                };
            PlacementPlan::WriteToDisk {
                bytes: bytes.clone(),
                to: directory_2,
                destination_name: format!("image-{}.{extension_2}", content_segment_name(bytes)),
            }
        }
    })
}

fn render_provided_path(
    provided: &Path,
    document_directory: Option<&Path>,
    rule: &InsertionRule,
) -> Result<String> {
    let source_text = provided.to_string_lossy().to_string();

    if !provided.is_absolute() {
        return Ok(render_markdown_address(&source_text, false, rule));
    }
    let relative_path = match (rule.prefer_relative, document_directory) {
        (true, Some(directory_2)) => relative_path(directory_2, provided),
        _ => None,
    };
    Ok(match relative_path {
        Some(r) => {
            let r = if rule.add_dot_slash {
                prefix_relative_path(&r)
            } else {
                r
            };
            render_markdown_address(&r, false, rule)
        }
        None => render_markdown_address(&source_text, false, rule),
    })
}

fn render_markdown_address(s: &str, network_2: bool, rule: &InsertionRule) -> String {
    if rule.escape_url {
        encode_markdown_address(s, network_2)
    } else {
        s.to_string()
    }
}

fn render_placement_source(
    file_3: &Path,
    document_directory: Option<&Path>,
    rule: &InsertionRule,
) -> String {
    let relative_path = document_directory.and_then(|d| relative_path(d, file_3));
    let s = match relative_path {
        Some(r) => {
            if rule.add_dot_slash {
                prefix_relative_path(&r)
            } else {
                r
            }
        }

        None => file_3.to_string_lossy().to_string(),
    };
    render_markdown_address(&s, false, rule)
}

pub fn land_base(
    record_render: &PlacementPlan,
    document_directory: Option<&Path>,
    rule: &InsertionRule,
    get_network: &dyn Fn(&str) -> Result<Vec<u8>>,
) -> Result<PlacementOutcome> {
    match record_render {
        PlacementPlan::KeepInPlace { source_address } => Ok(PlacementOutcome {
            src: source_address.clone(),
            saved_to: None,
            operation: PlacementOperation::KeepInPlace,
        }),
        PlacementPlan::Copy { from, to } => {
            let bytes = std::fs::read(from).map_err(|e| NotaError::Read {
                path: from.clone(),
                source: e,
            })?;
            let name = from
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "image.png".to_string());
            let (path_3, need_write) = write_placement_file(to, &name, &bytes)?;
            let src = render_placement_source(&path_3, document_directory, rule);
            Ok(PlacementOutcome {
                src,
                saved_to: Some(path_3.to_string_lossy().to_string()),
                operation: if need_write {
                    PlacementOperation::Copy
                } else {
                    PlacementOperation::AlreadyExists
                },
            })
        }
        PlacementPlan::Download { source_address, to } => {
            let bytes = get_network(source_address)?;
            let name = extract_name_from_address(source_address);
            let (path_3, need_write) = write_placement_file(to, &name, &bytes)?;
            let src = render_placement_source(&path_3, document_directory, rule);
            Ok(PlacementOutcome {
                src,
                saved_to: Some(path_3.to_string_lossy().to_string()),
                operation: if need_write {
                    PlacementOperation::Download
                } else {
                    PlacementOperation::AlreadyExists
                },
            })
        }
        PlacementPlan::WriteToDisk {
            bytes,
            to,
            destination_name,
        } => {
            let (path_3, need_write) = write_placement_file(to, destination_name, bytes)?;
            let src = render_placement_source(&path_3, document_directory, rule);
            Ok(PlacementOutcome {
                src,
                saved_to: Some(path_3.to_string_lossy().to_string()),
                operation: if need_write {
                    PlacementOperation::WriteToDisk
                } else {
                    PlacementOperation::AlreadyExists
                },
            })
        }
    }
}

fn write_placement_file(
    directory_2: &Path,
    destination_name: &str,
    bytes: &[u8],
) -> Result<(PathBuf, bool)> {
    std::fs::create_dir_all(directory_2).map_err(|e| NotaError::Write {
        path: directory_2.to_path_buf(),
        source: e,
    })?;
    let (path_3, need_write) = define_name(directory_2, destination_name, Some(bytes));
    if need_write {
        std::fs::write(&path_3, bytes).map_err(|e| NotaError::Write {
            path: path_3.clone(),
            source: e,
        })?;
    }
    Ok((path_3, need_write))
}

fn fetch_remote_image(source_address: &str) -> Result<Vec<u8>> {
    let match_only = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(5)
        .timeout_global(Some(DOWNLOAD_TIMEOUT))
        .user_agent(format!("Nota/{}", env!("CARGO_PKG_VERSION")))
        .build();
    let request_data = ureq::http::Request::builder()
        .method("GET")
        .uri(source_address)
        .header("user-agent", format!("Nota/{}", env!("CARGO_PKG_VERSION")))
        .body(Vec::new())
        .map_err(|e| NotaError::other(format!("Could not build the request: {e}")))?;

    let mut resp = ureq::Agent::new_with_config(match_only)
        .run(request_data)
        .map_err(|e| NotaError::other(format!("Download failed ({source_address}): {e}")))?;

    let code = resp.status().as_u16();
    if !(200..300).contains(&code) {
        return Err(NotaError::other(format!(
            "Download failed ({source_address}): server returned {code}"
        )));
    }
    let bytes = resp
        .body_mut()
        .with_config()
        .limit(MAX_DOWNLOAD_BYTES)
        .read_to_vec()
        .map_err(|e| {
            NotaError::other(format!(
                "Download failed ({source_address}) while reading the response (limit {MAX_DOWNLOAD_BYTES} bytes): {e}"
            ))
        })?;
    Ok(bytes)
}

pub fn place(
    source_2: &ImageSource,
    rule: &InsertionRule,
    document_directory: Option<&Path>,
    document_name: Option<&str>,
) -> Result<PlacementOutcome> {
    let record_render = resolve_placement_path(source_2, rule, document_directory, document_name)?;
    land_base(
        &record_render,
        document_directory,
        rule,
        &fetch_remote_image,
    )
}
