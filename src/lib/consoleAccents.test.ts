// An accent for each console (#66): a console's own designAccent and readable text shade, kept
// through a new design, a palette and RetroBat's menu options.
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
const { DESIGNS } = await import('./theme/designs');
const { PALETTES, contrast } = await import('./theme/presets');
const { accentBase, consoleAccents, suggestAccents } = await import('./theme/consoleAccents');

const design = (id: string) => DESIGNS.find((d) => d.id === id)!;
const sys = (name: string) => ed.systems.find((s) => s.name === name)!;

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

/** The accent and its text shade as RetroBat reads them on a console. */
function seenOn(name: string) {
  ed.setSystem(sys(name));
  ed.rev++;
  const v = (n: string) => (ed.themeRes ?? ed.res)!.vars.get(n)?.value.slice(0, 6);
  return { accent: v('designAccent'), text: v('designAccentText') };
}

describe('accent per console', () => {
  it('gives one console its own accent and a readable text shade; the others keep the theme’s', async () => {
    const p = await fresh();
    const theme = seenOn('nes');
    const steps = ed.undoStack.length;
    ed.setConsoleAccent(sys('snes'), '2E86DE');
    expect(ed.undoStack.length).toBe(steps + 1);
    expect(consoleAccents(ed.project!).get(sys('snes').theme)).toBe('2E86DE');
    // Written as RetroBat reads per-console values.
    expect(p.entry!.src).toContain(`<designAccent if="\${system.theme} == '${sys('snes').theme}'">2E86DEFF</designAccent>`);
    const snes = seenOn('snes');
    expect(snes.accent).toBe('2E86DE');
    const b = accentBase(ed.themeRes!)!;
    for (const back of [b.bg, b.bg2]) expect(contrast(snes.text!, back)).toBeGreaterThanOrEqual(3);
    expect(seenOn('nes')).toEqual(theme);
    // Back to the theme's.
    ed.setConsoleAccent(sys('snes'), null);
    expect(seenOn('snes')).toEqual(theme);
    expect(p.entry!.src).not.toContain(`== '${sys('snes').theme}'`);
  });

  it('suggests a readable color for each console in one undo step, and resets them all', async () => {
    await fresh();
    const list = ['nes', 'snes', 'megadrive', 'psx', 'n64', 'gba'].map(sys).filter(Boolean);
    const steps = ed.undoStack.length;
    ed.suggestConsoleAccents(list);
    expect(ed.undoStack.length).toBe(steps + 1);
    const own = consoleAccents(ed.project!);
    expect(own.size).toBe(list.length);
    expect(new Set(own.values()).size).toBe(list.length);
    const b = accentBase(ed.themeRes!)!;
    for (const c of own.values()) expect(contrast(b.selectedText, c)).toBeGreaterThanOrEqual(3);
    expect(ed.consoleAccentRows(true).filter((r) => r.accent).length).toBe(list.length);
    ed.resetConsoleAccents();
    expect(consoleAccents(ed.project!).size).toBe(0);
    // Spread round the wheel: no two the same, even for many consoles.
    expect(new Set(suggestAccents(Array.from({ length: 30 }, (_, i) => `c${i}`), b).values()).size).toBeGreaterThan(20);
  });

  it('flags a faint console accent, and Fix it makes it readable', async () => {
    await fresh();
    const b = accentBase(ed.themeRes!)!;
    // The highlighted game's text colour itself: unreadable under it.
    ed.setConsoleAccent(sys('snes'), b.selectedText);
    expect(ed.consoleAccentRows(true).find((r) => r.system.name === 'snes')!.faint).toBe(true);
    ed.fixConsoleAccent(sys('snes'));
    expect(ed.consoleAccentRows(true).find((r) => r.system.name === 'snes')!.faint).toBe(false);
  });

  it('stay through a new design and a palette, with text shades for the new backgrounds', async () => {
    await fresh();
    ed.setConsoleAccent(sys('snes'), 'E84393');
    await ed.applyDesign(design('minimal'));
    expect(consoleAccents(ed.project!).get(sys('snes').theme)).toBe('E84393');
    let b = accentBase(ed.themeRes!)!;
    let snes = seenOn('snes');
    expect(snes.accent).toBe('E84393');
    for (const back of [b.bg, b.bg2]) expect(contrast(snes.text!, back)).toBeGreaterThanOrEqual(3);
    ed.applyPalette(PALETTES.find((x) => x.id === 'midnight') ?? PALETTES[0]);
    b = accentBase(ed.themeRes!)!;
    snes = seenOn('snes');
    expect(snes.accent).toBe('E84393');
    for (const back of [b.bg, b.bg2]) expect(contrast(snes.text!, back)).toBeGreaterThanOrEqual(3);
  });

  it('give an accent set for "only this console" its readable text shade too', async () => {
    await fresh();
    ed.setSystem(sys('snes'));
    ed.consoleOnly = true;
    try {
      ed.setVar('designAccent', 'F7B731FF');
    } finally {
      ed.consoleOnly = false;
    }
    expect(consoleAccents(ed.project!).get(sys('snes').theme)).toBe('F7B731');
    expect(ed.project!.entry!.src).toContain(`<designAccentText if="\${system.theme} == '${sys('snes').theme}'">`);
  });

  it('take a typed color only when it is one, and change nothing for the color shown already', async () => {
    await fresh();
    const steps = ed.undoStack.length;
    ed.setConsoleAccent(sys('snes'), 'not a color');
    ed.setConsoleAccent(sys('snes'), accentBase(ed.themeRes!)!.accent);
    expect(ed.undoStack.length).toBe(steps);
    ed.setConsoleAccent(sys('snes'), '#2e86de');
    expect(consoleAccents(ed.project!).get(sys('snes').theme)).toBe('2E86DE');
  });

  it('recompute the consoles’ text shades when the theme’s background changes', async () => {
    await fresh();
    ed.setConsoleAccent(sys('snes'), '8854D0');
    ed.setVar('designBackground', 'F4F4F4FF');
    ed.setVar('designBackground2', 'FFFFFFFF');
    const b = accentBase(ed.themeRes!)!;
    const snes = seenOn('snes');
    for (const back of [b.bg, b.bg2]) expect(contrast(snes.text!, back)).toBeGreaterThanOrEqual(3);
  });

  it('give a part colored by the accent, changed for only this console, the text shade too', async () => {
    await fresh();
    ed.view = 'detailed';
    ed.setSystem(sys('snes'));
    ed.rev++;
    // The stars use the text shade since #85; link them to the accent itself.
    ed.setProp('md_rating', 'color', '${designAccent}', { literal: true });
    const part = ed.currentView!.elements.get('md_rating')!;
    expect(part.props.get('color')!.raw).toBe('${designAccent}');
    ed.consoleOnly = true;
    try {
      ed.setProp(part.name, 'color', '0FB9B1FF');
    } finally {
      ed.consoleOnly = false;
    }
    expect(ed.project!.entry!.src).toContain(`<designAccentText if="\${system.theme} == '${sys('snes').theme}'">`);
  });

  it('stay, and win, with RetroBat menu options and a color set', async () => {
    await fresh();
    ed.setConsoleAccent(sys('snes'), 'EB3B5A');
    const ok = await ed.applyMenuOptions({ systemViews: [], gameDesigns: ['magazine'], colorSets: ['d-magazine', 'd-cinema'], motion: false });
    expect(ok).toBe(true);
    // RetroBat reads the colour set after theme.xml: its file has the console's lines too.
    const sets = [...ed.project!.files.values()].filter((f) => /colors-/.test(f.rel));
    expect(sets.length).toBeGreaterThan(0);
    for (const f of sets) expect(f.src, f.rel).toContain(`<designAccent if="\${system.theme} == '${sys('snes').theme}'">EB3B5AFF</designAccent>`);
    expect(seenOn('snes').accent).toBe('EB3B5A');
    // Changing it now changes every copy, each with a shade for its own backgrounds.
    ed.setConsoleAccent(sys('snes'), '3867D6');
    for (const f of sets) expect(f.src, f.rel).toContain('3867D6FF');
    expect(seenOn('snes').accent).toBe('3867D6');
    ed.resetConsoleAccents();
    for (const f of sets) expect(f.src, f.rel).not.toContain(`== '${sys('snes').theme}'`);
  });

  it('stay when RetroBat menu options are made', async () => {
    await fresh();
    ed.setConsoleAccent(sys('snes'), '20BF6B');
    const ok = await ed.applyMenuOptions({ systemViews: [], gameDesigns: ['magazine', 'cinema'], colorSets: [], motion: false });
    expect(ok).toBe(true);
    expect(consoleAccents(ed.project!).get(sys('snes').theme)).toBe('20BF6B');
    expect(ed.project!.entry!.src.split(`<designAccentText if="\${system.theme} == '${sys('snes').theme}'">`).length).toBe(2);
  });
});
