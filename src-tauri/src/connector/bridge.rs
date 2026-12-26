// What an AI app starts (the exe with the word "mcp"): reads MCP messages from stdin and writes the
// answers to stdout, one at a time, until stdin closes. No window and no app data; it knows only
// the code from its environment. It connects to the app at the first tool call, so the app doesn't
// show "AI connected" just because an AI app is running.

use super::auth::{self, Hello, PIPE_VERSION, Proof, Welcome};
use super::protocol::{self, Session, ToolCall, ToolReply, WireReply, WireRequest};
use super::{CODE_VAR, GRACE, HELLO_TIME, MAX_HELLO, MAX_REPLY, MAX_REQUEST, read_line, write_line};
use std::io::{self, BufRead, Read, Write};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

const ERROR_ACCESS_DENIED: i32 = 5;
const ERROR_PIPE_BUSY: i32 = 231;
/// How long to wait for a free place when other AI apps have them all.
const BUSY_TIME: Duration = Duration::from_secs(2);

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
    let _ = serve(&mut io::stdin().lock(), &mut io::stdout().lock(), &mut |c| link.call(&c));
}

/// Answers messages until the input ends or the output is gone.
fn serve(input: &mut impl BufRead, output: &mut impl Write, call: &mut dyn FnMut(ToolCall) -> ToolReply) -> io::Result<()> {
    let mut session = Session::default();
    let mut line = Vec::new();
    loop {
        line.clear();
        if input.by_ref().take(MAX_REQUEST as u64 + 1).read_until(b'\n', &mut line)? == 0 {
            return Ok(());
        }
        let answer = if line.len() > MAX_REQUEST && !line.ends_with(b"\n") {
            skip_line(input)?;
            Some(protocol::too_long())
        } else if line.trim_ascii().is_empty() {
            None
        } else {
            protocol::handle(&line, &mut session, call)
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
    use serde_json::Value;

    fn talk(input: &[u8]) -> Vec<Value> {
        let mut out = Vec::new();
        serve(&mut io::BufReader::with_capacity(16, input), &mut out, &mut |c| ToolReply { ok: true, text: format!("line 1\nline 2 {}", c.tool), image: None }).unwrap();
        String::from_utf8(out).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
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
