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
  heldPromptFactsOf,
  laterConversationSince,
  notHeldOf,
  type PromptFacts,
  type RecordFailedPlaces,
  recordFailedPlacesOf,
  type SayFact,
  saysOf,
  type ThreadFact,
  type TurnSpan,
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
//   are judged over the ones it has drawn (`ThreadBook`): what it has not drawn takes no say away from an item. A record
//   failed line no drawn turn's span holds is an item once the view has drawn a turn at or before its time.
// - What the top lines read of History's conversation they read from the chain's newest turn as the view tells it
//   (`ConversationLatest`), and from the newest turns it told before it (`ThreadBook.noteLatest`; S20.4 as amended
//   2026-11-28): a reply History holds is a newest turn's, and a later turn with no reply yet takes none back. A thread
//   drawn again on a turn waiting for its reply knows only that turn, and a reply the view never told as its newest
//   turn's is not known.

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

/** An item the thread hands the view: a top line, a say no prompt matched, an act, or a record failed line no turn's
 * span holds (S20.2 as amended 2026-11-27). */
export type ThreadHostItem = TopItem | SayFact | ActFact | FailedFact;

export interface ThreadTopInput {
  readonly entry: SparkEntry;
  readonly reading: TranscriptReading;
  readonly spine: ThreadSpine;
  readonly facts: readonly ThreadFact[];
  /** the chain's newest turn as the view told it; null before it told any, or with none */
  readonly latest: ConversationLatest | null;
  /** whether a newest turn of the chain the view told before `latest` held a reply at or after `since` (epoch ms):
   * `ThreadBook.repliedSince` over the chain */
  readonly repliedSince?: ((since: number) => boolean) | undefined;
  readonly starters?: readonly Starter[] | undefined;
  readonly locale?: string | undefined;
  /** with no session held, History's service is not serving and Not available stands in the flow: nothing could
   * list the spark's runs, so the line that History does not hold its conversation would be a guess (2026-11-30;
   * DESIGN.md §8 "The thread's states", a conversation History does not hold, amended) */
  readonly historyDown?: boolean | undefined;
}

/** Whether a newest turn the view told holds a reply. */
function holdsReply(latest: ConversationLatest): boolean {
  return latest.replies > 0 || latest.lastReplyOrdinal !== null;
}

/** Whether the chain holds a reply at or after `since` (epoch ms), as the thread knows it: its newest turn as the view
 * tells it (a turn by its first row's time), or one it told before (S20.4 as amended 2026-11-28). */
function replyHeld(input: ThreadTopInput, since: number): boolean {
  const { latest } = input;
  if (latest !== null && holdsReply(latest) && (latest.firstAt ?? since) >= since) return true;
  return input.repliedSince?.(since) === true;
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
  // after a clear: until the next conversation has its first reply, and never again once another began (S20.4 as
  // amended 2026-11-28)
  if (
    clearedAt !== null &&
    !laterConversationSince(spine, lineTime(clearedAt)) &&
    !replyHeld(input, lineTime(clearedAt))
  )
    out.push(top("cleared", THREAD_WORDS.cleared(name, dateWords(lineTime(clearedAt), locale))));
  const isNew = sparkIsNew(entry);
  // folded, an earlier conversation is not read and says nothing of what History holds (`notHeldOf`)
  const lost = notHeldOf(entry, reading, spine);
  // with a chain, judged once the view has told its newest turn, so the line never flashes while History is read
  const judged = spine.chain.length === 0 || latest !== null;
  if (
    !isNew &&
    clearedAt === null &&
    lost &&
    judged &&
    input.historyDown !== true &&
    !replyHeld(input, Number.NEGATIVE_INFINITY)
  )
    out.push(top("not-held", THREAD_WORDS.notHeld(name)));
  if (isNew && saysOf(facts).length === 0 && spine.chain.length === 0)
    out.push(top("hello", helloWords(name), { starters: input.starters ?? STARTERS }));
  return out;
}

/** The prompts and turns the view has drawn, for the two rules that need more than one of them (S20.1, S20.2), and the
 * replies of the newest turns it told, for the top lines (S20.4). A note that changes what the book holds says so
 * (`note…` answers true), and the host draws again with what it learned. */
export class ThreadBook {
  private readonly prompts = new Map<
    string,
    { readonly session: string; readonly facts: PromptFacts }
  >();
  private readonly turns = new Map<string, TurnSpan & { readonly index: number }>();
  /** by session, the latest first row's time of a newest turn the view told that held a reply (a turn with no time:
   * +Infinity, at or after any) */
  private readonly replied = new Map<string, number>();

  /** A prompt the view drew: true when the book learned something. */
  notePrompt(prompt: ConversationPrompt): boolean {
    const facts = heldPromptFactsOf(prompt);
    const was = this.prompts.get(facts.key)?.facts;
    if (
      was !== undefined &&
      was.text === facts.text &&
      was.at === facts.at &&
      was.preview === facts.preview
    )
      return false;
    this.prompts.set(facts.key, { session: prompt.sessionId, facts });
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
    this.turns.set(key, {
      key,
      session: turn.sessionId,
      firstAt: turn.firstAt,
      lastAt: turn.lastAt,
      state,
      index: turn.index,
    });
    return true;
  }

  /** The chain's newest turn as the view told it (S20.4 as amended 2026-11-28): one that holds a reply is kept, by its
   * session and its first row's time, so a later turn with no reply yet takes no reply back. True when the book
   * learned something. */
  noteLatest(latest: ConversationLatest | null): boolean {
    if (latest === null || !holdsReply(latest)) return false;
    const at = latest.firstAt ?? Number.POSITIVE_INFINITY;
    const was = this.replied.get(latest.sessionId);
    if (was !== undefined && was >= at) return false;
    this.replied.set(latest.sessionId, at);
    return true;
  }

  /** Whether a newest turn of a session of `chain` the view told held a reply at or after `since` (epoch ms). */
  repliedSince(chain: readonly string[], since: number): boolean {
    return chain.some((session) => {
      const at = this.replied.get(session);
      return at !== undefined && at >= since;
    });
  }

  /** The prompts drawn of the sessions of `chain`. */
  promptsIn(chain: readonly string[]): readonly PromptFacts[] {
    const sessions = new Set(chain);
    return [...this.prompts.values()].flatMap((prompt) =>
      sessions.has(prompt.session) ? [prompt.facts] : [],
    );
  }

  /** Where the record's failed lines are drawn among the turns drawn of `chain` (S20.2 as amended 2026-11-27): the turns
   * in the chain's order, each session's by its place. A line no drawn span holds is an item only once the view has
   * drawn a turn at or before it, so a line of a turn not yet in reach never stands at the thread's top meanwhile. */
  failedPlaces(chain: readonly string[], facts: readonly ThreadFact[]): RecordFailedPlaces {
    const order = new Map(chain.map((session, place) => [session, place]));
    const drawn = [...this.turns.values()]
      .filter((turn) => order.has(turn.session))
      .sort(
        (a, b) => (order.get(a.session) ?? 0) - (order.get(b.session) ?? 0) || a.index - b.index,
      );
    const places = recordFailedPlacesOf(drawn, facts);
    const firsts = drawn.flatMap((turn) => (turn.firstAt === null ? [] : [turn.firstAt]));
    if (firsts.length === 0) return places;
    const from = Math.min(...firsts);
    return { after: places.after, items: places.items.filter((fact) => fact.at >= from) };
  }

  /** The record's failed line drawn after `turn`, if any (S20.2). */
  failedAfter(
    turn: ConversationTurnFacts,
    chain: readonly string[],
    facts: readonly ThreadFact[],
  ): readonly FailedFact[] {
    const fact = this.failedPlaces(chain, facts).after.get(
      `${turn.sessionId}\u0000${turn.turnKey}`,
    );
    return fact === undefined ? [] : [fact];
  }
}
