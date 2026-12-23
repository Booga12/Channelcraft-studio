// RetroBat's clipRect: the part of the screen a picture or text shows in, for the preview.

import type { ResolvedElement } from './resolver';

/** Where the element sits: its position in pixels, and its origin as shares of its own size. */
export interface ClipBox {
  x: number;
  y: number;
  ox: number;
  oy: number;
  rotation: number;
}

/**
 * The CSS clip-path for an element, or undefined when it shows whole. Written from the element's
 * own corner, which its origin places by a share of a size that may not be known yet.
 *
 * Shown whole too: a turned picture (RetroBat doesn't turn the rectangle with it), and one whose
 * storyboard moves the rectangle (a picture that wipes in), which the preview can't play: it
 * would stay hidden. A side of 0 reaches the edge of the screen.
 */
export function clipPath(el: Pick<ResolvedElement, 'type' | 'props' | 'complex'>, box: ClipBox, W: number, H: number): string | undefined {
  if (el.type !== 'image' && el.type !== 'text') return undefined;
  const r = (el.props.get('clipRect')?.value ?? '').trim().split(/\s+/).map(Number);
  if (r.length !== 4 || r.some((n) => !Number.isFinite(n)) || r.every((n) => n === 0) || box.rotation) return undefined;
  const moves = el.complex.some((c) => c.name === 'storyboard' && c.node.children.some((n) => 'attrs' in n && n.attrs.some((a) => a.name === 'property' && a.value.trim().toLowerCase() === 'cliprect')));
  if (moves) return undefined;
  const at = (v: number, screen: number, corner: number, origin: number) => `calc(${v * screen - corner}px + ${origin * 100}%)`;
  const [x0, x1] = [r[0], r[2] ? r[0] + r[2] : 1].map((v) => at(v, W, box.x, box.ox));
  const [y0, y1] = [r[1], r[3] ? r[1] + r[3] : 1].map((v) => at(v, H, box.y, box.oy));
  return `polygon(${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1})`;
}
