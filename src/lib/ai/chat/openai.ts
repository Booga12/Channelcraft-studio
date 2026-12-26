// The OpenAI format (#3), for LM Studio, Unsloth and other online AI. Services differ a lot in the details,
// so what comes in is read loosely, and what isn't known on a call goes back with it (Gemini keeps
// a signature there).

import { pictureText } from './ollama';
import { cutOff, isObj, list, num, type Obj, readArgs, str, teller, Thoughts, wentWrong } from './parse';
import { ChatFailure, type Conversation, type Send, type Start, type ToolCall, type TurnEnd } from './types';

/** The longest answer, in tokens. Thinking counts towards it, and can't be switched off everywhere. */
const ONLINE_ANSWER = 16_000;
/** For models and services that refuse so many: some allow less, and some count it as used in advance. */
const LESS = 4096;
const LOCAL_ANSWER = 6000;

/** What a service may say when the answer is allowed to be too long. Few of them say it clearly. */
const MAY_BE_LIMIT = ['other', 'tooLong', 'noCredit'];

/** A call while its pieces come in. */
interface Piece {
  index: unknown;
  id: string;
  name: string;
  args: string;
  /** What else the service put on it. */
  more: Obj;
  moreFn: Obj;
}

const complete = (json: string) => {
  try {
    JSON.parse(json);
    return true;
  } catch {
    return false;
  }
};

/** Adds a piece to the call it belongs to, or begins a new one. */
function addPiece(calls: Piece[], c: Obj) {
  const { index, id: anyId, type: _type, function: anyFn, ...more } = c;
  const id = str(anyId);
  const { name, arguments: args, ...moreFn } = isObj(anyFn) ? anyFn : ({} as Obj);
  let to: Piece | undefined;
  if (typeof index === 'number') to = calls.findLast((x) => x.index === index);
  else if (id) to = calls.find((x) => x.id === id);
  else to = calls.at(-1);
  // Some services give every call the same number, or no number and no id at all.
  if (to && id && to.id && to.id !== id) to = undefined;
  else if (to && !id && str(name) && to.name && complete(to.args)) to = undefined;
  if (!to) calls.push((to = { index, id, name: '', args: '', more: {}, moreFn: {} }));
  to.id ||= id;
  to.name ||= str(name);
  if (typeof args === 'string') to.args += args;
  else if (args !== undefined && args !== null) to.args = JSON.stringify(args);
  Object.assign(to.more, more);
  Object.assign(to.moreFn, moreFn);
}

/** Joins the pieces of the reasoning OpenRouter wants back, part by part. */
function addDetails(details: Obj[], pieces: unknown[]) {
  for (const p of pieces) {
    if (!isObj(p)) continue;
    const to = details.at(-1);
    if (!to || p.index === undefined || to.index !== p.index || to.type !== p.type) details.push({ ...p });
    else for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined) to[k] = ['text', 'summary', 'data'].includes(k) && typeof v === 'string' ? str(to[k]) + v : v;
  }
}

/** The text of a message, which some services send as a list of parts. */
const textOf = (v: unknown) => (Array.isArray(v) ? v.map((p) => (isObj(p) && p.type === 'text' ? str(p.text) : '')).join('') : str(v));

/** OpenAI itself has a new name for the limit, which others don't know yet. */
function isOpenAi(address: string | null) {
  try {
    return new URL(address ?? '').hostname === 'api.openai.com';
  } catch {
    return false;
  }
}

export function openai(s: Start, send: Send): Conversation {
  const tools = structuredClone(s.tools).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
  const messages: Obj[] = [{ role: 'system', content: s.system }];
  const local = s.service === 'lmstudio' || s.service === 'unsloth';
  const limitName = isOpenAi(s.address) ? 'max_completion_tokens' : 'max_tokens';
  // On this PC at least half of the room is left for the conversation.
  let limit = local ? Math.min(LOCAL_ANSWER, Math.floor((s.context ?? Infinity) / 2)) : ONLINE_ANSWER;
  let noReasoning = false;
  let made = 0;
  /** What became of the last answer, when it isn't in the conversation. */
  let missing = '';

  /** Some services refuse a user's message after a tool's answer or another user's message, so the AI says something in between. */
  function addUser(content: unknown, between: string) {
    if (['tool', 'user'].includes(str(messages.at(-1)?.role))) messages.push({ role: 'assistant', content: between });
    messages.push({ role: 'user', content });
  }

  /** Sends the conversation, and once more when the service refuses a setting that can be changed. */
  async function ask(o: Parameters<Send>[1]) {
    for (;;) {
      try {
        return await send({ messages: [...messages], tools, [limitName]: limit, ...(noReasoning ? { reasoning_effort: 'none' } : {}) }, o);
      } catch (e) {
        if (!(e instanceof ChatFailure) || e.started || o.signal.aborted) throw e;
        const { kind } = e.problem;
        if (kind === 'reasoning') {
          // It only uses tools in a format that isn't spoken here.
          if (noReasoning) throw new ChatFailure({ kind: 'noTools', text: "This model can't use the editor's tools here. Choose another model." });
          noReasoning = true;
        } else if (!local && limit > LESS && MAY_BE_LIMIT.includes(kind)) limit = LESS;
        else throw e;
      }
    }
  }

  return {
    user(text) {
      addUser(text, missing || '(No answer.)');
    },

    answers(answers) {
      for (const a of answers) messages.push({ role: 'tool', tool_call_id: a.id, content: a.text });
      // A tool's answer can only be text here, so pictures follow once every call has its answer.
      const seen = answers.filter((a) => a.ok && a.image);
      if (seen.length) addUser([{ type: 'text', text: pictureText(seen.map((a) => a.name)) }, ...seen.map((a) => ({ type: 'image_url', image_url: { url: `data:${a.image!.mime};base64,${a.image!.data}` } }))], 'Looking at the picture.');
    },

    async next({ signal, onText, onState }) {
      const thoughts = new Thoughts();
      const pieces: Piece[] = [];
      const details: Obj[] = [];
      let raw = '';
      let text = '';
      let reasoning = '';
      let refusal = false;
      let reason = '';
      let usage: Obj | null = null;
      const state = teller(onState);
      const say = (t: string) => {
        if (!t) return;
        state('writing');
        text += t;
        onText(t);
      };
      state(local ? 'loading' : 'thinking');

      await ask({
        signal,
        onItem(item) {
          if (!isObj(item)) return;
          if (item.error) throw wentWrong();
          if (isObj(item.usage)) usage = item.usage;
          const choice = list(item.choices)[0];
          if (!isObj(choice)) return;
          if (choice.finish_reason) reason = str(choice.finish_reason);
          if (reason === 'error') throw wentWrong();
          // Some answer in one go, with a message instead of pieces.
          const d = isObj(choice.delta) ? choice.delta : choice.message;
          if (!isObj(d)) return;
          if (str(d.reasoning_content) || str(d.reasoning) || list(d.reasoning_details).length) {
            reasoning += str(d.reasoning_content);
            addDetails(details, list(d.reasoning_details));
            state('thinking');
          }
          if (str(d.refusal)) refusal = true;
          const t = textOf(d.content);
          if (t) {
            raw += t;
            const shown = thoughts.push(t);
            if (thoughts.inside) state('thinking');
            say(shown);
          }
          for (const c of list(d.tool_calls)) {
            if (!isObj(c)) continue;
            state('calling');
            addPiece(pieces, c);
          }
        },
      });
      say(thoughts.rest());

      const calls: ToolCall[] = pieces.map((p) => ({ id: (p.id ||= `call_${++made}`), name: p.name, ...readArgs(p.args) }));
      let end: TurnEnd;
      if (reason === 'content_filter' || refusal) end = 'refused';
      else if (reason === 'length') end = 'cut-off';
      // Without a reason to stop, a call that can't be read may be half a call.
      else if (!reason && calls.some((c) => c.bad)) throw cutOff();
      else end = calls.length ? 'tools' : 'done';

      missing = end === 'cut-off' ? '(The answer was cut off.)' : '';
      if ((end === 'done' || end === 'tools') && (raw.trim() || calls.length)) {
        messages.push({
          role: 'assistant',
          content: raw,
          // Services that send these ask for them back (DeepSeek, OpenRouter); LM Studio and Unsloth don't.
          ...(reasoning && !local ? { reasoning_content: reasoning } : {}),
          ...(details.length && !local ? { reasoning_details: details } : {}),
          // Unreadable arguments would make some services refuse the whole conversation.
          ...(calls.length ? { tool_calls: pieces.map((p, i) => ({ ...p.more, id: p.id, type: 'function', function: { ...p.moreFn, name: p.name || 'unknown', arguments: calls[i].bad || !p.args.trim() ? '{}' : p.args } })) } : {}),
        });
      }
      const u = usage as Obj | null;
      return { text: text.trim(), calls: end === 'tools' ? calls : [], end, ...(u ? { usage: { input: num(u.prompt_tokens), output: num(u.completion_tokens) } } : {}) };
    },
  };
}
