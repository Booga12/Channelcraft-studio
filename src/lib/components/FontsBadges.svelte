<script lang="ts">
  // Fonts and badges (#76, #77) in Presets: a font pair for every screen of a design theme, and
  // game badges (icons for favorite, players and rating). Each choice is one undo step.
  import { ed } from '$lib/editor.svelte';
  import { catalogFont } from '$lib/theme/fonts';
  import { BADGE_STYLES, FONT_PAIRS, badgeFiles, type BadgeStyle } from '$lib/theme/designExtras';
  import Icon from './Icon.svelte';

  const extras = $derived.by(() => {
    void ed.rev;
    return ed.designExtras();
  });
  let busy = $state(false);
  async function run(fn: () => Promise<unknown>) {
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  // The pairs' fonts, loaded from the free font catalog to draw the samples.
  const loaded = $state<Record<string, string>>({});
  let offline = $state(false);
  // Fonts asked for already (not reactive, so a font arriving doesn't start the others again).
  const started = new Set<string>();
  $effect(() => {
    for (const id of new Set(FONT_PAIRS.flatMap((p) => [p.heading, p.body]))) {
      const f = catalogFont(id);
      if (!f || started.has(id)) continue;
      started.add(id);
      const fam = `ccs-pair-${id}`;
      new FontFace(fam, `url("${f.url}")`)
        .load()
        .then((face) => {
          document.fonts.add(face);
          loaded[id] = fam;
        })
        .catch(() => (offline = true));
    }
  });
  const fam = (id: string) => (loaded[id] ? `'${loaded[id]}', sans-serif` : undefined);
  const name = (id: string) => catalogFont(id)?.label ?? id;

  // The badge pictures are white (the theme tints them): shown here as masks in the text colour.
  const masks = Object.fromEntries(
    BADGE_STYLES.map((b) => {
      const files = badgeFiles(b.id);
      const url = (svg: string) => `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
      return [b.id, { heart: url(files['badge-heart.svg']), players: url(files['badge-players.svg']), star: url(files['badge-star.svg']) }];
    }),
  ) as Record<BadgeStyle, { heart: string; players: string; star: string }>;
</script>

<section data-fonts-badges>
  <h4>Fonts and badges</h4>
  <p class="lbl">Fonts</p>
  <div class="pairs" role="radiogroup" aria-label="Font pair">
    <button class="pair" class:on={!extras.fonts} role="radio" aria-checked={!extras.fonts} disabled={busy} onclick={() => run(() => ed.setFontPair(null))} title="The fonts the design comes with">
      <span class="pname own">{#if !extras.fonts}<Icon name="check" size={11} />{/if}Design's own</span>
      <span class="sample">Space Rescue · 1989 · 2 players</span>
      <span class="fnames">The design's fonts</span>
    </button>
    {#each FONT_PAIRS as p (p.id)}
      {@const on = extras.fonts === p.id}
      <button class="pair" class:on role="radio" aria-checked={on} disabled={busy} onclick={() => run(() => ed.setFontPair(p.id))} title="Headings in {name(p.heading)}, text in {name(p.body)}">
        <span class="pname" style:font-family={fam(p.heading)}>{#if on}<Icon name="check" size={11} />{/if}{p.label}</span>
        <span class="sample" style:font-family={fam(p.body)}>Space Rescue · 1989 · 2 players</span>
        <span class="fnames">{name(p.heading)} + {name(p.body)}</span>
      </button>
    {/each}
  </div>
  {#if offline}<p class="dim note">Font samples need an internet connection.</p>{/if}

  <p class="lbl">Game badges</p>
  <div class="badges" role="radiogroup" aria-label="Game badges">
    <button class="badge" class:on={!extras.badges} role="radio" aria-checked={!extras.badges} disabled={busy} onclick={() => run(() => ed.setBadges(null))} title="As now: ★ stars, “Players” and “★ Favorite” as text">
      <span class="icons txt">★ 2P</span><span class="bname">Text (as now)</span>
    </button>
    {#each BADGE_STYLES as b (b.id)}
      {@const on = extras.badges === b.id}
      <button class="badge" class:on role="radio" aria-checked={on} disabled={busy} onclick={() => run(() => ed.setBadges(b.id))} title="{b.label} icons for favorite, players and rating, in the theme's colors">
        <span class="icons">
          <i style:mask-image={masks[b.id].heart} style:-webkit-mask-image={masks[b.id].heart}></i>
          <i style:mask-image={masks[b.id].players} style:-webkit-mask-image={masks[b.id].players}></i>
          <i style:mask-image={masks[b.id].star} style:-webkit-mask-image={masks[b.id].star}></i>
        </span>
        <span class="bname">{b.label}</span>
      </button>
    {/each}
  </div>
  <p class="faint note">Badges show for the selected game: a heart on favorites, the player count and the rating. RetroBat's list rows stay text.</p>
</section>

<style>
  section {
    margin: 14px 0;
  }
  h4 {
    margin: 6px 0 6px;
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-faint);
  }
  .lbl {
    margin: 4px 0 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-dim);
  }
  .note {
    margin: 4px 0 8px;
    font-size: 11px;
  }
  .pairs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 8px;
  }
  .pair,
  .badge {
    display: grid;
    min-width: 0;
    text-align: left;
    padding: 5px 7px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
  }
  .pair:hover:not(:disabled),
  .badge:hover:not(:disabled) {
    border-color: var(--brand);
  }
  .pair.on,
  .badge.on {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }
  .pname {
    display: flex;
    align-items: center;
    gap: 3px;
    font-size: 14px;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pname.own {
    font-weight: 700;
  }
  .on .pname {
    color: var(--brand);
  }
  .sample {
    font-size: 11px;
    color: var(--text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fnames {
    margin-top: 2px;
    font-size: 9.5px;
    color: var(--text-faint);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .badges {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 5px;
  }
  .badge {
    justify-items: center;
    text-align: center;
    padding: 5px 3px 4px;
  }
  .icons {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 16px;
    color: var(--text);
  }
  .on .icons {
    color: var(--brand);
  }
  .icons i {
    display: block;
    width: 13px;
    height: 13px;
    background: currentColor;
    mask-size: contain;
    mask-repeat: no-repeat;
    mask-position: center;
    -webkit-mask-size: contain;
    -webkit-mask-repeat: no-repeat;
  }
  .icons.txt {
    font-size: 11px;
    color: var(--text-dim);
  }
  .bname {
    margin-top: 2px;
    font-size: 10.5px;
    font-weight: 600;
    white-space: nowrap;
  }
</style>
