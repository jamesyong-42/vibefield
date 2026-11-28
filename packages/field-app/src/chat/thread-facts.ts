import type { ComposeSayChip, CrewId, SparkTranscriptKnownLine } from "@vibefield/contracts";
import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import type { ConversationTurn, TurnPart } from "@vibefield/rosetta-protocol";
import type {
  ConversationHostItem,
  ConversationPrompt,
  ConversationRowRef,
  ConversationRowSides,
  ConversationRowsInput,
} from "@vibefield/rosetta-room/conversation";
import type { SparkEntry } from "./spark-status";
import { helloWords, STARTERS, type Starter, sparkIsNew } from "./thread-items";
import { lineTime, type ThreadSpine } from "./thread-spine";
import {
  actWords,
  dateWords,
  dayWords,
  FLOW_WORDS,
  type Receipt,
  receiptOf,
  THREAD_VIEW_WORDS,
  THREAD_WORDS,
  threadOutcomeWords,
  usedToolsWords,
} from "./thread-words";
import type { PendingSay } from "./transcript-items";
import type { TranscriptReading } from "./transcript-port";

// THE THREAD'S FACTS (HR-V5, 2026-11-27; S20; DESIGN.md §8 "Chat's thread"). Pure. The thread reads the agent's own
// conversation from History's service and places VibeField's own facts in it, which no agent's file holds: your words
// as Chat sent them (a say), with their chips and their receipt; a wake, an answer, a notify and a crew's start (an
// act); and a turn that failed (the record's `turn` line with edge `failed`). The record's other lines (`reply`,
// `tool`, `gap`, a turn's start or end, `run`, words typed in the terminal) are never drawn from it (S20.2).
//
// THE TWO RULES THE PHONE IS HELD TO (S20.1, S20.2; its port of them is held to the goldens this file's functions
// write, `test/chat-thread-goldens.test.ts`):
// - A turn's prompt is VibeField's when its words equal a say's (a paste's wrapper taken off, every run of whitespace
//   one space, trimmed) and it began within two minutes of the say's delivery, else of the say's own time. Pairs are
//   taken nearest first, a tie going to the older prompt; a say matches one prompt, a prompt one say. No prompt id is
//   used: the record holds none (build question 29, ruled 2026-11-26). A prompt History's service keeps as a member
//   (over 32 KiB, a 2 KiB preview) is matched by its whole text where it is held, else when the say's words begin
//   with the preview's, the preview's last character dropped first (it may be cut) (S20.1 as amended 2026-11-27).
// - A say not matched, and an act, stand as items by their time (S10.3's placement). The record's failed line
//   (S20.2 as amended 2026-11-27 and 2026-11-28) is drawn after the turn of its own session whose span holds its time
//   (a line written before its run named a session: any turn's, by time) while that turn reads `unknown` or `open` (an
//   agent whose ends History's service does not record: its newest turn reads `open`, and an open turn's span has no
//   upper bound); a line two spans hold is the later turn's; a turn draws at most one failed line,
//   History's own when the service says the turn failed; a turn cut off, stopped or finished draws none. A line no
//   span holds stands as an item by its time, unless the last turn before it in its session reads `failed`.
//
// `threadFlowOf` writes the whole thread top to bottom as data, from these and the placement the shared view draws by
// (`conversationRowsOf`, `conversationLeads`, handed in: the view's entry is the thread's chunk's alone, S19.3). It is
// what the goldens hold and the phone draws.

/** Your words as Chat sent them: a `you` line from Chat, or this window's send the record does not show yet. */
export interface SayFact extends ConversationHostItem {
  readonly kind: "say";
  readonly side: "person";
  readonly text: string;
  readonly chips: readonly ComposeSayChip[];
  /** the receipt's state: the record's latest outcome for its input, else the state it was queued with */
  readonly state: string | undefined;
  /** when it was delivered (epoch ms), by its `delivered` outcome; null while none is known */
  readonly deliveredAt: number | null;
  /** the time a prompt is matched against (S20.1): its delivery, else its own time */
  readonly anchor: number;
  readonly receipt: Receipt | null;
  /** this window's send, not yet in the record */
  readonly pending: boolean;
}

/** VibeField's own act: a wake that told it something, an answer you gave, a notify, a crew's start. */
export interface ActFact extends ConversationHostItem {
  readonly kind: "act";
  readonly side: "agent";
  readonly what: string;
  readonly words: string;
  /** a crew's line names its crew: a later line of it replaces its words where it first stood */
  readonly crew: CrewId | null;
}

/** A turn the record says failed (item 230). Drawn in the honest lines' look, with no face: placed as an item it leads
 * nothing (`side` none). */
export interface FailedFact extends ConversationHostItem {
  readonly kind: "failed";
  readonly side: "none";
  readonly words: string;
  /** the session its run held when the record wrote it (the run's last `session` line before it), else null */
  readonly session: string | null;
}

export type ThreadFact = SayFact | ActFact | FailedFact;

/** A turn's prompt as the rule reads it: the row's key (`t:<session>:<turn>`), its words, when it began. */
export interface PromptFacts {
  readonly key: string;
  readonly text: string;
  readonly at: number | null;
  /** its words are a stored member's preview, its whole text not held (S20.1 as amended): matched by its start */
  readonly preview?: true;
}

/** How near a prompt's time must be to a say's for the two to be one (S20.1). */
export const PROMPT_MATCH_MS = 120_000;

/** How long after a turn's last activity the record's failed line is still that turn's. */
export const FAILED_LINE_GRACE_MS = 5_000;

// Spark QA F3 (2026-11-25), the same wrapper fieldd reads (`spark-transcripts.ts`): Claude Code hands a long paste to
// its turn inside a wrapper of its own; the words are read out of a wrapper that holds the WHOLE prompt, and of no
// other.
const PASTE_WRAPPER =
  /^\s*<pasted_content id="([^"\n]*)">\r?\n([\s\S]*?)\r?\n<\/pasted_content(?: id="\1")?>\s*$/u;

/** Words as the prompt rule compares them (S20.1): a whole-prompt paste wrapper taken off, every run of whitespace
 * one space, trimmed. */
export function promptWords(text: string): string {
  return (PASTE_WRAPPER.exec(text)?.[2] ?? text).replace(/\s+/gu, " ").trim();
}

/** The receipt as the thread's data says it: its words, and whether it is said in the attention ink. */
export interface ThreadReceipt {
  readonly words: string;
  readonly attention: boolean;
}

function receiptData(receipt: Receipt | null): ThreadReceipt | null {
  return receipt === null
    ? null
    : { words: receipt.words, attention: receipt.tone === "attention" };
}

// ── the facts ──

export interface ThreadFactsInput {
  readonly entry: SparkEntry;
  readonly reading: TranscriptReading;
  readonly spine: ThreadSpine;
  /** this window's sends the record may not show yet, oldest first */
  readonly pending?: readonly PendingSay[] | undefined;
}

/** The request ids of your sends the record shows: their facts are the record's, and this window's own let go. */
function saidRequests(reading: TranscriptReading): ReadonlySet<string> {
  const said = new Set<string>();
  if (reading.state !== "ready") return said;
  for (const each of reading.lines.values())
    for (const line of each) if (line.kind === "you" && line.requestId) said.add(line.requestId);
  return said;
}

/** VibeField's facts of the conversations the spine shows, conversation by conversation, each in its record's order;
 * this window's own sends after the latest's. Under each conversation's last say its receipt may say Delivered. */
export function threadFactsOf({
  entry,
  reading,
  spine,
  pending = [],
}: ThreadFactsInput): readonly ThreadFact[] {
  if (reading.state !== "ready") return [];
  const name = entry.spark.name;
  const all: SparkTranscriptKnownLine[] = [];
  for (const run of reading.runs) all.push(...(reading.lines.get(run.runtimeRunId) ?? []));
  // the record's latest outcome for each input, and when it was delivered
  const outcomes = new Map<string, string>();
  const delivered = new Map<string, number>();
  for (const line of all) {
    if (line.kind !== "outcome") continue;
    outcomes.set(line.of, line.state);
    if (line.state === "delivered") delivered.set(line.of, lineTime(line.at));
  }
  const shown = new Set(spine.runs);
  const conversations = spine.conversations.filter((conversation) =>
    conversation.runs.some((run) => shown.has(run)),
  );
  const said = saidRequests(reading);
  const out: ThreadFact[] = [];
  // a spark whose record holds no run yet (a new spark's first send): this window's sends stand alone
  const shownConversations =
    conversations.length > 0
      ? conversations
      : [{ index: 0, runs: [], sessions: [], startedAt: "", unbound: [] }];
  shownConversations.forEach((conversation, place) => {
    const says: Omit<SayFact, "receipt">[] = [];
    const facts: (ThreadFact | Omit<SayFact, "receipt">)[] = [];
    const crews = new Map<string, number>();
    for (const run of conversation.runs) {
      // the session the run holds as its lines go (S17): a failed line is its session's (S20.2)
      let session: string | null = null;
      for (const line of reading.lines.get(run) ?? []) {
        const at = lineTime(line.at);
        switch (line.kind) {
          case "session":
            session = line.session;
            break;
          case "you": {
            // words typed into the terminal are never drawn from the record (S20.1)
            if (line.via === "terminal") break;
            const deliveredAt =
              line.input === undefined ? null : (delivered.get(line.input) ?? null);
            const say = {
              kind: "say" as const,
              key: `say:${run}:${line.seq}`,
              at,
              side: "person" as const,
              text: line.text,
              chips: line.chips ?? [],
              state:
                (line.input === undefined ? undefined : outcomes.get(line.input)) ?? line.state,
              deliveredAt,
              anchor: deliveredAt ?? at,
              pending: false,
            };
            says.push(say);
            facts.push(say);
            break;
          }
          case "act": {
            const crew = line.what === "crew" ? (line.crew ?? null) : null;
            const fact: ActFact = {
              kind: "act",
              key: crew === null ? `act:${run}:${line.seq}` : `act:crew:${crew}`,
              at,
              side: "agent",
              what: line.what,
              words: actWords(line.what, line.text, name),
              crew,
            };
            const held = crew === null ? undefined : crews.get(crew);
            const was = held === undefined ? undefined : facts[held];
            // a crew's later line says its latest words where it first stood
            if (held !== undefined && was !== undefined) facts[held] = { ...fact, at: was.at };
            else {
              if (crew !== null) crews.set(crew, facts.length);
              facts.push(fact);
            }
            break;
          }
          case "turn":
            if (line.edge === "failed")
              facts.push({
                kind: "failed",
                key: `failed:${run}:${line.seq}`,
                at,
                side: "none",
                words: FLOW_WORDS.failed(name),
                session,
              });
            break;
          default:
            break;
        }
      }
    }
    // this window's sends the record does not show yet stand in the latest conversation
    if (place === shownConversations.length - 1) {
      for (const send of pending) {
        if (said.has(send.requestId)) continue;
        const at = lineTime(send.at);
        const say = {
          kind: "say" as const,
          key: `pending:${send.requestId}`,
          at,
          side: "person" as const,
          text: send.text,
          chips: send.chips,
          state: send.state,
          deliveredAt: null,
          anchor: at,
          pending: true,
        };
        says.push(say);
        facts.push(say);
      }
    }
    const last = says[says.length - 1];
    for (const fact of facts) {
      if (fact.kind !== "say") {
        out.push(fact);
        continue;
      }
      out.push({ ...fact, receipt: receiptOf(fact.state, entry, fact === last) });
    }
  });
  return out;
}

/** The says among the facts. */
export function saysOf(facts: readonly ThreadFact[]): readonly SayFact[] {
  return facts.filter((fact): fact is SayFact => fact.kind === "say");
}

// ── the prompt rule (S20.1) ──

/** Which say each prompt is (S20.1): by key of the prompt, the say it matched. */
export function ownPromptOf(
  prompts: readonly PromptFacts[],
  says: readonly SayFact[],
): ReadonlyMap<string, SayFact> {
  const pairs: { prompt: PromptFacts; promptAt: number; say: SayFact; distance: number }[] = [];
  const sayWords = says.map((say) => promptWords(say.text));
  for (const prompt of prompts) {
    const promptAt = prompt.at;
    if (promptAt === null) continue;
    const preview = prompt.preview === true;
    // a member's preview may be cut inside its last character: it is dropped first, and the rest is a start
    const words = preview
      ? Array.from(promptWords(prompt.text)).slice(0, -1).join("")
      : promptWords(prompt.text);
    if (words === "") continue;
    says.forEach((say, index) => {
      const said = sayWords[index] ?? "";
      if (preview ? !said.startsWith(words) : said !== words) return;
      const distance = Math.abs(promptAt - say.anchor);
      if (distance <= PROMPT_MATCH_MS) pairs.push({ prompt, promptAt, say, distance });
    });
  }
  // nearest first; a tie goes to the older prompt, then to the older say
  pairs.sort(
    (a, b) => a.distance - b.distance || a.promptAt - b.promptAt || a.say.anchor - b.say.anchor,
  );
  const matched = new Map<string, SayFact>();
  const taken = new Set<string>();
  for (const pair of pairs) {
    if (matched.has(pair.prompt.key) || taken.has(pair.say.key)) continue;
    matched.set(pair.prompt.key, pair.say);
    taken.add(pair.say.key);
  }
  return matched;
}

/** A turn's prompt as the rule reads it: its row's words, its row's time; a stored member's whole text when it is held
 * (`whole`), else its preview, marked so (S20.1 as amended 2026-11-27). Null for a turn with no prompt. */
export function promptFactsOf(
  sessionId: string,
  turn: ConversationTurn,
  whole?: string,
): PromptFacts | null {
  const row = turn.prompt;
  if (row === null) return null;
  return promptRowFactsOf(`t:${sessionId}:${turn.key}`, row, whole);
}

/** A prompt as the shared view hands it to the host (S10.2): its words are a stored member's preview until the view
 * has read its whole text, and the whole after. */
export function heldPromptFactsOf(prompt: ConversationPrompt): PromptFacts {
  const text = prompt.row.body.type === "user" ? prompt.row.body.text : null;
  const whole = text?.type === "member" && prompt.text === text.preview ? undefined : prompt.text;
  return promptRowFactsOf(`t:${prompt.sessionId}:${prompt.turnKey}`, prompt.row, whole);
}

function promptRowFactsOf(
  key: string,
  row: NonNullable<ConversationTurn["prompt"]>,
  whole: string | undefined,
): PromptFacts {
  const text = row.body.type === "user" ? row.body.text : null;
  if (text?.type === "member" && whole === undefined)
    return { key, text: text.preview, at: row.at, preview: true };
  return { key, text: whole ?? (text?.type === "inline" ? text.text : ""), at: row.at };
}

/** The items the view places among the turns (S20.2): every act, every say no prompt matched, and each record failed
 * line no turn's span holds (`recordFailedPlacesOf`'s `items`), in the facts' order. A failed line a span holds is
 * drawn after its turn, never placed. */
export function threadItemsOf(
  facts: readonly ThreadFact[],
  matched: ReadonlyMap<string, SayFact>,
  failedItems: readonly FailedFact[] = [],
): readonly ThreadFact[] {
  const taken = new Set([...matched.values()].map((say) => say.key));
  const placed = new Set(failedItems.map((fact) => fact.key));
  return facts.filter(
    (fact) =>
      fact.kind === "act" ||
      (fact.kind === "say" && !taken.has(fact.key)) ||
      (fact.kind === "failed" && placed.has(fact.key)),
  );
}

// ── a turn ──

const TURN_STATES: ReadonlySet<string> = new Set([
  "finished",
  "failed",
  "stopped",
  "cut_off",
  "open",
  "unknown",
]);

/** A turn's state as this build reads it: a state it does not know reads `unknown`, as the shared view reads it. */
export function threadTurnState(state: string): string {
  return TURN_STATES.has(state) ? state : "unknown";
}

/** A turn as the record's failed line reads it (S20.2): its key (`<session>\u0000<turn>`), its session, its span's
 * times and its state as History's service reads it. */
export interface TurnSpan {
  readonly key: string;
  readonly session: string;
  readonly firstAt: number | null;
  readonly lastAt: number | null;
  readonly state: string;
}

/** Whether a turn's span holds the time `at` (S20.2): from its first activity to its last and five seconds after; a
 * turn that reads `open` is its session's newest, and its span has no upper bound. A turn with no time holds nothing. */
export function turnSpanHolds(turn: TurnSpan, at: number): boolean {
  if (turn.firstAt === null || at < turn.firstAt) return false;
  if (threadTurnState(turn.state) === "open") return true;
  return at <= (turn.lastAt ?? turn.firstAt) + FAILED_LINE_GRACE_MS;
}

/** Whether a turn holds the record's failed line (S20.2 as amended 2026-11-28): a line whose session is known only in a
 * turn of that session, and there by its span; a line written before its run named a session by its time alone. So an
 * earlier session's newest turn, open for good once its run moved on, never takes a later session's line. */
export function turnHoldsFailed(turn: TurnSpan, fact: FailedFact): boolean {
  return (fact.session === null || fact.session === turn.session) && turnSpanHolds(turn, fact.at);
}

/** Where the record's failed lines are drawn. */
export interface RecordFailedPlaces {
  /** by turn key, the one record line drawn after that turn */
  readonly after: ReadonlyMap<string, FailedFact>;
  /** the lines no turn's span holds, which stand as items by their time */
  readonly items: readonly FailedFact[];
}

/** Where the record's failed lines are drawn, over the turns given in their order (S20.2 as amended 2026-11-27 and
 * 2026-11-28). A line belongs to the LATEST turn that holds it (`turnHoldsFailed`: its own session's, by first
 * activity, then the turns' order). A turn that reads `unknown` or `open` (History's service has not said how it
 * ended: for an agent whose ends it does not record, its newest turn is open) draws the first line it holds; a turn
 * that reads `failed` draws History's own line and none of the record's; one cut off, stopped or finished draws none.
 * A line no turn holds stands as an item by its time, unless the last turn before it in its session reads `failed`. */
export function recordFailedPlacesOf(
  turns: readonly TurnSpan[],
  facts: readonly ThreadFact[],
): RecordFailedPlaces {
  const after = new Map<string, FailedFact>();
  const items: FailedFact[] = [];
  const later = (a: { turn: TurnSpan; place: number }, b: { turn: TurnSpan; place: number }) =>
    (a.turn.firstAt ?? 0) - (b.turn.firstAt ?? 0) || a.place - b.place;
  const placed = turns.map((turn, place) => ({ turn, place }));
  const failed = facts
    .map((fact, order) => ({ fact, order }))
    .filter((each): each is { fact: FailedFact; order: number } => each.fact.kind === "failed")
    .sort((a, b) => a.fact.at - b.fact.at || a.order - b.order);
  for (const { fact } of failed) {
    let owner: { turn: TurnSpan; place: number } | null = null;
    for (const each of placed)
      if (turnHoldsFailed(each.turn, fact) && (owner === null || later(each, owner) > 0))
        owner = each;
    if (owner !== null) {
      const state = threadTurnState(owner.turn.state);
      // at most one a turn: the first its span holds
      if ((state === "unknown" || state === "open") && !after.has(owner.turn.key))
        after.set(owner.turn.key, fact);
      continue;
    }
    // no span holds it: an item by its time, unless History's service says the turn before it failed
    let before: { turn: TurnSpan; place: number } | null = null;
    for (const each of placed)
      if (
        each.turn.session === fact.session &&
        each.turn.firstAt !== null &&
        each.turn.firstAt <= fact.at &&
        (before === null || later(each, before) > 0)
      )
        before = each;
    if (before !== null && threadTurnState(before.turn.state) === "failed") continue;
    items.push(fact);
  }
  return { after, items };
}

/** A turn of History's service as the record's failed line reads it. */
export function turnSpanOf(sessionId: string, turn: ConversationTurn): TurnSpan {
  return {
    key: `${sessionId}\u0000${turn.key}`,
    session: sessionId,
    firstAt: turn.first_at,
    lastAt: turn.last_at,
    state: turn.outcome.state,
  };
}

const KNOWN_PARTS: ReadonlySet<string> = new Set(["reply", "request", "compaction", "run"]);

/** A turn's parts this build knows, as the shared view draws them; a part of another kind is passed over. */
export function knownPartsOf(turn: ConversationTurn): readonly TurnPart[] {
  return turn.parts.filter((part) => KNOWN_PARTS.has((part as { kind?: unknown }).kind as string));
}

/** The sides a turn row opens and ends on, as the shared view reads them for the agent's lead: a prompt is yours, its
 * parts the agent's; a turn with no prompt opens on its parts. */
export function turnSidesOf(turn: ConversationTurn): ConversationRowSides {
  const parts = turn.parts.length > 0;
  if (turn.prompt === null)
    return parts ? { first: "agent", last: "agent" } : { first: "none", last: "none" };
  return { first: "person", last: parts ? "agent" : "person" };
}

// ── the whole thread, as data ──

/** One row of the thread as it is drawn, top to bottom. */
export type ThreadFlowItem =
  | {
      readonly kind: "earlier";
      readonly key: string;
      readonly count: number;
      readonly words: string;
    }
  | {
      readonly kind: "honest";
      readonly key: string;
      readonly which: "dropped" | "not-held";
      readonly words: string;
    }
  | { readonly kind: "cleared"; readonly key: string; readonly words: string }
  | {
      readonly kind: "hello";
      readonly key: string;
      readonly face: { readonly seed: number; readonly status: SparkStatus };
      readonly words: string;
      readonly starters: readonly Starter[];
    }
  | { readonly kind: "conversation"; readonly key: string; readonly words: string }
  | { readonly kind: "day"; readonly key: string; readonly words: string }
  | {
      readonly kind: "prompt";
      readonly key: string;
      readonly session: string;
      readonly turn: string;
      readonly text: string;
      /** the say it is (S20.1), else null: words typed in the terminal, drawn as the view's own bubble */
      readonly say: string | null;
      readonly chips: readonly ComposeSayChip[];
      readonly receipt: ThreadReceipt | null;
    }
  | {
      readonly kind: "omitted";
      readonly key: string;
      readonly session: string;
      readonly turn: string;
      readonly count: number;
      readonly words: string;
      readonly lead: boolean;
    }
  | {
      readonly kind: "answer";
      readonly key: string;
      readonly session: string;
      readonly turn: string;
      readonly row: string;
      readonly lead: boolean;
    }
  | {
      readonly kind: "run";
      readonly key: string;
      readonly session: string;
      readonly turn: string;
      /** null: the line is hidden (no tool left to count) */
      readonly words: string | null;
      readonly first: number;
      readonly last: number;
      /** its pictures and videos, drawn under its line */
      readonly media: number;
      readonly lead: boolean;
    }
  | {
      readonly kind: "compaction";
      readonly key: string;
      readonly session: string;
      readonly turn: string;
      readonly words: string;
      readonly lead: boolean;
    }
  | {
      readonly kind: "failed";
      readonly key: string;
      /** History's service said the turn failed, or the record did while the service said nothing */
      readonly from: "history" | "record";
      readonly words: string;
    }
  | {
      readonly kind: "say";
      readonly key: string;
      readonly text: string;
      readonly chips: readonly ComposeSayChip[];
      readonly receipt: ThreadReceipt | null;
    }
  | {
      readonly kind: "act";
      readonly key: string;
      readonly what: string;
      readonly words: string;
      readonly crew: string | null;
      readonly lead: boolean;
    }
  | {
      readonly kind: "thinking";
      readonly key: string;
      readonly words: string;
      readonly lead: boolean;
    }
  | { readonly kind: "catching-up"; readonly key: string; readonly words: string };

export interface ThreadFlowInput {
  readonly entry: SparkEntry;
  readonly reading: TranscriptReading;
  readonly spine: ThreadSpine;
  readonly facts: readonly ThreadFact[];
  /** each session's turns as the view holds them, oldest first */
  readonly turns: ReadonlyMap<string, readonly ConversationTurn[]>;
  /** the view keeps what it holds while History's service reads again (HR-D5) */
  readonly catchingUp?: boolean | undefined;
  /** the window's clock, epoch ms, for the day lines */
  readonly now: number;
  readonly locale?: string | undefined;
  /** the hello's starters, filled from this Mac; absent, the ruled ones */
  readonly starters?: readonly Starter[] | undefined;
}

/** The shared view's own placement, handed in (S10.3): its rows and the rows its lead draws on. */
export interface ThreadPlacement {
  rowsOf(input: ConversationRowsInput): readonly ConversationRowRef[];
  leadsOf(
    rows: readonly ConversationRowRef[],
    sideOf: (row: ConversationRowRef) => ConversationRowSides,
  ): ReadonlySet<string>;
}

/** Whether the spark's own run works now: Thinking… stands at the foot, from its board row (TH-Q2 (a)). */
/** Whether History's service does not hold some of the spark's conversation, by the record (the not-held line's
 * reading, the flow's and the thread's top alike): a record that names no run, or a run whose lines name no session
 * that is not the live one. Only a conversation whose lines are read says what History holds of it: folded, an
 * earlier one is not read (vf-chat.1's review, finding 1). */
export function notHeldOf(
  entry: SparkEntry,
  reading: Extract<TranscriptReading, { readonly state: "ready" }>,
  spine: ThreadSpine,
): boolean {
  const live = entry.run?.alive === true ? entry.run.runtimeRunId : null;
  return (
    reading.runs.length === 0 ||
    spine.conversations.some(
      (conversation) => conversation.read && conversation.unbound.some((run) => run !== live),
    )
  );
}

export function sparkWorking(entry: SparkEntry): boolean {
  return entry.awake && entry.run?.alive === true && entry.run.status === "working";
}

/** Whether a conversation of the record other than the latest began at or after `since` (epoch ms): the spine lists
 * every conversation, folded too (S20.4 as amended 2026-11-28). After a clear, the cleared line stands only while none
 * did: the next conversation after it has had its first reply once another began, and the line never comes back at the
 * start of a later one. `threadTopOf` and `threadFlowOf` read it alike. */
export function laterConversationSince(spine: ThreadSpine, since: number): boolean {
  return spine.conversations
    .slice(0, -1)
    .some((conversation) => lineTime(conversation.startedAt) >= since);
}

/** Whether a turn of the chain holds a reply at or after `since` (epoch ms): a reply row's own time, else its turn's. */
function replyAtOrAfter(
  chain: readonly string[],
  turns: ReadonlyMap<string, readonly ConversationTurn[]>,
  since: number,
): boolean {
  return chain.some((session) =>
    (turns.get(session) ?? []).some((turn) =>
      knownPartsOf(turn).some(
        (part) => part.kind === "reply" && (part.row.at ?? turn.first_at ?? since) >= since,
      ),
    ),
  );
}

/** The thread, top to bottom, as data (S20.4's `flow`). The top holds what stands once at the thread's top: the
 * earlier conversations' row, the line for a part of VibeField's own lines that failed its check, the cleared line
 * (HR-D30), the line for a conversation History does not hold, and the hello. Then the shared view's rows, each
 * expanded as it draws them, with VibeField's facts in its slots, and the foot. */
export function threadFlowOf(
  input: ThreadFlowInput,
  place: ThreadPlacement,
): readonly ThreadFlowItem[] {
  const { entry, reading, spine, facts, turns, now, locale } = input;
  if (reading.state !== "ready") return [];
  const name = entry.spark.name;
  const says = saysOf(facts);
  const turnOf = new Map<string, ConversationTurn>();
  const prompts: PromptFacts[] = [];
  const spans: TurnSpan[] = [];
  for (const session of spine.chain)
    for (const turn of turns.get(session) ?? []) {
      const key = `${session}\u0000${turn.key}`;
      turnOf.set(key, turn);
      spans.push(turnSpanOf(session, turn));
      const prompt = promptFactsOf(session, turn);
      if (prompt !== null) prompts.push(prompt);
    }
  const matched = ownPromptOf(prompts, says);
  const failedPlaces = recordFailedPlacesOf(spans, facts);
  const items = threadItemsOf(facts, matched, failedPlaces.items);
  const itemOf = new Map(items.map((item) => [item.key, item]));
  const working = sparkWorking(entry);
  const catchingUp = input.catchingUp === true;
  const rows = place.rowsOf({
    sessions: spine.chain.map((sessionId) => ({
      sessionId,
      turns: (turns.get(sessionId) ?? []).map((turn) => ({
        key: turn.key,
        first_at: turn.first_at,
      })),
    })),
    items,
    dayOf: (at) => new Date(at).toDateString(),
    tail: working || catchingUp,
  });
  const bodyOf = (row: ConversationRowRef): ConversationTurn | undefined =>
    turnOf.get(`${row.sessionId ?? ""}\u0000${row.turnKey ?? ""}`);
  const leads = place.leadsOf(rows, (row) => {
    switch (row.kind) {
      case "turn": {
        const turn = bodyOf(row);
        return turn === undefined ? { first: "agent", last: "agent" } : turnSidesOf(turn);
      }
      case "item": {
        const side = itemOf.get(row.itemKey ?? "")?.side ?? "none";
        return { first: side, last: side };
      }
      case "tail":
        return { first: "agent", last: "agent" };
      default:
        return { first: "none", last: "none" };
    }
  });

  const flow: ThreadFlowItem[] = [];
  // ── the top ──
  if (spine.hidden > 0)
    flow.push({
      kind: "earlier",
      key: "earlier",
      count: spine.hidden,
      words: FLOW_WORDS.earlier(spine.hidden),
    });
  if (reading.dropped > 0)
    flow.push({ kind: "honest", key: "dropped", which: "dropped", words: FLOW_WORDS.dropped });
  const clearedAt = entry.spark.historyClearedAt ?? null;
  const cleared =
    clearedAt !== null &&
    !laterConversationSince(spine, lineTime(clearedAt)) &&
    !replyAtOrAfter(spine.chain, turns, lineTime(clearedAt));
  if (cleared && clearedAt !== null)
    flow.push({
      kind: "cleared",
      key: "cleared",
      words: THREAD_WORDS.cleared(name, dateWords(lineTime(clearedAt), locale)),
    });
  const isNew = sparkIsNew(entry);
  if (
    !isNew &&
    clearedAt === null &&
    notHeldOf(entry, reading, spine) &&
    !replyAtOrAfter(spine.chain, turns, Number.NEGATIVE_INFINITY)
  )
    flow.push({
      kind: "honest",
      key: "not-held",
      which: "not-held",
      words: THREAD_WORDS.notHeld(name),
    });
  const spoken =
    says.length > 0 ||
    spine.chain.some((session) =>
      (turns.get(session) ?? []).some(
        (turn) => turn.prompt !== null || knownPartsOf(turn).some((part) => part.kind === "reply"),
      ),
    );
  if (isNew && !spoken)
    flow.push({
      kind: "hello",
      key: "hello",
      face: { seed: entry.spark.face.seed, status: entry.status },
      words: helloWords(name),
      starters: input.starters ?? STARTERS,
    });

  // ── the rows ──
  const many =
    new Set(spine.chain.map((session) => spine.conversationOf.get(session)?.index)).size > 1;
  let before: string | null = null;
  for (const row of rows) {
    switch (row.kind) {
      case "boundary": {
        const after = row.sessionId ?? "";
        const opens = spine.conversationOf.get(after);
        const was = before === null ? undefined : spine.conversationOf.get(before);
        // a conversation's opening line: between two conversations, and at the top once the earlier ones are open
        if (opens !== undefined && (was === undefined ? many : was.index !== opens.index))
          flow.push({
            kind: "conversation",
            key: row.key,
            words: FLOW_WORDS.conversation(dateWords(lineTime(opens.startedAt), locale)),
          });
        before = after;
        break;
      }
      case "day": {
        const turn = bodyOf(row);
        const at = turn?.first_at ?? null;
        if (at !== null) flow.push({ kind: "day", key: row.key, words: dayWords(at, now, locale) });
        break;
      }
      case "turn": {
        const turn = bodyOf(row);
        if (turn === undefined) break;
        const session = row.sessionId ?? "";
        const prompt = promptFactsOf(session, turn);
        if (prompt !== null) {
          const say = matched.get(prompt.key) ?? null;
          flow.push({
            kind: "prompt",
            key: row.key,
            session,
            turn: turn.key,
            text: prompt.text,
            say: say?.key ?? null,
            chips: say?.chips ?? [],
            receipt: receiptData(say?.receipt ?? null),
          });
        }
        let lead = leads.has(row.key);
        const take = (): boolean => {
          const was = lead;
          lead = false;
          return was;
        };
        if (turn.parts_omitted > 0)
          flow.push({
            kind: "omitted",
            key: `omitted:${session}:${turn.key}`,
            session,
            turn: turn.key,
            count: turn.parts_omitted,
            words: THREAD_VIEW_WORDS.omittedParts(turn.parts_omitted),
            lead: take(),
          });
        for (const part of knownPartsOf(turn)) {
          switch (part.kind) {
            case "reply":
              flow.push({
                kind: "answer",
                key: `answer:${session}:${part.row.timeline_id}`,
                session,
                turn: turn.key,
                row: part.row.timeline_id,
                lead: take(),
              });
              break;
            case "run":
              flow.push({
                kind: "run",
                key: `run:${session}:${turn.key}:${part.run.first_ordinal}`,
                session,
                turn: turn.key,
                words: usedToolsWords(part.run),
                first: part.run.first_ordinal,
                last: part.run.last_ordinal,
                media: part.run.media.length + part.run.media_omitted,
                lead: take(),
              });
              break;
            case "compaction":
              flow.push({
                kind: "compaction",
                key: `compaction:${session}:${part.row.timeline_id}`,
                session,
                turn: turn.key,
                words: THREAD_WORDS.compaction(name),
                lead: take(),
              });
              break;
            default:
              // a request draws no line in the thread: the needs-you card holds an ask
              break;
          }
        }
        const outcome = threadOutcomeWords(turn.outcome, name);
        if (outcome !== null)
          flow.push({
            kind: "failed",
            key: `failed:${session}:${turn.key}`,
            from: "history",
            words: outcome,
          });
        const record = failedPlaces.after.get(`${session}\u0000${turn.key}`);
        if (record !== undefined)
          flow.push({ kind: "failed", key: record.key, from: "record", words: record.words });
        break;
      }
      case "item": {
        const item = itemOf.get(row.itemKey ?? "");
        if (item === undefined) break;
        if (item.kind === "failed")
          flow.push({ kind: "failed", key: item.key, from: "record", words: item.words });
        else if (item.kind === "say")
          flow.push({
            kind: "say",
            key: item.key,
            text: item.text,
            chips: item.chips,
            receipt: receiptData(item.receipt),
          });
        else
          flow.push({
            kind: "act",
            key: item.key,
            what: item.what,
            words: item.words,
            crew: item.crew,
            lead: leads.has(row.key),
          });
        break;
      }
      case "tail":
        if (catchingUp)
          flow.push({ kind: "catching-up", key: "tail", words: THREAD_WORDS.catchingUp });
        else
          flow.push({
            kind: "thinking",
            key: "tail",
            words: FLOW_WORDS.thinking,
            lead: leads.has(row.key),
          });
        break;
    }
  }
  return flow;
}
