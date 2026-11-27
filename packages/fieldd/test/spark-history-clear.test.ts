import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG_READERS,
  type BulkId,
  ComposeSparksHistoryClearResult,
  type SessionMarkFacts,
  type SessionTombFacts,
  type SparkRecord,
  type StoreSessionRow,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { HistoryBulks } from "../src/history-bulks";
import type {
  BulkDef,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "../src/history-ports";
import { placeOf } from "../src/index-sets";
import { RpcCallError } from "../src/native-link";
import { CLEARED_ASIDE_PREFIX, SparkHistoryClear, sparksHolding } from "../src/spark-history-clear";
import { SparkStore } from "../src/tool-plane/sparks";

// HR-V4 (2026-11-26; S16 items 8 and 9, build question 6) — clearing spark history (vh-5): every spark run stopped first, or
// nothing is removed; the Sparks bulk cleared by S15.7's steps; each spark's own lines removed with its kept record
// left; each spark's record losing its session and gaining the clear's date, and nothing else. The sparks' records are
// the real signed store on a temp root; History's ports are fakes that record the order of every call.

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const CATALOG = AGENT_CATALOG_READERS;
const CC = "claude-code";
const CLAUDE = CATALOG.idForKind(CC) ?? "";
const AT = "2026-11-27T06:30:00.000Z";
const BEFORE = "2026-11-20T10:00:00.000Z";
const keyOf = (agent: string, session: string) => JSON.stringify([agent, session]);

const row = (session: string, cwd: string | null): StoreSessionRow => ({
  kind: CC,
  root: null,
  runtime_id: "rt-cc",
  native_session_id: session,
  session_id: `r-${session}`,
  cwd,
  first_at: null,
  last_at: null,
  bytes: null,
});

interface Setup {
  /** the sparks store's name in the record, or none yet */
  store?: string | null;
  listed?: StoreSessionRow[];
  /** runs live in the sparks' bulk before the stop, and those that will not stop */
  live?: string[];
  stubborn?: string[];
  settled?: boolean;
  split?: boolean;
  building?: boolean;
}

function env(setup: Setup = {}) {
  const root = mkdtempSync(join(tmpdir(), "vf-spark-history-clear-"));
  roots.push(root);
  const homes = join(root, "sparks");
  const filesDir = join(root, "fieldd", "spark-files");
  const log: string[] = [];
  const sparkStore = new SparkStore({
    dir: join(root, "fieldd", "sparks"),
    keyPath: join(root, "sparks.key"),
  });
  const spark = (id: string, name: string, over: Partial<SparkRecord> = {}): SparkRecord => {
    const record: SparkRecord = {
      format: 1,
      id,
      name,
      face: { seed: 7 },
      agent: CLAUDE,
      profiles: ["native"],
      thinksUnder: "native",
      folder: join(homes, name.toLowerCase()),
      createdAt: BEFORE,
      updatedAt: BEFORE,
      turnedAt: BEFORE,
      session: { runtimeRunId: `run-${name.toLowerCase()}` },
      ...over,
    };
    mkdirSync(record.folder, { recursive: true });
    writeFileSync(join(record.folder, "CLAUDE.md"), `# ${name}\n`);
    sparkStore.write(record);
    return record;
  };
  const vela = spark("sp-vela0001", "Vela");
  const orion = spark("sp-orion002", "Orion");

  // fieldd's own folder of each spark: two runs' lines and its kept record; a deleted spark's folder with one run
  const kept = (id: string) => join(filesDir, id, "kept.json");
  for (const [id, runs] of [
    [vela.id, ["run-vela", "run-vela-2"]],
    [orion.id, ["run-orion"]],
    ["sp-gone0003", ["run-gone"]],
  ] as const) {
    mkdirSync(join(filesDir, id), { recursive: true });
    for (const run of runs)
      writeFileSync(join(filesDir, id, `${run}.jsonl`), `{"seq":1,"run":"${run}"}\n`);
    writeFileSync(kept(id), `{"format":1,"id":"${id}","crews":[]}\n`);
    writeFileSync(join(filesDir, id, "notes.txt"), "not a run's file\n");
  }

  // History's half: the marks, the record, the stores, the runs
  const marks: SessionMarkFacts[] = [
    {
      agent: CLAUDE,
      session: "v1",
      cwd: vela.folder,
      spark: vela.id,
      at: BEFORE,
      learned: "spawn",
      set: "native",
    },
    {
      agent: CLAUDE,
      session: "c1",
      cwd: join(orion.folder, "crew"),
      at: BEFORE,
      learned: "spawn",
      set: "native",
    },
    { agent: CLAUDE, session: "r1", cwd: "/w/app", at: BEFORE, learned: "spawn", set: "native" },
  ];
  const tombs: SessionTombFacts[] = [];
  const markPort: MarksPort = {
    live: () =>
      marks.filter(
        (m) => !tombs.some((t) => keyOf(t.agent, t.session) === keyOf(m.agent, m.session)),
      ),
    tombs: () => tombs,
    isMarked: (agent, session) => marks.some((m) => m.agent === agent && m.session === session),
    tombstone: (rows, of) => {
      log.push(`tombstone ${of.bulk} ${of.store} ${rows.map((r) => r.session).join(",")}`);
      for (const each of rows) tombs.push({ ...each, bulk: of.bulk, store: of.store, at: AT });
      return rows.length;
    },
  };
  let storeName = setup.store === undefined ? "sparks" : setup.store;
  const listed = setup.listed ?? [row("v1", vela.folder), row("v0", join(homes, "gone"))];
  const record: BulkRecordPort = {
    bulks: () => (storeName === null ? [] : [{ id: "sparks", store: storeName } satisfies BulkDef]),
    bringIn: () => {
      throw new Error("brought in");
    },
    clear: (bulk: BulkId) => {
      log.push(`clear ${bulk}`);
      const deleting = storeName ?? "";
      storeName = "sparks-g2";
      return { deleting, next: storeName };
    },
    endProfile: () => {
      throw new Error("a profile ended");
    },
    apply: async (): Promise<ReloadOutcome> => {
      log.push("apply");
      return {
        state: "applied",
        response: {
          format: 2,
          stores: [
            {
              name: "sparks",
              change: "deleted",
              sessions: listed.length,
              bytes: 4096,
              removed: true,
            },
          ],
          selected: [],
          removed_sessions: 0,
        },
      };
    },
    members: (bulk) =>
      markPort
        .live()
        .filter((m) => placeOf(m, [homes], (agent) => CATALOG.kindFor(agent)) === bulk)
        .map(({ agent, session, set }) => ({
          agent,
          session,
          ...(set !== undefined ? { set } : {}),
        })),
    unfinished: () => [],
    wouldPublish: (bulk, rows) => {
      log.push(`wouldPublish ${bulk} ${rows.length}`);
      return undefined;
    },
    written: () => true,
  };
  const client: StoreClientPort = {
    stores: async () => {
      log.push("stores");
      return {
        format: 2,
        stores:
          storeName === null
            ? []
            : [
                {
                  name: storeName,
                  state: setup.building ? "building" : "live",
                  named: true,
                  sources: [],
                  sessions: listed.length,
                  bytes: 4096,
                  canonical_ready: !setup.building,
                },
              ],
        split: setup.split ? { state: "running" } : null,
      };
    },
    storeSessions: async (name) => {
      log.push(`storeSessions ${name}`);
      return listed;
    },
    reloadEnrollment: async () => {
      throw new Error("reloaded outside the record");
    },
    deleteStore: async () => {
      throw new Error("deleted outside the record");
    },
  };
  let live = [...(setup.live ?? [])];
  const stubborn = new Set(setup.stubborn ?? []);
  const late: string[] = [];
  // the spark each run belongs to, as the runtime answers it (a crew's run in Orion's folder is Orion's)
  const sparkOf = (run: string) =>
    run.startsWith("run-vela") ? vela.id : run.startsWith("crew-orion") ? orion.id : undefined;
  const runs: LiveRunsPort = {
    settled: () => setup.settled ?? true,
    liveIn: (bulk) => (bulk === "sparks" ? live.map((runtimeRunId) => ({ runtimeRunId })) : []),
    stopIn: async (bulk) => {
      log.push(`stopIn ${bulk}`);
      const before = live.length;
      live = live.filter((run) => stubborn.has(run));
      const left = [...live];
      live.push(...late);
      return {
        stopped: before - left.length,
        remaining: left.length,
        left: left.map((runtimeRunId) => {
          const spark = sparkOf(runtimeRunId);
          return { runtimeRunId, ...(spark !== undefined ? { spark } : {}) };
        }),
      };
    },
  };
  const bulks = new HistoryBulks({
    record,
    client,
    census: async () => [],
    sparks: () => sparkStore.list(),
    homes: [homes],
    marks: markPort,
    runs,
    now: () => new Date(AT),
  });
  const writes: string[] = [];
  const clearer = new SparkHistoryClear({
    bulks,
    runs,
    store: {
      list: () => sparkStore.list(),
      clearHistory: (id, at) => {
        writes.push(id);
        log.push(`record ${id}`);
        return sparkStore.clearHistory(id, at);
      },
    },
    filesDir,
    now: () => new Date(AT),
  });
  const files = () =>
    Object.fromEntries(
      readdirSync(filesDir)
        .sort()
        .map((id) => [id, readdirSync(join(filesDir, id)).sort()]),
    );
  return {
    root,
    homes,
    filesDir,
    log,
    sparkStore,
    vela,
    orion,
    kept,
    clearer,
    files,
    tombs,
    writes,
    /** a run the runtime starts between the stop and the look after it */
    lateRun: (run: string) => {
      late.push(run);
    },
  };
}

const refusedWith = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(RpcCallError);
  const { kind, retryable, details } = error as RpcCallError;
  return { kind, retryable, details };
};

describe("clearing spark history (S16 item 8)", () => {
  it("stops the sparks' runs first, then History's steps, then each spark's own lines and record: in that order", async () => {
    const e = env({ live: ["run-vela", "crew-orion-1"] });
    const answer = await e.clearer.clear();
    expect(ComposeSparksHistoryClearResult.parse(answer)).toEqual(answer);
    expect(answer).toEqual({ cleared: { conversations: 2, bytes: 4096 }, sparks: 2, stopped: 2 });
    expect(e.log.slice(0, 7)).toEqual([
      "stores",
      "stopIn sparks",
      "storeSessions sparks",
      "wouldPublish sparks 3",
      // what the store holds (v1, v0) with the sparks' live marks (v1, and the crew's c1 in a spark's folder); This
      // Mac's r1 is no spark's and stays
      "tombstone sparks sparks v1,v0,c1",
      "clear sparks",
      "apply",
    ]);
    // then each spark's record, in the store's own order
    expect(e.log.slice(7).sort()).toEqual([`record ${e.orion.id}`, `record ${e.vela.id}`].sort());
    // the lines go between History's half and the records: none is left once the records are written
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
  });

  it("drops each spark's session and sets the clear's date in one signed write; nothing else of the record moves", async () => {
    const e = env();
    const before = e.sparkStore.get(e.vela.id);
    await e.clearer.clear();
    const after = e.sparkStore.get(e.vela.id);
    expect(after?.session).toBeUndefined();
    expect(after?.historyClearedAt).toBe(AT);
    const { session: _s, ...was } = before as SparkRecord;
    const { historyClearedAt: _h, ...is } = after as SparkRecord;
    expect(is).toEqual(was);
    expect(after?.updatedAt).toBe(BEFORE);
  });

  it("removes every spark's run files, a deleted spark's too, and leaves its kept record, its other files and its home", async () => {
    const e = env();
    const keptBefore = readFileSync(e.kept(e.vela.id), "utf8");
    await e.clearer.clear();
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt"],
    });
    expect(readFileSync(e.kept(e.vela.id), "utf8")).toBe(keptBefore);
    expect(readFileSync(join(e.vela.folder, "CLAUDE.md"), "utf8")).toBe("# Vela\n");
  });

  it("a run that will not stop refuses the whole clear, its sparks counted once each, and removes nothing: files, records, store", async () => {
    const e = env({
      live: ["run-vela", "run-vela-x", "crew-orion-1", "stray-1"],
      stubborn: ["run-vela", "run-vela-x", "crew-orion-1", "stray-1"],
    });
    const filesBefore = e.files();
    expect(await refusedWith(e.clearer.clear())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      // four runs would not stop: Vela's two count once, the crew's run in Orion's folder counts as Orion, and the run
      // that names no spark counts one of its own (S16 item 8 as amended)
      details: { service: "compose", state: "sparks-running", remaining: 4, sparks: 3 },
    });
    expect(e.log).toEqual(["stores", "stopIn sparks"]);
    expect(e.tombs).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBeUndefined();
  });

  it("a run that began after the stop refuses the clear too, counted as a spark of its own", async () => {
    const e = env({ live: ["run-vela"] });
    // the runtime starts a run between the stop and the look after it
    e.lateRun("run-late");
    expect((await refusedWith(e.clearer.clear())).details).toEqual({
      service: "compose",
      state: "sparks-running",
      remaining: 1,
      sparks: 1,
    });
    expect(e.tombs).toEqual([]);
  });

  it("sparksHolding: the different sparks named, plus one for each run that names none", () => {
    expect(sparksHolding([])).toBe(0);
    expect(
      sparksHolding([{ spark: "sp-a00000" }, { spark: "sp-a00000" }, { spark: "sp-b00000" }]),
    ).toBe(2);
    expect(sparksHolding([{ spark: "sp-a00000" }, {}, {}])).toBe(3);
  });

  it("refuses splitting and reading as every clear does, before it stops a run, and removes nothing", async () => {
    for (const [setup, state] of [
      [{ split: true }, "splitting"],
      [{ building: true }, "reading"],
      [{ settled: false }, "reading"],
    ] as const) {
      const e = env({ ...setup, live: ["run-vela"] });
      const filesBefore = e.files();
      expect((await refusedWith(e.clearer.clear())).details, state).toEqual({
        service: "index",
        state,
      });
      expect(e.log, state).toEqual(["stores"]);
      expect(e.files(), state).toEqual(filesBefore);
      expect(e.sparkStore.get(e.vela.id)?.session, state).toEqual({ runtimeRunId: "run-vela" });
    }
  });

  it("with no sparks store yet, History has nothing to clear, and the sparks' own lines and sessions still go", async () => {
    const e = env({ store: null });
    const answer = await e.clearer.clear();
    expect(answer).toEqual({ cleared: { conversations: 0, bytes: 0 }, sparks: 2, stopped: 0 });
    expect(e.log.filter((line) => /^(storeSessions|tombstone|clear|apply)/.test(line))).toEqual([]);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
    expect(e.sparkStore.get(e.orion.id)?.session).toBeUndefined();
  });

  it("an aside folder a clear left half-moved is removed at the next clear, its lines with it", async () => {
    const e = env();
    const aside = join(e.filesDir, e.vela.id, `${CLEARED_ASIDE_PREFIX}1764000000000`);
    mkdirSync(aside);
    writeFileSync(join(aside, "run-old.jsonl"), "{}\n");
    await e.clearer.clear();
    expect(existsSync(aside)).toBe(false);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
  });

  it("a spark record it cannot write is said, never answered as done; the others are written, and the next clear finishes it", async () => {
    const e = env();
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.clearHistory = (id, at) => {
      if (fail && id === e.vela.id)
        throw new RpcCallError("UNAVAILABLE", "the disk did not answer", true, {});
      return real(id, at);
    };
    expect((await refusedWith(e.clearer.clear())).kind).toBe("UNAVAILABLE");
    expect(e.sparkStore.get(e.orion.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    fail = false;
    await e.clearer.clear();
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(AT);
  });
});
