// What the adapters share: reading what an AI sends without trusting its shape.

import { ChatFailure, type ToolCall, type TurnState } from './types';

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export const cutOff = () => new ChatFailure({ kind: 'cutOff', text: 'The answer was cut off.' }, true);
/** Rust turns a service's own errors into problems; this is for one that got through. */
export const wentWrong = () => new ChatFailure({ kind: 'other', text: 'The AI reported a problem halfway. Try again.' }, true);

/** The arguments of a call, whether they came as an object or as text. Nothing at all means none. */
export function readArgs(v: unknown): Pick<ToolCall, 'args' | 'bad'> {
  if (v === undefined || v === null) return { args: {} };
  if (typeof v !== 'string') return { args: v };
  if (!v.trim()) return { args: {} };
  try {
    let args: unknown = JSON.parse(v);
    // Some models write their JSON as text inside JSON.
    if (typeof args === 'string') args = JSON.parse(args);
    return { args: args ?? {} };
  } catch {
    return { args: {}, bad: v };
  }
}

/** Leaves out the thoughts some local models write before their answer, as <think>...</think>. */
export class Thoughts {
  #held = '';
  #at: 'start' | 'in' | 'out' = 'start';

  /** Whether it is thinking now. */
  get inside() {
    return this.#at === 'in';
  }

  /** What of the new text may be shown. */
  push(s: string): string {
    if (this.#at === 'out') return s;
    this.#held += s;
    if (this.#at === 'start') {
      const t = this.#held.trimStart();
      if (t.length < 7 && '<think>'.startsWith(t)) return '';
      this.#at = t.startsWith('<think>') ? 'in' : 'out';
      if (this.#at === 'out') return this.#held;
    }
    const end = this.#held.indexOf('</think>');
    if (end < 0) return '';
    this.#at = 'out';
    return this.#held.slice(end + 8).trimStart();
  }

  /** What was held back and turned out to be no thought. */
  rest(): string {
    return this.#at === 'start' ? this.#held : '';
  }
}

/** Says what the AI is doing, once per change. */
export function teller(onState: (s: TurnState) => void): (s: TurnState) => void {
  let now: TurnState | null = null;
  return (s) => {
    if (s !== now) onState((now = s));
  };
}
