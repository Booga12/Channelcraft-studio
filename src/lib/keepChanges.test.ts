// Your own changes stay yours (#88, #89): adding a part or picking a preset doesn't undo them, and
// a change made for one console stays on that console, while one for every console reaches all.
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { LAYOUTS } = await import('./theme/presets');
const { DESIGNS } = await import('./theme/designs');
const { itemsFor } = await import('./theme/library');
const { resolveTheme } = await import('./theme/resolver');
const { zOf } = await import('./render');
const { FALLBACK_SYSTEMS } = await import('./theme/systems');

const LISTS = ['basic', 'detailed', 'video'];
const sys = (n: string) => FALLBACK_SYSTEMS.find((s) => s.name === n)!;
const [A, B, C] = ['snes', 'nes', 'megadrive'].map(sys);
/** The value RetroBat uses on console `s`. */
const on = (s: typeof A, name: string, prop: string, view = ed.view) =>
  resolveTheme(ed.project!, { ...ed.env, settings: { ...$snapshot(ed.settings), system: s } }).views.get(view)?.elements.get(name)?.props.get(prop)?.value;
const $snapshot = (s: typeof ed.settings) => JSON.parse(JSON.stringify(s)) as typeof ed.settings;
const shown = (s: typeof A, name: string, view = ed.view) => {
  const el = resolveTheme(ed.project!, { ...ed.env, settings: { ...$snapshot(ed.settings), system: s } }).views.get(view)?.elements.get(name);
  return !!el && !['false', '0'].includes(el.props.get('visible')?.value.trim() ?? 'true');
};
/** Everything console `s` draws on this screen, to check that nothing else changed. */
const look = (s: typeof A, view = ed.view) => {
  const els = resolveTheme(ed.project!, { ...ed.env, settings: { ...$snapshot(ed.settings), system: s } }).views.get(view)!.elements;
  return JSON.stringify([...els.values()].filter((e) => !['false', '0'].includes(e.props.get('visible')?.value.trim() ?? 'true')).map((e) => [e.name, [...e.props].map(([k, d]) => `${k}=${d.value}`).filter((x) => x !== 'visible=true').sort(), e.complex.map((c) => c.file.src.slice(c.node.start, c.node.end))]));
};
const layout = (id: string) => LAYOUTS.find((l) => l.id === id)!;
const start = (name: string): [number, number] => ed.currentView!.elements.get(name)!.props.get('pos')!.value.split(' ').map(Number) as [number, number];
const drag = (name: string, dx: number, dy: number) => {
  ed.selected = name;
  const from = { [name]: start(name) };
  for (const k of [0.5, 1]) ed.moveSelection(from, dx * k, dy * k, `drag.${name}`);
};
const only = (s: typeof A) => ((ed.settings.system = s), (ed.consoleOnly = true));
const all = (s: typeof A = A) => ((ed.settings.system = s), (ed.consoleOnly = false));

beforeEach(async () => {
  ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  all();
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: 'cinema', artFrom: null });
  ed.clearHistory();
  ed.view = 'detailed';
});

describe('one console and all consoles', () => {
  it('moving on All consoles moves what you see, also where this console has its own place', () => {
    only(A);
    drag('ccs_boxart', 0.05, 0.05);
    const own = on(A, 'ccs_boxart', 'pos')!.split(' ').map(Number);
    const rest = on(B, 'ccs_boxart', 'pos')!.split(' ').map(Number);
    all(A);
    drag('ccs_boxart', 0.1, -0.05);
    const now = (s: typeof A) => on(s, 'ccs_boxart', 'pos')!.split(' ').map(Number);
    expect(now(A)[0]).toBeCloseTo(own[0] + 0.1, 3);
    expect(now(A)[1]).toBeCloseTo(own[1] - 0.05, 3);
    // The others move just as far, from where they were: they don't jump.
    for (const s of [B, C]) {
      expect(now(s)[0]).toBeCloseTo(rest[0] + 0.1, 3);
      expect(now(s)[1]).toBeCloseTo(rest[1] - 0.05, 3);
    }
    ed.undo(true);
    expect(now(A)).toEqual(own);
    expect(now(B)).toEqual(rest);
  });

  it('resizing on All consoles does the same', () => {
    only(A);
    ed.setProps('gamelist', { pos: '0.6 0.2', size: '0.3 0.5' });
    const rest = on(B, 'gamelist', 'size')!.split(' ').map(Number);
    all(A);
    ed.setProps('gamelist', { pos: '0.6 0.2', size: '0.35 0.45' });
    expect(on(A, 'gamelist', 'size')).toBe('0.35 0.45');
    const now = on(B, 'gamelist', 'size')!.split(' ').map(Number);
    expect(now[0]).toBeCloseTo(rest[0] + 0.05, 3);
    expect(now[1]).toBeCloseTo(rest[1] - 0.05, 3);
  });

  it('nothing done for one console changes the others', async () => {
    const doIt: [string, () => unknown][] = [
      ['adding text', () => ed.addElement('text')],
      ['adding a ready-made part', () => ed.addLibraryItem(itemsFor('detailed').find((i) => i.id === 'boxart')!)],
      ['adding one the design hides', () => ed.addLibraryItem(itemsFor('detailed').find((i) => i.id === 'md_publisher')!)],
      ['duplicating', () => ((ed.selected = 'ccs_boxart'), ed.duplicate())],
      ['deleting', () => ((ed.selected = 'ccs_boxart'), ed.deleteSelection())],
      ['deleting from the list', () => ed.deleteElement('ccs_boxart')],
      ['moving', () => drag('ccs_boxart', 0.1, 0.1)],
      ['layer order', () => ((ed.selected = 'ccs_boxart'), ed.arrange('front'))],
      ['a color', () => ed.setProp('md_description', 'color', 'FF0000FF')],
      ['removing a setting', () => ed.removeProp('md_description', 'color')],
      ['corners', () => ed.setCorners('ccs_boxart', 0)],
      ['an animation', () => ed.setAnimation('ccs_boxart', 'pulse')],
      ['a shadow', () => ed.setShadow('ccs_boxart', 12)],
      ['a frame', () => ed.setFrame('ccs_boxart', null)],
      ['a layout', () => ed.applyLayout(layout('cover'), LISTS)],
      ['a design', () => ed.applyDesign(DESIGNS.find((d) => d.id === 'neon')!)],
    ];
    for (const [what, run] of doIt) {
      const before = [look(B), look(C)];
      only(A);
      await run();
      expect([look(B), look(C)].map((l, i) => l === before[i]), what).toEqual([true, true]);
      while (ed.undoStack.length) ed.undo(true);
      ed.selected = null;
    }
  });

  it('a part added or deleted for one console is there, or gone, only there', () => {
    only(A);
    ed.addElement('text');
    const mine = ed.selected!;
    expect([A, B, C].map((s) => shown(s, mine))).toEqual([true, false, false]);
    ed.selected = 'ccs_boxart';
    ed.deleteSelection();
    expect([A, B, C].map((s) => shown(s, 'ccs_boxart'))).toEqual([false, true, true]);
  });

  it('a console’s own values stay its own through depth, a layout and a design', async () => {
    only(A);
    ed.setProp('md_description', 'color', 'FF0000FF', { literal: true });
    ed.setProps('ccs_boxart', { pos: '0.3 0.3' });
    ed.setProp('md_rating', 'visible', 'false');
    all(A);
    const steps: [string, () => unknown][] = [
      ['depth', () => ed.setDepth(ed.depth === 'off' ? 'strong' : 'off')],
      ['a layout', () => ed.applyLayout(layout('cover'), LISTS)],
    ];
    for (const [what, run] of steps) {
      await run();
      expect(on(A, 'md_description', 'color'), what).toBe('FF0000FF');
      expect(on(B, 'md_description', 'color'), what).not.toBe('FF0000FF');
      expect(on(A, 'ccs_boxart', 'pos'), what).toBe('0.3 0.3');
      expect(on(B, 'ccs_boxart', 'pos'), what).not.toBe('0.3 0.3');
      expect([A, B].map((s) => shown(s, 'md_rating')), what).toEqual([false, true]);
    }
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'neon')!);
    expect(on(A, 'ccs_boxart', 'pos')).toBe('0.3 0.3');
    expect(on(B, 'ccs_boxart', 'pos')).not.toBe('0.3 0.3');
    expect([A, B].map((s) => shown(s, 'md_rating'))).toEqual([false, true]);
  });
});

describe('adding ready-made parts', () => {
  it('never covers the screen with a part that has no place yet, nor changes other parts', async () => {
    for (const d of ['cinema', 'magazine', 'neon', 'handheld']) {
      await ed.applyDesign(DESIGNS.find((x) => x.id === d)!);
      for (const view of ['system', 'basic', 'detailed', 'video', 'grid', 'gamecarousel'].filter((v) => ed.viewNames.includes(v))) {
        ed.view = view;
        for (const item of itemsFor(view)) {
          const before = new Map([...ed.currentView!.elements.values()].map((e) => [e.name, [...e.props].map(([k, p]) => k + p.value).join()]));
          const depth = ed.undoStack.length;
          ed.addLibraryItem(item);
          const name = ed.selected!;
          const el = ed.currentView!.elements.get(name)!;
          if (el.type !== 'gameextras' && !['clock', 'helpsystem', 'rating', 'textlist', 'imagegrid', 'gamecarousel', 'carousel'].includes(el.type)) {
            expect(el.props.has('pos'), `${d} ${view} ${item.id} pos`).toBe(true);
            if (/<(size|maxSize|minSize)>/.test(item.body)) expect(el.props.has('size') || el.props.has('maxSize') || el.props.has('minSize'), `${d} ${view} ${item.id} size`).toBe(true);
          }
          // A part you add is on top, so it can be clicked and moved.
          const size = (el.props.get('size') ?? el.props.get('maxSize'))?.value.split(' ').map(Number);
          if (!before.has(name) && size && !(size[0] >= 0.9 && size[1] >= 0.9) && !['carousel', 'gamecarousel', 'textlist', 'imagegrid'].includes(el.type))
            expect(Math.max(...[...ed.currentView!.elements.values()].filter((e) => e.name !== name && e.props.has('zIndex') && e.props.get('visible')?.value !== 'false').map(zOf)), `${d} ${view} ${item.id} on top`).toBeLessThanOrEqual(zOf(el));
          if (!before.has(name) && size && size[0] < 0.9) {
            const pos = el.props.get('pos')!.value.split(' ').map(Number);
            const origin = (el.props.get('origin')?.value ?? '0 0').split(' ').map(Number);
            for (const i of [0, 1]) expect(pos[i] - origin[i] * size[i], `${d} ${view} ${item.id} on the screen`).toBeGreaterThanOrEqual(0);
          }
          for (const e of ed.currentView!.elements.values()) if (e.name !== name) expect([...e.props].map(([k, p]) => k + p.value).join(), `${d} ${view} ${item.id}: ${e.name}`).toBe(before.get(e.name));
          while (ed.undoStack.length > depth) ed.undo(true);
        }
      }
    }
  });
});

describe('presets keep what you did', () => {
  it('keeps parts you moved, resized and reworded', async () => {
    drag('ccs_boxart', 0.07, 0.03);
    const box = [on(A, 'ccs_boxart', 'pos'), on(A, 'ccs_boxart', 'maxSize'), on(A, 'ccs_boxart', 'size')];
    ed.setProps('gamelist', { pos: '0.61 0.21', size: '0.33 0.55' });
    ed.setProps('md_description', { fontSize: '0.05' });
    const check = (what: string) => {
      expect([on(A, 'ccs_boxart', 'pos'), on(A, 'ccs_boxart', 'maxSize'), on(A, 'ccs_boxart', 'size')], what).toEqual(box);
      expect([on(A, 'gamelist', 'pos'), on(A, 'gamelist', 'size')], what).toEqual(['0.61 0.21', '0.33 0.55']);
      expect(on(A, 'md_description', 'fontSize'), what).toBe('0.05');
    };
    await ed.setDepth(ed.depth === 'off' ? 'strong' : 'off');
    check('depth');
    await ed.applyLayout(layout('cover'), LISTS);
    check('layout');
    await ed.applyLayout(layout('classic'), LISTS);
    check('another layout');
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'neon')!);
    check('design');
  });

  it('keeps RetroBat’s own parts you added', async () => {
    ed.addLibraryItem(itemsFor('detailed').find((i) => i.id === 'md_lastplayed')!);
    const pos = on(A, 'md_lastplayed', 'pos');
    expect(shown(A, 'md_lastplayed')).toBe(true);
    await ed.setDepth(ed.depth === 'off' ? 'strong' : 'off');
    expect([shown(A, 'md_lastplayed'), on(A, 'md_lastplayed', 'pos')], 'depth').toEqual([true, pos]);
    await ed.applyLayout(layout('cover'), LISTS);
    expect([shown(A, 'md_lastplayed'), on(A, 'md_lastplayed', 'pos')], 'layout').toEqual([true, pos]);
    await ed.applyDesign(DESIGNS.find((d) => d.id === 'neon')!);
    expect([shown(A, 'md_lastplayed'), on(A, 'md_lastplayed', 'pos')], 'design').toEqual([true, pos]);
  });

  it('leaves parts you didn’t touch to the new layout, and can start clean', async () => {
    const was = on(A, 'ccs_boxart', 'pos');
    drag('gamelist', 0.02, 0.02);
    const mine = on(A, 'gamelist', 'pos');
    await ed.applyLayout(layout('cover'), LISTS);
    expect(on(A, 'gamelist', 'pos')).toBe(mine);
    expect(on(A, 'ccs_boxart', 'pos')).not.toBe(was);
    await ed.applyLayout(layout('cover'), LISTS, null, true, false);
    expect(on(A, 'gamelist', 'pos')).not.toBe(mine);
  });
});
