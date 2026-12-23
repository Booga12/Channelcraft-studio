// A theme made before the game lists got easier to read (#83), and the console screens tidier
// (#82), keeps its placement, however it is drawn again, until a layout or design is picked.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, args: Record<string, string>) => (cmd === 'download_font' ? `_inc/fonts/${args.fileName}` : null), convertFileSrc: (p: string) => p }));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { applyChanges } = await import('./theme/edits');
const { resolveTheme } = await import('./theme/resolver');
const { LAYOUTS, appliedGameLayout, appliedRev, designChanges } = await import('./theme/presets');
const { BUILT_IN_DESIGNS } = await import('./theme/designCatalog');
const { designElements, LAYOUT_REV, LIST_VIEWS } = await import('./theme/designs');
const { GAME_LAYOUTS } = await import('./theme/gameLayouts');
const { SYSTEM_LAYOUTS } = await import('./theme/systemLayouts');

const design = BUILT_IN_DESIGNS.find((d) => d.id === 'cinema')!;
const PLACE = ['pos', 'size', 'maxSize', 'origin', 'fontSize', 'visible'];
/** Where everything is on the list screens, and how big its text is. */
// (Badges hide the "Players" label: an icon takes its place.)
const placement = () => LIST_VIEWS.map((v) => [...ed.themeRes!.views.get(v)!.elements.values()].filter((e) => (e.name.startsWith('md_') && e.name !== 'md_lbl_players') || ['gamelist', 'logo', 'logoText', 'ccs_title', 'ccs_boxart', 'ccs_listpanel'].includes(e.name)).map((e) => [e.name, ...PLACE.map((k) => e.props.get(k)?.value)].join(' ')).sort());

/** A design theme as 0.2.23 wrote it: the old placement, and no note of which it is. */
async function old() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.consoleOnly = false;
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: design.id, artFrom: null });
  const f = p.entry!;
  applyChanges(p, [{ file: f, patch: { start: 0, end: f.src.length, text: f.src.replaceAll(/ \[rev:\d+\]/g, '') } }]);
  const ctx = { vars: true, art: `./_inc/ccs/${design.id}`, font: `./${await ed.ensureFont(design.font)}`, titleFont: design.titleFont ? `./${await ed.ensureFont(design.titleFont)}` : null, logos: null, consoles: null };
  applyChanges(p, designChanges(p, resolveTheme(p, ed.env), design, ctx, LIST_VIEWS, true, undefined, { keepPlacement: true }));
  ed.rev++;
  ed.clearHistory();
  return p;
}

describe('a theme made before #83', () => {
  let p: Awaited<ReturnType<typeof old>>;
  let before: ReturnType<typeof placement>;
  beforeEach(async () => {
    p = await old();
    before = placement();
    ed.view = 'detailed';
  });

  it('is recognised, and is not placed like a new one', async () => {
    expect(appliedRev(p, 'detailed')).toBe(1);
    expect(p.entry!.src).not.toContain('[rev:');
    expect(ed.themeRes!.views.get('detailed')!.elements.get('logo')!.props.get('pos')!.value).toBe('0.97 0.09');
  });

  const REDRAWS: [string, () => Promise<unknown> | unknown][] = [
    ['another depth', () => ed.setDepth(ed.depth === 'off' ? 'strong' : 'off')],
    ['a screen effect', () => ed.setScreenFx('scanlines' as never)],
    ['game badges', () => ed.setBadges('outline')],
    ['a moving background', () => ed.redesignAll('moving background', { movingBg: './_inc/ccs/moving/x.webm' }, [])],
    ['console logos', () => ed.redesignAll('logos', { madeLogos: './_inc/ccs/logos/x' }, [])],
    ['another motion feel', () => ed.setMotionFeel('calm')],
  ];
  for (const [what, run] of REDRAWS) {
    it(`stays where it is with ${what}`, async () => {
      const src = p.entry!.src;
      await run();
      expect(p.entry!.src, 'something was drawn again').not.toBe(src);
      expect(placement()).toEqual(before);
      expect(appliedRev(p, 'detailed')).toBe(1);
    });
  }

  it('keeps its placement with another font pair (only the text sizes a font needs change)', async () => {
    await ed.setFontPair('royal');
    const now = placement();
    const spots = (s: typeof before) => s.map((v) => v.filter((l) => /^(gamelist|ccs_boxart|ccs_listpanel|md_image|md_description) /.test(l)));
    expect(spots(now)).toEqual(spots(before));
    expect(appliedRev(p, 'detailed')).toBe(1);
  });

  it('gets the new placement on the screens a layout is picked for, and keeps it from then on', async () => {
    await ed.applyLayout(LAYOUTS.find((l) => l.id === 'videofocus')!, ['detailed']);
    expect(appliedGameLayout(p, 'detailed')).toBe('videofocus');
    expect([appliedRev(p, 'detailed'), appliedRev(p, 'video')]).toEqual([LAYOUT_REV.game, 1]);
    expect(placement()[1]).not.toEqual(before[1]);
    expect(placement()[2]).toEqual(before[2]);
    const now = placement();
    await ed.setDepth(ed.depth === 'off' ? 'strong' : 'off');
    expect(placement()).toEqual(now);
    // Ctrl+Z goes back to the old one.
    ed.undo();
    ed.undo();
    expect(placement()).toEqual(before);
  });

  it('gets it with Reset this screen too', async () => {
    await ed.resetScreen('detailed');
    expect(appliedRev(p, 'detailed')).toBe(LAYOUT_REV.game);
    expect(appliedRev(p, 'video')).toBe(1);
  });

  it('keeps its placement when RetroBat menu options are made', async () => {
    const at = (n: string) => ed.themeRes!.views.get('detailed')!.elements.get(n)?.props.get('pos')?.value;
    const was = ['logo', 'gamelist', 'ccs_title', 'md_genre'].map(at);
    expect(await ed.applyMenuOptions({ systemViews: [], gameDesigns: ['cinema', 'magazine'], colorSets: [], motion: false })).toBe(true);
    expect(['logo', 'gamelist', 'ccs_title', 'md_genre'].map(at)).toEqual(was);
  });
});

it('the covers grid and row of covers of a theme made before #83 stay too, and a design picked again gives the new ones', async () => {
  const p = await old();
  const strip = () => applyChanges(p, [{ file: p.entry!, patch: { start: 0, end: p.entry!.src.length, text: p.entry!.src.replaceAll(/ \[rev:\d+\]/g, '') } }]);
  strip();
  const ctx = { vars: true, art: `./_inc/ccs/${design.id}`, font: null, titleFont: null, logos: null, consoles: null };
  applyChanges(p, designChanges(p, resolveTheme(p, ed.env), design, ctx, ['grid', 'gamecarousel'], true, undefined, { keepPlacement: true }));
  ed.rev++;
  const at = () => ['grid', 'gamecarousel'].map((v) => [...ed.themeRes!.views.get(v)!.elements.values()].filter((e) => /^(gamegrid|gamecarousel|ccs_title|md_|ccs_infopanel$)/.test(e.name) && e.name !== 'md_lbl_players').map((e) => [e.name, ...PLACE.map((k) => e.props.get(k)?.value), e.props.get('logoSize')?.value].join(' ')));
  const was = at();
  expect(was[1].find((l) => l.startsWith('gamecarousel '))).toContain('0.12 0.24');
  await ed.setDepth(ed.depth === 'off' ? 'strong' : 'off');
  await ed.setBadges('outline');
  expect(at()).toEqual(was);
  expect([appliedRev(p, 'grid'), appliedRev(p, 'gamecarousel')]).toEqual([1, 1]);
  await ed.applyDesign(design, { carry: 'none', keepAs: null, movingBg: false });
  expect([appliedRev(p, 'grid'), appliedRev(p, 'gamecarousel')]).toEqual([LAYOUT_REV.game, LAYOUT_REV.game]);
  expect(at()[1].find((l) => l.startsWith('gamecarousel '))).toContain('0.12 0.61');
});

it('the old placement is drawn exactly as 0.2.23 drew it, for every design, layout and screen', () => {
  // If this fails, themes people already made would change: put the old drawing back.
  const h = createHash('sha256');
  const ctx = { art: './a', font: './f.ttf', titleFont: null, logos: './l', consoles: null, vars: true };
  for (const d of BUILT_IN_DESIGNS) for (const g of GAME_LAYOUTS) for (const v of ['basic', 'detailed', 'video', 'grid', 'gamecarousel']) h.update(JSON.stringify(designElements(d, ctx, v, undefined, g.id, 1)));
  expect(h.digest('hex')).toBe('641c88358421979d786636a8fb8adae80809ff02261e3656eca14f620c65a36a');
});

describe('a console screen made before #82', () => {
  const PARTS = ['systemcarousel', 'imagegrid', 'logoText', 'ccs_band', 'ccs_systemname', 'ccs_systemmaker', 'ccs_systemcount', 'ccs_console'];
  const KEYS = [...PLACE, 'logoSize', 'maxLogoCount', 'logoRotation', 'autoLayout', 'lineSpacing'];
  const consoles = () => PARTS.map((n) => [n, ...KEYS.map((k) => ed.themeRes!.views.get('system')!.elements.get(n)?.props.get(k)?.value)].join(' '));
  let p: Awaited<ReturnType<typeof old>>;

  /** The console screen as 0.2.23 wrote it, with one of the layouts that changed. */
  async function oldConsole(layout: string) {
    p = await old();
    const mark = (from: string) => p.entry!.src.replace(/(ChannelCraft layout preset \(system\)[^\n]*?) \[layout:[\w-]+\]/, `$1 [layout:${from}]`);
    applyChanges(p, [{ file: p.entry!, patch: { start: 0, end: p.entry!.src.length, text: mark(layout) } }]);
    const ctx = { vars: true, art: `./_inc/ccs/${design.id}`, font: `./${await ed.ensureFont(design.font)}`, titleFont: design.titleFont ? `./${await ed.ensureFont(design.titleFont)}` : null, logos: null, consoles: null };
    applyChanges(p, designChanges(p, resolveTheme(p, ed.env), design, ctx, ['system'], true, layout, { keepPlacement: true }));
    ed.rev++;
    ed.clearHistory();
    ed.view = 'system';
  }

  for (const layout of ['orbit', 'grid-wall']) {
    it(`${layout} stays as it was through every redraw, and moves when it is picked again`, async () => {
      await oldConsole(layout);
      const before = consoles();
      expect(appliedRev(p, 'system')).toBe(1);
      for (const run of [() => ed.setBadges('outline'), () => ed.setScreenFx('scanlines' as never), () => ed.redesignAll('logos', { madeLogos: './_inc/ccs/logos/x' }, []), () => ed.setMotionFeel('calm')]) {
        const src = p.entry!.src;
        await run();
        expect(p.entry!.src, 'something was drawn again').not.toBe(src);
        expect(consoles()).toEqual(before);
        expect(appliedRev(p, 'system')).toBe(1);
      }
      await ed.applyLayout(LAYOUTS.find((l) => l.id === layout)!, ['system'], design);
      expect(appliedRev(p, 'system')).toBe(LAYOUT_REV.system);
      expect(consoles()).not.toEqual(before);
      // The game lists weren't touched.
      expect(appliedRev(p, 'detailed')).toBe(1);
      // Another layout shows the picture again, wherever Grid wall left it out.
      await ed.applyLayout(LAYOUTS.find((l) => l.id === 'shelf')!, ['system'], design);
      expect(ed.themeRes!.views.get('system')!.elements.get('ccs_console')!.props.get('visible')?.value).not.toBe('false');
    });
  }

  describe('Grid wall’s picture, which the layout leaves out', () => {
    const pic = () => ed.themeRes!.views.get('system')!.elements.get('ccs_console')!;
    const shown = () => pic().props.get('visible')?.value !== 'false';
    /** The picture's own lines in ChannelCraft's block. */
const lines = () => {
      const { file, node } = pic().defs.at(-1)!;
      return file.src.slice(node.start, node.end);
    };
    const pick = (id: string) => ed.applyLayout(LAYOUTS.find((l) => l.id === id)!, ['system'], design);
    beforeEach(async () => {
      p = await old();
      ed.view = 'system';
      await ed.applyLayout(LAYOUTS.find((l) => l.id === 'grid-wall')!, ['system'], design);
    });

    it('stays when you show it, with all its pictures to choose from', async () => {
      const paths = () => (lines().match(/<path>/g) ?? []).length;
      const all = paths();
      expect(all).toBeGreaterThan(1);
      expect(shown()).toBe(false);
      ed.setProp('ccs_console', 'visible', 'true', { literal: true });
      for (const run of [() => ed.setBadges('outline'), () => ed.setDepth('strong'), () => pick('grid-wall')]) {
        await run();
        expect(shown()).toBe(true);
        expect(paths()).toBe(all);
      }
      // Where you put it stays too.
      ed.setProp('ccs_console', 'pos', '0.5 0.5', { literal: true });
      await ed.setDepth('subtle');
      expect(pic().props.get('pos')!.value).toBe('0.5 0.5');
    });

    it('keeps what you set for one console, a file with & in its name, and its movement', async () => {
      ed.setProp('ccs_console', 'visible', 'true', { literal: true });
      const { file, node } = pic().defs.at(-1)!;
      const src = file.src;
      const extra = '<pos if="${system.theme} == \'nes\'">0.2 0.3</pos>';
      const text = src.slice(0, node.start) + src.slice(node.start, node.end).replace('</pos>', `</pos>${extra}`).replace(/(\s*<path>[^<]*<\/path>)+/, '<path>./Tom &amp; Jerry.png</path>') + src.slice(node.end);
      applyChanges(p, [{ file, patch: { start: 0, end: src.length, text } }]);
      ed.rev++;
      const shared = lines().match(/<pos>[^<]*<\/pos>/g);
      for (const run of [() => ed.setDepth('strong'), () => ed.setDepth('subtle')]) {
        await run();
        expect(lines().match(/<pos>[^<]*<\/pos>/g)).toEqual(shared);
        expect(lines().split(extra).length, 'its own line once').toBe(2);
        expect(lines().replace(/<shader>[\s\S]*<\/shader>/, '').match(/<path>[^<]*<\/path>/g)).toEqual(['<path>./Tom &amp; Jerry.png</path>']);
        expect(lines()).not.toContain('NaN');
      }
    });

    it('comes back with the next layout, moving as the design has it', async () => {
      // As in a new theme that starts on Grid wall.
      await ed.applyDesign(design, { systemLayout: 'grid-wall', carry: 'none', keepAs: null });
      expect(shown()).toBe(false);
      await pick('dock');
      expect(shown()).toBe(true);
      expect(lines()).toContain('<storyboard');
    });

    it('comes back in a theme whose design this PC doesn’t have', async () => {
      const src = p.entry!.src;
      applyChanges(p, [{ file: p.entry!, patch: { start: 0, end: src.length, text: src.replaceAll(`[design-${design.id}]`, '[design-my-gone]') } }]);
      ed.rev++;
      expect(shown()).toBe(false);
      await pick('dock');
      expect(shown()).toBe(true);
    });
  });

  it('is drawn exactly as 0.2.23 drew it, for every design, layout and depth', () => {
    // If this fails, themes people already made would change: put the old numbers back.
    const h = createHash('sha256');
    const c = { art: './a', font: './f.ttf', titleFont: null, logos: './l', consoles: null, vars: true };
    for (const depth of ['off', 'subtle', 'strong'] as const) for (const d of BUILT_IN_DESIGNS) for (const l of SYSTEM_LAYOUTS) h.update(JSON.stringify(designElements(d, { ...c, depth }, 'system', l.id, undefined, 1)));
    expect(h.digest('hex')).toBe('4e401164d04f88cbe3113cf5e86e9626cb1027e081cd17d8bd3fb00a1590c037');
  });
});
