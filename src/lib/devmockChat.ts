// Development only: plays the app's side (src-tauri/src/chat) of the AI chat panel (#3) in the
// browser demo and in tests. Answers come in the services' own formats, so the real adapters, the
// real loop and the real tools do the rest. Nothing goes online and no key is kept.
//
// Start the demo with ?chat=off, local, unsloth, unsloth-nokey, unsloth-not-loaded, claude, other, nokey or not-running. window.__ccsChat says
// what the AI answers; without a script it makes the highlights orange and says so.
import type { ChatEvent, ChatExpected, ChatModel, ChatProblem, ChatService, ChatSettings, LocalAi } from './api';

/** One answer of the AI. */
export interface ChatStep {
  text?: string;
  calls?: { name: string; args: unknown }[];
  /** Why it stopped, when it isn't simply done. */
  end?: 'cut-off' | 'refused';
  /** The answer in the service's own format instead of the fields above. */
  items?: unknown[];
  /** It fails with this, after the items above if there are any. */
  problem?: ChatProblem;
  /** Waits for next(): before anything comes, or when the text and before the end. */
  hold?: 'start' | 'end';
}

export interface ChatControl {
  /** What the AI answers from now on, one step for each time it's asked. */
  script(steps: ChatStep[]): void;
  /** Lets an answer that waits go on. */
  next(): void;
  /** Changes what is chosen, as another window of the app would: the page isn't told. */
  settings(change: Partial<ChatSettings>): void;
  /** Whether the AI programs run, or the port they run on when it isn't the usual one. */
  local(running: Partial<Record<LocalAi['service'], boolean | number>>): void;
  models(service: ChatService, list: ChatModel[]): void;
  /** Everything that was asked, newest last. */
  sent: { id: number; expected: ChatExpected; body: Record<string, unknown> }[];
  prepared: number[];
  stopped: number[];
}

const model = (id: string, name = id, more: Partial<ChatModel> = {}): ChatModel => ({ id, name, tools: true, vision: true, context: 262_144, loaded: null, ...more });
const OTHER = 'https://ai.example.com/v1';
const USUAL = { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://127.0.0.1:1234', unsloth: 'http://127.0.0.1:8888' };
const isLocal = (s: ChatService): s is LocalAi['service'] => s in USUAL;

type Answer = { value: unknown } | undefined;

/** `deliver` hands an event to the channel a request came with. `pace` is the ms between pieces. */
export function mockChat(start: string | null, deliver: (channel: unknown, e: ChatEvent) => void, pace = 25) {
  const models: Record<ChatService, ChatModel[]> = {
    ollama: [model('gemma4:12b'), model('qwen3.5:9b', 'qwen3.5:9b', { vision: false }), model('tiny-chat:1b', 'tiny-chat:1b', { tools: false, vision: false, context: 4096 })],
    lmstudio: [model('google/gemma-4-12b', 'Gemma 4 12B', { loaded: 0 })],
    unsloth: [
      model('unsloth/Qwen3.5-9B-GGUF', 'Qwen3.5-9B-GGUF', { loaded: start === 'unsloth-not-loaded' ? 0 : 32_768 }),
      model('unsloth/gemma-4-12b-it-GGUF', 'gemma-4-12b-it-GGUF', { loaded: 0 }),
      model('unsloth/tiny-chat-GGUF', 'tiny-chat-GGUF', { tools: false, vision: false, loaded: 0 }),
    ],
    claude: [model('claude-opus-5-6', 'Claude Opus 5.6'), model('claude-sonnet-5-6', 'Claude Sonnet 5.6'), model('claude-haiku-5-5', 'Claude Haiku 5.5'), model('claude-opus-5-5', 'Claude Opus 5.5')],
    other: [model('large-model', 'Large model'), model('text-model', 'Text model', { vision: null })],
  };
  const kept: Record<ChatService, { address: string | null; model: string; seePreview: boolean }> = {
    ollama: { address: null, model: 'gemma4:12b', seePreview: true },
    lmstudio: { address: null, model: '', seePreview: false },
    unsloth: { address: null, model: start === 'unsloth' || start === 'unsloth-not-loaded' ? 'unsloth/Qwen3.5-9B-GGUF' : '', seePreview: false },
    claude: { address: null, model: 'claude-opus-5-6', seePreview: false },
    other: { address: start === 'other' ? OTHER : null, model: start === 'other' ? 'large-model' : '', seePreview: false },
  };
  let service: ChatService | null = start === 'local' || start === 'not-running' ? 'ollama' : start === 'claude' || start === 'nokey' ? 'claude' : start === 'other' ? 'other' : start?.startsWith('unsloth') ? 'unsloth' : null;
  const runs: Record<LocalAi['service'], boolean | number> = { ollama: start !== 'not-running' && !start?.startsWith('unsloth'), lmstudio: false, unsloth: !!start?.startsWith('unsloth') };
  const portOf = (address: string) => Number(/\d+$/.exec(address));
  const portIn = (s: LocalAi['service']) => portOf(kept[s].address ?? USUAL[s]);
  /** Whether it answers at this port. */
  const up = (s: LocalAi['service'], port = portIn(s)) => (runs[s] === true ? portOf(USUAL[s]) : runs[s]) === port;
  /** Looked for at the port chosen before, and else at the usual one. */
  const look = (service: LocalAi['service']) => {
    const usual = portOf(USUAL[service]);
    const port = !up(service) && up(service, usual) ? usual : portIn(service);
    return { service, running: up(service, port), port, problem: null };
  };
  /** The addresses there is a key for; never the key itself. */
  const keys = new Set<string>([...(start === 'claude' ? ['claude'] : []), ...(start === 'other' ? [OTHER] : []), ...(start === 'unsloth' || start === 'unsloth-not-loaded' ? [USUAL.unsloth] : [])]);
  const place = (s: ChatService, address: string | null) => (s === 'claude' ? 'claude' : (address ?? (s === 'other' ? '' : USUAL[s])));

  let steps: ChatStep[] | null = null;
  let release: (() => void) | null = null;
  let running: { id: number; end(p: ChatProblem): void } | null = null;
  let made = 0;

  // The same sentences as problem.rs.
  const fail = (kind: ChatProblem['kind'], text: string): never => {
    throw { kind, text } satisfies ChatProblem;
  };
  const NAMES = { ollama: 'Ollama', lmstudio: 'LM Studio', unsloth: 'Unsloth', claude: 'Claude', other: 'The AI service' };
  const notRunning = (s: ChatService): never => fail('notRunning', s === 'ollama' ? "Ollama isn't running. Start it and try again." : s === 'unsloth' ? "Unsloth isn't running. Start Unsloth Studio and try again." : "LM Studio isn't running. Start its local server and try again.");
  const unslothKey = () => fail('noKey', 'Unsloth needs a key. Make one in Unsloth under Settings > API, then add it in Settings > AI.');
  const settings = (): ChatSettings => {
    if (!service) return { service: null, address: null, model: '', seePreview: false, hasKey: false };
    return { service, ...kept[service], hasKey: service !== 'ollama' && keys.has(place(service, kept[service].address)) };
  };
  /** Roughly service.rs: enough to try the fields. */
  function tidy(s: ChatService, typed: string | null): string | null {
    const t = typed?.trim() ?? '';
    if (s === 'claude') return null;
    if (!t) {
      if (s === 'other') return kept.other.address ?? fail('other', 'Type the address of the AI service first.');
      return service === s ? null : kept[s].address;
    }
    if (s !== 'other') {
      const port = /^(?:http:\/\/127\.0\.0\.1:)?(\d{1,5})$/.exec(t)?.[1] ?? fail('other', "This isn't an address on this PC. Type only the port, like 11434.");
      return USUAL[s].endsWith(`:${port}`) ? null : `http://127.0.0.1:${port}`;
    }
    if (/^http:\/\/(?!(localhost|127(\.\d+){3})([:/]|$))/.test(t)) fail('other', 'This address has to start with https://, or your key and what you type could be read on the way. Only an AI on this PC can use http://.');
    if (!/^(https?:\/\/)?[\w.-]+(:\d+)?(\/\S*)?$/.test(t)) fail('other', "This address isn't right. It should look like https://example.com/v1.");
    return (t.includes('://') ? t : `https://${t}`).replace(/\/(chat\/completions\/?)?$/, '');
  }
  const sameAi = (e: ChatExpected) => service === e.service && kept[service].model === e.model && kept[service].address === e.address;
  const changed: ChatProblem = { kind: 'settingsChanged', text: 'The AI was changed in Settings, so this request was ended.' };

  function choose(c: { service: ChatService | null; address: string | null; model: string; seePreview: boolean }) {
    const before = service && { service, address: kept[service].address, model: kept[service].model };
    if (c.service) {
      const address = tidy(c.service, c.address);
      const old = kept[c.service];
      const may = isLocal(c.service) || (old.address === address && (service === c.service || old.seePreview));
      kept[c.service] = { address, model: c.model.trim(), seePreview: c.seePreview && may };
    }
    service = c.service;
    if (before && !sameAi(before)) running?.end(changed);
    return settings();
  }

  /** The answer to one question when there is no script. */
  function usual(body: Record<string, unknown>): ChatStep {
    const last = (body.messages as { role: string; content: unknown }[]).at(-1)!;
    const answered = last.role === 'tool' || (Array.isArray(last.content) && last.content.some((x: { type?: string }) => x.type === 'tool_result'));
    return answered ? { text: 'I made the highlights orange, so the selected game stands out.' } : { calls: [{ name: 'set_colors', args: { accent: 'FF8800' } }] };
  }

  /** A step in the format of the service, as its stream would bring it: the text in words, then the calls, then the end. */
  function itemsOf(s: ChatService, step: ChatStep): { items: unknown[]; end: unknown[] } {
    if (step.items) return { items: step.items, end: [] };
    const words = step.text?.match(/\S+\s*/g) ?? [];
    const calls = (step.calls ?? []).map((c) => ({ ...c, id: `call_${++made}` }));
    if (s === 'claude') {
      const items: unknown[] = [
        { type: 'message_start', message: { usage: { input_tokens: 2400, output_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: `signed-${++made}` } },
        { type: 'content_block_stop', index: 0 },
      ];
      let index = 1;
      if (words.length) {
        items.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, ...words.map((text) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })), { type: 'content_block_stop', index });
        index++;
      }
      for (const c of calls) {
        items.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: c.id, name: c.name, input: {} } }, { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(c.args) } }, { type: 'content_block_stop', index });
        index++;
      }
      const stop_reason = step.end === 'refused' ? 'refusal' : step.end === 'cut-off' ? 'max_tokens' : calls.length ? 'tool_use' : 'end_turn';
      return { items, end: [{ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 60 } }, { type: 'message_stop' }] };
    }
    if (s === 'ollama') {
      const line = (message: object, more: object = {}) => ({ model: kept.ollama.model, message: { role: 'assistant', content: '', ...message }, done: false, ...more });
      return {
        items: [...words.map((content) => line({ content })), ...calls.map((c) => line({ tool_calls: [{ id: c.id, function: { name: c.name, arguments: c.args } }] }))],
        end: [line({}, { done: true, done_reason: step.end === 'cut-off' ? 'length' : 'stop', prompt_eval_count: 1900, eval_count: 60 })],
      };
    }
    const event = (delta: object, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
    return {
      items: [...words.map((content) => event({ content })), ...calls.map((c, index) => event({ tool_calls: [{ index, id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }] }))],
      end: [event({}, step.end === 'refused' ? 'content_filter' : step.end === 'cut-off' ? 'length' : calls.length ? 'tool_calls' : 'stop')],
    };
  }

  /** Begins a request: `over` is true once it was stopped. */
  function begin(id: number, end: (p: ChatProblem) => void) {
    running?.end({ kind: 'other', text: 'A newer request took the place of this one.' });
    const mine = { over: false };
    running = {
      id,
      end(p) {
        mine.over = true;
        running = null;
        end(p);
      },
    };
    return mine;
  }
  const held = () => new Promise<void>((r) => (release = r));
  const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function send(id: number, expected: ChatExpected, body: Record<string, unknown>, channel: unknown) {
    const refuse = (p: ChatProblem) => deliver(channel, { type: 'problem', ...p });
    if (control.stopped.some((x) => x >= id)) return refuse({ kind: 'other', text: 'This request was stopped.' });
    if (!sameAi(expected)) return refuse(changed);
    const now = settings();
    if (expected.service === 'claude' && !now.hasKey) return refuse({ kind: 'noKey', text: 'Claude needs a key. Add it in Settings > AI.' });
    if (!now.seePreview && /"type":"image|"images":/.test(JSON.stringify(body.messages))) return refuse({ kind: 'noPictures', text: 'The AI may not see the preview, so nothing was sent. You can change that in Settings > AI.' });
    if (isLocal(expected.service) && !up(expected.service)) {
      try {
        notRunning(expected.service);
      } catch (p) {
        return refuse(p as ChatProblem);
      }
    }
    const mine = begin(id, refuse);
    control.sent.push({ id, expected, body: structuredClone(body) });
    const step = steps ? (steps.shift() ?? { text: 'Done.' }) : usual(body);
    const { items, end } = itemsOf(expected.service, step);
    await nap(pace * 10);
    if (step.hold === 'start') await held();
    const pass = async (list: unknown[]) => {
      for (const item of list) {
        if (mine.over) return;
        deliver(channel, { type: 'data', items: [JSON.stringify(item)] });
        await nap(pace);
      }
    };
    if (!step.problem || step.text || step.items) await pass(items);
    if (step.hold === 'end') await held();
    if (step.problem) return void (mine.over || running?.end(step.problem));
    await pass(end);
    if (mine.over) return;
    running = null;
    deliver(channel, { type: 'end' });
  }

  const control: ChatControl = {
    script: (s) => void (steps = [...s]),
    next() {
      release?.();
      release = null;
    },
    settings(change) {
      const { service: s = service, hasKey, ...rest } = change;
      service = s;
      if (s) kept[s] = { ...kept[s], ...rest };
      if (s && hasKey !== undefined) keys[hasKey ? 'add' : 'delete'](place(s, kept[s].address));
    },
    local: (r) => void Object.assign(runs, r),
    models: (s, list) => void (models[s] = list),
    sent: [],
    prepared: [],
    stopped: [],
  };

  /** The answer to a command, or undefined for one that isn't the chat's. Failures are thrown as ChatProblem. */
  async function answer(cmd: string, args: Record<string, unknown>): Promise<Answer> {
    if (!cmd.startsWith('chat_')) return undefined;
    const s = args.service as ChatService;
    const address = (args.address as string | null) ?? null;
    switch (cmd) {
      case 'chat_settings':
        return { value: settings() };
      case 'chat_choose':
        return { value: choose(args.choice as Parameters<typeof choose>[0]) };
      case 'chat_find_local':
        await nap(pace * 10);
        return { value: (['ollama', 'lmstudio', 'unsloth'] as const).map(look) };
      case 'chat_models': {
        await nap(pace * 10);
        const at = tidy(s, address);
        if (isLocal(s) && !up(s)) notRunning(s);
        if (s === 'unsloth' && !keys.has(place(s, at))) unslothKey();
        if (s === 'claude' && !keys.has('claude')) fail('noKey', 'Claude needs a key. Add it in Settings > AI.');
        if (s === 'other' && !keys.has(at ?? '')) fail('noKey', `${NAMES[s]} needs a key. Add it in Settings > AI.`);
        return { value: structuredClone(models[s]) };
      }
      case 'chat_save_key':
        if (/\s/.test(String(args.key).trim())) fail('other', "This doesn't look like a key. Copy it again, without spaces or line breaks.");
        keys.add(place(s, tidy(s, address)));
        return { value: null };
      case 'chat_remove_key':
        keys.delete(place(s, tidy(s, address)));
        return { value: null };
      case 'chat_has_key':
        return { value: keys.has(place(s, tidy(s, address))) };
      case 'chat_prepare': {
        const expected = args.expected as ChatExpected;
        if (!sameAi(expected)) throw changed;
        if (isLocal(expected.service) && !up(expected.service)) notRunning(expected.service);
        control.prepared.push(args.context as number);
        const m = models[expected.service].find((x) => x.id === expected.model);
        if (!m) fail('noModel', `${NAMES[expected.service]} doesn't have the model ${expected.model}. Choose another in Settings > AI.`);
        if (expected.service === 'unsloth') {
          if (!settings().hasKey) unslothKey();
          if (!m!.loaded) fail('noModel', `This model isn't loaded in Unsloth. Load it there, or turn on "Switch model by request" in Unsloth under Settings > API. Then try again.`);
          return { value: m!.loaded };
        }
        return { value: Math.min(args.context as number, m!.context ?? Infinity) };
      }
      case 'chat_send':
        void send(args.id as number, args.expected as ChatExpected, args.body as Record<string, unknown>, args.onEvent);
        return { value: null };
      case 'chat_stop':
        control.stopped.push(args.id as number);
        if (running && running.id <= (args.id as number)) running.end({ kind: 'other', text: 'This request was stopped.' });
        return { value: null };
    }
    return undefined;
  }
  return { answer, control };
}
