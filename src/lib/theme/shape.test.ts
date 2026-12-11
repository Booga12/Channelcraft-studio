// Other TV shapes (#71): what doesn't fit on 4:3 or 16:10 that does on 16:9.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThemeProject } from './project';
import { resolveTheme } from './resolver';
import { nodeFs } from './nodefs';
import { FALLBACK_SYSTEMS } from './systems';
import { checkTheme, shapeOnly, FIT_KINDS, type HealthIssue } from './health';
import type { MeasureText } from './textRoom';
import type { Environment, Ratio } from './context';
import { RATIOS, shapeName } from '../components/editor/screens';

// Every letter half as wide as it is high, as in health.test.ts.
const measure: MeasureText = (t, f) => t.length * f.px * 0.5;

const THEME = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed">
    <text name="title" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
    <text name="wide" extra="true"><pos>0.1 0.2</pos><size>0.3 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
    <image name="logo" extra="true"><pos>0.1 0.6</pos><size>0.1 0.1</size><path>./gone.png</path></image>
    <image name="badge" extra="true"><pos>0.5 0.5</pos><pos if="\${screen.ratio} == '4/3'">1.2 0.5</pos><size>0.1 0.1</size><path>./art/bg.png</path></image>
    <image name="corner" extra="true"><pos>0.8 0.8</pos><pos if="{screen.ratio} == '16/10'">1.5 0.8</pos><size>0.1 0.1</size><path>./art/bg.png</path></image>
  </view>
</theme>`;

async function load(xml: string) {
  const home = mkdtempSync(join(tmpdir(), 'ccs-shape-'));
  const dir = join(home, 'themes', 'test');
  mkdirSync(join(dir, 'art'), { recursive: true });
  writeFileSync(join(dir, 'theme.xml'), xml);
  writeFileSync(join(dir, 'art', 'bg.png'), 'x');
  const p = await ThemeProject.load(dir, nodeFs);
  const e = (ratio: Ratio): Environment => ({
    esHome: home,
    resourcesDir: join(home, 'resources'),
    settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio, tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false },
  });
  const check = (ratio: Ratio) => checkTheme(p, resolveTheme(p, e(ratio)), e(ratio), undefined, { measure });
  return { p, check };
}

const names = (issues: HealthIssue[]) => issues.map((i) => `${i.kind}:${i.element}`).sort();

describe('what fits on another TV shape', () => {
  it('lists only what 16:9 has no trouble with', async () => {
    const { check } = await load(THEME);
    const wide = check('16/9');
    // On 16:9 the short box cuts a long name and the picture is missing; neither is about the shape.
    expect(names(wide)).toEqual(['cut-short:title', 'missing-file:logo']);
    const here = check('4/3');
    expect(names(here)).toEqual(['cut-short:title', 'cut-short:wide', 'missing-file:logo', 'off-screen:badge']);
    expect(names(shapeOnly(here, wide))).toEqual(['cut-short:wide', 'off-screen:badge']);
  });

  it("follows the theme's lines for one shape, written either way", async () => {
    const { check } = await load(THEME);
    // 16:10 is a little narrower too, so the long name doesn't fit there either.
    expect(names(shapeOnly(check('16/10'), check('16/9')))).toEqual(['cut-short:wide', 'off-screen:corner']);
  });

  it('leaves out everything that is not about fitting', () => {
    const at = (kind: HealthIssue['kind'], key: string): HealthIssue => ({ kind, key, text: '', views: ['system'], element: key });
    const here = [at('missing-file', 'a'), at('hard-to-read', 'b'), at('covered', 'c'), at('cut-off', 'd'), at('off-screen', 'e')];
    expect(shapeOnly(here, [at('off-screen', 'e')]).map((i) => i.key)).toEqual(['c', 'd']);
    expect([...FIT_KINDS].sort()).toEqual(['covered', 'cut-off', 'cut-short', 'off-screen']);
  });

  it('names the shapes as people write them', () => {
    expect(RATIOS.map((r) => `${shapeName(r.v)} ${r.label}`)).toEqual(['16:9 Widescreen TV (16:9)', '16:10 Laptop or handheld (16:10)', '4:3 Old TV (4:3)']);
  });
});
