// The first-run tour's two parts (#79): what each step says and points at, and when a part may
// start by itself. Tour.svelte draws it.

export type TourPart = 'home' | 'editor';

export interface TourStep {
  /** The control it points at: the element marked data-tour="…". */
  target: string;
  title: string;
  text: string;
}

export const TOUR: Record<TourPart, { steps: TourStep[]; done: string }> = {
  home: {
    steps: [
      { target: 'new-theme', title: 'Make your first theme', text: 'Pick a design you like and the app builds the whole theme for you. You can change everything later.' },
      { target: 'themes', title: 'Or change one you have', text: 'Press Edit to open a theme. If it isn’t one you made here, the app offers to make a copy first, so the original stays as it is.' },
    ],
    done: 'Got it',
  },
  editor: {
    steps: [
      { target: 'preview', title: 'This is your theme', text: 'This shows how your theme will look in RetroBat. Click any part to change it, or drag it to move it.' },
      { target: 'panel-presets', title: 'Pick a look', text: 'Presets has whole designs, layouts and color sets. Not sure? Press Surprise me. Ctrl+Z goes back.' },
      { target: 'dock', title: 'Make it yours', text: 'Add puts in pictures, text and more. The buttons below open Colors, Sound, Layers and the other tools.' },
      { target: 'canvas-tools', title: 'Listen and compare', text: 'Turn sound on to hear the menu song and scroll sound. After a change, Compare shows your last save beside how it looks now.' },
      { target: 'check', title: 'Check for problems', text: 'This lists anything that may look wrong in RetroBat. A number means there’s something to look at. A green tick means nothing was found.' },
      { target: 'finish', title: 'Save it and see it for real', text: 'Save keeps your changes. Try in RetroBat saves too, then starts RetroBat with this theme. To see this tour again, press Help on the left, then Take the tour.' },
    ],
    done: 'Start editing',
  },
};

/** Whether a dialog or menu is open, which the tour must not start over. */
export const somethingOpen = () => !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]');

/**
 * Calls `run` once, when `quiet` has been true for a moment without a break. Returns a function
 * that stops waiting.
 */
export function whenQuiet(quiet: () => boolean, run: () => unknown, wait = 700): () => void {
  const EVERY = 100;
  let calm = 0;
  const timer = setInterval(() => {
    calm = quiet() ? calm + EVERY : 0;
    if (calm < wait) return;
    clearInterval(timer);
    run();
  }, EVERY);
  return () => clearInterval(timer);
}
