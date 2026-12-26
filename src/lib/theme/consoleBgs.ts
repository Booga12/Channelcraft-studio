// How strongly the made console backgrounds (#80) show, and the accent text over them. Both
// follow the theme's colours, so they are settled after every edit, in the same undo step (see
// commit in editor.svelte.ts), in every block of design colours: theme.xml's, and each colour set
// file of RetroBat's menu options.
//
// The strength is one shared value (designConsoleBgStrength): the strongest of 4 to 12% at which
// the console screen's text still reads well (3:1) over the tinted picture, for the theme's accent
// and each console's own (fainter still where the text only just reads well as it is). Where a background of your own shows, it is 0. On some light designs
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
  const text = (n: string) => {
    const node = b.shared.get(n);
    return node ? valueOf(b, node) : '';
  };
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
  const accents = [{ accent: c.accent, small: sharedText }];
  for (const [theme, node] of b.own.get('designAccent') ?? []) {
    const accent = hex6(valueOf(b, node));
    if (accent) accents.push({ accent, small: shade(accent, b.own.get('designAccentText')?.get(theme)) });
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
  const plainTexts = ['designText', 'designDimText'].map(text).filter((t) => hex6(t));
  const value = own === 'all' ? '0' : String(washStrength(c, accents.map((a) => ({ accent: a.accent, texts: [...plainTexts, a.small] }))));
  const off = own === 'all' ? new Set<string>() : own;
  for (const [theme, n] of perConsole) if (!off.has(theme)) drop(n);
  const lines = [...off].filter((t) => !perConsole.has(t)).map((t) => consoleLine(STRENGTH_VAR, t, '0'));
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
