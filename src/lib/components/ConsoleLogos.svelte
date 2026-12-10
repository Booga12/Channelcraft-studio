<script lang="ts">
  // Console logos (#75), at the bottom of Presets: name logos drawn by the app, in the theme's
  // heading font and colours, for consoles with no logo picture. Your own logos always win.
  import { ed } from '$lib/editor.svelte';
  import { drawLogo, LOGO_H, LOGO_STYLES, LOGO_W, type LogoStyle } from '$lib/theme/logoMaker';

  let all = $state(false);
  const rows = $derived(ed.logoRows(all));
  const missing = $derived(rows.filter((r) => !r.own && !r.made));
  const made = $derived(ed.madeLogos());
  const madeCount = $derived(made?.themes.size ?? 0);
  let style = $state<LogoStyle>(ed.madeLogos()?.style ?? ed.defaultLogoStyle());
  let busy = $state(false);
  async function run(fn: () => Promise<unknown>) {
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  // The samples: the console in the preview, in each style, in the theme's font and colours.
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
  const sampleName = $derived(ed.settings.system.fullName || ed.settings.system.name || 'Space Console');
  const colours = $derived.by(() => {
    void ed.rev;
    const c = ed.designColours();
    return c ? { text: c.text, accent: c.accent, accentText: c.accentText } : null;
  });
  function sample(canvas: HTMLCanvasElement, arg: { style: LogoStyle; name: string; family: string | null; colours: typeof colours }) {
    const draw = (a: typeof arg) => {
      const c = canvas.getContext('2d');
      if (!c || !a.family || !a.colours) return;
      drawLogo(c, a.name, a.style, a.colours, a.family);
    };
    draw(arg);
    return { update: draw };
  }
</script>

<section data-console-logos>
  <h4>Console logos</h4>
  {#if missing.length}
    <p class="note">{missing.length} of your consoles {missing.length === 1 ? 'has' : 'have'} no logo picture.{madeCount ? ` ${madeCount} ${madeCount === 1 ? 'was' : 'were'} made by ChannelCraft.` : ''}</p>
  {:else if rows.length}
    <p class="note">Every console has a logo picture.{madeCount ? ` ${madeCount} ${madeCount === 1 ? 'was' : 'were'} made by ChannelCraft.` : ''}</p>
  {:else}
    <p class="note faint">No consoles with games found.</p>
  {/if}
  <div class="styles" role="radiogroup" aria-label="Logo style">
    {#each LOGO_STYLES as s (s.id)}
      <button class="style" class:on={style === s.id} role="radio" aria-checked={style === s.id} onclick={() => (style = s.id)} title={s.help}>
        <canvas width={LOGO_W} height={LOGO_H} use:sample={{ style: s.id, name: sampleName, family, colours }} aria-hidden="true"></canvas>
        <span>{s.label}</span>
      </button>
    {/each}
  </div>
  {#if fontFailed}<p class="faint note">The theme's heading font is needed for the samples and the logos (it downloads the first time).</p>{/if}
  <div class="tools">
    {#if missing.length}
      <button class="secondary small" disabled={busy} onclick={() => run(() => ed.makeLogos(style, missing.map((r) => r.system)))}>Make {missing.length} logo{missing.length === 1 ? '' : 's'}</button>
    {/if}
    {#if madeCount}
      <button class="ghost small" disabled={busy} onclick={() => run(() => ed.makeLogos(style, []))} title="Draws the made logos again, in the style picked above">Redraw them</button>
      <button class="ghost small" disabled={busy} onclick={() => run(() => ed.removeMadeLogos())}>Remove made logos</button>
    {/if}
  </div>
  <p class="faint note">Only the console's name as RetroBat shows it, in the theme's heading font and colors. Your own logo pictures are never replaced.</p>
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
    grid-template-columns: repeat(3, minmax(0, 1fr));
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
  .style canvas {
    width: 100%;
    aspect-ratio: 2 / 1;
    border-radius: 4px;
    background: color-mix(in oklch, var(--bg) 60%, #000);
  }
  .style span {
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
