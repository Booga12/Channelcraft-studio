// Development only: a stand-in for the AI services, to try the chat panel (#3) in the real app
// without a model, a key or any cost. It listens on this PC only and answers by script.
//
//   node dev/fake-ai.mjs           on port 8123
//   node dev/fake-ai.mjs 9000      on another port
//   node dev/fake-ai.mjs --usual   where Ollama (11434) and LM Studio (1234) usually are; quit those first
//
// In Settings > AI:
//   Ollama, LM Studio    with port 8123 (or found by themselves with --usual)
//   Other online AI      http://127.0.0.1:8123/openai/v1  (any key, or none)
//
// It first makes the highlights orange with a tool, then says one sentence. A word in the message
// makes it do something else:
//   talk      only text, no tool          slow      one word a second
//   hang      says nothing at all         cut       ends in the middle of the answer
//   badjson   a tool call that can't be read        long   stops at the length limit
//   small     Ollama gives less room than asked     redirect   sends the request somewhere else
//   reasoning  Other only: refuses tools until it's asked with reasoning_effort 'none', as OpenAI does
//   error401, error402, error429, error500 ...      that error, with a secret in it that must never show

import { createServer } from 'node:http';

const TOOL = { name: 'set_colors', args: { accent: 'FF8800' } };
const SAID = 'I made the highlights orange, so the selected game stands out.';
const MODELS = [
  { id: 'fake-good:latest', name: 'Fake good model', tools: true, vision: true, context: 131072 },
  { id: 'fake-blind:latest', name: 'Fake model without pictures', tools: true, vision: false, context: 32768 },
  { id: 'fake-small:latest', name: 'Fake model that is too small', tools: true, vision: false, context: 4096 },
  { id: 'fake-toolless:latest', name: 'Fake model without tools', tools: false, vision: false, context: 131072 },
];
/** LM Studio's loaded models: name and tokens. */
const loaded = new Map();
/** What Ollama says about the last request. */
let running = null;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (content) => (Array.isArray(content) ? content.map((p) => p.text ?? '').join(' ') : (content ?? ''));

/** What to do, from the last thing the user typed, and whether the tool was answered already. */
function script(body) {
  const list = body.messages ?? [];
  const asked = list.findLastIndex((m) => m.role === 'user' && !textOf(m.content).startsWith('Picture from'));
  const said = textOf(list[asked]?.content).toLowerCase();
  return { has: (w) => new RegExp(`\\b${w}\\b`).test(said), error: Number(/\berror(\d{3})\b/.exec(said)?.[1] ?? 0), answered: list.slice(asked + 1).some((m) => m.role === 'tool') };
}

function json(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}

/** Answers a chat request. `write` turns a piece of the answer into the service's own format. */
async function chat(req, res, body, type, write) {
  const s = script(body);
  let gone = false;
  res.on('close', () => {
    gone = !res.writableFinished;
    if (gone) console.log('  the app closed the connection');
  });
  if (s.error) return json(res, { error: { message: `secret ${req.headers.authorization ?? ''} C:\\Users\\secret`, type: 'secret' } }, s.error);
  if (s.has('reasoning') && req.url.startsWith('/openai/') && body.tools?.length && body.reasoning_effort !== 'none') {
    const message = `Function tools with reasoning_effort are not supported for ${body.model} in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.`;
    return json(res, { error: { message, type: 'invalid_request_error', param: 'reasoning_effort', code: null } }, 400);
  }
  if (s.has('redirect')) return res.writeHead(307, { location: 'http://127.0.0.1:9/' }).end();
  if (s.has('hang')) return;
  res.writeHead(200, { 'content-type': type });
  const send = async (piece, ms = 40) => {
    if (gone) return;
    res.write(write(piece));
    await wait(ms);
  };
  await wait(500);
  if (!s.answered && !s.has('talk')) {
    if (s.has('cut')) {
      await send({ text: 'I will' });
      return res.destroy();
    }
    await send({ call: { name: TOOL.name, args: s.has('badjson') ? '{"accent": "FF88' : TOOL.args } });
    await send({ end: s.has('long') ? 'length' : 'tool_calls' });
    return res.end(write(null));
  }
  for (const word of SAID.split(/(?<= )/)) await send({ text: word }, s.has('slow') ? 1000 : 40);
  if (s.has('cut')) return res.destroy();
  await send({ end: s.has('long') ? 'length' : 'stop' });
  res.end(write(null));
}

const ollamaLine = (model) => (p) => {
  if (!p) return '';
  const line = (message, more) => `${JSON.stringify({ model, created_at: new Date().toISOString(), message: { role: 'assistant', content: '', ...message }, done: false, ...more })}\n`;
  if (p.text) return line({ content: p.text });
  // Ollama gives the arguments as an object, so there is no such thing as unreadable JSON.
  if (p.call) return line({ tool_calls: [{ function: { index: 0, name: p.call.name, arguments: p.call.args } }] });
  return line({}, { done: true, done_reason: p.end === 'length' ? 'length' : 'stop', prompt_eval_count: 1200, eval_count: 40 });
};

const openAiEvent = (model) => (p) => {
  if (!p) return 'data: [DONE]\n\n';
  const event = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: 'fake', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  if (p.text) return event({ content: p.text });
  if (p.call) {
    const args = typeof p.call.args === 'string' ? p.call.args : JSON.stringify(p.call.args);
    const half = Math.ceil(args.length / 2);
    const piece = (f, more) => event({ tool_calls: [{ index: 0, ...more, function: f }] });
    return piece({ name: p.call.name, arguments: '' }, { id: 'call_1', type: 'function' }) + piece({ arguments: args.slice(0, half) }) + piece({ arguments: args.slice(half) });
  }
  return event({}, p.end);
};

/** Each request, by the path of the service it belongs to. */
async function answer(req, res, body) {
  const { pathname } = new URL(req.url, 'http://fake');
  const model = MODELS.find((m) => m.id === body.model);
  switch (`${req.method} ${pathname}`) {
    // Ollama
    case 'GET /api/tags':
      return json(res, {
        models: [...MODELS.map((m) => ({ name: m.id, model: m.id, digest: m.id })), { name: 'fake-cloud:latest', model: 'fake-cloud:latest', digest: 'cloud', remote_host: 'https://ollama.com:443', remote_model: 'fake' }],
      });
    case 'POST /api/show':
      if (!model) return json(res, { error: 'model not found' }, 404);
      return json(res, { capabilities: ['completion', ...(model.tools ? ['tools'] : []), ...(model.vision ? ['vision'] : [])], model_info: { 'general.architecture': 'fake', 'fake.context_length': model.context } });
    case 'GET /api/ps':
      return json(res, { models: running ? [running] : [] });
    case 'POST /api/chat':
      running = { name: body.model, model: body.model, context_length: script(body).has('small') ? 4096 : (body.options?.num_ctx ?? 4096) };
      return chat(req, res, body, 'application/x-ndjson', ollamaLine(body.model));
    // LM Studio
    case 'GET /api/v1/models':
      return json(res, {
        models: MODELS.map((m) => ({
          type: 'llm',
          key: m.id,
          display_name: m.name,
          max_context_length: m.context,
          capabilities: { vision: m.vision, trained_for_tool_use: m.tools },
          loaded_instances: loaded.has(m.id) ? [{ id: m.id, config: { context_length: loaded.get(m.id) } }] : [],
        })),
      });
    case 'POST /api/v1/models/load':
      await wait(3000);
      loaded.set(body.model, body.context_length);
      return json(res, { type: 'llm', instance_id: body.model, load_time_seconds: 3, status: 'loaded', load_config: { context_length: body.context_length } });
    case 'POST /api/v1/models/unload':
      loaded.delete(body.instance_id);
      return json(res, { instance_id: body.instance_id });
    // LM Studio's and any other service's OpenAI format
    case 'GET /v1/models':
    case 'GET /openai/v1/models':
      return json(res, { object: 'list', data: MODELS.map((m) => ({ id: m.id, name: m.name, object: 'model', context_length: m.context, supported_parameters: m.tools ? ['tools'] : [], architecture: { input_modalities: m.vision ? ['text', 'image'] : ['text'] } })) });
    case 'POST /v1/chat/completions':
    case 'POST /openai/v1/chat/completions':
      return chat(req, res, body, 'text/event-stream', openAiEvent(body.model));
    default:
      return json(res, { error: { message: 'Unknown address' } }, 404);
  }
}

const server = () =>
  createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    let body = {};
    try {
      body = JSON.parse(text || '{}');
    } catch {
      return json(res, { error: 'not JSON' }, 400);
    }
    console.log(`${req.method} ${req.url}${body.model ? `  ${body.model}` : ''}${body.messages ? `  ${body.messages.length} messages, ${body.tools?.length ?? 0} tools, ${text.length} characters` : ''}`);
    try {
      await answer(req, res, body);
    } catch (e) {
      console.error(e);
      res.destroy();
    }
  });

const ports = process.argv.includes('--usual') ? [11434, 1234] : [Number(process.argv[2]) || 8123];
for (const port of ports) {
  server()
    .on('error', (e) => {
      console.error(`Port ${port} can't be used (${e.code}).`);
      process.exitCode = 1;
    })
    .listen(port, '127.0.0.1', () => console.log(`Fake AI on http://127.0.0.1:${port}`));
}
