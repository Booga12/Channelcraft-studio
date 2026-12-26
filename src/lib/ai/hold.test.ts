// While an AI changes the theme the editor waits, but never Stop or typing in the chat panel (#3).
import { expect, it } from 'vitest';
import { holdOf } from './hold';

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

it('waits for typing in a field, but not for typing to the AI', () => {
  expect(holdOf(at('', true), 'a', false)).toBe('typing');
  expect(holdOf(at('[data-ai-chat]', true), 'a', false)).toBe('let');
  expect(holdOf(page, 'a', false)).toBe('let');
  expect(holdOf(at('', true), null, false)).toBe('let');
});
