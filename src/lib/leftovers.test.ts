// Small things a redraw or a new layout used to lose (#91).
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
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { addElementChange } = await import('./theme/edits');
const { DESIGNS } = await import('./theme/designs');
const { resolveTheme } = await import('./theme/resolver');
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

const at = (view: string, name: string, props: Record<string, string>) => {
  ed.view = view;
  ed.setProps(name, props);
};
const remove = (view: string, name: string) => {
  ed.view = view;
  ed.deleteElement(name);
};

beforeEach(() => begin('cinema'));
const src = () => ed.project!.entry!.src;
const otherList = () => LAYOUTS.find((l) => l.kind === 'game' && l.id !== DESIGNS.find((d) => d.id === 'cinema')!.game)!;
/** Puts this right after the opening tag of a part on a screen. */
function inside(view: string, name: string, text: string) {
  const entry = ed.project!.entry!;
  const block = src().lastIndexOf(`<view name="${view}">`);
  const open = src().indexOf(`name="${name}"`, block);
  const pos = src().indexOf('>', open) + 1;
  ed.commit('x', [{ file: entry, patch: { start: pos, end: pos, text } }]);
}

describe('a setting turned off and on again', () => {
  it('a badge stays where you put it, in your color', async () => {
    await ed.setBadges('pixel');
    at('detailed', 'ccs_badge_players', { pos: '0.33 0.44', color: 'FF0000FF' });
    await ed.setBadges(null);
    expect(prop('ccs_badge_players', 'pos', 'detailed')).toBeUndefined();
    await ed.setBadges('pixel');
    expect([prop('ccs_badge_players', 'pos', 'detailed'), prop('ccs_badge_players', 'color', 'detailed')]).toEqual(['0.33 0.44', 'FF0000FF']);
  });

  it('a panel’s shadow stays where you put it', async () => {
    await ed.setDepth('strong');
    const name = [...ed.themeRes!.views.get('detailed')!.elements.keys()].find((n) => n.endsWith('_shadow'))!;
    at('detailed', name, { pos: '0.11 0.12', color: '00FF0055' });
    await ed.setDepth('off');
    await ed.setDepth('strong');
    expect([prop(name, 'pos', 'detailed'), prop(name, 'color', 'detailed')]).toEqual(['0.11 0.12', '00FF0055']);
  });

  it.each([true, false])('a shadow you nudged stays as far from its panel, moved meanwhile (%s)', async (moved) => {
    await ed.setDepth('strong');
    const name = [...ed.themeRes!.views.get('detailed')!.elements.keys()].find((n) => n.endsWith('_shadow'))!;
    const panel = name.slice(0, -7);
    const [x, y] = prop(panel, 'pos', 'detailed')!.split(' ').map(Number);
    at('detailed', name, { pos: `${(x + 0.011).toFixed(3)} ${(y + 0.015).toFixed(3)}` });
    await ed.setDepth('off');
    if (moved) at('detailed', panel, { pos: '0.3 0.3' });
    await ed.setFontPair('racing');
    await ed.setDepth('strong');
    const want = moved ? [0.311, 0.315] : [x + 0.011, y + 0.015];
    prop(name, 'pos', 'detailed')!.split(' ').forEach((v, i) => expect(Number(v)).toBeCloseTo(want[i], 3));
  });

  it('comments in a badge, a shadow and the effect layer stay', async () => {
    await ed.setBadges('pixel');
    await ed.setDepth('strong');
    await ed.setScreenFx('crt');
    const shadow = [...ed.themeRes!.views.get('detailed')!.elements.keys()].find((n) => n.endsWith('_shadow'))!;
    const fx = ['system', 'screen'].find((v) => prop('ccs_screenfx', 'path', v))!;
    const said = ['<!-- mine: a < b & "c" -->', '<!--two\n   lines-->', '<!-- fx -->'];
    [['detailed', 'ccs_badge_players'], ['detailed', shadow], [fx, 'ccs_screenfx']].forEach(([v, n], i) => inside(v, n, said[i]));
    for (let i = 0; i < 2; i++) {
      await ed.setBadges(null);
      await ed.setDepth('off');
      await ed.setScreenFx('none');
      for (const c of said) expect(src()).not.toContain(c);
      await ed.setBadges('pixel');
      await ed.setDepth('strong');
      await ed.setScreenFx('crt');
      for (const c of said) expect(src().split(c), c).toHaveLength(2);
    }
  });

  it('the effect layer keeps what you changed', async () => {
    await ed.setScreenFx('crt');
    const view = ['system', 'screen'].find((v) => prop('ccs_screenfx', 'path', v))!;
    at(view, 'ccs_screenfx', { size: '1 0.5' });
    await ed.setScreenFx('none');
    await ed.setScreenFx('crt');
    expect(prop('ccs_screenfx', 'size', view)).toBe('1 0.5');
  });

  it('a shadow you took off stays off', async () => {
    await ed.setDepth('strong');
    ed.view = 'system';
    expect(written('ccs_console')[0] + written('ccs_systemart')[0]).toContain('<shader');
    const name = written('ccs_systemart')[0].includes('<shader') ? 'ccs_systemart' : 'ccs_console';
    ed.setShadow(name, null);
    await ed.setDepth('off');
    await ed.setDepth('strong');
    expect(written(name)[0]).not.toContain('<shader');
  });
});

describe('what you wrote in the file', () => {
  it('a text of two lines stays as it is', async () => {
    at('detailed', 'ccs_title', { text: 'One\nTwo' });
    const before = prop('ccs_title', 'text', 'detailed');
    for (const d of ['strong', 'off', 'subtle'] as const) await ed.setDepth(d);
    expect(prop('ccs_title', 'text', 'detailed')).toBe(before);
    await ed.setFontPair('arcade');
    expect(prop('ccs_title', 'text', 'detailed')).toBe(before);
  });

  it('a text of two lines for one console stays as it is with new layouts', async () => {
    const line = `<text if="\${system.theme} == 'snes'">Three\nFour</text>`;
    at('detailed', 'ccs_title', { text: 'One\nTwo' });
    const entry = ed.project!.entry!;
    const pos = src().indexOf('</text>', src().indexOf('One\nTwo')) + '</text>'.length;
    ed.commit('x', [{ file: entry, patch: { start: pos, end: pos, text: line } }]);
    ed.view = 'detailed';
    const lists = LAYOUTS.filter((l) => l.kind === 'game').slice(0, 2);
    for (const l of [...lists, ...lists]) await ed.applyLayout(l, ['detailed']);
    expect(src()).toContain(line);
  });

  it('a text of two lines stays as it is when copied, and in menu options', async () => {
    at('detailed', 'ccs_title', { text: 'One\nTwo' });
    inside('detailed', 'ccs_title', '<!-- a\n\t\tz -->');
    ed.selection = ['ccs_title'];
    ed.duplicate();
    expect(ed.selection).not.toEqual(['ccs_title']);
    expect(prop(ed.selection[0], 'text', 'detailed')).toBe('One\nTwo');
    expect(await ed.applyMenuOptions({ systemViews: [ed.menuBase!.systemLayout], gameDesigns: ['cinema'], colorSets: ['d-cinema'], motion: false } as never)).toBe(true);
    const all = [...ed.project!.files.values()].map((f) => f.src).join('\n');
    expect(all.match(/One\r?\n *Two/g)!.length).toBeGreaterThan(1);
    expect(all.match(/One\r?\n +Two/g)).toBeNull();
    expect(all).toContain('<!-- a\n\t\tz -->');
    expect(all).not.toMatch(/[\uFDD0\uFDD1]/);
  });

  it('a comment inside a part stays', async () => {
    inside('detailed', 'ccs_title', '<!-- mine -->');
    inside('system', 'ccs_console', '<!-- too -->');
    await ed.setFontPair('arcade');
    await ed.setDepth('strong');
    expect(written('ccs_title', 'detailed')[0]).toContain('<!-- mine -->');
    expect(written('ccs_console')[0]).toContain('<!-- too -->');
  });

  it('comments stay with a new layout', async () => {
    inside('detailed', 'ccs_title', '<!-- mine -->');
    const entry = ed.project!.entry!;
    const pos = src().lastIndexOf('<view name="detailed">') + '<view name="detailed">'.length;
    ed.commit('x', [{ file: entry, patch: { start: pos, end: pos, text: '\n    <!-- screen note -->' } }]);
    ed.view = 'detailed';
    await ed.applyLayout(otherList(), ['detailed']);
    expect(src()).toContain('<!-- mine -->');
    expect(src()).toContain('<!-- screen note -->');
  });

  it('a line you took off stays off with a new layout', async () => {
    ed.view = 'detailed';
    expect(prop('gamelist', 'selectorColor', 'detailed')).toBeTruthy();
    ed.removeProp('gamelist', 'selectorColor');
    expect(written('gamelist', 'detailed')[0]).not.toContain('<selectorColor>');
    await ed.applyLayout(otherList(), ['detailed']);
    expect(written('gamelist', 'detailed')[0]).not.toContain('<selectorColor>');
  });
});

describe('older themes and menu options', () => {
  it('a screen started over in a theme from before 0.2.17 is not old any more', async () => {
    const entry = ed.project!.entry!;
    // The clock as it was then: that is how those themes are told apart.
    ed.commit('old', [{ file: entry, patch: { start: 0, end: src().length, text: src().replace(/<text name="clock">([\s\S]*?)<\/text>/, '<clock name="clock">$1</clock>') } }]);
    expect(src()).toContain('<clock name="clock">');
    await ed.resetScreen('detailed');
    expect(src()).toContain('[new:detailed]');
    await ed.resetScreen('video');
    expect(src()).toContain('[new:detailed,video]');
    // Started over, a change that only this version keeps to the last line stays with the next setting.
    at('detailed', 'gamelist', { selectorHeight: '0.07' });
    at('detailed', 'ccs_fanart', { saturation: '0.4' });
    inside('detailed', 'ccs_title', '<!-- mine -->');
    await ed.setDepth('strong');
    expect(src()).not.toContain('[new:');
    expect(src()).not.toMatch(/\[old:[^\]]*detailed/);
    expect([prop('gamelist', 'selectorHeight', 'detailed'), prop('ccs_fanart', 'saturation', 'detailed')]).toEqual(['0.07', '0.4']);
    expect(src()).toContain('<!-- mine -->');
  });

  it('the featured game keeps its place in every console layout', async () => {
    ed.view = 'system';
    for (const [type, name] of [['video', VIDEO_EL], ['image', COVER_EL]]) ed.commit('featured', [addElementChange(ed.project!, ed.res!, 'system', type, name, FEATURED)]);
    const now = ed.menuBase!.systemLayout;
    const other = LAYOUTS.find((l) => l.kind === 'system' && l.id !== now && DESIGNS.length)!.id;
    expect(await ed.applyMenuOptions({ systemViews: [now, other], gameDesigns: ['cinema'], colorSets: ['d-cinema'], motion: false } as never)).toBe(true);
    for (const id of [now, other]) {
      const res = resolveTheme(ed.project!, { ...ed.env, settings: { ...ed.env.settings, subsets: { systemview: id } } });
      expect([VIDEO_EL, COVER_EL].map((n) => res.views.get('system')!.elements.get(n)?.props.get('pos')?.value), id).toEqual(['0.54 0.57', '0.54 0.57']);
    }
  });
});
