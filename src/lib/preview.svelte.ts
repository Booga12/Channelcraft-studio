import { fileUrl } from './api';
import { parsePair } from './theme/schema';
import type { ResolvedElement } from './theme/resolver';
import { fontChars, RETROBAT_FALLBACK_FONTS, type HasChar } from './theme/fontChars';
import { join } from './path';

/** Fonts, stretched SVGs and video stills on their way, for a picture that waits for them (aiShot.ts). */
const loading = new Set<Promise<unknown>>();

/** Remembers something the preview is loading until it's done, however that ends. */
function track(p: Promise<unknown>) {
  loading.add(p);
  p.finally(() => loading.delete(p)).catch(() => {});
}

/** What the preview is still loading by itself (its <img> pictures not included). */
export function previewLoading(): Promise<unknown>[] {
  return [...loading];
}

/** Bumped whenever a theme font finishes loading, so text re-measures. */
export const fontState = $state({ loaded: 0 });

const families = new Map<string, string>();
/** Fallback fonts the browser hasn't needed yet, so they aren't loaded (nor put in pictures). */
const unneeded = new Set<string>();
/** Font files that are missing or broken: left out of pictures, where they'd hide their text (#46). */
const failed = new Set<string>();
/** Theme font files that have finished loading, by path (see measureText). */
const ready = new Set<string>();
const SYSTEM = "'Segoe UI', system-ui, sans-serif";
/** RetroBat's own fonts it borrows missing characters from, as CSS families (see setRetroBatFonts). */
const spare = $state({ css: '' });

/**
 * Uses RetroBat's fallback fonts (from its resources folder) for characters a theme font lacks,
 * in RetroBat's order, so a ▶ looks as it will there (#26).
 */
export function setRetroBatFonts(resourcesDir: string) {
  spare.css = resourcesDir ? RETROBAT_FALLBACK_FONTS.map((f) => `'${load(join(resourcesDir, f), true)}', `).join('') : '';
}

/** CSS font-family for a theme font file, loading it on first use. */
export function familyFor(abs: string | null): string {
  if (!abs) return SYSTEM;
  return `'${load(abs)}', ${spare.css}${SYSTEM}`;
}

/**
 * The CSS family name for a font file, loading it on first use. `lazy` leaves the loading to the
 * browser, which fetches it only when a character needs it (RetroBat's big fallback fonts).
 */
function load(abs: string, lazy = false): string {
  let fam = families.get(abs);
  if (!fam) {
    fam = `ccs-font-${families.size}`;
    families.set(abs, fam);
    const face = new FontFace(fam, `url("${fileUrl(abs)}")`);
    if (lazy) {
      unneeded.add(fam);
      document.fonts.add(face);
    }
    const done = (lazy ? face.loaded : face.load())
      .then((f) => {
        if (lazy) unneeded.delete(fam!);
        else document.fonts.add(f);
        ready.add(abs);
        fontState.loaded++;
      })
      .catch(() => {
        failed.add(fam!);
        // A broken font: RetroBat draws with its own, so text is measured in the stand-in.
        ready.add(abs);
        fontState.loaded++;
      });
    // A lazy one may never be needed, so nothing waits for it.
    if (!lazy) track(done);
  }
  return fam;
}

/**
 * @font-face rules for the theme fonts with the files inlined, for pictures made from the preview:
 * html-to-image only sees fonts from stylesheets, not ones added with the FontFace API (#44).
 */
export async function themeFontCss(wanted: (family: string) => boolean = () => true): Promise<string> {
  const rules = await Promise.all(
    [...families].filter(([, fam]) => wanted(fam) && !unneeded.has(fam) && !failed.has(fam)).map(async ([abs, fam]) => {
      try {
        const res = await fetch(fileUrl(abs));
        if (!res.ok) return '';
        const blob = await res.blob();
        const data = await new Promise<string>((ok, fail) => {
          const r = new FileReader();
          r.onload = () => ok(String(r.result));
          r.onerror = () => fail(r.error);
          r.readAsDataURL(blob);
        });
        return `@font-face { font-family: '${fam}'; src: url("${data}"); }`;
      } catch {
        return '';
      }
    }),
  );
  return rules.filter(Boolean).join('\n');
}

let measurer: CanvasRenderingContext2D | null = null;
/** About how much narrower RetroBat's own (condensed) font is than the app's, for texts drawn in it. */
const CONDENSED = 0.88;
const widths = new Map<string, number>();

/**
 * How wide a text is drawn in a theme font (null: RetroBat's own, stood in for by the app's), in
 * pixels at `px` pixels high, for the check that long names fit (#70). undefined until the font
 * has loaded (fontState.loaded is bumped then). Widths are remembered, as the check asks often.
 */
export function measureText(text: string, font: { file: string | null; px: number }): number | undefined {
  if (typeof document === 'undefined') return undefined;
  const family = familyFor(font.file);
  if (font.file && !ready.has(font.file)) return undefined;
  const css = `${font.px}px ${family}`;
  const key = `${css}|${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  if (!measurer) {
    // A page canvas, not an OffscreenCanvas: it draws with the fonts the page has loaded.
    measurer = document.createElement('canvas').getContext('2d');
    if (!measurer) return undefined;
  }
  measurer.font = css;
  // RetroBat's own font is a condensed one, narrower than the app's that stands in for it.
  const standIn = !font.file || failed.has(families.get(font.file) ?? '');
  const w = measurer.measureText(text).width * (standIn ? CONDENSED : 1);
  if (widths.size > 20000) widths.clear();
  widths.set(key, w);
  return w;
}

/** Bumped whenever a font file's character list has been read. */
export const fontCharsState = $state({ loaded: 0 });
const charLists = new Map<string, HasChar | null | undefined>();

/** Which characters a theme font has: undefined while it is being read, null if it can't be. */
export function charsOf(abs: string): HasChar | null | undefined {
  if (charLists.has(abs)) return charLists.get(abs);
  charLists.set(abs, undefined);
  fetch(fileUrl(abs))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
    .then((buf) => charLists.set(abs, fontChars(buf)))
    .catch(() => charLists.set(abs, null))
    .finally(() => fontCharsState.loaded++);
  return undefined;
}

export interface Box {
  x: number;
  y: number;
  /** null: sized by content. */
  w: number | null;
  h: number | null;
  ox: number;
  oy: number;
  rotation: number;
  rox: number;
  roy: number;
}

export function boxOf(el: ResolvedElement, W: number, H: number): Box {
  const g = (k: string) => parsePair(el.props.get(k)?.value);
  const pos = g('pos') ?? [0, 0];
  const size = g('size');
  const origin = g('origin') ?? [0, 0];
  const ro = g('rotationOrigin') ?? [0.5, 0.5];
  const rot = parseFloat(el.props.get('rotation')?.value ?? '0') || 0;
  return {
    x: pos[0] * W,
    y: pos[1] * H,
    w: size && size[0] > 0 ? size[0] * W : null,
    h: size && size[1] > 0 ? size[1] * H : null,
    ox: origin[0],
    oy: origin[1],
    rotation: rot,
    rox: ro[0],
    roy: ro[1],
  };
}

/** Fitted image size following ES rules for size, maxSize and minSize. */
export function imageSize(el: ResolvedElement, W: number, H: number, natural: { w: number; h: number } | null): { w: number; h: number } | null {
  const g = (k: string) => parsePair(el.props.get(k)?.value);
  const size = g('size');
  const max = g('maxSize');
  const min = g('minSize');
  const nw = natural?.w || 0;
  const nh = natural?.h || 0;
  if (size && size[0] > 0 && size[1] > 0) return { w: size[0] * W, h: size[1] * H };
  if (size && size[0] > 0) return { w: size[0] * W, h: nw ? (size[0] * W * nh) / nw : size[0] * W };
  if (size && size[1] > 0) return { w: nh ? (size[1] * H * nw) / nh : size[1] * H, h: size[1] * H };
  if (max) {
    const mw = max[0] * W;
    const mh = max[1] * H;
    if (!nw || !nh) return { w: mw, h: mh };
    const s = Math.min(mw / nw, mh / nh);
    return { w: nw * s, h: nh * s };
  }
  if (min) {
    const mw = min[0] * W;
    const mh = min[1] * H;
    if (!nw || !nh) return { w: mw, h: mh };
    const s = Math.max(mw / nw, mh / nh);
    return { w: nw * s, h: nh * s };
  }
  return nw ? { w: nw, h: nh } : null;
}

export function isWhite(c: string | undefined): boolean {
  const t = (c ?? '').trim().toUpperCase();
  return !t || t === 'FFFFFF' || t === 'FFFFFFFF';
}

export function alphaOf(c: string | undefined): number {
  const t = (c ?? '').trim();
  return /^[0-9a-fA-F]{8}$/.test(t) ? parseInt(t.slice(6), 16) / 255 : 1;
}

export function opaque(c: string | undefined): string {
  const t = (c ?? '').trim();
  return /^[0-9a-fA-F]{6}/.test(t) ? `#${t.slice(0, 6)}` : 'transparent';
}

export function formatDate(iso: string, fmt?: string): string {
  const y = iso.slice(0, 4);
  const m = iso.slice(4, 6);
  const d = iso.slice(6, 8);
  if (!fmt) return `${m}/${d}/${y}`;
  const time = /T(\d\d)(\d\d)(\d\d)/.exec(iso);
  const hh = time?.[1] ?? '00';
  const h12 = String(((Number(hh) + 11) % 12) + 1).padStart(2, '0');
  return fmt
    .replace(/%Y/g, y)
    .replace(/%y/g, y.slice(2))
    .replace(/%m/g, m)
    .replace(/%d/g, d)
    .replace(/%H/g, hh)
    .replace(/%I/g, h12)
    .replace(/%p/g, Number(hh) < 12 ? 'AM' : 'PM')
    .replace(/%M/g, time?.[2] ?? '00')
    .replace(/%S/g, time?.[3] ?? '00');
}

// RetroBat stretches an SVG to an element's exact size, while a browser keeps the SVG's own
// proportions inside the box. A copy with preserveAspectRatio="none" behaves like RetroBat.
const stretched = new Map<string, string | null>();
export const svgState = $state({ loaded: 0 });

/** A stretchable copy of an SVG (as a data URL), or null while it loads or if it can't be read. */
export function stretchedSvg(url: string): string | null {
  if (stretched.has(url)) return stretched.get(url) ?? null;
  stretched.set(url, null);
  const done = fetch(url)
    .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
    .then((text) => {
      const fixed = text.replace(/<svg\b([^>]*)>/i, (m, attrs: string) => `<svg${attrs.replace(/\spreserveAspectRatio="[^"]*"/i, '')} preserveAspectRatio="none">`);
      stretched.set(url, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fixed)}`);
      svgState.loaded++;
    })
    .catch(() => {});
  track(done);
  return null;
}

// A picture for the AI (#86) shows a video's first frame: nothing plays, and the picture library's
// own way needs the window to be drawing. The latest few are kept, as frames are big.
const STILLS_KEPT = 12;
const stills = new Map<string, string | null>();
export const stillState = $state({ loaded: 0 });

/** A video's first frame (as a data URL), or null while it loads or if it can't be read. */
export function videoStill(url: string): string | null {
  if (stills.has(url)) return stills.get(url) ?? null;
  if (stills.size >= STILLS_KEPT) stills.delete(stills.keys().next().value!);
  stills.set(url, null);
  track(
    firstFrame(url)
      .then((frame) => {
        stills.set(url, frame);
        stillState.loaded++;
      })
      // Tried again for the next picture; meanwhile the video's own picture shows.
      .catch(() => setTimeout(() => stills.get(url) === null && stills.delete(url), 5000)),
  );
  return null;
}

/** Reads a video's first frame off the page, at most 1280 wide. */
async function firstFrame(url: string, ms = 2000): Promise<string> {
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.preload = 'auto';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((ok, bad) => {
      v.onloadeddata = () => ok();
      v.onerror = () => bad(new Error('The video could not be read'));
      timer = setTimeout(() => bad(new Error('The video took too long')), ms);
      v.src = url;
    });
    const s = Math.min(1, 1280 / v.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(v.videoWidth * s));
    canvas.height = Math.max(1, Math.round(v.videoHeight * s));
    canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height);
    // WebP keeps a see-through video see-through.
    return canvas.toDataURL('image/webp', 0.9);
  } finally {
    clearTimeout(timer);
    // Lets go of the file, or Windows keeps it open.
    v.onerror = null;
    v.removeAttribute('src');
    v.load();
  }
}
