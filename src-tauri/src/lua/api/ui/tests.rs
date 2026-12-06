use super::*;

fn test_sandbox() -> Lua {
    crate::lua::create_lua_sandbox().expect("test Lua sandbox should be created")
}

#[test]
fn normalizes_log_levels() {
    assert_eq!(normalise_level(None), "info");
    assert_eq!(normalise_level(Some("warn")), "warn");
    assert_eq!(normalise_level(Some("warning")), "warn");
    assert_eq!(normalise_level(Some("error")), "error");
    assert_eq!(normalise_level(Some("随便写的")), "info");
}

#[test]
fn registers_and_reads_panel() {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();

    let spec = lua.create_table().unwrap();
    spec.set("id", "git").unwrap();
    spec.set("title", "Git").unwrap();
    register.call::<()>(spec).unwrap();

    let got = crate::plugin::read_panels(&lua, "nota.t");
    assert_eq!(got.len(), 1, "注册了一个，就该读回一个");
    assert_eq!(got[0].plugin, "nota.t");
    assert_eq!(got[0].id, "git");
    assert_eq!(got[0].title, "Git");
    assert_eq!(
        got[0].location, "right",
        "不写 `location` 该默认到右侧拓展栏——默认值 `sidebar` 是左栏还兼职装拓展时的事"
    );
}

#[test]
fn panel_title_defaults_to_id() {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();
    let spec = lua.create_table().unwrap();
    spec.set("id", "only-id").unwrap();
    register.call::<()>(spec).unwrap();

    let got = crate::plugin::read_panels(&lua, "nota.t");
    assert_eq!(got[0].title, "only-id");
}

#[test]
fn duplicate_panel_registration_fails() {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();
    let spec = lua.create_table().unwrap();
    spec.set("id", "dup").unwrap();
    register.call::<()>(spec.clone()).unwrap();

    let err = register.call::<()>(spec).unwrap_err().to_string();
    assert!(
        err.contains("registered a duplicate panel"),
        "unexpected error: {err}"
    );

    assert_eq!(crate::plugin::read_panels(&lua, "nota.t").len(), 1);
}

#[test]
fn empty_plugin_registry_returns_empty_tables() {
    let lua = test_sandbox();
    assert!(crate::plugin::read_panels(&lua, "nota.t").is_empty());
    assert!(crate::plugin::read_registered_menu_items(&lua, "nota.t").is_empty());
}

#[test]
fn registers_and_reads_action() {
    let lua = test_sandbox();
    let register = extract_single_table(&lua, "nota.t").unwrap();

    let spec = lua.create_table().unwrap();
    spec.set("label", "提交…").unwrap();
    spec.set("command", "commit").unwrap();
    register.call::<()>(spec).unwrap();

    let got = crate::plugin::read_registered_menu_items(&lua, "nota.t");
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].menu, "plugins", "不写 `menu` 默认挂在 plugins 下");
    assert_eq!(got[0].command, "commit");
    assert_eq!(got[0].accelerator, None);
    assert!(got[0].prompt.is_none(), "没写 `prompt` 就是直接跑，不该问");
}

#[test]
fn action_prompt_is_parsed() {
    let lua = test_sandbox();
    let register = extract_single_table(&lua, "nota.t").unwrap();
    let spec: Table = lua
        .load(
            "return {\n                 label = \"提交…\", command = \"commit\",\n                 prompt = { arg = \"message\", label = \"提交信息\", placeholder = \"一句话说清这次改了什么\" },\n               }",
        )
        .eval()
        .unwrap();
    register.call::<()>(spec).unwrap();

    let got = crate::plugin::read_registered_menu_items(&lua, "nota.t");
    let p = got[0].prompt.as_ref().expect("`prompt` 该跟着回来");
    assert_eq!(p.arg, "message", "没有 `arg` 的话用户填的值没有地方放");
    assert_eq!(p.label, "提交信息");
    assert_eq!(p.placeholder, "一句话说清这次改了什么");
    assert!(!p.secret, "不写 `secret` 就是明文显示");
    assert_eq!(p.hint, "", "没写的字段给空串，不是 panic");
}

#[test]
fn action_requires_both_prompt_fields() {
    let lua = test_sandbox();
    let register = extract_single_table(&lua, "nota.t").unwrap();
    let spec: Table = lua
        .load(
            "return { label = \"提交…\", command = \"commit\", prompt = { label = \"提交信息\" } }",
        )
        .eval()
        .unwrap();
    register.call::<()>(spec).unwrap();

    assert!(crate::plugin::read_registered_menu_items(&lua, "nota.t")[0]
        .prompt
        .is_none());
}

#[test]
fn action_accepts_two_prompt_fields() {
    let lua = test_sandbox();
    let register = extract_single_table(&lua, "nota.t").unwrap();
    let spec: Table = lua
        .load(
            "return {\n                 label = \"填身份…\", command = \"set_identity\",\n                 prompt = { arg = \"name\", label = \"Git 身份\", placeholder = \"名字，比如：张三\",\n                            secondArg = \"email\", secondLabel = \"邮箱\",\n                            secondPlaceholder = \"you@example.com\" },\n               }",
        )
        .eval()
        .unwrap();
    register.call::<()>(spec).unwrap();

    let got = crate::plugin::read_registered_menu_items(&lua, "nota.t");
    let p = got[0].prompt.as_ref().expect("`prompt` 该跟着回来");
    assert_eq!(p.arg, "name");
    assert_eq!(p.second_arg, "email", "第二个值的键名");
    assert_eq!(p.second_label, "邮箱");
    assert_eq!(p.second_placeholder, "you@example.com");
}

#[test]
fn incomplete_second_prompt_fields_fall_back_to_first_field() {
    for half_boundary in [
        r#"secondArg = "email""#,
        "secondLabel = \"邮箱\", secondPlaceholder = \"you@example.com\"",
    ] {
        let lua = test_sandbox();
        let register = extract_single_table(&lua, "nota.t").unwrap();
        let code = format!(
            "return {{ label = \"填身份…\", command = \"set_identity\",\n                         prompt = {{ arg = \"name\", label = \"Git 身份\", {half_boundary} }} }}"
        );
        let spec: Table = lua.load(&code).eval().unwrap();
        register.call::<()>(spec).unwrap();

        let got = crate::plugin::read_registered_menu_items(&lua, "nota.t");
        let p = got[0].prompt.as_ref().expect("`prompt` 本身还在");
        assert_eq!(p.arg, "name", "第一个字段不受影响");
        assert_eq!(p.second_arg, "", "只给一半：{half_boundary}");
        assert_eq!(p.second_label, "");
        assert_eq!(p.second_placeholder, "");
    }
}

fn lua_with_pending_panel(body: &str) -> Lua {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();

    let code = format!("return {{ id = 'p', title = 'P', render = function() {body} end }}");
    let spec: Table = lua.load(&code).eval().unwrap();
    register.call::<()>(spec).unwrap();
    lua
}

#[test]
fn renders_panel_nodes() {
    let lua = lua_with_pending_panel(
        "return {\n             { kind = \"heading\", text = \"main\" },\n             { kind = \"list\", items = { { title = \"a.md\", badge = \"已修改\" } } },\n             { kind = \"buttons\", items = { { label = \"刷新\", command = \"refresh\" } } },\n           }",
    );

    let v = render_panel_content(&lua, "nota.t", "p").unwrap();
    let arr = v.as_array().expect("该是一个数组");
    assert_eq!(arr.len(), 3);
    assert_eq!(arr[0]["kind"], "heading");
    assert_eq!(arr[0]["text"], "main");
    assert_eq!(arr[1]["items"][0]["badge"], "已修改");
    assert_eq!(arr[2]["items"][0]["command"], "refresh");
}

#[test]
fn panel_render_is_called_for_each_read() {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();
    let spec: Table = lua
        .load(
            "\n            local n = 0\n            return { id = \"p\", render = function()\n                n = n + 1\n                return { { kind = \"text\", text = \"第 \" .. n .. \" 次\" } }\n            end }\n            ",
        )
        .eval()
        .unwrap();
    register.call::<()>(spec).unwrap();

    for expected_2 in ["第 1 次", "第 2 次", "第 3 次"] {
        let v = render_panel_content(&lua, "nota.t", "p").unwrap();
        assert_eq!(v[0]["text"], expected_2, "render 没有每次现跑");
    }
}

#[test]
fn panel_render_error_includes_plugin_context() {
    let lua = lua_with_pending_panel("error(\"磁盘满了\")");
    let err = render_panel_content(&lua, "nota.t", "p")
        .unwrap_err()
        .to_string();
    assert!(err.contains("磁盘满了"), "unexpected error: {err}");
    assert!(
        err.contains("Could not render panel"),
        "expected a render-stage error: {err}"
    );
}

#[test]
fn invalid_render_value_returns_null() {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();
    let spec = lua.create_table().unwrap();
    spec.set("id", "bare").unwrap();
    register.call::<()>(spec).unwrap();

    let err = render_panel_content(&lua, "nota.t", "bare")
        .unwrap_err()
        .to_string();
    assert!(
        err.contains("has no `render` function"),
        "unexpected error: {err}"
    );
}

#[test]
fn missing_panel_id_errors() {
    let lua = lua_with_pending_panel("return {}");
    let err = render_panel_content(&lua, "nota.t", "不存在")
        .unwrap_err()
        .to_string();
    assert!(
        err.contains("does not declare panel"),
        "unexpected error: {err}"
    );
}

#[test]
fn render_must_be_a_function() {
    let lua = test_sandbox();
    let register = panel_registration_table(&lua, "nota.t").unwrap();
    let spec: Table = lua
        .load("return { id = \"p\", render = { \"我是一张表\" } }")
        .eval()
        .unwrap();
    let err = register.call::<()>(spec).unwrap_err().to_string();
    assert!(
        err.contains("requires a `render` function"),
        "unexpected error: {err}"
    );
}

#[test]
fn truncation_does_not_split_multibyte_characters() {
    let lua = lua_with_pending_panel(&format!(
        "return {{ {{ kind = \"text\", text = string.rep(\"汉\", {}) }} }}",
        MAX_PANEL_TEXT_CHARS + 500
    ));
    let v = render_panel_content(&lua, "nota.t", "p").unwrap();
    let text = v[0]["text"].as_str().unwrap();
    assert_eq!(
        text.chars().count(),
        MAX_PANEL_TEXT_CHARS + 1,
        "截断长度不对（+1 是那个省略号）"
    );
    assert!(text.ends_with('…'), "截断该留个记号：{}", &text[..10]);
    assert!(text.chars().all(|c| c == '汉' || c == '…'), "汉字被劈开了");
}

#[test]
fn non_json_value_edit_returns_null() {
    let lua =
        lua_with_pending_panel(r#"return { { kind = "text", text = "x", cb = function() end } }"#);
    let v = render_panel_content(&lua, "nota.t", "p").unwrap();
    assert!(
        v[0]["cb"].is_null(),
        "函数该变成 null，实际是 {}",
        v[0]["cb"]
    );
    assert_eq!(v[0]["text"], "x", "同一个表里别的字段不该受影响");
}

#[test]
fn cyclic_table_is_depth_limited() {
    let lua = lua_with_pending_panel(r#"local t = { kind = "text" }; t.me = t; return { t }"#);
    let v = render_panel_content(&lua, "nota.t", "p").unwrap();

    let mut cur = &v[0]["me"];
    let mut layer = 0;
    while !cur.is_null() {
        cur = &cur["me"];
        layer += 1;
        assert!(layer <= MAX_PANEL_DEPTH + 2, "递归没有停下来");
    }
    assert!(layer > 1, "至少该往下走几层才对");
}

#[test]
fn panel_nodes_are_limited() {
    let lua = lua_with_pending_panel(&format!(
        r#"local items = {{}}
           for i = 1, {} do items[i] = {{ title = "x" }} end
           return {{ {{ kind = "list", items = items }} }}"#,
        MAX_PANEL_NODES + 50
    ));
    let v = render_panel_content(&lua, "nota.t", "p").unwrap();
    assert_eq!(v[0]["items"].as_array().unwrap().len(), MAX_PANEL_NODES);
}

#[test]
fn network_nodes_are_limited() {
    let lua = lua_with_pending_panel(&format!(
        r#"local nodes = {{}}
           for i = 1, {} do nodes[i] = {{ id = tostring(i), label = "x" }} end
           return {{ {{ kind = "network", nodes = nodes, edges = {{}} }} }}"#,
        MAX_METADATA_BYTES + 50
    ));
    let v = render_panel_content(&lua, "nota.t", "p").unwrap();
    assert_eq!(
        v[0]["nodes"].as_array().unwrap().len(),
        MAX_METADATA_BYTES,
        "network nodes should use the graph-specific limit"
    );
}

#[test]
fn helper_preserves_short_text() {
    assert_eq!(get_position_handle("短", 10), "短");
    assert_eq!(get_position_handle("", 10), "");
    assert_eq!(get_position_handle("正好五个字", 5), "正好五个字");
}

#[test]
fn helper_returns_tail_by_characters() {
    let source_text = "一二三四五六七八九十";
    assert_eq!(get_position_handle(source_text, 3), "八九十");

    assert_eq!(get_position_handle(source_text, 3).chars().count(), 3);
}

#[test]
fn stream_limit_is_below_final_panel_limit() {
    assert_eq!(MAX_STREAM_CHARS, 8000);
    assert!(MAX_STREAM_CHARS < 20_000, "得比收工时那条路小");
}
