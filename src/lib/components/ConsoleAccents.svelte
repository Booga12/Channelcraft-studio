<script lang="ts">
  // Accent per console (#66), at the bottom of Colors: each console you have games for, with its
  // own accent or the theme's. Clicking a console shows it in the preview.
  import { ed } from '$lib/editor.svelte';
  import ColorInput from './ColorInput.svelte';

  let all = $state(false);
  const rows = $derived(ed.consoleAccentRows(all));
  const showing = $derived(ed.settings.system.name);
  const anyOwn = $derived(ed.consoleAccentCount() > 0);
</script>

<section class="consoles" data-console-accents>
  <h4>Accent per console</h4>
  <div class="tools">
    <button class="secondary small" disabled={!rows.length} onclick={() => ed.suggestConsoleAccents(rows.map((r) => r.system))} title="A color of its own for each console in the list, spread round the color wheel. The app's own picks.">Suggest colors</button>
    <button class="ghost small" disabled={!anyOwn} onclick={() => ed.resetConsoleAccents()} title="Every console back on the theme's accent">Reset all</button>
  </div>
  <p class="dim note">Backgrounds keep the theme's colors. The accent colors highlights, stars, frames and small accent text.</p>
  {#each rows as r (r.system.name)}
    <div class="row" class:on={r.system.name === showing}>
      <button class="name link" onclick={() => ed.setSystem(r.system)} title="Show {r.system.fullName || r.system.name} in the preview">{r.system.fullName || r.system.name}</button>
      <span class="pick"><ColorInput solid value={r.accent ?? r.theme} label="Accent for {r.system.fullName || r.system.name}" onchange={(v) => ed.setConsoleAccent(r.system, v)} /></span>
      {#if r.accent}
        <button class="link small same" onclick={() => ed.setConsoleAccent(r.system, null)}>Same as theme</button>
      {:else}
        <span class="faint small same">theme color</span>
      {/if}
    </div>
    {#if r.faint}
      <p class="readwarn">The highlighted game's text is hard to read on this color. <button class="small" onclick={() => ed.fixConsoleAccent(r.system)}>Fix it</button></p>
    {/if}
  {:else}
    <p class="faint note">No consoles with games found. Show all consoles to pick colors anyway.</p>
  {/each}
  <button class="link small" onclick={() => (all = !all)}>{all ? 'Only consoles with games' : 'Show all consoles'}</button>
</section>

<style>
  .consoles {
    margin-top: 14px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  h4 {
    margin: 0 0 6px;
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-faint);
  }
  .tools {
    display: flex;
    gap: 6px;
    margin-bottom: 6px;
  }
  .note {
    margin: 0 0 8px;
    font-size: 11px;
  }
  .row {
    display: grid;
    grid-template-columns: 118px minmax(0, 1fr);
    grid-template-areas: 'name name' 'pick same';
    row-gap: 2px;
    align-items: center;
    gap: 6px;
    padding: 3px 4px;
    border-radius: 6px;
  }
  .row.on {
    background: var(--brand-soft);
  }
  .pick {
    grid-area: pick;
    min-width: 0;
  }
  .pick :global(.hex) {
    width: 76px;
  }
  .name {
    grid-area: name;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    font-size: 12px;
  }
  .same {
    grid-area: same;
    justify-self: start;
    font-size: 11px;
  }
  .readwarn {
    margin: 0 0 6px 4px;
    font-size: 11px;
    color: var(--warn);
  }
</style>
