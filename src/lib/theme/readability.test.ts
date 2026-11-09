import { describe, expect, it } from 'vitest';
import { contrast, over } from './presets';
import { accentForText } from './designs';
import { fixedMessage, nudgeReadable, nudgeReadableResult, readablePairs, readableWarnings, textVarsUsed, themeReadable } from './readability';

/** Hue in degrees of an RRGGBB colour. */
function hue(h: string): number {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const x = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (x * 60 + 360) % 360;
}

const DARK = { bg: '15171CFF', surface: 'FFFFFF14', text: 'F2F4F8FF', dim: 'A0A7B4FF', accent: '4C8DFFFF', accentText: 'FFFFFFFF' };

describe('readablePairs', () => {
  it('lists text and softer text on the background and panels, and the highlighted game on the bar', () => {
    const pairs = readablePairs(DARK, { design: true });
    expect(pairs.map((p) => `${p.fix}/${p.on}`)).toEqual(['text/background', 'text/panels', 'dim/background', 'dim/panels', 'selected/highlight']);
    expect(pairs.every((p) => p.ok)).toBe(true);
    expect(pairs[1].behind).toBe(over('FFFFFF14', '15171C'));
  });

  it('checks accent-coloured text on the background only in themes not made from a design', () => {
    const plain = readablePairs(DARK, { design: false });
    expect(plain.map((p) => `${p.fix}/${p.on}`)).toContain('accent/background');
    expect(readablePairs(DARK, { design: true }).some((p) => p.fix === 'accent')).toBe(false);
  });

  it('leaves out pairs whose colours the theme lacks', () => {
    expect(readablePairs({ bg: '000000', text: 'FFFFFF' }, { design: false }).map((p) => p.on)).toEqual(['background']);
    expect(readablePairs({ bg: 'nope', text: 'FFFFFF' }, { design: false })).toEqual([]);
  });

  it('words each problem plainly', () => {
    const w = readableWarnings({ ...DARK, dim: '5A5A6AFF', surface: 'FFFFFF40' }, { design: true });
    expect(w.map((x) => x.fix)).toEqual(['dim']);
    expect(w[0].message).toMatch(/^Softer text is hard to read on the background and panels \(\d\.\d:1; 3 or more reads well\)\.$/);
    const panelsOnly = readableWarnings({ bg: '000000FF', surface: 'FFFFFFE0', text: 'FFFFFFFF', dim: 'FFFFFFFF' }, { design: true });
    expect(panelsOnly[0].message).toMatch(/^Text is hard to read on panels \(1\.\d:1;/);
    const accent = readableWarnings({ bg: 'FFE3F1FF', accent: 'FF3D9AFF' }, { design: false });
    expect(accent[0].message).toMatch(/^Folder names and stars are hard to read on the background \(2\.\d:1; 3 or more reads well\)\.$/);
    const bar = readableWarnings({ bg: '000000FF', accent: '3FB56BFF', accentText: 'FFFFFFFF' }, { design: true });
    expect(bar[0].message).toMatch(/^Highlighted game text is hard to read on the highlight bar \(2\.\d:1;/);
  });

  it('says what a fix did', () => {
    expect(fixedMessage('dim')).toBe('Nudged Softer text so it reads well. Ctrl+Z to undo.');
    expect(fixedMessage('accent')).toBe('Nudged Accent so folder names and stars read well; the highlight bar changes too. Ctrl+Z to undo.');
    expect(fixedMessage('accent', true, false)).toBe('Nudged Accent so folder names and stars read well. Ctrl+Z to undo.');
  });
});

describe('nudgeReadable', () => {
  it('moves just past 3, keeping hue and alpha', () => {
    const before = 'C08A3F99';
    const bg = 'E6D2AE';
    const after = nudgeReadable(before, [bg]);
    expect(after).toMatch(/^[0-9A-F]{8}$/);
    expect(after.slice(6)).toBe('99');
    const r = contrast(over(after, bg), bg);
    expect(r).toBeGreaterThanOrEqual(3);
    expect(r).toBeLessThan(3.1);
    expect(Math.abs(hue(after.slice(0, 6)) - hue(before.slice(0, 6)))).toBeLessThan(3);
  });

  it('goes the way that can get there: darker on light backgrounds, lighter on dark ones', () => {
    const light = nudgeReadable('FF3D9AFF', ['FFE3F1']);
    expect(contrast(light.slice(0, 6), 'FFE3F1')).toBeGreaterThanOrEqual(3);
    expect(parseInt(light.slice(0, 2), 16)).toBeLessThan(0xff);
    const dark = nudgeReadable('306230FF', ['0F380F']);
    expect(contrast(dark.slice(0, 6), '0F380F')).toBeGreaterThanOrEqual(3);
    expect(parseInt(dark.slice(2, 4), 16)).toBeGreaterThan(0x62);
    // Both ways can get there: the smaller change (lighter, here) wins.
    const mid = nudgeReadable('808080FF', ['606060']);
    expect(contrast(mid.slice(0, 6), '606060')).toBeGreaterThanOrEqual(3);
    expect(parseInt(mid.slice(0, 2), 16)).toBeGreaterThan(0x80);
    expect(parseInt(mid.slice(0, 2), 16)).toBeLessThan(0xff);
  });

  it('reads well on every colour it was given', () => {
    const out = nudgeReadable('8899AAFF', ['F0F0F0', 'C0C8D0']);
    for (const b of ['F0F0F0', 'C0C8D0']) expect(contrast(out.slice(0, 6), b)).toBeGreaterThanOrEqual(3);
  });

  it('makes a very see-through colour just solid enough when no shade alone gets there', () => {
    const r = nudgeReadableResult('80808030', ['808080']);
    expect(r.ok).toBe(true);
    expect(parseInt(r.colour.slice(6), 16)).toBeGreaterThan(0x30);
    expect(contrast(over(r.colour, '808080'), '808080')).toBeGreaterThanOrEqual(3);
  });

  it("says when nothing gets there, and the toast doesn't claim it reads well", () => {
    const r = nudgeReadableResult('808080FF', ['808080'], 21);
    expect(r.ok).toBe(false);
    expect(r.colour).toMatch(/^(000000|FFFFFF)FF$/);
    expect(fixedMessage('dim', false)).not.toMatch(/reads well\./);
  });

  it('leaves a colour that already reads well alone', () => {
    expect(nudgeReadable('FFFFFFFF', ['000000'])).toBe('FFFFFFFF');
    expect(nudgeReadable('ffffff', ['000000'])).toBe('FFFFFFFF');
  });
});

describe('hidden colours', () => {
  it('are not checked: nothing to read, nothing to fix', () => {
    const pairs = readablePairs({ ...DARK, dim: 'FFFFFF00', text: '15171C00' }, { design: true });
    expect(pairs.some((p) => p.fix === 'dim' || p.fix === 'text')).toBe(false);
    expect(readableWarnings({ ...DARK, text: 'FFFFFF00' }, { design: true })).toEqual([]);
  });
});

describe('textVarsUsed', () => {
  const el = (type: string, props: Record<string, string>) => ({ type, props: new Map(Object.entries(props).map(([k, raw]) => [k, { raw, value: raw }])) });
  const res = (els: ReturnType<typeof el>[]) => ({ views: new Map([['detailed', { elements: new Map(els.map((e, i) => [`e${i}`, e])) }]]) }) as unknown as Parameters<typeof textVarsUsed>[0];

  it('lists the variables text is drawn with, and the highlight bar apart', () => {
    const used = textVarsUsed(res([el('textlist', { primaryColor: '${designText}', secondaryColor: '${ accentColor }', selectedColor: '${designSelectedText}', selectorColor: '${designAccent}' }), el('rating', { color: '${designAccent}' }), el('image', { color: '${bgColor}' })]));
    expect([...used].sort()).toEqual(['accentColor', 'bar:designAccent', 'designAccent', 'designSelectedText', 'designText', 'sel:designSelectedText|designAccent']);
  });

  it('skips hidden elements', () => {
    expect(textVarsUsed(res([el('text', { color: '${textColor}', visible: 'false' })])).size).toBe(0);
  });
});

describe('themeReadable', () => {
  // Bubblegum set by a palette in a theme with both color names (New theme, then a design).
  const BOTH: Record<string, string> = { designBackground: 'FFE3F1FF', designPanel: 'FFFFFFE6', designText: '4A1838FF', designDimText: '9A5A80FF', designAccent: 'FF3D9AFF', designSelectedText: 'FFFFFFFF', bgColor: 'FFE3F1FF', panelColor: 'FFFFFFE6', textColor: '4A1838FF', dimTextColor: '9A5A80FF', accentColor: 'FF3D9AFF', selectedTextColor: 'FFFFFFFF' };
  const get = (v: Record<string, string>) => (n: string) => v[n];

  it('checks the colors drawn, whichever names they have, and sets every copy', () => {
    for (const used of [new Set(['designText', 'designAccent', 'bar:designAccent', 'designSelectedText']), new Set(['textColor', 'accentColor', 'bar:accentColor', 'selectedTextColor'])]) {
      const t = themeReadable(get(BOTH), used)!;
      expect(t.warnings.map((w) => w.fix)).toEqual(['accent']);
      expect(t.warnings[0].fixes.map((f) => f.name).sort()).toEqual(['accentColor', 'designAccent']);
      expect(new Set(t.warnings[0].fixes.map((f) => f.colour)).size).toBe(1);
    }
  });

  it('leaves a copy alone once it is a different color', () => {
    const t = themeReadable(get({ ...BOTH, accentColor: '117A77FF' }), new Set(['designAccent']))!;
    expect(t.warnings[0].fixes.map((f) => f.name)).toEqual(['designAccent']);
  });

  it("doesn't check a color no text is drawn in", () => {
    expect(themeReadable(get(BOTH), new Set(['designText', 'textColor']))!.warnings).toEqual([]);
    // The highlighted game's text counts only on a bar in the accent.
    const faint = { ...BOTH, selectedTextColor: 'FFF0F8FF', designSelectedText: 'FFF0F8FF' };
    expect(themeReadable(get(faint), new Set(['selectedTextColor']))!.warnings).toEqual([]);
    expect(themeReadable(get(faint), new Set(['selectedTextColor', 'bar:accentColor']))!.warnings.map((w) => w.fix)).toEqual(['selected']);
  });

  it('nudges the highlighted game text for the bar as it is and as the accent fix makes it', () => {
    const v = { ...BOTH, accentColor: 'F0A0C0FF', selectedTextColor: 'FFF8FCFF' };
    const t = themeReadable(get(v), new Set(['accentColor', 'bar:accentColor', 'selectedTextColor']))!;
    expect(t.warnings.map((w) => w.fix)).toEqual(['selected', 'accent']);
    const set = (fix: string) => Object.fromEntries(t.warnings.find((w) => w.fix === fix)!.fixes.map((f) => [f.name, f.colour]));
    for (const after of [{ ...v, ...set('selected') }, { ...v, ...set('selected'), ...set('accent') }]) {
      expect(themeReadable(get(after), new Set(['accentColor', 'bar:accentColor', 'selectedTextColor']))!.warnings.map((w) => w.fix)).not.toContain('selected');
    }
  });

  it('nudges a copy that is drawn too so it reads well on its own background', () => {
    // Both sets draw the accent as text, alike, but the plain one on a darker background, where it
    // reads well now: the fix has to keep it readable there as well.
    const v = { ...BOTH, bgColor: '2A0A1AFF', panelColor: '2A0A1AFF' };
    const used = new Set(['designAccent', 'accentColor']);
    const t = themeReadable(get(v), used)!;
    expect(t.warnings.map((w) => w.fix)).toEqual(['accent']);
    const after: Record<string, string> = { ...v, ...Object.fromEntries(t.warnings[0].fixes.map((f) => [f.name, f.colour])) };
    expect(after.accentColor).toBe(after.designAccent);
    expect(t.warnings[0].ok).toBe(true);
    expect(themeReadable(get(after), used)!.warnings).toEqual([]);
  });

  it('copies a fix to a name nothing draws, keeping a palette alike, but checks one that is drawn on its own bar', () => {
    // A design's highlighted text drawn on its bar; New theme's copy on a different bar.
    const v = { ...BOTH, designSelectedText: 'FFE0F0FF', selectedTextColor: 'FFE0F0FF', accentColor: '6A0030FF' };
    const onlyDesign = themeReadable(get(v), new Set(['designSelectedText', 'sel:designSelectedText|designAccent']))!;
    expect(onlyDesign.warnings[0].fixes.map((f) => f.name).sort()).toEqual(['designSelectedText', 'selectedTextColor']);
    const both = new Set(['designSelectedText', 'sel:designSelectedText|designAccent', 'selectedTextColor', 'sel:selectedTextColor|accentColor']);
    const t = themeReadable(get(v), both)!;
    const after: Record<string, string> = { ...v, ...Object.fromEntries(t.warnings[0].fixes.map((f) => [f.name, f.colour])) };
    expect(t.warnings[0].ok ? themeReadable(get(after), both)!.warnings : []).toEqual([]);
  });

  it('checks highlighted game text on the bar the game list pairs it with, even under the other names', () => {
    // selectedColor ${selectedTextColor} on selectorColor ${designAccent}.
    const v = { ...BOTH, selectedTextColor: 'FFE8F4FF', designSelectedText: '000000FF' };
    const used = new Set(['selectedTextColor', 'bar:designAccent', 'sel:selectedTextColor|designAccent']);
    const t = themeReadable(get(v), used)!;
    expect(t.warnings.map((w) => w.fix)).toEqual(['selected']);
    expect(t.warnings[0].fixes.map((f) => f.name)).toEqual(['selectedTextColor']);
    const after: Record<string, string> = { ...v, ...Object.fromEntries(t.warnings[0].fixes.map((f) => [f.name, f.colour])) };
    expect(themeReadable(get(after), used)!.warnings).toEqual([]);
  });

  it('says the bar changes too only when a bar is drawn in the accent', () => {
    expect(themeReadable(get(BOTH), new Set(['designAccent']))!.warnings[0].barToo).toBe(false);
    expect(themeReadable(get(BOTH), new Set(['designAccent', 'bar:designAccent']))!.warnings[0].barToo).toBe(true);
  });

  it('moves the colors worked out from the design accent along with it, unless changed by hand', () => {
    const made = `${accentForText('FF3D9A', 'FFE3F1', 'FFE3F1', 'FFFFFFE6')}FF`;
    const v = { ...BOTH, designBackground2: 'FFE3F1FF', designAccentText: made, designGlow: 'FF3D9A4D' };
    const w = themeReadable(get(v), new Set(['designAccent']))!.warnings[0];
    const accent = w.fixes.find((f) => f.name === 'designAccent')!.colour;
    const follow = Object.fromEntries(w.follow.map((f) => [f.name, f.colour]));
    expect(follow.designGlow).toBe(`${accent.slice(0, 6)}4D`);
    // The small accent text is the new accent's shade (here it reads well as it is, so unchanged).
    const shade = `${accentForText(accent, 'FFE3F1', 'FFE3F1', 'FFFFFFE6')}FF`;
    expect(follow.designAccentText).toBe(shade === made ? undefined : shade);
    // Picked by hand: left alone.
    const own = themeReadable(get({ ...v, designAccentText: '123456FF', designGlow: '00FF0080' }), new Set(['designAccent']))!.warnings[0];
    expect(own.follow).toEqual([]);
  });

  it('without a list of what is drawn: a design theme’s colors (no accent), else New theme’s', () => {
    const design = themeReadable(get({ designBackground: '000000FF', designAccent: 'FF0000FF', designText: 'FFFFFFFF', bgColor: '111111FF' }))!;
    expect(design.design).toBe(true);
    expect(design.sets.map((s) => s.vars.text)).toEqual(['designText']);
    expect(design.sets[0].roles).not.toContain('accent');
    const plain = themeReadable(get({ bgColor: '111111', textColor: 'FFFFFF', accentColor: '3366FF' }))!;
    expect(plain.design).toBe(false);
    expect(plain.sets[0].vars.accent).toBe('accentColor');
    expect(plain.sets[0].colours.text).toBe('FFFFFFFF');
    expect(themeReadable(() => undefined)).toBeNull();
  });
});
