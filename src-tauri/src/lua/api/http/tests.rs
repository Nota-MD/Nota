use super::*;

#[test]
fn https_is_default_and_plain_http_requires_an_explicit_declaration() {
    for ok in [
        "https://api.anthropic.com/v1/messages",
        "https://example.com",
    ] {
        assert!(
            check_address(ok, false).is_ok(),
            "`{ok}` should be allowed without an insecure-http declaration"
        );
    }

    for bad in [
        "http://api.anthropic.com/v1/messages",
        "http://127.0.0.1:11434/api/chat",
        "http://localhost:1234/v1/chat/completions",
        "http://192.168.1.10:8080/",
        "http://0.0.0.0:8080/",
        "ftp://example.com/x",
        "file:///etc/passwd",
        "api.anthropic.com",
    ] {
        assert!(
            check_address(bad, false).is_err(),
            "`{bad}` should require an explicit insecure-http declaration"
        );
    }

    assert!(check_address("http://127.0.0.1:11434/api/chat", true).is_ok());
    assert!(check_address("http://example.com/v1", true).is_ok());
}

#[test]
fn extracts_host_without_port_or_userinfo() {
    assert_eq!(request_origin("example.com/a/b?c#d"), "example.com");
    assert_eq!(request_origin("example.com:8443/a"), "example.com");
    assert_eq!(request_origin("user:pw@example.com/a"), "example.com");
    assert_eq!(request_origin("[::1]:8080/x"), "::1");
    assert_eq!(request_origin("Example.COM"), "example.com");

    assert_eq!(request_origin("127.0.0.1@evil.com/x"), "evil.com");
}

#[test]
fn recognizes_only_loopback_hosts() {
    for host in ["127.0.0.1.evil.com", "localhost.evil.com", "notlocalhost"] {
        assert!(!is_loopback_host(host), "`{host}` 被当成了回环");
    }
    assert!(is_loopback_host("127.0.0.1"));
    assert!(is_loopback_host("localhost"));
    assert!(is_loopback_host("::1"));
}

#[test]
fn allows_safe_http_methods() {
    assert!(ALLOWED_HTTP_METHODS.contains(&"GET"));
    assert!(ALLOWED_HTTP_METHODS.contains(&"POST"));
    assert!(!ALLOWED_HTTP_METHODS.contains(&"CONNECT"));
    assert!(!ALLOWED_HTTP_METHODS.contains(&"TRACE"));
}

#[test]
fn request_timeout_defaults_and_clamps() {
    let lua = Lua::new();
    let t = lua.create_table().unwrap();
    assert_eq!(overflow_is(&t).unwrap(), DEFAULT_REQUEST_TIMEOUT);

    t.set("timeout_ms", 5_000u64).unwrap();
    assert_eq!(overflow_is(&t).unwrap(), Duration::from_secs(5));

    t.set("timeout_ms", 600_000u64).unwrap();
    assert_eq!(
        overflow_is(&t).unwrap(),
        MAX_REQUEST_TIMEOUT,
        "超长的超时该被截到上限"
    );

    t.set("timeout_ms", 0u64).unwrap();
    assert!(overflow_is(&t).is_err(), "0 是没意义的超时，该报错");
}

#[test]
fn normalizes_request_url_and_method() {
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
fn detects_content_type_header() {
    let lua = Lua::new();

    let empty = lua.create_table().unwrap();
    assert!(!write_content_type(&empty));

    let other = lua.create_table().unwrap();
    other.set("authorization", "Bearer sk-x").unwrap();
    assert!(!write_content_type(&other));

    let large_write = lua.create_table().unwrap();
    large_write
        .set("Content-Type", "application/json; charset=utf-8")
        .unwrap();
    assert!(write_content_type(&large_write));

    let small_write = lua.create_table().unwrap();
    small_write.set("content-type", "text/plain").unwrap();
    assert!(write_content_type(&small_write));
}

#[test]
fn returns_parsed_json_response() {
    let lua = Lua::new();
    let t = request_response_table(
        &lua,
        Ok(RequestOutcome::Response(HttpResponse {
            code: 200,
            text: "{\"choices\":[{\"message\":{\"content\":\"你好\"}},{\"message\":{\"content\":\"第二\"}}],\"ok\":true}"
                .to_owned(),
        })),
    )
    .unwrap();

    assert_eq!(t.get::<u16>("code").unwrap(), 200);
    let json = t.get::<Table>("json").unwrap();
    assert_eq!(json.get::<bool>("ok").unwrap(), true);
    let choices = json.get::<Table>("choices").unwrap();
    assert_eq!(choices.raw_len(), 2, "两个元素都该在，一个都不能少");
    assert_eq!(
        choices
            .get::<Table>(1)
            .unwrap()
            .get::<Table>("message")
            .unwrap()
            .get::<String>("content")
            .unwrap(),
        "你好"
    );
}

#[test]
fn non_json_response_omits_json() {
    let lua = Lua::new();
    let t = request_response_table(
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
        "HTML 不该被当成 JSON 解析出什么来"
    );
    assert_eq!(
        t.get::<String>("text").unwrap(),
        "<html>502 Bad Gateway</html>"
    );
}

#[test]
fn environment_failure_returns_result_table() {
    let lua = Lua::new();
    let t = request_response_table(
        &lua,
        Ok(RequestOutcome::EnvironmentFailure(
            "请求失败：连接被拒".to_owned(),
        )),
    )
    .expect("环境类失败**不许**变成 Lua 错误");

    assert_eq!(t.get::<bool>("ok").unwrap(), false);
    assert_eq!(t.get::<String>("error").unwrap(), "请求失败：连接被拒");

    assert!(matches!(t.get::<Value>("code").unwrap(), Value::Nil));
    assert!(matches!(t.get::<Value>("text").unwrap(), Value::Nil));
}

#[test]
fn errors_when_request_fails_before_stream() {
    let lua = Lua::new();
    let e = request_response_table(&lua, Err(NotaError::other("不支持 `TRACE` 方法")));
    assert!(e.is_err(), "作者写错了程序，栈信息要留给作者");
}

#[test]
fn http_error_response_returns_result_table() {
    let lua = Lua::new();
    let t = request_response_table(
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

fn start_http_server(
    response_header: String,
    chunks: Vec<Vec<u8>>,
) -> (String, std::thread::JoinHandle<()>) {
    use std::io::{Read as _, Write as _};
    let check_listen = std::net::TcpListener::bind("127.0.0.1:0").expect("绑不上回环端口");
    let address_2 = check_listen.local_addr().unwrap();
    let handle_receive = std::thread::spawn(move || {
        let (mut link, _) = check_listen.accept().expect("没人连上来");

        let mut to_drop = [0u8; 4096];
        let _ = link.read(&mut to_drop);
        link.write_all(response_header.as_bytes()).unwrap();
        link.flush().unwrap();
        for chunk in chunks {
            link.write_all(&chunk).unwrap();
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

fn sse_response(payload: &str) -> (String, Vec<Vec<u8>>) {
    let header = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: {}\r\n\r\n",
        payload.len()
    );

    let chunks = payload.as_bytes().chunks(8).map(|c| c.to_vec()).collect();
    (header, chunks)
}

fn receive_record_block() -> (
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
fn stream_callback_receives_utf8_chunks() {
    let question = "data: {\"choices\":[{\"delta\":{\"content\":\"你好，世界\"}}]}\n\n\
              data: {\"choices\":[{\"delta\":{\"content\":\"再见\"}}]}\n\n\
              data: [DONE]\n\n";
    let (header, chunks) = sse_response(question);
    let (address_2, handle_receive) = start_http_server(header, chunks);

    let (frame, lua, f) = receive_record_block();
    let spec = lua.create_table().unwrap();
    spec.set("url", address_2).unwrap();
    spec.set("method", "POST").unwrap();

    let land = stream_is(&lua, &spec, &f, true).unwrap();
    let (package, block_data, middle_segment) = match land {
        super::RequestOutcome::Streamed {
            package,
            block_data,
            middle_segment,
        } => (package, block_data, middle_segment),
        _ => panic!("该是流完"),
    };
    handle_receive.join().unwrap();

    assert_eq!(package.code, 200);
    assert!(!middle_segment);
    assert_eq!(package.text, question, "攒起来的全文要**逐字**等于响应体");
    let chunks = frame.lock().unwrap();
    assert_eq!(
        chunks.concat(),
        question,
        "交给回调的那些块拼起来也要逐字等于响应体"
    );
    assert!(
        block_data >= 3,
        "桩分了 {} 段慢写，拿到 {block_data} 块——太少说明是憋完才给的",
        question.len() / 8
    );

    for (i, value_2) in chunks.iter().enumerate() {
        assert!(!value_2.contains('�'), "第 {i} 块里有替换字符：{value_2:?}");
    }
}

#[test]
fn large_streamed_body_preserves_chunk_count() {
    let value_2 = 30;
    let question: String = (0..value_2)
        .map(|i| format!("data: {{\"i\":{i}}}\n\n"))
        .collect();
    let header = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: {}\r\n\r\n",
        question.len()
    );
    let chunks: Vec<Vec<u8>> = question
        .as_bytes()
        .chunks(question.len() / value_2)
        .map(|c| c.to_vec())
        .collect();

    let (address_2, handle_receive) = start_http_server(header, chunks);

    let (frame, lua, f) = receive_record_block();
    let spec = lua.create_table().unwrap();
    spec.set("url", address_2).unwrap();
    spec.set("method", "POST").unwrap();

    spec.set("timeout_ms", 600).unwrap();

    let start = std::time::Instant::now();
    let land = stream_is(&lua, &spec, &f, true).unwrap();
    let elapsed = start.elapsed();
    let (package, block_data, middle_segment) = match land {
        super::RequestOutcome::Streamed {
            package,
            block_data,
            middle_segment,
        } => (package, block_data, middle_segment),
        super::RequestOutcome::EnvironmentFailure(render) => {
            panic!("不该失败，实际：{render}")
        }
        _ => panic!("该是流完"),
    };
    let _ = handle_receive.join();

    assert_eq!(package.code, 200);
    assert!(!middle_segment, "没有任何一块该被掐掉");
    assert_eq!(package.text, question, "全文要逐字收齐");
    assert_eq!(frame.lock().unwrap().concat(), question);
    assert!(
        block_data >= value_2,
        "桩分了 {value_2} 段慢写，只拿到 {block_data} 块——说明中途被掐了"
    );

    assert!(
        elapsed > Duration::from_millis(600),
        "这条用例要的是「总时长超过时限」，实测只用了 {elapsed:?}——夹具太快了？"
    );
}

#[test]
fn receive_callback_false_stops_stream() {
    let question = "第一块\n第二块\n第三块\n第四块\n第五块\n第六块\n第七块\n第八块\n";
    let (header, chunks) = sse_response(question);
    let (address_2, handle_receive) = start_http_server(header, chunks);

    let lua = Lua::new();
    let receive_to = lua.create_function(|_, _chunk: String| Ok(false)).unwrap();
    let spec = lua.create_table().unwrap();
    spec.set("url", address_2).unwrap();
    spec.set("method", "POST").unwrap();

    let land = stream_is(&lua, &spec, &receive_to, true).unwrap();
    let (package, block_data, middle_segment) = match land {
        super::RequestOutcome::Streamed {
            package,
            block_data,
            middle_segment,
        } => (package, block_data, middle_segment),
        _ => panic!("该是流完"),
    };

    assert!(middle_segment, "回调说了停，`aborted` 必须是 true");
    assert_eq!(block_data, 1, "喊停之后一块都不许再交");
    assert_eq!(
        package.text,
        &question[..package.text.len()],
        "攒下来的全文只能是喊停前收到的那点"
    );
    assert!(
        package.text.len() < question.len(),
        "喊停得够早，全文不该是完整那份"
    );

    drop(handle_receive);
}

#[test]
fn aborted_flag_only_marks_midstream_truncation() {
    let lua = Lua::new();

    let receive_complete = request_response_table(
        &lua,
        Ok(RequestOutcome::Streamed {
            package: HttpResponse {
                code: 200,
                text: "abc".to_owned(),
            },
            block_data: 3,
            middle_segment: false,
        }),
    )
    .unwrap();
    assert_eq!(receive_complete.get::<bool>("ok").unwrap(), true);
    assert_eq!(receive_complete.get::<usize>("chunks").unwrap(), 3);
    assert!(
        matches!(
            receive_complete.get::<Value>("aborted").unwrap(),
            Value::Nil
        ),
        "没中断就不该有 `aborted` 这个键——`if r.aborted` 会把 false 也当没中断，\
         但 `if r.aborted ~= nil` 会把 false 当中断"
    );

    let middle_long = request_response_table(
        &lua,
        Ok(RequestOutcome::Streamed {
            package: HttpResponse {
                code: 200,
                text: "ab".to_owned(),
            },
            block_data: 2,
            middle_segment: true,
        }),
    )
    .unwrap();
    assert_eq!(middle_long.get::<bool>("aborted").unwrap(), true);
    assert_eq!(middle_long.get::<usize>("chunks").unwrap(), 2);

    let one_word = request_response_table(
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
fn drops_incomplete_utf8_tail() {
    let mut b = "你好".as_bytes().to_vec();
    assert_eq!(take_complete_utf8_chunk(&mut b).unwrap(), "你好");
    assert!(b.is_empty());
    assert!(take_complete_utf8_chunk(&mut b).is_none(), "空缓冲给 None");

    let mut b = Vec::new();
    b.extend_from_slice("ab".as_bytes());
    b.extend_from_slice(&"好".as_bytes()[..2]);
    assert_eq!(take_complete_utf8_chunk(&mut b).unwrap(), "ab");
    assert_eq!(b.len(), 2, "剩下的那半个字要留在缓冲里等下一块");
    assert!(
        take_complete_utf8_chunk(&mut b).is_none(),
        "只有半个字时什么都不交——等，不是取巧"
    );

    b.push("好".as_bytes()[2]);
    assert_eq!(take_complete_utf8_chunk(&mut b).unwrap(), "好");

    let mut b = vec![b'a', 0xFF, 0xFE, b'b'];
    let mut full_not = String::new();
    while let Some(s) = take_complete_utf8_chunk(&mut b) {
        full_not.push_str(&s);
    }
    assert_eq!(full_not, "a��b");
    assert!(b.is_empty(), "坏字节也要往前走，不许卡在缓冲里");
}

#[test]
fn stream_api_requires_url_field() {
    let lua = Lua::new();
    let http = build(&lua, true).unwrap();
    assert!(
        matches!(http.get::<Value>("stream").unwrap(), Value::Function(_)),
        "`nota.http.stream` 该在表里"
    );

    let normalize = lua.create_table().unwrap();
    normalize.set("url", "http://127.0.0.1:1/x").unwrap();
    let f = http.get::<mlua::Function>("stream").unwrap();
    assert!(f.call::<Value>(normalize).is_err(), "少一个回调参数该报错");
}
