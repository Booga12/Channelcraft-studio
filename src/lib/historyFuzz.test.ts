// Random sequences of edits, undo, redo and save on a designed theme: theme.xml must never get
// damaged, and undoing everything must give back the exact starting text.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string) => {
    if (cmd === 'download_font') throw new Error('offline');
    return null;
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { defaultChoices } = await import('./theme/menuOptions');

function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

const SETS = ['d-pixel', 'd-cinema', 'p-neon', 'd-neon'];
const GAMES = ['pixel', 'cinema', 'neon'];
const SYS = ['tile-row', 'carousel-middle', 'wheel-right'];

describe('history fuzz (in memory)', () => {
  it('never damages theme.xml, and undoing everything restores it exactly', async () => {
    for (let run = 0; run < 40; run++) {
      const rand = rng(run + 1);
      const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
      const some = <T,>(a: T[]) => {
        const out = a.filter(() => rand() < 0.5);
        return out.length ? out : [a[0]];
      };
      const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
      ed.project = p;
      ed.screenFile = 'theme.xml';
      ed.view = 'system';
      ed.clearHistory();
      ed.rev++;
      await ed.applyStarter({ design: 'pixel', artFrom: null });
      const start = p.entry!.src;
      const log: string[] = [];
      for (let step = 0; step < 8; step++) {
        const r = rand();
        if (r < 0.35) {
          const base = ed.menuBase;
          if (!base) continue;
          const c = { ...defaultChoices(base.design, base.systemLayout), systemViews: some(SYS), gameDesigns: some(GAMES), colorSets: some(SETS), motion: rand() < 0.7 };
          log.push(`apply ${JSON.stringify(c)}`);
          await ed.applyMenuOptions(c);
        } else if (r < 0.6) {
          log.push('undo');
          ed.undo(true);
        } else if (r < 0.75) {
          log.push('redo');
          ed.redo(true);
        } else if (r < 0.9) {
          log.push('save');
          await ed.save();
        } else {
          log.push('setVar');
          ed.setVar('designAccent', pick(['FF0000FF', '00FF00FF', '123456FF']));
        }
        const src = p.entry!.src;
        expect(src, `run ${run}: ${log.join(' → ')}`).toContain('<formatVersion>7</formatVersion>');
        expect(p.entry!.doc.root, `run ${run}: ${log.join(' → ')}`).toBeTruthy();
        // Every file theme.xml includes for the menu options has content.
        if (src.includes('_inc/ccs/options.xml')) for (const f of p.xmlFiles.filter((x) => x.rel.startsWith('_inc/ccs/options'))) if (src.includes(f.rel.replace('_inc/ccs/', '')) || f.rel.endsWith('options.xml')) expect(f.src.trim().length, `run ${run}: ${f.rel} empty after ${log.join(' → ')}`).toBeGreaterThan(0);
      }
      while (ed.history.done.length) ed.undo(true);
      expect(p.entry!.src, `run ${run}: ${log.join(' → ')}`).toBe(start);
    }
  });

  it('keeps chat requests one step each, apart from the user’s, and undoing everything restores the start', async () => {
    const { runAi } = await import('./editor/ai');
    const TOOLS: [string, unknown[]][] = [
      ['set_look', [{ transition: 'fade' }, { transition: 'slide' }, { transition: 'default' }, { depth: 'strong' }, { depth: 'off', transition: 'instant' }]],
      ['set_colors', [{ accent: 'FF0000' }, { accent: '00FF00' }, { palette: 'neon' }]],
      ['change_part', [{ screen: 'detailed', part: 'ccs_title', x: 5 }, { screen: 'detailed', part: 'ccs_title', opacity: 60 }, { screen: 'detailed', part: 'nope', x: 5 }]],
    ];
    for (let run = 0; run < 20; run++) {
      const rand = rng(run + 101);
      const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
      const p = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
      ed.closeTheme();
      ed.project = p;
      ed.screenFile = 'theme.xml';
      ed.rev++;
      await ed.applyStarter({ design: 'pixel', artFrom: null });
      ed.clearHistory();
      const all = () => [...p.files.values()].map((f) => f.src).join('\n').trim();
      const start = all();
      const log: string[] = [];
      let id = 0;
      for (let step = 0; step < 14; step++) {
        const r = rand();
        if (r < 0.6) {
          // A new request, or the one before going on (also after the user undid or redid something).
          if (rand() < 0.4) id++;
          const [tool, args] = pick(TOOLS);
          const a = pick(args);
          const o = { expiresAt: Date.now() + 20_000, client: 'Chat', request: { id: `r${id}`, label: `request ${id}` } };
          // Now and then stopped halfway.
          const stop = rand() < 0.2;
          log.push(`r${id} ${tool} ${JSON.stringify(a)}${stop ? ' stopped' : ''}`);
          const before = all();
          const commit = ed.commit;
          if (stop) {
            ed.commit = function (this: typeof ed, ...x: Parameters<typeof commit>) {
              commit.apply(this, x);
              o.expiresAt = ed.aiUntil = 0;
            };
          }
          const mine = ed.undoStack.filter((e) => !e.req).length;
          const { ok } = await runAi(ed, tool, a, o);
          if (stop) delete (ed as { commit?: unknown }).commit;
          if (!ok) expect(all(), `run ${run}: ${log.join(' → ')}`).toBe(before);
          expect(ed.undoStack.filter((e) => !e.req).length, `run ${run}: ${log.join(' → ')}`).toBe(mine);
        } else if (r < 0.75) {
          log.push('undo');
          ed.undo(true);
        } else if (r < 0.88) {
          log.push('redo');
          ed.redo(true);
        } else {
          log.push('setVar');
          ed.setVar('designAccent', pick(['FF0000FF', '00FF00FF', '123456FF']));
          // As if a while ago: a change waits until the user has stopped typing.
          for (const e of ed.undoStack) e.time = 0;
        }
        const reqs = ed.undoStack.map((e) => e.req);
        expect(reqs.some((x, i) => x && x === reqs[i + 1]), `run ${run}: ${log.join(' → ')}`).toBe(false);
      }
      const end = all();
      const n = ed.undoStack.length;
      ed.jumpTo(0);
      expect(all(), `run ${run}: ${log.join(' → ')}`).toBe(start);
      ed.jumpTo(n);
      expect(all(), `run ${run}: ${log.join(' → ')}`).toBe(end);
    }
  });
});
