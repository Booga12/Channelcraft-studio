// The first-run tour (#79): when each part shows by itself, and that every step has a control.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from './editor.svelte';
import { TOUR, whenQuiet } from './tour';

describe('which part shows by itself', () => {
  let kept: Record<string, string>;
  beforeEach(() => {
    kept = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('shows each part once; skipping Home leaves the editor’s', () => {
    const ed = new Editor();
    expect([ed.wantsTour('home'), ed.wantsTour('editor')]).toEqual([true, true]);
    ed.startTour();
    expect(ed.tour).toBe('home');
    ed.closeTour();
    expect(ed.tour).toBe(null);
    expect([ed.wantsTour('home'), ed.wantsTour('editor')]).toEqual([false, true]);
    ed.project = {} as Editor['project'];
    ed.startTour();
    expect(ed.tour).toBe('editor');
    ed.closeTour();
    expect([ed.wantsTour('home'), ed.wantsTour('editor')]).toEqual([false, false]);
  });

  it('leaves people who had the earlier tour alone', () => {
    kept['ccs.tourDone'] = '1';
    const ed = new Editor();
    expect([ed.wantsTour('home'), ed.wantsTour('editor')]).toEqual([false, false]);
  });
});

describe('waiting for a quiet moment', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('starts once, after things stayed quiet without a break', () => {
    let quiet = false;
    const run = vi.fn();
    whenQuiet(() => quiet, run);
    vi.advanceTimersByTime(60_000);
    quiet = true;
    vi.advanceTimersByTime(600);
    quiet = false;
    vi.advanceTimersByTime(100);
    quiet = true;
    vi.advanceTimersByTime(600);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('can be called off', () => {
    const run = vi.fn();
    whenQuiet(() => true, run)();
    vi.advanceTimersByTime(60_000);
    expect(run).not.toHaveBeenCalled();
  });
});

it('every step points at a control that exists', () => {
  const dir = join(import.meta.dirname, 'components');
  const src = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.svelte'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n');
  for (const s of [...TOUR.home.steps, ...TOUR.editor.steps]) {
    if (s.target === 'panel-presets') expect(src).toContain('data-tour="panel-{p.id}"');
    else expect(src, s.target).toMatch(new RegExp(`data-tour="${s.target}"|tour: '${s.target}'|data-tour=\\{[^}]*'${s.target}'`));
  }
});
