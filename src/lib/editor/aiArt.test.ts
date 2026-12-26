// An AI's change that is stopped, runs out of time or fails after it wrote artwork (#3, #86): the
// files and the preview go back with the theme, also when it's closed without saving after.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
/** The theme's folder: what was last written to each file. */
const disk = new Map<string, string>();
const slashes = (path: unknown) => String(path).replace(/\\/g, '/');
let onWrite: () => void | Promise<void> = () => {};
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === 'write_text' || cmd === 'write_binary') {
      await onWrite();
      disk.set(slashes(args.path), String(args.text ?? args.base64));
    }
    return cmd === 'download_font' ? `_inc/fonts/${args.fileName}` : null;
  },
  convertFileSrc: (p: string) => p,
}));
// No page to draw on here: a PNG is the SVG it is drawn from.
vi.mock('../raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('../editor.svelte');
const { runAi } = await import('./ai');
const { fileUrl } = await import('../api');
const { ThemeProject } = await import('../theme/project');
const { nodeFs } = await import('../theme/nodefs');
const { BADGE_STYLES } = await import('../theme/designExtras');
type AiOptions = import('./ai').AiOptions;

const src = () => [...ed.project!.files.values()].map((f) => f.src).join('\n');
/** The artwork the open theme should have, and the same files in its folder and in the preview. */
function art() {
  const files = ed.designArtNow()!.jobs.flatMap((j) => Object.entries(j.files()).map(([f, svg]) => [`${slashes(ed.project!.dir)}/${j.dir}/${f}`, svg] as const));
  return { right: new Map(files), folder: new Map(files.map(([f]) => [f, disk.get(f)])), preview: new Map(files.map(([f]) => [f, decodeURIComponent(fileUrl(f).split(',').slice(1).join(','))])) };
}
function expectRight() {
  const { right, folder, preview } = art();
  expect(right.size).toBeGreaterThan(5);
  // The names first: whole pictures are hard to read in a message.
  expect([...right].filter(([f, svg]) => folder.get(f) !== svg).map(([f]) => f)).toEqual([]);
  expect([...right].filter(([f, svg]) => preview.get(f) !== svg).map(([f]) => f)).toEqual([]);
}
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function idle() {
  await vi.waitFor(() => expect(ed.aiWorking).toBeNull(), 5000);
}

let leave = () => {};
beforeEach(async () => {
  onWrite = () => {};
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.closeTheme();
  await ed.artBack;
  ed.forgetArt(p.dir);
  disk.clear();
  Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'detailed', selection: [], consoleOnly: false, gameOnly: false, locked: {}, aiTimes: [], aiLost: false });
  ed.changedArt.clear();
  ed.backedUp.clear();
  ed.uncover();
  ed.rev++;
  // As EditorView does, after every change.
  let seen: unknown[] = [];
  const timer = setInterval(() => {
    if (seen[0] === ed.rev && seen[1] === ed.project) return;
    seen = [ed.rev, ed.project];
    ed.syncDesignArt();
  }, 1);
  leave = () => clearInterval(timer);
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  await later(10);
  await ed.settleArt();
  ed.view = 'detailed';
  ed.clearHistory();
  expectRight();
});
afterEach(async () => {
  onWrite = () => {};
  await idle();
  ed.closeTheme();
  await ed.artBack;
  leave();
  vi.restoreAllMocks();
});

const TOOLS: [string, Record<string, unknown>][] = [
  ['apply_design', { design: 'magazine', colors: { background: '445566', accent: '00FF00' } }],
  ['set_look', { depth: 'strong' }],
];
const options = (who: string, ms = 20_000): AiOptions => ({ expiresAt: Date.now() + ms, client: 'Test', ...(who === 'chat' ? { request: { id: 'r1', label: '“green”' } } : {}) });
/** Stop, or Disconnect. */
function stop(o: AiOptions) {
  o.expiresAt = ed.aiUntil = 0;
}
/** Runs a tool stopped at the write that `at` picks, counting from 1; gives the number of writes. */
async function stopped(who: string, tool: string, args: unknown, at: number) {
  const o = options(who);
  let n = 0;
  onWrite = () => void (++n === at && stop(o));
  const r = await runAi(ed, tool, args, o);
  onWrite = () => {};
  expect(r.ok, r.result.text).toBe(false);
  return n;
}

describe.each(['chat', 'app'])('a change by the %s that doesn’t go through', (who) => {
  it.each(TOOLS)('%s stopped at any file leaves the artwork as it was', async (tool, args) => {
    const before = src();
    const files = art().right.size;
    // The first one, one in the middle, and the last one before the step is made.
    for (const at of [1, Math.ceil(files / 2), files]) {
      expect(await stopped(who, tool, args, at)).toBeGreaterThanOrEqual(files);
      expect(ed.aiWorking).toBeNull();
      expect(src()).toBe(before);
      expect(ed.undoStack).toEqual([]);
      expectRight();
    }
    // Nothing late changes it after all.
    await later(500);
    expectRight();
  });

  it.each(TOOLS)('%s stopped, then closed without saving, or saved with another edit', async (tool, args) => {
    const p = ed.project!;
    const saved = art().right;
    await stopped(who, tool, args, 2);
    ed.setProps('ccs_title', { opacity: '0.5' });
    ed.closeTheme();
    await ed.artBack;
    for (const [f, svg] of saved) expect(disk.get(f) === svg, f).toBe(true);
    ed.project = p.asSaved();
    ed.rev++;
    ed.view = 'detailed';
    await stopped(who, tool, args, 2);
    ed.setProps('ccs_title', { opacity: '0.5' });
    await later(2);
    await ed.save();
    expect(ed.dirtyCount).toBe(0);
    ed.closeTheme();
    await ed.artBack;
    for (const [f, svg] of saved) expect(disk.get(f) === svg, f).toBe(true);
  });

  it('out of time while a file is still being written', async () => {
    let go = () => {};
    let n = 0;
    onWrite = () => (++n === 3 ? new Promise<void>((r) => (go = r)) : undefined);
    const work = runAi(ed, 'set_look', { depth: 'strong' }, options(who, 1500));
    expect((await work).ok).toBe(false);
    expect(n).toBe(3);
    expect(ed.aiWorking).not.toBeNull();
    go();
    await idle();
    expect(ed.depth).not.toBe('strong');
    expectRight();
  });

  it('failed when its step was to be made', async () => {
    const before = src();
    vi.spyOn(ed, 'commit').mockImplementation(() => {
      throw new Error('boom');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await runAi(ed, 'set_look', { depth: 'strong' }, options(who))).ok).toBe(false);
    expect(src()).toBe(before);
    expectRight();
  });

  it('keeps what the user changed just before, and puts the loading screen back', async () => {
    ed.setDesignVar('designBackground', '102030FF');
    ed.addLoadingScreen('splash.xml');
    ed.clearHistory();
    await stopped(who, 'set_look', { depth: 'strong' }, 1);
    expect(ed.screenFile).toBe('splash.xml');
    ed.screenFile = 'theme.xml';
    expect(ed.designColours()!.bg).toBe('102030FF');
    expectRight();
  });

  it('closed while the artwork goes back: only the saved look is left', async () => {
    const other = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    const saved = art().right;
    const o = options(who);
    let n = 0;
    onWrite = () => {
      n++;
      if (n === 1) stop(o);
      if (n !== saved.size + 2) return;
      ed.closeTheme();
      // The next one is there before the change has ended.
      ed.project = other;
      ed.view = 'video';
    };
    expect((await runAi(ed, 'set_look', { depth: 'strong' }, o)).result.text).toContain('closed');
    await ed.artBack;
    await later(50);
    expect(ed.view).toBe('video');
    for (const [f, svg] of saved) expect(disk.get(f) === svg, f).toBe(true);
    expect(ed).toMatchObject({ aiWorking: null, aiRun: null, slowActions: 0 });
  });
});

it('an outside app’s change that is half done keeps the artwork of the half that stayed', async () => {
  const [was, wanted] = BADGE_STYLES;
  await ed.setBadges(was.id);
  await ed.settleArt();
  expectRight();
  const o = options('app');
  // The depth goes in; the badges are stopped at their first file.
  const setBadges = ed.setBadges;
  vi.spyOn(ed, 'setBadges').mockImplementation((style) => {
    onWrite = () => stop(o);
    return setBadges.call(ed, style);
  });
  const r = await runAi(ed, 'set_look', { depth: 'strong', badges: wanted.id }, o);
  expect(r.ok, r.result.text).toBe(true);
  expect(ed.depth).toBe('strong');
  expect(ed.designExtras().badges).toBe(was.id);
  expectRight();
});
