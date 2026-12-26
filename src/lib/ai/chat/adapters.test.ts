// The three formats (#3), on answers written after each service's documentation.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => null, convertFileSrc: (p: string) => p }));
const { startConversation } = await import('./start');
const { ChatFailure } = await import('./types');
import type { ChatProblemKind, ChatService } from '../../api';
import type { Send, Start, ToolAnswer } from './types';

type Body = Record<string, any>;
const TOOLS = [{ name: 'set_colors', description: 'Colors', inputSchema: { type: 'object', properties: { accent: { type: 'string' } } } }];

/** A conversation whose answers are played from `rounds`, keeping each body as it was sent. */
function play(service: ChatService, rounds: unknown[][], more: Partial<Start> = {}) {
  const bodies: Body[] = [];
  const send: Send = async (body, { onItem }) => {
    bodies.push(structuredClone(body));
    for (const i of rounds[bodies.length - 1]) onItem(structuredClone(i));
  };
  const c = startConversation({ service, address: null, model: 'claude-opus-5-6', system: 'Rules', tools: TOOLS, context: null, ...more }, send);
  const heard = { text: '', states: [] as string[] };
  const next = () => c.next({ signal: new AbortController().signal, onText: (d) => (heard.text += d), onState: (s) => heard.states.push(s) });
  return { c, bodies, heard, next };
}
const picture = { data: 'QUJD', mime: 'image/jpeg' };
const two: ToolAnswer[] = [
  { id: 'a', name: 'see_screen', ok: true, text: 'one', image: picture },
  { id: 'b', name: 'set_colors', ok: false, text: 'no' },
];

describe('Claude', () => {
  const begin = { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 5, output_tokens: 1 } } };
  const stop = (reason: string) => [{ type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 40 } }, { type: 'message_stop' }];
  const block = (index: number, content_block: object, ...deltas: object[]) => [{ type: 'content_block_start', index, content_block }, ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })), { type: 'content_block_stop', index }];
  const thinking = block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: '' }, { type: 'signature_delta', signature: 'SIG' });
  const call = (index: number, id: string, ...parts: string[]) => block(index, { type: 'tool_use', id, name: 'set_colors', input: {} }, ...parts.map((partial_json) => ({ type: 'input_json_delta', partial_json })));
  const working = [begin, { type: 'ping' }, ...thinking, ...block(1, { type: 'text', text: '' }, { type: 'text_delta', text: 'On ' }, { type: 'text_delta', text: 'it.' }), ...call(2, 'a', '', '{"acc', 'ent":"FF0000"}'), ...call(3, 'b'), { type: 'something_new', index: 9 }, ...stop('tool_use')];

  it('sends only the fields Rust lets through, cached, with no forced tool or temperature', async () => {
    const { c, bodies, next } = play('claude', [[begin, ...block(0, { type: 'text', text: 'Hi' }), ...stop('end_turn')]]);
    c.user('Hello');
    await next();
    expect(bodies[0]).toEqual({
      system: [{ type: 'text', text: 'Rules', cache_control: { type: 'ephemeral' } }],
      tools: [{ name: 'set_colors', description: 'Colors', input_schema: TOOLS[0].inputSchema }],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      max_tokens: 16000,
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'medium' },
    });
  });

  it('leaves effort out for models that refuse it', async () => {
    for (const [model, has] of [['claude-haiku-4-5-20251001', false], ['claude-sonnet-4-5', false], ['claude-haiku-5-5', true], ['claude-sonnet-5-6', true], ['claude-opus-4-8', true]] as const) {
      const { bodies, next } = play('claude', [[begin, ...stop('end_turn')]], { model });
      await next();
      expect('output_config' in bodies[0], model).toBe(has);
    }
  });

  it('puts the pieces together and sends the answer back unchanged', async () => {
    const { c, bodies, heard, next } = play('claude', [working, [begin, ...block(0, { type: 'text', text: '' }, { type: 'text_delta', text: 'Done.' }), ...stop('end_turn')]]);
    c.user('Red');
    const turn = await next();
    expect(turn).toEqual({ text: 'On it.', calls: [{ id: 'a', name: 'set_colors', args: { accent: 'FF0000' } }, { id: 'b', name: 'set_colors', args: {} }], end: 'tools', usage: { input: 105, output: 40 } });
    expect(heard).toEqual({ text: 'On it.', states: ['thinking', 'writing', 'calling'] });
    c.answers(two);
    await next();
    expect(bodies[1].messages.slice(0, 1)).toEqual(bodies[0].messages);
    expect(bodies[1].system).toEqual(bodies[0].system);
    expect(bodies[1].messages[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '', signature: 'SIG' },
        { type: 'text', text: 'On it.' },
        { type: 'tool_use', id: 'a', name: 'set_colors', input: { accent: 'FF0000' } },
        { type: 'tool_use', id: 'b', name: 'set_colors', input: {} },
      ],
    });
    expect(bodies[1].messages[2]).toEqual({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'one' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }] },
        { type: 'tool_result', tool_use_id: 'b', content: [{ type: 'text', text: 'no' }], is_error: true },
      ],
    });
  });

  it('keeps nothing of an answer that was cut off or declined, and runs none of it', async () => {
    for (const [reason, end] of [['max_tokens', 'cut-off'], ['model_context_window_exceeded', 'cut-off'], ['something_new', 'cut-off'], ['refusal', 'refused']]) {
      const { c, bodies, next } = play('claude', [[begin, ...thinking, ...call(1, 'a', '{"accent":"FF'), ...stop(reason)], [begin, ...stop('end_turn')]]);
      c.user('Red');
      expect(await next()).toMatchObject({ calls: [], end });
      c.user('Again');
      await next();
      expect(bodies[1].messages.map((m: Body) => m.role)).toEqual(['user', 'user']);
    }
  });

  it('marks arguments it cannot read, and leaves out empty texts', async () => {
    const { c, bodies, next } = play('claude', [[begin, ...block(0, { type: 'text', text: '' }), ...call(1, 'a', '{oops'), ...stop('tool_use')], [begin, ...stop('end_turn')]]);
    c.user('Red');
    expect((await next()).calls).toEqual([{ id: 'a', name: 'set_colors', args: {}, bad: '{oops' }]);
    await next();
    expect(bodies[1].messages[1].content).toEqual([{ type: 'tool_use', id: 'a', name: 'set_colors', input: {} }]);
  });

  it('fails when the end never came, or an error did', async () => {
    await expect(play('claude', [[begin, ...thinking]]).next()).rejects.toMatchObject({ problem: { kind: 'cutOff' }, started: true });
    await expect(play('claude', [[begin, { type: 'error', error: { type: 'overloaded_error', message: 'secret' } }]]).next()).rejects.toMatchObject({ started: true, message: expect.not.stringContaining('secret') });
  });
});

describe('Ollama', () => {
  const line = (message: object, more: object = {}) => ({ model: 'x', message: { role: 'assistant', content: '', ...message }, done: false, ...more });
  const end = (done_reason = 'stop') => line({}, { done: true, done_reason, prompt_eval_count: 7, eval_count: 3 });
  const call = (args: unknown, more: object = {}) => ({ function: { index: 0, name: 'set_colors', arguments: args }, ...more });

  it('asks for enough context, and for an error instead of a shortened conversation', async () => {
    const { c, bodies, next } = play('ollama', [[line({ content: 'Hi' }), end()]], { context: 16384 });
    c.user('Hello');
    expect(await next()).toEqual({ text: 'Hi', calls: [], end: 'done', usage: { input: 7, output: 3 } });
    expect(bodies[0]).toEqual({
      messages: [{ role: 'system', content: 'Rules' }, { role: 'user', content: 'Hello' }],
      tools: [{ type: 'function', function: { name: 'set_colors', description: 'Colors', parameters: TOOLS[0].inputSchema } }],
      options: { num_ctx: 16384, num_predict: 2048 },
      keep_alive: '10m',
      truncate: false,
      shift: false,
      think: false,
    });
  });

  it('reads calls with and without an id, as an object or as text, and sends them back', async () => {
    const { c, bodies, heard, next } = play('ollama', [[line({ thinking: 'hm' }), line({ tool_calls: [call({ accent: 'FF0000' })] }), line({ tool_calls: [call('{"accent":"00FF00"}', { id: 'b' }), call('{oops')] }), end()], [end()]]);
    c.user('Red');
    const turn = await next();
    expect(turn.end).toBe('tools');
    expect(turn.calls).toEqual([{ id: 'call_1', name: 'set_colors', args: { accent: 'FF0000' } }, { id: 'b', name: 'set_colors', args: { accent: '00FF00' } }, { id: 'call_2', name: 'set_colors', args: {}, bad: '{oops' }]);
    expect(heard.states).toEqual(['loading', 'thinking', 'calling']);
    c.answers(two);
    await next();
    expect(bodies[1].messages[2]).toMatchObject({ role: 'assistant', content: '', thinking: 'hm', tool_calls: [{ id: 'call_1', function: { arguments: { accent: 'FF0000' } } }, { id: 'b', function: { arguments: { accent: '00FF00' } } }, { function: { arguments: {} } }] });
    // Pictures come after every answer, as a message of the user.
    expect(bodies[1].messages.slice(3)).toEqual([
      { role: 'tool', tool_name: 'see_screen', tool_call_id: 'a', content: 'one' },
      { role: 'tool', tool_name: 'set_colors', tool_call_id: 'b', content: 'no' },
      { role: 'user', content: 'Picture from see_screen', images: ['QUJD'] },
    ]);
  });

  it('hides thoughts written into the text', async () => {
    const { heard, next } = play('ollama', [['<th', 'ink>secret', ' plan</thi', 'nk>\n\nBlue', ' now.'].map((content) => line({ content })).concat(end() as never)]);
    expect((await next()).text).toBe('Blue now.');
    expect(heard.text).toBe('Blue now.');
    const short = play('ollama', [[line({ content: '<th' }), end()]]);
    expect((await short.next()).text).toBe('<th');
  });

  it('runs nothing of an answer that was too long, and fails without an end or with an error', async () => {
    const long = play('ollama', [[line({ tool_calls: [call({})] }), end('length')], [end()]]);
    expect(await long.next()).toMatchObject({ calls: [], end: 'cut-off' });
    await long.next();
    expect(long.bodies[1].messages).toHaveLength(1);
    await expect(play('ollama', [[line({ content: 'Hi' })]]).next()).rejects.toMatchObject({ problem: { kind: 'cutOff' }, started: true });
    await expect(play('ollama', [[{ error: 'secret' }]]).next()).rejects.toMatchObject({ message: expect.not.stringContaining('secret') });
  });
});

describe('the OpenAI format', () => {
  const chunk = (delta: object, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
  const piece = (o: { index?: number; id?: string; name?: string; args?: unknown; more?: object }) => ({ ...(o.index === undefined ? {} : { index: o.index }), ...(o.id ? { id: o.id, type: 'function' } : {}), ...o.more, function: { ...(o.name ? { name: o.name } : {}), ...(o.args === undefined ? {} : { arguments: o.args }) } });
  const read = async (...items: unknown[]) => (await play('other', [items]).next()).calls;

  it('sends the plain fields, with the limit each service knows', async () => {
    const limits: [Partial<Start> & { service: ChatService }, object][] = [
      [{ service: 'other', address: 'https://openrouter.ai/api/v1' }, { max_tokens: 16000 }],
      [{ service: 'other', address: 'https://api.openai.com/v1' }, { max_completion_tokens: 16000 }],
      [{ service: 'other', address: 'https://api.openai.com.evil.example/v1' }, { max_tokens: 16000 }],
      [{ service: 'lmstudio', context: 16384 }, { max_tokens: 6000 }],
      [{ service: 'lmstudio', context: 8192 }, { max_tokens: 4096 }],
      [{ service: 'unsloth', context: 32768 }, { max_tokens: 6000 }],
    ];
    for (const [s, limit] of limits) {
      const { c, bodies, next } = play(s.service, [[chunk({ content: 'Hi' }, 'stop')]], s);
      c.user('Hello');
      await next();
      expect(bodies[0]).toEqual({ messages: [{ role: 'system', content: 'Rules' }, { role: 'user', content: 'Hello' }], tools: [{ type: 'function', function: { name: 'set_colors', description: 'Colors', parameters: TOOLS[0].inputSchema } }], ...limit });
    }
  });

  /** A service that refuses with these problems, one after another, and then answers. */
  function refusing(kinds: string[], service: ChatService = 'other', started = false) {
    const bodies: Body[] = [];
    const send: Send = async (body, { onItem }) => {
      bodies.push(structuredClone(body));
      const kind = kinds.shift();
      if (kind) throw new ChatFailure({ kind: kind as ChatProblemKind, text: `Problem: ${kind}.` }, started);
      onItem(chunk({ content: 'Hi' }, 'stop'));
    };
    const c = startConversation({ service, address: null, model: 'm', system: 'Rules', tools: TOOLS, context: null }, send);
    c.user('Hello');
    return { bodies, next: () => c.next({ signal: new AbortController().signal, onText: () => {}, onState: () => {} }) };
  }

  it('switches reasoning off when the service refuses it with tools, and keeps it off', async () => {
    const r = refusing(['reasoning']);
    expect(await r.next()).toMatchObject({ text: 'Hi', end: 'done' });
    await r.next();
    expect(r.bodies.map((b) => b.reasoning_effort)).toEqual([undefined, 'none', 'none']);
    expect({ ...r.bodies[1], reasoning_effort: undefined }).toEqual({ ...r.bodies[0], reasoning_effort: undefined });
    // Not possible with this model at all.
    const never = refusing(['reasoning', 'reasoning']);
    await expect(never.next()).rejects.toMatchObject({ problem: { kind: 'noTools' }, started: false });
    expect(never.bodies).toHaveLength(2);
    const late = refusing(['reasoning'], 'other', true);
    await expect(late.next()).rejects.toMatchObject({ problem: { kind: 'reasoning' } });
    expect(late.bodies).toHaveLength(1);
  });

  it('asks for a shorter answer when that may be what the service refused, once', async () => {
    for (const kind of ['other', 'tooLong', 'noCredit']) {
      const r = refusing([kind, 'reasoning']);
      await r.next();
      await r.next();
      expect(r.bodies.map((b) => [b.max_tokens, b.reasoning_effort])).toEqual([[16000, undefined], [4096, undefined], [4096, 'none'], [4096, 'none']]);
      const never = refusing([kind, kind, kind]);
      await expect(never.next()).rejects.toMatchObject({ problem: { kind } });
      expect(never.bodies).toHaveLength(2);
    }
    for (const r of [refusing(['wrongKey']), refusing(['busy']), refusing(['other'], 'lmstudio'), refusing(['other'], 'unsloth'), refusing(['other'], 'other', true)]) {
      await expect(r.next()).rejects.toBeInstanceOf(ChatFailure);
      expect(r.bodies).toHaveLength(1);
    }
  });

  it.each(['other', 'lmstudio', 'unsloth'] as const)('never puts a message of the user after a tool or another one with %s', async (service) => {
    const look = chunk({ tool_calls: [piece({ index: 0, id: 'a', name: 'see_screen', args: '{}' })] }, 'tool_calls');
    const long = chunk({ content: 'So' }, 'length');
    const { c, bodies, next } = play(service, [[long], [look], [long], [chunk({}, 'stop')], [look], [chunk({}, 'stop')], [chunk({ content: 'Ok' }, 'stop')]]);
    const seen = () => c.answers([two[0]]);
    const plain = () => c.answers([{ ...two[1], id: 'a' }]);
    for (const then of [() => c.user('Look'), () => c.user('Shorter'), seen, () => c.user('Shorter'), () => c.user('Empty'), plain, () => c.user('Empty')]) {
      then();
      await next();
    }
    const all = bodies.at(-1)!.messages as Body[];
    expect(all.map((m) => (m.role === 'assistant' && !m.tool_calls ? m.content : m.role))).toEqual([
      'system', 'user', '(The answer was cut off.)', 'user', 'assistant', 'tool', 'Looking at the picture.', 'user', '(The answer was cut off.)', 'user', '(No answer.)', 'user', 'assistant', 'tool', '(No answer.)', 'user',
    ]);
    // Only ever added to.
    for (const b of bodies) expect(all.slice(0, b.messages.length)).toEqual(b.messages);
  });

  it('puts split calls together, whatever numbers and ids they have', async () => {
    const red = { name: 'set_colors', args: { accent: 'FF0000' } };
    const blue = { name: 'set_colors', args: { accent: '0000FF' } };
    const [r1, r2, b] = ['{"accent":', '"FF0000"}', '{"accent":"0000FF"}'];
    const tools = (...c: object[]) => chunk({ tool_calls: c });
    const done = chunk({}, 'tool_calls');
    // As documented, the pieces of two calls mixed.
    expect(await read(tools(piece({ index: 0, id: 'a', name: 'set_colors', args: '' })), tools(piece({ index: 0, args: r1 }), piece({ index: 1, id: 'b', name: 'set_colors', args: b })), tools(piece({ index: 0, args: r2 })), done)).toEqual([{ id: 'a', ...red }, { id: 'b', ...blue }]);
    // Every call number 0, with ids of their own.
    expect(await read(tools(piece({ index: 0, id: 'a', name: 'set_colors', args: r1 + r2 })), tools(piece({ index: 0, id: 'b', name: 'set_colors', args: b })), done)).toEqual([{ id: 'a', ...red }, { id: 'b', ...blue }]);
    // No numbers; the id only at first.
    expect(await read(tools(piece({ id: 'a', name: 'set_colors', args: r1 })), tools(piece({ args: r2 })), tools(piece({ id: 'b', name: 'set_colors', args: b })), done)).toEqual([{ id: 'a', ...red }, { id: 'b', ...blue }]);
    // Neither, with whole calls.
    expect(await read(tools(piece({ name: 'set_colors', args: r1 + r2 })), tools(piece({ name: 'set_colors', args: b })), done)).toEqual([{ id: 'call_1', ...red }, { id: 'call_2', ...blue }]);
    // The arguments as an object, or none at all; and "stop" as the reason.
    expect(await read(tools(piece({ index: 0, id: 'a', name: 'set_colors', args: { accent: 'FF0000' } }), piece({ index: 1, id: 'b', name: 'set_colors' })), chunk({}, 'stop'))).toEqual([{ id: 'a', ...red }, { id: 'b', name: 'set_colors', args: {} }]);
    // One message instead of pieces.
    expect(await read({ choices: [{ message: { content: null, tool_calls: [piece({ id: 'a', name: 'set_colors', args: r1 + r2 })] }, finish_reason: 'tool_calls' }] })).toEqual([{ id: 'a', ...red }]);
    expect(await read(tools(piece({ index: 0, id: 'a', name: 'set_colors', args: '{oops' })), done)).toEqual([{ id: 'a', name: 'set_colors', args: {}, bad: '{oops' }]);
  });

  it('sends calls back with what the service put on them, then answers, then pictures', async () => {
    const items = [
      chunk({ reasoning_content: 'hm', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'a' }] }),
      chunk({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'b', signature: 'S' }] }),
      chunk({ content: 'On it.', tool_calls: [piece({ index: 0, id: 'a', name: 'see_screen', args: '{}', more: { extra_content: { google: { thought_signature: 'T' } } } }), piece({ index: 1, id: 'b', name: 'set_colors', args: '{oops' })] }, 'tool_calls'),
      { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
    ];
    const { c, bodies, heard, next } = play('other', [items, [chunk({ content: 'Ok' }, 'stop')]]);
    c.user('Look');
    expect(await next()).toMatchObject({ text: 'On it.', end: 'tools', usage: { input: 7, output: 3 } });
    expect(heard).toEqual({ text: 'On it.', states: ['thinking', 'writing', 'calling'] });
    c.answers(two);
    await next();
    expect(bodies[1].messages.slice(2)).toEqual([
      {
        role: 'assistant',
        content: 'On it.',
        reasoning_content: 'hm',
        reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'ab', signature: 'S' }],
        tool_calls: [
          { extra_content: { google: { thought_signature: 'T' } }, id: 'a', type: 'function', function: { name: 'see_screen', arguments: '{}' } },
          { id: 'b', type: 'function', function: { name: 'set_colors', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'a', content: 'one' },
      { role: 'tool', tool_call_id: 'b', content: 'no' },
      { role: 'assistant', content: 'Looking at the picture.' },
      { role: 'user', content: [{ type: 'text', text: 'Picture from see_screen' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }] },
    ]);
  });

  it('runs nothing of an answer that was cut off, filtered or failed', async () => {
    const half = chunk({ tool_calls: [piece({ index: 0, id: 'a', name: 'set_colors', args: '{"acc' })] });
    const cut = play('other', [[half, chunk({}, 'length')], [chunk({ content: 'Ok' }, 'stop')]]);
    expect(await cut.next()).toMatchObject({ calls: [], end: 'cut-off' });
    await cut.next();
    expect(cut.bodies[1].messages).toHaveLength(1);
    expect(await play('other', [[half, chunk({}, 'content_filter')]]).next()).toMatchObject({ calls: [], end: 'refused' });
    await expect(play('other', [[half]]).next()).rejects.toMatchObject({ problem: { kind: 'cutOff' } });
    await expect(play('other', [[chunk({ content: 'Hi' }), { error: { message: 'secret' } }]]).next()).rejects.toMatchObject({ started: true, message: expect.not.stringContaining('secret') });
  });

  it('ignores items it does not understand', async () => {
    const { next } = play('other', [[null, 5, 'x', [], {}, { choices: 'no' }, { choices: [null] }, chunk({ content: [{ type: 'text', text: 'Hi' }, { type: 'odd' }], tool_calls: [null, 3] }, 'stop')]]);
    expect(await next()).toMatchObject({ text: 'Hi', calls: [], end: 'done' });
  });
});
