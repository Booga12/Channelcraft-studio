<script lang="ts">
  // Layout presets for the current screen and colour palettes for the whole theme.
  import { DEPTHS, MOTION_FEELS, SCREEN_FX } from '$lib/theme/depth';
  import TileStylePicker from './TileStylePicker.svelte';
  import { ed } from '$lib/editor.svelte';
  import { viewLabel } from '$lib/friendly';
  import { appliedDesign, appliedGameLayout, appliedLayout, appliedSystemLayout, layoutsFor, paletteCoverage, PALETTE_GROUPS, PALETTES, type LayoutPreset, type Rect } from '$lib/theme/presets';
  import { designGameLayout } from '$lib/theme/designs';
  import { flipped, gameLayout } from '$lib/theme/gameLayouts';
  import Icon from './Icon.svelte';
  import DesignThumb from './DesignThumb.svelte';
  import Soon from './Soon.svelte';
  import { soon } from '$lib/soon';
  import { DESIGNS, DESIGN_GROUPS, type Design, type DesignGroup } from '$lib/theme/designs';
  import DesignGroupChips from './DesignGroupChips.svelte';
  import SuggestionsBox from './SuggestionsBox.svelte';
  import FontsBadges from './FontsBadges.svelte';
  import ConsoleLogos from './ConsoleLogos.svelte';
  import ConsoleBackgrounds from './ConsoleBackgrounds.svelte';
  import { designMovingText } from '$lib/theme/designMoving';
  import { backgroundSvg } from '$lib/theme/designArt';
  import { removeMyDesign } from '$lib/theme/designList.svelte';
  import MovingBgPicker from './MovingBgPicker.svelte';
  import { question as ask } from '$lib/editor/question';
  import { onMount, tick } from 'svelte';

  const GAME_LISTS = ['basic', 'detailed', 'video'];

  // Opening the panel (#81): the design cards in view are drawn first, the others right after.
  // From then on (another group or screen), cards are drawn as they come.
  const IN_VIEW = 14;
  let settled = $state(false);
  onMount(() => soon(() => (settled = true)));

  let allLists = $state(true);
  let hideOwn = $state(true);
  /** Parts you moved, resized or reworded stay as you left them (#88). */
  let keepMine = $state(true);
  let designGroup = $state<DesignGroup | 'all'>('all');
  let applying = $state(false);
  /** Keep the system and game list layouts in use when another design is picked. */
  let keepLayouts = $state(false);
  /** The design brings its own moving background (#68). */
  let bringMoving = $state(true);
  /** The design list is open (#84: fold it once you've picked, to reach the rest of the panel). */
  let designsOpen = $state(true);
  /** The two design options (hide decorations, keep layouts) are shown. */
  let optionsOpen = $state(false);
  /** Surprise me's ▾ menu, and what it keeps (#74). */
  let surpriseOpen = $state(false);
  let keepColours = $state(false);
  let keepSounds = $state(false);
  /** Surprise presses still working; another press takes over. */
  let surprising = $state(0);
  async function surprise() {
    surprising++;
    try {
      await ed.surprise({ hideOwn, keepMine, group: designGroup, movingBg: bringMoving, keepColours, keepLayouts, keepSounds });
    } finally {
      surprising--;
    }
  }
  /** A game list layout picked on a theme without a design: keep its look, or restyle it? */
  let asking = $state<LayoutPreset | null>(null);
  let restyleWith = $state('');

  async function applyDesign(d: Design) {
    // The cards are disabled while it works, which drops the focus: give it back afterwards.
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    applying = true;
    try {
      const p = ed.project;
      const keep = keepLayouts && p ? { systemLayout: appliedSystemLayout(p) ?? undefined, gameLayout: appliedGameLayout(p, 'detailed') ?? undefined } : {};
      await ed.applyDesign(d, { hideOwn, keepMine, movingBg: bringMoving, ...keep });
    } finally {
      applying = false;
      await tick();
      if (back?.isConnected && (!document.activeElement || document.activeElement === document.body)) back.focus();
    }
  }

  /** Flipped game list layouts are picked with the Flip option rather than shown as cards of their own. */
  let flip = $state(false);
  const layouts = $derived(layoutsFor(ed.view).filter((l) => l.kind !== 'game' || !gameLayout(l.id)?.flipOf));
  const asApplied = (l: LayoutPreset): LayoutPreset => {
    const id = flip && l.kind === 'game' ? flipped(l.id) : null;
    return (id && layoutsFor(ed.view).find((x) => x.id === id)) || l;
  };
  const current = $derived.by(() => {
    ed.rev;
    return ed.project ? appliedLayout(ed.project, ed.view) : null;
  });
  const isSystem = $derived(ed.view === 'system');
  const isGameList = $derived(GAME_LISTS.includes(ed.view));
  /** The design on this game list screen, which game list layouts are drawn in. */
  const listDesign = $derived.by(() => {
    ed.rev;
    return ed.project && isGameList ? appliedDesign(ed.project, ed.view) : null;
  });
  /** The layout card to tick: on the system screen also the layout a design brought with it. */
  const currentLayout = $derived.by(() => {
    ed.rev;
    if (!ed.project) return null;
    if (isSystem) return appliedSystemLayout(ed.project);
    // A flipped layout ticks the card it flips.
    const g = isGameList ? appliedGameLayout(ed.project, ed.view) : null;
    return g ? (gameLayout(g)?.flipOf ?? g) : current;
  });
  const sysDesign = $derived.by(() => {
    ed.rev;
    return ed.project ? appliedDesign(ed.project, 'system') : null;
  });
  /** The design shown as picked: the one on this screen, else the console screen's. */
  const currentDesign = $derived(DESIGNS.find((d) => current === `design-${d.id}`) ?? sysDesign);

  // How system layouts look: 'auto' keeps the design already there (or each layout's matching
  // design), 'match' always uses the matching one, 'plain' only moves RetroBat's own parts.
  let styleChoice = $state('auto');
  const matching = (l: LayoutPreset) => DESIGNS.find((d) => d.system === l.id) ?? null;
  function styleFor(l: LayoutPreset): Design | null {
    if (isGameList) return listDesign;
    if (!isSystem || styleChoice === 'plain') return null;
    if (styleChoice === 'auto') return sysDesign ?? matching(l) ?? DESIGNS[0];
    if (styleChoice === 'match') return matching(l) ?? sysDesign ?? DESIGNS[0];
    return DESIGNS.find((d) => d.id === styleChoice) ?? null;
  }
  const bgCache = new Map<string, string>();
  function bgOf(d: Design) {
    let u = bgCache.get(d.id);
    if (!u) bgCache.set(d.id, (u = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(backgroundSvg(d))}")`));
    return u;
  }
  const hexA = (h: string, a: number) => `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${a})`;
  function fillFor(r: Rect, d: Design | null) {
    if (!d) return COLORS[r.role];
    const p = d.palette;
    return r.role === 'carousel' ? hexA(p.accent, 0.95) : r.role === 'art' ? hexA(p.text, 0.32) : r.role === 'logo' ? hexA(p.dim, 0.6) : hexA(p.text, 0.5);
  }
  const targets = $derived(GAME_LISTS.includes(ed.view) && allLists ? GAME_LISTS.filter((v) => ed.viewNames.includes(v)) : [ed.view]);
  const gridSystem = $derived(ed.view === 'system' && !ed.currentView?.elements.has('systemcarousel') && [...(ed.currentView?.elements.values() ?? [])].some((e) => e.type === 'imagegrid'));

  const COLORS: Record<Rect['role'], string> = {
    list: '#378ef0',
    art: '#e8733d',
    text: '#8a8a8a',
    logo: '#b98cff',
    carousel: '#2d9d78',
    info: '#8a8a8a',
  };

  async function apply(card: LayoutPreset, choice?: 'plain' | Design) {
    const l = asApplied(card);
    const style = choice === 'plain' ? null : (choice ?? styleFor(l));
    // A game list layout on a theme without a design: ask first.
    if (!style && isGameList && choice !== 'plain') {
      if (!askBox?.contains(document.activeElement)) askFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      asking = card;
      restyleWith = (DESIGNS.find((d) => designGameLayout(d) === l.id) ?? DESIGNS[0]).id;
      // Focus goes into the question, also when it was already open for another card.
      tick().then(() => askBox?.querySelector<HTMLElement>('button')?.focus());
      return;
    }
    if (style) {
      // The cards are disabled while it works, which drops the focus: give it back afterwards.
      const back = closeAsk(false) ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      applying = true;
      try {
        await ed.applyLayout(l, isSystem ? ['system'] : targets, style, hideOwn, keepMine);
      } finally {
        applying = false;
        await tick();
        if (back?.isConnected && (!document.activeElement || document.activeElement === document.body)) back.focus();
      }
      return;
    }
    closeAsk();
    if (await ed.applyLayout(l, targets, null, true, keepMine)) ed.notify(`“${l.label}” applied to ${targets.map((v) => viewLabel(v)).join(', ')}. Press Ctrl+Z to undo.`);
  }

  const canSave = $derived(ed.canSaveDesign());

  let makingBg = $state(false);
  async function setMoving(id: string | null) {
    makingBg = true;
    try {
      await ed.setMovingBg(id);
    } finally {
      makingBg = false;
    }
  }

  async function removeDesign(d: Design) {
    const ok = await ask(`Delete “${d.label}” from My designs? Themes made with it keep their look.`, { title: 'Delete design', kind: 'warning', okLabel: 'Delete', cancelLabel: 'Keep it' });
    if (ok) removeMyDesign(d.id);
  }

  function palette(id: string) {
    const p = PALETTES.find((x) => x.id === id)!;
    const n = ed.applyPalette(p);
    ed.notify(n ? `Palette “${p.label}” applied${ed.consoleOnly ? ` to ${ed.consoleName} only` : ''}.${ed.ownColoursNote()} Press Ctrl+Z to undo.` : 'This theme names its colors differently; change them in Colors.');
  }

  /** Arrow keys (and Home/End) in a radio group: move to the next choice and pick it. */
  function radioKeys(ev: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const step = steps[ev.key];
    if (!step && ev.key !== 'Home' && ev.key !== 'End') return;
    const items = [...(ev.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    ev.preventDefault();
    const n = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1 : (i + (step ?? 0) + items.length) % items.length;
    items[n].focus();
    items[n].click();
  }

  // The "Keep my theme's look / Restyle" question takes the keyboard focus while it's open, and
  // gives it back to the layout card that asked when it closes (Escape or Cancel closes it).
  let askBox = $state<HTMLElement | null>(null);
  let askFrom: HTMLElement | null = null;
  /** Closes the question; returns the card focus goes back to (if focus was inside it), focusing it unless `focus` is false. */
  function closeAsk(focus = true) {
    const back = askBox?.contains(document.activeElement) ? askFrom : null;
    asking = null;
    if (focus) back?.focus();
    return back;
  }

  const covered = $derived.by(() => {
    const r = ed.res;
    if (!r) return 0;
    return Math.max(0, ...PALETTES.map((p) => paletteCoverage(p, r)));
  });
</script>

<div class="presets">
  <section>
    <h4 class="fold">
      <button class="foldbtn" aria-expanded={designsOpen} onclick={() => (designsOpen = !designsOpen)} title="A complete look for every screen: artwork, colors, font, animations, and all of RetroBat's game and system data placed for you. Click to {designsOpen ? 'fold the list' : 'show the designs'}.">
        <Icon name={designsOpen ? 'chevron' : 'chevronRight'} size={12} />Designs
      </button>
      {#if currentDesign}<span class="cur" title="The design this theme was made from"><Icon name="check" size={11} />{currentDesign.label}</span>{/if}
    </h4>
    {#if designsOpen}
    <div class="dtools">
      <span class="split">
        <button class="secondary small" disabled={applying} onclick={surprise} title="A random design with layouts, a moving background and sounds that go together. Press again for another; Ctrl+Z goes back.">{surprising ? 'Surprising…' : 'Surprise me'}</button>
        <button class="secondary small arrow" aria-expanded={surpriseOpen} aria-label="What Surprise me keeps" onclick={() => (surpriseOpen = !surpriseOpen)} title="What Surprise me keeps"><Icon name={surpriseOpen ? 'chevronUp' : 'chevron'} size={11} /></button>
      </span>
      <button class="secondary small" aria-expanded={optionsOpen} onclick={() => (optionsOpen = !optionsOpen)} title="What happens to this theme when you pick a design">Options <Icon name={optionsOpen ? 'chevronUp' : 'chevron'} size={11} /></button>
    </div>
    {#if surpriseOpen}
      <div class="dopts">
        <label class="chk" title="Surprise me redraws the design in the colors this theme has now."><input type="checkbox" bind:checked={keepColours} /> Keep my colors</label>
        <label class="chk" title="The new design (picked or a surprise) is laid out the way your screens are now, instead of with its own layouts."><input type="checkbox" bind:checked={keepLayouts} /> Keep my layouts</label>
        <label class="chk" title="Surprise me leaves the menu music and scroll sound as they are."><input type="checkbox" bind:checked={keepSounds} /> Keep my sounds</label>
      </div>
    {/if}
    {#if optionsOpen}
      <div class="dopts">
        <label class="chk" title="Parts you moved, resized or reworded stay as you left them, and the rest gets the new layout. Turn it off to start from the layout as it comes."><input type="checkbox" bind:checked={keepMine} /> Keep what I moved and changed</label>
        <label class="chk"><input type="checkbox" bind:checked={hideOwn} /> Hide this theme's own decorations</label>
        <label class="chk" title="Designs come with a moving background drawn in their colors (some keep their own picture instead). A moving background you chose yourself stays either way."><input type="checkbox" bind:checked={bringMoving} /> Bring the design's moving background</label>
      </div>
    {/if}
    {#if ed.readable?.design}
      {#each ed.readable.warnings as w (w.fix)}
        <p class="warn note">{w.message} <button class="small" onclick={() => ed.fixReadable(w.fix)}>Fix it</button></p>
      {/each}
    {/if}
    <div class="pinned"><DesignGroupChips bind:group={designGroup} /></div>
    <div class="designs">
      {#each DESIGNS.filter((d) => designGroup === 'all' || d.group === designGroup) as d, i (d.id)}
        <div class="dwrap">
          <button class="dcard" class:on={current === `design-${d.id}`} aria-current={current === `design-${d.id}` ? 'true' : undefined} onclick={() => applyDesign(d)} title="{d.label}: {d.description} {designMovingText(d)}" disabled={applying}>
            <Soon now={settled || i < IN_VIEW}><DesignThumb design={d} /></Soon>
            <span class="name">
              {#if current === `design-${d.id}`}<Icon name="check" size={12} />{/if}
              {d.label}
            </span>
          </button>
          {#if d.group === 'mine'}
            <div class="mine">
              <button class="link small" onclick={() => ed.shareMyDesign(d.id)} title="Save it as a .ccdesign file to send to someone">Share</button>
              <button class="link small" onclick={() => removeDesign(d)} title="Remove it from My designs (themes made with it keep their look)">Delete</button>
            </div>
          {/if}
        </div>
      {/each}
    </div>
    {#if currentDesign && ed.depth !== null}<SuggestionsBox design={currentDesign} />{/if}
    <div class="mytools">
      <button class="secondary small" onclick={() => (ed.showSaveDesign = true)} disabled={!canSave} title={canSave ? 'Keep this theme’s colors, depth, layouts and fonts as a design of your own' : 'Pick a design first: only themes made from one can be saved as one'}>Save as my design</button>
      <button class="ghost small" onclick={() => ed.importMyDesign()} title="Add a design someone shared with you (.ccdesign file)">Import a design</button>
    </div>
    {/if}
  </section>

  <section>
    <h4>Layout of {viewLabel(ed.view)}</h4>
    {#if !layouts.length}
      <p class="faint note">There are no layout presets for this screen.</p>
    {:else}
      {#if isSystem}
        <p class="dim note">How the consoles are laid out: a carousel, a wheel, an arc or a grid of tiles. Pick a style to get the background, colors, fonts, console picture, name, maker and game count placed to match.</p>
        <label class="style">
          <span>Style</span>
          <select bind:value={styleChoice}>
            <option value="auto">{sysDesign ? `Current design (${sysDesign.label})` : 'Matching design for each layout'}</option>
            {#if sysDesign}<option value="match">Matching design for each layout</option>{/if}
            <option value="plain">No design: keep the theme's own look</option>
            {#each DESIGN_GROUPS as g (g.id)}
              <optgroup label="{g.label} designs">
                {#each DESIGNS.filter((d) => d.group === g.id) as d (d.id)}<option value={d.id}>{d.label}</option>{/each}
              </optgroup>
            {/each}
          </select>
        </label>
        {#if styleChoice === 'plain'}
          <p class="faint note">Only RetroBat's carousel (or grid) and its game count move. The theme's decorations stay where they are.</p>
        {/if}
      {:else if listDesign}
        <p class="dim note">Where everything goes, drawn in {listDesign.label}: your colors, fonts, animations and anything you added stay.</p>
        <button class="ghost small" onclick={() => ed.resetScreen(ed.view)} title="Undo everything you changed on this screen, keeping the design, colors and layout. Other screens aren't touched.">Reset this screen to the design</button>
      {:else}
        <p class="dim note">This theme isn't made from a design, so you can choose: just move RetroBat's own parts (list, picture, description), or restyle the screen with a design.</p>
      {/if}
      {#if asking}
        {@const l = asking}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions (only catches Escape from the buttons inside) -->
        <div class="ask" role="group" aria-label="How to use {l.label}" bind:this={askBox} onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), closeAsk())}>
          <strong>“{l.label}” on this theme</strong>
          <button class="secondary small" onclick={() => apply(l, 'plain')}>Keep my theme's look <small>Only the list, picture and text move</small></button>
          <div class="restyle">
            <button class="small" onclick={() => apply(l, DESIGNS.find((d) => d.id === restyleWith) ?? DESIGNS[0])}>Restyle it with a design</button>
            <select bind:value={restyleWith} aria-label="Design to restyle with">
              {#each DESIGN_GROUPS as g (g.id)}
                <optgroup label="{g.label} designs">
                  {#each DESIGNS.filter((d) => d.group === g.id) as d (d.id)}<option value={d.id}>{d.label}</option>{/each}
                </optgroup>
              {/each}
            </select>
          </div>
          <button class="link small" onclick={() => closeAsk()}>Cancel</button>
        </div>
      {/if}
      {#if gridSystem}
        <p class="warn note">This theme shows consoles in a grid, not a carousel. A carousel preset adds a carousel that may overlap the grid.</p>
      {/if}
      {#if GAME_LISTS.includes(ed.view)}
        <label class="chk"><input type="checkbox" bind:checked={allLists} /> Apply to all game list screens</label>
        <label class="chk" title="Puts the list on the other side: every layout works both ways round."><input type="checkbox" bind:checked={flip} /> Flip left and right</label>
      {/if}
      <div class="tiles">
        {#each layouts as l (l.id)}
          {@const st = styleFor(l)}
          <button class="card" class:on={currentLayout === l.id} aria-current={currentLayout === l.id ? 'true' : undefined} onclick={() => apply(l)} title={l.description} disabled={applying}>
            <Soon now={settled}>
              <svg viewBox="0 0 160 90" class="pic" aria-hidden="true" style:background-image={st ? bgOf(st) : undefined}>
                {#if !st}<rect x="0" y="0" width="160" height="90" fill="#141414" />{/if}
                {#each l.diagram as r}
                  <rect x={r.x * 160} y={r.y * 90} width={r.w * 160} height={r.h * 90} rx={st ? Math.min(st.radius / 8, 4) : 2} fill={fillFor(r, st)} opacity={r.role === 'text' || r.role === 'info' ? 0.55 : 0.9} />
                  {#if r.role === 'list'}
                    {#each Array(Math.max(2, Math.floor((r.h * 90) / 8))) as _, i}
                      <rect x={r.x * 160 + 3} y={r.y * 90 + 3 + i * 8} width={r.w * 160 - 6} height="4" rx="1" fill="#fff" opacity={i === 1 ? 0.9 : 0.35} />
                    {/each}
                  {/if}
                {/each}
              </svg>
            </Soon>
            <span class="name">
              {#if currentLayout === l.id}<Icon name="check" size={12} />{/if}
              {l.label}
            </span>
            <small>{l.description}</small>
            {#if st}<small class="in">in {st.label}</small>{/if}
          </button>
        {/each}
      </div>
    {/if}
  </section>

  <section>
    <h4>Depth and motion</h4>
    <div class="ui-new flex flex-col gap-3">
      {#if ed.depth !== null}
        <div class="flex flex-col gap-1.5">
          <span class="text-xs font-medium">3D depth</span>
          <div class="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="3D depth" tabindex="-1" onkeydown={radioKeys}>
            {#each DEPTHS as d, i (d.id)}
              <button
                role="radio"
                aria-checked={ed.depth === d.id}
                tabindex={ed.depth === d.id || (i === 0 && !DEPTHS.some((x) => x.id === ed.depth)) ? 0 : -1}
                class="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-all duration-150 hover:text-foreground aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-elev-1"
                onclick={() => ed.setDepth(d.id)}
                title={d.help}>{d.label}</button
              >
            {/each}
          </div>
          <p class="text-xs text-muted-foreground">{DEPTHS.find((d) => d.id === ed.depth)?.help} RetroBat can't turn things in 3D, so depth comes from shadows, lift and layers moving at different speeds.</p>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="text-xs font-medium">Screen effect</span>
          <div class="grid grid-cols-3 gap-1">
            {#each SCREEN_FX as f (f.id)}
              <button class="rounded-md px-2 py-1 text-xs font-medium ring-1 ring-border transition-colors duration-150 hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:ring-primary" aria-pressed={ed.screenFx === f.id} onclick={() => ed.setScreenFx(f.id)} title={f.help}>{f.label}</button>
            {/each}
          </div>
          <p class="text-xs text-muted-foreground">Drawn over every screen by RetroBat's own shaders. The preview shows a close match.</p>
        </div>
        <MovingBgPicker busy={makingBg} onpick={setMoving} />
      {/if}
      <div class="flex flex-col gap-1.5">
        <span class="text-xs font-medium">How everything moves</span>
        <div class="grid grid-cols-3 gap-1">
          {#each Object.entries(MOTION_FEELS) as [id, f] (id)}
            <button class="rounded-md px-2 py-1 text-xs font-medium ring-1 ring-border transition-colors duration-150 hover:bg-muted" onclick={() => ed.setMotionFeel(id as keyof typeof MOTION_FEELS)} title={f.help}>{f.label}</button>
          {/each}
        </div>
        <p class="text-xs text-muted-foreground">Sets the size and speed of every animation in the theme at once.</p>
      </div>
    </div>
  </section>

  {#if ed.depth !== null}<FontsBadges />{/if}

  {#if ed.tileStyle !== null}
    <section>
      <h4>Tile style</h4>
      <TileStylePicker />
    </section>
  {/if}

  <section>
    <h4>Color palettes</h4>
    {#if covered === 0}
      <p class="faint note">This theme names its colors its own way, so palettes can't map onto it. Change its colors in Colors instead. Themes made with “New theme” work with palettes.</p>
    {:else}
      <button class="secondary small frompic" onclick={() => ed.pickPicturePalette()} disabled={ed.picturePicking} title="Make a palette from the colors of a wallpaper or photo on this PC">From a picture…</button>
      {#each PALETTE_GROUPS as g (g.id)}
        <h5 class="pgroup">{g.label}</h5>
        <div class="pals" role="group" aria-label="{g.label} palettes">
          {#each PALETTES.filter((p) => p.group === g.id) as p (p.id)}
            <button class="pal" onclick={() => palette(p.id)} title="Apply the {p.label} palette">
              <span class="sw">
                {#each ['bgColor', 'accentColor', 'textColor', 'dimTextColor'] as k}
                  <span style:background="#{p.colors[k].slice(0, 6)}"></span>
                {/each}
              </span>
              <span>{p.label}</span>
            </button>
          {/each}
        </div>
      {/each}
    {/if}
  </section>
  {#if ed.depth !== null}
    <ConsoleLogos />
    <ConsoleBackgrounds />
  {/if}
</div>

<style>
  .presets {
    padding: 8px 10px 16px;
  }
  h4 {
    margin: 6px 0 6px;
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-faint);
  }
  section + section {
    margin-top: 14px;
  }
  .note {
    margin: 0 0 8px;
    font-size: 11.5px;
  }
  .warn {
    color: var(--warn);
  }
  .chk {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-bottom: 8px;
    color: var(--text-dim);
  }
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .card {
    display: grid;
    gap: 4px;
    text-align: left;
    white-space: normal;
    padding: 6px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .card:hover {
    border-color: var(--brand);
  }
  .card.on {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }
  .style {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
    color: var(--text-dim);
  }
  .style select {
    min-width: 0;
  }
  small.in {
    color: var(--brand);
  }
  .ask {
    display: grid;
    gap: 6px;
    padding: 8px;
    margin-bottom: 8px;
    border: 1px solid var(--brand);
    border-radius: 6px;
    background: var(--bg);
  }
  .ask button small {
    display: block;
    color: var(--text-faint);
    font-weight: 400;
  }
  .ask .restyle {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px;
  }
  .card:disabled {
    opacity: 0.6;
  }
  .pic {
    background-size: cover;
    width: 100%;
    border-radius: 3px;
    display: block;
  }
  .name {
    display: flex;
    gap: 4px;
    align-items: center;
    font-weight: 600;
  }
  .card.on .name {
    color: var(--brand);
  }
  small {
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.3;
  }
  .designs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .designs .dcard {
    gap: 2px;
    padding: 3px;
    min-width: 0;
  }
  .designs .name {
    display: block;
    min-width: 0;
    padding: 1px 2px 0;
    font-size: 10.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .designs .name :global(svg) {
    display: inline;
    vertical-align: -1px;
    margin-right: 2px;
  }
  .mine {
    flex-wrap: wrap;
    gap: 0 8px;
  }
  /* The style chips stay at the top of the panel while the designs scroll under them. */
  .pinned {
    position: sticky;
    top: -8px;
    z-index: 2;
    margin: 0 -10px;
    padding: 6px 10px 0;
    background: var(--panel, var(--card, var(--bg)));
  }
  h4.fold {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .foldbtn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    cursor: pointer;
  }
  .foldbtn:hover {
    color: var(--text);
  }
  .cur {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--brand);
    text-transform: none;
    letter-spacing: 0;
    font-size: 11px;
    font-weight: 600;
  }
  .dtools {
    display: flex;
    gap: 6px;
    margin: 2px 0 6px;
  }
  .dtools button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .split {
    display: inline-flex;
  }
  .split > button:first-child {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }
  .split > .arrow {
    margin-left: -1px;
    padding-left: 4px;
    padding-right: 4px;
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
  }
  .dopts {
    margin: 0 0 6px;
    padding: 8px 8px 0;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .dwrap {
    display: grid;
    gap: 2px;
    align-content: start;
  }
  .mine {
    display: flex;
    gap: 10px;
    padding: 0 4px;
  }
  .mytools {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }
  .dcard {
    display: grid;
    gap: 4px;
    padding: 5px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    text-align: left;
  }
  .dcard:hover:not(:disabled) {
    border-color: var(--brand);
  }
  .dcard.on {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }
  .dcard.on .name {
    color: var(--brand);
  }
  .frompic {
    margin: 0 0 4px;
  }
  /* Small group headings in the palette list (Dark, Bold, Light). */
  .pgroup {
    margin: 10px 0 4px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-dim);
  }
  .pgroup:first-of-type {
    margin-top: 2px;
  }
  .pals {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .pal {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 6px 8px;
    text-align: left;
  }
  .pal:hover {
    border-color: var(--brand);
  }
  .sw {
    display: flex;
    border-radius: 3px;
    overflow: hidden;
    flex: none;
  }
  .sw span {
    width: 10px;
    height: 20px;
  }
</style>
