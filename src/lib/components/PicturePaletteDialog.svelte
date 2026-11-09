<script lang="ts">
  // Make a palette from a picture (#73): the picture with dots where its colors came from, and
  // three palettes made from it (Dark, Light, Bold) to pick from, each easy to read. Applied like
  // a built-in palette, in one undo step; the picture can also become a dimmed background.
  import { Button } from '$lib/components/ui/button';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { ed } from '$lib/editor.svelte';
  import { over } from '$lib/theme/presets';
  import AppDialog from './AppDialog.svelte';
  import Icon from './Icon.svelte';

  const pick = $derived(ed.picturePalette);
  let chosen = $state('picture-dark');
  let withBackground = $state(false);
  let busy = $state(false);

  const css = (c: string) => `#${c.slice(0, 6)}`;
  /** A see-through color as it shows over the background. */
  const shown = (c: string, bg: string) => `#${over(c, bg.slice(0, 6))}`;

  const close = () => ed.closePicturePalette();

  async function another() {
    busy = true;
    try {
      await ed.pickPicturePalette();
    } finally {
      busy = false;
    }
  }

  async function apply() {
    const p = pick?.found.palettes.find((x) => x.palette.id === chosen);
    if (!p) return;
    busy = true;
    try {
      if (await ed.applyPicturePalette(p.palette, withBackground)) close();
    } finally {
      busy = false;
    }
  }

  /** Arrow keys move between the three options and pick them. */
  function radioKeys(ev: KeyboardEvent) {
    const ids = pick?.found.palettes.map((p) => p.palette.id) ?? [];
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[ev.key];
    if (!step) return;
    ev.preventDefault();
    chosen = ids[(ids.indexOf(chosen) + step + ids.length) % ids.length];
    (ev.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-id="${chosen}"]`)?.focus();
  }
</script>

{#if pick}
  <AppDialog title="Make a palette from a picture" onclose={close} {busy} class="sm:max-w-3xl">
    {#snippet footer()}
      <Button variant="outline" class="mr-auto" onclick={another} disabled={busy || ed.picturePicking}>Pick another picture</Button>
      <Button variant="outline" onclick={close} disabled={busy}>Cancel</Button>
      <Button onclick={apply} disabled={busy}>Apply</Button>
    {/snippet}

    <div class="layout">
      <div class="pic">
        <div class="frame" style:aspect-ratio="{pick.width} / {pick.height}" style:width="min(100%, {Math.round((340 * pick.width) / pick.height)}px)">
          <img src={pick.url} alt="Your picture: {pick.name}" />
          {#each pick.found.colours as c, i (i)}
            <span class="dot" style:left="clamp(9px, {c.x * 100}%, calc(100% - 9px))" style:top="clamp(9px, {c.y * 100}%, calc(100% - 9px))" style:background={css(c.hex)} title="#{c.hex}"></span>
          {/each}
        </div>
      </div>

      <div class="cards" role="radiogroup" aria-label="Palettes made from your picture" tabindex="-1" onkeydown={radioKeys}>
        {#each pick.found.palettes as { palette, readable } (palette.id)}
          {@const c = palette.colors}
          <button class="card" role="radio" data-id={palette.id} aria-checked={chosen === palette.id} tabindex={chosen === palette.id ? 0 : -1} onclick={() => (chosen = palette.id)}>
            <span class="head">
              <strong>{palette.label}</strong>
              {#if chosen === palette.id}<Icon name="check" size={14} />{/if}
            </span>
            <span class="sw" aria-hidden="true">
              {#each [c.bgColor, shown(c.panelColor, c.bgColor), c.textColor, c.dimTextColor, c.accentColor, c.selectedTextColor] as s, i (i)}
                <span style:background={s.startsWith('#') ? s : css(s)}></span>
              {/each}
            </span>
            <span class="sample" aria-hidden="true" style:background={css(c.bgColor)}>
              <span class="line" style:color={css(c.textColor)}>Space Racer</span>
              <span class="line bar" style:background={css(c.accentColor)} style:color={css(c.selectedTextColor)}>Castle Quest</span>
              <span class="line soft" style:color={css(c.dimTextColor)}>A knight's journey through the clouds.</span>
            </span>
            {#if readable}<span class="ok"><Icon name="check" size={12} /> Easy to read</span>{:else}<span class="ok hard"><Icon name="hint" size={12} /> Hard to read</span>{/if}
          </button>
        {/each}
      </div>
    </div>

    <label class="bgopt">
      <Checkbox bind:checked={withBackground} disabled={busy || ed.consoleOnly} class="mt-0.5" aria-describedby={ed.consoleOnly ? 'picbg-why' : undefined} />
      <span>Also use this picture as the background (dimmed so text stays readable)</span>
    </label>
    {#if ed.consoleOnly}
      <p class="why" id="picbg-why">A background picture is for every console. To add one, switch to “All consoles” at the top.</p>
    {/if}
    <p class="private">Your picture stays on this PC. It isn't uploaded anywhere.</p>
  </AppDialog>
{/if}

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
    gap: 18px;
    align-items: start;
  }
  .pic {
    display: grid;
    gap: 8px;
  }
  .frame {
    position: relative;
    justify-self: center;
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid var(--line);
    background: var(--bg);
  }
  .frame img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .dot {
    position: absolute;
    width: 14px;
    height: 14px;
    margin: -7px 0 0 -7px;
    border-radius: 50%;
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.5);
    pointer-events: none;
  }
  .cards {
    display: grid;
    gap: 8px;
  }
  .card {
    display: grid;
    grid-template-columns: 1fr auto;
    grid-template-areas: 'head sw' 'sample sample' 'ok ok';
    gap: 6px 10px;
    text-align: left;
    white-space: normal;
    padding: 8px 10px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .card:hover {
    border-color: var(--brand);
  }
  .card[aria-checked='true'] {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }
  .head {
    grid-area: head;
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .card[aria-checked='true'] .head {
    color: var(--brand);
  }
  .sw {
    grid-area: sw;
    display: flex;
    border-radius: 3px;
    overflow: hidden;
    border: 1px solid var(--line);
    align-self: center;
  }
  .sw span {
    width: 14px;
    height: 16px;
  }
  .sample {
    grid-area: sample;
    display: grid;
    gap: 2px;
    padding: 6px;
    border-radius: 5px;
    font-size: 11.5px;
    line-height: 1.35;
  }
  .line {
    padding: 1px 6px;
    border-radius: 3px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar {
    font-weight: 600;
  }
  .soft {
    font-size: 10.5px;
  }
  .ok {
    grid-area: ok;
    display: flex;
    gap: 4px;
    align-items: center;
    font-size: 11px;
    font-weight: 600;
    color: var(--ok);
  }
  .hard {
    color: var(--warn);
  }
  .why {
    margin: 4px 0 0 24px;
    font-size: 11.5px;
    color: var(--text-dim);
  }
  .bgopt {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: 14px;
    font-size: 13px;
  }
  .private {
    margin: 10px 0 0;
    font-size: 11.5px;
    color: var(--text-faint);
  }
  @media (max-width: 640px) {
    .layout {
      grid-template-columns: 1fr;
    }
  }
</style>
