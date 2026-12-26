// The page's end of the pipe to the AI (#3): api.chatSend made awaitable. Rust adds the address, the
// key and the model, and sends the answer back as whole JSON items over a channel.

import { Channel } from '@tauri-apps/api/core';
import { api, type ChatEvent, type ChatExpected, type ChatProblem } from '../../api';
import { ChatFailure, type Send } from './types';

let last = 0;
/** A number for a request. They only ever go up, also after a reload: Rust refuses one it has stopped already. */
export function nextId(): number {
  last = Math.max(last + 1, Date.now());
  return last;
}

/** What a promise stopped by the user fails with. */
export const stopped = () => new DOMException('Stopped', 'AbortError');

const isProblem = (e: unknown): e is ChatProblem => typeof e === 'object' && e !== null && 'kind' in e && 'text' in e;

/** A failure as a ChatFailure. What came instead of a problem is never repeated. */
export function failure(e: unknown, started = false): ChatFailure {
  if (e instanceof ChatFailure) return e;
  if (isProblem(e)) return new ChatFailure({ kind: e.kind, text: e.text, ...(e.retryAfter ? { retryAfter: e.retryAfter } : {}) }, started);
  return new ChatFailure({ kind: 'other', text: 'Something went wrong in ChannelCraft. Try again.' }, started);
}

/** Sends to the AI the request started with; Rust refuses when another one was chosen since. */
export function pipe(expected: ChatExpected): Send {
  return (body, { signal, onItem }) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(stopped());
      const id = nextId();
      let over = false;
      let started = false;
      const finish = (then: () => void) => {
        if (over) return;
        over = true;
        signal.removeEventListener('abort', stop);
        then();
      };
      // Doesn't wait for Rust: whatever still comes in is ignored from here on.
      const stop = () => {
        finish(() => reject(stopped()));
        void api.chatStop(id).catch(() => {});
      };
      signal.addEventListener('abort', stop);

      const channel = new Channel<ChatEvent>();
      channel.onmessage = (e) => {
        if (over) return;
        if (e.type === 'end') return finish(resolve);
        if (e.type === 'problem') return finish(() => reject(failure(e, started)));
        if (e.type !== 'data') return;
        try {
          for (const item of e.items) {
            if (over) return;
            started = true;
            onItem(JSON.parse(item));
          }
        } catch (err) {
          // Nothing more is wanted of an answer that can't be read.
          void api.chatStop(id).catch(() => {});
          finish(() => reject(err instanceof ChatFailure ? err : new ChatFailure({ kind: 'notUnderstood', text: 'The answer could not be understood. Try again.' }, true)));
        }
      };
      // The command returning means nothing yet: the end always comes over the channel. Only a
      // request that was refused before it began ends here.
      api.chatSend(id, expected, body, channel).catch((e: unknown) => finish(() => reject(failure(e, started))));
    });
}
