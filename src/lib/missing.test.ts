// What a finished theme usually has and this one doesn't (#94): what counts as missing, adding it,
// and what the AI is told.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, a: Record<string, string>) => (cmd === 'download_font' ? `_inc/fonts/${a.fileName}` : null), convertFileSrc: (p: string) => p }));
vi.mock('./raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('./editor.svelte');
const { runAi } = await import('./editor/ai');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { DESIGNS } = await import('./theme/designs');
const { menuLook } = await import('./theme/missing');

type Told = { key: string; need: string; screens?: string[]; hidden?: boolean; left_out_by_user?: boolean; can_add: boolean };
const ids = () => ed.missing.map((m) => m.id);
const get = (id: string) => ed.missingAll.find((m) => m.id === id);
const src = () => ed.project!.entry!.src;
const ask = async (tool: string, args: unknown = {}) => {
  const r = await runAi(ed, tool, args, { expiresAt: Date.now() + 20_000, client: 'Test' });
  return { ok: r.ok, text: r.result.text, data: r.ok ? JSON.parse(r.result.text) : null };
};
const told = async (id: string) => ((await ask('check_theme')).data.missing as Told[]).find((m) => m.key === `missing|${id}`);

async function open(design: string | null = 'magazine') {
  ed.closeTheme();
  await ed.artBack;
  ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  Object.assign(ed, { screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false, gameOnly: false, locked: {}, aiTimes: [], healthIgnored: {}, taken: {} });
  ed.rev++;
  if (design) await ed.applyStarter({ design, artFrom: null });
  ed.clearHistory();
}
/** A theme of only these lines. */
async function bare(xml: string) {
  await open(null);
  const f = ed.project!.entry!;
  ed.commit('test', [{ file: f, patch: { start: 0, end: f.src.length, text: `<theme>\n<formatVersion>7</formatVersion>\n${xml}\n</theme>` } }]);
  ed.clearHistory();
}
beforeEach(() => open());

describe('what counts as missing', () => {
  it('nothing needed is missing from any design', async () => {
    for (const d of DESIGNS) {
      await open(d.id);
      expect(ed.missing.filter((m) => m.need === 'needed'), d.id).toEqual([]);
    }
  });

  it('what RetroBat draws by itself is not missing, but hiding it is', async () => {
    await bare('<view name="system"/><view name="basic"/><view name="detailed"/>');
    expect(ids()).toEqual(['consoleart', 'video', 'achievements', 'manual', 'savedgame', 'menu']);
    await bare('<view name="system"><carousel name="systemcarousel"><visible>false</visible></carousel></view><view name="detailed"><text name="md_description"><visible>false</visible></text></view>');
    expect(get('wheel')).toMatchObject({ need: 'needed', views: ['system'], hidden: { system: 'systemcarousel' } });
    expect(get('md_description')).toMatchObject({ need: 'nice', views: ['detailed'], hidden: { detailed: 'md_description' } });
  });

  it('a grid shows no details by itself', async () => {
    await bare('<view name="grid"><imagegrid name="gamegrid"/></view>');
    expect(ids()).toEqual(expect.arrayContaining(['gamename', 'md_description', 'md_rating']));
    await bare('<variables><t>{game:name}</t></variables><view name="grid"><imagegrid name="gamegrid"/><text name="x" extra="true"><text>${t}</text></text><text name="y" extra="true"><text>{game:desc}</text></text></view>');
    expect(ids()).not.toEqual(expect.arrayContaining(['gamename']));
    expect(ids()).not.toEqual(expect.arrayContaining(['md_description']));
  });

  it('the same thing under another name counts, and one screen of a theme with its own styles is enough', async () => {
    await bare('<view name="detailed"><video name="clip" extra="true"><path>{game:video}</path></video></view>');
    expect(ids()).not.toContain('video');
    await bare('<view name="grid"/><customView name="Mine" inherits="detailed"><textlist name="gamelist"/></customView>');
    expect(ids()).not.toContain('md_rating');
  });

  it('something hidden on one console only is there', async () => {
    await bare(`<view name="detailed"><text name="md_description"><visible>true</visible><visible if="\${system.theme} == '${ed.consoleTheme}'">false</visible></text></view>`);
    expect(ids()).not.toContain('md_description');
  });
});

describe('adding it', () => {
  it('every missing thing of every design can be added, everywhere, as one undo step', async () => {
    for (const d of DESIGNS.slice(0, 6)) {
      await open(d.id);
      for (const id of ids()) {
        const was = src();
        const view = ed.view;
        expect(ed.addMissing(get(id)!), `${d.id} ${id}`).toBe(true);
        expect(ids(), `${d.id} ${id}`).not.toContain(id);
        expect(ed.undoStack).toHaveLength(1);
        expect(ed.view).toBe(view);
        ed.undo(true);
        expect(src()).toBe(was);
        ed.clearHistory();
      }
    }
  });

  it('all of them together leave a theme with nothing missing and no new problems', async () => {
    const before = ed.healthIssues.map((i) => i.text);
    for (let i = 0; i < 30 && ed.missing.length; i++) ed.addMissing(ed.missing[0]);
    expect(ids()).toEqual([]);
    expect(ed.healthIssues.map((i) => i.text).filter((t) => !before.includes(t))).toEqual([]);
  });

  it('the menu follows the theme’s colors', async () => {
    ed.addMissing(get('menu')!);
    const look = () => menuLook(ed.themeRes, (c) => c)!;
    expect(look().background).toBe(ed.themeRes!.vars.get('designBackground')!.value);
    expect(look().bar).toBe(ed.themeRes!.vars.get('designAccent')!.value);
    expect(ed.screens.some((s) => s.view === 'menu')).toBe(true);
  });

  it('the tags stand together, clear of the clock, written like the other details', () => {
    for (const id of ['md_playcount', 'achievements', 'manual', 'savedgame']) ed.addMissing(get(id)!);
    for (const view of ['detailed', 'video', 'grid', 'gamecarousel']) {
      const els = ed.themeRes!.views.get(view)!.elements;
      const at = ['timesplayedtag', 'achievementstag', 'manualtag', 'savedgametag'].map((n) => els.get(n)!.props.get('pos')!.value.split(' ').map(Number));
      // In tag sizes from the first one: each touches another, no two are in the same place.
      const cells = at.map(([x, y]) => [Math.round((x - at[0][0]) / 0.14), Math.round((y - at[0][1]) / 0.04)]);
      at.forEach(([x, y], i) => {
        expect(Math.abs(x - at[0][0] - cells[i][0] * 0.14) + Math.abs(y - at[0][1] - cells[i][1] * 0.04), view).toBeLessThan(0.002);
        expect(x + 0.14 <= 0.921 || y >= 0.099, `${view} clock`).toBe(true);
      });
      expect(new Set(cells.map(String)).size, view).toBe(4);
      for (const c of cells) expect(cells.some((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) === 1), view).toBe(true);
      expect(els.get('manualtag')!.props.get('fontPath')?.value).toBe(els.get('md_developer')!.props.get('fontPath')?.value);
    }
  });

  it('not while changes go to one console, nor when it is locked', () => {
    const m = get('md_playcount') ?? ed.missing[0];
    ed.consoleOnly = true;
    expect(ed.addMissing(m)).toBe(false);
    expect(ed.undoStack).toEqual([]);
  });

  it('"No thanks" and Show again', () => {
    ed.ignoreHealth(get('menu')!);
    expect(ids()).not.toContain('menu');
    ed.unignoreHealth();
    expect(ids()).toContain('menu');
  });
});

describe('what the AI is told', () => {
  it('what is missing, and whether you left it out', async () => {
    expect(await told('menu')).toMatchObject({ need: 'extra', can_add: true });
    expect((await told('menu'))!.left_out_by_user).toBeUndefined();
    ed.ignoreHealth(get('menu')!);
    expect(await told('menu')).toMatchObject({ left_out_by_user: true });
    // Deleted by you, on both ways to delete.
    await bare('<view name="grid"><imagegrid name="gamegrid"/><text name="a" extra="true"><text>{game:name}</text></text><text name="b" extra="true"><text>{game:desc}</text></text></view>');
    ed.view = 'grid';
    ed.deleteElement('a');
    ed.selection = ['b'];
    ed.deleteSelection();
    expect(await told('gamename')).toMatchObject({ need: 'needed', left_out_by_user: true, screens: ['grid'] });
    expect(await told('md_description')).toMatchObject({ left_out_by_user: true });
    expect((await told('md_rating'))!.left_out_by_user).toBeUndefined();
  });

  it('it adds only what it names, as one step', async () => {
    const r = await ask('fix_problems', { keys: ['missing|menu'] });
    expect(r.data).toMatchObject({ changed: true });
    expect(ids()).not.toContain('menu');
    expect(ed.undoStack).toHaveLength(1);
    expect((await ask('fix_problems', { keys: ['missing|nothing'] })).ok).toBe(false);
    const left = ids();
    await ask('fix_problems');
    expect(ids()).toEqual(left);
  });

  it('not a locked part', async () => {
    await bare('<view name="detailed"><text name="md_description"><visible>false</visible></text></view>');
    ed.locked = { md_description: true };
    expect(await told('md_description')).toMatchObject({ hidden: true, can_add: false });
    const r = await ask('fix_problems', { keys: ['missing|md_description'] });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('locked');
  });
});
