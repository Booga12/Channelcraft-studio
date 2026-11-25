// The preview's sound (#65): off when the app starts, the volume remembered, a step counter for
// the scroll sound, and the scroll sound of the screen shown.
import { describe, expect, it, vi } from 'vitest';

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
const { prefs } = await import('./prefs.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');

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

describe('preview sound', () => {
  it('starts off, at half volume', () => {
    expect(ed.soundOn).toBe(false);
    expect(prefs.v.soundVolume).toBe(0.5);
  });

  it('counts every step to another game or console', async () => {
    await fresh();
    ed.view = 'detailed';
    const s0 = ed.steps;
    ed.stepGame(1);
    ed.stepGame(-1);
    expect(ed.steps).toBe(s0 + 2);
    ed.view = 'system';
    ed.stepSystem(1);
    expect(ed.steps).toBe(s0 + 3);
    // A Replay is not a step: no scroll sound.
    ed.replayAnimations();
    expect(ed.steps).toBe(s0 + 3);
  });

  it('plays the scroll sound of the screen shown, and nothing where there is none', async () => {
    await fresh();
    await ed.setScrollSound(null);
    ed.view = 'system';
    expect(ed.screenScrollSound()).toBeNull();
    await ed.setScrollSound({ preset: 'blip' });
    expect(ed.screenScrollSound()?.preset).toBe('blip');
    expect(ed.screenScrollSound()?.abs?.replaceAll('\\', '/')).toMatch(/_inc\/ccs\/sounds\/blip\.wav$/);
    ed.view = 'detailed';
    expect(ed.screenScrollSound()?.preset).toBe('blip');
    // The overlay screen has no list or carousel.
    ed.view = 'screen';
    expect(ed.screenScrollSound()).toBeNull();
  });
});
