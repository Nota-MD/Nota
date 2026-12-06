use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use super::net::UploadPayload;
use super::*;

fn temp_directory(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("nota-upload-test-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn configured(address_2: &str) -> UploadSettings {
    UploadSettings {
        enabled: true,
        url: address_2.to_string(),
        ..Default::default()
    }
}

#[test]
fn default_settings_disable_uploads() {
    let s = UploadSettings::default();
    assert!(!s.enabled, "总开关默认必须是关的");
    assert!(!s.auto, "自动上传默认必须是关的");
    assert!(!s.available_2(), "没配的设置在界面上应当被当成「不能上传」");
    assert_eq!(s.method, UploadMethod::Post);
    assert_eq!(s.field, "file");
    assert_eq!(s.url_path, "data.url");
    assert_eq!(s.headers, "");
    assert_eq!(s.url, "");
    assert_eq!(s.remote_field, "", "留空 = 网络图片不上传，这是默认选择");

    let text_2 = toml::to_string_pretty(&s).unwrap();
    assert!(text_2.contains("enabled = false"), "实际是：\n{text_2}");
    assert!(text_2.contains("auto = false"), "实际是：\n{text_2}");
}

#[test]
fn default_settings_contain_no_provider_presets() {
    let text_2 = toml::to_string_pretty(&UploadSettings::default()).unwrap();
    let small_write = text_2.to_lowercase();
    for add_3 in [
        "smms", "picgo", "imgur", "qiniu", "aliyun", "upyun", "github", "jsdelivr",
    ] {
        assert!(
            !small_write.contains(add_3),
            "上传设置里出现了服务商「{add_3}」——这一块不许有预设，全是用户填的：\n{text_2}"
        );
    }

    assert_eq!(UploadSettings::default().url, "");
    assert_eq!(UploadSettings::default().headers, "");
}

#[test]
fn missing_settings_file_uses_defaults() {
    let path_3 = temp_directory("roundtrip").join("image-upload.toml");
    let source = UploadSettings {
        enabled: true,
        auto: true,
        url: "https://图床.example.com/api/upload".to_string(),
        method: UploadMethod::Put,
        field: "smfile".to_string(),

        headers: "Authorization: Bearer 假token-0123456789\nX-Api-Key: 假key".to_string(),
        url_path: "data.links.url".to_string(),
        remote_field: "url".to_string(),
    };
    write_file_2(&path_3, &source).unwrap();

    assert_eq!(read_file_2(&path_3), source, "写下去再读回来必须一模一样");

    let text_2 = std::fs::read_to_string(&path_3).unwrap();
    assert!(
        text_2.starts_with("# Nota image upload service settings."),
        "missing file header:\n{text_2}"
    );
    assert!(text_2.contains("0600"), "文件头要说明权限的来由");
}

#[test]
fn missing_or_broken_settings_use_defaults() {
    let directory_2 = temp_directory("broken");

    assert_eq!(
        read_file_2(&directory_2.join("不在.toml")),
        UploadSettings::default(),
        "文件不在该回默认值（＝什么都不传）"
    );

    let broken = directory_2.join("坏.toml");
    std::fs::write(&broken, "这不是 = = toml").unwrap();
    assert_eq!(
        read_file_2(&broken),
        UploadSettings::default(),
        "一份手改坏的设置该表现为「回到默认」，而不是让应用起不来"
    );

    let few_item = directory_2.join("少.toml");
    std::fs::write(&few_item, "enabled = true\nurl = \"https://a/b\"\n").unwrap();
    let return_2 = read_file_2(&few_item);
    assert!(return_2.enabled);
    assert_eq!(return_2.field, "file", "缺的项要补默认值");
    assert_eq!(return_2.url_path, "data.url");
}

#[test]
#[cfg(unix)]
fn settings_file_is_0600() {
    use std::os::unix::fs::PermissionsExt;
    let path_3 = temp_directory("mode").join("image-upload.toml");
    write_file_2(&path_3, &UploadSettings::default()).unwrap();
    let suffix_is = std::fs::metadata(&path_3).unwrap().permissions().mode() & 0o777;
    assert_eq!(
        suffix_is, 0o600,
        "上传设置文件权限成了 {suffix_is:o}，里面会有 token"
    );

    write_file_2(&path_3, &configured("https://a/b")).unwrap();
    let suffix_is = std::fs::metadata(&path_3).unwrap().permissions().mode() & 0o777;
    assert_eq!(suffix_is, 0o600, "第二次写之后权限变成了 {suffix_is:o}");
}

#[test]
fn parses_request_headers() {
    let header = parse_request_headers(
        "# 这一行是注释\n\
         \n\
         Authorization: Bearer a:b:c\n\
         X-Api-Key:   有空格的值  \n",
    )
    .unwrap();
    assert_eq!(
        header,
        vec![
            ("Authorization".to_string(), "Bearer a:b:c".to_string()),
            ("X-Api-Key".to_string(), "有空格的值".to_string()),
        ]
    );
}

#[test]
fn request_header_error_names_line() {
    let e = parse_request_headers("Authorization: ok\n这不是一行头\n").unwrap_err();
    let render = e.to_string();
    assert!(
        render.contains("Request header line 2"),
        "expected the failing line number: {render}"
    );

    assert!(parse_request_headers(": v\n").is_err());
    assert!(parse_request_headers("A:\n").is_err());
}

#[test]
fn rejects_reserved_request_headers() {
    for enter in [
        "Content-Length: 12",
        "Host: 别处.example",
        "Transfer-Encoding: chunked",
    ] {
        let s = UploadSettings {
            headers: enter.to_string(),
            ..configured("https://a/b")
        };
        let render = small_validate(&s, false).unwrap_err().to_string();
        assert!(
            render.contains("must not be set manually"),
            "`{enter}` should be rejected, got: {render}"
        );
    }

    let s = UploadSettings {
        headers: "Content-Type: application/octet-stream".to_string(),
        ..configured("https://a/b")
    };
    assert!(
        small_validate(&s, false).is_ok(),
        "content-type 是用户能自己定的"
    );
}

#[test]
fn rejects_non_ascii_request_headers() {
    let s = UploadSettings {
        headers: "Authorization: Bearer 假token".to_string(),
        ..configured("https://a/b")
    };
    let render = small_validate(&s, false).unwrap_err().to_string();
    assert!(
        render.contains("ASCII") && render.contains("Authorization"),
        "unexpected error: {render}"
    );

    let s = UploadSettings {
        headers: "X Api Key: v".to_string(),
        ..configured("https://a/b")
    };
    assert!(small_validate(&s, false)
        .unwrap_err()
        .to_string()
        .contains("Invalid request header name"));

    let s = UploadSettings {
        headers: "Authorization: Bearer sk-abc.DEF_123-xyz\nX-Api-Key: aGVsbG8=".to_string(),
        ..configured("https://a/b")
    };
    assert!(small_validate(&s, false).is_ok());
}

#[test]
fn validates_enabled_upload_configuration() {
    let empty = UploadSettings::default();
    assert!(small_validate(&empty, false)
        .unwrap_err()
        .to_string()
        .contains("disabled"));

    let each_address = UploadSettings {
        enabled: true,
        ..Default::default()
    };
    assert!(small_validate(&each_address, false)
        .unwrap_err()
        .to_string()
        .contains("URL is missing"));

    let local_only = configured("/home/我/图.png");
    let render = small_validate(&local_only, false).unwrap_err().to_string();
    assert!(
        render.contains("HTTP or HTTPS"),
        "unexpected error: {render}"
    );
}

#[test]
fn remote_image_requires_post() {
    let s = UploadSettings {
        method: UploadMethod::Put,
        remote_field: "url".to_string(),
        ..configured("https://a/b")
    };
    let render = small_validate(&s, true).unwrap_err().to_string();
    assert!(
        render.contains("POST"),
        "要告诉用户怎么办，而不只是说不行：{render}"
    );

    assert!(small_validate(&s, false).is_ok());
}

#[test]
fn rejects_uploads_for_remote_images() {
    let s = configured("https://a/b");
    let render = small_validate(&s, true).unwrap_err().to_string();
    assert!(
        render.contains("not uploaded"),
        "unexpected error: {render}"
    );
}

#[test]
fn post_requires_file_field_name() {
    let s = UploadSettings {
        field: "  ".to_string(),
        ..configured("https://a/b")
    };
    assert!(small_validate(&s, false)
        .unwrap_err()
        .to_string()
        .contains("file field name"));

    let s = UploadSettings {
        method: UploadMethod::Put,
        field: String::new(),
        ..configured("https://a/b")
    };
    assert!(small_validate(&s, false).is_ok());
}

#[test]
fn shape_validation_reports_service_url() {
    let s = UploadSettings {
        url: "x".repeat(2049),
        ..Default::default()
    };
    let render = shape_is_valid(&s).unwrap_err().to_string();
    assert!(
        render.contains("Service URL"),
        "the error should identify the field: {render}"
    );
    assert!(shape_is_valid(&UploadSettings::default()).is_ok());
}

#[test]
fn resolves_json_paths_and_falls_back_to_urls() {
    let return_2 = "{\"success\":true,\"code\":\"success\",\"data\":{\"url\":\"https://cdn.example.com/a/图.png\",\n       \"links\":{\"url\":\"https://cdn.example.com/a/图.png\"},\"id\":42,\n       \"list\":[{\"url\":\"https://cdn.example.com/b.png\"}]}}";
    let v: serde_json::Value = serde_json::from_str(return_2).unwrap();

    assert_eq!(
        point_path_get_value(&v, "data.url").unwrap(),
        "https://cdn.example.com/a/图.png"
    );
    assert_eq!(
        point_path_get_value(&v, "data.links.url").unwrap(),
        "https://cdn.example.com/a/图.png"
    );

    assert_eq!(point_path_get_value(&v, "data.id").unwrap(), "42");

    assert_eq!(
        point_path_get_value(&v, "data.list.0.url").unwrap(),
        "https://cdn.example.com/b.png"
    );

    assert!(point_path_get_value(&v, "data.没有这个").is_none());
    assert!(
        point_path_get_value(&v, "data.url.deeper").is_none(),
        "在字符串上再往下走要当取不到"
    );
    assert!(
        point_path_get_value(&v, "data.").is_none(),
        "空的一段当没写对"
    );

    let n: serde_json::Value = serde_json::from_str(r#"{"data":{"url":null}}"#).unwrap();
    assert!(point_path_get_value(&n, "data.url").is_none());
}

#[test]
fn extracts_upload_url_from_json_or_text() {
    assert_eq!(
        from_item_should_get_address(r#"{"data":{"url":"https://a/x.png"}}"#, "data.url").unwrap(),
        "https://a/x.png"
    );

    assert_eq!(
        from_item_should_get_address("  https://a/x.png\n", "").unwrap(),
        "https://a/x.png"
    );

    assert_eq!(
        from_item_should_get_address(r#""https://a/x.png""#, "").unwrap(),
        "https://a/x.png"
    );
}

#[test]
fn rejects_error_messages_as_urls() {
    let e =
        from_item_should_get_address("{\"data\":{\"url\":\"上传失败：token 无效\"}}", "data.url");
    assert!(e.is_err(), "不该把一句错误话当地址写进文档");
    assert!(e
        .unwrap_err()
        .to_string()
        .contains("did not produce an HTTP or HTTPS URL"));

    assert!(from_item_should_get_address("error: nope", "").is_err());

    assert!(from_item_should_get_address("javascript:alert(1)", "").is_err());

    let render = from_item_should_get_address("<html>502</html>", "data.url")
        .unwrap_err()
        .to_string();
    assert!(
        render.contains("did not return JSON"),
        "unexpected error: {render}"
    );

    let render =
        from_item_should_get_address(r#"{"result":{"img":"https://a/x.png"}}"#, "data.url")
            .unwrap_err()
            .to_string();
    assert!(
        render.contains("data.url") && render.contains("result"),
        "实际是：{render}"
    );
}

#[test]
fn upload_error_is_compact() {
    let length = format!("<html>\n{}\n</html>", "x".repeat(2000));
    let render = from_item_should_get_address(&length, "data.url")
        .unwrap_err()
        .to_string();
    assert!(!render.contains('\n'), "提示条里不该出现换行：{render}");
    assert!(
        render.chars().count() < 600,
        "回话要截断：{}",
        render.chars().count()
    );
}

#[test]
fn parses_auto_upload_front_matter_values() {
    let has_2 = |v: &str| format!("---\ntitle: 笔记\n{AUTO_UPLOAD_KEY}: {v}\n---\n正文\n");
    for value_2 in ["true", "TRUE", "Yes", "on", "\"true\"", "'true'"] {
        assert!(
            prerequisite_enabled_2(&has_2(value_2)),
            "「{value_2}」该算开着"
        );
    }
    for value_2 in ["false", "no", "off", "1", "是", "", "maybe"] {
        assert!(
            !prerequisite_enabled_2(&has_2(value_2)),
            "「{value_2}」不该算开着"
        );
    }
}

#[test]
fn auto_upload_key_must_be_in_front_matter() {
    assert!(!prerequisite_enabled_2(&format!(
        "\n---\n{AUTO_UPLOAD_KEY}: true\n---\n"
    )));
    assert!(!prerequisite_enabled_2(&format!(
        "正文\n---\n{AUTO_UPLOAD_KEY}: true\n---\n"
    )));

    assert!(!prerequisite_enabled_2(&format!(
        "---\ntitle: x\n---\n{AUTO_UPLOAD_KEY}: true\n"
    )));

    assert!(prerequisite_enabled_2(&format!(
        "---\n{AUTO_UPLOAD_KEY}: yes\n...\n"
    )));

    assert!(prerequisite_enabled_2(&format!(
        "---\n  {AUTO_UPLOAD_KEY}: true\n---\n"
    )));

    assert!(!prerequisite_enabled_2(
        "---\nnota-auto-upload-extra: true\n---\n"
    ));
    assert!(!prerequisite_enabled_2("---\nauto-upload: true\n---\n"));

    assert!(!prerequisite_enabled_2(&format!(
        "---\n# {AUTO_UPLOAD_KEY}: true\n---\n"
    )));
}

#[test]
fn automatic_upload_requires_completed_focus_edit() {
    let image = crate::image::ImageSource::Clipboard {
        bytes: vec![0x89, 0x50, 0x4e, 0x47],
        extension_2: "png".to_string(),
    };
    let settings_2 = UploadSettings {
        auto: true,
        ..configured("http://127.0.0.1:9/upload")
    };
    assert!(crate::commands::image_upload::auto_upload_applies(
        &settings_2,
        &image,
        true
    ));
    assert!(!crate::commands::image_upload::auto_upload_applies(
        &settings_2,
        &image,
        false
    ));
    let each_start_automatic = UploadSettings {
        auto: false,
        ..settings_2.clone()
    };
    assert!(!crate::commands::image_upload::auto_upload_applies(
        &each_start_automatic,
        &image,
        true
    ));
    let network_image =
        crate::image::ImageSource::NetworkAddress("https://example.com/a.png".to_string());
    assert!(
        !crate::commands::image_upload::auto_upload_applies(&settings_2, &network_image, true),
        "网络图片永远不走自动上传"
    );
}

#[test]
fn automatic_upload_uses_local_clipboard_image() {
    let (record_address, receive_3) = start_upload_server(
        "HTTP/1.1 200 OK",
        r#"{"data":{"url":"http://127.0.0.1/assets/auto.png"}}"#,
    );
    let settings_2 = UploadSettings {
        auto: true,
        ..configured(&format!("{record_address}/upload"))
    };
    let source_2 = crate::image::ImageSource::Clipboard {
        bytes: vec![0x89, 0x50, 0x4e, 0x47],
        extension_2: "png".to_string(),
    };
    let before_check = format!("---\n{AUTO_UPLOAD_KEY}: true\n---\n正文\n");
    assert!(prerequisite_enabled_2(&before_check));
    assert!(crate::commands::image_upload::auto_upload_applies(
        &settings_2,
        &source_2,
        true
    ));

    let url = upload_once(
        &settings_2,
        UploadPayload::LocalFile {
            bytes: vec![0x89, 0x50, 0x4e, 0x47],
            filename_2: "image.png".to_string(),
        },
    )
    .unwrap();
    assert_eq!(url, "http://127.0.0.1/assets/auto.png");

    let source_is = receive_3
        .recv_timeout(Duration::from_secs(10))
        .expect("本地图床没收到请求");
    let header =
        String::from_utf8_lossy(&source_is[..find_double_replace_line(&source_is).unwrap()])
            .to_string();
    let question =
        String::from_utf8_lossy(&source_is[find_double_replace_line(&source_is).unwrap() + 4..])
            .to_string();
    assert!(header.starts_with("POST /upload"), "请求路径不对：{header}");
    assert!(
        header.contains("multipart/form-data"),
        "自动上传应发 multipart：{header}"
    );
    assert!(
        question.contains("name=\"file\""),
        "文件字段不对：{question}"
    );
    assert!(
        question.contains("filename=\"image.png\""),
        "文件名不对：{question}"
    );
}

#[test]
fn multipart_body_includes_boundary_and_file() {
    let edit_boundary = "----NotaBoundary测试";
    let question = multiple_not_check_question_file(
        edit_boundary,
        "file",
        "图.png",
        "image/png",
        &[0x89, 0x50, 0x4e, 0x47],
    );
    let text_2 = String::from_utf8_lossy(&question).to_string();

    assert!(
        text_2.starts_with(&format!("--{edit_boundary}\r\n")),
        "开头不对：{text_2}"
    );
    assert!(
        text_2.ends_with(&format!("--{edit_boundary}--\r\n")),
        "结尾不对：{text_2}"
    );
    assert!(!text_2.contains("\n\n"), "不许出现光秃秃的 LF 换行");
    assert!(text_2.contains("Content-Disposition: form-data; name=\"file\""));
    assert!(text_2.contains("Content-Type: image/png"));

    assert!(text_2.contains("filename=\"图.png\""), "实际是：{text_2}");
    assert!(
        text_2.contains("filename*=UTF-8''%E5%9B%BE.png"),
        "非 ASCII 文件名要给 RFC 5987 那一份：{text_2}"
    );

    assert!(question.windows(4).any(|w| w == [0x89, 0x50, 0x4e, 0x47]));

    assert_eq!(
        text_2.matches(&format!("--{edit_boundary}")).count(),
        2,
        "实际是：{text_2}"
    );
}

#[test]
fn filename_is_sanitized_in_multipart_body() {
    let question = multiple_not_check_question_file(
        "B",
        "f",
        "a\"b\r\nContent-Type: text/plain",
        "image/png",
        b"x",
    );
    let text_2 = String::from_utf8_lossy(&question).to_string();
    assert!(!text_2.contains("a\"b"), "引号要换掉：{text_2}");
    assert!(
        !text_2.contains("\r\nContent-Type: text/plain"),
        "换行要换掉：{text_2}"
    );

    let header_line_data = text_2
        .lines()
        .filter(|l| l.starts_with("Content-Type:"))
        .count();
    assert_eq!(header_line_data, 1, "体里冒充出了一行头：{text_2}");
}

#[test]
fn detects_content_type_from_extension() {
    assert_eq!(content_kind_line("a.png"), "image/png");
    assert_eq!(content_kind_line("a.JPG"), "image/jpeg");
    assert_eq!(content_kind_line("a.jpeg"), "image/jpeg");
    assert_eq!(content_kind_line("a.webp"), "image/webp");
    assert_eq!(content_kind_line("a.svg"), "image/svg+xml");
    assert_eq!(content_kind_line("a.avif"), "image/avif");
    assert_eq!(content_kind_line("a.不认得"), "application/octet-stream");
    assert_eq!(content_kind_line("没有后缀"), "application/octet-stream");
}

fn start_upload_server(
    status_line: &'static str,
    return_render: &'static str,
) -> (String, Receiver<Vec<u8>>) {
    let check_listen = TcpListener::bind("127.0.0.1:0").expect("绑回环端口");
    let address_2 = format!("http://{}", check_listen.local_addr().unwrap());
    let (emit_2, receive_3) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let Ok((mut stream, _)) = check_listen.accept() else {
            return;
        };
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let request_data = read_http_request(&mut stream);
        let _ = emit_2.send(request_data);
        let return_2 = format!(
            "{status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{return_render}",
            return_render.len()
        );
        let _ = stream.write_all(return_2.as_bytes());
        let _ = stream.flush();
    });
    (address_2, receive_3)
}

fn read_http_request(stream: &mut std::net::TcpStream) -> Vec<u8> {
    let mut full_not = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = stream.read(&mut buf).unwrap_or(0);
        if n == 0 {
            break;
        }
        full_not.extend_from_slice(&buf[..n]);
        if let Some(p) = find_double_replace_line(&full_not) {
            let header = String::from_utf8_lossy(&full_not[..p]).to_string();
            let length = header
                .lines()
                .find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    if k.eq_ignore_ascii_case("content-length") {
                        v.trim().parse::<usize>().ok()
                    } else {
                        None
                    }
                })
                .unwrap_or(0);
            if full_not.len() - (p + 4) >= length {
                break;
            }
        }
    }
    full_not
}

fn find_double_replace_line(bs: &[u8]) -> Option<usize> {
    bs.windows(4).position(|w| w == b"\r\n\r\n")
}

fn header_inner(request_data: &str, name: &str) -> Option<String> {
    request_data.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        if k.eq_ignore_ascii_case(name) {
            Some(v.trim().to_string())
        } else {
            None
        }
    })
}

#[test]
fn local_file_post_returns_server_url() {
    let (record_address, receive_3) = start_upload_server(
        "HTTP/1.1 200 OK",
        "{\"success\":true,\"data\":{\"url\":\"https://cdn.example.com/图.png\"}}",
    );

    let s = UploadSettings {
        headers: "# 用户自己的头（用例里是编的）\nAuthorization: Bearer fake-token-0123456789"
            .to_string(),
        ..configured(&record_address)
    };

    let mut image_piece: Vec<u8> = vec![0x89, 0x50];
    image_piece.extend_from_slice("假字节".as_bytes());

    let url = upload_once(
        &s,
        UploadPayload::LocalFile {
            bytes: image_piece.clone(),
            filename_2: "图.png".to_string(),
        },
    )
    .unwrap();
    assert_eq!(url, "https://cdn.example.com/图.png");

    let source_is = receive_3
        .recv_timeout(Duration::from_secs(10))
        .expect("服务器没收到请求");
    let header_boundary_data = find_double_replace_line(&source_is).expect("请求没有头");
    let header = String::from_utf8_lossy(&source_is[..header_boundary_data]).to_string();
    let question = &source_is[header_boundary_data + 4..];

    assert!(header.starts_with("POST "), "方法不对：{header}");
    assert_eq!(
        header_inner(&header, "authorization").as_deref(),
        Some("Bearer fake-token-0123456789"),
        "用户写的请求头要真的发出去（token 就在这儿）"
    );
    assert!(
        header_inner(&header, "user-agent").is_some_and(|v| v.starts_with("Nota/")),
        "要自报家门：{header}"
    );

    assert_eq!(
        header
            .lines()
            .filter(|l| l.to_lowercase().starts_with("authorization:"))
            .count(),
        1
    );
    assert_eq!(
        header
            .lines()
            .filter(|l| l.to_lowercase().starts_with("content-type:"))
            .count(),
        1
    );

    let content_kind_line = header_inner(&header, "content-type").expect("没有 content-type");
    assert!(
        content_kind_line.starts_with("multipart/form-data; boundary="),
        "实际是：{content_kind_line}"
    );
    let edit_boundary = content_kind_line
        .split("boundary=")
        .nth(1)
        .unwrap()
        .to_string();

    let mut expected_2 = Vec::new();
    expected_2.extend_from_slice(format!("--{edit_boundary}\r\n").as_bytes());
    expected_2.extend_from_slice(b"Content-Disposition: form-data; name=\"file\"; filename=\"");
    expected_2.extend_from_slice("图.png".as_bytes());
    expected_2.extend_from_slice(b"\"");

    expected_2.extend_from_slice(b"; filename*=UTF-8''%E5%9B%BE.png");
    expected_2.extend_from_slice(b"\r\nContent-Type: image/png\r\n\r\n");
    expected_2.extend_from_slice(&image_piece);
    expected_2.extend_from_slice(format!("\r\n--{edit_boundary}--\r\n").as_bytes());
    assert_eq!(
        question,
        expected_2.as_slice(),
        "真的发出去的体不是那一条（实际收到：{}）",
        String::from_utf8_lossy(question)
    );
}

#[test]
fn put_uses_configured_content_type() {
    let (record_address, receive_3) =
        start_upload_server("HTTP/1.1 200 OK", "https://cdn.example.com/x.png");
    let s = UploadSettings {
        method: UploadMethod::Put,

        url_path: String::new(),
        headers: "Content-Type: application/octet-stream".to_string(),
        ..configured(&record_address)
    };
    let url = upload_once(
        &s,
        UploadPayload::LocalFile {
            bytes: vec![1, 2, 3, 4],
            filename_2: "x.png".to_string(),
        },
    )
    .unwrap();
    assert_eq!(url, "https://cdn.example.com/x.png");

    let source_is = receive_3.recv_timeout(Duration::from_secs(10)).unwrap();
    let header_boundary_data = find_double_replace_line(&source_is).unwrap();
    let header = String::from_utf8_lossy(&source_is[..header_boundary_data]).to_string();
    let question = &source_is[header_boundary_data + 4..];
    assert!(header.starts_with("PUT "), "方法不对：{header}");
    assert_eq!(
        header_inner(&header, "content-type").as_deref(),
        Some("application/octet-stream"),
        "用户自填的 content-type 要优先（没填才按后缀猜）"
    );
    assert_eq!(question, &[1, 2, 3, 4], "PUT 发的是裸字节，不是 multipart");
}

#[test]
fn put_defaults_content_type_from_extension() {
    let (record_address, receive_3) =
        start_upload_server("HTTP/1.1 200 OK", "https://cdn.example.com/x.png");
    let s = UploadSettings {
        method: UploadMethod::Put,
        url_path: String::new(),
        ..configured(&record_address)
    };
    upload_once(
        &s,
        UploadPayload::LocalFile {
            bytes: vec![1],
            filename_2: "x.png".to_string(),
        },
    )
    .unwrap();
    let source_is = receive_3.recv_timeout(Duration::from_secs(10)).unwrap();
    let header =
        String::from_utf8_lossy(&source_is[..find_double_replace_line(&source_is).unwrap()])
            .to_string();
    assert_eq!(
        header_inner(&header, "content-type").as_deref(),
        Some("image/png")
    );
}

#[test]
fn remote_image_put_forwards_original_url() {
    let (record_address, receive_3) = start_upload_server(
        "HTTP/1.1 200 OK",
        "{\"data\":{\"url\":\"https://cdn.example.com/取回来的.png\"}}",
    );
    let s = UploadSettings {
        remote_field: "source_url".to_string(),
        ..configured(&record_address)
    };
    let url = upload_once(
        &s,
        UploadPayload::NetworkAddress {
            original_address: "https://别人.example/a.png".to_string(),
        },
    )
    .unwrap();
    assert_eq!(url, "https://cdn.example.com/取回来的.png");

    let source_is = receive_3.recv_timeout(Duration::from_secs(10)).unwrap();
    let header_boundary_data = find_double_replace_line(&source_is).unwrap();
    let question = String::from_utf8_lossy(&source_is[header_boundary_data + 4..]).to_string();
    assert!(
        question.contains("name=\"source_url\""),
        "字段名要按设置里的来：{question}"
    );
    assert!(
        question.contains("https://别人.example/a.png"),
        "原地址要原样发过去：{question}"
    );
    assert!(
        !question.contains("filename="),
        "网络图片那条路上**没有文件部件**（Nota 不下载它）：{question}"
    );

    let header = String::from_utf8_lossy(&source_is[..header_boundary_data]).to_string();
    assert_eq!(
        header.matches("POST ").count(),
        1,
        "只发了一个请求：{header}"
    );
}

#[test]
fn upload_failure_includes_status_and_body() {
    let (record_address, _receive) = start_upload_server(
        "HTTP/1.1 401 Unauthorized",
        r#"{"message":"token invalid"}"#,
    );
    let render = upload_once(
        &configured(&record_address),
        UploadPayload::LocalFile {
            bytes: vec![1, 2],
            filename_2: "x.png".to_string(),
        },
    )
    .unwrap_err()
    .to_string();
    assert!(render.contains("401"), "要带状态码：{render}");
    assert!(
        render.contains("token invalid"),
        "要带服务器那句话：{render}"
    );

    assert!(
        !render.contains("Authorization"),
        "错误话里不该回显请求头：{render}"
    );
}
