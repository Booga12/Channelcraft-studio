// Which artwork the app drew in a theme's folder is drawn with what (#90), so only what is wrong is
// drawn again, and which of it isn't as the saved theme has it, also after the app was closed.

import type { Editor } from '../editor.svelte';
import type { ThemeFile, ThemeProject } from '../theme/project';

/** The key of tiles drawn in the theme's own colors, on a theme without design colors. */
export const OWN = 'own';
/** (Followed by the colors, when the theme had others before: see ThemeProject.ownTiles.) */
const isOwn = (key: string | undefined) => key === OWN || !!key?.startsWith(`${OWN}:`);

/** The artwork folders of one theme, and what each was drawn with. */
export class ArtFolders {
  /** '' when that isn't known (being written, or stopped halfway). */
  #drawn = new Map<string, string>();
  #writing = new Map<string, number>();
  /** Folders where two wrote at once, or one stopped halfway: what's there isn't known. */
  #mixed = new Set<string>();
  /** Folders where a file couldn't be written (in use by another program): tried again on closing or opening. */
  #failed = new Set<string>();
  /** The first look at a theme only notes what its artwork was drawn with. */
  looked = false;
  /** Whether the theme had design colors at the last look. */
  #coloured = false;
  /** Tiles still in the theme's own colors (what they are drawn with), counted as right for the design colors it got since. */
  #kept = new Map<string, string>();

  /** Tiles that should have been kept in another look than they are drawn in: their pictures, once, by the key they count as. */
  #owed = new Map<string, { key: string; files: () => Record<string, string> }>();

  /** `wrong`: the folders known not to be right (see artLeft). */
  constructor(wrong: string[] = []) {
    for (const dir of wrong) this.#drawn.set(dir, '');
  }

  key(dir: string): string | undefined {
    return this.#drawn.get(dir);
  }

  /** Something starts writing in this folder; call what it gives when it's done (`all`: every file was drawn). */
  begin(dir: string): (all: boolean) => void {
    const n = this.#writing.get(dir) ?? 0;
    if (n) this.#mixed.add(dir);
    else this.#mixed.delete(dir);
    this.#writing.set(dir, n + 1);
    this.#drawn.set(dir, '');
    this.#failed.delete(dir);
    this.#kept.delete(dir);
    this.#owed.delete(dir);
    return (all) => {
      const left = (this.#writing.get(dir) ?? 1) - 1;
      if (left) this.#writing.set(dir, left);
      else this.#writing.delete(dir);
      if (!all) this.#mixed.add(dir);
    };
  }

  /** What was just written there (`wrote`: every file could be) was drawn with `key`; unless something else wrote there too. */
  know(dir: string, key: string, wrote = true) {
    if (this.#writing.has(dir) || this.#mixed.has(dir)) return;
    this.#drawn.set(dir, key);
    if (!wrote) this.#failed.add(dir);
  }

  /** Whether the files there are all known to be drawn with `key`. */
  right(dir: string, key: string): boolean {
    return (this.#drawn.get(dir) === key || this.#kept.get(dir) === key) && !this.#failed.has(dir);
  }

  /** This job, with the pictures owed to it. */
  owed<T extends { dir: string; key: string; files: () => Record<string, string> }>(job: T): T {
    const o = this.#owed.get(job.dir);
    return o?.key === job.key ? { ...job, files: o.files } : job;
  }

  /**
   * The first design on a theme leaves the tiles of its other screens in the theme's own colors, and
   * undoing that design has nothing to draw: until something else draws them, they are what they were.
   */
  coloured(now: boolean, jobs: { dir: string; key: string }[], own: () => { dir: string; key: string; files: () => Record<string, string> }[]) {
    if (now === this.#coloured) return;
    this.#coloured = now;
    for (const j of jobs) {
      const is = this.#drawn.get(j.dir);
      const kept = this.#kept.get(j.dir);
      if (now && is !== undefined && isOwn(is)) {
        const look = own().find((o) => o.dir === j.dir);
        // (Redone past more than the design, they have another look by now.)
        if (look && look.key !== is) this.#owed.set(j.dir, { key: j.key, files: look.files });
        else {
          this.#kept.set(j.dir, is);
          this.#drawn.set(j.dir, j.key);
        }
      } else if (!now && kept !== undefined) {
        this.#kept.delete(j.dir);
        // (Undone past more than the design, they can have another look to go back to.)
        this.#drawn.set(j.dir, kept);
      }
    }
  }
}

// ---- artwork that isn't as saved ----

/** Per theme folder; also kept on this PC, for when the app closes before it's put right. */
const left = new Map<string, string[]>();
const LEFT = 'ccs.artLeft.';

/** The artwork folders of a theme that weren't as its saved files have them when it was last open. */
export function artLeft(dir: string): string[] {
  const now = left.get(dir);
  if (now) return now;
  try {
    const kept = JSON.parse(localStorage.getItem(LEFT + dir) ?? '[]') as unknown;
    return Array.isArray(kept) ? kept.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setArtLeft(dir: string, folders: string[]) {
  const had = artLeft(dir);
  left.set(dir, folders);
  if (had.length === folders.length && had.every((f, i) => f === folders[i])) return;
  try {
    if (folders.length) localStorage.setItem(LEFT + dir, JSON.stringify(folders));
    else localStorage.removeItem(LEFT + dir);
  } catch {
    // Only remembered until the app closes.
  }
}

const GONE = 'ccs.artGone.';

/** Keeps which consoles the cleaned-up sets had (goneMade), for one that undo brings back and a crash leaves half drawn. */
export function keepGone(p: ThemeProject) {
  try {
    if (p.goneMade.size) localStorage.setItem(GONE + p.dir, JSON.stringify([...p.goneMade].map(([dir, themes]) => [dir, [...themes]])));
    else localStorage.removeItem(GONE + p.dir);
  } catch {
    // Only remembered until the app closes.
  }
}

/** Opening a theme: the consoles of the sets that still have to be drawn (`left`); the others are gone for good. */
export function bringGone(p: ThemeProject, left: string[]) {
  try {
    const kept = JSON.parse(localStorage.getItem(GONE + p.dir) ?? '[]') as [string, string[]][];
    for (const [dir, themes] of kept) if (left.some((f) => f.toLowerCase() === dir)) p.goneMade.set(dir, new Set(themes));
  } catch {
    // Not readable: as if there were none.
  }
  keepGone(p);
}

/**
 * Notes that artwork in this folder is drawn, or about to be, in a look that isn't saved yet:
 * closing without saving draws the saved look again (see savedArtJobs).
 */
export function noteArt(ed: Editor, relDir: string) {
  ed.changedArt.set(relDir, Date.now());
  if (ed.project) setArtLeft(ed.project.dir, [...ed.changedArt.keys()]);
}

// ---- artwork the theme uses ----

const named = new WeakMap<ThemeFile, { src: string; folders: Set<string> }>();

/**
 * Whether the theme's files name an artwork folder (a design's or tile style's id). A theme keeps
 * the artwork of every design it ever had; only what it uses is drawn again.
 */
export function usesArt(p: ThemeProject): (id: string) => boolean {
  const all = [...p.files.values()].map((f) => {
    let n = named.get(f);
    if (n?.src !== f.src) {
      const folders = new Set<string>();
      // Any whole part of a path: the folder can also be in a variable (<art>./_inc/ccs/magazine</art>).
      for (const m of f.src.matchAll(/[\\/]([\w-]+)(?=[\\/]|\s*<)/g)) folders.add(m[1].toLowerCase());
      if (/ccs[\\/](?:tiles[\\/])?\$\{/i.test(f.src)) folders.add('*');
      named.set(f, (n = { src: f.src, folders }));
    }
    return n!.folders;
  });
  // A folder picked by a variable could be any of them.
  return (id) => all.some((s) => s.has(id) || s.has('*'));
}
