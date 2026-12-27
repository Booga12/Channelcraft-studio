// The Delete buttons in the quick bar and Properties while changes go to one game only (#95):
// the part goes for that game, and every other game keeps it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, a: Record<string, string>) => (cmd === 'download_font' ? `_inc/fonts/${a.fileName}` : null), convertFileSrc: (p: string) => p }));
vi.mock('./raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('./editor.svelte');
const { prefs } = await import('./prefs.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');

const real = prefs.v.realArtwork;
const part = (n: string) => ed.currentView!.elements.get(n);
const visible = (n: string) => part(n)?.props.get('visible')?.value ?? 'true';
const src = () => ed.project!.entry!.src;

beforeEach(async () => {
  ed.closeTheme();
  await ed.artBack;
  ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  Object.assign(ed, { screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false, gameOnly: false, locked: {}, taken: {} });
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.gameSystems = [ed.settings.system.name];
  ed.games = { [ed.settings.system.name]: ['mario', 'zelda'].map((n) => ({ path: `C:/roms/snes/${n}.sfc`, name: n, media: {}, fields: {} })) as never };
  ed.gameIndex = 0;
  prefs.v.realArtwork = true;
  ed.view = 'detailed';
  ed.gameOnly = true;
  // The first change for one game also tells the theme where games keep their own files.
  ed.setProp('md_genre', 'visible', 'true');
  ed.clearHistory();
  expect(ed.gameEditing).toBe(true);
});
afterEach(() => {
  Object.assign(ed, { games: {}, gameSystems: [], gameOnly: false, consoleOnly: false });
  prefs.v.realArtwork = real;
});

it('hides it for this game, in one undo step, and leaves the theme alone', () => {
  for (const name of ['md_description', 'ccs_title']) {
    const was = src();
    ed.selection = [name];
    expect(ed.deleteElement(name)).toMatchObject({ removed: 1, kept: 0 });
    expect(src(), name).toBe(was);
    expect(visible(name), name).toBe('false');
    ed.gameIndex = 1;
    expect(visible(name), `${name}, other game`).toBe('true');
    ed.gameIndex = 0;
    expect(ed.undoStack).toHaveLength(1);
    ed.undo(true);
    expect(visible(name), name).toBe('true');
    ed.clearHistory();
  }
  expect(ed.taken).toEqual({});
});

it('also when changes were going to one console before', () => {
  const was = src();
  ed.consoleOnly = true;
  ed.deleteElement('md_description');
  expect(src()).toBe(was);
  expect(visible('md_description')).toBe('false');
});

it('really deletes a part only this game has', () => {
  const was = src();
  ed.addElement('text');
  const name = ed.selected!;
  expect(part(name)!.defs.every((d) => d.file === ed.gameFile)).toBe(true);
  expect(ed.deleteElement(name)).toMatchObject({ removed: 1 });
  expect(part(name)).toBeUndefined();
  expect(src()).toBe(was);
});

it('says why when one game can’t go without it, instead of deleting it for all', () => {
  const was = src();
  ed.toast = null;
  expect(ed.deleteElement('gamelist')).toMatchObject({ removed: 0, told: true });
  expect(ed.toast).toBeTruthy();
  expect(src()).toBe(was);
  expect(ed.undoStack).toEqual([]);
});

it('for every game when changes go to all of them', () => {
  ed.gameOnly = false;
  ed.deleteElement('ccs_title');
  ed.gameIndex = 1;
  expect(part('ccs_title')).toBeUndefined();
});
