import {
  type ConversationDemoOptions,
  createConversationDemo,
} from "@vibefield/rosetta-room/fixtures";
import type { SparkEntry } from "../chat/spark-status";
import { type ThreadFact, threadFactsOf } from "../chat/thread-facts";
import type { ThreadPortsLike } from "../chat/thread-ports";
import { type ThreadSpine, threadSpineOf } from "../chat/thread-spine";
import type { PendingSay } from "../chat/transcript-items";
import type { TranscriptReading } from "../chat/transcript-port";
import { CHAT_CHOSEN, type ChatState, FIXTURE_NOW } from "./chat-fixtures";

// Chat's thread on fixtures (HR-V5, 2026-11-27; docs/UI_SYSTEM.md; DESIGN.md §8 "Chat's thread"): the catalog's ADAPTER
// for what the shipping thread (`ThreadConversationMount`, the thread's chunk) reads. History's service is stood in for
// by the room's own conversation demo (`createConversationDemo`, `@vibefield/rosetta-room/fixtures`: a chain of
// sessions read by turns, a fixed seed and clock per spark), whose session ids are the ones the fixture record's
// `session` lines name (`chat-fixtures.ts`, `crew-fixtures.ts`). The thread's spine and VibeField's own facts are the
// PRODUCT's readings of that record (`threadSpineOf`, `threadFactsOf`), as Chat's controller reads them. Nothing here
// draws: the view and its slots are the product's.

const MINUTE = 60_000;

/** What History's service holds of a spark: the demo's options, its newest turn begun `ago` minutes before the
 * catalog's clock. */
export interface HistoryOf {
  readonly ago: number;
  readonly demo: Omit<ConversationDemoOptions, "now">;
}

/** Each fixture spark's conversation in History, on every plate that holds none of its own. Juno's three sessions are
 * the three its record names (`c1` its earlier conversation, `c2` and `c3` the latest's two runs); Vela's and Kiwi's
 * one is `c1`. A spark whose record names no session (Polaris, hatched or not started) is read from an empty demo:
 * the thread asks nothing of it. */
const HISTORY_OF_SPARK: Readonly<Record<string, HistoryOf>> = {
  "sp-juno0001": { ago: 18, demo: { sessions: 3, turns: 7, seed: 41 } },
  "sp-vela0001": { ago: 4, demo: { turns: 3, seed: 7 } },
  "sp-kiwi0001": { ago: 60 * 5, demo: { turns: 2, seed: 5 } },
};

/** A plate's own conversation in History, for the spark it opens on. */
const HISTORY_OF_PLATE: Partial<Record<ChatState, HistoryOf>> = {
  // a long conversation, its replies in the view's own subset (lists, code)
  "thread-long": { ago: 12, demo: { turns: 24, seed: 9, media: true } },
  "thread-receipts": { ago: 45, demo: { turns: 2, seed: 3 } },
  "thread-thinking": { ago: 3, demo: { turns: 3, seed: 11, live: true } },
  // its newest turn at work with no reply yet: the reply as it arrives stands at the foot (S18)
  "thread-arriving": { ago: 3, demo: { turns: 3, seed: 11, live: true } },
};

const NO_HISTORY: HistoryOf = { ago: 0, demo: { turns: 0 } };

/** What History's service holds, as the thread's ports: a fresh demo each time, so each mount reads its own. */
export function historyPortsOf(history: HistoryOf): ThreadPortsLike {
  const demo = createConversationDemo({ ...history.demo, now: FIXTURE_NOW - history.ago * MINUTE });
  return { sessionPort: demo.sessionPort, assets: demo.assets };
}

/** The thread's ports on a plate, for the spark it shows: the plate's own History for the spark it opens on, else the
 * spark's (as `chatFlowOf` picks its record). */
export function chatHistoryOf(state: ChatState, spark: string): ThreadPortsLike {
  const own = HISTORY_OF_PLATE[state];
  if (own !== undefined && CHAT_CHOSEN[state] === spark) return historyPortsOf(own);
  return historyPortsOf(HISTORY_OF_SPARK[spark] ?? NO_HISTORY);
}

/** Vela's conversation in History behind the crew card's plates: two turns before your ask. */
export const CREW_HISTORY: HistoryOf = { ago: 40, demo: { turns: 2, seed: 13 } };

/** What the thread reads of the spark's record, by the product's own spine and facts. */
export interface ThreadOfRecord {
  readonly spine: ThreadSpine;
  readonly facts: readonly ThreadFact[];
}

/** The spine and facts of `reading` for `entry`, as Chat's controller reads them: `whole` the earlier conversations
 * asked for, the live run the entry's own, this window's sends that the record does not show yet. */
export function threadOfRecord(
  entry: SparkEntry,
  reading: TranscriptReading,
  whole: boolean,
  pending?: readonly PendingSay[],
): ThreadOfRecord {
  const live = entry.run?.alive === true ? entry.run.runtimeRunId : null;
  const spine = threadSpineOf(reading, whole, live);
  return { spine, facts: threadFactsOf({ entry, reading, spine, pending }) };
}
