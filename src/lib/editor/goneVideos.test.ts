// Undo past a save that cleaned up a moving background's video (#92): the same video is there again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
/** The videos in the theme's folder, as base64. */
const disk = new Map<string, string>();
let writes = 0;
let onSave: () => void = () => {};
let locked = false;
const slashes = (path: unknown) => String(path).replace(/\\/g, '/');
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === 'write_binary' && String(args.path).endsWith('.webm')) {
      if (locked) throw new Error('in use');
      writes++;
      disk.set(slashes(args.path), String(args.base64));
    }
    if (cmd === 'save_files') onSave();
    if (cmd === 'download_font') return `_inc/fonts/${args.fileName}`;
    if (cmd !== 'remove_unused_moving') return null;
    // As the app does: only these go.
    const unused = (args.unused as string[]).map((k) => k.toLowerCase());
    const gone = [...disk.keys()].filter((f) => unused.includes(f.split('/').pop()!.toLowerCase()));
    for (const f of gone) disk.delete(f);
    return gone.map((f) => f.split('/').pop()!);
  },
  convertFileSrc: (p: string) => p,
}));
vi.mock('../raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('../editor.svelte');
const { ThemeProject } = await import('../theme/project');
const { nodeFs } = await import('../theme/nodefs');
const { PALETTES } = await import('../theme/presets');
const { MOVING_DIR, movingFileName } = await import('../theme/movingBg');

const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** What is in the folder: video name and what it holds. */
const videos = () => new Map([...disk].map(([f, data]) => [f.split('/').pop()!, atob(data)]));
const named = () => ed.movingBgNamed()?.split('/').pop();
/** The theme's video is there, in the folder and for the editor, and holds `what`. */
function expectVideo(what: string) {
  expect(videos().get(named()!)).toBe(what);
  expect(ed.movingBg()).toBe(what.split(' ')[0]);
}

type Patched = { makeMovingFile?: unknown };
let leave = () => {};
let size = 0;
beforeEach(async () => {
  onSave = () => {};
  locked = false;
  size = 0;
  disk.clear();
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.closeTheme();
  await ed.artBack;
  ed.forgetArt(p.dir);
  Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false, gameOnly: false, locked: {} });
  ed.rev++;
  // As EditorView does, after every change.
  let seen: unknown[] = [];
  const timer = setInterval(() => {
    if (seen[0] === ed.rev && seen[1] === ed.project) return;
    seen = [ed.rev, ed.project];
    ed.syncDesignArt();
  }, 1);
  leave = () => clearInterval(timer);
  vi.stubGlobal('fetch', async (url: string) => {
    const data = disk.get(slashes(url).split('?')[0]);
    if (data === undefined) return new Response(null, { status: 404 });
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    if (!size) return new Response(bytes);
    // A big one, without making it.
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(size) };
  });
  // Making a video needs the app's window: here it holds its scene and accent.
  (ed as unknown as Patched).makeMovingFile = async (id: string, colours: NonNullable<ReturnType<typeof ed.designColours>>) => {
    const rel = `${MOVING_DIR}/${movingFileName(id, colours)}`;
    disk.set(slashes(`${ed.project!.dir}/${rel}`), btoa(`${id} ${colours.accent}`));
    const q = ed.project!;
    if (!q.assets.some((a) => a.rel === rel)) q.setAssets([...q.assets, { rel, kind: 'video', size: 0 }]);
    return `./${rel}`;
  };
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.clearHistory();
  writes = 0;
});
afterEach(async () => {
  ed.closeTheme();
  await ed.artBack;
  leave();
  delete (ed as unknown as Patched).makeMovingFile;
  vi.unstubAllGlobals();
});

describe('a moving background whose video a save cleaned up', () => {
  /** Bokeh, then aurora in other colors, saved: only aurora's video is left. */
  async function two() {
    await ed.setMovingBg('bokeh');
    const first = videos().get(named()!)!;
    ed.applyPalette(PALETTES.find((x) => x.id === 'daylight')!);
    await ed.setMovingBg('aurora');
    const second = videos().get(named()!)!;
    await ed.save();
    expect(ed.dirtyCount).toBe(0);
    expect([...videos().values()]).toEqual([second]);
    return { first, second };
  }

  it('is there again after undo, and the newer one after redo', async () => {
    const { first, second } = await two();
    ed.undo(true);
    await later(20);
    expectVideo(first);
    ed.redo(true);
    await later(20);
    expectVideo(second);
    // Only what was missing was written, once.
    expect(writes).toBe(1);
  });

  it('goes back and forth over more saves', async () => {
    const { first, second } = await two();
    ed.undo(true);
    await ed.save();
    expectVideo(first);
    expect(videos().size).toBe(1);
    ed.redo(true);
    await ed.save();
    expectVideo(second);
    expect(videos().size).toBe(1);
  });

  it('is there when saved and closed straight after the undo', async () => {
    const { first } = await two();
    ed.undo(true);
    await ed.save();
    ed.closeTheme();
    await ed.artBack;
    expect([...videos().values()]).toEqual([first]);
  });

  it('comes back when it was taken off', async () => {
    await ed.setMovingBg('bokeh');
    const first = videos().get(named()!)!;
    await ed.setMovingBg(null);
    await ed.save();
    expect(videos().size).toBe(0);
    ed.undo(true);
    await later(20);
    expectVideo(first);
  });

  it('is tried again when its file couldn’t be written', async () => {
    const { first } = await two();
    locked = true;
    ed.undo(true);
    await later(20);
    expect(ed.movingBg()).toBeNull();
    locked = false;
    ed.setThemeTransition('fade');
    await later(20);
    expectVideo(first);
  });

  it('goes in a version kept straight after the undo', async () => {
    const { first } = await two();
    ed.undo(true);
    await ed.keepVersion('Mine');
    expectVideo(first);
  });
});

it('a video that can’t be kept in memory stays in the folder', async () => {
  await ed.setMovingBg('bokeh');
  await ed.setMovingBg('aurora');
  size = 101 * 1024 * 1024;
  await ed.save();
  // These two, and the one the design came with.
  expect(videos().size).toBe(3);
  // There is room for it the next time.
  size = 0;
  ed.setThemeTransition('fade');
  await ed.save();
  expect(videos().size).toBe(1);
});

it('the video just saved stays when it is taken off during that save', async () => {
  await ed.setMovingBg('bokeh');
  const saved = videos().get(named()!)!;
  onSave = () => {
    onSave = () => {};
    ed.undo(true);
  };
  await ed.save();
  expect(videos().get(named()!)).not.toBe(saved);
  expect([...videos().values()]).toContain(saved);
});

it('a video that is ready while a save looks at the old ones stays', async () => {
  await ed.setMovingBg('bokeh');
  await ed.setMovingBg('aurora');
  const read = globalThis.fetch;
  let picked: Promise<unknown> | null = null;
  vi.stubGlobal('fetch', async (url: string) => {
    picked ??= Promise.resolve(ed.setMovingBg('waves'));
    await picked;
    return read(url);
  });
  await ed.save();
  expect(picked).not.toBeNull();
  expect(named()).toContain('waves');
  expect(videos().has(named()!)).toBe(true);
  expect(ed.movingBg()).toBe('waves');
});
