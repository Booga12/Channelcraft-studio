<script lang="ts">
  // Check theme: what would look broken in RetroBat, each with a fix, Show me and Ignore. Opens
  // from the top bar's Check theme button, and by itself before Try it in RetroBat or Export when
  // there is something, with a way to carry on.
  import CheckIcon from '@lucide/svelte/icons/check';
  import ImageOffIcon from '@lucide/svelte/icons/image-off';
  import TypeIcon from '@lucide/svelte/icons/type';
  import MoveIcon from '@lucide/svelte/icons/move';
  import ScissorsIcon from '@lucide/svelte/icons/scissors';
  import WrapTextIcon from '@lucide/svelte/icons/wrap-text';
  import ContrastIcon from '@lucide/svelte/icons/contrast';
  import CaseSensitiveIcon from '@lucide/svelte/icons/case-sensitive';
  import LayersIcon from '@lucide/svelte/icons/layers';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import { Button } from '$lib/components/ui/button';
  import { ed } from '$lib/editor.svelte';
  import { elementLabel, viewLabel } from '$lib/friendly';
  import { HEALTH_LABEL, type HealthKind } from '$lib/theme/health';
  import { canAdd, NEED_LABEL, type MissingThing } from '$lib/theme/missing';
  import AppDialog from './AppDialog.svelte';
  import { shapeName } from './editor/screens';

  const ICONS: Record<HealthKind, typeof CheckIcon> = {
    'missing-file': ImageOffIcon,
    'missing-font': TypeIcon,
    'off-screen': MoveIcon,
    'cut-off': ScissorsIcon,
    'cut-short': WrapTextIcon,
    'hard-to-read': ContrastIcon,
    'missing-character': CaseSensitiveIcon,
    covered: LayersIcon,
    'second-clock': ClockIcon,
    'not-updated': RefreshCwIcon,
  };

  // Opened from the preview's shape pill (#71): only what doesn't fit on that TV shape.
  const shape = $derived(ed.healthShape && ed.settings.ratio !== '16/9' ? shapeName(ed.settings.ratio) : null);
  const issues = $derived(shape ? ed.shapeIssues : ed.healthIssues);
  const then = ed.healthThen;
  // What a finished theme usually has (#94): not on the way to RetroBat or Export, nor for one TV shape.
  const missing = $derived(shape || then ? [] : ed.missing);
  const ignored = $derived(shape ? ed.shapeAll.length - issues.length : ed.healthAll.length - issues.length + (then ? 0 : ed.missingAll.length - ed.missing.length));
  const fixable = $derived(issues.filter((i) => i.fix).length);

  /** You took it off, or it's there but hidden. */
  const why = (m: MissingThing) => (Object.keys(m.hidden).length ? 'It’s in the theme, but hidden.' : (ed.taken[ed.project?.dir ?? ''] ?? []).includes(m.key) ? 'You deleted it.' : '');

  function close() {
    ed.showHealth = false;
    ed.healthThen = null;
    ed.healthShape = false;
  }

  function carryOn() {
    close();
    then?.run();
  }

  const screens = (views: string[]) => (views.length > 2 ? `${viewLabel(views[0])} and ${views.length - 1} more screens` : views.map((v) => viewLabel(v)).join(' and '));
</script>

<AppDialog
  title={shape ? `What doesn't fit on ${shape}` : 'Check theme'}
  description={shape ? `Parts and text that fit on a 16:9 screen but not on a ${shape} one. Fixes here change ${shape} only.` : then ? 'A few things may look wrong in RetroBat. Fix them first, or carry on.' : 'Things that may look wrong in RetroBat: missing pictures, fonts and letters, parts off the screen, and text that is covered, cut short or hard to read.'}
  onclose={close}
  class="sm:max-w-2xl"
>
  {#snippet footer()}
    {#if shape}<Button variant="ghost" onclick={() => (ed.healthShape = false)}>Check everything</Button>{/if}
    {#if shape}
      {#if fixable}<Button variant="outline" onclick={() => ed.fixAllHealth()}>{fixable > 1 ? `Fix ${fixable} for ${shape} only` : `Fix for ${shape} only`}</Button>{/if}
    {:else if fixable > 1}<Button variant="outline" onclick={() => ed.fixAllHealth()}>Fix all {fixable}</Button>{/if}
    {#if then}
      <Button variant={issues.length ? 'outline' : 'default'} onclick={carryOn}>{issues.length ? then.label : 'Continue'}</Button>
    {:else}
      <Button onclick={close}>Done</Button>
    {/if}
  {/snippet}

  {#if !issues.length}
    <div class="good">
      <span class="tick"><CheckIcon /></span>
      {#if shape}
        <p><b>Fits on {shape}.</b> Nothing is cut short, covered or off the screen there that isn't on 16:9.</p>
      {:else}
        <p><b>Looks good.</b> {missing.length ? 'Nothing looks wrong. You could still add a few things.' : 'Nothing missing, nothing off the screen.'}</p>
      {/if}
    </div>
  {:else}
    <ul class="list">
      {#each issues as issue (issue.key)}
        {@const Icon = ICONS[issue.kind]}
        <li>
          <span class="kind"><Icon /></span>
          <div class="what">
            <p class="title">
              {HEALTH_LABEL[issue.kind]}{#if issue.element}<span class="dim">{' · '}{elementLabel(issue.element)}</span>{/if}
            </p>
            <p class="text">{issue.text}</p>
            {#if issue.views.length}<p class="where">On {screens(issue.views)}</p>{/if}
          </div>
          <div class="btns">
            {#if issue.fix}<Button size="sm" onclick={() => ed.fixHealth(issue)}>{issue.fix.label}</Button>{/if}
            {#if issue.element}<Button size="sm" variant="outline" onclick={() => ed.showHealthIssue(issue)}>Show me</Button>{/if}
            <Button size="sm" variant="ghost" onclick={() => ed.ignoreHealth(issue)} title="It's on purpose: don't mention it again for this theme">Ignore</Button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#if shape && fixable}
    <p class="only">Adds settings RetroBat uses only on {shape} screens. Your 16:9 look stays as it is.{#if fixable < issues.length} Rows without a fix button need fixing by hand.{/if}</p>
  {/if}
  {#if missing.length}
    <section class="missing" aria-labelledby="missing-title">
      <h3 id="missing-title">What you could add</h3>
      <p class="intro">Most finished themes have these. Add what you like and skip the rest.</p>
      <ul class="list">
        {#each missing as m (m.key)}
          <li class="row">
            <span class="kind"><PlusIcon /></span>
            <div class="what">
              <p class="title">{m.label}<span class="need" class:needed={m.need === 'needed'}>{NEED_LABEL[m.need]}</span></p>
              <p class="text">{m.text} {why(m)}</p>
              {#if m.views.length}<p class="where">Not on {screens(m.views)}</p>{/if}
            </div>
            <div class="side">
              {#if ed.themeRes && canAdd(ed.themeRes, m)}<Button size="sm" onclick={() => ed.addMissing(m)} aria-label="Add {m.label.toLowerCase()}">Add</Button>{/if}
              <Button size="sm" variant="ghost" onclick={() => ed.ignoreHealth(m)} aria-label="Don't suggest {m.label.toLowerCase()}" title="Don't suggest it again for this theme">No thanks</Button>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if ignored > 0}
    <p class="ignored">{ignored} ignored · <button class="link" onclick={() => ed.unignoreHealth(shape ? ed.shapeAll.map((i) => i.key) : then ? ed.healthAll.map((i) => i.key) : undefined)}>Show again</button></p>
  {/if}
</AppDialog>

<style>
  .good {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 18px 4px;
  }
  .tick {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--primary) 18%, transparent);
    color: var(--primary);
    flex: none;
  }
  .tick :global(svg) {
    width: 20px;
    height: 20px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 4px 12px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
  }
  .kind {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: var(--muted);
    color: var(--muted-foreground);
  }
  .kind :global(svg) {
    width: 16px;
    height: 16px;
  }
  .what p {
    margin: 0;
  }
  .title {
    font-weight: 600;
    font-size: 13px;
  }
  .dim,
  .where {
    color: var(--muted-foreground);
    font-weight: 400;
  }
  .text {
    font-size: 13px;
    margin-top: 2px !important;
  }
  .where {
    font-size: 12px;
    margin-top: 2px !important;
  }
  .btns {
    grid-column: 2;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
  }
  .missing {
    margin-top: 18px;
  }
  .missing h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .intro {
    margin: 2px 0 10px;
    font-size: 13px;
    color: var(--muted-foreground);
  }
  .row {
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
  }
  .side {
    display: flex;
    gap: 6px;
  }
  .need {
    margin-left: 8px;
    padding: 1px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 500;
    background: var(--muted);
    color: var(--muted-foreground);
  }
  .need.needed {
    background: var(--warn);
    color: #000;
  }
  .only {
    margin: 12px 0 0;
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .ignored {
    margin: 12px 0 0;
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .link {
    background: none;
    border: 0;
    padding: 0;
    color: var(--primary);
    cursor: pointer;
    font: inherit;
  }
</style>
