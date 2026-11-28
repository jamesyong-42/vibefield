import { z } from "zod";
import {
  AbsoluteDataRoot,
  AgentKind,
  AgentProfileId,
  AgentProfileSetId,
  IndexPhase,
  IndexRetiredRuntime,
  IndexSearchWireState,
} from "./agent-index";
import { isAbsoluteDesktopPath } from "./paths";
import { INDEX_SETS } from "./registries";
import { IndexNativeSessionId } from "./session-marks";

// ── HR-V2 (2026-11-26): ONE ROAD FOR HISTORY, THE STORES. A bulk is a set of folders included in an ingestion, and one
// unit the person can keep or clear on its own (HR-D2, HR-D17, HR-D20). VibeField works each set out from its own
// records and hands rosetta the sets as STORES in the enrollment record, format 2 (`users/<fuid>/index/enrollment.json`,
// rosettad's `--enroll` input). rosetta knows no spark, no profile, no mark and no consent: a store is a name and a list
// of sources, each source an agent's root read whole, or narrowed by two filters, by project (a working folder and
// everything under it) and by session (the agent's own id), each taking in or leaving out (HR-D21).
//
// Two halves here. The RECORD as VibeField writes it (`IndexEnrollmentRecordV2`): rosetta's keys, spelled its way
// (snake_case), plus keys only VibeField reads, which rosetta ignores. And the tolerant MIRRORS of rosetta's answers
// about its stores (`GET /api/stores`, `GET /api/stores/{name}/sessions`, `POST /api/enrollment/reload`,
// `POST /api/stores/{name}/delete`, and the store fields of `/api/status`), in rosetta's own keys: `.passthrough()` at
// every level, a state this build does not know read as `unknown`, and a measurement rosetta cannot give yet `null`.
// fieldd reaches the routes with its own bearer fetch, never through rosetta's client, so none of this needs rosetta's
// newer package to compile. TS-only: field-native reads none of it (gen-jsonschema.ts's agent-plane rule). ──

/** The record's format this build writes. Format 1 (`IndexEnrollmentRecord`) is migrated in memory and written as
 * format 2 at the first publish; a format above this one is held and never written over. */
export const INDEX_ENROLLMENT_FORMAT_2 = 2;

/** A store's name as the record spells it (S1): lowercase letters, digits and hyphens, a letter or digit first, at
 * most 63. A name beginning `_` is rosetta's own (`_home`, `_legacy`) and is refused in a record. Names mean nothing to
 * rosetta: a bulk and its store are joined only by the store's `bulk` key, never by parsing a name. */
export const STORE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const StoreName = z
  .string()
  .regex(STORE_NAME_PATTERN, "a store name is ^[a-z0-9][a-z0-9-]{0,62}$");
export type StoreName = z.infer<typeof StoreName>;

/** rosetta's own store names: one store `_home` under a format-1 record, and the split's remnant `_legacy`. They appear
 * in rosetta's answers and never in a record. */
export const ROSETTA_STORE_NAMES = { HOME: "_home", LEGACY: "_legacy" } as const;

/** A project in a filter: an absolute folder (POSIX, a drive or UNC), never a `~` form; rosetta normalises it as it
 * does `exclude_cwds` and matches lexically on component boundaries. */
export const IndexProjectPath = z
  .string()
  .min(1)
  .max(4096)
  .refine(isAbsoluteDesktopPath, "a project is an absolute folder (`~` forms are refused)");

/** One filter (S1): sessions whose working folder is under one of `projects`, and sessions named in `sessions` by the
 * agent's own id. Both default to empty. Bounded by rosetta (S1 rule 9): past a bound the record is refused, never
 * cut. */
export const IndexStoreFilter = z
  .object({
    projects: z.array(IndexProjectPath).max(INDEX_SETS.PROJECTS_MAX).optional(),
    sessions: z.array(IndexNativeSessionId).max(INDEX_SETS.SESSIONS_MAX).optional(),
  })
  .passthrough();
export type IndexStoreFilter = z.infer<typeof IndexStoreFilter>;

/** One source (S1): an agent `kind` over a `root` (absent: the kind's own root). `include` absent or `null` reads the
 * whole root; present, it reads exactly its lists, and `{}` reads nothing. `exclude` leaves out what it names. Judged on
 * a session's ROOT session: a child goes where its root goes. `profile_id` and `set` are VibeField's own (S15.5). */
export const IndexStoreSource = z
  .object({
    kind: AgentKind,
    root: AbsoluteDataRoot.optional(),
    label: z.string().min(1).max(64).optional(),
    include: IndexStoreFilter.nullable().optional(),
    exclude: IndexStoreFilter.optional(),
    /** VibeField's join to the Agent Profile whose sign-in root this is */
    profile_id: AgentProfileId.optional(),
    /** the Agent Profile set the source belongs to (`native` is This Mac) */
    set: AgentProfileSetId.optional(),
  })
  .passthrough();
export type IndexStoreSource = z.infer<typeof IndexStoreSource>;

/** What kind of bulk a store is (S15.1), VibeField's own word, OPEN: a newer build's word still reads. */
export const INDEX_STORE_BULK_KINDS = ["sparks", "profile", "ran-here", "outside"] as const;
export type IndexStoreBulkKind = (typeof INDEX_STORE_BULK_KINDS)[number];

/** The bulk a store holds (S15.5): VibeField's only join between a bulk and its store. `kind` is the agent kind of a
 * `ran-here` or `outside` store, `set` the Agent Profile set of a `profile` store. rosetta ignores it. */
export const IndexStoreBulk = z
  .object({
    of: z.string().min(1).max(32),
    kind: AgentKind.optional(),
    set: AgentProfileSetId.optional(),
  })
  .passthrough();
export type IndexStoreBulk = z.infer<typeof IndexStoreBulk>;

/** One store (S1): a name and its sources, in precedence order with the record's other stores. A store may have no
 * source: it serves empty. `withheld` is VibeField's own (S15.5 as amended, 2026-11-27), and rosetta ignores it: the
 * sources left out of `sources` because their kind is not read now (the running daemon refused it, or this build has
 * no own root for it), each one whole, as `sources` would hold it. They go back to `sources` when the kind is read
 * again. Absent when nothing is withheld. */
export const IndexStoreSpec = z
  .object({
    name: StoreName,
    sources: z.array(IndexStoreSource),
    bulk: IndexStoreBulk.optional(),
    withheld: z.array(IndexStoreSource).optional(),
  })
  .passthrough();
export type IndexStoreSpec = z.infer<typeof IndexStoreSpec>;

/** A bring-in (HR-D8): the agent kind brought in from outside VibeField, and when. VibeField's own. */
export const IndexBroughtIn = z.object({ kind: AgentKind, at: z.string().min(1) }).passthrough();
export type IndexBroughtIn = z.infer<typeof IndexBroughtIn>;

/** Format 1's top-level keys, refused in format 2 (S1 rule 11). */
export const INDEX_ENROLLMENT_FORMAT_1_KEYS = [
  "enabled_kinds",
  "runtimes",
  "exclude_cwds",
] as const;

/** The enrollment record, format 2, as VibeField writes it (S1, S15.5). Order is precedence: a session belongs to the
 * first store with a source that selects it. `delete` names stores whose folders rosetta removes, at start and at every
 * reload, and a deleted name stays in it for good (S15.4). VibeField's own keys: `brought_in`, `retired` (format 1's
 * rows), `generations` (a store's base name to its generation, bumped at a clear), `cleared_at` (the last clear of any
 * bulk) and `updated_at`, all ISO; and `seed_owed` (S15.5 as amended, 2026-11-27), which only the start record of a
 * lost record carries: a record that names no store, written at the record's path so the daemon can come up and list
 * its stores. A file that carries it `true` is read as a lost record, and no publish writes it.
 *
 * This holds the record's shape: the grammar and bounds of every name, root, project and session id, the format, no
 * format-1 key, no name twice and none both kept and deleted. What needs more than the record is the validator's
 * (fieldd's `validateStores`) and rosetta's: whether a kind is registered, a root equal to or nested with the kind's
 * own root, a (kind, root) twice in one store, two roots that nest (S1 rules 2 and 8). */
export const IndexEnrollmentRecordV2 = z
  .object({
    format: z.literal(INDEX_ENROLLMENT_FORMAT_2),
    stores: z.array(IndexStoreSpec),
    delete: z.array(StoreName).optional(),
    brought_in: z.array(IndexBroughtIn).optional(),
    retired: z.array(IndexRetiredRuntime).optional(),
    generations: z.record(z.string(), z.number().int().min(1)).optional(),
    cleared_at: z.string().min(1).optional(),
    updated_at: z.string().min(1).optional(),
    seed_owed: z.boolean().optional(),
  })
  .passthrough()
  .superRefine((record, ctx) => {
    for (const key of INDEX_ENROLLMENT_FORMAT_1_KEYS)
      if (key in record)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is format 1's and is refused in format 2`,
        });
    const seen = new Set<string>();
    for (const [index, store] of record.stores.entries()) {
      if (seen.has(store.name))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["stores", index, "name"],
          message: `store "${store.name}" is named twice`,
        });
      seen.add(store.name);
    }
    for (const [index, name] of (record.delete ?? []).entries())
      if (seen.has(name))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["delete", index],
          message: `store "${name}" is both in stores and in delete`,
        });
  });
export type IndexEnrollmentRecordV2 = z.infer<typeof IndexEnrollmentRecordV2>;

// ── rosetta's answers, mirrored (S2 to S5) ──

/** A store's state (S2.1, rosetta's word): `retired` is a store the record no longer names and does not ask to delete
 * (its engine stopped, its folder served read-only); `deleting` one the record names in `delete`, until its folder is
 * gone. A word this build does not know reads `unknown`. */
export const INDEX_STORE_STATES = [
  "starting",
  "building",
  "splitting",
  "rebuilding",
  "live",
  "retired",
  "deleting",
  "failed",
  "unknown",
] as const;
export const IndexStoreState = z.enum(INDEX_STORE_STATES).catch("unknown");
export type IndexStoreState = (typeof INDEX_STORE_STATES)[number];

/** A source's state (S2.1): `missing` is a root that does not exist, read as a warning. */
export const INDEX_STORE_SOURCE_STATES = ["active", "missing", "unknown"] as const;
export const IndexStoreSourceState = z.enum(INDEX_STORE_SOURCE_STATES).catch("unknown");
export type IndexStoreSourceState = (typeof INDEX_STORE_SOURCE_STATES)[number];

/** One source of a store as rosetta lists it. `root` is the record's spelling, `null` for the kind's own root. */
export const StoreSourceRow = z
  .object({
    kind: z.string().min(1),
    root: z.string().nullable(),
    runtime_id: z.string(),
    label: z.string().nullable().optional(),
    state: IndexStoreSourceState,
  })
  .passthrough();
export type StoreSourceRow = z.infer<typeof StoreSourceRow>;

/** One store as rosetta lists it (S2.1). The list is of FOLDERS, not of the record: every store folder rosetta finds
 * is a row, named or not. `named`: the record names it in `stores`. `sessions` is the top-level sessions it owns;
 * `bytes` its folder's size and `measured_at` when it was measured, both `null` until measured. `name` is open:
 * rosetta's `_home` and `_legacy` answer too. */
export const StoreRow = z
  .object({
    name: z.string().min(1),
    state: IndexStoreState,
    named: z.boolean(),
    sources: z.array(StoreSourceRow),
    sessions: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative().nullable(),
    measured_at: z.number().int().nonnegative().nullable().optional(),
    canonical_ready: z.boolean(),
    search: IndexSearchWireState.nullable().optional(),
    /** rosetta's account of a failure, when `state` is `failed`; a reader says the state and never parses this */
    error: z.unknown().optional(),
  })
  .passthrough();
export type StoreRow = z.infer<typeof StoreRow>;

/** The split's remnant (S4.3): today's index after every store was built from it, served read-only (`serving`) or
 * only kept (`kept`). A word this build does not know reads `unknown`, and nothing is deleted on it (S15.6). */
export const INDEX_LEGACY_STATES = ["serving", "kept", "unknown"] as const;
export const IndexLegacyState = z.enum(INDEX_LEGACY_STATES).catch("unknown");
export type IndexLegacyState = (typeof INDEX_LEGACY_STATES)[number];

export const StoresLegacy = z
  .object({
    state: IndexLegacyState,
    bytes: z.number().int().nonnegative().nullable().optional(),
  })
  .passthrough();
export type StoresLegacy = z.infer<typeof StoresLegacy>;

/** The split of today's index into stores (S4.3): `running`, or `done`. A word this build does not know reads
 * `unknown`. `unassigned_sessions` (sessions no store selects, kept only in the remnant) is never defaulted: absent is
 * absent, and the remnant is deleted only on a present 0 (S15.6). */
export const INDEX_SPLIT_STATES = ["running", "done", "unknown"] as const;
export const IndexSplitState = z.enum(INDEX_SPLIT_STATES).catch("unknown");
export type IndexSplitState = (typeof INDEX_SPLIT_STATES)[number];

export const StoresSplit = z
  .object({
    state: IndexSplitState,
    stores_done: z.number().int().nonnegative().optional(),
    stores_total: z.number().int().nonnegative().optional(),
    unassigned_sessions: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type StoresSplit = z.infer<typeof StoresSplit>;

/** `GET /api/stores` (S2.1), bearer only. A format-1 daemon answers one store `_home`, with no remnant and no split. */
export const StoresResponse = z
  .object({
    format: z.number().int().min(1),
    stores: z.array(StoreRow),
    legacy: StoresLegacy.nullable().optional(),
    split: StoresSplit.nullable().optional(),
  })
  .passthrough();
export type StoresResponse = z.infer<typeof StoresResponse>;

/** One top-level session a store OWNS (S2.2), for a host that must remember it before the store is deleted.
 * `native_session_id` is the agent's own id and `session_id` rosetta's. `root` is `null` for the kind's own root.
 * `first_at` and `last_at` bound the session tree's activity (epoch ms), `null` when the store cannot say; `first_at` is
 * absent from a daemon before it. `bytes` is the agent files read for the tree when the store can say it without a
 * scan, else `null`, and a consumer never depends on it. */
export const StoreSessionRow = z
  .object({
    kind: z.string().min(1),
    root: z.string().nullable(),
    runtime_id: z.string(),
    native_session_id: z.string().min(1),
    session_id: z.string().min(1),
    cwd: z.string().nullable().optional(),
    first_at: z.number().nullable().optional(),
    last_at: z.number().nullable().optional(),
    bytes: z.number().int().nonnegative().nullable().optional(),
  })
  .passthrough();
export type StoreSessionRow = z.infer<typeof StoreSessionRow>;

/** `GET /api/stores/{name}/sessions?limit&cursor` (S2.2): one page, ordered by `session_id`; `next` is an opaque
 * cursor, `null` on the last page. `limit` is 1 to STORE_SESSIONS_PAGE_MAX. An unknown store answers 404. */
export const StoreSessionsResponse = z
  .object({
    name: z.string().min(1),
    sessions: z.array(StoreSessionRow),
    next: z.string().nullable(),
  })
  .passthrough();
export type StoreSessionsResponse = z.infer<typeof StoreSessionsResponse>;

/** The most sessions one page of S2.2 carries, and its default. */
export const STORE_SESSIONS_PAGE_MAX = 5000;

/** What a reload did to one store (S3): `deleted` carries what the store held and whether its folder is gone yet. A
 * word this build does not know reads `unknown`. */
export const INDEX_RELOAD_CHANGES = [
  "added",
  "updated",
  "unchanged",
  "retired",
  "deleted",
  "unknown",
] as const;
export const IndexReloadChange = z.enum(INDEX_RELOAD_CHANGES).catch("unknown");
export type IndexReloadChange = (typeof INDEX_RELOAD_CHANGES)[number];

export const ReloadStoreRow = z
  .object({
    name: z.string().min(1),
    change: IndexReloadChange,
    sessions: z.number().int().nonnegative().optional(),
    bytes: z.number().int().nonnegative().nullable().optional(),
    removed: z.boolean().optional(),
  })
  .passthrough();
export type ReloadStoreRow = z.infer<typeof ReloadStoreRow>;

/** Where a newly named session stands after a reload (S3): `listed` (in the lists now), `pending` (accepted, not
 * listed within the wait, or its store is still splitting), `absent` (no file or row of that name under the root). A
 * word this build does not know reads `unknown`. The session id is given in every state. */
export const INDEX_SELECTED_STATES = ["listed", "pending", "absent", "unknown"] as const;
export const IndexSelectedState = z.enum(INDEX_SELECTED_STATES).catch("unknown");
export type IndexSelectedState = (typeof INDEX_SELECTED_STATES)[number];

export const ReloadSelectedRow = z
  .object({
    store: z.string().min(1),
    kind: z.string().min(1),
    root: z.string().nullable(),
    native_session_id: z.string().min(1),
    session_id: z.string().min(1),
    state: IndexSelectedState,
  })
  .passthrough();
export type ReloadSelectedRow = z.infer<typeof ReloadSelectedRow>;

/** `POST /api/enrollment/reload?wait_ms` (S3), bearer only: the record re-read and applied while running. It answers
 * when every newly selected session is listed, or at the wait's end. `removed_sessions` counts sessions purged from a
 * store because they moved to another. */
export const ReloadResponse = z
  .object({
    format: z.number().int().min(1),
    stores: z.array(ReloadStoreRow),
    selected: z.array(ReloadSelectedRow),
    removed_sessions: z.number().int().nonnegative(),
    split: StoresSplit.nullable().optional(),
  })
  .passthrough();
export type ReloadResponse = z.infer<typeof ReloadResponse>;

/** `POST /api/stores/{name}/delete` (S4.1), bearer only: for the split's remnant (`_legacy`), a retired store and a
 * retry. `removed` is `false` when the folder was not gone 5 s after it left the lists; removal then goes on in the
 * background and at the next start. */
export const DeleteStoreResponse = z
  .object({
    deleted: z.string().min(1),
    sessions: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative().nullable(),
    removed: z.boolean(),
  })
  .passthrough();
export type DeleteStoreResponse = z.infer<typeof DeleteStoreResponse>;

/** One store in `/api/status`'s `daemon.stores` (S5 item 3): its state, its ingest phase, whether its canonical
 * projection is ready, and when its inventory ended (`null` until it does). */
export const StatusStoreRow = z
  .object({
    name: z.string().min(1),
    state: IndexStoreState,
    phase: IndexPhase,
    canonical_ready: z.boolean(),
    metadata_ready_at: z.number().nullable().optional(),
  })
  .passthrough();
export type StatusStoreRow = z.infer<typeof StatusStoreRow>;

/** A runtime row of `/api/status` as far as the stores reach it (S5 item 3): a backfill row
 * (`daemon.ingest.runtimes[]`) and a live row (`daemon.runtimes[]`) each name the store they are of. One runtime id
 * appears once per store with a source over it, so a reader keys both lists by (store, runtime id), never by the
 * runtime id alone (`statusRuntimeKey`). `store` is absent or `null` from a daemon that names none. */
export const StatusRuntimeStoreRow = z
  .object({
    kind: z.string(),
    runtime_id: z.string().optional(),
    store: z.string().min(1).nullable().optional(),
  })
  .passthrough();
export type StatusRuntimeStoreRow = z.infer<typeof StatusRuntimeStoreRow>;

/** `/api/status`, narrowed to what the stores add to it (S5 item 3), every addition optional: an older daemon's
 * status reads as one store. */
export const StatusStoresResponse = z
  .object({
    daemon: z
      .object({
        stores: z.array(StatusStoreRow).nullable().optional(),
        ingest: z
          .object({ runtimes: z.array(StatusRuntimeStoreRow).optional() })
          .passthrough()
          .optional(),
        runtimes: z.array(StatusRuntimeStoreRow).optional(),
      })
      .passthrough(),
  })
  .passthrough();
export type StatusStoresResponse = z.infer<typeof StatusStoresResponse>;

/** The key a status runtime row is read by: its store and its runtime id together (S5 item 3). */
export function statusRuntimeKey(row: {
  readonly store?: string | null | undefined;
  readonly runtime_id?: string | undefined;
}): string {
  return JSON.stringify([row.store ?? null, row.runtime_id ?? ""]);
}
