// Full-screen artwork for designs: the background picture and the floating decorations
// (sparkles, hearts, bolts...). Both are written as PNG, drawn here as SVG source, so they can
// use patterns and gradients RetroBat's own SVG renderer can't draw.

import type { Palette6 } from './designs';

export type Background =
  | 'gradient' | 'grid' | 'scanlines' | 'waves' | 'stripes' | 'sunset' | 'dots' | 'plain' | 'glass' | 'pixels' | 'rays' | 'aurora'
  | 'diagonal' | 'blobs' | 'bokeh' | 'hex' | 'embers' | 'carpet' | 'hearts' | 'confetti' | 'petals' | 'code' | 'holo' | 'circuit'
  | 'speedlines' | 'halftone' | 'stars' | 'space' | 'wood' | 'hills' | 'fog' | 'chrome' | 'artdeco' | 'vapor' | 'manga'
  | 'desktop' | 'northern' | 'rain' | 'blueprint' | 'skyline' | 'treasure' | 'bold' | 'chalk' | 'racing' | 'groovy';

export type Deco = 'sparkles' | 'hearts' | 'stars' | 'bubbles' | 'bolts' | 'shapes' | 'petals' | 'leaves' | 'bats' | 'diamonds' | 'bursts' | 'planets' | 'pumpkins' | 'snowflakes';

/** What the artwork needs from a design. */
export interface ArtSource {
  id: string;
  palette: Palette6;
  background: Background;
  /** A second accent for two-colour art (sun gradients, confetti...). */
  accent2?: string;
  deco?: Deco;
  /** Decoration colours; the accents and text colour when not given. */
  decoColors?: string[];
  /** Body of the desktop windows and the taskbar (Retro Desktop's putty gray); a shade of the background when not given. */
  windowColor?: string;
  /** The hills background in colours of its own (seasonal designs, #64): the hills, the sun or moon glow, and whether clouds float by. The accents when not given. */
  hills?: { color: string; sun?: string; clouds?: boolean };
}

export const W = 1920;
export const H = 1080;
export const hex = (c: string) => `#${c.slice(0, 6)}`;
export const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
const f = (n: number) => (Math.round(n * 10) / 10).toString();

/** Mixes two RRGGBB colours (t = 0 gives a). */
export function mixHex(a: string, b: string, t: number): string {
  const ch = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16) || 0;
  return [0, 2, 4].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** The same pseudo-random numbers every time for the same seed, so artwork never changes by itself. */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let s = h >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const accent2Of = (a: ArtSource) => hex(a.accent2 ?? mixHex(a.palette.accent, a.palette.text, 0.45));

function linear(id: string, stops: [number, string, number?][], x2 = 0, y2 = 1, x1 = 0, y1 = 0) {
  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, op]) => `<stop offset="${o}" stop-color="${c}"${op === undefined ? '' : ` stop-opacity="${op}"`}/>`).join('')}</linearGradient>`;
}
function radial(id: string, color: string, op: number, cx = 0.5, cy = 0.5, r = 0.5) {
  return `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0" stop-color="${color}" stop-opacity="${op}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
}
const vignette = (op = 0.4) => `<defs><radialGradient id="vg" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${op}"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#vg)"/>`;

/** A perspective floor of lines from a horizon down to the bottom edge. */
function floorGrid(horizon: number, color: string, op: number, rows = 12) {
  const lines: string[] = [];
  for (let i = -20; i <= 20; i++) lines.push(`<line x1="${W / 2 + i * 40}" y1="${horizon}" x2="${W / 2 + i * 260}" y2="${H}"/>`);
  for (let k = 0; k < rows; k++) {
    const y = horizon + Math.pow(k / (rows - 1), 2) * (H - horizon);
    lines.push(`<line x1="0" y1="${f(y)}" x2="${W}" y2="${f(y)}"/>`);
  }
  return `<g stroke="${color}" stroke-opacity="${op}" stroke-width="2">${lines.join('')}</g>`;
}

/** A striped sun on the horizon. */
function sun(cx: number, cy: number, r: number, top: string, bottom: string, sky: string) {
  const bands: string[] = [];
  for (let i = 0; i < 7; i++) bands.push(`<rect x="${cx - r}" y="${f(cy + r * 0.05 + i * r * 0.115)}" width="${r * 2}" height="${f(r * (0.03 + i * 0.008))}" fill="${sky}"/>`);
  return `<defs>${linear('sun', [[0, top], [1, bottom]])}</defs><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#sun)"/>${bands.join('')}`;
}

// ---- shapes (unit size, centred on 0 0) ----

const SPARKLE = 'M0 -1C0.12 -0.12 0.12 -0.12 1 0C0.12 0.12 0.12 0.12 0 1C-0.12 0.12 -0.12 0.12 -1 0C-0.12 -0.12 -0.12 -0.12 0 -1Z';
const HEART = 'M0 -0.35C0 -0.75 -0.5 -0.75 -0.5 -0.4C-0.5 -0.1 0 0.1 0 0.5C0 0.1 0.5 -0.1 0.5 -0.4C0.5 -0.75 0 -0.75 0 -0.35Z';
const BOLT = 'M0.2 -1L-0.5 0.15L-0.05 0.15L-0.25 1L0.5 -0.2L0.05 -0.2Z';
const PETAL = 'M0 -1C0.6 -0.6 0.6 0.4 0 1C-0.6 0.4 -0.6 -0.6 0 -1Z';
const BAT = 'M0 -0.2C0.2 -0.5 0.5 -0.5 1 -0.6C0.8 -0.3 0.85 -0.1 0.9 0.15C0.7 0 0.5 0.05 0.35 0.25C0.25 0.1 0.1 0.1 0 0.3C-0.1 0.1 -0.25 0.1 -0.35 0.25C-0.5 0.05 -0.7 0 -0.9 0.15C-0.85 -0.1 -0.8 -0.3 -1 -0.6C-0.5 -0.5 -0.2 -0.5 0 -0.2Z';
const DIAMOND = 'M0 -1L0.7 0L0 1L-0.7 0Z';
const SQUIGGLE = 'M-1 0C-0.75 -0.5 -0.5 -0.5 -0.25 0S0.25 0.5 0.5 0S0.85 -0.5 1 -0.2';
const TRIANGLE = 'M0 -0.9L0.85 0.6L-0.85 0.6Z';
const PLUS = 'M-0.25 -1H0.25V-0.25H1V0.25H0.25V1H-0.25V0.25H-1V-0.25H-0.25Z';

function starPath(points: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 ? inner : 1;
    pts.push(`${(Math.cos(a) * r).toFixed(3)} ${(Math.sin(a) * r).toFixed(3)}`);
  }
  return `M${pts.join('L')}Z`;
}
const STAR = starPath(5, 0.45);
/** A unit shape's path (absolute commands only) drawn `k` times bigger. */
const scaled = (d: string, k: number) => d.replace(/-?\d*\.?\d+/g, (n) => f(Number(n) * k));
const BURST = starPath(12, 0.64);
// Six arms, each with a pair of little branches.
const SNOWFLAKE = [0, 1, 2, 3, 4, 5]
  .map((k) => {
    const a = (Math.PI / 3) * k;
    const pt = (r: number, da = 0) => `${(Math.sin(a + da) * r).toFixed(3)} ${(-Math.cos(a + da) * r).toFixed(3)}`;
    return `M0 0L${pt(1)}M${pt(0.55)}L${pt(0.8, 0.45)}M${pt(0.55)}L${pt(0.8, -0.45)}`;
  })
  .join('');

/** Sprinkles of a decoration round the edges of the screen, clear of the clock and help bar. */
export function decoSvg(a: ArtSource): string | null {
  if (!a.deco) return null;
  const p = a.palette;
  const rnd = rng(`${a.id}:${a.deco}`);
  const colours = (a.decoColors?.length ? a.decoColors : [p.accent, a.accent2 ?? mixHex(p.accent, p.text, 0.45), p.text]).map(hex);
  const spots: [number, number][] = [];
  for (let tries = 0; spots.length < 15 && tries < 600; tries++) {
    const x = rnd();
    const y = rnd();
    const edge = x < 0.1 || x > 0.9 || y < 0.12 || y > 0.86;
    if (!edge && rnd() > 0.06) continue;
    if ((x > 0.82 && y < 0.11) || (x < 0.42 && y > 0.92)) continue;
    if (spots.some(([sx, sy]) => Math.hypot((sx - x) * W, (sy - y) * H) < 130)) continue;
    spots.push([x, y]);
  }
  const out: string[] = [];
  spots.forEach(([x, y], i) => {
    const s = 14 + rnd() * 30;
    const rot = Math.round(rnd() * 360);
    const c = colours[i % colours.length];
    const op = (0.5 + rnd() * 0.4).toFixed(2);
    const at = `transform="translate(${f(x * W)} ${f(y * H)}) rotate(${rot}) scale(${f(s)})"`;
    const fill = (d: string, extra = '') => out.push(`<path d="${d}" fill="${c}" fill-opacity="${op}" ${at}${extra}/>`);
    const line = (d: string, w = 0.16) => out.push(`<path d="${d}" fill="none" stroke="${c}" stroke-opacity="${op}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${at}/>`);
    switch (a.deco) {
      case 'sparkles':
        fill(SPARKLE);
        break;
      case 'hearts':
        fill(HEART);
        break;
      case 'stars':
        if (i % 3) fill(STAR);
        else fill(SPARKLE);
        break;
      case 'bubbles':
        out.push(`<g ${at} opacity="${op}"><circle r="1" fill="${c}" fill-opacity="0.12" stroke="${c}" stroke-width="0.1"/><path d="M-0.55 -0.35A0.65 0.65 0 0 1 -0.2 -0.62" fill="none" stroke="#fff" stroke-width="0.12" stroke-linecap="round"/></g>`);
        break;
      case 'bolts':
        fill(BOLT);
        break;
      case 'shapes':
        [() => line(TRIANGLE), () => line(SQUIGGLE, 0.22), () => fill(PLUS), () => out.push(`<circle r="0.8" fill="none" stroke="${c}" stroke-opacity="${op}" stroke-width="0.22" ${at}/>`)][i % 4]();
        break;
      case 'petals':
        fill(PETAL);
        break;
      case 'leaves':
        fill(PETAL);
        line('M0 -0.8L0 0.8', 0.08);
        break;
      case 'bats':
        fill(BAT);
        break;
      case 'diamonds':
        line(DIAMOND, 0.1);
        if (i % 2) out.push(`<path d="${DIAMOND}" fill="${c}" fill-opacity="${op}" transform="translate(${f(x * W)} ${f(y * H)}) rotate(${rot}) scale(${f(s * 0.45)})"/>`);
        break;
      case 'bursts':
        out.push(`<path d="${BURST}" fill="${c}" fill-opacity="${op}" stroke="#000" stroke-opacity="0.6" stroke-width="0.08" ${at}/>`);
        break;
      case 'planets':
        out.push(`<g ${at} opacity="${op}"><circle r="0.7" fill="${c}"/><ellipse rx="1.15" ry="0.3" fill="none" stroke="${c}" stroke-width="0.1" transform="rotate(-20)"/></g>`);
        break;
      case 'pumpkins': {
        // Upright-ish (a little tilt), with ribs and a short stem.
        const tilt = (rot % 40) - 20;
        out.push(
          `<g transform="translate(${f(x * W)} ${f(y * H)}) rotate(${tilt}) scale(${f(s)})" opacity="${op}"><ellipse cx="-0.42" cy="0.1" rx="0.5" ry="0.72" fill="${c}"/><ellipse cx="0.42" cy="0.1" rx="0.5" ry="0.72" fill="${c}"/><ellipse cy="0.1" rx="0.52" ry="0.78" fill="${c}"/><path d="M0 -0.62V0.85M-0.42 -0.55Q-0.62 0.1 -0.42 0.78M0.42 -0.55Q0.62 0.1 0.42 0.78" fill="none" stroke="#000" stroke-opacity="0.22" stroke-width="0.07"/><path d="M-0.08 -0.62L-0.04 -1.02L0.14 -1.0L0.08 -0.62Z" fill="#4E7A23"/></g>`,
        );
        break;
      }
      case 'snowflakes':
        line(SNOWFLAKE, 0.11);
        break;
    }
  });
  return svg(W, H, out.join(''));
}

/** The background picture. */
export function backgroundSvg(a: ArtSource): string {
  const p = a.palette;
  const bg = hex(p.bg);
  const bg2 = hex(p.bg2);
  const ac = hex(p.accent);
  const a2 = accent2Of(a);
  const tx = hex(p.text);
  const rnd = rng(`${a.id}:${a.background}`);
  const full = (fill: string, extra = '') => `<rect width="${W}" height="${H}" fill="${fill}"${extra}/>`;
  switch (a.background) {
    case 'grid':
      return svg(W, H, `<defs>${linear('s', [[0, bg], [0.58, bg2], [1, bg]])}</defs>${full('url(#s)')}${floorGrid(H * 0.58, ac, 0.45)}<rect y="${H * 0.575}" width="${W}" height="4" fill="${a2}" opacity="0.8"/>`);
    case 'scanlines':
      return svg(W, H, `<defs><radialGradient id="g" cx="0.5" cy="0.45" r="0.75"><stop offset="0" stop-color="${bg2}"/><stop offset="1" stop-color="${bg}"/></radialGradient></defs>${full('url(#g)')}`);
    case 'waves': {
      const wave = (y: number, amp: number, o: number, op: number) => {
        let d = `M0 ${y}`;
        for (let x = 0; x <= W; x += 40) d += ` L${x} ${f(y + Math.sin(x / 260 + o) * amp)}`;
        return `<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="${op}" stroke-width="3"/>`;
      };
      return svg(W, H, `<defs>${linear('b', [[0, bg2], [1, bg]], 1, 1)}${radial('gl', ac, 0.25, 0.5, 0.6, 0.6)}</defs>${full('url(#b)')}${full('url(#gl)')}${wave(H * 0.55, 60, 0, 0.4)}${wave(H * 0.58, 45, 1.3, 0.3)}${wave(H * 0.61, 70, 2.1, 0.25)}${wave(H * 0.64, 35, 3.4, 0.35)}${wave(H * 0.67, 55, 4.2, 0.18)}`);
    }
    case 'stripes':
      return svg(W, H, `<defs><pattern id="st" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(-20)"><rect width="40" height="40" fill="${bg}"/><rect width="40" height="14" fill="${bg2}"/></pattern>${radial('gl', '#ffffff', 0.5, 0.3, 0.2, 0.6)}</defs>${full('url(#st)')}${full('url(#gl)')}`);
    case 'sunset':
      return svg(W, H, `<defs>${linear('sky', [[0, bg], [0.62, bg2], [1, '#ff5f7e']])}</defs>${full('url(#sky)')}${sun(960, 610, 300, '#ffd23d', '#ff3d8b', bg)}<rect y="${H * 0.66}" width="${W}" height="${H * 0.34}" fill="${bg}" opacity="0.94"/>${floorGrid(H * 0.66, ac, 0.5, 9)}`);
    case 'dots':
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}<pattern id="d" width="36" height="36" patternUnits="userSpaceOnUse"><circle cx="9" cy="9" r="4" fill="${ac}" fill-opacity="0.16"/><circle cx="27" cy="27" r="4" fill="${a2}" fill-opacity="0.14"/></pattern></defs>${full('url(#g)')}${full('url(#d)')}`);
    case 'glass':
      return svg(W, H, `<defs>${radial('a', bg2, 1, 0.2, 0.2, 0.6)}${radial('c', a2, 0.55, 0.85, 0.85, 0.55)}${radial('e', ac, 0.3, 0.6, 0.1, 0.4)}</defs>${full(bg)}${full('url(#a)')}${full('url(#c)')}${full('url(#e)')}`);
    case 'pixels': {
      const blocks: string[] = [];
      for (let i = 0; i < 80; i++) blocks.push(`<rect x="${Math.floor(rnd() * 48) * 40}" y="${Math.floor(rnd() * 27) * 40}" width="40" height="40" fill="${i % 7 ? bg2 : ac}" fill-opacity="${i % 7 ? 1 : 0.35}"/>`);
      return svg(W, H, `${full(bg)}${blocks.join('')}`);
    }
    case 'rays': {
      const beams: string[] = [];
      for (let i = -6; i <= 6; i++) beams.push(`<path d="M${W / 2 - 30} -20 L${W / 2 + 30} -20 L${W / 2 + i * 260 + 120} ${H} L${W / 2 + i * 260 - 120} ${H} Z" fill="${ac}" fill-opacity="${(0.08 - Math.abs(i) * 0.009).toFixed(3)}"/>`);
      return svg(W, H, `<defs><radialGradient id="r" cx="0.5" cy="0" r="1"><stop offset="0" stop-color="${bg2}"/><stop offset="1" stop-color="${bg}"/></radialGradient>${radial('fl', ac, 0.2, 0.5, 0.55, 0.4)}</defs>${full('url(#r)')}${beams.join('')}${full('url(#fl)')}`);
    }
    case 'aurora': {
      const band = (y: number, amp: number, o: number, op: number, c: string) => {
        let d = `M0 ${y}`;
        for (let x = 0; x <= W; x += 60) d += ` L${x} ${f(y + Math.sin(x / 300 + o) * amp)}`;
        return `<path d="${d} L${W} ${H} L0 ${H} Z" fill="${c}" fill-opacity="${op}"/>`;
      };
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}</defs>${full('url(#g)')}${band(H * 0.3, 40, 0, 0.06, a2)}${band(H * 0.45, 55, 1.7, 0.06, ac)}${band(H * 0.62, 35, 3.1, 0.07, ac)}${band(H * 0.78, 30, 4.4, 0.06, a2)}`);
    }
    case 'diagonal':
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}<pattern id="dl" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="2" height="28" fill="${tx}" fill-opacity="0.035"/></pattern></defs>${full('url(#g)')}${full('url(#dl)')}<path d="M${W * 0.64} 0H${W * 0.82}L${W * 0.5} ${H}H${W * 0.32}Z" fill="${ac}" fill-opacity="0.08"/><path d="M${W * 0.86} 0H${W * 0.89}L${W * 0.57} ${H}H${W * 0.54}Z" fill="${a2}" fill-opacity="0.14"/>`);
    case 'blobs':
      return svg(W, H, `<defs>${radial('b1', ac, 0.28, 0.85, 0.1, 0.45)}${radial('b2', a2, 0.24, 0.1, 0.9, 0.5)}${radial('b3', bg2, 1, 0.45, 0.4, 0.6)}</defs>${full(bg)}${full('url(#b3)')}${full('url(#b1)')}${full('url(#b2)')}`);
    case 'bokeh': {
      const dots: string[] = [];
      for (let i = 0; i < 46; i++) dots.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(20 + rnd() * rnd() * 130)}" fill="url(#${i % 3 ? 'k1' : 'k2'})" opacity="${(0.25 + rnd() * 0.6).toFixed(2)}"/>`);
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}<radialGradient id="k1"><stop offset="0" stop-color="${ac}" stop-opacity="0.45"/><stop offset="0.75" stop-color="${ac}" stop-opacity="0.22"/><stop offset="1" stop-color="${ac}" stop-opacity="0"/></radialGradient><radialGradient id="k2"><stop offset="0" stop-color="${a2}" stop-opacity="0.4"/><stop offset="0.75" stop-color="${a2}" stop-opacity="0.2"/><stop offset="1" stop-color="${a2}" stop-opacity="0"/></radialGradient></defs>${full('url(#g)')}${dots.join('')}${vignette(0.45)}`);
    }
    case 'hex': {
      const s = 30;
      const hexPath = (cx: number, cy: number) => `M${[0, 1, 2, 3, 4, 5].map((k) => `${f(cx + Math.cos((Math.PI / 3) * k - Math.PI / 2) * s)} ${f(cy + Math.sin((Math.PI / 3) * k - Math.PI / 2) * s)}`).join('L')}Z`;
      const w = Math.sqrt(3) * s;
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}<pattern id="hx" width="${f(w)}" height="${s * 3}" patternUnits="userSpaceOnUse"><path d="${hexPath(w / 2, s)}${hexPath(0, s * 2.5)}${hexPath(w, s * 2.5)}" fill="none" stroke="${ac}" stroke-opacity="0.12" stroke-width="2"/></pattern>${radial('gl', ac, 0.35, 0.05, 0.95, 0.55)}${radial('g2', a2, 0.25, 0.95, 0.05, 0.45)}</defs>${full('url(#g)')}${full('url(#hx)')}${full('url(#gl)')}${full('url(#g2)')}<path d="M${W * 0.7} 0H${W * 0.76}L${W * 0.58} ${H}H${W * 0.52}Z" fill="${a2}" fill-opacity="0.1"/>`);
    }
    case 'embers': {
      const sparks: string[] = [];
      const hot = ['#ffd27a', ac, a2];
      for (let i = 0; i < 130; i++) sparks.push(`<circle cx="${f(rnd() * W)}" cy="${f(H * (1 - rnd() * rnd()))}" r="${f(1.2 + rnd() * 4)}" fill="${hot[i % 3]}" opacity="${(0.25 + rnd() * 0.7).toFixed(2)}"/>`);
      return svg(W, H, `<defs>${linear('g', [[0, bg], [0.6, bg2], [1, ac]])}${radial('heat', ac, 0.5, 0.5, 1.05, 0.65)}</defs>${full('url(#g)')}${full('url(#heat)')}${sparks.join('')}${vignette(0.5)}`);
    }
    case 'carpet': {
      const t = 160;
      return svg(W, H, `<defs><pattern id="cp" width="${t}" height="${t}" patternUnits="userSpaceOnUse"><path d="M20 30L40 64H0Z" fill="${ac}" fill-opacity="0.55"/><circle cx="110" cy="40" r="16" fill="none" stroke="${a2}" stroke-opacity="0.6" stroke-width="6"/><path d="M60 120C75 100 90 140 105 120S135 100 150 120" fill="none" stroke="${tx}" stroke-opacity="0.35" stroke-width="6" stroke-linecap="round"/><path d="M28 104h8v-8h8v8h8v8h-8v8h-8v-8h-8Z" fill="${a2}" fill-opacity="0.5"/><circle cx="140" cy="150" r="5" fill="${ac}" fill-opacity="0.5"/><circle cx="80" cy="80" r="4" fill="${tx}" fill-opacity="0.35"/></pattern></defs>${full(bg)}${full('url(#cp)')}${full(bg, ' fill-opacity="0.45"')}${vignette(0.55)}`);
    }
    case 'hearts':
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}<pattern id="hp" width="96" height="96" patternUnits="userSpaceOnUse"><path d="${HEART}" fill="${ac}" fill-opacity="0.16" transform="translate(24 24) scale(18)"/><circle cx="72" cy="72" r="5" fill="${a2}" fill-opacity="0.22"/><path d="${SPARKLE}" fill="#ffffff" fill-opacity="0.5" transform="translate(72 22) scale(6)"/></pattern>${radial('gl', '#ffffff', 0.55, 0.5, 0.35, 0.6)}</defs>${full('url(#g)')}${full('url(#hp)')}${full('url(#gl)')}`);
    case 'confetti': {
      const bits: string[] = [];
      const cs = [ac, a2, '#ffd84d', tx];
      for (let i = 0; i < 150; i++) {
        const x = f(rnd() * W);
        const y = f(rnd() * H);
        const c = cs[i % cs.length];
        const op = (0.35 + rnd() * 0.5).toFixed(2);
        bits.push(i % 3 ? `<rect x="-6" y="-3" width="${f(8 + rnd() * 10)}" height="${f(4 + rnd() * 4)}" rx="2" fill="${c}" opacity="${op}" transform="translate(${x} ${y}) rotate(${Math.round(rnd() * 180)})"/>` : `<circle cx="${x}" cy="${y}" r="${f(3 + rnd() * 4)}" fill="${c}" opacity="${op}"/>`);
      }
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}${radial('gl', '#ffffff', 0.4, 0.5, 0.45, 0.55)}</defs>${full('url(#g)')}${full('url(#gl)')}${bits.join('')}`);
    }
    case 'petals': {
      const bits: string[] = [];
      for (let i = 0; i < 6; i++) bits.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(160 + rnd() * 200)}" fill="url(#bl)"/>`);
      for (let i = 0; i < 80; i++) bits.push(`<path d="${PETAL}" fill="${i % 4 ? ac : '#ffffff'}" fill-opacity="${(0.25 + rnd() * 0.5).toFixed(2)}" transform="translate(${f(rnd() * W)} ${f(rnd() * H)}) rotate(${Math.round(rnd() * 360)}) scale(${f(7 + rnd() * 9)} ${f(9 + rnd() * 10)})"/>`);
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}${radial('bl', ac, 0.22)}</defs>${full('url(#g)')}${bits.join('')}`);
    }
    case 'code': {
      const glyphs = '01アイウエオカキクケコサシスセソ<>/{}[]=+*#$%&ABCDEF'.split('');
      const cols: string[] = [];
      for (let x = 12; x < W; x += 34) {
        const len = 6 + Math.floor(rnd() * 22);
        const start = Math.floor(rnd() * 34) - 6;
        const op = 0.05 + rnd() * 0.28;
        for (let k = 0; k < len; k++) {
          const y = (start + k) * 30;
          if (y < 0 || y > H) continue;
          const last = k === len - 1;
          cols.push(`<text x="${x}" y="${y}" fill="${last ? tx : ac}" fill-opacity="${(last ? Math.min(0.9, op * 3) : op * (0.35 + (0.65 * k) / len)).toFixed(2)}">${glyphs[Math.floor(rnd() * glyphs.length)].replace('&', '&amp;').replace('<', '&lt;')}</text>`);
        }
      }
      return svg(W, H, `<defs>${radial('gl', ac, 0.12, 0.5, 0.5, 0.7)}</defs>${full(bg)}${full('url(#gl)')}<g font-family="Consolas, 'Courier New', monospace" font-size="24">${cols.join('')}</g>${vignette(0.6)}`);
    }
    case 'holo': {
      const rings: string[] = [];
      for (let i = 1; i <= 6; i++) rings.push(`<circle cx="${W / 2}" cy="${H * 0.42}" r="${i * 120}" fill="none" stroke="${ac}" stroke-opacity="${(0.16 - i * 0.02).toFixed(2)}" stroke-width="${i % 2 ? 2 : 1}"${i % 2 ? '' : ' stroke-dasharray="10 14"'}/>`);
      return svg(W, H, `<defs>${linear('g', [[0, bg], [0.62, bg2], [1, bg]])}<pattern id="sl" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="2" fill="${ac}" fill-opacity="0.05"/></pattern>${radial('gl', ac, 0.25, 0.5, 0.42, 0.45)}</defs>${full('url(#g)')}${full('url(#gl)')}${rings.join('')}${floorGrid(H * 0.66, ac, 0.3, 10)}${full('url(#sl)')}`);
    }
    case 'circuit': {
      const traces: string[] = [];
      const step = 40;
      for (let i = 0; i < 46; i++) {
        let x = Math.floor(rnd() * (W / step)) * step;
        let y = Math.floor(rnd() * (H / step)) * step;
        let d = `M${x} ${y}`;
        let dir = Math.floor(rnd() * 4);
        const segs = 2 + Math.floor(rnd() * 4);
        for (let k = 0; k < segs; k++) {
          const len = step * (1 + Math.floor(rnd() * 5));
          const diag = k > 0 && rnd() < 0.4;
          const dx = [1, 0, -1, 0][dir] * len;
          const dy = [0, 1, 0, -1][dir] * len;
          if (diag) {
            x += dx + (dir % 2 ? len : 0) * (rnd() < 0.5 ? 1 : -1);
            y += dy + (dir % 2 ? 0 : len) * (rnd() < 0.5 ? 1 : -1);
          } else {
            x += dx;
            y += dy;
          }
          d += ` L${x} ${y}`;
          dir = (dir + (rnd() < 0.5 ? 1 : 3)) % 4;
        }
        traces.push(`<path d="${d}" fill="none" stroke="${i % 5 ? ac : a2}" stroke-opacity="${(0.12 + rnd() * 0.2).toFixed(2)}" stroke-width="3" stroke-linejoin="round"/><circle cx="${x}" cy="${y}" r="6" fill="${bg}" stroke="${i % 5 ? ac : a2}" stroke-opacity="0.4" stroke-width="3"/>`);
      }
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}${radial('gl', ac, 0.18, 0.7, 0.3, 0.5)}</defs>${full('url(#g)')}${full('url(#gl)')}${traces.join('')}${vignette(0.5)}`);
    }
    case 'speedlines': {
      const cx = W * 0.62;
      const cy = H * 0.45;
      const lines: string[] = [];
      for (let i = 0; i < 110; i++) {
        const a = rnd() * Math.PI * 2;
        const w = 0.004 + rnd() * 0.012;
        const r0 = 300 + rnd() * 260;
        const R = 1500;
        lines.push(`<path d="M${f(cx + Math.cos(a - w) * R)} ${f(cy + Math.sin(a - w) * R)}L${f(cx + Math.cos(a) * r0)} ${f(cy + Math.sin(a) * r0)}L${f(cx + Math.cos(a + w) * R)} ${f(cy + Math.sin(a + w) * R)}Z" fill="${i % 4 ? tx : ac}" fill-opacity="${(0.06 + rnd() * 0.16).toFixed(2)}"/>`);
      }
      return svg(W, H, `<defs><radialGradient id="g" cx="0.62" cy="0.45" r="0.8"><stop offset="0" stop-color="${bg2}"/><stop offset="1" stop-color="${bg}"/></radialGradient></defs>${full('url(#g)')}${lines.join('')}`);
    }
    case 'halftone': {
      const dots: string[] = [];
      for (let y = 0; y <= H; y += 30)
        for (let x = (y / 30) % 2 ? 15 : 0; x <= W; x += 30) {
          const t = Math.max(0, 1 - Math.hypot(x, y) / 1100) + Math.max(0, 1 - Math.hypot(W - x, H - y) / 1000);
          const r = 1 + 10 * Math.min(1, t);
          if (r > 1.6) dots.push(`<circle cx="${x}" cy="${y}" r="${f(r)}"/>`);
        }
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}</defs>${full('url(#g)')}<g fill="${ac}" fill-opacity="0.3">${dots.join('')}</g>`);
    }
    case 'stars':
    case 'space': {
      const stars: string[] = [];
      for (let i = 0; i < 280; i++) stars.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H * (a.background === 'stars' ? 0.8 : 1))}" r="${f(0.6 + rnd() * rnd() * 2.4)}" fill="#ffffff" opacity="${(0.25 + rnd() * 0.75).toFixed(2)}"/>`);
      for (let i = 0; i < 9; i++) stars.push(`<path d="${SPARKLE}" fill="${i % 2 ? '#ffffff' : a2}" opacity="0.85" transform="translate(${f(rnd() * W)} ${f(rnd() * H * 0.7)}) scale(${f(6 + rnd() * 10)})"/>`);
      if (a.background === 'stars') {
        // A crescent moon, swirls in the sky and a dark hill line along the bottom.
        let swirl = '';
        for (let k = 0; k < 3; k++) {
          let d = `M0 ${f(H * (0.3 + k * 0.12))}`;
          for (let x = 0; x <= W; x += 40) d += ` L${x} ${f(H * (0.3 + k * 0.12) + Math.sin(x / 220 + k * 1.7) * 38)}`;
          swirl += `<path d="${d}" fill="none" stroke="${a2}" stroke-opacity="0.1" stroke-width="${18 - k * 4}" stroke-linecap="round"/>`;
        }
        let hill = `M0 ${H * 0.86}`;
        for (let x = 0; x <= W; x += 60) hill += ` L${x} ${f(H * 0.86 + Math.sin(x / 340) * 30 + Math.sin(x / 120) * 8)}`;
        return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}<mask id="m"><circle cx="${W * 0.84}" cy="${H * 0.2}" r="74" fill="#fff"/><circle cx="${W * 0.84 + 30}" cy="${H * 0.2 - 18}" r="64" fill="#000"/></mask>${radial('mg', '#fff6d5', 0.35, 0.84, 0.2, 0.18)}</defs>${full('url(#g)')}${swirl}${stars.join('')}${full('url(#mg)')}<circle cx="${W * 0.84}" cy="${H * 0.2}" r="74" fill="#fff6d5" mask="url(#m)"/><path d="${hill} L${W} ${H} L0 ${H}Z" fill="${bg}"/>`);
      }
      return svg(W, H, `<defs>${radial('n1', ac, 0.35, 0.7, 0.3, 0.5)}${radial('n2', a2, 0.25, 0.22, 0.75, 0.5)}<radialGradient id="pl" cx="0.35" cy="0.3" r="0.75"><stop offset="0" stop-color="${ac}"/><stop offset="1" stop-color="${bg}"/></radialGradient></defs>${full(bg)}${full('url(#n1)')}${full('url(#n2)')}${stars.join('')}<ellipse cx="${W * 0.86}" cy="${H * 0.8}" rx="360" ry="70" fill="none" stroke="${a2}" stroke-opacity="0.35" stroke-width="10" transform="rotate(-16 ${W * 0.86} ${H * 0.8})"/><circle cx="${W * 0.86}" cy="${H * 0.8}" r="200" fill="url(#pl)"/>`);
    }
    case 'wood': {
      const planks: string[] = [];
      const pw = 160;
      for (let i = 0; i * pw < W; i++) {
        const x = i * pw;
        planks.push(`<rect x="${x}" y="0" width="${pw}" height="${H}" fill="${i % 2 ? bg : bg2}"/>`);
        for (let k = 0; k < 6; k++) {
          const gx = x + 14 + k * 24 + rnd() * 8;
          let d = `M${f(gx)} 0`;
          for (let y = 0; y <= H; y += 60) d += ` L${f(gx + Math.sin(y / 140 + i + k) * 6)} ${y}`;
          planks.push(`<path d="${d}" fill="none" stroke="#000" stroke-opacity="0.07" stroke-width="2"/>`);
        }
        planks.push(`<rect x="${x}" y="0" width="3" height="${H}" fill="#000" fill-opacity="0.35"/>`);
      }
      return svg(W, H, `<defs>${radial('lamp', '#ffc27a', 0.42, 0.2, 0.1, 0.7)}</defs>${planks.join('')}${full('url(#lamp)')}${vignette(0.55)}`);
    }
    case 'hills': {
      const hill = (y: number, amp: number, o: number, c: string) => {
        let d = `M0 ${y}`;
        for (let x = 0; x <= W; x += 40) d += ` L${x} ${f(y + Math.sin(x / 380 + o) * amp + Math.sin(x / 150 + o * 2) * amp * 0.25)}`;
        return `<path d="${d} L${W} ${H} L0 ${H}Z" fill="${c}"/>`;
      };
      const clouds: string[] = [];
      const own = a.hills;
      const tint = own?.color ?? p.accent;
      for (let i = 0; i < (own && !own.clouds ? 0 : 5); i++) {
        const x = rnd() * W;
        const y = H * (0.08 + rnd() * 0.3);
        clouds.push(`<g fill="#ffffff" opacity="0.7"><ellipse cx="${f(x)}" cy="${f(y)}" rx="90" ry="26"/><ellipse cx="${f(x + 40)}" cy="${f(y - 18)}" rx="50" ry="28"/></g>`);
      }
      return svg(W, H, `<defs>${linear('sky', [[0, bg2], [1, bg]])}${radial('sun', own?.sun ? hex(own.sun) : a2, 0.9, 0.82, 0.16, 0.12)}</defs>${full('url(#sky)')}${full('url(#sun)')}${clouds.join('')}${hill(H * 0.62, 50, 0, `#${mixHex(tint, p.bg, 0.55)}`)}${hill(H * 0.72, 40, 2, `#${mixHex(tint, p.bg, 0.3)}`)}${hill(H * 0.84, 30, 4, own ? hex(tint) : ac)}`);
    }
    case 'fog': {
      const fog = (y: number, amp: number, o: number, op: number) => {
        let d = `M0 ${y}`;
        for (let x = 0; x <= W; x += 50) d += ` L${x} ${f(y + Math.sin(x / 260 + o) * amp)}`;
        return `<path d="${d} L${W} ${H} L0 ${H}Z" fill="#ffffff" fill-opacity="${op}"/>`;
      };
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}${radial('moon', '#e8f0ff', 0.4, 0.8, 0.2, 0.22)}${radial('blood', ac, 0.3, 0.5, 1.1, 0.7)}</defs>${full('url(#g)')}${full('url(#moon)')}<circle cx="${W * 0.8}" cy="${H * 0.2}" r="80" fill="#e8f0ff" fill-opacity="0.85"/>${fog(H * 0.55, 30, 0, 0.035)}${fog(H * 0.65, 40, 1.4, 0.045)}${fog(H * 0.75, 30, 2.8, 0.05)}${fog(H * 0.86, 25, 4.1, 0.06)}${full('url(#blood)')}${vignette(0.65)}`);
    }
    case 'chrome': {
      const bubbles: string[] = [];
      for (let i = 0; i < 14; i++) bubbles.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(30 + rnd() * rnd() * 160)}" fill="url(#bu)" stroke="#ffffff" stroke-opacity="0.6" stroke-width="2"/>`);
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [0.35, bg], [0.5, '#ffffff'], [0.65, bg], [1, bg2]], 1, 1)}<radialGradient id="bu" cx="0.32" cy="0.3" r="0.7"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="0.3" stop-color="${a2}" stop-opacity="0.25"/><stop offset="1" stop-color="${ac}" stop-opacity="0.18"/></radialGradient></defs>${full('url(#g)')}<g fill="#ffffff" fill-opacity="0.25"><rect y="${H * 0.18}" width="${W}" height="6"/><rect y="${H * 0.2}" width="${W}" height="2"/><rect y="${H * 0.78}" width="${W}" height="4"/></g>${bubbles.join('')}`);
    }
    case 'artdeco': {
      const rays: string[] = [];
      const cx = W / 2;
      for (let i = 0; i < 24; i++) {
        const a0 = Math.PI + (i / 24) * Math.PI;
        const a1 = Math.PI + ((i + 0.5) / 24) * Math.PI;
        rays.push(`<path d="M${cx} ${H}L${f(cx + Math.cos(a0) * 1600)} ${f(H + Math.sin(a0) * 1600)}L${f(cx + Math.cos(a1) * 1600)} ${f(H + Math.sin(a1) * 1600)}Z" fill="${ac}" fill-opacity="0.045"/>`);
      }
      const arcs: string[] = [];
      for (let r = 160; r <= 400; r += 48) arcs.push(`<path d="M${cx - r} ${H}A${r} ${r} 0 0 1 ${cx + r} ${H}" fill="none" stroke="${ac}" stroke-opacity="0.32" stroke-width="2"/>`);
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}</defs>${full('url(#g)')}${rays.join('')}${arcs.join('')}<rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${ac}" stroke-opacity="0.5" stroke-width="2"/><rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="none" stroke="${ac}" stroke-opacity="0.3" stroke-width="1"/><path d="M28 120L120 28M${W - 28} 120L${W - 120} 28M28 ${H - 120}L120 ${H - 28}M${W - 28} ${H - 120}L${W - 120} ${H - 28}" stroke="${ac}" stroke-opacity="0.5" stroke-width="2"/>`);
    }
    case 'vapor':
      return svg(W, H, `<defs>${linear('sky', [[0, bg], [0.6, bg2], [1, a2]])}</defs>${full('url(#sky)')}${sun(W * 0.5, H * 0.5, 260, '#ffe66d', ac, bg2)}<rect y="${H * 0.62}" width="${W}" height="${H * 0.38}" fill="${bg}"/>${floorGrid(H * 0.62, ac, 0.6, 10)}<rect y="${H * 0.615}" width="${W}" height="5" fill="${a2}" opacity="0.9"/>`);
    case 'manga': {
      const panelsAt = [
        `30,30 1150,30 1050,520 30,520`,
        `1180,30 1890,30 1890,520 1080,520`,
        `30,550 700,550 780,1050 30,1050`,
        `730,550 1890,550 1890,1050 810,1050`,
      ];
      const fills = ['url(#tone)', bg, 'url(#tone2)', 'url(#tone)'];
      return svg(W, H, `<defs><pattern id="tone" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="7" cy="7" r="2.6" fill="${tx}" fill-opacity="0.13"/></pattern><pattern id="tone2" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="3" fill="${tx}" fill-opacity="0.08"/></pattern></defs>${full(bg2)}${panelsAt.map((pts, i) => `<polygon points="${pts}" fill="${bg}"/><polygon points="${pts}" fill="${fills[i]}" stroke="${tx}" stroke-opacity="0.55" stroke-width="6" stroke-linejoin="round"/>`).join('')}<path d="M${W - 260} 120l40 -70l10 60l60 -40l-30 70" fill="none" stroke="${ac}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>`);
    }
    case 'desktop': {
      // A late-'90s computer desktop: flat teal with a fine dither, a column of icons along the
      // left edge and a raised taskbar along the bottom (the help prompts sit on it).
      const face = hex(a.windowColor ?? mixHex(p.bg, p.text, 0.07));
      const shade = hex(mixHex(a.windowColor ?? p.bg, '000000', 0.45));
      const x = 18;
      const icons = [
        // A folder, a screen, a page and a bin, each with a label bar under it.
        (y: number) => `<path d="M${x} ${y + 6}H${x + 18}L${x + 24} ${y + 13}H${x + 46}V${y + 42}H${x}Z" fill="${face}" stroke="${shade}" stroke-width="3" stroke-linejoin="round"/><path d="M${x} ${y + 18}H${x + 46}" stroke="${shade}" stroke-width="2"/>`,
        (y: number) => `<rect x="${x + 2}" y="${y + 2}" width="42" height="30" fill="${face}" stroke="${shade}" stroke-width="3"/><rect x="${x + 8}" y="${y + 8}" width="30" height="18" fill="${a2}"/><path d="M${x + 15} ${y + 36}H${x + 31}M${x + 9} ${y + 42}H${x + 37}" stroke="${shade}" stroke-width="4"/>`,
        (y: number) => `<path d="M${x + 8} ${y}H${x + 30}L${x + 40} ${y + 10}V${y + 44}H${x + 8}Z" fill="#FFFFFF" stroke="${shade}" stroke-width="3" stroke-linejoin="round"/><path d="M${x + 14} ${y + 18}H${x + 34}M${x + 14} ${y + 26}H${x + 34}M${x + 14} ${y + 34}H${x + 28}" stroke="${ac}" stroke-width="3"/>`,
        (y: number) => `<path d="M${x + 8} ${y + 10}H${x + 38}L${x + 35} ${y + 44}H${x + 11}Z" fill="${face}" stroke="${shade}" stroke-width="3" stroke-linejoin="round"/><path d="M${x + 4} ${y + 8}H${x + 42}M${x + 18} ${y + 3}H${x + 28}M${x + 18} ${y + 16}V${y + 38}M${x + 28} ${y + 16}V${y + 38}" stroke="${shade}" stroke-width="3" stroke-linecap="round"/>`,
      ]
        .map((draw, i) => {
          const y = 90 + i * 112;
          return `${draw(y)}<rect x="${x - 4}" y="${y + 54}" width="54" height="9" fill="#FFFFFF" fill-opacity="0.7"/>`;
        })
        .join('');
      const bar = H - 50;
      const tray = `<path d="M${W - 214} ${H - 8}V${bar + 9}H${W - 10}" fill="none" stroke="${shade}" stroke-width="3"/><path d="M${W - 214} ${H - 8}H${W - 10}V${bar + 9}" fill="none" stroke="#FFFFFF" stroke-opacity="0.85" stroke-width="3"/>${[ac, a2, shade].map((c, i) => `<rect x="${W - 196 + i * 30}" y="${bar + 18}" width="18" height="16" fill="${c}"/>`).join('')}`;
      return svg(
        W,
        H,
        `<defs><pattern id="dt" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="${tx}" fill-opacity="0.035"/><rect x="2" y="2" width="2" height="2" fill="${tx}" fill-opacity="0.035"/></pattern>${radial('gl', '#ffffff', 0.12, 0.55, 0.4, 0.7)}</defs>${full(bg)}${full('url(#dt)')}${full('url(#gl)')}${icons}` +
          `<rect y="${bar}" width="${W}" height="50" fill="${face}"/><path d="M0 ${bar + 2}H${W}" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="3"/><path d="M0 ${bar - 1}H${W}" stroke="${shade}" stroke-opacity="0.6" stroke-width="2"/>${tray}`,
      );
    }
    case 'northern': {
      // Aurora ribbons with hanging curtains of light over snowy mountains, stars above.
      const stars: string[] = [];
      for (let i = 0; i < 170; i++) stars.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H * 0.62)}" r="${f(0.6 + rnd() * rnd() * 2)}" fill="#ffffff" opacity="${(0.2 + rnd() * 0.7).toFixed(2)}"/>`);
      const ribbon = (id: string, y: number, amp: number, len: number, o: number, thick: number, c: string, op: number) => {
        const top: [number, number][] = [];
        const bottom: [number, number][] = [];
        for (let x = -40; x <= W + 40; x += 40) {
          const yt = y + Math.sin(x / len + o) * amp + Math.sin(x / (len * 0.37) + o * 3) * amp * 0.18;
          top.push([x, yt]);
          bottom.push([x, yt + thick * (0.7 + 0.3 * Math.sin(x / (len * 0.6) + o * 2))]);
        }
        const d = `M${top.map(([x, y]) => `${x} ${f(y)}`).join('L')}L${bottom.reverse().map(([x, y]) => `${x} ${f(y)}`).join('L')}Z`;
        // Curtains: thin rays rising from the ribbon's bright lower edge.
        const rays = bottom
          .filter(() => rnd() < 0.8)
          .map(([x, y]) => `<rect x="${f(x + rnd() * 30)}" y="${f(y - thick * (0.55 + rnd() * 0.5))}" width="${f(4 + rnd() * 10)}" height="${f(thick * (0.45 + rnd() * 0.4))}" fill="url(#${id}r)"/>`)
          .join('');
        return `<defs>${linear(id, [[0, c, 0], [0.75, c, op], [1, c, op * 0.15]])}${linear(`${id}r`, [[0, c, 0], [1, c, op * 0.45]])}</defs><g filter="url(#soft)"><path d="${d}" fill="url(#${id})"/>${rays}</g>`;
      };
      // A mountain range: peaks and valleys, snow on the tops and a shaded side to each peak.
      const range = (base: number, n: number, lo: number, hi: number, fill: string, snowOp: number) => {
        const pts: [number, number][] = [[-60, base - lo * 0.4]];
        for (let i = 0; i < n; i++) {
          const x = ((i + 0.5) / n) * W + (rnd() - 0.5) * (W / n) * 0.5;
          pts.push([x - (W / n) * (0.25 + rnd() * 0.15), base - lo * (0.3 + rnd() * 0.4)]);
          pts.push([x, base - (lo + rnd() * (hi - lo))]);
        }
        pts.push([W + 60, base - lo * 0.4]);
        const ridge = `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}L${W + 60} ${H}L-60 ${H}Z`;
        const caps: string[] = [];
        for (let i = 2; i < pts.length - 1; i += 2) {
          const [px, py] = pts[i];
          const [lx, ly] = pts[i - 1];
          const [rx, ry] = pts[i + 1];
          const t = 0.32;
          const l: [number, number] = [px + (lx - px) * t, py + (ly - py) * t];
          const r: [number, number] = [px + (rx - px) * t, py + (ry - py) * t];
          const jag = [0.25, 0.5, 0.75].map((k) => `${f(l[0] + (r[0] - l[0]) * k)} ${f(l[1] + (r[1] - l[1]) * k + (k === 0.5 ? -14 : 10))}`).join('L');
          caps.push(`<path d="M${f(px)} ${f(py)}L${f(l[0])} ${f(l[1])}L${jag}L${f(r[0])} ${f(r[1])}Z" fill="#F4FAFF" fill-opacity="${snowOp}"/>`);
          caps.push(`<path d="M${f(px)} ${f(py)}L${f(rx)} ${f(ry)}L${f(px + (rx - px) * 0.3)} ${H}Z" fill="#000000" fill-opacity="0.16"/>`);
        }
        return `<path d="${ridge}" fill="${fill}"/>${caps.join('')}`;
      };
      // Snowflakes at the very edges, clear of where layouts put titles, cards and lists.
      const flakes = [
        [0.022, 0.3, 16], [0.024, 0.52, 11], [0.02, 0.7, 14], [0.978, 0.36, 13], [0.98, 0.58, 17], [0.976, 0.78, 11],
        [0.55, 0.975, 11], [0.74, 0.97, 16], [0.9, 0.975, 12],
      ]
        .map(([x, y, s], i) => `<path d="${SNOWFLAKE}" fill="none" stroke="${i % 2 ? '#CFE8FF' : '#FFFFFF'}" stroke-opacity="${(0.6 + rnd() * 0.3).toFixed(2)}" stroke-width="0.11" stroke-linecap="round" transform="translate(${f(x * W)} ${f(y * H)}) rotate(${Math.round(rnd() * 60)}) scale(${s})"/>`)
        .join('');
      return svg(
        W,
        H,
        `<defs>${linear('g', [[0, bg], [0.7, bg2], [1, bg2]])}${radial('hz', ac, 0.16, 0.5, 0.75, 0.6)}<filter id="soft" x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="6"/></filter></defs>${full('url(#g)')}${full('url(#hz)')}${stars.join('')}` +
          ribbon('a1', H * 0.16, 70, 360, 0.4, 150, ac, 0.42) +
          ribbon('a2', H * 0.3, 55, 300, 2.2, 120, a2, 0.3) +
          ribbon('a3', H * 0.44, 45, 420, 4.1, 90, ac, 0.26) +
          range(H * 0.9, 6, 150, 330, `#${mixHex(p.bg2, p.dim, 0.22)}`, 0.55) +
          range(H * 1.02, 5, 130, 250, `#${mixHex(p.bg, p.bg2, 0.35)}`, 0.85) +
          `<defs>${linear('mist', [[0, '#ffffff', 0], [1, '#ffffff', 0.06]])}</defs><rect y="${H * 0.8}" width="${W}" height="${H * 0.2}" fill="url(#mist)"/>${flakes}`,
      );
    }
    case 'rain': {
      // A rainy window at night: blurry city lights behind the glass, the window's frame, rain
      // streaks, drops and trickles on the glass, and a warm lamp glow in the corner.
      const lights = [ac, a2, '#7FD8FF', '#FFFFFF'];
      const bokeh: string[] = [];
      for (let i = 0; i < 44; i++) bokeh.push(`<circle cx="${f(rnd() * W)}" cy="${f(H * (0.42 + rnd() * 0.55))}" r="${f(24 + rnd() * rnd() * 110)}" fill="url(#k${i % lights.length})" opacity="${(0.3 + rnd() * 0.6).toFixed(2)}"/>`);
      const glass: string[] = [];
      for (let i = 0; i < 260; i++) {
        const x = rnd() * W;
        const y = rnd() * H;
        const len = 18 + rnd() * 50;
        glass.push(`<path d="M${f(x)} ${f(y)}l${f(len * 0.1)} ${f(len)}" stroke="#ffffff" stroke-opacity="${(0.05 + rnd() * 0.1).toFixed(2)}" stroke-width="1.6" stroke-linecap="round"/>`);
      }
      const drop = (x: number, y: number, r: number) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r)}" ry="${f(r * 1.2)}" fill="#ffffff" fill-opacity="0.08" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.2"/><circle cx="${f(x - r * 0.35)}" cy="${f(y - r * 0.45)}" r="${f(Math.max(0.8, r * 0.25))}" fill="#ffffff" fill-opacity="0.55"/>`;
      for (let i = 0; i < 130; i++) glass.push(drop(rnd() * W, rnd() * H, 2.5 + rnd() * rnd() * 7));
      for (let i = 0; i < 16; i++) {
        const x = rnd() * W;
        const y0 = rnd() * H * 0.6;
        const y1 = y0 + 80 + rnd() * 260;
        let d = `M${f(x)} ${f(y0)}`;
        for (let y = y0; y <= y1; y += 20) d += `L${f(x + Math.sin(y / 30 + i) * 3)} ${f(y)}`;
        glass.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.13" stroke-width="3" stroke-linecap="round"/>${drop(x, y1 + 6, 6 + rnd() * 3)}`);
      }
      const frame = hex(mixHex(p.bg, '000000', 0.35));
      const edge = hex(mixHex(p.bg2, p.text, 0.18));
      const mx = W * 0.37;
      const my = H * 0.56;
      return svg(
        W,
        H,
        `<defs>${linear('g', [[0, bg], [0.5, bg2], [1, bg]])}${lights.map((c, i) => `<radialGradient id="k${i}"><stop offset="0" stop-color="${c}" stop-opacity="0.5"/><stop offset="0.6" stop-color="${c}" stop-opacity="0.25"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')}${radial('lamp', ac, 0.3, 0.02, 0.05, 0.45)}${linear('fog', [[0, '#ffffff', 0], [1, '#ffffff', 0.07]])}</defs>` +
          `${full('url(#g)')}${bokeh.join('')}<rect y="${H * 0.7}" width="${W}" height="${H * 0.3}" fill="url(#fog)"/>${glass.join('')}` +
          `<g fill="${frame}"><rect x="${f(mx - 12)}" width="24" height="${H}"/><rect y="${f(my - 10)}" width="${W}" height="20"/><rect width="${W}" height="22"/><rect y="${H - 22}" width="${W}" height="22"/><rect width="22" height="${H}"/><rect x="${W - 22}" width="22" height="${H}"/></g>` +
          `<g stroke="${edge}" stroke-opacity="0.45" stroke-width="2"><path d="M${f(mx + 12)} 22V${H - 22}M22 ${f(my + 10)}H${W - 22}M22 22H${W - 22}"/></g>${full('url(#lamp)')}`,
      );
    }
    case 'blueprint': {
      // A technical drawing: grid paper, ruler marks along two edges, a round part and a block
      // with their measurements, and a title block in the corner.
      const ink = '#ffffff';
      const ticks: string[] = [];
      for (let x = 24; x < W; x += 24) ticks.push(`M${x} 0V${x % 120 ? 8 : 18}`);
      for (let y = 24; y < H; y += 24) ticks.push(`M0 ${y}H${y % 120 ? 8 : 18}`);
      const arrow = (x: number, y: number, deg: number) => `<path d="M0 0L-16 -6L-16 6Z" fill="${ink}" fill-opacity="0.55" transform="translate(${f(x)} ${f(y)}) rotate(${deg})"/>`;
      const label = (x: number, y: number, t: string, deg = 0) => `<text x="${f(x)}" y="${f(y)}" fill="${ink}" fill-opacity="0.6" font-family="Consolas, 'Courier New', monospace" font-size="22" text-anchor="middle"${deg ? ` transform="rotate(${deg} ${f(x)} ${f(y)})"` : ''}>${t}</text>`;
      const small = (x: number, y: number, t: string) => `<text x="${x}" y="${y}" fill="${ink}" fill-opacity="0.55" font-family="Consolas, 'Courier New', monospace" font-size="15" text-anchor="middle">${t}</text>`;
      // The round part (a flange with six bolt holes) and its diameter.
      const cx = 1520;
      const cy = 330;
      const holes = [0, 1, 2, 3, 4, 5].map((k) => `<circle cx="${f(cx + Math.cos((Math.PI / 3) * k) * 115)}" cy="${f(cy + Math.sin((Math.PI / 3) * k) * 115)}" r="15"/>`).join('');
      const flange = `<circle cx="${cx}" cy="${cy}" r="170"/><circle cx="${cx}" cy="${cy}" r="62"/><circle cx="${cx}" cy="${cy}" r="115" stroke-dasharray="6 8" stroke-opacity="0.6"/>${holes}<path d="M${cx - 210} ${cy}H${cx + 210}M${cx} ${cy - 210}V${cy + 210}" stroke-dasharray="30 8 4 8" stroke-opacity="0.6"/><path d="M${cx - 170} ${cy + 30}V${cy + 250}M${cx + 170} ${cy + 30}V${cy + 250}M${cx - 170} ${cy + 230}H${cx + 170}" stroke-opacity="0.7"/>`;
      // The block, with a chamfer, a hole and a hidden slot.
      const bx = 110;
      const by = 740;
      const block = `<path d="M${bx} ${by}H${bx + 470}L${bx + 520} ${by + 50}V${by + 170}H${bx}Z"/><circle cx="${bx + 120}" cy="${by + 85}" r="40"/><path d="M${bx + 260} ${by + 40}H${bx + 420}V${by + 130}H${bx + 260}Z" stroke-dasharray="14 8" stroke-opacity="0.6"/><path d="M${bx} ${by - 12}V${by - 62}M${bx + 520} ${by + 38}V${by - 62}M${bx} ${by - 44}H${bx + 520}M${bx - 12} ${by + 170}H${bx - 62}M${bx - 44} ${by}V${by + 170}M${bx - 12} ${by}H${bx - 62}" stroke-opacity="0.7"/>`;
      // The title block: a small box of cells tucked in the bottom corner, below where layouts
      // put game details.
      const tb = `<path d="M1560 1012H1896V1066H1560ZM1560 1039H1896M1672 1039V1066M1784 1039V1066" stroke-opacity="0.7"/>`;
      return svg(
        W,
        H,
        `<defs><pattern id="mi" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0V24M0 24H24" fill="none" stroke="${ink}" stroke-opacity="0.07" stroke-width="1"/></pattern><pattern id="ma" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M120 0V120M0 120H120" fill="none" stroke="${ink}" stroke-opacity="0.13" stroke-width="1.5"/></pattern>${radial('gl', bg2, 1, 0.5, 0.45, 0.75)}</defs>${full(bg)}${full('url(#gl)')}${full('url(#mi)')}${full('url(#ma)')}` +
          `<path d="${ticks.join('')}" stroke="${ink}" stroke-opacity="0.4" stroke-width="2"/>` +
          `<g fill="none" stroke="${ink}" stroke-opacity="0.5" stroke-width="2.5" stroke-linejoin="round">${flange}${block}${tb}</g>` +
          arrow(cx - 170, cy + 230, 180) + arrow(cx + 170, cy + 230, 0) + arrow(bx, by - 44, 180) + arrow(bx + 520, by - 44, 0) + arrow(bx - 44, by, -90) + arrow(bx - 44, by + 170, 90) +
          label(cx, cy + 220, 'Ø 340') + label(bx + 260, by - 54, '520') + label(bx - 56, by + 85, '170', -90) + small(1728, 1032, 'PART NO. 0042') + small(1616, 1059, 'SCALE 1:1') + small(1728, 1059, 'SHEET 1') + small(1840, 1059, 'REV A'),
      );
    }
    case 'skyline': {
      // A city at night: a big moon, three rows of buildings with lit windows and neon signs. The
      // lower left, where game details often sit on no panel, keeps its windows mostly dark.
      const quiet = (x: number, y: number) => x < W * 0.56 && y > H * 0.48;
      const stars: string[] = [];
      for (let i = 0; i < 110; i++) stars.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H * 0.5)}" r="${f(0.6 + rnd() * rnd() * 1.8)}" fill="#ffffff" opacity="${(0.2 + rnd() * 0.6).toFixed(2)}"/>`);
      const warm = ['#FFD98A', '#FFE7B8', ac, a2];
      const row = (n: number, lo: number, hi: number, fill: string, lit: number, winOp: number, neon: boolean) => {
        const out: string[] = [];
        let x = -20 - rnd() * 60;
        while (x < W) {
          const w = W / n * (0.6 + rnd() * 0.7);
          const top = H * (lo + rnd() * (hi - lo));
          out.push(`<rect x="${f(x)}" y="${f(top)}" width="${f(w + 2)}" height="${f(H - top)}" fill="${fill}"/>`);
          // A roof step and, now and then, an antenna with a red light.
          if (rnd() < 0.4) out.push(`<rect x="${f(x + w * 0.2)}" y="${f(top - 22)}" width="${f(w * 0.5)}" height="24" fill="${fill}"/>`);
          if (rnd() < 0.25) out.push(`<path d="M${f(x + w * 0.5)} ${f(top - 22)}V${f(top - 90)}" stroke="${fill}" stroke-width="4"/><circle cx="${f(x + w * 0.5)}" cy="${f(top - 92)}" r="4" fill="#FF4D5E"/>`);
          for (let wy = top + 20; wy < H - 20; wy += 28) {
            for (let wx = x + 12; wx < x + w - 14; wx += 20) {
              if (rnd() < lit * (quiet(wx, wy) ? 0.12 : 1)) out.push(`<rect x="${f(wx)}" y="${f(wy)}" width="9" height="13" fill="${warm[Math.floor(rnd() * rnd() * warm.length)]}" fill-opacity="${(winOp * (0.5 + rnd() * 0.5)).toFixed(2)}"/>`);
            }
          }
          if (neon && rnd() < 0.35) {
            const c = rnd() < 0.5 ? ac : a2;
            const nx = x + w * (0.15 + rnd() * 0.5);
            const ny = top + 40 + rnd() * 120;
            const tall = rnd() < 0.5;
            const [nw, nh] = tall ? [26, 120 + rnd() * 80] : [90 + rnd() * 60, 26];
            if (!quiet(nx, ny + nh)) out.push(`<rect x="${f(nx)}" y="${f(ny)}" width="${f(nw)}" height="${f(nh)}" rx="8" fill="none" stroke="${c}" stroke-opacity="0.25" stroke-width="16"/><rect x="${f(nx)}" y="${f(ny)}" width="${f(nw)}" height="${f(nh)}" rx="8" fill="${fill}" stroke="${c}" stroke-width="4"/>`);
          }
          x += w + 4 + rnd() * 30;
        }
        return out.join('');
      };
      // The moon sits beside the cover, where the list and the console picture leave it showing.
      const mx = W * 0.65;
      const my = H * 0.22;
      return svg(
        W,
        H,
        `<defs>${linear('sky', [[0, bg], [0.55, bg2], [1, `#${mixHex(p.accent, p.bg2, 0.55)}`]])}${radial('mg', '#FFE6F2', 0.38, 0.65, 0.22, 0.22)}${linear('street', [[0, bg, 0], [1, bg, 0.85]])}${radial('hush', bg, 0.55, 0.2, 0.75, 0.42)}</defs>${full('url(#sky)')}${stars.join('')}${full('url(#mg)')}` +
          `<circle cx="${f(mx)}" cy="${f(my)}" r="140" fill="#FFF3EA"/><g fill="#E8D8E6" fill-opacity="0.65"><circle cx="${f(mx - 40)}" cy="${f(my - 30)}" r="26"/><circle cx="${f(mx + 50)}" cy="${f(my + 20)}" r="18"/><circle cx="${f(mx - 10)}" cy="${f(my + 60)}" r="14"/><circle cx="${f(mx + 30)}" cy="${f(my - 70)}" r="10"/></g>` +
          row(14, 0.36, 0.52, `#${mixHex(p.bg2, p.accent, 0.18)}`, 0.12, 0.35, false) +
          row(11, 0.5, 0.66, `#${mixHex(p.bg, p.bg2, 0.55)}`, 0.22, 0.6, true) +
          row(8, 0.64, 0.8, hex(mixHex(p.bg, '000000', 0.2)), 0.28, 0.9, false) +
          `<rect y="${H * 0.66}" width="${W}" height="${H * 0.34}" fill="url(#street)"/>${full('url(#hush)')}`,
      );
    }
    case 'treasure': {
      // An old map on parchment: stains and darker edges, two islands, waves, a dotted trail
      // to a red X, and a compass rose.
      const ink = hex(p.text);
      const stains: string[] = [];
      for (let i = 0; i < 9; i++) stains.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(80 + rnd() * 220)}" fill="url(#st)" opacity="${(0.4 + rnd() * 0.6).toFixed(2)}"/>`);
      const island = (cx: number, cy: number, r: number) => {
        const pts: [number, number][] = [];
        for (let k = 0; k < 28; k++) {
          const a0 = (k / 28) * Math.PI * 2;
          const rr = r * (0.78 + 0.14 * Math.sin(a0 * 2 + cx) + 0.1 * Math.sin(a0 * 5 + cy) + rnd() * 0.08);
          pts.push([cx + Math.cos(a0) * rr * 1.4, cy + Math.sin(a0) * rr]);
        }
        const d = `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
        const hatch = pts.map(([x, y]) => {
          const dx = x - cx;
          const dy = y - cy;
          const l = Math.hypot(dx, dy) || 1;
          return `M${f(x + (dx / l) * 8)} ${f(y + (dy / l) * 8)}L${f(x + (dx / l) * 24)} ${f(y + (dy / l) * 24)}`;
        });
        const peaks = [0, 1, 2].map((k) => `M${f(cx - r * 0.55 + k * r * 0.35)} ${f(cy + r * 0.12)}l${f(r * 0.2)} ${f(-r * 0.32)}l${f(r * 0.2)} ${f(r * 0.32)}`).join('');
        return `<path d="${d}" fill="${a2}" fill-opacity="0.16" stroke="${ink}" stroke-opacity="0.5" stroke-width="3" stroke-linejoin="round"/><path d="${hatch.join('')}${peaks}" fill="none" stroke="${ink}" stroke-opacity="0.3" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      };
      const waves: string[] = [];
      for (let i = 0; i < 26; i++) waves.push(`M${f(rnd() * W)} ${f(rnd() * H)}q12 -10 24 0t24 0`);
      // The trail: from the first island to the X.
      const xx = 1010;
      const xy = 560;
      const trail = `M1030 845C880 820 840 720 900 660S${xx - 70} ${xy + 70} ${xx - 34} ${xy + 34}`;
      // The compass rose: rings, ticks, four long points and four short ones, each half dark.
      const rose = (cx: number, cy: number) => {
        const pt = (deg: number, len: number, wide: number) => {
          const a0 = ((deg - 90) * Math.PI) / 180;
          const tip = [cx + Math.cos(a0) * len, cy + Math.sin(a0) * len];
          const l = [cx + Math.cos(a0 - Math.PI / 2) * wide, cy + Math.sin(a0 - Math.PI / 2) * wide];
          const r = [cx + Math.cos(a0 + Math.PI / 2) * wide, cy + Math.sin(a0 + Math.PI / 2) * wide];
          return `<path d="M${f(cx)} ${f(cy)}L${f(tip[0])} ${f(tip[1])}L${f(l[0])} ${f(l[1])}Z" fill="${ink}" fill-opacity="0.7"/><path d="M${f(cx)} ${f(cy)}L${f(tip[0])} ${f(tip[1])}L${f(r[0])} ${f(r[1])}Z" fill="${bg}" stroke="${ink}" stroke-opacity="0.7" stroke-width="2" stroke-linejoin="round"/>`;
        };
        const ticks = Array.from({ length: 36 }, (_, k) => {
          const a0 = (k / 36) * Math.PI * 2;
          const r0 = k % 9 ? 108 : 100;
          return `M${f(cx + Math.cos(a0) * r0)} ${f(cy + Math.sin(a0) * r0)}L${f(cx + Math.cos(a0) * 120)} ${f(cy + Math.sin(a0) * 120)}`;
        }).join('');
        return `<circle cx="${cx}" cy="${cy}" r="120" fill="none" stroke="${ink}" stroke-opacity="0.55" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="100" fill="none" stroke="${ink}" stroke-opacity="0.4" stroke-width="1.5"/><path d="${ticks}" stroke="${ink}" stroke-opacity="0.5" stroke-width="2"/>${[45, 135, 225, 315].map((d) => pt(d, 80, 14)).join('')}${[0, 90, 180, 270].map((d) => pt(d, 150, 20)).join('')}<circle cx="${cx}" cy="${cy}" r="9" fill="${ac}"/><text x="${cx}" y="${cy - 162}" fill="${ink}" fill-opacity="0.75" font-family="Georgia, 'Times New Roman', serif" font-size="40" font-weight="bold" text-anchor="middle">N</text>`;
      };
      // A torn, slightly burnt edge.
      let edge = '';
      const side = (x0: number, y0: number, x1: number, y1: number) => {
        const n = 40;
        for (let k = 1; k <= n; k++) edge += `L${f(x0 + ((x1 - x0) * k) / n + (rnd() - 0.5) * 8)} ${f(y0 + ((y1 - y0) * k) / n + (rnd() - 0.5) * 8)}`;
      };
      side(16, 16, W - 16, 16);
      side(W - 16, 16, W - 16, H - 16);
      side(W - 16, H - 16, 16, H - 16);
      side(16, H - 16, 16, 16);
      const burnt = hex(mixHex(p.text, p.bg, 0.45));
      return svg(
        W,
        H,
        `<defs>${radial('st', burnt, 0.14)}${radial('lt', '#FFF8E6', 0.5, 0.5, 0.45, 0.6)}<radialGradient id="vg" cx="0.5" cy="0.5" r="0.75"><stop offset="0.6" stop-color="${burnt}" stop-opacity="0"/><stop offset="1" stop-color="${burnt}" stop-opacity="0.55"/></radialGradient></defs>` +
          `${full(bg)}${full('url(#lt)')}${stains.join('')}<path d="${waves.join('')}" fill="none" stroke="${a2}" stroke-opacity="0.35" stroke-width="2.5" stroke-linecap="round"/>` +
          island(1080, 905, 70) +
          island(1640, 760, 100) +
          island(260, 230, 90) +
          `<path d="${trail}" fill="none" stroke="${ac}" stroke-opacity="0.8" stroke-width="7" stroke-linecap="round" stroke-dasharray="1 17"/>` +
          `<path d="M${xx - 32} ${xy - 32}L${xx + 32} ${xy + 32}M${xx + 32} ${xy - 32}L${xx - 32} ${xy + 32}" stroke="${ac}" stroke-width="14" stroke-linecap="round"/>` +
          // The compass rose, small and high up, clear of where layouts put lists and game logos.
          `<g transform="translate(1185 125) scale(0.5)">${rose(0, 0)}</g>` +
          `${full('url(#vg)')}<path d="M16 16${edge}Z" fill="none" stroke="${burnt}" stroke-opacity="0.6" stroke-width="4" stroke-linejoin="round"/>`,
      );
    }
    case 'bold': {
      // Big flat shapes in red, yellow and blue on off-white, and a few heavy black marks.
      const yellow = '#FFC21A';
      const blue = a2;
      const black = hex(p.text);
      const dots: string[] = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) dots.push(`<circle cx="${250 + c * 30}" cy="${930 + r * 30}" r="6"/>`);
      return svg(
        W,
        H,
        `${full(bg)}<circle cx="1730" cy="150" r="260" fill="${yellow}"/><circle cx="1560" cy="330" r="118" fill="none" stroke="${black}" stroke-width="16"/>` +
          `<path d="M1240 ${H}A260 260 0 0 1 1760 ${H}Z" fill="${ac}"/><path d="M0 200L250 440L0 680Z" fill="${blue}"/>` +
          `<g fill="${black}"><rect x="1000" y="975" width="230" height="20"/><rect x="1040" y="1015" width="190" height="20"/><rect x="1080" y="1055" width="150" height="20"/>${dots.join('')}</g>` +
          `<rect x="1820" y="520" width="100" height="100" fill="${ac}" transform="rotate(20 1870 570)"/>`,
      );
    }
    case 'chalk': {
      // A green chalkboard in a wooden frame: eraser smudges, chalk doodles in a few colors and
      // sticks of chalk on the ledge.
      const wood = '#7A5230';
      const woodLight = '#A87A4C';
      const blue = '#8FD3FF';
      const smudges: string[] = [];
      for (let i = 0; i < 7; i++) smudges.push(`<ellipse cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" rx="${f(160 + rnd() * 260)}" ry="${f(70 + rnd() * 120)}" fill="url(#sm)"/>`);
      // Chalk lines: a firm stroke and a fainter one beside it, like dusty chalk.
      const chalk = (d: string, c: string, w = 5, at = '') => `<g${at ? ` transform="${at}"` : ''} fill="none" stroke="${c}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke-opacity="0.6" stroke-width="${w}"/><path d="${d}" stroke-opacity="0.2" stroke-width="${w * 2.2}" stroke-dasharray="2 9" transform="translate(1.5 1)"/></g>`;
      const rays = Array.from({ length: 10 }, (_, k) => {
        const a0 = (k / 10) * Math.PI * 2;
        return `M${f(Math.cos(a0) * 62)} ${f(Math.sin(a0) * 62)}L${f(Math.cos(a0) * 90)} ${f(Math.sin(a0) * 90)}`;
      }).join('');
      let spiral = 'M0 0';
      for (let t = 0; t <= Math.PI * 5; t += 0.3) spiral += `L${f(Math.cos(t) * t * 5)} ${f(Math.sin(t) * t * 5)}`;
      const grid = 'M-25 -75V75M25 -75V75M-75 -25H75M-75 25H75';
      const ticTac = chalk(grid, tx, 5, 'translate(1700 820)') + chalk('M-65 -65L-35 -35M-35 -65L-65 -35M-15 15L15 45M15 15L-15 45', ac, 5, 'translate(1700 820)') + chalk('M50 -50m-14 0a14 14 0 1 0 28 0a14 14 0 1 0 -28 0M0 -50m-14 0a14 14 0 1 0 28 0a14 14 0 1 0 -28 0', a2, 5, 'translate(1700 820)');
      const pieces = [tx, ac, a2, blue].map((c, i) => `<rect x="${1480 + i * 92}" y="${H - 34}" width="70" height="14" rx="7" fill="${c}" fill-opacity="0.9" transform="rotate(${i % 2 ? -4 : 3} ${1515 + i * 92} ${H - 27})"/>`).join('');
      return svg(
        W,
        H,
        `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}<radialGradient id="sm"><stop offset="0" stop-color="#ffffff" stop-opacity="0.06"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>${full('url(#g)')}${smudges.join('')}` +
          chalk(`M-46 0a46 46 0 1 0 92 0a46 46 0 1 0 -92 0${rays}`, ac, 5, 'translate(230 200)') +
          // The star and heart sit up top, where the game list leaves room on both sides.
          chalk(scaled(STAR, 40), ac, 4, 'translate(640 82)') +
          chalk(scaled(HEART, 62), a2, 4, 'translate(1320 88)') +
          chalk(spiral, blue, 5, 'translate(1560 170)') +
          chalk('M0 0C40 -50 110 -50 150 0M150 0l-22 -4M150 0l-6 -22', tx, 4, 'translate(470 210)') +
          ticTac +
          `<rect x="13" y="13" width="${W - 26}" height="${H - 26}" fill="none" stroke="${wood}" stroke-width="26"/><rect x="27" y="27" width="${W - 54}" height="${H - 54}" fill="none" stroke="#000000" stroke-opacity="0.3" stroke-width="3"/>` +
          `<rect y="${H - 40}" width="${W}" height="40" fill="${wood}"/><path d="M0 ${H - 39}H${W}" stroke="${woodLight}" stroke-width="3"/>${pieces}`,
      );
    }
    case 'racing': {
      // Asphalt with a checkered flag waving across the top and a speedy stripe in the top left
      // corner (the lower right is where console wheels and lists go).
      const specks: string[] = [];
      for (let i = 0; i < 900; i++) specks.push(`<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(0.6 + rnd())}" fill="${i % 2 ? '#ffffff' : '#000000'}" fill-opacity="${(0.04 + rnd() * 0.07).toFixed(2)}"/>`);
      // The flag: squares on a waving cloth, fading out at both ends.
      const s = 30;
      const cols = 34;
      const x0 = W * 0.26;
      const pt = (i: number, j: number) => [x0 + i * s, -14 + j * s + Math.sin(i * 0.42) * 12 + j * Math.sin(i * 0.42 + 1) * 3];
      const squares: string[] = [];
      for (let i = 0; i < cols; i++) {
        const fadeIn = Math.min(1, i / 6);
        const fadeOut = Math.min(1, (cols - i) / 10);
        const op = 0.75 * fadeIn * fadeOut;
        for (let j = 0; j < 3; j++) {
          if ((i + j) % 2) continue;
          const c = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
          squares.push(`<path d="M${c.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z" fill="#ffffff" fill-opacity="${op.toFixed(2)}"/>`);
        }
      }
      // The stripe: a yellow band and a thin teal one racing diagonally out of the corner, into
      // the start of the flag.
      const band = (a: number, w: number, c: string) => `<path d="M0 ${a}L${f(a * 1.45)} 0H${f((a + w) * 1.45)}L0 ${a + w}Z" fill="${c}"/>`;
      const streaks: string[] = [];
      for (let i = 0; i < 26; i++) streaks.push(`<rect x="${f(rnd() * W)}" y="${f(H * 0.15 + rnd() * H * 0.75)}" width="${f(120 + rnd() * 320)}" height="${f(1.5 + rnd() * 2)}" fill="#ffffff" fill-opacity="${(0.04 + rnd() * 0.07).toFixed(2)}"/>`);
      return svg(
        W,
        H,
        `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}${radial('gl', ac, 0.1, 0.9, 0.9, 0.5)}</defs>${full('url(#g)')}${specks.join('')}${full('url(#gl)')}${streaks.join('')}` +
          `<g opacity="0.9">${band(360, 34, ac)}${band(440, 14, a2)}</g>${squares.join('')}`,
      );
    }
    case 'groovy': {
      // Warm wavy stripes in orange, mustard and browns flowing out of the lower right corner (the
      // top left is where layouts put the console logo), with daisies.
      const colours = ['#B07A10', '#D9561A', '#9E3A16', '#5A2A10'];
      const ribbon = (x0: number, y0: number, x1: number, y1: number, amp: number, o: number) => {
        const bands: string[] = [];
        const n = 60;
        const th = 44;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const [ux, uy] = [(x1 - x0) / len, (y1 - y0) / len];
        const [nx, ny] = [-uy, ux];
        colours.forEach((c, b) => {
          const edge = (off: number) => {
            const pts: string[] = [];
            for (let k = 0; k <= n; k++) {
              const t = k / n;
              const wv = Math.sin(t * Math.PI * 3 + o) * amp + off;
              pts.push(`${f(x0 + (x1 - x0) * t + nx * wv)} ${f(y0 + (y1 - y0) * t + ny * wv)}`);
            }
            return pts;
          };
          const a0 = edge(b * th);
          const a1 = edge((b + 1) * th + 1).reverse();
          bands.push(`<path d="M${a0.join('L')}L${a1.join('L')}Z" fill="${c}"/>`);
        });
        return bands.join('');
      };
      // Daisies in the margins, clear of where layouts put text.
      const petals = [0, 45, 90, 135, 180, 225, 270, 315].map((r) => `<ellipse cy="-0.55" rx="0.22" ry="0.45" transform="rotate(${r})"/>`).join('');
      const daisies = [
        [0.025, 0.3, 22], [0.02, 0.62, 16], [0.012, 0.8, 22], [0.975, 0.2, 18], [0.98, 0.45, 26], [0.97, 0.66, 14],
        [0.3, 0.025, 14], [0.62, 0.03, 18], [0.5, 0.975, 16], [0.7, 0.97, 22], [0.85, 0.96, 14], [0.03, 0.12, 18],
      ].map(([x, y, s]) => `<g transform="translate(${f(x * W)} ${f(y * H)}) rotate(${Math.round(rnd() * 90)}) scale(${s})" opacity="${(0.55 + rnd() * 0.35).toFixed(2)}"><g fill="#FFF4E0">${petals}</g><circle r="0.3" fill="#F2B33D"/></g>`);
      return svg(
        W,
        H,
        `<defs>${linear('g', [[0, bg2], [1, bg]], 1, 1)}${radial('gl', ac, 0.14, 0.5, 0.5, 0.6)}</defs>${full('url(#g)')}${full('url(#gl)')}${daisies.join('')}` +
          ribbon(1180, H + 160, W + 140, 520, 40, 1.5),
      );
    }
    case 'gradient':
      return svg(W, H, `<defs>${linear('g', [[0, bg2], [1, bg]])}${radial('gl', ac, 0.16, 0.85, 0.1, 0.55)}</defs>${full('url(#g)')}${full('url(#gl)')}`);
    default:
      return svg(W, H, `${full(bg)}${vignette(0.3)}`);
  }
}

export const BACKGROUNDS: Background[] = ['gradient', 'grid', 'scanlines', 'waves', 'stripes', 'sunset', 'dots', 'plain', 'glass', 'pixels', 'rays', 'aurora', 'diagonal', 'blobs', 'bokeh', 'hex', 'embers', 'carpet', 'hearts', 'confetti', 'petals', 'code', 'holo', 'circuit', 'speedlines', 'halftone', 'stars', 'space', 'wood', 'hills', 'fog', 'chrome', 'artdeco', 'vapor', 'manga', 'desktop', 'northern', 'rain', 'blueprint', 'skyline', 'treasure', 'bold', 'chalk', 'racing', 'groovy'];

// ---- game list layout decorations ----
// Things some game list layouts draw round the game's media (an old TV, desktop windows, a
// cartridge, a postcard, a record), in the design's colors. Each is drawn at the size it takes
// on a 1920 × 1080 screen and placed with `size`, so it is never stretched. The spots inside them
// (the TV's screen, the cartridge's label...) are shared with the layouts through PROP_BOX and
// the spot boxes below. Plain flat shapes only, which RetroBat's own SVG renderer draws as they are.

/** A box in screen fractions. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A spot inside a box, given in fractions of that box, as a box on the screen. */
export const within = (b: Box, s: Box): Box => ({ x: b.x + s.x * b.w, y: b.y + s.y * b.h, w: s.w * b.w, h: s.h * b.h });

/** A round thing's box: centre and diameter in screen heights. */
const disc = (cx: number, cy: number, d: number): Box => ({ x: cx - (d * H) / W / 2, y: cy - d / 2, w: (d * H) / W, h: d });

/** Where each decoration goes on a screen with the list on the right, in screen fractions. */
export const PROP_BOX = {
  tv: { x: 0.04, y: 0.1, w: 0.56, h: 0.58 },
  windowInfo: { x: 0.04, y: 0.08, w: 0.57, h: 0.84 },
  windowList: { x: 0.64, y: 0.1, w: 0.33, h: 0.82 },
  cartridge: { x: 0.05, y: 0.08, w: 0.32, h: 0.58 },
  // Narrower, with an upright label (the layouts as they are since #83).
  cartridgeTall: { x: 0.06, y: 0.07, w: 0.25, h: 0.6 },
  postcardFront: { x: 0.05, y: 0.08, w: 0.34, h: 0.36 },
  postcardLow: { x: 0.05, y: 0.11, w: 0.34, h: 0.36 },
  postcardBack: { x: 0.04, y: 0.48, w: 0.58, h: 0.45 },
  stamp: { x: 0.5, y: 0.5, w: 0.09, h: 0.17 },
  sleeve: { x: 0.05, y: 0.1, w: 0.28, h: 0.498 },
  vinyl: disc(0.34, 0.349, 0.46),
} satisfies Record<string, Box>;

/** The TV's screen, the cartridge's label and the postcard's picture, in fractions of their box. */
export const TV_SCREEN: Box = { x: 0.04, y: 0.2, w: 0.66, h: 0.7 };
export const CART_LABEL: Box = { x: 0.08, y: 0.16, w: 0.84, h: 0.64 };
export const CART_TALL_LABEL: Box = { x: 0.14, y: 0.145, w: 0.72, h: 0.63 };
export const POSTCARD_PHOTO: Box = { x: 0.04, y: 0.065, w: 0.92, h: 0.87 };
/** Height of a window's title bar, in pixels. */
export const WINDOW_BAR = 56;
/** The postcard's address lines, in screen heights: under the title, then under each details row. */
export const POSTCARD_LINES = [0.745, 0.78, 0.81, 0.84, 0.87];

/** Contrast of two RRGGBB colors (1 to 21), as the readability checks count it. */
function contrastOf(a: string, b: string): number {
  const lum = (h: string) => {
    const ch = (i: number) => {
      const c = (parseInt(h.slice(i, i + 2), 16) || 0) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/**
 * A window's title bar: the accent, made darker (or lighter) just enough for the selected-text
 * color written on it (the game's name) to read well.
 */
export function windowBarColor(p: Palette6): string {
  const text = p.accentText.slice(0, 6);
  const toward = contrastOf(text, '000000') > contrastOf(text, 'FFFFFF') ? '000000' : 'FFFFFF';
  for (let t = 0; t < 1; t += 0.02) {
    const c = mixHex(p.accent, toward, t);
    if (contrastOf(text, c) >= 4.5) return c;
  }
  return toward;
}

const px = (b: Box): [number, number] => [Math.round(b.w * W), Math.round(b.h * H)];
const inPx = (b: Box, s: Box) => {
  const [w, h] = px(b);
  return { x: s.x * w, y: s.y * h, w: s.w * w, h: s.h * h };
};

/** The decorations, by file name, in a design's colors and with its corners. */
export function layoutArt(a: ArtSource, radius: number, pixel = false): Record<string, string> {
  const p = a.palette;
  const ac = hex(p.accent);
  const at = hex(p.accentText);
  const dim = hex(p.dim);
  // Pixel corners stay square; other corners follow the design's, within reason.
  const rr = (max: number) => (pixel ? 0 : Math.min(max, Math.max(6, radius)));

  // An old TV: a chunky cabinet with rabbit-ear antennas, a dark screen, two knobs and a speaker.
  const tv = (() => {
    const [w, h] = px(PROP_BOX.tv);
    const body = mixHex(p.bg2, p.accent, 0.35);
    const dark = hex(mixHex(body, '000000', 0.45));
    const light = hex(mixHex(body, 'FFFFFF', 0.3));
    const top = h * 0.13;
    const bh = h * 0.84;
    const s = inPx(PROP_BOX.tv, TV_SCREEN);
    const ax = s.x + s.w / 2;
    const kx = w * 0.85;
    const knob = (y: number, r: number, turn: number) => {
      const a0 = (turn * Math.PI) / 180;
      return `<circle cx="${f(kx)}" cy="${f(y)}" r="${r}" fill="${dark}"/><circle cx="${f(kx)}" cy="${f(y)}" r="${r - 10}" fill="${ac}"/><line x1="${f(kx)}" y1="${f(y)}" x2="${f(kx + Math.cos(a0) * (r - 14))}" y2="${f(y + Math.sin(a0) * (r - 14))}" stroke="${light}" stroke-width="7" stroke-linecap="round"/>`;
    };
    const grille = Array.from({ length: 6 }, (_, i) => `<rect x="${f(kx - w * 0.08)}" y="${f(top + bh * (0.64 + i * 0.045))}" width="${f(w * 0.16)}" height="7" rx="3.5" fill="${dark}"/>`).join('');
    const feet = [0.1, 0.82].map((x) => `<rect x="${f(w * x)}" y="${f(top + bh - 4)}" width="${f(w * 0.08)}" height="${f(h - top - bh + 2)}" rx="4" fill="${dark}"/>`).join('');
    return svg(
      w,
      h,
      `<path d="M${f(ax - 6)} ${f(top - 10)}L${f(ax - 150)} 12M${f(ax + 6)} ${f(top - 10)}L${f(ax + 130)} 8" stroke="${dim}" stroke-width="6" stroke-linecap="round"/><circle cx="${f(ax - 150)}" cy="12" r="9" fill="${dim}"/><circle cx="${f(ax + 130)}" cy="8" r="9" fill="${dim}"/>` +
        `<path d="M${f(ax - 56)} ${f(top + 2)}A56 34 0 0 1 ${f(ax + 56)} ${f(top + 2)}Z" fill="${dark}"/>` +
        feet +
        `<rect x="5" y="${f(top)}" width="${w - 10}" height="${f(bh)}" rx="${rr(44)}" fill="${hex(body)}" stroke="${dark}" stroke-width="6"/>` +
        `<path d="M${rr(44) + 14} ${f(top + 12)}H${f(w - rr(44) - 14)}" stroke="${light}" stroke-width="5" stroke-linecap="round" stroke-opacity="0.7"/>` +
        `<rect x="${f(s.x - 18)}" y="${f(s.y - 18)}" width="${f(s.w + 36)}" height="${f(s.h + 36)}" rx="${rr(40)}" fill="${dark}"/>` +
        `<rect x="${f(s.x)}" y="${f(s.y)}" width="${f(s.w)}" height="${f(s.h)}" rx="${rr(28)}" fill="#0B0C0E"/>` +
        knob(top + bh * 0.2, 54, -50) +
        knob(top + bh * 0.44, 42, 30) +
        grille,
    );
  })();

  // An old computer window: a frame with a title bar in the accent, three buttons, a sunken inside.
  const window = (b: Box) => {
    const [w, h] = px(b);
    const body = hex(a.windowColor ?? mixHex(p.bg, p.text, 0.07));
    const edge = hex(mixHex(a.windowColor ?? p.bg, p.text, 0.35));
    const r = rr(12);
    const bs = 30;
    const buttons = [0, 1, 2]
      .map((i) => {
        const x = w - 20 - bs - i * (bs + 10);
        const y = (WINDOW_BAR - bs) / 2 + 3;
        // Close, then make bigger, then make smaller, from the right.
        const icon = [
          `<path d="M${x + 9} ${y + 9}L${x + 21} ${y + 21}M${x + 21} ${y + 9}L${x + 9} ${y + 21}" stroke="${at}" stroke-width="4" stroke-linecap="round"/>`,
          `<rect x="${x + 8}" y="${y + 8}" width="14" height="13" fill="none" stroke="${at}" stroke-width="3"/>`,
          `<path d="M${x + 8} ${y + 21}H${x + 22}" stroke="${at}" stroke-width="4"/>`,
        ][i];
        return `<rect x="${x}" y="${y}" width="${bs}" height="${bs}" rx="${Math.min(r, 5)}" fill="${at}" fill-opacity="0.18" stroke="${at}" stroke-opacity="0.75" stroke-width="2"/>${icon}`;
      })
      .join('');
    return svg(
      w,
      h,
      `<rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="${r}" fill="${body}" stroke="${edge}" stroke-width="4"/>` +
        `<rect x="8" y="8" width="${w - 16}" height="${WINDOW_BAR - 6}" rx="${Math.max(0, r - 4)}" fill="#${windowBarColor(p)}"/>` +
        `<path d="M14 ${WINDOW_BAR + 1}H${w - 14}" stroke="#000000" stroke-opacity="0.25" stroke-width="3"/>` +
        buttons +
        `<rect x="16" y="${WINDOW_BAR + 10}" width="${w - 32}" height="${h - WINDOW_BAR - 26}" rx="${Math.max(0, r - 6)}" fill="none" stroke="${edge}" stroke-opacity="0.6" stroke-width="2"/>` +
        // Old raised windows: a light top and left edge, a dark bottom and right one.
        (a.windowColor ? `<path d="M7 ${h - 8}V7H${w - 8}" fill="none" stroke="#FFFFFF" stroke-opacity="0.85" stroke-width="3"/><path d="M8 ${h - 6}H${w - 6}V8" fill="none" stroke="#000000" stroke-opacity="0.3" stroke-width="3"/>` : ''),
    );
  };

  // A game cartridge: grip ridges on top, a label in the accent (the cover sits on it), contacts.
  const cartridge = (box: Box, spot: Box) => {
    const [w, h] = px(box);
    const body = mixHex(p.bg2, p.dim, 0.45);
    const dark = hex(mixHex(body, '000000', 0.4));
    const light = hex(mixHex(body, 'FFFFFF', 0.25));
    const c = pixel ? 24 : 40;
    const foot = h * 0.86;
    const l = inPx(box, spot);
    const ridges = Array.from({ length: 5 }, (_, i) => `<path d="M${f(w * 0.22)} ${f(h * (0.035 + i * 0.02))}H${f(w * 0.78)}" stroke="${dark}" stroke-width="5" stroke-linecap="round"/>`).join('');
    const pins = Array.from({ length: 16 }, (_, i) => `<rect x="${f(40 + ((w - 80) * (i + 0.25)) / 16)}" y="${f(foot + 14)}" width="${f(((w - 80) / 16) * 0.5)}" height="${f((h - foot) * 0.55)}" rx="2" fill="${light}" fill-opacity="0.55"/>`).join('');
    return svg(
      w,
      h,
      `<path d="M${c} 3H${w - c}L${w - 3} ${c}V${f(foot)}H${w - 30}V${h - 3}H30V${f(foot)}H3V${c}Z" fill="${hex(body)}" stroke="${dark}" stroke-width="6" stroke-linejoin="round"/>` +
        `<path d="M${c + 6} 12H${w - c - 6}" stroke="${light}" stroke-width="4" stroke-linecap="round" stroke-opacity="0.7"/>` +
        ridges +
        `<rect x="${f(l.x - 10)}" y="${f(l.y - 10)}" width="${f(l.w + 20)}" height="${f(l.h + 20)}" rx="${rr(18)}" fill="${dark}"/>` +
        `<rect x="${f(l.x)}" y="${f(l.y)}" width="${f(l.w)}" height="${f(l.h)}" rx="${rr(12)}" fill="${ac}"/>` +
        `<path d="M${f(w / 2 - 22)} ${f(foot - 34)}H${f(w / 2 + 22)}L${f(w / 2)} ${f(foot - 12)}Z" fill="${dark}"/>` +
        pins,
    );
  };

  // A postcard: the picture side (a light border round the screenshot) and the written side.
  const paper = mixHex(p.bg2, p.text, 0.08);
  const front = (() => {
    const [w, h] = px(PROP_BOX.postcardFront);
    const ph = inPx(PROP_BOX.postcardFront, POSTCARD_PHOTO);
    const card = hex(mixHex('F6F1E7', p.accent, 0.08));
    return svg(w, h, `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${rr(10)}" fill="${card}" stroke="#000000" stroke-opacity="0.25" stroke-width="3"/><rect x="${f(ph.x)}" y="${f(ph.y)}" width="${f(ph.w)}" height="${f(ph.h)}" fill="none" stroke="#000000" stroke-opacity="0.12" stroke-width="2"/>`);
  })();
  const back = (() => {
    const b = PROP_BOX.postcardBack;
    const [w, h] = px(b);
    const edge = hex(mixHex(paper, p.text, 0.25));
    const lines = POSTCARD_LINES.map((y) => `<path d="M${f(w * 0.53)} ${f((y - b.y) * H)}H${f(w * 0.96)}" stroke="${dim}" stroke-opacity="0.4" stroke-width="2"/>`).join('');
    // A postmark beside the stamp, its wavy lines running under it.
    const mx = (0.455 - b.x) * W;
    const my = (0.575 - b.y) * H;
    const waves = [-14, 0, 14].map((dy) => `<path d="M${f(mx + 58)} ${f(my + dy)}q18 -10 36 0t36 0t36 0t36 0" fill="none" stroke="${dim}" stroke-opacity="0.45" stroke-width="3"/>`).join('');
    return svg(
      w,
      h,
      `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${rr(10)}" fill="${hex(paper)}" stroke="${edge}" stroke-width="3"/>` +
        `<path d="M${f(w / 2)} ${f(h * 0.1)}V${f(h * 0.9)}" stroke="${dim}" stroke-opacity="0.45" stroke-width="2"/>` +
        lines +
        `<circle cx="${f(mx)}" cy="${f(my)}" r="50" fill="none" stroke="${dim}" stroke-opacity="0.45" stroke-width="4"/><circle cx="${f(mx)}" cy="${f(my)}" r="38" fill="none" stroke="${dim}" stroke-opacity="0.35" stroke-width="2"/>` +
        waves,
    );
  })();
  // A stamp with a perforated edge (holes in the postcard's color); the cover sits in its frame.
  const stamp = (() => {
    const [w, h] = px(PROP_BOX.stamp);
    const holes: string[] = [];
    const step = 18;
    for (let x = step / 2; x < w; x += step) holes.push(`<circle cx="${f(x)}" cy="0" r="6"/><circle cx="${f(x)}" cy="${h}" r="6"/>`);
    for (let y = step / 2; y < h; y += step) holes.push(`<circle cx="0" cy="${f(y)}" r="6"/><circle cx="${w}" cy="${f(y)}" r="6"/>`);
    return svg(w, h, `<rect width="${w}" height="${h}" fill="#FBF8F2"/><g fill="${hex(paper)}">${holes.join('')}</g><rect x="13" y="13" width="${w - 26}" height="${h - 26}" fill="${ac}"/>`);
  })();

  // A record sleeve (the cover sits on it, open on the right) and its vinyl disc.
  const sleeve = (() => {
    const [w, h] = px(PROP_BOX.sleeve);
    const body = mixHex(p.bg2, p.accent, 0.3);
    const dark = hex(mixHex(body, '000000', 0.4));
    return svg(w, h, `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${rr(8)}" fill="${hex(body)}" stroke="${dark}" stroke-width="3"/><circle cx="${w / 2}" cy="${h / 2}" r="${f(w * 0.42)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.1" stroke-width="10"/><rect x="${w - 16}" y="10" width="8" height="${h - 20}" rx="4" fill="#000000" fill-opacity="0.35"/>`);
  })();
  const vinyl = (() => {
    const [w] = px(PROP_BOX.vinyl);
    const c = w / 2;
    const grooves: string[] = [];
    for (let r = c * 0.38; r < c * 0.96; r += 9) grooves.push(`<circle cx="${f(c)}" cy="${f(c)}" r="${f(r)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.07" stroke-width="2"/>`);
    // The shine and the label's lines turn with the disc, so you can see it spin.
    const shine = (s: number, op: number) => `<path d="M${f(c - s * c * 0.82)} ${f(c - s * c * 0.3)}A${f(c * 0.87)} ${f(c * 0.87)} 0 0 1 ${f(c - s * c * 0.3)} ${f(c - s * c * 0.82)}" fill="none" stroke="#FFFFFF" stroke-opacity="${op}" stroke-width="12" stroke-linecap="round"/>`;
    return svg(
      w,
      w,
      `<circle cx="${f(c)}" cy="${f(c)}" r="${f(c - 2)}" fill="#141416"/>${grooves.join('')}` +
        shine(1, 0.16) +
        shine(-1, 0.1) +
        `<circle cx="${f(c)}" cy="${f(c)}" r="${f(c * 0.34)}" fill="${ac}"/><circle cx="${f(c)}" cy="${f(c)}" r="${f(c * 0.3)}" fill="none" stroke="${at}" stroke-opacity="0.35" stroke-width="2"/>` +
        `<rect x="${f(c - c * 0.18)}" y="${f(c - c * 0.2)}" width="${f(c * 0.36)}" height="${f(c * 0.06)}" rx="${f(c * 0.03)}" fill="${at}" fill-opacity="0.7"/><rect x="${f(c - c * 0.12)}" y="${f(c + c * 0.12)}" width="${f(c * 0.24)}" height="${f(c * 0.045)}" rx="${f(c * 0.02)}" fill="${at}" fill-opacity="0.5"/>` +
        `<circle cx="${f(c)}" cy="${f(c)}" r="${f(c * 0.035)}" fill="${hex(p.bg)}"/>`,
    );
  })();

  return {
    'tv.svg': tv,
    'window-info.svg': window(PROP_BOX.windowInfo),
    'window-list.svg': window(PROP_BOX.windowList),
    'cartridge.svg': cartridge(PROP_BOX.cartridge, CART_LABEL),
    'cartridge-tall.svg': cartridge(PROP_BOX.cartridgeTall, CART_TALL_LABEL),
    'postcard-front.svg': front,
    'postcard-back.svg': back,
    'stamp.svg': stamp,
    'sleeve.svg': sleeve,
    'vinyl.svg': vinyl,
  };
}
