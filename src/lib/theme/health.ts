// Theme health check: things that look broken in RetroBat (missing pictures and fonts, parts off
// the screen), each with a one-click fix where one is safe. Read only; fixes are Changes the
// editor commits as one undo step.
import { basename, dirname, join, relative } from '../path';
import { attr, elements, hasElementChildren, patchInsertChild, patchRemoveAttr, patchRemoveNode, patchReplaceSpan, patchSetAttr, type Patch } from '../xml/cst';
import { addPropChange, insertTarget, setTextChange, type Change } from './edits';
import { screenSize, type Environment } from './context';
import type { ThemeProject } from './project';
import { hasActivateStoryboard, isVideoListView, resolveAsset, resolveAssetWithFallbacks, resolveTheme, type PropDef, type ResolvedElement, type Resolution, type Source } from './resolver';
import { onlyRefresh, refreshXml } from './animations';
import { usesGameData } from './library';
import { parsePair } from './schema';
import { isCarouselPart, zOf } from '../render';
import { elementLabel } from '../friendly';
import { contrast, over } from './presets';
import { sharedIn } from './consoles';
import { textVarsUsed, themeReadable, type ReadRole } from './readability';
import { fontName } from './fonts';
import { RETROBAT_FALLBACK_FONTS, type HasChar } from './fontChars';
import { fitText, linesAt, LONG_GAME_SAMPLE, LONG_SYSTEM_SAMPLE, type MeasureText, type TextBox } from './textRoom';

export type HealthKind = 'missing-file' | 'missing-font' | 'off-screen' | 'cut-off' | 'cut-short' | 'hard-to-read' | 'missing-character' | 'covered' | 'second-clock' | 'not-updated';

export interface HealthIssue {
  kind: HealthKind;
  /** Stays the same while the theme is edited, to remember an issue you chose to ignore. */
  key: string;
  /** Plain words: what is wrong. */
  text: string;
  /** Screens it shows on (view names). */
  views: string[];
  /** One element it is on, to show it. */
  element: string;
  /** The safe fix, if there is one. */
  fix?: { label: string; changes: Change[] };
  /**
   * For fit issues: the value that makes it fit and where it goes (the winning definition, or the
   * definition a new property goes into), so it can be written for one TV shape only (#71).
   */
  fit?: { label: string; prop: string; value: string; def?: PropDef; target?: Source | null };
}

/** What depends on the screen's shape: parts and text that don't fit (#71). */
export const FIT_KINDS: ReadonlySet<HealthKind> = new Set<HealthKind>(['off-screen', 'cut-off', 'cut-short', 'covered']);

/** Fit issues on one TV shape that 16:9 doesn't have (#71): `here` checked on that shape, `wide` on 16:9. */
export function shapeOnly(here: HealthIssue[], wide: HealthIssue[]): HealthIssue[] {
  const onWide = new Set(wide.map((i) => i.key));
  return here.filter((i) => FIT_KINDS.has(i.kind) && !onWide.has(i.key));
}

export const HEALTH_LABEL: Record<HealthKind, string> = {
  'missing-file': 'Missing picture or video',
  'missing-font': 'Missing font',
  'off-screen': 'Off the screen',
  'cut-off': 'Cut off at the edge',
  'cut-short': 'Text cut short',
  'hard-to-read': 'Hard to read',
  'missing-character': 'Letter the font lacks',
  covered: 'Covered by another part',
  'second-clock': 'Second clock',
  'not-updated': 'Same for every game',
};

/** Properties that name a picture, video or sound file. */
const FILE_PROPS = new Set(['path', 'default', 'filledPath', 'unfilledPath', 'selectorImagePath', 'scrollSound', 'backgroundImage', 'gameImage', 'folderImage']);

/** Values that aren't one file: bindings like {game:image}, {random}, expressions, built-in resources. */
const notAFile = (v: string) => !v.trim() || /\{[^}]*[:}]|\(|"/.test(v.replace(/\$\{[^}]*\}/g, '')) || v.trim().startsWith(':/') || /\$[a-z]/i.test(v.replace(/\$\{/g, ''));

/** Built-in variables that differ per console, game or language: a file named with them may be there for some only. */
const PER_CONSOLE = /\$\{(system|game|lang|region|screen|global)\./i;

/** Whether a value, or a variable it uses (up to a few deep), changes per console or game. */
function perConsole(raw: string, res: Resolution, depth = 0): boolean {
  if (PER_CONSOLE.test(raw)) return true;
  if (depth > 3) return false;
  for (const [, name] of raw.matchAll(/\$\{([^}]+)\}/g)) {
    const v = res.vars.get(name);
    if (v && perConsole(v.raw, res, depth + 1)) return true;
  }
  return false;
}

const shown = (el: ResolvedElement) => {
  const v = el.props.get('visible')?.value.trim().toLowerCase();
  const o = parseFloat(el.props.get('opacity')?.value ?? '1');
  return v !== 'false' && v !== '0' && !(o <= 0);
};

const r3 = (n: number) => String(Math.round(n * 1000) / 1000);

export interface CheckOptions {
  /** Lays text out off screen, to tell whether long names fit; without it, that isn't checked. */
  measure?: MeasureText;
  /** The TV shape to check for, width over height (default: the one the preview shows, turned for a vertical screen). */
  ratio?: number;
}

/** The screen's width over its height, as the preview shows it (a vertical screen is turned). */
export function screenRatio(env: Environment): number {
  const { width, height } = screenSize(env.settings);
  return width / height;
}

/** Texts too small for a long name, by row: every screen's box, to make it fit on all of them. */
type Cuts = Map<string, { issue: HealthIssue; text: string; boxes: TextBox[]; sizeDef?: PropDef; target: Source | null }>;

/** What the text checks share across screens. */
interface TextCtx {
  project: ThemeProject;
  res: Resolution;
  env: Environment;
  add: Add;
  charsOf?: CharsOf;
  /** Variables the theme-wide readability rows list, with the colours behind them. */
  covered: Map<string, string[]>;
  measure?: MeasureText;
  ratio: number;
  cuts: Cuts;
}

/**
 * Every check, across every screen of the resolved theme. `charsOf` tells which characters a
 * font file has (undefined while it is still being read); without it, letters aren't checked.
 */
export function checkTheme(project: ThemeProject, res: Resolution, env: Environment, charsOf?: CharsOf, opts: CheckOptions = {}): HealthIssue[] {
  // One issue per definition in the files, however many screens use it.
  const issues = new Map<unknown, HealthIssue>();
  const add = (key: unknown, view: string, make: () => HealthIssue) => {
    const had = issues.get(key);
    if (had) {
      if (!had.views.includes(view)) had.views.push(view);
    } else issues.set(key, make());
  };
  // Theme files by name, to repoint a path that has a typo in its folder.
  const byName = new Map<string, string[]>();
  for (const a of project.assets) {
    const n = basename(a.rel).toLowerCase();
    byName.set(n, [...(byName.get(n) ?? []), join(project.dir, a.rel)]);
  }
  const exists = (d: PropDef) => {
    if (notAFile(d.raw) || notAFile(d.value) || perConsole(d.raw, res) || /^https?:\/\//i.test(d.value.trim())) return true;
    // resolveAsset is lenient (it also tries the folder a variable comes from): fewer false alarms.
    return !!resolveAsset(d, res, project, env);
  };

  clockCheck(res, add);
  // The theme-wide colors first; a text in one of those colors isn't listed again on its own.
  const wide = themeReadability(res);
  for (const i of wide.issues) issues.set(i.key, i);
  // The theme as RetroBat shows it with Motion set to Off, when it has ChannelCraft's motion option
  // and it is on now: an older motion-off.xml empties the activate storyboards there (#59).
  const motion = res.subsets.find((s) => s.name === 'motion');
  const offRes = motion?.selected !== 'off' && motion?.options.some((o) => o.name === 'off') ? resolveTheme(project, { ...env, settings: { ...env.settings, subsets: { ...env.settings.subsets, motion: 'off' } } }) : undefined;

  const ctx: TextCtx = { project, res, env, add, charsOf, covered: wide.covered, measure: opts.measure, ratio: opts.ratio ?? screenRatio(env), cuts: new Map() };

  for (const [view, v] of res.views) {
    for (const el of v.elements.values()) {
      // Parts of a grid tile or carousel item (gridtile.favorite) fall back to RetroBat's own.
      if (!shown(el) || el.name.includes('.')) continue;
      // Missing files. RetroBat uses the first file it finds among a definition's <path>s.
      for (const [prop, h] of el.history) {
        const isFont = prop === 'fontPath';
        if (!isFont && !FILE_PROPS.has(prop)) continue;
        const last = h[h.length - 1];
        const group = h.filter((d) => d.node.parent === last.node.parent);
        if (group.some(exists)) continue;
        const raw = last.value.trim();
        add(last.node, view, () => {
          const same = byName.get(basename(raw).toLowerCase()) ?? [];
          // A fix only edits the definition itself, never a ${variable} other places share.
          const own = !last.raw.includes('${');
          let fix: HealthIssue['fix'];
          if (own && same.length === 1) {
            fix = { label: 'Use the copy in the theme', changes: [setTextChange(last.file, last.node, relative(dirname(last.file.abs), same[0]))] };
          } else if (own && isFont) {
            fix = { label: 'Use the standard font', changes: [{ file: last.file, patch: patchRemoveNode(last.file.doc, last.node) }] };
          }
          return {
            kind: isFont ? 'missing-font' : 'missing-file',
            key: `missing|${last.file.rel}|${raw}`,
            text: `${isFont ? 'Font' : 'File'} “${basename(raw) || raw}” can't be found${same.length === 1 ? ', but the theme has a file with that name in another folder' : ''}.`,
            views: [view],
            element: el.name,
            fix,
          };
        });
      }

      notUpdated(res, view, el, add, offRes);

      // Off the screen, for parts the theme adds. Theme makers hide RetroBat's built-in parts by
      // moving them off it, and parts that animate in may start off it.
      if (!el.extra || el.extra === 'false') continue;
      const posDef = el.props.get('pos');
      const pos = parsePair(posDef?.value);
      if (!posDef || !pos || (el.complex.some((c) => c.name === 'storyboard') && !onlyRefresh(el))) continue;
      const size = parsePair(el.props.get('size')?.value) ?? [0, 0];
      const origin = parsePair(el.props.get('origin')?.value) ?? [0, 0];
      const [w, h] = [Math.max(0, size[0]), Math.max(0, size[1])];
      const x0 = pos[0] - origin[0] * w;
      const y0 = pos[1] - origin[1] * h;
      const eps = 0.001;
      const off = w && h ? x0 + w <= eps || x0 >= 1 - eps || y0 + h <= eps || y0 >= 1 - eps : pos[0] < -eps || pos[0] > 1 + eps || pos[1] < -eps || pos[1] > 1 + eps;
      const isText = el.type === 'text' || el.type === 'datetime';
      const cut = !off && isText && w > 0 && w <= 1 && (x0 < -0.01 || x0 + w > 1.01);
      if (!off && !cut) continue;
      add(posDef.node, view, () => {
        const nx0 = w <= 1 ? Math.min(Math.max(x0, 0), 1 - w) : x0;
        const ny0 = h <= 1 ? Math.min(Math.max(y0, 0), 1 - h) : y0;
        const to = `${r3(nx0 + origin[0] * w)} ${r3(ny0 + origin[1] * h)}`;
        return {
          kind: off ? 'off-screen' : 'cut-off',
          key: `pos|${posDef.file.rel}|${el.name}`,
          text: off ? 'It is placed outside the screen, so nobody sees it.' : 'The text runs past the edge of the screen.',
          views: [view],
          element: el.name,
          fix: posDef.raw.includes('${') ? undefined : { label: 'Move it onto the screen', changes: [setTextChange(posDef.file, posDef.node, to)] },
          fit: { label: 'Move it onto the screen', prop: 'pos', value: to, def: posDef },
        };
      });
    }
    textChecks(ctx, view, [...v.elements.values()]);
  }
  finishCuts(ctx);
  if (offRes)
    for (const [view, v] of offRes.views)
      for (const el of v.elements.values()) if (shown(el) && !el.name.includes('.')) notUpdated(offRes, view, el, add, undefined, true);
  return [...issues.values()];
}

const ACTIVATE_EVENTS = new Set(['activate', 'activateNext', 'activatePrev']);

/** The last storyboard of an element's definitions that matches `event`, and the definition's file. */
function lastBoard(el: ResolvedElement, event: (e: string) => boolean): Source | undefined {
  let last: Source | undefined;
  for (const d of el.defs) for (const c of elements(d.node)) if (c.name === 'storyboard' && event(attr(c, 'event') ?? '')) last = { node: c, file: d.file };
  return last;
}

/** A change that turns an empty storyboard (one that removes an animation) into REFRESH_BOARD. */
const toRefresh = (b: Source): Change => ({ file: b.file, patch: patchReplaceSpan(b.file.doc, b.node, b.node, refreshXml()) });

/**
 * RetroBat's video list only updates game data on extras with an activate storyboard
 * (VideoGameListView never refreshes the others), so they keep showing nothing. `offRes` is the
 * theme as Motion off leaves it; `motionOff` says `res` is that resolution, where only what an
 * empty activate storyboard removes is flagged (the rest shows with Motion on too).
 */
function notUpdated(res: Resolution, view: string, el: ResolvedElement, add: Add, offRes?: Resolution, motionOff = false) {
  if (!el.extra || el.extra === 'false' || !isVideoListView(res, view) || hasActivateStoryboard(el) || ![...el.props.values()].some((d) => usesGameData(d.value))) return;
  const text = "RetroBat's video list never updates this for each game, so its game picture or info doesn't show there.";
  // An empty activate storyboard removed it (Motion off made by an older version): it becomes one that changes nothing.
  const empty = lastBoard(el, (e) => ACTIVATE_EVENTS.has(e));
  if (empty && !hasElementChildren(empty.node)) {
    add(empty.node, view, () => ({
      kind: 'not-updated',
      key: `refresh|${empty.file.rel}|${el.name}`,
      text: motionOff ? `With Motion set to Off, ${text[0].toLowerCase()}${text.slice(1)}` : text,
      views: [view],
      element: el.name,
      fix: { label: 'Update it for each game', changes: [toRefresh(empty)] },
    }));
    return;
  }
  if (motionOff) return;
  const target = insertTarget(el, view);
  if (!target) return;
  add(`refresh|${target.file.rel}|${el.name}`, view, () => {
    // A storyboard without an event (a loop) becomes the activate one; otherwise one that changes nothing is added.
    const plain = el.complex.find((c) => c.name === 'storyboard' && !attr(c.node, 'event'));
    const changes: Change[] = plain ? [{ file: plain.file, patch: patchSetAttr(plain.file.doc, plain.node, 'event', 'activate') }] : [{ file: target.file, patch: patchInsertChild(target.file.doc, target.node, refreshXml()) }];
    // Motion off empties the loop's event-less storyboard; it must now empty the activate one instead
    // (and keep the game data updating), or the loop would keep playing. On every screen the loop is on.
    if (plain && offRes) {
      const seen = new Set<unknown>();
      for (const v of offRes.views.values()) {
        const o = v.elements.get(el.name);
        if (!o?.defs.some((d) => d.node.children.includes(plain.node))) continue;
        const b = lastBoard(o, (e) => !e);
        if (b && !hasElementChildren(b.node) && !seen.has(b.node)) {
          seen.add(b.node);
          changes.push(toRefresh(b));
        }
      }
    }
    return {
      kind: 'not-updated',
      key: `refresh|${target.file.rel}|${el.name}`,
      text: motionOff ? `With Motion set to Off, ${text[0].toLowerCase()}${text.slice(1)}` : text,
      views: [view],
      element: el.name,
      fix: { label: 'Update it for each game', changes },
    };
  });
}

type CharsOf = (abs: string) => HasChar | null | undefined;
type Add = (key: unknown, view: string, make: () => HealthIssue) => void;

/**
 * A <clock name="clock"> on the Screen overlay is a second clock: RetroBat styles its own clock
 * only from a <text name="clock"> there, so its own still shows at the bottom right, cut off in
 * the button hints' font (#58). The fix turns it into that text.
 */
function clockCheck(res: Resolution, add: Add) {
  const el = res.views.get('screen')?.elements.get('clock');
  if (el?.type !== 'clock' || !shown(el)) return;
  const defs = el.defs.filter((d) => d.node.name === 'clock');
  // Only definitions of this clock alone: a shared one (name="clock, other") stays as it is.
  const own = defs.length > 0 && defs.every((d) => attr(d.node, 'name')?.trim() === 'clock');
  const changes: Change[] = [];
  if (own) {
    for (const d of defs) {
      const n = d.node;
      const patches: (Patch | null)[] = [{ start: n.start + 1, end: n.start + 1 + n.name.length, text: 'text' }, patchRemoveAttr(d.file.doc, n, 'extra')];
      if (!n.selfClosing && d.file.doc.src.startsWith(`</${n.name}`, n.closeStart)) patches.push({ start: n.closeStart + 2, end: n.closeStart + 2 + n.name.length, text: 'text' });
      for (const p of patches) if (p) changes.push({ file: d.file, patch: p });
    }
  }
  add(el, 'screen', () => ({
    kind: 'second-clock',
    key: 'second-clock|screen',
    text: 'The Screen overlay adds a second clock, so RetroBat still shows its own clock at the bottom right, cut off. RetroBat only lets a theme place and style its own clock as a text named “clock”.',
    views: ['screen'],
    element: 'clock',
    fix: own ? { label: 'Use RetroBat’s own clock', changes } : undefined,
  }));
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where a part sits on the screen (0 to 1), or null when that can't be told without drawing it. */
function rectOf(el: ResolvedElement): Rect | null {
  const pos = parsePair(el.props.get('pos')?.value);
  if (!pos || parseFloat(el.props.get('rotation')?.value ?? '0')) return null;
  const size = parsePair(el.props.get('size')?.value) ?? parsePair(el.props.get('maxSize')?.value) ?? parsePair(el.props.get('minSize')?.value);
  if (!size) return null;
  let [w, h] = size;
  // Text sized by its content: one line high.
  if (h <= 0 && (el.type === 'text' || el.type === 'datetime')) h = parseFloat(el.props.get('fontSize')?.value ?? '') || 0.045;
  if (w <= 0 || h <= 0) return null;
  const origin = parsePair(el.props.get('origin')?.value) ?? [0, 0];
  const x0 = pos[0] - origin[0] * w;
  const y0 = pos[1] - origin[1] * h;
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

/**
 * Where a picture sized on one side only (it keeps its shape) sits, guessing it square on a
 * screen `ratio` times as wide as high, or null when it isn't one.
 */
function guessedRect(el: ResolvedElement, ratio: number): Rect | null {
  const pos = parsePair(el.props.get('pos')?.value);
  const size = parsePair(el.props.get('size')?.value) ?? parsePair(el.props.get('maxSize')?.value);
  if (!pos || !size || parseFloat(el.props.get('rotation')?.value ?? '0')) return null;
  let [w, h] = size;
  if (w > 0 && h <= 0) h = w * ratio;
  else if (h > 0 && w <= 0) w = h / ratio;
  else return null;
  const origin = parsePair(el.props.get('origin')?.value) ?? [0, 0];
  const x0 = pos[0] - origin[0] * w;
  const y0 = pos[1] - origin[1] * h;
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

const area = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
const overlap = (a: Rect, b: Rect) => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
/** Whether `a` is drawn after (over) `b`. */
const above = (a: ResolvedElement, b: ResolvedElement) => zOf(a) > zOf(b) || (zOf(a) === zOf(b) && a.order > b.order);

/** A game's own picture or video, which RetroBat fills in per game. */
function gameArt(el: ResolvedElement): 'video' | 'picture' | null {
  const path = el.props.get('path')?.value ?? '';
  // A video with no file of its own plays the game's; one with a file is the theme's own.
  if (el.name === 'md_video' || (el.type === 'video' && (!path.trim() || /\{(game|md):/.test(path)))) return 'video';
  if (/^md_(image|thumbnail|marquee|fanart)$/.test(el.name)) return 'picture';
  return el.type === 'image' && /\{(game|md):/.test(path) ? 'picture' : null;
}

/** A design's scattered decorations (ChannelCraft's own art), see-through over most of the screen. */
const DESIGN_DECO = /(^|[\\/])_inc[\\/]ccs[\\/](.*[\\/])?deco\.png$/i;

const hexOf = (c: string | undefined) => {
  const t = (c ?? '').trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(t) ? t + 'FF' : /^[0-9A-F]{8}$/.test(t) ? t : null;
};
const alphaOf = (c: string) => parseInt(c.slice(6, 8), 16) / 255;
const withAlpha = (c: string, a: number) => c.slice(0, 6) + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0').toUpperCase();
const opacityOf = (el: ResolvedElement) => {
  const o = parseFloat(el.props.get('opacity')?.value ?? '1');
  return Number.isFinite(o) ? o : 1;
};

/**
 * The colour behind a point under `top` (RRGGBB), from what is drawn there: tinted panels, a
 * text's background box and a design's background. null when a picture or anything else is
 * there, whose colour can't be known without drawing it.
 */
function colourBehind(top: ResolvedElement, x: number, y: number, els: ResolvedElement[], res: Resolution): string | null {
  const under = els
    .filter((e) => e !== top && shown(e) && !e.name.includes('.') && above(top, e))
    .filter((e) => {
      const r = rectOf(e);
      return r && x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
    })
    .sort((a, b) => (above(a, b) ? -1 : 1));
  // Colours from the top down, until one hides everything under it. RetroBat clears to black.
  const layers: string[] = [];
  const own = hexOf(top.props.get('backgroundColor')?.value);
  if (own && alphaOf(own) > 0) layers.push(own);
  for (const e of under) {
    if (layers.length && alphaOf(layers[layers.length - 1]) >= 1) break;
    const path = e.props.get('path')?.value ?? '';
    let c: string | null;
    // ChannelCraft's panels are a white shape tinted with their colour.
    if ((e.type === 'ninepatch' || e.type === 'image') && /(^|[\\/])panel\.svg$/i.test(path)) c = hexOf(e.props.get('color')?.value) ?? 'FFFFFFFF';
    else if (e.type === 'text' || e.type === 'datetime') c = hexOf(e.props.get('backgroundColor')?.value) ?? '00000000';
    else if (e.type === 'image' && /background\.(png|jpe?g)$/i.test(path)) c = hexOf(res.vars.get('designBackground')?.value);
    else c = null;
    if (!c) {
      // A faint picture hardly changes the colour, nor do a design's scattered decorations;
      // any other picture could be any colour.
      if (alphaOf(hexOf(e.props.get('color')?.value) ?? 'FFFFFFFF') * opacityOf(e) <= 0.2 || DESIGN_DECO.test(path)) continue;
      return null;
    }
    if (alphaOf(c) * opacityOf(e) > 0) layers.push(withAlpha(c, alphaOf(c) * opacityOf(e)));
  }
  let colour = '000000';
  for (const c of layers.reverse()) colour = over(c, colour);
  return colour;
}

/** What a part is, in a few words for the covered row. */
function kindWord(el: ResolvedElement): string | null {
  const path = el.props.get('path')?.value ?? '';
  if (el.type === 'ninepatch' || (el.type === 'image' && /(^|[\\/])panel\.svg$/i.test(path))) return 'shape';
  if (el.type === 'image') return 'picture';
  if (el.type === 'video') return 'video';
  if (el.type === 'text' || el.type === 'datetime') return 'text';
  return null;
}

/** How solid a part that covers a text is drawn (0 to 1), as far as can be told without drawing it. */
function solidity(el: ResolvedElement): number {
  const tint = (n: string, fallback: string) => alphaOf(hexOf(el.props.get(n)?.value) ?? fallback);
  // A text only hides what is under it with a background box; its letters alone leave gaps.
  if (el.type === 'text' || el.type === 'datetime') return tint('backgroundColor', '00000000') * opacityOf(el);
  return tint('color', 'FFFFFFFF') * opacityOf(el);
}

/**
 * A part drawn over a text (a higher zIndex, or later in the file) that hides a good share of it
 * (#70). A game's picture or video hides it for games that have one; any other picture, video,
 * shape or text with a background box hides it always. One row per text and part: the game art
 * first, else the part that hides the most.
 */
function coveredCheck(ctx: TextCtx, view: string, el: ResolvedElement, box: Rect, els: ResolvedElement[]) {
  const { project, res, env, add } = ctx;
  let best: { m: ResolvedElement; share: number } | null = null;
  for (const m of els) {
    if (m === el || !shown(m) || m.name.includes('.') || isCarouselPart(view, m) || !above(m, el)) continue;
    const art = gameArt(m);
    const word = art ?? kindWord(m);
    if (!word) continue;
    // A picture sized on one side keeps its shape: guessed square.
    const r = rectOf(m) ?? (m.type === 'text' || m.type === 'datetime' ? null : guessedRect(m, ctx.ratio));
    if (!r) continue;
    // A picture fitted into a maxSize box, or sized on one side, may not fill it: only a big overlap counts then.
    const size = parsePair(m.props.get('size')?.value);
    const fitted = !size || size.some((n) => n <= 0);
    const share = overlap(box, r) / area(box);
    if (art) {
      if (share < (fitted ? 0.3 : 0.1)) continue;
      const key = `covered|${el.name}|${m.name}`;
      add(key, view, () => ({
        kind: 'covered',
        key,
        text: `The game's ${art} is drawn over part of this text, so the text is hidden for games that have one.`,
        views: [view],
        element: el.name,
      }));
      return;
    }
    // Something faint lets the text show through; a decoration spread over the design, or a
    // part over (nearly) the whole screen, is a see-through overlay such as scanlines. A picture
    // or video with no file, or a missing one (that has its own row), draws nothing.
    const pathDef = m.props.get('path');
    const path = pathDef?.value ?? '';
    if (solidity(m) < 0.5 || DESIGN_DECO.test(path) || area(r) >= 0.8) continue;
    if ((m.type === 'image' || m.type === 'video') && (!path.trim() || (pathDef && !notAFile(pathDef.raw) && !notAFile(path) && !perConsole(pathDef.raw, res) && !resolveAsset(pathDef, res, project, env)))) continue;
    if (share > (fitted ? 0.4 : 0.25) && (!best || share > best.share)) best = { m, share };
  }
  if (!best) return;
  const m = best.m;
  const key = `covered|${el.name}|${m.name}`;
  add(key, view, () => ({
    kind: 'covered',
    key,
    text: `Your ${kindWord(m)} “${elementLabel(m.name, view)}” is drawn over part of this text, so the text is hidden.`,
    views: [view],
    element: el.name,
  }));
}

/** Bindings to a game's or console's name, which can be long. */
const GAME_NAME = /\{game:(name|namenoextra|fullnamenotags|nameshort)\}/i;
const SYSTEM_NAME = /\{system:fullname\}/i;

/**
 * A text showing a game's or console's name whose box is too small for a long one (#70): RetroBat
 * cuts it with "...". Texts that scroll on one line instead, or grow to fit (no height), are fine.
 * Its fix (worked out once every screen is checked, in finishCuts) makes the font just small
 * enough on all the screens the row is on.
 */
function cutShortCheck(ctx: TextCtx, view: string, el: ResolvedElement, measure: MeasureText) {
  const { project, res, env, add } = ctx;
  if (el.type !== 'text' || isCarouselPart(view, el) || /^(true|1)$/i.test(el.props.get('singleLineScroll')?.value.trim() ?? '')) return;
  const textDef = el.props.get('text');
  let t = textDef?.value ?? (el.name === 'md_name' ? '{game:name}' : '');
  const game = GAME_NAME.test(t);
  const system = SYSTEM_NAME.test(t);
  // Anything worked out (an expression) can't be told without RetroBat's data.
  if ((!game && !system) || /[()"]/.test(t)) return;
  t = t.replace(new RegExp(GAME_NAME, 'gi'), LONG_GAME_SAMPLE).replace(new RegExp(SYSTEM_NAME, 'gi'), LONG_SYSTEM_SAMPLE).replace(/\{[^}]*\}/g, '');
  const kase = `${el.props.get('letterCase')?.value ?? ''} ${el.props.get('forceUppercase')?.value ?? ''}`.toLowerCase();
  if (/upper|true|1/.test(kase)) t = t.toUpperCase();
  else if (/lower/.test(kase)) t = t.toLowerCase();
  const size = parsePair(el.props.get('size')?.value);
  const sizeDef = el.props.get('fontSize');
  const fontSize = parseFloat(sizeDef?.value ?? '') || 0.045;
  const lineSpacing = parseFloat(el.props.get('lineSpacing')?.value ?? '') || 1.5;
  if (!size || size[0] <= 0 || size[1] <= 0 || !t.trim()) return;
  const file = resolveAssetWithFallbacks(el, 'fontPath', res, project, env);
  const box: TextBox = { w: size[0], h: size[1], fontSize, lineSpacing, file };
  const now = linesAt(t, box, measure, ctx.ratio);
  if (!now || now.needs <= now.room) return;
  // One row per definition the fix changes: the font size's, or else the one a size is added to.
  const target = sizeDef ? null : insertTarget(el, view);
  const scope = target?.node.parent ? (attr(target.node.parent, 'name') ?? '') : '';
  const key = sizeDef ? `cut-short|${sizeDef.file.rel}|${el.name}` : `cut-short|${target?.file.rel ?? ''}|${scope}|${el.name}`;
  const had = ctx.cuts.get(key);
  if (had) {
    had.boxes.push(box);
    if (!had.issue.views.includes(view)) had.issue.views.push(view);
    return;
  }
  add(key, view, () => {
    const issue: HealthIssue = {
      kind: 'cut-short',
      key,
      text: `With a long ${game ? 'game' : 'console'} name this needs ${now.needs} lines but has room for ${now.room}.`,
      views: [view],
      element: el.name,
    };
    ctx.cuts.set(key, { issue, text: t, boxes: [box], sizeDef, target });
    return issue;
  });
}

/** Make it fit for each Text cut short row: the largest font size that fits on all its screens. */
function finishCuts(ctx: TextCtx) {
  if (!ctx.measure) return;
  for (const { issue, text, boxes, sizeDef, target } of ctx.cuts.values()) {
    let to = Infinity;
    for (const b of boxes) {
      const fit = fitText(text, b, ctx.measure, ctx.ratio);
      if (!fit || (fit.needs > fit.room && fit.fits === undefined)) {
        to = NaN;
        break;
      }
      if (fit.fits !== undefined) to = Math.min(to, fit.fits);
    }
    if (!Number.isFinite(to)) continue;
    const v = r3(to);
    issue.fit = { label: 'Make it fit', prop: 'fontSize', value: v, def: sizeDef, target };
    if (sizeDef && !sizeDef.raw.includes('${')) issue.fix = { label: 'Make it fit', changes: [setTextChange(sizeDef.file, sizeDef.node, v)] };
    else if (!sizeDef && target) issue.fix = { label: 'Make it fit', changes: [addPropChange(target, 'fontSize', v)] };
  }
}

/** Checks on what a text shows: letters its font lacks, parts drawn over it, colours too alike. */
function textChecks(ctx: TextCtx, view: string, els: ResolvedElement[]) {
  const { project, res, env, add, charsOf, covered } = ctx;
  for (const el of els) {
    if ((el.type !== 'text' && el.type !== 'datetime') || !shown(el) || el.name.includes('.')) continue;
    // RetroBat's own clock: drawn over every screen, not this empty one, and RetroBat writes its text.
    if (view === 'screen' && el.name === 'clock') continue;

    // Letters the theme's own font doesn't have.
    const textDef = el.props.get('text');
    const font = charsOf && textDef ? resolveAssetWithFallbacks(el, 'fontPath', res, project, env) : null;
    const own = font ? charsOf!(font) : null;
    // RetroBat borrows a character from its own fonts first: only one none of them has shows
    // as a box. Until they have all been read (or without RetroBat), nothing is said.
    const spare = font && env.resourcesDir ? RETROBAT_FALLBACK_FONTS.map((f) => charsOf!(join(env.resourcesDir, f))) : [];
    const has = own && spare.length && spare.every((s) => s) ? (cp: number) => own(cp) || spare.some((s) => s!(cp)) : null;
    if (font && has && textDef) {
      const kase = `${el.props.get('letterCase')?.value ?? ''} ${el.props.get('forceUppercase')?.value ?? ''}`.toLowerCase();
      let t = textDef.value.replace(/\{[^}]*\}/g, '');
      if (/upper|true|1/.test(kase)) t = t.toUpperCase();
      else if (/lower/.test(kase)) t = t.toLowerCase();
      const lacks = [...new Set([...t].filter((ch) => /\S/.test(ch) && !has(ch.codePointAt(0)!)))];
      if (lacks.length) {
        const key = `chars|${textDef.file.rel}|${el.name}|${lacks.join('')}`;
        const list = lacks.slice(0, 5).map((c) => `“${c}”`);
        const words = list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}` : list[0];
        add(key, view, () => ({
          kind: 'missing-character',
          key,
          text: `The font ${fontName(font)} has no ${words}${lacks.length > 5 ? ' and more' : ''}, and neither do RetroBat's own fonts, so RetroBat shows an empty box for ${lacks.length > 1 ? 'them' : 'it'}.`,
          views: [view],
          element: el.name,
        }));
      }
    }

    if (ctx.measure) cutShortCheck(ctx, view, el, ctx.measure);

    const box = rectOf(el);
    if (!box) continue;

    // A text with no words (a coloured strip or box) has nothing to hide; RetroBat fills in its own md_ texts.
    if (el.type === 'datetime' || el.name.startsWith('md_') || textDef?.value.trim()) coveredCheck(ctx, view, el, box, els);

    // Text colour against what's behind it. Text in the design's text colour is in the
    // theme-wide check too (themeReadability), which fixes the whole palette, and so is text in
    // a colour that check already lists as hard to read on the same thing behind it (the
    // background or a panel); on anything else it gets its own row.
    const colDef = el.props.get('color');
    const col = hexOf(colDef?.value);
    const usesVar = colDef?.raw.trim().match(/^\$\{([^}]+)\}$/)?.[1].trim();
    if (!colDef || !col || !alphaOf(col) || usesVar === 'designText') continue;
    const behind = colourBehind(el, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, els, res);
    if (!behind || (usesVar && covered.get(usesVar)?.includes(behind.toUpperCase()))) continue;
    const ratio = contrast(col.slice(0, 6), behind);
    if (ratio >= 3) continue;
    const key = `contrast|${colDef.file.rel}|${el.name}`;
    add(key, view, () => {
      // The nearest readable design colour: accent text keeps an accent, if its text shade reads.
      const reads = (n: string) => {
        const c = hexOf(res.vars.get(n)?.value);
        return !!c && contrast(c.slice(0, 6), behind) >= 3;
      };
      const to = colDef.raw.trim() === '${designAccent}' && reads('designAccentText') ? '${designAccentText}' : reads('designText') ? '${designText}' : contrast('111111', behind) >= contrast('FFFFFF', behind) ? '111111' : 'FFFFFF';
      return {
        kind: 'hard-to-read',
        key,
        text: `Its color is too close to what's behind it (contrast ${Math.floor(ratio * 10) / 10}:1; 3 or more reads well).`,
        views: [view],
        element: el.name,
        fix: { label: to === '${designAccentText}' ? 'Use the readable accent' : to === '${designText}' ? 'Use the text color' : 'Make it readable', changes: [setTextChange(colDef.file, colDef.node, to)] },
      };
    });
  }
}

/** Where a theme-wide row's fix (the readability check) writes, and its key. */
export const readableKey = (fix: ReadRole) => `readable|${fix}`;

/**
 * The theme-wide readability rows (#62): text, softer text, the highlighted game's text and
 * accent-colored text, for the colors the theme draws text with (the same check as the Colors
 * panel, one row per color however many names hold it). Each fix nudges that color until it
 * reads well, in every variable holding it. The highlighted game's text is nudged against the
 * highlight bar as it is and as the accent's fix makes it (Fix all applies both together).
 * `covered` names the variables these rows list, with the colors behind them (RRGGBB).
 */
export function themeReadability(res: Resolution): { issues: HealthIssue[]; covered: Map<string, string[]> } {
  const def = (n: string) => sharedIn(res.varHistory.get(n)) ?? res.vars.get(n);
  const theme = themeReadable((n) => def(n)?.value, textVarsUsed(res));
  const covered = new Map<string, string[]>();
  if (!theme) return { issues: [], covered };
  const issues: HealthIssue[] = [];
  for (const w of theme.warnings) {
    for (const f of w.fixes) covered.set(f.name, w.against.map((b) => b.toUpperCase()));
    const changes = [...w.fixes, ...w.follow].flatMap((f) => {
      const d = def(f.name);
      return d ? [setTextChange(d.file, d.node, f.colour)] : [];
    });
    issues.push({
      kind: 'hard-to-read',
      key: readableKey(w.fix),
      text: w.message,
      views: [],
      element: '',
      fix: changes.length ? { label: 'Fix it', changes } : undefined,
    });
  }
  return { issues, covered };
}
