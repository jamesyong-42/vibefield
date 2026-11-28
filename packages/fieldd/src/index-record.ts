import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import {
  AbsoluteDataRoot,
  AgentKind,
  AgentProfileSetId,
  bulkIdOf,
  bulkIdParts,
  INDEX_ENROLLMENT_FORMAT_2,
  type IndexEnrollmentRecord,
  IndexEnrollmentRecord as IndexEnrollmentRecordSchema,
  IndexEnrollmentRecordV2,
  type IndexRetiredRuntime,
  type IndexStoreSource,
  LAYOUT,
  NATIVE_PROFILE_SET_ID,
  type SessionTombFacts,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import type { BulkDef, BulkId, BulkRecordPort, MarksPort } from "./history-ports";
import {
  excusedIn,
  folderKey,
  generationOfName,
  heldSources,
  type ProfileRoot,
  placeOf,
  renderStores,
  rootsNest,
  type SetsInput,
  SetsRefusal,
  storeName,
  unfinishedClears,
} from "./index-sets";

// HR-V2 (vfs-3a, 2026-11-27; S15.3 to S15.5, S15.7): THE RECORD. What this user brought in, which Agent Profile sign-in
// roots History reads, what was cleared, and the names rosetta was told: the MODEL of the enrollment record
// (`users/<fuid>/index/enrollment.json`, LAYOUT.INDEX_ENROLLMENT_FILE), and its publish. The model is the truth; the
// file is what `renderStores` makes of it with the marks (index-sets.ts), byte for byte rosettad's `--enroll` input.
//
// Loading: format 2 is parsed into the model. Format 1 (`enabled_kinds`, `runtimes`, `retired`) is migrated in memory
// and written as format 2 at the first publish: each kind brought in at the record's `updated_at`, each managed root
// a sign-in root of its Agent Profile (the set from the profile's own record, else from its folder
// `agents/profiles/<set>/…`, else `r<8 hex of the root>`), a root the person retired kept as a retired root (its
// history stays readable, S16.4) and a root the daemon refused kept only among the record's `retired` rows. A format
// above 2 is HELD: never written over, and nothing is published (a newer build wrote it). An unreadable file is set
// aside, as format 1 did, and so is a folder at the record's path; the model then starts empty. A format-2 file that
// carries `seed_owed: true` is the START RECORD of a lost record (S15.5 as amended, 2026-11-27): it names no store, it
// stays where it is, and it is read as a lost record, which publishes nothing before the seed.
//
// Two lines here can lose a person's history, and both are kept:
//   - a lost `brought_in` or sign-in root would leave what it held in rosetta's remnant of today's index (S4.3): the
//     migration carries every one, and a root it cannot write (one that nests with a kind's own root or with another
//     sign-in root) is kept in `retired` and logged, never dropped silently;
//   - a name a clear deleted is never named again, and stays in `delete` for good (S15.4): the model takes the
//     record's `delete` and `generations` after every render, and nothing here removes a name from either.
// A third is kept by the record itself (S15.5 as amended, 2026-11-27): a source whose kind is not read now (refused by
// the running daemon, or with no own root in this build) is written into its store's `withheld`, whole. The model
// reads a profile's sign-in roots from `sources` and `withheld` alike, and every render carries from the record last
// written or read, so such a source outlives a restart of fieldd and a rollback, and is read again when its kind is.
// ONE spelling per sign-in root, the first published (also through the migration): a root respelled (`…/claude-1/`
// then `…/claude-1`) would sit beside its first spelling in the sparks' store, which I7 never drops, and every render
// would be refused `roots-nest` for good.
//
// Wired by vfs-3b (2026-11-28): the index service publishes it, the doors change it, and the start record of a lost
// record is written here (`writeStartRecord`) before the daemon that lists the stores for the seed starts.

/** Where the model's facts come from beside its own: the catalog's kinds and own roots, the sparks' homes, and the
 * kinds the running daemon refused (S15.3 as amended). Read at every render. */
export interface IndexRecordEnv {
  readonly ownRoots: ReadonlyMap<string, string>;
  readonly kindOf: (agent: string) => string | undefined;
  readonly homes: readonly string[];
  readonly refusedKinds?: ReadonlySet<string> | undefined;
}

export interface IndexRecordOptions {
  /** the record's absolute path (LAYOUT.INDEX_ENROLLMENT_FILE under the user root) */
  readonly path: string;
  readonly env: () => IndexRecordEnv;
  /** the marks record (S14): its live marks and standing tombs */
  readonly marks: Pick<MarksPort, "live" | "tombs">;
  /** the migration's first source of a root's set: the Agent Profile's own record, by its profile id */
  readonly setOfProfile?: ((profileId: string) => string | undefined) | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

/** One sign-in root as the model holds it: spelled as first published, filed under its set. A retired root keeps
 * its source (S16.4); `retiredAt` says when it was retired. */
export interface RecordRoot {
  readonly kind: string;
  readonly root: string;
  readonly set: string;
  readonly label?: string | undefined;
  readonly profileId?: string | undefined;
  readonly retiredAt?: string | undefined;
}

/** A root to read, from an Agent Profile's sign-in (the profile service's enrollment spec, with its set). */
export interface EnrollRootSpec {
  readonly kind: string;
  readonly dataRoot: string;
  readonly set: string;
  readonly label?: string | undefined;
  readonly profileId?: string | undefined;
}

/** What a publish did. `moved` is set on the one publish that first wrote format 2 over a format-1 file: the
 * migration owes the setup moment `history-kept` (HR-D31) only when that record had brought nothing in. */
export interface PublishResult {
  readonly changed: boolean;
  readonly record: IndexEnrollmentRecordV2;
  readonly moved: { readonly historyKeptOwed: boolean } | null;
}

/** The record is held: a newer build wrote a format this one does not know. Nothing is written over it. */
export class RecordHeld extends Error {
  readonly format: unknown;
  constructor(format: unknown) {
    super(
      `the enrollment record is format ${String(format)}, newer than this build: held, never written over`,
    );
    this.name = "RecordHeld";
    this.format = format;
  }
}

/** The record was lost (absent, or set aside) and rosetta's list of stores was not read yet: nothing that names a
 * bulk's generation is published until `seedFromStores` took that list (HR-V2, vfs-3a mend, 2026-11-27). A lost record
 * whose last clear left no tomb standing would name a deleted generation again, and leave the live store out of both
 * `stores` and `delete`, for rosetta to retire by omission. */
export class RecordUnseeded extends Error {
  constructor() {
    super(
      "the enrollment record was lost and rosetta's list of stores was not read yet: nothing is published before the seed",
    );
    this.name = "RecordUnseeded";
  }
}

/** A bulk the record holds no store for: nothing to clear. */
export class BulkUnknown extends Error {
  readonly bulk: string;
  constructor(bulk: string) {
    super(`the record holds no store for bulk ${bulk}`);
    this.name = "BulkUnknown";
    this.bulk = bulk;
  }
}

/** The model: plain data, so a preview can work on a copy. */
interface Model {
  broughtIn: Map<string, string>;
  roots: RecordRoot[];
  retired: IndexRetiredRuntime[];
  generations: Record<string, number>;
  deleted: string[];
  clearedAt: string | undefined;
  updatedAt: string;
}

type Loaded =
  | { readonly from: "none" }
  | { readonly from: "format-2"; readonly record: IndexEnrollmentRecordV2; readonly bytes: string }
  | { readonly from: "format-1"; readonly historyKeptOwed: boolean }
  | { readonly from: "held"; readonly format: unknown }
  | { readonly from: "set-aside" }
  | { readonly from: "start-record" };

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const textOf = (record: IndexEnrollmentRecordV2): string => `${JSON.stringify(record, null, 2)}\n`;
const sameRoot = (a: { kind: string; root: string }, b: { kind: string; root: string }): boolean =>
  a.kind === b.kind && folderKey(a.root) === folderKey(b.root);
const rowRoot = (row: IndexRetiredRuntime): { kind: string; root: string } => ({
  kind: row.kind,
  root: row.data_root,
});
/** A managed root's set from its folder: `…/agents/profiles/<set>/…` (LAYOUT.AGENT_PROFILE_SETS_DIR), the last such
 * run of segments, when what follows reads as a set. */
function setFromPath(root: string): string | undefined {
  const parts = folderKey(root).split("/");
  const dir = LAYOUT.AGENT_PROFILE_SETS_DIR;
  for (let at = parts.length - dir.length - 1; at >= 0; at -= 1) {
    if (!dir.every((segment, i) => parts[at + i] === segment)) continue;
    const set = parts[at + dir.length];
    if (
      set !== undefined &&
      AgentProfileSetId.safeParse(set).success &&
      set !== NATIVE_PROFILE_SET_ID
    )
      return set;
  }
  return undefined;
}

/** A source that takes sessions in by folder: its whole root (`include` absent or `null`), or the folders its
 * include names. One that takes in by session id alone holds only what a mark named. */
const takesInByFolder = (source: Pick<IndexStoreSource, "include">): boolean =>
  source.include === undefined ||
  source.include === null ||
  (source.include.projects ?? []).length > 0;

/** A root equal to, inside or around an agent's own root, of any kind. */
const nestsAnOwnRoot = (root: string, ownRoots: ReadonlyMap<string, string>): boolean =>
  [...ownRoots.values()].some((own) => rootsNest(root, own));

/** The set of a root nothing names: `r<8 hex of the sha256 of the root as spelled>`, one store per such root. */
const fallbackSet = (root: string): string =>
  `r${createHash("sha256").update(root, "utf8").digest("hex").slice(0, 8)}`;

/** The record's model, its load and migration, and its publish (S15.5). Every method but `publish`, `accept` and
 * `rollback` works in memory; the port's `apply()` (publish, then rosetta's reload, S15.6) is the index service's,
 * which owns the daemon. */
export class IndexRecord implements Omit<BulkRecordPort, "apply"> {
  readonly #opts: IndexRecordOptions;
  readonly #logger: Logger;
  readonly #now: () => Date;
  #model: Model;
  /** the record last written or loaded, which a render carries its lists from (S15.3 I5, I7, I9), the sources its
   * stores withhold among them (S15.5 as amended): they are in the record itself, so what is read at boot or put back
   * by a rollback carries them as what was last published does */
  #written: IndexEnrollmentRecordV2 | null = null;
  #writtenBytes: string | null = null;
  /** the bytes rosetta last took: what a 400 rolls the file back to (S15.6) */
  #accepted: string | null = null;
  #held: { readonly format: unknown } | null = null;
  /** a format-1 file was read, and no publish has written format 2 over it yet */
  #moving: { readonly historyKeptOwed: boolean } | null = null;
  /** the record was lost (no file, or set aside) and no list of rosetta's stores was taken yet */
  #unseeded = false;
  /** every store name rosetta listed to `seedFromStores`, applied again at every render: a bulk the model learns
   * after the seed (a profile's set enrolled later, a kind brought in later) is held to the same list */
  #seedNames: readonly string[] | null = null;
  constructor(opts: IndexRecordOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
    this.#now = opts.now ?? (() => new Date());
    this.#model = this.#empty();
    const loaded = this.#load();
    if (loaded.from === "format-2") {
      this.#model = this.#fromRecord(loaded.record);
      this.#written = loaded.record;
      this.#writtenBytes = loaded.bytes;
      this.#accepted = loaded.bytes;
    } else if (loaded.from === "held") {
      this.#held = { format: loaded.format };
    } else if (
      loaded.from === "none" ||
      loaded.from === "set-aside" ||
      loaded.from === "start-record"
    ) {
      this.#unseeded = true;
    }
  }

  path(): string {
    return this.#opts.path;
  }

  /** Set when a newer build's record is on disk: nothing is published over it, and the daemon is not started. */
  held(): { readonly format: unknown } | null {
    return this.#held;
  }

  /** True while the record was lost (no file at boot, one set aside, or the start record of a lost record, which
   * carries `seed_owed: true`) and `seedFromStores` has not taken rosetta's list of stores: `publish()` refuses
   * (`RecordUnseeded`) until it has. A format-2 record read from disk and a format-1 migration need no seed. A fresh
   * user root is a lost record too: its seed is rosetta's list, empty or not. */
  needsSeed(): boolean {
    return this.#unseeded;
  }

  /** HR-V2 (vfs-3a, 2026-11-27): what the next publish will answer as `moved`, readable BEFORE it. Set while a
   * format-1 file was migrated in memory and no publish has written format 2 over it yet; null otherwise, and null
   * again once that publish landed. With it the service can record the setup moment `history-kept` before the first
   * format-2 write: a fieldd that dies between the two then finds the format-1 file again and owes the same, where
   * the other order would lose the moment for good. */
  migrationOwed(): { readonly historyKeptOwed: boolean } | null {
    return this.#moving === null ? null : { ...this.#moving };
  }

  /** `BulkRecordPort.written()` (LEAD-DECISIONS-3 §Q3 item 5, 2026-11-28): true once the model holds a format-2 record
   * it wrote or read from disk; false on a fresh or migrated model before its first publish, after a set-aside and
   * while a lost record waits for its seed (its start record is not a record it reads). */
  written(): boolean {
    return this.#written !== null;
  }

  /** The record last written or read, a deep copy; null before the first publish of a fresh or migrated record. */
  record(): IndexEnrollmentRecordV2 | null {
    return this.#written === null ? null : structuredClone(this.#written);
  }

  /** Every sign-in root the model reads, retired ones too, in the order they came. */
  roots(): readonly RecordRoot[] {
    return this.#model.roots.map((root) => ({ ...root }));
  }

  /** kind → when it was brought in (ISO). */
  broughtIn(): ReadonlyMap<string, string> {
    return new Map(this.#model.broughtIn);
  }

  /** The record's `retired` rows: roots retired or ended, and roots the daemon refused. */
  retired(): readonly IndexRetiredRuntime[] {
    return structuredClone(this.#model.retired);
  }

  // ── BulkRecordPort, the record's half ──

  /** One row per store of the record last written or read whose bulk this build knows, read by its `bulk` key. */
  bulks(): readonly BulkDef[] {
    const record = this.#written;
    if (record === null) return [];
    const defs: BulkDef[] = [];
    for (const store of record.stores) {
      const bulk = store.bulk;
      if (bulk === undefined) continue;
      if (bulk.of === "sparks") defs.push({ id: bulkIdOf({ of: "sparks" }), store: store.name });
      else if (bulk.of === "profile" && bulk.set !== undefined) {
        const roots = this.#model.roots.filter((root) => root.set === bulk.set);
        const label = roots.find((root) => root.label !== undefined)?.label;
        defs.push({
          id: bulkIdOf({ of: "profile", set: bulk.set }),
          store: store.name,
          profileSet: bulk.set,
          ...(label !== undefined ? { label } : {}),
          ...(roots.length > 0 && roots.every((root) => root.retiredAt !== undefined)
            ? { retired: true }
            : {}),
        });
      } else if ((bulk.of === "ran-here" || bulk.of === "outside") && bulk.kind !== undefined) {
        const at = this.#model.broughtIn.get(bulk.kind);
        defs.push({
          id: bulkIdOf({ of: bulk.of, kind: bulk.kind }),
          store: store.name,
          kind: bulk.kind,
          ...(bulk.of === "outside" && at !== undefined ? { broughtInAt: at } : {}),
        });
      }
    }
    return defs;
  }

  /** Brings kinds in (HR-D8): additive, a kind already in stays as it was. Answers whether the model changed. */
  bringIn(kinds: readonly string[], at: string): boolean {
    let changed = false;
    for (const kind of kinds) {
      const parsed = AgentKind.parse(kind);
      if (this.#model.broughtIn.has(parsed)) continue;
      this.#model.broughtIn.set(parsed, at);
      changed = true;
    }
    if (changed) this.#touch();
    return changed;
  }

  /** A bulk's clear, in the model (S15.4): the bulk's store (read from the record by its `bulk` key) moves to
   * `delete` for good, its generation steps, and the next generation's store takes its place when the bulk lives on;
   * an outside bulk's kind leaves `brought_in`. The tombs are the clear's to write BEFORE this (S15.7 step 4). Throws
   * `BulkUnknown` when the record holds no store of that bulk. `next` is the name the bulk's next generation takes
   * WHEN a render writes its store, and null when the bulk does not live on. It is no promise that the next record
   * lists it: the next render writes it at once for the sparks, a kept profile and an agent with an own root, and
   * writes no store for an agent that has none (one that left this build's catalog). A reader that needs the bulk's
   * store reads `bulks()` after the publish. */
  clear(bulk: BulkId, at: string): { deleting: string; next: string | null } {
    const outcome = clearIn(this.#model, this.#written, bulk, at);
    this.#touch();
    return outcome;
  }

  /** A profile's end (S16.5). `keep`: its roots stay sources, marked retired, and its store stays. `clear`: its store
   * moves to `delete` for good and its roots leave the model, kept as `retired` rows to name it by; the sparks' sources
   * over its roots stay (I7, carried by the renderer). */
  endProfile(set: string, mode: "clear" | "keep", at: string): { deleting: string | null } {
    const outcome = endProfileIn(this.#model, this.#written, set, mode, at);
    this.#touch();
    return outcome;
  }

  /** Every live mark the renderer places in that bulk (S15.2), through the one rule. */
  members(bulk: BulkId): readonly { agent: string; session: string; set?: string }[] {
    const env = this.#opts.env();
    return this.#opts.marks
      .live()
      .filter((mark) => placeOf(mark, env.homes, env.kindOf) === bulk)
      .map((mark) => ({
        agent: mark.agent,
        session: mark.session,
        ...(mark.set !== undefined ? { set: mark.set } : {}),
      }));
  }

  /** I8: the stores of the record last written or read that a tomb of their own bulk names. Works from the loaded
   * record before any publish, so a clear a dead fieldd left is found first at the next boot. */
  unfinished(): readonly { bulk: BulkId; store: string }[] {
    if (this.#written === null) return [];
    return unfinishedClears(this.#written, this.#opts.marks.tombs());
  }

  // ── the roots ──

  /** A sign-in root to read (an Agent Profile's). Answers whether the model changed. A root the model holds already,
   * however it is spelled now, keeps its FIRST spelling and takes the new set, label and profile id; enrolling it
   * again ends its retirement. Throws, changing nothing, for a root the daemon would refuse: one that nests with a
   * kind's own root or with another sign-in root. */
  enrollRoot(spec: EnrollRootSpec): boolean {
    const kind = AgentKind.parse(spec.kind);
    const root = AbsoluteDataRoot.parse(spec.dataRoot);
    const set = AgentProfileSetId.parse(spec.set);
    if (set === NATIVE_PROFILE_SET_ID)
      throw new Error(
        "enrollment: This Mac's own roots are read through its bulks, never as a sign-in root",
      );
    // any kind's own root: another kind's would be refused `roots-nest` once that kind's own root is read (S1 rule 8)
    if (nestsAnOwnRoot(root, this.#opts.env().ownRoots))
      throw new Error("enrollment: a sign-in root nests with an agent's own root");
    const model = this.#model;
    const at = model.roots.findIndex((held) => sameRoot(held, { kind, root }));
    const next: RecordRoot = {
      kind,
      root: at === -1 ? root : (model.roots[at] as RecordRoot).root,
      set,
      ...(spec.label !== undefined ? { label: spec.label } : {}),
      ...(spec.profileId !== undefined ? { profileId: spec.profileId } : {}),
    };
    if (at === -1) {
      if (model.roots.some((held) => rootsNest(held.root, root)))
        throw new Error("enrollment: a sign-in root duplicates or nests with another");
      model.roots.push(next);
    } else {
      const before = model.roots[at] as RecordRoot;
      if (
        before.set === next.set &&
        before.label === next.label &&
        before.profileId === next.profileId &&
        before.retiredAt === undefined
      )
        return false;
      model.roots[at] = next;
    }
    model.retired = model.retired.filter((row) => !sameRoot(rowRoot(row), next));
    this.#touch();
    return true;
  }

  /** Retires a sign-in root. Kept as a source (S16.4: its history stays readable) and marked retired; with `refused`
   * (the daemon refused the root, AC-D8) it leaves every store, its store stays (I9), and the row keeps the daemon's
   * line. Answers whether the model changed. */
  retireRoot(row: { kind: string; dataRoot: string }, refused?: { detail: string }): boolean {
    const model = this.#model;
    const at = model.roots.findIndex((held) =>
      sameRoot(held, { kind: row.kind, root: row.dataRoot }),
    );
    if (at === -1) return false;
    const held = model.roots[at] as RecordRoot;
    if (refused === undefined && held.retiredAt !== undefined) return false;
    const when = this.#now().toISOString();
    if (refused === undefined) model.roots[at] = { ...held, retiredAt: when };
    else model.roots.splice(at, 1);
    model.retired = [
      ...model.retired.filter((kept) => !sameRoot(rowRoot(kept), held)),
      retiredRow(held, when, refused),
    ];
    this.#touch();
    return true;
  }

  /** I3's reach (HR-V2, vfs-3a, 2026-11-27): when the record was lost and rosetta's data root may already hold
   * stores, the model is seeded from rosetta's own list of store folders (`GET /api/stores`, every row, live, retired
   * or deleting) BEFORE its first publish: for each bulk the model can name, its generation is the highest the list
   * holds and every generation below it is deleted. Names are composed and compared, never parsed. The seed ends
   * `needsSeed()`, an empty list included (a fresh user root's), and the list is kept: every later render applies it
   * again, so a bulk the model learns after the seed (a profile enrolled later) is held to it too. Answers whether
   * the model changed. */
  seedFromStores(names: readonly string[]): boolean {
    this.#seedNames = [...new Set([...(this.#seedNames ?? []), ...names])];
    this.#unseeded = false;
    return this.#seed(this.#model);
  }

  // ── the file ──

  /** The record this model would publish now, rendered on a copy and written nowhere (S15.3: refused rather than
   * partial; throws `SetsRefusal`). `clear` and `tombs` let a clear try its record first, with the tombs it is about
   * to write, before it writes any (S15.7 as amended, 2026-11-27). */
  preview(
    opts: {
      readonly clear?: BulkId;
      /** a profile's set: the record its `endProfile(set, "clear")` would publish */
      readonly end?: string;
      readonly tombs?: readonly SessionTombFacts[];
      readonly at?: string;
    } = {},
  ): IndexEnrollmentRecordV2 {
    const model = structuredClone(this.#model);
    this.#seed(model);
    const at = opts.at ?? this.#now().toISOString();
    if (opts.clear !== undefined) clearIn(model, this.#written, opts.clear, at);
    if (opts.end !== undefined) endProfileIn(model, this.#written, opts.end, "clear", at);
    return renderStores(this.#input(model, opts.tombs ?? []));
  }

  /** S15.7 as amended (2026-11-27), step 3's try, before any tomb: the record this clear would publish (the bulk's
   * store moved to `delete`, its next generation in its place where the bulk lives on, `rows` standing as tombs of
   * that store, each with the bulk's id), rendered and validated on a copy. Changes nothing. Answers undefined when
   * that record stands, else the refusal: the render's (`SetsRefusal`), or `bulk-unknown` when the record holds no
   * store of that bulk.
   *
   * The try's own rules are three (HR-V2, vf-fieldd.2's first step, 2026-11-28; LEAD-DECISIONS-3 §Q3): `unseeded` (a
   * lost record not seeded yet), `bulk-unknown` (the record holds no store of that bulk) and `not-read`; every other
   * rule is the render's or the validator's (`SetsRefusal`), a fault, never a wait.
   *
   * A record that stands is still refused, rule `not-read`, while the bulk's store does not read a source it takes
   * in by folder (HR-V2, vfs-3a, 2026-11-28; named `withheld` until §Q3 gave the try a word of its own: the
   * validator's `withheld` is a renderer fault). The clear tombstones what rosetta lists of the store and what the marks
   * place in the bulk. A session under a folder rosetta does not read now, with no mark, is in neither list: the next
   * generation would take the same folder in with no exclude for it, and the cleared session would come back when
   * its kind is read again. Such a source is one the record last written or read withholds, or one of a kind that is
   * not read now (refused by the running daemon, or with no own root in this build), whatever that record says. The
   * refusal ends when the kind is read again AND the record that names the source again is published. Never for an
   * outside bulk: its clear writes no tomb and starts no next generation. Never for a source that takes in by
   * session id alone (This Mac's): its next generation starts from the marks.
   *
   * `ending: true` (LEAD-DECISIONS-3 §Q3 item 4, 2026-11-28): the try of a profile deleted with its history, which
   * tries the record `endProfile(set, "clear", at)` would publish. It never answers `not-read`: no next generation
   * takes the profile's folder in. For a bulk that is not a profile's it answers `bulk-unknown`. */
  wouldPublish(
    bulk: BulkId,
    rows: readonly { agent: string; session: string; set?: string }[],
    at: string,
    opts: { readonly ending?: boolean } = {},
  ): { readonly rule: string; readonly message: string } | undefined {
    const ending = opts.ending === true;
    // the publish this tries would be refused: say so, as the publish would
    if (this.#unseeded) return { rule: "unseeded", message: new RecordUnseeded().message };
    const store = storeOfBulk(this.#written, bulk);
    if (store === undefined)
      return { rule: "bulk-unknown", message: new BulkUnknown(bulk).message };
    const tombs: SessionTombFacts[] = rows.map((row) => ({
      agent: row.agent,
      session: row.session,
      ...(row.set !== undefined ? { set: row.set } : {}),
      bulk,
      store,
      at,
    }));
    const parts = bulkIdParts(bulk);
    if (ending && parts?.of !== "profile")
      return { rule: "bulk-unknown", message: new BulkUnknown(bulk).message };
    try {
      if (ending && parts?.of === "profile") this.preview({ end: parts.set, tombs, at });
      else this.preview({ clear: bulk, tombs, at });
    } catch (error) {
      if (error instanceof SetsRefusal) return { rule: error.rule, message: error.message };
      throw error;
    }
    // the record stands; what the clear would remove must be listed too
    if (!ending && bulkIdParts(bulk)?.of !== "outside" && this.#unreadByFolder(store))
      return {
        rule: "not-read",
        message:
          "a source of this bulk's store is not read now: rosetta cannot list what the clear would remove",
      };
    return undefined;
  }

  /** render → validate → a durable write (temp, fsync, rename, the folder synced), 0600 in a 0700 folder. Writes
   * nothing when the bytes are the file's already, and nothing at all when the render is refused (it throws
   * `SetsRefusal`), the record is held (`RecordHeld`) or it was lost and is not seeded yet (`RecordUnseeded`). A
   * write the disk does not take whole throws, and the file stays as it was. After every render the model takes the
   * record's `generations` and `delete` as its own. It never writes `seed_owed`: the first publish after the seed
   * replaces the start record. */
  publish(): PublishResult {
    if (this.#held !== null) throw new RecordHeld(this.#held.format);
    if (this.#unseeded) throw new RecordUnseeded();
    this.#seed(this.#model);
    // the render writes each store's `withheld` (S15.5 as amended): what is published holds it, and nothing else does
    const record = renderStores(this.#input(this.#model, []));
    this.#model.generations = { ...(record.generations ?? {}) };
    this.#model.deleted = [...(record.delete ?? [])];
    const bytes = textOf(record);
    const moved = this.#moving;
    // a copy (the fourth harm review's F2): the record the next render carries from is never the caller's to edit
    if (bytes === this.#writtenBytes)
      return { changed: false, record: structuredClone(record), moved: null };
    this.#write(bytes);
    this.#written = record;
    this.#writtenBytes = bytes;
    this.#moving = null;
    if (moved !== null)
      this.#logger.info("fieldd.index.enrollment_migrated", "Enrollment record moved to format 2", {
        historyKeptOwed: moved.historyKeptOwed,
      });
    return { changed: true, record: structuredClone(record), moved };
  }

  /** HR-V2 (vfs-3b, 2026-11-28; S15.5 as amended, 2026-11-27) — the START RECORD of a lost record, written at the
   * record's own path by the record's durable write: `{"format": 2, "stores": [], "delete": [], "seed_owed": true,
   * "updated_at": …}`. It names no store and deletes none, so the daemon started on it serves every folder it finds
   * and deletes nothing, and lists its stores for the seed (`seedFromStores`). A fieldd that dies before the first
   * publish after the seed finds it here at its next boot and reads it as a lost record again (`#load`). Works only
   * while `needsSeed()`: it throws, writing nothing, otherwise, and over a held record. Answers whether the file
   * changed. */
  writeStartRecord(): boolean {
    if (this.#held !== null) throw new RecordHeld(this.#held.format);
    if (!this.#unseeded)
      throw new Error("the start record is written only while the record waits for its seed");
    const text = textOf({
      format: INDEX_ENROLLMENT_FORMAT_2,
      stores: [],
      delete: [],
      seed_owed: true,
      updated_at: this.#now().toISOString(),
    } as IndexEnrollmentRecordV2);
    let onDisk: string | null = null;
    try {
      onDisk = readFileSync(this.#opts.path, "utf8");
    } catch {
      // none yet, or unreadable: written below
    }
    // the same start record again (a second boot of a lost record) is left as it stands
    if (onDisk !== null && isStartRecord(onDisk)) return false;
    this.#write(text);
    return true;
  }

  /** HR-V2 (vfs-3b, 2026-11-28; LEAD-DECISIONS-3 §Q5.3 item 3) — the daemon refused the record on disk at its START,
   * with a refusal that is not an unknown kind: the record takes the lost-record road. The file is set aside with its
   * bytes (`<path>.refused-<ms>`), the model starts empty and waits for its seed (`needsSeed()`), and nothing is
   * carried or rolled back from what was refused. What was brought in stays readable in rosetta's stores; the agents
   * then read as not brought in, as after any lost record. Answers whether it was set aside (false while held, or
   * when the file could be neither moved nor copied: it is then held). */
  setAsideRefused(): boolean {
    if (this.#held !== null) return false;
    const loaded = this.#setAside("refused by the index daemon at its start", "refused");
    if (loaded.from === "held") {
      this.#held = { format: loaded.format };
      return false;
    }
    this.#model = this.#empty();
    this.#written = null;
    this.#writtenBytes = null;
    this.#accepted = null;
    this.#moving = null;
    this.#seedNames = null;
    this.#unseeded = true;
    return true;
  }

  /** The bytes of the record last written or read (null before the first publish of a fresh or migrated record, and
   * while the start record stands): what a daemon started now would take. */
  bytes(): string | null {
    return this.#writtenBytes;
  }

  /** rosetta took what is on disk (a reload answered 200, or a daemon started on it): these bytes are what a later
   * refusal rolls back to. */
  accept(): void {
    if (this.#writtenBytes !== null) this.#accepted = this.#writtenBytes;
  }

  /** rosetta refused what is on disk (a reload answered 400, S15.6): the last accepted bytes go back, and the next
   * render carries from them, what their stores withhold included: a record taken while a kind was excused brings
   * that kind's sources back from its own `withheld`, whatever was published since (HR-V2, vfs-3a, 2026-11-27). The
   * model keeps its facts. Answers whether the file changed. */
  rollback(): boolean {
    const accepted = this.#accepted;
    if (accepted === null || accepted === this.#writtenBytes) return false;
    this.#write(accepted);
    this.#written = IndexEnrollmentRecordV2.parse(JSON.parse(accepted));
    this.#writtenBytes = accepted;
    return true;
  }

  // ── inside ──

  /** True when that store of the record last written or read holds a source that takes sessions in by folder and is
   * not read now: one the record withholds, or one of a kind the running daemon refuses or that has no own root in
   * this build (HR-V2, vfs-3a, 2026-11-28). rosetta cannot list every session of such a source. */
  #unreadByFolder(name: string): boolean {
    const store = this.#written?.stores.find((each) => each.name === name);
    if (store === undefined) return false;
    const excused = excusedIn(this.#opts.env());
    return (
      (store.withheld ?? []).some(takesInByFolder) ||
      store.sources.some((source) => takesInByFolder(source) && excused(source.kind))
    );
  }

  /** Applies the kept seed list to a model (this one, or a preview's copy). Monotone: a generation only rises, and a
   * name only joins `deleted`, so applying it again changes nothing it already did. */
  #seed(model: Model): boolean {
    const names = this.#seedNames;
    if (names === null || names.length === 0) return false;
    const env = this.#opts.env();
    const kinds = new Set<string>([...env.ownRoots.keys(), ...model.broughtIn.keys()]);
    for (const mark of this.#opts.marks.live()) {
      const kind = env.kindOf(mark.agent);
      if (kind !== undefined) kinds.add(kind);
    }
    const sets = new Set(model.roots.map((root) => root.set));
    for (const tomb of this.#opts.marks.tombs()) {
      const parts = bulkIdParts(tomb.bulk);
      if (parts?.of === "profile") sets.add(parts.set);
      if (parts?.of === "ran-here" || parts?.of === "outside") kinds.add(parts.kind);
    }
    const bases: { prefix: "sparks" | "profile" | "here" | "out"; key: string | null }[] = [
      { prefix: "sparks", key: null },
      ...[...sets].map((key) => ({ prefix: "profile" as const, key })),
      ...[...kinds].flatMap((key) => [
        { prefix: "here" as const, key },
        { prefix: "out" as const, key },
      ]),
    ];
    let changed = false;
    const deleted = new Set(model.deleted);
    for (const { prefix, key } of bases) {
      let highest = 0;
      for (const name of names) highest = Math.max(highest, generationOfName(name, prefix, key));
      if (highest === 0) continue;
      const base = storeName(prefix, key, 1);
      // generation 1 too (LEAD-DECISIONS-3 §Q3 item 6, 2026-11-28): the render names a bulk's store from its key in
      // `generations`, and without it a lost record whose marks name no spark session would leave the sparks' store
      // rosetta holds unnamed, served retired, and out of every count and clear
      if (model.generations[base] === undefined || model.generations[base] < highest) {
        model.generations[base] = highest;
        changed = true;
      }
      for (let generation = 1; generation < highest; generation += 1) {
        const gone = storeName(prefix, key, generation);
        if (!deleted.has(gone)) {
          deleted.add(gone);
          changed = true;
        }
      }
    }
    model.deleted = [...deleted].sort(compare);
    return changed;
  }

  #input(model: Model, extraTombs: readonly SessionTombFacts[]): SetsInput {
    const env = this.#opts.env();
    const profileRoots: ProfileRoot[] = model.roots.map((root) => ({
      kind: root.kind,
      root: root.root,
      set: root.set,
      ...(root.label !== undefined ? { label: root.label } : {}),
      ...(root.profileId !== undefined ? { profileId: root.profileId } : {}),
    }));
    return {
      ownRoots: env.ownRoots,
      kindOf: env.kindOf,
      homes: env.homes,
      refusedKinds: env.refusedKinds,
      profileRoots,
      broughtIn: new Map(model.broughtIn),
      // a tomb to be written outranks the live mark of its session, as the marks record folds it (S14.1)
      marks: this.#opts.marks
        .live()
        .filter(
          (mark) =>
            !extraTombs.some((held) => held.agent === mark.agent && held.session === mark.session),
        ),
      tombs: [...this.#opts.marks.tombs(), ...extraTombs],
      // the record last written or read: the render carries from its stores' sources and from what they withhold
      previous: this.#written,
      generations: { ...model.generations },
      deleted: [...model.deleted],
      retired: structuredClone(model.retired),
      clearedAt: model.clearedAt,
      updatedAt: model.updatedAt,
    };
  }

  #touch(): void {
    this.#model.updatedAt = this.#now().toISOString();
  }

  #empty(): Model {
    return {
      broughtIn: new Map(),
      roots: [],
      retired: [],
      generations: {},
      deleted: [],
      clearedAt: undefined,
      updatedAt: this.#now().toISOString(),
    };
  }

  /** The model of a format-2 record: the brought-in kinds, each profile store's sign-in roots (retired when a
   * `retired` row of the same root, not a refusal, says so), and the record's own keys. A sign-in root is read from
   * the store's `sources` AND from its `withheld` (S15.5 as amended, 2026-11-27), with its label and profile: a root
   * whose kind is not read now is still the profile's, and History still names and draws its profile by it. */
  #fromRecord(record: IndexEnrollmentRecordV2): Model {
    const model = this.#empty();
    for (const row of record.brought_in ?? [])
      if (!model.broughtIn.has(row.kind)) model.broughtIn.set(row.kind, row.at);
    model.retired = structuredClone(record.retired ?? []);
    for (const store of record.stores) {
      if (store.bulk?.of !== "profile" || store.bulk.set === undefined) continue;
      for (const source of heldSources(store)) {
        if (source.root === undefined) continue;
        const candidate = { kind: source.kind, root: source.root };
        if (model.roots.some((held) => sameRoot(held, candidate))) continue;
        const row = model.retired.find(
          (kept) => kept.refused === undefined && sameRoot(rowRoot(kept), candidate),
        );
        model.roots.push({
          ...candidate,
          set: store.bulk.set,
          ...(source.label !== undefined ? { label: source.label } : {}),
          ...(source.profile_id !== undefined ? { profileId: source.profile_id } : {}),
          ...(row !== undefined ? { retiredAt: row.retired_at } : {}),
        });
      }
    }
    model.generations = { ...(record.generations ?? {}) };
    model.deleted = [...(record.delete ?? [])];
    model.clearedAt = record.cleared_at;
    model.updatedAt = record.updated_at ?? model.updatedAt;
    return model;
  }

  /** S15.5's migration of a format-1 record, in memory. */
  #fromFormat1(record: IndexEnrollmentRecord): Model {
    const model = this.#empty();
    const at = record.updated_at ?? model.updatedAt;
    for (const kind of [...record.enabled_kinds].sort(compare))
      if (!model.broughtIn.has(kind)) model.broughtIn.set(kind, at);
    model.retired = structuredClone(record.retired ?? []);
    model.updatedAt = at;
    const own = this.#opts.env().ownRoots;
    const setOf = (row: { data_root: string; profile_id?: string | undefined }): string => {
      const named =
        row.profile_id !== undefined ? this.#opts.setOfProfile?.(row.profile_id) : undefined;
      if (
        named !== undefined &&
        AgentProfileSetId.safeParse(named).success &&
        named !== NATIVE_PROFILE_SET_ID
      )
        return named;
      return setFromPath(row.data_root) ?? fallbackSet(row.data_root);
    };
    const take = (
      row: {
        kind: string;
        data_root: string;
        label?: string | undefined;
        profile_id?: string | undefined;
      },
      retiredAt: string | undefined,
    ): void => {
      const candidate = { kind: row.kind, root: row.data_root };
      // one spelling per root: the first one, a runtime's before a retired row's
      if (model.roots.some((held) => sameRoot(held, candidate))) return;
      const nests =
        nestsAnOwnRoot(row.data_root, own) ||
        model.roots.some((held) => rootsNest(held.root, row.data_root));
      if (nests) {
        // never dropped: the row stays among `retired`, where the History room can still name it
        if (!model.retired.some((kept) => sameRoot(rowRoot(kept), candidate)))
          model.retired.push(retiredRow({ ...candidate, ...labelsOf(row) }, at, undefined));
        this.#logger.warn(
          "fieldd.index.enrollment_root_not_migrated",
          "A managed root nests with another root; kept among the retired rows, not read",
          {
            kind: row.kind,
            ...(row.profile_id !== undefined ? { profileId: row.profile_id } : {}),
          },
        );
        return;
      }
      model.roots.push({
        ...candidate,
        set: setOf(row),
        ...(row.label !== undefined ? { label: row.label } : {}),
        ...(row.profile_id !== undefined ? { profileId: row.profile_id } : {}),
        ...(retiredAt !== undefined ? { retiredAt } : {}),
      });
    };
    for (const row of record.runtimes) take(row, undefined);
    // a root the person retired (AR-D19: its rows kept) stays readable; one the daemon refused held nothing
    for (const row of record.retired ?? [])
      if (row.refused === undefined) take(row, row.retired_at);
    // a retired row left over beside a root that is read again, respelled, says nothing the root does not: read back,
    // it would mark that root retired
    model.retired = model.retired.filter(
      (row) =>
        row.refused !== undefined ||
        !model.roots.some((root) => root.retiredAt === undefined && sameRoot(root, rowRoot(row))),
    );
    return model;
  }

  #load(): Loaded {
    let text: string;
    try {
      text = readFileSync(this.#opts.path, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return { from: "none" };
      // a folder at the record's path (HR-V2, vfs-3a, 2026-11-27): thrown, it stopped every boot until a person moved
      // it. It is set aside with what it holds, and the record is a lost one, which asks for the seed
      if (code === "EISDIR") return this.#setAside("a folder at the record's path");
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return this.#setAside("invalid json");
    }
    const format =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)["format"]
        : undefined;
    if (
      typeof format === "number" &&
      Number.isInteger(format) &&
      format > INDEX_ENROLLMENT_FORMAT_2
    ) {
      this.#logger.error(
        "fieldd.index.enrollment_held",
        "Enrollment record is from a newer build; held, never written over",
        undefined,
        { format },
      );
      return { from: "held", format };
    }
    if (format === INDEX_ENROLLMENT_FORMAT_2) {
      const record = IndexEnrollmentRecordV2.safeParse(parsed);
      if (!record.success) return this.#setAside(record.error.issues[0]?.message ?? "?");
      // HR-V2 (vfs-3a, 2026-11-27; S15.5 as amended): the start record of a lost record. It was written at this path
      // so the daemon could come up and list its stores, and a fieldd that died before the seed finds it here. Read
      // as a record, it would be published over unseeded: a cleared generation named again, the live one left for
      // rosetta to retire. It is a lost record: nothing to carry from and nothing to roll back to, and it stays where
      // it is, the daemon's input, until the first publish after the seed replaces it. A value that is no boolean
      // never reaches here (the contract refuses it, and the file is set aside above).
      if (record.data.seed_owed === true) {
        // a start record names no store and deletes none. One that does is nothing this build wrote: set aside with
        // its bytes, never written over, and a lost record all the same
        if (record.data.stores.length > 0 || (record.data.delete ?? []).length > 0)
          return this.#setAside("a start record that names a store");
        this.#logger.info(
          "fieldd.index.enrollment_seed_owed",
          "Enrollment record is the start record of a lost record; nothing is published before the seed",
        );
        return { from: "start-record" };
      }
      return { from: "format-2", record: record.data, bytes: text };
    }
    const record = IndexEnrollmentRecordSchema.safeParse(parsed);
    if (!record.success) return this.#setAside(record.error.issues[0]?.message ?? "?");
    this.#model = this.#fromFormat1(record.data);
    const historyKeptOwed = record.data.enabled_kinds.length === 0;
    this.#moving = { historyKeptOwed };
    return { from: "format-1", historyKeptOwed };
  }

  /** An unreadable record (or a folder at its path) is set aside, never handed to the daemon and never silently
   * overwritten; the bytes stay for a person to look at, and the model starts empty, as format 1 did. A rename that
   * fails (HR-V2, vf-fieldd.2, 2026-11-28; the fourth harm review's F4) copies the bytes to the aside name instead,
   * and when that fails too the record is HELD: nothing is ever written over bytes that were not kept. */
  #setAside(issue: string, why: "unreadable" | "refused" = "unreadable"): Loaded {
    const path = this.#opts.path;
    const aside = `${path}.${why}-${this.#now().getTime()}`;
    this.#logger.error(
      "fieldd.index.enrollment_unreadable",
      "Enrollment record is set aside; starting from an empty record",
      undefined,
      { aside, issue },
    );
    try {
      renameSync(path, aside);
      return { from: "set-aside" };
    } catch {
      // a file that would not move is copied; a folder, or a disk that takes neither, holds the record
    }
    try {
      writeFileSync(aside, readFileSync(path), { flag: "wx", mode: 0o600 });
      return { from: "set-aside" };
    } catch (error) {
      this.#logger.error(
        "fieldd.index.enrollment_unmovable",
        "The enrollment record could not be set aside; it is held, never written over",
        error,
      );
      return { from: "held", format: "unmovable" };
    }
  }

  /** temp, every byte, fsync, rename, the folder synced. A write the disk did not take whole (a short write on a
   * nearly full disk), a failed fsync or a failed rename throws, and the temp file goes: the record on disk stays as
   * it was, never replaced by part of a record (HR-V2, vfs-3a mend, 2026-11-27). */
  #write(text: string): void {
    const path = this.#opts.path;
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${process.pid}.tmp`;
    const bytes = Buffer.from(text, "utf8");
    try {
      const fd = openSync(tmp, "w", 0o600);
      try {
        writeAll(fd, bytes);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      durableRenameSync(tmp, path);
    } catch (error) {
      try {
        unlinkSync(tmp);
      } catch {
        // never made, or gone already
      }
      throw error;
    }
    try {
      const dir = openSync(dirname(path), "r");
      try {
        fsyncSync(dir);
      } finally {
        closeSync(dir);
      }
    } catch {
      // a folder that cannot be synced (not every platform allows it) leaves the rename as durable as the OS makes it
    }
  }
}

/** A start record as `writeStartRecord` writes it: format 2, `seed_owed: true`, no store, nothing deleted. */
function isStartRecord(text: string): boolean {
  try {
    const parsed = IndexEnrollmentRecordV2.safeParse(JSON.parse(text));
    return (
      parsed.success &&
      parsed.data.seed_owed === true &&
      parsed.data.stores.length === 0 &&
      (parsed.data.delete ?? []).length === 0
    );
  } catch {
    return false;
  }
}

/** Every byte, or a throw: `write(2)` may take part of what it is given and say so only in its count. */
function writeAll(fd: number, bytes: Buffer): void {
  for (let offset = 0; offset < bytes.length; ) {
    const took = writeSync(fd, bytes, offset, bytes.length - offset);
    if (took <= 0) throw new Error("the disk took none of the enrollment record's remaining bytes");
    offset += took;
  }
}

function labelsOf(row: { label?: string | undefined; profile_id?: string | undefined }): {
  label?: string;
  profileId?: string;
} {
  return {
    ...(row.label !== undefined ? { label: row.label } : {}),
    ...(row.profile_id !== undefined ? { profileId: row.profile_id } : {}),
  };
}

function retiredRow(
  root: { kind: string; root: string; label?: string | undefined; profileId?: string | undefined },
  at: string,
  refused: { detail: string } | undefined,
): IndexRetiredRuntime {
  return {
    kind: root.kind,
    data_root: root.root,
    ...(root.label !== undefined ? { label: root.label } : {}),
    ...(root.profileId !== undefined ? { profile_id: root.profileId } : {}),
    retired_at: at,
    ...(refused !== undefined ? { refused } : {}),
  };
}

/** The name prefix and key of a bulk's store. */
function storeKeyOf(bulk: BulkId): {
  prefix: "sparks" | "profile" | "here" | "out";
  key: string | null;
} {
  const parts = bulkIdParts(bulk);
  if (parts === undefined) throw new BulkUnknown(bulk);
  if (parts.of === "sparks") return { prefix: "sparks", key: null };
  if (parts.of === "profile") return { prefix: "profile", key: parts.set };
  return { prefix: parts.of === "ran-here" ? "here" : "out", key: parts.kind };
}

/** The store of a bulk in a record, by its `bulk` key alone. */
function storeOfBulk(record: IndexEnrollmentRecordV2 | null, bulk: BulkId): string | undefined {
  if (record === null) return undefined;
  for (const store of record.stores) {
    const of = store.bulk;
    if (of === undefined) continue;
    const id =
      of.of === "sparks"
        ? bulkIdOf({ of: "sparks" })
        : of.of === "profile" && of.set !== undefined
          ? bulkIdOf({ of: "profile", set: of.set })
          : (of.of === "ran-here" || of.of === "outside") && of.kind !== undefined
            ? bulkIdOf({ of: of.of, kind: of.kind })
            : undefined;
    if (id === bulk) return store.name;
  }
  return undefined;
}

/** A bulk's clear, on a model (this one, or a preview's copy): the store's name to `delete`, its base's generation
 * the record's plus one, the kind out of `brought_in` for an outside bulk, `cleared_at` set. */
function clearIn(
  model: Model,
  record: IndexEnrollmentRecordV2 | null,
  bulk: BulkId,
  at: string,
): { deleting: string; next: string | null } {
  const deleting = storeOfBulk(record, bulk);
  if (deleting === undefined) throw new BulkUnknown(bulk);
  const { prefix, key } = storeKeyOf(bulk);
  const base = storeName(prefix, key, 1);
  const deleted = new Set([...model.deleted, deleting]);
  let generation = (record?.generations?.[base] ?? 1) + 1;
  while (deleted.has(storeName(prefix, key, generation))) generation += 1;
  model.generations[base] = Math.max(model.generations[base] ?? 1, generation);
  model.deleted = [...deleted].sort(compare);
  model.clearedAt = at;
  let next: string | null = storeName(prefix, key, model.generations[base] ?? generation);
  if (prefix === "out") {
    if (key !== null) model.broughtIn.delete(key);
    next = null;
  } else if (prefix === "profile" && !model.roots.some((root) => root.set === key)) {
    next = null;
  }
  return { deleting, next };
}

/** A profile's end, on a model. `keep`: each root not retired yet is marked retired and gets its `retired` row, and
 * nothing is deleted. `clear`: the set's roots leave the model, kept as `retired` rows, and its store's name goes to
 * `delete` for good. */
function endProfileIn(
  model: Model,
  record: IndexEnrollmentRecordV2 | null,
  set: string,
  mode: "clear" | "keep",
  at: string,
): { deleting: string | null } {
  // a row for each root not retired yet: a root retired earlier keeps its row and its date
  const ending = model.roots.filter((root) => root.set === set && root.retiredAt === undefined);
  model.retired = [
    ...model.retired.filter((row) => !ending.some((root) => sameRoot(rowRoot(row), root))),
    ...ending.map((root) => retiredRow(root, at, undefined)),
  ];
  if (mode === "keep") {
    model.roots = model.roots.map((root) =>
      root.set === set && root.retiredAt === undefined ? { ...root, retiredAt: at } : root,
    );
    return { deleting: null };
  }
  model.roots = model.roots.filter((root) => root.set !== set);
  const deleting = storeOfBulk(record, bulkIdOf({ of: "profile", set }));
  if (deleting === undefined) return { deleting: null };
  model.deleted = [...new Set([...model.deleted, deleting])].sort(compare);
  model.clearedAt = at;
  return { deleting };
}
