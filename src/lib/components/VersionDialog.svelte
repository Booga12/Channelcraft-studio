<script lang="ts">
  // The small windows of saved versions (#78): keep this version, rename one, make a new theme
  // from one, and the versions that came from other themes.
  import { tick } from 'svelte';
  import AppDialog from './AppDialog.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { ed } from '$lib/editor.svelte';
  import { api, type VersionInfo } from '$lib/api';
  import { fileSize, whenMs } from '$lib/friendly';

  const request = ed.versionDialog!;
  let mode = $state(request.mode);
  let version = $state.raw<VersionInfo | undefined>(request.version);
  const suggest = (v: VersionInfo) => `${v.theme} (version)`.replace(/[\\/:*?"<>|]/g, '');
  let name = $state(request.mode === 'keep' ? whenMs(Date.now()) : request.mode === 'rename' ? request.version!.name : request.version ? suggest(request.version) : '');
  let working = $state(false);
  let error = $state('');
  let field = $state<HTMLInputElement | null>(null);
  let size = $state<number | null>(null);
  let others = $state.raw<VersionInfo[] | null>(null);

  const dir = ed.project?.dir ?? '';
  if (request.mode === 'keep') api.versionSize(dir).then((n) => (size = n || null)).catch(() => {});
  if (request.mode === 'others') api.listOtherVersions(dir).then((v) => (others = v ?? [])).catch((e) => ((others = []), (error = String(e))));

  const TEXT = {
    keep: { title: 'Keep this version', button: 'Keep', busy: 'Keeping…' },
    rename: { title: 'Rename version', button: 'Rename', busy: 'Renaming…' },
    theme: { title: 'Open as a new theme', button: 'Make theme', busy: 'Making the theme…' },
    others: { title: 'Versions from other themes', button: '', busy: '' },
  };
  const text = $derived(TEXT[mode]);

  const close = () => (ed.versionDialog = null);

  function pick(v: VersionInfo) {
    version = v;
    name = suggest(v);
    error = '';
    mode = 'theme';
  }

  async function go() {
    if (working || !name.trim()) return;
    working = true;
    error = '';
    try {
      if (mode === 'keep') await ed.keepVersion(name);
      else if (mode === 'rename') {
        await api.renameVersion(version!.id, name);
        ed.versionsRev++;
      } else await ed.versionAsTheme(version!.id, name);
      close();
    } catch (e) {
      error = String(e);
    } finally {
      working = false;
    }
    // It didn't work: back to the name, to change it or try again.
    if (error) {
      await tick();
      field?.focus();
    }
  }
</script>

<AppDialog title={text.title} onclose={close} busy={working} class="sm:max-w-md">
  {#snippet footer()}
    {#if mode === 'others'}
      <Button variant="outline" onclick={close}>Close</Button>
    {:else}
      <Button variant="outline" onclick={close} disabled={working}>Cancel</Button>
      <Button onclick={go} disabled={working || !name.trim()}>{working ? text.busy : text.button}</Button>
    {/if}
  {/snippet}

  {#if mode === 'others'}
    <div class="ui-new flex flex-col gap-3">
      <p class="text-sm text-muted-foreground">These came from themes in other folders, or from themes that were renamed or deleted. Each one can be opened as a new theme.</p>
      {#if others === null}
        <p class="text-sm">Looking for versions…</p>
      {:else if !others.length && !error}
        <p class="text-sm">There are none.</p>
      {/if}
      {#each others ?? [] as v (v.id)}
        <div class="flex items-center gap-3 rounded-lg border px-3 py-2">
          <div class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-sm font-medium" title={v.name}>{v.name}</span>
            <span class="truncate text-xs text-muted-foreground">{v.theme} · {whenMs(v.created)} · {fileSize(v.size)}</span>
          </div>
          <Button variant="outline" size="sm" aria-label="Open {v.name} as a new theme" onclick={() => pick(v)}>Open as a new theme…</Button>
        </div>
      {/each}
    </div>
  {:else}
    <form class="ui-new flex flex-col gap-3" onsubmit={(e) => (e.preventDefault(), go())}>
      <label class="flex flex-col gap-1.5 text-sm font-medium">
        {mode === 'theme' ? 'Name of the new theme' : 'Name'}
        <!-- svelte-ignore a11y_autofocus -->
        <Input bind:ref={field} bind:value={name} maxlength={80} autofocus readonly={working} onfocus={(e) => e.currentTarget.select()} />
      </label>
      <p class="text-xs text-muted-foreground">
        {#if mode === 'keep'}
          Keeps the whole theme as it is now{ed.dirtyCount ? ', with unsaved changes' : ''}.{size ? ` About ${fileSize(size)}.` : ''}
        {:else if mode === 'rename'}
          {version?.kind === 'named' ? 'Only the name changes.' : 'A version you name yourself is never deleted by the app.'}
        {:else}
          Makes a separate theme from “{version?.name}”. The theme you have open isn't changed.
        {/if}
      </p>
    </form>
  {/if}
  {#if error}<p class="ui-new mt-3 text-sm text-destructive" role="alert">{error}</p>{/if}
</AppDialog>
