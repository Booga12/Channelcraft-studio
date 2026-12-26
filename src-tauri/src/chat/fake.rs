// A stand-in AI service on this PC for the tests: it remembers what it was sent and answers by script.

use serde_json::Value;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// A request as it came in.
#[derive(Clone, Debug)]
pub struct Seen {
    /// Like "POST /v1/messages".
    pub what: String,
    /// The header lines, in small letters up to the colon.
    pub head: String,
    pub body: Value,
}

pub enum Do {
    Send(Vec<u8>),
    Wait(Duration),
    /// Say nothing more, until the app closes the connection.
    Hang,
}

pub struct Fake {
    pub url: String,
    pub port: u16,
    seen: Arc<Mutex<Vec<Seen>>>,
    left: Arc<Mutex<Vec<Instant>>>,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for Fake {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub fn head(status: u16, headers: &str) -> Vec<u8> {
    format!("HTTP/1.1 {status} X\r\nconnection: close\r\n{headers}\r\n").into_bytes()
}

pub fn answer(status: u16, headers: &str, body: impl AsRef<[u8]>) -> Vec<Do> {
    vec![Do::Send([&head(status, headers), body.as_ref()].concat())]
}

pub fn json(v: Value) -> Vec<Do> {
    answer(200, "content-type: application/json\r\n", v.to_string())
}

pub fn events(text: &str) -> Vec<Do> {
    answer(200, "content-type: text/event-stream\r\n", text)
}

impl Fake {
    pub async fn new(script: impl Fn(&Seen) -> Vec<Do> + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (seen, left) = (Arc::new(Mutex::new(Vec::new())), Arc::new(Mutex::new(Vec::new())));
        let (script, s, l) = (Arc::new(script), seen.clone(), left.clone());
        let task = tokio::spawn(async move {
            while let Ok((c, _)) = listener.accept().await {
                tokio::spawn(serve(c, script.clone(), s.clone(), l.clone()));
            }
        });
        Self { url: format!("http://127.0.0.1:{port}"), port, seen, left, task }
    }

    pub fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }

    pub fn asked(&self) -> Vec<String> {
        self.seen().into_iter().map(|s| s.what).collect()
    }

    /// When the app closed a connection that was left hanging.
    pub fn left(&self) -> Option<Instant> {
        self.left.lock().unwrap().last().copied()
    }
}

async fn serve(mut c: TcpStream, script: Arc<impl Fn(&Seen) -> Vec<Do>>, seen: Arc<Mutex<Vec<Seen>>>, left: Arc<Mutex<Vec<Instant>>>) {
    let (mut all, mut buf) = (Vec::new(), [0u8; 4096]);
    let (head, rest) = loop {
        match c.read(&mut buf).await {
            Ok(n) if n > 0 => all.extend_from_slice(&buf[..n]),
            _ => return,
        }
        if let Some(i) = all.windows(4).position(|w| w == b"\r\n\r\n") {
            break (String::from_utf8(all[..i].to_vec()).unwrap(), i + 4);
        }
    };
    let (first, lines) = head.split_once("\r\n").unwrap_or((&head, ""));
    let lines: Vec<String> = lines.split("\r\n").filter_map(|l| l.split_once(':')).map(|(k, v)| format!("{}:{v}", k.to_lowercase())).collect();
    let length: usize = lines.iter().find_map(|l| l.strip_prefix("content-length:")).map_or(0, |v| v.trim().parse().unwrap());
    while all.len() < rest + length {
        match c.read(&mut buf).await {
            Ok(n) if n > 0 => all.extend_from_slice(&buf[..n]),
            _ => return,
        }
    }
    let one = Seen { what: first.trim_end_matches(" HTTP/1.1").into(), head: lines.join("\n"), body: serde_json::from_slice(&all[rest..]).unwrap_or(Value::Null) };
    seen.lock().unwrap().push(one.clone());
    for step in script(&one) {
        match step {
            Do::Send(b) => {
                if c.write_all(&b).await.is_err() {
                    return;
                }
                let _ = c.flush().await;
            }
            Do::Wait(t) => tokio::time::sleep(t).await,
            Do::Hang => {
                while c.read(&mut buf).await.is_ok_and(|n| n > 0) {}
                left.lock().unwrap().push(Instant::now());
                return;
            }
        }
    }
    let _ = c.shutdown().await;
    // Windows drops what wasn't read yet when a connection is closed too soon.
    let _ = tokio::time::timeout(Duration::from_secs(1), c.read(&mut buf)).await;
}
