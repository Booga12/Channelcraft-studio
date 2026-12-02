// Each design's own moving background (#68): one hand-picked scene, drawn in the design's colors.
// `on`: it comes on when the design is applied. Off for the designs whose look IS their drawn
// picture (the video would hide it): there it's only the first suggestion (#63).

import type { Design } from './designs';
import { MOVING_BGS } from './movingBg';

export interface DesignMoving {
  /** A scene id in MOVING_BGS. */
  id: string;
  /** Comes on when the design is applied. */
  on: boolean;
}

export const DESIGN_MOVING: Record<string, DesignMoving> = {
  'cinema': { id: 'colourdrift', on: true },
  'shelf': { id: 'bokeh', on: true },
  'minimal': { id: 'breathe', on: true },
  'magazine': { id: 'ribbons', on: true },
  'spotlight': { id: 'spotlights', on: true },
  'boardroom': { id: 'network', on: true },
  'clean-slate': { id: 'rings', on: true },
  'studio': { id: 'lightlines', on: true },
  'neon': { id: 'grid', on: true },
  'arcade-marquee': { id: 'marquee', on: true },
  'esports': { id: 'hexgrid', on: true },
  'boss-fight': { id: 'sparks', on: true },
  'soft-home': { id: 'bubbles', on: true },
  'channel-wall': { id: 'dots', on: true },
  'candy': { id: 'hearts', on: true },
  'kawaii': { id: 'sparkles', on: true },
  'bubblegum': { id: 'balloons', on: true },
  'sakura': { id: 'petals', on: true },
  'glass': { id: 'ripples', on: true },
  'dashboard': { id: 'dotwave', on: true },
  'graphite': { id: 'flowlines', on: true },
  'cyber-terminal': { id: 'coderain', on: true },
  'hologram': { id: 'hud', on: true },
  'circuit': { id: 'circuit', on: true },
  'shonen': { id: 'speedlines', on: true },
  'starry-night': { id: 'fallingstars', on: true },
  'magical-girl': { id: 'glitter', on: true },
  'city-lights': { id: 'nightdrive', on: true },
  'crt': { id: 'vhs', on: true },
  'pixel': { id: 'pixelrain', on: true },
  'cross-bar': { id: 'waves', on: true },
  'synthwave': { id: 'road', on: true },
  'handheld': { id: 'warp', on: true },
  'deep-sea': { id: 'jellyfish', on: true },
  'horror': { id: 'mist', on: true },
  'space': { id: 'planets', on: true },
  'vaporwave': { id: 'tunnel', on: true },
  'northern-lights': { id: 'aurora', on: true },
  'rainy-day': { id: 'rain', on: true },
  'bold-shapes': { id: 'drift', on: false },
  'arcade-cabinet': { id: 'coins', on: false },
  'treasure-map': { id: 'clouds', on: false },
  'pit-lane': { id: 'flag', on: false },
  'chalkboard': { id: 'planes', on: false },
  'blueprint': { id: 'gears', on: false },
  'manga': { id: 'zoom', on: false },
  'retro-desktop': { id: 'bounce', on: false },
  'groovy-70s': { id: 'lava', on: false },
  'cosy': { id: 'embers', on: false },
  'nature': { id: 'butterflies', on: false },
  'y2k': { id: 'kaleido', on: false },
  'comic': { id: 'starburst', on: false },
  'luxury': { id: 'sunburst', on: false },
  // Seasonal (#64).
  'pumpkin-night': { id: 'pumpkins', on: true },
  'snow-day': { id: 'snow', on: true },
  'arcade-night': { id: 'coins', on: true },
  'beach-day': { id: 'waves', on: true },
};

/** A design's own moving background: saved with it (My designs), else the hand-pick. */
export function designMoving(d: Design): DesignMoving | null {
  const m = d.movingBg ?? DESIGN_MOVING[d.id];
  return m && MOVING_BGS.some((b) => b.id === m.id) ? m : null;
}

/** The scene's name, e.g. "Aurora". */
export const movingLabel = (id: string) => MOVING_BGS.find((b) => b.id === id)?.label ?? id;

/** The line saying which moving background a design brings ("Moving background: Aurora."). */
export function designMovingText(d: Design): string {
  const m = designMoving(d);
  if (!m) return '';
  return m.on ? `Moving background: ${movingLabel(m.id)}.` : `Moving background: ${movingLabel(m.id)}, off at first, so its own picture shows.`;
}
