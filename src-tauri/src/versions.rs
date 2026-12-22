// Saved versions (#78): named copies of a whole theme, kept until the user deletes them.
//
// - A version is a zip like a backup (storage.rs: manifest, every file's SHA-256), plus the edits
//   not saved yet. They live in their own `versions` folder, away from the backups clean-up.
// - A small .json beside each zip holds what can change (its name, whether it's automatic), so
//   renaming never rewrites the zip.
// - Going back checks the chosen version and the free space, keeps the theme as it is now as a
//   version of its own (read back and checked), and only then swaps the folder.

use crate::commands::{ensure_writable, err, is_inside, new_theme_path, timestamp, CmdResult, Roots};
use crate::storage::{data_dir, inspect_zip, link_backup, manifest_of, project_key, recover, rel_key, stamp, swap_in, theme_files, theme_name, unique_id, unpack, write_atomic, xml_stamps, zip_theme_with, Projects, SaveFile, WORK_PREFIX};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State};

/// How many automatic versions are kept per theme, and (counted apart) how many made before
/// going back.
const KEEP: usize = 5;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Made or renamed by the user: never deleted by the app.
    Named,
    /// Made by the app before a design.
    Auto,
    /// The theme as it was when the user went back to a version or backup.
    Before,
}

/// The .json beside a version's zip.
#[derive(Serialize, Deserialize, Clone)]
struct Note {
    name: String,
    kind: Kind,
    /// It holds edits that weren't saved in the theme.
    unsaved: bool,
    /// Unix milliseconds.
    created: u64,
    theme: String,
    project: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VersionInfo {
    id: String,
    path: String,
    name: String,
    kind: Kind,
    unsaved: bool,
    /// Unix milliseconds.
    created: u64,
    theme: String,
    size: u64,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn id_of(zip: &Path) -> String {
    let f = zip.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    f.strip_suffix(".zip").unwrap_or(&f).to_string()
}

fn note_path(zip: &Path) -> PathBuf {
    zip.with_file_name(format!("{}.json", id_of(zip)))
}

/// The zip of version `id`, which must be one in the versions folder.
fn zip_of(versions: &Path, id: &str) -> CmdResult<PathBuf> {
    if id.is_empty() || id.contains(['/', '\\', ':']) {
        return Err("That isn't a saved version.".into());
    }
    let p = versions.join(format!("{id}.zip"));
    if !p.is_file() {
        return Err("This version isn't there any more.".into());
    }
    Ok(p)
}

fn clean_name(name: &str) -> CmdResult<String> {
    let n: String = name.chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(80).collect();
    if n.is_empty() {
        return Err("Give the version a name.".into());
    }
    Ok(n)
}

fn write_note(zip: &Path, note: &Note) -> CmdResult<()> {
    write_atomic(&note_path(zip), serde_json::to_string_pretty(note).map_err(err)?.as_bytes())
}

/// What is known about a version. Without its .json (lost or damaged) the zip itself says what it
/// is, and it counts as one of the user's own, so the clean-up never deletes it.
fn read_note(zip: &Path) -> Option<Note> {
    if let Some(n) = fs::read_to_string(note_path(zip)).ok().and_then(|t| serde_json::from_str(&t).ok()) {
        return Some(n);
    }
    let m = manifest_of(zip)?;
    Some(Note { name: m.note, kind: Kind::Named, unsaved: false, created: m.created * 1000, theme: m.theme, project: m.project })
}

fn info(zip: &Path, n: Note) -> VersionInfo {
    VersionInfo { id: id_of(zip), path: zip.to_string_lossy().into_owned(), name: n.name, kind: n.kind, unsaved: n.unsaved, created: n.created, theme: n.theme, size: fs::metadata(zip).map(|m| m.len()).unwrap_or(0) }
}

/// Every version, newest first, with the project it belongs to.
fn all(versions: &Path) -> Vec<(String, VersionInfo)> {
    let mut out: Vec<(String, VersionInfo)> = fs::read_dir(versions)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().is_some_and(|x| x == "zip"))
        .filter_map(|p| read_note(&p).map(|n| (n.project.clone(), info(&p, n))))
        .collect();
    out.sort_by(|a, b| b.1.created.cmp(&a.1.created).then(b.1.id.cmp(&a.1.id)));
    out
}

fn of_theme(versions: &Path, dir: &Path) -> Vec<VersionInfo> {
    let key = project_key(dir);
    all(versions).into_iter().filter(|(p, _)| *p == key).map(|(_, v)| v).collect()
}

/// Deletes the oldest versions of one kind past `KEEP`. Never one the user named, one in
/// `protect`, or one that holds unsaved edits: that may be the only copy of them.
fn prune(versions: &Path, dir: &Path, kind: Kind, protect: &[&str]) {
    if kind == Kind::Named {
        return;
    }
    for v in of_theme(versions, dir).into_iter().filter(|v| v.kind == kind).skip(KEEP) {
        if protect.contains(&v.id.as_str()) || v.unsaved {
            continue;
        }
        let zip = PathBuf::from(&v.path);
        if fs::remove_file(&zip).is_ok() {
            let _ = fs::remove_file(note_path(&zip));
        }
    }
}

// ---- free space ----------------------------------------------------------------------------

#[cfg(windows)]
fn free_space(dir: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(dir: *const u16, available: *mut u64, total: *mut u64, free: *mut u64) -> i32;
    }
    let wide: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut available = 0u64;
    // SAFETY: `wide` ends in a zero and outlives the call; the last two results may be null.
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, std::ptr::null_mut(), std::ptr::null_mut()) };
    (ok != 0).then_some(available)
}

#[cfg(not(windows))]
fn free_space(_dir: &Path) -> Option<u64> {
    None
}

fn drive_name(dir: &Path) -> String {
    let s = dir.to_string_lossy();
    let s = s.strip_prefix(r"\\?\").unwrap_or(&s);
    match s.as_bytes() {
        [l, b':', ..] if l.is_ascii_alphabetic() => format!("drive {}", (*l as char).to_ascii_uppercase()),
        _ => "the drive".into(),
    }
}

/// Fails when `needs` (folder, bytes) don't fit, naming the drive. Needs on the same drive add up.
fn check_room(needs: &[(&Path, u64)], free: impl Fn(&Path) -> Option<u64>) -> CmdResult<()> {
    const MB: u64 = 1024 * 1024;
    const SPARE: u64 = 64 * MB;
    for (dir, _) in needs {
        let drive = drive_name(dir);
        let total = needs.iter().filter(|(d, _)| drive_name(d) == drive).fold(SPARE, |sum, (_, n)| sum.saturating_add(*n));
        if free(dir).is_some_and(|f| f < total) {
            return Err(format!("not enough room on {drive} (about {} MB is needed)", total.div_ceil(MB)));
        }
    }
    Ok(())
}

/// How big a version of the theme can get (pictures and videos are stored as they are).
fn theme_size(dir: &Path) -> u64 {
    theme_files(dir).filter_map(|(p, _)| fs::metadata(p).ok()).map(|m| m.len()).sum()
}

fn edits_size(unsaved: &[SaveFile]) -> u64 {
    unsaved.iter().map(|f| f.text.len() as u64).sum()
}

// ---- keeping and going back ----------------------------------------------------------------

/// Keeps the theme as it is now, unsaved edits included. Nothing in the theme is touched.
/// `check` reads the finished copy back and compares every file.
fn keep(versions: &Path, dir: &Path, name: &str, kind: Kind, unsaved: &[SaveFile], check: bool) -> CmdResult<VersionInfo> {
    let name = clean_name(name)?;
    let theme = theme_name(dir);
    if !dir.join("theme.xml").is_file() {
        return Err(format!("{} is not a theme folder", dir.display()));
    }
    let zip = versions.join(format!("{theme}-{}-{}.zip", timestamp(), unique_id()));
    let note = Note { name: name.clone(), kind, unsaved: !unsaved.is_empty(), created: now_ms(), theme: theme.clone(), project: project_key(dir) };
    let made = (|| {
        zip_theme_with(dir, &theme, &zip, Some(&name), None, unsaved)?;
        if check {
            inspect_zip(&zip, Some(dir))?;
        }
        write_note(&zip, &note)
    })();
    if let Err(e) = made {
        drop_version(&zip);
        return Err(e);
    }
    Ok(info(&zip, note))
}

fn drop_version(zip: &Path) {
    let _ = fs::remove_file(zip);
    let _ = fs::remove_file(note_path(zip));
}

/// Puts the theme back as it was in `zip`. First the theme as it is now is kept, with its unsaved
/// edits; if that can't be done, nothing changes. Returns that version.
/// `outside`: another program changed a file that also has unsaved edits. That version holds the
/// edits, so the files as they are on disk are kept as one more.
fn go_back_in(journals: &Path, versions: &Path, dir: &Path, zip: &Path, unsaved: &[SaveFile], outside: bool, free: impl Fn(&Path) -> Option<u64>) -> CmdResult<VersionInfo> {
    // Going back that was cut short earlier is put right first: the theme's folder may be missing.
    recover(journals, dir)?;
    let contents = inspect_zip(zip, Some(dir))?;
    let parent = dir.parent().ok_or("Theme has no parent folder")?;
    let not_kept = |e: String| format!("Nothing was changed. The theme as it is now couldn't be kept first: {}.", e.trim_end_matches('.'));
    let room = theme_size(dir) * if outside { 2 } else { 1 } + edits_size(unsaved);
    check_room(&[(versions, room)], &free).map_err(not_kept)?;
    check_room(&[(versions, room), (parent, contents.size)], &free).map_err(|e| format!("Nothing was changed: {e}."))?;
    let on_disk = match outside {
        true => Some(keep(versions, dir, "Before going back (changed by another program)", Kind::Before, &[], true).map_err(not_kept)?),
        false => None,
    };
    let undo = |v: &Option<VersionInfo>| v.iter().for_each(|v| drop_version(Path::new(&v.path)));
    let before = match keep(versions, dir, "Before going back", Kind::Before, unsaved, true) {
        Ok(v) => v,
        Err(e) => {
            undo(&on_disk);
            return Err(not_kept(e));
        }
    };
    if let Err(e) = swap_in(journals, dir, zip, &contents) {
        // Still in place, so there's nothing to come back from and the copies aren't needed.
        if dir.join("theme.xml").is_file() {
            drop_version(Path::new(&before.path));
            undo(&on_disk);
        }
        return Err(e);
    }
    let zip_id = id_of(zip);
    let mut protect = vec![before.id.as_str(), &zip_id];
    protect.extend(on_disk.iter().map(|v| v.id.as_str()));
    prune(versions, dir, Kind::Before, &protect);
    Ok(before)
}

/// Makes a new theme at `dest` from a version, leaving the version and its theme alone.
fn as_theme(zip: &Path, dest: &Path, free: impl Fn(&Path) -> Option<u64>) -> CmdResult<()> {
    let contents = inspect_zip(zip, None)?;
    let parent = dest.parent().ok_or("No parent folder")?;
    check_room(&[(parent, contents.size)], free).map_err(|e| format!("The theme wasn't made: {e}."))?;
    let stage = parent.join(format!("{WORK_PREFIX}version-{}", unique_id()));
    let made = unpack(zip, &contents, &stage).and_then(|_| {
        if dest.exists() {
            return Err(format!("{} already exists", dest.display()));
        }
        fs::rename(&stage, dest).map_err(err)
    });
    if made.is_err() {
        let _ = fs::remove_dir_all(&stage);
    }
    made
}

fn rename(zip: &Path, name: &str) -> CmdResult<()> {
    let mut note = read_note(zip).ok_or("This version can't be read (it may be damaged).")?;
    note.name = clean_name(name)?;
    note.kind = Kind::Named;
    write_note(zip, &note)
}

// ---- commands ------------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    version: VersionInfo,
    /// The same copy also counts as this session's backup (asked for with `backup_keep`).
    backed_up: bool,
}

/// Keeps a version of the theme, with the edits not saved yet. With `backup_keep` (how many
/// backups to keep; 0 for all) and nothing unsaved, the copy is this session's backup too, so a
/// big theme isn't copied twice.
#[tauri::command(async)]
pub fn keep_version(app: AppHandle, projects: State<Projects>, dir: String, name: String, kind: Kind, unsaved: Vec<SaveFile>, backup_keep: Option<usize>) -> CmdResult<Kept> {
    let versions = data_dir(&app, "versions")?;
    let path = Path::new(&dir);
    // A save waits until the copy is made, so it never holds half of one.
    let _held = projects.0.lock().unwrap();
    check_room(&[(&versions, theme_size(path) + edits_size(&unsaved))], free_space)?;
    let version = keep(&versions, path, &name, kind, &unsaved, kind != Kind::Auto)?;
    prune(&versions, path, kind, &[&version.id]);
    let backed_up = match backup_keep {
        Some(n) if unsaved.is_empty() => link_backup(&data_dir(&app, "backups")?, path, Path::new(&version.path), n).is_ok(),
        _ => false,
    };
    Ok(Kept { version, backed_up })
}

#[tauri::command(async)]
pub fn list_versions(app: AppHandle, dir: String) -> CmdResult<Vec<VersionInfo>> {
    Ok(of_theme(&data_dir(&app, "versions")?, Path::new(&dir)))
}

/// Versions made from other theme folders (renamed, moved, deleted, or just another theme).
#[tauri::command(async)]
pub fn list_other_versions(app: AppHandle, dir: String) -> CmdResult<Vec<VersionInfo>> {
    let key = project_key(Path::new(&dir));
    Ok(all(&data_dir(&app, "versions")?).into_iter().filter(|(p, _)| *p != key).map(|(_, v)| v).collect())
}

/// About how big a version of this theme would be, in bytes.
#[tauri::command(async)]
pub fn version_size(dir: String) -> u64 {
    theme_size(Path::new(&dir))
}

/// Renames a version. From then on it's the user's own, so the app never deletes it.
#[tauri::command(async)]
pub fn rename_version(app: AppHandle, id: String, name: String) -> CmdResult<()> {
    rename(&zip_of(&data_dir(&app, "versions")?, &id)?, &name)
}

/// Moves a version to the Recycle Bin.
#[tauri::command(async)]
pub fn delete_version(app: AppHandle, id: String) -> CmdResult<()> {
    let zip = zip_of(&data_dir(&app, "versions")?, &id)?;
    trash::delete(&zip).map_err(|e| format!("Couldn't move the version to the Recycle Bin: {}", err(e)))?;
    // The zip alone is enough if it's ever put back (see read_note).
    let _ = fs::remove_file(note_path(&zip));
    Ok(())
}

/// Goes back to a version or a backup of the open theme; returns the version made of it first.
#[tauri::command(async)]
pub fn go_back(app: AppHandle, roots: State<Roots>, projects: State<Projects>, dir: String, zip: String, unsaved: Vec<SaveFile>) -> CmdResult<VersionInfo> {
    let path = PathBuf::from(&dir);
    ensure_writable(&roots, &path.join("theme.xml"))?;
    let (versions, backups) = (data_dir(&app, "versions")?, data_dir(&app, "backups")?);
    let zip = PathBuf::from(zip);
    if !is_inside(&zip, &versions) && !is_inside(&zip, &backups) {
        return Err("Pick a version or backup from ChannelCraft's lists.".into());
    }
    let mut map = projects.0.lock().unwrap();
    let open = map.get_mut(&project_key(&path)).ok_or("Open the theme before going back to one of its versions.")?;
    let outside = unsaved.iter().any(|f| stamp(&path.join(&f.rel)) != open.stamps.get(&rel_key(&f.rel)).copied());
    let before = go_back_in(&data_dir(&app, "transactions")?, &versions, &path, &zip, &unsaved, outside, free_space)?;
    open.stamps = xml_stamps(&path);
    Ok(before)
}

/// Makes a new theme from a version; returns its folder.
#[tauri::command(async)]
pub fn version_as_theme(app: AppHandle, roots: State<Roots>, id: String, name: String) -> CmdResult<String> {
    let zip = zip_of(&data_dir(&app, "versions")?, &id)?;
    let dest = new_theme_path(&roots, &data_dir(&app, "locks")?, &name)?;
    as_theme(&zip, &dest, free_space)?;
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch {
        base: PathBuf,
    }
    impl Scratch {
        fn new(tag: &str) -> Self {
            let base = std::env::temp_dir().join(format!("ccs-versions-{tag}-{}", unique_id()));
            let theme = base.join("themes").join("My Theme");
            fs::create_dir_all(theme.join("_inc")).unwrap();
            fs::create_dir_all(theme.join("games/snes")).unwrap();
            for d in ["journals", "versions"] {
                fs::create_dir_all(base.join(d)).unwrap();
            }
            fs::write(theme.join("theme.xml"), "<theme>one</theme>").unwrap();
            fs::write(theme.join("_inc/colors.xml"), "<theme>red</theme>").unwrap();
            fs::write(theme.join("_inc/bg.png"), vec![7u8; 4096]).unwrap();
            Scratch { base }
        }
        fn theme(&self) -> PathBuf {
            self.base.join("themes").join("My Theme")
        }
        fn versions(&self) -> PathBuf {
            self.base.join("versions")
        }
        fn journals(&self) -> PathBuf {
            self.base.join("journals")
        }
        fn read(&self, rel: &str) -> String {
            fs::read_to_string(self.theme().join(rel)).unwrap()
        }
        /// Each one a little later than the last, so their order is certain.
        fn keep(&self, name: &str, kind: Kind, unsaved: &[SaveFile]) -> VersionInfo {
            std::thread::sleep(std::time::Duration::from_millis(3));
            keep(&self.versions(), &self.theme(), name, kind, unsaved, true).unwrap()
        }
        fn back(&self, v: &VersionInfo, unsaved: &[SaveFile]) -> CmdResult<VersionInfo> {
            std::thread::sleep(std::time::Duration::from_millis(3));
            go_back_in(&self.journals(), &self.versions(), &self.theme(), Path::new(&v.path), unsaved, false, |_| None)
        }
        fn only_the_theme(&self) -> bool {
            fs::read_dir(self.base.join("themes")).unwrap().count() == 1
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.base);
        }
    }

    fn edit(rel: &str, text: &str) -> SaveFile {
        SaveFile { rel: rel.into(), text: text.into(), bom: false, remove: false }
    }

    #[test]
    fn a_version_holds_unsaved_edits_and_leaves_the_theme_alone() {
        let s = Scratch::new("keep");
        let gone = SaveFile { remove: true, ..edit("_inc/colors.xml", "") };
        let v = s.keep(" Before the big change ", Kind::Named, &[edit("theme.xml", "<theme>edited</theme>"), edit("_inc/new.xml", "<theme/>"), gone]);
        assert_eq!(v.name, "Before the big change");
        assert!(v.unsaved);
        assert_eq!(s.read("theme.xml"), "<theme>one</theme>", "keeping a version saves nothing");
        assert!(!s.theme().join("_inc/new.xml").exists());

        fs::write(s.theme().join("theme.xml"), "<theme>later</theme>").unwrap();
        fs::write(s.theme().join("later.xml"), "<theme/>").unwrap();
        fs::remove_dir_all(s.theme().join("games")).unwrap();
        s.back(&v, &[]).unwrap();
        assert_eq!(s.read("theme.xml"), "<theme>edited</theme>");
        assert_eq!(s.read("_inc/new.xml"), "<theme/>");
        assert!(!s.theme().join("_inc/colors.xml").exists());
        assert!(!s.theme().join("later.xml").exists());
        assert_eq!(fs::read(s.theme().join("_inc/bg.png")).unwrap(), vec![7u8; 4096]);
        assert!(s.theme().join("games/snes").is_dir(), "empty folders come back");
        assert!(s.only_the_theme());
    }

    #[test]
    fn going_back_keeps_unsaved_edits_and_can_be_undone() {
        let s = Scratch::new("undo");
        let v = s.keep("First", Kind::Named, &[]);
        let before = s.back(&v, &[edit("theme.xml", "<theme>not saved</theme>")]).unwrap();
        assert_eq!(s.read("theme.xml"), "<theme>one</theme>");
        assert!(before.unsaved && before.kind == Kind::Before);
        s.back(&before, &[]).unwrap();
        assert_eq!(s.read("theme.xml"), "<theme>not saved</theme>");
    }

    #[test]
    fn a_file_changed_by_another_program_is_kept_beside_the_unsaved_edits() {
        let s = Scratch::new("outside");
        let v = s.keep("First", Kind::Named, &[]);
        fs::write(s.theme().join("theme.xml"), "<theme>notepad</theme>").unwrap();
        go_back_in(&s.journals(), &s.versions(), &s.theme(), Path::new(&v.path), &[edit("theme.xml", "<theme>mine</theme>")], true, |_| None).unwrap();
        assert_eq!(s.read("theme.xml"), "<theme>one</theme>");
        let kept: Vec<VersionInfo> = of_theme(&s.versions(), &s.theme()).into_iter().filter(|v| v.kind == Kind::Before).collect();
        assert_eq!(kept.len(), 2);
        let mut texts = Vec::new();
        for k in &kept {
            s.back(k, &[]).unwrap();
            texts.push(s.read("theme.xml"));
        }
        texts.sort();
        assert_eq!(texts, ["<theme>mine</theme>", "<theme>notepad</theme>"]);
    }

    #[test]
    fn a_theme_file_in_capitals_can_be_kept_and_taken_back() {
        let s = Scratch::new("capitals");
        fs::rename(s.theme().join("theme.xml"), s.theme().join("t")).unwrap();
        fs::rename(s.theme().join("t"), s.theme().join("Theme.xml")).unwrap();
        if s.theme().join("theme.xml").is_file() {
            let v = s.keep("First", Kind::Named, &[]);
            s.back(&v, &[]).unwrap();
            assert_eq!(s.read("Theme.xml"), "<theme>one</theme>");
        }
    }

    #[test]
    fn nothing_changes_when_going_back_fails() {
        let s = Scratch::new("fail");
        let v = s.keep("First", Kind::Named, &[]);
        fs::write(s.theme().join("theme.xml"), "<theme>now</theme>").unwrap();
        let count = || fs::read_dir(s.versions()).unwrap().count();
        let had = count();
        // No room.
        let e = go_back_in(&s.journals(), &s.versions(), &s.theme(), Path::new(&v.path), &[], false, |_| Some(10)).err().unwrap();
        assert!(e.starts_with("Nothing was changed. The theme as it is now couldn't be kept first: not enough room on "), "{e}");
        // A file of the theme in use: Windows won't move the folder.
        #[cfg(windows)]
        {
            let mut open = fs::OpenOptions::new();
            std::os::windows::fs::OpenOptionsExt::share_mode(&mut open, 1);
            let held = open.read(true).open(s.theme().join("_inc/bg.png")).unwrap();
            let e = s.back(&v, &[edit("theme.xml", "<theme>not saved</theme>")]).err().unwrap();
            assert!(e.contains("Nothing was changed"), "{e}");
            drop(held);
        }
        // A damaged version.
        let mut bytes = fs::read(&v.path).unwrap();
        let mid = bytes.windows(8).position(|w| w == [7u8; 8]).unwrap();
        bytes[mid] = 8;
        fs::write(&v.path, bytes).unwrap();
        assert!(s.back(&v, &[]).is_err());
        assert_eq!(s.read("theme.xml"), "<theme>now</theme>");
        assert!(s.only_the_theme());
        assert_eq!(count(), had, "no copies left over from going back that didn't happen");
    }

    #[test]
    fn the_clean_up_spares_named_protected_and_unsaved_versions() {
        let s = Scratch::new("prune");
        let mine = s.keep("Mine", Kind::Named, &[]);
        let renamed = s.keep("Before a design", Kind::Auto, &[]);
        rename(Path::new(&renamed.path), "Keep me").unwrap();
        let autos: Vec<VersionInfo> = (0..8).map(|i| s.keep(&format!("Auto {i}"), Kind::Auto, &[])).collect();
        prune(&s.versions(), &s.theme(), Kind::Auto, &[&autos[0].id]);
        let names: Vec<String> = of_theme(&s.versions(), &s.theme()).into_iter().map(|v| v.name).collect();
        assert_eq!(names, ["Auto 7", "Auto 6", "Auto 5", "Auto 4", "Auto 3", "Auto 0", "Keep me", "Mine"]);

        let edited = s.keep("Before the Cinema design", Kind::Auto, &[edit("theme.xml", "<theme>y</theme>")]);
        for i in 0..KEEP + 2 {
            s.keep(&format!("Later {i}"), Kind::Auto, &[]);
        }
        prune(&s.versions(), &s.theme(), Kind::Auto, &[]);
        let autos: Vec<VersionInfo> = of_theme(&s.versions(), &s.theme()).into_iter().filter(|v| v.kind == Kind::Auto).collect();
        assert_eq!(autos.len(), KEEP + 1);
        assert!(autos.iter().any(|v| v.id == edited.id), "unsaved edits kept before a design are never cleared");

        let risky = s.keep("Before going back", Kind::Before, &[edit("theme.xml", "<theme>x</theme>")]);
        for _ in 0..7 {
            s.back(&mine, &[]).unwrap();
        }
        let left: Vec<VersionInfo> = of_theme(&s.versions(), &s.theme()).into_iter().filter(|v| v.kind == Kind::Before).collect();
        assert_eq!(left.len(), KEEP + 1);
        assert!(left.iter().any(|v| v.id == risky.id), "unsaved edits are never cleared");
    }

    #[test]
    fn going_back_to_the_oldest_one_does_not_delete_it() {
        let s = Scratch::new("oldest");
        let made: Vec<VersionInfo> = (0..KEEP).map(|_| s.keep("Before going back", Kind::Before, &[])).collect();
        s.back(&made[0], &[]).unwrap();
        assert!(Path::new(&made[0].path).is_file());
    }

    #[test]
    fn a_version_without_its_note_still_shows_and_is_never_cleared() {
        let s = Scratch::new("note");
        let v = s.keep("Before a design", Kind::Auto, &[]);
        fs::write(note_path(Path::new(&v.path)), "{broken").unwrap();
        let list = of_theme(&s.versions(), &s.theme());
        assert_eq!((list[0].name.as_str(), list[0].kind), ("Before a design", Kind::Named));
    }

    #[test]
    fn versions_belong_to_their_folder_and_open_as_a_new_theme() {
        let s = Scratch::new("other");
        let v = s.keep("First", Kind::Named, &[]);
        let themes = s.base.join("themes");
        let renamed = themes.join("Renamed");
        fs::rename(s.theme(), &renamed).unwrap();
        assert!(of_theme(&s.versions(), &renamed).is_empty());
        assert!(go_back_in(&s.journals(), &s.versions(), &renamed, Path::new(&v.path), &[], false, |_| None).is_err());
        as_theme(Path::new(&v.path), &themes.join("From a version"), |_| None).unwrap();
        assert_eq!(fs::read_to_string(themes.join("From a version/theme.xml")).unwrap(), "<theme>one</theme>");
        assert!(as_theme(Path::new(&v.path), &renamed, |_| None).is_err(), "never over a theme");
        assert_eq!(fs::read_dir(&themes).unwrap().count(), 2);
    }

    #[test]
    fn room_is_counted_per_drive_and_named() {
        let (a, b, c) = (Path::new(r"C:\data"), Path::new(r"c:\other"), Path::new(r"M:\themes"));
        let mb = 1024 * 1024;
        let free = |d: &Path| Some(if drive_name(d) == "drive C" { 300 * mb } else { 100 * mb });
        assert!(check_room(&[(a, 200 * mb)], free).is_ok());
        assert!(check_room(&[(a, 200 * mb), (b, 200 * mb)], free).unwrap_err().contains("drive C"));
        assert!(check_room(&[(a, 1), (c, 90 * mb)], free).unwrap_err().contains("drive M"));
        assert!(check_room(&[(a, u64::MAX)], |_| None).is_ok(), "unknown free space doesn't stop anything");
        #[cfg(windows)]
        assert!(free_space(&std::env::temp_dir()).unwrap() > 0);
    }

    #[test]
    fn refuses_ids_outside_the_versions_folder() {
        let s = Scratch::new("ids");
        fs::write(s.versions().join("Retro..Wave-1.zip"), "").unwrap();
        assert!(zip_of(&s.versions(), "Retro..Wave-1").is_ok(), "a theme's name may hold dots");
        for bad in ["", "../x", "a/b", r"a\b", "C:x", "missing"] {
            assert!(zip_of(&s.versions(), bad).is_err(), "{bad}");
        }
        assert!(clean_name(" \n ").is_err());
    }
}
