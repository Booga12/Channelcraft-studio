// What happens to a key or click while an AI changes the theme: the editor waits until it's done
// (AiMark.svelte catches them for the whole window). The AI mark itself and the chat panel (#3) go
// on, so Stop always works and the next question can be typed.

type Target = Pick<Element, 'closest' | 'matches'> & { isContentEditable?: boolean };

const KEEP = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock']);
const inField = (t: Target) => t.matches('input, textarea, select') || !!t.isContentEditable;

/**
 * Whether a key pressed in the chat panel stays there: it scrolls and copies the conversation, and
 * never moves, copies or deletes a part of the theme. The editor's own shortcuts such as Ctrl+S and
 * Ctrl+Z come before this, and Escape closes what it always closes.
 */
export const chatKeeps = (target: unknown, key: string) => key !== 'Escape' && !!(target as Target | null)?.closest?.('[data-ai-chat]');

/**
 * What the AI mark's box is about: the chat's request ('chat', with Stop) or the apps outside ('app',
 * with Disconnect). Fixed while the box is open, so a button never turns into another one under the mouse.
 */
export const markAbout = (o: { chatting: boolean; by: 'chat' | 'app' | null; connected: boolean }): 'chat' | 'app' => (o.by === 'app' || (!o.chatting && o.connected) ? 'app' : 'chat');

/** 'hold': it does nothing now. 'typing': you're typing in a field, so the AI's next change waits a moment. */
export function holdOf(target: Target | null, key: string | null, working: boolean): 'hold' | 'typing' | 'let' {
  const chat = !!target?.closest('[data-ai-chat]');
  // Typing to the AI is no reason for it to wait.
  if (!working) return key !== null && target && !chat && inField(target) ? 'typing' : 'let';
  if (key !== null && KEEP.has(key)) return 'let';
  return chat || target?.closest('[data-ai-mark]') ? 'let' : 'hold';
}
