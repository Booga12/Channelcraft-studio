// Where the keys for online AI are kept: Windows' own password store (Credential Manager), for this
// Windows account on this PC only. Never in a file, so no copy, backup or problem log of the app
// can have one. A key belongs to one address and is only ever given back for exactly that address.
// Programs that run under the same Windows account can read the store too; that can't be prevented.

use super::problem::{Outcome, Problem};
use serde::{Deserialize, Serialize};
use std::fmt;

/// The most Windows keeps in one entry.
const MAX_BLOB: usize = 2560;
const MAX_KEY: usize = 2000;
const NAME: &str = "ChannelCraft Studio/AI/";

/// A key. It can't be printed or turned into JSON by accident.
#[derive(Clone)]
pub struct Secret(String);

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("***")
    }
}

impl Secret {
    /// A key as it was typed or pasted.
    pub fn typed(s: &str) -> Outcome<Self> {
        let s = s.trim();
        if s.is_empty() {
            return Err(Problem::other("Type or paste the key first."));
        }
        if s.len() > MAX_KEY || !s.bytes().all(|b| b.is_ascii_graphic()) {
            return Err(Problem::other("This doesn't look like a key, so it wasn't saved. Copy it again and paste it here."));
        }
        Ok(Self(s.into()))
    }

    /// The key itself, for the header of a request and nothing else.
    pub fn reveal(&self) -> &str {
        &self.0
    }
}

/// Windows' store, or one in memory for the tests. `address` is the full, tidied address.
pub trait KeyStore: Send + Sync {
    fn read(&self, name: &str) -> Outcome<Option<Vec<u8>>>;
    fn write(&self, name: &str, blob: &[u8]) -> Outcome<()>;
    fn delete(&self, name: &str) -> Outcome<()>;
}

/// What is in an entry. The names of entries don't tell big and small letters apart, so the exact
/// address is inside as well.
#[derive(Serialize, Deserialize)]
struct Entry<'a> {
    v: u32,
    address: std::borrow::Cow<'a, str>,
    key: std::borrow::Cow<'a, str>,
}

fn name(address: &str) -> String {
    format!("{NAME}{address}")
}

pub fn save(store: &dyn KeyStore, address: &str, key: &Secret) -> Outcome<()> {
    let blob = serde_json::to_vec(&Entry { v: 1, address: address.into(), key: key.reveal().into() }).unwrap_or_default();
    if blob.is_empty() || blob.len() > MAX_BLOB {
        return Err(Problem::other("This key is too long for Windows to keep, so it wasn't saved."));
    }
    store.write(&name(address), &blob)
}

pub fn load(store: &dyn KeyStore, address: &str) -> Outcome<Option<Secret>> {
    let Some(blob) = store.read(&name(address))? else { return Ok(None) };
    // Anything else in our place counts as no key.
    let entry: Option<Entry> = serde_json::from_slice(&blob).ok();
    Ok(entry.filter(|e| e.v == 1 && e.address == address).and_then(|e| Secret::typed(&e.key).ok()))
}

pub fn remove(store: &dyn KeyStore, address: &str) -> Outcome<()> {
    store.delete(&name(address))
}

pub struct WindowsKeys;

#[cfg(windows)]
mod windows_store {
    use super::*;
    use windows_sys::Win32::Foundation::{ERROR_NOT_FOUND, GetLastError};
    use windows_sys::Win32::Security::Credentials::{CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree, CredReadW, CredWriteW};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    impl KeyStore for WindowsKeys {
        fn read(&self, name: &str) -> Outcome<Option<Vec<u8>>> {
            let name = wide(name);
            let mut found: *mut CREDENTIALW = std::ptr::null_mut();
            // SAFETY: `name` ends with a zero and outlives the call; Windows fills in `found` only
            // when it returns true, and what it points to is copied before it is freed, once.
            unsafe {
                if CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) == 0 {
                    return match GetLastError() {
                        ERROR_NOT_FOUND => Ok(None),
                        e => Err(Problem::other(format!("Windows couldn't give back the saved key. (Windows error {e})"))),
                    };
                }
                let c = &*found;
                let blob = if c.CredentialBlob.is_null() { Vec::new() } else { std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec() };
                CredFree(found.cast());
                Ok(Some(blob))
            }
        }

        fn write(&self, name: &str, blob: &[u8]) -> Outcome<()> {
            let (mut name, mut blob) = (wide(name), blob.to_vec());
            let c = CREDENTIALW {
                Type: CRED_TYPE_GENERIC,
                TargetName: name.as_mut_ptr(),
                CredentialBlobSize: blob.len() as u32,
                CredentialBlob: blob.as_mut_ptr(),
                Persist: CRED_PERSIST_LOCAL_MACHINE,
                ..Default::default()
            };
            // SAFETY: every pointer in `c` is null or points to a buffer that outlives the call.
            unsafe {
                if CredWriteW(&c, 0) == 0 {
                    return Err(Problem::other(format!("Windows couldn't keep the key, so it wasn't saved. (Windows error {})", GetLastError())));
                }
            }
            Ok(())
        }

        fn delete(&self, name: &str) -> Outcome<()> {
            let name = wide(name);
            // SAFETY: `name` ends with a zero and outlives the call.
            unsafe {
                if CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) == 0 {
                    let e = GetLastError();
                    if e != ERROR_NOT_FOUND {
                        return Err(Problem::other(format!("Windows couldn't remove the key. (Windows error {e})")));
                    }
                }
            }
            Ok(())
        }
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::Mutex;

    /// Like Windows' store: the names don't tell big and small letters apart.
    #[derive(Default)]
    pub struct MemoryKeys(pub Mutex<HashMap<String, Vec<u8>>>);

    impl KeyStore for MemoryKeys {
        fn read(&self, name: &str) -> Outcome<Option<Vec<u8>>> {
            Ok(self.0.lock().unwrap().get(&name.to_lowercase()).cloned())
        }
        fn write(&self, name: &str, blob: &[u8]) -> Outcome<()> {
            self.0.lock().unwrap().insert(name.to_lowercase(), blob.to_vec());
            Ok(())
        }
        fn delete(&self, name: &str) -> Outcome<()> {
            self.0.lock().unwrap().remove(&name.to_lowercase());
            Ok(())
        }
    }

    fn goes_round(store: &dyn KeyStore, address: &str) {
        assert!(load(store, address).unwrap().is_none());
        remove(store, address).unwrap();
        save(store, address, &Secret::typed("  test-key-1 \n").unwrap()).unwrap();
        assert_eq!(load(store, address).unwrap().unwrap().reveal(), "test-key-1");
        save(store, address, &Secret::typed("test-key-2").unwrap()).unwrap();
        assert_eq!(load(store, address).unwrap().unwrap().reveal(), "test-key-2");
        // The same name for Windows, but not the same address.
        assert!(load(store, &address.to_uppercase()).unwrap().is_none());
        assert!(load(store, &format!("{address}/v2")).unwrap().is_none());
        remove(store, address).unwrap();
        assert!(load(store, address).unwrap().is_none());
    }

    #[test]
    fn a_key_comes_back_only_for_its_own_address() {
        goes_round(&MemoryKeys::default(), "https://example.com/v1");
    }

    /// Writes to the real password store (a random name, removed again): cargo test -- --ignored
    #[test]
    #[ignore = "uses the real Windows password store"]
    fn windows_keeps_a_key() {
        let mut r = [0u8; 8];
        getrandom::fill(&mut r).unwrap();
        goes_round(&WindowsKeys, &format!("https://test-{:x}.invalid/v1", u64::from_le_bytes(r)));
    }

    #[test]
    fn only_things_that_look_like_a_key_are_kept() {
        assert!(Secret::typed("").is_err() && Secret::typed("   ").is_err());
        assert!(Secret::typed("two words").is_err() && Secret::typed("line\r\nX-Evil: 1").is_err() && Secret::typed("clé").is_err());
        assert!(Secret::typed(&"k".repeat(MAX_KEY)).is_ok() && Secret::typed(&"k".repeat(MAX_KEY + 1)).is_err());
        // The whole entry has to fit: a key full of quotes takes twice its room.
        let store = MemoryKeys::default();
        assert!(save(&store, "https://example.com", &Secret::typed(&"\"".repeat(MAX_KEY)).unwrap()).is_err());
        assert!(store.0.lock().unwrap().is_empty());
        assert!(save(&store, &format!("https://example.com/{}", "a".repeat(280)), &Secret::typed(&"k".repeat(MAX_KEY)).unwrap()).is_ok());
    }

    #[test]
    fn a_key_never_prints() {
        let s = Secret::typed("sk-very-secret").unwrap();
        assert_eq!(format!("{s:?} {:?}", Some(&s)), "*** Some(***)");
    }

    #[test]
    fn a_damaged_entry_is_no_key() {
        let store = MemoryKeys::default();
        for blob in [&b""[..], b"sk-plain", b"{\"v\":2,\"address\":\"https://a.b\",\"key\":\"k\"}"] {
            store.write(&name("https://a.b"), blob).unwrap();
            assert!(load(&store, "https://a.b").unwrap().is_none());
        }
    }
}
