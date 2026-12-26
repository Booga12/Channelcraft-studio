<script lang="ts">
  import type { ThemeProject } from '$lib/theme/project';
  import { ed } from '$lib/editor.svelte';
  import { prefs } from '$lib/prefs.svelte';
  import { fileUrl } from '$lib/api';
  import { renderText, type ExprEnv } from '$lib/theme/expr';
  import { resolveAsset, resolveAssetWithFallbacks, type ResolvedElement } from '$lib/theme/resolver';
  import { cssColor, parsePair } from '$lib/theme/schema';
  import { MOCK_GAME, MOCK_GAMES, type SystemInfo } from '$lib/theme/systems';
  import { gameArt } from '$lib/theme/games';
  import { clipPath } from '$lib/theme/clip';
  import { carouselSlots, logoPixels, nameSize, slotTransform } from '$lib/theme/carouselPlaces';
  import { gridCounts } from '$lib/theme/systemLayouts';
  import type { Resolution } from '$lib/theme/resolver';
  import { currentGameIndex, listRows, listWindow, type Environment } from '$lib/theme/context';
  import { animationCss, screenOf } from '$lib/theme/animations';
  import { shaderOf, shadowCss, SHADOW_TYPES } from '$lib/theme/shadow';
  import { glowCss as textGlowCss, textFxOf } from '$lib/theme/simpleProps';
  import { frameOf, FRAME_TYPES, roundPx, shaderPx } from '$lib/theme/frame';

  function relativeDate(iso: string): string {
    const d = new Date(`${iso.slice(0, 4)}-${iso.slice(4, 6)}-${iso.slice(6, 8)}T00:00:00`);
    const days = Math.round((Date.now() - d.getTime()) / 86_400_000);
    if (!Number.isFinite(days)) return 'unknown';
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days} days ago`;
    if (days < 365) return `${Math.round(days / 30)} months ago`;
    return `${Math.round(days / 365)} years ago`;
  }
  import { alphaOf, boxOf, familyFor, fontState, formatDate, imageSize, isWhite, measureText, opaque, stillState, stretchedSvg, svgState, videoStill } from '$lib/preview.svelte';
  import { zOf } from '$lib/render';
  import { isDataBound, usesGameData } from '$lib/theme/library';
  import { elementLabel } from '$lib/friendly';

  let {
    el,
    W,
    H,
    exprEnv,
    selected,
    ghost,
    carousel,
    res,
    env,
    view,
    locked = false,
    animate = false,
    play,
    slide = { by: 0, axis: 'x', mode: 'slide' },
    z,
    project: projectProp,
    still = false,
    onScreen,
  }: {
    el: ResolvedElement;
    W: number;
    H: number;
    exprEnv: ExprEnv;
    selected: boolean;
    ghost: boolean;
    carousel: { logo: ResolvedElement | null; logoText: ResolvedElement | null; systems: SystemInfo[]; logoFor: (sys: SystemInfo) => string | null };
    res: Resolution;
    env: Environment;
    view: string;
    locked?: boolean;
    /** Play the element's storyboard animation as a CSS approximation. */
    animate?: boolean;
    /** Which game or console is shown and which way the list last moved, so motion replays. */
    play?: { token: string; dir: number };
    /**
     * The console screen between two consoles: `by` slots still to scroll (0 when settled).
     * The carousel scrolls by it; everything else slides a screen per slot, or fades.
     */
    slide?: { by: number; axis: 'x' | 'y'; mode: string };
    /** Stacking position when the screen has a fixed drawing order (loading screens). */
    z?: number;
    /** The theme the pictures come from (the last save's, on Compare's left side, #72). */
    project?: ThemeProject | null;
    /** Show a video's first frame instead of playing it (a picture for the AI, #86). */
    still?: boolean;
    /** The screen this is drawn on, when it isn't the one being edited (`view` is 'screen' for overlay parts). */
    onScreen?: string;
  } = $props();
  const project = $derived(projectProp ?? ed.project);

  /** Where RetroBat's own artwork elements get their pictures from in the game's data. */
  const NATIVE_MEDIA: Record<string, string[]> = {
    md_image: ['image', 'thumbnail', 'boxart'],
    md_thumbnail: ['thumbnail', 'boxart', 'image'],
    md_marquee: ['marquee', 'wheel'],
    md_video: ['image', 'thumbnail'],
    md_fanart: ['fanart', 'image'],
    md_boxart: ['boxart', 'thumbnail'],
    md_wheel: ['wheel', 'marquee'],
    md_cartridge: ['cartridge'],
    md_titleshot: ['titleshot', 'image'],
    md_mix: ['mix', 'image'],
  };

  const game = $derived(env.game ?? MOCK_GAME);

  const val = (k: string) => el.props.get(k)?.value;
  const num = (k: string, d: number) => {
    const n = parseFloat(val(k) ?? '');
    return Number.isFinite(n) ? n : d;
  };
  const asset = (k: string) => (project ? resolveAssetWithFallbacks(el, k, res, project, env) : null);
  /** A path written as a data expression, e.g. firstfile({game:boxart}, {game:image}). */
  const exprAsset = (k: string): string | null => {
    // Each <path> in the winning definition is a fallback, tried in order, as RetroBat does.
    const h = el.history.get(k) ?? [];
    const last = h[h.length - 1];
    const values = last ? h.filter((d) => d.node.parent === last.node.parent).map((d) => d.value) : [val(k)];
    for (const v of values) {
      if (!v || !/[{(]/.test(v)) continue;
      const r = renderText(v, exprEnv).trim();
      if (r && !r.includes('{') && /^[A-Za-z]:[\\/]|^\\\\/.test(r)) return r;
    }
    return null;
  };
  const nativeMedia = (): string | null => {
    const keys = NATIVE_MEDIA[el.name];
    if (!keys || !env.game) return null;
    for (const k of keys) if (env.game.media[k]) return env.game.media[k];
    return null;
  };

  /** Game data on the console screen, where RetroBat has no game: it draws nothing there. */
  const emptyInRetrobat = $derived((onScreen ?? ed.view) === 'system' && (el.type === 'image' || el.type === 'video') && usesGameData(val('path')));

  const box = $derived(boxOf(el, W, H));
  let natural = $state<{ w: number; h: number } | null>(null);

  function onImgLoad(e: Event) {
    const img = e.currentTarget as HTMLImageElement;
    natural = { w: img.naturalWidth, h: img.naturalHeight };
  }

  const imgPath = $derived(el.type === 'image' || el.type === 'video' ? (asset('path') ?? exprAsset('path') ?? nativeMedia() ?? asset('default')) : null);
  /** A real game video to play in video elements. */
  // Only RetroBat's own game video plays without a path; any other video needs one, as in RetroBat.
  const videoPath = $derived.by(() => {
    if (el.type !== 'video') return null;
    // A video file in the theme (e.g. a featured game's copied video) plays as it is.
    const own = asset('path');
    if (own && /\.(mp4|webm|mkv|avi)$/i.test(own)) return own;
    if (!env.game) return null;
    return exprAsset('path') ?? (el.name === 'md_video' ? env.game.media.video : null) ?? null;
  });
  /** With `still`: the video's first frame, or the picture shown before it plays. */
  const stillUrl = $derived.by(() => {
    if (!still || !videoPath) return null;
    stillState.loaded;
    return videoStill(fileUrl(videoPath)) ?? (imgPath && imgPath !== videoPath ? fileUrl(imgPath) : null);
  });
  $effect(() => {
    imgPath;
    natural = null;
  });

  /** With both sides of `size` set, RetroBat stretches the picture (SVGs too) to fill it exactly. */
  const stretch = $derived.by(() => {
    const sz = parsePair(val('size'));
    return !!sz && sz[0] > 0 && sz[1] > 0;
  });
  function displayUrl(p: string): string {
    const u = fileUrl(p);
    if (!stretch || !/\.svg$/i.test(p)) return u;
    svgState.loaded;
    return stretchedSvg(u) ?? u;
  }

  const imgSize = $derived(el.type === 'image' || el.type === 'video' ? imageSize(el, W, H, natural) : null);

  /** The size the wrapper takes: explicit size, fitted image size, or content. */
  const outer = $derived.by(() => {
    if (imgSize) return imgSize;
    return { w: box.w, h: box.h };
  });

  const font = $derived.by(() => {
    fontState.loaded;
    const p = asset('fontPath');
    return familyFor(p);
  });
  const fontPx = $derived(num('fontSize', 0.045) * H);
  const align = $derived((val('alignment') ?? 'left').trim());
  const upper = $derived(val('forceUppercase')?.trim().toLowerCase() === 'true' || val('forceUppercase')?.trim() === '1');

  const LABELS: Record<string, string> = {
    md_lbl_rating: 'Rating:',
    md_lbl_releasedate: 'Released:',
    md_lbl_developer: 'Developer:',
    md_lbl_publisher: 'Publisher:',
    md_lbl_genre: 'Genre:',
    md_lbl_players: 'Players:',
    md_lbl_lastplayed: 'Last played:',
    md_lbl_playcount: 'Times played:',
  };

  function textContent(): string {
    const t = el.props.get('text');
    if (t) return renderText(t.value, exprEnv);
    const g = game;
    switch (el.name) {
      case 'logoText':
        return env.settings.system.fullName;
      case 'systemInfo':
        return env.gameNames ? `${env.gameNames.length} games available` : '128 games available';
      case 'md_description':
        return g.description;
      case 'md_developer':
        return g.developer;
      case 'md_publisher':
        return g.publisher;
      case 'md_genre':
        return g.genre;
      case 'md_players':
        return g.players;
      case 'md_playcount':
        return g.playcount;
      case 'md_name':
        return g.name;
    }
    if (LABELS[el.name]) return LABELS[el.name];
    if (el.type === 'datetime') {
      if (el.name === 'md_lastplayed') return !g.lastplayed ? 'never' : val('displayRelative') === 'false' ? formatDate(g.lastplayed, val('format')) : relativeDate(g.lastplayed);
      return g.releasedate ? formatDate(g.releasedate, val('format')) : 'unknown';
    }
    // RetroBat ignores a theme's clock format: its ClockMode12 setting decides.
    // On the Screen overlay a <text name="clock"> is RetroBat's own clock: it writes the time there (#58).
    if (el.type === 'clock' || (view === 'screen' && el.name === 'clock' && el.type === 'text')) return formatDate('20261019T201500', ed.root?.es?.clock12 ? '%I:%M %p' : '%H:%M');
    return el.name;
  }

  /**
   * RetroBat's text glow as a CSS text-shadow, drawn its way: a sharp copy of the text at every
   * pixel offset up to glowSize, moved by glowOffset (no blur).
   */
  const glowCss = $derived.by(() => {
    const glow = val('glowColor');
    if (!glow) return '';
    const fx = textFxOf(glow, val('glowSize'), val('glowOffset'));
    return textGlowCss(fx, cssColor(glow), H / 1080);
  });

  /** RetroBat's mirror reflection under a picture: `reflexion` is its strength at the top and at the bottom. */
  function reflectCss(v: string | undefined): string | undefined {
    const [a, b] = (v ?? '').trim().split(/\s+/).map(Number);
    if (!Number.isFinite(a) || (!a && !b)) return undefined;
    return `below 0 linear-gradient(to bottom, rgba(0,0,0,${Number.isFinite(b) ? b : 0}), rgba(0,0,0,${a}))`;
  }

  const textStyle = $derived.by(() => {
    const parts = [
      `font-family:${font}`,
      `font-size:${fontPx}px`,
      `color:${cssColor(val('color') ?? val('textColor'), '#fff')}`,
      `line-height:${num('lineSpacing', 1.5)}`,
      `text-align:${align}`,
      `justify-content:${align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start'}`,
      `align-items:${val('verticalAlignment') === 'top' ? 'flex-start' : val('verticalAlignment') === 'bottom' ? 'flex-end' : 'center'}`,
    ];
    if (upper) parts.push('text-transform:uppercase');
    const bg = val('backgroundColor');
    if (bg) parts.push(`background:${cssColor(bg)}`);
    if (glowCss) parts.push(`text-shadow:${glowCss}`);
    return parts.join(';');
  });

  const shadowFilter = $derived.by(() => {
    const shader = SHADOW_TYPES.has(el.type) ? shaderOf(el) : null;
    return shader?.shadow ? shadowCss(shader.offset, H) : '';
  });

  const wrapStyle = $derived.by(() => {
    const base = `translate(${-box.ox * 100}%, ${-box.oy * 100}%) rotate(${box.rotation}deg)`;
    const s = [`left:${box.x}px`, `top:${box.y}px`, `z-index:${z ?? Math.round(zOf(el) * 10) + 1000}`, `transform:${base}`, `transform-origin:${box.rox * 100}% ${box.roy * 100}%`];
    const anim = animate ? animationCss(el, W, H, base, { screen: screenOf(view), token: play?.token, dir: play?.dir, boost: prefs.v.boostMotion ? 3 : 1 }) : null;
    if (anim) s.push(`animation:${anim}`, `--ccs-w:${W}px`, `--ccs-h:${H}px`);
    if (outer.w !== null) s.push(`width:${outer.w}px`);
    if (outer.h !== null) s.push(`height:${outer.h}px`);
    const op = num('opacity', 1);
    s.push(`opacity:${ghost ? 0.3 : op}`, `--ox:${box.ox * 100}%`, `--oy:${box.oy * 100}%`);
    return s.join(';');
  });

  // Rounded corners (roundCorners), or RetroBat's border shader: rounded border and a shadow.
  const framing = $derived.by(() => {
    if (!FRAME_TYPES.has(el.type)) return { radius: '', shadow: '' };
    const w = outer.w ?? box.w ?? 0;
    const h = outer.h ?? box.h ?? 0;
    const f = frameOf(el)?.frame;
    const colour = (v: string) => {
      const m = v.match(/^\$\{([^}]+)\}$/);
      return cssColor(m ? res.vars.get(m[1])?.value : v, 'transparent');
    };
    if (!f) {
      const rr = roundPx(num('roundCorners', 0), w, h, H);
      return { radius: rr ? `${rr}px` : '', shadow: '' };
    }
    const b = shaderPx(f.border, h, H);
    const sh = shaderPx(f.shadow, h, H);
    const shadow = [b ? `0 0 0 ${b}px ${colour(f.borderColor)}` : '', sh ? `0 0 ${sh}px ${sh * 0.3}px ${colour(f.shadowColor)}` : ''].filter(Boolean).join(', ');
    return { radius: `${shaderPx(f.corners, h, H)}px`, shadow };
  });

  const tint = $derived(val('color'));
  const tintEnd = $derived(val('colorEnd'));

  // ---- textlist ----
  // The highlighted row shows the game whose details are on screen.
  const listCount = $derived(el.type === 'textlist' ? Math.max(1, Math.floor((box.h ?? H * 0.5) / (fontPx * num('lineSpacing', 1.5)))) : 0);
  const textRows = $derived(el.type === 'textlist' ? listWindow(env.gameNames ?? MOCK_GAMES, currentGameIndex(env), listCount) : { rows: [], sel: -1 });
  const rows = $derived(textRows.rows);
  const selRow = $derived(textRows.sel);

  const clipCss = $derived(clipPath(el, box, W, H));

  // ---- carousel ----

  /** CSS for the edge logos line up on (a slot's origin). */
  const EDGE: Record<number, string> = { 0: 'start', 0.5: 'center', 1: 'end' };

  // Laid out the way RetroBat's carousel does it (see carouselPlaces.ts): logos spaced across the
  // carousel (horizontal / vertical), or all on one spot and turned around a far-away point (wheels).
  const carouselItems = $derived.by(() => {
    if (el.type !== 'carousel' && el.type !== 'gamecarousel') return [];
    const ofGames = el.type === 'gamecarousel';
    const list = carousel.systems;
    const realGames = env.games ?? [];
    const gameNames = env.gameNames ?? MOCK_GAMES;
    const count = ofGames ? realGames.length || gameNames.length : list.length;
    const cur = ofGames ? currentGameIndex(env) : Math.max(0, list.findIndex((s) => s.name === env.settings.system.name));
    const source = val('imageSource') ?? 'marquee';
    const entry = (i: number) => {
      const j = ((i % Math.max(1, count)) + count) % Math.max(1, count);
      if (!ofGames) return { name: (list[j] ?? env.settings.system).fullName, logo: list.length ? logoFor(list[j]) : logoFor(env.settings.system) };
      return realGames.length ? { name: realGames[j].name, logo: gameArt(realGames[j], source) } : { name: gameNames[j], logo: null };
    };
    const type = (val('type') ?? 'horizontal').trim();
    const logo = logoPixels(parsePair(val('logoSize')), ofGames ? [box.w, box.h] : null, W, H);
    const align = (val('logoAlignment') ?? 'center').trim();
    // Like logoSize, a share of the screen for consoles and of the row's own box for covers.
    const at = parsePair(val('logoPos'));
    // While scrolling, logos sit `shift` slots away from their resting place.
    const slots = carouselSlots({
      type,
      w: box.w ?? W,
      h: box.h ?? H * 0.2325,
      logoW: logo[0],
      logoH: logo[1],
      scale: num('logoScale', 1.2),
      count: num('maxLogoCount', 3),
      entries: ofGames ? (realGames.length || gameNames.length) : list.length,
      align,
      pos: at && [at[0] * (ofGames ? (box.w ?? W) : W), at[1] * (ofGames ? (box.h ?? H) : H)],
      rotation: num('logoRotation', 7.5),
      rotationOrigin: parsePair(val('logoRotationOrigin')) ?? (type === 'horizontal_wheel' ? [0.5, -5] : [-5, 0.5]),
      minOpacity: num('minLogoOpacity', 0.5),
      shift: slide.by,
    });
    return slots.map((s) => ({ ...s, ...entry(cur + s.k), transform: slotTransform(s), at: `${s.origin[0] * 100}% ${s.origin[1] * 100}%`, place: `${EDGE[s.origin[1]]} ${EDGE[s.origin[0]]}`, lines: EDGE[s.origin[0]] }));
  });

  /**
   * The size in pixels of a name that stands in for a missing logo or picture: the size the theme
   * sets, as RetroBat writes it, or smaller when the whole name wouldn't fit its space.
   */
  function standInPx(name: string, w: number, h: number, set: number, line: number, file: string | null = null): number {
    void fontState.loaded;
    // An average letter until the theme's font has loaded, and for the app's own.
    const width = (t: string) => (file ? (measureText(t, { file, px: 100 }) ?? t.length * 55) / 100 : t.length * 0.55);
    return nameSize(w / H, h / H, width, set, name, line) * H;
  }

  const logoFor = (sys: SystemInfo) => carousel.logoFor(sys);

  /** The carousel's own background: RetroBat's default is a translucent white band. */
  const carouselBg = $derived.by(() => {
    if (el.type !== 'carousel') return 'transparent';
    const c = val('color') ?? 'FFFFFFD8';
    const end = val('colorEnd');
    return end ? `linear-gradient(${val('gradientType') === 'horizontal' ? 'to right' : 'to bottom'}, ${cssColor(c)}, ${cssColor(end)})` : cssColor(c, 'transparent');
  });

  // ---- rating ----
  /** Share of the five stars that are filled: RetroBat ratings go from 0 to 1. */
  const stars = $derived(Math.max(0, Math.min(1, Number(game.rating) || 0)));

  // ---- imagegrid ----
  const grid = $derived.by(() => {
    if (el.type !== 'imagegrid') return null;
    // A 0 in autoLayout is worked out from the grid's shape and cellProportion, as RetroBat does.
    const [cols, rowsN] = gridCounts(val('autoLayout'), box.w ?? W, box.h ?? H, val('cellProportion'));
    const els = res.views.get(view)?.elements;
    const tile = els?.get('default');
    const sel = els?.get('selected');
    const margin = parsePair(val('margin')) ?? [0.01, 0.02];
    const zoom = parseFloat(val('autoLayoutSelectedZoom') ?? '1') || 1;
    // Room kept free inside the grid (left, top, right, bottom): shares of the screen, or pixels.
    const pad = (val('padding') ?? '').trim().split(/\s+/).map(Number);
    const room = pad.length === 4 && pad.every(Number.isFinite) ? (pad.every((v) => Math.abs(v) < 1) ? [pad[0] * W, pad[1] * H, pad[2] * W, pad[3] * H] : pad) : [0, 0, 0, 0];
    // With centerSelection the selected tile sits in the middle; otherwise it's the first one.
    const selIndex = val('centerSelection') === 'true' ? Math.floor((cols * rowsN) / 2) : 0;
    const radius = (t: typeof tile) => (parsePair(t?.props.get('backgroundCornerSize')?.value)?.[0] ?? 12) * 0.9;
    const logoAlpha = (name: string, d: number) => {
      const c = els?.get(name)?.props.get('color')?.value;
      return c && c.length === 8 ? parseInt(c.slice(6), 16) / 255 : d;
    };
    // The tile's own picture (a nine-patch, tinted with backgroundColor), as RetroBat draws it.
    const art = (t: typeof tile) => {
      if (!t || !project) return null;
      const path = resolveAssetWithFallbacks(t, 'backgroundImage', res, project, env);
      if (!path) return null;
      const c = parsePair(t.props.get('backgroundCornerSize')?.value) ?? [16, 16];
      const np = `url("${fileUrl(path)}") ${c[1]} ${c[0]} fill / ${c[1]}px ${c[0]}px stretch`;
      const colour = t.props.get('backgroundCenterColor')?.value ?? t.props.get('backgroundColor')?.value;
      return { np, c, colour };
    };
    return {
      cols,
      rows: rowsN,
      tile,
      sel,
      art: art(tile),
      selArt: art(sel) ?? art(tile),
      gapX: margin[0] * W,
      gapY: margin[1] * H,
      zoom,
      room,
      selIndex,
      radius: radius(tile),
      selRadius: radius(sel),
      logoAlpha: logoAlpha('gridtile.image', 1),
      selLogoAlpha: logoAlpha('gridtile.image:selected', 1),
    };
  });

  const ninepatch = $derived(el.type === 'ninepatch' ? asset('path') : null);
  const corner = $derived(parsePair(val('cornerSize')) ?? [16, 16]);

  const helpColor = $derived(cssColor(val('textColor'), '#bbb'));
  const helpIcon = $derived(cssColor(val('iconColor'), '#bbb'));
</script>

<div
  class="el {el.type}"
  class:selected
  class:ghost
  class:locked
  data-name={el.name}
  style={wrapStyle}
  style:clip-path={clipCss}
  style:translate={slide.by && slide.mode === 'slide' && el.type !== 'carousel' ? (slide.axis === 'x' ? `${slide.by * W}px 0` : `0 ${slide.by * H}px`) : undefined}
  style:filter={slide.by && slide.mode === 'fade' && el.type !== 'carousel' ? `${shadowFilter} brightness(${Math.max(0, 1 - Math.abs(slide.by) * 2)})` : shadowFilter || undefined}
>
  {#if el.type === 'image'}
    {#if imgPath}
      {@const url = displayUrl(imgPath)}
      {@const flip = [val('flipX') === 'true', val('flipY') === 'true']}
      {@const flipCss = `scale(${flip[0] ? -1 : 1}, ${flip[1] ? -1 : 1})`}
      {#if val('tile') === 'true'}
        <div class="fill" style:transform={flipCss} style="background-image:url(&quot;{url}&quot;);background-repeat:repeat"></div>
      {:else}
        <img
          src={url}
          alt=""
          draggable="false"
          style:width={outer.w !== null ? `${outer.w}px` : undefined}
          style:height={outer.h !== null ? `${outer.h}px` : undefined}
          style:opacity={alphaOf(tint)}
          style:border-radius={framing.radius || undefined}
          style:box-shadow={framing.shadow || undefined}
          style:transform={flipCss}
          style:-webkit-box-reflect={reflectCss(val('reflexion'))}
          onload={onImgLoad}
          onerror={(e) => {
            // An online picture that doesn't exist (libretro-thumbnails has no art for this game): show nothing, as RetroBat would.
            if (/^https?:/.test(url)) (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
          }}
        />
      {/if}
      {#if !isWhite(tint) || (tintEnd && !isWhite(tintEnd))}
        <!-- Flipped with the picture, except a gradient: RetroBat leaves its direction alone. -->
        <div
          class="tint"
          style:transform={flipCss}
          style="mask-image:url(&quot;{url}&quot;);-webkit-mask-image:url(&quot;{url}&quot;);mask-size:{val('tile') === 'true' ? 'auto' : '100% 100%'};-webkit-mask-size:{val('tile') === 'true' ? 'auto' : '100% 100%'};background:{tintEnd ? `linear-gradient(${val('gradientType') === 'horizontal' ? (flip[0] ? 'to left' : 'to right') : flip[1] ? 'to top' : 'to bottom'}, ${opaque(tint)}, ${opaque(tintEnd)})` : opaque(tint)};opacity:{alphaOf(tint)}"
        ></div>
      {/if}
    {:else if emptyInRetrobat}
      <div class="placeholder empty" style:min-width="{outer.w ?? 120}px" style:min-height="{outer.h ?? 60}px" title="This uses the current game's picture, but the console screen has no game, so RetroBat shows nothing here. Select it to switch to a random game's picture.">
        <span>{elementLabel(el.name)} · empty in RetroBat</span>
      </div>
    {:else}
      {@const data = isDataBound(el.props.get('path')?.value) || el.name.startsWith('md_')}
      <div class="placeholder" class:data style:min-width="{outer.w ?? 120}px" style:min-height="{outer.h ?? 60}px">
        <span>{elementLabel(el.name)}{data ? ' · RetroBat data' : ''}</span>
      </div>
    {/if}
  {:else if el.type === 'text' || el.type === 'datetime' || el.type === 'clock'}
    <div class="text" class:wrap={box.w !== null} style={textStyle}>
      {#if box.w !== null && box.h !== null && box.h > 0}
        <!-- RetroBat cuts text that doesn't fit its box with "..." after the last full line. -->
        <span class="clamp" style:-webkit-line-clamp={Math.max(1, Math.floor(box.h / (fontPx * num('lineSpacing', 1.5)) + 0.05))}>{textContent()}</span>
      {:else}
        {textContent()}
      {/if}
    </div>
  {:else if el.type === 'textlist'}
    <div class="list" style="font-family:{font};font-size:{fontPx}px;text-align:{align};{upper ? 'text-transform:uppercase' : ''}{glowCss ? `;text-shadow:${glowCss}` : ''}">
      {#each rows as r, i}
        <div
          class="li"
          style:justify-content={align === 'center' ? 'safe center' : align === 'right' ? 'safe flex-end' : undefined}
          style:height="{fontPx * num('lineSpacing', 1.5)}px"
          style:padding="0 {num('horizontalMargin', 0) * W}px"
          style:color={i === selRow ? cssColor(val('selectedColor'), '#fff') : i === 5 ? cssColor(val('secondaryColor'), '#ccc') : cssColor(val('primaryColor'), '#ddd')}
          style:background={i === selRow ? cssColor(val('selectorColor'), 'rgba(255,255,255,0.15)') : 'transparent'}
        >
          {r}
        </div>
      {/each}
    </div>
  {:else if el.type === 'carousel' || el.type === 'gamecarousel'}
    {@const lt = carousel.logoText}
    {@const ltFile = lt && project ? resolveAsset(lt.props.get('fontPath'), res, project, env) : null}
    {@const ltCaps = ['true', '1'].includes((lt?.props.get('forceUppercase')?.value ?? '').trim().toLowerCase())}
    {@const ltLine = parseFloat(lt?.props.get('lineSpacing')?.value ?? '') || 1.5}
    <div class="carousel" style:background={carouselBg}>
      {#each carouselItems as it}
        <div class="logo" style="left:{it.x}px;top:{it.y}px;width:{it.w}px;height:{it.h}px;transform:{it.transform};transform-origin:{it.at};place-items:{it.place};opacity:{it.opacity};z-index:{it.z}">
          {#if it.logo}
            <img src={fileUrl(it.logo)} alt="" draggable="false" onload={(e) => { const i = e.currentTarget as HTMLImageElement; if (i.naturalHeight) i.style.setProperty('--shape', String(i.naturalWidth / i.naturalHeight)); }} style:-webkit-box-reflect={reflectCss(carousel.logo?.props.get('reflexion')?.value)} />
          {:else}
            <!-- Never wider than the carousel, which would cut it off. -->
            {@const nameW = Math.min(it.w, box.w ?? W)}
            <span
              style="max-width:{nameW}px;font-family:{familyFor(ltFile)};font-size:{standInPx(ltCaps ? it.name.toUpperCase() : it.name, nameW, it.h, parseFloat(lt?.props.get('fontSize')?.value ?? '') || 0.07, ltLine, ltFile)}px;line-height:{ltLine};text-align:{it.lines};color:{cssColor(lt?.props.get('color')?.value, '#fff')};{ltCaps ? 'text-transform:uppercase' : ''}"
              >{it.name}</span
            >
          {/if}
        </div>
      {/each}
    </div>
  {:else if el.type === 'rating'}
    <!-- A star picture tinted like RetroBat does: a white picture takes the colour (drawn as the
         picture's shape filled with it); untinted pictures show as they are. -->
    {#snippet starPic(path: string, size: number, color: string | undefined)}
      {@const url = fileUrl(path)}
      {#if color && !isWhite(color)}
        <span class="starpic" style="width:{size}px;height:{size}px;mask-image:url(&quot;{url}&quot;);-webkit-mask-image:url(&quot;{url}&quot;);background:{opaque(color)};opacity:{alphaOf(color)}"></span>
      {:else}
        <img src={url} alt="" style:height="{size}px" draggable="false" />
      {/if}
    {/snippet}
    {@const h = box.h ?? 0.06 * H}
    {@const filled = asset('filledPath')}
    {@const unfilled = asset('unfilledPath')}
    <!-- Like RetroBat: unfilled stars underneath, filled stars on top cut at the rating (3.5 stars shows half a star). -->
    <div class="rating" style:height="{h}px">
      <div class="stars">
        {#each [0, 1, 2, 3, 4] as _}
          {#if filled && unfilled}
            {@render starPic(unfilled, h, val('unfilledColor') ?? val('color'))}
          {:else}
            <span style:font-size="{h}px" style:color={cssColor(val('unfilledColor') ?? val('color'), '#ffd34d')} style:opacity={val('unfilledColor') ? 1 : 0.3}>★</span>
          {/if}
        {/each}
      </div>
      <div class="stars on" style:width="{stars * 100}%">
        {#each [0, 1, 2, 3, 4] as _}
          {#if filled && unfilled}
            {@render starPic(filled, h, val('color'))}
          {:else}
            <span style:font-size="{h}px" style:color={cssColor(val('color'), '#ffd34d')}>★</span>
          {/if}
        {/each}
      </div>
    </div>
  {:else if el.type === 'video'}
    <div class="video" style:width="{outer.w ?? 0.3 * W}px" style:height="{outer.h ?? 0.3 * H}px" style:border-radius={framing.radius || undefined} style:box-shadow={framing.shadow || undefined} style:overflow={framing.radius ? 'hidden' : undefined}>
      {#if still && videoPath && /\.(mp4|webm)$/i.test(videoPath)}
        {#if stillUrl}<img src={stillUrl} alt="" draggable="false" />{/if}
      {:else if videoPath && /\.(mp4|webm)$/i.test(videoPath)}
        {#key videoPath}
          <!-- svelte-ignore a11y_media_has_caption -->
          <!-- crossorigin: the app's file source allows it, and without it a frame can't go in preview.png (#46). -->
          <video src={fileUrl(videoPath)} crossorigin="anonymous" autoplay muted loop playsinline poster={imgPath ? fileUrl(imgPath) : undefined}></video>
        {/key}
      {:else if imgPath && /\.(png|jpe?g|svg|gif|webp)$/i.test(imgPath)}
        <img src={fileUrl(imgPath)} alt="" draggable="false" onload={onImgLoad} />
      {:else if emptyInRetrobat}
        <div class="placeholder empty" title="This plays the current game's video, but the console screen has no game, so RetroBat shows nothing here. Select it to switch to a random game's video."><span>▶ {elementLabel(el.name)} · empty in RetroBat</span></div>
      {:else}
        <span>▶ video</span>
      {/if}
    </div>
  {:else if el.type === 'ninepatch'}
    {#if ninepatch}
      {@const np = `url("${fileUrl(ninepatch)}") ${corner[1]} ${corner[0]} fill / ${corner[1]}px ${corner[0]}px stretch`}
      <div class="fill" style="border-style:solid;border-width:{corner[1]}px {corner[0]}px;border-image:{np};opacity:{alphaOf(val('color'))}"></div>
      {#if !isWhite(val('color'))}
        <!-- Tint: multiply the colour over the nine-patch, masked to its shape (Chromium supports mask-box-image). -->
        <div class="fill tint" style="background:{opaque(val('color'))};-webkit-mask-box-image:{np};opacity:{alphaOf(val('color'))}"></div>
      {/if}
    {:else}
      <div class="placeholder fill"><span>{el.name}</span></div>
    {/if}
  {:else if el.type === 'helpsystem'}
    <div class="help" style="font-family:{font};font-size:{num('fontSize', 0.025) * H}px;color:{helpColor}">
      {#each [['A', 'Launch'], ['B', 'Back'], ['X', 'Favorite'], ['Y', 'Search']] as [btn, label]}
        <span class="hb"><span class="btn" style:border-color={helpIcon} style:color={helpIcon}>{btn}</span>{label}</span>
      {/each}
    </div>
  {:else if el.type === 'imagegrid' && grid}
    {@const systemGrid = view === 'system'}
    {@const list = carousel.systems}
    {@const cur = Math.max(0, list.findIndex((s) => s.name === env.settings.system.name))}
    <!-- A console without a logo: its name in the design's text color, as big as fits its tile. -->
    {@const tileW = ((box.w ?? W) - grid.room[0] - grid.room[2] - grid.gapX * (grid.cols - 1)) / grid.cols}
    {@const tileH = ((box.h ?? H) - grid.room[1] - grid.room[3] - grid.gapY * (grid.rows - 1)) / grid.rows}
    {@const nameColor = systemGrid ? res.vars.get('designText')?.value : undefined}
    {@const nameStyle = (name: string) => (systemGrid ? `font-size:${standInPx(name, tileW * 0.8, tileH * 0.7, 0.035, 1.3)}px;line-height:1.3;max-width:84%${nameColor ? `;color:${cssColor(nameColor, '#fff')}` : ''}` : undefined)}
    {@const curGame = currentGameIndex(env)}
    {@const gridNames = listRows(env.gameNames ?? MOCK_GAMES, curGame, grid.cols * grid.rows, grid.selIndex)}
    <div
      class="tiles"
      style:padding="{[1, 2, 3, 0].map((i) => `${Math.max(0, grid.room[i])}px`).join(' ')}"
      style:grid-template-columns="repeat({grid.cols}, minmax(0, 1fr))"
      style:grid-template-rows="repeat({grid.rows}, minmax(0, 1fr))"
      style:column-gap="{grid.gapX}px"
      style:row-gap="{grid.gapY}px"
    >
      {#each Array(grid.cols * grid.rows) as _, i}
        {@const on = i === grid.selIndex}
        {@const sys = list[(cur + i - grid.selIndex + list.length * 10) % Math.max(1, list.length)]}
        {@const g = !systemGrid && env.games?.length ? env.games[(curGame + i - grid.selIndex + env.games.length * 10) % env.games.length] : null}
        {@const logo = systemGrid && sys ? logoFor(sys) : g ? gameArt(g, val('imageSource') ?? 'thumbnail') : null}
        {@const art = on ? grid.selArt : grid.art}
        <div
          class="tile"
          class:on
          style:background={art ? 'transparent' : cssColor((on ? grid.sel : grid.tile)?.props.get('backgroundColor')?.value, on ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)')}
          style:border-radius={art ? '0' : `${on ? grid.selRadius : grid.radius}px`}
          style:transform={on && grid.zoom !== 1 ? `scale(${grid.zoom})` : undefined}
          style:z-index={on ? 2 : 1}
        >
          {#if art}
            <div class="fill" style="border-style:solid;border-width:{art.c[1]}px {art.c[0]}px;border-image:{art.np};opacity:{alphaOf(art.colour)}"></div>
            {#if !isWhite(art.colour)}<div class="fill tint" style="background:{opaque(art.colour)};-webkit-mask-box-image:{art.np};opacity:{alphaOf(art.colour)}"></div>{/if}
          {/if}
          {#if logo}
            <!-- A logo that can't be loaded shows the console's name, as RetroBat does without a logo. -->
            <img src={fileUrl(logo)} alt="" draggable="false" style:opacity={on ? grid.selLogoAlpha : grid.logoAlpha} style:-webkit-box-reflect={reflectCss((on ? grid.sel : grid.tile)?.props.get('reflexion')?.value ?? grid.tile?.props.get('reflexion')?.value)} onerror={(e) => ((e.currentTarget as HTMLImageElement).dataset.failed = '1')} />
            <span class="fallback" style={nameStyle(sys?.fullName ?? '')}>{systemGrid ? (sys?.fullName ?? '') : (g?.name ?? '')}</span>
          {:else}
            <span style={nameStyle(sys?.fullName ?? '')}>{systemGrid ? (sys?.fullName ?? '') : (g?.name ?? gridNames[i])}</span>
          {/if}
        </div>
      {/each}
    </div>
  {:else if el.type === 'screenshader'}
    <!-- RetroBat's screen shaders, matched as closely as CSS can. -->
    {@const sh = (val('path') ?? '').toLowerCase()}
    <div
      class="fill fx"
      class:crt={sh.includes('crt')}
      class:scan={sh.includes('scanlines')}
      style:backdrop-filter={sh.includes('grayscale') ? 'grayscale(1)' : sh.includes('negative') ? 'invert(1)' : sh.includes('blur') ? `blur(${num('blur', 8)}px)` : sh.includes('pixelate') ? 'blur(1.5px) contrast(1.2)' : undefined}
    ></div>
  {:else}
    <div class="placeholder" style:min-width="{box.w ?? 80}px" style:min-height="{box.h ?? 40}px"><span>{el.type} {el.name}</span></div>
  {/if}
</div>

<style>
  .fx {
    pointer-events: none;
  }
  .fx.scan,
  .fx.crt {
    background: repeating-linear-gradient(to bottom, rgba(0, 0, 0, 0.28) 0 2px, transparent 2px 4px);
  }
  .fx.crt {
    box-shadow: inset 0 0 160px 40px rgba(0, 0, 0, 0.75);
    border-radius: 3% / 5%;
    backdrop-filter: saturate(1.25) contrast(1.08);
  }
  .el {
    position: absolute;
    display: block;
    cursor: pointer;
  }
  .el.selected {
    outline: calc(2px / var(--s, 1)) solid var(--brand);
    outline-offset: calc(1px / var(--s, 1));
    cursor: move;
  }
  .el.selected::after {
    content: '';
    position: absolute;
    width: calc(8px / var(--s, 1));
    height: calc(8px / var(--s, 1));
    border-radius: 50%;
    background: var(--brand);
    left: var(--ox, 0);
    top: var(--oy, 0);
    transform: translate(-50%, -50%);
  }
  .el img {
    display: block;
    pointer-events: none;
    user-select: none;
  }
  .fill,
  .tint {
    position: absolute;
    inset: 0;
  }
  .starpic {
    display: block;
    flex: none;
    mask-size: contain;
    mask-repeat: no-repeat;
    mask-position: center;
    -webkit-mask-size: contain;
    -webkit-mask-repeat: no-repeat;
    -webkit-mask-position: center;
  }
  .tint {
    mix-blend-mode: multiply;
    mask-repeat: no-repeat;
    pointer-events: none;
  }
  .placeholder {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.06) 0 14px, rgba(255, 255, 255, 0.1) 14px 28px);
    border: 2px dashed rgba(255, 255, 255, 0.25);
    color: rgba(255, 255, 255, 0.6);
    font: 600 22px 'Segoe UI', sans-serif;
  }
  /* Names of empty placeholders only show for the selected element, to keep the canvas clean. */
  .placeholder span {
    visibility: hidden;
  }
  .el.selected .placeholder span,
  .el:hover .placeholder span,
  .placeholder.data span {
    visibility: visible;
  }
  /* Nothing will show here in RetroBat: a red frame that says so. */
  .placeholder.empty {
    background: rgba(230, 70, 70, 0.08);
    border: 2px dashed rgba(230, 90, 90, 0.6);
    color: rgba(255, 200, 200, 0.85);
    font-size: 16px;
    text-align: center;
  }
  .placeholder.empty span {
    visibility: visible;
  }
  /* Artwork RetroBat fills in per game: a blue frame with its name. */
  .placeholder.data {
    background: rgba(55, 142, 240, 0.08);
    border: 2px dashed rgba(55, 142, 240, 0.45);
    color: rgba(191, 224, 255, 0.8);
    font-size: 18px;
  }
  .text {
    display: flex;
    white-space: nowrap;
    overflow: hidden;
    width: 100%;
    height: 100%;
  }
  .text.wrap {
    white-space: normal;
    overflow-wrap: break-word;
  }
  .clamp {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    overflow: hidden;
    max-width: 100%;
  }
  .list {
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .li {
    display: flex;
    align-items: center;
    white-space: nowrap;
    overflow: hidden;
  }
  .carousel {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .logo {
    position: absolute;
    display: grid;
    /* One cell as big as the box, and a size its picture can be measured against. */
    grid-template: 100% / 100%;
    container-type: size;
    place-items: center;
    transform-origin: 50% 50%;
  }
  /* As big as fits the box, however small or tall the file is, as RetroBat does. */
  .logo img {
    width: min(100cqw, 100cqh * var(--shape));
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .logo span {
    text-align: center;
    font-weight: 700;
  }
  .rating {
    position: relative;
    display: inline-flex;
    line-height: 1;
  }
  .stars {
    display: flex;
    align-items: center;
    gap: 2px;
    white-space: nowrap;
  }
  .stars.on {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    overflow: hidden;
  }
  .video {
    background: #000;
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.5);
    font: 600 26px 'Segoe UI', sans-serif;
    overflow: hidden;
  }
  .video img,
  .video video {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  /* Locked layers can't be picked on the canvas; clicks go to what's underneath. */
  .el.locked {
    pointer-events: none;
  }
  .help {
    display: flex;
    gap: 1.4em;
    white-space: nowrap;
    align-items: center;
  }
  .hb {
    display: flex;
    gap: 0.4em;
    align-items: center;
  }
  .btn {
    display: inline-grid;
    place-items: center;
    width: 1.4em;
    height: 1.4em;
    border-radius: 50%;
    border: 0.12em solid;
    font-size: 0.8em;
    font-weight: 700;
  }
  .tiles {
    display: grid;
    width: 100%;
    height: 100%;
    gap: 12px;
  }
  .tile {
    border-radius: 10px;
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.75);
    font: 600 18px 'Segoe UI', sans-serif;
    text-align: center;
    padding: 6px;
    min-height: 0;
    overflow: hidden;
  }
  .tile {
    position: relative;
  }
  .tile img,
  .tile span {
    position: relative;
  }
  .tile :global(img[data-failed]) {
    display: none;
  }
  .tile :global(img:not([data-failed]) + .fallback) {
    display: none;
  }
  .tile img {
    width: 82%;
    height: 70%;
    object-fit: contain;
  }
</style>
