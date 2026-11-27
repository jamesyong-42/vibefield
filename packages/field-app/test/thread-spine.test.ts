/**
 * HR-V5 (2026-11-27; S17 item 3) — the thread's spine: conversations are fresh runs; a conversation's chain is its
 * runs' `session` lines by their time, then seq, then the run's place, the LAST occurrence of an id kept, so the
 * session it is in now is the chain's last; the earlier conversations hide behind one row, counted only where they
 * hold a session; a live run whose lines name no session is pending.
 */

import type { SparkTranscriptRun } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { EMPTY_SPINE, threadSpineOf } from "../src/chat/thread-spine";
import { type TranscriptReading, transcriptReadingOf } from "../src/chat/transcript-port";

const MAC = "a".repeat(64);
const run = (runtimeRunId: string, startedAt: string, fresh: boolean): SparkTranscriptRun => ({
  runtimeRunId,
  startedAt,
  fresh,
});
const runLine = (r: SparkTranscriptRun, seq = 1) => ({
  v: 1,
  seq,
  mac: MAC,
  kind: "run",
  at: r.startedAt,
  runtimeRunId: r.runtimeRunId,
  fresh: r.fresh,
});
const session = (seq: number, at: string, id: string) => ({
  v: 1,
  seq,
  mac: MAC,
  kind: "session",
  at,
  session: id,
});

function reading(runs: SparkTranscriptRun[], raw: Record<string, unknown[]>): TranscriptReading {
  return transcriptReadingOf(runs, new Map(Object.entries(raw)));
}

const A = run("run-a", "2026-11-27T09:00:00.000Z", true);
const B = run("run-b", "2026-11-27T10:00:00.000Z", false);
const C = run("run-c", "2026-11-27T11:00:00.000Z", true);

describe("the thread's spine (S17 item 3)", () => {
  it("reads nothing before the record is ready", () => {
    expect(threadSpineOf({ state: "reading" }, false)).toBe(EMPTY_SPINE);
    expect(threadSpineOf({ state: "unreadable", reason: "no" }, true, "run-a")).toBe(EMPTY_SPINE);
  });

  it("names each session a run moved to, in the order it moved: a /clear adds one in the same run", () => {
    const spine = threadSpineOf(
      reading([A], {
        "run-a": [
          runLine(A),
          session(2, "2026-11-27T09:00:01.000Z", "s1"),
          session(3, "2026-11-27T09:30:00.000Z", "s2"),
        ],
      }),
      false,
    );
    expect(spine.chain).toEqual(["s1", "s2"]);
    expect(spine.conversations).toHaveLength(1);
  });

  it("keeps the LAST occurrence: a run that went A, B, A reads [B, A], A the live one", () => {
    const spine = threadSpineOf(
      reading([A], {
        "run-a": [
          runLine(A),
          session(2, "2026-11-27T09:00:01.000Z", "sa"),
          session(3, "2026-11-27T09:10:00.000Z", "sb"),
          session(4, "2026-11-27T09:20:00.000Z", "sa"),
        ],
      }),
      false,
    );
    expect(spine.chain).toEqual(["sb", "sa"]);
    expect(spine.chain.at(-1)).toBe("sa");
  });

  it("orders by the time of the move over the order the lines are held (a session attached later, S17 item 5)", () => {
    const spine = threadSpineOf(
      reading([A], {
        "run-a": [
          runLine(A),
          session(2, "2026-11-27T09:20:00.000Z", "s-now"),
          // written later, at the time the session first moved
          session(3, "2026-11-27T09:01:00.000Z", "s-attached"),
        ],
      }),
      false,
    );
    expect(spine.chain).toEqual(["s-attached", "s-now"]);
  });

  it("breaks a tie of times by seq, then by the run's place", () => {
    const same = "2026-11-27T10:30:00.000Z";
    const spine = threadSpineOf(
      reading([A, B], {
        "run-a": [runLine(A), session(2, same, "s-a2"), session(3, same, "s-a3")],
        "run-b": [runLine(B), session(2, same, "s-b2")],
      }),
      false,
    );
    expect(spine.chain).toEqual(["s-a2", "s-b2", "s-a3"]);
  });

  it("names a session a resume holds again once: two runs of one conversation", () => {
    const spine = threadSpineOf(
      reading([A, B], {
        "run-a": [runLine(A), session(2, "2026-11-27T09:00:01.000Z", "s1")],
        "run-b": [runLine(B), session(2, "2026-11-27T10:00:01.000Z", "s1")],
      }),
      false,
    );
    expect(spine.chain).toEqual(["s1"]);
    expect(spine.runs).toEqual(["run-a", "run-b"]);
  });

  it("shows the latest conversation and hides the earlier ones behind one row, then opens them", () => {
    const raw = {
      "run-a": [runLine(A), session(2, "2026-11-27T09:00:01.000Z", "s1")],
      "run-b": [runLine(B), session(2, "2026-11-27T10:00:01.000Z", "s2")],
      "run-c": [runLine(C), session(2, "2026-11-27T11:00:01.000Z", "s3")],
    };
    const folded = threadSpineOf(reading([A, B, C], raw), false);
    expect(folded.chain).toEqual(["s3"]);
    expect(folded.hidden).toBe(1);
    expect(folded.runs).toEqual(["run-c"]);
    const opened = threadSpineOf(reading([A, B, C], raw), true);
    expect(opened.chain).toEqual(["s1", "s2", "s3"]);
    expect(opened.hidden).toBe(0);
    expect(opened.conversationOf.get("s2")).toEqual({ index: 0, startedAt: A.startedAt });
    expect(opened.conversationOf.get("s3")).toEqual({ index: 1, startedAt: C.startedAt });
  });

  it("counts no earlier conversation that names no session: History's service holds nothing of it to draw", () => {
    const spine = threadSpineOf(
      reading([A, C], {
        "run-a": [runLine(A)],
        "run-c": [runLine(C), session(2, "2026-11-27T11:00:01.000Z", "s3")],
      }),
      false,
    );
    expect(spine.hidden).toBe(0);
    expect(spine.conversations[0]?.unbound).toEqual(["run-a"]);
  });

  it("stands a session two conversations name in the later one alone", () => {
    const spine = threadSpineOf(
      reading([A, C], {
        "run-a": [
          runLine(A),
          session(2, "2026-11-27T09:00:01.000Z", "s1"),
          session(3, "2026-11-27T09:05:00.000Z", "s0"),
        ],
        "run-c": [runLine(C), session(2, "2026-11-27T11:00:01.000Z", "s1")],
      }),
      true,
    );
    expect(spine.chain).toEqual(["s0", "s1"]);
    expect(spine.conversationOf.get("s1")?.index).toBe(1);
  });

  it("reads a live run whose lines name no session as pending, and nothing else", () => {
    const raw = {
      "run-a": [runLine(A), session(2, "2026-11-27T09:00:01.000Z", "s1")],
      "run-b": [runLine(B)],
    };
    expect(threadSpineOf(reading([A, B], raw), false, "run-b").pending).toBe(true);
    expect(threadSpineOf(reading([A, B], raw), false, "run-a").pending).toBe(false);
    expect(threadSpineOf(reading([A, B], raw), false).pending).toBe(false);
    expect(threadSpineOf(reading([A, B], raw), false, "run-z").pending).toBe(false);
  });

  it("reads a time that does not parse as 0, as the record's other times are read", () => {
    const spine = threadSpineOf(
      reading([A], {
        "run-a": [
          runLine(A),
          session(2, "2026-11-27T09:00:01.000Z", "s-later"),
          session(3, "not a time", "s-zero"),
        ],
      }),
      false,
    );
    expect(spine.chain).toEqual(["s-zero", "s-later"]);
  });

  it("skips what this build does not read, and holds an empty record as no conversation", () => {
    const empty = threadSpineOf(reading([], {}), false);
    expect(empty.chain).toEqual([]);
    expect(empty.conversations).toEqual([]);
    const odd = threadSpineOf(
      reading([A], {
        "run-a": [runLine(A), { v: 1, seq: 2, mac: MAC, kind: "session", at: A.startedAt }],
      }),
      false,
    );
    expect(odd.chain).toEqual([]);
  });
});
