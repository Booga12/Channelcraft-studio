// What is chosen in Settings > AI: chat.json in the app's local data folder, next to connector.json.
// There is never a key in it. It is read again for every request, because a second app window is
// another program that can change it.

use super::problem::{Outcome, Problem};
use super::service::Service;
use crate::storage::write_atomic;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Longest name of a model.
pub const MAX_MODEL: usize = 200;

/// What is remembered for one service, also while another one is used.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Kept {
    /// Tidied; None is the usual address.
    pub address: Option<String>,
    pub model: String,
    pub see_preview: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// None: off.
    service: Option<Service>,
    ollama: Kept,
    lmstudio: Kept,
    unsloth: Kept,
    claude: Kept,
    other: Kept,
}

/// The page's ChatChoice.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub service: Option<Service>,
    pub address: Option<String>,
    pub model: String,
    pub see_preview: bool,
}

/// What a request started with (ChatExpected).
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Expected {
    pub service: Service,
    pub address: Option<String>,
    pub model: String,
}

pub fn good_model(id: &str) -> bool {
    id.len() <= MAX_MODEL && !id.contains(char::is_control)
}

impl Settings {
    /// A missing or damaged file means off.
    pub fn load(file: &Path) -> Outcome<Self> {
        let text = match std::fs::read(file) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(_) => return Err(Problem::other("The AI settings couldn't be read. Try again.")),
        };
        let s: Self = serde_json::from_slice(&text).unwrap_or_default();
        Ok(if s.valid() { s } else { Self::default() })
    }

    pub fn save(&self, file: &Path) -> Outcome<()> {
        let text = serde_json::to_vec_pretty(self).unwrap_or_default();
        write_atomic(file, &text).map_err(|_| Problem::other("The AI settings couldn't be saved. Try again."))
    }

    /// Every address is one that could have been chosen (the file can be changed by hand).
    fn valid(&self) -> bool {
        [Service::Ollama, Service::LmStudio, Service::Unsloth, Service::Claude, Service::Other].into_iter().all(|s| {
            let k = self.kept(s);
            let unset = s == Service::Other && k.address.is_none() && self.service != Some(s);
            good_model(&k.model) && (unset || s.tidy(k.address.as_deref()).is_ok_and(|a| a == k.address))
        })
    }

    pub fn kept(&self, s: Service) -> &Kept {
        match s {
            Service::Ollama => &self.ollama,
            Service::LmStudio => &self.lmstudio,
            Service::Unsloth => &self.unsloth,
            Service::Claude => &self.claude,
            Service::Other => &self.other,
        }
    }

    fn kept_mut(&mut self, s: Service) -> &mut Kept {
        match s {
            Service::Ollama => &mut self.ollama,
            Service::LmStudio => &mut self.lmstudio,
            Service::Unsloth => &mut self.unsloth,
            Service::Claude => &mut self.claude,
            Service::Other => &mut self.other,
        }
    }

    /// The service in use, with its address, model and switch.
    pub fn now(&self) -> Option<(Service, &Kept)> {
        self.service.map(|s| (s, self.kept(s)))
    }

    /// The tidied address the page means. Without one: the usual address for the service in use (the
    /// page knows what is chosen there), and for another service the one chosen before. 'Other' has no
    /// usual address, so there it's always the one chosen before.
    pub fn address(&self, s: Service, typed: Option<&str>) -> Outcome<Option<String>> {
        match typed {
            None if (self.service != Some(s) || s == Service::Other) && self.kept(s).address.is_some() => Ok(self.kept(s).address.clone()),
            _ => s.tidy(typed),
        }
    }

    /// The settings after a choice. The switch for pictures never comes along to an online service
    /// (or to another address): there it's off, unless it was switched on for exactly that one before.
    pub fn choose(&self, c: &Choice) -> Outcome<Self> {
        let mut out = self.clone();
        out.service = c.service;
        let Some(s) = c.service else { return Ok(out) };
        let address = self.address(s, c.address.as_deref())?;
        let model = c.model.trim();
        if !good_model(model) {
            return Err(Problem::other("This isn't the name of a model."));
        }
        let old = self.kept(s);
        let same = old.address == address;
        let may_see = s.is_local() || (same && (self.service == Some(s) || old.see_preview));
        *out.kept_mut(s) = Kept { address, model: model.into(), see_preview: c.see_preview && may_see };
        Ok(out)
    }

    /// Whether a request that started with `e` would still go to the same AI.
    pub fn matches(&self, e: &Expected) -> bool {
        self.now().is_some_and(|(s, k)| {
            s == e.service && k.model == e.model && k.address.as_deref() == e.address.as_deref().filter(|_| s != Service::Claude)
        })
    }

    /// Whether another AI is used now than in `old`.
    pub fn other_ai(&self, old: &Self) -> bool {
        let ai = |s: &Self| s.now().map(|(s, k)| (s, k.address.clone(), k.model.clone()));
        ai(self) != ai(old)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choice(service: Option<Service>, address: Option<&str>, model: &str, see_preview: bool) -> Choice {
        Choice { service, address: address.map(Into::into), model: model.into(), see_preview }
    }

    fn dir() -> std::path::PathBuf {
        let mut r = [0u8; 8];
        getrandom::fill(&mut r).unwrap();
        std::env::temp_dir().join(format!("ccs-chat-settings-{:x}", u64::from_le_bytes(r)))
    }

    #[test]
    fn a_missing_or_damaged_file_means_off() {
        let dir = dir();
        let file = dir.join("chat.json");
        assert_eq!(Settings::load(&file).unwrap(), Settings::default());
        std::fs::create_dir_all(&dir).unwrap();
        for text in [
            "",
            "{",
            "[]",
            "\u{0}\u{0}\u{0}",
            r#"{"service":"evil"}"#,
            r#"{"service":"other"}"#,
            r#"{"service":"other","other":{"address":"http://example.com"}}"#,
            r#"{"service":"other","other":{"address":"https://example.com/"}}"#,
            r#"{"service":"ollama","ollama":{"address":"http://192.168.1.5:11434"}}"#,
            r#"{"service":"claude","claude":{"address":"https://evil.com"}}"#,
        ] {
            std::fs::write(&file, text).unwrap();
            assert!(Settings::load(&file).unwrap().now().is_none(), "{text}");
        }
        let s = Settings::default().choose(&choice(Some(Service::Other), Some("https://example.com/v1/"), "m", false)).unwrap();
        s.save(&file).unwrap();
        assert_eq!(Settings::load(&file).unwrap(), s);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn pictures_stay_off_for_online_ai_until_switched_on_there() {
        let s = Settings::default().choose(&choice(Some(Service::Ollama), None, "m", true)).unwrap();
        assert!(s.now().unwrap().1.see_preview);
        // Going online doesn't take the switch along.
        let s = s.choose(&choice(Some(Service::Claude), None, "c", true)).unwrap();
        assert!(!s.now().unwrap().1.see_preview);
        // Switched on there, it's remembered for there, but only when the page asks for it.
        let s = s.choose(&choice(Some(Service::Claude), None, "c", true)).unwrap();
        assert!(s.now().unwrap().1.see_preview);
        let s = s.choose(&choice(Some(Service::Other), Some("https://a.example"), "o", true)).unwrap();
        assert!(!s.now().unwrap().1.see_preview);
        assert!(s.choose(&choice(Some(Service::Claude), None, "c", true)).unwrap().now().unwrap().1.see_preview);
        assert!(!s.choose(&choice(Some(Service::Claude), None, "c", false)).unwrap().now().unwrap().1.see_preview);
        // Another address is another service.
        let s = s.choose(&choice(Some(Service::Other), Some("https://a.example"), "o", true)).unwrap();
        assert!(s.now().unwrap().1.see_preview);
        assert!(!s.choose(&choice(Some(Service::Other), Some("https://b.example"), "o", true)).unwrap().now().unwrap().1.see_preview);
        // Off and on again.
        let off = s.choose(&choice(None, None, "", false)).unwrap();
        assert!(off.now().is_none());
        assert!(off.choose(&choice(Some(Service::Other), None, "o", true)).unwrap().now().unwrap().1.see_preview);
    }

    #[test]
    fn a_changed_port_is_remembered_until_the_usual_one_is_chosen() {
        let s = Settings::default().choose(&choice(Some(Service::Ollama), Some("11500"), "m", false)).unwrap();
        assert_eq!(s.now().unwrap().1.address.as_deref(), Some("http://127.0.0.1:11500"));
        let s = s.choose(&choice(Some(Service::Claude), None, "c", false)).unwrap();
        assert_eq!(s.address(Service::Ollama, None).unwrap().as_deref(), Some("http://127.0.0.1:11500"));
        let s = s.choose(&choice(Some(Service::Ollama), None, "m", false)).unwrap();
        assert_eq!(s.now().unwrap().1.address.as_deref(), Some("http://127.0.0.1:11500"));
        // While it's in use, no address is the usual one.
        assert_eq!(s.choose(&choice(Some(Service::Ollama), None, "m", false)).unwrap().now().unwrap().1.address, None);
        assert_eq!(s.address(Service::Ollama, Some("11434")).unwrap(), None);
    }

    #[test]
    fn a_request_only_goes_where_it_started() {
        let s = Settings::default().choose(&choice(Some(Service::Ollama), None, "m", false)).unwrap();
        let e = Expected { service: Service::Ollama, address: None, model: "m".into() };
        assert!(s.matches(&e));
        assert!(!s.matches(&Expected { model: "n".into(), ..e.clone() }));
        assert!(!s.matches(&Expected { address: Some("http://127.0.0.1:1".into()), ..e.clone() }));
        assert!(!s.matches(&Expected { service: Service::LmStudio, ..e.clone() }));
        assert!(!Settings::default().matches(&e));
        // Only the switch for pictures: still the same AI.
        assert!(!s.other_ai(&s.choose(&choice(Some(Service::Ollama), None, "m", true)).unwrap()));
        assert!(s.other_ai(&s.choose(&choice(Some(Service::Ollama), None, "n", true)).unwrap()));
        assert!(s.other_ai(&s.choose(&choice(None, None, "", true)).unwrap()));
    }
}
