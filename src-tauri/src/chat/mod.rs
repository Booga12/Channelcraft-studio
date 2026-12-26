// The AI chat panel's (#3) way to the AI services: Ollama and LM Studio on this PC, Claude, and other
// online services. The page runs the conversation and the tools, and hands over one request at a time
// in the service's own format; here the address, the key, the model and the limits are added, and the
// answer goes back in pieces as it comes. No command gives a key back or takes an address for a
// request, and nothing a service wrote is ever used as an error text or logged.
//
// Release builds stop the whole program on a panic, so nothing here may unwrap outside input.

mod http;
mod keys;
mod local;
mod problem;
mod service;
mod settings;
mod stream;
mod windows;

#[cfg(test)]
mod fake;
#[cfg(test)]
mod tests;

use crate::connector::server::only_main;
use http::{Http, Limits, Target, within};
use keys::{KeyStore, Secret, WindowsKeys};
use local::{Found, Known, Loaded, Loading, Model, Step};
use problem::{About, Outcome, Problem};
use serde::Serialize;
use serde_json::Value;
use service::{MIN_CONTEXT, Ready, Service, port_of};
use settings::{Choice, Expected, Settings};
use std::future::Future;
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;
use stream::{End, Framer, Item, Shape};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tokio::sync::oneshot;
use tokio::time::Instant;

/// Items that come within this time go to the page together.
const TOGETHER: Duration = Duration::from_millis(30);
/// How long closing the app may wait for LM Studio to unload a model.
const LAST_WORDS: Duration = Duration::from_secs(3);

/// ChatSettings in api.ts.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    service: Option<Service>,
    address: Option<String>,
    model: String,
    see_preview: bool,
    has_key: bool,
}

/// What the page gets while an answer comes in: data, then exactly one end or problem.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ChatEvent {
    Data { items: Vec<String> },
    Problem(Problem),
    End,
}

/// The one request this window may have at a time.
#[derive(Default)]
struct Line {
    /// Requests up to this id never start any more: a stop can overtake its request.
    stopped: u64,
    running: Option<Running>,
    serial: u64,
}

struct Running {
    id: u64,
    serial: u64,
    /// Ends the request with this problem.
    stop: oneshot::Sender<Problem>,
}

pub struct Chat {
    /// chat.json, known once the app has started.
    file: OnceLock<PathBuf>,
    keys: Box<dyn KeyStore>,
    http: OnceLock<Option<Http>>,
    limits: Limits,
    line: Mutex<Line>,
    /// Held while the settings are changed.
    choosing: Mutex<()>,
    known: Known,
    /// The model of Ollama (with its address) that was found to run on this PC and to have tools.
    checked: Mutex<Option<(String, String)>>,
    /// The model this app loaded in LM Studio. Held while one is loaded or unloaded.
    loaded: tokio::sync::Mutex<Option<Loaded>>,
    /// The one it's just loading there.
    loading: Mutex<Option<Loading>>,
    /// Tells other app windows that this one uses LM Studio.
    using: Mutex<Option<File>>,
    /// A stand-in for Claude's address.
    #[cfg(test)]
    claude: Option<String>,
    /// Stand-ins for the usual ports of Ollama, LM Studio and Unsloth.
    #[cfg(test)]
    usual: [u16; 3],
}

impl Default for Chat {
    fn default() -> Self {
        Self {
            file: OnceLock::new(),
            keys: Box::new(WindowsKeys),
            http: OnceLock::new(),
            limits: Limits::default(),
            line: Mutex::default(),
            choosing: Mutex::default(),
            known: Known::default(),
            checked: Mutex::default(),
            loaded: tokio::sync::Mutex::default(),
            loading: Mutex::default(),
            using: Mutex::default(),
            #[cfg(test)]
            claude: None,
            #[cfg(test)]
            usual: [1, 1, 1],
        }
    }
}

/// Keeps a lock usable whatever happened to its last holder.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// A request's place in the line, given up when it ends in any way.
struct Turn<'a> {
    chat: &'a Chat,
    serial: u64,
    stopped: oneshot::Receiver<Problem>,
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        let mut line = lock(&self.chat.line);
        if line.running.as_ref().is_some_and(|r| r.serial == self.serial) {
            line.running = None;
        }
    }
}

/// Hands items to the page, those that come quickly after each other together.
struct Out<'a> {
    page: &'a Channel<ChatEvent>,
    waiting: Vec<String>,
    since: Instant,
}

impl Out<'_> {
    fn add(&mut self, item: String) {
        if self.waiting.is_empty() {
            self.since = Instant::now();
        }
        self.waiting.push(item);
    }

    fn flush(&mut self) {
        if !self.waiting.is_empty() {
            // A page that is gone can't be told anything; its window ends the request.
            let _ = self.page.send(ChatEvent::Data { items: std::mem::take(&mut self.waiting) });
        }
    }
}

impl Chat {
    fn file(&self) -> Outcome<&PathBuf> {
        self.file.get().ok_or_else(|| Problem::other("The app is still starting. Try again in a few seconds."))
    }

    fn settings(&self) -> Outcome<Settings> {
        Settings::load(self.file()?)
    }

    fn base(&self, service: Service, address: Option<&str>) -> String {
        #[cfg(test)]
        if let (Service::Claude, Some(fake)) = (service, &self.claude) {
            return fake.clone();
        }
        #[cfg(test)]
        if let (true, None) = (service.is_local(), address) {
            let which = [Service::Ollama, Service::LmStudio, Service::Unsloth].iter().position(|s| *s == service).unwrap();
            return format!("http://127.0.0.1:{}", self.usual[which]);
        }
        service.base(address)
    }

    /// A service at a tidied address, with the key kept for it.
    fn target(&self, service: Service, address: Option<&str>) -> Outcome<Target> {
        let http = self.http.get_or_init(Http::new).clone().ok_or_else(|| Problem::other("Windows doesn't let the app make connections. Restart the app and try again."))?;
        let base = self.base(service, address);
        let key = if service == Service::Ollama { None } else { keys::load(self.keys.as_ref(), &base)? };
        Ok(Target { http, limits: self.limits, service, base, key })
    }

    /// The same, for something that can't work without a key.
    fn target_with_key(&self, service: Service, address: Option<&str>) -> Outcome<Target> {
        let t = self.target(service, address)?;
        if service == Service::Claude && t.key.is_none() { Err(t.about("").no_key()) } else { Ok(t) }
    }

    fn status(&self, s: &Settings) -> Status {
        match s.now() {
            None => Status { service: None, address: None, model: String::new(), see_preview: false, has_key: false },
            Some((service, k)) => Status {
                service: Some(service),
                address: k.address.clone(),
                model: k.model.clone(),
                see_preview: k.see_preview,
                has_key: service != Service::Ollama && keys::load(self.keys.as_ref(), &self.base(service, k.address.as_deref())).is_ok_and(|k| k.is_some()),
            },
        }
    }

    fn choose(self: &Arc<Self>, c: &Choice) -> Outcome<Status> {
        let _one = lock(&self.choosing);
        let old = self.settings()?;
        let new = old.choose(c)?;
        if new != old {
            new.save(self.file()?)?;
        }
        if new.other_ai(&old) {
            self.end_running(Problem::settings_changed());
            // Also waits for a model that is just being loaded. Not here: that can take minutes.
            let me = self.clone();
            tauri::async_runtime::spawn(async move { me.unload_unused().await });
        }
        Ok(self.status(&new))
    }

    async fn find_local(&self) -> Vec<Found> {
        let at = |service, address: Option<String>| async move {
            match self.target(service, address.as_deref()) {
                Ok(t) => local::look(&t).await,
                Err(p) => Found { service, running: false, port: port_of(&self.base(service, address.as_deref())), problem: Some(p) },
            }
        };
        let look = |service| async move {
            let kept = self.settings().ok().and_then(|s| s.kept(service).address.clone());
            let other_port = kept.is_some();
            let found = at(service, kept).await;
            if found.running || !other_port {
                return found;
            }
            // The port chosen before can be a mistake, or not be used any more.
            let usual = at(service, None).await;
            if usual.running { usual } else { found }
        };
        let (a, b, c) = tokio::join!(look(Service::Ollama), look(Service::LmStudio), look(Service::Unsloth));
        vec![a, b, c]
    }

    async fn models(&self, service: Service, address: Option<&str>) -> Outcome<Vec<Model>> {
        let address = self.settings()?.address(service, address)?;
        local::models(&self.target_with_key(service, address.as_deref())?, &self.known).await
    }

    /// The address a key is kept for.
    fn key_place(&self, service: Service, address: Option<&str>) -> Outcome<String> {
        if service == Service::Ollama {
            return Err(Problem::other("Ollama on this PC doesn't need a key."));
        }
        Ok(self.base(service, self.settings()?.address(service, address)?.as_deref()))
    }

    // ---- One request at a time ----------------------------------------------------------

    fn begin(&self, id: u64) -> Outcome<Turn<'_>> {
        let mut line = lock(&self.line);
        if id <= line.stopped {
            return Err(Problem::stopped());
        }
        // A request can overtake an older one on its way here; the newest counts.
        if line.running.as_ref().is_some_and(|r| r.id > id) {
            return Err(Problem::replaced());
        }
        if let Some(old) = line.running.take() {
            let _ = old.stop.send(Problem::replaced());
        }
        line.serial += 1;
        let serial = line.serial;
        let (stop, stopped) = oneshot::channel();
        line.running = Some(Running { id, serial, stop });
        Ok(Turn { chat: self, serial, stopped })
    }

    fn stop(&self, id: u64) {
        let mut line = lock(&self.line);
        line.stopped = line.stopped.max(id);
        if line.running.as_ref().is_some_and(|r| r.id <= id)
            && let Some(r) = line.running.take()
        {
            let _ = r.stop.send(Problem::stopped());
        }
    }

    fn end_running(&self, why: Problem) {
        if let Some(r) = lock(&self.line).running.take() {
            let _ = r.stop.send(why);
        }
    }

    /// Does the work of a request until it's done or stopped. Dropping the work closes its connection.
    async fn run<T>(&self, id: u64, work: impl Future<Output = Outcome<T>>) -> Outcome<T> {
        let mut turn = self.begin(id)?;
        tokio::select! {
            biased;
            why = &mut turn.stopped => Err(why.unwrap_or_else(|_| Problem::stopped())),
            r = work => r,
        }
    }

    /// The service in use with its settings, when it's still the one the request started with.
    fn chosen(&self, expected: &Expected) -> Outcome<(Target, bool)> {
        let s = self.settings()?;
        let Some((service, k)) = s.now().filter(|_| s.matches(expected)) else { return Err(Problem::settings_changed()) };
        if k.model.is_empty() {
            return Err(Problem::no_model_chosen());
        }
        Ok((self.target_with_key(service, k.address.as_deref())?, k.see_preview))
    }

    // ---- Getting a model ready ----------------------------------------------------------

    async fn prepare(self: &Arc<Self>, expected: &Expected, context: u64) -> Outcome<Option<u64>> {
        let (t, _) = self.chosen(expected)?;
        match t.service {
            Service::Ollama => self.check_ollama(&t, &expected.model, context).await.map(Some),
            Service::LmStudio => self.load_in_lm_studio(t, expected.model.clone(), context).await,
            Service::Unsloth => local::unsloth_ready(&t, &expected.model).await,
            Service::Claude | Service::Other => Ok(None),
        }
    }

    async fn check_ollama(&self, t: &Target, model: &str, context: u64) -> Outcome<u64> {
        let context = local::ollama_ready(t, model, context).await?;
        *lock(&self.checked) = Some((t.base.clone(), model.into()));
        Ok(context)
    }

    /// Loading goes on by itself when the request is stopped: only its answer says what the loaded
    /// copy is called, and without that name it could never be unloaded again.
    async fn load_in_lm_studio(self: &Arc<Self>, t: Target, model: String, wanted: u64) -> Outcome<Option<u64>> {
        let me = self.clone();
        let waiting = Arc::new(());
        let still_waiting = Arc::downgrade(&waiting);
        let work = tokio::spawn(async move {
            let mut ours = me.loaded.lock().await;
            // Before looking: from here on no other window unloads what is found.
            me.join_windows().await;
            let step = local::lm_studio_step(&t, &model, wanted, &mut ours).await?;
            let (context, unload_ours, before) = match step {
                Step::Use(has) => return Ok(has),
                Step::Load { context, unload_ours, before } => (context, unload_ours, before),
            };
            if still_waiting.strong_count() == 0 {
                return Err(Problem::stopped());
            }
            // Another model of ours goes first, to make room.
            if let Some(old) = ours.take_if(|o| unload_ours || o.model != model || o.base != t.base) {
                me.unload(&old).await;
            }
            *lock(&me.loading) = Some(Loading { target: t.clone(), model: model.clone(), context, before });
            let done = local::load(&t, model.clone(), context).await;
            *lock(&me.loading) = None;
            let new = ours.insert(done?);
            if new.context < MIN_CONTEXT { Err(t.about(&model).small_model(new.context)) } else { Ok(Some(new.context)) }
        });
        let r = work.await.unwrap_or_else(|_| Err(Problem::other("LM Studio couldn't load this model. Try again.")));
        drop(waiting);
        r
    }

    fn dir(&self) -> Option<&Path> {
        self.file.get()?.parent()
    }

    async fn join_windows(&self) {
        if let Some(dir) = self.dir()
            && lock(&self.using).is_none()
        {
            let mine = windows::join(dir).await;
            *lock(&self.using) = mine;
        }
    }

    async fn unload(&self, l: &Loaded) {
        if let Ok(t) = self.target(Service::LmStudio, Some(&l.base)) {
            local::unload(&t, l).await;
        }
    }

    /// Unloads what this app loaded in LM Studio, unless it's the model in use. Another window that
    /// still uses it has the same settings, so its request ends as well.
    async fn unload_unused(&self) {
        let mut ours = self.loaded.lock().await;
        let in_use = |o: &Loaded| {
            let Ok(s) = self.settings() else { return true };
            s.now().is_some_and(|(service, k)| service == Service::LmStudio && k.model == o.model && service.base(k.address.as_deref()) == o.base)
        };
        if let Some(old) = ours.take_if(|o| !in_use(o)) {
            self.unload(&old).await;
        }
        for (path, old) in self.dir().map(windows::left).unwrap_or_default() {
            if let Some(old) = old.filter(|o| !in_use(o)) {
                self.unload(&old).await;
                let _ = std::fs::remove_file(path);
            }
        }
        // A window that closes later must not leave its model to this one.
        if self.settings().is_ok_and(|s| s.now().is_none_or(|(service, _)| service != Service::LmStudio))
            && let Some(f) = lock(&self.using).take()
        {
            let _ = f.unlock();
        }
    }

    /// The window is closing: ends the request and leaves nothing of ours in LM Studio, unless another
    /// window still uses it.
    async fn close(&self) {
        self.end_running(Problem::stopped());
        let loading = lock(&self.loading).is_some();
        let ours = within(if loading { self.limits.last_load } else { LAST_WORDS }, self.loaded.lock()).await;
        let _ = within(LAST_WORDS, async {
            let old = match ours {
                Some(mut ours) => ours.take(),
                // Still loading. Closing a second time doesn't wait for it again.
                None => {
                    let half = lock(&self.loading).take();
                    match half {
                        Some(l) => local::half_loaded(&l).await,
                        None => None,
                    }
                }
            };
            self.let_go(old).await;
        })
        .await;
    }

    /// This window is done with LM Studio. The last one unloads what the app loaded there.
    async fn let_go(&self, old: Option<Loaded>) {
        let using = lock(&self.using).take();
        if old.is_none() && using.is_none() {
            return;
        }
        let Some(dir) = self.dir() else { return };
        // Written down first: another window that closes right now sees it, or is still seen here.
        if let Some(old) = &old {
            windows::leave(dir, old);
        }
        let Some(_alone) = windows::last_one(dir, using) else { return };
        for (path, old) in windows::left(dir) {
            if let Some(old) = old {
                self.unload(&old).await;
            }
            let _ = std::fs::remove_file(path);
        }
    }

    // ---- Asking for an answer -----------------------------------------------------------

    /// Sends a request and passes the answer on. Always ends with exactly one end or problem.
    async fn send(&self, id: u64, expected: Expected, body: Value, page: Channel<ChatEvent>) {
        let last = match self.run(id, self.answer(&expected, body, &page)).await {
            Ok(()) => ChatEvent::End,
            Err(p) => ChatEvent::Problem(p),
        };
        let _ = page.send(last);
    }

    async fn answer(&self, expected: &Expected, body: Value, page: &Channel<ChatEvent>) -> Outcome<()> {
        let (t, see_preview) = self.chosen(expected)?;
        let model = expected.model.as_str();
        let Ready { bytes, has_pictures, no_reasoning, context } = service::ready(t.service, model, see_preview, body)?;
        // Nothing meant for this PC may go to one of Ollama's cloud models.
        if t.service == Service::Ollama && lock(&self.checked).as_ref().is_none_or(|(b, m)| *b != t.base || m != model) {
            self.check_ollama(&t, model, MIN_CONTEXT).await?;
        }
        if t.service == Service::Unsloth {
            local::still_unsloth(&t).await?;
        }
        let about = About { sent_pictures: has_pictures, no_reasoning, ..t.about(model) };
        let mut out = Out { page, waiting: Vec::new(), since: Instant::now() };
        let r = pass_on(&t, bytes, about, &mut out).await;
        out.flush();
        r?;
        if let Some(asked) = context {
            // After every answer: Ollama can load the model again in between, with less.
            local::ollama_kept_its_word(&t, model, asked).await?;
        }
        Ok(())
    }
}

/// Reads an answer while it comes in, until it's complete.
async fn pass_on(t: &Target, bytes: Vec<u8>, about: About<'_>, out: &mut Out<'_>) -> Outcome<()> {
    let (first, silence) = if about.local { (t.limits.first_local, t.limits.silence_local) } else { (t.limits.first_online, t.limits.silence_online) };
    let mut quiet_until = Instant::now() + first;
    let mut answer = tokio::time::timeout_at(quiet_until, t.open(t.service.chat_path(), Some(bytes), about)).await.unwrap_or_else(|_| Err(about.slow()))?;
    let kind = answer.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or_default().to_ascii_lowercase();
    if kind.contains("html") {
        return Err(about.not_understood());
    }
    let mut framer = Framer::new(Shape::of(t.service, &kind));
    let mut nearly = false;
    loop {
        let part = tokio::select! {
            biased;
            _ = tokio::time::sleep_until(out.since + TOGETHER), if !out.waiting.is_empty() => {
                out.flush();
                continue;
            }
            p = tokio::time::timeout_at(quiet_until, answer.chunk()) => p,
        };
        let mut items = Vec::new();
        let (over, framed) = match part {
            // The AI was done already; only the last formalities are missing.
            Err(_) | Ok(Err(_)) if nearly => return Ok(()),
            Err(_) => return Err(about.slow()),
            Ok(Err(_)) => return Err(about.cut_off()),
            Ok(Ok(Some(b))) => (false, framer.push(&b, &mut items)),
            Ok(Ok(None)) => (true, framer.finish(&mut items)),
        };
        for item in items {
            match item {
                Item::Done if matches!(t.service, Service::Ollama | Service::Claude) => {}
                Item::Done => return Ok(()),
                Item::Json(_, v) if stream::is_error(&v) => return Err(about.broke(&v)),
                Item::Json(_, v) if stream::has_key(&v, t.key.as_ref()) => return Err(about.not_understood()),
                Item::Json(text, v) => {
                    out.add(text);
                    match stream::end(t.service, &v) {
                        End::Yes => return Ok(()),
                        End::Nearly => nearly = true,
                        End::No => {}
                    }
                }
            }
        }
        framed.map_err(|_| about.not_understood())?;
        if over {
            return if nearly { Ok(()) } else { Err(about.cut_off()) };
        }
        quiet_until = Instant::now() + if nearly { t.limits.rest } else { silence };
    }
}

// ---- Commands -----------------------------------------------------------------------------

/// Called once, when the app starts. Nothing is read or looked for until the page asks.
pub fn start(app: &AppHandle) {
    if let Ok(dir) = app.path().app_local_data_dir() {
        let _ = app.state::<Arc<Chat>>().file.set(dir.join("chat.json"));
    }
}

/// The app window is gone, or the app is about to end. Doing this twice is fine.
pub fn close(app: &AppHandle) {
    let chat = app.state::<Arc<Chat>>().inner().clone();
    tauri::async_runtime::block_on(chat.close());
}

/// The chat is for the app window only, not for the splash.
fn allowed(window: &WebviewWindow) -> Outcome<()> {
    only_main(window).map_err(Problem::other)
}

type Chats<'a> = State<'a, Arc<Chat>>;

#[tauri::command]
pub async fn chat_settings(window: WebviewWindow, chat: Chats<'_>) -> Outcome<Status> {
    allowed(&window)?;
    Ok(chat.status(&chat.settings()?))
}

#[tauri::command]
pub async fn chat_choose(window: WebviewWindow, chat: Chats<'_>, choice: Choice) -> Outcome<Status> {
    allowed(&window)?;
    chat.choose(&choice)
}

#[tauri::command]
pub async fn chat_find_local(window: WebviewWindow, chat: Chats<'_>) -> Outcome<Vec<Found>> {
    allowed(&window)?;
    Ok(chat.find_local().await)
}

#[tauri::command]
pub async fn chat_models(window: WebviewWindow, chat: Chats<'_>, service: Service, address: Option<String>) -> Outcome<Vec<Model>> {
    allowed(&window)?;
    chat.models(service, address.as_deref()).await
}

#[tauri::command]
pub async fn chat_save_key(window: WebviewWindow, chat: Chats<'_>, service: Service, address: Option<String>, key: String) -> Outcome<()> {
    allowed(&window)?;
    let key = Secret::typed(&key)?;
    keys::save(chat.keys.as_ref(), &chat.key_place(service, address.as_deref())?, &key)
}

#[tauri::command]
pub async fn chat_remove_key(window: WebviewWindow, chat: Chats<'_>, service: Service, address: Option<String>) -> Outcome<()> {
    allowed(&window)?;
    keys::remove(chat.keys.as_ref(), &chat.key_place(service, address.as_deref())?)
}

#[tauri::command]
pub async fn chat_has_key(window: WebviewWindow, chat: Chats<'_>, service: Service, address: Option<String>) -> Outcome<bool> {
    allowed(&window)?;
    if service == Service::Ollama {
        return Ok(false);
    }
    Ok(keys::load(chat.keys.as_ref(), &chat.key_place(service, address.as_deref())?)?.is_some())
}

#[tauri::command]
pub async fn chat_prepare(window: WebviewWindow, chat: Chats<'_>, id: u64, expected: Expected, context: u64) -> Outcome<Option<u64>> {
    allowed(&window)?;
    chat.run(id, chat.prepare(&expected, context)).await
}

/// Returns at once. How the request goes, also when it's refused here, comes through `on_event`.
#[tauri::command]
pub async fn chat_send(window: WebviewWindow, chat: Chats<'_>, id: u64, expected: Expected, body: Value, on_event: Channel<ChatEvent>) -> Outcome<()> {
    allowed(&window)?;
    let chat = chat.inner().clone();
    tauri::async_runtime::spawn(async move { chat.send(id, expected, body, on_event).await });
    Ok(())
}

#[tauri::command]
pub async fn chat_stop(window: WebviewWindow, chat: Chats<'_>, id: u64) -> Outcome<()> {
    allowed(&window)?;
    chat.stop(id);
    Ok(())
}

/// The app is about to end without closing its window, as for an update.
#[tauri::command]
pub async fn chat_close(window: WebviewWindow, chat: Chats<'_>) -> Outcome<()> {
    allowed(&window)?;
    chat.close().await;
    Ok(())
}
