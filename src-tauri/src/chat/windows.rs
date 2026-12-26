// Two app windows are two programs, and both can use the model one of them loaded in LM Studio. Each
// window that uses LM Studio holds a lock on a small file, which Windows gives up for it even when the
// program crashes. A closing window writes down the model it loaded; the last one unloads it.

use super::local::Loaded;
use super::service::Service;
use std::fs::{File, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::Duration;

const LOCK: &str = "chat-lmstudio.lock";
const LEFT: &str = "chat-lmstudio-left-";
const PAUSE: Duration = Duration::from_millis(50);

fn open(dir: &Path) -> Option<File> {
    OpenOptions::new().create(true).truncate(false).read(true).write(true).open(dir.join(LOCK)).ok()
}

/// This window uses LM Studio from now on, until the lock is given to `last_one`. Waits for a window
/// that is just unloading a model, but not forever. None: the file can't be used, and the app goes on
/// without it.
pub async fn join(dir: &Path) -> Option<File> {
    let file = open(dir)?;
    if file.try_lock().is_ok() {
        // Nobody else is here, so what is written down is from a window that crashed. The user may
        // have loaded the same model since.
        for (path, _) in left(dir) {
            let _ = std::fs::remove_file(path);
        }
        file.unlock().ok()?;
    }
    for _ in 0..100 {
        if file.try_lock_shared().is_ok() {
            return Some(file);
        }
        tokio::time::sleep(PAUSE).await;
    }
    None
}

/// Gives up this window's lock. When no other window has one, gives a lock that keeps others waiting
/// while a model is unloaded.
pub fn last_one(dir: &Path, mine: Option<File>) -> Option<File> {
    if let Some(f) = mine {
        let _ = f.unlock();
    }
    open(dir).filter(|f| f.try_lock().is_ok())
}

/// Writes down a model for the last window to unload.
pub fn leave(dir: &Path, l: &Loaded) {
    let mut r = [0u8; 8];
    if getrandom::fill(&mut r).is_ok()
        && let Ok(text) = serde_json::to_vec(l)
    {
        let _ = std::fs::write(dir.join(format!("{LEFT}{:x}.json", u64::from_le_bytes(r))), text);
    }
}

/// The models closed windows left, with the file each is written in.
pub fn left(dir: &Path) -> Vec<(PathBuf, Option<Loaded>)> {
    let Ok(files) = std::fs::read_dir(dir) else { return Vec::new() };
    files
        .flatten()
        .filter(|f| f.file_name().to_str().is_some_and(|n| n.starts_with(LEFT)))
        .map(|f| {
            let loaded = std::fs::read(f.path()).ok().and_then(|t| serde_json::from_slice::<Loaded>(&t).ok());
            // The file can be changed by hand: only this PC is ever asked.
            (f.path(), loaded.filter(|l| Service::LmStudio.tidy(Some(&l.base)).is_ok()))
        })
        .collect()
}
