// What the console logos (#75) and console backgrounds (#80) drawn by the app share: their folder
// of PNGs (one per console), drawing and writing a set, and drawing it again in place.

import type { Editor } from '../editor.svelte';
import { api, registerVirtualPng } from '../api';
import { join } from '../path';
import { encodePng } from '../png';
import type { SystemInfo } from '../theme/systems';
import type { ThemeProject } from '../theme/project';
import { MADE_DIR } from '../theme/logoMaker';

/** The consoles with a made picture in a folder (theme names); null when there are none. */
export function madeThemes(p: ThemeProject | null, dir: string, folder: string): Set<string> | null {
  const at = `${dir}/${folder}/`.toLowerCase();
  const themes = new Set((p?.assets ?? []).filter((a) => a.rel.toLowerCase().startsWith(at) && a.rel.toLowerCase().endsWith('.png')).map((a) => a.rel.slice(at.length).replace(/\.png$/i, '')));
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

/**
 * Notes that artwork in this folder is about to be drawn while there are unsaved AI changes (#86):
 * closing without saving draws the saved look again (see savedArtJobs).
 */
export function noteAiArt(ed: Editor, relDir: string) {
  if (ed.aiWorking !== null || ed.hasUnsavedAi || ed.aiArt.has(relDir)) ed.aiArt.set(relDir, Date.now());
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
  noteAiArt(ed, `${dir}/${folder}`);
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
  const known = new Set(p.assets.map((a) => a.rel.toLowerCase()));
  p.setAssets([...p.assets, ...written.filter((r) => !known.has(r.toLowerCase())).map((rel) => ({ rel, kind: 'image' as const, size: 0 }))]);
  return true;
}

/** Takes the "Drawing…" note away when it stopped halfway. */
export function clearProgress(ed: Editor, what: string) {
  if (ed.toast?.text.startsWith(`Drawing ${what}`)) ed.toast = null;
}

/** Draws a set's pictures again in the same files (no undo step), and shows them. Whether all were written. */
export async function redrawMade(ed: Editor, dir: string, folder: string, themes: Iterable<string>, png: (name: string) => Promise<string>): Promise<boolean> {
  const p = ed.project;
  if (!p) return false;
  for (const t of [...themes]) {
    const s = systemOf(ed, t);
    try {
      const abs = join(p.dir, `${dir}/${folder}/${t}.png`);
      const data = await png(s.fullName || s.name);
      // Closed (or its folder replaced) meanwhile: nothing more goes into it.
      if (ed.project !== p) return false;
      await writePng(ed, abs, data);
    } catch {
      return false;
    }
  }
  if (ed.project !== p) return false;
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
  #drawn = new Map<string, { key: string; done: boolean }>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #waiting: (() => Promise<void>) | null = null;
  #drawing: Promise<void> = Promise.resolve();

  constructor(
    private ed: Editor,
    private key: () => string,
    private redraw: () => Promise<boolean>,
  ) {}

  sync() {
    const p = this.ed.project;
    const key = this.key();
    if (!p || !key) return;
    const drawn = this.#drawn.get(p.dir);
    if (drawn === undefined) return void this.#drawn.set(p.dir, { key, done: true });
    if (drawn.key === key) return;
    if (this.#timer) clearTimeout(this.#timer);
    this.#waiting = async () => {
      const again = this.key();
      if (this.ed.project !== p || !again || this.#drawn.get(p.dir)?.key === again) return;
      const now = { key: again, done: false };
      this.#drawn.set(p.dir, now);
      now.done = await this.redraw();
      // Closed halfway: some pictures are still the old ones, so opening it again draws them all.
      if (!now.done && this.ed.project !== p) now.key = '';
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

  /** The pictures were just drawn with what they'd be drawn with now. */
  now() {
    if (this.ed.project) this.#drawn.set(this.ed.project.dir, { key: this.key(), done: true });
  }

  /** Drops what is waiting to be drawn, and waits for what is being drawn. */
  drop(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#waiting = null;
    return this.#drawing;
  }

  /** Whether the pictures on disk are all known to be drawn with `key`. */
  has(dir: string, key: string): boolean {
    const drawn = this.#drawn.get(dir);
    return !!drawn?.done && drawn.key === key;
  }

  /** The pictures may be changed by something else now: the next look draws them again. */
  unsure(dir: string) {
    this.#drawn.set(dir, { key: '', done: false });
  }

  forget(dir: string) {
    this.#drawn.delete(dir);
  }
}
