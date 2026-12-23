use super::*;

pub(crate) fn write_manifest(dir: &Path, body: &str) {
    std::fs::create_dir_all(dir).unwrap();
    std::fs::write(dir.join("plugin.toml"), body).unwrap();
}

#[test]
fn loads_valid_manifest() {
    let dir = std::env::temp_dir().join("nota-manifest-good");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        r#"
[plugin]
id = "nota.git"
name = "Git"
    api = "v2.4"
capabilities = ["document.read", "process.git"]
"#,
    );

    let m = Manifest::load(&dir.join("plugin.toml")).unwrap();
    assert_eq!(m.meta.id, "nota.git");
    assert_eq!(m.meta.entry, "main.lua", "entry 该有默认值");
    assert!(m.has(Capability::ProcessGit));
    assert!(!m.has(Capability::NetworkHttp));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn normalizes_channel_ids() {
    assert_eq!(channel_id("nota.git"), "nota-git");
    assert_eq!(channel_id("nota.ai"), "nota-ai");

    assert_eq!(channel_id("a_b-c"), "a_b-c");

    for id in ["nota.git", "a.b.c", "x/y", "带中文的"] {
        let c = channel_id(id);
        assert!(
            c.chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_'),
            "`{id}` 归一后仍有不合法字符：{c}"
        );
    }
}

#[test]
fn rejects_unsupported_api_minor() {
    let dir = std::env::temp_dir().join("nota-manifest-apimismatch");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = \"v3.0\"\n",
    );

    let err = Manifest::load(&dir.join("plugin.toml")).unwrap_err();
    match err {
        NotaError::PluginApiMismatch { wanted, have, .. } => {
            assert_eq!(wanted, "v3.0");
            assert_eq!(have, NOTA_PLUGIN_API_VERSION.to_string());
        }
        other => panic!("actual: {other}"),
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn api_minor_compatibility_is_one_way() {
    let dir = std::env::temp_dir().join("nota-manifest-api-minor");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = \"v2.2\"\n",
    );
    assert!(Manifest::load(&dir.join("plugin.toml")).is_ok());

    write_manifest(
        &dir,
        "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = \"v2.9\"\n",
    );
    assert!(Manifest::load(&dir.join("plugin.toml")).is_err());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn incompatible_directory_manifest_can_be_identified_without_being_accepted() {
    let dir = std::env::temp_dir().join("nota-manifest-api-identified");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = \"v3.0\"\n",
    );
    let path = dir.join("plugin.toml");
    assert!(Manifest::load(&path).is_err());
    let manifest = Manifest::load_unchecked(&path).unwrap();
    assert_eq!(manifest.meta.id, "x.y");
    assert_eq!(manifest.meta.api.to_string(), "v3.0");
    assert!(!NOTA_PLUGIN_API_VERSION.supports(manifest.meta.api));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn legacy_numeric_api_is_read_as_minor_zero() {
    let dir = std::env::temp_dir().join("nota-manifest-api-legacy");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(&dir, "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = 2\n");
    let manifest = Manifest::load(&dir.join("plugin.toml")).unwrap();
    assert_eq!(manifest.meta.api, PluginApiVersion::new(2, 0));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn rejects_entry_escaping_plugin_directory() {
    let dir = std::env::temp_dir().join("nota-manifest-escape");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = \"v2.3\"\nentry = \"../../evil.lua\"\n",
    );

    assert!(Manifest::load(&dir.join("plugin.toml")).is_err());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn rejects_unknown_capabilities() {
    let dir = std::env::temp_dir().join("nota-manifest-unknowncap");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        "[plugin]\nid = \"x.y\"\nname = \"X\"\napi = \"v2.3\"\ncapabilities = [\"fs.everything\"]\n",
    );

    let err = Manifest::load(&dir.join("plugin.toml")).unwrap_err();
    assert!(err.to_string().contains("fs.everything"), "实际：{err}");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn parses_v28_capabilities_and_insecure_http_separately() {
    let dir = std::env::temp_dir().join("nota-manifest-v28");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        r#"
[plugin]
id = "x.y"
name = "X"
api = "v2.8"
allowInsecureHttp = true
capabilities = ["network.http", "system.exec", "state", "mcp.client"]
"#,
    );
    let manifest = Manifest::load(&dir.join("plugin.toml")).unwrap();
    assert!(manifest.allow_insecure_http);
    assert!(manifest.has(Capability::NetworkHttp));
    assert!(manifest.has(Capability::SystemExec));
    assert!(manifest.has(Capability::State));
    assert!(manifest.has(Capability::McpClient));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn rejects_invalid_manifest_header() {
    let dir = std::env::temp_dir().join("nota-manifest-dotdir");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir.join("a.b"),
        "[plugin]\nid = \"a.b\"\nname = \"A\"\napi = \"v2.3\"\n",
    );
    write_manifest(
        &dir.join(".装到一半-1"),
        "[plugin]\nid = \"a.b\"\nname = \"A\"\napi = \"v2.3\"\n",
    );

    let find_to = find_manifests(&dir);
    assert_eq!(find_to.len(), 1, "实际找到：{find_to:?}");
    assert!(
        find_to[0].ends_with("a.b/plugin.toml"),
        "实际：{:?}",
        find_to[0]
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn update_manifest_requires_https() {
    let dir = std::env::temp_dir().join("nota-manifest-update-url");
    let _ = std::fs::remove_dir_all(&dir);
    write_manifest(
        &dir,
        r#"
[plugin]
id = "x.y"
name = "X"
api = "v2.3"

[update]
manifest = "http://example.com/latest.json"
"#,
    );
    assert!(Manifest::load(&dir.join("plugin.toml")).is_err());

    write_manifest(
        &dir,
        r#"
[plugin]
id = "x.y"
name = "X"
api = "v2.3"

[update]
manifest = "https://example.com/latest.json"
"#,
    );
    let manifest = Manifest::load(&dir.join("plugin.toml")).unwrap();
    assert!(manifest.update.is_some());
    let _ = std::fs::remove_dir_all(&dir);
}
