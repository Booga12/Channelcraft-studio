<script lang="ts">
  // The editor: one bar on top, and the preview filling the rest with floating tools over it
  // (the dock and its panel on the left, the inspector on the right when something is selected).
  import { onMount, tick, untrack } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { ed } from '$lib/editor.svelte';
  import { prefs, type PanelId } from '$lib/prefs.svelte';
  import { task } from '$lib/task.svelte';
  import { somethingOpen, whenQuiet } from '$lib/tour';
  import { elementLabel, typeLabel } from '$lib/friendly';
  import TopBar from './editor/TopBar.svelte';
  import ToolDock, { PANELS } from './editor/ToolDock.svelte';
  import FloatingPanel from './editor/FloatingPanel.svelte';
  import QuickBar from './editor/QuickBar.svelte';
  import { scope } from './editor/ScopeSwitch.svelte';
  import ElementList from './ElementList.svelte';
  import OptionsPanel from './OptionsPanel.svelte';
  import VariablesPanel from './VariablesPanel.svelte';
  import FilesPanel from './FilesPanel.svelte';
  import ExplorerPanel from './ExplorerPanel.svelte';
  import Preview from './Preview.svelte';
  import PropertyPanel from './PropertyPanel.svelte';
  import SourceView from './SourceView.svelte';
  import LibraryPanel from './LibraryPanel.svelte';
  import AssetsPanel from './AssetsPanel.svelte';
  import AssetDragLayer from './AssetDragLayer.svelte';
  import PresetsPanel from './PresetsPanel.svelte';
  import SoundPanel from './SoundPanel.svelte';
  import HistoryPanel from './HistoryPanel.svelte';
  import ChatPanel from './ChatPanel.svelte';
  import SquarePenIcon from '@lucide/svelte/icons/square-pen';
  import IconButton from './editor/IconButton.svelte';
  import { chat } from '$lib/ai/chat/chat.svelte';
  import { chatKeeps } from '$lib/ai/hold';

  // The first time a theme is open and ready, a short tour of the editor. It waits for whatever is
  // still going on: making the theme, a question such as recovering unsaved edits, a dialog. When
  // making the theme failed, it waits for the next time a theme is open.
  onMount(() => {
    if (!ed.wantsTour('editor')) return;
    let failed = false;
    return whenQuiet(
      () => {
        failed ||= !!task.current?.error;
        return !failed && !ed.loading && !ed.busy && !task.current && !somethingOpen();
      },
      // Not when it was taken from Help meanwhile.
      () => ed.wantsTour('editor') && ed.startTour(),
    );
  });

  /** The dock panel that is open, if any. */
  let open = $state<PanelId | null>(null);
  const info = $derived(PANELS.find((p) => p.id === open) ?? null);
  const el = $derived(ed.selectedElement);
  const inspecting = $derived(ed.selection.length > 0 && !ed.contactSheet);
  const source = $derived(ed.showSource && !ed.simple);

  // Asking for a panel (the Insert menu, search, dropping a file…) opens it.
  $effect(() => {
    ed.panelRequest;
    const want = ed.leftTab;
    if (want !== 'properties') open = want as PanelId;
  });
  $effect(() => {
    if (ed.simple && open === 'files') open = null;
  });
  // Which AI is chosen is kept by the app (another window can have changed it). Without one there is
  // no AI panel. While Settings is open one may still be on its way.
  onMount(() => void chat.load());
  $effect(() => {
    if (open === 'ai' && chat.settings && !chat.on && !ed.showSettings) closeDock();
  });
  // Also while the panel is closed: an undone request is forgotten by the history after another edit.
  $effect(() => chat.note());
  // A design theme's artwork is redrawn whenever its design colours change.
  $effect(() => {
    ed.rev;
    ed.project;
    untrack(() => ed.syncDesignArt());
  });

  // The preview fits in the space the floating parts leave free.
  const GAP = 12;
  const DOCK = 64;
  const PANEL_MIN = 260;
  const INSPECTOR_MIN = 280;
  // Both side panels at your widths can leave the screen cramped (#41). Then both go to their
  // narrowest. Your saved widths stay as they are and come back once there's room. Resizing a
  // panel while they're narrow only lasts until a panel closes, so it never changes whether
  // they're crowded (worked out from the saved widths) halfway through a drag.
  let hostW = $state(0);
  let held = $state<{ panelWidth?: number; inspectorWidth?: number }>({});
  $effect(() => {
    if (!open || !inspecting) held = {};
  });
  const crowded = $derived.by(() => {
    if (!open || !inspecting || !hostW) return false;
    const free = hostW - (GAP + DOCK + 8 + prefs.v.panelWidth + 16) - (GAP + prefs.v.inspectorWidth + 16);
    return free < hostW * 0.55;
  });
  const panelW = $derived(held.panelWidth ?? (crowded ? Math.min(prefs.v.panelWidth, PANEL_MIN) : prefs.v.panelWidth));
  const inspectorW = $derived(held.inspectorWidth ?? (crowded ? Math.min(prefs.v.inspectorWidth, INSPECTOR_MIN) : prefs.v.inspectorWidth));
  /** A width set by hand: saved when there's room; while crowded, kept only until a panel closes. */
  function widen(which: 'panelWidth' | 'inspectorWidth', v: number) {
    if (crowded || held[which] !== undefined) held[which] = v;
    else prefs.v[which] = v;
  }
  const insetL = $derived(GAP + DOCK + (open ? 8 + panelW : 0) + 16);
  const insetR = $derived(inspecting ? GAP + inspectorW + 16 : 20);
  const insetB = 56;

  /** Clicking the empty area around the screen closes a panel that isn't pinned. */
  function onbackground(e: PointerEvent) {
    const t = e.target as HTMLElement;
    if (open && !prefs.v.pinPanel && t.classList.contains('host')) open = null;
  }

  function inField(t: EventTarget | null) {
    const el = t as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }

  let pasteWaiting = false;

  /** Ctrl+V: a picture on the clipboard becomes a new layer; otherwise copied parts are pasted. */
  function onpaste(e: ClipboardEvent) {
    if (inField(e.target) || chatKeeps(e.target, 'v') || !ed.project || ed.compare || ed.showSearch || ed.showSettings || ed.showShortcuts || ed.showGuide || ed.tour) return;
    pasteWaiting = false;
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    e.preventDefault();
    if (file) ed.pasteImage(file);
    else ed.paste();
  }

  /** Closing a panel that has the keyboard focus inside it gives the focus back to what opened it. */
  function handBack(panel: string, to: Element | null | undefined, fallback: () => Element | null) {
    const a = document.activeElement;
    if (!a?.closest(`[data-panel="${panel}"]`)) return;
    // Something that can take the focus outside the closing panel, or else the fallback.
    const usable = (t: Element | null | undefined): t is HTMLElement =>
      t instanceof HTMLElement && t.isConnected && t !== document.body && !t.closest(`[data-panel="${panel}"]`);
    if (usable(to)) {
      to.focus();
      if (document.activeElement === to) return;
    }
    const f = fallback();
    if (usable(f)) f.focus();
  }
  /** The dock's Add button, or else its first button (for a panel with no dock button, e.g. Library in Simple mode). */
  const dockStart = () => document.querySelector('[data-tour="add"]') ?? document.querySelector('[data-tour="dock"] button');
  function closeDock() {
    if (open) handBack('dock', document.querySelector(`[data-tour="panel-${open}"]`), dockStart);
    open = null;
  }
  /** What had the focus when the inspector opened (a layer row, the preview…). */
  let inspectorOpener: Element | null = null;
  $effect(() => {
    if (inspecting) untrack(() => (inspectorOpener = document.activeElement));
  });
  function closeInspector() {
    // Opened from the preview or a shortcut (focus on the page): the selected layer row if the
    // Layers list is open, or else the dock.
    handBack('inspector', inspectorOpener, () => {
      const row = ed.selected ? document.querySelector(`[data-layer="${CSS.escape(ed.selected)}"] button.row`) : null;
      return row ?? document.querySelector('[data-tour="panel-elements"]') ?? dockStart();
    });
    ed.selected = null;
  }

  // Leaving the six-consoles view removes the button that had the focus ('Back to editing' or a
  // tile): the focus goes to the preview's 'Show six consoles at once' button rather than the page.
  let sheetWas = false;
  $effect(() => {
    const now = ed.contactSheet;
    const was = sheetWas;
    sheetWas = now;
    if (was && !now)
      tick().then(() => {
        const a = document.activeElement;
        if (a && a !== document.body && a.isConnected) return;
        document.querySelector<HTMLElement>('[data-tour="preview"] button[aria-label="Show six consoles at once"]')?.focus();
      });
  });

  /** Widgets that use the arrow keys themselves (moving between their options). */
  const OWN_ARROWS = '[role="radiogroup"], [role="radio"], [role="tablist"], [role="tab"], [role="menu"], [role="menubar"], [role="toolbar"], [role="slider"], [role="separator"][tabindex]';
  /** The keys a [data-own-keys] part handles itself. */
  const OWN_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Escape']);

  function onkeydown(e: KeyboardEvent) {
    if (ed.showSearch || ed.showSettings || ed.showShortcuts || ed.showGuide || ed.tour) return;
    // A control that already handled the key (a picker moving between options…) keeps it.
    if (e.defaultPrevented) return;
    // A menu or popover handles its own keys (an Escape there closes only it).
    if (document.querySelector('[data-slot$="-content"][data-state="open"]')) return;
    if ((e.target as HTMLElement | null)?.closest?.('[data-slot$="-content"]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const typing = inField(e.target);
    const run = (f: () => void) => {
      e.preventDefault();
      f();
    };
    if (mod && k === 's') return run(() => ed.save());
    if (mod && k === 'k') return run(() => (ed.showSearch = true));
    if (mod && k === ',') return run(() => (ed.showSettings = true));
    if (mod && !e.shiftKey && !e.altKey && k === 'i' && chat.on) return run(() => chat.focusBox());
    // Compare is view-only (#72): undo and redo wait until it's off.
    if (mod && !e.shiftKey && k === 'z') return ed.compare ? e.preventDefault() : run(() => ed.undo());
    if (mod && (k === 'y' || (e.shiftKey && k === 'z'))) return ed.compare ? e.preventDefault() : run(() => ed.redo());
    if (mod && k === '0') return run(() => (ed.zoom = 'fit'));
    if (mod && k === '1') return run(() => (ed.zoom = 1));
    if (mod && (k === '=' || k === '+')) return run(() => (ed.zoom = Math.min(2, (typeof ed.zoom === 'number' ? ed.zoom : 0.5) * 1.25)));
    if (mod && k === '-') return run(() => (ed.zoom = Math.max(0.1, (typeof ed.zoom === 'number' ? ed.zoom : 0.5) / 1.25)));
    if (mod && k === "'") return run(() => prefs.set('showGrid', !prefs.v.showGrid));
    if (typing || chatKeeps(e.target, e.key)) return;
    // Compare with the last save (#72) is view-only: the line moves with Shift+← →, the plain
    // arrows still change game (or console), and the keys that edit parts do nothing.
    if (!mod && !e.altKey && k === 'c') return ed.compare || ed.canCompare ? run(() => ed.setCompare(!ed.compare)) : undefined;
    if (ed.compare) {
      // Another control that uses the arrows (a picker in a panel) keeps them.
      const widget = (e.target as HTMLElement | null)?.closest?.(`${OWN_ARROWS}, [data-own-keys]`);
      if (widget && !widget.classList.contains('compare') && OWN_KEYS.has(e.key)) return;
      if (e.key === 'Escape') return run(() => ed.setCompare(false));
      if (!mod && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return run(() => ed.nudgeCompare(e.key === 'ArrowLeft' ? -0.1 : 0.1));
      if (!mod && e.key.startsWith('Arrow')) {
        const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
        return run(() => (ed.view === 'system' ? ed.stepSystem(dir) : ed.stepGame(dir)));
      }
      if (e.key === 'PageDown') return run(() => ed.stepSystem(1));
      if (e.key === 'PageUp') return run(() => ed.stepSystem(-1));
      if (!mod && k === 'm') return run(() => (ed.soundOn = !ed.soundOn));
      if (e.key === '?') return run(() => (ed.showShortcuts = true));
      return;
    }
    if (e.key.startsWith('Arrow') && (e.target as HTMLElement | null)?.closest?.(OWN_ARROWS)) return;
    // A part marked data-own-keys moves and closes with its own window-level handler, which runs
    // after this one (so its preventDefault comes too late): leave it the moving keys and Escape.
    if (!mod && OWN_KEYS.has(e.key) && (e.target as HTMLElement | null)?.closest?.('[data-own-keys]')) return;
    if (mod && k === 'd') return run(() => ed.duplicate());
    if (mod && k === 'c') return run(() => ed.copy());
    if (mod && k === 'v') {
      // Not prevented, so the browser's paste event brings a copied picture (see onpaste). When
      // no paste event comes (nothing the webview can read), copied parts are pasted as before.
      pasteWaiting = true;
      setTimeout(() => {
        if (!pasteWaiting) return;
        pasteWaiting = false;
        ed.paste();
      }, 120);
      return;
    }
    if (mod && k === 'a') return run(() => ed.selectAll());
    if (mod && k === 'l') return run(() => ed.selection.forEach((n) => ed.setLocked(n, !ed.locked[n])));
    if (mod && e.key === ']') return run(() => ed.arrange(e.shiftKey ? 'front' : 'forward'));
    if (mod && e.key === '[') return run(() => ed.arrange(e.shiftKey ? 'back' : 'backward'));
    if (e.key === 'Delete' || e.key === 'Backspace') return ed.selection.length ? run(() => ed.deleteSelection()) : undefined;
    if (e.key === 'PageDown') return run(() => ed.stepSystem(1));
    if (e.key === 'PageUp') return run(() => ed.stepSystem(-1));
    if (!mod && k === 'p') return run(() => (ed.playAnimations = !ed.playAnimations));
    if (!mod && k === 'r') return run(() => ed.replayAnimations());
    if (!mod && k === 'm') return run(() => (ed.soundOn = !ed.soundOn));
    // With nothing selected, the arrows move through games (or consoles), as in RetroBat, and the animations play.
    if (!ed.selection.length && !mod && e.key.startsWith('Arrow')) {
      const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      return run(() => (ed.view === 'system' ? ed.stepSystem(dir) : ed.stepGame(dir)));
    }
    if (e.key === '?') return run(() => (ed.showShortcuts = true));
    if (ed.selection.length && e.key.startsWith('Arrow')) {
      const step = e.shiftKey ? 0.01 : 0.001;
      const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
      return run(() => ed.nudge(dx, dy));
    }
    if (e.key === 'Escape') {
      // First the selection, then a panel that isn't pinned.
      if (ed.selected) closeInspector();
      else if (open && !prefs.v.pinPanel) closeDock();
    }
  }
</script>

<svelte:window {onkeydown} {onpaste} />

{#snippet panelBody(id: PanelId)}
  {#if id === 'ai'}
    <ChatPanel />
  {:else if id === 'elements'}
    <ElementList />
  {:else if id === 'library'}
    <LibraryPanel />
  {:else if id === 'assets'}
    <AssetsPanel />
  {:else if id === 'presets'}
    <PresetsPanel />
  {:else if id === 'sound'}
    <SoundPanel />
  {:else if id === 'variables'}
    <VariablesPanel />
  {:else if id === 'options'}
    <OptionsPanel />
  {:else if id === 'history'}
    <HistoryPanel />
  {:else if id === 'explorer'}
    <ExplorerPanel />
  {:else if id === 'files'}
    <FilesPanel />
  {/if}
{/snippet}

{#snippet newChat()}
  <IconButton label="New chat" disabled={!chat.turns.length} onclick={() => (chat.newChat(), chat.focusBox())}><SquarePenIcon /></IconButton>
{/snippet}

<div class="flex h-screen flex-col overflow-hidden bg-[var(--canvas)]">
  <TopBar />
  <div class="relative min-h-0 flex-1" bind:clientWidth={hostW}>
    <main
      class="absolute inset-0 flex flex-col"
      style:--inset-l="{insetL}px"
      style:--inset-r="{insetR}px"
      style:--inset-b="{insetB}px"
      onpointerdowncapture={onbackground}
    >
      <div class="min-h-0 flex-1"><Preview /></div>
      {#if source}
        <section
          class="relative z-10 mb-3 h-[32vh] min-h-[150px] overflow-hidden rounded-2xl bg-card shadow-elev-3 ring-1 ring-foreground/8"
          style:margin-left="{insetL - 16}px"
          style:margin-right="{insetR - 16}px"
          transition:fly={{ y: 24, duration: 240, easing: cubicOut }}
        >
          <SourceView />
        </section>
      {/if}
    </main>

    <!-- Where edits go: an amber edge around the work area while edits are limited to one console or game. -->
    {#if scope.mode !== 'all'}
      <div class="pointer-events-none absolute inset-0 z-[5] rounded-[2px] shadow-[inset_0_0_0_2px_var(--scope),inset_0_0_40px_-12px_var(--scope)]" transition:fade={{ duration: 200 }}></div>
      <div class="pointer-events-none absolute top-3 z-[6] -translate-x-1/2 rounded-full bg-scope px-3 py-1 text-xs font-semibold text-black shadow-elev-2" style:left="calc(({insetL}px + 100% - {insetR}px) / 2)" transition:fly={{ y: -8, duration: 220, easing: cubicOut }}>
        Changes only go to {scope.mode === 'game' ? ed.gameName : ed.consoleName}
      </div>
    {/if}

    <div class="pointer-events-none absolute top-3 bottom-3 left-3 z-10 flex items-start gap-2">
      <div class="pointer-events-auto"><ToolDock bind:open /></div>
      {#if open && info}
        <div class="pointer-events-auto flex h-full" data-panel="dock" transition:fly={{ x: -16, duration: 220, easing: cubicOut }}>
          <FloatingPanel
            title={info.label}
            subtitle={info.help}
            min={PANEL_MIN}
            bind:width={() => panelW, (v) => widen('panelWidth', v)}
            onresized={() => prefs.save()}
            pinned={prefs.v.pinPanel}
            onpin={() => prefs.set('pinPanel', !prefs.v.pinPanel)}
            onclose={closeDock}
            header={open === 'ai' ? newChat : undefined}
          >
            {#key open}
              <div class="h-full" in:fade={{ duration: 150 }}>{@render panelBody(open)}</div>
            {/key}
          </FloatingPanel>
        </div>
      {/if}
    </div>

    {#if inspecting}
      <div class="absolute top-3 right-3 bottom-3 z-10 flex" data-panel="inspector" transition:fly={{ x: 24, duration: 260, easing: cubicOut }}>
        <FloatingPanel
          title={ed.selection.length > 1 ? `${ed.selection.length} elements` : el ? (ed.simple ? elementLabel(el.name) : el.name) : 'Inspector'}
          subtitle={ed.selection.length > 1 ? 'Line them up, or change them together' : el ? typeLabel(el.type) : ''}
          edge="left"
          min={INSPECTOR_MIN}
          bind:width={() => inspectorW, (v) => widen('inspectorWidth', v)}
          onresized={() => prefs.save()}
          onclose={closeInspector}
        >
          <QuickBar />
          <PropertyPanel inInspector />
        </FloatingPanel>
      </div>
    {/if}
  </div>
</div>

<AssetDragLayer />
