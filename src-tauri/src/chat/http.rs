// The connections to the AI services. One client for online services and one for this PC, neither of
// which ever follows a redirect: it would take the key along to another server. Dropping a request
// closes its connection, which is how Stop works.

use super::keys::Secret;
use super::problem::{About, Outcome, Problem};
use super::service::{CLAUDE_VERSION, Service, on_this_pc};
use super::stream::has_key;
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE, HeaderValue, RETRY_AFTER};
use reqwest::redirect::Policy;
use reqwest::{Client, Response};
use serde_json::Value;
use std::future::Future;
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

const MAX_ERROR: usize = 64 * 1024;
const MAX_LIST: usize = 4 * 1024 * 1024;

/// How long to wait. A model on this PC may have to be loaded first, which takes minutes. There is
/// no limit for a whole request here: the page has one.
#[derive(Clone, Copy)]
pub struct Limits {
    /// Until an answer begins.
    pub first_online: Duration,
    pub first_local: Duration,
    /// Between two parts of an answer.
    pub silence_online: Duration,
    pub silence_local: Duration,
    /// For what may still follow after the AI said it was done.
    pub rest: Duration,
    /// For a short question, like which models there are.
    pub ask: Duration,
    /// For looking whether an AI program runs on this PC.
    pub look: Duration,
    /// For a model that is still being loaded when the app closes.
    pub last_load: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            first_online: Duration::from_secs(120),
            first_local: Duration::from_secs(10 * 60),
            silence_online: Duration::from_secs(90),
            silence_local: Duration::from_secs(5 * 60),
            rest: Duration::from_secs(5),
            ask: Duration::from_secs(30),
            look: Duration::from_secs(3),
            last_load: Duration::from_secs(10),
        }
    }
}

#[derive(Clone)]
pub struct Http {
    online: Client,
    local: Client,
}

impl Http {
    /// None when Windows doesn't let the app make connections at all.
    pub fn new() -> Option<Self> {
        // Without this, building a client stops the whole app.
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        let base = || {
            Client::builder()
                .redirect(Policy::none())
                .referer(false)
                // A connection kept from before may be dead already, and nothing is sent twice.
                .pool_max_idle_per_host(0)
                .user_agent(concat!("ChannelCraft-Studio/", env!("CARGO_PKG_VERSION")))
        };
        Some(Self {
            online: base().https_only(true).connect_timeout(Duration::from_secs(10)).build().ok()?,
            local: base()
                .no_proxy()
                .connect_timeout(Duration::from_secs(1))
                // Whatever this PC's settings say "localhost" is.
                .resolve_to_addrs("localhost", &[SocketAddr::from((Ipv4Addr::LOCALHOST, 0)), SocketAddr::from((Ipv6Addr::LOCALHOST, 0))])
                .build()
                .ok()?,
        })
    }
}

/// One service at one address, with its key.
#[derive(Clone)]
pub struct Target {
    pub http: Http,
    pub limits: Limits,
    pub service: Service,
    pub base: String,
    pub key: Option<Secret>,
}

impl Target {
    pub fn local(&self) -> bool {
        on_this_pc(&self.base)
    }

    pub fn about<'a>(&self, model: &'a str) -> About<'a> {
        About { service: self.service, local: self.local(), model, sent_key: self.key.is_some(), sent_pictures: false, no_reasoning: false }
    }

    /// Sends a request (with a body: POST) and gives the answer when it isn't an error.
    pub async fn open(&self, path: &str, body: Option<Vec<u8>>, about: About<'_>) -> Outcome<Response> {
        let url = format!("{}{path}", self.base);
        let client = if self.local() { &self.http.local } else { &self.http.online };
        let mut r = match body {
            Some(b) => client.post(url).header(CONTENT_TYPE, "application/json").body(b),
            None => client.get(url),
        }
        .header(ACCEPT, "application/json, text/event-stream");
        if self.service == Service::Claude {
            r = r.header("anthropic-version", CLAUDE_VERSION);
        }
        if let Some(key) = &self.key {
            let (name, value) = match self.service {
                Service::Claude => ("x-api-key", key.reveal().to_string()),
                _ => (AUTHORIZATION.as_str(), format!("Bearer {}", key.reveal())),
            };
            let mut value = HeaderValue::from_str(&value).map_err(|_| Problem::our_mistake())?;
            value.set_sensitive(true);
            r = r.header(name, value);
        }
        // The error itself is never passed on: it has the address in it.
        let answer = r.send().await.map_err(|e| match () {
            _ if e.is_builder() => Problem::our_mistake(),
            _ if e.is_connect() => about.unreachable(),
            _ if e.is_timeout() => about.slow(),
            _ if about.local => about.cut_off(),
            _ => about.unreachable(),
        })?;
        let status = answer.status().as_u16();
        if (200..300).contains(&status) {
            return Ok(answer);
        }
        if (300..400).contains(&status) {
            return Err(about.redirect());
        }
        let wait = answer.headers().get(RETRY_AFTER).and_then(|v| v.to_str().ok()).map(str::to_string);
        let said = tokio::time::timeout(Duration::from_secs(10), read(answer, MAX_ERROR)).await.ok().flatten().unwrap_or_default();
        let said = serde_json::from_slice(&said).unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&said).into_owned()));
        Err(about.refused(status, &said, wait.as_deref()))
    }

    /// Asks a short question that is answered with JSON.
    pub async fn ask(&self, path: &str, body: Option<Value>, model: &str, time: Duration) -> Outcome<Value> {
        let about = self.about(model);
        let work = async {
            let body = body.map(|b| b.to_string().into_bytes());
            let answer = self.open(path, body, about).await?;
            let bytes = read(answer, MAX_LIST).await.ok_or_else(|| about.not_understood())?;
            let value = serde_json::from_slice(&bytes).map_err(|_| about.not_understood())?;
            // A name with the key in it would be shown, and kept in a file when it's chosen.
            if has_key(&value, self.key.as_ref()) { Err(about.not_understood()) } else { Ok(value) }
        };
        within(time, work).await.unwrap_or_else(|| Err(about.slow()))
    }
}

pub async fn within<T>(time: Duration, work: impl Future<Output = T>) -> Option<T> {
    tokio::time::timeout(time, work).await.ok()
}

/// The whole answer, unless it's cut off or longer than `max`.
async fn read(mut r: Response, max: usize) -> Option<Vec<u8>> {
    let mut all = Vec::new();
    while let Some(part) = r.chunk().await.ok()? {
        if all.len() + part.len() > max {
            return None;
        }
        all.extend_from_slice(&part);
    }
    Some(all)
}
