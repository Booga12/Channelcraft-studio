// Moving background videos (#68) that a save cleaned up: undo and redo can go back to one, so while
// the theme is open each is kept in memory and put back in its folder when the theme names it (#92).

import type { Editor } from '../editor.svelte';
import { api, fileUrl } from '../api';
import { basename, join } from '../path';
import type { ThemeProject } from '../theme/project';
import { toBase64 } from '../theme/sounds';

/** At most this much is kept in memory; what doesn't fit stays in the folder for now. */
const ROOM = 100 * 1024 * 1024;

/** Keeps these videos before a save deletes them; gives the ones that couldn't be, which have to stay. */
export async function keepVideos(p: ThemeProject, rels: string[]): Promise<string[]> {
  const stay: string[] = [];
  let used = [...p.goneMoving.values()].reduce((n, v) => n + v.bytes.length, 0);
  for (const rel of rels) {
    try {
      const r = await fetch(fileUrl(join(p.dir, rel)));
      const bytes = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
      if (!bytes?.length || used + bytes.length > ROOM) throw new Error('not kept');
      used += bytes.length;
      p.goneMoving.set(basename(rel).toLowerCase(), { rel, bytes });
    } catch {
      stay.push(rel);
    }
  }
  return stay;
}

/** Puts the cleaned-up videos the theme names again back in its folder. */
export async function putVideosBack(ed: Editor, p: ThemeProject): Promise<void> {
  if (!p.goneMoving.size) return;
  const text = [...p.files.values()].map((f) => f.src.toLowerCase()).join('\n');
  for (const [name, video] of [...p.goneMoving]) {
    if (!text.includes(name)) continue;
    // Taken out first, so it's written once; it goes back if it can't be.
    p.goneMoving.delete(name);
    try {
      await api.writeBinary(join(p.dir, video.rel), toBase64(video.bytes));
    } catch {
      p.goneMoving.set(name, video);
      continue;
    }
    if (!p.assets.some((a) => a.rel.toLowerCase() === video.rel.toLowerCase())) p.setAssets([...p.assets, { rel: video.rel, kind: 'video', size: video.bytes.length }]);
    // It can have been saved while the video was missing.
    p.addSaved([video.rel]);
    if (ed.project === p) ed.rev++;
  }
}
