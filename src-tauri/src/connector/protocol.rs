// The MCP side: one line of JSON in, at most one line out. Knows both kinds of clients: the ones
// that start with "initialize" (revisions up to 2025-11-25) and the ones that say their revision in
// every request (2026-07-28). Everything but a tool call is answered here, so an AI app can list
// the tools while the app is closed.

use super::{MAX_REQUEST, SERVER_NAME};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::sync::LazyLock;
use std::time::Duration;

const MODERN: &str = "2026-07-28";
/// The older revisions, newest first (the newest is offered to clients that ask for another).
const LEGACY: [&str; 2] = ["2025-11-25", "2025-06-18"];

const META_VERSION: &str = "io.modelcontextprotocol/protocolVersion";
const META_CAPABILITIES: &str = "io.modelcontextprotocol/clientCapabilities";
const META_CLIENT: &str = "io.modelcontextprotocol/clientInfo";
const META_SERVER: &str = "io.modelcontextprotocol/serverInfo";

const PARSE_ERROR: i32 = -32700;
const INVALID_REQUEST: i32 = -32600;
const UNKNOWN_METHOD: i32 = -32601;
const INVALID_PARAMS: i32 = -32602;
const UNSUPPORTED_VERSION: i32 = -32022;

/// The one list of tools, shared with the page: { instructions, tools }.
static TOOLS: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../../../src/lib/ai/tools.json")).unwrap_or_default());

fn find_tool(name: &str) -> Option<&'static Value> {
    TOOLS["tools"].as_array()?.iter().find(|t| t["name"] == name)
}

pub fn is_tool(name: &str) -> bool {
    find_tool(name).is_some()
}

/// Whether a tool only looks, so asking twice does no harm.
pub fn only_looks(name: &str) -> bool {
    find_tool(name).is_some_and(|t| t["annotations"]["readOnlyHint"] == true)
}

/// How long the page gets for a tool.
pub fn time_limit(name: &str) -> Duration {
    Duration::from_secs(match name {
        "apply_design" | "set_moving_background" | "fix_problems" => 60,
        "see_screen" => 20,
        _ if only_looks(name) => 10,
        _ => 20,
    })
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Picture {
    /// Base64.
    pub data: String,
    pub mime: String,
}

/// What a tool answered. `ok` false: it couldn't, and the text says why.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ToolReply {
    pub ok: bool,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<Picture>,
}

impl ToolReply {
    pub fn problem(text: impl Into<String>) -> Self {
        Self { ok: false, text: text.into(), image: None }
    }
}

/// A tool call as it goes through the pipe, and its answer.
#[derive(Serialize, Deserialize)]
pub struct WireRequest {
    pub id: u64,
    pub tool: String,
    pub args: Value,
}

#[derive(Serialize, Deserialize)]
pub struct WireReply {
    pub id: u64,
    #[serde(flatten)]
    pub reply: ToolReply,
}

pub struct ToolCall {
    pub tool: String,
    pub args: Value,
    /// The AI app that asks.
    pub client: String,
}

/// What is remembered between messages: the name the AI app gave when it started.
#[derive(Default)]
pub struct Session {
    client: Option<String>,
}

/// A name to show for an AI app, from its clientInfo.
fn client_name(info: &Value) -> Option<String> {
    let text = |key: &str| info[key].as_str().map(clean_name).filter(|s| !s.is_empty());
    if let Some(title) = text("title") {
        return Some(title);
    }
    let name = text("name")?;
    let low = name.to_lowercase().replace([' ', '_', '-'], "");
    Some(match low.as_str() {
        "claudeai" | "claudedesktop" => "Claude Desktop".into(),
        "claudecode" => "Claude Code".into(),
        _ if low.starts_with("lmstudio") => "LM Studio".into(),
        _ => name,
    })
}

/// A name from outside, made safe to show: one line and not too long.
pub fn clean_name(name: &str) -> String {
    let plain: String = name.chars().filter(|c| !c.is_control() && !matches!(*c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')).take(40).collect();
    plain.trim().to_string()
}

struct Failure {
    code: i32,
    message: String,
    data: Option<Value>,
}

fn failure(code: i32, message: impl Into<String>) -> Failure {
    Failure { code, message: message.into(), data: None }
}

fn error_line(id: Value, f: Failure) -> String {
    let mut error = json!({ "code": f.code, "message": f.message });
    if let Some(data) = f.data {
        error["data"] = data;
    }
    json!({ "jsonrpc": "2.0", "id": id, "error": error }).to_string()
}

/// The answer to a line that was too long to read.
pub fn too_long() -> String {
    error_line(Value::Null, failure(INVALID_REQUEST, format!("The message is longer than {} KB", MAX_REQUEST / 1024)))
}

/// What a waiting message means for the ones around it.
pub enum Kind {
    /// A tool call, with its id.
    Call(Value),
    /// The AI app no longer wants the request with this id.
    Cancel(Value),
    Other,
}

pub fn kind(line: &[u8]) -> Kind {
    let Ok(mut message) = serde_json::from_slice::<Value>(line) else { return Kind::Other };
    let Some(message) = message.as_object_mut() else { return Kind::Other };
    match (message.get("method").and_then(Value::as_str), message.contains_key("id")) {
        (Some("tools/call"), true) => message.remove("id").map_or(Kind::Other, Kind::Call),
        (Some("notifications/cancelled"), false) => message.get("params").and_then(|p| p.get("requestId")).cloned().map_or(Kind::Other, Kind::Cancel),
        _ => Kind::Other,
    }
}

/// Answers one message. None when it needs no answer (a notification). `call` runs a tool.
pub fn handle(line: &[u8], session: &mut Session, call: &mut dyn FnMut(ToolCall) -> ToolReply) -> Option<String> {
    let Ok(message) = serde_json::from_slice::<Value>(line) else {
        return Some(error_line(Value::Null, failure(PARSE_ERROR, "The message is not valid JSON")));
    };
    let Some(message) = message.as_object() else {
        return Some(error_line(Value::Null, failure(INVALID_REQUEST, "Send one JSON-RPC message per line")));
    };
    let id = match message.get("id") {
        Some(id) if id.is_string() || id.is_number() => Some(id.clone()),
        Some(_) => return Some(error_line(Value::Null, failure(INVALID_REQUEST, "The id must be text or a number"))),
        None => None,
    };
    let Some(method) = message.get("method").and_then(Value::as_str) else {
        // An answer to something: this side never asks, so there's nothing to do with it.
        if message.contains_key("result") || message.contains_key("error") {
            return None;
        }
        return Some(error_line(id.unwrap_or(Value::Null), failure(INVALID_REQUEST, "The message has no method")));
    };
    // Notifications never get an answer, and never run anything. The bridge has already dealt with
    // the ones that cancel a call.
    let id = id?;
    if message.get("jsonrpc").and_then(Value::as_str) != Some("2.0") {
        return Some(error_line(id, failure(INVALID_REQUEST, "Only JSON-RPC 2.0 is supported")));
    }
    let empty = Map::new();
    let result = match message.get("params") {
        None | Some(Value::Null) => answer(method, &empty, session, call),
        Some(Value::Object(params)) => answer(method, params, session, call),
        Some(_) => Err(failure(INVALID_PARAMS, "params must be an object")),
    };
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string(),
        Err(f) => error_line(id, f),
    })
}

fn server_info() -> Value {
    json!({ "name": SERVER_NAME, "title": "ChannelCraft Studio", "version": env!("CARGO_PKG_VERSION") })
}

fn answer(method: &str, params: &Map<String, Value>, session: &mut Session, call: &mut dyn FnMut(ToolCall) -> ToolReply) -> Result<Value, Failure> {
    let meta = params.get("_meta").and_then(Value::as_object);
    let has = |key: &str| meta.is_some_and(|m| m.contains_key(key));
    if method != "initialize" && (method == "server/discover" || has(META_VERSION) || has(META_CAPABILITIES)) {
        return modern(method, params, meta, session, call);
    }
    match method {
        "initialize" => {
            session.client = params.get("clientInfo").and_then(client_name);
            let asked = params.get("protocolVersion").and_then(Value::as_str);
            let version = LEGACY.into_iter().find(|v| Some(*v) == asked).unwrap_or(LEGACY[0]);
            Ok(json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": server_info(),
                "instructions": TOOLS["instructions"],
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": TOOLS["tools"] })),
        "tools/call" => call_tool(params, session.client.clone(), call),
        _ => Err(failure(UNKNOWN_METHOD, format!("Unknown method: {}", short(method)))),
    }
}

fn modern(
    method: &str,
    params: &Map<String, Value>,
    meta: Option<&Map<String, Value>>,
    session: &Session,
    call: &mut dyn FnMut(ToolCall) -> ToolReply,
) -> Result<Value, Failure> {
    let get = |key: &str| meta.and_then(|m| m.get(key));
    let Some(version) = get(META_VERSION).and_then(Value::as_str) else {
        return Err(failure(INVALID_PARAMS, format!("_meta needs {META_VERSION}")));
    };
    if version != MODERN {
        let data = json!({ "supported": [MODERN], "requested": short(version) });
        return Err(Failure { code: UNSUPPORTED_VERSION, message: "Unsupported protocol version".into(), data: Some(data) });
    }
    if !get(META_CAPABILITIES).is_some_and(Value::is_object) {
        return Err(failure(INVALID_PARAMS, format!("_meta needs {META_CAPABILITIES}")));
    }
    let mut result = match method {
        "server/discover" => json!({
            "supportedVersions": [MODERN],
            "capabilities": { "tools": {} },
            "instructions": TOOLS["instructions"],
            "ttlMs": 0,
            "cacheScope": "private",
            "_meta": { META_SERVER: server_info() },
        }),
        "tools/list" => json!({ "tools": TOOLS["tools"], "ttlMs": 0, "cacheScope": "private" }),
        "tools/call" => {
            let client = get(META_CLIENT).and_then(client_name).or_else(|| session.client.clone());
            call_tool(params, client, call)?
        }
        _ => return Err(failure(UNKNOWN_METHOD, format!("Unknown method: {}", short(method)))),
    };
    result["resultType"] = "complete".into();
    Ok(result)
}

fn call_tool(params: &Map<String, Value>, client: Option<String>, call: &mut dyn FnMut(ToolCall) -> ToolReply) -> Result<Value, Failure> {
    let Some(tool) = params.get("name").and_then(Value::as_str) else {
        return Err(failure(INVALID_PARAMS, "The tool call has no name"));
    };
    if !is_tool(tool) {
        return Err(failure(INVALID_PARAMS, format!("Unknown tool: {}", short(tool))));
    }
    let args = match params.get("arguments") {
        None | Some(Value::Null) => json!({}),
        Some(args @ Value::Object(_)) => args.clone(),
        Some(_) => return Err(failure(INVALID_PARAMS, "arguments must be an object")),
    };
    let reply = call(ToolCall { tool: tool.to_string(), args, client: client.unwrap_or_else(|| "AI app".into()) });
    let mut content = vec![json!({ "type": "text", "text": reply.text })];
    if let Some(p) = reply.image {
        content.push(json!({ "type": "image", "data": p.data, "mimeType": p.mime }));
    }
    Ok(json!({ "content": content, "isError": !reply.ok }))
}

/// The start of a text from outside, to repeat in an error.
fn short(s: &str) -> String {
    s.chars().take(80).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sends one message and gives the answer; a tool call answers with its own name and arguments.
    fn ask_in(session: &mut Session, message: Value) -> Option<Value> {
        let out = handle(message.to_string().as_bytes(), session, &mut |c| ToolReply {
            ok: c.tool != "undo_change",
            text: format!("{}\n{}\n{}", c.client, c.tool, c.args),
            image: (c.tool == "see_screen").then(|| Picture { data: "QUJD".into(), mime: "image/jpeg".into() }),
        })?;
        assert!(!out.contains('\n'), "an answer is one line");
        Some(serde_json::from_str(&out).unwrap())
    }

    fn ask(message: Value) -> Option<Value> {
        ask_in(&mut Session::default(), message)
    }

    fn request(method: &str, params: Value) -> Value {
        json!({ "jsonrpc": "2.0", "id": 7, "method": method, "params": params })
    }

    fn with_meta(mut params: Value) -> Value {
        params["_meta"] = json!({ META_VERSION: MODERN, META_CAPABILITIES: {}, META_CLIENT: { "name": "claude-code", "version": "1" } });
        params
    }

    #[test]
    fn the_tool_list_is_complete() {
        assert!(TOOLS["instructions"].as_str().is_some_and(|s| !s.is_empty()));
        let tools = TOOLS["tools"].as_array().unwrap();
        assert!(!tools.is_empty());
        for t in tools {
            let name = t["name"].as_str().unwrap();
            assert!(t["description"].is_string() && t["inputSchema"]["type"] == "object", "{name}");
            assert!(t["annotations"]["readOnlyHint"].is_boolean(), "{name}");
        }
        // The tools with a time limit of their own exist under that name.
        for name in ["apply_design", "set_moving_background", "fix_problems", "see_screen"] {
            assert!(is_tool(name), "{name}");
        }
        let secs = |n: &str| time_limit(n).as_secs();
        assert_eq!([secs("get_theme"), secs("see_screen"), secs("set_colors"), secs("apply_design")], [10, 20, 20, 60]);
    }

    #[test]
    fn initialize_repeats_a_known_version_or_offers_the_newest() {
        for (asked, given) in [("2025-11-25", "2025-11-25"), ("2025-06-18", "2025-06-18"), ("2024-11-05", "2025-11-25"), (MODERN, "2025-11-25")] {
            let r = ask(request("initialize", json!({ "protocolVersion": asked, "capabilities": {} }))).unwrap();
            assert_eq!(r["id"], 7);
            assert_eq!(r["result"]["protocolVersion"], given);
            assert_eq!(r["result"]["serverInfo"]["name"], "channelcraft");
            assert_eq!(r["result"]["serverInfo"]["version"], env!("CARGO_PKG_VERSION"));
            assert_eq!(r["result"]["capabilities"], json!({ "tools": {} }));
            assert!(r["result"]["instructions"].is_string() && r["result"].get("resultType").is_none());
        }
        assert_eq!(ask(json!({ "jsonrpc": "2.0", "id": "a", "method": "ping" })).unwrap(), json!({ "jsonrpc": "2.0", "id": "a", "result": {} }));
    }

    #[test]
    fn discover_and_list_for_the_new_revision() {
        let r = ask(request("server/discover", with_meta(json!({})))).unwrap()["result"].take();
        assert_eq!(r["resultType"], "complete");
        assert_eq!(r["supportedVersions"], json!([MODERN]));
        assert_eq!(r["_meta"][META_SERVER]["name"], "channelcraft");
        assert_eq!((&r["ttlMs"], &r["cacheScope"]), (&json!(0), &json!("private")));
        let r = ask(request("tools/list", with_meta(json!({})))).unwrap()["result"].take();
        assert_eq!((&r["resultType"], &r["ttlMs"], &r["cacheScope"]), (&json!("complete"), &json!(0), &json!("private")));
        assert_eq!(r["tools"], TOOLS["tools"]);
        // The older clients get the same tools without the new fields.
        assert_eq!(ask(request("tools/list", json!({}))).unwrap()["result"], json!({ "tools": TOOLS["tools"] }));
        // The new revision has no ping.
        assert_eq!(ask(request("ping", with_meta(json!({})))).unwrap()["error"]["code"], UNKNOWN_METHOD);
    }

    #[test]
    fn the_new_revision_needs_its_fields() {
        let code = |params: Value| ask(request("server/discover", params)).unwrap()["error"]["code"].clone();
        assert_eq!(code(json!({})), INVALID_PARAMS);
        assert_eq!(code(json!({ "_meta": { META_VERSION: MODERN } })), INVALID_PARAMS);
        assert_eq!(code(json!({ "_meta": { META_CAPABILITIES: {} } })), INVALID_PARAMS);
        let r = ask(request("tools/list", json!({ "_meta": { META_VERSION: "2099-01-01", META_CAPABILITIES: {} } }))).unwrap();
        assert_eq!(r["error"]["code"], UNSUPPORTED_VERSION);
        assert_eq!(r["error"]["data"], json!({ "supported": [MODERN], "requested": "2099-01-01" }));
    }

    #[test]
    fn calls_tools_for_both_kinds_of_clients() {
        let mut s = Session::default();
        ask_in(&mut s, request("initialize", json!({ "protocolVersion": "2025-11-25", "clientInfo": { "name": "claude-ai", "version": "1" } })));
        let r = ask_in(&mut s, request("tools/call", json!({ "name": "get_theme" }))).unwrap()["result"].take();
        assert_eq!(r, json!({ "content": [{ "type": "text", "text": "Claude Desktop\nget_theme\n{}" }], "isError": false }));
        // A progress token alone doesn't make a request a new one.
        let r = ask_in(&mut s, request("tools/call", json!({ "name": "undo_change", "arguments": {}, "_meta": { "progressToken": 1 } }))).unwrap();
        assert_eq!(r["result"]["isError"], true);
        assert!(r["result"].get("resultType").is_none());
        let r = ask(request("tools/call", with_meta(json!({ "name": "see_screen", "arguments": { "screen": "system" } })))).unwrap()["result"].take();
        assert_eq!(r["resultType"], "complete");
        assert_eq!(r["content"][0]["text"], "Claude Code\nsee_screen\n{\"screen\":\"system\"}");
        assert_eq!(r["content"][1], json!({ "type": "image", "data": "QUJD", "mimeType": "image/jpeg" }));
    }

    #[test]
    fn notifications_get_no_answer_and_do_nothing() {
        for method in ["notifications/initialized", "notifications/cancelled", "tools/call", "unknown"] {
            let line = json!({ "jsonrpc": "2.0", "method": method, "params": { "name": "undo_change" } }).to_string();
            assert!(handle(line.as_bytes(), &mut Session::default(), &mut |_| unreachable!()).is_none(), "{method}");
        }
        assert!(ask(json!({ "jsonrpc": "2.0", "id": 1, "result": {} })).is_none());
    }

    #[test]
    fn bad_messages_get_the_right_error() {
        let raw = |line: &[u8]| -> Value { serde_json::from_str(&handle(line, &mut Session::default(), &mut |_| unreachable!()).unwrap()).unwrap() };
        assert_eq!(raw(b"{oops")["error"]["code"], PARSE_ERROR);
        assert_eq!(raw(b"\xff\xff")["error"]["code"], PARSE_ERROR);
        assert_eq!(raw("[".repeat(100_000).as_bytes())["error"]["code"], PARSE_ERROR);
        assert_eq!(raw(b"[]")["error"]["code"], INVALID_REQUEST);
        assert_eq!(raw(b"{}")["error"]["code"], INVALID_REQUEST);
        assert_eq!(raw(br#"{"jsonrpc":"2.0","id":null,"method":"ping"}"#)["error"]["code"], INVALID_REQUEST);
        assert_eq!(raw(br#"{"id":1,"method":"ping"}"#)["error"]["code"], INVALID_REQUEST);
        assert_eq!(raw(br#"{"jsonrpc":"2.0","id":1,"method":"ping","params":[]}"#)["error"]["code"], INVALID_PARAMS);
        let code = |m: Value| ask(m).unwrap()["error"]["code"].clone();
        assert_eq!(code(request("resources/list", json!({}))), UNKNOWN_METHOD);
        assert_eq!(code(request("tools/call", json!({ "name": "save_theme" }))), INVALID_PARAMS);
        assert_eq!(code(request("tools/call", json!({}))), INVALID_PARAMS);
        assert_eq!(code(request("tools/call", json!({ "name": "get_theme", "arguments": "x" }))), INVALID_PARAMS);
        assert_eq!(code(request("tools/call", with_meta(json!({ "name": "save_theme" })))), INVALID_PARAMS);
    }

    #[test]
    fn names_are_made_safe_to_show() {
        let name = |v: Value| client_name(&v);
        assert_eq!(name(json!({ "name": "lmstudio-mcp-bridge" })).as_deref(), Some("LM Studio"));
        assert_eq!(name(json!({ "name": "x", "title": " My\nApp " })).as_deref(), Some("MyApp"));
        assert_eq!(name(json!({ "name": "a".repeat(500) })).unwrap().len(), 40);
        assert_eq!(name(json!({ "name": "\u{202e}\n" })), None);
        assert_eq!(name(json!("text")), None);
    }
}
