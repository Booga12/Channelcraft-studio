import { describe, expect, it, vi } from 'vitest';
import { checkFirst } from './health';

// Before Try in RetroBat, Export, Share and Publish the check opens by itself when something may
// look wrong (#26), but not for "Text cut short" alone (#70): a very long name cut with "..." is
// normal, so it only shows in the dialog and the top bar's count.
describe('checkFirst', () => {
  const ed = (kinds: string[]) => ({ healthIssues: kinds.map((kind) => ({ kind })), healthThen: null as unknown, showHealth: false });

  it('carries straight on with no problems or only cut-short ones', () => {
    for (const kinds of [[], ['cut-short'], ['cut-short', 'cut-short']]) {
      const e = ed(kinds);
      const run = vi.fn();
      checkFirst.call(e as never, 'Try in RetroBat', run);
      expect(run).toHaveBeenCalledOnce();
      expect(e.showHealth).toBe(false);
    }
  });

  it('opens the check first for anything else', () => {
    const e = ed(['cut-short', 'covered']);
    const run = vi.fn();
    checkFirst.call(e as never, 'Export', run);
    expect(run).not.toHaveBeenCalled();
    expect(e.showHealth).toBe(true);
    expect((e.healthThen as { label: string }).label).toBe('Export');
  });
});
