// While an AI changes the theme the editor waits, but never Stop or typing in the chat panel (#3).
import { expect, it } from 'vitest';
import { chatKeeps, holdOf, markAbout } from './hold';

const at = (within: string, field = false) => ({ closest: (s: string) => (s.includes(within) && within ? ({} as Element) : null), matches: () => field }) as unknown as Element;
const page = at('');

it('holds keys and clicks while an AI works, outside its mark and the chat', () => {
  expect(holdOf(page, null, true)).toBe('hold');
  expect(holdOf(page, 'z', true)).toBe('hold');
  expect(holdOf(null, 'Delete', true)).toBe('hold');
  expect(holdOf(page, 'Tab', true)).toBe('let');
  expect(holdOf(at('[data-ai-mark]'), null, true)).toBe('let');
  expect(holdOf(at('[data-ai-chat]', true), 'a', true)).toBe('let');
  expect(holdOf(at('[data-ai-chat]'), null, true)).toBe('let');
});

it('keeps keys pressed in the chat away from the theme, except Escape', () => {
  for (const key of ['ArrowUp', 'PageDown', 'Delete', 'c', 'v', 'a', 'p']) {
    expect(chatKeeps(at('[data-ai-chat]'), key)).toBe(true);
    expect(chatKeeps(page, key)).toBe(false);
  }
  expect(chatKeeps(at('[data-ai-chat]'), 'Escape')).toBe(false);
  expect(chatKeeps(null, 'Delete')).toBe(false);
});

it('shows Disconnect only for an app outside', () => {
  expect(markAbout({ chatting: true, by: null, connected: true })).toBe('chat');
  expect(markAbout({ chatting: true, by: 'app', connected: true })).toBe('app');
  expect(markAbout({ chatting: false, by: null, connected: true })).toBe('app');
  // Just after a request, while the mark still shows and no app is connected.
  expect(markAbout({ chatting: false, by: null, connected: false })).toBe('chat');
});

it('waits for typing in a field, but not for typing to the AI', () => {
  expect(holdOf(at('', true), 'a', false)).toBe('typing');
  expect(holdOf(at('[data-ai-chat]', true), 'a', false)).toBe('let');
  expect(holdOf(page, 'a', false)).toBe('let');
  expect(holdOf(at('', true), null, false)).toBe('let');
});
