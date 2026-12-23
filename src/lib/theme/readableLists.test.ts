// Game lists that read from the couch, and themes already made keeping their placement (#83).
import { describe, expect, it } from 'vitest';
import { DESIGNS, designClock, designElements, designFrame, type DesignContext, type DesignEl } from './designs';
import { GAME_LAYOUTS } from './gameLayouts';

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
    // The classic layout's game logo still sits on the screenshot's corner: that is for the second round.
    const together = (a: string, b: string, layout: string) => (a.startsWith('logo') && b.startsWith('logo')) || (['classic', 'mirrored'].includes(layout) && [a, b].includes('md_marquee')) || (layout.startsWith('scrapbook') && [a, b].includes('md_marquee')) || (layout.startsWith('versus') && [a, b].includes('ccs_vs'));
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
});
