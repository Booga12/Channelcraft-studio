<script lang="ts">
  // "Goes well with…" (#63): under the design cards, a moving background, menu song, scroll sound
  // and motion feel that suit the theme's design, each one click away (or all at once, one undo
  // step). "Other ideas" moves every row on to its next match. Folds to one line, remembered.
  import { onDestroy } from 'svelte';
  import PlayIcon from '@lucide/svelte/icons/play';
  import SquareIcon from '@lucide/svelte/icons/square';
  import { ed } from '$lib/editor.svelte';
  import { prefs } from '$lib/prefs.svelte';
  import type { Design } from '$lib/theme/designs';
  import { MOTION_FEELS } from '$lib/theme/depth';
  import { MOVING_BGS } from '$lib/theme/movingBg';
  import { MUSIC, SCROLL_SOUNDS, wavBytes, type SoundPreset } from '$lib/theme/sounds';
  import { moodWords, suggestionsFor } from '$lib/theme/moods';
  import Icon from './Icon.svelte';
  import { movingThumb, TH, TW } from './movingThumb';

  let { design }: { design: Design } = $props();

  const s = $derived(suggestionsFor(design));
  /** How many times "Other ideas" was pressed (for this design). */
  let turn = $state(0);
  let lastDesign = '';
  $effect.pre(() => {
    if (design.id !== lastDesign) {
      lastDesign = design.id;
      turn = 0;
    }
  });
  const at = <T,>(list: T[]) => (list.length ? list[turn % list.length] : null);
  const moving = $derived(at(s.moving));
  const song = $derived(MUSIC.find((m) => m.id === at(s.songs)) ?? null);
  const sound = $derived(SCROLL_SOUNDS.find((m) => m.id === at(s.sounds)) ?? null);
  const motion = $derived(s.motion);
  const colours = $derived(ed.designColours());

  const usedMoving = $derived(!!moving && ed.movingBg() === moving);
  const usedSong = $derived(!!song && ed.themeMusic()?.preset === song.id);
  const usedSound = $derived(!!sound && ed.themeScrollSound()?.preset === sound.id);
  const usedMotion = $derived(ed.motionFeel === motion);
  const count = $derived([moving, song, sound, motion].filter(Boolean).length);

  let busy = $state(false);
  async function run(fn: () => Promise<unknown> | unknown) {
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  // ---- listening ----
  const audio = typeof Audio !== 'undefined' ? new Audio() : null;
  let playing = $state<string | null>(null);
  const urls = new Map<string, string>();
  audio?.addEventListener('ended', () => (playing = null));
  audio?.addEventListener('play', () => (ed.panelSoundPlaying = true));
  audio?.addEventListener('pause', () => (ed.panelSoundPlaying = false));
  audio?.addEventListener('ended', () => (ed.panelSoundPlaying = false));
  function listen(x: SoundPreset) {
    if (!audio) return;
    if (playing === x.id) {
      audio.pause();
      playing = null;
      return;
    }
    let u = urls.get(x.id);
    if (!u) urls.set(x.id, (u = URL.createObjectURL(new Blob([wavBytes(x.make()) as BlobPart], { type: 'audio/wav' }))));
    audio.src = u;
    audio.currentTime = 0;
    audio.play().then(
      () => (playing = x.id),
      () => ed.notify('This sound can’t be played here. RetroBat may still play it.', 'error'),
    );
  }
  onDestroy(() => {
    audio?.pause();
    ed.panelSoundPlaying = false;
    for (const u of urls.values()) URL.revokeObjectURL(u);
  });

  const label = (id: string | null) => MOVING_BGS.find((b) => b.id === id)?.label ?? '';
</script>

{#snippet use(inUse: boolean, fn: () => Promise<unknown> | unknown, what: string)}
  {#if inUse}
    <span class="in"><Icon name="check" size={12} /> In use</span>
  {:else}
    <button class="secondary small" disabled={busy} onclick={() => run(fn)} aria-label="Use {what}">Use</button>
  {/if}
{/snippet}

{#if prefs.v.suggestionsFolded}
  <button class="folded" onclick={() => prefs.set('suggestionsFolded', false)} aria-expanded="false">
    <Icon name="chevronRight" size={12} />Suggestions ({count})
  </button>
{:else}
  <div class="box" data-suggestions>
    <div class="top">
      <b>Goes well with {design.label}</b>
      <button class="link small" onclick={() => prefs.set('suggestionsFolded', true)} aria-expanded="true">Hide</button>
    </div>
    {#if s.moods.length}<p class="why">Picked because it's {moodWords(s.moods)}.</p>{/if}

    {#if moving}
      <div class="row">
        <span class="what">Moving background</span>
        <canvas class="thumb" width={TW} height={TH} use:movingThumb={{ id: moving, p: colours, now: true }} title="Point at it to see it move"></canvas>
        <span class="name">{label(moving)}</span>
        {@render use(usedMoving, () => ed.setMovingBg(moving), label(moving))}
      </div>
    {/if}
    {#if song}
      <div class="row">
        <span class="what">Menu music</span>
        <button class="play" onclick={() => listen(song)} aria-label={playing === song.id ? `Stop ${song.label}` : `Listen to ${song.label}`} title={playing === song.id ? 'Stop' : 'Listen'}>
          {#if playing === song.id}<SquareIcon size={12} />{:else}<PlayIcon size={12} />{/if}
        </button>
        <span class="name">{song.label}</span>
        {@render use(usedSong, () => ed.setMusic({ preset: song.id }), song.label)}
      </div>
    {/if}
    {#if sound}
      <div class="row">
        <span class="what">Scroll sound</span>
        <button class="play" onclick={() => listen(sound)} aria-label={playing === sound.id ? `Stop ${sound.label}` : `Listen to ${sound.label}`} title={playing === sound.id ? 'Stop' : 'Listen'}>
          {#if playing === sound.id}<SquareIcon size={12} />{:else}<PlayIcon size={12} />{/if}
        </button>
        <span class="name">{sound.label}</span>
        {@render use(usedSound, () => ed.setScrollSound({ preset: sound.id }), sound.label)}
      </div>
    {/if}
    <div class="row">
      <span class="what">Motion</span>
      <span></span>
      <span class="name" title={MOTION_FEELS[motion].help}>{MOTION_FEELS[motion].label}</span>
      {@render use(usedMotion, () => ed.setMotionFeel(motion), `${MOTION_FEELS[motion].label} motion`)}
    </div>

    <div class="tools">
      <button class="secondary small" disabled={busy || (usedMoving && usedSong && usedSound && usedMotion)} onclick={() => run(() => ed.useSuggestions({ moving, song: song?.id, sound: sound?.id, motion }))}>Use all</button>
      <button class="ghost small" disabled={busy} onclick={() => turn++} title="Show the next good match in every row">Other ideas</button>
    </div>
  </div>
{/if}

<style>
  .box {
    margin: 10px 0 4px;
    padding: 8px 8px 4px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
  }
  .top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
  }
  .why {
    margin: 2px 0 6px;
    font-size: 11px;
    color: var(--text-faint);
  }
  .row {
    display: grid;
    grid-template-columns: 92px 40px minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 2px 0;
    border-top: 1px solid var(--line);
    font-size: 11.5px;
  }
  .what {
    color: var(--text-dim);
    font-size: 11px;
  }
  .name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .thumb {
    width: 40px;
    height: 22.5px;
    border-radius: 3px;
    display: block;
  }
  .play {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 50%;
  }
  .in {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--brand);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .tools {
    display: flex;
    gap: 6px;
    margin: 6px 0 4px;
  }
  .folded {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 10px 0 4px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-dim);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .folded:hover {
    color: var(--text);
  }
</style>
