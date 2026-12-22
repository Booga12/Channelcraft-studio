<script lang="ts">
  // A 16:9 picture drawn just after the panel around it has appeared (#81). Its place is kept from
  // the start, so nothing moves. `now`: it's in view straight away, so it's drawn at once.
  import type { Snippet } from 'svelte';
  import { soon } from '$lib/soon';

  let { now = false, children }: { now?: boolean; children: Snippet } = $props();
  let due = $state(false);
  $effect(() => {
    if (!now && !due) return soon(() => (due = true));
  });
</script>

{#if now || due}{@render children()}{:else}<div class="place" aria-hidden="true"></div>{/if}

<style>
  .place {
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 4px;
    background: color-mix(in srgb, var(--text) 6%, transparent);
  }
</style>
