// Saving, backups, recovering unsaved edits, exporting, and handing the theme to RetroBat.
// Part of the editor (editor.svelte.ts): each function is a method of the editor (`this`),
// attached to it there, so callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import { type ThemeFile, ThemeProject } from '../theme/project';
import { api, type SaveFile } from '../api';
import { save as saveDialog } from '@tauri-apps/plugin-dialog';
import { question as ask } from './question';
import { basename, join, pathKey } from '../path';
import { MOVING_DIR } from '../theme/movingBg';
import { LOGOS_VAR, MADE_DIR, parseLogos } from '../theme/logoMaker';
import { BGS_DIR, BGS_VAR, parseBgs } from '../theme/bgMaker';
import { madeThemes } from './made';
import { keepGone } from './artwork';
import { keepVideos } from './goneVideos';
import { prefs } from '../prefs.svelte';
import { screenSize } from '../theme/context';
import { resolveTheme } from '../theme/resolver';
import { themeFontCss } from '../preview.svelte';

/**
 * A file as it is written. One ChannelCraft made and then undid is empty now: it is deleted, never
 * saved empty (RetroBat can't read a theme that includes an empty file).
 */
export function toSaveFile(p: ThemeProject, file: ThemeFile, src: string): SaveFile {
  return { rel: file.rel, text: src, bom: file.bom, remove: file !== p.entry && !src.trim() };
}

/** Themes the failed early backup was already told about, this session. */
const toldNoBackup = new Set<string>();

/** Makes this session's backup, saying so when it takes longer than about a second (#81). */
async function backUp(ed: Editor, dir: string): Promise<string> {
  let said: Editor['toast'] = null;
  const timer = setTimeout(() => {
    ed.notify('Backing up your theme first…', 'info', 600000);
    said = ed.toast;
  }, 1000);
  try {
    return await api.backupTheme(dir, prefs.v.backupsKeep, 'before saving');
  } finally {
    clearTimeout(timer);
    // Another message that came meanwhile stays.
    if (said && ed.toast === said) ed.toast = null;
  }
}

/** Makes a backup zip of the open theme once per session, before anything is written to it. */
export async function ensureBackup(this: Editor) {
  const p = this.project;
  if (!p || this.backedUp.has(p.dir)) return;
  try {
    await backUp(this, p.dir);
    this.backedUp.add(p.dir);
  } catch (e) {
    // An AI app's change never asks: it checked for a backup before it began (see backupQuietly).
    if (this.aiWorking !== null) return;
    // In a plain browser nothing gets written anyway.
    if (String(e).includes('Browser preview is read-only') || toldNoBackup.has(p.dir)) return;
    toldNoBackup.add(p.dir);
    // A window, not a message: what comes next would replace the message at once.
    await ask(`The theme couldn't be backed up first: ${String(e).replace(/\.$/, '')}.\n\nChannelCraft goes on without this backup, and tries again when you save.`, { title: 'No backup was made', kind: 'warning', okLabel: 'OK', cancelLabel: 'Close' });
  }
}

/** The same backup for an AI app's change (#86), without questions: whether the theme can be changed now. */
export async function backupQuietly(this: Editor): Promise<boolean> {
  const p = this.project;
  if (!p) return false;
  if (this.backedUp.has(p.dir)) return true;
  try {
    await backUp(this, p.dir);
    this.backedUp.add(p.dir);
    return true;
  } catch (e) {
    return String(e).includes('Browser preview is read-only');
  }
}

export function recoveryKey(this: Editor, dir: string) {
  return dir.replace(/[^A-Za-z0-9]+/g, '_').slice(-120);
}

/** Recovery files written in this session (by key), so one can be cleared when it's no longer needed. */
const keptRecovery = new Set<string>();

/**
 * The kept files that still differ from the theme as it is now (`current` gives a file's text by
 * its relative path, or undefined when the file is gone). Undoing back to the saved theme leaves
 * nothing to restore (#43).
 */
export function changedSinceKept<F extends { rel: string; src: string }>(files: F[], current: (rel: string) => string | undefined): F[] {
  return files.filter((f) => {
    const now = current(f.rel);
    return now !== undefined && now !== f.src;
  });
}

/** Undone (or redone) back to the saved theme: the kept copy would only bring the undone edits back. */
export function forgetRecoveryIfClean(this: Editor) {
  const p = this.project;
  if (!p || p.dirtyFiles.length) return;
  const key = this.recoveryKey(p.dir);
  if (keptRecovery.delete(key)) api.clearRecovery(key).catch(() => {});
}

/** Every 20 s: keep unsaved edits in a recovery file, and save if autosave is on and due. */
export function startAutosave(this: Editor) {
  clearInterval(this.autosaveTimer);
  this.autosaveTimer = setInterval(() => {
    const p = this.project;
    if (!p || this.busy) return;
    const dirty = p.dirtyFiles;
    if (!dirty.length) return this.forgetRecoveryIfClean();
    // Changes an AI app made (#86) are only ever saved by you: autosave waits while there are some.
    // It also waits for a chat request (#3) to end: saving in the middle would end it.
    if (prefs.v.autosaveMinutes > 0 && this.aiWorking === null && !this.chatRun && !this.hasUnsavedAi && Date.now() - this.lastSave > prefs.v.autosaveMinutes * 60_000) {
      this.save();
      return;
    }
    if (prefs.v.keepRecovery) {
      const data = JSON.stringify({ dir: p.dir, time: Date.now(), ai: this.hasUnsavedAi || undefined, files: dirty.map((f) => ({ rel: f.rel, src: f.src, base: f.savedSrc.length })) });
      api.saveRecovery(this.recoveryKey(p.dir), data).catch(() => {});
      keptRecovery.add(this.recoveryKey(p.dir));
    }
  }, 20_000);
}

/** Offers back unsaved edits kept from a session that ended without saving. */
export async function offerRecovery(this: Editor, project: ThemeProject) {
  let raw: string | null = null;
  try {
    raw = await api.loadRecovery(this.recoveryKey(project.dir));
  } catch {
    return;
  }
  if (!raw) return;
  const data = JSON.parse(raw) as { time: number; ai?: boolean; files: { rel: string; src: string }[] };
  const fileOf = (rel: string) => project.files.get(pathKey(join(project.dir, rel)));
  const files = changedSinceKept(data.files, (rel) => fileOf(rel)?.src);
  if (!files.length) {
    // Nothing kept differs from the theme as saved: no question.
    await api.clearRecovery(this.recoveryKey(project.dir)).catch(() => {});
    return;
  }
  const when = new Date(data.time).toLocaleString();
  const restore = await ask(`ChannelCraft kept unsaved changes to ${files.length} file${files.length === 1 ? '' : 's'} of this theme from ${when}. Restore them?`, {
    title: 'Restore unsaved changes',
    kind: 'info',
    okLabel: 'Restore',
    cancelLabel: 'Discard them',
  });
  if (restore) {
    for (const f of files) {
      const file = fileOf(f.rel);
      if (file) project.setSource(file, f.src);
    }
    // An AI app made some of them: autosave still waits for you.
    this.aiLost = !!data.ai;
    this.rev++;
    this.notify('Unsaved changes restored. Save to keep them.');
  } else {
    await api.clearRecovery(this.recoveryKey(project.dir)).catch(() => {});
  }
}

export async function save(this: Editor) {
  const p = this.project;
  if (!p || this.busy || this.heldByAi()) return;
  // Saving is the user's alone (#86).
  if (this.acting === 'ai') return;
  const dirty = p.dirtyFiles;
  if (!dirty.length) {
    this.notify('Nothing to save');
    return;
  }
  this.busy = true;
  try {
    let backup = '';
    if (!this.backedUp.has(p.dir)) {
      backup = await backUp(this, p.dir);
      this.backedUp.add(p.dir);
    }
    // What is written is exactly what was there when Save was pressed; edits made while
    // saving stay unsaved.
    const sent = dirty.map((f) => ({ file: f, src: f.src }));
    const steps = this.undoStack;
    const undone = this.redoStack;
    const tiles = this.tileLooks;
    const lost = this.aiLost;
    const lostReqs = this.lostReqs.length;
    const files = sent.map(({ file, src }) => toSaveFile(p, file, src));
    try {
      await api.saveFiles(p.dir, files, false);
    } catch (e) {
      const msg = String(e);
      if (!msg.startsWith('CHANGED_OUTSIDE:')) throw e;
      const changed = JSON.parse(msg.slice('CHANGED_OUTSIDE:'.length)) as string[];
      const overwrite = await ask(
        `Another program changed ${changed.length === 1 ? 'this file' : 'these files'} since ChannelCraft read ${changed.length === 1 ? 'it' : 'them'}: ${changed.join(', ')}.\n\nSaving now replaces those changes with yours. (A backup of the theme was made when you first saved this session.)`,
        { title: 'Files changed outside ChannelCraft', kind: 'warning', okLabel: 'Save mine anyway', cancelLabel: 'Don’t save' },
      );
      if (!overwrite) {
        this.notify('Not saved. To see the other changes, use File → Reload from disk (your unsaved edits would be lost).');
        return;
      }
      await api.saveFiles(p.dir, files, true);
    }
    for (const { file, src } of sent) {
      file.savedSrc = src;
      file.dirty = file.src !== src;
    }
    await this.removeUnusedMoving();
    await this.removeUnusedMade();
    p.markSaved();
    p.ownTiles.saved = tiles;
    // The AI changes that were in it are yours now (#86); ones made meanwhile aren't.
    for (const e of steps) e.saved = true;
    // One that an earlier save had and this one hasn't.
    for (const e of undone) e.saved = undefined;
    if (lost) this.aiLost = false;
    this.lostReqs.splice(0, lostReqs);
    // Artwork drawn as it was just saved needs nothing on closing; what is still to be drawn does.
    this.tidyArt();
    // The next design keeps a version of what was saved (#78).
    this.uncover();
    // Compare shows the last save, which is now the same as the theme (#72).
    this.setCompare(false);
    this.rev++;
    this.lastSave = Date.now();
    keptRecovery.delete(this.recoveryKey(p.dir));
    api.clearRecovery(this.recoveryKey(p.dir)).catch(() => {});
    const saved = `Saved ${dirty.length} file${dirty.length === 1 ? '' : 's'}${backup ? ' (backup made first)' : ''}`;
    const issues = this.healthIssues.length;
    if (issues) this.notify(`${saved}. The health check found ${issues} thing${issues === 1 ? '' : 's'} worth a look.`, 'info', 6000, { label: 'Check', run: () => (this.showHealth = true) });
    else this.notify(saved);
  } catch (e) {
    this.notify(`Save failed: ${e}`, 'error');
  } finally {
    this.busy = false;
  }
}

export async function setActive(this: Editor) {
  const p = this.project;
  if (!p) return;
  try {
    await api.setActiveTheme(p.name);
    await this.refreshThemes();
    this.notify(`${p.name} is now RetroBat's theme`);
  } catch (e) {
    this.notify(String(e), 'error');
  }
}

export async function launch(this: Editor) {
  try {
    await api.launchRetrobat();
    this.notify('Starting RetroBat…');
  } catch (e) {
    this.notify(String(e), 'error');
  }
}

/**
 * Try it on the TV: saves, makes this RetroBat's theme and starts RetroBat. RetroBat writes its
 * settings back when it closes, so if it's open it is closed first (after asking), or it would
 * put its old theme back.
 */
export async function tryInRetroBat(this: Editor) {
  const p = this.project;
  if (!p || this.busy) return;
  if (this.dirtyCount) {
    await this.save();
    if (this.dirtyCount) return; // Save failed or was cancelled; it said why.
  }
  try {
    if (await api.retrobatRunning()) {
      const go = await ask('RetroBat is open. To show this theme it has to restart. Close RetroBat and open it again with this theme?', {
        title: 'Try it in RetroBat',
        kind: 'info',
        okLabel: 'Restart RetroBat',
        cancelLabel: 'Not now',
      });
      if (!go) return;
      this.notify('Closing RetroBat…', 'info', 20000);
      await api.closeRetrobat();
    }
    await api.setActiveTheme(p.name);
    await this.refreshThemes();
    await api.launchRetrobat();
    this.notify(`Starting RetroBat with ${p.name}…`);
  } catch (e) {
    this.notify(String(e), 'error');
  }
}

/** Saves the theme as a zip, ready to share or copy to another RetroBat. */
export async function exportZip(this: Editor) {
  const p = this.project;
  if (!p) return;
  const dest = await saveDialog({ title: 'Export theme', defaultPath: `${p.name}.zip`, filters: [{ name: 'Zip', extensions: ['zip'] }] });
  if (!dest) return;
  try {
    if (this.dirtyCount) await this.save();
    this.notify(`Exporting “${p.name}”… With many pictures this can take a little while.`, 'info', 600000);
    await api.exportTheme(p.dir, dest);
    this.notify(`Exported to ${dest}. To install it, unzip it into RetroBat's themes folder.`);
  } catch (e) {
    this.notify(`Export failed: ${e}`, 'error');
  }
}

/** Waits until the preview has drawn: its fonts and pictures loaded (at most `ms`). */
async function stageReady(stage: HTMLElement, ms = 4000) {
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await frame();
  const end = Date.now() + ms;
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, ms))]);
  while (Date.now() < end && [...stage.querySelectorAll('img')].some((i) => !i.complete)) await new Promise((r) => setTimeout(r, 100));
  await frame();
}

/**
 * Makes preview.png from the System menu, the screen RetroBat's theme list and the gallery show
 * (#31, #40), then goes back to the screen that was showing. Quiet: a failure is only a missing
 * picture.
 */
export async function makePreviewFromSystemMenu(this: Editor) {
  await this.makePreviewFromScreen({ view: 'system', file: 'theme.xml' });
}

/**
 * Makes preview.png from the given screen (the Publish dialog lets you pick one, #40), then goes
 * back to the screen that was showing. Quiet: a failure is only a missing picture.
 */
export async function makePreviewFromScreen(this: Editor, to: { view: string; file: string }) {
  const back = { view: this.view, file: this.screenFile };
  const keep = this.selection;
  const known = this.screens.some((s) => s.view === to.view && s.file === to.file);
  const moved = known && (back.view !== to.view || back.file !== to.file);
  const there = () => this.view === to.view && this.screenFile === to.file;
  if (moved) this.showScreen(to);
  // Not if the user moved to another screen meanwhile (Share doesn't block the window).
  await this.makePreviewImage(true, () => !moved || there());
  if (moved && there()) {
    this.showScreen(back);
    this.selection = keep;
  }
}

/**
 * Captures the current screen as the theme's preview.png (shown in RetroBat and here). `quiet`:
 * no message, and a failure is only a missing picture (used when a theme is made).
 */
export async function makePreviewImage(this: Editor, quiet = false, still: () => boolean = () => true) {
  const p = this.project;
  // No page to capture (the tests run the editor without one).
  if (typeof document === 'undefined') return;
  const stage = document.querySelector<HTMLElement>('.stage');
  if (!p || !stage) return;
  try {
    if (quiet) await stageReady(stage);
    const { toPng } = await import('html-to-image');
    const { width, height } = screenSize(this.settings);
    // Only the fonts this screen uses, inlined (#44), loaded first while the screen stays as it is.
    const used = usedFamilies(stage);
    const fontEmbedCSS = await themeFontCss((fam) => used.has(fam));
    if (!still()) return;
    await loadPictureFonts(fontEmbedCSS);
    if (!still()) return;
    const options = {
      width,
      height,
      pixelRatio: 1,
      // Text whose font still isn't ready shows in the next font, never left out (#46).
      fontEmbedCSS: fontEmbedCSS.replace(/@font-face \{/g, '@font-face { font-display: swap;'),
      style: { transform: 'none' },
      // A picture that can't be loaded (a missing console logo) is left blank, as on screen,
      // instead of failing the whole capture (#46).
      imagePlaceholder: BLANK_PNG,
      onImageErrorHandler: () => {},
      // It remembers pictures by address; without the part after "?" every file the dev server
      // sends (/__dev/file?path=…) would count as one picture on the next capture.
      includeQueryParams: true,
      filter: (n: Node) => !(n instanceof HTMLElement && (n.classList.contains('overlay') || n.classList.contains('behind'))) && copyable(n),
    };
    // Without the selection outline. It comes back after, unless something else was picked meanwhile.
    const keep = this.selection;
    this.selection = [];
    let url: string;
    try {
      await new Promise((r) => setTimeout(r, 50));
      if (!still()) return;
      url = await toPng(stage, options);
    } finally {
      if (!this.selection.length) this.selection = keep;
    }
    await api.writeBinary(join(p.dir, 'preview.png'), url.split(',')[1]);
    p.setAssets(await api.listThemeFiles(p.dir));
    this.rev++;
    await this.refreshThemes();
    if (!quiet) this.notify('Saved preview.png from this screen');
  } catch (e) {
    if (!quiet) this.notify(`Couldn't capture the screen: ${e instanceof Event ? 'a picture or font on it couldn’t be read' : e}`, 'error');
  }
}

/** The font families the texts in a part of the page use. */
export function usedFamilies(stage: HTMLElement): Set<string> {
  return new Set([...stage.querySelectorAll('*')].flatMap((n) => getComputedStyle(n).fontFamily.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''))));
}

/**
 * Gets the fonts of a picture loaded before it's drawn. A picture is drawn once, while a big font
 * (RetroBat's spare fonts are 5 MB) is still loading inside it, which leaves that text out. So a
 * small picture with a line in each font is drawn until every line shows, at most `ms`; the
 * browser keeps the fonts for the real one (#46).
 *
 * `readable` draws it from a data: address. The browser won't let the app read back one drawn from a
 * blob: address, so without it nothing is waited for (left so for preview.png, #86).
 */
export async function loadPictureFonts(css: string, ms = 5000, readable = false) {
  const families = [...css.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]);
  if (!families.length) return;
  const W = 64;
  const H = 24;
  const style = css.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const lines = families.map((f, i) => `<div style="position:absolute;left:0;top:${i * H}px;font:20px &quot;${f}&quot;;color:#000">AW</div>`).join('');
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = families.length * H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const end = Date.now() + ms;
  for (let n = 0; Date.now() < end; n++) {
    // A new picture each time (the comment makes it new): each is only drawn once.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${canvas.height}"><!--${n}--><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="background:#fff;width:${W}px;height:100%"><style>${style}</style>${lines}</div></foreignObject></svg>`;
    const src = readable ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, canvas.height);
      ctx.drawImage(img, 0, 0);
      // A line shows once its font has loaded (or failed, so the next font is used).
      if (families.every((_, i) => ctx.getImageData(0, i * H, W, H).data.some((v, k) => k % 4 === 0 && v < 128))) return;
    } catch {
      return; // Can't tell: the capture goes ahead, and text shows in the next font at worst.
    } finally {
      URL.revokeObjectURL(src);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * Whether a video or canvas can be copied into a picture. One the browser won't let the app read
 * (from a source that didn't allow it) would stop the whole capture, so it's left out (#46).
 */
export function copyable(n: Node): boolean {
  // A picture that didn't load shows nothing on screen. Leaving it out also stops the capture
  // remembering it as blank after the file is added (#46).
  if (n instanceof HTMLImageElement) return !(n.complete && n.naturalWidth === 0);
  if (!(n instanceof HTMLVideoElement || n instanceof HTMLCanvasElement)) return true;
  // A video with no size on screen would be copied as an empty picture, which fails the capture.
  if (n instanceof HTMLVideoElement && (!n.clientWidth || !n.clientHeight)) return false;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx?.drawImage(n, 0, 0, 1, 1);
    ctx?.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

/** A see-through 1×1 picture, drawn where a picture can't be loaded. */
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
/** The same for the pictures of aiShot.ts (this file shares functions only: they become the editor's). */
export const blankPng = () => BLANK_PNG;

/**
 * Deletes moving background videos (#68) in the app's own folder that no file of the theme names
 * any more: each design or color change made a new one. Never fails a save.
 */
export async function removeUnusedMoving(this: Editor) {
  const p = this.project;
  if (!p) return;
  // Undone to one that was cleaned up, and saved straight away.
  await this.videosBack();
  const dir = `${MOVING_DIR}/`.toLowerCase();
  const videos = p.assets.filter((a) => a.rel.toLowerCase().startsWith(dir) && a.rel.toLowerCase().endsWith('.webm'));
  if (!videos.length) return;
  // As it was just saved, and as it is now: it can have been changed meanwhile.
  const names = () => [...p.files.values()].map((f) => `${f.savedSrc}\n${f.src}`.toLowerCase()).join('\n');
  const usedIn = (text: string) => (a: { rel: string }) => text.includes(basename(a.rel).toLowerCase());
  const unused = videos.filter((a) => !usedIn(names())(a)).map((a) => a.rel);
  if (!unused.length) return;
  try {
    // Undo can still go back to them (#92).
    const stay = await keepVideos(p, unused);
    const used = usedIn(names());
    // By name: one made during this save isn't in the list, and stays.
    const remove = videos.filter((a) => unused.includes(a.rel) && !stay.includes(a.rel) && !used(a)).map((a) => basename(a.rel));
    if (!remove.length) return;
    const gone = new Set((await api.removeUnusedMoving(p.dir, remove))?.map((n) => n.toLowerCase()) ?? []);
    if (gone.size) p.setAssets(p.assets.filter((a) => !(a.rel.toLowerCase().startsWith(dir) && gone.has(basename(a.rel).toLowerCase()))));
  } catch {
    // Left for next time.
  }
}

/**
 * Deletes folders of console logos (#75) and backgrounds (#80) the app drew that the saved theme
 * doesn't use: each new set made a new folder (so undo could go back). Never fails a save.
 */
export async function removeUnusedMade(this: Editor) {
  // A set being drawn isn't in the theme yet, so it would look unused: the next save tidies up.
  if (this.makingSets) return;
  const p = this.project;
  if (!p?.assets.some((a) => [MADE_DIR, BGS_DIR].some((dir) => a.rel.toLowerCase().startsWith(`${dir}/`)))) return;
  const vars = (this.themeRes ?? this.res)?.vars;
  // Changed again while it was being saved: both the saved set and the new one are needed, so the next save tidies up.
  const saved = resolveTheme(p.asSaved(), this.env, 'theme.xml').vars;
  const [logos, savedLogos] = [vars, saved].map((v) => parseLogos(v?.get(LOGOS_VAR)?.value)?.folder);
  const [bgs, savedBgs] = [vars, saved].map((v) => parseBgs(v?.get(BGS_VAR)?.value)?.folder);
  if (logos === savedLogos) await removeFolders(this, MADE_DIR, logos, api.removeUnusedLogos);
  if (bgs === savedBgs) await removeFolders(this, BGS_DIR, bgs, api.removeUnusedBackgrounds);
}

async function removeFolders(ed: Editor, madeDir: string, used: string | undefined, remove: (dir: string, keep: string | null) => Promise<string[] | null>) {
  const p = ed.project;
  if (!p) return;
  const dir = `${madeDir}/`.toLowerCase();
  const folderOf = (rel: string) => rel.slice(dir.length).split('/')[0].toLowerCase();
  const folders = new Set(p.assets.filter((a) => a.rel.toLowerCase().startsWith(dir)).map((a) => folderOf(a.rel)));
  const keep = used?.toLowerCase() ?? null;
  if (![...folders].some((f) => f !== keep)) return;
  try {
    const gone = new Set((await remove(p.dir, keep))?.map((n) => n.toLowerCase()) ?? []);
    // Undo can still go back to them: then they're drawn again (#87).
    for (const f of gone) {
      const themes = madeThemes(p, madeDir, f);
      if (themes) p.goneMade.set(`${dir}${f}`, themes);
    }
    keepGone(p);
    if (gone.size) p.setAssets(p.assets.filter((a) => !(a.rel.toLowerCase().startsWith(dir) && gone.has(folderOf(a.rel)))));
  } catch {
    // Left for next time.
  }
}
