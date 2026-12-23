use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mlua::{Lua, Table, Value};
use serde_json::{json, Value as JsonValue};

use super::{json_to_lua, lua_to_json, mlua_to_nota};
use crate::error::Result as NotaResult;

const PROTOCOL_VERSION: &str = "2025-06-18";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_RESPONSE_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Default)]
struct Session {
    session_id: Option<String>,
    next_id: u64,
    initialized: bool,
}

#[derive(Default)]
struct Client {
    sessions: Mutex<HashMap<String, Session>>,
}

enum Outcome {
    Result(JsonValue),
    Failure(String),
}

pub fn build(lua: &Lua) -> NotaResult<Table> {
    let table = lua.create_table().map_err(mlua_to_nota)?;
    let client = Arc::new(Client::default());

    let request_client = client.clone();
    let request = lua
        .create_function(move |lua, (url, method, params): (String, String, Option<Value>)| {
            validate_local_url(&url)?;
            validate_method(&method)?;
            let params = match params {
                Some(value) => lua_to_json(lua, value)?,
                None => JsonValue::Null,
            };
            Ok(response_table(
                lua,
                request_client.request(&url, &method, params),
            )?)
        })
        .map_err(mlua_to_nota)?;
    table.set("request", request).map_err(mlua_to_nota)?;

    let tools_client = client.clone();
    let tools = lua
        .create_function(move |lua, url: String| {
            validate_local_url(&url)?;
            let outcome = tools_client.request(&url, "tools/list", json!({}));
            let table = response_table(lua, outcome)?;
            if table.get::<bool>("ok").unwrap_or(false) {
                let result: Option<Table> = table.get("result").ok();
                if let Some(result) = result {
                    if let Ok(tools) = result.get::<Value>("tools") {
                        table.set("tools", tools)?;
                    }
                }
            }
            Ok(table)
        })
        .map_err(mlua_to_nota)?;
    table.set("tools", tools).map_err(mlua_to_nota)?;

    let call_client = client;
    let call = lua
        .create_function(
            move |lua, (url, name, arguments): (String, String, Option<Value>)| {
                validate_local_url(&url)?;
                if name.is_empty() {
                    return Err(mlua::Error::RuntimeError(
                        "nota.mcp.call requires a non-empty tool name".to_owned(),
                    ));
                }
                let arguments = match arguments {
                    Some(value) => lua_to_json(lua, value)?,
                    None => json!({}),
                };
                if !arguments.is_object() {
                    return Err(mlua::Error::RuntimeError(
                        "nota.mcp.call arguments must be a table/object".to_owned(),
                    ));
                }
                Ok(response_table(
                    lua,
                    call_client.request(
                        &url,
                        "tools/call",
                        json!({ "name": name, "arguments": arguments }),
                    ),
                )?)
            },
        )
        .map_err(mlua_to_nota)?;
    table.set("call", call).map_err(mlua_to_nota)?;

    Ok(table)
}

impl Client {
    fn request(&self, url: &str, method: &str, params: JsonValue) -> Outcome {
        if let Err(error) = self.ensure_initialized(url) {
            return Outcome::Failure(error);
        }
        let (id, session_id) = self.next_request(url);
        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });
        match post_json(url, &payload, session_id.as_deref()) {
            Ok(reply) => decode_rpc_reply(&reply, id),
            Err(error) => Outcome::Failure(error),
        }
    }

    fn ensure_initialized(&self, url: &str) -> Result<(), String> {
        let (already, id) = {
            let mut sessions = self.sessions.lock().unwrap();
            let session = sessions.entry(url.to_owned()).or_default();
            session.next_id = session.next_id.max(1);
            let initialized = session.initialized;
            if initialized {
                (true, 0)
            } else {
                let id = session.next_id;
                session.next_id += 1;
                (false, id)
            }
        };
        if already {
            return Ok(());
        }
        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "initialize",
            "params": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {
                    "name": "Nota",
                    "version": env!("CARGO_PKG_VERSION"),
                },
            },
        });
        let reply = post_json(url, &payload, None)?;
        match decode_rpc_reply(&reply, id) {
            Outcome::Result(_) => {}
            Outcome::Failure(error) => return Err(error),
        }
        let initialized = json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized",
            "params": {},
        });
        post_json(url, &initialized, reply.session_id.as_deref())?;
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions.entry(url.to_owned()).or_default();
        session.session_id = reply.session_id;
        session.initialized = true;
        Ok(())
    }

    fn next_request(&self, url: &str) -> (u64, Option<String>) {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions.entry(url.to_owned()).or_default();
        if session.next_id == 0 {
            session.next_id = 1;
        }
        let id = session.next_id;
        session.next_id += 1;
        (id, session.session_id.clone())
    }
}

struct Reply {
    text: String,
    content_type: String,
    session_id: Option<String>,
}

fn post_json(
    url: &str,
    payload: &JsonValue,
    session_id: Option<&str>,
) -> Result<Reply, String> {
    let body = serde_json::to_vec(payload)
        .map_err(|error| format!("Could not encode the MCP request: {error}"))?;
    let agent = ureq::Agent::new_with_config(
        ureq::Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0)
            .timeout_global(Some(REQUEST_TIMEOUT))
            .user_agent(format!("Nota/{}", env!("CARGO_PKG_VERSION")))
            .build(),
    );
    let mut request = ureq::http::Request::builder()
        .method("POST")
        .uri(url)
        .header("content-type", "application/json")
        .header("accept", "application/json, text/event-stream");
    if let Some(session_id) = session_id {
        request = request.header("mcp-session-id", session_id);
    }
    let request = request
        .body(body)
        .map_err(|error| format!("Could not build the MCP request: {error}"))?;
    let mut response = agent
        .run(request)
        .map_err(|error| format!("Could not connect to the local MCP server: {error}"))?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let session_id = response
        .headers()
        .get("mcp-session-id")
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let text = response
        .body_mut()
        .with_config()
        .limit(MAX_RESPONSE_BYTES)
        .read_to_string()
        .map_err(|error| format!("Could not read the MCP response: {error}"))?;
    if status >= 400 {
        return Err(format!(
            "Local MCP server returned HTTP {status}: {}",
            text.trim()
        ));
    }
    Ok(Reply {
        text,
        content_type,
        session_id,
    })
}

fn decode_rpc_reply(reply: &Reply, id: u64) -> Outcome {
    let messages = if reply.content_type.contains("text/event-stream") {
        parse_sse_json(&reply.text)
    } else {
        serde_json::from_str::<JsonValue>(&reply.text)
            .map(|value| vec![value])
            .unwrap_or_default()
    };
    let Some(message) = messages
        .into_iter()
        .find(|message| message.get("id").and_then(JsonValue::as_u64) == Some(id))
    else {
        return Outcome::Failure("The local MCP server returned no response for this request".to_owned());
    };
    if let Some(error) = message.get("error") {
        let detail = error
            .get("message")
            .and_then(JsonValue::as_str)
            .unwrap_or("unknown MCP error");
        return Outcome::Failure(format!("MCP error: {detail}"));
    }
    Outcome::Result(message.get("result").cloned().unwrap_or(JsonValue::Null))
}

fn parse_sse_json(text: &str) -> Vec<JsonValue> {
    let mut messages = Vec::new();
    let mut data = Vec::new();
    for line in text.lines().chain(std::iter::once("")) {
        if let Some(value) = line.strip_prefix("data:") {
            data.push(value.trim_start());
        } else if line.is_empty() && !data.is_empty() {
            if let Ok(value) = serde_json::from_str::<JsonValue>(&data.join("\n")) {
                messages.push(value);
            }
            data.clear();
        }
    }
    messages
}

fn response_table(lua: &Lua, outcome: Outcome) -> mlua::Result<Table> {
    let table = lua.create_table()?;
    match outcome {
        Outcome::Result(result) => {
            table.set("ok", true)?;
            table.set("result", json_to_lua(lua, &result)?)?;
        }
        Outcome::Failure(error) => {
            table.set("ok", false)?;
            table.set("error", error)?;
        }
    }
    Ok(table)
}

fn validate_method(method: &str) -> mlua::Result<()> {
    if method.is_empty() || method.len() > 120 {
        return Err(mlua::Error::RuntimeError(
            "MCP methods must contain 1-120 characters".to_owned(),
        ));
    }
    if method
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || "/._-".contains(character))
    {
        return Ok(());
    }
    Err(mlua::Error::RuntimeError(format!(
        "Invalid MCP method `{method}`"
    )))
}

fn validate_local_url(url: &str) -> mlua::Result<()> {
    let Some((scheme, rest)) = url.split_once("://") else {
        return Err(mlua::Error::RuntimeError(
            "nota.mcp URLs must include http:// or https://".to_owned(),
        ));
    };
    if !matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https") {
        return Err(mlua::Error::RuntimeError(
            "nota.mcp accepts only local HTTP(S) servers".to_owned(),
        ));
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or(rest);
    let host = authority.rsplit('@').next().unwrap_or(authority);
    let host = if let Some(inside) = host.strip_prefix('[') {
        inside.split(']').next().unwrap_or(inside)
    } else {
        host.split(':').next().unwrap_or(host)
    };
    if matches!(host.to_ascii_lowercase().as_str(), "localhost" | "127.0.0.1" | "::1") {
        return Ok(());
    }
    Err(mlua::Error::RuntimeError(format!(
        "nota.mcp is restricted to localhost, 127.0.0.1, and ::1; refused `{host}`"
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read as _, Write as _};
    use std::net::TcpListener;

    #[test]
    fn only_loopback_mcp_urls_are_accepted() {
        for url in [
            "http://127.0.0.1:3000/mcp",
            "http://localhost:3000/mcp",
            "https://[::1]:3000/mcp",
        ] {
            assert!(validate_local_url(url).is_ok());
        }
        for url in [
            "http://example.com/mcp",
            "http://192.168.1.2/mcp",
            "file:///tmp/mcp",
            "localhost:3000/mcp",
        ] {
            assert!(validate_local_url(url).is_err());
        }
    }

    #[test]
    fn parses_json_and_sse_replies() {
        let reply = Reply {
            text: "{\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"tools\":[]}}".to_owned(),
            content_type: "application/json".to_owned(),
            session_id: None,
        };
        match decode_rpc_reply(&reply, 2) {
            Outcome::Result(value) => assert_eq!(value["tools"], json!([])),
            Outcome::Failure(error) => panic!("{error}"),
        }

        let sse = Reply {
            text: "event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":3,\"result\":{\"ok\":true}}\n\n".to_owned(),
            content_type: "text/event-stream".to_owned(),
            session_id: None,
        };
        match decode_rpc_reply(&sse, 3) {
            Outcome::Result(value) => assert_eq!(value["ok"], true),
            Outcome::Failure(error) => panic!("{error}"),
        }
    }

    #[test]
    fn initializes_a_session_and_calls_tools() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            for _ in 0..3 {
                let (mut stream, _) = listener.accept().unwrap();
                let mut bytes = Vec::new();
                let mut buffer = [0u8; 4096];
                let body = loop {
                    let count = stream.read(&mut buffer).unwrap();
                    if count == 0 {
                        break Vec::new();
                    }
                    bytes.extend_from_slice(&buffer[..count]);
                    let Some(split) = bytes.windows(4).position(|window| window == b"\r\n\r\n")
                    else {
                        continue;
                    };
                    let header = String::from_utf8_lossy(&bytes[..split]);
                    let length = header
                        .lines()
                        .find_map(|line| {
                            line.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .and_then(|value| value.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if bytes.len() >= split + 4 + length {
                        break bytes[split + 4..split + 4 + length].to_vec();
                    }
                };
                let request: JsonValue = serde_json::from_slice(&body).unwrap();
                let method = request["method"].as_str().unwrap_or("");
                let (status, extra, response) = match method {
                    "initialize" => (
                        "200 OK",
                        "mcp-session-id: test-session\r\n",
                        json!({
                            "jsonrpc": "2.0",
                            "id": request["id"],
                            "result": {
                                "protocolVersion": PROTOCOL_VERSION,
                                "capabilities": {},
                                "serverInfo": { "name": "test", "version": "1" },
                            },
                        }),
                    ),
                    "notifications/initialized" => ("202 Accepted", "", JsonValue::Null),
                    "tools/list" => (
                        "200 OK",
                        "",
                        json!({
                            "jsonrpc": "2.0",
                            "id": request["id"],
                            "result": { "tools": [{ "name": "echo" }] },
                        }),
                    ),
                    _ => ("404 Not Found", "", JsonValue::Null),
                };
                let body = if response.is_null() {
                    String::new()
                } else {
                    response.to_string()
                };
                let reply = format!(
                    "HTTP/1.1 {status}\r\ncontent-type: application/json\r\n{extra}content-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(reply.as_bytes()).unwrap();
                stream.flush().unwrap();
            }
        });

        let url = format!("http://{address}/mcp");
        let client = Client::default();
        match client.request(&url, "tools/list", json!({})) {
            Outcome::Result(result) => {
                assert_eq!(result["tools"][0]["name"], "echo");
            }
            Outcome::Failure(error) => panic!("{error}"),
        }
        server.join().unwrap();
    }
}
