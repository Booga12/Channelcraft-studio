// What the services can do: which models they have, and getting a model on this PC ready with enough
// room for the editor's tools. Ollama's own cloud models are left out everywhere: "on this PC" would
// be untrue for them.

use super::http::Target;
use super::problem::{Kind, Outcome, Problem};
use super::service::{MIN_CONTEXT, Service, port_of};
use super::settings::MAX_MODEL;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

const MAX_MODELS: usize = 1000;
/// How many models Ollama is asked about at the same time.
const AT_ONCE: usize = 4;
/// Loading a big model from a slow disk takes this long at most.
const LOAD: Duration = Duration::from_secs(10 * 60);

/// ChatModel in api.ts.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Model {
    pub id: String,
    pub name: String,
    pub tools: Option<bool>,
    pub vision: Option<bool>,
    pub context: Option<u64>,
    pub loaded: Option<u64>,
}

/// LocalAi in api.ts.
#[derive(Debug, PartialEq, Serialize)]
pub struct Found {
    pub service: Service,
    pub running: bool,
    /// The port it answered on, or the one that was tried.
    pub port: u16,
    pub problem: Option<Problem>,
}

/// What Ollama said about a model. It only changes together with the model itself.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Abilities {
    chat: Option<bool>,
    tools: Option<bool>,
    vision: Option<bool>,
    context: Option<u64>,
    /// Runs on Ollama's own computers.
    away: bool,
}

pub type Known = Arc<Mutex<HashMap<String, Abilities>>>;

/// A model this app loaded in LM Studio, to be unloaded again.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Loaded {
    pub base: String,
    pub model: String,
    pub instance: String,
    pub context: u64,
}

/// A model this app is just loading in LM Studio.
#[derive(Clone)]
pub struct Loading {
    pub target: Target,
    pub model: String,
    pub context: u64,
    /// The copies there were before.
    pub before: Vec<String>,
}

fn text<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str).filter(|s| !s.trim().is_empty())
}

/// A model's id, when it's one that can be chosen.
fn id<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    text(v, key).filter(|s| s.len() <= MAX_MODEL && !s.contains(char::is_control))
}

fn label(v: &Value, key: &str, id: &str) -> String {
    text(v, key).unwrap_or(id).chars().filter(|c| !c.is_control()).take(100).collect()
}

fn list<'a>(v: &'a Value, key: &str) -> Option<&'a Vec<Value>> {
    v.get(key).and_then(Value::as_array)
}

fn number(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64).filter(|n| *n > 0)
}

/// Whether a list has a word in it; None without a list.
fn has(v: Option<&Value>, word: &str) -> Option<bool> {
    v.and_then(Value::as_array).map(|a| a.iter().any(|x| x.as_str() == Some(word)))
}

/// Ollama's cloud models are in the same list and answer at the same address.
fn away(v: &Value) -> bool {
    ["remote_host", "remote_model"].iter().any(|k| text(v, k).is_some())
}

/// Looks whether an AI program on this PC answers.
pub async fn look(t: &Target) -> Found {
    if t.service == Service::Unsloth {
        return Found { service: t.service, running: is_unsloth(t, t.limits.look).await, port: port_of(&t.base), problem: None };
    }
    let path = if t.service == Service::Ollama { "/api/tags" } else { "/api/v1/models" };
    let r = t.ask(path, None, "", t.limits.look).await;
    let (running, problem) = match r {
        Ok(v) if list(&v, "models").is_some() => (true, None),
        // An older LM Studio doesn't know this question, but it's there.
        Ok(_) if t.service == Service::LmStudio => (true, None),
        Err(p) if t.service == Service::LmStudio && p.kind == Kind::NoModel => (true, None),
        Ok(_) => (false, Some(t.about("").not_understood())),
        Err(p) => match p.kind {
            Kind::NotRunning => (false, None),
            Kind::NoKey | Kind::WrongKey | Kind::Busy | Kind::NoAccess => (true, Some(p)),
            _ => (false, Some(p)),
        },
    };
    Found { service: t.service, running, port: port_of(&t.base), problem }
}

pub async fn models(t: &Target, known: &Known) -> Outcome<Vec<Model>> {
    let mut found = match t.service {
        Service::Ollama => ollama_models(t, known).await?,
        Service::LmStudio => match lm_studio_list(t).await? {
            Some(all) => all.iter().filter_map(lm_studio_model).collect(),
            // An older version: only the names.
            None => {
                let v = t.ask("/v1/models", None, "", t.limits.ask).await?;
                list(&v, "data").ok_or_else(|| t.about("").not_understood())?.iter().filter_map(other_model).collect()
            }
        },
        Service::Unsloth => unsloth_list(t).await?.iter().filter_map(unsloth_model).collect(),
        Service::Claude => {
            let v = t.ask("/v1/models?limit=1000", None, "", t.limits.ask).await?;
            claude_models(list(&v, "data").ok_or_else(|| t.about("").not_understood())?)
        }
        Service::Other => {
            let v = t.ask("/models", None, "", t.limits.ask).await?;
            // Some services send the list without anything around it.
            let all = list(&v, "data").or_else(|| v.as_array()).ok_or_else(|| t.about("").not_understood())?;
            all.iter().filter_map(other_model).collect()
        }
    };
    found.truncate(MAX_MODELS);
    Ok(found)
}

fn claude_models(all: &[Value]) -> Vec<Model> {
    const FIRST: [&str; 3] = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"];
    let mut out: Vec<Model> = all
        .iter()
        .filter(|m| text(m, "lifecycle").is_none_or(|l| l == "active"))
        .filter_map(|m| {
            let id = id(m, "id")?;
            Some(Model {
                id: id.into(),
                name: label(m, "display_name", id),
                tools: Some(true),
                vision: m.pointer("/capabilities/image_input/supported").and_then(Value::as_bool),
                context: number(m, "max_input_tokens"),
                loaded: None,
            })
        })
        .collect();
    out.sort_by_key(|m| FIRST.iter().position(|f| *f == m.id).unwrap_or(FIRST.len()));
    out
}

/// A model in the list of an OpenAI-like service. Most say only its name; some (OpenRouter, Mistral)
/// also what it can do.
fn other_model(m: &Value) -> Option<Model> {
    let id = id(m, "id")?;
    let able = |key: &str| m.pointer(&format!("/capabilities/{key}")).and_then(Value::as_bool);
    Some(Model {
        id: id.into(),
        name: label(m, "name", id),
        tools: has(m.get("supported_parameters"), "tools").or_else(|| able("function_calling")),
        vision: has(m.pointer("/architecture/input_modalities"), "image").or_else(|| able("vision")),
        context: number(m, "context_length").or_else(|| number(m, "max_context_length")),
        loaded: None,
    })
}

// ---- Ollama -------------------------------------------------------------------------------

async fn ollama_models(t: &Target, known: &Known) -> Outcome<Vec<Model>> {
    let v = t.ask("/api/tags", None, "", t.limits.ask).await?;
    let all: Vec<&Value> = list(&v, "models").ok_or_else(|| t.about("").not_understood())?.iter().filter(|m| !away(m)).take(MAX_MODELS).collect();
    let few = Arc::new(Semaphore::new(AT_ONCE));
    let mut asked = JoinSet::new();
    for (i, m) in all.iter().enumerate() {
        let Some(id) = id(m, "model").or_else(|| id(m, "name")) else { continue };
        let (t, known, few, id, digest) = (t.clone(), known.clone(), few.clone(), id.to_string(), text(m, "digest").map(str::to_string));
        asked.spawn(async move {
            let _one = few.acquire().await;
            let before = digest.as_ref().and_then(|d| known.lock().ok()?.get(d).copied());
            let able = match before {
                Some(a) => a,
                None => match abilities(&t, &id).await {
                    Ok(a) => {
                        if let (Some(d), Ok(mut k)) = (digest, known.lock()) {
                            k.insert(d, a);
                        }
                        a
                    }
                    // Gone meanwhile, or too slow: still a model, with nothing known about it.
                    Err(_) => Abilities::default(),
                },
            };
            (i, id, able)
        });
    }
    let mut out = Vec::new();
    while let Some(r) = asked.join_next().await {
        out.extend(r.ok());
    }
    out.sort_by_key(|(i, ..)| *i);
    Ok(out
        .into_iter()
        // Models that only turn text into numbers can't chat.
        .filter(|(_, _, a)| !a.away && a.chat != Some(false))
        .map(|(i, id, a)| Model { name: label(all[i], "name", &id), id, tools: a.tools, vision: a.vision, context: a.context, loaded: None })
        .collect())
}

async fn abilities(t: &Target, model: &str) -> Outcome<Abilities> {
    let v = t.ask("/api/show", Some(json!({ "model": model })), model, t.limits.ask).await?;
    let able = v.get("capabilities");
    let info = v.get("model_info").and_then(Value::as_object);
    let kind = info.and_then(|i| i.get("general.architecture")).and_then(Value::as_str);
    let context = info.zip(kind).and_then(|(i, k)| i.get(&format!("{k}.context_length"))).and_then(Value::as_u64).filter(|n| *n > 0);
    Ok(Abilities { chat: has(able, "completion"), tools: has(able, "tools"), vision: has(able, "vision"), context, away: away(&v) })
}

/// Checks a model of Ollama and gives the tokens to ask for. Ollama itself loads it with the request.
pub async fn ollama_ready(t: &Target, model: &str, wanted: u64) -> Outcome<u64> {
    let a = abilities(t, model).await?;
    if a.away {
        return Err(Problem::new(Kind::NoModel, "This model runs online, not on this PC. Choose another model in Settings > AI."));
    }
    if a.tools == Some(false) {
        return Err(t.about(model).no_tools());
    }
    enough(t, model, a.context, wanted)
}

/// As many tokens as wanted, or as the model can take when that is fewer.
fn enough(t: &Target, model: &str, most: Option<u64>, wanted: u64) -> Outcome<u64> {
    match most {
        Some(m) if m < MIN_CONTEXT => Err(t.about(model).small_model(m)),
        m => Ok(wanted.max(MIN_CONTEXT).min(m.unwrap_or(u64::MAX))),
    }
}

/// After an answer: whether Ollama really worked with as many tokens as it was asked for. With fewer
/// it forgets the start of the conversation without a word. When it doesn't say, that's no problem.
pub async fn ollama_kept_its_word(t: &Target, model: &str, asked: u64) -> Outcome<()> {
    let Ok(v) = t.ask("/api/ps", None, model, t.limits.look).await else { return Ok(()) };
    let full = |n: &str| if n.contains(':') { n.to_string() } else { format!("{n}:latest") };
    let real = list(&v, "models").and_then(|l| l.iter().find(|m| ["model", "name"].iter().any(|k| text(m, k).is_some_and(|n| full(n) == full(model))))).and_then(|m| number(m, "context_length"));
    match real {
        Some(n) if n < asked => Err(Problem::new(Kind::TooLong, format!("Ollama gave this model room for only {n} tokens instead of {asked}, so it can miss part of your request. Close other programs that use the graphics card, or choose a smaller model."))),
        _ => Ok(()),
    }
}

// ---- LM Studio ----------------------------------------------------------------------------

/// Every model in LM Studio; None for an older version that can't say more than their names.
async fn lm_studio_list(t: &Target) -> Outcome<Option<Vec<Value>>> {
    match t.ask("/api/v1/models", None, "", t.limits.ask).await {
        // Older versions answer an unknown question with an error, not always with a 404.
        Ok(v) => Ok(list(&v, "models").cloned()),
        Err(p) if p.kind == Kind::NoModel => Ok(None),
        Err(p) => Err(p),
    }
}

/// The tokens each loaded copy of a model has, with the copy's name.
fn instances(m: &Value) -> Vec<(&str, u64)> {
    list(m, "loaded_instances").into_iter().flatten().filter_map(|i| Some((text(i, "id")?, i.pointer("/config/context_length").and_then(Value::as_u64)?))).collect()
}

/// The copy that answers when the model is asked for by its name: the one with that name, else any,
/// so the smallest counts.
fn answering<'a>(key: &str, m: &'a Value) -> Option<(&'a str, u64)> {
    let all = instances(m);
    all.iter().find(|(i, _)| *i == key).or_else(|| all.iter().min_by_key(|(_, c)| *c)).copied()
}

fn lm_studio_model(m: &Value) -> Option<Model> {
    let id = id(m, "key")?;
    if text(m, "type").is_some_and(|t| t != "llm") {
        return None;
    }
    let able = |key: &str| m.pointer(&format!("/capabilities/{key}")).and_then(Value::as_bool);
    Some(Model {
        id: id.into(),
        name: label(m, "display_name", id),
        tools: able("trained_for_tool_use"),
        vision: able("vision"),
        context: number(m, "max_context_length"),
        loaded: Some(answering(id, m).map_or(0, |(_, c)| c)),
    })
}

/// What has to happen before a model of LM Studio can be used.
#[derive(Debug, PartialEq)]
pub enum Step {
    /// Loaded, with this many tokens. None: an older version that doesn't say.
    Use(Option<u64>),
    /// Load it with this many, after unloading our own copy with fewer. `before` are the other copies.
    Load { context: u64, unload_ours: bool, before: Vec<String> },
}

/// Whether the copy this app loaded is still there. The user can have unloaded it and loaded the model
/// again under the same name; only the tokens can tell those apart.
fn still_ours(all: &[Value], o: &Loaded) -> bool {
    all.iter().filter(|m| text(m, "key") == Some(&o.model)).any(|m| instances(m).contains(&(o.instance.as_str(), o.context)))
}

/// Looks at a model of LM Studio. `ours` is the copy this app loaded, if any; it's forgotten when it's
/// gone. A copy the user loaded is never touched.
pub async fn lm_studio_step(t: &Target, model: &str, wanted: u64, ours: &mut Option<Loaded>) -> Outcome<Step> {
    let Some(all) = lm_studio_list(t).await? else { return Ok(Step::Use(None)) };
    ours.take_if(|o| o.base == t.base && !still_ours(&all, o));
    let about = t.about(model);
    let m = all.iter().find(|m| text(m, "key") == Some(model)).ok_or_else(|| about.no_model())?;
    if m.pointer("/capabilities/trained_for_tool_use").and_then(Value::as_bool) == Some(false) {
        return Err(about.no_tools());
    }
    let context = enough(t, model, number(m, "max_context_length"), wanted)?;
    match answering(model, m) {
        None => Ok(Step::Load { context, unload_ours: false, before: Vec::new() }),
        Some((_, has)) if has >= context => Ok(Step::Use(Some(has))),
        Some((id, _)) if ours.as_ref().is_some_and(|o| o.instance == id && o.base == t.base) => {
            let before = instances(m).into_iter().filter(|(i, _)| *i != id).map(|(i, _)| i.to_string()).collect();
            Ok(Step::Load { context, unload_ours: true, before })
        }
        Some((_, has)) if has >= MIN_CONTEXT => Ok(Step::Use(Some(has))),
        Some((_, has)) => Err(Problem::new(
            Kind::TooLong,
            format!("You loaded this model in LM Studio with room for only {has} tokens, and the editor's tools need {MIN_CONTEXT}. Unload it there, and the app loads it with enough."),
        )),
    }
}

/// Loads a model in LM Studio. The answer has the copy's name, which is needed to unload it.
pub async fn load(t: &Target, model: String, context: u64) -> Outcome<Loaded> {
    let ask = json!({ "model": model, "context_length": context, "echo_load_config": true });
    let v = t.ask("/api/v1/models/load", Some(ask), &model, LOAD).await.map_err(|p| match p.kind {
        Kind::Busy | Kind::Other => Problem::other("LM Studio couldn't load this model. It may need more memory than there is. Close other programs, or choose a smaller model."),
        _ => p,
    })?;
    let instance = text(&v, "instance_id").ok_or_else(|| t.about(&model).not_understood())?.to_string();
    let context = v.pointer("/load_config/context_length").and_then(Value::as_u64).unwrap_or(context);
    Ok(Loaded { base: t.base.clone(), model, instance, context })
}

/// Unloads a copy this app loaded, when it's still there. When that fails there is nothing left to do
/// about it.
pub async fn unload(t: &Target, l: &Loaded) {
    if let Ok(Some(all)) = lm_studio_list(t).await
        && still_ours(&all, l)
    {
        let _ = t.ask("/api/v1/models/unload", Some(json!({ "instance_id": l.instance })), &l.model, t.limits.ask).await;
    }
}

/// The copy a loading that hasn't answered yet has made, when LM Studio shows it already.
pub async fn half_loaded(l: &Loading) -> Option<Loaded> {
    let all = lm_studio_list(&l.target).await.ok()??;
    let m = all.iter().find(|m| text(m, "key") == Some(&l.model))?;
    let (id, context) = instances(m).into_iter().find(|(id, c)| *c == l.context && !l.before.iter().any(|b| b == id))?;
    Some(Loaded { base: l.target.base.clone(), model: l.model.clone(), instance: id.into(), context })
}

// ---- Unsloth ------------------------------------------------------------------------------

/// Whether Unsloth answers. Other programs (Jupyter) like the same port, so it has to say its name,
/// and the key isn't sent along before it has.
async fn is_unsloth(t: &Target, wait: Duration) -> bool {
    let t = Target { key: None, ..t.clone() };
    // The second one is for older versions.
    for path in ["/api/liveness", "/api/health"] {
        if let Ok(v) = t.ask(path, None, "", wait).await {
            return text(&v, "service").is_some_and(|s| s.to_lowercase().contains("unsloth"));
        }
    }
    false
}

/// Before anything is sent with the key: closed since, another program can have Unsloth's port, and that
/// one gets neither the key nor what the user asks. (Busy with an answer Unsloth can be slow, so it gets
/// the time of any question.)
pub async fn still_unsloth(t: &Target) -> Outcome<()> {
    if is_unsloth(t, t.limits.ask).await { Ok(()) } else { Err(t.about("").unreachable()) }
}

async fn unsloth_list(t: &Target) -> Outcome<Vec<Value>> {
    still_unsloth(t).await?;
    let v = t.ask("/v1/models", None, "", t.limits.ask).await?;
    list(&v, "data").cloned().ok_or_else(|| t.about("").not_understood())
}

/// Unsloth can pass requests on to online services its user connected: not "on this PC" either.
fn passed_on(m: &Value) -> bool {
    text(m, "owned_by") == Some("unsloth-connection")
}

fn unsloth_able(m: &Value, key: &str) -> Option<bool> {
    m.pointer(&format!("/capabilities/{key}")).and_then(Value::as_bool)
}

fn unsloth_model(m: &Value) -> Option<Model> {
    let id = id(m, "id")?;
    // Models for pictures, video and sound have a task.
    if passed_on(m) || text(m, "task").is_some_and(|t| t != "text-generation") {
        return None;
    }
    let loaded = match m.get("loaded").and_then(Value::as_bool) {
        Some(false) => Some(0),
        _ => number(m, "context_length"),
    };
    Some(Model {
        id: id.into(),
        name: label(m, "display_name", id),
        tools: unsloth_able(m, "tools"),
        vision: unsloth_able(m, "vision"),
        context: number(m, "max_context_length").or_else(|| number(m, "context_length")),
        loaded,
    })
}

/// Checks a model of Unsloth, and gives the tokens it's loaded with. One that isn't loaded is asked
/// all the same: Unsloth loads it by itself when its user allowed that, and says so when not.
pub async fn unsloth_ready(t: &Target, model: &str) -> Outcome<Option<u64>> {
    let all = unsloth_list(t).await?;
    let about = t.about(model);
    let m = all.iter().find(|m| text(m, "id") == Some(model)).ok_or_else(|| about.no_model())?;
    if passed_on(m) {
        return Err(Problem::new(Kind::NoModel, "This model runs online, not on this PC. Choose another model in Settings > AI."));
    }
    if unsloth_able(m, "tools") == Some(false) {
        return Err(about.no_tools());
    }
    match unsloth_model(m).and_then(|m| m.loaded).filter(|n| *n > 0) {
        Some(has) if has < MIN_CONTEXT => Err(Problem::new(
            Kind::TooLong,
            format!("This model is loaded in Unsloth with room for only {has} tokens, and the editor's tools need {MIN_CONTEXT}. Load it there again with a longer context."),
        )),
        has => Ok(has),
    }
}
