// A setting that draws the screens again (fonts, badges, depth, screen effects) changes only what
// the design drew itself. Whatever you changed, added or deleted stays, whatever it is (#88).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, args: Record<string, string>) => (cmd === 'download_font' ? `_inc/fonts/${args.fileName}` : null), convertFileSrc: (p: string) => p }));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { addElementChange } = await import('./theme/edits');
const { DESIGNS } = await import('./theme/designs');
const { LAYOUTS } = await import('./theme/presets');
const { BADGE_STYLES, FONT_PAIRS } = await import('./theme/designExtras');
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

  it.each(REDRAWS)('%s keeps everything of yours', async (_name, apply) => {
    const before = MINE.map(([n, v]) => written(n, v));
    const size = prop('ccs_systemname', 'fontSize');
    expect(before.every((b) => b.length === 1)).toBe(true);
    await apply();
    expect(MINE.map(([n, v]) => written(n, v))).toEqual(before);
    expect(prop('ccs_systemname', 'fontPath')).toBe('./_inc/fonts/Mine.ttf');
    expect(prop('ccs_systemname', 'fontSize')).toBe(size);
    expect([prop('ccs_systemmaker', 'pos'), prop('ccs_systemmaker', 'color'), prop('ccs_systemmaker', 'forceUppercase')]).toEqual(['0.1 0.8', 'FF00FFFF', 'true']);
    expect(prop('ccs_systemart', 'path')).toBe('./art/mine.png');
    expect(written('ccs_systemart')[0]).toContain('<shadowOffset>11</shadowOffset>');
    expect(written('ccs_fanart', 'detailed')[0]).toContain('<shadowOffset>17</shadowOffset>');
    expect([prop('clock', 'pos', 'screen'), prop('clock', 'fontSize', 'screen')]).toEqual(['0.5 0.1', '0.05']);
    expect(prop('gamelist', 'selectorHeight', 'detailed')).toBe('0.07');
    expect(prop('md_description', 'lineSpacing', 'detailed')).toBe('1.9');
    expect(written('ccs_boxart', 'detailed')).toEqual([]);
  });

  it.each(REDRAWS)('%s and back leaves the theme as it was', async (_name, apply, back) => {
    const flat = () => ed.project!.entry!.src.replace(/<designExtras>[^<]*<\/designExtras>|<designScreenFx>[^<]*<\/designScreenFx>/g, '').replace(/\s*\n\s*/g, '\n');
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
