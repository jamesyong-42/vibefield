import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { IndexEnrollmentRecord, IndexTimelineEntryRow } from "../src/agent-index";
import {
  DeleteStoreResponse,
  INDEX_ENROLLMENT_FORMAT_2,
  IndexEnrollmentRecordV2,
  IndexStoreFilter,
  ReloadResponse,
  ROSETTA_STORE_NAMES,
  STORE_SESSIONS_PAGE_MAX,
  StatusStoresResponse,
  StoreName,
  StoreSessionsResponse,
  StoresResponse,
  statusRuntimeKey,
} from "../src/index-stores";
import { INDEX_SETS } from "../src/registries";

// HR-V2 (2026-11-26) — the enrollment record, format 2, as VibeField writes it (S1, S15.5), and the tolerant mirrors of
// rosetta's answers about its stores (S2 to S5). What fieldd renders, validates and applies is fieldd's
// (`index-sets.test.ts`, `index-record.test.ts` there); these hold the shapes both sides parse (EL9), and the fixtures
// rosetta's wire golden is held equal to at the join.

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
// biome-ignore lint/suspicious/noExplicitAny: a fixture is any JSON, read and edited by each case
const fixture = (name: string): any =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
const roundTrip = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("the record, format 2 (S1)", () => {
  it("reads S1's example whole, and writes it back as it was", () => {
    const raw = fixture("index-enrollment.format2.valid");
    const record = IndexEnrollmentRecordV2.parse(raw);
    expect(record.format).toBe(INDEX_ENROLLMENT_FORMAT_2);
    expect(record.stores.map((store) => store.name)).toEqual([
      "alpha",
      "beta",
      "gamma",
      "delta-g2",
      "empty",
    ]);
    expect(record.delete).toEqual(["delta"]);
    expect(roundTrip(record)).toEqual(raw);
    // format 1's reader does not take it, and format 2's does not take format 1
    expect(IndexEnrollmentRecord.safeParse(raw).success).toBe(false);
    expect(IndexEnrollmentRecordV2.safeParse(fixture("index-enrollment.valid")).success).toBe(
      false,
    );
  });

  it("keeps a source's include absent, null, empty and full apart: whole root, whole root, nothing, its lists", () => {
    const source = (include: unknown) =>
      IndexEnrollmentRecordV2.parse({
        format: 2,
        stores: [{ name: "alpha", sources: [{ kind: "claude-code", include }] }],
      }).stores[0]?.sources[0];
    expect(
      IndexEnrollmentRecordV2.parse({
        format: 2,
        stores: [{ name: "alpha", sources: [{ kind: "claude-code" }] }],
      }).stores[0]?.sources[0]?.include,
    ).toBeUndefined();
    expect(source(null)?.include).toBeNull();
    expect(source({})?.include).toEqual({});
    expect(source({ sessions: ["9b1d"] })?.include).toEqual({ sessions: ["9b1d"] });
  });

  it("reads the record as VibeField writes it: its own keys beside rosetta's (S15.5)", () => {
    const raw = fixture("index-enrollment.format2.vibefield");
    const record = IndexEnrollmentRecordV2.parse(raw);
    expect(record.stores.map((store) => [store.name, store.bulk?.of])).toEqual([
      ["sparks", "sparks"],
      ["profile-work", "profile"],
      ["here-claude-code-g2", "ran-here"],
      ["out-codex", "outside"],
    ]);
    expect(record.stores[1]?.bulk?.set).toBe("work");
    expect(record.stores[2]?.bulk?.kind).toBe("claude-code");
    expect(record.stores[1]?.sources[0]?.profile_id).toBe("claude:1a2b");
    expect(record.stores[1]?.sources[0]?.set).toBe("work");
    expect(record.brought_in).toEqual([{ kind: "codex", at: "2026-11-24T10:00:00Z" }]);
    expect(record.generations).toEqual({ "here-claude-code": 2 });
    expect([record.cleared_at, record.updated_at]).toEqual([
      "2026-11-26T06:30:00Z",
      "2026-11-26T06:30:00Z",
    ]);
    expect(record.delete).toEqual(["here-claude-code"]);
    expect(roundTrip(record)).toEqual(raw);
  });

  // HR (mend, 2026-11-26): the fixture follows the table that renders it. The sparks' store reads Claude Code's own
  // root too (that kind has a store of what ran here), naming no session yet; the outside store excludes what ran here
  // and what was cleared, which is nothing (the sparks' Codex session is left out by the homes folder).
  it("writes the sparks' store a source per (kind, root), ordered by kind then root, the rootless first", () => {
    const record = IndexEnrollmentRecordV2.parse(fixture("index-enrollment.format2.vibefield"));
    const homes = "/…/users/f1/sparks";
    const sources = record.stores.find((store) => store.name === "sparks")?.sources ?? [];
    expect(sources).toHaveLength(3);
    const order = sources.map((source): [string, string] => [source.kind, source.root ?? ""]);
    expect(order).toEqual([
      ["claude-code", ""],
      ["claude-code", "/…/users/f1/agents/profiles/work/claude-1a2b3c4d"],
      ["codex", ""],
    ]);
    // by code point, a rootless source (its root read as "") before any with a root
    const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
    const byKindThenRoot = [...order].sort(([ka, ra], [kb, rb]) => cmp(ka, kb) || cmp(ra, rb));
    expect(order).toEqual(byKindThenRoot);
    expect(sources[0]).toEqual({
      kind: "claude-code",
      include: { projects: [homes], sessions: [] },
      exclude: { sessions: [] },
    });
    for (const source of sources) expect(source.include?.projects, source.kind).toEqual([homes]);
    const outside = record.stores.find((store) => store.name === "out-codex")?.sources[0];
    expect(outside?.exclude).toEqual({ sessions: [], projects: [homes] });
  });

  // HR-V2 (vfs-3a, 2026-11-27; S15.5 as amended): the two keys only VibeField reads that were added to the record
  it("names a store's withheld sources and the start record's seed_owed: each read whole and written back as it was, and neither read when it is not its shape", () => {
    const root = "/data/users/f1/agents/profiles/work/codex-9f8e7d6c";
    const raw = {
      format: 2,
      stores: [
        {
          name: "profile-work",
          sources: [],
          bulk: { of: "profile", set: "work" },
          withheld: [
            {
              kind: "codex",
              root,
              label: "Work",
              profile_id: "codex:9f8e",
              set: "work",
              exclude: { projects: ["/data/users/f1/sparks"], sessions: ["9b1d"] },
            },
          ],
        },
      ],
      delete: [],
    };
    const record = IndexEnrollmentRecordV2.parse(raw);
    expect(record.stores[0]?.sources).toEqual([]);
    expect(record.stores[0]?.withheld?.map((held) => [held.kind, held.root, held.label])).toEqual([
      ["codex", root, "Work"],
    ]);
    expect(roundTrip(record)).toEqual(raw);
    // a store that withholds nothing carries no key, and reading it adds none
    const plain = IndexEnrollmentRecordV2.parse({
      format: 2,
      stores: [{ name: "alpha", sources: [] }],
    });
    expect(plain.stores[0]).not.toHaveProperty("withheld");
    // a withheld entry is a source, held to a source's grammar; the key is a list
    const withheld = (held: unknown) =>
      IndexEnrollmentRecordV2.safeParse({
        format: 2,
        stores: [{ name: "alpha", sources: [], withheld: held }],
      }).success;
    expect(withheld([{ kind: "codex" }])).toBe(true);
    expect(withheld([{ kind: "Not A Kind" }])).toBe(false);
    expect(withheld([{ kind: "codex", root: "relative/root" }])).toBe(false);
    expect(withheld({ kind: "codex" })).toBe(false);

    // the start record of a lost record: no store, nothing to delete, and the seed owed
    const start = {
      format: 2,
      stores: [],
      delete: [],
      seed_owed: true,
      updated_at: "2026-11-27T07:00:00.000Z",
    };
    expect(IndexEnrollmentRecordV2.parse(start).seed_owed).toBe(true);
    expect(roundTrip(IndexEnrollmentRecordV2.parse(start))).toEqual(start);
    expect(IndexEnrollmentRecordV2.parse({ format: 2, stores: [] }).seed_owed).toBeUndefined();
    // it is true or false: any other value is not the record's shape, so the file is never read as a seeded one
    for (const odd of ["yes", 1, null])
      expect(IndexEnrollmentRecordV2.safeParse({ ...start, seed_owed: odd }).success).toBe(false);
  });

  it("keeps a field this build does not know at the record, a store, a source and a filter", () => {
    const raw = {
      format: 2,
      later: { a: 1 },
      stores: [
        {
          name: "alpha",
          later: "store",
          sources: [
            {
              kind: "claude-code",
              later: "source",
              include: { sessions: ["9b1d"], later: "include" },
              exclude: { projects: ["/srv/work/homes"], later: "exclude" },
            },
          ],
        },
      ],
    };
    expect(roundTrip(IndexEnrollmentRecordV2.parse(raw))).toEqual(raw);
  });
});

describe("a store's name (S1)", () => {
  it("is lowercase letters, digits and hyphens, a letter or digit first, at most 63", () => {
    for (const name of ["alpha", "delta-g2", "0", "here-claude-code", `a${"b".repeat(62)}`])
      expect(StoreName.safeParse(name).success, name).toBe(true);
    for (const name of ["", "Alpha", "-alpha", "a_b", "a.b", "a b", "a/b", `a${"b".repeat(63)}`])
      expect(StoreName.safeParse(name).success, name).toBe(false);
  });

  it("refuses rosetta's own names, and every name beginning `_`, for a writer", () => {
    for (const name of [ROSETTA_STORE_NAMES.HOME, ROSETTA_STORE_NAMES.LEGACY, "_x"])
      expect(StoreName.safeParse(name).success, name).toBe(false);
    expect(
      IndexEnrollmentRecordV2.safeParse({ format: 2, stores: [{ name: "_home", sources: [] }] })
        .success,
    ).toBe(false);
  });
});

describe("a filter's bounds (S1 rule 9)", () => {
  it("names rosetta's bounds in one place", () => {
    expect([INDEX_SETS.SESSIONS_MAX, INDEX_SETS.PROJECTS_MAX]).toEqual([100_000, 4096]);
  });

  it("takes 100,000 session ids and refuses one more", () => {
    const ids = Array.from({ length: INDEX_SETS.SESSIONS_MAX }, (_, i) => `s-${i}`);
    expect(IndexStoreFilter.safeParse({ sessions: ids }).success).toBe(true);
    expect(IndexStoreFilter.safeParse({ sessions: [...ids, "one-more"] }).success).toBe(false);
  });

  it("takes 4,096 projects and refuses one more", () => {
    const projects = Array.from({ length: INDEX_SETS.PROJECTS_MAX }, (_, i) => `/srv/p/${i}`);
    expect(IndexStoreFilter.safeParse({ projects }).success).toBe(true);
    expect(IndexStoreFilter.safeParse({ projects: [...projects, "/srv/p/x"] }).success).toBe(false);
  });

  it("takes an absolute project of any platform and refuses a relative or `~` one", () => {
    for (const project of ["/srv/work", "C:\\work", "\\\\host\\share\\work"])
      expect(IndexStoreFilter.safeParse({ projects: [project] }).success, project).toBe(true);
    for (const project of ["work/homes", "~/work", "", "./a"])
      expect(IndexStoreFilter.safeParse({ projects: [project] }).success, project).toBe(false);
  });
});

describe("S1's cases (format2.refusals)", () => {
  // S1's case names, in its order: a case that needs two records is two rows, suffixed
  const REFUSED = [
    "format-unknown",
    "store-name-grammar",
    "store-name-reserved",
    "store-name-duplicate",
    "store-in-delete",
    "delete-name-grammar",
    "source-kind-unknown",
    "source-root-relative-1",
    "source-root-relative-2",
    "source-root-own",
    "source-root-shared",
    "roots-nest",
    "filter-session-id-1",
    "filter-session-id-2",
    "filter-session-id-3",
    "filter-project-relative",
    "format1-keys",
  ];
  const ACCEPTED = [
    "accepted-missing-root",
    "accepted-unknown-fields",
    "accepted-include-null",
    "accepted-include-empty",
    "accepted-store-no-source",
  ];
  // What needs more than the record to refuse: the adapter registry (rule 2), the kind's own root on this machine,
  // and the relations between roots (rule 8). fieldd's validator refuses these before it writes; rosetta at start.
  const BEYOND_THE_SHAPE = new Set([
    "source-kind-unknown",
    "source-root-own",
    "source-root-shared",
    "roots-nest",
  ]);
  const rows: { case: string; accepted?: true; record: unknown }[] = fixture(
    "index-enrollment.format2.refusals",
  );

  it("holds exactly S1's case names, the refused first, then the five accepted, each marked", () => {
    expect(rows.map((row) => row.case)).toEqual([...REFUSED, ...ACCEPTED]);
    expect(rows.filter((row) => row.accepted === true).map((row) => row.case)).toEqual(ACCEPTED);
  });

  it("refuses every refused case the record alone decides, and leaves the rest to the validator", () => {
    for (const row of rows.filter((row) => row.accepted !== true)) {
      const parsed = IndexEnrollmentRecordV2.safeParse(row.record);
      expect(parsed.success, row.case).toBe(BEYOND_THE_SHAPE.has(row.case));
    }
  });

  it("accepts every accepted case, and keeps its record as it was", () => {
    for (const row of rows.filter((row) => row.accepted === true)) {
      const parsed = IndexEnrollmentRecordV2.safeParse(row.record);
      expect(parsed.success, row.case).toBe(true);
      expect(roundTrip(parsed.data), row.case).toEqual(row.record);
    }
  });
});

describe("rosetta's stores, mirrored (S2)", () => {
  it("reads S2.1's list: a store, its sources, its search, the remnant and the split", () => {
    const raw = fixture("index-stores.valid");
    const stores = StoresResponse.parse(raw);
    const [beta] = stores.stores;
    expect([beta?.name, beta?.state, beta?.named, beta?.sessions, beta?.canonical_ready]).toEqual([
      "beta",
      "live",
      true,
      412,
      true,
    ]);
    expect(beta?.sources[0]?.state).toBe("active");
    expect(beta?.search?.readiness).toBe("ready");
    expect([stores.legacy?.state, stores.split?.state, stores.split?.unassigned_sessions]).toEqual([
      "serving",
      "running",
      0,
    ]);
    expect(roundTrip(stores)).toEqual(raw);
  });

  it("reads a state this build does not know as unknown, at every level", () => {
    const raw = fixture("index-stores.valid");
    raw.stores[0].state = "compacting";
    raw.stores[0].sources[0].state = "sleeping";
    raw.legacy.state = "archived";
    raw.split.state = "paused";
    const stores = StoresResponse.parse(raw);
    expect([
      stores.stores[0]?.state,
      stores.stores[0]?.sources[0]?.state,
      stores.legacy?.state,
      stores.split?.state,
    ]).toEqual(["unknown", "unknown", "unknown", "unknown"]);
  });

  it("reads a format-1 daemon's one store `_home`, unmeasured, with no remnant and no split", () => {
    const stores = StoresResponse.parse({
      format: 1,
      stores: [
        {
          name: ROSETTA_STORE_NAMES.HOME,
          state: "live",
          named: true,
          sources: [{ kind: "claude-code", root: null, runtime_id: "rt1", state: "active" }],
          sessions: 3,
          bytes: null,
          measured_at: null,
          canonical_ready: true,
          search: null,
          error: null,
        },
      ],
      legacy: null,
      split: null,
    });
    expect([stores.stores[0]?.name, stores.stores[0]?.bytes, stores.legacy, stores.split]).toEqual([
      "_home",
      null,
      null,
      null,
    ]);
  });

  it("never defaults the split's unassigned sessions: absent stays absent", () => {
    const raw = fixture("index-stores.valid");
    raw.split = { state: "done" };
    const stores = StoresResponse.parse(raw);
    expect(stores.split?.state).toBe("done");
    expect(stores.split?.unassigned_sessions).toBeUndefined();
    expect(StoresResponse.parse({ ...raw, split: undefined }).split).toBeUndefined();
  });

  it("reads S2.2's page of one store's sessions, and a row with no first_at from an older writer", () => {
    const raw = fixture("index-store-sessions.valid");
    const page = StoreSessionsResponse.parse(raw);
    expect([page.name, page.next, page.sessions[0]?.native_session_id]).toEqual([
      "beta",
      null,
      "5f0c2a9e-…",
    ]);
    expect([page.sessions[0]?.first_at, page.sessions[0]?.bytes]).toEqual([1764090000000, null]);
    expect(roundTrip(page)).toEqual(raw);
    const { first_at, ...older } = raw.sessions[0];
    expect(first_at).toBe(1764090000000);
    const read = StoreSessionsResponse.parse({ ...raw, sessions: [older], next: "c-2" });
    expect(read.sessions[0]?.first_at).toBeUndefined();
    expect(read.next).toBe("c-2");
    expect(STORE_SESSIONS_PAGE_MAX).toBe(5000);
  });
});

describe("a reload, and a delete (S3, S4.1)", () => {
  it("reads S3's answer: each store's change, a deleted store's figures, the newly selected sessions", () => {
    const raw = fixture("index-reload.valid");
    const reload = ReloadResponse.parse(raw);
    expect(reload.stores.map((store) => store.change)).toEqual(["updated", "added", "deleted"]);
    expect(reload.stores[2]).toMatchObject({ sessions: 1842, bytes: 4402341478, removed: true });
    expect(reload.selected.map((row) => [row.store, row.state, row.root])).toEqual([
      ["gamma", "listed", null],
    ]);
    expect([reload.removed_sessions, reload.split]).toEqual([0, null]);
    expect(roundTrip(reload)).toEqual(raw);
  });

  it("reads a change and a selected state this build does not know as unknown", () => {
    const raw = fixture("index-reload.valid");
    raw.stores[0].change = "moved";
    raw.selected[0].state = "queued";
    const reload = ReloadResponse.parse(raw);
    expect([reload.stores[0]?.change, reload.selected[0]?.state]).toEqual(["unknown", "unknown"]);
  });

  it("reads S4.1's answer to the delete door", () => {
    const raw = fixture("index-store-delete.valid");
    expect(DeleteStoreResponse.parse(raw)).toEqual({
      deleted: "beta",
      sessions: 412,
      bytes: 52428800,
      removed: true,
    });
  });
});

describe("a turn's end on one of rosetta's rows (S6)", () => {
  it("reads a failed end with its reason as a notice row, its outcome inside the notice", () => {
    const row = IndexTimelineEntryRow.parse(fixture("index-timeline-row.turn-ended"));
    expect(row.body.type).toBe("notice");
    expect(row.body["notice"]).toEqual({
      type: "turn_ended",
      outcome: "failed",
      reason: "API Error: 529 Overloaded",
    });
  });

  // HR (mend, 2026-11-26): the fixture is rosetta's own row (its wire golden's `turn_ended_notice`), not one written
  // from the seam: no top-level `type`, a usage snapshot that is always an object, and a system row's group.
  it("is a row rosetta sends: a system row whose group opens no turn, with its usage snapshot", () => {
    const raw = fixture("index-timeline-row.turn-ended");
    const row = IndexTimelineEntryRow.parse(raw);
    // a `human_turn` group opens a turn; a turn's end never does
    expect(row.group.kind).not.toBe("human_turn");
    expect(row.group.kind).toBe("system_cycle");
    expect(raw).not.toHaveProperty("type");
    expect(row.usage).toEqual(expect.objectContaining({ scope: "request", input: null }));
  });
});

describe("the stores in rosetta's status (S5 item 3)", () => {
  const daemon = {
    started_at: 1,
    stores: [
      {
        name: "here-claude-code",
        state: "live",
        phase: "live",
        canonical_ready: true,
        metadata_ready_at: 1764100000000,
      },
      {
        name: "sparks",
        state: "building",
        phase: "backfilling",
        canonical_ready: false,
        metadata_ready_at: null,
      },
    ],
    ingest: {
      phase: "backfilling",
      runtimes: [
        { kind: "claude-code", runtime_id: "rt1", store: "here-claude-code", state: "done" },
        { kind: "claude-code", runtime_id: "rt1", store: "sparks", state: "streaming" },
      ],
    },
    runtimes: [
      { kind: "claude-code", runtime_id: "rt1", store: "here-claude-code", ticks: 3 },
      { kind: "claude-code", runtime_id: "rt1", store: "sparks", ticks: 1 },
    ],
  };

  it("reads each store's state and phase, and the store a backfill row and a live row are of", () => {
    const status = StatusStoresResponse.parse({ daemon, protocol_version: 30 });
    expect(status.daemon.stores?.map((store) => [store.name, store.phase])).toEqual([
      ["here-claude-code", "live"],
      ["sparks", "backfilling"],
    ]);
    expect(status.daemon.ingest?.runtimes?.map((row) => row.store)).toEqual([
      "here-claude-code",
      "sparks",
    ]);
    expect(status.daemon.runtimes?.map((row) => row.store)).toEqual(["here-claude-code", "sparks"]);
  });

  it("keys a runtime row by its store and its runtime id together, never the id alone", () => {
    const status = StatusStoresResponse.parse({ daemon });
    const keys = (status.daemon.runtimes ?? []).map(statusRuntimeKey);
    expect(new Set(keys).size).toBe(2);
    expect(statusRuntimeKey({ runtime_id: "rt1" })).toBe(
      statusRuntimeKey({ runtime_id: "rt1", store: null }),
    );
    expect(statusRuntimeKey({ runtime_id: "a", store: "b" })).not.toBe(
      statusRuntimeKey({ runtime_id: "b", store: "a" }),
    );
  });

  it("reads an older daemon's status, which names no store, as one store", () => {
    const { stores, ...older } = daemon;
    expect(stores).toHaveLength(2);
    const status = StatusStoresResponse.parse({
      daemon: {
        ...older,
        ingest: { runtimes: [{ kind: "claude-code", runtime_id: "rt1", state: "done" }] },
        runtimes: [{ kind: "claude-code", runtime_id: "rt1" }],
      },
    });
    expect(status.daemon.stores).toBeUndefined();
    expect(status.daemon.runtimes?.[0]?.store).toBeUndefined();
    // a state or a phase this build does not know reads unknown
    const newer = StatusStoresResponse.parse({
      daemon: { stores: [{ ...daemon.stores[0], state: "compacting", phase: "warming" }] },
    });
    expect([newer.daemon.stores?.[0]?.state, newer.daemon.stores?.[0]?.phase]).toEqual([
      "unknown",
      "unknown",
    ]);
  });
});
