<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import { ed } from '$lib/editor.svelte';
  import { prefs } from '$lib/prefs.svelte';
  import { screenSize } from '$lib/theme/context';
  import type { ExprEnv } from '$lib/theme/expr';
  import type { ResolvedElement } from '$lib/theme/resolver';
  import { fmtNum, parsePair } from '$lib/theme/schema';
  import { isVisible, zOf } from '$lib/render';
  import { behindPartsFor, carouselFor, clockFor, drawnParts, exprEnvFor, overlayPartsFor, visibleNow as isVisibleNow } from '$lib/previewScene';
  /** Screen overlay parts (and RetroBat's clock) sit above every theme part, whatever its zIndex. */
  const OVERLAY_Z = 1_000_000;
  import { usesGameData } from '$lib/theme/library';
  import { elementLabel } from '$lib/friendly';
  import { fontCharsState, fontState, setRetroBatFonts } from '$lib/preview.svelte';
  import { shapeName } from './editor/screens';
  import CheckIcon from '@lucide/svelte/icons/check';
  import { join, pathKey } from '$lib/path';
  import { menuLook } from '$lib/theme/missing';
  import { cssColor } from '$lib/theme/schema';
  import { splashScene } from '$lib/theme/splash';
  import PreviewElement from './PreviewElement.svelte';
  import ContactSheet from './ContactSheet.svelte';
  import ContextMenu, { type MenuItem } from './ContextMenu.svelte';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import Gamepad2Icon from '@lucide/svelte/icons/gamepad-2';
  import Layers2Icon from '@lucide/svelte/icons/layers-2';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import PlayIcon from '@lucide/svelte/icons/play';
  import PauseIcon from '@lucide/svelte/icons/pause';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
  import Volume2Icon from '@lucide/svelte/icons/volume-2';
  import VolumeXIcon from '@lucide/svelte/icons/volume-x';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import { usePreviewSound } from './editor/previewSound.svelte';
  import MoveIcon from '@lucide/svelte/icons/move';
  import MagnetIcon from '@lucide/svelte/icons/magnet';
  import Grid3x3Icon from '@lucide/svelte/icons/grid-3x3';
  import TvIcon from '@lucide/svelte/icons/tv';
  import RulerIcon from '@lucide/svelte/icons/ruler';
  import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
  import SquareSplitHorizontalIcon from '@lucide/svelte/icons/square-split-horizontal';
  import ZoomInIcon from '@lucide/svelte/icons/zoom-in';
  import ZoomOutIcon from '@lucide/svelte/icons/zoom-out';
  import MaximizeIcon from '@lucide/svelte/icons/maximize';

  // The canvas host comes and goes with the contact sheet, so it's reactive.
  let host: HTMLDivElement | undefined = $state();
  let stageEl: HTMLDivElement | undefined = $state();
  let cw = $state(800);
  let ch = $state(450);

  // Characters a theme font lacks come from RetroBat's own fonts, as in RetroBat (#26).
  $effect(() => setRetroBatFonts(ed.root?.resourcesDir ?? ''));

  $effect(() => {
    if (!host) return;
    const ro = new ResizeObserver(([e]) => {
      cw = e.contentRect.width;
      ch = e.contentRect.height;
    });
    ro.observe(host);
    return () => ro.disconnect();
  });

  const RULER = 18;
  const dims = $derived(screenSize(ed.settings));
  const rulers = $derived(prefs.v.showRulers ? RULER : 0);
  const fitScale = $derived(Math.max(0.05, Math.min((cw - rulers - 2) / dims.width, (ch - rulers - 2) / dims.height)));
  const scale = $derived(ed.zoom === 'fit' ? fitScale : ed.zoom);

  const STEPS = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2];
  function zoomBy(dir: 1 | -1) {
    const cur = scale;
    const next = dir > 0 ? STEPS.find((s) => s > cur + 0.001) : [...STEPS].reverse().find((s) => s < cur - 0.001);
    ed.zoom = next ?? cur;
  }

  function onwheel(e: WheelEvent) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1 : -1);
  }

  /** Systems that have a logo in this theme, for the carousel and system grid mocks. */
  const carousel = $derived(carouselFor(ed.res, ed.project, ed.env, ed.settings.system, ed.previewSystems, ed.gameSystems));

  const exprEnv = $derived<ExprEnv>(exprEnvFor(ed.res, ed.project!, ed.env, carousel, ed.settings.system, ed.view));

  /** Visible right now: evaluates data-driven visibility like {game:favorite}. */
  const visibleNow = (e: ResolvedElement) => isVisibleNow(e, exprEnv);

  /** RetroBat's loading screens (splash.xml, gamesplash.xml) follow their own drawing rules. */
  const splash = $derived(ed.screenFile !== 'theme.xml' && ed.project?.entry ? splashScene(ed.currentView, ed.project.entry, join(ed.root?.resourcesDir ?? '', 'splash.svg')) : null);
  const bar = $derived(splash?.bar);

  /** RetroBat's own clock, drawn over every screen when its "Show clock" setting is on (#58). */
  const esClock = $derived(clockFor(ed.res, ed.view, ed.screenFile, ed.root?.es?.drawClock));
  /** The Screen overlay's own parts, which RetroBat draws over every screen (#29). */
  const overlayParts = $derived(overlayPartsFor(ed.res, ed.view, ed.screenFile, ed.root?.es?.drawClock));
  /**
   * What's shown faded behind the Screen overlay while editing it, as RetroBat draws the overlay
   * over every screen (#29). Preview only; the choice is kept for the session.
   */
  const BEHIND = [
    { id: 'gamelist', label: 'Game list behind', views: ['detailed', 'video', 'basic'] },
    { id: 'system', label: 'System menu behind', views: ['system'] },
    { id: 'none', label: 'Nothing behind', views: [] },
  ] as const;
  let behind = $state<(typeof BEHIND)[number]['id']>('gamelist');
  const behindView = $derived.by(() => {
    if (ed.view !== 'screen' || ed.screenFile !== 'theme.xml' || splash) return null;
    const views = BEHIND.find((b) => b.id === behind)!.views as readonly string[];
    return views.find((n) => (ed.res?.views.get(n)?.elements.size ?? 0) > 0) ?? null;
  });
  const behindParts = $derived(behindPartsFor(ed.res, ed.project, ed.env, behindView));
  /** Parts hidden in the preview only (the eye in Layers) that RetroBat still draws on this screen. */
  const hiddenHere = $derived(ed.currentView ? [...ed.currentView.elements.values()].filter((e) => ed.hidden[e.name] && isVisible(e)).map((e) => e.name) : []);
  /** Pictures and videos on the console screen that use the current game's data (none there in RetroBat). */
  const emptyOnConsoles = $derived(ed.view === 'system' && ed.currentView ? [...ed.currentView.elements.values()].filter((e) => (e.type === 'image' || e.type === 'video') && usesGameData(e.props.get('path')?.value) && isVisible(e)) : []);

  const drawn = $derived(drawnParts({ res: ed.res, project: ed.project, env: ed.env, view: ed.view, splash, exprEnv, hidden: ed.hidden, isSelected: (n) => ed.isSelected(n) }));

  // ---- compare with the last save (#72) ----

  // #71: on a TV shape other than 16:9, how many parts don't fit there that do on 16:9. Worked out
  // a moment after editing stops (straight away for a new shape or theme), like Check theme's count.
  let shape = $state<{ key: string; n: number } | null>(null);
  let shapeFor: string | undefined;
  $effect(() => {
    ed.rev;
    ed.env;
    ed.themeRes;
    ed.healthIgnored;
    fontCharsState.loaded;
    fontState.loaded;
    const ratio = ed.settings.ratio;
    const key = `${ed.project?.dir}|${ratio}`;
    if (ratio === '16/9' || !ed.project) {
      shape = null;
      shapeFor = undefined;
      return;
    }
    const t = setTimeout(
      () => {
        shapeFor = key;
        shape = { key, n: ed.shapeIssues.length };
      },
      shapeFor === key ? 400 : 0,
    );
    return () => clearTimeout(t);
  });
  const shapeNow = $derived(shape && shape.key === `${ed.project?.dir}|${ed.settings.ratio}` ? shape.n : null);

  /** Animations pause while comparing, so both sides hold still. */
  const animOn = $derived(ed.playAnimations && !ed.compare);

  /** The 'Last save' side: the same drawing rules, from the saved theme. */
  const saved = $derived.by(() => {
    const res = ed.savedRes;
    const project = ed.savedProject;
    if (!ed.compare || !res || !project) return null;
    const env = ed.env;
    const carousel = carouselFor(res, project, env, ed.settings.system, ed.previewSystems, ed.gameSystems);
    const exprEnv = exprEnvFor(res, project, env, carousel, ed.settings.system, ed.view);
    const splash = ed.screenFile !== 'theme.xml' && project.entry ? splashScene(res.views.get(ed.view), project.entry, join(ed.root?.resourcesDir ?? '', 'splash.svg')) : null;
    return {
      res,
      project,
      carousel,
      exprEnv,
      splash,
      drawn: drawnParts({ res, project, env, view: ed.view, splash, exprEnv, hidden: ed.hidden }),
      overlay: overlayPartsFor(res, ed.view, ed.screenFile, ed.root?.es?.drawClock),
      clock: clockFor(res, ed.view, ed.screenFile, ed.root?.es?.drawClock),
      behind: behindPartsFor(res, project, env, behindView),
    };
  });

  // Compare stays on only while there's a difference, on the same theme and screen.
  let compareKey = '';
  $effect(() => {
    const key = `${ed.project?.dir}|${ed.view}|${ed.screenFile}`;
    const was = compareKey;
    compareKey = key;
    if (!ed.compare) return;
    if ((was && was !== key) || !ed.canCompare || ed.contactSheet) untrack(() => ed.setCompare(false));
  });
  // Nothing can be selected while comparing (it's view-only).
  $effect(() => {
    if (ed.compare && ed.selection.length) untrack(() => (ed.selection = []));
  });

  let comparing = $state(false);
  function compareFrac(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)));
  }
  function comparedown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    comparing = true;
    ed.compareAt = compareFrac(e);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function comparemove(e: PointerEvent) {
    if (comparing) ed.compareAt = compareFrac(e);
  }
  function compareup() {
    comparing = false;
  }
  /** Home and End put the line at an edge. Shift+← →, Esc and the plain arrows (games) go to EditorView. */
  function comparekey(e: KeyboardEvent) {
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      ed.compareAt = e.key === 'Home' ? 0 : 1;
    }
  }
  // A drag ends with Compare too (saving or C mid-drag), and the focus goes to the Compare button
  // rather than the page when the line it was on goes away.
  let compareWas = false;
  let compareBtn: HTMLButtonElement | undefined = $state();
  $effect(() => {
    const now = ed.compare;
    const was = compareWas;
    compareWas = now;
    if (now || !was) return;
    comparing = false;
    tick().then(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected) return;
      compareBtn?.focus();
    });
  });

  // The menu view styles ES's own menus; show a stand-in so the view isn't empty.
  const menu = $derived(ed.view === 'menu');
  // In the theme's own menu colors, when it sets them (#94).
  const menuLooks = $derived(menu ? menuLook(ed.res, cssColor) : null);
  const savedLooks = $derived(menu && saved ? menuLook(saved.res, cssColor) : null);

  // ---- measuring: where each element ends up, for selection boxes, snapping and alignment ----

  let measureFrame = 0;
  function measure() {
    cancelAnimationFrame(measureFrame);
    measureFrame = requestAnimationFrame(() => {
      if (!stageEl) return;
      const sr = stageEl.getBoundingClientRect();
      if (!sr.width) return;
      const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const node of stageEl.querySelectorAll<HTMLElement>(':scope > .el[data-name]')) {
        const r = node.getBoundingClientRect();
        out[node.dataset.name!] = { x: (r.left - sr.left) / sr.width, y: (r.top - sr.top) / sr.height, w: r.width / sr.width, h: r.height / sr.height };
      }
      ed.rects = out;
    });
  }

  $effect(() => {
    ed.res;
    ed.env;
    drawn;
    scale;
    fontState.loaded;
    tick().then(measure);
    // Pictures change size when they finish loading.
    const t = setTimeout(measure, 250);
    return () => clearTimeout(t);
  });

  // ---- interaction ----

  type Mode =
    | { kind: 'pending'; name: string | null; sx: number; sy: number; fx: number; fy: number }
    | { kind: 'move'; sx: number; sy: number; start: Record<string, [number, number]>; box: Box }
    | { kind: 'resize'; name: string; handle: string; sx: number; sy: number; rect: Box; ox: number; oy: number; sizeProp: string; zeroW: boolean; zeroH: boolean; aspect: number }
    | { kind: 'marquee'; fx: number; fy: number; x: number; y: number; additive: boolean };

  interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
  }

  let mode = $state<Mode | null>(null);
  // An AI app's change (#86) waits for a drag to end: the drag would write over it.
  $effect(() => {
    ed.dragging = mode !== null || comparing;
    return () => (ed.dragging = false);
  });
  let guides = $state<{ v: number[]; h: number[] }>({ v: [], h: [] });
  let sizeLabel = $state<string | null>(null);
  let menuAt = $state<{ x: number; y: number } | null>(null);

  /** Pointer position in screen fractions. */
  function frac(e: PointerEvent | MouseEvent): [number, number] {
    const r = stageEl!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }

  const union = (names: string[]): Box | null => {
    const rs = names.map((n) => ed.rects[n]).filter(Boolean);
    if (!rs.length) return null;
    const x = Math.min(...rs.map((r) => r.x));
    const y = Math.min(...rs.map((r) => r.y));
    return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
  };

  /** Lines to snap to: screen edges and centre, the grid, and other elements' edges and centres. */
  function snapLines(exclude: string[]) {
    const xs = [0, 0.5, 1];
    const ys = [0, 0.5, 1];
    for (const [n, r] of Object.entries(ed.rects)) {
      if (exclude.includes(n) || ed.hidden[n]) continue;
      // Full-screen backgrounds only add the edges we already have.
      if (r.w > 0.98 && r.h > 0.98) continue;
      xs.push(r.x, r.x + r.w / 2, r.x + r.w);
      ys.push(r.y, r.y + r.h / 2, r.y + r.h);
    }
    return { xs, ys };
  }

  /** Best offset (within the threshold) that puts one of `edges` on one of `lines`. */
  function bestSnap(edges: number[], lines: number[], threshold: number, grid: number | null): { d: number; line: number | null } {
    let best = { d: 0, line: null as number | null, dist: threshold };
    for (const e of edges)
      for (const l of lines) {
        const dist = Math.abs(l - e);
        if (dist < best.dist) best = { d: l - e, line: l, dist };
      }
    if (best.line === null && grid) {
      const e = edges[0];
      const g = Math.round(e / grid) * grid;
      if (Math.abs(g - e) < threshold) return { d: g - e, line: null };
    }
    return { d: best.d, line: best.line };
  }

  /**
   * The part under the pointer. One as big as the screen (a background, or a part without a size)
   * never gets in the way of a smaller one under it (#88).
   */
  function partAt(e: MouseEvent): string | null {
    const names = document
      .elementsFromPoint(e.clientX, e.clientY)
      .filter((n) => stageEl?.contains(n))
      .map((n) => n.closest<HTMLElement>('.el[data-name]')?.dataset.name)
      .filter((n): n is string => !!n);
    const big = (n: string) => !!ed.rects[n] && ed.rects[n].w > 0.98 && ed.rects[n].h > 0.98;
    return names.find((n) => !big(n)) ?? names[0] ?? null;
  }

  function pointerdown(e: PointerEvent) {
    if (e.button !== 0 || !stageEl) return;
    menuAt = null;
    const t = e.target as HTMLElement;
    const handle = t.closest<HTMLElement>('[data-handle]');
    const [fx, fy] = frac(e);
    if (handle && ed.selected) {
      startResize(e, ed.selected, handle.dataset.handle!);
      return;
    }
    const name = t.closest('.el[data-name]') ? partAt(e) : null;
    if (name && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      ed.select(name, 'toggle');
      return;
    }
    // Full-screen backgrounds aren't dragged around by accident: dragging on them draws a selection box.
    const r = name ? ed.rects[name] : null;
    const isBackdrop = !!r && r.w > 0.98 && r.h > 0.98;
    if (name && ed.isSelected(name) && !isBackdrop) {
      startMove(e);
      return;
    }
    mode = { kind: 'pending', name, sx: e.clientX, sy: e.clientY, fx, fy };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function startMove(e: PointerEvent) {
    const start: Record<string, [number, number]> = {};
    for (const n of ed.selection) {
      if (ed.locked[n]) continue;
      const el = ed.currentView?.elements.get(n);
      if (el) start[n] = parsePair(el.props.get('pos')?.value) ?? [0, 0];
    }
    const box = union(Object.keys(start));
    if (!box) return;
    mode = { kind: 'move', sx: e.clientX, sy: e.clientY, start, box };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function startResize(e: PointerEvent, name: string, handle: string) {
    const el = ed.currentView?.elements.get(name);
    const rect = ed.rects[name];
    if (!el || !rect || ed.locked[name]) return;
    const origin = parsePair(el.props.get('origin')?.value) ?? [0, 0];
    const sizeProp = el.props.has('size') ? 'size' : el.props.has('maxSize') ? 'maxSize' : el.type === 'image' || el.type === 'video' ? 'maxSize' : 'size';
    const cur = parsePair(el.props.get(sizeProp)?.value);
    mode = {
      kind: 'resize',
      name,
      handle,
      sx: e.clientX,
      sy: e.clientY,
      rect: { ...rect },
      ox: origin[0],
      oy: origin[1],
      sizeProp,
      zeroW: !!cur && cur[0] === 0 && sizeProp === 'size',
      zeroH: !!cur && cur[1] === 0 && sizeProp === 'size',
      aspect: rect.w / Math.max(rect.h, 0.0001),
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.stopPropagation();
  }

  const r3 = (n: number) => Math.round(n * 1000) / 1000;

  function pointermove(e: PointerEvent) {
    if (!mode || !stageEl) return;
    const threshold = 7 / (scale * dims.width);
    const snapOn = prefs.v.snap && !e.altKey;
    const grid = prefs.v.showGrid ? prefs.v.gridSize : null;

    if (mode.kind === 'pending') {
      if (Math.abs(e.clientX - mode.sx) + Math.abs(e.clientY - mode.sy) < 4) return;
      // Dragging from something that isn't selected draws a selection box.
      mode = { kind: 'marquee', fx: mode.fx, fy: mode.fy, x: mode.fx, y: mode.fy, additive: e.shiftKey };
    }

    if (mode.kind === 'marquee') {
      const [x, y] = frac(e);
      mode = { ...mode, x, y };
      return;
    }

    if (mode.kind === 'move') {
      let dx = (e.clientX - mode.sx) / scale / dims.width;
      let dy = (e.clientY - mode.sy) / scale / dims.height;
      if (e.shiftKey) {
        // Shift: straight lines only.
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const v: number[] = [];
      const h: number[] = [];
      if (snapOn) {
        const { xs, ys } = snapLines(Object.keys(mode.start));
        const b = mode.box;
        const sx = bestSnap([b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], xs, threshold, grid);
        const sy = bestSnap([b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h], ys, threshold * (dims.width / dims.height), grid);
        dx += sx.d;
        dy += sy.d;
        if (sx.line !== null) v.push(sx.line);
        if (sy.line !== null) h.push(sy.line);
      }
      guides = { v, h };
      ed.moveSelection(mode.start, r3(dx), r3(dy), `drag.${Object.keys(mode.start).join(',')}`);
      sizeLabel = null;
      return;
    }

    if (mode.kind === 'resize') {
      const m = mode;
      const ddx = (e.clientX - m.sx) / scale / dims.width;
      const ddy = (e.clientY - m.sy) / scale / dims.height;
      let { x: left, y: top, w, h } = m.rect;
      const right0 = left + w;
      const bottom0 = top + h;
      const centre = e.altKey;
      const v: number[] = [];
      const hz: number[] = [];
      const { xs, ys } = snapOn ? snapLines([m.name]) : { xs: [], ys: [] };
      const snapEdge = (val: number, lines: number[], horiz: boolean) => {
        if (!snapOn) return val;
        const s = bestSnap([val], lines, horiz ? threshold : threshold * (dims.width / dims.height), grid);
        if (s.line !== null) (horiz ? v : hz).push(s.line);
        return val + s.d;
      };
      if (m.handle.includes('e')) {
        const r = snapEdge(right0 + ddx, xs, true);
        w = r - left;
        if (centre) {
          left -= r - right0;
          w = r - left;
        }
      }
      if (m.handle.includes('w')) {
        const l = snapEdge(left + ddx, xs, true);
        w = right0 - l;
        left = l;
        if (centre) w += left - m.rect.x;
      }
      if (m.handle.includes('s')) {
        const b = snapEdge(bottom0 + ddy, ys, false);
        h = b - top;
        if (centre) {
          top -= b - bottom0;
          h = b - top;
        }
      }
      if (m.handle.includes('n')) {
        const t = snapEdge(top + ddy, ys, false);
        h = bottom0 - t;
        top = t;
        if (centre) h += top - m.rect.y;
      }
      const corner = m.handle.length === 2;
      if ((e.shiftKey || m.sizeProp === 'maxSize') && corner) {
        // Keep the proportions: follow whichever side moved most.
        const byW = w / m.aspect;
        if (Math.abs(byW - h) > 0.0001) {
          if (Math.abs(ddx) * dims.width > Math.abs(ddy) * dims.height) {
            const nh = byW;
            if (m.handle.includes('n')) top = bottom0 - nh;
            h = nh;
          } else {
            const nw = h * m.aspect;
            if (m.handle.includes('w')) left = right0 - nw;
            w = nw;
          }
        }
      }
      const min = 0.005;
      w = Math.max(min, w);
      h = Math.max(min, h);
      guides = { v, h: hz };
      const pos = `${fmtNum(r3(left + m.ox * w))} ${fmtNum(r3(top + m.oy * h))}`;
      const size = `${m.zeroW ? 0 : fmtNum(r3(w))} ${m.zeroH ? 0 : fmtNum(r3(h))}`;
      ed.setProps(m.name, { pos, [m.sizeProp]: size }, `resize.${m.name}`);
      sizeLabel = prefs.v.units === 'px' ? `${Math.round(w * dims.width)} × ${Math.round(h * dims.height)} px` : `${(w * 100).toFixed(1)}% × ${(h * 100).toFixed(1)}%`;
    }
  }

  function pointerup(e: PointerEvent) {
    if (!mode) return;
    if (mode.kind === 'pending') {
      if (mode.name) ed.select(mode.name, 'only');
      else ed.selected = null;
    } else if (mode.kind === 'marquee') {
      const box = { x: Math.min(mode.fx, mode.x), y: Math.min(mode.fy, mode.y), w: Math.abs(mode.x - mode.fx), h: Math.abs(mode.y - mode.fy) };
      const hits = Object.entries(ed.rects)
        .filter(([n, r]) => !ed.locked[n] && !(r.w > 0.98 && r.h > 0.98) && r.x < box.x + box.w && r.x + r.w > box.x && r.y < box.y + box.h && r.y + r.h > box.y)
        .map(([n]) => n);
      ed.selection = mode.additive ? [...new Set([...ed.selection, ...hits])] : hits;
    }
    mode = null;
    guides = { v: [], h: [] };
    sizeLabel = null;
    void e;
  }

  function oncontextmenu(e: MouseEvent) {
    e.preventDefault();
    const name = (e.target as HTMLElement).closest('.el[data-name]') ? partAt(e) : null;
    if (name && !ed.isSelected(name)) ed.select(name, 'only');
    menuAt = { x: e.clientX, y: e.clientY };
  }

  const menuItems = $derived<MenuItem[]>(
    ed.selection.length
      ? [
          { label: 'Duplicate', shortcut: 'Ctrl+D', action: () => ed.duplicate() },
          { label: 'Copy', shortcut: 'Ctrl+C', action: () => ed.copy() },
          { label: 'Paste', shortcut: 'Ctrl+V', action: () => ed.paste() },
          { separator: true },
          { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', action: () => ed.arrange('front') },
          { label: 'Bring forward', shortcut: 'Ctrl+]', action: () => ed.arrange('forward') },
          { label: 'Send backward', shortcut: 'Ctrl+[', action: () => ed.arrange('backward') },
          { label: 'Send to back', shortcut: 'Ctrl+Shift+[', action: () => ed.arrange('back') },
          { separator: true },
          { label: ed.selection.length > 1 ? 'Align left' : 'Align to screen left', action: () => ed.align('left') },
          { label: ed.selection.length > 1 ? 'Align centers' : 'Center on screen', action: () => (ed.align('hcenter'), ed.selection.length === 1 && ed.align('vcenter')) },
          { label: ed.selection.length > 1 ? 'Align right' : 'Align to screen right', action: () => ed.align('right') },
          { separator: true },
          { label: 'Lock', action: () => ed.selection.forEach((n) => ed.setLocked(n, true)) },
          { label: 'Hide on this screen', action: () => ed.selection.forEach((n) => ed.setProp(n, 'visible', 'false')) },
          { label: 'Delete', shortcut: 'Del', danger: true, action: () => ed.deleteSelection() },
        ]
      : [
          { label: 'Paste', shortcut: 'Ctrl+V', action: () => ed.paste() },
          { label: 'Select all', shortcut: 'Ctrl+A', action: () => ed.selectAll() },
          { separator: true },
          { label: prefs.v.showGrid ? 'Hide grid' : 'Show grid', action: () => prefs.set('showGrid', !prefs.v.showGrid) },
          { label: prefs.v.showSafeArea ? 'Hide TV safe area' : 'Show TV safe area', action: () => prefs.set('showSafeArea', !prefs.v.showSafeArea) },
        ],
  );

  const sel = $derived(ed.selectedElement);
  const selBoxes = $derived(ed.selection.map((n) => ({ n, r: ed.rects[n] })).filter((x) => x.r));
  const primary = $derived(ed.selection.length === 1 && ed.selected && ed.rects[ed.selected] && !ed.locked[ed.selected] ? ed.rects[ed.selected] : null);
  const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const handlePos = (h: string, r: Box) => ({
    x: h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2,
    y: h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : r.y + r.h / 2,
  });

  // Ruler ticks: every 5% (or 50 px), labelled every 10% (100 px).
  const ticks = (len: number, px: number) => {
    const out: { at: number; label: string | null; major: boolean }[] = [];
    const usePx = prefs.v.units === 'px';
    const step = usePx ? 50 / px : 0.05;
    for (let f = 0, i = 0; f <= 1.0001; f += step, i++) out.push({ at: f * len, major: i % 2 === 0, label: i % 2 === 0 ? (usePx ? String(Math.round(f * px)) : `${Math.round(f * 100)}`) : null });
    return out;
  };
  const gamesHere = $derived(ed.currentGames.length);

  // Sound (#65): the theme's song and scroll sound, preview only. The volume opens above its arrow.
  const sound = usePreviewSound();
  let volOpen = $state(false);
  let volBtn = $state<HTMLButtonElement | null>(null);
  let volAt = $state({ x: 0, y: 0 });
  function toggleVolume() {
    if (!volOpen && volBtn) {
      const r = volBtn.getBoundingClientRect();
      volAt = { x: r.left + r.width / 2, y: window.innerHeight - r.top + 6 };
    }
    volOpen = !volOpen;
  }
  function closeVolume(e: PointerEvent) {
    const t = e.target as HTMLElement | null;
    if (volOpen && !t?.closest('.volpop') && !volBtn?.contains(t)) volOpen = false;
  }

  // Animations play again on every game (game lists) or console (console screen) shown, coming
  // from the side the list moved, as in RetroBat.
  let play = $state({ token: '', dir: 0 });
  let lastPlace = { system: '', game: -1 };
  let lastReplay = 0;
  $effect(() => {
    const system = ed.settings.system.name;
    const game = ed.gameIndex;
    const replay = ed.replay;
    const n = Math.max(1, gamesHere);
    let dir = 0;
    if (replay !== lastReplay) dir = untrack(() => ed.replayDir);
    else if (system !== lastPlace.system) dir = 0;
    else if (game !== lastPlace.game) dir = (game - lastPlace.game + n) % n <= n / 2 ? 1 : -1;
    lastPlace = { system, game };
    lastReplay = replay;
    play = { token: `${system}|${game}|${replay}`, dir };
  });

  // On the console screen, changing console scrolls the carousel over 500 ms (cubic ease-out, as
  // RetroBat's SystemView) and slides or fades the rest of the screen with it.
  const scroll = new Tween(0, { duration: 500, easing: cubicOut });
  let lastConsole: { name: string; index: number } | null = null;
  /** Copies of the previous console's screen while it slides out (RetroBat shows both). */
  let outgoing: { nodes: HTMLElement[]; delta: number } | null = null;
  const sliding = () => ed.view === 'system' && untrack(() => animOn) && ed.transition === 'slide';
  // Runs before the DOM changes, so the screen being left can still be copied.
  $effect.pre(() => {
    const name = ed.settings.system.name;
    if (!stageEl || !lastConsole || lastConsole.name === name || !sliding()) return;
    for (const n of outgoing?.nodes ?? []) n.remove();
    const nodes: HTMLElement[] = [];
    for (const el of stageEl.querySelectorAll<HTMLElement>(':scope > .el:not(.carousel)')) {
      const c = el.cloneNode(true) as HTMLElement;
      c.style.animation = 'none';
      c.classList.add('outgoing');
      c.removeAttribute('data-name');
      nodes.push(c);
    }
    // Added at the end of the stage, outside Svelte's lists; z-index keeps the drawing order.
    stageEl.append(...nodes);
    outgoing = { nodes, delta: 0 };
  });
  // Moves the copies along with the scroll, then drops them.
  $effect(() => {
    const by = scroll.current;
    const o = outgoing;
    if (!o) return;
    if (by === 0) {
      for (const n of o.nodes) n.remove();
      outgoing = null;
      return;
    }
    const off = by - o.delta;
    for (const n of o.nodes) n.style.translate = slideAxis === 'x' ? `${off * dims.width}px 0` : `0 ${off * dims.height}px`;
  });
  $effect(() => {
    const list = carousel.systems;
    const name = ed.settings.system.name;
    const index = list.findIndex((s) => s.name === name);
    const prev = lastConsole;
    lastConsole = { name, index };
    // Re-runs for the same console (its list or logos changed) leave a running slide alone.
    if (prev?.name === name) return;
    const n = list.length;
    let delta = prev && index >= 0 && prev.index >= 0 ? (index - prev.index + n) % n : 0;
    if (delta > n / 2) delta -= n;
    if (!delta || ed.view !== 'system' || !untrack(() => animOn) || ed.transition === 'instant') {
      for (const n of outgoing?.nodes ?? []) n.remove();
      outgoing = null;
      return;
    }
    if (outgoing) outgoing.delta = delta;
    scroll.set(untrack(() => scroll.current) + delta, { duration: 0 });
    scroll.target = 0;
  });
  const slideAxis = $derived<'x' | 'y'>(drawn.find((e) => e.type === 'carousel')?.props.get('type')?.value.trim().startsWith('vertical') ? 'y' : 'x');
  const slide = $derived({ by: ed.view === 'system' ? scroll.current : 0, axis: slideAxis, mode: ed.transition });
</script>

<div class="canvas-area" data-tour="preview">
  {#if ed.contactSheet}
    <ContactSheet />
  {:else}
    <div class="host" role="presentation" bind:this={host} {onwheel} onpointerdown={(e) => e.target === e.currentTarget && (ed.selected = null)}>
      {#if ed.res}
        <div class="board" style:grid-template-columns="{rulers}px {dims.width * scale}px" style:grid-template-rows="{rulers}px {dims.height * scale}px">
          {#if rulers}
            <div class="corner"></div>
            <div class="ruler top">
              {#each ticks(dims.width * scale, dims.width) as t}
                <span class="tick" class:major={t.major} style:left="{t.at}px">{#if t.label !== null}<em>{t.label}</em>{/if}</span>
              {/each}
              {#each selBoxes as b}
                <span class="mark" style:left="{b.r.x * dims.width * scale}px" style:width="{b.r.w * dims.width * scale}px"></span>
              {/each}
            </div>
            <div class="ruler left">
              {#each ticks(dims.height * scale, dims.height) as t}
                <span class="tick" class:major={t.major} style:top="{t.at}px">{#if t.label !== null}<em>{t.label}</em>{/if}</span>
              {/each}
              {#each selBoxes as b}
                <span class="mark" style:top="{b.r.y * dims.height * scale}px" style:height="{b.r.h * dims.height * scale}px"></span>
              {/each}
            </div>
          {/if}
          <div class="stage-wrap" style:width="{dims.width * scale}px" style:height="{dims.height * scale}px">
            <div
              class="stage"
              role="presentation"
              bind:this={stageEl}
              style:width="{dims.width}px"
              style:height="{dims.height}px"
              style:transform="scale({scale})"
              style:background={splash ? cssColor(splash.backgroundColor, '#000') : undefined}
              style:--s={scale}
              onpointerdown={pointerdown}
              onpointermove={pointermove}
              onpointerup={pointerup}
              onpointercancel={pointerup}
              {oncontextmenu}
            >
              {#if splash && bar}
                <!-- RetroBat's progress bar: 60% full, or filling up while animations play. -->
                <div
                  class="splash-bar"
                  style:left="{bar.x * dims.width}px"
                  style:top="{bar.y * dims.height}px"
                  style:width="{bar.w * dims.width}px"
                  style:height="{bar.h * dims.height}px"
                  style:border-radius="{Math.max(bar.w * dims.width, bar.h * dims.height) * bar.round}px"
                  style:z-index={1000 + splash.barIndex}
                  style:background="linear-gradient(to right, {cssColor(bar.color)}, {cssColor(bar.colorEnd)})"
                >
                  <div class:filling={animOn} style:width="60%" style:background="linear-gradient(to right, {cssColor(bar.activeColor)}, {cssColor(bar.activeColorEnd)})"></div>
                </div>
              {/if}
              {#if behindView}
                <!-- Faded, under the overlay and not selectable: only to judge the overlay against (#29). -->
                <div class="behind" aria-hidden="true">
                  {#each behindParts as el (el.name)}
                    <PreviewElement {el} W={dims.width} H={dims.height} {exprEnv} selected={false} ghost={false} {carousel} res={ed.res} env={ed.env} view={behindView} locked animate={false} {play} {slide} />
                  {/each}
                </div>
              {/if}
              {#each drawn as el, i (el.name)}
                <PreviewElement
                  z={splash ? 1000 + i + (i >= splash.barIndex ? 1 : 0) : undefined}
                  {el}
                  W={dims.width}
                  H={dims.height}
                  {exprEnv}
                  selected={false}
                  ghost={!visibleNow(el)}
                  {carousel}
                  res={ed.res}
                  env={ed.env}
                  view={ed.view}
                  locked={!!ed.locked[el.name]}
                  animate={animOn}
                  {play}
                  {slide}
                />
              {/each}
              {#each overlayParts as el (el.name)}
                <div class="esclock-el" title="From the Screen overlay, drawn over every screen. Change it on the Screen overlay screen.">
                  <PreviewElement z={OVERLAY_Z + Math.round(zOf(el) * 10)} {el} W={dims.width} H={dims.height} {exprEnv} selected={false} ghost={false} {carousel} res={ed.res} env={ed.env} view="screen" locked animate={animOn} {play} {slide} />
                </div>
              {/each}
              {#if esClock}
                <div class="esclock-el" title={esClock.themed ? "RetroBat's own clock: move or restyle it on the Screen overlay screen." : "RetroBat's own clock (its “Show clock” setting). This theme doesn't place it, so RetroBat puts it here."}>
                  <PreviewElement z={OVERLAY_Z + Math.round(zOf(esClock.el) * 10)} el={esClock.el} W={dims.width} H={dims.height} {exprEnv} selected={false} ghost={false} {carousel} res={ed.res} env={ed.env} view="screen" locked animate={animOn} {play} {slide} />
                </div>
              {/if}
              {#if menu}
                <div class="menu-mock" style:background={menuLooks?.background} style:color={menuLooks?.text}>
                  <div class="mtitle" style:color={menuLooks?.title}>MAIN MENU</div>
                  {#each ['Games settings', 'UI settings', 'Sound settings', 'Network settings', 'Quit'] as row, i}
                    <div class="mrow" class:on={i === 1} style:color={i === 1 ? menuLooks?.selected : undefined} style:background={i === 1 ? menuLooks?.bar : undefined}>{row}</div>
                  {/each}
                </div>
              {/if}

              {#if saved}
              <!-- Compare (#72): the last save, drawn over the left of the line. View-only. -->
              <div class="saved-side" aria-hidden="true" style:clip-path="inset(0 {(1 - ed.compareAt) * 100}% 0 0)" style:background={saved.splash ? cssColor(saved.splash.backgroundColor, '#000') : '#000'}>
                  {#if saved.splash?.bar}
                    {@const b = saved.splash.bar}
                    <div
                      class="splash-bar"
                      style:left="{b.x * dims.width}px"
                      style:top="{b.y * dims.height}px"
                      style:width="{b.w * dims.width}px"
                      style:height="{b.h * dims.height}px"
                      style:border-radius="{Math.max(b.w * dims.width, b.h * dims.height) * b.round}px"
                      style:z-index={1000 + saved.splash.barIndex}
                      style:background="linear-gradient(to right, {cssColor(b.color)}, {cssColor(b.colorEnd)})"
                    >
                      <div style:width="60%" style:background="linear-gradient(to right, {cssColor(b.activeColor)}, {cssColor(b.activeColorEnd)})"></div>
                    </div>
                  {/if}
                  {#if behindView}
                    <div class="behind">
                      {#each saved.behind as el (el.name)}
                        <PreviewElement {el} W={dims.width} H={dims.height} exprEnv={saved.exprEnv} selected={false} ghost={false} carousel={saved.carousel} res={saved.res} env={ed.env} view={behindView} locked project={saved.project} />
                      {/each}
                    </div>
                  {/if}
                  {#each saved.drawn as el, i (el.name)}
                    <PreviewElement z={saved.splash ? 1000 + i + (i >= saved.splash.barIndex ? 1 : 0) : undefined} {el} W={dims.width} H={dims.height} exprEnv={saved.exprEnv} selected={false} ghost={false} carousel={saved.carousel} res={saved.res} env={ed.env} view={ed.view} locked project={saved.project} />
                  {/each}
                  {#each saved.overlay as el (el.name)}
                    <PreviewElement z={OVERLAY_Z + Math.round(zOf(el) * 10)} {el} W={dims.width} H={dims.height} exprEnv={saved.exprEnv} selected={false} ghost={false} carousel={saved.carousel} res={saved.res} env={ed.env} view="screen" locked project={saved.project} />
                  {/each}
                  {#if saved.clock}
                    <PreviewElement z={OVERLAY_Z + Math.round(zOf(saved.clock.el) * 10)} el={saved.clock.el} W={dims.width} H={dims.height} exprEnv={saved.exprEnv} selected={false} ghost={false} carousel={saved.carousel} res={saved.res} env={ed.env} view="screen" locked project={saved.project} />
                  {/if}
                  {#if menu}
                    <div class="menu-mock" style:background={savedLooks?.background} style:color={savedLooks?.text}>
                      <div class="mtitle" style:color={savedLooks?.title}>MAIN MENU</div>
                      {#each ['Games settings', 'UI settings', 'Sound settings', 'Network settings', 'Quit'] as row, i}
                        <div class="mrow" class:on={i === 1} style:color={i === 1 ? savedLooks?.selected : undefined} style:background={i === 1 ? savedLooks?.bar : undefined}>{row}</div>
                      {/each}
                    </div>
                  {/if}
              </div>
              {/if}
              <!-- Overlays: drawn above the theme, in screen pixels. -->
              <div class="overlay">
                {#if prefs.v.showGrid}
                  <div class="tiles" style:background-size="{prefs.v.gridSize * dims.width}px {prefs.v.gridSize * dims.height}px"></div>
                {/if}
                {#if prefs.v.showSafeArea}
                  <div class="safe action" title="Action safe (5%)"></div>
                  <div class="safe title" title="Title safe (10%)"></div>
                {/if}
                {#each guides.v as g}<div class="guide v" style:left="{g * dims.width}px"></div>{/each}
                {#each guides.h as g}<div class="guide h" style:top="{g * dims.height}px"></div>{/each}
                {#each selBoxes as b (b.n)}
                  <div class="selbox" class:primary={b.n === ed.selected} style:left="{b.r.x * dims.width}px" style:top="{b.r.y * dims.height}px" style:width="{b.r.w * dims.width}px" style:height="{b.r.h * dims.height}px"></div>
                {/each}
                {#if primary}
                  {#each HANDLES as h}
                    {@const p = handlePos(h, primary)}
                    <div class="handle {h}" data-handle={h} style:left="{p.x * dims.width}px" style:top="{p.y * dims.height}px" title="Drag to resize (Shift keeps proportions, Alt resizes from the center)"></div>
                  {/each}
                  {#if sizeLabel}
                    <div class="sizelabel" style:left="{(primary.x + primary.w / 2) * dims.width}px" style:top="{(primary.y + primary.h) * dims.height}px">{sizeLabel}</div>
                  {/if}
                {/if}
                {#if mode?.kind === 'marquee'}
                  <div
                    class="marquee"
                    style:left="{Math.min(mode.fx, mode.x) * dims.width}px"
                    style:top="{Math.min(mode.fy, mode.y) * dims.height}px"
                    style:width="{Math.abs(mode.x - mode.fx) * dims.width}px"
                    style:height="{Math.abs(mode.y - mode.fy) * dims.height}px"
                  ></div>
                {/if}
              </div>
            </div>
            {#if saved}
              <div
                class="compare"
                class:dragging={comparing}
                role="slider"
                tabindex="0"
                aria-label="Compare line: last save on the left, now on the right"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(ed.compareAt * 100)}
                aria-valuetext="{Math.round(ed.compareAt * 100)}% last save"
                aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight"
                title="Drag to compare (or Shift+← →). Esc or C to stop comparing."
                onpointerdown={comparedown}
                onpointermove={comparemove}
                onpointerup={compareup}
                onpointercancel={compareup}
                onkeydown={comparekey}
              >
                <span class="label left" class:gone={ed.compareAt < 0.12}>Last save</span>
                <span class="label right" class:gone={ed.compareAt > 0.88}>Now</span>
                <div class="line" style:left="{ed.compareAt * 100}%"><span class="knob"><ChevronLeftIcon /><ChevronRightIcon /></span></div>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}
  <footer class="status ui-new">
    <div class="pill" role="group" aria-label="Preview console and game">
      <button class="ic" onclick={() => ed.stepSystem(-1)} title="Previous console (Page Up)" aria-label="Previous console"><ChevronLeftIcon /></button>
      <span class="sys" title="The console shown in the preview">{ed.settings.system.fullName}</span>
      <button class="ic" onclick={() => ed.stepSystem(1)} title="Next console (Page Down)" aria-label="Next console"><ChevronRightIcon /></button>
      <span class="div"></span>
      {#if gamesHere}
        <button class="ic" onclick={() => (ed.gameIndex = (ed.gameIndex - 1 + gamesHere) % gamesHere)} title="Previous game" aria-label="Previous game"><ChevronLeftIcon /></button>
        <span class="sys game" title="One of your own scraped games ({(ed.gameIndex % gamesHere) + 1} of {gamesHere})"><Gamepad2Icon />{ed.currentGame?.name}</span>
        <button class="ic" onclick={() => (ed.gameIndex = (ed.gameIndex + 1) % gamesHere)} title="Next game" aria-label="Next game"><ChevronRightIcon /></button>
      {:else}
        <span class="sample" title="This console has no scraped games in RetroBat, so made-up sample details are shown. Scrape it in RetroBat to preview your own games.">Sample game</span>
      {/if}
    </div>
    {#if shapeNow !== null}
      {@const name = shapeName(ed.settings.ratio)}
      <button
        class="pill shape {shapeNow ? 'warn-note' : 'note'}"
        title={shapeNow ? `Fits on 16:9 but not on a ${name} screen. Click to see what, and fix it.` : `Everything that fits on 16:9 fits on a ${name} screen too. Click to check.`}
        onclick={() => ed.checkShape()}
      >
        {#if shapeNow}<TriangleAlertIcon />{shapeNow} {shapeNow === 1 ? "doesn't" : "don't"} fit on {name}{:else}<CheckIcon />Fits on {name}{/if}
      </button>
    {/if}
    {#if emptyOnConsoles.length}
      <button class="pill warn-note" title="These use the current game's pictures or video, but RetroBat's console screen has no game, so they stay empty: {emptyOnConsoles.map((e) => e.name).join(', ')}. Click to select the first one and fix it." onclick={() => (ed.selection = [emptyOnConsoles[0].name])}>
        <TriangleAlertIcon />{emptyOnConsoles.length} will be empty in RetroBat
      </button>
    {/if}
    {#if hiddenHere.length}
      <button class="pill warn-note" title="Hidden here with the eye button in Layers: {hiddenHere.join(', ')}. The theme isn't changed, so RetroBat still shows them. Click to show them here again." onclick={() => { for (const n of hiddenHere) ed.hidden[n] = false; }}>
        <TriangleAlertIcon />{hiddenHere.length} hidden here only, RetroBat still shows {hiddenHere.length === 1 ? 'it' : 'them'}
      </button>
    {/if}
    {#if ed.view === 'screen' && ed.screenFile === 'theme.xml' && !splash}
      <button
        class="pill note"
        title="RetroBat draws the Screen overlay over every screen. This shows one faded behind it, in the preview only, so you can judge the overlay. Click to change what's behind."
        onclick={() => (behind = BEHIND[(BEHIND.findIndex((b) => b.id === behind) + 1) % BEHIND.length].id)}
      >
        <Layers2Icon />{BEHIND.find((b) => b.id === behind)!.label}
      </button>
    {/if}
        {#if splash?.ignored.length}
      <span class="pill warn-note" title="On a loading screen RetroBat only draws its background, label and progress bar, plus elements marked extra=&quot;true&quot;. Not drawn: {splash.ignored.join(', ')}">
        <TriangleAlertIcon />{splash.ignored.length} RetroBat won't draw here
      </span>
    {/if}
    {#if sound.retrobatSilent}
      <button class="pill warn-note" title="RetroBat's menu music setting is off. Click to turn it on, so RetroBat plays the theme's song." onclick={() => ed.enableRetrobatMusic()}>
        <TriangleAlertIcon />Music is off in RetroBat, so it won't play there
      </button>
    {/if}
    <span class="spacer"></span>
    <div class="pill tools" data-tour="canvas-tools" role="group" aria-label="Canvas options">
      <button class="ic wide" class:on={animOn} disabled={ed.compare} onclick={() => (ed.playAnimations = !ed.playAnimations)} title={ed.compare ? 'Animations are paused while comparing.' : ed.playAnimations ? 'Animations are playing. Click (or press P) to stop them.' : 'Animations are stopped. Click (or press P) to play them.'} aria-pressed={animOn}>{#if animOn}<PauseIcon />{:else}<PlayIcon />{/if}<span>{ed.compare ? 'Animations paused' : ed.playAnimations ? 'Animations on' : 'Animations off'}</span></button>
      <button class="ic" disabled={ed.compare} onclick={() => ed.replayAnimations()} title="Play the animations again, as when you move to a game in RetroBat (R, or ↓ ↑ to change game)" aria-label="Replay animations"><RotateCcwIcon /></button>
      <button class="ic wide" class:on={ed.soundOn} onclick={() => (ed.soundOn = !ed.soundOn)} title={sound.tip} aria-pressed={ed.soundOn}>{#if ed.soundOn}<Volume2Icon />{:else}<VolumeXIcon />{/if}<span>{ed.soundOn ? 'Sound on' : 'Sound off'}</span></button>
      <button class="ic narrow" bind:this={volBtn} class:on={volOpen} onclick={toggleVolume} title="Volume: {Math.round(prefs.v.soundVolume * 100)}%" aria-label="Volume" aria-expanded={volOpen}><ChevronUpIcon /></button>
      <button class="ic" class:on={prefs.v.boostMotion} onclick={() => prefs.set('boostMotion', !prefs.v.boostMotion)} title="Show small movements bigger, to check them. Preview only: RetroBat plays them as they are." aria-pressed={prefs.v.boostMotion} aria-label="Show small movements bigger"><MoveIcon /></button>
      <button class="ic" class:on={prefs.v.snap} onclick={() => prefs.set('snap', !prefs.v.snap)} title="Snap to guides (hold Alt to switch off while dragging)" aria-label="Snap to guides" aria-pressed={prefs.v.snap}><MagnetIcon /></button>
      <button class="ic" class:on={prefs.v.showGrid} onclick={() => prefs.set('showGrid', !prefs.v.showGrid)} title="Grid (Ctrl+')" aria-label="Grid" aria-pressed={prefs.v.showGrid}><Grid3x3Icon /></button>
      <button class="ic" class:on={prefs.v.showSafeArea} onclick={() => prefs.set('showSafeArea', !prefs.v.showSafeArea)} title="TV safe area" aria-label="TV safe area" aria-pressed={prefs.v.showSafeArea}><TvIcon /></button>
      <button class="ic" class:on={prefs.v.showRulers} onclick={() => prefs.set('showRulers', !prefs.v.showRulers)} title="Rulers" aria-label="Rulers" aria-pressed={prefs.v.showRulers}><RulerIcon /></button>
      <button class="ic" class:on={ed.contactSheet} onclick={() => (ed.contactSheet = !ed.contactSheet)} title="Show six consoles at once" aria-label="Show six consoles at once" aria-pressed={ed.contactSheet}><LayoutDashboardIcon /></button>
      <button
        bind:this={compareBtn}
        class="ic wide"
        class:on={ed.compare}
        onclick={() => ed.setCompare(!ed.compare)}
        disabled={!ed.compare && !ed.canCompare}
        title={ed.compare ? 'Stop comparing (C or Esc)' : ed.canCompare ? 'Compare with your last save (C)' : 'Nothing has changed since you last saved'}
        aria-pressed={ed.compare}><SquareSplitHorizontalIcon /><span>Compare</span></button
      >
      <span class="div"></span>
      <button class="ic" onclick={() => zoomBy(-1)} title="Zoom out (Ctrl+−)" aria-label="Zoom out"><ZoomOutIcon /></button>
      <button class="pct" onclick={() => (ed.zoom = ed.zoom === 'fit' ? 1 : 'fit')} title={ed.zoom === 'fit' ? 'Fitted to the window; click for actual size (Ctrl+1)' : 'Click to fit to the window (Ctrl+0)'}>{Math.round(scale * 100)}%</button>
      <button class="ic" onclick={() => zoomBy(1)} title="Zoom in (Ctrl++)" aria-label="Zoom in"><ZoomInIcon /></button>
      <button class="ic" class:on={ed.zoom === 'fit'} onclick={() => (ed.zoom = 'fit')} title="Fit to window (Ctrl+0)" aria-label="Fit to window" aria-current={ed.zoom === 'fit' ? 'true' : undefined}><MaximizeIcon /></button>
    </div>
  </footer>
</div>

<!-- A button held down anywhere (a slider, a color picker) counts as a drag for the AI app too. -->
<svelte:window
  onpointerdown={closeVolume}
  onpointerdowncapture={() => (ed.pointerDown = true)}
  onpointerupcapture={() => (ed.pointerDown = false)}
  onpointercancelcapture={() => (ed.pointerDown = false)}
  onpointermovecapture={(e) => !e.buttons && (ed.pointerDown = false)}
  onblur={() => (ed.pointerDown = false)}
/>

{#if volOpen}
  <!-- svelte-ignore a11y_no_static_element_interactions (only catches Escape from the slider inside) -->
  <div class="volpop" data-own-keys style:left="{volAt.x}px" style:bottom="{volAt.y}px" onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), (volOpen = false), volBtn?.focus())}>
    <label for="preview-volume">Volume</label>
    <input id="preview-volume" type="range" min="0" max="100" step="5" value={Math.round(prefs.v.soundVolume * 100)} oninput={(e) => prefs.set('soundVolume', Number(e.currentTarget.value) / 100)} />
    <span class="volpct">{Math.round(prefs.v.soundVolume * 100)}%</span>
  </div>
{/if}

{#if menuAt}
  <ContextMenu x={menuAt.x} y={menuAt.y} items={menuItems} onclose={() => (menuAt = null)} />
{/if}

<style>
  .esclock-el {
    display: contents;
    pointer-events: none;
  }
  .canvas-area {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  .host {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: auto;
    background: var(--canvas);
    /* The space the floating panels leave free (set by EditorView). */
    padding: 20px var(--inset-r, 20px) var(--inset-b, 20px) var(--inset-l, 20px);
    transition: padding var(--dur-slow) var(--ease-out);
  }
  .board {
    margin: auto;
    display: grid;
    flex: none;
  }
  .corner {
    background: var(--frame);
  }
  .ruler {
    position: relative;
    background: var(--frame);
    overflow: hidden;
    font-size: 9px;
    color: var(--text-faint);
  }
  .ruler.top {
    border-bottom: 1px solid var(--line);
  }
  .ruler.left {
    border-right: 1px solid var(--line);
  }
  .tick {
    position: absolute;
    background: #555;
  }
  .top .tick {
    bottom: 0;
    width: 1px;
    height: 5px;
  }
  .top .tick.major {
    height: 9px;
  }
  .left .tick {
    right: 0;
    height: 1px;
    width: 5px;
  }
  .left .tick.major {
    width: 9px;
  }
  .tick em {
    position: absolute;
    font-style: normal;
  }
  .top .tick em {
    left: 3px;
    top: -9px;
  }
  .left .tick em {
    top: 2px;
    left: -12px;
    writing-mode: vertical-rl;
    transform: rotate(180deg);
  }
  .mark {
    position: absolute;
    background: var(--brand-soft);
  }
  .top .mark {
    top: 0;
    bottom: 0;
  }
  .left .mark {
    left: 0;
    right: 0;
  }
  .stage-wrap {
    position: relative;
    box-shadow: var(--elev-3);
  }
  .saved-side {
    position: absolute;
    inset: 0;
    z-index: 8999999;
    overflow: hidden;
    pointer-events: none;
  }
  .compare {
    position: absolute;
    inset: 0;
    z-index: 2;
    cursor: ew-resize;
    touch-action: none;
    outline: none;
  }
  .compare:focus-visible .knob {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
  .compare .line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
  }
  .compare .knob {
    position: absolute;
    top: 50%;
    left: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    margin: -17px 0 0 -17px;
    border-radius: 999px;
    background: #fff;
    color: #111;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
    transition: transform var(--dur-fast, 120ms) var(--ease-out, ease-out);
  }
  .compare.dragging .knob {
    transform: scale(1.08);
  }
  .compare .knob :global(svg) {
    width: 13px;
    height: 13px;
    margin: 0 -2px;
  }
  .compare .label {
    position: absolute;
    top: 10px;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.62);
    color: #fff;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
    pointer-events: none;
    transition: opacity var(--dur-fast, 120ms);
  }
  .compare .label.left {
    left: 10px;
  }
  .compare .label.right {
    right: 10px;
  }
  .compare .label.gone {
    opacity: 0;
  }
  .stage :global(.outgoing) {
    pointer-events: none;
  }
  .stage {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    overflow: hidden;
    background: #000;
    user-select: none;
    touch-action: none;
  }
  .warn-note {
    gap: 6px;
    padding: 0 10px;
    color: var(--warn);
    font-size: 12px;
  }
  .note {
    gap: 6px;
    padding: 0 10px;
    font-size: 12px;
  }
  .note :global(svg) {
    width: 14px;
    height: 14px;
  }
  /* Short: it keeps its size, and its icon, when the bar is narrow (#71). */
  .pill.shape,
  .note :global(svg),
  .warn-note :global(svg) {
    flex: none;
  }
  .pill.shape {
    gap: 6px;
    padding: 0 10px;
  }
  .behind {
    position: absolute;
    inset: 0;
    z-index: 0;
    opacity: 0.35;
    pointer-events: none;
  }
  .warn-note :global(svg) {
    width: 14px;
    height: 14px;
  }
  .splash-bar {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
  }
  .splash-bar > div {
    height: 100%;
  }
  .splash-bar > div.filling {
    animation: splash-fill 2.6s var(--ease-in-out) infinite;
  }
  @keyframes splash-fill {
    0% {
      width: 0;
    }
    80%,
    100% {
      width: 100%;
    }
  }
  .overlay {
    position: absolute;
    inset: 0;
    z-index: 9000000;
    pointer-events: none;
  }
  .tiles {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, rgba(255, 255, 255, 0.09) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(255, 255, 255, 0.09) 1px, transparent 1px);
  }
  .safe {
    position: absolute;
    border: calc(1.5px / var(--s, 1)) dashed rgba(255, 210, 80, 0.7);
  }
  .safe.action {
    inset: 5%;
  }
  .safe.title {
    inset: 10%;
    border-color: rgba(255, 140, 80, 0.6);
  }
  .guide {
    position: absolute;
    background: #ff3fa4;
  }
  .guide.v {
    top: 0;
    bottom: 0;
    width: calc(1px / var(--s, 1));
  }
  .guide.h {
    left: 0;
    right: 0;
    height: calc(1px / var(--s, 1));
  }
  .selbox {
    position: absolute;
    outline: calc(1px / var(--s, 1)) solid var(--brand);
  }
  .selbox.primary {
    outline-width: calc(2px / var(--s, 1));
  }
  .handle {
    position: absolute;
    width: calc(9px / var(--s, 1));
    height: calc(9px / var(--s, 1));
    background: #fff;
    border: calc(1.5px / var(--s, 1)) solid var(--brand);
    border-radius: calc(2px / var(--s, 1));
    transform: translate(-50%, -50%);
    pointer-events: auto;
  }
  .handle.nw,
  .handle.se {
    cursor: nwse-resize;
  }
  .handle.ne,
  .handle.sw {
    cursor: nesw-resize;
  }
  .handle.n,
  .handle.s {
    cursor: ns-resize;
  }
  .handle.e,
  .handle.w {
    cursor: ew-resize;
  }
  .sizelabel {
    position: absolute;
    transform: translate(-50%, calc(10px / var(--s, 1)));
    background: var(--brand-strong);
    color: #fff;
    font: 600 calc(11px / var(--s, 1)) 'Segoe UI', sans-serif;
    padding: calc(2px / var(--s, 1)) calc(6px / var(--s, 1));
    border-radius: calc(4px / var(--s, 1));
    white-space: nowrap;
  }
  .marquee {
    position: absolute;
    border: calc(1px / var(--s, 1)) dashed var(--brand);
    background: var(--brand-soft);
  }
  /* Floating controls along the bottom of the work area, between the side panels. */
  .status {
    container: status / inline-size;
    position: absolute;
    left: var(--inset-l, 12px);
    right: var(--inset-r, 12px);
    bottom: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    transition:
      left var(--dur-slow) var(--ease-out),
      right var(--dur-slow) var(--ease-out);
  }
  .pill {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 1px;
    height: 34px;
    padding: 0 3px;
    min-width: 0;
    border-radius: 12px;
    background: color-mix(in oklch, var(--card) 92%, transparent);
    color: var(--card-foreground);
    box-shadow: var(--highlight), var(--elev-2);
    outline: 1px solid color-mix(in oklch, var(--foreground) 8%, transparent);
    backdrop-filter: blur(16px);
  }
  .pill .ic,
  .pill .pct {
    flex: none;
    display: grid;
    place-items: center;
    height: 28px;
    min-width: 28px;
    padding: 0 6px;
    border-radius: 8px;
    color: var(--muted-foreground);
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  /* Inside the pills (which clip), the keyboard focus outline sits just inside the button. */
  .pill .ic:focus-visible,
  .pill .pct:focus-visible {
    outline-offset: -2px;
  }
  .pill .ic :global(svg) {
    width: 15px;
    height: 15px;
  }
  .pill .ic:hover,
  .pill .pct:hover {
    background: var(--muted);
    color: var(--foreground);
  }
  .pill .ic.on {
    background: color-mix(in oklch, var(--primary) 14%, transparent);
    color: var(--primary);
  }
  .pill .ic.wide {
    display: inline-flex;
    gap: 5px;
    padding: 0 9px 0 7px;
    font-size: 11.5px;
    font-weight: 500;
    white-space: nowrap;
  }
  /* The canvas buttons keep their size; the console and game names give way first, then the
     "Animations on" label, and in a very narrow window the buttons scroll. */
  .pill.tools {
    flex: 0 1 auto;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .pill:not(.tools) {
    flex: 0 1 auto;
    overflow: hidden;
  }
  .pill .sys {
    min-width: 0;
  }
  @container status (max-width: 760px) {
    .pill .ic.wide span {
      display: none;
    }
    .pill .ic.wide {
      padding: 0 6px;
    }
  }
  .pill .ic.narrow {
    min-width: 18px;
    padding: 0 3px;
    margin-left: -3px;
  }
  .pill .ic.narrow :global(svg) {
    width: 12px;
    height: 12px;
  }
  .volpop {
    position: fixed;
    z-index: 50;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--popover, var(--background));
    color: var(--foreground);
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.25);
    font-size: 11.5px;
  }
  .volpop label {
    font-weight: 500;
  }
  .volpop input {
    width: 120px;
    accent-color: var(--primary);
  }
  .volpct {
    width: 32px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--muted-foreground);
  }
  .pill .div {
    flex: none;
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--border);
  }
  .pill .sample {
    padding: 0 8px;
    color: var(--muted-foreground);
  }
  .pill .pct {
    width: 48px;
    font-variant-numeric: tabular-nums;
    color: var(--foreground);
  }
  .sys {
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 4px;
  }
  .sys.game {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 240px;
    color: var(--muted-foreground);
  }
  .sys.game :global(svg) {
    flex: none;
    width: 14px;
    height: 14px;
  }
  .spacer {
    flex: 1;
  }
  .menu-mock {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 760px;
    background: rgba(32, 34, 40, 0.94);
    border-radius: 14px;
    padding: 18px 0;
    color: #eee;
    font: 30px 'Segoe UI', sans-serif;
    z-index: 999999;
    pointer-events: none;
  }
  .mtitle {
    text-align: center;
    font-weight: 700;
    padding-bottom: 14px;
  }
  .mrow {
    padding: 12px 36px;
  }
  .mrow.on {
    background: rgba(91, 157, 255, 0.4);
  }
</style>
