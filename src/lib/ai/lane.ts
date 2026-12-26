// The one lane to the open theme for the AIs: the apps connected from outside (#86) and the chat
// panel (#3). One tool runs at a time, in the order they came. The chat takes it for each tool, not
// for a whole request, so the others can still read while its AI thinks.

export type Who = 'app' | 'chat';

let last: Promise<unknown> = Promise.resolve();
let now: Who | null = null;

/** Whose tool runs now, or null: a stop meant for one must never cut off the other's. */
export const running = (): Who | null => now;

/** Runs `job` when it's its turn, and passes on what comes of it. Time limits start in the job, not before. */
export function run<T>(who: Who, job: () => Promise<T>): Promise<T> {
  const mine = last.then(async () => {
    now = who;
    try {
      return await job();
    } finally {
      now = null;
    }
  });
  // One that fails doesn't hold up the next.
  last = mine.catch(() => {});
  return mine;
}
