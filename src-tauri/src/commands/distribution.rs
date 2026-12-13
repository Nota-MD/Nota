use std::fs;
use std::time::Duration;

use serde::Serialize;
use tauri::Manager;

use crate::error::{NotaError, Result};
use crate::state::AppState;

const DEFAULT_ONBOARDING_TIMEOUT_MS: u64 = 8_000;
const DEFAULT_ONBOARDING_MAX_BYTES: u64 = 512 * 1024;

#[derive(Debug, Serialize)]
pub struct DistributionOnboarding {
    pub mode: String,
    pub source: String,
    pub status: String,
    pub locale: String,
    pub title: Option<String>,
    pub html: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct DistributionLegal {
    pub locale: String,
    pub copyright: Option<String>,
    pub distribution_license: Option<String>,
    pub notice: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct DistributionBranding {
    pub logo_svg: Option<String>,
    pub primary_color: Option<String>,
}

fn localized_value<'a>(
    value: Option<&'a serde_json::Value>,
    language: &str,
    fallback: &str,
) -> Option<&'a str> {
    let map = value?.as_object()?;
    map.get(language)
        .or_else(|| map.get(fallback))
        .and_then(serde_json::Value::as_str)
}

fn default_onboarding(language: String) -> DistributionOnboarding {
    DistributionOnboarding {
        mode: "default".to_owned(),
        source: "default".to_owned(),
        status: "default".to_owned(),
        locale: language,
        title: None,
        html: None,
        error: None,
    }
}

#[tauri::command]
pub async fn nota_distribution_onboarding(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DistributionOnboarding> {
    let language = state.app_language.clone();
    let Some(resource_dir) = app.path().resource_dir().ok() else {
        return Ok(default_onboarding(language));
    };
    let profile_path = resource_dir.join(crate::distribution_profile::PROFILE_RESOURCE);
    let profile = match fs::read_to_string(&profile_path) {
        Ok(text) => serde_json::from_str::<serde_json::Value>(&text).map_err(|error| {
            NotaError::other(format!("Could not parse distribution profile: {error}"))
        })?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(default_onboarding(language))
        }
        Err(error) => {
            return Err(NotaError::Read {
                path: profile_path,
                source: error,
            })
        }
    };
    let onboarding = profile.get("onboarding");
    let mode = onboarding
        .and_then(|value| value.get("mode"))
        .and_then(serde_json::Value::as_str)
        .unwrap_or("default")
        .to_owned();
    let fallback = onboarding
        .and_then(|value| value.get("fallbackLocale"))
        .and_then(serde_json::Value::as_str)
        .unwrap_or("en");
    let title = localized_value(
        onboarding.and_then(|value| value.get("title")),
        &language,
        fallback,
    )
    .map(str::to_owned);
    if mode == "default" || mode == "disabled" {
        return Ok(DistributionOnboarding {
            source: "default".to_owned(),
            status: "default".to_owned(),
            locale: language,
            title,
            html: None,
            error: None,
            mode,
        });
    }
    let source = onboarding.and_then(|value| value.get("source"));
    let source_type = source
        .and_then(|value| value.get("type"))
        .and_then(serde_json::Value::as_str)
        .unwrap_or("local");
    if source_type == "remote" {
        let Some(url) = localized_value(
            source.and_then(|value| value.get("url")),
            &language,
            fallback,
        ) else {
            return Ok(DistributionOnboarding {
                mode,
                source: "remote".to_owned(),
                status: "unavailable".to_owned(),
                locale: language,
                title,
                html: None,
                error: Some("The remote onboarding has no URL for this locale".to_owned()),
            });
        };
        let url = url.to_owned();
        let timeout_ms = source
            .and_then(|value| value.get("timeoutMs"))
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(DEFAULT_ONBOARDING_TIMEOUT_MS);
        let max_bytes = source
            .and_then(|value| value.get("maxBytes"))
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(DEFAULT_ONBOARDING_MAX_BYTES);
        let replacements = state
            .settings
            .lock()
            .map(|settings| settings.download.replacements.clone())
            .unwrap_or_default();
        let fetched = tauri::async_runtime::spawn_blocking(move || {
            crate::remote::fetch(
                &url,
                &replacements,
                max_bytes,
                Duration::from_millis(timeout_ms),
            )
        })
        .await
        .map_err(|error| {
            NotaError::other(format!("Could not start the onboarding download: {error}"))
        })?;
        return Ok(match fetched {
            Ok(bytes) => DistributionOnboarding {
                mode,
                source: "remote".to_owned(),
                status: "ready".to_owned(),
                locale: language,
                title,
                html: Some(String::from_utf8_lossy(&bytes).into_owned()),
                error: None,
            },
            Err(error) => DistributionOnboarding {
                mode,
                source: "remote".to_owned(),
                status: "unavailable".to_owned(),
                locale: language,
                title,
                html: None,
                error: Some(error.to_string()),
            },
        });
    }
    let guide = localized_value(
        source
            .and_then(|value| value.get("guide"))
            .or_else(|| onboarding.and_then(|value| value.get("guide"))),
        &language,
        fallback,
    );
    let html = guide.and_then(|relative| {
        fs::read_to_string(resource_dir.join("distribution").join(relative)).ok()
    });
    let error = if html.is_none() {
        Some("The local onboarding file could not be read".to_owned())
    } else {
        None
    };
    Ok(DistributionOnboarding {
        mode,
        source: "local".to_owned(),
        status: if html.is_some() {
            "ready"
        } else {
            "unavailable"
        }
        .to_owned(),
        locale: language,
        title,
        html,
        error,
    })
}

#[tauri::command]
pub fn nota_distribution_legal(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DistributionLegal> {
    let language = state.app_language.clone();
    let Some(resource_dir) = app.path().resource_dir().ok() else {
        return Ok(DistributionLegal {
            locale: language,
            copyright: None,
            distribution_license: None,
            notice: None,
        });
    };
    let profile_path = resource_dir.join(crate::distribution_profile::PROFILE_RESOURCE);
    let profile = match fs::read_to_string(&profile_path) {
        Ok(text) => serde_json::from_str::<serde_json::Value>(&text).map_err(|error| {
            NotaError::other(format!("Could not parse distribution profile: {error}"))
        })?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(DistributionLegal {
                locale: language,
                copyright: None,
                distribution_license: None,
                notice: None,
            })
        }
        Err(error) => {
            return Err(NotaError::Read {
                path: profile_path,
                source: error,
            })
        }
    };
    let legal = profile.get("legal");
    let fallback = "en";
    let read_resource = |relative: Option<&str>| {
        relative.and_then(|relative| {
            fs::read_to_string(resource_dir.join("distribution").join(relative)).ok()
        })
    };
    let copyright = legal
        .and_then(|value| value.get("copyright"))
        .and_then(serde_json::Value::as_str)
        .map(str::to_owned);
    let distribution_license = read_resource(
        legal
            .and_then(|value| value.get("distributionLicense"))
            .and_then(serde_json::Value::as_str),
    );
    let notice = localized_value(
        legal.and_then(|value| value.get("notice")),
        &language,
        fallback,
    )
    .and_then(|relative| read_resource(Some(relative)));
    Ok(DistributionLegal {
        locale: language,
        copyright,
        distribution_license,
        notice,
    })
}

#[tauri::command]
pub fn nota_distribution_branding(app: tauri::AppHandle) -> Result<DistributionBranding> {
    let Some(resource_dir) = app.path().resource_dir().ok() else {
        return Ok(DistributionBranding {
            logo_svg: None,
            primary_color: None,
        });
    };
    let profile_path = resource_dir.join(crate::distribution_profile::PROFILE_RESOURCE);
    let profile = match fs::read_to_string(&profile_path) {
        Ok(text) => serde_json::from_str::<serde_json::Value>(&text).ok(),
        Err(_) => None,
    };
    let logo_svg = profile
        .as_ref()
        .and_then(|profile| profile.pointer("/branding/logo"))
        .and_then(serde_json::Value::as_str)
        .and_then(|relative| {
            fs::read_to_string(resource_dir.join("distribution").join(relative)).ok()
        });
    let primary_color = profile
        .as_ref()
        .and_then(|profile| profile.pointer("/branding/primaryColor"))
        .and_then(serde_json::Value::as_str)
        .map(str::to_owned);
    Ok(DistributionBranding {
        logo_svg,
        primary_color,
    })
}
