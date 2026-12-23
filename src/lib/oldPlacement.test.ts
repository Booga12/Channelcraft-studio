// A theme made before the game lists got easier to read (#83) keeps its placement, however it is
// drawn again, until a layout or design is picked.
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

it('the old placement is drawn exactly as 0.2.23 drew it, for every design, layout and screen', () => {
  // If this fails, themes people already made would change: put the old drawing back.
  const h = createHash('sha256');
  const ctx = { art: './a', font: './f.ttf', titleFont: null, logos: './l', consoles: null, vars: true };
  for (const d of BUILT_IN_DESIGNS) for (const g of GAME_LAYOUTS) for (const v of ['basic', 'detailed', 'video', 'grid', 'gamecarousel']) h.update(JSON.stringify(designElements(d, ctx, v, undefined, g.id, 1)));
  expect(h.digest('hex')).toBe('641c88358421979d786636a8fb8adae80809ff02261e3656eca14f620c65a36a');
});
