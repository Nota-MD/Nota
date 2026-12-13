use super::*;

#[test]
fn sandbox_excludes_dangerous_globals() {
    let lua = create_lua_sandbox().expect("沙箱该建得起来");

    for name in BLOCKED_GLOBALS {
        let v: mlua::Value = lua.globals().get(name).unwrap();
        assert!(
            v.is_nil(),
            "`{name}` 不该在拓展的 Lua 里存在。它一旦存在，能力围栏就能被绕过去——\
             一个只申请 `ui.notify` 的拓展可以 `os.execute(\"rm -rf ~\")` \
             或 `io.open(\"/etc/shadow\")`（BUG-10）"
        );
    }
}

#[test]
fn lua_memory_limit_is_applied_per_state() {
    let limits = LuaRuntimeLimits {
        memory_bytes: 1024 * 1024,
        instruction_budget: 1_000_000,
        hook_interval: 100,
    };
    let lua =
        create_lua_sandbox_with_limits_result(limits).expect("limited sandbox should be created");
    rearm_lua_execution_budget(&lua).expect("quota should be available");

    let error = lua
        .load(r#"return string.rep("x", 2 * 1024 * 1024)"#)
        .eval::<String>()
        .expect_err("a Lua state must not allocate past its own memory limit");
    assert!(
        matches!(error, mlua::Error::MemoryError(_)),
        "expected a Lua memory error, got: {error}"
    );
}

#[test]
fn lua_instruction_budget_stops_infinite_loops() {
    let limits = LuaRuntimeLimits {
        memory_bytes: 4 * 1024 * 1024,
        instruction_budget: 10_000,
        hook_interval: 100,
    };
    let lua =
        create_lua_sandbox_with_limits_result(limits).expect("limited sandbox should be created");
    rearm_lua_execution_budget(&lua).expect("quota should be available");

    let error = lua
        .load("while true do end")
        .eval::<()>()
        .expect_err("an infinite Lua loop must exhaust its instruction budget");
    assert!(
        error.to_string().contains("extension execution budget"),
        "expected an execution-budget error, got: {error}"
    );
}

#[test]
fn lua_instruction_budget_covers_created_coroutines() {
    let limits = LuaRuntimeLimits {
        memory_bytes: 4 * 1024 * 1024,
        instruction_budget: 10_000,
        hook_interval: 100,
    };
    let lua =
        create_lua_sandbox_with_limits_result(limits).expect("limited sandbox should be created");
    rearm_lua_execution_budget(&lua).expect("quota should be available");

    let error = lua
        .load(
            r#"
            local thread = coroutine.create(function()
                while true do end
            end)
            local ok, message = coroutine.resume(thread)
            error(message)
            "#,
        )
        .eval::<()>()
        .expect_err("coroutine.create must inherit the instruction budget");
    assert!(
        error.to_string().contains("extension execution budget"),
        "expected an execution-budget error from the coroutine, got: {error}"
    );
}

#[test]
fn lua_instruction_budget_covers_wrapped_coroutines() {
    let limits = LuaRuntimeLimits {
        memory_bytes: 4 * 1024 * 1024,
        instruction_budget: 10_000,
        hook_interval: 100,
    };
    let lua =
        create_lua_sandbox_with_limits_result(limits).expect("limited sandbox should be created");
    rearm_lua_execution_budget(&lua).expect("quota should be available");

    let error = lua
        .load(
            r#"
            local run = coroutine.wrap(function()
                while true do end
            end)
            run()
            "#,
        )
        .eval::<()>()
        .expect_err("coroutine.wrap must inherit the instruction budget");
    assert!(
        error.to_string().contains("extension execution budget"),
        "expected an execution-budget error from the wrapped coroutine, got: {error}"
    );
}

#[test]
fn lua_instruction_budget_is_rearmed_for_each_host_call() {
    let limits = LuaRuntimeLimits {
        memory_bytes: 4 * 1024 * 1024,
        instruction_budget: 20_000,
        hook_interval: 100,
    };
    let lua =
        create_lua_sandbox_with_limits_result(limits).expect("limited sandbox should be created");
    rearm_lua_execution_budget(&lua).expect("quota should be available");

    let error = lua
        .load("for i = 1, 100000 do local x = i end")
        .eval::<()>()
        .expect_err("the first call should consume its budget");
    assert!(error.to_string().contains("extension execution budget"));

    rearm_lua_execution_budget(&lua).expect("the next host call should rearm the quota");
    let value = lua
        .load("return 6 * 7")
        .eval::<i32>()
        .expect("a small call should succeed after rearming");
    assert_eq!(value, 42);
}

#[test]
fn mlua_default_safe_contain_io_and_os() {
    let lua = Lua::new();
    for name in ["io", "os", "package", "require"] {
        let v: mlua::Value = lua.globals().get(name).unwrap();
        assert!(
            !v.is_nil(),
            "`Lua::new()` 里 `{name}` 竟然不存在了——mlua 的默认值变了！\
             本文件顶上「第一道闸曾经是假的」那一段的前提没了，\
             请重新判一次 `硬化的_lua()` 该怎么写，再改这条断言"
        );
    }

    let dbg: mlua::Value = lua.globals().get("debug").unwrap();
    assert!(dbg.is_nil(), "`debug` 不该在 `Lua::new()` 里");
}

#[test]
fn builtin_plugins_use_sandbox() {
    let lua = create_lua_sandbox().expect("沙箱该建得起来");
    let mut edit_one_passed_record = 0;

    for dir in crate::paths::builtin_plugins_dirs(None) {
        let Ok(item_target_list) = std::fs::read_dir(&dir) else {
            continue;
        };
        for item_target in item_target_list.flatten() {
            let manifest_path_2 = item_target.path().join("plugin.toml");
            if !manifest_path_2.is_file() {
                continue;
            }

            let m = crate::plugin::manifest::Manifest::load(&manifest_path_2)
                .unwrap_or_else(|e| panic!("`{}` 读不出来：{e}", manifest_path_2.display()));

            let one_part = lua_files_in_plugin(&m.dir);
            assert!(
                !one_part.is_empty(),
                "`{}` 里一份 `.lua` 都没扫到——入口 `{}` 呢？",
                m.dir.display(),
                m.meta.entry
            );

            for call_current in one_part {
                let code = std::fs::read_to_string(&call_current)
                    .unwrap_or_else(|e| panic!("`{}` 读不出来：{e}", call_current.display()));

                lua.load(&code)
                    .set_name(call_current.to_string_lossy().as_ref())
                    .into_function()
                    .unwrap_or_else(|e| panic!("`{}` 编译不过：{e}", call_current.display()));

                edit_one_passed_record += 1;
            }
        }
    }

    assert!(
        edit_one_passed_record >= 2,
        "一个内置拓展都没扫到（扫到 {edit_one_passed_record} 个）——`plugins/` 是挪走了，\
         还是 `builtin_plugins_dirs` 改了？测试要跟着改，别把这条删了"
    );
}

fn lua_files_in_plugin(directory: &std::path::Path) -> Vec<std::path::PathBuf> {
    fn walk(directory_2: &std::path::Path, receive_to: &mut Vec<std::path::PathBuf>) {
        let Ok(item_target_list) = std::fs::read_dir(directory_2) else {
            return;
        };
        for item_target in item_target_list.flatten() {
            let p = item_target.path();
            if p.is_dir() {
                walk(&p, receive_to);
            } else if p.extension().is_some_and(|e| e == "lua") {
                receive_to.push(p);
            }
        }
    }
    let mut receive_to = Vec::new();
    walk(directory, &mut receive_to);
    receive_to.sort();
    receive_to
}

fn builtin_plugin_source(id: &str) -> Option<String> {
    for dir in crate::paths::builtin_plugins_dirs(None) {
        let into_port = dir.join(id).join("main.lua");
        if let Ok(s) = std::fs::read_to_string(&into_port) {
            return Some(s);
        }
    }
    None
}

#[test]
fn slidev_source_uses_theme_resolver() {
    let lua = create_lua_sandbox().expect("沙箱该建得起来");
    let source_3 = builtin_plugin_source("slidev").expect("内置拓展里该有一份 slidev/main.lua");

    let position_2 = "return M";
    let check_drop = source_3.trim_end();
    assert!(
        check_drop.ends_with(position_2),
        "`slidev/main.lua` 的结尾不再是 `{position_2}` 了——这条测试的挂钩要跟着改"
    );
    let pending = format!(
        "{}\nreturn {{ theme_from_text = theme_from_text, theme_package = theme_package, \
         theme_argument = theme_argument, describe_probe = describe_probe }}\n",
        &check_drop[..check_drop.len() - position_2.len()]
    );
    let table_2: mlua::Table = lua
        .load(&pending)
        .set_name("slidev/main.lua（测试挂钩）")
        .eval()
        .expect("整段该跑得起来：模块级语句不许碰 `nota`");
    let read_2: mlua::Function = table_2.get("theme_from_text").expect("读函数");
    let fan: mlua::Function = table_2.get("theme_package").expect("翻函数");

    let use_inner: [(&str, &str, Option<&str>); 10] = [
        ("---\ntheme: seriph\n---\n# 一页\n", "普通", Some("seriph")),
        ("---\r\ntheme: seriph\r\n---\r\n", "CRLF", Some("seriph")),
        ("---\ntheme: \"seriph\"\n---\n", "带引号", Some("seriph")),
        (
            "---\ntheme: seriph # 备选：default\n---\n",
            "行尾注释",
            Some("seriph"),
        ),
        ("﻿---\ntheme: seriph\n---\n", "带 BOM", Some("seriph")),
        ("# 一页\n\n---\n\ntheme: seriph\n", "分隔线不在开头", None),
        ("---\ntheme: seriph\n", "没有收尾", None),
        ("---\ntitle: 一页\n---\n", "没写 theme", None),
        ("---\ntheme:\n---\n", "值是空的", None),
        ("", "空文档", None),
    ];
    for (body_2, name_2, expected_2) in use_inner {
        let to = read_2.call::<Option<String>>(body_2.to_owned()).unwrap();
        assert_eq!(
            to.as_deref(),
            expected_2,
            "「{name_2}」那份正文读出来的主题不对：{to:?}（正文：{body_2:?}）"
        );
    }

    let reverse_use_inner: [(&str, Option<&str>); 5] = [
        ("seriph", Some("@slidev/theme-seriph")),
        ("none", None),
        ("./我的主题", None),
        ("@org/我的主题", None),
        ("/tmp/主题", None),
    ];
    for (name_2, expected_2) in reverse_use_inner {
        let to = fan.call::<Option<String>>(name_2.to_owned()).unwrap();
        assert_eq!(to.as_deref(), expected_2, "`theme: {name_2}` 该问的包不对");
    }

    let default_2 = fan.call::<Option<String>>(mlua::Value::Nil).unwrap();
    assert_eq!(
        default_2.as_deref(),
        Some("@slidev/theme-default"),
        "没写主题时该问默认包"
    );

    assert!(
        source_3
            .contains(r#"{ need = "node_modules/" .. pkg, pkg = pkg, theme_name = theme_name }"#),
        "`required_theme` 拼 `need` 的那一行变了——宿主收的是相对路径，改法要看 \
         `devserver/probe.rs`；`theme_name` 是下面第 四 段那两支的判据，一起带出去"
    );

    let say: mlua::Function = table_2.get("describe_probe").expect("翻译函数");
    let choose_theme_arg: mlua::Function = table_2
        .get("theme_argument")
        .expect("theme argument selector");

    let probe_package = |state: &str, root: Option<&str>, marker: bool, need: Option<bool>| {
        let t = lua.create_table()?;
        t.set("state", state)?;
        t.set("version", "53.0.0")?;
        t.set("command", "npx @slidev/cli")?;
        t.set("detail", "")?;
        t.set("marker_found", marker)?;
        if let Some(r) = root {
            t.set("root", r)?;
        }
        if let Some(n) = need {
            t.set("need_found", n)?;
        }
        Ok::<mlua::Table, mlua::Error>(t)
    };

    let need = |theme_name: Option<&str>, pkg: &str| {
        let t = lua.create_table()?;
        t.set("need", format!("node_modules/{pkg}"))?;
        t.set("pkg", pkg)?;
        if let Some(n) = theme_name {
            t.set("theme_name", n)?;
        }
        Ok::<mlua::Table, mlua::Error>(t)
    };
    let fan = |p: mlua::Table, w: mlua::Table| -> mlua::Table {
        say.call((p, w)).expect("`describe_probe` 不该抛错")
    };

    let d = fan(
        probe_package("ready", Some("/tmp/甲"), false, Some(false)).unwrap(),
        need(None, "@slidev/theme-default").unwrap(),
    );
    assert_eq!(
        d.get::<String>("state").unwrap(),
        "notheme",
        "缺那个包该报 notheme"
    );
    let each_write_render: String = d.get("message").unwrap();
    let each_write_system: String = d.get("detail").unwrap();

    assert_eq!(d.get::<bool>("fallback").unwrap(), true);
    assert!(
        each_write_render.contains("without a theme"),
        "theme-less fallback message: {each_write_render}"
    );
    assert!(
        each_write_system.contains("--theme=none"),
        "preview must use Slidev's no-theme override: {each_write_system}"
    );
    assert!(
        each_write_system.contains("npm i"),
        "装包那条路也得在：{each_write_system}"
    );

    let missing_default = probe_package("ready", Some("/tmp/甲"), false, Some(false)).unwrap();
    let default_name = need(None, "@slidev/theme-default").unwrap();
    let selected: Option<String> = choose_theme_arg
        .call((missing_default, default_name))
        .expect("theme argument selector");
    assert_eq!(selected.as_deref(), Some("--theme=none"));

    let d = fan(
        probe_package("ready", Some("/tmp/甲"), true, Some(false)).unwrap(),
        need(Some("seriph"), "@slidev/theme-seriph").unwrap(),
    );
    assert_eq!(d.get::<String>("state").unwrap(), "notheme");
    let write_render: String = d.get("message").unwrap();
    let write_system: String = d.get("detail").unwrap();
    assert!(
        !write_render.contains("names no theme"),
        "写了 `theme:` 的文档不许说「没写主题」：{write_render}"
    );

    assert!(
        write_system.contains("slidev-theme-"),
        "写了主题的那支该讲解析顺序：{write_system}"
    );
    assert!(
        !each_write_system.contains("slidev-theme-"),
        "没写主题的那支讲解析顺序是废话：{each_write_system}"
    );

    let missing_named = probe_package("ready", Some("/tmp/甲"), true, Some(false)).unwrap();
    let named_theme = need(Some("seriph"), "@slidev/theme-seriph").unwrap();
    let selected: Option<String> = choose_theme_arg
        .call((missing_named, named_theme))
        .expect("theme argument selector");
    assert_eq!(selected, None, "explicit themes must never be replaced");

    let d = fan(
        probe_package("ready", Some("/tmp/甲"), true, Some(true)).unwrap(),
        need(None, "@slidev/theme-default").unwrap(),
    );
    assert_eq!(d.get::<String>("state").unwrap(), "ready");

    let d = fan(
        probe_package("ready", Some("/tmp/甲"), true, None).unwrap(),
        need(None, "@slidev/theme-default").unwrap(),
    );
    assert_eq!(d.get::<String>("state").unwrap(), "ready");
}

#[test]
fn dangerous_globals_are_absent() {
    let libs = sandbox_libraries();
    for (name, flag) in [
        ("io", mlua::StdLib::IO),
        ("os", mlua::StdLib::OS),
        ("package", mlua::StdLib::PACKAGE),
        ("debug", mlua::StdLib::DEBUG),
    ] {
        assert!(
            !libs.contains(flag),
            "`拓展标准库()` 里不该含 `{name}`——它正是要挡的东西（BUG-10）"
        );
    }

    for (name, flag) in [
        ("coroutine", mlua::StdLib::COROUTINE),
        ("table", mlua::StdLib::TABLE),
        ("string", mlua::StdLib::STRING),
        ("math", mlua::StdLib::MATH),
    ] {
        assert!(libs.contains(flag), "`{name}` 该留着，拓展日常要用");
    }
}

#[test]
fn plugin_run_not_os_execute() {
    let lua = create_lua_sandbox().expect("沙箱该建得起来");
    let err = lua
        .load(r#"os.execute("touch /tmp/nota-sandbox-should-never-exist")"#)
        .eval::<mlua::Value>()
        .unwrap_err();
    let msg = err.to_string();
    assert!(
        msg.contains("nil value") || msg.contains("os"),
        "该报「`os` 是 nil」，实际：{msg}"
    );
    assert!(
        !std::path::Path::new("/tmp/nota-sandbox-should-never-exist").exists(),
        "文件竟然建出来了——沙箱没挡住"
    );
}

#[test]
fn multiple_plugin_require_paths_share_sandbox() {
    let mut request_passed_value_record = 0;

    for dir in crate::paths::builtin_plugins_dirs(None) {
        let Ok(item_target_list) = std::fs::read_dir(&dir) else {
            continue;
        };
        for item_target in item_target_list.flatten() {
            let manifest_path_2 = item_target.path().join("plugin.toml");
            if !manifest_path_2.is_file() {
                continue;
            }
            let m = crate::plugin::manifest::Manifest::load(&manifest_path_2)
                .unwrap_or_else(|e| panic!("`{}` 读不出来：{e}", manifest_path_2.display()));

            let lua = create_lua_sandbox().expect("沙箱该建得起来");
            install_require(&lua, &m.dir)
                .unwrap_or_else(|e| panic!("`{}` 的 require 装不上：{e}", m.meta.id));

            for call_current in lua_files_in_plugin(&m.dir) {
                let name = call_current
                    .file_stem()
                    .expect("`.lua` 文件该有 stem")
                    .to_string_lossy()
                    .to_string();
                if name == "main" {
                    continue;
                }

                let table_2: mlua::Table = lua
                    .load(format!("return require({name:?})"))
                    .set_name(format!("{}（测试挂钩）", call_current.display()))
                    .eval()
                    .unwrap_or_else(|e| {
                        panic!(
                            "`{}` 里的 `require({name:?})` 跑不通：{e}\n                             ⚠️ 模块名对不上、有循环依赖、或者模块级语句碰了 `nota`，                             三种都会在这里现形",
                             m.meta.id
                        )
                    });

                assert!(
                    table_2.pairs::<mlua::Value, mlua::Value>().count() > 0,
                    "`{}/{}.lua` require 回来是一张空表——`return M` 呢？",
                    m.meta.id,
                    name
                );
                request_passed_value_record += 1;
            }
        }
    }

    assert!(
        request_passed_value_record >= 2,
        "一个多文件插件的兄弟模块都没求到值（求到 {request_passed_value_record} 个）——         `plugins/` 里那几份多文件插件（`stats` / `git` / `ai`）是没了，         还是都不拆了？这条用例的判据要跟着改，别删"
    );
}
