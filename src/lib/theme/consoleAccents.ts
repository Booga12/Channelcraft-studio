// An accent colour for each console (#66): a console's own designAccent, written the way
// RetroBat reads per-console values (a second definition with if="${system.theme} == '…'", see
// consoles.ts), with its own designAccentText next to it so small accent text stays readable.
// Consoles left alone keep the theme's accent. Backgrounds keep the theme's colours.

import { accentForText } from './designs';
import { consoleOf, sharedIn } from './consoles';
import type { Change } from './edits';
import { setTextChange } from './edits';
import { elements, escapeAttr, patchInsertAfter, patchRemoveNode, textOf, type XElement } from '../xml/cst';
import type { ThemeFile, ThemeProject } from './project';
import type { Resolution } from './resolver';
import { contrast } from './presets';
import { nudgeReadable } from './readability';

const ACCENT = 'designAccent';
const ACCENT_TEXT = 'designAccentText';
const hex6 = (c: string | undefined) => (c && /^[0-9a-fA-F]{6}/.test(c.trim()) ? c.trim().slice(0, 6).toUpperCase() : null);

/**
 * Every console's own definition of a variable, read from the theme's files (the resolution
 * only holds the ones for the console being shown).
 */
function ownDefs(project: ThemeProject, name: string): Map<string, { file: ThemeFile; node: XElement; value: string }> {
  const out = new Map<string, { file: ThemeFile; node: XElement; value: string }>();
  const walk = (file: ThemeFile, el: XElement) => {
    for (const k of elements(el)) {
      if (el.name === 'variables' && k.name === name) {
        const theme = consoleOf(k);
        if (theme) out.set(theme, { file, node: k, value: textOf(file.doc, k).trim() });
      } else walk(file, k);
    }
  };
  for (const f of project.files.values()) if (f.doc.root) walk(f, f.doc.root);
  return out;
}

/** The consoles (by theme name) that have their own accent, and its colour (RRGGBB). */
export function consoleAccents(project: ThemeProject): Map<string, string> {
  const out = new Map<string, string>();
  for (const [theme, d] of ownDefs(project, ACCENT)) {
    const c = hex6(d.value);
    if (c) out.set(theme, c);
  }
  return out;
}

/** The theme's shared colours a console accent is worked out against. */
export interface AccentBase {
  accent: string;
  bg: string;
  bg2: string;
  panel: string;
  /** Text on the highlight bar (designSelectedText). */
  selectedText: string;
}

export function accentBase(res: Resolution): AccentBase | null {
  const v = (n: string) => (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n))?.value.trim();
  const accent = hex6(v(ACCENT));
  if (!accent) return null;
  const bg = hex6(v('designBackground')) ?? '000000';
  return { accent, bg, bg2: hex6(v('designBackground2')) ?? bg, panel: v('designPanel') || 'FFFFFF14', selectedText: hex6(v('designSelectedText')) ?? 'FFFFFF' };
}

/** The small-text shade of a console's accent (RRGGBBAA), readable on the theme's backgrounds. */
export const accentTextFor = (accent: string, b: AccentBase) => `${accentForText(accent, b.bg, b.bg2, b.panel)}FF`;

/** Whether the highlighted game's text reads well on this accent (#62's check: 3 to 1). */
export const accentReadable = (accent: string, b: AccentBase) => contrast(b.selectedText, accent.slice(0, 6)) >= 3;

/** The accent made readable under the highlighted game's text (#62's nudge). */
export const readableAccent = (accent: string, b: AccentBase) => nudgeReadable(`${accent.slice(0, 6)}FF`, [b.selectedText]).slice(0, 6);

const markup = (name: string, theme: string, value: string) => `<${name} if="${escapeAttr(`\${system.theme} == '${theme}'`)}">${value}</${name}>`;

/**
 * The changes that give a console its own accent (and text shade), or take it away (null). Each
 * console's two definitions sit right after the shared ones, as RetroBat needs.
 */
export function consoleAccentChanges(project: ThemeProject, res: Resolution, theme: string, accent: string | null, b: AccentBase): Change[] {
  const out: Change[] = [];
  for (const [name, value] of [
    [ACCENT, accent ? `${accent.slice(0, 6)}FF` : null],
    [ACCENT_TEXT, accent ? accentTextFor(accent, b) : null],
  ] as const) {
    const history = res.varHistory.get(name);
    const own = ownDefs(project, name).get(theme);
    if (!value) {
      if (own) out.push({ file: own.file, patch: patchRemoveNode(own.file.doc, own.node) });
      continue;
    }
    if (own) {
      if (own.value.trim() !== value) out.push(setTextChange(own.file, own.node, value));
      continue;
    }
    const base = sharedIn(history) ?? res.vars.get(name);
    if (base) out.push({ file: base.file, patch: patchInsertAfter(base.file.doc, base.node, markup(name, theme, value)) });
  }
  return out;
}

/**
 * The per-console text shades again, after the theme's backgrounds changed (a palette): `now`
 * gives the new shared colours.
 */
export function consoleAccentTextChanges(project: ThemeProject, b: AccentBase): Change[] {
  const out: Change[] = [];
  const texts = ownDefs(project, ACCENT_TEXT);
  for (const [theme, accent] of consoleAccents(project)) {
    const own = texts.get(theme);
    const value = accentTextFor(accent, b);
    if (own && own.value.trim() !== value) out.push(setTextChange(own.file, own.node, value));
  }
  return out;
}

/** The lines of a fresh design colours block for each console's accent (after the shared ones). */
export function consoleAccentLines(accents: Map<string, string>, b: AccentBase): { accent: string[]; text: string[] } {
  const accent: string[] = [];
  const text: string[] = [];
  for (const [theme, c] of accents) {
    accent.push(`  ${markup(ACCENT, theme, `${c}FF`)}`);
    text.push(`  ${markup(ACCENT_TEXT, theme, accentTextFor(c, b))}`);
  }
  return { accent, text };
}

// ---- suggested colours: hues spread round the colour wheel, as bright and strong as the theme's accent ----

function toHsl(c: string): [number, number, number] {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * A colour for each console: hues spread evenly round the wheel starting from the theme's
 * accent, with its brightness and strength (a grey accent gets some colour), each made readable
 * under the highlighted game's text. The app's own picks, not official console colours.
 */
export function suggestAccents(themes: string[], b: AccentBase): Map<string, string> {
  const [h0, s0, l0] = toHsl(b.accent);
  const s = Math.max(s0, 0.55);
  const l = Math.min(Math.max(l0, 0.35), 0.65);
  const out = new Map<string, string>();
  themes.forEach((t, i) => {
    const hue = (h0 + (360 * (i + 1)) / (themes.length + 1)) % 360;
    out.set(t, readableAccent(fromHsl(hue, s, l), b));
  });
  return out;
}
