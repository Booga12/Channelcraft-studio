// Picks the adapter that speaks the format of the chosen AI (#3).

import type { ChatService } from '../../api';
import { claude } from './claude';
import { ollama } from './ollama';
import { openai } from './openai';
import type { StartConversation } from './types';

/** Whether it runs on this PC, where nothing goes online and answers are slower. */
export const isLocal = (service: ChatService) => service === 'ollama' || service === 'lmstudio' || service === 'unsloth';

export const startConversation: StartConversation = (s, send) => {
  if (s.service === 'claude') return claude(s, send);
  if (s.service === 'ollama') return ollama(s, send);
  return openai(s, send);
};
