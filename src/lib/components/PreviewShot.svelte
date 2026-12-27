<script lang="ts">
  // One screen of the theme, drawn off the page for a picture the AI asked for (#86). It draws what
  // Preview.svelte draws (keep the two alike), for any screen and console, holding still: no
  // selection, guides, pointer handling or animations. It never reads which screen, console or game
  // the editor shows; `scene` (see sceneFor in editor/aiShot.ts) says it all.
  import type { ShotScene } from '$lib/editor/aiShot';
  import { menuLook } from '$lib/theme/missing';
  import { cssColor } from '$lib/theme/schema';
  import { zOf } from '$lib/render';
  import type { ResolvedElement } from '$lib/theme/resolver';
  import PreviewElement from './PreviewElement.svelte';

  let { scene }: { scene: ShotScene } = $props();

  /** Screen overlay parts (and RetroBat's clock) sit above every theme part, whatever its zIndex. */
  const OVERLAY_Z = 1_000_000;

  const W = $derived(scene.width);
  const H = $derived(scene.height);
  const splash = $derived(scene.splash);
  const menuLooks = $derived(scene.view === 'menu' ? menuLook(scene.res, cssColor) : null);
</script>

{#snippet part(el: ResolvedElement, view: string, z?: number)}
  <PreviewElement {z} {el} {W} {H} exprEnv={scene.exprEnv} selected={false} ghost={false} carousel={scene.carousel} res={scene.res} env={scene.env} {view} onScreen={scene.view} locked still project={scene.project} />
{/snippet}

<!-- Not called "stage": other code looks the editor's preview up by that name. -->
<div class="ai-shot" style:width="{W}px" style:height="{H}px" style:background={splash ? cssColor(splash.backgroundColor, '#000') : undefined}>
  {#if splash?.bar}
    {@const bar = splash.bar}
    <div
      class="splash-bar"
      style:left="{bar.x * W}px"
      style:top="{bar.y * H}px"
      style:width="{bar.w * W}px"
      style:height="{bar.h * H}px"
      style:border-radius="{Math.max(bar.w * W, bar.h * H) * bar.round}px"
      style:z-index={1000 + splash.barIndex}
      style:background="linear-gradient(to right, {cssColor(bar.color)}, {cssColor(bar.colorEnd)})"
    >
      <div style:width="60%" style:background="linear-gradient(to right, {cssColor(bar.activeColor)}, {cssColor(bar.activeColorEnd)})"></div>
    </div>
  {/if}
  {#if scene.behindView}
    <div class="behind">
      {#each scene.behind as el (el.name)}{@render part(el, scene.behindView)}{/each}
    </div>
  {/if}
  {#each scene.drawn as el, i (el.name)}{@render part(el, scene.view, splash ? 1000 + i + (i >= splash.barIndex ? 1 : 0) : undefined)}{/each}
  {#each scene.overlay as el (el.name)}{@render part(el, 'screen', OVERLAY_Z + Math.round(zOf(el) * 10))}{/each}
  {#if scene.clock}{@render part(scene.clock.el, 'screen', OVERLAY_Z + Math.round(zOf(scene.clock.el) * 10))}{/if}
  {#if scene.view === 'menu'}
    <div class="menu-mock" style:background={menuLooks?.background} style:color={menuLooks?.text}>
      <div class="mtitle" style:color={menuLooks?.title}>MAIN MENU</div>
      {#each ['Games settings', 'UI settings', 'Sound settings', 'Network settings', 'Quit'] as row, i}
        <div class="mrow" class:on={i === 1} style:color={i === 1 ? menuLooks?.selected : undefined} style:background={i === 1 ? menuLooks?.bar : undefined}>{row}</div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ai-shot {
    position: absolute;
    left: 0;
    top: 0;
    overflow: hidden;
    background: #000;
  }
  .behind {
    position: absolute;
    inset: 0;
    z-index: 0;
    opacity: 0.35;
  }
  .splash-bar {
    position: absolute;
    overflow: hidden;
  }
  .splash-bar > div {
    height: 100%;
  }
  .menu-mock {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 760px;
    background: rgba(32, 34, 40, 0.94);
    border-radius: 14px;
    padding: 18px 0;
    color: #eee;
    font: 30px 'Segoe UI', sans-serif;
    z-index: 999999;
  }
  .mtitle {
    text-align: center;
    font-weight: 700;
    padding-bottom: 14px;
  }
  .mrow {
    padding: 12px 36px;
  }
  .mrow.on {
    background: rgba(91, 157, 255, 0.4);
  }
</style>
