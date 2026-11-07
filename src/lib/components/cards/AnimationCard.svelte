<script lang="ts">
  // Animations as tiles that move when you point at them, with a speed, a start time (so parts
  // come in one after another) and "use on all".
  import { untrack } from 'svelte';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import PlayIcon from '@lucide/svelte/icons/play';
  import { ed } from '$lib/editor.svelte';
  import { ANIMATIONS, entranceDelay, EXITS, exitOf, misplayed, presetOf, screenOf, STILL_TYPES, tuningOf, type AnimPreset } from '$lib/theme/animations';
  import { animDemo, DELAYS, exitDemo, delayName, SPEEDS, speedName } from '$lib/theme/simpleProps';
  import type { ResolvedElement } from '$lib/theme/resolver';
  import Card from './Card.svelte';
  import Seg from './Seg.svelte';

  let { el }: { el: ResolvedElement } = $props();

  const screen = $derived(screenOf(ed.view));
  const id = $derived(presetOf(el, screen));
  const tuning = $derived(tuningOf(el, screen));
  const still = $derived(STILL_TYPES.has(el.type));
  const wontPlay = $derived(misplayed(el, screen) && !!tuning);
  const exitId = $derived(exitOf(el));
  type Group = AnimPreset['kind'];
  const GROUPS: { id: Group; label: string }[] = [
    { id: 'entrance', label: 'Comes in' },
    { id: 'combo', label: 'Then moves' },
    { id: 'loop', label: 'Keeps moving' },
  ];
  let group = $state<Group>('entrance');
  $effect(() => {
    el.name;
    group = untrack(() => tuning?.preset.kind ?? 'entrance');
  });
  const tiles = $derived(ANIMATIONS.filter((a) => a.kind === group));
  const speed = $derived(tuning ? speedName(tuning.speed) : 'normal');
  const delay = $derived(tuning ? delayName(entranceDelay(tuning)) : 'now');
  const kindWord = $derived(['text', 'datetime', 'clock'].includes(el.type) ? 'texts' : el.type === 'image' || el.type === 'video' ? 'pictures' : 'parts like this');

  const shown = $derived(still ? tiles.filter((a) => a.kind === 'entrance') : tiles);
  // The tiles are one Tab stop (the chosen one, or "None"); the arrow keys move round the grid and
  // Enter or Space picks.
  const stop = $derived(id && shown.some((a) => a.id === id) ? id : '');
  function rove(e: KeyboardEvent) {
    const me = e.currentTarget as HTMLElement;
    const items = [...me.parentElement!.querySelectorAll<HTMLElement>(':scope > button')];
    const i = items.indexOf(me);
    const n = items.length;
    const cols = Math.max(1, items.filter((b) => b.offsetTop === items[0].offsetTop).length);
    const k = e.key;
    const j = k === 'ArrowRight' ? i + 1 : k === 'ArrowLeft' ? i - 1 : k === 'ArrowDown' ? i + cols : k === 'ArrowUp' ? i - cols : k === 'Home' ? 0 : k === 'End' ? n - 1 : null;
    if (j === null) return;
    // Kept from the editor's own arrow keys (they move the selected part).
    e.preventDefault();
    e.stopPropagation();
    items[Math.min(n - 1, Math.max(0, j))].focus();
  }

  function pick(a: AnimPreset | null) {
    ed.setAnimation(el.name, a?.id ?? null);
  }
  function setSpeed(s: (typeof SPEEDS)[number]['id']) {
    if (!tuning) return;
    ed.tuneAnimation(el.name, tuning.amount, SPEEDS.find((x) => x.id === s)!.speed);
  }
  function all() {
    const n = ed.animateAllLike(el.name);
    ed.notify(n ? `All ${n} ${kindWord} on this screen now use it, one after another from the top. Ctrl+Z to undo.` : `There are no other ${kindWord} on this screen to give it to.`);
  }
</script>

<Card id="animation" title="Animation" icon={SparklesIcon} summary={id === 'custom' ? 'From the theme' : (tuning?.preset.label ?? '')}>
  {#if !still}
    <Seg label="Kind of animation" options={GROUPS} value={group} onpick={(g) => (group = g)} />
  {/if}
  <div class="tiles motion-ok">
    <button class:on={!id} aria-current={!id ? 'true' : undefined} tabindex={stop === '' ? 0 : -1} onclick={() => pick(null)} onkeydown={rove}><span class="demo none"></span>None</button>
    {#each shown as a (a.id)}
      <button class:on={id === a.id} aria-current={id === a.id ? 'true' : undefined} tabindex={stop === a.id ? 0 : -1} title={a.help} onclick={() => pick(a)} onkeydown={rove}><span class="demo {animDemo(a.id)}"></span>{a.label}</button>
    {/each}
  </div>
  {#if id === 'custom'}<p class="note">This part has its own animation from the theme. Picking one here replaces it.</p>{/if}
  {#if wontPlay}
    <div class="alert">
      <div>RetroBat doesn't play this animation on the console screen: it was written for game lists.</div>
      <button class="small" onclick={() => ed.fixAnimation(el.name)}>Make it play here</button>
    </div>
  {/if}
  {#if still}<p class="note">Videos only come in: moving all the time makes them stutter. To move one, animate a frame around it.</p>{/if}

  {#if tuning}
    <div class="row">
      <div class="lbl">Speed</div>
      <Seg label="Speed" options={SPEEDS.map((s) => ({ id: s.id, label: s.label }))} value={speed} onpick={setSpeed} />
    </div>
    {#if tuning.preset.amount}
      <div class="row">
        <div class="lbl">How much it moves <b>{Math.round(tuning.amount * 100)}%</b></div>
        <input type="range" min="0.25" max="3" step="0.05" value={tuning.amount} aria-label="How much it moves" oninput={(e) => ed.tuneAnimation(el.name, e.currentTarget.valueAsNumber, tuning.speed, { coalesce: `tune.${el.name}` })} />
      </div>
    {/if}
    {#if tuning.preset.kind === 'entrance'}
      <div class="row">
        <div class="lbl">When it starts</div>
        <Seg label="When it starts" options={DELAYS.map((d) => ({ id: d.id, label: d.label }))} value={delay} onpick={(d) => ed.setAnimationDelay(el.name, DELAYS.find((x) => x.id === d)!.ms)} />
        <p class="note">Parts coming in one after another look smooth: the title first, then the picture, then the rest.</p>
      </div>
    {/if}
    <div class="btns">
      <button class="small" onclick={() => ed.replayAnimations()} title="Play it again in the preview (R)"><PlayIcon size={12} /> Play it again</button>
      <button class="small" onclick={all} title="Give every one of the {kindWord} on this screen this animation, one after another">Use on all {kindWord}</button>
    </div>
    {#if !ed.playAnimations}
      <p class="warn">Animations are switched off in the preview. <button class="ghost small" onclick={() => ed.replayAnimations()}>Turn them on</button></p>
    {/if}
    <p class="note">{tuning.preset.kind === 'loop' ? 'Keeps gently moving while the screen is open.' : `Plays as the screen opens and every time you move to another ${screen === 'console' ? 'console' : 'game'}.`}</p>
  {/if}

  {#if screen === 'list'}
    <div class="row">
      <div class="lbl">When you move on</div>
      <!-- The sample beside it plays the chosen one when you point at it. -->
      <div class="leave">
        <span class="demo motion-ok {exitDemo(exitId)}"></span>
        <select value={exitId ?? ''} onchange={(e) => ed.setExit(el.name, e.currentTarget.value || null)}>
          <option value="">RetroBat's own quick fade</option>
          {#if exitId === 'custom'}<option value="custom" disabled>From the theme</option>{/if}
          {#each EXITS as x (x.id)}<option value={x.id} title={x.help}>{x.label}</option>{/each}
        </select>
      </div>
    </div>
  {/if}
</Card>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
    gap: 6px;
  }
  .tiles button {
    border: 1px solid var(--line-strong);
    background: var(--bg);
    border-radius: 8px;
    padding: 8px 3px 6px;
    display: grid;
    gap: 5px;
    justify-items: center;
    font-size: 11px;
    line-height: 1.2;
    min-width: 0;
  }
  .tiles button.on {
    border-color: var(--brand);
    background: var(--brand-soft);
  }
  .demo {
    width: 20px;
    height: 13px;
    border-radius: 3px;
    background: var(--brand);
  }
  .demo.none {
    background: var(--line-strong);
  }
  .tiles button:hover .demo.fade,
  .tiles button:focus-visible .demo.fade {
    animation: d-fade 1.1s ease-out infinite;
  }
  .tiles button:hover .demo.slide,
  .tiles button:focus-visible .demo.slide {
    animation: d-slide 1.1s ease-out infinite;
  }
  .tiles button:hover .demo.rise,
  .tiles button:focus-visible .demo.rise {
    animation: d-rise 1.1s ease-out infinite;
  }
  .tiles button:hover .demo.pop,
  .tiles button:focus-visible .demo.pop {
    animation: d-pop 1.1s ease-out infinite;
  }
  .tiles button:hover .demo.tilt,
  .tiles button:focus-visible .demo.tilt {
    animation: d-tilt 1.1s ease-out infinite;
  }
  .tiles button:hover .demo.bob,
  .tiles button:focus-visible .demo.bob {
    animation: d-bob 1.4s ease-in-out infinite;
  }
  .tiles button:hover .demo.sway,
  .tiles button:focus-visible .demo.sway {
    animation: d-sway 1.4s ease-in-out infinite;
  }
  .tiles button:hover .demo.pulse,
  .tiles button:focus-visible .demo.pulse {
    animation: d-pulse 1.2s ease-in-out infinite;
  }
  .tiles button:hover .demo.spin,
  .tiles button:focus-visible .demo.spin {
    animation: d-spin 1.6s linear infinite;
  }
  .tiles button:hover .demo.drift,
  .tiles button:focus-visible .demo.drift {
    animation: d-drift 2s ease-in-out infinite;
  }
  .tiles button:hover .demo.down,
  .tiles button:focus-visible .demo.down {
    animation: d-down 1.1s ease-out infinite;
  }
  .tiles button:hover .demo.twirl,
  .tiles button:focus-visible .demo.twirl {
    animation: d-twirl 1.3s ease-out infinite;
  }
  .tiles button:hover .demo.roll,
  .tiles button:focus-visible .demo.roll {
    animation: d-roll 1.4s ease-out infinite;
  }
  .tiles button:hover .demo.stamp,
  .tiles button:focus-visible .demo.stamp {
    animation: d-stamp 1.2s infinite;
  }
  .tiles button:hover .demo.swoop,
  .tiles button:focus-visible .demo.swoop {
    animation: d-swoop 1.2s infinite;
  }
  .tiles button:hover .demo.wiggle,
  .tiles button:focus-visible .demo.wiggle {
    animation: d-wiggle 1.4s infinite;
  }
  .tiles button:hover .demo.hop,
  .tiles button:focus-visible .demo.hop {
    animation: d-hop 0.8s infinite;
  }
  .tiles button:hover .demo.circle,
  .tiles button:focus-visible .demo.circle {
    animation: d-circle 2.4s linear infinite;
  }
  .tiles button:hover .demo.hang,
  .tiles button:focus-visible .demo.hang {
    animation: d-hang 2.2s infinite;
  }
  @keyframes d-fade {
    from {
      opacity: 0;
    }
  }
  @keyframes d-slide {
    from {
      opacity: 0;
      translate: -10px 0;
    }
  }
  @keyframes d-rise {
    from {
      opacity: 0;
      translate: 0 8px;
    }
  }
  @keyframes d-pop {
    0% {
      opacity: 0;
      scale: 0.4;
    }
    70% {
      scale: 1.15;
    }
  }
  @keyframes d-tilt {
    from {
      opacity: 0;
      rotate: -20deg;
    }
  }
  @keyframes d-bob {
    50% {
      translate: 0 -4px;
    }
  }
  @keyframes d-sway {
    25% {
      rotate: -10deg;
    }
    75% {
      rotate: 10deg;
    }
  }
  @keyframes d-pulse {
    50% {
      scale: 1.2;
    }
  }
  @keyframes d-spin {
    to {
      rotate: 360deg;
    }
  }
  @keyframes d-drift {
    50% {
      translate: 5px 0;
    }
  }
  @keyframes d-down {
    from {
      opacity: 0;
      translate: 0 -8px;
    }
  }
  @keyframes d-twirl {
    from {
      opacity: 0;
      rotate: -360deg;
      scale: 0.3;
    }
  }
  @keyframes d-roll {
    from {
      opacity: 0;
      translate: -14px 0;
      rotate: -360deg;
    }
    70%,
    to {
      translate: 0 0;
      rotate: 0deg;
    }
  }
  /* Slams down to a little under full size, then settles. */
  @keyframes d-stamp {
    0% {
      opacity: 0;
      scale: 1.8;
      animation-timing-function: ease-in;
    }
    25% {
      opacity: 1;
      scale: 0.85;
      animation-timing-function: ease-out;
    }
    40%,
    100% {
      scale: 1;
    }
  }
  /* Rises faster than it moves across, so it curves up from the lower left. */
  @keyframes d-swoop {
    0% {
      opacity: 0;
      translate: -12px 10px;
    }
    25% {
      opacity: 1;
      translate: -6px 1px;
    }
    55%,
    100% {
      translate: 0 0;
    }
  }
  @keyframes d-wiggle {
    0% {
      opacity: 0;
      rotate: 0deg;
    }
    8% {
      opacity: 1;
      rotate: -16deg;
    }
    20% {
      rotate: 16deg;
    }
    32% {
      rotate: -11deg;
    }
    43% {
      rotate: 7deg;
    }
    52%,
    100% {
      rotate: 0deg;
    }
  }
  /* Slows going up and speeds up coming down, like a ball. */
  @keyframes d-hop {
    0%,
    100% {
      translate: 0 0;
      animation-timing-function: ease-out;
    }
    50% {
      translate: 0 -7px;
      animation-timing-function: ease-in;
    }
  }
  /* Turning out and back again moves it round a circle without turning it. */
  @keyframes d-circle {
    from {
      transform: rotate(0deg) translateX(4px) rotate(0deg);
    }
    to {
      transform: rotate(360deg) translateX(4px) rotate(-360deg);
    }
  }
  @keyframes d-hang {
    0% {
      opacity: 0;
      translate: 0 -12px;
      rotate: 14deg;
      animation-timing-function: ease-in;
    }
    18% {
      opacity: 1;
      translate: 0 0;
      rotate: -8deg;
      animation-timing-function: ease-in-out;
    }
    40% {
      rotate: 8deg;
    }
    62% {
      rotate: -8deg;
    }
    84% {
      rotate: 8deg;
    }
    100% {
      rotate: -8deg;
    }
  }
  /* Leaving samples: seen, then gone, then back in place for the next go. */
  .leave {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .leave .demo {
    flex: none;
  }
  .leave:hover .demo.out-fade,
  .leave:focus-within .demo.out-fade {
    animation: d-out-fade 1.2s infinite;
  }
  .leave:hover .demo.out-shrink,
  .leave:focus-within .demo.out-shrink {
    animation: d-out-shrink 1.2s infinite;
  }
  .leave:hover .demo.out-slide,
  .leave:focus-within .demo.out-slide {
    animation: d-out-slide 1.2s infinite;
  }
  .leave:hover .demo.out-drop,
  .leave:focus-within .demo.out-drop {
    animation: d-out-drop 1.2s infinite;
  }
  @keyframes d-out-fade {
    0%,
    35% {
      opacity: 1;
      animation-timing-function: ease-in;
    }
    55%,
    90% {
      opacity: 0;
    }
  }
  @keyframes d-out-shrink {
    0%,
    35% {
      opacity: 1;
      scale: 1;
      animation-timing-function: ease-in;
    }
    55%,
    85% {
      opacity: 0;
      scale: 0.6;
    }
    86% {
      opacity: 0;
      scale: 1;
    }
  }
  @keyframes d-out-slide {
    0%,
    35% {
      opacity: 1;
      translate: 0 0;
      animation-timing-function: ease-in;
    }
    55%,
    85% {
      opacity: 0;
      translate: -10px 0;
    }
    86% {
      opacity: 0;
      translate: 0 0;
    }
  }
  /* Falls faster and faster as it fades, like something dropped. */
  @keyframes d-out-drop {
    0%,
    35% {
      opacity: 1;
      translate: 0 0;
      animation-timing-function: ease-in;
    }
    55%,
    85% {
      opacity: 0;
      translate: 0 10px;
    }
    86% {
      opacity: 0;
      translate: 0 0;
    }
  }
  .btns {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .btns button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  select {
    width: 100%;
    min-width: 0;
  }
</style>
