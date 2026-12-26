// Console backgrounds drawn by the app (#80): one faint picture per console on the console screen,
// never where your own picture shows, at a strength text stays readable over, undone exactly, and
// kept by a new design and RetroBat's menu options.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const written: string[] = [];
const removed: [string, string | null][] = [];
vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'download_font') return `_inc/fonts/${args.fileName}`;
    if (cmd === 'write_binary') written.push(args.path.replace(/\\/g, '/'));
    if (cmd.startsWith('remove_unused_')) {
      removed.push([cmd, args.keep]);
      return ['bigname-000000'];
    }
    return null;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { accentForText, DESIGNS, designVars } = await import('./theme/designs');
const { PALETTES, contrast, mix, paletteDesignVars } = await import('./theme/presets');
const { BG_STYLES, BGS_DIR, BGS_NAME, BGS_VAR, bgFolder, drawBackground, fewerSteps, firstLetter, parseBgs } = await import('./theme/bgMaker');
const { STRENGTH_VAR, WASH_MIN, WASH_MAX, WASH_FAINT, washStrength } = await import('./theme/consoleBgs');

const { toEsde } = await import('./theme/esde');

const sys = (name: string) => ed.systems.find((s) => s.name === name)!;
const design = (id: string) => DESIGNS.find((d) => d.id === id)!;
const res = () => (ed.themeRes ?? ed.res)!;
const part = () => res().views.get('system')!.elements.get(BGS_NAME);
const src = () => [...ed.project!.files.values()].map((f) => f.src).join('\n');

async function fresh(id = 'magazine') {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.consoleOnly = false;
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: id, artFrom: null });
  ed.clearHistory();
  return p;
}

/** A full-screen picture of your own on the console screen, as Add puts it there. */
function addOwn(path: string, z = '0') {
  ed.view = 'system';
  ed.addElement('image');
  const name = ed.selected!;
  ed.setProps(name, { pos: '0 0', origin: '0 0', size: '1 1', path, zIndex: z });
  return name;
}

type Patched = { logoFont?: unknown; drawBgPng?: unknown };
beforeEach(() => {
  written.length = 0;
  (ed as unknown as Patched).logoFont = async () => "'test-font'";
  (ed as unknown as Patched).drawBgPng = async () => 'iVBORw0KGgo=';
});
afterEach(() => {
  delete (ed as unknown as Patched).logoFont;
  delete (ed as unknown as Patched).drawBgPng;
});

describe('drawing console backgrounds', () => {
  it('names a folder by style and consoles, and reads it back', () => {
    expect(bgFolder('pattern', ['snes', 'nes'])).toBe(bgFolder('pattern', ['nes', 'snes']));
    expect(parseBgs(`bigletter/${bgFolder('bigletter', ['nes'])}`)).toMatchObject({ style: 'bigletter' });
    expect(parseBgs('none')).toBeNull();
    expect(parseBgs('bigname/../logos')).toBeNull();
  });

  it('keeps the pictures white, in few enough steps to stay small', () => {
    const px = new Uint8ClampedArray([254, 255, 253, 9, 10, 20, 30, 128, 255, 255, 255, 255, 0, 0, 0, 0]);
    fewerSteps(px);
    expect([...px]).toEqual([255, 255, 255, 17, 255, 255, 255, 136, 255, 255, 255, 255, 255, 255, 255, 0]);
  });

  it('starts Big letter on a letter or number, whatever the name begins with', () => {
    expect(firstLetter('Space Console')).toBe('S');
    expect(firstLetter('  (3do) Player')).toBe('3');
    expect(firstLetter('élite')).toBe('É');
    expect(firstLetter('---')).toBe('-');
    expect(firstLetter('')).toBe('?');
  });

  it('draws every style, for short, long and empty names, inside a sensible size', () => {
    for (const s of BG_STYLES) for (const name of ['X', 'Space Console', 'Super Entertainment Console Deluxe System - Second Edition', '']) {
      const drawn: string[] = [];
      const sizes: number[] = [];
      const c: Record<string, unknown> = { font: '', globalAlpha: 1 };
      for (const m of ['clearRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'closePath', 'fill', 'fillRect', 'stroke', 'save', 'restore', 'translate', 'rotate']) c[m] = () => {};
      c.measureText = (t: string) => ({ width: t.length * parseInt(c.font as string) * 0.55, actualBoundingBoxAscent: parseInt(c.font as string) * 0.7, actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0 });
      c.fillText = (t: string) => {
        drawn.push(t);
        sizes.push(parseInt(c.font as string));
      };
      drawBackground(c as never, name, s.id, 'x');
      expect(drawn.length, `${s.id} "${name}"`).toBeGreaterThan(0);
      // Never hundreds of thousands of names for a very short one.
      expect(drawn.length).toBeLessThan(2500);
      expect(Math.min(...sizes)).toBeGreaterThan(20);
    }
  });
});

describe('how strongly they show', () => {
  it('keeps text readable in every design and palette, at 4 to 12% in nearly all', () => {
    const sets = [...DESIGNS.map((d) => ({ id: d.id, v: designVars(d.palette) as Record<string, string> })), ...PALETTES.map((p) => ({ id: `palette ${p.id}`, v: paletteDesignVars(p) as Record<string, string> }))];
    const darker: string[] = [];
    const faint: string[] = [];
    const all: number[] = [];
    for (const { id, v } of sets) {
      const c = { bg: v.designBackground.slice(0, 6), bg2: v.designBackground2.slice(0, 6), panel: v.designPanel };
      const accent = v.designAccent.slice(0, 6);
      const small = accentForText(accent, c.bg, c.bg2, c.panel, WASH_MIN);
      if (small !== v.designAccentText.slice(0, 6)) darker.push(id);
      const s = washStrength(c, [{ accent, texts: [v.designText, v.designDimText, small] }]);
      if (s < WASH_MIN) faint.push(`${id} ${s}`);
      all.push(s);
      expect(s, id).toBeGreaterThanOrEqual(WASH_FAINT);
      expect(s, id).toBeLessThanOrEqual(WASH_MAX);
      for (const bg of [c.bg, c.bg2]) {
        expect(contrast(small, mix(bg, accent, s)), `${id}: accent text`).toBeGreaterThanOrEqual(3);
        for (const t of ['designText', 'designDimText']) if (s > WASH_FAINT && contrast(v[t].slice(0, 6), bg) >= 3) expect(contrast(v[t].slice(0, 6), mix(bg, accent, s)), `${id}: ${t}`).toBeGreaterThanOrEqual(3);
      }
    }
    // Fainter than 4% is the exception.
    expect(faint.length, faint.join(', ')).toBeLessThan(sets.length / 10);
    if (process.env.CCS_SHOW) console.info(`${sets.length} sets; at 12%: ${all.filter((s) => s === WASH_MAX).length}; under 4%: ${faint.join(', ') || 'none'}; accent text darker or lighter on ${darker.length}: ${darker.join(', ')}`);
  });
});

describe('console backgrounds', () => {
  it('are made for the consoles asked for, as one undo step that goes back exactly', async () => {
    await fresh();
    const before = src();
    await ed.makeBgs('bigname', [sys('snes'), sys('megadrive')]);
    expect(ed.undoStack.length).toBe(1);
    const made = ed.madeBgs()!;
    expect([...made.themes].sort()).toEqual([sys('megadrive').theme, sys('snes').theme].sort());
    expect(written.filter((w) => w.includes(`${BGS_DIR}/${made.folder}/`)).length).toBe(2);
    expect(part()!.props.get('path')!.raw).toBe(`./${BGS_DIR}/${made.folder}/\${system.theme}.png`);
    expect(part()!.props.get('color')!.raw).toBe('${designAccent}');
    expect(Number(part()!.props.get('opacity')!.value)).toBeGreaterThanOrEqual(WASH_MIN);
    // Above the moving background (0.5), under your own picture palette's background (0.6).
    expect(Number(part()!.props.get('zIndex')!.value)).toBe(0.55);
    // Only the console screen has it.
    expect(res().views.get('detailed')!.elements.has(BGS_NAME)).toBe(false);
    const after = src();
    ed.undo();
    expect(src()).toBe(before);
    ed.redo();
    expect(src()).toBe(after);
  });

  it('can be taken off again, leaving nothing behind but the setting', async () => {
    await fresh();
    await ed.makeBgs('banner', [sys('snes')]);
    await ed.makeBgs('pattern', [sys('nes')]);
    expect(ed.madeBgs()!.style).toBe('pattern');
    expect(ed.madeBgs()!.themes.size).toBe(2);
    await ed.removeMadeBgs();
    expect(ed.madeBgs()).toBeNull();
    expect(part()).toBeUndefined();
    expect(src()).not.toContain(STRENGTH_VAR);
    expect(res().vars.get(BGS_VAR)?.value).toBe('none');
  });

  it('are never made where your own picture shows, and give way to one added later', async () => {
    const p = await fresh();
    p.setAssets([...p.assets, { rel: '_inc/mine/snes.png', kind: 'image', size: 0 }, { rel: '_inc/mine.png', kind: 'image', size: 0 }]);
    const perConsole = addOwn('./_inc/mine/${system.theme}.png', '0.6');
    expect(ed.bgRows(true).find((r) => r.system.name === 'snes')!.own).toBe(true);
    expect(ed.bgRows(true).find((r) => r.system.name === 'nes')!.own).toBe(false);
    await ed.makeBgs('bigname', [sys('snes'), sys('nes')]);
    expect([...ed.madeBgs()!.themes]).toEqual([sys('nes').theme]);
    // One console gets a picture of its own later: only its made one is hidden.
    p.setAssets([...p.assets, { rel: `_inc/mine/${sys('nes').theme}.png`, kind: 'image', size: 0 }]);
    ed.setProp(perConsole, 'zIndex', '0.7');
    expect(src()).toMatch(new RegExp(`<${STRENGTH_VAR} if="[^"]*'${sys('nes').theme}'[^"]*">0</${STRENGTH_VAR}>`));
    expect(Number(res().varHistory.get(STRENGTH_VAR)![0].value)).toBeGreaterThan(0);
    // A picture on every console: all are hidden, and there's nothing to make.
    const all = addOwn('./_inc/mine.png');
    expect(ed.ownBackgrounds(['snes', 'nes'])).toBe('all');
    expect(ed.bgStrength()).toBe(0);
    const steps = ed.undoStack.length;
    await ed.makeBgs('bigname', [sys('snes')]);
    expect(ed.undoStack.length).toBe(steps);
    // Taken away again: they show again.
    ed.setProp(all, 'visible', 'false', { literal: true });
    expect(Number(res().varHistory.get(STRENGTH_VAR)![0].value)).toBeGreaterThan(0);
  });

  it('do not count an empty Background picture as yours', async () => {
    await fresh();
    addOwn('');
    expect(ed.bgRows(true).some((r) => r.own)).toBe(false);
  });

  it('follow a new palette without redrawing, in the same undo step', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    const key = ed.bgsKey();
    for (const p of PALETTES) {
      const steps = ed.undoStack.length;
      const before = src();
      if (!ed.applyPalette(p)) continue;
      expect(ed.undoStack.length, p.id).toBe(steps + 1);
      const v = (n: string) => res().vars.get(n)!.value.trim();
      const s = ed.bgStrength()!;
      expect(s, p.id).toBeGreaterThanOrEqual(WASH_FAINT);
      expect(contrast(v('designAccentText').slice(0, 6), mix(v('designBackground').slice(0, 6), v('designAccent').slice(0, 6), s)), p.id).toBeGreaterThanOrEqual(3);
      expect(ed.bgFollowUps(), p.id).toEqual([]);
      ed.undo();
      expect(src(), p.id).toBe(before);
    }
    expect(ed.bgsKey()).toBe(key);
  });

  it('keep dragging a color one undo step', async () => {
    await fresh('magazine');
    await ed.makeBgs('bigname', [sys('snes')]);
    const steps = ed.undoStack.length;
    const before = src();
    for (let i = 0; i < 256; i += 15) ed.setVar('designAccent', `${i.toString(16).padStart(2, '0').repeat(3)}FF`.toUpperCase());
    expect(ed.undoStack.length).toBe(steps + 1);
    ed.undo();
    expect(src()).toBe(before);
  });

  it('count each console’s own accent, and keep a text shade you picked', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    ed.setConsoleAccent(sys('snes'), 'FFFFFF');
    expect(ed.bgFollowUps()).toEqual([]);
    ed.setVar('designAccentText', '123456FF');
    ed.setProp('ccs_systemname', 'fontSize', '0.05');
    // The shared one: this console has a shade of its own, from its own accent.
    expect(res().varHistory.get('designAccentText')![0].value).toBe('123456FF');
  });

  it('stay through a new design and RetroBat menu options, with a strength for each color set', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    const folder = ed.madeBgs()!.folder;
    await ed.applyDesign(design('cinema'), { movingBg: false });
    expect(ed.madeBgs()?.folder).toBe(folder);
    expect(part()!.props.get('path')!.raw).toContain(folder);
    expect(ed.bgStrength()).toBeGreaterThanOrEqual(WASH_MIN);
    await ed.setDepth('strong');
    expect(part()).toBeDefined();
    const ok = await ed.applyMenuOptions({ systemViews: ['carousel', 'wheel-left'].filter(Boolean), gameDesigns: [], colorSets: ['d-cinema', 'd-magazine'], motion: false });
    expect(ok).toBe(true);
    expect(ed.madeBgs()?.folder).toBe(folder);
    const files = [...ed.project!.files.values()];
    const systems = files.filter((f) => /options\/system-/.test(f.rel.replace(/\\/g, '/')));
    expect(systems.length).toBeGreaterThan(0);
    for (const f of systems) expect(f.src, f.rel).toContain(`/backgrounds/${folder}/\${system.theme}.png`);
    const sets = files.filter((f) => /options\/colors-/.test(f.rel.replace(/\\/g, '/')));
    expect(sets.length).toBe(2);
    for (const f of sets) expect(f.src, f.rel).toContain(`<${STRENGTH_VAR}>`);
  });

  it('are drawn again when the heading font changes', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    const key = ed.bgsKey();
    await ed.applyDesign(design('pixel'), { movingBg: false });
    expect(ed.bgsKey()).not.toBe(key);
    written.length = 0;
    ed.syncDesignArt();
    await ed.settleArt();
    expect(written.some((w) => w.includes(BGS_DIR))).toBe(true);
  });

  it('delete folders the saved theme no longer uses, each kind on its own', async () => {
    const p = await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    const folder = ed.madeBgs()!.folder;
    await ed.save();
    p.setAssets([...p.assets, { rel: `${BGS_DIR}/bigname-000000/snes.png`, kind: 'image', size: 0 }]);
    removed.length = 0;
    await ed.removeUnusedMade();
    expect(removed).toEqual([['remove_unused_backgrounds', folder]]);
    expect(p.assets.some((a) => a.rel.includes('bigname-000000'))).toBe(false);
    expect(ed.madeBgs()?.folder).toBe(folder);
  });

  it('say so when the heading font can’t be had, and change nothing', async () => {
    await fresh();
    (ed as unknown as Patched).logoFont = async () => null;
    await ed.makeBgs('bigname', [sys('snes')]);
    expect(ed.undoStack.length).toBe(0);
    expect(written.length).toBe(0);
  });

  it('leave a theme without them exactly as it was', async () => {
    await fresh();
    ed.applyPalette(PALETTES[0]);
    expect(src()).not.toContain('designConsoleBg');
    expect(ed.bgFollowUps()).toEqual([]);
  });

  it('start in Name pattern on pixel designs, Big name otherwise', async () => {
    await fresh();
    expect(ed.defaultBgStyle()).toBe('bigname');
    await ed.applyDesign(design('pixel'), { movingBg: false });
    expect(ed.defaultBgStyle()).toBe('pattern');
  });

  /** The strength each console gets, as RetroBat reads it, whichever is previewed. */
  const strengths = () => Object.fromEntries(['snes', 'nes'].map((n) => {
    const own = src().match(new RegExp(`<${STRENGTH_VAR} if="[^"]*'${n}'[^"]*">([^<]*)<`))?.[1];
    return [n, Number(own ?? src().match(new RegExp(`<${STRENGTH_VAR}>([^<]*)<`))![1])];
  }));
  const preview = (n: string) => {
    ed.settings.system = sys(n);
    ed.rev++;
  };
  const files = (...rels: string[]) => ed.project!.setAssets([...ed.project!.assets, ...rels.map((rel) => ({ rel, kind: 'image' as const, size: 0 }))]);

  it('hide only on the console a picture is set for, whichever console is previewed', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes'), sys('nes')]);
    files('_inc/one.png');
    const mine = addOwn('');
    preview('snes');
    ed.consoleOnly = true;
    ed.setProp(mine, 'path', './_inc/one.png');
    ed.consoleOnly = false;
    expect(strengths()).toMatchObject({ snes: 0 });
    expect(strengths().nes).toBeGreaterThan(0);
    preview('nes');
    ed.setProp('ccs_systemname', 'fontSize', '0.05');
    expect(strengths()).toMatchObject({ snes: 0 });
    expect(strengths().nes).toBeGreaterThan(0);
    preview('snes');
  });

  it('see a picture named by a variable, in a folder with a console’s name, or sized to fill', async () => {
    for (const how of ['variable', 'folder', 'minSize'] as const) for (const shown of ['snes', 'nes']) {
      const p = await fresh();
      preview(shown);
      await ed.makeBgs('bigname', [sys('snes'), sys('nes')]);
      files('_inc/nes-style/snes.png');
      if (how === 'variable') {
        const f = p.entry!;
        p.setSource(f, f.src.replace('<variables>', '<variables>\n<myBg>./_inc/nes-style/${system.theme}.png</myBg>'));
        ed.rev++;
      }
      const mine = addOwn(how === 'variable' ? '${myBg}' : './_inc/nes-style/${system.theme}.png');
      if (how === 'minSize') {
        ed.setProp(mine, 'minSize', '1 1');
        ed.removeProp(mine, 'size');
      }
      expect(strengths(), `${how}, ${shown} previewed`).toMatchObject({ snes: 0 });
      expect(strengths().nes, `${how}, ${shown} previewed`).toBeGreaterThan(0);
    }
    preview('snes');
  });

  it('say the strength is automatic instead of an edit that does nothing', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    const before = src();
    ed.setProp(BGS_NAME, 'opacity', '0.4');
    ed.setVar(STRENGTH_VAR, '0.4');
    expect(src()).toBe(before);
    expect(ed.undoStack.length).toBe(1);
    expect(ed.toast?.text).toMatch(/easy to read/);
  });

  it('are left alone by a save while they are being drawn', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    await ed.makeBgs('banner', [sys('snes')]);
    removed.length = 0;
    (ed as unknown as Patched).drawBgPng = async () => (await ed.removeUnusedMade(), 'iVBORw0KGgo=');
    await ed.makeBgs('pattern', [sys('snes')]);
    expect(removed).toEqual([]);
    await ed.save();
    expect(removed).toEqual([['remove_unused_backgrounds', ed.madeBgs()!.folder]]);
  });

  it('never go into another theme opened while the font loads', async () => {
    const a = await fresh();
    await ed.makeBgs('bigname', [sys('snes')]);
    await ed.makeLogos('badge', []);
    const b = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    (ed as unknown as Patched).logoFont = async () => ((ed.project = b), "'test-font'");
    written.length = 0;
    await ed.redrawMadeBgs();
    ed.project = a;
    await ed.makeBgs('banner', [sys('snes')]);
    ed.project = a;
    await ed.makeLogos('plain', [sys('snes')]);
    expect(written).toEqual([]);
    expect(b.dirtyFiles.length).toBe(0);
  });

  it('are fainter only on a console whose own colors need it', async () => {
    await fresh();
    await ed.makeBgs('bigname', [sys('snes'), sys('nes')]);
    const shared = strengths().nes;
    preview('snes');
    let fainter = 0;
    for (const p of PALETTES) {
      const v = () => (n: string) => res().vars.get(n)!.value.trim().slice(0, 6);
      ed.consoleOnly = true;
      const n = ed.applyPalette(p);
      ed.consoleOnly = false;
      if (!n) continue;
      const [bg, accent, small] = ['designBackground', 'designAccent', 'designAccentText'].map(v());
      if (contrast(small, bg) >= 3 && strengths().snes > WASH_FAINT) expect(contrast(small, mix(bg, accent, strengths().snes)), p.id).toBeGreaterThanOrEqual(3);
      expect(strengths().nes, p.id).toBe(shared);
      if (strengths().snes < shared) fainter++;
      ed.undo();
    }
    expect(fainter).toBeGreaterThan(0);
  });

  it('go to ES-DE at the shared strength, without the consoles where yours shows', async () => {
    const p = await fresh();
    await ed.makeBgs('bigname', [sys('snes'), sys('nes')]);
    files('_inc/mine/nes.png');
    addOwn('./_inc/mine/${system.theme}.png');
    const made = `${BGS_DIR}/${ed.madeBgs()!.folder}`;
    const ls = async (dir: string) => {
      const at = dir.replace(/\\/g, '/').split('starter-theme/')[1] ?? '';
      return p.assets.filter((a) => a.rel.slice(0, a.rel.lastIndexOf('/')) === at).map((a) => a.rel.slice(at.length + 1));
    };
    for (const shown of ['snes', 'nes']) {
      preview(shown);
      const out = await toEsde(p, ed.env, ls);
      const xml = out.files.find((f) => f.dest.endsWith('/theme.xml'))!.text!;
      const part = xml.slice(xml.indexOf(`name="${BGS_NAME}"`)).split('</image>')[0];
      expect(part, shown).toContain(`<opacity>${strengths().snes}</opacity>`);
      expect(out.files.filter((f) => f.dest.includes(made)).map((f) => f.dest.split('/').at(-1)), shown).toEqual(['snes.png']);
    }
    preview('snes');
  });

  it('check every edit quickly, also with a line for each console', async () => {
    await fresh();
    const all = ed.systems.slice(0, 40);
    await ed.makeBgs('bigname', all);
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) ed.bgFollowUps();
    const plain = (performance.now() - t0) / 10;
    files('_inc/mine/nes.png');
    const mine = addOwn('./_inc/mine/${system.theme}.png');
    const t1 = performance.now();
    for (let i = 0; i < 10; i++) ed.bgFollowUps();
    const own = (performance.now() - t1) / 10;
    ed.consoleOnly = true;
    for (const s of all.slice(0, 30)) {
      preview(s.name);
      ed.setProp(mine, 'zIndex', '0.7');
    }
    ed.consoleOnly = false;
    preview('snes');
    const t2 = performance.now();
    for (let i = 0; i < 3; i++) ed.bgFollowUps();
    const many = (performance.now() - t2) / 3;
    if (process.env.CCS_SHOW) console.info(`follow-ups: ${plain.toFixed(1)} ms, ${own.toFixed(1)} ms with a picture of your own, ${many.toFixed(1)} ms with 30 consoles' own lines`);
    expect(plain).toBeLessThan(60);
  });
});
