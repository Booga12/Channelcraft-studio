<script lang="ts">
  // The one bar above the preview: theme menu and name, what the preview shows, where changes
  // go, and saving.
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import RedoIcon from '@lucide/svelte/icons/redo-2';
  import SearchIcon from '@lucide/svelte/icons/search';
  import PlayIcon from '@lucide/svelte/icons/play';
  import CheckIcon from '@lucide/svelte/icons/check';
  import { Button } from '$lib/components/ui/button';
  import { Kbd } from '$lib/components/ui/kbd';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import { ed } from '$lib/editor.svelte';
  import { cn } from '$lib/utils';
  import AppMenu from './AppMenu.svelte';
  import ScreenPicker from './ScreenPicker.svelte';
  import ConsolePicker from './ConsolePicker.svelte';
  import ScopeSwitch from './ScopeSwitch.svelte';
  import ModeToggle from './ModeToggle.svelte';
  import IconButton from './IconButton.svelte';
  import AiMark from './AiMark.svelte';
  import { isActiveTheme, tryInRetroBat } from './actions';
  import { fontCharsState, fontState } from '$lib/preview.svelte';

  const active = $derived(isActiveTheme());

  // Check theme's count (#70): worked out a moment after editing stops, not on every keystroke;
  // straight away for a theme just opened (null until then: nothing said).
  let problems = $state<number | null>(null);
  let countedFor: string | undefined;
  $effect(() => {
    ed.rev;
    ed.themeRes;
    ed.healthIgnored;
    fontCharsState.loaded;
    fontState.loaded;
    const dir = ed.project?.dir;
    const fresh = dir !== countedFor;
    if (fresh) problems = null;
    const t = setTimeout(
      () => {
        countedFor = dir;
        problems = dir ? ed.healthIssues.length : null;
      },
      fresh ? 0 : 400,
    );
    return () => clearTimeout(t);
  });
  // What undo and redo would do, and whether an AI app did it (#86).
  const stepName = (s: { label: string; ai: boolean } | undefined) => (s ? `${s.ai ? 'AI: ' : ''}${s.label}` : '');
  const lastUndo = $derived(stepName(ed.historySteps[ed.history.done.length - 1]));
  const nextRedo = $derived(stepName(ed.historySteps[ed.history.done.length]));
</script>

<header class="ui-new relative z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background/80 px-2 backdrop-blur-xl">
  <div class="flex shrink-0 items-center gap-1">
    <AppMenu />
    <div class="flex min-w-0 flex-col leading-tight" title={ed.project?.dir}>
      <span class="flex items-center gap-1.5 text-sm font-semibold">
        <span class="max-w-40 truncate 2xl:max-w-56">{ed.project?.name}</span>
        {#if ed.dirtyCount > 0}<span class="size-1.5 shrink-0 rounded-full bg-scope" role="img" aria-label="Unsaved changes" title="Unsaved changes"></span>{/if}
      </span>
      {#if active}<span class="text-[10.5px] whitespace-nowrap text-primary">In use by RetroBat</span>{/if}
    </div>
    <div class="ml-1 flex items-center">
      <IconButton label={ed.canUndo ? `Undo ${lastUndo}` : 'Nothing to undo'} shortcut="Ctrl+Z" disabled={!ed.canUndo} onclick={() => ed.undo()}><UndoIcon /></IconButton>
      <IconButton label={ed.canRedo ? `Redo ${nextRedo}` : 'Nothing to redo'} shortcut="Ctrl+Y" disabled={!ed.canRedo} onclick={() => ed.redo()}><RedoIcon /></IconButton>
    </div>
  </div>

  <Separator orientation="vertical" class="mx-1 !h-5" />

  <div class="flex min-w-0 flex-1 items-center gap-0.5">
    <ScreenPicker />
    <ConsolePicker />
  </div>

  <div class="flex shrink-0 justify-center px-1">
    <ScopeSwitch />
  </div>

  <div class="flex flex-1 shrink-0 items-center justify-end gap-1">
    <!-- While its mark shows, Search beside it is only an icon on narrower windows, so the pickers keep their room. -->
    <AiMark />
    <button
      class="flex h-8 items-center gap-2 rounded-lg border bg-muted/50 px-2.5 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-2xl:peer-data-ai-mark:[&>:not(svg)]:hidden"
      onclick={() => (ed.showSearch = true)}
      aria-label="Search"
      aria-keyshortcuts="Control+K"
      data-tour="search"
      title="Find any command, element or setting"
    >
      <SearchIcon class="size-3.5" />
      <span class="hidden xl:inline">Search</span>
      <Kbd>Ctrl K</Kbd>
    </button>
    <div class="flex h-8 items-center rounded-lg bg-muted p-0.5" role="group" aria-label="Editor mode">
      <button class={cn('h-7 rounded-md px-2.5 text-xs font-medium transition-all duration-200', ed.simple ? 'bg-background text-foreground shadow-elev-1' : 'text-muted-foreground hover:text-foreground')} aria-current={ed.simple ? 'true' : undefined} onclick={() => ed.setMode('simple')} title="Plain names and the most useful settings">Simple</button>
      <button class={cn('h-7 rounded-md px-2.5 text-xs font-medium transition-all duration-200', !ed.simple ? 'bg-background text-foreground shadow-elev-1' : 'text-muted-foreground hover:text-foreground')} aria-current={!ed.simple ? 'true' : undefined} onclick={() => ed.setMode('advanced')} title="Every setting, file names and the XML source">Advanced</button>
    </div>
    <ModeToggle />
    <Separator orientation="vertical" class="mx-1 !h-5" />
    <Button
      variant="outline"
      size="sm"
      onclick={() => (ed.showHealth = true)}
      data-tour="check"
      aria-label={problems ? `Check theme: ${problems} thing${problems === 1 ? '' : 's'} to look at` : problems === 0 ? 'Check theme: looks good' : 'Check theme'}
      title={problems ? `${problems} thing${problems === 1 ? '' : 's'} may look wrong in RetroBat. Click to see ${problems === 1 ? 'it' : 'them'}.` : problems === 0 ? 'Nothing found that would look wrong in RetroBat' : 'Look for anything that would look wrong in RetroBat'}
    >
      Check theme
      {#if problems}
        <span class="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-warn px-1 text-[11px] leading-none font-semibold text-black tabular-nums">{problems > 99 ? '99+' : problems}</span>
      {:else if problems === 0}
        <CheckIcon class="text-ok" />
      {/if}
    </Button>
    <div class="flex items-center gap-1" data-tour="finish">
      <Button variant="outline" size="sm" onclick={tryInRetroBat} data-tour="try" title="Save, make this RetroBat's theme and start RetroBat to see it for real (RetroBat's settings are backed up first)"><PlayIcon data-icon="inline-start" />Try in RetroBat</Button>
      <Button size="sm" data-tour="save" class="min-w-20 shadow-elev-1" onclick={() => ed.save()} disabled={ed.dirtyCount === 0 || ed.busy} title="Save your changes (Ctrl+S). The theme is backed up before your first save.">
        {#if ed.busy}
          <Spinner data-icon="inline-start" />Saving
        {:else if ed.dirtyCount}
          Save
        {:else}
          <CheckIcon data-icon="inline-start" />Saved
        {/if}
      </Button>
    </div>
  </div>
</header>
