// Console backgrounds drawn by the app (#80): a faint full-screen picture for each console, from
// its name in the theme's heading font, on the console screen. Part of the editor
// (editor.svelte.ts): each function is a method of the editor (`this`), attached to it there, so
// callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import { appliedDesign, appliedSystemLayout } from '../theme/presets';
import { systemLayout } from '../theme/systemLayouts';
import { resolveAsset, resolveTheme, type Resolution, type ResolvedElement } from '../theme/resolver';
import { BG_H, BG_STYLES, BG_W, bgFolder, BGS_DIR, BGS_NAME, BGS_VAR, bgsValue, drawBackground, fewerSteps, parseBgs, type BgStyle } from '../theme/bgMaker';
import { settleConsoleBgs, STRENGTH_VAR, type OwnBackgrounds } from '../theme/consoleBgs';
import { accentBase } from '../theme/consoleAccents';
import { fillsScreen, isVisible } from '../render';
import { canvasPng, clearProgress, madeThemes, making, redrawMade, systemOf, writeMade } from './made';
import { noteArt } from './artwork';
import type { Change } from '../theme/edits';
import type { SystemInfo } from '../theme/systems';

const WHAT = 'backgrounds';

/** The made backgrounds the theme uses now: their style, folder, and the consoles that have one. */
export function madeBgs(this: Editor): { style: BgStyle; folder: string; themes: Set<string> } | null {
  void this.rev;
  const made = parseBgs((this.themeRes ?? this.res)?.vars.get(BGS_VAR)?.value);
  const themes = made && madeThemes(this.project, BGS_DIR, made.folder);
  return made && themes ? { ...made, themes } : null;
}

/** The made backgrounds' folder for the design's console screen (theme-relative), or null. */
export function madeBgsPath(this: Editor): string | null {
  const made = this.madeBgs();
  return made ? `./${BGS_DIR}/${made.folder}` : null;
}

/** Your own full-screen pictures on the console screen (not the design's, nor a game's art). */
function ownPictures(res: Resolution): ResolvedElement[] {
  return [...(res.views.get('system')?.elements.values() ?? [])].filter((e) => (e.type === 'image' || e.type === 'video') && !e.name.startsWith('ccs_') && !e.name.startsWith('staticBackground') && !e.name.startsWith('md_') && e.name !== 'logo' && isVisible(e) && fillsScreen(e));
}

/** The consoles of `themes` the theme has lines for (if="${system.theme} == 'snes'"), other than colours. */
function consolesWithOwnLines(ed: Editor, themes: string[]): string[] {
  const words = new Set<string>();
  for (const f of ed.project?.files.values() ?? []) {
    if (!f.src.includes('system.theme')) continue;
    for (const m of f.src.matchAll(/\sif\s*=\s*("[^"]*system\.theme[^"]*"|'[^']*system\.theme[^']*')/g)) {
      const tag = f.src.slice(f.src.lastIndexOf('<', m.index) + 1).match(/^[\w:.-]+/)?.[0] ?? '';
      if (/^design[A-Z]|color$/i.test(tag)) continue;
      for (const w of m[1].match(/[\w.+-]+/g) ?? []) words.add(w);
    }
  }
  return themes.filter((t) => words.has(t));
}

/** Stands for any console the theme has no lines of its own for. */
const ANY = 'ccs-any-console';

/**
 * The consoles (theme names) of `themes` where a full-screen picture of your own shows, or 'all'
 * when it shows on every console. Each is looked at as RetroBat would show it, whichever console
 * is in the preview: a picture (or its place, or whether it shows) can be one console's own.
 */
export function ownBackgrounds(this: Editor, themes: Iterable<string>): OwnBackgrounds {
  void this.rev;
  const p = this.project;
  const now = this.themeRes ?? this.res;
  const own = new Set<string>();
  if (!p || !now) return own;
  const list = [...new Set(themes)];
  const special = consolesWithOwnLines(this, list);
  // Nearly always: no picture of your own, and no console with lines of its own.
  if (!special.length && !ownPictures(now).length) return own;
  const env = this.env;
  // Which of `who` have a picture, on the console screen as it is for the console named `as`.
  const look = (as: string, who: string[]): 'all' | string[] => {
    const at = { ...env, settings: { ...env.settings, system: { ...env.settings.system, name: as, theme: as } } };
    const res = resolveTheme(p, at, 'theme.xml');
    const found: string[] = [];
    for (const e of ownPictures(res)) {
      const history = e.history.get('path') ?? [];
      const last = history.at(-1);
      // The picture's list of paths: RetroBat shows the first that exists.
      for (const def of last ? history.filter((d) => d.node.parent === last.node.parent) : []) {
        if (as !== ANY || !def.value.includes(ANY)) {
          if (resolveAsset(def, res, p, at)) return 'all';
        } else for (const t of who) if (resolveAsset({ ...def, value: def.value.split(ANY).join(t) }, res, p, at)) found.push(t);
      }
    }
    return found;
  };
  const rest = list.filter((t) => !special.includes(t));
  const common = look(ANY, rest);
  for (const t of common === 'all' ? rest : common) own.add(t);
  for (const t of special) if (look(t, [t]) === 'all') own.add(t);
  return common === 'all' && list.every((t) => own.has(t)) ? 'all' : own;
}

export interface BgRow {
  system: SystemInfo;
  own: boolean;
  made: boolean;
}

/** The consoles you have games for (or every console), with what background each has. */
export function bgRows(this: Editor, all = false): BgRow[] {
  void this.rev;
  const made = this.madeBgs();
  const mine = new Set(this.gameSystems);
  const systems = all ? this.systems : this.systems.filter((s) => mine.has(s.name));
  const own = this.ownBackgrounds(systems.map((s) => s.theme || s.name));
  return systems.map((system) => {
    const theme = system.theme || system.name;
    return { system, own: own === 'all' || own.has(theme), made: !!made?.themes.has(theme) };
  });
}

/** The style a design's backgrounds start in: Name pattern for pixel designs, else Big name. */
export function defaultBgStyle(this: Editor): BgStyle {
  const d = this.project ? appliedDesign(this.project, 'system') : null;
  return d?.pixel ? 'pattern' : 'bigname';
}

/** Whether the console screen's layout fills the screen with game art, so made backgrounds hardly show. */
export function artCoversBgs(this: Editor): boolean {
  void this.rev;
  const id = this.project ? appliedSystemLayout(this.project) : null;
  return parseInt((id && systemLayout(id)?.art) || '2E', 16) >= 0x80;
}

/** How strongly the made backgrounds show (0 to 1), or null before any are made. */
export function bgStrength(this: Editor): number | null {
  void this.rev;
  const v = (this.themeRes ?? this.res)?.vars.get(STRENGTH_VAR)?.value;
  return v === undefined ? null : Number(v) || 0;
}

/** Draws one background as a PNG (base64). Kept apart so the tests can stand in for the canvas. */
export async function drawBgPng(this: Editor, name: string, style: BgStyle, family: string): Promise<string> {
  return canvasPng(BG_W, BG_H, (c) => drawBackground(c, name, style, family), fewerSteps);
}

/** Whether backgrounds can be made or changed here (says why not). */
function bgsAllowed(ed: Editor): boolean {
  if (ed.sharedOnly('Console backgrounds') || ed.everyConsole('Console backgrounds')) return false;
  if (!ed.project || ed.depth === null || !appliedDesign(ed.project, 'system')) {
    ed.notify('Console backgrounds work on a console screen made from a design (New theme, or a design in Presets).', 'error');
    return false;
  }
  return !ed.menuGuard();
}

/** Commits the backgrounds setting (and the design screens drawn with it). Returns whether it did. */
async function commitBgs(ed: Editor, value: string | null, path: string | null, label: string): Promise<boolean> {
  const v = ed.designVarChange(BGS_VAR, value ?? 'none');
  return (await ed.redesignAll(label, { madeBgs: path }, v ? [v] : [])) !== null;
}

/**
 * Makes backgrounds in a style for the consoles with none of their own (with the ones made
 * already, redrawn in the style). One undo step.
 */
export async function makeBgs(this: Editor, style: BgStyle, systems: SystemInfo[]) {
  const p = this.project;
  if (!bgsAllowed(this) || !p) return;
  const label = BG_STYLES.find((s) => s.id === style)?.label ?? style;
  const wanted = new Map<string, SystemInfo>();
  for (const s of systems) wanted.set(s.theme || s.name, s);
  // The ones made before stay (in the new style).
  for (const t of this.madeBgs()?.themes ?? []) if (!wanted.has(t)) wanted.set(t, systemOf(this, t));
  const own = this.ownBackgrounds(wanted.keys());
  if (own === 'all') return void this.notify('Your own background picture shows on every console, so there is nothing to make.');
  for (const t of own) wanted.delete(t);
  if (!wanted.size) return void this.notify('Every console here has a background of its own already.');
  const font = this.headingFont();
  const family = await this.logoFont();
  if (this.project !== p || !font) return;
  if (!family) return void this.notify('Couldn’t load the theme’s heading font, so no backgrounds were drawn. It downloads the first time: check the internet connection.', 'error');
  const folder = bgFolder(style, [...wanted.keys()]);
  const n = wanted.size;
  const ok = await making(this, async () => (await writeMade(this, BGS_DIR, folder, [...wanted.values()], WHAT, (name) => this.drawBgPng(name, style, family))) && (await commitBgs(this, bgsValue(style, folder), `./${BGS_DIR}/${folder}`, `${n} console backgrounds (${label})`)));
  if (!ok) return clearProgress(this, WHAT);
  this.redraws.backgrounds.drew(bgsKeyOf(folder, font));
  this.notify(`Made ${n} console background${n === 1 ? '' : 's'} in the ${label} style. Ctrl+Z to undo.`);
}

/** Takes the made backgrounds off the theme (your own stay). One undo step. */
export async function removeMadeBgs(this: Editor) {
  if (!bgsAllowed(this) || !this.madeBgs()) return;
  if (await commitBgs(this, null, null, 'no made console backgrounds')) this.notify('The made console backgrounds are off. Ctrl+Z to undo.');
}

/** Draws the made backgrounds again in place, in the heading font now (no undo step). Whether all were. */
export async function redrawMadeBgs(this: Editor, still: () => boolean = () => true): Promise<boolean> {
  const p = this.project;
  const made = this.madeBgs();
  if (!made) return false;
  // Noted before the font loads, so closing meanwhile knows of it.
  noteArt(this, `${BGS_DIR}/${made.folder}`);
  const family = await this.logoFont();
  if (!family || this.project !== p) return false;
  return redrawMade(this, BGS_DIR, made.folder, made.themes, still, (name) => this.drawBgPng(name, made.style, family));
}

/** What a set of backgrounds is drawn with, as one text to compare. */
export const bgsKeyOf = (folder: string, font: string): string => `${folder}|${font}`;

/** What the made backgrounds are drawn with now (the colour is the theme's), so a change redraws them. */
export function bgsKey(this: Editor): string {
  const made = this.madeBgs();
  const font = made && this.headingFont();
  return made && font ? bgsKeyOf(made.folder, font) : '';
}

/**
 * The changes that keep the made backgrounds' strength (and the accent's text shade over them)
 * right for the theme as it is now; commit makes them part of the edit that called for them.
 */
export function bgFollowUps(this: Editor): Change[] {
  const p = this.project;
  // Quick to rule out: only themes with made backgrounds (or that just lost them) have the names.
  if (!p || ![...p.files.values()].some((f) => f.src.includes(STRENGTH_VAR) || f.src.includes(BGS_VAR))) return [];
  const res = this.themeRes ?? this.res;
  const base = res ? accentBase(res) : null;
  if (!res || !base) return [];
  const made = this.madeBgs();
  const on = !!made && !!res.views.get('system')?.elements.has(BGS_NAME);
  return settleConsoleBgs(p, base, on, made ? this.ownBackgrounds(made.themes) : new Set());
}
