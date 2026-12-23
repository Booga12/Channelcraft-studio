// Game lists that read from the couch, and themes already made keeping their placement (#83).
import { describe, expect, it } from 'vitest';
import { DESIGNS, designClock, designElements, designFrame, type DesignContext, type DesignEl } from './designs';
import { GAME_LAYOUTS } from './gameLayouts';
import { carouselSlots, logoPixels } from './carouselPlaces';
import { capitals } from './fonts';

const ctx = (id: string): DesignContext => ({ art: `./_inc/ccs/${id}`, font: null, titleFont: null, logos: null, consoles: null });
type Box = { x: number; y: number; w: number; h: number };
const nums = (v: unknown) => String(v ?? '0 0').split(' ').map(Number);
const box = (e: DesignEl): Box => {
  const [x, y] = nums(e.props.pos);
  const [w, h] = nums(e.props.size ?? e.props.maxSize);
  const [ox, oy] = nums(e.props.origin);
  return { x: x - ox * w, y: y - oy * h, w, h };
};
const meets = (a: Box, b: Box) => a.x < b.x + b.w - 0.001 && b.x < a.x + a.w - 0.001 && a.y < b.y + b.h - 0.001 && b.y < a.y + a.h - 0.001;
const PIXEL = ['pressstart', 'silkscreen'];
const shown = (e: DesignEl) => e.props.visible !== 'false';

/** Every design, layout and list screen, with where it is. */
function* screens(views = ['detailed', 'video']) {
  for (const d of DESIGNS) for (const g of GAME_LAYOUTS) for (const view of views) yield { d, g, els: designElements(d, ctx(d.id), view, undefined, g.id).filter(shown), where: `${d.id}/${g.id}/${view}` };
}

describe('game list layouts are easy to read (#83)', () => {
  it('write descriptions, labels and values big enough for the couch', () => {
    const bad: string[] = [];
    for (const { d, els, where } of screens()) {
      const pixel = PIXEL.includes(d.font);
      for (const e of els) {
        const fs = Number(e.props.fontSize);
        const least = e.name === 'md_description' ? (pixel ? 0.018 : 0.022) : /^md_(genre|developer|players)$/.test(e.name) ? (pixel ? 0.02 : 0.024) : 0;
        if (fs < least) bad.push(`${where} ${e.name} ${fs}`);
        if (e.name === 'md_lbl_developer' && !pixel && nums(els.find((x) => x.name === 'md_genre')!.props.size)[0] > 0.125 && fs < 0.0199) bad.push(`${where} label ${fs}`);
      }
      // Room for "1-2" players, and for "★ Favorite" in full, in every font.
      const letter = pixel ? 1 : ['orbitron', 'audiowide', 'monoton', 'russo', 'lilita', 'bungee', 'michroma', 'cinzel', 'creepster'].includes(d.font) ? 0.75 : 0.58;
      for (const [n, chars] of [['md_players', 3], ['ccs_favorite', 10]] as const) {
        const e = els.find((x) => x.name === n);
        if (e && nums(e.props.size)[0] < (e.props.text === '★' ? 1 : chars) * letter * Number(e.props.fontSize) * (9 / 16) - 0.0005) bad.push(`${where} ${n} too narrow`);
      }
      const list = els.find((e) => e.name === 'gamelist')!;
      const rows = Math.floor(nums(list.props.size)[1] / (Number(list.props.fontSize) * Number(list.props.lineSpacing)));
      if (rows < 5) bad.push(`${where} only ${rows} games`);
      const desc = els.find((e) => e.name === 'md_description');
      if (desc && Math.floor(nums(desc.props.size)[1] / (Number(desc.props.fontSize) * 1.45) + 0.05) < 2) bad.push(`${where} one line of description`);
    }
    expect([...new Set(bad)]).toEqual([]);
  });

  it('keep every text and picture clear of the others and of the clock', () => {
    const PARTS = ['ccs_title', 'md_description', 'ccs_boxart', 'md_image', 'md_video', 'md_marquee', 'gamelist', 'logo', 'logoText', 'md_rating', 'md_genre', 'md_developer', 'md_players', 'md_lbl_genre', 'md_lbl_developer', 'md_lbl_players', 'ccs_favorite'];
    // Laid over each other on purpose, or the same thing twice (the logo and its name).
    const together = (a: string, b: string, layout: string) => (a.startsWith('logo') && b.startsWith('logo')) || (layout.startsWith('scrapbook') && [a, b].includes('md_marquee')) || (layout.startsWith('versus') && [a, b].includes('ccs_vs'));
    // The clock as RetroBat writes it ("12:34 PM"), at the right of its box.
    const clock: Box = { x: 0.87, y: 0.035, w: 0.1, h: 0.045 };
    expect(nums(designClock(DESIGNS[0], ctx('x')).props.pos)).toEqual([0.97, 0.035]);
    const bad = new Set<string>();
    for (const { d, g, els } of screens()) {
      const f = designFrame(d, undefined, 'strong');
      const grow = (f.border + f.shadow) / 1080;
      const parts = els.filter((e) => PARTS.includes(e.name)).map((e) => ({ e, b: box(e) }));
      for (const p of parts) {
        if (p.e.name === 'md_rating') p.b.w = 5 * p.b.h * (9 / 16);
        if (meets(p.b, clock)) bad.add(`${g.id}: ${p.e.name} on the clock`);
      }
      for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) {
          const [a, b] = [parts[i], parts[j]];
          if (!together(a.e.name, b.e.name, g.id) && meets(a.b, b.b)) bad.add(`${g.id}: ${a.e.name} on ${b.e.name}`);
          // A screenshot's frame and shadow stay off the text.
          for (const [s, t] of [[a, b], [b, a]]) if (['md_image', 'md_video'].includes(s.e.name) && /title|description|lbl|genre|developer|players|favorite/.test(t.e.name) && meets({ x: s.b.x - grow, y: s.b.y - grow, w: s.b.w + 2 * grow, h: s.b.h + 2 * grow }, t.b)) bad.add(`${g.id}: ${t.e.name} on the frame of ${s.e.name}`);
        }
      }
    }
    expect([...bad]).toEqual([]);
  });

  it('keep the text of a flipped layout in the same order, on one left edge', () => {
    const order = ['md_genre', 'md_description'];
    for (const id of ['tvguide', 'scrapbook', 'tv-set', 'cartridge', 'record-sleeve']) {
      for (const view of ['detailed', 'video']) {
        const at = (layout: string, n: string) => box(designElements(DESIGNS[0], ctx('x'), view, undefined, layout).find((e) => e.name === n)!).x;
        for (const l of [id, `${id}-flipped`]) {
          expect(at(l, 'ccs_title'), l).toBeCloseTo(at(l, 'md_rating'), 3);
          expect(at(l, order[1]), l).toBeGreaterThanOrEqual(at(l, 'md_rating') - 0.001);
          // The story stays as far from the name as on the other side.
          expect(at(l, order[1]) - at(l, 'ccs_title'), l).toBeCloseTo(at(id, order[1]) - at(id, 'ccs_title'), 3);
        }
      }
    }
  });

  it('flip the slash of Versus with the screen, between the cover and the details', () => {
    const slash = (l: string) => designElements(DESIGNS[0], ctx('x'), 'detailed', undefined, l).find((e) => e.name === 'ccs_slash')!.props.flipX;
    expect([slash('versus'), slash('versus-flipped')]).toEqual([undefined, 'true']);
  });

  it('style the covers grid and the row of covers to the same sizes, with nothing on top of anything', () => {
    const PARTS = ['ccs_title', 'md_description', 'md_image', 'md_marquee', 'logo', 'logoText', 'md_rating', 'md_genre', 'md_developer', 'md_players', 'md_lbl_genre', 'ccs_favorite', 'gamegrid'];
    const clock: Box = { x: 0.87, y: 0.035, w: 0.1, h: 0.045 };
    const bad = new Set<string>();
    for (const d of DESIGNS) {
      const f = designFrame(d, undefined, 'strong');
      const grow = (f.border + f.shadow) / 1080;
      for (const view of ['grid', 'gamecarousel']) {
        for (const depth of ['off', 'subtle', 'strong'] as const) {
          const els = designElements(d, { ...ctx(d.id), depth }, view).filter(shown);
          const parts = els.filter((e) => PARTS.includes(e.name)).map((e) => ({ n: e.name, b: box(e) }));
          for (const p of parts) if (p.n === 'md_rating') p.b.w = 5 * p.b.h * (9 / 16);
          const row = els.find((e) => e.name === 'gamecarousel');
          if (row) {
            // RetroBat sizes these covers by the row itself. Whole at every depth, and big enough to matter.
            const [w, h] = nums(row.props.size);
            const [lw, lh] = nums(row.props.logoSize);
            const [x, y] = nums(row.props.pos);
            const scale = Number(row.props.logoScale);
            const slots = carouselSlots({ type: 'horizontal', w: w * 1920, h: h * 1080, logoW: lw * w * 1920, logoH: lh * h * 1080, scale, count: 7, align: 'center', rotation: 0, rotationOrigin: [0.5, 0.5], minOpacity: 0.5 });
            const sel = slots.find((s) => s.k === 0)!;
            if (sel.y < 0 || sel.y + sel.h > h * 1080 || y + (sel.y + sel.h) / 1080 > 0.945) bad.add(`${view} ${depth}: the selected cover is cut off`);
            if (lh * h < 0.2) bad.add(`${view}: covers only ${lh * h} high`);
            parts.push({ n: 'gamecarousel', b: { x, y: y + sel.y / 1080, w, h: sel.h / 1080 } });
          }
          for (const p of parts) if (meets(p.b, clock)) bad.add(`${view}: ${p.n} on the clock`);
          for (let i = 0; i < parts.length; i++)
            for (let j = i + 1; j < parts.length; j++) {
              const [a, b] = [parts[i], parts[j]];
              if (a.n.startsWith('logo') && b.n.startsWith('logo')) continue;
              if (meets(a.b, b.b)) bad.add(`${view}: ${a.n} on ${b.n}`);
              for (const [s, t] of [[a, b], [b, a]]) if (s.n === 'md_image' && /title|description|genre|developer|players|favorite/.test(t.n) && meets({ x: s.b.x - grow, y: s.b.y - grow, w: s.b.w + 2 * grow, h: s.b.h + 2 * grow }, t.b)) bad.add(`${view}: ${t.n} on the screenshot's frame`);
            }
          if (Number(els.find((e) => e.name === 'md_description')!.props.fontSize) < (PIXEL.includes(d.font) ? 0.018 : 0.022)) bad.add(`${view}: small description`);
        }
      }
    }
    expect([...bad]).toEqual([]);
  });

  it('end the reflection on Cover shelf before the button hints, without hiding any background', () => {
    for (const d of DESIGNS) {
      for (const l of ['cover', 'cover-left']) {
        const els = designElements(d, { ...ctx(d.id), movingBg: './m.webm' }, 'detailed', undefined, l);
        const [x, y, w, h] = nums(els.find((e) => e.name === 'ccs_reflection')!.props.clipRect);
        expect([x, y, w]).toEqual([0, 0, 1]);
        expect(y + h).toBeLessThanOrEqual(0.945);
        // Nothing solid as wide as the screen between the moving background and the game's own art.
        const wide = els.filter((e) => shown(e) && box(e).w >= 0.99 && Number(e.props.zIndex) > 0.5 && Number(e.props.zIndex) < 30 && !['ccs_fanart', 'ccs_deco'].includes(e.name));
        expect(wide.map((e) => e.name), d.id).toEqual([]);
      }
    }
  });

  it('keep even a long name on the trading card, in every font', () => {
    const NAMES = ['Teenage Mutant Ninja Turtles IV: Turtles in Time', 'The Legend of Zelda: A Link to the Past', 'Castlevania: Symphony of the Night', 'Super Mario World'];
    const bad: string[] = [];
    for (const d of DESIGNS) {
      const els = designElements(d, ctx(d.id), 'detailed', undefined, 'trading-card');
      const t = els.find((e) => e.name === 'ccs_title')!;
      const [b, cover, card] = [box(t), box(els.find((e) => e.name === 'ccs_boxart')!), box(els.find((e) => e.name === 'ccs_cardpanel')!)];
      const fs = Number(t.props.fontSize);
      // Small letters are narrower than capitals (in the pixel fonts they aren't).
      const letter = capitals(d.titleFont ?? d.font).width * (d.uppercase || PIXEL.includes(d.titleFont ?? d.font) ? 1 : 0.85);
      for (const name of NAMES) {
        let lines = 1, used = 0;
        for (const word of name.split(' ')) {
          const w = word.length * letter * fs * (9 / 16), gap = 0.35 * letter * fs * (9 / 16);
          if (used && used + gap + w > b.w) (lines++, (used = w));
          else used += (used ? gap : 0) + w;
          if (w > b.w) bad.push(`${d.id}: "${word}" is wider than the card`);
        }
        const h = lines * fs * Number(t.props.lineSpacing);
        const mid = b.y + b.h / 2;
        if (mid - h / 2 < cover.y + cover.h - 0.002 || mid + h / 2 > card.y + card.h) bad.push(`${d.id}: ${name} takes ${lines} lines, ${(mid - h / 2).toFixed(3)} to ${(mid + h / 2).toFixed(3)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('size the covers of a row the way RetroBat does, with or without a size of its own', () => {
    // A share of the row, the screen while the row has no size, and a default that is always of the screen.
    expect(logoPixels([0.12, 0.6], [1920, 432], 1920, 1080).map(Math.round)).toEqual([230, 259]);
    expect(logoPixels([0.15, 0.3], [null, null], 1920, 1080).map(Math.round)).toEqual([288, 324]);
    expect(logoPixels(null, [1920, 324], 1920, 1080).map(Math.round)).toEqual([480, 167]);
    // Logos of consoles are a share of the screen, whatever the carousel's own size.
    expect(logoPixels([0.2, 0.1], null, 1920, 1080).map(Math.round)).toEqual([384, 108]);
  });
});
