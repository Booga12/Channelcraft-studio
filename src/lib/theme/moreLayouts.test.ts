// The five console screen layouts and five game list layouts of #54.
import { describe, expect, it } from 'vitest';
import { ThemeProject } from './project';
import { resolveTheme } from './resolver';
import { nodeFs } from './nodefs';
import { FALLBACK_SYSTEMS } from './systems';
import { applyChanges, type Change } from './edits';
import { contrast, designChanges, designVarsChange } from './presets';
import { flipped, gameLayout, GAME_LAYOUTS } from './gameLayouts';
import { gridCounts, systemLayout } from './systemLayouts';
import { DESIGNS, designAssets, designClock, designElements, designVars, elementsMarkup, type DesignContext, type DesignEl } from './designs';
import { CART_TALL_LABEL, POSTCARD_PHOTO, PROP_BOX, TV_SCREEN, windowBarColor, within, type Box } from './designArt';
import { planMenuOptions } from './menuOptions';
import { checkTheme } from './health';
import { parse } from '../xml/cst';
import type { Environment } from './context';

const env: Environment = {
  esHome: 'M:\\Retrobat\\emulationstation\\.emulationstation',
  resourcesDir: 'M:\\Retrobat\\emulationstation\\resources',
  settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio: '16/9', tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false },
};
const ctx = (id: string): DesignContext => ({ art: `./_inc/ccs/${id}`, font: null, titleFont: null, logos: null, consoles: null });

const SYSTEM = ['center-column', 'corner-wheel', 'tall-cards', 'side-grid', 'billboard'];
const GAMES = ['tv-set', 'desktop-windows', 'cartridge', 'postcard', 'record-sleeve'];
/** Each game layout's decorations and the files they are drawn in. */
const ART: Record<string, Record<string, string>> = {
  'tv-set': { ccs_tv: 'tv.svg' },
  'desktop-windows': { ccs_window_info: 'window-info.svg', ccs_window_list: 'window-list.svg' },
  cartridge: { ccs_cartridge: 'cartridge-tall.svg' },
  postcard: { ccs_postcard: 'postcard-front.svg', ccs_postcard_back: 'postcard-back.svg', ccs_stamp: 'stamp.svg' },
  'record-sleeve': { ccs_sleeve: 'sleeve.svg', ccs_vinyl: 'vinyl.svg' },
};

const nums = (v: unknown) => String(v ?? '0 0').split(' ').map(Number);
/** An element's box (left, top, width, height), from its size or the most it can take. */
const box = (e: DesignEl): Box => {
  const [x, y] = nums(e.props.pos);
  const [w, h] = nums(e.props.size ?? e.props.maxSize);
  const [ox, oy] = nums(e.props.origin ?? '0 0');
  return { x: x - ox * w, y: y - oy * h, w, h };
};
const inside = (a: Box, b: Box) => a.x >= b.x - 0.001 && a.y >= b.y - 0.001 && a.x + a.w <= b.x + b.w + 0.001 && a.y + a.h <= b.y + b.h + 0.001;
const mirror = (b: Box): Box => ({ ...b, x: 1 - b.x - b.w });
const els = (d = DESIGNS[0], view = 'detailed', layout: string) => designElements(d, ctx(d.id), view, undefined, layout);
const el = (list: DesignEl[], name: string) => list.find((e) => e.name === name)!;

describe('five more console screen layouts', () => {
  it('are offered with the names agreed', () => {
    expect(SYSTEM.map((id) => systemLayout(id)?.label)).toEqual(['Center column', 'Corner wheel', 'Tall cards', 'Side grid', 'Billboard']);
  });

  it('work the grid out the way RetroBat does when autoLayout has a 0', () => {
    // RetroBat (ImageGridComponent): rows = round(cols / shape * cellProportion), or the columns
    // from the rows the other way round, where shape is the grid's width / height in pixels.
    expect(gridCounts('4 3', 1000, 500)).toEqual([4, 3]);
    expect(gridCounts('0 2', 1824, 907, '1.25')).toEqual([3, 2]);
    expect(gridCounts('6 0', 1600, 800)).toEqual([6, 3]);
    expect(gridCounts(undefined, 1000, 500)).toEqual([4, 3]);
    // Tall cards: five portrait cards on a 16:9 screen, four on a 4:3 one, one row either way.
    const g = systemLayout('tall-cards')!.grid!;
    const [w, h] = nums(g.size);
    expect(gridCounts(g.autoLayout, w * 1920, h * 1080, g.cellProportion)).toEqual([5, 1]);
    expect(gridCounts(g.autoLayout, w * 1024, h * 768, g.cellProportion)).toEqual([4, 1]);
    for (const [sw, sh] of [[1920, 1080], [1024, 768], [1280, 800]]) {
      const [cols] = gridCounts(g.autoLayout, w * sw, h * sh, g.cellProportion);
      const [mx] = nums(g.margin);
      const card = (w * sw - mx * sw * (cols - 1)) / cols / (h * sh);
      expect(card, `${sw}×${sh}`).toBeLessThan(0.8);
    }
  });

  it('keep the side grid a compact 3 × 3 and the billboard art full and faded', () => {
    expect(systemLayout('side-grid')!.grid!.autoLayout).toBe('3 3');
    expect(systemLayout('billboard')).toMatchObject({ art: 'FF', fade: true });
    expect(systemLayout('billboard')!.carousel!.maxLogoCount).toBe('1');
  });

  it('keep the console name, maker and count clear of each other and of the logos', () => {
    for (const id of SYSTEM) {
      const l = systemLayout(id)!;
      const spot = (s: [string, string, ...unknown[]]): Box => {
        const [x, y] = nums(s[0]);
        const [w, h] = nums(s[1]);
        return { x, y, w, h };
      };
      const texts = [spot(l.name), spot(l.maker), spot(l.count)];
      const meets = (a: Box, b: Box) => a.x < b.x + b.w - 0.001 && b.x < a.x + a.w - 0.001 && a.y < b.y + b.h - 0.001 && b.y < a.y + a.h - 0.001;
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) expect(meets(texts[i], texts[j]), `${id} text ${i} and ${j}`).toBe(false);
      const logos = spot([(l.carousel ?? l.grid)!.pos, (l.carousel ?? l.grid)!.size]);
      // The corner wheel's logos turn round the corner, away from the text on the left.
      for (const t of texts) expect(meets(t, logos), `${id} text clear of the logos`).toBe(false);
      for (const t of texts) expect(t.y + t.h, `${id} above the help bar`).toBeLessThanOrEqual(0.94);
    }
  });
});

describe('five more game list layouts', () => {
  it('are offered with the names agreed, each with a flipped version', () => {
    expect(GAMES.map((id) => gameLayout(id)?.label)).toEqual(['TV set', 'Desktop windows', 'Cartridge', 'Postcard', 'Record sleeve']);
    for (const id of GAMES) {
      expect(flipped(id), id).toBe(`${id}-flipped`);
      expect(gameLayout(`${id}-flipped`)).toMatchObject({ mirror: true, flipOf: id, archetype: gameLayout(id)!.archetype });
    }
    expect(new Set(GAMES.map((id) => gameLayout(id)!.archetype)).size).toBe(5);
    expect(GAME_LAYOUTS.length).toBe(42);
  });

  it('draw their decorations in the design’s colors, at the size they take on screen', () => {
    for (const d of [DESIGNS[0], DESIGNS.find((x) => x.pixel)!, DESIGNS[DESIGNS.length - 1]]) {
      const files = designAssets(d);
      for (const id of GAMES) {
        const list = els(d, 'detailed', id);
        for (const [name, file] of Object.entries(ART[id])) {
          const e = el(list, name);
          expect(e.type, `${id} ${name}`).toBe('image');
          expect(e.props.path).toBe(`./_inc/ccs/${d.id}/${file}`);
          const svg = parse(files[file]).root!;
          const b = box(e);
          // Drawn at its size on a 1920 × 1080 screen, so it is never stretched.
          expect(Number(svg.attrs.find((a) => a.name === 'width')!.value), `${file} width`).toBeCloseTo(b.w * 1920, -1);
          expect(Number(svg.attrs.find((a) => a.name === 'height')!.value), `${file} height`).toBeCloseTo(b.h * 1080, -1);
          // Behind every text and picture of the game it meets.
          const meets = (a: Box, c: Box) => a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
          for (const t of list.filter((x) => x.type !== 'image' || x.name.startsWith('md_') || x.name === 'ccs_boxart' || x.name === 'logo')) if (t.props.zIndex && t.props.pos && meets(box(t), b)) expect(Number(e.props.zIndex), `${id} ${name} under ${t.name}`).toBeLessThan(Number(t.props.zIndex));
        }
        expect(files['tv.svg']).toContain(`#${d.palette.accent.slice(0, 6)}`);
        // Only flat shapes: RetroBat's own SVG renderer draws no text, patterns or filters.
        for (const f of Object.values(ART).flatMap((a) => Object.values(a))) expect(files[f], f).not.toMatch(/<(text|pattern|filter|image)\b/);
      }
    }
  });

  it('put the game’s media in the right spots of the decorations, flipped too', () => {
    for (const view of ['detailed', 'video']) {
      const shot = view === 'video' ? 'md_video' : 'md_image';
      for (const flip of [false, true]) {
        const at = (b: Box) => (flip ? mirror(b) : b);
        const id = (l: string) => (flip ? `${l}-flipped` : l);
        // The video plays on the TV's screen.
        expect(inside(box(el(els(DESIGNS[0], view, id('tv-set')), shot)), at(within(PROP_BOX.tv, TV_SCREEN))), `${view} tv`).toBe(true);
        // The cover is the cartridge's label.
        expect(inside(box(el(els(DESIGNS[0], view, id('cartridge')), 'ccs_boxart')), at(within(PROP_BOX.cartridgeTall, CART_TALL_LABEL)))).toBe(true);
        // The screenshot is the postcard's picture, and turns with it.
        const post = els(DESIGNS[0], view, id('postcard'));
        expect(inside(box(el(post, shot)), at(within(PROP_BOX.postcardLow, POSTCARD_PHOTO)))).toBe(true);
        expect(el(post, shot).props.rotation).toBe(el(post, 'ccs_postcard').props.rotation);
        expect(el(post, 'ccs_boxart').props.rotation).toBe(el(post, 'ccs_stamp').props.rotation);
        expect(el(post, 'ccs_boxart').props.pos).toBe(el(post, 'ccs_stamp').props.pos);
        // The cover sits on the sleeve, the disc half out of it.
        const rec = els(DESIGNS[0], view, id('record-sleeve'));
        expect(inside(box(el(rec, 'ccs_boxart')), at(PROP_BOX.sleeve))).toBe(true);
        expect(box(el(rec, 'ccs_vinyl')).x).toBeCloseTo(at(PROP_BOX.vinyl).x, 3);
        // Drawings that aren't the same both ways round are flipped with the screen.
        for (const n of ['ccs_tv', 'ccs_sleeve']) expect(el([...els(DESIGNS[0], view, id('tv-set')), ...rec], n).props.flipX).toBe(flip ? 'true' : undefined);
      }
    }
  });

  it('keep the text on the windows and the postcard, and the window titles clear of the buttons', () => {
    for (const flip of [false, true]) {
      const at = (b: Box) => (flip ? mirror(b) : b);
      const win = els(DESIGNS[0], 'detailed', flip ? 'desktop-windows-flipped' : 'desktop-windows');
      const info = at(PROP_BOX.windowInfo);
      const list = at(PROP_BOX.windowList);
      for (const n of ['ccs_title', 'md_description', 'md_genre', 'md_developer', 'md_players', 'ccs_favorite']) expect(inside(box(el(win, n)), info), n).toBe(true);
      for (const n of ['gamelist', 'logoText', 'logo']) expect(inside(box(el(win, n)), list), n).toBe(true);
      // The buttons take the last 0.07 of the title bar (the first, flipped).
      for (const [n, w] of [['ccs_title', info], ['logoText', list]] as const) {
        const b = box(el(win, n));
        if (flip) expect(b.x, n).toBeGreaterThan(w.x + 0.075);
        else expect(b.x + b.w, n).toBeLessThan(w.x + w.w - 0.075);
      }
      const post = els(DESIGNS[0], 'detailed', flip ? 'postcard-flipped' : 'postcard');
      for (const n of ['ccs_title', 'md_description', 'md_genre', 'md_developer', 'md_players', 'ccs_favorite']) expect(inside(box(el(post, n)), at(PROP_BOX.postcardBack)), n).toBe(true);
    }
  });

  it('keep the console logo clear of RetroBat’s clock, flipped too', () => {
    const d = DESIGNS[0];
    const clock = box(designClock(d, ctx(d.id)));
    const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const id of GAMES.flatMap((g) => [g, `${g}-flipped`])) {
      const list = els(d, 'detailed', id);
      for (const n of ['logo', 'logoText']) expect(meets(box(el(list, n)), clock), `${id} ${n}`).toBe(false);
      // And clear of the list below it.
      for (const n of ['logo', 'logoText']) expect(box(el(list, n)).y + box(el(list, n)).h, `${id} ${n}`).toBeLessThanOrEqual(box(el(list, 'gamelist')).y);
    }
  });

  it('write the name level on the title bar and the address line, even on tilted designs', () => {
    const tilted = DESIGNS.filter((d) => d.tilt);
    expect(tilted.length).toBeGreaterThan(0);
    for (const d of tilted) {
      for (const id of ['desktop-windows', 'desktop-windows-flipped', 'postcard', 'postcard-flipped']) {
        const t = el(els(d, 'detailed', id), 'ccs_title');
        expect(t.props.rotation, `${d.id} ${id}`).toBeUndefined();
      }
      // Elsewhere the name still leans with the design.
      expect(el(els(d, 'detailed', 'cartridge'), 'ccs_title').props.rotation).toBeDefined();
    }
  });

  it('write the title on the window in a color that reads on its title bar, for every design', () => {
    for (const d of DESIGNS) {
      const v = designVars(d.palette);
      expect(contrast(v.designSelectedText.slice(0, 6), windowBarColor(d.palette)), d.id).toBeGreaterThanOrEqual(4.5);
      expect(designAssets(d)['window-info.svg']).toContain(`fill="#${windowBarColor(d.palette)}"`);
      expect(el(els(d, 'detailed', 'desktop-windows'), 'ccs_title').props.color).toBe(v.designSelectedText);
    }
  });

  it('slide the record out of its sleeve, then spin it gently, and stop it with RetroBat’s Motion: Off option', async () => {
    const d = DESIGNS[0];
    const disc = el(els(d, 'detailed', 'record-sleeve'), 'ccs_vinyl');
    expect(disc.anim).toBe('slide-spin');
    expect(disc.props.rotation).toBeUndefined();
    // Sized by maxSize, so the square drawing stays round (and turns without wobbling) on 4:3 too.
    expect(disc.props.size).toBeUndefined();
    const [w, h] = nums(disc.props.maxSize);
    expect(w * 1920).toBeCloseTo(h * 1080, 0);
    const markup = elementsMarkup([disc], new Set([disc.name]), 'detailed').join('\n');
    // A 0.6 s slide with a soft stop from behind the sleeve, then the spin from 0.7 s (#67).
    expect(markup).toMatch(/<animation property="x" from="0.19" to="0.34" duration="600" mode="easeOut"/);
    expect(markup).toMatch(/<animation property="rotation" from="0" to="360" begin="700" duration="6000" mode="linear" repeat="forever"/);

    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    applyChanges(p, [designVarsChange(p, d), ...designChanges(p, resolveTheme(p, env), d, { ...ctx(d.id), vars: true }, ['system', 'basic', 'detailed', 'video'], true, d.system, { gameLayout: 'record-sleeve' })]);
    const plan = planMenuOptions(p, resolveTheme(p, env), { systemViews: [d.system], gameDesigns: [d.id], colorSets: [`d-${d.id}`], motion: true }, d, d.system, {});
    const changes: Change[] = plan.changes(p);
    for (const [rel, xml] of Object.entries(plan.files)) {
      const f = p.fileAt(rel) ?? p.addFile(rel, '');
      changes.push({ file: f, patch: { start: 0, end: f.src.length, text: xml } });
    }
    applyChanges(p, changes);
    const on = resolveTheme(p, env).views.get('detailed')!.elements.get('ccs_vinyl')!;
    expect(on.complex.some((c) => c.name === 'storyboard')).toBe(true);
    const off = resolveTheme(p, { ...env, settings: { ...env.settings, subsets: { motion: 'off' } } }).views.get('detailed')!.elements.get('ccs_vinyl')!;
    const boards = off.complex.filter((c) => c.name === 'storyboard');
    expect(boards.length).toBeGreaterThan(0);
    // Motion off leaves it a storyboard that turns and moves nothing: it sits still, half out.
    const offXml = boards.map((b) => b.file.src.slice(b.node.start, b.node.end)).join('');
    expect(offXml).not.toContain('rotation');
    expect(offXml).not.toContain('property="x"');
  });

  it('start the record fully hidden behind its sleeve, on either side (#67)', () => {
    const d = DESIGNS[0];
    for (const [layout, sleeve] of [
      ['record-sleeve', PROP_BOX.sleeve],
      ['record-sleeve-flipped', { ...PROP_BOX.sleeve, x: 1 - PROP_BOX.sleeve.x - PROP_BOX.sleeve.w }],
    ] as const) {
      const disc = el(els(d, 'detailed', layout), 'ccs_vinyl');
      const markup = elementsMarkup([disc], new Set([disc.name]), 'detailed').join('\n');
      const m = markup.match(/<animation property="x" from="([\d.]+)" to="([\d.]+)"/)!;
      const [from, to] = [Number(m[1]), Number(m[2])];
      expect(to).toBeCloseTo(nums(disc.props.pos)[0], 3);
      // Where it starts, the whole disc (16:9) is inside the sleeve.
      const half = nums(disc.props.maxSize)[0] / 2;
      expect(from - half).toBeGreaterThanOrEqual(sleeve.x);
      expect(from + half).toBeLessThanOrEqual(sleeve.x + sleeve.w);
      // It ends where it sat before #67, half out of the sleeve.
      expect(Math.abs(to - from)).toBeCloseTo(0.15, 3);
    }
  });

  it('read well and leave no text covered, with every design', async () => {
    const found: string[] = [];
    for (const d of DESIGNS) {
      const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
      // The theme-wide color rows (#62) are about the palette, not the layout (designs.test).
      for (const g of GAMES.flatMap((id) => [id, `${id}-flipped`])) {
        applyChanges(p, [designVarsChange(p, d), ...designChanges(p, resolveTheme(p, env), d, { ...ctx(d.id), vars: true }, ['detailed', 'video'], true, d.system, { gameLayout: g })]);
        for (const i of checkTheme(p, resolveTheme(p, env), env)) if (((i.kind === 'hard-to-read' && !i.key.startsWith('readable|')) || i.kind === 'covered' || i.kind === 'off-screen' || i.kind === 'cut-off')) found.push(`${d.id}/${g} ${i.element}: ${i.text}`);
      }
      for (const s of SYSTEM) {
        applyChanges(p, designChanges(p, resolveTheme(p, env), d, { ...ctx(d.id), vars: true }, ['system'], true, s));
        for (const i of checkTheme(p, resolveTheme(p, env), env)) if (i.views.includes('system') && ((i.kind === 'hard-to-read' && !i.key.startsWith('readable|')) || i.kind === 'covered' || i.kind === 'off-screen' || i.kind === 'cut-off')) found.push(`${d.id}/${s} ${i.element}: ${i.text}`);
      }
    }
    expect(found).toEqual([]);
  }, 240_000);
});
