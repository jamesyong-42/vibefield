import type {
  ConversationHostItem,
  ConversationLatest,
  ConversationPrompt,
  ConversationTurnFacts,
} from "@vibefield/rosetta-room/conversation";
import type { SparkEntry } from "./spark-status";
import {
  type ActFact,
  type FailedFact,
  type PromptFacts,
  recordFailedOf,
  type SayFact,
  saysOf,
  type ThreadFact,
  threadTurnState,
} from "./thread-facts";
import { helloWords, STARTERS, type Starter, sparkIsNew } from "./thread-items";
import { lineTime, type ThreadSpine } from "./thread-spine";
import { dateWords, FLOW_WORDS, THREAD_WORDS } from "./thread-words";
import type { TranscriptReading } from "./transcript-port";

// WHAT CHAT'S THREAD HANDS THE SHARED VIEW (HR-V5, 2026-11-27; S10.2, S10.3, S20; DESIGN.md §8 "Chat's thread"). Pure,
// and free of the view's code (its types alone): the view's entry is the thread's chunk's (S19.3). The view reads the
// agent's conversation from History's service and places the host's items among its turns by their time; this file
// says which items Chat hands it and what each prompt and each turn's foot draw.
//
// - The lines that stand once at the thread's top (the earlier conversations' row, a part of VibeField's own lines that
//   failed its check, the cleared line, the line for a conversation History does not hold, and the hello) are items
//   placed before every turn (`TOP_AT`): S10.3 stands them after the chain's first opening, or alone when the chain
//   holds no session.
// - The view draws only the prompts and turns in reach, so the prompt rule (S20.1) and the record's failed line (S20.2)
//   are judged over the ones it has drawn (`ThreadBook`): what it has not drawn takes no say away from an item.
// - What the top lines read of History's conversation they read from the chain's newest turn as the view tells it
//   (`ConversationLatest`): a reply History holds is the newest turn's.

/** The time the top lines stand at: before every turn. */
export const TOP_AT = Number.MIN_SAFE_INTEGER;

/** A line that stands once at the thread's top. */
export interface TopItem extends ConversationHostItem {
  readonly kind: "top";
  readonly side: "none";
  readonly line: "earlier" | "dropped" | "cleared" | "not-held" | "hello";
  readonly words: string;
  /** the earlier conversations not shown (`earlier`) */
  readonly count: number;
  /** the hello's starters (`hello`) */
  readonly starters: readonly Starter[];
}

/** An item the thread hands the view: a top line, a say no prompt matched, or an act. */
export type ThreadHostItem = TopItem | SayFact | ActFact;

export interface ThreadTopInput {
  readonly entry: SparkEntry;
  readonly reading: TranscriptReading;
  readonly spine: ThreadSpine;
  readonly facts: readonly ThreadFact[];
  /** the chain's newest turn as the view told it; null before it told any, or with none */
  readonly latest: ConversationLatest | null;
  readonly starters?: readonly Starter[] | undefined;
  readonly locale?: string | undefined;
}

/** Whether the newest turn holds a reply, at or after `since` (epoch ms) when given. */
function replyHeld(latest: ConversationLatest | null, since?: number): boolean {
  if (latest === null || (latest.replies <= 0 && latest.lastReplyOrdinal === null)) return false;
  return since === undefined || (latest.firstAt ?? since) >= since;
}

function top(line: TopItem["line"], words: string, more: Partial<TopItem> = {}): TopItem {
  return {
    kind: "top",
    key: `top:${line}`,
    at: TOP_AT,
    side: "none",
    line,
    words,
    count: 0,
    starters: [],
    ...more,
  };
}

/** The lines at the thread's top, in their order (S20.4's `flow`, its top). */
export function threadTopOf(input: ThreadTopInput): readonly TopItem[] {
  const { entry, reading, spine, facts, latest, locale } = input;
  if (reading.state !== "ready") return [];
  const name = entry.spark.name;
  const out: TopItem[] = [];
  if (spine.hidden > 0)
    out.push(top("earlier", FLOW_WORDS.earlier(spine.hidden), { count: spine.hidden }));
  if (reading.dropped > 0) out.push(top("dropped", FLOW_WORDS.dropped));
  const clearedAt = entry.spark.historyClearedAt ?? null;
  if (clearedAt !== null && !replyHeld(latest, lineTime(clearedAt)))
    out.push(top("cleared", THREAD_WORDS.cleared(name, dateWords(lineTime(clearedAt), locale))));
  const isNew = sparkIsNew(entry);
  const live = entry.run?.alive === true ? entry.run.runtimeRunId : null;
  const lost =
    reading.runs.length === 0 ||
    spine.conversations.some((conversation) => conversation.unbound.some((run) => run !== live));
  // with a chain, judged once the view has told its newest turn, so the line never flashes while History is read
  const judged = spine.chain.length === 0 || latest !== null;
  if (!isNew && clearedAt === null && lost && judged && !replyHeld(latest))
    out.push(top("not-held", THREAD_WORDS.notHeld(name)));
  if (isNew && saysOf(facts).length === 0 && spine.chain.length === 0)
    out.push(top("hello", helloWords(name), { starters: input.starters ?? STARTERS }));
  return out;
}

/** A turn's foot as the book keeps it. */
interface TurnSpan {
  readonly key: string;
  readonly firstAt: number | null;
  readonly lastAt: number | null;
  readonly state: string;
}

/** The prompts and turns the view has drawn, for the two rules that need more than one of them (S20.1, S20.2). A note
 * that changes what the book holds says so (`note…` answers true), and the host draws again with what it learned. */
export class ThreadBook {
  private readonly prompts = new Map<
    string,
    { readonly session: string; readonly facts: PromptFacts }
  >();
  private readonly turns = new Map<string, TurnSpan>();

  /** A prompt the view drew: true when the book learned something. */
  notePrompt(prompt: ConversationPrompt): boolean {
    const key = `t:${prompt.sessionId}:${prompt.turnKey}`;
    const was = this.prompts.get(key)?.facts;
    if (was !== undefined && was.text === prompt.text && was.at === prompt.at) return false;
    this.prompts.set(key, {
      session: prompt.sessionId,
      facts: { key, text: prompt.text, at: prompt.at },
    });
    return true;
  }

  /** A turn's foot the view drew: true when the book learned something. */
  noteTurn(turn: ConversationTurnFacts): boolean {
    const key = `${turn.sessionId}\u0000${turn.turnKey}`;
    const was = this.turns.get(key);
    const state = turn.outcome.state;
    if (
      was !== undefined &&
      was.firstAt === turn.firstAt &&
      was.lastAt === turn.lastAt &&
      was.state === state
    )
      return false;
    this.turns.set(key, { key, firstAt: turn.firstAt, lastAt: turn.lastAt, state });
    return true;
  }

  /** The prompts drawn of the sessions of `chain`. */
  promptsIn(chain: readonly string[]): readonly PromptFacts[] {
    const sessions = new Set(chain);
    return [...this.prompts.values()].flatMap((prompt) =>
      sessions.has(prompt.session) ? [prompt.facts] : [],
    );
  }

  /** The record's failed lines drawn after `turn` (S20.2): those its span holds while it reads `unknown`, less any an
   * earlier drawn turn's span holds too, so a line two spans hold is drawn once, after the first. */
  failedAfter(turn: ConversationTurnFacts, facts: readonly ThreadFact[]): readonly FailedFact[] {
    const mine = recordFailedOf(turn, facts);
    if (mine.length === 0 || turn.firstAt === null) return mine;
    const firstAt = turn.firstAt;
    const earlier = [...this.turns.values()].filter(
      (other) =>
        other.key !== `${turn.sessionId}\u0000${turn.turnKey}` &&
        other.firstAt !== null &&
        other.firstAt < firstAt &&
        threadTurnState(other.state) === "unknown",
    );
    return mine.filter(
      (fact) =>
        !earlier.some(
          (other) =>
            recordFailedOf(
              { firstAt: other.firstAt, lastAt: other.lastAt, outcome: { state: other.state } },
              [fact],
            ).length > 0,
        ),
    );
  }
}
