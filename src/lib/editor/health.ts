// The theme health check in the editor: fixing, showing and ignoring what it finds, and checking
// before the theme leaves the app (Try it in RetroBat, Export).
// Part of the editor (editor.svelte.ts): each function is a method of the editor (`this`),
// attached to it there, so callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import type { HealthIssue } from '../theme/health';
import { elementLabel } from '../friendly';
import { shapeName } from '../theme/shapes';
import { fixedMessage, READ_NAMES, type ReadRole } from '../theme/readability';

/** Applies one issue's fix as one undo step. The list re-checks by itself afterwards. */
export function fixHealth(this: Editor, issue: HealthIssue) {
  if (!issue.fix || this.everyConsole('Fixes')) return;
  // A theme-wide color (#62): the nudge worked out by the check, with its own words.
  const role = issue.key.startsWith('readable|') ? (issue.key.slice(9) as ReadRole) : null;
  const only = this.healthShape && this.settings.ratio !== '16/9' ? ` for ${shapeName(this.settings.ratio)} only` : '';
  this.commit(role ? `readable ${READ_NAMES[role].toLowerCase()}` : `fix${only}: ${elementLabel(issue.element)}`, issue.fix.changes);
  if (role) {
    const ok = !this.readable?.warnings.some((w) => w.fix === role);
    this.notify(fixedMessage(role, ok), ok ? undefined : 'error');
  }
}

/** Every fix there is, together as one undo step. */
export function fixAllHealth(this: Editor) {
  if (this.everyConsole('Fixes')) return;
  // From the shape pill (#71), the fixes are for that TV shape only.
  const shape = this.healthShape && this.settings.ratio !== '16/9' ? shapeName(this.settings.ratio) : null;
  const issues = (shape ? this.shapeIssues : this.healthIssues).filter((i) => i.fix);
  if (!issues.length) return;
  this.group(`${issues.length} fixes from the health check`, () => {
    // Each fix was worked out on the theme as it is now, so they go in as one change.
    // Parts sharing one definition share one fix: write it once.
    const changes = [...new Set(issues.map((i) => i.fix))].flatMap((f) => f?.changes ?? []);
    if (changes.length) this.commit(shape ? `fixes for ${shape} only` : 'health check fixes', changes);
  });
  const n = `${issues.length} thing${issues.length === 1 ? '' : 's'}`;
  this.notify(shape ? `Fixed ${n} for ${shape} only; 16:9 stays as it is. Save to keep it, or Ctrl+Z to undo.` : `Fixed ${n}. Save to keep it, or Ctrl+Z to undo.`);
}

/** Closes the check and shows the part on its screen, selected. */
export function showHealthIssue(this: Editor, issue: HealthIssue) {
  this.showHealth = false;
  this.healthThen = null;
  this.healthShape = false;
  const view = issue.views[0];
  if (view && view !== this.view) this.showScreen({ view, file: 'theme.xml' });
  if (issue.element) this.selected = issue.element;
}

/** Opens Check theme with only what doesn't fit on the TV shape the preview shows (#71). */
export function checkShape(this: Editor) {
  this.healthThen = null;
  this.healthShape = true;
  this.showHealth = true;
}

/**
 * Runs `run` straight away when the theme looks fine; otherwise opens the check first, with a
 * button to carry on anyway. "Text cut short" alone doesn't open it: a very long name being cut
 * with "..." is normal, so it only shows in the dialog and the top bar's count.
 */
export function checkFirst(this: Editor, label: string, run: () => void) {
  if (!this.healthIssues.some((i) => i.kind !== 'cut-short')) return run();
  this.healthThen = { label, run };
  this.healthShape = false;
  this.showHealth = true;
}
