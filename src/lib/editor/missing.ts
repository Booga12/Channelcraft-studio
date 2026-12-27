// What a finished theme usually has and this one doesn't (#94), in the editor: adding it, and
// remembering what you took off yourself.
// `addMissing` is a method of the editor (`this`), added to it in editor.svelte.ts.

import type { Editor } from '../editor.svelte';
import { fillsScreen, isVisible, zOf } from '../render';
import { LIBRARY, type LibraryItem } from '../theme/library';
import { freeSpot, takenBoxes, type Rect } from '../theme/placement';
import { isOwnGamePath, type Resolution } from '../theme/resolver';
import { sharedIn } from '../theme/consoles';
import { setTextChange } from '../theme/edits';
import { fmtNum } from '../theme/schema';
import { canAdd, everywhere, isGamePicture, lacks, menuColours, missingItem, type MissingThing } from '../theme/missing';

/** RetroBat's video list only updates a part for each game when it has an animation: adds one that changes nothing. */
export function keepsUp(ed: Editor, view: string, name: string) {
  const fix = ed.healthAll.find((i) => i.kind === 'not-updated' && i.element === name && i.views.includes(view))?.fix;
  if (fix) ed.commit('updates for each game', fix.changes);
}

/** Small words about the picked game: they go together in one group, looking like the game's other details. */
const TAGS = LIBRARY.filter((i) => ['timesplayed', 'achievements', 'manual', 'savedgame'].includes(i.id));
const TAG_W = 0.14;
const TAG_H = 0.04;

const CLOCK: Rect = { x: 0.92, y: 0, w: 0.08, h: 0.1 };

/** How much of the other parts a box covers. */
const covered = (r: Rect, others: Rect[]) => others.reduce((n, o) => n + Math.max(0, Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x)) * Math.max(0, Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y)), 0);

/** Where the first goes: room for all of them, under each other, else two by two, else in a row. */
function firstSpot(others: Rect[]): [number, number] {
  let best: { at: [number, number]; over: number } | null = null;
  for (const [cols, rows] of [[1, 4], [2, 2], [4, 1]]) {
    const [w, h] = [TAG_W * cols, TAG_H * rows];
    const at = freeSpot(others, w, h);
    const over = covered({ x: at[0], y: at[1], w, h }, others);
    if (!best || over < best.over - 1e-6) best = { at, over };
  }
  return best!.at;
}

/** Where the next goes: under, above or beside the ones already there, wherever it covers least. */
function beside(mine: Rect[], others: Rect[]): [number, number] {
  const top = [...mine].sort((a, b) => a.y - b.y || a.x - b.x);
  const spots = [
    ...[...top].reverse().map((r) => [r.x, r.y + TAG_H]),
    ...top.map((r) => [r.x, r.y - TAG_H]),
    ...top.map((r) => [r.x + r.w, r.y]),
    ...top.map((r) => [r.x - TAG_W, r.y]),
  ];
  // Never on another tag or off the screen; the first of equally empty spots.
  const over = ([x, y]: number[]) => (x < 0.01 || x + TAG_W > 0.99 || y < 0.02 || y + TAG_H > 0.94 ? 1 : 0) + covered({ x, y, w: TAG_W, h: TAG_H }, mine) * 1000 + covered({ x, y, w: TAG_W, h: TAG_H }, others);
  const [x, y] = spots.reduce((a, b) => (over(b) < over(a) - 1e-6 ? b : a));
  return [x, y];
}

function tag(ed: Editor, item: LibraryItem): LibraryItem {
  const all = [...(ed.currentView?.elements.values() ?? [])];
  const mine = all.filter((e) => TAGS.some((t) => t.name === e.name) && isVisible(e));
  // On an info panel is fine: that's where the game's other details are.
  const others = takenBoxes(all.filter((e) => !mine.includes(e) && e.type !== 'ninepatch'));
  // RetroBat draws the clock itself, so it often has no size here.
  if (!all.some((e) => e.type === 'clock' && !isVisible(e))) others.push(CLOCK);
  const [x, y] = mine.length ? beside(takenBoxes(mine), others) : firstSpot(others);
  // Written like the developer, genre or players of the game.
  const like = ['md_developer', 'md_genre', 'md_players', 'md_publisher'].map((n) => all.find((e) => e.name === n && isVisible(e))).find((e) => e);
  let body = item.body.replace(/<pos>[^<]*</, `<pos>${fmtNum(x)} ${fmtNum(y)}<`).replace(/<size>[^<]*</, `<size>${TAG_W} ${TAG_H}<`).replace(/<zIndex>[^<]*</, `<zIndex>${Math.max(40, ...all.map(zOf)) + 1}<`);
  for (const k of ['fontPath', 'fontSize', 'color']) {
    const d = like && everywhere(like, k);
    // A path is written from the file it is in.
    if (!d || d.raw.includes('<') || (k === 'fontPath' && d.file !== ed.project?.entry && !d.raw.includes('${'))) continue;
    body = `${body.replace(new RegExp(`<${k}>[^<]*</${k}>\\n?`), '')}\n<${k}>${d.raw}</${k}>`;
  }
  return { ...item, body, placed: true };
}

/** The part as it suits this theme: a text in its text color, and a game's video where its picture is. */
function suited(ed: Editor, item: LibraryItem): LibraryItem {
  let { body } = item;
  const colour = ['designText', 'textColor'].find((n) => ed.themeRes?.vars.has(n));
  if (colour && item.type === 'text' && !item.native) body = body.replace('<color>FFFFFFFF</color>', `<color>\${${colour}}</color>`);
  if (TAGS.some((t) => t.id === item.id)) return tag(ed, { ...item, body });
  if (item.type !== 'video') return { ...item, body };
  const picture = [...(ed.currentView?.elements.values() ?? [])].filter((e) => isGamePicture(e, ed.themeRes!) && isVisible(e) && !fillsScreen(e) && everywhere(e, 'pos')).sort((a, b) => zOf(b) - zOf(a))[0];
  if (!picture) return { ...item, body };
  const place = ['pos', 'origin', 'size', 'maxSize', 'minSize', 'roundCorners'].flatMap((k) => {
    // Not a console's own place: the video goes on all of them.
    const d = everywhere(picture, k);
    return d && !d.raw.includes('<') ? [`<${k}>${d.raw}</${k}>`] : [];
  });
  const rest = body.split('\n').filter((l) => !/^<(pos|origin|maxSize|zIndex)>/.test(l));
  // Just above the picture, so texts over the picture stay over the video.
  return { ...item, body: [...place, ...rest, `<zIndex>${zOf(picture) + 0.1}</zIndex>`].join('\n'), placed: true };
}

/** Puts right what Check theme can fix about a part just added. */
function tidy(ed: Editor, view: string, name: string) {
  for (let i = 0; i < 3; i++) {
    const fix = ed.healthAll.find((h) => h.element === name && h.views.includes(view) && h.fix)?.fix;
    if (!fix) return;
    ed.commit('making it fit', fix.changes);
  }
}

/** Shows a part on every TV shape too, also when the preview's shape has a line of its own for it. */
function showEverywhere(ed: Editor, name: string) {
  const el = ed.currentView?.elements.get(name);
  const all = el && everywhere(el, 'visible');
  if (!el || !all) return;
  const lines = [all, ...(el.history.get('visible') ?? []).filter((d) => d !== all && sharedIn([d]) && /^(false|0)$/i.test(d.value.trim()))];
  ed.commit('showing it', lines.map((d) => setTextChange(d.file, d.node, 'true')));
}

/** Adds what is missing to every screen that lacks it, as one undo step. False when nothing was added. */
export function addMissing(this: Editor, wanted: MissingThing): boolean {
  const p = this.project;
  // As it is now: it may have been added since the list was made.
  const m = this.missingAll.find((x) => x.key === wanted.key);
  if (!p || !m || !this.themeRes || this.sharedOnly('Missing things') || this.everyConsole('Missing things') || !canAdd(this.themeRes, m)) return false;
  const mark = this.undoStack.at(-1);
  const was = { screenFile: this.screenFile, view: this.view, selection: this.selection, gameOnly: this.gameOnly };
  const left = m.views.find((v) => m.hidden[v] && this.locked[m.hidden[v]]);
  if (left) {
    this.notify(`${m.label} is hidden and locked. Unlock it in Layers first.`, 'error');
    return false;
  }
  // For every game: "only this game" waits, also when it's on for another screen, and so does
  // what the game in the preview has of its own.
  this.gameOnly = false;
  this.withoutGame = ownLook(this.themeRes, this.consoleTheme);
  let n = 0;
  // A screen built on another gets what that one gets, so those go last.
  const own = (v: string) => (this.themeRes?.views.get(v)?.inherits ? 1 : 0);
  const views = [...m.views].sort((a, b) => own(a) - own(b));
  try {
    this.group(`adding ${m.label.toLowerCase()}`, () => {
      this.screenFile = 'theme.xml';
      if (m.id === 'menu') return void this.commit('menu colors', [menuColours(p, this.themeRes!)]);
      for (const view of views) {
        const now = lacks(this.themeRes!, m.id, view);
        if (!now) continue;
        this.view = view;
        this.selection = [];
        const item = missingItem(this.themeRes!, m.id, view);
        const hidden = typeof now === 'string' ? now : undefined;
        // One of RetroBat's own that is hidden may have no place or words: ours says the same, whole.
        const el = hidden ? this.currentView?.elements.get(hidden) : undefined;
        const bare = !!el && /^(md_|systemInfo)/.test(el.name) && (el.name.startsWith('md_') || !el.props.has('pos'));
        const ours = item && (item.native ? item.name === hidden : bare);
        // Showing on the console in the preview already: only the others lack it.
        if (hidden && (!ours || (item.native && isVisible(el!)))) {
          this.setProps(hidden, { visible: 'true' });
          this.selected = hidden;
        } else if (item) this.addLibraryItem(suited(this, item));
        else continue;
        const still = lacks(this.themeRes!, m.id, view);
        if (typeof still === 'string') showEverywhere(this, still);
        n++;
        if (this.selected) tidy(this, view, this.selected);
      }
    });
  } finally {
    this.screenFile = was.screenFile;
    this.view = was.view;
    this.selection = was.selection;
    this.gameOnly = was.gameOnly;
    this.withoutGame = false;
  }
  this.checkTaken();
  if (this.undoStack.at(-1) === mark) return false;
  this.notify(m.id === 'menu' ? 'RetroBat’s menu has your theme’s colors now. Save to keep it, or Ctrl+Z to undo.' : `Added ${m.label.toLowerCase()}${n > 1 ? ` to ${n} screens` : ''}. Save to keep it, or Ctrl+Z to undo.`);
  return true;
}

/** Whether the game in the preview, or its console, has a look of its own laid over the theme. One for every game is the theme. */
export function ownLook(res: Resolution, console: string): boolean {
  const forAll = (path: string) => /[\\/]_?default([\\/]theme)?\.xml$/i.test(path) && !path.toLowerCase().split(/[\\/]/).includes(console.toLowerCase());
  return [...res.perGame.values()].some((i) => !!i.file && (isOwnGamePath(i.file.abs, i.stem) || !forAll(i.file.abs)));
}

/** What is missing, per screen: how it's remembered that you deleted it. */
export const places = (m: MissingThing): string[] => (m.views.length ? m.views : ['menu']).map((v) => `${m.key}@${v}`);

/** Runs something that deletes parts, and remembers what the theme lacks because of it. */
export function notingTaken<T>(ed: Editor, run: () => T): T {
  const now = () => ed.missingAll.flatMap(places);
  // An AI has no way to delete, so this is always the user.
  const before = new Set(now());
  const out = run();
  const gone = now().filter((x) => !before.has(x));
  if (gone.length) ed.noteTaken(gone);
  return out;
}
