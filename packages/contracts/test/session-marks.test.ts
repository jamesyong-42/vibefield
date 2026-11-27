import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/registries";
import {
  INDEX_SESSION_ID_MAX_BYTES,
  IndexNativeSessionId,
  isIndexSessionId,
  readSessionMarksLine,
  SESSION_MARKS_FORMAT,
  SESSION_MARKS_KINDS,
  SESSION_MARKS_LINE_VERSION,
  SessionMarkLine,
  SessionMarksHead,
  SessionMarksKnownLine,
  SessionMarksLine,
  SessionTombLine,
} from "../src/session-marks";

// HR-V1 (2026-11-26) — the marks record (session-marks.ts): its three kinds of line, read tolerantly, and its place
// beside the enrollment record. What fieldd writes, signs, chains and folds is fieldd's (`session-marks.test.ts` there);
// these hold the shapes both sides parse (EL9).

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

describe("the marks record's place (S14.1)", () => {
  it("sits beside the enrollment record, its key beside it, both under the index's folder", () => {
    expect(LAYOUT.INDEX_MARKS_FILE).toEqual(["index", "marks.jsonl"]);
    expect(LAYOUT.INDEX_MARKS_KEY_FILE).toEqual(["index", "marks.key"]);
    expect(LAYOUT.INDEX_MARKS_FILE.slice(0, -1)).toEqual([...LAYOUT.INDEX_DIR]);
    expect(LAYOUT.INDEX_MARKS_KEY_FILE.slice(0, -1)).toEqual([...LAYOUT.INDEX_DIR]);
    expect(LAYOUT.INDEX_ENROLLMENT_FILE.slice(0, -1)).toEqual([...LAYOUT.INDEX_DIR]);
    // never inside the auth folder fieldd empties after every daemon start
    expect(LAYOUT.INDEX_MARKS_KEY_FILE.slice(0, -1)).not.toEqual([...LAYOUT.INDEX_AUTH_DIR]);
  });
});

describe("a marks line (S14.1)", () => {
  it("reads each kind this build knows from its fixture, and names exactly three", () => {
    expect(SESSION_MARKS_KINDS).toEqual(["head", "mark", "tomb"]);
    const kinds = ["head", "mark", "tomb"].map((name) => {
      const read = readSessionMarksLine(fixture(`session-marks.${name}`));
      return read.state === "known" ? read.line.kind : read.state;
    });
    expect(kinds).toEqual(["head", "mark", "tomb"]);
    expect([SESSION_MARKS_FORMAT, SESSION_MARKS_LINE_VERSION]).toEqual([1, 1]);
  });

  it("names the file's format in its head", () => {
    const head = SessionMarksHead.parse(fixture("session-marks.head"));
    expect([head.seq, head.format]).toEqual([1, SESSION_MARKS_FORMAT]);
  });

  it("keeps a mark's agent, session, run, folder, set and spark, with the reserved root absent", () => {
    const mark = SessionMarkLine.parse(fixture("session-marks.mark"));
    expect([mark.agent, mark.set, mark.spark, mark.learned]).toEqual([
      "codex",
      "native",
      "sp-abc123",
      "change",
    ]);
    expect(mark.run).toBe("run-01JDQ81X4C");
    expect(mark.root).toBeUndefined();
  });

  it("reads a mark that carries the reserved root, an absolute path, and refuses a `~` form", () => {
    const base = fixture("session-marks.mark");
    expect(SessionMarkLine.parse({ ...base, root: "/srv/agents/claude" }).root).toBe(
      "/srv/agents/claude",
    );
    expect(SessionMarkLine.safeParse({ ...base, root: "~/.claude" }).success).toBe(false);
  });

  it("reads a mark with only what S14.1 requires: no run, folder, set or spark", () => {
    const { run, cwd, set, spark, ...bare } = fixture("session-marks.mark");
    expect([run, cwd, set, spark].every((value) => value !== undefined)).toBe(true);
    const read = readSessionMarksLine(bare);
    expect(read.state === "known" && read.line.kind).toBe("mark");
  });

  it("keeps a tomb's bulk and the store its clear deletes", () => {
    const tomb = SessionTombLine.parse(fixture("session-marks.tomb"));
    expect([tomb.bulk, tomb.store, tomb.learned, tomb.set]).toEqual([
      "ran:claude-code",
      "here-claude-code",
      "cleared",
      "native",
    ]);
  });

  it("still reads a tomb whose writer named no store", () => {
    const { store, ...older } = fixture("session-marks.tomb");
    expect(store).toBe("here-claude-code");
    const read = readSessionMarksLine(older);
    expect(read.state === "known" && read.line.kind === "tomb" && read.line.store).toBeUndefined();
  });

  it("skips a kind this build does not know, keeping the line's head for the chain", () => {
    const raw = fixture("session-marks.unknown-kind");
    const read = readSessionMarksLine(raw);
    expect(read.state).toBe("unknown");
    expect(read.state === "unknown" && [read.line.kind, read.line.seq, read.line.mac]).toEqual([
      "note",
      5,
      raw.mac,
    ]);
    // the union of known kinds does not take it
    expect(SessionMarksKnownLine.safeParse(raw).success).toBe(false);
    // HR-V1 (mend 2, 2026-11-26): a kind longer than any this build names still holds its place (S14.1 item 4)
    const longer = { ...raw, kind: "n".repeat(33) };
    const read33 = readSessionMarksLine(longer);
    expect(read33.state).toBe("unknown");
    expect(
      read33.state === "unknown" && [read33.line.kind, read33.line.seq, read33.line.mac],
    ).toEqual([longer.kind, 5, raw.mac]);
  });

  // HR-V1 (mend, 2026-11-26): this case said "invalid, never unknown". A line whose MAC verifies was written by fieldd,
  // never forged, and an `invalid` sets the file aside with every later line, its tombs included. So a known kind
  // whose body this build cannot read is skipped as an unknown kind is, its head kept for the chain. (Mend 2, the same
  // day: its `v` and `at` are body too. A line holds its place by its kind, seq and mac alone, S14.1 item 4.)
  it("reads a known kind whose body this build cannot read as unknown, its head kept for the chain", () => {
    const { session, ...noSession } = fixture("session-marks.mark");
    expect(session).toBeDefined();
    const { at, ...noAt } = fixture("session-marks.mark");
    expect(at).toBeDefined();
    const cases: [string, Record<string, unknown>][] = [
      ["a mark with no session", noSession],
      [
        "a mark whose session the grammar refuses",
        { ...fixture("session-marks.mark"), session: "x/y" },
      ],
      ["a head of a format below 1", { ...fixture("session-marks.head"), format: 0 }],
      ["a mark with no at", noAt],
      ["a mark of line version 0", { ...fixture("session-marks.mark"), v: 0 }],
      ["a mark whose at is a number", { ...fixture("session-marks.mark"), at: 1764136862000 }],
    ];
    for (const [name, raw] of cases) {
      const read = readSessionMarksLine(raw);
      expect(read.state, name).toBe("unknown");
      expect(
        read.state === "unknown" && [read.line.kind, read.line.seq, read.line.mac],
        name,
      ).toEqual([raw.kind, raw.seq, raw.mac]);
    }
  });

  it("calls invalid only a line whose own head does not read", () => {
    // no signature, or none of the right length
    const { mac, ...unsigned } = fixture("session-marks.mark");
    expect(mac).toBeDefined();
    expect(readSessionMarksLine(unsigned).state).toBe("invalid");
    expect(readSessionMarksLine({ ...fixture("session-marks.head"), mac: "abc" }).state).toBe(
      "invalid",
    );
    // no place in the file
    expect(readSessionMarksLine({ ...fixture("session-marks.tomb"), seq: 0 }).state).toBe(
      "invalid",
    );
    // no kind
    const { kind, ...kindless } = fixture("session-marks.tomb");
    expect(kind).toBe("tomb");
    expect(readSessionMarksLine(kindless).state).toBe("invalid");
    // no line at all
    expect(readSessionMarksLine("not a line").state).toBe("invalid");
  });

  it("keeps a field this build does not know through a parse and a write", () => {
    for (const name of ["head", "mark", "tomb"]) {
      const raw = { ...fixture(`session-marks.${name}`), later: { kept: true } };
      const read = readSessionMarksLine(raw);
      if (read.state !== "known") throw new Error(`${name} did not read`);
      expect(JSON.parse(JSON.stringify(read.line))).toEqual(raw);
    }
    expect(SessionMarksLine.parse(fixture("session-marks.unknown-kind"))).toEqual(
      fixture("session-marks.unknown-kind"),
    );
  });

  it("keeps learned OPEN: a word a newer build writes still reads", () => {
    const read = readSessionMarksLine({ ...fixture("session-marks.mark"), learned: "missed" });
    expect(read.state === "known" && read.line.kind === "mark" && read.line.learned).toBe("missed");
  });
});

describe("the index grammar for an agent's own session id (S1 rule 9; S14.2)", () => {
  it("admits 1 to 256 bytes with no `/` and no NUL, counted in bytes, never characters", () => {
    expect(INDEX_SESSION_ID_MAX_BYTES).toBe(256);
    expect(isIndexSessionId("9b1d4c3e-2f6a-4b8e-9c1d-7a5e3f2b1c0d")).toBe(true);
    expect(isIndexSessionId("a".repeat(256))).toBe(true);
    expect(isIndexSessionId("a".repeat(257))).toBe(false);
    expect(isIndexSessionId("")).toBe(false);
    expect(isIndexSessionId("a/b")).toBe(false);
    expect(isIndexSessionId("a\0b")).toBe(false);
    // 86 three-byte characters are 258 bytes
    expect(isIndexSessionId("…".repeat(85))).toBe(true);
    expect(isIndexSessionId("…".repeat(86))).toBe(false);
  });

  // HR-V1 (mend, 2026-11-26): such a line read `invalid` here; it reads `unknown` now, skipped with the chain intact.
  it("is never a mark's: a session id the grammar refuses makes no mark and no tomb", () => {
    expect(IndexNativeSessionId.safeParse("x/y").success).toBe(false);
    for (const name of ["mark", "tomb"]) {
      const base = fixture(`session-marks.${name}`);
      const read = readSessionMarksLine({ ...base, session: "../escape" });
      expect(read.state, name).toBe("unknown");
      expect(read.state === "unknown" && read.line.seq, name).toBe(base.seq);
    }
  });
});
