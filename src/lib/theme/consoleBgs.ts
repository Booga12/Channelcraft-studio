// How strongly the made console backgrounds (#80) show, and the accent text over them. Both
// follow the theme's colours, so they are settled after every edit, in the same undo step (see
// commit in editor.svelte.ts), in every block of design colours: theme.xml's, and each colour set
// file of RetroBat's menu options.
//
// The strength is one shared value (designConsoleBgStrength): the strongest of 4 to 12% at which
// the console screen's text still reads well (3:1) over the tinted picture
// (fainter still where the text only just reads well as it is). A console gets a line of its own
// where its own colours need it fainter, and 0 where a background of your own shows. On some light designs
// even 4% is too much for the accent as small text: that shade is then darkened a little.

import type { Change } from './edits';
import { setTextChange } from './edits';
import { patchInsertAfter, patchRemoveNode, type XElement } from '../xml/cst';
import { accentForText } from './designs';
import { blockBase, blocks, consoleLine, hex6, valueOf, type AccentBase, type Block } from './consoleAccents';
import { contrast, mix, over } from './presets';
import type { ThemeProject } from './project';
import { READABLE } from './readability';

export const STRENGTH_VAR = 'designConsoleBgStrength';
export const WASH_MIN = 0.04;
/** Fainter than usual, for the few themes whose text only just reads well as it is. */
export const WASH_FAINT = 0.01;
export const WASH_MAX = 0.12;

/** The backgrounds text can sit on, under a picture tinted `accent` at `wash`: plain, and through a panel. */
function backs(b: Pick<AccentBase, 'bg' | 'bg2' | 'panel'>, accent: string, wash: number): string[] {
  return [b.bg, b.bg2].flatMap((x) => {
    const under = mix(x.slice(0, 6), accent.slice(0, 6), wash);
    return [under, over(b.panel, under)];
  });
}

/** The colours the strength is worked out from. */
const COLOURS = ['designAccent', 'designAccentText', 'designBackground', 'designBackground2', 'designPanel', 'designText', 'designDimText'];

const reads = (text: string, behind: string) => contrast(over(text, behind), behind) >= READABLE;

/** The strongest wash (12% down to 4%, or less where it has to be) at which every text that reads well without it still does. */
export function washStrength(b: Pick<AccentBase, 'bg' | 'bg2' | 'panel'>, accents: { accent: string; texts: string[] }[]): number {
  for (let pct = Math.round(WASH_MAX * 200); pct > WASH_FAINT * 200; pct--) {
    const wash = pct / 200;
    if (accents.every(({ accent, texts }) => {
      // Each background on its own: text already hard to read on one still counts on the others.
      const plain = backs(b, accent, 0);
      const washed = backs(b, accent, wash);
      return texts.every((t) => plain.every((x, i) => !reads(t, x) || reads(t, washed[i])));
    })) return wash;
  }
  return WASH_FAINT;
}

/** Consoles whose made background is hidden because one of your own shows: all of them, or some (theme names). */
export type OwnBackgrounds = 'all' | Set<string>;

function settleBlock(project: ThemeProject, b: Block, fallback: AccentBase, on: boolean, own: OwnBackgrounds, out: Change[]) {
  const c = blockBase(b, fallback);
  // The accent as small text: only the shade the app works out itself; one you picked stays.
  const shade = (accent: string, node: XElement | undefined): string => {
    const now = node ? valueOf(b, node) : '';
    if (!node || !hex6(now)) return now || accent;
    const plain = accentForText(accent, c.bg, c.bg2, c.panel);
    const washed = accentForText(accent, c.bg, c.bg2, c.panel, WASH_MIN);
    const want = on ? washed : plain;
    const made = [plain, washed].map((x) => x.toUpperCase()).includes(hex6(now)!);
    if (!made || hex6(now) === want.toUpperCase()) return now;
    out.push(setTextChange(b.file, node, `${want}FF`));
    return `${want}FF`;
  };
  const sharedText = shade(c.accent, b.shared.get('designAccentText'));
  const smallOf = new Map<string, string>();
  for (const [theme, node] of b.own.get('designAccent') ?? []) {
    const accent = hex6(valueOf(b, node));
    const line = b.own.get('designAccentText')?.get(theme);
    if (accent && line) smallOf.set(theme, shade(accent, line));
  }

  const strength = b.shared.get(STRENGTH_VAR);
  const perConsole = b.own.get(STRENGTH_VAR) ?? new Map<string, XElement>();
  // Lines taken out and put in at one spot would touch: the new ones go in on the next pass.
  let dropped = false;
  const drop = (n: XElement) => {
    dropped = true;
    out.push({ file: b.file, patch: patchRemoveNode(b.file.doc, n) });
  };
  if (!on) {
    if (strength) drop(strength);
    for (const n of perConsole.values()) drop(n);
    return;
  }
  const colour = (n: string, theme?: string) => {
    const node = (theme && b.own.get(n)?.get(theme)) || b.shared.get(n);
    return node ? valueOf(b, node) : '';
  };
  // A console's colours: its own over the shared ones ("only this console" can set any of them).
  const strengthOf = (theme?: string, small = colour('designAccentText', theme)): number => {
    const bg = hex6(colour('designBackground', theme)) ?? c.bg;
    const at = { bg, bg2: hex6(colour('designBackground2', theme)) ?? (colour('designBackground', theme) ? bg : c.bg2), panel: colour('designPanel', theme) || c.panel };
    return washStrength(at, [{ accent: hex6(colour('designAccent', theme)) ?? c.accent, texts: [colour('designText', theme), colour('designDimText', theme), small].filter((t) => hex6(t)) }]);
  };
  const shared = own === 'all' ? 0 : strengthOf(undefined, sharedText);
  // Lines for one console: 0 where your own picture shows, fainter where its own colours need it.
  const want = new Map<string, string>();
  if (own !== 'all') {
    for (const theme of new Set(COLOURS.flatMap((n) => [...(b.own.get(n)?.keys() ?? [])]))) {
      const s = strengthOf(theme, smallOf.get(theme));
      if (s < shared) want.set(theme, String(s));
    }
    for (const theme of own) want.set(theme, '0');
  }
  const value = String(shared);
  for (const [theme, n] of perConsole) {
    const w = want.get(theme);
    if (w === undefined) drop(n);
    else if (valueOf(b, n) !== w) out.push(setTextChange(b.file, n, w));
  }
  const lines = [...want].filter(([t]) => !perConsole.has(t)).map(([t, w]) => consoleLine(STRENGTH_VAR, t, w));
  if (strength) {
    if (valueOf(b, strength) !== value) out.push(setTextChange(b.file, strength, value));
    if (lines.length && !dropped) out.push({ file: b.file, patch: patchInsertAfter(b.file.doc, [...perConsole.values()].at(-1) ?? strength, lines.join('\n')) });
  } else {
    const at = b.shared.get('designBackground') ?? b.shared.get('designAccent');
    if (at) out.push({ file: b.file, patch: patchInsertAfter(b.file.doc, at, [`<${STRENGTH_VAR}>${value}</${STRENGTH_VAR}>`, ...lines].join('\n')) });
  }
}

/** The changes that make the strength and the accent's text shade right for the theme as it is now (none when they are; may take a second pass). */
export function settleConsoleBgs(project: ThemeProject, base: AccentBase, on: boolean, own: OwnBackgrounds): Change[] {
  const out: Change[] = [];
  for (const b of blocks(project)) settleBlock(project, b, base, on, own, out);
  return out;
}

/** The shared strength, and the consoles whose made background is hidden (their own picture shows). */
export function sharedStrength(project: ThemeProject): { value: string; hidden: Set<string> } | null {
  const b = blocks(project).find((x) => x.file === project.entry && x.shared.has(STRENGTH_VAR));
  if (!b) return null;
  return { value: valueOf(b, b.shared.get(STRENGTH_VAR)!), hidden: new Set([...(b.own.get(STRENGTH_VAR) ?? [])].filter(([, n]) => Number(valueOf(b, n)) === 0).map(([t]) => t)) };
}
