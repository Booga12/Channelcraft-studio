<script lang="ts">
  // The AI panel (#3): say what the theme should look like, and the AI chosen in Settings > AI
  // changes it. What was changed is told in the app's own words, with Keep and Undo. What the AI
  // writes is only ever shown as plain text.
  import { onMount, tick, untrack } from 'svelte';
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
  import CheckIcon from '@lucide/svelte/icons/check';
  import EyeIcon from '@lucide/svelte/icons/eye';
  import EyeOffIcon from '@lucide/svelte/icons/eye-off';
  import Redo2Icon from '@lucide/svelte/icons/redo-2';
  import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
  import SquareIcon from '@lucide/svelte/icons/square';
  import Undo2Icon from '@lucide/svelte/icons/undo-2';
  import XIcon from '@lucide/svelte/icons/x';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Textarea } from '$lib/components/ui/textarea';
  import { boxKey, chat, doing, MAX_ASKED, result, summary, type ChatTurn } from '$lib/ai/chat/chat.svelte';
  import type { ChatProblemKind } from '$lib/api';
  import { ed } from '$lib/editor.svelte';
  import { screenLabel } from './editor/screens';

  const EXAMPLES = ['A cozy autumn arcade with big covers', 'Make the colors calmer and easier to read', 'Something that looks like the 80s'];
  /** Problems that are put right in Settings, not by trying again. */
  const IN_SETTINGS: ChatProblemKind[] = ['wrongKey', 'noKey', 'noAccess', 'noModel', 'noTools', 'redirect'];

  const DROPPED = 'Not saved, so it’s gone.';
  const PAST = 'This was before you went back to a version.';

  let box = $state<HTMLTextAreaElement | null>(null);
  let log = $state<HTMLElement | null>(null);

  const turns = $derived(chat.turns);
  const last = $derived(turns.at(-1));
  /** The request going on, when it's about this theme. */
  const now = $derived(last?.how === null ? last : null);
  const line = $derived(now ? doing(now, { stopping: chat.stopping, cold: chat.cold }) : chat.running ? 'Stopping…' : '');

  onMount(() => {
    chat.open = true;
    // Another window can have changed the AI since; then whether it's there at all.
    void chat.load().then(() => chat.check());
    return () => (chat.open = false);
  });

  // Only when asked for (Ctrl+I, Search): the focus never moves by itself.
  $effect(() => {
    if (!chat.focusAsked || !box) return;
    chat.focusAsked = false;
    box.focus();
  });

  // New text stays in view, unless you scrolled up to read.
  let atEnd = true;
  const onscroll = () => log && (atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40);
  $effect(() => {
    void [turns.length, last?.text, last?.tools.length, last?.how, last?.undone, last?.kept, line];
    untrack(() => atEnd && log && tick().then(() => log && (log.scrollTop = log.scrollHeight)));
  });

  const tooLong = $derived(chat.draft.trim().length > MAX_ASKED);

  function send() {
    atEnd = true;
    chat.send();
    box?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const what = boxKey(e, { text: chat.draft, running: chat.running });
    // The editor's own shortcuts are caught on the window.
    if (what === 'text') return e.stopPropagation();
    if (!what) return;
    e.preventDefault();
    e.stopPropagation();
    if (what === 'stop') chat.stop();
    else if (chat.canSend && !tooLong) send();
  }

  /** Ctrl+A in the conversation selects the conversation, not the whole window. */
  function selectAll(e: KeyboardEvent) {
    if (!log || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'a') return;
    e.preventDefault();
    getSelection()?.selectAllChildren(log);
  }

  /** After one of the buttons is gone, the next thing to do is in the box. */
  const then = (run: () => unknown) => {
    run();
    box?.focus();
  };

  function example(text: string) {
    chat.draft = text;
    box?.focus();
  }

  /** What a screen reader says: what is being done, and then how it ended. Not every word as it comes. */
  const spoken = $derived.by(() => {
    if (now) return chat.stopping !== 'no' || now.tools.some((t) => t.ok === null) || chat.cold ? line : 'Thinking…';
    if (!last) return '';
    const after = chat.after(last);
    if (after === 'undone') return 'Undone.';
    if (after === 'dropped') return DROPPED;
    if (after === 'past') return PAST;
    if (last.kept === 'you') return 'Kept. Save when you’re happy.';
    return `${last.how === 'done' ? last.text : ''} ${summary(last)}`.trim();
  });
</script>

{#snippet outcome(t: ChatTurn)}
  {@const { lead, did } = result(t)}
  {@const after = chat.after(t)}
  {@const latest = t === last}
  {@const screen = chat.elsewhere(t)}
  {@const off = !chat.free}
  {@const failed = latest && t.how === 'error'}
  {@const settings = failed && !!t.problem && IN_SETTINGS.includes(t.problem.kind)}
  {@const again = failed && chat.sameAi(t)}
  <!-- Written for another AI: whether this one gets it is up to you. -->
  {@const toBox = failed && !again && !chat.draft.trim()}
  {@const gone = after === 'undone' || after === 'undone-earlier' || after === 'dropped'}
  <div class="flex flex-col gap-2 rounded-xl p-2.5 text-xs ring-1 {t.how === 'error' ? 'bg-destructive/8 ring-destructive/25' : 'bg-muted/50 ring-foreground/5'}">
    {#if gone}
      <p class="m-0 font-medium">{after === 'dropped' ? DROPPED : 'Undone'}</p>
    {:else if after === 'past'}
      <p class="m-0 text-muted-foreground">{PAST}</p>
    {:else}
      <p class="m-0 break-words">{lead}</p>
    {/if}
    {#if did.length}
      <ul class="m-0 flex list-none flex-col gap-1 p-0">
        {#each did as what (what)}
          <li class="flex items-start gap-1.5 {gone ? 'text-muted-foreground line-through' : after === 'past' ? 'text-muted-foreground' : ''}">
            {#if !gone && after !== 'past'}<CheckIcon class="mt-px size-3.5 shrink-0 text-ok" />{/if}<span class="min-w-0 break-words">{what}</span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if after === 'kept' && t.kept === 'you'}
      <p class="m-0 text-muted-foreground">Kept. Save when you’re happy.</p>
    {:else if after === 'earlier' && latest}
      <p class="m-0 text-muted-foreground">You changed more since. Find it in History to go back.</p>
    {/if}
    {#if after === 'new' || (after === 'undone' && latest) || settings || again || toBox || (screen && latest && after === 'kept')}
      <div class="flex flex-wrap gap-1.5">
        {#if after === 'new'}
          <Button size="sm" disabled={off} onclick={() => then(() => chat.keep(t))}><CheckIcon data-icon="inline-start" />Keep</Button>
          <Button size="sm" variant="outline" disabled={off} onclick={() => then(() => chat.undo(t))}><Undo2Icon data-icon="inline-start" />Undo</Button>
        {:else if after === 'undone'}
          <Button size="sm" variant="outline" disabled={off} onclick={() => then(() => chat.redo(t))}><Redo2Icon data-icon="inline-start" />Put it back</Button>
        {/if}
        {#if screen && (after === 'new' || after === 'kept')}
          <Button size="sm" variant="outline" onclick={() => ed.showScreen(screen)} title="Go to the screen that changed">Show {screenLabel(screen)}</Button>
        {/if}
        {#if settings}
          <Button size="sm" variant="outline" onclick={() => ed.openSettings('ai')}>Open settings</Button>
        {/if}
        {#if again}
          <Button size="sm" variant="outline" disabled={off || !chat.canSend} onclick={() => then(() => chat.retry(t))}><RotateCwIcon data-icon="inline-start" />Try again</Button>
        {:else if toBox}
          <Button size="sm" variant="outline" onclick={() => example(t.asked)}>Put it in the box</Button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<div class="ui-new flex h-full min-h-0 flex-col text-sm" data-ai-chat>
  {#if chat.missing}
    <div class="flex flex-col items-start gap-3 p-3.5">
      {#if chat.settings === null}
        <p class="m-0 text-muted-foreground">{chat.problem?.text ?? 'Getting ready…'}</p>
      {:else}
        <p class="m-0 font-medium">{chat.missing === 'key' ? 'Claude needs a key first' : chat.missing === 'model' ? 'Choose a model first' : 'Choose an AI first'}</p>
        <p class="m-0 text-xs text-muted-foreground">
          {chat.missing === 'key' ? 'Add the key of your own Anthropic account in Settings > AI.' : chat.missing === 'model' ? 'In Settings > AI you can see which models there are.' : 'In Settings > AI you can use a model on this PC, Claude, or another online AI.'}
        </p>
        <Button size="sm" onclick={() => ed.openSettings('ai')}>Open settings</Button>
      {/if}
    </div>
  {:else}
    <!-- A scrolling part has to be reachable with the keyboard. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div bind:this={log} {onscroll} onkeydown={selectAll} class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset" role="log" aria-live="off" aria-label="Conversation" tabindex="0">
      {#if ed.menuState}
        <p class="m-0 rounded-lg bg-muted/50 p-2.5 text-xs text-muted-foreground">This theme lets RetroBat’s menu choose its styles, so here the AI can only change colors, sounds, movement and single parts.</p>
      {/if}
      {#if chat.trouble && !chat.running}
        <div class="flex flex-col gap-2 rounded-xl bg-destructive/8 p-2.5 text-xs ring-1 ring-destructive/25">
          <p class="m-0 break-words">{chat.trouble.text}</p>
          <div class="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" onclick={() => chat.check()} disabled={chat.list?.loading}><RotateCwIcon data-icon="inline-start" />Check again</Button>
            <Button size="sm" variant="outline" onclick={() => ed.openSettings('ai')}>{chat.trouble.kind === 'noModel' ? 'Choose another' : 'Open settings'}</Button>
          </div>
        </div>
      {/if}
      {#if !turns.length}
        <div class="flex flex-col gap-2.5 pt-1">
          <p class="m-0 font-medium">What should your theme look like?</p>
          <p class="m-0 text-xs text-muted-foreground">Say it in your own words. You can undo everything the AI does, and only you can save.</p>
          <ul class="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Examples">
            {#each EXAMPLES as text (text)}
              <li><button type="button" class="w-full rounded-lg bg-muted/50 px-2.5 py-2 text-left text-xs ring-1 ring-foreground/5 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none" onclick={() => example(text)}>{text}</button></li>
            {/each}
          </ul>
        </div>
      {/if}
      {#each turns as t (t.id)}
        <article class="flex flex-col gap-2">
          <p class="m-0 max-w-[90%] self-end rounded-2xl rounded-br-md bg-primary/12 px-3 py-1.5 break-words whitespace-pre-wrap"><span class="sr-only">You: </span>{t.asked}</p>
          {#if t.tools.length && t.how === null}
            <ul class="m-0 flex list-none flex-col gap-1 p-0 text-xs text-muted-foreground">
              {#each t.tools.filter((x) => x.ok !== null) as x, i (i)}
                <li class="flex items-start gap-1.5">
                  {#if x.ok}<CheckIcon class="mt-px size-3.5 shrink-0 text-ok" /><span class="min-w-0 break-words">{x.label ?? x.title}</span>{:else}<XIcon class="mt-px size-3.5 shrink-0" /><span class="min-w-0 break-words">{x.title}: that didn’t work</span>{/if}
                </li>
              {/each}
            </ul>
          {/if}
          {#if t.text}<p class="m-0 break-words whitespace-pre-wrap"><span class="sr-only">AI: </span>{t.text}</p>{/if}
          {#if t.how === 'done' && !t.changed}
            <!-- Also under a plain answer: the AI can claim a change that no tool made. -->
            <p class="m-0 text-xs text-muted-foreground">{summary(t)}</p>
          {:else if t.how !== null}{@render outcome(t)}{/if}
        </article>
      {/each}
      {#if line}
        <p class="m-0 flex items-center gap-2 text-xs text-muted-foreground"><Spinner class="size-3.5 shrink-0 text-primary" role="presentation" aria-hidden="true" />{line}</p>
      {/if}
    </div>

    <div class="flex shrink-0 flex-col gap-1.5 border-t p-2.5">
      {#if chat.with}
        <p class="m-0 text-xs text-muted-foreground">This chat was with {chat.with}. It starts over when you send something now.</p>
      {/if}
      {#if tooLong}
        <p class="m-0 text-xs text-destructive" id="ai-too-long" role="alert">This is too long to send. Keep it under {MAX_ASKED.toLocaleString('en-US')} characters.</p>
      {/if}
      <div class="flex items-end gap-1.5">
        <Textarea
          bind:ref={box}
          bind:value={() => chat.draft, (v) => (chat.draft = v ?? '')}
          rows={1}
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? 'ai-too-long' : undefined}
          class="max-h-[calc(6lh+0.75rem+2px)] min-h-8 min-w-0 flex-1 resize-none py-1.5"
          placeholder={turns.length ? 'Ask for something else' : 'Describe a look or a change'}
          aria-label="What should change?"
          {onkeydown}
        />
        {#if chat.running}
          <Button size="icon" variant="outline" aria-label="Stop" title="Stop (Esc)" disabled={chat.stopping !== 'no'} onclick={() => then(() => chat.stop())}><SquareIcon class="size-3 fill-current" /></Button>
        {:else}
          <Button size="icon" aria-label="Send" title="Send (Enter)" disabled={!chat.canSend || !chat.draft.trim() || tooLong} onclick={send}><ArrowUpIcon /></Button>
        {/if}
      </div>
      <div class="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
        <button type="button" class="min-w-0 truncate rounded underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none" title="Change the AI in Settings" aria-label="AI: {chat.modelName}. Change it in Settings" onclick={() => ed.openSettings('ai')}>{chat.modelName}</button>
        <span class="flex shrink-0 items-center gap-1" title={chat.settings?.seePreview ? 'The AI may look at pictures of the preview. You can change that in Settings > AI.' : 'The AI gets no pictures of the preview. You can change that in Settings > AI.'}>
          {#if chat.settings?.seePreview}<EyeIcon class="size-3.5" />Sees the preview{:else}<EyeOffIcon class="size-3.5" />No pictures{/if}
        </span>
      </div>
    </div>
  {/if}
  <span class="sr-only" role="status">{spoken}</span>
</div>
