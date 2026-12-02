// Seasonal designs (#64): four ready-made designs in their own group, drawn from the app's own
// parts, with two new decorations (pumpkins, snowflakes) and their song and sound suggested.
import { describe, expect, it } from 'vitest';
import { DESIGNS, DESIGN_GROUPS, designAssets } from './designs';
import { backgroundSvg, decoSvg } from './designArt';
import { contrast, over } from './presets';
import { readableWarnings } from './readability';
import { designMoving } from './designMoving';
import { suggestionsFor } from './moods';
import { catalogFont } from './fonts';
import { ANIMATIONS } from './animations';

const design = (id: string) => DESIGNS.find((d) => d.id === id)!;

// id, name, console layout, game list layout, moving background, song, scroll sound.
const SEASONAL: [string, string, string, string, string, string, string][] = [
  ['pumpkin-night', 'Pumpkin Night', 'spotlight', 'record', 'pumpkins', 'spooky', 'thump'],
  ['snow-day', 'Snow Day', 'tall-cards', 'postcard', 'snow', 'lofi', 'chime'],
  ['arcade-night', 'Arcade Night', 'billboard', 'cartridge', 'coins', 'chiptune', 'coin'],
  ['beach-day', 'Beach Day', 'arc-top', 'scrapbook', 'waves', 'island', 'marimba'],
];

describe('seasonal designs', () => {
  it('are in their own Seasonal group, after Moods, with the names and layouts agreed', () => {
    expect(DESIGN_GROUPS.map((g) => g.id).slice(-2)).toEqual(['mood', 'seasonal']);
    expect(DESIGN_GROUPS.find((g) => g.id === 'seasonal')?.label).toBe('Seasonal');
    expect(DESIGNS.filter((d) => d.group === 'seasonal').map((d) => d.id)).toEqual(SEASONAL.map(([id]) => id));
    for (const [id, label, sys, game] of SEASONAL) {
      const d = design(id);
      expect(d.label).toBe(label);
      expect(d.system, id).toBe(sys);
      expect(d.game, id).toBe(game);
      expect(catalogFont(d.font), id).toBeTruthy();
      expect(catalogFont(d.titleFont!), id).toBeTruthy();
      for (const a of Object.values(d.anims ?? {})) expect(ANIMATIONS.some((x) => x.id === a), `${id} ${a}`).toBe(true);
    }
    // No two use the same pair of layouts, nor the same pair as any other design.
    const pairs = DESIGNS.map((d) => `${d.system}|${d.game}`);
    for (const [id] of SEASONAL) expect(pairs.filter((p) => p === `${design(id).system}|${design(id).game}`), id).toHaveLength(1);
  });

  it('keep text easy to read on the background, panels and the highlighted game', () => {
    for (const [id] of SEASONAL) {
      const p = design(id).palette;
      const bg = p.bg.slice(0, 6);
      const panel = over(p.surface, bg);
      expect(readableWarnings(p, { design: true }).filter((w) => w.fix === 'text'), id).toEqual([]);
      for (const back of [bg, p.bg2.slice(0, 6), panel]) {
        expect(contrast(p.text.slice(0, 6), back), `${id} text`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.dim.slice(0, 6), back), `${id} dim`).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(p.accentText.slice(0, 6), p.accent.slice(0, 6)), id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('bring their moving background, and suggest their song and scroll sound', () => {
    for (const [id, , , , moving, song, sound] of SEASONAL) {
      expect(designMoving(design(id)), id).toEqual({ id: moving, on: true });
      const s = suggestionsFor(design(id));
      expect(s.songs[0], id).toBe(song);
      expect(s.sounds[0], id).toBe(sound);
    }
  });

  it('draw pumpkins and snowflakes round the edges, and the hills in their own colors', () => {
    const pumpkins = decoSvg(design('pumpkin-night'))!;
    expect(pumpkins).toContain('fill="#4E7A23"'); // the stems
    expect(pumpkins).toContain('fill="#FF7A1A"');
    const flakes = decoSvg(design('snow-day'))!;
    expect(flakes).toContain('stroke="#7FB8E6"');
    expect(flakes).not.toContain('fill="#7FB8E6"');
    // Snow Day: white slopes and clouds; Pumpkin Night: dark hills, no clouds, an orange moon glow.
    const snow = backgroundSvg(design('snow-day'));
    expect(snow).toContain('fill="#FFFFFF"/>');
    expect(snow).toContain('<ellipse');
    expect(snow).not.toContain('#C8202F');
    const night = backgroundSvg(design('pumpkin-night'));
    expect(night).not.toContain('<ellipse');
    expect(night).toContain('stop-color="#FF9F1C"');
    expect(night).toContain('fill="#3A1F4D"');
    // Their artwork is all there.
    for (const [id] of SEASONAL) expect(Object.keys(designAssets(design(id))).length, id).toBeGreaterThan(3);
  });
});
