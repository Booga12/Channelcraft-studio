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

const other = <T>(run: () => T): T => {
  ed.gameIndex = 1;
  const r = run();
  ed.gameIndex = 0;
  return r;
};

it('several at once: hidden and deleted together, as one undo step, and the file stays whole', () => {
  // Its value gets longer when it's hidden, which moves the text after it.
  ed.setProp('md_genre', 'visible', 'true');
  ed.addElement('text');
  const name = ed.selected!;
  const [was, own] = [src(), ed.gameFile!.src];
  ed.clearHistory();
  ed.selection = ['md_genre', name];
  ed.deleteSelection();
  expect(visible('md_genre')).toBe('false');
  expect(part(name)).toBeUndefined();
  expect(ed.gameFile!.src).toBe(own.replace(/\s*<text name="text"[\s\S]*?<\/text>\s*(?=<\/view>)/, '\n').replace('<visible>true</visible>', '<visible>false</visible>').replace(/\n<\/view>/, ed.gameFile!.src.match(/\n\s*<\/view>/)![0]));
  expect(src()).toBe(was);
  expect(ed.undoStack).toHaveLength(1);
  ed.undo(true);
  expect(ed.gameFile!.src).toBe(own);
});

it('a part in this game’s file for more screens is hidden, not refused', () => {
  const f = ed.gameFile!;
  ed.commit('test', [{ file: f, patch: { start: 0, end: f.src.length, text: '<theme>\n<view name="detailed, video">\n<text name="mine" extra="true"><text>Hi</text><pos>0.1 0.1</pos><size>0.2 0.1</size></text>\n</view>\n</theme>' } }]);
  ed.setProp('mine', 'pos', '0.3 0.3');
  expect(part('mine')!.props.get('pos')!.value).toBe('0.3 0.3');
  expect(ed.deleteElement('mine')).toMatchObject({ removed: 1 });
  expect(visible('mine')).toBe('false');
});

it('a copy is this game’s too, with its picture, and can be deleted again', () => {
  const was = src();
  ed.selection = ['ccs_title'];
  ed.duplicate();
  const name = ed.selected!;
  expect(part(name)).toBeTruthy();
  expect(src()).toBe(was);
  expect(other(() => part(name))).toBeUndefined();
  expect(ed.deleteElement(name)).toMatchObject({ removed: 1 });
  expect(part(name)).toBeUndefined();
  ed.gameOnly = false;
  ed.addElement('image');
  const pic = ed.selected!;
  ed.setProp(pic, 'path', './art/x.png');
  const path = part(pic)!.props.get('path')!;
  ed.gameOnly = true;
  ed.duplicate();
  expect(ed.selected).not.toBe(pic);
  const theirs = part(ed.selected!)!.props.get('path')!;
  expect(theirs.raw).toBe('${themePath}/art/x.png');
  expect(theirs.value.replace(/\\/g, '/')).toBe(`${ed.project!.dir.replace(/\\/g, '/')}/${path.value.slice(2)}`);
});

it('a copy finds files named through a variable or in an expression', () => {
  const dir = ed.project!.dir.replace(/\\/g, '/');
  ed.gameOnly = false;
  const f = ed.project!.entry!;
  ed.commit('test', [{ file: f, patch: { start: f.src.indexOf('<view'), end: f.src.indexOf('<view'), text: '<variables><zart>./zart</zart></variables>\n' } }]);
  const copyOf = (path: string) => {
    ed.gameOnly = false;
    ed.addElement('image');
    ed.setProp(ed.selected!, 'path', path, { literal: true });
    ed.gameOnly = true;
    ed.duplicate();
    return part(ed.selected!)!.props.get('path')!;
  };
  expect(copyOf('${zart}/x.png').value.replace(/\\/g, '/')).toBe(`${dir}/zart/x.png`);
  expect(copyOf('firstfile("./a.png", "./b/c.png")').raw).toBe('firstfile("${themePath}/a.png", "${themePath}/b/c.png")');
  expect(copyOf('{game:image}').raw).toBe('{game:image}');
});

it('square corners for one game, where the theme rounds them', () => {
  ed.gameOnly = false;
  ed.setFrame('md_image', null);
  ed.setProp('md_image', 'roundCorners', '0.05');
  ed.gameOnly = true;
  const was = src();
  ed.setCorners('md_image', 0.02);
  ed.setCorners('md_image', 0);
  expect(part('md_image')!.props.get('roundCorners')!.value).toBe('0');
  expect(src()).toBe(was);
});

it('frames, shadows and animations: only on parts just this game has', () => {
  const was = src();
  const frame = { width: 2, color: 'FFFFFFFF', corners: 0 } as never;
  for (const go of [() => ed.setFrame('md_image', frame), () => ed.setFrame('md_image', null), () => ed.setShadow('md_image', 4), () => ed.setAnimation('md_image', null), () => ed.setAnimation('md_image', 'fade')]) {
    ed.toast = null;
    go();
    expect(src()).toBe(was);
    expect(ed.toast).toBeTruthy();
  }
  expect(ed.undoStack).toEqual([]);
  ed.addElement('image');
  const mine = ed.selected!;
  const own = ed.gameFile!.src;
  ed.setShadow(mine, 4);
  expect(ed.gameFile!.src).not.toBe(own);
  expect(src()).toBe(was);
});

it('the "Also show on" switches and removing a setting leave the theme alone', () => {
  const was = src();
  ed.setAlsoOn('ccs_title', 'video', false);
  expect(src()).toBe(was);
  ed.removeProp('md_description', 'pos');
  expect(src()).toBe(was);
  expect(ed.undoStack).toEqual([]);
  // This game's own value does go.
  ed.removeProp('md_genre', 'visible');
  expect(ed.undoStack).toHaveLength(1);
  expect(src()).toBe(was);
});

it('for every game when changes go to all of them', () => {
  ed.gameOnly = false;
  ed.deleteElement('ccs_title');
  ed.gameIndex = 1;
  expect(part('ccs_title')).toBeUndefined();
});

it('the switch goes to All where no game can be changed, and back again (#96)', () => {
  expect([ed.changesGoTo, ed.gameWaiting]).toEqual(['game', false]);
  const mine = ed.settings.system;
  try {
    ed.setSystem({ ...mine, name: 'nogames' });
    expect([ed.changesGoTo, ed.gameWaiting]).toEqual(['all', true]);
    // What it says is what happens.
    const was = src();
    ed.setProp('md_genre', 'visible', 'false');
    expect(src()).not.toBe(was);
  } finally {
    ed.setSystem(mine);
  }
  expect([ed.changesGoTo, ed.gameWaiting]).toEqual(['game', false]);
  prefs.v.realArtwork = false;
  expect(ed.changesGoTo).toBe('all');
  prefs.v.realArtwork = true;
  // The console screen never shows one game, so nothing is waiting there.
  ed.view = 'system';
  expect([ed.changesGoTo, ed.gameWaiting]).toEqual(['all', false]);
  ed.view = 'detailed';
  expect(ed.changesGoTo).toBe('game');
  ed.gameOnly = false;
  ed.consoleOnly = true;
  expect(ed.changesGoTo).toBe('console');
});
