// What an AI can do, an app through the connector (#86) or the chat panel (#3): look at the open
// theme and change it, one undo step at a time. The tools and their fields are in ai/tools.json; each is an entry in READ
// or CHANGE below, never a name looked up on the editor, so nothing else can be reached: not
// saving, sharing, deleting, file paths, raw properties or XML.
//
// Everything that comes in is checked and refused when it isn't known, with the closest ids that
// are. What goes out is short, without file paths, and quoted (JSON), since names and texts come
// from themes other people made.

import { type Editor, type HistoryEntry } from '../editor.svelte';
import type { AiReply } from '../api';
import toolList from '../ai/tools.json';
import { elementLabel, typeLabel, viewLabel } from '../friendly';
import { basename, join } from '../path';
import { isVisible, zOf } from '../render';
import { task } from '../task.svelte';
import { ANIMATIONS, EXITS, exitOf, onlyRefresh, presetOf, screenOf, STILL_TYPES, tuningOf } from '../theme/animations';
import { BGS_NAME } from '../theme/bgMaker';
import { overrideIn, sharedIn } from '../theme/consoles';
import { depthLevel, MOTION_FEELS, screenFxOf, type Depth, type ScreenFx } from '../theme/depth';
import { BADGE_STYLES, FONT_PAIRS, withExtras, type BadgeStyle } from '../theme/designExtras';
import { DESIGNS, designVars, GAME_VIEWS, LIST_VIEWS, recoloured, type Palette6 } from '../theme/designs';
import { sharing } from '../theme/edits';
import { looksLikeExpression } from '../theme/expr';
import { catalogFont, FONT_CATALOG } from '../theme/fonts';
import { frameOf } from '../theme/frame';
import { HEALTH_LABEL, type HealthIssue } from '../theme/health';
import { isGameScreen, itemsFor } from '../theme/library';
import { canMakeVideos, MOVING_BGS } from '../theme/movingBg';
import { keepsUp } from './missing';
import { canAdd } from '../theme/missing';
import { appliedDesign, appliedGameLayout, appliedSystemLayout, coloursFromVars, hidesOwn, layoutsFor, mix, PALETTES } from '../theme/presets';
import type { ThemeProject } from '../theme/project';
import { resolveTheme, type ResolvedElement, type Resolution } from '../theme/resolver';
import { fmtNum, parsePair, SCHEMA } from '../theme/schema';
import { glowOf, hex8, pictureSize, TEXT_SOURCES, TEXT_TYPES, type Glow } from '../theme/simpleProps';
import { MUSIC, SCROLL_SOUNDS } from '../theme/sounds';
import { TILE_STYLES } from '../theme/tiles';
import { somethingOpen } from '../tour';
import { asking } from './question';

export interface AiResult {
  ok: boolean;
  result: AiReply;
}
export interface AiOptions {
  /** When the AI app stops waiting, in ms since 1970. Nothing is changed after that. */
  expiresAt: number;
  /** The AI app's name. */
  client: string;
  /**
   * Set for the chat panel (#3): the request this is for, and what its one step in the history is
   * called. A change that comes too late is then undone whole, and `expiresAt` becomes 0.
   */
  request?: { id: string; label: string };
}

/** How many changes an AI app can make in a minute: the history keeps 200 steps, yours included. */
export const AI_PER_MINUTE = 20;
/** How long a change waits for the user to finish what they're doing. */
const WAIT_MS = 10_000;
const LOOK_EVERY = 100;
/** The longest answer, in characters (AI apps cut off or refuse longer ones). */
export const MAX_TEXT = 19_000;

/** How RetroBat moves between screens: the choices in RetroBat options, with an id for its own. */
export const TRANSITIONS = [
  { id: 'default', value: '', label: "RetroBat's default" },
  { id: 'fade', value: 'fade', label: 'Fade' },
  { id: 'slide', value: 'slide', label: 'Slide' },
  { id: 'instant', value: 'instant', label: 'Instant (no animation)' },
];

/** Something that can't be done, said in a plain sentence for the AI app. */
class Refused extends Error {}
const refuse = (text: string): never => {
  throw new Refused(text);
};
const TOO_LONG = 'This took too long, so it was stopped. Try again in a moment.';
const STILL_GOING = 'This is taking too long. Part of it may be done already: call get_theme to see how the theme looks now before trying again.';
/** For the chat panel, whose late changes are always undone. */
const UNDONE = 'This took too long and was undone; nothing was changed.';
const CHATTING = 'The user is asking ChannelCraft’s own AI for something right now, so nothing was changed. Reading still works. Try again when it’s done.';
const CLOSED = 'The theme was closed or another one was opened, so this was not finished. Call get_theme first.';

/** Says when the theme's own pictures hide its moving background. */
function covered(j: Job) {
  const { ed } = j;
  if (ed.movingBg() && ed.movingBgCovers().length) j.warnings.push(`${ed.movingBgCoverText()} cover the moving background, so RetroBat won't show it. Hide them with change_part (visible false).`);
}

// ---- checking what comes in ------------------------------------------------------------------

interface Schema {
  type: string;
  properties?: Record<string, Schema>;
  required?: string[];
  minProperties?: number;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  maxItems?: number;
  items?: Schema;
}
type Args = Record<string, unknown>;

/** A piece of text from outside, short and on one line, to repeat in a message. */
const said = (v: unknown, max = 40) => {
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The valid ids most like `got`, best first. */
export function closest(got: string, ids: string[], max = 4): string[] {
  const g = got.toLowerCase().slice(0, 60);
  return ids
    .map((id) => {
      const i = id.toLowerCase();
      return { id, d: i === g ? 0 : g && (i.includes(g) || (i.length > 2 && g.includes(i))) ? 1 : distance(g, i) };
    })
    .filter((x) => x.d <= Math.max(3, Math.floor(g.length / 2)))
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map((x) => x.id);
}

/** Refuses an unknown id, naming the closest ones (or the first few). */
function unknown(what: string, got: unknown, ids: string[], where = ''): never {
  const near = closest(String(got), ids);
  const some = near.length ? `Closest: ${near.map((s) => said(s)).join(', ')}.` : ids.length ? `There are: ${ids.slice(0, 12).map((s) => said(s)).join(', ')}${ids.length > 12 ? '…' : ''}.` : 'There are none here.';
  return refuse(`There is no ${what} called “${said(got)}”. ${some}${where ? ` ${where}` : ''}`);
}

/** Checks a value against its schema in tools.json. */
function check(s: Schema, v: unknown, at: string) {
  const name = at || 'The input';
  if (s.type === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) refuse(`${name} must be an object.`);
    const o = v as Args;
    const fields = Object.keys(s.properties ?? {});
    for (const k of Object.keys(o)) {
      if (!fields.includes(k)) {
        const near = closest(k, fields, 2);
        refuse(`${at ? `${at} has` : 'There is'} no field “${said(k)}”. ${near.length ? `Did you mean ${near.join(' or ')}?` : fields.length ? `The fields are: ${fields.join(', ')}.` : 'This tool takes no fields.'}`);
      }
    }
    for (const k of s.required ?? []) if (!Object.hasOwn(o, k)) refuse(`${at ? `${at}.` : ''}${k} is missing.`);
    if (Object.keys(o).length < (s.minProperties ?? 0)) refuse(`Say what to change. The fields are: ${fields.join(', ')}.`);
    for (const k of Object.keys(o)) check(s.properties![k], o[k], at ? `${at}.${k}` : k);
  } else if (s.type === 'array') {
    if (!Array.isArray(v)) return void refuse(`${name} must be a list.`);
    if (v.length > (s.maxItems ?? Infinity)) refuse(`${name} can have at most ${s.maxItems} items.`);
    v.forEach((x, i) => check(s.items!, x, `${at}[${i}]`));
  } else if (s.type === 'number') {
    if (typeof v !== 'number' || !Number.isFinite(v)) return void refuse(`${name} must be a number.`);
    if (v < (s.minimum ?? -Infinity) || v > (s.maximum ?? Infinity)) refuse(`${name} must be from ${s.minimum} to ${s.maximum}.`);
  } else if (typeof v !== s.type) refuse(`${name} must be ${s.type === 'boolean' ? 'true or false' : 'text'}.`);
  else if (typeof v === 'string') {
    if (s.enum && !s.enum.includes(v)) refuse(`${name} can't be “${said(v)}”. It can be: ${s.enum.join(', ')}.`);
    if (v.length > (s.maxLength ?? 200)) refuse(`${name} is too long (at most ${s.maxLength ?? 200} characters).`);
  }
}

/** Six hex digits, upper case. */
function hex(v: unknown, name: string): string {
  const m = /^#?([0-9A-Fa-f]{6})$/.exec(String(v));
  return m ? m[1].toUpperCase() : refuse(`${name} must be a color as six hex digits, such as 1A2B3C, not “${said(v)}”.`);
}

/** Words only: RetroBat works out texts with {...}, ${...} or that look like a function. */
function plain(v: unknown): string {
  const t = String(v);
  if (!t.trim()) refuse('text is empty. To hide a part, set visible to false.');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(t)) refuse('text must be on one line, without control characters.');
  if (/[{}$]/.test(t) || looksLikeExpression(t) || /^\s*\w+\(/.test(t)) refuse('text must be plain words: no {, }, $ or anything like name(...), which RetroBat would work out instead of showing. For the game’s or console’s information, use shows.');
  return t;
}

/** One of a list with ids. */
function pick<T extends { id: string }>(list: readonly T[], id: unknown, what: string, kind: string): T {
  return list.find((x) => x.id === id) ?? unknown(what, id, list.map((x) => x.id), `list_choices with kind ${kind} shows them.`);
}
const pickOrNone = <T extends { id: string }>(list: readonly T[], id: unknown, what: string, kind: string): T | null => (id === 'none' ? null : pick(list, id, what, kind));

// ---- answers ---------------------------------------------------------------------------------

/** Takes file paths (with the user's name in them) out of a message. */
export const noPaths = (s: string) => s.replace(/(?:\bfile:\/{2,3})?(?:\\\\\?\\)?(?:\b[A-Za-z]:[\\/]|\\\\)[^"“”'<>|\r\n:]*/g, '(a file)');

/** A message meant for the user, for the AI app: without paths, or what only the user can do. */
const forAi = (s: string) =>
  noPaths(s)
    .replace(/\s*(Save to keep it, or )?(Press )?Ctrl\+Z (to undo|undoes it|brings them back)\.?/g, '')
    .replace(/\s*Save to keep it\.?/g, '')
    .replace(/\s*Save, then Try in RetroBat to hear it\./g, '')
    .trim();

/** A name or text from the theme: short. */
const short = (s: string | undefined, max = 120) => said(noPaths((s ?? '').trim()), max);

/** A problem's key for the AI app: the check's own, unless it has a file path in it or is very long. */
function problemKey(i: HealthIssue): string {
  if (noPaths(i.key) === i.key && i.key.length <= 160) return i.key;
  let h = 2166136261;
  for (const ch of i.key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `${i.kind}|${(h >>> 0).toString(16)}`;
}

/** The answer as JSON of at most MAX_TEXT characters: help goes first, then the end of the list. */
function json(o: Record<string, unknown>, list?: string): string {
  let text = JSON.stringify(o);
  if (text.length <= MAX_TEXT || !list) return text.length <= MAX_TEXT ? text : JSON.stringify({ problem: 'The answer was too long.' });
  let items = (o[list] as Args[]).map(({ help: _help, ...rest }) => rest);
  const all = items.length;
  text = JSON.stringify({ ...o, [list]: items });
  while (text.length > MAX_TEXT && items.length) {
    items = items.slice(0, Math.min(items.length - 1, Math.floor((items.length * MAX_TEXT) / text.length)));
    text = JSON.stringify({ ...o, [list]: items, not_shown: all - items.length });
  }
  return text;
}

// ---- screens and parts -----------------------------------------------------------------------

interface ScreenRef {
  id: string;
  view: string;
  file: string;
  /** Its id in ed.screens. */
  tab: string;
}

function screensOf(ed: Editor): ScreenRef[] {
  return ed.screens.map((s) => ({ id: s.file === 'theme.xml' ? s.view : s.file.replace(/\.xml$/, ''), view: s.view, file: s.file, tab: s.id }));
}

function screenRef(ed: Editor, id: unknown): ScreenRef {
  const all = screensOf(ed);
  return all.find((s) => s.id === id) ?? unknown('screen in this theme', id, all.map((s) => s.id));
}

/** A screen's file as RetroBat reads it on a 16:9 TV, whatever the preview shows. */
function resolved(ed: Editor, file: string): Resolution {
  if (ed.settings.ratio === '16/9') {
    if (file === ed.screenFile && ed.res) return ed.res;
    if (file === 'theme.xml' && ed.themeRes) return ed.themeRes;
  }
  return resolveTheme(ed.project!, { ...ed.env, settings: { ...ed.env.settings, ratio: '16/9' } }, file);
}

/** The parts of a screen, top first. */
function partsOf(res: Resolution, view: string): ResolvedElement[] {
  return [...(res.views.get(view)?.elements.values() ?? [])].filter((e) => e.type !== 'gameextras' && !/[.:]/.test(e.name)).sort((a, b) => zOf(b) - zOf(a) || b.order - a.order);
}

function partIn(res: Resolution, s: ScreenRef, name: unknown): ResolvedElement {
  const all = partsOf(res, s.view);
  return all.find((e) => e.name === name) ?? unknown(`part on ${s.id}`, name, all.map((e) => e.name), 'list_parts shows them.');
}

/** Whether this kind of part has a property. */
const has = (el: ResolvedElement, prop: string) => el.props.has(prop) || !!SCHEMA[el.type]?.some((p) => p.name === prop);
const COLOUR_OF: Record<string, string> = { textlist: 'primaryColor', helpsystem: 'textColor' };
const value = (el: ResolvedElement, prop: string) => el.props.get(prop)?.value.trim();
const pct = (n: number) => Math.round(n * 1000) / 10;

/** Where a part is, in fractions of the screen; null for what RetroBat works out itself. */
function boxOf(el: ResolvedElement) {
  const pos = parsePair(value(el, 'pos'));
  const origin = parsePair(value(el, 'origin')) ?? [0, 0];
  const size = pictureSize(el);
  const w = size?.w || null;
  const h = size?.h || null;
  return { pos, origin, prop: size?.prop ?? null, w, h, x: pos ? pos[0] - origin[0] * (w ?? 0) : null, y: pos ? pos[1] - origin[1] * (h ?? 0) : null };
}

function describe(ed: Editor, el: ResolvedElement, view: string): Args {
  const b = boxOf(el);
  const colour = hex8(value(el, COLOUR_OF[el.type] ?? 'color'));
  const out: Args = { part: el.name, label: elementLabel(el.name, view), type: typeLabel(el.type) };
  if (b.x !== null && b.y !== null) Object.assign(out, { x: pct(b.x), y: pct(b.y) });
  if (b.w) out.width = pct(b.w);
  if (b.h) out.height = pct(b.h);
  if (colour) out.color = colour.slice(0, 6);
  const text = value(el, 'text');
  if (text) {
    const source = TEXT_SOURCES.find((s) => s.code === text);
    if (source) out.shows = source.id;
    else out.text = short(text);
  }
  if (!isVisible(el)) out.visible = false;
  if (ed.locked[el.name]) out.locked = true;
  return out;
}

/** How a part looks on each screen, to tell which ones a change reached. */
function looks(res: Resolution, name: string): Map<string, string> {
  return new Map([...res.views].map(([view, v]) => [view, [...(v.elements.get(name)?.props.values() ?? [])].map((d) => `${d.name}=${d.value}`).join('|')]));
}

// ---- reading ---------------------------------------------------------------------------------

type Reader = (ed: Editor, a: Args, o: AiOptions) => string | AiReply | Promise<string | AiReply>;

const COLOUR_FIELDS = { background: 'bg', background2: 'bg2', panel: 'surface', text: 'text', soft_text: 'dim', accent: 'accent', selected_text: 'accentText' } as const;
type ColourField = keyof typeof COLOUR_FIELDS;
/** The variables of themes that weren't made from a design (New theme's own names). */
const PLAIN_VARS: Record<ColourField, string | null> = { background: 'bgColor', background2: null, panel: 'panelColor', text: 'textColor', soft_text: 'dimTextColor', accent: 'accentColor', selected_text: 'selectedTextColor' };

const sharedVar = (res: Resolution, n: string) => (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n))?.value.trim();
const designColoursOf = (res: Resolution) => coloursFromVars((n) => sharedVar(res, n));

function coloursNow(res: Resolution): Args {
  const c = designColoursOf(res);
  const out: Args = {};
  for (const [field, key] of Object.entries(COLOUR_FIELDS)) {
    const v = hex8(c ? c[key] : (sharedVar(res, PLAIN_VARS[field as ColourField] ?? '') ?? ''));
    if (v) out[field] = v.slice(0, 6);
  }
  return out;
}

const choice = (x: { id: string; label: string; help?: string }) => ({ id: x.id, label: x.label, ...(x.help ? { help: x.help } : {}) });
const NONE = (label: string) => ({ id: 'none', label });

function choices(ed: Editor, a: Args): { id: string; label: string; help?: string }[] {
  const layouts = (view: string) => layoutsFor(view).map((l) => ({ id: l.id, label: l.label, help: l.description }));
  switch (a.kind) {
    case 'designs':
      return DESIGNS.map((d) => ({ id: d.id, label: d.label, help: d.description }));
    case 'system_layouts':
      return layouts('system');
    case 'game_layouts':
      return layouts('detailed');
    case 'palettes':
      return PALETTES.map(choice);
    case 'moving_backgrounds':
      return [NONE('No moving background'), ...MOVING_BGS.map(choice)];
    case 'font_pairs':
      return [NONE('The design’s own fonts'), ...FONT_PAIRS.map(choice)];
    case 'fonts':
      return FONT_CATALOG.map((f) => ({ id: f.id, label: f.label, help: f.style }));
    case 'badges':
      return [NONE('Text instead of badges'), ...BADGE_STYLES.map(choice)];
    case 'tile_styles':
      return TILE_STYLES.map(choice);
    case 'transitions':
      return TRANSITIONS.map(choice);
    case 'animations':
      return [NONE('No animation'), ...ANIMATIONS.map((x) => ({ id: x.id, label: x.label, help: x.help }))];
    case 'leaving_animations':
      return [NONE('RetroBat’s own quick fade'), ...EXITS.map(choice)];
    case 'music':
      return [NONE('No music of its own'), ...MUSIC.map(choice)];
    case 'scroll_sounds':
      return [NONE('RetroBat’s own'), ...SCROLL_SOUNDS.map(choice)];
    case 'consoles':
      return ed.systems.map((s) => ({ id: s.name, label: short(s.fullName) }));
  }
  if (a.screen === undefined) refuse('Say for which screen: ready_parts needs screen.');
  const { view } = screenRef(ed, a.screen);
  if (view === 'menu') return [];
  return [{ id: 'text', label: 'Text', help: 'Your own words.' }, { id: 'panel', label: 'Panel', help: 'A box behind other parts.' }, ...itemsFor(view).map(choice)];
}

const READ: Record<string, Reader> = {
  get_theme(ed) {
    const p = ed.project!;
    const res = resolved(ed, 'theme.xml');
    const design = appliedDesign(p, 'system') ?? LIST_VIEWS.map((v) => appliedDesign(p, v)).find((d) => d) ?? null;
    const lists = LIST_VIEWS.find((v) => ed.viewNames.includes(v));
    const extras = ed.designExtras();
    return json({
      theme: short(p.name, 60),
      unsaved_changes: ed.dirtyCount > 0,
      design: design ? { id: design.id, label: design.label } : null,
      system_layout: appliedSystemLayout(p),
      game_layout: lists ? appliedGameLayout(p, lists) : null,
      colors: coloursNow(res),
      depth: ed.depth,
      screen_effect: ed.screenFx,
      motion: ed.motionFeel,
      font_pair: extras.fonts ?? 'none',
      badges: extras.badges ?? 'none',
      moving_background: ed.movingBg() ?? 'none',
      music: soundNow(ed.themeMusic()),
      scroll_sound: soundNow(ed.themeScrollSound()),
      transition: TRANSITIONS.find((t) => t.value === ed.themeTransition)?.id ?? short(ed.themeTransition, 30),
      screens: screensOf(ed).map((s) => ({ id: s.id, label: s.id === 'gamesplash' ? 'Game launch screen' : viewLabel(s.view) })),
      console_shown: ed.settings.system.name,
      problems: ed.healthIssues.length,
      missing: ed.missing.length,
      ...(design ? {} : { note: 'This theme was not made from a design here, so depth, effects, font pairs, badges and moving backgrounds only work after apply_design.' }),
      ...(ed.menuState ? { menu_options: 'This theme lets RetroBat’s menu choose its styles, so designs, layouts, depth, effects, fonts, badges and the moving background can only be changed by the user.' } : {}),
    });
  },

  async see_screen(ed, a) {
    const s = screenRef(ed, a.screen);
    const system = a.console === undefined ? undefined : (ed.systems.find((x) => x.name === a.console) ?? unknown('console', a.console, ed.systems.map((x) => x.name))).name;
    const p = ed.project;
    const parts = partsOf(resolved(ed, s.file), s.view).filter((e) => isVisible(e));
    const { renderShot } = await import('./aiShot');
    let shot;
    try {
      shot = await renderShot(ed, { view: s.tab, system });
    } catch (e) {
      return refuse(noPaths(e instanceof Error ? e.message : String(e)));
    }
    if (ed.project !== p) refuse(CLOSED);
    const text = json({
      screen: s.id,
      label: viewLabel(s.view),
      console: system ?? ed.settings.system.name,
      picture: `${shot.width} x ${shot.height}`,
      parts_front_to_back: [...new Set(parts.map((e) => short(elementLabel(e.name, s.view), 40)))].slice(0, 25),
      notes: shot.notes.map((n) => short(n, 300)),
    });
    return { text, image: { data: shot.data, mime: shot.mime } };
  },

  list_choices(ed, a) {
    const find = String(a.search ?? '').trim().toLowerCase();
    if (a.screen !== undefined) screenRef(ed, a.screen);
    const all = choices(ed, a);
    const list = find ? all.filter((c) => `${c.id} ${c.label} ${c.help ?? ''}`.toLowerCase().includes(find)) : all;
    return json({ kind: a.kind, choices: list, ...(list.length ? {} : { note: find ? 'Nothing matches that search. Try another word, or leave it out.' : 'There are none for this screen.' }) }, 'choices');
  },

  list_parts(ed, a) {
    const s = screenRef(ed, a.screen);
    const res = resolved(ed, s.file);
    if (a.part === undefined) return json({ screen: s.id, front_to_back: true, parts: partsOf(res, s.view).map((e) => describe(ed, e, s.view)) }, 'parts');
    const el = partIn(res, s, a.part);
    const num = (prop: string) => parseFloat(value(el, prop) ?? '');
    const font = basename(value(el, 'fontPath') ?? '');
    const frame = frameOf(el);
    const corners = frame ? frame.frame.corners : num('roundCorners');
    const out: Args = {
      screen: s.id,
      ...describe(ed, el, s.view),
      visible: isVisible(el),
      layer_number: zOf(el),
      ...(font ? { font: FONT_CATALOG.find((f) => f.file === font)?.id ?? short(font, 60) } : {}),
      ...(num('fontSize') ? { font_size: pct(num('fontSize')) } : {}),
      ...(value(el, 'alignment') ? { align: value(el, 'alignment') } : {}),
      ...(has(el, 'opacity') ? { opacity: pct(Number.isNaN(num('opacity')) ? 1 : num('opacity')) } : {}),
      ...(corners > 0 ? { corners: pct(corners) } : {}),
      ...(TEXT_TYPES.has(el.type) ? { glow: glowOf(value(el, 'glowColor'), value(el, 'glowSize'), value(el, 'glowOffset')) } : {}),
      animation: presetOf(el, screenOf(s.view)) ?? (el.complex.some((c) => c.name === 'storyboard') && !onlyRefresh(el) ? 'its own' : 'none'),
      ...(isGameScreen(s.view) ? { leaving: exitOf(el) ?? 'none' } : {}),
      also_on: [...new Set(el.defs.flatMap((d) => sharing(d).views))].filter((v) => v !== s.view && res.views.get(v)?.elements.has(el.name)),
    };
    return json(out);
  },

  check_theme(ed) {
    const ids = new Set(screensOf(ed).map((s) => s.id));
    const problems = ed.healthIssues.map((i) => ({ key: problemKey(i), kind: HEALTH_LABEL[i.kind], text: short(i.text, 300), screens: i.views.filter((v) => ids.has(v)), part: i.element, can_fix: !!i.fix && !ed.locked[i.element] }));
    const mine = new Set([...(ed.healthIgnored[ed.project!.dir] ?? []), ...(ed.taken[ed.project!.dir] ?? [])]);
    const res = resolved(ed, 'theme.xml');
    const missing = ed.missingAll.map((m) => ({
      key: m.key,
      need: m.need,
      label: m.label,
      help: m.text,
      ...(m.views.length ? { screens: m.views } : {}),
      ...(Object.keys(m.hidden).length ? { hidden: true } : {}),
      ...(mine.has(m.key) ? { left_out_by_user: true } : {}),
      can_add: canAdd(res, m) && !Object.values(m.hidden).some((n) => ed.locked[n]),
    }));
    return json({ missing, problems, ...(problems.length ? {} : { note: 'No problems found.' }) }, 'problems');
  },
};

const soundNow = (s: { preset: string | null; label: string } | null) => (s ? (s.preset ?? `a file of its own (${short(s.label, 40)})`) : 'none');

// ---- changing --------------------------------------------------------------------------------

interface Job {
  ed: Editor;
  p: ThemeProject;
  /** Runs one of the editor's actions as the AI app. */
  act<T>(run: () => T): T;
  /** Refuses when the theme was closed or the AI app stopped waiting. */
  fresh(): void;
  /** Things that went differently than asked. */
  warnings: string[];
  notes: string[];
}
interface Done {
  /** The undo step's name. */
  label: string;
  /** More for the answer. */
  data?: Args;
  /** The change was taking a step back, not making one. */
  undone?: boolean;
}
interface Changer {
  /** Writes into the theme's folder (artwork, fonts, sounds), now or a moment later: a backup comes first. */
  writes: (a: Args) => boolean;
  run: (j: Job, a: Args) => Done | Promise<Done>;
}
const always = () => true;
const never = () => false;

/** Styles are RetroBat menu choices in this theme: the editor would open that window instead. */
function noMenu(ed: Editor) {
  if (ed.menuState) refuse('This theme lets RetroBat’s menu choose its styles, so this can only be changed by the user, in RetroBat menu options.');
}
function needsDesign(ed: Editor, what: string) {
  if (ed.depth === null || !['system', ...GAME_VIEWS].some((v) => appliedDesign(ed.project!, v))) refuse(`${what} only work on themes made from a design. Use apply_design first.`);
}

/** What the editor said since `from`, for the answer: problems first. */
function saidSince(ed: Editor, from: number): string {
  const list = (ed.aiNotes ?? []).slice(from);
  return forAi((list.findLast((n) => n.kind === 'error') ?? list.at(-1))?.text ?? '');
}

/** Runs `run` with one screen showing in the editor, for all consoles and games, on a 16:9 TV. */
function onScreen<T>(j: Job, s: ScreenRef, run: () => T): T {
  const { ed } = j;
  if (ed.screenFile !== s.file) ed.screenFile = s.file;
  ed.view = s.view;
  if (ed.settings.ratio !== '16/9') ed.settings.ratio = '16/9';
  return j.act(run);
}

/** The colors given, checked. */
function givenColours(a: Args): Partial<Record<ColourField, string>> {
  return Object.fromEntries((Object.keys(COLOUR_FIELDS) as ColourField[]).filter((f) => a[f] !== undefined).map((f) => [f, hex(a[f], f)]));
}
/** A color keeps how see-through the one before it was. */
const keepAlpha = (rgb: string, was: string | undefined) => `${rgb}${hex8(was)?.slice(6) ?? 'FF'}`;
function mergeColours(now: Palette6, given: Partial<Record<ColourField, string>>): Palette6 {
  const out = { ...now };
  for (const [f, rgb] of Object.entries(given)) out[COLOUR_FIELDS[f as ColourField]] = keepAlpha(rgb, now[COLOUR_FIELDS[f as ColourField]]);
  return out;
}

function readability(j: Job) {
  for (const w of j.ed.readable?.warnings ?? []) j.warnings.push(short(w.message, 200));
}

/** A moving background that can be made here. */
function scene(id: unknown) {
  const bg = pickOrNone(MOVING_BGS, id, 'moving background', 'moving_backgrounds');
  if (bg && !canMakeVideos()) refuse('This PC can’t make videos here, so moving backgrounds aren’t available.');
  return bg;
}

/** A locked part, or one this game has a look of its own for, stays as it is. */
function editable(j: Job, s: ScreenRef, name: string): ResolvedElement {
  const { ed } = j;
  const el = partIn(ed.res!, s, name);
  if (ed.locked[name]) refuse(`“${elementLabel(name, s.view)}” is locked. Only the user can unlock it, in Layers.`);
  const own = s.file === 'theme.xml' ? ed.gameFile : null;
  if (own && el.defs.some((d) => d.file === own)) refuse('The game in the preview has a look of its own for this part. Ask the user to show another game first.');
  return el;
}

/** The properties for a place and size given in percent, from the top left corner. */
function placed(j: Job, el: ResolvedElement, a: Args): Record<string, string> {
  const out: Record<string, string> = {};
  const b = boxOf(el);
  const n = (k: string) => (a[k] === undefined ? undefined : (a[k] as number) / 100);
  const w = n('width') ?? b.w;
  const h = n('height') ?? b.h;
  if (a.width !== undefined || a.height !== undefined) {
    if (!has(el, 'size')) refuse('This part’s size can’t be changed.');
    // A 0 keeps a picture's proportions, or lets a text be as tall as it needs.
    out[b.prop ?? 'size'] = `${fmtNum(w ?? 0)} ${fmtNum(h ?? 0)}`;
  }
  if (a.x !== undefined || a.y !== undefined) {
    if (!has(el, 'pos')) refuse('This part’s place can’t be changed.');
    if (!b.pos && (a.x === undefined || a.y === undefined)) refuse('RetroBat places this part itself: give both x and y.');
    const x = n('x');
    const y = n('y');
    if ((x !== undefined && !w && b.origin[0]) || (y !== undefined && !h && b.origin[1])) j.notes.push('RetroBat works out this part’s size, so its place is approximate.');
    out.pos = `${fmtNum(x === undefined ? b.pos![0] : x + b.origin[0] * (w ?? 0))} ${fmtNum(y === undefined ? b.pos![1] : y + b.origin[1] * (h ?? 0))}`;
    if ((x !== undefined && x + (w ?? 0) > 1.001) || (y !== undefined && y + (h ?? 0) > 1.001)) j.warnings.push('Part of it is off the screen now.');
  }
  return out;
}

const CHANGE: Record<string, Changer> = {
  apply_design: {
    writes: always,
    async run(j, a) {
      const { ed } = j;
      const base = pick(DESIGNS, a.design, 'design', 'designs');
      const sys = a.system_layout === undefined ? undefined : pick(layoutsFor('system'), a.system_layout, 'system layout', 'system_layouts');
      const game = a.game_layout === undefined ? undefined : pick(layoutsFor('detailed'), a.game_layout, 'game layout', 'game_layouts');
      const bg = a.moving_background === undefined ? undefined : scene(a.moving_background);
      const given = givenColours((a.colors ?? {}) as Args);
      noMenu(ed);
      let design = base;
      if (Object.keys(given).length) {
        const c = mergeColours(base.palette, given);
        // A new background gets a second one that goes with it.
        if (given.background && !given.background2) c.bg2 = `${mix(c.bg, c.accent, 0.14)}FF`;
        design = recoloured(base, c);
      }
      await j.act(() => ed.applyDesign(design, { hideOwn: true, systemLayout: sys?.id, gameLayout: game?.id, ...(bg === undefined ? {} : { movingId: bg?.id ?? null }) }));
      if (bg && ed.project === j.p && ed.movingBg() !== bg.id) j.warnings.push('The moving background was not added.');
      if (ed.project === j.p) {
        covered(j);
        const extras = ed.designExtras();
        const used = withExtras(base, extras);
        const there = (id?: string) => !id || j.p.assets.some((x) => x.rel.toLowerCase() === `_inc/fonts/${catalogFont(id)?.file}`.toLowerCase());
        if (!there(used.font) || !there(used.titleFont)) j.warnings.push('Its font could not be downloaded, so the theme’s font is used.');
      }
      if (ed.project === j.p) readability(j);
      return { label: `Design: ${base.label}` };
    },
  },

  set_layout: {
    writes: always,
    async run(j, a) {
      const { ed, p } = j;
      const system = a.screen === 'system';
      const views = system ? ['system'] : LIST_VIEWS;
      const there = views.filter((v) => ed.viewNames.includes(v));
      if (!there.length) refuse(system ? 'This theme has no system screen.' : 'This theme has no game lists.');
      const preset = pick(layoutsFor(there[0]), a.layout, system ? 'system layout' : 'game layout', system ? 'system_layouts' : 'game_layouts');
      // Before asking about the design, which is in theme.xml: a loading screen may be showing.
      if (ed.screenFile !== 'theme.xml') ed.screenFile = 'theme.xml';
      noMenu(ed);
      const design = appliedDesign(p, there[0]);
      if (!design) j.notes.push('This screen has no design, so only RetroBat’s own parts were moved.');
      await j.act(() => ed.applyLayout(preset, there, design, design ? hidesOwn(p, ed.res!, there) : true));
      return { label: `Layout: ${preset.label}` };
    },
  },

  set_colors: {
    writes: always,
    run(j, a) {
      const { ed } = j;
      const given = givenColours(a);
      if (ed.screenFile !== 'theme.xml') ed.screenFile = 'theme.xml';
      const res = ed.res!;
      if (a.palette !== undefined) {
        if (Object.keys(given).length) refuse('Give a palette or colors, not both.');
        const palette = pick(PALETTES, a.palette, 'palette', 'palettes');
        if (!j.act(() => ed.applyPalette(palette))) refuse('This theme names its colors in its own way, so palettes don’t work on it. Use change_part, or apply_design first.');
        readability(j);
        return { label: `Colors: ${palette.label}` };
      }
      const wanted: Record<string, string> = {};
      const missing: string[] = [];
      const now = designColoursOf(res);
      if (now) {
        // Only what follows from the colors given: shades you set yourself stay.
        const before = designVars(now) as Record<string, string>;
        for (const [n, v] of Object.entries(designVars(mergeColours(now, given)))) if (v !== before[n]) wanted[n] = v;
      }
      for (const [f, rgb] of Object.entries(given)) {
        const name = PLAIN_VARS[f as ColourField];
        if (name && res.vars.has(name)) wanted[name] = keepAlpha(rgb, sharedVar(res, name));
        else if (!now) missing.push(f);
      }
      if (missing.length === Object.keys(given).length) refuse('This theme names its colors in its own way, so they can’t be set here. Use change_part, or apply_design first.');
      if (missing.length) j.warnings.push(`This theme has no color for: ${missing.join(', ')}.`);
      const changed = Object.fromEntries(Object.entries(wanted).filter(([n, v]) => sharedVar(res, n)?.toUpperCase() !== v.toUpperCase()));
      if (Object.keys(changed).length) j.act(() => ed.applyColours(changed, 'colors'));
      readability(j);
      const fields = Object.keys(given).map((f) => f.replace('_', ' '));
      return { label: `Colors: ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? ' and more' : ''}` };
    },
  },

  set_look: {
    writes: always,
    async run(j, a) {
      const { ed, p } = j;
      // Everything is checked before anything changes.
      const pair = a.font_pair === undefined ? undefined : pickOrNone(FONT_PAIRS, a.font_pair, 'font pair', 'font_pairs');
      const badges = a.badges === undefined ? undefined : pickOrNone(BADGE_STYLES, a.badges, 'badge style', 'badges');
      const tiles = a.tile_style === undefined ? undefined : pick(TILE_STYLES, a.tile_style, 'tile style', 'tile_styles');
      const change = a.transition === undefined ? undefined : pick(TRANSITIONS, a.transition, 'transition', 'transitions');
      // Before asking about the design, which is in theme.xml: a loading screen may be showing.
      if (ed.screenFile !== 'theme.xml') ed.screenFile = 'theme.xml';
      if (a.depth !== undefined || a.screen_effect !== undefined || pair !== undefined || badges !== undefined) {
        noMenu(ed);
        needsDesign(ed, 'Depth, screen effects, font pairs and badges');
      }
      const grids = tiles ? ed.viewNames.filter((v) => {
        const els = ed.res?.views.get(v)?.elements;
        return !!els && [...els.values()].some((e) => e.type === 'imagegrid') && els.has('default') && els.has('selected');
      }) : [];
      if (tiles && !grids.length) refuse('No screen of this theme has a grid of tiles, so there is no tile style to change.');

      const done: string[] = [];
      const failed: string[] = [];
      const step = async (label: string, same: boolean, run: () => unknown, again = false) => {
        if (same && !again) return void j.notes.push(`${label}: it was that already.`);
        j.fresh();
        const before = ed.undoStack.at(-1);
        const from = ed.aiNotes?.length ?? 0;
        await j.act(run);
        if (ed.project !== p) refuse(CLOSED);
        if (ed.undoStack.at(-1) !== before) done.push(label);
        else if (same) j.notes.push(`${label}: it was that already.`);
        else failed.push(`${label}: ${saidSince(ed, from) || 'nothing changed.'}`);
      };
      if (a.depth !== undefined) await step(`Depth: ${depthLevel(a.depth as Depth).label}`, ed.depth === a.depth, () => ed.setDepth(a.depth as Depth));
      if (a.screen_effect !== undefined) await step(`Effect: ${screenFxOf(a.screen_effect as ScreenFx).label}`, ed.screenFx === a.screen_effect, () => ed.setScreenFx(a.screen_effect as ScreenFx));
      if (a.motion !== undefined) {
        const feel = a.motion as keyof typeof MOTION_FEELS;
        await step(`Motion: ${MOTION_FEELS[feel].label}`, ed.motionFeel === feel, () => ed.setMotionFeel(feel));
      }
      if (pair !== undefined) await step(`Fonts: ${pair?.label ?? 'the design’s own'}`, (ed.designExtras().fonts ?? null) === (pair?.id ?? null), () => ed.setFontPair(pair?.id ?? null), true);
      if (badges !== undefined) await step(`Badges: ${badges?.label ?? 'text'}`, (ed.designExtras().badges ?? null) === (badges?.id ?? null), () => ed.setBadges((badges?.id ?? null) as BadgeStyle | null));
      if (tiles) {
        const own = ed.view;
        for (const v of grids) {
          ed.view = v;
          await step(`Tiles: ${tiles.label}${grids.length > 1 ? ` (${viewLabel(v)})` : ''}`, ed.tileStyle === tiles.id, () => ed.applyTileStyle(tiles.id));
        }
        ed.view = own;
      }
      if (change) await step(`Screen change: ${change.label}`, ed.themeTransition === change.value, () => ed.setThemeTransition(change.value));
      if (failed.length && !done.length) refuse(failed.join(' '));
      j.warnings.push(...failed);
      return { label: done.slice(0, 3).join(', ') + (done.length > 3 ? ' and more' : ''), data: { done } };
    },
  },

  set_moving_background: {
    writes: always,
    async run(j, a) {
      const { ed } = j;
      const bg = scene(a.scene);
      // Before asking about the design, which is in theme.xml: a loading screen may be showing.
      if (ed.screenFile !== 'theme.xml') ed.screenFile = 'theme.xml';
      noMenu(ed);
      needsDesign(ed, 'Moving backgrounds');
      const label = bg ? `Moving background: ${bg.label}` : 'No moving background';
      if (ed.movingBg() === (bg?.id ?? null)) j.notes.push('It was that already.');
      else await j.act(() => ed.setMovingBg(bg?.id ?? null));
      if (ed.project === j.p) covered(j);
      return { label };
    },
  },

  set_sound: {
    writes: always,
    async run(j, a) {
      const { ed } = j;
      const music = a.music === undefined ? undefined : pickOrNone(MUSIC, a.music, 'song', 'music');
      const scroll = a.scroll === undefined ? undefined : pickOrNone(SCROLL_SOUNDS, a.scroll, 'scroll sound', 'scroll_sounds');
      const label: string[] = [];
      if (music !== undefined) {
        if (soundNow(ed.themeMusic()) === (music?.id ?? 'none')) j.notes.push('The music was that already.');
        else if (await j.act(() => ed.setMusic(music ? { preset: music.id } : null))) label.push(`Music: ${music?.label ?? 'none'}`);
        else j.warnings.push(`Music: ${saidSince(ed, 0) || 'nothing changed.'}`);
        if (music && !ed.retrobatMusicOn()) j.notes.push('Menu music is off in RetroBat: the user can turn it on in the Sound panel.');
      }
      j.fresh();
      if (scroll !== undefined) {
        const from = ed.aiNotes?.length ?? 0;
        if (soundNow(ed.themeScrollSound()) === (scroll?.id ?? 'none')) j.notes.push('The scroll sound was that already.');
        else if (await j.act(() => ed.setScrollSound(scroll ? { preset: scroll.id } : null))) label.push(`Scroll sound: ${scroll?.label ?? 'none'}`);
        else j.warnings.push(`Scroll sound: ${saidSince(ed, from) || 'nothing changed.'}`);
      }
      if (!label.length && j.warnings.length) refuse(j.warnings.join(' '));
      return { label: label.join(', ') };
    },
  },

  change_part: {
    writes: (a) => a.font !== undefined,
    async run(j, a) {
      const { ed } = j;
      const s = screenRef(ed, a.screen);
      if (Object.keys(a).length < 3) refuse('Say what to change about the part, such as text, color, x, y or visible.');
      if (a.text !== undefined && a.shows !== undefined) refuse('Give text or shows, not both.');
      const text = a.text === undefined ? null : plain(a.text);
      const rgb = a.color === undefined ? null : hex(a.color, 'color');
      const source = TEXT_SOURCES.find((x) => x.id === a.shows);
      if (source?.game && !isGameScreen(s.view)) refuse(`${s.id} shows no single game, so it can't show “${source.id}”. It can show: ${TEXT_SOURCES.filter((x) => !x.game).map((x) => x.id).join(', ')}.`);
      const font = a.font === undefined ? null : pick(FONT_CATALOG, a.font, 'font', 'fonts');
      // What this kind of part doesn't have is refused before anything changes, or is downloaded.
      const first = onScreen(j, s, () => {
        const el = editable(j, s, String(a.part));
        const label = elementLabel(el.name, s.view);
        const no = (what: string) => refuse(`“${label}” is a ${typeLabel(el.type).toLowerCase()}, so its ${what} can't be changed.`);
        if (text !== null || source) {
          if (el.type !== 'text') no('text');
          if (s.view !== 'splash' && (!el.extra || el.extra === 'false')) refuse(`RetroBat writes the text of “${label}” itself. Add a text with add_part instead.`);
        }
        if (rgb && !has(el, COLOUR_OF[el.type] ?? 'color')) no('color');
        if (font && !has(el, 'fontPath')) no('font');
        if (a.font_size !== undefined && !has(el, 'fontSize')) no('text size');
        if (a.align !== undefined && !has(el, 'alignment')) no('alignment');
        if (a.opacity !== undefined && !has(el, 'opacity')) no('opacity');
        if (a.visible !== undefined && !has(el, 'visible')) no('visibility');
        if (a.layer !== undefined && !has(el, 'zIndex')) no('layer');
        if (a.corners !== undefined && !frameOf(el) && !has(el, 'roundCorners')) no('corners');
        if (a.glow !== undefined && !TEXT_TYPES.has(el.type)) no('glow');
        if (a.opacity !== undefined && el.name === BGS_NAME) refuse('ChannelCraft sets how strongly the made console backgrounds show, so text stays easy to read.');
        placed({ ...j, notes: [], warnings: [] }, el, a);
        return { name: el.name, label };
      });
      const rel = font ? await ed.ensureFont(font.id) : null;
      j.fresh();
      if (font && !rel) refuse(`The font ${font.label} could not be put into the theme. It downloads the first time, so the PC has to be online.`);

      return onScreen(j, s, () => {
        const { name, label } = first;
        const el = editable(j, s, name);
        const before = looks(ed.res!, name);
        const set: Record<string, string> = { ...placed(j, el, a) };
        if (text !== null) set.text = text;
        if (source) set.text = source.code;
        if (rgb) {
          const prop = COLOUR_OF[el.type] ?? 'color';
          const was = keepAlpha(rgb, value(el, prop));
          // An invisible color becomes a solid one, or nothing would show.
          set[prop] = was.endsWith('00') ? `${rgb}FF` : was;
          if (el.type === 'image') j.notes.push('A picture’s color tints the picture.');
        }
        if (rel) set.fontPath = ed.relativeAssetPath(name, 'fontPath', join(j.p.dir, rel));
        if (a.font_size !== undefined) set.fontSize = fmtNum((a.font_size as number) / 100);
        if (a.align !== undefined) set.alignment = a.align as string;
        if (a.opacity !== undefined) set.opacity = fmtNum((a.opacity as number) / 100);
        if (a.visible !== undefined) set.visible = String(a.visible);
        const frame = a.corners === undefined ? null : frameOf(el);
        if (a.corners !== undefined && !frame) set.roundCorners = fmtNum((a.corners as number) / 100);
        const changed = Object.fromEntries(Object.entries(set).filter(([k, v]) => value(el, k) !== v));
        if (Object.keys(changed).length) ed.setProps(name, changed);
        if (frame && frame.frame.corners !== (a.corners as number) / 100) ed.setFrame(name, { ...frame.frame, corners: (a.corners as number) / 100 });
        if (a.glow !== undefined) {
          const now = ed.currentView!.elements.get(name)!;
          if (rgb || glowOf(value(now, 'glowColor'), value(now, 'glowSize'), value(now, 'glowOffset')) !== a.glow) ed.setGlow(name, a.glow as Glow);
        }
        if (a.layer !== undefined) {
          ed.selection = [name];
          ed.arrange(a.layer as 'front');
        }
        if (source) keepsUp(ed, s.view, name);
        const now = ed.currentView!.elements.get(name)!;
        const hidden = Object.entries(changed).filter(([k, v]) => value(now, k) !== v && overrideIn(now.history.get(k), ed.consoleTheme));
        if (hidden.length) j.warnings.push(`${short(ed.consoleName, 60)} has a value of its own here, so it still looks the same there. Every other console changed.`);
        const also = [...looks(ed.res!, name)].filter(([v, look]) => v !== s.view && before.get(v) !== look).map(([v]) => v);
        if (also.length) j.notes.push(`This part is shared, so it changed on ${also.join(', ')} too.`);
        const keys = Object.keys(a).filter((k) => k !== 'screen' && k !== 'part');
        const moved = keys.every((k) => k === 'x' || k === 'y');
        const what = moved ? `Moved ${label}` : a.visible === false && keys.length === 1 ? `Hid ${label}` : a.visible === true && keys.length === 1 ? `Showed ${label}` : `Changed ${label}`;
        return { label: `${what} (${viewLabel(s.view)})`, data: describe(ed, now, s.view) };
      });
    },
  },

  add_part: {
    writes: never,
    run(j, a) {
      const { ed } = j;
      const s = screenRef(ed, a.screen);
      const text = a.text === undefined ? null : plain(a.text);
      if (text !== null && a.kind !== 'text') refuse('Only a part of kind text can have text.');
      if (s.view === 'menu') refuse('Parts can’t be added to RetroBat’s own menu.');
      const own = a.kind === 'text' || a.kind === 'panel';
      const item = own ? null : (itemsFor(s.view).find((i) => i.id === a.kind) ?? unknown(`ready-made part for ${s.id}`, a.kind, ['text', 'panel', ...itemsFor(s.view).map((i) => i.id)], 'list_choices with kind ready_parts and this screen shows them.'));
      return onScreen(j, s, () => {
        const there = item?.native ? ed.currentView?.elements.get(item.name) : undefined;
        if (there && isVisible(there)) refuse(`“${item!.label}” is on this screen already, as the part ${there.name}.`);
        if (there) editable(j, s, there.name);
        const mark = ed.undoStack.at(-1);
        if (item) ed.addLibraryItem(item);
        else ed.addElement(a.kind === 'text' ? 'text' : 'ninepatch');
        const name = ed.selected;
        const el = name ? ed.currentView?.elements.get(name) : null;
        if (!name || !el || ed.undoStack.at(-1) === mark) return refuse(saidSince(ed, 0) || 'The part could not be added.');
        const set = { ...placed(j, el, a), ...(text === null ? {} : { text }) };
        if (Object.keys(set).length) ed.setProps(name, set);
        keepsUp(ed, s.view, name);
        return { label: `Added ${item?.label ?? elementLabel(name, s.view)} (${viewLabel(s.view)})`, data: describe(ed, ed.currentView!.elements.get(name)!, s.view) };
      });
    },
  },

  animate_part: {
    writes: never,
    run(j, a) {
      const { ed } = j;
      const s = screenRef(ed, a.screen);
      const anim = a.animation === undefined ? undefined : pickOrNone(ANIMATIONS, a.animation, 'animation', 'animations');
      const exit = a.leaving === undefined ? undefined : pickOrNone(EXITS, a.leaving, 'leaving animation', 'leaving_animations');
      if (exit !== undefined && !isGameScreen(s.view)) refuse('RetroBat only plays leaving animations in game lists.');
      if (anim === null && a.speed !== undefined) refuse('Without an animation there is no speed to set.');
      return onScreen(j, s, () => {
        const el = editable(j, s, String(a.part));
        const label = elementLabel(el.name, s.view);
        if (!SCHEMA[el.type]?.some((p) => p.name === 'pos') || s.view === 'menu' || s.view === 'splash') refuse(`“${label}” can't be animated.`);
        if (anim && anim.kind !== 'entrance' && STILL_TYPES.has(el.type)) refuse(`Videos stay still: looping motion makes them stutter. Animations that work: ${ANIMATIONS.filter((x) => x.kind === 'entrance').map((x) => x.id).join(', ')}.`);
        const screen = screenOf(s.view);
        const here = () => ed.currentView!.elements.get(el.name)!;
        if (anim !== undefined && (anim === null || presetOf(el, screen) !== anim.id)) ed.setAnimation(el.name, anim?.id ?? null);
        if (a.speed !== undefined) {
          const t = tuningOf(here(), screen) ?? refuse(`“${label}” has no animation whose speed can be set. Give animation too.`);
          if (Math.abs(t.speed - (a.speed as number)) > 0.01) ed.tuneAnimation(el.name, t.amount, a.speed as number);
        }
        if (exit !== undefined && exitOf(here()) !== (exit?.id ?? null)) ed.setExit(el.name, exit?.id ?? null);
        const name = anim ? anim.label : anim === null ? 'none' : exit ? `leaving, ${exit.label}` : 'changed';
        return { label: `Animation of ${label}: ${name}`, data: { part: el.name, animation: presetOf(here(), screen) ?? 'none' } };
      });
    },
  },

  fix_problems: {
    writes: always,
    run(j, a) {
      const { ed } = j;
      ed.healthShape = false;
      const all = ed.healthIssues;
      const keys = a.keys ? [...new Set(a.keys as string[])] : undefined;
      const free = (i: (typeof all)[number]) => !!i.fix && !ed.locked[i.element];
      // What's missing (#94) is only added when it is asked for by its key.
      const add = (keys ?? []).filter((k) => k.startsWith('missing|')).map((k) => ed.missingAll.find((m) => m.key === k) ?? unknown('missing thing', k, ed.missingAll.map((m) => m.key), 'Call check_theme again: the list changes when the theme does.'));
      for (const m of add) {
        if (!canAdd(resolved(ed, 'theme.xml'), m)) refuse(`“${m.label}” can't be added by itself.`);
        if (Object.values(m.hidden).some((n) => ed.locked[n])) refuse(`“${m.label}” is hidden and locked. Only the user can unlock it, in Layers.`);
      }
      for (const k of keys ?? []) {
        if (k.startsWith('missing|')) continue;
        const i = all.find((x) => problemKey(x) === k);
        if (!i) return unknown('problem', k, all.filter(free).map(problemKey), 'Call check_theme again: the list changes when the theme does.');
        if (!i.fix) refuse(`“${said(k)}” can't be fixed by itself. ${short(i.text, 200)}`);
        if (ed.locked[i.element]) refuse(`“${elementLabel(i.element)}” is locked. Only the user can unlock it, in Layers.`);
      }
      const list = all.filter((i) => free(i) && (!keys || keys.includes(problemKey(i))));
      const added = () => {
        for (const m of add) if (!j.act(() => ed.addMissing(m))) j.warnings.push(`“${m.label}” was not added.`);
        return `Added ${add.length === 1 ? add[0].label.toLowerCase() : `${add.length} missing things`}`;
      };
      if (!list.length && add.length) return { label: added(), data: { missing_left: ed.missing.length } };
      if (!list.length) return refuse(all.length ? 'None of the problems left can be fixed by itself.' : 'There are no problems to fix.');
      const before = ed.undoStack.at(-1);
      // Worked out on the theme as it is now, so they go in as one change; parts sharing a definition share a fix.
      const changes = [...new Set(list.map((i) => i.fix!))].flatMap((f) => f.changes);
      j.act(() => ed.commit('health check fixes', changes));
      if (ed.undoStack.at(-1) === before && !ed.aiLate) {
        // Two fixes of the same spot: one after the other then.
        for (const { key } of list) {
          const i = ed.healthIssues.find((x) => x.key === key);
          if (i?.fix) j.act(() => ed.commit('health check fix', i.fix!.changes));
        }
      }
      const label = list.length === 1 ? `Fixed: ${HEALTH_LABEL[list[0].kind]}` : `Fixed ${list.length} problems`;
      return { label: add.length ? `${label}. ${added()}` : label, data: { problems_left: ed.healthIssues.length, ...(add.length ? { missing_left: ed.missing.length } : {}) } };
    },
  },

  undo_change: {
    writes: never,
    run(j) {
      const { ed } = j;
      const last = ed.undoStack.at(-1);
      if (!last) return refuse('There is nothing to undo.');
      if (last.by !== 'ai') refuse('The last change was made by the user, so it can’t be undone from here.');
      // Its label is what the user typed there: not for other apps to read.
      if (last.req) refuse('The last change was made with ChannelCraft’s own AI, so only the user can undo it.');
      j.act(() => ed.undo(true));
      // You had saved it: autosave waits, as with any other AI change.
      if (last.saved) ed.aiLost = true;
      return { label: `Undid ${last.label}`, undone: true };
    },
  },
};

// ---- running ---------------------------------------------------------------------------------

interface Tool {
  name: string;
  inputSchema: Schema;
  annotations: { title: string };
}
const TOOLS = new Map((toolList.tools as unknown as Tool[]).map((t) => [t.name, t]));

/** The names of the tools there is code for (a test checks them against tools.json). */
export const AI_TOOLS = [...Object.keys(READ), ...Object.keys(CHANGE)];

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Why the theme can't be read (or, for a change, touched) just now; null when it can. */
function notNow(ed: Editor, change: boolean): string | null {
  if (ed.aiWorking !== null) return 'Another change is still being made.';
  if (ed.loading) return 'A theme is being opened.';
  if (!change) return null;
  if (ed.busy || task.current || ed.slowActions > 0 || ed.makingSets > 0) return 'ChannelCraft is still working on something.';
  if (asking() || (typeof document !== 'undefined' && somethingOpen())) return 'The user has a window or menu open in ChannelCraft.';
  if (ed.dragging || ed.pointerDown || Date.now() - ed.typedAt < 1200) return 'The user is changing something.';
  const last = ed.undoStack.at(-1);
  if (last?.coalesce && last.by !== 'ai' && Date.now() - last.time < 1200) return 'The user is changing something.';
  return null;
}

/** Why an app outside can't use this tool at all now, or null: during a chat request (#3) they can only read. */
export const chatHolds = (ed: Editor, tool: string): string | null => (ed.chatRun && Object.hasOwn(CHANGE, tool) ? CHATTING : null);

/** Waits until the user is done with what they're doing. Refuses after a while. */
async function untilFree(ed: Editor, change: boolean, o: AiOptions) {
  const start = Date.now();
  // Read again each time: switching the connector off sets the limit to 0.
  const end = () => Math.min(start + WAIT_MS, o.expiresAt);
  // Each time too: the user can send a chat request while this waits.
  const notChatting = () => change && !o.request && ed.chatRun && refuse(CHATTING);
  for (let why = notNow(ed, change); why; why = notNow(ed, change)) {
    notChatting();
    if (Date.now() + LOOK_EVERY > end()) refuse(`${why} Try again in a moment.`);
    await wait(LOOK_EVERY);
  }
  notChatting();
  if (Date.now() >= o.expiresAt) refuse(change && o.request ? UNDONE : TOO_LONG);
  if (!ed.project) refuse('No theme is open. Ask the user to open one in ChannelCraft Studio.');
}

/** The steps made since `mark` was the last one; none when `mark` is no longer there. */
function since(ed: Editor, mark: HistoryEntry | undefined): HistoryEntry[] {
  const at = mark ? ed.undoStack.lastIndexOf(mark) + 1 : 0;
  return mark && !at ? [] : ed.undoStack.slice(at);
}

/** Makes one change as one undo step, with everything the user had set up put back after. */
async function change(ed: Editor, tool: Tool, a: Args, o: AiOptions): Promise<string> {
  const p = ed.project!;
  const c = CHANGE[tool.name];
  const { request } = o;
  // A chat request is one step however much it does, and has its own limits.
  if (!request) {
    const now = Date.now();
    ed.aiTimes = ed.aiTimes.filter((t) => now - t < 60_000);
    if (ed.aiTimes.length >= AI_PER_MINUTE) refuse(`That is ${AI_PER_MINUTE} changes in a minute, the most there can be. Wait ${Math.ceil((ed.aiTimes[0] + 60_000 - now) / 1000)} seconds, and make bigger changes at once.`);
  }

  const mark = ed.undoStack.at(-1);
  const steps = { undo: ed.undoStack, redo: ed.redoStack };
  const keep = { view: ed.view, file: ed.screenFile, selection: ed.selection, consoleOnly: ed.consoleOnly, gameOnly: ed.gameOnly, ratio: ed.settings.ratio, healthShape: ed.healthShape, play: ed.playAnimations };
  const job: Job = {
    ed,
    p,
    act: (run) => ed.as('ai', run),
    fresh() {
      if (ed.project !== p) refuse(CLOSED);
      if (Date.now() >= o.expiresAt) refuse(TOO_LONG);
    },
    warnings: [],
    notes: [],
  };
  let done: Done | null = null;
  let error: unknown = null;
  let closed = false;
  const heard: NonNullable<Editor['aiNotes']> = [];
  const me = { slow: 0 };
  const began = Date.now();
  let made: HistoryEntry[] = [];
  /** Stopped or out of time. Only half of it may be in then: what comes after the limit is left out without an error. */
  const tooLate = () => ed.aiLate || Date.now() >= Math.min(o.expiresAt, ed.aiUntil);
  if (request) ed.beginRequest(request.id);
  ed.aiWorking = tool.annotations.title;
  ed.aiBy = request ? 'chat' : 'app';
  ed.aiReq = request?.id;
  ed.aiUntil = o.expiresAt;
  ed.aiLate = false;
  ed.aiNotes = heard;
  ed.aiRun = me;
  try {
    // Every console and every game, whatever the user was changing.
    ed.consoleOnly = false;
    ed.gameOnly = false;
    if (c.writes(a) && !(await ed.backupQuietly())) refuse('The theme could not be backed up first, so nothing was changed. Ask the user to save it, then try again.');
    job.fresh();
    done = await c.run(job, a);
    if (request && tooLate()) refuse(UNDONE);
  } catch (e) {
    error = request && tooLate() ? new Refused(UNDONE) : e;
  } finally {
    closed = ed.aiRun !== me;
    if (closed) ed.aiEnded(me);
    if (ed.project === p && !closed) {
      try {
        // Half a change is no change.
        if (error) {
          while (since(ed, mark).length && ed.undoStack.at(-1)?.by === 'ai') {
            const n = ed.undoStack.length;
            job.act(() => ed.undo(true));
            if (ed.undoStack.length === n) break;
            ed.redoStack = ed.redoStack.slice(0, -1);
          }
          // The theme is as it was, so what you could redo still fits.
          if (ed.undoStack.at(-1) === mark) {
            ed.undoStack = steps.undo;
            ed.redoStack = steps.redo;
          }
        } else if (done && !done.undone) {
          const label = done.label;
          job.act(() => ed.joinSince(mark, label));
          made = since(ed, mark);
          // Only now: `mark` can be this request's own earlier step, which this replaces.
          if (request && made.length) ed.joinRequest(request.id, request.label);
        }
        // Artwork is written before the step that goes with it: without that step it's drawn as before again.
        const unfinished = error || ed.aiLate || !made.length || heard.some((n) => n.kind === 'error');
        const drawn = unfinished ? [...ed.changedArt].filter(([, at]) => at >= began).map(([dir]) => dir) : [];
        if (drawn.length) {
          await ed.redrawArt(drawn);
          // Closed meanwhile: closing puts it back as saved.
          closed = ed.aiRun !== me;
          if (closed) ed.aiEnded(me);
        }
      } finally {
        if (!closed) {
          if (ed.screenFile !== keep.file) ed.screenFile = keep.file;
          ed.view = keep.view;
          ed.settings.ratio = keep.ratio;
          ed.consoleOnly = keep.consoleOnly;
          ed.gameOnly = keep.gameOnly;
          ed.healthShape = keep.healthShape;
          ed.playAnimations = keep.play;
          ed.selection = keep.selection.filter((n) => ed.currentView?.elements.has(n));
        }
      }
    }
    // Not when the theme was closed: another change may be running by now.
    if (!closed) {
      ed.aiNotes = null;
      ed.aiWorking = null;
      ed.aiBy = null;
      ed.aiReq = undefined;
      ed.aiRun = null;
    }
  }
  if (ed.project !== p || closed) refuse(CLOSED);
  if (error) throw error;
  const { label, data, undone } = done!;
  const changed = !!undone || made.length > 0;
  const problem = heard.findLast((n) => n.kind === 'error')?.text;
  if (!changed) {
    if (ed.aiLate) refuse(TOO_LONG);
    if (problem) refuse(forAi(problem));
    const why = job.notes.length ? job.notes : [forAi(heard.at(-1)?.text ?? '') || 'It looks like that already.'];
    return json({ changed: false, notes: why.map((n) => short(n, 300)), ...(job.warnings.length ? { warnings: job.warnings } : {}) });
  }
  if (heard.some((n) => /files can’t be written here/.test(n.text))) job.warnings.push('Its files could not be written into the theme, so it shows in the preview only.');
  if (ed.aiLate) job.warnings.push('Part of it took too long and was left out.');
  if (problem && !job.warnings.some((w) => w.includes(forAi(problem)))) job.warnings.push(short(forAi(problem), 300));
  // The chat panel says itself what was done.
  if (!request) {
    ed.aiTimes.push(Date.now());
    ed.notify(undone ? `AI: ${label}. Ctrl+Y brings it back.` : `AI: ${label}. Ctrl+Z to undo.`, 'info', 6000);
  }
  return json({ changed: true, ...data, label, ...(job.warnings.length ? { warnings: job.warnings } : {}), ...(job.notes.length ? { notes: job.notes } : {}) });
}

async function run(ed: Editor, name: string, args: unknown, o: AiOptions, watch: () => void): Promise<AiReply> {
  const tool = TOOLS.get(name);
  if (!tool || !(Object.hasOwn(READ, name) || Object.hasOwn(CHANGE, name))) return unknown('tool', name, AI_TOOLS);
  const a = (args ?? {}) as Args;
  check(tool.inputSchema, a, '');
  if (!ed.project && !ed.loading) refuse('No theme is open. Ask the user to open one in ChannelCraft Studio.');
  const changes = Object.hasOwn(CHANGE, name);
  // Asked while a theme is being opened, it's about that one.
  if (!ed.loading) watch();
  await untilFree(ed, changes, o);
  watch();
  const out = changes ? await change(ed, tool, a, o) : await READ[name](ed, a, o);
  return typeof out === 'string' ? { text: out } : out;
}

/**
 * Runs one tool for an AI app. Never throws: what went wrong is in the answer, in a plain
 * sentence. Answers by `expiresAt` even when a slow change is still finishing, and at once when its
 * theme is closed or replaced.
 */
export async function runAi(ed: Editor, tool: string, args: unknown, opts: AiOptions): Promise<AiResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<AiResult>((r) => {
    const tell = () => {
      const changes = Object.hasOwn(CHANGE, tool);
      // What is said here has to stay true: a chat change still finishing is undone when it ends.
      if (opts.request) opts.expiresAt = 0;
      r({ ok: false, result: { text: !changes ? TOO_LONG : opts.request ? UNDONE : ed.aiWorking !== null ? STILL_GOING : TOO_LONG } });
    };
    timer = setTimeout(tell, Math.min(2 ** 31 - 1, Math.max(0, opts.expiresAt - Date.now())));
  });
  let left = () => {};
  const closed = new Promise<AiResult>((r) => {
    left = () => {
      // What still runs of it changes nothing any more.
      opts.expiresAt = 0;
      r({ ok: false, result: { text: CLOSED } });
    };
  });
  const work = run(ed, tool, args, opts, () => ed.aiLeft.add(left)).then(
    (result): AiResult => ({ ok: true, result }),
    (e): AiResult => {
      if (!(e instanceof Refused)) console.error('An AI app’s request failed', e);
      return { ok: false, result: { text: said(e instanceof Refused ? noPaths(e.message) : 'Something went wrong in ChannelCraft, so nothing was changed.', 1500) } };
    },
  );
  try {
    return await Promise.race([work, late, closed]);
  } finally {
    ed.aiLeft.delete(left);
    clearTimeout(timer);
  }
}
