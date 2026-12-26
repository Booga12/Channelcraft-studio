// Console backgrounds drawn by the app (#80): a faint full-screen picture for each console, made
// from the plain name RetroBat shows, in the theme's heading font. The pictures are white and
// see-through: the theme tints them with its accent (each console's own, #66) and shows them at
// one shared strength (see consoleBgs.ts), so a new palette recolours them without redrawing.
// Each new set gets a folder of its own, so undo goes back exactly (as for made logos, #75).

import { folderHash, logoLines } from './logoMaker';

export const BGS_VAR = 'designConsoleBgs';
export const BGS_DIR = '_inc/ccs/backgrounds';
/** The part that shows them on the console screen: just above the moving background (0.5). */
export const BGS_NAME = 'ccs_consolebg';
export const BGS_Z = 0.55;
export const BG_W = 1920;
export const BG_H = 1080;

export type BgStyle = 'bigname' | 'pattern' | 'banner' | 'bigletter';
export const BG_STYLES: { id: BgStyle; label: string; help: string }[] = [
  { id: 'bigname', label: 'Big name', help: 'The name in huge letters across the middle' },
  { id: 'pattern', label: 'Name pattern', help: 'The name repeated in small tilted rows' },
  { id: 'banner', label: 'Banner', help: 'A wide slanted band with the name cut out of it' },
  { id: 'bigletter', label: 'Big letter', help: 'The first letter, taller than the screen, with thin rings' },
];

/** What the variable holds: the style and the folder (in BGS_DIR) of the made backgrounds. */
export function parseBgs(value: string | undefined | null): { style: BgStyle; folder: string } | null {
  const m = (value ?? '').trim().match(/^(bigname|pattern|banner|bigletter)\/([a-z0-9-]+)$/);
  return m ? { style: m[1] as BgStyle, folder: m[2] } : null;
}

export const bgsValue = (style: BgStyle, folder: string) => `${style}/${folder}`;

/** A folder for a set of backgrounds: the style and the consoles in it (redraws keep the folder). */
export const bgFolder = (style: BgStyle, themes: string[]) => folderHash(style, themes);

/** The part of a 2D canvas context the drawing uses. */
export type BgCtx = Pick<CanvasRenderingContext2D, 'clearRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'arc' | 'closePath' | 'fill' | 'fillRect' | 'stroke' | 'fillText' | 'save' | 'restore' | 'translate' | 'rotate'> & {
  measureText(t: string): Pick<TextMetrics, 'width' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent' | 'actualBoundingBoxLeft' | 'actualBoundingBoxRight'>;
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

const tidy = (name: string) => name.trim().replace(/\s+/g, ' ') || '?';

/** The first letter or number of a name, for Big letter. */
export function firstLetter(name: string): string {
  const m = tidy(name).match(/[\p{L}\p{N}]\p{M}*/u);
  return (m?.[0] ?? [...tidy(name)][0]).toUpperCase();
}

/** The size a line of text fits `w` × `h` at (its drawn height, not the font's), from a trial at 100px. */
function fit(c: BgCtx, family: string, lines: string[], w: number, h: number): { size: number; up: number; down: number } {
  c.font = `100px ${family}`;
  const m = lines.map((l) => c.measureText(l));
  const wide = Math.max(1, ...m.map((x) => x.width));
  const up = Math.max(1, ...m.map((x) => x.actualBoundingBoxAscent));
  const down = Math.max(0, ...m.map((x) => x.actualBoundingBoxDescent));
  const size = Math.floor(100 * Math.min(w / wide, h / ((up + down) * lines.length * 1.12)));
  return { size, up: (up * size) / 100, down: (down * size) / 100 };
}

function bigName(c: BgCtx, name: string, family: string) {
  // On one line or two, whichever gives the bigger letters.
  const options = [[name], logoLines(name)].map((lines) => ({ lines, ...fit(c, family, lines, BG_W * 0.9, BG_H * 0.8) }));
  const o = options[1].size > options[0].size ? options[1] : options[0];
  c.font = `${o.size}px ${family}`;
  const line = (o.up + o.down) * 1.12;
  const top = (BG_H - line * o.lines.length) / 2 + line * 0.06;
  o.lines.forEach((l, i) => c.fillText(l, BG_W / 2, top + line * i + o.up));
}

function pattern(c: BgCtx, name: string, family: string) {
  const size = 46;
  const row = 104;
  c.font = `${size}px ${family}`;
  const step = c.measureText(name).width + 84;
  c.translate(BG_W / 2, BG_H / 2);
  c.rotate((-12 * Math.PI) / 180);
  // Far enough out to fill the corners of the tilted screen.
  const rx = 1070;
  const ry = 760;
  for (let j = -Math.ceil(ry / row); j <= Math.ceil(ry / row); j++) {
    const shift = j % 2 ? step / 2 : 0;
    for (let i = -Math.ceil(rx / step) - 1; i <= Math.ceil(rx / step) + 1; i++) c.fillText(name, i * step + shift, j * row + size * 0.35);
  }
}

function banner(c: BgCtx, name: string, family: string) {
  // From the top right corner to the bottom left, about a third of the screen wide.
  const long = Math.hypot(BG_W, BG_H);
  const thick = ((BG_W / 3) * BG_H) / long;
  c.translate(BG_W / 2, BG_H / 2);
  c.rotate(-Math.atan2(BG_H, BG_W));
  c.fillRect(-long, -thick / 2, long * 2, thick);
  for (const y of [-thick / 2 - 34, thick / 2 + 26]) c.fillRect(-long, y, long * 2, 8);
  c.globalCompositeOperation = 'destination-out';
  // Inside the screen all along the band (its corners are cut off by the screen's).
  const t = fit(c, family, [name], long * 0.68, thick * 0.72);
  c.font = `${t.size}px ${family}`;
  c.fillText(name, 0, (t.up - t.down) / 2);
}

function bigLetter(c: BgCtx, name: string, family: string) {
  const letter = firstLetter(name);
  c.font = `100px ${family}`;
  const m = c.measureText(letter);
  const tall = Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
  const size = Math.floor((BG_H * 1.2 * 100) / tall);
  const k = size / 100;
  for (let i = 0; i < 5; i++) {
    c.globalAlpha = 0.85 - i * 0.14;
    c.lineWidth = 5;
    c.beginPath();
    c.arc(BG_W, BG_H / 2, 700 + i * 165, 0, Math.PI * 2);
    c.stroke();
  }
  c.globalAlpha = 1;
  c.font = `${size}px ${family}`;
  // The drawn letter's own middle sits on the right edge, so half of it is cut off.
  const middle = ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2) * k;
  c.fillText(letter, BG_W - middle, BG_H / 2 + ((m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2) * k);
}

/** Draws a console's background in white, `family` being a loaded font family, on a BG_W × BG_H canvas. */
export function drawBackground(c: BgCtx, name: string, style: BgStyle, family: string) {
  c.clearRect(0, 0, BG_W, BG_H);
  c.save();
  c.fillStyle = '#FFFFFF';
  c.strokeStyle = '#FFFFFF';
  c.globalAlpha = 1;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  ({ bigname: bigName, pattern, banner, bigletter: bigLetter })[style](c, tidy(name), family);
  c.restore();
}

/**
 * Plain white in 16 steps of see-through, in place: at the strength these are shown the steps
 * can't be seen, and the PNGs get much smaller (the gallery has a size limit).
 */
export function fewerSteps(px: Uint8ClampedArray) {
  for (let i = 0; i < px.length; i += 4) {
    px[i] = px[i + 1] = px[i + 2] = 255;
    px[i + 3] = Math.round(px[i + 3] / 17) * 17;
  }
}
