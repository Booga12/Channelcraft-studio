// Surprise me (#74): a random design with matching moving background, song, scroll sound and
// motion, as one undo step; your colors, layouts or sounds stay when asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string) => {
    if (cmd === 'download_font') throw new Error('offline');
    return null;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { appliedDesign, appliedGameLayout, appliedSystemLayout } = await import('./theme/presets');
const { MOVING_DIR, movingFileName } = await import('./theme/movingBg');
const { suggestionsFor } = await import('./theme/moods');

async function fresh() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.clearHistory();
  return p;
}

type Patched = { makeMovingFile?: unknown };
beforeEach(() => {
  // Making a video needs the app's window: here it is "made" at once.
  (ed as unknown as Patched).makeMovingFile = async (id: string, colours: never) => {
    const rel = `${MOVING_DIR}/${movingFileName(id, colours)}`;
    if (!ed.project!.assets.some((a) => a.rel === rel)) ed.project!.setAssets([...ed.project!.assets, { rel, kind: 'video', size: 0 }]);
    return `./${rel}`;
  };
});
afterEach(() => {
  delete (ed as unknown as Patched).makeMovingFile;
  vi.restoreAllMocks();
});

describe('surprise me', () => {
  it('brings a matching moving background, song, scroll sound and motion, as one undo step', async () => {
    const p = await fresh();
    const before = p.entry!.src;
    const steps = ed.undoStack.length;
    await ed.surprise();
    const d = appliedDesign(p, 'system')!;
    const s = suggestionsFor(d);
    expect(s.moving.slice(0, 9)).toContain(ed.movingBg());
    expect(s.songs.slice(0, 2)).toContain(ed.themeMusic()?.preset);
    expect(s.sounds.slice(0, 3)).toContain(ed.themeScrollSound()?.preset);
    expect(ed.motionFeel).toBe(s.motion);
    expect(ed.undoStack.length).toBe(steps + 1);
    ed.undo();
    expect(p.entry!.src).toBe(before);
  });

  it('keeps your colors, layouts and sounds when asked', async () => {
    const p = await fresh();
    await ed.setMusic({ preset: 'spooky' });
    await ed.setScrollSound({ preset: 'thump' });
    const colours = ed.designColours();
    const sys = appliedSystemLayout(p);
    const game = appliedGameLayout(p, 'detailed');
    await ed.surprise({ keepColours: true, keepLayouts: true, keepSounds: true });
    expect(ed.designColours()?.accent).toBe(colours?.accent);
    expect(ed.designColours()?.bg).toBe(colours?.bg);
    expect(appliedSystemLayout(p)).toBe(sys);
    expect(appliedGameLayout(p, 'detailed')).toBe(game);
    expect(ed.themeMusic()?.preset).toBe('spooky');
    expect(ed.themeScrollSound()?.preset).toBe('thump');
  });

  it('leaves the moving background alone when designs shouldn’t bring one', async () => {
    await fresh();
    await ed.surprise({ movingBg: false });
    expect(ed.movingBg()).toBeNull();
  });
});
