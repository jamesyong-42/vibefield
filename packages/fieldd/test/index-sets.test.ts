import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAgentCatalogReaders,
  type DeleteStoreResponse,
  INDEX_SETS,
  IndexEnrollmentRecordV2,
  type IndexStoreSource,
  type IndexStoreSpec,
  type ReloadResponse,
  type SessionMarkFacts,
  type SessionTombFacts,
  STORE_NAME_PATTERN,
  type StoresResponse,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import type {
  BulkDef,
  BulkId,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "../src/history-ports";
import {
  type ProfileRoot,
  placeOf,
  refusalOf,
  renderStores,
  type SetsInput,
  SetsRefusal,
  storeName,
  unfinishedClears,
  validateStores,
} from "../src/index-sets";
import type { SessionMarks } from "../src/session-marks";
import { SCRIPTED_CATALOG, SCRIPTED_ROW } from "./agent-catalog-fixture";

// HR-V2 (2026-11-26; S15) — the sets: the ports every clear is built to, the one rule that says which bulk a session
// belongs to, the renderer of rosetta's enrollment record (format 2) and the validator that refuses a record which
// breaks rosetta's rules or VibeField's own invariants. Each row is named by what it holds (`I1: …`, `S1: …`, `P1: …`).
// The module is pure, so there is no temp root and no daemon here. The catalog is a table the test brings: the kinds
// and the own roots are read from it, on a home the test names, and no row compares an agent id to a literal.

const source = (name: string): string =>
  readFileSync(join(import.meta.dirname, "../src", name), "utf8");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(import.meta.dirname, "../../contracts/fixtures", name), "utf8"));

/** Every module a source file names in an `import … from` or an `export … from`, with whether it is types only. */
function modulesOf(text: string): { from: string; typesOnly: boolean }[] {
  const found: { from: string; typesOnly: boolean }[] = [];
  for (const match of text.matchAll(
    /^(import|export)\s+(type\s+)?(?:[^;]*?\s+from\s+)?["']([^"']+)["'];/gm,
  ))
    found.push({ from: match[3] ?? "", typesOnly: match[2] !== undefined });
  return found;
}

// ── the catalog, the home and the facts a row starts from ──

const readers = createAgentCatalogReaders(SCRIPTED_CATALOG);
const kindOf = readers.kindFor;
/** rosetta's kind → that kind's own root on a home: the catalog row's layoutRoot */
const ownRootsOn = (home: string): Map<string, string> =>
  new Map(
    readers.table.flatMap((row) =>
      row.seams.rosetta !== null && row.layoutRoot !== null
        ? [[row.seams.rosetta.kind, row.layoutRoot.replace(/^~/, home)] as const]
        : [],
    ),
  );
const HOME = "/home/u";
const ownRoots = ownRootsOn(HOME);
/** the catalog id whose history rosetta reads under a kind */
const agentOf = (kind: string): string => {
  const id = readers.idForKind(kind);
  if (id === undefined) throw new Error(`the test catalog has no row for the kind ${kind}`);
  return id;
};
/** rosetta's kinds, as the contracts' fixtures spell them */
const CC = "claude-code";
const CX = "codex";
const CLAUDE = agentOf(CC);
const CODEX = agentOf(CX);
/** a catalog row with no rosetta seam: its sessions are in no set */
const KINDLESS = SCRIPTED_ROW.id;

const DATA = "/data/users/f1";
const HOMES = [`${DATA}/sparks`];
const VELA = `${DATA}/sparks/vela`;
const SPARK = "sp-vela00000000";
const AT = "2026-11-26T06:30:00Z";
const WORK: ProfileRoot = {
  kind: CC,
  root: `${DATA}/agents/profiles/work/claude-1a2b3c4d`,
  set: "work",
  label: "Work",
  profileId: "claude:1a2b",
};
const WORK_TWIN: ProfileRoot = {
  kind: CC,
  root: `${DATA}/agents/profiles/work/claude-0000aaaa`,
  set: "work",
};
const WORK_CODEX: ProfileRoot = {
  kind: CX,
  root: `${DATA}/agents/profiles/work/codex-9f8e7d6c`,
  set: "work",
};
const SIDE: ProfileRoot = {
  kind: CC,
  root: `${DATA}/agents/profiles/side/claude-5e6f7a8b`,
  set: "side",
  label: "Side",
};

const base = (over: Partial<SetsInput> = {}): SetsInput => ({
  ownRoots,
  kindOf,
  homes: HOMES,
  profileRoots: [],
  broughtIn: new Map(),
  marks: [],
  tombs: [],
  previous: null,
  generations: {},
  deleted: [],
  retired: [],
  updatedAt: AT,
  ...over,
});
/** a live mark: This Mac's set and a person's own folder, unless the row says otherwise */
const mark = (
  agent: string,
  session: string,
  over: Partial<SessionMarkFacts> = {},
): SessionMarkFacts => ({
  agent,
  session,
  set: "native",
  cwd: "/work/app",
  at: "2026-11-26T06:00:00.000Z",
  learned: "spawn",
  ...over,
});
const sparkMark = (
  agent: string,
  session: string,
  over: Partial<SessionMarkFacts> = {},
): SessionMarkFacts => mark(agent, session, { spark: SPARK, cwd: VELA, ...over });
const tomb = (
  agent: string,
  session: string,
  bulk: string,
  store: string,
  over: Partial<SessionTombFacts> = {},
): SessionTombFacts => ({ agent, session, bulk, store, at: "2026-11-26T06:20:00.000Z", ...over });

const storeOf = (record: IndexEnrollmentRecordV2, name: string): IndexStoreSpec => {
  const found = record.stores.find((store) => store.name === name);
  if (found === undefined) throw new Error(`the record has no store ${name}`);
  return found;
};
const sourceIn = (
  record: IndexEnrollmentRecordV2,
  name: string,
  kind: string,
  root?: string,
): IndexStoreSource => {
  const found = storeOf(record, name).sources.find(
    (held) => held.kind === kind && held.root === root,
  );
  if (found === undefined) throw new Error(`store ${name} has no source of ${kind} at ${root}`);
  return found;
};
const namesOf = (record: IndexEnrollmentRecordV2): string[] =>
  record.stores.map((store) => store.name);
/** the rule a refusal names, or "accepted" */
const ruleOf = (act: () => unknown): string => {
  try {
    act();
  } catch (error) {
    if (error instanceof SetsRefusal) return error.rule;
    throw error;
  }
  return "accepted";
};
/** the same list in another order, the same for a seed */
function shuffled<T>(values: readonly T[], seed: number): T[] {
  const out = [...values];
  let state = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const j = state % (i + 1);
    const held = out[i] as T;
    out[i] = out[j] as T;
    out[j] = held;
  }
  return out;
}

/** S15.2's table, one case each: what a render reads. The I1 property and the stability rows run over all of them. */
const TABLE = {
  "profiles only": () => base({ profileRoots: [WORK, SIDE] }),
  "This Mac only": () =>
    base({ marks: [mark(CLAUDE, "a2"), mark(CLAUDE, "a1"), mark(CODEX, "c1")] }),
  "brought in, with a session that ran here": () =>
    base({ broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]), marks: [mark(CODEX, "c1")] }),
  "brought in, with no session that ran here": () =>
    base({ broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]) }),
  "not brought in": () => base({ marks: [mark(CODEX, "c1")] }),
  "a spark under a profile": () =>
    base({ profileRoots: [WORK], marks: [sparkMark(CLAUDE, "w-spark", { set: "work" })] }),
  "a spark on an own root, with an out store": () =>
    base({
      broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]),
      marks: [sparkMark(CODEX, "x-spark")],
    }),
  "a spark on an own root, with no out store": () => base({ marks: [sparkMark(CODEX, "x-spark")] }),
  "a crew run in a spark's folder": () =>
    base({ marks: [mark(CLAUDE, "crew-1", { cwd: `${VELA}/notes` })] }),
  "a mark with no set": () =>
    base({
      profileRoots: [WORK, SIDE],
      marks: [
        mark(CLAUDE, "n-plain", { set: undefined }),
        sparkMark(CLAUDE, "n-spark", { set: undefined }),
      ],
    }),
  "a set with two roots of one kind": () =>
    base({
      profileRoots: [WORK, WORK_TWIN, WORK_CODEX],
      marks: [sparkMark(CLAUDE, "w-spark", { set: "work" })],
    }),
  "the homes spelled two ways": () =>
    base({
      homes: ["/var/x/sparks", "/private/var/x/sparks"],
      profileRoots: [WORK],
      broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]),
      marks: [mark(CLAUDE, "a1"), mark(CODEX, "s1", { cwd: "/private/var/x/sparks/vela" })],
    }),
  "the order of the stores": () =>
    base({
      profileRoots: [WORK, SIDE],
      broughtIn: new Map([
        [CX, "2026-11-24T10:00:00Z"],
        [CC, "2026-11-25T10:00:00Z"],
      ]),
      marks: [sparkMark(CODEX, "x-spark"), mark(CLAUDE, "a1"), mark(CODEX, "c1")],
    }),
} satisfies Record<string, () => SetsInput>;

/** S15.5's story, on the fixture's own paths: a profile `work` with one Claude Code sign-in, a spark that ran under
 * it and one that ran on Codex's own root, Codex brought in, and Claude Code's ran-here bulk cleared once and then
 * run in again. */
const F1 = "/…/users/f1";
const story = (): SetsInput =>
  base({
    homes: [`${F1}/sparks`],
    profileRoots: [
      {
        kind: CC,
        root: `${F1}/agents/profiles/work/claude-1a2b3c4d`,
        set: "work",
        label: "Work",
        profileId: "claude:1a2b",
      },
    ],
    broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]),
    marks: [
      mark(CLAUDE, "77aa…", { set: "work", spark: SPARK, cwd: `${F1}/sparks/vela` }),
      mark(CODEX, "0199…", { spark: "sp-abc123", cwd: `${F1}/sparks/vela` }),
      mark(CLAUDE, "9b1d…", { cwd: "/Users/u/work/app" }),
    ],
    generations: { "here-claude-code": 2 },
    deleted: ["here-claude-code"],
    clearedAt: "2026-11-26T06:30:00Z",
    updatedAt: "2026-11-26T06:30:00Z",
  });

// ── the ports ──

describe("the ports the clears build to (S15.7)", () => {
  it("P3: history-ports.ts imports types from the contracts alone, and holds no statement that runs", () => {
    const text = source("history-ports.ts");
    const modules = modulesOf(text);
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.map((row) => row.from)).toEqual(modules.map(() => "@vibefield/contracts"));
    expect(modules.every((row) => row.typesOnly)).toBe(true);
    // BulkId is the contracts' own type, re-exported, never declared a second time
    expect(text).toMatch(/^export type \{ BulkId \} from "@vibefield\/contracts";$/m);
    expect(text).not.toMatch(/^export type BulkId\s*=/m);
    // every top-level statement is an import of types, a type or an interface
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/^(?:export\s+)?(?:const|let|var|function|class|enum|declare)\b/m);
    expect(code).not.toMatch(/^import\s+(?!type\b)/m);
  });

  it("P3: one fake of each port satisfies its type, and LiveRunsPort answers settled() before it is asked who is live", async () => {
    const bulk: BulkId = "ran:some-kind";
    const def = {
      id: bulk,
      store: "here-some-kind",
      kind: "some-kind",
    } satisfies BulkDef;
    const applied: ReloadResponse = { format: 2, stores: [], selected: [], removed_sessions: 0 };
    const record = {
      bulks: () => [def],
      bringIn: (kinds: readonly string[], _at: string) => kinds.length > 0,
      wouldPublish: (
        _bulk: BulkId,
        _rows: readonly { agent: string; session: string; set?: string }[],
        _at: string,
        _opts?: { readonly ending?: boolean },
      ) => undefined,
      written: () => true,
      clear: (_bulk: BulkId, _at: string) => ({ deleting: def.store, next: `${def.store}-g2` }),
      endProfile: (_set: string, mode: "clear" | "keep", _at: string) => ({
        deleting: mode === "clear" ? "profile-work" : null,
      }),
      apply: async (): Promise<ReloadOutcome> => ({ state: "applied", response: applied }),
      members: (_bulk: BulkId) => [{ agent: "a", session: "s", set: "native" }],
      unfinished: () => [{ bulk, store: def.store }],
    } satisfies BulkRecordPort;
    const runs = {
      settled: () => false,
      liveIn: (_bulk: BulkId) => [{ runtimeRunId: "r-1" }],
      stopIn: async (_bulk: BulkId) => ({ stopped: 1, remaining: 0, left: [] }),
    } satisfies LiveRunsPort;
    const stores: StoresResponse = { format: 2, stores: [] };
    const deleted: DeleteStoreResponse = { deleted: "x", sessions: 0, bytes: null, removed: true };
    const client = {
      stores: async () => stores,
      storeSessions: async (_name: string) => [],
      reloadEnrollment: async (_waitMs?: number) => applied,
      deleteStore: async (_name: string) => deleted,
    } satisfies StoreClientPort;
    const live: SessionMarkFacts[] = [];
    const tombs: SessionTombFacts[] = [];
    const marks = {
      live: () => live,
      tombs: () => tombs,
      tombstone: (
        rows: readonly { agent: string; session: string; set?: string }[],
        _of: { bulk: string; store: string },
      ) => rows.length,
      isMarked: (_agent: string, _session: string) => false,
    } satisfies MarksPort;

    // Each port's members are read from the port file's own text, comments taken out, never from the fakes above
    // (2026-11-27): an interface's members in their order, and the shape of the two the clears gained (S15.7).
    const ports = source("history-ports.ts")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const port = (name: string): string =>
      ports.match(new RegExp(`^export interface ${name} \\{\\n[\\s\\S]*?^\\}`, "m"))?.[0] ?? "";
    const members = (name: string): string[] =>
      [...port(name).matchAll(/^ {2}(\w+)\??[(:]/gm)].map((match) => match[1] ?? "");
    // the three members of LiveRunsPort, `settled` first: a clear asks it before it reads who is live; and `stopIn`
    // answers which runs would not stop, each with the spark it belongs to
    expect(members("LiveRunsPort")).toEqual(["settled", "liveIn", "stopIn"]);
    expect(port("LiveRunsPort")).toMatch(
      /stopIn\(bulk: BulkId\): Promise<\{\s*stopped: number;\s*remaining: number;\s*left: readonly \{ runtimeRunId: string; spark\?: string \}\[\];?\s*\}>;/,
    );
    expect(runs.settled()).toBe(false);
    expect(record.clear(bulk, AT)).toEqual({
      deleting: "here-some-kind",
      next: "here-some-kind-g2",
    });
    expect(record.endProfile("work", "keep", AT)).toEqual({ deleting: null });
    expect((await record.apply()).state).toBe("applied");
    expect(await client.storeSessions("here-some-kind")).toEqual([]);
    expect(marks.tombstone([{ agent: "a", session: "s" }], { bulk, store: def.store })).toBe(1);
    // a clear tries its record before it tombstones (`wouldPublish`), and there is no `forget`: a deleted name stays
    // in the record for good. 2026-11-28 (LEAD-DECISIONS-3 §Q3, changed in the open): the try takes the `ending` mode
    // of a profile deleted with its history, and the port says whether a record was written (`written()`)
    expect(members("BulkRecordPort")).toEqual([
      "bulks",
      "bringIn",
      "wouldPublish",
      "written",
      "clear",
      "endProfile",
      "apply",
      "members",
      "unfinished",
    ]);
    expect(port("BulkRecordPort")).toMatch(
      /wouldPublish\(\s*bulk: BulkId,\s*rows: readonly \{ agent: string; session: string; set\?: string \}\[\],\s*at: string,\s*opts\?: \{ readonly ending\?: boolean \},?\s*\): \{ readonly rule: string; readonly message: string \} \| undefined;/,
    );
  });

  it("P3: the marks store satisfies MarksPort (S14.3): the compiler holds it, and nothing of the store runs here", () => {
    // A type-level check over the real class: were `SessionMarks` to lose a member or change one's shape, `held`
    // would be `never` and this file would stop compiling. The import is `import type`, so no file is opened.
    type Holds = SessionMarks extends MarksPort ? true : never;
    const held: Holds = true;
    expect(held).toBe(true);
  });

  it("P3: a switch over ReloadOutcome is complete: the compiler holds its four states", () => {
    const words = (outcome: ReloadOutcome): string => {
      switch (outcome.state) {
        case "applied":
          return `applied ${outcome.response.stores.length}`;
        case "rolled-back":
          return `rolled back: ${outcome.reason}`;
        case "restarting":
          return "restarting";
        case "deferred":
          return "deferred";
        default: {
          // a fifth state would not be `never` here, and this file would stop compiling
          const none: never = outcome;
          return none;
        }
      }
    };
    const response: ReloadResponse = { format: 2, stores: [], selected: [], removed_sessions: 0 };
    expect(
      (
        [
          { state: "applied", response },
          { state: "rolled-back", reason: "store-in-delete" },
          { state: "restarting" },
          { state: "deferred" },
        ] satisfies ReloadOutcome[]
      ).map(words),
    ).toEqual(["applied 0", "rolled back: store-in-delete", "restarting", "deferred"]);
  });
});

// ── S15.1: a store's name ──

describe("storeName (S15.1)", () => {
  it("I3: storeName — the four prefixes, and generations 1, 2 and 12", () => {
    expect(storeName("sparks", null, 1)).toBe("sparks");
    expect(storeName("sparks", null, 2)).toBe("sparks-g2");
    expect(storeName("sparks", null, 12)).toBe("sparks-g12");
    expect(storeName("profile", "work", 1)).toBe("profile-work");
    expect(storeName("profile", "work", 2)).toBe("profile-work-g2");
    expect(storeName("profile", "work", 12)).toBe("profile-work-g12");
    expect(storeName("here", CC, 1)).toBe("here-claude-code");
    expect(storeName("here", CC, 2)).toBe("here-claude-code-g2");
    expect(storeName("out", CX, 1)).toBe("out-codex");
    expect(storeName("out", CX, 12)).toBe("out-codex-g12");
    // the longest set id the grammar admits (48) is written as it is, with room for its generation
    const longest = "a".repeat(48);
    expect(storeName("profile", longest, 1)).toBe(`profile-${longest}`);
    expect(storeName("profile", longest, 99_999)).toBe(`profile-${longest}-g99999`);
  });

  it("I3: storeName — an over-long key and a key outside the grammar get the hash, and every result is in the grammar", () => {
    // sha256("Work") begins 8a1ccb3e…, sha256 of the empty key e3b0c442…
    expect(storeName("profile", "Work", 1)).toMatch(/^profile-work-[0-9a-f]{8}$/);
    expect(storeName("profile", "Work", 3)).toMatch(/^profile-work-[0-9a-f]{8}-g3$/);
    expect(storeName("profile", "", 1)).toBe("profile-e3b0c442");
    expect(storeName("here", "x".repeat(64), 1)).toMatch(/^here-x{42}-[0-9a-f]{8}$/);
    // a key that ends like a generation, or like the hash itself, is treated as altered
    expect(storeName("profile", "work-g2", 1)).toMatch(/^profile-work-g2-[0-9a-f]{8}$/);
    expect(storeName("profile", "team-deadbeef", 1)).toMatch(/^profile-team-deadbeef-[0-9a-f]{8}$/);
    const keys = [
      "work",
      "Work",
      "",
      "-",
      "_home",
      "_",
      "a b",
      "ünïcode/set",
      "x".repeat(64),
      "y".repeat(200),
      "work-g2",
      "g2",
      "deadbeef",
      "a--b",
      "-lead",
      "trail-",
    ];
    for (const prefix of ["profile", "here", "out"] as const)
      for (const key of keys)
        for (const generation of [1, 2, 12, 99_999, 100_000, Number.MAX_SAFE_INTEGER]) {
          const name = storeName(prefix, key, generation);
          expect(name, `${prefix} ${JSON.stringify(key)} ${generation}`).toMatch(
            STORE_NAME_PATTERN,
          );
          expect(name.startsWith("_")).toBe(false);
          // below the five-digit generation a name is its base name with the generation appended
          if (generation > 1 && generation <= 99_999)
            expect(name).toBe(`${storeName(prefix, key, 1)}-g${generation}`);
        }
    for (const generation of [1, 2, Number.MAX_SAFE_INTEGER])
      expect(storeName("sparks", null, generation)).toMatch(STORE_NAME_PATTERN);
  });

  it("I3: storeName — no two (prefix, key, generation) give one name", () => {
    const altered = storeName("profile", "Work", 1).slice("profile-".length);
    const emptyKey = storeName("profile", "", 1).slice("profile-".length);
    const triples: [Parameters<typeof storeName>[0], string | null, number][] = [
      ["sparks", null, 1],
      ["sparks", null, 2],
      ["sparks", null, 12],
    ];
    for (const prefix of ["profile", "here", "out"] as const)
      for (const key of [
        "work",
        "work-g2",
        "work-g12",
        "Work",
        "WORK",
        // the very text an altered key is written as, given as a key of its own
        altered,
        emptyKey,
        "",
        "g2",
        "sparks",
        "sparks-g2",
        "a".repeat(48),
        "a".repeat(49),
        `${"b".repeat(60)}1`,
        `${"b".repeat(60)}2`,
        CC,
        CX,
      ])
        for (const generation of [1, 2, 12, 99_999, 100_000])
          triples.push([prefix, key, generation]);
    const names = new Map<string, string>();
    for (const [prefix, key, generation] of triples) {
      const name = storeName(prefix, key, generation);
      const said = JSON.stringify([prefix, key, generation]);
      expect(names.get(name), `${said} and ${names.get(name)} share ${name}`).toBeUndefined();
      names.set(name, said);
    }
    // the case the seam names: the set `work-g2` and the second generation of the set `work`
    expect(storeName("profile", "work", 2)).toBe("profile-work-g2");
    expect(storeName("profile", "work-g2", 1)).not.toBe("profile-work-g2");
    expect(names.size).toBe(triples.length);
  });

  it("I3: storeName — a generation that is no whole number from 1, a key on the sparks' store and a keyless bulk are refused", () => {
    for (const generation of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(ruleOf(() => storeName("here", CC, generation))).toBe("store-name-grammar");
    expect(ruleOf(() => storeName("sparks", "vela", 1))).toBe("store-name-grammar");
    expect(ruleOf(() => storeName("profile", null, 1))).toBe("store-name-grammar");
  });
});

// ── S15.2: where a session belongs ──

describe("placeOf (S15.2)", () => {
  const homes = ["/x/sparks", "/private/x/sparks"];

  it("P1: placeOf — a mark with a spark is the sparks', wherever it worked and whatever its set", () => {
    expect(
      placeOf({ agent: CLAUDE, spark: SPARK, set: "native", cwd: "/work/app" }, homes, kindOf),
    ).toBe("sparks");
    expect(placeOf({ agent: CLAUDE, spark: SPARK, set: "work" }, homes, kindOf)).toBe("sparks");
    expect(placeOf({ agent: CLAUDE, spark: SPARK }, homes, kindOf)).toBe("sparks");
  });

  it("P1: placeOf — a cwd under either spelling of the homes is the sparks', a crew run in a spark's folder too; /x/sparks-old beside /x/sparks is not", () => {
    const at = (cwd: string) => placeOf({ agent: CLAUDE, set: "native", cwd }, homes, kindOf);
    expect(at("/x/sparks")).toBe("sparks");
    expect(at("/x/sparks/vela")).toBe("sparks");
    expect(at("/private/x/sparks/vela/notes")).toBe("sparks");
    // rosetta's rule: lexical, on component boundaries, `.`, `..` and doubled slashes resolved
    expect(at("/x//sparks/./vela")).toBe("sparks");
    expect(at("/x/other/../sparks/vela")).toBe("sparks");
    expect(at("/x/sparks/../sparks-old")).toBe(`ran:${CC}`);
    expect(at("/x/sparks-old")).toBe(`ran:${CC}`);
    expect(at("/x/sparks-old/vela")).toBe(`ran:${CC}`);
    // no case is folded and no link is read
    expect(at("/x/Sparks/vela")).toBe(`ran:${CC}`);
    expect(at("/x")).toBe(`ran:${CC}`);
  });

  it("P1: placeOf — This Mac's set is ran:<kind>, a profile's set is profile:<set>", () => {
    expect(placeOf({ agent: CLAUDE, set: "native", cwd: "/work/app" }, homes, kindOf)).toBe(
      `ran:${CC}`,
    );
    expect(placeOf({ agent: CODEX, set: "native" }, homes, kindOf)).toBe(`ran:${CX}`);
    expect(placeOf({ agent: CLAUDE, set: "work", cwd: "/work/app" }, homes, kindOf)).toBe(
      "profile:work",
    );
  });

  it("P1: placeOf — a mark with no set that is not the sparks' has no bulk, and an agent with no kind is in no set at all", () => {
    expect(placeOf({ agent: CLAUDE, cwd: "/work/app" }, homes, kindOf)).toBeUndefined();
    expect(
      placeOf({ agent: KINDLESS, set: "native", cwd: "/work/app" }, homes, kindOf),
    ).toBeUndefined();
    expect(
      placeOf({ agent: KINDLESS, spark: SPARK, cwd: "/x/sparks/vela" }, homes, kindOf),
    ).toBeUndefined();
    expect(placeOf({ agent: "no-such-agent", set: "native" }, homes, kindOf)).toBeUndefined();
  });

  it("P1: placeOf — kindOf defaults to the catalog's reader", () => {
    expect(placeOf({ agent: CLAUDE, set: "native", cwd: "/work/app" }, homes)).toBe(`ran:${CC}`);
    expect(placeOf({ agent: KINDLESS, set: "native" }, homes)).toBeUndefined();
  });

  it("P1: placeOf — with no homes folder it refuses as the renderer does, and never places a crew run in a spark's folder with This Mac", () => {
    // HR-V2 (vfs-3a, 2026-11-27): with `homes: []` this run read as `ran:<kind>`
    const crew = { agent: CLAUDE, set: "native", cwd: "/x/sparks/vela" };
    expect(placeOf(crew, homes, kindOf)).toBe("sparks");
    expect(ruleOf(() => placeOf(crew, [], kindOf))).toBe("homes");
    expect(ruleOf(() => placeOf({ agent: CLAUDE, spark: SPARK }, [], kindOf))).toBe("homes");
    expect(ruleOf(() => renderStores(base({ homes: [] })))).toBe("homes");
  });
});

// ── S15.2: the table ──

describe("the table (S15.2)", () => {
  it("S15.2: profiles only — one store per set, each sign-in root whole, less the homes", () => {
    const record = renderStores(TABLE["profiles only"]());
    expect(record.stores).toEqual([
      {
        name: "profile-side",
        bulk: { of: "profile", set: "side" },
        sources: [
          {
            kind: CC,
            root: SIDE.root,
            label: "Side",
            set: "side",
            exclude: { projects: HOMES, sessions: [] },
          },
        ],
      },
      {
        name: "profile-work",
        bulk: { of: "profile", set: "work" },
        sources: [
          {
            kind: CC,
            root: WORK.root,
            label: "Work",
            profile_id: "claude:1a2b",
            set: "work",
            exclude: { projects: HOMES, sessions: [] },
          },
        ],
      },
    ]);
    // a profile's source has NO include key: it reads its root whole
    for (const store of record.stores)
      for (const held of store.sources) expect("include" in held).toBe(false);
    expect(record).toMatchObject({
      format: 2,
      delete: [],
      brought_in: [],
      retired: [],
      generations: {},
    });
    expect(record.updated_at).toBe(AT);
    expect("cleared_at" in record).toBe(false);
  });

  it("S15.2: This Mac only — one here store per agent, by session, less the homes; nothing reads an own root whole", () => {
    const record = renderStores(TABLE["This Mac only"]());
    expect(record.stores).toEqual([
      {
        name: "here-claude-code",
        bulk: { of: "ran-here", kind: CC },
        sources: [{ kind: CC, include: { sessions: ["a1", "a2"] }, exclude: { projects: HOMES } }],
      },
      {
        name: "here-codex",
        bulk: { of: "ran-here", kind: CX },
        sources: [{ kind: CX, include: { sessions: ["c1"] }, exclude: { projects: HOMES } }],
      },
    ]);
  });

  it("S15.2: brought in, with a session that ran here — the out store reads the own root whole, less what ran here and the homes", () => {
    const record = renderStores(TABLE["brought in, with a session that ran here"]());
    expect(record.stores).toEqual([
      {
        name: "here-codex",
        bulk: { of: "ran-here", kind: CX },
        sources: [{ kind: CX, include: { sessions: ["c1"] }, exclude: { projects: HOMES } }],
      },
      {
        name: "out-codex",
        bulk: { of: "outside", kind: CX },
        sources: [{ kind: CX, exclude: { sessions: ["c1"], projects: HOMES } }],
      },
    ]);
    expect(record.brought_in).toEqual([{ kind: CX, at: "2026-11-24T10:00:00Z" }]);
  });

  it("S15.2: brought in, with no session that ran here — the out store alone, its session exclude empty", () => {
    const record = renderStores(TABLE["brought in, with no session that ran here"]());
    expect(record.stores).toEqual([
      {
        name: "out-codex",
        bulk: { of: "outside", kind: CX },
        sources: [{ kind: CX, exclude: { sessions: [], projects: HOMES } }],
      },
    ]);
  });

  it("S15.2: not brought in — no out store, and no source without an include", () => {
    const record = renderStores(TABLE["not brought in"]());
    expect(namesOf(record)).toEqual(["here-codex"]);
    expect(record.stores.some((store) => store.bulk?.of === "outside")).toBe(false);
    for (const store of record.stores)
      for (const held of store.sources) expect(held.include).toBeDefined();
  });

  it("S15.2: a spark under a profile — named in its set's root of the sparks' store, which stands first; the kind's own root is taken by project alone", () => {
    const record = renderStores(TABLE["a spark under a profile"]());
    expect(namesOf(record)).toEqual(["sparks", "profile-work"]);
    expect(storeOf(record, "sparks")).toEqual({
      name: "sparks",
      bulk: { of: "sparks" },
      sources: [
        // the kind has a sparks' mark, so its own root is a source too: it names no session yet
        { kind: CC, include: { projects: HOMES, sessions: [] }, exclude: { sessions: [] } },
        {
          kind: CC,
          root: WORK.root,
          set: "work",
          include: { projects: HOMES, sessions: ["w-spark"] },
          exclude: { sessions: [] },
        },
      ],
    });
    // the sparks' source carries its root's set and nothing else of the profile
    expect(sourceIn(record, "sparks", CC, WORK.root)).not.toHaveProperty("label");
    expect(sourceIn(record, "sparks", CC, WORK.root)).not.toHaveProperty("profile_id");
    expect(sourceIn(record, "profile-work", CC, WORK.root).exclude).toEqual({
      projects: HOMES,
      sessions: [],
    });
  });

  it("S15.2: a spark on an own root, with an out store — the sparks' own-root source names it; the out store's exclude does not (the homes leave it out)", () => {
    const record = renderStores(TABLE["a spark on an own root, with an out store"]());
    expect(record.stores).toEqual([
      {
        name: "sparks",
        bulk: { of: "sparks" },
        sources: [
          {
            kind: CX,
            include: { projects: HOMES, sessions: ["x-spark"] },
            exclude: { sessions: [] },
          },
        ],
      },
      {
        name: "out-codex",
        bulk: { of: "outside", kind: CX },
        // ranHere ∪ T: the sparks' session is neither, so the list is empty (the table, not S15.5's old example)
        sources: [{ kind: CX, exclude: { sessions: [], projects: HOMES } }],
      },
    ]);
  });

  it("S15.2: a spark on an own root, with no out store — the sparks' store alone, and no here store: a spark's session is not ran-here", () => {
    const record = renderStores(TABLE["a spark on an own root, with no out store"]());
    expect(record.stores).toEqual([
      {
        name: "sparks",
        bulk: { of: "sparks" },
        sources: [
          {
            kind: CX,
            include: { projects: HOMES, sessions: ["x-spark"] },
            exclude: { sessions: [] },
          },
        ],
      },
    ]);
  });

  it("S15.2: a crew run in a spark's folder — it is the sparks', by its cwd alone, and is in no here list", () => {
    const input = TABLE["a crew run in a spark's folder"]();
    expect(input.marks[0]?.spark).toBeUndefined();
    const record = renderStores(input);
    expect(namesOf(record)).toEqual(["sparks"]);
    expect(sourceIn(record, "sparks", CC).include).toEqual({
      projects: HOMES,
      sessions: ["crew-1"],
    });
  });

  it("S15.2: a mark with no set — in no here list when it is not the sparks'; named in every profile-root source of its kind when it is", () => {
    const record = renderStores(TABLE["a mark with no set"]());
    expect(namesOf(record)).toEqual(["sparks", "profile-side", "profile-work"]);
    expect(storeOf(record, "sparks").sources).toEqual([
      { kind: CC, include: { projects: HOMES, sessions: [] }, exclude: { sessions: [] } },
      {
        kind: CC,
        root: SIDE.root,
        set: "side",
        include: { projects: HOMES, sessions: ["n-spark"] },
        exclude: { sessions: [] },
      },
      {
        kind: CC,
        root: WORK.root,
        set: "work",
        include: { projects: HOMES, sessions: ["n-spark"] },
        exclude: { sessions: [] },
      },
    ]);
    // its profile's store reads that root whole: the record names the other mark nowhere
    expect(JSON.stringify(record)).not.toContain("n-plain");
  });

  it("S15.2: a set with two roots of one kind — a spark's session is named in each root of its kind in its set, and in no other", () => {
    const record = renderStores(TABLE["a set with two roots of one kind"]());
    expect(
      storeOf(record, "sparks").sources.map((held) => [
        held.kind,
        held.root ?? null,
        held.include?.sessions,
      ]),
    ).toEqual([
      [CC, null, []],
      [CC, WORK_TWIN.root, ["w-spark"]],
      [CC, WORK.root, ["w-spark"]],
      [CX, WORK_CODEX.root, []],
    ]);
    // one store for the set, its sources by kind then root
    expect(storeOf(record, "profile-work").sources.map((held) => [held.kind, held.root])).toEqual([
      [CC, WORK_TWIN.root],
      [CC, WORK.root],
      [CX, WORK_CODEX.root],
    ]);
  });

  it("S15.2: the homes spelled two ways — both spellings are in every projects list, and a cwd under either is the sparks'", () => {
    const record = renderStores(TABLE["the homes spelled two ways"]());
    const both = ["/private/var/x/sparks", "/var/x/sparks"];
    const lists = record.stores.flatMap((store) =>
      store.sources.flatMap((held) => [held.include?.projects, held.exclude?.projects]),
    );
    const written = lists.filter((list) => list !== undefined);
    // the sparks' two sources take the homes in; the profile's, the here and the out source leave them out
    expect(written).toHaveLength(6);
    for (const list of written) expect(list).toEqual(both);
    expect(sourceIn(record, "sparks", CX).include?.sessions).toEqual(["s1"]);
    expect(sourceIn(record, "here-claude-code", CC).include?.sessions).toEqual(["a1"]);
  });

  it("S15.2: the order of the stores — sparks, every profile, every here, every out, each group by name", () => {
    const record = renderStores(TABLE["the order of the stores"]());
    expect(namesOf(record)).toEqual([
      "sparks",
      "profile-side",
      "profile-work",
      "here-claude-code",
      "here-codex",
      "out-claude-code",
      "out-codex",
    ]);
    // every store carries its bulk key: a bulk and its store are joined by it alone
    expect(record.stores.map((store) => store.bulk)).toEqual([
      { of: "sparks" },
      { of: "profile", set: "side" },
      { of: "profile", set: "work" },
      { of: "ran-here", kind: CC },
      { of: "ran-here", kind: CX },
      { of: "outside", kind: CC },
      { of: "outside", kind: CX },
    ]);
    expect(record.brought_in).toEqual([
      { kind: CC, at: "2026-11-25T10:00:00Z" },
      { kind: CX, at: "2026-11-24T10:00:00Z" },
    ]);
  });
});

// ── S15.5: the record as VibeField writes it ──

describe("the record as VibeField writes it (S15.5)", () => {
  it("S15.5: the story renders to index-enrollment.format2.vibefield.json — the table wins where the old example differed", () => {
    // The file as it is on disk, never through the schema (which could drop or default a key), corrected in the test
    // in the two rows where the old example was not what the table renders, so this row is green on either side of
    // the fixture's own correction: the rootless Claude Code source first in the sparks' store (that kind has a here
    // store), and out-codex's session exclude empty (ranHere ∪ T holds nothing: `0199…` is the sparks', left out by
    // the homes folder). Then the two are compared as JSON.
    const corrected = fixture("index-enrollment.format2.vibefield.json") as IndexEnrollmentRecordV2;
    const sparks = storeOf(corrected, "sparks");
    if (!sparks.sources.some((held) => held.kind === CC && held.root === undefined))
      sparks.sources.unshift({
        kind: CC,
        include: { projects: [`${F1}/sparks`], sessions: [] },
        exclude: { sessions: [] },
      });
    const outside = sourceIn(corrected, "out-codex", CX);
    if (outside.exclude !== undefined) outside.exclude.sessions = [];

    const record = renderStores(story());
    expect(JSON.parse(JSON.stringify(record))).toStrictEqual(JSON.parse(JSON.stringify(corrected)));
    // and the renderer's bytes are the file's, key for key in the file's own order
    expect(JSON.stringify(record)).toBe(JSON.stringify(corrected));
    // the open point, pinned: by the table the sparks' store has a source over Claude Code's own root, and
    // out-codex does not list the sparks' session
    expect(storeOf(record, "sparks").sources.map((held) => [held.kind, held.root ?? null])).toEqual(
      [
        [CC, null],
        [CC, `${F1}/agents/profiles/work/claude-1a2b3c4d`],
        [CX, null],
      ],
    );
    expect(sourceIn(record, "out-codex", CX).exclude?.sessions).toEqual([]);
    expect(Object.keys(record)).toEqual([
      "format",
      "stores",
      "delete",
      "brought_in",
      "retired",
      "generations",
      "cleared_at",
      "updated_at",
    ]);
  });

  it("S15.5: validateStores accepts the fixture as it stands, and refusalOf reads it", () => {
    const file = IndexEnrollmentRecordV2.parse(fixture("index-enrollment.format2.vibefield.json"));
    expect(refusalOf(file, { ownRoots })).toBeUndefined();
    expect(ruleOf(() => validateStores(file, story()))).toBe("accepted");
  });
});

// ── I1: consent ──

describe("I1: only a profile's or an outside store's source omits include", () => {
  it("I1: over every case of the table — no source without an include outside a profile's or an outside store, and no include that names nothing", () => {
    const inputs = [...Object.values(TABLE).map((make) => make()), story()];
    let whole = 0;
    let taking = 0;
    for (const input of inputs) {
      const record = renderStores(input);
      // as it would be written: an `undefined` key is gone after the round trip
      const written = JSON.parse(JSON.stringify(record)) as IndexEnrollmentRecordV2;
      expect(written).toEqual(record);
      for (const store of written.stores)
        for (const held of store.sources) {
          if (!("include" in held) || held.include === null || held.include === undefined) {
            whole += 1;
            expect(["profile", "outside"]).toContain(store.bulk?.of);
            continue;
          }
          taking += 1;
          expect(held.include).not.toBeNull();
          const named = (held.include.projects?.length ?? 0) + (held.include.sessions?.length ?? 0);
          expect(named, `${store.name} ${held.kind}`).toBeGreaterThan(0);
          // only the sparks' store takes in by project, and only the homes
          if (held.include.projects !== undefined) {
            expect(store.bulk?.of).toBe("sparks");
            expect(held.include.projects).toEqual([...input.homes].sort());
          }
        }
    }
    expect(whole).toBeGreaterThan(8);
    expect(taking).toBeGreaterThan(12);
  });

  it("I1: the validator refuses each hand-made breach — a here source with no include, with include: {}, with include: null, and one that lost its include to an undefined", () => {
    const input = TABLE["brought in, with a session that ran here"]();
    const good = renderStores(input);
    expect(ruleOf(() => validateStores(good, input))).toBe("accepted");
    const breach = (change: (held: IndexStoreSource) => IndexStoreSource): string => {
      const record = structuredClone(good);
      const here = storeOf(record, "here-codex");
      here.sources = here.sources.map(change);
      return ruleOf(() => validateStores(record, input));
    };
    expect(
      breach((held) => {
        const { include: _include, ...rest } = held;
        return rest;
      }),
    ).toBe("I1");
    expect(breach((held) => ({ ...held, include: {} }))).toBe("I1");
    expect(breach((held) => ({ ...held, include: { projects: [], sessions: [] } }))).toBe("I1");
    expect(breach((held) => ({ ...held, include: null }))).toBe("I1");
    // the slip a conditional include makes: the key is there, its value is not, and JSON drops it
    const lost = (held: IndexStoreSource): IndexStoreSource => ({ ...held, include: undefined });
    expect(breach(lost)).toBe("I1");
    const record = structuredClone(good);
    const here = storeOf(record, "here-codex");
    here.sources = here.sources.map(lost);
    const written = JSON.parse(JSON.stringify(record)) as IndexEnrollmentRecordV2;
    expect("include" in sourceIn(written, "here-codex", CX)).toBe(false);
    expect(ruleOf(() => validateStores(written, input))).toBe("I1");
  });

  it("I1: a root read whole is a sign-in root of its own profile, or the own root of the kind its outside store brought in", () => {
    const input = base({
      profileRoots: [WORK],
      broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]),
      marks: [sparkMark(CLAUDE, "w-spark", { set: "work" })],
    });
    const good = renderStores(input);
    const breach = (name: string, change: (held: IndexStoreSource) => IndexStoreSource): string => {
      const record = structuredClone(good);
      const store = storeOf(record, name);
      store.sources = store.sources.map(change);
      return ruleOf(() => validateStores(record, input));
    };
    // a profile's store over a root that is no sign-in root of its set
    expect(
      breach("profile-work", (held) => ({ ...held, root: `${DATA}/agents/profiles/other/x` })),
    ).toBe("I1");
    // a profile's store over an agent's own root: that would read a person's folder with no decision
    expect(
      breach("profile-work", (held) => {
        const { root: _root, ...rest } = held;
        return rest;
      }),
    ).toBe("I1");
    // an outside store that reads another kind's own root, or a root that is not an own root
    expect(breach("out-codex", (held) => ({ ...held, kind: "grok" }))).toBe("I1");
    expect(breach("out-codex", (held) => ({ ...held, root: "/srv/elsewhere" }))).toBe("I1");
    // a take-in by a folder that is not the sparks' homes
    expect(
      breach("sparks", (held) => ({
        ...held,
        include: { ...held.include, projects: ["/Users/u/work"] },
      })),
    ).toBe("I1");
  });

  it("I1: asked of what a store withholds too — a profile store's withheld entry over a root that is no sign-in root is refused (the fifth contract review's 3; red before 2026-11-28)", () => {
    const input = base({ profileRoots: [WORK], refusedKinds: new Set([WORK.kind]) });
    const good = renderStores(input);
    expect(storeOf(good, "profile-work").withheld).toMatchObject([
      { kind: WORK.kind, root: WORK.root },
    ]);
    expect(ruleOf(() => validateStores(good, input))).toBe("accepted");
    const record = structuredClone(good);
    const store = storeOf(record, "profile-work");
    store.withheld = (store.withheld ?? []).map((held) => ({
      ...held,
      root: `${DATA}/agents/profiles/other/x`,
    }));
    expect(ruleOf(() => validateStores(record, input))).toBe("I1");
  });

  it("I1: every store has a bulk this build knows, and no two stores share one", () => {
    const input = TABLE["This Mac only"]();
    const good = renderStores(input);
    const without = structuredClone(good);
    delete storeOf(without, "here-codex").bulk;
    expect(ruleOf(() => validateStores(without, input))).toBe("I1");
    const unknown = structuredClone(good);
    storeOf(unknown, "here-codex").bulk = { of: "a-later-kind-of-bulk" };
    expect(ruleOf(() => validateStores(unknown, input))).toBe("I1");
    const keyless = structuredClone(good);
    storeOf(keyless, "here-codex").bulk = { of: "ran-here" };
    expect(ruleOf(() => validateStores(keyless, input))).toBe("I1");
    const twin = structuredClone(good);
    storeOf(twin, "here-codex").bulk = { of: "ran-here", kind: CC };
    expect(ruleOf(() => validateStores(twin, input))).toBe("I1");
  });

  it("I1: an empty homes is refused, by the renderer and by the validator: nothing would separate the sparks from the rest", () => {
    const good = renderStores(TABLE["profiles only"]());
    expect(ruleOf(() => renderStores(base({ homes: [], profileRoots: [WORK] })))).toBe("homes");
    expect(
      ruleOf(() => validateStores(good, base({ homes: [], profileRoots: [WORK, SIDE] }))),
    ).toBe("homes");
  });

  // HR-V2 (vfs-3a, 2026-11-27): an empty map of own roots read as every kind excused, and the
  // renderer wrote every store with no source at all, which the validator accepted
  it("I1: an empty map of own roots is refused, by the renderer and by the validator: every source would be left out", () => {
    const input = TABLE["profiles only"]();
    const good = renderStores(input);
    expect(good.stores.some((store) => store.sources.length > 0)).toBe(true);
    expect(ruleOf(() => renderStores({ ...input, ownRoots: new Map() }))).toBe("own-roots");
    expect(ruleOf(() => renderStores(base({ ownRoots: new Map() })))).toBe("own-roots");
    // what the renderer wrote before the guard: every store, no source in any (each kind excused)
    const bare = renderStores({ ...input, refusedKinds: new Set(ownRoots.keys()) });
    expect(bare.stores.length).toBe(good.stores.length);
    for (const store of bare.stores) expect(store.sources).toEqual([]);
    expect(
      ruleOf(() => validateStores(bare, { ...input, previous: good, ownRoots: new Map() })),
    ).toBe("own-roots");
    // one kind with no own root is that kind excused, as before, never a refusal
    const fewer = new Map([...ownRoots].filter(([kind]) => kind !== CX));
    expect(ruleOf(() => renderStores({ ...input, ownRoots: fewer }))).toBe("accepted");
  });
});

// ── I2: the decision ──

describe("I2: an outside store exists exactly when its kind is brought in", () => {
  it("I2: brought in and no store — refused", () => {
    const input = TABLE["brought in, with a session that ran here"]();
    const record = renderStores(input);
    record.stores = record.stores.filter((store) => store.name !== "out-codex");
    expect(ruleOf(() => validateStores(record, input))).toBe("I2");
    // and a second store for one kind is refused the same
    const twice = renderStores(input);
    twice.stores.push({ ...storeOf(twice, "out-codex"), name: "out-codex-twin" });
    expect(ruleOf(() => validateStores(twice, input))).toBe("I2");
  });

  it("I2: a store and not brought in — refused, and the renderer writes none", () => {
    const input = TABLE["brought in, with a session that ran here"]();
    const record = renderStores(input);
    const ended = { ...input, broughtIn: new Map<string, string>() };
    expect(ruleOf(() => validateStores(record, ended))).toBe("I2");
    expect(namesOf(renderStores(ended))).toEqual(["here-codex"]);
    // a decision that ended without its store being deleted is refused, never left to be retired by omission
    expect(ruleOf(() => renderStores({ ...ended, previous: record }))).toBe("I9");
    const cleared = renderStores({
      ...ended,
      previous: record,
      deleted: ["out-codex"],
      generations: { "out-codex": 2 },
    });
    expect(namesOf(cleared)).toEqual(["here-codex"]);
    expect(cleared.delete).toEqual(["out-codex"]);
  });
});

// ── I3: a deleted name is never reused ──

describe("I3: a name that was deleted is never named again", () => {
  it("I3: a generation behind delete steps past every deleted name", () => {
    const first = base({ marks: [mark(CLAUDE, "a1")] });
    const before = renderStores(first);
    // This Mac's Claude Code cleared once: a1 tombstoned, the name deleted, the generation bumped
    const clear: SetsInput = {
      ...first,
      marks: [mark(CLAUDE, "a2")],
      tombs: [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")],
      previous: before,
      deleted: ["here-claude-code"],
      generations: { "here-claude-code": 2 },
    };
    const after = renderStores(clear);
    expect(namesOf(after)).toEqual(["here-claude-code-g2"]);
    // the generations lost and the rest of the record standing: the store keeps the name after the deleted one, its
    // lists are carried, and the record says that generation again
    const behind = renderStores({ ...clear, previous: after, generations: {} });
    expect(behind).toEqual(after);
    // with the tomb lost too, the delete alone holds the name
    expect(renderStores({ ...clear, previous: after, generations: {}, tombs: [] }).stores).toEqual(
      after.stores,
    );
    // past every deleted generation, not only the first one
    const far: SetsInput = {
      ...clear,
      previous: null,
      deleted: ["here-claude-code", "here-claude-code-g2", "here-claude-code-g3"],
    };
    const farRecord = renderStores(far);
    expect(namesOf(farRecord)).toEqual(["here-claude-code-g4"]);
    expect(farRecord.generations).toEqual({ "here-claude-code": 4 });
    expect(farRecord.delete).toEqual([
      "here-claude-code",
      "here-claude-code-g2",
      "here-claude-code-g3",
    ]);
    // and a render over its own output changes nothing
    expect(renderStores({ ...far, previous: farRecord })).toEqual(farRecord);
  });

  it("I3: a tomb holds a name for good only when the name is its own bulk's: another bulk's, an outside store's and a name no generation gives are left alone", () => {
    const input = base({
      broughtIn: new Map([[CX, "2026-11-24T10:00:00Z"]]),
      marks: [mark(CLAUDE, "a1"), mark(CODEX, "c1")],
      tombs: [
        // another bulk's store: This Mac's Codex bulk never names Claude Code's
        tomb(CLAUDE, "x1", `ran:${CX}`, "here-claude-code"),
        // an outside store: its clear writes no tomb
        tomb(CODEX, "x2", `out:${CX}`, "out-codex"),
        // no generation of its own bulk gives these names
        tomb(CLAUDE, "x3", `ran:${CC}`, "here-claude-code-old"),
        tomb(CLAUDE, "x4", `ran:${CC}`, "here-claude-code-g1"),
        // a bulk that is not one, and a tomb that names no store
        tomb(CLAUDE, "x5", "a-bulk-that-is-not-one", "here-claude-code"),
        tomb(CLAUDE, "x6", `ran:${CC}`, ""),
      ],
    });
    const record = renderStores(input);
    expect(namesOf(record)).toEqual(["here-claude-code", "here-codex", "out-codex"]);
    expect(record.delete).toEqual([]);
    // a tomb of its own bulk's third generation: no generation up to it is named again, and the one name the tomb
    // holds is written into delete
    const third = renderStores({
      ...input,
      tombs: [tomb(CLAUDE, "x7", `ran:${CC}`, "here-claude-code-g3")],
    });
    expect(namesOf(third)).toEqual(["here-claude-code-g4", "here-codex", "out-codex"]);
    expect(third.delete).toEqual(["here-claude-code-g3"]);
    expect(third.generations).toEqual({ "here-claude-code": 4 });
  });

  it("I3: the validator refuses a record that keeps a name a tomb holds, or leaves it out of delete; a store the previous record lists is the clear I8 finishes", () => {
    const input = base({
      marks: [mark(CLAUDE, "a2")],
      tombs: [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")],
    });
    const good = renderStores(input);
    expect(namesOf(good)).toEqual(["here-claude-code-g2"]);
    const reused = structuredClone(good);
    (reused.stores[0] as IndexStoreSpec).name = "here-claude-code";
    reused.delete = [];
    expect(ruleOf(() => validateStores(reused, input))).toBe("I3");
    const undeleted = structuredClone(good);
    undeleted.delete = [];
    expect(ruleOf(() => validateStores(undeleted, input))).toBe("I3");
    // the tombs written and the record not changed yet: the previous record lists the store, and it stays for I8
    const before = renderStores(base({ marks: [mark(CLAUDE, "a1"), mark(CLAUDE, "a2")] }));
    const midway = renderStores({ ...input, previous: before });
    expect(namesOf(midway)).toEqual(["here-claude-code"]);
    expect(midway.delete).toEqual([]);
    expect(unfinishedClears(midway, input.tombs)).toEqual([
      { bulk: `ran:${CC}`, store: "here-claude-code" },
    ]);
  });

  it("I3: after a render stepped a generation, a clear named from the record's store moves the bulk on; one named from the model's lagging count deletes nothing live", () => {
    const first = tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code");
    const input = base({ marks: [mark(CLAUDE, "a2")], tombs: [first] });
    // the record lost after a finished clear: the standing tomb steps the store past the name it holds, and the
    // record says the generation the model's own count (none) does not
    const lost = renderStores(input);
    expect(namesOf(lost)).toEqual(["here-claude-code-g2"]);
    expect(lost.generations).toEqual({ "here-claude-code": 2 });
    const ranStore = lost.stores.find((store) => store.bulk?.of === "ran-here")?.name;
    expect(ranStore).toBe("here-claude-code-g2");
    // a2 cleared by a model that composed the store from its own count: its tomb names a store already in delete,
    // the live -g2 keeps its name and what it holds, and nothing is left to finish. The clear did nothing.
    const laggingTombs = [first, tomb(CLAUDE, "a2", `ran:${CC}`, "here-claude-code")];
    const lagging = renderStores({
      ...input,
      marks: [],
      tombs: laggingTombs,
      previous: lost,
      deleted: ["here-claude-code"],
      generations: { "here-claude-code": 2 },
    });
    expect(namesOf(lagging)).toEqual(["here-claude-code-g2"]);
    expect(lagging.delete).toEqual(["here-claude-code"]);
    expect(unfinishedClears(lagging, laggingTombs)).toEqual([]);
    // the same clear named from the record: the store the record writes for the bulk is deleted, and the next starts
    const read = renderStores({
      ...input,
      marks: [],
      tombs: [first, tomb(CLAUDE, "a2", `ran:${CC}`, ranStore as string)],
      previous: lost,
      deleted: [...(lost.delete ?? []), ranStore as string],
      generations: { ...lost.generations, "here-claude-code": 3 },
    });
    expect(namesOf(read)).toEqual(["here-claude-code-g3"]);
    expect(read.delete).toEqual(["here-claude-code", "here-claude-code-g2"]);
    expect(read.generations).toEqual({ "here-claude-code": 3 });
  });

  it("I3's reach: a lost record whose clear left no tomb standing is named from what the input gives — seeded from rosetta's list of stores, the live generation is kept and every one below it deleted", () => {
    const later = { at: "2026-11-26T07:00:00.000Z" };
    // one clear of This Mac's Claude Code (a1 tombstoned against here-claude-code), then a1 ran here again: its tomb
    // no longer stands (S14.1), and the record is lost. No input names generation 2, so the render cannot know it:
    // the name rosetta deleted is named again and the live -g2 is in neither stores nor delete
    const marks = [mark(CLAUDE, "a1", later), mark(CLAUDE, "a2")];
    const blind = renderStores(base({ marks }));
    expect(namesOf(blind)).toEqual(["here-claude-code"]);
    expect(blind.delete).toEqual([]);
    // the input seeded from rosetta's list of stores (it lists retired and deleting folders too): each bulk's highest
    // generation there, and every lower one in deleted. The live store is kept, the ones below it deleted
    const seeded = renderStores(
      base({ marks, generations: { "here-claude-code": 2 }, deleted: ["here-claude-code"] }),
    );
    expect(namesOf(seeded)).toEqual(["here-claude-code-g2"]);
    expect(seeded.delete).toEqual(["here-claude-code"]);
    expect(unfinishedClears(seeded, [])).toEqual([]);
    // two clears, the first one's tomb standing and the second one's lifted: the tomb reaches generation 2 alone
    const two = [mark(CLAUDE, "a2", later), mark(CLAUDE, "a3")];
    const standing = [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")];
    const short = renderStores(base({ marks: two, tombs: standing }));
    expect(namesOf(short)).toEqual(["here-claude-code-g2"]);
    expect(short.delete).toEqual(["here-claude-code"]);
    const full = renderStores(
      base({
        marks: two,
        tombs: standing,
        generations: { "here-claude-code": 3 },
        deleted: ["here-claude-code", "here-claude-code-g2"],
      }),
    );
    expect(namesOf(full)).toEqual(["here-claude-code-g3"]);
    expect(full.delete).toEqual(["here-claude-code", "here-claude-code-g2"]);
    expect(sourceIn(full, "here-claude-code-g3", CC).include?.sessions).toEqual(["a2", "a3"]);
    expect(unfinishedClears(full, standing)).toEqual([]);
  });
});

// ── I4: bounds and order ──

describe("I4: over a bound is a refusal, never a cut", () => {
  const many = (count: number): string[] => Array.from({ length: count }, (_, i) => `s-${i}`);

  it("I4: 100,001 sessions are refused under bounds, and 100,000 are written whole", () => {
    expect(INDEX_SETS.SESSIONS_MAX).toBe(100_000);
    const over = base({ marks: many(100_001).map((id) => mark(CLAUDE, id)) });
    expect(ruleOf(() => renderStores(over))).toBe("bounds");
    const full = renderStores(base({ marks: many(100_000).map((id) => mark(CLAUDE, id)) }));
    expect(sourceIn(full, "here-claude-code", CC).include?.sessions).toHaveLength(100_000);
    // S1's half says the same of a hand-made record, in an include and in an exclude
    const list = many(100_001);
    const record = (held: IndexStoreSource) => ({
      format: 2,
      stores: [{ name: "alpha", sources: [held] }],
    });
    expect(refusalOf(record({ kind: CC, include: { sessions: list } }), { ownRoots })?.rule).toBe(
      "bounds",
    );
    expect(refusalOf(record({ kind: CC, exclude: { sessions: list } }), { ownRoots })?.rule).toBe(
      "bounds",
    );
    expect(
      refusalOf(record({ kind: CC, include: { sessions: list.slice(1) } }), { ownRoots }),
    ).toBeUndefined();
  });

  it("I4: 100,001 tombs of one agent are refused under bounds on its outside source and on each of its profile sources, and nothing is cut", () => {
    // Today's letter (S15.2 copies T(kind) into every profile and outside source of the kind; I4 refuses the whole
    // record), pinned so the ceiling stays in sight. S15.3 does not yet say where it lies or what a clear that would
    // cross it does: HR-V2 (2026-11-27) leaves it open, and this row changes with it.
    const tombs = many(100_001).map((id) => tomb(CODEX, id, `ran:${CX}`, "here-codex"));
    const cleared = { tombs, deleted: ["here-codex"], generations: { "here-codex": 2 } };
    const refusal = (input: SetsInput): string => {
      try {
        renderStores(input);
      } catch (error) {
        if (error instanceof SetsRefusal) return `${error.rule} ${error.message}`;
        throw error;
      }
      return "accepted";
    };
    const brought = new Map([[CX, "2026-11-24T10:00:00Z"]]);
    expect(refusal(base({ ...cleared, broughtIn: brought }))).toMatch(
      /^bounds .*store "out-codex" source #1: exclude\.sessions holds 100001, over 100000$/,
    );
    // none of those sessions lived in the profile's root, and its source is over the bound all the same
    expect(refusal(base({ ...cleared, profileRoots: [WORK_CODEX] }))).toMatch(
      /^bounds .*store "profile-work" source #1: exclude\.sessions holds 100001, over 100000$/,
    );
    // with no source that reads Codex's roots whole, the record is written
    expect(namesOf(renderStores(base(cleared)))).toEqual(["here-codex-g2"]);
    // at the bound itself every list is written whole
    const full = renderStores(
      base({ ...cleared, tombs: tombs.slice(1), broughtIn: brought, profileRoots: [WORK_CODEX] }),
    );
    expect(sourceIn(full, "out-codex", CX).exclude?.sessions).toHaveLength(100_000);
    expect(sourceIn(full, "profile-work", CX, WORK_CODEX.root).exclude?.sessions).toHaveLength(
      100_000,
    );
  });

  it("I4: 4,097 projects are refused under bounds, and nothing is cut", () => {
    expect(INDEX_SETS.PROJECTS_MAX).toBe(4096);
    const homes = Array.from({ length: 4097 }, (_, i) => `/homes/${i}/sparks`);
    expect(ruleOf(() => renderStores(base({ homes, profileRoots: [WORK] })))).toBe("bounds");
    const full = renderStores(base({ homes: homes.slice(1), profileRoots: [WORK] }));
    expect(sourceIn(full, "profile-work", CC, WORK.root).exclude?.projects).toHaveLength(4096);
    const record = {
      format: 2,
      stores: [{ name: "alpha", sources: [{ kind: CC, exclude: { projects: homes } }] }],
    };
    expect(refusalOf(record, { ownRoots })?.rule).toBe("bounds");
  });

  it("I4: stores out of precedence order are refused", () => {
    const input = TABLE["the order of the stores"]();
    const good = renderStores(input);
    const swapped = structuredClone(good);
    swapped.stores = [...swapped.stores.slice(1), storeOf(swapped, "sparks")];
    expect(ruleOf(() => validateStores(swapped, input))).toBe("I4");
    const byName = structuredClone(good);
    const [sparks, side, work, ...rest] = byName.stores as [
      IndexStoreSpec,
      IndexStoreSpec,
      IndexStoreSpec,
      ...IndexStoreSpec[],
    ];
    byName.stores = [sparks, work, side, ...rest];
    expect(ruleOf(() => validateStores(byName, input))).toBe("I4");
  });
});

// ── I5: no silent purge ──

describe("I5: no id leaves a here include or an exclude.sessions but by a line of the marks", () => {
  const brought = new Map([[CC, "2026-11-24T10:00:00Z"]]);
  const first = (): SetsInput =>
    base({
      profileRoots: [WORK],
      broughtIn: brought,
      marks: [mark(CLAUDE, "a1"), mark(CLAUDE, "a2")],
      tombs: [tomb(CLAUDE, "t1", `ran:${CC}`, "here-claude-code-old")],
    });

  it("I5: a mark lost between two renders leaves the here include and the out exclude as they were", () => {
    const before = renderStores(first());
    expect(sourceIn(before, "here-claude-code", CC).include?.sessions).toEqual(["a1", "a2"]);
    expect(sourceIn(before, "out-claude-code", CC).exclude?.sessions).toEqual(["a1", "a2", "t1"]);
    const after = renderStores({ ...first(), marks: [mark(CLAUDE, "a1")], previous: before });
    expect(after).toEqual(before);
    // without the previous record the lost mark's session would have left both lists
    const forgetful = renderStores({ ...first(), marks: [mark(CLAUDE, "a1")] });
    expect(sourceIn(forgetful, "here-claude-code", CC).include?.sessions).toEqual(["a1"]);
  });

  it("I5: a tombstone lost between two renders leaves every exclude as it was", () => {
    const before = renderStores(first());
    expect(sourceIn(before, "profile-work", CC, WORK.root).exclude?.sessions).toEqual(["t1"]);
    const after = renderStores({ ...first(), tombs: [], previous: before });
    expect(after).toEqual(before);
    expect(sourceIn(after, "profile-work", CC, WORK.root).exclude?.sessions).toEqual(["t1"]);
    expect(sourceIn(after, "out-claude-code", CC).exclude?.sessions).toEqual(["a1", "a2", "t1"]);
  });

  it("I5: only a tombstone takes an id out of a here include", () => {
    const before = renderStores(first());
    const after = renderStores({
      ...first(),
      marks: [mark(CLAUDE, "a1")],
      tombs: [...first().tombs, tomb(CLAUDE, "a2", `ran:${CC}`, "here-claude-code")],
      previous: before,
    });
    expect(sourceIn(after, "here-claude-code", CC).include?.sessions).toEqual(["a1"]);
    // the cleared session stays out of the root that is read whole
    expect(sourceIn(after, "out-claude-code", CC).exclude?.sessions).toEqual(["a1", "a2", "t1"]);
    // with every session tombstoned the store stays, with no source: never an empty include
    const emptied = renderStores({
      ...first(),
      marks: [],
      tombs: [
        ...first().tombs,
        tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code"),
        tomb(CLAUDE, "a2", `ran:${CC}`, "here-claude-code"),
      ],
      previous: before,
    });
    expect(storeOf(emptied, "here-claude-code").sources).toEqual([]);
  });

  it("I5: only a later mark takes an id out of an exclude", () => {
    const before = renderStores(first());
    // it runs again, under the profile: no tombstone stands, and a live mark names it
    const after = renderStores({
      ...first(),
      marks: [...first().marks, mark(CLAUDE, "t1", { set: "work" })],
      tombs: [],
      previous: before,
    });
    expect(sourceIn(after, "profile-work", CC, WORK.root).exclude?.sessions).toEqual([]);
    expect(sourceIn(after, "out-claude-code", CC).exclude?.sessions).toEqual(["a1", "a2"]);
    // and when it runs again on This Mac the table decides where it goes: ran here, so the out store leaves it out
    const here = renderStores({
      ...first(),
      marks: [...first().marks, mark(CLAUDE, "t1")],
      tombs: [],
      previous: before,
    });
    expect(sourceIn(here, "here-claude-code", CC).include?.sessions).toEqual(["a1", "a2", "t1"]);
    expect(sourceIn(here, "out-claude-code", CC).exclude?.sessions).toEqual(["a1", "a2", "t1"]);
    expect(sourceIn(here, "profile-work", CC, WORK.root).exclude?.sessions).toEqual([]);
  });

  it("I5: a new generation starts from the marks alone", () => {
    const before = renderStores(first());
    const after = renderStores({
      ...first(),
      marks: [mark(CLAUDE, "a1")],
      previous: before,
      generations: { "here-claude-code": 2 },
      deleted: ["here-claude-code"],
    });
    expect(namesOf(after)).toEqual(["profile-work", "here-claude-code-g2", "out-claude-code"]);
    // the lost mark's session is not carried into the new name: that is the only way a list starts again
    expect(sourceIn(after, "here-claude-code-g2", CC).include?.sessions).toEqual(["a1"]);
    expect(after.delete).toEqual(["here-claude-code"]);
    // a generation with no session yet is a store with no source
    const empty = renderStores({
      ...first(),
      marks: [],
      previous: before,
      generations: { "here-claude-code": 2 },
      deleted: ["here-claude-code"],
    });
    expect(storeOf(empty, "here-claude-code-g2")).toEqual({
      name: "here-claude-code-g2",
      bulk: { of: "ran-here", kind: CC },
      sources: [],
    });
  });

  it("I5: a later mark that places the session with the sparks leaves the id in its here list too; the sparks' store, earlier in order, takes it", () => {
    const before = renderStores(first());
    const after = renderStores({
      ...first(),
      marks: [mark(CLAUDE, "a1"), sparkMark(CLAUDE, "a2")],
      previous: before,
    });
    expect(namesOf(after).slice(0, 1)).toEqual(["sparks"]);
    expect(sourceIn(after, "sparks", CC).include?.sessions).toEqual(["a2"]);
    expect(sourceIn(after, "here-claude-code", CC).include?.sessions).toEqual(["a1", "a2"]);
  });

  it("I5: a sparks' source keeps an exclude id when its Sparks tomb is lost, and lets it go only when a live mark names it", () => {
    // HR-V2 (vfs-3a, 2026-11-27): no row carried a sparks' source's exclude
    const opening = base({
      marks: [sparkMark(CODEX, "sp-b")],
      tombs: [tomb(CODEX, "sp-x", "sparks", "sparks-old")],
    });
    const a = renderStores(opening);
    expect(sourceIn(a, "sparks", CX).exclude?.sessions).toEqual(["sp-x"]);
    // the tomb lost: the carried exclude stands, and the record is as it was
    expect(renderStores({ ...opening, tombs: [], previous: a })).toEqual(a);
    // a live mark names it again: the exclude lets it go
    const c = renderStores({
      ...opening,
      tombs: [],
      marks: [...opening.marks, mark(CODEX, "sp-x")],
      previous: a,
    });
    expect(sourceIn(c, "sparks", CX).exclude?.sessions).toEqual([]);
    // and the validator refuses a render that let it go with no live mark naming it
    const dropped = renderStores({ ...opening, tombs: [], previous: a });
    sourceIn(dropped, "sparks", CX).exclude = { sessions: [] };
    expect(ruleOf(() => validateStores(dropped, { ...opening, tombs: [], previous: a }))).toBe(
      "I5",
    );
  });

  it("I5: the validator refuses a record that dropped an id the marks did not take out, and its words name no session", () => {
    const input = first();
    const before = renderStores(input);
    const next = { ...input, previous: before };
    const dropped = renderStores(next);
    const here = sourceIn(dropped, "here-claude-code", CC);
    here.include = { sessions: ["a1"] };
    let refusal: unknown;
    try {
      validateStores(dropped, { ...next, marks: [mark(CLAUDE, "a1")] });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(SetsRefusal);
    expect((refusal as SetsRefusal).rule).toBe("I5");
    expect((refusal as SetsRefusal).message).toContain("here-claude-code");
    expect((refusal as SetsRefusal).message).not.toContain("a2");
    const unexcluded = renderStores(next);
    sourceIn(unexcluded, "profile-work", CC, WORK.root).exclude = { projects: HOMES, sessions: [] };
    // I6 sees it first while the tombstone stands; with the tombstone lost only the previous record can tell
    expect(ruleOf(() => validateStores(unexcluded, next))).toBe("I6");
    expect(ruleOf(() => validateStores(unexcluded, { ...next, tombs: [] }))).toBe("I5");
  });
});

// ── I6: a tombstone stands ──

describe("I6: a tombstone stands whenever it was written and whatever its set", () => {
  /** S1 rule 3, on one source: what rosetta would select. A session with no recorded folder matches no project
   * clause, in include or in exclude. */
  const selects = (held: IndexStoreSource, id: string, cwd: string | undefined): boolean => {
    const underAny = (folders: readonly string[] | undefined): boolean =>
      cwd !== undefined &&
      (folders ?? []).some((folder) => cwd === folder || cwd.startsWith(`${folder}/`));
    const include = held.include;
    const taken =
      include === undefined ||
      include === null ||
      (include.sessions ?? []).includes(id) ||
      underAny(include.projects);
    return (
      taken && !(held.exclude?.sessions ?? []).includes(id) && !underAny(held.exclude?.projects)
    );
  };
  const tombs = [
    // with its set
    tomb(CLAUDE, "t-set", `ran:${CC}`, "here-claude-code-old", { set: "native" }),
    // with no set
    tomb(CLAUDE, "t-noset", `ran:${CC}`, "here-claude-code-old"),
    // of another set
    tomb(CLAUDE, "t-other", "profile:side", "profile-side", { set: "side" }),
    // written before the bring-in
    tomb(CLAUDE, "t-early", `out:${CC}`, "out-claude-code-old", { at: "2026-11-01T00:00:00.000Z" }),
    // the Sparks bulk's own
    tomb(CLAUDE, "t-sparks", "sparks", "sparks-old"),
  ];
  const input = (): SetsInput =>
    base({
      profileRoots: [WORK],
      broughtIn: new Map([[CC, "2026-11-24T10:00:00Z"]]),
      marks: [mark(CLAUDE, "live-1"), sparkMark(CLAUDE, "spark-1", { set: "work" })],
      tombs,
    });

  it("I6: after a render no source selects a tombstoned session — with its set, with no set, of another set, and one written before the bring-in", () => {
    const record = renderStores(input());
    expect(namesOf(record)).toEqual([
      "sparks",
      "profile-work",
      "here-claude-code",
      "out-claude-code",
    ]);
    let judged = 0;
    for (const store of record.stores)
      for (const held of store.sources)
        for (const grave of tombs)
          for (const cwd of [undefined, "/work/app", VELA]) {
            // The one pair the model does not hold for, in words: a sparks' source and a tombstone of ANOTHER bulk.
            // No other bulk's clear takes a session out of the sparks' store (I7), so a session that worked in a
            // spark's home is still the sparks' to read after History's own clears.
            if (store.bulk?.of === "sparks" && grave.bulk !== "sparks") continue;
            judged += 1;
            expect(
              selects(held, grave.session, cwd),
              `${store.name} ${held.root ?? "own"} ${grave.session} ${cwd}`,
            ).toBe(false);
          }
    expect(judged).toBe(3 * 5 * 3 + 2 * 1 * 3);
    // every root that is read whole names each of the five in its exclude
    const all = ["t-early", "t-noset", "t-other", "t-set", "t-sparks"];
    expect(sourceIn(record, "profile-work", CC, WORK.root).exclude?.sessions).toEqual(all);
    expect(sourceIn(record, "out-claude-code", CC).exclude?.sessions).toEqual(["live-1", ...all]);
  });

  it("I6: the Sparks bulk's own tomb is in the sparks' sources' exclude; a tomb of another bulk is not, and leaves the sparks' store as it was", () => {
    const record = renderStores(input());
    for (const held of storeOf(record, "sparks").sources)
      expect(held.exclude).toEqual({ sessions: ["t-sparks"] });
    const without = renderStores({ ...input(), tombs: tombs.filter((t) => t.bulk === "sparks") });
    expect(storeOf(record, "sparks")).toEqual(storeOf(without, "sparks"));
    // the pair the model leaves out, shown: such a session, if it worked in a spark's home, is still read there
    expect(selects(sourceIn(record, "sparks", CC, WORK.root), "t-other", VELA)).toBe(true);
    expect(selects(sourceIn(record, "sparks", CC, WORK.root), "t-other", "/work/app")).toBe(false);
    expect(selects(sourceIn(record, "sparks", CC, WORK.root), "t-sparks", VELA)).toBe(false);
  });

  it("I6: the validator refuses a record whose whole-root source lost a tombstoned id, and one that names it in an include", () => {
    const good = renderStores(input());
    const open = structuredClone(good);
    sourceIn(open, "out-claude-code", CC).exclude = { sessions: ["live-1"], projects: HOMES };
    expect(ruleOf(() => validateStores(open, input()))).toBe("I6");
    const named = structuredClone(good);
    sourceIn(named, "here-claude-code", CC).include = { sessions: ["live-1", "t-set"] };
    expect(ruleOf(() => validateStores(named, input()))).toBe("I6");
    const sparks = structuredClone(good);
    for (const held of storeOf(sparks, "sparks").sources) held.exclude = { sessions: [] };
    expect(ruleOf(() => validateStores(sparks, input()))).toBe("I6");
  });
});

// ── I7: the sparks' store ──

describe("I7: the sparks' store loses a source or an id only by its own clear", () => {
  const brought = new Map([[CX, "2026-11-24T10:00:00Z"]]);
  const first = (): SetsInput =>
    base({
      profileRoots: [WORK],
      broughtIn: brought,
      marks: [
        sparkMark(CLAUDE, "sp-a", { set: "work" }),
        sparkMark(CODEX, "sp-b"),
        mark(CLAUDE, "r1"),
        mark(CODEX, "r2"),
      ],
    });
  const sparksOf = (record: IndexEnrollmentRecordV2): IndexStoreSpec => storeOf(record, "sparks");

  it("I7: a clear of a ran bulk, of an out bulk, a profile ended with keep and with clear, and every bulk cleared at once each leave every sparks' source and id in place", () => {
    const before = renderStores(first());
    expect(sparksOf(before).sources).toEqual([
      { kind: CC, include: { projects: HOMES, sessions: [] }, exclude: { sessions: [] } },
      {
        kind: CC,
        root: WORK.root,
        set: "work",
        include: { projects: HOMES, sessions: ["sp-a"] },
        exclude: { sessions: [] },
      },
      { kind: CX, include: { projects: HOMES, sessions: ["sp-b"] }, exclude: { sessions: [] } },
    ]);
    const sparkMarks = first().marks.slice(0, 2);

    const ranCleared = renderStores({
      ...first(),
      marks: [...sparkMarks, mark(CODEX, "r2")],
      tombs: [tomb(CLAUDE, "r1", `ran:${CC}`, "here-claude-code")],
      generations: { "here-claude-code": 2 },
      deleted: ["here-claude-code"],
      previous: before,
    });
    expect(namesOf(ranCleared)).toContain("here-claude-code-g2");
    expect(sparksOf(ranCleared)).toEqual(sparksOf(before));

    const outCleared = renderStores({
      ...first(),
      broughtIn: new Map(),
      generations: { "out-codex": 2 },
      deleted: ["out-codex"],
      previous: before,
    });
    expect(namesOf(outCleared)).not.toContain("out-codex");
    expect(sparksOf(outCleared)).toEqual(sparksOf(before));

    // a profile ended and its history kept: the set is kept, so its root stays among the profile roots as a retired
    // one (SetsInput: "every sign-in root of a kept set, retired ones too"), its store is as it was and reads that
    // root `missing`, and the sparks' store is as it was
    const kept = renderStores({ ...first(), previous: before });
    expect(storeOf(kept, "profile-work")).toEqual(storeOf(before, "profile-work"));
    expect(sparksOf(kept)).toEqual(sparksOf(before));
    // a set whose every root was taken out of the record (rosetta refused it): its store stays with no source (I9)
    const rootless = renderStores({ ...first(), profileRoots: [], previous: before });
    expect(storeOf(rootless, "profile-work").sources).toEqual([]);
    expect(sparksOf(rootless)).toEqual(sparksOf(before));

    // a profile ended with its history: no tombstone is written for it, its store is deleted
    const ended = renderStores({
      ...first(),
      profileRoots: [],
      generations: { "profile-work": 2 },
      deleted: ["profile-work"],
      previous: before,
    });
    expect(namesOf(ended)).not.toContain("profile-work");
    expect(sparksOf(ended)).toEqual(sparksOf(before));

    // every bulk of History cleared at once: the sparks' store is as it was
    const all = renderStores({
      ...first(),
      broughtIn: new Map(),
      marks: sparkMarks,
      tombs: [
        tomb(CLAUDE, "r1", `ran:${CC}`, "here-claude-code"),
        tomb(CODEX, "r2", `ran:${CX}`, "here-codex"),
        tomb(CLAUDE, "p1", "profile:work", "profile-work", { set: "work" }),
      ],
      generations: {
        "here-claude-code": 2,
        "here-codex": 2,
        "out-codex": 2,
        "profile-work": 2,
      },
      deleted: ["here-claude-code", "here-codex", "out-codex", "profile-work"],
      previous: before,
    });
    expect(namesOf(all)).toEqual([
      "sparks",
      "profile-work-g2",
      "here-claude-code-g2",
      "here-codex-g2",
    ]);
    expect(sparksOf(all)).toEqual(sparksOf(before));
  });

  it("I7: a profile root that is gone stays a sparks' source, with its set, and keeps its sessions even when their marks are lost", () => {
    const before = renderStores(first());
    const after = renderStores({
      ...first(),
      profileRoots: [],
      marks: [],
      generations: { "profile-work": 2 },
      deleted: ["profile-work"],
      previous: before,
    });
    expect(sourceIn(after, "sparks", CC, WORK.root)).toEqual({
      kind: CC,
      root: WORK.root,
      set: "work",
      include: { projects: HOMES, sessions: ["sp-a"] },
      exclude: { sessions: [] },
    });
    expect(sourceIn(after, "sparks", CX).include?.sessions).toEqual(["sp-b"]);
  });

  it("I7: a tombstone another store's clear wrote for an id the sparks' store names leaves it there, and out of the sparks' exclude", () => {
    const before = renderStores(first());
    const after = renderStores({
      ...first(),
      marks: first().marks.filter((held) => held.session !== "sp-a"),
      tombs: [tomb(CLAUDE, "sp-a", "profile:work", "profile-work", { set: "work" })],
      generations: { "profile-work": 2 },
      deleted: ["profile-work"],
      previous: before,
    });
    expect(sourceIn(after, "sparks", CC, WORK.root).include?.sessions).toEqual(["sp-a"]);
    expect(sourceIn(after, "sparks", CC, WORK.root).exclude?.sessions).toEqual([]);
    // the profile's next generation, which reads that root whole, leaves it out
    expect(sourceIn(after, "profile-work-g2", CC, WORK.root).exclude?.sessions).toEqual(["sp-a"]);
  });

  it("I7: only the sparks' own next generation starts again — from the marks alone, with what its clear tombstoned left out", () => {
    const before = renderStores(first());
    const after = renderStores({
      ...first(),
      marks: [mark(CLAUDE, "r1"), mark(CODEX, "r2"), sparkMark(CODEX, "sp-new")],
      tombs: [tomb(CLAUDE, "sp-a", "sparks", "sparks"), tomb(CODEX, "sp-b", "sparks", "sparks")],
      generations: { sparks: 2 },
      deleted: ["sparks"],
      previous: before,
    });
    expect(namesOf(after).slice(0, 1)).toEqual(["sparks-g2"]);
    expect(storeOf(after, "sparks-g2").sources).toEqual([
      { kind: CC, include: { projects: HOMES, sessions: [] }, exclude: { sessions: ["sp-a"] } },
      {
        kind: CC,
        root: WORK.root,
        set: "work",
        include: { projects: HOMES, sessions: [] },
        exclude: { sessions: ["sp-a"] },
      },
      {
        kind: CX,
        include: { projects: HOMES, sessions: ["sp-new"] },
        exclude: { sessions: ["sp-b"] },
      },
    ]);
    expect(after.delete).toEqual(["sparks"]);
    // while the clear is unfinished (its tombstones written, the record not changed yet) the old name drops only
    // what its own tombstones hold
    const midway = renderStores({
      ...first(),
      marks: [mark(CLAUDE, "r1"), mark(CODEX, "r2")],
      tombs: [tomb(CLAUDE, "sp-a", "sparks", "sparks")],
      previous: before,
    });
    expect(sourceIn(midway, "sparks", CC, WORK.root).include?.sessions).toEqual([]);
    expect(sourceIn(midway, "sparks", CX).include?.sessions).toEqual(["sp-b"]);
  });

  it("I7: the validator refuses a record whose sparks' store lost a source or an id against the previous record", () => {
    const before = renderStores(first());
    const next = { ...first(), previous: before };
    const lostSource = renderStores(next);
    const sparks = sparksOf(lostSource);
    sparks.sources = sparks.sources.filter((held) => held.root !== WORK.root);
    expect(ruleOf(() => validateStores(lostSource, next))).toBe("I7");
    // and with the profile ended, its root gone from the input and its store left with no source as the renderer
    // leaves it: the sparks' source over that root is still owed
    const ended = { ...next, profileRoots: [] };
    const lostEnded = renderStores(ended);
    const sparksEnded = sparksOf(lostEnded);
    sparksEnded.sources = sparksEnded.sources.filter((held) => held.root !== WORK.root);
    expect(storeOf(lostEnded, "profile-work").sources).toEqual([]);
    expect(ruleOf(() => validateStores(lostEnded, ended))).toBe("I7");
    const lostId = renderStores(next);
    sourceIn(lostId, "sparks", CX).include = { projects: HOMES, sessions: [] };
    expect(ruleOf(() => validateStores(lostId, next))).toBe("I7");
    // a tombstone of ANOTHER store does not excuse it: the record is rendered with that tomb standing (the session
    // cleared with This Mac's Codex bulk), so every other invariant holds and only the lost sparks' id is refused
    const otherClear = {
      ...next,
      marks: first().marks.filter((held) => held.session !== "sp-b"),
      tombs: [tomb(CODEX, "sp-b", `ran:${CX}`, "here-codex")],
    };
    const lostAnyway = renderStores(otherClear);
    expect(sourceIn(lostAnyway, "sparks", CX).include?.sessions).toEqual(["sp-b"]);
    expect(ruleOf(() => validateStores(lostAnyway, otherClear))).toBe("accepted");
    sourceIn(lostAnyway, "sparks", CX).include = { projects: HOMES, sessions: [] };
    expect(ruleOf(() => validateStores(lostAnyway, otherClear))).toBe("I7");
  });
});

// ── I8: a clear that began ──

describe("I8: a clear that began is found", () => {
  it("I8: a tombstone whose store the record still lists is answered when the tomb is of that store's own bulk, with the bulk read from the store's own key", () => {
    const record = renderStores(TABLE["the order of the stores"]());
    expect(
      unfinishedClears(record, [
        tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code"),
        tomb(CLAUDE, "a0", `ran:${CC}`, "here-claude-code"),
        tomb(CLAUDE, "p1", "profile:work", "profile-work"),
      ]),
    ).toEqual([
      { bulk: "profile:work", store: "profile-work" },
      { bulk: `ran:${CC}`, store: "here-claude-code" },
    ]);
    expect(unfinishedClears(record, [])).toEqual([]);
  });

  it("I8: a tomb whose bulk is not its store's, or that names an outside store, is not answered", () => {
    const record = renderStores(TABLE["the order of the stores"]());
    expect(
      unfinishedClears(record, [
        // a bulk that is not one
        tomb(CODEX, "c9", "a-bulk-that-is-not-one", "out-codex"),
        // an outside store: its clear writes no tomb (S15.7 step 4), so a tomb naming one is a fault, never a clear
        tomb(CODEX, "c8", `out:${CX}`, "out-codex"),
        // another bulk's store
        tomb(CLAUDE, "a9", `ran:${CX}`, "here-claude-code"),
        tomb(CLAUDE, "p9", "profile:side", "profile-work"),
        tomb(CLAUDE, "s9", `ran:${CC}`, "sparks"),
      ]),
    ).toEqual([]);
    // beside them a tomb of the store's own bulk: that store alone is answered
    expect(
      unfinishedClears(record, [
        tomb(CODEX, "c9", "a-bulk-that-is-not-one", "out-codex"),
        tomb(CLAUDE, "a9", `ran:${CX}`, "here-claude-code"),
        tomb(CODEX, "c1", `ran:${CX}`, "here-codex"),
      ]),
    ).toEqual([{ bulk: `ran:${CX}`, store: "here-codex" }]);
  });

  it("I8: a record set aside while the marks stand reuses no name a tomb holds, and nothing is answered unfinished", () => {
    const life = base({ marks: [mark(CLAUDE, "a1"), sparkMark(CLAUDE, "sp-1")] });
    const r1 = renderStores(life);
    expect(namesOf(r1)).toEqual(["sparks", "here-claude-code"]);
    // This Mac's Claude Code cleared (a1 tombstoned against the store the clear deletes), then a2 ran
    const ranTomb = tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code");
    const later = { at: "2026-11-26T07:00:00.000Z" };
    const marks = [sparkMark(CLAUDE, "sp-1"), mark(CLAUDE, "a2", later)];
    const r2 = renderStores({
      ...life,
      marks,
      tombs: [ranTomb],
      previous: r1,
      deleted: ["here-claude-code"],
      generations: { "here-claude-code": 2 },
    });
    expect(namesOf(r2)).toEqual(["sparks", "here-claude-code-g2"]);
    expect(unfinishedClears(r2, [ranTomb])).toEqual([]);
    // the record set aside as unreadable, or gone: the model starts from an empty one, and the marks file, which no
    // clear moves, still holds the tomb. The cleared name is not named again, and nothing is answered unfinished: a
    // clear answered so would delete the store the render just rebuilt, with all rosetta held of it
    const r3 = renderStores({ ...life, marks, tombs: [ranTomb] });
    expect(r3.stores).toEqual(r2.stores);
    expect(r3.delete).toEqual(["here-claude-code"]);
    expect(r3.generations).toEqual({ "here-claude-code": 2 });
    expect(unfinishedClears(r3, [ranTomb])).toEqual([]);
    // the same for the sparks' store: its own clear, then the record lost again
    const sparksTomb = tomb(CLAUDE, "sp-1", "sparks", "sparks");
    const after = [sparkMark(CLAUDE, "sp-2", later), mark(CLAUDE, "a2", later)];
    const r4 = renderStores({
      ...life,
      marks: after,
      tombs: [ranTomb, sparksTomb],
      previous: r2,
      deleted: ["here-claude-code", "sparks"],
      generations: { "here-claude-code": 2, sparks: 2 },
    });
    expect(namesOf(r4)).toEqual(["sparks-g2", "here-claude-code-g2"]);
    const r5 = renderStores({ ...life, marks: after, tombs: [ranTomb, sparksTomb] });
    expect(r5.stores).toEqual(r4.stores);
    expect(r5.delete).toEqual(["here-claude-code", "sparks"]);
    expect(r5.generations).toEqual({ "here-claude-code": 2, sparks: 2 });
    expect(unfinishedClears(r5, [ranTomb, sparksTomb])).toEqual([]);
    // a clear the record lost midway (its tombs durable, the record not changed yet) is the same render: the name the
    // person cleared goes to delete, which rosetta applies, so that clear is finished and none is left to answer
  });

  it("I8: a tombstone whose store is in delete is not answered, nor one that names no store", () => {
    const input = TABLE["the order of the stores"]();
    const cleared = renderStores({
      ...input,
      marks: input.marks.filter((held) => held.session !== "a1"),
      tombs: [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")],
      generations: { "here-claude-code": 2 },
      deleted: ["here-claude-code"],
    });
    expect(namesOf(cleared)).toContain("here-claude-code-g2");
    expect(cleared.delete).toEqual(["here-claude-code"]);
    expect(
      unfinishedClears(cleared, [
        tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code"),
        tomb(CLAUDE, "a0", `ran:${CC}`, ""),
      ]),
    ).toEqual([]);
  });
});

// ── I9: a store leaves only through delete ──

describe("I9: a store leaves stores only through delete", () => {
  it("I9: a profile's store whose set has no root left stays, with sources: [], and serves what it holds", () => {
    const before = renderStores(base({ profileRoots: [WORK, SIDE] }));
    const after = renderStores(base({ profileRoots: [WORK], previous: before }));
    expect(namesOf(after)).toEqual(["profile-side", "profile-work"]);
    expect(storeOf(after, "profile-side")).toEqual({
      name: "profile-side",
      bulk: { of: "profile", set: "side" },
      sources: [],
    });
    // and when its root comes back the store reads it again, under the same name
    const back = renderStores(base({ profileRoots: [WORK, SIDE], previous: after }));
    expect(back).toEqual(before);
  });

  it("I9: the validator refuses a record that left a store out without deleting it, and a delete that lost a name", () => {
    const input = base({ profileRoots: [WORK, SIDE] });
    const before = renderStores(input);
    const next = { ...input, previous: before };
    const dropped = renderStores(next);
    dropped.stores = dropped.stores.filter((store) => store.name !== "profile-side");
    expect(ruleOf(() => validateStores(dropped, next))).toBe("I9");
    dropped.delete = ["profile-side"];
    expect(ruleOf(() => validateStores(dropped, next))).toBe("accepted");
    const pruned = renderStores({ ...next, previous: { ...before, delete: ["an-older-store"] } });
    expect(pruned.delete).toEqual(["an-older-store"]);
    pruned.delete = [];
    expect(
      ruleOf(() =>
        validateStores(pruned, { ...next, previous: { ...before, delete: ["an-older-store"] } }),
      ),
    ).toBe("I9");
  });

  it("I9: delete only grows — the input's names together with every name the previous record's delete held", () => {
    const before = renderStores(base({ profileRoots: [WORK], deleted: ["b-gone", "a-gone"] }));
    expect(before.delete).toEqual(["a-gone", "b-gone"]);
    const after = renderStores(
      base({ profileRoots: [WORK], deleted: ["c-gone"], previous: before }),
    );
    expect(after.delete).toEqual(["a-gone", "b-gone", "c-gone"]);
    // a deleted name is never pruned to pass, and never reused: the render steps past it (I3); a record that both
    // keeps and deletes one name is S1's refusal
    const stepped = renderStores(base({ profileRoots: [WORK], deleted: ["profile-work"] }));
    expect(namesOf(stepped)).toEqual(["profile-work-g2"]);
    expect(stepped.delete).toEqual(["profile-work"]);
    const both = structuredClone(stepped);
    (both.stores[0] as IndexStoreSpec).name = "profile-work";
    expect(refusalOf(both, { ownRoots })?.rule).toBe("store-in-delete");
  });

  it("I9: a store of a bulk this build does not know is neither dropped nor rewritten: the render refuses", () => {
    const before = renderStores(base({ profileRoots: [WORK] }));
    const later = structuredClone(before);
    later.stores.push({ name: "later-bulk", bulk: { of: "a-later-kind-of-bulk" }, sources: [] });
    expect(ruleOf(() => renderStores(base({ profileRoots: [WORK], previous: later })))).toBe("I9");
  });
});

// ── S1: what rosetta refuses ──

describe("S1: everything rosetta refuses is refused here first, under its own case name", () => {
  interface Row {
    readonly case: string;
    readonly accepted?: boolean;
    readonly record: unknown;
  }
  const CASES = [
    "format-unknown",
    "store-name-grammar",
    "store-name-reserved",
    "store-name-duplicate",
    "store-in-delete",
    "delete-name-grammar",
    "source-kind-unknown",
    "source-root-relative",
    "source-root-own",
    "source-root-shared",
    "roots-nest",
    "filter-session-id",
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
  /** the fixture's `case`, without its `-1`, `-2`, `-3` */
  const caseOf = (name: string): string => name.replace(/-\d+$/, "");
  // The contracts' own rows, and, for the join, rosetta's copy of the same file when the environment names one.
  const elsewhere = process.env["VF_HR_REFUSALS"];
  const tables: { name: string; rows: Row[]; home: string }[] = [
    {
      name: "the contracts' fixture",
      rows: fixture("index-enrollment.format2.refusals.json") as Row[],
      home: HOME,
    },
    ...(elsewhere === undefined || elsewhere === ""
      ? []
      : [
          {
            name: "VF_HR_REFUSALS",
            rows: JSON.parse(readFileSync(elsewhere, "utf8")) as Row[],
            home: process.env["VF_HR_REFUSALS_HOME"] ?? HOME,
          },
        ]),
  ];

  for (const table of tables) {
    const env = { ownRoots: ownRootsOn(table.home) };

    it(`S1: ${table.name} holds every case S1 names, on the home ${table.home}`, () => {
      const refused = table.rows.filter((row) => row.accepted !== true);
      expect([...new Set(refused.map((row) => caseOf(row.case)))].sort()).toEqual(
        [...CASES].sort(),
      );
      expect(refused).toHaveLength(17);
      expect(
        table.rows
          .filter((row) => row.accepted === true)
          .map((row) => row.case)
          .sort(),
      ).toEqual([...ACCEPTED].sort());
    });

    it(`S1: ${table.name} — every refusal row is refused by refusalOf under its own case name`, () => {
      for (const row of table.rows.filter((held) => held.accepted !== true)) {
        const refusal = refusalOf(row.record, env);
        expect(refusal, row.case).toBeInstanceOf(SetsRefusal);
        expect(refusal?.rule, row.case).toBe(caseOf(row.case));
      }
    });

    it(`S1: ${table.name} — every accepted row passes refusalOf, and validateStores refuses each under I1`, () => {
      const accepted = table.rows.filter((held) => held.accepted === true);
      expect(accepted).toHaveLength(5);
      for (const row of accepted) {
        expect(refusalOf(row.record, env), row.case).toBeUndefined();
        // rosetta's examples are not records VibeField writes: none carries a bulk
        const record = IndexEnrollmentRecordV2.parse(row.record);
        expect(
          ruleOf(() => validateStores(record, base({ ownRoots: env.ownRoots }))),
          row.case,
        ).toBe("I1");
      }
    });
  }

  it("S1: index-enrollment.format2.valid.json passes refusalOf, and validateStores refuses it under I1", () => {
    const file = fixture("index-enrollment.format2.valid.json");
    expect(refusalOf(file, { ownRoots })).toBeUndefined();
    const record = IndexEnrollmentRecordV2.parse(file);
    expect(ruleOf(() => validateStores(record, base()))).toBe("I1");
    // with a bulk on every store it is still refused: three of its sources read a root whole, or take in nothing
    for (const [index, store] of record.stores.entries())
      store.bulk = { of: "profile", set: `s${index}` };
    expect(ruleOf(() => validateStores(record, base()))).toBe("I1");
  });

  const stores = (...lists: { kind: string; root?: string }[][]) => ({
    format: 2,
    stores: lists.map((sources, index) => ({ name: `store-${index}`, sources })),
  });
  const said = (record: unknown): string => refusalOf(record, { ownRoots })?.rule ?? "accepted";

  it("S1: roots are compared as spelled — one spelling twice in one store is source-root-shared, and one spelling in two stores is allowed", () => {
    expect(
      said(
        stores([
          { kind: CC, root: "/a/r" },
          { kind: CC, root: "/a/r" },
        ]),
      ),
    ).toBe("source-root-shared");
    expect(said(stores([{ kind: CC }, { kind: CC }]))).toBe("source-root-shared");
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CC, root: "/a/r" }]))).toBe(
      "accepted",
    );
    expect(said(stores([{ kind: CC }], [{ kind: CC }], [{ kind: CC }]))).toBe("accepted");
    // one kind's rootless source beside its rooted one is neither
    expect(said(stores([{ kind: CC }, { kind: CC, root: "/a/r" }]))).toBe("accepted");
  });

  it("S1: two different spellings that name one path, or nest, are roots-nest — in one store or in two", () => {
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CC, root: "/a/r/" }]))).toBe(
      "roots-nest",
    );
    expect(
      said(
        stores([
          { kind: CC, root: "/a/r" },
          { kind: CC, root: "/a/r/" },
        ]),
      ),
    ).toBe("roots-nest");
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CC, root: "/a//./r" }]))).toBe(
      "roots-nest",
    );
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CC, root: "/a/r/inner" }]))).toBe(
      "roots-nest",
    );
    expect(
      said(
        stores([
          { kind: CC, root: "/a/r/inner" },
          { kind: CC, root: "/a/r" },
        ]),
      ),
    ).toBe("roots-nest");
    // a `..` is resolved before two roots are compared (stricter than a reader that keeps it as a component)
    expect(
      said(stores([{ kind: CC, root: "/a/x/../r" }], [{ kind: CC, root: "/a/r/inner" }])),
    ).toBe("roots-nest");
    // component boundaries: a sibling that shares a prefix does not nest
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CC, root: "/a/r-old" }]))).toBe(
      "accepted",
    );
  });

  it("S1: a sign-in root respelled after the sparks' store carried it is refused roots-nest on the sparks' store, while the new spelling stands", () => {
    // HR-V2 (vfs-3a, 2026-11-27): pinned so the cause stays in sight. I7 keeps the sparks' source
    // as first spelled, so the record holds two spellings of one folder. The record's model keeps ONE spelling per
    // sign-in root, the first it published (index-record.ts), so it never hands the renderer the second.
    const slashed: ProfileRoot = { ...WORK, root: `${WORK.root}/` };
    const marks = [sparkMark(CLAUDE, "w-spark", { set: "work" })];
    const first = renderStores(base({ profileRoots: [slashed], marks }));
    expect(sourceIn(first, "sparks", CC, slashed.root).include?.sessions).toEqual(["w-spark"]);
    let refusal: unknown;
    try {
      renderStores(base({ profileRoots: [WORK], marks, previous: first }));
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(SetsRefusal);
    expect((refusal as SetsRefusal).rule).toBe("roots-nest");
    expect((refusal as SetsRefusal).message).toContain('store "sparks" source #');
    // the first spelling again renders as before
    expect(renderStores(base({ profileRoots: [slashed], marks, previous: first }))).toEqual(first);
  });

  it("S1: two roots of different kinds that nest are roots-nest, and a rootless source stands at its kind's own root", () => {
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CX, root: "/a/r/inner" }]))).toBe(
      "roots-nest",
    );
    expect(
      said(
        stores([
          { kind: CC, root: "/a/r" },
          { kind: CX, root: "/a/r" },
        ]),
      ),
    ).toBe("roots-nest");
    expect(said(stores([{ kind: CC, root: "/a/r" }], [{ kind: CX, root: "/a/r" }]))).toBe(
      "roots-nest",
    );
    const claudeOwn = ownRoots.get(CC) ?? "";
    expect(said(stores([{ kind: CC }], [{ kind: CX, root: `${claudeOwn}/inner` }]))).toBe(
      "roots-nest",
    );
    expect(said(stores([{ kind: CX, root: `${claudeOwn}/inner` }], [{ kind: CC }]))).toBe(
      "roots-nest",
    );
    // with no source at that own root in the record, another kind's root there is not refused
    expect(said(stores([{ kind: CX, root: `${claudeOwn}/inner` }]))).toBe("accepted");
  });

  it("S1: a root equal to, inside or around the kind's own root is source-root-own", () => {
    const own = ownRoots.get(CC) ?? "";
    expect(own).toBe(`${HOME}/.claude`);
    for (const root of [own, `${own}/`, `${own}/projects`, HOME, "/", `${HOME}/x/../.claude`])
      expect(said(stores([{ kind: CC, root }])), root).toBe("source-root-own");
    expect(said(stores([{ kind: CC, root: `${HOME}/.claude-old` }]))).toBe("accepted");
  });

  it("S1: a root that does not exist is not a refusal, and no disk is read", () => {
    expect(said(stores([{ kind: CC, root: "/no/such/folder/anywhere" }]))).toBe("accepted");
  });

  it("S1: what is not the record's shape at all is refused as shape, and a record with no format as format-unknown", () => {
    expect(said(null)).toBe("format-unknown");
    expect(said([])).toBe("format-unknown");
    expect(said({ stores: [] })).toBe("format-unknown");
    expect(said({ format: 2 })).toBe("shape");
    expect(said({ format: 2, stores: [{ name: "alpha" }] })).toBe("shape");
    expect(said({ format: 2, stores: [{ name: "alpha", sources: [{}] }] })).toBe("shape");
    expect(said({ format: 2, stores: [], delete: "alpha" })).toBe("shape");
    expect(
      said({ format: 2, stores: [{ name: "alpha", sources: [{ kind: CC, exclude: null }] }] }),
    ).toBe("shape");
    // a list that is there is a list: rosetta reads an absent one as empty and refuses a `null` one
    expect(said({ format: 2, stores: [], delete: null })).toBe("shape");
    const one = (held: Record<string, unknown>) => ({
      format: 2,
      stores: [{ name: "alpha", sources: [{ kind: CC, ...held }] }],
    });
    expect(said(one({ include: { projects: null } }))).toBe("shape");
    expect(said(one({ exclude: { sessions: null } }))).toBe("shape");
    expect(said(one({ label: 7 }))).toBe("shape");
    // and what rosetta reads as absent is absent here too
    expect(said(one({ root: null, label: null, include: null }))).toBe("accepted");
  });

  it("S1: the renderer refuses what the daemon would — a sign-in root that nests with another, one filed twice, and a label the contract cannot read back; a kind that is not registered is not written", () => {
    // Changed in the open (vfs-3a, 2026-11-27; S15.3 as amended): a kind with no own root was refused here, and so
    // stopped every render. Now its source is not written, the profile's store stands without it, and the record is
    // one rosetta reads. Changed again in the open (2026-11-27; S15.5 as amended): the root is not dropped either. It
    // is kept, whole, in the store's `withheld`, which rosetta ignores.
    const stranger: ProfileRoot = { kind: "no-such-kind", root: `${DATA}/agents/x`, set: "work" };
    const unregistered = renderStores(base({ profileRoots: [stranger] }));
    expect(unregistered.stores).toEqual([
      {
        name: "profile-work",
        bulk: { of: "profile", set: "work" },
        sources: [],
        withheld: [
          {
            kind: "no-such-kind",
            root: stranger.root,
            set: "work",
            exclude: { projects: HOMES, sessions: [] },
          },
        ],
      },
    ]);
    expect(refusalOf(unregistered, { ownRoots })).toBeUndefined();
    const inner: ProfileRoot = { kind: CX, root: `${WORK.root}/inner`, set: "side" };
    expect(ruleOf(() => renderStores(base({ profileRoots: [WORK, inner] })))).toBe("roots-nest");
    const own: ProfileRoot = { kind: CC, root: `${HOME}/.claude`, set: "work" };
    expect(ruleOf(() => renderStores(base({ profileRoots: [own] })))).toBe("source-root-own");
    expect(
      ruleOf(() => renderStores(base({ profileRoots: [WORK, { ...WORK, set: "side" }] }))),
    ).toBe("source-root-shared");
    // the same row twice is one row
    expect(namesOf(renderStores(base({ profileRoots: [WORK, { ...WORK }] })))).toEqual([
      "profile-work",
    ]);
    expect(
      ruleOf(() => renderStores(base({ profileRoots: [{ ...WORK, label: "L".repeat(65) }] }))),
    ).toBe("shape");
    expect(ruleOf(() => renderStores(base({ marks: [mark(CLAUDE, "a/b")] })))).toBe(
      "filter-session-id",
    );
    expect(ruleOf(() => renderStores(base({ homes: ["sparks"], profileRoots: [WORK] })))).toBe(
      "filter-project-relative",
    );
  });

  it("S1: a kind that leaves the registry while the previous record holds a store of it — its source is not written, its store stays, and it comes back when the kind is known again", () => {
    // Changed in the open (HR-V2, vfs-3a, 2026-11-27; S15.3 as amended). This row pinned the old
    // letter: such a render was refused `source-kind-unknown`, so one kind a version apart stopped every render and
    // History with it. Now the source is left out, the store stays (I9), the validator excuses the lost source from
    // I5, and nothing is purged: rosetta keeps what the store holds.
    const marks = [mark(CLAUDE, "a1"), mark(CODEX, "c1")];
    const before = renderStores(base({ marks }));
    expect(namesOf(before)).toEqual(["here-claude-code", "here-codex"]);
    const gone = base({
      ownRoots: new Map([...ownRoots].filter(([kind]) => kind !== CX)),
      kindOf: (agent) => (agent === CODEX ? undefined : kindOf(agent)),
      marks,
      previous: before,
    });
    const without = renderStores(gone);
    expect(namesOf(without)).toEqual(["here-claude-code", "here-codex"]);
    expect(storeOf(without, "here-codex").sources).toEqual([]);
    // kept whole in `withheld`, its sessions with it (S15.5 as amended, 2026-11-27)
    expect(storeOf(without, "here-codex").withheld).toEqual(storeOf(before, "here-codex").sources);
    expect(storeOf(without, "here-claude-code")).toEqual(storeOf(before, "here-claude-code"));
    // the kind known again: its source is back
    const back = renderStores(base({ marks, previous: without }));
    expect(back).toEqual(before);
  });
});

describe("a kind the daemon refuses (S15.3 as amended, 2026-11-27)", () => {
  const brought = new Map([
    [CC, "2026-11-24T10:00:00Z"],
    [CX, "2026-11-24T10:00:00Z"],
  ]);
  const opening = (): SetsInput =>
    base({
      profileRoots: [WORK, WORK_CODEX],
      broughtIn: brought,
      marks: [
        mark(CLAUDE, "a1"),
        mark(CODEX, "c1"),
        sparkMark(CODEX, "sp-c", { set: "work" }),
        sparkMark(CLAUDE, "sp-a"),
      ],
      tombs: [tomb(CODEX, "c0", `ran:${CX}`, "here-codex-old")],
    });

  it("refusedKinds: no source of a refused kind is written, in any store; every store stays; the record is one the daemon reads", () => {
    const before = renderStores(opening());
    const refused = renderStores({
      ...opening(),
      refusedKinds: new Set([CX]),
      previous: before,
    });
    expect(namesOf(refused)).toEqual(namesOf(before));
    for (const store of refused.stores)
      expect(store.sources.map((held) => held.kind)).not.toContain(CX);
    expect(storeOf(refused, "here-codex").sources).toEqual([]);
    expect(storeOf(refused, "out-codex").sources).toEqual([]);
    expect(storeOf(refused, "profile-work").sources.map((held) => held.root)).toEqual([WORK.root]);
    // every other kind's source is as it was
    expect(storeOf(refused, "here-claude-code")).toEqual(storeOf(before, "here-claude-code"));
    expect(storeOf(refused, "out-claude-code")).toEqual(storeOf(before, "out-claude-code"));
    expect(storeOf(refused, "sparks").sources).toEqual(
      storeOf(before, "sparks").sources.filter((held) => held.kind !== CX),
    );
    expect(refusalOf(refused, { ownRoots })).toBeUndefined();
    // S15.5 as amended (2026-11-27): each store keeps the refused kind's sources, whole, in `withheld`, and a store
    // that withholds nothing carries no such key
    for (const was of before.stores) {
      const ofKind = was.sources.filter((held) => held.kind === CX);
      const now = storeOf(refused, was.name);
      if (ofKind.length === 0) expect(now).not.toHaveProperty("withheld");
      else expect(now.withheld).toEqual(ofKind);
    }
    expect(JSON.stringify(before)).not.toContain("withheld");
    // and with no record before it, a refused kind starts no here store of its own
    const fresh = renderStores({ ...opening(), refusedKinds: new Set([CX]) });
    expect(namesOf(fresh)).not.toContain("here-codex");
    expect(namesOf(fresh)).toContain("out-codex");
    // what the model makes while the kind is refused was in no record before: it is withheld all the same
    expect(storeOf(fresh, "out-codex").withheld).toEqual(storeOf(before, "out-codex").sources);
    expect(storeOf(fresh, "profile-work").withheld?.map((held) => held.root)).toEqual([
      WORK_CODEX.root,
    ]);
    expect(
      storeOf(fresh, "sparks").withheld?.map((held) => [held.root, held.include?.sessions]),
    ).toEqual([
      [undefined, []],
      [WORK_CODEX.root, ["sp-c"]],
    ]);
  });

  it("refusedKinds: the kind known again, every source comes back from the marks and the roots", () => {
    const before = renderStores(opening());
    const refused = renderStores({ ...opening(), refusedKinds: new Set([CX]), previous: before });
    const back = renderStores({ ...opening(), previous: refused });
    expect(back).toEqual(before);
    // a second render while refused carries from the first, and the return from that one is the same
    const again = renderStores({ ...opening(), refusedKinds: new Set([CX]), previous: refused });
    expect(again).toEqual(refused);
    expect(renderStores({ ...opening(), previous: again })).toEqual(before);
  });

  // S15.5 as amended (2026-11-27): what only the record holds comes back from `withheld` alone
  it("refusedKinds: what only the previous record held comes back from its withheld — a here id whose mark is gone, and the sparks' source over a root that left its profile", () => {
    const before = renderStores(opening());
    // the marks record no longer names c1 nor the spark's sp-c, and the Codex sign-in root left the profile
    const later = (): SetsInput => ({
      ...opening(),
      profileRoots: [WORK],
      marks: [mark(CLAUDE, "a1"), sparkMark(CLAUDE, "sp-a")],
    });
    const whole = renderStores({ ...later(), previous: before });
    expect(sourceIn(whole, "here-codex", CX).include?.sessions).toEqual(["c1"]);
    expect(sourceIn(whole, "sparks", CX, WORK_CODEX.root).include?.sessions).toEqual(["sp-c"]);
    const refused = renderStores({ ...later(), refusedKinds: new Set([CX]), previous: before });
    expect(storeOf(refused, "here-codex").sources).toEqual([]);
    expect(storeOf(refused, "sparks").sources.map((held) => held.kind)).toEqual([CC, CC]);
    const again = renderStores({ ...later(), refusedKinds: new Set([CX]), previous: refused });
    expect(again).toEqual(refused);
    // the kind known again, from either: nothing but the record held these, and they are back as they were
    for (const from of [refused, again])
      expect(renderStores({ ...later(), previous: from })).toEqual(whole);
  });

  it("refusedKinds: the validator holds I5 and I7 over sources and withheld together, refuses a record that still writes a refused kind's source, and one that withholds what the daemon reads", () => {
    const before = renderStores(opening());
    const input = { ...opening(), refusedKinds: new Set([CX]), previous: before };
    // the record the daemon refused, written again: refused, naming the store and never a session
    let refusal: unknown;
    try {
      validateStores(before, input);
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(SetsRefusal);
    expect((refusal as SetsRefusal).rule).toBe("source-kind-unknown");
    expect((refusal as SetsRefusal).message).not.toContain("c1");
    // the render is accepted: its Codex sources (here, sparks) are not lost, they are withheld
    const refused = renderStores(input);
    expect(() => validateStores(refused, input)).not.toThrow();
    // Changed in the open (2026-11-27; S15.5 as amended): a refused kind's source that is simply gone was excused
    // from I5 and I7. With the key it is not: a record that drops what the one before held or withheld is refused
    const sparksDropped = renderStores(input);
    delete storeOf(sparksDropped, "sparks").withheld;
    expect(ruleOf(() => validateStores(sparksDropped, input))).toBe("I7");
    const sparksShort = renderStores(input);
    for (const held of storeOf(sparksShort, "sparks").withheld ?? [])
      held.include = { projects: HOMES, sessions: [] };
    expect(ruleOf(() => validateStores(sparksShort, input))).toBe("I7");
    const hereDropped = renderStores(input);
    delete storeOf(hereDropped, "here-codex").withheld;
    expect(ruleOf(() => validateStores(hereDropped, input))).toBe("I5");
    // and the same against a previous record that already withheld them
    const next = { ...input, previous: refused };
    expect(() => validateStores(renderStores(next), next)).not.toThrow();
    expect(ruleOf(() => validateStores(sparksDropped, next))).toBe("I7");
    expect(ruleOf(() => validateStores(hereDropped, next))).toBe("I5");
    // what is withheld is of a kind the daemon does not read, once: a source it reads, hidden there, would silently
    // stop being read
    const hidden = renderStores(input);
    const here = storeOf(hidden, "here-claude-code");
    here.withheld = here.sources;
    here.sources = [];
    expect(ruleOf(() => validateStores(hidden, input))).toBe("withheld");
    const twice = renderStores(input);
    const out = storeOf(twice, "out-codex");
    out.withheld = [...(out.withheld ?? []), ...(out.withheld ?? [])];
    expect(ruleOf(() => validateStores(twice, input))).toBe("withheld");
    // a withheld list over S1's bound is refused as a written one is, never cut and never left for the next boot to
    // set the record aside over
    const over = renderStores(input);
    const held = storeOf(over, "here-codex").withheld?.[0];
    if (held === undefined) throw new Error("the here store withholds nothing");
    held.include = {
      sessions: Array.from({ length: INDEX_SETS.SESSIONS_MAX + 1 }, (_, i) => `s-${i}`),
    };
    let said: unknown;
    try {
      validateStores(over, input);
    } catch (error) {
      said = error;
    }
    expect((said as SetsRefusal).rule).toBe("bounds");
    expect((said as SetsRefusal).message).not.toContain("s-1");
    // S1's rules alone know nothing of the key: rosetta ignores it
    expect(refusalOf(hidden, { ownRoots })).toBeUndefined();
    expect(refusalOf(over, { ownRoots })).toBeUndefined();
    // a lost Claude Code id is not excused: I7 on the sparks' store, I5 on the here include
    const sparksLost = renderStores(input);
    sourceIn(sparksLost, "sparks", CC).include = { projects: HOMES, sessions: [] };
    expect(ruleOf(() => validateStores(sparksLost, input))).toBe("I7");
    const hereLost = renderStores(input);
    sourceIn(hereLost, "here-claude-code", CC).include = { sessions: ["a0"] };
    expect(ruleOf(() => validateStores(hereLost, input))).toBe("I5");
  });
});

// ── P2: pure and stable ──

describe("P2: pure, stable under reordering, and a render over its own output changes nothing", () => {
  const rich = (): SetsInput =>
    base({
      homes: ["/var/x/sparks", "/private/var/x/sparks"],
      profileRoots: [WORK, WORK_TWIN, WORK_CODEX, SIDE],
      broughtIn: new Map([
        [CX, "2026-11-24T10:00:00Z"],
        [CC, "2026-11-25T10:00:00Z"],
      ]),
      marks: [
        mark(CLAUDE, "a1"),
        mark(CLAUDE, "a2"),
        mark(CODEX, "c1"),
        mark(CLAUDE, "w1", { set: "work" }),
        sparkMark(CLAUDE, "sp-a", { set: "work" }),
        sparkMark(CODEX, "sp-b"),
        mark(CLAUDE, "crew", { cwd: "/var/x/sparks/vela" }),
        mark(CLAUDE, "unfiled", { set: undefined }),
        mark(KINDLESS, "nobody"),
      ],
      tombs: [
        tomb(CLAUDE, "t1", `ran:${CC}`, "here-claude-code"),
        tomb(CODEX, "t2", `out:${CX}`, "out-codex-old"),
        tomb(CLAUDE, "t3", "sparks", "sparks-old"),
        tomb(KINDLESS, "t4", "sparks", "sparks-old"),
      ],
      generations: { "here-codex": 3, "profile-side": 2 },
      deleted: ["here-codex", "here-codex-g2", "profile-side"],
      retired: [
        { kind: CC, data_root: "/gone/b", retired_at: "2026-11-20T00:00:00Z" },
        { kind: CC, data_root: "/gone/a", retired_at: "2026-11-21T00:00:00Z" },
        { kind: CX, data_root: "/gone/c", retired_at: "2026-11-19T00:00:00Z" },
      ],
      clearedAt: "2026-11-26T06:00:00Z",
    });

  it("P2: the same facts in any order give the same bytes", () => {
    const input = rich();
    const bytes = JSON.stringify(renderStores(input));
    for (const seed of [1, 7, 42, 1234]) {
      const again = renderStores({
        ...input,
        homes: shuffled(input.homes, seed),
        profileRoots: shuffled(input.profileRoots, seed),
        broughtIn: new Map(shuffled([...input.broughtIn], seed)),
        marks: shuffled(input.marks, seed),
        tombs: shuffled(input.tombs, seed),
        generations: Object.fromEntries(shuffled(Object.entries(input.generations), seed)),
        deleted: shuffled([...input.deleted, ...input.deleted], seed),
        retired: shuffled(input.retired, seed),
        ownRoots: new Map(shuffled([...input.ownRoots], seed)),
      });
      expect(JSON.stringify(again)).toBe(bytes);
    }
    // every list is sorted and without doubles
    const record = renderStores(input);
    const lists = record.stores.flatMap((store) =>
      store.sources.flatMap((held) => [
        held.include?.projects,
        held.include?.sessions,
        held.exclude?.projects,
        held.exclude?.sessions,
      ]),
    );
    for (const list of [...lists, record.delete])
      if (list !== undefined) expect(list).toEqual([...new Set(list)].sort());
    // t1's tomb holds here-claude-code, so the store takes the next name (I3); here-codex is past both deleted names
    expect(namesOf(record)).toEqual([
      "sparks",
      "profile-side-g2",
      "profile-work",
      "here-claude-code-g2",
      "here-codex-g3",
      "out-claude-code",
      "out-codex",
    ]);
    expect(JSON.stringify(record)).not.toContain("nobody");
  });

  it("P2: a render over its own output is equal to it, byte for byte, for every case of the table", () => {
    // with a kind refused, and with one that has no own root: what is withheld is rendered over its own output too
    const refusing = { ...rich(), refusedKinds: new Set([CX]) };
    const rootless = {
      ...rich(),
      ownRoots: new Map([...ownRoots].filter(([kind]) => kind !== CC)),
    };
    expect(JSON.stringify(renderStores(refusing))).toContain("withheld");
    expect(JSON.stringify(renderStores(rootless))).toContain("withheld");
    for (const input of [
      ...Object.values(TABLE).map((make) => make()),
      story(),
      rich(),
      refusing,
      rootless,
    ]) {
      const once = renderStores(input);
      // and the render never touches what it was given, a previous record included (vfs-3a, 2026-11-27)
      const frozenOnce = JSON.stringify(once);
      const twice = renderStores({ ...input, previous: once });
      expect(JSON.stringify(once)).toBe(frozenOnce);
      expect(JSON.stringify(twice)).toBe(frozenOnce);
      const frozenTwice = JSON.stringify(twice);
      const thrice = renderStores({ ...input, previous: twice });
      expect(JSON.stringify(twice)).toBe(frozenTwice);
      expect(JSON.stringify(thrice)).toBe(frozenOnce);
      expect(JSON.stringify(input.previous)).toBe("null");
    }
    const input = rich();
    const frozen = JSON.stringify({ ...input, broughtIn: [...input.broughtIn], ownRoots: 0 });
    renderStores(input);
    expect(JSON.stringify({ ...input, broughtIn: [...input.broughtIn], ownRoots: 0 })).toBe(frozen);
    // a previous record a render takes ids out of is left as it was
    const before = renderStores(input);
    const frozenBefore = JSON.stringify(before);
    const after = renderStores({
      ...input,
      marks: input.marks.filter((held) => held.session !== "a2"),
      tombs: [...input.tombs, tomb(CLAUDE, "a2", `ran:${CC}`, "here-claude-code-g2")],
      previous: before,
    });
    expect(sourceIn(after, "here-claude-code-g2", CC).include?.sessions).not.toContain("a2");
    expect(sourceIn(before, "here-claude-code-g2", CC).include?.sessions).toContain("a2");
    expect(JSON.stringify(before)).toBe(frozenBefore);
  });

  it("P2: index-sets.ts imports the contracts, node:crypto and the port types alone, and reads no clock, file or environment", () => {
    const text = source("index-sets.ts");
    const modules = modulesOf(text);
    expect(modules.map((row) => row.from).sort()).toEqual([
      "./history-ports",
      "@vibefield/contracts",
      "node:crypto",
    ]);
    expect(modules.find((row) => row.from === "./history-ports")?.typesOnly).toBe(true);
    expect(text).not.toMatch(/\bimport\s*\(/);
    expect(text).not.toMatch(/\brequire\s*\(/);
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/\bDate\b|\bprocess\b|\bconsole\b|\bMath\.random\b|\bperformance\b/);
  });
});
