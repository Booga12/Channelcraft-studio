<script lang="ts">
  // The theme's saved versions (#78), at the top of the History panel.
  import { question as ask } from '$lib/editor/question';
  import { revealItemInDir } from '@tauri-apps/plugin-opener';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import { Button } from '$lib/components/ui/button';
  import { ed } from '$lib/editor.svelte';
  import { api, type VersionInfo } from '$lib/api';
  import { fileSize, whenMs } from '$lib/friendly';

  let versions = $state.raw<VersionInfo[] | null>(null);
  let error = $state('');
  let keepButton = $state<HTMLElement | null>(null);

  $effect(() => {
    const dir = ed.project?.dir;
    void ed.versionsRev;
    if (!dir) return;
    let stale = false;
    api
      .listVersions(dir)
      .then((v) => {
        if (!stale) ((versions = v ?? []), (error = ''));
      })
      .catch((e) => {
        if (!stale) ((versions = []), (error = String(e)));
      });
    return () => (stale = true);
  });

  const total = $derived((versions ?? []).reduce((n, v) => n + v.size, 0));

  async function back(v: VersionInfo) {
    const changes = ed.dirtyCount ? ', with your unsaved changes,' : '';
    const ok = await ask(`The whole theme goes back to ${whenMs(v.created)}. Files added since then are removed from the theme.\n\nThe theme as it is now${changes} is kept first as “Before going back”.`, {
      title: `Go back to “${v.name}”?`,
      kind: 'warning',
      okLabel: 'Go back',
      cancelLabel: 'Cancel',
    });
    if (ok) await ed.goBack(v.path, `“${v.name}”`);
  }

  async function remove(v: VersionInfo) {
    const only = v.unsaved ? '\n\nIt holds changes that were never saved in the theme.' : '';
    const ok = await ask(`Delete “${v.name}” from ${whenMs(v.created)}?\n\nIt goes to the Windows Recycle Bin.${only}`, { title: 'Delete version', kind: 'warning', okLabel: 'Delete', cancelLabel: 'Cancel' });
    if (!ok) return;
    try {
      await api.deleteVersion(v.id);
      // The next design can't lean on a version that is gone.
      ed.uncover();
      // The row goes, and the button that was focused with it.
      keepButton?.focus();
      ed.notify(`“${v.name}” was moved to the Recycle Bin.`);
    } catch (e) {
      ed.notify(String(e), 'error');
    }
    ed.versionsRev++;
  }
</script>

<section aria-labelledby="versions-h">
  <h3 id="versions-h">Saved versions</h3>
  <Button bind:ref={keepButton} variant="outline" size="sm" class="w-full" disabled={ed.busy} onclick={() => (ed.versionDialog = { mode: 'keep' })}>Keep this version…</Button>
  {#if error}
    <p class="err">{error}</p>
  {:else if versions && !versions.length}
    <p class="faint">No versions yet. Keep one before a big change, and you can come back to it any time.</p>
  {:else if versions}
    <ul>
      {#each versions as v (v.id)}
        <li>
          <div class="info">
            <strong title={v.name}>{v.name}</strong>
            <small>{whenMs(v.created)} · {fileSize(v.size)}</small>
            {#if v.kind !== 'named' || v.unsaved}
              <span class="tags">
                {#if v.kind !== 'named'}<span class="tag">Automatic</span>{/if}
                {#if v.unsaved}<span class="tag" title="It holds changes that weren't saved in the theme at the time">With unsaved changes</span>{/if}
              </span>
            {/if}
          </div>
          <Button variant="outline" size="xs" disabled={ed.busy} aria-label="Go back to {v.name}, {whenMs(v.created)}" onclick={() => back(v)}>Go back</Button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="ghost" size="icon-xs" aria-label="More for {v.name}, {whenMs(v.created)}"><EllipsisIcon /></Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="w-52">
              <DropdownMenu.Item onSelect={() => (ed.versionDialog = { mode: 'rename', version: v })}>Rename…</DropdownMenu.Item>
              <DropdownMenu.Item onSelect={() => (ed.versionDialog = { mode: 'theme', version: v })}>Open as a new theme…</DropdownMenu.Item>
              <DropdownMenu.Item onSelect={() => revealItemInDir(v.path)}>Show in folder</DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.Item variant="destructive" onSelect={() => remove(v)}>Delete…</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </li>
      {/each}
    </ul>
  {/if}
  <p class="faint foot">
    {#if versions?.length}<span>{versions.length === 1 ? '1 version uses' : `${versions.length} versions use`} {fileSize(total)}</span>{/if}
    <button class="link" onclick={() => (ed.showRestore = true)}>Older backups…</button>
    <button class="link" onclick={() => (ed.versionDialog = { mode: 'others' })}>Versions from other themes…</button>
  </p>
</section>

<style>
  section {
    display: grid;
    gap: 8px;
    padding: 10px 12px 12px;
    border-bottom: 1px solid var(--line);
  }
  h3 {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
  }
  p {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.45;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
  }
  li {
    display: grid;
    grid-template-columns: 1fr auto auto;
    gap: 4px;
    align-items: center;
    padding: 6px 0;
  }
  .info {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  strong {
    font-size: 12.5px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    color: var(--text-faint);
    font-size: 11px;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tag {
    border-radius: 4px;
    background: color-mix(in srgb, var(--text) 9%, transparent);
    color: var(--text-dim);
    padding: 1px 5px;
    font-size: 10.5px;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
  }
  .foot span {
    flex-basis: 100%;
  }
  .link {
    padding: 0;
    background: none;
    color: var(--text-dim);
    text-decoration: underline;
    font-size: inherit;
  }
  .link:hover {
    color: var(--text);
  }
  .err {
    color: var(--danger);
  }
</style>
