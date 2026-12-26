// What happens to a key or click while an AI changes the theme: the editor waits until it's done
// (AiMark.svelte catches them for the whole window). The AI mark itself and the chat panel (#3) go
// on, so Stop always works and the next question can be typed.

type Target = Pick<Element, 'closest' | 'matches'> & { isContentEditable?: boolean };

const KEEP = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock']);
const inField = (t: Target) => t.matches('input, textarea, select') || !!t.isContentEditable;

/** 'hold': it does nothing now. 'typing': you're typing in a field, so the AI's next change waits a moment. */
export function holdOf(target: Target | null, key: string | null, working: boolean): 'hold' | 'typing' | 'let' {
  const chat = !!target?.closest('[data-ai-chat]');
  // Typing to the AI is no reason for it to wait.
  if (!working) return key !== null && target && !chat && inField(target) ? 'typing' : 'let';
  if (key !== null && KEEP.has(key)) return 'let';
  return chat || target?.closest('[data-ai-mark]') ? 'let' : 'hold';
}
