import { describe, expect, it, vi } from 'vitest';
import { checkFirst, checkShape, fixAllHealth, showHealthIssue } from './health';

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

// The preview's shape pill (#71) opens the check with only what doesn't fit on that TV shape.
describe('checking one TV shape', () => {
  const issue = (key: string, fix = true) => ({ kind: 'cut-short', key, element: key, views: ['system'], fix: fix ? { label: 'Fix', changes: [key] } : undefined });
  const ed = () => ({
    healthIssues: [issue('a'), issue('b'), issue('c', false)],
    shapeIssues: [issue('b'), issue('c', false)],
    healthThen: { label: 'Export', run: () => {} } as unknown,
    healthShape: false,
    showHealth: false,
    settings: { ratio: '4/3' },
    everyConsole: () => false,
    selected: '',
    view: 'system',
    commit: vi.fn(),
    group: (_: string, f: () => void) => f(),
    notify: vi.fn(),
    showScreen: vi.fn(),
  });

  it('opens the check for the shape, with nothing to carry on with', () => {
    const e = ed();
    checkShape.call(e as never);
    expect(e).toMatchObject({ healthShape: true, showHealth: true, healthThen: null });
  });

  it("fixes only the shape's problems with Fix all", () => {
    const e = ed();
    checkShape.call(e as never);
    fixAllHealth.call(e as never);
    expect(e.commit).toHaveBeenCalledWith('fixes for 4:3 only', ['b']);
    e.healthShape = false;
    fixAllHealth.call(e as never);
    expect(e.commit).toHaveBeenLastCalledWith('health check fixes', ['a', 'b']);
  });

  it('goes back to the whole check after Show me or before Export', () => {
    const e = ed();
    checkShape.call(e as never);
    showHealthIssue.call(e as never, issue('b') as never);
    expect(e).toMatchObject({ healthShape: false, showHealth: false, selected: 'b' });
    checkShape.call(e as never);
    e.healthIssues = [{ ...issue('d'), kind: 'covered' }];
    checkFirst.call(e as never, 'Export', () => {});
    expect(e).toMatchObject({ healthShape: false, showHealth: true });
  });
});
