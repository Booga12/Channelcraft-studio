// The AI connector (#86): lets an AI app on this PC (Claude Desktop, Claude Code, LM Studio) look at
// and change the open theme while the user watches. The AI app starts this same exe with the word
// "mcp" (bridge.rs); that speaks MCP over stdin/stdout (protocol.rs) and passes tool calls to the
// running app through a private named pipe (server.rs), where both sides first prove they know the
// code from the user's setup (auth.rs). The app's page does the actual work.
//
// Release builds stop the whole program on a panic, so nothing here may unwrap outside input.

mod auth;
pub mod bridge;
mod protocol;
pub mod server;

use protocol::{ToolReply, WireReply};
use serde::Serialize;
use std::ffi::OsString;
use std::io;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};

/// Longest request line, from an AI app or through the pipe.
const MAX_REQUEST: usize = 256 * 1024;
/// Longest reply line through the pipe (a picture of a screen fits easily).
const MAX_REPLY: usize = 1024 * 1024;
/// Longest line while both sides prove the code.
const MAX_HELLO: usize = 4 * 1024;
const HELLO_TIME: Duration = Duration::from_secs(3);
/// How long the other side may take to read what it's sent.
const WRITE_TIME: Duration = Duration::from_secs(10);
/// Extra time for an answer that is just on its way when the time is up.
const GRACE: Duration = Duration::from_secs(1);

/// The first argument that starts the bridge instead of the app. A plain word: PowerShell and
/// "claude mcp add" trip over leading dashes.
const WORD: &str = "mcp";
/// The environment variable the setup gives the code in.
const CODE_VAR: &str = "CHANNELCRAFT_AI_CODE";
/// The name the AI apps know this connector by.
const SERVER_NAME: &str = "channelcraft";

/// Whether an AI app started this exe (its arguments, the exe itself first).
pub fn wants_bridge(mut args: impl Iterator<Item = OsString>) -> bool {
    args.nth(1).is_some_and(|a| a == WORD)
}

/// One line without its line end; None at the end of the stream. A longer line than `max`, or one
/// cut off halfway, is an error.
async fn read_line<R: AsyncRead + Unpin>(from: &mut BufReader<R>, max: usize) -> io::Result<Option<String>> {
    let mut line = Vec::new();
    loop {
        let part = from.fill_buf().await?;
        if part.is_empty() {
            return if line.is_empty() { Ok(None) } else { Err(io::ErrorKind::UnexpectedEof.into()) };
        }
        let end = part.iter().position(|b| *b == b'\n');
        let take = end.unwrap_or(part.len());
        if line.len() + take > max {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "line too long"));
        }
        line.extend_from_slice(&part[..take]);
        from.consume(end.map_or(take, |e| e + 1));
        if end.is_some() {
            return String::from_utf8(line).map(Some).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e));
        }
    }
}

/// Writes one value as a line of JSON, giving up when the other side doesn't read it.
async fn write_line<W: AsyncWrite + Unpin>(to: &mut W, value: &impl Serialize) -> io::Result<()> {
    let mut line = serde_json::to_vec(value)?;
    line.push(b'\n');
    tokio::time::timeout(WRITE_TIME, async {
        to.write_all(&line).await?;
        to.flush().await
    })
    .await
    .unwrap_or_else(|_| Err(io::ErrorKind::TimedOut.into()))
}

/// A reply that is sure to fit in one line of the pipe: a picture that is too big is left out.
fn fitting(id: u64, reply: ToolReply) -> WireReply {
    let fits = |r: &WireReply| serde_json::to_vec(r).is_ok_and(|v| v.len() < MAX_REPLY);
    let mut out = WireReply { id, reply };
    if !fits(&out) && out.reply.image.take().is_some() {
        out.reply.text.push_str("\nThe picture was too big to send.");
    }
    if !fits(&out) {
        out.reply = ToolReply::problem("The answer was too big to send. Ask for less at once.");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::protocol::Picture;
    use super::*;

    fn args(list: &[&str]) -> std::vec::IntoIter<OsString> {
        list.iter().map(OsString::from).collect::<Vec<_>>().into_iter()
    }

    #[test]
    fn only_the_plain_word_starts_the_bridge() {
        assert!(wants_bridge(args(&["app.exe", "mcp"])));
        assert!(!wants_bridge(args(&["app.exe"])));
        assert!(!wants_bridge(args(&["app.exe", "--mcp"])));
        assert!(!wants_bridge(args(&["app.exe", "x", "mcp"])));
        assert!(!wants_bridge(args(&["mcp"])));
        assert!(!wants_bridge(args(&[])));
    }

    #[tokio::test]
    async fn reads_lines_up_to_the_limit() {
        let mut r = BufReader::with_capacity(3, &b"hello\n\nabcdef\n"[..]);
        assert_eq!(read_line(&mut r, 5).await.unwrap().as_deref(), Some("hello"));
        assert_eq!(read_line(&mut r, 5).await.unwrap().as_deref(), Some(""));
        assert!(read_line(&mut r, 5).await.is_err());
        let mut r = BufReader::new(&b"cut off"[..]);
        assert!(read_line(&mut r, 50).await.is_err());
        let mut r = BufReader::new(&b"\xff\xfe\n"[..]);
        assert!(read_line(&mut r, 50).await.is_err());
        let mut r = BufReader::new(&b""[..]);
        assert!(read_line(&mut r, 50).await.unwrap().is_none());
    }

    #[test]
    fn replies_that_are_too_big_are_made_to_fit() {
        let big = "x".repeat(MAX_REPLY);
        let image = Some(Picture { data: big.clone(), mime: "image/png".into() });
        let r = fitting(1, ToolReply { ok: true, text: "A screen.".into(), image }).reply;
        assert!(r.ok && r.image.is_none() && r.text.starts_with("A screen.") && r.text.contains("too big"));
        assert!(!fitting(1, ToolReply { ok: true, text: big, image: None }).reply.ok);
    }
}
