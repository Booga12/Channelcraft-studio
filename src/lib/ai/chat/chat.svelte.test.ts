// The chat panel's state (#3): the real loop, adapters and tools on a real theme, with the AI
// services played by the demo's stand-in (devmockChat.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
let answer: (cmd: string, args: Record<string, unknown>) => Promise<{ value: unknown } | undefined>;
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    onmessage: (e: unknown) => void = () => {};
  },
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push({ cmd, args });
    if (cmd === 'download_font') return `_inc/fonts/${args.fileName}`;
    return (await answer(cmd, args))?.value ?? null;
  },
  convertFileSrc: (p: string) => p,
}));
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });

import type { ChatStep } from '../../devmockChat';
const { mockChat } = await import('../../devmockChat');
const { boxKey, chat, CLAUDE_DEFAULT, doing, fits, modelLabel, onThisPc, placeName, portOf, result, stepLabel, summary } = await import('./chat.svelte');
const { ed } = await import('../../editor.svelte');
const { prefs } = await import('../../prefs.svelte');
const { ThemeProject } = await import('../../theme/project');
const { nodeFs } = await import('../../theme/nodefs');
await import('./loop');
await import('../../editor/ai');

let ai: ReturnType<typeof mockChat>['control'];
async function begin(start: string) {
  const m = mockChat(start, (c, e) => (c as { onmessage(e: unknown): void }).onmessage(e), 0);
  answer = m.answer;
  ai = m.control;
  await chat.load();
}
/** The starter theme, as if it were in `dir`. */
const STARTER = 'src-tauri/resources/starter-theme';
const theme = (dir: string) =>
  ThemeProject.load(dir, {
    listFiles: () => nodeFs.listFiles(STARTER),
    readXmlFiles: async () => (await nodeFs.readXmlFiles(STARTER)).map((x) => ({ ...x, path: `${dir}/${x.path.replace(/\\/g, '/').slice(STARTER.length + 1)}` })),
  });
const until = async (what: () => unknown) => {
  for (let i = 0; i < 1000 && !what(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(what()).toBeTruthy();
};
const over = () => until(() => !chat.running);
const colors = (accent: string): ChatStep => ({ calls: [{ name: 'set_colors', args: { accent } }] });
const src = () => [...ed.project!.files.values()].map((f) => f.src).join('\n');
const last = () => chat.turns.at(-1)!;
const mine = () => ed.setProps('ccs_title', { opacity: String(Math.random()) });
async function ask(text: string, ...steps: ChatStep[]) {
  ai.script(steps);
  expect(chat.send(text)).toBe(true);
  await over();
}
const firstWords = (n = -1) => JSON.stringify(ai.sent.at(n)!.body.messages);

const CLAUDE = { service: 'claude', address: null } as const;

let n = 0;
beforeEach(async () => {
  prefs.v.chatActions = 'simple';
  prefs.v.chatLocalSee = true;
  prefs.v.chatModels = {};
  await begin('off');
  ed.closeTheme();
  await ed.artBack;
  Object.assign(ed, { project: await theme(`C:/themes/t${++n}`), screenFile: 'theme.xml', view: 'detailed', selection: [], toast: null, consoleOnly: false, gameOnly: false, locked: {}, aiTimes: [], aiLost: false });
  ed.changedArt.clear();
  ed.backedUp.clear();
  ed.uncover();
  ed.rev++;
  await ed.applyStarter({ design: 'magazine', artFrom: null });
  ed.view = 'detailed';
  ed.clearHistory();
  ed.toast = null;
  chat.open = true;
  calls.length = 0;
});
afterEach(async () => {
  chat.stop();
  ai.next();
  await over();
  vi.restoreAllMocks();
});

describe('a request', () => {
  it('is one step however many tools it used, told from the tools’ own answers', async () => {
    await begin('claude');
    const before = src();
    await ask('Orange, then green', colors('FF8800'), colors('22AA66'), { text: 'I also saved it and made you a coffee.' });
    expect(last()).toMatchObject({ how: 'done', text: 'I also saved it and made you a coffee.', changed: true, done: ['Colors: accent'] });
    expect(summary(last())).toBe('Changed: Colors: accent.');
    expect(ed.undoStack.map((e) => e.label)).toEqual(['“Orange, then green”']);
    expect(ed.chatRun).toBeNull();
    expect(chat.after(last())).toBe('new');
    expect(chat.undo(last())).toBe(true);
    expect(src()).toBe(before);
    expect(chat.after(last())).toBe('undone');
    expect(chat.redo(last())).toBe(true);
    expect(src()).not.toBe(before);
    expect(chat.after(last())).toBe('new');
  });

  it('works in every service’s format', async () => {
    for (const s of ['local', 'claude', 'other']) {
      await begin(s);
      await ask(`With ${s}`, colors(`${10 + n}${s.length}0AB`.slice(0, 6)), { text: 'Done now.' });
      expect(last(), s).toMatchObject({ how: 'done', text: 'Done now.', changed: true });
    }
  });

  it('says that nothing was changed when the AI only claims it', async () => {
    await begin('claude');
    await ask('Try', { calls: [{ name: 'set_colors', args: { palette: 'no-such' } }] }, { text: 'I changed everything!' });
    expect(chat.after(last())).toBe('nothing');
    expect(summary(last())).toBe('Nothing was changed.');
    await ask('What can you do?', { text: 'I can change the colors.' });
    expect(summary(last())).toBe('Nothing was changed.');
    chat.open = false;
    await ask('And else?', { text: 'I changed it all!' });
    expect(ed.toast!.text).toBe('The AI has answered. Nothing was changed.');
  });

  it('Keep only puts the buttons away, and going on counts as keeping', async () => {
    await begin('claude');
    await ask('One', colors('FF8800'), { text: 'Ok.' });
    const save = vi.spyOn(ed, 'save');
    chat.keep(last());
    expect(chat.after(last())).toBe('kept');
    expect(save).not.toHaveBeenCalled();
    expect(ed.hasUnsavedAi).toBe(true);
    ed.undo(true);
    ed.redo(true);
    await ask('Two', colors('22AA66'), { text: 'Ok.' });
    await ask('Three', { text: 'Nothing to do.' });
    expect(chat.after(chat.turns[1])).toBe('kept');
    expect(chat.turns.map((t) => t.kept)).toEqual(['you', 'next', null]);
  });

  it('lets go of Undo after an edit of yours, and remembers what was undone', async () => {
    await begin('claude');
    await ask('One', colors('FF8800'), { text: 'Ok.' });
    mine();
    expect(chat.after(last())).toBe('earlier');
    expect(chat.undo(last())).toBe(false);
    ed.undo(true);
    ed.undo(true);
    chat.note();
    mine();
    expect(ed.requestStep(last().id)).toBe('gone');
    expect(chat.after(last())).toBe('undone-earlier');
    await ask('Two', { text: 'Ok.' });
    expect(firstWords()).toContain('The user undid this.');
  });

  it('can’t be kept or undone while a change is being made', async () => {
    await begin('claude');
    await ask('One', colors('FF8800'), { text: 'Ok.' });
    ed.aiWorking = 'Change colors';
    expect(chat.free).toBe(false);
    expect(chat.undo(last())).toBe(false);
    chat.keep(last());
    expect(last().kept).toBeNull();
    ed.aiWorking = null;
    expect(chat.undo(last())).toBe(true);
  });

  it('waits for what you had begun, and that is no taking over', async () => {
    await begin('claude');
    ai.script([colors('FF8800'), { text: 'Ok.' }]);
    ed.slowActions++;
    chat.send('One');
    await until(() => last().state === 'free');
    expect(ed.chatRun).toBeNull();
    mine();
    ed.slowActions--;
    await over();
    expect(last()).toMatchObject({ how: 'done', changed: true });
    expect(ed.undoStack.length).toBe(2);
  });
});

describe('ending a request early', () => {
  it('Stop keeps the finished tools as one step, and closes the connection', async () => {
    await begin('claude');
    ai.script([colors('FF8800'), { hold: 'start' }]);
    chat.send('One');
    await until(() => ai.sent.length === 2);
    chat.stop();
    expect(chat.stopping).toBe('now');
    await over();
    expect(ai.stopped).toHaveLength(1);
    expect(last()).toMatchObject({ how: 'stopped', changed: true });
    expect(summary(last())).toBe('Stopped. Done so far: Colors: accent.');
    expect(chat.after(last())).toBe('new');
  });

  it('Stop during a tool undoes that tool whole, and waits for it', async () => {
    await begin('claude');
    const before = src();
    let go = () => {};
    vi.spyOn(ed, 'backupQuietly').mockImplementation(() => new Promise((r) => (go = () => r(true))));
    ai.script([{ calls: [{ name: 'apply_design', args: { design: 'cinema' } }] }]);
    chat.send('One');
    await until(() => ed.aiBy === 'chat' && ed.aiWorking);
    chat.stop();
    await new Promise((r) => setTimeout(r, 60));
    expect(chat.running).toBe(true);
    go();
    await over();
    expect(ed.aiWorking).toBeNull();
    expect(src()).toBe(before);
    expect(last()).toMatchObject({ how: 'stopped', changed: false });
    expect(summary(last())).toBe('Stopped. Nothing was changed.');
  });

  it('stops while a model on this PC is still loading', async () => {
    await begin('local');
    const usual = answer;
    answer = (cmd, args) => (cmd === 'chat_prepare' ? new Promise(() => {}) : usual(cmd, args));
    chat.send('One');
    await until(() => calls.some((c) => c.cmd === 'chat_prepare'));
    expect(doing(last(), { stopping: chat.stopping, cold: chat.cold })).toBe('Starting the model. This can take a minute.');
    chat.stop();
    await over();
    expect(last().how).toBe('stopped');
    const id = calls.find((c) => c.cmd === 'chat_prepare')!.args.id;
    expect(calls).toContainEqual({ cmd: 'chat_stop', args: { id } });
    expect(ai.sent).toHaveLength(0);
  });

  it('your own edit between two tools goes ahead as a step of its own', async () => {
    await begin('claude');
    ai.script([colors('FF8800'), { hold: 'start' }]);
    chat.send('One');
    await until(() => ai.sent.length === 2);
    mine();
    await over();
    expect(last()).toMatchObject({ how: 'took-over', changed: true });
    expect(ed.undoStack.map((e) => e.by)).toEqual(['ai', undefined]);
    expect(chat.after(last())).toBe('earlier');
  });

  it('closing the theme ends it without a word or a change', async () => {
    await begin('claude');
    ai.script([colors('FF8800'), { hold: 'start' }]);
    chat.send('One');
    const turn = last();
    await until(() => ai.sent.length === 2);
    chat.open = false;
    ed.toast = null;
    ed.closeTheme();
    await over();
    expect(turn).toMatchObject({ how: 'closed', changed: false });
    expect(ed.toast).toBeNull();
    expect(chat.turns).toEqual([]);
  });

  it('an error says what is true of the theme, and Try again leaves one step', async () => {
    await begin('claude');
    await ask('One', colors('FF8800'), { problem: { kind: 'cutOff', text: 'The answer was cut off.' } });
    expect(summary(last())).toBe('The answer was cut off. Done so far: Colors: accent.');
    ai.script([colors('22AA66'), { text: 'Ok.' }]);
    expect(chat.retry(last())).toBe(true);
    await over();
    expect(chat.turns.map((t) => [t.asked, t.how])).toEqual([['One', 'done']]);
    expect(ed.undoStack).toHaveLength(1);
    await ask('Two', { problem: { kind: 'offline', text: 'Couldn’t reach Claude.' } });
    expect(summary(last())).toBe('Couldn’t reach Claude. Nothing was changed.');
  });

  it('Try again gives back what was done when the new try changes nothing', async () => {
    await begin('claude');
    const cut = { problem: { kind: 'cutOff', text: 'The answer was cut off.' } } as const;
    const offline = { problem: { kind: 'offline', text: 'Couldn’t reach Claude.' } } as const;
    await ask('One', colors('FF8800'), cut);
    const orange = src();
    // Again and again: still one request and one step, with the newest reason.
    for (let i = 0; i < 2; i++) {
      ai.script([offline]);
      expect(chat.retry(last())).toBe(true);
      expect(src()).not.toBe(orange);
      await over();
      expect(chat.turns).toHaveLength(1);
      expect(summary(last())).toBe('Couldn’t reach Claude. Done so far: Colors: accent.');
      expect([src() === orange, ed.undoStack.length, chat.after(last())]).toEqual([true, 1, 'new']);
    }
    // Also after Stop, and after New chat, which ends it too.
    ai.script([{ hold: 'start' }]);
    chat.retry(last());
    chat.stop();
    await over();
    expect(summary(last())).toBe('Stopped. Done so far: Colors: accent.');
    ai.next();
    await ask('Two', colors('22AA66'), cut);
    const green = src();
    ai.script([{ hold: 'start' }]);
    chat.retry(last());
    chat.newChat();
    await over();
    expect([src() === green, chat.turns.length]).toEqual([true, 0]);
  });

  it('Try again shows what was undone when an edit of yours came in between', async () => {
    await begin('claude');
    await ask('One', colors('FF8800'), { problem: { kind: 'cutOff', text: 'The answer was cut off.' } });
    ai.script([{ hold: 'start' }]);
    const asked = ai.sent.length;
    chat.retry(last());
    await until(() => ai.sent.length > asked);
    mine();
    await over();
    expect(chat.turns.map((t) => [t.how, chat.after(t)])).toEqual([['error', 'undone-earlier'], ['took-over', 'nothing']]);
  });

  it('closing the theme during a slow download frees the panel for the next theme at once', async () => {
    await begin('claude');
    const usual = answer;
    answer = (cmd, args) => (cmd === 'backup_theme' ? new Promise(() => {}) : usual(cmd, args));
    ai.script([{ calls: [{ name: 'apply_design', args: { design: 'cinema' } }] }]);
    vi.spyOn(ed, 'backupQuietly').mockImplementation(() => new Promise(() => {}));
    chat.send('One');
    await until(() => ed.aiBy === 'chat' && ed.aiWorking);
    ed.closeTheme();
    const start = Date.now();
    await over();
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('changes that were never saved', () => {
  it('are told as gone, to you and to the AI', async () => {
    await begin('claude');
    await ask('Orange please', colors('FF8800'), { text: 'Ok.' });
    const t = last();
    const { dir } = ed.project!;
    ed.closeTheme();
    ed.project = await theme(dir);
    expect(last()).toBe(t);
    expect(chat.after(t)).toBe('dropped');
    await ask('Next', { text: 'Ok.' });
    expect(firstWords()).toContain('The user undid this.');
  });

  it('are there again when only the undo was never saved', async () => {
    await begin('claude');
    await ask('Orange please', colors('FF8800'), { text: 'Ok.' });
    const t = last();
    const { dir } = ed.project!;
    await ed.save();
    expect(chat.undo(t)).toBe(true);
    ed.closeTheme();
    ed.project = await theme(dir);
    expect(chat.after(t)).toBe('over');
    await ask('Next', { text: 'Ok.' });
    expect(firstWords()).toContain('Orange please');
    expect(firstWords()).not.toContain('The user undid this.');
  });

  it('are neither claimed nor denied after going back to a version', async () => {
    await begin('claude');
    await ask('Orange please', colors('FF8800'), { text: 'Ok.' });
    const t = last();
    const { dir } = ed.project!;
    ed.closeTheme();
    ed.onWentBack!(dir);
    ed.project = await theme(dir);
    expect(chat.after(t)).toBe('past');
    await ask('Next', { text: 'Ok.' });
    expect(firstWords()).not.toContain('Orange please');
  });
});

describe('the message when the panel is closed', () => {
  it('comes at the end, with Undo', async () => {
    await begin('claude');
    const before = src();
    chat.open = false;
    await ask('One', colors('FF8800'), { text: 'Ok.' });
    expect(ed.toast).toMatchObject({ text: 'Changed: Colors: accent.', action: { label: 'Undo' } });
    ed.toast!.action!.run();
    expect(src()).toBe(before);
    ed.toast = null;
    chat.open = true;
    await ask('Two', colors('FF8800'), { text: 'Ok.' });
    expect(ed.toast).toBeNull();
  });
});

describe('the conversation', () => {
  it('is kept per theme, in memory only', async () => {
    await begin('claude');
    await ask('Secret wish', { text: 'Secret answer.' });
    chat.draft = 'Secret draft';
    const first = ed.project!;
    ed.project = await theme('C:/themes/another');
    expect([chat.turns.length, chat.draft]).toEqual([0, '']);
    ed.project = first;
    expect([chat.turns.length, chat.draft]).toEqual([1, 'Secret draft']);
    expect(JSON.stringify([...kept])).not.toContain('Secret');
    chat.newChat();
    expect(chat.turns).toEqual([]);
    chat.forgetTheme(first.dir);
    expect(chat.draft).toBe('');
  });

  it('sends earlier requests as short texts, and none of it after New chat', async () => {
    await begin('claude');
    await ask('First wish', colors('FF8800'), { text: 'Raw words of the AI.' });
    await ask('Second wish', { text: 'Ok.' });
    expect(firstWords()).toContain('First wish');
    expect(firstWords()).not.toMatch(/Raw words|tool_use/);
    chat.newChat();
    await ask('Third wish', { text: 'Ok.' });
    expect(firstWords()).not.toMatch(/First wish|Second wish/);
  });

  it('never takes words meant for one AI to another', async () => {
    await begin('local');
    await ask('For this PC only', { text: 'Ok.' });
    await chat.choose({ service: 'claude' });
    await chat.saveKey('made-up', CLAUDE);
    await ask('Online', { text: 'Ok.' });
    expect(firstWords()).not.toContain('For this PC only');
    expect(chat.turns.map((t) => t.asked)).toEqual(['Online']);
  });

  it('nor to the same service at another address', async () => {
    await begin('other');
    await ask('For the first one only', { problem: { kind: 'offline', text: 'x' } });
    ai.settings({ address: 'https://else.example.com/v1', hasKey: true });
    await chat.load();
    expect(chat.with).toBe('ai.example.com');
    expect(chat.retry(last())).toBe(false);
    await ask('More', { text: 'Ok.' });
    expect(firstWords()).not.toContain('For the first one only');
    expect(chat.with).toBeNull();
  });

  it('stays when you only look at the other choices', async () => {
    await begin('local');
    await ask('Keep me', { text: 'Ok.' });
    for (const service of ['claude', null, 'other', 'ollama'] as const) await chat.choose({ service });
    expect([chat.turns.length, chat.with]).toEqual([1, null]);
    await ask('More', { text: 'Ok.' });
    expect(firstWords()).toContain('Keep me');
  });

  it('ends when the AI was changed in another window, and puts your words back in the box', async () => {
    await begin('local');
    ai.script([colors('FF8800'), { text: 'Ok.' }]);
    chat.send('For this PC only');
    ai.settings({ service: 'claude', hasKey: true });
    await over();
    await until(() => chat.settings?.service === 'claude' && chat.draft);
    expect(ai.sent).toHaveLength(0);
    expect(chat.draft).toBe('For this PC only');
    expect(summary(last())).toBe('The AI was changed in Settings, so this request was ended. Nothing was changed.');
    expect(chat.with).toBe('Ollama');
    // Something typed meanwhile stays.
    ai.script([]);
    chat.send('Another');
    chat.draft = 'Typed since';
    ai.settings({ service: 'ollama' });
    await over();
    await until(() => chat.settings?.service === 'ollama');
    expect(chat.draft).toBe('Typed since');
  });

  it('doesn’t send a text that is too long, and keeps all of it', () => {
    chat.draft = 'x'.repeat(2001);
    chat.settings = { service: 'ollama', address: null, model: 'gemma4:12b', seePreview: false, hasKey: false };
    expect([chat.canSend, chat.send(), chat.draft.length]).toEqual([true, false, 2001]);
  });

  it('a change of AI here stops the request going on', async () => {
    await begin('claude');
    ai.script([{ hold: 'start' }]);
    chat.send('One');
    const turn = last();
    await until(() => ai.sent.length === 1);
    await chat.choose({ service: null });
    await over();
    expect(turn.how).toBe('stopped');
    expect(chat.on).toBe(false);
    expect(chat.send('More')).toBe(false);
  });
});

describe('what the AI gets', () => {
  const tools = () => (ai.sent.at(-1)!.body.tools as { name?: string; function?: { name: string } }[]).map((t) => t.name ?? t.function!.name);

  it('a short list and 16k on this PC, everything and 32k when asked for', async () => {
    await begin('local');
    await ask('One', { text: 'Ok.' });
    expect(tools()).toEqual(['apply_design', 'set_layout', 'set_colors', 'set_look', 'set_sound', 'see_screen']);
    prefs.v.chatActions = 'all';
    await ask('Two', { text: 'Ok.' });
    expect(tools()).toHaveLength(15);
    expect(ai.prepared).toEqual([16384, 32768]);
  });

  it('see_screen only when the switch is on', async () => {
    await begin('claude');
    await ask('One', { text: 'Ok.' });
    expect(tools()).not.toContain('see_screen');
    await chat.setSee(true);
    await ask('Two', { text: 'Ok.' });
    expect(tools()).toContain('see_screen');
  });

  it('turns the switch off when the model turns out not to understand pictures', async () => {
    await begin('claude');
    await chat.setSee(true);
    await ask('One', { problem: { kind: 'noPictures', text: 'x' } });
    await until(() => !chat.settings!.seePreview);
    await until(() => last().problem!.text.includes('is off now'));
  });
});

describe('choosing an AI', () => {
  it('begins off, and knows what is still missing', async () => {
    expect([chat.on, chat.missing]).toEqual([false, 'off']);
    await chat.choose({ service: 'claude' });
    expect(chat.settings).toMatchObject({ service: 'claude', model: CLAUDE_DEFAULT, seePreview: false });
    expect(chat.missing).toBe('key');
    expect(await chat.saveKey('made-up', CLAUDE)).toBeNull();
    expect(chat.missing).toBeNull();
    await chat.removeKey(CLAUDE);
    expect(chat.missing).toBe('key');
  });

  it('never keeps a key for another address than the one it was typed for', async () => {
    await begin('other');
    const old = { service: 'other', address: 'https://ai.example.com/v1' } as const;
    const next = { service: 'other', address: 'https://else.example.com/v1' } as const;
    const saved = () => calls.filter((c) => c.cmd === 'chat_save_key').map((c) => c.args.address);
    // The new address is on screen but not in use yet.
    expect((await chat.saveKey('made-up', next))!.text).toContain('wasn’t saved');
    // The address changes while the key is on its way.
    const changing = chat.choose({ service: 'other', address: next.address });
    expect(await chat.saveKey('made-up', old)).not.toBeNull();
    await changing;
    // Another service.
    expect(await chat.saveKey('made-up', CLAUDE)).not.toBeNull();
    expect(await chat.removeKey(old)).not.toBeNull();
    expect(saved()).toEqual([]);
    expect(await chat.saveKey('made-up', next)).toBeNull();
    // Changed in another window just now: it still goes to the address it was typed for.
    ai.settings({ address: old.address });
    expect(await chat.saveKey('made-up', next)).toBeNull();
    expect(saved()).toEqual([next.address, next.address]);
    // The usual port is said as well, or the app would take the one chosen last.
    await chat.choose({ service: 'lmstudio' });
    calls.length = 0;
    await chat.saveKey('made-up', { service: 'lmstudio', address: null });
    expect(saved()).toEqual(['1234']);
  });

  it('knows which addresses are on this PC', () => {
    for (const a of ['http://localhost:8080/v1', 'http://127.0.0.1/v1', 'http://[::1]:80/v1']) expect(onThisPc(a), a).toBe(true);
    for (const a of ['https://localhost-ai.example.com/v1', 'https://localhost.example.com', 'https://127.example.com', 'https://127.0.0.1.example.com', '', null]) expect(onThisPc(a), String(a)).toBe(false);
  });

  it('names the place and the port', () => {
    expect(placeName({ service: 'other', address: 'https://ai.example.com/v1' })).toBe('ai.example.com');
    expect(placeName({ service: 'lmstudio', address: 'http://127.0.0.1:5555' })).toBe('LM Studio on port 5555');
    expect([portOf('ollama', null), portOf('ollama', 'http://127.0.0.1:5555')]).toEqual([11434, 5555]);
  });

  it('shows a port that isn’t the usual one, and goes back to it', async () => {
    await begin('not-running');
    await chat.choose({ service: 'ollama', address: '5555' });
    expect((await chat.findLocal())[0]).toMatchObject({ running: false, port: 5555 });
    ai.local({ ollama: true });
    expect((await chat.findLocal())[0]).toMatchObject({ running: true, port: 11434 });
    await chat.choose({ service: 'ollama', address: '11434' });
    expect(chat.settings!.address).toBeNull();
    ai.local({ ollama: 5555 });
    expect((await chat.findLocal())[0]).toMatchObject({ running: false, port: 11434 });
  });

  it('changes nothing it remembers when a choice can’t be saved', async () => {
    await begin('local');
    const usual = answer;
    answer = async (cmd, args) => {
      if (cmd === 'chat_choose') throw { kind: 'other', text: 'The AI settings couldn’t be saved. Try again.' };
      return usual(cmd, args);
    };
    expect((await chat.setSee(false))!.text).toContain('couldn’t be saved');
    expect([prefs.v.chatLocalSee, chat.settings!.seePreview]).toEqual([true, true]);
  });

  it('never holds on to a key', async () => {
    await begin('nokey');
    await chat.saveKey('sk-made-up-key', CLAUDE);
    expect(JSON.stringify([chat.settings, chat.list, chat.problem, [...kept]])).not.toContain('sk-made-up-key');
  });

  it('lets a model on this PC see when it can, and an online one only when you say so', async () => {
    await chat.choose({ service: 'ollama' });
    await chat.loadModels();
    const [seeing, blind] = chat.models;
    await chat.pick(seeing);
    expect(chat.settings!.seePreview).toBe(true);
    await chat.pick(blind);
    expect([chat.settings!.seePreview, chat.sees]).toEqual([false, false]);
    await chat.pick(seeing);
    await chat.setSee(false);
    await chat.pick(blind);
    await chat.pick(seeing);
    expect(chat.settings!.seePreview).toBe(false);
    await chat.choose({ service: 'claude' });
    expect(chat.settings!.seePreview).toBe(false);
    await begin('other');
    await chat.loadModels();
    await chat.setSee(true);
    await chat.pick(chat.models[1]);
    expect([chat.settings!.seePreview, chat.sees]).toEqual([false, null]);
  });

  it('remembers each service’s model', async () => {
    await begin('claude');
    await chat.loadModels();
    await chat.pick(chat.models[1]);
    await chat.choose({ service: 'ollama' });
    await chat.choose({ service: 'claude' });
    expect(chat.settings!.model).toBe('claude-sonnet-5-6');
  });

  it('keeps what was there when an address isn’t right', async () => {
    await begin('other');
    expect((await chat.choose({ service: 'other', address: 'http://ai.example.com' }))!.text).toContain('https://');
    expect(chat.settings!.address).toBe('https://ai.example.com/v1');
    await chat.choose({ service: 'other', address: 'https://else.example.com/v1' });
    expect(chat.settings).toMatchObject({ address: 'https://else.example.com/v1', model: '', hasKey: false, seePreview: false });
  });

  it('says when the AI on this PC isn’t there, and never bothers an online one', async () => {
    await begin('not-running');
    await chat.check();
    expect(chat.trouble!.kind).toBe('notRunning');
    ai.local({ ollama: true });
    await chat.check();
    expect(chat.trouble).toBeNull();
    ai.models('ollama', []);
    await chat.check();
    expect(chat.trouble!.text).toBe('gemma4:12b isn’t installed any more. Choose another model.');
    await begin('claude');
    calls.length = 0;
    await chat.check();
    expect(chat.trouble).toBeNull();
    expect(calls).toEqual([]);
  });

  it('uses Unsloth with its key, and says when no model is loaded there', async () => {
    await begin('unsloth-nokey');
    expect((await chat.findLocal()).find((x) => x.running)).toMatchObject({ service: 'unsloth', port: 8888 });
    expect((await chat.loadModels())!.kind).toBe('noKey');
    const place = { service: 'unsloth', address: null } as const;
    calls.length = 0;
    expect(await chat.saveKey('made-up', place)).toBeNull();
    expect(calls.find((c) => c.cmd === 'chat_save_key')!.args).toMatchObject({ service: 'unsloth', address: '8888' });
    expect(await chat.loadModels()).toBeNull();
    expect(chat.models.filter(fits).map((m) => modelLabel('unsloth', m))).toEqual(['Qwen3.5-9B-GGUF', 'gemma-4-12b-it-GGUF (not loaded)']);
    expect(placeName(place)).toBe('Unsloth');
    expect(placeName({ service: 'unsloth', address: 'http://127.0.0.1:8889' })).toBe('Unsloth on port 8889');
    await chat.pick(chat.models[0]);
    await ask('Orange', colors('FF8800'), { text: 'Done now.' });
    expect(last()).toMatchObject({ how: 'done', text: 'Done now.', changed: true });
    expect(ai.prepared).toHaveLength(1);

    await begin('unsloth-not-loaded');
    await ask('Orange');
    expect(last().problem).toMatchObject({ kind: 'noModel', text: expect.stringContaining('isn\'t loaded in Unsloth') });
  });

  it('offers only models that can do this, and names Claude’s by price', () => {
    const m = { id: 'm', name: 'M', tools: null, vision: null, context: null, loaded: null };
    expect(fits(m)).toBe(true);
    expect(fits({ ...m, tools: false })).toBe(false);
    expect(fits({ ...m, context: 4096 })).toBe(false);
    expect(modelLabel('claude', { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' })).toBe('Claude Haiku 5.5 (cheapest)');
    expect(modelLabel('ollama', { id: 'constructor', name: 'constructor' })).toBe('constructor');
  });
});

describe('small parts', () => {
  it('shortens the step’s name', () => {
    expect(stepLabel('  cozy\n autumn ')).toBe('“cozy autumn”');
    expect(stepLabel('x'.repeat(60))).toBe(`“${'x'.repeat(40)}…”`);
  });

  it('gives the keys in the box to the right one', () => {
    const key = (k: string, more = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false, ...more });
    const idle = { text: '', running: false };
    expect(boxKey(key('Enter'), idle)).toBe('send');
    expect(boxKey(key('Enter', { shiftKey: true }), idle)).toBe('text');
    expect(boxKey(key('Enter', { isComposing: true }), idle)).toBe('text');
    expect(boxKey(key('Escape'), idle)).toBeNull();
    expect(boxKey(key('Escape'), { text: 'a', running: true })).toBe('stop');
    expect(boxKey(key('z', { ctrlKey: true }), idle)).toBeNull();
    expect(boxKey(key('z', { ctrlKey: true }), { text: 'a', running: true })).toBe('text');
    expect(boxKey(key('y', { ctrlKey: true }), { text: 'a', running: false })).toBe('text');
    expect(boxKey(key('s', { ctrlKey: true }), { text: 'a', running: false })).toBeNull();
  });

  it('offers to show a changed screen only when it isn’t the one you see', async () => {
    await begin('claude');
    await ask('One', { calls: [{ name: 'set_layout', args: { screen: 'system', layout: 'nope' } }] }, { text: 'x' });
    const t = { ...last(), changed: true, screens: ['system'] };
    expect(chat.elsewhere(t)).toMatchObject({ view: 'system', file: 'theme.xml' });
    expect(chat.elsewhere({ ...t, screens: ['gamelist'] })).toBeNull();
    expect(chat.elsewhere({ ...t, screens: [] })).toBeNull();
    expect(result(t).did).toEqual([]);
  });
});
