// Editor actions that ask before throwing away unsaved work, shared by the menu and the top bar.
import { question as ask } from '$lib/editor/question';
import { ed } from '$lib/editor.svelte';

export async function closeTheme() {
  if (ed.dirtyCount > 0) {
    const leave = await ask(`Close ${ed.project?.name} without saving your changes?`, {
      title: 'Unsaved changes',
      kind: 'warning',
      okLabel: 'Close without saving',
      cancelLabel: 'Keep editing',
    });
    if (!leave) return;
  }
  ed.closeTheme();
}

export async function launchRetroBat() {
  if (ed.dirtyCount > 0) {
    const go = await ask('You have unsaved changes, which RetroBat will not show. Launch anyway?', { title: 'Launch RetroBat', kind: 'warning', okLabel: 'Launch', cancelLabel: 'Cancel' });
    if (!go) return;
  }
  ed.launch();
}

export async function reloadFromDisk() {
  if (ed.dirtyCount) {
    const ok = await ask(`Read the theme from disk again? Your unsaved changes in ${ed.dirtyCount} file(s) will be lost.`, {
      title: 'Reload from disk',
      kind: 'warning',
      okLabel: 'Reload',
      cancelLabel: 'Keep editing',
    });
    if (!ok) return;
  }
  await ed.reloadFromDisk();
}

export const isActiveTheme = () => !!ed.project && ed.root?.activeTheme?.toLowerCase() === ed.project.name.toLowerCase();

/** Try it on the TV, after the health check when it found something. */
export const tryInRetroBat = () => ed.checkFirst('Try it anyway', () => ed.tryInRetroBat());

/** Export as zip, after the health check when it found something. */
export const exportTheme = () => ed.checkFirst('Export anyway', () => ed.exportZip());

/** Share the theme as one .zip with its preview, after the health check when it found something. */
export const shareTheme = () => ed.checkFirst('Share anyway', () => ed.shareTheme());

/** Export for ES-DE (#49). */
export const exportForEsde = () => (ed.showEsde = true);

/** Publish to the gallery, after the health check when it found something. */
export const publishTheme = () => ed.checkFirst('Publish anyway', () => (ed.showPublish = true));
