use super::*;

#[test]
fn allows_https_and_loopback_http_only() {
    for ok in [
        "https://api.anthropic.com/v1/messages",
        "https://example.com",
        "http://127.0.0.1:11434/api/chat",
        "http://localhost:1234/v1/chat/completions",
        "http://[::1]:8080/x",
        "http://LOCALHOST:1/x",
    ] {
        assert!(
            check_address(ok).is_ok(),
            "`{ok}` should be allowed but was rejected"
        );
    }

    for bad in [
        "http://api.anthropic.com/v1/messages",
        "http://192.168.1.10:8080/",
        "http://0.0.0.0:8080/",
        "ftp://example.com/x",
        "file:///etc/passwd",
        "api.anthropic.com",
    ] {
        assert!(
            check_address(bad).is_err(),
            "`{bad}` should be rejected but was allowed"
        );
    }
}

#[test]
fn get_main_record_strips_port_path_and_userinfo() {
    assert_eq!(get_main_record("example.com/a/b?c#d"), "example.com");
    assert_eq!(get_main_record("example.com:8443/a"), "example.com");
    assert_eq!(get_main_record("user:pw@example.com/a"), "example.com");
    assert_eq!(get_main_record("[::1]:8080/x"), "::1");
    assert_eq!(get_main_record("Example.COM"), "example.com");

    assert_eq!(get_main_record("127.0.0.1@evil.com/x"), "evil.com");
}

#[test]
fn rejects_lookalike_loopback_hosts() {
    for host in ["127.0.0.1.evil.com", "localhost.evil.com", "notlocalhost"] {
        assert!(
            !is_return_replace(host),
            "`{host}` was treated as a loopback address"
        );
    }
    assert!(is_return_replace("127.0.0.1"));
    assert!(is_return_replace("localhost"));
    assert!(is_return_replace("::1"));
}

#[test]
fn allowed_methods_cover_supported_http_methods() {
    assert!(ALLOWED_METHODS.contains(&"GET"));
    assert!(ALLOWED_METHODS.contains(&"POST"));
    assert!(!ALLOWED_METHODS.contains(&"CONNECT"));
    assert!(!ALLOWED_METHODS.contains(&"TRACE"));
}

#[test]
fn request_timeout_is_clamped_to_maximum() {
    let lua = Lua::new();
    let t = lua.create_table().unwrap();
    assert_eq!(request_timeout(&t).unwrap(), DEFAULT_TIMEOUT);

    t.set("timeout_ms", 5_000u64).unwrap();
    assert_eq!(request_timeout(&t).unwrap(), Duration::from_secs(5));

    t.set("timeout_ms", 600_000u64).unwrap();
    assert_eq!(
        request_timeout(&t).unwrap(),
        MAX_TIMEOUT,
        "an oversized timeout should be clamped to the maximum"
    );

    t.set("timeout_ms", 0u64).unwrap();
    assert!(
        request_timeout(&t).is_err(),
        "a zero timeout is invalid and should fail"
    );
}

#[test]
fn normalize_request_fills_and_preserves_method() {
    let lua = Lua::new();

    let t = normalize_request(
        &lua,
        Value::String(lua.create_string("https://x/").unwrap()),
        "GET",
    )
    .unwrap();
    assert_eq!(t.get::<String>("url").unwrap(), "https://x/");
    assert_eq!(t.get::<String>("method").unwrap(), "GET");

    let spec = lua.create_table().unwrap();
    spec.set("url", "https://y/").unwrap();
    normalize_request(&lua, Value::Table(spec.clone()), "POST").unwrap();
    assert_eq!(spec.get::<String>("method").unwrap(), "POST");

    let spec2 = lua.create_table().unwrap();
    spec2.set("url", "https://z/").unwrap();
    spec2.set("method", "PUT").unwrap();
    let t = normalize_request(&lua, Value::Table(spec2), "POST").unwrap();
    assert_eq!(t.get::<String>("method").unwrap(), "PUT");

    assert!(normalize_request(&lua, Value::Integer(1), "GET").is_err());
}

#[test]
fn has_content_type_detects_header_case_insensitively() {
    let lua = Lua::new();

    let empty = lua.create_table().unwrap();
    assert!(!has_content_type(&empty));

    let other = lua.create_table().unwrap();
    other.set("authorization", "Bearer sk-x").unwrap();
    assert!(!has_content_type(&other));

    let large_write = lua.create_table().unwrap();
    large_write
        .set("Content-Type", "application/json; charset=utf-8")
        .unwrap();
    assert!(has_content_type(&large_write));

    let small_write = lua.create_table().unwrap();
    small_write.set("content-type", "text/plain").unwrap();
    assert!(has_content_type(&small_write));
}

#[test]
fn response_parses_json_for_get() {
    let lua = Lua::new();
    let t = response_to_lua(
        &lua,
        Ok(RequestOutcome::Response(HttpResponse {
            code: 200,
            text: "{\"choices\":[{\"message\":{\"content\":\"\u{4f60}\u{597d}\"}},{\"message\":{\"content\":\"\u{7b2c}\u{4e8c}\"}}],\"ok\":true}"
                .to_owned(),
        })),
    )
    .unwrap();

    assert_eq!(t.get::<u16>("code").unwrap(), 200);
    let json = t.get::<Table>("json").unwrap();
    assert_eq!(json.get::<bool>("ok").unwrap(), true);
    let choices = json.get::<Table>("choices").unwrap();
    assert_eq!(
        choices.raw_len(),
        2,
        "both elements must be present; none may be dropped"
    );
    assert_eq!(
        choices
            .get::<Table>(1)
            .unwrap()
            .get::<Table>("message")
            .unwrap()
            .get::<String>("content")
            .unwrap(),
        "\u{4f60}\u{597d}"
    );
}

#[test]
fn non_json_response_has_no_json_field() {
    let lua = Lua::new();
    let t = response_to_lua(
        &lua,
        Ok(RequestOutcome::Response(HttpResponse {
            code: 502,
            text: "<html>502 Bad Gateway</html>".to_owned(),
        })),
    )
    .unwrap();

    assert_eq!(t.get::<u16>("code").unwrap(), 502);
    assert!(
        matches!(t.get::<Value>("json").unwrap(), Value::Nil),
        "HTML must not be parsed as JSON"
    );
    assert_eq!(
        t.get::<String>("text").unwrap(),
        "<html>502 Bad Gateway</html>"
    );
}

#[test]
fn environment_failure_returns_table_not_lua_error() {
    let lua = Lua::new();
    let t = response_to_lua(
        &lua,
        Ok(RequestOutcome::EnvironmentFailure(
            "request failed: connection refused".to_owned(),
        )),
    )
    .expect("environment failures must not become Lua errors");

    assert_eq!(t.get::<bool>("ok").unwrap(), false);
    assert_eq!(
        t.get::<String>("error").unwrap(),
        "request failed: connection refused"
    );

    assert!(matches!(t.get::<Value>("code").unwrap(), Value::Nil));
    assert!(matches!(t.get::<Value>("text").unwrap(), Value::Nil));
}

#[test]
fn programmer_error_propagates() {
    let lua = Lua::new();
    let e = response_to_lua(&lua, Err(NotaError::other("unsupported `TRACE` method")));
    assert!(e.is_err(), "programmer errors must propagate to the caller");
}

#[test]
fn http_error_status_is_not_a_failure() {
    let lua = Lua::new();
    let t = response_to_lua(
        &lua,
        Ok(RequestOutcome::Response(HttpResponse {
            code: 404,
            text: "not found".to_owned(),
        })),
    )
    .unwrap();

    assert_eq!(t.get::<bool>("ok").unwrap(), true);
    assert_eq!(t.get::<u16>("code").unwrap(), 404);
}

fn start_test_server(
    item_should_header: String,
    block_list: Vec<Vec<u8>>,
) -> (String, std::thread::JoinHandle<()>) {
    use std::io::{Read as _, Write as _};
    let check_listen =
        std::net::TcpListener::bind("127.0.0.1:0").expect("could not bind a loopback port");
    let address_2 = check_listen.local_addr().unwrap();
    let handle_receive = std::thread::spawn(move || {
        let (mut link, _) = check_listen.accept().expect("nobody connected");

        let mut to_drop = [0u8; 4096];
        let _ = link.read(&mut to_drop);
        link.write_all(item_should_header.as_bytes()).unwrap();
        link.flush().unwrap();
        for value_2 in block_list {
            link.write_all(&value_2).unwrap();
            link.flush().unwrap();
            std::thread::sleep(Duration::from_millis(20));
        }
        let _ = link.shutdown(std::net::Shutdown::Write);

        while let Ok(n) = link.read(&mut to_drop) {
            if n == 0 {
                break;
            }
        }
    });
    (
        format!("http://{address_2}/v1/chat/completions"),
        handle_receive,
    )
}

fn partition_body(question: &str) -> (String, Vec<Vec<u8>>) {
    let header = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: {}\r\n\r\n",
        question.len()
    );

    let block_list = question.as_bytes().chunks(8).map(|c| c.to_vec()).collect();
    (header, block_list)
}

fn recording_callback() -> (
    std::sync::Arc<std::sync::Mutex<Vec<String>>>,
    Lua,
    mlua::Function,
) {
    use std::sync::{Arc, Mutex};
    let lua = Lua::new();
    let frame = Arc::new(Mutex::new(Vec::new()));
    let frame_2 = frame.clone();
    let f = lua
        .create_function(move |_, value_2: String| {
            frame_2.lock().unwrap().push(value_2);
            Ok(())
        })
        .unwrap();
    (frame, lua, f)
}

#[test]
fn streaming_delivers_complete_utf8_chunks() {
    let question = "data: {\"choices\":[{\"delta\":{\"content\":\"hello, world\"}}]}\n\n\
              data: {\"choices\":[{\"delta\":{\"content\":\"goodbye\"}}]}\n\n\
              data: [DONE]\n\n";
    let (header, block_list) = partition_body(question);
    let (address_2, handle_receive) = start_test_server(header, block_list);

    let (frame, lua, f) = recording_callback();
    let spec = lua.create_table().unwrap();
    spec.set("url", address_2).unwrap();
    spec.set("method", "POST").unwrap();

    let land = stream_request(&lua, &spec, &f).unwrap();
    let (response, chunk_count, aborted) = match land {
        super::RequestOutcome::Streamed {
            response,
            chunk_count,
            aborted,
        } => (response, chunk_count, aborted),
        _ => panic!("expected a streamed response"),
    };
    handle_receive.join().unwrap();

    assert_eq!(response.code, 200);
    assert!(!aborted);
    assert_eq!(
        response.text, question,
        "the accumulated text must exactly match the response body"
    );
    let block_list = frame.lock().unwrap();
    assert_eq!(
        block_list.concat(),
        question,
        "the concatenated callback chunks must exactly match the response body"
    );
    assert!(
        chunk_count >= 3,
        "expected about {} chunks; got {chunk_count}, which suggests the body was buffered",
        question.len() / 8
    );

    for (i, value_2) in block_list.iter().enumerate() {
        assert!(
            !value_2.contains('\u{FFFD}'),
            "chunk {i} contains a replacement character: {value_2:?}"
        );
    }
}

#[test]
fn streaming_respects_total_timeout() {
    let value_2 = 30;
    let question: String = (0..value_2)
        .map(|i| format!("data: {{\"i\":{i}}}\n\n"))
        .collect();
    let header = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: {}\r\n\r\n",
        question.len()
    );
    let block_list: Vec<Vec<u8>> = question
        .as_bytes()
        .chunks(question.len() / value_2)
        .map(|c| c.to_vec())
        .collect();

    let (address_2, handle_receive) = start_test_server(header, block_list);

    let (frame, lua, f) = recording_callback();
    let spec = lua.create_table().unwrap();
    spec.set("url", address_2).unwrap();
    spec.set("method", "POST").unwrap();

    spec.set("timeout_ms", 600).unwrap();

    let start = std::time::Instant::now();
    let land = stream_request(&lua, &spec, &f).unwrap();
    let elapsed = start.elapsed();
    let (response, chunk_count, aborted) = match land {
        super::RequestOutcome::Streamed {
            response,
            chunk_count,
            aborted,
        } => (response, chunk_count, aborted),
        super::RequestOutcome::EnvironmentFailure(render) => {
            panic!("request should not fail: {render}")
        }
        _ => panic!("expected a streamed response"),
    };
    let _ = handle_receive.join();

    assert_eq!(response.code, 200);
    assert!(!aborted, "no chunk should be dropped");
    assert_eq!(response.text, question, "the full body must be complete");
    assert_eq!(frame.lock().unwrap().concat(), question);
    assert!(
        chunk_count >= value_2,
        "expected about {value_2} chunks; got {chunk_count}, which suggests the stream was cut off"
    );

    assert!(
        elapsed > Duration::from_millis(600),
        "this case requires the total duration to exceed the timeout; measured only {elapsed:?}"
    );
}

#[test]
fn callback_false_aborts_stream() {
    let question = "chunk one\nchunk two\nchunk three\nchunk four\nchunk five\nchunk six\nchunk seven\nchunk eight\n";
    let (header, block_list) = partition_body(question);
    let (address_2, handle_receive) = start_test_server(header, block_list);

    let lua = Lua::new();
    let receive_to = lua.create_function(|_, _chunk: String| Ok(false)).unwrap();
    let spec = lua.create_table().unwrap();
    spec.set("url", address_2).unwrap();
    spec.set("method", "POST").unwrap();

    let land = stream_request(&lua, &spec, &receive_to).unwrap();
    let (response, chunk_count, aborted) = match land {
        super::RequestOutcome::Streamed {
            response,
            chunk_count,
            aborted,
        } => (response, chunk_count, aborted),
        _ => panic!("expected a streamed response"),
    };

    assert!(
        aborted,
        "the callback returned false, so `aborted` must be true"
    );
    assert_eq!(chunk_count, 1, "no chunk may be delivered after abort");
    assert_eq!(
        response.text,
        &question[..response.text.len()],
        "the accumulated text must contain only what was received before abort"
    );
    assert!(
        response.text.len() < question.len(),
        "abort must happen early; the full body must not be complete"
    );

    drop(handle_receive);
}

#[test]
fn stream_result_exposes_aborted_only_when_aborted() {
    let lua = Lua::new();

    let receive_complete = response_to_lua(
        &lua,
        Ok(RequestOutcome::Streamed {
            response: HttpResponse {
                code: 200,
                text: "abc".to_owned(),
            },
            chunk_count: 3,
            aborted: false,
        }),
    )
    .unwrap();
    assert_eq!(receive_complete.get::<bool>("ok").unwrap(), true);
    assert_eq!(receive_complete.get::<usize>("chunks").unwrap(), 3);
    assert!(
        matches!(receive_complete.get::<Value>("aborted").unwrap(), Value::Nil),
        "without an abort there must be no `aborted` key; `if r.aborted` would treat false as not aborted, but `if r.aborted ~= nil` treats false as aborted"
    );

    let middle_long = response_to_lua(
        &lua,
        Ok(RequestOutcome::Streamed {
            response: HttpResponse {
                code: 200,
                text: "ab".to_owned(),
            },
            chunk_count: 2,
            aborted: true,
        }),
    )
    .unwrap();
    assert_eq!(middle_long.get::<bool>("aborted").unwrap(), true);
    assert_eq!(middle_long.get::<usize>("chunks").unwrap(), 2);

    let one_word = response_to_lua(
        &lua,
        Ok(RequestOutcome::Response(HttpResponse {
            code: 200,
            text: "x".to_owned(),
        })),
    )
    .unwrap();
    assert!(matches!(
        one_word.get::<Value>("chunks").unwrap(),
        Value::Nil
    ));
}

#[test]
fn take_complete_utf8_chunk_handles_boundaries() {
    let mut b = "你好".as_bytes().to_vec();
    assert_eq!(take_complete_utf8_chunk(&mut b).unwrap(), "你好");
    assert!(b.is_empty());
    assert!(
        take_complete_utf8_chunk(&mut b).is_none(),
        "an empty buffer yields None"
    );

    let mut b = Vec::new();
    b.extend_from_slice("ab".as_bytes());
    b.extend_from_slice(&"好".as_bytes()[..2]);
    assert_eq!(take_complete_utf8_chunk(&mut b).unwrap(), "ab");
    assert_eq!(
        b.len(),
        2,
        "the remaining partial character must stay in the buffer for the next chunk"
    );
    assert!(
        take_complete_utf8_chunk(&mut b).is_none(),
        "with only half a character nothing is emitted; wait rather than guess"
    );

    b.push("好".as_bytes()[2]);
    assert_eq!(take_complete_utf8_chunk(&mut b).unwrap(), "好");

    let mut b = vec![b'a', 0xFF, 0xFE, b'b'];
    let mut full_not = String::new();
    while let Some(s) = take_complete_utf8_chunk(&mut b) {
        full_not.push_str(&s);
    }
    assert_eq!(full_not, "a\u{FFFD}\u{FFFD}b");
    assert!(
        b.is_empty(),
        "invalid bytes must be consumed, not stuck in the buffer"
    );
}

#[test]
fn stream_requires_callback_argument() {
    let lua = Lua::new();
    let http = build(&lua).unwrap();
    assert!(
        matches!(http.get::<Value>("stream").unwrap(), Value::Function(_)),
        "`nota.http.stream` must be present in the table"
    );

    let normalize = lua.create_table().unwrap();
    normalize.set("url", "http://127.0.0.1:1/x").unwrap();
    let f = http.get::<mlua::Function>("stream").unwrap();
    assert!(
        f.call::<Value>(normalize).is_err(),
        "a missing callback argument must fail"
    );
}
