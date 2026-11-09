import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThemeProject } from './project';
import { hasActivateStoryboard, resolveTheme } from './resolver';
import { nodeFs } from './nodefs';
import { FALLBACK_SYSTEMS } from './systems';
import { applyChanges } from './edits';
import { checkTheme } from './health';
import { fitText, linesNeeded, ratioOf, type MeasureText } from './textRoom';
import { onlyRefresh } from './animations';
import type { Environment } from './context';

const env = (home: string): Environment => ({
  esHome: home,
  resourcesDir: join(home, 'resources'),
  settings: { system: FALLBACK_SYSTEMS[0], subsets: {}, lang: 'en', region: 'us', ratio: '16/9', tinyScreen: false, verticalScreen: false, helpPrompts: true, cheevos: false },
});

const THEME = `<theme>
  <formatVersion>7</formatVersion>
  <view name="system">
    <image name="bg" extra="true"><pos>0 0</pos><size>1 1</size><path>./art/bg.png</path></image>
    <image name="logo" extra="true"><pos>0.1 0.1</pos><size>0.2 0.1</size><path>./pics/logo.png</path></image>
    <image name="cover" extra="true"><pos>0.5 0.5</pos><size>0.2 0.2</size><path>{game:image}</path></image>
    <image name="lost" extra="true"><pos>1.2 0.5</pos><size>0.1 0.1</size><path>./art/bg.png</path></image>
    <image name="flyin" extra="true"><pos>1.2 0.5</pos><size>0.1 0.1</size><path>./art/bg.png</path><storyboard event="activate"><animation property="x" from="1.2" to="0.5" duration="300" /></storyboard></image>
    <image name="hidden" extra="true"><pos>1.5 0.5</pos><size>0.1 0.1</size><visible>false</visible><path>./gone.png</path></image>
    <text name="title" extra="true"><pos>0.95 0.1</pos><size>0.2 0.05</size><text>Hi</text><fontPath>./fonts/none.ttf</fontPath></text>
  </view>
</theme>`;

async function load(xml: string, more: string[] = []) {
  const home = mkdtempSync(join(tmpdir(), 'ccs-health-'));
  const dir = join(home, 'themes', 'test');
  mkdirSync(join(dir, 'art'), { recursive: true });
  writeFileSync(join(dir, 'theme.xml'), xml);
  writeFileSync(join(dir, 'art', 'bg.png'), 'x');
  writeFileSync(join(dir, 'art', 'logo.png'), 'x');
  for (const f of more) {
    mkdirSync(join(dir, f, '..'), { recursive: true });
    writeFileSync(join(dir, f), 'x');
  }
  const p = await ThemeProject.load(dir, nodeFs);
  return { p, e: env(home) };
}

describe('theme health check', () => {
  it('finds missing files, fonts and parts off the screen, and nothing else', async () => {
    const { p, e } = await load(THEME);
    const issues = checkTheme(p, resolveTheme(p, e), e);
    const got = issues.map((i) => `${i.kind}:${i.element}`).sort();
    expect(got).toEqual(['cut-off:title', 'missing-file:logo', 'missing-font:title', 'off-screen:lost']);
    const logo = issues.find((i) => i.element === 'logo')!;
    expect(logo.fix?.label).toBe('Use the copy in the theme');
  });

  it('fixes each one so the check comes back clean', async () => {
    const { p, e } = await load(THEME);
    // All at once (Fix all), as one change: each fix is worked out on the theme as it was.
    applyChanges(p, checkTheme(p, resolveTheme(p, e), e).flatMap((i) => i.fix?.changes ?? []));
    expect(checkTheme(p, resolveTheme(p, e), e)).toEqual([]);
    const src = p.entry!.src;
    expect(src).toContain('<path>./art/logo.png</path>');
    expect(src).toContain('<pos>0.9 0.5</pos>');
    expect(src).toContain('<pos>0.8 0.1</pos>');
    expect(src).not.toContain('none.ttf');
  });

  it('finds nothing wrong in the starter theme', async () => {
    const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
    const e = env('M:\\none');
    expect(checkTheme(p, resolveTheme(p, e), e).map((i) => `${i.kind} ${i.element} ${i.text}`)).toEqual([]);
  });
});

const TEXTS = `<theme>
  <formatVersion>7</formatVersion>
  <variables><designAccent>6A2A80FF</designAccent><designAccentText>E0A0F0FF</designAccentText></variables>
  <view name="detailed">
    <text name="play" extra="true"><pos>0.1 0.1</pos><size>0.3 0.05</size><text>PLAY ▶ ★ {game:name}</text><fontPath>./a.ttf</fontPath></text>
    <video name="md_video"><pos>0.1 0.5</pos><size>0.3 0.3</size></video>
    <text name="under" extra="true"><pos>0.15 0.55</pos><size>0.2 0.05</size><text>Hi</text><zIndex>10</zIndex></text>
    <ninepatch name="ccs_panel" extra="true"><pos>0.5 0.1</pos><size>0.4 0.3</size><path>./panel.svg</path><color>3A1060FF</color><zIndex>5</zIndex></ninepatch>
    <text name="pink" extra="true"><pos>0.55 0.15</pos><size>0.3 0.05</size><text>Hi</text><color>6A2A90</color><zIndex>20</zIndex></text>
    <text name="accent" extra="true"><pos>0.55 0.25</pos><size>0.3 0.05</size><text>Hi</text><color>\${designAccent}</color><zIndex>20</zIndex></text>
    <text name="white" extra="true"><pos>0.55 0.32</pos><size>0.3 0.05</size><text>Hi</text><color>FFFFFF</color><zIndex>20</zIndex></text>
  </view>
</theme>`;

describe('checks on what texts show (#26)', () => {
  async function loadTexts() {
    const home = mkdtempSync(join(tmpdir(), 'ccs-health-'));
    const dir = join(home, 'themes', 'test');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'theme.xml'), TEXTS);
    writeFileSync(join(dir, 'a.ttf'), 'x');
    writeFileSync(join(dir, 'panel.svg'), '<svg/>');
    const p = await ThemeProject.load(dir, nodeFs);
    return { p, e: env(home) };
  }
  // The theme font has plain letters only; one of RetroBat's own fonts has ★, none has ▶.
  const chars = (abs: string) => (abs.endsWith('a.ttf') ? (cp: number) => cp < 128 : abs.includes('Pyeojin') ? (cp: number) => cp === 0x2605 : () => false);

  it("finds letters neither the font nor RetroBat's fonts have, game art over text, and colours too alike", async () => {
    const { p, e } = await loadTexts();
    const got = checkTheme(p, resolveTheme(p, e), e, chars).map((i) => `${i.kind}:${i.element}`).sort();
    expect(got).toEqual(['covered:under', 'hard-to-read:accent', 'hard-to-read:pink', 'missing-character:play']);
    const play = checkTheme(p, resolveTheme(p, e), e, chars).find((i) => i.element === 'play')!;
    expect(play.text).toContain('“▶”');
    expect(play.text).not.toContain('★');
  });

  it("says nothing about letters until RetroBat's fonts have been read", async () => {
    const { p, e } = await loadTexts();
    const loading = (abs: string) => (abs.endsWith('a.ttf') ? chars(abs) : undefined);
    expect(checkTheme(p, resolveTheme(p, e), e, loading).some((i) => i.kind === 'missing-character')).toBe(false);
    expect(checkTheme(p, resolveTheme(p, e), { ...e, resourcesDir: '' }, chars).some((i) => i.kind === 'missing-character')).toBe(false);
  });

  it("moves accent-coloured text to the accent's readable shade (#45)", async () => {
    const { p, e } = await loadTexts();
    const accent = checkTheme(p, resolveTheme(p, e), e, chars).find((i) => i.element === 'accent')!;
    expect(accent.fix?.label).toBe('Use the readable accent');
    applyChanges(p, accent.fix!.changes);
    expect(checkTheme(p, resolveTheme(p, e), e, chars).some((i) => i.element === 'accent')).toBe(false);
  });

  it('makes a hard-to-read colour readable', async () => {
    const { p, e } = await loadTexts();
    const pink = checkTheme(p, resolveTheme(p, e), e, chars).find((i) => i.element === 'pink')!;
    expect(pink.fix?.label).toBe('Make it readable');
    applyChanges(p, pink.fix!.changes);
    expect(p.entry!.src).toContain('<color>FFFFFF</color><zIndex>20</zIndex></text>\n    <text name="accent"');
    expect(checkTheme(p, resolveTheme(p, e), e, chars).some((i) => i.element === 'pink')).toBe(false);
  });
});

describe('theme-wide colors (#62)', () => {
  // New theme's color names: pale softer text and a pale accent on a light background.
  const PLAIN = `<theme>
  <formatVersion>7</formatVersion>
  <variables><bgColor>F4EEE4FF</bgColor><panelColor>FFFFFFB3</panelColor><textColor>1E1A16FF</textColor><dimTextColor>C8BFB4FF</dimTextColor><accentColor>F0A0C0FF</accentColor><selectedTextColor>1E1A16FF</selectedTextColor></variables>
  <view name="detailed">
    <text name="desc" extra="true"><pos>0.1 0.1</pos><size>0.3 0.05</size><text>Hi</text><color>\${dimTextColor}</color><backgroundColor>F4EEE4FF</backgroundColor></text>
    <text name="other" extra="true"><pos>0.1 0.3</pos><size>0.3 0.05</size><text>Hi</text><color>D8D0C8</color><backgroundColor>F4EEE4FF</backgroundColor></text>
    <textlist name="gamelist"><pos>0.55 0.1</pos><size>0.4 0.8</size><primaryColor>\${textColor}</primaryColor><secondaryColor>\${accentColor}</secondaryColor><selectedColor>\${selectedTextColor}</selectedColor><selectorColor>\${accentColor}</selectorColor></textlist>
  </view>
</theme>`;

  it('lists each hard-to-read color once, and not again for each text in it', async () => {
    const { p, e } = await load(PLAIN);
    const got = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'hard-to-read');
    expect(got.map((i) => i.key)).toEqual(['readable|dim', 'readable|accent', 'contrast|theme.xml|other']);
    expect(got[0].text).toMatch(/^Softer text is hard to read on the background and panels \(1\.\d:1; 3 or more reads well\)\.$/);
    expect(got[1].text).toMatch(/^Folder names and stars are hard to read on the background/);
    expect(got[0].fix?.label).toBe('Fix it');
  });

  it('fixes a color by nudging just that variable, and the text rows stay away', async () => {
    const { p, e } = await load(PLAIN);
    const all = checkTheme(p, resolveTheme(p, e), e);
    applyChanges(p, [...all.find((i) => i.key === 'readable|dim')!.fix!.changes, ...all.find((i) => i.key === 'readable|accent')!.fix!.changes]);
    const r = resolveTheme(p, e);
    expect(r.vars.get('bgColor')!.value).toBe('F4EEE4FF');
    expect(r.vars.get('dimTextColor')!.value).not.toBe('C8BFB4FF');
    expect(checkTheme(p, r, e).filter((i) => i.kind === 'hard-to-read').map((i) => i.key)).toEqual(['contrast|theme.xml|other']);
  });

  it('Fix all nudges the highlighted game text against the nudged accent', async () => {
    const { p, e } = await load(PLAIN.replace('<selectedTextColor>1E1A16FF', '<selectedTextColor>FFF8FCFF'));
    const rows = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.key.startsWith('readable|'));
    expect(rows.map((i) => i.key)).toEqual(['readable|dim', 'readable|selected', 'readable|accent']);
    applyChanges(p, rows.flatMap((i) => i.fix!.changes));
    expect(checkTheme(p, resolveTheme(p, e), e).filter((i) => i.key.startsWith('readable|'))).toEqual([]);
  });

  it("keeps a text its own row when it sits on something the theme-wide row doesn't cover", async () => {
    const tile = PLAIN.replace('</view>', '  <text name="tile" extra="true"><pos>0.1 0.5</pos><size>0.3 0.05</size><text>Hi</text><color>${dimTextColor}</color><backgroundColor>D0C4B4FF</backgroundColor></text></view>');
    const { p, e } = await load(tile);
    const keys = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'hard-to-read').map((i) => i.key);
    expect(keys).toContain('contrast|theme.xml|tile');
    expect(keys).not.toContain('contrast|theme.xml|desc');
  });
});

describe('a second clock on the Screen overlay (#58)', () => {
  const OLD = `<theme>
  <formatVersion>7</formatVersion>
  <view name="screen">
    <clock name="clock" extra="true">
      <pos>0.97 0.035</pos>
      <origin>1 0</origin>
      <size>0.3 0.05</size>
    </clock>
  </view>
</theme>`;

  it('turns a <clock name="clock"> into the text RetroBat styles its own clock from', async () => {
    const { p, e } = await load(OLD);
    const issue = checkTheme(p, resolveTheme(p, e), e).find((i) => i.kind === 'second-clock')!;
    expect(issue.element).toBe('clock');
    expect(issue.views).toEqual(['screen']);
    expect(issue.fix?.label).toBe('Use RetroBat’s own clock');
    applyChanges(p, issue.fix!.changes);
    expect(p.entry!.src).toContain('<text name="clock">\n      <pos>0.97 0.035</pos>');
    expect(p.entry!.src).toContain('</text>\n  </view>');
    expect(p.entry!.src).not.toContain('<clock');
    const clock = resolveTheme(p, e).views.get('screen')!.elements.get('clock')!;
    expect(clock.type).toBe('text');
    expect(clock.extra).toBeFalsy();
    expect(checkTheme(p, resolveTheme(p, e), e)).toEqual([]);
  });

  it('leaves a text clock, a hidden clock and a shared definition alone', async () => {
    const found = async (xml: string) => {
      const { p, e } = await load(xml);
      return checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'second-clock');
    };
    expect(await found(OLD.replace('<clock name="clock" extra="true">', '<text name="clock">').replace('</clock>', '</text>'))).toEqual([]);
    expect(await found(OLD.replace('<size>0.3 0.05</size>', '<visible>false</visible>'))).toEqual([]);
    const shared = await found(OLD.replace('name="clock" extra="true"', 'name="clock, ccs_clock2"'));
    expect(shared).toHaveLength(1);
    expect(shared[0].fix).toBeUndefined();
  });
});

describe('video list game data (#59)', () => {
  const VIDEO = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed,video">
    <image name="box" extra="true"><pos>0.5 0.5</pos><size>0.2 0.2</size><path>firstfile({game:boxart}, {game:thumbnail})</path></image>
    <image name="hover" extra="true"><pos>0.2 0.5</pos><size>0.2 0.2</size><path>{game:image}</path><storyboard><animation property="scale" from="1" to="1.02" duration="3200" mode="easeInOut" autoReverse="true" repeat="forever" /></storyboard></image>
    <image name="fades" extra="true"><pos>0.8 0.5</pos><size>0.2 0.2</size><path>{game:fanart}</path><storyboard event="activate"><animation property="opacity" from="0" to="1" duration="600" /></storyboard></image>
    <image name="plain" extra="true"><pos>0.8 0.2</pos><size>0.2 0.2</size><path>./art/bg.png</path></image>
  </view>
  <customView name="myvideo" inherits="video">
    <text name="fav" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size><text>Favorite</text><visible>{game:favorite}</visible></text>
  </customView>
</theme>`;

  it('flags extras in the video list that show game data without an activate storyboard', async () => {
    const { p, e } = await load(VIDEO);
    const issues = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'not-updated');
    expect(issues.map((i) => `${i.element}:${i.views.join(',')}`).sort()).toEqual(['box:video,myvideo', 'fav:myvideo', 'hover:video,myvideo']);
  });

  it('fixes them so they update for each game, keeping a loop looping', async () => {
    const { p, e } = await load(VIDEO);
    applyChanges(p, checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'not-updated').flatMap((i) => i.fix!.changes));
    const r = resolveTheme(p, e);
    expect(checkTheme(p, r, e).filter((i) => i.kind === 'not-updated')).toEqual([]);
    expect(p.entry!.src).toContain('<storyboard event="activate"><animation property="scale"');
    expect(p.entry!.src).toContain('<animation property="opacity" from="1" to="1" duration="1" />');
    for (const n of ['box', 'hover']) expect(hasActivateStoryboard(r.views.get('video')!.elements.get(n)!)).toBe(true);
  });

  // Theme options made before #59: Motion off emptied the activate storyboards of game-list extras.
  const MOTION = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed,video">
    <image name="ccs_boxart" extra="true"><pos>0.5 0.5</pos><size>0.2 0.2</size><path>{game:boxart}</path><storyboard event="activate"><animation property="scale" from="0.9" to="1" duration="400" /></storyboard></image>
    <image name="ccs_fanart" extra="true"><pos>0 0</pos><size>1 1</size><path>{game:fanart}</path><storyboard><animation property="scale" from="1" to="1.02" duration="3200" autoReverse="true" repeat="forever" /></storyboard></image>
    <image name="ccs_glow" extra="true"><pos>0.1 0.1</pos><size>0.1 0.1</size><path>./art/bg.png</path><storyboard event="activate"><animation property="opacity" from="0" to="1" duration="400" /></storyboard></image>
  </view>
  <subset name="motion" displayName="Motion">
    <include name="on" displayName="On">./motion-on.xml</include>
    <include name="off" displayName="Off">./motion-off.xml</include>
  </subset>
</theme>`;
  const OLD_OFF = `<theme>
<view name="detailed">
  <image name="ccs_boxart">
    <storyboard event="activate" />
  </image>
  <image name="ccs_fanart">
    <storyboard />
  </image>
  <image name="ccs_glow">
    <storyboard event="activate" />
  </image>
</view>
<view name="video">
  <image name="ccs_boxart">
    <storyboard event="activate" />
  </image>
  <image name="ccs_fanart">
    <storyboard />
  </image>
  <image name="ccs_glow">
    <storyboard event="activate" />
  </image>
</view>
</theme>`;

  async function loadMotion() {
    const home = mkdtempSync(join(tmpdir(), 'ccs-health-'));
    const dir = join(home, 'themes', 'test');
    mkdirSync(join(dir, 'art'), { recursive: true });
    writeFileSync(join(dir, 'theme.xml'), MOTION);
    writeFileSync(join(dir, 'motion-on.xml'), '<theme></theme>');
    writeFileSync(join(dir, 'motion-off.xml'), OLD_OFF);
    writeFileSync(join(dir, 'art', 'bg.png'), 'x');
    const p = await ThemeProject.load(dir, nodeFs);
    return { p, e: env(home) };
  }
  const withMotion = (e: Environment, motion: string): Environment => ({ ...e, settings: { ...e.settings, subsets: { motion } } });

  it('flags game data an older Motion off file stops updating, with Motion on now', async () => {
    const { p, e } = await loadMotion();
    const issues = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'not-updated');
    expect(issues.map((i) => i.element).sort()).toEqual(['ccs_boxart', 'ccs_fanart']);
    const box = issues.find((i) => i.element === 'ccs_boxart')!;
    expect(box.text).toMatch(/^With Motion set to Off/);
    expect(box.fix!.changes.map((c) => c.file.rel)).toEqual(['motion-off.xml']);
    // The loop becomes activate, and Motion off empties that one instead of the event-less one, on both screens.
    expect(issues.find((i) => i.element === 'ccs_fanart')!.fix!.changes.map((c) => c.file.rel).sort()).toEqual(['motion-off.xml', 'motion-off.xml', 'theme.xml']);
  });

  it('flags it with Motion off chosen too', async () => {
    const { p, e } = await loadMotion();
    const off = withMotion(e, 'off');
    const issues = checkTheme(p, resolveTheme(p, off), off).filter((i) => i.kind === 'not-updated');
    expect(issues.map((i) => i.element).sort()).toEqual(['ccs_boxart', 'ccs_fanart']);
  });

  it('fixes the Motion off file so game data updates and animations still stop', async () => {
    const { p, e } = await loadMotion();
    applyChanges(p, checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'not-updated').flatMap((i) => i.fix!.changes));
    for (const motion of ['on', 'off']) {
      const env2 = withMotion(e, motion);
      const r = resolveTheme(p, env2);
      expect(checkTheme(p, r, env2).filter((i) => i.kind === 'not-updated'), motion).toEqual([]);
      for (const n of ['ccs_boxart', 'ccs_fanart']) expect(hasActivateStoryboard(r.views.get('video')!.elements.get(n)!), `${motion} ${n}`).toBe(true);
    }
    const off = resolveTheme(p, withMotion(e, 'off'));
    for (const n of ['ccs_boxart', 'ccs_fanart']) expect(onlyRefresh(off.views.get('video')!.elements.get(n)!), n).toBe(true);
    // The loop, now an activate storyboard, still stops with Motion off on the other screen too.
    expect(off.views.get('detailed')!.elements.get('ccs_fanart')!.complex.filter((c) => c.name === 'storyboard').every((c) => /from="1" to="1" duration="1"/.test(p.fileAt(c.file.rel)!.src.slice(c.node.start, c.node.end)))).toBe(true);
    expect(onlyRefresh(off.views.get('detailed')!.elements.get('ccs_fanart')!)).toBe(true);
    // Parts without game data are left as they were.
    expect(p.fileAt('motion-off.xml')!.src).toContain('<image name="ccs_glow">\n    <storyboard event="activate" />');
  });
});

describe('text covered by another part (#70)', () => {
  const COVER = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed">
    <text name="hi" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="Logo2" extra="true"><pos>0.15 0.08</pos><size>0.2 0.1</size><path>./art/bg.png</path><zIndex>30</zIndex></image>
    <text name="boxed" extra="true"><pos>0.1 0.3</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <ninepatch name="card" extra="true"><pos>0.1 0.3</pos><size>0.1 0.05</size><path>./panel.svg</path><color>202020FF</color><zIndex>25</zIndex></ninepatch>
    <text name="label" extra="true"><pos>0.1 0.5</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <text name="badge" extra="true"><pos>0.1 0.5</pos><size>0.1 0.05</size><text>New</text><backgroundColor>000000FF</backgroundColor><zIndex>25</zIndex></text>
    <text name="plain" extra="true"><pos>0.5 0.5</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <text name="words" extra="true"><pos>0.5 0.5</pos><size>0.2 0.05</size><text>Over</text><zIndex>25</zIndex></text>
    <text name="faint" extra="true"><pos>0.5 0.1</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="glass" extra="true"><pos>0.5 0.1</pos><size>0.2 0.05</size><path>./art/bg.png</path><opacity>0.3</opacity><zIndex>30</zIndex></image>
    <text name="over" extra="true"><pos>0.5 0.3</pos><size>0.2 0.05</size><text>Hi</text><zIndex>40</zIndex></text>
    <image name="behind" extra="true"><pos>0.5 0.3</pos><size>0.2 0.05</size><path>./art/bg.png</path><zIndex>30</zIndex></image>
    <text name="edge" extra="true"><pos>0.5 0.7</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="corner" extra="true"><pos>0.68 0.7</pos><size>0.1 0.1</size><path>./art/bg.png</path><zIndex>30</zIndex></image>
    <image name="scanlines" extra="true"><pos>0 0</pos><size>1 1</size><path>./art/bg.png</path><zIndex>90</zIndex></image>
    <text name="both" extra="true"><pos>0.1 0.8</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="sticker" extra="true"><pos>0.1 0.8</pos><size>0.2 0.05</size><path>./art/bg.png</path><zIndex>30</zIndex></image>
    <image name="cover" extra="true"><pos>0.1 0.8</pos><size>0.2 0.05</size><path>{game:image}</path><zIndex>31</zIndex></image>
  </view>
</theme>`;

  it('names the picture, shape or boxed text drawn over a text, once per text', async () => {
    const { p, e } = await load(COVER);
    const rows = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'covered');
    expect(rows.map((i) => `${i.element}: ${i.text}`).sort()).toEqual([
      "both: The game's picture is drawn over part of this text, so the text is hidden for games that have one.",
      'boxed: Your shape “Card” is drawn over part of this text, so the text is hidden.',
      'hi: Your picture “Logo 2” is drawn over part of this text, so the text is hidden.',
      'label: Your text “Badge” is drawn over part of this text, so the text is hidden.',
    ]);
    const hi = rows.find((i) => i.element === 'hi')!;
    expect(hi).toMatchObject({ key: 'covered|hi|Logo2', views: ['detailed'] });
    expect(hi.fix).toBeUndefined();
  });

  it('leaves alone faint parts, parts under the text, small overlaps, letters alone and screen overlays', async () => {
    const { p, e } = await load(COVER);
    const names = checkTheme(p, resolveTheme(p, e), e).filter((i) => i.kind === 'covered').map((i) => i.element);
    for (const n of ['faint', 'over', 'edge', 'plain']) expect(names).not.toContain(n);
  });
});

describe('what counts as covering a text (#70)', () => {
  const MORE = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed">
    <text name="strip" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size><backgroundColor>202020FF</backgroundColor><zIndex>20</zIndex></text>
    <image name="over" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size><path>./art/bg.png</path><zIndex>30</zIndex></image>
    <text name="under_logo" extra="true"><pos>0.1 0.3</pos><size>0.1 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="keep" extra="true"><pos>0.1 0.3</pos><size>0.2 0</size><path>./art/logo.png</path><zIndex>30</zIndex></image>
    <text name="under_clip" extra="true"><pos>0.5 0.1</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <video name="clip" extra="true"><pos>0.5 0.1</pos><size>0.2 0.05</size><path>./art/bg.png</path><zIndex>30</zIndex></video>
    <text name="under_video" extra="true"><pos>0.5 0.3</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <video name="trailer" extra="true"><pos>0.5 0.3</pos><size>0.2 0.05</size><zIndex>30</zIndex></video>
    <text name="under_deco" extra="true"><pos>0.75 0.85</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="mine" extra="true"><pos>0.75 0.85</pos><size>0.2 0.05</size><path>./art/deco.png</path><zIndex>30</zIndex></image>
    <text name="under_design" extra="true"><pos>0.5 0.5</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="ccs_deco" extra="true"><pos>0.5 0.5</pos><size>0.2 0.05</size><path>./_inc/ccs/neon/deco.png</path><zIndex>30</zIndex></image>
    <text name="under_lost" extra="true"><pos>0.1 0.7</pos><size>0.2 0.05</size><text>Hi</text><zIndex>20</zIndex></text>
    <image name="lost" extra="true"><pos>0.1 0.7</pos><size>0.2 0.05</size><path>./art/gone.png</path><zIndex>30</zIndex></image>
  </view>
</theme>`;
  const rows = async () => {
    const { p, e } = await load(MORE, ['art/deco.png', '_inc/ccs/neon/deco.png']);
    return checkTheme(p, resolveTheme(p, e), e);
  };

  it('names videos of the theme’s own, pictures sized on one side and pictures that happen to be called deco', async () => {
    const covered = (await rows()).filter((i) => i.kind === 'covered');
    expect(covered.map((i) => `${i.element}: ${i.text}`).sort()).toEqual([
      'under_clip: Your video “Clip” is drawn over part of this text, so the text is hidden.',
      'under_deco: Your picture “Mine” is drawn over part of this text, so the text is hidden.',
      'under_logo: Your picture “Keep” is drawn over part of this text, so the text is hidden.',
      "under_video: The game's video is drawn over part of this text, so the text is hidden for games that have one.",
    ]);
  });

  it('leaves alone a strip with no words, a design’s decorations and a missing picture', async () => {
    const all = await rows();
    const covered = all.filter((i) => i.kind === 'covered').map((i) => i.element);
    for (const n of ['strip', 'under_design', 'under_lost']) expect(covered).not.toContain(n);
    // The missing picture has its own row.
    expect(all.some((i) => i.kind === 'missing-file' && i.element === 'lost')).toBe(true);
  });
});

describe('text cut short with a long name (#70)', () => {
  // Every letter half as wide as it is high. Boxes are sized for the 24-letter sample name.
  const measure: MeasureText = (t, f) => t.length * f.px * 0.5;
  const NAMES = `<theme>
  <formatVersion>7</formatVersion>
  <variables><titleSize>0.05</titleSize></variables>
  <view name="detailed">
    <text name="title" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
    <text name="wide" extra="true"><pos>0.1 0.2</pos><size>0.3 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
    <text name="tall" extra="true"><pos>0.1 0.3</pos><size>0.3 0.12</size><text>{game:name}</text><fontSize>0.04</fontSize><lineSpacing>1.2</lineSpacing></text>
    <text name="scrolls" extra="true"><pos>0.1 0.45</pos><size>0.3 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize><singleLineScroll>true</singleLineScroll></text>
    <text name="grows" extra="true"><pos>0.1 0.5</pos><size>0.3 0</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
    <text name="console" extra="true"><pos>0.5 0.5</pos><size>0.2 0.05</size><text>{system:fullName}</text><fontSize>0.04</fontSize></text>
    <text name="shared" extra="true"><pos>0.5 0.6</pos><size>0.2 0.05</size><text>{game:name}</text><fontSize>${'${titleSize}'}</fontSize></text>
    <text name="md_name"><pos>0.5 0.7</pos><size>0.2 0.05</size></text>
    <text name="words" extra="true"><pos>0.5 0.8</pos><size>0.05 0.05</size><text>Hello there</text></text>
  </view>
</theme>`;

  it('says how many lines a long name needs and how many the box has', async () => {
    const { p, e } = await load(NAMES);
    const rows = checkTheme(p, resolveTheme(p, e), e, undefined, { measure }).filter((i) => i.kind === 'cut-short');
    expect(rows.map((i) => `${i.element}: ${i.text}`).sort()).toEqual([
      'console: With a long console name this needs 3 lines but has room for 1.',
      'md_name: With a long game name this needs 2 lines but has room for 1.',
      'shared: With a long game name this needs 3 lines but has room for 1.',
      'title: With a long game name this needs 2 lines but has room for 1.',
    ]);
    // A shared size (a variable) isn't changed for one text.
    expect(rows.find((i) => i.element === 'shared')!.fix).toBeUndefined();
    expect(rows.find((i) => i.element === 'title')!.fix?.label).toBe('Make it fit');
  });

  it('makes the font just small enough, adding a size where there is none', async () => {
    const { p, e } = await load(NAMES);
    const fixes = checkTheme(p, resolveTheme(p, e), e, undefined, { measure }).filter((i) => i.kind === 'cut-short' && i.fix);
    applyChanges(p, fixes.flatMap((i) => i.fix!.changes));
    const r = resolveTheme(p, e);
    expect(checkTheme(p, r, e, undefined, { measure }).filter((i) => i.kind === 'cut-short').map((i) => i.element)).toEqual(['shared']);
    const size = (n: string) => parseFloat(r.views.get('detailed')!.elements.get(n)!.props.get('fontSize')!.value);
    expect(size('title')).toBe(0.029);
    expect(size('md_name')).toBe(0.029);
    expect(p.entry!.src).toContain('<fontSize>0.04</fontSize></text>\n    <text name="tall"');
  });

  it('says nothing without measuring, or while a font loads', async () => {
    const { p, e } = await load(NAMES);
    const res = resolveTheme(p, e);
    expect(checkTheme(p, res, e).some((i) => i.kind === 'cut-short')).toBe(false);
    expect(checkTheme(p, res, e, undefined, { measure: () => undefined }).some((i) => i.kind === 'cut-short')).toBe(false);
  });

  it('checks for another TV shape when asked (#71)', async () => {
    const { p, e } = await load(NAMES);
    const res = resolveTheme(p, e);
    const at = (ratio: number) => checkTheme(p, res, e, undefined, { measure, ratio }).filter((i) => i.kind === 'cut-short').map((i) => i.element);
    expect(at(16 / 9)).not.toContain('wide');
    expect(at(4 / 3)).toContain('wide');
  });
});

describe('text cut short on several screens (#70)', () => {
  const measure: MeasureText = (t, f) => t.length * f.px * 0.5;

  it('checks a vertical screen as the preview shows it', async () => {
    const { p, e } = await load(NAMES_WIDE);
    const vertical = { ...e, settings: { ...e.settings, verticalScreen: true } };
    const at = (env: Environment) => checkTheme(p, resolveTheme(p, env), env, undefined, { measure }).filter((i) => i.kind === 'cut-short').map((i) => i.element);
    expect(at(e)).toEqual([]);
    expect(at(vertical)).toEqual(['wide']);
  });

  it('gives each screen block its own row, and sizes a shared font for its smallest box', async () => {
    const { p, e } = await load(SPLIT);
    const rows = checkTheme(p, resolveTheme(p, e), e, undefined, { measure }).filter((i) => i.kind === 'cut-short');
    expect(rows.map((i) => `${i.element} ${i.views.join(',')}`).sort()).toEqual(['md_name detailed', 'md_name video', 'title detailed,video']);
    applyChanges(p, rows.flatMap((i) => i.fix?.changes ?? []));
    const r = resolveTheme(p, e);
    expect(checkTheme(p, r, e, undefined, { measure }).filter((i) => i.kind === 'cut-short')).toEqual([]);
    // Small enough for the narrower video box.
    expect(r.views.get('video')!.elements.get('title')!.props.get('fontSize')!.value).toBe('0.029');
  });
});

const NAMES_WIDE = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed">
    <text name="wide" extra="true"><pos>0.1 0.2</pos><size>0.5 0.05</size><text>{game:name}</text><fontSize>0.04</fontSize></text>
  </view>
</theme>`;

const SPLIT = `<theme>
  <formatVersion>7</formatVersion>
  <view name="detailed, video">
    <text name="title" extra="true"><text>{game:name}</text><fontSize>0.04</fontSize></text>
  </view>
  <view name="detailed">
    <text name="title" extra="true"><pos>0.1 0.1</pos><size>0.26 0.05</size></text>
    <text name="md_name"><pos>0.5 0.7</pos><size>0.16 0.05</size></text>
  </view>
  <view name="video">
    <text name="title" extra="true"><pos>0.1 0.1</pos><size>0.2 0.05</size></text>
    <text name="md_name"><pos>0.5 0.7</pos><size>0.16 0.05</size></text>
  </view>
</theme>`;

describe('laying out text off screen (#70)', () => {
  const m = (t: string) => t.length * 10;
  it('wraps at spaces and breaks words too long for a line', () => {
    expect(linesNeeded('aaa bbb ccc', 70, m)).toBe(2);
    expect(linesNeeded('aaa bbb ccc', 110, m)).toBe(1);
    expect(linesNeeded('aaaaaaaaaa', 30, m)).toBe(4);
    expect(linesNeeded('one\ntwo', 200, m)).toBe(2);
    expect(linesNeeded('x', 10, () => undefined)).toBeUndefined();
  });

  it('fits a long name by shrinking the font, but not below a readable size', () => {
    const measure: MeasureText = (t, f) => t.length * f.px * 0.5;
    const fit = fitText('x'.repeat(40), { w: 0.4, h: 0.05, fontSize: 0.04, lineSpacing: 1.5, file: null }, measure)!;
    expect(fit).toMatchObject({ needs: 2, room: 1 });
    expect(fit.fits).toBe(0.035);
    expect(fitText('x'.repeat(200), { w: 0.2, h: 0.05, fontSize: 0.04, lineSpacing: 1.5, file: null }, measure)!.fits).toBeUndefined();
    expect(ratioOf('4/3')).toBeCloseTo(4 / 3);
    expect(ratioOf('nonsense')).toBeCloseTo(16 / 9);
  });
});
