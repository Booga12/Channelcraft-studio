import { describe, expect, it } from 'vitest';
import { backgroundCopy, fitSize, hasSeeThrough, hexLch, hueGap, lch, makeReadable, paletteReadable, pictureBgBody, pictureColours, pictureInfo, pictureKind, pictureTooBig, PICTURE_BG_OPACITY, PLAIN_HUE, readColours, type Pixels, type Six } from './pictureColors';
import { PALETTE_GROUPS, contrast, paletteColours, paletteDesignVars } from './presets';
import { readablePairs, themeReadable } from './readability';

/** A picture made by a function of (x, y) giving [r, g, b] (or [r, g, b, a]). */
function picture(w: number, h: number, f: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = f(x, y);
      data.set([r, g, b, a], (y * w + x) * 4);
    }
  return { data, width: w, height: h };
}

const solid = (rgb: number[]) => picture(32, 24, () => rgb);

/** A small fixed random sequence, so the noisy pictures are the same every run. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const PICTURES: Record<string, Pixels> = {
  black: solid([0, 0, 0]),
  white: solid([255, 255, 255]),
  'mid gray': solid([128, 128, 128]),
  'dark gray': solid([40, 40, 40]),
  red: solid([230, 20, 20]),
  yellow: solid([255, 230, 0]),
  'pure blue': solid([0, 0, 255]),
  'soft pink': solid([250, 200, 215]),
  'gray gradient': picture(64, 32, (x) => [x * 4, x * 4, x * 4]),
  'sunset gradient': picture(64, 40, (x, y) => [255 - y * 3, 80 + x * 2, 40 + y * 4]),
  'sky and grass': picture(48, 48, (_x, y) => (y < 30 ? [90, 160, 235] : [50, 150, 60])),
  // One red pixel: too little of the picture to be a main color the accent is picked from (under 1%).
  'gray with a red dot': picture(48, 48, (x, y) => (x === 24 && y === 24 ? [220, 30, 30] : [120, 120, 120])),
  'tinted gray': solid([140, 130, 120]),
  'washed out': picture(40, 40, (x, y) => [200 + (x % 8), 198 + (y % 6), 196]),
  'noisy': (() => {
    const r = seeded(7);
    return picture(64, 64, () => [r() * 255, r() * 255, r() * 255]);
  })(),
  'noisy dark': (() => {
    const r = seeded(11);
    return picture(64, 64, () => [r() * 50, r() * 40, r() * 70]);
  })(),
  'checker black and white': picture(32, 32, (x, y) => ((x + y) % 2 ? [0, 0, 0] : [255, 255, 255])),
  'see-through edges': picture(32, 32, (x, y) => (x < 4 || y < 4 ? [255, 0, 255, 0] : [30, 90, 160])),
  'all see-through': picture(8, 8, () => [10, 200, 10, 0]),
  'rainbow stripes': picture(60, 20, (x) => [[255, 0, 0], [255, 140, 0], [255, 240, 0], [0, 200, 60], [0, 120, 255], [140, 0, 255]][Math.floor(x / 10)]),
};

describe('palettes from a picture', () => {
  for (const [name, px] of Object.entries(PICTURES)) {
    it(`all three palettes read well: ${name}`, () => {
      const r = pictureColours(px);
      expect(r.palettes.map((p) => p.palette.group)).toEqual(['dark', 'light', 'bold']);
      for (const { palette, readable } of r.palettes) {
        expect(readable).toBe(true);
        const c = palette.colors;
        for (const v of Object.values(c)) expect(v).toMatch(/^[0-9A-F]{8}$/);
        // Every pair the shared check reads (text, softer text, highlighted game, accent) is 3:1 or more.
        const pairs = readablePairs(readColours(c as unknown as Six), { design: false });
        expect(pairs.length).toBe(6);
        for (const p of pairs) expect(p.ratio, `${palette.label}: ${p.fix} on ${p.on}`).toBeGreaterThanOrEqual(3);
        // The check the app runs, as it reads a theme made from a design (the design colors).
        const design = paletteDesignVars(palette) as Record<string, string>;
        expect(themeReadable((n) => design[n])!.warnings, palette.label).toEqual([]);
        // Text and softer text also read on the second background designs draw (not in the shared check).
        const { bg2 } = paletteColours(palette);
        for (const t of [c.textColor, c.dimTextColor]) expect(contrast(t.slice(0, 6), bg2.slice(0, 6)), `${palette.label} on bg2`).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('all three palettes of many random pictures read well, also as the app checks a design theme', () => {
    const rnd = seeded(2026);
    for (let n = 0; n < 300; n++) {
      // A few random colors in random-sized stripes, some see-through.
      const cols = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => [rnd() * 255, rnd() * 255, rnd() * 255, rnd() < 0.1 ? 0 : 255]);
      const cuts = cols.map(() => rnd());
      const px = picture(24, 16, (x) => cols[Math.min(cols.length - 1, cuts.filter((c) => c < x / 24).length)]);
      for (const { palette, readable } of pictureColours(px).palettes) {
        expect(readable, `#${n} ${palette.label}`).toBe(true);
        const design = paletteDesignVars(palette) as Record<string, string>;
        expect(themeReadable((k) => design[k])!.warnings, `#${n} ${palette.label}`).toEqual([]);
      }
    }
  });

  it('match the built-in palette groups, with the same six color names', () => {
    const r = pictureColours(PICTURES['sky and grass']);
    expect(r.palettes.map((p) => p.palette.label)).toEqual(['Dark', 'Light', 'Bold']);
    for (const { palette } of r.palettes) {
      expect(PALETTE_GROUPS.some((g) => g.id === palette.group)).toBe(true);
      expect(Object.keys(palette.colors).sort()).toEqual(['accentColor', 'bgColor', 'dimTextColor', 'panelColor', 'selectedTextColor', 'textColor']);
    }
  });

  it('dark is dark, light is light, bold has a colorful background', () => {
    const r = pictureColours(PICTURES['sunset gradient']);
    const [dark, light, bold] = r.palettes.map((p) => p.palette.colors);
    expect(contrast(dark.bgColor.slice(0, 6), '000000')).toBeLessThan(2);
    expect(contrast(light.bgColor.slice(0, 6), 'FFFFFF')).toBeLessThan(1.3);
    const [rr, gg, bb] = [0, 2, 4].map((i) => parseInt(bold.bgColor.slice(i, i + 2), 16));
    expect(Math.max(rr, gg, bb) - Math.min(rr, gg, bb)).toBeGreaterThan(25);
  });

  it('finds the main colors, the biggest first, with spots on them', () => {
    const px = PICTURES['sky and grass'];
    const r = pictureColours(px);
    expect(r.colours.length).toBeGreaterThanOrEqual(2);
    expect(r.colours.length).toBeLessThanOrEqual(6);
    const [sky, grass] = r.colours;
    expect(sky.share).toBeGreaterThan(grass.share);
    // The sky is at the top, the grass at the bottom.
    expect(sky.y).toBeLessThan(30 / 48);
    expect(grass.y).toBeGreaterThan(30 / 48);
    expect(sky.hex).toBe('5AA0EB');
    expect(grass.hex).toBe('32963C');
    for (const c of r.colours) {
      expect(c.x).toBeGreaterThan(0);
      expect(c.x).toBeLessThan(1);
    }
    expect(r.colours.reduce((n, c) => n + c.share, 0)).toBeCloseTo(1, 5);
  });

  it('gives the same answer every time', () => {
    const px = PICTURES.noisy;
    expect(pictureColours(px)).toEqual(pictureColours(px));
  });

  it('a one-color picture has one main color', () => {
    const r = pictureColours(PICTURES.red);
    expect(r.colours).toHaveLength(1);
    expect(r.colours[0].share).toBe(1);
  });

  it('a gray picture with a touch of color takes its accent from its most colorful pixel', () => {
    const r = pictureColours(PICTURES['gray with a red dot']);
    // The red is too rare to be one of the colors the accent is normally picked from…
    const reds = r.colours.filter((c) => hexLch(c.hex).C > 0.05);
    for (const c of reds) expect(c.share).toBeLessThan(0.01);
    // …so the accent comes from the most colorful pixel: red.
    const dark = r.palettes[0].palette.colors.accentColor;
    const [rr, gg, bb] = [0, 2, 4].map((i) => parseInt(dark.slice(i, i + 2), 16));
    expect(rr).toBeGreaterThan(gg + 40);
    expect(rr).toBeGreaterThan(bb + 40);
  });

  it('a picture with no color at all still gets a colorful accent: a plain blue', () => {
    for (const name of ['black', 'white', 'mid gray', 'gray gradient']) {
      for (const { palette } of pictureColours(PICTURES[name]).palettes) {
        const a = palette.colors.accentColor;
        const [rr, gg, bb] = [0, 2, 4].map((i) => parseInt(a.slice(i, i + 2), 16));
        expect(Math.max(rr, gg, bb) - Math.min(rr, gg, bb), `${name} ${palette.label}`).toBeGreaterThan(40);
        // Bold takes another hue again for its accent (below); Dark and Light use the plain blue.
        if (palette.group !== 'bold') expect(hueGap(hexLch(a).h, PLAIN_HUE), `${name} ${palette.label}`).toBeLessThan(10);
      }
    }
  });

  it('a gray picture with a slight tint gets the opposite hue as its accent', () => {
    const r = pictureColours(PICTURES['tinted gray']);
    const main = hexLch(r.colours[0].hex);
    expect(main.C).toBeGreaterThan(0.012);
    for (const { palette } of r.palettes.filter((p) => p.palette.group !== 'bold')) {
      const accent = hexLch(palette.colors.accentColor);
      expect(accent.C, palette.label).toBeGreaterThan(0.05);
      expect(hueGap(accent.h, main.h), palette.label).toBeGreaterThan(165);
    }
  });

  // Bold's accent is picked at least 60° of hue (OKLab, as the code measures) from its background;
  // nudging it to read well changes its lightness, which can move its hue a little: 50° is kept.
  for (const [name, px] of Object.entries(PICTURES)) {
    it(`bold has an accent of another hue than its background: ${name}`, () => {
      const bold = pictureColours(px).palettes[2].palette.colors;
      const bg = hexLch(bold.bgColor);
      const accent = hexLch(bold.accentColor);
      expect(bg.C).toBeGreaterThan(0.03);
      // A nudge all the way to white or black leaves no hue to measure.
      if (accent.C < 0.03) return;
      expect(hueGap(bg.h, accent.h)).toBeGreaterThan(50);
    });
  }

  it('an all see-through picture still gives readable palettes and no main colors', () => {
    const r = pictureColours(PICTURES['all see-through']);
    expect(r.colours).toEqual([]);
    expect(r.palettes.every((p) => p.readable)).toBe(true);
  });

  it('copes with a big picture, looking at every few pixels', () => {
    // 120,000 pixels: more than the 20,000 it looks at, so only some are.
    const px = picture(400, 300, (x, y) => [x % 256, y % 256, 128]);
    const t = performance.now();
    const r = pictureColours(px);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(r.palettes.every((p) => p.readable)).toBe(true);
    expect(r.colours.length).toBeGreaterThan(1);
    expect(r.colours.reduce((n, c) => n + c.share, 0)).toBeCloseTo(1, 5);
    for (const c of r.colours) {
      for (const v of [c.x, c.y]) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(1);
      }
    }
  });
});

describe('makeReadable', () => {
  it('fixes a palette that reads badly, keeping the background and panels', () => {
    const bad = { bgColor: '808080FF', panelColor: 'FFFFFF14', textColor: '909090FF', dimTextColor: '888888FF', accentColor: '7F7F80FF', selectedTextColor: '808080FF' };
    expect(paletteReadable(bad)).toBe(false);
    const good = makeReadable(bad);
    expect(paletteReadable(good)).toBe(true);
    expect(good.bgColor).toBe(bad.bgColor);
    expect(good.panelColor).toBe(bad.panelColor);
  });

  it('leaves a palette that reads well alone', () => {
    const ok = { bgColor: '15171CFF', panelColor: 'FFFFFF14', textColor: 'F2F4F8FF', dimTextColor: 'A0A7B4FF', accentColor: '4C8DFFFF', selectedTextColor: 'FFFFFFFF' };
    expect(makeReadable(ok)).toEqual(ok);
  });
});

describe('lch', () => {
  it('gives colors that can be shown, lowering chroma when needed', () => {
    expect(lch(1, 0, 0)).toBe('FFFFFF');
    expect(lch(0, 0, 0)).toBe('000000');
    for (let h = 0; h < 360; h += 30) expect(lch(0.6, 0.5, h)).toMatch(/^[0-9A-F]{6}$/);
  });
});

describe('the picture itself', () => {
  it('fits in a box keeping its shape, never larger', () => {
    expect(fitSize(4000, 2000, 96)).toEqual({ width: 96, height: 48 });
    expect(fitSize(1000, 3000, 96)).toEqual({ width: 32, height: 96 });
    expect(fitSize(50, 20, 96)).toEqual({ width: 50, height: 20 });
    expect(fitSize(10000, 1, 96)).toEqual({ width: 96, height: 1 });
  });

  it('knows PNG and JPEG from their first bytes', () => {
    expect(pictureKind([0x89, 0x50, 0x4e, 0x47, 0x0d])).toBe('png');
    expect(pictureKind([0xff, 0xd8, 0xff, 0xe0])).toBe('jpg');
    expect(pictureKind([0x52, 0x49, 0x46, 0x46])).toBe('other');
    expect(pictureKind([0x42, 0x4d])).toBe('other');
  });

  it('keeps upright PNG and JPEG as they are, and redraws anything else', () => {
    expect(backgroundCopy('png', 1920, 1080)).toEqual({ ext: 'png', redraw: false });
    expect(backgroundCopy('jpg', 1920, 1080)).toEqual({ ext: 'jpg', redraw: false });
    expect(backgroundCopy('jpg', 1920, 1080, 1)).toEqual({ ext: 'jpg', redraw: false });
    expect(backgroundCopy('jpg', 6000, 4000)).toEqual({ ext: 'jpg', redraw: true });
    // A turned phone photo is redrawn upright: RetroBat may not turn it.
    expect(backgroundCopy('jpg', 1080, 1920, 6)).toEqual({ ext: 'jpg', redraw: true });
    expect(backgroundCopy('jpg', 1920, 1080, 3)).toEqual({ ext: 'jpg', redraw: true });
    expect(backgroundCopy('other', 800, 600)).toEqual({ ext: 'jpg', redraw: true });
  });

  it('knows a picture with see-through parts (kept as a PNG, as JPEG would make them black)', () => {
    expect(hasSeeThrough(PICTURES['see-through edges'].data)).toBe(true);
    expect(hasSeeThrough(picture(4, 4, () => [0, 0, 0, 254]).data)).toBe(true);
    expect(hasSeeThrough(PICTURES['sky and grass'].data)).toBe(false);
  });

  it('reads the size of a picture from its first bytes, without opening it', () => {
    const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const le16 = (v: number) => [v & 255, v >> 8];
    const le32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
    const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), ...be32(30000), ...be32(20000)];
    expect(pictureInfo(png)).toEqual({ kind: 'png', width: 30000, height: 20000, orientation: 1 });
    const gif = [...ascii('GIF89a'), ...le16(640), ...le16(480)];
    expect(pictureInfo(gif)).toMatchObject({ kind: 'other', width: 640, height: 480 });
    const bmp = [...ascii('BM'), ...new Array(12).fill(0), ...le32(40), ...le32(800), ...le32(-600)];
    expect(pictureInfo(bmp)).toMatchObject({ width: 800, height: 600 });
    const webpX = [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8X'), 0, 0, 0, 0, 0, 0, 0, 0, 1919 & 255, 1919 >> 8, 0, 1079 & 255, 1079 >> 8, 0];
    expect(pictureInfo(webpX)).toMatchObject({ width: 1920, height: 1080 });
    const webp = [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8 '), 0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(1024), ...le16(768)];
    expect(pictureInfo(webp)).toMatchObject({ width: 1024, height: 768 });
    // VP8L: width-1 and height-1 in 14 bits each, after the 0x2f byte.
    const webpL = [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8L'), 0, 0, 0, 0, 0x2f, ...le32(299 | (199 << 14))];
    expect(pictureInfo(webpL)).toMatchObject({ width: 300, height: 200 });
    expect(pictureInfo(ascii('not a picture at all'))).toBeNull();
  });

  it('reads a JPEG’s size and its rotate tag, giving the size as shown', () => {
    // An Exif block (big-endian) with one entry: Orientation (0x0112).
    const exif = (o: number) => {
      const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0, 0, 0];
      const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
      return [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
    };
    const sof = [0xff, 0xc0, 0, 17, 8, 3000 >> 8, 3000 & 255, 4000 >> 8, 4000 & 255, 3, ...new Array(9).fill(0)];
    const jfif = [0xff, 0xe0, 0, 4, 0, 0];
    const jpeg = (o: number | null) => [0xff, 0xd8, ...jfif, ...(o ? exif(o) : []), ...sof];
    expect(pictureInfo(jpeg(null))).toEqual({ kind: 'jpg', width: 4000, height: 3000, orientation: 1 });
    expect(pictureInfo(jpeg(1))).toEqual({ kind: 'jpg', width: 4000, height: 3000, orientation: 1 });
    expect(pictureInfo(jpeg(3))).toEqual({ kind: 'jpg', width: 4000, height: 3000, orientation: 3 });
    // Turned a quarter: shown taller than wide.
    expect(pictureInfo(jpeg(6))).toEqual({ kind: 'jpg', width: 3000, height: 4000, orientation: 6 });
    // Cut off before its size: can't tell.
    expect(pictureInfo(jpeg(6).slice(0, 30))).toBeNull();
  });

  it('turns down pictures too large to open safely', () => {
    expect(pictureTooBig(6000, 4000)).toBe(false);
    expect(pictureTooBig(16384, 6000)).toBe(false);
    expect(pictureTooBig(30000, 30000)).toBe(true);
    expect(pictureTooBig(20000, 100)).toBe(true);
    expect(pictureTooBig(12000, 12000)).toBe(true);
  });

  it('places the background over the whole screen, dimmed, behind everything', () => {
    const body = pictureBgBody('_inc/images/beach.jpg');
    expect(body).toContain('<pos>0 0</pos>');
    expect(body).toContain('<size>1 1</size>');
    expect(body).toContain('<path>./_inc/images/beach.jpg</path>');
    expect(body).toContain(`<opacity>${PICTURE_BG_OPACITY}</opacity>`);
    expect(body).toMatch(/<zIndex>0\.\d+<\/zIndex>/);
  });
});
