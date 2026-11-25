// Suggestions that go well with a design (#63): every design, moving background, song and scroll
// sound has a mood, matches follow the moods, and "Use all" is one undo step.
import { afterEach, describe, expect, it, vi } from 'vitest';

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
const { DESIGNS } = await import('./theme/designs');
const { BUILT_IN_DESIGNS } = await import('./theme/designCatalog');
const { MOVING_BGS, MOVING_DIR, movingFileName } = await import('./theme/movingBg');
const { MUSIC, SCROLL_SOUNDS } = await import('./theme/sounds');
const { DESIGN_MOODS, MOODS, SCENE_MOODS, SONG_MOODS, SOUND_MOODS, moodWords, suggestionsFor } = await import('./theme/moods');
const { designMoving } = await import('./theme/designMoving');

const design = (id: string) => DESIGNS.find((d) => d.id === id)!;

async function fresh() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.clearHistory();
}

type Patched = { makeMovingFile?: unknown };
afterEach(() => {
  delete (ed as unknown as Patched).makeMovingFile;
});

describe('moods', () => {
  it('every design, moving background, song and scroll sound has at least one mood, from the list', () => {
    const tables: [Record<string, string[]>, string[]][] = [
      [DESIGN_MOODS, BUILT_IN_DESIGNS.map((d) => d.id)],
      [SCENE_MOODS, MOVING_BGS.map((b) => b.id)],
      [SONG_MOODS, MUSIC.map((m) => m.id)],
      [SOUND_MOODS, SCROLL_SOUNDS.map((s) => s.id)],
    ];
    for (const [table, ids] of tables) {
      for (const id of ids) {
        expect(table[id]?.length, id).toBeGreaterThan(0);
        for (const m of table[id]) expect(MOODS, `${id}: ${m}`).toContain(m);
      }
      // Nothing tagged that doesn't exist.
      for (const id of Object.keys(table)) expect(ids, id).toContain(id);
    }
  });

  it("suggests Lava lamp, Jazz Lounge, Typewriter key and Calm for Groovy '70s", () => {
    const s = suggestionsFor(design('groovy-70s'));
    expect(s.moving[0]).toBe('lava');
    expect(s.songs[0]).toBe('jazz');
    expect(s.sounds[0]).toBe('typewriter');
    expect(s.motion).toBe('calm');
    expect(moodWords(s.moods)).toBe('cozy and retro');
  });

  it('puts each design’s own moving background first, and has a song and sound for every design', () => {
    for (const d of BUILT_IN_DESIGNS) {
      const s = suggestionsFor(d);
      expect(s.moving[0], d.id).toBe(designMoving(d)!.id);
      expect(s.songs.length, d.id).toBeGreaterThan(0);
      expect(s.sounds.length, d.id).toBeGreaterThan(0);
      expect(new Set(s.moving).size).toBe(s.moving.length);
    }
    expect(suggestionsFor(design('arcade-marquee')).motion).toBe('lively');
    expect(suggestionsFor(design('horror')).songs[0]).toBe('spooky');
  });

  it('uses all four as one undo step, and leaves out what is in use already', async () => {
    await fresh();
    (ed as unknown as Patched).makeMovingFile = async (id: string, colours: never) => {
      const rel = `${MOVING_DIR}/${movingFileName(id, colours)}`;
      ed.project!.setAssets([...ed.project!.assets, { rel, kind: 'video', size: 0 }]);
      return `./${rel}`;
    };
    const steps = ed.undoStack.length;
    await ed.useSuggestions({ moving: 'lava', song: 'jazz', sound: 'typewriter', motion: 'calm' });
    expect(ed.movingBg()).toBe('lava');
    expect(ed.themeMusic()?.preset).toBe('jazz');
    expect(ed.themeScrollSound()?.preset).toBe('typewriter');
    expect(ed.motionFeel).toBe('calm');
    expect(ed.undoStack.length).toBe(steps + 1);
    ed.undo();
    expect(ed.movingBg()).toBeNull();
    expect(ed.themeMusic()?.preset ?? null).not.toBe('jazz');
    expect(ed.motionFeel).not.toBe('calm');
    ed.redo();
    // All in use now: nothing more to do.
    const now = ed.undoStack.length;
    await ed.useSuggestions({ moving: 'lava', song: 'jazz', sound: 'typewriter', motion: 'calm' });
    expect(ed.undoStack.length).toBe(now);
  });
});
