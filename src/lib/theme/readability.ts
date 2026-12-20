// Is the theme's text easy to read? One check for the Colors panel, Presets and Check theme (#62):
// text and softer text on the background and on panels, the highlighted game's text on the
// highlight bar, and accent-colored text (folder names, stars) on the background. Only the colors
// the theme really draws text with are checked (textVarsUsed), and only plain colors, not text over
// artwork. A fix nudges one color towards black or white until it reads well (with its copies under
// the other color names); the background never changes.
import { contrast, mix, over } from './presets';
import { accentForText } from './designs';
import type { Resolution } from './resolver';

/** The colors a check can change: text, softer text, the highlighted game's text, the accent. */
export type ReadRole = 'text' | 'dim' | 'selected' | 'accent';

/** The theme colors the check reads (RRGGBB or RRGGBBAA). Missing ones are left out. */
export interface ReadableColours {
  bg: string;
  surface?: string;
  text?: string;
  dim?: string;
  accent?: string;
  accentText?: string;
  /** The highlight bars the highlighted game's text is drawn on, when not the accent (RRGGBB or RRGGBBAA). */
  bars?: string[];
}

export interface ReadablePair {
  /** The color a fix changes. */
  fix: ReadRole;
  /** What it is read on. */
  on: 'background' | 'panels' | 'highlight';
  /** The color behind it (RRGGBB). */
  behind: string;
  ratio: number;
  ok: boolean;
  message: string;
}

/** One problem to show: a color hard to read on one or more things behind it. */
export interface ReadableWarning {
  fix: ReadRole;
  /** The worst contrast of its pairs. */
  ratio: number;
  message: string;
  /** Everything behind this color (RRGGBB), to nudge it against. */
  against: string[];
}

/** Under this is hard to read (the app's rule everywhere). */
export const READABLE = 3;

export const READ_NAMES: Record<ReadRole, string> = { text: 'Text', dim: 'Softer text', selected: 'Highlighted game text', accent: 'Accent text' };

/** The variables each color lives in: themes made from a design, and others (New theme's own names). */
export const READ_VARS: Record<'design' | 'plain', Record<ReadRole, string>> = {
  design: { text: 'designText', dim: 'designDimText', selected: 'designSelectedText', accent: 'designAccent' },
  plain: { text: 'textColor', dim: 'dimTextColor', selected: 'selectedTextColor', accent: 'accentColor' },
};

const hex = (c: string | undefined): string | null => {
  const t = (c ?? '').trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(t) ? `${t}FF` : /^[0-9A-F]{8}$/.test(t) ? t : null;
};

/** Contrast of a (maybe see-through) color drawn over an RRGGBB one. */
const readOn = (fg: string, behind: string) => contrast(over(fg, behind), behind);

/** A ratio for showing: rounded down, so 2.96 shows as 2.9, not 3. */
const shown = (r: number) => Math.floor(r * 10) / 10;

const where = (on: ReadablePair['on'][]) => (on.includes('highlight') ? 'the highlight bar' : on.length > 1 ? 'the background and panels' : on[0] === 'panels' ? 'panels' : 'the background');

function message(fix: ReadRole, on: ReadablePair['on'][], ratio: number): string {
  const tail = `(${shown(ratio)}:1; ${READABLE} or more reads well).`;
  if (fix === 'accent') return `Folder names and stars are hard to read on ${where(on)} ${tail}`;
  return `${READ_NAMES[fix]} is hard to read on ${where(on)} ${tail}`;
}

/** The toast after a fix. */
export function fixedMessage(fix: ReadRole, ok = true, barToo = true): string {
  if (!ok) return "Couldn't find a shade that reads well everywhere; try a different background or panel color. Ctrl+Z to undo.";
  if (fix === 'accent') return `Nudged Accent so folder names and stars read well${barToo ? '; the highlight bar changes too' : ''}. Ctrl+Z to undo.`;
  return `Nudged ${READ_NAMES[fix]} so it reads well. Ctrl+Z to undo.`;
}

/**
 * How to check: `roles` limits the check to those colors (the ones a theme draws text with, see
 * themeReadable); without it every color, but for `design` the accent (left out, as before #62's
 * fix of mixed themes; callers checking a palette on its own use this).
 */
export interface ReadOpts {
  design: boolean;
  roles?: ReadRole[];
  target?: number;
}

/** Every pair of colors the check looks at. */
export function readablePairs(c: ReadableColours, opts: ReadOpts): ReadablePair[] {
  const target = opts.target ?? READABLE;
  const bg = hex(c.bg)?.slice(0, 6);
  if (!bg) return [];
  const surface = hex(c.surface);
  const panel = surface ? over(surface, bg) : null;
  const out: ReadablePair[] = [];
  const want = (r: ReadRole) => (opts.roles ? opts.roles.includes(r) : !(opts.design && r === 'accent'));
  const pair = (fix: ReadRole, colour: string | undefined, on: ReadablePair['on'], behind: string | null) => {
    const fg = hex(colour);
    // A fully see-through color is hidden on purpose: nothing to read (like Check theme's texts).
    if (!want(fix) || !fg || !behind || fg.endsWith('00')) return;
    const ratio = readOn(fg, behind);
    out.push({ fix, on, behind, ratio, ok: ratio >= target, message: message(fix, [on], ratio) });
  };
  for (const [fix, colour] of [['text', c.text], ['dim', c.dim]] as const) {
    pair(fix, colour, 'background', bg);
    pair(fix, colour, 'panels', panel);
  }
  for (const b of c.bars ?? [c.accent]) {
    const bar = hex(b);
    pair('selected', c.accentText, 'highlight', bar ? over(bar, bg) : null);
  }
  pair('accent', c.accent, 'background', bg);
  return out;
}

/** The problems to show, one per color (its pairs together), in the order of READ_NAMES. */
export function readableWarnings(c: ReadableColours, opts: ReadOpts): ReadableWarning[] {
  const pairs = readablePairs(c, opts);
  const out: ReadableWarning[] = [];
  for (const fix of Object.keys(READ_NAMES) as ReadRole[]) {
    const mine = pairs.filter((p) => p.fix === fix);
    const bad = mine.filter((p) => !p.ok);
    if (!bad.length) continue;
    const ratio = Math.min(...bad.map((p) => p.ratio));
    out.push({ fix, ratio, message: message(fix, bad.map((p) => p.on), ratio), against: mine.map((p) => p.behind) });
  }
  return out;
}

/**
 * The color moved a little at a time towards black or white (whichever gets there with the
 * smaller change), stopping as soon as it reads well on everything in `against`. Mixing with
 * black or white keeps the hue; the alpha is kept too, unless the color is so see-through that
 * no shade can read well: then it is made just solid enough. Returns RRGGBBAA. When nothing gets
 * there (`ok` false), the end that reads best.
 */
export function nudgeReadableResult(color: string, against: string[], target = READABLE): { colour: string; ok: boolean } {
  const c = hex(color) ?? 'FFFFFFFF';
  const rgb = c.slice(0, 6);
  const backs = against.map((b) => hex(b)?.slice(0, 6)).filter((b): b is string => !!b);
  if (!backs.length) return { colour: c, ok: true };
  const worst = (x: string, a: string) => Math.min(...backs.map((b) => readOn(x + a, b)));
  const start = parseInt(c.slice(6, 8), 16);
  for (let alpha = start; alpha <= 255; alpha = alpha < 255 ? Math.min(255, alpha + 8) : 256) {
    const a = alpha.toString(16).padStart(2, '0').toUpperCase();
    if (worst(rgb, a) >= target) return { colour: rgb + a, ok: true };
    let best: { t: number; x: string } | null = null;
    for (const to of ['000000', 'FFFFFF']) {
      for (let i = 1; i <= 400; i++) {
        const t = i / 400;
        if (best && t >= best.t) break;
        const x = mix(rgb, to, t);
        if (worst(x, a) >= target) {
          best = { t, x };
          break;
        }
      }
    }
    if (best) return { colour: best.x + a, ok: true };
  }
  return { colour: (worst('000000', 'FF') >= worst('FFFFFF', 'FF') ? '000000' : 'FFFFFF') + 'FF', ok: false };
}

/** nudgeReadableResult's color alone. */
export function nudgeReadable(color: string, against: string[], target = READABLE): string {
  return nudgeReadableResult(color, against, target).colour;
}

/** The properties text is drawn with, by element type: game list, texts, dates, stars, help. */
const TEXT_PROPS: Record<string, string[]> = { textlist: ['primaryColor', 'secondaryColor', 'selectedColor'], text: ['color'], datetime: ['color'], rating: ['color'], helpsystem: ['textColor'] };

/** The variable a property is set to, when it is just one variable. */
const onlyVar = (raw: string | undefined) => raw?.trim().match(/^\$\{\s*([^}\s]+)\s*\}$/)?.[1];

/**
 * The variables a theme draws text with (shown elements only, as resolved, so a later block that
 * restyles an element wins). The game list's highlight bar is listed as `bar:<name>`, and which
 * bar the highlighted game's text is drawn on as `sel:<text name>|<bar name>`. A theme can hold
 * both name sets at once (New theme's textColor... and a design's designText...), each drawing
 * some of the screens, so this is what decides which colors are checked.
 */
export function textVarsUsed(res: Pick<Resolution, 'views'>): Set<string> {
  const used = new Set<string>();
  const refs = (raw: string | undefined, prefix = '') => {
    for (const m of (raw ?? '').matchAll(/\$\{\s*([^}\s]+)\s*\}/g)) used.add(prefix + m[1]);
  };
  for (const v of res.views.values())
    for (const el of v.elements.values()) {
      const props = TEXT_PROPS[el.type];
      if (!props || el.props.get('visible')?.value.trim() === 'false') continue;
      for (const k of props) refs(el.props.get(k)?.raw);
      if (el.type !== 'textlist') continue;
      refs(el.props.get('selectorColor')?.raw, 'bar:');
      const sel = onlyVar(el.props.get('selectedColor')?.raw);
      const bar = onlyVar(el.props.get('selectorColor')?.raw);
      if (sel && bar) used.add(`sel:${sel}|${bar}`);
    }
  return used;
}

/** One set of a theme's color names (a design's, or New theme's own) and what it draws. */
export interface ReadSet {
  design: boolean;
  colours: ReadableColours;
  vars: Record<ReadRole, string>;
  /** The colors of this set the theme draws text with: only these are checked. */
  roles: ReadRole[];
  /** The variables of the highlight bars this set's highlighted game text is drawn on (either set's names). */
  bars: string[];
}

/** A theme's hard-to-read color, with the variables a fix sets (one undo step). */
export interface ThemeWarning extends ReadableWarning {
  /**
   * Every variable to set: the ones drawn, and copies of the same color under the other names
   * (a palette sets both alike); a copy that is drawn too is nudged to read well there as well.
   */
  fixes: { name: string; colour: string }[];
  /** Colors worked out from the fixed one that follow it in the same step (the design's accent as small text, its glow). */
  follow: { name: string; colour: string }[];
  /** False when no shade reads well everywhere (the fix gets as close as it can). */
  ok: boolean;
  /** For the accent: a highlight bar is drawn in it, so the fix changes the bar too. */
  barToo: boolean;
}

export interface ThemeReadable {
  /** The theme has a design's color names. */
  design: boolean;
  sets: ReadSet[];
  warnings: ThemeWarning[];
}

/**
 * A theme's readability (#62), read by variable name: the design's colors (designText...) and New
 * theme's own (textColor...), each checked for the colors the theme really draws text with
 * (`used`, from textVarsUsed). A theme made with New theme has both, and a palette sets both
 * alike: a fix then sets every copy of the color, so they stay alike. Without `used`, the older
 * rule: the design's colors when there are some (accent not checked), else New theme's. Null when
 * the theme names its colors another way.
 */
export function themeReadable(get: (name: string) => string | undefined, used?: Set<string>): ThemeReadable | null {
  const v = (n: string) => hex(get(n)) ?? undefined;
  const hasDesign = !!v('designBackground') && !!v('designAccent');
  const all = Object.keys(READ_NAMES) as ReadRole[];
  // The bars a set's highlighted game text is drawn on: as the game lists pair them, else its own accent.
  const barsOf = (sel: string, accent: string) => {
    if (!used) return [accent];
    const paired = [...used].filter((u) => u.startsWith(`sel:${sel}|`)).map((u) => u.slice(sel.length + 5));
    return paired.length ? [...new Set(paired)] : used.has(`bar:${accent}`) ? [accent] : [];
  };
  const sets: ReadSet[] = [];
  for (const design of [true, false]) {
    const bg = v(design ? 'designBackground' : 'bgColor');
    if (!bg || (design && !hasDesign) || (!design && hasDesign && !used)) continue;
    const names = READ_VARS[design ? 'design' : 'plain'];
    const bars = barsOf(names.selected, names.accent).filter((b) => !!v(b));
    // Designs draw folder names and stars in the accent's text shade (#85); themes made before
    // that (or changed by hand) in the accent itself.
    const vars = design && used && !used.has('designAccent') && used.has('designAccentText') ? { ...names, accent: 'designAccentText' } : names;
    const roles = used ? all.filter((r) => used.has(vars[r]) && (r !== 'selected' || bars.length > 0)) : all.filter((r) => !(design && r === 'accent'));
    sets.push({ design, vars, roles, bars, colours: { bg, surface: v(design ? 'designPanel' : 'panelColor'), text: v(vars.text), dim: v(vars.dim), accent: v(vars.accent), accentText: v(vars.selected), bars: bars.map((b) => v(b)!) } });
  }
  if (!sets.length) return null;
  const pairs = sets.map((s) => readablePairs(s.colours, { design: false, roles: s.roles }));
  const found = sets.map((s) => readableWarnings(s.colours, { design: false, roles: s.roles }));
  const fixed = new Map<ReadRole, Map<string, string>>();
  // A set's highlight bars as the accent's fix makes them (for the highlighted game's text).
  const barsFixed = (s: ReadSet, fix: ReadRole) => {
    const acc = fixed.get('accent');
    return fix !== 'selected' || !acc ? [] : s.bars.flatMap((b) => (acc.has(b) ? [over(acc.get(b)!, s.colours.bg.slice(0, 6))] : []));
  };
  const out = new Map<ReadRole, ThemeWarning>();
  // The accent first: the highlighted game's text is nudged against the bar as it is and as it
  // will be once the accent is fixed, so either fix alone, or both, reads well.
  for (const fix of ['accent', 'text', 'dim', 'selected'] as ReadRole[]) {
    const hits = sets.flatMap((s, i) => found[i].filter((w) => w.fix === fix).map((w) => ({ s, w })));
    if (!hits.length) continue;
    const to = new Map<string, string>();
    let ok = true;
    for (const { s, w } of hits) {
      const now = colourOf(s.colours, fix)!;
      const against = [...w.against, ...barsFixed(s, fix)];
      // The same color under the other names (a palette sets both alike) changes with it. Where
      // that copy is drawn too, the new shade has to read well on what is behind it there as well.
      const copies = sets.filter((o) => o !== s && !hits.some((h) => h.s === o) && hex(colourOf(o.colours, fix)) === hex(now));
      for (const o of copies) if (o.roles.includes(fix)) against.push(...pairs[sets.indexOf(o)].filter((p) => p.fix === fix).map((p) => p.behind), ...barsFixed(o, fix));
      const r = nudgeReadableResult(now, against);
      ok &&= r.ok;
      to.set(s.vars[fix], r.colour);
      for (const o of copies) to.set(o.vars[fix], r.colour);
    }
    fixed.set(fix, to);
    const worst = hits.reduce((a, b) => (b.w.ratio < a.w.ratio ? b : a)).w;
    out.set(fix, {
      ...worst,
      against: [...new Set(hits.flatMap((h) => h.w.against))],
      fixes: [...to].map(([name, colour]) => ({ name, colour })),
      follow: fix === 'accent' ? followAccent(v, to.get(READ_VARS.design.accent)) : [],
      ok,
      barToo: fix === 'accent' && [...to.keys()].some((n) => !used || used.has(`bar:${n}`)),
    });
  }
  return { design: hasDesign, sets, warnings: all.flatMap((f) => (out.has(f) ? [out.get(f)!] : [])) };
}

/**
 * The design's colors worked out from its accent (designVars), moved along with a fixed accent
 * so small accent labels and the glow keep its tint: only while they still are what the old
 * accent made (a color changed by hand is left alone).
 */
function followAccent(v: (n: string) => string | undefined, accent: string | undefined): { name: string; colour: string }[] {
  const old = v('designAccent');
  const bg = v('designBackground');
  if (!accent || !old || !bg || accent === old) return [];
  const out: { name: string; colour: string }[] = [];
  const bg2 = v('designBackground2') ?? bg;
  const panel = v('designPanel') ?? '00000000';
  const shade = (a: string) => accentForText(a.slice(0, 6), bg.slice(0, 6), bg2.slice(0, 6), panel).toUpperCase();
  const small = v('designAccentText');
  if (small && small.slice(0, 6) === shade(old)) {
    const colour = shade(accent) + small.slice(6);
    if (colour !== small) out.push({ name: 'designAccentText', colour });
  }
  const glow = v('designGlow');
  if (glow && glow.slice(0, 6) === old.slice(0, 6)) out.push({ name: 'designGlow', colour: accent.slice(0, 6) + glow.slice(6) });
  return out;
}

/** The current value of the color a warning's fix changes. */
export function colourOf(c: ReadableColours, fix: ReadRole): string | undefined {
  return { text: c.text, dim: c.dim, selected: c.accentText, accent: c.accent }[fix];
}
