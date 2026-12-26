<script lang="ts">
  // The top bar's sign that an AI app is connected (#86), with Disconnect, or that the AI in the chat
  // panel (#3) works on a request, with Stop. It also holds the editor while an AI changes the theme:
  // clicks and keys outside this mark and the chat panel do nothing until it's done. They are caught here rather than making the page inert, so the keyboard focus and
  // anything typed in a field stay where they are.
  import { tick } from 'svelte';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import UnplugIcon from '@lucide/svelte/icons/unplug';
  import SquareIcon from '@lucide/svelte/icons/square';
  import * as Popover from '$lib/components/ui/popover';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import { ai, disconnect } from '$lib/ai/connector.svelte';
  import { chat } from '$lib/ai/chat/chat.svelte';
  import { holdOf, markAbout } from '$lib/ai/hold';
  import { ed } from '$lib/editor.svelte';
  import { cn } from '$lib/utils';

  let open = $state(false);
  const connected = $derived(ai.enabled && ai.clients.length > 0);

  // Most changes take a blink: "working" shows only for ones that don't, and then long enough to read.
  let working = $state(false);
  $effect(() => {
    // A request in the chat counts from its start to its end, also while its AI thinks.
    const now = ai.working !== null || chat.running;
    const t = setTimeout(() => (working = now), now ? 200 : 500);
    return () => clearTimeout(t);
  });
  const shown = $derived(connected || working);

  /** Whose work the mark is about: the chat's, unless an app outside is making a change. */
  const chatting = $derived(markAbout({ chatting: chat.running, by: ed.aiBy, connected }) === 'chat');
  /** What the box is about: as it was when it opened. When the chat's request ends, its box closes. */
  let about = $state<'chat' | 'app'>('app');
  $effect(() => {
    if (!open || about !== 'chat' || chat.running) return;
    open = false;
    focusNext(800);
  });

  /** The mark goes, and the keyboard focus with it: on to the button beside it. */
  const focusNext = (ms: number) =>
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('[data-tour="search"]')?.focus();
    }, ms);

  async function off() {
    open = false;
    await disconnect();
    if (ai.enabled) return;
    ed.notify('Disconnected. The AI connector is off until you turn it on again in Settings > AI.', 'info', 6000);
    await tick();
    focusNext(150);
  }

  function stop() {
    open = false;
    chat.stop();
    focusNext(800);
  }

  const HELD = ['keydown', 'beforeinput', 'paste', 'cut', 'pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'dragstart', 'drop'];

  function hold(e: Event) {
    const key = e instanceof KeyboardEvent ? e.key : null;
    const what = holdOf(e.target instanceof HTMLElement || e.target instanceof SVGElement ? e.target : null, key, ed.aiWorking !== null);
    // The AI app's next change waits for a pause in the typing.
    if (what === 'typing') ed.typedAt = Date.now();
    if (what !== 'hold') return;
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
  <Popover.Root bind:open={() => open, (to) => { if (to) about = chatting ? 'chat' : 'app'; open = to; }}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          data-ai-mark
          class="peer flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary/12 px-2 xl:px-2.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-primary/30 transition-colors hover:bg-primary/20"
          aria-label={working ? 'AI is working' : `AI connected: ${ai.names.join(', ')}`}
          title={working ? (chatting ? 'The AI is working on what you asked' : 'An AI app is changing the theme') : `${ai.names.join(', ')} can see and change this theme`}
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
        {#if ai.names.length && about === 'app'}<p class="m-0">{ai.names.join(', ')}</p>{/if}
        {#if about === 'chat'}<p class="m-0">It's working on what you asked in the AI panel.</p>{/if}
        {#if ai.working}<p class="m-0">Now: {ai.working}. You can go on when it's done.</p>{/if}
        {#if about === 'chat' || connected}<p class="m-0 text-muted-foreground">{about === 'chat' ? 'Stop keeps what is done so far, and you can undo it.' : 'It can see and change this theme. Ctrl+Z undoes a change, and only you can save.'}</p>{/if}
      </div>
      {#if about === 'chat'}
        <Button variant="outline" size="sm" class="self-start" disabled={!chat.running || chat.stopping !== 'no'} onclick={stop}><SquareIcon data-icon="inline-start" />{chat.stopping === 'no' ? 'Stop' : 'Stopping…'}</Button>
      {:else if connected}
        <Button variant="outline" size="sm" class="self-start" onclick={off}><UnplugIcon data-icon="inline-start" />Disconnect</Button>
      {/if}
    </Popover.Content>
  </Popover.Root>
{/if}
