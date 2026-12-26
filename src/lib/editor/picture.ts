// Make a palette from a picture (#73): pick a picture on this PC, look at a small copy of it,
// and apply one of the three palettes made from it like a built-in palette, optionally with the
// picture itself as a dimmed full-screen background. The picture is read here and never uploaded.
// Part of the editor (editor.svelte.ts): each function is a method of the editor (`this`).

import type { Editor } from '../editor.svelte';
import { api } from '../api';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { basename, join, relative, dirname } from '../path';
import { blobBase64 } from '../raster';
import { isVisible } from '../render';
import { addElementChange, addPropChange, insertTarget, setTextChange, type Change } from '../theme/edits';
import { sharedIn } from '../theme/consoles';
import { pastedPath } from '../theme/assetDrop';
import type { Palette } from '../theme/presets';
import type { ResolvedElement } from '../theme/resolver';
import type { ThemeProject } from '../theme/project';
import { GAME_VIEWS } from '../theme/designs';
import { backgroundCopy, BACKGROUND_MAX, fitSize, hasSeeThrough, pictureBgBody, pictureColours, pictureInfo, pictureTooBig, PICTURE_BG_NAME, PICTURE_BG_OPACITY, ANALYSE_SIZE, type PictureColours } from '../theme/pictureColors';

/** A picture picked for a palette, and what was found in it. */
export interface PicturePick {
  name: string;
  blob: Blob;
  /** An address of a small copy of the picture in this page only (shown in the dialog). */
  url: string;
  /** Its size as shown (a turned phone photo upright). */
  width: number;
  height: number;
  kind: 'png' | 'jpg' | 'other';
  /** The JPEG "rotate this" tag (1: upright). */
  orientation?: number;
  found: PictureColours;
}

const PICTURE_TYPES = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];

/** The size the dialog shows the picture at (longest side), and the size it's decoded at to be looked at. */
const PREVIEW_SIZE = 720;
const DECODE_SIZE = 512;

/** In the browser preview (development and the demo) there's no Tauri: a page file picker is used. */
const inBrowser = () => typeof window !== 'undefined' && !!(window as unknown as { __ccsBrowser?: boolean }).__ccsBrowser;

/** The browser's own file picker (the browser preview only). */
function browserPick(): Promise<File | null> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PICTURE_TYPES.map((e) => `.${e}`).join(',');
    input.style.display = 'none';
    document.body.append(input);
    let settled = false;
    const finish = (f: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      window.removeEventListener('focus', onFocus);
      done(f);
    };
    // Some browsers don't say when the picker is closed without a pick: the page getting focus
    // back with no file chosen (after a moment, as "change" can come just after) counts as that.
    const onFocus = () => setTimeout(() => !input.files?.length && finish(null), 600);
    input.addEventListener('change', () => finish(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => finish(null), { once: true });
    window.addEventListener('focus', onFocus);
    input.click();
  });
}

/** Bytes as the app hands them over (an ArrayBuffer; a list of numbers in older versions). */
function bytesOf(x: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  return x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : Uint8Array.from(x);
}

/** Asks for a picture and reads it on this PC (through the app, so the page can look at its pixels). */
async function pickFile(): Promise<{ name: string; blob: Blob } | null> {
  if (inBrowser()) {
    const f = await browserPick();
    return f ? { name: f.name, blob: f } : null;
  }
  const picked = await openDialog({ title: 'Pick a picture to make a palette from', multiple: false, filters: [{ name: 'Pictures', extensions: PICTURE_TYPES }] });
  const path = Array.isArray(picked) ? picked[0] : picked;
  if (!path) return null;
  const bytes = bytesOf(await api.readPicture(path));
  return { name: basename(path), blob: new Blob([bytes as BlobPart]) };
}

/** A friendly reason a picture can't be used, shown as it is. */
class PictureProblem extends Error {}

/**
 * Decodes a picture no larger than needed: `longest` on its longest side, or its own size if
 * smaller (so a huge picture is never held at full size when the browser can shrink it on the way).
 */
async function decode(blob: Blob, width: number, height: number, longest: number): Promise<ImageBitmap> {
  const s = fitSize(width, height, longest);
  if (s.width >= width) return createImageBitmap(blob);
  try {
    // Only the width: the height follows the picture's shape, however it's turned.
    return await createImageBitmap(blob, { resizeWidth: s.width, resizeQuality: 'medium' });
  } catch {
    return createImageBitmap(blob);
  }
}

function canvasOf(bitmap: ImageBitmap, longest: number): HTMLCanvasElement {
  const size = fitSize(bitmap.width, bitmap.height, longest);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(bitmap, 0, 0, size.width, size.height);
  return canvas;
}

const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error('no picture'))), type, quality));

/** Its size and kind from its first bytes (the whole file when they don't say). */
async function infoOf(blob: Blob) {
  return pictureInfo(new Uint8Array(await blob.slice(0, 1 << 20).arrayBuffer())) ?? (blob.size > 1 << 20 ? pictureInfo(new Uint8Array(await blob.arrayBuffer())) : null);
}

/** Looks at a picture: its size, kind and main colors, from a small copy made in memory. */
async function readPicture(name: string, blob: Blob): Promise<PicturePick> {
  const info = await infoOf(blob);
  if (!info) throw new PictureProblem('That file isn’t a picture the app can read. Try a PNG or JPEG.');
  if (pictureTooBig(info.width, info.height))
    throw new PictureProblem(`That picture is too large to open (${info.width.toLocaleString()} × ${info.height.toLocaleString()} pixels). Try a smaller copy of it.`);
  const bitmap = await decode(blob, info.width, info.height, DECODE_SIZE);
  try {
    const small = canvasOf(bitmap, ANALYSE_SIZE);
    const found = pictureColours(small.getContext('2d')!.getImageData(0, 0, small.width, small.height));
    // The dialog shows a small copy, not the picture at full size.
    const preview = await canvasBlob(canvasOf(bitmap, PREVIEW_SIZE), 'image/png');
    return { name, blob, url: URL.createObjectURL(preview), width: info.width, height: info.height, kind: info.kind, orientation: info.orientation, found };
  } finally {
    bitmap.close();
  }
}

/** "From a picture…": asks for a picture and opens the dialog with the palettes made from it. */
export async function pickPicturePalette(this: Editor) {
  if (this.picturePicking || this.sharedOnly('Color palettes')) return;
  this.picturePicking = true;
  try {
    let file: { name: string; blob: Blob } | null;
    try {
      file = await pickFile();
    } catch (e) {
      this.notify(`Couldn't read that picture: ${e}`, 'error');
      return;
    }
    if (!file) return;
    try {
      const pick = await readPicture(file.name, file.blob);
      this.closePicturePalette();
      this.picturePalette = pick;
    } catch (e) {
      this.notify(e instanceof PictureProblem ? e.message : 'That file isn’t a picture the app can read. Try a PNG or JPEG.', 'error');
    }
  } finally {
    this.picturePicking = false;
  }
}

export function closePicturePalette(this: Editor) {
  if (this.picturePalette?.url) URL.revokeObjectURL(this.picturePalette.url);
  this.picturePalette = null;
}

/** The picture as the theme keeps it: PNG or JPEG (RetroBat reads both), upright, not too big. */
async function backgroundData(pick: PicturePick): Promise<{ blob: Blob; ext: 'png' | 'jpg' }> {
  const how = backgroundCopy(pick.kind, pick.width, pick.height, pick.orientation ?? 1);
  if (!how.redraw) return { blob: pick.blob, ext: how.ext };
  const max = Math.min(BACKGROUND_MAX, 1920);
  const bitmap = await decode(pick.blob, pick.width, pick.height, max);
  try {
    const canvas = canvasOf(bitmap, max);
    // JPEG has no see-through parts (they'd turn black): a picture with some stays a PNG.
    const ext = how.ext === 'jpg' && pick.kind === 'other' && hasSeeThrough(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data) ? 'png' : how.ext;
    return { blob: await canvasBlob(canvas, ext === 'png' ? 'image/png' : 'image/jpeg', 0.9), ext };
  } finally {
    bitmap.close();
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * A copy of exactly these bytes already in the theme's pictures folder (so applying the same
 * picture again reuses it instead of adding another file), the current background's first.
 */
async function sameCopy(p: ThemeProject, bytes: Uint8Array, ext: string, current: string | null): Promise<string | null> {
  const folder = '_inc/images/';
  const candidates = p.assets
    .filter((a) => a.rel.toLowerCase().startsWith(folder) && a.rel.toLowerCase().endsWith(`.${ext}`) && a.size === bytes.length)
    .sort((a, b) => Number(b.rel === current) - Number(a.rel === current));
  for (const a of candidates) {
    try {
      if (sameBytes(bytesOf(await api.readPicture(join(p.dir, a.rel))), bytes)) return a.rel;
    } catch {
      // Unreadable: not the same.
    }
  }
  return null;
}

/** The screens the background picture goes on: the system screen and the game screens. */
function backgroundViews(this: Editor): string[] {
  const res = this.themeRes;
  return res ? ['system', ...GAME_VIEWS].filter((v) => res.views.has(v)) : [];
}

/**
 * Sets a property of an element for every console: where it's set already, or added to the
 * element's own block when it isn't set (or only for one console).
 */
function propChange(el: ResolvedElement, view: string, prop: string, value: string): Change | null {
  const at = sharedIn(el.history.get(prop));
  if (at) return setTextChange(at.file, at.node, value);
  const target = insertTarget(el, view);
  return target ? addPropChange(target, prop, value) : null;
}

/** The theme-relative path of the background picture the theme has now, if any. */
function currentBackground(this: Editor, p: ThemeProject): string | null {
  const value = this.themeRes?.views.get('system')?.elements.get(PICTURE_BG_NAME)?.props.get('path')?.value;
  if (!value || !p.entry) return null;
  return relative(p.dir, join(dirname(p.entry.abs), value)).replace(/\\/g, '/');
}

/**
 * Applies a palette made from the picture, like a built-in one (the whole theme, or one console
 * in console-only mode), with the picture as a dimmed full-screen background when `background`
 * (whole theme only): copied into the theme, placed behind everything at about 35%. Without it,
 * a background picture added before is hidden, as it belongs to another palette. One undo step.
 * Returns false when nothing could change.
 */
export async function applyPicturePalette(this: Editor, palette: Palette, background: boolean): Promise<boolean> {
  const p = this.project;
  const pick = this.picturePalette;
  const res0 = this.res;
  if (!p || !res0 || this.sharedOnly('Color palettes')) return false;
  // The same rule as the built-in palettes: nothing is copied for a theme they can't map onto.
  if (!Object.keys(palette.colors).some((name) => res0.vars.has(name))) {
    this.notify('This theme names its colors differently; change them in Colors.', 'error');
    return false;
  }
  const withBg = background && !!pick && !this.consoleOnly;
  let rel: string | null = null;
  if (withBg) {
    try {
      const { blob, ext } = await backgroundData(pick);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      rel = await sameCopy(p, bytes, ext, currentBackground.call(this, p));
      if (!rel) {
        rel = pastedPath(pick.name, ext, p.assets.map((a) => a.rel));
        await api.writeBinary(join(p.dir, rel), await blobBase64(blob));
        p.setAssets(await api.listThemeFiles(p.dir));
        this.rev++;
      }
    } catch (e) {
      this.notify(`Couldn't copy the picture into the theme: ${e}`, 'error');
      return false;
    }
    // The theme may have been closed while the picture was copied.
    if (this.project !== p) return false;
  }
  let n = 0;
  this.group(`palette from a picture${this.consoleOnly ? ` for ${this.consoleName}` : ''}`, () => {
    n = this.applyPalette(palette);
    if (!n || this.consoleOnly) return;
    for (const view of backgroundViews.call(this)) {
      const res = this.themeRes;
      if (!res || !p.entry) return;
      const el = res.views.get(view)?.elements.get(PICTURE_BG_NAME);
      let changes: Change[];
      if (!rel) {
        // No background this time: one added before belongs to another palette, so it's hidden.
        const hide = el && isVisible(el) ? propChange(el, view, 'visible', 'false') : null;
        changes = hide ? [hide] : [];
      } else {
        const path = `./${relative(dirname(p.entry.abs), join(p.dir, rel))}`;
        // Made before: it shows the new picture instead (adding what it doesn't set).
        changes = el
          ? [['path', path], ['opacity', String(PICTURE_BG_OPACITY)], ['visible', 'true']].map(([prop, value]) => propChange(el, view, prop, value)).filter((c): c is Change => !!c)
          : [addElementChange(p, res, view, 'image', PICTURE_BG_NAME, pictureBgBody(path))];
      }
      if (changes.length) this.commit(`background picture on ${view}`, changes);
    }
  });
  if (!n) {
    this.notify('This theme names its colors differently; change them in Colors.', 'error');
    return false;
  }
  this.notify(`Palette from your picture applied${this.consoleOnly ? ` to ${this.consoleName} only` : ''}.${this.ownColoursNote()} Ctrl+Z to undo.`);
  return true;
}
