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
const { FONT_PAIRS } = await import('./theme/designExtras');
const { catalogFont } = await import('./theme/fonts');
const { SCROLL_SOUNDS, MUSIC } = await import('./theme/sounds');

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
const design = (id: string) => DESIGNS.find((d) => d.id === id)!;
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
      ['a dropped picture', () => ed.placeNewAssets(ed.project!, 'detailed', [{ kind: 'image', abs: `${ed.project!.dir}/_inc/x.png`, src: 'x.png' }])],
      ['depth', () => ed.setDepth('off')],
      ['a screen effect', () => ed.setScreenFx('crt')],
      ['motion', () => ed.setMotionFeel('lively')],
      ['fonts', () => ed.setFontPair(FONT_PAIRS[0].id)],
      ['badges', () => ed.setBadges('pixel')],
      ['a transition', () => ed.setThemeTransition('fade')],
      ['music', () => ed.setMusic({ preset: MUSIC[0].id })],
      ['a scroll sound', () => ed.setScrollSound({ preset: SCROLL_SOUNDS[0].id })],
      ['a moving background', () => ed.setMovingBg(null)],
      ['suggestions', () => ed.useSuggestions({ motion: 'calm' })],
      ['showing a part on another list', () => (ed.addElement('text'), ed.setAlsoOn(ed.selected!, 'video', true))],
      ['resetting the screen', () => ed.resetScreen('detailed')],
      ['a layout', () => ed.applyLayout(layout('cover'), LISTS)],
      ['a design', () => ed.applyDesign(DESIGNS.find((d) => d.id === 'neon')!)],
    ];
    for (const [what, run] of doIt) {
      const screens = ['system', ...LISTS];
      const others = () => screens.flatMap((v) => [look(B, v), look(C, v)]);
      const before = others();
      const root = () => ed.project!.entry!.src.match(/<theme[^>]*>/)![0];
      const tag = root();
      only(A);
      await run();
      expect(others().map((l, i) => l === before[i]), what).toEqual(before.map(() => true));
      expect(root(), what).toBe(tag);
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
    // Shown on another console too, then deleted there: the first one keeps it.
    only(B);
    ed.setProp(mine, 'visible', 'true');
    expect([A, B, C].map((s) => shown(s, mine))).toEqual([true, true, false]);
    ed.deleteElement(mine);
    expect([A, B, C].map((s) => shown(s, mine))).toEqual([true, false, false]);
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

describe('one step at a time', () => {
  it('edits for two consoles are two steps, and one drag is one', () => {
    only(A);
    ed.selected = 'ccs_boxart';
    const src = ed.project!.entry!.src;
    const was = on(A, 'ccs_boxart', 'pos');
    ed.nudge(0.01, 0);
    const a = on(A, 'ccs_boxart', 'pos');
    only(B);
    ed.nudge(0, 0.02);
    expect(ed.undoStack.length).toBe(2);
    ed.undo(true);
    expect([on(A, 'ccs_boxart', 'pos'), on(B, 'ccs_boxart', 'pos')]).toEqual([a, was]);
    ed.undo(true);
    expect(ed.project!.entry!.src).toBe(src);
    only(A);
    const from = { ccs_boxart: start('ccs_boxart') };
    for (const k of [0.01, 0.02, 0.03, 0.04]) ed.moveSelection(from, k, k, 'drag.ccs_boxart');
    const end = on(A, 'ccs_boxart', 'pos');
    expect(ed.undoStack.length).toBe(1);
    ed.undo(true);
    expect(ed.project!.entry!.src).toBe(src);
    ed.redo(true);
    expect(on(A, 'ccs_boxart', 'pos')).toBe(end);
  });

  it('a sound for every console leaves one console’s own alone', async () => {
    only(A);
    ed.setProp('gamelist', 'scrollSound', './mine.wav');
    all(A);
    await ed.setScrollSound({ preset: SCROLL_SOUNDS[0].id });
    expect(on(A, 'gamelist', 'scrollSound')).toBe('./mine.wav');
    expect(on(B, 'gamelist', 'scrollSound')).toContain(SCROLL_SOUNDS[0].id);
    expect(ed.toast?.text).toContain('keeps its own');
    await ed.setScrollSound(null);
    expect([on(A, 'gamelist', 'scrollSound'), on(B, 'gamelist', 'scrollSound')]).toEqual(['./mine.wav', undefined]);
  });

  it('a part shown on one console has a place on the others too, and moves there', () => {
    only(A);
    ed.addLibraryItem(itemsFor('detailed').find((i) => i.id === 'md_publisher')!);
    expect([A, B].map((s) => shown(s, 'md_publisher'))).toEqual([true, false]);
    expect(on(B, 'md_publisher', 'pos')).toBe(on(A, 'md_publisher', 'pos'));
    expect(on(B, 'md_publisher', 'size') ?? on(B, 'md_publisher', 'maxSize')).toBeTruthy();
    only(A);
    ed.setProps('ccs_boxart', { size: '0.2 0.3' });
    all(A);
    ed.setProps('ccs_boxart', { size: '0.3 0.4' });
    expect([A, B].map((s) => on(s, 'ccs_boxart', 'size'))).toEqual(['0.3 0.4', '0.3 0.4']);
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

/** Everything on a screen, to compare with the same design or layout applied fresh. */
const screen = (view = 'detailed') => Object.fromEntries([...ed.themeRes!.views.get(view)!.elements.values()].map((e) => [e.name, ['pos', 'origin', 'size', 'maxSize', 'fontSize', 'text', 'visible'].map((k) => `${k}=${e.props.get(k)?.value ?? ''}`).join(' ')]));

describe('what you didn’t touch isn’t taken for yours', () => {
  it('after a depth change, panels keep their shadows with them', async () => {
    await ed.applyDesign(design('boardroom'));
    await ed.setDepth('strong');
    await ed.applyLayout(layout('classic'), LISTS);
    const kept = screen();
    await ed.applyLayout(layout('classic'), LISTS, null, true, false);
    expect(kept).toEqual(screen());
    expect(Object.keys(kept).some((n) => n.endsWith('_shadow'))).toBe(true);
    drag('ccs_listpanel', 0.05, 0.02);
    await ed.setDepth('subtle');
    const [p, s] = ['ccs_listpanel', 'ccs_listpanel_shadow'].map((n) => ed.currentView!.elements.get(n)?.props.get('pos')?.value.split(' ').map(Number));
    if (s) expect(Math.hypot(s[0] - p![0], s[1] - p![1])).toBeLessThan(0.03);
  });

  it('after a font pair, badges, or a design this PC doesn’t have, another design comes as it is', async () => {
    const pair = FONT_PAIRS.find((p) => p.id === 'arcade') ?? FONT_PAIRS[0];
    ed.project!.setAssets([...ed.project!.assets, ...[pair.heading, pair.body].map((f) => ({ rel: `_inc/fonts/${catalogFont(f)!.file}`, kind: 'font' as const, size: 0 }))]);
    await ed.setFontPair(pair.id);
    expect(ed.designExtras().fonts).toBe(pair.id);
    const compare = async (id: string, what: string) => {
      for (const view of ['system', 'detailed']) {
        const kept = screen(view);
        await ed.applyDesign(design(id), { carry: 'none' });
        expect(kept, `${what} ${view}`).toEqual(screen(view));
        ed.undo(true);
      }
    };
    await ed.applyDesign(design('studio'));
    await compare('studio', 'font pair');
    ed.undo(true);
    ed.undo(true);
    const mine = { ...design('neon'), id: 'my-t', label: 'Mine', badges: 'pixel' as const };
    DESIGNS.push(mine);
    try {
      await ed.applyDesign(mine);
      await compare('my-t', 'badges');
    } finally {
      DESIGNS.splice(DESIGNS.indexOf(mine), 1);
    }
    await ed.applyDesign(design('studio'));
    await compare('studio', 'unknown design');
  });
});

describe('one console’s place stays whole', () => {
  it('with the size and anchor it had, through layouts', async () => {
    for (const [name, to] of [['gamelist', 'cover'], ['ccs_boxart', 'cover'], ['md_marquee', 'classic']]) {
      only(A);
      drag(name, 0.03, 0.03);
      const keys = ['pos', 'origin', 'size', 'maxSize'];
      const mine = keys.map((k) => on(A, name, k) ?? (k === 'origin' ? '0 0' : undefined));
      all(A);
      await ed.applyLayout(layout(to), LISTS);
      expect(keys.map((k) => on(A, name, k) ?? (k === 'origin' ? '0 0' : undefined)), `${name} ${to}`).toEqual(mine);
      while (ed.undoStack.length) ed.undo(true);
    }
  });

  it('and a part shown there only stays there', async () => {
    ed.view = 'video';
    only(A);
    ed.addLibraryItem(itemsFor('video').find((i) => i.id === 'md_image')!);
    const here = () => [A, B].map((s) => shown(s, 'md_image', 'video'));
    const pos = on(A, 'md_image', 'pos', 'video');
    expect(here()).toEqual([true, false]);
    all(A);
    await ed.setScreenFx('crt');
    expect(here(), 'effect').toEqual([true, false]);
    await ed.setDepth('off');
    expect(here(), 'depth').toEqual([true, false]);
    expect(on(A, 'md_image', 'pos', 'video')).toBe(pos);
  });
});

describe('themes not made from a design', () => {
  beforeEach(async () => {
    ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    ed.rev++;
    ed.clearHistory();
    ed.view = 'detailed';
    all();
    ed.noteOpened();
  });
  const mine = () => {
    ed.setProps('gamelist', { pos: '0.61 0.21' });
    ed.setProp('md_description', 'fontSize', '0.05', { literal: true });
    ed.setProp('md_rating', 'visible', 'false', { literal: true });
  };
  const check = (what: string) => expect([on(A, 'gamelist', 'pos'), on(A, 'md_description', 'fontSize'), shown(A, 'md_rating')], what).toEqual(['0.61 0.21', '0.05', false]);

  it('your changes stay from before the first layout through the next ones and a design', async () => {
    mine();
    ed.addElement('text');
    const text = ed.selected!;
    only(B);
    ed.setProps('md_image', { pos: '0.11 0.12' });
    all(A);
    for (const [what, run] of [
      ['first layout', () => ed.applyLayout(layout('classic'), LISTS)],
      ['another layout', () => ed.applyLayout(layout('cover'), LISTS)],
      ['a design', () => ed.applyDesign(design('cinema'))],
      ['another design', () => ed.applyDesign(design('neon'))],
    ] as [string, () => Promise<unknown>][]) {
      await run();
      check(what);
      expect(shown(A, text), what).toBe(true);
      expect(on(B, 'md_image', 'pos'), what).toBe('0.11 0.12');
      expect(on(A, 'md_image', 'pos'), what).not.toBe('0.11 0.12');
    }
  });

  it('and before a first design, but not when starting clean', async () => {
    mine();
    ed.addElement('text');
    const text = ed.selected!;
    await ed.applyDesign(design('cinema'));
    check('first design');
    expect(shown(A, text)).toBe(true);
    ed.undo(true);
    await ed.applyDesign(design('cinema'), { keepMine: false });
    expect([on(A, 'gamelist', 'pos'), shown(A, text)]).not.toContain('0.61 0.21');
    expect(shown(A, text)).toBe(false);
  });

  it('a start from scratch lasts', async () => {
    ed.addElement('text');
    const text = ed.selected!;
    await ed.applyDesign(design('cinema'), { keepMine: false });
    expect(shown(A, text)).toBe(false);
    await ed.applyDesign(design('neon'));
    expect(shown(A, text)).toBe(false);
  });

  it('a part you bring back after a design hid it stays, where you put it', async () => {
    ed.addElement('text');
    const text = ed.selected!;
    await ed.applyDesign(design('cinema'), { keepMine: false });
    ed.setProp(text, 'visible', 'true', { literal: true });
    ed.setProps(text, { pos: '0.31 0.32' });
    ed.noteOpened();
    for (const run of [() => ed.setDepth('off'), () => ed.applyDesign(design('neon')), () => ed.applyLayout(layout('cover'), LISTS)]) {
      await run();
      expect([shown(A, text), on(A, text, 'pos')]).toEqual([true, '0.31 0.32']);
    }
    const src = ed.project!.entry!.src;
    expect(src.slice(src.lastIndexOf('(detailed)')).split(`name="${text}"`).length - 1).toBe(1);
    await ed.applyDesign(design('cinema'), { keepMine: false });
    expect(shown(A, text)).toBe(false);
  });

  it('a theme’s own parts and places for one console, option or TV shape aren’t taken for yours', async () => {
    const entry = ed.project!.entry!;
    const extra = `<subset name="gl"><include name="left">./l.xml</include><include name="right">./r.xml</include></subset>
<view name="detailed" if="\${system.theme} == 'nes'"><image name="nesdeco" extra="true"><pos>0 0</pos><size>1 1</size></image></view>
<view name="detailed" ifSubset="gl:right"><image name="rdeco" extra="true"><pos>0 0</pos><size>1 1</size></image><textlist name="gamelist"><pos>0.1 0.1</pos></textlist></view>
<view name="detailed"><textlist name="gamelist"><pos if="\${screen.ratio} == '4/3'">0.4 0.2</pos></textlist></view>
</theme>`;
    ed.project!.setSource(entry, entry.src.replace(/<\/theme>\s*$/, extra));
    ed.rev++;
    ed.noteOpened();
    const ratio = ed.settings.ratio;
    try {
      ed.settings.system = B;
      ed.settings.subsets = { gl: 'right' };
      expect(ed.currentView!.elements.has('nesdeco') && ed.currentView!.elements.has('rdeco')).toBe(true);
      await ed.applyDesign(design('cinema'));
      expect([on(B, 'gamelist', 'pos'), shown(B, 'nesdeco'), shown(B, 'rdeco')]).toEqual(['0.665 0.195', false, false]);
      ed.undo(true);
      ed.settings.subsets = {};
      ed.settings.ratio = '4/3';
      expect(on(A, 'gamelist', 'pos')).toBe('0.4 0.2');
      await ed.applyLayout(layout('cover'), LISTS);
      ed.settings.ratio = '16/9';
      expect(on(A, 'gamelist', 'pos')).toBe(String(layout('cover').elements.gamelist.pos));
    } finally {
      ed.settings.ratio = ratio;
      ed.settings.subsets = {};
    }
  });

  it('writes your words safely', async () => {
    ed.view = 'system';
    ed.setProps('systemInfo', { text: 'A & B <3' });
    await ed.applyLayout(LAYOUTS.find((l) => l.kind === 'system' && l.elements.systemInfo)!, ['system']);
    expect(on(A, 'systemInfo', 'text')).toBe('A & B <3');
    expect(ed.project!.entry!.src).not.toContain('A & B');
  });

  it('a place and a size can go on a part with no settings yet', () => {
    for (const empty of ['<image name="bare" extra="true"/>', '<image name="bare" extra="true">\n    </image>']) {
      const entry = ed.project!.entry!;
      const was = entry.src;
      ed.project!.setSource(entry, was.replace(/<\/theme>\s*$/, `  <view name="detailed">\n    ${empty}\n  </view>\n</theme>\n`));
      ed.rev++;
      const src = entry.src;
      ed.setProps('bare', { pos: '0.1 0.2', size: '0.3 0.4', origin: '0.5 0.5' });
      expect([on(A, 'bare', 'pos'), on(A, 'bare', 'size'), on(A, 'bare', 'origin')]).toEqual(['0.1 0.2', '0.3 0.4', '0.5 0.5']);
      ed.undo(true);
      expect(entry.src).toBe(src);
      ed.project!.setSource(entry, was);
      ed.rev++;
    }
  });
});

describe('a part on two game lists', () => {
  it('stays on both through depth and a design, also after opening the theme again', async () => {
    for (const reopened of [false, true]) {
      ed.addElement('text');
      const text = ed.selected!;
      ed.setAlsoOn(text, 'video', true);
      if (reopened) ed.noteOpened();
      const both = () => ['detailed', 'video'].map((v) => shown(A, text, v));
      expect(both()).toEqual([true, true]);
      await ed.setDepth('off');
      expect(both(), 'depth').toEqual([true, true]);
      await ed.applyDesign(design('neon'));
      expect(both(), 'design').toEqual([true, true]);
      while (ed.undoStack.length) ed.undo(true);
    }
  });

  it('suggestions started for every console finish for every console', async () => {
    const was = ed.setMusic;
    const spy = vi.spyOn(ed, 'setMusic').mockImplementation(async function (this: typeof ed, c) {
      const ok = await was.call(ed, c);
      only(A);
      return ok;
    });
    try {
      await ed.useSuggestions({ song: MUSIC[0].id, motion: 'calm' });
      expect([ed.themeMusic()?.preset, ed.motionFeel, ed.consoleOnly]).toEqual([MUSIC[0].id, 'calm', true]);
    } finally {
      spy.mockRestore();
      all();
    }
  });
});
