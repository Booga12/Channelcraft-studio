import { describe, expect, it, vi } from 'vitest';
import { FALLBACK_SYSTEMS } from '../theme/systems';
import { cutText, findScreen, findSystem, inlineRest, realFontSizes, sceneNotes, shotSize, shotTries } from './aiShot';

// Pictures for the AI connector (#86): the parts that need no page.
describe('which screen and console', () => {
  const screens = [
    { id: 'system', view: 'system', file: 'theme.xml' },
    { id: '@splash.xml', view: 'splash', file: 'splash.xml' },
    { id: '@gamesplash.xml', view: 'splash', file: 'gamesplash.xml' },
  ];

  it('finds a screen by id, then by view name', () => {
    expect(findScreen(screens, ' System ')).toBe(screens[0]);
    expect(findScreen(screens, '@gamesplash.xml')).toBe(screens[2]);
    expect(findScreen(screens, 'splash')).toBe(screens[1]);
  });

  it('says which screens there are when it is not one of them', () => {
    expect(() => findScreen(screens, 'grid')).toThrow('This theme has no screen called "grid". Its screens are: system, @splash.xml, @gamesplash.xml.');
  });

  it('keeps the console now shown unless another is named', () => {
    const [now, other] = FALLBACK_SYSTEMS;
    expect(findSystem(FALLBACK_SYSTEMS, now, undefined)).toBe(now);
    expect(findSystem(FALLBACK_SYSTEMS, now, '')).toBe(now);
    expect(findSystem(FALLBACK_SYSTEMS, now, other.name.toUpperCase())).toBe(other);
    expect(() => findSystem(FALLBACK_SYSTEMS, now, 'nope')).toThrow('There is no console called "nope".');
  });
});

describe('size of the picture', () => {
  it('is at most 1280 on its longest side, in the shape of the screen', () => {
    expect(shotSize({ width: 1920, height: 1080 })).toEqual({ width: 1280, height: 720 });
    expect(shotSize({ width: 1440, height: 1080 })).toEqual({ width: 1280, height: 960 });
    expect(shotSize({ width: 1080, height: 1920 })).toEqual({ width: 720, height: 1280 });
    expect(shotSize({ width: 1920, height: 1080 }, 640)).toEqual({ width: 640, height: 360 });
    expect(shotSize({ width: 1920, height: 1080 }, 99999)).toEqual({ width: 1280, height: 720 });
    expect(shotSize({ width: 1920, height: 1080 }, 5)).toEqual({ width: 320, height: 180 });
    expect(shotSize({ width: 1920, height: 1080 }, NaN)).toEqual({ width: 1280, height: 720 });
  });

  it('lowers the quality first and the size after, never below a readable one', () => {
    const tries = shotTries({ width: 1280, height: 720 });
    expect(tries[0]).toEqual({ width: 1280, height: 720, quality: 0.82 });
    for (let i = 1; i < tries.length; i++) {
      expect(tries[i].quality).toBeLessThanOrEqual(tries[i - 1].quality);
      expect(tries[i].width).toBeLessThanOrEqual(tries[i - 1].width);
    }
    expect(tries.filter((t) => t.width === 1280).at(-1)!.quality).toBe(0.5);
    expect(tries.at(-1)).toEqual({ width: 640, height: 360, quality: 0.4 });
  });
});

describe('repairing the SVG', () => {
  it("puts back each text's own size", () => {
    const svg = '<div data-px="40.8" style="font-size-adjust: none; font-size: 39.9px; color: red;"><span style="font-size: 15.9px;" data-px="16.2">font-size: 1px</span><p style="font-size: 9.9px;">x</p></div>';
    expect(realFontSizes(svg)).toBe('<div data-px="40.8" style="font-size-adjust: none; font-size: 40.8px; color: red;"><span style="font-size: 16.2px;" data-px="16.2">font-size: 1px</span><p style="font-size: 9.9px;">x</p></div>');
  });

  it('finds the size in the font shorthand too', () => {
    const svg = (px: string) => `<p data-px="37.8" style="color: red; font: 600 ${px}px / 49.14px &quot;ccs-font-1&quot;; --font-9px: 9px;">x</p>`;
    expect(realFontSizes(svg('36.9'))).toBe(svg('37.8'));
  });

  it('lets text that does not fit end in dots', () => {
    const svg = '<p style="-webkit-line-clamp: none; display: block;"/><p style="-webkit-line-clamp: 2; display: flow-root; color: red;"/>';
    expect(cutText(svg)).toBe('<p style="-webkit-line-clamp: none; display: block;"/><p style="-webkit-line-clamp: 2; display: -webkit-box; color: red;"/>');
  });

  it('puts in the pictures that were left out, each read once', async () => {
    const panel = 'http://127.0.0.1/file?path=G%3A%5Cpanel (1).png&amp;v=2';
    const svg = `<a style="border-image: url(&quot;${panel}&quot;) 16 fill; -webkit-mask-box-image: url(&quot;${panel}&quot;) 16; background: url(&quot;data:image/png;base64,AA&quot;)"/>`;
    const read = vi.fn(async () => 'data:image/png;base64,BB');
    expect(await inlineRest(svg, read)).toBe(svg.split(panel).join('data:image/png;base64,BB'));
    expect(read.mock.calls).toEqual([['http://127.0.0.1/file?path=G%3A%5Cpanel (1).png&v=2']]);
  });

  it('goes on without one that cannot be read', async () => {
    const svg = '<a style="border-image: url(&quot;/file?path=a.png&quot;); clip-path: url(&quot;#c&quot;)"/>';
    expect(await inlineRest(svg, async () => null)).toBe(svg);
    expect(await inlineRest(svg, () => Promise.reject(new Error('no')))).toBe(svg);
  });
});

describe('notes with a picture', () => {
  const el = (name: string, type: string, path = '') => ({ name, type, props: new Map([['path', { value: path }]]) }) as never;
  const none = { games: false, sample: true, hidden: [] };

  it('says nothing about a plain screen', () => {
    expect(sceneNotes({ drawn: [el('logo', 'image')], overlay: [el('lines', 'screenshader', 'scanlines.glsl')], behindView: null }, none)).toEqual([]);
  });

  it('says what is different', () => {
    const notes = sceneNotes({ drawn: [el('md_video', 'video')], overlay: [el('fx', 'screenshader', ':/shaders/grayscale.glsl')], behindView: 'detailed' }, { games: true, sample: true, hidden: ['a', 'b', 'c', 'd', 'e', 'f'] });
    expect(notes).toHaveLength(5);
    expect(notes[0]).toContain('Sample game details');
    expect(notes[2]).toContain('(fx)');
    expect(notes[4]).toContain('a, b, c, d and 2 more');
  });
});
