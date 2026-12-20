use super::*;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nota-pandoc-test-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("建临时目录");
    dir
}

#[cfg(unix)]
fn add_name_zero(tag: &str, body_2: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let path = temp_dir(tag).join("假pandoc");
    std::fs::write(&path, format!("#!/bin/sh\n{body_2}\n")).unwrap();

    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    path
}

#[test]
fn build_args_include_markdown_source() {
    let args = build_args(
        &[],
        Format::Docx,
        Path::new("/tmp/出.docx"),
        Some(Path::new("/home/u/文档")),
        None,
        &[],
        None,
        None,
    );
    assert!(args.contains(&"--from=markdown".to_string()));
    assert!(args.contains(&"--to=docx".to_string()));
    assert!(args.contains(&"--standalone".to_string()));
    assert!(args.contains(&"--resource-path=/home/u/文档".to_string()));

    assert!(!args.iter().any(|a| a.ends_with(".md")), "{args:?}");
    assert_eq!(args.last().unwrap(), "/tmp/出.docx");
}

#[test]
fn import_args_include_docx_and_markdown() {
    let args = build_import_args(
        &["--sandbox".to_string()],
        ImportFormat::Docx,
        Path::new("/home/u/源文件.docx"),
    );
    assert_eq!(args[0], "--sandbox");
    assert!(args.contains(&"--from=docx".to_string()), "{args:?}");
    assert!(args.contains(&"--to=markdown".to_string()), "{args:?}");
    assert!(args.contains(&"--wrap=none".to_string()), "{args:?}");
    assert!(
        args.contains(&"--markdown-headings=atx".to_string()),
        "{args:?}"
    );
    assert_eq!(args.last().unwrap(), "/home/u/源文件.docx");
}

#[test]
#[cfg(unix)]
fn import_uses_stdout_and_filters_warnings() {
    let dir = temp_dir("import-stdout");
    let source = dir.join("输入.docx");
    std::fs::write(&source, b"not a real docx").unwrap();
    let fake = add_name_zero(
        "import-bin",
        "printf '# 导入标题\\n\\n正文 🎉\\n'; printf 'WARNING: 图片没找到\\n' >&2",
    );
    let out = import_with(&fake.display().to_string(), ImportFormat::Docx, &source)
        .expect("假 pandoc 成功时应当返回正文");
    assert_eq!(out.markdown, "# 导入标题\n\n正文 🎉\n");
    assert!(out.warnings.contains("图片没找到"), "{}", out.warnings);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn pdf_args_include_engine() {
    let pdf = build_args(
        &[],
        Format::Pdf,
        Path::new("/tmp/a.pdf"),
        None,
        Some("xelatex"),
        &[],
        None,
        None,
    );
    assert!(pdf.contains(&"--pdf-engine=xelatex".to_string()), "{pdf:?}");

    let each_engine = build_args(
        &[],
        Format::Pdf,
        Path::new("/tmp/a.pdf"),
        None,
        None,
        &[],
        None,
        None,
    );
    assert!(!each_engine.iter().any(|a| a.starts_with("--pdf-engine")));

    let docx = build_args(
        &[],
        Format::Docx,
        Path::new("/tmp/a.docx"),
        None,
        Some("xelatex"),
        &[],
        None,
        None,
    );
    assert!(
        !docx.iter().any(|a| a.starts_with("--pdf-engine")),
        "{docx:?}"
    );
}

#[test]
fn extra_args_precede_input() {
    let args = build_args(
        &["--sandbox".to_string()],
        Format::Odt,
        Path::new("/tmp/a.odt"),
        None,
        None,
        &[],
        None,
        None,
    );
    assert_eq!(args[0], "--sandbox");
    assert_eq!(args[1], "--from=markdown");
}

#[test]
fn extra_args_are_appended_after_base_args() {
    let args = build_args(
        &[],
        Format::Docx,
        Path::new("/tmp/出.docx"),
        None,
        None,
        &["--reference-doc=我的模板.docx".to_string()],
        None,
        None,
    );
    let e_wai = args
        .iter()
        .position(|a| a.starts_with("--reference-doc="))
        .unwrap();
    let character_add = args.iter().position(|a| a == "--from=markdown").unwrap();
    assert!(
        e_wai < character_add,
        "额外参数应当排在 `--from` 前面：{args:?}"
    );

    assert!(args.contains(&"--reference-doc=我的模板.docx".to_string()));
}

#[test]
fn splits_quoted_extra_arguments() {
    let part = part_word("--metadata title=\"我的 书\" --toc").expect("引号配对");
    assert_eq!(
        part,
        vec![
            "--metadata".to_string(),
            "title=我的 书".to_string(),
            "--toc".to_string()
        ]
    );

    assert!(part_word("").unwrap().is_empty());
    assert!(part_word("   \n ").unwrap().is_empty());

    let err = part_word("--metadata title=\"我的 书").unwrap_err();
    assert!(err.to_string().contains("unbalanced quotes"), "{err}");
}

#[test]
fn theme_css_is_only_passed_to_epub() {
    let css = Path::new("/tmp/主题.css");
    let epub = build_args(
        &[],
        Format::Epub,
        Path::new("/tmp/a.epub"),
        None,
        None,
        &[],
        Some(css),
        None,
    );
    assert!(
        epub.contains(&"--css=/tmp/主题.css".to_string()),
        "epub 是唯一认 CSS 的那种，必须给：{epub:?}"
    );

    for (is, target_3) in [
        (Format::Docx, "/tmp/a.docx"),
        (Format::Pdf, "/tmp/a.pdf"),
        (Format::Latex, "/tmp/a.tex"),
        (Format::Odt, "/tmp/a.odt"),
        (Format::Rtf, "/tmp/a.rtf"),
        (Format::Opml, "/tmp/a.opml"),
    ] {
        let args = build_args(
            &[],
            is,
            Path::new(target_3),
            None,
            None,
            &[],
            Some(css),
            None,
        );
        assert!(
            !args.iter().any(|a| a.starts_with("--css=")),
            "{} 吃不下 CSS，不该拿到 --css：{args:?}",
            is.display_name()
        );
    }
}

#[test]
fn unusable_theme_css_is_not_materialized() {
    assert!(
        theme_css_file("", Format::Epub, None).unwrap().is_none(),
        "没有主题就不带"
    );
    assert!(
        theme_css_file("   \n", Format::Epub, None).unwrap().is_none(),
        "全是空白也一样"
    );
    assert!(
        theme_css_file("h1 { color: red }", Format::Docx, None)
            .unwrap()
            .is_none(),
        "docx 吃不下 CSS，连文件都不该落"
    );
}

#[test]
#[cfg(unix)]
fn epub_export_embeds_theme_css() {
    let dir = temp_dir("css");
    let target = dir.join("抄到的.css");
    let target_3 = dir.join("出.epub");
    let add_pandoc = add_name_zero(
        "css-bin",
        &format!(
            "for a in \"$@\"; do case \"$a\" in --css=*) cp \"${{a#--css=}}\" {} ;; esac; done; \
             cat > /dev/null; : > {}",
            target.display(),
            target_3.display()
        ),
    );
    let extras = PandocExtras {
        theme_css: "h1 { color: #123456 }\n".to_string(),
        pandoc_args: String::new(),
        page_layout: None,
    };
    export_with(
        &add_pandoc.display().to_string(),
        Format::Epub,
        "正文",
        &target_3,
        None,
        None,
        &extras,
    )
    .expect("应该成功");
    assert_eq!(
        std::fs::read_to_string(&target).unwrap(),
        "h1 { color: #123456 }\n",
        "pandoc 那一刻读到的那份文件，应当就是我们写的那几行"
    );

    for item_2 in std::fs::read_dir(std::env::temp_dir()).unwrap().flatten() {
        let name = item_2.file_name().to_string_lossy().to_string();
        if !(name.starts_with("nota-导出主题-") && name.ends_with(".css")) {
            continue;
        }
        let content_2 = std::fs::read_to_string(item_2.path()).unwrap_or_default();
        assert_ne!(
            content_2, "h1 { color: #123456 }\n",
            "临时 CSS 用完就该删掉：{name}"
        );
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn missing_pandoc_reports_install_hint() {
    let out = probe_with("nota-绝对没有这个命令");
    assert_eq!(out.state, ProbeState::Missing);
    assert!(out.message.contains("Could not find"), "{}", out.message);

    assert!(out.detail.contains("install pandoc"), "{}", out.detail);
    assert!(out.version.is_none());
}

#[test]
#[cfg(unix)]
fn probe_reports_version() {
    let add = add_name_zero("version", "echo pandoc 3.1.11");
    let out = probe_with(&add.display().to_string());
    assert_eq!(out.state, ProbeState::Ready, "{}", out.detail);
    assert_eq!(out.version.as_deref(), Some("pandoc 3.1.11"));
    assert!(out.message.contains("pandoc 3.1.11"), "{}", out.message);
}

#[test]
#[cfg(unix)]
fn probe_timeout_is_reported() {
    let add = add_name_zero("hang", "sleep 30");
    let out = probe_with(&add.display().to_string());
    assert_eq!(out.state, ProbeState::Unknown);
    assert!(
        out.message.contains("did not return within"),
        "{}",
        out.message
    );
}

#[test]
#[cfg(unix)]
fn probe_exit_without_version_is_unknown() {
    let out = probe_with("false");
    assert_eq!(out.state, ProbeState::Unknown);
    assert!(
        out.message.contains("did not report a version"),
        "{}",
        out.message
    );
}

#[test]
fn empty_probe_name_stays_unknown() {
    let out = probe_with("   ");
    assert_eq!(out.state, ProbeState::Unknown);
    assert!(out.message.contains(ENV_CMD), "{}", out.message);
}

#[test]
#[cfg(unix)]
fn find_in_path_prefers_xelatex() {
    use std::os::unix::fs::PermissionsExt;
    let dir = temp_dir("engine");

    for name in ["pdflatex", "xelatex"] {
        let p = dir.join(name);
        std::fs::write(&p, b"#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let path = OsString::from(dir.display().to_string());
    assert_eq!(find_in_path(ENGINES, &path).as_deref(), Some("xelatex"));

    let empty_can = temp_dir("engine-noexec");
    std::fs::write(empty_can.join("xelatex"), b"").unwrap();
    let path = OsString::from(empty_can.display().to_string());
    assert_eq!(find_in_path(ENGINES, &path), None);

    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_dir_all(&empty_can);
}

#[test]
fn empty_path_has_no_candidates() {
    assert_eq!(find_in_path(ENGINES, &OsString::from("")), None);
}

#[test]
fn command_env_requests_utf8() {
    assert!(is_utf8("C.UTF-8"));
    assert!(is_utf8("zh_CN.UTF-8"));

    assert!(is_utf8("en_US.utf8"));
    assert!(!is_utf8("C"));
    assert!(!is_utf8("POSIX"));
    assert!(!is_utf8("en_US.ISO-8859-1"));
}

#[test]
fn success_message_lists_first_warnings() {
    let za =
        "一句杂音\n[WARNING] 第 1 条\n[WARNING] 第 2 条\n[WARNING] 第 3 条\n[WARNING] 第 4 条\n";
    let s = success_work_is_warning(za);
    assert!(s.contains("第 1 条"), "{s}");
    assert!(!s.contains("一句杂音"), "杂音不该进提示语：{s}");
    assert!(!s.contains("第 4 条"), "超过上限的不列：{s}");
    assert!(
        s.contains("(1 similar messages omitted)"),
        "expected the omitted-warning count: {s}"
    );

    assert_eq!(success_work_is_warning("啥也没有\n"), "");
}

#[test]
#[cfg(unix)]
fn export_reports_pandoc_warnings() {
    let dir = temp_dir("warn");
    let target = dir.join("出.docx");
    let add_pandoc = add_name_zero(
        "warn-bin",
        &format!(
            "echo '[WARNING] Could not fetch resource 点.png' >&2; cat > {}",
            target.display()
        ),
    );
    let warning = export_with(
        &add_pandoc.display().to_string(),
        Format::Docx,
        "正文",
        &target,
        None,
        None,
        &PandocExtras::default(),
    )
    .expect("应该成功");
    assert!(warning.contains("点.png"), "{warning}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
#[cfg(unix)]
fn export_passes_markdown_on_stdin() {
    let dir = temp_dir("stdin");
    let target = dir.join("out.md");
    let add_pandoc = add_name_zero("stdin-bin", &format!("cat > {}", target.display()));
    export_with(
        &add_pandoc.display().to_string(),
        Format::Docx,
        "# 标题\n正文 🎉\n",
        &target,
        None,
        None,
        &PandocExtras::default(),
    )
    .expect("应该成功");
    assert_eq!(
        std::fs::read_to_string(&target).unwrap(),
        "# 标题\n正文 🎉\n"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
#[cfg(unix)]
fn resolves_image_relative_to_document() {
    let dir = temp_dir("cwd");
    let target = dir.join("out.md");

    let add_pandoc = add_name_zero(
        "cwd-bin",
        &format!("pwd > {}; cat > /dev/null", target.display()),
    );
    export_with(
        &add_pandoc.display().to_string(),
        Format::Docx,
        "![](./img.png)",
        &target,
        Some(&dir),
        None,
        &PandocExtras::default(),
    )
    .expect("应该成功");
    let package_directory = std::fs::read_to_string(&target).unwrap();

    assert!(
        package_directory
            .trim()
            .ends_with(&dir.file_name().unwrap().to_string_lossy().to_string()),
        "跑在 {package_directory:?}，应该是 {dir:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
#[cfg(unix)]
fn export_failure_reports_short_reason() {
    let dir = temp_dir("nofile");
    let target = dir.join("不存在.pdf");
    let err = export_with(
        "true",
        Format::Pdf,
        "正文",
        &target,
        None,
        None,
        &PandocExtras::default(),
    )
    .unwrap_err();
    assert!(err.to_string().contains("was not created"), "{err}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
#[cfg(unix)]
fn export_failure_includes_stderr() {
    let dir = temp_dir("fail");
    let target = dir.join("出.docx");
    let add_pandoc = add_name_zero("fail-bin", "echo 第 3 行有个表格看不懂 >&2; exit 4");
    let err = export_with(
        &add_pandoc.display().to_string(),
        Format::Docx,
        "正文",
        &target,
        None,
        None,
        &PandocExtras::default(),
    )
    .unwrap_err();
    let msg = err.to_string();
    assert!(msg.contains("表格看不懂"), "{msg}");
    assert!(
        msg.contains("Word Document"),
        "error must name the target format: {msg}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn export_failure_mentions_pandoc() {
    let dir = temp_dir("nomissing");
    let target = dir.join("出.docx");
    let err = export_with(
        "nota-绝对没有这个命令",
        Format::Docx,
        "正文",
        &target,
        None,
        None,
        &PandocExtras::default(),
    )
    .unwrap_err();
    assert!(err.to_string().contains("Could not find"), "{err}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn parses_command_paths() {
    let write_four = parse_2("/opt/pandoc/bin/pandoc").expect("命令不是空的");
    assert_eq!(write_four.program, "/opt/pandoc/bin/pandoc");
    assert!(write_four.env.is_empty(), "普通路径不该给任何环境垫片");

    #[cfg(unix)]
    {
        let at_path = parse_2("sh").expect("命令不是空的");
        assert_eq!(at_path.program, "sh");
        assert_eq!(at_path.source_2, "PATH");
    }
}

#[test]
fn empty_command_becomes_none() {
    assert!(parse_2("   ").is_none(), "空命令该给 None");

    let each_has = parse_2("nota-绝对没有这个命令").expect("命令不是空的");
    assert_eq!(each_has.program, "nota-绝对没有这个命令");
    assert!(each_has.env.is_empty());
}

#[test]
fn parses_executable_and_env() {
    let land = parse_2("/没有这个/pandoc --sandbox").expect("命令不是空的");
    assert_eq!(land.args, vec!["--sandbox".to_string()]);
}

#[test]
fn path_environment_includes_host_bin() {
    let point = probe_candidate();
    let path = point
        .iter()
        .find(|(k, _)| k == "PATH")
        .expect("必须有 PATH");
    assert!(path.1.contains("/run/host/usr/bin"), "{}", path.1);
}

#[test]
fn discovers_host_bind_mounts() {
    let has_2 = candidates_directory()
        .iter()
        .any(|c| c.dir.starts_with("/run/host"));
    let change_has =
        Path::new("/run/host/usr/bin").is_dir() || Path::new("/run/host/usr/local/bin").is_dir();
    assert_eq!(has_2, change_has);
}

#[test]
fn parses_host_pandoc_path() {
    let speed_main = Path::new("/run/host/usr/bin/pandoc");
    if !is_executable_file(speed_main) || at_path_inner("pandoc") {
        return;
    }
    let land = parse_2("pandoc").expect("命令不是空的");
    assert_eq!(land.program, speed_main.display().to_string());
    assert!(
        land.env.iter().any(|(k, _)| k == "LD_LIBRARY_PATH"),
        "宿主那份要补动态库路径（liblua5.4）"
    );
    assert!(
        land.env.iter().any(|(k, _)| k == "pandoc_datadir"),
        "宿主那份的数据目录是编进二进制的，得靠这个变量指过去"
    );
}
