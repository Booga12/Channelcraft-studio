// Where RetroBat's carousel draws each logo, worked out the way its CarouselComponent does it.
// The preview draws from this, and the tests use it to check that a layout's logos stay clear of
// each other, of the clock and of the button hints (#82).

export interface CarouselShape {
  /** horizontal, vertical, horizontal_wheel or vertical_wheel */
  type: string;
  /** The carousel's own box and one logo's (logoSize), in pixels. */
  w: number;
  h: number;
  logoW: number;
  logoH: number;
  /** How much bigger the selected logo is (logoScale). */
  scale: number;
  count: number;
  /** How many there are to show: with fewer than `count`, RetroBat draws fewer. */
  entries?: number;
  /** logoAlignment: top or bottom on horizontal carousels, left or right on vertical ones. */
  align: string;
  /** logoPos in pixels: where a logo's box starts, from the carousel's corner. Below 0 (or not set), logoAlignment places it. */
  pos?: [number, number] | null;
  /** Degrees from one logo to the next, and the point they turn round, in logo sizes (wheels). */
  rotation: number;
  rotationOrigin: [number, number];
  /** How much the logos beside the selected one show (minLogoOpacity). */
  minOpacity: number;
  /** How far the logos have scrolled, in logos. */
  shift?: number;
}

export interface CarouselSlot {
  /** Logos away from the selected one. */
  k: number;
  /** The logo's box at its selected size, before `scale` and `rotate`; from the carousel's corner. */
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  rotate: number;
  /** The point of the box it grows from, and the point it turns round, as shares of the box. */
  origin: [number, number];
  pivot: [number, number];
  opacity: number;
  z: number;
}

/**
 * One logo's size in pixels. RetroBat takes a console carousel's logoSize as a share of the
 * screen, but a row of covers' as a share of the row (`row`, its own size: the whole screen until
 * the theme sets one). Without a logoSize, its default is a share of the screen for both.
 */
export function logoPixels(logoSize: number[] | null, row: [number | null, number | null] | null, screenW: number, screenH: number): [number, number] {
  if (!logoSize) return [0.25 * screenW, 0.155 * screenH];
  return [logoSize[0] * (row?.[0] ?? screenW), logoSize[1] * (row?.[1] ?? screenH)];
}

export function carouselSlots(c: CarouselShape): CarouselSlot[] {
  const L = Math.max(1, c.scale);
  const n = Math.max(1, Math.round(c.count));
  const vertical = c.type.startsWith('vertical');
  const wheel = c.type.endsWith('_wheel');
  const { logoW: lw, logoH: lh } = c;
  // The edge the logos line up on, which is also where they grow from.
  const origin: [number, number] = vertical ? [c.align === 'left' ? 0 : c.align === 'right' ? 1 : 0.5, 0.5] : [0.5, c.align === 'top' ? 0 : c.align === 'bottom' ? 1 : 0.5];
  const along = (o: number, box: number, logo: number) => (o === 0 ? logo / 10 : o === 1 ? box - logo * 1.1 : (box - logo) / 2);
  const xOff = c.pos && c.pos[0] >= 0 ? c.pos[0] : along(origin[0], c.w, lw);
  const yOff = c.pos && c.pos[1] >= 0 ? c.pos[1] : along(origin[1], c.h, lh);
  const sx = c.type === 'vertical' || wheel ? 0 : c.w / n;
  const sy = c.type === 'vertical' ? c.h / n : 0;
  const shift = c.shift ?? 0;
  const dim = Math.min(1, Math.max(0, c.minOpacity));
  // RetroBat also draws two logos past each end (the carousel's box cuts them off). While it
  // scrolls it counts from the logo it has just passed, so a step never shows more than at
  // rest. (While a direction is held it draws more ahead, which the preview has no need for.)
  const shown = Math.max(1, Math.min(n, c.entries || n));
  const reach = n === 1 ? Math.ceil(Math.abs(shift)) : shown === 1 ? 0 : Math.floor(shown / 2) + 2;
  const middle = n === 1 ? 0 : -Math.ceil(shift);
  const out: CarouselSlot[] = [];
  for (let k = middle - reach; k <= middle + reach; k++) {
    const p = k + shift;
    const d = Math.abs(p);
    if (n === 1 && d >= 1) continue;
    const w = lw * L;
    const h = lh * L;
    out.push({
      k,
      x: p * sx + xOff + (lw - w) * origin[0],
      y: p * sy + yOff + (lh - h) * origin[1],
      w,
      h,
      scale: Math.min(L, Math.max(1, 1 + (L - 1) * (1 - d))) / L,
      rotate: wheel ? c.rotation * p : 0,
      origin,
      pivot: c.rotationOrigin,
      opacity: (dim + (1 - dim) * Math.max(0, 1 - d)) * (n === 1 ? 1 - d : 1),
      z: 100 - Math.round(d * 10),
    });
  }
  return out;
}

/** The four corners of a logo's box as drawn (grown and turned), from the carousel's corner. */
export function slotCorners(s: CarouselSlot): [number, number][] {
  const a = (s.rotate * Math.PI) / 180;
  const [ax, ay] = [s.x + s.origin[0] * s.w, s.y + s.origin[1] * s.h];
  const [px, py] = [(s.pivot[0] - s.origin[0]) * s.w, (s.pivot[1] - s.origin[1]) * s.h];
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
    const [dx, dy] = [(u - s.pivot[0]) * s.w, (v - s.pivot[1]) * s.h];
    return [ax + s.scale * (px + dx * Math.cos(a) - dy * Math.sin(a)), ay + s.scale * (py + dx * Math.sin(a) + dy * Math.cos(a))];
  });
}

/** The CSS for a slot's box: grows from its origin, and turns round its pivot. */
export function slotTransform(s: CarouselSlot): string {
  if (!s.rotate) return `scale(${s.scale})`;
  const [dx, dy] = [(s.pivot[0] - s.origin[0]) * s.w, (s.pivot[1] - s.origin[1]) * s.h];
  return `scale(${s.scale}) translate(${dx}px, ${dy}px) rotate(${s.rotate}deg) translate(${-dx}px, ${-dy}px)`;
}

/** The longest console name most collections have: what a missing logo's space is sized for. */
export const LONG_NAME = 'Super Nintendo Entertainment System';
/** Line height of a name standing in for a logo, against its size. */
export const NAME_LINE = 1.15;

/**
 * The biggest text size, from `min` to `max`, at which `name` fits a logo's space of `w` by `h`
 * (all in screen heights), on as many lines as it has room for and without breaking a word.
 * `width` says how wide a text is against its size.
 */
export function nameSize(w: number, h: number, width: (text: string) => number, max: number, name = LONG_NAME, line = NAME_LINE, min = 0.014): number {
  const words = name.split(/\s+/).filter(Boolean);
  const fits = (fs: number) => {
    let lines = 1;
    let used = '';
    for (const word of words) {
      const next = used ? `${used} ${word}` : word;
      if (width(next) * fs <= w) {
        used = next;
        continue;
      }
      if (!used || width(word) * fs > w) return false;
      lines++;
      used = word;
    }
    return lines * fs * line <= h;
  };
  if (max <= min || fits(max)) return max;
  // Smaller text never needs more room, so halve the gap each time (in thousandths of the screen).
  let lo = Math.round(min * 1000);
  let hi = Math.max(lo, Math.ceil(max * 1000) - 1);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid / 1000)) lo = mid;
    else hi = mid - 1;
  }
  return lo / 1000;
}
