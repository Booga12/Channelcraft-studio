// Layout presets rearrange the elements RetroBat itself draws on a screen (game list, game
// picture, description, carousel...). A preset is written as its own <view> block at the end of
// theme.xml, marked with a comment, so it overrides the theme without touching its other files
// and can be swapped for another preset later.

import { attr, elements, keepBreaks, patchInsertChild, patchReplaceSpan, patchSetText, textOf, type XElement, type XNode } from '../xml/cst';
import { DESIGNS, designClock, designElements, designGameLayout, designVars, elementsMarkup, isDesignExtra, layoutRev, type Design, type DesignContext, type DesignEl, type DesignVar, type Palette6 } from './designs';
import type { Change } from './edits';
import { consoleLine, consoleOf, scopeOf, sharedIn } from './consoles';
import { shapeOf } from './shapes';
import { DEPTH_VAR, MOTION_VAR, SCREEN_FX_VAR, type Depth } from './depth';
import { MOVING_VAR } from './movingBg';
import { EXTRAS_VAR } from './designExtras';
import { LOGOS_VAR } from './logoMaker';
import { BGS_VAR } from './bgMaker';
import type { ThemeFile, ThemeProject } from './project';
import type { Resolution, ResolvedElement } from './resolver';
import { SYSTEM_LAYOUTS, systemLayout, type SystemLayout } from './systemLayouts';
import { GAME_LAYOUTS, gameLayout, type GameLayout } from './gameLayouts';
import { presetOf, screenOf, tuningOf } from './animations';
import { TILE_STYLES, tileStyleOfPath, tileStyleProps } from './tiles';
import { COVER_EL, VIDEO_EL } from './featured';
import { canNote, dedent, isKeptNote, isSettingPart, redrawn, withFont, type Sizes } from './redraw';

type Props = Record<string, string>;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  role: 'list' | 'art' | 'text' | 'logo' | 'carousel' | 'info';
}

export interface LayoutPreset {
  id: string;
  label: string;
  description: string;
  kind: 'game' | 'system';
  /** Mini picture of the layout, in screen fractions. */
  diagram: Rect[];
  elements: Record<string, Props>;
  /** Shared artwork (SVG) the preset needs, written to _inc/ccs/common/. */
  assets?: Record<string, string>;
}

export interface Palette {
  id: string;
  label: string;
  colors: Record<string, string>;
  /** The heading it's listed under in the Presets panel. */
  group: PaletteGroup;
}

export type PaletteGroup = 'dark' | 'bold' | 'light';

/** Headings of the palette list, in order. */
export const PALETTE_GROUPS: { id: PaletteGroup; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'bold', label: 'Bold' },
  { id: 'light', label: 'Light' },
];

/** Element types RetroBat uses for its own elements. */
export const NATIVE_TYPES: Record<string, string> = {
  gamelist: 'textlist',
  logo: 'image',
  logoText: 'text',
  md_image: 'image',
  md_thumbnail: 'image',
  md_marquee: 'image',
  md_video: 'video',
  md_description: 'text',
  md_rating: 'rating',
  md_releasedate: 'datetime',
  md_lastplayed: 'datetime',
  md_developer: 'text',
  md_publisher: 'text',
  md_genre: 'text',
  md_players: 'text',
  md_playcount: 'text',
  md_name: 'text',
  md_lbl_genre: 'text',
  md_lbl_developer: 'text',
  md_lbl_players: 'text',
  systemcarousel: 'carousel',
  systemInfo: 'text',
  imagegrid: 'imagegrid',
  default: 'gridtile',
  selected: 'gridtile',
  gridtile: 'text',
  'gridtile.image': 'image',
  'gridtile.image:selected': 'image',
};

const DETAIL_FIELDS = ['developer', 'publisher', 'genre', 'players', 'lastplayed', 'playcount'];
/** Labels and secondary fields that the presets tidy away; each can be shown again in Layers. */
const TIDY: Record<string, Props> = Object.fromEntries([...DETAIL_FIELDS.map((f) => `md_${f}`), ...[...DETAIL_FIELDS, 'rating', 'releasedate'].map((f) => `md_lbl_${f}`)].map((n) => [n, { visible: 'false' }]));

const HIDE = { visible: 'false' };

function art(pos: string, max: string): Props {
  return { pos, origin: '0.5 0.5', maxSize: max, visible: 'true' };
}

const CLASSIC: Record<string, Props> = {
  logo: { pos: '0.04 0.045', origin: '0 0', maxSize: '0.32 0.09' },
  gamelist: { pos: '0.52 0.13', size: '0.45 0.78' },
  md_image: art('0.26 0.38', '0.42 0.42'),
  md_video: art('0.26 0.38', '0.42 0.42'),
  md_marquee: HIDE,
  md_rating: { pos: '0.04 0.64', size: '0 0.034', visible: 'true' },
  md_releasedate: { pos: '0.2 0.64', fontSize: '0.026', visible: 'true' },
  md_description: { pos: '0.04 0.7', size: '0.44 0.22', fontSize: '0.022', visible: 'true' },
  ...TIDY,
};

/** Mirrors a layout left-right, keeping each element's anchor. */
function mirror(layout: Record<string, Props>): Record<string, Props> {
  const out: Record<string, Props> = {};
  for (const [name, props] of Object.entries(layout)) {
    const p = { ...props };
    if (p.pos) {
      const [x, y] = p.pos.split(' ').map(Number);
      const [ox] = (p.origin ?? '0 0').split(' ').map(Number);
      const w = Number((p.size ?? p.maxSize ?? '0.17 0').split(' ')[0]) || 0.17;
      const left = x - ox * w;
      const nx = 1 - (left + w) + ox * w;
      p.pos = `${round(nx)} ${y}`;
    }
    out[name] = p;
  }
  return out;
}

function round(n: number) {
  return String(Math.round(n * 1000) / 1000);
}

/** White rounded tile, tinted by each grid tile's background colour. */
export const TILE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect x="1" y="1" width="94" height="94" rx="22" fill="#ffffff"/></svg>\n';

/** RetroBat's own game parts, which a layout moves on themes without a design. */
const PLAIN_PARTS = ['logo', 'gamelist', 'md_image', 'md_marquee', 'md_rating', 'md_releasedate', 'md_description', 'md_genre', 'md_developer', 'md_players', 'md_lbl_genre', 'md_lbl_developer', 'md_lbl_players'];
const PLACEMENT = ['pos', 'size', 'maxSize', 'origin', 'alignment', 'fontSize'];

/** Hand-made placements for themes without a design (RetroBat's own parts only). */
const PLAIN: Record<string, Record<string, Props>> = {
  classic: CLASSIC,
  mirrored: mirror(CLASSIC),
  bigpicture: {
    logo: { pos: '0.04 0.04', origin: '0 0', maxSize: '0.25 0.08' },
    md_image: art('0.5 0.33', '0.7 0.44'),
    md_video: art('0.5 0.33', '0.7 0.44'),
    md_marquee: HIDE,
    gamelist: { pos: '0.04 0.6', size: '0.44 0.34' },
    md_rating: { pos: '0.52 0.6', size: '0 0.034', visible: 'true' },
    md_releasedate: { pos: '0.68 0.6', fontSize: '0.026', visible: 'true' },
    md_description: { pos: '0.52 0.66', size: '0.44 0.26', fontSize: '0.022', visible: 'true' },
    ...TIDY,
  },
  videofocus: {
    logo: { pos: '0.04 0.04', origin: '0 0', maxSize: '0.25 0.08' },
    md_image: art('0.34 0.43', '0.6 0.56'),
    md_video: art('0.34 0.43', '0.6 0.56'),
    md_marquee: HIDE,
    gamelist: { pos: '0.68 0.12', size: '0.29 0.8', fontSize: '0.028' },
    md_rating: { pos: '0.04 0.74', size: '0 0.032', visible: 'true' },
    md_releasedate: { pos: '0.2 0.74', fontSize: '0.024', visible: 'true' },
    md_description: { pos: '0.04 0.8', size: '0.6 0.13', fontSize: '0.022', visible: 'true' },
    ...TIDY,
  },
  listonly: {
    logo: { pos: '0.5 0.05', origin: '0.5 0', maxSize: '0.3 0.09' },
    gamelist: { pos: '0.2 0.16', size: '0.6 0.74', alignment: 'center' },
    md_image: HIDE,
    md_video: HIDE,
    md_marquee: HIDE,
    md_rating: HIDE,
    md_releasedate: HIDE,
    md_description: HIDE,
    ...TIDY,
  },
};

export const LAYOUTS: LayoutPreset[] = [
  ...GAME_LAYOUTS.map(gamePreset),
  ...SYSTEM_LAYOUTS.map(systemPreset),
];


/** A game layout as a plain preset: hand-made, or RetroBat's own parts placed as the design version places them. */
function gamePreset(l: GameLayout): LayoutPreset {
  let placed = PLAIN[l.id];
  if (!placed) {
    const els = designElements(DESIGNS[0], { art: '.', font: null, titleFont: null, logos: null, consoles: null }, 'detailed', undefined, l.id);
    placed = {};
    for (const e of els) {
      if (!PLAIN_PARTS.includes(e.name)) continue;
      const props: Props = {};
      for (const k of PLACEMENT) if (typeof e.props[k] === 'string') props[k] = e.props[k] as string;
      // RetroBat's game list has no visible property; everything else is shown, unless the layout leaves it out.
      placed[e.name] = e.props.visible === 'false' ? { ...HIDE } : e.name === 'gamelist' ? props : { ...props, visible: 'true' };
    }
    // A design's cover can stand in for the screenshot; a plain theme has only the one picture.
    const cover = els.find((e) => e.name === 'ccs_boxart');
    if (placed.md_image?.visible === 'false' && cover) placed.md_image = art(String(cover.props.pos), String(cover.props.maxSize));
    if (placed.md_image) placed.md_video = { ...placed.md_image };
    for (const [n, v] of Object.entries(TIDY)) if (!placed[n]) placed[n] = v;
  }
  return { id: l.id, label: l.label, description: l.description, kind: 'game', diagram: l.diagram, elements: placed };
}

/** A plain system layout preset: moves RetroBat's carousel (or grid) and info line, nothing else. */
function systemPreset(l: SystemLayout): LayoutPreset {
  const [infoPos, infoSize, infoAlign] = l.info;
  const systemInfo = { pos: infoPos, size: infoSize, alignment: infoAlign, visible: 'true' };
  return {
    id: l.id,
    label: l.label,
    description: l.description,
    kind: 'system',
    diagram: l.diagram,
    elements: l.grid ? { ...gridElements(l.grid), systemInfo } : { systemcarousel: { ...l.carousel! }, systemInfo },
    assets: l.grid ? { 'tile.svg': TILE_SVG } : undefined,
  };
}

/**
 * Elements for a system grid in the way RetroBat themes write it: an imagegrid, tile styles
 * for normal and selected tiles, logo colours, and the info line.
 */
function gridElements(gridProps: Props): Record<string, Props> {
  return {
    imagegrid: { padding: '0.012 0.012 0.012 0.012', ...gridProps, autoLayoutSelectedZoom: gridProps.autoLayoutSelectedZoom ?? '1.06', animateSelection: 'true', scrollLoop: 'false', scrollbarColor: '00000000', zIndex: '30' },
    default: { backgroundImage: './_inc/ccs/common/tile.svg', backgroundCornerSize: '22 22', backgroundColor: 'FFFFFF22', imageColor: 'FFFFFFFF', padding: '24 24 24 24', selectionMode: 'full', imageSizeMode: 'maxSize' },
    selected: { backgroundImage: './_inc/ccs/common/tile.svg', backgroundCornerSize: '22 22', backgroundColor: 'FFFFFFF2', imageColor: 'FFFFFFFF', padding: '24 24 24 24' },
    gridtile: { visible: 'false', size: '0 0' },
    'gridtile.image': { color: 'FFFFFFAA' },
    'gridtile.image:selected': { color: 'FFFFFFFF' },
  };
}

export const PALETTES: Palette[] = [
  { id: 'midnight', label: 'Midnight', colors: { bgColor: '15171CFF', panelColor: 'FFFFFF14', textColor: 'F2F4F8FF', dimTextColor: 'A0A7B4FF', accentColor: '4C8DFFFF', selectedTextColor: 'FFFFFFFF' }, group: 'dark' },
  { id: 'daylight', label: 'Daylight', colors: { bgColor: 'EEF1F5FF', panelColor: '0B1F4414', textColor: '1A1D23FF', dimTextColor: '5B6270FF', accentColor: '2563EBFF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  { id: 'neon', label: 'Neon', colors: { bgColor: '0B0614FF', panelColor: 'FF2BD61A', textColor: 'F6F0FFFF', dimTextColor: 'B79CE8FF', accentColor: 'FF2BD6FF', selectedTextColor: 'FFFFFFFF' }, group: 'bold' },
  { id: 'retro', label: 'Retro red', colors: { bgColor: '1B0E0EFF', panelColor: 'FFFFFF12', textColor: 'FFF3E8FF', dimTextColor: 'D4B5A3FF', accentColor: 'E2382EFF', selectedTextColor: 'FFFFFFFF' }, group: 'bold' },
  { id: 'forest', label: 'Forest', colors: { bgColor: '0F1A14FF', panelColor: 'FFFFFF12', textColor: 'EAF5ECFF', dimTextColor: 'A3BFA9FF', accentColor: '3FB56BFF', selectedTextColor: 'FFFFFFFF' }, group: 'dark' },
  { id: 'pocket', label: 'Pocket green', colors: { bgColor: '0F380FFF', panelColor: '9BBC0F22', textColor: '9BBC0FFF', dimTextColor: '8BAC0FFF', accentColor: '306230FF', selectedTextColor: 'E0F8D0FF' }, group: 'bold' },
  // Professional
  { id: 'navy', label: 'Navy office', colors: { bgColor: '0E1A2BFF', panelColor: 'FFFFFF12', textColor: 'F3F6FAFF', dimTextColor: '9FB0C6FF', accentColor: '3D8BFFFF', selectedTextColor: 'FFFFFFFF' }, group: 'dark' },
  { id: 'paper', label: 'Paper', colors: { bgColor: 'F4EEE4FF', panelColor: 'FFFFFFB3', textColor: '1E1A16FF', dimTextColor: '6B5F52FF', accentColor: 'C0392BFF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  { id: 'gold', label: 'Black and gold', colors: { bgColor: '080706FF', panelColor: 'D4AF3714', textColor: 'F6EBD2FF', dimTextColor: 'B9A57DFF', accentColor: 'D4AF37FF', selectedTextColor: '080706FF' }, group: 'dark' },
  // Gaming
  { id: 'esports', label: 'Esports red', colors: { bgColor: '0A0C10FF', panelColor: 'FFFFFF12', textColor: 'F4F6F8FF', dimTextColor: '98A2B3FF', accentColor: 'FF3B4EFF', selectedTextColor: 'FFFFFFFF' }, group: 'bold' },
  { id: 'lava', label: 'Lava', colors: { bgColor: '120405FF', panelColor: 'FF6A0018', textColor: 'FFF1E6FF', dimTextColor: 'D9A38CFF', accentColor: 'FF6A00FF', selectedTextColor: '120405FF' }, group: 'bold' },
  // Cute
  { id: 'bubblegum', label: 'Bubblegum', colors: { bgColor: 'FFE3F1FF', panelColor: 'FFFFFFE6', textColor: '4A1838FF', dimTextColor: '9A5A80FF', accentColor: 'FF3D9AFF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  { id: 'lavender', label: 'Lavender', colors: { bgColor: 'F6F0FFFF', panelColor: 'FFFFFFE8', textColor: '3D2C5EFF', dimTextColor: '8C7BAEFF', accentColor: 'A66CFFFF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  { id: 'sakura', label: 'Sakura', colors: { bgColor: 'FFF4F7FF', panelColor: 'FFFFFFDD', textColor: '4A2731FF', dimTextColor: '9B6B78FF', accentColor: 'E8507AFF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  // Tech
  { id: 'terminal', label: 'Terminal green', colors: { bgColor: '020604FF', panelColor: '00FF6614', textColor: 'B8FFCFFF', dimTextColor: '4FAF72FF', accentColor: '00FF66FF', selectedTextColor: '020604FF' }, group: 'bold' },
  { id: 'hologram', label: 'Hologram', colors: { bgColor: '030A14FF', panelColor: '00E5FF14', textColor: 'E6FCFFFF', dimTextColor: '7FB8C8FF', accentColor: '00E5FFFF', selectedTextColor: '030A14FF' }, group: 'bold' },
  // Anime
  { id: 'shonen', label: 'Shonen orange', colors: { bgColor: '1A0B00FF', panelColor: 'FFFFFF14', textColor: 'FFF6ECFF', dimTextColor: 'E7B98FFF', accentColor: 'FF8A00FF', selectedTextColor: '1A0B00FF' }, group: 'bold' },
  { id: 'starry', label: 'Starry night', colors: { bgColor: '070B24FF', panelColor: 'FFFFFF14', textColor: 'F1F3FFFF', dimTextColor: 'A3A8D9FF', accentColor: 'FFD66BFF', selectedTextColor: '070B24FF' }, group: 'dark' },
  // Moods
  { id: 'vaporwave', label: 'Vaporwave', colors: { bgColor: '1B0A33FF', panelColor: 'FFFFFF14', textColor: 'FFF0FBFF', dimTextColor: 'E5A8E0FF', accentColor: 'FF4FD8FF', selectedTextColor: '1B0A33FF' }, group: 'bold' },
  { id: 'cabin', label: 'Cozy cabin', colors: { bgColor: '3A2416FF', panelColor: '1A0E0799', textColor: 'FFF3E2FF', dimTextColor: 'D9BC9CFF', accentColor: 'FFB45CFF', selectedTextColor: '2A1709FF' }, group: 'dark' },
  { id: 'haunted', label: 'Haunted', colors: { bgColor: '07070AFF', panelColor: 'FFFFFF10', textColor: 'EDE7E3FF', dimTextColor: '9C8F8AFF', accentColor: 'C1121FFF', selectedTextColor: 'FFFFFFFF' }, group: 'dark' },
  { id: 'comic', label: 'Comic yellow', colors: { bgColor: 'FFE14DFF', panelColor: 'FFFFFFF0', textColor: '111111FF', dimTextColor: '3A3A3AFF', accentColor: 'E62429FF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  // More (#50)
  { id: 'highcontrast', label: 'High contrast', colors: { bgColor: '000000FF', panelColor: 'FFFFFF1A', textColor: 'FFFFFFFF', dimTextColor: 'D6D6D6FF', accentColor: 'FFE600FF', selectedTextColor: '000000FF' }, group: 'dark' },
  { id: 'monochrome', label: 'Monochrome', colors: { bgColor: '121212FF', panelColor: 'FFFFFF14', textColor: 'F2F2F2FF', dimTextColor: 'A6A6A6FF', accentColor: 'E0E0E0FF', selectedTextColor: '121212FF' }, group: 'dark' },
  { id: 'coralsea', label: 'Coral sea', colors: { bgColor: '0A3346FF', panelColor: 'FFFFFF14', textColor: 'C8F7F3FF', dimTextColor: '7FBCC2FF', accentColor: 'FF7F7AFF', selectedTextColor: '0A2433FF' }, group: 'bold' },
  { id: 'mint', label: 'Mint', colors: { bgColor: 'EAF8F1FF', panelColor: 'FFFFFFCC', textColor: '10392AFF', dimTextColor: '4D7666FF', accentColor: '0B7A57FF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
  { id: 'sand', label: 'Desert sand', colors: { bgColor: 'E6D2AEFF', panelColor: 'FFF8EC99', textColor: '3A2513FF', dimTextColor: '75583CFF', accentColor: '117A77FF', selectedTextColor: '0A1F1EFF' }, group: 'light' },
  { id: 'camo', label: 'Camo', colors: { bgColor: '2A2F1FFF', panelColor: 'FFFFFF12', textColor: 'D9D0A8FF', dimTextColor: '9C9676FF', accentColor: 'D6B159FF', selectedTextColor: '1E2216FF' }, group: 'dark' },
  { id: 'cobalt', label: 'Cobalt', colors: { bgColor: '0047ABFF', panelColor: 'FFFFFF1A', textColor: 'FFFFFFFF', dimTextColor: 'C2D5F2FF', accentColor: 'FF8A1FFF', selectedTextColor: '1B1206FF' }, group: 'bold' },
  { id: 'rosegold', label: 'Rose gold', colors: { bgColor: '2A1B1BFF', panelColor: 'FFFFFF12', textColor: 'FBEAEAFF', dimTextColor: 'C8A4A4FF', accentColor: 'F2B6B2FF', selectedTextColor: '2A1B1BFF' }, group: 'dark' },
  { id: 'peach', label: 'Peach', colors: { bgColor: 'FFE4CFFF', panelColor: 'FFFFFFCC', textColor: '3D2015FF', dimTextColor: '885844FF', accentColor: 'BF5C14FF', selectedTextColor: '2B1408FF' }, group: 'light' },
  { id: 'consolegray', label: 'Console gray', colors: { bgColor: 'C8CBD0FF', panelColor: 'FFFFFF66', textColor: '1C1F24FF', dimTextColor: '4B515AFF', accentColor: '0A7373FF', selectedTextColor: 'FFFFFFFF' }, group: 'light' },
];

export function layoutsFor(view: string): LayoutPreset[] {
  // The grid and game carousel screens are styled by the design itself, with no layouts of their own.
  const kind = view === 'system' ? 'system' : ['menu', 'screen', 'splash', 'grid', 'gamecarousel'].includes(view) ? null : 'game';
  return LAYOUTS.filter((l) => l.kind === kind);
}

/** Mixes two RRGGBB(AA) colours; t = 0 gives a, 1 gives b. Returns RRGGBB. */
export function mix(a: string, b: string, t: number): string {
  const ch = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16) || 0;
  return [0, 2, 4].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** A palette as the seven colours designs are drawn with. */
export function paletteColours(palette: Palette): Palette6 {
  const c = palette.colors;
  const bg = c.bgColor ?? '101014FF';
  const accent = c.accentColor ?? 'FFFFFFFF';
  return {
    bg,
    // The second background colour: a little towards the accent, for gradients and floors.
    bg2: `${mix(bg, accent, 0.14)}FF`,
    surface: c.panelColor ?? 'FFFFFF14',
    text: c.textColor ?? 'FFFFFFFF',
    dim: c.dimTextColor ?? 'AAAAAAFF',
    accent,
    accentText: c.selectedTextColor ?? 'FFFFFFFF',
  };
}

/** The design colours (designAccent...) a palette sets in themes made from a design. */
export function paletteDesignVars(palette: Palette): Record<DesignVar, string> {
  return designVars(paletteColours(palette));
}

/** A design theme's colours read back from its variables, to redraw its artwork in them. */
export function coloursFromVars(get: (name: DesignVar) => string | undefined): Palette6 | null {
  const v = (n: DesignVar) => get(n)?.trim();
  const bg = v('designBackground');
  const accent = v('designAccent');
  if (!bg || !accent) return null;
  return { bg, bg2: v('designBackground2') ?? bg, surface: v('designPanel') ?? 'FFFFFF14', text: v('designText') ?? 'FFFFFFFF', dim: v('designDimText') ?? 'AAAAAAFF', accent, accentText: v('designSelectedText') ?? 'FFFFFFFF' };
}

/** Which colours of a palette this theme has variables for (a design theme's count as all). */
export function paletteCoverage(palette: Palette, res: Resolution): number {
  const own = Object.keys(palette.colors).filter((n) => res.vars.has(n)).length;
  return res.vars.has('designAccent') ? Math.max(own, Object.keys(palette.colors).length) : own;
}

const MARK = (view: string) => `ChannelCraft layout preset (${view})`;

/** The preset id last applied to a view, read back from its marker comment. */
export function appliedLayout(project: ThemeProject, view: string): string | null {
  return markerText(project, view)?.match(/\[([\w-]+)\]/)?.[1] ?? null;
}

/**
 * The system layout in use on the system screen, if ChannelCraft wrote it: a plain layout preset,
 * or the layout of a design (the one chosen with it, or the design's own).
 */
export function appliedSystemLayout(project: ThemeProject): string | null {
  const text = markerText(project, 'system');
  if (!text) return null;
  const chosen = text.match(/\[layout:([\w-]+)\]/)?.[1];
  if (chosen) return chosen;
  const id = text.match(/\[([\w-]+)\]/)?.[1] ?? null;
  if (id?.startsWith('design-')) return DESIGNS.find((d) => `design-${d.id}` === id)?.system ?? null;
  return id;
}

/** The game layout in use on a game list screen: chosen with a design, the design's own, or a plain one. */
export function appliedGameLayout(project: ThemeProject, view: string): string | null {
  const text = markerText(project, view);
  if (!text) return null;
  const chosen = text.match(/\[game:([\w-]+)\]/)?.[1];
  if (chosen) return chosen;
  const id = text.match(/\[([\w-]+)\]/)?.[1] ?? null;
  if (id?.startsWith('design-')) {
    const d = DESIGNS.find((x) => `design-${x.id}` === id);
    return d ? designGameLayout(d) : null;
  }
  return gameLayout(id) ? id : null;
}

/** The placement a screen's layout was drawn with (see LAYOUT_REV); 1 for themes made before it was noted. */
export function appliedRev(project: ThemeProject, view: string): number {
  return Number(markerText(project, view)?.match(/\[rev:(\d+)\]/)?.[1] ?? 1);
}

/** The design on a screen, if one was applied there. */
export function appliedDesign(project: ThemeProject, view: string): Design | null {
  const id = appliedLayout(project, view);
  return id?.startsWith('design-') ? (DESIGNS.find((d) => `design-${d.id}` === id) ?? null) : null;
}

function markerText(project: ThemeProject, view: string): string | null {
  const entry = project.entry;
  if (!entry?.doc.root) return null;
  for (const n of entry.doc.root.children) {
    if (n.kind !== 'comment') continue;
    const text = entry.src.slice(n.start, n.end);
    if (text.includes(MARK(view))) return text;
  }
  return null;
}

/** Changes that write `preset` for each view, replacing an earlier ChannelCraft preset block. */
export function layoutChanges(project: ThemeProject, res: Resolution, preset: LayoutPreset, views: string[], keepMine = true, opened?: OpenedTheme | null): Change[] {
  const changes: Change[] = [];
  for (const view of views) {
    const resolved = res.views.get(view);
    const body: string[] = [];
    const mine = keepMine ? (changedSince(project, view, preset) ?? sinceOpened(opened, res, view, preset.elements)) : null;
    for (const [name, preset_] of Object.entries(preset.elements)) {
      // Where you put it, what you wrote and whether it shows, since the last layout (#88).
      const props = withYours(preset_, mine?.parts.get(name)) as Props;
      if (name === 'md_video' && view !== 'video') continue;
      const type = resolved?.elements.get(name)?.type ?? NATIVE_TYPES[name] ?? 'text';
      // Secondary fields are only tidied away if the theme actually shows them. A label goes
      // with its value: RetroBat draws its labels even when a theme doesn't mention them.
      const label = name.startsWith('md_lbl_') && resolved?.elements.has(name.replace('lbl_', ''));
      if (TIDY[name] && !resolved?.elements.has(name) && !label) continue;
      body.push(`  <${type} name="${name}">`);
      for (const [k, v] of Object.entries(props)) body.push(`    <${k}>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</${k}>`);
      for (const line of mine?.lines.get(name) ?? []) body.push(`    ${line}`);
      body.push(`  </${type}>`);
    }
    body.push(...(mine?.added ?? []));
    changes.push(blockChange(project, res, view, `${preset.label} [${preset.id}]`, body));
  }
  return changes;
}

/** What you changed on one part: where it is (all of it together), what it says, and whether it shows. */
interface YourPart {
  place?: Record<string, string>;
  other: Record<string, string>;
}

interface YourChanges {
  parts: Map<string, YourPart>;
  /** Lines for one console, by part. */
  lines: Map<string, string[]>;
  /** Markup of parts you added in the block. */
  added: string[];
}

/** `props` with what you changed on that part. */
function withYours(props: DesignEl['props'], yours: YourPart | undefined): DesignEl['props'] {
  if (!yours) return props;
  const rest = yours.place ? Object.fromEntries(Object.entries(props).filter(([k]) => !PLACE_KEYS.includes(k))) : props;
  return { ...rest, ...yours.place, ...yours.other };
}

/**
 * Lines that keep a part where one console has it (#89) when its shared place changes from `was`
 * to `next`: a console with a place of its own has only the lines that were changed there, and the
 * size or anchor that went with them came from the old shared place.
 */
function restOfPlace(own: { key: string; console: string }[], was: (k: string) => string | undefined, next: DesignEl['props']): string[] {
  const out: string[] = [];
  const unset: Record<string, string> = { origin: '0 0', rotation: '0', rotationOrigin: '0.5 0.5' };
  const sizeOf = (get: (k: string) => string | undefined) => ['size', 'maxSize', 'minSize'].find((k) => get(k) !== undefined);
  const now = (k: string) => (next[k] === undefined ? undefined : String(next[k]));
  for (const console of new Set(own.filter((o) => PLACE_KEYS.includes(o.key)).map((o) => o.console))) {
    const has = (k: string) => own.some((o) => o.console === console && o.key === k);
    const add = (k: string, v: string | undefined) => v !== undefined && !has(k) && v !== now(k) && out.push(consoleLine(k, console, v));
    for (const k of ['pos', 'origin', 'rotation', 'rotationOrigin']) add(k, was(k) ?? (now(k) !== undefined ? unset[k] : undefined));
    if (['size', 'maxSize', 'minSize'].some(has)) continue;
    // RetroBat uses the first of size, maxSize and minSize a part has.
    const from = sizeOf(was);
    if (from) add(from, was(from));
  }
  return out;
}

/**
 * What you did in a plain layout's block since it was written (#88): parts you moved, resized,
 * reworded or hid, lines for one console, and parts you added. Null when the block isn't a plain
 * layout's. `next` is the layout that comes now.
 */
function changedSince(project: ThemeProject, view: string, next: LayoutPreset): YourChanges | null {
  const block = designBlock(project, view);
  const entry = project.entry;
  const before = plainLayout(project, view);
  if (!block || !entry || !markerText(project, view)) return null;
  const parts = new Map<string, YourPart>();
  const lines = new Map<string, string[]>();
  const added: string[] = [];
  for (const node of elements(block.view)) {
    const name = attr(node, 'name');
    if (!name) continue;
    const was = before?.elements[name] as Record<string, string> | undefined;
    const kids = elements(node).filter((c) => !elements(c).length);
    if (was) {
      const now = Object.fromEntries(kids.filter((c) => !c.attrs.length).map((c) => [c.name, textOf(entry.doc, c)]));
      const differs = (k: string) => String(was[k] ?? '') !== (now[k] ?? '');
      const place = PLACE_KEYS.some(differs) ? Object.fromEntries(PLACE_KEYS.filter((k) => k in now).map((k) => [k, now[k]])) : undefined;
      const other = Object.fromEntries([...CONTENT_KEYS, 'visible'].filter((k) => k in now && differs(k)).map((k) => [k, now[k]]));
      if (place || Object.keys(other).length) parts.set(name, { place, other });
      const own = kids.filter((c) => c.attrs.length && scopeOf(c) !== null);
      const rest = restOfPlace(own.flatMap((c) => (consoleOf(c) ? [{ key: c.name, console: consoleOf(c)! }] : [])), (k) => now[k], withYours(next.elements[name] ?? {}, parts.get(name)));
      if (own.length) lines.set(name, [...own.map((c) => entry.src.slice(c.start, c.end)), ...rest]);
    } else if ((!name.startsWith('ccs_') || isFeatured(name) || /\d$/.test(name)) && attr(node, 'extra')) added.push(...keptLines(entry.src, node));
  }
  return { parts, lines, added };
}

/** The plain layout a screen's block was written with, if it is one. */
function plainLayout(project: ThemeProject, view: string): LayoutPreset | undefined {
  const id = appliedLayout(project, view);
  return id ? LAYOUTS.find((l) => l.id === id) : undefined;
}

/** The theme as it was opened: what the preview console got, and every console's own lines by part. */
export interface OpenedTheme {
  res: Resolution;
  own: Map<string, Map<string, string>>;
}

export function openedTheme(res: Resolution): OpenedTheme {
  const own = new Map<string, Map<string, string>>();
  for (const [view, v] of res.views)
    for (const el of v.elements.values()) {
      const lines = ownLines(el);
      if (lines.size) own.set(`${view}|${el.name}`, lines);
    }
  return { res, own };
}

/** Every console's own values on a part ("pos@snes" to its value), not only the preview console's. */
function ownLines(el: ResolvedElement): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of el.defs) for (const c of elements(d.node)) if (consoleOf(c) && !elements(c).length) out.set(`${c.name}@${consoleOf(c)}`, textOf(d.file.doc, c).trim());
  return out;
}

/**
 * What you changed on a screen that has no layout or design yet, against the theme as it was
 * opened (#88): its parts keep it when the first layout or design comes. Empty when nobody knows.
 */
function sinceOpened(opened: OpenedTheme | null | undefined, res: Resolution, view: string, next: Record<string, DesignEl['props']>): YourChanges {
  const parts = new Map<string, YourPart>();
  const lines = new Map<string, string[]>();
  const before = opened?.res.views.get(view)?.elements;
  for (const el of before ? (res.views.get(view)?.elements.values() ?? []) : []) {
    const old = before!.get(el.name);
    if (!old || !next[el.name]) continue;
    // What every console and TV shape gets.
    const value = (e: ResolvedElement, k: string) => sharedIn(e.history.get(k)?.filter((d) => shapeOf(d.node) === null))?.raw.trim();
    const now = (k: string) => value(el, k);
    const differs = (k: string) => now(k) !== value(old, k);
    const pick = (keys: string[]) => Object.fromEntries(keys.filter((k) => now(k) !== undefined).map((k) => [k, now(k)!]));
    const place = PLACE_KEYS.some(differs) ? pick(PLACE_KEYS) : undefined;
    const other = pick([...CONTENT_KEYS, 'visible'].filter(differs));
    if (place || Object.keys(other).length) parts.set(el.name, { place, other });
    const was = opened!.own.get(`${view}|${el.name}`);
    const mine = [...ownLines(el)].map(([id, value]) => ({ id, key: id.split('@')[0], console: id.slice(id.indexOf('@') + 1), value })).filter((o) => (PLACE_KEYS.includes(o.key) || CONTENT_KEYS.includes(o.key) || o.key === 'visible') && was?.get(o.id) !== o.value);
    if (mine.length) lines.set(el.name, [...mine.map((o) => consoleLine(o.key, o.console, o.value)), ...restOfPlace(mine, now, withYours(next[el.name], parts.get(el.name)))]);
  }
  return { parts, lines, added: [] };
}

/**
 * The ChannelCraft block for a view at the end of theme.xml: replaces the existing block (layout
 * preset or design), or adds one. `body` lines are two-space indented children of the view.
 */
export function blockChange(project: ThemeProject, res: Resolution, view: string, title: string, body: string[]): Change {
  const entry = project.entry!;
  const root = entry.doc.root!;
  const tag = res.views.get(view)?.custom ? 'customView' : 'view';
  const markup = [`<!-- ${MARK(view)}: ${title}. Delete this block to undo it. -->`, `<${tag} name="${view}">`, ...body, `</${tag}>`].join('\n');
  const existing = findBlock(root.children, entry.src, view);
  return existing ? { file: entry, patch: patchReplaceSpan(entry.doc, existing.comment, existing.view, markup) } : { file: entry, patch: patchInsertChild(entry.doc, root, markup) };
}

const isShown = (e: { props: Map<string, { value: string }> }) => !['false', '0'].includes((e.props.get('visible')?.value ?? 'true').trim().toLowerCase());

export interface DesignOptions {
  /** Game layout for the game list screens; the design's own when not given. */
  gameLayout?: string | null;
  /** A game layout per screen, where screens differ (taking over from `gameLayout`). */
  gameLayouts?: Record<string, string | null>;
  /**
   * What to keep from the screen's current ChannelCraft block. Always: elements you added and
   * parts you hid. 'layout' (same design, new placement) also keeps colours, fonts and
   * animations you set on its parts, and the grid's tile style.
   */
  carry?: 'layout' | 'design';
  /** Drawn again without a layout being picked (depth, fonts...): each screen keeps the placement it was made with. */
  keepPlacement?: boolean;
  /** Keep the place, size and words you gave parts, and RetroBat's own parts you added (#88). On unless it's false. */
  keepMine?: boolean;
  /** How each design on the screens was drawn before, by `id/screen` (its depth, font pair, badges...), to tell your own changes from the old drawing's. */
  drawnWith?: Map<string, { design: Design; ctx: DesignContext }>;
  /** The theme as it was opened, to know what you changed on a screen with no design or layout yet (#88). */
  opened?: OpenedTheme | null;
  /** With several designs on the screens: every screen drawn again in this step (`views` are one design's). */
  redrawing?: string[];
  /** Leaves the clock alone: another design's turn writes it. */
  noClock?: boolean;
  /**
   * Fonts were picked for the whole theme: they go on every text, also one you gave another font
   * (#93). The design with its own fonts and with each pair, to know a size that came with a font.
   */
  refont?: Design[];
  /** The changes of this step so far, by the other designs: a text on screens of two is changed once. */
  sofar?: Change[];
}

/** The design that placed the clock, by the comment of its block. */
export function clockDesign(project: ThemeProject): Design | null {
  const [, label, id] = markerText(project, 'screen')?.match(/clock of design (.*?)(?: \[clock:([^\]]*)\])?(?: \[old:[^\]]*\])?(?: \[new:[^\]]*\])?\. Delete/) ?? [];
  // (Two designs of yours can have the same name: noted since 0.2.28, before that the one in use.)
  const named = DESIGNS.filter((d) => d.label === label);
  return DESIGNS.find((d) => d.id === id) ?? named.find((d) => DESIGN_VIEWS.some((v) => appliedDesign(project, v)?.id === d.id)) ?? named[0] ?? null;
}

/**
 * Which app drew a screen: this one ('now', so it can be compared line by line), one before 0.2.17
 * ('old', when shadows, glows and slow zooms were written differently) or before 0.2.5 ('first', with
 * other parts too). They're told apart by the clock. What was drawn before is noted there when only
 * some screens are drawn again, and the next redraw brings them up to date. (You can have deleted the
 * clock's block: the first versions also had another background on the console screen.)
 */
function drawnBy(project: ThemeProject, view: string): 'now' | 'old' | 'first' {
  const clock = designBlock(project, 'screen');
  if (!clock) {
    const system = designBlock(project, 'system');
    return system && elements(system.view).some((n) => attr(n, 'name') === 'staticBackground') ? 'now' : 'first';
  }
  // (Screens started over since are noted: the clock is only written again with all of them, #91.)
  if (elements(clock.view).some((n) => n.name === 'clock' && attr(n, 'name') === 'clock')) return markerText(project, 'screen')?.match(/\[new:([^\]]+)\]/)?.[1].split(',').includes(view) ? 'now' : 'old';
  const noted = markerText(project, 'screen')?.match(/\[old:([^\]]+)\]/)?.[1].split(',') ?? [];
  return noted.includes(`${view}!`) ? 'first' : noted.includes(view) ? 'old' : 'now';
}

/** Whether a part's lines in a block do nothing but hide it, as a design does with the theme's own. */
function onlyHides(entry: ThemeFile, node: XElement): boolean {
  const kids = elements(node);
  return kids.length === 1 && kids[0].name === 'visible' && !kids[0].attrs.length && ['false', '0'].includes(textOf(entry.doc, kids[0]).trim().toLowerCase());
}

/** Notes in a design's block that this part is yours, so the next design on that screen keeps it on show. */
export function noteYours(project: ThemeProject, view: string, name: string): Change[] {
  const block = designBlock(project, view);
  const entry = project.entry;
  if (!block || !entry || !canNote(name) || !appliedLayout(project, view)?.startsWith('design-')) return [];
  const text = entry.src.slice(block.comment.start, block.comment.end);
  const list = text.match(/\[own:([^\]]+)\]/);
  if (list?.[1].split(',').includes(name)) return [];
  const at = block.comment.start + (list ? list.index! + list[0].length - 1 : text.indexOf('. Delete this block'));
  if (at < block.comment.start) return [];
  return [{ file: entry, patch: { start: at, end: at, text: list ? `,${name}` : ` [own:${name}]` } }];
}

/** What a screen's block drew before you changed anything; `known` when places, sizes and words can be compared with it. */
interface OldDrawing {
  parts: Map<string, DesignEl['props']>;
  known: boolean;
  /** The whole drawing, when a design this PC has made the screen. */
  els?: DesignEl[];
  /** The same with and without console logos or pictures, which the theme may have got or lost since. */
  also?: DesignEl[][];
}

/** Changes that apply a design to the given views; `hideOwn` hides the theme's own decorations. */
export function designChanges(project: ThemeProject, res: Resolution, design: Design, ctx: DesignContext, views: string[], hideOwn: boolean, systemLayoutId = design.system, opts: DesignOptions = {}): Change[] {
  const out: Change[] = [];
  const layout = systemLayout(systemLayoutId) ?? systemLayout(design.system)!;
  // What the screen's current layout of this design would draw, to tell your own changes from the layout's.
  const before = (view: string): OldDrawing | null => {
    const marker = markerText(project, view);
    const plain = plainLayout(project, view);
    if (plain) return { parts: new Map(Object.entries(plain.elements)), known: true };
    // A design this PC doesn't have (deleted, or from someone else's theme): its layout is still
    // noted, and what that layout left out is all that counts (places and sizes can't be compared).
    const applied = appliedDesign(project, view) ?? (marker?.includes('[design-') ? { ...design, id: '' } : null);
    if (!applied) return null;
    // Another design: what its layout left out is the layout's doing, not parts you hid.
    const was = opts.drawnWith?.get(`${applied.id}/${view}`) ?? (applied.id === design.id ? { design, ctx } : { design: { ...applied, badges: design.badges }, ctx });
    const old = designElements(was.design, was.ctx, view, appliedSystemLayout(project) ?? undefined, appliedGameLayout(project, view), appliedRev(project, view));
    const parts = new Map(old.map((e) => [e.name, e.props]));
    // Console pictures may have been added to the theme since: the random art drawn without them isn't yours.
    const picture = parts.get('ccs_console');
    if (picture && was.ctx.consoles) {
      const without = designElements(was.design, { ...was.ctx, consoles: null }, view, appliedSystemLayout(project) ?? undefined, null, appliedRev(project, view)).find((e) => e.name === 'ccs_console')?.props.path;
      const now = designBlock(project, view)?.view;
      const node = now && elements(now).find((n) => attr(n, 'name') === 'ccs_console');
      const paths = node ? elements(node).filter((c) => c.name === 'path').map((c) => textOf(project.entry!.doc, c)) : [];
      if (without && JSON.stringify(paths) === JSON.stringify([without].flat())) parts.set('ccs_console', { ...picture, path: without });
    }
    const art = [null, './_inc/systems/logos'].flatMap((logos) => [null, './_inc/systems/consoles'].map((consoles) => ({ logos, consoles })));
    const also = art.filter((x) => x.logos !== was.ctx.logos || x.consoles !== was.ctx.consoles).map((x) => designElements(was.design, { ...was.ctx, ...x }, view, appliedSystemLayout(project) ?? undefined, appliedGameLayout(project, view), appliedRev(project, view)));
    return { parts, known: !!applied.id, els: applied.id ? old.map((e) => ({ ...e, props: parts.get(e.name) ?? e.props })) : undefined, also };
  };
  const fonted = (lines: string[], drawn: Set<string>, outside: Set<string>) => (opts.refont && ctx.font ? withFont(lines, ctx.font, drawn, outside) : lines);
  /** The picked font on the texts outside the block. Gives their names. */
  const fontOutside = (view: string, drawn: string[]) => {
    if (!opts.refont || !ctx.font) return new Set<string>();
    const { changes, names } = outsideFonts(project, res, view, ctx.font, new Set(drawn), [...(opts.sofar ?? []), ...out]);
    out.push(...changes);
    return names;
  };
  /** The parts the design gives a font itself. */
  const inFont = (els: DesignEl[]) => new Set(els.filter((e) => e.props.fontPath).map((e) => e.name));
  /** The sizes each text of a screen is drawn in, with whichever fonts. */
  const sizesOf = (draw: (d: Design) => DesignEl[]): Sizes | undefined => {
    if (!opts.refont) return undefined;
    const out: Sizes = new Map();
    for (const e of opts.refont.flatMap(draw)) if (typeof e.props.fontSize === 'string') out.set(e.name, (out.get(e.name) ?? new Set()).add(e.props.fontSize));
    return out;
  };
  for (const view of views) {
    const game = gameLayout(opts.gameLayouts?.[view] ?? opts.gameLayout) ?? gameLayout(designGameLayout(design))!;
    const rev = opts.keepPlacement ? appliedRev(project, view) : layoutRev(view);
    const els = designElements(design, ctx, view, layout.id, game.id, rev);
    if (!els.length) continue;
    const old = opts.carry ? before(view) : null;
    const sizes = sizesOf((d) => designElements(d, ctx, view, layout.id, game.id, rev));
    const outside = fontOutside(view, els.map((e) => e.name));
    // (Before your own values are put on them.)
    const withOwn = inFont(els);
    const keepMine = !!opts.keepPlacement || opts.keepMine !== false;
    // Drawn again for a setting (fonts, depth...): only what the design drew itself changes (#88).
    const there = designBlock(project, view);
    if (opts.keepPlacement && opts.carry && there && old?.els && appliedDesign(project, view)?.id === design.id && drawnBy(project, view) === 'now') {
      const entry = project.entry!;
      const elsewhere = (n: XElement) => {
        const e = res.views.get(view)?.elements.get(attr(n, 'name') ?? '');
        const own = (e?.history.get('visible') ?? []).filter((d) => d.file !== entry || d.node.start < there.view.start || d.node.end > there.view.end);
        return !!e && !e.extra && e.defs.some((d) => d.file !== entry || d.node.start < there.view.start || d.node.end > there.view.end) && isShown({ props: new Map([['visible', own.at(-1) ?? { value: 'true' }]]) });
      };
      // The theme's own game part would come back where the theme has it.
      const gone = (n: XElement) => (attr(n, 'name')?.startsWith('md_') && elsewhere(n) ? `<${n.name} name="${attr(n, 'name')}">\n  <visible>false</visible>\n</${n.name}>` : null);
      const text = redrawn({ now: { src: entry.src, node: there.view }, was: old.els, also: old.also, next: els, view, gone, noted: notedHidden(project, view), refont: sizes });
      // What you hid or deleted that this drawing doesn't show anyway is noted, for the next one.
      const comment = entry.src.slice(there.comment.start, there.comment.end);
      const noted = comment.replace(/ \[hid:[^\]]*\]/, '').replace('. Delete this block', `${text.hid.length ? ` [hid:${text.hid.join(',')}]` : ''}. Delete this block`);
      const markup = [`<${there.view.name} name="${view}">`, ...fonted(text.lines, withOwn, outside), `</${there.view.name}>`].join('\n');
      out.push({ file: entry, patch: noted === comment ? patchReplaceSpan(entry.doc, there.view, there.view, markup) : patchReplaceSpan(entry.doc, there.comment, there.view, `${noted}\n${markup}`) });
      continue;
    }
    const { added: kept, hid, natives } = opts.carry ? carryOver(project, res, view, els, opts.carry, old, { keepMine, redraw: !!opts.keepPlacement, refont: sizes }) : { added: there ? elements(there.view).filter((n) => isFeatured(attr(n, 'name') ?? '')).flatMap((n) => keptLines(project.entry!.src, n)) : [], hid: [], natives: [] };
    // The first design here: what you changed since the theme was opened stays (#88).
    const first = opts.carry && keepMine && !designBlock(project, view) ? sinceOpened(opts.opened, res, view, Object.fromEntries(els.map((e) => [e.name, e.props]))) : null;
    if (first)
      for (const e of els) {
        e.props = withYours(e.props, first.parts.get(e.name));
        if (first.lines.has(e.name)) e.blocks = [...(e.blocks ?? []), ...first.lines.get(e.name)!];
      }
    // Parts you added to the theme itself stay on show too, in this design and the next ones.
    const noted = new Set(markerText(project, view)?.match(/\[own:([^\]]+)\]/)?.[1].split(','));
    const openedParts = opts.opened?.res.views.get(view)?.elements;
    // Hidden by the design that's there now: you chose to start clean, or the part is the theme's.
    const current = designBlock(project, view);
    const dropped = new Set(current ? elements(current.view).filter((n) => onlyHides(project.entry!, n)).map((n) => attr(n, 'name')) : []);
    const isYours = (e: ResolvedElement) => !!opts.carry && keepMine && canNote(e.name) && !dropped.has(e.name) && (noted.has(e.name) || (!!openedParts && !openedParts.has(e.name)));
    const yours: string[] = [];
    const names = new Set([...els.map((e) => e.name), ...natives]);
    const extras = new Set(els.filter((e) => isDesignExtra(e.name)).map((e) => e.name));
    const body = fonted([...elementsMarkup(els, extras, view), ...kept], withOwn, outside);
    // Only the theme's own parts: ones defined just in ChannelCraft's block are kept or dropped above.
    const block = designBlock(project, view);
    const inBlock = (d: { file: unknown; node: XElement }) => !!block && d.file === project.entry && d.node.start >= block.view.start && d.node.end <= block.view.end;
    const onlyInBlock = (e: { defs: { file: unknown; node: XElement }[] }) => e.defs.every(inBlock);
    // Shown by the theme itself: the block being replaced (which may hide it now) doesn't count.
    const shownByTheme = (e: ResolvedElement) => isShown({ props: new Map([['visible', (e.history.get('visible') ?? []).filter((d) => !inBlock(d)).at(-1) ?? { value: 'true' }]]) });
    for (const e of res.views.get(view)?.elements.values() ?? []) {
      if (onlyInBlock(e)) continue;
      if (e.extra) {
        if (isYours(e) && !names.has(e.name) && !isDesignExtra(e.name)) yours.push(e.name);
        else if (hideOwn && !names.has(e.name) && !isDesignExtra(e.name)) body.push(`  <${e.type} name="${e.name}" extra="${e.extra}">`, '    <visible>false</visible>', `  </${e.type}>`);
      }
      // The theme's own game parts the design doesn't place (e.g. md_image on the video screen,
      // where the design shows md_video) would stay where the theme put them, over the design.
      // Hidden even when the theme keeps its decorations: the design shows that data itself.
      else if ((e.name.startsWith('md_') || e.name === 'folderpath') && !names.has(e.name) && shownByTheme(e)) body.push(`  <${e.type} name="${e.name}">`, '    <visible>false</visible>', `  </${e.type}>`);
    }
    const title = view === 'system' ? `design ${design.label} [design-${design.id}], layout ${layout.label} [layout:${layout.id}]` : `design ${design.label} [design-${design.id}], game layout ${game.label} [game:${game.id}]`;
    out.push(blockChange(project, res, view, `${title}${rev > 1 ? ` [rev:${rev}]` : ''}${hid.length ? ` [hid:${hid.join(',')}]` : ''}${yours.length ? ` [own:${yours.join(',')}]` : ''}`, body));
  }
  // One clock for every screen: RetroBat's own, where the design puts it.
  // (Where you put it and how big you made it stays; a setting that only draws again keeps all you changed.)
  const clock = designBlock(project, 'screen');
  const owner = clockDesign(project)?.id ?? views.map((v) => appliedDesign(project, v)?.id).find(Boolean);
  const drawn = opts.redrawing ?? views;
  const older = DESIGN_VIEWS.filter((v) => !drawn.includes(v) && appliedDesign(project, v)).flatMap((v) => ({ now: [], old: [v], first: [`${v}!`] })[drawnBy(project, v)]);
  const oldNote = older.length ? ` [old:${older.join(',')}]` : '';
  // Starting one screen over leaves what every screen shares alone, and so does a layout when the
  // clock belongs to the design of other screens.
  const oldTag = !!clock && elements(clock.view).some((n) => n.name === 'clock');
  const others = opts.carry === 'layout' && !opts.keepPlacement && !oldTag && owner !== design.id && DESIGN_VIEWS.some((v) => !views.includes(v) && appliedDesign(project, v)?.id === owner);
  if (out.length && !opts.noClock && clock && (!opts.carry || others)) {
    const { start, end } = clock.comment;
    const comment = project.entry!.src.slice(start, end);
    const fresh = oldTag ? DESIGN_VIEWS.filter((v) => (drawn.includes(v) || drawnBy(project, v) === 'now') && (views.includes(v) || appliedDesign(project, v))) : [];
    const newNote = fresh.length ? ` [new:${fresh.join(',')}]` : '';
    const text = comment.replace(/ \[(old|new):[^\]]*\]/g, '').replace('. Delete this block', () => `${oldTag ? '' : oldNote}${newNote}. Delete this block`);
    if (text !== comment) out.push({ file: project.entry!, patch: { start, end, text } });
  } else if (out.length && !opts.noClock) {
    const was = opts.carry && (opts.keepPlacement || opts.keepMine !== false) && clock && owner ? opts.drawnWith?.get(`${owner}/screen`) : null;
    const next = [designClock(design, ctx)];
    const all = opts.keepPlacement || (opts.carry === 'layout' && owner === design.id);
    const parts = clock ? elements(clock.view).filter((n) => attr(n, 'name') !== 'clock').flatMap((n) => keptLines(project.entry!.src, n)) : [];
    const body = was
      ? redrawn({ now: { src: project.entry!.src, node: clock!.view }, was: [designClock(was.design, was.ctx)], next, view: 'screen', refont: sizesOf((d) => [designClock(d, ctx)]), only: all ? undefined : new Set([...PLACE_KEYS, ...CONTENT_KEYS, 'format', 'visible']) }).lines
      : [...elementsMarkup(next, new Set(), 'screen'), ...parts];
    const outside = fontOutside('screen', ['clock']);
    out.push(blockChange(project, res, 'screen', `clock of design ${design.label} [clock:${design.id}]${oldNote}`, fonted(body, inFont(next), outside)));
  }
  return out;
}

/**
 * The picked font on texts on show that aren't in ChannelCraft's block: ones you added before the
 * design (#93). A font for one console stays; a text on several screens is changed once.
 */
function outsideFonts(project: ThemeProject, res: Resolution, view: string, font: string, drawn: Set<string>, done: Change[]): { changes: Change[]; names: Set<string> } {
  const entry = project.entry!;
  const blocks = [...DESIGN_VIEWS, 'screen'].flatMap((v) => designBlock(project, v)?.view ?? []);
  const always = (n: XElement | null): boolean => !n || (attr(n, 'if') === undefined && always(n.parent));
  const here = (d: { file: unknown; node: XElement }) => d.file === entry && always(d.node) && !blocks.some((b) => d.node.start >= b.start && d.node.end <= b.end);
  const out: Change[] = [];
  const names = new Set<string>();
  const called = (n: XElement | null, name: string) => (attr(n!, 'name') ?? '').split(/[\s,]+/).includes(name);
  /** One console's own font for this text, further up in the file: a shared line after it would win. */
  const soloBefore = (name: string, def: XElement) =>
    elements(entry.doc.root!).some((v) => v.name === 'view' && v.start < def.start && called(v, view) && elements(v).some((n) => n.start < def.start && called(n, name) && elements(n).some((c) => c.name === 'fontPath' && !always(c))));
  for (const e of res.views.get(view)?.elements.values() ?? []) {
    // (On the overlay RetroBat's own texts are only there when you added them.)
    if ((!e.extra && view !== 'screen') || drawn.has(e.name) || !['text', 'datetime', 'textlist', 'helpsystem'].includes(e.type)) continue;
    // On show for every console, or for any one of them, whichever is previewed now.
    const lines = e.defs.flatMap((d) => elements(d.node).filter((c) => c.name === 'visible').map((c) => ({ all: always(c), on: !['false', '0'].includes(textOf(d.file.doc, c).trim().toLowerCase()) })));
    if (!(lines.filter((l) => l.all).at(-1)?.on ?? true) && !lines.some((l) => !l.all && l.on)) continue;
    const line = (e.history.get('fontPath') ?? []).filter((d) => always(d.node)).at(-1);
    // (In the first place, before any line for one console: the last one counts.)
    const def = e.defs.filter(here)[0];
    // (One in the block is done there.)
    if (line ? !here(line) : !def) continue;
    names.add(e.name);
    if (!line && soloBefore(e.name, def!.node)) continue;
    const patch = line ? patchSetText(entry.doc, line.node, font) : patchInsertChild(entry.doc, def!.node, `<fontPath>${font}</fontPath>`, { first: true });
    if (![...done, ...out].some((c) => c.file === entry && c.patch.start === patch.start && c.patch.end === patch.end)) out.push({ file: entry, patch });
  }
  return { changes: out, names };
}

/** Whether ChannelCraft's blocks on these screens hide the theme's own decorations (so a rebuild does too). */
export function hidesOwn(project: ThemeProject, res: Resolution, views: string[]): boolean {
  let own = false;
  for (const view of views) {
    const block = designBlock(project, view);
    if (!block) continue;
    for (const node of elements(block.view)) {
      const r = res.views.get(view)?.elements.get(attr(node, 'name') ?? '');
      const elsewhere = r?.defs.some((d) => d.file !== project.entry || d.node.start < block.view.start || d.node.end > block.view.end);
      if (!elsewhere) continue;
      own = true;
      const kids = elements(node);
      if (kids.length === 1 && kids[0].name === 'visible') return true;
    }
  }
  return !own;
}

/** The screens a design draws. */
const DESIGN_VIEWS = ['system', 'basic', 'detailed', 'video', 'grid', 'gamecarousel'];

/** Parts noted in a screen's block as hidden or deleted by you, that its drawing didn't show anyway. */
const notedHidden = (project: ThemeProject, view: string) => new Set(markerText(project, view)?.match(/\[hid:([^\]]+)\]/)?.[1].split(',') ?? []);

/** RetroBat's own element names (a design places these; they're never "yours"). */
const isNativeName = (n: string) => n in NATIVE_TYPES || n.startsWith('md_') || n.startsWith('staticBackground') || n === 'help' || n === 'logoText';

/** A part kept as it is, as lines inside a view. */
const keptLines = (src: string, n: XElement) => dedent(src, n.start, n.end).split('\n').map((l) => `  ${l}`);

/** The featured game's cover and video: the app adds them for you, no design draws them. */
const isFeatured = (n: string) => n === COVER_EL || n === VIDEO_EL;

/** Parts whose animation comes from the depth setting. */
const DEPTH_ANIMATED = ['ccs_fanart', 'ccs_systemart', 'ccs_deco'];

/** Where a part is and how big: kept together when you changed any of it (#88), so it looks as you left it. */
const PLACE_KEYS = ['pos', 'origin', 'size', 'maxSize', 'minSize', 'rotation', 'rotationOrigin'];
/** What a part says and how its text sits: kept one by one when you changed them (#88). */
const CONTENT_KEYS = ['text', 'fontSize', 'alignment', 'horizontalAlignment', 'verticalAlignment', 'lineSpacing', 'zIndex', 'roundCorners'];

const GLOW_KEYS = ['glowColor', 'glowSize', 'glowOffset'];

/** Properties of a design part that are look, not placement: kept when only the layout changes. */
const STYLE_KEYS = ['color', 'colorEnd', 'primaryColor', 'secondaryColor', 'selectedColor', 'selectorColor', 'glowColor', 'glowSize', 'textColor', 'iconColor', 'unfilledColor', 'fontPath', 'forceUppercase', 'opacity', 'saturation'];

/**
 * What to keep from a screen's current ChannelCraft block when it's rebuilt: adjusts `els` in place
 * (looks and animations you set, parts you hid, the grid's tile style) and returns the markup of
 * elements you added yourself, and the parts you hid that this layout leaves out anyway (noted in
 * the block, so they stay hidden in the next layout that shows them). `old` is what the block drew
 * before you changed anything. Lines for one console or TV shape are never taken for the shared
 * value: they stay lines of their own (#89).
 */
function carryOver(project: ThemeProject, res: Resolution, view: string, els: DesignEl[], mode: 'layout' | 'design', was: OldDrawing | null, keep: { keepMine: boolean; redraw: boolean; refont?: Sizes }): { added: string[]; hid: string[]; natives: string[] } {
  const old = was?.parts;
  const known = !!was?.known;
  const drawn = (name: string) => old?.get(name);
  /** The new drawing's own places, for parts that stay where you put them. */
  const moves = new Map<string, DesignEl['props']>();
  const block = designBlock(project, view);
  const entry = project.entry;
  if (!block || !entry) return { added: [], hid: [], natives: [] };
  const present = new Set(elements(block.view).map((n) => attr(n, 'name')));
  const hiddenNow = new Set<string>();
  const natives: string[] = [];
  const noted = notedHidden(project, view);
  const hid: string[] = [];
  const by = drawnBy(project, view);
  /** The old drawing is known to the last line. */
  const exact = known && !!was?.els && by === 'now';
  /** A part you hid or deleted, that this drawing doesn't have: remembered for one that does. */
  const remember = (name: string) => keep.keepMine && canNote(name) && !hid.includes(name) && hid.push(name);
  const inBlock = (n: XElement) => n.start >= block.view.start && n.end <= block.view.end;
  const byName = new Map(els.map((e) => [e.name, e]));
  const resolved = res.views.get(view)?.elements;
  const added: string[] = [];
  // Your own comments on the screen stay; what the app keeps for a setting goes with its design (#91).
  if (keep.keepMine) for (const c of block.view.children) if (c.kind === 'comment' && (mode === 'layout' || !isKeptNote(entry.src.slice(c.start, c.end)))) added.push(...dedent(entry.src, c.start, c.end).split('\n').map((l) => `  ${l}`));
  for (const node of elements(block.view)) {
    const name = attr(node, 'name');
    if (!name) continue;
    const el = byName.get(name);
    const shared = elements(node).filter((c) => !c.attrs.length);
    const props = new Map(shared.map((c) => [c.name, entry.src.slice(c.start, c.end).replace(/^<[^>]+>|<\/[^>]+>$/g, '')]));
    if (el) {
      if (keep.keepMine) for (const c of node.children) if (c.kind === 'comment') el.blocks = [...(el.blocks ?? []), dedent(entry.src, c.start, c.end)];
      // Only what you changed: a value the old layout set itself belongs to that layout.
      const own = drawn(name);
      const yours = (k: string, v: string) => !own || String(own[k] ?? '') !== v;
      const hidden = props.get('visible')?.trim() === 'false';
      if (hidden && (yours('visible', 'false') || noted.has(name))) {
        hiddenNow.add(name);
        if (el.props.visible === 'false') hid.push(name);
        else el.props = { ...el.props, visible: 'false' };
      }
      // A part the layout leaves out that you brought back stays, where and how you put it.
      // (Only what you changed on it: the rest, like a picture's list of paths, comes from the new drawing.)
      const leftOut = own?.visible === 'false';
      // Brought back on one console only (#89): hidden for the others, but placed all the same.
      const here = hidden && elements(node).some((c) => c.name === 'visible' && consoleOf(c) && textOf(entry.doc, c).trim() !== 'false');
      const back = (mode === 'layout' || (keep.keepMine && known)) && (!hidden || here) && leftOut && el.props.visible === 'false';
      if (back) {
        const lists = new Map<string, string[]>();
        for (const c of shared) if (!elements(c).length) lists.set(c.name, [...(lists.get(c.name) ?? []), textOf(entry.doc, c)]);
        const changed = [...lists].filter(([k, v]) => JSON.stringify(v) !== JSON.stringify([own[k] ?? []].flat().map(String)));
        // Only a picture has a list (of paths, tried in turn); of anything else the last line counts.
        el.props = { ...el.props, visible: 'true', ...Object.fromEntries(changed.map(([k, v]) => [k, k === 'path' && v.length > 1 ? v : v.at(-1)!])), ...(hidden ? { visible: 'false' } : {}) };
      }
      // Where you put it, how big you made it and what you wrote (#88).
      const texts = new Map(shared.filter((c) => !elements(c).length).map((c) => [c.name, textOf(entry.doc, c)]));
      const changed = (k: string) => known && !!own && !(hidden && leftOut) && !Array.isArray(own[k]) && String(own[k] ?? '') !== (texts.get(k) ?? '');
      // (A panel's shadow follows its panel instead, below.)
      const shadow = name.endsWith('_shadow') && byName.has(name.slice(0, -7));
      const moved = keep.keepMine && !back && !shadow && PLACE_KEYS.some(changed);
      if (moved) {
        moves.set(name, el.props);
        const placed = { ...el.props };
        for (const k of PLACE_KEYS) {
          if (texts.has(k)) placed[k] = texts.get(k)!;
          else delete placed[k];
        }
        el.props = placed;
      }
      // The size that came with an earlier font goes with it (#93).
      const fontGoes = !!keep.refont && !!el.props.fontPath && changed('fontPath');
      if (keep.keepMine && !back) for (const k of CONTENT_KEYS) if (texts.has(k) && changed(k) && !(k === 'fontSize' && fontGoes && keep.refont!.get(name)?.has(texts.get(k)!.trim()))) el.props = { ...el.props, [k]: keepBreaks(texts.get(k)!) };
      // A line for one console or TV shape (if="...") is kept as it is, after the shared one.
      for (const c of elements(node)) {
        if (!c.attrs.length || elements(c).length) continue;
        const placing = PLACE_KEYS.includes(c.name) || CONTENT_KEYS.includes(c.name);
        // A fix for one TV shape belongs to the placement it was made for.
        const wanted = back || c.name === 'visible' || (placing ? keep.redraw || moved || (keep.keepMine && scopeOf(c) !== null) : mode === 'layout');
        if (wanted) el.blocks = [...(el.blocks ?? []), dedent(entry.src, c.start, c.end)];
      }
      // A console's own place stays whole: the size and anchor it had with it too (#89).
      if (known && keep.keepMine && !leftOut) {
        const own = elements(node).flatMap((c) => (consoleOf(c) && !elements(c).length ? [{ key: c.name, console: consoleOf(c)! }] : []));
        const rest = restOfPlace(own, (k) => texts.get(k), el.props);
        if (rest.length) el.blocks = [...(el.blocks ?? []), ...rest];
      }
      const paths = shared.filter((c) => c.name === 'path').map((c) => textOf(entry.doc, c));
      const drewPaths = own ? [own.path ?? [], ...(was?.also ?? []).map((els) => els.find((e) => e.name === name)?.props.path ?? [])] : [];
      // A picture of your own. (A new design brings its own background and artwork.)
      const ownPicture = keep.keepMine && known && !!own && !back && paths.length > 0 && (own.path !== undefined || exact) && !drewPaths.some((x) => JSON.stringify([x].flat()) === JSON.stringify(paths));
      if (ownPicture && (mode === 'layout' || (exact && !name.startsWith('staticBackground') && name !== 'ccs_background' && !paths.some((x) => x.includes('_inc/ccs/'))))) el.props = { ...el.props, path: paths.length > 1 ? paths : paths[0] };
      // The scroll sound you picked (Sound panel) stays whatever design comes next.
      const sound = props.get('scrollSound')?.trim();
      if (sound && !sound.includes('<') && yours('scrollSound', sound)) el.props = { ...el.props, scrollSound: sound };
      if (mode !== 'layout') continue;
      // A glow moved by glowOffset is the depth's text shadow, which follows the depth, not the old block.
      const depthGlow = props.has('glowOffset');
      for (const k of STYLE_KEYS) {
        const v = props.get(k);
        if (k === 'fontPath' && keep.refont && el.props.fontPath) continue;
        if (depthGlow && (k === 'glowColor' || k === 'glowSize')) continue;
        if (!back && v !== undefined && !v.includes('<') && yours(k, v)) el.props = { ...el.props, [k]: v };
      }
      // Anything else you set on it, and a glow of your own (all of it together).
      if (exact && own && !back && keep.keepMine) {
        for (const [k, v] of texts) if (!STYLE_KEYS.includes(k) && !GLOW_KEYS.includes(k) && ![...PLACE_KEYS, ...CONTENT_KEYS, 'path', 'visible', 'scrollSound'].includes(k) && changed(k)) el.props = { ...el.props, [k]: v };
        // A line you took off (#91).
        const off = Object.keys(own).filter((k) => !props.has(k) && k in el.props && ![...PLACE_KEYS, ...GLOW_KEYS, 'path', 'visible', 'scrollSound'].includes(k) && !(k === 'fontPath' && keep.refont));
        if (off.length) el.props = Object.fromEntries(Object.entries(el.props).filter(([k]) => !off.includes(k)));
        if (GLOW_KEYS.some(changed)) el.props = { ...Object.fromEntries(Object.entries(el.props).filter(([k]) => !GLOW_KEYS.includes(k))), ...Object.fromEntries(GLOW_KEYS.filter((k) => texts.has(k)).map((k) => [k, texts.get(k)!])) };
      }
      // A shadow you set (or took off).
      const shader = (xml: string) => xml.replace(/>\s+</g, '><').trim();
      const isShader = (b: string) => b.trimStart().startsWith('<shader');
      const drew = was?.els?.find((e) => e.name === name);
      const mine = elements(node).filter((c) => c.name === 'shader').map((c) => dedent(entry.src, c.start, c.end));
      if (drew && keep.keepMine && by === 'now' && JSON.stringify(mine.map(shader)) !== JSON.stringify((drew.blocks ?? []).filter(isShader).map(shader))) el.blocks = [...(el.blocks ?? []).filter((b) => !isShader(b)), ...mine];
      // The background's slow zoom and the decorations' drift belong to the depth too.
      const r = resolved?.get(name);
      const t = r ? tuningOf(r, screenOf(view)) : null;
      // (Unless you picked another one, or took it off.)
      if (DEPTH_ANIMATED.includes(name) && !(exact && drew && keep.keepMine && (drew.anim ?? null) !== (t?.preset.id ?? null))) continue;
      if (t) Object.assign(el, { anim: t.preset.id, animAmount: t.amount, animSpeed: t.speed });
      // No animation on it now (taken off, or never had one): it stays still.
      // (The storyboard that only keeps game data updating doesn't count.)
      else if (!elements(node).some((c) => c.name === 'storyboard') || (r && presetOf(r, screenOf(view)) === null)) el.anim = undefined;
      continue;
    }
    // You hid it, and this drawing doesn't have it.
    if (keep.keepMine && known && old!.has(name) && props.get('visible')?.trim() === 'false' && (drawn(name)?.visible !== 'false' || noted.has(name))) remember(name);
    // Yours: not one of the design's parts, not RetroBat's own, and only defined in this block.
    const r = resolved?.get(name);
    const elsewhere = r?.defs.some((d) => d.file !== entry || !inBlock(d.node));
    // One of RetroBat's own parts you added or brought back (#88), rather than one the old design
    // drew. (staticBackground is the design's moving background.)
    if (keep.keepMine && known && !old!.has(name) && !name.startsWith('staticBackground') && isNativeName(name) && !(props.size <= 1 && props.get('visible')?.trim() === 'false' && !elements(node).some((c) => c.attrs.length))) {
      natives.push(name);
      added.push(...keptLines(entry.src, node));
      continue;
    }
    // (A copy of a design's part is yours: ccs_title2.)
    const copy = known && !old!.has(name) && !isSettingPart(name) && (exact ? !name.endsWith('_shadow') : /\d$/.test(name) && old!.has(name.replace(/\d+$/, '')));
    // (And one of its background: staticBackground2.)
    const background = known && !old!.has(name) && /^staticBackground\d+$/.test(name);
    if ((name.startsWith('ccs_') && !isFeatured(name) && !copy) || (isNativeName(name) && !background)) continue;
    if (elsewhere && !isFeatured(name)) {
      // The theme's own part, or yours: hidden by the design, unless you showed or changed it since (#88).
      if (!keep.keepMine || !attr(node, 'extra') || onlyHides(entry, node)) continue;
      natives.push(name);
    }
    added.push(...keptLines(entry.src, node));
  }
  // A part of the old drawing that isn't there any more was deleted by you: it stays away, like one you hid.
  // (Not on a screen from the first versions, which had other parts.)
  if (keep.keepMine && known && was?.els && by !== 'first')
    for (const name of new Set([...old!.keys(), ...noted])) {
      const el = byName.get(name);
      if (present.has(name) || (!noted.has(name) && ((name.endsWith('_shadow') && !(exact && mode === 'layout')) || drawn(name)?.visible === 'false' || was.also?.some((els) => !els.some((e) => e.name === name))))) continue;
      if (!el) {
        remember(name);
        continue;
      }
      if (el.props.visible === 'false') hid.push(name);
      else el.props = { ...el.props, visible: 'false' };
      const shadow = byName.get(`${name}_shadow`);
      if (shadow) shadow.props = { ...shadow.props, visible: 'false' };
    }
  // The shadow of a panel you hid stays out of sight as well, unless it was on show without it.
  for (const [name, el] of byName) {
    const panel = name.endsWith('_shadow') ? name.slice(0, -7) : '';
    if (panel && hiddenNow.has(panel) && !present.has(name) && byName.get(panel)?.props.visible === 'false') el.props = { ...el.props, visible: 'false' };
  }
  // A panel's shadow goes where its panel is.
  for (const [name, fresh] of moves) {
    const el = byName.get(name)!;
    const shadow = byName.get(`${name}_shadow`);
    const nums = (v: unknown) => (typeof v === 'string' ? v.trim().split(/\s+/).map(Number) : []);
    const [at, size, from, off] = [nums(el.props.pos), nums(el.props.size), nums(fresh.pos), nums(shadow?.props.pos)];
    if (!shadow || [at, size, from, off].some((n) => n.length !== 2 || n.some(Number.isNaN))) continue;
    const pos = at.map((v, i) => v + off[i] - from[i]);
    const r = (n: number) => String(Math.round(n * 10000) / 10000);
    shadow.props = { ...shadow.props, pos: pos.map(r).join(' '), size: size.map((v, i) => r(Math.max(0.001, Math.min(v, 1 - pos[i])))).join(' ') };
  }
  // The grid keeps the tile style picked for it.
  if (mode === 'layout') {
    const style = TILE_STYLES.find((t) => t.id === tileStyleOfPath(resolved?.get('default')?.props.get('backgroundImage')?.value));
    if (style && byName.has('default')) {
      for (const [n, p] of Object.entries(tileStyleProps(style))) {
        const target = n === 'imagegrid' ? [...byName.values()].find((e) => e.type === 'imagegrid') : byName.get(n);
        if (target) target.props = { ...target.props, ...p };
      }
    }
  }
  return { added, hid, natives };
}

const VARS_MARK = 'ChannelCraft design colours';

/**
 * The design's colours as shared variables at the top of theme.xml (a marked block, replaced when
 * another design is applied). The design's parts refer to them, and RetroBat's Color set option
 * can redefine them. A file's variables are read before the rest of it, so placement is free.
 */
export function designVarsChange(project: ThemeProject, design: Design, depth: Depth = design.depth ?? 'subtle', motion?: string | null, movingFile?: string | null, extras?: string | null, perConsole?: { accent: string[]; text: string[] }, logos?: string | null, backgrounds?: string | null, screenFx?: string | null): Change {
  const entry = project.entry!;
  const root = entry.doc.root!;
  // designArtSet names the colour set whose artwork the menu options use (see menuOptions.ts);
  // designDepth is ChannelCraft's own (RetroBat ignores it), see depth.ts.
  const body = [`  <designArtSet>d-${design.id}</designArtSet>`, `  <${DEPTH_VAR}>${depth}</${DEPTH_VAR}>`, ...(motion ? [`  <${MOTION_VAR}>${motion}</${MOTION_VAR}>`] : []), ...(screenFx && screenFx !== 'none' ? [`  <${SCREEN_FX_VAR}>${screenFx}</${SCREEN_FX_VAR}>`] : []), ...(movingFile ? [`  <${MOVING_VAR}>${movingFile}</${MOVING_VAR}>`] : []), ...(extras ? [`  <${EXTRAS_VAR}>${extras}</${EXTRAS_VAR}>`] : []), ...(logos ? [`  <${LOGOS_VAR}>${logos}</${LOGOS_VAR}>`] : []), ...(backgrounds ? [`  <${BGS_VAR}>${backgrounds}</${BGS_VAR}>`] : []), ...Object.entries(designVars(design.palette)).flatMap(([k, v]) => [`  <${k}>${v}</${k}>`, ...(k === 'designAccent' ? (perConsole?.accent ?? []) : k === 'designAccentText' ? (perConsole?.text ?? []) : [])])];
  const markup = [`<!-- ${VARS_MARK} (${design.label}). The design's parts use these; change them in the Colours tab. -->`, '<variables>', ...body, '</variables>'].join('\n');
  const kids = root.children;
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    if (n.kind !== 'comment' || !entry.src.slice(n.start, n.end).includes(VARS_MARK)) continue;
    for (let j = i + 1; j < kids.length; j++) {
      const m = kids[j];
      if (m.kind === 'text' && entry.src.slice(m.start, m.end).trim() === '') continue;
      if (m.kind === 'element' && m.name === 'variables') return { file: entry, patch: patchReplaceSpan(entry.doc, n, m, markup) };
      break;
    }
  }
  return { file: entry, patch: patchInsertChild(entry.doc, root, markup, { first: true }) };
}

/** ChannelCraft's design or layout block for a view in theme.xml (its comment and <view>), if any. */
export function designBlock(project: ThemeProject, view: string): { comment: XNode; view: XElement } | null {
  const entry = project.entry;
  return entry?.doc.root ? findBlock(entry.doc.root.children, entry.src, view) : null;
}

function findBlock(children: XNode[], src: string, view: string): { comment: XNode; view: XElement } | null {
  for (let i = 0; i < children.length; i++) {
    const n = children[i];
    if (n.kind !== 'comment' || !src.slice(n.start, n.end).includes(MARK(view))) continue;
    for (let j = i + 1; j < children.length; j++) {
      const m = children[j];
      if (m.kind === 'text' && src.slice(m.start, m.end).trim() === '') continue;
      if (m.kind === 'element' && (m.name === 'view' || m.name === 'customView') && attr(m, 'name') === view) return { comment: n, view: m };
      break;
    }
  }
  return null;
}


// ---- readability ----

const channel = (h: string, i: number) => (parseInt(h.slice(i, i + 2), 16) || 0) / 255;
/** Relative luminance of an RRGGBB colour (WCAG). */
function luminance(h: string): number {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(channel(h, 0)) + 0.7152 * lin(channel(h, 2)) + 0.0722 * lin(channel(h, 4));
}
/** WCAG contrast ratio between two RRGGBB colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** An RRGGBBAA colour laid over an RRGGBB one. */
export function over(top: string, under: string): string {
  const a = top.length >= 8 ? parseInt(top.slice(6, 8), 16) / 255 : 1;
  return mix(under, top.slice(0, 6), a);
}
