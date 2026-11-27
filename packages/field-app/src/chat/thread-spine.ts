import type { SparkTranscriptKnownLine, SparkTranscriptRun } from "@vibefield/contracts";
import type { TranscriptReading } from "./transcript-port";

// THE THREAD'S SPINE (HR-V5, 2026-11-27; S17 item 3; DESIGN.md §8 "Chat's thread", "Every run, one conversation").
// Pure: the spark's record as the reader holds it in, the chain of History's sessions the thread reads out. A
// conversation is a fresh run and the runs that resume it, as the fold groups them. Its chain is the ids its runs'
// `session` lines name, ordered by each line's `at` (the time of the move), then its `seq`, then its run's place, the
// LAST occurrence of an id kept: the session a conversation is in now is always its chain's last, and a run that went
// A, B, A reads [B, A]. The phone folds its reading the same way (`SparkTranscriptReading.spine`, HR-V7) and is held
// to this fold through the thread's goldens (`test/chat-thread-goldens.test.ts`).
//
// The record never holds an agent's own id (AR-L1): a `session` line names rosetta's. A run whose lines name no
// session is unbound: History's service holds nothing of it yet, or never will (a session begun where VibeField could
// not see it start, for an agent not brought in, HR-D13). A live one of them is pending.

/** One conversation of the spark, as the spine names it. */
export interface ThreadConversation {
  /** its place among the spark's conversations, oldest first */
  readonly index: number;
  /** its runs, oldest first */
  readonly runs: readonly string[];
  /** its chain: History's sessions in the order its runs moved to them, the session it is in now last */
  readonly sessions: readonly string[];
  /** its first run's time (ISO) */
  readonly startedAt: string;
  /** its runs whose lines name no session, oldest first; every run of it while its lines are not read */
  readonly unbound: readonly string[];
  /** the reading holds its runs' lines: every conversation once the earlier ones were asked for, else the latest
   * (and any whose lines a reading kept from before). A conversation not read names nothing yet: what it holds is not
   * known, so neither its sessions nor its unbound runs say anything of it. */
  readonly read: boolean;
}

/** What the thread reads, by the spine. */
export interface ThreadSpine {
  /** every conversation of the spark, oldest first */
  readonly conversations: readonly ThreadConversation[];
  /** the sessions the thread reads now, oldest first: the latest conversation's, or every conversation's once the
   * earlier ones are asked for. A session that two conversations name stands in the later one alone. */
  readonly chain: readonly string[];
  /** the runs of the conversations shown, oldest first */
  readonly runs: readonly string[];
  /** each session of the chain: the conversation it stands in */
  readonly conversationOf: ReadonlyMap<
    string,
    { readonly index: number; readonly startedAt: string }
  >;
  /** the earlier conversations not shown: each one not read (the reader asks for the latest conversation's lines
   * alone until the earlier ones are asked for, so what an earlier one holds is not known), and of those read each
   * that holds a session History's service may draw; a read one that names none draws nothing, so it is not counted
   * (S17 item 5: what History does not hold stays out of the thread) */
  readonly hidden: number;
  /** the live run is shown and its lines name no session yet: History's service has not come to hold it */
  readonly pending: boolean;
}

export const EMPTY_SPINE: ThreadSpine = Object.freeze({
  conversations: Object.freeze([]),
  chain: Object.freeze([]),
  runs: Object.freeze([]),
  conversationOf: new Map(),
  hidden: 0,
  pending: false,
});

/** A line's time, as epoch ms; a time that does not read is 0, as the record's other times are read. */
export function lineTime(at: string): number {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? 0 : ms;
}

/** The record's runs as conversations: a fresh run begins one, a run that is not fresh continues the one before it,
 * and the first run begins one whatever it says. */
export function conversationRunsOf(
  runs: readonly SparkTranscriptRun[],
): readonly (readonly SparkTranscriptRun[])[] {
  const out: SparkTranscriptRun[][] = [];
  for (const run of runs) {
    const current = out[out.length - 1];
    if (current === undefined || run.fresh) out.push([run]);
    else current.push(run);
  }
  return out;
}

/** One conversation's chain and its unbound runs (S17 item 3). `whole`: the reading asked for every run. */
function conversationOf(
  index: number,
  members: readonly SparkTranscriptRun[],
  lines: ReadonlyMap<string, readonly SparkTranscriptKnownLine[]>,
  whole: boolean,
): ThreadConversation {
  const moves: { at: number; seq: number; place: number; id: string }[] = [];
  const unbound: string[] = [];
  members.forEach((run, place) => {
    let bound = false;
    for (const line of lines.get(run.runtimeRunId) ?? []) {
      if (line.kind !== "session") continue;
      bound = true;
      moves.push({ at: lineTime(line.at), seq: line.seq, place, id: line.session });
    }
    if (!bound) unbound.push(run.runtimeRunId);
  });
  moves.sort((a, b) => a.at - b.at || a.seq - b.seq || a.place - b.place);
  // the LAST occurrence of an id kept: walk from the newest, keep each id the first time it is met
  const met = new Set<string>();
  const chain: string[] = [];
  for (let at = moves.length - 1; at >= 0; at -= 1) {
    const id = moves[at]?.id;
    if (id !== undefined && !met.has(id)) {
      met.add(id);
      chain.push(id);
    }
  }
  chain.reverse();
  return {
    index,
    runs: members.map((run) => run.runtimeRunId),
    sessions: chain,
    startedAt: members[0]?.startedAt ?? "",
    unbound,
    read: whole || members.some((run) => lines.has(run.runtimeRunId)),
  };
}

/** The spine of the spark's record. `whole`: the earlier conversations were asked for. `live`: the spark's own run that
 * is alive now (its board row's), if any. */
export function threadSpineOf(
  reading: TranscriptReading,
  whole: boolean,
  live: string | null = null,
): ThreadSpine {
  if (reading.state !== "ready") return EMPTY_SPINE;
  const conversations = conversationRunsOf(reading.runs).map((members, index) =>
    conversationOf(index, members, reading.lines, reading.whole),
  );
  // a session two conversations name stands in the later one alone (the last occurrence, across conversations too)
  const owner = new Map<string, number>();
  for (const conversation of conversations)
    for (const session of conversation.sessions) owner.set(session, conversation.index);
  const latest = conversations.length - 1;
  const shownFrom = whole ? 0 : Math.max(0, latest);
  const shown = conversations.slice(shownFrom);
  const chain: string[] = [];
  const of = new Map<string, { index: number; startedAt: string }>();
  for (const conversation of shown)
    for (const session of conversation.sessions)
      if (owner.get(session) === conversation.index) {
        chain.push(session);
        of.set(session, { index: conversation.index, startedAt: conversation.startedAt });
      }
  // folded, the reader asked for the latest conversation's lines alone: an earlier one not read is counted as the fold
  // counts it, and only one whose lines are held and name no session is left out
  const hidden = conversations
    .slice(0, shownFrom)
    .filter(
      (conversation) =>
        !conversation.read ||
        conversation.sessions.some((session) => owner.get(session) === conversation.index),
    ).length;
  const runs = shown.flatMap((conversation) => conversation.runs);
  const pending =
    live !== null && shown.some((conversation) => conversation.unbound.includes(live));
  return { conversations, chain, runs, conversationOf: of, hidden, pending };
}
