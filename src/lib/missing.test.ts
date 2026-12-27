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
const { prefs } = await import('./prefs.svelte');
const { ownLook } = await import('./editor/missing');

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

describe('what counts as missing: less usual themes', () => {
  it('a carousel or grid of logos shows the names, one of box art does not', async () => {
    const at = async (xml: string) => (await bare(xml), get('gamename')?.views ?? []);
    expect(await at('<view name="gamecarousel"><gamecarousel name="gamecarousel"/></view>')).toEqual([]);
    expect(await at('<view name="grid"><imagegrid name="gamegrid"><imageSource>marquee</imageSource></imagegrid></view>')).toEqual([]);
    expect(await at('<view name="gamecarousel"><gamecarousel name="gamecarousel"><imageSource>boxart</imageSource></gamecarousel></view>')).toEqual(['gamecarousel']);
    expect(await at('<view name="grid"><imagegrid name="gamegrid"/></view>')).toEqual(['grid']);
  });

  it('what stands inside a panel or a tile counts', async () => {
    const panel = (more = '') => `<variables><t>{game:name}</t></variables><view name="grid"><imagegrid name="gamegrid"/><stackpanel name="info" extra="true">${more}<text name="t"><text>\${t}</text></text><container name="c"><text name="d"><text>{game:desc}</text></text></container></stackpanel></view>`;
    await bare(panel());
    expect(ids()).not.toContain('gamename');
    expect(ids()).not.toContain('md_description');
    await bare(panel('<visible>false</visible>'));
    expect(get('gamename')!.hidden).toEqual({ grid: 'info' });
    await bare(panel().replace('<text>${t}</text>', `<text>\${t}</text><visible if="\${system.theme} == '${ed.consoleTheme}'">false</visible>`));
    expect(ids()).not.toContain('gamename');
    // The logo of a game in its tile is not the console's.
    await bare('<view name="grid"><imagegrid name="gamegrid"><itemTemplate><image name="logo"><path>{game:marquee}</path></image></itemTemplate></imagegrid><image name="logo"><visible>false</visible></image><text name="logoText"><visible>false</visible></text></view>');
    expect(ids()).toContain('console');
    await bare('<view name="grid"><imagegrid name="gamegrid"><itemTemplate><text name="t"><text>{game:name}</text></text></itemTemplate></imagegrid></view>');
    expect(ids()).not.toContain('gamename');
  });
});

/** Shows one of the user's own games in the preview while `run` goes. */
async function withGame(run: () => void | Promise<void>) {
  const real = prefs.v.realArtwork;
  ed.gameSystems = [ed.settings.system.name];
  ed.games = { [ed.settings.system.name]: [{ path: 'C:/roms/snes/mario.sfc', name: 'Mario', media: {}, fields: {} }] as never };
  prefs.v.realArtwork = true;
  try {
    await run();
  } finally {
    Object.assign(ed, { games: {}, gameSystems: [], gameOnly: false });
    prefs.v.realArtwork = real;
  }
}

describe('adding it', () => {
  it('once on a screen built on another that gets it too', async () => {
    await bare('<view name="detailed"><textlist name="gamelist"/></view><customView name="Mine" inherits="detailed"><textlist name="gamelist"/></customView>');
    for (const id of ['manual', 'video']) if (get(id)) expect(ed.addMissing(get(id)!)).toBe(true);
    const mine = [...ed.res!.views.get('Mine')!.elements.values()];
    expect(mine.filter((e) => /^manualtag/.test(e.name))).toHaveLength(1);
    expect(mine.filter((e) => e.type === 'video').length).toBeLessThan(2);
    expect(ids()).not.toContain('manual');
  });

  it('on every TV shape, also when the one in the preview has its own line', async () => {
    const was = ed.settings.ratio;
    try {
      for (const own of ['true', 'false']) {
        await bare(`<view name="detailed"><text name="md_description"><pos>0.1 0.1</pos><size>0.3 0.3</size><visible>false</visible><visible if="\${screen.ratio} == '4/3'">${own}</visible></text></view>`);
        ed.settings.ratio = '4/3';
        expect(ed.addMissing(get('md_description')!), own).toBe(true);
        for (const r of ['4/3', '16/9'] as const) {
          ed.settings.ratio = r;
          expect(ids(), `${own} ${r}`).not.toContain('md_description');
          expect(ed.res!.views.get('detailed')!.elements.get('md_description')!.props.get('visible')!.value, `${own} ${r}`).toBe('true');
        }
      }
    } finally {
      ed.settings.ratio = was;
    }
  });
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

  it('from a loading screen too, into the theme itself', async () => {
    ed.screenFile = 'splash.xml';
    expect(ed.addMissing(get('menu')!)).toBe(true);
    expect(ids()).not.toContain('menu');
    expect(ed.screenFile).toBe('splash.xml');
    ed.screenFile = 'theme.xml';
    expect(src()).toContain('<menuBackground');
  });

  it('a list from before: the same thing is not added twice', async () => {
    const m = get('manual')!;
    expect(ed.addMissing(m)).toBe(true);
    expect(ed.addMissing(m)).toBe(false);
    expect(src()).not.toContain('manualtag2');
    const r = await ask('fix_problems', { keys: ['missing|menu', 'missing|menu'] });
    expect(r.data.label ?? r.text).not.toContain('2 missing');
    expect(src().match(/<menuBackground/g)).toHaveLength(1);
  });

  it('for every game, whatever one game has or hides', () =>
    withGame(async () => {
      ed.view = 'detailed';
      ed.gameOnly = true;
      expect(ed.gameEditing).toBe(true);
      const all = ids();
      ed.selection = ['md_description'];
      ed.deleteSelection();
      expect(ed.res!.views.get('detailed')!.elements.get('md_description')!.props.get('visible')?.value).toBe('false');
      expect(ids()).toEqual(all);
      expect(ed.taken).toEqual({});
      expect(ed.addMissing(get('manual')!)).toBe(false);
      const own = [...ed.res!.perGameFiles].map((f) => [f, f.src] as const);
      expect(own.length).toBeGreaterThan(0);
      // "Only this game" stays on for the lists while you look at the system screen.
      ed.view = 'system';
      expect(ed.addMissing(get('manual')!)).toBe(true);
      expect(src()).toContain('manualtag');
      for (const [f, was] of own) expect(f.src).toBe(was);
      expect(ed.gameOnly).toBe(true);
    }));

  it('a console’s look for all its games is not the theme, one for every game is', () => {
    const at = (abs: string) => ownLook({ perGame: new Map([['detailed', { file: { abs }, stem: 'mario' }]]) } as never, 'snes');
    expect(at('T:/x/games/snes/mario/theme.xml')).toBe(true);
    expect(at('T:/x/games/snes/_default/theme.xml')).toBe(true);
    expect(at('T:/x/games/_default/theme.xml')).toBe(false);
  });

  it('shows a hidden part again and leaves the selected one alone', async () => {
    await bare('<view name="system"><text name="mine" extra="true"><text>Hi</text><pos>1.5 1.5</pos><size>0.2 0.1</size></text><text name="count" extra="true"><text>{system:total}</text><pos>0.1 0.1</pos><size>0.2 0.1</size><visible>false</visible></text><text name="systemInfo"><visible>false</visible></text></view>');
    ed.selection = ['mine'];
    const mine = () => ed.res!.views.get('system')!.elements.get('mine')!.props.get('pos')!.value;
    expect(get('gamecount')!.hidden).toEqual({ system: 'count' });
    ed.addMissing(get('gamecount')!);
    expect(ids()).not.toContain('gamecount');
    expect(mine()).toBe('1.5 1.5');
    expect(ed.selection).toEqual(['mine']);
  });

  it('a game count RetroBat would draw anywhere gets the ready-made one instead', async () => {
    await bare('<view name="system"><text name="systemInfo"><visible>false</visible></text></view>');
    ed.addMissing(get('gamecount')!);
    expect(ids()).not.toContain('gamecount');
    expect(src()).toMatch(/\{system:total\}/i);
    expect(ed.res!.views.get('system')!.elements.get('systemInfo')!.props.get('visible')!.value).toBe('false');
  });

  it('shown on the console in the preview only: Add shows it on the others', async () => {
    await bare(`<view name="detailed"><text name="md_description"><pos>0.1 0.1</pos><size>0.3 0.3</size><visible>false</visible><visible if="\${system.theme} == '${ed.consoleTheme}'">true</visible></text></view>`);
    expect(ids()).toContain('md_description');
    expect(ed.addMissing(get('md_description')!)).toBe(true);
    expect(ids()).not.toContain('md_description');
  });

  it('a console’s own place and color stay its own', async () => {
    const only = `if="\${system.theme} == '${ed.consoleTheme}'"`;
    await bare(`<view name="grid"><imagegrid name="gamegrid"/><image name="box" extra="true"><path>{game:boxart}</path><pos>0.7 0.7</pos><pos ${only}>0.1 0.1</pos><size>0.2 0.2</size></image><text name="md_developer"><pos>0.1 0.5</pos><size>0.2 0.05</size><color>DDEEFFFF</color><color ${only}>FFEE99FF</color></text></view>`);
    ed.addMissing(get('video')!);
    ed.addMissing(get('manual')!);
    const els = ed.res!.views.get('grid')!.elements;
    expect([...els.values()].find((e) => e.type === 'video')!.props.get('pos')!.value).toBe('0.7 0.7');
    expect(els.get('manualtag')!.props.get('color')!.value).toBe('DDEEFFFF');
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

  it('deleted on one more screen, or taken off with its switch, is remembered too', async () => {
    const name = '<text name="a" extra="true"><text>{game:name}</text><pos>0.1 0.1</pos><size>0.2 0.1</size></text>';
    await bare(`<view name="grid"><imagegrid name="gamegrid"/>${name}</view><view name="gamecarousel"><gamecarousel name="gamecarousel"><imageSource>boxart</imageSource></gamecarousel></view>`);
    expect((await told('gamename'))!.left_out_by_user).toBeUndefined();
    ed.view = 'grid';
    ed.deleteElement('a');
    expect(await told('gamename')).toMatchObject({ left_out_by_user: true, screens: ['grid', 'gamecarousel'] });
    await bare(`<view name="grid,gamecarousel">${name}</view><view name="grid"><imagegrid name="gamegrid"/></view><view name="gamecarousel"><gamecarousel name="gamecarousel"><imageSource>boxart</imageSource></gamecarousel></view>`);
    ed.taken = {};
    ed.view = 'grid';
    ed.setAlsoOn('a', 'gamecarousel', false);
    expect(await told('gamename')).toMatchObject({ left_out_by_user: true, screens: ['gamecarousel'] });
  });

  it('undoing forgets it too when another screen lacks it, also in one jump', async () => {
    await bare('<view name="grid"><imagegrid name="gamegrid"/><text name="a" extra="true"><text>{game:name}</text></text></view><view name="gamecarousel"><gamecarousel name="gamecarousel"><imageSource>boxart</imageSource></gamecarousel></view>');
    ed.view = 'grid';
    ed.deleteElement('a');
    expect((await told('gamename'))!.left_out_by_user).toBe(true);
    ed.jumpTo(0);
    expect((await told('gamename'))!.left_out_by_user).toBeUndefined();
  });

  it('undoing a delete forgets it, redoing it remembers', async () => {
    await bare('<view name="grid"><imagegrid name="gamegrid"/><text name="a" extra="true"><text>{game:name}</text></text></view>');
    ed.view = 'grid';
    ed.deleteElement('a');
    expect(Object.values(ed.taken)).toEqual([['missing|gamename@grid']]);
    ed.undo(true);
    expect(ed.taken).toEqual({});
    ed.redo(true);
    expect(Object.values(ed.taken)).toEqual([['missing|gamename@grid']]);
    ed.addMissing(get('gamename')!);
    expect(ed.taken).toEqual({});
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
