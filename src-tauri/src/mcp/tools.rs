use serde_json::{json, Value};

use super::host::Host;

pub struct ToolSpec {
    pub name: &'static str,
    pub description: &'static str,
    pub arguments_schema: fn() -> Value,
    pub run: fn(&dyn Host, &Value) -> Result<Value, String>,
}

pub const WORK_SENTENCE_TABLE: &[ToolSpec] = &[
    ToolSpec {
        name: "nota_info",
        description: "Show the connected Nota version, open document count, and active document without reading content or changing state.",
        arguments_schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
        run: run_info,
    },
    ToolSpec {
        name: "nota_documents",
        description: "List the documents currently open in Nota, including unsaved documents. This is not a filesystem listing.",
        arguments_schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
        run: run_documents,
    },
    ToolSpec {
        name: "nota_read",
        description: "Read the current Markdown source of a document, including unsaved edits visible in the window.",
        arguments_schema: || {
            json!({
                "type": "object",
                "properties": {
                    "id": { "type": "integer", "minimum": 1, "description": "Document ID from nota_documents. Omit it to use the active document." }
                },
                "additionalProperties": false
            })
        },
        run: run_read,
    },
    ToolSpec {
        name: "nota_write",
        description: "Replace the entire Markdown source of a document. The user can undo the change with Ctrl+Z. Read the current source before replacing it.",
        arguments_schema: || {
            json!({
                "type": "object",
                "properties": {
                    "text": { "type": "string", "description": "New complete Markdown source without a code fence" },
                    "id": { "type": "integer", "minimum": 1, "description": "Document ID. Omit it to use the active document." }
                },
                "required": ["text"],
                "additionalProperties": false
            })
        },
        run: run_write,
    },
    ToolSpec {
        name: "nota_open",
        description: "Ask Nota to open a file in a new tab. A `requested` result only means the request was sent; errors appear in Nota.",
        arguments_schema: || {
            json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "Absolute file path" }
                },
                "required": ["path"],
                "additionalProperties": false
            })
        },
        run: run_open,
    },
];

pub fn tool_manifest() -> Value {
    json!({
        "tools": WORK_SENTENCE_TABLE
            .iter()
            .map(|t| json!({
                "name": t.name,
                "description": t.description,
                "inputSchema": (t.arguments_schema)(),
            }))
            .collect::<Vec<_>>()
    })
}

#[cfg(test)]
pub fn run_one(
    name: &str,
    arguments_value: &Value,
    speed_main: &dyn Host,
) -> Result<Value, String> {
    let tool = find_tool(name)?;
    Ok(install_content((tool.run)(speed_main, arguments_value)))
}

pub fn run_tool_raw(
    name: &str,
    arguments_value: &Value,
    speed_main: &dyn Host,
) -> Result<Value, String> {
    (find_tool(name)?.run)(speed_main, arguments_value)
}

fn find_tool(name: &str) -> Result<&'static ToolSpec, String> {
    WORK_SENTENCE_TABLE
        .iter()
        .find(|tool| tool.name == name)
        .ok_or_else(|| format!("Unknown tool: {name}. Use tools/list to inspect available tools."))
}

#[cfg(test)]
fn install_content(result_3: Result<Value, String>) -> Value {
    match result_3 {
        Ok(value_2) => json!({
            "content": [{ "type": "text", "text": ok_see_one_point(&value_2) }],
            "isError": false,
        }),
        Err(position_deep) => json!({
            "content": [{ "type": "text", "text": position_deep }],
            "isError": true,
        }),
    }
}

#[cfg(test)]
fn ok_see_one_point(value_2: &Value) -> String {
    match value_2 {
        Value::String(s) => s.clone(),
        _ => value_2.to_string(),
    }
}

fn selected_document_id(arguments_value: &Value) -> Result<Option<u64>, String> {
    match arguments_value.get("id") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n
            .as_u64()
            .ok_or_else(|| format!("id must be a positive integer, received {n}"))
            .map(Some),
        Some(other) => Err(format!("id must be a positive integer, received {other}")),
    }
}

fn run_info(speed_main: &dyn Host, _can: &Value) -> Result<Value, String> {
    let overview_list = speed_main.overview_list();
    let active_dynamic = overview_list.iter().find(|g| g.active);
    Ok(json!({
        "app": "Nota",
        "version": speed_main.app_version(),
        "protocol_versions": super::MCP_PROTOCOL_VERSIONS,
        "open_documents": overview_list.len(),
        "active": active_dynamic,
    }))
}

fn run_documents(speed_main: &dyn Host, _can: &Value) -> Result<Value, String> {
    Ok(json!({ "documents": speed_main.overview_list() }))
}

fn run_read(speed_main: &dyn Host, arguments_value: &Value) -> Result<Value, String> {
    let id = selected_document_id(arguments_value)?;
    let full_document = speed_main.read_2(id)?;
    Ok(json!({
        "id": full_document.overview.id,
        "title": full_document.overview.title,
        "path": full_document.overview.path,
        "dirty": full_document.overview.dirty,
        "revision": full_document.overview.revision,



        "text": full_document.body_2,
    }))
}

fn run_write(speed_main: &dyn Host, arguments_value: &Value) -> Result<Value, String> {
    let body_2 = match arguments_value.get("text") {
        Some(Value::String(s)) => s.clone(),
        Some(other) => return Err(format!("text must be a string, received {other:?}")),
        None => return Err("Missing text: the complete new source is required".to_string()),
    };
    let id = selected_document_id(arguments_value)?;
    let (document_number, revision) = speed_main.write_2(id, &body_2)?;
    Ok(json!({
        "id": document_number,
        "revision": revision,
        "chars": body_2.chars().count(),
        "note": "Written to Nota. The user can undo the change with Ctrl+Z.",
    }))
}

fn run_open(speed_main: &dyn Host, arguments_value: &Value) -> Result<Value, String> {
    let path_3 = match arguments_value.get("path") {
        Some(Value::String(s)) if !s.trim().is_empty() => s.clone(),
        Some(Value::String(_)) => return Err("path is empty".to_string()),
        Some(other) => return Err(format!("path must be a string, received {other:?}")),
        None => return Err("Missing path".to_string()),
    };
    speed_main.request_open_document(&path_3)?;
    Ok(json!({
        "requested": path_3,
        "note": "The request was sent to Nota; open errors appear in the Nota interface",
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::host::{FullDocument, HostOverview};
    use std::sync::Mutex;

    #[derive(Default)]
    struct TestAppHost {
        document_2: Mutex<Vec<(u64, String, Option<String>, String)>>,
        active_dynamic: Mutex<Option<u64>>,
        revision: Mutex<u64>,
        open_passed: Mutex<Vec<String>>,
    }

    impl TestAppHost {
        fn check_two_part() -> Self {
            let zhe = Self::default();
            zhe.document_2.lock().unwrap().push((
                1,
                "甲".into(),
                Some("/tmp/甲.md".into()),
                "第一篇".into(),
            ));
            zhe.document_2
                .lock()
                .unwrap()
                .push((2, "乙".into(), None, "".into()));
            *zhe.active_dynamic.lock().unwrap() = Some(2);
            *zhe.revision.lock().unwrap() = 7;
            zhe
        }
    }

    impl Host for TestAppHost {
        fn app_version(&self) -> String {
            "0.0.0-假".into()
        }
        fn overview_list(&self) -> Vec<HostOverview> {
            let active_dynamic = *self.active_dynamic.lock().unwrap();
            self.document_2
                .lock()
                .unwrap()
                .iter()
                .map(|(id, table_question, path_3, _)| HostOverview {
                    id: *id,
                    title: table_question.clone(),
                    path: path_3.clone(),
                    dirty: *id == 2,
                    revision: *self.revision.lock().unwrap(),
                    active: active_dynamic == Some(*id),
                })
                .collect()
        }
        fn read_2(&self, id: Option<u64>) -> Result<FullDocument, String> {
            let need = id
                .or(*self.active_dynamic.lock().unwrap())
                .ok_or("没有活动文档")?;
            let overview = self
                .overview_list()
                .into_iter()
                .find(|g| g.id == need)
                .ok_or_else(|| format!("没有 id 为 {need} 的文档"))?;
            let body_2 = self
                .document_2
                .lock()
                .unwrap()
                .iter()
                .find(|(i, _, _, _)| *i == need)
                .map(|(_, _, _, t)| t.clone())
                .unwrap_or_default();
            Ok(FullDocument { overview, body_2 })
        }
        fn write_2(&self, id: Option<u64>, body_2: &str) -> Result<(u64, u64), String> {
            let need = id
                .or(*self.active_dynamic.lock().unwrap())
                .ok_or("没有活动文档")?;
            let mut document_2 = self.document_2.lock().unwrap();
            let one_part = document_2
                .iter_mut()
                .find(|(i, _, _, _)| *i == need)
                .ok_or_else(|| format!("没有 id 为 {need} 的文档"))?;
            one_part.3 = body_2.to_string();
            drop(document_2);
            let mut revision = self.revision.lock().unwrap();
            *revision += 1;
            Ok((need, *revision))
        }
        fn request_open_document(&self, path_3: &str) -> Result<(), String> {
            if path_3 == "/不存在" {
                return Err(format!("路径不存在：{path_3}"));
            }
            self.open_passed.lock().unwrap().push(path_3.to_string());
            Ok(())
        }
    }

    fn text_value(value_2: &Value) -> String {
        value_2["content"][0]["text"]
            .as_str()
            .unwrap_or_default()
            .to_string()
    }

    #[test]
    fn manifest_contains_required_tools() {
        let manifest = tool_manifest();
        let tools = manifest["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 5);
        let mut names: Vec<&str> = tools
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            vec![
                "nota_info",
                "nota_documents",
                "nota_read",
                "nota_write",
                "nota_open"
            ]
        );
        names.sort_unstable();
        let unique_names = {
            let mut deduplicated = names.clone();
            deduplicated.dedup();
            deduplicated
        };
        assert_eq!(names, unique_names, "tool names must be unique");
        for t in tools {
            assert!(
                !t["description"].as_str().unwrap().is_empty(),
                "{} has no description",
                t["name"],
            );
            let arguments_schema = &t["inputSchema"];
            assert_eq!(arguments_schema["type"], "object", "{}", t["name"]);
            assert!(
                arguments_schema["properties"].is_object(),
                "{}",
                t["name"],
            );

            assert_eq!(
                arguments_schema["additionalProperties"],
                false,
                "{}",
                t["name"],
            );
        }
    }

    #[test]
    fn unknown_tool_returns_error() {
        let zhe = TestAppHost::check_two_part();
        let error = run_one("nota_不存在的", &json!({}), &zhe).unwrap_err();
        assert!(error.contains("Unknown tool"), "{error}");
    }

    #[test]
    fn info_includes_version_and_open_document_count() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_info", &json!({}), &zhe).unwrap();
        let t: Value = text_value(&value_2).parse().unwrap();
        assert_eq!(t["app"], "Nota");
        assert_eq!(t["version"], "0.0.0-假");
        assert_eq!(t["open_documents"], 2);
        assert_eq!(t["active"]["id"], 2, "活动那份是乙");
        assert!(t["protocol_versions"].as_array().unwrap().len() >= 3);
        assert_eq!(value_2["isError"], false);
    }

    #[test]
    fn documents_lists_open_documents() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_documents", &json!({}), &zhe).unwrap();
        let t: Value = text_value(&value_2).parse().unwrap();
        let list = t["documents"].as_array().unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[1]["id"], 2);
        assert_eq!(list[1]["path"], Value::Null, "未存盘的那份 path 是 null");
        assert_eq!(list[1]["dirty"], true);
        assert_eq!(list[0]["path"], "/tmp/甲.md");
    }

    #[test]
    fn read_uses_active_document_by_default() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_read", &json!({}), &zhe).unwrap();
        let t: Value = text_value(&value_2).parse().unwrap();
        assert_eq!(t["id"], 2);
        assert_eq!(t["title"], "乙");
        assert_eq!(t["text"], "");
    }

    #[test]
    fn read_accepts_numeric_document_id() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_read", &json!({ "id": 1 }), &zhe).unwrap();
        let t: Value = text_value(&value_2).parse().unwrap();
        assert_eq!(t["id"], 1);
        assert_eq!(t["text"], "第一篇");
    }

    #[test]
    fn missing_document_returns_error() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_read", &json!({ "id": 99 }), &zhe).unwrap();
        assert_eq!(value_2["isError"], true);
        assert!(
            text_value(&value_2).contains("99"),
            "那句话里得有它要的那个 id"
        );
    }

    #[test]
    fn invalid_document_id_returns_error() {
        let zhe = TestAppHost::check_two_part();
        for broken in [
            json!({ "id": "1" }),
            json!({ "id": -1 }),
            json!({ "id": 1.5 }),
        ] {
            let value_2 = run_one("nota_read", &broken, &zhe).unwrap();
            assert_eq!(value_2["isError"], true, "{broken} 该被挡下");
            assert!(
                text_value(&value_2).contains("id"),
                "{}",
                text_value(&value_2)
            );
        }
    }

    #[test]
    fn raw_results_are_not_mcp_envelopes() {
        let host = TestAppHost::check_two_part();
        let value = run_tool_raw("nota_documents", &json!({}), &host).unwrap();
        assert!(value.get("documents").is_some());
        assert!(value.get("content").is_none());
    }

    #[test]
    fn write_replaces_document_body() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_write", &json!({ "text": "改过的乙" }), &zhe).unwrap();
        let t: Value = text_value(&value_2).parse().unwrap();
        assert_eq!(t["id"], 2);
        assert_eq!(t["revision"], 8);
        assert_eq!(t["chars"], 4);

        let read_return = run_one("nota_read", &json!({ "id": 2 }), &zhe).unwrap();
        let t2: Value = text_value(&read_return).parse().unwrap();
        assert_eq!(t2["text"], "改过的乙");
    }

    #[test]
    fn write_without_text_is_error() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_write", &json!({}), &zhe).unwrap();
        assert_eq!(value_2["isError"], true);
        assert!(text_value(&value_2).contains("text"));
        let value_2 = run_one("nota_write", &json!({ "text": 5 }), &zhe).unwrap();
        assert_eq!(value_2["isError"], true);
    }

    #[test]
    fn open_returns_invalid_path_error() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_open", &json!({ "path": "/tmp/新.md" }), &zhe).unwrap();
        assert_eq!(value_2["isError"], false);
        assert_eq!(zhe.open_passed.lock().unwrap().as_slice(), ["/tmp/新.md"]);
    }

    #[test]
    fn open_missing_path_returns_error() {
        let zhe = TestAppHost::check_two_part();
        let value_2 = run_one("nota_open", &json!({ "path": "/不存在" }), &zhe).unwrap();
        assert_eq!(value_2["isError"], true);
        assert!(
            text_value(&value_2).contains("/不存在"),
            "{}",
            text_value(&value_2)
        );
        assert!(
            zhe.open_passed.lock().unwrap().is_empty(),
            "错了就不该再往下发"
        );
    }

    #[test]
    fn open_rejects_invalid_paths() {
        let zhe = TestAppHost::check_two_part();
        for broken in [json!({ "path": "   " }), json!({}), json!({ "path": 7 })] {
            let value_2 = run_one("nota_open", &broken, &zhe).unwrap();
            assert_eq!(value_2["isError"], true, "{broken} 该被挡下");
        }
    }
}
