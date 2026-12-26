// The page's end of the pipe to the AI (#3): how an answer ends, and that Stop is at once.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent } from '../../api';

const calls: { cmd: string; args: Record<string, unknown> }[] = [];
let respond: (cmd: string) => Promise<unknown> = async () => null;
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    onmessage: (e: unknown) => void = () => {};
  },
  invoke: (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    return respond(cmd);
  },
  convertFileSrc: (p: string) => p,
}));
const { nextId, pipe } = await import('./pipe');
const { ChatFailure } = await import('./types');

const expected = { service: 'claude', address: null, model: 'm' } as const;
const start = (onItem: (i: unknown) => void = () => {}) => {
  const stop = new AbortController();
  const result = pipe(expected)({ messages: [] }, { signal: stop.signal, onItem }).then(
    () => 'end',
    (e: unknown) => e,
  );
  const sent = calls.findLast((c) => c.cmd === 'chat_send')!;
  const say = (e: ChatEvent) => (sent.args.onEvent as { onmessage(e: ChatEvent): void }).onmessage(e);
  return { stop, result, say, id: sent.args.id as number, sent };
};
const pending = (p: Promise<unknown>) => Promise.race([p, new Promise((r) => setTimeout(() => r('pending'), 5))]);

beforeEach(() => {
  calls.length = 0;
  respond = async () => null;
});

describe('the pipe', () => {
  it('counts ids up from the time now', () => {
    const before = Date.now();
    const ids = [nextId(), nextId(), nextId()];
    expect(ids[0]).toBeGreaterThanOrEqual(before);
    expect(ids[1]).toBeGreaterThan(ids[0]);
    expect(ids[2]).toBeGreaterThan(ids[1]);
  });

  it('hands over the items and ends only when the channel says so', async () => {
    const items: unknown[] = [];
    const r = start((i) => items.push(i));
    expect(r.sent.args).toMatchObject({ expected, body: { messages: [] } });
    r.say({ type: 'data', items: ['{"a":1}', '{"b":2}'] });
    expect(await pending(r.result)).toBe('pending');
    r.say({ type: 'end' });
    expect(await r.result).toBe('end');
    expect(items).toEqual([{ a: 1 }, { b: 2 }]);
    r.say({ type: 'data', items: ['{"late":1}'] });
    expect(items).toHaveLength(2);
  });

  it('says whether part of the answer had come before a problem', async () => {
    const a = start();
    a.say({ type: 'problem', kind: 'busy', text: 'Busy.', retryAfter: 3 });
    expect(await a.result).toMatchObject({ problem: { kind: 'busy', text: 'Busy.', retryAfter: 3 }, started: false });
    const b = start();
    b.say({ type: 'data', items: ['{}'] });
    b.say({ type: 'problem', kind: 'cutOff', text: 'Cut.' });
    expect(await b.result).toMatchObject({ problem: { kind: 'cutOff' }, started: true });
  });

  it('stops at once, tells Rust, and ignores what still comes', async () => {
    const items: unknown[] = [];
    const r = start((i) => items.push(i));
    r.stop.abort();
    expect(await r.result).toMatchObject({ name: 'AbortError' });
    expect(calls.at(-1)).toEqual({ cmd: 'chat_stop', args: { id: r.id } });
    r.say({ type: 'data', items: ['{"late":1}'] });
    r.say({ type: 'end' });
    expect(items).toEqual([]);
  });

  it('sends nothing when it was stopped before', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(pipe(expected)({}, { signal: stop.signal, onItem() {} })).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toEqual([]);
  });

  it('ends with the problem when the request was refused before it began', async () => {
    respond = async (cmd) => (cmd === 'chat_send' ? Promise.reject({ kind: 'settingsChanged', text: 'Changed.' }) : null);
    expect(await start().result).toMatchObject({ problem: { kind: 'settingsChanged', text: 'Changed.' }, started: false });
  });

  it('never repeats words it does not know, and stops an answer it cannot read', async () => {
    respond = async (cmd) => (cmd === 'chat_send' ? Promise.reject('secret C:\\Users\\me') : null);
    const e = (await start().result) as InstanceType<typeof ChatFailure>;
    expect(e).toBeInstanceOf(ChatFailure);
    expect(e.message).not.toContain('secret');
    respond = async () => null;
    const r = start();
    r.say({ type: 'data', items: ['{half'] });
    expect(await r.result).toMatchObject({ problem: { kind: 'notUnderstood' }, started: true });
    expect(calls.at(-1)?.cmd).toBe('chat_stop');
  });
});
