// The preview's sound (#65): while it's on, the theme's menu song plays on a loop and every step to
// another game or console plays the scroll sound of the screen shown, restarting on each step as
// RetroBat does. Preview only: nothing is written into the theme. Off every time the app starts;
// the song waits while the Sounds panel plays something, and stops when the app is minimized or
// the theme is closed. Files are streamed from disk (an <audio> source), not loaded whole.

import { untrack } from 'svelte';
import { ed } from '$lib/editor.svelte';
import { prefs } from '$lib/prefs.svelte';
import { fileUrl } from '$lib/api';

export const SONG_CANT_PLAY = 'This song can’t be played here. RetroBat may still play it.';

/** Sets up the preview's sound for the component calling it; returns what its controls show. */
export function usePreviewSound() {
  const music = typeof Audio !== 'undefined' ? new Audio() : null;
  const click = typeof Audio !== 'undefined' ? new Audio() : null;
  if (music) {
    music.loop = true;
    music.preload = 'none';
  }
  let musicSrc = '';
  let clickSrc = '';
  /** The song that couldn't be played here, so it isn't tried (and reported) again and again. */
  let broken = $state('');
  let docHidden = $state(typeof document !== 'undefined' && document.hidden);
  let minimized = $state(false);

  const song = $derived(ed.project ? ed.themeMusic() : null);
  const songUrl = $derived(song?.abs ? fileUrl(song.abs) : '');
  const scroll = $derived(ed.project ? ed.screenScrollSound() : null);
  const scrollUrl = $derived(scroll?.abs ? fileUrl(scroll.abs) : '');

  music?.addEventListener('error', () => {
    if (!musicSrc || broken === musicSrc) return;
    broken = musicSrc;
    ed.notify(SONG_CANT_PLAY, 'error');
  });

  $effect(() => {
    const v = Math.min(1, Math.max(0, prefs.v.soundVolume));
    if (music) music.volume = v;
    if (click) click.volume = v;
  });

  // The song: plays while sound is on, the app is in view and the Sounds panel is quiet.
  $effect(() => {
    if (!music) return;
    const url = songUrl;
    if (!ed.soundOn || docHidden || minimized || ed.panelSoundPlaying || !url || url === broken) {
      music.pause();
      return;
    }
    if (musicSrc !== url) {
      musicSrc = url;
      music.src = url;
    }
    // Blocked autoplay rejects too; a song that can't be decoded comes as an 'error' event.
    music.play().catch(() => {});
  });

  // The scroll sound, once per step (not when the theme or the screen changes otherwise).
  let lastSteps = untrack(() => ed.steps);
  $effect(() => {
    const n = ed.steps;
    if (n === lastSteps) return;
    lastSteps = n;
    untrack(() => {
      if (!click || !ed.soundOn || docHidden || minimized || !scrollUrl) return;
      if (clickSrc !== scrollUrl) {
        clickSrc = scrollUrl;
        click.src = scrollUrl;
      }
      click.currentTime = 0;
      click.play().catch(() => {});
    });
  });

  // Minimized: Windows hides the page, and the window says so when it's resized.
  $effect(() => {
    const vis = () => (docHidden = document.hidden);
    document.addEventListener('visibilitychange', vis);
    let gone = false;
    let unlisten: (() => void) | undefined;
    import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const w = getCurrentWindow();
        const un = await w.onResized(async () => {
          minimized = await w.isMinimized();
        });
        if (gone) un();
        else unlisten = un;
      })
      .catch(() => {});
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', vis);
      unlisten?.();
      music?.pause();
      click?.pause();
    };
  });

  /** The hover text of the sound button. */
  const tip = $derived.by(() => {
    if (!ed.soundOn) return 'Sounds are off. Click (or press M) to hear the menu song and the scroll sound as you move through games.';
    const songPart = song ? `“${song.label}”` : '';
    const scrollPart = scroll ? `the “${scroll.label}” scroll sound` : '';
    let text: string;
    if (songPart && scrollPart) text = `Playing ${songPart} and ${scrollPart}.`;
    else if (songPart) text = `Playing ${songPart}. This screen has no scroll sound.`;
    else if (scrollPart) text = `Playing ${scrollPart}. The theme has no menu music: RetroBat plays songs from its own music folder.`;
    else text = 'The theme has no menu music (RetroBat plays songs from its own music folder) and this screen has no scroll sound.';
    if (song && songUrl === broken) text += ` ${SONG_CANT_PLAY}`;
    return `${text} Click (or press M) to turn sound off.`;
  });

  return {
    get tip() {
      return tip;
    },
    /** Sound is on, the theme has a song, and RetroBat's own music setting is off. */
    get retrobatSilent() {
      return ed.soundOn && !!song && !ed.retrobatMusicOn();
    },
  };
}
