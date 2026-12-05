// Design extras (#76, #77): choices kept with a design theme on top of its design: a font pair
// (headings + text) and game badges (icons for favorite, players and rating). Stored in one
// design variable, like depth, so every redraw, RetroBat's menu options and Save as my design
// keep them.

import type { Design } from './designs';
import { svg } from './designArt';

/** The design variable that keeps them, e.g. "fonts=arcade badges=rounded". */
export const EXTRAS_VAR = 'designExtras';

export interface FontPair {
  id: string;
  label: string;
  /** Font ids in the catalog (fonts.ts). */
  heading: string;
  body: string;
  /** Headings smaller than the layout's own size, for very wide fonts. */
  headingScale?: number;
}

/** Ten heading + text pairs, all SIL Open Font License fonts from the catalog. */
export const FONT_PAIRS: FontPair[] = [
  // Press Start 2P is very wide: its headings are set a little smaller so long names fit.
  { id: 'arcade', label: 'Arcade', heading: 'pressstart', body: 'pixelify', headingScale: 0.72 },
  { id: 'neon', label: 'Neon', heading: 'monoton', body: 'exo2' },
  { id: 'racing', label: 'Racing', heading: 'audiowide', body: 'rajdhani' },
  { id: 'space-age', label: 'Space Age', heading: 'michroma', body: 'spacegrotesk' },
  { id: 'comic', label: 'Comic', heading: 'bangers', body: 'nunito' },
  { id: 'cartoon', label: 'Cartoon', heading: 'lilita', body: 'fredoka' },
  { id: 'royal', label: 'Royal', heading: 'cinzel', body: 'lora' },
  { id: 'billboard', label: 'Billboard', heading: 'bebas', body: 'inter' },
  { id: 'terminal', label: 'Terminal', heading: 'vt323', body: 'sharetech' },
  { id: 'cute', label: 'Cute', heading: 'mochiy', body: 'quicksand' },
];

export type BadgeStyle = 'rounded' | 'outline' | 'pixel';
export const BADGE_STYLES: { id: BadgeStyle; label: string }[] = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'outline', label: 'Outline' },
  { id: 'pixel', label: 'Pixel' },
];

export interface DesignExtras {
  /** A pair in FONT_PAIRS; the design's own fonts when not set. */
  fonts?: string;
  /** Badge icons; the text versions when not set. */
  badges?: BadgeStyle;
}

/** Reads the variable's value; anything unknown is left out. */
export function parseExtras(value: string | undefined): DesignExtras {
  const out: DesignExtras = {};
  for (const part of (value ?? '').trim().split(/\s+/)) {
    const [k, v] = part.split('=');
    if (k === 'fonts' && FONT_PAIRS.some((p) => p.id === v)) out.fonts = v;
    if (k === 'badges' && BADGE_STYLES.some((b) => b.id === v)) out.badges = v as BadgeStyle;
  }
  return out;
}

/** The variable's value, or '' when there are no extras. */
export function extrasValue(e: DesignExtras): string {
  return [e.fonts ? `fonts=${e.fonts}` : '', e.badges ? `badges=${e.badges}` : ''].filter(Boolean).join(' ');
}

/** The design as the theme draws it with these extras (its fonts swapped, badges on). */
export function withExtras(d: Design, e: DesignExtras): Design {
  const pair = FONT_PAIRS.find((p) => p.id === e.fonts);
  if (!pair && !e.badges && !d.badges) return d;
  return {
    ...d,
    ...(pair ? { font: pair.body, titleFont: pair.heading, titleScale: pair.headingScale } : {}),
    // The theme's choice, even "text" for a design saved with badges.
    badges: e.badges,
  };
}

// ---- badge pictures: white, tinted by the theme (the accent, or the softer text colour) ----

const STAR = 'M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z';
const W = '#ffffff';

/** Square pixels from rows of X (8 wide), centred in a 24 box. */
function pixels(rows: string[]): string {
  const s = 3;
  const top = (24 - rows.length * s) / 2;
  let out = '';
  rows.forEach((r, y) => [...r].forEach((ch, x) => ch === 'X' && (out += `<rect x="${x * s}" y="${y * s + top}" width="${s}" height="${s}" fill="${W}"/>`)));
  return out;
}

const SHAPES: Record<BadgeStyle, { heart: string; players: string; starOn: string; starOff: string }> = {
  rounded: {
    heart: `<path d="M12 21C6 16.5 2.5 13.2 2.5 9.2 2.5 6.3 4.8 4 7.6 4c1.8 0 3.4 1 4.4 2.5C13 5 14.6 4 16.4 4c2.8 0 5.1 2.3 5.1 5.2 0 4-3.5 7.3-9.5 11.8z" fill="${W}"/>`,
    players: `<circle cx="8.5" cy="8" r="3.4" fill="${W}"/><path d="M2 19.5c0-3.6 2.9-6.2 6.5-6.2s6.5 2.6 6.5 6.2z" fill="${W}"/><g opacity="0.7"><circle cx="16.5" cy="9" r="2.8" fill="${W}"/><path d="M14.5 13.8c.6-.2 1.3-.3 2-.3 3 0 5.5 2.2 5.5 5.3v.7h-5.2z" fill="${W}"/></g>`,
    starOn: `<path d="${STAR}" fill="${W}" stroke="${W}" stroke-width="1.6" stroke-linejoin="round"/>`,
    // A soft, see-through star: still tinted like the full one in RetroBat, but different on its own.
    starOff: `<path d="${STAR}" fill="${W}" fill-opacity="0.35" stroke="${W}" stroke-width="1.6" stroke-linejoin="round"/>`,
  },
  outline: {
    heart: `<path d="M12 20C6.5 15.8 3.5 12.9 3.5 9.3 3.5 6.9 5.4 5 7.7 5c1.7 0 3.2 1 4.3 2.6C13.1 6 14.6 5 16.3 5c2.3 0 4.2 1.9 4.2 4.3 0 3.6-3 6.5-8.5 10.7z" fill="none" stroke="${W}" stroke-width="2" stroke-linejoin="round"/>`,
    players: `<circle cx="8.5" cy="8" r="3.2" fill="none" stroke="${W}" stroke-width="1.8"/><path d="M2.8 19.5c0-3.3 2.6-5.7 5.7-5.7s5.7 2.4 5.7 5.7" fill="none" stroke="${W}" stroke-width="1.8" stroke-linecap="round"/><circle cx="16.5" cy="9" r="2.6" fill="none" stroke="${W}" stroke-width="1.6"/><path d="M15.6 14.2c3.2-.4 5.6 1.8 5.6 4.8" fill="none" stroke="${W}" stroke-width="1.6" stroke-linecap="round"/>`,
    starOn: `<path d="${STAR}" fill="${W}" stroke="${W}" stroke-width="1.7" stroke-linejoin="round"/>`,
    starOff: `<path d="${STAR}" fill="none" stroke="${W}" stroke-width="1.7" stroke-linejoin="round"/>`,
  },
  pixel: {
    heart: pixels(['.XX..XX.', 'XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', '.XXXXXX.', '..XXXX..', '...XX...']),
    players: pixels(['.XX.....', 'XXXX.XX.', 'XXXXXXXX', '.XX..XX.', 'XXXXXXXX', 'XXXXXXXX']),
    starOn: pixels(['...XX...', '...XX...', 'XXXXXXXX', '.XXXXXX.', '..XXXX..', '.XX..XX.', 'XX....XX']),
    // The star's outline in pixels.
    starOff: pixels(['...XX...', '...XX...', 'XXX..XXX', '.X....X.', '..X..X..', '.XX..XX.', 'XX....XX']),
  },
};

/** The badge pictures for a style, by file name (in the design's art folder). */
export function badgeFiles(style: BadgeStyle): Record<string, string> {
  const s = SHAPES[style];
  const pic = (body: string) => svg(48, 48, `<g transform="scale(2)">${body}</g>`);
  return { 'badge-heart.svg': pic(s.heart), 'badge-players.svg': pic(s.players), 'badge-star.svg': pic(s.starOn), 'badge-star-off.svg': pic(s.starOff) };
}
