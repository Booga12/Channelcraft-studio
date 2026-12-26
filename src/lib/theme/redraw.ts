// Drawing a design's screen again without losing anything of yours (#88).
//
// A setting such as the fonts, badges or depth draws every screen of a design theme again. Three
// versions of each part are compared: what the design drew before (`was`), what the theme has now,
// and what the design draws next (`next`). A line that is still as the design drew it follows the
// new drawing. Any other line is yours and stays, whatever it is; so do parts you added, and parts
// you deleted stay away. Nothing has to be on a list to be kept.

import { attr, detectIndentUnit, elements, keepBreaks, keepWords, parse, type XElement } from '../xml/cst';
import { elementsMarkup, isDesignExtra, type DesignEl } from './designs';

/** Changed together: where a part is only makes sense as a whole, and so does a glow. */
const PLACE = ['pos', 'origin', 'size', 'maxSize', 'minSize', 'rotation', 'rotationOrigin'];
const GLOW = ['glowColor', 'glowSize', 'glowOffset'];
const GROUPS = [PLACE, GLOW];

/** Parts of a setting, never yours: they come and go with it, also when it isn't noted any more. */
export const isSettingPart = (name: string) => ['ccs_screenfx', 'ccs_movingbg', 'staticBackgroundMoving', 'ccs_badge_players', 'ccs_badge_favorite'].includes(name);
/** Names that can be noted in a block's comment. */
export const canNote = (name: string) => !!name && !/--|[[\],]/.test(name);

interface Source {
  src: string;
  node: XElement;
}
/** One property of a part: every line of it (a picture can have several paths) in order. */
type Lines = Map<string, string[]>;

/** One level of indent per file, worked out once: it's needed for every line of every part. */
const units = new Map<string, string>();
function unitOf(src: string): string {
  let unit = units.get(src);
  if (unit === undefined) {
    if (units.size >= 12) units.clear();
    units.set(src, (unit = detectIndentUnit(src)));
  }
  return unit;
}

/** What you wrote over several lines (words, comments) stays exactly as it is, whatever indent its part gets. */
export const keepWritten = (xml: string) => keepWords(xml).replace(/<!--[\s\S]*?-->/g, (c) => (isKeptNote(c) ? c : keepBreaks(c)));

/** Markup with the first line's indent taken off the others, and two spaces per level. */
export function dedent(src: string, start: number, end: number): string {
  const text = keepWritten(src.slice(start, end));
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const before = src.slice(src.lastIndexOf('\n', start - 1) + 1, start).match(/^[ \t]*/)![0].length;
  const unit = unitOf(src);
  return lines
    .map((l, i) => {
      if (!i) return l;
      let rest = l.slice(Math.min(before, l.match(/^[ \t]*/)![0].length));
      let depth = 0;
      while (unit !== '  ' && unit && rest.startsWith(unit)) [rest, depth] = [rest.slice(unit.length), depth + 1];
      return '  '.repeat(depth) + rest;
    })
    .join('\n');
}

const flat = (s: string) => s.replace(/>\s+</g, '><').trim();
/** A line's name with its conditions: a line for one console is another line than the shared one. */
const keyOf = (n: XElement) => n.name + n.attrs.map((a) => ` ${a.name}=${a.value}`).join('');
const raw = (s: Source, n: XElement) => dedent(s.src, n.start, n.end);

function linesOf(s: Source | undefined): Lines {
  const out: Lines = new Map();
  if (s) for (const c of elements(s.node)) out.set(keyOf(c), [...(out.get(keyOf(c)) ?? []), raw(s, c)]);
  return out;
}

const same = (a: string[] | undefined, b: string[] | undefined) => JSON.stringify(a?.map(flat) ?? []) === JSON.stringify(b?.map(flat) ?? []);
const indent = (s: string, by: string) => s.split('\n').map((l) => by + l).join('\n');

/** The drawing's parts by name, as markup to compare with. */
function drawnParts(els: DesignEl[], view: string): Map<string, Source> {
  const src = ['<view>', ...elementsMarkup(els, new Set(els.filter((e) => isDesignExtra(e.name)).map((e) => e.name)), view), '</view>'].join('\n');
  return new Map(elements(parse(src).root!).map((node) => [attr(node, 'name') ?? '', { src, node }]));
}

const isHidden = (lines: Lines) => ['false', '0'].includes(lines.get('visible')?.[0].replace(/<[^>]+>/g, '').trim().toLowerCase() ?? '');
/** The part's markup, hidden. */
function hide(text: string): string {
  const s = { src: text, node: parse(text).root! };
  const line = elements(s.node).find((c) => c.name === 'visible' && !c.attrs.length);
  if (line) return text.slice(0, line.start) + '<visible>false</visible>' + text.slice(line.end);
  const end = text.lastIndexOf('</');
  return `${text.slice(0, end)}  <visible>false</visible>\n${text.slice(end)}`;
}

const numbers = (lines: Lines, key: string) => (lines.get(key)?.[0].replace(/<[^>]+>/g, '').trim().split(/\s+/) ?? []).map(Number);

// ---- your changes to what a setting took away (#91) ----

const KEEPS = 'ChannelCraft keeps your changes to ';
/** What you changed on a part (or line) that a setting took off the screen, for when it is back. */
interface Kept {
  lines: Lines;
  /** Lines you took off. */
  gone: Set<string>;
  /** Your comments in it (what is between the marks). */
  said?: string[];
  /** For a panel's shadow you put somewhere: where its panel was then. */
  panel?: string;
}

const plain = (line: string) => line.replace(/^<[^>]+>|<\/[^>]+>$/g, '');
const ESCAPES: [string, string][] = [['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;']];

/** The note in a view's comment, if it is one. */
export function isKeptNote(comment: string): boolean {
  return comment.startsWith(`<!-- ${KEEPS}`);
}

function readKept(comment: string): [string, Kept] | null {
  const m = comment.match(/^<!-- ChannelCraft keeps your changes to (.+?), for when it is back:\s*(<kept>[\s\S]*<\/kept>)\s*-->$/);
  if (!m) return null;
  try {
    const node = parse(m[2]).root!;
    const lines = linesOf({ src: m[2], node });
    const gone = new Set((lines.get('gone') ?? []).map((l) => l.replace(/<[^>]+>/g, '')));
    const said = (lines.get('said') ?? []).map((l) => ESCAPES.reduceRight((s, [c, e]) => s.replaceAll(e, c), plain(l)));
    const panel = lines.get('panel')?.map(plain)[0];
    for (const k of ['gone', 'said', 'panel']) lines.delete(k);
    return [m[1], { lines, gone, said, panel }];
  } catch {
    return null;
  }
}

function keptNote(name: string, k: Kept): string | null {
  const lines = [...[...k.lines.values()].flat(), ...[...k.gone].map((g) => `<gone>${g}</gone>`)];
  // (Two dashes can't be in a comment, so not in this one either.)
  lines.push(...(k.said ?? []).filter((c) => !c.includes('--')).map((c) => `<said>${keepBreaks(ESCAPES.reduce((s, [a, e]) => s.replaceAll(a, e), c))}</said>`));
  if (k.panel && k.lines.has('pos')) lines.push(`<panel>${k.panel}</panel>`);
  const text = lines.map((l) => indent(l, '  ')).join('\n');
  return !lines.length || text.includes('--') || !canNote(name) ? null : `<!-- ${KEEPS}${name}, for when it is back:\n<kept>\n${text}\n</kept> -->`;
}

/** Which lines of a part are yours: not as it was drawn, whichever way. */
function yoursOf(mine: Lines, drawn: Lines[]): Set<string> {
  const yours = new Set([...mine.keys(), ...drawn[0].keys()].filter((k) => !drawn.some((o) => same(mine.get(k), o.get(k)))));
  for (const g of GROUPS) if (g.some((k) => yours.has(k))) for (const k of g) yours.add(k);
  return yours;
}

/** A part drawn again after a while, with what you had changed on it. `panel`: where a shadow's panel is now. */
function withKept(part: Source, kept: Kept, panel?: number[]): string {
  const lines = linesOf(part);
  for (const k of kept.gone) lines.delete(k);
  for (const [k, l] of kept.lines) lines.set(k, l);
  // A shadow you moved stays as far from its panel as it was, also when that was moved since.
  const [at, then] = [numbers(kept.lines, 'pos'), (kept.panel ?? '').split(/\s+/).map(Number)];
  if (panel && [at, then, panel].every((n) => n.length === 2 && !n.some(Number.isNaN)) && panel.some((v, i) => v !== then[i])) lines.set('pos', [`<pos>${at.map((v, i) => Math.round((v + panel[i] - then[i]) * 10000) / 10000).join(' ')}</pos>`]);
  const { name, attrs } = part.node;
  return [`<${name}${attrs.map((a) => ` ${part.src.slice(a.start, a.end).trim()}`).join('')}>`, ...(kept.said ?? []).map((c) => `  <!--${c}-->`), ...[...lines.values()].flat().map((l) => indent(l, '  ')), `</${name}>`].join('\n');
}

/** One part: your lines, and the new drawing's for the rest. `only` limits what counts as yours, `hid` says that you hid it. */
function mergePart(now: Source, was: Source, next: Source, only?: Set<string>, also: Source[] = [], hid = false, refont?: Sizes, gone?: Set<string>): string {
  // (Drawn otherwise at some time, it can still have to catch up: logos the theme got since.)
  const fontStays = !refont || !linesOf(next).has('fontPath') || same(linesOf(now).get('fontPath'), linesOf(next).get('fontPath'));
  if (!only && fontStays && now.node.name === next.node.name && also.every((o) => flat(raw(o, o.node)) === flat(raw(was, was.node))) && flat(raw(was, was.node)) === flat(raw(next, next.node))) return raw(now, now.node);
  const [mine, old, fresh] = [linesOf(now), linesOf(was), linesOf(next)];
  const others = also.map(linesOf);
  const yours = new Set([...mine.keys(), ...old.keys()].filter((k) => (!only || only.has(k) || k.includes(' ')) && ![old, ...others].some((o) => same(mine.get(k), o.get(k)))));
  if (hid) yours.add('visible');
  // You picked fonts for the whole theme (#93).
  if (refont && fresh.has('fontPath') && yours.delete('fontPath')) {
    // The size that came with an earlier font isn't yours: this font has its own.
    const size = mine.get('fontSize')?.at(-1)?.replace(/<[^>]+>/g, '').trim();
    if (!size || refont.get(attr(now.node, 'name') ?? '')?.has(size)) yours.delete('fontSize');
  }
  for (const g of GROUPS) if (g.some((k) => yours.has(k))) for (const k of g) if (!only || only.has(k)) yours.add(k);
  // Text in a font of yours keeps its size: the new one is worked out for the design's own font.
  if (yours.has('fontPath')) yours.add('fontSize');
  // A moved part's animation ends where you put it, not where the design has it.
  if (yours.has('pos')) for (const k of mine.keys()) if (k.startsWith('storyboard') && /property="(x|y|pos)"/.test(mine.get(k)!.join())) yours.add(k);

  // Lines you took off that a setting took away and brings back now.
  for (const k of gone ?? []) if (!mine.has(k) && !old.has(k) && fresh.has(k)) yours.add(k);

  const out: { key: string; lines: string[] }[] = [];
  const placed = new Set<string>();
  for (const child of now.node.children) {
    // Your own comments stay, where they are.
    if (child.kind === 'comment') out.push({ key: '', lines: [dedent(now.src, child.start, child.end)] });
    const k = child.kind === 'element' ? keyOf(child) : '';
    if (!k || placed.has(k)) continue;
    placed.add(k);
    const lines = yours.has(k) ? mine.get(k)! : fresh.get(k);
    if (lines) out.push({ key: k, lines });
  }
  let after = -1;
  for (const [k, lines] of fresh) {
    const there = out.findIndex((o) => o.key === k);
    if (there >= 0) after = Math.max(after, there);
    if (there >= 0 || mine.has(k) || yours.has(k)) continue;
    // After the line it follows in the drawing, and before one for a single console, which has to come last.
    const single = out.findIndex((o) => o.key.startsWith(`${k} `));
    const at = single < 0 ? after + 1 : Math.min(single, after + 1);
    out.splice(at, 0, { key: k, lines });
    after = Math.max(after, at);
  }
  const tag = now.node.name === next.node.name && !only ? now : next;
  const name = tag.node.name;
  const open = `<${name}${tag.node.attrs.map((a) => ` ${tag.src.slice(a.start, a.end).trim()}`).join('')}>`;
  return [open, ...out.flatMap((o) => o.lines).map((l) => indent(l, '  ')), `</${name}>`].join('\n');
}

/** The text sizes a design draws each part in, with its own fonts and with every font pair. */
export type Sizes = Map<string, Set<string>>;

export interface Redraw {
  /** The view as the theme has it now (its markup and element). */
  now: Source;
  was: DesignEl[];
  /** Other ways the design may have drawn it (before the theme had pictures of consoles or their logos). */
  also?: DesignEl[][];
  next: DesignEl[];
  view: string;
  /** Only these properties count as yours (another design or layout brings the rest). */
  only?: Set<string>;
  /** What to write for one of RetroBat's own parts the design stops drawing: its hiding, if the theme would show it. */
  gone?: (node: XElement) => string | null;
  /** Parts noted as hidden or deleted by you, which the drawing couldn't show since. */
  noted?: Set<string>;
  /** Fonts were picked for the whole theme: a font you gave a part gives way too (#93). The sizes its texts can be drawn in. */
  refont?: Sizes;
}

/**
 * The lines of a view (as in `redrawn`), with this font on the texts you added or showed again
 * yourself: the ones not in `drawn` (what the design gives a font). A font (or a whole text) for one console stays that console's.
 * The ones in `outside` get no line here: theirs is where the theme has the text, before one for a single console.
 */
export function withFont(lines: string[], font: string, drawn: Set<string>, outside: Set<string> = new Set()): string[] {
  const src = ['<view>', ...lines, '</view>'].join('\n');
  let out = src;
  for (const node of elements(parse(src).root!).reverse()) {
    if (drawn.has(attr(node, 'name') ?? '') || attr(node, 'if') !== undefined) continue;
    const kids = elements(node);
    const line = kids.filter((c) => c.name === 'fontPath' && !c.attrs.length).at(-1);
    const text = `<fontPath>${font}</fontPath>`;
    if (line) out = out.slice(0, line.start) + text + out.slice(line.end);
    // (A part that is only hidden here is the theme's own, or one the design leaves out.)
    else if (!outside.has(attr(node, 'name') ?? '') && ['text', 'datetime', 'helpsystem'].includes(node.name) && kids.length && (kids.some((c) => c.name !== 'visible') || !isHidden(linesOf({ src, node })))) out = `${out.slice(0, kids[0].start)}${text}\n    ${out.slice(kids[0].start)}`;
  }
  return out.split('\n').slice(1, -1);
}

/** The lines of a view drawn again, and the parts to note as hidden by you: nothing else shows that now. */
export function redrawn({ now, was, also = [], next, view, only, gone, noted = new Set(), refont }: Redraw): { lines: string[]; hid: string[] } {
  const old = drawnParts(was, view);
  const fresh = drawnParts(next, view);
  const others = also.map((els) => drawnParts(els, view));
  /** Drawn before, whichever way: when it's gone, you deleted it. */
  const drew = (name: string) => old.has(name) && others.every((o) => o.has(name));
  const out: { name: string; text: string }[] = [];
  const done = new Set<string>();
  const hid = new Set<string>();
  const kept = new Map<string, Kept>();
  for (const node of now.node.children) {
    const note = node.kind === 'comment' ? readKept(dedent(now.src, node.start, node.end)) : null;
    if (note) kept.set(...note);
    // (Fonts picked for the whole theme are for these too.)
    if (note && refont) for (const k of ['fontPath', 'fontSize']) note[1].lines.delete(k);
  }
  /** Lines you took off before the last setting did. */
  const back = new Map<string, Set<string>>();
  /** Shadows you put somewhere yourself. */
  const own = new Set<string>();
  for (const node of now.node.children) {
    if (node.kind === 'comment' && readKept(dedent(now.src, node.start, node.end))) continue;
    if (node.kind === 'comment') out.push({ name: '', text: dedent(now.src, node.start, node.end) });
    if (node.kind !== 'element') continue;
    const name = attr(node, 'name') ?? '';
    const [b, f] = [old.get(name), fresh.get(name)];
    const kids = elements(node);
    // The design hid the theme's own part here, and draws it from now on.
    const hides = !b && kids.length === 1 && kids[0].name === 'visible' && !kids[0].attrs.length;
    // Hidden by you: the drawing before didn't do that itself, or it's noted.
    const yours = !!name && isHidden(linesOf({ src: now.src, node })) && (noted.has(name) || (!!b && !isHidden(linesOf(b))));
    if (yours && (!f || isHidden(linesOf(f)))) hid.add(name);
    if (b && !done.has(name) && !only) {
      const lines = linesOf({ src: now.src, node });
      const drew = [linesOf(b), ...others.flatMap((o) => (o.has(name) ? [linesOf(o.get(name))] : []))];
      const mine = yoursOf(lines, drew);
      mine.delete('visible');
      if (!f) {
        // Its place is only yours if you moved the shadow itself: it follows its panel.
        if (followed(name, lines, linesOf(b), now, old)) for (const k of PLACE) mine.delete(k);
        const all = [...mine];
        kept.set(name, { lines: new Map(all.filter((k) => lines.has(k)).map((k) => [k, lines.get(k)!])), gone: new Set(all.filter((k) => !lines.has(k) && drew.some((o) => o.has(k)))), said: node.children.flatMap((c) => (c.kind === 'comment' ? [keepBreaks(now.src.slice(c.start + 4, c.end - 3))] : [])), panel: panelAt(name, elements(now.node).flatMap((n) => (attr(n, 'name') === panelOf(name) ? [linesOf({ src: now.src, node: n })] : []))[0])?.join(' ') });
      } else {
        const next = linesOf(f);
        const gone = new Set([...(kept.get(name)?.gone ?? []), ...mine].filter((k) => !lines.has(k) && !next.has(k) && (drew[0].has(k) || kept.get(name)?.gone.has(k))));
        const before = kept.get(name)?.gone;
        kept.set(name, { lines: new Map(), gone });
        if (before) back.set(name, before);
      }
    }
    if (done.has(name) || !name || (!b && !(f && hides) && !isSettingPart(name))) out.push({ name, text: raw(now, node) });
    else if (f) out.push({ name, text: b ? mergePart({ src: now.src, node }, b, f, only, others.flatMap((o) => o.get(name) ?? []), yours, refont, back.get(name)) : yours ? hide(raw(f, f.node)) : raw(f, f.node) });
    else {
      const text = gone?.(node);
      if (text) out.push({ name, text });
    }
    if (name) done.add(name);
  }
  // What only the new drawing has goes after the part it follows there. A part the old drawing had
  // too was deleted by you, and stays away (with its shadow).
  let after = -1;
  for (const [name, f] of fresh) {
    const at = out.findIndex((o) => o.name === name);
    const panel = name.endsWith('_shadow') ? name.slice(0, -7) : '';
    if (at >= 0) after = at;
    else if (!done.has(name) && !drew(name) && !(panel && drew(panel) && !done.has(panel))) {
      // Hidden or deleted by you before the drawing left it out, or the shadow of a panel you hid.
      const mark = kept.get(name);
      kept.delete(name);
      if (mark && ['pos', 'size'].some((k) => mark.lines.has(k))) own.add(name);
      const mine = panel ? out.find((o) => o.name === panel)?.text : undefined;
      const text = mark ? withKept(f, mark, mine ? panelAt(name, linesOf({ src: mine, node: parse(mine).root! })) : undefined) : raw(f, f.node);
      const off = noted.has(name) || (!!mine && !isHidden(linesOf(fresh.get(panel))) && isHidden(linesOf({ src: mine, node: parse(mine).root! })));
      if (off && isHidden(linesOf(f))) hid.add(name);
      out.splice(++after, 0, { name, text: off ? hide(text) : text });
    }
  }
  // Not there and not drawn now either: remembered, for a drawing that has it again.
  for (const name of new Set([...noted, ...[...old.keys()].filter((n) => drew(n) && !isHidden(linesOf(old.get(n))))])) if (!done.has(name) && !fresh.has(name)) hid.add(name);
  followPanels(out, old, fresh, own);
  for (const [name, k] of kept) {
    const text = keptNote(name, k);
    if (text) out.push({ name: '', text });
  }
  return { lines: out.flatMap((o) => indent(o.text, '  ').split('\n')), hid: [...hid].filter(canNote) };
}

const panelOf = (name: string) => (name.endsWith('_shadow') ? name.slice(0, -7) : '');
/** Where the panel of this shadow is, if it says so. */
function panelAt(name: string, panel: Lines | undefined): number[] | undefined {
  const at = panelOf(name) && panel ? numbers(panel, 'pos') : [];
  return at.length === 2 && !at.some(Number.isNaN) ? at : undefined;
}

/** Whether a panel's shadow is where it was drawn, or where it followed its panel to. */
function followed(name: string, own: Lines, drew: Lines, now: Source, old: Map<string, Source>): boolean {
  const panel = name.endsWith('_shadow') ? name.slice(0, -7) : '';
  const node = panel ? elements(now.node).find((n) => attr(n, 'name') === panel) : undefined;
  if (!node || !old.has(panel)) return false;
  const [at, first, then, is] = [numbers(linesOf({ src: now.src, node }), 'pos'), numbers(linesOf(old.get(panel)), 'pos'), numbers(drew, 'pos'), numbers(own, 'pos')];
  return is.length === 2 && is.every((v, i) => Math.abs(v - (at[i] + then[i] - first[i])) < 0.0002);
}

/** A panel's shadow goes where its panel is, as far from it as the new drawing has it (but not the ones of your `own`). */
function followPanels(out: { name: string; text: string }[], old: Map<string, Source>, fresh: Map<string, Source>, yours: Set<string>) {
  for (const o of out) {
    const panel = o.name.endsWith('_shadow') ? o.name.slice(0, -7) : '';
    const mine = out.find((x) => x.name === panel);
    const [f, s] = [fresh.get(panel), fresh.get(o.name)];
    if (!panel || !mine || !f || !s || yours.has(o.name)) continue;
    const src = mine.text;
    const [now, was, drawn, shadow] = [linesOf({ src, node: parse(src).root! }), linesOf(old.get(panel)), linesOf(f), linesOf(s)];
    if (['pos', 'size'].every((k) => same(now.get(k), was.get(k)))) continue;
    const oldShadow = linesOf(old.get(o.name));
    const own = linesOf({ src: o.text, node: parse(o.text).root! });
    // Drawn the same distance away as before: it's already where it should be.
    if (old.has(o.name) && ['pos', 'size'].every((k) => same(oldShadow.get(k), shadow.get(k)))) continue;
    const [at, size, from, off] = [numbers(now, 'pos'), numbers(now, 'size'), numbers(drawn, 'pos'), numbers(shadow, 'pos')];
    if ([at, size, from, off].some((n) => n.length !== 2 || n.some(Number.isNaN))) continue;
    const r = (n: number) => String(Math.round(n * 10000) / 10000);
    // Put somewhere else by you than where it was drawn, or than where it followed the panel to.
    if (old.has(o.name)) {
      const [first, then] = [numbers(linesOf(old.get(panel)), 'pos'), numbers(oldShadow, 'pos')];
      const [is, followed] = [numbers(own, 'pos'), at.map((v, i) => v + then[i] - first[i])];
      if (!same(own.get('pos'), shadow.get('pos')) && !is.every((v, i) => Math.abs(v - followed[i]) < 0.0002)) continue;
    }
    const pos = at.map((v, i) => v + off[i] - from[i]);
    const to = { pos: pos.map(r).join(' '), size: size.map((v, i) => r(Math.max(0.001, Math.min(v, 1 - pos[i])))).join(' ') };
    for (const k of ['pos', 'size'] as const) if (own.has(k)) o.text = o.text.replace(own.get(k)![0], `<${k}>${to[k]}</${k}>`);
  }
}
