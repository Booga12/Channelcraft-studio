// What a finished theme usually has and this one doesn't (#94), for Check theme and for a connected
// AI. RetroBat draws much by itself, whatever the theme says: the clock, controller and battery
// icons, button hints, the console wheel, and on most game lists the game's details
// (DetailedContainer.cpp). Those only count as missing when the theme hides them.
import { attr, elements, patchInsertChild, textOf, type XElement } from '../xml/cst';
import { GAME_LIST_VIEWS } from './alsoOn';
import { sharedIn } from './consoles';
import type { Change } from './edits';
import { isGameScreen, itemsFor, type LibraryItem } from './library';
import type { ThemeProject } from './project';
import type { PropDef, ResolvedElement, Resolution } from './resolver';
import { shapeOf } from './shapes';

/** needed: the screen is hard to use without it. nice: most finished themes have it. extra: a finishing touch. */
export type Need = 'needed' | 'nice' | 'extra';
export const NEED_LABEL: Record<Need, string> = { needed: 'Needed', nice: 'Nice to have', extra: 'Finishing touch' };

export interface MissingThing {
  /** Stays the same while the theme is edited, to remember what you don't want. */
  key: string;
  id: string;
  label: string;
  need: Need;
  /** Plain words: what it would add. */
  text: string;
  /** Screens it isn't on. Empty for the menu, which isn't in the theme yet. */
  views: string[];
  /** Hidden parts that would show it, by screen. */
  hidden: Record<string, string>;
}

/** What the screen is built on in RetroBat, which decides what it draws by itself. */
type Base = 'system' | (typeof GAME_LIST_VIEWS)[number];

interface Part {
  /** For something inside a panel or a tile: that part, which is the one to show or hide. */
  outer?: string;
  /** In a list's tile, so it's about each game or console in the list. */
  tile?: boolean;
  el: ResolvedElement;
  /** Everything it is told to show, with the theme's variables filled in. */
  says: string;
}

interface Want {
  id: string;
  label: string;
  need: Need;
  text: string;
  /** The ready-made part that adds it. */
  item: (base: Base) => string | null;
  on: readonly Base[];
  /** Where RetroBat draws it by itself when the theme doesn't mention it. */
  own?: readonly Base[];
  /** RetroBat's own names for it. */
  names: RegExp;
  shows?: (p: Part) => boolean;
}

const LISTS: readonly Base[] = ['detailed', 'video', 'gamecarousel'];
const RICH: readonly Base[] = [...LISTS, 'grid'];
const game = (...keys: string[]) => {
  const re = new RegExp(`\\{game[:.](?:${keys.join('|')})\\}`, 'i');
  return (p: Part) => re.test(p.says);
};
/** A list of the games' logos: RetroBat writes the name of a game that has none. */
const showsLogos = (el: ResolvedElement) => {
  const source = el.props.get('imageSource')?.value.trim().toLowerCase() ?? (el.type === 'gamecarousel' ? 'marquee' : '');
  return /^(gamecarousel|imagegrid)$/.test(el.type) && /^(marquee|wheel|logo)$/.test(source);
};
const PICTURE = game('image', 'thumbnail', 'boxart', 'screenshot', 'titleshot', 'mix', 'cartridge', 'fanart');

const detail = (id: string, label: string, text: string, ...keys: string[]): Want => ({ id, label, need: 'nice', text, item: () => id, on: RICH, own: LISTS, names: new RegExp(`^${id}$`), shows: game(...keys) });

const WANTS: Want[] = [
  { id: 'wheel', label: 'Console wheel', need: 'needed', text: 'Shows which consoles you can pick.', item: () => 'systemcarousel', on: ['system'], own: ['system'], names: /^(systemcarousel|gamecarousel|systemgrid)$/, shows: (p) => /^(carousel|imagegrid|textlist)$/.test(p.el.type) },
  { id: 'gamelist', label: 'Game list', need: 'needed', text: 'The list you pick a game from.', item: (b) => (b === 'grid' || b === 'gamecarousel' ? null : 'gamelist'), on: ['basic', ...RICH], own: ['basic', ...RICH], names: /^(gamelist|gamegrid|gamecarousel)$/, shows: (p) => /^(textlist|imagegrid|gamecarousel|carousel)$/.test(p.el.type) },
  { id: 'console', label: 'Console name or logo', need: 'needed', text: 'Shows which console’s games you’re looking at.', item: () => 'logo', on: ['basic', ...RICH], own: ['basic', ...RICH], names: /^(logo|logoText)$/, shows: (p) => /^(image|text)$/.test(p.el.type) && (/\{(game[:.])?system[:.](full)?name\}/i.test(p.says) || (/logo/i.test(p.el.name) && !/^gamecarousel/i.test(p.el.name) && !/\{game[:.](marquee|wheel|logo)\}/i.test(p.says))) },
  // A text list shows the names itself.
  { id: 'gamename', label: 'Game name', need: 'needed', text: 'Shows which game is picked.', item: () => 'gametitle', on: ['grid', 'gamecarousel'], names: /^(md_name|md_marquee|md_wheel|gamecarouselLogo(Text)?|gridtile([._]text|[._]marquee)?(:?_?selected)?)$/, shows: (p) => (p.el.type === 'text' && /^gridtile/.test(p.el.name)) || showsLogos(p.el) || p.el.type === 'textlist' || game('name', 'nameshort', 'marquee', 'wheel', 'namenoextra', 'fullnamenotags')(p) },
  { id: 'consoleart', label: 'Console picture or video', need: 'nice', text: 'Something to look at for each console, such as art from its games.', item: () => 'systemrandom', on: ['system'], names: /^$/, shows: (p) => p.el.type === 'video' || (p.el.type === 'image' && !/logo/i.test(p.el.name) && /\{random|\$?\{system[:.]/i.test(p.says)) },
  { id: 'gamecount', label: 'Game count', need: 'nice', text: 'How many games each console has.', item: () => 'systemcount', on: ['system'], own: ['system'], names: /^systemInfo/, shows: (p) => /\{system[:.](total|gamecount|played)\}/i.test(p.says) },
  { id: 'picture', label: 'Game picture', need: 'nice', text: 'The box art or a screenshot of the picked game.', item: () => 'boxart', on: RICH, own: ['detailed', 'gamecarousel'], names: /^md_(image|thumbnail|boxart|fanart|titleshot|mix|cartridge)(_only)?$/, shows: (p) => /^(imagegrid|gamecarousel)$/.test(p.el.type) || (/^(image|video)$/.test(p.el.type) && PICTURE(p)) },
  { id: 'video', label: 'Game video', need: 'nice', text: 'Plays a short video of the picked game.', item: (b) => (b === 'video' ? 'md_video' : 'gamevideo'), on: RICH, names: /^md_video$/, shows: (p) => p.el.type === 'video' && game('video')(p) },
  detail('md_description', 'Description', 'What the game is about.', 'desc', 'description'),
  detail('md_rating', 'Star rating', 'How good the game is, in stars.', 'rating', 'stars'),
  detail('md_releasedate', 'Release date', 'When the game came out.', 'releasedate', 'releaseyear', 'year'),
  detail('md_developer', 'Developer', 'Who made the game.', 'developer', 'publisher'),
  detail('md_genre', 'Genre', 'The kind of game.', 'genre', 'family'),
  detail('md_players', 'Players', 'How many can play.', 'players', 'playercount'),
  { ...detail('md_playcount', 'Times played', 'How often you played the game.', 'playcount', 'gametime', 'lastplayed'), need: 'extra', item: () => 'timesplayed', names: /^md_(playcount|gametime|lastplayed)$/ },
  { id: 'achievements', label: 'Achievements tag', need: 'extra', text: 'Shows on games that have achievements to earn.', item: () => 'achievements', on: RICH, names: /^(md_cheevos|gridtile\.cheevos)$/, shows: game('cheevos') },
  { id: 'manual', label: 'Manual tag', need: 'extra', text: 'Shows on games with a manual to read.', item: () => 'manual', on: RICH, names: /^(md_manual|gridtile\.manual)$/, shows: game('manual', 'hasmanual') },
  { id: 'savedgame', label: 'Saved game tag', need: 'extra', text: 'Shows on games you can carry on from a save.', item: () => 'savedgame', on: RICH, names: /^md_savestate$/, shows: game('savestate', 'hassavestate') },
];

/** Whether a part shows the picked game's picture. */
export const isGamePicture = (el: ResolvedElement, res: Resolution) => el.type === 'image' && !/fanart/i.test(el.name) && (/^md_(image|thumbnail|boxart|mix)(_only)?$/.test(el.name) || PICTURE({ el, says: says(el, res) }));

/** What a part has on every console and TV shape, whatever the ones in the preview have of their own. */
export function everywhere(el: ResolvedElement, prop: string): PropDef | undefined {
  const all = el.history.get(prop);
  return all?.length ? sharedIn(all.filter((d) => shapeOf(d.node) === null)) : el.props.get(prop);
}

/** The value of `visible` for every console, whatever the one in the preview has of its own. */
function shown(el: ResolvedElement): boolean {
  const v = everywhere(el, 'visible')?.value.trim().toLowerCase();
  return v !== 'false' && v !== '0';
}

/** What stands inside a part: the texts and pictures in a panel, or in a tile. */
function inside(el: ResolvedElement): Part[] {
  const out: Part[] = [];
  const add = (doc: PropDef['file']['doc'], node: XElement, tile: boolean) => {
    for (const child of elements(node)) {
      const own = elements(child);
      if (!own.length || /^(storyboard|animation)$/i.test(child.name)) continue;
      const lines = own.filter((n) => !elements(n).length);
      // Hidden for one console or TV shape only is there.
      const visible = lines.findLast((n) => n.name === 'visible' && attr(n, 'if') === undefined);
      if (visible && /^(false|0)$/i.test(textOf(doc, visible).trim())) continue;
      out.push({ outer: el.name, tile, el: { ...el, type: child.name, name: attr(child, 'name') ?? '' }, says: lines.map((n) => textOf(doc, n).trim()).join('\n') });
      add(doc, child, tile);
    }
  };
  for (const c of el.complex) if (c.name !== 'storyboard') add(c.file.doc, { ...c.node, children: [c.node] } as XElement, c.name === 'itemTemplate');
  return out;
}

/** What a part says, with `${name}` replaced by what the theme's variable holds (a few deep). */
function says(el: ResolvedElement, res: Resolution): string {
  const s = [...el.props.values()].filter((d) => !/^(pos|size|maxSize|minSize|origin|color|fontPath|fontSize|zIndex)$/.test(d.name)).map((d) => `${d.raw}\n${d.value}`).join('\n');
  return filled(s, res);
}

/** A text with the theme's variables filled in. */
function filled(s: string, res: Resolution): string {
  for (let i = 0; i < 4 && s.includes('${') && s.length < 20_000; i++) s = s.replace(/\$\{([^}]+)\}/g, (m, n: string) => res.vars.get(n.trim())?.raw ?? m.replace('${', '{'));
  return s;
}

const isBase = (v: string): v is Base => v === 'system' || (GAME_LIST_VIEWS as readonly string[]).includes(v);

/** The RetroBat screen a view is built on; null for one that can't be picked from (it has no list). */
function baseOf(res: Resolution, view: string): Base | null {
  for (let n: string | null = view, i = 0; n && i < 10; i++) {
    if (isBase(n)) return n;
    n = res.views.get(n)?.inherits ?? null;
  }
  const types = new Set([...(res.views.get(view)?.elements.values() ?? [])].map((e) => e.type));
  return types.has('gamecarousel') ? 'gamecarousel' : types.has('imagegrid') ? 'grid' : types.has('textlist') ? 'detailed' : null;
}

/** Whether a screen has something: true, or the name of the hidden part that would show it, or null. */
function find(w: Want, base: Base, parts: Part[]): true | string | null {
  const named = (p: Part) => !p.outer && w.names.test(p.el.name);
  const mine = parts.filter((p) => !(p.tile && /^console/.test(w.id)) && (named(p) || w.shows?.(p)));
  if (mine.some((p) => shown(p.el))) return true;
  // Of the hidden ones, one with a place of its own: it's how the theme means to show it.
  const placed = (p: Part) => p.el.props.has('pos');
  const best = mine.find((p) => named(p) && placed(p)) ?? mine.find(placed) ?? mine.find(named) ?? mine[0];
  if (best) return best.outer ?? best.el.name;
  return w.own?.includes(base) ? true : null;
}

const partsOf = (res: Resolution, view: string): Part[] => [...(res.views.get(view)?.elements.values() ?? [])].flatMap((el) => [{ el, says: says(el, res) }, ...inside(el).map((p) => ({ ...p, says: filled(p.says, res) }))]);

/** Whether one screen lacks something: true, the hidden part that would show it, or false. */
export function lacks(res: Resolution, id: string, view: string): boolean | string {
  const base = baseOf(res, view);
  const w = WANTS.find((x) => x.id === id);
  if (!base || !w) return false;
  const has = find(w, base, partsOf(res, view));
  return has === null ? true : has === true ? false : has;
}

/** Everything a finished theme usually has that this one doesn't, the most needed first. */
export function missingFrom(res: Resolution): MissingThing[] {
  const screens = [...res.views.keys()].flatMap((view) => {
    const base = view === 'system' || isGameScreen(view) ? baseOf(res, view) : null;
    if (!base) return [];
    return [{ view, base, custom: !isBase(view), parts: partsOf(res, view) }];
  });
  // Game screens of its own are styles to choose from: a detail one of them leaves out is on another.
  const styles = screens.some((s) => s.custom);
  const out: MissingThing[] = [];
  for (const w of WANTS) {
    const mine = screens.filter((s) => w.on.includes(s.base));
    const found = mine.map((s) => ({ ...s, has: find(w, s.base, s.parts) }));
    let without = found.filter((s) => s.has !== true);
    // RetroBat shows the video list for consoles whose games have videos, so the others needn't.
    if (w.id === 'video' && res.views.has('video')) without = without.filter((s) => s.view !== 'detailed');
    if ((w.need !== 'needed' || w.id === 'gamename') && styles && w.on[0] !== 'system' && without.length < mine.length) continue;
    if (!without.length) continue;
    out.push({ key: `missing|${w.id}`, id: w.id, label: w.label, need: w.need, text: w.text, views: without.map((s) => s.view), hidden: Object.fromEntries(without.flatMap((s) => (typeof s.has === 'string' ? [[s.view, s.has]] : []))) });
  }
  if (screens.length && ![...(res.views.get('menu')?.elements.values() ?? [])].some((e) => /^menu/.test(e.type))) out.push({ key: 'missing|menu', id: 'menu', label: 'Colors for RetroBat’s menu', need: 'extra', text: 'RetroBat’s own menu gets your theme’s colors instead of its gray ones.', views: [], hidden: {} });
  const order: Need[] = ['needed', 'nice', 'extra'];
  return out.sort((a, b) => order.indexOf(a.need) - order.indexOf(b.need));
}

/** The ready-made part that adds something on a screen, if there is one. */
export function missingItem(res: Resolution, id: string, view: string): LibraryItem | null {
  const base = baseOf(res, view);
  const item = base && WANTS.find((w) => w.id === id)?.item(base);
  // A screen of the theme's own is offered the same parts as the RetroBat screen it is built on.
  return (item && (itemsFor(view).find((i) => i.id === item) ?? itemsFor(base).find((i) => i.id === item))) || null;
}

/** Whether Add can do something about it. */
export const canAdd = (res: Resolution, m: MissingThing) => m.id === 'menu' || m.views.some((v) => m.hidden[v] || missingItem(res, m.id, v));

/** The theme's variable for a color, or the color itself for themes without one. */
function colourIn(res: Resolution, names: string[], fallback: string): string {
  const n = names.find((x) => sharedIn(res.varHistory.get(x)) ?? res.vars.get(x));
  return n ? `\${${n}}` : fallback;
}

/** RetroBat's own menu in the theme's colors. They follow the theme's variables, so a new palette reaches it too. */
export function menuColours(project: ThemeProject, res: Resolution): Change {
  const c = {
    bg: colourIn(res, ['designBackground', 'bgColor'], '1C1F26FF'),
    text: colourIn(res, ['designText', 'textColor'], 'FFFFFFFF'),
    dim: colourIn(res, ['designDimText', 'dimTextColor'], 'AAAAAAFF'),
    accent: colourIn(res, ['designAccent', 'accentColor'], '2680EBFF'),
    on: colourIn(res, ['designSelectedText', 'selectedTextColor'], 'FFFFFFFF'),
  };
  const part = (type: string, name: string, props: Record<string, string>) => `  <${type} name="${name}">\n${Object.entries(props).map(([k, v]) => `    <${k}>${v}</${k}>`).join('\n')}\n  </${type}>`;
  const parts = [
    part('menuBackground', 'menubg', { color: c.bg }),
    part('menuText', 'menutitle', { color: c.text }),
    part('menuText', 'menufooter', { color: c.dim }),
    part('menuText', 'menutext', { color: c.text, selectedColor: c.on, selectorColor: c.accent, selectorColorEnd: c.accent, separatorColor: '00000000' }),
    part('menuTextSmall', 'menutextsmall', { color: c.dim }),
    part('menuGroup', 'menugroup', { color: c.accent, backgroundColor: '00000000', separatorColor: '00000000' }),
  ];
  const entry = project.entry!;
  const root = entry.doc.root!;
  const there = elements(root).find((n) => n.name === 'view' && attr(n, 'name') === 'menu' && attr(n, 'if') === undefined);
  return { file: entry, patch: there ? patchInsertChild(entry.doc, there, parts.join('\n').replace(/^ {2}/gm, '')) : patchInsertChild(entry.doc, root, `<view name="menu">\n${parts.join('\n')}\n</view>`) };
}

export interface MenuLook {
  background: string;
  title: string;
  text: string;
  selected: string;
  bar: string;
}

/** The colors the theme gives RetroBat's menu, for the preview's stand-in; null when it leaves them alone. */
export function menuLook(res: Resolution | null | undefined, css: (colour: string) => string): MenuLook | null {
  const at = (name: string, prop: string) => res?.views.get('menu')?.elements.get(name)?.props.get(prop)?.value;
  const bg = at('menubg', 'color');
  const text = at('menutext', 'color');
  if (!bg && !text) return null;
  const or = (v: string | undefined, d: string) => (v ? css(v) : d);
  return { background: or(bg, 'rgba(32, 34, 40, 0.94)'), title: or(at('menutitle', 'color') ?? text, '#eee'), text: or(text, '#eee'), selected: or(at('menutext', 'selectedColor') ?? text, '#eee'), bar: or(at('menutext', 'selectorColor'), 'rgba(91, 157, 255, 0.4)') };
}
