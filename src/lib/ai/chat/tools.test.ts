// What the AI in the chat panel is told (#3): the lists fit the tools there are and the app's own choices.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => null, convertFileSrc: (p: string) => p }));
const { instructions, isChange, timeLimit, titleOf, toolsFor } = await import('./tools');
const { default: toolList } = await import('../tools.json');
const { ed } = await import('../../editor.svelte');
const { runAi } = await import('../../editor/ai');
const { ThemeProject } = await import('../../theme/project');
const { nodeFs } = await import('../../theme/nodefs');

type Schema = { properties: Record<string, { enum?: string[] }>; required?: string[] };
const videos = () => {
  vi.stubGlobal('VideoEncoder', class {});
  vi.stubGlobal('OffscreenCanvas', class {});
};
const names = (c: Parameters<typeof toolsFor>[0]) => toolsFor(c).map((t) => t.name);
const schema = (tools: ReturnType<typeof toolsFor>, name: string) => tools.find((t) => t.name === name)!.inputSchema as unknown as Schema;
const real = (name: string) => toolList.tools.find((t) => t.name === name)!.inputSchema as unknown as Schema;
afterEach(() => vi.unstubAllGlobals());

describe('the full list', () => {
  it('has every tool but undo_change, and see_screen only when allowed', () => {
    const all = toolList.tools.map((t) => t.name).filter((n) => n !== 'undo_change');
    expect(names({ small: false, see: true, menu: false })).toEqual(all);
    expect(all).toHaveLength(15);
    expect(names({ small: false, see: false, menu: false })).toEqual(all.filter((n) => n !== 'see_screen'));
    for (const t of toolsFor({ small: false, see: true, menu: false })) expect(t).toEqual({ name: t.name, description: expect.any(String), inputSchema: real(t.name) });
  });

  it('leaves out what a theme with RetroBat menu options refuses', () => {
    const tools = toolsFor({ small: false, see: true, menu: true });
    expect(tools.map((t) => t.name)).not.toEqual(expect.arrayContaining(['apply_design']));
    expect(tools.some((t) => ['set_layout', 'set_moving_background'].includes(t.name))).toBe(false);
    expect(Object.keys(schema(tools, 'set_look').properties)).toEqual(['motion', 'tile_style', 'transition']);
  });
});

describe('the short list', () => {
  it('has the five tools, and see_screen only when allowed', () => {
    const five = ['apply_design', 'set_layout', 'set_colors', 'set_look', 'set_sound'];
    expect(names({ small: true, see: false, menu: false })).toEqual(five);
    expect(names({ small: true, see: true, menu: false })).toEqual([...five, 'see_screen']);
    expect(names({ small: true, see: false, menu: true })).toEqual(['set_colors', 'set_look', 'set_sound']);
    expect(Object.keys(schema(toolsFor({ small: true, see: false, menu: true }), 'set_look').properties)).toEqual(['motion']);
  });

  it('uses only fields there are, and needs those the tool needs', () => {
    videos();
    for (const t of toolsFor({ small: true, see: true, menu: false })) {
      const s = t.inputSchema as Schema;
      expect(Object.keys(real(t.name).properties)).toEqual(expect.arrayContaining(Object.keys(s.properties)));
      expect(s.required ?? []).toEqual(real(t.name).required ?? []);
    }
  });

  it('writes in exactly the choices the tools take', async () => {
    videos();
    ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    ed.rev++;
    const tools = toolsFor({ small: true, see: false, menu: false });
    const ids = async (kind: string) => (JSON.parse((await runAi(ed, 'list_choices', { kind }, { expiresAt: Date.now() + 5000, client: 'Test' })).result.text) as { choices: { id: string }[] }).choices.map((c) => c.id);
    const given = (tool: string, field: string) => schema(tools, tool).properties[field].enum;
    expect(given('apply_design', 'design')).toEqual(await ids('designs'));
    expect(given('apply_design', 'moving_background')).toEqual(await ids('moving_backgrounds'));
    expect(given('set_layout', 'layout')).toEqual([...(await ids('system_layouts')), ...(await ids('game_layouts'))]);
    expect(given('set_colors', 'palette')).toEqual(await ids('palettes'));
    expect(given('set_look', 'font_pair')).toEqual(await ids('font_pairs'));
    expect(given('set_look', 'badges')).toEqual(await ids('badges'));
    expect(given('set_sound', 'music')).toEqual(await ids('music'));
    expect(given('set_sound', 'scroll')).toEqual(await ids('scroll_sounds'));
  });

  it('offers no moving backgrounds where they cannot be made', () => {
    expect(schema(toolsFor({ small: true, see: false, menu: false }), 'apply_design').properties).not.toHaveProperty('moving_background');
  });

  it('stays small', () => {
    videos();
    const size = (small: boolean) => JSON.stringify(toolsFor({ small, see: true, menu: false })).length + instructions({ small, see: true, menu: false }).length;
    // About 4 characters a token: well within the 16384 and 32768 tokens a local model gets.
    expect(size(true)).toBeLessThan(8000);
    expect(size(false)).toBeLessThan(12_000);
  });
});

describe('the rest', () => {
  it('gives tools the same time as outside AI apps get', () => {
    const rust = readFileSync('src-tauri/src/connector/protocol.rs', 'utf8').match(/pub fn time_limit[\s\S]*?\n\}/)![0];
    const listed = new Map([...rust.matchAll(/((?:"\w+"\s*\|?\s*)+)=>\s*(\d+)/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((n) => [n[1], Number(m[2])] as const)));
    const looks = Number(rust.match(/only_looks\(name\) => (\d+)/)![1]);
    const other = Number(rust.match(/_ => (\d+)/)![1]);
    expect(listed.size).toBeGreaterThan(2);
    for (const t of toolList.tools) expect(timeLimit(t.name), t.name).toBe(1000 * (listed.get(t.name) ?? (t.annotations.readOnlyHint ? looks : other)));
  });

  it('has words for every tool', () => {
    for (const n of names({ small: false, see: true, menu: false })) expect(titleOf(n)).not.toBe('Working');
    expect(titleOf('constructor')).toBe('Working');
    expect([isChange('set_colors'), isChange('get_theme'), isChange('nothing')]).toEqual([true, false, false]);
  });

  it('mentions pictures and menu options only where they matter', () => {
    for (const small of [true, false]) {
      expect(instructions({ small, see: false, menu: false })).not.toMatch(/see_screen|menu choose/);
      expect(instructions({ small, see: true, menu: true })).toMatch(/menu choose[\s\S]*see_screen/);
    }
  });
});
