// Claude's own format (#3). Its answers go back exactly as they came, thinking and signatures
// included, and nothing sent before is ever changed: Claude refuses a history that was edited
// (platform.claude.com, "Prefix checks on thinking blocks").

import { cutOff, isObj, list, num, type Obj, readArgs, str, teller, wentWrong } from './parse';
import type { Conversation, Send, Start, ToolCall, TurnEnd } from './types';

/** Thinking counts towards it; only what is used is paid for. */
const MAX_TOKENS = 16_000;
const CACHE = { type: 'ephemeral' };

/** Older models refuse the effort setting. */
const hasEffort = (model: string) => !/^claude-(3|instant|haiku-4|sonnet-4-[0-5]|sonnet-4-2025|opus-4-[01]|opus-4-2025)/.test(model);

export function claude(s: Start, send: Send): Conversation {
  // The same system and tools every time. A mark of its own, so the next request finds them in the
  // cache too; the one on the whole body moves along with the conversation.
  const system = [{ type: 'text', text: s.system, cache_control: CACHE }];
  const tools = structuredClone(s.tools).map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  const messages: Obj[] = [];

  return {
    user(text) {
      messages.push({ role: 'user', content: [{ type: 'text', text }] });
    },

    answers(answers) {
      messages.push({
        role: 'user',
        content: answers.map((a) => ({
          type: 'tool_result',
          tool_use_id: a.id,
          // An answer that failed may only hold text.
          content: [{ type: 'text', text: a.text || (a.ok ? 'Done.' : 'It failed.') }, ...(a.ok && a.image ? [{ type: 'image', source: { type: 'base64', media_type: a.image.mime, data: a.image.data } }] : [])],
          ...(a.ok ? {} : { is_error: true }),
        })),
      });
    },

    async next({ signal, onText, onState }) {
      const blocks: Obj[] = [];
      /** The arguments of each call, which come in pieces of JSON. */
      const json = new Map<number, string>();
      const usage: Obj = {};
      let reason = '';
      let whole = false;
      let text = '';
      const state = teller(onState);
      const say = (t: string) => {
        if (!t) return;
        state('writing');
        text += t;
        onText(t);
      };
      state('thinking');

      const body = { system, tools, messages: [...messages], max_tokens: MAX_TOKENS, cache_control: CACHE, ...(hasEffort(s.model) ? { output_config: { effort: 'medium' } } : {}) };
      await send(body, {
        signal,
        onItem(item) {
          if (!isObj(item)) return;
          const at = num(item.index);
          const block = blocks[at];
          switch (item.type) {
            case 'message_start':
              if (isObj(item.message) && isObj(item.message.usage)) Object.assign(usage, item.message.usage);
              break;
            case 'content_block_start': {
              if (!isObj(item.content_block)) break;
              const b = { ...item.content_block };
              blocks[at] = b;
              if (b.type === 'thinking' || b.type === 'redacted_thinking') state('thinking');
              else if (b.type === 'tool_use') state('calling');
              else if (b.type === 'text' && b.text) say(`${text ? '\n\n' : ''}${str(b.text)}`);
              break;
            }
            case 'content_block_delta': {
              const d = item.delta;
              if (!block || !isObj(d)) break;
              if (d.type === 'text_delta') {
                if (!str(d.text)) break;
                // A new block of text after another starts on a line of its own.
                say(`${!block.text && text ? '\n\n' : ''}${str(d.text)}`);
                block.text = str(block.text) + str(d.text);
              } else if (d.type === 'input_json_delta') json.set(at, (json.get(at) ?? '') + str(d.partial_json));
              else if (d.type === 'thinking_delta') block.thinking = str(block.thinking) + str(d.thinking);
              else if (d.type === 'signature_delta') block.signature = d.signature;
              else if (d.type === 'citations_delta') block.citations = [...list(block.citations), d.citation];
              break;
            }
            case 'message_delta':
              if (isObj(item.delta) && item.delta.stop_reason) reason = str(item.delta.stop_reason);
              // Running totals, not steps.
              if (isObj(item.usage)) Object.assign(usage, Object.fromEntries(Object.entries(item.usage).filter(([, v]) => v !== null)));
              break;
            case 'message_stop':
              whole = true;
              break;
            case 'error':
              throw wentWrong();
          }
        },
      });
      if (!whole || !reason) throw cutOff();

      const calls: ToolCall[] = [];
      blocks.forEach((b, i) => {
        if (b.type !== 'tool_use') return;
        const read = json.get(i) ? readArgs(json.get(i)) : { args: b.input ?? {} };
        // What goes back has to be an object, also when what came wasn't readable.
        b.input = isObj(read.args) ? read.args : {};
        calls.push({ id: str(b.id), name: str(b.name), ...read });
      });
      let end: TurnEnd;
      if (reason === 'refusal') end = 'refused';
      else if (reason === 'tool_use') end = calls.length ? 'tools' : 'done';
      // Too long, or a reason that didn't exist yet: calls that may be half a call are never run.
      else end = (reason === 'end_turn' || reason === 'stop_sequence') && !calls.length ? 'done' : 'cut-off';

      if (end === 'done' || end === 'tools') {
        // Empty texts are refused in a request, and leaving them out doesn't count as an edit.
        const content = blocks.filter((b) => b && !(b.type === 'text' && !str(b.text).trim()));
        if (content.length) messages.push({ role: 'assistant', content });
      }
      const input = num(usage.input_tokens) + num(usage.cache_read_input_tokens) + num(usage.cache_creation_input_tokens);
      return { text: text.trim(), calls: end === 'tools' ? calls : [], end, ...(input || usage.output_tokens ? { usage: { input, output: num(usage.output_tokens) } } : {}) };
    },
  };
}
