// Made console logos (#75) and backgrounds (#80) redrawn for an AI app's changes (#86) go back to
// how the saved theme has them when it's closed without saving, and nothing else is ever written.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
let respond: (cmd: string) => unknown = () => null;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === 'download_font') return `_inc/fonts/${args.fileName}`;
    return respond(cmd);
  },
  convertFileSrc: (p: string) => p,
}));
// No page to draw on here: a PNG is the SVG it is drawn from.
vi.mock('../raster', () => ({ svgToPngBase64: async (svg: string) => svg }));

const { ed } = await import('../editor.svelte');
const { runAi } = await import('./ai');
const { ThemeProject } = await import('../theme/project');
const { nodeFs } = await import('../theme/nodefs');
const { MADE_DIR } = await import('../theme/logoMaker');
const { BGS_DIR } = await import('../theme/bgMaker');

const sys = (name: string) => ed.systems.find((s) => s.name === name)!;
/** A logo or background being written (not a design's own picture). */
const isMade = (c: (typeof calls)[number]) => c.cmd === 'write_binary' && /_inc[\\/]ccs[\\/](logos|backgrounds)[\\/]/.test(String(c.args.path));
/** What was written to each picture last: what it was drawn with. */
const pictures = () => new Map(calls.filter(isMade).map((c) => [String(c.args.path).replace(/\\/g, '/'), String(c.args.base64)]));
const only = (all: Map<string, string>, dir: string) => new Map([...all].filter(([f]) => f.includes(`/${dir}/`)));

async function ai(tool: string, args: unknown) {
  const r = await runAi(ed, tool, args, { expiresAt: Date.now() + 20_000, client: 'Test' });
  expect(r.ok, r.result.text).toBe(true);
}
async function redrawn() {
  ed.syncDesignArt();
  await ed.settleArt();
}
/** Closes without saving and gives the pictures written from then on. */
async function closed() {
  calls.length = 0;
  ed.closeTheme();
  expect(ed.project).toBeNull();
  await ed.artBack;
  return pictures();
}

type Drawing = { drawLogoPng?: unknown; drawBgPng?: unknown };
let fontWorks = true;
let onDraw: () => void | Promise<void> = () => {};

/** A saved theme with made logos and backgrounds; the pictures as saved. */
async function savedTheme() {
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.closeTheme();
  await ed.artBack;
  ed.forgetArt(p.dir);
  Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'system', selection: [], consoleOnly: false, gameOnly: false, locked: {}, aiTimes: [], aiLost: false });
  ed.changedArt.clear();
  ed.clearHistory();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  calls.length = 0;
  await ed.makeLogos('badge', [sys('snes'), sys('megadrive')]);
  await ed.makeBgs('bigname', [sys('snes'), sys('megadrive')]);
  await ed.save();
  expect(ed.dirtyCount).toBe(0);
  ed.clearHistory();
  await redrawn();
  const saved = pictures();
  expect(only(saved, MADE_DIR).size).toBe(2);
  expect(only(saved, BGS_DIR).size).toBe(2);
  expect(ed.changedArt.size).toBe(0);
  calls.length = 0;
  return { p, saved };
}

beforeEach(() => {
  respond = () => null;
  fontWorks = true;
  onDraw = () => {};
  // No window here: fonts "load", and a picture is the text of what it was drawn with.
  const fonts = new Set<unknown>();
  vi.stubGlobal('document', { fonts, querySelector: () => null });
  vi.stubGlobal(
    'FontFace',
    class {
      status = 'loaded';
      constructor(public family: string) {}
      async load() {
        if (!fontWorks) throw new Error('no font');
        return this;
      }
    },
  );
  (ed as unknown as Drawing).drawLogoPng = async (...a: unknown[]) => (await onDraw(), JSON.stringify(a));
  (ed as unknown as Drawing).drawBgPng = async (...a: unknown[]) => (await onDraw(), JSON.stringify(a));
});
afterEach(async () => {
  onDraw = () => {};
  ed.closeTheme();
  await ed.artBack;
  delete (ed as unknown as Drawing).drawLogoPng;
  delete (ed as unknown as Drawing).drawBgPng;
  vi.unstubAllGlobals();
});

describe('made logos and backgrounds after closing without saving', () => {
  it('go back to the saved colors', async () => {
    const { p, saved } = await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    await redrawn();
    expect(only(pictures(), MADE_DIR)).not.toEqual(only(saved, MADE_DIR));
    expect(only(pictures(), MADE_DIR).size).toBe(2);
    expect(await closed()).toEqual(only(saved, MADE_DIR));
    // The theme is only let go of after that.
    expect(calls.findIndex((c) => c.cmd === 'close_project')).toBeGreaterThan(calls.findLastIndex((c) => c.cmd === 'write_binary'));
    // Opened again as saved: the pictures are right, so nothing is drawn.
    calls.length = 0;
    ed.project = p.asSaved();
    ed.rev++;
    await redrawn();
    ed.rev++;
    await redrawn();
    expect(pictures().size).toBe(0);
  });

  it('go back to the saved heading font, also with the loading screen open', async () => {
    const { p, saved } = await savedTheme();
    await ai('set_look', { font_pair: 'racing' });
    await redrawn();
    expect(pictures().size).toBe(4);
    for (const [f, png] of pictures()) expect(png).not.toBe(saved.get(f));
    p.entryRel = 'splash.xml';
    expect(await closed()).toEqual(saved);
  });

  it('go back to the saved style and folder, when another set was made since', async () => {
    const { saved } = await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    await redrawn();
    await ed.makeLogos('plain', [sys('snes')]);
    expect(await closed()).toEqual(only(saved, MADE_DIR));
  });

  it('go back when the same set was made again in the AI’s colors', async () => {
    const { saved } = await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    // Not redrawn yet: making them is what writes the new colors.
    await ed.makeLogos('badge', [sys('snes'), sys('megadrive')]);
    expect(pictures()).not.toEqual(only(saved, MADE_DIR));
    expect(await closed()).toEqual(only(saved, MADE_DIR));
  });

  it('go back when it was closed halfway through drawing', async () => {
    const { saved } = await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    ed.syncDesignArt();
    let close = true;
    onDraw = () => {
      if (!close) return;
      close = false;
      calls.length = 0;
      ed.closeTheme();
    };
    await ed.settleArt();
    await ed.artBack;
    expect(close).toBe(false);
    // Not one more in the AI's colors: only the saved ones.
    const writes = calls.filter(isMade);
    expect(writes.length).toBe(2);
    expect(pictures()).toEqual(only(saved, MADE_DIR));
  });

  it('go back when it was closed while the same set was being made again', async () => {
    const { saved } = await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    let n = 0;
    onDraw = () => void (++n === 2 && ed.closeTheme());
    await ed.makeLogos('badge', [sys('snes'), sys('megadrive')]);
    await ed.artBack;
    // One was written in the AI's colors before the theme closed, then both as saved.
    expect(calls.filter(isMade).length).toBe(3);
    expect(pictures()).toEqual(only(saved, MADE_DIR));
  });

  it('are left alone when the changes were saved', async () => {
    await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    await redrawn();
    await new Promise((r) => setTimeout(r, 5));
    await ed.save();
    expect(ed.dirtyCount).toBe(0);
    expect((await closed()).size).toBe(0);
  });

  it('are left alone when the drawing began while saving', async () => {
    await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    let drew = false;
    respond = (cmd) => (cmd === 'save_files' ? new Promise((r) => setTimeout(r, 20)).then(redrawn).then(() => ((drew = true), null)) : null);
    await ed.save();
    expect(drew).toBe(true);
    expect(ed.dirtyCount).toBe(0);
    expect((await closed()).size).toBe(0);
  });

  it('are left alone when undoing already put them back', async () => {
    const { saved } = await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    await redrawn();
    ed.undo(true);
    await redrawn();
    expect(pictures()).toEqual(only(saved, MADE_DIR));
    expect((await closed()).size).toBe(0);
  });

  it('are left alone when another program replaced the theme’s files', async () => {
    await savedTheme();
    await ai('set_colors', { accent: '00FF00' });
    await redrawn();
    respond = (cmd) => (cmd === 'changed_files' ? ['theme.xml'] : null);
    expect((await closed()).size).toBe(0);
  });

  it('stop being drawn when the theme goes away, and are drawn in full when it is back', async () => {
    const { p } = await savedTheme();
    // Your own change, saved: nothing goes back.
    ed.setDesignVar('designAccent', '00FF00FF');
    let gone = true;
    onDraw = () => {
      if (gone) ed.project = null;
    };
    calls.length = 0;
    await redrawn();
    expect(pictures().size).toBe(0);
    gone = false;
    ed.project = p;
    ed.rev++;
    await redrawn();
    expect(only(pictures(), MADE_DIR).size).toBe(2);
  });

  it('are drawn when the theme is opened again, if the font wouldn’t load', async () => {
    const { p, saved } = await savedTheme();
    await ai('set_look', { font_pair: 'racing' });
    await redrawn();
    fontWorks = false;
    (document.fonts as unknown as Set<unknown>).clear();
    const files = p.asSaved();
    expect((await closed()).size).toBe(0);
    fontWorks = true;
    ed.project = files;
    ed.rev++;
    await redrawn();
    expect(pictures()).toEqual(saved);
  });
});
