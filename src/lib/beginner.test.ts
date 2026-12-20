// Help for beginners: a readability check with a fix, resetting one screen, and Surprise me.
import { describe, expect, it, vi } from 'vitest';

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
const { appliedDesign, appliedGameLayout, contrast, PALETTES } = await import('./theme/presets');
const { readableWarnings } = await import('./theme/readability');
const { DESIGNS } = await import('./theme/designs');

async function fresh(design = 'magazine') {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.consoleOnly = false;
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design, artFrom: null });
  ed.clearHistory();
  return p;
}

/** The theme as made before #85: folder names and stars in the accent itself. */
function older() {
  const f = ed.project!.entry!;
  const src = f.src.replace(/<(secondaryColor|color)>\$\{designAccentText\}</g, '<$1>${designAccent}<');
  expect(src).not.toBe(f.src);
  ed.project!.setSource(f, src);
  ed.rev++;
}

describe('readability', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast('000000', 'FFFFFF')).toBeCloseTo(21, 0);
    expect(contrast('777777', '777777')).toBe(1);
  });

  it('every design is readable as it comes', () => {
    for (const d of DESIGNS) expect(readableWarnings(d.palette, { design: true }).filter((w) => w.fix === 'text'), d.id).toEqual([]);
  });

  it('flags pale text on a pale background and fixes it in one step', async () => {
    await fresh();
    ed.setVar('designText', 'EEEEEEFF');
    const steps = ed.undoStack.length;
    expect(ed.readable!.warnings.map((w) => w.fix)).toContain('text');
    ed.fixReadable('text');
    expect(ed.readable!.warnings.map((w) => w.fix)).not.toContain('text');
    expect(ed.undoStack.length).toBe(steps + 1);
    // Nudged just far enough, not all the way to black.
    const now = ed.res!.vars.get('designText')!.value;
    expect(now).toMatch(/^[0-9A-F]{6}FF$/);
    expect(now).not.toBe('111111FF');
    expect(ed.toast?.text).toBe('Nudged Text so it reads well. Ctrl+Z to undo.');
    ed.undo(true);
    expect(ed.res!.vars.get('designText')!.value).toBe('EEEEEEFF');
  });

  it('nudges the accent in a theme not made from a design, keeping the background (#62)', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    ed.project = p;
    ed.screenFile = 'theme.xml';
    ed.view = 'system';
    ed.consoleOnly = false;
    ed.clearHistory();
    ed.rev++;
    expect(ed.readable!.design).toBe(false);
    const bg = ed.res!.vars.get('bgColor')!.value;
    ed.setVar('accentColor', '26304AFF');
    const steps = ed.undoStack.length;
    expect(ed.readable!.warnings.map((w) => w.fix)).toContain('accent');
    ed.fixReadable('accent');
    expect(ed.readable!.warnings.map((w) => w.fix)).not.toContain('accent');
    expect(ed.res!.vars.get('accentColor')!.value).not.toBe('26304AFF');
    expect(ed.res!.vars.get('bgColor')!.value).toBe(bg);
    expect(ed.undoStack.length).toBe(steps + 1);
    expect(ed.toast?.text).toBe('Nudged Accent so folder names and stars read well; the highlight bar changes too. Ctrl+Z to undo.');
    ed.undo(true);
    expect(ed.res!.vars.get('accentColor')!.value).toBe('26304AFF');
  });

  it("doesn't change shared colors while editing one game", async () => {
    await fresh();
    ed.setVar('designText', 'EEEEEEFF');
    const steps = ed.undoStack.length;
    const spy = vi.spyOn(Object.getPrototypeOf(ed), 'gameEditing', 'get').mockReturnValue(true);
    try {
      ed.fixReadable('text');
    } finally {
      spy.mockRestore();
    }
    expect(ed.undoStack.length).toBe(steps);
    expect(ed.res!.vars.get('designText')!.value).toBe('EEEEEEFF');
    expect(ed.toast?.kind).toBe('error');
  });

  it("changes the console's own color while changing colors for one console", async () => {
    await fresh();
    ed.consoleOnly = true;
    try {
      ed.setVar('designText', 'EEEEEEFF');
      expect(ed.readable!.warnings.map((w) => w.fix)).toContain('text');
      ed.fixReadable('text');
      expect(ed.readable!.warnings.map((w) => w.fix)).not.toContain('text');
      ed.consoleOnly = false;
      ed.rev++;
      // The shared color is as it was.
      expect(ed.readable!.warnings.map((w) => w.fix)).not.toContain('text');
    } finally {
      ed.consoleOnly = false;
    }
  });
});

describe('readability in a theme made with New theme (#62)', () => {
  const pal = (id: string) => PALETTES.find((x) => x.id === id)!;
  const fixes = () => ed.readable!.warnings.map((w) => w.fix);
  const v = (n: string) => ed.res!.vars.get(n)!.value;

  it('warns when a palette makes folder names and stars faint, and fixes every copy of the accent in one step', async () => {
    // New theme writes the starter theme (textColor...) and the design's colors (designAccent...);
    // the game list and stars are then drawn with the design's (its accent, before #85).
    await fresh('cinema');
    older();
    expect(v('designAccent')).toBeTruthy();
    expect(v('accentColor')).toBeTruthy();
    ed.applyPalette(pal('bubblegum'));
    const w = ed.readable!.warnings.find((x) => x.fix === 'accent')!;
    expect(w.message).toBe('Folder names and stars are hard to read on the background (2.7:1; 3 or more reads well).');
    // The palette set both names alike, so the fix keeps them alike.
    expect(w.fixes.map((f) => f.name).sort()).toEqual(['accentColor', 'designAccent']);
    // Check theme lists it once, with the same fix.
    const rows = ed.healthAll.filter((i) => i.key.startsWith('readable|'));
    expect(rows.map((i) => i.key)).toEqual(['readable|accent']);
    // ...and the design's small accent text and glow, worked out from the accent, follow it.
    expect(w.follow.map((f) => f.name).sort()).toEqual(['designAccentText', 'designGlow']);
    expect(rows[0].fix!.changes).toHaveLength(4);

    const steps = ed.undoStack.length;
    const bg = v('designBackground');
    const accentText = v('designAccentText');
    ed.fixReadable('accent');
    expect(ed.undoStack.length).toBe(steps + 1);
    expect(fixes()).not.toContain('accent');
    expect(ed.healthAll.some((i) => i.key.startsWith('readable|'))).toBe(false);
    expect(v('designAccent')).not.toBe('FF3D9AFF');
    expect(v('accentColor')).toBe(v('designAccent'));
    expect(v('designBackground')).toBe(bg);
    expect(v('designGlow').slice(0, 6)).toBe(v('designAccent').slice(0, 6));
    expect(v('designAccentText')).not.toBe(accentText);
    ed.undo(true);
    expect(v('designAccentText')).toBe(accentText);
    expect(v('designAccent')).toBe('FF3D9AFF');
    expect(v('accentColor')).toBe('FF3D9AFF');
  });

  it('warns for the palettes with a faint accent only', async () => {
    await fresh('cinema');
    older();
    for (const [id, faint] of [['bubblegum', true], ['pocket', true], ['sand', false], ['peach', false], ['midnight', false]] as const) {
      ed.applyPalette(pal(id));
      expect(fixes().includes('accent'), id).toBe(faint);
      expect(ed.healthAll.some((i) => i.key === 'readable|accent'), id).toBe(faint);
    }
  });

  it('has no faint folder names or stars with any palette, drawn in the accent’s text shade (#85)', async () => {
    await fresh('cinema');
    for (const p of PALETTES) {
      ed.applyPalette(p);
      expect(fixes(), p.id).not.toContain('accent');
      expect(ed.healthAll.some((i) => i.key === 'readable|accent'), p.id).toBe(false);
    }
  });

  it('still warns when that shade is set to something faint by hand, and fixes only it (#85)', async () => {
    await fresh('minimal');
    const accent = v('designAccent');
    ed.setVar('designAccentText', 'F0D8D0FF');
    const w = ed.readable!.warnings.find((x) => x.fix === 'accent')!;
    expect(w.fixes.map((f) => f.name)).toEqual(['designAccentText']);
    expect(w.barToo).toBe(false);
    ed.fixReadable('accent');
    expect(fixes()).not.toContain('accent');
    expect(v('designAccent')).toBe(accent);
  });

  it('checks New theme’s own colors when no design was picked', async () => {
    await fresh('none');
    expect(ed.readable!.design).toBe(false);
    ed.applyPalette(pal('bubblegum'));
    expect(ed.readable!.warnings.find((w) => w.fix === 'accent')!.fixes.map((f) => f.name)).toEqual(['accentColor']);
    ed.fixReadable('accent');
    expect(fixes()).not.toContain('accent');
  });
});

describe('reset this screen to the design', () => {
  it('drops what you added on that screen only, keeping its layout', async () => {
    const p = await fresh();
    ed.view = 'detailed';
    await ed.applyLayout((await import('./theme/presets')).LAYOUTS.find((l) => l.id === 'terminal')!, ['detailed']);
    ed.addElement('text');
    const mine = ed.selected!;
    ed.view = 'basic';
    ed.addElement('text');
    const other = ed.selected!;
    await ed.resetScreen('detailed');
    expect(ed.themeRes!.views.get('detailed')!.elements.has(mine)).toBe(false);
    expect(appliedGameLayout(p, 'detailed')).toBe('terminal');
    expect(ed.themeRes!.views.get('basic')!.elements.has(other)).toBe(true);
  });
});

describe('screen effects', () => {
  it('put one of RetroBat’s shaders over every screen, kept through layout changes, and None takes it off', async () => {
    const p = await fresh();
    await ed.setScreenFx('crt');
    expect(ed.screenFx).toBe('crt');
    for (const v of ['system', 'detailed', 'video']) expect(ed.themeRes!.views.get(v)!.elements.get('ccs_screenfx')?.props.get('path')?.value, v).toBe(':/shaders/crt.glsl');
    ed.view = 'detailed';
    await ed.applyLayout((await import('./theme/presets')).LAYOUTS.find((l) => l.id === 'hero')!, ['detailed']);
    expect(ed.themeRes!.views.get('detailed')!.elements.has('ccs_screenfx')).toBe(true);
    await ed.setScreenFx('none');
    expect(ed.themeRes!.views.get('system')!.elements.has('ccs_screenfx')).toBe(false);
    void p;
  });
});

describe('surprise me', () => {
  it('applies a design with layouts, as one undo step', async () => {
    const p = await fresh();
    const before = p.entry!.src;
    await ed.surprise();
    expect(appliedDesign(p, 'system')).toBeTruthy();
    expect(appliedGameLayout(p, 'detailed')).toBeTruthy();
    ed.undo();
    expect(p.entry!.src).toBe(before);
  });
});
