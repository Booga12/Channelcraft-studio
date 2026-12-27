import { load, type Store } from '@tauri-apps/plugin-store';
import { api, forgetFiles, tauriFs, type LibraryAsset, type RootInfo, type ThemeInfo, type VersionInfo } from './api';
import { join, dirname, basename } from './path';
import { firstWithArt, parseGamelist, type GameInfo } from './theme/games';
import { type Environment, type PreviewSettings } from './theme/context';
import { addElementChange, applyChanges, inverse, joinFills, OverlapError, setTextChange, uniqueName, varRef, type Applied, type Change } from './theme/edits';
import { placeNew } from './theme/placement';
import { ThemeProject, type ThemeFile, type TileLooks } from './theme/project';
import { isGameListView, isOwnGamePath, resolveTheme, romStem, type PropDef, type ResolvedElement, type Resolution, type Source } from './theme/resolver';
import { fmtNum, parsePair, STARTER_PROPS, VIEW_ORDER } from './theme/schema';
import { zOf } from './render';
import { DEPTH_VAR, depthLevel, MOTION_FEELS, MOTION_VAR, SCREEN_FX_VAR, screenFxOf, type Depth, type ScreenFx } from './theme/depth';
import { FALLBACK_SYSTEMS, isArcadeSystem, parseEsSystems, type SystemInfo } from './theme/systems';
import { attr, elements, patchInsertChild, patchRemoveNode } from './xml/cst';

import { elementLabel, humanize, propLabel, typeLabel, viewLabel } from './friendly';
import { itemsFor, type LibraryItem } from './theme/library';
import { prefs } from './prefs.svelte';
import { tileStyleOfPath } from './theme/tiles';
import { appliedDesign, appliedSystemLayout, coloursFromVars, designChanges, designVarsChange, LAYOUTS, openedTheme, type OpenedTheme } from './theme/presets';
import { readMenuState, type MenuState } from './theme/menuOptions';
import { DESIGNS, accentForText, designAssets, designVars, GAME_VIEWS, recoloured, type Design } from './theme/designs';
import { designMoving, movingLabel } from './theme/designMoving';
import { EXTRAS_VAR, extrasValue, withExtras } from './theme/designExtras';
import { accentBase, accentInput, consoleAccentChanges, consoleAccentLines, consoleAccents, consoleAccentTextChanges } from './theme/consoleAccents';
import { withOnlineArt } from './theme/libretro';
import { addConsoleProp, addConsoleVar, consoleValues, onlyOnConsole, overrideIn, sharedIn, sharedPropChange, type ConsoleValue } from './theme/consoles';
import { textVarsUsed, themeReadable } from './theme/readability';
import { FEATURED_FILE, readFeatured, type FeaturedState } from './theme/featured';
import { task } from './task.svelte';
import * as look from './editor/look';
import * as parts from './editor/parts';
import * as gameLook from './editor/gameLook';
import * as assets from './editor/assets';
import * as saving from './editor/saving';
import * as versions from './editor/versions';
import * as restyle from './editor/restyle';
import * as themeOptions from './editor/themeOptions';
import * as health from './editor/health';
import { addMissing, ownLook, places } from './editor/missing';
import { missingFrom, type MissingThing } from './theme/missing';
import * as sharing from './editor/sharing';
import * as sound from './editor/sound';
import * as picture from './editor/picture';
import * as logos from './editor/logos';
import * as backgrounds from './editor/backgrounds';
import { question as ask } from './editor/question';
import { Redrawer } from './editor/made';
import { artLeft, ArtFolders, bringGone, noteArt, setArtLeft } from './editor/artwork';
import { putVideosBack } from './editor/goneVideos';
import type { ArtJob } from './editor/restyle';
import { LOGOS_VAR, MADE_DIR } from './theme/logoMaker';
import { BGS_DIR, BGS_NAME, BGS_VAR } from './theme/bgMaker';
import { STRENGTH_VAR } from './theme/consoleBgs';
import type { PicturePick } from './editor/picture';
import { countSlow } from './editor/slow';
import type { TourPart } from './tour';
import { checkTheme, shapeOnly, type HealthIssue } from './theme/health';
import { shapeName, withShapeFixes } from './theme/shapes';
import { charsOf, fontCharsState, fontState, measureText } from './preview.svelte';
import { designSplashLook, splashTemplate } from './theme/splash';

/** RetroBat's loading screen files, read on their own (not through theme.xml). */
export const SPLASH_FILES = ['splash.xml', 'gamesplash.xml'] as const;

export interface HistoryEntry {
  label: string;
  applied: Applied[];
  time: number;
  coalesce?: string;
  /** Several edits made one after another as one step (see `group`), in the order made. */
  parts?: Applied[][];
  /** Made by an AI app through the connector (#86); not set for your own edits. */
  by?: 'ai';
  /** The request in the chat panel (#3) it belongs to: one request is one step. */
  req?: string;
  /** The last save has this step in it. */
  saved?: boolean;
  /** The screen it was made on: edits on another one are steps of their own. */
  view?: string;
  /** The looks of the tiles in the theme's own colors after this step (see ThemeProject.ownTiles). */
  tiles?: TileLooks;
}

/** A request in the chat panel (#3) that isn't finished yet. */
export interface ChatRun {
  id: string;
  /**
   * You did something yourself between two of its tools ('edit'), or the theme was closed: the
   * request ends. Called in the middle of your own action, so it may only take note and stop the
   * AI, never touch the theme or the history. It can be called more than once.
   */
  takeOver(why: 'edit' | 'closed'): void;
}

/** Where the step of a chat request is: the newest done or undone one, further down there, or nowhere. */
export type RequestStep = 'done' | 'undone' | 'done-below' | 'undone-below' | 'gone';

export interface Toast {
  text: string;
  kind: 'info' | 'error';
  id: number;
  /** How long it shows, if not the usual time. */
  ms?: number;
  /** A button on the message. */
  action?: { label: string; run: () => void };
}

const DEFAULT_SETTINGS: PreviewSettings = {
  system: FALLBACK_SYSTEMS[0],
  subsets: {},
  lang: 'en',
  region: 'us',
  ratio: '16/9',
  tinyScreen: false,
  verticalScreen: false,
  helpPrompts: true,
  cheevos: false,
};

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readJson<T extends object>(key: string): T {
  try {
    const v = JSON.parse(readPref(key) ?? '{}');
    return v && typeof v === 'object' ? v : ({} as T);
  } catch {
    return {} as T;
  }
}

function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preferences are a convenience; ignore storage failures.
  }
}

/** How a design goes on the theme (see applyDesign). */
type DesignOptions = { hideOwn?: boolean; views?: string[]; systemLayout?: string; gameLayout?: string; carry?: 'layout' | 'design' | 'none'; movingBg?: boolean; movingId?: string | null; keepAs?: string | null; keepMine?: boolean };

/** The parts that list consoles or games. */
const LISTS = ['carousel', 'gamecarousel', 'textlist', 'imagegrid'];
/** Where a part is and how big: what dragging changes. */
const PLACES = ['pos', 'size', 'maxSize', 'minSize'];

export class Editor {
  root = $state<RootInfo | null>(null);
  themes = $state<ThemeInfo[]>([]);
  /** Whether the themes were read at least once (none yet doesn't mean there are none). */
  themesRead = $state(false);
  systems = $state.raw<SystemInfo[]>(FALLBACK_SYSTEMS);
  project = $state.raw<ThemeProject | null>(null);
  /** Bumped on every edit; the resolution depends on it. */
  rev = $state(0);
  settings = $state<PreviewSettings>({ ...DEFAULT_SETTINGS });
  view = $state('system');

  #screenFile = $state('theme.xml');
  /**
   * The file the current screen comes from: theme.xml, or RetroBat's own loading screen files
   * (splash.xml while it starts, gamesplash.xml when a game launches), which it reads separately.
   */
  get screenFile() {
    return this.#screenFile;
  }
  set screenFile(f: string) {
    this.#screenFile = f;
    if (this.project) this.project.entryRel = f;
  }
  /** Selected element names; the last one is the primary selection shown in Properties. */
  selection = $state<string[]>([]);
  get selected(): string | null {
    return this.selection.length ? this.selection[this.selection.length - 1] : null;
  }
  set selected(v: string | null) {
    this.selection = v ? [v] : [];
  }
  /** Layers locked against canvas clicks and drags, per theme. */
  locked = $state<Record<string, boolean>>({});
  /** On-screen boxes of drawn elements in screen fractions, measured by the preview. */
  rects = $state.raw<Record<string, { x: number; y: number; w: number; h: number }>>({});
  /** Animations play in the preview (on by default, remembered between sessions). */
  get playAnimations() {
    return prefs.v.playAnimations;
  }

  /** The preview plays the theme's menu music and scroll sound. Off every time the app starts (never saved). */
  soundOn = $state(false);
  /** A sound is playing in the Sounds panel: the preview's song waits until it stops. */
  panelSoundPlaying = $state(false);
  /** Goes up on every step to another game or console, so the scroll sound plays. */
  steps = $state(0);

  /** Goes up each time the entrance animations should play again (Replay, a new animation). */
  replay = $state(0);
  /** The side the last replay came from: +1 as if moving down the list, -1 up. */
  replayDir = $state(0);

  /** Plays every entrance animation in the preview again, as RetroBat does when you move to a game. */
  replayAnimations(dir = 0) {
    this.playAnimations = true;
    this.replayDir = dir;
    this.replay++;
  }

  /**
   * The next (+1) or previous (-1) game in the preview, like moving down or up RetroBat's list, so
   * the animations play again. With sample data there's only one game: the animations just replay.
   */
  stepGame(dir: number) {
    const n = this.currentGames.length;
    this.steps++;
    if (n > 1) this.gameIndex = (this.gameIndex + dir + n) % n;
    else this.replayAnimations(dir);
  }
  set playAnimations(on: boolean) {
    if (prefs.v.playAnimations !== on) prefs.set('playAnimations', on);
  }
  /** Edits of colours and properties go to the preview console's own values (RetroBat `if` on ${system.theme}). */
  consoleOnly = $state(false);
  /** Edits go to the game in the preview only: RetroBat's own file for that game (see perGame.ts). */
  gameOnly = $state(false);
  contactSheet = $state(false);
  showSettings = $state(false);
  /** The part of Settings to open next time, instead of the first. */
  settingsAt: string | null = null;
  openSettings(at: string) {
    this.settingsAt = at;
    this.showSettings = true;
  }
  showRestore = $state(false);
  /** The saved versions window that is open (#78), and the version it is about. */
  versionDialog = $state.raw<{ mode: 'keep' | 'rename' | 'theme' | 'others'; version?: VersionInfo } | null>(null);
  /** Goes up whenever the saved versions change, so the list reads them again. */
  versionsRev = $state(0);
  showShortcuts = $state(false);
  showReport = $state(false);
  showSearch = $state(false);

  /** Bumped whenever a panel is asked for, so asking twice still brings it forward. */
  panelRequest = $state(0);

  showPanel(id: 'ai' | 'elements' | 'library' | 'assets' | 'presets' | 'sound' | 'options' | 'variables' | 'files' | 'history' | 'explorer' | 'properties') {
    this.leftTab = id as typeof this.leftTab;
    this.panelRequest++;
  }

  isSelected(name: string) {
    return this.selection.includes(name);
  }

  select(name: string, mode: 'only' | 'toggle' | 'add' = 'only') {
    if (mode === 'only') this.selection = [name];
    else if (mode === 'add') this.selection = [...this.selection.filter((n) => n !== name), name];
    else this.selection = this.selection.includes(name) ? this.selection.filter((n) => n !== name) : [...this.selection, name];
  }

  setLocked(name: string, on: boolean) {
    this.locked = { ...this.locked, [name]: on };
    if (on) this.selection = this.selection.filter((n) => n !== name);
    try {
      if (this.project) localStorage.setItem(`ccs.locks.${this.project.dir}`, JSON.stringify(this.locked));
    } catch {
      // Locks are a convenience.
    }
  }
  hidden = $state<Record<string, boolean>>({});
  sourceFile = $state<string | null>(null);
  sourceLine = $state<number | null>(null);
  leftTab = $state<'ai' | 'elements' | 'library' | 'assets' | 'presets' | 'sound' | 'options' | 'variables' | 'files' | 'history' | 'explorer' | 'properties'>('elements');
  showSource = $state(false);
  toast = $state<Toast | null>(null);
  busy = $state(false);
  loading = $state(false);
  /** Theme options RetroBat has saved for the open theme (themesettings\<theme>.cfg). */
  savedSubsets: Record<string, string> = {};
  /** Canvas zoom: fit the window, or a fixed scale (1 = actual pixels). */
  zoom = $state<'fit' | number>('fit');
  /** Simple hides file names, line numbers and rarely used settings. */
  mode = $state<'simple' | 'advanced'>(readPref('ccs.mode') === 'advanced' ? 'advanced' : 'simple');
  /** Whether the getting-started guide is open (Help; the tour introduces the editor itself). */
  showGuide = $state(false);
  /** The part of the first-run tour that is showing, if any (#79). */
  tour = $state<TourPart | null>(null);
  /** Ask before editing an original theme instead of a copy. */
  askCopy = $state(readPref('ccs.askCopy') !== '0');

  setMode(m: 'simple' | 'advanced') {
    this.mode = m;
    writePref('ccs.mode', m);
    if (m === 'simple' && this.leftTab === 'files') this.leftTab = 'elements';
    if (m === 'simple') this.showSource = false;
  }

  closeGuide() {
    this.showGuide = false;
    writePref('ccs.guideDone', '1');
  }

  /**
   * Whether a part of the tour should still show by itself. Each shows once; whoever has seen (or
   * skipped) the editor's part, also in an earlier version, knows the app and gets neither.
   */
  wantsTour(part: TourPart): boolean {
    return readPref('ccs.tourDone') !== '1' && (part === 'editor' || readPref('ccs.homeTourDone') !== '1');
  }

  /** Shows the tour for where you are: Home, or the editor when a theme is open. */
  startTour() {
    this.tour = this.project ? 'editor' : 'home';
  }

  /** Finished or skipped: that part doesn't show by itself again. */
  closeTour() {
    if (this.tour) writePref(this.tour === 'home' ? 'ccs.homeTourDone' : 'ccs.tourDone', '1');
    this.tour = null;
  }

  setAskCopy(v: boolean) {
    this.askCopy = v;
    writePref('ccs.askCopy', v ? '1' : '0');
  }

  get simple() {
    return this.mode === 'simple';
  }

  /** @internal */
  undoStack = $state.raw<HistoryEntry[]>([]);
  /** @internal */
  redoStack = $state.raw<HistoryEntry[]>([]);

  /** The looks of the tiles in the theme's own colors now (#91). @internal */
  get tileLooks(): TileLooks | undefined {
    const last = this.undoStack.at(-1);
    return last ? last.tiles : this.project?.ownTiles.before;
  }

  /**
   * The step just made (after `last`) drew these tiles again. Only the pictures changed: then that is
   * a step by itself. @internal
   */
  tilesDrawn(label: string, dir: string, look: string, last: HistoryEntry | undefined) {
    const now = this.tileLooks;
    const same = (now?.[dir] ?? '') === look;
    const tiles = same ? now : { ...now, [dir]: look };
    const step = this.undoStack.at(-1);
    if (step && step !== last) this.undoStack = [...this.undoStack.slice(0, -1), { ...step, tiles }];
    else if (same || this.heldByAi() || (this.acting === 'ai' && Date.now() >= this.aiUntil)) return;
    else {
      this.#tilesSaved();
      this.#push({ label, applied: [], time: Date.now(), view: this.view, tiles });
      this.redoStack = [];
    }
    this.rev++;
  }

  /** Before a change: with nothing to save, the tiles are what closing without saving goes back to. */
  #tilesSaved() {
    const p = this.project;
    if (p?.ownTiles.pictures.size && !p.dirtyFiles.length) p.ownTiles.saved = this.tileLooks;
  }

  /** Forgets undo history (it belongs to the theme it was made in). */
  clearHistory() {
    // (The steps can still be those of the theme before.)
    if (this.project) this.project.ownTiles.before = this.project.ownTiles.pictures.size ? this.tileLooks : undefined;
    this.undoStack = [];
    this.redoStack = [];
    this.lostReqs = [];
  }
  /** @internal */
  backedUp = new Set<string>();

  // ---- changes made by an AI app (#86, editor/ai.ts) ----

  /** What an AI app is changing right now, in words, or null. The editor is held meanwhile. */
  aiWorking = $state<string | null>(null);
  /** Who `aiWorking` is about: the chat panel (#3) or an app outside; null while nobody works. */
  aiBy = $state<'chat' | 'app' | null>(null);
  /** The chat panel's request, from Send until it has ended, also while the AI only thinks. */
  chatRun = $state.raw<ChatRun | null>(null);
  /** The chat request the change running now is for: its steps are marked with it. @internal */
  aiReq: string | undefined = undefined;
  /** The theme and its history as they were before the chat request's first step. */
  #reqBase: { id: string; project: ThemeProject; src: Map<string, string>; undo: HistoryEntry[]; redo: HistoryEntry[] } | null = null;
  /**
   * Who is acting in the code running right now. Set only while a function runs up to its first
   * `await` (see `as`), so what the user does in between is never taken for the AI app's.
   * @internal
   */
  acting: 'ai' | undefined = undefined;
  /** When the AI app stops waiting (ms since 1970): nothing is changed for it after that. @internal */
  aiUntil = 0;
  /** A change came after `aiUntil` and was left out. @internal */
  aiLate = false;
  /** Messages meant for the user, kept for the AI app's answer while it works. @internal */
  aiNotes: { text: string; kind: Toast['kind'] }[] | null = null;
  /** The AI change running now: one whose theme was closed no longer holds the editor. @internal */
  aiRun: { slow: number } | null = null;
  /** Called when the theme is closed or replaced: an AI's tool for it answers then, also one that hangs. @internal */
  aiLeft = new Set<() => void>();
  /**
   * Called with the chat requests (#3) whose step was not saved and is gone for good: the theme was
   * closed without saving, read from disk again or taken back to a version. `dir` is its folder.
   */
  onDropped: ((dir: string, reqs: string[]) => void) | null = null;
  /** Called with the chat requests that are in the saved theme although they were undone: only the undo was dropped. */
  onUndoDropped: ((dir: string, reqs: string[]) => void) | null = null;
  /** The theme was taken back to a version, which may or may not have what the chat did before. */
  onWentBack: ((dir: string) => void) | null = null;
  /** Chat requests with an unsaved step that was pushed out of the history. @internal */
  lostReqs: string[] = [];
  /** When AI changes were made in the last minute. @internal */
  aiTimes: number[] = [];
  /** Unsaved AI changes that aren't steps here: pushed out of the history, or brought back after a crash. @internal */
  aiLost = $state(false);
  /** Artwork folders of the open theme that may not be as saved, and when they were last drawn (see noteArt). @internal */
  changedArt = new Map<string, number>();
  /** The artwork file being written now. @internal */
  artWrite: Promise<unknown> = Promise.resolve();
  /** Something is being dragged in the preview, or a pointer button is down anywhere (a slider). */
  dragging = false;
  pointerDown = false;
  /** When a key was last pressed in a field (ms since 1970): an AI app's change waits for a pause. */
  typedAt = 0;
  /** Actions of yours that take a moment (a design, a font download) still running. @internal */
  get slowActions() {
    return this.#slow - this.#slowLeft;
  }
  set slowActions(n: number) {
    this.#slow = n + this.#slowLeft;
  }
  #slow = 0;
  /** Those of an AI's change whose theme was closed: they hold up nothing in the next one. */
  #slowLeft = 0;

  /** Runs `run` as the AI app or as the user. Code after an `await` in it has to ask again. @internal */
  as<T>(who: 'ai' | undefined, run: () => T): T {
    const was = this.acting;
    this.acting = who;
    try {
      return run();
    } finally {
      this.acting = was;
    }
  }

  /**
   * An AI is changing the theme, so the user can't just now (says so). Between two tools of a chat
   * request (#3) they can, and the request ends there. @internal
   */
  heldByAi(): boolean {
    if (this.acting === 'ai') return false;
    if (this.aiWorking === null) {
      this.chatRun?.takeOver('edit');
      return false;
    }
    this.#show(`${this.aiBy === 'chat' ? 'The AI' : 'Your AI app'} is changing the theme. Try again when it’s done.`, 'info');
    return true;
  }

  /** The theme is closed under an AI's change: what it still does no longer counts, and holds nothing up. @internal */
  releaseAi() {
    if (this.aiRun) {
      this.aiRun.slow = this.slowActions;
      this.#slowLeft += this.aiRun.slow;
    }
    this.aiRun = null;
    this.aiWorking = null;
    this.aiBy = null;
    this.aiReq = undefined;
    this.aiNotes = null;
    this.#reqBase = null;
    for (const left of [...this.aiLeft]) left();
    // The next theme has nothing to do with a request about this one.
    const run = this.chatRun;
    this.chatRun = null;
    run?.takeOver('closed');
  }

  /** An AI's change whose theme was closed has ended after all. @internal */
  aiEnded(run: { slow: number }) {
    this.#slowLeft -= run.slow;
  }

  /** Forgets the history of a theme that goes away, and says which chat requests go with it (see onDropped). @internal */
  dropHistory(dir: string) {
    const gone = [...this.lostReqs, ...[...this.undoStack, ...this.redoStack].flatMap((e) => (e.req && !e.saved ? [e.req] : []))];
    const back = this.redoStack.flatMap((e) => (e.req && e.saved ? [e.req] : []));
    this.clearHistory();
    if (gone.length) this.onDropped?.(dir, [...new Set(gone)]);
    if (back.length) this.onUndoDropped?.(dir, [...new Set(back)]);
  }

  /** Steps made by an AI app that aren't saved yet: autosave waits for you to save (or undo) them. */
  get hasUnsavedAi(): boolean {
    return this.dirtyCount > 0 && (this.aiLost || this.undoStack.some((e) => e.by === 'ai' && !e.saved));
  }

  /** Every step, oldest first: the done ones, then the undone ones (as `history`), and whether an AI app made it. */
  get historySteps(): { label: string; ai: boolean }[] {
    return [...this.undoStack, ...[...this.redoStack].reverse()].map((e) => ({ label: e.label, ai: e.by === 'ai' }));
  }
  private store: Store | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  /** Systems with a scraped gamelist in RetroBat's roms folder. */
  gameSystems = $state<string[]>([]);
  /** Real games per system, loaded on demand. */
  games = $state.raw<Record<string, GameInfo[]>>({});
  /** Which game of the list the preview shows. */
  gameIndex = $state(0);

  currentGames = $derived.by(() => {
    if (!prefs.v.realArtwork) return [];
    const list = this.games[this.settings.system.name] ?? [];
    // Pictures RetroBat hasn't scraped come from libretro-thumbnails, for the preview only.
    return prefs.v.onlineArt ? withOnlineArt(this.settings.system.name, list) : list;
  });
  currentGame = $derived<GameInfo | undefined>(this.currentGames.length ? this.currentGames[this.gameIndex % this.currentGames.length] : undefined);

  env = $derived<Environment>({
    settings: this.settings,
    esHome: this.root?.esHome ?? '',
    resourcesDir: this.root?.resourcesDir ?? '',
    game: this.currentGame,
    gameNames: this.currentGames.length ? this.currentGames.map((g) => g.name) : undefined,
    games: this.currentGames.length ? this.currentGames : undefined,
  });

  /** Works on the theme as it is for every game, while something is added to all of them (#94). @internal */
  withoutGame = $state(false);

  res = $derived.by<Resolution | null>(() => {
    this.rev;
    const p = this.project;
    if (!p) return null;
    const settings = $state.snapshot(this.settings) as PreviewSettings;
    return resolveTheme(p, { settings, esHome: this.root?.esHome ?? '', resourcesDir: this.root?.resourcesDir ?? '', game: this.withoutGame ? undefined : this.currentGame }, this.screenFile);
  });

  /** theme.xml's resolution, also while a loading screen file is being edited. */
  themeRes = $derived.by<Resolution | null>(() => {
    if (this.screenFile === 'theme.xml') return this.res;
    this.rev;
    const p = this.project;
    if (!p) return null;
    const settings = $state.snapshot(this.settings) as PreviewSettings;
    return resolveTheme(p, { settings, esHome: this.root?.esHome ?? '', resourcesDir: this.root?.resourcesDir ?? '', game: this.withoutGame ? undefined : this.currentGame }, 'theme.xml');
  });

  /** Loads the list of systems with scraped games, and the current system's games. */
  async loadGames() {
    try {
      this.gameSystems = await api.listGamelists(this.systems.map((s) => ({ name: s.name, path: s.path })));
    } catch {
      this.gameSystems = [];
    }
    await this.loadGamesFor(this.settings.system.name);
  }

  async loadGamesFor(system: string) {
    if (!this.root || this.games[system] || !this.gameSystems.includes(system)) return;
    try {
      // RetroBat finds each system's games in the folder its es_systems.cfg entry names.
      const sys = this.systems.find((s) => s.name === system);
      const f = await api.readGamelist(system, sys?.path);
      if (!f) return;
      // RetroBat lists the ROM files on disk and takes their details from the gamelist (#60).
      let roms: string[] | undefined;
      if (sys?.extensions?.length) {
        try {
          roms = await api.listRomFiles(system, sys.path, sys.extensions);
        } catch {
          // Falls back to the gamelist alone.
        }
      }
      // Arcade BIOS and device files (neogeo.zip) have no entry; RetroBat hides them (#60).
      const list = parseGamelist(f.text, dirname(f.path), roms, sys ? isArcadeSystem(sys) : false);
      this.games = { ...this.games, [system]: list };
      if (system === this.settings.system.name && this.gameIndex === 0) this.gameIndex = firstWithArt(list);
    } catch {
      // No games for this system: the sample game is shown instead.
    }
  }

  /** Switches the preview to another system (by offset in the list), loading its games. */
  stepSystem(offset: number) {
    const list = this.previewSystems;
    const i = list.findIndex((s) => s.name === this.settings.system.name);
    const next = list[(i + offset + list.length) % list.length];
    if (!next) return;
    this.steps++;
    this.setSystem(next);
  }

  setSystem(s: SystemInfo) {
    this.settings.system = s;
    this.gameIndex = firstWithArt(this.games[s.name] ?? []);
    this.loadGamesFor(s.name);
  }

  /** Systems for the picker: the ones with your scraped games first. */
  previewSystems = $derived.by(() => {
    const mine = new Set(this.gameSystems);
    return [...this.systems.filter((s) => mine.has(s.name)), ...this.systems.filter((s) => !mine.has(s.name))];
  });

  viewNames = $derived.by(() => {
    const r = this.themeRes;
    if (!r) return [];
    const names = [...r.views.keys()];
    return names.sort((a, b) => {
      const ia = VIEW_ORDER.indexOf(a);
      const ib = VIEW_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
  });

  currentView = $derived(this.res?.views.get(this.view) ?? null);

  // ---- compare with the last save (#72) ----------------------------------------------------

  /** The preview is split: the theme as last saved left of the line, as it is now right of it. */
  compare = $state(false);
  /** Where the line is, as a fraction of the preview's width. */
  compareAt = $state(0.5);
  /** The theme as last saved, made once when Compare is switched on. */
  savedProject = $state.raw<ThemeProject | null>(null);
  /** There's something to compare: a theme file differs from the last save. */
  canCompare = $derived.by(() => {
    this.rev;
    return !!this.project && this.project.dirtyFiles.length > 0;
  });
  /** The 'Last save' side's resolution, worked out like `res` (not on every frame). */
  savedRes = $derived.by<Resolution | null>(() => {
    const p = this.savedProject;
    if (!p || !this.compare) return null;
    const settings = $state.snapshot(this.settings) as PreviewSettings;
    return resolveTheme(p, { settings, esHome: this.root?.esHome ?? '', resourcesDir: this.root?.resourcesDir ?? '', game: this.currentGame }, this.screenFile);
  });

  /** Switches Compare on or off. It's view-only: switching it on clears the selection. */
  setCompare(on: boolean) {
    if (on && (!this.canCompare || !this.project)) return;
    if (on === this.compare) return;
    if (on) {
      this.savedProject = this.project!.asSaved();
      this.compareAt = 0.5;
      this.contactSheet = false;
      this.selection = [];
    } else this.savedProject = null;
    this.compare = on;
  }

  /** Moves the line by a step (Shift+← →), keeping it inside the preview. */
  nudgeCompare(by: number) {
    this.compareAt = Math.min(1, Math.max(0, Math.round((this.compareAt + by) * 100) / 100));
  }

  /** Document tabs: theme.xml's screens, then RetroBat's loading screens if the theme has them. */
  screens = $derived.by(() => {
    this.rev;
    const tabs: { id: string; view: string; file: string }[] = this.viewNames.map((v) => ({ id: v, view: v, file: 'theme.xml' }));
    for (const file of SPLASH_FILES) if (this.project?.fileAt(file)) tabs.push({ id: `@${file}`, view: 'splash', file });
    return tabs;
  });

  /** Adds RetroBat's loading screen (splash.xml) or game launch screen (gamesplash.xml) to the theme and shows it. */
  addLoadingScreen(file: (typeof SPLASH_FILES)[number]) {
    const p = this.project;
    if (!p) return;
    if (!p.fileAt(file)) {
      if (this.sharedOnly('Loading screens')) return;
      // An empty <theme> until the edit below, so undoing it leaves nothing to save.
      const f = p.addFile(file, '<theme>\n</theme>\n');
      this.commit(file === 'splash.xml' ? 'add a loading screen' : 'add a game launch screen', [{ file: f, patch: { start: 0, end: f.src.length, text: splashTemplate(file === 'gamesplash.xml', this.res ? designSplashLook(this.res, p, this.env) : null) } }]);
      this.rev++;
      this.notify(`${file === 'splash.xml' ? 'Loading screen' : 'Game launch screen'} added (${file}). Save to keep it, or Ctrl+Z to undo.`);
    }
    this.showScreen({ view: 'splash', file });
  }

  showScreen(tab: { view: string; file: string }) {
    this.screenFile = tab.file;
    this.view = tab.view;
    this.selected = null;
  }

  selectedElement = $derived<ResolvedElement | null>(this.selected ? (this.currentView?.elements.get(this.selected) ?? null) : null);

  dirtyCount = $derived.by(() => {
    this.rev;
    return this.project?.dirtyFiles.length ?? 0;
  });

  canUndo = $derived(this.undoStack.length > 0);
  canRedo = $derived(this.redoStack.length > 0);

  // ---- setup -------------------------------------------------------------------------------

  async init() {
    try {
      this.store = await load('settings.json', { autoSave: true, defaults: {} });
      const saved = (await this.store.get<string>('retrobatRoot')) ?? (await api.detectRetrobat());
      if (saved) await this.setRoot(saved, false);
    } catch (e) {
      this.notify(String(e), 'error');
    }
  }

  async setRoot(path: string, notifyErrors = true) {
    try {
      this.root = await api.setRetrobatRoot(path);
      await this.store?.set('retrobatRoot', path);
      await this.refreshThemes();
      try {
        const cfg = await api.readText(join(this.root.esHome, 'es_systems.cfg'));
        const list = parseEsSystems(cfg.text);
        if (list.length) this.systems = list.sort((a, b) => a.fullName.localeCompare(b.fullName));
      } catch {
        this.systems = FALLBACK_SYSTEMS;
      }
      const snes = this.systems.find((s) => s.name === 'snes');
      if (snes) this.settings.system = snes;
    } catch (e) {
      if (notifyErrors) this.notify(String(e), 'error');
      this.root = null;
    }
  }

  async refreshThemes() {
    this.themes = await api.listThemes();
    this.themesRead = true;
    if (this.root) this.root = await api.rootStatus();
  }

  // ---- themes ------------------------------------------------------------------------------

  async openTheme(dir: string) {
    // Going back to a version (#78) shows the start screen for a moment: opening another theme
    // then would drop the unsaved edits it gives back when it can't go on.
    if (this.busy) return this.notify('ChannelCraft is still working on the open theme. Try again in a moment.', 'error');
    this.loading = true;
    try {
      // Artwork of a theme closed a moment ago may still be going back to its saved look (#86).
      await this.artBack;
      // Locks the theme for this window and repairs a save or restore that was interrupted.
      const { recovered } = await api.openProject(dir);
      if (recovered) await ask(recovered, { title: 'Theme repaired', kind: 'info', okLabel: 'OK', cancelLabel: 'Close' });
      const project = await ThemeProject.load(dir, tauriFs);
      const subsets: Record<string, string> = {};
      try {
        const cfg = await api.readThemesettings(project.name);
        for (const line of cfg.split(/\r\n|\r|\n/)) {
          const i = line.indexOf('=');
          if (i <= 0) continue;
          const k = line.slice(0, i).trim();
          const v = line.slice(i + 1).trim();
          if (k === 'region') this.settings.region = v;
          else subsets[k.startsWith('subset.') ? k.slice(7) : k] = v;
        }
      } catch {
        // No saved options: the theme defaults apply.
      }
      this.savedSubsets = subsets;
      this.settings.subsets = { ...subsets };
      this.closePicturePalette();
      this.releaseAi();
      if (this.project) this.dropHistory(this.project.dir);
      else this.clearHistory();
      this.aiLost = false;
      this.#openArt(project);
      this.selected = null;
      // Where edits go is chosen per theme; a new one starts with every console and game.
      this.consoleOnly = false;
      this.gameOnly = false;
      this.hidden = {};
      this.sourceFile = null;
      try {
        this.locked = JSON.parse(localStorage.getItem(`ccs.locks.${project.dir}`) ?? '{}');
      } catch {
        this.locked = {};
      }
      this.project = project;
      this.screenFile = 'theme.xml';
      this.rev++;
      this.lastSave = Date.now();
      this.noteOpened();
      await this.offerRecovery(project);
      this.warnEmptyIncludes(project);
      this.loadGames();
      const views = this.viewNames;
      this.view = views.includes('system') ? 'system' : (this.res?.defaultView ?? views[0] ?? 'system');
      await this.store?.set('lastTheme', dir);
    } catch (e) {
      if (this.project?.dir !== dir) api.closeProject(dir).catch(() => {});
      this.notify(`Couldn't open the theme: ${e}`, 'error');
    } finally {
      this.loading = false;
    }
  }

  #opened: { project: ThemeProject; files: ThemeProject } | null = null;
  /** Remembers the theme as it is now, so a first layout or design can tell your changes from the theme's own (#88). */
  noteOpened() {
    this.#opened = this.project ? { project: this.project, files: this.project.snapshot() } : null;
  }

  /** @internal The open theme as it was when opened. */
  get openedRes(): OpenedTheme | null {
    const o = this.#opened;
    if (!o || o.project !== this.project) return null;
    // Read with the console, options and TV shape the preview has now: only edits differ then.
    const settings = $state.snapshot(this.settings) as PreviewSettings;
    return openedTheme(resolveTheme(o.files, { settings, esHome: this.root?.esHome ?? '', resourcesDir: this.root?.resourcesDir ?? '', game: this.currentGame }, 'theme.xml'));
  }

  /** RetroBat can't load a theme that includes an empty file; older versions could leave some. */
  private warnEmptyIncludes(project: ThemeProject) {
    const all = project.xmlFiles;
    const text = all.map((f) => f.src).join('\n');
    const empty = all.filter((f) => f !== project.entry && !f.src.trim() && text.includes(f.rel.split('/').pop()!));
    if (!empty.length) return;
    const menu = empty.some((f) => f.rel.startsWith('_inc/ccs/options'));
    this.notify(
      `This theme includes ${empty.length} empty file${empty.length === 1 ? '' : 's'} (${empty.map((f) => f.rel).join(', ')}), so RetroBat may not load it.${menu ? ' Open File → RetroBat menu options… and press the button there to make them again, then Save.' : ''}`,
      'error',
    );
  }

  /** Reads the theme from disk again, dropping unsaved edits (after asking the caller). */
  async reloadFromDisk() {
    const p = this.project;
    if (!p) return;
    await api.clearRecovery(this.recoveryKey(p.dir)).catch(() => {});
    this.closePicturePalette();
    this.putArtBack();
    this.releaseAi();
    this.dropHistory(p.dir);
    this.project = null;
    await this.openTheme(p.dir);
  }

  private askedAbout = '';
  /**
   * When the window comes back into focus: if another program changed the theme's files, offer to
   * reload them (asked once per set of changes).
   */
  async checkExternalChanges() {
    const p = this.project;
    if (!p || this.busy || this.loading) return;
    let changed: string[];
    try {
      changed = await api.changedFiles(p.dir);
    } catch {
      return;
    }
    const sig = `${p.dir}|${changed.join('|')}`;
    if (!changed.length || sig === this.askedAbout || this.project !== p) return;
    this.askedAbout = sig;
    const list = changed.slice(0, 6).join(', ') + (changed.length > 6 ? ` and ${changed.length - 6} more` : '');
    const lose = this.dirtyCount ? ` Your ${this.dirtyCount} unsaved file(s) would be read from disk again, so those edits would be lost.` : '';
    const reload = await ask(`Another program changed this theme's files: ${list}.\n\nReload the theme to see those changes?${lose}`, {
      title: 'Theme changed outside ChannelCraft',
      kind: 'warning',
      okLabel: 'Reload from disk',
      cancelLabel: 'Keep what I have',
    });
    if (reload) await this.reloadFromDisk();
    else this.notify('Kept your version. If you save a file that was changed elsewhere, you will be asked first.');
  }

  closeTheme() {
    // Closing on purpose (after the unsaved-changes question) discards the recovery copy.
    if (this.project) api.clearRecovery(this.recoveryKey(this.project.dir)).catch(() => {});
    const dir = this.project?.dir;
    // The theme stays this window's until its artwork is back as saved (#86).
    const back = this.putArtBack();
    if (dir && back) this.artBack = back.then(() => api.closeProject(dir)).catch(() => {});
    else if (dir) api.closeProject(dir).catch(() => {});
    this.closePicturePalette();
    this.releaseAi();
    if (dir) this.dropHistory(dir);
    else this.clearHistory();
    this.project = null;
    this.selected = null;
    this.aiLost = false;
    this.refreshThemes();
  }

  async duplicateTheme(src: string, name: string) {
    const dest = await api.copyTheme(src, name);
    await this.refreshThemes();
    return dest;
  }

  /** Themes being moved to the Recycle Bin right now; the start screen leaves them out. */
  deleting = $state<string[]>([]);

  async deleteTheme(dir: string, name: string) {
    this.deleting = [...this.deleting, dir];
    this.notify(`Moving “${name}” to the Recycle Bin…`);
    try {
      await api.deleteTheme(dir);
      // A new theme may get the same folder name.
      this.#keepTaken(dir, []);
      await this.refreshThemes();
      this.notify(`“${name}” was moved to the Recycle Bin. Restore it from there if you change your mind.`);
    } catch (e) {
      this.notify(String(e), 'error');
    } finally {
      this.deleting = this.deleting.filter((d) => d !== dir);
    }
  }

  async createTheme(name: string) {
    const dest = await api.createThemeFromStarter(name);
    await this.makeGameFolders(dest);
    await this.refreshThemes();
    return dest;
  }

  // ---- editing -----------------------------------------------------------------------------

  /** Applies a transaction and records it for undo. Edits within a second on the same spot merge. */
  commit(label: string, changes: Change[], coalesce?: string) {
    const p = this.project;
    if (!p || !changes.length || this.heldByAi()) return;
    const by = this.acting;
    // The AI app was told this took too long: it must not change the theme after all.
    if (by === 'ai' && Date.now() >= this.aiUntil) return void (this.aiLate = true);
    changes = joinFills(changes);
    // A slow action (downloads, artwork) may finish after its theme was closed or another opened.
    if (!changes.every((c) => p.files.get(c.file.key) === c.file)) return;
    // Where each patch starts before applying, in the order applyChanges reports them.
    const byFile = new Map<string, number[]>();
    for (const c of changes) byFile.set(c.file.key, [...(byFile.get(c.file.key) ?? []), c.patch.start]);
    const pre = [...byFile].flatMap(([key, starts]) => starts.sort((a, b) => b - a).map((start) => ({ key, start })));
    this.#tilesSaved();
    let applied: Applied[];
    try {
      applied = applyChanges(p, changes);
    } catch (e) {
      if (!(e instanceof OverlapError)) throw e;
      this.notify(`Couldn't make the ${label}: ${e.message} Please report this.`, 'error');
      return;
    }
    const now = Date.now();
    const req = by === 'ai' ? this.aiReq : undefined;
    const last = this.undoStack[this.undoStack.length - 1];
    // Edits to the same spots within a moment (typing, dragging) merge into one undo step.
    const tail = last?.parts ? (last.parts.at(-1) ?? []) : (last?.applied ?? []);
    const same = tail.length === pre.length && pre.every((x, i) => tail[i].key === x.key && tail[i].start === x.start);
    if (coalesce && last && last.coalesce === coalesce && last.by === by && last.req === req && last.view === this.view && now - last.time < 1200) {
      // Other spots than the last edit's: the first one added the lines (a console's own value,
      // #89) or it had follow-ups (see #followUp). One undo step all the same.
      const merged: Applied[] = same ? applied.map((a, i) => ({ ...a, oldText: tail[i].oldText })) : applied;
      const step = last.parts || !same ? { applied: [], parts: [...(last.parts ?? [last.applied]).slice(0, same ? -1 : undefined), merged] } : { applied: merged };
      this.undoStack = [...this.undoStack.slice(0, -1), { ...last, ...step, time: now }];
    } else {
      this.#push({ label, applied, time: now, coalesce, view: this.view, tiles: this.tileLooks });
    }
    this.redoStack = [];
    this.rev++;
    this.#followUp();
  }

  /** Adds a step of whoever is acting now to the undo history. */
  #push(step: HistoryEntry) {
    const by = this.acting;
    const req = by === 'ai' ? this.aiReq : undefined;
    // An unsaved AI step that no longer fits still keeps autosave waiting.
    const gone = this.undoStack.slice(0, -199);
    const out = gone.filter((e) => e.by === 'ai' && !e.saved);
    if (out.length) this.aiLost = true;
    for (const e of out) if (e.req) this.lostReqs.push(e.req);
    if (gone.length && this.project) this.project.ownTiles.before = gone.at(-1)!.tiles;
    this.undoStack = [...this.undoStack.slice(-199), { ...step, ...(by ? { by } : {}), ...(req ? { req } : {}) }];
  }

  /**
   * What has to follow an edit for the theme to stay right (the made console backgrounds'
   * strength, #80), as part of the edit's undo step.
   */
  #followUp() {
    const p = this.project;
    for (let pass = 0; p && pass < 3; pass++) {
      const more = this.bgFollowUps();
      if (!more.length) return;
      const applied = applyChanges(p, more);
      const e = this.undoStack[this.undoStack.length - 1];
      this.undoStack = [...this.undoStack.slice(0, -1), { ...e, applied: [], parts: [...(e.parts ?? [e.applied]), applied], time: Date.now() }];
      this.rev++;
    }
  }

  /** Each console's own accent (#66) as lines for a fresh colours block in `design`'s colours. */
  perConsoleLines(design: Design) {
    const accents = this.project ? consoleAccents(this.project) : new Map<string, string>();
    if (!accents.size) return undefined;
    const v = designVars(design.palette) as Record<string, string>;
    return consoleAccentLines(accents, { accent: v.designAccent.slice(0, 6), bg: v.designBackground.slice(0, 6), bg2: v.designBackground2.slice(0, 6), panel: v.designPanel, selectedText: (v.designSelectedText ?? 'FFFFFF').slice(0, 6) });
  }

  /** Counts videos being made: only the newest one is kept (see makeMovingFile). */
  movingJob = 0;
  /** Counts presses of Surprise me: a newer press takes over from one still working (#74). */
  surpriseJob = 0;
  /** Goes up with each whole design picked: one still waiting for its copy or fonts gives way (#78). */
  designJob = 0;

  /**
   * Joins the last two undo steps into one, under `label`: an action that finished in two parts
   * (a design, then its moving background once the video was made).
   */
  joinLast(label: string) {
    const n = this.undoStack.length;
    if (n < 2) return;
    const [a, b] = this.undoStack.slice(-2);
    const parts = [...(a.parts ?? [a.applied]), ...(b.parts ?? [b.applied])];
    this.undoStack = [...this.undoStack.slice(0, -2), { label, applied: [], parts, time: Date.now(), ...byAll([a, b]) }];
  }

  /**
   * Runs several edits (each its own commit) and keeps them as one undo step. Each edit sees
   * the theme as the earlier ones left it.
   */
  group(label: string, fn: () => void) {
    const mark = this.undoStack.at(-1);
    fn();
    this.joinSince(mark, label);
  }

  /** Joins every undo step made after `mark` (the step that was last before) into one, under `label`. */
  joinSince(mark: HistoryEntry | undefined, label: string) {
    const at = mark ? this.undoStack.lastIndexOf(mark) + 1 : 0;
    // The mark is gone: what came after it can't be told, and joining everything would be worse.
    if (mark && !at) return;
    const added = this.undoStack.slice(at);
    if (added.length < 2) {
      if (added.length) this.undoStack = [...this.undoStack.slice(0, at), { ...added[0], label, coalesce: undefined }];
      return;
    }
    const parts = added.flatMap((e) => e.parts ?? [e.applied]);
    this.undoStack = [...this.undoStack.slice(0, at), { label, applied: [], parts, time: Date.now(), ...byAll(added) }];
  }

  /** Called before each change of a chat request (#3): notes how things were before its first one. @internal */
  beginRequest(id: string) {
    const p = this.project;
    if (!p || this.undoStack.at(-1)?.req === id) return;
    this.#reqBase = { id, project: p, src: new Map([...p.files].map(([key, f]) => [key, f.src])), undo: this.undoStack, redo: this.redoStack };
  }

  /**
   * Joins the newest steps of a chat request (#3) into one, under `label`. It only ever takes steps
   * marked with that request, so never one of the user's. When all of it together changed nothing
   * (a color set and put back), no step is left. @internal
   */
  joinRequest(id: string, label: string) {
    const p = this.project;
    let at = this.undoStack.length;
    while (at && this.undoStack[at - 1].req === id) at--;
    const added = this.undoStack.slice(at);
    if (!p || !added.length) return;
    const base = this.#reqBase;
    // A file made meanwhile and empty again counts as not there, as when saving.
    if (base?.id === id && base.project === p && base.undo.at(-1)?.tiles === added.at(-1)!.tiles && [...p.files].every(([key, f]) => (base.src.get(key) ?? '') === f.src)) {
      const same = base.undo.at(-1) === this.undoStack[at - 1];
      this.undoStack = same ? base.undo : this.undoStack.slice(0, at);
      // The theme is as it was, so what you could redo still fits.
      this.redoStack = same ? base.redo : [];
      this.forgetRecoveryIfClean();
      return;
    }
    const joined: HistoryEntry = added.length === 1 ? { ...added[0], label, coalesce: undefined } : { label, applied: [], parts: added.flatMap((e) => e.parts ?? [e.applied]), time: Date.now(), ...byAll(added) };
    this.undoStack = [...this.undoStack.slice(0, at), joined];
  }

  /** Where the step of a chat request (#3) is now. */
  requestStep(id: string): RequestStep {
    if (this.undoStack.at(-1)?.req === id) return 'done';
    if (this.redoStack.at(-1)?.req === id) return 'undone';
    if (this.undoStack.some((e) => e.req === id)) return 'done-below';
    return this.redoStack.some((e) => e.req === id) ? 'undone-below' : 'gone';
  }

  /** Undoes a chat request, only while it's the newest step. Returns whether it did. */
  undoRequest(id: string): boolean {
    if (this.requestStep(id) !== 'done') return false;
    const steps = this.undoStack;
    this.undo(true);
    return this.undoStack !== steps;
  }

  /** Puts an undone chat request back, only while it's the next step to redo. Returns whether it did. */
  redoRequest(id: string): boolean {
    if (this.redoStack.at(-1)?.req !== id) return false;
    const steps = this.redoStack;
    this.redo(true);
    return this.redoStack !== steps;
  }

  undo(quiet = false) {
    const p = this.project;
    const e = this.undoStack[this.undoStack.length - 1];
    if (!p || !e || this.heldByAi()) return;
    this.#tilesSaved();
    if (e.parts) {
      // Last edit first; the redo step replays them in the order they were made.
      const back = [...e.parts].reverse().map((part) => applyChanges(p, inverse(p, part)));
      this.undoStack = this.undoStack.slice(0, -1);
      this.redoStack = [...this.redoStack, { label: e.label, applied: [], parts: back.reverse(), time: 0, ...marks(e) }];
      this.rev++;
      this.forgetRecoveryIfClean();
      this.checkTaken();
      if (!quiet) this.notify(`Undid ${e.label}`);
      return;
    }
    const redo = applyChanges(p, inverse(p, e.applied));
    this.undoStack = this.undoStack.slice(0, -1);
    this.redoStack = [...this.redoStack, { label: e.label, applied: redo, time: 0, ...marks(e) }];
    this.rev++;
    this.forgetRecoveryIfClean();
    this.checkTaken();
    if (!quiet) this.notify(`Undid ${e.label}`);
  }

  redo(quiet = false) {
    const p = this.project;
    const e = this.redoStack[this.redoStack.length - 1];
    if (!p || !e || this.heldByAi()) return;
    this.#tilesSaved();
    if (e.parts) {
      const again = e.parts.map((part) => applyChanges(p, inverse(p, part)));
      this.redoStack = this.redoStack.slice(0, -1);
      this.undoStack = [...this.undoStack, { label: e.label, applied: [], parts: again, time: 0, ...marks(e) }];
      this.rev++;
      this.forgetRecoveryIfClean();
      this.checkTaken();
      if (!quiet) this.notify(`Redid ${e.label}`);
      return;
    }
    const undo = applyChanges(p, inverse(p, e.applied));
    this.redoStack = this.redoStack.slice(0, -1);
    this.undoStack = [...this.undoStack, { label: e.label, applied: undo, time: 0, ...marks(e) }];
    this.rev++;
    this.forgetRecoveryIfClean();
    this.checkTaken();
    if (!quiet) this.notify(`Redid ${e.label}`);
  }

  /** The made console backgrounds' strength is worked out by the app (#80): says so instead of changing it. */
  private strengthIsAutomatic(): void {
    this.notify('ChannelCraft sets how strongly made console backgrounds show, so text stays easy to read. To hide them, use Remove made backgrounds in Presets.');
  }

  /**
   * Sets an element property in the current view. When the winning value is a single `${var}`,
   * the variable is edited unless `literal` is set, so colour sets keep working.
   */
  setProp(elementName: string, prop: string, value: string, opts: { literal?: boolean; coalesce?: string } = {}) {
    const el = this.currentView?.elements.get(elementName);
    const res = this.res;
    if (!el || !res) return;
    if (elementName === BGS_NAME && prop === 'opacity') return this.strengthIsAutomatic();
    if (this.gameEditing) {
      this.gameSet(`${propLabel(prop).toLowerCase()} of ${elementLabel(elementName)}`, [{ name: elementName, type: el.type, props: { [prop]: value } }], opts.coalesce ?? `${elementName}.${prop}`);
      return;
    }
    const history = el.history.get(prop);
    // Outside "only this console", the shared definition is the one to follow (or link through).
    const basis = this.consoleOnly ? el.props.get(prop) : (sharedIn(history) ?? el.props.get(prop));
    const scope = this.consoleOnly ? `@${this.consoleTheme}` : '';
    const forConsole = this.consoleOnly ? ` for ${this.consoleName}` : '';
    const v = basis ? varRef(basis.raw) : null;
    if (v && res.vars.has(v) && !opts.literal) {
      if (this.consoleOnly && v === 'designAccent') return this.setVar(v, value);
      const change = this.varChange(v, value);
      if (!change) return;
      this.commit(`change of ${humanize(v)}${forConsole}`, [change], `var.${v}${scope}`);
      this.warnShadowed(res.varHistory.get(v));
      return;
    }
    const changes = this.#propEdits(el, prop, value);
    if (!changes.length) return;
    this.commit(`${propLabel(prop).toLowerCase()} of ${elementLabel(elementName)}${forConsole}`, changes, (opts.coalesce ?? `${elementName}.${prop}`) + scope);
    if (!PLACES.includes(prop)) this.warnShadowed(history);
  }

  get consoleTheme(): string {
    return this.settings.system.theme || this.settings.system.name;
  }

  get consoleName(): string {
    return this.settings.system.fullName || this.consoleTheme;
  }

  /** The change that sets a variable: the shared value, or the preview console's own one. */
  /** @internal */
  varChange(name: string, value: string): Change | null {
    const res = this.res;
    if (!res) return null;
    const history = res.varHistory.get(name);
    if (this.consoleOnly) {
      const own = overrideIn(history, this.consoleTheme);
      return own ? setTextChange(own.file, own.node, value) : addConsoleVar(res, name, this.consoleTheme, value);
    }
    const shared = sharedIn(history) ?? res.vars.get(name);
    return shared ? setTextChange(shared.file, shared.node, value) : null;
  }

  /** The change that sets a property literally: the shared value, or the preview console's own one. */
  private propChange(el: ResolvedElement, prop: string, value: string): Change | null {
    const history = el.history.get(prop);
    if (this.consoleOnly) {
      const own = overrideIn(history, this.consoleTheme);
      return own ? setTextChange(own.file, own.node, value) : addConsoleProp(el, this.view, prop, this.consoleTheme, value);
    }
    return sharedPropChange(el, this.view, prop, value);
  }

  /**
   * The changes for setting a property. On "All consoles", a part this console has its own place or
   * size for is moved together with the shared one, just as far (#89): what you see follows the
   * mouse, and the other consoles don't jump to this console's spot.
   */
  #propEdits(el: ResolvedElement, prop: string, value: string): Change[] {
    const history = el.history.get(prop);
    const own = !this.consoleOnly && PLACES.includes(prop) ? overrideIn(history, this.consoleTheme) : undefined;
    const from = own && el.props.get(prop)?.node === own.node ? parsePair(own.value) : null;
    const to = parsePair(value);
    if (own && from && to) {
      const shared = sharedIn(history);
      const base = parsePair(shared?.value);
      const least = prop === 'pos' ? -Infinity : 0.005;
      const next = base?.map((v, i) => (v === 0 && prop !== 'pos' ? 0 : Math.max(least, Math.round((v + to[i] - from[i]) * 10000) / 10000)));
      // No shared place yet: the others get this one, instead of nothing happening there.
      const rest = shared && !next ? null : sharedPropChange(el, this.view, prop, next ? next.map(fmtNum).join(' ') : value);
      return [setTextChange(own.file, own.node, value), ...(rest ? [rest] : [])];
    }
    const change = this.propChange(el, prop, value);
    return change ? [change] : [];
  }

  /** Says so when some of these changes don't show on the preview console, which has its own values. @internal */
  warnOwnValues(updates: Record<string, Record<string, string>>) {
    for (const [name, props] of Object.entries(updates))
      for (const prop of Object.keys(props)) {
        const history = PLACES.includes(prop) ? undefined : this.currentView?.elements.get(name)?.history.get(prop);
        if (overrideIn(history, this.consoleTheme)) return this.warnShadowed(history);
      }
  }

  /**
   * Things RetroBat keeps once for every console (#89): refused while changes go to one console
   * only, instead of quietly changing all of them. @internal
   */
  everyConsole(what: string): boolean {
    if (!this.consoleOnly || this.gameEditing) return false;
    this.notify(`${what} are shared by every console. Switch to “All consoles” at the top to change them.`, 'error');
    return true;
  }

  /** A new part's lines: on one console only while changes go there (#89). @internal */
  partBody(body: string): string {
    return this.consoleOnly && !this.gameEditing ? `${body.replace(/<visible>[^<]*<\/visible>\n?/g, '').trimEnd()}\n${onlyOnConsole(this.consoleTheme)}` : body;
  }

  /** Tells the user when a shared edit doesn't show because the preview console has its own value. */
  private warnShadowed(history: Source[] | undefined) {
    if (!this.consoleOnly && overrideIn(history, this.consoleTheme)) {
      this.notify(`${this.consoleName} has its own value here, so it still looks the same on ${this.consoleName}. Every other console changed.`);
    }
  }

  /** Everything the preview console has its own value for (colours, and properties on this screen). */
  get consoleValues(): ConsoleValue[] {
    return this.res ? consoleValues(this.res, this.view, this.consoleTheme) : [];
  }

  /** Removes a TV shape's own value (#71), so that shape uses the shared one again. */
  clearShapeValue(def: PropDef) {
    this.commit(`${shapeName(this.settings.ratio)}'s own ${propLabel(def.name).toLowerCase()}`, [{ file: def.file, patch: patchRemoveNode(def.file.doc, def.node) }]);
  }

  /** Removes console-only values, so the console goes back to the shared ones. */
  clearConsoleValues(values: ConsoleValue[]) {
    if (!values.length) return;
    this.commit(
      values.length === 1 ? `${this.consoleName}'s own ${values[0].kind === 'var' ? humanize(values[0].name) : propLabel(values[0].name).toLowerCase()}` : `${this.consoleName}'s own values`,
      values.map((v) => ({ file: v.def.file, patch: patchRemoveNode(v.def.file.doc, v.def.node) })),
    );
  }

  /** Changes built for setting `props` on an element (literal values, never through variables). */
  /** @internal */
  propChanges(elementName: string, props: Record<string, string>): Change[] {
    const el = this.currentView?.elements.get(elementName);
    if (!el) return [];
    const changes: Change[] = [];
    for (const [prop, value] of Object.entries(props)) {
      changes.push(...this.#propEdits(el, prop, value));
    }
    return changes;
  }

  // ---- one game's own look ----------------------------------------------------------------

  /** Why "only this game" can't be used on this screen right now, or null when it can. */
  get gameOnlyBlocker(): string | null {
    const res = this.res;
    if (this.screenFile !== 'theme.xml') return 'Loading screens show no game.';
    if (!res || !isGameListView(res, this.view)) return 'Only the game-list screens that show one game at a time (detailed, video, grid and game carousel) can look different for each game.';
    if (!this.currentGame?.path) return 'Needs one of your own games in the preview: pick a console that has games, with “Real artwork” on in Settings.';
    const target = this.gameFilePath();
    if (!target) return 'ChannelCraft can’t tell where this theme keeps a game’s own file (its per-game path never names the game).';
    if (this.project && !this.project.isInside(target)) return 'This theme keeps its per-game files outside its own folder (a theme option may move them to _bobmedia), so ChannelCraft can’t write them.';
    return null;
  }

  /** Edits are going to the current game's own file. */
  get gameEditing(): boolean {
    return this.gameOnly && !this.gameOnlyBlocker;
  }

  /** Where changes really go right now. "Only this game" counts only while a game can be changed (#96). */
  get changesGoTo(): 'all' | 'console' | 'game' {
    return this.gameEditing ? 'game' : this.consoleOnly ? 'console' : 'all';
  }

  /** "Only this game" is chosen on a game list, but there's no game to change: it comes back with one (#96). */
  get gameWaiting(): boolean {
    return this.gameOnly && this.screenFile === 'theme.xml' && !!this.res && isGameListView(this.res, this.view) && !!this.gameOnlyBlocker;
  }

  get gameName(): string {
    return this.currentGame?.name || 'this game';
  }

  /** The current game's own file, if it has one for this screen (not a console's shared fallback). */
  get gameFile(): ThemeFile | null {
    const info = this.res?.perGame.get(this.view);
    return info?.file && isOwnGamePath(info.file.abs, info.stem) ? info.file : null;
  }

  /** A shared file RetroBat uses for games without their own (e.g. a console's _default/theme.xml). */
  get gameSharedFile(): ThemeFile | null {
    const info = this.res?.perGame.get(this.view);
    return info?.file && !isOwnGamePath(info.file.abs, info.stem) ? info.file : null;
  }

  /** Games of the preview console that have their own file for this screen. */
  get gamesWithOwnLook(): { index: number; name: string }[] {
    this.rev;
    const p = this.project;
    const info = this.res?.perGame.get(this.view);
    if (!p || !info) return [];
    const out: { index: number; name: string }[] = [];
    this.currentGames.forEach((g, index) => {
      const stem = romStem(g.path);
      const f = this.ownFileFor(info, stem);
      if (f?.doc.root && elements(f.doc.root).length) out.push({ index, name: g.name || stem });
    });
    return out;
  }

  /** The screen's layers top first, as RetroBat draws them (zIndex, then later in the files on top). */
  get layers(): ResolvedElement[] {
    const v = this.currentView;
    if (!v) return [];
    return [...v.elements.values()].filter((e) => e.type !== 'gameextras').sort((a, b) => zOf(b) - zOf(a) || b.order - a.order);
  }

  // ---- clipboard ----

  /** @internal */
  clipboard: { type: string; name: string; props: Record<string, string>; fromTheme: Record<string, string> }[] = [];

  /** The theme's design background colour (RRGGBB), when it has one. */
  get designBackground(): string | null {
    return this.designColours()?.bg.slice(0, 6) ?? null;
  }

  // ---- history ----

  get history() {
    return { done: this.undoStack.map((e) => e.label), undone: [...this.redoStack].reverse().map((e) => e.label) };
  }

  /** Undoes or redoes until `count` steps are applied. */
  jumpTo(count: number) {
    if (this.heldByAi()) return;
    this.#jumping = true;
    try {
      while (this.undoStack.length > count && this.undoStack.length) this.undo(true);
      while (this.undoStack.length < count && this.redoStack.length) this.redo(true);
    } finally {
      this.#jumping = false;
    }
    this.checkTaken();
  }

  /** Colours and other variables are read once for the whole theme, so they can't differ per game. */
  /** @internal */
  sharedOnly(what: string): boolean {
    if (!this.gameEditing) return false;
    this.notify(`${what} are shared by every game. Switch to “All games” to change them, or select a part and change it for ${this.gameName} only.`, 'error');
    return true;
  }

  /**
   * The change that sets designAccentText (the accent as small text) from the theme's colours,
   * with `now` overriding some of them; null when nothing changes or it isn't a design theme.
   */
  accentTextChange(now: Record<string, string> = {}): Change | null {
    const res = this.res;
    const v = (n: string) => (now[n] ?? (res ? (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n))?.value : '') ?? '').trim();
    const accent = v('designAccent');
    if (!/^[0-9a-fA-F]{6}/.test(accent)) return null;
    const bg = /^[0-9a-fA-F]{6}/.test(v('designBackground')) ? v('designBackground') : '000000';
    const bg2 = /^[0-9a-fA-F]{6}/.test(v('designBackground2')) ? v('designBackground2') : bg;
    const panel = /^[0-9a-fA-F]{6}/.test(v('designPanel')) ? v('designPanel') : 'FFFFFF14';
    return this.designVarChange('designAccentText', `${accentForText(accent, bg, bg2, panel)}FF`);
  }

  setVar(name: string, value: string) {
    if (this.sharedOnly('Colors and theme values')) return;
    if (name === STRENGTH_VAR) return this.strengthIsAutomatic();
    // A console's own accent (only this console) gets its readable text shade next to it (#66).
    const base = this.consoleOnly && name === 'designAccent' && this.res && this.project ? accentBase(this.res) : null;
    if (base && accentInput(value)) {
      const changes = consoleAccentChanges(this.project!, this.consoleTheme, accentInput(value), base);
      if (changes.length) this.commit(`change of ${humanize(name)} for ${this.consoleName}`, changes, `var.${name}@${this.consoleTheme}`);
      return;
    }
    const change = this.varChange(name, value);
    if (!change) return;
    // The accent's text shade follows the colours it is worked out from (#45).
    const follows = ['designAccent', 'designBackground', 'designBackground2', 'designPanel'].includes(name) && !this.consoleOnly && this.res?.vars.has('designAccentText');
    const shade = follows ? this.accentTextChange({ [name]: value }) : null;
    // Each console's own accent keeps a readable text shade on new backgrounds (#66).
    const shared = !this.consoleOnly && this.project && this.res && ['designBackground', 'designBackground2', 'designPanel'].includes(name) ? accentBase(this.res) : null;
    const perConsole = shared ? consoleAccentTextChanges(this.project!, shared, this.sharedColoursNow({ [name]: value })) : [];
    if (perConsole.length) {
      this.commit(`change of ${humanize(name)}`, [change, ...(shade ? [shade] : []), ...perConsole], `var.${name}`);
      this.warnShadowed(this.res?.varHistory.get(name));
      return;
    }
    this.commit(`change of ${humanize(name)}${this.consoleOnly ? ` for ${this.consoleName}` : ''}`, shade ? [change, shade] : [change], `var.${name}${this.consoleOnly ? `@${this.consoleTheme}` : ''}`);
    this.warnShadowed(this.res?.varHistory.get(name));
  }

  removeProp(elementName: string, prop: string) {
    const el = this.currentView?.elements.get(elementName);
    const history = el?.history.get(prop);
    // Only the one for where changes go (#89): this console's own value, or the shared one.
    const def = this.gameEditing ? history?.findLast((d) => d.file === this.gameFile) : this.consoleOnly ? overrideIn(history, this.consoleTheme) : (sharedIn(history) ?? el?.props.get(prop));
    if (!def && this.gameEditing) {
      if (el?.props.has(prop)) this.notify(`${this.gameName} has no value of its own here. Switch to “All games” to remove it everywhere.`);
      return;
    }
    if (!def) {
      if (el?.props.has(prop)) this.notify(`${this.consoleName} has no value of its own here. Switch to “All consoles” to remove it everywhere.`);
      return;
    }
    this.commit(`removing ${propLabel(prop).toLowerCase()}`, [{ file: def.file, patch: patchRemoveNode(def.file.doc, def.node) }]);
    if (!this.gameEditing) this.warnShadowed(history);
  }

  addElement(type: string) {
    const p = this.project;
    const res = this.res;
    if (!p || !res) return;
    // On the Screen overlay a clock is RetroBat's own one, a <text name="clock"> (#58).
    const screenClock = type === 'clock' && this.view === 'screen' && !this.gameEditing ? itemsFor('screen').find((i) => i.id === 'clock') : undefined;
    if (screenClock) return this.addLibraryItem(screenClock);
    // Named in the words Simple mode uses (a ninepatch is a "Panel"), and never `label`: that's the
    // loading screens' text, and every added text used to be called "Loading text" (#21).
    const name = uniqueName(res, this.view, ({ ninepatch: 'panel', image: 'picture' } as Record<string, string>)[type] ?? type);
    // On top of everything on the screen, in its emptiest spot (the clock keeps its corner).
    const here = [...(this.currentView?.elements.values() ?? [])];
    const body = placeNew(STARTER_PROPS[type] ?? '<pos>0.4 0.4</pos>\n<size>0.2 0.2</size>', here, type === 'clock');
    if (this.gameEditing) {
      if (this.gameSet(`adding ${typeLabel(type).toLowerCase()}`, [{ name, type, props: {}, extra: true, body }])) this.selected = name;
      return;
    }
    this.commit(`adding ${typeLabel(type).toLowerCase()}`, [addElementChange(p, res, this.view, type, name, this.partBody(body))]);
    this.selected = name;
  }

  /**
   * Adds a ready-made element that reads RetroBat's data. A native element that's already on the
   * screen is selected (and shown, if hidden) instead of added twice.
   */
  addLibraryItem(item: LibraryItem) {
    const p = this.project;
    const res = this.res;
    if (!p || !res) return;
    const existing = this.currentView?.elements.get(item.name);
    if (existing && item.native) {
      this.selected = item.name;
      const vis = existing.props.get('visible')?.value.trim().toLowerCase();
      if (vis === 'false' || vis === '0') {
        // One the design left out may have no place of its own: RetroBat would draw it over the
        // whole screen, in the way of everything under it (#88). It gets the usual one.
        const has = (...keys: string[]) => keys.some((k) => existing.props.has(k));
        const placed = has('pos') && has('size', 'maxSize', 'minSize') ? [] : [...placeNew(item.body, [...(this.currentView?.elements.values() ?? [])]).matchAll(/<(\w+)>([^<]*)<\/\1>/g)];
        const usual: Record<string, string> = Object.fromEntries(placed.map((m) => [m[1], m[2]]).filter(([k]) => !has(k)));
        const shared = sharedIn(existing.history.get('visible'))?.value.trim().toLowerCase();
        if (this.consoleOnly && !this.gameEditing && (shared === 'false' || shared === '0')) {
          // Shown on this console only (#89), in a place every console has: it isn't left without
          // one when it's shown on the others later.
          const place = Object.entries(usual).map(([k, v]) => sharedPropChange(existing, this.view, k, v)).filter((c): c is Change => !!c);
          this.commit(`showing ${item.label.toLowerCase()} for ${this.consoleName}`, [...place, ...this.#propEdits(existing, 'visible', 'true')]);
        } else this.setProps(item.name, { ...usual, visible: 'true' });
        this.notify(`${item.label} was hidden on this screen; it's visible again`);
      } else {
        this.notify(`${item.label} is already on this screen, so it's selected`);
      }
      return;
    }
    const name = item.native ? item.name : uniqueName(res, this.view, item.name);
    // On top and in the emptiest spot, like every other new part (#88): behind the design's own
    // parts it couldn't be clicked or moved. Backgrounds stay behind, and lists keep their place.
    const size = parsePair(item.body.match(/<(?:size|maxSize)>([^<]*)</)?.[1]);
    const places = !item.placed && !!size && !(size[0] >= 0.9 && size[1] >= 0.9) && !LISTS.includes(item.type) && this.view !== 'screen';
    const body = places ? placeNew(item.body, [...(this.currentView?.elements.values() ?? [])]) : item.body;
    if (this.gameEditing) {
      if (this.gameSet(`adding ${item.label.toLowerCase()}`, [{ name, type: item.type, props: {}, extra: !item.native, body }])) this.selected = name;
      return;
    }
    this.commit(`adding ${item.label.toLowerCase()}`, [addElementChange(p, res, this.view, item.type, name, this.partBody(body), !item.native)]);
    this.selected = name;
  }

  // ---- featured games: one real game's video and cover together on the system screen ----

  showFeatured = $state(false);
  showMediaCheck = $state(false);

  // ---- theme health check (editor/health.ts) ----

  showHealth = $state(false);
  /** The Save as my design dialog. */
  showSaveDesign = $state(false);
  /** Make a palette from a picture (#73): the picture picked, while its dialog is open. */
  picturePalette = $state.raw<PicturePick | null>(null);
  /** A picture is being picked or read for a palette (the picker opens once at a time). */
  picturePicking = $state(false);
  /** The Publish to the gallery dialog. */
  showPublish = $state(false);
  /** The Export for ES-DE dialog (#49). */
  showEsde = $state(false);
  /** What the check opened before (Try it in RetroBat, Export), to carry on with. */
  healthThen = $state.raw<{ label: string; run: () => void } | null>(null);
  /** Issues ignored on purpose, by theme folder. */
  healthIgnored = $state.raw<Record<string, string[]>>(readJson('ccs.healthIgnore'));

  /** Everything the check finds, ignored ones included. Worked out only while something reads it. */
  healthAll = $derived.by<HealthIssue[]>(() => {
    this.rev;
    const p = this.project;
    const res = this.themeRes;
    if (!p || !res) return [];
    fontCharsState.loaded;
    // Long names are measured in the theme's fonts once they have loaded.
    fontState.loaded;
    return checkTheme(p, res, this.env, charsOf, { measure: measureText });
  });

  healthIssues = $derived(this.healthAll.filter((i) => !(this.healthIgnored[this.project?.dir ?? ''] ?? []).includes(i.key)));

  /** Check theme shows only what doesn't fit on the TV shape the preview shows (#71, from its pill). */
  healthShape = $state(false);

  /**
   * What doesn't fit on the TV shape the preview shows but does on 16:9 (#71), ignored ones
   * included: the fit checks at this shape, less the ones 16:9 has too. Empty on 16:9.
   */
  shapeAll = $derived.by<HealthIssue[]>(() => {
    const p = this.project;
    const here = this.healthAll;
    if (!p || this.settings.ratio === '16/9' || !here.length) return [];
    const settings = { ...($state.snapshot(this.settings) as PreviewSettings), ratio: '16/9' as const };
    const wideRes = resolveTheme(p, { settings, esHome: this.root?.esHome ?? '', resourcesDir: this.root?.resourcesDir ?? '', game: this.currentGame }, 'theme.xml');
    const wide = checkTheme(p, wideRes, { ...this.env, settings }, charsOf, { measure: measureText });
    // Fixes here are written for this shape only (#71), so 16:9 stays as it is.
    return withShapeFixes(shapeOnly(here, wide), this.settings.ratio, (f) => !!this.res?.perGameFiles.has(f));
  });

  shapeIssues = $derived(this.shapeAll.filter((i) => !(this.healthIgnored[this.project?.dir ?? ''] ?? []).includes(i.key)));

  /** What a finished theme usually has and this one doesn't (#94), what you don't want included. */
  missingAll = $derived.by<MissingThing[]>(() => {
    this.rev;
    const p = this.project;
    const res = this.themeRes;
    if (!p || !res) return [];
    // What one game has or hides in its own file says nothing about the theme.
    return missingFrom(ownLook(res, this.consoleTheme) ? resolveTheme(p, { ...this.env, game: undefined }, 'theme.xml') : res);
  });

  missing = $derived(this.missingAll.filter((m) => !(this.healthIgnored[this.project?.dir ?? ''] ?? []).includes(m.key)));

  addMissing = addMissing;

  /** Things the theme lacks because you deleted them (#94), by theme folder: an AI asks before it puts them back. */
  taken = $state.raw<Record<string, string[]>>(readJson('ccs.taken'));

  /** @internal */
  noteTaken(keys: string[]) {
    const dir = this.project?.dir;
    if (!dir) return;
    this.#keepTaken(dir, [...new Set([...(this.taken[dir] ?? []), ...keys])]);
  }

  /** Many undo steps at once: what you deleted is looked at after the last one. */
  #jumping = false;

  /** Deleted things that are back, by undoing or adding: undoing that makes them deleted by you again. */
  #takenBack: Record<string, string[]> = {};

  /** Forgets that you deleted what the theme has again. @internal */
  checkTaken() {
    if (this.#jumping) return;
    const dir = this.project?.dir;
    const known = dir ? [...new Set([...(this.taken[dir] ?? []), ...(this.#takenBack[dir] ?? [])])] : [];
    if (!dir || !known.length) return;
    const lacks = new Set(this.missingAll.flatMap(places));
    this.#takenBack[dir] = known.filter((k) => !lacks.has(k));
    this.#keepTaken(dir, known.filter((k) => lacks.has(k)));
  }

  /** Whether you deleted it yourself, from one of the screens it isn't on. */
  tookOff(m: MissingThing): boolean {
    const mine = this.taken[this.project?.dir ?? ''] ?? [];
    return places(m).some((p) => mine.includes(p));
  }

  #keepTaken(dir: string, keys: string[]) {
    if (keys.join() === (this.taken[dir] ?? []).join()) return;
    const { [dir]: _, ...others } = this.taken;
    this.taken = keys.length ? { ...others, [dir]: keys } : others;
    writePref('ccs.taken', JSON.stringify(this.taken));
  }

  /** Hides an issue for this theme (or shows it again), remembered on this PC. */
  ignoreHealth(issue: { key: string }, on = true) {
    const dir = this.project?.dir;
    if (!dir) return;
    const had = (this.healthIgnored[dir] ?? []).filter((k) => k !== issue.key);
    this.healthIgnored = { ...this.healthIgnored, [dir]: on ? [...had, issue.key] : had };
    writePref('ccs.healthIgnore', JSON.stringify(this.healthIgnored));
  }

  /** Shows every ignored issue of this theme again. */
  unignoreHealth(keys?: string[]) {
    const dir = this.project?.dir;
    if (!dir) return;
    const { [dir]: had, ...rest } = this.healthIgnored;
    // Only these (#71: the ones Check theme counted for one TV shape), or all of them.
    const left = keys ? (had ?? []).filter((k) => !keys.includes(k)) : [];
    this.healthIgnored = left.length ? { ...rest, [dir]: left } : rest;
    writePref('ccs.healthIgnore', JSON.stringify(this.healthIgnored));
  }

  /** The featured-game choices and pairs saved in this theme. */
  get featured(): FeaturedState {
    this.rev;
    return readFeatured(this.project?.fileAt(FEATURED_FILE)?.src);
  }

  // ---- design artwork follows the design colours ----

  /** What the design artwork on disk was drawn with, per theme folder. */
  #arts = new Map<string, ArtFolders>();
  /** @internal */
  artOf(dir: string): ArtFolders {
    let art = this.#arts.get(dir);
    if (!art) this.#arts.set(dir, (art = new ArtFolders()));
    return art;
  }
  /** Opening a theme: artwork that wasn't put back as saved the last time (a crash, or closed too quickly) is drawn again. */
  #openArt(p: ThemeProject) {
    const dir = p.dir;
    const wrong = artLeft(dir);
    bringGone(p, wrong);
    this.#arts.set(dir, new ArtFolders(wrong));
    this.changedArt.clear();
    for (const f of wrong) this.changedArt.set(f, Date.now());
    if (wrong.some((f) => f.startsWith(`${MADE_DIR}/`))) this.redraws.logos.unsure(dir);
    if (wrong.some((f) => f.startsWith(`${BGS_DIR}/`))) this.redraws.backgrounds.unsure(dir);
  }

  /** The image grid's tile style on this screen ('' for one ChannelCraft didn't make), or null without a grid. */
  get tileStyle(): string | null {
    const v = this.currentView;
    if (!v || ![...v.elements.values()].some((e) => e.type === 'imagegrid')) return null;
    return tileStyleOfPath(v.elements.get('default')?.props.get('backgroundImage')?.value) ?? '';
  }

  /**
   * Redraws the artwork a design theme uses (background, panels, tiles, badges) when what it's drawn
   * with changes, from a palette, the Colours tab or undo, so the picture never keeps the old look.
   * The first call for a theme only notes what the artwork was drawn with.
   */
  syncDesignArt() {
    const p = this.project;
    for (const r of Object.values(this.redraws)) r.sync();
    if (!p) return;
    void this.videosBack();
    const jobs = this.designArtNow()?.jobs ?? [];
    const now = this.#artNow;
    // What is being drawn is out of date: the rest of it isn't drawn any more (#90).
    if (now && !jobs.some((j) => j.dir === now.job.dir && j.key === now.job.key)) now.stop = true;
    if (jobs.length) {
      const art = this.artOf(p.dir);
      if (!art.looked) {
        art.looked = true;
        for (const j of jobs) if (art.key(j.dir) === undefined) art.know(j.dir, j.key);
      }
      art.coloured(!!this.designColours(), jobs, () => this.ownTileJobs());
      const wrong = jobs.filter((j) => art.key(j.dir) !== j.key);
      for (const j of wrong) if (!this.changedArt.has(j.dir)) noteArt(this, j.dir);
      // While it's drawing, what else is wrong is drawn next.
      if (wrong.length && (!this.#artRun || now?.stop)) this.#artSoon(p);
    }
    this.tidyArt();
  }

  #artTimer: ReturnType<typeof setTimeout> | null = null;
  #artWaiting: (() => Promise<void>) | null = null;
  #artDrawing: Promise<void> = Promise.resolve();
  /** Set while artwork is being drawn again; another one (or null) ends that. */
  #artRun: object | null = null;
  #artNow: { job: ArtJob; stop: boolean } | null = null;
  #artHeld = 0;

  #artSoon(p: ThemeProject) {
    if (this.#artTimer) clearTimeout(this.#artTimer);
    this.#artWaiting = () => this.#drawWrong(p);
    this.#artTimer = setTimeout(() => (this.#artHeld ? this.#artSoon(p) : void this.#drawArt()), 350);
  }

  #drawArt() {
    if (this.#artTimer) clearTimeout(this.#artTimer);
    this.#artTimer = null;
    const draw = this.#artWaiting;
    this.#artWaiting = null;
    if (draw) this.#artDrawing = this.#artDrawing.then(draw).catch(() => {});
    return this.#artDrawing;
  }

  /** Draws the artwork that isn't as the theme has it now, the screen being looked at first; or only that in `only`. */
  async #drawWrong(p: ThemeProject, only?: string[]) {
    const run = (this.#artRun = {});
    const tried = new Set<string>();
    try {
      // Changed again meanwhile: that waits a moment for the next change, then all of it is drawn.
      while (this.project === p && this.#artRun === run && (only || !this.#artWaiting)) {
        const art = this.artOf(p.dir);
        const wrong = (this.designArtNow()?.jobs ?? []).filter((j) => art.key(j.dir) !== j.key && !tried.has(`${j.dir}|${j.key}`) && (!only || only.includes(j.dir)));
        const shown = `_inc/ccs/${appliedDesign(p, this.view)?.id}`;
        const job = wrong.find((j) => j.dir === shown) ?? wrong[0];
        if (!job) break;
        tried.add(`${job.dir}|${job.key}`);
        const now = (this.#artNow = { job, stop: false });
        const wrote = await this.writeArt(job.dir, job.files(), () => !now.stop);
        this.#artNow = null;
        if (!now.stop && this.project === p) art.know(job.dir, job.key, wrote);
      }
    } finally {
      this.#artNow = null;
      if (this.#artRun === run) this.#artRun = null;
    }
    if (this.project === p) this.tidyArt();
  }

  /** While an action writes artwork before the step that goes with it, nothing draws over it; call what this gives after. @internal */
  holdArt(): () => void {
    this.#artHeld++;
    let held = true;
    return () => {
      if (held) this.#artHeld--;
      held = false;
    };
  }

  /**
   * An action wrote this artwork and just made its step: what each folder was drawn with. If the
   * colors were changed meanwhile, that isn't what the theme has now, and it is drawn again. @internal
   */
  artWritten(drawn: Map<string, string>) {
    if (!this.project) return;
    const art = this.artOf(this.project.dir);
    // Drawn over meanwhile: then it's known what with.
    for (const [dir, key] of drawn) if (!art.key(dir)) art.know(dir, key);
  }

  /** With nothing unsaved, only artwork that isn't as saved yet has to be put right later. @internal */
  tidyArt() {
    const p = this.project;
    if (!p || !this.changedArt.size || p.dirtyFiles.length) return;
    const wrong = new Set(this.savedArtJobs().map((j) => j.dir));
    for (const dir of [...this.changedArt.keys()]) if (!wrong.has(dir)) this.changedArt.delete(dir);
    setArtLeft(p.dir, [...this.changedArt.keys()]);
  }

  /**
   * Draws the design artwork in these folders again as the theme is now: an AI's change wrote it
   * and then didn't go through. Waits until it's there. @internal
   */
  redrawArt(dirs: string[]): Promise<void> {
    const p = this.project;
    return (this.#artDrawing = this.#artDrawing.then(() => (p ? this.#drawWrong(p, dirs) : undefined)).catch(() => {}));
  }

  #videos: Promise<void> = Promise.resolve();
  /** Moving background videos that a save cleaned up and undo went back to are in the folder after this (#92). @internal */
  videosBack(): Promise<void> {
    const p = this.project;
    if (p?.goneMoving.size) this.#videos = this.#videos.then(() => putVideosBack(this, p)).catch(() => {});
    return this.#videos;
  }

  /** Finishes artwork, made logos and made backgrounds still waiting to be redrawn, so a copy of the theme has the right ones (#78). */
  async settleArt() {
    await this.videosBack();
    // Changed again while it was drawn: once more (not for ever, while a color is being dragged).
    for (let i = 0; i < 5 && (!i || this.#artWaiting); i++) await Promise.all([this.#drawArt(), ...Object.values(this.redraws).map((r) => r.settle())]);
  }

  /** Artwork going back to the saved look after closing without saving (see putArtBack). @internal */
  artBack: Promise<void> = Promise.resolve();

  /**
   * Closing without saving (#86, #90): the artwork that isn't as the saved theme has it is drawn
   * again, so its folder matches what was saved. What to draw is worked out now, so the theme can be
   * closed straight after. Null when there's nothing to do. What isn't put back by the time the app
   * closes is drawn when the theme is opened again (#openArt).
   */
  putArtBack(): Promise<void> | null {
    const p = this.project;
    const jobs = this.savedArtJobs();
    this.changedArt.clear();
    if (!p) return null;
    let wrong = jobs.map((j) => j.dir);
    setArtLeft(p.dir, wrong);
    // Anything waiting to be drawn, or being drawn, is in the look that is being dropped.
    if (this.#artTimer) clearTimeout(this.#artTimer);
    this.#artTimer = null;
    this.#artWaiting = null;
    this.#artRun = null;
    if (this.#artNow) this.#artNow.stop = true;
    if (!jobs.length) return null;
    const before = [this.artBack, this.#artDrawing, ...Object.values(this.redraws).map((r) => r.drop())];
    const right = (dir: string) => setArtLeft(p.dir, (wrong = wrong.filter((d) => d !== dir)));
    const back = (async () => {
      await Promise.all(before);
      await this.artWrite;
      // Its files were replaced by another program: how they were saved here no longer counts.
      const replaced = !!(await api.changedFiles(p.dir).catch(() => []))?.length;
      const art = this.artOf(p.dir);
      for (const j of jobs) {
        if ('files' in j) {
          // Drawn as the theme has it when it's opened again.
          if (replaced) continue;
          const end = art.begin(j.dir);
          const wrote = await this.putArt(p, j.dir, j.files());
          end(true);
          if (!wrote) continue;
          art.know(j.dir, j.key);
          right(j.dir);
        }
        // If it couldn't be put back, opening the theme again draws it.
        else if (!replaced && (await j.put())) {
          j.redrawer.forget(p.dir);
          right(j.dir);
        }
      }
    })().catch(() => {});
    this.artBack = back;
    return back;
  }

  /** The theme's files were replaced: what its artwork was drawn with isn't known any more. */
  forgetArt(dir: string) {
    this.#arts.delete(dir);
    setArtLeft(dir, []);
    for (const r of Object.values(this.redraws)) r.forget(dir);
    forgetFiles(dir);
  }

  /** Sets of made logos or backgrounds being drawn now (see making in editor/made.ts). */
  makingSets = 0;

  /**
   * The console logos (#75) and backgrounds (#80) the app drew: drawn again when the colours or
   * heading font they're drawn with change.
   */
  redraws = {
    logos: new Redrawer(this, () => this.madeLogosPath()?.slice(2) ?? null, () => this.logosKey(), (still) => this.redrawMadeLogos(still)),
    backgrounds: new Redrawer(this, () => this.madeBgsPath()?.slice(2) ?? null, () => this.bgsKey(), (still) => this.redrawMadeBgs(still)),
  };

  // ---- depth (see theme/depth.ts) ----

  /** This design theme's depth, or null for a theme that wasn't made from a design. */
  get depth(): Depth | null {
    const res = this.themeRes ?? this.res;
    if (!res?.vars.has('designAccent')) return null;
    return depthLevel(res.vars.get(DEPTH_VAR)?.value).id;
  }

  /** The design theme's screen effect (a RetroBat shader over everything). */
  get screenFx(): ScreenFx {
    return screenFxOf((this.themeRes ?? this.res)?.vars.get(SCREEN_FX_VAR)?.value).id;
  }

  /** The design theme's motion feel, or null when it hasn't been set. */
  get motionFeel(): keyof typeof MOTION_FEELS | null {
    const v = (this.themeRes ?? this.res)?.vars.get(MOTION_VAR)?.value.trim();
    return v && v in MOTION_FEELS ? (v as keyof typeof MOTION_FEELS) : null;
  }

  /**
   * Applies a design to the theme's screens. `carry: 'layout'` re-lays out the design that's already
   * there: the theme's colours, fonts, animations, tile style and your own elements all stay.
   * Otherwise your own elements and hidden parts stay, and the design brings its colours (unless it
   * only goes on some screens of a theme that already has design colours).
   */
  async applyDesign(design: Design, opts: DesignOptions = {}) {
    // Its artwork is written before the step that goes with it: not drawn over meanwhile.
    const free = this.holdArt();
    try {
      await this.#applyDesign(design, opts, free);
    } finally {
      free();
    }
  }

  async #applyDesign(design: Design, opts: DesignOptions, stepMade: () => void) {
    if (this.sharedOnly('Designs') || this.everyConsole('Designs and layouts')) return;
    const p = this.project;
    if (!p) return;
    if (this.menuGuard()) return;
    const by = this.acting;
    const job = opts.views ? 0 : ++this.designJob;
    const stale = () => this.project !== p || (!opts.views && job !== this.designJob);
    // A whole design changes every screen: the theme as it is now is kept first (#78). Not for
    // layouts on some screens, or a new theme's first design (`keepAs` null).
    if (!opts.views && opts.keepAs !== null && (!(await this.beforeDesign(opts.keepAs ?? `Before the ${design.label} design`)) || stale())) return;
    // The theme's font pair and game badges (#76, #77) stay with whichever design it has.
    // A design you saved with badges brings them (and the theme keeps them from then on).
    const extras = { ...this.designExtras() };
    const chose = (this.themeRes ?? this.res)?.vars.has(EXTRAS_VAR);
    // (Not when other game lists keep their own design: the setting is for the whole theme.)
    const brings = !opts.views || GAME_VIEWS.every((v) => opts.views!.includes(v) || !appliedDesign(p, v));
    if (!chose && !extras.badges && design.badges && opts.carry !== 'layout' && brings) extras.badges = design.badges;
    const extrasNow = extrasValue(this.designExtras());
    design = withExtras(design, extras);
    // Designs style theme.xml's screens, not the loading screens.
    if (this.screenFile !== 'theme.xml') this.showScreen({ view: this.viewNames.includes('system') ? 'system' : (this.viewNames[0] ?? 'system'), file: 'theme.xml' });
    const artRel = `_inc/ccs/${design.id}`;
    // A depth chosen for this theme stays when another design is applied.
    const depth = this.depth ?? design.depth ?? 'subtle';
    const allViews = [...['system', 'basic', 'detailed', 'video'].filter((v) => this.viewNames.includes(v)), 'grid', 'gamecarousel'];
    const views = opts.views ?? allViews;
    const colours = this.designColours();
    // The theme's own colours stay when only the layout changes, or the design only goes on some screens.
    const keepColours = !!colours && (opts.carry === 'layout' || views.length < allViews.length);
    // The moving background (#68): one you chose yourself stays (redrawn in the new colours);
    // otherwise the design brings its own, unless that's off for it or you said not to.
    let moving: string | null = null;
    // Surprise me picks the scene itself (#74), so only one video is made.
    if (opts.movingId !== undefined && !keepColours) moving = opts.movingId;
    else if (!keepColours) {
      const had = this.movingBg();
      const before = appliedDesign(p, 'system') ?? appliedDesign(p, 'detailed');
      const own = designMoving(design);
      if (had && had !== (before ? designMoving(before)?.id : undefined)) moving = had;
      else if (opts.movingBg !== false && own?.on) moving = own.id;
    }
    // Made already in these colours (applied before): it goes in with the design straight away.
    // (In the colors the theme will have, as its variables write them.)
    const vars = designVars(design.palette) as Record<string, string>;
    const after = coloursFromVars((n) => vars[n]);
    const movingNow = moving && after ? this.movingFileThere(moving, after) : null;
    // A video still being made for the design picked before isn't wanted now.
    this.movingJob++;
    const wrote = await this.writeArt(artRel, designAssets(keepColours ? recoloured(design, colours!) : design, depth));
    task.step('fonts');
    const font = await this.ensureFont(design.font);
    const titleFont = design.titleFont ? await this.ensureFont(design.titleFont) : null;
    // The theme may have been closed, or another design picked, while the fonts downloaded.
    if (stale()) return;
    const has = (dir: string) => p.assets.some((a) => a.rel.toLowerCase().startsWith(`${dir}/`));
    const ctx = {
      vars: true,
      art: `./${artRel}`,
      font: font ? `./${font}` : null,
      titleFont: titleFont ? `./${titleFont}` : null,
      logos: has('_inc/systems/logos') ? './_inc/systems/logos' : null,
      madeLogos: this.madeLogosPath(),
      madeBgs: this.madeBgsPath(),
      consoles: has('_inc/systems/consoles') ? './_inc/systems/consoles' : null,
      depth,
      motion: this.motionFeel ? MOTION_FEELS[this.motionFeel] : undefined,
      screenFx: this.screenFx,
      // A moving background is drawn in the theme's colours: it stays only while they do.
      movingBg: keepColours ? this.movingBgPath() : movingNow,
    };
    const drawnWith = await this.drawnNow(views, ctx);
    if (stale()) return;
    this.rev++;
    const res = this.res;
    if (!res) return;
    // A layout on some screens, rather than a whole design with layouts picked for it.
    const layoutId = views.length < allViews.length ? (opts.systemLayout ?? opts.gameLayout) : undefined;
    const label = layoutId ? `“${LAYOUTS.find((l) => l.id === layoutId)?.label ?? layoutId}” in the ${design.label} style` : `design “${design.label}”`;
    const carry = opts.carry === 'none' ? undefined : (opts.carry ?? 'design');
    const changes = designChanges(p, res, design, ctx, views, opts.hideOwn ?? true, opts.systemLayout, { gameLayout: opts.gameLayout, carry, keepMine: opts.keepMine, drawnWith, opened: this.openedRes });
    // The design's colours become shared colours (variables) its parts refer to.
    // Themes made before the accent had a text shade (#45) get one, from their own colours.
    const shade = keepColours && !res.vars.has('designAccentText') ? this.accentTextChange() : null;
    // Badges a saved design brought in are kept in the setting too (its variables stay otherwise).
    const extrasVar = keepColours && extrasValue(extras) !== extrasNow ? this.designVarChange(EXTRAS_VAR, extrasValue(extras) || 'none') : null;
    // Edits made while the copy was being made are in no version: then the next design keeps one.
    const covered = !opts.views && this.isCovered();
    const last = this.undoStack.at(-1);
    this.as(by, () => this.commit(label, keepColours ? [...(shade ? [shade] : []), ...(extrasVar ? [extrasVar] : []), ...changes] : [designVarsChange(p, design, depth, this.motionFeel, movingNow ? basename(movingNow) : null, extrasValue(extras) || null, this.perConsoleLines(design), this.madeLogos() ? (this.themeRes ?? this.res)?.vars.get(LOGOS_VAR)?.value.trim() : null, this.madeBgs() ? (this.themeRes ?? this.res)?.vars.get(BGS_VAR)?.value.trim() : null, this.screenFx), ...changes]));
    const drawnIn = keepColours ? colours : after;
    if (wrote && drawnIn && this.undoStack.at(-1) !== last) this.artWritten(new Map([[artRel, restyle.artKey(drawnIn, depth, extras)]]));
    stepMade();
    if (covered) this.coverDesign();
    this.selected = null;
    const missingFont = !font ? ' Its font could not be downloaded (offline?), so the theme’s font is used.' : '';
    if (layoutId) {
      const where = opts.systemLayout ? 'the System screen' : views.map((v) => viewLabel(v)).join(', ');
      return this.notify(wrote ? `${label[0].toUpperCase()}${label.slice(1)} applied to ${where}.${keepColours ? ' Your colors stay.' : ''}${missingFont} Save to keep it, or Ctrl+Z to undo.` : `${label} applied in the preview only (files can’t be written here).`);
    }
    if (moving && !movingNow) {
      this.notify(`Design “${design.label}” applied.${missingFont} Making its moving background, ${movingLabel(moving)}…`, 'info', 600000);
      task.step('moving');
      await this.as(by, () => this.addDesignMoving(design, moving, this.undoStack.at(-1)));
      return;
    }
    const withBg = movingNow ? ` with its moving background, ${movingLabel(moving!)}` : '';
    this.notify(wrote ? `Design “${design.label}” applied${withBg}.${missingFont} Save to keep it, or Ctrl+Z to undo.` : `Design “${design.label}” applied in the preview only (files can’t be written here).`);
  }

  // ---- RetroBat menu options: choices RetroBat shows in its Theme Configuration menu ----

  showMenuOptions = $state(false);

  /** The design and console-screen layout menu options are built from, if the theme has one. */
  get menuBase(): { design: Design; systemLayout: string } | null {
    const p = this.project;
    if (!p) return null;
    const state = readMenuState(p);
    const design = state ? DESIGNS.find((d) => d.id === state.design) : (appliedDesign(p, 'detailed') ?? appliedDesign(p, 'system'));
    if (!design) return null;
    return { design, systemLayout: state?.systemViews[0] ?? appliedSystemLayout(p) ?? design.system };
  }

  get menuState(): MenuState | null {
    return this.project ? readMenuState(this.project) : null;
  }

  /**
   * Finds the folders of system logos and console pictures in an installed theme, by counting
   * image files named after systems.
   */
  /** @internal */
  consoleArtCache = new Map<string, Promise<{ logos: string | null; consoles: string | null; logoCount: number; consoleCount: number }>>();

  /** The theme's own screen transition (`<theme defaultTransition="...">`), or "" for RetroBat's. */
  get themeTransition(): string {
    this.rev;
    const root = this.project?.fileAt('theme.xml')?.doc.root;
    return (root && attr(root, 'defaultTransition')) || '';
  }

  /**
   * How RetroBat moves between consoles: its own Transition Style, or the theme's when that is
   * Auto, else a slide.
   */
  get transition(): 'slide' | 'fade' | 'instant' {
    const own = (this.root?.es?.transitionStyle ?? 'auto').toLowerCase();
    const v = own !== 'auto' && own ? own : this.themeTransition.toLowerCase();
    return v.includes('fade') ? 'fade' : v === 'instant' ? 'instant' : 'slide';
  }

  /** Sets every colour of a palette that this theme has a variable for. Returns how many were set. */
  /**
   * Which of the theme's colors are hard to read (#62), with the variables a fix sets; null when
   * the theme names its colors its own way. Only the colors the theme draws text with count. The
   * shared values, or the preview console's own while changing colors for one console. Read
   * from theme.xml's resolution, like Check theme, and worked out once per change.
   */
  readable = $derived.by(() => {
    const res = this.themeRes;
    if (!res) return null;
    const consoleOnly = this.consoleOnly;
    const get = (n: string) => (consoleOnly ? res.vars.get(n) : (sharedIn(res.varHistory.get(n)) ?? res.vars.get(n)))?.value;
    return themeReadable(get, textVarsUsed(res));
  });

  // ---- asset library -----------------------------------------------------------------------

  /** The user's own pictures, videos, sounds and fonts (in the app's data folder, not a theme). */
  library = $state.raw<LibraryAsset[]>([]);
  libraryLoaded = $state(false);

  // ---- saving ------------------------------------------------------------------------------

  /** @internal */
  lastSave = Date.now();
  /** @internal */
  autosaveTimer: ReturnType<typeof setInterval> | undefined;

  // ---- misc --------------------------------------------------------------------------------

  showInSource(file: ThemeFile, offset: number) {
    if (this.mode === 'simple') this.setMode('advanced');
    this.sourceFile = file.key;
    let line = 1;
    for (let i = 0; i < offset && i < file.src.length; i++) if (file.src.charCodeAt(i) === 10) line++;
    this.sourceLine = line;
    this.showSource = true;
  }

  notify(text: string, kind: Toast['kind'] = 'info', ms?: number, action?: Toast['action']) {
    // While an AI app works, messages go into its answer; the user gets one at the end (#86).
    if (this.aiNotes) return void this.aiNotes.push({ text, kind });
    this.#show(text, kind, ms, action);
  }

  #show(text: string, kind: Toast['kind'] = 'info', ms?: number, action?: Toast['action']) {
    clearTimeout(this.toastTimer);
    this.toast = { text, kind, id: Date.now(), ms, action };
    this.toastTimer = setTimeout(() => (this.toast = null), ms ?? (kind === 'error' ? 8000 : 2800));
  }
}

/** What a step keeps when it is undone or redone: who made it, and whether it was saved. */
const marks = (e: HistoryEntry) => ({ ...(e.by ? { by: e.by } : {}), ...(e.req ? { req: e.req } : {}), ...(e.saved ? { saved: true } : {}), ...(e.tiles ? { tiles: e.tiles } : {}) });

/** Joined steps are the AI's only when all of them were, and a chat request's when all were that one's. */
const byAll = (list: HistoryEntry[]) => ({
  ...(list.every((e) => e.by === 'ai') ? { by: 'ai' as const } : {}),
  ...(list[0].req && list.every((e) => e.req === list[0].req) ? { req: list[0].req } : {}),
  ...(list.at(-1)!.tiles ? { tiles: list.at(-1)!.tiles } : {}),
});

// Parts of the editor kept in their own files: each function there is a method of Editor.
type Methods<T> = { [K in keyof T]: T[K] extends (this: Editor, ...args: infer A) => infer R ? (...args: A) => R : never };
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Editor extends Methods<typeof look>, Methods<typeof parts>, Methods<typeof gameLook>, Methods<typeof assets>, Methods<typeof saving>, Methods<typeof versions>, Methods<typeof restyle>, Methods<typeof themeOptions>, Methods<typeof health>, Methods<typeof sharing>, Methods<typeof sound>, Methods<typeof picture>, Methods<typeof logos>, Methods<typeof backgrounds> {}
Object.assign(Editor.prototype, look, parts, gameLook, assets, saving, versions, restyle, themeOptions, health, sharing, sound, picture, logos, backgrounds);
countSlow(Editor.prototype);

export const ed = new Editor();
