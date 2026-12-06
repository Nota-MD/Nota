use std::path::{Path, PathBuf};

use crate::error::{NotaError, Result};

use super::target::extract_name_from_address;
use super::*;
use crate::settings::image::InsertImageAction as A;

fn default_rule() -> InsertionRule {
    InsertionRule {
        action: A::None,
        apply_to_local: true,
        apply_to_remote: false,
        custom_dir: String::new(),
        prefer_relative: false,
        add_dot_slash: false,
        escape_url: false,
    }
}

fn document_directory() -> PathBuf {
    PathBuf::from("/home/u/文档")
}

fn filename_2(p: &Path) -> String {
    p.file_name().unwrap().to_string_lossy().to_string()
}

#[test]
fn network_addresses_accept_only_http_and_https() {
    assert!(is_network_address("https://a/b.png"));
    assert!(is_network_address("HTTP://A/B.PNG"));
    assert!(is_network_address("  http://a/b  "));

    assert!(!is_network_address("data:image/png;base64,AAAA"));
    assert!(!is_network_address("//cdn.example.com/a.png"));
    assert!(!is_network_address("./img/a.png"));
    assert!(!is_network_address("/home/u/a.png"));
}

#[test]
fn encode_markdown_address_escapes_special_characters() {
    assert_eq!(encode_markdown_address("图 片.png", false), "图%20片.png");
    assert_eq!(encode_markdown_address("a\"b.png", false), "a%22b.png");
    assert_eq!(encode_markdown_address("a<b>c.png", false), "a%3Cb%3Ec.png");
    assert_eq!(
        encode_markdown_address("带`反引号`.png", false),
        "带%60反引号%60.png"
    );

    assert_eq!(
        encode_markdown_address("笔记-①🍎.png", false),
        "笔记-①🍎.png"
    );
}

#[test]
fn preserves_existing_percent_escapes() {
    assert_eq!(encode_markdown_address("a%20b.png", false), "a%20b.png");
    assert_eq!(encode_markdown_address("a%2Fb.png", false), "a%2Fb.png");

    assert_eq!(encode_markdown_address("100%.png", false), "100%25.png");
    assert_eq!(encode_markdown_address("100%zz.png", false), "100%25zz.png");

    assert_eq!(
        encode_markdown_address("https://a/100%.png", true),
        "https://a/100%.png"
    );
}

#[test]
fn preserves_remote_query_and_fragment() {
    let u = "https://a/b.png?v=2#p3";
    assert_eq!(encode_markdown_address(u, true), u);

    assert_eq!(encode_markdown_address("图?片.png", false), "图%3F片.png");
    assert_eq!(encode_markdown_address("图#1.png", false), "图%231.png");
}

#[test]
fn computes_relative_path_for_file_in_same_directory() {
    assert_eq!(
        relative_path(Path::new("/a/b"), Path::new("/a/b/c.png")).unwrap(),
        "c.png"
    );

    assert_eq!(
        relative_path(Path::new("/a/b"), Path::new("/a/b/img/c.png")).unwrap(),
        "img/c.png"
    );

    assert_eq!(
        relative_path(Path::new("/a/b"), Path::new("/a/c.png")).unwrap(),
        "../c.png"
    );

    assert_eq!(
        relative_path(Path::new("/a/b/c"), Path::new("/x/y.png")).unwrap(),
        "../../../x/y.png"
    );

    assert!(!relative_path(Path::new("/a/b"), Path::new("/a/b/c.png"))
        .unwrap()
        .contains('\\'));
}

#[test]
fn rejects_relative_path_for_mismatched_roots() {
    assert!(relative_path(Path::new("a/b"), Path::new("/a/b/c.png")).is_none());
    assert!(relative_path(Path::new("/a/b"), Path::new("c.png")).is_none());
}

#[test]
fn resolves_local_file_relative_to_document_directory() {
    let directory_2 = document_directory();

    assert_eq!(
        resolve_local_file(Path::new("/tmp/图.png"), Some(&directory_2)),
        PathBuf::from("/tmp/图.png")
    );

    assert_eq!(
        resolve_local_file(Path::new("图.png"), Some(&directory_2)),
        PathBuf::from("/home/u/文档/图.png")
    );
    assert_eq!(
        resolve_local_file(Path::new("img/图.png"), Some(&directory_2)),
        PathBuf::from("/home/u/文档/img/图.png")
    );

    assert_eq!(
        resolve_local_file(Path::new("图.png"), None),
        PathBuf::from("图.png")
    );
}

#[test]
fn prefix_relative_path_adds_dot_slash() {
    assert_eq!(prefix_relative_path("assets/a.png"), "./assets/a.png");
    assert_eq!(prefix_relative_path("a.png"), "./a.png");

    assert_eq!(prefix_relative_path("./a.png"), "./a.png");
    assert_eq!(prefix_relative_path("../a.png"), "../a.png");
}

#[test]
fn maps_image_actions_to_target_directories() {
    let directory_2 = Some(document_directory());
    let d = directory_2.as_deref();
    assert_eq!(
        target_directory(A::None, d, Some("笔记"), "").unwrap(),
        None
    );
    assert_eq!(
        target_directory(A::CopyToCurrentDir, d, Some("笔记"), "").unwrap(),
        Some(PathBuf::from("/home/u/文档"))
    );
    assert_eq!(
        target_directory(A::CopyToAssets, d, Some("笔记"), "").unwrap(),
        Some(PathBuf::from("/home/u/文档/assets"))
    );

    assert_eq!(
        target_directory(A::CopyToDocAssets, d, Some("笔记"), "").unwrap(),
        Some(PathBuf::from("/home/u/文档/笔记.assets"))
    );
}

#[test]
fn actions_requiring_a_document_directory_reject_unsaved_documents() {
    for a in [A::CopyToCurrentDir, A::CopyToAssets, A::CopyToDocAssets] {
        let e = target_directory(a, None, None, "").unwrap_err();
        assert!(
            e.to_string().contains("save the document"),
            "expected an unsaved-document error: {e}"
        );
    }

    assert_eq!(
        target_directory(A::CopyToCustom, None, None, "/tmp/图").unwrap(),
        Some(PathBuf::from("/tmp/图"))
    );
    let e = target_directory(A::CopyToCustom, None, None, "../图").unwrap_err();
    assert!(
        e.to_string().contains("needs the document directory"),
        "unexpected error: {e}"
    );
}

#[test]
fn custom_image_path_requires_a_nonempty_value() {
    let e = target_directory(
        A::CopyToCustom,
        Some(&document_directory()),
        Some("笔记"),
        "",
    )
    .unwrap_err();
    assert!(
        e.to_string().contains("No custom image path"),
        "unexpected error: {e}"
    );
}

#[test]
fn resolves_custom_image_paths_against_the_document_directory() {
    assert_eq!(
        target_directory(
            A::CopyToCustom,
            Some(&document_directory()),
            Some("笔记"),
            "../图"
        )
        .unwrap(),
        Some(PathBuf::from("/home/u/文档/../图"))
    );
    assert_eq!(
        target_directory(
            A::CopyToCustom,
            Some(&document_directory()),
            Some("笔记"),
            "/data/图"
        )
        .unwrap(),
        Some(PathBuf::from("/data/图"))
    );
}

#[test]
fn reuses_existing_file_for_same_content() {
    let directory_2 = std::env::temp_dir().join("nota-image-定名");
    let _ = std::fs::remove_dir_all(&directory_2);
    std::fs::create_dir_all(&directory_2).unwrap();

    let (base_one, need_write) = define_name(&directory_2, "a.png", Some("内容".as_bytes()));
    assert!(need_write);
    std::fs::write(&base_one, "内容".as_bytes()).unwrap();

    let (base_two, need_write) = define_name(&directory_2, "a.png", Some("内容".as_bytes()));
    assert_eq!(base_two, base_one);
    assert!(!need_write, "同内容不该再写一遍");

    let (base_three, need_write) = define_name(&directory_2, "a.png", Some("别的".as_bytes()));
    assert_eq!(filename_2(&base_three), "a-1.png");
    assert!(need_write);

    let _ = std::fs::remove_dir_all(&directory_2);
}

#[test]
fn sanitizes_untrusted_image_names() {
    let directory_2 = std::env::temp_dir().join("nota-image-名字");

    let (p, _) = define_name(&directory_2, "../../etc/passwd", None);
    assert_eq!(filename_2(&p), "passwd");
    let (p, _) = define_name(&directory_2, "a<b>c:d.png", None);
    assert_eq!(filename_2(&p), "abc d.png".replace(' ', ""));

    let (p, _) = define_name(&directory_2, "/...", None);
    assert_eq!(filename_2(&p), "image.png");
}

#[test]
fn extracts_filename_from_url() {
    assert_eq!(
        extract_name_from_address("https://a/b/c.png"),
        "c.png",
        "正常地址取末段"
    );

    assert_eq!(extract_name_from_address("https://a/c.png?x=1"), "c.png");

    let name = extract_name_from_address("https://a/img/12345");
    assert!(
        name.starts_with("image-") && name.ends_with(".png"),
        "实际是：{name}"
    );
}

#[test]
fn default_rule_keeps_local_images_in_place() {
    let r = default_rule();
    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("/home/u/图片/截屏.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::KeepInPlace {
            source_address: "/home/u/图片/截屏.png".to_string()
        }
    );

    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("./img/a.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::KeepInPlace {
            source_address: "./img/a.png".to_string()
        }
    );
}

#[test]
fn prefer_relative_emits_relative_paths() {
    let mut r = default_rule();
    r.prefer_relative = true;

    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("/home/u/文档/图/a.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::KeepInPlace {
            source_address: "图/a.png".to_string()
        }
    );

    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("../图/a.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::KeepInPlace {
            source_address: "../图/a.png".to_string()
        }
    );

    r.add_dot_slash = true;
    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("/home/u/文档/图/a.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::KeepInPlace {
            source_address: "./图/a.png".to_string()
        }
    );
}

#[test]
fn copy_to_assets_places_image_in_assets_directory() {
    let mut r = default_rule();
    r.action = A::CopyToAssets;
    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("/home/u/图片/截屏.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::Copy {
            from: PathBuf::from("/home/u/图片/截屏.png"),
            to: PathBuf::from("/home/u/文档/assets"),
        }
    );
}

#[test]
fn source_rules_control_local_and_remote_placement() {
    let mut r = default_rule();
    r.action = A::CopyToAssets;

    r.apply_to_local = false;
    let p = resolve_placement_path(
        &ImageSource::LocalFile(PathBuf::from("/home/u/图片/截屏.png")),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert!(matches!(p, PlacementPlan::KeepInPlace { .. }));

    r.apply_to_local = true;
    let p = resolve_placement_path(
        &ImageSource::NetworkAddress("https://a/b.png".to_string()),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::KeepInPlace {
            source_address: "https://a/b.png".to_string()
        }
    );

    r.apply_to_remote = true;
    let p = resolve_placement_path(
        &ImageSource::NetworkAddress("https://a/b.png".to_string()),
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(
        p,
        PlacementPlan::Download {
            source_address: "https://a/b.png".to_string(),
            to: PathBuf::from("/home/u/文档/assets"),
        }
    );
}

#[test]
fn clipboard_image_is_written_to_disk() {
    let r = default_rule();
    let p = resolve_placement_path(
        &ImageSource::Clipboard {
            bytes: b"PNG".to_vec(),
            extension_2: "png".to_string(),
        },
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();

    match p {
        PlacementPlan::WriteToDisk {
            to,
            destination_name,
            ..
        } => {
            assert_eq!(to, PathBuf::from("/home/u/文档/assets"));
            assert!(
                destination_name.starts_with("image-") && destination_name.ends_with(".png"),
                "{destination_name}"
            );
            assert_eq!(destination_name.len(), "image-".len() + 8 + ".png".len());
        }
        other => panic!("应该是写盘：{other:?}"),
    }
}

#[test]
fn unknown_clipboard_extension_defaults_to_png() {
    let r = default_rule();
    let p = resolve_placement_path(
        &ImageSource::Clipboard {
            bytes: b"X".to_vec(),
            extension_2: "exe".to_string(),
        },
        &r,
        Some(&document_directory()),
        Some("笔记"),
    )
    .unwrap();
    match p {
        PlacementPlan::WriteToDisk {
            destination_name, ..
        } => assert!(destination_name.ends_with(".png"), "{destination_name}"),
        other => panic!("应该是写盘：{other:?}"),
    }
}

fn create_document(name: &str) -> (PathBuf, PathBuf) {
    let root_2 = std::env::temp_dir().join(format!("nota-image-落地-{name}"));
    let _ = std::fs::remove_dir_all(&root_2);
    std::fs::create_dir_all(&root_2).unwrap();
    let document_2 = root_2.join("笔记.md");
    std::fs::write(&document_2, "# 笔记\n").unwrap();
    (document_2, root_2)
}

#[test]
fn copy_to_assets_reports_the_copied_file() {
    let (_, root_2) = create_document("复制");
    let source_image = root_2.join("截屏.png");
    std::fs::write(&source_image, b"PNG-1").unwrap();

    let mut r = default_rule();
    r.action = A::CopyToAssets;
    let result_3 = place(
        &ImageSource::LocalFile(source_image.clone()),
        &r,
        Some(&root_2),
        Some("笔记"),
    )
    .unwrap();

    assert_eq!(result_3.src, "assets/截屏.png");
    assert_eq!(result_3.operation, PlacementOperation::Copy);
    assert_eq!(
        filename_2(Path::new(result_3.saved_to.as_deref().unwrap())),
        "截屏.png"
    );
    assert_eq!(
        std::fs::read(root_2.join("assets/截屏.png")).unwrap(),
        b"PNG-1"
    );

    assert!(source_image.exists());

    let at_word = place(
        &ImageSource::LocalFile(source_image),
        &r,
        Some(&root_2),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(at_word.operation, PlacementOperation::AlreadyExists);
    assert_eq!(at_word.src, "assets/截屏.png");

    let _ = std::fs::remove_dir_all(&root_2);
}

#[test]
fn copy_to_assets_can_add_dot_slash_and_escape_url() {
    let (_, root_2) = create_document("斜杠");

    let source_image = root_2.join("我的 图.png");
    std::fs::write(&source_image, b"PNG").unwrap();

    let mut r = default_rule();
    r.action = A::CopyToAssets;
    r.add_dot_slash = true;
    r.escape_url = true;
    let result_3 = place(
        &ImageSource::LocalFile(source_image),
        &r,
        Some(&root_2),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(result_3.src, "./assets/我的%20图.png");

    let _ = std::fs::remove_dir_all(&root_2);
}

#[test]
fn downloads_remote_image_into_assets() {
    let (_, root_2) = create_document("下载");
    let mut r = default_rule();
    r.action = A::CopyToAssets;
    r.apply_to_remote = true;

    let image = ImageSource::NetworkAddress("https://cdn.example.com/img/a.png?x=1".to_string());
    let record_render = resolve_placement_path(&image, &r, Some(&root_2), Some("笔记")).unwrap();
    let ok = |url: &str| -> Result<Vec<u8>> {
        assert_eq!(url, "https://cdn.example.com/img/a.png?x=1");
        Ok(b"PNG-DOWNLOADED".to_vec())
    };
    let result_3 = land_base(&record_render, Some(&root_2), &r, &ok).unwrap();

    assert_eq!(result_3.operation, PlacementOperation::Download);
    assert_eq!(result_3.src, "assets/a.png");
    assert_eq!(
        std::fs::read(root_2.join("assets/a.png")).unwrap(),
        b"PNG-DOWNLOADED"
    );

    let broken = |_: &str| -> Result<Vec<u8>> { Err(NotaError::other("服务器回了 404")) };
    let error = land_base(&record_render, Some(&root_2), &r, &broken).unwrap_err();
    assert!(error.to_string().contains("404"), "实际是：{error}");

    let _ = std::fs::remove_dir_all(&root_2);
}

#[test]
fn repeated_clipboard_image_reuses_existing_file() {
    let (_, root_2) = create_document("剪贴板");
    let r = default_rule();
    let image = ImageSource::Clipboard {
        bytes: b"PNG-CLIP".to_vec(),
        extension_2: "png".to_string(),
    };
    let record_render = resolve_placement_path(&image, &r, Some(&root_2), Some("笔记")).unwrap();
    let no_network = |_: &str| -> Result<Vec<u8>> { unreachable!("剪贴板不该联网") };
    let one = land_base(&record_render, Some(&root_2), &r, &no_network).unwrap();
    let two = land_base(&record_render, Some(&root_2), &r, &no_network).unwrap();
    assert_eq!(one.operation, PlacementOperation::WriteToDisk);
    assert_eq!(
        two.operation,
        PlacementOperation::AlreadyExists,
        "同一张图连粘两次不该堆出两份文件"
    );
    assert_eq!(one.src, two.src);
    assert!(one.src.starts_with("assets/image-"));

    assert!(root_2.join("assets").is_dir());

    let _ = std::fs::remove_dir_all(&root_2);
}

#[test]
fn missing_local_file_keeps_original_source() {
    let (_, root_2) = create_document("不动");
    let r = default_rule();
    let before: Vec<_> = std::fs::read_dir(&root_2).unwrap().collect();
    let result_3 = place(
        &ImageSource::LocalFile(root_2.join("不存在的图.png")),
        &r,
        Some(&root_2),
        Some("笔记"),
    )
    .unwrap();
    assert_eq!(result_3.operation, PlacementOperation::KeepInPlace);
    let after: Vec<_> = std::fs::read_dir(&root_2).unwrap().collect();
    assert_eq!(before.len(), after.len(), "「无特殊操作」不该动磁盘");

    assert!(result_3.saved_to.is_none());

    let _ = std::fs::remove_dir_all(&root_2);
}
