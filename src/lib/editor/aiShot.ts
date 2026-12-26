// Pictures of the preview for the AI connector (#86). The screen asked for is drawn a second time,
// off the page (PreviewShot.svelte), and made into a JPEG. The user's own preview, screen, console,
// selection, History and files are never touched, unlike makePreviewImage (saving.ts), which makes
// the theme's preview.png from the preview itself. Nothing here waits for the window to draw, so a
// picture can also be made while the app is minimized.

import { flushSync, mount, unmount } from 'svelte';
import type { Editor } from '../editor.svelte';
import { join } from '../path';
import { prefs } from '../prefs.svelte';
import { previewLoading, themeFontCss } from '../preview.svelte';
import { behindPartsFor, carouselFor, clockFor, drawnParts, exprEnvFor, overlayPartsFor, type CarouselInfo } from '../previewScene';
import { blobBase64 } from '../raster';
import { screenSize, type Environment } from '../theme/context';
import type { ExprEnv } from '../theme/expr';
import { firstWithArt, type GameInfo } from '../theme/games';
import { withOnlineArt } from '../theme/libretro';
import type { ThemeProject } from '../theme/project';
import { isGameListView, resolveTheme, type Resolution, type ResolvedElement } from '../theme/resolver';
import { splashScene, type SplashScene } from '../theme/splash';
import type { SystemInfo } from '../theme/systems';
import { blankPng, copyable, loadPictureFonts, usedFamilies } from './saving';

export interface Shot {
  /** The picture as base64 (no data: prefix). */
  data: string;
  mime: string;
  width: number;
  height: number;
  /** What the picture doesn't show, or shows differently, in plain sentences. */
  notes: string[];
}

export interface ShotOptions {
  /** A screen's id or view name (ed.screens). */
  view: string;
  /** A console's name; the one now shown when left out. */
  system?: string;
  /** The longest side in pixels, at most 1280. */
  width?: number;
}

/** Everything PreviewShot.svelte draws, worked out for one moment. */
export interface ShotScene {
  project: ThemeProject;
  res: Resolution;
  env: Environment;
  view: string;
  width: number;
  height: number;
  carousel: CarouselInfo;
  exprEnv: ExprEnv;
  splash: SplashScene | null;
  drawn: ResolvedElement[];
  overlay: ResolvedElement[];
  clock: { el: ResolvedElement } | null;
  behindView: string | null;
  behind: ResolvedElement[];
}

/** A problem already said in a plain sentence. */
class ShotError extends Error {}

/** The longest side of a picture. */
const MAX_SIDE = 1280;
/** The largest file: one AI app stops at 150,000 characters, and base64 makes a file a third longer. */
export const MAX_BYTES = 100_000;
/** The longest a picture may take in all, and the longest it waits for fonts and pictures to load. */
const TOTAL_MS = 15_000;
const LOAD_MS = 4000;
/** The largest file put into a picture by inlineRest. */
const MAX_INLINE = 12_000_000;

// ---- the parts without a page (tested in aiShot.test.ts) -----------------------------------

type Tab = { id: string; view: string; file: string };

/** The screen meant by an id or a view name. */
export function findScreen(screens: Tab[], wanted: string): Tab {
  const w = wanted.trim().toLowerCase();
  const tab = screens.find((s) => s.id.toLowerCase() === w) ?? screens.find((s) => s.view.toLowerCase() === w);
  if (!tab) throw new ShotError(`This theme has no screen called "${wanted}". Its screens are: ${screens.map((s) => s.id).join(', ')}.`);
  return tab;
}

/** The console meant by a name; the one now shown when none is given. */
export function findSystem(systems: SystemInfo[], current: SystemInfo, wanted: string | undefined): SystemInfo {
  const w = wanted?.trim().toLowerCase();
  if (!w || w === current.name.toLowerCase()) return current;
  const sys = systems.find((s) => s.name.toLowerCase() === w) ?? systems.find((s) => s.theme.toLowerCase() === w);
  if (!sys) throw new ShotError(`There is no console called "${wanted}". Use a console id such as ${systems.slice(0, 3).map((s) => s.name).join(', ')}.`);
  return sys;
}

/** The picture's size: the screen's shape, with its longest side at most `side` (320 to 1280). */
export function shotSize(screen: { width: number; height: number }, side = MAX_SIDE): { width: number; height: number } {
  const most = Math.min(MAX_SIDE, Math.max(320, Math.round(side) || MAX_SIDE));
  const s = Math.min(1, most / Math.max(screen.width, screen.height));
  return { width: Math.round(screen.width * s), height: Math.round(screen.height * s) };
}

/**
 * What to try, best first, until the file is small enough: lower quality down to where small text
 * gets hard to read, then a smaller picture.
 */
export function shotTries(size: { width: number; height: number }): { width: number; height: number; quality: number }[] {
  const at = (s: number, quality: number) => ({ width: Math.round(size.width * s), height: Math.round(size.height * s), quality });
  return [at(1, 0.82), at(1, 0.7), at(1, 0.6), at(1, 0.5), at(0.8, 0.5), at(0.65, 0.45), at(0.5, 0.4)];
}

/**
 * Puts back the texts' real sizes: html-to-image rounds them down, so lines could wrap in other
 * places than in the preview. Each element carries its size in data-px; its style has it on its own
 * or as the first size in `font`.
 */
export function realFontSizes(svg: string): string {
  return svg.replace(/<[a-z][^<>]*\sdata-px="([\d.]+)"[^<>]*>/gi, (tag, px: string) => tag.replace(/((?:"|;\s*)font(?:-size)?:\s*[^;"&]*?)[\d.]+px/, `$1${px}px`));
}

/**
 * Lets text that doesn't fit end in "..." again: the browser reports its box as another kind than
 * the one it was given, and the copy only gets what is reported.
 */
export function cutText(svg: string): string {
  return svg.replace(/<[a-z][^<>]*-webkit-line-clamp:\s*\d[^<>]*>/gi, (tag) => tag.replace(/((?:"|;\s*)display:\s*)[a-z-]+/, '$1-webkit-box'));
}

/** Any picture address that isn't in the SVG yet (data:) and isn't a part of the page (#). */
const REST = /url\(&quot;((?!data:|#)[^"<>]*?)&quot;\)/g;

/**
 * Puts the pictures html-to-image leaves out (border-image and mask-box-image: panels and tiles)
 * into the SVG, which can't load anything itself. One that can't be read stays out.
 */
export async function inlineRest(svg: string, read: (url: string) => Promise<string | null>): Promise<string> {
  const found = new Map<string, string | null>();
  for (const m of svg.matchAll(REST)) found.set(m[1], null);
  await Promise.all([...found.keys()].map(async (u) => found.set(u, await read(u.replace(/&amp;/g, '&')).catch(() => null))));
  return svg.replace(REST, (all, u: string) => (found.get(u) ? `url(&quot;${found.get(u)}&quot;)` : all));
}

const names = (list: string[]) => (list.length > 4 ? `${list.slice(0, 4).join(', ')} and ${list.length - 4} more` : list.join(', '));

/** What to tell the AI about a scene's picture, apart from loading trouble. */
export function sceneNotes(s: Pick<ShotScene, 'drawn' | 'overlay' | 'behindView'>, o: { games: boolean; sample: boolean; hidden: string[] }): string[] {
  const notes: string[] = [];
  const all = [...s.drawn, ...s.overlay];
  if (o.games && o.sample) notes.push('Sample game details are shown, not the games of the user.');
  if (all.some((e) => e.type === 'video')) notes.push('Videos show their first frame.');
  // Effects on what's behind them, which a picture can't hold (scanlines and dark edges it can).
  const effect = all.filter((e) => e.type === 'screenshader' && /grayscale|negative|blur|pixelate|crt/i.test(e.props.get('path')?.value ?? ''));
  if (effect.length) notes.push(`The screen effect (${names(effect.map((e) => e.name))}) is missing or only partly shown.`);
  if (s.behindView) notes.push('The faded screen behind is only there to judge the overlay against.');
  if (o.hidden.length) notes.push(`Hidden only in the user's preview, but drawn by RetroBat and shown here: ${names(o.hidden)}.`);
  return notes;
}

// ---- the scene -----------------------------------------------------------------------------

/**
 * The data a screen is drawn with. The console now shown uses the game now shown; another console
 * shows the game the preview would start on there. Reads that console's games if need be, which
 * the user doesn't see.
 */
async function envFor(ed: Editor, system: SystemInfo): Promise<Environment> {
  const settings = () => ({ ...ed.settings, subsets: { ...ed.settings.subsets }, system });
  if (system.name === ed.settings.system.name) return { ...ed.env, settings: settings() };
  let games: GameInfo[] = [];
  if (prefs.v.realArtwork) {
    await within(ed.loadGamesFor(system.name), LOAD_MS);
    const list = ed.games[system.name] ?? [];
    games = prefs.v.onlineArt ? withOnlineArt(system.name, list) : list;
  }
  const some = games.length > 0;
  return { ...ed.env, settings: settings(), game: some ? games[firstWithArt(ed.games[system.name] ?? [])] : undefined, games: some ? games : undefined, gameNames: some ? games.map((g) => g.name) : undefined };
}

/** What the preview would draw for a screen and console, without going there. */
function sceneFor(ed: Editor, project: ThemeProject, tab: Tab, env: Environment): ShotScene {
  const { view, file } = tab;
  const { system } = env.settings;
  const res = resolveTheme(project, env, file);
  const carousel = carouselFor(res, project, env, system, ed.previewSystems, ed.gameSystems);
  const exprEnv = exprEnvFor(res, project, env, carousel, system, view);
  const splash = file !== 'theme.xml' && project.entry ? splashScene(res.views.get(view), project.entry, join(ed.root?.resourcesDir ?? '', 'splash.svg')) : null;
  const drawClock = ed.root?.es?.drawClock;
  // A game list behind the Screen overlay, as the preview starts with.
  const behindView = view === 'screen' && file === 'theme.xml' ? (['detailed', 'video', 'basic'].find((n) => (res.views.get(n)?.elements.size ?? 0) > 0) ?? null) : null;
  return {
    project,
    res,
    env,
    view,
    ...screenSize(env.settings),
    carousel,
    exprEnv,
    splash,
    // Parts hidden with the eye in Layers are drawn: RetroBat draws them.
    drawn: drawnParts({ res, project, env, view, splash, exprEnv, hidden: {} }),
    overlay: overlayPartsFor(res, view, file, drawClock),
    clock: clockFor(res, view, file, drawClock),
    behindView,
    behind: behindPartsFor(res, project, env, behindView),
  };
}

// ---- waiting -------------------------------------------------------------------------------

/** Waits for something at most `ms`; false when it took longer. Never fails. */
async function within(p: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((r) => (timer = setTimeout(() => r(false), Math.max(0, ms))));
  try {
    return await Promise.race([p.then(() => true, () => true), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Making a picture holds the app up for a moment, so it waits while the user drags something. */
async function letGo(ed: Editor, ms = 3000) {
  for (const end = Date.now() + ms; (ed.dragging || ed.pointerDown) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 100));
}

const loaded = (i: HTMLImageElement) =>
  new Promise<void>((ok) => {
    i.addEventListener('load', () => ok(), { once: true });
    i.addEventListener('error', () => ok(), { once: true });
  });

/** Waits until a scene has its fonts, pictures and video stills. False when some took too long. */
async function sceneReady(node: HTMLElement, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  for (;;) {
    // What has loaded may bring something new: a stretched copy of a picture, a video's frame.
    flushSync();
    node.getBoundingClientRect();
    const rest = [...previewLoading(), ...[...node.querySelectorAll('img')].filter((i) => !i.complete).map(loaded)];
    if (document.fonts.status === 'loading') rest.push(document.fonts.ready);
    if (!rest.length) return true;
    if (!(await within(Promise.all(rest.map((p) => p.catch(() => {}))), end - Date.now()))) return false;
  }
}

// ---- the picture ---------------------------------------------------------------------------

async function readPicture(url: string): Promise<string | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(LOAD_MS) });
  if (!r.ok) return null;
  const blob = await r.blob();
  if (blob.size > MAX_INLINE) return null;
  const type = blob.type || (/\.svg(\?|$)/i.test(url) ? 'image/svg+xml' : 'image/png');
  return `data:${type};base64,${await blobBase64(blob)}`;
}

/** The scene as an SVG with everything it needs inside it. */
async function sceneSvg(node: HTMLElement, width: number, height: number): Promise<string> {
  const { toSvg } = await import('html-to-image');
  for (const n of node.querySelectorAll<HTMLElement>('*')) n.dataset.px = String(parseFloat(getComputedStyle(n).fontSize));
  const used = usedFamilies(node);
  const css = await themeFontCss((fam) => used.has(fam));
  await within(loadPictureFonts(css, LOAD_MS, true), LOAD_MS);
  // The same choices as makePreviewImage (saving.ts), which says why.
  const url = await toSvg(node, {
    width,
    height,
    fontEmbedCSS: css.replace(/@font-face \{/g, '@font-face { font-display: swap;'),
    imagePlaceholder: blankPng(),
    onImageErrorHandler: () => {},
    includeQueryParams: true,
    // A picture still loading is left out: waiting for it again could take any time.
    filter: (n: Node) => !(n instanceof HTMLImageElement && !n.complete) && copyable(n),
  });
  return inlineRest(cutText(realFontSizes(decodeURIComponent(url.slice(url.indexOf(',') + 1)))), readPicture);
}

/** Draws the SVG as a JPEG small enough for every AI app. */
async function svgToJpeg(svg: string, size: { width: number; height: number }): Promise<{ blob: Blob; width: number; height: number }> {
  const img = new Image();
  await new Promise<void>((ok, bad) => {
    img.onload = () => ok();
    img.onerror = () => bad(new Error('The picture could not be drawn'));
    // Not a blob: address, which the browser wouldn't let the app read back from the canvas.
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  // Drawing works without it too, so a window that isn't showing can't hold this up.
  await within(img.decode(), 1500);
  let last: { blob: Blob; width: number; height: number } | null = null;
  const canvas = document.createElement('canvas');
  for (const t of shotTries(size)) {
    if (canvas.width !== t.width || canvas.height !== t.height || !last) {
      canvas.width = t.width;
      canvas.height = t.height;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, t.width, t.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, t.width, t.height);
    }
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', t.quality));
    if (!blob) throw new Error('The picture could not be made');
    last = { blob, width: t.width, height: t.height };
    if (blob.size <= MAX_BYTES) break;
  }
  return last!;
}

/** One picture. `done` holds what to clear away, also when it's given up on. */
async function makeShot(scene: ShotScene, side: number | undefined, notes: string[], done: (() => void)[], gaveUp: () => boolean): Promise<{ shot: Shot; whole: boolean }> {
  const { default: PreviewShot } = await import('../components/PreviewShot.svelte');
  // Nothing may be put on the page after it was cleared up.
  if (gaveUp()) throw new ShotError('The picture took too long.');
  // Off the page but really laid out (not hidden): the picture is made from the computed styles.
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${scene.width}px;height:${scene.height}px;contain:strict;pointer-events:none`;
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);
  done.push(() => host.remove());
  const drawn = mount(PreviewShot, { target: host, props: { scene } });
  done.push(() => void unmount(drawn));
  const whole = await sceneReady(host, LOAD_MS);
  const out = await svgToJpeg(await sceneSvg(host.querySelector<HTMLElement>('.ai-shot')!, scene.width, scene.height), shotSize(scene, side));
  const said = whole ? notes : [...notes, 'Some pictures or fonts were still loading and may be missing. Ask again in a moment.'];
  return { shot: { data: await blobBase64(out.blob), mime: 'image/jpeg', width: out.width, height: out.height, notes: said }, whole };
}

/** The last picture made, for when nothing has changed since. */
let last: { key: string; project: ThemeProject; game: unknown; games: unknown; shot: Shot } | null = null;
/** Pictures being made, one after another; the same question twice gets one answer. */
let queue: Promise<unknown> = Promise.resolve();
const making = new Map<string, Promise<Shot>>();

/** What a picture depends on, apart from the theme and its games. */
function keyOf(ed: Editor, tab: Tab, system: SystemInfo, width: number | undefined): string {
  const { system: _, ...settings } = ed.settings;
  const hidden = Object.keys(ed.hidden).filter((n) => ed.hidden[n]);
  return JSON.stringify([ed.project?.dir, ed.rev, tab.id, system.name, width ?? 0, settings, ed.gameIndex, hidden, ed.root?.es, prefs.v.realArtwork, prefs.v.onlineArt]);
}

async function shoot(ed: Editor, o: ShotOptions, done: (() => void)[], gaveUp: () => boolean): Promise<Shot> {
  await letGo(ed);
  // Looked up now, not when it was asked for: edits may have been made while it waited its turn.
  const look = () => {
    if (!ed.project) throw new ShotError('No theme is open.');
    return { project: ed.project, tab: findScreen(ed.screens, o.view), system: findSystem(ed.previewSystems, ed.settings.system, o.system) };
  };
  const env = await envFor(ed, look().system);
  const { project, tab, system } = look();
  if (gaveUp()) throw new ShotError('The picture took too long.');
  const key = keyOf(ed, tab, system, o.width);
  if (last && last.key === key && last.project === project && last.game === env.game && last.games === env.games) return last.shot;
  const scene = sceneFor(ed, project, tab, env);
  const notes = sceneNotes(scene, {
    games: tab.file === 'theme.xml' && isGameListView(scene.res, tab.view),
    sample: !env.game,
    hidden: scene.drawn.filter((e) => ed.hidden[e.name]).map((e) => e.name),
  });
  const { shot, whole } = await makeShot(scene, o.width, notes, done, gaveUp);
  if (whole) last = { key, project, game: env.game, games: env.games, shot };
  return shot;
}

/**
 * A JPEG of the preview of one screen, on the console now shown or another. Nothing the user sees
 * changes. Throws an Error with a plain sentence when it can't be made.
 */
export function renderShot(ed: Editor, o: ShotOptions): Promise<Shot> {
  const same = JSON.stringify([ed.project?.dir, ed.rev, ed.settings.system.name, ed.gameIndex, o.view, o.system, o.width]);
  const running = making.get(same);
  if (running) return running;
  const run = async () => {
    const done: (() => void)[] = [];
    let late = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const limit = new Promise<never>((_, bad) => {
        timer = setTimeout(() => {
          late = true;
          bad(new ShotError('The picture took too long. Try again in a moment.'));
        }, TOTAL_MS);
      });
      return await Promise.race([shoot(ed, o, done, () => late), limit]);
    } catch (e) {
      if (e instanceof ShotError) throw new Error(e.message);
      console.error('A picture for the AI failed', e);
      throw new Error('The picture of this screen could not be made.');
    } finally {
      clearTimeout(timer);
      for (const f of done.reverse()) f();
    }
  };
  const p = queue.then(run);
  queue = p.catch(() => {});
  making.set(same, p);
  void p.catch(() => {}).finally(() => making.delete(same));
  return p;
}
