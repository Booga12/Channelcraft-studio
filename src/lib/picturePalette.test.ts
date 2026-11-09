// Make a palette from a picture (#73) in the editor: applied like a built-in palette in one undo
// step, with the picture as a dimmed full-screen background when asked (starter theme, in memory).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
/** Files the theme's folder has (as the app lists them), and the bytes of the pictures in it. */
const listed: { rel: string; kind: string; size: number }[] = [];
const written = new Map<string, Uint8Array>();
const norm = (p: unknown) => String(p).replace(/\\/g, '/');
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === 'download_font') throw new Error('offline');
    if (cmd === 'list_theme_files') return [{ rel: 'theme.xml', kind: 'xml', size: 1 }, ...listed];
    if (cmd === 'write_binary') {
      const bytes = Uint8Array.from(atob(String(args.base64)), (c) => c.charCodeAt(0));
      const rel = norm(args.path).replace(/^.*?(_inc\/)/, '$1');
      written.set(rel, bytes);
      listed.push({ rel, kind: 'image', size: bytes.length });
      return null;
    }
    if (cmd === 'read_picture') {
      const rel = norm(args.path).replace(/^.*?(_inc\/)/, '$1');
      const b = written.get(rel);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    return null;
  },
  convertFileSrc: (p: string) => p,
}));
// The test runs outside a browser: the picture's bytes are read without one.
vi.mock('./raster', async (orig) => ({
  ...(await orig<typeof import('./raster')>()),
  blobBase64: async (b: Blob) => btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer()))),
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { pictureColours, PICTURE_BG_NAME } = await import('./theme/pictureColors');
const { MOVING_Z } = await import('./theme/movingBg');
const { zOf } = await import('./render');
const { patchRemoveNode } = await import('./xml/cst');

type Px = { data: Uint8ClampedArray; width: number; height: number };
function picture(w: number, h: number, f: (x: number, y: number) => number[]): Px {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = f(x, y);
      data.set([r, g, b, a], (y * w + x) * 4);
    }
  return { data, width: w, height: h };
}

const pixels = () => picture(32, 32, (_x, y) => (y < 16 ? [240, 150, 60] : [20, 70, 140]));

/** Pictures that are hard to make a readable palette from. */
const HARD: Record<string, Px> = {
  black: picture(16, 16, () => [0, 0, 0]),
  white: picture(16, 16, () => [255, 255, 255]),
  'washed out': picture(40, 40, (x, y) => [200 + (x % 8), 198 + (y % 6), 196]),
  rainbow: picture(60, 20, (x) => [[255, 0, 0], [255, 140, 0], [255, 240, 0], [0, 200, 60], [0, 120, 255], [140, 0, 255]][Math.floor(x / 10)]),
  'see-through edges': picture(32, 32, (x, y) => (x < 4 || y < 4 ? [255, 0, 255, 0] : [30, 90, 160])),
};

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4];

async function open() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.consoleOnly = false;
  ed.clearHistory();
  ed.rev++;
  ed.picturePalette = { name: 'beach.png', blob: new Blob([new Uint8Array(PNG_BYTES)]), url: '', width: 800, height: 450, kind: 'png', found: pictureColours(pixels()) };
  return p;
}

const v = (n: string) => ed.res!.vars.get(n)?.value;
const writes = () => calls.filter((c) => c.cmd === 'write_binary');
const layer = (view: string) => ed.themeRes!.views.get(view)!.elements.get(PICTURE_BG_NAME);

describe('a palette from a picture', () => {
  beforeEach(async () => {
    calls.length = 0;
    listed.length = 0;
    written.clear();
    globalThis.URL.revokeObjectURL ??= () => {};
    await open();
  });

  it('is applied like a built-in palette, in one undo step', async () => {
    const p = ed.project!;
    const before = p.entry!.src;
    const dark = ed.picturePalette!.found.palettes[0].palette;
    expect(await ed.applyPicturePalette(dark, false)).toBe(true);
    expect(v('bgColor')).toBe(dark.colors.bgColor);
    expect(v('accentColor')).toBe(dark.colors.accentColor);
    expect(v('textColor')).toBe(dark.colors.textColor);
    expect(ed.undoStack).toHaveLength(1);
    expect(ed.toast?.text).toBe('Palette from your picture applied. Ctrl+Z to undo.');
    // No picture was copied, and no background added.
    expect(writes()).toHaveLength(0);
    expect(p.entry!.src).not.toContain(PICTURE_BG_NAME);
    ed.undo();
    expect(p.entry!.src).toBe(before);
  });

  for (const design of [null, 'cinema']) {
    it(`passes the readability check once applied, for hard pictures too${design ? ` (a theme made from the ${design} design)` : ''}`, async () => {
      if (design) await ed.applyStarter({ design, artFrom: null });
      for (const [name, px] of Object.entries({ two: pixels(), ...HARD })) {
        ed.picturePalette = { ...ed.picturePalette!, found: pictureColours(px) };
        for (const { palette } of ed.picturePalette.found.palettes) {
          expect(await ed.applyPicturePalette(palette, false)).toBe(true);
          if (design) expect(v('designAccent')).toBe(palette.colors.accentColor);
          expect(ed.readable?.warnings ?? [], `${name} ${palette.label}`).toEqual([]);
        }
      }
    });
  }

  it('on a theme made from a design, changes the design colors too, in one undo step each', async () => {
    await ed.applyStarter({ design: 'cinema', artFrom: null });
    ed.clearHistory();
    for (const { palette } of ed.picturePalette!.found.palettes) {
      await ed.applyPicturePalette(palette, false);
      expect(v('designBackground')).toBe(palette.colors.bgColor);
      expect(v('designAccent')).toBe(palette.colors.accentColor);
    }
    expect(ed.undoStack).toHaveLength(3);
  });

  it('can add the picture as a dimmed full-screen background behind everything, in the same undo step', async () => {
    const p = ed.project!;
    const before = p.entry!.src;
    const bold = ed.picturePalette!.found.palettes[2].palette;
    expect(await ed.applyPicturePalette(bold, true)).toBe(true);
    // Copied into the theme as a PNG (kept as it is).
    expect(writes()).toHaveLength(1);
    expect(norm(writes()[0].args.path)).toMatch(/_inc\/images\/beach\.png$/);
    for (const view of ['system', 'basic', 'detailed', 'video']) {
      const el = layer(view)!;
      expect(el, view).toBeTruthy();
      expect(el.props.get('pos')!.value).toBe('0 0');
      expect(el.props.get('size')!.value).toBe('1 1');
      expect(el.props.get('path')!.value).toContain('_inc/images/beach.png');
      expect(Number(el.props.get('opacity')!.value)).toBeCloseTo(0.35);
      // Above the background color and a moving background, under everything else on the screen.
      const z = zOf(el);
      expect(z).toBeGreaterThan(MOVING_Z);
      const others = [...ed.themeRes!.views.get(view)!.elements.values()].filter((e) => e.name !== PICTURE_BG_NAME && e.type !== 'sound');
      for (const o of others.filter((o) => zOf(o) > 0.5)) expect(z, `${view}: under ${o.name}`).toBeLessThan(zOf(o));
    }
    expect(v('bgColor')).toBe(bold.colors.bgColor);
    expect(ed.undoStack).toHaveLength(1);
    expect(ed.toast?.text).toBe('Palette from your picture applied. Ctrl+Z to undo.');
    ed.undo();
    expect(p.entry!.src).toBe(before);
    ed.redo();
    expect(ed.res!.views.get('detailed')!.elements.has(PICTURE_BG_NAME)).toBe(true);
  });

  it('applied again, shows the new picture in the same layer', async () => {
    const pal = ed.picturePalette!.found.palettes[0].palette;
    await ed.applyPicturePalette(pal, true);
    ed.picturePalette = { ...ed.picturePalette!, name: 'forest.png', blob: new Blob([new Uint8Array([...PNG_BYTES, 9])]) };
    await ed.applyPicturePalette(pal, true);
    const src = ed.project!.entry!.src;
    expect(src.split(`name="${PICTURE_BG_NAME}"`).length - 1).toBe(4);
    expect(layer('system')!.props.get('path')!.value).toContain('forest.png');
  });

  it('applied again with the same picture, reuses the copy already in the theme', async () => {
    const pal = ed.picturePalette!.found.palettes[0].palette;
    await ed.applyPicturePalette(pal, true);
    ed.undo();
    // Even under another name, the same bytes aren't copied again.
    ed.picturePalette = { ...ed.picturePalette!, name: 'beach copy.png' };
    await ed.applyPicturePalette(pal, true);
    expect(writes()).toHaveLength(1);
    expect(layer('system')!.props.get('path')!.value).toContain('_inc/images/beach.png');
    await ed.applyPicturePalette(ed.picturePalette!.found.palettes[1].palette, true);
    expect(writes()).toHaveLength(1);
  });

  it('applied again over a layer missing some settings, adds them instead of skipping them', async () => {
    const pal = ed.picturePalette!.found.palettes[0].palette;
    await ed.applyPicturePalette(pal, true);
    // Someone took the opacity out of the layer and hid it.
    const p = ed.project!;
    for (const view of ['system', 'basic', 'detailed', 'video']) {
      const def = layer(view)!.history.get('opacity')!.at(-1)!;
      ed.commit('test: no opacity', [{ file: def.file, patch: patchRemoveNode(def.file.doc, def.node) }]);
    }
    expect(layer('system')!.props.has('opacity')).toBe(false);
    ed.picturePalette = { ...ed.picturePalette!, name: 'forest.png', blob: new Blob([new Uint8Array([...PNG_BYTES, 9])]) };
    expect(await ed.applyPicturePalette(pal, true)).toBe(true);
    for (const view of ['system', 'basic', 'detailed', 'video']) {
      const el = layer(view)!;
      expect(Number(el.props.get('opacity')?.value), view).toBeCloseTo(0.35);
      expect(el.props.get('visible')?.value, view).toBe('true');
      expect(el.props.get('path')!.value).toContain('forest.png');
    }
    expect(p.entry!.src.split(`name="${PICTURE_BG_NAME}"`).length - 1).toBe(4);
  });

  it('without the background ticked, hides a background picture added before, in the same undo step', async () => {
    const [dark, light] = ed.picturePalette!.found.palettes.map((x) => x.palette);
    await ed.applyPicturePalette(dark, true);
    const before = ed.project!.entry!.src;
    expect(await ed.applyPicturePalette(light, false)).toBe(true);
    for (const view of ['system', 'basic', 'detailed', 'video']) expect(layer(view)!.props.get('visible')?.value, view).toBe('false');
    expect(writes()).toHaveLength(1);
    ed.undo();
    expect(ed.project!.entry!.src).toBe(before);
  });

  it('copies nothing for a theme whose colors a palette can’t map onto', async () => {
    const odd = { id: 'odd', label: 'Odd', group: 'dark' as const, colors: { notAColor: '000000FF' } as never };
    expect(await ed.applyPicturePalette(odd, true)).toBe(false);
    expect(writes()).toHaveLength(0);
    expect(ed.undoStack).toHaveLength(0);
    expect(ed.toast?.text).toBe('This theme names its colors differently; change them in Colors.');
  });

  it('doesn’t count as covering a moving background', async () => {
    const { DESIGNS } = await import('./theme/designs');
    const { movingFileName, MOVING_DIR } = await import('./theme/movingBg');
    await ed.applyDesign(DESIGNS[0]);
    const rel = `${MOVING_DIR}/${movingFileName('bokeh', ed.designColours()!)}`;
    listed.push({ rel, kind: 'video', size: 0 });
    ed.project!.setAssets([...ed.project!.assets, { rel, kind: 'video', size: 0 }]);
    await ed.setMovingBg('bokeh');
    expect(ed.movingBg()).toBe('bokeh');
    expect(await ed.applyPicturePalette(ed.picturePalette!.found.palettes[0].palette, true)).toBe(true);
    expect(layer('system')).toBeTruthy();
    expect(ed.movingBg()).toBe('bokeh');
    expect(ed.movingBgCovers().flatMap((c) => c.names)).not.toContain(PICTURE_BG_NAME);
  });

  it('changes only the console being edited in console-only mode, with no background', async () => {
    const p = ed.project!;
    const light = ed.picturePalette!.found.palettes[1].palette;
    const shared = v('bgColor');
    ed.consoleOnly = true;
    try {
      expect(await ed.applyPicturePalette(light, true)).toBe(true);
      expect(v('bgColor')).toBe(light.colors.bgColor);
      expect(p.entry!.src).not.toContain(PICTURE_BG_NAME);
      expect(writes()).toHaveLength(0);
      expect(ed.toast?.text).toBe(`Palette from your picture applied to ${ed.consoleName} only. Ctrl+Z to undo.`);
      // The shared color is still there for the other consoles.
      expect(p.xmlFiles.some((f) => f.src.includes(`<bgColor>${shared}</bgColor>`))).toBe(true);
      ed.undo();
      expect(v('bgColor')).toBe(shared);
    } finally {
      ed.consoleOnly = false;
    }
  });

  it('closes, forgetting the picture', () => {
    ed.closePicturePalette();
    expect(ed.picturePalette).toBeNull();
  });

  it('forgets the picture when the theme is closed', () => {
    const revoked: string[] = [];
    const orig = URL.revokeObjectURL;
    URL.revokeObjectURL = (u: string) => void revoked.push(u);
    try {
      ed.picturePalette = { ...ed.picturePalette!, url: 'blob:picture' };
      ed.closeTheme();
      expect(ed.picturePalette).toBeNull();
      expect(revoked).toEqual(['blob:picture']);
    } finally {
      URL.revokeObjectURL = orig;
    }
  });
});
