// Changes for the chat panel (#3): one request is one undo step whatever happens, a tool finishes
// whole or changes nothing, and the user always comes first.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
const fontsWork = (cmd: string, args: Record<string, unknown>) => (cmd === 'download_font' ? `_inc/fonts/${args.fileName}` : null);
let respond: (cmd: string, args: Record<string, unknown>) => unknown = fontsWork;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    return respond(cmd, args);
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('../editor.svelte');
const { AI_PER_MINUTE, runAi } = await import('./ai');
const { ThemeProject } = await import('../theme/project');
const { nodeFs } = await import('../theme/nodefs');
const { appliedDesign } = await import('../theme/presets');
const { prefs } = await import('../prefs.svelte');
const { run: lane, running } = await import('../ai/lane');
type AiOptions = import('./ai').AiOptions;

const LABEL = '“cozy autumn arcade”';
const options = (id = 'r1', ms = 20_000): AiOptions => ({ expiresAt: Date.now() + ms, client: 'ChannelCraft', request: { id, label: LABEL } });
const chat = (tool: string, args: unknown = {}, o = options()) => runAi(ed, tool, args, o);
const app = (tool: string, args: unknown = {}, ms = 20_000) => runAi(ed, tool, args, { expiresAt: Date.now() + ms, client: 'Test' });
async function done(work: ReturnType<typeof runAi>) {
  const r = await work;
  expect(r.ok, r.result.text).toBe(true);
  return JSON.parse(r.result.text) as { changed?: boolean; label?: string };
}
async function refused(work: ReturnType<typeof runAi>) {
  const r = await work;
  expect(r.ok, r.result.text).toBe(false);
  return r.result.text;
}
const src = () => [...ed.project!.files.values()].map((f) => f.src).join('\n');
const labels = () => ed.undoStack.map((e) => e.label);
const mine = (opacity: string) => ed.setProps('ccs_title', { opacity });
/** A request that notes who took over. */
function request(id = 'r1') {
  const why: string[] = [];
  ed.chatRun = { id, takeOver: (w) => void why.push(w) };
  return why;
}

beforeEach(async () => {
  respond = fontsWork;
  const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.closeTheme();
  await ed.artBack;
  Object.assign(ed, { project: p, screenFile: 'theme.xml', view: 'detailed', selection: [], consoleOnly: false, gameOnly: false, locked: {}, aiTimes: [], aiLost: false });
  ed.changedArt.clear();
  ed.backedUp.clear();
  ed.uncover();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.view = 'detailed';
  ed.clearHistory();
  ed.toast = null;
  calls.length = 0;
});
afterEach(() => {
  ed.chatRun = null;
  ed.onDropped = null;
  ed.onUndoDropped = null;
  ed.onWentBack = null;
  ed.dragging = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('one request, one step', () => {
  it('joins every tool at once, and leaves the user’s steps alone', async () => {
    mine('0.9');
    const before = src();
    await done(chat('set_colors', { accent: '12AB34' }));
    expect(labels().slice(1)).toEqual([LABEL]);
    await done(chat('set_look', { transition: 'fade', depth: 'strong' }));
    await done(chat('change_part', { screen: 'detailed', part: 'ccs_title', x: 5 }));
    expect(ed.undoStack.length).toBe(2);
    expect(ed.undoStack.at(-1)).toMatchObject({ label: LABEL, by: 'ai', req: 'r1' });
    const after = src();
    mine('0.4');
    expect(ed.undoStack.length).toBe(3);
    expect(ed.undoStack.at(-1)!.req).toBeUndefined();
    ed.undo(true);
    ed.undo(true);
    expect(src()).toBe(before);
    ed.redo(true);
    expect(src()).toBe(after);
    expect(ed.undoStack.at(-1)).toMatchObject({ by: 'ai', req: 'r1' });
  });

  it('a later tool that changes nothing says so, and joins nothing of the user’s', async () => {
    mine('0.9');
    ed.setThemeTransition('slide');
    await done(chat('set_look', { transition: 'fade' }));
    const step = ed.undoStack.at(-1);
    expect(await done(chat('set_look', { transition: 'fade' }))).toMatchObject({ changed: false });
    expect(ed.undoStack.length).toBe(3);
    expect(ed.undoStack.at(-1)).toBe(step);
  });

  it('keeps two requests, and an outside app’s change, apart', async () => {
    await done(app('set_look', { transition: 'slide' }));
    await done(chat('set_look', { transition: 'fade' }));
    await done(chat('set_look', { transition: 'instant' }, options('r2')));
    expect(ed.undoStack.map((e) => e.req)).toEqual([undefined, 'r1', 'r2']);
  });

  it('never merges typing-like edits of another request into a step', () => {
    ed.aiUntil = Infinity;
    const as = (req: string | undefined, opacity: string) => {
      ed.aiReq = req;
      ed.as('ai', () => ed.setProps('ccs_title', { opacity }, 'same'));
      ed.aiReq = undefined;
    };
    as('r1', '0.9');
    as('r1', '0.8');
    as('r2', '0.7');
    as(undefined, '0.6');
    expect(ed.undoStack.map((e) => e.req)).toEqual(['r1', 'r2', undefined]);
  });

  it('leaves no step when it all comes to nothing, and what could be redone stays', async () => {
    mine('0.9');
    ed.setThemeTransition('slide');
    ed.undo(true);
    const { undoStack, redoStack } = ed;
    const before = src();
    await done(chat('set_look', { transition: 'fade' }));
    expect(ed.redoStack).toEqual([]);
    await done(chat('set_look', { transition: 'default' }));
    // Written differently is a change; the exact same text isn't.
    expect(src()).toBe(before);
    expect(ed.undoStack).toEqual(undoStack);
    expect(ed.redoStack).toEqual(redoStack);
    expect(ed.requestStep('r1')).toBe('gone');
    expect(ed.hasUnsavedAi).toBe(false);
    ed.redo(true);
    expect(ed.themeTransition).toBe('slide');
    // It can go on after that.
    await done(chat('set_look', { transition: 'fade' }));
    expect(ed.requestStep('r1')).toBe('done');
  });

  it('works with a full history', async () => {
    for (let i = 0; i < 205; i++) ed.setThemeTransition(i % 2 ? 'fade' : 'instant');
    expect(ed.undoStack.length).toBe(200);
    const before = src();
    await done(chat('set_look', { transition: 'slide', depth: 'strong' }));
    await done(chat('set_colors', { accent: '12AB34' }));
    expect(ed.undoStack.filter((e) => e.req).length).toBe(1);
    expect(ed.undoStack.filter((e) => !e.req).length).toBeGreaterThan(190);
    ed.undo(true);
    expect(src()).toBe(before);
  });

  it('joins nothing when the mark is gone', () => {
    mine('0.9');
    const mark = ed.undoStack.at(-1);
    ed.undo(true);
    ed.redo(true);
    ed.setThemeTransition('fade');
    const steps = ed.undoStack;
    ed.joinSince(mark, 'everything');
    expect(ed.undoStack).toBe(steps);
  });

  it('keeps the usual number of automatic versions', async () => {
    await done(chat('apply_design', { design: 'cinema' }));
    await done(chat('set_colors', { accent: '12AB34' }));
    await done(chat('apply_design', { design: 'neon' }));
    await done(chat('apply_design', { design: 'cinema' }));
    expect(ed.undoStack.length).toBe(1);
    // Before the first design, and with the color that is in no version yet.
    expect(calls.filter((c) => c.cmd === 'keep_version').length).toBe(2);
  });

  it('says where the step is, and undoes or redoes it only at the top', async () => {
    expect(ed.requestStep('r1')).toBe('gone');
    expect(ed.undoRequest('r1')).toBe(false);
    const before = src();
    await done(chat('set_look', { transition: 'fade' }));
    expect(ed.requestStep('r1')).toBe('done');
    mine('0.9');
    expect(ed.requestStep('r1')).toBe('done-below');
    expect(ed.undoRequest('r1')).toBe(false);
    expect(ed.undoStack.length).toBe(2);
    ed.undo(true);
    expect(ed.undoRequest('r1')).toBe(true);
    expect(src()).toBe(before);
    expect(ed.requestStep('r1')).toBe('undone');
    expect(ed.redoRequest('r1')).toBe(true);
    expect(ed.requestStep('r1')).toBe('done');
    ed.jumpTo(0);
    ed.redo(true);
    ed.jumpTo(0);
    expect(ed.requestStep('r1')).toBe('undone');
    mine('0.8');
    expect(ed.requestStep('r1')).toBe('gone');
    expect(ed.redoRequest('r1')).toBe(false);
    // Undone together with an older step.
    await done(chat('set_look', { transition: 'fade' }));
    ed.jumpTo(0);
    expect(ed.requestStep('r1')).toBe('undone-below');
    expect(ed.redoRequest('r1')).toBe(false);
  });

  it('does neither while a tool runs', async () => {
    await done(chat('set_look', { transition: 'fade' }));
    ed.aiWorking = 'Change colors';
    expect(ed.undoRequest('r1')).toBe(false);
    expect(ed.requestStep('r1')).toBe('done');
    ed.aiWorking = null;
  });
});

describe('a tool finishes whole or changes nothing', () => {
  const TEXT = 'This took too long and was undone; nothing was changed.';

  /** Stops once the design is in, before its moving background. */
  function stopHalfway(stop: () => void) {
    vi.stubGlobal('VideoEncoder', class {});
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.spyOn(ed, 'makeMovingFile').mockImplementation(async () => {
      expect(appliedDesign(ed.project!, 'system')?.id).toBe('cinema');
      stop();
      return './_inc/ccs/moving/x.webm';
    });
  }

  it('undoes a design stopped before its moving background, and nothing before it', async () => {
    mine('0.9');
    ed.addElement('text');
    ed.undo(true);
    await done(chat('set_look', { transition: 'fade' }));
    const { undoStack, redoStack } = ed;
    const before = src();
    const o = options();
    stopHalfway(() => (o.expiresAt = ed.aiUntil = 0));
    expect(await refused(chat('apply_design', { design: 'cinema', moving_background: 'waves' }, o))).toBe(TEXT);
    expect(src()).toBe(before);
    expect(ed.undoStack).toBe(undoStack);
    expect(ed.redoStack).toBe(redoStack);
    expect(ed.requestStep('r1')).toBe('done');
    expect(ed).toMatchObject({ aiWorking: null, aiBy: null, view: 'detailed' });
  });

  it('leaves an outside app’s half as it was: kept, with a warning', async () => {
    stopHalfway(() => (ed.aiUntil = 0));
    const r = await app('apply_design', { design: 'cinema', moving_background: 'waves' });
    expect(r.ok).toBe(true);
    expect(r.result.text).toContain('left out');
    expect(ed.undoStack.length).toBe(1);
  });

  it('says it is undone when time runs out, and that stays true if it still ends well', async () => {
    let got = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const before = src();
    expect(await refused(chat('change_part', { screen: 'detailed', part: 'ccs_title', font: 'bangers' }, options('r1', 150)))).toBe(TEXT);
    expect(ed.aiBy).toBe('chat');
    respond = fontsWork;
    got();
    await vi.waitFor(() => expect(ed.aiWorking).toBeNull());
    expect(src()).toBe(before);
    expect(ed.undoStack).toEqual([]);
  });

  it('stops one still waiting for the user', async () => {
    ed.dragging = true;
    const o = options();
    const work = chat('set_look', { transition: 'fade' }, o);
    await new Promise((r) => setTimeout(r, 150));
    o.expiresAt = 0;
    expect(await refused(work)).toMatch(/nothing was changed|user is changing/);
    expect(ed.undoStack).toEqual([]);
  });
});

describe('the user comes first', () => {
  it('ends the request at an edit, undo, jump, save or slow action, which goes ahead', async () => {
    const start = src();
    const actions: [string, () => unknown, () => void][] = [
      ['edit', () => mine('0.3'), () => expect(ed.undoStack.map((e) => e.req)).toEqual(['r1', undefined])],
      ['undo', () => ed.undo(), () => expect(src()).toBe(start)],
      ['jump', () => ed.jumpTo(0), () => expect(src()).toBe(start)],
      ['slow', () => ed.setDepth('strong'), () => expect(ed.undoStack.length).toBe(2)],
      ['save', () => ed.save(), () => expect(ed.dirtyCount).toBe(0)],
    ];
    for (const [name, act, then] of actions) {
      const why = request();
      await done(chat('set_look', { transition: 'fade' }));
      await done(chat('set_colors', { accent: '12AB34' }));
      expect(why, name).toEqual([]);
      await act();
      expect(why[0], name).toBe('edit');
      then();
      ed.jumpTo(0);
      ed.clearHistory();
      ed.chatRun = null;
    }
  });

  it('goes on while they only look around', async () => {
    const why = request();
    await done(chat('set_look', { transition: 'fade' }));
    ed.showScreen({ view: 'system', file: 'theme.xml' });
    ed.selection = [];
    ed.settings.ratio = '4/3';
    ed.settings.ratio = '16/9';
    expect(why).toEqual([]);
  });

  it('holds the user while a tool runs, in the chat’s own words, and doesn’t end the request', async () => {
    const why = request();
    let got = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const work = chat('change_part', { screen: 'detailed', part: 'ccs_title', font: 'bangers' });
    await vi.waitFor(() => expect(calls.some((c) => c.cmd === 'download_font')).toBe(true));
    expect(ed.aiBy).toBe('chat');
    mine('0.3');
    expect(ed.toast?.text).toMatch(/^The AI is changing/);
    respond = fontsWork;
    got();
    await done(work);
    expect(why).toEqual([]);
    expect(ed.aiBy).toBeNull();
    expect(ed.undoStack.length).toBe(1);
  });

  it('ends with the theme: closed, reloaded, replaced or gone back', async () => {
    const dir = ed.project!.dir;
    let why = request();
    ed.closeTheme();
    expect(why).toEqual(['closed']);
    expect(ed.chatRun).toBeNull();
    await ed.artBack;
    for (const act of [() => ed.reloadFromDisk(), () => ed.openTheme(dir), () => ed.goBack('x.zip', 'a version')]) {
      ed.project = await ThemeProject.load(dir, nodeFs);
      ed.rev++;
      const next = await ThemeProject.load(dir, nodeFs);
      vi.spyOn(ThemeProject, 'load').mockResolvedValueOnce(next);
      respond = (cmd) => {
        if (cmd === 'go_back') throw 'no such version';
        return cmd === 'open_project' ? { recovered: null } : null;
      };
      why = request();
      await act();
      expect(why.at(-1), String(act)).toBe('closed');
      expect(ed.chatRun).toBeNull();
      vi.restoreAllMocks();
    }
  });

  it('a chat tool running when the theme closes counts for nothing', async () => {
    const why = request();
    let got = () => {};
    respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
    const work = chat('change_part', { screen: 'detailed', part: 'ccs_title', font: 'bangers' });
    await vi.waitFor(() => expect(calls.some((c) => c.cmd === 'download_font')).toBe(true));
    ed.closeTheme();
    respond = fontsWork;
    got();
    expect(await refused(work)).toContain('closed');
    expect(why).toEqual(['closed']);
    expect(ed).toMatchObject({ aiBy: null, aiWorking: null, undoStack: [] });
  });

  it('a hung tool lets go of the next theme as soon as its own is closed or replaced', async () => {
    const dir = ed.project!.dir;
    const project = () => ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    for (const [who, go] of [['chat', 'close'], ['app', 'close'], ['chat', 'replace'], ['app', 'replace']] as const) {
      ed.closeTheme();
      await ed.artBack;
      ed.project = await project();
      ed.rev++;
      respond = fontsWork;
      await ed.applyStarter({ design: 'magazine', artFrom: null });
      calls.length = 0;
      let got = () => {};
      respond = (cmd, a) => (cmd === 'download_font' ? new Promise((r) => (got = () => r(fontsWork(cmd, a)))) : null);
      const o: AiOptions = { expiresAt: Date.now() + 60_000, client: 'Test', ...(who === 'chat' ? { request: { id: 'r1', label: LABEL } } : {}) };
      let answered = false;
      const work = lane(who, () => runAi(ed, 'apply_design', { design: 'cinema' }, o)).finally(() => (answered = true));
      await vi.waitFor(() => expect(calls.some((c) => c.cmd === 'download_font')).toBe(true));
      // While its own theme is open it keeps the editor and the lane.
      const next = lane('app', () => runAi(ed, 'set_look', { transition: 'fade' }, { expiresAt: Date.now() + 5000, client: 'Test' }));
      await new Promise((r) => setTimeout(r, 200));
      expect(answered).toBe(false);
      expect(running()).toBe(who);
      expect(ed.aiWorking).not.toBeNull();
      const other = await project();
      if (go === 'close') {
        ed.closeTheme();
        ed.project = other;
        ed.rev++;
      } else {
        const load = vi.spyOn(ThemeProject, 'load').mockResolvedValueOnce(other);
        const usual = respond;
        respond = (cmd, a) => (cmd === 'open_project' ? { recovered: null } : usual(cmd, a));
        await ed.openTheme(dir);
        load.mockRestore();
      }
      expect(await refused(work)).toContain('closed');
      // Also the next change, though the download still goes on.
      await done(next);
      expect(running()).toBeNull();
      expect(ed).toMatchObject({ aiWorking: null, slowActions: 0 });
      const steps = ed.undoStack;
      const before = src();
      const mineToo = ed.keepVersion('mine');
      expect(ed.slowActions).toBe(1);
      respond = fontsWork;
      got();
      await mineToo;
      await new Promise((r) => setTimeout(r, 50));
      // What came of it after all changed nothing, and the count is right again.
      expect(ed.undoStack).toBe(steps);
      expect(src()).toBe(before);
      expect(ed).toMatchObject({ aiWorking: null, slowActions: 0 });
    }
  });

  it('a change that waits for its theme to open isn’t taken for one about a closed theme', async () => {
    const dir = ed.project!.dir;
    const next = await ThemeProject.load(dir, nodeFs);
    ed.closeTheme();
    await ed.artBack;
    let open = () => {};
    respond = (cmd) => (cmd === 'open_project' ? new Promise((r) => (open = () => r({ recovered: null }))) : null);
    vi.spyOn(ThemeProject, 'load').mockResolvedValueOnce(next);
    const opening = ed.openTheme(dir);
    const work = app('set_look', { transition: 'fade' });
    await vi.waitFor(() => expect(calls.some((c) => c.cmd === 'open_project')).toBe(true));
    open();
    await opening;
    await done(work);
    expect(ed.themeTransition).toBe('fade');
  });

  it('doesn’t autosave during a request, before or between its tools, but keeps recovery copies', async () => {
    const save = vi.spyOn(ed, 'save').mockResolvedValue(undefined);
    const { autosaveMinutes, keepRecovery } = prefs.v;
    vi.useFakeTimers();
    try {
      prefs.v.autosaveMinutes = 1;
      prefs.v.keepRecovery = true;
      ed.lastSave = Date.now();
      ed.startAutosave();
      mine('0.9');
      const why = request();
      await vi.advanceTimersByTimeAsync(130_000);
      expect(save).not.toHaveBeenCalled();
      expect(calls.some((c) => c.cmd === 'save_recovery')).toBe(true);
      await done(chat('set_look', { transition: 'fade' }, options('r1', 600_000)));
      await vi.advanceTimersByTimeAsync(130_000);
      expect(save).not.toHaveBeenCalled();
      expect(why).toEqual([]);
      // Undone and ended: the user's own edit is saved as always.
      ed.undo(true);
      ed.chatRun = null;
      await vi.advanceTimersByTimeAsync(40_000);
      expect(save).toHaveBeenCalled();
    } finally {
      clearInterval(ed.autosaveTimer);
      Object.assign(prefs.v, { autosaveMinutes, keepRecovery });
    }
  });
});

describe('beside the apps outside', () => {
  it('has no limit per minute, and doesn’t use up theirs', async () => {
    for (let i = 0; i <= AI_PER_MINUTE; i++) await done(chat('set_look', { transition: i % 2 ? 'slide' : 'fade' }));
    expect(ed.aiTimes).toEqual([]);
    ed.aiTimes = Array(AI_PER_MINUTE).fill(Date.now());
    await done(chat('set_look', { transition: 'instant' }));
    expect(await refused(app('set_look', { transition: 'fade' }))).toContain('in a minute');
  });

  it('shows no message of its own', async () => {
    await done(chat('set_look', { transition: 'fade' }));
    expect(ed.toast).toBeNull();
    await done(app('set_look', { transition: 'slide' }));
    expect(ed.toast?.text).toMatch(/^AI: /);
  });

  it('refuses their changes at once during a request, and lets them read', async () => {
    request();
    ed.dragging = true;
    const from = Date.now();
    expect(await refused(app('set_look', { transition: 'fade' }))).toContain('own AI');
    expect(Date.now() - from).toBeLessThan(1000);
    ed.dragging = false;
    expect(await refused(app('undo_change'))).toContain('own AI');
    await done(app('get_theme'));
    await done(chat('set_look', { transition: 'fade' }));
  });

  it('also refuses one that was waiting when the request began', async () => {
    ed.dragging = true;
    const work = app('set_look', { transition: 'fade' });
    await new Promise((r) => setTimeout(r, 150));
    request();
    expect(await refused(work)).toContain('own AI');
  });

  it('undo_change leaves a chat request alone, and doesn’t tell what the user asked', async () => {
    await done(chat('set_look', { transition: 'fade' }));
    const says = await refused(app('undo_change'));
    expect(says).toContain('only the user can undo it');
    expect(says).not.toContain('autumn');
    expect(ed.requestStep('r1')).toBe('done');
    expect((await app('get_theme')).result.text).not.toContain('autumn');
  });
});

describe('requests that go with an unsaved theme', () => {
  let dropped: [string, string[]][] = [];
  let undoDropped: [string, string[]][] = [];
  let back: string[] = [];
  const look = (id: string, transition: string) => done(chat('set_look', { transition }, options(id)));
  beforeEach(() => {
    dropped = [];
    ed.onDropped = (...a) => void dropped.push(a);
    undoDropped = [];
    ed.onUndoDropped = (...a) => void undoDropped.push(a);
    back = [];
    ed.onWentBack = (d) => void back.push(d);
  });

  it('are told as back when only their undo was not saved', async () => {
    const { dir } = ed.project!;
    await look('r1', 'fade');
    await ed.save();
    ed.undo(true);
    ed.closeTheme();
    expect(dropped).toEqual([]);
    expect(undoDropped).toEqual([[dir, ['r1']]]);
  });

  it('are told when it is closed: only those whose step was not saved', async () => {
    const { dir } = ed.project!;
    await look('r1', 'fade');
    await ed.save();
    await look('r2', 'slide');
    mine('0.4');
    await look('r3', 'instant');
    await look('r4', 'fade');
    ed.undo(true);
    expect(dropped).toEqual([]);
    ed.closeTheme();
    expect(dropped).toEqual([[dir, ['r2', 'r3', 'r4']]]);
    // Once.
    ed.closeTheme();
    expect(dropped.length).toBe(1);
  });

  it('are not told when all of it was saved, also after undo and redo', async () => {
    await look('r1', 'fade');
    ed.undo(true);
    ed.redo(true);
    await ed.save();
    ed.undo(true);
    ed.redo(true);
    ed.closeTheme();
    expect(dropped).toEqual([]);
  });

  it('go by the last save, not an earlier one', async () => {
    const { dir } = ed.project!;
    await look('r1', 'fade');
    await ed.save();
    ed.undo(true);
    await ed.save();
    ed.redo(true);
    // Not in the saved theme any more, so autosave waits too.
    expect(ed.hasUnsavedAi).toBe(true);
    ed.closeTheme();
    expect(dropped).toEqual([[dir, ['r1']]]);
  });

  it('count when their step was pushed out of the history, until a save', async () => {
    const { dir } = ed.project!;
    const push = () => {
      for (let i = 0; i < 201; i++) ed.setThemeTransition(i % 2 ? 'fade' : 'instant');
    };
    await look('r1', 'fade');
    push();
    expect(ed.requestStep('r1')).toBe('gone');
    await ed.save();
    await look('r2', 'slide');
    push();
    ed.closeTheme();
    expect(dropped).toEqual([[dir, ['r2']]]);
  });

  it('are told when it is read from disk again, replaced, or taken back to a version, but not when that fails', async () => {
    const { dir } = ed.project!;
    for (const [how, act] of [['reload', () => ed.reloadFromDisk()], ['replace', () => ed.openTheme(dir)], ['back', () => ed.goBack('x.zip', 'a version')], ['fails', () => ed.goBack('x.zip', 'a version')]] as const) {
      dropped = [];
      back = [];
      respond = fontsWork;
      await look('r1', ed.themeTransition === 'fade' ? 'slide' : 'fade');
      const next = await ThemeProject.load(dir, nodeFs);
      const load = vi.spyOn(ThemeProject, 'load').mockResolvedValueOnce(next);
      respond = (cmd) => {
        if (cmd === 'go_back' && how === 'fails') throw 'no such version';
        return cmd === 'open_project' ? { recovered: null } : cmd === 'go_back' ? { path: 'before.zip' } : null;
      };
      await act();
      load.mockRestore();
      expect(dropped, how).toEqual(how === 'fails' ? [] : [[dir, ['r1']]]);
      expect(back, how).toEqual(how === 'back' ? [dir] : []);
      expect(ed.requestStep('r1'), how).toBe(how === 'fails' ? 'done' : 'gone');
    }
  });
});
