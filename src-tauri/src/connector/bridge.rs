// What an AI app starts (the exe with the word "mcp"): reads MCP messages from stdin and writes the
// answers to stdout, one at a time, until stdin closes. Stdin is read ahead, so a call that the AI
// app cancels while it waits for its turn is never carried out. No window and no app data; it knows
// only the code from its environment. It connects to the app at the first tool call, so the app
// doesn't show "AI connected" just because an AI app is running.

use super::auth::{self, Hello, PIPE_VERSION, Proof, Welcome};
use super::protocol::{self, Kind, Session, ToolCall, ToolReply, WireReply, WireRequest};
use super::{CODE_VAR, GRACE, HELLO_TIME, MAX_HELLO, MAX_REPLY, MAX_REQUEST, read_line, write_line};
use serde_json::Value;
use std::collections::VecDeque;
use std::io::{self, BufRead, Read, Write};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

const ERROR_ACCESS_DENIED: i32 = 5;
const ERROR_PIPE_BUSY: i32 = 231;
/// How long to wait for a free place when other AI apps have them all.
const BUSY_TIME: Duration = Duration::from_secs(2);
/// How many messages are read ahead at most.
const MAX_WAITING: usize = 100;

const NO_CODE: &str = "The setup of ChannelCraft Studio in this AI app isn't complete. In ChannelCraft Studio, open Settings > AI, press Copy setup and paste it into this AI app again.";
const NOT_OPEN: &str = "ChannelCraft Studio isn't open, or its AI connector is off. Open it and turn on the connector in Settings > AI. If it is already on, copy the setup from there into this AI app again.";
const BUSY: &str = "Too many AI apps are connected to ChannelCraft Studio. Close one and try again.";
const NO_ACCESS: &str = "Windows doesn't let this AI app reach ChannelCraft Studio. If ChannelCraft Studio is running as administrator, close it and start it normally.";
const LOST: &str = "The connection to ChannelCraft Studio was lost. Try again.";
const NOT_SURE: &str = "The connection to ChannelCraft Studio was lost. The change may or may not have been made; look at the theme first.";

/// Runs the bridge until the AI app closes stdin.
pub fn run() {
    let code = std::env::var(CODE_VAR).unwrap_or_default();
    let mut link = match Link::new(code.trim()) {
        Ok(link) => link,
        Err(e) => {
            // stdout is for MCP only.
            let _ = writeln!(io::stderr(), "ChannelCraft Studio's AI connector couldn't start: {e}");
            return;
        }
    };
    let (send, lines) = sync_channel(MAX_WAITING);
    // Not waited for at the end: it may still be reading when the output is gone.
    if let Err(e) = std::thread::Builder::new().spawn(move || read(&mut io::stdin().lock(), &send)) {
        let _ = writeln!(io::stderr(), "ChannelCraft Studio's AI connector couldn't start: {e}");
        return;
    }
    let _ = serve(&lines, &mut io::stdout().lock(), &mut |c| link.call(&c));
}

/// A line from the AI app.
enum Incoming {
    Message(Vec<u8>),
    TooLong,
}

/// Passes on the lines of the input until it ends or nobody listens any more.
fn read(input: &mut impl BufRead, to: &SyncSender<Incoming>) {
    loop {
        let mut line = Vec::new();
        if !matches!(input.by_ref().take(MAX_REQUEST as u64 + 1).read_until(b'\n', &mut line), Ok(1..)) {
            return;
        }
        let next = if line.len() > MAX_REQUEST && !line.ends_with(b"\n") {
            if skip_line(input).is_err() {
                return;
            }
            Incoming::TooLong
        } else if line.trim_ascii().is_empty() {
            continue;
        } else {
            Incoming::Message(line)
        };
        if to.send(next).is_err() {
            return;
        }
    }
}

/// The messages that wait for their turn; a tool call with its id.
#[derive(Default)]
struct Waiting(VecDeque<(Incoming, Option<Value>)>);

impl Waiting {
    /// Adds a message, or takes out the waiting call that it cancels.
    fn add(&mut self, next: Incoming) {
        let kind = match &next {
            Incoming::Message(line) => protocol::kind(line),
            Incoming::TooLong => Kind::Other,
        };
        match kind {
            Kind::Call(id) => self.0.push_back((next, Some(id))),
            Kind::Cancel(id) => self.0.retain(|(_, call)| call.as_ref() != Some(&id)),
            Kind::Other => self.0.push_back((next, None)),
        }
    }
}

/// Answers messages until the input ends or the output is gone.
fn serve(lines: &Receiver<Incoming>, output: &mut impl Write, call: &mut dyn FnMut(ToolCall) -> ToolReply) -> io::Result<()> {
    let mut session = Session::default();
    let mut waiting = Waiting::default();
    loop {
        if waiting.0.is_empty() {
            let Ok(next) = lines.recv() else { return Ok(()) };
            waiting.add(next);
        }
        // Everything that came in meanwhile, to know what was cancelled.
        while waiting.0.len() < MAX_WAITING
            && let Ok(next) = lines.try_recv()
        {
            waiting.add(next);
        }
        let answer = match waiting.0.pop_front() {
            Some((Incoming::Message(line), _)) => protocol::handle(&line, &mut session, call),
            Some((Incoming::TooLong, _)) => Some(protocol::too_long()),
            None => None,
        };
        if let Some(mut answer) = answer {
            answer.push('\n');
            output.write_all(answer.as_bytes())?;
            output.flush()?;
        }
    }
}

/// Reads past the rest of a line without keeping it.
fn skip_line(input: &mut impl BufRead) -> io::Result<()> {
    loop {
        let part = input.fill_buf()?;
        let (used, done) = match part.iter().position(|b| *b == b'\n') {
            Some(at) => (at + 1, true),
            None => (part.len(), part.is_empty()),
        };
        input.consume(used);
        if done {
            return Ok(());
        }
    }
}

/// The connection to the app: made when first needed, and again after the app was restarted.
pub(super) struct Link {
    code: String,
    runtime: tokio::runtime::Runtime,
    pipe: Option<BufReader<NamedPipeClient>>,
    next: u64,
    limit: fn(&str) -> Duration,
}

impl Link {
    pub(super) fn new(code: &str) -> io::Result<Self> {
        let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
        Ok(Self { code: code.to_string(), runtime, pipe: None, next: 0, limit: protocol::time_limit })
    }

    /// Runs a tool in the app. Never fails: what went wrong is the answer.
    pub(super) fn call(&mut self, call: &ToolCall) -> ToolReply {
        if !auth::valid(&self.code) {
            return ToolReply::problem(NO_CODE);
        }
        self.next += 1;
        let request = WireRequest { id: self.next, tool: call.tool.clone(), args: call.args.clone() };
        // The app gives up first and says so; this is for an app that hangs.
        let wait = (self.limit)(&call.tool) + GRACE + Duration::from_secs(4);
        let looks = protocol::only_looks(&call.tool);
        let Self { runtime, pipe, code, .. } = self;
        runtime.block_on(async {
            for last in [false, true] {
                let kept = match pipe.take() {
                    Some(mut p) => still_open(&mut p).await.then_some(p),
                    None => None,
                };
                let mut open = match kept {
                    Some(p) => p,
                    None => match connect(code, &call.client).await {
                        Ok(p) => p,
                        Err(why) => return ToolReply::problem(why),
                    },
                };
                // Half a request is never carried out, so when it didn't get through it can go again.
                if write_line(open.get_mut(), &request).await.is_err() {
                    if last {
                        return ToolReply::problem(LOST);
                    }
                    continue;
                }
                if let Ok(Ok(Some(line))) = tokio::time::timeout(wait, read_line(&mut open, MAX_REPLY)).await
                    && let Ok(answer) = serde_json::from_str::<WireReply>(&line)
                    && answer.id == request.id
                {
                    *pipe = Some(open);
                    return answer.reply;
                }
                // It got through, but there's no answer: a change must not be made twice.
                return ToolReply::problem(if looks { LOST } else { NOT_SURE });
            }
            ToolReply::problem(LOST)
        })
    }
}

/// Whether the app still holds the other end. It never speaks out of turn, so anything to read
/// means the pipe has ended.
async fn still_open(pipe: &mut BufReader<NamedPipeClient>) -> bool {
    tokio::time::timeout(Duration::from_millis(5), pipe.fill_buf()).await.is_err()
}

async fn connect(code: &str, app: &str) -> Result<BufReader<NamedPipeClient>, &'static str> {
    let name = auth::pipe_name(code);
    let start = Instant::now();
    let pipe = loop {
        // By default a pipe opened this way doesn't let the other end act as this user.
        match ClientOptions::new().open(&name) {
            Ok(p) => break p,
            Err(e) if e.raw_os_error() == Some(ERROR_PIPE_BUSY) => {
                if start.elapsed() > BUSY_TIME {
                    return Err(BUSY);
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            Err(e) if e.raw_os_error() == Some(ERROR_ACCESS_DENIED) => return Err(NO_ACCESS),
            Err(_) => return Err(NOT_OPEN),
        }
    };
    let mut pipe = BufReader::new(pipe);
    match tokio::time::timeout(HELLO_TIME, greet(&mut pipe, code, app)).await {
        Ok(Some(())) => Ok(pipe),
        _ => Err(NOT_OPEN),
    }
}

/// Proves the code to the app, after the app has proven it.
async fn greet(pipe: &mut BufReader<NamedPipeClient>, code: &str, app: &str) -> Option<()> {
    let nonce = auth::random().ok()?;
    write_line(pipe.get_mut(), &Hello { v: PIPE_VERSION, app: app.to_string(), nonce: nonce.clone() }).await.ok()?;
    let line = read_line(pipe, MAX_HELLO).await.ok()??;
    let welcome: Welcome = serde_json::from_str(&line).ok()?;
    if !auth::valid(&welcome.nonce) || !auth::same(&welcome.proof, &auth::app_proof(code, &nonce, &welcome.nonce)) {
        return None;
    }
    let proof = auth::bridge_proof(code, &welcome.nonce, &nonce);
    write_line(pipe.get_mut(), &Proof { proof }).await.ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answers(out: Vec<u8>) -> Vec<Value> {
        String::from_utf8(out).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
    }

    fn talk(input: &[u8]) -> Vec<Value> {
        let mut out = Vec::new();
        let (send, lines) = sync_channel(MAX_WAITING);
        read(&mut io::BufReader::with_capacity(16, input), &send);
        drop(send);
        serve(&lines, &mut out, &mut |c| ToolReply { ok: true, text: format!("line 1\nline 2 {}", c.tool), image: None }).unwrap();
        answers(out)
    }

    #[test]
    fn calls_cancelled_while_they_wait_are_not_carried_out() {
        let call = |id: Value, tool: &str| serde_json::json!({ "jsonrpc": "2.0", "id": id, "method": "tools/call", "params": { "name": tool } }).to_string();
        let cancel = |id: Value| serde_json::json!({ "jsonrpc": "2.0", "method": "notifications/cancelled", "params": { "requestId": id } }).to_string();
        let (send, lines) = sync_channel(MAX_WAITING);
        let start = [
            call(1.into(), "apply_design"),
            call(2.into(), "set_colors"),
            // The same id as text is another request.
            call("2".into(), "get_theme"),
            call("a".into(), "set_look"),
            cancel("a".into()),
        ];
        read(&mut start.join("\n").as_bytes(), &send);
        // The rest comes in during the first call. That one can't be cancelled any more.
        let mut later = Some(send);
        let mut ran = Vec::new();
        let mut out = Vec::new();
        serve(&lines, &mut out, &mut |c| {
            if let Some(send) = later.take() {
                let rest = [cancel(1.into()), cancel(2.into()), cancel(99.into()), call(2.into(), "check_theme")];
                read(&mut rest.join("\n").as_bytes(), &send);
            }
            ran.push(c.tool);
            ToolReply { ok: true, text: String::new(), image: None }
        })
        .unwrap();
        // An id that is used again after its cancellation counts as a new request.
        assert_eq!(ran, ["apply_design", "get_theme", "check_theme"]);
        assert_eq!(answers(out).iter().map(|r| r["id"].clone()).collect::<Vec<_>>(), [Value::from(1), "2".into(), 2.into()]);
    }

    #[test]
    fn answers_line_by_line_until_the_input_ends() {
        let input = concat!(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}"#, "\r\n",
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, "\n\n",
            "nonsense\n",
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_theme"}}"#, "\n",
            // The last line has no line end.
            r#"{"jsonrpc":"2.0","id":3,"method":"ping"}"#,
        );
        let out = talk(input.as_bytes());
        assert_eq!(out.iter().map(|r| r["id"].clone()).collect::<Vec<_>>(), [Value::from(1), Value::Null, 2.into(), 3.into()]);
        assert_eq!(out[2]["result"]["content"][0]["text"], "line 1\nline 2 get_theme");
    }

    #[test]
    fn a_line_that_is_too_long_is_skipped() {
        let ping = "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"ping\"}";
        // The longest line that is still read, and one more character.
        let fits = format!("{ping}{}\n", " ".repeat(MAX_REQUEST - ping.len()));
        let long = format!("{ping}{}\n", " ".repeat(MAX_REQUEST - ping.len() + 1));
        let out = talk(format!("{fits}{long}{}\n{ping}\n", "x".repeat(MAX_REQUEST * 3)).as_bytes());
        assert_eq!(out.len(), 4);
        assert_eq!((&out[0]["id"], &out[3]["id"]), (&Value::from(3), &Value::from(3)));
        assert!(out[1]["error"]["message"].as_str().unwrap().contains("256 KB") && out[2]["error"].is_object());
    }

    #[test]
    fn says_what_to_do_when_it_cannot_connect() {
        let call = ToolCall { tool: "get_theme".into(), args: serde_json::json!({}), client: "Test".into() };
        assert_eq!(Link::new("").unwrap().call(&call), ToolReply::problem(NO_CODE));
        let code = auth::random().unwrap();
        assert_eq!(Link::new(&code).unwrap().call(&call), ToolReply::problem(NOT_OPEN));
    }
}
