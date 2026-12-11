// Values for one TV shape only (#71), written the way RetroBat reads them: a second definition of
// the same property, right after the one every shape uses, with if="${screen.ratio} == '4/3'".
// RetroBat sets screen.ratio to the nearest name in a fixed list ("4/3", "16/9", "16/10", "5/4"
// and others; Renderer::getAspectRatio), honours `if` on single properties
// (ThemeData::parseElement), and the later definition wins, so only that shape uses the value.

import { attr, escapeAttr, patchInsertAfter, patchInsertChild, type XElement } from '../xml/cst';
import { scopeOf, sharedIn } from './consoles';
import { setTextChange, type Change } from './edits';
import type { Ratio } from './context';
import type { Source } from './resolver';
import type { ThemeFile } from './project';
import type { HealthIssue } from './health';

/** A shape as people write it: 4:3. */
export const shapeName = (r: Ratio) => r.replace('/', ':');

export function shapeCondition(ratio: Ratio): string {
  return `\${screen.ratio} == '${ratio}'`;
}

const COND_RE = /^\s*\$?\{screen\.ratio\}\s*==\s*(['"])([^'"]+)\1\s*$/;

/** The TV shape a definition's own condition limits it to (not a block it sits in). */
export function ownShape(node: XElement): string | null {
  return attr(node, 'if')?.match(COND_RE)?.[2] ?? null;
}

/**
 * The last of the shape-only lines that follow `node` (the same property, each with its own
 * screen.ratio condition), or `node` itself. Values for one console go after these, so a console's
 * own value still wins on every shape.
 */
export function afterShapeLines(node: XElement): XElement {
  const sibs = node.parent?.children ?? [];
  let last = node;
  for (let i = sibs.indexOf(node) + 1; i < sibs.length; i++) {
    const n = sibs[i];
    // Text between properties is only spacing.
    if (n.kind === 'text' || n.kind === 'comment') continue;
    if (n.kind !== 'element' || n.name !== node.name || !ownShape(n)) break;
    last = n;
  }
  return last;
}

/** The TV shape a definition is limited to: from its own condition or a block it sits in. */
export function shapeOf(node: XElement): string | null {
  for (let n: XElement | null = node; n; n = n.parent) {
    const c = attr(n, 'if')?.match(COND_RE)?.[2];
    if (c) return c;
  }
  return null;
}

function markup(prop: string, ratio: Ratio, value: string): string {
  const text = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<${prop} if="${escapeAttr(shapeCondition(ratio))}">${text}</${prop}>`;
}

/**
 * The changes that fix a fit issue on `ratio` only, leaving every other shape as it is: the shape's
 * own line when there is one, else a new one after the shared definition (or in the element when
 * nothing sets the property). Null when that isn't safe: the value now comes from a definition for
 * one console or under some other condition, which a new line would reach past.
 */
export function shapeFix(issue: HealthIssue, ratio: Ratio): Change[] | null {
  const fit = issue.fit;
  if (!fit) return null;
  const { def, target, prop, value } = fit;
  if (def) {
    // A value through a ${variable}: a number for 4:3 would hide the variable's other values
    // (per console, per theme option) and later changes to it there.
    if (def.raw.includes('${')) return null;
    if (shapeOf(def.node) === ratio) return [setTextChange(def.file, def.node, value)];
    if (scopeOf(def.node) !== null || shapeOf(def.node) !== null || def.conditional) return null;
    return [{ file: def.file, patch: patchInsertAfter(def.file.doc, def.node, markup(prop, ratio, value)) }];
  }
  if (!target || scopeOf(target.node) !== null) return null;
  return [{ file: target.file, patch: patchInsertChild(target.file.doc, target.node, markup(prop, ratio, value)) }];
}

/**
 * The issues with each fix swapped for its `ratio`-only one (none where that isn't safe). Parts that
 * share one definition get one line between them: the smallest font size fits them all; positions
 * that differ can't be shared, so those get no fix. `skip` leaves out files (a game's own, which its edits write differently).
 */
export function withShapeFixes(issues: HealthIssue[], ratio: Ratio, skip?: (f: ThemeFile) => boolean): HealthIssue[] {
  // Issues that would write the same property at the same place.
  const groups = new Map<XElement, Map<string, HealthIssue[]>>();
  for (const i of issues) {
    const f = i.fit;
    const at = f?.def?.node ?? f?.target?.node;
    if (!f || !at) continue;
    const byProp = groups.get(at) ?? new Map<string, HealthIssue[]>();
    groups.set(at, byProp);
    byProp.set(f.prop, [...(byProp.get(f.prop) ?? []), i]);
  }
  const fixes = new Map<HealthIssue, HealthIssue['fix']>();
  for (const same of [...groups.values()].flatMap((m) => [...m.values()])) {
    const f = same[0].fit!;
    const file = (f.def ?? f.target)?.file;
    if (!file || skip?.(file)) continue;
    let value = f.value;
    if (same.length > 1) {
      if (f.prop !== 'fontSize' && same.some((i) => i.fit!.value !== f.value)) continue;
      value = String(Math.min(...same.map((i) => Number(i.fit!.value))));
    }
    const changes = shapeFix({ ...same[0], fit: { ...f, value } }, ratio);
    if (!changes) continue;
    // One fix object for them all, so Fix all writes the line once.
    const fix = { label: f.label, changes };
    for (const i of same) fixes.set(i, fix);
  }
  return issues.map((i) => ({ ...i, fix: fixes.get(i) }));
}

/**
 * Where an edit for every shape goes when the preview shows `ratio` (#71), if that's a line for this
 * shape only, and whether removing it brings back a value every shape uses.
 */
export function shapeTarget<T extends Source>(history: T[] | undefined, ratio: Ratio): { def: T; reset: boolean } | null {
  const def = sharedIn(history);
  if (!def || ratio === '16/9' || shapeOf(def.node) !== ratio) return null;
  const reset = ownShape(def.node) === ratio && !!history?.some((d) => d !== def && shapeOf(d.node) === null && scopeOf(d.node) === null);
  return { def, reset };
}
