// What went wrong, in our own words. A service's own text can repeat the key or a file path, so it
// is never shown, logged or returned: it only helps to choose one of the sentences here.

use super::service::{MIN_CONTEXT, Service};
use serde::Serialize;
use serde_json::Value;

/// The same names as ChatProblemKind in api.ts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Offline,
    NotRunning,
    WrongKey,
    NoKey,
    NoAccess,
    NoCredit,
    TooMany,
    NoModel,
    NoTools,
    NoPictures,
    /// The same request may work with reasoning_effort "none".
    Reasoning,
    TooLong,
    Busy,
    Slow,
    CutOff,
    Redirect,
    NotUnderstood,
    SettingsChanged,
    Other,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub kind: Kind,
    pub text: String,
    /// Seconds to wait, when the service said so.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_after: Option<u32>,
}

pub type Outcome<T> = Result<T, Problem>;

impl Problem {
    pub fn new(kind: Kind, text: impl Into<String>) -> Self {
        Self { kind, text: text.into(), retry_after: None }
    }

    pub fn other(text: impl Into<String>) -> Self {
        Self::new(Kind::Other, text)
    }

    /// The page asked for something it never should: a mistake in the app, not of the user.
    pub fn our_mistake() -> Self {
        Self::other("The app made a request that isn't right, so nothing was sent. Please report this.")
    }

    pub fn settings_changed() -> Self {
        Self::new(Kind::SettingsChanged, "The AI was changed in Settings, so this request was ended.")
    }

    pub fn stopped() -> Self {
        Self::other("This request was stopped.")
    }

    pub fn replaced() -> Self {
        Self::other("A newer request took the place of this one.")
    }

    pub fn no_model_chosen() -> Self {
        Self::new(Kind::NoModel, "No model is chosen yet. Choose one in Settings > AI.")
    }

    pub fn no_pictures_allowed() -> Self {
        Self::new(Kind::NoPictures, "The AI may not see the preview, so nothing was sent. You can change that in Settings > AI.")
    }

    pub fn request_too_long() -> Self {
        Self::new(Kind::TooLong, "This request is too long to send. Start a new chat and try again.")
    }
}

/// What is known about a request, to choose the right sentence when it fails.
#[derive(Clone, Copy)]
pub struct About<'a> {
    pub service: Service,
    /// On this PC (also an 'other' address here).
    pub local: bool,
    pub model: &'a str,
    pub sent_key: bool,
    pub sent_pictures: bool,
    /// The AI was asked not to think first.
    pub no_reasoning: bool,
}

impl About<'_> {
    fn name(&self) -> &'static str {
        self.service.name()
    }

    /// The name at the start of a sentence.
    fn start(&self) -> &'static str {
        if self.service == Service::Other { "The AI service" } else { self.service.name() }
    }

    /// Nothing answers.
    pub fn unreachable(&self) -> Problem {
        match self.service {
            Service::Ollama => Problem::new(Kind::NotRunning, "Ollama isn't running. Start it and try again."),
            Service::LmStudio => Problem::new(Kind::NotRunning, "LM Studio isn't running. Start its local server and try again."),
            Service::Unsloth => Problem::new(Kind::NotRunning, "Unsloth isn't running. Start Unsloth Studio and try again."),
            Service::Other if self.local => Problem::new(Kind::NotRunning, "Nothing answers at this address on your PC. Start the AI program and try again."),
            _ => Problem::new(Kind::Offline, format!("Couldn't reach {}. Check your internet connection and try again.", self.name())),
        }
    }

    pub fn slow(&self) -> Problem {
        Problem::new(
            Kind::Slow,
            if self.local { "The model took too long to answer. Try again, or choose a smaller model.".into() } else { format!("{} took too long to answer. Try again.", self.start()) },
        )
    }

    /// Says only what happened to the connection: the page knows what was changed before it.
    pub fn cut_off(&self) -> Problem {
        Problem::new(Kind::CutOff, "The answer was cut off.")
    }

    pub fn redirect(&self) -> Problem {
        Problem::new(Kind::Redirect, "This address sends requests somewhere else, so nothing was sent on. Check the address.")
    }

    pub fn not_understood(&self) -> Problem {
        let more = if self.service == Service::Other { " Check the address." } else { "" };
        Problem::new(Kind::NotUnderstood, format!("{} sent an answer the app doesn't understand.{more}", self.start()))
    }

    pub fn no_model(&self) -> Problem {
        let more = match self.service {
            Service::Other => ", or check the address",
            _ => "",
        };
        if self.model.is_empty() {
            return Problem::new(Kind::NoModel, format!("{} doesn't know this request. Check the address.", self.start()));
        }
        Problem::new(Kind::NoModel, format!("{} doesn't have the model {}. Choose another in Settings > AI{more}.", self.start(), self.model))
    }

    /// The program on this PC has the model, but not in memory.
    fn not_loaded(&self) -> Problem {
        Problem::new(
            Kind::NoModel,
            match self.service {
                Service::Unsloth => "This model isn't loaded in Unsloth. Load it there, or turn on \"Switch model by request\" in Unsloth under Settings > API. Then try again.",
                _ => "The AI program at this address has no model loaded. Load one there and try again.",
            },
        )
    }

    pub fn no_tools(&self) -> Problem {
        Problem::new(Kind::NoTools, "This model can't use the editor's tools. Choose another model.")
    }

    /// OpenAI's newer models only use tools at this address when they don't think first, and some not
    /// even then.
    fn no_reasoning_with_tools(&self, e: &Said) -> Option<Problem> {
        if self.service != Service::Other || !(e.reasoning() || e.elsewhere()) {
            return None;
        }
        // The usual answer names both ways out: the other address, and "none".
        let may_help = e.reasoning() && !self.no_reasoning && (!e.elsewhere() || e.says(&["none"]));
        Some(if may_help {
            Problem::new(Kind::Reasoning, "This model can't think first and use the editor's tools as well. Choose another model.")
        } else {
            Problem::new(Kind::NoTools, "This model can't use the editor's tools here. Choose another model.")
        })
    }

    pub fn no_key(&self) -> Problem {
        Problem::new(
            Kind::NoKey,
            match self.service {
                Service::LmStudio => "LM Studio asks for a token. Add it in Settings > AI, or turn that off in LM Studio.".into(),
                Service::Unsloth => "Unsloth needs a key. Make one in Unsloth under Settings > API, then add it in Settings > AI.".into(),
                _ => format!("{} needs a key. Add it in Settings > AI.", self.start()),
            },
        )
    }

    /// The model itself can't hold enough.
    pub fn small_model(&self, most: u64) -> Problem {
        Problem::new(Kind::NoModel, format!("This model can only work with {most} tokens at once, and the editor's tools need {MIN_CONTEXT}. Choose another model."))
    }

    fn no_credit(&self) -> Problem {
        Problem::new(Kind::NoCredit, format!("There's no credit left, or a spending limit was reached. Check your account at {}.", self.name()))
    }

    fn too_many(&self, wait: Option<u32>) -> Problem {
        let when = match wait {
            Some(1) => "in a second".into(),
            Some(n) => format!("in {n} seconds"),
            None => "in a minute".into(),
        };
        Problem { retry_after: wait, ..Problem::new(Kind::TooMany, format!("Too many requests right now. Try again {when}.")) }
    }

    fn busy(&self, wait: Option<u32>) -> Problem {
        let more = if self.local { "Try again, or choose a smaller model." } else { "Try again in a moment." };
        Problem { retry_after: wait, ..Problem::new(Kind::Busy, format!("{} can't answer right now. {more}", self.start())) }
    }

    fn too_long(&self) -> Problem {
        Problem::new(Kind::TooLong, "This is too much for the model at once. Start a new chat, or choose a model that can take more.")
    }

    /// The service answered with an error status. `retry_after` is that header as it came.
    pub fn refused(&self, status: u16, body: &Value, retry_after: Option<&str>) -> Problem {
        let wait = retry_after.and_then(|s| s.trim().parse::<u32>().ok()).filter(|n| (1..=3600).contains(n));
        let e = Said::from(body);
        if (300..400).contains(&status) {
            return self.redirect();
        }
        if status == 402 || e.no_credit() {
            return self.no_credit();
        }
        // Ollama has no keys, so there it says nothing about one.
        if status == 401 && self.service != Service::Ollama {
            return match self.service {
                _ if !self.sent_key => self.no_key(),
                Service::LmStudio => Problem::new(Kind::WrongKey, "LM Studio didn't accept the token. Check it in Settings > AI, or turn that off in LM Studio."),
                Service::Unsloth => Problem::new(Kind::WrongKey, "Unsloth didn't accept the key. Check it in Settings > AI, or make a new one in Unsloth under Settings > API."),
                _ => Problem::new(Kind::WrongKey, format!("{} didn't accept the key. Check it in Settings > AI.", self.start())),
            };
        }
        // A known phrase may choose the sentence: these have no code of their own everywhere.
        if status == 413 || (matches!(status, 400 | 422 | 500) && e.too_long()) || (status == 429 && e.too_much_at_once()) {
            return self.too_long();
        }
        if self.service == Service::Unsloth && e.codes.iter().any(|c| c == "model_switch_failed") {
            return Problem::other("Unsloth couldn't load this model. It may need more memory than there is. Load it in Unsloth, or choose a smaller model.");
        }
        if self.local && matches!(status, 400 | 404 | 503) && matches!(self.service, Service::Unsloth | Service::Other) && e.not_loaded() {
            return self.not_loaded();
        }
        if matches!(status, 400 | 404 | 422 | 501) {
            if let Some(p) = self.no_reasoning_with_tools(&e) {
                return p;
            }
            if e.no_tools() {
                return self.no_tools();
            }
            if self.sent_pictures && e.no_pictures() {
                return Problem::new(Kind::NoPictures, "This model doesn't understand pictures. Turn off \"see the preview\" in Settings > AI, or choose another model.");
            }
        }
        match status {
            403 if self.sent_key => Problem::new(Kind::NoAccess, "This key isn't allowed to use this model."),
            403 => Problem::new(Kind::NoAccess, format!("{} doesn't allow this.", self.start())),
            404 => self.no_model(),
            408 => self.slow(),
            429 => self.too_many(wait),
            500 | 502 | 503 | 504 | 529 => self.busy(wait),
            400 if self.service == Service::Claude => Problem::other("Claude turned the request down (error 400). If you set a spending limit, check it."),
            _ => Problem::other(format!("{} turned the request down (error {status}).", self.start())),
        }
    }

    /// An error in the middle of an answer that began well, where there is no status to go by.
    pub fn broke(&self, item: &Value) -> Problem {
        let e = Said::from(item);
        let status = e.status.or_else(|| {
            let has = |list: &[&str]| e.codes.iter().any(|c| list.iter().any(|l| c.contains(l)));
            Some(match () {
                _ if has(&["overloaded", "api_error", "server_error", "unavailable", "internal"]) => 503,
                _ if has(&["rate_limit", "too_many"]) => 429,
                _ if has(&["timeout"]) => 408,
                _ if has(&["authentication"]) => 401,
                _ if has(&["permission"]) => 403,
                _ if has(&["not_found"]) => 404,
                _ if e.too_long() || e.no_tools() || e.no_pictures() || e.reasoning() || e.elsewhere() => 400,
                _ => return None,
            })
        });
        match status {
            Some(s) => self.refused(s, item, None),
            None if e.no_credit() => self.no_credit(),
            None => Problem::other(format!("{} stopped with an error. Try again.", self.start())),
        }
    }
}

/// The parts of an error answer that are compared with known values.
struct Said {
    status: Option<u16>,
    codes: Vec<String>,
    /// The part of the request the error is about.
    field: Option<String>,
    /// In small letters. Only ever searched.
    message: String,
}

impl Said {
    fn from(body: &Value) -> Self {
        // {"error": "text"}, {"error": {...}}, or a list with one of these.
        let body = body.get(0).unwrap_or(body);
        let e = body.get("error").unwrap_or(body);
        let low = |v: Option<&Value>| v.and_then(Value::as_str).map(str::to_lowercase);
        let codes = [e.get("type"), e.get("code"), e.get("status"), e.pointer("/details/error_code")].into_iter().filter_map(low).collect();
        let status = e.get("code").or_else(|| e.get("status")).and_then(Value::as_u64).filter(|n| (400..600).contains(n)).map(|n| n as u16);
        let message = low(Some(e)).or_else(|| low(e.get("message"))).or_else(|| low(body.get("message"))).unwrap_or_default();
        Self { status, codes, field: low(e.get("param")), message }
    }

    fn no_credit(&self) -> bool {
        const EXACT: [&str; 6] = ["enforced_spend_limit_reached", "credit_balance_exhausted", "insufficient_quota", "insufficient_credits", "billing_error", "billing_hard_limit_reached"];
        self.codes.iter().any(|c| EXACT.contains(&c.as_str()) || c.ends_with("_spend_limit_exceeded") || c.ends_with("_usage_limit_exceeded"))
    }

    fn says(&self, phrases: &[&str]) -> bool {
        phrases.iter().any(|p| self.message.contains(p))
    }

    fn too_long(&self) -> bool {
        self.codes.iter().any(|c| c == "context_length_exceeded" || c == "exceed_context_size_error")
            || self.says(&["prompt is too long", "prompt too long", "input is too long", "input too long", "context length", "context window", "context size", "maximum context"])
    }

    /// More tokens than the account may use in a minute: waiting never helps, asking for less does.
    fn too_much_at_once(&self) -> bool {
        self.says(&["request too large", "tokens must be reduced"])
    }

    fn reasoning(&self) -> bool {
        self.field.as_deref().is_some_and(|f| matches!(f, "reasoning_effort" | "reasoning.effort")) || self.says(&["reasoning_effort", "reasoning.effort"])
    }

    /// The model only works at an address this app doesn't use.
    fn elsewhere(&self) -> bool {
        self.says(&["v1/responses", "responses api"])
    }

    fn not_loaded(&self) -> bool {
        self.says(&["no model loaded", "no model is loaded", "no gguf model loaded", "is not loaded", "but not loaded"])
    }

    fn no_tools(&self) -> bool {
        self.says(&["support tool", "support function call", "tools are not supported", "tool use is not supported", "tool calling is not supported"])
    }

    fn no_pictures(&self) -> bool {
        self.says(&["support image", "support vision", "image input", "images are not supported", "image_url", "vision", "multimodal"])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn about(service: Service) -> About<'static> {
        About { service, local: service.is_local(), model: "some-model", sent_key: true, sent_pictures: false, no_reasoning: false }
    }

    #[test]
    fn each_status_has_its_own_sentence() {
        let nothing = Value::Null;
        for (service, status, body, kind, words) in [
            (Service::Claude, 307, nothing.clone(), Kind::Redirect, "somewhere else"),
            (Service::Claude, 400, nothing.clone(), Kind::Other, "error 400). If you set a spending limit"),
            (Service::Other, 400, nothing.clone(), Kind::Other, "The AI service turned the request down (error 400)."),
            (Service::Claude, 401, nothing.clone(), Kind::WrongKey, "Claude didn't accept the key"),
            (Service::LmStudio, 401, nothing.clone(), Kind::WrongKey, "token"),
            (Service::Unsloth, 401, nothing.clone(), Kind::WrongKey, "make a new one in Unsloth"),
            (Service::Unsloth, 404, nothing.clone(), Kind::NoModel, "Unsloth doesn't have the model some-model."),
            // What Unsloth answers without a loaded model, with another one loaded, and when it can't load one.
            (Service::Unsloth, 400, json!({ "error": { "message": "No model loaded. Call POST /models/load first. Or enable Model auto-switch (Settings > API) to load a requested model automatically.", "type": "invalid_request_error" } }), Kind::NoModel, "isn't loaded in Unsloth"),
            (Service::Unsloth, 404, json!({ "error": { "message": "The model 'x' is downloaded but not loaded, and 'Switch model by request' is off, so this server can only serve the loaded model.", "code": "model_not_found" } }), Kind::NoModel, "isn't loaded in Unsloth"),
            (Service::Unsloth, 503, json!({ "error": { "message": "The model 'x' is downloaded, but this server could not switch to it.", "code": "model_switch_failed" } }), Kind::Other, "couldn't load this model"),
            (Service::Claude, 402, nothing.clone(), Kind::NoCredit, "at Claude"),
            (Service::Claude, 403, nothing.clone(), Kind::NoAccess, "isn't allowed"),
            (Service::Claude, 404, nothing.clone(), Kind::NoModel, "Claude doesn't have the model some-model."),
            (Service::Other, 404, nothing.clone(), Kind::NoModel, "or check the address"),
            (Service::Other, 408, nothing.clone(), Kind::Slow, "too long to answer"),
            (Service::Claude, 413, nothing.clone(), Kind::TooLong, "too much"),
            (Service::Claude, 418, nothing.clone(), Kind::Other, "(error 418)"),
            (Service::Claude, 429, json!({ "error": { "type": "rate_limit_error" } }), Kind::TooMany, "in a minute"),
            (Service::Claude, 429, json!({ "error": { "type": "rate_limit_error", "details": { "error_code": "enforced_spend_limit_reached" } } }), Kind::NoCredit, "spending limit"),
            (Service::Other, 429, json!({ "error": { "code": "credit_balance_exhausted" } }), Kind::NoCredit, "credit"),
            (Service::Other, 429, json!({ "error": { "type": "insufficient_quota" } }), Kind::NoCredit, "credit"),
            (Service::Other, 429, json!({ "error": { "code": "project_spend_limit_exceeded" } }), Kind::NoCredit, "credit"),
            (Service::Other, 429, json!([{ "error": { "code": "organization_usage_limit_exceeded" } }]), Kind::NoCredit, "credit"),
            (Service::Other, 429, json!({ "error": { "message": "Request too large for x on tokens per min (TPM): Limit 10000, Requested 19000.", "code": "rate_limit_exceeded" } }), Kind::TooLong, "too much"),
            (Service::Claude, 500, nothing.clone(), Kind::Busy, "right now"),
            (Service::Claude, 502, nothing.clone(), Kind::Busy, "right now"),
            (Service::Ollama, 503, nothing.clone(), Kind::Busy, "smaller model"),
            (Service::Claude, 504, nothing.clone(), Kind::Busy, "right now"),
            (Service::Claude, 529, nothing.clone(), Kind::Busy, "Claude can't answer right now"),
            (Service::Ollama, 400, json!({ "error": "registry.ollama.ai/library/x does not support tools" }), Kind::NoTools, "can't use the editor's tools"),
            (Service::Other, 404, json!({ "error": { "message": "No endpoints found that support tool use" } }), Kind::NoTools, "can't use the editor's tools"),
            (Service::Ollama, 400, json!({ "error": "prompt too long; exceeded max context length by 12 tokens" }), Kind::TooLong, "too much"),
            (Service::Other, 400, json!({ "error": { "code": "context_length_exceeded" } }), Kind::TooLong, "too much"),
        ] {
            let p = about(service).refused(status, &body, None);
            assert_eq!(p.kind, kind, "{status} {body}: {}", p.text);
            assert!(p.text.contains(words), "{status}: {}", p.text);
        }
    }

    #[test]
    fn without_a_key_a_refusal_asks_for_one() {
        let lm = About { sent_key: false, ..about(Service::LmStudio) }.refused(401, &Value::Null, None);
        assert_eq!(lm.kind, Kind::NoKey);
        assert!(lm.text.contains("asks for a token"));
        assert_eq!(About { sent_key: false, ..about(Service::Other) }.refused(401, &Value::Null, None).kind, Kind::NoKey);
        let unsloth = About { sent_key: false, ..about(Service::Unsloth) }.refused(401, &Value::Null, None);
        assert!(unsloth.kind == Kind::NoKey && unsloth.text.contains("Make one in Unsloth"));
        assert_eq!(About { sent_key: false, ..about(Service::Ollama) }.refused(401, &Value::Null, None).kind, Kind::Other);
    }

    #[test]
    fn a_program_without_a_loaded_model_says_so() {
        // The same program can be used by its address too; only one on this PC has models to load.
        let body = json!({ "error": { "message": "No model loaded. Call POST /models/load first." } });
        let here = About { local: true, ..about(Service::Other) }.refused(400, &body, None);
        assert!(here.kind == Kind::NoModel && here.text.contains("has no model loaded"), "{}", here.text);
        assert_eq!(about(Service::Other).refused(400, &body, None).kind, Kind::Other);
    }

    #[test]
    fn pictures_are_only_blamed_when_there_were_some() {
        let body = json!({ "error": "this model does not support image input" });
        assert_eq!(about(Service::Ollama).refused(400, &body, None).kind, Kind::Other);
        assert_eq!(About { sent_pictures: true, ..about(Service::Ollama) }.refused(400, &body, None).kind, Kind::NoPictures);
    }

    #[test]
    fn models_that_think_first_are_asked_not_to_once() {
        let error = |text: &str, param: Value| json!({ "error": { "message": text, "type": "invalid_request_error", "param": param, "code": null } });
        // What OpenAI answers for GPT-5.6.
        let usual = error("Function tools with reasoning_effort are not supported for gpt-5.6-luna in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.", json!("reasoning_effort"));
        let newer = error("On this model, function tools conflict with the default 'reasoning_effort' in Chat Completions. To disable reasoning in Chat, set 'reasoning_effort' to 'none'. For reasoning across tool turns, check whether /v1/responses supports your model and settings.", Value::Null);
        let only_field = error("Bad request.", json!("reasoning_effort"));
        // Models that need the other address whatever is asked.
        let elsewhere = error("Function tools with reasoning_effort are not supported for this model. Use /v1/responses instead.", json!("reasoning_effort"));
        let never = error("This model is only supported in v1/responses and not in v1/chat/completions.", json!("model"));
        let first = about(Service::Other);
        let again = About { no_reasoning: true, ..first };
        for (status, body, kind) in [(400, &usual, Kind::Reasoning), (400, &newer, Kind::Reasoning), (400, &only_field, Kind::Reasoning), (400, &elsewhere, Kind::NoTools), (404, &never, Kind::NoTools)] {
            assert_eq!(first.refused(status, body, None).kind, kind, "{body}");
            let p = again.refused(status, body, None);
            assert_eq!((p.kind, p.text.as_str()), (Kind::NoTools, "This model can't use the editor's tools here. Choose another model."), "{body}");
        }
        assert_eq!(again.refused(400, &error("Unsupported value: 'none' is not supported with this model.", json!("reasoning_effort")), None).kind, Kind::NoTools);
        assert_eq!(first.broke(&usual).kind, Kind::Reasoning);
        // Other errors stay what they are, and only 'other' services can be asked this.
        assert_eq!(again.refused(400, &error("Bad request.", json!("messages")), None).kind, Kind::Other);
        assert_eq!(first.refused(429, &usual, None).kind, Kind::TooMany);
        assert_eq!(about(Service::LmStudio).refused(400, &usual, None).kind, Kind::Other);
    }

    #[test]
    fn waiting_times_are_only_taken_when_they_make_sense() {
        let wait = |s| about(Service::Claude).refused(429, &Value::Null, Some(s));
        assert_eq!(wait("20").retry_after, Some(20));
        assert!(wait("20").text.contains("in 20 seconds"));
        for odd in ["0", "3601", "-5", "Wed, 21 Oct 2026 07:28:00 GMT", "1e3", ""] {
            assert_eq!(wait(odd).retry_after, None, "{odd}");
        }
        assert_eq!(about(Service::Claude).refused(529, &Value::Null, Some("7")).retry_after, Some(7));
    }

    #[test]
    fn errors_in_the_middle_of_an_answer() {
        for (item, kind) in [
            (json!({ "type": "error", "error": { "type": "overloaded_error", "message": "x" } }), Kind::Busy),
            (json!({ "error": { "code": 429, "message": "x" } }), Kind::TooMany),
            (json!({ "error": { "code": 502, "message": "x" } }), Kind::Busy),
            (json!({ "error": "something broke" }), Kind::Other),
            (json!({ "error": { "type": "insufficient_quota" } }), Kind::NoCredit),
            (json!({ "error": "the prompt is too long" }), Kind::TooLong),
        ] {
            assert_eq!(about(Service::Other).broke(&item).kind, kind, "{item}");
        }
    }

    #[test]
    fn nothing_the_service_wrote_is_in_a_problem() {
        let secret = "sk-SECRET C:\\Users\\someone\\theme";
        for body in [json!({ "error": secret }), json!({ "error": { "message": secret, "type": secret, "code": secret } }), json!([{ "error": { "message": secret } }]), json!(secret)] {
            for status in 300..600 {
                let text = serde_json::to_string(&about(Service::Other).refused(status, &body, Some(secret))).unwrap();
                assert!(!text.contains("SECRET") && !text.contains("someone"), "{text}");
            }
            assert!(!about(Service::Other).broke(&body).text.contains("SECRET"));
        }
    }

    #[test]
    fn problems_look_like_the_page_expects() {
        let p = Problem { retry_after: Some(5), ..Problem::new(Kind::TooMany, "x") };
        assert_eq!(serde_json::to_value(&p).unwrap(), json!({ "kind": "tooMany", "text": "x", "retryAfter": 5 }));
        assert_eq!(serde_json::to_value(Problem::stopped()).unwrap(), json!({ "kind": "other", "text": "This request was stopped." }));
        // Every kind is one api.ts knows.
        let api = include_str!("../../../src/lib/api.ts");
        let kinds = api.split("export type ChatProblemKind =").nth(1).and_then(|s| s.split(';').next()).unwrap();
        for k in [
            Kind::Offline, Kind::NotRunning, Kind::WrongKey, Kind::NoKey, Kind::NoAccess, Kind::NoCredit, Kind::TooMany, Kind::NoModel, Kind::NoTools,
            Kind::NoPictures, Kind::Reasoning, Kind::TooLong, Kind::Busy, Kind::Slow, Kind::CutOff, Kind::Redirect, Kind::NotUnderstood, Kind::SettingsChanged, Kind::Other,
        ] {
            let name = serde_json::to_value(k).unwrap();
            assert!(kinds.contains(&format!("'{}'", name.as_str().unwrap())), "{name}");
        }
    }
}
