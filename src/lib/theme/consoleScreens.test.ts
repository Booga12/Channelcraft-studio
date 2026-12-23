// The console screen layouts of #82: logos never pile up, and stay clear of the clock, the button
// hints and the console's texts and picture. Measured the way RetroBat draws them.
import { describe, expect, it } from 'vitest';
import { carouselSlots, LONG_NAME, nameSize, slotCorners, type CarouselSlot } from './carouselPlaces';
import { depthLogoScale, DESIGNS, designElements, type DesignContext } from './designs';
import { capitals, FONT_CATALOG, smallLetters } from './fonts';
import { gridCounts, SYSTEM_LAYOUTS, systemLayout, type SystemLayout } from './systemLayouts';

type Pt = [number, number];
const nums = (v: unknown) => String(v ?? '0 0').split(' ').map(Number);
const CAROUSELS = SYSTEM_LAYOUTS.filter((l) => l.carousel).map((l) => l.id);
const SCROLLING = CAROUSELS.filter((id) => Number(systemLayout(id)!.carousel!.maxLogoCount) > 1);
const SCREENS: [string, number, number][] = [['16:9', 1920, 1080], ['16:10', 1280, 800], ['4:3', 1024, 768]];
const DEPTHS = ['off', 'subtle', 'strong'] as const;
const rect = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** Whether two turned boxes overlap by more than a pixel or two (separating axes). */
function meets(a: Pt[], b: Pt[], slack = 2): boolean {
  for (const p of [a, b]) {
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = p[i];
      const [x2, y2] = p[(i + 1) % 4];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const [nx, ny] = [(y2 - y1) / len, (x1 - x2) / len];
      const on = (q: Pt[]) => q.map(([x, y]) => x * nx + y * ny);
      const [pa, pb] = [on(a), on(b)];
      if (Math.max(...pa) <= Math.min(...pb) + slack || Math.max(...pb) <= Math.min(...pa) + slack) return false;
    }
  }
  return true;
}

/** The logos of a layout on a screen, as drawn corners, with the carousel's own box. */
function logos(l: SystemLayout, W: number, H: number, depth: (typeof DEPTHS)[number]) {
  const c = l.carousel!;
  const [x, y] = nums(c.pos);
  const [w, h] = nums(c.size);
  const [lw, lh] = nums(c.logoSize);
  const slots = carouselSlots({
    type: c.type,
    w: w * W,
    h: h * H,
    logoW: lw * W,
    logoH: lh * H,
    scale: Number(depthLogoScale(Number(c.logoScale ?? 1.25), 'subtle', depth)),
    count: Number(c.maxLogoCount),
    align: c.logoAlignment ?? 'center',
    pos: c.logoPos ? [nums(c.logoPos)[0] * W, nums(c.logoPos)[1] * H] : null,
    rotation: Number(c.logoRotation ?? 0),
    rotationOrigin: nums(c.logoRotationOrigin) as Pt,
    minOpacity: 0.5,
  });
  const clip = rect(x * W, y * H, w * W, h * H);
  const drawn = slots.map((s: CarouselSlot) => ({ k: s.k, at: slotCorners(s).map(([a, b]): Pt => [a + x * W, b + y * H]) })).filter((s) => meets(s.at, clip));
  return { drawn, clip };
}

describe('console layouts whose logos don’t pile up', () => {
  for (const id of CAROUSELS) {
    it(`${id}: every logo has its own space, at every depth and screen shape`, () => {
      const l = systemLayout(id)!;
      for (const [shape, W, H] of SCREENS) {
        for (const depth of DEPTHS) {
          const { drawn, clip } = logos(l, W, H, depth);
          expect(drawn.length, `${shape} shows a few logos`).toBeGreaterThanOrEqual(Math.min(5, Number(l.carousel!.maxLogoCount)));
          for (let i = 0; i < drawn.length; i++) for (let j = i + 1; j < drawn.length; j++) expect(meets(drawn[i].at, drawn[j].at), `${shape} ${depth}: logo ${drawn[i].k} on ${drawn[j].k}`).toBe(false);
          // What the carousel's box lets through: clear of the clock, the hints, the texts and the picture.
          const [cx, cy] = nums(l.console[0]);
          const [cw, ch] = nums(l.console[1]);
          const spot = ([pos, size]: [string, string, ...unknown[]]) => rect(nums(pos)[0] * W, nums(pos)[1] * H, nums(size)[0] * W, nums(size)[1] * H);
          const others: Record<string, Pt[]> = {
            clock: rect(0.88 * W, 0.035 * H, 0.09 * W, 0.05 * H),
            hints: rect(0.02 * W, 0.95 * H, 0.36 * W, 0.04 * H),
            name: spot(l.name),
            maker: spot(l.maker),
            count: spot(l.count),
            ...(l.noConsole ? {} : { picture: rect((cx - cw / 2) * W, (cy - ch / 2) * H, cw * W, ch * H) }),
          };
          for (const s of drawn) for (const [what, box] of Object.entries(others)) if (meets(box, clip)) expect(meets(s.at, box, 6), `${shape} ${depth}: logo ${s.k} on the ${what}`).toBe(false);
          // The selected logo is never cut off.
          for (const [px, py] of drawn.find((s) => s.k === 0)!.at) expect(px >= clip[0][0] - 1 && px <= clip[2][0] + 1 && py >= clip[0][1] - 1 && py <= clip[2][1] + 1, `${shape} ${depth}: selected logo inside`).toBe(true);
        }
      }
    });
  }

  it('show every logo of Orbit and Fanned cards whole, on every screen shape', () => {
    for (const id of ['orbit', 'fanned-cards']) for (const [shape, W, H] of SCREENS) for (const depth of DEPTHS) {
      const { drawn, clip } = logos(systemLayout(id)!, W, H, depth);
      // (Past the outer cards, the fan goes on below the screen.)
      for (const s of drawn.filter((x) => id === 'orbit' || Math.abs(x.k) <= 2)) for (const [px, py] of s.at) expect(px >= clip[0][0] - 1 && px <= clip[2][0] + 1 && py >= clip[0][1] - 1 && py <= clip[2][1] + 1, `${id} ${shape} ${depth}: logo ${s.k}`).toBe(true);
    }
  });

  it('draws no more logos during a step than at rest, as RetroBat', () => {
    const c = systemLayout('orbit')!.carousel!;
    const at = (shift: number, entries?: number, count = 5) => carouselSlots({ type: c.type, w: 960, h: 780, logoW: 170, logoH: 97, scale: 1.25, count, entries, align: 'top', rotation: 40, rotationOrigin: [0.5, 3.944], minOpacity: 0.15, shift });
    for (const shift of [0, 0.3, 1, 2, -0.5, -1]) {
      const s = at(shift);
      expect(s.length, `shift ${shift}`).toBe(9);
      // Nine places on a ring of nine: never two logos on one.
      expect(new Set(s.map((x) => Math.round((((x.rotate % 360) + 360) % 360) * 10) % 3600)).size, `shift ${shift}`).toBe(9);
    }
    // Fewer consoles than places, one console, and a carousel of one.
    expect(at(0, 3).length).toBe(7);
    expect(at(0, 1).length).toBe(1);
    expect(at(0, 9, 1).length).toBe(1);
    expect(at(0.5, 9, 1).length).toBe(2);
  });

  it('fades the logos beside the selected one all the way, as RetroBat', () => {
    const s = carouselSlots({ type: 'horizontal', w: 1920, h: 200, logoW: 200, logoH: 100, scale: 1.25, count: 5, align: 'center', rotation: 0, rotationOrigin: [0, 0], minOpacity: 0.15 });
    expect(s.map((x) => x.opacity)).toEqual([0.15, 0.15, 0.15, 0.15, 1, 0.15, 0.15, 0.15, 0.15]);
  });

  it('orbit goes round exactly once', () => {
    const c = systemLayout('orbit')!.carousel!;
    expect((Math.floor(Number(c.maxLogoCount) / 2) * 2 + 5) * Number(c.logoRotation)).toBe(360);
  });

  it('show the logos either side of the selected one whole on a 16:9 screen', () => {
    // (Give or take the very corner of a turned logo's box; Wheel on the right, which starts below
    // the clock, loses a little more of it.)
    for (const id of SCROLLING.filter((x) => x !== 'wheel-right')) for (const depth of DEPTHS) {
      const l = systemLayout(id)!;
      const { drawn, clip } = logos(l, 1920, 1080, depth);
      const reach = Number(l.carousel!.maxLogoCount) > 3 ? 2 : 1;
      for (const s of drawn.filter((x) => Math.abs(x.k) <= reach)) for (const [px, py] of s.at) expect(px >= clip[0][0] - 6 && px <= clip[2][0] + 6 && py >= clip[0][1] - 6 && py <= clip[2][1] + 6, `${id} ${depth}: logo ${s.k}`).toBe(true);
    }
  });

  it('keep the name, maker and game count together, big enough to read, and off the hints', () => {
    const ctx: DesignContext = { art: '.', font: null, titleFont: null, logos: null, consoles: null };
    for (const { id } of SYSTEM_LAYOUTS) {
      const l = systemLayout(id)!;
      const els = designElements(DESIGNS[0], ctx, 'system', id);
      for (const n of ['ccs_systemmaker', 'ccs_systemcount']) expect(els.find((e) => e.name === n)!.props.fontSize, `${id} ${n}`).toBe('0.028');
      const [n, m, c] = [l.name, l.maker, l.count].map((t) => [...nums(t[0]), ...nums(t[1])]);
      expect(c[1] + c[3], id).toBeLessThanOrEqual(0.946);
      if (id === 'grid-wall') {
        expect(m[0]).toBeGreaterThanOrEqual(n[0] + n[2]);
        expect(c[0]).toBeGreaterThanOrEqual(m[0] + m[2]);
        expect(new Set([n[1], m[1], c[1]]).size).toBe(1);
      } else {
        expect(Math.abs(m[1] - (n[1] + n[3])), id).toBeLessThan(0.006);
        expect(Math.abs(c[1] - (m[1] + m[3])), id).toBeLessThan(0.006);
      }
      // A long name that gets two lines sits right above the maker line when it only needs one.
      expect(els.find((e) => e.name === 'ccs_systemname')!.props.verticalAlignment, id).toBe(n[3] > 0.1 ? 'bottom' : undefined);
    }
  });

  it('a long console name has room, on one line or two, without getting tiny', () => {
    const ctx: DesignContext = { art: '.', font: null, titleFont: null, logos: null, consoles: null };
    for (const d of DESIGNS) for (const l of SYSTEM_LAYOUTS) {
      const { size, fontSize, verticalAlignment } = designElements(d, ctx, 'system', l.id).find((e) => e.name === 'ccs_systemname')!.props;
      const [w, h] = nums(size);
      const fs = Number(fontSize);
      const font = d.titleFont ?? d.font;
      const letter = capitals(font).width * (d.uppercase ? 1 : smallLetters(font));
      const lines = verticalAlignment ? Math.floor(h / (fs * 1.15) + 0.05) : 1;
      expect(nameSize((w * 16) / 9, lines * 1.15 * fs * 1.001, (t) => t.length * letter, fs, LONG_NAME, 1.15, 0.001), `${d.id} ${l.id}`).toBe(fs);
      expect(fs, `${d.id} ${l.id}`).toBeGreaterThan(0.0165);
      // Only smaller than the layout's own size where the name wouldn't fit at it.
      const wide = ['pressstart', 'silkscreen'].includes(font) ? 0.62 : ['orbitron', 'audiowide', 'monoton', 'russo', 'lilita', 'bungee', 'michroma', 'cinzel', 'creepster'].includes(font) ? 0.85 : 1;
      const full = Number(l.name[3] ?? 0.052) * wide * (d.titleScale ?? 1);
      if (fs < full - 0.0015) {
        const more = fs + 0.003;
        const room = verticalAlignment ? h : 1.15 * more * 1.001;
        expect(nameSize((w * 16) / 9, room, (t) => t.length * letter, more, LONG_NAME, 1.15 * Math.max(1, verticalAlignment ? capitals(font).tall : 1), 0.001), `${d.id} ${l.id} could be bigger`).toBeLessThan(more);
      }
      // RetroBat only wraps in a box over 1.8 lines high.
      if (verticalAlignment) expect(h, `${d.id} ${l.id}`).toBeGreaterThan(1.8 * 1.15 * capitals(font).tall * fs);
    }
  });

  it('the picture is big enough to matter, or left out', () => {
    for (const l of SYSTEM_LAYOUTS) if (!l.noConsole) expect(nums(l.console[1])[1], l.id).toBeGreaterThanOrEqual(0.2);
    expect(SYSTEM_LAYOUTS.filter((l) => l.noConsole).map((l) => l.id)).toEqual(['grid-wall', 'tall-cards', 'billboard']);
  });

  it('tiles stay clear of the clock, the hints, the texts and the picture, with the selected one raised', () => {
    for (const l of SYSTEM_LAYOUTS) {
      if (!l.grid) continue;
      const [x, y] = nums(l.grid.pos);
      const [w, h] = nums(l.grid.size);
      const [mx, my] = nums(l.grid.margin);
      for (const depth of DEPTHS) for (const [shape, W, H] of SCREENS) {
        const drawnGrid = designElements(DESIGNS[0], { art: '.', font: null, titleFont: null, logos: null, consoles: null, depth }, 'system', l.id).find((e) => e.name === 'imagegrid')!;
        const zoom = Number(drawnGrid.props.autoLayoutSelectedZoom);
        const [cols, rows] = gridCounts(l.grid.autoLayout, w * W, h * H, l.grid.cellProportion);
        // How much of its row or column the selected tile spills over.
        const [left, top, right, bottom] = nums(drawnGrid.props.padding);
        const up = (((h - top - bottom - my * (rows - 1)) / rows) * (zoom - 1)) / 2;
        const side = (((w - left - right - mx * (cols - 1)) / cols) * (zoom - 1)) / 2;
        // RetroBat cuts it off at the grid's box: at most the 9 pixels of glow outside its ring may go.
        expect(up * H, `${l.id} ${shape} ${depth}: raised tile cut off`).toBeLessThanOrEqual(Math.min(top, bottom) * H + 9);
        const grid = rect(x + left - side, y + top - up, w - left - right + 2 * side, h - top - bottom + 2 * up);
        const [cx, cy] = nums(l.console[0]);
        const [cw, ch] = nums(l.console[1]);
        const spot = ([pos, size]: [string, string, ...unknown[]]) => rect(nums(pos)[0], nums(pos)[1], nums(size)[0], nums(size)[1]);
        const others: Record<string, Pt[]> = { clock: rect(0.88, 0.035, 0.09, 0.05), hints: rect(0.02, 0.95, 0.36, 0.04), name: spot(l.name), maker: spot(l.maker), count: spot(l.count), ...(l.noConsole ? {} : { picture: rect(cx - cw / 2, cy - ch / 2, cw, ch) }) };
        for (const [what, box] of Object.entries(others)) expect(meets(grid, box, 0.002), `${l.id} ${shape} ${depth}: tiles on the ${what}`).toBe(false);
      }
    }
  });

  it('logos on a shelf stand right on it', () => {
    for (const l of SYSTEM_LAYOUTS.filter((x) => x.floor)) {
      const c = l.carousel!;
      expect(c.logoAlignment, l.id).toBe('bottom');
      for (const depth of DEPTHS) for (const s of logos(l, 1920, 1080, depth).drawn) expect(Math.max(...s.at.map((p) => p[1])) / 1080, `${l.id} ${depth} logo ${s.k}`).toBeCloseTo(nums(l.band![0])[1], 3);
      // RetroBat cuts the carousel off at its box: the reflections need room below the logos.
      expect(nums(c.pos)[1] + nums(c.size)[1] - nums(l.band![0])[1], l.id).toBeGreaterThanOrEqual(0.049);
    }
  });

  it('grid wall starts under the clock, and leaves the picture out', () => {
    const l = systemLayout('grid-wall')!;
    expect(nums(l.grid!.pos)[1]).toBeGreaterThan(0.1);
    const ctx: DesignContext = { art: '.', font: null, titleFont: null, logos: null, consoles: null };
    const pic = (id: string) => designElements(DESIGNS[0], ctx, 'system', id).find((e) => e.name === 'ccs_console')!;
    expect(pic('grid-wall').props.visible).toBe('false');
    expect(pic('grid-shelf').props.visible).toBeUndefined();
  });
});

describe('names standing in for missing logos', () => {
  const letters = (cw: number) => (t: string) => t.length * cw;

  it('are as big as fits: a long name on more lines, never breaking a word', () => {
    expect(nameSize(1, 0.1, letters(0.5), 0.06, 'NES')).toBe(0.06);
    // One line of 35 letters, or two of up to 20, or three of up to 14, or four of 13.
    expect(nameSize(35 * 0.5 * 0.03, 0.2, letters(0.5), 0.03)).toBe(0.03);
    expect(nameSize(20 * 0.5 * 0.03, 0.03 * 2 * 1.15, letters(0.5), 0.06)).toBe(0.03);
    expect(nameSize(14 * 0.5 * 0.03, 0.03 * 3 * 1.15, letters(0.5), 0.06)).toBe(0.03);
    expect(nameSize(13 * 0.5 * 0.03, 1, letters(0.5), 0.06)).toBe(0.03);
    // No room at all: the smallest size, but never more than was asked for.
    expect(nameSize(0.01, 0.01, letters(0.5), 0.06)).toBe(0.014);
    expect(nameSize(0.01, 0.01, letters(0.5), 0.01)).toBe(0.01);
  });

  it('have measured letters for every font in the catalogue', () => {
    for (const f of FONT_CATALOG) expect(capitals(f.id), f.id).not.toEqual(capitals('none'));
  });

  it('are never under 2% of the screen beside the selected logo, at any depth', () => {
    for (const depth of DEPTHS) for (const d of DESIGNS) for (const l of SYSTEM_LAYOUTS.filter((x) => Number(x.carousel?.maxLogoCount) > 1)) {
      const els = designElements(d, { art: '.', font: null, titleFont: null, logos: null, consoles: null, depth }, 'system', l.id);
      const p = (n: string) => els.find((e) => e.name === n)!.props;
      expect(Number(p('logoText').fontSize) / Number(p('systemcarousel').logoScale), `${depth} ${d.id} ${l.id}`).toBeGreaterThan(0.0195);
    }
  });

  it('fit the logo’s space in every design and layout, and can be read', () => {
    const ctx: DesignContext = { art: '.', font: null, titleFont: null, logos: null, consoles: null };
    let floor = 0;
    let all = 0;
    /** The smallest it may get: the names beside the selected one, smaller by the logo scale, at 2%. */
    const least = (l: SystemLayout, scale: number) => 0.02 * (Number(l.carousel!.maxLogoCount) > 1 ? scale : 1) - 0.0005;
    for (const d of [...DESIGNS, { ...DESIGNS[0], titleFont: 'pressstart', titleScale: 0.72 }]) {
      const caps = capitals(d.titleFont ?? d.font);
      for (const l of SYSTEM_LAYOUTS.filter((x) => x.carousel)) {
        const els = designElements(d, ctx, 'system', l.id);
        const fs = Number(els.find((e) => e.name === 'logoText')!.props.fontSize);
        const min = least(l, Number(els.find((e) => e.name === 'systemcarousel')!.props.logoScale));
        expect(fs, `${d.id} ${l.id}`).toBeGreaterThanOrEqual(min);
        expect(fs, `${d.id} ${l.id}`).toBeLessThanOrEqual(0.08);
        const [w, h] = nums(l.carousel!.logoSize);
        const L = Number(depthLogoScale(Number(l.carousel!.logoScale ?? 1.25), 'subtle', 'off'));
        const need = nameSize((w * L * 16) / 9, h * L, (t) => t.length * caps.width, 0.08, LONG_NAME, 1.15 * Math.max(1, caps.tall), 0.001);
        // Very wide letters in the smallest spaces stop at the smallest size that can be read.
        all++;
        if (need < min) floor++;
        else expect(fs, `${d.id} ${l.id}`).toBeLessThanOrEqual(need + 0.0011);
      }
    }
    expect(floor / all).toBeLessThan(0.16);
  });
});
