// The whole way of a request, against a stand-in service on this PC and with keys in memory.

use super::fake::{Do, Fake, Seen, answer, events, head, json as reply};
use super::keys::tests::MemoryKeys;
use super::problem::Kind;
use super::*;
use serde_json::json;
use tauri::ipc::InvokeResponseBody;

const KEY: &str = "sk-test-0123456789abcdef";

struct App {
    chat: Arc<Chat>,
    dir: PathBuf,
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn limits(ms: u64) -> Limits {
    let t = Duration::from_millis(ms);
    Limits { first_online: t, first_local: t, silence_online: t, silence_local: t, rest: Duration::from_millis(200), ask: Duration::from_secs(5), look: Duration::from_secs(5), last_load: Duration::from_millis(300) }
}

fn app_with(limits: Limits, claude: Option<String>) -> App {
    let mut r = [0u8; 8];
    getrandom::fill(&mut r).unwrap();
    let dir = std::env::temp_dir().join(format!("ccs-chat-{:x}", u64::from_le_bytes(r)));
    let chat = Chat { file: OnceLock::from(dir.join("chat.json")), keys: Box::new(MemoryKeys::default()), limits, claude, ..Chat::default() };
    App { chat: Arc::new(chat), dir }
}

/// Another window of the same app: another program with the same files.
fn second_window(a: &App) -> Arc<Chat> {
    Arc::new(Chat { file: OnceLock::from(a.dir.join("chat.json")), keys: Box::new(MemoryKeys::default()), limits: limits(10_000), ..Chat::default() })
}

fn app() -> App {
    app_with(limits(10_000), None)
}

impl App {
    /// Chooses an AI, and gives what a request to it has to expect.
    fn choose(&self, service: Service, address: Option<&str>, see_preview: bool) -> Expected {
        let c = Choice { service: Some(service), address: address.map(Into::into), model: "m1".into(), see_preview };
        let s = self.chat.choose(&c).unwrap();
        Expected { service, address: s.address, model: s.model }
    }

    fn off(&self) {
        self.chat.choose(&Choice { service: None, address: None, model: String::new(), see_preview: false }).unwrap();
    }

    fn save_key(&self, service: Service, address: Option<&str>) {
        keys::save(self.chat.keys.as_ref(), &self.chat.key_place(service, address).unwrap(), &Secret::typed(KEY).unwrap()).unwrap();
    }

    /// Starts a request, and gives what the page got when it's over.
    fn start(&self, id: u64, e: &Expected, body: Value) -> (tokio::task::JoinHandle<Vec<Value>>, Arc<Mutex<Vec<Value>>>) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        let page = Channel::new(move |b| {
            if let InvokeResponseBody::Json(s) = b {
                lock(&g).push(serde_json::from_str(&s).unwrap());
            }
            Ok(())
        });
        let (chat, e, g) = (self.chat.clone(), e.clone(), got.clone());
        let task = tokio::spawn(async move {
            chat.send(id, e, body, page).await;
            lock(&g).clone()
        });
        (task, got)
    }

    async fn send(&self, id: u64, e: &Expected, body: Value) -> Vec<Value> {
        let got = self.start(id, e, body).0.await.unwrap();
        // Whatever happens: exactly one last word, and it comes last.
        let last = got.iter().filter(|e| e["type"] != "data").count();
        assert!(last == 1 && got.last().unwrap()["type"] != "data", "{got:?}");
        got
    }

    /// What was sent, or why not.
    async fn kind(&self, id: u64, e: &Expected, body: Value) -> String {
        let got = self.send(id, e, body).await;
        let last = got.last().unwrap();
        last["kind"].as_str().unwrap_or(last["type"].as_str().unwrap()).to_string()
    }
}

fn body() -> Value {
    json!({ "messages": [{ "role": "user", "content": "hi" }], "options": { "num_ctx": 16384 } })
}

fn items(got: &[Value]) -> Vec<Value> {
    got.iter().filter(|e| e["type"] == "data").flat_map(|e| e["items"].as_array().unwrap().clone()).map(|i| serde_json::from_str(i.as_str().unwrap()).unwrap()).collect()
}

const OPENAI: &str = "data: {\"choices\":[{\"delta\":{\"content\":\"grün\"}}]}\n\ndata: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: {\"usage\":{\"prompt_tokens\":3}}\n\ndata: [DONE]\n\n";
const CLAUDE: &str = "event: message_start\ndata: {\"type\":\"message_start\"}\n\nevent: ping\ndata: {\"type\":\"ping\"}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n";
const OLLAMA: &str = "{\"message\":{\"content\":\"a\"},\"done\":false}\n{\"message\":{\"content\":\"\"},\"done\":true}\n";

/// An Ollama with one model that is fine, unless a test wants otherwise.
fn ollama(seen: &Seen, show: Value, ps: Value) -> Vec<Do> {
    match seen.what.as_str() {
        "POST /api/show" => reply(show),
        "GET /api/ps" => reply(ps),
        "POST /api/chat" => answer(200, "content-type: application/x-ndjson\r\n", OLLAMA),
        _ => answer(404, "", "404 page not found"),
    }
}

fn good_show() -> Value {
    json!({ "capabilities": ["completion", "tools"], "model_info": { "general.architecture": "x", "x.context_length": 131072 } })
}

fn good_ps() -> Value {
    json!({ "models": [{ "name": "m1:latest", "model": "m1:latest", "context_length": 16384 }] })
}

#[tokio::test]
async fn an_answer_comes_through_whole_for_every_service() {
    let other = Fake::new(|_| events(OPENAI)).await;
    let claude = Fake::new(|_| events(CLAUDE)).await;
    let local = Fake::new(|s| ollama(s, good_show(), good_ps())).await;
    let a = app_with(limits(10_000), Some(claude.url.clone()));

    let e = a.choose(Service::Other, Some(&format!("{}/v1", other.url)), false);
    a.save_key(Service::Other, None);
    let got = a.send(1, &e, body()).await;
    assert_eq!(got.last().unwrap(), &json!({ "type": "end" }));
    assert_eq!(items(&got), [json!({ "choices": [{ "delta": { "content": "grün" } }] }), json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] }), json!({ "usage": { "prompt_tokens": 3 } })]);
    let s = &other.seen()[0];
    assert_eq!(s.what, "POST /v1/chat/completions");
    assert!(s.head.contains(&format!("authorization: Bearer {KEY}")) && !s.head.contains("x-api-key"));
    assert_eq!(s.body, json!({ "model": "m1", "stream": true, "messages": [{ "role": "user", "content": "hi" }] }));

    let e = a.choose(Service::Claude, None, false);
    a.save_key(Service::Claude, None);
    let got = a.send(2, &e, body()).await;
    assert_eq!((got.last().unwrap(), items(&got).len()), (&json!({ "type": "end" }), 3));
    let s = &claude.seen()[0];
    assert_eq!(s.what, "POST /v1/messages");
    assert!(s.head.contains(&format!("x-api-key: {KEY}")) && s.head.contains("anthropic-version: 2026-10-21") && !s.head.contains("authorization"));
    assert!(!s.head.contains("origin:") && !s.head.contains("referer:") && s.head.contains("user-agent: ChannelCraft-Studio/"));

    let e = a.choose(Service::Ollama, Some(&local.port.to_string()), false);
    let got = a.send(3, &e, body()).await;
    assert_eq!((got.last().unwrap(), items(&got).len()), (&json!({ "type": "end" }), 2));
    assert_eq!(local.asked(), ["POST /api/show", "POST /api/chat", "GET /api/ps"]);
    assert_eq!(local.seen()[1].body["truncate"], false);
    assert!(local.seen().iter().all(|s| !s.head.contains("authorization") && !s.head.contains("x-api-key")));
    // The model itself is only checked once, but the room it has after every answer.
    a.send(4, &e, body()).await;
    assert_eq!(local.asked()[3..], ["POST /api/chat", "GET /api/ps"]);
}

#[tokio::test]
async fn an_answer_can_come_one_byte_at_a_time() {
    let other = Fake::new(|_| std::iter::once(Do::Send(head(200, "content-type: text/event-stream\r\n"))).chain(OPENAI.bytes().flat_map(|b| [Do::Send(vec![b]), Do::Wait(Duration::from_micros(10))])).collect()).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&other.url), false);
    assert_eq!(items(&a.send(1, &e, body()).await)[0], json!({ "choices": [{ "delta": { "content": "grün" } }] }));
}

#[tokio::test]
async fn an_answer_that_comes_at_once_or_never_quite_ends_is_fine() {
    let whole = Fake::new(|_| reply(json!({ "choices": [{ "message": { "content": "a" }, "finish_reason": "stop" }] }))).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&whole.url), false);
    assert_eq!(a.kind(1, &e, body()).await, "end");
    // Done, but without "[DONE]", and the connection stays open.
    let open = Fake::new(|_| events("data: {\"choices\":[{\"finish_reason\":\"stop\"}]}\n\n").into_iter().chain([Do::Hang]).collect()).await;
    let e = a.choose(Service::Other, Some(&open.url), false);
    assert_eq!(a.kind(2, &e, body()).await, "end");
}

#[tokio::test]
async fn an_empty_finish_reason_is_not_an_end() {
    let piece = |text: &str, end: &str| format!("data: {}\n\n", json!({ "choices": [{ "delta": { "content": text }, "finish_reason": end }] }));
    let (half, rest) = (piece("half", ""), piece("whole", "stop"));
    // A pause that is longer than what an answer gets once it's done.
    let h = half.clone();
    let slow = Fake::new(move |_| events(&h).into_iter().chain([Do::Wait(Duration::from_millis(400)), Do::Send(rest.clone().into_bytes())]).collect()).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&slow.url), false);
    let got = a.send(1, &e, body()).await;
    assert_eq!((items(&got).len(), got.last().unwrap()), (2, &json!({ "type": "end" })));
    let cut = Fake::new(move |_| events(&half)).await;
    let e = a.choose(Service::Other, Some(&cut.url), false);
    assert_eq!(a.kind(2, &e, body()).await, "cutOff");
}

#[tokio::test]
async fn a_model_that_thinks_first_can_be_asked_again_without() {
    let f = Fake::new(|s| {
        if s.body["reasoning_effort"] == "none" && s.body["model"] == "m1" {
            return events(OPENAI);
        }
        let text = "Function tools with reasoning_effort are not supported for m1 in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.";
        answer(400, "", json!({ "error": { "message": text, "type": "invalid_request_error", "param": "reasoning_effort", "code": null } }).to_string())
    })
    .await;
    let a = app();
    let e = a.choose(Service::Other, Some(&f.url), false);
    let mut without = body();
    without["reasoning_effort"] = json!("none");
    assert_eq!(a.kind(1, &e, body()).await, "reasoning");
    assert_eq!(a.kind(2, &e, without.clone()).await, "end");
    // One that refuses that as well.
    let s = a.chat.choose(&Choice { service: Some(Service::Other), address: Some(f.url.clone()), model: "m2".into(), see_preview: false }).unwrap();
    assert_eq!(a.kind(3, &Expected { model: s.model, ..e }, without).await, "noTools");
}

#[tokio::test]
async fn a_list_of_models_with_the_key_in_it_is_refused() {
    let f = Fake::new(|s| {
        let key = s.head.split("Bearer ").nth(1).unwrap_or("none").lines().next().unwrap().to_string();
        reply(json!({ "data": [{ "id": "good" }, { "id": key, "name": format!("model {key}") }] }))
    })
    .await;
    let a = app();
    assert_eq!(a.chat.models(Service::Other, Some(&f.url)).await.unwrap().len(), 2);
    a.save_key(Service::Other, Some(&f.url));
    assert_eq!(a.chat.models(Service::Other, Some(&f.url)).await.unwrap_err().kind, Kind::NotUnderstood);
}

#[tokio::test]
async fn silence_and_cut_off_answers_are_noticed() {
    let half = "data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\ndata: {\"cho";
    let a = app_with(limits(500), None);
    for (id, script, kind, came) in [
        (1, 0, "slow", 0),   // Nothing at all.
        (2, 1, "slow", 1),   // Begins, then says nothing more.
        (3, 2, "cutOff", 1), // The connection ends halfway.
        (4, 3, "cutOff", 0), // An answer without anything in it.
        (5, 4, "cutOff", 1), // Fewer bytes than promised.
        (6, 5, "notUnderstood", 0),
        (7, 6, "notUnderstood", 1),
    ] {
        let f = Fake::new(move |_| match script {
            0 => vec![Do::Hang],
            1 => events(half).into_iter().chain([Do::Hang]).collect(),
            2 => events(half),
            3 => events(": hello\n\n"),
            4 => answer(200, "content-type: text/event-stream\r\ncontent-length: 5000\r\n", half),
            5 => answer(200, "content-type: text/html\r\n", "<html>Log in to the Wi-Fi</html>"),
            _ => events("data: {\"choices\":[]}\n\ndata: oops\n\n"),
        })
        .await;
        let e = a.choose(Service::Other, Some(&f.url), false);
        let got = a.send(id, &e, body()).await;
        assert_eq!((got.last().unwrap()["kind"].as_str().unwrap(), items(&got).len()), (kind, came), "{script}");
        // The page says itself what was changed before it.
        assert!(!got.last().unwrap()["text"].as_str().unwrap().contains("changed"));
    }
}

#[tokio::test]
async fn an_answer_without_end_is_stopped() {
    for line in ["", "data: {\"a\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}\n\n"] {
        let f = Fake::new(move |_| {
            let part = if line.is_empty() { vec![b'x'; 256 * 1024] } else { line.repeat(2000).into_bytes() };
            std::iter::once(Do::Send(head(200, "content-type: text/event-stream\r\n\r\ndata: {\"a\":\""))).chain((0..100).map(|_| Do::Send(part.clone()))).collect()
        })
        .await;
        let a = app();
        let e = a.choose(Service::Other, Some(&f.url), false);
        assert_eq!(a.kind(1, &e, body()).await, "notUnderstood");
    }
}

#[tokio::test]
async fn neither_the_key_nor_the_services_words_reach_the_page() {
    let a = app();
    let words = format!("{KEY} C:\\Users\\someone\\secret");
    let mut id = 0;
    for status in [200, 400, 401, 402, 403, 404, 413, 418, 429, 500, 529] {
        for script in 0..4 {
            let w = words.clone();
            let f = Fake::new(move |_| match (status, script) {
                // In the middle of a good answer: as an error, or as something the AI says.
                (200, 0) => events(&format!("data: {{\"choices\":[]}}\n\ndata: {}\n\n", json!({ "error": { "message": w, "code": w } }))),
                (200, 1) => events(&format!("data: {}\n\n", json!({ "choices": [{ "delta": { "content": w } }] }))),
                (200, 2) => events(&format!("data: {w}\n\n")),
                (_, 0) => answer(status, "", json!({ "error": { "message": w, "type": w, "code": w } }).to_string()),
                (_, 1) => answer(status, "", json!({ "error": w }).to_string()),
                _ => answer(status, &format!("retry-after: {w}\r\nx-info: {w}\r\n"), &w),
            })
            .await;
            let e = a.choose(Service::Other, Some(&f.url), false);
            a.save_key(Service::Other, None);
            id += 1;
            let got = Value::from(a.send(id, &e, body()).await).to_string();
            assert!(got.contains("problem") && !got.contains("sk-test") && !got.contains("someone"), "{status} {script}: {got}");
            assert!(f.seen()[0].head.contains(KEY));
            let models = serde_json::to_string(&a.chat.models(Service::Other, Some(&f.url)).await).unwrap();
            assert!(!models.contains("sk-test") && !models.contains("someone"), "{models}");
        }
    }
    // And none of it is in a file: only the settings are, without the key.
    let files: Vec<_> = std::fs::read_dir(&a.dir).unwrap().map(|f| f.unwrap().path()).collect();
    assert_eq!(files, [a.dir.join("chat.json")]);
    let text = std::fs::read_to_string(&files[0]).unwrap();
    assert!(!text.contains("sk-test") && !text.contains("key"), "{text}");
}

#[tokio::test]
async fn a_redirect_is_never_followed() {
    let second = Fake::new(|_| events(OPENAI)).await;
    let a = app_with(limits(10_000), None);
    for (id, status) in [(1, 301), (2, 302), (3, 303), (4, 307), (5, 308)] {
        let to = second.url.clone();
        let first = Fake::new(move |_| answer(status, &format!("location: {to}/v1\r\n"), "")).await;
        let a2 = app_with(limits(10_000), Some(first.url.clone()));
        let e = a.choose(Service::Other, Some(&first.url), false);
        a.save_key(Service::Other, None);
        assert_eq!(a.kind(id, &e, body()).await, "redirect");
        let e = a2.choose(Service::Claude, None, false);
        a2.save_key(Service::Claude, None);
        assert_eq!(a2.kind(1, &e, body()).await, "redirect");
        assert_eq!(a2.chat.models(Service::Claude, None).await.unwrap_err().kind, Kind::Redirect);
        assert_eq!(first.seen().len(), 3);
    }
    assert!(second.seen().is_empty());
}

async fn until(what: &str, mut done: impl FnMut() -> bool) {
    for _ in 0..500 {
        if done() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("waited too long: {what}");
}

#[tokio::test]
async fn stop_closes_the_connection_at_once() {
    for begun in [false, true] {
        let f = Fake::new(move |_| if begun { events("data: {\"choices\":[]}\n\n").into_iter().chain([Do::Hang]).collect() } else { vec![Do::Hang] }).await;
        let a = app();
        let e = a.choose(Service::Other, Some(&f.url), false);
        let (task, got) = a.start(5, &e, body());
        until("the request to arrive", || f.seen().len() == 1 && (!begun || !lock(&got).is_empty())).await;
        // Stopping an older one does nothing to it.
        a.chat.stop(4);
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(!task.is_finished());
        let at = std::time::Instant::now();
        a.chat.stop(5);
        let got = task.await.unwrap();
        assert_eq!(got.last().unwrap(), &json!({ "type": "problem", "kind": "other", "text": "This request was stopped." }));
        until("the connection to close", || f.left().is_some()).await;
        assert!(f.left().unwrap() - at < Duration::from_secs(1));
        assert!(lock(&a.chat.line).running.is_none());
    }
}

#[tokio::test]
async fn a_stop_that_comes_first_wins() {
    let f = Fake::new(|_| events(OPENAI)).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&f.url), false);
    a.chat.stop(7);
    assert_eq!(a.kind(7, &e, body()).await, "other");
    assert_eq!(a.kind(6, &e, body()).await, "other");
    assert!(f.seen().is_empty());
    assert_eq!(a.kind(8, &e, body()).await, "end");
}

#[tokio::test]
async fn a_newer_request_takes_the_place_of_an_older_one() {
    let f = Fake::new(|_| vec![Do::Hang]).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&f.url), false);
    let (first, _) = a.start(1, &e, body());
    until("the first request", || f.seen().len() == 1).await;
    let (third, _) = a.start(3, &e, body());
    assert!(first.await.unwrap().last().unwrap()["text"].as_str().unwrap().contains("newer"));
    until("the newer request", || f.seen().len() == 2).await;
    // One that was overtaken doesn't push the newest out.
    assert_eq!(a.kind(2, &e, body()).await, "other");
    assert_eq!(f.seen().len(), 2);
    assert!(!third.is_finished());
    a.chat.stop(3);
    third.await.unwrap();
}

#[tokio::test]
async fn a_request_for_another_ai_than_the_chosen_one_is_never_sent() {
    let (one, two) = (Fake::new(|_| events(OPENAI)).await, Fake::new(|s| ollama(s, good_show(), good_ps())).await);
    let a = app_with(limits(10_000), Some(one.url.clone()));
    a.save_key(Service::Claude, None);
    let was = a.choose(Service::Ollama, Some(&two.port.to_string()), true);
    // As if another window did it: only the file changes.
    let changed = |c: Choice| a.chat.settings().unwrap().choose(&c).unwrap().save(a.chat.file().unwrap()).unwrap();
    let pick = |service, address: Option<&str>, model: &str| Choice { service, address: address.map(Into::into), model: model.into(), see_preview: true };
    let port = two.port.to_string();
    for (id, c) in [(1, pick(Some(Service::Claude), None, "m1")), (2, pick(Some(Service::Other), Some(&one.url), "m1")), (3, pick(Some(Service::Ollama), Some(&port), "m2")), (4, pick(None, None, ""))] {
        changed(c);
        assert_eq!(a.kind(id, &was, body()).await, "settingsChanged");
        assert_eq!(a.chat.run(id, a.chat.prepare(&was, 16384)).await.unwrap_err().kind, Kind::SettingsChanged);
    }
    assert!(one.seen().is_empty() && two.seen().is_empty());
    changed(pick(Some(Service::Ollama), Some(&port), "m1"));
    assert_eq!(a.kind(5, &was, body()).await, "end");
}

#[tokio::test]
async fn choosing_another_ai_ends_the_running_request() {
    let f = Fake::new(|_| vec![Do::Hang]).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&f.url), false);
    let (task, _) = a.start(1, &e, body());
    until("the request", || f.seen().len() == 1).await;
    // The same AI, only the switch for pictures: it goes on.
    a.choose(Service::Other, Some(&f.url), true);
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(!task.is_finished());
    a.off();
    assert_eq!(task.await.unwrap().last().unwrap()["kind"], "settingsChanged");
    until("the connection to close", || f.left().is_some()).await;
}

#[tokio::test]
async fn a_key_only_goes_to_the_address_it_was_saved_for() {
    let (one, two) = (Fake::new(|_| events(OPENAI)).await, Fake::new(|_| answer(401, "", "")).await);
    let a = app();
    let e = a.choose(Service::Other, Some(&one.url), false);
    a.save_key(Service::Other, None);
    assert!(a.chat.status(&a.chat.settings().unwrap()).has_key);
    a.send(1, &e, body()).await;
    assert!(one.seen()[0].head.contains(KEY));
    for (id, address) in [(2, two.url.clone()), (3, format!("{}/v2", one.url)), (4, format!("{}/V1", two.url))] {
        let e = a.choose(Service::Other, Some(&address), false);
        assert!(!a.chat.status(&a.chat.settings().unwrap()).has_key);
        a.send(id, &e, body()).await;
    }
    assert!(two.seen().iter().chain(&one.seen()[1..]).all(|s| !s.head.contains("authorization")));
    assert_eq!((one.seen().len(), two.seen().len()), (2, 2));
}

#[tokio::test]
async fn some_requests_end_before_anything_is_sent() {
    let f = Fake::new(|_| events(CLAUDE)).await;
    let a = app_with(limits(10_000), Some(f.url.clone()));
    let e = a.choose(Service::Claude, None, false);
    assert_eq!(a.kind(1, &e, body()).await, "noKey");
    assert_eq!(a.chat.models(Service::Claude, None).await.unwrap_err().kind, Kind::NoKey);
    a.save_key(Service::Claude, None);
    let picture = json!({ "messages": [{ "role": "user", "content": [{ "type": "image" }] }] });
    assert_eq!(a.kind(2, &e, picture.clone()).await, "noPictures");
    assert_eq!(a.kind(3, &e, json!({ "messages": 1 })).await, "other");
    a.chat.choose(&Choice { service: Some(Service::Claude), address: None, model: String::new(), see_preview: false }).unwrap();
    assert_eq!(a.kind(4, &Expected { model: String::new(), ..e.clone() }, body()).await, "noModel");
    assert!(f.seen().is_empty());
    let e = a.choose(Service::Claude, None, true);
    assert_eq!(a.kind(5, &e, picture).await, "end");
    // No address for a key, and no key for Ollama.
    assert!(a.chat.key_place(Service::Ollama, None).is_err() && a.chat.key_place(Service::Other, None).is_err());
}

/// A port nothing listens on.
fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
}

#[tokio::test]
async fn a_service_that_does_not_run_is_said_plainly() {
    let a = app();
    let port = free_port().to_string();
    let e = a.choose(Service::Ollama, Some(&port), false);
    let got = a.send(1, &e, body()).await;
    assert_eq!(got, [json!({ "type": "problem", "kind": "notRunning", "text": "Ollama isn't running. Start it and try again." })]);
    let e = a.choose(Service::Other, Some(&format!("http://localhost:{port}")), false);
    assert_eq!(a.kind(2, &e, body()).await, "notRunning");
}

#[tokio::test]
async fn ollama_models_are_checked_before_they_are_used() {
    let ask = async |show: Value, wanted: u64| {
        let f = Fake::new(move |s| ollama(s, show.clone(), good_ps())).await;
        let a = app();
        let e = a.choose(Service::Ollama, Some(&f.port.to_string()), false);
        let r = a.chat.run(1, a.chat.prepare(&e, wanted)).await;
        // What isn't good enough isn't sent either, also when the page doesn't ask first.
        let sent = a.kind(2, &e, body()).await;
        assert_eq!(r.is_ok(), sent == "end", "{sent}");
        assert_eq!(f.asked().contains(&"POST /api/chat".to_string()), r.is_ok());
        r
    };
    let show = |able: Value, context: Value| json!({ "capabilities": able, "model_info": { "general.architecture": "x", "x.context_length": context } });
    assert_eq!(ask(good_show(), 16384).await, Ok(Some(16384)));
    assert_eq!(ask(good_show(), 200_000).await, Ok(Some(131_072)));
    assert_eq!(ask(show(json!(["completion", "tools"]), json!(10_000)), 16384).await, Ok(Some(10_000)));
    assert_eq!(ask(show(json!(["completion", "tools"]), json!(4096)), 16384).await.unwrap_err().kind, Kind::NoModel);
    assert_eq!(ask(show(json!(["completion"]), json!(131_072)), 16384).await.unwrap_err().kind, Kind::NoTools);
    // An older Ollama that doesn't say.
    assert_eq!(ask(json!({}), 16384).await, Ok(Some(16384)));
    let mut cloud = good_show();
    cloud["remote_host"] = json!("https://ollama.com:443");
    assert!(ask(cloud, 16384).await.unwrap_err().text.contains("online"));
}

#[tokio::test]
async fn too_little_room_in_ollama_is_a_problem() {
    for (ps, last) in [
        (json!({ "models": [{ "model": "other:latest", "context_length": 1 }, { "model": "m1:latest", "context_length": 4096 }] }), "tooLong"),
        (json!({ "models": [{ "model": "m1:latest", "context_length": 32768 }] }), "end"),
        (json!({ "models": [{ "model": "m1:latest" }] }), "end"),
        (json!({ "models": [] }), "end"),
        (json!("?"), "end"),
    ] {
        let f = Fake::new(move |s| ollama(s, good_show(), ps.clone())).await;
        let a = app();
        let e = a.choose(Service::Ollama, Some(&f.port.to_string()), false);
        let got = a.send(1, &e, body()).await;
        assert_eq!(got.last().unwrap()["kind"].as_str().unwrap_or("end"), last);
        assert_eq!(items(&got).len(), 2);
    }
}

/// An LM Studio that really keeps track of what is loaded: name of the copy and its tokens.
struct Studio {
    loaded: Arc<Mutex<Vec<(String, u64)>>>,
    fake: Fake,
}

async fn studio(loaded: &[(&str, u64)], load_time: u64) -> Studio {
    let loaded = Arc::new(Mutex::new(loaded.iter().map(|(n, c)| (n.to_string(), *c)).collect::<Vec<_>>()));
    let l = loaded.clone();
    let fake = Fake::new(move |s| {
        let mut l = lock(&l);
        match s.what.as_str() {
            "GET /api/v1/models" => {
                let one = |key: &str, tools: bool| {
                    let copies: Vec<Value> = l.iter().filter(|(n, _)| n.split(':').next() == Some(key)).map(|(n, c)| json!({ "id": n, "config": { "context_length": c } })).collect();
                    json!({ "type": "llm", "key": key, "display_name": key.to_uppercase(), "max_context_length": 40_000, "capabilities": { "vision": true, "trained_for_tool_use": tools }, "loaded_instances": copies })
                };
                reply(json!({ "models": [one("m1", true), one("m2", true), one("plain", false), { "type": "embedding", "key": "e", "loaded_instances": [], "max_context_length": 512 }] }))
            }
            "POST /api/v1/models/load" => {
                let (name, c) = (s.body["model"].as_str().unwrap().to_string(), s.body["context_length"].as_u64().unwrap());
                l.push((name.clone(), c));
                let done = reply(json!({ "type": "llm", "instance_id": name, "status": "loaded", "load_config": { "context_length": c } }));
                std::iter::once(Do::Wait(Duration::from_millis(load_time))).chain(done).collect()
            }
            "POST /api/v1/models/unload" => {
                l.retain(|(n, _)| Some(n.as_str()) != s.body["instance_id"].as_str());
                reply(json!({ "instance_id": s.body["instance_id"] }))
            }
            "POST /v1/chat/completions" => events(OPENAI),
            _ => answer(404, "", ""),
        }
    })
    .await;
    Studio { loaded, fake }
}

impl Studio {
    fn has(&self) -> Vec<(String, u64)> {
        lock(&self.loaded).clone()
    }
}

fn copies(list: &[(&str, u64)]) -> Vec<(String, u64)> {
    list.iter().map(|(n, c)| (n.to_string(), *c)).collect()
}

#[tokio::test]
async fn lm_studio_models_are_loaded_with_enough_room_and_unloaded_again() {
    let s = studio(&[("m2", 4096)], 0).await;
    let a = app();
    let port = s.fake.port.to_string();
    let e = a.choose(Service::LmStudio, Some(&port), false);
    let ready = async |id, e: &Expected, n| a.chat.run(id, a.chat.prepare(e, n)).await;
    assert_eq!(ready(1, &e, 16384).await, Ok(Some(16384)));
    assert_eq!(ready(2, &e, 16384).await, Ok(Some(16384)));
    assert_eq!(s.fake.asked().iter().filter(|w| w.ends_with("/load")).count(), 1);
    assert_eq!(a.kind(3, &e, body()).await, "end");
    // More is wanted: ours is loaded again, with the model's most.
    assert_eq!(ready(4, &e, 100_000).await, Ok(Some(40_000)));
    assert_eq!(s.has(), copies(&[("m2", 4096), ("m1", 40_000)]));
    // Another AI is chosen: ours goes, the user's own stays.
    a.off();
    until("our copy to go", || s.has() == copies(&[("m2", 4096)])).await;
    assert!(a.chat.loaded.lock().await.is_none());
    // The same when the window closes.
    let e = a.choose(Service::LmStudio, Some(&port), false);
    ready(5, &e, 16384).await.unwrap();
    assert_eq!(s.has().len(), 2);
    a.chat.close().await;
    assert_eq!(s.has(), copies(&[("m2", 4096)]));
}

#[tokio::test]
async fn a_model_the_user_loaded_in_lm_studio_is_left_alone() {
    for (has, wanted, want) in [(4096, 16384, Err(Kind::TooLong)), (8192, 16384, Ok(Some(8192))), (40_000, 16384, Ok(Some(40_000)))] {
        let s = studio(&[("m1", has)], 0).await;
        let a = app();
        let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
        assert_eq!(a.chat.run(1, a.chat.prepare(&e, wanted)).await.map_err(|p| p.kind), want);
        a.off();
        a.chat.close().await;
        assert_eq!((s.has(), s.fake.asked()), (copies(&[("m1", has)]), vec!["GET /api/v1/models".to_string()]));
    }
}

#[tokio::test]
async fn a_copy_the_user_loaded_in_place_of_ours_is_left_alone() {
    // Fewer tokens than wanted, or more: under the same name as ours was.
    for theirs in [9000, 32_000] {
        for end in ["close", "off", "again"] {
            let s = studio(&[], 0).await;
            let a = app();
            let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
            a.chat.run(1, a.chat.prepare(&e, 16384)).await.unwrap();
            *lock(&s.loaded) = copies(&[("m1", theirs)]);
            match end {
                "close" => a.chat.close().await,
                "off" => {
                    a.off();
                    until("our copy to be forgotten", || a.chat.loaded.try_lock().is_ok_and(|l| l.is_none())).await;
                }
                _ => {
                    assert_eq!(a.chat.run(2, a.chat.prepare(&e, 16384)).await, Ok(Some(theirs)));
                    assert!(a.chat.loaded.lock().await.is_none());
                }
            }
            assert_eq!(s.has(), copies(&[("m1", theirs)]), "{end}");
        }
    }
}

#[tokio::test]
async fn the_last_window_unloads_the_model() {
    // Whichever of them loaded it, and whichever closes first.
    for loader_first in [true, false] {
        let s = studio(&[], 0).await;
        let a = app();
        let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
        let b = second_window(&a);
        a.chat.run(1, a.chat.prepare(&e, 16384)).await.unwrap();
        assert_eq!(b.run(1, b.prepare(&e, 16384)).await, Ok(Some(16384)));
        let (first, last) = if loader_first { (&a.chat, &b) } else { (&b, &a.chat) };
        first.close().await;
        assert_eq!(s.has(), copies(&[("m1", 16384)]));
        last.close().await;
        assert!(s.has().is_empty());
        assert!(windows::left(&a.dir).is_empty());
    }
}

#[tokio::test]
async fn a_model_left_by_a_closed_window_goes_when_another_ai_is_chosen() {
    let s = studio(&[], 0).await;
    let a = app();
    let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
    let b = second_window(&a);
    a.chat.run(1, a.chat.prepare(&e, 16384)).await.unwrap();
    b.run(1, b.prepare(&e, 16384)).await.unwrap();
    a.chat.close().await;
    b.choose(&Choice { service: None, address: None, model: String::new(), see_preview: false }).unwrap();
    until("the copy to go", || s.has().is_empty()).await;
    // A window that doesn't use LM Studio any more isn't one that still needs the model.
    until("the lock to go", || lock(&b.using).is_none()).await;
}

#[tokio::test]
async fn what_a_crashed_window_wrote_down_is_not_used() {
    let s = studio(&[("m1", 16384)], 0).await;
    let a = app();
    let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
    windows::leave(&a.dir, &Loaded { base: s.fake.url.clone(), model: "m1".into(), instance: "m1".into(), context: 16384 });
    a.chat.run(1, a.chat.prepare(&e, 16384)).await.unwrap();
    a.chat.close().await;
    assert_eq!(s.has(), copies(&[("m1", 16384)]));
    // A file changed by hand can't send anything away from this PC.
    windows::leave(&a.dir, &Loaded { base: "https://example.com".into(), model: "m1".into(), instance: "m1".into(), context: 1 });
    assert!(windows::left(&a.dir)[0].1.is_none());
}

#[tokio::test]
async fn closing_while_lm_studio_loads_leaves_nothing_behind() {
    // Ready soon enough to wait for, and not.
    for time in [150, 1500] {
        let s = studio(&[], time).await;
        let a = app();
        let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
        let chat = a.chat.clone();
        let task = tokio::spawn(async move { chat.run(1, chat.prepare(&e, 16384)).await });
        until("the loading to begin", || s.has().len() == 1).await;
        let at = std::time::Instant::now();
        a.chat.close().await;
        assert!(s.has().is_empty(), "{time}");
        assert!(at.elapsed() < Duration::from_millis(1000));
        assert_eq!(task.await.unwrap(), Err(Problem::stopped()));
    }
}

#[tokio::test]
async fn stopping_while_lm_studio_loads_leaves_nothing_behind() {
    let s = studio(&[], 400).await;
    let a = app();
    let e = a.choose(Service::LmStudio, Some(&s.fake.port.to_string()), false);
    let (chat, e2) = (a.chat.clone(), e.clone());
    let task = tokio::spawn(async move { chat.run(1, chat.prepare(&e2, 16384)).await });
    until("the loading to begin", || s.has().len() == 1).await;
    let at = std::time::Instant::now();
    a.chat.stop(1);
    assert_eq!(task.await.unwrap(), Err(Problem::stopped()));
    assert!(at.elapsed() < Duration::from_millis(300));
    // Trying again waits for the same copy instead of loading a second one.
    assert_eq!(a.chat.run(2, a.chat.prepare(&e, 16384)).await, Ok(Some(16384)));
    assert_eq!(s.has(), copies(&[("m1", 16384)]));
    a.off();
    until("the copy to go", || s.has().is_empty()).await;
}

#[tokio::test]
async fn lm_studio_models_that_cannot_be_used() {
    let s = studio(&[], 0).await;
    let a = app();
    let port = s.fake.port.to_string();
    for (id, model, kind) in [(1, "plain", Kind::NoTools), (2, "gone", Kind::NoModel)] {
        a.chat.choose(&Choice { service: Some(Service::LmStudio), address: Some(port.clone()), model: model.into(), see_preview: false }).unwrap();
        let e = Expected { service: Service::LmStudio, address: Some(s.fake.url.clone()), model: model.into() };
        assert_eq!(a.chat.run(id, a.chat.prepare(&e, 16384)).await.unwrap_err().kind, kind);
    }
    // An older version, which can't say or load anything.
    let old = Fake::new(|s| if s.what == "GET /v1/models" { reply(json!({ "data": [{ "id": "m1" }] })) } else { reply(json!({ "error": "Unexpected endpoint or method" })) }).await;
    let e = a.choose(Service::LmStudio, Some(&old.port.to_string()), false);
    assert_eq!(a.chat.run(3, a.chat.prepare(&e, 16384)).await, Ok(None));
    assert_eq!(a.chat.models(Service::LmStudio, Some(&old.url)).await.unwrap(), [Model { id: "m1".into(), name: "m1".into(), ..Model::default() }]);
}

#[tokio::test]
async fn online_ai_needs_no_preparing() {
    let f = Fake::new(|_| events(OPENAI)).await;
    let a = app();
    let e = a.choose(Service::Other, Some(&f.url), false);
    assert_eq!(a.chat.run(1, a.chat.prepare(&e, 16384)).await, Ok(None));
    assert!(f.seen().is_empty());
}

#[tokio::test]
async fn the_models_of_each_service() {
    let local = Fake::new(|s| match s.what.as_str() {
        "GET /api/tags" => reply(json!({ "models": [
            { "name": "big:27b", "model": "big:27b", "digest": "d1" },
            { "name": "cloud:latest", "model": "cloud:latest", "remote_host": "https://ollama.com:443", "digest": "d2" },
            { "name": "sneaky:latest", "model": "sneaky:latest", "digest": "d3" },
            { "name": "embed:latest", "model": "embed:latest", "digest": "d4" },
            { "name": "odd:latest", "model": "odd:latest", "digest": "d5" },
        ] })),
        "POST /api/show" => match s.body["model"].as_str().unwrap() {
            "big:27b" => reply(json!({ "capabilities": ["completion", "tools", "vision"], "model_info": { "general.architecture": "q", "q.context_length": 262_144 } })),
            "sneaky:latest" => reply(json!({ "capabilities": ["completion", "tools"], "remote_model": "x" })),
            "embed:latest" => reply(json!({ "capabilities": ["embedding"] })),
            _ => answer(500, "", ""),
        },
        _ => answer(404, "", ""),
    })
    .await;
    let a = app();
    let model = |id: &str, name: &str, tools, vision, context, loaded| Model { id: id.into(), name: name.into(), tools, vision, context, loaded };
    for _ in 0..2 {
        assert_eq!(a.chat.models(Service::Ollama, Some(&local.url)).await.unwrap(), [model("big:27b", "big:27b", Some(true), Some(true), Some(262_144), None), model("odd:latest", "odd:latest", None, None, None, None)]);
    }
    // What is known already isn't asked again; what failed is.
    assert_eq!(local.seen().iter().filter(|s| s.body["model"] == "big:27b").count(), 1);
    assert_eq!(local.seen().iter().filter(|s| s.body["model"] == "odd:latest").count(), 2);

    let s = studio(&[("m1:2", 9000), ("m1", 4096)], 0).await;
    assert_eq!(
        a.chat.models(Service::LmStudio, Some(&s.fake.url)).await.unwrap(),
        [model("m1", "M1", Some(true), Some(true), Some(40_000), Some(4096)), model("m2", "M2", Some(true), Some(true), Some(40_000), Some(0)), model("plain", "PLAIN", Some(false), Some(true), Some(40_000), Some(0))]
    );

    let claude = Fake::new(|_| {
        let one = |id: &str, life: &str| json!({ "type": "model", "id": id, "display_name": format!("Name of {id}"), "lifecycle": life, "max_input_tokens": 1_000_000, "capabilities": { "image_input": { "supported": true } } });
        reply(json!({ "data": [one("claude-new", "active"), one("claude-haiku-5-5", "active"), one("claude-old", "deprecated"), one("claude-opus-5-6", "active")] }))
    })
    .await;
    let c = app_with(limits(10_000), Some(claude.url.clone()));
    c.save_key(Service::Claude, None);
    let got = c.chat.models(Service::Claude, None).await.unwrap();
    assert_eq!(got.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["claude-opus-5-6", "claude-haiku-5-5", "claude-new"]);
    assert_eq!(got[0], model("claude-opus-5-6", "Name of claude-opus-5-6", Some(true), Some(true), Some(1_000_000), None));
    assert!(claude.seen()[0].head.contains(&format!("x-api-key: {KEY}")));

    let other = Fake::new(|_| reply(json!({ "data": [
        { "id": "a/b", "name": "A: B", "context_length": 200_000, "architecture": { "input_modalities": ["text", "image"] }, "supported_parameters": ["max_tokens"] },
        { "id": "mistral", "max_context_length": 1000, "capabilities": { "function_calling": true, "vision": false } },
        { "id": "plain", "object": "model" },
        { "id": 5 }, { "id": "bad\nname" }, "x",
    ] }))).await;
    assert_eq!(
        a.chat.models(Service::Other, Some(&other.url)).await.unwrap(),
        [model("a/b", "A: B", Some(false), Some(true), Some(200_000), None), model("mistral", "mistral", Some(true), Some(false), Some(1000), None), model("plain", "plain", None, None, None, None)]
    );
}

#[tokio::test]
async fn finds_what_runs_on_this_pc() {
    let ollama = Fake::new(|_| reply(json!({ "models": [] }))).await;
    let locked = Fake::new(|_| answer(401, "", "")).await;
    let page = Fake::new(|_| answer(200, "content-type: text/html\r\n", "<html>")).await;
    let a = app();
    let set = |o: u16, l: u16| {
        a.choose(Service::Ollama, Some(&o.to_string()), false);
        a.choose(Service::LmStudio, Some(&l.to_string()), false);
    };
    set(ollama.port, locked.port);
    let got = serde_json::to_value(a.chat.find_local().await).unwrap();
    assert_eq!(got[0], json!({ "service": "ollama", "running": true, "port": ollama.port, "problem": null }));
    assert_eq!((&got[1]["service"], &got[1]["running"], &got[1]["problem"]["kind"]), (&json!("lmstudio"), &json!(true), &json!("noKey")));
    let nothing = free_port();
    set(page.port, nothing);
    let got = a.chat.find_local().await;
    assert!(!got[0].running && got[0].problem.as_ref().is_some_and(|p| p.kind == Kind::NotUnderstood));
    assert_eq!(got[1], Found { service: Service::LmStudio, running: false, port: nothing, problem: None });
}

/// An Unsloth with these models, that only shows them for the key.
async fn unsloth(models: Value) -> Fake {
    Fake::new(move |s| match s.what.as_str() {
        "GET /api/liveness" => reply(json!({ "status": "alive", "service": "Unsloth UI Backend" })),
        _ if !s.head.contains(&format!("Bearer {KEY}")) => answer(401, "", json!({ "error": { "message": "Not authenticated" } }).to_string()),
        "GET /v1/models" => reply(json!({ "object": "list", "data": models })),
        "POST /v1/chat/completions" if s.body["model"] == "m1" => events(OPENAI),
        _ => answer(400, "", json!({ "error": { "message": "No model loaded. Call POST /models/load first." } }).to_string()),
    })
    .await
}

#[tokio::test]
async fn unsloth_is_known_by_its_name_and_not_sent_the_key_before() {
    let real = unsloth(json!([])).await;
    let old = Fake::new(|s| if s.what == "GET /api/health" { reply(json!({ "service": "Unsloth UI Backend" })) } else { answer(404, "", "") }).await;
    // Jupyter uses the same port.
    let page = Fake::new(|_| answer(200, "content-type: text/html\r\n", "<html>")).await;
    let json = Fake::new(|_| reply(json!({ "service": "something else" }))).await;
    let none = Fake::new(|_| answer(404, "", "")).await;
    let a = app();
    for (f, running) in [(&real, true), (&old, true), (&page, false), (&json, false), (&none, false)] {
        let port = f.port.to_string();
        a.choose(Service::Unsloth, Some(&port), false);
        a.save_key(Service::Unsloth, Some(&port));
        assert_eq!(a.chat.find_local().await[2], Found { service: Service::Unsloth, running, port: f.port, problem: None });
        assert!(!f.seen().is_empty() && f.seen().iter().all(|s| !s.head.contains(KEY)));
        if running {
            continue;
        }
        // Chosen before, and now another program is there: nothing is sent to it either.
        let models = a.chat.models(Service::Unsloth, Some(&port)).await.unwrap_err();
        assert!(models.kind == Kind::NotRunning && models.text.contains("Unsloth isn't running"), "{models:?}");
        let s = a.chat.choose(&Choice { service: Some(Service::Unsloth), address: Some(port), model: "m1".into(), see_preview: false }).unwrap();
        assert_eq!(a.kind(1, &Expected { service: Service::Unsloth, address: s.address, model: s.model }, body()).await, "notRunning");
        assert!(f.seen().iter().all(|s| !s.head.contains(KEY) && s.what.starts_with("GET /api/")));
    }
}

#[tokio::test]
async fn unsloth_models_and_what_can_be_wrong_with_them() {
    let one = |id: &str, more: Value| {
        let mut m = json!({ "id": id, "object": "model", "owned_by": "unsloth-studio", "loaded": false, "max_context_length": 262_144, "capabilities": { "vision": true, "tools": true, "reasoning": true } });
        m.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        m
    };
    let f = unsloth(json!([
        one("m1", json!({ "display_name": "Model One", "loaded": true, "context_length": 32_768 })),
        one("m2", json!({})),
        one("small", json!({ "loaded": true, "context_length": 4096 })),
        one("plain", json!({ "capabilities": { "vision": false, "tools": false } })),
        one("paints", json!({ "task": "text-to-image" })),
        one("speaks", json!({ "task": "text-to-speech" })),
        // Runs at an online service that was connected in Unsloth.
        one("away", json!({ "owned_by": "unsloth-connection" })),
        { "id": "bare" },
    ])).await;
    let a = app();
    let choose = |model: &str| {
        let s = a.chat.choose(&Choice { service: Some(Service::Unsloth), address: Some(f.port.to_string()), model: model.into(), see_preview: false }).unwrap();
        Expected { service: Service::Unsloth, address: s.address, model: s.model }
    };
    let port = f.port.to_string();
    let e = choose("m1");
    assert_eq!(a.chat.models(Service::Unsloth, Some(&port)).await.unwrap_err().kind, Kind::NoKey);
    assert_eq!(a.kind(1, &e, body()).await, "noKey");
    a.save_key(Service::Unsloth, Some(&port));
    let model = |id: &str, name: &str, tools, vision, context, loaded| Model { id: id.into(), name: name.into(), tools, vision, context, loaded };
    let big = Some(262_144);
    assert_eq!(
        a.chat.models(Service::Unsloth, Some(&port)).await.unwrap(),
        [
            model("m1", "Model One", Some(true), Some(true), big, Some(32_768)),
            model("m2", "m2", Some(true), Some(true), big, Some(0)),
            model("small", "small", Some(true), Some(true), big, Some(4096)),
            model("plain", "plain", Some(false), Some(false), big, Some(0)),
            model("bare", "bare", None, None, None, None),
        ]
    );
    assert_eq!(a.chat.run(2, a.chat.prepare(&e, 16384)).await, Ok(Some(32_768)));
    assert_eq!(a.kind(3, &e, body()).await, "end");
    assert!(f.seen().last().unwrap().body.get("options").is_none());
    // Not loaded: Unsloth itself says whether it can be used.
    let e = choose("m2");
    assert_eq!(a.chat.run(4, a.chat.prepare(&e, 16384)).await, Ok(None));
    let got = a.send(5, &e, body()).await;
    assert!(got[0]["kind"] == "noModel" && got[0]["text"].as_str().unwrap().contains("isn't loaded in Unsloth"), "{got:?}");
    for (n, (model, kind)) in [("small", Kind::TooLong), ("plain", Kind::NoTools), ("away", Kind::NoModel), ("gone", Kind::NoModel)].into_iter().enumerate() {
        let e = choose(model);
        assert_eq!(a.chat.run(6 + n as u64, a.chat.prepare(&e, 16384)).await.unwrap_err().kind, kind, "{model}");
    }
}

#[tokio::test]
async fn the_usual_port_is_tried_when_the_chosen_one_does_not_answer() {
    let ollama = Fake::new(|_| reply(json!({ "models": [] }))).await;
    let page = Fake::new(|_| answer(200, "content-type: text/html\r\n", "<html>")).await;
    let mut a = app();
    Arc::get_mut(&mut a.chat).unwrap().usual = [ollama.port, 1, 1];
    for wrong in [free_port(), page.port] {
        a.choose(Service::Ollama, Some(&wrong.to_string()), false);
        assert_eq!(a.chat.find_local().await[0], Found { service: Service::Ollama, running: true, port: ollama.port, problem: None });
    }
    // One that answers where it was chosen is the one.
    let other = Fake::new(|_| reply(json!({ "models": [] }))).await;
    a.choose(Service::Ollama, Some(&other.port.to_string()), false);
    assert_eq!(a.chat.find_local().await[0].port, other.port);
}

#[test]
fn both_clients_can_be_built() {
    // Without a TLS provider this would close the whole app instead of failing.
    assert!(Http::new().is_some() && Http::new().is_some());
}

#[test]
fn the_settings_look_like_the_page_expects() {
    let a = app();
    let c: Choice = serde_json::from_value(json!({ "service": "lmstudio", "address": null, "model": "m", "seePreview": true })).unwrap();
    // Without a running app there is nothing to spawn on, so not through choose().
    let s = Settings::default().choose(&c).unwrap();
    assert_eq!(serde_json::to_value(a.chat.status(&s)).unwrap(), json!({ "service": "lmstudio", "address": null, "model": "m", "seePreview": true, "hasKey": false }));
    let off: Choice = serde_json::from_value(json!({ "service": null, "address": null, "model": "", "seePreview": false })).unwrap();
    assert_eq!(serde_json::to_value(a.chat.status(&s.choose(&off).unwrap())).unwrap(), json!({ "service": null, "address": null, "model": "", "seePreview": false, "hasKey": false }));
    assert!(serde_json::from_value::<Expected>(json!({ "service": "other", "address": "https://a.b", "model": "m" })).is_ok());
    let e = ChatEvent::Problem(Problem { retry_after: Some(3), ..Problem::new(Kind::TooMany, "x") });
    assert_eq!(serde_json::to_value(e).unwrap(), json!({ "type": "problem", "kind": "tooMany", "text": "x", "retryAfter": 3 }));
    assert_eq!(serde_json::to_value(ChatEvent::Data { items: vec!["{}".into()] }).unwrap(), json!({ "type": "data", "items": ["{}"] }));
}

/// Asks the real Claude for its models without a key, which costs nothing and has to be refused. It
/// shows that https works with Windows' own certificates: cargo test -- --ignored
#[tokio::test]
#[ignore = "needs the internet"]
async fn https_reaches_a_real_service() {
    let a = app();
    let t = a.chat.target(Service::Claude, None).unwrap();
    assert!(!t.local());
    assert_eq!(t.ask("/v1/models", None, "", Duration::from_secs(20)).await.unwrap_err().kind, Kind::NoKey);
}
