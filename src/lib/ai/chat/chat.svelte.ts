// The chat panel (#3): which AI is chosen, the conversation about each theme, and the one request
// going on. The loop (loop.ts) runs a request; here it's tied to the editor and to what the panel
// shows. It lives as long as the page: closing the panel or the theme loses nothing, and nothing the
// user typed is ever written to disk.

import { api, type ChatExpected, type ChatModel, type ChatProblem, type ChatService, type ChatSettings, type LocalAi } from '../../api';
import { ed } from '../../editor.svelte';
import type { AiOptions } from '../../editor/ai';
import { prefs } from '../../prefs.svelte';
import { run as lane } from '../lane';
import type { LimitHit, LoopEvent, Outcome, StopReason } from './loop';
import { failure, nextId } from './pipe';
import type { ToolCall, TurnState } from './types';

export const isLocal = (s: ChatService | null | undefined): s is LocalAi['service'] => s === 'ollama' || s === 'lmstudio' || s === 'unsloth';

/** The fewest tokens a model needs for the editor's tools (MIN_CONTEXT in src-tauri/src/chat/service.rs). */
export const MIN_CONTEXT = 8192;
/** The room asked for on this PC: with the short list of actions, and with all of them. */
const ROOM = { simple: 16_384, all: 32_768 };
/** A tool that hasn't stopped after this long is mostly waiting for a download. */
const LONG_STOP = 10_000;
/** The user's words in History, at most this long. */
const LABEL = 40;
/** The most characters of one request. */
export const MAX_ASKED = 2000;
/** The ports the AI programs on this PC use unless their user changed that. */
export const USUAL_PORT = { ollama: 11_434, lmstudio: 1234, unsloth: 8888 } as const;

export const CLAUDE_DEFAULT = 'claude-opus-5-6';
/** Shown until Claude's own list is there. */
const CLAUDE_MODELS: ChatModel[] = [
  { id: CLAUDE_DEFAULT, name: 'Claude Opus 5.6' },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
].map((m) => ({ ...m, tools: true, vision: true, context: null, loaded: null }));
const CLAUDE_NOTE: Record<string, string> = { [CLAUDE_DEFAULT]: 'default', 'claude-sonnet-5-6': 'cheaper', 'claude-haiku-5-5': 'cheapest' };

/** A model's name in the list. Unsloth usually only answers with the one that is loaded. */
export function modelLabel(service: ChatService, m: Pick<ChatModel, 'id' | 'name'> & { loaded?: number | null }): string {
  const note = service === 'claude' && Object.hasOwn(CLAUDE_NOTE, m.id) ? CLAUDE_NOTE[m.id] : service === 'unsloth' && m.loaded === 0 ? 'not loaded' : '';
  return note ? `${m.name} (${note})` : m.name;
}

/** Whether a model can do this work, as far as is known. */
export const fits = (m: ChatModel) => m.tools !== false && (m.context === null || m.context >= MIN_CONTEXT);

/** Who gets what is sent, in words. */
export function serviceName(service: ChatService, address: string | null): string {
  if (service === 'ollama') return 'Ollama';
  if (service === 'lmstudio') return 'LM Studio';
  if (service === 'unsloth') return 'Unsloth';
  if (service === 'claude') return 'Claude';
  try {
    return new URL(address ?? '').host;
  } catch {
    return 'the AI service';
  }
}

/** Whether an address is on this PC: the whole name counts, so not localhost.example.com. */
export function onThisPc(address: string | null): boolean {
  try {
    const { hostname } = new URL(address ?? '');
    return hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d{1,3}){3}$/.test(hostname);
  } catch {
    return false;
  }
}

/** Where words or a key go: a service at an address. */
export type ChatPlace = Pick<ChatExpected, 'service' | 'address'>;

/** The port of an AI program on this PC: its address is only kept when that isn't the usual one. */
export const portOf = (service: LocalAi['service'], address: string | null): number => Number(/:(\d+)\/?$/.exec(address ?? '')?.[1] ?? USUAL_PORT[service]);

/** The place a key is for, in words. */
export const placeName = (p: ChatPlace): string => serviceName(p.service, p.address) + ((p.service === 'lmstudio' || p.service === 'unsloth') && p.address ? ` on port ${portOf(p.service, p.address)}` : '');

export interface TurnTool {
  id: string;
  title: string;
  /** null while it runs. */
  ok: boolean | null;
  /** What it changed, in the tool's own words. */
  label?: string;
}

/** One request and what came of it. */
export interface ChatTurn {
  id: string;
  asked: string;
  /** Who it was meant for. */
  to: ChatPlace;
  /** null while it goes on. */
  how: Outcome['how'] | null;
  /** 'free': waiting until the editor is done with something of the user's. */
  state: TurnState | 'waiting' | 'free';
  /** The AI's own words: plain text, never HTML. */
  text: string;
  tools: TurnTool[];
  done: string[];
  screens: string[];
  problem?: ChatProblem;
  limit?: LimitHit;
  note?: string;
  usage: Outcome['usage'];
  /** Whether it left something changed, all its tools together. */
  changed: boolean;
  /** 'you': with the button. 'next': by asking for something else. */
  kept: 'you' | 'next' | null;
  /** Whether it was undone when that was last known: its step can be gone from the history since. */
  undone: boolean;
  /** Its unsaved step is gone for good: the theme was closed, or read from the disk again. */
  dropped?: boolean;
  /** The theme was taken back to a version since: whether the change is still there isn't known. */
  past?: boolean;
}

/** What can be done with a finished request now. */
export type After = 'nothing' | 'new' | 'kept' | 'undone' | 'undone-earlier' | 'dropped' | 'past' | 'earlier' | 'over';

interface Talk {
  turns: ChatTurn[];
  draft: string;
}

interface Run {
  turn: string;
  dir: string;
  expected: ChatExpected;
  stop: AbortController;
  /** Try again: the request it takes the place of, whose changes were undone for it. */
  before?: ChatTurn;
}

interface ModelList {
  service: ChatService;
  address: string | null;
  loading: boolean;
  models: ChatModel[];
  problem: ChatProblem | null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sameAi = (a: ChatExpected | null, b: ChatExpected | null) => a?.service === b?.service && a?.address === b?.address && a?.model === b?.model;
/** Compares the service and its address, not the model. */
const samePlace = (a: ChatPlace, b: { service: ChatService | null; address: string | null } | null) => a.service === b?.service && a.address === b.address;
const once = (list: string[]) => [...new Set(list)];

/** The user's words as the name of the step in History. */
export function stepLabel(text: string): string {
  const words = text.trim().replace(/\s+/g, ' ');
  // By characters as people see them, so an emoji isn't cut in half.
  const all = [...words];
  return `“${all.length > LABEL ? `${all.slice(0, LABEL).join('').trimEnd()}…` : words}”`;
}

class Chat {
  /** What's chosen in Settings > AI; null until the app has said so. */
  settings = $state.raw<ChatSettings | null>(null);
  /** Why the settings couldn't be read or changed. */
  problem = $state.raw<ChatProblem | null>(null);
  /** The models of the service in Settings, as last asked for. */
  list = $state.raw<ModelList | null>(null);
  /** The AI programs on this PC, when looked for. */
  local = $state.raw<LocalAi[] | null>(null);
  looking = $state(false);
  /** What's wrong with the chosen AI on this PC, seen when the panel opened. */
  trouble = $state.raw<ChatProblem | null>(null);
  /** The panel is showing. */
  open = false;
  /** The text box should get the keyboard focus, once, when it's there. */
  focusAsked = $state(false);

  #talks = $state<Record<string, Talk>>({});
  #run = $state.raw<Run | null>(null);
  /** The request is being stopped, and for how long already. */
  stopping = $state<'no' | 'now' | 'long'>('no');
  /** The AI on this PC that has answered before: it's in memory by now. */
  #warm: ChatExpected | null = null;
  /** The AI program on this PC that was used last. */
  lastLocal: LocalAi['service'] | null = null;
  #choosing: Promise<unknown> = Promise.resolve();
  #asked = 0;
  #checked = 0;

  // ---- which AI ----------------------------------------------------------------------------

  /** An AI is chosen, so the panel is there. */
  get on(): boolean {
    return !!this.settings?.service;
  }

  /** What still has to be set up, or null when it can be asked. */
  get missing(): 'off' | 'key' | 'model' | null {
    const s = this.settings;
    if (!s?.service) return 'off';
    if (s.service === 'claude' && !s.hasKey) return 'key';
    return s.model ? null : 'model';
  }

  /** The chosen model's name, as short as the list has it. */
  get modelName(): string {
    const s = this.settings;
    if (!s?.service) return '';
    const known = this.list?.service === s.service ? this.list.models : [];
    return [...known, ...(s.service === 'claude' ? CLAUDE_MODELS : [])].find((m) => m.id === s.model)?.name ?? s.model;
  }

  /** The models to choose from for the chosen AI. */
  get models(): ChatModel[] {
    const s = this.settings;
    if (!s?.service) return [];
    const mine = this.list?.service === s.service && this.list.address === s.address ? this.list.models : [];
    return mine.length || s.service !== 'claude' ? mine : CLAUDE_MODELS;
  }

  /** Whether the chosen model understands pictures; null when nobody says. */
  get sees(): boolean | null {
    return this.models.find((m) => m.id === this.settings?.model)?.vision ?? null;
  }

  #set(s: ChatSettings) {
    const old = this.settings;
    this.settings = s;
    if (isLocal(s.service)) this.lastLocal = s.service;
    if (s.service && s.model && prefs.v.chatModels[s.service] !== s.model) prefs.set('chatModels', { ...prefs.v.chatModels, [s.service]: s.model });
    // The conversation stays: it's only left behind when something is sent to another AI (send).
    if (this.#run && !samePlace(this.#run.expected, s)) this.stop();
    if (old && (old.service !== s.service || old.address !== s.address || old.model !== s.model)) this.trouble = null;
  }

  /** Reads what's chosen. Another window of the app may have changed it. */
  async load() {
    try {
      this.#set(await api.chatSettings());
      this.problem = null;
    } catch (e) {
      this.problem = failure(e).problem;
    }
  }

  /**
   * Chooses the AI, or changes something about it. What's left out stays as it was, also for a service
   * that was used before. Returns what went wrong, or null.
   */
  choose(c: { service: ChatService | null; address?: string; model?: string; see?: boolean }): Promise<ChatProblem | null> {
    // One after another, so the last one chosen is the one that stays.
    const mine = this.#choosing.then(() => this.#choose(c));
    this.#choosing = mine;
    return mine;
  }

  async #choose({ service, address, model, see }: { service: ChatService | null; address?: string; model?: string; see?: boolean }): Promise<ChatProblem | null> {
    const now = this.settings;
    const same = service !== null && now?.service === service;
    const choice = {
      service,
      address: address ?? (same ? now.address : null),
      model: model ?? (same ? now.model : service ? (prefs.v.chatModels[service] ?? (service === 'claude' ? CLAUDE_DEFAULT : '')) : ''),
      // For an online service the app itself remembers the switch, and turns it off for a new one.
      seePreview: see ?? (same ? now.seePreview : service === 'claude' || service === 'other'),
    };
    // Another service's models have other names.
    if (service === 'other' && address !== undefined && model === undefined && same && address.trim() !== now.address) choice.model = '';
    try {
      const s = await api.chatChoose(choice);
      if (this.#run && !sameAi(this.#run.expected, s.service ? { service: s.service, address: s.address, model: s.model } : null)) this.stop();
      this.#set(s);
      this.problem = null;
      return null;
    } catch (e) {
      return (this.problem = failure(e).problem);
    }
  }

  /** Chooses a model, with the switch for pictures as it fits that model. */
  pick(m: ChatModel) {
    const s = this.settings!;
    // On this PC nothing leaves it, so a model that understands pictures may see the preview unless
    // the user said no. An online one never starts seeing by itself.
    const see = m.vision === true && (isLocal(s.service) ? prefs.v.chatLocalSee : s.seePreview);
    return this.choose({ service: s.service, model: m.id, see });
  }

  async setSee(on: boolean): Promise<ChatProblem | null> {
    const s = this.settings;
    if (!s?.service) return null;
    const problem = await this.choose({ service: s.service, see: on });
    if (!problem && isLocal(s.service)) prefs.set('chatLocalSee', on);
    return problem;
  }

  /** Looks for AI programs on this PC. */
  async findLocal(): Promise<LocalAi[]> {
    this.looking = true;
    try {
      return (this.local = await api.chatFindLocal());
    } catch (e) {
      this.problem = failure(e).problem;
      return (this.local = []);
    } finally {
      this.looking = false;
    }
  }

  /** Asks for the models of the chosen AI. */
  async loadModels(): Promise<ChatProblem | null> {
    const s = this.settings;
    if (!s?.service) return null;
    const { service, address } = s;
    const mine = ++this.#asked;
    const before = this.list?.service === service && this.list.address === address ? this.list.models : [];
    this.list = { service, address, loading: true, models: before, problem: null };
    let models = before;
    let problem: ChatProblem | null = null;
    try {
      models = await api.chatModels(service, address);
    } catch (e) {
      problem = failure(e).problem;
    }
    if (mine !== this.#asked) return problem;
    this.list = { service, address, loading: false, models, problem };
    // A model on this PC that was chosen before anyone knew it understands pictures.
    const now = this.settings;
    if (!problem && now?.service === service && isLocal(service) && !now.seePreview && prefs.v.chatLocalSee && this.sees) await this.choose({ service, see: true });
    return problem;
  }

  /** Whether the chosen AI on this PC is there, so the panel can say so before anything is asked. Online ones aren't bothered. */
  async check() {
    const s = this.settings;
    const mine = ++this.#checked;
    if (!s || !isLocal(s.service) || !s.model) return void (this.trouble = null);
    const problem = await this.loadModels();
    if (mine !== this.#checked || !sameAi(this.#expected(), { service: s.service!, address: s.address, model: s.model })) return;
    this.trouble = problem ?? (this.models.some((m) => m.id === s.model) ? null : { kind: 'noModel', text: `${s.model} isn’t installed any more. Choose another model.` });
  }

  /**
   * Keeps a key for the AI at `to`: the service and the address on screen where it was typed. When
   * another one is in use by now, nothing is saved, so a key never goes to a place it isn't for. It
   * is only passed on: nothing here holds on to it.
   */
  saveKey(key: string, to: ChatPlace): Promise<ChatProblem | null> {
    return this.#key(to, 'The AI was changed meanwhile, so the key wasn’t saved. Look at the address, then paste the key again.', (address) => api.chatSaveKey(to.service, address, key));
  }
  removeKey(from: ChatPlace): Promise<ChatProblem | null> {
    return this.#key(from, 'The AI was changed meanwhile, so no key was removed.', (address) => api.chatRemoveKey(from.service, address));
  }
  async #key(at: ChatPlace, other: string, what: (address: string | null) => Promise<void>): Promise<ChatProblem | null> {
    // A change of address that is still being made counts too.
    await this.#choosing;
    if (!samePlace(at, this.settings)) return { kind: 'other', text: other };
    try {
      // The usual port is named too: without one, the app takes the port chosen last, which another
      // window can have changed.
      await what(isLocal(at.service) ? (at.address ?? String(USUAL_PORT[at.service])) : at.address);
    } catch (e) {
      return failure(e).problem;
    }
    await this.load();
    return this.problem;
  }

  // ---- the conversation --------------------------------------------------------------------

  get #dir(): string | null {
    return ed.project?.dir ?? null;
  }

  /** The requests about the open theme, oldest first. */
  get turns(): ChatTurn[] {
    return (this.#dir !== null && this.#talks[this.#dir]?.turns) || [];
  }

  get draft(): string {
    return (this.#dir !== null && this.#talks[this.#dir]?.draft) || '';
  }
  set draft(text: string) {
    if (this.#dir !== null) this.#talk(this.#dir).draft = text;
  }

  #talk(dir: string): Talk {
    this.#talks[dir] ??= { turns: [], draft: '' };
    return this.#talks[dir];
  }

  /** Whether a request is going on, also one about a theme that was just closed. */
  get running(): boolean {
    return this.#run !== null;
  }

  /** The AI this conversation was with, when another one is in use now: sending something starts it over. */
  get with(): string | null {
    const to = this.turns.at(-1)?.to;
    return to && this.settings?.service && !samePlace(to, this.settings) ? serviceName(to.service, to.address) : null;
  }

  /** Starts over for the open theme. The changes stay, and so does Undo in the editor. */
  newChat() {
    if (this.#dir === null) return;
    if (this.#run?.dir === this.#dir) this.stop();
    this.#talk(this.#dir).turns = [];
  }

  /** The theme was deleted: another one of that name starts with nothing. */
  forgetTheme(dir: string) {
    if (this.#run?.dir !== dir) delete this.#talks[dir];
  }

  /** The unsaved steps of these requests are gone for good (ed.onDropped), so nothing says they're still there. */
  dropped(dir: string, reqs: string[]) {
    for (const t of this.#talks[dir]?.turns ?? []) if (reqs.includes(t.id)) t.dropped = true;
  }

  /** Undone, but the undo was never saved: the change is there again (ed.onUndoDropped). */
  undoDropped(dir: string, reqs: string[]) {
    for (const t of this.#talks[dir]?.turns ?? []) if (reqs.includes(t.id)) t.undone = false;
  }

  /** Back at a version (ed.onWentBack), which may have been made before or after these requests. */
  wentBack(dir: string) {
    for (const t of this.#talks[dir]?.turns ?? []) if (t.changed) t.past = true;
  }

  focusBox() {
    ed.showPanel('ai');
    this.focusAsked = true;
  }

  // ---- after a request ---------------------------------------------------------------------

  after(t: ChatTurn): After {
    if (!t.changed) return 'nothing';
    if (t.past) return 'past';
    if (t.dropped) return t.undone ? 'undone-earlier' : 'dropped';
    switch (ed.requestStep(t.id)) {
      case 'done':
        return t.kept ? 'kept' : 'new';
      case 'undone':
        return 'undone';
      case 'undone-below':
        return 'undone-earlier';
      case 'done-below':
        return 'earlier';
      default:
        return t.undone ? 'undone-earlier' : 'over';
    }
  }

  /** Remembers which requests are undone now: the step itself goes from the history after another edit. */
  note() {
    for (const t of this.turns) {
      if (t.how === null || !t.changed) continue;
      const at = ed.requestStep(t.id);
      const undone = at === 'gone' ? t.undone : at === 'undone' || at === 'undone-below';
      if (undone !== t.undone) t.undone = undone;
    }
  }

  /** Keep, Undo and the rest wait until no change is being made. */
  get free(): boolean {
    return this.#run === null && ed.aiWorking === null;
  }

  /** Only puts the buttons away. Saving stays with the user, also when autosave is on. */
  keep(t: ChatTurn) {
    if (this.free) t.kept = 'you';
  }
  undo(t: ChatTurn): boolean {
    if (!this.free || !ed.undoRequest(t.id)) return false;
    this.note();
    return true;
  }
  redo(t: ChatTurn): boolean {
    if (!this.free || !ed.redoRequest(t.id)) return false;
    this.note();
    return true;
  }

  /** A changed screen that isn't the one showing, for the Show button. */
  elsewhere(t: ChatTurn) {
    if (!t.changed || !t.screens.length) return null;
    // As the tools name them (editor/ai.ts): the view, or the file for the loading screens.
    const id = (s: { view: string; file: string }) => (s.file === 'theme.xml' ? s.view : s.file.replace(/\.xml$/, ''));
    const changed = ed.screens.filter((s) => t.screens.includes(id(s)) || (t.screens.includes('gamelist') && s.file === 'theme.xml' && ['basic', 'detailed', 'video', 'grid', 'gamecarousel'].includes(s.view)));
    if (changed.some((s) => s.view === ed.view && s.file === ed.screenFile)) return null;
    return changed[0] ?? null;
  }

  // ---- one request -------------------------------------------------------------------------

  #expected(): ChatExpected | null {
    const s = this.settings;
    return s?.service ? { service: s.service, address: s.address, model: s.model } : null;
  }

  /** Why nothing can be sent now, or null. */
  get canSend(): boolean {
    return !this.#run && this.missing === null && !!ed.project && !ed.loading;
  }

  /** Sends the user's words. Returns whether it began. */
  send(text = this.draft): boolean {
    return this.#begin(text.trim());
  }

  #begin(asked: string, before?: ChatTurn): boolean {
    const p = ed.project;
    const expected = this.#expected();
    if (!this.canSend || !p || !expected || !asked || asked.length > MAX_ASKED) return false;
    this.note();
    const talk = this.#talk(p.dir);
    // Words meant for one AI never go to another.
    if (talk.turns.some((t) => !samePlace(t.to, expected))) talk.turns = [];
    const earlier = talk.turns.filter((t) => t.how !== null && !t.past).map((t) => ({ asked: t.asked, done: t.changed ? [...t.done] : [], undone: t.undone || !!t.dropped }));
    // Going on counts as keeping what was there.
    for (const t of talk.turns) if (t.changed && !t.kept) t.kept = 'next';
    const id = `chat-${nextId()}`;
    const turn: ChatTurn = { id, asked, to: { service: expected.service, address: expected.address }, how: null, state: isLocal(expected.service) ? 'loading' : 'thinking', text: '', tools: [], done: [], screens: [], usage: null, changed: false, kept: null, undone: false };
    talk.turns.push(turn);
    if (asked === talk.draft.trim()) talk.draft = '';
    this.trouble = null;
    const run: Run = { turn: id, dir: p.dir, expected, stop: new AbortController(), before };
    this.#run = run;
    this.stopping = 'no';
    void this.#go(run, talk.turns.at(-1)!, earlier);
    return true;
  }

  /** Stops the request. The tool running now is undone whole, and what was done before it stays. */
  stop(why: StopReason = 'stopped') {
    const run = this.#run;
    if (!run || run.stop.signal.aborted) return;
    this.stopping = 'now';
    setTimeout(() => {
      if (this.#run === run) this.stopping = 'long';
    }, LONG_STOP);
    run.stop.abort(why);
  }

  /** Whether this is the model's first answer here, when it may still have to be read from the disk. */
  get cold(): boolean {
    return isLocal(this.#run?.expected.service) && !sameAi(this.#run!.expected, this.#warm);
  }

  async #go(run: Run, turn: ChatTurn, earlier: { asked: string; done: string[]; undone: boolean }[]) {
    const p = ed.project;
    let out: Outcome = { how: 'error', text: '', done: [], screens: [], usage: null, problem: failure(null).problem };
    try {
      out = await this.#ask(run, turn, earlier);
    } catch (e) {
      const { signal } = run.stop;
      // Never the error itself: it could hold the user's words.
      out = signal.aborted ? { ...out, how: signal.reason as StopReason, problem: undefined } : { ...out, problem: failure(e).problem };
    }
    // What a tool was still doing is undone before anything is said about it.
    while (ed.aiBy === 'chat') await wait(50);
    if (ed.chatRun?.id === run.turn) ed.chatRun = null;

    const step = ed.project === p ? ed.requestStep(turn.id) : 'gone';
    turn.changed = ed.project === p ? step !== 'gone' : false;
    turn.undone = step === 'undone' || step === 'undone-below';
    turn.text = out.text;
    turn.done = once(out.done);
    turn.screens = out.screens;
    turn.problem = out.problem;
    turn.limit = out.limit;
    turn.note = out.note;
    turn.usage = out.usage;
    turn.how = out.how;
    const told = run.before && !turn.changed && p && ed.project === p ? this.#putBack(run.before, turn, run.dir) : turn;
    this.#run = null;
    this.stopping = 'no';
    await this.#afterwards(run, told);
  }

  /**
   * A new try that changed nothing takes nothing away: what the request before it had done comes
   * back, as one request with how the new try ended. Returns the request that tells of it.
   */
  #putBack(before: ChatTurn, turn: ChatTurn, dir: string): ChatTurn {
    const at = ed.requestStep(before.id);
    const back = at === 'done' || at === 'done-below' || (at === 'undone' && ed.redoRequest(before.id));
    const { how, problem, limit, note, usage } = turn;
    const both: ChatTurn = back ? { ...before, how, problem, limit, note, usage, text: turn.text || before.text, undone: false } : { ...before, undone: true };
    const list = this.#talks[dir]?.turns ?? [];
    const i = list.findIndex((t) => t.id === turn.id);
    // The user did something meanwhile, and then what was undone can't come back: that stays to be seen.
    if (i >= 0) list.splice(i, back ? 1 : 0, both);
    return back ? both : turn;
  }

  async #ask(run: Run, turn: ChatTurn, earlier: { asked: string; done: string[]; undone: boolean }[]): Promise<Outcome> {
    const { signal } = run.stop;
    const { expected } = run;
    const p = ed.project;
    const check = () => {
      if (ed.project !== p) this.stop('closed');
      signal.throwIfAborted();
    };
    // Loaded with the first request, so the editor doesn't wait for them.
    const [{ runRequest }, { instructions, timeLimit, toolsFor }, { startConversation }, { pipe }, { runAi }] = await Promise.all([import('./loop'), import('./tools'), import('./start'), import('./pipe'), import('../../editor/ai')]);
    check();
    // Something of the user's that began before this must not look like taking over.
    while (ed.slowActions > 0 || ed.busy || ed.makingSets > 0 || ed.aiWorking !== null) {
      turn.state = 'free';
      await wait(100);
      check();
    }
    ed.chatRun = { id: run.turn, takeOver: (why) => this.stop(why === 'closed' ? 'closed' : 'took-over') };

    const local = isLocal(expected.service);
    const small = local && prefs.v.chatActions === 'simple';
    turn.state = local ? 'loading' : 'thinking';
    const context = local ? await this.#prepare(expected, small ? ROOM.simple : ROOM.all, signal) : null;
    check();

    const choice = { small, see: !!this.settings?.seePreview, menu: !!ed.menuState };
    const tools = toolsFor(choice);
    const conversation = startConversation({ service: expected.service, address: expected.address, model: expected.model, system: instructions(choice), tools, context }, pipe(expected));
    const request = { id: run.turn, label: stepLabel(turn.asked) };
    const tool = (call: ToolCall, stop: AbortSignal) =>
      lane('chat', async () => {
        if (stop.aborted) return { ok: false, result: { text: 'Stopped, so nothing was changed.' } };
        const o: AiOptions = { expiresAt: Date.now() + timeLimit(call.name), client: 'ChannelCraft', request };
        const cut = () => {
          o.expiresAt = 0;
          if (ed.aiBy === 'chat') ed.aiUntil = 0;
        };
        stop.addEventListener('abort', cut, { once: true });
        try {
          return await runAi(ed, call.name, call.args, o);
        } finally {
          stop.removeEventListener('abort', cut);
          // It can answer before a late change is undone again.
          while (ed.aiBy === 'chat') await wait(50);
        }
      });
    return runRequest({ conversation, tool, on: (e) => this.#hear(turn, e, expected) }, { service: expected.service, text: turn.asked, earlier, tools }, signal);
  }

  /** Gets a model on this PC ready. Stop doesn't wait for it. */
  #prepare(expected: ChatExpected, room: number, signal: AbortSignal): Promise<number | null> {
    return new Promise((resolve, reject) => {
      const id = nextId();
      const stop = () => {
        void api.chatStop(id).catch(() => {});
        reject(signal.reason);
      };
      signal.addEventListener('abort', stop, { once: true });
      api
        .chatPrepare(id, expected, room)
        .then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', stop));
    });
  }

  #hear(turn: ChatTurn, e: LoopEvent, expected: ChatExpected) {
    if (e.type === 'state') {
      turn.state = e.state;
      if (e.state === 'writing' || e.state === 'calling') this.#warm = expected;
    } else if (e.type === 'text') turn.text = e.text;
    else if (e.type === 'tool') turn.tools.push({ id: e.id, title: e.title, ok: null });
    else {
      const t = turn.tools.findLast((x) => x.id === e.id);
      if (t) Object.assign(t, { ok: e.ok, ...(e.label ? { label: e.label } : {}) });
    }
  }

  /** What a finished request still asks for: the settings put right, and a message when the panel is closed. */
  async #afterwards(run: Run, turn: ChatTurn) {
    const kind = turn.problem?.kind;
    const gone = !this.#talks[run.dir]?.turns.some((t) => t.id === turn.id);
    if (kind === 'settingsChanged') {
      // Changed in another window of the app. Nothing was sent to the new AI: whether it may have
      // these words is up to the user, so they're in the box again.
      await this.load();
      const talk = this.#talks[run.dir];
      if (talk && !gone && !talk.draft.trim()) talk.draft = turn.asked;
    }
    if (kind === 'noPictures') {
      await this.load();
      if (this.settings?.seePreview && sameAi(this.#expected(), run.expected)) {
        await this.choose({ service: run.expected.service, see: false });
        turn.problem = { kind: 'noPictures', text: 'This model doesn’t understand pictures, so “See the preview” is off now. Try again.' };
      }
    }
    if (kind === 'noKey' || kind === 'wrongKey') await this.load();
    // Without an AI to ask the panel can't show it either.
    if (turn.how !== 'closed' && (gone || !this.open || this.missing)) this.#tell(turn, turn.how === 'done' && !turn.changed ? `The AI has answered. ${summary(turn)}` : summary(turn));
  }

  #tell(turn: ChatTurn, text: string) {
    const undo = turn.changed && ed.requestStep(turn.id) === 'done';
    ed.notify(text, turn.how === 'error' ? 'error' : 'info', 8000, undo ? { label: 'Undo', run: () => void this.undo(turn) } : undefined);
  }

  /** Whether Try again would ask the AI the request was meant for. */
  sameAi(t: ChatTurn): boolean {
    return samePlace(t.to, this.settings);
  }

  /** Asks the same again. What the failed request did goes first, so nothing is done twice; it comes back when the new try changes nothing. */
  retry(t: ChatTurn): boolean {
    if (!this.canSend || !this.free || !this.sameAi(t) || this.turns.at(-1)?.id !== t.id) return false;
    const before = t.changed && this.after(t) === 'new' && this.undo(t) ? t : undefined;
    // Nothing of it is left, so it needn't stay in the way.
    if (!t.changed || t.undone || t.dropped || t.past) {
      const talk = this.#talk(this.#dir!);
      talk.turns = talk.turns.filter((x) => x.id !== t.id);
    }
    return this.#begin(t.asked, before);
  }
}

/** What a finished request came to, in the app's own words. The list is what the tools said they did, so it's always true. */
export function result(t: ChatTurn): { lead: string; did: string[] } {
  const did = t.changed ? t.done : [];
  return { lead: lead(t, did.length ? 'Done so far:' : t.changed ? 'Something was changed.' : 'Nothing was changed.'), did };
}
/** The same in one line, for messages and screen readers. */
export function summary(t: ChatTurn): string {
  const { lead, did } = result(t);
  return did.length ? `${lead} ${did.join('; ')}.` : lead;
}
function lead(t: ChatTurn, so: string): string {
  switch (t.how) {
    // The AI can say it did something while no tool did, so this is always said.
    case 'done':
      return t.changed ? (t.done.length ? 'Changed:' : so) : t.done.length ? 'Nothing was changed in the end.' : so;
    case 'stopped':
      return `Stopped. ${so}`;
    case 'took-over':
      return `You used the editor, so the AI stopped. ${so}`;
    case 'closed':
      return 'The theme was closed, so the AI stopped.';
    case 'limit':
      return `${t.note ?? 'It stopped.'} ${so}`;
    case 'error':
      return `${t.problem?.text ?? 'Something went wrong.'} ${so}`;
    default:
      return '';
  }
}

/** What a request that goes on is doing now. */
export function doing(t: ChatTurn, o: { stopping: Chat['stopping']; cold: boolean }): string {
  if (o.stopping === 'long') return 'Still waiting for a download to end. Your theme is safe.';
  if (o.stopping === 'now') return 'Stopping…';
  const tool = t.tools.findLast((x) => x.ok === null);
  if (tool) return `${tool.title}…`;
  if (t.state === 'free') return 'Waiting until your last change is done…';
  if (t.state === 'waiting') return 'The AI is busy. Trying again in a moment…';
  if (t.state === 'loading' && o.cold) return 'Starting the model. This can take a minute.';
  return t.state === 'writing' ? 'Writing…' : 'Thinking…';
}

/** What a key in the text box does: send, stop, or stay with the text; null leaves it to the editor. */
export function boxKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing'>, o: { text: string; running: boolean }): 'send' | 'stop' | 'text' | null {
  // An input method uses these keys itself.
  if (e.isComposing) return 'text';
  if (e.key === 'Enter') return e.shiftKey || e.altKey || e.ctrlKey || e.metaKey ? 'text' : 'send';
  if (e.key === 'Escape') return o.running ? 'stop' : null;
  // Undo is the text's as long as there is any, and else the theme's.
  if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) return o.text ? 'text' : null;
  return null;
}

export const chat = new Chat();
ed.onDropped = (dir, reqs) => chat.dropped(dir, reqs);
ed.onUndoDropped = (dir, reqs) => chat.undoDropped(dir, reqs);
ed.onWentBack = (dir) => chat.wentBack(dir);
