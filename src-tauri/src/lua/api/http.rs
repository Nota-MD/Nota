use std::time::Duration;

use mlua::{Lua, Table, Value};

use super::{lua_err, lua_to_json, mlua_to_nota};
use crate::error::{NotaError, Result as NotaResult};

const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);

const MAX_TIMEOUT: Duration = Duration::from_secs(180);

const MAX_RESPONSE_BYTES: u64 = 2 * 1024 * 1024;

const MAX_REQUEST_BYTES: usize = 1024 * 1024;

const MAX_REDIRECTS: u32 = 5;

const ALLOWED_METHODS: [&str; 6] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];

struct HttpResponse {
    code: u16,
    text: String,
}

enum RequestOutcome {
    Response(HttpResponse),

    Streamed {
        response: HttpResponse,
        chunk_count: usize,
        aborted: bool,
    },

    EnvironmentFailure(String),
}

pub fn build(lua: &Lua) -> NotaResult<Table> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let request = lua
        .create_function(move |lua, spec: Table| response_to_lua(lua, execute_request(lua, &spec)))
        .map_err(mlua_to_nota)?;
    t.set("request", request).map_err(mlua_to_nota)?;

    for (name, method) in [("get", "GET"), ("post", "POST")] {
        let f = lua
            .create_function(move |lua, spec: Value| {
                let spec = normalize_request(lua, spec, method)?;
                response_to_lua(lua, execute_request(lua, &spec))
            })
            .map_err(mlua_to_nota)?;
        t.set(name, f).map_err(mlua_to_nota)?;
    }

    let stream = lua
        .create_function(move |lua, (spec, receive_to): (Table, mlua::Function)| {
            response_to_lua(lua, stream_request(lua, &spec, &receive_to))
        })
        .map_err(mlua_to_nota)?;
    t.set("stream", stream).map_err(mlua_to_nota)?;

    Ok(t)
}

fn response_to_lua(lua: &Lua, r: NotaResult<RequestOutcome>) -> mlua::Result<Table> {
    let out = lua.create_table()?;
    let (response, stream) = match r {
        Err(e) => return Err(lua_err(e)),
        Ok(RequestOutcome::EnvironmentFailure(message)) => {
            out.set("ok", false)?;
            out.set("error", message)?;
            return Ok(out);
        }
        Ok(RequestOutcome::Response(response)) => (response, None),
        Ok(RequestOutcome::Streamed {
            response,
            chunk_count,
            aborted,
        }) => (response, Some((chunk_count, aborted))),
    };
    out.set("ok", true)?;
    out.set("code", response.code)?;
    if let Some((chunk_count, aborted)) = stream {
        out.set("chunks", chunk_count)?;

        if aborted {
            out.set("aborted", true)?;
        }
    }
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&response.text) {
        out.set("json", super::json_to_lua(lua, &v)?)?;
    }
    out.set("text", response.text)?;
    Ok(out)
}

fn normalize_request(lua: &Lua, spec: Value, method: &str) -> mlua::Result<Table> {
    match spec {
        Value::String(s) => {
            let t = lua.create_table()?;
            t.set("url", s)?;
            t.set("method", method)?;
            Ok(t)
        }
        Value::Table(t) => {
            if t.get::<Option<String>>("method")?.is_none() {
                t.set("method", method)?;
            }
            Ok(t)
        }
        other => Err(mlua::Error::RuntimeError(format!(
            "nota.http.{}(...) expects a URL string or request table, received {}",
            method.to_lowercase(),
            kind_line_name(&other)
        ))),
    }
}

fn has_content_type(headers: &Table) -> bool {
    headers
        .pairs::<String, Value>()
        .flatten()
        .any(|(k, _)| k.eq_ignore_ascii_case("content-type"))
}

fn build_request(lua: &Lua, spec: &Table) -> NotaResult<ureq::http::Request<Vec<u8>>> {
    let url: String = spec
        .get("url")
        .map_err(|_| NotaError::other("nota.http requires a `url` field"))?;
    check_address(&url)?;

    let method = spec
        .get::<Option<String>>("method")
        .ok()
        .flatten()
        .unwrap_or_else(|| "GET".to_owned())
        .to_ascii_uppercase();
    if !ALLOWED_METHODS.contains(&method.as_str()) {
        return Err(NotaError::other(format!(
            "Unsupported HTTP method `{method}`; allowed methods: {}",
            ALLOWED_METHODS.join(" / ")
        )));
    }

    let mut req = ureq::http::Request::builder()
        .method(method.as_str())
        .uri(&url);

    req = req.header("user-agent", format!("Nota/{}", env!("CARGO_PKG_VERSION")));

    let mut is_json = false;
    let header_table = spec.get::<Option<Table>>("headers").ok().flatten();
    let has_content_type = header_table.as_ref().is_some_and(has_content_type);
    if let Some(headers) = header_table {
        for pair in headers.pairs::<String, Value>() {
            let (k, v) = pair.map_err(mlua_to_nota)?;

            let vs = match v {
                Value::String(s) => s.to_string_lossy().to_string(),
                Value::Integer(i) => i.to_string(),
                Value::Number(n) => n.to_string(),
                Value::Boolean(b) => b.to_string(),
                Value::Nil => continue,
                other => {
                    return Err(NotaError::other(format!(
                        "Header `{k}` has type {}; only string, number, and boolean values are supported",
                        kind_line_name(&other)
                    )))
                }
            };
            req = req.header(k.as_str(), vs);
        }
    }

    let mut body: Vec<u8> = Vec::new();
    match spec.get::<Value>("body") {
        Err(_) | Ok(Value::Nil) => {}
        Ok(Value::String(s)) => body = s.as_bytes().to_vec(),
        Ok(Value::Table(t)) => {
            let json = lua_to_json(lua, Value::Table(t)).map_err(mlua_to_nota)?;
            body = serde_json::to_vec(&json).map_err(|e| {
                NotaError::other(format!("Could not encode the request body as JSON: {e}"))
            })?;
            is_json = true;
        }
        Ok(other) => {
            return Err(NotaError::other(format!(
                "The request body must be text or a table encoded as JSON, not {}",
                kind_line_name(&other)
            )))
        }
    }
    if body.len() > MAX_REQUEST_BYTES {
        return Err(NotaError::other(format!(
            "The request body is {} bytes, above the {MAX_REQUEST_BYTES} byte limit",
            body.len()
        )));
    }
    if is_json && !has_content_type {
        req = req.header("content-type", "application/json");
    }

    let request_data = req
        .body(body)
        .map_err(|e| NotaError::other(format!("Could not build the request: {e}")))?;
    Ok(request_data)
}

fn build_agent(spec: &Table) -> NotaResult<ureq::Agent> {
    let timeout = request_timeout(spec)?;
    Ok(ureq::Agent::new_with_config(
        ureq::Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(MAX_REDIRECTS)
            .timeout_global(None)
            .timeout_per_call(None)
            .timeout_resolve(Some(timeout))
            .timeout_connect(Some(timeout))
            .timeout_send_request(Some(timeout))
            .timeout_recv_response(None)
            .timeout_recv_body(Some(timeout))
            .user_agent(format!("Nota/{}", env!("CARGO_PKG_VERSION")))
            .build(),
    ))
}

fn execute_request(lua: &Lua, spec: &Table) -> NotaResult<RequestOutcome> {
    let request_data = build_request(lua, spec)?;
    let timeout = request_timeout(spec)?;

    let mut resp = match build_agent(spec)?.run(request_data) {
        Ok(r) => r,
        Err(e) => {
            return Ok(RequestOutcome::EnvironmentFailure(format!(
                "Request failed: {e}"
            )))
        }
    };

    let code = resp.status().as_u16();
    let text = match resp
        .body_mut()
        .with_config()
        .limit(MAX_RESPONSE_BYTES)
        .read_to_string()
    {
        Ok(t) => t,
        Err(e) => {
            return Ok(RequestOutcome::EnvironmentFailure(read_error_message(
                &e, timeout,
            )))
        }
    };

    Ok(RequestOutcome::Response(HttpResponse { code, text }))
}

fn read_error_message(e: &ureq::Error, timeout: Duration) -> String {
    match e {
        ureq::Error::BodyExceedsLimit(_) => {
            format!("The response body exceeded the {MAX_RESPONSE_BYTES} byte limit: {e}")
        }

        ureq::Error::Timeout(_) => format!(
            "Timed out reading the response after {} seconds without new data: {e}",
            timeout.as_secs()
        ),
        _ => format!("Could not read the response: {e}"),
    }
}

fn read_io_error_message(e: &std::io::Error, timeout: Duration) -> String {
    match e.kind() {
        std::io::ErrorKind::TimedOut => {
            format!(
                "Timed out reading the response after {} seconds without new data: {e}",
                timeout.as_secs()
            )
        }
        _ => {
            let message = e.to_string();
            if message.contains("BodyExceedsLimit") || message.contains("limit") {
                format!("The response body exceeded the {MAX_RESPONSE_BYTES} byte limit: {e}")
            } else {
                format!("Could not read the response: {e}")
            }
        }
    }
}

fn stream_request(
    lua: &Lua,
    spec: &Table,
    receive_to: &mlua::Function,
) -> NotaResult<RequestOutcome> {
    let request_data = build_request(lua, spec)?;
    let timeout = request_timeout(spec)?;

    let mut resp = match build_agent(spec)?.run(request_data) {
        Ok(r) => r,
        Err(e) => {
            return Ok(RequestOutcome::EnvironmentFailure(format!(
                "Request failed: {e}"
            )))
        }
    };

    let code = resp.status().as_u16();
    let mut reader = resp
        .body_mut()
        .with_config()
        .limit(MAX_RESPONSE_BYTES)
        .reader();

    let mut full_body = String::new();
    let mut pending_bytes: Vec<u8> = Vec::new();
    let mut chunk_count = 0usize;
    let mut buffer = [0u8; 8192];

    loop {
        let n = match std::io::Read::read(&mut reader, &mut buffer) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                return Ok(RequestOutcome::EnvironmentFailure(read_io_error_message(
                    &e, timeout,
                )))
            }
        };
        pending_bytes.extend_from_slice(&buffer[..n]);

        while let Some(value_2) = take_complete_utf8_chunk(&mut pending_bytes) {
            chunk_count += 1;
            full_body.push_str(&value_2);

            let callback_result: Value = receive_to.call(value_2).map_err(mlua_to_nota)?;
            if matches!(callback_result, Value::Boolean(false)) {
                return Ok(RequestOutcome::Streamed {
                    response: HttpResponse {
                        code,
                        text: full_body,
                    },
                    chunk_count,
                    aborted: true,
                });
            }
        }
    }

    if !pending_bytes.is_empty() {
        let position_2 = String::from_utf8_lossy(&pending_bytes).into_owned();
        chunk_count += 1;
        full_body.push_str(&position_2);
        let callback_result: Value = receive_to.call(position_2).map_err(mlua_to_nota)?;
        if matches!(callback_result, Value::Boolean(false)) {
            return Ok(RequestOutcome::Streamed {
                response: HttpResponse {
                    code,
                    text: full_body,
                },
                chunk_count,
                aborted: true,
            });
        }
    }

    Ok(RequestOutcome::Streamed {
        response: HttpResponse {
            code,
            text: full_body,
        },
        chunk_count,
        aborted: false,
    })
}

fn take_complete_utf8_chunk(buf: &mut Vec<u8>) -> Option<String> {
    if buf.is_empty() {
        return None;
    }
    match std::str::from_utf8(buf) {
        Ok(s) => {
            let out = s.to_owned();
            buf.clear();
            Some(out)
        }
        Err(e) => {
            let ok = e.valid_up_to();
            match e.error_len() {
                None => {
                    if ok == 0 {
                        return None;
                    }
                    let out = String::from_utf8_lossy(&buf[..ok]).into_owned();
                    buf.drain(..ok);
                    Some(out)
                }
                Some(broken) => {
                    let mut out = String::from_utf8_lossy(&buf[..ok]).into_owned();
                    out.push('\u{FFFD}');
                    buf.drain(..ok + broken);
                    Some(out)
                }
            }
        }
    }
}

fn request_timeout(spec: &Table) -> NotaResult<Duration> {
    let ms = spec.get::<Option<u64>>("timeout_ms").ok().flatten();
    let Some(ms) = ms else {
        return Ok(DEFAULT_TIMEOUT);
    };
    if ms == 0 {
        return Err(NotaError::other("timeout_ms cannot be 0"));
    }
    Ok(Duration::from_millis(ms).min(MAX_TIMEOUT))
}

fn check_address(url: &str) -> NotaResult<()> {
    let Some((scheme, rest)) = url.split_once("://") else {
        return Err(NotaError::other(format!(
            "URL `{url}` has no scheme; use `https://...` (local services may use `http://127.0.0.1:...`)"
        )));
    };

    match scheme.to_ascii_lowercase().as_str() {
        "https" => Ok(()),
        "http" => {
            let main_record = get_main_record(rest);
            if is_return_replace(&main_record) {
                Ok(())
            } else {
                Err(NotaError::other(format!(
                    "Refusing a plaintext request to `{main_record}`: `http://` is limited to loopback addresses (127.0.0.1, localhost, ::1); use `https://` for other hosts"
                )))
            }
        }
        other => Err(NotaError::other(format!(
            "Unsupported scheme `{other}://`; use HTTPS or HTTP on a loopback address"
        ))),
    }
}

fn get_main_record(rest: &str) -> String {
    let authority = rest.split(['/', '?', '#']).next().unwrap_or(rest);

    let host = authority.rsplit('@').next().unwrap_or(authority);

    if let Some(inside) = host.strip_prefix('[') {
        return inside
            .split(']')
            .next()
            .unwrap_or(inside)
            .to_ascii_lowercase();
    }
    host.split(':').next().unwrap_or(host).to_ascii_lowercase()
}

fn is_return_replace(host: &str) -> bool {
    matches!(host, "localhost" | "127.0.0.1" | "::1")
}

fn kind_line_name(v: &Value) -> &'static str {
    match v {
        Value::Nil => "nil",
        Value::Boolean(_) => "boolean",
        Value::Integer(_) | Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Table(_) => "table",
        Value::Function(_) => "function",
        Value::Thread(_) => "coroutine",
        Value::UserData(_) | Value::LightUserData(_) => "host object",
        _ => "an unknown value",
    }
}

#[cfg(test)]
mod tests;
