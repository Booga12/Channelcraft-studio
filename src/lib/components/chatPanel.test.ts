// How the AI panel (#3) and the tools column are drawn in each state.
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-store', () => ({ load: async () => ({ get: async () => null, set: async () => {} }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: async () => true, save: async () => null, open: async () => null }));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => null, convertFileSrc: (p: string) => p }));

const { default: ChatPanel } = await import('./ChatPanel.svelte');
const { panelsFor } = await import('./editor/ToolDock.svelte');
const { chat } = await import('$lib/ai/chat/chat.svelte');
type ChatTurn = import('$lib/ai/chat/chat.svelte').ChatTurn;

const settings = { service: 'claude' as const, address: null, model: 'claude-opus-5-6', seePreview: false, hasKey: true };
const turn = (more: Partial<ChatTurn> = {}): ChatTurn => ({ id: 't1', asked: 'Orange', how: 'done', state: 'thinking', text: 'Ok <b>bold</b>', tools: [], tried: true, done: ['Colors: accent'], screens: [], usage: null, changed: true, kept: null, undone: false, ...more });
const html = () => render(ChatPanel).body.replace(/<!--.*?-->/g, '');
const button = (name: string) => new RegExp(`<button[^>]*>(?:(?!</button>).)*${name}\\s*</button>`, 's').exec(html())?.[0];
/** The attribute, not the “disabled:” classes. */
const off = /\sdisabled(=|>|\s)/;
function show(t: ChatTurn, after: ReturnType<typeof chat.after> = 'new') {
  vi.spyOn(chat, 'turns', 'get').mockReturnValue([t]);
  vi.spyOn(chat, 'after').mockReturnValue(after);
}

beforeEach(() => {
  vi.restoreAllMocks();
  chat.settings = settings;
  chat.trouble = null;
});

describe('the AI panel', () => {
  it('asks to be set up first', () => {
    chat.settings = { ...settings, hasKey: false };
    expect(html()).toContain('Claude needs a key first');
    expect(html()).toContain('Open settings');
    expect(html()).not.toContain('<textarea');
  });

  it('is empty with examples, and names the AI and what it sees', () => {
    expect(html()).toContain('What should your theme look like?');
    expect(html()).toContain('Claude Opus 5.6');
    expect(html()).toContain('No pictures');
  });

  it('shows the AI’s words as plain text, and Keep and Undo', () => {
    show(turn());
    expect(html()).toContain('Ok &lt;b>bold&lt;/b>');
    expect(html()).toContain('Colors: accent');
    expect(button('Keep')).toBeTruthy();
    expect(button('Undo')).not.toMatch(off);
  });

  it('keeps Keep and Undo off while a change is being made', () => {
    show(turn());
    vi.spyOn(chat, 'free', 'get').mockReturnValue(false);
    expect(button('Keep')).toMatch(off);
    expect(button('Undo')).toMatch(off);
  });

  it('offers to put it back once undone, and nothing once kept', () => {
    show(turn({ undone: true }), 'undone');
    expect(button('Put it back')).toBeTruthy();
    expect(button('Keep')).toBeUndefined();
    show(turn({ kept: 'you' }), 'kept');
    expect(html()).toContain('Kept. Save when you’re happy.');
    expect(button('Undo')).toBeUndefined();
  });

  it('offers Try again after an error, and the settings when that’s where it can be put right', () => {
    show(turn({ how: 'error', text: '', changed: false, done: [], problem: { kind: 'wrongKey', text: 'Claude didn’t accept the key.' } }), 'nothing');
    expect(html()).toContain('Claude didn’t accept the key. Nothing was changed.');
    expect(button('Try again')).toBeTruthy();
    expect(button('Open settings')).toBeTruthy();
    expect(button('Keep')).toBeUndefined();
  });

  it('is no dialog, and tells a screen reader what is done, not every word', () => {
    show(turn({ how: null, text: 'Half a sen', tools: [{ id: 'a', title: 'Changing colors', ok: null }] }), 'nothing');
    const h = html();
    expect(h).toContain('data-ai-chat');
    expect(h).not.toMatch(/role="(alert)?dialog"/);
    expect(h).toMatch(/role="log"[^>]*aria-live="off"/);
    expect(/role="status">([^<]*)</.exec(h)![1]).toBe('Changing colors…');
  });
});

describe('the tools column', () => {
  it('has AI only when one is chosen, first, in both modes', () => {
    const ids = (simple: boolean, on: boolean) => panelsFor(simple, on).map((p) => p.id);
    expect(ids(true, false)).not.toContain('ai');
    expect(ids(false, false)).not.toContain('ai');
    expect(ids(true, true)[0]).toBe('ai');
    expect(ids(false, true)[0]).toBe('ai');
    expect(ids(true, true)).not.toContain('files');
  });
});
