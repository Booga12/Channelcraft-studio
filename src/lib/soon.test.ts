import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { soon } from './soon';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('runs later, a few per frame, in order, without those taken back or stopping at one that fails', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const done: number[] = [];
  const undo = Array.from({ length: 10 }, (_, i) =>
    soon(() => {
      if (i === 2) throw new Error('no');
      done.push(i);
    }),
  );
  undo[1]();
  expect(done).toEqual([]);
  // One frame at a time: four pieces each (the one that failed counts).
  vi.advanceTimersToNextTimer();
  expect(done).toEqual([0, 3, 4]);
  vi.runAllTimers();
  expect(done).toEqual([0, 3, 4, 5, 6, 7, 8, 9]);
  // And again once it had stopped.
  soon(() => done.push(10));
  vi.runAllTimers();
  expect(done.at(-1)).toBe(10);
  quiet.mockRestore();
});
