use super::*;

fn plugin_directory(name: &str) -> std::path::PathBuf {
    let position_one = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let directory_2 = std::env::temp_dir().join(format!(
        "nota-require-{name}-{}-{position_one}",
        std::process::id()
    ));
    std::fs::create_dir_all(&directory_2).expect("建临时拓展目录");
    directory_2
}

fn receive_probe(directory_2: &std::path::Path) {
    let _ = std::fs::remove_dir_all(directory_2);
}

fn pending_require_sandbox_item(name: &str) -> (Lua, std::path::PathBuf) {
    let lua = create_lua_sandbox().expect("沙箱该建得起来");
    let directory_2 = plugin_directory(name);
    install_require(&lua, &directory_2).expect("装 require");
    (lua, directory_2)
}

fn write_suffix_block(root_2: &std::path::Path, item_pair: &str, source: &str) {
    let p = root_2.join(item_pair);
    if let Some(service) = p.parent() {
        std::fs::create_dir_all(service).expect("建子目录");
    }
    std::fs::write(&p, source).expect("写模块");
}

fn need(lua: &Lua, name: &str) -> mlua::Value {
    let f: mlua::Function = lua.globals().get("require").expect("`require` 该装上了");
    f.call(name.to_owned()).expect("这次 require 不该抛")
}

fn require_error(lua: &Lua, name: &str) -> String {
    let f: mlua::Function = lua.globals().get("require").expect("`require` 该装上了");
    f.call::<mlua::Value>(name.to_owned())
        .expect_err("这次 require 该抛")
        .to_string()
}

#[test]
fn supports_two_module_path_styles() {
    let (lua, root_2) = pending_require_sandbox_item("两种写法");
    write_suffix_block(&root_2, "chart.lua", r#"return { name = "chart" }"#);
    write_suffix_block(&root_2, "ui/palette.lua", r#"return { fg = '#fff' }"#);

    write_suffix_block(&root_2, "kit/init.lua", "return { kind = \"包\" }");

    let value_4 = need(&lua, "chart");
    let value_4 = value_4.as_table().expect("`chart` 该给一张表");
    assert_eq!(value_4.get::<String>("name").unwrap(), "chart");

    let value_2 = need(&lua, "ui.palette");
    let value_2 = value_2.as_table().expect("`ui.palette` 该给一张表");
    assert_eq!(value_2.get::<String>("fg").unwrap(), "#fff");

    let and = need(&lua, "kit");
    let and = and.as_table().expect("`kit` 该给一张表");
    assert_eq!(and.get::<String>("kind").unwrap(), "包");

    receive_probe(&root_2);
}

#[test]
fn require_caches_modules() {
    let (lua, root_2) = pending_require_sandbox_item("只跑一次");

    write_suffix_block(
        &root_2,
        "counter.lua",
        "_G.__n = (_G.__n or 0) + 1\nreturn { n = _G.__n }",
    );

    let one = need(&lua, "counter");
    let one = one.as_table().expect("该给一张表").clone();
    let two = need(&lua, "counter");
    let two = two.as_table().expect("该给一张表").clone();

    assert_eq!(two.get::<i64>("n").unwrap(), 1, "模块被求值了两遍");

    one.set("后来加的", 42i64).unwrap();
    assert_eq!(
        two.get::<i64>("后来加的").unwrap(),
        42,
        "两次拿到的不是同一个表"
    );

    receive_probe(&root_2);
}

#[test]
fn module_without_return_is_cached_as_true() {
    let (lua, root_2) = pending_require_sandbox_item("返回空");
    write_suffix_block(&root_2, "empty.lua", "local x = 1");

    let receive = need(&lua, "empty");
    assert!(receive.is_nil(), "第一次该是 `nil`（模块没有返回值）");

    let two = need(&lua, "empty");
    assert!(
        matches!(two, mlua::Value::Boolean(true)),
        "第二次该给 `true`，实际：{two:?}"
    );

    receive_probe(&root_2);
}

#[test]
fn require_rejects_dotdot() {
    let (lua, root_2) = pending_require_sandbox_item("名字");
    for broken in [
        "",
        "   ",
        "/etc/passwd",
        "../外面",
        "a/../../外面",
        "a..b",
        "有中文",
        "a b",
        "a;b",
        "a$b",
        "a\\b",
    ] {
        let render = require_error(&lua, broken);
        assert!(
            render.contains("Invalid require name"),
            "`{broken}` should be rejected by the name check, got: {render}"
        );
    }
    receive_probe(&root_2);
}

#[test]
fn require_rejects_symlink_escape() {
    let (lua, root_2) = pending_require_sandbox_item("软链");
    let wai_surface = root_2
        .parent()
        .expect("临时目录该有爹")
        .join(format!("nota-require-偷来的-{}.lua", std::process::id()));
    std::fs::write(&wai_surface, "return { 偷来的 = true }").expect("写外面的文件");

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&wai_surface, root_2.join("link.lua")).expect("建软链");
        let render = require_error(&lua, "link");
        assert!(
            render.contains("resolves outside the workspace"),
            "the symlink should be rejected by resolve_in, got: {render}"
        );
    }

    let _ = std::fs::remove_file(&wai_surface);
    receive_probe(&root_2);
}

#[test]
fn require_rejects_oversized_module_sources() {
    let (lua, root_2) = pending_require_sandbox_item("oversized");
    let path = root_2.join("huge.lua");
    std::fs::write(
        &path,
        "x".repeat((LUA_MODULE_SOURCE_LIMIT_BYTES + 1) as usize),
    )
    .expect("write oversized module");

    let error = require_error(&lua, "huge");
    assert!(
        error.contains("Lua source limit"),
        "expected the module source limit to reject the file, got: {error}"
    );

    receive_probe(&root_2);
}

#[test]
fn reports_circular_dependency() {
    let (lua, root_2) = pending_require_sandbox_item("转圈");
    write_suffix_block(&root_2, "a.lua", r#"return require("b")"#);
    write_suffix_block(&root_2, "b.lua", r#"return require("a")"#);

    let render = require_error(&lua, "a");
    assert!(render.contains("转圈"), "循环依赖该给人话，实际：{render}");

    let render_2 = require_error(&lua, "a");
    assert!(
        render_2.contains("转圈"),
        "第二次该是同一句话，实际：{render_2}"
    );

    receive_probe(&root_2);
}

#[test]
fn reports_missing_module_candidates() {
    let (lua, root_2) = pending_require_sandbox_item("找不到");
    write_suffix_block(&root_2, "there.lua", "return 1");

    let render = require_error(&lua, "missing");
    assert!(
        render.contains("missing.lua"),
        "该说出试过哪个文件名：{render}"
    );
    assert!(render.contains("init.lua"), "两种写法都该提到：{render}");
    assert!(
        render.contains("inside the extension directory"),
        "expected the module search scope: {render}"
    );

    write_suffix_block(&root_2, "native.so", "");
    let render_2 = require_error(&lua, "native");
    assert!(
        render_2.contains("was not found as"),
        "`.so` must not be require-able: {render_2}"
    );

    receive_probe(&root_2);
}

#[test]
fn require_does_not_expose_standard_libraries() {
    let (lua, root_2) = pending_require_sandbox_item("包");
    for name_2 in ["package", "io", "os", "debug", "loadfile", "dofile"] {
        let v: mlua::Value = lua.globals().get(name_2).unwrap();
        assert!(
            v.is_nil(),
            "`{name_2}` 不该跟着 `require` 一起回来——补的是**一个函数**，\
             不是那个标准库（BUG-10 的闸不能拆）"
        );
    }

    let r: mlua::Value = lua.globals().get("require").unwrap();
    assert!(!r.is_nil(), "`require` 该装上——用例本身的前提没了");

    receive_probe(&root_2);
}
