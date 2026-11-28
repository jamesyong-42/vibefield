/**
 * HR-V5 — Chat's thread drawn by the shared view (`chat/ThreadConversation.tsx`, S10, S19.3, S20; DESIGN.md §8
 * "Chat's thread"): the conversation read from History's service over the chain the record's spine names, with what
 * VibeField draws in the view's places. Mounted over the room's own conversation fixture (`createConversationDemo`),
 * never a copy of the view.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentFieldRow, SparkSummary, SparkTranscriptRun } from "@vibefield/contracts";
import type { ConversationTurn } from "@vibefield/rosetta-protocol";
import type { ConversationLatest } from "@vibefield/rosetta-room/conversation";
import { createConversationDemo } from "@vibefield/rosetta-room/fixtures";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type SparkEntry, sparkEntriesOf } from "../src/chat/spark-status";
import { ThreadConversation } from "../src/chat/ThreadConversation";
import { type ThreadFact, threadFactsOf } from "../src/chat/thread-facts";
import { ThreadBook, threadTopOf } from "../src/chat/thread-host";
import { ThreadCatchingUp } from "../src/chat/thread-slots";
import { threadSpineOf } from "../src/chat/thread-spine";
import { THREAD_WORDS } from "../src/chat/thread-words";
import { type TranscriptReading, transcriptReadingOf } from "../src/chat/transcript-port";
import { standConversationLayout } from "./conversation-layout";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));
const line = (name: string, over: Record<string, unknown> = {}) => ({
  ...fixture(`spark-transcript-line.${name}`),
  ...over,
});

const NOW = Date.UTC(2025, 9, 1, 12, 0, 0);
const AT = new Date(NOW - 60 * 60_000).toISOString();
const RUN: SparkTranscriptRun = { runtimeRunId: "run-01", startedAt: AT, fresh: true };

function entry(
  over: {
    spark?: Partial<SparkSummary>;
    row?: Partial<AgentFieldRow> | null;
    /** a spark that has never started: no session of its own */
    unstarted?: boolean;
  } = {},
): SparkEntry {
  const full: SparkSummary = {
    id: "sp-9q2wloft1",
    name: "Vela",
    face: { seed: 4242 },
    agent: "claude",
    profiles: ["this-mac"],
    thinksUnder: "this-mac",
    folder: "/f/vela",
    createdAt: AT,
    updatedAt: AT,
    turnedAt: AT,
    session: { runtimeRunId: RUN.runtimeRunId, terminalSessionId: "pty-1", live: true },
    ...over.spark,
  };
  const { session: _session, ...unstarted } = full;
  const spark: SparkSummary = over.unstarted === true ? unstarted : full;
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
    turnedAt: AT,
    ...over.row,
  };
  const made = sparkEntriesOf([spark], over.row === null ? [] : [row], { items: [] })[0];
  if (made === undefined) throw new Error("no entry");
  return made;
}

let host: HTMLElement | null = null;
let root: Root | null = null;
let unlay: (() => void) | null = null;

beforeEach(() => {
  unlay = standConversationLayout();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  unlay?.();
  unlay = null;
});

async function settle(): Promise<void> {
  for (let round = 0; round < 8; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(node: ReactElement): Promise<void> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  await settle();
}

const $ = (selector: string) => host?.querySelector<HTMLElement>(selector) ?? null;
const $$ = (selector: string) => [...(host?.querySelectorAll<HTMLElement>(selector) ?? [])];
const text = () => host?.textContent?.replace(/\s+/gu, " ") ?? "";

/** The record as the window reads it, and the thread's facts and spine over it. */
function threadOf(lines: Record<string, unknown>[], who: SparkEntry = entry()) {
  const reading: TranscriptReading = transcriptReadingOf(
    [RUN],
    new Map([[RUN.runtimeRunId, lines]]),
  );
  const live = who.run?.alive === true ? who.run.runtimeRunId : null;
  const spine = threadSpineOf(reading, false, live);
  const facts: readonly ThreadFact[] = threadFactsOf({ entry: who, reading, spine });
  return { reading, spine, facts };
}

const sessionLine = (seq: number, session: string) => line("session", { seq, at: AT, session });

/** The demo's turns of one session, oldest first, as the view reads them. */
async function turnsOf(
  demo: ReturnType<typeof createConversationDemo>,
  session: string,
): Promise<readonly ConversationTurn[]> {
  const client = await demo.sessionPort.open(session);
  const page = await client.turns(session, { limit: 50 });
  demo.sessionPort.close(session);
  return page.turns;
}

function promptOf(turn: ConversationTurn): { text: string; at: number } | null {
  const row = turn.prompt;
  if (row === null || row.body.type !== "user" || row.body.text === null || row.at === null)
    return null;
  return {
    text: row.body.text.type === "inline" ? row.body.text.text : row.body.text.preview,
    at: row.at,
  };
}

function Thread({
  demo,
  thread,
  who = entry(),
  working = false,
}: {
  demo: ReturnType<typeof createConversationDemo>;
  thread: ReturnType<typeof threadOf>;
  who?: SparkEntry;
  working?: boolean;
}): ReactElement {
  return (
    <ThreadConversation
      sessionPort={demo.sessionPort}
      assets={demo.assets}
      entry={who}
      reading={thread.reading}
      spine={thread.spine}
      facts={thread.facts}
      now={NOW}
      locale="en-US"
      face={{ seed: 4242, status: "ready" }}
      working={working}
    />
  );
}

describe("Chat's thread reads History's service (HR-V5; DESIGN.md §8 \"The spark's transcript\")", () => {
  it("draws the conversation of the session the record's spine names, read from History's service, never from the record", async () => {
    const demo = createConversationDemo({ turns: 3, seed: 7, now: NOW });
    const turns = await turnsOf(demo, "c1");
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
      // the record's own reply is VibeField's old copy: never drawn
      line("reply", { seq: 3, at: AT, text: "a reply only the record holds" }),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    const view = $(".vf-chat-flow.vf-chat-conv .tr-conv");
    expect(view).not.toBeNull();
    expect(view?.getAttribute("data-conv-state")).toBe("ready");
    expect($$('[data-conv-row="turn"]').length).toBe(turns.length);
    // History's prompts are drawn; the record's reply is not
    const first = turns[0] === undefined ? null : promptOf(turns[0]);
    expect(first).not.toBeNull();
    expect(text()).toContain(first?.text.slice(0, 24) ?? "");
    expect(text()).not.toContain("a reply only the record holds");
  });

  it("draws a prompt Chat sent as your bubble with its receipt, and that say nowhere else (S20.1)", async () => {
    const demo = createConversationDemo({ turns: 3, seed: 7, now: NOW });
    const turns = await turnsOf(demo, "c1");
    const last = turns[turns.length - 1];
    const prompt = last === undefined ? null : promptOf(last);
    if (prompt === null) throw new Error("the demo's newest turn has no prompt");
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
      line("you", {
        seq: 3,
        at: new Date(prompt.at - 30_000).toISOString(),
        text: prompt.text,
        input: "in-3",
        requestId: "say-30000000000",
        state: "queued",
        chips: undefined,
      }),
      line("outcome", {
        seq: 4,
        at: new Date(prompt.at - 1_000).toISOString(),
        of: "in-3",
        state: "delivered",
      }),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    const yours = $$(".vf-chat-you");
    expect(yours).toHaveLength(1);
    expect(yours[0]?.querySelector(".vf-chat-receipt")?.textContent).toBe("Delivered");
    // it stands as the turn's prompt, not as an item of its own
    expect(yours[0]?.closest('[data-conv-row="turn"]')).not.toBeNull();
    expect($('[data-conv-row="item"] .vf-chat-you')).toBeNull();
  });

  it("stands a say History does not hold yet at its time as your bubble, and an act as VibeField's own line", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
      line("you", {
        seq: 3,
        at: new Date(NOW + 60_000).toISOString(),
        text: "words no prompt holds yet",
        input: "in-3",
        requestId: "say-30000000000",
        state: "queued",
        chips: undefined,
      }),
      line("act", { seq: 4, at: new Date(NOW + 120_000).toISOString() }),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    expect($('[data-conv-row="item"] .vf-chat-you')?.textContent).toContain(
      "words no prompt holds yet",
    );
    expect($('[data-conv-row="item"] [data-row="act"]')).not.toBeNull();
  });

  it("says Thinking… at the foot while the spark's own run works, and nothing there while it is idle", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
    ]);
    await mount(<Thread demo={demo} thread={thread} working />);
    expect($('[data-conv-row="tail"] [data-row="thinking"]')?.textContent).toContain("Thinking…");
    act(() => root?.render(<Thread demo={demo} thread={thread} />));
    await settle();
    expect($('[data-conv-row="tail"]')).toBeNull();
  });

  it("says Not available, both lines and Try again, for a History service too old to read a conversation by its turns (HR-D5)", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    demo.unsupported();
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    expect($(".tr-conv")?.getAttribute("data-conv-state")).toBe("unavailable");
    expect(text()).toContain(THREAD_WORDS.unavailable("Vela"));
    expect(text()).toContain(THREAD_WORDS.restarting);
    expect($('[data-act="retry"]')?.textContent).toBe(THREAD_WORDS.tryAgain);
    // the living mark at 60 over it, at rest: a service too old to read by turns has no work moving (HG-L1)
    const marks = $$(".vf-chat-unavailable > .vf-chat-mark img");
    expect(marks.map((mark) => mark.getAttribute("width"))).toEqual(["60", "60"]);
    expect(
      $(".vf-chat-unavailable > .vf-chat-mark .vf-history-mark")?.hasAttribute("data-resting"),
    ).toBe(true);
  });

  it("says Catching up… beside the living mark at 36, moving while History's service reads again (HR-D5)", async () => {
    await mount(<ThreadCatchingUp />);
    const line = $(".vf-chat-catching-up");
    expect(line?.textContent).toBe(THREAD_WORDS.catchingUp);
    const marks = $$(".vf-chat-catching-up > .vf-chat-mark img");
    expect(marks.map((mark) => mark.getAttribute("width"))).toEqual(["36", "36"]);
    expect(
      $(".vf-chat-catching-up > .vf-chat-mark .vf-history-mark")?.hasAttribute("data-resting"),
    ).toBe(false);
  });

  it("is never blank: a spark that worked with nothing History holds says so at its top, and a new spark says hello", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    // a run that names no session, not the live one: History holds nothing of it
    await mount(
      <Thread
        demo={demo}
        thread={threadOf([line("run", { seq: 1, at: AT, runtimeRunId: "run-00", fresh: true })])}
        who={entry({ row: { alive: false } })}
      />,
    );
    expect($('[data-row="honest"][data-honest="not-held"]')?.textContent).toBe(
      THREAD_WORDS.notHeld("Vela"),
    );
    act(() => root?.unmount());
    host?.remove();
    const fresh = entry({ spark: { turnedAt: null }, row: null, unstarted: true });
    await mount(<Thread demo={demo} thread={threadOf([], fresh)} who={fresh} />);
    expect($('[data-row="hello"]')).not.toBeNull();
  });
});

describe("the lines at the thread's top, over the reading the window holds (threadTopOf)", () => {
  it("folded, an earlier conversation not read is behind the row, and says nothing of what History holds", () => {
    // 2026-11-27 (vf-chat.1's review, finding 1, in the product's own top lines): folded, the reader holds the latest
    // conversation's lines alone, so an earlier one's runs name no session; read as unbound, they said "isn't in
    // History" at a new conversation's start, though History holds it
    const earlier: SparkTranscriptRun = {
      runtimeRunId: "run-00",
      startedAt: new Date(NOW - 3 * 60 * 60_000).toISOString(),
      fresh: true,
    };
    const reading = transcriptReadingOf(
      [earlier, RUN],
      new Map([
        [
          RUN.runtimeRunId,
          [
            line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
            sessionLine(2, "c2"),
          ],
        ],
      ]),
    );
    const who = entry({ row: { status: "working" } });
    const spine = threadSpineOf(reading, false, RUN.runtimeRunId);
    const facts = threadFactsOf({ entry: who, reading, spine });
    // the view has told the new conversation's first turn: its prompt, no reply yet
    const latest = {
      sessionId: "c2",
      turnKey: "t-1",
      firstAt: NOW - 30_000,
      replies: 0,
      lastReplyOrdinal: null,
      outcome: { state: "open" },
      running: true,
    } as unknown as ConversationLatest;
    const lines = threadTopOf({ entry: who, reading, spine, facts, latest });
    expect(lines.map((top) => top.line)).toEqual(["earlier"]);
    expect(lines[0]?.count).toBe(1);
  });

  it("after a clear, a later conversation does not start under the cleared line, with no view or one (S20.4 as amended 2026-11-28)", () => {
    // vf-chat.2 review 2, finding 4 (its case C): two conversations after the clear, folded, the later one live with no
    // reply yet. The line said the earlier conversations were cleared at the later one's start, beside "Earlier
    // conversations (1)", which holds a conversation that was not cleared
    const clearedAt = new Date(NOW - 5 * 60 * 60_000).toISOString();
    const second: SparkTranscriptRun = {
      runtimeRunId: "run-02",
      startedAt: new Date(NOW - 3 * 60 * 60_000).toISOString(),
      fresh: true,
    };
    const third: SparkTranscriptRun = {
      runtimeRunId: "run-03",
      startedAt: new Date(NOW - 60_000).toISOString(),
      fresh: true,
    };
    const who = entry({
      spark: {
        historyClearedAt: clearedAt,
        session: { runtimeRunId: third.runtimeRunId, terminalSessionId: "pty-3", live: true },
      },
      row: { runtimeRunId: third.runtimeRunId, status: "working" },
    });
    const thirdLines = (named: boolean) => [
      line("run", { seq: 1, at: third.startedAt, runtimeRunId: third.runtimeRunId, fresh: true }),
      ...(named ? [sessionLine(2, "c3")] : []),
    ];
    const latest = {
      sessionId: "c3",
      turnKey: "t-1",
      firstAt: NOW - 30_000,
      replies: 0,
      lastReplyOrdinal: null,
      outcome: { state: "open" },
      running: true,
    } as unknown as ConversationLatest;
    const topOf = (runs: readonly SparkTranscriptRun[], named: boolean) => {
      const reading = transcriptReadingOf(runs, new Map([[third.runtimeRunId, thirdLines(named)]]));
      const spine = threadSpineOf(reading, false, third.runtimeRunId);
      expect(spine.chain).toEqual(named ? ["c3"] : []);
      const facts = threadFactsOf({ entry: who, reading, spine });
      return threadTopOf({ entry: who, reading, spine, facts, latest: named ? latest : null }).map(
        (top) => top.line,
      );
    };
    // no view (its run names no session yet), and the view on its first turn with no reply
    expect(topOf([second, third], false)).toEqual(["earlier"]);
    expect(topOf([second, third], true)).toEqual(["earlier"]);
    // with the one conversation after the clear, the line stands while it holds no reply
    expect(topOf([third], false)).toEqual(["cleared"]);
    expect(topOf([third], true)).toEqual(["cleared"]);
  });
});

describe("the record's failed line, over the turns the view drew (S20.2 as amended 2026-11-27)", () => {
  const CHAIN = ["c1"];
  const failed = (at: number): ThreadFact => ({
    kind: "failed",
    key: `failed:run-01:${at}`,
    at,
    side: "none",
    words: "Vela couldn't finish — what happened is in Vela's terminal",
    session: "c1",
  });
  const turn = (key: string, firstAt: number, lastAt: number, state = "unknown", index = 0) => ({
    sessionId: "c1",
    turnKey: key,
    index,
    outcome: { state } as ConversationTurn["outcome"],
    tools: 0,
    mcp: [],
    firstAt,
    lastAt,
  });

  // 2026-11-27 (vf-chat.1's review, finding 2; S20.2 amended): this drew a line two spans hold after the FIRST of
  // them; the seam gives it to the later turn alone
  it("draws a line two turns' spans hold once, after the later of them", () => {
    const book = new ThreadBook();
    const first = turn("t-1", 1_000, 10_000);
    const second = turn("t-2", 9_000, 20_000, "unknown", 1);
    const facts = [failed(9_500)];
    book.noteTurn(first);
    book.noteTurn(second);
    expect(book.failedAfter(first, CHAIN, facts)).toEqual([]);
    expect(book.failedAfter(second, CHAIN, facts).map((fact) => fact.at)).toEqual([9_500]);
  });

  it("draws the line after the newest turn, still open, of an agent whose ends History does not record", () => {
    const book = new ThreadBook();
    const open = turn("t-1", 1_000, 2_000, "open");
    book.noteTurn(open);
    expect(book.failedAfter(open, CHAIN, [failed(60_000)]).map((fact) => fact.at)).toEqual([
      60_000,
    ]);
  });

  it("draws nothing after a turn whose end History's service says", () => {
    const book = new ThreadBook();
    const ended = turn("t-1", 1_000, 10_000, "failed");
    book.noteTurn(ended);
    expect(book.failedAfter(ended, CHAIN, [failed(5_000)])).toEqual([]);
    // a line written past its span stands as nothing either: History's own line said it
    expect(book.failedPlaces(CHAIN, [failed(30_000)]).items).toEqual([]);
  });

  it("places a line no drawn span holds as an item, once a turn at or before it is drawn", () => {
    const book = new ThreadBook();
    const late = failed(30_000);
    const early = failed(500);
    book.noteTurn(turn("t-1", 1_000, 10_000));
    const places = book.failedPlaces(CHAIN, [early, late]);
    expect(places.items.map((fact) => fact.at)).toEqual([30_000]);
    expect([...places.after.keys()]).toEqual([]);
  });
});
