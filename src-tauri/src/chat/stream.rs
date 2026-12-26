// Cuts an answer that is still coming in into whole JSON items, and knows when it is complete. The
// page reads what the items say; here only errors and the end matter.

use super::keys::Secret;
use super::service::Service;
use serde_json::Value;

pub const MAX_ITEM: usize = 1024 * 1024;
pub const MAX_ANSWER: usize = 8 * 1024 * 1024;
/// Shorter keys (a made-up token for a local program) could be in an answer by chance.
const KEY_TO_LOOK_FOR: usize = 16;

/// How an answer is written.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    /// "data: {...}" lines with an empty line after each event.
    Events,
    /// One item per line.
    Lines,
    /// Everything at once, from a service that doesn't stream.
    Whole,
}

impl Shape {
    pub fn of(service: Service, content_type: &str) -> Self {
        let json = content_type.trim_start().to_ascii_lowercase().starts_with("application/json");
        match service {
            Service::Ollama => Self::Lines,
            _ if json => Self::Whole,
            _ => Self::Events,
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Item {
    Json(String, Value),
    /// The "[DONE]" some services end with.
    Done,
}

/// The answer can't be used: not JSON, or far too big.
#[derive(Debug, PartialEq)]
pub struct Bad;

pub struct Framer {
    shape: Shape,
    /// What came in after the last whole line.
    rest: Vec<u8>,
    /// How far `rest` was searched for a line end already.
    searched: usize,
    /// The data lines of the event that isn't finished yet.
    event: Vec<u8>,
    total: usize,
}

impl Framer {
    pub fn new(shape: Shape) -> Self {
        Self { shape, rest: Vec::new(), searched: 0, event: Vec::new(), total: 0 }
    }

    /// Takes the next bytes, wherever they were cut. Items that were whole before something bad are
    /// in `out` even then.
    pub fn push(&mut self, bytes: &[u8], out: &mut Vec<Item>) -> Result<(), Bad> {
        self.total += bytes.len();
        if self.total > MAX_ANSWER {
            return Err(Bad);
        }
        self.rest.extend_from_slice(bytes);
        if self.shape != Shape::Whole {
            let mut from = 0;
            while let Some(i) = self.rest[self.searched..].iter().position(|b| *b == b'\n') {
                let end = self.searched + i;
                let line = self.rest[from..end].to_vec();
                (from, self.searched) = (end + 1, end + 1);
                self.line(&line, out)?;
            }
            self.rest.drain(..from);
            self.searched = self.rest.len();
        }
        if self.shape != Shape::Whole && self.rest.len() + self.event.len() > MAX_ITEM { Err(Bad) } else { Ok(()) }
    }

    /// The end of the answer: a last line or event may have no line end.
    pub fn finish(&mut self, out: &mut Vec<Item>) -> Result<(), Bad> {
        let last = std::mem::take(&mut self.rest);
        self.searched = 0;
        if self.shape == Shape::Whole {
            return item(&last, out);
        }
        // Cut off in the middle of an item: what is there can't be read, and the answer isn't
        // complete either, which is noticed elsewhere.
        let _ = self.line(&last, out);
        let event = std::mem::take(&mut self.event);
        let _ = item(&event, out);
        Ok(())
    }

    fn line(&mut self, line: &[u8], out: &mut Vec<Item>) -> Result<(), Bad> {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if self.shape == Shape::Lines {
            return item(line, out);
        }
        if line.is_empty() {
            let event = std::mem::take(&mut self.event);
            return item(&event, out);
        }
        // Comments (": still here"), "event:" and "id:" lines have nothing the items don't say.
        let line = line.strip_prefix("\u{feff}".as_bytes()).unwrap_or(line);
        if let Some(data) = line.strip_prefix(b"data:") {
            if !self.event.is_empty() {
                self.event.push(b'\n');
            }
            self.event.extend_from_slice(data.strip_prefix(b" ").unwrap_or(data));
            if self.event.len() > MAX_ITEM {
                return Err(Bad);
            }
        }
        Ok(())
    }
}

fn item(bytes: &[u8], out: &mut Vec<Item>) -> Result<(), Bad> {
    let bytes = bytes.trim_ascii();
    if bytes.is_empty() {
        return Ok(());
    }
    if bytes == b"[DONE]" {
        out.push(Item::Done);
        return Ok(());
    }
    if bytes.len() > MAX_ITEM {
        return Err(Bad);
    }
    let text = std::str::from_utf8(bytes).map_err(|_| Bad)?;
    let value = serde_json::from_str(text).map_err(|_| Bad)?;
    out.push(Item::Json(text.into(), value));
    Ok(())
}

/// Whether an item says that something went wrong at the service.
pub fn is_error(v: &Value) -> bool {
    let v = v.get(0).unwrap_or(v);
    v.get("error").is_some_and(|e| !e.is_null()) || v.get("type").and_then(Value::as_str) == Some("error")
}

/// What an item says about the end of the answer.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum End {
    No,
    /// The AI is done, but a last item (tokens used, "[DONE]") may follow.
    Nearly,
    Yes,
}

pub fn end(service: Service, v: &Value) -> End {
    let yes = match service {
        Service::Ollama => v.get("done").and_then(Value::as_bool) == Some(true),
        Service::Claude => v.get("type").and_then(Value::as_str) == Some("message_stop"),
        Service::LmStudio | Service::Unsloth | Service::Other => {
            // Some services write "" instead of null until they're done.
            let done = v.get("choices").and_then(Value::as_array).is_some_and(|c| c.iter().any(|c| c.get("finish_reason").and_then(Value::as_str).is_some_and(|f| !f.is_empty())));
            return if done { End::Nearly } else { End::No };
        }
    };
    if yes { End::Yes } else { End::No }
}

/// Whether the key is anywhere in an item, however it was written.
pub fn has_key(v: &Value, key: Option<&Secret>) -> bool {
    fn search(v: &Value, key: &str) -> bool {
        match v {
            Value::String(s) => s.contains(key),
            Value::Array(a) => a.iter().any(|v| search(v, key)),
            Value::Object(o) => o.iter().any(|(k, v)| k.contains(key) || search(v, key)),
            _ => false,
        }
    }
    key.map(Secret::reveal).filter(|k| k.len() >= KEY_TO_LOOK_FOR).is_some_and(|k| search(v, k))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn all(shape: Shape, parts: &[&[u8]]) -> (Vec<Item>, Result<(), Bad>) {
        let (mut f, mut out) = (Framer::new(shape), Vec::new());
        for p in parts {
            if f.push(p, &mut out).is_err() {
                return (out, Err(Bad));
            }
        }
        let r = f.finish(&mut out);
        (out, r)
    }

    fn json_item(v: Value) -> Item {
        Item::Json(v.to_string(), v)
    }

    const EVENTS: &str = "\u{feff}: hello\r\nevent: ping\r\ndata: {\"type\":\"ping\"}\r\n\r\n\n:x\nid: 4\ndata:{\"text\":\"grün 🎮\"}\n\ndata: {\"two\":\ndata: 2}\n\ndata: [DONE]\n\n";
    const LINES: &str = "{\"text\":\"grün 🎮\"}\r\n\n{\"done\":true}";

    #[test]
    fn an_answer_can_be_cut_anywhere() {
        let events = vec![json_item(json!({ "type": "ping" })), json_item(json!({ "text": "grün 🎮" })), Item::Json("{\"two\":\n2}".into(), json!({ "two": 2 })), Item::Done];
        let lines = vec![json_item(json!({ "text": "grün 🎮" })), json_item(json!({ "done": true }))];
        for (shape, text, want) in [(Shape::Events, EVENTS, events), (Shape::Lines, LINES, lines)] {
            let b = text.as_bytes();
            for cut in 0..=b.len() {
                assert_eq!(all(shape, &[&b[..cut], &b[cut..]]), (want_copy(&want), Ok(())), "{shape:?} cut at {cut}");
            }
            let single: Vec<&[u8]> = b.chunks(1).collect();
            assert_eq!(all(shape, &single).0, want);
        }
    }

    fn want_copy(items: &[Item]) -> Vec<Item> {
        items
            .iter()
            .map(|i| match i {
                Item::Json(t, v) => Item::Json(t.clone(), v.clone()),
                Item::Done => Item::Done,
            })
            .collect()
    }

    #[test]
    fn an_answer_that_stops_halfway_gives_only_whole_items() {
        let (items, r) = all(Shape::Events, &[b"data: {\"a\":1}\n\ndata: {\"b\":"]);
        assert_eq!((items, r), (vec![json_item(json!({ "a": 1 }))], Ok(())));
        // The empty line after the last event is sometimes left out.
        assert_eq!(all(Shape::Events, &[b"data: [DONE]"]).0, vec![Item::Done]);
        assert_eq!(all(Shape::Lines, &[b"{\"a\":1}\n{\"b\":"]).0, vec![json_item(json!({ "a": 1 }))]);
    }

    #[test]
    fn things_that_are_not_json_are_bad() {
        assert_eq!(all(Shape::Events, &[b"data: {\"a\":1}\n\ndata: hello\n\n"]), (vec![json_item(json!({ "a": 1 }))], Err(Bad)));
        assert_eq!(all(Shape::Lines, &[b"<html>\n"]).1, Err(Bad));
        assert_eq!(all(Shape::Lines, &[b"\"\xff\"\n"]).1, Err(Bad));
        assert_eq!(all(Shape::Whole, &[b"{\"a\":", b"1}"]).0, vec![json_item(json!({ "a": 1 }))]);
        assert_eq!(all(Shape::Whole, &[b"{\"a\":"]).1, Err(Bad));
    }

    #[test]
    fn endless_answers_are_stopped() {
        let part = vec![b'x'; 64 * 1024];
        for (shape, start) in [(Shape::Lines, &b"\""[..]), (Shape::Events, &b"data: \""[..])] {
            let (mut f, mut out) = (Framer::new(shape), Vec::new());
            f.push(start, &mut out).unwrap();
            let taken = (0..1000).take_while(|_| f.push(&part, &mut out).is_ok()).count();
            assert!(taken <= MAX_ITEM / part.len(), "{shape:?} {taken}");
        }
        // Many data lines in one event, and many small items.
        for (line, most) in [(format!("data: {}\n", "1".repeat(1000)), MAX_ITEM), (format!("data: \"{}\"\n\n", "1".repeat(1000)), MAX_ANSWER)] {
            let (mut f, mut out) = (Framer::new(Shape::Events), Vec::new());
            let taken = (0..20_000).take_while(|_| f.push(line.as_bytes(), &mut out).is_ok()).count();
            assert!(taken * 1000 <= most && taken * 1000 > most / 2, "{taken}");
        }
    }

    #[test]
    fn knows_the_shape_the_end_and_errors() {
        assert_eq!(Shape::of(Service::Ollama, "application/json"), Shape::Lines);
        assert_eq!(Shape::of(Service::Other, "application/json; charset=utf-8"), Shape::Whole);
        assert_eq!(Shape::of(Service::Other, "text/event-stream"), Shape::Events);
        assert_eq!(end(Service::Ollama, &json!({ "done": false })), End::No);
        assert_eq!(end(Service::Ollama, &json!({ "done": true })), End::Yes);
        assert_eq!(end(Service::Claude, &json!({ "type": "message_delta", "delta": { "stop_reason": "end_turn" } })), End::No);
        assert_eq!(end(Service::Claude, &json!({ "type": "message_stop" })), End::Yes);
        assert_eq!(end(Service::Other, &json!({ "choices": [{ "delta": {}, "finish_reason": null }] })), End::No);
        assert_eq!(end(Service::Other, &json!({ "choices": [{ "delta": {}, "finish_reason": "" }] })), End::No);
        assert_eq!(end(Service::Other, &json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] })), End::Nearly);
        for e in [json!({ "error": "x" }), json!({ "error": {} }), json!([{ "error": { "code": 1 } }]), json!({ "type": "error" })] {
            assert!(is_error(&e), "{e}");
        }
        for ok in [json!({ "error": null }), json!({ "type": "message_start" }), json!([]), json!(1)] {
            assert!(!is_error(&ok), "{ok}");
        }
    }

    #[test]
    fn finds_the_key_however_it_is_written() {
        let key = Secret::typed("sk-0123456789abcdef").unwrap();
        for text in [r#"{"a":[{"b":"x sk-0123456789abcdef y"}]}"#, r#"{"a":"\u0073k-0123456789abcdef"}"#, r#"{"sk-0123456789abcdef":1}"#] {
            assert!(has_key(&serde_json::from_str(text).unwrap(), Some(&key)), "{text}");
        }
        assert!(!has_key(&json!({ "a": "sk-0123" }), Some(&key)));
        assert!(!has_key(&json!({ "a": "sk-0123456789abcdef" }), None));
        assert!(!has_key(&json!({ "model": "lm-studio" }), Some(&Secret::typed("lm-studio").unwrap())));
    }
}
