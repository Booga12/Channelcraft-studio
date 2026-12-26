// What the parts of the chat panel (#3) agree on: the adapters for each AI service, the loop that
// runs the tools, and the panel. The page never sees a key or an address with a key: Rust
// (src-tauri/src/chat) adds those to each request.

import type { ChatProblem, ChatService } from '../../api';

/** A tool as the AI is told about it. The names are those in ai/tools.json. */
export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** A tool the AI wants to use. */
export interface ToolCall {
  id: string;
  name: string;
  args: unknown;
  /** What came instead of readable JSON: the call is answered as failed and never run. */
  bad?: string;
}

/** What a tool answered. A picture only when the user lets the AI see the preview. */
export interface ToolAnswer {
  id: string;
  name: string;
  ok: boolean;
  text: string;
  image?: { data: string; mime: string };
}

/** Why the AI stopped writing. After 'cut-off' and 'refused' none of its calls are run. */
export type TurnEnd = 'done' | 'tools' | 'cut-off' | 'refused';

/** One answer of the AI. */
export interface Turn {
  text: string;
  calls: ToolCall[];
  end: TurnEnd;
  usage?: { input: number; output: number };
}

/** What the AI is doing while an answer comes in. */
export type TurnState = 'loading' | 'thinking' | 'writing' | 'calling';

/** The service said no, or couldn't be reached. `started`: part of the answer had come in already. */
export class ChatFailure extends Error {
  constructor(
    readonly problem: ChatProblem,
    readonly started = false,
  ) {
    super(problem.text);
  }
}

/**
 * One request's exchange with a service, in that service's own format. Nothing in it is ever
 * changed after it was added: Claude refuses a history that was edited.
 */
export interface Conversation {
  user(text: string): void;
  /** The answers to every call of the last turn, in the same order. */
  answers(list: ToolAnswer[]): void;
  /** Asks for the next answer and keeps it. Throws ChatFailure, or an AbortError on Stop. */
  next(o: { signal: AbortSignal; onText(delta: string): void; onState(state: TurnState): void }): Promise<Turn>;
}

/** What a conversation starts with; fixed until the request ends. */
export interface Start {
  service: ChatService;
  address: string | null;
  model: string;
  system: string;
  tools: ToolDef[];
  /** How many tokens a local model may use; null for online AI. */
  context: number | null;
}

/** Turns what the service sends into turns. `send` is api.chatSend made awaitable (pipe.ts). */
export type StartConversation = (s: Start, send: Send) => Conversation;

/** Sends one body and hands over each JSON item of the answer as it comes. Resolves when it's complete. */
export type Send = (body: Record<string, unknown>, o: { signal: AbortSignal; onItem(item: unknown): void }) => Promise<void>;
