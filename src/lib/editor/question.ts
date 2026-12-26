// Windows that ask the user something. They aren't part of the page, so this counts the open ones:
// an AI app's change (#86) waits until they are answered.

import { ask } from '@tauri-apps/plugin-dialog';

let open = 0;

/** Asks the user in a window of its own; true for the OK button. */
export async function question(...args: Parameters<typeof ask>): Promise<boolean> {
  open++;
  try {
    return await ask(...args);
  } finally {
    open--;
  }
}

/** Whether a question is waiting for the user's answer. */
export const asking = () => open > 0;
