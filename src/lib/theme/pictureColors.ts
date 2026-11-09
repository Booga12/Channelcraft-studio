// Make a palette from a picture (#73): the picture's main colors, found on a small copy of it,
// and three palettes made from them (Dark, Light and Bold, like the built-in palette groups),
// each nudged until it passes the shared readability check (#62). Everything here works on
// pixels already read on this PC; nothing is sent anywhere.
import { contrast, mix, over, type Palette, type PaletteGroup } from './presets';
import { nudgeReadable, readablePairs, type ReadableColours } from './readability';

/** RGBA pixels, row by row (an ImageData, or the same shape). */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** One of the picture's main colors, with a spot (0–1 of the picture) where it shows. */
export interface MainColour {
  /** RRGGBB. */
  hex: string;
  /** How much of the picture it covers (0–1). */
  share: number;
  x: number;
  y: number;
}

export interface PicturePalette {
  palette: Palette;
  /** Passes the readability check (3:1 or more everywhere). */
  readable: boolean;
}

export interface PictureColours {
  colours: MainColour[];
  palettes: PicturePalette[];
}

/** The longest side the picture is shrunk to before it's looked at. */
export const ANALYSE_SIZE = 96;

/** The name of the background picture layer it can add, and how strongly it shows. */
export const PICTURE_BG_NAME = 'pictureBackground';
export const PICTURE_BG_OPACITY = 0.35;
/** Above the background color (and a moving background, 0.5), under everything else. */
export const PICTURE_BG_Z = 0.6;

// ---- OKLab, a color space where distances look like differences ------------------------------

type Lab = [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

function rgbToLab(r8: number, g8: number, b8: number): Lab {
  const r = toLinear(r8 / 255);
  const g = toLinear(g8 / 255);
  const b = toLinear(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** Linear RGB of an OKLab color (may be outside 0–1 when the color can't be shown). */
function labToLinear([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076949153 * s];
}

const hex2 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
const linearHex = (rgb: number[]) => rgb.map((c) => hex2(toGamma(Math.min(1, Math.max(0, c))))).join('').toUpperCase();

const chroma = (c: Lab) => Math.hypot(c[1], c[2]);
const hueOf = (c: Lab) => (Math.atan2(c[2], c[1]) * 180) / Math.PI;
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** An RRGGBB color of lightness L, chroma C and hue h (degrees): C is lowered until it can be shown. */
export function lch(L: number, C: number, h: number): string {
  const rad = (h * Math.PI) / 180;
  const at = (c: number): Lab => [L, c * Math.cos(rad), c * Math.sin(rad)];
  const fits = (c: number) => labToLinear(at(c)).every((v) => v >= -0.0005 && v <= 1.0005);
  if (fits(C)) return linearHex(labToLinear(at(C)));
  let lo = 0;
  let hi = C;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return linearHex(labToLinear(at(lo)));
}

/** Lightness, chroma and hue (degrees, 0–360) of an RRGGBB color, as the palettes are made. */
export function hexLch(hex: string): { L: number; C: number; h: number } {
  const lab = rgbToLab(...([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]));
  return { L: lab[0], C: chroma(lab), h: (hueOf(lab) + 360) % 360 };
}

export { hueGap, PLAIN_HUE };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- the main colors --------------------------------------------------------------------------

interface Cluster {
  lab: Lab;
  count: number;
  /** The pixel nearest the middle of the group: where its dot goes. */
  spot: { x: number; y: number };
}

interface Found {
  clusters: Cluster[];
  /** The most colorful pixel (for gray pictures with a touch of color). */
  vivid: Lab | null;
}

const dist2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/**
 * Groups the pixels into up to `k` main colors (k-means in OKLab, started the same way every time,
 * so the same picture always gives the same colors). See-through pixels are left out.
 */
function findClusters(px: Pixels, k = 6): Found {
  const pts: Lab[] = [];
  const pos: { x: number; y: number }[] = [];
  const total = px.width * px.height;
  // A big picture is looked at every few pixels (it should already be shrunk).
  const step = Math.max(1, Math.floor(total / 20000));
  let vivid: Lab | null = null;
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    if ((px.data[o + 3] ?? 255) < 128) continue;
    const lab = rgbToLab(px.data[o], px.data[o + 1], px.data[o + 2]);
    pts.push(lab);
    pos.push({ x: ((i % px.width) + 0.5) / px.width, y: (Math.floor(i / px.width) + 0.5) / px.height });
    if (!vivid || chroma(lab) > chroma(vivid)) vivid = lab;
  }
  if (!pts.length) return { clusters: [], vivid: null };
  // Start: the average color, then each time the pixel farthest from the colors so far.
  const mean: Lab = [0, 0, 0];
  for (const p of pts) for (let j = 0; j < 3; j++) mean[j] += p[j] / pts.length;
  const centres: Lab[] = [mean];
  const near = pts.map((p) => dist2(p, mean));
  while (centres.length < k) {
    let best = -1;
    for (let i = 0; i < pts.length; i++) if (best < 0 || near[i] > near[best]) best = i;
    // Every pixel is (nearly) one of the colors already: no more to find.
    if (best < 0 || near[best] < 0.0004) break;
    const c: Lab = [...pts[best]];
    centres.push(c);
    for (let i = 0; i < pts.length; i++) near[i] = Math.min(near[i], dist2(pts[i], c));
  }
  const owner = new Int32Array(pts.length);
  for (let round = 0; round < 12; round++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      let bi = 0;
      let bd = Infinity;
      for (let c = 0; c < centres.length; c++) {
        const d = dist2(pts[i], centres[c]);
        if (d < bd) [bd, bi] = [d, c];
      }
      if (owner[i] !== bi) [owner[i], moved] = [bi, true];
    }
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) {
      const s = sums[owner[i]];
      s[0] += pts[i][0];
      s[1] += pts[i][1];
      s[2] += pts[i][2];
      s[3]++;
    }
    sums.forEach((s, c) => s[3] && (centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]));
    if (!moved && round) break;
  }
  const clusters: Cluster[] = centres.map((lab) => ({ lab, count: 0, spot: { x: 0.5, y: 0.5 } }));
  const bestD = centres.map(() => Infinity);
  for (let i = 0; i < pts.length; i++) {
    const c = owner[i];
    clusters[c].count++;
    const d = dist2(pts[i], centres[c]);
    if (d < bestD[c]) [bestD[c], clusters[c].spot] = [d, pos[i]];
  }
  return { clusters: clusters.filter((c) => c.count > 0).sort((a, b) => b.count - a.count), vivid };
}

// ---- the palettes -------------------------------------------------------------------------------

/** A default hue (blue) for a picture with no color at all. */
const PLAIN_HUE = 255;

interface Base {
  /** The color that covers the most: the background's hue. */
  main: { h: number; C: number };
  /** The color to draw attention with. */
  accent: { h: number; C: number };
  /** For Bold: a colorful background, and an accent of another hue. */
  boldBg: { h: number; C: number };
  boldAccent: { h: number; C: number };
}

function pickBase(found: Found): Base {
  const total = found.clusters.reduce((n, c) => n + c.count, 0) || 1;
  const share = (c: Cluster) => c.count / total;
  const dom = found.clusters[0];
  const main = dom ? { h: hueOf(dom.lab), C: chroma(dom.lab) } : { h: PLAIN_HUE, C: 0 };
  // The accent: colorful, and not too rare (a few stray pixels don't count for much).
  const scored = found.clusters.filter((c) => share(c) >= 0.01).map((c) => ({ c, score: chroma(c.lab) * (0.25 + Math.sqrt(share(c))) }));
  const top = scored.sort((a, b) => b.score - a.score)[0]?.c;
  let accent = top && chroma(top.lab) >= 0.04 ? { h: hueOf(top.lab), C: chroma(top.lab) } : null;
  // A gray, washed-out or one-color picture: the most colorful pixel, else the opposite hue of the
  // main color (or a plain blue when it has none).
  if (!accent) {
    const v = found.vivid;
    if (v && chroma(v) >= 0.03) accent = { h: hueOf(v), C: chroma(v) };
    else accent = { h: main.C >= 0.012 ? (main.h + 180) % 360 : PLAIN_HUE, C: 0.14 };
  }
  // Bold: the most colorful of the bigger colors as the background (else the accent's hue), and an
  // accent at least 60° of hue away from it (else the opposite hue).
  const big = found.clusters.filter((c) => share(c) >= 0.05 && chroma(c.lab) >= 0.03).sort((a, b) => chroma(b.lab) - chroma(a.lab))[0];
  const boldBg = big ? { h: hueOf(big.lab), C: chroma(big.lab) } : { h: accent.h, C: accent.C };
  const other = found.clusters
    .filter((c) => share(c) >= 0.01 && chroma(c.lab) >= 0.05 && hueGap(hueOf(c.lab), boldBg.h) >= 60)
    .sort((a, b) => chroma(b.lab) * Math.sqrt(share(b)) - chroma(a.lab) * Math.sqrt(share(a)))[0];
  const vividOther = found.vivid && chroma(found.vivid) >= 0.08 && hueGap(hueOf(found.vivid), boldBg.h) >= 60 ? found.vivid : null;
  const boldAccent = other ? { h: hueOf(other.lab), C: chroma(other.lab) } : vividOther ? { h: hueOf(vividOther), C: chroma(vividOther) } : { h: (boldBg.h + 180) % 360, C: 0.16 };
  return { main, accent, boldBg, boldAccent };
}

const ff = (rgb: string) => `${rgb.slice(0, 6).toUpperCase()}FF`;

/** The six palette colors as the built-in palettes name them. */
export interface Six {
  bgColor: string;
  panelColor: string;
  textColor: string;
  dimTextColor: string;
  accentColor: string;
  selectedTextColor: string;
}

/** The highlighted game's text: whichever of the two reads better on the accent bar. */
function onBar(accent: string, a: string, b: string): string {
  return contrast(accent.slice(0, 6), a.slice(0, 6)) >= contrast(accent.slice(0, 6), b.slice(0, 6)) ? a : b;
}

/** A touch of the main color's hue for text: none when the picture is gray (its hue means nothing). */
const tint = (b: Base, most: number) => Math.min(most, b.main.C * 1.5);

function rawPalettes(b: Base): Record<PaletteGroup, Six> {
  const dark = (() => {
    const bg = lch(0.2, Math.min(b.main.C, 0.035), b.main.h);
    const accent = lch(0.72, clamp(b.accent.C, 0.13, 0.2), b.accent.h);
    const text = lch(0.96, tint(b, 0.012), b.main.h);
    return { bgColor: ff(bg), panelColor: 'FFFFFF14', textColor: ff(text), dimTextColor: ff(lch(0.76, tint(b, 0.025), b.main.h)), accentColor: ff(accent), selectedTextColor: ff(onBar(accent, text, bg)) };
  })();
  const light = (() => {
    const bg = lch(0.965, Math.min(b.main.C, 0.025), b.main.h);
    const accent = lch(0.55, clamp(b.accent.C, 0.14, 0.2), b.accent.h);
    const text = lch(0.25, tint(b, 0.02), b.main.h);
    return { bgColor: ff(bg), panelColor: 'FFFFFFCC', textColor: ff(text), dimTextColor: ff(lch(0.48, tint(b, 0.03), b.main.h)), accentColor: ff(accent), selectedTextColor: ff(onBar(accent, 'FFFFFF', text)) };
  })();
  const bold = (() => {
    const bg = lch(0.27, clamp(b.boldBg.C, 0.07, 0.11), b.boldBg.h);
    const accent = lch(0.76, clamp(b.boldAccent.C, 0.15, 0.2), b.boldAccent.h);
    const text = lch(0.97, 0.015, b.boldBg.h);
    return { bgColor: ff(bg), panelColor: `${accent.slice(0, 6)}1A`, textColor: ff(text), dimTextColor: ff(lch(0.8, 0.05, b.boldBg.h)), accentColor: ff(accent), selectedTextColor: ff(onBar(accent, text, bg)) };
  })();
  return { dark, light, bold };
}

/** The colors the readability check reads, for a palette's six colors. */
export function readColours(c: Six): ReadableColours {
  return { bg: c.bgColor, surface: c.panelColor, text: c.textColor, dim: c.dimTextColor, accent: c.accentColor, accentText: c.selectedTextColor };
}

/** Whether all six colors read well together (text, softer text, highlighted game, accent: 3:1 or more). */
export function paletteReadable(c: Six): boolean {
  const pairs = readablePairs(readColours(c), { design: false });
  return pairs.length > 0 && pairs.every((p) => p.ok);
}

/**
 * Nudges a palette's colors (never the background or panels) with the shared readability fix
 * until they all read well: the accent on the background, text and softer text on the
 * background, panels and the second background designs use, the highlighted game on the bar.
 */
export function makeReadable(c: Six): Six {
  const out = { ...c };
  const bg = out.bgColor.slice(0, 6);
  const panel = over(out.panelColor, bg);
  out.accentColor = ff(nudgeReadable(out.accentColor, [bg]));
  // Designs draw a second background a little towards the accent (paletteColours).
  const bg2 = mix(bg, out.accentColor, 0.14);
  out.textColor = ff(nudgeReadable(out.textColor, [bg, panel, bg2]));
  out.dimTextColor = ff(nudgeReadable(out.dimTextColor, [bg, panel, bg2]));
  const bar = over(out.accentColor, bg);
  out.selectedTextColor = ff(nudgeReadable(out.selectedTextColor, [bar]));
  // A see-through bold panel in the accent's color follows the nudged accent.
  if (c.panelColor.slice(0, 6) === c.accentColor.slice(0, 6)) out.panelColor = out.accentColor.slice(0, 6) + c.panelColor.slice(6);
  return out;
}

const LABELS: Record<PaletteGroup, string> = { dark: 'Dark', light: 'Light', bold: 'Bold' };

/**
 * The picture's main colors (up to six, the biggest first, each with a spot it came from) and
 * three palettes made from them: Dark, Light and Bold, each passing the readability check.
 */
export function pictureColours(px: Pixels): PictureColours {
  const found = findClusters(px);
  const total = found.clusters.reduce((n, c) => n + c.count, 0) || 1;
  const colours = found.clusters.slice(0, 6).map((c) => ({ hex: linearHex(labToLinear(c.lab)), share: c.count / total, x: c.spot.x, y: c.spot.y }));
  const raw = rawPalettes(pickBase(found));
  const palettes = (['dark', 'light', 'bold'] as PaletteGroup[]).map((group) => {
    let six = makeReadable(raw[group]);
    // Panels or the bar could still make one shade fall short; another pass settles it.
    for (let i = 0; i < 3 && !paletteReadable(six); i++) six = makeReadable(six);
    return { palette: { id: `picture-${group}`, label: LABELS[group], group, colors: { ...six } }, readable: paletteReadable(six) };
  });
  return { colours, palettes };
}

// ---- the picture itself -------------------------------------------------------------------------

/** The size a picture is drawn at to fit in `max` × `max`, keeping its shape (never larger). */
export function fitSize(width: number, height: number, max: number): { width: number; height: number } {
  const s = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** What kind of picture some bytes are, from their first bytes (PNG, JPEG, or something else). */
export function pictureKind(bytes: ArrayLike<number>): 'png' | 'jpg' | 'other' {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return 'other';
}

/** A picture's kind, its size as shown (a turned photo's sides swapped) and how it's turned (1: not). */
export interface PictureInfo {
  kind: 'png' | 'jpg' | 'other';
  width: number;
  height: number;
  /** The "rotate this" tag a camera or phone writes into a JPEG (1–8; 1 is upright). */
  orientation: number;
}

const u16be = (b: ArrayLike<number>, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: ArrayLike<number>, i: number) => b[i] | (b[i + 1] << 8);
const u32be = (b: ArrayLike<number>, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const u24le = (b: ArrayLike<number>, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const i32le = (b: ArrayLike<number>, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
const tag = (b: ArrayLike<number>, i: number, s: string) => [...s].every((c, j) => b[i + j] === c.charCodeAt(0));

/** The orientation tag (0x0112) in a JPEG's Exif block (APP1 starting at `at`), or 1. */
function exifOrientation(b: ArrayLike<number>, at: number, end: number): number {
  const t = at + 10; // after FF E1, the length and "Exif" and two zero bytes
  if (!tag(b, at + 4, 'Exif') || t + 8 > end) return 1;
  const le = b[t] === 0x49;
  const r16 = (i: number) => (le ? u16le(b, i) : u16be(b, i));
  const r32 = (i: number) => (le ? (u16le(b, i) | (u16le(b, i + 2) << 16)) >>> 0 : u32be(b, i));
  const ifd = t + r32(t + 4);
  if (ifd + 2 > end) return 1;
  const n = r16(ifd);
  for (let e = 0; e < n; e++) {
    const o = ifd + 2 + e * 12;
    if (o + 12 > end) break;
    if (r16(o) === 0x0112) {
      const v = r16(o + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

/**
 * A picture's kind and size, read from its first bytes (PNG, JPEG, GIF, WEBP or BMP) without
 * decoding it, so a picture too large to open can be turned down first. Null when it can't tell.
 */
export function pictureInfo(b: ArrayLike<number>): PictureInfo | null {
  const kind = pictureKind(b);
  const sized = (width: number, height: number, orientation = 1): PictureInfo | null =>
    width > 0 && height > 0 ? (orientation >= 5 ? { kind, width: height, height: width, orientation } : { kind, width, height, orientation }) : null;
  if (kind === 'png') return b.length >= 24 && tag(b, 12, 'IHDR') ? sized(u32be(b, 16), u32be(b, 20)) : null;
  if (kind === 'jpg') {
    let orientation = 1;
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = u16be(b, i + 2);
      if (m === 0xe1 && orientation === 1) orientation = exifOrientation(b, i, Math.min(b.length, i + 2 + len));
      // Start of frame (any kind but the DHT, JPG and DAC markers that share the range).
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return i + 9 <= b.length ? sized(u16be(b, i + 7), u16be(b, i + 5), orientation) : null;
      if (m === 0xd9 || m === 0xda) return null;
      i += 2 + len;
    }
    return null;
  }
  if (tag(b, 0, 'GIF8')) return b.length >= 10 ? sized(u16le(b, 6), u16le(b, 8)) : null;
  if (tag(b, 0, 'BM') && b.length >= 26) {
    if (i32le(b, 14) === 12) return sized(u16le(b, 18), u16le(b, 20));
    return sized(Math.abs(i32le(b, 18)), Math.abs(i32le(b, 22)));
  }
  if (tag(b, 0, 'RIFF') && tag(b, 8, 'WEBP') && b.length >= 25) {
    if (tag(b, 12, 'VP8 ') && b.length >= 30) return sized(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
    if (tag(b, 12, 'VP8L')) return sized(1 + (b[21] | ((b[22] & 0x3f) << 8)), 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)));
    if (tag(b, 12, 'VP8X') && b.length >= 30) return sized(1 + u24le(b, 24), 1 + u24le(b, 27));
  }
  return null;
}

/** The largest picture it opens: longer sides or more pixels than this would need gigabytes. */
export const PICTURE_MAX_SIDE = 16384;
export const PICTURE_MAX_PIXELS = 100_000_000;

export function pictureTooBig(width: number, height: number): boolean {
  return Math.max(width, height) > PICTURE_MAX_SIDE || width * height > PICTURE_MAX_PIXELS;
}

/** Whether any pixel is see-through (RGBA pixels): such a picture is kept as a PNG, not a JPEG. */
export function hasSeeThrough(data: ArrayLike<number>): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/** The longest side a background copy is kept at: larger pictures are made smaller for the theme. */
export const BACKGROUND_MAX = 2560;

/**
 * How the picture is kept in the theme as a background: as it is when it's already an upright PNG
 * or JPEG of a sensible size, else redrawn. PNG stays PNG and JPEG stays JPEG; anything else
 * becomes a JPEG, or a PNG when it has see-through parts (`ext` is then decided after redrawing).
 * A turned JPEG (`orientation` other than 1) is redrawn upright, as RetroBat may not turn it.
 */
export function backgroundCopy(kind: 'png' | 'jpg' | 'other', width: number, height: number, orientation = 1): { ext: 'png' | 'jpg'; redraw: boolean } {
  const big = Math.max(width, height) > BACKGROUND_MAX;
  if (kind === 'png') return { ext: 'png', redraw: big };
  if (kind === 'jpg') return { ext: 'jpg', redraw: big || orientation !== 1 };
  return { ext: 'jpg', redraw: true };
}

/** The inside of the full-screen background picture layer (path relative to theme.xml). */
export function pictureBgBody(rel: string): string {
  return `<pos>0 0</pos>\n<size>1 1</size>\n<path>./${rel.replace(/^\.\//, '')}</path>\n<opacity>${PICTURE_BG_OPACITY}</opacity>\n<zIndex>${PICTURE_BG_Z}</zIndex>`;
}

