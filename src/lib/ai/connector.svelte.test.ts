// The page's side of the AI connector (#86): it hears everything, runs one request at a time, and
// stops at once when it's switched off.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const log: string[] = [];
const heard = new Map<string, (e: { payload: unknown }) => void>();
let respond: (cmd: string, args: Record<string, unknown>) => unknown;
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ listen: async (name: string, f: (e: { payload: unknown }) => void) => (log.push(`listen ${name}`), heard.set(name, f)) }) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, args: Record<string, unknown> = {}) => (log.push(cmd), respond(cmd, args)), convertFileSrc: (p: string) => p }));
const runAi = vi.fn();
let holds: string | null = null;
vi.mock('../editor/ai', () => ({ runAi: (...a: unknown[]) => runAi(...a), chatHolds: (_ed: unknown, tool: string) => (tool === 'get_theme' ? null : holds) }));

type Connector = typeof import('./connector.svelte');
let c: Connector;
const ed = { aiWorking: null as string | null, aiUntil: 99 };
const status = (enabled: boolean, names: string[] = [], problem: string | null = null) => ({ enabled, clients: names.map((name, id) => ({ id, name })), problem });
const tell = (s: unknown) => heard.get('ai:status')!({ payload: s });
const ask = (id: number, tool = 'get_theme') => heard.get('ai:request')!({ payload: { id, tool, args: { a: id }, expiresAt: 1000 + id, client: 'Claude' } });
const settle = () => new Promise((r) => setTimeout(r, 20));
let replies: Record<string, unknown>[];

beforeEach(async () => {
  log.length = 0;
  heard.clear();
  replies = [];
  runAi.mockReset();
  holds = null;
  ed.aiWorking = null;
  ed.aiUntil = 99;
  respond = (cmd, args) => (cmd === 'ai_reply' ? void replies.push(args) : status(true, ['Claude Desktop']));
  vi.resetModules();
  c = await import('./connector.svelte');
  await c.startAi(ed as never);
});

describe('the AI connector', () => {
  it('listens first, then says so, then asks how things are, and only once', async () => {
    await c.startAi(ed as never);
    expect(log).toEqual(['listen ai:status', 'listen ai:request', 'ai_ready', 'ai_status']);
    expect(c.ai.enabled).toBe(true);
    expect(c.ai.names).toEqual(['Claude Desktop']);
  });

  it('runs requests one at a time, in order, and passes the answers on', async () => {
    const done: (() => void)[] = [];
    runAi.mockImplementation((_ed, tool, args, opts) => new Promise((r) => done.push(() => r({ ok: tool !== 'bad', result: { text: `${args.a} ${opts.expiresAt} ${opts.client}` } }))));
    ask(1);
    ask(2, 'bad');
    await settle();
    expect(runAi).toHaveBeenCalledTimes(1);
    done[0]();
    await settle();
    expect(runAi).toHaveBeenCalledTimes(2);
    done[1]();
    await settle();
    expect(replies).toEqual([
      { id: 1, ok: true, result: { text: '1 1001 Claude' } },
      { id: 2, ok: false, result: { text: '2 1002 Claude' } },
    ]);
  });

  it('answers in plain words when something breaks, and goes on with the next', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    runAi.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ ok: true, result: { text: 'fine' } });
    ask(1);
    ask(2);
    await settle();
    expect(replies[0]).toMatchObject({ id: 1, ok: false });
    expect(JSON.stringify(replies[0])).not.toContain('boom');
    expect(replies[1]).toMatchObject({ id: 2, ok: true });
    quiet.mockRestore();
  });

  it('Disconnect drops what waits and lets a running change go no further', async () => {
    let done = () => {};
    runAi.mockImplementation(() => new Promise((r) => (done = () => r({ ok: true, result: { text: '' } }))));
    ask(1);
    ask(2);
    await settle();
    ed.aiWorking = 'Apply a design';
    respond = (cmd, args) => (cmd === 'ai_reply' ? void replies.push(args) : status(args.enabled as boolean));
    await c.disconnect();
    expect(c.ai.enabled).toBe(false);
    expect(ed.aiUntil).toBe(0);
    done();
    await settle();
    expect(runAi).toHaveBeenCalledTimes(1);
  });

  it('Disconnect also stops a change still waiting, and refuses what comes meanwhile', async () => {
    let limit = { expiresAt: 1 };
    let done = () => {};
    runAi.mockImplementation((_ed, _tool, _args, o) => ((limit = o), new Promise((r) => (done = () => r({ ok: false, result: { text: '' } })))));
    ask(1);
    await settle();
    let off = () => {};
    respond = (cmd, args) => (cmd === 'ai_reply' ? void replies.push(args) : new Promise((r) => (off = () => r(status(false)))));
    const going = c.disconnect();
    expect(limit.expiresAt).toBe(0);
    ask(2);
    await settle();
    expect(replies).toMatchObject([{ id: 2, ok: false }]);
    off();
    await going;
    done();
    await settle();
    expect(runAi).toHaveBeenCalledTimes(1);
    // On again: it works as before.
    respond = (cmd, args) => (cmd === 'ai_reply' ? void replies.push(args) : status(true));
    await c.setEnabled(true);
    ask(3);
    await settle();
    expect(runAi).toHaveBeenCalledTimes(2);
  });

  it('waits its turn after a chat tool, which Disconnect never cuts off', async () => {
    const lane = await import('./lane');
    let done = () => {};
    const chat = lane.run('chat', () => new Promise<void>((r) => (done = r)));
    ed.aiWorking = 'Change colors';
    let limit = 1;
    runAi.mockImplementation(async (_ed, _tool, _args, o) => ((limit = o.expiresAt), { ok: false, result: { text: '' } }));
    ask(1, 'set_colors');
    await settle();
    expect(runAi).not.toHaveBeenCalled();
    respond = (cmd, args) => (cmd === 'ai_reply' ? void replies.push(args) : status(false));
    await c.disconnect();
    expect(ed.aiUntil).toBe(99);
    done();
    await chat;
    await settle();
    // Its own request, still waiting, was stopped.
    expect(limit).toBe(0);
  });

  it('refuses changes during a chat request without waiting for its tool, and lets reading through', async () => {
    const lane = await import('./lane');
    let done = () => {};
    void lane.run('chat', () => new Promise<void>((r) => (done = r)));
    holds = 'Not now.';
    runAi.mockResolvedValue({ ok: true, result: { text: 'read' } });
    ask(1, 'set_colors');
    await settle();
    expect(replies).toEqual([{ id: 1, ok: false, result: { text: 'Not now.' } }]);
    done();
    ask(2);
    await settle();
    expect(replies[1]).toEqual({ id: 2, ok: true, result: { text: 'read' } });
  });

  it('keeps the newest status when an answer comes later than an event', async () => {
    respond = () => {
      tell(status(true, ['Claude Code', 'Claude Code', 'LM Studio']));
      return status(true);
    };
    await c.setEnabled(true);
    expect(c.ai.names).toEqual(['Claude Code (2)', 'LM Studio']);
  });

  it('says what went wrong', async () => {
    respond = () => Promise.reject('No such command');
    await c.setEnabled(true);
    expect(c.ai.problem).toBe('No such command');
    expect(await c.newCode()).toBe(false);
  });
});
