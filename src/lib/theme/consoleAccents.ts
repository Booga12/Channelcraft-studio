// An accent colour for each console (#66): a console's own designAccent, written the way
// RetroBat reads per-console values (a second definition with if="${system.theme} == '…'", see
// consoles.ts), with its own designAccentText next to it so small accent text stays readable.
// Consoles left alone keep the theme's accent. Backgrounds keep the theme's colours.
//
// Every block of design colours gets the console's lines: theme.xml's, and each colour set file
// of RetroBat's menu options (included later, so its shared accent would otherwise win). Each
// block's text shade is worked out on that block's own backgrounds.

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
export const hex6 = (c: string | undefined) => (c && /^[0-9a-fA-F]{6}/.test(c.trim()) ? c.trim().slice(0, 6).toUpperCase() : null);

/** A colour typed in: RRGGBB (a leading # and an alpha are fine), or null when it isn't one. */
export function accentInput(v: string): string | null {
  const m = v.trim().replace(/^#/, '').match(/^([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/);
  return m ? m[1].toUpperCase() : null;
}

/** A <variables> block that holds the design's shared accent, with its definitions by name. */
export interface Block {
  file: ThemeFile;
  shared: Map<string, XElement>;
  /** Each console's own definitions, by variable name, then console. */
  own: Map<string, Map<string, XElement>>;
}

/** Every block of design colours in the theme's files, in file order. */
export function blocks(project: ThemeProject): Block[] {
  const out: Block[] = [];
  const walk = (file: ThemeFile, el: XElement) => {
    for (const k of elements(el)) {
      if (k.name !== 'variables') {
        walk(file, k);
        continue;
      }
      const shared = new Map<string, XElement>();
      const own = new Map<string, Map<string, XElement>>();
      for (const v of elements(k)) {
        const theme = consoleOf(v);
        if (!theme) shared.set(v.name, v);
        else {
          if (!own.has(v.name)) own.set(v.name, new Map());
          own.get(v.name)!.set(theme, v);
        }
      }
      if (shared.has(ACCENT) || own.has(ACCENT)) out.push({ file, shared, own });
    }
  };
  for (const f of project.files.values()) if (f.doc.root) walk(f, f.doc.root);
  return out;
}

export const valueOf = (b: Block, n: XElement) => textOf(b.file.doc, n).trim();

/** The consoles (by theme name) that have their own accent, and its colour (RRGGBB). */
export function consoleAccents(project: ThemeProject): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of blocks(project)) {
    for (const [theme, n] of b.own.get(ACCENT) ?? []) {
      const c = hex6(valueOf(b, n));
      if (c) out.set(theme, c);
    }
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

/** A block's own shared colours (where it has them), over `fallback`. */
export function blockBase(b: Block, fallback: AccentBase): AccentBase {
  const v = (n: string) => {
    const node = b.shared.get(n);
    return node ? valueOf(b, node) : undefined;
  };
  const bg = hex6(v('designBackground')) ?? fallback.bg;
  return {
    accent: hex6(v(ACCENT)) ?? fallback.accent,
    bg,
    bg2: hex6(v('designBackground2')) ?? (v('designBackground') ? bg : fallback.bg2),
    panel: v('designPanel') || fallback.panel,
    selectedText: hex6(v('designSelectedText')) ?? fallback.selectedText,
  };
}

/** The small-text shade of a console's accent (RRGGBBAA), readable on the theme's backgrounds. */
export const accentTextFor = (accent: string, b: AccentBase) => `${accentForText(accent, b.bg, b.bg2, b.panel)}FF`;

/** Whether the highlighted game's text reads well on this accent (#62's check: 3 to 1). */
export const accentReadable = (accent: string, b: AccentBase) => contrast(b.selectedText, accent.slice(0, 6)) >= 3;

/** The accent made readable under the highlighted game's text (#62's nudge). */
export const readableAccent = (accent: string, b: AccentBase) => nudgeReadable(`${accent.slice(0, 6)}FF`, [b.selectedText]).slice(0, 6);

/** A variable's line for one console. */
export const consoleLine = (name: string, theme: string, value: string) => markup(name, theme, value);

const markup = (name: string, theme: string, value: string) => `<${name} if="${escapeAttr(`\${system.theme} == '${theme}'`)}">${value}</${name}>`;

/**
 * The changes that give a console its own accent (and text shade), or take it away (null), in
 * every block of design colours. `base` is the theme's colours as shown; a block's own colours
 * (a colour set) win for its text shade. `now` overrides a block's shared colours (a change
 * being made in the same step).
 */
export function consoleAccentChanges(project: ThemeProject, theme: string, accent: string | null, base: AccentBase, now?: (file: ThemeFile) => Partial<AccentBase> | undefined): Change[] {
  const out: Change[] = [];
  for (const b of blocks(project)) {
    const colours = { ...blockBase(b, base), ...(now?.(b.file) ?? {}) };
    for (const [name, value] of [
      [ACCENT, accent ? `${accent.slice(0, 6)}FF` : null],
      [ACCENT_TEXT, accent ? accentTextFor(accent, colours) : null],
    ] as const) {
      const own = b.own.get(name)?.get(theme);
      if (!value) {
        if (own) out.push({ file: b.file, patch: patchRemoveNode(b.file.doc, own) });
        continue;
      }
      if (own) {
        if (valueOf(b, own) !== value) out.push(setTextChange(b.file, own, value));
        continue;
      }
      // Right after the block's shared definition (the text shade after the console's accent
      // when the block has no shared one, as in themes made before #45).
      const after = b.shared.get(name) ?? (name === ACCENT_TEXT ? b.shared.get(ACCENT) : undefined);
      if (after) out.push({ file: b.file, patch: patchInsertAfter(b.file.doc, after, markup(name, theme, value)) });
    }
  }
  return out;
}

/**
 * The per-console text shades again, after shared colours changed: `now` gives a block's new
 * shared colours (by file). Consoles with an accent but no text shade of their own get one.
 */
export function consoleAccentTextChanges(project: ThemeProject, base: AccentBase, now?: (file: ThemeFile) => Partial<AccentBase> | undefined): Change[] {
  const out: Change[] = [];
  for (const b of blocks(project)) {
    const colours = { ...blockBase(b, base), ...(now?.(b.file) ?? {}) };
    for (const [theme, accentNode] of b.own.get(ACCENT) ?? []) {
      const accent = hex6(valueOf(b, accentNode));
      if (!accent) continue;
      const value = accentTextFor(accent, colours);
      const own = b.own.get(ACCENT_TEXT)?.get(theme);
      if (own) {
        if (valueOf(b, own) !== value) out.push(setTextChange(b.file, own, value));
      } else {
        const after = b.shared.get(ACCENT_TEXT) ?? accentNode;
        out.push({ file: b.file, patch: patchInsertAfter(b.file.doc, after, markup(ACCENT_TEXT, theme, value)) });
      }
    }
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
