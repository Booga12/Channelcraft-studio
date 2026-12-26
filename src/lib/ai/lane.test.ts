// The one lane for the AIs (#3, #86): in order, one at a time, and it's known whose turn it is.
import { describe, expect, it } from 'vitest';
import { run, running } from './lane';

describe('the lane', () => {
  it('runs one job at a time, in order, and says whose', async () => {
    const log: string[] = [];
    let go = () => {};
    const first = run('chat', async () => {
      log.push(`1 ${running()}`);
      await new Promise<void>((r) => (go = r));
      log.push(`1 still ${running()}`);
      return 'one';
    });
    const second = run('app', async () => (log.push(`2 ${running()}`), 'two'));
    await new Promise((r) => setTimeout(r, 10));
    expect(log).toEqual(['1 chat']);
    go();
    expect(await Promise.all([first, second])).toEqual(['one', 'two']);
    expect(log).toEqual(['1 chat', '1 still chat', '2 app']);
    expect(running()).toBeNull();
  });

  it('goes on after one that failed, which its caller hears', async () => {
    const bad = run('app', async () => {
      throw new Error('boom');
    });
    const next = run('chat', async () => running());
    await expect(bad).rejects.toThrow('boom');
    expect(await next).toBe('chat');
    expect(running()).toBeNull();
  });
});
