// Fix for 4:3 only (#71): values written for one TV shape, so 16:9 stays as it is.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThemeProject } from './project';
import { resolveTheme } from './resolver';
import { nodeFs } from './nodefs';
import { FALLBACK_SYSTEMS } from './systems';
import { checkTheme, shapeOnly, type HealthIssue } from './health';
import { applyChanges } from './edits';
import { shapeCondition, shapeFix, shapeOf, shapeTarget, withShapeFixes } from './shapes';
import { addConsoleProp } from './consoles';
import { elements, parse } from '../xml/cst';
import type { MeasureText } from './textRoom';
import type { Environment, Ratio } from './context';

// Every letter half as wide as it is high, as in health.test.ts.
const measure: MeasureText = (t, f) => t.length * f.px * 0.5;

const THEME = `<theme>
  <formatVersion>7</formatVersion>
  <variables><nameSize>0.04</nameSize></variables>
  <view name="detailed">
    <text name="wide" extra="true"><pos>0.1 0.2</pos><size>0.3 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
    <text name="bare" extra="true"><pos>0.1 0.3</pos><size>0.36 0.05</size><text>{game:name}</text></text>
    <text name="linked" extra="true"><pos>0.1 0.4</pos><size>0.3 0.05</size><text>{game:name}</text><fontSize>\${nameSize}</fontSize></text>
    <text name="snes" extra="true"><pos>0.1 0.5</pos><size>0.3 0.05</size><text>{game:name}</text><fontSize if="\${system.theme} == 'snes'">0.04</fontSize></text>
    <image name="badge" extra="true"><pos>0.5 0.5</pos><pos if="\${screen.ratio} == '4/3'">1.2 0.5</pos><size>0.1 0.1</size><path>./art/bg.png</path></image>
  </view>
</theme>`;

async function load(theme = THEME) {
  const home = mkdtempSync(join(tmpdir(), 'ccs-shapefix-'));
  const dir = join(home, 'themes', 'test');
  mkdirSync(join(dir, 'art'), { recursive: true });
  writeFileSync(join(dir, "theme.xml"), theme);
  writeFileSync(join(dir, 'art', 'bg.png'), 'x');
  const p = await ThemeProject.load(dir, nodeFs);
  const e = (ratio: Ratio): Environment => ({
    esHome: home,
    resourcesDir: join(home, 'resources'),
    settings: { system: { ...FALLBACK_SYSTEMS[0], theme: 'snes', name: 'snes' }, subsets: {}, lang: 'en', region: 'us', ratio, tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false },
  });
  const check = (ratio: Ratio) => checkTheme(p, resolveTheme(p, e(ratio)), e(ratio), undefined, { measure });
  const shape = () => withShapeFixes(shapeOnly(check('4/3'), check('16/9')), '4/3');
  const prop = (ratio: Ratio, el: string, name: string) => resolveTheme(p, e(ratio)).views.get('detailed')?.elements.get(el)?.props.get(name)?.value;
  const xml = () => p.entry!.src;
  return { p, check, shape, prop, xml };
}

const by = (issues: HealthIssue[], el: string) => issues.find((i) => i.element === el)!;

describe('Fix for 4:3 only', () => {
  it('adds a 4:3 line after the shared one, so only 4:3 changes', async () => {
    const { p, shape, prop, xml } = await load();
    const wide = by(shape(), 'wide');
    expect(wide.fix?.label).toBe('Make it fit');
    applyChanges(p, wide.fix!.changes);
    expect(xml()).toContain(`<fontSize>0.04</fontSize><fontSize if="\${screen.ratio} == '4/3'">${wide.fit!.value}</fontSize>`);
    expect(prop('16/9', 'wide', 'fontSize')).toBe('0.04');
    expect(prop('4/3', 'wide', 'fontSize')).toBe(wide.fit!.value);
    expect(Number(wide.fit!.value)).toBeLessThan(0.04);
    expect(shape().some((i) => i.element === 'wide')).toBe(false);
  });

  it("adds the property for 4:3 when the part doesn't set it", async () => {
    const { p, shape, prop } = await load();
    const bare = by(shape(), 'bare');
    applyChanges(p, bare.fix!.changes);
    expect(prop('16/9', 'bare', 'fontSize')).toBeUndefined();
    expect(prop('4/3', 'bare', 'fontSize')).toBe(bare.fit!.value);
  });

  it('leaves a size set through a shared name alone', async () => {
    const { shape } = await load();
    // A number for 4:3 would hide the name's other values (per console, per option).
    const linked = by(shape(), 'linked');
    expect(linked.fit).toBeDefined();
    expect(linked.fix).toBeUndefined();
  });

  it('writes one line for parts that share a size: the smallest, which fits them all', async () => {
    const shared = `<theme><formatVersion>7</formatVersion><view name="detailed">
    <text name="w1, w2" extra="true"><text>{game:name}</text><fontSize>0.045</fontSize></text>
    <text name="w1"><pos>0.1 0.2</pos><size>0.36 0.05</size></text>
    <text name="w2"><pos>0.1 0.4</pos><size>0.38 0.05</size></text>
    </view></theme>`;
    const { p, shape, prop, xml } = await load(shared);
    const list = shape();
    expect(list.map((i) => i.element).sort()).toEqual(['w1', 'w2']);
    expect(list[0].fix).toBe(list[1].fix);
    const values = list.map((i) => Number(i.fit!.value));
    applyChanges(p, list[0].fix!.changes);
    expect(xml().match(/screen\.ratio/g)).toHaveLength(1);
    expect(Number(prop('4/3', 'w1', 'fontSize'))).toBe(Math.min(...values));
    expect(prop('16/9', 'w2', 'fontSize')).toBe('0.045');
    expect(shape()).toEqual([]);
  });

  it("puts a console's own value after the 4:3 line, so it still wins on 4:3", async () => {
    const { p, shape, xml } = await load();
    applyChanges(p, by(shape(), 'wide').fix!.changes);
    const res = resolveTheme(p, { esHome: '', resourcesDir: '', settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio: '16/9', tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false } });
    const el = res.views.get('detailed')!.elements.get('wide')!;
    applyChanges(p, [addConsoleProp(el, 'detailed', 'fontSize', 'snes', '0.05')!]);
    expect(xml()).toMatch(/<fontSize>0\.04<\/fontSize><fontSize if="\$\{screen\.ratio\} == '4\/3'">[\d.]+<\/fontSize><fontSize if="\$\{system\.theme\} == 'snes'">0\.05<\/fontSize>/);
  });

  it("puts a console's value after a 4:3 line further down, and outside the theme's 4:3 blocks", async () => {
    const env = (ratio: Ratio) => ({ esHome: '', resourcesDir: '', settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio, tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false } });
    const later = await load(THEME.replace('<fontSize>0.04</fontSize></text>', `<fontSize>0.04</fontSize><color>FFFFFFFF</color><fontSize if="\${screen.ratio} == '4/3'">0.03</fontSize></text>`));
    let el = resolveTheme(later.p, env('16/9')).views.get('detailed')!.elements.get('wide')!;
    applyChanges(later.p, [addConsoleProp(el, 'detailed', 'fontSize', 'snes', '0.05')!]);
    expect(later.xml()).toContain(`<fontSize if="\${screen.ratio} == '4/3'">0.03</fontSize><fontSize if="\${system.theme} == 'snes'">0.05</fontSize>`);
    const block = await load(THEME.replace('</view>', `</view><view name="detailed" if="\${screen.ratio} == '4/3'"><text name="wide"><fontSize>0.03</fontSize></text></view>`));
    el = resolveTheme(block.p, env('4/3')).views.get('detailed')!.elements.get('wide')!;
    applyChanges(block.p, [addConsoleProp(el, 'detailed', 'fontSize', 'snes', '0.05')!]);
    expect(block.xml()).toContain(`<fontSize>0.04</fontSize><fontSize if="\${system.theme} == 'snes'">0.05</fontSize>`);
  });

  it('offers Reset on a 4:3 line only when a value for every shape is there to go back to', async () => {
    const { p, shape } = await load();
    applyChanges(p, by(shape(), 'wide').fix!.changes);
    const at = (ratio: Ratio, el: string, name: string) => resolveTheme(p, { esHome: '', resourcesDir: '', settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio, tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false } }).views.get('detailed')!.elements.get(el)!.history.get(name);
    expect(shapeTarget(at('4/3', 'wide', 'fontSize'), '4/3')?.reset).toBe(true);
    expect(shapeTarget(at('16/9', 'wide', 'fontSize'), '16/9')).toBeNull();
    expect(shapeTarget(at('4/3', 'linked', 'fontSize'), '4/3')).toBeNull();
    const block = await load(THEME.replace('<view name="detailed">', `<view name="detailed"><text name="only43" extra="true" if="\${screen.ratio} == '4/3'"><pos>0.1 0.1</pos></text>`));
    const h = resolveTheme(block.p, { esHome: '', resourcesDir: '', settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio: '4/3', tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false } }).views.get('detailed')!.elements.get('only43')!.history.get('pos');
    // The theme's own block for 4:3: marked, but nothing to go back to.
    expect(shapeTarget(h, '4/3')).toMatchObject({ reset: false });
  });

  it("changes the theme's own 4:3 line in place", async () => {
    const { p, shape, prop, xml } = await load();
    const badge = by(shape(), 'badge');
    expect(badge.kind).toBe('off-screen');
    applyChanges(p, badge.fix!.changes);
    expect(prop('16/9', 'badge', 'pos')).toBe('0.5 0.5');
    expect(prop('4/3', 'badge', 'pos')).toBe('0.9 0.5');
    expect(xml().match(/<pos if=/g)).toHaveLength(1);
  });

  it("leaves out files it is told to, like a game's own", async () => {
    const { p, check } = await load();
    const list = withShapeFixes(shapeOnly(check('4/3'), check('16/9')), '4/3', (f) => f === p.entry);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((i) => !i.fix)).toBe(true);
  });

  it('offers no fix where a new line would reach past a value for one console', async () => {
    const { shape } = await load();
    const snes = by(shape(), 'snes');
    expect(snes.fit).toBeDefined();
    expect(snes.fix).toBeUndefined();
  });

  it('offers no fix where the value has another condition', async () => {
    const { shape } = await load();
    const wide = by(shape(), 'wide');
    expect(shapeFix(wide, '4/3')).not.toBeNull();
    // A size under a theme option, say: a 4:3 line after it would apply without the option too.
    const conditional: HealthIssue = { ...wide, fit: { ...wide.fit!, def: { ...wide.fit!.def!, conditional: true } } };
    expect(shapeFix(conditional, '4/3')).toBeNull();
  });

  it('tells the shape a line is for, written either way and from the block it sits in', () => {
    const doc = parse(`<a><b if="\${screen.ratio} == '4/3'"><c/></b><d if="{screen.ratio} == '16/10'"/><e if="\${system.theme} == 'snes'"/></a>`);
    const [b, d, e] = elements(doc.root!);
    expect(shapeOf(b)).toBe('4/3');
    expect(shapeOf(elements(b)[0])).toBe('4/3');
    expect(shapeOf(d)).toBe('16/10');
    expect(shapeOf(e)).toBeNull();
    expect(shapeCondition('16/10')).toBe("${screen.ratio} == '16/10'");
  });
});
