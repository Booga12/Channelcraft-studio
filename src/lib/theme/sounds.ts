// Free sounds for themes, made by the app itself (nothing is downloaded, and nobody else owns
// them): short scroll sounds for carousels, lists and grids, and music loops for RetroBat's menus.
// Both are written into the theme as .wav files, which RetroBat plays.

export const RATE = 22050;

export interface SoundPreset {
  id: string;
  label: string;
  help: string;
  /** The sound as samples from -1 to 1 at RATE. */
  make: () => Float32Array;
}

// ---- building blocks ------------------------------------------------------------------------

type Wave = 'sine' | 'square' | 'triangle' | 'saw' | 'pulse';

function osc(w: Wave, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (w) {
    case 'sine':
      return Math.sin(2 * Math.PI * p);
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'pulse':
      return p < 0.25 ? 1 : -1;
    case 'triangle':
      return 4 * Math.abs(p - 0.5) - 1;
    case 'saw':
      return 2 * p - 1;
  }
}

/** A seeded random source, so every sound comes out the same each time. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Adds a note into `out`: a wave with an attack and a decay, from `start` seconds for `len` seconds.
 * `phase` starts the wave part way round (in cycles), so a held note can carry on from the last one.
 */
function note(out: Float32Array, start: number, len: number, freq: number, o: { wave?: Wave; vol?: number; attack?: number; release?: number; decay?: number; detune?: number; slide?: number; vibrato?: number; phase?: number }) {
  const { wave = 'sine', vol = 0.3, attack = 0.005, release = 0.05, decay = 0, detune = 0, slide = 0, vibrato = 0, phase = 0 } = o;
  const i0 = Math.floor(start * RATE);
  const n = Math.floor((len + release) * RATE);
  let ph = phase;
  let ph2 = 0.37;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const t = i / RATE;
    const env = (t < attack ? t / attack : 1) * (decay ? Math.exp(-t / decay) : 1) * (t > len ? Math.max(0, 1 - (t - len) / release) : 1);
    const f = freq * (1 + slide * t) * (1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t));
    ph += f / RATE;
    let v = osc(wave, ph);
    if (detune) {
      ph2 += (f * (1 + detune)) / RATE;
      v = (v + osc(wave, ph2)) / 2;
    }
    out[i0 + i] += v * env * vol;
  }
}

/** A soft noise burst (snare, hat, click). `tone` near 1 is bright, near 0 dull. */
function noise(out: Float32Array, start: number, len: number, o: { vol?: number; tone?: number; seed?: number }) {
  const { vol = 0.2, tone = 0.6, seed = 7 } = o;
  const r = rng(seed + Math.floor(start * 1000));
  const i0 = Math.floor(start * RATE);
  const n = Math.floor(len * RATE);
  let lp = 0;
  let prev = 0;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const w = r() * 2 - 1;
    lp += (w - lp) * (1 - tone * 0.9);
    // Bright noise keeps the highs (a high-pass), dull noise is the low-passed part.
    const v = tone > 0.5 ? w - prev * 0.95 : lp;
    prev = w;
    out[i0 + i] += v * vol * Math.exp((-i / RATE) * (6 / len));
  }
}

/** A kick drum: a quick falling sine. */
function kick(out: Float32Array, start: number, vol = 0.6) {
  const i0 = Math.floor(start * RATE);
  let ph = 0;
  for (let i = 0; i < 0.25 * RATE && i0 + i < out.length; i++) {
    const t = i / RATE;
    ph += (45 + 110 * Math.exp(-t * 30)) / RATE;
    out[i0 + i] += Math.sin(2 * Math.PI * ph) * Math.exp(-t * 14) * vol;
  }
}

/**
 * Something struck (a wooden bar, a steel drum, a bell, a piano string) as a few ringing tones,
 * each [times `freq`, loudness, seconds it takes to fade]. `bend` starts the pitch a little high,
 * like a drum that's just been hit.
 */
function modes(out: Float32Array, start: number, len: number, freq: number, parts: number[][], o: { vol?: number; attack?: number; release?: number; bend?: number }) {
  const { vol = 0.3, attack = 0.002, release = 0.05, bend = 0 } = o;
  const i0 = Math.floor(start * RATE);
  for (const [ratio, amp, fade] of parts) {
    const f = freq * ratio;
    // Tones too high for the sample rate would fold back as harsh noise.
    if (f > RATE * 0.45) continue;
    // Stops once it's too quiet to hear.
    const n = Math.floor(Math.min(len + release, fade * 9) * RATE);
    const step = Math.exp(-1 / (fade * RATE));
    // The wave is made by turning a point round a circle, which is quicker than sin(); a bend
    // needs sin() for its first moments, until the pitch has settled.
    const w = (2 * Math.PI * f) / RATE;
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    let x = 1;
    let y = 0;
    let ph = 0;
    let ring = 1;
    for (let i = 0; i < n && i0 + i < out.length; i++) {
      const t = i / RATE;
      const env = (t < attack ? t / attack : 1) * ring * (t > len ? Math.max(0, 1 - (t - len) / release) : 1);
      ring *= step;
      let v: number;
      if (bend && t < 0.15) {
        ph += (f * (1 + bend * Math.exp(-t / 0.02))) / RATE;
        x = Math.cos(2 * Math.PI * ph);
        v = y = Math.sin(2 * Math.PI * ph);
      } else {
        const x2 = x * cw - y * sw;
        y = x * sw + y * cw;
        x = x2;
        v = y;
      }
      out[i0 + i] += v * env * amp * vol;
    }
  }
}

/**
 * A plucked string (guitar, harp, double bass): a burst of noise going round a loop as long as
 * one wave, softened a little each time round (Karplus-Strong). `bright` near 1 is a sharp pick,
 * near 0 a soft finger; `ring` is how many seconds it takes to fade.
 */
function pluck(out: Float32Array, start: number, len: number, freq: number, o: { vol?: number; bright?: number; ring?: number; release?: number; seed?: number }) {
  const { vol = 0.3, bright = 0.5, ring = 1, release = 0.05, seed = 3 } = o;
  const r = rng(seed + Math.floor(start * 1000));
  // The loop is a whole number of samples plus a fraction, made up by an all-pass filter, so
  // high notes stay in tune. Averaging two samples adds half a sample.
  const period = RATE / freq;
  let size = Math.floor(period - 0.5);
  let frac = period - 0.5 - size;
  if (frac < 0.2) {
    size -= 1;
    frac += 1;
  }
  const ap = (1 - frac) / (1 + frac);
  const line = new Float32Array(size);
  let lp = 0;
  for (let i = 0; i < size; i++) {
    lp += (r() * 2 - 1 - lp) * (0.15 + bright * 0.85);
    line[i] = lp;
  }
  // Plucked a little way along the string, which takes out some of the buzz.
  const pickAt = Math.max(1, Math.floor(size / 7));
  const first = Float32Array.from(line, (v, i) => v - line[(i + size - pickAt) % size] * 0.5);
  // No offset, so the string swings around the middle.
  const mean = first.reduce((s, v) => s + v, 0) / size;
  line.set(first.map((v) => v - mean));
  const loss = Math.exp(-period / RATE / ring);
  const i0 = Math.floor(start * RATE);
  const n = Math.floor((len + release) * RATE);
  let k = 0;
  let prev = 0;
  let apIn = 0;
  let apOut = 0;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const x = line[k];
    const avg = (x + prev) * 0.5;
    prev = x;
    apOut = ap * avg + apIn - ap * apOut;
    apIn = avg;
    line[k] = apOut * loss;
    k = (k + 1) % size;
    const t = i / RATE;
    // A very short rise, so the pluck doesn't start with a click.
    out[i0 + i] += x * vol * Math.min(1, t / 0.0015) * (t > len ? Math.max(0, 1 - (t - len) / release) : 1);
  }
}

/** A breathy, flute-like note: a soft tone that swells in, with a little air and a slow wobble. */
function flute(out: Float32Array, start: number, len: number, freq: number, vol = 0.2) {
  const r = rng(91 + Math.floor(start * 1000));
  const i0 = Math.floor(start * RATE);
  const release = 0.12;
  const n = Math.floor((len + release) * RATE);
  let ph = 0;
  let air = 0;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.06) * (t > len ? Math.max(0, 1 - (t - len) / release) : 1);
    // The wobble only comes in once the note has settled, like a real player.
    const vib = 0.005 * Math.min(1, Math.max(0, (t - 0.18) / 0.3)) * Math.sin(2 * Math.PI * 5 * t);
    ph += (freq * (1 + vib)) / RATE;
    const p = 2 * Math.PI * ph;
    air += (r() * 2 - 1 - air) * 0.3;
    // More air at the start of the note (the "chiff"), then a little all the way through.
    const breath = air * (0.05 + 0.25 * Math.exp(-t / 0.04));
    out[i0 + i] += (Math.sin(p) + 0.2 * Math.sin(2 * p) + 0.06 * Math.sin(3 * p) + breath) * env * vol;
  }
}

/** Noise that swells and fades (a brush on a drum, a shaker). `tone` near 1 is bright, near 0 dull. */
function hiss(out: Float32Array, start: number, len: number, o: { vol?: number; tone?: number; rise?: number; seed?: number }) {
  const { vol = 0.2, tone = 0.6, rise = 0.3, seed = 5 } = o;
  const r = rng(seed + Math.floor(start * 1000));
  const i0 = Math.floor(start * RATE);
  const n = Math.floor(len * RATE);
  // The difference of a fast and a slow smoothing keeps a band of the noise.
  const fast = 0.15 + tone * 0.8;
  const slow = 0.01 + tone * 0.35;
  let a = 0;
  let b = 0;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const w = r() * 2 - 1;
    a += (w - a) * fast;
    b += (w - b) * slow;
    const u = i / n;
    const env = u < rise ? u / rise : (1 - (u - rise) / (1 - rise)) ** 2;
    out[i0 + i] += (a - b) * env * vol;
  }
}

/** Takes out any slow drift away from the middle, so the sound swings evenly around zero. */
function centered(out: Float32Array): Float32Array {
  let x0 = 0;
  let y0 = 0;
  for (let i = 0; i < out.length; i++) {
    const y = out[i] - x0 + 0.995 * y0;
    x0 = out[i];
    out[i] = y0 = y;
  }
  return out;
}

/** Keeps the loudest moment just under full, with soft edges at the start and end (none if `fade` is 0). */
function finish(out: Float32Array, fade = 0.004): Float32Array {
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.89 / peak : 1;
  const f = Math.floor(fade * RATE);
  for (let i = 0; i < out.length; i++) {
    const e = f ? Math.min(1, i / Math.max(1, f), (out.length - 1 - i) / Math.max(1, f)) : 1;
    // A gentle soft clip keeps loud chords from sounding harsh.
    out[i] = Math.tanh(out[i] * g * 1.1) * e;
  }
  return out;
}

const buf = (secs: number) => new Float32Array(Math.ceil(secs * RATE));

// ---- scroll sounds ---------------------------------------------------------------------------

export const SCROLL_SOUNDS: SoundPreset[] = [
  { id: 'click', label: 'Soft click', help: 'A quiet, short click', make: () => { const o = buf(0.05); noise(o, 0, 0.03, { vol: 0.5, tone: 0.3 }); note(o, 0, 0.01, 2200, { vol: 0.15, decay: 0.008 }); return finish(o); } },
  { id: 'tick', label: 'Wood tick', help: 'Like a wooden block', make: () => { const o = buf(0.07); note(o, 0, 0.02, 1500, { vol: 0.5, decay: 0.012, release: 0.02 }); note(o, 0, 0.02, 3100, { vol: 0.15, decay: 0.006 }); return finish(o); } },
  { id: 'blip', label: '8-bit blip', help: 'A classic console beep', make: () => { const o = buf(0.06); note(o, 0, 0.04, 988, { wave: 'square', vol: 0.3, release: 0.01 }); return finish(o); } },
  { id: 'pop', label: 'Bubble pop', help: 'A round, rising pop', make: () => { const o = buf(0.08); note(o, 0, 0.05, 520, { vol: 0.5, slide: 9, decay: 0.03, release: 0.02 }); return finish(o); } },
  { id: 'chime', label: 'Glass chime', help: 'A small, bright bell', make: () => { const o = buf(0.3); note(o, 0, 0.02, 1760, { vol: 0.4, decay: 0.09, release: 0.2 }); note(o, 0, 0.02, 2637, { vol: 0.2, decay: 0.06, release: 0.15 }); return finish(o); } },
  { id: 'swish', label: 'Swish', help: 'A soft whoosh', make: () => { const o = buf(0.14); noise(o, 0, 0.13, { vol: 0.5, tone: 0.75 }); return finish(o, 0.03); } },
  { id: 'coin', label: 'Arcade coin', help: 'Two quick rising notes', make: () => { const o = buf(0.14); note(o, 0, 0.04, 988, { wave: 'square', vol: 0.25, release: 0.005 }); note(o, 0.045, 0.07, 1319, { wave: 'square', vol: 0.25, decay: 0.08, release: 0.02 }); return finish(o); } },
  {
    id: 'typewriter',
    label: 'Typewriter key',
    help: 'A crisp mechanical clack',
    make: () => {
      const o = buf(0.09);
      // The key hitting home: a sharp tap, the metal ringing briefly and a thud from the body.
      // (The edges fade quickly, so the tap at the very start isn't softened away.)
      noise(o, 0, 0.012, { vol: 0.6, tone: 0.95, seed: 3 });
      modes(o, 0, 0.03, 2350, [[1, 1, 0.012], [1.63, 0.6, 0.008], [2.71, 0.35, 0.005]], { vol: 0.3, attack: 0.0005 });
      modes(o, 0, 0.03, 380, [[1, 1, 0.014]], { vol: 0.2, attack: 0.001 });
      // The key springing back, quieter.
      noise(o, 0.032, 0.008, { vol: 0.25, tone: 0.95, seed: 4 });
      modes(o, 0.032, 0.02, 1900, [[1, 1, 0.007], [1.7, 0.5, 0.005]], { vol: 0.12, attack: 0.0005 });
      return finish(centered(o), 0.001);
    },
  },
  {
    id: 'zap',
    label: 'Space zap',
    help: 'A quick sci-fi “pew” dropping in pitch',
    make: () => {
      const o = buf(0.14);
      let ph = 0;
      for (let i = 0; i < o.length; i++) {
        const t = i / RATE;
        // Falls fast from high to low, the "pew".
        ph += (220 + 1700 * Math.exp(-t * 28)) / RATE;
        const env = Math.min(1, t / 0.002) * Math.exp(-t / 0.05);
        o[i] = (0.6 * Math.sin(2 * Math.PI * ph) + 0.25 * osc('square', ph)) * env;
      }
      return finish(centered(o));
    },
  },
  {
    id: 'marimba',
    label: 'Soft marimba',
    help: 'A warm, woody mallet note',
    make: () => {
      const o = buf(0.24);
      // A marimba bar rings at its note and four times higher, plus a faint high overtone.
      modes(o, 0, 0.2, 523.25, [[1, 1, 0.1], [3.98, 0.22, 0.025], [9.2, 0.05, 0.008]], { vol: 0.5, attack: 0.002, release: 0.04 });
      // The soft mallet touching the wood.
      noise(o, 0, 0.01, { vol: 0.1, tone: 0.2, seed: 9 });
      return finish(centered(o));
    },
  },
  {
    id: 'switch',
    label: 'Light switch',
    help: 'A tidy click-clack',
    make: () => {
      const o = buf(0.07);
      // Click: the switch tipping over. Clack: it landing, a little lower.
      noise(o, 0, 0.005, { vol: 0.5, tone: 0.95, seed: 6 });
      modes(o, 0, 0.012, 3600, [[1, 1, 0.004], [1.45, 0.5, 0.003]], { vol: 0.3, attack: 0.0003 });
      noise(o, 0.026, 0.007, { vol: 0.45, tone: 0.9, seed: 8 });
      modes(o, 0.026, 0.02, 2300, [[1, 1, 0.006], [0.4, 0.6, 0.008]], { vol: 0.35, attack: 0.0003 });
      return finish(centered(o), 0.001);
    },
  },
  {
    id: 'thump',
    label: 'Soft thump',
    help: 'A deep, gentle bump for quiet or dark themes',
    make: () => {
      const o = buf(0.14);
      let ph = 0;
      for (let i = 0; i < o.length; i++) {
        const t = i / RATE;
        ph += (70 + 80 * Math.exp(-t * 40)) / RATE;
        const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.035);
        // A touch of the octave above, so small speakers can still hear it.
        o[i] = (Math.sin(2 * Math.PI * ph) + 0.25 * Math.sin(4 * Math.PI * ph)) * env * 0.6;
      }
      noise(o, 0, 0.03, { vol: 0.12, tone: 0.1, seed: 2 });
      return finish(centered(o), 0.01);
    },
  },
  {
    id: 'pluck',
    label: 'Guitar pluck',
    help: 'A short plucked string note',
    make: () => {
      const o = buf(0.26);
      pluck(o, 0, 0.2, 329.63, { vol: 0.6, bright: 0.7, ring: 0.18, release: 0.05, seed: 12 });
      return finish(centered(o), 0.0015);
    },
  },
];

// ---- music -------------------------------------------------------------------------------------

/** A chord as MIDI notes (root first). */
const chord = (root: number, kind: 'maj' | 'min' | 'maj7' | 'min7' | 'sus') => [root, root + (kind === 'min' || kind === 'min7' ? 3 : kind === 'sus' ? 5 : 4), root + 7, ...(kind === 'maj7' ? [root + 11] : kind === 'min7' ? [root + 10] : [])];

interface Song {
  bpm: number;
  bars: number;
  chords: number[][];
  /** Everything played in one bar, given its chord, bar number and start time. */
  bar: (o: Float32Array, c: number[], bar: number, t0: number, beat: number) => void;
  /**
   * How long the last notes may ring on past the end (seconds). When it's given, it's long enough
   * for everything to fade out, so the loop joins up smoothly without the short fade at its ends.
   */
  tail?: number;
}

/** The song being made, so each song gets its own tune. */
let songSeed = 0;

/** Plays the whole song, with its tail still on the end; `end` is where the loop goes round. */
function play(s: Song, seed: number) {
  songSeed = seed;
  const beat = 60 / s.bpm;
  const o = buf(s.bars * 4 * beat + (s.tail ?? 0.3));
  for (let b = 0; b < s.bars; b++) s.bar(o, s.chords[b % s.chords.length], b, b * 4 * beat, beat);
  return { o, end: Math.floor(s.bars * 4 * beat * RATE) };
}

function render(s: Song, seed: number): Float32Array {
  const { o, end } = play(s, seed);
  // Cut at the bar line so the loop joins up; the tail is folded back onto the start.
  for (let i = end; i < o.length; i++) o[i - end] += o[i];
  return finish(o.slice(0, end), s.tail ? 0 : 0.002);
}

/** A tune written out, one list per bar: [beat it starts on, how many beats, MIDI note]. */
type Tune = [number, number, number][][];

/** Swung eighth notes: the second of each pair comes late, two thirds of the way through the beat. */
const swing = (i: number) => Math.floor(i / 2) + (i % 2 ? 2 / 3 : 0);

/** A mellow piano note: the higher overtones are quieter and fade sooner. Low notes ring longer. */
function piano(o: Float32Array, t: number, len: number, n: number, vol: number) {
  const f = hz(n);
  const d = Math.min(2.2, 1.1 * Math.sqrt(440 / f));
  modes(o, t, len, f, [[1, 1, d], [2.002, 0.4, d * 0.6], [3.005, 0.16, d * 0.4], [4.01, 0.07, d * 0.3], [5.02, 0.03, d * 0.2]], { vol, attack: 0.004, release: 0.15 });
}

/** A steel drum note: strong octave and twelfth above, and a little bend as the drum settles. */
function steelDrum(o: Float32Array, t: number, len: number, n: number, vol: number) {
  modes(o, t, len, hz(n), [[1, 1, 0.75], [2.003, 0.55, 0.4], [3.0, 0.22, 0.22], [4.01, 0.08, 0.12]], { vol, attack: 0.004, release: 0.12, bend: 0.012 });
}

/** A music box note: a pure, high ring with the faint metallic overtones of a comb tooth. */
function musicBox(o: Float32Array, t: number, n: number, vol: number, out = 0) {
  // Each tooth is a touch out of tune (`out`, in parts of a semitone), which sounds old and eerie.
  const f = hz(n + out);
  modes(o, t, 1.6, f, [[1, 1, 1.4], [2.0, 0.08, 0.5], [5.4, 0.2, 0.09], [11.6, 0.06, 0.03]], { vol, attack: 0.0015, release: 0.3 });
  noise(o, t, 0.004, { vol: vol * 0.3, tone: 0.95, seed: 17 });
}

/** A deep church-like bell: its hum, the note, and the minor third and fifth bells are known for. */
function bell(o: Float32Array, t: number, n: number, vol: number) {
  modes(o, t, 3.2, hz(n), [[0.5, 0.5, 2.6], [1, 1, 1.8], [1.19, 0.45, 1.3], [1.5, 0.3, 1.1], [2.0, 0.35, 0.8], [2.67, 0.18, 0.5]], { vol, attack: 0.003, release: 0.6 });
}

/** A brushed cymbal (ride): a few clashing high tones over a little sizzle. */
function ride(o: Float32Array, t: number, vol: number) {
  modes(o, t, 0.4, 3150, [[1, 0.6, 0.35], [1.41, 0.5, 0.3], [1.87, 0.4, 0.25], [2.29, 0.3, 0.2]], { vol: vol * 0.25, attack: 0.001, release: 0.1 });
  noise(o, t, 0.25, { vol: vol * 0.3, tone: 0.95, seed: 23 });
}

/** A melody line that keeps to the chord on the beat: phrases repeat (A A B A) so it sings along. */
function melody(c: number[], bar: number, steps: number, octave: number): (number | null)[] {
  const phrase = [0, 0, 1, 0][Math.floor(bar / 2) % 4];
  const rr = rng(songSeed * 977 + phrase * 31 + (bar % 2) * 7);
  const tones = [...c.slice(0, 3), c[0] + 12].map((n) => n + octave);
  return Array.from({ length: steps }, (_, i) => (rr() < (i % 2 ? 0.45 : 0.85) ? tones[Math.floor(rr() * tones.length)] : null));
}

/** Jazz Lounge's chords, in F: Gm7, C7, Fmaj7, Dm7, then round again ending on D7 to lead back. */
const JAZZ_CHORDS = [
  [55, 58, 62, 65],
  [48, 52, 55, 58],
  [53, 57, 60, 64],
  [50, 53, 57, 60],
  [55, 58, 62, 65],
  [48, 52, 55, 58],
  [53, 57, 60, 64],
  [50, 54, 57, 60],
];

/** Spooky Manor's music-box tune, in D minor. */
const SPOOKY_TUNE: Tune = [
  [[0, 1.5, 81], [1.5, 0.5, 79], [2, 1, 77], [3, 1, 76]],
  [[0, 1, 74], [1, 1, 77], [2, 2, 81]],
  [[0, 1.5, 82], [1.5, 0.5, 81], [2, 1, 79], [3, 1, 74]],
  [[0, 1, 73], [1, 1, 76], [2, 1, 81], [3, 1, 79]],
  [[0, 1.5, 77], [1.5, 0.5, 76], [2, 1, 74], [3, 1, 69]],
  [[0, 1, 70], [1, 1, 74], [2, 2, 77]],
  [[0, 1, 79], [1, 1, 75], [2, 2, 82]],
  [[0, 1.5, 81], [1.5, 0.5, 79], [2, 1, 76], [3, 1, 73]],
  [[0, 1, 74], [1, 1, 81], [2, 1, 77], [3, 1, 86]],
  [[0, 2, 82], [2, 1, 79], [3, 1, 74]],
  [[0, 1, 76], [1, 1, 85], [2, 1, 81], [3, 1, 79]],
  [[0, 3, 74]],
];

/** Fantasy Quest's flute tune, in G major. */
const FANTASY_TUNE: Tune = [
  [[0, 1, 71], [1, 1, 74], [2, 2, 79]],
  [[0, 1, 78], [1, 0.5, 76], [1.5, 0.5, 74], [2, 2, 69]],
  [[0, 1.5, 79], [1.5, 0.5, 78], [2, 1, 76], [3, 1, 71]],
  [[0, 1, 72], [1, 1, 76], [2, 2, 74]],
  [[0, 1, 71], [1, 1, 74], [2, 1, 79], [3, 1, 81]],
  [[0, 1.5, 81], [1.5, 0.5, 78], [2, 2, 74]],
  [[0, 1, 76], [1, 1, 79], [2, 1, 76], [3, 1, 72]],
  [[0, 3, 74]],
  [[0, 1, 79], [1, 1, 83], [2, 1, 81], [3, 1, 79]],
  [[0, 1.5, 76], [1.5, 0.5, 74], [2, 2, 72]],
  [[0, 1, 74], [1, 1, 79], [2, 2, 83]],
  [[0, 2, 81], [2, 1, 78], [3, 1, 74]],
  [[0, 1, 76], [1, 1, 79], [2, 1, 84], [3, 1, 83]],
  [[0, 1.5, 81], [1.5, 0.5, 79], [2, 1, 78], [3, 1, 81]],
  [[0, 3, 79]],
  [[1, 1, 74], [2, 1, 72], [3, 1, 69]],
];

const SONGS: Record<string, { label: string; help: string; seed: number; song: Song }> = {
  chiptune: {
    label: 'Arcade Hero',
    help: 'Upbeat 8-bit chiptune',
    seed: 11,
    song: {
      bpm: 140,
      bars: 16,
      chords: [chord(57, 'min'), chord(53, 'maj'), chord(48, 'maj'), chord(55, 'maj')],
      bar(o, c, b, t0, beat) {
        const e = beat / 2;
        melody(c, b, 8, 24).forEach((n, i) => n && note(o, t0 + i * e, e * 0.8, hz(n), { wave: 'pulse', vol: 0.16, release: 0.02 }));
        for (let i = 0; i < 8; i++) note(o, t0 + i * e, e * 0.9, hz(c[0] - 12 + (i % 2 ? 12 : 0)), { wave: 'triangle', vol: 0.35, release: 0.01 });
        for (let i = 0; i < 16; i++) note(o, t0 + (i * beat) / 4, beat / 4.5, hz(c[i % 3] + 12), { wave: 'square', vol: 0.05, release: 0.005 });
        for (let i = 0; i < 4; i++) {
          if (i % 2 === 0) kick(o, t0 + i * beat, 0.5);
          else noise(o, t0 + i * beat, 0.12, { vol: 0.35, tone: 0.4 });
          noise(o, t0 + i * beat + e, 0.03, { vol: 0.12, tone: 0.9 });
        }
      },
    },
  },
  synthwave: {
    label: 'Night Drive',
    help: 'Synthwave with warm pads and a steady beat',
    seed: 23,
    song: {
      bpm: 100,
      bars: 16,
      chords: [chord(57, 'min'), chord(53, 'maj7'), chord(48, 'maj'), chord(55, 'sus')],
      bar(o, c, b, t0, beat) {
        for (const n of c) note(o, t0, beat * 3.8, hz(n), { wave: 'saw', vol: 0.07, attack: 0.3, release: 0.5, detune: 0.006 });
        for (let i = 0; i < 8; i++) note(o, t0 + (i * beat) / 2, beat / 2.4, hz(c[0] - 24), { wave: 'saw', vol: 0.18, release: 0.03 });
        if (b >= 4) melody(c, b, 4, 12).forEach((n, i) => n && note(o, t0 + i * beat, beat * 0.9, hz(n), { wave: 'triangle', vol: 0.18, release: 0.2, vibrato: 0.004 }));
        for (let i = 0; i < 4; i++) {
          kick(o, t0 + i * beat, 0.45);
          if (i % 2) noise(o, t0 + i * beat, 0.25, { vol: 0.3, tone: 0.45 });
        }
      },
    },
  },
  lofi: {
    label: 'Cozy Lo-fi',
    help: 'Slow, mellow keys with a lazy beat',
    seed: 37,
    song: {
      bpm: 78,
      bars: 12,
      chords: [chord(53, 'maj7'), chord(52, 'min7'), chord(50, 'min7'), chord(48, 'maj7')],
      bar(o, c, b, t0, beat) {
        // Soft keys: each chord note a little after the last, like a hand on a piano.
        c.forEach((n, k) => note(o, t0 + k * 0.025, beat * 1.8, hz(n), { vol: 0.12, decay: 1.4, release: 0.4 }));
        c.forEach((n, k) => note(o, t0 + 2 * beat + k * 0.025, beat * 1.6, hz(n), { vol: 0.09, decay: 1.2, release: 0.4 }));
        note(o, t0, beat * 1.5, hz(c[0] - 24), { wave: 'triangle', vol: 0.3, release: 0.1 });
        note(o, t0 + 2.5 * beat, beat, hz(c[2] - 24), { wave: 'triangle', vol: 0.25, release: 0.1 });
        melody(c, b, 4, 12).forEach((n, i) => n && i % 2 === 0 && note(o, t0 + i * beat + 0.06, beat * 0.8, hz(n), { vol: 0.08, decay: 0.6, release: 0.3 }));
        kick(o, t0, 0.4);
        kick(o, t0 + 2.6 * beat, 0.3);
        noise(o, t0 + beat, 0.2, { vol: 0.18, tone: 0.3 });
        noise(o, t0 + 3 * beat, 0.2, { vol: 0.18, tone: 0.3 });
        // Swung hats.
        for (let i = 0; i < 4; i++) {
          noise(o, t0 + i * beat, 0.04, { vol: 0.06, tone: 0.9 });
          noise(o, t0 + i * beat + beat * 0.62, 0.03, { vol: 0.04, tone: 0.9 });
        }
      },
    },
  },
  ambient: {
    label: 'Calm Space',
    help: 'Slow, floating pads and bells, no drums',
    seed: 41,
    song: {
      bpm: 60,
      bars: 10,
      chords: [chord(50, 'sus'), chord(48, 'maj7'), chord(45, 'min7'), chord(47, 'sus'), chord(48, 'maj')],
      bar(o, c, b, t0, beat) {
        for (const n of c) note(o, t0, beat * 3.6, hz(n), { wave: 'triangle', vol: 0.1, attack: 1.2, release: 1.2, detune: 0.004 });
        note(o, t0, beat * 3.6, hz(c[0] - 12), { vol: 0.16, attack: 1, release: 1.2 });
        melody(c, b, 4, 24).forEach((n, i) => n && i % 2 === b % 2 && note(o, t0 + i * beat, 0.05, hz(n), { vol: 0.07, decay: 1.1, release: 1.5 }));
      },
    },
  },
  jazz: {
    label: 'Jazz Lounge',
    help: 'Walking bass, brushed drums, mellow piano',
    seed: 53,
    song: {
      bpm: 112,
      bars: 16,
      tail: 1.5,
      chords: JAZZ_CHORDS,
      bar(o, c, b, t0, beat) {
        // Walking bass: a note on every beat, stepping to the next chord's root from a half step away.
        const low = (n: number) => 36 + ((n - 36) % 12);
        const r = low(c[0]);
        const next = low(JAZZ_CHORDS[(b + 1) % JAZZ_CHORDS.length][0]);
        const walk = b % 2 ? [r, r + 2, r + c[1] - c[0], next + 1] : [r, r + c[1] - c[0], r + 7, next - 1];
        walk.forEach((n, i) => {
          pluck(o, t0 + i * beat, beat * 0.9, hz(n), { vol: 0.5, bright: 0.25, ring: 0.9, release: 0.06, seed: 31 + i });
          note(o, t0 + i * beat, beat * 0.9, hz(n), { vol: 0.12, decay: 0.5, release: 0.06 });
        });
        // Piano chords without the root (the bass has it), on the "Charleston" rhythm.
        const voicing = [c[1], c[2], c[3], c[0] + 14].map((n) => (n < 57 ? n + 12 : n));
        const hits = b % 2 ? [[2 / 3, 1], [2 + 2 / 3, 1]] : [[0, 0.7], [1 + 2 / 3, 1.2]];
        for (const [at, len] of hits) voicing.forEach((n, k) => piano(o, t0 + at * beat + k * 0.012, len * beat, n, 0.06));
        // A lazy, swung piano melody once the band has settled in.
        if (b >= 4) melody(c, b, 8, 12).forEach((n, i) => n && piano(o, t0 + swing(i) * beat, beat * 0.55, n, 0.13));
        // Brushes: a soft ride pattern ("ding, ding-a ding"), a swish on 2 and 4, and a quiet kick.
        [0, 1, 1 + 2 / 3, 2, 3, 3 + 2 / 3].forEach((at) => ride(o, t0 + at * beat, at % 1 ? 0.1 : 0.16));
        for (let i = 0; i < 4; i++) {
          if (i % 2) hiss(o, t0 + i * beat - 0.03, 0.28, { vol: 0.32, tone: 0.6, rise: 0.15, seed: 41 });
          hiss(o, t0 + i * beat, beat, { vol: 0.05, tone: 0.45, rise: 0.5, seed: 43 });
          kick(o, t0 + i * beat, 0.1);
        }
      },
    },
  },
  island: {
    label: 'Island Breeze',
    help: 'Sunny steel drums and a light shaker',
    seed: 67,
    song: {
      bpm: 104,
      bars: 16,
      tail: 1.5,
      chords: [chord(48, 'maj'), chord(53, 'maj'), chord(55, 'maj'), chord(48, 'maj'), chord(57, 'min'), chord(53, 'maj'), chord(55, 'maj'), chord(55, 'maj')],
      bar(o, c, b, t0, beat) {
        const e = beat / 2;
        // The lead steel drum.
        melody(c, b, 8, 12).forEach((n, i) => n && steelDrum(o, t0 + i * e, e * 1.6, n, 0.2));
        // A second steel drum on the off-beats, the chord all at once.
        for (let i = 0; i < 4; i++) c.forEach((n) => steelDrum(o, t0 + i * beat + e, e * 0.8, n + 12, 0.045));
        // Calypso bass: "boom ... ba-boom".
        const r = c[0] - 24;
        [[0, r, 0.9], [1.5, r, 0.45], [2, r + 7, 0.9], [3.5, r + 7, 0.45]].forEach(([at, n, len]) => {
          note(o, t0 + at * beat, len * beat, hz(n), { wave: 'triangle', vol: 0.32, decay: 0.35, release: 0.04 });
          note(o, t0 + at * beat, len * beat, hz(n), { vol: 0.2, decay: 0.4, release: 0.04 });
        });
        // A shaker in sixteenths, leaning on the off-beats.
        for (let i = 0; i < 16; i++) hiss(o, t0 + (i * beat) / 4, 0.07, { vol: i % 4 === 2 ? 0.14 : 0.06, tone: 0.92, rise: 0.35, seed: 71 });
      },
    },
  },
  spooky: {
    label: 'Spooky Manor',
    help: 'A slow, creepy music-box tune over a dark drone',
    seed: 79,
    song: {
      bpm: 72,
      bars: 12,
      tail: 2,
      chords: [chord(50, 'min'), chord(50, 'min'), chord(55, 'min'), chord(57, 'maj'), chord(50, 'min'), chord(58, 'maj'), chord(51, 'maj'), chord(57, 'maj'), chord(50, 'min'), chord(55, 'min'), chord(57, 'maj'), chord(50, 'min')],
      bar(o, c, b, t0, beat) {
        // Low notes are tuned a hair (under 2 cents) so they go round a whole number of times in the
        // song: then a note ringing past the end lines up with the start when it's folded back.
        const loop = 12 * 4 * beat;
        const tuned = (f: number) => Math.round(f * loop) / loop;
        // The drone: a low D (and A) that never stops, played once for the whole song. Its fade out
        // past the end lands on its own fade in, in step, so the two add up to a steady level. It has
        // no detune: two tones a hair apart would cancel out every few seconds and make it pulse.
        if (b === 0) {
          note(o, 0, loop, tuned(hz(38)), { wave: 'triangle', vol: 0.12, attack: 1.5, release: 1.5 });
          note(o, 0, loop, tuned(hz(45)), { wave: 'triangle', vol: 0.05, attack: 1.5, release: 1.5 });
        }
        // The chord's root deep below the tune. It carries on in step from the bar before, so a root
        // held over two bars doesn't dip where they cross.
        const root = tuned(hz(c[0] - 24));
        note(o, t0, beat * 4, root, { vol: 0.1, attack: 1, release: 1, phase: (root * Math.floor(t0 * RATE)) / RATE });
        // A distant bell every four bars.
        if (b % 4 === 0) bell(o, t0, 50, 0.1);
        // The music box, each tooth a little out of tune.
        const rr = rng(songSeed * 31 + b);
        for (const [at, , n] of SPOOKY_TUNE[b]) musicBox(o, t0 + at * beat, n, 0.2, (rr() - 0.5) * 0.12);
      },
    },
  },
  fantasy: {
    label: 'Fantasy Quest',
    help: 'A gentle adventure tune with harp and a flute-like melody, like an RPG town',
    seed: 83,
    song: {
      bpm: 96,
      bars: 16,
      tail: 2,
      chords: [55, 50, 52, 48, 55, 50, 48, 50, 52, 48, 55, 50, 48, 50, 55, 50].map((r) => chord(r, r === 52 ? 'min' : 'maj')),
      bar(o, c, b, t0, beat) {
        const e = beat / 2;
        // The harp rolls up and down the chord.
        [c[0] - 12, c[2] - 12, c[0], c[1], c[2], c[0] + 12, c[2], c[1]].forEach((n, i) => pluck(o, t0 + i * e, 1.2, hz(n), { vol: 0.2, bright: 0.4, ring: 1.1, release: 0.3, seed: 61 + i }));
        // A soft bed of strings underneath.
        for (const n of c) note(o, t0, beat * 4, hz(n), { wave: 'triangle', vol: 0.03, attack: 0.5, release: 0.8, detune: 0.004 });
        note(o, t0, beat * 3, hz(c[0] - 24), { vol: 0.14, attack: 0.05, decay: 1.5, release: 0.3 });
        // The flute sings the tune.
        for (const [at, len, n] of FANTASY_TUNE[b]) flute(o, t0 + at * beat, len * beat * 0.95, hz(n), 0.17);
      },
    },
  },
};

export const MUSIC: SoundPreset[] = Object.entries(SONGS).map(([id, s]) => ({ id, label: s.label, help: s.help, make: () => render(s.song, s.seed) }));

/** For the tests: a song before its tail is folded back, and its tail (seconds), or null with none. */
export function unfoldedSong(id: string): { samples: Float32Array; end: number; tail: number } | null {
  const s = SONGS[id];
  if (!s?.song.tail) return null;
  const { o, end } = play(s.song, s.seed);
  return { samples: o, end, tail: s.song.tail };
}

// ---- files ---------------------------------------------------------------------------------------

/** 16-bit mono .wav file bytes. */
export function wavBytes(samples: Float32Array, rate = RATE): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Where the app's own sounds go in a theme. */
export const SOUND_DIR = '_inc/ccs/sounds';
export const MUSIC_DIR = '_inc/ccs/music';

/** Parts that can have a scroll sound: the console carousel or grid, and the game lists. */
export const SCROLL_TYPES = new Set(['carousel', 'textlist', 'imagegrid']);
