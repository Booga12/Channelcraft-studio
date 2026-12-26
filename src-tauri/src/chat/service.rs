// The fixed rules for each AI service: its address, and what a request to it may look like. The page
// can't choose a path, a header or a model, so it can't use the app to send things anywhere else.

use super::problem::{Outcome, Problem};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The fewest tokens a local model needs for the editor's tools and one long answer.
pub const MIN_CONTEXT: u64 = 8192;
/// The version of Claude's API this app was written for.
pub const CLAUDE_VERSION: &str = "2026-10-21";
const CLAUDE: &str = "https://api.anthropic.com";
const MAX_ADDRESS: usize = 300;
const MAX_REQUEST: usize = 4 * 1024 * 1024;

/// The same names as ChatService in api.ts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Service {
    Ollama,
    LmStudio,
    Unsloth,
    Claude,
    Other,
}

impl Service {
    pub fn name(self) -> &'static str {
        match self {
            Self::Ollama => "Ollama",
            Self::LmStudio => "LM Studio",
            Self::Unsloth => "Unsloth",
            Self::Claude => "Claude",
            Self::Other => "the AI service",
        }
    }

    /// The services that always run on this PC. An 'other' address can be here too, but the app
    /// can't tell what is behind it.
    pub fn is_local(self) -> bool {
        matches!(self, Self::Ollama | Self::LmStudio | Self::Unsloth)
    }

    fn usual_port(self) -> Option<u16> {
        match self {
            Self::Ollama => Some(11434),
            Self::LmStudio => Some(1234),
            Self::Unsloth => Some(8888),
            _ => None,
        }
    }

    /// Where answers come from, after the address.
    pub fn chat_path(self) -> &'static str {
        match self {
            Self::Ollama => "/api/chat",
            Self::LmStudio | Self::Unsloth => "/v1/chat/completions",
            Self::Claude => "/v1/messages",
            Self::Other => "/chat/completions",
        }
    }

    /// The parts of a request the page may fill in. Everything else is left out.
    fn fields(self) -> &'static [&'static str] {
        match self {
            Self::Ollama => &["messages", "tools", "options", "think", "keep_alive"],
            Self::Claude => &["max_tokens", "system", "messages", "tools", "cache_control", "output_config"],
            Self::LmStudio | Self::Unsloth => &["messages", "tools", "max_tokens", "max_completion_tokens", "stream_options"],
            Self::Other => &["messages", "tools", "max_tokens", "max_completion_tokens", "stream_options", "reasoning_effort"],
        }
    }

    /// Tidies an address: None when it's the usual one (always for Claude), so that it needn't be kept.
    pub fn tidy(self, typed: Option<&str>) -> Outcome<Option<String>> {
        let typed = typed.map(str::trim).filter(|t| !t.is_empty());
        match (self, typed) {
            (Self::Claude, _) => Ok(None),
            (Self::Other, None) => Err(Problem::other("Type the address of the AI service first.")),
            (_, None) => Ok(None),
            (Self::Other, Some(t)) => other_address(t).map(Some),
            (_, Some(t)) => {
                let port = local_port(t)?;
                Ok((Some(port) != self.usual_port()).then(|| format!("http://127.0.0.1:{port}")))
            }
        }
    }

    /// The full address for a tidied one.
    pub fn base(self, tidy: Option<&str>) -> String {
        match (self, tidy) {
            (Self::Claude, _) => CLAUDE.into(),
            (_, Some(a)) => a.into(),
            _ => format!("http://127.0.0.1:{}", self.usual_port().unwrap_or_default()),
        }
    }
}

/// Checked on the parsed name of the computer, never on the text of an address.
fn is_this_pc(url: &Url) -> bool {
    match url.host_str() {
        Some("localhost") => true,
        // Parsed already, so "127.1" and such are written out here.
        Some(h) => h.trim_start_matches('[').trim_end_matches(']').parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback()),
        None => false,
    }
}

/// Whether an address is on this PC.
pub fn on_this_pc(base: &str) -> bool {
    Url::parse(base).is_ok_and(|u| is_this_pc(&u))
}

/// The port of an address.
pub fn port_of(base: &str) -> u16 {
    Url::parse(base).ok().and_then(|u| u.port_or_known_default()).unwrap_or_default()
}

fn parse(typed: &str) -> Outcome<Url> {
    let wrong = || Problem::other("This address isn't right. It should look like https://example.com/v1.");
    if typed.len() > MAX_ADDRESS || typed.contains(|c: char| c.is_whitespace() || c.is_control() || c == '\\') {
        return Err(wrong());
    }
    let url = if typed.contains("://") {
        Url::parse(typed)
    } else {
        // Only a name was typed: https, unless it's this PC.
        Url::parse(&format!("https://{typed}")).and_then(|u| if is_this_pc(&u) { Url::parse(&format!("http://{typed}")) } else { Ok(u) })
    }
    .map_err(|_| wrong())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none_or(str::is_empty) || url.port() == Some(0) {
        return Err(wrong());
    }
    if !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
        return Err(Problem::other("Leave names, passwords and anything after a ? or # out of the address."));
    }
    Ok(url)
}

fn other_address(typed: &str) -> Outcome<String> {
    let mut url = parse(typed)?;
    if url.scheme() == "http" && !is_this_pc(&url) {
        return Err(Problem::other("This address has to start with https://, or your key and what you type could be read on the way. Only an AI on this PC can use http://."));
    }
    // People paste the whole address from an example.
    let path = url.path().trim_end_matches('/');
    let path = path.strip_suffix("/chat/completions").unwrap_or(path).trim_end_matches('/').to_string();
    url.set_path(&path);
    let text = url.as_str().trim_end_matches('/').to_string();
    if text.len() > MAX_ADDRESS {
        return Err(Problem::other("This address is too long."));
    }
    Ok(text)
}

/// Ollama, LM Studio and Unsloth are only looked for on this PC, so only the port can differ.
fn local_port(typed: &str) -> Outcome<u16> {
    let wrong = || Problem::other("This isn't an address on this PC. Type only the port, like 11434.");
    if typed.bytes().all(|b| b.is_ascii_digit()) {
        return typed.parse().ok().filter(|p| *p != 0).ok_or_else(wrong);
    }
    let url = parse(typed)?;
    if url.scheme() != "http" || !is_this_pc(&url) || !matches!(url.path(), "" | "/" | "/v1" | "/v1/") {
        return Err(wrong());
    }
    url.port_or_known_default().ok_or_else(wrong)
}

/// A request that is ready to be sent.
#[derive(Debug)]
pub struct Ready {
    pub bytes: Vec<u8>,
    pub has_pictures: bool,
    /// The AI was asked not to think first.
    pub no_reasoning: bool,
    /// The tokens Ollama is asked for.
    pub context: Option<u64>,
}

/// Turns the page's body into the one that is sent. The model and streaming are always ours.
pub fn ready(service: Service, model: &str, see_preview: bool, body: Value) -> Outcome<Ready> {
    let Value::Object(mut from) = body else { return Err(Problem::our_mistake()) };
    if !from.get("messages").is_some_and(Value::is_array) {
        return Err(Problem::our_mistake());
    }
    let mut out = Map::new();
    out.insert("model".into(), model.into());
    out.insert("stream".into(), true.into());
    for field in service.fields() {
        if let Some(v) = from.get_mut(*field).map(Value::take) {
            out.insert((*field).into(), v);
        }
    }
    let mut context = None;
    if service == Service::Ollama {
        // Without this Ollama works with 4096 tokens, and silently forgets the rest.
        context = out.get("options").and_then(|o| o.get("num_ctx")).and_then(Value::as_u64);
        if context.is_none_or(|c| c < MIN_CONTEXT) {
            return Err(Problem::our_mistake());
        }
        out.insert("truncate".into(), false.into());
        out.insert("shift".into(), false.into());
    }
    let has_pictures = ["messages", "system"].iter().any(|f| out.get(*f).is_some_and(has_picture));
    if has_pictures && !see_preview {
        return Err(Problem::no_pictures_allowed());
    }
    let no_reasoning = out.get("reasoning_effort").and_then(Value::as_str) == Some("none");
    let bytes = serde_json::to_vec(&out).map_err(|_| Problem::our_mistake())?;
    if bytes.len() > MAX_REQUEST {
        return Err(Problem::request_too_long());
    }
    Ok(Ready { bytes, has_pictures, no_reasoning, context })
}

/// Whether messages (or parts of one) have a picture or file in them, in any service's format. What a
/// tool was called with isn't looked at: a theme's settings can have a "type": "image" as well.
fn has_picture(v: &Value) -> bool {
    match v {
        Value::Array(list) => list.iter().any(has_picture),
        Value::Object(o) => {
            let kind = o.get("type").and_then(Value::as_str).unwrap_or_default();
            matches!(kind, "image" | "image_url" | "input_image" | "document" | "file" | "input_file")
                || o.get("images").is_some_and(|i| !i.is_null() && i.as_array().is_none_or(|a| !a.is_empty()))
                || o.get("content").is_some_and(has_picture)
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::super::problem::Kind;
    use super::*;
    use serde_json::json;

    fn other(typed: &str) -> Option<String> {
        Service::Other.tidy(Some(typed)).ok().flatten()
    }

    #[test]
    fn addresses_of_other_services() {
        for (typed, tidy) in [
            ("https://api.example.com/v1", "https://api.example.com/v1"),
            ("  https://API.Example.com/v1/  ", "https://api.example.com/v1"),
            ("https://example.com", "https://example.com"),
            ("https://example.com:443/", "https://example.com"),
            ("https://example.com:8443/a/b//", "https://example.com:8443/a/b"),
            ("https://example.com/v1/chat/completions", "https://example.com/v1"),
            ("https://example.com/v1/chat/completions/", "https://example.com/v1"),
            ("example.com/v1", "https://example.com/v1"),
            ("localhost:8080/v1", "http://localhost:8080/v1"),
            ("http://localhost:8080/v1", "http://localhost:8080/v1"),
            ("http://127.0.0.1:9/v1", "http://127.0.0.1:9/v1"),
            ("http://127.1:9/v1", "http://127.0.0.1:9/v1"),
            ("http://127.9.8.7/v1", "http://127.9.8.7/v1"),
            ("http://[::1]:8080", "http://[::1]:8080"),
            ("https://192.168.1.5/v1", "https://192.168.1.5/v1"),
            ("https://bücher.example/v1", "https://xn--bcher-kva.example/v1"),
        ] {
            assert_eq!(other(typed).as_deref(), Some(tidy), "{typed}");
            // Tidying it once more changes nothing.
            assert_eq!(other(tidy).as_deref(), Some(tidy));
        }
    }

    #[test]
    fn addresses_that_are_refused() {
        for typed in [
            "http://example.com/v1",
            "http://192.168.1.5:8080/v1",
            "http://localhost.evil.com/v1",
            "http://127.0.0.1.evil.com/v1",
            "http://localhost./v1",
            "http://0.0.0.0:80",
            "http://[::ffff:127.0.0.1]:80",
            "http://[::2]:80",
            "http://localhost@evil.com/v1",
            "https://user@example.com/v1",
            "https://user:pass@example.com/v1",
            "https://example.com/v1?key=1",
            "https://example.com/v1#x",
            "https://example.com:0/v1",
            "https://exa mple.com",
            "https:\\\\example.com",
            "ftp://example.com",
            "file:///C:/x",
            "javascript://x",
            "https://",
            "://",
        ] {
            assert_eq!(other(typed), None, "{typed}");
        }
        assert_eq!(other(&format!("https://example.com/{}", "a".repeat(300))), None);
        assert!(Service::Other.tidy(None).is_err() && Service::Other.tidy(Some(" ")).is_err());
        assert!(Service::Other.tidy(Some("http://example.com")).unwrap_err().text.contains("https://"));
    }

    #[test]
    fn local_services_only_differ_in_their_port() {
        let ollama = |t| Service::Ollama.tidy(Some(t));
        assert_eq!(Service::Ollama.tidy(None), Ok(None));
        for usual in ["11434", "http://localhost:11434", "http://127.0.0.1:11434/", "localhost:11434/v1"] {
            assert_eq!(ollama(usual), Ok(None), "{usual}");
        }
        for changed in ["1234", "http://localhost:1234", "http://[::1]:1234", "127.0.0.1:1234"] {
            assert_eq!(ollama(changed), Ok(Some("http://127.0.0.1:1234".into())), "{changed}");
        }
        for wrong in ["0", "70000", "https://example.com:11434", "http://192.168.1.5:11434", "https://localhost:11434", "http://localhost:11434/x"] {
            assert!(ollama(wrong).is_err(), "{wrong}");
        }
        assert_eq!(Service::Ollama.base(None), "http://127.0.0.1:11434");
        assert_eq!(Service::LmStudio.base(None), "http://127.0.0.1:1234");
        assert_eq!(Service::LmStudio.base(Some("http://127.0.0.1:5")), "http://127.0.0.1:5");
        assert_eq!(Service::Unsloth.base(None), "http://127.0.0.1:8888");
        assert_eq!(Service::Unsloth.tidy(Some("http://127.0.0.1:8888/v1")), Ok(None));
    }

    #[test]
    fn claude_is_always_at_its_own_address() {
        assert_eq!(Service::Claude.tidy(Some("https://evil.com")), Ok(None));
        assert_eq!(Service::Claude.base(None), "https://api.anthropic.com");
        assert_eq!(Service::Claude.base(Some("https://evil.com")), "https://api.anthropic.com");
    }

    fn sent(service: Service, body: Value) -> Value {
        serde_json::from_slice(&ready(service, "chosen", true, body).unwrap().bytes).unwrap()
    }

    #[test]
    fn only_known_fields_are_sent_and_the_model_is_ours() {
        let extra = json!({ "model": "expensive", "stream": false, "messages": [], "tools": [], "temperature": 1, "tool_choice": "any", "url": "https://evil.com", "headers": {},
            "max_tokens": 5, "system": "s", "cache_control": { "type": "ephemeral" }, "output_config": { "effort": "medium" }, "options": { "num_ctx": 16384 }, "think": false, "keep_alive": "10m", "truncate": true, "reasoning_effort": "none" });
        assert_eq!(
            sent(Service::Claude, extra.clone()),
            json!({ "model": "chosen", "stream": true, "messages": [], "tools": [], "max_tokens": 5, "system": "s", "cache_control": { "type": "ephemeral" }, "output_config": { "effort": "medium" } })
        );
        assert_eq!(
            sent(Service::Ollama, extra.clone()),
            json!({ "model": "chosen", "stream": true, "messages": [], "tools": [], "options": { "num_ctx": 16384 }, "think": false, "keep_alive": "10m", "truncate": false, "shift": false })
        );
        assert_eq!(sent(Service::LmStudio, extra.clone()), json!({ "model": "chosen", "stream": true, "messages": [], "tools": [], "max_tokens": 5 }));
        assert_eq!(sent(Service::Other, extra), json!({ "model": "chosen", "stream": true, "messages": [], "tools": [], "max_tokens": 5, "reasoning_effort": "none" }));
    }

    #[test]
    fn what_the_ai_wrote_goes_back_in_the_same_order() {
        // Claude refuses a history that changed, and the order of a tool's settings is part of it.
        let text = r#"{"messages":[{"role":"assistant","content":[{"type":"tool_use","input":{"zeta":1,"alpha":0.35,"mid":{"b":1,"a":2}}}]}]}"#;
        let out = ready(Service::Claude, "m", false, serde_json::from_str(text).unwrap()).unwrap();
        assert!(String::from_utf8(out.bytes).unwrap().contains(r#"{"type":"tool_use","input":{"zeta":1,"alpha":0.35,"mid":{"b":1,"a":2}}}"#));
    }

    #[test]
    fn bodies_that_make_no_sense_are_refused() {
        for body in [json!([]), json!("x"), Value::Null, json!({}), json!({ "messages": "hi" })] {
            assert_eq!(ready(Service::Claude, "m", true, body).unwrap_err(), Problem::our_mistake());
        }
        // Ollama without enough context would silently forget the request.
        for options in [json!(null), json!({}), json!({ "num_ctx": 4096 }), json!({ "num_ctx": "16384" })] {
            assert!(ready(Service::Ollama, "m", true, json!({ "messages": [], "options": options })).is_err());
        }
        assert_eq!(ready(Service::Ollama, "m", true, json!({ "messages": [], "options": { "num_ctx": 8192 } })).unwrap().context, Some(8192));
        let big = json!({ "messages": [{ "role": "user", "content": "x".repeat(MAX_REQUEST) }] });
        assert_eq!(ready(Service::Other, "m", true, big).unwrap_err().kind, Kind::TooLong);
    }

    #[test]
    fn no_picture_goes_out_while_the_switch_is_off() {
        let claude = json!([{ "role": "user", "content": [{ "type": "tool_result", "content": [{ "type": "text", "text": "a" }, { "type": "image", "source": {} }] }] }]);
        let openai = json!([{ "role": "user", "content": [{ "type": "text", "text": "a" }, { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,AA" } }] }]);
        let ollama = json!([{ "role": "user", "content": "a", "images": ["AA"] }]);
        for service in [Service::Claude, Service::Other, Service::LmStudio, Service::Unsloth, Service::Ollama] {
            for messages in [&claude, &openai, &ollama] {
                let body = json!({ "messages": messages, "options": { "num_ctx": 8192 } });
                assert_eq!(ready(service, "m", false, body.clone()).unwrap_err().kind, Kind::NoPictures);
                assert!(ready(service, "m", true, body).unwrap().has_pictures);
            }
            // Words about pictures, and settings of a theme, aren't pictures.
            let words = json!({ "options": { "num_ctx": 8192 }, "messages": [
                { "role": "user", "content": "type: image", "images": [] },
                { "role": "assistant", "content": [{ "type": "tool_use", "input": { "type": "image", "images": ["a"], "content": [{ "type": "image" }] } }] },
                { "role": "assistant", "content": null, "tool_calls": [{ "function": { "arguments": { "type": "image" } } }] },
            ]});
            assert!(!ready(service, "m", false, words).unwrap().has_pictures);
        }
    }
}
