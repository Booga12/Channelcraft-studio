// A small picture of a moving background in the theme's colours, which plays while it (or the
// button around it) is pointed at or focused. Used by the moving background picker and the
// suggestions (#63).
import { drawMovingBg, H, W } from '$lib/theme/movingBg';
import type { Palette6 } from '$lib/theme/designs';
import { soon } from '$lib/soon';

export const TW = 320;
export const TH = 180;

function draw(canvas: HTMLCanvasElement, id: string, p: Palette6 | null, t: number) {
  const c = canvas.getContext('2d');
  if (!c || !p) return;
  c.setTransform(TW / W, 0, 0, TH / H, 0, 0);
  drawMovingBg(c, id, p, t);
}

/** Draws a still of the scene, and plays it while the tile is pointed at or focused. */
/** `now`: draw it before it's first shown; otherwise the panel around it shows first (#81). */
export function movingThumb(canvas: HTMLCanvasElement, arg: { id: string; p: Palette6 | null; now?: boolean }) {
  let a: { id: string; p: Palette6 | null } = arg;
  let raf = 0;
  let start = 0;
  const still = () => draw(canvas, a.id, a.p, 0.15);
  const frame = (now: number) => {
    start ||= now;
    draw(canvas, a.id, a.p, (0.15 + (now - start) / 8000) % 1);
    raf = requestAnimationFrame(frame);
  };
  const play = () => {
    cancelAnimationFrame(raf);
    start = 0;
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    still();
  };
  const host = canvas.closest('button') ?? canvas;
  const events: [string, () => void][] = [
    ['mouseenter', play],
    ['mouseleave', stop],
    ['focus', play],
    ['blur', stop],
  ];
  for (const [e, f] of events) host.addEventListener(e, f);
  let cancel = () => {};
  if (arg.now) still();
  else cancel = soon(() => void (raf || still()));
  return {
    update(next: { id: string; p: Palette6 | null }) {
      a = next;
      if (!raf) still();
    },
    destroy() {
      cancel();
      cancelAnimationFrame(raf);
      for (const [e, f] of events) host.removeEventListener(e, f);
    },
  };
}
