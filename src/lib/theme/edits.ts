import { applyPatch, attr, patchInsertChild, patchSetText, type Patch, type XElement } from '../xml/cst';
import type { ThemeFile, ThemeProject } from './project';
import { splitNames, type ResolvedElement, type Resolution, type Source } from './resolver';
import { scopeOf } from './consoles';

export interface Change {
  file: ThemeFile;
  patch: Patch;
}

/** A recorded change, as offsets into the file text after the transaction ran. */
export interface Applied {
  key: string;
  start: number;
  end: number;
  oldText: string;
  newText: string;
}

/** Several lines going into the same empty element (a place and a size, say) become one patch: apart, they would overlap. */
export function joinFills(changes: Change[]): Change[] {
  const out: Change[] = [];
  for (const c of changes) {
    const { fill, start, end, text } = c.patch;
    const i = fill ? out.findIndex((o) => o.file === c.file && o.patch.fill && o.patch.start === start && o.patch.end === end) : -1;
    if (i < 0) out.push(c);
    else out[i] = { file: c.file, patch: { ...out[i].patch, text: out[i].patch.text.slice(0, -fill!.tail.length) + text.slice(fill!.head.length) } };
  }
  return out;
}

/**
 * Applies several patches atomically. Patches in one file must not overlap; they're applied from
 * the end of the file backwards so earlier offsets stay valid. Returns the inverse transaction.
 */
/** A set of edits that would overlap inside one file (a bug in whoever made them). */
export class OverlapError extends Error {
  constructor(rel: string) {
    super(`Edits to ${rel} overlapped, so nothing was changed.`);
  }
}

export function applyChanges(project: ThemeProject, changes: Change[]): Applied[] {
  const byFile = new Map<ThemeFile, Patch[]>();
  for (const c of joinFills(changes)) {
    const list = byFile.get(c.file) ?? [];
    list.push(c.patch);
    byFile.set(c.file, list);
  }
  const applied: Applied[] = [];
  for (const [file, patches] of byFile) {
    patches.sort((a, b) => b.start - a.start);
    // Edits computed on the same text must not overlap; applied together they would cut text in
    // the wrong places (and so would their undo). Refuse instead of damaging the file.
    for (let i = 1; i < patches.length; i++) {
      const later = patches[i - 1];
      const earlier = patches[i];
      if (earlier.end > later.start || (earlier.start === later.start && earlier.end > earlier.start && later.end > later.start)) throw new OverlapError(file.rel);
    }
    if (patches.some((p) => p.start < 0 || p.end > file.src.length || p.end < p.start)) throw new OverlapError(file.rel);
  }
  for (const [file, patches] of byFile) {
    let src = file.src;
    const deltas = patches.map((p) => p.text.length - (p.end - p.start));
    patches.forEach((p, i) => {
      const oldText = src.slice(p.start, p.end);
      src = applyPatch(src, p);
      // Offsets of this patch after the patches before it in the file (applied later) shift it.
      let shift = 0;
      for (let j = i + 1; j < patches.length; j++) shift += deltas[j];
      applied.push({ key: file.key, start: p.start + shift, end: p.start + shift + p.text.length, oldText, newText: p.text });
    });
    project.setSource(file, src);
  }
  return applied;
}

/** Changes that undo `applied`. */
export function inverse(project: ThemeProject, applied: Applied[]): Change[] {
  return applied.map((a) => ({ file: project.files.get(a.key)!, patch: { start: a.start, end: a.end, text: a.oldText } }));
}

/** `${name}` when a value is exactly one variable reference. */
export function varRef(raw: string): string | null {
  const m = raw.trim().match(/^\$\{([^}]+)\}$/);
  return m ? m[1].trim() : null;
}

/** Views, element names and file a definition node is shared with, for warnings in the UI. */
export function sharing(src: Source): { views: string[]; names: string[] } {
  const names = splitNames(attr(src.node, 'name'));
  const parent = src.node.parent;
  const views = parent && (parent.name === 'view' || parent.name === 'customView') ? splitNames(attr(parent, 'name')) : [];
  return { views, names };
}

/**
 * Where a new property for this element goes: the last definition used only by this element in
 * this view, if any. Definitions limited to one console are skipped, so an edit made for every
 * console reaches every console.
 */
export function insertTarget(el: ResolvedElement, view: string): Source | null {
  const shared = el.defs.filter((d) => scopeOf(d.node) === null);
  const scored = (shared.length ? shared : el.defs).map((d, i) => {
    const s = sharing(d);
    const solo = s.names.length <= 1;
    const viewOnly = s.views.length === 1 && s.views[0] === view;
    return { d, score: (solo ? 2 : 0) + (viewOnly ? 1 : 0), i };
  });
  scored.sort((a, b) => b.score - a.score || b.i - a.i);
  return scored[0]?.d ?? null;
}

export function setTextChange(file: ThemeFile, node: XElement, value: string): Change {
  return { file, patch: patchSetText(file.doc, node, value) };
}

export function addPropChange(target: Source, prop: string, value: string): Change {
  return { file: target.file, patch: patchInsertChild(target.file.doc, target.node, `<${prop}>${escapeXml(value)}</${prop}>`) };
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Where a new element goes in `view`: the last `<view>` block in theme.xml that names only this
 * view, or a new block at the end of theme.xml.
 */
export function addElementChange(project: ThemeProject, res: Resolution, view: string, type: string, name: string, body: string, extra = true): Change {
  const entry = project.entry!;
  const v = res.views.get(view);
  // Never in a block kept for one console, TV shape or option: the part would only be there.
  const always = (n: XElement | null): boolean => !n || (attr(n, 'if') === undefined && always(n.parent));
  const blocks = (v?.defs ?? []).filter((d) => d.file === entry && splitNames(attr(d.node, 'name')).length === 1 && always(d.node));
  const markup = `<${type} name="${name}"${extra ? ' extra="true"' : ''}>\n${body
    .split('\n')
    .map((l) => '  ' + l)
    .join('\n')}\n</${type}>`;
  const block = blocks[blocks.length - 1];
  if (block) return { file: entry, patch: patchInsertChild(entry.doc, block.node, markup) };
  const root = entry.doc.root!;
  const tag = v?.custom ? 'customView' : 'view';
  const wrapped = `<${tag} name="${view}">\n${markup
    .split('\n')
    .map((l) => '  ' + l)
    .join('\n')}\n</${tag}>`;
  return { file: entry, patch: patchInsertChild(entry.doc, root, wrapped) };
}

/** A name not used yet in the view. */
export function uniqueName(res: Resolution, view: string, base: string): string {
  const used = res.views.get(view)?.elements ?? new Map();
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}${i}`)) return `${base}${i}`;
}
