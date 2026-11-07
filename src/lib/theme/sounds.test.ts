import { describe, expect, it } from 'vitest';
import { MUSIC, RATE, SCROLL_SOUNDS, unfoldedSong, wavBytes } from './sounds';

describe('the app’s own sounds', () => {
  it('makes every scroll sound short and every song a loop of half a minute or so, never clipping', () => {
    for (const s of SCROLL_SOUNDS) {
      const a = s.make();
      expect(a.length / RATE, s.id).toBeLessThan(0.35);
      expect(Math.max(...a.map(Math.abs)), s.id).toBeLessThanOrEqual(1);
    }
    for (const m of MUSIC) {
      const t0 = performance.now();
      const a = m.make();
      expect(performance.now() - t0, `${m.id} is quick to make`).toBeLessThan(3000);
      const secs = a.length / RATE;
      expect(secs, m.id).toBeGreaterThan(20);
      expect(secs, m.id).toBeLessThan(60);
      let peak = 0;
      let sum = 0;
      for (const v of a) {
        peak = Math.max(peak, Math.abs(v));
        sum += v * v;
      }
      expect(peak, m.id).toBeLessThanOrEqual(1);
      // Not silent.
      expect(Math.sqrt(sum / a.length), m.id).toBeGreaterThan(0.05);
      // The same every time.
      expect(m.make()[1234]).toBe(a[1234]);
    }
  });

  it('has the scroll sounds and songs added in #51, under their own names', () => {
    const names = (list: typeof MUSIC) => Object.fromEntries(list.map((s) => [s.id, s.label]));
    expect(names(SCROLL_SOUNDS)).toMatchObject({ typewriter: 'Typewriter key', zap: 'Space zap', marimba: 'Soft marimba', switch: 'Light switch', thump: 'Soft thump', pluck: 'Guitar pluck' });
    expect(names(MUSIC)).toMatchObject({ jazz: 'Jazz Lounge', island: 'Island Breeze', spooky: 'Spooky Manor', fantasy: 'Fantasy Quest' });
    // Ids are file names in people's themes, so they must stay unique.
    for (const list of [SCROLL_SOUNDS, MUSIC]) expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
  });

  it('keeps the new sounds centered, the same every time, and their loops joined up', () => {
    const mean = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / a.length;
    for (const id of ['typewriter', 'zap', 'marimba', 'switch', 'thump', 'pluck']) {
      const s = SCROLL_SOUNDS.find((x) => x.id === id)!;
      const a = s.make();
      expect(Math.abs(mean(a)), id).toBeLessThan(0.002);
      // Starts and ends silent, so it doesn't click.
      expect(Math.abs(a[0]), id).toBeLessThan(0.01);
      expect(Math.abs(a[a.length - 1]), id).toBeLessThan(0.01);
      expect(s.make()).toEqual(a);
    }
    for (const id of ['jazz', 'island', 'spooky', 'fantasy']) {
      const a = MUSIC.find((x) => x.id === id)!.make();
      expect(Math.abs(mean(a)), id).toBeLessThan(0.002);
      // The jump from the last sample back to the first is no bigger than the jumps either side of it.
      const n = Math.floor(0.02 * RATE);
      let near = 0;
      for (let i = 1; i < n; i++) near = Math.max(near, Math.abs(a[i] - a[i - 1]), Math.abs(a[a.length - i] - a[a.length - i - 1]));
      expect(Math.abs(a[0] - a[a.length - 1]), id).toBeLessThan(near);
    }
  });

  it('lets every note in a looping song die away before its tail is folded back onto the start', () => {
    for (const id of ['jazz', 'island', 'spooky', 'fantasy']) {
      const u = unfoldedSong(id)!;
      expect(Math.abs(u.samples.length - u.end - u.tail * RATE), id).toBeLessThan(2);
      let peak = 0;
      for (const v of u.samples) peak = Math.max(peak, Math.abs(v));
      // A note still ringing when the tail runs out would be cut off, and click at the loop.
      let last = 0;
      for (let i = u.samples.length - Math.floor(0.1 * RATE); i < u.samples.length; i++) last = Math.max(last, Math.abs(u.samples[i]));
      expect(last / peak, id).toBeLessThan(0.001);
    }
  });

  it('holds Spooky Manor’s drone steady, with no dip where one bar meets the next', () => {
    const a = MUSIC.find((x) => x.id === 'spooky')!.make();
    // Bars 0 and 1 share their chord, so the low end should hold steady across the bar line (3.33 s)
    // and across the loop's own seam. Only the lows are kept (below about 100 Hz), and measured in
    // 0.1 s steps, starting a little in so the bell's ring is mostly out of the way.
    const k = 1 - Math.exp((-2 * Math.PI * 100) / RATE);
    let y1 = 0;
    let y2 = 0;
    const low = new Float32Array(a.length * 2);
    for (let i = 0; i < low.length; i++) {
      y1 += (a[i % a.length] - y1) * k;
      y2 += (y1 - y2) * k;
      low[i] = y2;
    }
    const w = Math.floor(0.1 * RATE);
    const level = (t: number) => {
      const i0 = Math.floor(t * RATE);
      let q = 0;
      for (let i = i0; i < i0 + w; i++) q += low[i] * low[i];
      return Math.sqrt(q / w);
    };
    const levels = [];
    for (let t = 0.5; t < 6.2; t += 0.1) levels.push(level(a.length / RATE + t));
    expect(Math.min(...levels) / Math.max(...levels)).toBeGreaterThan(0.8);
  });

  it('writes a playable .wav file', () => {
    const w = wavBytes(new Float32Array([0, 0.5, -0.5, 1]));
    const v = new DataView(w.buffer);
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...w.slice(8, 12))).toBe('WAVE');
    expect(v.getUint32(24, true)).toBe(RATE);
    expect(v.getUint32(40, true)).toBe(8);
    expect(v.getInt16(44 + 6, true)).toBe(32767);
  });
});
