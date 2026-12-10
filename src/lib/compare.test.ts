// Compare with the last save (#72): the saved copy of the theme, and switching Compare on and off.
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
const { drawnParts, exprEnvFor, carouselFor } = await import('./previewScene');

const DIR = 'src-tauri/resources/starter-theme';

async function fresh() {
  const p = await ThemeProject.load(DIR, nodeFs);
  ed.setCompare(false);
  ed.project = p;
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.selection = [];
  ed.clearHistory();
  ed.rev++;
  return p;
}

/** A part on the console screen with a position, to move about. */
function somePart() {
  const v = ed.res!.views.get('system')!;
  const el = [...v.elements.values()].find((e) => e.props.get('pos') && e.type === 'image') ?? [...v.elements.values()].find((e) => e.props.get('pos'))!;
  return el;
}

describe('the saved copy of a theme', () => {
  it('has every file as last saved, not as edited', async () => {
    const p = await fresh();
    const before = p.entry!.src;
    p.setSource(p.entry!, before.replace('</theme>', '<!-- edited -->\n</theme>'));
    const s = p.asSaved();
    expect(s.entry!.src).toBe(before);
    expect(s.entry!.dirty).toBe(false);
    expect(s.dir).toBe(p.dir);
    // The theme itself is untouched.
    expect(p.entry!.src).toContain('<!-- edited -->');
    expect(p.entry!.dirty).toBe(true);
  });

  it('leaves out theme files and pictures added since the save', async () => {
    const p = await fresh();
    p.addFile('_inc/new.xml', '<theme></theme>');
    p.setAssets([...p.assets, { rel: 'art/new.png', kind: 'image', size: 1 }]);
    const s = p.asSaved();
    expect(s.fileAt('_inc/new.xml')).toBeUndefined();
    expect(s.hasFile(`${p.dir}\\art\\new.png`)).toBe(false);
    expect(s.assets.some((a) => a.rel === 'art/new.png')).toBe(false);
    expect(p.hasFile(`${p.dir}\\art\\new.png`)).toBe(true);
    // Files that were there are still there.
    const old = p.assets.find((a) => a.kind === 'image');
    if (old) expect(s.hasFile(`${p.dir}\\${old.rel.replace(/\//g, '\\')}`)).toBe(true);
  });

  it('counts them as saved once markSaved runs', async () => {
    const p = await fresh();
    const f = p.addFile('_inc/new.xml', '<theme></theme>');
    p.setAssets([...p.assets, { rel: 'art/new.png', kind: 'image', size: 1 }]);
    f.savedSrc = f.src;
    p.markSaved();
    const s = p.asSaved();
    expect(s.fileAt('_inc/new.xml')).toBeDefined();
    expect(s.hasFile(`${p.dir}\\art\\new.png`)).toBe(true);
  });
});

describe('Compare', () => {
  it("can't be switched on while nothing has changed", async () => {
    await fresh();
    expect(ed.canCompare).toBe(false);
    ed.setCompare(true);
    expect(ed.compare).toBe(false);
    expect(ed.savedRes).toBeNull();
  });

  it('shows the last save on one side and the edit on the other', async () => {
    await fresh();
    const el = somePart();
    const pos = el.props.get('pos')!.value;
    ed.setProp(el.name, 'pos', '0.123 0.456');
    expect(ed.canCompare).toBe(true);
    ed.selection = [el.name];
    ed.setCompare(true);
    expect(ed.compare).toBe(true);
    // View-only: the selection goes.
    expect(ed.selection).toEqual([]);
    expect(ed.compareAt).toBe(0.5);
    expect(ed.res!.views.get('system')!.elements.get(el.name)!.props.get('pos')!.value).toBe('0.123 0.456');
    expect(ed.savedRes!.views.get('system')!.elements.get(el.name)!.props.get('pos')!.value).toBe(pos);
    ed.setCompare(false);
    expect(ed.savedRes).toBeNull();
    expect(ed.savedProject).toBeNull();
  });

  it('turns off when the theme is saved, and has nothing to compare afterwards', async () => {
    await fresh();
    const el = somePart();
    ed.setProp(el.name, 'pos', '0.2 0.3');
    ed.setCompare(true);
    expect(ed.compare).toBe(true);
    await ed.save();
    expect(ed.compare).toBe(false);
    expect(ed.canCompare).toBe(false);
    // The next edit compares with that save.
    ed.setProp(el.name, 'pos', '0.4 0.3');
    ed.setCompare(true);
    expect(ed.savedRes!.views.get('system')!.elements.get(el.name)!.props.get('pos')!.value).toBe('0.2 0.3');
    ed.setCompare(false);
  });

  it('has nothing to compare once the edits are undone', async () => {
    await fresh();
    const el = somePart();
    ed.setProp(el.name, 'pos', '0.25 0.35');
    expect(ed.canCompare).toBe(true);
    ed.undo(true);
    expect(ed.canCompare).toBe(false);
  });

  it('moves the line in steps and keeps it inside the preview', async () => {
    await fresh();
    ed.setProp(somePart().name, 'pos', '0.3 0.3');
    ed.setCompare(true);
    ed.nudgeCompare(0.1);
    expect(ed.compareAt).toBeCloseTo(0.6);
    ed.nudgeCompare(1);
    expect(ed.compareAt).toBe(1);
    ed.nudgeCompare(-5);
    expect(ed.compareAt).toBe(0);
    ed.setCompare(false);
    // A new compare starts in the middle again.
    ed.setCompare(true);
    expect(ed.compareAt).toBe(0.5);
    ed.setCompare(false);
  });

  it('draws the saved side with the same rules as the preview', async () => {
    await fresh();
    const el = somePart();
    ed.setProp(el.name, 'pos', '0.31 0.32');
    ed.setCompare(true);
    const draw = (res = ed.res!, project = ed.project!) => {
      const carousel = carouselFor(res, project, ed.env, ed.settings.system, ed.previewSystems, ed.gameSystems);
      const exprEnv = exprEnvFor(res, project, ed.env, carousel, ed.settings.system, 'system');
      return drawnParts({ res, project, env: ed.env, view: 'system', splash: null, exprEnv, hidden: {} });
    };
    const now = draw();
    const before = draw(ed.savedRes!, ed.savedProject!);
    expect(now.map((e) => e.name)).toEqual(before.map((e) => e.name));
    expect(now.find((e) => e.name === el.name)!.props.get('pos')!.value).toBe('0.31 0.32');
    // Parts hidden with the eye in Layers aren't drawn on either side.
    const hidden = drawnParts({ res: ed.savedRes!, project: ed.savedProject!, env: ed.env, view: 'system', splash: null, exprEnv: exprEnvFor(ed.savedRes!, ed.savedProject!, ed.env, carouselFor(ed.savedRes!, ed.savedProject!, ed.env, ed.settings.system, ed.previewSystems, ed.gameSystems), ed.settings.system, 'system'), hidden: { [el.name]: true } });
    expect(hidden.some((e) => e.name === el.name)).toBe(false);
    ed.setCompare(false);
  });

  it('leaves out a part added since the save on the saved side', async () => {
    const p = await fresh();
    const entry = p.entry!;
    ed.project!.setSource(entry, entry.src.replace('<view name="system">', '<view name="system">\n<image name="ccsCompareTest"><pos>0.1 0.1</pos><size>0.1 0.1</size><path>./missing.png</path></image>'));
    ed.rev++;
    expect(ed.res!.views.get('system')?.elements.has('ccsCompareTest')).toBe(true);
    ed.setCompare(true);
    expect(ed.savedRes!.views.get('system')?.elements.has('ccsCompareTest')).toBe(false);
    ed.setCompare(false);
  });
});
