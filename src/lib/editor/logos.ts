// Console logos drawn by the app (#75): for consoles with no logo picture, a name logo in the
// theme's heading font and colours. Part of the editor (editor.svelte.ts): each function is a
// method of the editor (`this`), attached to it there, so callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import { api, fileUrl, registerVirtualPng } from '../api';
import { join } from '../path';
import { appliedDesign } from '../theme/presets';
import { GAME_VIEWS, type Design } from '../theme/designs';
import { withExtras } from '../theme/designExtras';
import { drawLogo, LOGO_H, LOGO_STYLES, LOGO_W, logoFolder, LOGOS_VAR, logosValue, MADE_DIR, parseLogos, type LogoColours, type LogoStyle } from '../theme/logoMaker';
import type { SystemInfo } from '../theme/systems';

/** The made logos the theme uses now: their style, folder, and the consoles that have one. */
export function madeLogos(this: Editor): { style: LogoStyle; folder: string; themes: Set<string> } | null {
  void this.rev;
  const p = this.project;
  const made = parseLogos((this.themeRes ?? this.res)?.vars.get(LOGOS_VAR)?.value);
  if (!p || !made) return null;
  const dir = `${MADE_DIR}/${made.folder}/`.toLowerCase();
  const themes = new Set(p.assets.filter((a) => a.rel.toLowerCase().startsWith(dir) && a.rel.toLowerCase().endsWith('.png')).map((a) => a.rel.slice(dir.length).replace(/\.png$/i, '')));
  return themes.size ? { ...made, themes } : null;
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

/** The design drawn on the theme now, with its font pair (#77). */
function drawnDesign(ed: Editor): Design | null {
  const p = ed.project;
  const base = p ? ['system', ...GAME_VIEWS].map((v) => appliedDesign(p, v)).find(Boolean) : null;
  return base ? withExtras(base, ed.designExtras()) : null;
}

/** The logo colours: the theme's text, accent and the text on the accent. */
function logoColours(ed: Editor): LogoColours | null {
  const c = ed.designColours();
  return c ? { text: c.text, accent: c.accent, accentText: c.accentText } : null;
}

/** Loads the theme's heading font for drawing; its family name, or null when it can't be. */
export async function logoFont(this: Editor): Promise<string | null> {
  const p = this.project;
  const d = drawnDesign(this);
  if (!p || !d) return null;
  const id = d.titleFont ?? d.font;
  const rel = await this.ensureFont(id);
  if (!rel || this.project !== p) return null;
  const family = `ccs-logo-${id}`;
  try {
    if (![...document.fonts].some((f) => f.family === family && f.status === 'loaded')) {
      const face = await new FontFace(family, `url("${fileUrl(join(p.dir, rel))}")`).load();
      document.fonts.add(face);
    }
    return `'${family}'`;
  } catch {
    return null;
  }
}

/** Draws one logo as a PNG (base64). Kept apart so the tests can stand in for the canvas. */
export async function drawLogoPng(this: Editor, name: string, style: LogoStyle, colours: LogoColours, family: string): Promise<string> {
  const canvas = new OffscreenCanvas(LOGO_W, LOGO_H);
  drawLogo(canvas.getContext('2d') as unknown as Parameters<typeof drawLogo>[0], name, style, colours, family);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Writes logos for these consoles into a folder; the files written (theme-relative), or null. */
async function writeLogos(ed: Editor, folder: string, systems: SystemInfo[], style: LogoStyle): Promise<string[] | null> {
  const p = ed.project;
  const colours = logoColours(ed);
  if (!p || !colours) return null;
  const family = await ed.logoFont();
  if (!family) {
    ed.notify('Couldn’t load the theme’s heading font, so no logos were drawn. It downloads the first time: check the internet connection.', 'error');
    return null;
  }
  await ed.ensureBackup();
  const written: string[] = [];
  for (const [i, s] of systems.entries()) {
    if (ed.project !== p) return null;
    const rel = `${MADE_DIR}/${folder}/${s.theme || s.name}.png`;
    if (systems.length > 3) ed.notify(`Drawing logos… ${i + 1} of ${systems.length}`, 'info', 600000);
    try {
      const png = await ed.drawLogoPng(s.fullName || s.name, style, colours, family);
      await api.writeBinary(join(p.dir, rel), png);
      registerVirtualPng(join(p.dir, rel), png);
    } catch (e) {
      ed.notify(`Couldn’t write the logos: ${e}`, 'error');
      return null;
    }
    written.push(rel);
  }
  const known = new Set(p.assets.map((a) => a.rel.toLowerCase()));
  p.setAssets([...p.assets, ...written.filter((r) => !known.has(r.toLowerCase())).map((rel) => ({ rel, kind: 'image' as const, size: 0 }))]);
  return written;
}

/** Commits the logos setting (and the design screens drawn with it). Returns whether it did. */
async function commitLogos(ed: Editor, value: string | null, path: string | null, label: string): Promise<boolean> {
  const v = ed.designVarChange(LOGOS_VAR, value ?? 'none');
  const wrote = await ed.redesignAll(label, { madeLogos: path }, v ? [v] : []);
  return wrote !== null;
}

/** Whether logos can be made or changed here (says why not). */
function logosAllowed(ed: Editor): boolean {
  if (ed.sharedOnly('Console logos')) return false;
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
  for (const t of made?.themes ?? []) if (!wanted.has(t)) wanted.set(t, this.systems.find((s) => (s.theme || s.name) === t) ?? { name: t, theme: t, fullName: t, manufacturer: '', releaseYear: '', hardwareType: '' });
  if (!wanted.size) return void this.notify('Every console here has a logo picture already.');
  const list = [...wanted.values()];
  const folder = logoFolder(style, [...wanted.keys()]);
  const clearProgress = () => {
    if (this.toast?.text.startsWith('Drawing logos')) this.toast = null;
  };
  const written = await writeLogos(this, folder, list, style);
  if (!written) return clearProgress();
  const ok = await commitLogos(this, logosValue(style, folder), `./${MADE_DIR}/${folder}`, `${list.length} console logos (${label})`);
  if (!ok) return clearProgress();
  this.logosDrawnNow();
  this.notify(`Made ${list.length} console logo${list.length === 1 ? '' : 's'} in the ${label} style. Ctrl+Z to undo.`);
}

/** Takes the made logos off the theme (your own logos stay). One undo step. */
export async function removeMadeLogos(this: Editor) {
  if (!logosAllowed(this) || !this.madeLogos()) return;
  if (await commitLogos(this, null, null, 'no made console logos')) this.notify('The made console logos are off; consoles without a logo picture show their name again. Ctrl+Z to undo.');
}

/** Draws the made logos again in place, in the theme's colours and heading font now (no undo step). */
export async function redrawMadeLogos(this: Editor) {
  const made = this.madeLogos();
  if (!made) return;
  const systems = [...made.themes].map((t) => this.systems.find((s) => (s.theme || s.name) === t) ?? { name: t, theme: t, fullName: t, manufacturer: '', releaseYear: '', hardwareType: '' });
  const p = this.project;
  const colours = logoColours(this);
  const family = await this.logoFont();
  if (!p || !colours || !family) return;
  for (const s of systems) {
    if (this.project !== p) return;
    try {
      const abs = join(p.dir, `${MADE_DIR}/${made.folder}/${s.theme || s.name}.png`);
      const png = await this.drawLogoPng(s.fullName || s.name, made.style, colours, family);
      await api.writeBinary(abs, png);
      registerVirtualPng(abs, png);
    } catch {
      return;
    }
  }
  // The preview shows the new pictures.
  this.rev++;
}

/** What the made logos are drawn with now, so a change redraws them. */
export function logosKey(this: Editor): string {
  const made = this.madeLogos();
  const d = drawnDesign(this);
  const c = logoColours(this);
  return made && d && c ? `${made.folder}|${d.titleFont ?? d.font}|${c.text}|${c.accent}|${c.accentText}` : '';
}

