/**
 * HR-V5 (2026-11-27; S20.1, S20.2) — the thread's facts and the two rules the phone is held to. Says, acts and a
 * failed turn come from the record; reply, tool, gap, a turn's start and end and words typed in the terminal never
 * do. A prompt is VibeField's by its words and its time, pairs nearest first, each matched once (build question 29, ruled 2026-11-26). The
 * record's failed line is drawn after the turn whose span holds it while that turn reads `unknown` or `open`, the
 * later turn's where two spans hold it, at most one a turn; a line no span holds stands as an item by its time (S20.2
 * as amended 2026-11-27).
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentFieldRow, SparkSummary, SparkTranscriptRun } from "@vibefield/contracts";
import type { ConversationTurn } from "@vibefield/rosetta-protocol";
import { describe, expect, it } from "vitest";
import { type SparkEntry, sparkEntriesOf } from "../src/chat/spark-status";
import {
  FAILED_LINE_GRACE_MS,
  type FailedFact,
  heldPromptFactsOf,
  ownPromptOf,
  PROMPT_MATCH_MS,
  type PromptFacts,
  promptFactsOf,
  promptWords,
  recordFailedPlacesOf,
  type SayFact,
  saysOf,
  type ThreadFact,
  type TurnSpan,
  threadFactsOf,
  threadItemsOf,
  threadTurnState,
  turnSidesOf,
  turnSpanHolds,
} from "../src/chat/thread-facts";
import { threadSpineOf } from "../src/chat/thread-spine";
import type { PendingSay } from "../src/chat/transcript-items";
import { transcriptReadingOf } from "../src/chat/transcript-port";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));
const line = (name: string, over: Record<string, unknown> = {}) => ({
  ...fixture(`spark-transcript-line.${name}`),
  ...over,
});

const AT = "2026-11-27T10:00:00.000Z";
const RUN: SparkTranscriptRun = { runtimeRunId: "run-01", startedAt: AT, fresh: true };

function entry(
  over: { spark?: Partial<SparkSummary>; row?: Partial<AgentFieldRow> | null } = {},
): SparkEntry {
  const spark: SparkSummary = {
    id: "sp-9q2wloft1",
    name: "Vela",
    face: { seed: 4242 },
    agent: "claude",
    profiles: ["this-mac"],
    thinksUnder: "this-mac",
    folder: "/f/vela",
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: AT,
    turnedAt: "2026-11-02T09:05:00.000Z",
    session: { runtimeRunId: RUN.runtimeRunId, terminalSessionId: "pty-1", live: true },
    ...over.spark,
  };
  const row: AgentFieldRow = {
    runtimeRunId: RUN.runtimeRunId,
    spark: spark.id,
    revision: 1,
    kind: "claude",
    label: "Claude Code",
    tier: "managed",
    device: "dev-1",
    status: "idle",
    statusSince: AT,
    stateChangedAt: AT,
    createdAt: AT,
    alive: true,
    blockers: [],
    turnedAt: "2026-11-02T09:05:00.000Z",
    ...over.row,
  };
  const made = sparkEntriesOf([spark], over.row === null ? [] : [row], { items: [] })[0];
  if (made === undefined) throw new Error("no entry");
  return made;
}

/** The facts of one run's lines, the latest conversation shown. */
function factsOf(lines: Record<string, unknown>[], pending: PendingSay[] = [], who = entry()) {
  const reading = transcriptReadingOf([RUN], new Map([[RUN.runtimeRunId, lines]]));
  return threadFactsOf({ entry: who, reading, spine: threadSpineOf(reading, false), pending });
}

const say = (seq: number, at: string, over: Record<string, unknown> = {}) =>
  line("you", {
    seq,
    at,
    input: `in-${seq}`,
    requestId: `say-${seq}0000000000`,
    state: "queued",
    chips: undefined,
    ...over,
  });

describe("the thread's facts (S20.2)", () => {
  it("takes your words from Chat, VibeField's acts and a failed turn, and nothing else of the record", () => {
    const facts = factsOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      say(2, "2026-11-27T10:00:10.000Z", { text: "Fix it" }),
      line("you-terminal", { seq: 3, at: "2026-11-27T10:00:20.000Z" }),
      line("turn", { seq: 4, at: "2026-11-27T10:00:21.000Z" }),
      line("tool", { seq: 5, at: "2026-11-27T10:00:22.000Z" }),
      line("reply", { seq: 6, at: "2026-11-27T10:00:23.000Z" }),
      line("gap", { seq: 7, at: "2026-11-27T10:00:24.000Z" }),
      line("turn", { seq: 8, at: "2026-11-27T10:00:25.000Z", edge: "end" }),
      line("act", { seq: 9, at: "2026-11-27T10:00:26.000Z" }),
      line("turn", { seq: 10, at: "2026-11-27T10:00:27.000Z", edge: "failed" }),
      line("session", { seq: 11, at: "2026-11-27T10:00:28.000Z" }),
      line("turn", { seq: 12, at: "2026-11-27T10:00:29.000Z", edge: "failed" }),
    ]);
    // 2026-11-27 (S20.2 amended): a failed line leads nothing (it draws no face) and names its run's session
    expect(facts.map((fact) => [fact.kind, fact.key, fact.side])).toEqual([
      ["say", "say:run-01:2", "person"],
      ["act", "act:run-01:9", "agent"],
      ["failed", "failed:run-01:10", "none"],
      ["failed", "failed:run-01:12", "none"],
    ]);
    expect(facts[2]).toMatchObject({
      words: "Vela couldn't finish — what happened is in Vela's terminal",
      session: null,
    });
    expect(facts[3]).toMatchObject({
      session: fixture("spark-transcript-line.session").session,
    });
  });

  it("reads a say's receipt from the record's latest outcome, its delivery time from its delivered one", () => {
    const facts = saysOf(
      factsOf([
        say(2, "2026-11-27T10:00:10.000Z", { text: "one", input: "in-a" }),
        line("outcome", { seq: 3, at: "2026-11-27T10:00:11.000Z", of: "in-a", state: "waiting" }),
        line("outcome", { seq: 4, at: "2026-11-27T10:00:30.000Z", of: "in-a", state: "delivered" }),
        say(5, "2026-11-27T10:01:00.000Z", { text: "two", input: "in-b", state: "waking" }),
      ]),
    );
    expect(facts[0]).toMatchObject({
      state: "delivered",
      deliveredAt: Date.parse("2026-11-27T10:00:30.000Z"),
      anchor: Date.parse("2026-11-27T10:00:30.000Z"),
      receipt: null,
    });
    expect(facts[1]).toMatchObject({
      state: "waking",
      deliveredAt: null,
      anchor: Date.parse("2026-11-27T10:01:00.000Z"),
      receipt: { words: "Waking Vela…" },
    });
  });

  it("says Delivered under the last say alone", () => {
    const facts = saysOf(
      factsOf([
        say(2, "2026-11-27T10:00:10.000Z", { text: "one", state: "delivered" }),
        say(3, "2026-11-27T10:00:20.000Z", { text: "two", state: "delivered" }),
      ]),
    );
    expect(facts.map((fact) => fact.receipt)).toEqual([null, { words: "Delivered" }]);
  });

  it("holds this window's sends the record does not show yet, and lets go one it shows", () => {
    const facts = saysOf(
      factsOf(
        [say(2, "2026-11-27T10:00:10.000Z", { requestId: "say-shown00001" })],
        [
          { requestId: "say-shown00001", text: "shown", chips: [], at: AT, state: "queued" },
          {
            requestId: "say-next000001",
            text: "and then",
            chips: [],
            at: "2026-11-27T10:05:00.000Z",
          },
        ],
      ),
    );
    expect(facts.map((fact) => [fact.key, fact.pending, fact.receipt])).toEqual([
      ["say:run-01:2", false, { words: "Queued" }],
      ["pending:say-next000001", true, null],
    ]);
  });

  it("holds this window's first send to a spark whose record names no run yet (a new spark's first words)", () => {
    const reading = transcriptReadingOf([], new Map());
    const facts = saysOf(
      threadFactsOf({
        entry: entry(),
        reading,
        spine: threadSpineOf(reading, false),
        pending: [
          { requestId: "say-first00001", text: "hello", chips: [], at: AT, state: "queued" },
        ],
      }),
    );
    expect(facts.map((fact) => [fact.key, fact.pending, fact.text])).toEqual([
      ["pending:say-first00001", true, "hello"],
    ]);
  });

  it("says a crew's latest words where its first line stood", () => {
    const facts = factsOf([
      line("act-crew", { seq: 2, at: "2026-11-27T10:00:10.000Z", text: "Started 1 agent" }),
      line("act", { seq: 3, at: "2026-11-27T10:00:20.000Z" }),
      line("act-crew", { seq: 4, at: "2026-11-27T10:00:30.000Z" }),
    ]);
    expect(facts.map((fact) => [fact.key, fact.at, fact.kind === "act" ? fact.words : ""])).toEqual(
      [
        [
          "act:crew:cr-4f1c2a9e0b7d3c61",
          Date.parse("2026-11-27T10:00:10.000Z"),
          "Started 4 agents · Opus 5.5 · high",
        ],
        [
          "act:run-01:3",
          Date.parse("2026-11-27T10:00:20.000Z"),
          "Vela told you: the build is green",
        ],
      ],
    );
  });
});

// ── the prompt rule ──

const sayFact = (
  key: string,
  text: string,
  at: number,
  deliveredAt: number | null = null,
): SayFact => ({
  kind: "say",
  key,
  at,
  side: "person",
  text,
  chips: [],
  state: undefined,
  deliveredAt,
  anchor: deliveredAt ?? at,
  receipt: null,
  pending: false,
});
const prompt = (key: string, text: string, at: number | null): PromptFacts => ({ key, text, at });
const T0 = Date.parse(AT);

describe("the prompt rule (S20.1; build question 29, ruled 2026-11-26): words and time, nearest first, each once", () => {
  it("compares words with a paste's wrapper taken off and every run of whitespace one space", () => {
    expect(
      promptWords('<pasted_content id="d2c1">\nRead  the\ttest\n</pasted_content id="d2c1">'),
    ).toBe("Read the test");
    expect(promptWords("  Read\n\nthe   test ")).toBe("Read the test");
    // a wrapper that does not hold the whole prompt is words
    expect(promptWords('before <pasted_content id="x">\nhi\n</pasted_content>')).toBe(
      'before <pasted_content id="x"> hi </pasted_content>',
    );
    const matched = ownPromptOf(
      [
        prompt(
          "t:s1:a",
          '<pasted_content id="d2c1">\nRead the\n  test\n</pasted_content id="d2c1">',
          T0 + 5_000,
        ),
      ],
      [sayFact("say:r:2", "Read the test", T0)],
    );
    expect(matched.get("t:s1:a")?.key).toBe("say:r:2");
  });

  it("matches within two minutes of the say's delivery, else of its own time, and no further", () => {
    const delivered = sayFact("say:r:2", "go", T0, T0 + 60_000);
    expect(ownPromptOf([prompt("p", "go", T0 + 60_000 + PROMPT_MATCH_MS)], [delivered]).size).toBe(
      1,
    );
    expect(
      ownPromptOf([prompt("p", "go", T0 + 60_000 + PROMPT_MATCH_MS + 1)], [delivered]).size,
    ).toBe(0);
    const sent = sayFact("say:r:3", "go", T0);
    expect(ownPromptOf([prompt("p", "go", T0 - PROMPT_MATCH_MS)], [sent]).size).toBe(1);
    expect(ownPromptOf([prompt("p", "go", T0 - PROMPT_MATCH_MS - 1)], [sent]).size).toBe(0);
  });

  it("takes the nearest pair first: the same short words typed in the terminal never take Chat's receipt", () => {
    // typed at T0 - 30 s, sent from Chat at T0 and its prompt began T0 + 2 s
    const typed = prompt("t:s1:typed", "yes", T0 - 30_000);
    const chats = prompt("t:s1:chat", "yes", T0 + 2_000);
    const matched = ownPromptOf([typed, chats], [sayFact("say:r:2", "yes", T0)]);
    expect([...matched].map(([key, fact]) => [key, fact.key])).toEqual([["t:s1:chat", "say:r:2"]]);
  });

  it("gives a tie to the older prompt, and matches a say once and a prompt once", () => {
    const older = prompt("t:s1:older", "ok", T0 - 10_000);
    const newer = prompt("t:s1:newer", "ok", T0 + 10_000);
    const one = ownPromptOf([newer, older], [sayFact("say:r:2", "ok", T0)]);
    expect([...one.keys()]).toEqual(["t:s1:older"]);
    const two = ownPromptOf(
      [newer, older],
      [sayFact("say:r:2", "ok", T0), sayFact("say:r:3", "ok", T0 + 12_000)],
    );
    expect(new Map([...two].map(([key, fact]) => [key, fact.key]))).toEqual(
      new Map([
        ["t:s1:newer", "say:r:3"],
        ["t:s1:older", "say:r:2"],
      ]),
    );
  });

  it("never matches a prompt with no time or no words", () => {
    expect(ownPromptOf([prompt("p", "go", null)], [sayFact("s", "go", T0)]).size).toBe(0);
    expect(ownPromptOf([prompt("p", "   ", T0)], [sayFact("s", " ", T0)]).size).toBe(0);
  });

  // 2026-11-27 (vf-chat.1's review, finding 3; S20.1 amended):a prompt History keeps as a member (over
  // 32 KiB) was matched by its 2 KiB preview's equality, which never held, so a long say stood twice in the thread
  it("matches a stored member's preview by its start, its last character dropped, under the same time rule", () => {
    const long = `${"Here is the build log. ".repeat(100)}And the end.`;
    // cut inside a word, as a byte bound cuts it: its last character may be half a character
    const member = (at: number): PromptFacts => ({
      key: "t:s1:m",
      text: long.slice(0, 2_047),
      at,
      preview: true,
    });
    const said = sayFact("say:r:2", long, T0);
    expect(ownPromptOf([member(T0 + 1_000)], [said]).get("t:s1:m")?.key).toBe("say:r:2");
    expect(ownPromptOf([member(T0 + PROMPT_MATCH_MS + 1)], [said]).size).toBe(0);
    // words that only begin the same are no match unless the prompt's words are a preview
    const { preview: _cut, ...inline } = member(T0 + 1_000);
    expect(ownPromptOf([inline], [said]).size).toBe(0);
    // another say whose words do not begin with the preview's takes nothing
    expect(ownPromptOf([member(T0 + 1_000)], [sayFact("say:r:3", "Here is", T0)]).size).toBe(0);
    // a preview cut inside a paste wrapper matches nothing: the wrapper is only taken off a whole prompt
    const wrapped = {
      ...member(T0 + 1_000),
      text: `<pasted_content id="p1">\n${long.slice(0, 2_000)}`,
    };
    expect(ownPromptOf([wrapped], [said]).size).toBe(0);
  });

  it("leaves the matched says out of the items, keeps the rest and every act, and places only a failed line no span holds", () => {
    const facts: ThreadFact[] = [
      sayFact("say:r:2", "go", T0),
      sayFact("say:r:3", "and", T0 + 1),
      {
        kind: "act",
        key: "act:r:4",
        at: T0 + 2,
        side: "agent",
        what: "wake",
        words: "w",
        crew: null,
      },
      { kind: "failed", key: "failed:r:5", at: T0 + 3, side: "none", words: "f", session: "s1" },
      { kind: "failed", key: "failed:r:6", at: T0 + 4, side: "none", words: "f", session: "s1" },
    ];
    const matched = new Map([["t:s1:a", facts[0] as SayFact]]);
    expect(threadItemsOf(facts, matched).map((item) => item.key)).toEqual(["say:r:3", "act:r:4"]);
    // 2026-11-27 (S20.2 amended): a failed line no turn's span holds stands as an item by its time
    expect(threadItemsOf(facts, matched, [facts[4] as FailedFact]).map((item) => item.key)).toEqual(
      ["say:r:3", "act:r:4", "failed:r:6"],
    );
  });
});

// ── a turn ──

const failed = (at: number, session: string | null = "s1"): FailedFact => ({
  kind: "failed",
  key: `failed:r:${at}`,
  at,
  side: "none",
  words: "Vela couldn't finish — what happened is in Vela's terminal",
  session,
});

// 2026-11-27 (vf-chat.1's review, finding 2; S20.2 amended):the line was drawn only while its turn read
// `unknown`, and a row here asserted that a turn reading `open` draws none. For an agent whose ends History's service
// does not record, the turn that just failed is the newest and reads `open`: the thread said nothing until the person
// sent something else. The rows below are the amended rule.
describe("the record's failed line (S20.2 as amended 2026-11-27)", () => {
  const turn = (
    key: string,
    state: string,
    firstAt: number | null = T0,
    lastAt: number | null = T0 + 60_000,
    session = "s1",
  ): TurnSpan => ({ key: `${session}\u0000${key}`, session, firstAt, lastAt, state });
  const afterOf = (turns: TurnSpan[], facts: ThreadFact[]) =>
    [...recordFailedPlacesOf(turns, facts).after].map(([key, fact]) => [key, fact.at]);
  const itemsOf = (turns: TurnSpan[], facts: ThreadFact[]) =>
    recordFailedPlacesOf(turns, facts).items.map((fact) => fact.at);

  it("is drawn after the turn whose span holds it while that turn reads unknown or open, at most one a turn", () => {
    const facts = [failed(T0 + 30_000), failed(T0 + 60_000 + FAILED_LINE_GRACE_MS)];
    expect(afterOf([turn("t", "unknown")], facts)).toEqual([["s1\u0000t", T0 + 30_000]]);
    expect(afterOf([turn("t", "open")], facts)).toEqual([["s1\u0000t", T0 + 30_000]]);
    // the line the turn does not draw stands nowhere: its span held it
    expect(itemsOf([turn("t", "unknown")], facts)).toEqual([]);
  });

  it("an open turn is its session's newest: its span has no upper bound", () => {
    expect(turnSpanHolds(turn("t", "open"), T0 + 3_600_000)).toBe(true);
    expect(turnSpanHolds(turn("t", "unknown"), T0 + 60_000 + FAILED_LINE_GRACE_MS + 1)).toBe(false);
    expect(afterOf([turn("t", "open")], [failed(T0 + 3_600_000)])).toEqual([
      ["s1\u0000t", T0 + 3_600_000],
    ]);
  });

  it("a line two spans hold is the later turn's alone", () => {
    const first = turn("t-1", "unknown", T0, T0 + 10_000);
    const second = turn("t-2", "unknown", T0 + 9_000, T0 + 20_000);
    expect(afterOf([first, second], [failed(T0 + 9_500)])).toEqual([["s1\u0000t-2", T0 + 9_500]]);
    // the later turn's state decides: one History says finished draws none, and the earlier one does not take it
    const finished = turn("t-2", "finished", T0 + 9_000, T0 + 20_000);
    expect(afterOf([first, finished], [failed(T0 + 9_500)])).toEqual([]);
    expect(itemsOf([first, finished], [failed(T0 + 9_500)])).toEqual([]);
  });

  it("is never drawn for a turn History says failed, cut off, stopped or finished", () => {
    for (const state of ["failed", "finished", "stopped", "cut_off"]) {
      expect(afterOf([turn("t", state)], [failed(T0 + 1)]), state).toEqual([]);
      expect(itemsOf([turn("t", state)], [failed(T0 + 1)]), state).toEqual([]);
    }
  });

  it("reads a state this build does not know as unknown", () => {
    expect(threadTurnState("teleported")).toBe("unknown");
    expect(afterOf([turn("t", "teleported")], [failed(T0 + 1)])).toHaveLength(1);
  });

  it("a line no span holds stands as an item by its time, unless the last turn before it in its session failed", () => {
    // before any row of its turn (a crash at its start), and after a closed span
    const unknown = turn("t-1", "unknown", T0, T0 + 10_000);
    expect(itemsOf([unknown], [failed(T0 - 1), failed(T0 + 60_000)])).toEqual([
      T0 - 1,
      T0 + 60_000,
    ]);
    const failedTurn = turn("t-1", "failed", T0, T0 + 10_000);
    expect(itemsOf([failedTurn], [failed(T0 + 60_000)])).toEqual([]);
    // the turn before it is another session's: it is an item still
    expect(itemsOf([failedTurn], [failed(T0 + 60_000, "s2")])).toEqual([T0 + 60_000]);
    // a line of a run that names no session yet: no turn is before it in its session
    expect(itemsOf([failedTurn], [failed(T0 + 60_000, null)])).toEqual([T0 + 60_000]);
  });

  it("is held by no turn with no time", () => {
    expect(turnSpanHolds(turn("t", "unknown", null, null), T0)).toBe(false);
    expect(itemsOf([turn("t", "unknown", null, null)], [failed(T0)])).toEqual([T0]);
  });

  it("a turn holds only its own session's line, and a line that names no session by its time alone (S20.2 as amended 2026-11-28)", () => {
    // a run that went A then B: A's newest turn reads `open` for good (an agent whose ends History's service does not
    // record), B's two turns finished, and the record failed between them. The line is B's: an item by its time,
    // never drawn after A's open turn far up the thread
    const a = turn("a-1", "open", T0, T0 + 10_000, "sA");
    const b1 = turn("b-1", "finished", T0 + 60_000, T0 + 90_000, "sB");
    const b2 = turn("b-2", "finished", T0 + 180_000, T0 + 200_000, "sB");
    expect(afterOf([a, b1, b2], [failed(T0 + 120_000, "sB")])).toEqual([]);
    expect(itemsOf([a, b1, b2], [failed(T0 + 120_000, "sB")])).toEqual([T0 + 120_000]);
    // A's own line is A's
    expect(afterOf([a, b1, b2], [failed(T0 + 120_000, "sA")])).toEqual([
      ["sA\u0000a-1", T0 + 120_000],
    ]);
    // a line written before its run named a session: by time, as before
    expect(afterOf([a, b1, b2], [failed(T0 + 120_000, null)])).toEqual([
      ["sA\u0000a-1", T0 + 120_000],
    ]);
  });
});

describe("a turn's prompt and its sides", () => {
  const base = {
    session_id: "s1",
    first_ordinal: 1,
    last_ordinal: 2,
    parts_omitted: 0,
    tools: 0,
    mcp: [],
    kinds: [],
    thoughts: 0,
    failed: 0,
    running: 0,
    first_at: T0,
    last_at: T0,
    outcome: { state: "finished", reason: null, at: T0 },
  };
  const userRow = (text: { type: string; text?: string; preview?: string }) =>
    ({ timeline_id: "t-1", at: T0, body: { type: "user", text, attachments: [] } }) as never;

  it("reads a prompt's words inline, or a stored member's preview, and its row's time", () => {
    const inline = {
      ...base,
      key: "t-1",
      prompt: userRow({ type: "inline", text: "hi" }),
      parts: [],
    } as ConversationTurn;
    expect(promptFactsOf("s1", inline)).toEqual({ key: "t:s1:t-1", text: "hi", at: T0 });
    const member = {
      ...base,
      key: "t-2",
      prompt: userRow({ type: "member", preview: "a long paste…" }),
      parts: [],
    } as ConversationTurn;
    // 2026-11-27 (S20.1 amended): the preview is marked so, and a whole text held is read in its place
    expect(promptFactsOf("s1", member)).toEqual({
      key: "t:s1:t-2",
      text: "a long paste…",
      at: T0,
      preview: true,
    });
    expect(promptFactsOf("s1", member, "a long paste, whole")).toEqual({
      key: "t:s1:t-2",
      text: "a long paste, whole",
      at: T0,
    });
    // as the shared view hands the host a prompt: its preview until it has read the whole, the whole after
    const row = member.prompt as NonNullable<ConversationTurn["prompt"]>;
    const handed = { sessionId: "s1", turnKey: "t-2", row, at: T0 };
    expect(heldPromptFactsOf({ ...handed, text: "a long paste…" }).preview).toBe(true);
    expect(heldPromptFactsOf({ ...handed, text: "a long paste, whole" })).toEqual({
      key: "t:s1:t-2",
      text: "a long paste, whole",
      at: T0,
    });
    expect(
      promptFactsOf("s1", { ...base, key: "t-3", prompt: null, parts: [] } as ConversationTurn),
    ).toBeNull();
  });

  it("opens on the prompt's side and ends on its parts', as the shared view reads a turn", () => {
    const reply = { kind: "reply", row: {} } as never;
    expect(
      turnSidesOf({
        ...base,
        key: "a",
        prompt: userRow({ type: "inline", text: "x" }),
        parts: [reply],
      } as ConversationTurn),
    ).toEqual({
      first: "person",
      last: "agent",
    });
    expect(
      turnSidesOf({
        ...base,
        key: "b",
        prompt: userRow({ type: "inline", text: "x" }),
        parts: [],
      } as ConversationTurn),
    ).toEqual({
      first: "person",
      last: "person",
    });
    expect(
      turnSidesOf({ ...base, key: "c", prompt: null, parts: [reply] } as ConversationTurn),
    ).toEqual({
      first: "agent",
      last: "agent",
    });
    expect(turnSidesOf({ ...base, key: "d", prompt: null, parts: [] } as ConversationTurn)).toEqual(
      {
        first: "none",
        last: "none",
      },
    );
  });
});
