// Moods (#63): one small shared list, so a design can suggest a moving background, a menu song,
// a scroll sound and a motion feel that suit it. Designs, moving backgrounds, songs and scroll
// sounds each get a few moods; two things match when they share moods (more shared ranks higher,
// and the design's first moods count most). Also meant for Surprise me (#74) and #64.

import type { Design } from './designs';
import type { MOTION_FEELS } from './depth';
import { designMoving } from './designMoving';
import { MOVING_BGS } from './movingBg';
import { MUSIC, SCROLL_SOUNDS } from './sounds';
import { myDesigns } from './designList.svelte';

export const MOODS = ['calm', 'cozy', 'cute', 'party', 'retro', 'neon', 'tech', 'space', 'spooky', 'ocean', 'speed', 'elegant', 'nature', 'winter'] as const;
export type Mood = (typeof MOODS)[number];

/** Built-in designs, most telling mood first. (Your own designs use their base design's.) */
export const DESIGN_MOODS: Record<string, Mood[]> = {
  cinema: ['elegant', 'calm'],
  shelf: ['cozy', 'elegant'],
  minimal: ['calm', 'elegant'],
  magazine: ['elegant', 'calm'],
  spotlight: ['elegant', 'party'],
  boardroom: ['tech', 'calm'],
  'clean-slate': ['calm', 'cute'],
  studio: ['cozy', 'elegant'],
  'bold-shapes': ['party', 'retro'],
  neon: ['neon', 'retro', 'party'],
  'arcade-marquee': ['retro', 'party'],
  esports: ['speed', 'neon', 'tech'],
  'boss-fight': ['speed', 'spooky'],
  'arcade-cabinet': ['retro', 'party'],
  'treasure-map': ['nature', 'retro'],
  'pit-lane': ['speed', 'party'],
  'soft-home': ['cozy', 'calm'],
  'channel-wall': ['cute', 'party'],
  candy: ['cute', 'party'],
  kawaii: ['cute', 'calm'],
  bubblegum: ['cute', 'party'],
  sakura: ['nature', 'cute', 'calm'],
  chalkboard: ['cozy', 'retro'],
  glass: ['elegant', 'calm', 'neon'],
  dashboard: ['tech', 'calm'],
  graphite: ['tech', 'elegant'],
  'cyber-terminal': ['tech', 'neon'],
  hologram: ['tech', 'space', 'neon'],
  circuit: ['tech', 'neon'],
  blueprint: ['tech', 'calm'],
  shonen: ['speed', 'party'],
  manga: ['party', 'cute'],
  'starry-night': ['space', 'calm', 'winter'],
  'magical-girl': ['cute', 'party'],
  'city-lights': ['neon', 'speed'],
  crt: ['retro', 'neon'],
  pixel: ['retro', 'party'],
  'cross-bar': ['calm', 'tech'],
  synthwave: ['neon', 'retro', 'speed'],
  handheld: ['retro', 'cute'],
  'retro-desktop': ['retro', 'tech'],
  'groovy-70s': ['cozy', 'retro'],
  'deep-sea': ['ocean', 'calm'],
  cosy: ['cozy', 'winter', 'nature'],
  nature: ['nature', 'calm', 'cute'],
  horror: ['spooky'],
  space: ['space', 'calm'],
  y2k: ['neon', 'party', 'retro'],
  comic: ['party', 'speed'],
  luxury: ['elegant'],
  vaporwave: ['neon', 'retro', 'calm'],
  'northern-lights': ['winter', 'calm', 'space'],
  'rainy-day': ['calm', 'cozy'],
  'pumpkin-night': ['spooky', 'party'],
  'snow-day': ['winter', 'cozy'],
  'arcade-night': ['retro', 'neon', 'party'],
  'beach-day': ['ocean', 'cute', 'nature'],
};

/** Moving backgrounds (scene ids in MOVING_BGS). */
export const SCENE_MOODS: Record<string, Mood[]> = {
  hearts: ['cute', 'party'],
  bubbles: ['cute', 'ocean', 'calm'],
  confetti: ['party'],
  balloons: ['party', 'cute'],
  sparkles: ['cute', 'elegant'],
  drift: ['calm', 'retro'],
  dots: ['cute', 'retro'],
  rings: ['calm', 'elegant'],
  fallingstars: ['space', 'calm'],
  ribbons: ['elegant', 'party'],
  planes: ['cozy', 'cute'],
  snow: ['winter', 'calm'],
  rain: ['calm', 'cozy'],
  clouds: ['calm', 'nature'],
  fireflies: ['nature', 'cozy'],
  leaves: ['nature', 'cozy'],
  petals: ['nature', 'cute'],
  waves: ['ocean', 'calm'],
  embers: ['cozy', 'winter'],
  seeds: ['nature', 'calm'],
  fog: ['spooky', 'calm'],
  butterflies: ['nature', 'cute'],
  grid: ['retro', 'neon'],
  warp: ['retro', 'tech'],
  vhs: ['retro'],
  static: ['retro', 'spooky'],
  checker: ['retro', 'speed'],
  lightlines: ['neon', 'speed'],
  pixelrain: ['retro', 'tech'],
  equalizer: ['party', 'neon'],
  marquee: ['retro', 'party'],
  tunnel: ['neon', 'space'],
  bounce: ['retro', 'tech'],
  bokeh: ['elegant', 'cozy'],
  aurora: ['winter', 'calm', 'space'],
  lava: ['retro', 'cozy'],
  colourdrift: ['calm', 'elegant'],
  sunburst: ['retro', 'party'],
  plasma: ['neon', 'retro'],
  ripples: ['calm', 'ocean', 'elegant'],
  flowlines: ['calm', 'elegant', 'tech'],
  kaleido: ['party', 'neon'],
  breathe: ['calm'],
  spiro: ['calm', 'retro'],
  stars: ['space', 'calm'],
  hyperspace: ['space', 'speed'],
  nebula: ['space', 'calm'],
  planets: ['space'],
  galaxy: ['space', 'calm'],
  asteroids: ['space'],
  comets: ['space', 'speed'],
  radar: ['tech'],
  eclipse: ['space', 'spooky'],
  starlayers: ['space', 'calm'],
  saucers: ['space', 'retro', 'cute'],
  coderain: ['tech', 'neon'],
  circuit: ['tech'],
  hexgrid: ['tech', 'neon'],
  datastream: ['tech', 'speed'],
  network: ['tech', 'calm'],
  hud: ['tech', 'space'],
  waveform: ['tech', 'retro'],
  scanner: ['tech'],
  glitch: ['tech', 'neon'],
  dotwave: ['calm', 'tech'],
  gears: ['tech', 'retro'],
  fireworks: ['party'],
  disco: ['party', 'retro'],
  spotlights: ['party', 'elegant'],
  streamers: ['party'],
  glitter: ['party', 'cute', 'elegant'],
  lasers: ['party', 'neon'],
  bunting: ['party', 'cute'],
  beat: ['party', 'neon'],
  lanterns: ['calm', 'cozy'],
  starburst: ['party', 'speed'],
  coins: ['retro', 'party'],
  bats: ['spooky'],
  ghosts: ['spooky', 'cute'],
  mist: ['spooky'],
  wisps: ['spooky', 'nature'],
  candles: ['cozy', 'spooky'],
  web: ['spooky'],
  moonclouds: ['spooky', 'calm'],
  eyes: ['spooky'],
  storm: ['spooky', 'speed'],
  runes: ['spooky', 'tech'],
  pumpkins: ['spooky', 'party'],
  caustics: ['ocean', 'calm'],
  jellyfish: ['ocean', 'calm'],
  fish: ['ocean'],
  seaweed: ['ocean', 'nature'],
  godrays: ['ocean', 'calm'],
  deepbubbles: ['ocean'],
  plankton: ['ocean', 'calm'],
  pond: ['nature', 'calm'],
  reef: ['ocean', 'cute'],
  whale: ['ocean', 'calm'],
  turtles: ['ocean', 'cute'],
  speedlines: ['speed'],
  road: ['retro', 'neon', 'speed'],
  streaks: ['speed'],
  zoom: ['speed', 'party'],
  flag: ['speed'],
  sparks: ['speed', 'party'],
  arcs: ['tech', 'speed'],
  energy: ['tech', 'speed'],
  stripes: ['speed', 'retro'],
  shockwave: ['speed'],
  nightdrive: ['neon', 'speed'],
};

/** Menu songs (ids in MUSIC). */
export const SONG_MOODS: Record<string, Mood[]> = {
  chiptune: ['retro', 'party', 'speed'],
  synthwave: ['neon', 'speed', 'tech'],
  lofi: ['cozy', 'calm', 'winter'],
  ambient: ['calm', 'space', 'ocean', 'winter'],
  jazz: ['elegant', 'cozy', 'retro'],
  island: ['ocean', 'nature', 'cute', 'party'],
  spooky: ['spooky'],
  fantasy: ['nature', 'cute', 'calm'],
};

/** Scroll sounds (ids in SCROLL_SOUNDS). Soft click is the one when nothing shares a mood. */
export const SOUND_MOODS: Record<string, Mood[]> = {
  click: ['calm', 'elegant'],
  tick: ['cozy', 'nature'],
  blip: ['retro'],
  pop: ['cute', 'party'],
  chime: ['winter', 'elegant', 'cute'],
  swish: ['speed', 'calm'],
  coin: ['retro', 'party'],
  typewriter: ['cozy', 'retro'],
  zap: ['space', 'tech', 'neon'],
  marimba: ['nature', 'ocean', 'calm'],
  switch: ['tech', 'elegant'],
  thump: ['spooky', 'speed'],
  pluck: ['cozy', 'nature'],
};

const CALM: Mood[] = ['calm', 'cozy', 'elegant', 'winter', 'ocean'];
const LIVELY: Mood[] = ['party', 'cute', 'speed', 'retro'];

/** A design's moods: its own, or (for one you saved) its base design's. */
export function designMoods(d: Design): Mood[] {
  return DESIGN_MOODS[d.id] ?? DESIGN_MOODS[myDesigns.list.find((s) => s.id === d.id)?.base ?? ''] ?? [];
}

/** How well something with `moods` suits a design with `want`: shared moods, the design's first counting most. */
function score(want: Mood[], moods: Mood[]): number {
  return want.reduce((s, m, i) => s + (moods.includes(m) ? 10 - i : 0), 0);
}

/** Ids ranked best first; ties keep the list's order. Things sharing no mood are left out. */
function ranked(want: Mood[], table: Record<string, Mood[]>, ids: string[]): string[] {
  return ids
    .map((id, i) => ({ id, i, s: score(want, table[id] ?? []) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.id);
}

export interface Suggestions {
  /** Moving background scene ids, the design's own pick first. */
  moving: string[];
  songs: string[];
  sounds: string[];
  motion: keyof typeof MOTION_FEELS;
  /** Its moods, most telling first, for "Picked because it's cozy and retro." */
  moods: Mood[];
}

/** What goes well with a design, best first in each list. */
export function suggestionsFor(d: Design): Suggestions {
  const want = designMoods(d);
  const own = designMoving(d)?.id;
  const moving = ranked(want, SCENE_MOODS, MOVING_BGS.map((b) => b.id));
  const sounds = ranked(want, SOUND_MOODS, SCROLL_SOUNDS.map((s) => s.id));
  const first = want.find((m) => CALM.includes(m) || LIVELY.includes(m));
  return {
    moving: own ? [own, ...moving.filter((id) => id !== own)] : moving,
    songs: ranked(want, SONG_MOODS, MUSIC.map((s) => s.id)),
    sounds: sounds.length ? sounds : ['click'],
    motion: !first ? 'normal' : CALM.includes(first) ? 'calm' : 'lively',
    moods: want,
  };
}

/** "cozy and retro", "calm, cozy and winter". */
export function moodWords(moods: Mood[]): string {
  const w = moods.slice(0, 3);
  return w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`;
}
