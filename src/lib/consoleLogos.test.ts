// Console logos drawn by the app (#75): name logos for consoles with no logo picture, after your
// own logos in the picture list, undone exactly, kept by a new design and RetroBat's menu options.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const written: string[] = [];
const removed: (string | null)[] = [];
vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'download_font') return `_inc/fonts/${args.fileName}`;
    if (cmd === 'write_binary') written.push(args.path.replace(/\\/g, '/'));
    if (cmd === 'remove_unused_logos') {
      removed.push(args.keep);
      return ['badge-000000'];
    }
    return null;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { DESIGNS } = await import('./theme/designs');
const { drawLogo, logoFolder, logoLines, parseLogos, LOGOS_VAR, MADE_DIR } = await import('./theme/logoMaker');

const sys = (name: string) => ed.systems.find((s) => s.name === name)!;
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
  return p;
}

/** The console logo's picture list on a screen, as written. */
function logoPaths(view: string): string[] {
  const el = (ed.themeRes ?? ed.res)!.views.get(view)?.elements.get('logo');
  return (el?.history.get('path') ?? []).map((d) => d.raw);
}

type Patched = { logoFont?: unknown; drawLogoPng?: unknown };
beforeEach(() => {
  written.length = 0;
  // Drawing needs the app's window: here a font "loads" and each logo is a tiny stand-in PNG.
  (ed as unknown as Patched).logoFont = async () => "'test-font'";
  (ed as unknown as Patched).drawLogoPng = async () => 'iVBORw0KGgo=';
});
afterEach(() => {
  delete (ed as unknown as Patched).logoFont;
  delete (ed as unknown as Patched).drawLogoPng;
});

describe('console logos', () => {
  it('put long names on two lines, and name a folder by style and consoles', () => {
    expect(logoLines('Arcade')).toEqual(['Arcade']);
    expect(logoLines('Super Nintendo Entertainment System')).toEqual(['Super Nintendo', 'Entertainment System']);
    // Never a line starting with the dash.
    expect(logoLines('Megadrive - Genesis')).toEqual(['Megadrive -', 'Genesis']);
    expect(logoFolder('badge', ['snes', 'nes'])).toBe(logoFolder('badge', ['nes', 'snes']));
    expect(logoFolder('badge', ['snes'])).not.toBe(logoFolder('plain', ['snes']));
    expect(parseLogos('badge/badge-1a2b3c')).toEqual({ style: 'badge', folder: 'badge-1a2b3c' });
    expect(parseLogos('none')).toBeNull();
  });

  it('draw the name: a badge behind it, an outline, or plain', () => {
    const calls: string[] = [];
    const c = {
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineJoin: 'round',
      textAlign: 'left',
      textBaseline: 'top',
      clearRect: () => calls.push('clear'),
      beginPath: () => {},
      roundRect: () => calls.push('badge'),
      fill: () => calls.push(`fill ${c.fillStyle}`),
      fillText: (t: string) => calls.push(`text ${t} ${c.fillStyle}`),
      strokeText: (t: string) => calls.push(`outline ${t} ${c.strokeStyle}`),
      measureText: (t: string) => ({ width: t.length * parseInt(c.font) * 0.55 }),
    };
    const colours = { text: 'EEEEEE', accent: 'C0392B', accentText: 'FFFFFF' };
    drawLogo(c as never, 'Space Console', 'badge', colours, 'x');
    expect(calls).toEqual(['clear', 'badge', 'fill #C0392B', 'text Space Console #FFFFFF']);
    calls.length = 0;
    drawLogo(c as never, 'Space Console', 'outlined', colours, 'x');
    expect(calls).toEqual(['clear', 'outline Space Console #C0392B', 'text Space Console #EEEEEE']);
    calls.length = 0;
    drawLogo(c as never, 'Super Nintendo Entertainment System', 'plain', colours, 'x');
    expect(calls).toEqual(['clear', 'text Super Nintendo #EEEEEE', 'text Entertainment System #EEEEEE']);
    // Big, but always inside the picture.
    expect(parseInt(c.font)).toBeLessThanOrEqual(104);
  });

  it('make logos for consoles without one, after your own logos in the list, as one undo step', async () => {
    const p = await fresh();
    // One console has a logo of its own: it isn't drawn.
    p.setAssets([...p.assets, { rel: '_inc/systems/logos/nes.png', kind: 'image', size: 0 }]);
    const steps = ed.undoStack.length;
    await ed.makeLogos('badge', [sys('nes'), sys('snes'), sys('megadrive')]);
    expect(ed.undoStack.length).toBe(steps + 1);
    const made = ed.madeLogos()!;
    expect(made.style).toBe('badge');
    expect([...made.themes].sort()).toEqual([sys('megadrive').theme, sys('snes').theme].sort());
    expect(written.filter((w) => w.includes(`${MADE_DIR}/${made.folder}/`)).length).toBe(2);
    expect(written.some((w) => w.endsWith('/nes.png'))).toBe(false);
    // Your folder first (.svg, .png), then the made one: the first that exists wins.
    expect(logoPaths('system').at(-1)).toBe(`./${MADE_DIR}/${made.folder}/\${system.theme}.png`);
    expect(logoPaths('system')[0]).toBe('./_inc/systems/logos/${system.theme}.svg');
    expect(ed.logoRows(true).find((r) => r.system.name === 'snes')).toMatchObject({ own: false, made: true });
    expect(ed.logoRows(true).find((r) => r.system.name === 'nes')).toMatchObject({ own: true, made: false });
    // Undo: the made logos are off the screens again.
    ed.undo();
    expect(ed.madeLogos()).toBeNull();
    expect(logoPaths('system').some((x) => x.includes(MADE_DIR))).toBe(false);
  });

  it('redraw them in another style, keeping the consoles made before, and take them off', async () => {
    await fresh();
    await ed.makeLogos('badge', [sys('snes')]);
    await ed.makeLogos('plain', [sys('megadrive')]);
    const made = ed.madeLogos()!;
    expect(made.style).toBe('plain');
    expect([...made.themes].sort()).toEqual([sys('megadrive').theme, sys('snes').theme].sort());
    await ed.removeMadeLogos();
    expect(ed.madeLogos()).toBeNull();
    expect((ed.themeRes ?? ed.res)!.vars.get(LOGOS_VAR)?.value).toBe('none');
  });

  it('stay through a new design and RetroBat menu options', async () => {
    await fresh();
    await ed.makeLogos('outlined', [sys('snes')]);
    const folder = ed.madeLogos()!.folder;
    await ed.applyDesign(design('cinema'), { movingBg: false });
    expect(ed.madeLogos()?.folder).toBe(folder);
    expect(logoPaths('system').at(-1)).toContain(`${MADE_DIR}/${folder}/`);
    const ok = await ed.applyMenuOptions({ systemViews: [], gameDesigns: ['cinema'], colorSets: [], motion: false });
    expect(ok).toBe(true);
    expect(ed.madeLogos()?.folder).toBe(folder);
    const games = [...ed.project!.files.values()].find((f) => f.rel.includes('games-cinema'))!.src;
    // Written relative to the options folder (_inc/ccs/options).
    expect(games).toContain(`/logos/${folder}/\${system.theme}.png`);
  });

  it('delete made-logo folders the saved theme no longer uses', async () => {
    const p = await fresh();
    await ed.makeLogos('badge', [sys('snes')]);
    const folder = ed.madeLogos()!.folder;
    await ed.save();
    p.setAssets([...p.assets, { rel: `${MADE_DIR}/badge-000000/snes.png`, kind: 'image', size: 0 }]);
    removed.length = 0;
    await ed.removeUnusedMade();
    expect(removed).toEqual([folder]);
    expect(p.assets.some((a) => a.rel.includes('badge-000000'))).toBe(false);
    expect(ed.madeLogos()?.folder).toBe(folder);
  });

  it('say so when the heading font can’t be had, and change nothing', async () => {
    await fresh();
    (ed as unknown as Patched).logoFont = async () => null;
    const steps = ed.undoStack.length;
    await ed.makeLogos('badge', [sys('snes')]);
    expect(ed.undoStack.length).toBe(steps);
    expect(written.length).toBe(0);
  });

  it('start in Plain on pixel designs, Badge otherwise', async () => {
    await fresh();
    expect(ed.defaultLogoStyle()).toBe('badge');
    await ed.applyDesign(design('pixel'), { movingBg: false });
    expect(ed.defaultLogoStyle()).toBe('plain');
  });
});
