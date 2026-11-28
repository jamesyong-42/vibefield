import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG,
  type AgentSessionSummary,
  bulkIdOf,
  type CallerContext,
  type IndexCatalogSession,
  type Principal,
  type SessionTombFacts,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { HistoryBulks } from "../src/history-bulks";
import { admitHistoryWindow, ClearedSessions, liveRunsOver } from "../src/history-doors";
import type { BulkRecordPort, MarksPort, StoreClientPort } from "../src/history-ports";
import { RpcCallError } from "../src/native-link";
import { recordEnv, testRecord } from "./index-record-fixture";

// HR-V4 (vh-6, 2026-11-28; S16, S15.7) — History's doors, wired: who they answer (EL7), the runs live now by the bulk
// their session belongs to (`LiveRunsPort` over the runtime), a cleared session's NOT_FOUND, and the bulks' answers
// over the REAL record's model. The daemon registers the four doors, `index.clear` and a profile's delete with
// `admitHistoryWindow` first; their audit is the daemon's `audit.required` around each clear (the booted rows of
// `rosettad-daemon.test.ts` read the ledger). No agent id literal: the rows' agents are the catalog's own.

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ctx = (
  principal: Principal,
  more: Partial<Omit<CallerContext, "principal">> = {},
): CallerContext => ({ principal, transport: "ws-loopback", receivedAt: 0, ...more });

const WINDOW = ctx({ kind: "local-token", tokenId: "t1", scopes: ["index.manage"] } as Principal, {
  clientKind: "renderer",
});
const SHELL = ctx({ kind: "shell-main" } as Principal);
const REFUSED: Array<[string, CallerContext]> = [
  ["a plugin", ctx({ kind: "plugin", pluginId: "p", scopes: ["index.manage"] } as never)],
  ["an MCP agent", ctx({ kind: "mcp-agent", sessionId: "run-1", scopes: [] } as Principal)],
  [
    "a phone",
    ctx({ kind: "tailnet", login: "me@example.com", self: true } as Principal, {
      clientKind: "ios",
    }),
  ],
  ["a guest", ctx({ kind: "tailnet-guest", login: "x@y.z" } as Principal)],
  ["a peer daemon", ctx({ kind: "peer-fieldd", deviceId: "dev-b" } as Principal)],
  [
    "a peer daemon carrying a window's call",
    ctx(
      { kind: "peer-fieldd", deviceId: "dev-b" } as Principal,
      {
        onBehalfOf: { clientKind: "renderer", deviceId: "dev-a" },
      } as never,
    ),
  ],
  [
    "a local token a renderer did not present",
    ctx({ kind: "local-token", tokenId: "t2", scopes: ["index.manage"] } as Principal, {
      clientKind: "plugin-worker",
    }),
  ],
];
/** every clear, and the two reads, that `admitHistoryWindow` guards in the daemon */
const DOORS = [
  "index.bulks.clear",
  "index.clear",
  "compose.sparks.history.clear",
  "agents.profileSets.delete",
  "index.bulks",
  "compose.sparks.history",
];

const refusedKind = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof RpcCallError ? error.kind : "thrown";
  }
  return undefined;
};

describe("who History's doors answer (EL7, S16's head)", () => {
  it("a desktop window and the shell; a plugin, an MCP agent, a phone, a guest and a peer are refused every clear", () => {
    for (const door of DOORS) {
      expect(
        refusedKind(() => admitHistoryWindow(WINDOW, door)),
        door,
      ).toBeUndefined();
      expect(
        refusedKind(() => admitHistoryWindow(SHELL, door)),
        door,
      ).toBeUndefined();
      for (const [who, caller] of REFUSED)
        expect(
          refusedKind(() => admitHistoryWindow(caller, door)),
          `${who} at ${door}`,
        ).toBe("FORBIDDEN_SCOPE");
    }
  });
});

// ── the runs live now ──

const HOMES = ["/stand-in/user/sparks"];
const SPARK = "sp-0a1b2c3d4e5f6a7b";
/** the catalog's first agent that names a rosetta kind, and that kind (never a literal, R23b) */
const ROW = AGENT_CATALOG.find((row) => row.seams.rosetta?.kind !== undefined)!;
const AGENT = ROW.id;
const KIND = ROW.seams.rosetta!.kind;
const HERE_BULK = bulkIdOf({ of: "ran-here", kind: KIND });

const runRow = (
  runtimeRunId: string,
  over: Partial<AgentSessionSummary> & { cwd?: string } = {},
): AgentSessionSummary => {
  const { cwd, ...rest } = over;
  return {
    sessionId: `native-${runtimeRunId}`,
    kind: AGENT,
    label: "Agent",
    device: "dev-a",
    tier: "managed",
    runtimeRunId,
    runtimeEpoch: 1,
    status: "working",
    observationLevel: "native-hooks",
    createdAt: "2026-11-28T10:00:00.000Z",
    stateChangedAt: "2026-11-28T10:00:00.000Z",
    workspace: { mode: "direct", root: cwd ?? `/stand-in/work/${runtimeRunId}` },
    ...rest,
  } as AgentSessionSummary;
};

describe("LiveRunsPort over the runtime (S15.7, vh-6)", () => {
  function port(
    rows: AgentSessionSummary[],
    opts: { stuck?: Set<string>; settled?: boolean } = {},
  ) {
    const live = new Set(rows.map((row) => row.runtimeRunId));
    const ended: string[] = [];
    const runs = liveRunsOver({
      rows: () => rows,
      isLive: (id) => live.has(id),
      endRun: async (id) => {
        ended.push(id);
        if (opts.stuck?.has(id) !== true) live.delete(id);
      },
      settled: () => opts.settled ?? true,
      homes: HOMES,
      sparks: () => [{ id: SPARK, folder: `${HOMES[0]}/vela` }],
      stopWithinMs: 60,
      pollMs: 5,
    });
    return { runs, live, ended };
  }

  it("places each live run's current session by `placeOf`: a spark's, a crew in a spark's folder, This Mac's, a profile's", () => {
    const rows = [
      runRow("r-spark", { spark: SPARK, cwd: `${HOMES[0]}/vela` }),
      runRow("r-crew", { cwd: `${HOMES[0]}/vela/sub` }),
      runRow("r-here"),
      runRow("r-work", { profileSet: "work", profileId: `${AGENT}:work` }),
    ];
    const { runs, live } = port(rows);
    const ids = (bulk: string) => runs.liveIn(bulk as never).map((run) => run.runtimeRunId);
    expect(ids("sparks")).toEqual(["r-spark", "r-crew"]);
    expect(ids(HERE_BULK)).toEqual(["r-here"]);
    expect(ids("profile:work")).toEqual(["r-work"]);
    // a run that is no longer live is in no bulk
    live.delete("r-here");
    expect(ids(HERE_BULK)).toEqual([]);
  });

  it("stopIn ends each run of the bulk, waits for it to be gone, and names each one left with its spark", async () => {
    const rows = [
      runRow("r-spark", { spark: SPARK, cwd: `${HOMES[0]}/vela` }),
      runRow("r-crew", { cwd: `${HOMES[0]}/vela/sub` }),
      runRow("r-here"),
    ];
    const { runs, ended } = port(rows, { stuck: new Set(["r-crew"]) });
    const answer = await runs.stopIn("sparks");
    expect(ended.sort()).toEqual(["r-crew", "r-spark"]);
    // the crew's run names no spark of its own: the spark whose folder holds its folder
    expect(answer).toEqual({
      stopped: 1,
      remaining: 1,
      left: [{ runtimeRunId: "r-crew", spark: SPARK }],
    });
    // This Mac's run was never asked to stop
    expect(ended).not.toContain("r-here");
  });

  it("says whether this boot's re-attach has settled", () => {
    expect(port([], { settled: false }).runs.settled()).toBe(false);
    expect(port([], { settled: true }).runs.settled()).toBe(true);
  });
});

// ── a cleared session's NOT_FOUND ──

describe("a cleared session's NOT_FOUND says so (S16, the third settle's row)", () => {
  function sessions(rows: IndexCatalogSession[]) {
    const held = new Map(rows.map((row) => [row.sessionId, row]));
    const listeners = new Set<(delta: { upserts: readonly IndexCatalogSession[] }) => void>();
    return {
      held,
      table: {
        get: (id: string) => held.get(id),
        onDelta: (listener: (delta: { upserts: readonly IndexCatalogSession[] }) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      upsert: (row: IndexCatalogSession) => {
        held.set(row.sessionId, row);
        for (const listener of listeners) listener({ upserts: [row] });
      },
    };
  }
  const catalogRow = (sessionId: string, native: string): IndexCatalogSession =>
    ({
      device: "dev-a",
      sessionId,
      nativeSessionId: native,
      provider: AGENT,
    }) as IndexCatalogSession;
  const tomb = (session: string): SessionTombFacts =>
    ({ agent: AGENT, session, bulk: HERE_BULK, store: `here-${KIND}`, at: "x" }) as never;
  const notFound = () => new RpcCallError("NOT_FOUND", "History holds no such session", false);

  it("a standing tomb's session answers NOT_FOUND with {reason: cleared}; any other NOT_FOUND carries no reason", async () => {
    const s = sessions([catalogRow("s-cleared", "nat-1"), catalogRow("s-other", "nat-2")]);
    const tombs: SessionTombFacts[] = [tomb("nat-1")];
    const cleared = new ClearedSessions({ sessions: s.table, tombs: () => tombs });
    const failing = async () => {
      throw notFound();
    };
    await expect(cleared.answer("s-cleared", failing)).rejects.toMatchObject({
      kind: "NOT_FOUND",
      details: { reason: "cleared" },
    });
    const other = await cleared.answer("s-other", failing).catch((error: RpcCallError) => error);
    expect(other).toMatchObject({ kind: "NOT_FOUND" });
    expect((other as RpcCallError).details).toBeUndefined();
    // one the catalog never listed: no reason
    const never = await cleared.answer("s-never", failing).catch((error: RpcCallError) => error);
    expect((never as RpcCallError).details).toBeUndefined();
    // an answer, or another refusal, is untouched
    await expect(cleared.answer("s-cleared", async () => "row")).resolves.toBe("row");
    await expect(
      cleared.answer("s-cleared", async () => {
        throw new RpcCallError("UNAVAILABLE", "down", true, { service: "index" });
      }),
    ).rejects.toMatchObject({ kind: "UNAVAILABLE", details: { service: "index" } });
  });

  it("a session the catalog let go after the clear is still said cleared, from what it last said of it", async () => {
    const s = sessions([]);
    const tombs: SessionTombFacts[] = [];
    const cleared = new ClearedSessions({ sessions: s.table, tombs: () => tombs });
    s.upsert(catalogRow("s-gone", "nat-9"));
    // the clear: the tomb stands, and rosetta's delete reaches the catalog, which drops the row
    tombs.push(tomb("nat-9"));
    s.held.delete("s-gone");
    expect(cleared.reasonOf("s-gone")).toEqual({ reason: "cleared" });
    // a later mark revives it (S14.1): no tomb, no reason
    tombs.length = 0;
    expect(cleared.reasonOf("s-gone")).toBeUndefined();
    cleared.dispose();
  });
});

// ── the bulks over the real record's model (HR-V4, vh-6, 2026-11-28; S15.7 as amended: the try's answers) ──

const AT = "2026-11-28T12:00:00.000Z";
const failure = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: unknown) => error as RpcCallError,
  );

describe("History's bulks over the real record's model (S15.7 as amended, vh-6)", () => {
  /** A written record that keeps the Agent Profile "work": one sign-in root of the catalog's first kind, published
   * and taken. rosetta's list names the profile's store live and read. `refused` is the kinds the daemon refuses now
   * (the record's env), `homes` the sparks' homes the render takes in. */
  function profileWorld() {
    const dir = mkdtempSync(join(tmpdir(), "vf-history-doors-"));
    dirs.push(dir);
    const refused = new Set<string>();
    const homes = [...HOMES];
    const record = testRecord(join(dir, "enrollment.json"), {
      env: () => recordEnv({ homes, refusedKinds: refused }),
      seeded: true,
    });
    record.enrollRoot({
      kind: KIND,
      dataRoot: join(dir, "profiles", "work", "sign-in-1a2b3c4d"),
      set: "work",
    });
    record.publish();
    record.accept();
    const store = record.bulks().find((bulk) => bulk.id === "profile:work")?.store;
    const applied: string[] = [];
    const tombed: string[] = [];
    const deleted: string[] = [];
    const bulks = new HistoryBulks({
      record: {
        ...portOf(record),
        apply: async () => {
          applied.push("apply");
          record.publish();
          return { state: "deferred" };
        },
      },
      client: {
        stores: async () => ({
          format: 2,
          stores:
            store === undefined
              ? []
              : [
                  {
                    name: store,
                    state: "live",
                    named: true,
                    sources: [],
                    sessions: 3,
                    bytes: 3000,
                    canonical_ready: true,
                  },
                ],
          legacy: null,
          split: null,
        }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded outside the record");
        },
        deleteStore: async (name) => {
          deleted.push(name);
          throw new Error("a store was deleted");
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: {
        live: () => [],
        tombs: () => [],
        tombstone: (rows) => {
          tombed.push(...rows.map((row) => row.session));
          return rows.length;
        },
        isMarked: () => false,
      },
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date(AT),
    });
    return { record, bulks, store, refused, homes, applied, tombed, deleted };
  }

  it("a kept profile whose kind the daemon refuses now: its clear is refused reading, retryable, and nothing changes", async () => {
    const w = profileWorld();
    expect(w.store).toBeDefined();
    // read now, the clear's record stands the try
    expect(w.record.wouldPublish("profile:work", [], AT)).toBeUndefined();
    // the kind excused: the profile's store holds a source it takes in by folder that is not read now
    w.refused.add(KIND);
    w.record.publish();
    expect(w.record.wouldPublish("profile:work", [], AT)?.rule).toBe("not-read");
    const error = await failure(w.bulks.clear("profile:work"));
    expect(error).toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "reading" },
    });
    // no tomb, no record applied, no store deleted, the profile's bulk on the store it had
    expect(w.tombed).toEqual([]);
    expect(w.applied).toEqual([]);
    expect(w.deleted).toEqual([]);
    expect(w.record.bulks().find((bulk) => bulk.id === "profile:work")?.store).toBe(w.store);
  });

  function world() {
    const dir = mkdtempSync(join(tmpdir(), "vf-history-doors-"));
    dirs.push(dir);
    const marks: MarksPort = {
      live: () => [],
      tombs: () => [],
      tombstone: () => 0,
      isMarked: () => false,
    };
    const record = testRecord(join(dir, "enrollment.json"), { marks, seeded: true });
    const applied: string[] = [];
    const port: BulkRecordPort = {
      bulks: () => record.bulks(),
      bringIn: (kinds, at) => record.bringIn(kinds, at),
      wouldPublish: (bulk, rows, at, opts) => record.wouldPublish(bulk, rows, at, opts),
      written: () => record.written(),
      clear: (bulk, at) => record.clear(bulk, at),
      endProfile: (set, mode, at) => record.endProfile(set, mode, at),
      apply: async () => {
        record.publish();
        applied.push("apply");
        return { state: "deferred" };
      },
      members: (bulk) => record.members(bulk),
      unfinished: () => record.unfinished(),
    };
    const client: StoreClientPort = {
      stores: async () => ({ format: 2, stores: [], legacy: null, split: null }),
      storeSessions: async () => [],
      reloadEnrollment: async () => {
        throw new Error("reloaded outside the record");
      },
      deleteStore: async () => {
        throw new Error("a store was deleted");
      },
    };
    const bulks = new HistoryBulks({
      record: port,
      client,
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks,
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    return { record, bulks, applied };
  }

  it("a written record with no bulk: clear all has nothing to clear and publishes nothing; a profile's end has no history", async () => {
    const w = world();
    w.record.publish();
    expect(w.record.written()).toBe(true);
    expect(await w.bulks.clearAll()).toEqual({ sessions: 0, bytes: 0 });
    expect(w.applied).toEqual([]);
    await expect(w.bulks.refuseProfileEnd("work")).resolves.toBeUndefined();
    expect(await w.bulks.endProfile("work", "clear")).toEqual({ state: "none" });
  });

  it("a record not written again since it was lost: clear all and a profile's end with its history are refused reading", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-history-doors-"));
    dirs.push(dir);
    // a lost record (no file) is not seeded and not written: `written()` is false
    const lost = testRecord(join(dir, "enrollment.json"));
    expect(lost.written()).toBe(false);
    const bulks = new HistoryBulks({
      record: { ...portOf(lost) },
      client: {
        stores: async () => ({ format: 2, stores: [], legacy: null, split: null }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded");
        },
        deleteStore: async () => {
          throw new Error("deleted");
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: { live: () => [], tombs: () => [], tombstone: () => 0, isMarked: () => false },
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    const reading = {
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "reading" },
    };
    await expect(bulks.clearAll()).rejects.toMatchObject(reading);
    await expect(bulks.refuseProfileEnd("work")).rejects.toMatchObject(reading);
  });

  it("a split in progress refuses a profile's end with its history before anything: splitting", async () => {
    const w = world();
    w.record.publish();
    const bulks = new HistoryBulks({
      record: portOf(w.record),
      client: {
        stores: async () =>
          ({
            format: 2,
            stores: [],
            legacy: null,
            split: { state: "running" },
          }) as never,
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded");
        },
        deleteStore: async () => {
          throw new Error("deleted");
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: { live: () => [], tombs: () => [], tombstone: () => 0, isMarked: () => false },
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    await expect(bulks.refuseProfileEnd("work")).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "splitting" },
    });
  });
});

/** the record's model as the daemon hands it to the bulks: its publish is the test's no-op */
function portOf(record: ReturnType<typeof testRecord>): BulkRecordPort {
  return {
    bulks: () => record.bulks(),
    bringIn: (kinds, at) => record.bringIn(kinds, at),
    wouldPublish: (bulk, rows, at, opts) => record.wouldPublish(bulk, rows, at, opts),
    written: () => record.written(),
    clear: (bulk, at) => record.clear(bulk, at),
    endProfile: (set, mode, at) => record.endProfile(set, mode, at),
    apply: async () => ({ state: "deferred" }),
    members: (bulk) => record.members(bulk),
    unfinished: () => record.unfinished(),
  };
}
