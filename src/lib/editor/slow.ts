// Actions of the user's that take a moment (a design, a font download, an import). While one runs,
// an AI app's change (#86) waits for it; and while an AI app changes the theme, they don't start.

import type { Editor } from '../editor.svelte';

/** Actions that can simply not happen while the AI app works, with what they give back then. */
const REFUSED: Record<string, () => unknown> = Object.fromEntries(
  [
    ...['applyDesign', 'applyLayout', 'setDepth', 'setScreenFx', 'setFontPair', 'setBadges', 'applyTileStyle', 'setMovingBg', 'surprise', 'useSuggestions', 'resetScreen', 'applyTextLook'],
    ...['makeLogos', 'removeMadeLogos', 'makeBgs', 'removeMadeBgs', 'importConsoleArt', 'pickAndAddAssets', 'exportZip', 'shareTheme', 'tryInRetroBat', 'enableRetrobatMusic', 'makePreviewFromScreen', 'makePreviewImage'],
  ].map((name) => [name, () => undefined]),
);
for (const name of ['setMusic', 'setScrollSound', 'applyPicturePalette', 'applyMenuOptions', 'linkAsset', 'goBack']) REFUSED[name] = () => false;
for (const name of ['addAssets', 'pasteImage', 'applyFeatured']) REFUSED[name] = () => [];
REFUSED.importAsset = () => null;

/** Actions whose caller needs an answer: only waited for. */
const COUNTED = ['ensureGoogleFont', 'keepVersion', 'versionAsTheme', 'publishToGallery', 'writeEsde'];

/** Makes the editor's slow actions count while they run (`slowActions`). */
export function countSlow(proto: Editor) {
  const methods = proto as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  for (const name of [...Object.keys(REFUSED), ...COUNTED]) {
    const run = methods[name];
    if (!run) throw new Error(`The editor has no action called ${name}`);
    methods[name] = function (this: Editor, ...args: unknown[]) {
      if (name in REFUSED && this.heldByAi()) return Promise.resolve(REFUSED[name]());
      this.slowActions++;
      const done = () => void this.slowActions--;
      const result = run.apply(this, args);
      result.then(done, done);
      return result;
    };
  }
}
