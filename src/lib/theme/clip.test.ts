import { describe, expect, it } from 'vitest';
import { elements, parse } from '../xml/cst';
import { clipPath } from './clip';
import type { ResolvedElement } from './resolver';

const at = { x: 100, y: 750, ox: 0.5, oy: 0, rotation: 0 };
const el = (clipRect: string, storyboard = '', type = 'image') => {
  const doc = parse(`<x>${storyboard}</x>`);
  return { type, props: new Map([['clipRect', { value: clipRect }]]), complex: elements(doc.root!).map((node) => ({ name: 'storyboard', node })) } as unknown as ResolvedElement;
};
const whole = 'polygon(calc(-100px + 50%) calc(-750px + 0%), calc(900px + 50%) calc(-750px + 0%), calc(900px + 50%) calc(250px + 0%), calc(-100px + 50%) calc(250px + 0%))';

describe('RetroBat’s clipRect in the preview (#83)', () => {
  it('cuts at the same line of the screen wherever the picture’s origin is', () => {
    expect(clipPath(el('0 0 1 0.92'), at, 1000, 1000)).toBe(whole.replaceAll('250px', '170px'));
    expect(clipPath(el('0 0 1 0.92', '', 'text'), at, 1000, 1000)).toBeDefined();
  });

  it('never hides a picture that wipes in, or has a side of 0', () => {
    const wipe = '<storyboard><animation property="clipRect" to="0 0 1 1" begin="1200" duration="2700" mode="linear" /></storyboard>';
    expect(clipPath(el('0 0 1 0.01', wipe), at, 1000, 1000)).toBeUndefined();
    expect(clipPath(el('0 0 1 0', wipe), at, 1000, 1000)).toBeUndefined();
    for (const r of ['0 0 1 0', '0 0 0 1']) expect(clipPath(el(r), at, 1000, 1000)).toBe(whole);
    // Another animation leaves the cut as it is.
    expect(clipPath(el('0 0 1 0.92', '<storyboard><animation property="opacity" from="0" to="1" duration="300"/></storyboard>'), at, 1000, 1000)).toBeDefined();
  });

  it('leaves everything else whole', () => {
    for (const r of ['', '0 0 0 0', '0 0 1', 'a b c d']) expect(clipPath(el(r), at, 1000, 1000), r).toBeUndefined();
    expect(clipPath(el('0 0 1 0.5'), { ...at, rotation: 5 }, 1000, 1000)).toBeUndefined();
    expect(clipPath(el('0 0 1 0.5', '', 'video'), at, 1000, 1000)).toBeUndefined();
  });
});
