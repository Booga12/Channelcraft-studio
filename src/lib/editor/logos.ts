// Console logos drawn by the app (#75): for consoles with no logo picture, a name logo in the
// theme's heading font and colours. Part of the editor (editor.svelte.ts): each function is a
// method of the editor (`this`), attached to it there, so callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import { fileUrl } from '../api';
import { join } from '../path';
import { appliedDesign } from '../theme/presets';
import { GAME_VIEWS, type Design } from '../theme/designs';
import { type DesignExtras, withExtras } from '../theme/designExtras';
import { drawLogo, LOGO_H, LOGO_STYLES, LOGO_W, logoFolder, LOGOS_VAR, logosValue, MADE_DIR, parseLogos, type LogoColours, type LogoStyle } from '../theme/logoMaker';
import { canvasPng, clearProgress, madeThemes, making, redrawMade, systemOf, writeMade } from './made';
import { noteArt } from './artwork';
import type { SystemInfo } from '../theme/systems';
import type { ThemeProject } from '../theme/project';

const WHAT = 'logos';

/** The made logos the theme uses now: their style, folder, and the consoles that have one. */
export function madeLogos(this: Editor): { style: LogoStyle; folder: string; themes: Set<string> } | null {
  void this.rev;
  const p = this.project;
  const made = parseLogos((this.themeRes ?? this.res)?.vars.get(LOGOS_VAR)?.value);
  if (!p || !made) return null;
  const themes = madeThemes(p, MADE_DIR, made.folder);
  return themes ? { ...made, themes } : null;
}

/** The made logos' folder for the design's logo list (theme-relative), or null. */
export function madeLogosPath(this: Editor): string | null {
  const made = this.madeLogos();
  return made ? `./${MADE_DIR}/${made.folder}` : null;
}

/** Whether a console has a logo picture of your own (in _inc/systems/logos). */
function hasOwnLogo(ed: Editor, theme: string): boolean {
  const names = [`_inc/systems/logos/${theme}.svg`, `_inc/systems/logos/${theme}.png`].map((n) => n.toLowerCase());
  return !!ed.project?.assets.some((a) => names.includes(a.rel.toLowerCase()));
}

export interface LogoRow {
  system: SystemInfo;
  own: boolean;
  made: boolean;
}

/** The consoles you have games for (or every console), with what logo each has. */
export function logoRows(this: Editor, all = false): LogoRow[] {
  void this.rev;
  const made = this.madeLogos();
  const mine = new Set(this.gameSystems);
  const systems = all ? this.systems : this.systems.filter((s) => mine.has(s.name));
  return systems.map((system) => {
    const theme = system.theme || system.name;
    return { system, own: hasOwnLogo(this, theme), made: !!made?.themes.has(theme) };
  });
}

/** The style a design's logos start in: Plain for pixel designs, else Badge. */
export function defaultLogoStyle(this: Editor): LogoStyle {
  const p = this.project;
  const d = p ? (appliedDesign(p, 'system') ?? appliedDesign(p, 'detailed')) : null;
  return d?.pixel ? 'plain' : 'badge';
}

/** The heading font (its catalog id) of a theme's design with its font pair (#77), or null. */
export function headingFontOf(p: ThemeProject, extras: DesignExtras): string | null {
  const base = ['system', ...GAME_VIEWS].map((v) => appliedDesign(p, v)).find(Boolean);
  const d: Design | null = base ? withExtras(base, extras) : null;
  return d ? (d.titleFont ?? d.font) : null;
}

/** The logo colours: the theme's text, accent and the text on the accent. */
function logoColours(ed: Editor): LogoColours | null {
  const c = ed.designColours();
  return c ? { text: c.text, accent: c.accent, accentText: c.accentText } : null;
}

/** The theme's heading font (its catalog id), or null when it wasn't made from a design. */
export function headingFont(this: Editor): string | null {
  return this.project ? headingFontOf(this.project, this.designExtras()) : null;
}

/** Loads a catalog font from its file for drawing; its family name, or null when it can't be. */
export async function loadLogoFont(id: string, file: string): Promise<string | null> {
  const family = `ccs-logo-${id}`;
  try {
    if (![...document.fonts].some((f) => f.family === family && f.status === 'loaded')) {
      const face = await new FontFace(family, `url("${fileUrl(file)}")`).load();
      document.fonts.add(face);
    }
    return `'${family}'`;
  } catch {
    return null;
  }
}

/** Loads the theme's heading font for drawing; its family name, or null when it can't be. */
export async function logoFont(this: Editor): Promise<string | null> {
  const p = this.project;
  const id = this.headingFont();
  if (!p || !id) return null;
  const rel = await this.ensureFont(id);
  if (!rel || this.project !== p) return null;
  const family = await loadLogoFont(id, join(p.dir, rel));
  return this.project === p ? family : null;
}

/** Draws one logo as a PNG (base64). Kept apart so the tests can stand in for the canvas. */
export async function drawLogoPng(this: Editor, name: string, style: LogoStyle, colours: LogoColours, family: string): Promise<string> {
  return canvasPng(LOGO_W, LOGO_H, (c) => drawLogo(c as unknown as Parameters<typeof drawLogo>[0], name, style, colours, family));
}

/** Commits the logos setting (and the design screens drawn with it). Returns whether it did. */
async function commitLogos(ed: Editor, value: string | null, path: string | null, label: string): Promise<boolean> {
  const v = ed.designVarChange(LOGOS_VAR, value ?? 'none');
  const wrote = await ed.redesignAll(label, { madeLogos: path }, v ? [v] : []);
  return wrote !== null;
}

/** Whether logos can be made or changed here (says why not). */
function logosAllowed(ed: Editor): boolean {
  if (ed.sharedOnly('Console logos') || ed.everyConsole('Console logos')) return false;
  const p = ed.project;
  if (!p || ed.depth === null || !['system', ...GAME_VIEWS].some((v) => appliedDesign(p, v))) {
    ed.notify('Console logos work on themes made from a design (New theme, or a design in Presets).', 'error');
    return false;
  }
  return !ed.menuGuard();
}

/**
 * Makes logos in a style for the consoles with no logo picture of their own (with the ones made
 * already, redrawn in the style). One undo step.
 */
export async function makeLogos(this: Editor, style: LogoStyle, systems: SystemInfo[]) {
  if (!logosAllowed(this)) return;
  const label = LOGO_STYLES.find((s) => s.id === style)?.label ?? style;
  const made = this.madeLogos();
  const wanted = new Map<string, SystemInfo>();
  for (const s of systems) if (!hasOwnLogo(this, s.theme || s.name)) wanted.set(s.theme || s.name, s);
  // The ones made before stay (in the new style).
  for (const t of made?.themes ?? []) if (!wanted.has(t)) wanted.set(t, systemOf(this, t));
  if (!wanted.size) return void this.notify('Every console here has a logo picture already.');
  const list = [...wanted.values()];
  const folder = logoFolder(style, [...wanted.keys()]);
  const p = this.project;
  const colours = logoColours(this);
  if (!colours) return;
  const font = this.headingFont();
  const family = await this.logoFont();
  if (this.project !== p || !font) return;
  if (!family) return void this.notify('Couldn’t load the theme’s heading font, so no logos were drawn. It downloads the first time: check the internet connection.', 'error');
  const ok = await making(this, async () => (await writeMade(this, MADE_DIR, folder, list, WHAT, (name) => this.drawLogoPng(name, style, colours, family))) && (await commitLogos(this, logosValue(style, folder), `./${MADE_DIR}/${folder}`, `${list.length} console logos (${label})`)));
  if (!ok) return clearProgress(this, WHAT);
  this.redraws.logos.drew(logosKeyOf(folder, font, colours));
  this.notify(`Made ${list.length} console logo${list.length === 1 ? '' : 's'} in the ${label} style. Ctrl+Z to undo.`);
}

/** Takes the made logos off the theme (your own logos stay). One undo step. */
export async function removeMadeLogos(this: Editor) {
  if (!logosAllowed(this) || !this.madeLogos()) return;
  if (await commitLogos(this, null, null, 'no made console logos')) this.notify('The made console logos are off; consoles without a logo picture show their name again. Ctrl+Z to undo.');
}

/** Draws the made logos again in place, in the theme's colours and heading font now (no undo step). Whether all were. */
export async function redrawMadeLogos(this: Editor, still: () => boolean = () => true): Promise<boolean> {
  const made = this.madeLogos();
  if (!made) return false;
  const p = this.project;
  // Noted before the font loads, so closing meanwhile knows of it.
  noteArt(this, `${MADE_DIR}/${made.folder}`);
  const colours = logoColours(this);
  const family = await this.logoFont();
  if (!colours || !family || this.project !== p) return false;
  return redrawMade(this, MADE_DIR, made.folder, made.themes, still, (name) => this.drawLogoPng(name, made.style, colours, family));
}

/** What a set of logos is drawn with, as one text to compare. */
export const logosKeyOf = (folder: string, font: string, c: LogoColours): string => `${folder}|${font}|${c.text}|${c.accent}|${c.accentText}`;

/** What the made logos are drawn with now, so a change redraws them. */
export function logosKey(this: Editor): string {
  const made = this.madeLogos();
  const font = this.headingFont();
  const c = logoColours(this);
  return made && font && c ? logosKeyOf(made.folder, font, c) : '';
}

