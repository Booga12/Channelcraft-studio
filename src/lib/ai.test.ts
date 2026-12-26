// What an AI app can do through the connector (#86): every tool on real themes in memory, what is
// refused, and what must never happen (saving, touching the user's own steps, half changes).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
let answer: () => Promise<boolean> = async () => true;
const asked = vi.fn();
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async (q: string) => (asked(q), answer()), save: async () => null, open: async () => null }));
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
let respond: (cmd: string, args: Record<string, unknown>) => unknown = () => null;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    return respond(cmd, args);
  },
  convertFileSrc: (p: string) => p,
}));
const renderShot = vi.fn();
vi.mock('./editor/aiShot', () => ({ renderShot: (...a: unknown[]) => renderShot(...a) }));

// No page to draw on here: a PNG is the SVG it is drawn from.
vi.mock('./raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('./editor.svelte');
const { AI_PER_MINUTE, AI_TOOLS, closest, MAX_TEXT, noPaths, runAi, TRANSITIONS } = await import('./editor/ai');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { appliedDesign, appliedGameLayout, appliedSystemLayout, PALETTES } = await import('./theme/presets');
const { MOVING_DIR, movingFileName } = await import('./theme/movingBg');
const { BADGE_STYLES } = await import('./theme/designExtras');
const { TILE_STYLES } = await import('./theme/tiles');
const { MUSIC, SCROLL_SOUNDS } = await import('./theme/sounds');
const { task } = await import('./task.svelte');
const { prefs } = await import('./prefs.svelte');
const { default: toolList } = await import('./ai/tools.json');

type Out = Record<string, unknown> & { changed?: boolean; label?: string; warnings?: string[]; notes?: string[] };
const raw = (tool: string, args: unknown = {}, ms = 20_000) => runAi(ed, tool, args, { expiresAt: Date.now() + ms, client: 'Test' });
/** Runs a tool that has to work. */
async function ok(tool: string, args: unknown = {}, ms?: number): Promise<Out> {
  const r = await raw(tool, args, ms);
  expect(r.ok, r.result.text).toBe(true);
  expect(r.result.text.length).toBeLessThan(20_000);
  return JSON.parse(r.result.text) as Out;
}
/** Runs a tool that has to be refused, changing nothing; what it says. */
async function no(tool: string, args: unknown = {}, ms?: number): Promise<string> {
  const files = () => [...(ed.project?.files.values() ?? [])].map((f) => f.src).join('\n');
  const before = files();
  const steps = ed.undoStack;
  const r = await raw(tool, args, ms);
  expect(r.ok, r.result.text).toBe(false);
  expect(files()).toBe(before);
  expect(ed.undoStack.length).toBe(steps.length);
  return r.result.text;
}
const src = () => [...ed.project!.files.values()].map((f) => f.src).join('\n');
const prop = (view: string, part: string, name: string) => ed.themeRes!.views.get(view)!.elements.get(part)?.props.get(name)?.value;

async function starter() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.closeTheme();
  await ed.artBack;
  Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'detailed', selection: [], consoleOnly: false, gameOnly: false, locked: {}, aiTimes: [], aiLost: false });
  ed.changedArt.clear();
  ed.backedUp.clear();
  ed.settings.ratio = '16/9';
  ed.clearHistory();
  ed.rev++;
  calls.length = 0;
  return p;
}
async function designed(design = 'magazine') {
  const p = await starter();
  await ed.applyStarter({ design, artFrom: null });
  ed.clearHistory();
  ed.toast = null;
  calls.length = 0;
  return p;
}
/** A text placed outside the screen, which Check theme finds and can fix. */
function lose() {
  ed.view = 'detailed';
  ed.addElement('text');
  ed.rename(ed.selected!, 'lost');
  ed.setProps('lost', { pos: '3 3' });
  ed.clearHistory();
}
const fontsWork = (cmd: string, args: Record<string, unknown>) => (cmd === 'download_font' ? `_inc/fonts/${String(Object.values(args).find((v) => /\.ttf$/i.test(String(v)) && !/^http/.test(String(v))))}` : null);

beforeEach(() => {
  respond = fontsWork;
  answer = async () => true;
  asked.mockClear();
  renderShot.mockReset();
});
afterEach(() => {
  // Whatever a tool did: it never saved, and never asked the user anything.
  expect(calls.filter((c) => /save_files|export|publish|delete|set_active|launch|theme_music/.test(c.cmd))).toEqual([]);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  task.close();
  ed.aiWorking = null;
  ed.dragging = ed.pointerDown = false;
  ed.busy = ed.loading = false;
});

describe('the tool list', () => {
  it('has code for exactly the tools in tools.json, and none that saves, shares or removes', () => {
    expect([...AI_TOOLS].sort()).toEqual(toolList.tools.map((t) => t.name).sort());
    expect(AI_TOOLS.filter((t) => /save|export|publish|share|delete|remove|version|open|close/.test(t))).toEqual([]);
  });

  it('offers the choices the app itself has', async () => {
    await designed();
    const ids = async (kind: string) => ((await ok('list_choices', { kind })).choices as { id: string }[]).map((c) => c.id);
    expect(await ids('badges')).toEqual(['none', ...BADGE_STYLES.map((b) => b.id)]);
    expect(await ids('tile_styles')).toEqual(TILE_STYLES.map((t) => t.id));
    // The transitions are written in the panel itself.
    const panel = readFileSync('src/lib/components/OptionsPanel.svelte', 'utf8').match(/themeTransition\}[\s\S]*?<\/select>/)![0];
    expect(TRANSITIONS.map((t) => t.value)).toEqual([...panel.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]));
    expect(await ids('transitions')).toEqual(TRANSITIONS.map((t) => t.id));
  });

  it('refuses names that are not tools, also ones the editor has', async () => {
    await starter();
    for (const name of ['save', 'closeTheme', 'constructor', '__proto__', 'toString', 'remove_part', 'get_them']) expect(await no(name)).toContain('There is no tool');
    expect(await no('get_them')).toContain('get_theme');
  });
});

describe('reading', () => {
  it('describes the theme without paths', async () => {
    await designed();
    const t = await ok('get_theme');
    expect(t).toMatchObject({ design: { id: 'magazine' }, unsaved_changes: false, badges: 'none', moving_background: 'none', music: 'none', transition: 'default' });
    expect(t.colors).toHaveProperty('accent');
    expect((t.screens as { id: string }[]).map((s) => s.id)).toEqual(expect.arrayContaining(['system', 'detailed']));
    expect(JSON.stringify(t)).not.toMatch(/[A-Za-z]:[\\/]/);
    expect(ed.undoStack.length).toBe(0);
    const plainTheme = (await starter(), await ok('get_theme'));
    expect(plainTheme.design).toBeNull();
    expect(plainTheme.colors).toHaveProperty('accent');
  });

  it('lists every kind of choice, short enough', async () => {
    await designed();
    const kinds = toolList.tools.find((t) => t.name === 'list_choices')!.inputSchema.properties as unknown as { kind: { enum: string[] } };
    for (const kind of kinds.kind.enum) {
      const o = await ok('list_choices', { kind, screen: 'detailed' });
      expect((o.choices as unknown[]).length, kind).toBeGreaterThan(1);
      expect(o.not_shown, kind).toBeUndefined();
    }
    expect(await no('list_choices', { kind: 'ready_parts' })).toContain('screen');
    expect(((await ok('list_choices', { kind: 'palettes', search: 'neon' })).choices as { id: string }[])[0].id).toBe('neon');
    expect((await ok('list_choices', { kind: 'palettes', search: 'zzzz' })).note).toBeTruthy();
  });

  it('lists parts of a screen that is not showing, and one part in detail', async () => {
    await designed();
    ed.view = 'detailed';
    const o = await ok('list_parts', { screen: 'system' });
    expect((o.parts as unknown[]).length).toBeGreaterThan(3);
    const one = await ok('list_parts', { screen: 'detailed', part: 'ccs_title' });
    expect(one).toMatchObject({ part: 'ccs_title', shows: 'game', visible: true });
    expect(ed.view).toBe('detailed');
    expect(await no('list_parts', { screen: 'detailed', part: 'ccs_titel' })).toContain('ccs_title');
    expect(await no('list_parts', { screen: 'detaled' })).toContain('Closest: detailed');
  });

  it('gives a picture with a short description', async () => {
    await designed();
    renderShot.mockResolvedValue({ data: 'QUJD', mime: 'image/jpeg', width: 1280, height: 720, notes: ['Videos show a still.'] });
    const r = await raw('see_screen', { screen: 'system', console: ed.systems[0].name });
    expect(r.ok).toBe(true);
    expect(r.result.image).toEqual({ data: 'QUJD', mime: 'image/jpeg' });
    expect(JSON.parse(r.result.text)).toMatchObject({ screen: 'system', picture: '1280 x 720', notes: ['Videos show a still.'] });
    expect(renderShot).toHaveBeenCalledWith(ed, { view: 'system', system: ed.systems[0].name });
    renderShot.mockRejectedValue(new Error('Could not read C:\\Users\\Someone Else\\x.png'));
    const bad = await no('see_screen', { screen: 'system' });
    expect(bad).not.toContain('Someone');
    expect(await no('see_screen', { screen: 'system', console: 'nope-nope' })).toContain('no console');
  });

  it('lists problems with keys that can be fixed', async () => {
    await starter();
    lose();
    const o = await ok('check_theme');
    expect(o.problems).toEqual(expect.arrayContaining([expect.objectContaining({ part: 'lost', can_fix: true })]));
  });
});

describe('bad input', () => {
  it('refuses unknown fields, wrong types and values, and says what is right', async () => {
    await designed();
    const cases: [string, unknown, string][] = [
      ['get_theme', { x: 1 }, 'takes no fields'],
      ['get_theme', 'text', 'must be an object'],
      ['get_theme', [], 'must be an object'],
      ['set_colors', { acent: 'FF0000' }, 'accent'],
      ['set_colors', {}, 'Say what to change'],
      ['set_colors', { accent: 'red' }, 'six hex digits'],
      ['set_colors', { accent: 'FF00' }, 'six hex digits'],
      ['set_colors', { accent: 'FF0000', palette: 'neon' }, 'not both'],
      ['set_colors', { palette: 'neom' }, 'neon'],
      ['set_look', { depth: 'huge' }, 'off, subtle, strong'],
      ['set_look', { badges: 'round' }, 'rounded'],
      ['set_look', { transition: 'fad' }, 'fade'],
      ['set_look', { tile_style: 'glas' }, 'glass'],
      ['set_look', { font_pair: 'arcad' }, 'arcade'],
      ['set_layout', { screen: 'system', layout: 'nothing-like-this' }, 'no system layout'],
      ['set_layout', { screen: 'detailed', layout: 'classic' }, 'gamelist'],
      ['apply_design', {}, 'design is missing'],
      ['apply_design', { design: 'magazin' }, 'magazine'],
      ['apply_design', { design: 'magazine', colors: { bg: 'FFFFFF' } }, 'colors has no field'],
      ['apply_design', { design: 'magazine', colors: { accent: '12' } }, 'six hex digits'],
      ['apply_design', { design: 'magazine', moving_background: 'nope' }, 'no moving background'],
      ['set_moving_background', { scene: 'nope' }, 'no moving background'],
      ['set_sound', { music: '../x.wav' }, 'no song'],
      ['set_sound', { scroll: 'C:\\x.wav' }, 'no scroll sound'],
      ['change_part', { screen: 'detailed', part: 'ccs_title' }, 'Say what to change'],
      ['change_part', { screen: 'detailed', part: 'ccs_title', x: 'left' }, 'must be a number'],
      ['change_part', { screen: 'detailed', part: 'ccs_title', x: 101 }, 'from 0 to 100'],
      ['change_part', { screen: 'detailed', part: 'ccs_title', x: NaN }, 'must be a number'],
      ['change_part', { screen: 'detailed', part: 'ccs_title', visible: 'no' }, 'true or false'],
      ['change_part', { screen: 'detailed', part: 'ccs_title', font: 'comic' }, 'no font'],
      ['change_part', { screen: 'detailed', part: 'gamelist', text: 'Hi' }, 'text can'],
      ['change_part', { screen: 'detailed', part: 'gamelist', glow: 'soft' }, 'glow can'],
      ['change_part', { screen: 'system', part: 'ccs_systemname', shows: 'game' }, 'shows no single game'],
      ['add_part', { screen: 'detailed', kind: 'boxxart' }, 'boxart'],
      ['add_part', { screen: 'detailed', kind: 'panel', text: 'x' }, 'Only a part of kind text'],
      ['animate_part', { screen: 'detailed', part: 'ccs_title', animation: 'floot' }, 'float'],
      ['animate_part', { screen: 'detailed', part: 'ccs_title' }, 'Say what to change'],
      ['animate_part', { screen: 'system', part: 'ccs_systemname', leaving: 'shrink' }, 'game lists'],
      ['animate_part', { screen: 'detailed', part: 'ccs_title', animation: 'none', speed: 2 }, 'no speed'],
      ['fix_problems', { keys: ['nope'] }, 'no problem'],
      ['fix_problems', { keys: 'all' }, 'must be a list'],
    ];
    for (const [tool, args, says] of cases) expect(await no(tool, args), `${tool} ${JSON.stringify(args)}`).toContain(says);
    expect(ed.aiWorking).toBeNull();
    expect(ed.toast).toBeNull();
  });

  it('refuses texts RetroBat would work out instead of showing', async () => {
    await designed();
    const added = String((await ok('add_part', { screen: 'detailed', kind: 'text', text: 'Fun <b>&amp; games' })).part);
    expect(prop('detailed', added, 'text')).toBe('Fun <b>&amp; games');
    for (const text of ['{game:name}', '${accentColor}', 'Hi {system.name}', 'firstfile(a, b)', ' upper(x) ', 'a}b', '$5', 'two\nlines', 'bell\u0007', '\u202eabc', '  '])
      for (const [tool, more] of [['change_part', { part: added }], ['add_part', { kind: 'text' }]] as const) expect(await no(tool, { screen: 'detailed', ...more, text })).toMatch(/text (must|is)/);
    expect(await no('change_part', { screen: 'detailed', part: added, text: 'x'.repeat(201) })).toContain('at most 200');
  });

  it('names the closest ids and takes paths out', () => {
    expect(closest('detaled', ['system', 'detailed', 'video'])).toEqual(['detailed']);
    expect(noPaths('Couldn’t write C:\\Users\\A B\\x.svg: denied')).toBe('Couldn’t write (a file): denied');
    expect(noPaths('\\\\server\\share\\x and http://a.b')).not.toContain('server');
    expect(noPaths('see http://a.b/c')).toBe('see http://a.b/c');
  });
});

describe('changing the whole look', () => {
  it('applies a design with colors and layouts as one step made by AI', async () => {
    const p = await starter();
    const before = src();
    const layout = ((await ok('list_choices', { kind: 'system_layouts' })).choices as { id: string }[])[1].id;
    const o = await ok('apply_design', { design: 'magazine', colors: { background: '102030', accent: '#ff8800' }, system_layout: layout, game_layout: 'cover', moving_background: 'none' });
    expect(appliedSystemLayout(p)).toBe(layout);
    expect(o).toMatchObject({ changed: true });
    expect(o.label).toMatch(/^Design: /);
    expect(appliedDesign(p, 'system')?.id).toBe('magazine');
    expect(appliedGameLayout(p, 'detailed')).toBe('cover');
    expect((await ok('get_theme')).colors).toMatchObject({ background: '102030', accent: 'FF8800' });
    expect(ed.historySteps).toEqual([{ label: o.label, ai: true }]);
    expect(ed.toast?.text).toBe(`AI: ${o.label}. Ctrl+Z to undo.`);
    expect(ed.toast?.action).toBeUndefined();
    ed.undo(true);
    expect(src()).toBe(before);
  });

  it('puts the moving background in the same step', async () => {
    await designed();
    vi.stubGlobal('VideoEncoder', class {});
    vi.stubGlobal('OffscreenCanvas', class {});
    ed.makeMovingFile = async (id, colours) => {
      await new Promise((r) => setTimeout(r, 20));
      const rel = `${MOVING_DIR}/${movingFileName(id, colours)}`;
      ed.project!.setAssets([...ed.project!.assets, { rel, kind: 'video', size: 0 }]);
      return `./${rel}`;
    };
    try {
      const scenes = ((await ok('list_choices', { kind: 'moving_backgrounds' })).choices as { id: string }[]).map((c) => c.id);
      expect(await ok('set_moving_background', { scene: scenes[1] })).toMatchObject({ changed: true });
      expect(ed.movingBg()).toBe(scenes[1]);
      expect(await ok('set_moving_background', { scene: scenes[1] })).toMatchObject({ changed: false });
      expect(await ok('apply_design', { design: 'magazine', moving_background: scenes[2] })).toMatchObject({ changed: true });
      expect(ed.movingBg()).toBe(scenes[2]);
      expect(ed.historySteps.map((s) => s.ai)).toEqual([true, true]);
      await ok('set_moving_background', { scene: 'none' });
      expect(ed.movingBg()).toBeNull();
    } finally {
      delete (ed as unknown as { makeMovingFile?: unknown }).makeMovingFile;
    }
  });

  it('says so when this PC can’t make videos, or the theme has no design', async () => {
    await designed();
    const id = ((await ok('list_choices', { kind: 'moving_backgrounds' })).choices as { id: string }[])[1].id;
    expect(await no('set_moving_background', { scene: id })).toContain('can’t make videos');
    await starter();
    expect(await no('set_look', { depth: 'strong' })).toContain('apply_design');
    expect(await no('set_moving_background', { scene: 'none' })).toContain('apply_design');
  });

  it('changes layouts', async () => {
    const p = await designed();
    ed.view = 'system';
    expect(await ok('set_layout', { screen: 'gamelist', layout: 'cover' })).toMatchObject({ changed: true, label: 'Layout: Cover shelf' });
    expect(['basic', 'detailed', 'video'].filter((v) => ed.viewNames.includes(v)).every((v) => appliedGameLayout(p, v) === 'cover')).toBe(true);
    const ids = ((await ok('list_choices', { kind: 'system_layouts' })).choices as { id: string }[]).map((c) => c.id);
    const other = ids.find((i) => i !== appliedSystemLayout(p))!;
    await ok('set_layout', { screen: 'system', layout: other });
    expect(appliedSystemLayout(p)).toBe(other);
    expect(ed.view).toBe('system');
    await starter();
    expect((await ok('set_layout', { screen: 'gamelist', layout: 'cover' })).notes?.join()).toContain('no design');
  });

  it('knows the design, also with a loading screen showing', async () => {
    const p = await designed();
    ed.addLoadingScreen('splash.xml');
    expect(ed.screenFile).toBe('splash.xml');
    await ok('set_look', { depth: 'strong' });
    expect(ed.depth).toBe('strong');
    const other = ((await ok('list_choices', { kind: 'system_layouts' })).choices as { id: string }[]).map((c) => c.id).find((i) => i !== 'magazine')!;
    const r = await ok('set_layout', { screen: 'system', layout: other });
    expect(r.notes ?? []).toEqual([]);
    expect(ed.screenFile).toBe('splash.xml');
    ed.screenFile = 'theme.xml';
    expect(appliedDesign(p, 'system')?.id).toBe('magazine');
  });

  it('changes a palette or some colors, keeping the others', async () => {
    await designed();
    const before = (await ok('get_theme')).colors as Record<string, string>;
    expect(await ok('set_colors', { accent: '12ab34' })).toMatchObject({ changed: true, label: 'Colors: accent' });
    expect((await ok('get_theme')).colors).toEqual({ ...before, accent: '12AB34' });
    expect(await ok('set_colors', { accent: '12AB34' })).toMatchObject({ changed: false });
    const o = await ok('set_colors', { text: before.background });
    expect(o.warnings?.length).toBeGreaterThan(0);
    const palette = PALETTES.find((x) => x.id === 'neon')!;
    await ok('set_colors', { palette: 'neon' });
    expect(((await ok('get_theme')).colors as Record<string, string>).accent).toBe(palette.colors.accentColor.slice(0, 6));
    // The starter theme's own names.
    await starter();
    await ok('set_colors', { accent: '12AB34' });
    expect(((await ok('get_theme')).colors as Record<string, string>).accent).toBe('12AB34');
    expect(await no('set_colors', { background2: '000000' })).toContain('its own way');
  });

  it('changes several looks as one step, and says which could not be', async () => {
    await designed();
    const o = await ok('set_look', { depth: 'strong', screen_effect: 'crt', motion: 'calm', font_pair: 'arcade', badges: 'rounded', transition: 'fade' });
    expect(o).toMatchObject({ changed: true });
    expect((o.done as string[]).length).toBe(6);
    expect(ed).toMatchObject({ depth: 'strong', screenFx: 'crt', motionFeel: 'calm', themeTransition: 'fade' });
    expect(ed.designExtras()).toEqual({ fonts: 'arcade', badges: 'rounded' });
    expect(ed.historySteps.length).toBe(1);
    expect(await ok('set_look', { depth: 'strong', transition: 'fade' })).toMatchObject({ changed: false });
    respond = (cmd) => {
      if (cmd === 'download_font') throw new Error('offline');
      return null;
    };
    const part = await ok('set_look', { transition: 'default', font_pair: 'royal' });
    expect(part.done).toEqual(["Screen change: RetroBat's default"]);
    expect(part.warnings?.join()).toContain('internet');
    expect(await no('set_look', { font_pair: 'royal' })).toContain('internet');
  });

  it('gives every grid a tile style, from any screen', async () => {
    await designed();
    ed.view = 'detailed';
    const grids = ed.viewNames.filter((v) => [...ed.themeRes!.views.get(v)!.elements.values()].some((e) => e.type === 'imagegrid'));
    if (!grids.length) expect(await no('set_look', { tile_style: 'glass' })).toContain('grid');
    else {
      await ok('set_look', { tile_style: 'glass' });
      for (const v of grids) expect(prop(v, 'default', 'backgroundImage')).toContain('/tiles/glass/');
      expect(ed.view).toBe('detailed');
    }
  });

  it('sets and removes sounds', async () => {
    await designed();
    const id = async (kind: string) => ((await ok('list_choices', { kind })).choices as { id: string }[])[1].id;
    const music = await id('music');
    const scroll = await id('scroll_sounds');
    await ok('set_sound', { music, scroll });
    expect(await ok('get_theme')).toMatchObject({ music, scroll_sound: scroll });
    expect(ed.historySteps.length).toBe(1);
    expect(await ok('set_sound', { music })).toMatchObject({ changed: false });
    await ok('set_sound', { music: 'none', scroll: 'none' });
    expect(await ok('get_theme')).toMatchObject({ music: 'none', scroll_sound: 'none' });
  });

  it('leaves themes whose styles are RetroBat menu options alone, without opening that window', async () => {
    await designed();
    vi.spyOn(ed, 'menuState', 'get').mockReturnValue({} as never);
    for (const [tool, args] of [['apply_design', { design: 'magazine' }], ['set_layout', { screen: 'gamelist', layout: 'cover' }], ['set_look', { depth: 'off' }], ['set_moving_background', { scene: 'none' }]] as const) expect(await no(tool, args)).toContain('menu');
    expect(ed.showMenuOptions).toBe(false);
  });
});

describe('changing a part', () => {
  it('changes text, color, place, size, font and more in one step', async () => {
    await designed();
    const name = String((await ok('add_part', { screen: 'detailed', kind: 'text', text: 'Hello', x: 10, y: 20 })).part);
    expect(prop('detailed', name, 'pos')).toBe('0.1 0.2');
    const o = await ok('change_part', { screen: 'detailed', part: name, text: 'Bye', color: '#abcdef', x: 30, width: 25, height: 6, font: 'bebas', font_size: 5, align: 'right', opacity: 50, layer: 'front', glow: 'soft' });
    expect(o).toMatchObject({ changed: true, text: 'Bye', color: 'ABCDEF', x: 30, y: 20, width: 25, height: 6 });
    expect(await ok('list_parts', { screen: 'detailed', part: name })).toMatchObject({ font: 'bebas', font_size: 5, align: 'right', opacity: 50, glow: 'soft' });
    expect(prop('detailed', name, 'fontPath')).toMatch(/^\.\/_inc\/fonts\//);
    expect(ed.historySteps.length).toBe(2);
    expect(await ok('change_part', { screen: 'detailed', part: name, visible: false })).toMatchObject({ visible: false, label: expect.stringMatching(/^Hid /) });
    expect(await ok('change_part', { screen: 'detailed', part: name, visible: false })).toMatchObject({ changed: false });
    expect(await ok('change_part', { screen: 'detailed', part: name, shows: 'genre' })).toMatchObject({ shows: 'genre' });
    expect(ed.historySteps.every((s) => s.ai)).toBe(true);
  });

  it('counts x and y from the top left corner, whatever the part is placed by', async () => {
    await starter();
    ed.setProps('md_image', { origin: '0.5 0.5', pos: '0.5 0.5', maxSize: '0.4 0.2' });
    ed.clearHistory();
    expect(await ok('change_part', { screen: 'detailed', part: 'md_image', x: 10 })).toMatchObject({ x: 10, y: 40 });
    expect(prop('detailed', 'md_image', 'pos')).toBe('0.3 0.5');
    expect((await ok('change_part', { screen: 'detailed', part: 'md_image', x: 90 })).warnings?.join()).toContain('off the screen');
    await ok('change_part', { screen: 'detailed', part: 'md_image', corners: 5 });
    expect((await ok('list_parts', { screen: 'detailed', part: 'md_image' })).corners).toBe(5);
  });

  it('writes the part’s own color, never a color the whole theme shares', async () => {
    await designed();
    const before = (await ok('get_theme')).colors;
    await ok('change_part', { screen: 'detailed', part: 'ccs_title', color: '123456' });
    expect((await ok('get_theme')).colors).toEqual(before);
    expect(prop('detailed', 'ccs_title', 'color')).toMatch(/^123456/);
  });

  it('changes the shared value, and says when the console shown has its own', async () => {
    await designed();
    ed.consoleOnly = true;
    ed.setProp('ccs_title', 'opacity', '0.3', { literal: true });
    ed.consoleOnly = false;
    const o = await ok('change_part', { screen: 'detailed', part: 'ccs_title', opacity: 60 });
    expect(o.warnings?.join()).toContain('value of its own');
    expect(prop('detailed', 'ccs_title', 'opacity')).toBe('0.3');
    expect(src()).toContain('<opacity>0.6</opacity>');
  });

  it('reaches the loading screen, and goes back to the screen that was showing', async () => {
    await designed();
    ed.addLoadingScreen('splash.xml');
    ed.showScreen({ view: 'detailed', file: 'theme.xml' });
    ed.clearHistory();
    expect(((await ok('get_theme')).screens as { id: string }[]).map((s) => s.id)).toContain('splash');
    const text = ((await ok('list_parts', { screen: 'splash' })).parts as { part: string; type: string }[]).find((x) => x.type === 'Text')!;
    expect(await ok('change_part', { screen: 'splash', part: text.part, color: '00FF00' })).toMatchObject({ changed: true, color: '00FF00' });
    expect(ed.project!.fileAt('splash.xml')!.src).toContain('00FF00');
    expect(ed).toMatchObject({ view: 'detailed', screenFile: 'theme.xml' });
    expect(await no('animate_part', { screen: 'splash', part: text.part, animation: 'float' })).toContain('can\'t be animated');
    renderShot.mockResolvedValue({ data: '', mime: 'image/jpeg', width: 1, height: 1, notes: [] });
    await ok('see_screen', { screen: 'splash' });
    expect(renderShot.mock.lastCall![1].view).toBe('@splash.xml');
  });

  it('leaves locked parts alone', async () => {
    await designed();
    ed.locked = { ccs_title: true };
    expect(await no('change_part', { screen: 'detailed', part: 'ccs_title', x: 1 })).toContain('locked');
    expect(await no('change_part', { screen: 'detailed', part: 'ccs_title', font: 'bebas' })).toContain('locked');
    expect(await no('animate_part', { screen: 'detailed', part: 'ccs_title', animation: 'float' })).toContain('locked');
    expect(calls.some((c) => c.cmd === 'download_font')).toBe(false);
    lose();
    ed.locked = { lost: true };
    const p = ((await ok('check_theme')).problems as { key: string; part: string; can_fix: boolean }[]).find((x) => x.part === 'lost')!;
    expect(p.can_fix).toBe(false);
    expect(await no('fix_problems', { keys: [p.key] })).toContain('locked');
  });

  it('refuses texts RetroBat writes itself', async () => {
    await designed();
    const own = ((await ok('list_parts', { screen: 'detailed' })).parts as { part: string; type: string }[]).find((x) => x.part.startsWith('md_') && x.type === 'Text')!;
    expect(await no('change_part', { screen: 'detailed', part: own.part, text: 'Hi' })).toContain('RetroBat writes');
  });

  it('adds panels and ready-made parts, and not twice what RetroBat has once', async () => {
    await starter();
    expect(await ok('add_part', { screen: 'detailed', kind: 'panel', x: 5, y: 5 })).toMatchObject({ changed: true, type: 'Panel', x: 5, y: 5 });
    expect(await ok('add_part', { screen: 'detailed', kind: 'boxart' })).toMatchObject({ changed: true, part: 'boxart' });
    expect(await no('add_part', { screen: 'detailed', kind: 'md_image' })).toContain('already');
    expect(ed.historySteps.length).toBe(2);
    expect(ed.selection).toEqual([]);
  });

  it('animates, tunes and stops a part, and keeps videos still', async () => {
    await designed();
    const play = ed.playAnimations;
    ed.playAnimations = false;
    const part = { screen: 'detailed', part: 'ccs_title' };
    expect(await ok('animate_part', { ...part, animation: 'float', speed: 2, leaving: 'shrink' })).toMatchObject({ changed: true, animation: 'float' });
    expect(await ok('list_parts', part)).toMatchObject({ animation: 'float', leaving: 'shrink' });
    expect(ed.historySteps.length).toBe(1);
    expect(ed.playAnimations).toBe(false);
    ed.playAnimations = play;
    expect(await ok('animate_part', { ...part, animation: 'float' })).toMatchObject({ changed: false });
    await ok('animate_part', { ...part, animation: 'none', leaving: 'none' });
    expect(await ok('list_parts', part)).toMatchObject({ animation: 'none', leaving: 'none' });
    expect(await no('animate_part', { ...part, speed: 2 })).toContain('no animation');
    expect(await no('animate_part', { screen: 'video', part: 'md_video', animation: 'float' })).toContain('Videos stay still');
  });

  it('fixes the problems asked for, or all of them', async () => {
    await starter();
    lose();
    const list = async () => (await ok('check_theme')).problems as { key: string; part: string; can_fix: boolean }[];
    const key = (await list()).find((x) => x.part === 'lost')!.key;
    expect(await ok('fix_problems', { keys: [key] })).toMatchObject({ changed: true });
    expect((await list()).some((x) => x.key === key)).toBe(false);
    expect(await no('fix_problems', { keys: [key] })).toContain('check_theme again');
    ed.undo(true);
    await ok('fix_problems');
    expect((await list()).filter((x) => x.can_fix)).toEqual([]);
    expect(await no('fix_problems')).toMatch(/no problems|None of/);
  });
});

describe('the user’s own work', () => {
  it('changes every game and console, then puts the user’s scope, screen and selection back', async () => {
    await designed();
    const game = { path: 'C:/roms/snes/mario.sfc', name: 'Mario', media: {}, fields: {} };
    ed.gameSystems = [ed.settings.system.name];
    ed.games = { [ed.settings.system.name]: [game] as never };
    const real = prefs.v.realArtwork;
    prefs.v.realArtwork = true;
    try {
      ed.view = 'detailed';
      ed.selection = ['ccs_title'];
      ed.gameOnly = true;
      ed.settings.ratio = '4/3';
      expect(ed.gameEditing).toBe(true);
      const files = ed.project!.files.size;
      await ok('set_colors', { accent: '12AB34' });
      await ok('change_part', { screen: 'system', part: 'ccs_systemname', x: 12 });
      await ok('change_part', { screen: 'detailed', part: 'ccs_title', x: 12 });
      expect(ed.project!.files.size).toBe(files);
      expect(ed).toMatchObject({ gameOnly: true, view: 'detailed', screenFile: 'theme.xml', selection: ['ccs_title'] });
      expect(ed.settings.ratio).toBe('4/3');
      ed.gameOnly = false;
      ed.consoleOnly = true;
      await ok('set_colors', { palette: 'neon' });
      expect(ed.consoleOnly).toBe(true);
      expect(src()).not.toContain("system.theme} == '");
      // Also after a refusal halfway.
      ed.view = 'system';
      await no('change_part', { screen: 'detailed', part: 'nope', x: 1 });
      expect(ed).toMatchObject({ view: 'system', consoleOnly: true });
    } finally {
      ed.games = {};
      ed.gameSystems = [];
      prefs.v.realArtwork = real;
    }
  });

  it('keeps the AI mark through undo, redo, jumps and joins, and never merges with the user’s steps', async () => {
    await designed();
    ed.setProps('ccs_title', { opacity: '0.9' }, 'drag');
    ed.undoStack.at(-1)!.time = 0;
    await ok('change_part', { screen: 'detailed', part: 'ccs_title', opacity: 80 });
    ed.setProps('ccs_title', { opacity: '0.7' }, 'drag');
    ed.setProps('ccs_title', { opacity: '0.6' }, 'drag');
    const marks = () => ed.historySteps.map((s) => s.ai);
    expect(marks()).toEqual([false, true, false]);
    ed.undo(true);
    ed.undo(true);
    expect(marks()).toEqual([false, true, false]);
    expect(ed.redoStack.map((e) => e.by)).toEqual([undefined, 'ai']);
    ed.redo(true);
    ed.jumpTo(0);
    ed.jumpTo(3);
    expect(marks()).toEqual([false, true, false]);
    // A step of several edits keeps it too.
    await ok('set_look', { depth: 'strong', transition: 'fade' });
    expect(ed.undoStack.at(-1)!.parts).toBeTruthy();
    ed.undo(true);
    ed.redo(true);
    expect(marks()).toEqual([false, true, false, true]);
    // Joined with a step of the user's, it isn't the AI's to undo.
    ed.setProps('ccs_title', { opacity: '0.5' });
    ed.joinLast('both');
    expect(ed.undoStack.at(-1)!.by).toBeUndefined();
    expect(await no('undo_change')).toContain('made by the user');
  });

  it('undoes only its own newest change', async () => {
    await designed();
    expect(await no('undo_change')).toContain('nothing to undo');
    const before = src();
    await ok('set_look', { transition: 'fade' });
    expect(await ok('undo_change')).toMatchObject({ changed: true });
    expect(src()).toBe(before);
    expect(ed.historySteps).toEqual([{ label: 'Screen change: Fade', ai: true }]);
    ed.setThemeTransition('slide');
    expect(await no('undo_change')).toContain('made by the user');
  });

  it('waits for a drag, a question, typing and slow actions of the user’s, then gives up', async () => {
    await designed();
    const args = { transition: 'fade' } as const;
    ed.dragging = true;
    setTimeout(() => (ed.dragging = false), 250);
    expect(await ok('set_look', args)).toMatchObject({ changed: true });
    ed.pointerDown = true;
    expect(await no('set_look', { transition: 'slide' }, 300)).toMatch(/user is changing|too long/);
    ed.pointerDown = false;
    ed.setProps('ccs_title', { opacity: '0.9' }, 'typing');
    const from = Date.now();
    await ok('set_look', { transition: 'slide' });
    expect(Date.now() - from).toBeGreaterThan(900);
    // A question the user has to answer, and an action of theirs still downloading.
    let reply: (v: boolean) => void = () => {};
    answer = () => new Promise((r) => (reply = r));
    const { question } = await import('./editor/question');
    const q = question('Sure?');
    expect(await no('set_look', { transition: 'instant' }, 300)).toMatch(/window or menu|too long/);
    reply(true);
    await q;
    let got: () => void = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const mine = ed.setFontPair('royal');
    expect(ed.slowActions).toBe(1);
    expect(await no('set_look', { transition: 'instant' }, 300)).toMatch(/still working|too long/);
    respond = fontsWork;
    got();
    await mine;
    expect(ed.slowActions).toBe(0);
    for (const busy of ['busy', 'loading'] as const) {
      ed[busy] = true;
      expect(await no('set_look', { transition: 'instant' }, 250)).toMatch(/opened|still working|too long/);
      ed[busy] = false;
    }
    task.start('Creating', []);
    expect(await no('set_look', { transition: 'instant' }, 250)).toMatch(/still working|too long/);
  });

  it('keeps the user out while a slow change runs, and their edit out of its step', async () => {
    await designed();
    let got: () => void = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const name = 'ccs_title';
    const running = raw('change_part', { screen: 'detailed', part: name, font: 'bangers', x: 7 });
    await vi.waitFor(() => expect(calls.some((c) => c.cmd === 'download_font')).toBe(true));
    expect(ed.aiWorking).toBe('Change a part');
    const before = src();
    ed.setProps(name, { opacity: '0.1' });
    ed.undo();
    ed.redo();
    ed.jumpTo(0);
    await ed.save();
    await ed.setDepth('off');
    expect(await ed.setMusic(null)).toBe(false);
    expect(src()).toBe(before);
    expect(ed.undoStack.length).toBe(0);
    expect(ed.toast?.text).toContain('AI app is changing');
    respond = fontsWork;
    got();
    expect((await running).ok).toBe(true);
    expect(ed.aiWorking).toBeNull();
    expect(prop('detailed', name, 'opacity')).not.toBe('0.1');
    expect(ed.historySteps.length).toBe(1);
    ed.setProps(name, { opacity: '0.1' });
    expect(ed.historySteps.map((s) => s.ai)).toEqual([true, false]);
  });

  it('stops when the theme is closed halfway, and holds nothing up after', async () => {
    const p = await designed();
    let got: () => void = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const running = raw('set_look', { font_pair: 'comic', transition: 'fade' });
    await vi.waitFor(() => expect(calls.some((c) => c.cmd === 'download_font')).toBe(true));
    ed.closeTheme();
    expect(ed.aiWorking).toBeNull();
    // Another theme opens meanwhile: it isn't touched.
    const other = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    ed.project = other;
    ed.rev++;
    ed.view = 'video';
    respond = fontsWork;
    got();
    const r = await running;
    expect(r.ok).toBe(false);
    expect(r.result.text).toContain('closed');
    expect(other.dirtyFiles.length + p.dirtyFiles.length).toBe(0);
    expect(ed.view).toBe('video');
    expect(ed.undoStack.length).toBe(0);
    ed.closeTheme();
    expect(await no('get_theme')).toContain('No theme is open');
    expect(await no('set_look', { transition: 'fade' })).toContain('No theme is open');
  });

  it('changes nothing once the AI app has stopped waiting', async () => {
    await designed();
    expect(await no('set_look', { transition: 'fade' }, -1)).toContain('too long');
    // The font comes after the time is up: answered in time, and the change left out.
    let got: () => void = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const before = src();
    const r = await raw('set_look', { font_pair: 'racing' }, 150);
    expect(r).toMatchObject({ ok: false, result: { text: expect.stringContaining('too long') } });
    expect(ed.aiWorking).not.toBeNull();
    respond = fontsWork;
    got();
    await vi.waitFor(() => expect(ed.aiWorking).toBeNull());
    expect(src()).toBe(before);
    expect(ed.undoStack.length).toBe(0);
  });

  it('allows only so many changes in a minute', async () => {
    await designed();
    for (let i = 0; i < AI_PER_MINUTE; i++) await ok('set_look', { transition: i % 2 ? 'slide' : 'fade' });
    expect(await no('set_look', { transition: 'instant' })).toContain('in a minute');
    await ok('get_theme');
    ed.aiTimes = ed.aiTimes.map((t) => t - 61_000);
    await ok('set_look', { transition: 'instant' });
  });

  it('changes nothing, and asks nothing, when there can’t be a backup', async () => {
    await designed();
    ed.backedUp.clear();
    respond = (cmd) => {
      if (/backup|keep_version/.test(cmd)) throw new Error('disk full: C:\\Users\\Me\\b.zip');
      return null;
    };
    expect(await no('set_colors', { accent: '12AB34' })).toContain('backed up');
    ed.backedUp.add(ed.project!.dir);
    ed.uncover();
    const says = await no('apply_design', { design: 'magazine' });
    expect(says).toContain('keep a version');
    expect(says).not.toContain('Users');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('saving stays with the user', () => {
  it('no tool saves, and autosave waits while there are unsaved AI changes', async () => {
    await designed();
    const save = vi.spyOn(ed, 'save');
    vi.useFakeTimers();
    const minutes = prefs.v.autosaveMinutes;
    prefs.v.autosaveMinutes = 1;
    try {
      ed.lastSave = Date.now();
      ed.startAutosave();
      ed.setThemeTransition('fade');
      expect(ed.hasUnsavedAi).toBe(false);
      await ok('change_part', { screen: 'detailed', part: 'ccs_title', x: 5 }, 600_000);
      expect(ed.hasUnsavedAi).toBe(true);
      await vi.advanceTimersByTimeAsync(130_000);
      expect(save).not.toHaveBeenCalled();
      expect(calls.some((c) => c.cmd === 'save_recovery')).toBe(prefs.v.keepRecovery);
      // The user takes it back: autosave goes on with their own edit.
      ed.undo(true);
      expect(ed.hasUnsavedAi).toBe(false);
      save.mockResolvedValue(undefined);
      await vi.advanceTimersByTimeAsync(40_000);
      expect(save).toHaveBeenCalled();
    } finally {
      clearInterval(ed.autosaveTimer);
      prefs.v.autosaveMinutes = minutes;
    }
  });

  it('counts AI changes as saved once the user saves, also after undo and redo', async () => {
    await designed();
    await ok('change_part', { screen: 'detailed', part: 'ccs_title', x: 5 });
    await ed.save();
    expect(calls.some((c) => c.cmd === 'save_files')).toBe(true);
    calls.length = 0;
    expect(ed.dirtyCount).toBe(0);
    expect(ed.hasUnsavedAi).toBe(false);
    ed.undo(true);
    ed.redo(true);
    ed.setThemeTransition('fade');
    expect(ed.dirtyCount).toBe(1);
    expect(ed.hasUnsavedAi).toBe(false);
    await ok('set_look', { transition: 'slide' });
    expect(ed.hasUnsavedAi).toBe(true);
  });

  it('still waits when an unsaved AI step fell out of the history', async () => {
    await designed();
    await ok('set_look', { transition: 'slide' });
    for (let i = 0; i < 200; i++) ed.setThemeTransition(i % 2 ? 'fade' : 'instant');
    expect(ed.historySteps.some((s) => s.ai)).toBe(false);
    expect(ed.hasUnsavedAi).toBe(true);
  });

  it('draws the artwork as saved again when closing without saving', async () => {
    const p = await designed();
    const art = () => new Map(calls.filter((c) => c.cmd === 'write_text').map((c) => [String(c.args.path), String(c.args.text)]));
    // What the saved theme's artwork is.
    ed.syncDesignArt();
    await ed.writeArt('_inc/ccs/magazine', ed.designArtNow()!.jobs.find((j) => j.dir === '_inc/ccs/magazine')!.files());
    const saved = art();
    expect(saved.size).toBeGreaterThan(0);
    // Written by hand here, so the editor makes sure of it.
    ed.syncDesignArt();
    await ed.settleArt();
    expect(ed.changedArt.size).toBe(0);
    calls.length = 0;
    await ok('set_colors', { background: '445566', accent: '00FF00' });
    ed.syncDesignArt();
    await ed.settleArt();
    expect([...art()].some(([f, text]) => saved.get(f) !== text)).toBe(true);
    calls.length = 0;
    ed.closeTheme();
    expect(ed.project).toBeNull();
    await ed.artBack;
    expect(art()).toEqual(saved);
    // The theme is only let go of after that.
    expect(calls.findIndex((c) => c.cmd === 'close_project')).toBeGreaterThan(calls.findLastIndex((c) => c.cmd === 'write_text'));
    // Without AI changes nothing is drawn.
    calls.length = 0;
    ed.project = p;
    ed.rev++;
    ed.closeTheme();
    await ed.artBack;
    expect(art().size).toBe(0);
  });

  it('a change still waiting for the user is dropped when the connector goes off', async () => {
    await designed();
    ed.dragging = true;
    const o = { expiresAt: Date.now() + 5000, client: 'Test' };
    const work = runAi(ed, 'set_look', { transition: 'fade' }, o);
    await new Promise((r) => setTimeout(r, 150));
    o.expiresAt = 0;
    ed.dragging = false;
    expect((await work).ok).toBe(false);
    expect(ed.undoStack.length).toBe(0);
  });

  it('autosave waits when the AI undoes something already saved', async () => {
    await designed();
    await ok('set_look', { transition: 'fade' });
    await ed.save();
    calls.length = 0;
    expect(ed.hasUnsavedAi).toBe(false);
    await ok('undo_change');
    expect(ed.dirtyCount).toBeGreaterThan(0);
    expect(ed.hasUnsavedAi).toBe(true);
  });

  it('a refused change leaves what the user can redo', async () => {
    await designed();
    ed.addElement('text');
    ed.undo(true);
    const redo = ed.redoStack;
    expect(redo.length).toBe(1);
    // Breaks after its first half is in.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(ed, 'setScrollSound').mockImplementation(async () => {
      expect(ed.redoStack).toEqual([]);
      throw new Error('broken');
    });
    await no('set_sound', { music: MUSIC[0].id, scroll: SCROLL_SOUNDS[0].id });
    expect(ed.redoStack).toEqual(redo);
    ed.redo(true);
    expect(ed.undoStack.length).toBe(1);
  });

  it('doesn’t say a slow change was stopped when part of it is done', async () => {
    await designed();
    let go = () => {};
    respond = (cmd, args) => (cmd === 'download_font' ? new Promise((r) => (go = () => r(fontsWork(cmd, args)))) : null);
    const r = await raw('apply_design', { design: 'cinema' }, 300);
    expect(r.result.text).toContain('may be done already');
    // On a busy PC it can still be before that.
    await vi.waitFor(() => expect(calls.some((x) => x.cmd === 'download_font')).toBe(true));
    go();
    await vi.waitFor(() => expect(ed.aiWorking).toBeNull());
    // No more downloads once nobody waits.
    expect(calls.filter((x) => x.cmd === 'download_font').length).toBe(1);
  });

  it('says when a design’s font couldn’t be downloaded', async () => {
    await designed();
    respond = (cmd) => {
      if (cmd === 'download_font') throw new Error('offline');
      return null;
    };
    expect((await ok('apply_design', { design: 'cinema' })).warnings?.join()).toContain('font could not be downloaded');
  });

  it('says when a picture covers the moving background', async () => {
    await designed();
    vi.spyOn(ed, 'movingBg').mockReturnValue('waves');
    vi.spyOn(ed, 'movingBgCovers').mockReturnValue([{ view: 'system', names: ['big'] }]);
    expect((await ok('apply_design', { design: 'cinema' })).warnings?.join()).toContain('cover the moving background');
  });

  it('keeps answers under the limit', () => {
    expect(MAX_TEXT).toBeLessThan(20_000);
  });
});
