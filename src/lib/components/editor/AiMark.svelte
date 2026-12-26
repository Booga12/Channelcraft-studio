<script lang="ts">
  // The top bar's sign that an AI app is connected (#86), with Disconnect. It also holds the
  // editor while the AI app changes the theme: clicks and keys outside this mark do nothing until
  // it's done. They are caught here rather than making the page inert, so the keyboard focus and
  // anything typed in a field stay where they are.
  import { tick } from 'svelte';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import UnplugIcon from '@lucide/svelte/icons/unplug';
  import * as Popover from '$lib/components/ui/popover';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import { ai, disconnect } from '$lib/ai/connector.svelte';
  import { ed } from '$lib/editor.svelte';
  import { cn } from '$lib/utils';

  let open = $state(false);
  const connected = $derived(ai.enabled && ai.clients.length > 0);

  // Most changes take a blink: "working" shows only for ones that don't, and then long enough to read.
  let working = $state(false);
  $effect(() => {
    const now = ai.working !== null;
    const t = setTimeout(() => (working = now), now ? 200 : 500);
    return () => clearTimeout(t);
  });
  const shown = $derived(connected || working);

  async function off() {
    open = false;
    await disconnect();
    if (ai.enabled) return;
    ed.notify('Disconnected. The AI connector is off until you turn it on again in Settings > AI.', 'info', 6000);
    // The mark is gone, and the keyboard focus with it: on to the button beside it.
    await tick();
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('[data-tour="search"]')?.focus();
    }, 150);
  }

  const inField = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable);
  const KEEP = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock']);
  const HELD = ['keydown', 'beforeinput', 'paste', 'cut', 'pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'dragstart', 'drop'];

  function hold(e: Event) {
    const key = e instanceof KeyboardEvent ? e.key : null;
    if (ed.aiWorking === null) {
      // The AI app's next change waits for a pause in the typing.
      if (key !== null && inField(e.target)) ed.typedAt = Date.now();
      return;
    }
    if (key !== null && KEEP.has(key)) return;
    if (e.target instanceof Element && e.target.closest('[data-ai-mark]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // Says why nothing happens.
    if (key !== null || e.type === 'pointerdown') ed.heldByAi();
  }
  $effect(() => {
    for (const type of HELD) window.addEventListener(type, hold, true);
    return () => {
      for (const type of HELD) window.removeEventListener(type, hold, true);
    };
  });
</script>

<span class="sr-only" role="status">{working ? 'AI is working' : connected ? `AI connected: ${ai.names.join(', ')}` : ''}</span>
{#if shown}
  <Popover.Root bind:open>
    <Popover.Trigger>
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          data-ai-mark
          class="peer flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary/12 px-2 xl:px-2.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-primary/30 transition-colors hover:bg-primary/20"
          aria-label={working ? 'AI is working' : `AI connected: ${ai.names.join(', ')}`}
          title={working ? 'An AI app is changing the theme' : `${ai.names.join(', ')} can see and change this theme`}
        >
          {#if working}<Spinner class="size-3.5 text-primary" role="presentation" aria-hidden="true" />{:else}<SparklesIcon class="size-3.5 text-primary" />{/if}
          <!-- Both texts take their room, so the bar doesn't jump. Narrow windows show only the icon. -->
          <span class="hidden xl:grid">
            <span class={cn('col-start-1 row-start-1', working && 'invisible')}>AI connected</span>
            <span class={cn('col-start-1 row-start-1', !working && 'invisible')}>AI is working…</span>
          </span>
        </button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content align="end" class="w-72 gap-3 p-3 text-xs" data-ai-mark>
      <div class="flex flex-col gap-1">
        <p class="m-0 text-sm font-medium">{working ? 'AI is working…' : 'AI connected'}</p>
        {#if ai.names.length}<p class="m-0">{ai.names.join(', ')}</p>{/if}
        {#if ai.working}<p class="m-0">Now: {ai.working}. You can go on when it's done.</p>{/if}
        <p class="m-0 text-muted-foreground">It can see and change this theme. Ctrl+Z undoes a change, and only you can save.</p>
      </div>
      <Button variant="outline" size="sm" class="self-start" onclick={off}><UnplugIcon data-icon="inline-start" />Disconnect</Button>
    </Popover.Content>
  </Popover.Root>
{/if}
