// Values for one TV shape only (#71), written the way RetroBat reads them: a second definition of
// the same property, right after the one every shape uses, with if="${screen.ratio} == '4/3'".
// RetroBat sets screen.ratio to the nearest name in a fixed list ("4/3", "16/9", "16/10", "5/4"
// and others; Renderer::getAspectRatio), honours `if` on single properties
// (ThemeData::parseElement), and the later definition wins, so only that shape uses the value.

import { attr, escapeAttr, patchInsertAfter, patchInsertChild, type XElement } from '../xml/cst';
import { scopeOf } from './consoles';
import { setTextChange, type Change } from './edits';
import type { Ratio } from './context';
import type { HealthIssue } from './health';

/** A shape as people write it: 4:3. */
export const shapeName = (r: Ratio) => r.replace('/', ':');

export function shapeCondition(ratio: Ratio): string {
  return `\${screen.ratio} == '${ratio}'`;
}

const COND_RE = /^\s*\$?\{screen\.ratio\}\s*==\s*(['"])([^'"]+)\1\s*$/;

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
    if (shapeOf(def.node) === ratio) return [setTextChange(def.file, def.node, value)];
    if (scopeOf(def.node) !== null || shapeOf(def.node) !== null || def.conditional) return null;
    return [{ file: def.file, patch: patchInsertAfter(def.file.doc, def.node, markup(prop, ratio, value)) }];
  }
  if (!target || scopeOf(target.node) !== null) return null;
  return [{ file: target.file, patch: patchInsertChild(target.file.doc, target.node, markup(prop, ratio, value)) }];
}

/** The issues with each fix swapped for its `ratio`-only one (none where that isn't safe). */
export function withShapeFixes(issues: HealthIssue[], ratio: Ratio): HealthIssue[] {
  return issues.map((i) => {
    const changes = shapeFix(i, ratio);
    return { ...i, fix: changes && i.fit ? { label: i.fit.label, changes } : undefined };
  });
}
