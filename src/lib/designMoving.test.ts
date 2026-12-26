// Designs come with a moving background (#68): every design has a hand-pick, it comes with the
// design as one undo step, one you chose yourself stays, and old videos go when you save.
import { afterEach, describe, expect, it, vi } from 'vitest';

const calls: { cmd: string; args: Record<string, unknown> }[] = [];
vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === 'download_font') throw new Error('offline');
    if (cmd === 'remove_unused_moving') return ['old-123456.webm'];
    return null;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { DESIGNS, designVars } = await import('./theme/designs');
const { coloursFromVars } = await import('./theme/presets');
const { DESIGN_MOVING, designMoving, designMovingText } = await import('./theme/designMoving');
const { MOVING_BGS, MOVING_DIR, movingFileName } = await import('./theme/movingBg');
const { cleanSavedDesign, savedToDesign } = await import('./theme/designList.svelte');

const design = (id: string) => DESIGNS.find((d) => d.id === id)!;
/** A design's colors as the theme has them once it's applied. */
const written = (id: string) => {
  const vars = designVars(design(id).palette) as Record<string, string>;
  return coloursFromVars((n) => vars[n])!;
};

async function fresh() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.clearHistory();
}

/** Pretends the video for a scene in these colours is in the theme already. */
function made(id: string, palette = ed.designColours()!) {
  const rel = `${MOVING_DIR}/${movingFileName(id, palette)}`;
  if (!ed.project!.assets.some((a) => a.rel === rel)) ed.project!.setAssets([...ed.project!.assets, { rel, kind: 'video', size: 0 }]);
  return `./${rel}`;
}

type Patched = { makeMovingFile?: unknown };

/** Making a video needs the app's window: here it is "made" at once (with `before` run first). */
function fakeMaking(before?: () => void) {
  (ed as unknown as Patched).makeMovingFile = async (id: string, colours: never) => {
    before?.();
    return made(id, colours);
  };
}

afterEach(() => {
  delete (ed as unknown as Patched).makeMovingFile;
});

describe('each design’s own moving background', () => {
  it('every built-in design has one, on for 43 and suggested only for 14', () => {
    const builtIn = DESIGNS.filter((d) => d.group !== 'mine');
    expect(builtIn.every((d) => designMoving(d))).toBe(true);
    for (const [id, m] of Object.entries(DESIGN_MOVING)) {
      expect(DESIGNS.some((d) => d.id === id), id).toBe(true);
      expect(MOVING_BGS.some((b) => b.id === m.id), m.id).toBe(true);
    }
    expect(Object.values(DESIGN_MOVING).filter((m) => m.on)).toHaveLength(43);
    expect(Object.values(DESIGN_MOVING).filter((m) => !m.on)).toHaveLength(14);
    expect(designMovingText(design('northern-lights'))).toBe('Moving background: Aurora.');
    expect(designMovingText(design('groovy-70s'))).toBe('Moving background: Lava lamp, off at first, so its own picture shows.');
  });

  it('comes with the design, and one Ctrl+Z takes both away', async () => {
    await fresh();
    fakeMaking();
    const steps = ed.undoStack.length;
    await ed.applyDesign(design('northern-lights'));
    expect(ed.movingBg()).toBe('aurora');
    expect(ed.undoStack.length).toBe(steps + 1);
    expect(ed.undoStack.at(-1)!.label).toBe('design “Northern Lights”');
    ed.undo();
    expect(ed.movingBg()).toBeNull();
    expect(ed.designColours()?.accent).toBe(written('magazine').accent);
  });

  it('goes in straight away when its video was made before', async () => {
    await fresh();
    made('aurora', written('northern-lights'));
    const before = ed.movingJob;
    const steps = ed.undoStack.length;
    await ed.applyDesign(design('northern-lights'));
    expect(ed.movingBg()).toBe('aurora');
    expect(ed.undoStack.length).toBe(steps + 1);
    // No video was made.
    expect(ed.movingJob).toBe(before + 1);
  });

  it('isn’t added when the design was undone before the video was ready', async () => {
    await fresh();
    fakeMaking(() => ed.undo(true));
    await ed.applyDesign(design('northern-lights'));
    expect(ed.movingBg()).toBeNull();
    expect(ed.undoStack.at(-1)?.label ?? '').not.toContain('moving background');
  });

  it('stays off for a design whose own picture is its look, or when you say not to', async () => {
    await fresh();
    fakeMaking();
    await ed.applyDesign(design('groovy-70s'));
    expect(ed.movingBg()).toBeNull();
    await ed.applyDesign(design('northern-lights'), { movingBg: false });
    expect(ed.movingBg()).toBeNull();
  });

  it('keeps a moving background you chose yourself, in the new colors; the old design’s own is replaced', async () => {
    await fresh();
    fakeMaking();
    await ed.setMovingBg('bokeh');
    expect(ed.movingBg()).toBe('bokeh');
    await ed.applyDesign(design('northern-lights'));
    expect(ed.movingBg()).toBe('bokeh');
    expect(ed.movingBgPath()).toContain(movingFileName('bokeh', written('northern-lights')));
    // The design's own pick, then another design: that design's own pick replaces it.
    await ed.setMovingBg('aurora');
    await ed.applyDesign(design('rainy-day'));
    expect(ed.movingBg()).toBe('rain');
  });

  it('is kept in My designs and .ccdesign files', () => {
    const base = { label: 'Test', base: 'cinema', palette: {}, system: 'x', gameLayout: 'y', font: 'z' };
    const s = cleanSavedDesign({ ...base, id: 'my-test', movingBg: 'aurora' })!;
    expect(s.movingBg).toBe('aurora');
    expect(designMoving(savedToDesign(s))).toEqual({ id: 'aurora', on: true });
    const none = cleanSavedDesign({ ...base, id: 'my-none', movingBg: 'none' })!;
    expect(designMoving(savedToDesign(none))).toBeNull();
    // Older files without one: the base design's own.
    const old = cleanSavedDesign({ ...base, id: 'my-old' })!;
    expect(designMoving(savedToDesign(old))).toEqual(DESIGN_MOVING.cinema);
    expect(cleanSavedDesign({ ...base, id: 'my-bad', movingBg: '../x' })!.movingBg).toBeUndefined();
  });

  it('deletes only the moving background videos the theme no longer names, after saving', async () => {
    await fresh();
    fakeMaking();
    await ed.applyDesign(design('northern-lights'));
    const used = ed.movingBgPath()!.split('/').pop()!;
    ed.project!.setAssets([...ed.project!.assets, { rel: `${MOVING_DIR}/old-123456.webm`, kind: 'video', size: 0 }]);
    calls.length = 0;
    vi.stubGlobal('fetch', async () => new Response('video'));
    await ed.save();
    vi.unstubAllGlobals();
    const call = calls.find((c) => c.cmd === 'remove_unused_moving')!;
    expect(call.args.unused).toEqual(['old-123456.webm']);
    expect(ed.movingBgPath()).toContain(used);
    expect(ed.project!.assets.some((a) => a.rel.endsWith('old-123456.webm'))).toBe(false);
    expect(ed.movingBg()).toBe('aurora');
  });
});
