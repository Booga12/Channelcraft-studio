// Saved versions (#78): named copies of the whole theme, kept by the user or by the app before a
// design, and going back to one (or to a backup).
// Part of the editor (editor.svelte.ts): each function is a method of the editor (`this`),
// attached to it there, so callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import type { ThemeProject } from '../theme/project';
import { api, type VersionInfo } from '../api';
import { ask } from '@tauri-apps/plugin-dialog';
import { prefs } from '../prefs.svelte';
import { toSaveFile } from './saving';

/** In a plain browser (development) nothing is ever written, so there's nothing to keep first. */
const cantWriteHere = (e: unknown) => String(e).includes('Browser preview is read-only');

/** The theme's text, in short: the same for the same text. */
function signature(p: ThemeProject): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const f of p.files.values()) {
    const s = `${f.rel}\n${f.src}\n`;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
  }
  return `${a >>> 0}.${b >>> 0}`;
}

/**
 * The states of the theme that don't need an automatic version: the one the last version was made
 * of, and what designs and Surprise me made of it since. Any other edit gives another state, and a
 * save or opening a theme starts over, so then the next design keeps a new version.
 */
let covered: { project: ThemeProject; states: Set<string> } | null = null;
let keeping: { project: ThemeProject; done: Promise<boolean> } | null = null;

/** Whether the theme is as the last automatic version, or only designs since, left it. */
export function isCovered(this: Editor): boolean {
  const p = this.project;
  return !!p && covered?.project === p && covered.states.has(signature(p));
}

/** The theme as it is now came from a design or Surprise me alone. */
export function coverDesign(this: Editor) {
  const p = this.project;
  if (p && covered?.project === p) covered.states.add(signature(p));
}

/** Saved: the next design keeps a new version. */
export function uncover(this: Editor) {
  covered = null;
}

/** The edits not saved yet, as files to write. */
export function unsavedFiles(this: Editor) {
  const p = this.project;
  return p ? p.dirtyFiles.map((f) => toSaveFile(p, f, f.src)) : [];
}

/** Keeps the theme as it is now, unsaved edits included, under `name`. Throws when it can't. */
export async function keepVersion(this: Editor, name: string): Promise<void> {
  const p = this.project;
  if (!p) return;
  await api.keepVersion(p.dir, name, 'named', this.unsavedFiles());
  this.versionsRev++;
  this.notify(`Kept this version as “${name.trim()}”. It's in History, under Saved versions.`, 'info', 5000);
}

/**
 * Keeps a version before a design or Surprise me (`name`), unless only those have changed the
 * theme since the last one. False when it couldn't be kept and the user would rather not go on.
 */
export async function beforeDesign(this: Editor, name: string): Promise<boolean> {
  const p = this.project;
  if (!p) return false;
  // Another design picked while the copy is still being made: the same copy is right for both.
  if (keeping?.project === p) return keeping.done;
  if (this.isCovered()) return true;
  const state = signature(p);
  const done = (async () => {
    this.notify('Keeping a version first…', 'info', 600000);
    try {
      const kept = await api.keepVersion(p.dir, name, 'auto', this.unsavedFiles(), this.backedUp.has(p.dir) ? undefined : prefs.v.backupsKeep);
      if (kept?.backedUp) this.backedUp.add(p.dir);
      covered = { project: p, states: new Set([state]) };
      this.versionsRev++;
      return true;
    } catch (e) {
      if (cantWriteHere(e)) return true;
      return ask(`Couldn't keep a version first: ${String(e).replace(/\.$/, '')}.\n\nUse the design anyway?`, { title: 'Keep a version first', kind: 'warning', okLabel: 'Use it anyway', cancelLabel: 'Cancel' });
    } finally {
      this.toast = null;
    }
  })();
  keeping = { project: p, done };
  try {
    return await done;
  } finally {
    keeping = null;
  }
}

/** Asks to close RetroBat when it is running with this theme: its files would be in use. */
async function closeRetroBatFirst(ed: Editor, p: ThemeProject): Promise<boolean> {
  if (ed.root?.activeTheme?.toLowerCase() !== p.name.toLowerCase()) return true;
  if (!(await api.retrobatRunning().catch(() => false))) return true;
  const ok = await ask('RetroBat is running with this theme, so its files are in use. Close RetroBat first?', { title: 'RetroBat is running', kind: 'warning', okLabel: 'Close RetroBat', cancelLabel: 'Cancel' });
  if (!ok) return false;
  try {
    await api.closeRetrobat();
    return true;
  } catch (e) {
    ed.notify(String(e), 'error');
    return false;
  }
}

/**
 * Puts the whole theme back as it was in a version or a backup (`zip`; `what` names it in the
 * message). The theme as it is now, unsaved edits included, is kept first as "Before going back".
 * If anything goes wrong, the theme stays open just as it was, unsaved edits and undo included.
 */
export async function goBack(this: Editor, zip: string, what: string): Promise<boolean> {
  const p = this.project;
  if (!p || this.busy) return false;
  this.busy = true;
  if (!(await closeRetroBatFirst(this, p)) || this.project !== p) {
    this.busy = false;
    return false;
  }
  const unsaved = this.unsavedFiles();
  // A video still being made belongs to the theme as it is now.
  this.movingJob++;
  this.surpriseJob++;
  const selection = this.selection;
  // Close the editor view first so no picture or video of the theme is still in use.
  this.closePicturePalette();
  this.project = null;
  this.selection = [];
  this.notify('Keeping the theme as it is now first…', 'info', 600000);
  await new Promise((r) => setTimeout(r, 150));
  let before: VersionInfo;
  try {
    before = await api.goBack(p.dir, zip, unsaved);
  } catch (e) {
    this.project = p;
    this.selection = selection;
    this.rev++;
    this.busy = false;
    this.notify(String(e), 'error', 12000);
    return false;
  }
  // The edits are in the version now, not waiting to be offered back.
  await api.clearRecovery(this.recoveryKey(p.dir)).catch(() => {});
  this.backedUp.add(p.dir);
  this.busy = false;
  this.versionsRev++;
  this.toast = null;
  await this.openTheme(p.dir);
  if (this.project) this.notify(`You're back at ${what}.`, 'info', 12000, { label: 'Undo', run: () => void this.goBack(before.path, 'the theme as it was before') });
  return true;
}

/** Makes a separate theme from a version, and opens it unless the open theme has unsaved edits. */
export async function versionAsTheme(this: Editor, id: string, name: string): Promise<void> {
  const dest = await api.versionAsTheme(id, name);
  const open = async () => {
    this.closeTheme();
    await this.openTheme(dest);
  };
  if (!this.dirtyCount) {
    await open();
    if (this.project) this.notify(`“${name.trim()}” was made from that version.`);
    return;
  }
  await this.refreshThemes();
  this.notify(`“${name.trim()}” was made from that version. It's on Home, under Your themes.`, 'info', 8000);
}
