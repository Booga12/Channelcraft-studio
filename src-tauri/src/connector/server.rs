// The app's side of the AI connector: the named pipe the bridges connect to, the settings, and the
// commands and events that link it to the page. A tool call becomes an "ai:request" event for the
// app window, which does the work and answers with the ai_reply command. The time limit is kept
// here, so an AI app gets an answer even when the page hangs.

use super::auth::{self, Hello, PIPE_VERSION, Proof, Welcome};
use super::protocol::{self, Picture, ToolReply, WireRequest};
use super::{CODE_VAR, GRACE, HELLO_TIME, MAX_HELLO, MAX_REQUEST, SERVER_NAME, WORD, fitting, read_line, write_line};
use crate::commands::CmdResult;
use crate::storage::write_atomic;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::io::BufReader;
use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};
use tokio::sync::{oneshot, watch};
use tokio::task::{JoinHandle, JoinSet};

const MAX_CLIENTS: usize = 4;
/// Changes per second, all AI apps together.
const MAX_CHANGES: usize = 10;
const ERROR_ACCESS_DENIED: i32 = 5;
/// How often to try again while another window has the pipe, and how often the window that has it
/// looks whether another one changed the settings.
const RETRY: Duration = Duration::from_secs(3);

const TAKEN: &str = "Another ChannelCraft Studio window is using the AI connector. Close that window to use AI here.";
const STARTING: &str = "ChannelCraft Studio is still starting. Try again in a few seconds.";
const CLOSING: &str = "ChannelCraft Studio is closing this connection, so nothing was changed.";
const LATE: &str = "ChannelCraft Studio didn't answer in time. Look at the theme before you try again.";
const TOO_FAST: &str = "Too many changes at once, so this one wasn't made. Wait a second and try again.";

/// connector.json in the app's local data folder.
#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    enabled: bool,
    code: String,
}

fn load(file: &Path) -> CmdResult<Settings> {
    let text = match std::fs::read(file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Settings::default()),
        Err(e) => return Err(e.to_string()),
    };
    // A damaged file counts as switched off, without a code.
    let s: Settings = serde_json::from_slice(&text).unwrap_or_default();
    Ok(if auth::valid(&s.code) { s } else { Settings::default() })
}

fn save(file: &Path, s: &Settings) -> CmdResult<()> {
    write_atomic(file, &serde_json::to_vec_pretty(s).map_err(|e| e.to_string())?)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AiClient {
    id: u64,
    name: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AiStatus {
    enabled: bool,
    clients: Vec<AiClient>,
    problem: Option<String>,
}

/// What the page gets for a tool call.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequest {
    id: u64,
    tool: String,
    args: Value,
    /// In milliseconds since 1970. After this the page must not change anything any more.
    expires_at: u64,
    client: String,
}

/// What the page answers.
#[derive(Deserialize)]
pub struct AiReply {
    text: String,
    #[serde(default)]
    image: Option<Picture>,
}

/// The app window, or a stand-in in the tests.
trait Page: Send + Sync {
    /// Hands over a tool call; false when that wasn't possible.
    fn request(&self, r: &AiRequest) -> bool;
    fn status(&self, s: &AiStatus);
}

impl Page for AppHandle {
    fn request(&self, r: &AiRequest) -> bool {
        self.emit_to("main", "ai:request", r).is_ok()
    }
    fn status(&self, s: &AiStatus) {
        let _ = self.emit_to("main", "ai:status", s);
    }
}

#[derive(Default)]
struct Now {
    /// The page listens for requests.
    ready: bool,
    enabled: bool,
    /// Being switched off or getting a new code: nothing new may start.
    closing: bool,
    /// The code this window's pipe works with.
    code: String,
    problem: Option<String>,
    clients: BTreeMap<u64, String>,
    pending: HashMap<u64, oneshot::Sender<ToolReply>>,
    next: u64,
    /// When the last changes were asked for.
    changes: VecDeque<Instant>,
}

struct Running {
    stop: watch::Sender<bool>,
    task: JoinHandle<()>,
}

pub struct Hub {
    now: Mutex<Now>,
    /// Held while telling the page the status, so it always hears the newest last.
    telling: Mutex<()>,
    /// Held while switching on or off, so that happens one at a time.
    control: tokio::sync::Mutex<Option<Running>>,
    /// The page and the settings file, known once the app has started.
    place: OnceLock<(Box<dyn Page>, PathBuf)>,
    limit: fn(&str) -> Duration,
    retry: Duration,
}

/// Keeps a lock usable whatever happened to its last holder.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Resolves when the pipe has to close.
async fn stopped(stop: &mut watch::Receiver<bool>) {
    let _ = stop.wait_for(|s| *s).await;
}

/// One end of the pipe for the next AI app. The first one claims the name: it fails when another
/// program (or window) already has it. Windows' default rules let only this user, administrators
/// and the system write to it.
fn open(code: &str, first: bool) -> std::io::Result<NamedPipeServer> {
    ServerOptions::new().first_pipe_instance(first).reject_remote_clients(true).max_instances(MAX_CLIENTS).create(auth::pipe_name(code))
}

impl Default for Hub {
    fn default() -> Self {
        Self {
            now: Mutex::default(),
            telling: Mutex::default(),
            control: tokio::sync::Mutex::default(),
            place: OnceLock::new(),
            limit: protocol::time_limit,
            retry: RETRY,
        }
    }
}

impl Hub {
    fn status(&self) -> AiStatus {
        let now = lock(&self.now);
        AiStatus {
            enabled: now.enabled,
            clients: now.clients.iter().map(|(id, name)| AiClient { id: *id, name: name.clone() }).collect(),
            problem: now.problem.clone(),
        }
    }

    /// Tells the page the status, and returns it.
    fn tell(&self) -> AiStatus {
        let _one = lock(&self.telling);
        let status = self.status();
        if let Some((page, _)) = self.place.get() {
            page.status(&status);
        }
        status
    }

    fn file(&self) -> CmdResult<&Path> {
        self.place.get().map(|(_, f)| f.as_path()).ok_or_else(|| "The app is still starting".into())
    }

    fn load(&self) -> CmdResult<Settings> {
        load(self.file()?)
    }

    fn set_problem(&self, problem: Option<String>) {
        lock(&self.now).problem = problem;
    }

    fn set_closing(&self, closing: bool) {
        lock(&self.now).closing = closing;
    }

    /// Switches the connector on at startup when it was on.
    async fn start_saved(self: &Arc<Self>) {
        let mut control = self.control.lock().await;
        // The page may have been quicker with its switch.
        if control.is_some() {
            return;
        }
        match self.load() {
            Ok(s) if s.enabled => self.start(&mut control, s.code).await,
            Ok(_) => return,
            Err(e) => self.set_problem(Some(format!("The AI connector settings couldn't be read: {e}"))),
        }
        self.tell();
    }

    async fn set_enabled(self: &Arc<Self>, on: bool) -> AiStatus {
        let mut control = self.control.lock().await;
        self.set_closing(!on);
        // Saved first: another window that waits for the pipe looks there whether it may have it.
        let saved = self.load().and_then(|old| {
            let mut s = Settings { enabled: on, ..old.clone() };
            if on && s.code.is_empty() {
                s.code = auth::random()?;
            }
            if s != old {
                save(self.file()?, &s)?;
            }
            Ok(s)
        });
        match saved {
            Ok(s) if on => {
                let works = {
                    let now = lock(&self.now);
                    now.enabled && now.problem.is_none() && now.code == s.code
                };
                if !works {
                    self.stop(&mut control).await;
                    self.start(&mut control, s.code).await;
                }
            }
            Err(e) if on => self.set_problem(Some(format!("The AI connector settings couldn't be saved: {e}"))),
            saved => {
                self.stop(&mut control).await;
                self.set_problem(saved.err().map(|e| format!("The AI connector is off, but this couldn't be saved, so it may be on again next time: {e}")));
            }
        }
        self.set_closing(false);
        self.tell()
    }

    /// A new code: the old setups stop working, and who is connected is cut off.
    async fn new_code(self: &Arc<Self>) -> AiStatus {
        let mut control = self.control.lock().await;
        let on = lock(&self.now).enabled;
        self.set_closing(true);
        let saved = self.load().and_then(|old| {
            let s = Settings { code: auth::random()?, ..old };
            save(self.file()?, &s)?;
            Ok(s)
        });
        match saved {
            Ok(s) if on => {
                self.stop(&mut control).await;
                self.start(&mut control, s.code).await;
            }
            Ok(_) => self.set_problem(None),
            Err(e) => self.set_problem(Some(format!("The new code couldn't be saved, so the old one still works: {e}"))),
        }
        self.set_closing(false);
        self.tell()
    }

    /// The code to put in a setup; makes one when there is none yet.
    async fn code(&self) -> CmdResult<String> {
        let _control = self.control.lock().await;
        {
            let now = lock(&self.now);
            if now.enabled && now.problem.is_none() && auth::valid(&now.code) {
                return Ok(now.code.clone());
            }
        }
        let mut s = self.load()?;
        if s.code.is_empty() {
            s.code = auth::random()?;
            save(self.file()?, &s)?;
        }
        Ok(s.code)
    }

    async fn start(self: &Arc<Self>, control: &mut Option<Running>, code: String) {
        let mut first = open(&code, true);
        // A pipe that was closed just now can take a moment to go.
        for _ in 0..10 {
            if !matches!(&first, Err(e) if e.raw_os_error() == Some(ERROR_ACCESS_DENIED)) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
            first = open(&code, true);
        }
        {
            let mut now = lock(&self.now);
            now.enabled = true;
            now.code = code;
            now.problem = first.as_ref().err().map(|e| match e.raw_os_error() {
                Some(ERROR_ACCESS_DENIED) => TAKEN.to_string(),
                _ => format!("The AI connector couldn't start: {e}"),
            });
        }
        let (stop, stopping) = watch::channel(false);
        let task = tokio::spawn(self.clone().serve(first.ok(), stopping));
        *control = Some(Running { stop, task });
    }

    /// Closes the pipe and every connection, and waits until they are closed.
    async fn stop(&self, control: &mut Option<Running>) {
        if let Some(running) = control.take() {
            let _ = running.stop.send(true);
            let _ = running.task.await;
        }
        let mut now = lock(&self.now);
        now.enabled = false;
        now.problem = None;
        now.clients.clear();
        now.pending.clear();
    }

    async fn serve(self: Arc<Self>, mut first: Option<NamedPipeServer>, mut stop: watch::Receiver<bool>) {
        loop {
            let pipe = match first.take() {
                Some(p) => p,
                None => tokio::select! {
                    biased;
                    _ = stopped(&mut stop) => return,
                    p = self.wait_for_pipe() => match p { Some(p) => p, None => return },
                },
            };
            self.serve_pipe(pipe, &mut stop).await;
            tokio::select! {
                biased;
                _ = stopped(&mut stop) => return,
                on = self.give_way() => if !on { return },
            }
        }
    }

    /// Lets AI apps in until the pipe has to close, or another window switched the connector off
    /// or made a new code. Every connection is closed at the end.
    async fn serve_pipe(self: &Arc<Self>, mut pipe: NamedPipeServer, stop: &mut watch::Receiver<bool>) {
        let code = lock(&self.now).code.clone();
        let mut open_ones = JoinSet::new();
        // Made once, so AI apps that come and go don't start its wait again.
        let mut changed = pin!(self.changed_elsewhere(&code));
        loop {
            tokio::select! {
                biased;
                _ = stopped(stop) => break,
                _ = &mut changed => break,
                Some(_) = open_ones.join_next() => {}
                joined = pipe.connect() => {
                    if joined.is_err() {
                        // It left before it was let in.
                        let _ = pipe.disconnect();
                        tokio::time::sleep(Duration::from_millis(50)).await;
                        continue;
                    }
                    // Served first: the last place is only free for a next one when somebody leaves.
                    open_ones.spawn(self.clone().connection(pipe, code.clone()));
                    pipe = tokio::select! {
                        biased;
                        _ = stopped(stop) => break,
                        _ = &mut changed => break,
                        p = next_pipe(&code) => p,
                    };
                }
            }
        }
        open_ones.shutdown().await;
    }

    /// Resolves when the settings no longer say that the connector is on with this code.
    async fn changed_elsewhere(&self, code: &str) {
        loop {
            tokio::time::sleep(self.retry).await;
            // Settings that can't be read now say nothing.
            if self.load().is_ok_and(|s| !s.enabled || s.code != code) {
                return;
            }
        }
    }

    /// After the settings changed elsewhere: off here too, or waiting for the pipe with the new
    /// code, which the other window has by then. Gives whether the connector is still on.
    async fn give_way(&self) -> bool {
        let _control = self.control.lock().await;
        let on = self.load().map_or(true, |s| s.enabled);
        {
            let mut now = lock(&self.now);
            now.enabled = on;
            now.problem = on.then(|| TAKEN.to_string());
        }
        self.tell();
        on
    }

    /// Waits until the other window lets go of the pipe. None when the connector was switched off
    /// there meanwhile: that counts for this window too, or a Disconnect would only move the AI
    /// app to the other window.
    async fn wait_for_pipe(self: &Arc<Self>) -> Option<NamedPipeServer> {
        loop {
            tokio::time::sleep(self.retry).await;
            let _control = self.control.lock().await;
            let Ok(s) = self.load() else { continue };
            if !s.enabled {
                {
                    let mut now = lock(&self.now);
                    now.enabled = false;
                    now.problem = None;
                }
                self.tell();
                return None;
            }
            if let Ok(pipe) = open(&s.code, true) {
                {
                    let mut now = lock(&self.now);
                    now.code = s.code;
                    now.problem = None;
                }
                self.tell();
                return Some(pipe);
            }
        }
    }

    /// Serves one AI app until it leaves.
    async fn connection(self: Arc<Self>, pipe: NamedPipeServer, code: String) {
        let mut pipe = BufReader::new(pipe);
        let Ok(Some(name)) = tokio::time::timeout(HELLO_TIME, greet(&mut pipe, &code)).await else { return };
        let client = Joined::new(self, name);
        while let Ok(Some(line)) = read_line(&mut pipe, MAX_REQUEST * 2).await {
            let Ok(request) = serde_json::from_str::<WireRequest>(&line) else { return };
            let id = request.id;
            let reply = client.hub.run_tool(request, &client.name).await;
            if write_line(pipe.get_mut(), &fitting(id, reply)).await.is_err() {
                return;
            }
        }
    }

    async fn run_tool(&self, request: WireRequest, client: &str) -> ToolReply {
        let WireRequest { tool, args, .. } = request;
        if !protocol::is_tool(&tool) || !args.is_object() {
            return ToolReply::problem("ChannelCraft Studio doesn't know this tool.");
        }
        let Some((page, _)) = self.place.get() else { return ToolReply::problem(STARTING) };
        let (send, answer) = oneshot::channel();
        let id = {
            let mut now = lock(&self.now);
            if !now.ready {
                return ToolReply::problem(STARTING);
            }
            if now.closing {
                return ToolReply::problem(CLOSING);
            }
            if !protocol::only_looks(&tool) {
                let time = Instant::now();
                while now.changes.front().is_some_and(|t| time.duration_since(*t) >= Duration::from_secs(1)) {
                    now.changes.pop_front();
                }
                if now.changes.len() >= MAX_CHANGES {
                    return ToolReply::problem(TOO_FAST);
                }
                now.changes.push_back(time);
            }
            now.next += 1;
            let id = now.next;
            now.pending.insert(id, send);
            id
        };
        // Forgets the request in every case: answered, too late, or the connection cut off.
        let _asked = Asked { hub: self, id };
        let limit = (self.limit)(&tool);
        let expires = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default() + limit;
        let expires_at = u64::try_from(expires.as_millis()).unwrap_or(u64::MAX);
        if !page.request(&AiRequest { id, tool, args, expires_at, client: client.to_string() }) {
            return ToolReply::problem("ChannelCraft Studio's window didn't take the request. Try again.");
        }
        match tokio::time::timeout(limit + GRACE, answer).await {
            Ok(Ok(reply)) => reply,
            _ => ToolReply::problem(LATE),
        }
    }

    /// The page's answer. One for a request that is unknown or over is ignored.
    fn reply(&self, id: u64, ok: bool, result: AiReply) {
        let image = result.image.filter(|p| matches!(p.mime.as_str(), "image/png" | "image/jpeg" | "image/webp"));
        let waiting = lock(&self.now).pending.remove(&id);
        if let Some(send) = waiting {
            let _ = send.send(ToolReply { ok, text: result.text, image });
        }
    }
}

/// The pipe's next free end. With every place taken, waits for one.
async fn next_pipe(code: &str) -> NamedPipeServer {
    loop {
        match open(code, false) {
            Ok(p) => return p,
            Err(_) => tokio::time::sleep(Duration::from_millis(100)).await,
        }
    }
}

/// Checks that a new connection knows the code, after proving that the app does. Gives the AI
/// app's name.
async fn greet(pipe: &mut BufReader<NamedPipeServer>, code: &str) -> Option<String> {
    let hello: Hello = serde_json::from_str(&read_line(pipe, MAX_HELLO).await.ok()??).ok()?;
    if hello.v != PIPE_VERSION || !auth::valid(&hello.nonce) {
        return None;
    }
    let nonce = auth::random().ok()?;
    let proof = auth::app_proof(code, &hello.nonce, &nonce);
    write_line(pipe.get_mut(), &Welcome { nonce: nonce.clone(), proof }).await.ok()?;
    let answer: Proof = serde_json::from_str(&read_line(pipe, MAX_HELLO).await.ok()??).ok()?;
    if !auth::same(&answer.proof, &auth::bridge_proof(code, &nonce, &hello.nonce)) {
        return None;
    }
    let name = protocol::clean_name(&hello.app);
    Some(if name.is_empty() { "AI app".into() } else { name })
}

/// An AI app in the list of connected ones, for as long as this lives.
struct Joined {
    hub: Arc<Hub>,
    id: u64,
    name: String,
}

impl Joined {
    fn new(hub: Arc<Hub>, name: String) -> Self {
        let id = {
            let mut now = lock(&hub.now);
            now.next += 1;
            let id = now.next;
            now.clients.insert(id, name.clone());
            id
        };
        hub.tell();
        Self { hub, id, name }
    }
}

impl Drop for Joined {
    fn drop(&mut self) {
        lock(&self.hub.now).clients.remove(&self.id);
        self.hub.tell();
    }
}

/// A request the page is working on.
struct Asked<'a> {
    hub: &'a Hub,
    id: u64,
}

impl Drop for Asked<'_> {
    fn drop(&mut self) {
        lock(&self.hub.now).pending.remove(&self.id);
    }
}

/// The text to paste into an AI app.
fn setup_text(kind: &str, exe: &str, code: &str) -> CmdResult<String> {
    match kind {
        "claude-desktop" | "lm-studio" => {
            let servers = json!({ "mcpServers": { SERVER_NAME: { "command": exe, "args": [WORD], "env": { CODE_VAR: code } } } });
            serde_json::to_string_pretty(&servers).map_err(|e| e.to_string())
        }
        // Without the usual "--" before the program: Windows PowerShell drops it. "--transport"
        // must stand between "--env" and the name, or the name is read as another variable.
        // Claude Code keeps an old entry when one is added again, so that goes first. On a line of
        // its own: no sign to join the two works in every Windows terminal.
        "claude-code" => Ok(format!("claude mcp remove {SERVER_NAME} --scope user\nclaude mcp add --scope user --env {CODE_VAR}={code} --transport stdio {SERVER_NAME} \"{exe}\" {WORD}")),
        _ => Err(format!("Unknown AI app: {kind}")),
    }
}

/// Switches the connector on when it was on last time. Called once, when the app starts.
pub fn start(app: &AppHandle) {
    let hub = app.state::<Arc<Hub>>().inner().clone();
    let Ok(dir) = app.path().app_local_data_dir() else {
        hub.set_problem(Some("No local app data folder".into()));
        return;
    };
    if hub.place.set((Box::new(app.clone()), dir.join("connector.json"))).is_ok() {
        tauri::async_runtime::spawn(async move { hub.start_saved().await });
    }
}

/// The connector is for the app window only, not for the splash. (The chat panel uses this too.)
pub(crate) fn only_main(window: &WebviewWindow) -> CmdResult<()> {
    if window.label() == "main" { Ok(()) } else { Err("Only the app window can do this".into()) }
}

#[tauri::command]
pub fn ai_status(window: WebviewWindow, hub: State<Arc<Hub>>) -> CmdResult<AiStatus> {
    only_main(&window)?;
    Ok(hub.status())
}

#[tauri::command]
pub async fn ai_set_enabled(window: WebviewWindow, hub: State<'_, Arc<Hub>>, enabled: bool) -> CmdResult<AiStatus> {
    only_main(&window)?;
    Ok(hub.set_enabled(enabled).await)
}

#[tauri::command]
pub async fn ai_new_code(window: WebviewWindow, hub: State<'_, Arc<Hub>>) -> CmdResult<AiStatus> {
    only_main(&window)?;
    Ok(hub.new_code().await)
}

/// The setup for "claude-desktop", "claude-code" or "lm-studio", ready to paste.
#[tauri::command]
pub async fn ai_setup(window: WebviewWindow, hub: State<'_, Arc<Hub>>, kind: String) -> CmdResult<String> {
    only_main(&window)?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = exe.to_str().ok_or("The app's folder has a name that can't be put in a setup")?;
    setup_text(&kind, exe, &hub.code().await?)
}

/// The page listens for "ai:request" now.
#[tauri::command]
pub fn ai_ready(window: WebviewWindow, hub: State<Arc<Hub>>) -> CmdResult<()> {
    only_main(&window)?;
    lock(&hub.now).ready = true;
    Ok(())
}

#[tauri::command]
pub fn ai_reply(window: WebviewWindow, hub: State<Arc<Hub>>, id: u64, ok: bool, result: AiReply) -> CmdResult<()> {
    only_main(&window)?;
    hub.reply(id, ok, result);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::bridge::Link;
    use super::super::protocol::ToolCall;
    use super::*;
    use std::sync::Weak;
    use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

    /// Stands in for the app window: keeps what it was told, and answers unless the tool is
    /// check_theme (which it only notes).
    struct Fake {
        hub: Weak<Hub>,
        seen: Arc<Mutex<(Vec<AiStatus>, Vec<AiRequest>)>>,
    }

    impl Page for Fake {
        fn request(&self, r: &AiRequest) -> bool {
            lock(&self.seen).1.push(r.clone());
            if r.tool != "check_theme"
                && let Some(hub) = self.hub.upgrade()
            {
                hub.reply(r.id, r.tool != "undo_change", AiReply { text: format!("{} for {}: {}", r.tool, r.client, r.args), image: None });
            }
            true
        }
        fn status(&self, s: &AiStatus) {
            lock(&self.seen).0.push(s.clone());
        }
    }

    struct Window {
        hub: Arc<Hub>,
        seen: Arc<Mutex<(Vec<AiStatus>, Vec<AiRequest>)>>,
    }

    /// An app window with its settings in `dir`.
    fn window(dir: &Path) -> Window {
        let hub = Arc::new(Hub { limit: |_| Duration::from_millis(100), retry: Duration::from_millis(50), ..Hub::default() });
        let seen = Arc::default();
        let page = Fake { hub: Arc::downgrade(&hub), seen: Arc::clone(&seen) };
        assert!(hub.place.set((Box::new(page), dir.join("connector.json"))).is_ok());
        lock(&hub.now).ready = true;
        Window { hub, seen }
    }

    struct Dir(PathBuf);

    impl Dir {
        fn new() -> Self {
            Self(std::env::temp_dir().join(format!("ccs-connector-{}", auth::random().unwrap())))
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn code_in(dir: &Dir) -> String {
        load(&dir.0.join("connector.json")).unwrap().code
    }

    /// Calls a tool the way the bridge does, away from the test's own runtime.
    async fn call(link: Link, tool: &str) -> (Link, ToolReply) {
        let call = ToolCall { tool: tool.into(), args: json!({ "screen": "system" }), client: "Claude Code".into() };
        let mut link = link;
        tokio::task::spawn_blocking(move || {
            let r = link.call(&call);
            (link, r)
        })
        .await
        .unwrap()
    }

    async fn until(what: &str, mut done: impl FnMut() -> bool) {
        for _ in 0..200 {
            if done() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("waited too long: {what}");
    }

    async fn drop_link(link: Link) {
        tokio::task::spawn_blocking(move || drop(link)).await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_tool_call_goes_to_the_page_and_back() {
        let dir = Dir::new();
        let w = window(&dir.0);
        assert_eq!(w.hub.status(), AiStatus { enabled: false, clients: vec![], problem: None });
        assert_eq!(w.hub.set_enabled(true).await, AiStatus { enabled: true, clients: vec![], problem: None });
        let (link, r) = call(Link::new(&code_in(&dir)).unwrap(), "get_theme").await;
        assert_eq!((r.ok, r.text.as_str()), (true, "get_theme for Claude Code: {\"screen\":\"system\"}"));
        // The same connection serves the next call, and a refusal comes through as one.
        let (link, r) = call(link, "undo_change").await;
        assert!(!r.ok && r.text.starts_with("undo_change"));
        assert_eq!(w.hub.status().clients.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Claude Code"]);
        assert_eq!(lock(&w.seen).0.last(), Some(&w.hub.status()));
        drop_link(link).await;
        until("the page to hear that the client left", || lock(&w.seen).0.last().is_some_and(|s| s.clients.is_empty())).await;
        assert!(w.hub.status().clients.is_empty());
        w.hub.set_enabled(false).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_page_that_is_not_ready_or_too_late_still_gives_an_answer() {
        let dir = Dir::new();
        let w = window(&dir.0);
        lock(&w.hub.now).ready = false;
        w.hub.set_enabled(true).await;
        let (link, r) = call(Link::new(&code_in(&dir)).unwrap(), "get_theme").await;
        assert_eq!(r, ToolReply::problem(STARTING));
        lock(&w.hub.now).ready = true;
        let (link, r) = call(link, "check_theme").await;
        assert_eq!(r, ToolReply::problem(LATE));
        // Its answer after all, and one to a request that never was, change nothing.
        let id = lock(&w.seen).1.last().unwrap().id;
        for id in [id, 9999] {
            w.hub.reply(id, true, AiReply { text: "late".into(), image: None });
        }
        assert!(lock(&w.hub.now).pending.is_empty());
        let (_link, r) = call(link, "get_theme").await;
        assert!(r.ok && r.text.starts_with("get_theme"));
        w.hub.set_enabled(false).await;
        tokio::task::spawn_blocking(move || drop(_link)).await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn disconnecting_ends_a_call_and_keeps_the_code() {
        let dir = Dir::new();
        let w = window(&dir.0);
        w.hub.set_enabled(true).await;
        let code = code_in(&dir);
        let calling = tokio::spawn(call(Link::new(&code).unwrap(), "check_theme"));
        until("the request", || !lock(&w.seen).1.is_empty()).await;
        assert_eq!(w.hub.set_enabled(false).await, AiStatus { enabled: false, clients: vec![], problem: None });
        assert_eq!(lock(&w.seen).0.last().unwrap(), &w.hub.status());
        let (link, r) = calling.await.unwrap();
        assert!(!r.ok && r.text.contains("was lost"), "{}", r.text);
        let (link, r) = call(link, "get_theme").await;
        assert!(!r.ok && r.text.contains("is off"), "{}", r.text);
        assert_eq!(code_in(&dir), code);
        // On again: the same setup works, without starting the bridge again.
        assert_eq!(w.hub.set_enabled(true).await.problem, None);
        let (link, r) = call(link, "get_theme").await;
        assert!(r.ok, "{}", r.text);
        // Even when it was off and on between two calls, a change isn't lost or left in doubt.
        w.hub.set_enabled(false).await;
        assert_eq!(w.hub.set_enabled(true).await.problem, None);
        let (link, r) = call(link, "set_colors").await;
        assert!(r.ok, "{}", r.text);
        w.hub.set_enabled(false).await;
        drop_link(link).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn starts_by_itself_when_it_was_on_and_the_bridge_reconnects() {
        let dir = Dir::new();
        let w = window(&dir.0);
        w.hub.start_saved().await;
        assert!(!w.hub.status().enabled && !dir.0.exists());
        w.hub.set_enabled(true).await;
        let (link, r) = call(Link::new(&code_in(&dir)).unwrap(), "get_theme").await;
        assert!(r.ok);
        // The app closes (nothing is saved then) and starts again.
        w.hub.stop(&mut *w.hub.control.lock().await).await;
        let again = window(&dir.0);
        again.hub.start_saved().await;
        assert_eq!(again.hub.status(), AiStatus { enabled: true, clients: vec![], problem: None });
        let (link, r) = call(link, "set_colors").await;
        assert!(r.ok, "{}", r.text);
        again.hub.set_enabled(false).await;
        drop_link(link).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_new_code_cuts_off_the_old_setups() {
        let dir = Dir::new();
        let w = window(&dir.0);
        w.hub.set_enabled(true).await;
        let old = code_in(&dir);
        assert_eq!(w.hub.code().await.unwrap(), old);
        let (link, r) = call(Link::new(&old).unwrap(), "get_theme").await;
        assert!(r.ok);
        assert_eq!(w.hub.new_code().await, AiStatus { enabled: true, clients: vec![], problem: None });
        let new = code_in(&dir);
        assert_ne!(new, old);
        assert_eq!(w.hub.code().await.unwrap(), new);
        let (link, r) = call(link, "get_theme").await;
        assert!(!r.ok && r.text.contains("copy the setup"), "{}", r.text);
        drop_link(link).await;
        let (link, r) = call(Link::new(&new).unwrap(), "get_theme").await;
        assert!(r.ok);
        w.hub.set_enabled(false).await;
        drop_link(link).await;
        // While it's off, a new code doesn't switch it on.
        assert!(!w.hub.new_code().await.enabled);
        assert_ne!(code_in(&dir), new);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_second_window_waits_for_its_turn() {
        let dir = Dir::new();
        let (one, two) = (window(&dir.0), window(&dir.0));
        one.hub.set_enabled(true).await;
        two.hub.start_saved().await;
        assert_eq!(two.hub.status(), AiStatus { enabled: true, clients: vec![], problem: Some(TAKEN.into()) });
        // The first window closes: the second takes over.
        one.hub.stop(&mut *one.hub.control.lock().await).await;
        until("the second window", || two.hub.status().problem.is_none()).await;
        let (link, r) = call(Link::new(&code_in(&dir)).unwrap(), "get_theme").await;
        assert!(r.ok, "{}", r.text);
        assert_eq!(lock(&two.seen).1.len(), 1);
        drop_link(link).await;
        // Switched off in the window that has it, the other doesn't take over but is off as well.
        assert_eq!(one.hub.set_enabled(true).await.problem.as_deref(), Some(TAKEN));
        two.hub.set_enabled(false).await;
        until("the first window", || !one.hub.status().enabled).await;
        assert_eq!(one.hub.status().problem, None);
        // And it can be switched on again from there.
        assert_eq!(one.hub.set_enabled(true).await, AiStatus { enabled: true, clients: vec![], problem: None });
        one.hub.set_enabled(false).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_new_code_from_the_waiting_window_counts_for_both() {
        let dir = Dir::new();
        let (one, two) = (window(&dir.0), window(&dir.0));
        one.hub.set_enabled(true).await;
        two.hub.start_saved().await;
        assert_eq!(two.hub.status().problem.as_deref(), Some(TAKEN));
        let old = code_in(&dir);
        // Every place is taken, so the first window is waiting for one to come free.
        let mut links = Vec::new();
        for _ in 0..MAX_CLIENTS {
            let (link, r) = call(Link::new(&old).unwrap(), "get_theme").await;
            assert!(r.ok, "{}", r.text);
            links.push(link);
        }
        two.hub.new_code().await;
        let new = code_in(&dir);
        assert_ne!(new, old);
        until("the first window to cut off the old code", || one.hub.status().clients.is_empty()).await;
        let asked = lock(&one.seen).1.len();
        for link in links {
            let (link, r) = call(link, "set_colors").await;
            assert!(!r.ok, "{}", r.text);
            drop_link(link).await;
        }
        assert_eq!(lock(&one.seen).1.len(), asked);
        // One of the two serves the new code, the other waits, and both hand out the new one.
        until("one window to serve", || {
            let (a, b) = (one.hub.status(), two.hub.status());
            a.enabled && b.enabled && a.problem.is_none() != b.problem.is_none()
        })
        .await;
        assert_eq!((one.hub.code().await.unwrap(), two.hub.code().await.unwrap()), (new.clone(), new.clone()));
        let (link, r) = call(Link::new(&new).unwrap(), "get_theme").await;
        assert!(r.ok, "{}", r.text);
        drop_link(link).await;
        one.hub.set_enabled(false).await;
        two.hub.set_enabled(false).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn switching_off_in_the_waiting_window_counts_for_both() {
        let dir = Dir::new();
        let (one, two) = (window(&dir.0), window(&dir.0));
        one.hub.set_enabled(true).await;
        two.hub.start_saved().await;
        let (link, r) = call(Link::new(&code_in(&dir)).unwrap(), "get_theme").await;
        assert!(r.ok, "{}", r.text);
        assert!(!two.hub.set_enabled(false).await.enabled);
        until("the first window's page", || lock(&one.seen).0.last().is_some_and(|s| !s.enabled)).await;
        assert_eq!(one.hub.status(), AiStatus { enabled: false, clients: vec![], problem: None });
        let (link, r) = call(link, "set_colors").await;
        assert!(!r.ok, "{}", r.text);
        assert_eq!(lock(&one.seen).1.len(), 1);
        // And it can be switched on again from there.
        assert_eq!(one.hub.set_enabled(true).await, AiStatus { enabled: true, clients: vec![], problem: None });
        let (link, r) = call(link, "get_theme").await;
        assert!(r.ok, "{}", r.text);
        one.hub.set_enabled(false).await;
        drop_link(link).await;
    }

    #[tokio::test]
    async fn nothing_new_starts_while_the_connector_closes() {
        let dir = Dir::new();
        let w = window(&dir.0);
        let ask = || WireRequest { id: 1, tool: "set_colors".into(), args: json!({}) };
        w.hub.set_enabled(true).await;
        w.hub.set_closing(true);
        assert_eq!(w.hub.run_tool(ask(), "Test").await, ToolReply::problem(CLOSING));
        assert!(lock(&w.seen).1.is_empty());
        // It doesn't stay that way, also when the new code can't be saved.
        w.hub.new_code().await;
        assert!(w.hub.run_tool(ask(), "Test").await.ok);
        let file = dir.0.join("connector.json");
        std::fs::remove_file(&file).unwrap();
        std::fs::create_dir(&file).unwrap();
        assert!(w.hub.new_code().await.problem.is_some());
        assert!(w.hub.run_tool(ask(), "Test").await.ok);
        w.hub.set_enabled(false).await;
        assert!(!lock(&w.hub.now).closing);
    }

    /// Opens the pipe without the bridge, to misbehave.
    fn raw(code: &str) -> BufReader<NamedPipeClient> {
        BufReader::new(ClientOptions::new().open(auth::pipe_name(code)).unwrap())
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_program_without_the_code_gets_nowhere() {
        let dir = Dir::new();
        let w = window(&dir.0);
        w.hub.set_enabled(true).await;
        let code = code_in(&dir);
        let nonce = auth::random().unwrap();

        // Knows the pipe's name, not the code.
        let mut p = raw(&code);
        write_line(p.get_mut(), &Hello { v: PIPE_VERSION, app: "Bad".into(), nonce: nonce.clone() }).await.unwrap();
        let welcome: Welcome = serde_json::from_str(&read_line(&mut p, MAX_HELLO).await.unwrap().unwrap()).unwrap();
        let wrong = "0".repeat(64);
        assert!(!auth::same(&welcome.proof, &auth::app_proof(&wrong, &nonce, &welcome.nonce)));
        write_line(p.get_mut(), &Proof { proof: auth::bridge_proof(&wrong, &welcome.nonce, &nonce) }).await.unwrap();
        assert!(!matches!(read_line(&mut p, MAX_HELLO).await, Ok(Some(_))));

        // Sends the app's own proof back.
        let mut p = raw_when_free(&code).await;
        write_line(p.get_mut(), &Hello { v: PIPE_VERSION, app: "Bad".into(), nonce }).await.unwrap();
        let welcome: Welcome = serde_json::from_str(&read_line(&mut p, MAX_HELLO).await.unwrap().unwrap()).unwrap();
        write_line(p.get_mut(), &Proof { proof: welcome.proof }).await.unwrap();
        assert!(!matches!(read_line(&mut p, MAX_HELLO).await, Ok(Some(_))));

        // Skips the greeting.
        let mut p = raw_when_free(&code).await;
        write_line(p.get_mut(), &WireRequest { id: 1, tool: "get_theme".into(), args: json!({}) }).await.unwrap();
        assert!(!matches!(read_line(&mut p, MAX_HELLO).await, Ok(Some(_))));

        // Says nothing: cut off after a while, without a word from the app.
        let mut p = raw_when_free(&code).await;
        let start = Instant::now();
        assert!(!matches!(read_line(&mut p, MAX_HELLO).await, Ok(Some(_))));
        assert!(start.elapsed() >= HELLO_TIME - Duration::from_millis(200) && start.elapsed() < HELLO_TIME * 2);

        assert!(w.hub.status().clients.is_empty());
        let seen = lock(&w.seen);
        assert!(seen.1.is_empty() && seen.0.iter().all(|s| s.clients.is_empty()));
    }

    async fn raw_when_free(code: &str) -> BufReader<NamedPipeClient> {
        for _ in 0..100 {
            if let Ok(p) = ClientOptions::new().open(auth::pipe_name(code)) {
                return BufReader::new(p);
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("the pipe never got free");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn four_ai_apps_at_most_and_a_place_comes_free() {
        let dir = Dir::new();
        let w = window(&dir.0);
        w.hub.set_enabled(true).await;
        let code = code_in(&dir);
        let mut links = Vec::new();
        for _ in 0..MAX_CLIENTS {
            let (link, r) = call(Link::new(&code).unwrap(), "get_theme").await;
            assert!(r.ok, "{}", r.text);
            links.push(link);
        }
        assert_eq!(w.hub.status().clients.len(), MAX_CLIENTS);
        let (fifth, r) = call(Link::new(&code).unwrap(), "get_theme").await;
        assert!(!r.ok && r.text.contains("Too many AI apps"), "{}", r.text);
        drop_link(links.remove(0)).await;
        let (fifth, r) = call(fifth, "get_theme").await;
        assert!(r.ok, "{}", r.text);
        w.hub.set_enabled(false).await;
        links.push(fifth);
        for l in links {
            drop_link(l).await;
        }
    }

    #[tokio::test]
    async fn changes_have_a_speed_limit_and_looking_does_not() {
        let dir = Dir::new();
        let w = window(&dir.0);
        let ask = |tool: &str| WireRequest { id: 1, tool: tool.into(), args: json!({}) };
        for _ in 0..MAX_CHANGES {
            assert!(w.hub.run_tool(ask("set_colors"), "Test").await.ok);
        }
        assert_eq!(w.hub.run_tool(ask("set_colors"), "Test").await, ToolReply::problem(TOO_FAST));
        assert!(w.hub.run_tool(ask("get_theme"), "Test").await.ok);
        tokio::time::sleep(Duration::from_millis(1050)).await;
        assert!(w.hub.run_tool(ask("set_colors"), "Test").await.ok);
        let asked = lock(&w.seen).1.len();
        assert!(!w.hub.run_tool(ask("save_theme"), "Test").await.ok);
        assert_eq!(lock(&w.seen).1.len(), asked, "an unknown tool never reaches the page");
    }

    #[test]
    fn a_damaged_settings_file_counts_as_off() {
        let dir = Dir::new();
        let file = dir.0.join("connector.json");
        assert!(load(&file).unwrap() == Settings::default());
        let good = Settings { enabled: true, code: auth::random().unwrap() };
        save(&file, &good).unwrap();
        assert!(load(&file).unwrap() == good);
        for bad in ["", "{", "[]", "{\"enabled\":true}", "{\"enabled\":true,\"code\":\"short\"}", "{\"enabled\":1,\"code\":2}"] {
            std::fs::write(&file, bad).unwrap();
            assert!(load(&file).unwrap() == Settings::default(), "{bad}");
        }
    }

    #[tokio::test]
    async fn a_setup_can_be_copied_before_switching_on() {
        let dir = Dir::new();
        let w = window(&dir.0);
        let code = w.hub.code().await.unwrap();
        assert!(auth::valid(&code));
        assert_eq!(w.hub.code().await.unwrap(), code);
        assert!(!w.hub.status().enabled);
        w.hub.set_enabled(true).await;
        assert_eq!(code_in(&dir), code);
        w.hub.set_enabled(false).await;
    }

    #[test]
    fn setup_texts_for_each_app() {
        let exe = r"C:\Users\Some One\AppData\Local\ChannelCraft Studio\channelcraft-studio.exe";
        for kind in ["claude-desktop", "lm-studio"] {
            let v: Value = serde_json::from_str(&setup_text(kind, exe, "abc").unwrap()).unwrap();
            assert_eq!(v, json!({ "mcpServers": { "channelcraft": { "command": exe, "args": ["mcp"], "env": { "CHANNELCRAFT_AI_CODE": "abc" } } } }));
        }
        assert_eq!(
            setup_text("claude-code", exe, "abc").unwrap(),
            format!("claude mcp remove channelcraft --scope user\nclaude mcp add --scope user --env CHANNELCRAFT_AI_CODE=abc --transport stdio channelcraft \"{exe}\" mcp")
        );
        assert!(setup_text("other", exe, "abc").is_err());
    }

    #[test]
    fn the_page_gets_the_names_it_expects() {
        let r = AiRequest { id: 1, tool: "t".into(), args: json!({}), expires_at: 5, client: "c".into() };
        assert_eq!(serde_json::to_value(r).unwrap(), json!({ "id": 1, "tool": "t", "args": {}, "expiresAt": 5, "client": "c" }));
        let s = AiStatus { enabled: true, clients: vec![AiClient { id: 2, name: "n".into() }], problem: None };
        assert_eq!(serde_json::to_value(s).unwrap(), json!({ "enabled": true, "clients": [{ "id": 2, "name": "n" }], "problem": null }));
        let a: AiReply = serde_json::from_value(json!({ "text": "x", "image": { "data": "QQ==", "mime": "image/webp" } })).unwrap();
        assert!(a.image.is_some());
        assert!(serde_json::from_value::<AiReply>(json!({ "text": "x" })).unwrap().image.is_none());
    }
}
