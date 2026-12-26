// Starts the built program the way an AI app does (with the word "mcp") and talks to it over
// stdin and stdout, with the app itself closed. The rest of the connector is tested in
// src/connector.

use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

const META: &str = "io.modelcontextprotocol";

/// Stops the program when a check fails.
struct Program(Child);

impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn the_program_answers_an_ai_app_and_stops_with_it() {
    let child = Command::new(env!("CARGO_BIN_EXE_channelcraft-studio"))
        .arg("mcp")
        // A code no app is listening for, so a running app is left alone.
        .env("CHANNELCRAFT_AI_CODE", "0123456789abcdef".repeat(4))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut program = Program(child);
    let mut to = program.0.stdin.take().unwrap();
    let from = BufReader::new(program.0.stdout.take().unwrap());
    let (send, lines) = mpsc::channel();
    std::thread::spawn(move || {
        for line in from.lines().map_while(Result::ok) {
            if send.send(line).is_err() {
                return;
            }
        }
    });
    let mut ask = |id: u32, method: &str, params: Value| -> Value {
        writeln!(to, "{}", json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).unwrap();
        to.flush().unwrap();
        let line = lines.recv_timeout(Duration::from_secs(20)).expect("an answer in time");
        let answer: Value = serde_json::from_str(&line).expect("only MCP on stdout");
        assert_eq!(answer["id"], id);
        answer["result"].clone()
    };
    let meta = json!({ format!("{META}/protocolVersion"): "2026-07-28", format!("{META}/clientCapabilities"): {} });

    let r = ask(1, "initialize", json!({ "protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } }));
    assert_eq!(r["protocolVersion"], "2025-11-25");
    assert_eq!(r["serverInfo"]["version"], env!("CARGO_PKG_VERSION"));
    let r = ask(2, "server/discover", json!({ "_meta": meta }));
    assert_eq!(r["supportedVersions"], json!(["2026-07-28"]));
    let old = ask(3, "tools/list", json!({}));
    let new = ask(4, "tools/list", json!({ "_meta": meta }));
    assert!(old["tools"].as_array().is_some_and(|t| t.iter().any(|t| t["name"] == "get_theme")));
    assert_eq!(old["tools"], new["tools"]);
    let r = ask(5, "tools/call", json!({ "name": "get_theme", "arguments": {} }));
    assert_eq!(r["isError"], true);
    assert!(r["content"][0]["text"].as_str().unwrap().contains("isn't open"));

    drop(to);
    let start = Instant::now();
    let status = loop {
        if let Some(s) = program.0.try_wait().unwrap() {
            break s;
        }
        assert!(start.elapsed() < Duration::from_secs(10), "the program goes on after stdin closed");
        std::thread::sleep(Duration::from_millis(20));
    };
    assert!(status.success());
    assert!(lines.recv_timeout(Duration::from_secs(5)).is_err(), "nothing more on stdout");
}
