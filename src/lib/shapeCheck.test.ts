// The editor's list for the preview's shape pill (#71): checked on the shape shown and on 16:9.
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

const THEME = `<theme>
  <formatVersion>7</formatVersion>
  <view name="system">
    <image name="lost" extra="true"><pos>1.2 0.5</pos><size>0.1 0.1</size><path>./art/bg.png</path></image>
    <image name="badge" extra="true"><pos>0.5 0.5</pos><pos if="\${screen.ratio} == '4/3'">1.2 0.5</pos><size>0.1 0.1</size><path>./art/bg.png</path></image>
  </view>
</theme>`;

async function open() {
  const dir = join(mkdtempSync(join(tmpdir(), 'ccs-shape-ed-')), 'themes', 'test');
  mkdirSync(join(dir, 'art'), { recursive: true });
  writeFileSync(join(dir, 'theme.xml'), THEME);
  writeFileSync(join(dir, 'art', 'bg.png'), 'x');
  ed.project = await ThemeProject.load(dir, nodeFs);
  ed.screenFile = 'theme.xml';
  ed.view = 'system';
  ed.rev++;
}

describe("the editor's list for another TV shape", () => {
  it('is empty on 16:9, and on 4:3 holds only what 16:9 lacks', async () => {
    await open();
    ed.settings.ratio = '16/9';
    expect(ed.shapeAll).toEqual([]);
    expect(ed.healthAll.map((i) => i.element).sort()).toEqual(['lost']);
    ed.settings.ratio = '4/3';
    expect(ed.healthAll.map((i) => i.element).sort()).toEqual(['badge', 'lost']);
    expect(ed.shapeAll.map((i) => i.element)).toEqual(['badge']);
    // The preview stays on 4:3 while 16:9 is checked.
    expect(ed.settings.ratio).toBe('4/3');
  });

  it('leaves out what was ignored, but still counts it', async () => {
    await open();
    ed.settings.ratio = '4/3';
    const badge = ed.shapeAll[0];
    ed.ignoreHealth(badge);
    expect(ed.shapeIssues).toEqual([]);
    expect(ed.shapeAll).toHaveLength(1);
    ed.ignoreHealth(badge, false);
    expect(ed.shapeIssues).toHaveLength(1);
    ed.settings.ratio = '16/9';
  });

  it("shows again only this shape's ignored problems when asked from its list", async () => {
    await open();
    ed.settings.ratio = '4/3';
    const lost = ed.healthAll.find((i) => i.element === 'lost')!;
    const badge = ed.shapeAll[0];
    ed.ignoreHealth(lost);
    ed.ignoreHealth(badge);
    ed.unignoreHealth(ed.shapeAll.map((i) => i.key));
    expect(ed.shapeIssues.map((i) => i.element)).toEqual(['badge']);
    expect(ed.healthIssues.map((i) => i.element)).toEqual(['badge']);
    ed.unignoreHealth();
    expect(ed.healthIssues.map((i) => i.element).sort()).toEqual(['badge', 'lost']);
    ed.settings.ratio = '16/9';
  });

  it('fixes for 4:3 only from its list, as one undo step, leaving 16:9 as it was', async () => {
    await open();
    ed.settings.ratio = '4/3';
    const before = ed.project!.entry!.src;
    ed.healthShape = true;
    ed.fixAllHealth();
    const after = ed.project!.entry!.src;
    expect(after).toContain(`<pos if="\${screen.ratio} == '4/3'">0.9 0.5</pos>`);
    expect(after).toContain('<pos>0.5 0.5</pos>');
    expect(after).toContain('<pos>1.2 0.5</pos>');
    expect(ed.shapeAll).toEqual([]);
    ed.undo();
    expect(ed.project!.entry!.src).toBe(before);
    ed.healthShape = false;
    ed.settings.ratio = '16/9';
  });

  it("puts a part back to the shared value on 4:3 with Reset", async () => {
    await open();
    ed.settings.ratio = '4/3';
    const def = ed.res!.views.get('system')!.elements.get('badge')!.props.get('pos')!;
    ed.clearShapeValue(def);
    expect(ed.project!.entry!.src).not.toContain('screen.ratio');
    expect(ed.res!.views.get('system')!.elements.get('badge')!.props.get('pos')!.value).toBe('0.5 0.5');
    ed.settings.ratio = '16/9';
  });
});
