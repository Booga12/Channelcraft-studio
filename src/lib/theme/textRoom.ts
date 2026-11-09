// Whether a long name still fits a text's box (#70): the text is laid out off screen with the
// app's own font drawing, the way RetroBat wraps it (at spaces, a word too long for a line broken
// between letters), and the lines it needs are compared with the lines its box has room for.
// RetroBat cuts what doesn't fit with "..." after the last full line.
// Pure: the measuring is passed in, so tests (and other screen shapes, #71) can use their own.
import { MIN_FIT_SIZE } from '../textFit';

/**
 * How wide `text` is drawn, in pixels, in a font file (null: RetroBat's own font) at `px` pixels
 * high. undefined while the font is still loading, so nothing is said yet.
 */
export type MeasureText = (text: string, font: { file: string | null; px: number }) => number | undefined;

/**
 * A long game name and console name, made up (no real ones), to try texts with: here and in the
 * preview's long names, so the Text card and Check theme agree.
 */
// About 24 letters: long, but not so long that RetroBat cutting it with "..." is a problem.
export const LONG_GAME_SAMPLE = 'The Lost Kingdom Deluxe!';
export const LONG_SYSTEM_SAMPLE = 'Home Entertainment Game Console';

/** The screen height text is laid out at, in pixels (widths scale with it, so any would do). */
export const LAYOUT_HEIGHT = 1080;

/** The smallest font size Make it fit goes down to (a share of the screen height), the Text card's. */
export const MIN_FIT = MIN_FIT_SIZE;

/** Width over height of a TV shape such as "16/9" (16:9 when it can't be read). */
export function ratioOf(r: string | number | undefined): number {
  if (typeof r === 'number') return r > 0 ? r : 16 / 9;
  const [a, b] = (r ?? '').split(/[/:]/).map(Number);
  return a > 0 && b > 0 ? a / b : 16 / 9;
}

/** How many lines `text` takes in a box `width` pixels wide, or undefined while the font loads. */
export function linesNeeded(text: string, width: number, measure: (t: string) => number | undefined): number | undefined {
  let lines = 0;
  for (const para of text.split('\n')) {
    const words = para.split(' ').filter(Boolean);
    lines++;
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      const w = measure(next);
      if (w === undefined) return undefined;
      if (w <= width) {
        line = next;
        continue;
      }
      if (line) lines++;
      // A word wider than the whole line is broken between letters.
      line = '';
      for (const ch of word) {
        const w2 = measure(line + ch);
        if (w2 === undefined) return undefined;
        if (w2 > width && line) {
          lines++;
          line = ch;
        } else line += ch;
      }
    }
  }
  return Math.max(1, lines);
}

/** How many lines a box `height` pixels high holds, as the preview shows it (at least one). */
export const linesRoom = (height: number, fontPx: number, lineSpacing: number) => Math.max(1, Math.floor(height / (fontPx * lineSpacing) + 0.05));

export interface TextBox {
  /** Box size as a share of the screen width and height. */
  w: number;
  h: number;
  fontSize: number;
  lineSpacing: number;
  /** Font file, or null for RetroBat's own font. */
  file: string | null;
}

export interface Fit {
  needs: number;
  room: number;
  /** The largest font size (down to MIN_FIT) at which it fits, if there is one. */
  fits?: number;
}

/** Lines `text` needs and has room for in `box`, on a screen `ratio` times as wide as high. undefined while the font loads. */
export function linesAt(text: string, box: TextBox, measure: MeasureText, ratio = 16 / 9, fontSize = box.fontSize): Omit<Fit, 'fits'> | undefined {
  const px = fontSize * LAYOUT_HEIGHT;
  const needs = linesNeeded(text, box.w * LAYOUT_HEIGHT * ratio, (t) => measure(t, { file: box.file, px }));
  return needs === undefined ? undefined : { needs, room: linesRoom(box.h * LAYOUT_HEIGHT, px, box.lineSpacing) };
}

/**
 * Lines `text` needs and has room for in `box`, on a screen `ratio` times as wide as high, and
 * the font size that would make it fit when it doesn't. undefined while the font loads.
 */
export function fitText(text: string, box: TextBox, measure: MeasureText, ratio = 16 / 9): Fit | undefined {
  const fits = (k: number) => {
    const t = linesAt(text, box, measure, ratio, k / 1000);
    return t ? t.needs <= t.room : undefined;
  };
  const now = linesAt(text, box, measure, ratio);
  if (!now || now.needs <= now.room) return now;
  // The largest size, in thousandths of the screen height, that fits: halving the gap each time
  // (smaller text never needs more lines), so it shrinks just enough.
  let lo = Math.ceil(MIN_FIT * 1000);
  let hi = Math.round(box.fontSize * 1000) - 1;
  if (hi < lo) return now;
  const least = fits(lo);
  if (!least) return now;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const f = fits(mid);
    if (f === undefined) return now;
    if (f) lo = mid;
    else hi = mid - 1;
  }
  return { ...now, fits: lo / 1000 };
}
