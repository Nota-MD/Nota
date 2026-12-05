use serde_json::Value;
use tauri::Manager;

use super::DevBridge;

pub fn validate_input_play(params: &Value) -> std::result::Result<(), String> {
    let actions = params
        .get("actions")
        .and_then(Value::as_array)
        .ok_or_else(|| "input.play requires an actions array".to_string())?;
    if actions.is_empty() || actions.len() > 10_000 {
        return Err("input.play accepts between 1 and 10000 actions".to_string());
    }
    let mut text_size = 0_usize;
    for action in actions {
        let kind = action
            .get("type")
            .and_then(Value::as_str)
            .ok_or_else(|| "Every input action requires a type".to_string())?;
        match kind {
            "text" => {
                let text = action
                    .get("text")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "text actions require text".to_string())?;
                text_size = text_size.saturating_add(text.len());
            }
            "key" | "shortcut" | "wait" | "focus" | "click" | "command" => {}
            other => return Err(format!("Unknown input action type: {other}")),
        }
    }
    if text_size > 1_000_000 {
        return Err("input.play text exceeds 1000000 bytes".to_string());
    }
    Ok(())
}

pub fn validate_input_record_start(params: &Value) -> std::result::Result<(), String> {
    for (name, minimum, maximum) in [
        ("maxActions", 1_u64, 10_000_u64),
        ("maxDurationMs", 1_000_u64, 900_000_u64),
        ("waitThresholdMs", 0_u64, 2_000_u64),
    ] {
        let Some(value) = params.get(name) else {
            continue;
        };
        let number = value
            .as_u64()
            .ok_or_else(|| format!("input.record.start {name} must be an integer"))?;
        if number < minimum || number > maximum {
            return Err(format!(
                "input.record.start {name} must be between {minimum} and {maximum}"
            ));
        }
    }
    Ok(())
}

pub fn recording_session_id(params: &Value) -> std::result::Result<String, String> {
    let id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .ok_or_else(|| "input recording requires sessionId".to_string())?;
    if id.is_empty()
        || id.len() > 128
        || !id
            .chars()
            .all(|value| value.is_ascii_alphanumeric() || value == '-')
    {
        return Err("input recording sessionId is invalid".to_string());
    }
    Ok(id.to_string())
}

pub(super) fn run_recording_rpc(
    app: tauri::AppHandle,
    method: &str,
    params: &Value,
) -> Option<std::result::Result<Value, String>> {
    let command = match method {
        "input.record.start" => {
            if let Err(error) = validate_input_record_start(params) {
                return Some(Err(error));
            }
            "nota_host_input_record_start"
        }
        "input.record.stop" | "input.record.cancel" => {
            if let Err(error) = recording_session_id(params) {
                return Some(Err(error));
            }
            if method.ends_with("stop") {
                "nota_host_input_record_stop"
            } else {
                "nota_host_input_record_cancel"
            }
        }
        _ => return None,
    };
    let Some(bridge) = app.try_state::<DevBridge>() else {
        return Some(Err("Developer bridge state is not ready".to_string()));
    };
    Some(bridge.invoke_frontend(&app, command, params.clone()))
}

#[cfg(test)]
mod tests {
    use super::{recording_session_id, validate_input_play, validate_input_record_start};
    use serde_json::json;

    #[test]
    fn accepts_supported_actions() {
        let params = json!({
            "actions": [
                {"type": "focus"},
                {"type": "text", "text": "# Nota"},
                {"type": "key", "key": "Enter"},
                {"type": "shortcut", "keys": "Ctrl+B"},
                {"type": "wait", "ms": 50},
                {"type": "click", "selector": ".menu"},
                {"type": "command", "name": "h1"}
            ]
        });
        assert!(validate_input_play(&params).is_ok());
    }

    #[test]
    fn rejects_empty_unknown_and_oversized_scripts() {
        assert!(validate_input_play(&json!({"actions": []})).is_err());
        assert!(validate_input_play(&json!({
            "actions": [{"type": "unknown"}]
        }))
        .is_err());
        assert!(validate_input_play(&json!({
            "actions": [{"type": "text", "text": "x".repeat(1_000_001)}]
        }))
        .is_err());
    }

    #[test]
    fn recording_options_and_session_ids_are_bounded() {
        assert!(validate_input_record_start(&json!({
            "maxActions": 100,
            "maxDurationMs": 1000,
            "waitThresholdMs": 80
        }))
        .is_ok());
        assert!(validate_input_record_start(&json!({"maxActions": 0})).is_err());
        assert!(recording_session_id(&json!({"sessionId": "123e4567-e89b-12d3-a456"})).is_ok());
        assert!(recording_session_id(&json!({"sessionId": "../bad"})).is_err());
    }
}
