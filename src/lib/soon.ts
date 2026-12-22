// Work that can wait until what is on screen has been painted (#81), such as the pictures of cards
// further down a panel: a few pieces per frame, in the order they were asked for, so a panel
// full of them opens at once and never freezes while the rest appears.

const PER_FRAME = 4;
const waiting = new Set<() => void>();
let running = false;

const frame = (fn: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => setTimeout(fn, 0)) : setTimeout(fn, 0));

function run() {
  let n = 0;
  for (const fn of waiting) {
    if (n++ === PER_FRAME) break;
    waiting.delete(fn);
    try {
      fn();
    } catch (e) {
      // One that fails doesn't keep the others from being drawn.
      console.error(e);
    }
  }
  if (waiting.size) frame(run);
  else running = false;
}

/** Runs `fn` after the next paint; the function returned takes it back. */
export function soon(fn: () => void): () => void {
  waiting.add(fn);
  if (!running) {
    running = true;
    frame(run);
  }
  return () => void waiting.delete(fn);
}
