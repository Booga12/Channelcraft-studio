// Font pairs (#77) and game badges (#76): kept in one design setting that every redraw, a new
// design, RetroBat's menu options and Save as my design keep.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
let online = true;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, string>) => {
    // Fonts "download" into the theme's font folder while online.
    if (cmd === 'download_font') {
      if (!online) throw new Error('offline');
      return `_inc/fonts/${args.fileName}`;
    }
    return null;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { DESIGNS, designAssets } = await import('./theme/designs');
const { BADGE_STYLES, FONT_PAIRS, extrasValue, parseExtras, withExtras } = await import('./theme/designExtras');
const { catalogFont } = await import('./theme/fonts');
const { cleanSavedDesign, savedToDesign } = await import('./theme/designList.svelte');

const design = (id: string) => DESIGNS.find((d) => d.id === id)!;

async function fresh() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.clearHistory();
  return p;
}

/** A part's property on a screen, as the theme has it now. */
const prop = (view: string, name: string, key: string) => (ed.themeRes ?? ed.res)!.views.get(view)?.elements.get(name)?.props.get(key)?.value;
/** The same, as written (a ${variable} stays a variable). */
const raw = (view: string, name: string, key: string) => (ed.themeRes ?? ed.res)!.views.get(view)?.elements.get(name)?.props.get(key)?.raw;

describe('font pairs and game badges', () => {
  it('are ten pairs of free catalog fonts, and three badge styles', () => {
    expect(FONT_PAIRS.map((p) => p.label)).toEqual(['Arcade', 'Neon', 'Racing', 'Space Age', 'Comic', 'Cartoon', 'Royal', 'Billboard', 'Terminal', 'Cute']);
    for (const p of FONT_PAIRS) {
      for (const f of [p.heading, p.body]) {
        // Every font is from Google Fonts' ofl/ folder (SIL Open Font License).
        expect(catalogFont(f)?.url, `${p.id} ${f}`).toMatch(/\/google\/fonts\/main\/ofl\//);
      }
    }
    expect(BADGE_STYLES.map((b) => b.id)).toEqual(['rounded', 'outline', 'pixel']);
  });

  it('are kept as one setting, and anything unknown is dropped', () => {
    expect(extrasValue({ fonts: 'arcade', badges: 'pixel' })).toBe('fonts=arcade badges=pixel');
    expect(parseExtras('fonts=arcade badges=pixel')).toEqual({ fonts: 'arcade', badges: 'pixel' });
    expect(parseExtras('fonts=wingdings badges=glitter')).toEqual({});
    expect(parseExtras(undefined)).toEqual({});
    const d = withExtras(design('cinema'), { fonts: 'arcade', badges: 'rounded' });
    expect([d.titleFont, d.font, d.badges, d.titleScale]).toEqual(['pressstart', 'pixelify', 'rounded', 0.72]);
    // The badge pictures go with the design's art.
    expect(Object.keys(designAssets(d))).toEqual(expect.arrayContaining(['badge-heart.svg', 'badge-players.svg', 'badge-star.svg', 'badge-star-off.svg']));
    expect(withExtras(design('cinema'), {})).toBe(design('cinema'));
    // The theme's choice decides, even "text" for a design saved with badges.
    expect(withExtras({ ...design('cinema'), badges: 'rounded' }, {}).badges).toBeUndefined();
    // Empty stars differ from full ones in every style (ES-DE can't tint them apart).
    for (const b of BADGE_STYLES) {
      const files = designAssets(withExtras(design('cinema'), { badges: b.id }));
      expect(files['badge-star-off.svg'], b.id).not.toBe(files['badge-star.svg']);
    }
  });

  it('swap the fonts on every screen as one undo step, and bring the design’s own back', async () => {
    await fresh();
    const before = prop('detailed', 'ccs_title', 'fontPath');
    const steps = ed.undoStack.length;
    await ed.setFontPair('royal');
    expect(ed.designExtras()).toEqual({ fonts: 'royal' });
    expect(prop('detailed', 'ccs_title', 'fontPath')).toContain(catalogFont('cinzel')!.file);
    expect(prop('detailed', 'md_genre', 'fontPath')).toContain(catalogFont('lora')!.file);
    expect(prop('system', 'ccs_systemname', 'fontPath')).toContain(catalogFont('cinzel')!.file);
    expect(ed.undoStack.length).toBe(steps + 1);
    ed.undo();
    expect(prop('detailed', 'ccs_title', 'fontPath')).toBe(before);
    ed.redo();
    await ed.setFontPair(null);
    expect(ed.designExtras().fonts).toBeUndefined();
    expect(prop('detailed', 'ccs_title', 'fontPath')).toBe(before);
  });

  it('set Arcade’s headings smaller, as it is very wide', async () => {
    await fresh();
    const size = Number(prop('detailed', 'ccs_title', 'fontSize'));
    await ed.setFontPair('arcade');
    expect(Number(prop('detailed', 'ccs_title', 'fontSize'))).toBeCloseTo(size * 0.72, 3);
  });

  it('say so offline instead of losing the fonts', async () => {
    await fresh();
    online = false;
    try {
      await ed.setFontPair('neon');
      expect(ed.designExtras().fonts).toBeUndefined();
    } finally {
      online = true;
    }
  });

  it('put badge pictures in the game details, tinted by the theme, and the text back', async () => {
    await fresh();
    await ed.setBadges('outline');
    expect(ed.designExtras()).toEqual({ badges: 'outline' });
    expect(prop('detailed', 'md_rating', 'filledPath')).toMatch(/badge-star\.svg$/);
    expect(prop('detailed', 'md_rating', 'unfilledPath')).toMatch(/badge-star-off\.svg$/);
    expect(prop('detailed', 'ccs_badge_players', 'path')).toMatch(/badge-players\.svg$/);
    expect(prop('detailed', 'md_lbl_players', 'visible')).toBe('false');
    expect(prop('detailed', 'ccs_badge_favorite', 'visible')).toBe('{game:favorite}');
    expect(raw('detailed', 'ccs_badge_favorite', 'color')).toContain('designAccent');
    expect(prop('detailed', 'ccs_favorite', 'text')).toBe('Favorite');
    await ed.setBadges(null);
    expect(prop('detailed', 'md_rating', 'filledPath')).toBeUndefined();
    expect(prop('detailed', 'ccs_badge_players', 'path')).toBeUndefined();
    expect(prop('detailed', 'ccs_favorite', 'text')).toBe('★ Favorite');
  });

  it('let you turn off the badges a saved design brought, and keep that choice', async () => {
    const p = await fresh();
    void p;
    const saved = { ...design('cinema'), id: 'my-badged', badges: 'rounded' as const };
    DESIGNS.push(saved);
    try {
      await ed.applyDesign(saved, { movingBg: false });
      expect(ed.designExtras().badges).toBe('rounded');
      expect(prop('detailed', 'ccs_badge_players', 'path')).toMatch(/badge-players\.svg$/);
      await ed.setBadges(null);
      expect(ed.designExtras().badges).toBeUndefined();
      expect(prop('detailed', 'ccs_badge_players', 'path')).toBeUndefined();
      // Applying it again (a new layout) doesn't bring them back: the theme chose text.
      await ed.applyDesign(saved, { movingBg: false });
      expect(ed.designExtras().badges).toBeUndefined();
      expect(prop('detailed', 'ccs_badge_players', 'path')).toBeUndefined();
    } finally {
      DESIGNS.splice(DESIGNS.indexOf(saved), 1);
    }
  });

  it('stay through a depth change and a new design', async () => {
    await fresh();
    await ed.setFontPair('comic');
    await ed.setBadges('pixel');
    await ed.setDepth('strong');
    expect(ed.designExtras()).toEqual({ fonts: 'comic', badges: 'pixel' });
    await ed.applyDesign(design('northern-lights'), { movingBg: false });
    expect(ed.designExtras()).toEqual({ fonts: 'comic', badges: 'pixel' });
    expect(prop('detailed', 'ccs_title', 'fontPath')).toContain(catalogFont('bangers')!.file);
    expect(prop('detailed', 'md_rating', 'filledPath')).toMatch(/northern-lights\/badge-star\.svg$/);
  });

  it('are kept by RetroBat’s menu options, with the theme’s depth', async () => {
    await fresh();
    await ed.setFontPair('terminal');
    await ed.setBadges('rounded');
    await ed.setDepth('strong');
    const ok = await ed.applyMenuOptions({ systemViews: [], gameDesigns: ['magazine', 'cinema'], colorSets: [], motion: false });
    expect(ok).toBe(true);
    expect(ed.designExtras()).toEqual({ fonts: 'terminal', badges: 'rounded' });
    expect(ed.depth).toBe('strong');
    const games = ed.project!.files.get([...ed.project!.files.keys()].find((k) => k.includes('games-cinema'))!)!.src;
    expect(games).toContain(catalogFont('vt323')!.file);
    expect(games).toContain('badge-star.svg');
  });

  it('are kept by Save as my design (badges; the fonts are the design’s own then)', async () => {
    await fresh();
    await ed.setFontPair('cute');
    await ed.setBadges('outline');
    const s = ed.lookAsDesign('Mine')!;
    expect(s.badges).toBe('outline');
    expect([s.font, s.titleFont]).toEqual(['quicksand', 'mochiy']);
    const again = savedToDesign(cleanSavedDesign(JSON.parse(JSON.stringify(s)))!);
    expect(again.badges).toBe('outline');
    // Saved with Arcade: its headings stay smaller.
    const arcade = savedToDesign(cleanSavedDesign({ ...JSON.parse(JSON.stringify(s)), id: 'my-arcade', font: 'pixelify', titleFont: 'pressstart' })!);
    expect(arcade.titleScale).toBe(0.72);
  });
});
