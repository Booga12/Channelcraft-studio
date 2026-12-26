<script lang="ts">
  // Settings > AI, "AI in the editor" (#3): which AI the AI panel uses, with only the chosen one's
  // fields. What is chosen here is kept by the app itself, and a key only ever goes there: nothing
  // here can read one back.
  import { onMount } from 'svelte';
  import CheckIcon from '@lucide/svelte/icons/check';
  import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Switch } from '$lib/components/ui/switch';
  import { chat, fits, isLocal, modelLabel, onThisPc, placeName, portOf, serviceName, USUAL_PORT } from '$lib/ai/chat/chat.svelte';
  import type { ChatModel, ChatProblem, ChatService, LocalAi } from '$lib/api';
  import { prefs } from '$lib/prefs.svelte';

  type Kind = 'off' | 'local' | 'claude' | 'other';
  const KINDS: { id: Kind; name: string; help: string }[] = [
    { id: 'off', name: 'Off', help: 'No AI panel in the editor.' },
    { id: 'local', name: 'Local model', help: 'Runs on this PC with Ollama, LM Studio or Unsloth. What you ask stays on this PC.' },
    { id: 'claude', name: 'Claude', help: 'Online, by Anthropic. You need a key, and Anthropic charges your account for use.' },
    { id: 'other', name: 'Other online AI', help: 'Any service that works like OpenAI’s, with its address and usually a key.' },
  ];
  const kindOf = (s: ChatService | null | undefined): Kind => (!s ? 'off' : isLocal(s) ? 'local' : (s as Kind));

  const s = $derived(chat.settings);
  /** What was clicked, when it can't be used yet: no address, or no AI program found. */
  let wanted = $state<Kind | null>(null);
  const kind = $derived(wanted ?? kindOf(s?.service));
  /** The choice above works, so its fields are about what is really in use. */
  const inUse = $derived(kind !== 'off' && kindOf(s?.service) === kind);

  let address = $state('');
  let key = $state('');
  let replacing = $state(false);
  let port = $state('');
  let portFor = $state<LocalAi['service']>('ollama');
  /** What went wrong, by the field it belongs to. */
  let wrong = $state<{ at: 'choice' | 'address' | 'key' | 'port' | 'model' | 'see'; text: string } | null>(null);
  let busy = $state(false);

  const show = (at: NonNullable<typeof wrong>['at'], p: ChatProblem | null) => {
    wrong = p ? { at, text: p.text } : null;
    return !p;
  };

  onMount(async () => {
    await chat.load();
    if (isLocal(s?.service)) void chat.findLocal();
    if (s?.service && (s.service !== 'claude' || s.hasKey)) void chat.loadModels();
  });

  // The address box follows the address in use, also when another window changes it.
  const used = $derived(s?.service === 'other' ? s.address : null);
  $effect(() => {
    if (used !== null) address = used;
  });
  /** Another address is typed than the one in use: a key typed now would be for the wrong one. */
  const pending = $derived(used !== null && address.trim() !== used);
  /** Where a key typed here goes. One typed for another place doesn't stay in the box. */
  const place = $derived(s?.service ? { service: s.service, address: s.address } : null);
  const placeKey = $derived(`${s?.service} ${s?.address} ${pending}`);
  $effect(() => {
    void placeKey;
    key = '';
    replacing = false;
  });

  async function pick(k: Kind) {
    wrong = null;
    key = '';
    replacing = false;
    wanted = k;
    if (k === 'local') {
      const found = (await chat.findLocal()).filter((x) => x.running);
      if (wanted !== 'local' || isLocal(s?.service)) return;
      const one = found.find((x) => x.service === chat.lastLocal) ?? found[0];
      if (one) await use(one);
      // Off until one is found: the AI that was in use before is not what was chosen now.
      else show('choice', await chat.choose({ service: null }));
      return;
    }
    if (k === 'other') {
      // Works at once when there was an address before.
      if (await chat.choose({ service: 'other' })) await chat.choose({ service: null });
      if (wanted === 'other') {
        address = s?.service === 'other' ? (s.address ?? '') : '';
        if (s?.service === 'other') void chat.loadModels();
      }
      return;
    }
    if (show('choice', await chat.choose({ service: k === 'claude' ? 'claude' : null })) && k === 'claude' && s?.hasKey) void chat.loadModels();
  }

  /** Uses a program at the port where it was found, or at the one typed. */
  async function use({ service, port }: { service: LocalAi['service']; port: number | string }, at: 'choice' | 'port' = 'choice') {
    busy = true;
    const ok = show(at, await chat.choose({ service, address: String(port) }));
    if (ok) await firstModel();
    busy = false;
    return ok;
  }

  /** With only one model to choose from there is nothing to choose. In Unsloth that's the loaded one. */
  async function firstModel() {
    if (await chat.loadModels()) return;
    const good = chat.models.filter(fits);
    const ready = good.filter((m) => m.loaded);
    const one = good.length === 1 ? good[0] : s?.service === 'unsloth' && ready.length === 1 ? ready[0] : null;
    if (s && !s.model && one) show('model', await chat.pick(one));
  }

  async function pickModel(e: Event & { currentTarget: HTMLSelectElement }) {
    const select = e.currentTarget;
    const m: ChatModel | undefined = models.find((x) => x.id === select.value);
    // The list goes back to the model that is still in use.
    if (m && !show('model', await chat.pick(m))) select.value = model && fits(model) ? model.id : '';
  }

  async function savePort(e: SubmitEvent) {
    e.preventDefault();
    if (!(await use({ service: portFor, port: port.trim() }, 'port'))) return;
    port = '';
    await chat.findLocal();
  }
  async function usualPort(service: LocalAi['service']) {
    if (await use({ service, port: USUAL_PORT[service] })) await chat.findLocal();
  }
  async function useFound(x: LocalAi) {
    if (await use(x)) await chat.findLocal();
  }
  async function setSee(on: boolean) {
    show('see', await chat.setSee(on));
  }

  async function saveAddress(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    if (show('address', await chat.choose({ service: 'other', address }))) {
      address = s?.address ?? '';
      wanted = null;
      await firstModel();
    }
    busy = false;
  }

  async function saveKey(e: SubmitEvent) {
    e.preventDefault();
    if (!place || pending) return;
    busy = true;
    try {
      const ok = show('key', await chat.saveKey(key, place));
      if (ok) replacing = false;
    } finally {
      // Whatever came of it, the key doesn't stay on the page.
      key = '';
      busy = false;
    }
    // Asking for the models also shows whether the key works.
    if (!wrong) await firstModel();
  }

  async function removeKey() {
    if (place) show('key', await chat.removeKey(place));
    replacing = false;
  }

  const list = $derived(chat.list?.service === s?.service ? chat.list : null);
  const models = $derived(chat.models.filter(fits));
  const model = $derived(chat.models.find((m) => m.id === s?.model));
  /** Whether the list is the service's own, not the three Claude models everyone gets. */
  const asked = $derived(!!list?.models.length);
  const host = $derived(s?.service ? serviceName(s.service, s.address) : '');
  const thisPc = $derived(s?.service === 'other' && onThisPc(s.address));
  const keyName = $derived(s?.service === 'lmstudio' ? 'Token' : 'Key');
  /** LM Studio only has a token when its user asked for one. */
  const wantsKey = $derived(s?.service === 'claude' || s?.service === 'other' || s?.service === 'unsloth' || (s?.service === 'lmstudio' && (s.hasKey || [list?.problem, chat.local?.find((x) => x.service === 'lmstudio')?.problem].some((p) => p?.kind === 'noKey' || p?.kind === 'wrongKey'))));
  /** There are no models to show before there is a key. Unsloth can be set to work without one. */
  const keyFirst = $derived(!s?.hasKey && (s?.service === 'claude' || (s?.service === 'unsloth' && list?.problem?.kind === 'noKey')));
  const found = $derived(chat.local?.filter((x) => x.running) ?? []);
  const missing = $derived(chat.local?.filter((x) => !x.running) ?? []);
  $effect(() => {
    if (missing.length === 1) portFor = missing[0].service;
  });

  const box = 'flex flex-col gap-3 rounded-xl bg-muted/50 p-3 ring-1 ring-foreground/5';
  const field = 'h-8 min-w-0 rounded-lg border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-popover';
</script>

{#snippet problem(text: string)}
  <p class="m-0 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive" role="alert">{text}</p>
{/snippet}

<section class="flex flex-col gap-3" aria-labelledby="chat-settings-title">
  <div>
    <h4 class="m-0 text-sm font-medium" id="chat-settings-title">AI in the editor</h4>
    <p class="m-0 mt-0.5 text-xs text-muted-foreground">Say what your theme should look like in the AI panel, and the AI you choose here changes it.</p>
  </div>

  <fieldset class="m-0 flex min-w-0 flex-col gap-0.5 rounded-xl border-0 bg-muted/50 p-1.5 ring-1 ring-foreground/5">
    <legend class="sr-only">Which AI</legend>
    {#each KINDS as k (k.id)}
      <label class="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring/50">
        <input type="radio" name="chat-ai" class="mt-0.5 size-4 shrink-0 accent-primary outline-none" value={k.id} checked={kind === k.id} disabled={!s} aria-labelledby="chat-name-{k.id}" aria-describedby="chat-kind-{k.id}" onchange={() => pick(k.id)} />
        <span class="flex min-w-0 flex-col">
          <span class="text-sm" id="chat-name-{k.id}">{k.name}</span>
          <span class="text-xs text-muted-foreground" id="chat-kind-{k.id}">{k.help}</span>
        </span>
      </label>
    {/each}
  </fieldset>
  {#if wrong?.at === 'choice'}{@render problem(wrong.text)}{:else if !s && chat.problem}{@render problem(chat.problem.text)}{/if}

  {#if kind === 'local'}
    <div class={box}>
      <div class="flex items-center justify-between gap-3">
        <span class="text-sm">AI programs on this PC</span>
        <Button variant="outline" size="sm" disabled={chat.looking || busy} onclick={() => pick('local')}>{#if chat.looking}<Spinner data-icon="inline-start" role="presentation" aria-hidden="true" />Looking…{:else}<RotateCwIcon data-icon="inline-start" />Look again{/if}</Button>
      </div>
      {#if chat.local}
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each chat.local as x (x.service)}
            {@const usual = x.port === USUAL_PORT[x.service]}
            {@const mine = inUse && s?.service === x.service}
            {@const back = !usual && (mine || !inUse)}
            {@const set = mine ? portOf(x.service, s!.address) : x.port}
            <li class="flex min-h-7 items-center justify-between gap-3 text-xs">
              <span class="min-w-0">
                <span class="text-sm">{serviceName(x.service, null)}</span> <span class="text-muted-foreground">{x.running ? (set !== x.port ? `is running on port ${x.port}, not on ${set}` : usual ? 'is running' : `is running on port ${x.port}`) : (x.problem?.text ?? (usual ? 'isn’t running, or uses another port' : `isn’t running on port ${x.port}`))}{back ? '.' : ''}</span>
                {#if back}<button type="button" class="rounded text-foreground underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50" disabled={busy} onclick={() => usualPort(x.service)}>Go back to {USUAL_PORT[x.service]}</button>{/if}
              </span>
              {#if mine && set === x.port}
                <span class="flex shrink-0 items-center gap-1 text-foreground"><CheckIcon class="size-3.5 text-ok" />In use</span>
              {:else if x.running}
                <Button variant="outline" size="sm" class="shrink-0" disabled={busy} onclick={() => useFound(x)} aria-label="Use {serviceName(x.service, null)}">Use this</Button>
              {/if}
            </li>
          {/each}
        </ul>
        {#if !found.length}
          <p class="m-0 text-xs text-muted-foreground">Start Ollama, Unsloth, or LM Studio with its local server on, then look again. {inUse ? '' : 'Until then the AI panel is off.'}</p>
        {/if}
        {#if missing.length}
          <form class="flex flex-wrap items-center gap-2 text-xs" onsubmit={savePort}>
            <label for="chat-port" class="text-muted-foreground">It uses another port:</label>
            <select class={field} aria-label="Program" bind:value={portFor}>
              {#each missing as x (x.service)}<option value={x.service}>{serviceName(x.service, null)}</option>{/each}
            </select>
            <Input id="chat-port" class="w-20" inputmode="numeric" maxlength={5} placeholder={String(USUAL_PORT[portFor])} bind:value={port} />
            <Button type="submit" variant="outline" size="sm" disabled={busy || !port.trim()}>Use port</Button>
          </form>
          {#if wrong?.at === 'port'}{@render problem(wrong.text)}{/if}
        {/if}
      {/if}
    </div>
  {:else if kind === 'other'}
    <form class={box} onsubmit={saveAddress}>
      <label for="chat-address" class="text-sm">Address</label>
      <div class="flex gap-2">
        <Input id="chat-address" class="flex-1" placeholder="https://example.com/v1" autocomplete="off" spellcheck={false} maxlength={300} aria-describedby="chat-address-help" bind:value={address} />
        <Button type="submit" variant="outline" class="shrink-0" disabled={busy || !address.trim() || (inUse && address.trim() === s?.address)}>{inUse && address.trim() === s?.address ? 'In use' : 'Use address'}</Button>
      </div>
      <p class="m-0 text-xs text-muted-foreground" id="chat-address-help">The service’s help calls this the base URL. A key only goes to the address it was saved for.{inUse ? '' : ' Until there is an address, the AI panel is off.'}</p>
      {#if wrong?.at === 'address'}{@render problem(wrong.text)}{/if}
    </form>
  {/if}

  {#if inUse && s?.service}
    <div class={box}>
      {#if pending}
        <p class="m-0 text-xs text-muted-foreground">Still using {host}. Press “Use address” to change to the new address, then you can add its key.</p>
      {:else if wantsKey && place}
        <div class="flex flex-col gap-1.5">
          {#if s.hasKey && !replacing}
            <div class="flex items-center justify-between gap-3">
              <span class="flex min-w-0 items-center gap-1.5 text-sm"><CheckIcon class="size-4 shrink-0 text-ok" /><span class="min-w-0 break-words">{keyName} saved for {placeName(place)}</span></span>
              <span class="flex shrink-0 gap-1.5">
                <Button variant="outline" size="sm" onclick={() => ((replacing = true), (wrong = null))}>Replace</Button>
                <Button variant="outline" size="sm" onclick={removeKey}>Remove</Button>
              </span>
            </div>
          {:else}
            <form class="flex flex-col gap-1.5" onsubmit={saveKey}>
              <label for="chat-key" class="text-sm break-words">{keyName} for {placeName(place)}{thisPc ? ' (if it needs one)' : ''}</label>
              <div class="flex gap-2">
                <Input id="chat-key" type="password" class="flex-1" autocomplete="off" spellcheck={false} maxlength={2000} placeholder={s.service === 'claude' ? 'From console.anthropic.com, under API keys' : s.service === 'unsloth' ? 'Starts with sk-unsloth-' : 'Paste it here'} aria-describedby="chat-key-help" bind:value={key} />
                <Button type="submit" class="shrink-0" disabled={busy || !key.trim()}>Save {keyName.toLowerCase()}</Button>
                {#if replacing}<Button variant="outline" class="shrink-0" onclick={() => ((replacing = false), (key = ''))}>Cancel</Button>{/if}
              </div>
            </form>
          {/if}
          {#if s.service === 'unsloth' && !s.hasKey}
            <p class="m-0 text-xs text-muted-foreground">Unsloth only answers programs that have a key. Make one in Unsloth under Settings > API: it’s shown there once, so copy it straight away.</p>
          {/if}
          <p class="m-0 text-xs text-muted-foreground" id="chat-key-help">Kept in Windows’ own password store, never in a file of this app. It can’t be shown again here, but other programs you run on this Windows account could read it.</p>
          {#if wrong?.at === 'key'}{@render problem(wrong.text)}{/if}
        </div>
      {/if}

      {#if !keyFirst}
        <div class="flex flex-col gap-1.5">
          <label for="chat-model" class="text-sm">Model</label>
          <div class="flex gap-2">
            <select id="chat-model" class="{field} flex-1" value={model && fits(model) ? s.model : ''} disabled={busy || (!models.length && !s.model)} onchange={pickModel}>
              {#if !model || !fits(model)}<option value="" disabled>{s.model ? `${s.model} (${asked ? 'not there any more' : 'not checked yet'})` : 'Choose a model'}</option>{/if}
              {#each models as m (m.id)}<option value={m.id}>{modelLabel(s.service, m)}</option>{/each}
            </select>
            <Button variant="outline" class="shrink-0" disabled={busy || list?.loading} onclick={() => chat.loadModels()}>{#if list?.loading}<Spinner data-icon="inline-start" role="presentation" aria-hidden="true" />{/if}Check</Button>
          </div>
          {#if wrong?.at === 'model'}{@render problem(wrong.text)}{/if}
          {#if s.service === 'unsloth' && model?.loaded === 0 && !list?.loading}
            <p class="m-0 rounded-lg bg-muted px-2.5 py-2 text-xs">This model isn’t loaded in Unsloth yet. Load it there and press Check, or turn on “Switch model by request” in Unsloth under Settings > API, so it’s loaded when you ask something.</p>
          {/if}
          {#if list?.problem}
            {@render problem(list.problem.text)}
          {:else if list && !list.loading && !models.length}
            <p class="m-0 text-xs text-muted-foreground">{list.models.length ? 'None of its models can do this: they need to be able to use tools and to work with at least 8,192 tokens at once.' : `${s.service === 'other' ? 'This service' : host} has no models yet.${isLocal(s.service) ? ' Download one there first, one that can use tools.' : ''}`}</p>
          {:else if list && !list.loading && asked}
            <p class="m-0 flex items-center gap-1 text-xs text-muted-foreground"><CheckIcon class="size-3.5 shrink-0 text-ok" />{host} answers. {models.length} model{models.length === 1 ? '' : 's'} to choose from{list.models.length > models.length ? `, ${list.models.length - models.length} that can’t do this left out` : ''}.</p>
          {/if}
        </div>

        {#if isLocal(s.service)}
          <div class="flex items-center justify-between gap-4">
            <span class="flex flex-col">
              <span class="text-sm" id="chat-actions">Actions</span>
              <span class="text-xs text-muted-foreground">Simple: whole designs, layouts, colors, looks and sounds. Small models do best with that. All also changes single parts, and needs more memory.</span>
            </span>
            <span class="flex h-8 shrink-0 items-center rounded-lg bg-muted p-0.5" role="group" aria-labelledby="chat-actions">
              {#each ['simple', 'all'] as const as a (a)}
                <button type="button" class="h-7 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none {prefs.v.chatActions === a ? 'bg-background text-foreground shadow-elev-1' : 'text-foreground/75 hover:text-foreground'}" aria-pressed={prefs.v.chatActions === a} onclick={() => prefs.set('chatActions', a)}>{a === 'simple' ? 'Simple' : 'All'}</button>
              {/each}
            </span>
          </div>
        {/if}

        <label class="flex items-center justify-between gap-4">
          <span class="flex flex-col">
            <span class="text-sm">See the preview</span>
            <span class="text-xs text-muted-foreground" id="chat-see-help">
              {#if !s.model}
                Choose a model first.
              {:else if chat.sees === false}
                This model can’t look at pictures.
              {:else if chat.sees === null && !s.seePreview}
                ChannelCraft can’t tell whether this model understands pictures.
              {:else if isLocal(s.service)}
                Lets the AI check its work in pictures of the preview. They stay on this PC.
              {:else}
                Sends pictures of the preview to {s.service === 'claude' ? 'Anthropic' : host}, with the names and pictures of your games in them.
              {/if}
            </span>
          </span>
          <Switch aria-label="See the preview" aria-describedby="chat-see-help" disabled={!s.seePreview && chat.sees !== true} bind:checked={() => s.seePreview, (on) => void setSee(on)} />
        </label>
        {#if wrong?.at === 'see'}{@render problem(wrong.text)}{/if}
      {/if}
    </div>

    <div class="flex flex-col gap-1.5 text-xs text-muted-foreground">
      <p class="m-0 text-sm font-medium text-foreground">What is sent, and to whom</p>
      <ul class="m-0 flex list-disc flex-col gap-1 pl-4">
        {#if isLocal(s.service)}
          <li>What you ask and what the AI needs to know of the open theme only go to {host} on this PC.</li>
        {:else}
          <li>What you ask, and the names, texts and settings of the open theme, go to {s.service === 'claude' ? 'Anthropic, the company behind Claude' : thisPc ? `the program at ${host} on this PC` : host}. Pictures of the preview only when you switch that on.</li>
          {#if s.service === 'claude'}
            <li>Anthropic charges your own account for every request. ChannelCraft gets nothing of that. You can set a spending limit in your Anthropic account.</li>
          {:else if !thisPc}
            <li>The service may charge your account for every request.</li>
          {/if}
        {/if}
        <li>The AI can’t save, share or delete anything. Autosave waits while there are unsaved AI changes.</li>
        <li>Pictures, fonts and sounds that a new look needs are put in the theme’s folder straight away, before you save. A new font is downloaded from Google Fonts.</li>
        <li>The chat is not saved. It’s gone when you close the app, and starts over when you ask another AI something.</li>
      </ul>
    </div>
  {/if}
</section>
