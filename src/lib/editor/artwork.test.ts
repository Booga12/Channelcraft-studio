// The pictures the app drew always end up as the theme has them: after closing without saving, a
// quick undo, a crash (#90), and after undoing past a save that cleaned a set up (#87).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
/** The theme's folder: what was last written to each file. */
const disk = new Map<string, string>();
/** Every file written, in order. */
const writes: string[] = [];
const slashes = (path: unknown) => String(path).replace(/\\/g, '/');
let onWrite: (path: string) => void | Promise<void> = () => {};
let respond: (cmd: string) => unknown = () => null;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === 'write_text' || cmd === 'write_binary') {
      const path = slashes(args.path);
      await onWrite(path);
      writes.push(path);
      disk.set(path, String(args.text ?? args.base64));
      return null;
    }
    // As the app does: everything but the set in use goes.
    if (cmd === 'remove_unused_logos' || cmd === 'remove_unused_backgrounds') {
      const at = `/_inc/ccs/${cmd.slice('remove_unused_'.length)}/`;
      const gone = new Set<string>();
      for (const f of [...disk.keys()]) {
        const folder = f.split(at)[1]?.split('/')[0];
        if (!folder || folder === args.keep) continue;
        gone.add(folder);
        disk.delete(f);
      }
      return [...gone];
    }
    return cmd === 'download_font' ? `_inc/fonts/${args.fileName}` : respond(cmd);
  },
  convertFileSrc: (p: string) => p,
}));
// No page to draw on here: a PNG is the SVG it is drawn from.
vi.mock('../raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('../editor.svelte');
const { fileUrl } = await import('../api');
const { ThemeProject } = await import('../theme/project');
const { nodeFs } = await import('../theme/nodefs');
const { LAYOUTS, PALETTES } = await import('../theme/presets');
const { DESIGNS, designAssets } = await import('../theme/designs');
const { MADE_DIR } = await import('../theme/logoMaker');
const { BGS_DIR } = await import('../theme/bgMaker');

const STARTER = 'src-tauri/resources/starter-theme';
const palette = (id: string) => PALETTES.find((x) => x.id === id)!;
const sys = (name: string) => ed.systems.find((s) => s.name === name)!;
const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const under = (dir: string) => new Map([...disk].filter(([f]) => f.includes(`/${dir}/`)));
/** The artwork the open theme should have. */
const right = () => new Map(ed.designArtNow()!.jobs.flatMap((j) => Object.entries(j.files()).map(([f, svg]) => [`${slashes(ed.project!.dir)}/${j.dir}/${f}`, svg] as const)));
/** The files that aren't as `want` says, by name: whole pictures are hard to read in a message. */
const wrong = (want: Map<string, string>) => [...want].filter(([f, svg]) => disk.get(f) !== svg).map(([f]) => f);
const shownWrong = (want: Map<string, string>) => [...want].filter(([f, svg]) => decodeURIComponent(fileUrl(f).split(',').slice(1).join(',')) !== svg).map(([f]) => f);
/** Waits until nothing is left to draw. */
async function drawn() {
  for (let i = 0; i < 3; i++) {
    await later(5);
    await ed.settleArt();
  }
}

type Drawing = { drawLogoPng?: unknown; drawBgPng?: unknown };
let leave = () => {};
beforeEach(async () => {
  onWrite = () => {};
  respond = () => null;
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal('document', { fonts: new Set<unknown>(), querySelector: () => null });
  vi.stubGlobal('FontFace', class {
    status = 'loaded';
    constructor(public family: string) {}
    async load() {
      return this;
    }
  });
  (ed as unknown as Drawing).drawLogoPng = async (...a: unknown[]) => JSON.stringify(a);
  (ed as unknown as Drawing).drawBgPng = async (...a: unknown[]) => JSON.stringify(a);
  const p = await ThemeProject.load(STARTER, nodeFs);
  ed.closeTheme();
  await ed.artBack;
  ed.forgetArt(p.dir);
  disk.clear();
  Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'detailed', selection: [], consoleOnly: false, gameOnly: false, locked: {} });
  ed.backedUp.clear();
  ed.uncover();
  ed.rev++;
  // As EditorView does, after every change.
  let seen: unknown[] = [];
  const timer = setInterval(() => {
    if (seen[0] === ed.rev && seen[1] === ed.project) return;
    seen = [ed.rev, ed.project];
    ed.syncDesignArt();
  }, 1);
  leave = () => clearInterval(timer);
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  await drawn();
  ed.view = 'detailed';
  ed.clearHistory();
  expect(ed.dirtyCount).toBe(0);
  expect(right().size).toBeGreaterThan(5);
  expect(wrong(right())).toEqual([]);
  writes.length = 0;
});
afterEach(async () => {
  onWrite = () => {};
  ed.closeTheme();
  await ed.artBack;
  leave();
  delete (ed as unknown as Drawing).drawLogoPng;
  delete (ed as unknown as Drawing).drawBgPng;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function closed() {
  ed.closeTheme();
  await ed.artBack;
  await later(20);
}

describe('closing without saving (#90)', () => {
  it('puts the pictures back after a palette of your own', async () => {
    const saved = right();
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(wrong(saved).length).toBeGreaterThan(0);
    await closed();
    expect(wrong(saved)).toEqual([]);
  });

  it('puts them back when closed while they are being drawn', async () => {
    const saved = right();
    ed.applyPalette(palette('daylight'));
    let n = 0;
    onWrite = () => void (++n === 3 && ed.closeTheme());
    await drawn();
    await ed.artBack;
    expect(n).toBeGreaterThan(3);
    expect(wrong(saved)).toEqual([]);
  });

  it('puts back depth, badges and tiles too', async () => {
    await ed.setBadges('rounded');
    await drawn();
    await ed.save();
    const saved = right();
    await ed.setBadges('pixel');
    await ed.setDepth('strong');
    await drawn();
    expect(wrong(saved).length).toBeGreaterThan(1);
    await closed();
    expect(wrong(saved)).toEqual([]);
  });

  it('writes nothing when nothing was changed, or it was undone or saved', async () => {
    ed.applyPalette(palette('daylight'));
    await drawn();
    ed.undo(true);
    await drawn();
    expect(wrong(right())).toEqual([]);
    ed.applyPalette(palette('daylight'));
    await drawn();
    await ed.save();
    const saved = right();
    writes.length = 0;
    await closed();
    expect(writes).toEqual([]);
    expect(wrong(saved)).toEqual([]);
  });

  it('finishes the pictures when it was saved and closed before they were drawn', async () => {
    ed.applyPalette(palette('daylight'));
    await later(5);
    await ed.save();
    expect(ed.dirtyCount).toBe(0);
    const saved = right();
    expect(wrong(saved).length).toBeGreaterThan(0);
    await closed();
    expect(wrong(saved)).toEqual([]);
  });

  it.each([true, false])('puts them right on the next start when the app went away first (kept changes restored: %s)', async (restored) => {
    const p = ed.project!;
    const files = p.asSaved();
    const saved = right();
    ed.applyPalette(palette('daylight'));
    await drawn();
    const changed = right();
    const unsaved = p.dirtyFiles.map((f) => ({ rel: f.rel, src: f.src }));
    // Gone without closing; the next start knows only what is on this PC.
    ed.project = null;
    vi.resetModules();
    const restarted = await import('./artwork');
    expect(restarted.artLeft(p.dir)).toEqual(['_inc/ccs/magazine']);
    await later(5);
    vi.spyOn(ThemeProject, 'load').mockResolvedValue(files);
    if (restored) respond = (cmd) => (cmd === 'load_recovery' ? JSON.stringify({ time: 1, files: unsaved }) : cmd === 'open_project' ? { recovered: null } : null);
    else respond = (cmd) => (cmd === 'open_project' ? { recovered: null } : null);
    await ed.openTheme(p.dir);
    expect(ed.project).toBe(files);
    await drawn();
    expect(ed.dirtyCount > 0).toBe(restored);
    expect(wrong(restored ? changed : saved)).toEqual([]);
    // Once is enough.
    if (restored) return;
    await closed();
    writes.length = 0;
    await ed.openTheme(p.dir);
    await drawn();
    expect(writes).toEqual([]);
  });
});

describe('a redraw (#90)', () => {
  it('stops when its colors are undone, and only puts right what it had drawn', async () => {
    const before = right();
    let n = 0;
    onWrite = () => {
      if (++n === 2) ed.undo(true);
      // A disk takes a moment.
      return later(4);
    };
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(wrong(before)).toEqual([]);
    expect(shownWrong(before)).toEqual([]);
    // At most a file or so more in the undone colors, then the folder once.
    expect(writes.length).toBeLessThanOrEqual(before.size + 5);
  });

  it('leaves the artwork of designs the theme no longer uses, until undo goes back to them', async () => {
    const first = right();
    const other = DESIGNS.find((d) => d.id === 'cinema')!;
    await ed.applyDesign(other);
    await drawn();
    writes.length = 0;
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.filter((f) => !f.includes('/_inc/ccs/cinema/'))).toEqual([]);
    expect(wrong(right())).toEqual([]);
    ed.undo(true);
    ed.undo(true);
    await drawn();
    expect(wrong(right())).toEqual([]);
    expect(wrong(first)).toEqual([]);
  });

  it('happens for the design of an earlier step in the colors it has then', async () => {
    ed.applyPalette(palette('daylight'));
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'cinema')!);
    await drawn();
    ed.undo(true);
    await drawn();
    expect(wrong(right())).toEqual([]);
    ed.redo(true);
    await drawn();
    expect(wrong(right())).toEqual([]);
  });

  it('brings back the badge icons when a badge style is undone, and redone', async () => {
    await ed.setBadges('rounded');
    await drawn();
    const rounded = right();
    await ed.setBadges('pixel');
    await drawn();
    const pixel = right();
    expect(wrong(rounded).length).toBeGreaterThan(0);
    ed.undo(true);
    await drawn();
    expect(wrong(rounded)).toEqual([]);
    expect(shownWrong(rounded)).toEqual([]);
    ed.redo(true);
    await drawn();
    expect(wrong(pixel)).toEqual([]);
  });

  it('isn’t needed for a design, depth or badges just put on', async () => {
    const magazine = Object.keys(designAssets(DESIGNS.find((d) => d.id === 'magazine')!)).length;
    await ed.setDepth('strong');
    await later(400);
    await drawn();
    expect(writes.length).toBeLessThanOrEqual(magazine + 1);
    expect(wrong(right())).toEqual([]);
  });
});

describe('colors changed while something is still being written', () => {
  const actions: [string, () => Promise<unknown>][] = [
    ['depth', () => ed.setDepth('strong')],
    ['badges', () => ed.setBadges('pixel')],
    ['a layout', () => ed.applyDesign(DESIGNS.find((d) => d.id === 'magazine')!, { views: ['detailed'], carry: 'layout' })],
    ['a design', () => ed.applyDesign(DESIGNS.find((d) => d.id === 'cinema')!)],
  ];
  it.each(actions)('%s: the pictures get the new colors', async (_, act) => {
    let n = 0;
    onWrite = () => {
      if (++n === 3) ed.applyPalette(palette('daylight'));
      return later(1);
    };
    await act();
    onWrite = () => {};
    await later(400);
    await drawn();
    expect(wrong(right())).toEqual([]);
    expect(shownWrong(right())).toEqual([]);
  });

  it('depth, and the palette before it is undone', async () => {
    ed.applyPalette(palette('daylight'));
    await drawn();
    let n = 0;
    onWrite = () => {
      if (++n === 3) ed.undo(true);
      return later(1);
    };
    await ed.setDepth('strong');
    onWrite = () => {};
    await later(400);
    await drawn();
    expect(wrong(right())).toEqual([]);
  });

  it('console logos', async () => {
    let n = 0;
    onWrite = (f) => void (f.includes(MADE_DIR) && ++n === 1 && ed.applyPalette(palette('daylight')));
    await ed.makeLogos('badge', [sys('snes'), sys('megadrive')]);
    await drawn();
    const accent = ed.designColours()!.accent;
    expect(under(MADE_DIR).size).toBe(2);
    for (const png of under(MADE_DIR).values()) expect(png).toContain(accent);
  });
});

describe('artwork that is easy to miss (#90)', () => {
  it('a picture another program had open is put right on closing', async () => {
    const saved = right();
    ed.applyPalette(palette('daylight'));
    await drawn();
    onWrite = (f) => {
      if (f.endsWith('/background.png')) throw new Error('in use');
    };
    ed.undo(true);
    await drawn();
    expect(ed.dirtyCount).toBe(0);
    expect(wrong(saved).map((f) => f.split('/').pop())).toEqual(['background.png']);
    // It isn't tried over and over.
    writes.length = 0;
    await later(450);
    await drawn();
    expect(writes).toEqual([]);
    onWrite = () => {};
    await closed();
    expect(wrong(saved)).toEqual([]);
  });

  it('a design folder named in a variable', async () => {
    const f = ed.project!.fileAt('theme.xml')!;
    const src = f.src.replaceAll('./_inc/ccs/magazine/', '${artDir}/').replace(/<designAccent>/, '<artDir>./_inc/ccs/magazine</artDir>\n<designAccent>');
    expect(src).not.toContain('ccs/magazine/');
    ed.project!.setSource(f, src);
    ed.rev++;
    await drawn();
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(right().size).toBeGreaterThan(5);
    expect(wrong(right())).toEqual([]);
  });

  it.each(['closed', 'undone'])('tiles in an accent the theme no longer has, after trying a design (%s)', async (how) => {
    const p = await ThemeProject.load(STARTER, nodeFs);
    ed.closeTheme();
    await ed.artBack;
    ed.forgetArt(p.dir);
    disk.clear();
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system' });
    ed.rev++;
    await ed.applyLayout(LAYOUTS.find((l) => l.id === 'channel-grid')!, ['system']);
    await ed.applyTileStyle('classic');
    ed.setVar('accentColor', 'FF0000');
    await ed.save();
    await drawn();
    const tiles = under('_inc/ccs/tiles/classic');
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'cinema')!, { views: ['basic', 'detailed', 'video', 'grid', 'gamecarousel'] });
    await drawn();
    if (how === 'undone') {
      while (ed.dirtyCount) ed.undo(true);
      await drawn();
    }
    await closed();
    expect(under('_inc/ccs/tiles/classic')).toEqual(tiles);
  });

  it.each(['close', 'reload'])('logos, when another program changed the theme’s files too (%s)', async (how) => {
    await ed.makeLogos('badge', [sys('snes'), sys('megadrive')]);
    await ed.save();
    await drawn();
    const p = ed.project!;
    const logos = under(MADE_DIR);
    const files = p.asSaved();
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(under(MADE_DIR)).not.toEqual(logos);
    vi.spyOn(ThemeProject, 'load').mockResolvedValue(files);
    respond = (cmd) => (cmd === 'changed_files' ? ['basic.xml'] : cmd === 'open_project' ? { recovered: null } : null);
    if (how === 'close') {
      await closed();
      await ed.openTheme(p.dir);
    } else await ed.reloadFromDisk();
    await drawn();
    expect(ed.dirtyCount).toBe(0);
    expect(under(MADE_DIR)).toEqual(logos);
    expect(wrong(right())).toEqual([]);
  });

  it.each(['closed', 'undone', 'saved in between', 'another color', 'another color, saved'])('tiles in the theme’s own colors, put on again after a palette (%s)', async (how) => {
    const p = await ThemeProject.load(STARTER, nodeFs);
    ed.closeTheme();
    await ed.artBack;
    ed.forgetArt(p.dir);
    disk.clear();
    vi.stubGlobal('fetch', async (url: string) => {
      const data = String(url).startsWith('data:') ? decodeURIComponent(String(url).split(',').slice(1).join(',')) : disk.get(slashes(url).split('?')[0]);
      return new Response(data ?? null, { status: data === undefined ? 404 : 200 });
    });
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system' });
    ed.rev++;
    await ed.applyLayout(LAYOUTS.find((l) => l.id === 'channel-grid')!, ['system']);
    await ed.applyTileStyle('classic');
    // Another accent since: the tiles don't follow it by themselves.
    ed.setVar('accentColor', 'FF0000');
    await ed.save();
    await drawn();
    const tiles = under('_inc/ccs/tiles/classic');
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(ed.designColours()).toBeNull();
    expect(under('_inc/ccs/tiles/classic')).toEqual(tiles);
    await ed.applyTileStyle('classic');
    await drawn();
    const again = under('_inc/ccs/tiles/classic');
    expect(again).not.toEqual(tiles);
    if (how === 'saved in between') {
      await ed.save();
      ed.setVar('accentColor', '00FF00');
      await drawn();
      await closed();
      expect(under('_inc/ccs/tiles/classic')).toEqual(again);
      return;
    }
    // Another color after it leaves them as they are now, saved or not (review of #91).
    if (how.startsWith('another color')) {
      ed.setVar('textColor', 'EEEEEE');
      await drawn();
      expect(under('_inc/ccs/tiles/classic')).toEqual(again);
      if (how.endsWith('saved')) {
        await ed.save();
        await drawn();
        await closed();
        expect(under('_inc/ccs/tiles/classic')).toEqual(again);
        return;
      }
      ed.undo(true);
      await drawn();
      expect(under('_inc/ccs/tiles/classic')).toEqual(again);
      ed.redo(true);
    }
    if (how === 'undone') {
      while (ed.dirtyCount) ed.undo(true);
      await drawn();
      expect(under('_inc/ccs/tiles/classic')).toEqual(tiles);
      while (ed.canRedo) ed.redo(true);
      await drawn();
      expect(under('_inc/ccs/tiles/classic')).toEqual(again);
    }
    await closed();
    expect(under('_inc/ccs/tiles/classic')).toEqual(tiles);
  });

  const TILES = '_inc/ccs/tiles/classic';
  /** The starter theme with classic tiles drawn before its accent was made red, saved. */
  async function ownTiles() {
    const p = await ThemeProject.load(STARTER, nodeFs);
    ed.closeTheme();
    await ed.artBack;
    ed.forgetArt(p.dir);
    disk.clear();
    vi.stubGlobal('fetch', async (url: string) => {
      const data = String(url).startsWith('data:') ? decodeURIComponent(String(url).split(',').slice(1).join(',')) : disk.get(slashes(url).split('?')[0]);
      return new Response(data ?? null, { status: data === undefined ? 404 : 200 });
    });
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system' });
    ed.clearHistory();
    ed.rev++;
    await ed.applyLayout(LAYOUTS.find((l) => l.id === 'channel-grid')!, ['system']);
    await ed.applyTileStyle('classic');
    ed.setVar('accentColor', 'FF0000');
    await ed.save();
    await drawn();
    return under(TILES);
  }
  const undoAll = async () => {
    while (ed.dirtyCount) ed.undo(true);
    await drawn();
  };

  it('tiles stay as saved with a color tried in steps you undid', async () => {
    const tiles = await ownTiles();
    ed.applyPalette(palette('daylight'));
    await ed.applyTileStyle('classic');
    ed.setVar('textColor', 'EEEEEE');
    await drawn();
    expect(under(TILES)).not.toEqual(tiles);
    await undoAll();
    expect(under(TILES)).toEqual(tiles);
    ed.setVar('textColor', 'EEEEEE');
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(under(TILES)).toEqual(tiles);
    await ed.save();
    await closed();
    expect(under(TILES)).toEqual(tiles);
  });

  it('the tile style that is on already makes no step, and redo stays', async () => {
    await ownTiles();
    await ed.applyTileStyle('classic');
    await drawn();
    ed.setThemeTransition('fade');
    ed.undo(true);
    const steps = ed.undoStack.length;
    await ed.applyTileStyle('classic');
    await drawn();
    expect([ed.undoStack.length, ed.canRedo]).toEqual([steps, true]);
    // The same right after it was first put on.
    ed.setVar('accentColor', '00FF00');
    await ed.applyLayout(LAYOUTS.find((l) => l.id === 'channel-grid')!, ['system']);
    await ed.applyTileStyle('outline');
    await drawn();
    const first = ed.undoStack.length;
    await ed.applyTileStyle('outline');
    expect(ed.undoStack.length).toBe(first);
  });

  it('tiles are right after going back several steps at once, past a design on other screens', async () => {
    const tiles = await ownTiles();
    const steps = ed.undoStack.length;
    await ed.applyTileStyle('classic');
    await drawn();
    const again = under(TILES);
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'cinema')!, { views: ['basic', 'detailed', 'video', 'grid', 'gamecarousel'] });
    await drawn();
    const all = ed.undoStack.length;
    expect(under(TILES)).toEqual(again);
    ed.jumpTo(steps);
    await drawn();
    expect(under(TILES)).toEqual(tiles);
    ed.jumpTo(all);
    await drawn();
    expect(under(TILES)).toEqual(again);
  });

  it('tiles changed with nothing to save are what closing goes back to', async () => {
    await ownTiles();
    await ed.applyTileStyle('classic');
    await drawn();
    const again = under(TILES);
    expect(ed.dirtyCount).toBe(0);
    ed.setVar('accentColor', '00FF00');
    await ed.applyTileStyle('classic');
    await drawn();
    expect(under(TILES)).not.toEqual(again);
    await closed();
    expect(under(TILES)).toEqual(again);
  });

  it('tiles keep their new look with a color the theme had before it', async () => {
    const tiles = await ownTiles();
    ed.setVar('textColor', 'EEEEEE');
    await drawn();
    ed.applyPalette(palette('daylight'));
    await ed.applyTileStyle('classic');
    await drawn();
    const again = under(TILES);
    expect(again).not.toEqual(tiles);
    ed.setVar('textColor', 'EEEEEE');
    await drawn();
    ed.setVar('accentColor', 'FF0000');
    await drawn();
    expect(under(TILES)).toEqual(again);
    await undoAll();
    expect(under(TILES)).toEqual(tiles);
  });

  it.each(['undone', 'closed', 'saved', 'kept'])('tiles put on again in the same colors: %s', async (how) => {
    const tiles = await ownTiles();
    if (how !== 'kept') ed.setThemeTransition('fade');
    const steps = ed.undoStack.length;
    await ed.applyTileStyle('classic');
    await drawn();
    const again = under(TILES);
    expect(again).not.toEqual(tiles);
    expect(ed.undoStack.length).toBe(steps + 1);
    if (how === 'undone') {
      ed.undo(true);
      await drawn();
      expect(under(TILES)).toEqual(tiles);
      ed.redo(true);
      await drawn();
      expect(under(TILES)).toEqual(again);
      ed.undo(true);
      await drawn();
      await ed.save();
      ed.setThemeTransition('slide');
    }
    if (how === 'saved') await ed.save();
    await closed();
    expect(under(TILES)).toEqual(how === 'saved' || how === 'kept' ? again : tiles);
  });

  it.each(['closed', 'undone'])('tiles of a theme without design colors, after a design on the game screens and a palette (%s)', async (how) => {
    const p = await ThemeProject.load(STARTER, nodeFs);
    ed.closeTheme();
    await ed.artBack;
    ed.forgetArt(p.dir);
    disk.clear();
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system' });
    ed.rev++;
    await ed.applyLayout(LAYOUTS.find((l) => l.id === 'channel-grid')!, ['system']);
    await ed.applyTileStyle('classic');
    await ed.save();
    await drawn();
    const tiles = under('_inc/ccs/tiles/classic');
    expect(tiles.size).toBeGreaterThan(0);
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'cinema')!, { views: ['basic', 'detailed', 'video', 'grid', 'gamecarousel'] });
    await drawn();
    expect(ed.designColours()).not.toBeNull();
    // As before: the design was only put on the game screens.
    expect(under('_inc/ccs/tiles/classic')).toEqual(tiles);
    ed.applyPalette(palette('daylight'));
    await drawn();
    expect(under('_inc/ccs/tiles/classic')).not.toEqual(tiles);
    if (how === 'undone') {
      while (ed.dirtyCount) ed.undo(true);
      await drawn();
    } else await closed();
    expect(under('_inc/ccs/tiles/classic')).toEqual(tiles);
  });
});

describe.each([
  ['logos', MADE_DIR, (n: number) => ed.makeLogos(n ? 'plain' : 'badge', [sys('snes'), sys('megadrive')]), () => ed.removeMadeLogos(), () => ed.madeLogos()],
  ['backgrounds', BGS_DIR, (n: number) => ed.makeBgs(n ? 'pattern' : 'bigname', [sys('snes'), sys('megadrive')]), () => ed.removeMadeBgs(), () => ed.madeBgs()],
] as const)('undo past a save that cleaned up %s (#87)', (_, dir, make, remove, made) => {
  it('draws the first set again, and redo keeps the second', async () => {
    await make(0);
    await drawn();
    const first = under(dir);
    expect(first.size).toBe(2);
    await make(1);
    await ed.save();
    await drawn();
    const second = under(dir);
    expect([...first.keys()].some((f) => second.has(f))).toBe(false);
    ed.undo(true);
    expect(made()?.themes.size).toBe(2);
    await drawn();
    expect(wrong(first)).toEqual([]);
    ed.redo(true);
    await drawn();
    expect(wrong(second)).toEqual([]);
    // Saved again: the first set is cleaned up again, and closing changes nothing.
    ed.setThemeTransition('fade');
    await ed.save();
    await closed();
    expect(under(dir)).toEqual(second);
  });

  it('draws a set that was taken off again, in the colors the theme has then', async () => {
    await make(0);
    await drawn();
    const first = under(dir);
    await remove();
    await ed.save();
    await drawn();
    expect(under(dir).size).toBe(0);
    ed.undo(true);
    await drawn();
    expect(wrong(first)).toEqual([]);
  });

  it('is there when it’s saved and closed straight after the undo', async () => {
    await make(0);
    await drawn();
    const first = under(dir);
    await make(1);
    await ed.save();
    await drawn();
    ed.undo(true);
    await later(5);
    await ed.save();
    expect(ed.dirtyCount).toBe(0);
    await closed();
    expect(under(dir)).toEqual(first);
  });

  it('is as saved when the colors and fonts were changed before it was drawn again', async () => {
    await make(0);
    await drawn();
    const first = under(dir);
    await make(1);
    await ed.save();
    await drawn();
    ed.undo(true);
    await later(5);
    await ed.save();
    ed.applyPalette(palette('daylight'));
    await ed.setFontPair('racing');
    await drawn();
    expect(under(dir)).not.toEqual(first);
    await closed();
    expect(under(dir)).toEqual(first);
  });

  it('is drawn in full on the next start when the app went away halfway', async () => {
    await make(0);
    await drawn();
    const first = under(dir);
    await make(1);
    await ed.save();
    await drawn();
    ed.undo(true);
    await later(5);
    await ed.save();
    const p = ed.project!;
    onWrite = (f) => {
      if (f.includes(dir) && under(dir).size === 1) ed.project = null;
    };
    await drawn();
    onWrite = () => {};
    expect(ed.project).toBeNull();
    // The next start reads what is in the folder.
    const files = p.asSaved();
    files.goneMade = new Map();
    files.setAssets(p.assets.filter((a) => !a.rel.startsWith(`${dir}/`) || disk.has(`${slashes(p.dir)}/${a.rel}`)));
    for (const f of [...first.keys()].slice(1)) disk.delete(f);
    const rel = [...first.keys()][0].slice(p.dir.length + 1);
    files.setAssets([...files.assets.filter((a) => a.rel !== rel), { rel, kind: 'image', size: 0 }]);
    vi.spyOn(ThemeProject, 'load').mockResolvedValue(files);
    respond = (cmd) => (cmd === 'open_project' ? { recovered: null } : null);
    await ed.openTheme(p.dir);
    await drawn();
    expect(made()?.themes.size).toBe(2);
    expect(wrong(first)).toEqual([]);
  });

  it('isn’t cleaned up when it is taken off while the theme is being saved', async () => {
    await make(0);
    await ed.save();
    await drawn();
    const first = under(dir);
    ed.setThemeTransition('fade');
    respond = (cmd) => (cmd === 'save_files' ? remove().then(() => null) : null);
    await ed.save();
    respond = () => null;
    expect(made()).toBeNull();
    await closed();
    expect(under(dir)).toEqual(first);
  });
});
