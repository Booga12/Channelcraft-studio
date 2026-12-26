// Complete looks for a theme: artwork (generated SVG), colours, a font, animations, and a layout
// for the system screen and every game list screen. Every game screen gets all of RetroBat's
// game data (fan art, box art, screenshot or video, logo, name, description, rating, year,
// genre, developer, players, favourite) and every system screen the carousel, console art,
// system name, maker, year and game count.

import type { AnimPreset } from './animations';
import { ANIMATIONS, refreshXml, screenOf, storyboardXml } from './animations';
import { usesGameData } from './library';
import { systemLayout, type SystemLayout } from './systemLayouts';
import { frameXml, type Frame } from './frame';
import { shadowXml } from './shadow';
import { depthLevel, DRIFT_ANIM, PARALLAX, PARALLAX_ANIM, screenFxOf, SHADOWED, TITLES, type Depth } from './depth';
import { backgroundSvg, CART_LABEL, decoSvg, hex, layoutArt, POSTCARD_LINES, POSTCARD_PHOTO, PROP_BOX, svg as svgDoc, TV_SCREEN, WINDOW_BAR, within, type Background, type Box, type Deco } from './designArt';
import { defaultGameLayout, gameLayout, type GameArchetype } from './gameLayouts';
import { copyAlpha, textFxProps } from './simpleProps';
import { badgeFiles, type BadgeStyle } from './designExtras';
import { placeCovers, placeGame, type GameKit } from './gamePlaces';
import { LONG_NAME, NAME_LINE, nameSize } from './carouselPlaces';
import { capitals, smallLetters } from './fonts';
import { BGS_NAME, BGS_Z } from './bgMaker';

export interface Palette6 {
  bg: string;
  bg2: string;
  surface: string;
  text: string;
  dim: string;
  accent: string;
  accentText: string;
}

/** Style groups designs are filed under (the filter in New theme and Presets). */
export type DesignGroup = 'professional' | 'gaming' | 'cute' | 'tech' | 'anime' | 'retro' | 'mood' | 'seasonal' | 'mine';

export interface Design {
  id: string;
  label: string;
  description: string;
  group: DesignGroup;
  tags: string[];
  palette: Palette6;
  font: string;
  titleFont?: string;
  background: Background;
  /** Corner radius of panels in pixels; 0 for square, pixel corners for the pixel look. */
  radius: number;
  /** How the design lays out game screens (any layout in GAME_LAYOUTS works too). */
  game: GameArchetype;
  /** A game layout of its own (an id in GAME_LAYOUTS) instead of the one for `game`: designs you save keep yours. */
  gameLayout?: string;
  /** Id of the system screen layout the design comes with (any layout in SYSTEM_LAYOUTS works). */
  system: string;
  glow?: boolean;
  scanlines?: boolean;
  uppercase?: boolean;
  /** Animation preset id per role. */
  anims?: Partial<Record<'title' | 'art' | 'logo' | 'list' | 'console', string>>;
  /** How much depth the design has (see depth.ts); Subtle when not given. */
  depth?: Depth;
  /** A second accent for two-colour artwork. */
  accent2?: string;
  /** Decorations floating round the edges of every screen. */
  deco?: Deco;
  decoColors?: string[];
  /** Box art (and, half as much, the title) set at a jaunty angle, in degrees. */
  tilt?: number;
  /** Pixel corners on panels and tiles. */
  pixel?: boolean;
  /** A dark curved-screen bezel over everything. */
  bezel?: boolean;
  /** Body of the desktop windows and taskbar, for a design whose panels are a shade of their own (Retro Desktop's putty gray). */
  windowColor?: string;
  /** Game badges (#76): icons for favorite, players and rating instead of text. */
  badges?: BadgeStyle;
  /** Headings this much smaller than the layout's own size (a very wide font pair, #77). */
  titleScale?: number;
  /** The hills background in colours of its own (see designArt.ts). */
  hills?: { color: string; sun?: string; clouds?: boolean };
  /** Its own moving background (#68), for designs you save; built-in ones use DESIGN_MOVING. */
  movingBg?: { id: string; on: boolean };
}

/**
 * The design drawn in other colours (a palette, or the theme's own design colours). Its own
 * second accent and decoration colours only stay while the accent is still the design's.
 */
export function recoloured(d: Design, palette: Palette6): Design {
  const same = (a: string, b: string) => a.slice(0, 6).toUpperCase() === b.slice(0, 6).toUpperCase();
  // The design's own window color only suits its own background and text.
  const windowColor = same(palette.bg, d.palette.bg) && same(palette.text, d.palette.text) ? d.windowColor : undefined;
  if (same(palette.accent, d.palette.accent)) return { ...d, palette, windowColor };
  return { ...d, palette, accent2: undefined, decoColors: undefined, windowColor };
}

export { DESIGNS, DESIGN_GROUPS } from './designList.svelte';

// ---- artwork ------------------------------------------------------------------------------

/** SVG files for a design, by file name. */
export function designAssets(d: Design, depth: Depth = d.depth ?? 'subtle'): Record<string, string> {
  const p = d.palette;
  const W = 1920;
  const H = 1080;
  const svg = svgDoc;
  const bg = backgroundSvg(d);

  // Panels are white so the theme can tint them with <color>; pixel corners for the pixel look.
  const r = d.radius;
  const panel =
    d.pixel
      ? svg(96, 96, `<path d="M8 0H88V8H96V88H88V96H8V88H0V8H8Z" fill="#ffffff"/><path d="M8 4H88V8H92V88H88V92H8V88H4V8H8Z" fill="none" stroke="#000" stroke-opacity="0.35" stroke-width="4"/>`)
      : (() => {
          // With depth, a light top edge and a darker bottom edge make the panel look raised
          // (the panel is tinted, so these stay lighter and darker than its colour).
          const n = Math.max(96, r * 3);
          const b = depthLevel(depth).bevel;
          const bevel = b
            ? `<defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${(0.28 * b).toFixed(2)}"/></linearGradient></defs><rect x="1" y="1" width="${n - 2}" height="${n - 2}" rx="${r}" fill="url(#v)"/><rect x="2" y="2" width="${n - 4}" height="${n - 4}" rx="${Math.max(0, r - 1)}" fill="none" stroke="#000" stroke-opacity="${(0.22 * b).toFixed(2)}" stroke-width="2"/><path d="M${r + 2} 2.5H${n - r - 2}" stroke="#fff" stroke-opacity="${(0.55 * b).toFixed(2)}" stroke-width="2" stroke-linecap="round"/>`
            : '';
          return svg(n, n, `<rect x="1" y="1" width="${n - 2}" height="${n - 2}" rx="${r}" fill="#ffffff"/>${bevel}`);
        })();

  // Console tiles: a tile with a soft inner edge, and the selected tile with a ring and a glow
  // (white, tinted by the theme). Both leave the same margin round the tile for the glow.
  const T = tileGeometry(d);
  const shape = (inset: number, attrs: string) => {
    const x = T.margin - inset;
    const w = T.size - 2 * x;
    const rr = Math.max(0, T.radius + inset);
    if (!d.pixel) return `<rect x="${x}" y="${x}" width="${w}" height="${w}" rx="${rr}" ${attrs}/>`;
    const k = Math.max(4, Math.round(rr / 2));
    return `<path d="M${x + k} ${x}H${x + w - k}V${x + k}H${x + w}V${x + w - k}H${x + w - k}V${x + w}H${x + k}V${x + w - k}H${x}V${x + k}H${x + k}Z" ${attrs}/>`;
  };
  const tile = svg(T.size, T.size, `${shape(0, 'fill="#ffffff"')}${shape(-2, 'fill="none" stroke="#000000" stroke-opacity="0.22" stroke-width="3"')}`);
  const tileSelected = svg(
    T.size,
    T.size,
    `${shape(8, 'fill="none" stroke="#ffffff" stroke-opacity="0.2" stroke-width="4"')}${shape(5, 'fill="none" stroke="#ffffff" stroke-opacity="0.4" stroke-width="3"')}${shape(0, 'fill="#ffffff" fill-opacity="0.3"')}${shape(-2.5, 'fill="none" stroke="#ffffff" stroke-width="5"')}`,
  );

  const fade = svg(
    W,
    H,
    `<defs><linearGradient id="l" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${hex(p.bg)}"/><stop offset="0.45" stop-color="${hex(p.bg)}" stop-opacity="0.85"/><stop offset="0.75" stop-color="${hex(p.bg)}" stop-opacity="0.15"/><stop offset="1" stop-color="${hex(p.bg)}" stop-opacity="0"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stop-color="${hex(p.bg)}" stop-opacity="0"/><stop offset="1" stop-color="${hex(p.bg)}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#l)"/><rect width="${W}" height="${H}" fill="url(#b)"/>`,
  );

  // RetroBat's SVG renderer can't draw patterns and blends gradients differently, so full-screen
  // art is written as PNG (given here as SVG source; the editor rasterizes it when writing).
  // An arrow for layouts with arrows beside the logo (white, tinted by the theme; the left one is flipped).
  const arrow = svg(64, 96, `<path d="M14 10L50 48L14 86" fill="none" stroke="#ffffff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`);
  // A diagonal band behind split layouts (white, tinted by the theme).
  const slash = svg(W, H, `<path d="M860 0H1160L900 ${H}H600Z" fill="#ffffff"/>`);
  // A narrow one between the cover and the details, fading out before the button hints.
  const slashNarrow = svg(W, H, `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0.86" stop-color="#ffffff"/><stop offset="0.94" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs><path d="M735 0H815L655 ${H}H575Z" fill="url(#s)"/>`);
  // Behind the clock where art fills the screen: the background colour, fading out from the corner.
  const clockShade = svg(576, 173, `<defs><radialGradient id="c" gradientUnits="userSpaceOnUse" cx="500" cy="40" r="300" gradientTransform="translate(0 23) scale(1 0.42)"><stop offset="0" stop-color="${hex(p.bg)}" stop-opacity="0.85"/><stop offset="0.35" stop-color="${hex(p.bg)}" stop-opacity="0.75"/><stop offset="1" stop-color="${hex(p.bg)}" stop-opacity="0"/></radialGradient></defs><rect width="576" height="173" fill="url(#c)"/>`);
  const out: Record<string, string> = { 'clock-shade.png': clockShade, 'background.png': bg, 'panel.svg': panel, 'fade.png': fade, 'tile.svg': tile, 'tile-selected.svg': tileSelected, 'arrow.svg': arrow, 'slash.svg': slash, 'slash-narrow.png': slashNarrow };
  // Decorations of the game list layouts that have them (a TV set, windows, a cartridge...).
  Object.assign(out, layoutArt(d, d.radius, d.pixel));
  const deco = decoSvg(d);
  if (deco) out['deco.png'] = deco;
  if (d.scanlines) out['scanlines.svg'] = svg(4, 4, `<rect width="4" height="2" fill="#000" fill-opacity="0.35"/>`);
  if (d.bezel) out['bezel.svg'] = svg(W, H, `<rect x="18" y="18" width="${W - 36}" height="${H - 36}" rx="80" fill="none" stroke="#000" stroke-width="40" stroke-opacity="0.55"/>`);
  if (d.badges) Object.assign(out, badgeFiles(d.badges));
  return out;
}

/** Size, glow margin and corner radius of a design's tile pictures, in pixels. */
export function tileGeometry(d: Design): { size: number; margin: number; radius: number; corner: number } {
  const radius = d.pixel ? 8 : Math.max(6, Math.min(d.radius, 28));
  const margin = 10;
  return { size: 128, margin, radius, corner: margin + radius + 6 };
}

/**
 * The frame round a design's screenshots and videos (RetroBat's border shader): rounded unless
 * the design is square or pixel-cornered, a thin light border, and a soft drop shadow.
 */
export function designFrame(d: Design, accent = `${d.palette.accent.slice(0, 6)}FF`, depth: Depth = d.depth ?? 'subtle'): Frame {
  const square = d.pixel || d.radius === 0;
  const lv = depthLevel(depth);
  return { corners: square ? 0 : Math.min(0.06, Math.max(0.02, d.radius / 500)), border: d.pixel ? 4 : 2, borderColor: d.pixel ? accent : 'FFFFFF55', shadow: lv.frameShadow, shadowColor: lv.id === 'strong' ? '000000AA' : '00000088' };
}

// ---- layouts -------------------------------------------------------------------------------

export interface DesignEl {
  type: string;
  name: string;
  props: Record<string, string | string[]>;
  anim?: string;
  /** Size and speed of the animation against the preset's own (1 = as designed). */
  animAmount?: number;
  animSpeed?: number;
  /** Nested blocks written as they are (a <shader>, for example). */
  blocks?: string[];
  /** Left and width of the group this part belongs to; a mirrored screen flips the group, not its order. */
  group?: [number, number];
  /** No depth text shadow (small text it would smudge). */
  noShadow?: boolean;
  /** A drawing that isn't the same both ways round: a mirrored screen shows it flipped. */
  flipArt?: boolean;
  /** A mirrored screen leaves it where it is (a top-left logo that would land on the clock). */
  keepSide?: boolean;
}

export interface DesignContext {
  /** Colours as shared variables (designText, designAccent...) instead of fixed values. */
  vars?: boolean;
  /** Theme-relative folder the design's SVG files go in, e.g. `./_inc/ccs/cinema`. */
  art: string;
  font: string | null;
  titleFont: string | null;
  /** Folders of console art copied into the theme, if any. */
  logos: string | null;
  /** Folder of console logos drawn by the app (#75): after `logos`, so your own logos win. */
  madeLogos?: string | null;
  /** Folder of console backgrounds drawn by the app (#80), or none. */
  madeBgs?: string | null;
  consoles: string | null;
  /** Depth to build with; the design's own when not given. */
  depth?: Depth;
  /** How every animation moves (the theme's motion feel); as designed when not given. */
  motion?: { amount: number; speed: number };
  /** A RetroBat screen shader over every screen (see SCREEN_FX), or none. */
  screenFx?: string;
  /** Theme-relative path of a moving background video (see movingBg.ts), played behind everything. */
  movingBg?: string | null;
}

// The game details show RetroBat's own labels for genre, developer and players (see details()).
const LABELS_AND_EXTRAS = ['md_lbl_rating', 'md_lbl_releasedate', 'md_lbl_publisher', 'md_lbl_lastplayed', 'md_lbl_playcount', 'md_publisher', 'md_playcount', 'md_lastplayed'];

/** RetroBat's labels the game details use, shown in front of their values. */
export const DETAIL_LABELS = ['md_lbl_genre', 'md_lbl_developer', 'md_lbl_players'];

/**
 * The console logo's picture list: your logo folder (.svg, then .png), then the app's made logos
 * (#75). RetroBat shows the first one that exists.
 */
function logoPaths(c: DesignContext): { path?: string[] } {
  const list = [...(c.logos ? [`${c.logos}/\${system.theme}.svg`, `${c.logos}/\${system.theme}.png`] : []), ...(c.madeLogos ? [`${c.madeLogos}/\${system.theme}.png`] : [])];
  return list.length ? { path: list } : {};
}

/** Rough width of a character against the font size: pixel fonts are square, some others wide. */
function charWidth(font: string): number {
  if (['pressstart', 'silkscreen'].includes(font)) return 1;
  if (['orbitron', 'audiowide', 'monoton', 'russo', 'lilita', 'bungee', 'michroma', 'cinzel', 'creepster'].includes(font)) return 0.75;
  return 0.58;
}

/** Whether the design's dim text is darker than its background (a light design). */
function isLightDesign(d: Design): boolean {
  const lum = (h: string) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return lum(d.palette.dim) < lum(d.palette.bg);
}

/** Screen-width fraction one screen-height unit takes on a 16:9 screen. */
const ASPECT = 9 / 16;

/** The smallest a name standing in for a console logo gets, beside the selected one: below this it can't be read on a TV. */
const MIN_NAME = 0.02;

/**
 * Which placement the layouts have now. A screen notes the one it was drawn with, so a theme
 * already made keeps its own (however it is drawn again) until a layout is picked again.
 * 1: before #82 and #83, and not noted; 2: game screens easier to read (#83), and console screens
 * whose logos don't pile up (#82).
 */
export const LAYOUT_REV = { system: 2, game: 2 };

/** The placement a screen gets when a layout or design is picked for it. */
export const layoutRev = (view: string): number => (view === 'system' ? LAYOUT_REV.system : GAME_VIEWS.includes(view) ? LAYOUT_REV.game : 1);

/** Sizes of the game details block (see details() in gameScreen), shared with the tests. */
export function detailsGeometry(font: string, w: number, step: number, rev = 1) {
  if (rev >= 2) {
    // Read from the couch: 2.2% of the screen height for labels, 2.4% for values. In a narrow
    // column (or a wide font) the label shrinks until RetroBat's "Developer: " fits its part.
    const cw = charWidth(font);
    const pixel = cw === 1;
    const labelMax = pixel ? 0.018 : 0.022;
    const labelW = Math.min(w * 0.45, 11 * cw * labelMax * ASPECT + 0.008);
    const labelFs = Math.max(0.014, Math.min(labelMax, Math.floor(((labelW - 0.008) / (11 * cw * ASPECT)) * 1000 + 1e-6) / 1000));
    const ratingW = 5 * Math.min(step, 0.036) * 0.85 * ASPECT;
    const row = Math.min(0.034, step);
    return { row, labelFs, valueFs: pixel ? 0.02 : 0.024, labelW, ratingW, yearX: Math.max(labelW, ratingW + 0.012), favX: Math.max(w * 0.55, labelW + 0.054), height: step * 3 + row };
  }
  const row = Math.min(0.03, step);
  // Pixel fonts are very wide: their labels are smaller still. VT323's letters are small for its size.
  const labelFs = charWidth(font) === 1 ? 0.014 : font === 'vt323' ? 0.02 : 0.018;
  // RetroBat writes its labels itself ("Developer: ", translated), so their width isn't known.
  // A fixed column wide enough for the English "Developer: " keeps every value lined up; a longer
  // translation is cut with "..." by RetroBat instead of running into the value.
  const labelW = Math.min(w * 0.45, 11 * charWidth(font) * labelFs * ASPECT + 0.008);
  const ratingW = 5 * step * 0.85 * ASPECT;
  return { row, labelFs, valueFs: 0.022, labelW, ratingW, yearX: Math.max(labelW, ratingW + 0.012), favX: w * 0.55, height: step * 3 + row };
}

function text(d: Design, c: DesignContext, name: string, props: Record<string, string>, opts: { title?: boolean; dim?: boolean; native?: boolean } = {}): DesignEl {
  const p = d.palette;
  const font = opts.title ? (c.titleFont ?? c.font) : c.font;
  const out: Record<string, string> = {
    color: K(d, c, opts.dim ? 'designDimText' : 'designText'),
    ...(font ? { fontPath: font } : {}),
    ...(d.uppercase && opts.title ? { forceUppercase: 'true' } : {}),
    ...(d.glow && opts.title ? { glowColor: K(d, c, 'designGlow'), glowSize: '2' } : {}),
    visible: 'true',
    ...props,
  };
  if (opts.title && d.titleScale && out.fontSize) out.fontSize = String(Math.round(Number(out.fontSize) * d.titleScale * 1000) / 1000);
  return { type: opts.native ? (name === 'md_releasedate' ? 'datetime' : 'text') : 'text', name, props: out };
}

const col = (c: string) => (c.length === 6 ? `${c}FF` : c);

/**
 * The colours a design's parts use, by the shared variable name each is written as when
 * `DesignContext.vars` is set. A colour set (RetroBat's Color set option) redefines them.
 */
const luminance = (h: string) => {
  const lin = (i: number) => {
    const c = (parseInt(h.slice(i, i + 2), 16) || 0) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
};
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const blend = (a: string, b: string, t: number) => [0, 2, 4].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) || 0) * (1 - t) + (parseInt(b.slice(i, i + 2), 16) || 0) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
/** An RRGGBBAA colour laid over an RRGGBB one. */
const laid = (top: string, under: string) => blend(under, top, top.length >= 8 ? parseInt(top.slice(6, 8), 16) / 255 : 1);

/**
 * The accent as small text ("★ Favorite", a console's game count): the accent itself when it
 * reads well (3:1) on the background and on panels, else darkened (on light designs) or lightened
 * until it does (#45). Panels count with the shadow a solid one floats on. `wash` is how strongly
 * a picture tinted with the accent lies over the background (made console backgrounds, #80).
 */
export function accentForText(accent: string, bg: string, bg2: string, panel: string, wash = 0): string {
  const light = luminance(bg) > 0.3;
  // withDepth draws no shadow under see-through panels on light designs.
  const shadowed = !light || panel.length < 8 || parseInt(panel.slice(6, 8), 16) >= 0x80;
  const backs = [bg, bg2].map((b) => (wash ? blend(b.slice(0, 6), accent.slice(0, 6), wash) : b)).flatMap((b) => [b, laid(panel, b), ...(shadowed ? [laid(panel, laid('00000055', b))] : [])]).map((b) => b.slice(0, 6));
  const toward = light ? '000000' : 'FFFFFF';
  for (let t = 0; t <= 1; t += 0.01) {
    const c = blend(accent.slice(0, 6), toward, t);
    if (Math.min(...backs.map((b) => ratio(c, b))) >= 3.05) return c;
  }
  return toward;
}

const varsCache = new Map<string, Record<DesignVar, string>>();

/** A design's colours as variables. Looked up for every coloured part, so worked out once per palette. */
export function designVars(p: Palette6): Record<DesignVar, string> {
  const key = [p.bg, p.bg2, p.surface, p.text, p.dim, p.accent, p.accentText].join(' ');
  let v = varsCache.get(key);
  if (!v) varsCache.set(key, (v = paletteVars(p)));
  return { ...v };
}

function paletteVars(p: Palette6): Record<DesignVar, string> {
  const faint = p.surface.length === 8 && parseInt(p.surface.slice(6), 16) < 0x30;
  return {
    designBackground: col(p.bg),
    designBackground2: col(p.bg2),
    designPanel: col(p.surface),
    designText: `${p.text}FF`.slice(0, 8),
    designDimText: `${p.dim}FF`.slice(0, 8),
    designAccent: col(p.accent),
    designAccentText: `${accentForText(p.accent, p.bg, p.bg2, p.surface)}FF`,
    designSelectedText: col(p.accentText),
    // RetroBat builds a glow up from many faint copies (see simpleProps): a faint colour for size 2.
    designGlow: `${p.accent.slice(0, 6)}${Math.round(copyAlpha(0.7, 2) * 255).toString(16).padStart(2, '0').toUpperCase()}`,
    designRatingOff: `${p.dim.slice(0, 6)}55`,
    designListPanel: `${p.bg.slice(0, 6)}B3`,
    designTile: col(faint ? `${p.text}22` : p.surface),
  };
}

export type DesignVar = 'designBackground' | 'designBackground2' | 'designPanel' | 'designText' | 'designDimText' | 'designAccent' | 'designAccentText' | 'designSelectedText' | 'designGlow' | 'designRatingOff' | 'designListPanel' | 'designTile';

/** A design colour: its variable when the context asks for shared colours, else its value. */
function K(d: Design, c: DesignContext, name: DesignVar): string {
  return c.vars ? '${' + name + '}' : designVars(d.palette)[name];
}

/** A rounded panel; the white SVG is tinted with the design's surface colour (or `color`). */
function panel(d: Design, c: DesignContext, name: string, pos: string, size: string, z = 5, color = K(d, c, 'designPanel')): DesignEl {
  const corner = Math.max(8, d.radius);
  return { type: 'ninepatch', name, props: { pos, size, path: `${c.art}/panel.svg`, cornerSize: `${corner} ${corner}`, color, zIndex: String(z) } };
}

/**
 * The background's name on a screen. On the console screen RetroBat draws parts named
 * staticBackground... once for all consoles, so they stay put (and the video keeps playing) while
 * the consoles scroll; anything else there is drawn again for each console and slides with it.
 */
export const backgroundName = (view: string) => (view === 'system' ? 'staticBackground' : 'ccs_background');
export const movingBgName = (view: string) => (view === 'system' ? 'staticBackgroundMoving' : 'ccs_movingbg');

function common(d: Design, c: DesignContext, view: string): DesignEl[] {
  const p = d.palette;
  const out: DesignEl[] = [
    { type: 'image', name: backgroundName(view), props: { pos: '0 0', size: '1 1', path: `${c.art}/background.png`, zIndex: '0' } },
    { type: 'helpsystem', name: 'help', props: { pos: '0.02 0.955', textColor: K(d, c, 'designDimText'), iconColor: K(d, c, 'designDimText'), ...(c.font ? { fontPath: c.font } : {}) } },
  ];
  // A moving background plays just above the still one, under everything else.
  if (c.movingBg) out.push({ type: 'video', name: movingBgName(view), props: { pos: '0 0', size: '1 1', path: c.movingBg, audio: 'false', zIndex: '0.5' } });
  if (d.scanlines) out.push({ type: 'image', name: 'ccs_scanlines', props: { pos: '0 0', size: '1 1', path: `${c.art}/scanlines.svg`, tile: 'true', zIndex: '90' } });
  if (d.deco) out.push({ type: 'image', name: 'ccs_deco', props: { pos: '0 0', size: '1 1', path: `${c.art}/deco.png`, zIndex: '3' }, anim: 'hover' });
  // A screen effect over everything, drawn by one of RetroBat's own shaders.
  const fx = screenFxOf(c.screenFx);
  if (fx.path) out.push({ type: 'screenshader', name: 'ccs_screenfx', props: { path: fx.path, pos: '0 0', size: '1 1', zIndex: '95' } });
  if (d.bezel) out.push({ type: 'image', name: 'ccs_bezel', props: { pos: '0 0', size: '1 1', path: `${c.art}/bezel.svg`, zIndex: '91' } });
  void view;
  return out;
}

function gameList(d: Design, c: DesignContext, pos: string, size: string, align = 'left'): DesignEl {
  const p = d.palette;
  return {
    type: 'textlist',
    name: 'gamelist',
    props: {
      pos,
      size,
      alignment: align,
      fontSize: d.font === 'pressstart' || d.font === 'silkscreen' ? '0.024' : '0.032',
      lineSpacing: '1.65',
      horizontalMargin: '0.012',
      primaryColor: K(d, c, 'designText'),
      // Folder names: the accent's text shade, readable on the background (#85); the bar keeps the accent.
      secondaryColor: K(d, c, 'designAccentText'),
      selectedColor: K(d, c, 'designSelectedText'),
      selectorColor: K(d, c, 'designAccent'),
      ...(c.font ? { fontPath: c.font } : {}),
      ...(d.uppercase ? { forceUppercase: 'true' } : {}),
      zIndex: '40',
    },
    anim: d.anims?.list,
  };
}

/** The game's media and details, wherever the archetype puts them. */
function gameScreen(d: Design, c: DesignContext, view: string, archetype: GameArchetype = d.game, rev = layoutRev(view)): DesignEl[] {
  const p = d.palette;
  const video = view === 'video';
  const els: DesignEl[] = [...common(d, c, view)];
  const art = (name: string, pos: string, max: string, z: number, extra: Record<string, string> = {}, anim?: string): DesignEl => ({
    type: name === 'md_video' ? 'video' : 'image',
    name,
    props: { pos, origin: extra.origin ?? '0.5 0.5', maxSize: max, visible: 'true', zIndex: String(z), ...extra },
    anim,
  });
  // Covers get rounded corners; screenshots and videos a frame with a border and soft shadow.
  const round: Record<string, string> = d.pixel || d.radius === 0 ? {} : { roundCorners: '0.025' };
  const tilt = (deg: number): Record<string, string> => (deg ? { rotation: String(Math.round(deg * 10) / 10), rotationOrigin: '0.5 0.5' } : {});
  const boxart = (pos: string, max: string, z = 32, extra: Record<string, string> = {}) => art('ccs_boxart', pos, max, z, { path: 'firstfile({game:boxart}, {game:thumbnail}, {game:image})', ...round, ...tilt(d.tilt ?? 0), ...extra }, d.anims?.art);
  const framed = (e: DesignEl): DesignEl => ({ ...e, blocks: [frameXml(designFrame(d, K(d, c, 'designAccent'), depthOf(d, c)))] });
  const screenshot = (pos: string, max: string, extra: Record<string, string> = {}) => framed(video ? art('md_video', pos, max, 31, { delay: '0.8', showSnapshotNoVideo: 'true', ...extra }) : art('md_image', pos, max, 31, extra));
  // Full-screen and centred, so a slow zoom (depth) never shows its edges.
  const fanart = (opacityHex: string) => ({ type: 'image', name: 'ccs_fanart', props: { pos: '0.5 0.5', origin: '0.5 0.5', size: '1 1', path: 'firstfile({game:fanart}, {game:image})', color: `FFFFFF${opacityHex}`, zIndex: '1' } }) as DesignEl;
  const systemLogo = (pos: string, origin: string, max: string): DesignEl => ({
    type: 'image',
    name: 'logo',
    props: { pos, origin, maxSize: max, ...logoPaths(c), zIndex: '50' },
    anim: d.anims?.logo,
  });
  // RetroBat shows the system's name as text where there's no logo picture: same place, same look.
  const systemLogoText = (pos: string, origin: string, max: string): DesignEl => {
    const [w] = max.split(' ');
    const align = origin.startsWith('1') ? 'right' : origin.startsWith('0.5') ? 'center' : 'left';
    // Full system names are long ("Super Nintendo Entertainment System"): give the text room.
    return text(d, c, 'logoText', { pos, origin, size: `${Math.max(Number(w), 0.36)} 0.05`, fontSize: '0.03', alignment: align, zIndex: '50' }, { title: true, native: true });
  };
  // Stars and year, then one row each for genre, developer and players: a small dim label
  // (RetroBat's own md_lbl_*) in a column on the left, the value beside it.
  const details = (x: number, y: number, w: number, step = 0.036): DesignEl[] => {
    const g = detailsGeometry(d.font, w, step, rev);
    const f = (n: number) => n.toFixed(3);
    const rowY = (i: number) => f(y + step * i);
    // On a light design the dim colour is already faint: no fading and no shadow, or it smudges.
    const light = isLightDesign(d);
    const label = (name: string, i: number): DesignEl => ({ ...text(d, c, name, { pos: `${f(x)} ${rowY(i)}`, size: `${f(g.labelW)} ${f(g.row)}`, fontSize: String(g.labelFs), opacity: light ? '1' : '0.85', zIndex: '40' }, { dim: true, native: true }), noShadow: light });
    const value = (name: string, i: number, width: number) => text(d, c, name, { pos: `${f(x + g.labelW)} ${rowY(i)}`, size: `${f(width)} ${f(g.row)}`, fontSize: String(g.valueFs), zIndex: '40' }, { dim: true, native: true });
    // Game badges (#76): pictures tinted by the theme, in the same rows as the text versions.
    const badge = (name: string, file: string, bx: number, i: number, color: string, visible = 'true'): DesignEl => ({
      type: 'image',
      name,
      props: { pos: `${f(bx)} ${f(y + step * i + g.row * 0.12)}`, maxSize: `${f(g.row * 0.76 * ASPECT)} ${f(g.row * 0.76)}`, path: `${c.art}/${file}`, color, visible, zIndex: '41' },
    });
    const icons: Record<string, string> = d.badges ? { filledPath: `${c.art}/badge-star.svg`, unfilledPath: `${c.art}/badge-star-off.svg` } : {};
    const heartW = g.row * 0.76 * ASPECT + 0.004;
    const els: DesignEl[] = [
      { type: 'rating', name: 'md_rating', props: { pos: `${f(x)} ${f(y)}`, size: `0 ${f((rev >= 2 ? Math.min(step, 0.036) : step) * 0.85)}`, color: K(d, c, 'designAccentText'), unfilledColor: K(d, c, 'designRatingOff'), ...icons, visible: 'true', zIndex: '40' } },
      { ...text(d, c, 'md_releasedate', { pos: `${f(x + g.yearX)} ${f(y)}`, fontSize: '0.024', format: '%Y', zIndex: '40' }, { dim: true, native: true }), type: 'datetime' },
      label('md_lbl_genre', 1),
      value('md_genre', 1, w - g.labelW),
      label('md_lbl_developer', 2),
      value('md_developer', 2, w - g.labelW),
      ...(d.badges
        ? [
            // A people icon in place of RetroBat's "Players" label, and a heart before "Favorite".
            { ...label('md_lbl_players', 3), props: { ...label('md_lbl_players', 3).props, visible: 'false' } },
            badge('ccs_badge_players', 'badge-players.svg', x, 3, K(d, c, 'designDimText')),
            value('md_players', 3, g.favX - g.labelW - 0.004),
            badge('ccs_badge_favorite', 'badge-heart.svg', x + g.favX, 3, K(d, c, 'designAccent'), '{game:favorite}'),
            text(d, c, 'ccs_favorite', { pos: `${f(x + g.favX + heartW)} ${rowY(3)}`, size: `${f(w - g.favX - heartW)} ${f(g.row)}`, fontSize: String(g.valueFs), alignment: 'left', text: 'Favorite', color: K(d, c, 'designAccentText'), visible: '{game:favorite}', zIndex: '40' }),
          ]
        : [
            label('md_lbl_players', 3),
            value('md_players', 3, g.favX - g.labelW - 0.004),
            text(d, c, 'ccs_favorite', { pos: `${f(x + g.favX)} ${rowY(3)}`, size: `${f(w - g.favX)} ${f(g.row)}`, fontSize: String(g.valueFs), alignment: 'right', text: '★ Favorite', color: K(d, c, 'designAccentText'), visible: '{game:favorite}', zIndex: '40' }),
          ]),
    ];
    // Too narrow for "Favorite" beside the players: it gets a row of its own under them.
    if (rev >= 2 && w < 0.2) {
      for (const e of els) {
        const p = e.props;
        if (e.name === 'md_players') p.size = `${f(w - g.labelW)} ${f(g.row)}`;
        if (e.name === 'ccs_favorite') Object.assign(p, { pos: `${f(d.badges ? x + heartW : x)} ${rowY(4)}`, size: `${f(d.badges ? w - heartW : w)} ${f(g.row)}`, alignment: 'left' });
        if (e.name === 'ccs_badge_favorite') p.pos = `${f(x)} ${f(y + step * 4 + g.row * 0.12)}`;
      }
    }
    // "★ Favorite" in full: a wide font writes it a little smaller where the room is short,
    // or just the star.
    const fav = rev >= 2 ? els.find((e) => e.name === 'ccs_favorite') : undefined;
    if (fav) {
      const room = Number(String(fav.props.size).split(' ')[0]);
      const need = (d.badges ? 8 : 10) * charWidth(d.font) * g.valueFs * ASPECT;
      const fits = Math.floor(((g.valueFs * room) / need) * 10000) / 10000;
      if (fits >= 0.0145) fav.props.fontSize = String(Math.min(g.valueFs, fits));
      // Too small to read then: the star alone (or the heart badge) says it.
      else if (d.badges) fav.props.visible = 'false';
      else fav.props.text = '★';
    }
    return els.map((e) => ({ ...e, group: [x, w] }));
  };
  const desc = (pos: string, size: string, fs = '0.02') => text(d, c, 'md_description', { pos, size, fontSize: fs, lineSpacing: '1.45', verticalAlignment: 'top', zIndex: '40' }, { dim: true, native: true });
  const title = (pos: string, size: string, fs = '0.046', align = 'left', line = '') => ({ ...text(d, c, 'ccs_title', { pos, size, fontSize: fs, ...(line ? { lineSpacing: line } : {}), alignment: align, text: '{game:name}', zIndex: '45', ...tilt((d.tilt ?? 0) / 2) }, { title: true }), anim: d.anims?.title });
  const marquee = (pos: string, max: string, origin = '0 0') => art('md_marquee', pos, max, 46, { origin });
  // Set at an angle by the layout (stickers, cards, slanted panels).
  const rot = (e: DesignEl, deg: number): DesignEl => ({ ...e, props: { ...e.props, rotation: String(deg), rotationOrigin: '0.5 0.5' } });
  // Without the design's own tilt (a cover that is a label or sits on a sleeve).
  const straight = (e: DesignEl): DesignEl => {
    const props = { ...e.props };
    delete props.rotation;
    delete props.rotationOrigin;
    return { ...e, props };
  };
  // The console logo (or name) in the top-left corner, kept there on flipped screens, where
  // the mirrored spot is RetroBat's clock; the list moves under it instead.
  const cornerLogo = (pos: string, max: string): DesignEl[] => [systemLogo(pos, '0 0', max), systemLogoText(pos, '0 0', max)].map((e) => ({ ...e, keepSide: true }));
  // A layout's decoration (see layoutArt), at its own size: by its top left, or by its centre
  // when it turns. Those not the same both ways round are flipped on mirrored screens.
  const mid = (b: Box) => `${r3(b.x + b.w / 2)} ${r3(b.y + b.h / 2)}`;
  const prop = (name: string, file: string, b: Box, z: number, centred = false): DesignEl => ({
    type: 'image',
    name,
    props: { pos: centred ? mid(b) : `${r3(b.x)} ${r3(b.y)}`, ...(centred ? { origin: '0.5 0.5' } : {}), size: `${r3(b.w)} ${r3(b.h)}`, path: `${c.art}/${file}`, zIndex: String(z) },
    flipArt: true,
  });

  if (rev >= 2) {
    // The name of a console without a logo picture, kept inside its own space on up to two lines.
    const name = (pos: string, origin: string, size: string): DesignEl => {
      const [w, h] = size.split(' ').map(Number);
      const fs = Math.min(0.03, h / 2.4, (w * 2 * 0.85) / (35 * charWidth(d.titleFont ?? d.font) * ASPECT));
      const align = origin.startsWith('0.5') ? 'center' : 'left';
      return text(d, c, 'logoText', { pos, origin, size, fontSize: r3(fs), lineSpacing: '1.15', alignment: align, zIndex: '50' }, { title: true, native: true });
    };
    const kit: GameKit = {
      video,
      art: c.art,
      logoAnim: d.anims?.logo,
      colour: (n) => K(d, c, n),
      fanart,
      panel: (n, pos, size, z, colour) => panel(d, c, n, pos, size, z, colour),
      list: (pos, size, align) => gameList(d, c, pos, size, align),
      boxart,
      screenshot,
      marquee,
      title,
      desc: (pos, size, fs = 0.022) => desc(pos, size, r3(charWidth(d.font) === 1 ? fs * (0.018 / 0.022) : fs)),
      details,
      logo: (pos, origin, max, nameSize = max) => [systemLogo(pos, origin, max), name(pos, origin, nameSize)],
      vs: (pos, size) => ({ ...text(d, c, 'ccs_vs', { pos, size, fontSize: '0.08', alignment: 'center', text: 'VS', color: K(d, c, 'designText'), zIndex: '44' }, { title: true }), anim: 'pulse' }),
      prop,
      rot,
      straight,
      capital: capitals(d.titleFont ?? d.font).width,
    };
    // RetroBat's other game list styles, which people pick in its settings: a wall of covers and a
    // sliding row of covers. Every design styles them too.
    if (view === 'grid') {
      const { corner, margin } = tileGeometry(d);
      const pad = String(margin + 8);
      const tile = (name: string, file: string, colour: DesignVar, image: string, extra: Record<string, string> = {}): DesignEl => ({ type: 'gridtile', name, props: { backgroundImage: `${c.art}/${file}`, backgroundCornerSize: `${corner} ${corner}`, backgroundColor: K(d, c, colour), imageColor: image, padding: `${pad} ${pad} ${pad} ${pad}`, ...extra } });
      els.push(
        ...placeCovers(kit, 'grid', [
          { type: 'imagegrid', name: 'gamegrid', props: { pos: '0.04 0.125', size: '0.92 0.565', autoLayout: '6 2', margin: '0.01 0.02', padding: '0.01 0.01 0.01 0.01', imageSource: 'boxart', autoLayoutSelectedZoom: '1.1', animateSelection: 'true', scrollDirection: 'vertical', centerSelection: 'false', scrollbarColor: '00000000', zIndex: '30' } },
          tile('default', 'tile.svg', 'designTile', 'FFFFFFDD', { selectionMode: 'full', imageSizeMode: 'maxSize' }),
          tile('selected', 'tile-selected.svg', 'designAccent', 'FFFFFFFF'),
        ]),
      );
    } else if (view === 'gamecarousel') {
      // Here RetroBat takes logoSize as a share of the row itself, not of the screen.
      els.push(...placeCovers(kit, 'gamecarousel', [{ type: 'gamecarousel', name: 'gamecarousel', props: { type: 'horizontal', pos: '0 0.555', size: '1 0.39', logoSize: '0.12 0.61', maxLogoCount: '7', logoScale: '1.35', minLogoOpacity: '0.5', imageSource: 'boxart', color: '00000000', zIndex: '40' } }]));
    } else els.push(...placeGame(kit, archetype));
    return els;
  }
  // As layouts were before #83, for themes made then. Don't change these: they are what keeps
  // someone's finished theme as it is.
  if (view === 'grid') {
    const { corner, margin } = tileGeometry(d);
    const pad = String(margin + 8);
    els.push(
      fanart('1A'),
      systemLogo('0.04 0.04', '0 0', '0.2 0.06'),
      systemLogoText('0.04 0.04', '0 0', '0.2 0.06'),
      { type: 'imagegrid', name: 'gamegrid', props: { pos: '0.04 0.13', size: '0.92 0.6', autoLayout: '6 2', margin: '0.01 0.02', padding: '0.01 0.01 0.01 0.01', imageSource: 'boxart', autoLayoutSelectedZoom: '1.1', animateSelection: 'true', scrollDirection: 'vertical', centerSelection: 'false', scrollbarColor: '00000000', zIndex: '30' } },
      { type: 'gridtile', name: 'default', props: { backgroundImage: `${c.art}/tile.svg`, backgroundCornerSize: `${corner} ${corner}`, backgroundColor: K(d, c, 'designTile'), imageColor: 'FFFFFFDD', padding: `${pad} ${pad} ${pad} ${pad}`, selectionMode: 'full', imageSizeMode: 'maxSize' } },
      { type: 'gridtile', name: 'selected', props: { backgroundImage: `${c.art}/tile-selected.svg`, backgroundCornerSize: `${corner} ${corner}`, backgroundColor: K(d, c, 'designAccent'), imageColor: 'FFFFFFFF', padding: `${pad} ${pad} ${pad} ${pad}` } },
      panel(d, c, 'ccs_infopanel', '0.04 0.74', '0.92 0.19', 10),
      title('0.06 0.75', '0.42 0.05', '0.032'),
      ...details(0.06, 0.8, 0.42, 0.028),
      desc('0.5 0.765', '0.28 0.15', '0.015'),
      screenshot('0.86 0.845', '0.12 0.13'),
    );
    return els;
  }
  if (view === 'gamecarousel') {
    els.push(
      fanart('FF'),
      { type: 'image', name: 'ccs_fade', props: { pos: '0 0', size: '1 1', path: `${c.art}/fade.png`, zIndex: '2' } },
      systemLogo('0.04 0.04', '0 0', '0.2 0.06'),
      systemLogoText('0.04 0.04', '0 0', '0.2 0.06'),
      marquee('0.05 0.12', '0.3 0.12', '0 0'),
      title('0.05 0.25', '0.5 0.06', '0.046'),
      ...details(0.05, 0.32, 0.4, 0.034),
      desc('0.05 0.46', '0.4 0.1', '0.017'),
      screenshot('0.8 0.27', '0.3 0.3'),
      { type: 'gamecarousel', name: 'gamecarousel', props: { type: 'horizontal', pos: '0 0.58', size: '1 0.34', logoSize: '0.12 0.24', maxLogoCount: '7', logoScale: '1.35', minLogoOpacity: '0.5', imageSource: 'boxart', color: '00000000', zIndex: '40' } },
    );
    return els;
  }
  switch (archetype) {
    case 'showcase':
      els.push(
        fanart('20'),
        systemLogo('0.04 0.05', '0 0', '0.22 0.07'),
        systemLogoText('0.04 0.05', '0 0', '0.22 0.07'),
        marquee('0.42 0.1', '0.24 0.08', '0.5 0'),
        boxart('0.42 0.44', '0.28 0.46'),
        (() => {
          const r = boxart('0.42 0.67', '0.28 0.46', 31, { origin: '0.5 0', flipY: 'true', color: 'FFFFFF2E' });
          delete r.props.rotation;
          delete r.props.rotationOrigin;
          return { ...r, name: 'ccs_reflection', anim: undefined };
        })(),
        screenshot('0.14 0.42', '0.18 0.2'),
        desc('0.04 0.56', '0.2 0.16', '0.016'),
        title('0.08 0.725', '0.68 0.06', '0.042', 'center'),
        ...details(0.2, 0.8, 0.44, 0.032),
        panel(d, c, 'ccs_listpanel', '0.74 0.1', '0.23 0.82', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.75 0.12', '0.21 0.78'),
      );
      break;
    case 'hero':
      els.push(
        fanart('FF'),
        panel(d, c, 'ccs_heroband', '0 0.5', '1 0.5', 5, K(d, c, 'designListPanel')),
        systemLogo('0.04 0.04', '0 0', '0.16 0.06'),
        systemLogoText('0.04 0.04', '0 0', '0.16 0.06'),
        marquee('0.05 0.28', '0.34 0.16', '0 0'),
        title('0.05 0.44', '0.5 0.06', '0.05'),
        gameList(d, c, '0.05 0.54', '0.42 0.38'),
        ...details(0.53, 0.52, 0.42, 0.03),
        boxart('0.6 0.745', '0.1 0.2'),
        screenshot('0.81 0.745', '0.2 0.15'),
        desc('0.53 0.855', '0.43 0.085', '0.015'),
      );
      break;
    case 'sidebar':
      els.push(
        fanart('FF'),
        panel(d, c, 'ccs_listpanel', '0 0', '0.3 1', 20, K(d, c, 'designListPanel')),
        systemLogo('0.03 0.04', '0 0', '0.24 0.07'),
        systemLogoText('0.03 0.04', '0 0', '0.24 0.07'),
        gameList(d, c, '0.02 0.13', '0.26 0.8'),
        marquee('0.34 0.06', '0.24 0.1', '0 0'),
        screenshot('0.85 0.3', '0.2 0.2'),
        panel(d, c, 'ccs_infopanel', '0.34 0.62', '0.62 0.32', 10),
        boxart('0.415 0.78', '0.1 0.26'),
        title('0.49 0.64', '0.46 0.06', '0.04'),
        ...details(0.49, 0.7, 0.46, 0.032),
        desc('0.49 0.83', '0.46 0.1', '0.016'),
      );
      break;
    case 'tvguide':
      els.push(
        fanart('22'),
        systemLogo('0.04 0.02', '0 0', '0.18 0.05'),
        systemLogoText('0.04 0.02', '0 0', '0.18 0.05'),
        screenshot('0.3 0.3', '0.5 0.44'),
        title('0.58 0.1', '0.3 0.06', '0.044'),
        marquee('0.58 0.18', '0.2 0.08', '0 0'),
        boxart('0.91 0.25', '0.08 0.14'),
        ...details(0.58, 0.29, 0.28, 0.034),
        desc('0.58 0.43', '0.38 0.13', '0.017'),
        panel(d, c, 'ccs_listpanel', '0.04 0.58', '0.92 0.34', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.06 0.6', '0.88 0.3'),
      );
      break;
    case 'trading-card':
      els.push(
        fanart('1A'),
        systemLogo('0.04 0.035', '0 0', '0.22 0.06'),
        systemLogoText('0.04 0.035', '0 0', '0.22 0.06'),
        rot(panel(d, c, 'ccs_cardpanel', '0.07 0.12', '0.32 0.78', 8, K(d, c, 'designAccent')), -4),
        rot(boxart('0.23 0.45', '0.26 0.5'), -4),
        rot(title('0.08 0.79', '0.3 0.05', '0.032', 'center'), -4),
        panel(d, c, 'ccs_infopanel', '0.42 0.12', '0.24 0.78', 10),
        marquee('0.54 0.15', '0.2 0.08', '0.5 0'),
        screenshot('0.54 0.36', '0.2 0.16'),
        ...details(0.44, 0.47, 0.2, 0.034),
        desc('0.44 0.62', '0.2 0.26', '0.016'),
        panel(d, c, 'ccs_listpanel', '0.69 0.12', '0.28 0.8', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.705 0.14', '0.25 0.76'),
      );
      break;
    case 'manga-spread':
      els.push(
        fanart('1A'),
        systemLogo('0.04 0.03', '0 0', '0.2 0.06'),
        systemLogoText('0.04 0.03', '0 0', '0.2 0.06'),
        rot(panel(d, c, 'ccs_coverpanel', '0.04 0.12', '0.3 0.56', 8), -3),
        rot(boxart('0.19 0.4', '0.24 0.48'), -3),
        marquee('0.19 0.76', '0.24 0.1', '0.5 0'),
        rot(panel(d, c, 'ccs_shotpanel', '0.37 0.1', '0.3 0.34', 8), 2),
        rot(screenshot('0.52 0.27', '0.26 0.28'), 2),
        rot(panel(d, c, 'ccs_infopanel', '0.37 0.48', '0.3 0.44', 8), -1.5),
        title('0.39 0.5', '0.26 0.06', '0.036'),
        ...details(0.39, 0.57, 0.26, 0.032),
        desc('0.39 0.7', '0.26 0.19', '0.016'),
        rot(panel(d, c, 'ccs_listpanel', '0.7 0.1', '0.27 0.82', 20, K(d, c, 'designListPanel')), 1.5),
        gameList(d, c, '0.715 0.13', '0.24 0.76'),
      );
      break;
    case 'versus':
      els.push(
        fanart('22'),
        { type: 'image', name: 'ccs_slash', props: { pos: '0 0', size: '1 1', path: `${c.art}/slash.svg`, color: K(d, c, 'designAccent'), opacity: '0.16', zIndex: '4' } },
        systemLogo('0.04 0.04', '0 0', '0.22 0.07'),
        systemLogoText('0.04 0.04', '0 0', '0.22 0.07'),
        boxart('0.2 0.48', '0.3 0.6'),
        { ...text(d, c, 'ccs_vs', { pos: '0.33 0.74', size: '0.1 0.1', fontSize: '0.08', alignment: 'center', text: 'VS', color: K(d, c, 'designAccentText'), zIndex: '44' }, { title: true }), anim: 'pulse' },
        title('0.42 0.14', '0.31 0.06', '0.042'),
        marquee('0.42 0.22', '0.2 0.07', '0 0'),
        ...details(0.42, 0.31, 0.31, 0.034),
        screenshot('0.575 0.57', '0.3 0.2'),
        desc('0.42 0.7', '0.31 0.2', '0.016'),
        panel(d, c, 'ccs_listpanel', '0.76 0.12', '0.21 0.8', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.77 0.14', '0.19 0.76'),
      );
      break;
    case 'marquee-top':
      els.push(
        fanart('1E'),
        systemLogo('0.04 0.04', '0 0', '0.16 0.06'),
        systemLogoText('0.04 0.04', '0 0', '0.16 0.06'),
        { ...marquee('0.5 0.03', '0.5 0.18', '0.5 0'), anim: d.anims?.logo ?? 'breathe' },
        panel(d, c, 'ccs_listpanel', '0.3 0.25', '0.4 0.64', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.32 0.27', '0.36 0.6', 'center'),
        boxart('0.15 0.42', '0.22 0.36'),
        title('0.04 0.62', '0.24 0.05', '0.03'),
        ...details(0.04, 0.69, 0.24, 0.032),
        screenshot('0.85 0.4', '0.24 0.3'),
        desc('0.73 0.6', '0.24 0.3', '0.016'),
      );
      break;
    case 'terminal':
      els.push(
        fanart('10'),
        systemLogo('0.04 0.04', '0 0', '0.2 0.06'),
        systemLogoText('0.04 0.04', '0 0', '0.2 0.06'),
        panel(d, c, 'ccs_listpanel', '0.03 0.12', '0.55 0.8', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.05 0.14', '0.51 0.76'),
        panel(d, c, 'ccs_infopanel', '0.61 0.12', '0.36 0.8', 10),
        title('0.63 0.14', '0.32 0.05', '0.03'),
        ...details(0.63, 0.21, 0.32, 0.03),
        boxart('0.7 0.44', '0.12 0.2'),
        screenshot('0.87 0.44', '0.16 0.16'),
        marquee('0.63 0.56', '0.32 0.06', '0 0'),
        desc('0.63 0.64', '0.32 0.26', '0.016'),
      );
      break;
    case 'handheld':
      els.push(
        fanart('16'),
        systemLogo('0.5 0.015', '0.5 0', '0.2 0.05'),
        systemLogoText('0.5 0.015', '0.5 0', '0.2 0.05'),
        panel(d, c, 'ccs_device', '0.22 0.08', '0.56 0.86', 6),
        panel(d, c, 'ccs_screen', '0.27 0.13', '0.46 0.5', 8, K(d, c, 'designBackground')),
        gameList(d, c, '0.29 0.15', '0.42 0.46', 'center'),
        title('0.27 0.66', '0.46 0.05', '0.028', 'center'),
        panel(d, c, 'ccs_dpad_h', '0.29 0.8', '0.08 0.025', 9, K(d, c, 'designDimText')),
        panel(d, c, 'ccs_dpad_v', '0.3175 0.7625', '0.025 0.1', 9, K(d, c, 'designDimText')),
        panel(d, c, 'ccs_btn_a', '0.65 0.79', '0.035 0.06', 9, K(d, c, 'designAccent')),
        panel(d, c, 'ccs_btn_b', '0.6 0.82', '0.035 0.06', 9, K(d, c, 'designAccent')),
        boxart('0.11 0.36', '0.18 0.4'),
        marquee('0.11 0.62', '0.18 0.08', '0.5 0'),
        screenshot('0.89 0.3', '0.18 0.24'),
        ...details(0.8, 0.48, 0.18, 0.03),
        desc('0.8 0.61', '0.18 0.29', '0.014'),
      );
      break;
    case 'scrapbook':
      els.push(
        fanart('18'),
        systemLogo('0.04 0.04', '0 0', '0.2 0.06'),
        systemLogoText('0.04 0.04', '0 0', '0.2 0.06'),
        rot(boxart('0.2 0.36', '0.22 0.42'), -6),
        rot(screenshot('0.46 0.3', '0.24 0.24'), 4),
        rot(marquee('0.36 0.5', '0.2 0.08', '0 0'), -3),
        rot(title('0.06 0.66', '0.5 0.07', '0.05'), -2),
        ...details(0.06, 0.745, 0.5, 0.03),
        desc('0.06 0.87', '0.5 0.07', '0.015'),
        rot(panel(d, c, 'ccs_listpanel', '0.62 0.1', '0.35 0.82', 20, K(d, c, 'designListPanel')), 2),
        gameList(d, c, '0.64 0.13', '0.31 0.76'),
      );
      break;
    case 'magazine-cover':
      els.push(
        fanart('16'),
        title('0.04 0.06', '0.6 0.1', '0.08'),
        systemLogo('0.66 0.07', '0 0', '0.14 0.06'),
        systemLogoText('0.66 0.07', '0 0', '0.14 0.06'),
        marquee('0.04 0.17', '0.2 0.06', '0 0'),
        boxart('0.22 0.55', '0.32 0.6'),
        ...details(0.41, 0.22, 0.24, 0.034),
        desc('0.41 0.36', '0.24 0.32', '0.016'),
        screenshot('0.53 0.8', '0.24 0.18'),
        panel(d, c, 'ccs_listpanel', '0.69 0.14', '0.28 0.78', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.705 0.16', '0.25 0.74'),
      );
      break;
    case 'tv-set': {
      // The video (or screenshot) plays on the TV's screen; the cover and details on a shelf below.
      const tv = PROP_BOX.tv;
      const screen = within(tv, TV_SCREEN);
      els.push(
        fanart('18'),
        ...cornerLogo('0.04 0.03', '0.16 0.05'),
        marquee('0.5 0.02', '0.18 0.06', '0.5 0'),
        prop('ccs_tv', 'tv.svg', tv, 8),
        screenshot(mid(screen), `${r3(screen.w - 0.02)} ${r3(screen.h - 0.025)}`),
        panel(d, c, 'ccs_shelf', '0.03 0.7', '0.6 0.23', 10),
        boxart('0.1 0.815', '0.09 0.19'),
        title('0.17 0.71', '0.44 0.05', '0.034'),
        ...details(0.17, 0.77, 0.24, 0.03),
        desc('0.43 0.77', '0.18 0.14', '0.015'),
        panel(d, c, 'ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.665 0.12', '0.29 0.78'),
      );
      break;
    }
    case 'desktop': {
      // Two old computer windows: the game's (its name in the title bar) and the list's.
      const info = PROP_BOX.windowInfo;
      const list = PROP_BOX.windowList;
      const bar = WINDOW_BAR / 1080;
      const inBar = (b: Box) => `${r3(b.x + 0.016)} ${r3(b.y + 0.006)}`;
      // Clear of the buttons at the bar's other end, on flipped screens too (they flip with it).
      const barW = (b: Box) => r3(b.w - 0.1);
      // Level in the flat bar, without the design's tilt, so a long name stays inside it.
      const onBar = (e: DesignEl): DesignEl => straight({ ...e, props: { ...e.props, color: K(d, c, 'designSelectedText') } });
      els.push(
        fanart('14'),
        prop('ccs_window_info', 'window-info.svg', info, 8),
        onBar(title(inBar(info), `${barW(info)} ${r3(bar - 0.008)}`, '0.028')),
        boxart('0.155 0.35', '0.17 0.36'),
        screenshot('0.43 0.29', '0.28 0.22'),
        marquee('0.43 0.48', '0.24 0.08', '0.5 0.5'),
        ...details(0.07, 0.575, 0.5, 0.032),
        desc('0.07 0.72', '0.5 0.17', '0.017'),
        prop('ccs_window_list', 'window-list.svg', list, 8),
        systemLogo(inBar(list), '0 0', `${barW(list)} ${r3(bar - 0.012)}`),
        // Without a logo picture, the console's name fits in the title bar.
        (() => {
          const t = onBar(systemLogoText(inBar(list), '0 0', `${barW(list)} ${r3(bar - 0.012)}`));
          return { ...t, props: { ...t.props, size: `${barW(list)} ${r3(bar - 0.008)}`, fontSize: '0.026' } };
        })(),
        gameList(d, c, `${r3(list.x + 0.015)} ${r3(list.y + bar + 0.02)}`, `${r3(list.w - 0.03)} ${r3(list.h - bar - 0.04)}`),
      );
      break;
    }
    case 'cartridge': {
      // The cover is the cartridge's label; the screenshot and game logo beside it, details below.
      const cart = PROP_BOX.cartridge;
      const label = within(cart, CART_LABEL);
      els.push(
        fanart('16'),
        ...cornerLogo('0.04 0.025', '0.18 0.045'),
        prop('ccs_cartridge', 'cartridge.svg', cart, 8),
        straight(boxart(mid(label), `${r3(label.w - 0.02)} ${r3(label.h - 0.025)}`)),
        screenshot('0.51 0.23', '0.2 0.19'),
        marquee('0.51 0.43', '0.2 0.09', '0.5 0.5'),
        panel(d, c, 'ccs_infopanel', '0.03 0.69', '0.6 0.24', 10),
        title('0.05 0.7', '0.56 0.055', '0.038'),
        ...details(0.05, 0.765, 0.3, 0.03),
        desc('0.37 0.765', '0.24 0.15', '0.015'),
        panel(d, c, 'ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.665 0.12', '0.29 0.78'),
      );
      break;
    }
    case 'postcard': {
      // The screenshot is the postcard's picture. On the back: the story on the left, the cover
      // as a stamp, and the name and details written on the address lines.
      const front = PROP_BOX.postcardFront;
      const photo = within(front, POSTCARD_PHOTO);
      const stamp = PROP_BOX.stamp;
      const cover = rot(straight(boxart(mid(stamp), `${r3(stamp.w - 0.018)} ${r3(stamp.h - 0.032)}`, 34)), 5);
      els.push(
        fanart('16'),
        ...cornerLogo('0.04 0.025', '0.18 0.045'),
        rot(prop('ccs_postcard', 'postcard-front.svg', front, 8, true), -3),
        rot(screenshot(mid(photo), `${r3(photo.w)} ${r3(photo.h)}`), -3),
        marquee('0.51 0.2', '0.2 0.12', '0.5 0.5'),
        prop('ccs_postcard_back', 'postcard-back.svg', PROP_BOX.postcardBack, 6),
        desc('0.06 0.52', '0.25 0.37', '0.016'),
        rot(prop('ccs_stamp', 'stamp.svg', stamp, 33, true), 5),
        cover,
        // Written level on the address line, without the design's tilt.
        straight(title(`0.35 ${r3(POSTCARD_LINES[0] - 0.05)}`, '0.25 0.05', '0.026')),
        ...details(0.35, POSTCARD_LINES[0] + 0.005, 0.25, 0.03),
        panel(d, c, 'ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.665 0.12', '0.29 0.78'),
      );
      break;
    }
    case 'record': {
      // The cover sits on a record sleeve and the disc slides out of it, then spins gently (#67). It
      // is a storyboard like every animation, so RetroBat's Motion: Off option stops it.
      const sleeve = PROP_BOX.sleeve;
      // The disc keeps its own square shape (maxSize, not size), so it stays round and turns
      // without wobbling on a 4:3 screen too, where a size in screen fractions would squash it.
      const vinyl = prop('ccs_vinyl', 'vinyl.svg', PROP_BOX.vinyl, 28, true);
      const { size: discSize, ...discProps } = vinyl.props;
      els.push(
        fanart('16'),
        ...cornerLogo('0.04 0.025', '0.18 0.045'),
        { ...vinyl, props: { ...discProps, maxSize: discSize }, anim: 'slide-spin' },
        prop('ccs_sleeve', 'sleeve.svg', sleeve, 29),
        straight(boxart(mid(sleeve), `${r3(sleeve.w - 0.02)} ${r3(sleeve.h - 0.035)}`)),
        screenshot('0.565 0.23', '0.13 0.2'),
        marquee('0.565 0.43', '0.13 0.09', '0.5 0.5'),
        panel(d, c, 'ccs_infopanel', '0.03 0.66', '0.61 0.27', 10),
        title('0.05 0.67', '0.57 0.055', '0.04'),
        ...details(0.05, 0.735, 0.3, 0.032),
        desc('0.37 0.735', '0.25 0.18', '0.015'),
        panel(d, c, 'ccs_listpanel', '0.67 0.1', '0.3 0.82', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.685 0.12', '0.27 0.78'),
      );
      break;
    }
    case 'list-only':
      els.push(
        fanart('1E'),
        systemLogo('0.5 0.04', '0.5 0', '0.26 0.07'),
        systemLogoText('0.5 0.04', '0.5 0', '0.26 0.07'),
        panel(d, c, 'ccs_listpanel', '0.2 0.14', '0.6 0.6', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.22 0.16', '0.56 0.56', 'center'),
        panel(d, c, 'ccs_infopanel', '0.06 0.76', '0.88 0.18', 10),
        boxart('0.105 0.85', '0.07 0.14'),
        screenshot('0.195 0.85', '0.09 0.14'),
        title('0.27 0.77', '0.35 0.045', '0.03'),
        ...details(0.27, 0.82, 0.35, 0.026),
        desc('0.64 0.775', '0.22 0.15', '0.015'),
        marquee('0.935 0.85', '0.06 0.06', '1 0.5'),
      );
      break;
    case 'cinema':
      els.push(
        fanart('FF'),
        { type: 'image', name: 'ccs_fade', props: { pos: '0 0', size: '1 1', path: `${c.art}/fade.png`, zIndex: '2' } },
        systemLogo('0.97 0.09', '1 0', '0.16 0.06'),
        systemLogoText('0.97 0.09', '1 0', '0.16 0.06'),
        marquee('0.05 0.09', '0.36 0.15'),
        title('0.05 0.26', '0.42 0.06', '0.05'),
        ...details(0.05, 0.34, 0.4),
        desc('0.05 0.49', '0.4 0.16'),
        screenshot('0.15 0.77', '0.2 0.2'),
        boxart('0.34 0.77', '0.1 0.2'),
        panel(d, c, 'ccs_listpanel', '0.65 0.14', '0.32 0.74', 20, K(d, c, 'designListPanel')),
        gameList(d, c, '0.665 0.16', '0.29 0.7'),
      );
      break;
    case 'cover':
      els.push(
        fanart('22'),
        systemLogo('0.04 0.05', '0 0', '0.22 0.07'),
        systemLogoText('0.04 0.05', '0 0', '0.22 0.07'),
        boxart('0.22 0.47', '0.3 0.56'),
        (() => {
          // The reflection hangs straight down from the cover, never tilted.
          const r = boxart('0.22 0.75', '0.3 0.56', 31, { origin: '0.5 0', flipY: 'true', color: 'FFFFFF33' });
          delete r.props.rotation;
          delete r.props.rotationOrigin;
          return { ...r, name: 'ccs_reflection', anim: undefined };
        })(),
        panel(d, c, 'ccs_infopanel', '0.41 0.12', '0.24 0.8', 10),
        marquee('0.53 0.15', '0.2 0.08', '0.5 0'),
        title('0.425 0.26', '0.21 0.08', '0.03'),
        ...details(0.425, 0.355, 0.21, 0.034),
        // Its top (0.515, plus the frame) clears the last details row (to 0.487); its bottom
        // (0.655) the description (#39).
        screenshot('0.53 0.585', '0.2 0.14'),
        desc('0.425 0.67', '0.21 0.22', '0.017'),
        panel(d, c, 'ccs_listpanel', '0.67 0.12', '0.3 0.8', 10),
        gameList(d, c, '0.685 0.14', '0.27 0.76'),
      );
      break;
    case 'centered':
      els.push(
        fanart('26'),
        systemLogo('0.5 0.04', '0.5 0', '0.26 0.07'),
        systemLogoText('0.5 0.04', '0.5 0', '0.26 0.07'),
        panel(d, c, 'ccs_artpanel', '0.08 0.13', '0.84 0.42', 8),
        boxart('0.2 0.34', '0.16 0.36'),
        screenshot('0.5 0.34', '0.36 0.36'),
        marquee('0.8 0.34', '0.2 0.16', '0.5 0.5'),
        title('0.1 0.555', '0.8 0.055', '0.04', 'center'),
        ...details(0.1, 0.615, 0.32, 0.03),
        desc('0.46 0.625', '0.44 0.11', '0.017'),
        panel(d, c, 'ccs_listpanel', '0.25 0.76', '0.5 0.17', 20),
        gameList(d, c, '0.27 0.77', '0.46 0.15', 'center'),
      );
      break;
    default:
      els.push(
        fanart('26'),
        systemLogo('0.04 0.04', '0 0', '0.28 0.08'),
        systemLogoText('0.04 0.04', '0 0', '0.28 0.08'),
        panel(d, c, 'ccs_infopanel', '0.03 0.14', '0.46 0.78', 10),
        title('0.05 0.16', '0.42 0.06'),
        boxart('0.14 0.41', '0.17 0.3'),
        screenshot('0.35 0.41', '0.22 0.3'),
        marquee('0.47 0.24', '0.12 0.06', '1 0.5'),
        ...details(0.05, 0.585, 0.42),
        desc('0.05 0.73', '0.42 0.17'),
        panel(d, c, 'ccs_listpanel', '0.52 0.14', '0.45 0.78', 10),
        gameList(d, c, '0.54 0.16', '0.41 0.74'),
      );
  }
  return els;
}

function systemScreen(d: Design, c: DesignContext, l: SystemLayout, rev: number): DesignEl[] {
  const p = d.palette;
  const els: DesignEl[] = [...common(d, c, 'system')];
  const consoleArt = (pos: string, max: string): DesignEl => ({
    type: 'image',
    name: 'ccs_console',
    props: {
      pos,
      origin: '0.5 0.5',
      maxSize: max,
      path: c.consoles ? [`${c.consoles}/\${system.theme}.png`, `${c.consoles}/\${system.theme}.svg`] : ['{random:thumbnail}', '{random:image}'],
      zIndex: '20',
    },
    anim: d.anims?.console,
  });
  // A console without a logo picture gets its name there instead, sized so that even a long one
  // fits the logo's space: at every depth (Off has the smallest logos), and in capitals, which the
  // starter theme writes it in. RetroBat uses this size for the selected logo, less for the others.
  const nameFs = (max: number): string => {
    if (rev < 2 || !l.carousel) return String(max);
    const [w, h] = l.carousel.logoSize.split(' ').map(Number);
    const L = Math.max(1, Number(l.carousel.logoScale ?? 1.25) * (depthLevel('off').logoScale / depthLevel('subtle').logoScale));
    const caps = capitals(d.titleFont ?? d.font);
    // The names beside the selected one are smaller by the logo scale, which the depth changes.
    const min = MIN_NAME * (Number(l.carousel.maxLogoCount) > 1 ? Number(depthLogoScale(Number(l.carousel.logoScale ?? 1.25), 'subtle', depthOf(d, c))) : 1);
    const fs = nameSize((w * L) / ASPECT, h * L, (t) => t.length * caps.width, max, LONG_NAME, NAME_LINE * Math.max(1, caps.tall), min);
    // text() scales titles by titleScale: this size is worked out from the font itself.
    return String(Math.floor((fs / (d.titleScale ?? 1)) * 10000) / 10000);
  };
  const logoStyle: DesignEl[] = [
    { type: 'image', name: 'logo', props: logoPaths(c) },
    // Shown in the carousel for systems without a logo picture.
    text(d, c, 'logoText', { fontSize: nameFs(l.carousel && Number(l.carousel.maxLogoCount) <= 1 ? 0.08 : 0.06), ...(rev >= 2 ? { lineSpacing: String(NAME_LINE) } : {}), alignment: 'center' }, { title: true, native: true }),
  ];
  /** The biggest size a long console name fits its box at, on a 16:9 screen, so it doesn't end in "…". */
  const titleFs = (size: string, twoLines: boolean): number => {
    const [w, h] = size.split(' ').map(Number);
    const caps = capitals(d.titleFont ?? d.font);
    const letter = caps.width * (d.uppercase ? 1 : smallLetters(d.titleFont ?? d.font));
    const width = (t: string) => t.length * letter;
    const fits = twoLines ? nameSize(w / ASPECT, h, width, 0.1, LONG_NAME, NAME_LINE * Math.max(1, caps.tall)) : w / ASPECT / width(LONG_NAME);
    return fits / (d.titleScale ?? 1);
  };
  const spot = ([pos, size, align, fs]: [string, string, string, string?], name: string, value: string, kind: 'title' | 'dim' | 'accent', defFs: string): DesignEl => {
    // Pixel fonts are very wide: long names like "Super Nintendo Entertainment System" need a smaller size.
    const font = kind === 'title' ? (d.titleFont ?? d.font) : d.font;
    const scale = ['pressstart', 'silkscreen'].includes(font) ? 0.62 : ['orbitron', 'audiowide', 'monoton', 'russo', 'lilita', 'bungee', 'michroma', 'cinzel', 'creepster'].includes(font) ? 0.85 : 1;
    let size0 = Number(fs ?? defFs) * scale;
    // Room for a long name on two lines: a short one stays with the lines under it. RetroBat only
    // wraps in a box over 1.8 lines high, so the lines are kept close.
    const twoLines = rev >= 2 && kind === 'title' && Number(size.split(' ')[1]) > 0.1;
    if (rev >= 2 && kind === 'title') size0 = Math.min(size0, Math.max(size0 * 0.6, titleFs(size, twoLines)));
    const el = text(d, c, name, { pos, size, alignment: align, fontSize: String((rev < 2 ? Math.round(size0 * 1000) : Math.floor(size0 * 1000 + 1e-6)) / 1000), text: value, ...(twoLines ? { verticalAlignment: 'bottom', lineSpacing: String(NAME_LINE) } : {}), zIndex: '45' }, kind === 'title' ? { title: true } : { dim: kind === 'dim' });
    if (kind === 'accent') el.props.color = K(d, c, 'designAccentText');
    return el;
  };

  // The console's made background (#80): white, tinted with its accent, at the shared strength.
  if (c.madeBgs) els.push({ type: 'image', name: BGS_NAME, props: { pos: '0 0', size: '1 1', path: `${c.madeBgs}/\${system.theme}.png`, color: K(d, c, 'designAccent'), opacity: '${designConsoleBgStrength}', zIndex: String(BGS_Z) } });
  // A random game's art behind everything, filling the screen (RetroBat's {random:...} bindings).
  els.push({ type: 'image', name: 'ccs_systemart', props: { pos: '0.5 0.5', origin: '0.5 0.5', minSize: '1 1', path: ['{random:fanart}', '{random:image}'], color: `FFFFFF${l.art ?? '2E'}`, zIndex: '1' } });
  if (l.fade) els.push({ type: 'image', name: 'ccs_fade', props: { pos: '0 0', size: '1 1', path: `${c.art}/fade.png`, zIndex: '2' } });
  if (l.band) els.push(panel(d, c, 'ccs_band', l.band[0], l.band[1], 10));
  if (l.arrows) {
    const arrow = (name: string, pos: string, flip: boolean): DesignEl => ({ type: 'image', name, props: { pos, origin: '0.5 0.5', maxSize: '0.045 0.09', path: `${c.art}/arrow.svg`, color: K(d, c, 'designAccent'), ...(flip ? { flipX: 'true' } : {}), zIndex: '42' }, anim: 'pulse' });
    els.push(arrow('ccs_arrow_left', l.arrows[0], true), arrow('ccs_arrow_right', l.arrows[1], false));
  }

  if (l.grid) {
    // Tiles in the design's colours, logos washed out until selected.
    const { corner, margin } = tileGeometry(d);
    const pad = String(margin + 20);
    els.push(
      { type: 'imagegrid', name: 'imagegrid', props: { autoLayoutSelectedZoom: '1.08', animateSelection: 'true', padding: '0.012 0.012 0.012 0.012', scrollLoop: 'false', scrollbarColor: '00000000', zIndex: '30', ...l.grid } },
      // The selected tile gets a ring and glow in the accent colour over a lightly tinted fill.
      { type: 'gridtile', name: 'default', props: { backgroundImage: `${c.art}/tile.svg`, backgroundCornerSize: `${corner} ${corner}`, backgroundColor: K(d, c, 'designTile'), imageColor: 'FFFFFFFF', padding: `${pad} ${pad} ${pad} ${pad}`, selectionMode: 'full', imageSizeMode: 'maxSize' } },
      { type: 'gridtile', name: 'selected', props: { backgroundImage: `${c.art}/tile-selected.svg`, backgroundCornerSize: `${corner} ${corner}`, backgroundColor: K(d, c, 'designAccent'), imageColor: 'FFFFFFFF', padding: `${pad} ${pad} ${pad} ${pad}` } },
      { type: 'text', name: 'gridtile', props: { visible: 'false', size: '0 0' } },
      { type: 'image', name: 'gridtile.image', props: { color: 'FFFFFFAA' } },
      { type: 'image', name: 'gridtile.image:selected', props: { color: 'FFFFFFFF' } },
    );
  } else {
    els.push({
      type: 'carousel',
      name: 'systemcarousel',
      props: { color: '00000000', logoScale: '1.25', minLogoOpacity: '0.45', zIndex: '40', ...l.carousel },
    });
  }
  const picture = consoleArt(l.console[0], l.console[1]);
  els.push(
    ...logoStyle,
    spot(l.name, 'ccs_systemname', '{system:fullName}', 'title', '0.052'),
    spot(l.maker, 'ccs_systemmaker', '{system:manufacturer} + "  ·  " + {system:releaseYear}', 'dim', rev < 2 ? '0.026' : '0.028'),
    spot(l.count, 'ccs_systemcount', "'' + {system:total} + ' games'", 'accent', rev < 2 ? '0.024' : '0.028'),
    // Where there's no room for it, it is hidden (Layers can bring it back).
    l.noConsole ? { ...picture, props: { ...picture.props, visible: 'false' } } : picture,
    // The design shows the game count itself.
    { type: 'text', name: 'systemInfo', props: { visible: 'false' } },
  );
  return els;
}

const depthOf = (d: Design, c: DesignContext): Depth => c.depth ?? d.depth ?? 'subtle';

/**
 * Elements of a design for one screen, laid out with a system layout (system screen) or a game
 * layout (game list screens); the design's own when not given. `rev` is the placement to use
 * (see LAYOUT_REV): the newest, unless the screen keeps the one it was made with.
 */
export function designElements(d: Design, c: DesignContext, view: string, systemLayoutId = d.system, gameLayoutId?: string | null, rev = layoutRev(view)): DesignEl[] {
  if (view === 'system') {
    const l = systemLayout(systemLayoutId, rev) ?? systemLayout(d.system, rev)!;
    const oneRow = !!l.grid && l.grid.autoLayout?.split(' ')[1] === '1';
    return withMotion(withDepth(systemScreen(d, c, l, rev), depthOf(d, c), 'system', { floor: !!l.floor, oneRow, colours: designVars(d.palette) }), c);
  }
  if (GAME_VIEWS.includes(view)) {
    const gl = gameLayout(gameLayoutId) ?? gameLayout(d.gameLayout) ?? defaultGameLayout(d.game);
    let els = settled(gameScreen(d, c, view, gl.archetype, rev));
    if (gl.mirror && LIST_VIEWS.includes(view)) els = mirrored(els);
    for (const n of LABELS_AND_EXTRAS) els.push({ type: n === 'md_lastplayed' ? 'datetime' : 'text', name: n, props: { visible: 'false' } });
    return withMotion(withDepth(els, depthOf(d, c), 'game', { colours: designVars(d.palette) }), c);
  }
  return [];
}

/** Game list screens a design styles: the three list styles, and RetroBat's grid and carousel of games. */
export const LIST_VIEWS = ['basic', 'detailed', 'video'];
export const GAME_VIEWS = [...LIST_VIEWS, 'grid', 'gamecarousel'];

/** Animations that turn things, which would straighten a part the layout set at an angle. */
const TURNING = new Set(['swing-in', 'tilt-in', 'sway', 'swing', 'spin', 'twirl-in', 'roll-in', 'wiggle-hello', 'drop-sway', 'slide-spin']);
const settled = (els: DesignEl[]): DesignEl[] => els.map((e) => (e.props.rotation && e.anim && TURNING.has(e.anim) ? { ...e, anim: 'pop' } : e));

/** The game layout a design comes with. */
export const designGameLayout = (d: Design): string => (gameLayout(d.gameLayout) ?? defaultGameLayout(d.game)).id;

/** The theme's motion feel on every animation that doesn't have its own size and speed. */
function withMotion(els: DesignEl[], c: DesignContext): DesignEl[] {
  const m = c.motion;
  if (!m || (m.amount === 1 && m.speed === 1)) return els;
  return els.map((e) => {
    if (!e.anim || e.animAmount !== undefined || e.anim === PARALLAX_ANIM) return e;
    const preset = ANIMATIONS.find((a) => a.id === e.anim);
    return { ...e, animAmount: preset?.amount ? m.amount : 1, animSpeed: m.speed };
  });
}

const NO_MIRROR = new Set(['help']);
const r3 = (n: number) => String(Math.round(n * 1000) / 1000);

/** A screen flipped left to right: each element keeps its anchor, right-aligned text turns left. */
function mirrored(els: DesignEl[]): DesignEl[] {
  return els.map((e) => {
    const pos = e.props.pos;
    if (NO_MIRROR.has(e.name) || e.keepSide || typeof pos !== 'string') return e;
    const p = { ...e.props };
    const [x, y] = pos.split(' ').map(Number);
    const [ox, oy] = String(p.origin ?? '0 0').split(' ').map(Number);
    const w = Number(String(p.size ?? p.maxSize ?? '0 0').split(' ')[0]) || 0;
    if (e.group) {
      // Parts of a group (label, then value) move with it and stay in reading order.
      const [gx, gw] = e.group;
      p.pos = `${r3(1 - gx - gw + (x - gx))} ${y}`;
      return { ...e, props: p };
    }
    if (w) {
      const left = x - ox * w;
      p.pos = `${r3(1 - left - w + ox * w)} ${y}`;
    } else {
      p.pos = `${r3(1 - x)} ${y}`;
      if (p.origin) p.origin = `${r3(1 - ox)} ${oy}`;
    }
    if (p.alignment === 'right') p.alignment = 'left';
    if (e.name === 'ccs_fade' || e.flipArt) p.flipX = 'true';
    return { ...e, props: p };
  });
}

/**
 * The selected logo's zoom at another depth. Layouts have their own zoom (a dock's logos grow a
 * lot more than a carousel's), so depth scales it rather than replacing it.
 */
export function depthLogoScale(now: number, from: Depth, to: Depth): string {
  const v = (now / depthLevel(from).logoScale) * depthLevel(to).logoScale;
  return String(Math.round(Math.max(1, v) * 100) / 100);
}

const TEXT_TYPES = new Set(['text', 'textlist']);
const r2 = (n: number) => String(Math.round(n * 100) / 100);
const r4 = (n: number) => String(Math.round(n * 10000) / 10000);

/**
 * Depth on everything RetroBat can draw it on: shadows under art, text and panels, the selected
 * logo's lift, reflections on a shelf or floor, the selected tile's lift, and layers moving at
 * different distances (the background's slow zoom, decorations drifting).
 */
/**
 * Whether a panel colour (RRGGBB[AA], or a ${design...} variable) can take a shadow: at least
 * half solid, or on a dark design, where the shadow showing through only deepens the panel.
 */
function solid(colour: string | string[] | undefined, colours: Record<string, string> = {}): boolean {
  const c = typeof colour === 'string' ? (colour.match(/^\$\{(\w+)\}$/) ? (colours[colour.slice(2, -1)] ?? '') : colour) : '';
  if (!/^[0-9a-fA-F]{8}$/.test(c) || parseInt(c.slice(6), 16) >= 0x80) return true;
  const bg = colours.designBackground ?? '000000';
  const ch = (i: number) => parseInt(bg.slice(i, i + 2), 16) || 0;
  return 0.299 * ch(0) + 0.587 * ch(2) + 0.114 * ch(4) < 128;
}

function withDepth(els: DesignEl[], depth: Depth, kind: 'system' | 'game', o: { floor?: boolean; oneRow?: boolean; colours?: Record<string, string> } = {}): DesignEl[] {
  const lv = depthLevel(depth);
  const ts = lv.textShadow;
  const ps = lv.panelShadow;
  const out: DesignEl[] = [];
  for (const e0 of els) {
    let e = e0;
    const hidden = e.props.visible === 'false';
    if (lv.shadow && e.type === 'image' && SHADOWED[kind].includes(e.name) && Object.keys(e.props).length > 1) e = { ...e, blocks: [...(e.blocks ?? []), shadowXml(lv.shadow)] };
    if (e.type === 'carousel' || e.type === 'gamecarousel') e = { ...e, props: { ...e.props, logoScale: depthLogoScale(Number(e.props.logoScale ?? 1.25), 'subtle', depth) } };
    if (lv.parallax && e.name === PARALLAX[kind] && !e.anim) e = { ...e, anim: PARALLAX_ANIM };
    if (lv.parallax && e.name === 'ccs_deco') e = { ...e, anim: DRIFT_ANIM };
    // Text shadows: titles on Subtle, all text on Strong; text that glows keeps its glow.
    if (ts && !hidden && !e.noShadow && TEXT_TYPES.has(e.type) && !e.props.glowColor && (ts.on === 'all' || TITLES.includes(e.name))) e = { ...e, props: { ...e.props, ...textFxProps({ kind: 'shadow', color: '000000', size: ts.size, strength: ts.strength, dx: ts.offset, dy: ts.offset }, false) } };
    // Reflections: logos on a shelf or floor, and tiles in a single row.
    if (lv.reflect && kind === 'system' && o.floor && e.type === 'image' && e.name === 'logo') e = { ...e, props: { ...e.props, reflexion: `${lv.reflect} 0` } };
    if (lv.reflect && kind === 'system' && o.oneRow && e.type === 'gridtile') e = { ...e, props: { ...e.props, reflexion: `${r2(lv.reflect * 0.8)} 0` } };
    if (lv.lift !== 1 && e.type === 'imagegrid') e = { ...e, props: { ...e.props, autoLayoutSelectedZoom: r2(Number(e.props.autoLayoutSelectedZoom ?? 1.06) * lv.lift) } };
    // Panels float on a soft shadow (kept on screen, so one along an edge just doesn't show there).
    // Only mostly solid ones: through a see-through panel the whole shadow would show, greying it (#45).
    if (ps && e.type === 'ninepatch' && e.name.startsWith('ccs_') && typeof e.props.pos === 'string' && typeof e.props.size === 'string' && solid(e.props.color, o.colours)) {
      const [x, y] = e.props.pos.split(' ').map(Number);
      const [w, h] = e.props.size.split(' ').map(Number);
      const sx = x + ps.dx;
      const sy = y + ps.dy;
      out.push({
        type: 'ninepatch',
        name: `${e.name}_shadow`,
        props: { ...e.props, pos: `${r4(sx)} ${r4(sy)}`, size: `${r4(Math.min(w, 1 - sx))} ${r4(Math.min(h, 1 - sy))}`, color: `000000${ps.alpha}`, zIndex: r2(Number(e.props.zIndex ?? 5) - 0.5) },
      });
    }
    out.push(e);
  }
  return out;
}

/** Markup lines (two-space indented, inside a <view>) for elements, with their animations. */
export function elementsMarkup(els: DesignEl[], extraNames: Set<string>, view: string): string[] {
  const lines: string[] = [];
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  for (const e of els) {
    const extra = extraNames.has(e.name) ? ' extra="true"' : '';
    lines.push(`  <${e.type} name="${e.name}"${extra}>`);
    for (const [k, v] of Object.entries(e.props)) for (const one of Array.isArray(v) ? v : [v]) lines.push(`    <${k}>${esc(one)}</${k}>`);
    for (const b of e.blocks ?? []) for (const l of b.split('\n')) lines.push(`    ${l}`);
    const preset = e.anim ? ANIMATIONS.find((a: AnimPreset) => a.id === e.anim) : undefined;
    if (preset) {
      const pos = String(e.props.pos ?? '0 0').split(' ').map(Number) as [number, number];
      for (const l of storyboardXml(preset, pos, e.animAmount ?? 1, e.animSpeed ?? 1, screenOf(view)).split('\n')) lines.push(`    ${l}`);
    } else if (extra && screenOf(view) === 'list' && Object.values(e.props).some((v) => (Array.isArray(v) ? v : [v]).some(usesGameData))) {
      // RetroBat's video list only updates game data on extras with an activate storyboard.
      for (const l of refreshXml().split('\n')) lines.push(`    ${l}`);
    }
    lines.push(`  </${e.type}>`);
  }
  return lines;
}

/** Names in a design that are the design's own (not RetroBat's), so they get extra="true". */
/**
 * RetroBat's own clock, placed where the design wants it. It is one clock for every screen (the
 * "screen" view), and RetroBat's "Show clock" setting turns it on and off; its 12 or 24 hours come
 * from the ClockMode12 setting. RetroBat only styles its clock from a <text name="clock"> there:
 * a <clock> would be a second clock, with RetroBat's own still at the bottom right (#58).
 */
export function designClock(d: Design, c: DesignContext): DesignEl {
  return { type: 'text', name: 'clock', props: { pos: '0.97 0.035', origin: '1 0', size: '0.3 0.05', alignment: 'right', color: K(d, c, 'designDimText'), ...(c.font ? { fontPath: c.font } : {}), fontSize: '0.032' } };
}

export function isDesignExtra(name: string): boolean {
  return name.startsWith('ccs_');
}
