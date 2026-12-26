<script lang="ts">
  // Console backgrounds (#80), under Console logos in Presets: a faint full-screen picture for each
  // console, drawn by the app from its name, in the theme's heading font and accent. Your own
  // background pictures always win.
  import { ed } from '$lib/editor.svelte';
  import { fileUrl } from '$lib/api';
  import { join } from '$lib/path';
  import { appliedDesign } from '$lib/theme/presets';
  import { BG_H, BG_STYLES, BG_W, drawBackground, type BgStyle } from '$lib/theme/bgMaker';

  let all = $state(false);
  const rows = $derived(ed.bgRows(all));
  const missing = $derived(rows.filter((r) => !r.own && !r.made));
  const covered = $derived(rows.length > 0 && ed.ownBackgrounds(rows.map((r) => r.system.theme || r.system.name)) === 'all');
  const madeCount = $derived(ed.madeBgs()?.themes.size ?? 0);
  const madeText = $derived(madeCount ? `${madeCount} background${madeCount === 1 ? ' was' : 's were'} made by ChannelCraft.` : '');
  let style = $state<BgStyle>(ed.madeBgs()?.style ?? ed.defaultBgStyle());
  let busy = $state(false);
  async function run(fn: () => Promise<unknown>) {
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  // The samples: the console in the preview, in each style, over the design's own background.
  // Drawn stronger than on the screen, where these small pictures would hardly show.
  let family = $state<string | null>(null);
  let fontFailed = $state(false);
  $effect(() => {
    void ed.designExtras().fonts;
    void ed.rev;
    ed.logoFont().then(
      (f) => {
        family = f;
        fontFailed = !f;
      },
      () => (fontFailed = true),
    );
  });
  const name = $derived(ed.settings.system.fullName || ed.settings.system.name || 'Space Console');
  const look = $derived.by(() => {
    void ed.rev;
    const p = ed.project;
    const c = ed.designColours();
    const d = p ? appliedDesign(p, 'system') : null;
    return { bg: `#${(c?.bg ?? '101114').slice(0, 6)}`, accent: `#${(c?.accent ?? 'FFFFFF').slice(0, 6)}`, picture: p && d ? fileUrl(join(p.dir, `_inc/ccs/${d.id}/background.png`)) : null };
  });
  function sample(canvas: HTMLCanvasElement, arg: { style: BgStyle; name: string; family: string | null; accent: string }) {
    const draw = (a: typeof arg) => {
      const c = canvas.getContext('2d');
      if (!c || !a.family) return;
      // The same drawing at a third of the size, so its thin lines stay smooth.
      c.save();
      c.scale(canvas.width / BG_W, canvas.height / BG_H);
      drawBackground(c, a.name, a.style, a.family);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = a.accent;
      c.fillRect(0, 0, BG_W, BG_H);
      c.restore();
    };
    draw(arg);
    return { update: draw };
  }
</script>

<section data-console-backgrounds>
  <h4>Console backgrounds</h4>
  {#if covered}
    <p class="note">Your own background picture shows on every console, so there is nothing to make.</p>
  {:else if missing.length}
    <p class="note">{missing.length} of your consoles {missing.length === 1 ? 'has' : 'have'} no background of {missing.length === 1 ? 'its' : 'their'} own. {madeText}</p>
  {:else if rows.length}
    <p class="note">{madeText || 'Every console has a background of its own.'}</p>
  {:else}
    <p class="note faint">No consoles with games found.</p>
  {/if}
  <div class="styles" role="radiogroup" aria-label="Background style">
    {#each BG_STYLES as s (s.id)}
      <button class="style" class:on={style === s.id} role="radio" aria-checked={style === s.id} onclick={() => (style = s.id)} title={s.help}>
        <span class="pic" style:background-color={look.bg} style:background-image={look.picture ? `url("${look.picture}")` : null}>
          <canvas width={BG_W / 3} height={BG_H / 3} use:sample={{ style: s.id, name, family, accent: look.accent }} aria-hidden="true"></canvas>
        </span>
        <span class="label">{s.label}</span>
      </button>
    {/each}
  </div>
  {#if fontFailed}<p class="faint note">The theme's heading font is needed for the samples and the backgrounds (it downloads the first time).</p>{/if}
  <div class="tools">
    {#if missing.length || covered}
      <button class="secondary small" disabled={busy || covered} onclick={() => run(() => ed.makeBgs(style, missing.map((r) => r.system)))}>Make {covered ? '' : `${missing.length} `}background{missing.length === 1 && !covered ? '' : 's'}</button>
    {/if}
    {#if madeCount}
      {#if !covered}<button class="ghost small" disabled={busy} onclick={() => run(() => ed.makeBgs(style, []))} title="Draws the made backgrounds again, in the style picked above">Redraw them</button>{/if}
      <button class="ghost small" disabled={busy} onclick={() => run(() => ed.removeMadeBgs())}>Remove made backgrounds</button>
    {/if}
  </div>
  {#if ed.artCoversBgs()}<p class="faint note">This layout fills the screen with game art, so these show only for consoles with no art.</p>{/if}
  <p class="faint note">Drawn from the console's name, in your theme's font and colors. Your own backgrounds are never replaced. The samples are stronger than on the screen, where they stay faint so text is easy to read.</p>
  <button class="link small" onclick={() => (all = !all)}>{all ? 'Only consoles with games' : 'Show all consoles'}</button>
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
  .note {
    margin: 0 0 8px;
    font-size: 11.5px;
  }
  .styles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 8px;
  }
  .style {
    display: grid;
    gap: 3px;
    justify-items: center;
    padding: 5px 4px 4px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
  }
  .style.on {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }
  .pic {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 4px;
    overflow: hidden;
    background-size: cover;
  }
  .pic canvas {
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0.4;
  }
  .label {
    font-size: 11px;
    font-weight: 600;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 8px;
  }
</style>
