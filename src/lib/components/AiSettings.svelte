<script lang="ts">
  // Settings > AI: the AI in the editor (#3, ChatSettings), and below it the connector (#86), which
  // lets an AI app on this PC look at and change the open theme. Off until switched on here. The names "Settings > AI" and "Copy setup" are also in the messages AI apps
  // get (bridge.rs in src-tauri).
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import { Switch } from '$lib/components/ui/switch';
  import { Button } from '$lib/components/ui/button';
  import { ai, copySetup, newCode, setEnabled } from '$lib/ai/connector.svelte';
  import type { AiSetup } from '$lib/api';
  import { ed } from '$lib/editor.svelte';
  import { question } from '$lib/editor/question';
  import { cn } from '$lib/utils';
  import ChatSettings from './ChatSettings.svelte';

  const APPS: { id: AiSetup; name: string; how: string }[] = [
    { id: 'claude-desktop', name: 'Claude Desktop', how: 'In Claude, open Settings > Developer > Edit Config, paste it into that file and save. Then quit Claude completely and open it again.' },
    { id: 'claude-code', name: 'Claude Code', how: 'Paste it into a terminal such as PowerShell and press Enter. The first time it may say there was no “channelcraft” to remove, which is fine. Then start a new Claude Code session.' },
    { id: 'lm-studio', name: 'LM Studio', how: 'In the Program tab, choose Install > Edit mcp.json, paste it there and save.' },
  ];

  let copied = $state<AiSetup | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  async function copy(app: (typeof APPS)[number]) {
    clearTimeout(timer);
    copied = null;
    try {
      await copySetup(app.id);
      copied = app.id;
      timer = setTimeout(() => (copied = null), 4000);
    } catch (e) {
      ed.notify(`Couldn't copy the setup: ${e instanceof Error ? e.message : e}`, 'error');
    }
  }

  async function renew() {
    const go = await question('The setups you copied before stop working. Copy the setup into each AI app again afterwards.', { title: 'Make a new code?', kind: 'warning', okLabel: 'Make a new code', cancelLabel: 'Keep this one' });
    if (go && (await newCode())) ed.notify('New code made. Copy the setup into your AI apps again.');
  }
</script>

<div class="ui-new flex flex-col gap-4">
  <div>
    <h3 class="m-0 text-sm font-semibold">AI</h3>
    <p class="m-0 mt-1 text-xs text-muted-foreground">Let AI change your theme: from a panel in the editor, or from an AI app you already use. Both are off until you turn them on.</p>
  </div>

  <ChatSettings />

  <div class="mt-1 border-t pt-4">
    <h4 class="m-0 text-sm font-medium">Let another AI app work here</h4>
    <p class="m-0 mt-0.5 text-xs text-muted-foreground">Ask an AI app such as Claude Desktop to change your theme, and watch it happen here.</p>
  </div>

  <label class="flex items-center justify-between gap-4 rounded-xl bg-muted/50 p-3 ring-1 ring-foreground/5">
    <span class="flex flex-col">
      <span class="text-sm font-medium">Let AI apps on this PC work on the open theme</span>
      <span class="text-xs text-muted-foreground">Only apps you give the setup below can connect.</span>
    </span>
    <Switch aria-label="Let AI apps on this PC work on the open theme" bind:checked={() => ai.enabled, (on) => void setEnabled(on)} />
  </label>

  {#if ai.problem}
    <p class="m-0 rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">{ai.problem}</p>
  {/if}

  <div class="flex flex-col gap-1.5 text-xs text-muted-foreground">
    <p class="m-0 text-sm font-medium text-foreground">What an AI app can and can't do</p>
    <ul class="m-0 flex list-disc flex-col gap-1 pl-4">
      <li>It can see the open theme and the preview, including the names and pictures of games shown there. If the AI app works online, what it sees is sent to the company behind it.</li>
      <li>It can change the look and add or hide parts. You can undo every change, and History marks them “AI”.</li>
      <li>It can't save, share or delete anything. Autosave waits while there are unsaved AI changes.</li>
      <li>Pictures, fonts and sounds that a new look needs are put in the theme's folder straight away, before you save.</li>
    </ul>
  </div>

  <div class={cn('flex flex-col gap-3 transition-opacity duration-200', !ai.enabled && 'opacity-45')} inert={!ai.enabled}>
    <div class="flex items-baseline justify-between gap-3">
      <h5 class="m-0 text-sm font-medium">Connect an AI app</h5>
      <span class="text-xs text-muted-foreground" aria-live="polite">{!ai.enabled ? '' : ai.names.length ? `Connected now: ${ai.names.join(', ')}` : 'Nothing connected yet'}</span>
    </div>
    <ul class="m-0 flex list-none flex-col gap-3 rounded-xl bg-muted/50 p-3 ring-1 ring-foreground/5">
      {#each APPS as app (app.id)}
        <li class="flex items-center justify-between gap-4">
          <span class="flex flex-col">
            <span class="text-sm">{app.name}</span>
            <span class="text-xs text-muted-foreground" id="ai-how-{app.id}">{app.how}</span>
          </span>
          <Button variant="outline" size="sm" class="w-28 shrink-0" aria-label="Copy setup for {app.name}" aria-describedby="ai-how-{app.id}" onclick={() => copy(app)}>
            {#if copied === app.id}<CheckIcon data-icon="inline-start" class="text-ok" />Copied{:else}<CopyIcon data-icon="inline-start" />Copy setup{/if}
          </Button>
        </li>
      {/each}
    </ul>
    <span class="sr-only" role="status">{copied ? `Setup for ${APPS.find((a) => a.id === copied)?.name} copied` : ''}</span>
    <p class="m-0 text-xs text-muted-foreground">Is there already text in that Claude Desktop or LM Studio file? Don't replace it: add only the “channelcraft” part, inside “mcpServers”.</p>
    <p class="m-0 text-xs text-muted-foreground">After an update of ChannelCraft Studio, restart your AI app so it connects again. In Claude Code you can also type /mcp and choose Reconnect.</p>

    <div class="flex items-center justify-between gap-4">
      <span class="flex flex-col">
        <span class="text-sm">Code</span>
        <span class="text-xs text-muted-foreground">The setup has a secret code in it, so don't share it. If someone else saw it, make a new one.</span>
      </span>
      <Button variant="outline" size="sm" class="shrink-0" onclick={renew}><KeyRoundIcon data-icon="inline-start" />Make a new code</Button>
    </div>
  </div>
</div>
