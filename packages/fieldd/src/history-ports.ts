import type {
  BulkId,
  DeleteStoreResponse,
  ReloadResponse,
  SessionMarkFacts,
  SessionTombFacts,
  StoreSessionRow,
  StoresResponse,
} from "@vibefield/contracts";

// HR-V2, HR-V4 (2026-11-26; S15.7): THE PORTS THE CLEARS BUILD TO. Types only. This file imports types from
// `@vibefield/contracts` and from nothing else, and holds no statement that runs, so a task that builds to a port
// compiles before the port's implementer exists: the record's model (`BulkRecordPort`), the index service
// (`StoreClientPort`), the marks (`MarksPort`) and the runtime (`LiveRunsPort`).
//
// The order of a clear, which nothing else is (S15.7, as amended 2026-11-27):
//   1. the Sparks bulk is refused at History's doors: it has its own door, which runs steps 2 to 7 itself;
//   2. refuse, changing nothing, with UNAVAILABLE {service: "index", state} and retryable:
//      - `splitting`, while `stores()` reports today's index still being split into stores;
//      - `reading`, while `runs.settled()` is false, and unless the bulk's store reads `live` and `canonical_ready`;
//      - `sessions-running` with `remaining`, for a `ran` bulk, a kept `profile` and "clear all" alone, while
//        `runs.liveIn(bulk)` is not empty. Never for an `out` bulk, whose sessions were never marked, and never for
//        the sparks', whose clear stops its runs instead (`runs.stopIn`, S16 item 8);
//   3. read what the store holds: `storeSessions(store)`, every page; then, before any tomb, try the record:
//      `wouldPublish(bulk, rows, at)`, with the rows step 4 is about to tombstone (none for an `out` bulk or a
//      profile deleted with its history). It changes nothing; a refusal answers `clear-failed`;
//   4. tombstone, durably, BEFORE the record changes, as `tombstone(rows, {bulk, store})`, for a `ran` bulk, a kept
//      `profile` and the sparks': step 3's rows (each row's kind mapped to its catalog agent, never a literal)
//      together with `members(bulk)`, less every row the live marks place in ANOTHER bulk (`placeOf`: a session on
//      its way to the sparks' store stays the sparks', I7). Two exceptions write no tomb at all: an `out` bulk (the
//      decision ends, and its sessions were never marked) and a profile deleted with its history (its root is gone);
//   5. `clear(bulk, at)`;
//   6. `apply()`: the reload starts the next generation and deletes the old store;
//   7. answer from the reload's `deleted` row, else from step 3's count.
// A failure before step 4, the try's refusal among them, answers `clear-failed` and changed nothing. From step 4 on
// the clear is committed: a failure, or a fieldd that dies, leaves tombs that name a store the record still lists,
// and `unfinished()` finds it at the next ready or the next boot.

/** A bulk's id (S15.1): the contracts' own type, re-exported here and never declared a second time. */
export type { BulkId } from "@vibefield/contracts";

/** One bulk as the record holds it: its id, the store rosetta is told, and what its kind of bulk carries (the agent
 * kind of a `ran` or `out` bulk, the Agent Profile set of a `profile` bulk). */
export interface BulkDef {
  readonly id: BulkId;
  readonly store: string;
  readonly kind?: string /* AgentKind */;
  readonly profileSet?: string;
  readonly label?: string;
  readonly retired?: boolean;
  readonly broughtInAt?: string;
}

/** The record's model, as the clears and the doors use it. */
export interface BulkRecordPort {
  bulks(): readonly BulkDef[];
  /** adds; never withdraws */
  bringIn(kinds: readonly string[], at: string): boolean;
  /** Tries the record this clear would publish, and changes nothing (2026-11-27; step 3's try, before any tomb): the
   * bulk's store moved to `delete`, its next generation in its place where the bulk lives on, `rows` standing as
   * tombs of that store. Answers undefined when that record renders and validates, else the refusal. The try's own
   * rules (2026-11-28) are `unseeded`, `bulk-unknown` and `not-read` (the bulk's store does not read a source it takes
   * in by folder): each a wait; every other rule is the render's or the validator's, a fault. `ending: true` tries
   * the record `endProfile(set, "clear", at)` would publish, for a profile deleted with its history, and never answers
   * `not-read`. */
  wouldPublish(
    bulk: BulkId,
    rows: readonly { agent: string; session: string; set?: string }[],
    at: string,
    opts?: { readonly ending?: boolean },
  ): { readonly rule: string; readonly message: string } | undefined;
  /** (2026-11-28) true once the record holds a format-2 record it wrote or read from disk; false while a lost record
   * is not written again (a fresh model, a set-aside, the start record of a lost record) */
  written(): boolean;
  clear(bulk: BulkId, at: string): { deleting: string; next: string | null };
  endProfile(set: string, mode: "clear" | "keep", at: string): { deleting: string | null };
  /** publish, then S3; resolves with its answer */
  apply(): Promise<ReloadOutcome>;
  /** every live mark the renderer places in that bulk (S15.2), listed by rosetta or not */
  members(bulk: BulkId): readonly { agent: string; session: string; set?: string }[];
  /** I8 (2026-11-27): each store the record still lists in `stores` that a tomb of that store's OWN bulk names as
   * the store its clear deletes. A tomb of another bulk, or one that names an outside store, never answers. */
  unfinished(): readonly { bulk: BulkId; store: string }[];
}

/** over AgentRuntimeService: the runs that are live now, by the bulk their current session belongs to */
export interface LiveRunsPort {
  /** False until this boot has re-attached, or given up on, every run it held. Before that a held run is not yet
   * live here, `liveIn` cannot see it, and every clear is refused `reading` (step 2). */
  settled(): boolean;
  /** live runs whose CURRENT session `placeOf` puts in that bulk */
  liveIn(bulk: BulkId): readonly { runtimeRunId: string }[];
  /** Stops them (the Sparks clear only), and resolves with how many stopped, how many would not, and which
   * (2026-11-27): `left` has one entry per run that would not stop (`left.length === remaining`), with the spark the
   * run belongs to (its mark's `spark`, else the spark whose own folder under the homes holds the run's working
   * folder). */
  stopIn(bulk: BulkId): Promise<{
    stopped: number;
    remaining: number;
    left: readonly { runtimeRunId: string; spark?: string }[];
  }>;
}

/** on IndexService: rosetta's four store routes (S2 to S4), reached with fieldd's own bearer fetch */
export interface StoreClientPort {
  stores(): Promise<StoresResponse>;
  /** every page of S2.2 */
  storeSessions(name: string): Promise<readonly StoreSessionRow[]>;
  reloadEnrollment(waitMs?: number): Promise<ReloadResponse>;
  deleteStore(name: string): Promise<DeleteStoreResponse>;
}

/** What publishing the record and asking rosetta to reload it came to. */
export type ReloadOutcome =
  /** 200 */
  | { readonly state: "applied"; readonly response: ReloadResponse }
  /** 400: the last accepted bytes are back on disk */
  | { readonly state: "rolled-back"; readonly reason: string }
  /** 409: the daemon is restarted on the new record */
  | { readonly state: "restarting" }
  /** 503 or not ready: the next start reads the file */
  | { readonly state: "deferred" };

/** SessionMarks satisfies it (S14.3) */
export interface MarksPort {
  live(): readonly SessionMarkFacts[];
  tombs(): readonly SessionTombFacts[];
  /** durable before it returns; it throws when it cannot make its lines durable (S14.3) */
  tombstone(
    rows: readonly { agent: string; session: string; set?: string }[],
    of: { bulk: string; store: string },
  ): number;
  isMarked(agent: string, session: string): boolean;
}
