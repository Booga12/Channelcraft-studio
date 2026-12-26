// A setting that draws the screens again (fonts, badges, depth, screen effects) changes only what
// the design drew itself. Whatever you changed, added or deleted stays, whatever it is (#88).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
const net = vi.hoisted(() => ({ on: true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd !== 'download_font') return null;
    if (!net.on) throw new Error('offline');
    return `_inc/fonts/${args.fileName}`;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { resolveTheme } = await import('./theme/resolver');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { addElementChange } = await import('./theme/edits');
const { DESIGNS } = await import('./theme/designs');
const { LAYOUTS } = await import('./theme/presets');
const { BADGE_STYLES, FONT_PAIRS } = await import('./theme/designExtras');
const { catalogFont } = await import('./theme/fonts');
const { DEPTHS, SCREEN_FX } = await import('./theme/depth');
const { COVER_EL, VIDEO_EL } = await import('./theme/featured');

const el = (name: string, view = 'system') => ed.themeRes!.views.get(view)?.elements.get(name);
const prop = (name: string, key: string, view = 'system') => el(name, view)?.props.get(key)?.value;
/** The part as theme.xml has it on this screen, without the layout of its lines. */
const written = (name: string, view = 'system') => {
  const src = ed.project!.entry!.src;
  const block = [...src.matchAll(new RegExp(`<view name="${view}">[\\s\\S]*?</view>`, 'g'))].at(-1)?.[0] ?? '';
  return [...block.matchAll(new RegExp(`<(\\w+) name="${name}"[\\s\\S]*?</\\1>`, 'g'))].map((m) => m[0].replace(/\s*\n\s*/g, ''));
};

const FEATURED = '<pos>0.54 0.57</pos>\n<origin>0.5 0.5</origin>\n<maxSize>0.16 0.32</maxSize>\n<roundCorners>0.1</roundCorners>\n<zIndex>51</zIndex>\n<visible>false</visible>';

async function begin(design: string) {
  ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.consoleOnly = false;
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design, artFrom: null });
  ed.clearHistory();
}

/** One of every kind of change a user can make to a design's screens. */
function change() {
  ed.view = 'system';
  for (const [type, name] of [['video', VIDEO_EL], ['image', COVER_EL]]) ed.commit('featured', [addElementChange(ed.project!, ed.res!, 'system', type, name, FEATURED)]);
  ed.setProps('ccs_systemname', { fontPath: './_inc/fonts/Mine.ttf' });
  ed.setProps('ccs_systemmaker', { pos: '0.1 0.8', color: 'FF00FFFF', forceUppercase: 'true' });
  ed.setProps('ccs_systemart', { path: './art/mine.png' });
  ed.setShadow('ccs_systemart', 11);
  ed.view = 'screen';
  ed.setProps('clock', { pos: '0.5 0.1', fontSize: '0.05' });
  ed.view = 'detailed';
  ed.setShadow('ccs_fanart', 17);
  ed.setProps('gamelist', { selectorHeight: '0.07' });
  ed.setProps('md_description', { lineSpacing: '1.9' });
  ed.deleteElement('ccs_boxart');
  ed.view = 'system';
}

const REDRAWS: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
  ...FONT_PAIRS.map((f): [string, () => Promise<unknown>, () => Promise<unknown>] => [`fonts ${f.id}`, () => ed.setFontPair(f.id), () => ed.setFontPair(null)]),
  ...BADGE_STYLES.map((b): [string, () => Promise<unknown>, () => Promise<unknown>] => [`badges ${b.id}`, () => ed.setBadges(b.id), () => ed.setBadges(null)]),
  ...DEPTHS.map((d): [string, () => Promise<unknown>, () => Promise<unknown>] => [`depth ${d.id}`, () => ed.setDepth(d.id), () => ed.setDepth('subtle')]),
  ...SCREEN_FX.map((x): [string, () => Promise<unknown>, () => Promise<unknown>] => [`screen effect ${x.id}`, () => ed.setScreenFx(x.id), () => ed.setScreenFx('none')]),
];
const MINE: [string, string][] = [[COVER_EL, 'system'], [VIDEO_EL, 'system']];

describe('drawing the screens again', () => {
  beforeEach(async () => {
    await begin('cinema');
    await ed.setDepth('subtle');
    change();
  });

  it.each(REDRAWS)('%s keeps everything of yours', async (what, apply) => {
    const before = MINE.map(([n, v]) => written(n, v));
    const size = prop('ccs_systemname', 'fontSize');
    expect(before.every((b) => b.length === 1)).toBe(true);
    await apply();
    expect(MINE.map(([n, v]) => written(n, v))).toEqual(before);
    // Fonts picked for the whole theme go on every text (#93); nothing else touches yours.
    if (what.startsWith('fonts ')) expect(prop('ccs_systemname', 'fontPath')).toContain(catalogFont(FONT_PAIRS.find((f) => what === `fonts ${f.id}`)!.heading)!.file);
    else expect([prop('ccs_systemname', 'fontPath'), prop('ccs_systemname', 'fontSize')]).toEqual(['./_inc/fonts/Mine.ttf', size]);
    expect([prop('ccs_systemmaker', 'pos'), prop('ccs_systemmaker', 'color'), prop('ccs_systemmaker', 'forceUppercase')]).toEqual(['0.1 0.8', 'FF00FFFF', 'true']);
    expect(prop('ccs_systemart', 'path')).toBe('./art/mine.png');
    expect(written('ccs_systemart')[0]).toContain('<shadowOffset>11</shadowOffset>');
    expect(written('ccs_fanart', 'detailed')[0]).toContain('<shadowOffset>17</shadowOffset>');
    expect([prop('clock', 'pos', 'screen'), prop('clock', 'fontSize', 'screen')]).toEqual(['0.5 0.1', '0.05']);
    expect(prop('gamelist', 'selectorHeight', 'detailed')).toBe('0.07');
    expect(prop('md_description', 'lineSpacing', 'detailed')).toBe('1.9');
    expect(written('ccs_boxart', 'detailed')).toEqual([]);
  });

  it.each(REDRAWS)('%s and back leaves the theme as it was', async (what, apply, back) => {
    const flat = () => ed.project!.entry!.src.replace(/<designExtras>[^<]*<\/designExtras>|<designScreenFx>[^<]*<\/designScreenFx>/g, '').replace(/\s*\n\s*/g, '\n');
    // (With the design's own fonts everywhere, also where you had another.)
    if (what.startsWith('fonts ')) await ed.setFontPair(null);
    const before = flat();
    await apply();
    await back();
    expect(flat()).toBe(before);
  });
});

describe('picking a layout or design', () => {
  beforeEach(async () => {
    await begin('cinema');
    change();
  });
  const PICKS: [string, () => Promise<unknown>][] = [
    ...DESIGNS.slice(0, 6).map((d): [string, () => Promise<unknown>] => [`design ${d.id}`, () => ed.applyDesign(d)]),
    ...LAYOUTS.filter((l) => l.kind === 'system').map((l): [string, () => Promise<unknown>] => [`console layout ${l.id}`, () => ed.applyLayout(l, ['system'], DESIGNS.find((d) => d.id === 'cinema')!)]),
  ];
  it.each(PICKS)('%s keeps the featured game and your clock', async (_name, apply) => {
    const before = MINE.map(([n, v]) => written(n, v));
    await apply();
    expect(MINE.map(([n, v]) => written(n, v))).toEqual(before);
    expect([prop('clock', 'pos', 'screen'), prop('clock', 'fontSize', 'screen')]).toEqual(['0.5 0.1', '0.05']);
  });
  it('a new game layout keeps a shadow and picture you set, and a part you deleted stays away', async () => {
    ed.view = 'detailed';
    await ed.applyLayout(LAYOUTS.find((l) => l.kind === 'game' && l.id !== DESIGNS.find((d) => d.id === 'cinema')!.game)!, ['detailed']);
    expect(written('ccs_fanart', 'detailed')[0]).toContain('<shadowOffset>17</shadowOffset>');
    expect(['false', undefined]).toContain(prop('ccs_boxart', 'visible', 'detailed'));
  });
  it('resetting the screen keeps the featured game', async () => {
    const before = MINE.map(([n, v]) => written(n, v));
    await ed.resetScreen('system');
    expect(MINE.map(([n, v]) => written(n, v))).toEqual(before);
  });
});


const design = (id: string) => DESIGNS.find((d) => d.id === id)!;
const at = (view: string, name: string, props: Record<string, string>) => {
  ed.view = view;
  ed.setProps(name, props);
};
const remove = (view: string, name: string) => {
  ed.view = view;
  ed.deleteElement(name);
};
const asset = (...rels: string[]) => ed.project!.setAssets([...ed.project!.assets, ...rels.map((rel) => ({ rel, kind: 'image' as const, size: 0 }))]);
const otherList = (not: string[] = []) => LAYOUTS.find((l) => l.kind === 'game' && l.id !== design('cinema').game && !not.includes(l.id))!;
const pick = (l = otherList(), keep = true) => {
  ed.view = 'detailed';
  return ed.applyLayout(l, ['detailed'], null, true, keep);
};

describe('what the design did itself isn’t taken for yours', () => {
  beforeEach(() => begin('cinema'));

  it.each(['fonts', 'badges', 'effect', 'depth'])('console logos you add later show after a change of %s', async (what) => {
    asset('_inc/systems/logos/snes.svg');
    if (what === 'fonts') await ed.setFontPair('arcade');
    if (what === 'badges') await ed.setBadges('pixel');
    if (what === 'effect') await ed.setScreenFx('crt');
    if (what === 'depth') await ed.setDepth('off');
    for (const view of ['system', 'video']) expect(written('logo', view).join(), view).toContain('./_inc/systems/logos/${system.theme}');
  });

  it('a design applied offline gets its fonts later', async () => {
    net.on = false;
    try {
      await begin('cinema');
    } finally {
      net.on = true;
    }
    expect(ed.project!.entry!.src).not.toContain('<fontPath>');
    await ed.setFontPair('arcade');
    expect(prop('ccs_title', 'fontPath', 'video')).toContain('PressStart2P');
    expect(prop('clock', 'fontPath', 'screen')).toBeTruthy();
  });

  it('a screen effect goes off again after another design', async () => {
    await ed.setScreenFx('crt');
    await ed.applyDesign(design('neon'));
    expect(ed.screenFx).toBe('crt');
    await ed.setScreenFx('scanlines');
    expect(written('ccs_screenfx', 'detailed').join()).toContain('scanlines');
    expect(written('ccs_screenfx', 'detailed').join()).not.toContain('crt');
    // A theme that lost the note of it (before 0.2.28).
    const { setTextChange } = await import('./theme/edits');
    const def = ed.themeRes!.vars.get('designScreenFx')!;
    ed.commit('x', [setTextChange(def.file, def.node, 'none')]);
    await ed.setScreenFx('none');
    for (const view of ['system', 'detailed', 'grid']) expect(written('ccs_screenfx', view), view).toEqual([]);
  });

  it('a moving background whose video is gone can be taken off', async () => {
    const file = 'hearts-19b7db.webm';
    asset(`_inc/ccs/moving/${file}`);
    await ed.redesignAll('moving', { movingBg: `./_inc/ccs/moving/${file}` }, [ed.designVarChange('designMovingBg', file)!].filter(Boolean));
    expect(ed.project!.entry!.src).toContain(file);
    ed.project!.setAssets(ed.project!.assets.filter((a) => !a.rel.includes('/moving/')));
    await ed.redesignAll('moving', { movingBg: null }, []);
    expect(ed.project!.entry!.src.replace(/<designMov[^\n]*/, '')).not.toContain(file);
  });

  it('works with a different design on the console screen', async () => {
    await ed.applyLayout(LAYOUTS.find((l) => l.kind === 'system')!, ['system'], design('neon'));
    at('screen', 'clock', { pos: '0.5 0.1' });
    for (const apply of [() => ed.setDepth('off'), () => ed.setBadges('pixel'), () => ed.setScreenFx('crt'), () => ed.setFontPair('racing')]) {
      const before = ed.project!.entry!.src;
      await apply();
      expect(ed.toast?.kind).not.toBe('error');
      expect(ed.project!.entry!.src).not.toBe(before);
    }
    expect([ed.depth, ed.screenFx, ed.designExtras().fonts, prop('clock', 'pos', 'screen')]).toEqual(['off', 'crt', 'racing', '0.5 0.1']);
    expect(ed.project!.entry!.src.match(/<text name="clock"/g)).toHaveLength(1);
  });
});

describe('what you hid or deleted stays away', () => {
  beforeEach(() => begin('cinema'));

  it.each(['hide', 'delete'])('%s a label, then badges on and off', async (how) => {
    if (how === 'hide') at('detailed', 'md_lbl_players', { visible: 'false' });
    else remove('detailed', 'md_lbl_players');
    for (const b of ['rounded', 'pixel', null] as const) await ed.setBadges(b);
    expect(['false', undefined]).toContain(prop('md_lbl_players', 'visible', 'detailed'));
    at('detailed', 'md_lbl_players', { visible: 'true' });
    for (const b of ['rounded', null] as const) await ed.setBadges(b);
    expect(prop('md_lbl_players', 'visible', 'detailed')).toBe('true');
  });

  it.each(['hide', 'delete'])('%s a badge, then badges off and on', async (how) => {
    await ed.setBadges('pixel');
    if (how === 'hide') at('detailed', 'ccs_badge_players', { visible: 'false' });
    else remove('detailed', 'ccs_badge_players');
    for (const b of [null, 'outline'] as const) await ed.setBadges(b);
    expect(prop('ccs_badge_players', 'visible', 'detailed')).toBe('false');
    expect(prop('ccs_badge_favorite', 'visible', 'detailed')).not.toBe('false');
  });

  it('a deleted part stays away through a design that has no such part', async () => {
    remove('video', 'ccs_fade');
    await ed.applyDesign(design('pixel'));
    await ed.applyDesign(design('cinema'));
    expect(['false', undefined]).toContain(prop('ccs_fade', 'visible', 'video'));
  });

  it('a hidden panel gets no shadow with more depth', async () => {
    await ed.setDepth('off');
    at('video', 'ccs_listpanel', { visible: 'false' });
    await ed.setDepth('strong');
    expect(prop('ccs_listpanel_shadow', 'visible', 'video')).toBe('false');
  });

  it('a shadow you placed yourself stays there', async () => {
    await ed.setDepth('strong');
    at('video', 'ccs_listpanel', { pos: '0.1 0.1', size: '0.3 0.5' });
    at('video', 'ccs_listpanel_shadow', { pos: '0.2 0.2' });
    await ed.setDepth('subtle');
    expect(prop('ccs_listpanel_shadow', 'pos', 'video')).toBe('0.2 0.2');
  });
});

describe('a layout or design keeps the rest too', () => {
  beforeEach(() => begin('cinema'));

  it('copies of the design’s parts', async () => {
    ed.view = 'detailed';
    ed.selection = ['ccs_boxart'];
    ed.duplicate();
    expect(written('ccs_boxart2', 'detailed')).toHaveLength(1);
    for (const apply of [() => pick(), () => ed.setDepth('off'), () => ed.applyDesign(design('neon')), () => ed.applyDesign(design('cinema'))]) {
      await apply();
      expect(written('ccs_boxart2', 'detailed')).toHaveLength(1);
    }
  });

  it('a layout keeps every setting you gave a part, and the clock’s look', async () => {
    at('detailed', 'md_description', { letterSpacing: '3', backgroundColor: '00000080' });
    at('detailed', 'gamelist', { selectorHeight: '0.07' });
    at('screen', 'clock', { color: 'FF0000FF', format: '%H:%M:%S', backgroundColor: '00000080' });
    await pick();
    expect([prop('md_description', 'letterSpacing', 'detailed'), prop('md_description', 'backgroundColor', 'detailed'), prop('gamelist', 'selectorHeight', 'detailed')]).toEqual(['3', '00000080', '0.07']);
    expect([prop('clock', 'color', 'screen'), prop('clock', 'format', 'screen'), prop('clock', 'backgroundColor', 'screen')]).toEqual(['FF0000FF', '%H:%M:%S', '00000080']);
  });

  it('another design keeps your own picture, not the old design’s', async () => {
    at('detailed', 'ccs_fanart', { path: './art/mine.png' });
    await ed.applyDesign(design('neon'));
    expect(prop('ccs_fanart', 'path', 'detailed')).toBe('./art/mine.png');
    expect(ed.project!.entry!.src).not.toContain('_inc/ccs/cinema/');
  });

  it('without “Keep what I moved and changed” a layout comes as it is', async () => {
    await pick(otherList(), false);
    const plain = written('ccs_fanart', 'detailed');
    ed.undo(true);
    at('detailed', 'ccs_fanart', { path: './art/mine.png' });
    ed.setShadow('ccs_fanart', 17);
    await pick(otherList(), false);
    expect(written('ccs_fanart', 'detailed')).toEqual(plain);
  });

  it('starting one screen over leaves the clock and what you added for every screen', async () => {
    at('screen', 'clock', { pos: '0.5 0.1' });
    ed.commit('text', [addElementChange(ed.project!, ed.res!, 'screen', 'text', 'mine', '<text>Hi</text>')]);
    await ed.resetScreen('detailed');
    expect([prop('clock', 'pos', 'screen'), prop('mine', 'text', 'screen')]).toEqual(['0.5 0.1', 'Hi']);
    await ed.applyDesign(design('neon'), { keepMine: false });
    expect([prop('clock', 'pos', 'screen'), prop('mine', 'text', 'screen')]).toEqual(['0.97 0.035', 'Hi']);
  });

  it('a second plain layout keeps the featured game', async () => {
    ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    ed.rev++;
    ed.view = 'system';
    const [a, b] = LAYOUTS.filter((l) => l.kind === 'system');
    await ed.applyLayout(a, ['system']);
    ed.commit('featured', [addElementChange(ed.project!, ed.res!, 'system', 'image', COVER_EL, FEATURED)]);
    await ed.applyLayout(b, ['system']);
    expect(prop(COVER_EL, 'pos')).toBe('0.54 0.57');
  });

  it('a note you wrote between two parts stays', async () => {
    const entry = ed.project!.entry!;
    const i = entry.src.indexOf('<text name="ccs_systemname"');
    ed.commit('note', [{ file: entry, patch: { start: i, end: i, text: '<!-- my note -->\n  ' } }]);
    await ed.setDepth('off');
    expect(ed.project!.entry!.src).toContain('<!-- my note -->');
  });
});

describe('themes from before 0.2.17', () => {
  /** Today's theme, written as those versions did. */
  async function old(first: boolean) {
    await begin('cinema');
    await ed.setDepth('strong');
    const entry = ed.project!.entry!;
    let src = entry.src.replace(/<text name="clock"([\s\S]*?)<\/text>/, (_m, x: string) => `<clock name="clock"${x}</clock>`).replace(/(<image name="ccs_fanart"[\s\S]*?)<storyboard event="activate">/g, '$1<storyboard>');
    if (first) src = src.replace(/<!-- ChannelCraft layout preset \(screen\)[\s\S]*?<\/view>/, '').replace(/name="staticBackground"/g, 'name="ccs_background" extra="true"');
    ed.commit('old', [{ file: entry, patch: { start: 0, end: entry.src.length, text: src } }]);
    ed.clearHistory();
  }
  const moves = (view: string) => written('ccs_fanart', view).join().includes('property="scale"');

  it('lose their old shadows and slow zoom at Depth Off, and get one clock', async () => {
    await old(false);
    expect(moves('video')).toBe(true);
    await ed.setDepth('off');
    expect(moves('video')).toBe(false);
    expect(ed.project!.entry!.src).not.toMatch(/shadow\.glsl|<clock name="clock"/);
    expect(ed.project!.entry!.src).toContain('<text name="clock"');
  });

  it('a screen you start over is up to date from then on', async () => {
    await old(false);
    await pick();
    ed.view = 'video';
    await ed.resetScreen('video');
    expect(ed.project!.entry!.src).toMatch(/\[old:[^\]]*basic/);
    expect(ed.project!.entry!.src).not.toMatch(/\[old:[^\]]*video/);
  });

  it('are brought up to date screen by screen', async () => {
    await old(false);
    await pick();
    expect(ed.project!.entry!.src).toMatch(/\[old:[^\]]*video/);
    await ed.setDepth('off');
    expect(moves('video')).toBe(false);
    expect(ed.project!.entry!.src).not.toContain('[old:');
  });

  it('keep a background with a new design', async () => {
    await old(true);
    await ed.applyDesign(design('space'));
    expect(prop('staticBackground', 'visible')).not.toBe('false');
  });
});

// Found by the second check of #88.
describe('small print', () => {
  beforeEach(() => begin('cinema'));
  const note = (before: string, view: string) => {
    const entry = ed.project!.entry!;
    const i = entry.src.indexOf(before, entry.src.indexOf(`<view name="${view}">`, entry.src.indexOf(`layout preset (${view})`)));
    ed.commit('note', [{ file: entry, patch: { start: i, end: i, text: '<!-- my note -->\n  ' } }]);
  };

  it.each(['effect', 'badges', 'depth'])('a note between two parts is no trouble for %s', async (what) => {
    note('<text name="ccs_systemname"', 'system');
    note('<text name="md_description"', 'detailed');
    if (what === 'effect') await ed.setScreenFx('crt');
    if (what === 'badges') await ed.setBadges('pixel');
    if (what === 'depth') await ed.setDepth('strong');
    expect(ed.project!.entry!.src.match(/<!-- my note -->/g)).toHaveLength(2);
    if (what === 'effect') expect(written('ccs_screenfx')).toHaveLength(1);
    if (what === 'badges') expect(written('ccs_badge_players', 'detailed')).toHaveLength(1);
  });

  it('console logos and pictures that are gone are let go', async () => {
    asset('_inc/systems/logos/snes.svg');
    asset('_inc/systems/consoles/snes.png');
    await ed.setDepth('strong');
    expect(ed.project!.entry!.src).toContain('./_inc/systems/logos/');
    ed.project!.setAssets(ed.project!.assets.filter((a) => !a.rel.startsWith('_inc/systems/')));
    await ed.setFontPair('arcade');
    expect(ed.project!.entry!.src).not.toMatch(/_inc\/systems\/(logos|consoles)\//);
  });

  it('the design’s font on one part doesn’t stop the others from getting fonts', async () => {
    net.on = false;
    try {
      await begin('cinema');
    } finally {
      net.on = true;
    }
    at('detailed', 'ccs_title', { fontPath: `./${await ed.ensureFont(design('cinema').font)}` });
    await ed.setFontPair('arcade');
    for (const [name, view] of [['md_description', 'detailed'], ['ccs_title', 'video'], ['clock', 'screen']]) expect(prop(name, 'fontPath', view), name).toBeTruthy();
  });

  it.each([['one list', ['detailed']], ['every list', ['basic', 'detailed', 'video', 'grid', 'gamecarousel']]])('made offline, then a new layout online for %s: fonts still reach every screen', async (_n, views) => {
    net.on = false;
    try {
      await begin('cinema');
    } finally {
      net.on = true;
    }
    ed.view = 'detailed';
    await ed.applyLayout(otherList(), views);
    for (const [pair, font] of [['arcade', 'PressStart2P'], ['racing', 'Audiowide']]) {
      await ed.setFontPair(pair);
      const src = ed.project!.entry!.src;
      expect(src).not.toMatch(/_inc\/fonts\/(Inter|BebasNeue)/);
      for (const view of ['system', 'detailed', 'video']) expect([...ed.themeRes!.views.get(view)!.elements.values()].some((e) => e.props.get('fontPath')?.value.includes(font)), `${pair} ${view}`).toBe(true);
      expect(prop('clock', 'fontPath', 'screen')).toBeTruthy();
    }
  });

  it('a clock without its font stays without, until you pick fonts', async () => {
    at('screen', 'clock', { fontPath: '' });
    await ed.setDepth('strong');
    expect(prop('clock', 'fontPath', 'screen')).toBeFalsy();
    await ed.setFontPair('arcade');
    expect(prop('clock', 'fontPath', 'screen')).toContain('PixelifySans');
  });

  it('game lists that never got the theme’s badges (0.2.27) get them', async () => {
    const entry = ed.project!.entry!;
    ed.commit('x', [{ file: entry, patch: { start: 0, end: entry.src.length, text: entry.src.replace('<designAccent>', '<designExtras>badges=pixel</designExtras>\n<designAccent>') } }]);
    expect(ed.designExtras().badges).toBe('pixel');
    await ed.setBadges('outline');
    expect(written('ccs_badge_players', 'detailed')).toHaveLength(1);
    await ed.setBadges(null);
    expect(prop('md_lbl_players', 'visible', 'detailed')).not.toBe('false');
    await ed.setBadges('pixel');
    expect(written('ccs_badge_players', 'detailed').join()).not.toContain('<visible>false');
  });

  it('a font taken off a part stays off, until you pick fonts', async () => {
    at('detailed', 'md_description', { fontPath: '' });
    expect(prop('md_description', 'fontPath', 'detailed')).toBeFalsy();
    await ed.setDepth('strong');
    expect(prop('md_description', 'fontPath', 'detailed')).toBeFalsy();
    await ed.setFontPair('arcade');
    expect(prop('md_description', 'fontPath', 'detailed')).toContain('PixelifySans');
    expect(prop('ccs_title', 'fontPath', 'detailed')).toContain('PressStart2P');
  });

  it('badges of a saved design don’t count for game lists that never got them', async () => {
    const mine = { ...design('neon'), id: 'my-badges-1', label: 'Mine', badges: 'pixel' as const };
    DESIGNS.push(mine);
    try {
      await ed.applyLayout(LAYOUTS.find((l) => l.kind === 'system')!, ['system'], mine);
      await ed.setDepth('strong');
      await ed.setBadges('outline');
      expect(prop('ccs_badge_players', 'visible', 'detailed')).not.toBe('false');
      expect(written('ccs_badge_players', 'detailed')).toHaveLength(1);
    } finally {
      DESIGNS.splice(DESIGNS.indexOf(mine), 1);
    }
  });

  it('the clock follows its own design when another has the same name', async () => {
    const [a, b] = [{ ...design('cinema'), id: 'my-a-1', label: 'My design' }, { ...design('cinema'), id: 'my-b-1', label: 'My design', font: 'rajdhani' }];
    DESIGNS.unshift(b, a);
    try {
      await ed.applyDesign(a);
      const before = prop('clock', 'fontPath', 'screen');
      expect(ed.project!.entry!.src).toContain('clock of design My design [clock:my-a-1]');
      // As written before the design was noted.
      const entry = ed.project!.entry!;
      ed.commit('old', [{ file: entry, patch: { start: 0, end: entry.src.length, text: entry.src.replace(' [clock:my-a-1]', '') } }]);
      await ed.setFontPair('racing');
      expect(prop('clock', 'fontPath', 'screen')).not.toBe(before);
    } finally {
      DESIGNS.splice(0, 2);
    }
  });

  it('badges go when the note of them is lost', async () => {
    await ed.setBadges('pixel');
    const entry = ed.project!.entry!;
    ed.commit('x', [{ file: entry, patch: { start: 0, end: entry.src.length, text: entry.src.replace(/\s*<designExtras>[^<]*<\/designExtras>/, '') } }]);
    await ed.setScreenFx('crt');
    expect(ed.project!.entry!.src).not.toContain('ccs_badge_');
  });

  it('without the clock’s block your changes stay all the same', async () => {
    const entry = ed.project!.entry!;
    ed.commit('x', [{ file: entry, patch: { start: 0, end: entry.src.length, text: entry.src.replace(/<!-- ChannelCraft layout preset \(screen\)[\s\S]*?<\/view>/, '') } }]);
    at('detailed', 'md_description', { letterSpacing: '3' });
    remove('detailed', 'ccs_boxart');
    await ed.setFontPair('arcade');
    expect(prop('md_description', 'letterSpacing', 'detailed')).toBe('3');
    expect(written('ccs_boxart', 'detailed')).toEqual([]);
  });

  it('a layout leaves the clock of another design alone', async () => {
    await ed.applyLayout(LAYOUTS.find((l) => l.kind === 'system')!, ['system'], design('neon'));
    at('screen', 'clock', { pos: '0.5 0.1', color: 'FF0000FF', format: '%H:%M:%S' });
    const before = written('clock', 'screen');
    await pick();
    expect(written('clock', 'screen')).toEqual(before);
    expect(ed.project!.entry!.src).toContain('[clock:neon]');
    await ed.setFontPair('racing');
    expect([prop('clock', 'pos', 'screen'), prop('clock', 'color', 'screen'), prop('clock', 'format', 'screen')]).toEqual(['0.5 0.1', 'FF0000FF', '%H:%M:%S']);
  });

  it('a copy of a badge stays with another layout', async () => {
    await ed.setBadges('pixel');
    ed.view = 'detailed';
    ed.selection = ['ccs_badge_players'];
    ed.duplicate();
    await pick();
    expect(written('ccs_badge_players2', 'detailed')).toHaveLength(1);
  });

  it('a whole design keeps how your clock tells the time', async () => {
    at('screen', 'clock', { format: '%H:%M:%S' });
    await ed.applyDesign(design('neon'));
    expect(prop('clock', 'format', 'screen')).toBe('%H:%M:%S');
  });

  it('a panel’s shadow you deleted stays away with another layout', async () => {
    const shadows = () => [...ed.themeRes!.views.get('detailed')!.elements.values()].filter((e) => e.name.endsWith('_shadow') && e.props.get('visible')?.value !== 'false').map((e) => e.name);
    let tried = 0;
    const lists = LAYOUTS.filter((l) => l.kind === 'game');
    for (const l of lists) {
      await pick(l);
      const [name] = shadows();
      if (!name) continue;
      remove('detailed', name);
      for (const next of lists.filter((x) => x.id !== l.id).slice(0, 3)) {
        await pick(next);
        expect(shadows(), `${l.id} to ${next.id}`).not.toContain(name);
      }
      if (++tried === 2) break;
      await begin('cinema');
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('your own animation on the artwork stays with another layout', async () => {
    ed.view = 'detailed';
    ed.setAnimation('ccs_fanart', 'slide-left');
    const { presetOf, screenOf } = await import('./theme/animations');
    const now = () => presetOf(el('ccs_fanart', 'detailed')!, screenOf('detailed'));
    const mine = now();
    expect(mine).toBeTruthy();
    await pick();
    expect(now()).toBe(mine);
    // Without one of yours, it still follows the depth.
    await begin('cinema');
    const drawn = now();
    expect(drawn).not.toBe(mine);
    await pick();
    expect(now()).toBe(drawn);
  });

  it('a copy of the background stays', async () => {
    ed.view = 'system';
    ed.selection = ['staticBackground'];
    ed.duplicate();
    at('system', 'staticBackground2', { path: './art/mine.png', size: '0.3 0.3' });
    await ed.applyLayout(LAYOUTS.filter((l) => l.kind === 'system')[3], ['system'], design('cinema'));
    await ed.applyDesign(design('neon'));
    expect(prop('staticBackground2', 'path')).toBe('./art/mine.png');
    expect(written('staticBackground2')).toHaveLength(1);
  });

  it('drawing again stays quick', async () => {
    await ed.setDepth('strong');
    const start = performance.now();
    await ed.setDepth('off');
    // (About 50 ms; it was 750 ms when every line looked through the whole theme.)
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('fonts picked for the whole theme (#93)', () => {
  beforeEach(() => begin('cinema'));
  /** Every text on show, by screen, with its font. */
  const texts = () =>
    ['system', 'basic', 'detailed', 'video', 'grid', 'gamecarousel', 'screen'].flatMap((v) =>
      [...(ed.themeRes!.views.get(v)?.elements.values() ?? [])].filter((e) => ['text', 'textlist', 'helpsystem', 'datetime'].includes(e.type) && e.props.get('visible')?.value !== 'false').map((e) => ({ at: `${v}/${e.name}`, font: e.props.get('fontPath')?.value ?? '' })),
    );
  /** Another font on every text of the system and video screens: all but the clock, as reported. */
  function mine() {
    for (const { at: where } of texts()) {
      const [view, name] = where.split('/');
      if (view === 'system' || view === 'video') at(view, name, { fontPath: './_inc/fonts/Mine.ttf' });
    }
  }

  it('go on every text, also where you had put another font, in one undo step', async () => {
    mine();
    const before = ed.project!.entry!.src;
    const steps = ed.undoStack.length;
    await ed.setFontPair('arcade');
    expect(texts().length).toBeGreaterThan(30);
    expect(texts().filter((t) => !/PressStart2P|PixelifySans/.test(t.font))).toEqual([]);
    expect(ed.undoStack.length).toBe(steps + 1);
    await ed.setFontPair('racing');
    expect(texts().filter((t) => /PressStart2P|PixelifySans|Mine/.test(t.font))).toEqual([]);
    await ed.setFontPair(null);
    expect(texts().filter((t) => !t.font || /Audiowide|Mine/.test(t.font))).toEqual([]);
    for (let i = 0; i < 3; i++) ed.undo(true);
    expect(ed.project!.entry!.src).toBe(before);
  });

  it('only change fonts: a place, size and color of yours stay', async () => {
    at('system', 'ccs_systemname', { fontPath: './_inc/fonts/Mine.ttf', pos: '0.2 0.3', fontSize: '0.077', color: '00FF00FF' });
    await ed.setFontPair('arcade');
    expect(['pos', 'fontSize', 'color'].map((k) => prop('ccs_systemname', k))).toEqual(['0.2 0.3', '0.077', '00FF00FF']);
  });

  it('go on texts you added, with or without a font', async () => {
    ed.view = 'system';
    for (const [name, body] of [['mytext', '<text>Hi</text>\n<fontPath>./_inc/fonts/Mine.ttf</fontPath>\n<pos>0.1 0.1</pos>'], ['plain', '<text>Hello</text>\n<pos>0.1 0.2</pos>']]) ed.commit('add', [addElementChange(ed.project!, ed.res!, 'system', 'text', name, body)]);
    await ed.setFontPair('arcade');
    expect([prop('mytext', 'fontPath'), prop('plain', 'fontPath')].every((f) => f?.includes('PixelifySans'))).toBe(true);
    expect([prop('mytext', 'text'), prop('mytext', 'pos'), prop('plain', 'text'), prop('plain', 'pos')]).toEqual(['Hi', '0.1 0.1', 'Hello', '0.1 0.2']);
    expect(written('mytext')).toHaveLength(1);
  });

  it('picked again put a part you changed since back, and do nothing when nothing did', async () => {
    await ed.setFontPair('arcade');
    at('system', 'ccs_systemname', { fontPath: './_inc/fonts/Mine.ttf' });
    await ed.setFontPair('arcade');
    expect(prop('ccs_systemname', 'fontPath')).toContain('PressStart2P');
    const last = ed.undoStack.at(-1);
    await ed.setFontPair('arcade');
    expect(ed.undoStack.at(-1)).toBe(last);
  });

  it('leave a font for one console to that console', async () => {
    const entry = ed.project!.entry!;
    const line = `<fontPath if="\${system.theme} == 'snes'">./_inc/fonts/Mine.ttf</fontPath>`;
    const from = entry.src.indexOf('<text name="ccs_systemname"');
    ed.commit('x', [{ file: entry, patch: { start: 0, end: entry.src.length, text: entry.src.slice(0, from) + entry.src.slice(from).replace('</fontPath>', `</fontPath>\n${line}`) } }]);
    expect(from).toBeGreaterThan(0);
    await ed.setFontPair('arcade');
    expect(written('ccs_systemname')[0]).toContain(line);
    expect(written('ccs_systemname')[0]).toContain('PressStart2P');
  });

  const sizes = () => ['system', 'basic', 'detailed', 'video', 'grid', 'gamecarousel', 'screen'].flatMap((v) => [...(ed.themeRes!.views.get(v)?.elements.values() ?? [])].filter((e) => e.props.has('fontSize')).map((e) => `${v}/${e.name} ${e.props.get('fontSize')!.value}`));
  it.each(['cinema', 'neon', 'magazine', 'dashboard'].flatMap((d) => ['arcade', 'racing'].map((first) => [d, first])))('have their own sizes after 0.2.30 noted a pair but skipped your texts: %s, %s', async (id, first) => {
    await begin(id);
    await ed.setFontPair('arcade');
    const right = sizes();
    await begin(id);
    for (const { at: where } of texts()) if (!where.startsWith('screen/')) at(where.split('/')[0], where.split('/')[1], { fontPath: './_inc/fonts/Mine.ttf' });
    // What picking a pair did in 0.2.30.
    await ed.redesignAll('fonts', { extras: { ...ed.designExtras(), fonts: first } }, [ed.designVarChange('designExtras', `fonts=${first}`)!]);
    expect(ed.designExtras().fonts).toBe(first);
    expect(prop('ccs_systemname', 'fontPath')).toContain('Mine');
    await ed.setFontPair('arcade');
    expect(sizes()).toEqual(right);
  });

  it('go on a text you added before the design, once, and undo takes them off', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false });
    ed.rev++;
    ed.noteOpened();
    for (const [name, body] of [['mytext', '<text>Hi</text>\n<fontPath>./_inc/fonts/Mine.ttf</fontPath>'], ['plain', '<text>Hello</text>']]) ed.commit('add', [addElementChange(ed.project!, ed.res!, 'system', 'text', name, body)]);
    await ed.applyDesign(design('cinema'));
    expect(prop('mytext', 'visible')).not.toBe('false');
    const before = ed.project!.entry!.src;
    await ed.setFontPair('arcade');
    expect([prop('mytext', 'fontPath'), prop('plain', 'fontPath')].every((f) => f?.includes('PixelifySans'))).toBe(true);
    const after = ed.project!.entry!.src;
    await ed.setFontPair('arcade');
    expect(ed.project!.entry!.src).toBe(after);
    ed.undo(true);
    expect(ed.project!.entry!.src).toBe(before);
  });

  it.each([['with', '<fontPath>./_inc/fonts/Mine.ttf</fontPath>'], ['without', '']])('work with two designs that share a text %s a font', async (_n, font) => {
    const entry = ed.project!.entry!;
    const from = entry.src.indexOf('<!-- ChannelCraft layout preset');
    ed.commit('x', [{ file: entry, patch: { start: from, end: from, text: `<view name="system, detailed">\n    <text name="shared" extra="true">\n      <text>Hi</text>${font}\n    </text>\n  </view>\n  ` } }]);
    await ed.applyDesign(design('shelf'), { views: ['detailed'], hideOwn: false });
    ed.view = 'system';
    ed.setProps('shared', { visible: 'true' });
    for (const [pair, want] of [['arcade', 'PixelifySans'], ['racing', 'Rajdhani'], [null, '_inc/fonts/']] as const) {
      const steps = ed.undoStack.length;
      await ed.setFontPair(pair);
      expect(ed.undoStack.length).toBe(steps + 1);
      expect(prop('shared', 'fontPath')).toContain(want);
      expect(prop('ccs_systemname', 'fontPath')).toContain(pair === 'arcade' ? 'PressStart2P' : pair ? 'Audiowide' : '_inc/fonts/');
      expect(ed.project!.entry!.src.match(/<text name="shared"[\s\S]*?<\/view>/)![0].match(/<fontPath>/g)?.length ?? 0).toBeLessThan(2);
    }
  });

  it('go on parts the design leaves out that you showed again', async () => {
    at('detailed', 'md_publisher', { visible: 'true', pos: '0.1 0.1' });
    at('detailed', 'md_lastplayed', { visible: 'true', fontPath: './_inc/fonts/Mine.ttf' });
    const hidden = written('md_playcount', 'detailed');
    await ed.setFontPair('arcade');
    expect(['md_publisher', 'md_lastplayed'].map((n) => prop(n, 'fontPath', 'detailed')?.includes('PixelifySans'))).toEqual([true, true]);
    expect(written('md_playcount', 'detailed')).toEqual(hidden);
    await ed.setFontPair('racing');
    expect(['md_publisher', 'md_lastplayed'].map((n) => prop(n, 'fontPath', 'detailed')?.includes('Rajdhani'))).toEqual([true, true]);
    await ed.setDepth('strong');
    expect(prop('md_publisher', 'fontPath', 'detailed')).toContain('Rajdhani');
  });

  it('on a text from before the design: one console keeps its own font, and one shown on one console gets the font whichever is previewed', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false });
    ed.rev++;
    ed.noteOpened();
    const snes = `if="\${system.theme} == 'snes'"`;
    ed.commit('add', [addElementChange(ed.project!, ed.res!, 'system', 'text', 'mine', `<text>Hi</text>\n<fontPath ${snes}>./_inc/fonts/Mine.ttf</fontPath>`)]);
    ed.commit('add', [addElementChange(ed.project!, ed.res!, 'system', 'text', 'solo', `<text>Hi</text>\n<visible>false</visible>\n<visible if="\${system.theme} == 'nosuchconsole'">true</visible>`)]);
    ed.commit('add', [addElementChange(ed.project!, ed.res!, 'system', 'text', 'off', '<text>Hi</text>\n<visible>false</visible>')]);
    ed.commit('add', [addElementChange(ed.project!, ed.res!, 'screen', 'text', 'systemInfo', '<pos>0.1 0.1</pos>', false)]);
    await ed.applyDesign(design('cinema'));
    for (const [pair, want] of [['arcade', 'PixelifySans'], ['racing', 'Rajdhani']]) {
      await ed.setFontPair(pair);
      const part = (name: string) => ed.project!.entry!.src.match(new RegExp(`<text name="${name}"[^>]*>\\s*(?:<[\\s\\S]*?)?\\n\\s*</text>`))![0];
      const lines = part('mine').match(/<fontPath[^>]*>[^<]*/g)!;
      expect(lines).toHaveLength(2);
      expect(lines[0]).toContain(want);
      expect(lines[1]).toContain('Mine.ttf');
      expect(prop('solo', 'fontPath')).toContain(want);
      expect(prop('off', 'fontPath')).toBeUndefined();
      expect(prop('systemInfo', 'fontPath', 'screen')).toContain(want);
    }
  });

  /** The font of a system screen text, as this console shows it. */
  const onConsole = (theme: string, name: string) => resolveTheme(ed.project!, { ...ed.env, settings: { ...ed.env.settings, system: { ...ed.env.settings.system, theme } } }).views.get('system')!.elements.get(name)?.props.get('fontPath')?.value;

  it('leave one console its own font on a text the design hid and you showed again', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false });
    ed.commit('add', [addElementChange(ed.project!, ed.res!, 'system', 'text', 'mine', `<text>Hi</text>\n<fontPath if="\${system.theme} == 'snes'">./_inc/fonts/Mine.ttf</fontPath>`)]);
    ed.rev++;
    ed.noteOpened();
    await ed.applyDesign(design('cinema'), { hideOwn: true });
    expect(prop('mine', 'visible')).toBe('false');
    ed.view = 'system';
    ed.setProps('mine', { visible: 'true' });
    for (const [pair, want] of [['arcade', 'PixelifySans'], ['racing', 'Rajdhani']]) {
      await ed.setFontPair(pair);
      expect(onConsole('snes', 'mine'), pair).toContain('Mine.ttf');
      expect(onConsole('nes', 'mine'), pair).toContain(want);
    }
    await ed.setFontPair(null);
    expect(onConsole('snes', 'mine')).toContain('Mine.ttf');
  });

  it('leave one console its own font when its text comes before the shared one', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false });
    const entry = p.entry!;
    const end = entry.src.lastIndexOf('</theme>');
    ed.commit('x', [{ file: entry, patch: { start: end, end, text: `<view name="system" if="\${system.theme} == 'snes'"><text name="t" extra="true"><fontPath>./_inc/fonts/Mine.ttf</fontPath></text></view>\n<view name="system"><text name="t" extra="true"><text>Hi</text></text></view>\n` } }]);
    ed.rev++;
    ed.noteOpened();
    await ed.applyDesign(design('cinema'), { hideOwn: false });
    for (const pair of ['arcade', 'racing']) {
      await ed.setFontPair(pair);
      expect(onConsole('snes', 't'), pair).toContain('Mine.ttf');
    }
  });

  it('go on a text of the overlay from before the design', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false });
    ed.rev++;
    ed.noteOpened();
    ed.commit('add', [addElementChange(ed.project!, ed.res!, 'screen', 'text', 'over', '<text>Hi</text>\n<fontPath>./_inc/fonts/Mine.ttf</fontPath>')]);
    await ed.applyDesign(design('cinema'));
    await ed.setFontPair('arcade');
    expect(prop('over', 'fontPath', 'screen')).toContain('PixelifySans');
    expect(prop('clock', 'fontPath', 'screen')).toContain('PixelifySans');
  });

  it('leave parts without a font as they are, comments too', async () => {
    const entry = ed.project!.entry!;
    ed.commit('x', [{ file: entry, patch: { start: 0, end: entry.src.length, text: entry.src.replace(/(<(?:image|video) name="ccs_[^>]*>)/g, '$1<!-- mine -->') } }]);
    const noted = () => ['system', 'basic', 'detailed', 'video', 'grid', 'gamecarousel'].flatMap((v) => [...ed.themeRes!.views.get(v)!.elements.keys()].filter((n) => written(n, v)[0]?.includes('<!-- mine -->')).map((n) => [`${v}/${n}`, written(n, v)[0].replace('<!-- mine -->', '')]));
    const before = noted();
    expect(before.length).toBeGreaterThan(20);
    await ed.setFontPair('arcade');
    const kept = new Set(noted().map(([n]) => n));
    // (The console's picture is always written again: #91.)
    expect(before.filter(([n]) => !kept.has(n)).map(([n]) => n)).toEqual(['system/ccs_console']);
  });

  it('leave a text for one console alone', async () => {
    const entry = ed.project!.entry!;
    const solo = `<text name="solo" if="\${system.theme} == 'snes'" extra="true"><text>Hi</text><fontPath>./_inc/fonts/Mine.ttf</fontPath></text>`;
    const from = entry.src.indexOf('<text name="ccs_systemname"');
    ed.commit('x', [{ file: entry, patch: { start: from, end: from, text: `${solo}\n    ` } }]);
    await ed.setFontPair('arcade');
    expect(ed.project!.entry!.src.replace(/>\s+</g, '><')).toContain(solo);
    expect(prop('ccs_systemname', 'fontPath')).toContain('PressStart2P');
  });

  it('with another setting your own font stays', async () => {
    mine();
    await ed.setDepth('strong');
    expect(texts().filter((t) => t.at.startsWith('system/') && !t.font.includes('Mine'))).toEqual([]);
  });
});
