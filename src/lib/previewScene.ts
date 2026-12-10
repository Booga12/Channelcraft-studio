// What the preview draws for one resolution of the theme: the parts of the current screen, the
// Screen overlay's parts, RetroBat's clock and the carousel's logos. Shared by the preview and the
// 'Last save' side of Compare (#72), so both sides follow exactly the same rules.
import { bindingValue, type Environment } from './theme/context';
import { evaluate, truthy, type ExprEnv } from './theme/expr';
import { assetExists, resolveAsset, resolveAssetWithFallbacks, type ResolvedElement, type Resolution } from './theme/resolver';
import type { SystemInfo } from './theme/systems';
import type { ThemeProject } from './theme/project';
import { isThemedClock, retrobatClock } from './theme/clock';
import { isCarouselPart, isVisible, zOf } from './render';
import { pathKey } from './path';
import type { SplashScene } from './theme/splash';

/** What a Screen overlay can draw over the other screens (see overlayParts). */
const OVERLAY_TYPES = new Set(['image', 'video', 'text', 'ninepatch', 'datetime', 'screenshader', 'clock']);

export interface CarouselInfo {
  logo: ResolvedElement | null;
  logoText: ResolvedElement | null;
  systems: SystemInfo[];
  logoFor: (sys: SystemInfo) => string | null;
}

/** Systems that have a logo in this theme, for the carousel and system grid mocks. */
export function carouselFor(res: Resolution | null, project: ThemeProject | null, env: Environment, current: SystemInfo, previewSystems: SystemInfo[], gameSystems: string[]): CarouselInfo {
  const sysView = res?.views.get('system');
  const logo = sysView?.elements.get('logo') ?? null;
  const logoText = sysView?.elements.get('logoText') ?? null;
  const cur = current.theme;
  // The winning <path> plus its fallback siblings (e.g. .svg then .png).
  const history = logo?.history.get('path') ?? [];
  const last = history[history.length - 1];
  const defs = last ? history.filter((d) => d.node.parent === last.node.parent) : [];
  const logoFor = (sys: SystemInfo): string | null => {
    if (!res || !project) return null;
    for (const def of defs) {
      const abs = resolveAsset({ ...def, value: def.value.split(cur).join(sys.theme) }, res, project, env);
      if (abs) return abs;
    }
    return null;
  };
  let systems = previewSystems;
  // RetroBat only lists consoles that have games (#37): with a few of those, show just them
  // (and the one being previewed). With fewer, keep them all so there's a row to design.
  const withGames = systems.filter((s) => gameSystems.includes(s.name) || s.name === current?.name);
  if (withGames.length >= 3) systems = withGames;
  if (defs.length) {
    const withLogo = systems.filter((s) => logoFor(s));
    if (withLogo.length >= 3) systems = withLogo;
  }
  return { logo, logoText, systems, logoFor };
}

/** How expressions like {game:favorite} and exists() are worked out in the preview. */
export function exprEnvFor(res: Resolution | null, project: ThemeProject, env: Environment, carousel: CarouselInfo, current: SystemInfo, view: string): ExprEnv {
  const subsets = new Map((res?.subsets ?? []).map((s) => [s.name, s.selected]));
  const media = new Set(Object.values(env.game?.media ?? {}).map((p) => pathKey(p)));
  const sysLogo = carousel.logoFor(current) ?? '';
  const onConsoles = view === 'system';
  return {
    // RetroBat's console screen has no current game: {game:...} stays empty there (SystemView.cpp).
    binding: (n) => (n === 'system:logo' || n === 'system.logo' ? sysLogo : onConsoles && /^game[:.]/i.test(n) ? '' : bindingValue(n, env, subsets)),
    exists: (p) => media.has(pathKey(p)) || assetExists(p, project, env),
  };
}

/** Visible right now: evaluates data-driven visibility like {game:favorite}. */
export function visibleNow(e: ResolvedElement, exprEnv: ExprEnv): boolean {
  const v = e.props.get('visible')?.value;
  if (v && /[{(]/.test(v)) {
    try {
      return truthy(evaluate(v, exprEnv));
    } catch {
      return true;
    }
  }
  return isVisible(e);
}

/**
 * The Screen overlay's own pictures, text and effects, which RetroBat draws over every screen
 * (#29). The text that styles RetroBat's clock is clockFor below; a <clock> there is a second
 * clock, shown like RetroBat's own only when "Show clock" is on.
 */
export function overlayPartsFor(res: Resolution | null, view: string, screenFile: string, drawClock: boolean | undefined): ResolvedElement[] {
  if (view === 'screen' || view === 'menu' || screenFile !== 'theme.xml') return [];
  const v = res?.views.get('screen');
  if (!v) return [];
  return [...v.elements.values()]
    .filter((e) => !isThemedClock(e) && OVERLAY_TYPES.has(e.type) && (e.type !== 'clock' || drawClock !== false) && isVisible(e))
    .sort((a, b) => zOf(a) - zOf(b) || a.order - b.order);
}

/**
 * RetroBat's own clock, drawn over every screen when its "Show clock" setting is on: where the
 * theme's Screen overlay puts it (a <text name="clock">), or RetroBat's default spot at the
 * bottom right in the button hints' font (#58).
 */
export function clockFor(res: Resolution | null, view: string, screenFile: string, drawClock: boolean | undefined) {
  if (drawClock === false || view === 'screen' || view === 'menu' || screenFile !== 'theme.xml') return null;
  return retrobatClock(res);
}

/** Parts of another screen shown faded behind the Screen overlay (#29). */
export function behindPartsFor(res: Resolution | null, project: ThemeProject | null, env: Environment, n: string | null): ResolvedElement[] {
  const v = n ? res?.views.get(n) : null;
  if (!n || !v || !res) return [];
  // As on the game list itself: logoText only when the logo picture is missing.
  const logo = v.elements.get('logo');
  const hasLogo = n !== 'system' && !!logo && !!project && isVisible(logo) && !!resolveAssetWithFallbacks(logo, 'path', res, project, env);
  return [...v.elements.values()]
    .filter(
      (e) =>
        isVisible(e) &&
        !(hasLogo && e.name === 'logoText') &&
        !isCarouselPart(n, e) &&
        !(n === 'basic' && e.name.startsWith('md_')) &&
        e.type !== 'gridtile' &&
        !e.name.startsWith('gridtile') &&
        e.type !== 'sound' &&
        e.type !== 'gameextras' &&
        !e.type.startsWith('menu'),
    )
    .sort((a, b) => zOf(a) - zOf(b) || a.order - b.order);
}

/** The simple game list (basic, or a custom screen based on it): RetroBat draws the list and the
 * theme's extras there, never the game parts (BasicGameListView has no DetailedContainer). */
export function isSimpleList(res: Resolution | null, view: string): boolean {
  for (let n: string | null = view, i = 0; n && i < 10; i++) {
    if (n === 'basic') return true;
    n = res?.views.get(n)?.inherits ?? null;
  }
  return false;
}

/** On game lists RetroBat shows logoText only when the logo picture is missing (ISimpleGameListView). */
export function logoPictureShown(res: Resolution | null, project: ThemeProject | null, env: Environment, view: string): boolean {
  const logo = res?.views.get(view)?.elements.get('logo');
  if (view === 'system' || !logo || !res || !project || !isVisible(logo)) return false;
  return !!resolveAssetWithFallbacks(logo, 'path', res, project, env);
}

/** The current screen's parts, in drawing order. */
export function drawnParts(o: {
  res: Resolution | null;
  project: ThemeProject | null;
  env: Environment;
  view: string;
  splash: SplashScene | null;
  exprEnv: ExprEnv;
  /** Parts hidden in the preview only (the eye in Layers). */
  hidden: Record<string, boolean>;
  /** Selected parts are drawn (faded) even when they're hidden right now. */
  isSelected?: (name: string) => boolean;
}): ResolvedElement[] {
  const { res, view, splash, hidden } = o;
  if (splash) return splash.elements.filter((e) => !hidden[e.name]);
  const v = res?.views.get(view);
  if (!v) return [];
  const simpleList = isSimpleList(res, view);
  const logoShown = logoPictureShown(res, o.project, o.env, view);
  // On the console screen an image grid replaces RetroBat's carousel.
  const gridded = view === 'system' && [...v.elements.values()].some((e) => e.type === 'imagegrid' && isVisible(e));
  return [...v.elements.values()]
    .filter(
      (e) =>
        !hidden[e.name] &&
        !(gridded && e.type === 'carousel') &&
        !(simpleList && e.name.startsWith('md_')) &&
        !(logoShown && e.name === 'logoText') &&
        !isCarouselPart(view, e) &&
        // Grid tiles and their parts (gridtile.image, ...) style the image grid, they don't draw alone.
        e.type !== 'gridtile' &&
        !e.name.startsWith('gridtile') &&
        e.type !== 'sound' &&
        // Where RetroBat looks for each game's own file; nothing to draw.
        e.type !== 'gameextras' &&
        !e.type.startsWith('menu') &&
        (visibleNow(e, o.exprEnv) || !!o.isSelected?.(e.name)),
    )
    .sort((a, b) => zOf(a) - zOf(b) || a.order - b.order);
}
