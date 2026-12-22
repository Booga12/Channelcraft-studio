// Saved versions (#78) on the editor's side: when one is kept before a design, what goes in, and
// what happens to the open theme when going back works or fails. (The copies themselves are
// tested in src-tauri/src/versions.rs.)
import { beforeEach, describe, expect, it, vi } from 'vitest';

let answer = true;
const asked: string[] = [];
vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async (q: string) => (asked.push(q), answer), save: async () => null, open: async () => null }));
type Args = Record<string, unknown> & { unsaved?: { rel: string; text: string; remove?: boolean }[] };
const calls: { cmd: string; args: Args }[] = [];
let respond: (cmd: string, args: Args) => unknown = () => null;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Args) => {
    calls.push({ cmd, args });
    if (cmd.includes('font')) throw 'offline';
    return respond(cmd, args);
  },
  convertFileSrc: (p: string) => p,
}));

const { ed } = await import('./editor.svelte');
const { ThemeProject } = await import('./theme/project');
const { nodeFs } = await import('./theme/nodefs');
const { DESIGNS } = await import('./theme/designs');
const { fileSize } = await import('./friendly');
const { fileUrl, forgetFiles, registerVirtualFile } = await import('./api');

const made = (cmd: string) => calls.filter((c) => c.cmd === cmd);
const design = (i: number) => ed.applyDesign(DESIGNS[i], { movingBg: false });
const edit = (v: string) => ed.setProps('md_image', { pos: v });

beforeEach(async () => {
  calls.length = 0;
  asked.length = 0;
  answer = true;
  respond = (cmd) => (cmd === 'keep_version' ? { version: {}, backedUp: false } : null);
  ed.project = await ThemeProject.load('src-tauri/resources/starter-theme', nodeFs);
  ed.screenFile = 'theme.xml';
  ed.view = 'detailed';
  ed.selection = [];
  ed.busy = false;
  ed.backedUp.clear();
  ed.clearHistory();
  ed.rev++;
});

describe('a version before a design', () => {
  it('is kept once for a run of designs, with the edits made before it', async () => {
    edit('0.3 0.4');
    const before = ed.project!.entry!.src;
    await design(0);
    await design(1);
    ed.undo(true);
    await design(2);
    expect(made('keep_version')).toHaveLength(1);
    const a = made('keep_version')[0].args;
    expect(a).toMatchObject({ kind: 'auto', name: `Before the ${DESIGNS[0].label} design` });
    expect(a.unsaved).toEqual([expect.objectContaining({ rel: 'theme.xml', text: before, remove: false })]);
    // It is made before any of the design's files are written.
    expect(calls.findIndex((c) => c.cmd === 'keep_version')).toBeLessThan(calls.findIndex((c) => c.cmd === 'write_text'));
  });

  it('is kept again after any other edit, and after a save', async () => {
    await design(0);
    ed.setVar('designAccent', 'FF0000');
    await design(1);
    expect(made('keep_version')).toHaveLength(2);
    await ed.save();
    expect(ed.dirtyCount).toBe(0);
    await design(2);
    expect(made('keep_version')).toHaveLength(3);
  });

  it('is shared by two designs picked at once', async () => {
    await Promise.all([design(0), design(1)]);
    expect(made('keep_version')).toHaveLength(1);
  });

  it('applies only the last of two designs picked at once', async () => {
    await Promise.all([design(0), design(1)]);
    expect(ed.undoStack.map((e) => e.label)).toEqual([`design “${DESIGNS[1].label}”`]);
  });

  it('is kept again when an edit was made while the last one was being copied', async () => {
    respond = (cmd) => {
      if (cmd !== 'keep_version') return null;
      if (made('keep_version').length === 1) edit('0.3 0.4');
      return { version: {}, backedUp: false };
    };
    await design(0);
    await design(1);
    expect(made('keep_version')).toHaveLength(2);
  });

  it('leaves an edit made during the copy as its own undo step under Surprise me', async () => {
    respond = (cmd) => {
      if (cmd !== 'keep_version') return null;
      edit('0.3 0.4');
      return { version: {}, backedUp: false };
    };
    await ed.surprise({ movingBg: false });
    expect(ed.undoStack).toHaveLength(2);
    expect(ed.undoStack[1].label).toContain('surprise');
  });

  it('is tried again after one failed and the design was used anyway', async () => {
    let fail = false;
    respond = (cmd) => {
      if (cmd === 'keep_version' && fail) throw 'no room';
      return cmd === 'keep_version' ? { version: {}, backedUp: false } : null;
    };
    await design(0);
    edit('0.3 0.4');
    fail = true;
    await design(1);
    expect(asked).toHaveLength(1);
    fail = false;
    await design(2);
    expect(made('keep_version')).toHaveLength(3);
  });

  it('covers Surprise me with its sounds and motion', async () => {
    await ed.surprise({ movingBg: false });
    await ed.surprise({ movingBg: false });
    expect(made('keep_version').map((c) => c.args.name)).toEqual(['Before Surprise me']);
  });

  it("isn't kept for a layout, one screen put back, or a new theme's first design", async () => {
    await ed.applyDesign(DESIGNS[0], { movingBg: false, keepAs: null });
    await ed.resetScreen('detailed');
    expect(made('keep_version')).toHaveLength(0);
  });

  it('counts as the backup when the app says so', async () => {
    respond = (cmd) => (cmd === 'keep_version' ? { version: {}, backedUp: true } : null);
    await design(0);
    expect(made('keep_version')[0].args.backupKeep).toBeTypeOf('number');
    expect(made('backup_theme')).toHaveLength(0);
  });

  it('asks when it fails, and a Cancel changes nothing', async () => {
    respond = (cmd) => {
      if (cmd === 'keep_version') throw 'not enough room on drive C (about 300 MB is needed)';
      return null;
    };
    const before = ed.project!.entry!.src;
    answer = false;
    await design(0);
    expect(asked[0]).toContain('not enough room on drive C');
    expect(ed.project!.entry!.src).toBe(before);
    expect(made('write_text')).toHaveLength(0);
    answer = true;
    await design(0);
    expect(ed.project!.entry!.src).not.toBe(before);
  });
});

describe('going back', () => {
  it("doesn't open another theme meanwhile, which would drop the unsaved edits", async () => {
    edit('0.3 0.4');
    const p = ed.project!;
    let release = () => {};
    respond = (cmd) => (cmd === 'go_back' ? new Promise((_, no) => (release = () => no('Nothing was changed: x.'))) : null);
    const going = ed.goBack('x.zip', '“First”');
    await vi.waitFor(() => expect(made('go_back')).toHaveLength(1));
    expect(ed.loading).toBe(true);
    await ed.openTheme('another');
    expect(made('open_project')).toHaveLength(0);
    release();
    expect(await going).toBe(false);
    expect(ed.project).toBe(p);
    expect(ed.loading).toBe(false);
    expect(ed.dirtyCount).toBe(1);
  });

  it('sends the unsaved edits along, and leaves everything as it was when it fails', async () => {
    edit('0.3 0.4');
    const p = ed.project!;
    const src = p.entry!.src;
    ed.selection = ['md_image'];
    respond = (cmd) => {
      if (cmd === 'go_back') throw 'Nothing was changed: not enough room on drive C.';
      return null;
    };
    expect(await ed.goBack('x.zip', '“First”')).toBe(false);
    expect(made('go_back')[0].args.unsaved).toEqual([expect.objectContaining({ rel: 'theme.xml', text: src })]);
    expect(ed.project).toBe(p);
    expect(p.entry!.src).toBe(src);
    expect(ed.selection).toEqual(['md_image']);
    expect(ed.dirtyCount).toBe(1);
    expect(ed.busy).toBe(false);
    expect(made('clear_recovery')).toHaveLength(0);
    expect(ed.toast?.text).toContain('Nothing was changed');
    ed.undo(true);
    expect(ed.dirtyCount).toBe(0);
  });

  it('opens the theme again and offers Undo, which goes back to the copy just kept', async () => {
    const dir = ed.project!.dir;
    const open = vi.spyOn(ed, 'openTheme').mockImplementation(async () => {
      ed.project = await ThemeProject.load(dir, nodeFs);
    });
    respond = (cmd) => (cmd === 'go_back' ? { path: 'before.zip', name: 'Before going back' } : null);
    expect(await ed.goBack('x.zip', '“First”')).toBe(true);
    expect(open).toHaveBeenCalledWith(dir);
    expect(ed.toast).toMatchObject({ text: "You're back at “First”.", action: { label: 'Undo' } });
    expect(made('clear_recovery')).toHaveLength(1);
    ed.toast!.action!.run();
    await vi.waitFor(() => expect(made('go_back')).toHaveLength(2));
    expect(made('go_back')[1].args.zip).toBe('before.zip');
    await vi.waitFor(() => expect(ed.busy).toBe(false));
    open.mockRestore();
  });

  it('asks to close RetroBat first when it is running', async () => {
    respond = (cmd) => cmd === 'retrobat_running';
    answer = false;
    expect(await ed.goBack('x.zip', '“First”')).toBe(false);
    expect(asked[0]).toContain('RetroBat is running');
    expect(made('go_back')).toHaveLength(0);
    expect(ed.project).not.toBeNull();
    expect(ed.busy).toBe(false);
  });
});

describe('a slow backup', () => {
  const during = async (ms: number) => {
    vi.useFakeTimers();
    try {
      let done = () => {};
      respond = (cmd) => (cmd === 'backup_theme' ? new Promise((ok) => (done = () => ok('b.zip'))) : null);
      ed.toast = null;
      const making = ed.ensureBackup();
      await vi.advanceTimersByTimeAsync(ms);
      const text = (ed.toast as { text: string } | null)?.text ?? null;
      done();
      await making;
      return text;
    } finally {
      vi.useRealTimers();
    }
  };
  it('is explained after a second, and the message goes when it is done', async () => {
    expect(await during(1100)).toBe('Backing up your theme first…');
    expect(ed.toast).toBeNull();
    expect(ed.backedUp.size).toBe(1);
  });
  it('that is quick says nothing', async () => {
    expect(await during(900)).toBeNull();
  });
});

describe('the artwork', () => {
  it('waiting to be redrawn in new colours goes in before the copy is made', async () => {
    await design(0);
    ed.syncDesignArt();
    ed.setVar('designAccent', '12AB34');
    ed.syncDesignArt();
    calls.length = 0;
    await ed.keepVersion('Mine');
    const keep = calls.findIndex((c) => c.cmd === 'keep_version');
    const wrote = calls.map((c, i) => (c.cmd.startsWith('write_') ? i : -1)).filter((i) => i >= 0);
    expect(wrote.length).toBeGreaterThan(0);
    expect(Math.max(...wrote)).toBeLessThan(keep);
  });

  it('drawn before going back is not shown after it', () => {
    registerVirtualFile('C:/themes/A/_inc/bg.svg', '<svg/>');
    registerVirtualFile('C:/themes/AB/_inc/bg.svg', '<svg/>');
    const other = fileUrl('C:/themes/A/_inc/pic.png');
    forgetFiles('C:\\themes\\A');
    expect(fileUrl('C:/themes/A/_inc/bg.svg')).toBe('C:/themes/A/_inc/bg.svg?v=1');
    expect(fileUrl('C:/themes/A/_inc/pic.png')).not.toBe(other);
    expect(fileUrl('C:/themes/AB/_inc/bg.svg')).toMatch(/^data:/);
  });
});

describe('keeping one yourself', () => {
  it('keeps the unsaved edits and saves nothing', async () => {
    edit('0.3 0.4');
    await ed.keepVersion('Mine');
    expect(made('keep_version')[0].args).toMatchObject({ name: 'Mine', kind: 'named' });
    expect(made('keep_version')[0].args.unsaved).toHaveLength(1);
    expect(made('save_files')).toHaveLength(0);
    expect(ed.dirtyCount).toBe(1);
  });

  it('shows sizes in the unit that reads best', () => {
    expect([500, 3 * 1024 ** 2, 240 * 1024 ** 2, 1.4 * 1024 ** 3].map(fileSize)).toEqual(['1 KB', '3.0 MB', '240 MB', '1.4 GB']);
  });
});
