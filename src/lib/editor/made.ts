// What the console logos (#75) and console backgrounds (#80) drawn by the app share: their folder
// of PNGs (one per console), drawing and writing a set, and drawing it again in place.

import type { Editor } from '../editor.svelte';
import { api, registerVirtualPng } from '../api';
import { join } from '../path';
import { encodePng } from '../png';
import type { SystemInfo } from '../theme/systems';
import type { ThemeProject } from '../theme/project';
import { MADE_DIR } from '../theme/logoMaker';
import { keepGone, noteArt } from './artwork';

/**
 * The consoles with a made picture in a folder (theme names); null when there are none. A set that
 * a save cleaned up still counts: it is drawn again when undo goes back to it (#87).
 */
export function madeThemes(p: ThemeProject | null, dir: string, folder: string): Set<string> | null {
  const at = `${dir}/${folder}/`.toLowerCase();
  const themes = new Set((p?.assets ?? []).filter((a) => a.rel.toLowerCase().startsWith(at) && a.rel.toLowerCase().endsWith('.png')).map((a) => a.rel.slice(at.length).replace(/\.png$/i, '')));
  for (const t of p?.goneMade.get(`${dir}/${folder}`.toLowerCase()) ?? []) themes.add(t);
  return themes.size ? themes : null;
}

/** The console with this theme name; one RetroBat no longer lists keeps its theme name as its name. */
export function systemOf(ed: Editor, theme: string): SystemInfo {
  return ed.systems.find((s) => (s.theme || s.name) === theme) ?? { name: theme, theme, fullName: theme, manufacturer: '', releaseYear: '', hardwareType: '' };
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Draws on a canvas and gives the PNG as base64; `edit` changes the pixels, which are then packed tighter. */
export async function canvasPng(w: number, h: number, draw: (c: OffscreenCanvasRenderingContext2D) => void, edit?: (px: Uint8ClampedArray) => void): Promise<string> {
  const canvas = new OffscreenCanvas(w, h);
  const c = canvas.getContext('2d', edit ? { willReadFrequently: true } : undefined)!;
  draw(c);
  if (edit) {
    const px = c.getImageData(0, 0, w, h).data;
    edit(px);
    return base64(await encodePng(px, w, h));
  }
  return base64(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()));
}

/** Runs `make` (writing a new set and putting it in the theme): a save meanwhile leaves its folder alone. */
export async function making<T>(ed: Editor, make: () => Promise<T>): Promise<T> {
  ed.makingSets++;
  try {
    return await make();
  } finally {
    ed.makingSets--;
  }
}

/** What draws the pictures in this folder again: logos or backgrounds. */
const redrawerOf = (ed: Editor, dir: string): Redrawer => (dir === MADE_DIR ? ed.redraws.logos : ed.redraws.backgrounds);

/** Writes one picture and shows it. Closing the theme waits for it when artwork has to go back. */
async function writePng(ed: Editor, abs: string, data: string) {
  const writing = api.writeBinary(abs, data);
  ed.artWrite = writing.catch(() => {});
  await writing;
  registerVirtualPng(abs, data);
}

/** Draws and writes a set of pictures, saying how far it is. Whether they were all written. */
export async function writeMade(ed: Editor, dir: string, folder: string, systems: SystemInfo[], what: string, png: (name: string) => Promise<string>): Promise<boolean> {
  const p = ed.project;
  if (!p) return false;
  await ed.ensureBackup();
  if (ed.project !== p) return false;
  noteArt(ed, `${dir}/${folder}`);
  // The same set made again: until all of it is written, what its pictures look like isn't known.
  if (madeThemes(p, dir, folder)) redrawerOf(ed, dir).unsure(p.dir);
  const written: string[] = [];
  for (const [i, s] of systems.entries()) {
    if (ed.project !== p) return false;
    const rel = `${dir}/${folder}/${s.theme || s.name}.png`;
    if (systems.length > 3) ed.notify(`Drawing ${what}… ${i + 1} of ${systems.length}`, 'info', 600000);
    try {
      const data = await png(s.fullName || s.name);
      if (ed.project !== p) return false;
      await writePng(ed, join(p.dir, rel), data);
    } catch (e) {
      ed.notify(`Couldn’t write the ${what}: ${e}`, 'error');
      return false;
    }
    written.push(rel);
  }
  if (ed.project !== p) return false;
  putInTheme(p, dir, folder, written);
  return true;
}

/** All of a set's pictures are in the theme's folder now. */
function putInTheme(p: ThemeProject, dir: string, folder: string, rels: string[]) {
  const known = new Set(p.assets.map((a) => a.rel.toLowerCase()));
  p.setAssets([...p.assets, ...rels.filter((r) => !known.has(r.toLowerCase())).map((rel) => ({ rel, kind: 'image' as const, size: 0 }))]);
  if (p.goneMade.delete(`${dir}/${folder}`.toLowerCase())) keepGone(p);
}

/** Takes the "Drawing…" note away when it stopped halfway. */
export function clearProgress(ed: Editor, what: string) {
  if (ed.toast?.text.startsWith(`Drawing ${what}`)) ed.toast = null;
}

/** Draws a set's pictures again in the same files (no undo step), and shows them, while `still`. Whether all were written. */
export async function redrawMade(ed: Editor, dir: string, folder: string, themes: Iterable<string>, still: () => boolean, png: (name: string) => Promise<string>): Promise<boolean> {
  const p = ed.project;
  if (!p) return false;
  const all = [...themes];
  for (const t of all) {
    if (!still()) return false;
    const s = systemOf(ed, t);
    try {
      const abs = join(p.dir, `${dir}/${folder}/${t}.png`);
      const data = await png(s.fullName || s.name);
      // Closed (or its folder replaced) meanwhile: nothing more goes into it.
      if (ed.project !== p || !still()) return false;
      await writePng(ed, abs, data);
    } catch {
      return false;
    }
  }
  if (ed.project !== p) return false;
  // One a save had cleaned up is back (#87).
  if (p.goneMade.has(`${dir}/${folder}`.toLowerCase())) {
    const rels = all.map((t) => `${dir}/${folder}/${t}.png`);
    putInTheme(p, dir, folder, rels);
    // It can have been saved while it was missing: closing without saving then puts it back too.
    p.addSaved(rels);
  }
  // The preview shows the new pictures.
  ed.rev++;
  return true;
}

/** Draws a closed theme's pictures again as it was saved (#86). Whether all were written. */
export async function putMadeBack(ed: Editor, p: ThemeProject, relDir: string, themes: Iterable<string>, png: (name: string) => Promise<string>): Promise<boolean> {
  let all = true;
  for (const t of themes) {
    const s = systemOf(ed, t);
    try {
      await writePng(ed, join(p.dir, `${relDir}/${t}.png`), await png(s.fullName || s.name));
    } catch {
      all = false;
    }
  }
  return all;
}

/**
 * Draws made pictures again a moment after what they're drawn with changes (`key`, '' for none).
 * The first look at a theme only notes what its pictures were drawn with.
 */
export class Redrawer {
  /** Per theme folder; `done` once every picture was written. */
  #drawn = new Map<string, { key: string; done: boolean; missed?: boolean }>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #waiting: (() => Promise<void>) | null = null;
  #drawing: Promise<void> = Promise.resolve();
  /** What is being drawn now; `stop` once that's out of date (#90). */
  #now: { drawn: { key: string; done: boolean }; stop: boolean } | null = null;

  constructor(
    private ed: Editor,
    /** The set's folder in the theme, or null. */
    private folder: () => string | null,
    private key: () => string,
    private redraw: (still: () => boolean) => Promise<boolean>,
  ) {}

  /** Whether nothing has to be drawn for `key`. */
  #right(p: ThemeProject, key: string): boolean {
    const drawn = this.#drawn.get(p.dir);
    if (drawn?.key !== key) return false;
    // A save cleaned the set up and undo went back to it (#87): drawn again, once.
    return this.#now?.drawn === drawn || drawn.missed === true || !p.goneMade.has((this.folder() ?? '').toLowerCase());
  }

  #stop() {
    if (!this.#now) return;
    this.#now.stop = true;
    this.#now.drawn.key = '';
  }

  sync() {
    const p = this.ed.project;
    const key = this.key();
    // Half a set in colors that are no longer the theme's: the rest isn't drawn (#90).
    if (this.#now && this.#now.drawn.key !== key) this.#stop();
    if (!p || !key) return;
    const folder = this.folder();
    if (!this.#drawn.has(p.dir) && !p.goneMade.has((folder ?? '').toLowerCase())) return void this.#drawn.set(p.dir, { key, done: true });
    if (this.#right(p, key)) return;
    if (folder && !this.ed.changedArt.has(folder)) noteArt(this.ed, folder);
    if (this.#timer) clearTimeout(this.#timer);
    this.#waiting = async () => {
      const again = this.key();
      if (this.ed.project !== p || !again || this.#right(p, again)) return;
      const drawn: { key: string; done: boolean; missed?: boolean } = { key: again, done: false };
      const now = (this.#now = { drawn, stop: false });
      this.#drawn.set(p.dir, drawn);
      try {
        drawn.done = await this.redraw(() => !now.stop);
      } finally {
        this.#now = null;
      }
      drawn.missed = !drawn.done;
      // Closed halfway: some pictures are still the old ones, so opening it again draws them all.
      if (now.stop || (!drawn.done && this.ed.project !== p)) drawn.key = '';
      this.ed.tidyArt();
    };
    this.#timer = setTimeout(() => this.settle(), 400);
  }

  /** Draws what is waiting now, and waits for it. */
  settle(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    const draw = this.#waiting;
    this.#waiting = null;
    if (draw) this.#drawing = this.#drawing.then(draw).catch(() => {});
    return this.#drawing;
  }

  /** The pictures were just drawn with `key`; drawn again if the theme has other colors or fonts by now. */
  drew(key: string) {
    if (this.ed.project) this.#drawn.set(this.ed.project.dir, { key, done: true });
    this.sync();
  }

  /** Drops what is waiting to be drawn and stops what is being drawn; waits until it has. */
  drop(): Promise<void> {
    this.#stop();
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#waiting = null;
    return this.#drawing;
  }

  /** Whether the pictures on disk are all known to be drawn with `key`. */
  has(dir: string, key: string): boolean {
    const drawn = this.#drawn.get(dir);
    return !!drawn?.done && drawn.key === key && !this.ed.project?.goneMade.has((this.folder() ?? '').toLowerCase());
  }

  /** The pictures may be changed by something else now: the next look draws them again. */
  unsure(dir: string) {
    this.#drawn.set(dir, { key: '', done: false });
  }

  forget(dir: string) {
    this.#drawn.delete(dir);
  }
}
