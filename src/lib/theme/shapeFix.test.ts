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
import { shapeCondition, shapeFix, shapeOf, withShapeFixes } from './shapes';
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

  it('writes a number for 4:3 without changing a shared color or size name', async () => {
    const { p, shape, prop, xml } = await load();
    const linked = by(shape(), 'linked');
    applyChanges(p, linked.fix!.changes);
    expect(xml()).toContain('<nameSize>0.04</nameSize>');
    expect(prop('16/9', 'linked', 'fontSize')).toBe('0.04');
    expect(prop('4/3', 'linked', 'fontSize')).toBe(linked.fit!.value);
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
