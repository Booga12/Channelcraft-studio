// Copy, paste, duplicate, rename and delete elements, select them, and move, line up and layer them.
// Part of the editor (editor.svelte.ts): each function is a method of the editor (`this`),
// attached to it there, so callers use ed.<name>(...).

import type { Editor } from '../editor.svelte';
import { addElementChange, type Change } from '../theme/edits';
import { consoleScreenPath, NATIVE_BINDINGS } from '../theme/library';
import { dirname, join, relative } from '../path';
import { elementLabel } from '../friendly';
import { attr, elements, keepBreaks, patchRemoveNode, patchSetAttr, textOf } from '../xml/cst';
import { fmtNum, parsePair } from '../theme/schema';
import { reorder, zIndexFor } from '../theme/layers';
import { zOf } from '../render';
import { alsoOn, alsoOnChanges } from '../theme/alsoOn';
import { noteYours } from '../theme/presets';
import type { GameEdit } from '../theme/perGame';
import { notingTaken } from './missing';
import { consoleOf, sharedIn } from '../theme/consoles';
import { viewLabel } from '../friendly';

/** Properties of an element as written, with relative paths made relative to theme.xml. */
export function snapshotElement(this: Editor, name: string) {
  const el = this.currentView?.elements.get(name);
  const p = this.project;
  if (!el || !p) return null;
  const props: Record<string, string> = {};
  // The same with files named from the theme's folder, for a game's own file: that's in another folder (#95).
  const fromTheme: Record<string, string> = {};
  const vars = this.res?.vars;
  for (const [k, def] of el.props) {
    const raw = def.raw.replace(/\$\{([^}]+)\}/g, (m, n: string) => {
      const said = vars?.get(n.trim())?.raw ?? '';
      return /^\.\.?\//.test(said) ? said : m;
    });
    fromTheme[k] = raw.replace(/(^|["'])(\.\.?\/[^"']*)/g, (_, q: string, path: string) => `${q}\${themePath}/${relative(p.dir, join(dirname(def.file.abs), path)).replace(/^\.\//, '')}`);
    let v = def.raw;
    if (/^\.\.?\//.test(def.value.trim()) && !v.includes('${')) v = relative(p.dir, join(dirname(def.file.abs), def.value.trim()));
    props[k] = v;
  }
  // RetroBat's own artwork elements become regular elements that read the same data.
  const binding = NATIVE_BINDINGS[name];
  if (binding && !props[binding.prop]) props[binding.prop] = binding.value;
  return { type: el.type, name: el.name, props, fromTheme };
}

export function copy(this: Editor) {
  const items = this.selection.map((n) => this.snapshotElement(n)).filter((x): x is NonNullable<typeof x> => !!x);
  if (!items.length) return;
  this.clipboard = items;
  this.notify(`Copied ${items.length === 1 ? elementLabel(items[0].name) : `${items.length} elements`}`);
}

/** Pastes copies a little down and to the right, as new elements on this screen. */
export function paste(this: Editor, offset = 0.02) {
  const p = this.project;
  const res = this.res;
  if (!p || !res || !this.clipboard.length) return;
  const changes: Change[] = [];
  const edits: GameEdit[] = [];
  const names: string[] = [];
  const used = new Set(this.currentView?.elements.keys() ?? []);
  for (const item of this.clipboard) {
    const base = item.name.replace(/^md_/, '').replace(/\d+$/, '') || item.type;
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}${i}`;
    used.add(name);
    const props = { ...item.props, ...(this.gameEditing ? item.fromTheme : {}) };
    // The console screen has no current game: game artwork becomes a random game's (as RetroBat offers there).
    if (this.view === 'system' && props.path) props.path = consoleScreenPath(item.type, props.path) ?? props.path;
    const pos = parsePair(props.pos);
    if (pos) props.pos = `${fmtNum(Math.round((pos[0] + offset) * 1000) / 1000)} ${fmtNum(Math.round((pos[1] + offset) * 1000) / 1000)}`;
    const body = Object.entries(props)
      .map(([k, v]) => `<${k}>${keepBreaks(v.replace(/&/g, '&amp;').replace(/</g, '&lt;'))}</${k}>`)
      .join('\n');
    if (this.gameEditing) edits.push({ name, type: item.type, props: {}, extra: true, body });
    else changes.push(addElementChange(p, res, this.view, item.type, name, this.partBody(body)));
    names.push(name);
  }
  if (edits.length) {
    if (this.gameSet(names.length === 1 ? `pasting ${elementLabel(names[0])}` : `pasting ${names.length} elements`, edits)) this.selection = names;
    return;
  }
  this.commit(names.length === 1 ? `pasting ${elementLabel(names[0])}` : `pasting ${names.length} elements`, changes);
  this.selection = names;
}

export function duplicate(this: Editor) {
  const saved = this.clipboard;
  this.copy();
  this.paste();
  this.clipboard = saved;
}

/** Renames an element of this theme (RetroBat's own elements keep their names). */
export function rename(this: Editor, name: string, next: string) {
  const el = this.currentView?.elements.get(name);
  const clean = next.trim().replace(/[^\w-]+/g, '-');
  if (!el || !clean || clean === name) return;
  if (!el.extra) {
    this.notify('RetroBat’s own elements keep their names, so RetroBat can fill them in', 'error');
    return;
  }
  if (this.currentView?.elements.has(clean)) {
    this.notify(`There's already an element called “${clean}” on this screen`, 'error');
    return;
  }
  const changes: Change[] = [];
  const seen = new Set<string>();
  for (const d of el.defs) {
    const id = `${d.file.key}:${d.node.start}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const names = (d.node.attrs.find((a) => a.name === 'name')?.value ?? '').split(',').map((s) => s.trim());
    changes.push({ file: d.file, patch: patchSetAttr(d.file.doc, d.node, 'name', names.map((n) => (n === name ? clean : n)).join(', ')) });
  }
  this.commit(`renaming to ${clean}`, changes);
  this.selected = clean;
}

/** Edits for one console never merge into another's undo step (#89). */
const scoped = (ed: Editor, coalesce?: string) => (coalesce && ed.consoleOnly ? `${coalesce}@${ed.consoleTheme}` : coalesce);

/** Sets several properties of one element as a single undo step. */
export function setProps(this: Editor, elementName: string, props: Record<string, string>, coalesce?: string) {
  if (this.gameEditing) return void this.gameSetMany(`changes to ${elementLabel(elementName)}`, { [elementName]: props }, coalesce);
  this.commit(`changes to ${elementLabel(elementName)}`, this.propChanges(elementName, props), scoped(this, coalesce));
  this.warnOwnValues({ [elementName]: props });
}

/** Sets properties on several elements at once (group moves, align, distribute). */
export function setPropsMany(this: Editor, label: string, updates: Record<string, Record<string, string>>, coalesce?: string) {
  if (this.gameEditing) return void this.gameSetMany(label, updates, coalesce);
  const changes = Object.entries(updates).flatMap(([name, props]) => this.propChanges(name, props));
  this.commit(label, changes, scoped(this, coalesce));
  this.warnOwnValues(updates);
}

/** Moves every selected element by (dx, dy) screen fractions from the given start positions. */
export function moveSelection(this: Editor, start: Record<string, [number, number]>, dx: number, dy: number, coalesce: string) {
  const r = (n: number) => String(Math.round(n * 1000) / 1000);
  const updates: Record<string, Record<string, string>> = {};
  for (const [name, [x, y]] of Object.entries(start)) updates[name] = { pos: `${r(x + dx)} ${r(y + dy)}` };
  this.setPropsMany(this.selection.length > 1 ? `moving ${this.selection.length} elements` : `position of ${elementLabel(this.selected ?? '')}`, updates, coalesce);
}

export function nudge(this: Editor, dx: number, dy: number) {
  const start: Record<string, [number, number]> = {};
  for (const n of this.selection) {
    const el = this.currentView?.elements.get(n);
    if (el && !this.locked[n]) start[n] = parsePair(el.props.get('pos')?.value) ?? [0, 0];
  }
  if (Object.keys(start).length) this.moveSelection(start, dx, dy, `nudge.${this.selection.join(',')}`);
}

/** Aligns the selection (one element: to the screen; several: to each other). */
export function align(this: Editor, mode: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') {
  const names = this.selection.filter((n) => this.rects[n] && !this.locked[n]);
  if (!names.length) return;
  const rs = names.map((n) => this.rects[n]);
  const toScreen = names.length === 1;
  const minX = toScreen ? 0 : Math.min(...rs.map((r) => r.x));
  const maxX = toScreen ? 1 : Math.max(...rs.map((r) => r.x + r.w));
  const minY = toScreen ? 0 : Math.min(...rs.map((r) => r.y));
  const maxY = toScreen ? 1 : Math.max(...rs.map((r) => r.y + r.h));
  const updates: Record<string, Record<string, string>> = {};
  for (const n of names) {
    const el = this.currentView!.elements.get(n)!;
    const r = this.rects[n];
    const [x, y] = parsePair(el.props.get('pos')?.value) ?? [0, 0];
    let nx = x;
    let ny = y;
    if (mode === 'left') nx = x + (minX - r.x);
    if (mode === 'right') nx = x + (maxX - (r.x + r.w));
    if (mode === 'hcenter') nx = x + ((minX + maxX) / 2 - (r.x + r.w / 2));
    if (mode === 'top') ny = y + (minY - r.y);
    if (mode === 'bottom') ny = y + (maxY - (r.y + r.h));
    if (mode === 'vcenter') ny = y + ((minY + maxY) / 2 - (r.y + r.h / 2));
    updates[n] = { pos: `${fmtNum(Math.round(nx * 1000) / 1000)} ${fmtNum(Math.round(ny * 1000) / 1000)}` };
  }
  this.setPropsMany('align', updates);
}

/** Spaces three or more selected elements evenly. */
export function distribute(this: Editor, axis: 'h' | 'v') {
  const names = this.selection.filter((n) => this.rects[n] && !this.locked[n]);
  if (names.length < 3) {
    this.notify('Select three or more elements to space them evenly');
    return;
  }
  const key = axis === 'h' ? 'x' : 'y';
  const size = axis === 'h' ? 'w' : 'h';
  const sorted = [...names].sort((a, b) => this.rects[a][key] - this.rects[b][key]);
  const first = this.rects[sorted[0]];
  const last = this.rects[sorted[sorted.length - 1]];
  const total = sorted.reduce((s, n) => s + this.rects[n][size], 0);
  const gap = (last[key] + last[size] - first[key] - total) / (sorted.length - 1);
  let cursor = first[key];
  const updates: Record<string, Record<string, string>> = {};
  for (const n of sorted) {
    const r = this.rects[n];
    const el = this.currentView!.elements.get(n)!;
    const [x, y] = parsePair(el.props.get('pos')?.value) ?? [0, 0];
    const d = cursor - r[key];
    updates[n] = { pos: axis === 'h' ? `${fmtNum(Math.round((x + d) * 1000) / 1000)} ${fmtNum(y)}` : `${fmtNum(x)} ${fmtNum(Math.round((y + d) * 1000) / 1000)}` };
    cursor += r[size] + gap;
  }
  this.setPropsMany('distribute', updates);
}

/** Layer order: 'front', 'back', or one step 'forward' / 'backward'. */
export function arrange(this: Editor, how: 'front' | 'back' | 'forward' | 'backward') {
  const v = this.currentView;
  if (!v || !this.selection.length) return;
  const all = [...v.elements.values()].map((e) => ({ name: e.name, z: zOf(e) }));
  const zs = all.map((a) => a.z);
  const updates: Record<string, Record<string, string>> = {};
  for (const n of this.selection) {
    const el = v.elements.get(n);
    if (!el) continue;
    const z = zOf(el);
    let nz = z;
    if (how === 'front') nz = Math.max(...zs) + 1;
    if (how === 'back') nz = Math.max(0, Math.min(...zs) - 1);
    if (how === 'forward') nz = (zs.filter((x) => x > z).sort((a, b) => a - b)[0] ?? z) + 1;
    if (how === 'backward') nz = Math.max(0, (zs.filter((x) => x < z).sort((a, b) => b - a)[0] ?? z) - 1);
    updates[n] = { zIndex: String(nz) };
  }
  this.setPropsMany('layer order', updates);
}

/**
 * Moves layers (Layers panel drag and drop) so they sit just above `before`, or at the bottom
 * when it's null, keeping their own order. One undo step.
 */
export function moveLayers(this: Editor, names: string[], before: string | null) {
  const layers = this.layers.map((e) => ({ name: e.name, z: zOf(e) }));
  const moving = layers.filter((l) => names.includes(l.name)).map((l) => l.name);
  if (!moving.length || (before !== null && moving.includes(before))) return;
  const order = reorder(layers, moving, before);
  if (order.every((l, i) => l.name === layers[i].name)) return;
  const z = zIndexFor(order, new Set(moving));
  const updates = Object.fromEntries(Object.entries(z).map(([n, v]) => [n, { zIndex: String(v) }]));
  this.setPropsMany(moving.length > 1 ? `layer order of ${moving.length} layers` : `layer order of ${elementLabel(moving[0])}`, updates);
}

/**
 * Deletes parts while changes go to one console only (#89): one that is only there really goes,
 * any other is hidden on this console, so the other consoles keep theirs.
 */
function deleteHere(ed: Editor, names: string[]): number {
  const v = ed.currentView;
  const mine: string[] = [];
  const hide: string[] = [];
  for (const n of names) {
    const h = v?.elements.get(n)?.history.get('visible') ?? [];
    const off = (s?: string) => /^(false|0)$/i.test(s?.trim() ?? '');
    if (!v?.elements.has(n)) continue;
    // Every console's lines, not only the ones this console reads.
    const elsewhere = v.elements.get(n)!.defs.some((d) => elements(d.node).some((c) => c.name === 'visible' && consoleOf(c) && consoleOf(c) !== ed.consoleTheme && !off(textOf(d.file.doc, c))));
    (off(sharedIn(h)?.value) && !elsewhere && v.elements.get(n)!.extra ? mine : hide).push(n);
  }
  const what = (l: string[]) => (l.length === 1 ? elementLabel(l[0]) : `${l.length} parts`);
  ed.group(`deleting ${what(names)} for ${ed.consoleName}`, () => {
    if (hide.length) ed.setPropsMany(`hiding ${what(hide)} for ${ed.consoleName}`, Object.fromEntries(hide.map((n) => [n, { visible: 'false' }])));
    for (const n of mine) {
      const changes = [...new Map((ed.currentView?.elements.get(n)?.defs ?? []).map((d) => [`${d.file.key}:${d.node.start}`, d])).values()].map((d) => ({ file: d.file, patch: patchRemoveNode(d.file.doc, d.node) }));
      if (changes.length) ed.commit(`deleting ${elementLabel(n)}`, changes);
    }
  });
  ed.selection = [];
  if (hide.length) ed.notify(`${what(hide)[0].toUpperCase()}${what(hide).slice(1)} hidden on ${ed.consoleName} only. To delete it everywhere, switch to “All consoles”.`);
  return hide.length + mine.length;
}

interface Deleted {
  removed: number;
  kept: number;
  /** Nothing was removed, and the user has been told why. */
  told?: boolean;
}

/** Removes the definitions that belong to this element alone; shared blocks are left alone. */
export function deleteElement(this: Editor, elementName: string): Deleted {
  return notingTaken(this, () => deleteOne.call(this, elementName));
}

function deleteOne(this: Editor, elementName: string): Deleted {
  const el = this.currentView?.elements.get(elementName);
  if (!el) return { removed: 0, kept: 0 };
  if (this.consoleOnly && !this.gameEditing) return { removed: deleteHere(this, [elementName]), kept: 0 };
  if (this.gameEditing) return deleteForGame(this, [elementName]) ? { removed: 1, kept: 0 } : { removed: 0, kept: 0, told: true };
  // A part shown on several game lists (#30) comes off this one only.
  const off = this.project && this.res && this.screenFile === 'theme.xml' ? alsoOnChanges(this.project, this.res, this.view, elementName, this.view, false) : null;
  if (off) {
    this.commit(`taking ${elementLabel(elementName)} off ${viewLabel(this.view)}`, off);
    this.selected = null;
    return { removed: 1, kept: 0 };
  }
  const own = el.defs.filter((d) => {
    const names = (d.node.attrs.find((a) => a.name === 'name')?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const parentNames = (d.node.parent?.attrs.find((a) => a.name === 'name')?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return names.length <= 1 && parentNames.length === 1 && parentNames[0] === this.view;
  });
  const unique = [...new Map(own.map((d) => [`${d.file.key}:${d.node.start}`, d])).values()];
  if (unique.length) {
    this.commit(
      `delete ${elementName}`,
      unique.map((d) => ({ file: d.file, patch: patchRemoveNode(d.file.doc, d.node) })),
    );
    this.selected = null;
  }
  return { removed: unique.length, kept: el.defs.length - unique.length };
}

/**
 * Deletes parts while changes go to one game only (#95): one that only this game has really goes,
 * any other is hidden for this game, so the other games keep theirs. One undo step. False when
 * nothing could go; the user has been told why.
 */
function deleteForGame(ed: Editor, names: string[]): boolean {
  // Its lines for this screen alone, in this game's own file: anything else can't be taken out whole.
  const lines = (n: string) => {
    const defs = ed.currentView?.elements.get(n)?.defs ?? [];
    const own = !!defs.length && defs.every((d) => d.file === ed.gameFile && !(attr(d.node, 'name') ?? '').includes(',') && !!d.node.parent && attr(d.node.parent, 'name')?.trim() === ed.view);
    return own ? [...new Map(defs.map((d) => [d.node.start, d])).values()] : null;
  };
  const here = names.filter((n) => ed.currentView?.elements.has(n));
  const mine = here.filter(lines);
  const hide = here.filter((n) => !mine.includes(n));
  const what = (l: string[]) => (l.length === 1 ? elementLabel(l[0]) : `${l.length} elements`);
  const mark = ed.undoStack.at(-1);
  ed.group(mine.length ? `deleting ${what(here)} for ${ed.gameName}` : `hiding ${what(here)} for ${ed.gameName}`, () => {
    if (hide.length) ed.gameSetMany(`hiding ${what(hide)}`, Object.fromEntries(hide.map((n) => [n, { visible: 'false' }])));
    // Looked up after the hiding, which moves the text in the same file.
    const gone = mine.flatMap((n) => (lines(n) ?? []).map((d) => ({ file: d.file, patch: patchRemoveNode(d.file.doc, d.node) })));
    if (gone.length) ed.commit(`deleting ${what(mine)}`, gone);
  });
  if (mine.length) ed.selection = ed.selection.filter((n) => !mine.includes(n));
  return ed.undoStack.at(-1) !== mark;
}

/** Deletes every selected element's own definitions in one undo step. */
export function deleteSelection(this: Editor) {
  notingTaken(this, () => deleteSelected.call(this));
}

function deleteSelected(this: Editor) {
  const v = this.currentView;
  if (!v || !this.selection.length) return;
  if (this.consoleOnly && !this.gameEditing) return void deleteHere(this, this.selection);
  if (this.gameEditing) return void deleteForGame(this, this.selection);
  const changes: Change[] = [];
  const seen = new Set<string>();
  let kept = 0;
  for (const name of this.selection) {
    const el = v.elements.get(name);
    if (!el) continue;
    // A part shown on several game lists (#30) comes off this one only.
    const off = this.project && this.res && this.screenFile === 'theme.xml' ? alsoOnChanges(this.project, this.res, this.view, name, this.view, false) : null;
    if (off) {
      changes.push(...off);
      continue;
    }
    for (const d of el.defs) {
      const names = (d.node.attrs.find((a) => a.name === 'name')?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const parentNames = (d.node.parent?.attrs.find((a) => a.name === 'name')?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const own = names.length <= 1 && parentNames.length === 1 && parentNames[0] === this.view;
      const id = `${d.file.key}:${d.node.start}`;
      if (!own) {
        kept++;
        continue;
      }
      if (seen.has(id)) continue;
      seen.add(id);
      changes.push({ file: d.file, patch: patchRemoveNode(d.file.doc, d.node) });
    }
  }
  if (!changes.length) {
    this.notify('These elements are shared with other screens, so they can’t be deleted here. Hide them instead.', 'error');
    return;
  }
  this.commit(this.selection.length > 1 ? `deleting ${this.selection.length} elements` : `deleting ${elementLabel(this.selection[0])}`, changes);
  this.selection = [];
  if (kept) this.notify(`Deleted. ${kept} shared definition(s) were kept; hide those if needed.`);
}

export function selectAll(this: Editor) {
  const v = this.currentView;
  if (!v) return;
  this.selection = [...v.elements.keys()].filter((n) => !this.locked[n] && this.rects[n] && !(this.rects[n].w > 0.98 && this.rects[n].h > 0.98));
}

/** Where a part on this game list is also shown, and where it could be (#30). */
export function alsoOnFor(this: Editor, name: string) {
  void this.rev;
  const p = this.project;
  const res = this.res;
  if (!p || !res || this.screenFile !== 'theme.xml') return { screens: [] };
  return alsoOn(p, res, this.view, name);
}

/** Shows a part on another game list too, or takes it off there (#30). One part either way. */
export function setAlsoOn(this: Editor, name: string, view: string, on: boolean) {
  const p = this.project;
  const res = this.res;
  if (!p || !res || this.sharedOnly('The game lists a part is on') || this.everyConsole('The game lists a part is on')) return;
  const changes = alsoOnChanges(p, res, this.view, name, view, on);
  if (!changes) return void this.notify(alsoOn(p, res, this.view, name).why ?? `Couldn't change where ${elementLabel(name)} shows.`, 'error');
  // Out of the design's block now: noted there, so the next design keeps it on show (#88).
  if (on) for (const v of [this.view, view]) changes.push(...noteYours(p, v, name));
  const go = () => this.commit(`${on ? 'showing' : 'taking off'} ${elementLabel(name)} ${on ? 'on' : 'from'} ${viewLabel(view)}`, changes);
  if (on) go();
  else notingTaken(this, go);
}
