// Restyling whole screens: designs and their artwork, depth, colours, layouts, palettes and starter themes.
// Part of the editor (editor.svelte.ts): each function is a method of the editor (`this`),
// attached to it there, so callers use ed.<name>(...).

import type { Editor, HistoryEntry } from '../editor.svelte';
import { type Change, setTextChange } from '../theme/edits';
import { type Depth, DEPTH_VAR, depthLevel, FRAMED, MOTION_FEELS, MOTION_VAR, PARALLAX, PARALLAX_ANIM, SCREEN_FX_VAR, type ScreenFx, screenFxOf, SHADOWED } from '../theme/depth';
import { depthLogoScale, type Design, designClock, type DesignContext, designAssets, designElements, DESIGNS, GAME_VIEWS, layoutRev, type Palette6, recoloured } from '../theme/designs';
import { GAME_LAYOUTS } from '../theme/gameLayouts';
import { appliedDesign, appliedGameLayout, appliedRev, appliedSystemLayout, clockDesign, coloursFromVars, designBlock, designChanges, hidesOwn, layoutChanges, type LayoutPreset, type Palette, paletteDesignVars } from '../theme/presets';
import { SYSTEM_LAYOUTS } from '../theme/systemLayouts';
import { TILE_DIR, TILE_STYLES, tileArt, type TileColours, tileColoursFrom, tileStyleProps } from '../theme/tiles';
import { attr, elements, patchInsertChild, patchRemoveAttr, patchSetAttr, type XElement } from '../xml/cst';
import { api, fileUrl, registerVirtualFile } from '../api';
import { frameOf } from '../theme/frame';
import { join } from '../path';
import { presetOf, screenOf, tuningOf } from '../theme/animations';
import { shaderOf } from '../theme/shadow';
import { sharedIn } from '../theme/consoles';
import { svgToPngBase64 } from '../raster';
import { task } from '../task.svelte';
import { elementLabel, viewLabel } from '../friendly';
import { basename } from '../path';
import { canMakeVideos, makeMovingBg, MOVING_BGS, MOVING_DIR, MOVING_VAR, MOVING_Z, MovingCancelled, movingFileName, movingIdOf } from '../theme/movingBg';
import { fillsScreen, isVisible, zOf } from '../render';
import { type Resolution, type ResolvedElement, resolveTheme } from '../theme/resolver';
import { MUSIC, SCROLL_SOUNDS, toBase64 } from '../theme/sounds';
import { suggestionsFor } from '../theme/moods';
import { designMoving } from '../theme/designMoving';
import { BADGE_STYLES, type BadgeStyle, type DesignExtras, EXTRAS_VAR, extrasValue, FONT_PAIRS, parseExtras, withExtras } from '../theme/designExtras';
import { catalogFont } from '../theme/fonts';
import { accentBase, accentInput, accentReadable, consoleAccentChanges, consoleAccents, consoleAccentTextChanges, readableAccent, suggestAccents, type AccentBase } from '../theme/consoleAccents';
import type { OwnTiles, ThemeFile, ThemeProject, TileLooks } from '../theme/project';
import type { SystemInfo } from '../theme/systems';
import { fixedMessage, READ_NAMES, type ReadRole } from '../theme/readability';
import { PICTURE_BG_NAME } from '../theme/pictureColors';
import { LOGOS_VAR, MADE_DIR, parseLogos } from '../theme/logoMaker';
import { BGS_DIR, BGS_VAR, parseBgs } from '../theme/bgMaker';
import { headingFontOf, loadLogoFont, logosKeyOf } from './logos';
import { bgsKeyOf } from './backgrounds';
import { madeThemes, putMadeBack, type Redrawer } from './made';
import { noteArt, OWN, usesArt } from './artwork';

/**
 * Gives a design theme more or less depth on every screen at once, as one undo step. Each screen
 * made from a design is drawn again at the new depth (shadows under art, text and panels,
 * frames, reflections, lifts, layers moving), keeping everything you chose on it.
 */
export async function setDepth(this: Editor, id: Depth) {
  if (this.sharedOnly('Depth settings') || this.everyConsole('Depth settings')) return;
  const p = this.project;
  const res = this.themeRes ?? this.res;
  if (!p || !res || this.depth === null) return void this.notify('Depth works on themes made from a design (New theme, or a design in Presets).', 'error');
  if (this.menuGuard()) return;
  const lv = depthLevel(id);
  if (!['system', ...GAME_VIEWS].some((v) => appliedDesign(p, v))) return this.setDepthPartly(id);
  const v = this.designVarChange(DEPTH_VAR, id);
  const wrote = await this.redesignAll(`depth “${lv.label}”`, { depth: id }, v ? [v] : []);
  if (wrote !== null) this.notify(`Depth “${lv.label}”: ${lv.help}${wrote ? '' : ' (Preview only: files can’t be written here.)'} Ctrl+Z to undo.`);
}

/** Puts a screen effect (CRT, scanlines...) over every screen of a design theme, as one undo step. */
export async function setScreenFx(this: Editor, id: ScreenFx) {
  if (this.sharedOnly('Screen effects') || this.everyConsole('Screen effects')) return;
  const p = this.project;
  if (!p || this.depth === null || !['system', ...GAME_VIEWS].some((v) => appliedDesign(p, v))) return void this.notify('Screen effects work on themes made from a design (New theme, or a design in Presets).', 'error');
  if (this.menuGuard()) return;
  const fx = screenFxOf(id);
  const v = this.designVarChange(SCREEN_FX_VAR, id);
  const wrote = await this.redesignAll(`screen effect “${fx.label}”`, { screenFx: id }, v ? [v] : []);
  if (wrote !== null) this.notify(`Screen effect “${fx.label}”: ${fx.help}${wrote ? '' : ' (Preview only: files can’t be written here.)'} Ctrl+Z to undo.`);
}

/**
 * Draws every screen made from a design again, with a new depth or screen effect, keeping
 * everything you chose on them; one undo step together with `extra` changes. Returns whether the
 * artwork could be written, or null if it wasn't done (the theme closed meanwhile).
 */
export async function redesignAll(this: Editor, label: string, o: Redesign, extra: Change[]): Promise<boolean | null> {
  // Its artwork is written before the step that goes with it: not drawn over meanwhile.
  const free = this.holdArt();
  try {
    return await redesign.call(this, label, o, extra);
  } finally {
    free();
  }
}

type Redesign = { depth?: Depth; screenFx?: string; movingBg?: string | null; extras?: DesignExtras; refont?: boolean; madeLogos?: string | null; madeBgs?: string | null };

async function redesign(this: Editor, label: string, o: Redesign, extra: Change[]): Promise<boolean | null> {
  const p = this.project;
  if (!p) return null;
  const by = this.acting;
  const id = o.depth ?? this.depth ?? 'subtle';
  const views = ['system', ...GAME_VIEWS].filter((v) => appliedDesign(p, v));
  const colours = this.designColours();
  const byDesign = new Map<Design, string[]>();
  /** Each design as it is without the theme's fonts. */
  const bases = new Map<Design, Design>();
  /** What each folder was drawn with, for artWritten. */
  const wroteArt = new Map<string, string>();
  // Drawn with the theme's font pair and badges (#76, #77).
  const extras = o.extras ?? this.designExtras();
  const drawn = new Map<string, Design>();
  for (const v of views) {
    const base = appliedDesign(p, v)!;
    const d = drawn.get(base.id) ?? withExtras(base, extras);
    drawn.set(base.id, d);
    bases.set(d, base);
    byDesign.set(d, [...(byDesign.get(d) ?? []), v]);
  }
  const has = (dir: string) => p.assets.some((a) => a.rel.toLowerCase().startsWith(`${dir}/`));
  const changes: Change[] = [];
  let wrote = true;
  // The clock is on every screen, so with several designs only one of them writes it: the one that has it.
  const clock = [...byDesign.keys()].find((d) => d.id === clockDesign(p)?.id) ?? [...byDesign.keys()][0];
  for (const [d, vs] of byDesign) {
    const artRel = `_inc/ccs/${d.id}`;
    const all = await this.writeArt(artRel, designAssets(colours ? recoloured(d, colours) : d, id));
    wrote = all && wrote;
    if (all && colours) wroteArt.set(artRel, artKey(colours, id, extras));
    const font = await this.ensureFont(d.font);
    const titleFont = d.titleFont ? await this.ensureFont(d.titleFont) : null;
    if (this.project !== p) return null;
    const ctx = { vars: true, art: `./${artRel}`, font: font ? `./${font}` : null, titleFont: titleFont ? `./${titleFont}` : null, logos: has('_inc/systems/logos') ? './_inc/systems/logos' : null, madeLogos: o.madeLogos !== undefined ? o.madeLogos : this.madeLogosPath(), madeBgs: o.madeBgs !== undefined ? o.madeBgs : this.madeBgsPath(), consoles: has('_inc/systems/consoles') ? './_inc/systems/consoles' : null, depth: id, motion: this.motionFeel ? MOTION_FEELS[this.motionFeel] : undefined, screenFx: o.screenFx ?? this.screenFx, movingBg: o.movingBg !== undefined ? o.movingBg : this.movingBgNamed() };
    const now = this.res;
    if (!now) return null;
    const gameLayouts = Object.fromEntries(vs.map((v) => [v, appliedGameLayout(p, v)]));
    const drawnWith = await this.drawnNow(vs, ctx);
    if (this.project !== p) return null;
    changes.push(...designChanges(p, now, d, ctx, vs, hidesOwn(p, now, vs), appliedSystemLayout(p) ?? undefined, { gameLayouts, carry: 'layout', drawnWith, keepPlacement: true, opened: this.openedRes, redrawing: views, noClock: d !== clock, refont: o.refont ? [undefined, ...FONT_PAIRS.map((x) => x.id)].map((fonts) => withExtras(bases.get(d)!, { ...extras, fonts })) : undefined, sofar: changes }));
  }
  // The same fonts picked again, and they were on everything.
  if (o.refont && !extra.length && changes.every((c) => c.file.src.slice(c.patch.start, c.patch.end) === c.patch.text)) return null;
  const last = this.undoStack.at(-1);
  this.as(by, () => this.commit(label, [...extra, ...changes]));
  // Refused, and said so already.
  if (this.undoStack.at(-1) === last) return null;
  this.artWritten(wroteArt);
  return wrote;
}

/**
 * How the designs on these screens (and the clock) are drawn now, by design id and screen: with the
 * theme's own depth, font pair, badges and so on. What differs from that is your own change, not the
 * design's. Fonts and badges are looked up per screen: one can have been drawn with them (a layout
 * picked later) and another not (no internet at the time).
 */
export async function drawnNow(this: Editor, views: string[], ctx: DesignContext): Promise<Map<string, { design: Design; ctx: DesignContext }>> {
  const p = this.project;
  const out = new Map<string, { design: Design; ctx: DesignContext }>();
  if (!p?.entry) return out;
  const now = { depth: this.depth ?? 'subtle', screenFx: this.screenFx, movingBg: this.movingBgNamed(), madeLogos: this.madeLogosPath(), madeBgs: this.madeBgsPath() };
  const extras = this.designExtras();
  const src = p.entry.src;
  const clock = clockDesign(p) ?? views.map((v) => appliedDesign(p, v)).find(Boolean) ?? null;
  /** The design as this screen was drawn: without badges, if it never got them (0.2.27 and before). */
  const designOn = (view: string, base: Design): Design => {
    const design = withExtras(base, extras);
    const block = design.badges ? designBlock(p, view) : null;
    const favorite = block && elements(block.view).find((n) => attr(n, 'name') === 'ccs_favorite');
    return favorite && src.slice(favorite.start, favorite.end).includes('★') ? { ...design, badges: undefined } : design;
  };
  /** Which of the design's fonts this screen was drawn with. (You can have given one to a part or two yourself.) */
  const fontsOn = (view: string, design: Design): { body: boolean; title: boolean; drawn: boolean } => {
    const block = designBlock(p, view);
    const [body, title] = [design.font, design.titleFont].map((id) => (id ? `_inc/fonts/${catalogFont(id)?.file}`.toLowerCase() : null));
    const count = { body: { have: 0, none: 0 }, title: { have: 0, none: 0 } };
    const marked: DesignContext = { ...ctx, ...now, font: 'body', titleFont: title ? 'title' : null };
    const drawn = view === 'screen' ? [designClock(design, marked)] : designElements(design, marked, view, appliedSystemLayout(p) ?? undefined, appliedGameLayout(p, view), appliedRev(p, view));
    const wants = new Map(drawn.map((e) => [e.name, e.props.fontPath]));
    for (const node of block ? elements(block.view) : []) {
      const which = wants.get(attr(node, 'name') ?? '');
      if (which !== 'body' && which !== 'title') continue;
      const path = elements(node).find((n) => n.name === 'fontPath' && !n.attrs.length);
      if (!path) count[which].none++;
      else if (src.slice(path.start, path.end).toLowerCase().includes((which === 'body' ? body : title)!)) count[which].have++;
    }
    const have = count.body.have + count.title.have;
    return { body: count.body.have + count.body.none > 0, title: count.title.have + count.title.none > 0, drawn: have > 0 && have >= count.body.none + count.title.none };
  };
  const all = ['system', ...GAME_VIEWS];
  for (const view of [...views, 'screen']) {
    const base = view === 'screen' ? clock : appliedDesign(p, view);
    if (!base) continue;
    const design = designOn(view, base);
    const fonts = fontsOn(view, design);
    // The clock is written along with every screen: without a font, it lost it only if one of those has it.
    const drawn = fonts.drawn || (view === 'screen' && all.some((v) => appliedDesign(p, v)?.id === base.id && fontsOn(v, design).drawn));
    const font = async (id: string | undefined, on: boolean) => {
      const file = id && drawn && on ? await this.ensureFont(id) : null;
      return file ? `./${file}` : null;
    };
    out.set(`${base.id}/${view}`, { design, ctx: { ...ctx, ...now, art: `./_inc/ccs/${base.id}`, font: await font(design.font, fonts.body), titleFont: await font(design.titleFont, fonts.title) } });
  }
  return out;
}

/** Depth on a theme whose screens aren't recognised as a design's: only the parts it can find. */
export function setDepthPartly(this: Editor, id: Depth) {
  const res = this.themeRes ?? this.res;
  if (!res) return;
  const lv = depthLevel(id);
  const from = this.depth ?? 'subtle';
  const keep = { view: this.view, file: this.screenFile, consoleOnly: this.consoleOnly, selected: this.selected, selection: this.selection };
  this.consoleOnly = false;
  this.group(`depth “${lv.label}”`, () => {
    this.setDesignVar(DEPTH_VAR, id);
    if (this.screenFile !== 'theme.xml') this.screenFile = 'theme.xml';
    for (const view of ['system', 'basic', 'detailed', 'video'].filter((v) => this.viewNames.includes(v))) {
      this.view = view;
      const kind = view === 'system' ? 'system' : 'game';
      const el = (n: string) => this.currentView?.elements.get(n);
      for (const n of SHADOWED[kind]) {
        const e = el(n);
        if (!e || e.type !== 'image' || frameOf(e)) continue;
        const sh = shaderOf(e);
        if (lv.shadow && (!sh || sh.shadow)) this.setShadow(n, lv.shadow);
        else if (!lv.shadow && sh?.shadow) this.setShadow(n, null);
      }
      for (const n of FRAMED) {
        const f = el(n) && frameOf(el(n)!);
        if (f && f.frame.shadow !== lv.frameShadow) this.setFrame(n, { ...f.frame, shadow: lv.frameShadow });
      }
      for (const e of [...(this.currentView?.elements.values() ?? [])].filter((x) => x.type === 'carousel')) {
        const now = Number(e.props.get('logoScale')?.value ?? depthLevel(from).logoScale) || depthLevel(from).logoScale;
        this.setProps(e.name, { logoScale: depthLogoScale(now, from, id) });
      }
      const bg = el(PARALLAX[kind]);
      if (bg) {
        const now = presetOf(bg, screenOf(view));
        if (lv.parallax && !now) this.setAnimation(bg.name, PARALLAX_ANIM);
        else if (!lv.parallax && now === PARALLAX_ANIM) this.setAnimation(bg.name, null);
      }
    }
  });
  if (keep.file !== this.screenFile) this.screenFile = keep.file;
  this.view = keep.view;
  this.consoleOnly = keep.consoleOnly;
  this.selection = keep.selection;
  this.selected = keep.selected;
  this.notify(`Depth “${lv.label}”: ${lv.help} Ctrl+Z to undo.`);
}

/** Writes one of the design's own variables (depth, motion feel) next to its colours. */
export function setDesignVar(this: Editor, name: string, value: string) {
  const c = this.designVarChange(name, value);
  if (c) this.commit(name, [c]);
}

/** The change that sets one of the design's own variables, or null when there's nothing to do. */
export function designVarChange(this: Editor, name: string, value: string): Change | null {
  const res = this.themeRes ?? this.res;
  if (!res) return null;
  const def = sharedIn(res.varHistory.get(name)) ?? res.vars.get(name);
  const accent = sharedIn(res.varHistory.get('designAccent')) ?? res.vars.get('designAccent');
  if (def) return def.value.trim() !== value ? setTextChange(def.file, def.node, value) : null;
  if (accent?.node.parent) return { file: accent.file, patch: patchInsertChild(accent.file.doc, accent.node.parent as XElement, `<${name}>${value}</${name}>`, { first: true }) };
  return null;
}

/**
 * One feel for every animation in theme.xml's screens: calm (smaller, slower), normal (each
 * preset's own) or lively (bigger, quicker). One undo step.
 */
export function setMotionFeel(this: Editor, feel: keyof typeof MOTION_FEELS) {
  if (this.sharedOnly('Motion settings') || this.everyConsole('Motion settings')) return;
  const f = MOTION_FEELS[feel];
  const keep = { view: this.view, file: this.screenFile, consoleOnly: this.consoleOnly };
  this.consoleOnly = false;
  let count = 0;
  this.group(`${f.label.toLowerCase()} motion`, () => {
    // Kept with the design, so layouts and designs applied later move the same way.
    if (this.depth !== null) this.setDesignVar(MOTION_VAR, feel);
    if (this.screenFile !== 'theme.xml') this.screenFile = 'theme.xml';
    for (const view of this.viewNames) {
      this.view = view;
      for (const e of [...(this.currentView?.elements.values() ?? [])]) {
        const t = tuningOf(e, screenOf(view));
        // The background's slow zoom keeps its pace: it belongs to the depth setting.
        if (!t || t.preset.id === PARALLAX_ANIM) continue;
        const before = this.history.done.length;
        this.tuneAnimation(e.name, t.preset.amount ? f.amount : 1, f.speed);
        if (this.history.done.length > before) count++;
      }
    }
  });
  if (keep.file !== this.screenFile) this.screenFile = keep.file;
  this.view = keep.view;
  this.consoleOnly = keep.consoleOnly;
  this.notify(count ? `${f.label} motion for ${count} animation${count === 1 ? '' : 's'}. Ctrl+Z to undo.` : 'Nothing to change: no animations here yet, or they already move like this.');
}

/** Writes generated SVG artwork into the theme (and shows it straight away), while `still`. Returns false if it couldn't be written. */
export async function writeArt(this: Editor, relDir: string, files: Record<string, string>, still: () => boolean = () => true): Promise<boolean> {
  const p = this.project;
  if (!p) return false;
  await this.ensureBackup();
  // Closed, or going back to a version (#78): nothing more goes into its folder.
  if (this.project !== p) return false;
  // Closing without saving draws the saved look again (#86, #90).
  noteArt(this, relDir);
  const end = this.artOf(p.dir).begin(relDir);
  let wrote: boolean | null = null;
  try {
    wrote = await this.putArt(p, relDir, files, () => this.project === p && still());
  } finally {
    end(wrote !== null);
  }
  if (wrote === null) return false;
  p.setAssets([...p.assets.filter((a) => !Object.keys(files).some((f) => a.rel === `${relDir}/${f}`)), ...Object.keys(files).map((f) => ({ rel: `${relDir}/${f}`, kind: 'image' as const, size: 0 }))]);
  this.rev++;
  return wrote;
}

/**
 * Writes generated artwork into a theme's folder and shows it. Whether all of it was written, or
 * null when `still` said to stop.
 */
export async function putArt(this: Editor, p: ThemeProject, relDir: string, files: Record<string, string>, still: () => boolean = () => true): Promise<boolean | null> {
  let wrote = true;
  for (const [file, svg] of Object.entries(files)) {
    if (!still()) return null;
    const abs = join(p.dir, relDir, file);
    registerVirtualFile(abs, svg);
    try {
      // A .png given as SVG source is drawn to a real PNG first.
      const writing = file.toLowerCase().endsWith('.png') ? svgToPngBase64(svg).then((data) => (still() ? api.writeBinary(abs, data) : null)) : api.writeText(abs, svg, false);
      this.artWrite = writing.catch(() => {});
      await writing;
    } catch {
      wrote = false;
    }
  }
  return wrote;
}

/** Applies the choices from the New theme dialog to a freshly created theme and saves it. */
export async function applyStarter(this: Editor, choice: { design: string; artFrom: string | null; systemLayout?: string; gameLayout?: string; movingBg?: string | null }) {
  const p = this.project;
  if (!p) return;
  const design = DESIGNS.find((d) => d.id === choice.design);
  // Each step shows in the loading overlay (TaskOverlay) while it runs.
  if (choice.artFrom) {
    task.step('art');
    await this.importConsoleArt(choice.artFrom);
  }
  if (design) {
    task.step('design');
    await this.applyDesign(design, { hideOwn: true, systemLayout: choice.systemLayout, gameLayout: choice.gameLayout, movingId: choice.movingBg, keepAs: null });
  }
  task.step('save');
  await this.save();
  // Unsaved, it stays marked as half-made (#22): say so instead of "ready".
  if (this.dirtyCount) throw new Error(`“${p.name}” couldn’t be saved, so it isn’t finished. Save it with Ctrl+S; until then it won’t show in Your themes.`);
  // A picture for its card on Home (and in RetroBat's theme list), from the System menu (#31).
  if (!this.hasPreview() && this.viewNames.includes('system')) await this.makePreviewFromSystemMenu();
  this.notify(`“${p.name}” is ready${design ? ` with the ${design.label} design` : ''}. It's saved; your changes from here can be undone.`);
  // The starting point is the saved theme, not something to undo back past.
  p.ownTiles.before = this.tileLooks;
  this.undoStack = [];
  this.redoStack = [];
  this.view = this.viewNames.includes('detailed') ? 'detailed' : this.view;
}

/** The theme's design colours (designAccent...), as shared across consoles, if it has them. */
/** @internal */
export function designColours(this: Editor) {
  const res = this.res;
  return res ? coloursFromVars((n) => (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n))?.value) : null;
}

/** The design artwork this theme uses, as it should be drawn now. */
export function designArtNow(this: Editor): { jobs: ArtJob[] } | null {
  const p = this.project;
  const res = this.themeRes ?? this.res;
  if (!p || !res) return null;
  const colours = this.designColours();
  const own = ownTileColours(res);
  const jobs = artJobs(p, colours, this.depth, this.designExtras(), own, p.ownTiles, this.tileLooks);
  const art = this.artOf(p.dir);
  return jobs.length ? { jobs: jobs.map((j) => art.owed(j)) } : null;
}

/** The tiles in the theme's own colors, in the look they have, also when the theme has design colors. @internal */
export function ownTileJobs(this: Editor): ArtJob[] {
  const p = this.project;
  const res = this.themeRes ?? this.res;
  return p && res ? artJobs(p, null, null, {} as DesignExtras, ownTileColours(res), p.ownTiles, this.tileLooks) : [];
}

/** A folder of design or tile artwork the theme uses, and `key`: all it's drawn with, as one text to compare. */
export type ArtJob = { dir: string; key: string; files: () => Record<string, string> };

/** What a design's artwork is drawn with. */
export function artKey(colours: Palette6, depth: Depth | null, extras: DesignExtras): string {
  return `${Object.values(colours).join(',')}|${depth ?? ''}|${extras.badges ?? ''}`;
}

/** What tile artwork is drawn with: the design colors, or the theme's own (which it doesn't follow by itself). */
const tileKey = (colours: Palette6 | null) => (colours ? Object.values(colours).join(',') : OWN);

const tileColourKey = (c: TileColours) => [c.tile, c.accent, c.text].join(',');

/** The tile colors of a theme without design colors that names its text and accent color, else null. */
function ownTileColours(res: Resolution): TileColours | null {
  const [text, accent] = ['textColor', 'accentColor'].map((n) => res.vars.get(n)?.value);
  return text && accent ? tileColoursFrom(text, accent, text) : null;
}

/** The artwork a theme uses, as it should be drawn in this look (`own`: see ownTileColours). */
function artJobs(p: ThemeProject, colours: Palette6 | null, depth: Depth | null, extras: DesignExtras, own: TileColours | null, ownTiles: OwnTiles, looks: TileLooks | undefined): ArtJob[] {
  const tiles = colours ? { tile: colours.text, accent: colours.accent, text: colours.text } : own;
  if (!tiles) return [];
  const dirs = new Set<string>();
  for (const a of p.assets) {
    const at = a.rel.toLowerCase().match(/^_inc\/ccs\/((?:tiles\/)?[^/]+)\//)?.[1];
    if (at) dirs.add(at);
  }
  if (!dirs.size) return [];
  const uses = usesArt(p);
  return [
    ...DESIGNS.filter((d) => colours && dirs.has(d.id) && uses(d.id)).map((d) => ({ dir: `_inc/ccs/${d.id}`, key: artKey(colours!, depth, extras), files: () => designAssets(recoloured(withExtras(d, extras), colours!), depth ?? d.depth) })),
    ...TILE_STYLES.filter((t) => dirs.has(`tiles/${t.id}`) && uses(t.id)).map((t) => {
      const dir = `${TILE_DIR}/${t.id}`;
      // In the theme's own colors they stay in the look they have, whatever those are.
      const kept = colours ? undefined : ownTiles.pictures.get(dir);
      const look = looks?.[dir] ?? '';
      return { dir, key: look && kept?.has(look) ? `${OWN}:${look}` : tileKey(colours), files: () => kept?.get(look) ?? kept?.get('') ?? tileArt(t, tiles) };
    }),
  ];
}

/** A folder of artwork to draw again as saved: SVG files, or pictures the app made (logos, backgrounds). */
export type SavedArtJob = ArtJob | { dir: string; redrawer: Redrawer; put: () => Promise<boolean> };

/**
 * How the last save has the artwork that was drawn again since (#86, #90): the folders that aren't
 * as saved now, in the saved theme's colors, depth, badges and heading font.
 */
export function savedArtJobs(this: Editor): SavedArtJob[] {
  const p = this.project;
  if (!p || !this.changedArt.size) return [];
  const saved = p.asSaved();
  // Also when the loading screen is the one being edited.
  saved.entryRel = 'theme.xml';
  const mine = [...this.changedArt.keys()].filter((dir) => saved.goneMade.has(dir.toLowerCase()) || saved.assets.some((a) => a.rel.toLowerCase().startsWith(`${dir.toLowerCase()}/`)));
  if (!mine.length) return [];
  const res = resolveTheme(saved, { ...this.env, settings: { ...this.env.settings, ratio: '16/9' } }, 'theme.xml');
  const v = (n: string) => (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n))?.value;
  const colours = coloursFromVars(v);
  const extras = parseExtras(v(EXTRAS_VAR));
  // Made logos and backgrounds: only the folder the saved theme shows, with the font it has.
  const font = headingFontOf(saved, extras);
  const file = font ? catalogFont(font)?.file.toLowerCase() : null;
  const fontRel = file ? [...saved.assets, ...p.assets].find((a) => a.rel.toLowerCase() === `_inc/fonts/${file}`)?.rel : null;
  const pictures = (dir: string, folder: string, redrawer: Redrawer, key: string, png: (name: string, family: string) => Promise<string>): SavedArtJob[] => {
    const themes = madeThemes(saved, dir, folder);
    // Already as saved (undone, or saved meanwhile): nothing to write.
    if (!themes || !font || !fontRel || redrawer.has(p.dir, key)) return [];
    const at = `${dir}/${folder}`;
    const put = async () => {
      const family = await loadLogoFont(font, join(p.dir, fontRel));
      return !!family && putMadeBack(this, p, at, themes, (name) => png(name, family));
    };
    return [{ dir: at, redrawer, put }];
  };
  const logos = parseLogos(res.vars.get(LOGOS_VAR)?.value);
  const bgs = parseBgs(res.vars.get(BGS_VAR)?.value);
  const drawn = this.artOf(p.dir);
  const art = artJobs(saved, colours, depthLevel(v(DEPTH_VAR)).id, extras, ownTileColours(res), p.ownTiles, p.dirtyFiles.length ? p.ownTiles.saved : this.tileLooks).filter((j) => mine.includes(j.dir) && !drawn.right(j.dir, j.key));
  // Logos and backgrounds are only made with design colors.
  if (!colours) return art;
  const made = mine.flatMap((dir): SavedArtJob[] => {
    if (logos && font && dir === `${MADE_DIR}/${logos.folder}`) return pictures(MADE_DIR, logos.folder, this.redraws.logos, logosKeyOf(logos.folder, font, colours), (name, family) => this.drawLogoPng(name, logos.style, { text: colours.text, accent: colours.accent, accentText: colours.accentText }, family));
    if (bgs && font && dir === `${BGS_DIR}/${bgs.folder}`) return pictures(BGS_DIR, bgs.folder, this.redraws.backgrounds, bgsKeyOf(bgs.folder, font), (name, family) => this.drawBgPng(name, bgs.style, family));
    return [];
  });
  return [...art, ...made];
}

/** Colours for grid tiles: the design colours, else the tiles' own colours on this screen. */
export function tileColours(this: Editor): TileColours {
  const c = this.designColours();
  if (c) return { tile: c.text, accent: c.accent, text: c.text };
  // Otherwise the theme's accent and text colours when it names them (as the starter theme
  // does), else the tiles' colours as written (white once a style has been applied).
  const els = this.currentView?.elements;
  const v = (n: string) => this.res?.vars.get(n)?.value;
  const bg = (n: string) => els?.get(n)?.props.get('backgroundColor')?.value;
  return tileColoursFrom(v('textColor') ?? bg('default'), v('accentColor') ?? bg('selected'), v('textColor'));
}

/** The tile pictures in the theme's folder now; null when it has none there (or they can't be read). */
async function readTiles(p: ThemeProject, dir: string, names: string[]): Promise<Record<string, string> | null> {
  const has = (n: string) => p.assets.some((a) => a.rel.toLowerCase() === `${dir}/${n}`.toLowerCase());
  if (!names.length || !names.every(has)) return null;
  try {
    const read = async (n: string) => {
      const r = await fetch(fileUrl(join(p.dir, `${dir}/${n}`)));
      const text = r.ok ? await r.text() : '';
      if (!text.includes('<svg')) throw new Error('not read');
      return [n, text] as const;
    };
    return Object.fromEntries(await Promise.all(names.map(read)));
  } catch {
    return null;
  }
}

/** Gives the image grid on this screen a tile style: new tile pictures and matching settings. */
export async function applyTileStyle(this: Editor, id: string) {
  const style = TILE_STYLES.find((t) => t.id === id);
  const v = this.currentView;
  if (!style || !v || this.tileStyle === null) return;
  if (!v.elements.has('default') || !v.elements.has('selected')) {
    this.notify('This grid has no tile settings (“default” and “selected”) to style. Grids from Presets have them.', 'error');
    return;
  }
  const by = this.acting;
  const project = this.project;
  if (!project) return;
  const dir = `${TILE_DIR}/${style.id}`;
  const files = tileArt(style, this.tileColours());
  let key = tileKey(this.designColours());
  const own = key === OWN && this.res ? ownTileColours(this.res) : null;
  let look: string | null = null;
  if (own) {
    // Tiles the theme has already: undoing past this puts them back as they are now (#91).
    const { pictures } = project.ownTiles;
    const base = pictures.get(dir)?.get('') ?? (await readTiles(project, dir, Object.keys(files)));
    if (this.project !== project) return;
    if (base) {
      look = Object.entries(files).every(([name, svg]) => base[name] === svg) ? '' : tileColourKey(own);
      const looks = pictures.get(dir) ?? new Map([['', base]]);
      if (look) looks.set(look, files);
      pictures.set(dir, looks);
      if (look) key = `${OWN}:${look}`;
      if (!this.changedArt.has(dir)) noteArt(this, dir);
    }
  }
  // (Nothing draws over them before the step is made.)
  const free = this.holdArt();
  const wrote = await this.writeArt(dir, files).finally(free);
  if (this.project !== project) return;
  const props = tileStyleProps(style);
  const grid = [...v.elements.values()].find((e) => e.type === 'imagegrid')!;
  const updates: Record<string, Record<string, string>> = {};
  for (const [name, p] of Object.entries(props)) {
    const target = name === 'imagegrid' ? grid.name : name;
    if (v.elements.has(target)) updates[target] = p;
  }
  const label = `tile style “${style.label}”`;
  this.as(by, () => {
    const last = this.undoStack.at(-1);
    // (The style that is on already changes nothing: no step for that.)
    const changes = Object.entries(updates).flatMap(([name, p]) => this.propChanges(name, p));
    if (this.gameEditing || changes.some((c) => c.file.src.slice(c.patch.start, c.patch.end) !== c.patch.text)) this.setPropsMany(label, updates);
    if (look !== null) this.tilesDrawn(label, dir, look, last);
  });
  if (wrote) this.artWritten(new Map([[dir, key]]));
  this.notify(wrote ? `Tiles now use “${style.label}”. Ctrl+Z to undo.` : `Tile style “${style.label}” shown in the preview only (files can’t be written here).`);
}

/** Writes a layout preset into its own block at the end of theme.xml (replacing an earlier one). */
export async function applyLayout(this: Editor, preset: LayoutPreset, views: string[], style: Design | null = null, hideOwn = true, keepMine = true): Promise<boolean> {
  if (this.sharedOnly('Layouts') || this.everyConsole('Designs and layouts')) return false;
  if (this.menuGuard()) return false;
  const p = this.project;
  if (!p) return false;
  const before = this.undoStack.at(-1);
  // A system layout can come dressed in a design: its background, colours, fonts and the
  // console name, maker, game count and picture placed to suit the layout.
  if (style && preset.kind === 'system') {
    const same = appliedDesign(p, 'system')?.id === style.id;
    await this.applyDesign(style, { hideOwn, views: ['system'], systemLayout: preset.id, carry: same ? 'layout' : 'design', keepMine });
    return this.undoStack.at(-1) !== before;
  }
  // A game list layout on a design theme: the same design, laid out the new way.
  if (preset.kind === 'game' && (style ?? appliedDesign(p, views[0]))) {
    const d = style ?? appliedDesign(p, views[0])!;
    await this.applyDesign(d, { hideOwn, views, gameLayout: preset.id, carry: appliedDesign(p, views[0])?.id === d.id ? 'layout' : 'design', keepMine });
    return this.undoStack.at(-1) !== before;
  }
  const by = this.acting;
  if (preset.assets) await this.writeArt('_inc/ccs/common', preset.assets);
  const res = this.res;
  if (!res) return false;
  this.as(by, () => this.commit(`layout “${preset.label}”`, layoutChanges(p, res, preset, views, keepMine, this.openedRes)));
  this.selected = null;
  return true;
}

/** Sets the transition RetroBat uses between screens when its Transition Style is Auto. */
export function setThemeTransition(this: Editor, value: string) {
  const entry = this.project?.fileAt('theme.xml');
  const root = entry?.doc.root;
  if (!entry || !root || value === this.themeTransition || this.everyConsole('Screen transitions')) return;
  const patch = value ? patchSetAttr(entry.doc, root, 'defaultTransition', value) : patchRemoveAttr(entry.doc, root, 'defaultTransition');
  if (patch) this.commit('screen transition', [{ file: entry, patch }]);
}

/**
 * Makes one hard-to-read color read well (#62): nudges it towards black or white until it does,
 * in one undo step. Only that color changes (for accent text, the accent itself), in every
 * variable that holds it (a design's and New theme's names alike), with the design's colors
 * worked out from the accent following it; never the background.
 */
export function fixReadable(this: Editor, fix: ReadRole) {
  if (this.sharedOnly('Colors and theme values')) return;
  const r = this.readable;
  const w = r?.warnings.find((x) => x.fix === fix);
  if (!w) return;
  const changes = [...w.fixes, ...w.follow].map((f) => this.varChange(f.name, f.colour)).filter((c): c is Change => !!c);
  if (!changes.length) return;
  this.commit(`readable ${READ_NAMES[fix].toLowerCase()}${this.consoleOnly ? ` for ${this.consoleName}` : ''}`, changes);
  this.notify(fixedMessage(fix, w.ok, w.barToo), w.ok ? undefined : 'error');
}

/**
 * Puts one screen back to its design as it comes, at the theme's colours and depth, keeping its
 * layouts. What you added or changed on that screen goes; other screens aren't touched.
 */
export async function resetScreen(this: Editor, view: string) {
  const p = this.project;
  const d = p ? appliedDesign(p, view) : null;
  if (!p || !d) return;
  const moves = appliedRev(p, view) < layoutRev(view);
  const before = this.undoStack.at(-1);
  await this.applyDesign(d, { views: [view], carry: 'none', systemLayout: view === 'system' ? (appliedSystemLayout(p) ?? undefined) : undefined, gameLayout: appliedGameLayout(p, view) ?? undefined });
  // Refused (one console or game, menu options), and said so already.
  if (this.undoStack.at(-1) === before) return;
  this.notify(`${viewLabel(view)} is back to the ${d.label} design${moves ? ', with its layout’s newer placement' : ''}. Ctrl+Z to undo.`);
}

/** Carries on with something started for every console, also when one console was picked meanwhile. */
function forEveryConsole<T>(ed: Editor, run: () => T): T {
  const keep = ed.consoleOnly;
  ed.consoleOnly = false;
  try {
    return run();
  } finally {
    ed.consoleOnly = keep;
  }
}

/** A random design with random layouts that go together (Surprise me). */
/** One of `list` at random (null when empty). */
const any = <T>(list: T[]): T | null => (list.length ? list[Math.floor(Math.random() * list.length)] : null);

/**
 * Surprise me (#74): a random design (from the style picked) with random layouts, and a moving
 * background, menu song, scroll sound and motion feel that match it (the #63 moods). Your colors,
 * layouts or sounds stay when asked. One undo step; pressing again takes over from a press still
 * making its video.
 */
export async function surprise(this: Editor, opts: { hideOwn?: boolean; keepMine?: boolean; group?: string; movingBg?: boolean; keepColours?: boolean; keepLayouts?: boolean; keepSounds?: boolean } = {}) {
  const p = this.project;
  if (!p) return;
  const job = ++this.surpriseJob;
  const pool = DESIGNS.filter((d) => !opts.group || opts.group === 'all' || d.group === opts.group);
  const base = any(pool);
  if (!base || this.sharedOnly('Designs') || this.everyConsole('Designs and layouts') || this.menuGuard()) return;
  // The copy comes first (#78): edits made while it is being made stay steps of their own, and a
  // design picked meanwhile wins.
  const pick = ++this.designJob;
  if (!(await this.beforeDesign('Before Surprise me')) || job !== this.surpriseJob || pick !== this.designJob || this.project !== p) return;
  const colours = this.designColours();
  const d = opts.keepColours && colours ? recoloured(base, colours) : base;
  const ownSys = opts.keepLayouts ? appliedSystemLayout(p) : null;
  const ownGame = opts.keepLayouts ? appliedGameLayout(p, 'detailed') : null;
  const sys = SYSTEM_LAYOUTS.find((l) => l.id === ownSys) ?? any(SYSTEM_LAYOUTS)!;
  const game = GAME_LAYOUTS.find((l) => l.id === ownGame) ?? any(GAME_LAYOUTS.filter((l) => !l.flipOf || Math.random() < 0.3))!;
  const s = suggestionsFor(base);
  const own = designMoving(base)?.id;
  // The design's own moving background about half the time, else another good match.
  const moving = opts.movingBg === false ? undefined : own && Math.random() < 0.5 ? own : (any(s.moving.filter((id) => id !== own).slice(0, 8)) ?? own ?? null);
  const mark = this.undoStack.at(-1);
  const applying = this.applyDesign(d, { hideOwn: opts.hideOwn ?? true, systemLayout: sys.id, gameLayout: game.id, movingId: moving, movingBg: opts.movingBg, keepAs: null, keepMine: opts.keepMine });
  const mine = this.designJob;
  await applying;
  const stale = () => job !== this.surpriseJob || mine !== this.designJob || this.project !== p;
  if (stale() || this.undoStack.at(-1) === mark) return;
  const extras: string[] = [];
  const scene = this.movingBg();
  if (scene && moving === scene) extras.push(`${MOVING_BGS.find((b) => b.id === scene)!.label} moving`);
  if (!opts.keepSounds) {
    const songId = any(s.songs.slice(0, 2));
    const song = MUSIC.find((m) => m.id === songId);
    if (song && this.themeMusic()?.preset !== song.id) await this.coverStep(() => forEveryConsole(this, () => this.setMusic({ preset: song.id })));
    if (stale()) return;
    if (song && this.themeMusic()?.preset === song.id) extras.push(song.label);
    const soundId = any(s.sounds.slice(0, 3));
    const sound = SCROLL_SOUNDS.find((m) => m.id === soundId);
    if (sound && this.themeScrollSound()?.preset !== sound.id) await this.coverStep(() => forEveryConsole(this, () => this.setScrollSound({ preset: sound.id })));
    if (sound && this.themeScrollSound()?.preset === sound.id) extras.push(sound.label);
  }
  if (stale()) return;
  if (this.motionFeel !== s.motion) await this.coverStep(() => forEveryConsole(this, () => this.setMotionFeel(s.motion)));
  this.joinSince(mark, `surprise “${d.label}”`);
  const layouts = opts.keepLayouts && ownSys && ownGame ? 'your layouts' : `${sys.label} and ${game.label}`;
  const more = extras.length ? `, ${extras.length === 1 ? extras[0] : `${extras.slice(0, -1).join(', ')} and ${extras[extras.length - 1]}`}` : '';
  this.notify(`Surprise: ${d.label} with ${layouts}${more}. Press again for another, or Ctrl+Z to undo.`);
}

/** Said after new colours for every console, when the preview console keeps some of its own. */
export function ownColoursNote(this: Editor): string {
  return !this.consoleOnly && this.consoleValues.some((v) => v.kind === 'var') ? ` ${this.consoleName} has its own colors, so those stay on ${this.consoleName}.` : '';
}

export function applyPalette(this: Editor, palette: Palette): number {
  const res = this.res;
  if (!res || this.sharedOnly('Color palettes')) return 0;
  // Themes made from a design draw with the design colours (designAccent...), so those change
  // too; their artwork follows by itself (syncDesignArt).
  return this.applyColours({ ...palette.colors, ...(res.vars.has('designAccent') ? paletteDesignVars(palette) : {}) }, `palette “${palette.label}”`);
}

/** Sets each of these theme colors (by variable) that this theme has. One undo step; returns how many were set. */
export function applyColours(this: Editor, wanted: Record<string, string>, label: string): number {
  const res = this.res;
  if (!res || this.sharedOnly('Colors')) return 0;
  const colours = { ...wanted };
  // Only this console on a design theme: its accent goes in with its text shade (#66).
  const base = res.vars.has('designAccent') && this.project ? accentBase(res) : null;
  const consoleAccent = this.consoleOnly && base ? accentInput(colours.designAccent ?? '') : null;
  if (consoleAccent) {
    delete colours.designAccent;
    delete colours.designAccentText;
  }
  const changes = Object.entries(colours)
    .filter(([name]) => res.vars.has(name))
    .map(([name, value]) => this.varChange(name, value))
    .filter((c): c is Change => !!c);
  if (consoleAccent && base) changes.push(...consoleAccentChanges(this.project!, this.consoleTheme, consoleAccent, base));
  // Each console's own accent keeps a readable text shade on the new backgrounds (#66).
  else if (base && !this.consoleOnly) changes.push(...consoleAccentTextChanges(this.project!, base, this.sharedColoursNow(colours)));
  if (changes.length) this.commit(`${label}${this.consoleOnly ? ` for ${this.consoleName}` : ''}`, changes);
  return changes.length;
}

/** The moving background video the theme uses (theme-relative, ./...), if its file is there. */
export function movingBgPath(this: Editor): string | null {
  const p = this.project;
  const file = (this.themeRes ?? this.res)?.vars.get(MOVING_VAR)?.value.trim();
  if (!p || !file || file === 'none') return null;
  const rel = `${MOVING_DIR}/${file}`;
  return p.assets.some((a) => a.rel.toLowerCase() === rel.toLowerCase()) ? `./${rel}` : null;
}

/** The moving background the theme names, also when its video is missing from the folder. */
/** @internal */
export function movingBgNamed(this: Editor): string | null {
  const file = (this.themeRes ?? this.res)?.vars.get(MOVING_VAR)?.value.trim();
  return file && file !== 'none' ? `./${MOVING_DIR}/${file}` : null;
}

/** Which moving background the theme has (an id in MOVING_BGS), or null. */
export function movingBg(this: Editor): string | null {
  void this.rev;
  const path = this.movingBgPath();
  return path ? movingIdOf(basename(path)) : null;
}

/**
 * The theme's own full-screen pictures that RetroBat draws over the moving background, so it
 * can't be seen, by screen. Design parts and pictures of the game (paths with {...}) don't count.
 */
export function movingBgCovers(this: Editor): { view: string; names: string[] }[] {
  void this.rev;
  const p = this.project;
  const res = this.themeRes ?? this.res;
  if (!p || !res || !this.movingBgPath()) return [];
  const out: { view: string; names: string[] }[] = [];
  for (const view of ['system', ...GAME_VIEWS].filter((v) => appliedDesign(p, v))) {
    const v = res.views.get(view);
    if (!v) continue;
    const names = [...v.elements.values()]
      .filter((e) => (e.type === 'image' || e.type === 'video') && !e.name.startsWith('ccs_') && !e.name.startsWith('staticBackground') && !e.name.startsWith('md_') && e.name !== PICTURE_BG_NAME && isVisible(e) && zOf(e) > MOVING_Z && !(e.props.get('path')?.value ?? '').includes('{') && fillsScreen(e))
      .map((e) => e.name);
    if (names.length) out.push({ view, names });
  }
  return out;
}

/** The names of the pictures covering the moving background, in words ("Image2, Picture and 3 more"). */
export function movingBgCoverText(this: Editor): string {
  const names = [...new Set(this.movingBgCovers().flatMap((c) => c.names))].map((n) => elementLabel(n));
  if (names.length <= 3) return names.join(names.length === 2 ? ' and ' : ', ').replace(/, ([^,]*)$/, ' and $1');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** Hides (in RetroBat too) the pictures covering the moving background, on every screen. One undo step. */
export function hideMovingBgCovers(this: Editor) {
  const covers = this.movingBgCovers();
  if (!covers.length || this.everyConsole('Moving backgrounds')) return;
  const count = new Set(covers.flatMap((c) => c.names)).size;
  const keep = { view: this.view, file: this.screenFile, consoleOnly: this.consoleOnly, gameOnly: this.gameOnly, selected: this.selected, selection: this.selection };
  this.consoleOnly = false;
  // The moving background is every game's, so what covers it goes for every game too (#95).
  this.gameOnly = false;
  this.group(`hide ${count === 1 ? 'a picture' : `${count} pictures`} covering the moving background`, () => {
    if (this.screenFile !== 'theme.xml') this.screenFile = 'theme.xml';
    for (const { view, names } of covers) {
      this.view = view;
      for (const n of names) this.setProp(n, 'visible', 'false', { literal: true });
    }
  });
  if (keep.file !== this.screenFile) this.screenFile = keep.file;
  this.view = keep.view;
  this.consoleOnly = keep.consoleOnly;
  this.gameOnly = keep.gameOnly;
  this.selection = keep.selection;
  this.selected = keep.selected;
  this.notify(`Hid ${count === 1 ? 'the picture' : `${count} pictures`} covering the moving background, so it shows in RetroBat now. Ctrl+Z brings them back.`);
}

/** The theme path of a scene's video in these colours if it's already in the theme, else null. */
export function movingFileThere(this: Editor, id: string, colours: Palette6): string | null {
  const p = this.project;
  const rel = `${MOVING_DIR}/${movingFileName(id, colours)}`;
  return p?.assets.some((a) => a.rel.toLowerCase() === rel.toLowerCase()) ? `./${rel}` : null;
}

/**
 * Makes a scene's video in these colours (a few seconds), unless the theme has it already; its
 * theme path. Null when it was cancelled by a newer one (another design or scene picked), when
 * this PC can't make videos, or it failed (said in a note). Only the newest one is kept.
 */
export async function makeMovingFile(this: Editor, id: string, colours: Palette6, cantMake = 'This PC can’t make videos here, so moving backgrounds aren’t available.'): Promise<string | null> {
  const p = this.project;
  const bg = MOVING_BGS.find((m) => m.id === id);
  if (!p || !bg) return null;
  const job = ++this.movingJob;
  const there = this.movingFileThere(id, colours);
  if (there) return there;
  if (!canMakeVideos()) {
    this.notify(cantMake, 'error');
    return null;
  }
  const rel = `${MOVING_DIR}/${movingFileName(id, colours)}`;
  const stale = () => job !== this.movingJob || this.project !== p;
  try {
    await this.ensureBackup();
    const bytes = await makeMovingBg(id, colours, (f) => !stale() && this.notify(`Making “${bg.label}”… ${Math.round(f * 100)}%`, 'info', 600000), stale);
    if (stale()) return null;
    await api.writeBinary(join(p.dir, rel), toBase64(bytes));
  } catch (e) {
    if (e instanceof MovingCancelled || stale()) return null;
    this.notify(`Couldn’t make the moving background: ${e}`, 'error');
    return null;
  }
  if (stale()) return null;
  if (!p.assets.some((a) => a.rel.toLowerCase() === rel.toLowerCase())) p.setAssets([...p.assets, { rel, kind: 'video', size: 0 }]);
  return `./${rel}`;
}

/**
 * Gives every screen of a design theme a moving background, made now in the theme's colours
 * (a few seconds), or takes it away. One undo step.
 */
export async function setMovingBg(this: Editor, id: string | null) {
  if (this.sharedOnly('Moving backgrounds') || this.everyConsole('Moving backgrounds')) return;
  const p = this.project;
  const colours = this.designColours();
  if (!p || this.depth === null || !colours || !['system', ...GAME_VIEWS].some((v) => appliedDesign(p, v))) return void this.notify('Moving backgrounds work on themes made from a design (New theme, or a design in Presets).', 'error');
  if (this.menuGuard()) return;
  const bg = id ? MOVING_BGS.find((m) => m.id === id) : null;
  if (id && !bg) return;
  const by = this.acting;
  let path: string | null = null;
  if (bg) {
    path = await this.makeMovingFile(bg.id, colours);
    if (!path || this.project !== p) return;
  } else this.movingJob++;
  const v = this.designVarChange(MOVING_VAR, path ? basename(path) : 'none');
  const wrote = await this.as(by, () => this.redesignAll(bg ? `moving background “${bg.label}”` : 'no moving background', { movingBg: path }, v ? [v] : []));
  if (wrote === null) return;
  if (bg && this.movingBgCovers().length) {
    this.notify(`Moving background “${bg.label}” is on, but ${this.movingBgCoverText()} cover${this.movingBgCovers().flatMap((c) => c.names).length === 1 ? 's' : ''} it, so RetroBat won't show it.`, 'info', 15000, { label: 'Hide them', run: () => this.hideMovingBgCovers() });
    return;
  }
  this.notify(bg ? `Moving background “${bg.label}” on every screen. RetroBat plays it; the preview here shows it too. Ctrl+Z to undo.` : 'The moving background is gone; the still one shows again.');
}

/**
 * After a design is applied (`entry`, its undo step), makes its moving background and adds it,
 * as part of that same undo step when nothing else was done meanwhile. Nothing is added if the
 * design was undone, or another design or scene was picked before the video was ready.
 */
export async function addDesignMoving(this: Editor, design: Design, id: string, entry: HistoryEntry | undefined) {
  const p = this.project;
  const colours = this.designColours();
  const bg = MOVING_BGS.find((m) => m.id === id);
  if (!p || !colours || !bg || !entry) return;
  const by = this.acting;
  const path = await this.makeMovingFile(id, colours, `Design “${design.label}” applied. This PC can’t make videos here, so it comes without its moving background (${bg.label}).`);
  if (!path || this.project !== p || !this.undoStack.includes(entry)) return;
  const v = this.designVarChange(MOVING_VAR, basename(path));
  const before = this.undoStack.at(-1);
  const wrote = await this.as(by, () => this.coverStep(() => this.redesignAll(`moving background “${bg.label}”`, { movingBg: path }, v ? [v] : [])));
  if (wrote === null || this.undoStack.at(-1) === before) return;
  // One Ctrl+Z takes the design and its moving background away together.
  if (this.undoStack.at(-2) === entry) this.joinLast(entry.label);
  if (this.movingBgCovers().length) {
    this.notify(`Design “${design.label}” applied with its moving background, ${bg.label}, but ${this.movingBgCoverText()} cover it, so RetroBat won't show it.`, 'info', 15000, { label: 'Hide them', run: () => this.hideMovingBgCovers() });
    return;
  }
  this.notify(`Design “${design.label}” applied with its moving background, ${bg.label}. Ctrl+Z to undo.`);
}

/**
 * Uses the suggestions that go well with the design (#63): a moving background, a menu song, a
 * scroll sound and a motion feel, skipping any already in use. One undo step.
 */
export async function useSuggestions(this: Editor, s: { moving?: string | null; song?: string | null; sound?: string | null; motion?: keyof typeof MOTION_FEELS | null }) {
  const p = this.project;
  if (!p || this.everyConsole('Suggestions')) return;
  const mark = this.undoStack.at(-1);
  const added: string[] = [];
  const scene = MOVING_BGS.find((b) => b.id === s.moving);
  if (scene && this.movingBg() !== scene.id) {
    await this.setMovingBg(scene.id);
    if (this.movingBg() === scene.id) added.push(scene.label);
  }
  const song = MUSIC.find((m) => m.id === s.song);
  if (song && this.project === p && this.themeMusic()?.preset !== song.id && (await forEveryConsole(this, () => this.setMusic({ preset: song.id })))) added.push(song.label);
  const sound = SCROLL_SOUNDS.find((m) => m.id === s.sound);
  if (sound && this.project === p && this.themeScrollSound()?.preset !== sound.id && (await forEveryConsole(this, () => this.setScrollSound({ preset: sound.id })))) added.push(sound.label);
  if (s.motion && this.project === p && this.motionFeel !== s.motion) {
    forEveryConsole(this, () => this.setMotionFeel(s.motion!));
    if (this.motionFeel === s.motion) added.push(`${MOTION_FEELS[s.motion].label} motion`);
  }
  if (this.project !== p) return;
  if (!added.length) return void this.notify('Everything suggested is in use already.');
  this.joinSince(mark, 'suggestions');
  const list = added.length === 1 ? added[0] : `${added.slice(0, -1).join(', ')} and ${added[added.length - 1]}`;
  this.notify(`Added ${list}. Ctrl+Z to undo.`, 'info', 6000, this.themeMusic() && !this.retrobatMusicOn() ? { label: 'Turn music on in RetroBat', run: () => void this.enableRetrobatMusic() } : undefined);
}

/** The theme's design extras (#76, #77): its font pair and game badges. */
export function designExtras(this: Editor): DesignExtras {
  return parseExtras((this.themeRes ?? this.res)?.vars.get(EXTRAS_VAR)?.value);
}

/** Changes the design extras and draws every design screen again with them. One undo step. */
/** Whether the design extras can change here (says why not). */
function extrasAllowed(this: Editor, what: string): boolean {
  if (this.sharedOnly(what) || this.everyConsole(what)) return false;
  const p = this.project;
  if (!p || this.depth === null || !['system', ...GAME_VIEWS].some((v) => appliedDesign(p, v))) {
    this.notify(`${what} work on themes made from a design (New theme, or a design in Presets).`, 'error');
    return false;
  }
  return !this.menuGuard();
}

async function changeExtras(this: Editor, next: DesignExtras, label: string, what: string, refont = false): Promise<boolean | null> {
  if (!extrasAllowed.call(this, what)) return null;
  const v = extrasValue(next) === extrasValue(this.designExtras()) ? null : this.designVarChange(EXTRAS_VAR, extrasValue(next) || 'none');
  return this.redesignAll(label, { extras: next, refont }, v ? [v] : []);
}

/**
 * Puts a font pair (an id in FONT_PAIRS) on every text of every design screen, or the design's own
 * fonts back (null). Fonts you gave parts yourself give way: you picked these for the theme (#93).
 */
export async function setFontPair(this: Editor, id: string | null) {
  const pair = FONT_PAIRS.find((x) => x.id === id) ?? null;
  if (id && !pair) return;
  if (!extrasAllowed.call(this, 'Font pairs')) return;
  const by = this.acting;
  if (pair) {
    const got = [await this.ensureFont(pair.heading), await this.ensureFont(pair.body)];
    if (got.some((g) => !g)) return void this.notify('Couldn’t get the fonts into the theme. They download the first time, so check the internet connection (and that the theme folder can be written).', 'error');
  }
  const wrote = await this.as(by, () => changeExtras.call(this, { ...this.designExtras(), fonts: pair?.id }, pair ? `fonts “${pair.label}”` : 'the design’s own fonts', 'Font pairs', true));
  if (wrote === null) return;
  const name = (f: string) => catalogFont(f)?.label ?? f;
  const preview = wrote ? '' : ' (Preview only: files can’t be written here.)';
  this.notify(pair ? `Fonts “${pair.label}”: headings in ${name(pair.heading)}, text in ${name(pair.body)}.${preview} Ctrl+Z to undo.` : `The design’s own fonts are back.${preview} Ctrl+Z to undo.`);
}

/** Puts game badges in a style on every design game screen, or the text versions back (null). */
export async function setBadges(this: Editor, style: BadgeStyle | null) {
  const b = BADGE_STYLES.find((x) => x.id === style) ?? null;
  if (style && !b) return;
  if ((this.designExtras().badges ?? null) === style) return;
  const wrote = await changeExtras.call(this, { ...this.designExtras(), badges: b?.id }, b ? `game badges “${b.label}”` : 'text game badges', 'Game badges');
  if (wrote === null) return;
  const preview = wrote ? '' : ' (Preview only: files can’t be written here.)';
  this.notify(b ? `Game badges “${b.label}”: icons for favorite, players and rating.${preview} Ctrl+Z to undo.` : `Game badges are text again.${preview} Ctrl+Z to undo.`);
}

// ---- an accent for each console (#66) ----

/** A console's row in "Accent per console": its own accent (RRGGBB), or null for the theme's. */
export interface ConsoleAccentRow {
  system: SystemInfo;
  accent: string | null;
  /** The theme's own accent (RRGGBB), shown when the console has none. */
  theme: string;
  /** Its accent makes the highlighted game's text hard to read. */
  faint: boolean;
}

/** The consoles you have games for (or every console in RetroBat's list), with their accents. */
export function consoleAccentRows(this: Editor, all = false): ConsoleAccentRow[] {
  void this.rev;
  const res = this.themeRes ?? this.res;
  const b = res ? accentBase(res) : null;
  if (!res || !b || !this.project) return [];
  const own = consoleAccents(this.project!);
  const mine = new Set(this.gameSystems);
  const systems = all ? this.systems : this.systems.filter((s) => mine.has(s.name));
  return systems.map((system) => {
    const accent = own.get(system.theme || system.name) ?? null;
    return { system, accent, theme: b.accent, faint: !!accent && !accentReadable(accent, b) };
  });
}

/** Gives one console its own accent, or the theme's back (null). One undo step. */
export function setConsoleAccent(this: Editor, system: SystemInfo, input: string | null) {
  if (this.sharedOnly('Colors')) return;
  const res = this.themeRes ?? this.res;
  const b = res ? accentBase(res) : null;
  if (!res || !b || !this.project) return;
  const theme = system.theme || system.name;
  const name = system.fullName || theme;
  const accent = input === null ? null : accentInput(input);
  if (input !== null && !accent) return void this.notify(`“${input}” isn't a color. Use six hex digits, like 2E86DE.`, 'error');
  const had = consoleAccents(this.project).get(theme) ?? null;
  // The colour it shows already (the theme's, or its own): nothing to change.
  if (accent && accent === (had ?? b.accent)) return;
  const changes = consoleAccentChanges(this.project, theme, accent, b);
  if (!changes.length) return;
  const label = accent ? `accent for ${name}` : `theme accent for ${name}`;
  const before = this.undoStack.at(-1);
  this.commit(label, changes, accent ? `console-accent@${theme}` : undefined);
  // Dragging the picker: the first move adds the console's lines, the next ones edit them. One step.
  const last = this.undoStack.at(-1);
  if (accent && before && last !== before && before.label === label && Date.now() - before.time < 1200 && this.undoStack.at(-2) === before) this.joinLast(label);
  this.notify(accent ? `Accent for ${name} set. Ctrl+Z to undo.` : `${name} uses the theme's accent again. Ctrl+Z to undo.`);
}

/** Total of consoles with their own accent (also ones the list doesn't show). */
export function consoleAccentCount(this: Editor): number {
  void this.rev;
  return this.project ? consoleAccents(this.project).size : 0;
}

/**
 * A block's shared colours after `colours` (new values by variable) are written: only the block
 * whose shared definitions they go to (the one shown, a colour set's when it has one).
 */
export function sharedColoursNow(this: Editor, colours: Record<string, string>): (file: ThemeFile) => Partial<AccentBase> | undefined {
  const res = this.themeRes ?? this.res;
  const fileOf = (n: string) => (res ? (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n))?.file : undefined);
  const byFile = new Map<ThemeFile, Partial<AccentBase>>();
  const put = (n: string, key: keyof AccentBase, v: string) => {
    const f = fileOf(n);
    if (!f) return;
    byFile.set(f, { ...(byFile.get(f) ?? {}), [key]: v });
  };
  const six = (v: string | undefined) => (v && /^[0-9a-fA-F]{6}/.test(v.trim()) ? v.trim().slice(0, 6).toUpperCase() : undefined);
  for (const [n, key] of [['designBackground', 'bg'], ['designBackground2', 'bg2'], ['designSelectedText', 'selectedText'], ['designAccent', 'accent']] as const) {
    const v = six(colours[n]);
    if (v) put(n, key, v);
  }
  if (colours.designPanel?.trim()) put('designPanel', 'panel', colours.designPanel.trim());
  return (file) => byFile.get(file);
}

/** Makes a console's accent readable under the highlighted game's text (#62's nudge). */
export function fixConsoleAccent(this: Editor, system: SystemInfo) {
  const res = this.themeRes ?? this.res;
  const b = res ? accentBase(res) : null;
  const now = res && this.project ? consoleAccents(this.project).get(system.theme || system.name) : undefined;
  if (b && now) this.setConsoleAccent(system, readableAccent(now, b));
}

/** Gives each of these consoles a colour of its own, spread round the colour wheel. One undo step. */
export function suggestConsoleAccents(this: Editor, systems: SystemInfo[]) {
  if (this.sharedOnly('Colors')) return;
  const res = this.themeRes ?? this.res;
  const b = res ? accentBase(res) : null;
  if (!res || !b || !systems.length) return;
  const picks = suggestAccents(systems.map((s) => s.theme || s.name), b);
  const changes = [...picks].flatMap(([theme, c]) => consoleAccentChanges(this.project!, theme, c, b));
  if (!changes.length) return;
  this.commit(`accents for ${systems.length} consoles`, changes);
  this.notify(`Gave ${systems.length} console${systems.length === 1 ? '' : 's'} their own accent. Ctrl+Z to undo.`);
}

/** Every console back on the theme's accent. One undo step. */
export function resetConsoleAccents(this: Editor) {
  if (this.sharedOnly('Colors')) return;
  const res = this.themeRes ?? this.res;
  const b = res ? accentBase(res) : null;
  if (!res || !b) return;
  const themes = [...consoleAccents(this.project!).keys()];
  const changes = themes.flatMap((t) => consoleAccentChanges(this.project!, t, null, b));
  if (!changes.length) return;
  this.commit('theme accent for every console', changes);
  this.notify(`Every console uses the theme's accent again. Ctrl+Z to undo.`);
}
