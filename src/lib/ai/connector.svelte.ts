// The page's side of the AI connector (#86): whether it's on, which AI apps are connected, and the
// one queue their requests go through. The Rust side (src-tauri/src/connector) lets the apps in
// and passes their requests on; editor/ai.ts does what they ask.

import { getCurrentWindow } from '@tauri-apps/api/window';
import { api, type AiReply, type AiRequest, type AiSetup, type AiStatus } from '../api';
import type { Editor } from '../editor.svelte';

class Connector {
  enabled = $state(false);
  clients = $state<AiStatus['clients']>([]);
  /** Why it isn't working although it's on, or why a switch didn't go through. */
  problem = $state<string | null>(null);

  #ed = $state.raw<Editor | null>(null);
  /** How often the app has told us how things are: an answer from before that is old news. */
  #told = 0;
  #queue: AiRequest[] = [];
  #running = false;

  /** What an AI app is changing right now, in words, or null. */
  get working(): string | null {
    return this.#ed?.aiWorking ?? null;
  }

  /** The connected apps' names, each once ("Claude Code (2)" when it's connected twice). */
  get names(): string[] {
    const times = new Map<string, number>();
    for (const c of this.clients) times.set(c.name, (times.get(c.name) ?? 0) + 1);
    return [...times].map(([name, n]) => (n > 1 ? `${name} (${n})` : name));
  }

  /** Listens for AI apps, for as long as the page lives. Called once, when the app starts. */
  async start(ed: Editor) {
    if (this.#ed) return;
    this.#ed = ed;
    const win = getCurrentWindow();
    try {
      // First listening, then saying so, then asking how things are: nothing gets missed.
      await win.listen<AiStatus>('ai:status', (e) => this.#set(e.payload));
      await win.listen<AiRequest>('ai:request', (e) => this.#add(e.payload));
      await api.aiReady();
      await this.#ask(api.aiStatus);
    } catch (e) {
      this.problem = String(e);
    }
  }

  #set(s: AiStatus) {
    this.#told++;
    this.enabled = s.enabled;
    this.clients = s.clients;
    this.problem = s.problem;
    // Nobody waits for these any more.
    if (!s.enabled) this.#queue = [];
  }

  /** Runs a command that answers how things are now, unless something newer was heard meanwhile. */
  async #ask(command: () => Promise<AiStatus>) {
    const told = this.#told;
    const s = await command();
    if (told === this.#told) this.#set(s);
  }

  async setEnabled(on: boolean) {
    if (!on) this.#stop();
    try {
      await this.#ask(() => api.aiSetEnabled(on));
    } catch (e) {
      this.problem = String(e);
    }
  }

  /** Switches the connector off, as the switch in Settings does. The code stays the same. */
  disconnect = () => this.setEnabled(false);

  /** A change still being made goes no further; what it already did stays, as one step to undo. */
  #stop() {
    this.#queue = [];
    if (this.#ed?.aiWorking) this.#ed.aiUntil = 0;
  }

  /** A new code: every setup copied before stops working. Returns whether it worked. */
  async newCode(): Promise<boolean> {
    this.#stop();
    try {
      await this.#ask(api.aiNewCode);
    } catch (e) {
      this.problem = String(e);
    }
    return !this.problem;
  }

  /** Copies what has to be pasted into an AI app. Throws when that isn't possible. */
  async copySetup(kind: AiSetup) {
    await navigator.clipboard.writeText(await api.aiSetup(kind));
  }

  #add(r: AiRequest) {
    this.#queue.push(r);
    void this.#work();
  }

  /** One request at a time, in the order they came. */
  async #work() {
    if (this.#running) return;
    this.#running = true;
    try {
      for (let r = this.#queue.shift(); r; r = this.#queue.shift()) await this.#answer(this.#ed!, r);
    } finally {
      this.#running = false;
    }
  }

  async #answer(ed: Editor, r: AiRequest) {
    let ok = false;
    let result: AiReply = { text: 'Something went wrong in ChannelCraft, so nothing was changed.' };
    try {
      // Loaded when an AI app first asks for something, so the start screen doesn't wait for it.
      const { runAi } = await import('../editor/ai');
      ({ ok, result } = await runAi(ed, r.tool, r.args, { expiresAt: r.expiresAt, client: r.client }));
    } catch (e) {
      console.error('An AI app’s request failed', e);
    }
    await api.aiReply(r.id, ok, result).catch((e) => console.error('Couldn’t answer the AI app', e));
  }
}

export const ai = new Connector();
export const startAi = (ed: Editor) => ai.start(ed);
export const setEnabled = (on: boolean) => ai.setEnabled(on);
export const newCode = () => ai.newCode();
export const copySetup = (kind: AiSetup) => ai.copySetup(kind);
export const disconnect = () => ai.disconnect();
