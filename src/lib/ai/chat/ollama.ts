// Ollama's own format (#3), not its OpenAI one: only this one can say how many tokens to use, and
// without that Ollama works with 4096 and silently drops the start of the conversation.

import { cutOff, isObj, list, num, type Obj, readArgs, str, teller, Thoughts, wentWrong } from './parse';
import type { Conversation, Send, Start, ToolCall, TurnEnd } from './types';

/** The longest answer of a local model, in tokens. */
export const LOCAL_ANSWER = 2048;

/** What goes with the pictures, which can't be part of a tool's answer. */
export const pictureText = (names: string[]) => `Picture from ${[...new Set(names)].join(' and ')}`;

export function ollama(s: Start, send: Send): Conversation {
  const tools = structuredClone(s.tools).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
  const messages: Obj[] = [{ role: 'system', content: s.system }];
  let made = 0;

  return {
    user(text) {
      messages.push({ role: 'user', content: text });
    },

    answers(answers) {
      for (const a of answers) messages.push({ role: 'tool', tool_name: a.name, tool_call_id: a.id, content: a.text });
      const seen = answers.filter((a) => a.ok && a.image);
      if (seen.length) messages.push({ role: 'user', content: pictureText(seen.map((a) => a.name)), images: seen.map((a) => a.image!.data) });
    },

    async next({ signal, onText, onState }) {
      const thoughts = new Thoughts();
      const calls: ToolCall[] = [];
      const sent: Obj[] = [];
      let raw = '';
      let thinking = '';
      let text = '';
      let last: Obj | null = null;
      const state = teller(onState);
      const say = (t: string) => {
        if (!t) return;
        state('writing');
        text += t;
        onText(t);
      };
      state('loading');

      const body = {
        messages: [...messages],
        tools,
        options: { ...(s.context ? { num_ctx: s.context } : {}), num_predict: LOCAL_ANSWER },
        keep_alive: '10m',
        // Too long has to be an error, not a conversation without its beginning.
        truncate: false,
        shift: false,
        // Thinking would use up the short answer. Models that can't think accept this too.
        think: false,
      };
      await send(body, {
        signal,
        onItem(item) {
          if (!isObj(item)) return;
          if (item.error) throw wentWrong();
          if (item.done === true) last = item;
          const m = item.message;
          if (!isObj(m)) return;
          if (str(m.thinking)) {
            thinking += str(m.thinking);
            state('thinking');
          }
          if (str(m.content)) {
            raw += str(m.content);
            const shown = thoughts.push(str(m.content));
            if (thoughts.inside) state('thinking');
            say(shown);
          }
          for (const c of list(m.tool_calls)) {
            if (!isObj(c) || !isObj(c.function)) continue;
            state('calling');
            const read = readArgs(c.function.arguments);
            const id = str(c.id) || `call_${++made}`;
            calls.push({ id, name: str(c.function.name), ...read });
            sent.push({ ...c, id, function: { ...c.function, arguments: isObj(read.args) ? read.args : {} } });
          }
        },
      });
      if (!last) throw cutOff();
      say(thoughts.rest());

      const done = last as Obj;
      const end: TurnEnd = done.done_reason === 'length' ? 'cut-off' : calls.length ? 'tools' : 'done';
      if (end !== 'cut-off' && (raw.trim() || calls.length)) messages.push({ role: 'assistant', content: raw, ...(thinking ? { thinking } : {}), ...(sent.length ? { tool_calls: sent } : {}) });
      const input = num(done.prompt_eval_count);
      const output = num(done.eval_count);
      return { text: text.trim(), calls: end === 'tools' ? calls : [], end, ...(input || output ? { usage: { input, output } } : {}) };
    },
  };
}
