import type { FileEntry, ThemeFs } from '../api';
import { basename, join, pathKey } from '../path';
import { parse, type XDoc } from '../xml/cst';

export interface ThemeFile {
  abs: string;
  key: string;
  /** Path relative to the theme folder, with forward slashes. */
  rel: string;
  src: string;
  /** Text as last loaded or saved; `dirty` means `src` differs from it. */
  savedSrc: string;
  bom: boolean;
  doc: XDoc;
  dirty: boolean;
}

/** Which look the tiles in a folder have ('' or none: as they were when the theme was opened). */
export type TileLooks = Record<string, string>;

export interface OwnTiles {
  /** The pictures of each look, by folder; '' is how they were before a style was put on again. */
  pictures: Map<string, Map<string, Record<string, string>>>;
  /** The looks before the first undo step there is, and those of the last save. */
  before?: TileLooks;
  saved?: TileLooks;
}

export class ThemeProject {
  readonly files = new Map<string, ThemeFile>();
  assets: FileEntry[] = [];
  private assetKeys = new Set<string>();
  /**
   * Sets of logos and backgrounds the app drew that a save cleaned up, by folder (lower case), with
   * the consoles they had: undo can go back to one, and then it is drawn again (#87).
   */
  goneMade = new Map<string, Set<string>>();
  /**
   * Tile pictures in the theme's own colors (#91). They don't follow those colors, and the files
   * don't say which ones they are: each undo step has the looks after it (HistoryEntry.tiles).
   */
  ownTiles: OwnTiles = { pictures: new Map() };
  /** Moving background videos a save cleaned up, by file name (lower case): undo can go back to one (#92). */
  goneMoving = new Map<string, { rel: string; bytes: Uint8Array }>();
  /** The files in the theme folder as of the last load or save (markSaved), for Compare (#72). */
  private savedAssetKeys = new Set<string>();

  private constructor(
    readonly dir: string,
    readonly name: string,
  ) {}

  static async load(dir: string, fs: ThemeFs): Promise<ThemeProject> {
    const p = new ThemeProject(join(dir), basename(dir));
    const { entries, xml } = fs.loadAll ? await fs.loadAll(dir) : await Promise.all([fs.listFiles(dir), fs.readXmlFiles(dir)]).then(([entries, xml]) => ({ entries, xml }));
    p.setAssets(entries);
    for (const f of xml) {
      const abs = join(f.path);
      const rel = abs.slice(p.dir.length + 1).replace(/\\/g, '/');
      p.files.set(pathKey(abs), { abs, key: pathKey(abs), rel, src: f.text, savedSrc: f.text, bom: f.bom, doc: parse(f.text), dirty: false });
    }
    if (!p.entry) throw new Error(`${dir} has no theme.xml`);
    p.markSaved();
    return p;
  }

  setAssets(entries: FileEntry[]) {
    this.assets = entries;
    this.assetKeys = new Set(entries.map((e) => pathKey(join(this.dir, e.rel))));
  }

  /**
   * The file the screen being edited starts from: theme.xml, or splash.xml / gamesplash.xml for
   * RetroBat's loading and game launch screens. New elements and preset blocks go into it.
   */
  entryRel = 'theme.xml';

  get entry(): ThemeFile | undefined {
    return this.fileAt(this.entryRel);
  }

  /** A theme file by its path relative to the theme folder. */
  fileAt(rel: string): ThemeFile | undefined {
    return this.files.get(pathKey(join(this.dir, rel)));
  }

  file(abs: string): ThemeFile | undefined {
    return this.files.get(pathKey(abs));
  }

  /** Whether a file exists inside the theme folder (as of the last listing). */
  hasFile(abs: string): boolean {
    return this.assetKeys.has(pathKey(abs));
  }

  isInside(abs: string): boolean {
    return pathKey(abs).startsWith(pathKey(this.dir) + '\\');
  }

  setSource(file: ThemeFile, src: string) {
    file.src = src;
    file.doc = parse(src);
    file.dirty = src !== file.savedSrc;
  }

  addFile(rel: string, src: string): ThemeFile {
    const abs = join(this.dir, rel);
    const f: ThemeFile = { abs, key: pathKey(abs), rel: rel.replace(/\\/g, '/'), src, savedSrc: '', bom: false, doc: parse(src), dirty: true };
    this.files.set(f.key, f);
    this.assetKeys.add(f.key);
    return f;
  }

  /** Remembers which files the theme folder has now, as the state of the last save. */
  markSaved() {
    this.savedAssetKeys = new Set(this.assetKeys);
  }

  /** These files belong to the saved theme too, although they were only written after the save. */
  addSaved(rels: string[]) {
    for (const rel of rels) this.savedAssetKeys.add(pathKey(join(this.dir, rel)));
  }

  /**
   * The theme as it was at the last save, for Compare (#72): every file's saved text, and only
   * the files the folder had then. Pictures replaced on disk since are the new ones.
   */
  asSaved(): ThemeProject {
    const s = new ThemeProject(this.dir, this.name);
    s.entryRel = this.entryRel;
    s.assets = this.assets.filter((e) => this.savedAssetKeys.has(pathKey(join(this.dir, e.rel))));
    s.assetKeys = new Set(this.savedAssetKeys);
    s.savedAssetKeys = new Set(this.savedAssetKeys);
    s.goneMade = this.goneMade;
    for (const f of this.files.values()) {
      // A theme file made since the save wasn't there (the entry file always is).
      if (!f.savedSrc && f.rel !== this.entryRel) continue;
      s.files.set(f.key, { ...f, src: f.savedSrc, doc: f.src === f.savedSrc ? f.doc : parse(f.savedSrc), dirty: false });
    }
    return s;
  }

  /** The theme's files as they are now, kept apart from later edits. */
  snapshot(): ThemeProject {
    const s = new ThemeProject(this.dir, this.name);
    s.entryRel = this.entryRel;
    s.assets = this.assets;
    s.assetKeys = new Set(this.assetKeys);
    for (const f of this.files.values()) s.files.set(f.key, { ...f });
    return s;
  }

  /** Changed files. A new file that is still an empty <theme> (its edits were undone) isn't one. */
  get dirtyFiles(): ThemeFile[] {
    return [...this.files.values()].filter((f) => f.dirty && !(f.savedSrc === '' && /^\s*<theme>\s*<\/theme>\s*$/.test(f.src)));
  }

  /** Theme files grouped as a sorted list, theme.xml first. */
  get xmlFiles(): ThemeFile[] {
    return [...this.files.values()].sort((a, b) => (a.rel === 'theme.xml' ? -1 : b.rel === 'theme.xml' ? 1 : a.rel.localeCompare(b.rel)));
  }
}
