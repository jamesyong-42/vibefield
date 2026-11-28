import { createHash } from "node:crypto";
import {
  bulkIdOf,
  bulkIdParts,
  INDEX_ENROLLMENT_FORMAT_1_KEYS,
  INDEX_ENROLLMENT_FORMAT_2,
  INDEX_SETS,
  IndexEnrollmentRecordV2,
  IndexProjectPath,
  type IndexRetiredRuntime,
  type IndexStoreSource,
  type IndexStoreSpec,
  isIndexSessionId,
  kindForCatalogId,
  NATIVE_PROFILE_SET_ID,
  type SessionMarkFacts,
  type SessionTombFacts,
  STORE_NAME_PATTERN,
} from "@vibefield/contracts";
import type { BulkId } from "./history-ports";

// HR-V2 (2026-11-26; S15): THE SETS. A bulk is a set of folders included in an ingestion, and one unit the person keeps
// or clears on its own. This file turns VibeField's own facts (the marks and their tombstones, the Agent Profiles'
// sign-in roots, the bring-in decisions, and the record last published) into the stores of rosetta's enrollment
// record, format 2, and holds the validator that refuses a record which breaks rosetta's rules (S1) or VibeField's
// own invariants (S15.3). rosetta is told sets and nothing else: it knows no spark, no profile, no mark, no consent.
//
// PURE: no file is read, no clock, no environment, no logger. It imports the contracts, `node:crypto` (the hash in
// `storeName`) and the port types, and no other fieldd file: the record's model imports this file, so an import back
// would be a cycle. Nothing here writes a record or tells a daemon: the model publishes what `renderStores` returns.
//
// Two lines of this file can lose something a person did not give or did not clear, and both refuse instead:
//   - a source written with no `include` reads its whole root. So no source is built with a conditional `include`,
//     a source that would take in nothing is left out, and the render ends by validating the record as it would be
//     written (after a JSON round trip, where an `undefined` key is gone);
//   - an id dropped from a list changes what a store selects. So every list starts from the previous record's list of
//     the same store, and an id leaves it only by a line of the marks record (I5, I7). A source whose kind is not
//     read now is not dropped either: it is written, whole, into its store's `withheld`, and comes back from there.
// A list over a bound is a refusal, never a cut, and a render never returns part of a record.

/** What the renderer and the validator answer instead of a record. `rule` is an S1 case name (`roots-nest`,
 * `source-root-own`, …), `bounds`, `shape` (not the record's shape), `homes` (no sparks' homes folder), `own-roots`
 * (no agent's own root is known), `withheld` (a store withholds a source of a kind the daemon reads, or one source
 * twice), or one of S15.3's invariants: `I1`, `I2`, `I3`, `I4`, `I5`, `I6`, `I7`, `I9`. The message names the rule and
 * the store, and never a session id or a path. */
export class SetsRefusal extends Error {
  readonly rule: string;
  constructor(rule: string, detail: string) {
    super(`the sets: ${rule}: ${detail}`);
    this.name = "SetsRefusal";
    this.rule = rule;
  }
}

/** What S1's rules need beside the record. */
export interface SetsEnv {
  /** rosetta's kind → that kind's own root, absolute: the catalog row's layoutRoot on the user's home.
   * A kind absent from the map is not a registered kind. */
  readonly ownRoots: ReadonlyMap<string, string>;
}

/** One sign-in root of an Agent Profile: the folder rosetta's layout applies to, and the set it is filed under. */
export interface ProfileRoot {
  readonly kind: string;
  readonly root: string;
  readonly set: string;
  readonly label?: string | undefined;
  readonly profileId?: string | undefined;
}

/** Everything a render reads. The same facts in any order give the same record. */
export interface SetsInput extends SetsEnv {
  /** the catalog's seams.rosetta.kind, injected */
  readonly kindOf: (agent: string) => string | undefined;
  /** the sparks' homes folder, as spelled and as realpath'd, by the caller */
  readonly homes: readonly string[];
  /** every sign-in root of a kept set, retired ones too */
  readonly profileRoots: readonly ProfileRoot[];
  /** kind → when it was brought in (ISO) */
  readonly broughtIn: ReadonlyMap<string, string>;
  /** MarksPort.live() */
  readonly marks: readonly SessionMarkFacts[];
  /** MarksPort.tombs() */
  readonly tombs: readonly SessionTombFacts[];
  /** the record last published */
  readonly previous: IndexEnrollmentRecordV2 | null;
  /** base name (`storeName(prefix, key, 1)`) → generation */
  readonly generations: Readonly<Record<string, number>>;
  /** every name ever deleted; it only grows (S15.4) */
  readonly deleted: readonly string[];
  readonly retired: readonly IndexRetiredRuntime[];
  readonly clearedAt?: string | undefined;
  readonly updatedAt: string;
  /** HR-V2 (vfs-3a, 2026-11-27; S15.3 and S15.5 as amended): rosetta kinds the running daemon refused as an unknown
   * agent kind (rosetta's refusal line ends `unknown agent kind`; the kind is read from where it points). No source
   * of such a kind is written among a store's `sources`, nor of a kind with no own root in `ownRoots`; the store
   * stays, and holds each such source whole in its `withheld`, which rosetta ignores. I5 and I7 are held over
   * `sources` and `withheld` together. They come back when the kind is known again. Nothing is purged: rosetta keeps
   * what a store holds when a source leaves it (S3 step 3). Absent: none. */
  readonly refusedKinds?: ReadonlySet<string> | undefined;
}

/** A kind whose sources are not written: refused by the running daemon, or with no own root this build knows
 * (HR-V2, vfs-3a, 2026-11-27). */
export const excusedIn =
  (input: Pick<SetsInput, "ownRoots" | "refusedKinds">) =>
  (kind: string): boolean =>
    input.refusedKinds?.has(kind) === true || !input.ownRoots.has(kind);

const refuse = (rule: string, detail: string): SetsRefusal => new SetsRefusal(rule, detail);
/** HR-V2 (vfs-3a, 2026-11-27): an empty map of own roots is refused, as an empty homes is. It would read as
 * every kind excused: every source of every store left out, and every source only the previous record held (the
 * sparks' source over a cleared profile's root among them) lost for good when the map is back. Such a map is a build
 * or wiring fault (an env read before the catalog or the home folder), never a person's state. */
const OWN_ROOTS = "own-roots";
const OWN_ROOTS_DETAIL = "no agent's own root is known: every source would be left out";
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** without doubles, in code-unit order: one input, one output */
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort(compare);

// ── paths, read as rosetta reads them: lexically, never from the disk ──

/** rosetta's own normal form of a folder (`normalize_root`): separators made one kind, `.` and doubled slashes
 * dropped, `..` resolved against what stands before it. No case is folded and no link is read. */
function lexical(path: string): string {
  const portable = path.replaceAll("\\", "/");
  const absolute = portable.startsWith("/");
  const parts: string[] = [];
  for (const part of portable.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else if (!absolute) parts.push(part);
  }
  return absolute ? `/${parts.join("/")}` : parts.join("/");
}

/** Whether `path` is `folder` or lies inside it, on component boundaries: `/x/sparks-old` is not under `/x/sparks`. */
function under(path: string, folder: string): boolean {
  const inner = lexical(path);
  const outer = lexical(folder);
  if (inner === outer) return true;
  return inner.startsWith(outer) && (outer.endsWith("/") || inner.charAt(outer.length) === "/");
}

/** One folder is the other, or lies inside it. */
const nests = (a: string, b: string): boolean => under(a, b) || under(b, a);

/** The record's model (vfs-3a, 2026-11-27) holds one spelling per sign-in root and refuses a root that nests with
 * another by the same rule the validator holds: a folder's lexical form, and whether two folders nest. */
export const folderKey = (path: string): string => lexical(path);
export const rootsNest = (a: string, b: string): boolean => nests(a, b);

/** An absolute folder by the contracts' own grammar (POSIX, a drive or UNC; never a `~` form). */
const isAbsolute = (path: string): boolean => IndexProjectPath.safeParse(path).success;

// ── S15.1: a store's name ──

const NAME_MAX = 63;
/** Room kept for `-g<n>` up to five digits, so a name is its base name with the generation appended for every
 * generation a bulk can reach in practice; past it the key is fitted again and the name stays in the grammar. */
const GENERATION_ROOM = 7;
const KEY_PLAIN = /^[a-z0-9-]+$/;

function assertGeneration(generation: number): void {
  if (!Number.isSafeInteger(generation) || generation < 1)
    throw refuse("store-name-grammar", "a store's generation is a whole number from 1");
}
const GENERATION_TAIL = /(?:^|-)g[0-9]+$/;
const HASH_TAIL = /(?:^|-)[0-9a-f]{8}$/;

/** The name rosetta is told for a bulk's store (S15.1): `sparks`, `profile-<set>`, `here-<kind>`, `out-<kind>`; a
 * generation above 1 appends `-g<n>`. A key that is over-long or holds a character the grammar refuses is altered to
 * fit and gets `-<8 hex of the sha256 of the key as given>`. So that two different (prefix, key, generation) never
 * give one name, a key that itself ends like a generation (`-g<digits>`) or like that hash (`-<8 hex>`) is treated
 * as altered too: the set `work-g2` and the second generation of the set `work` differ. Among altered keys the
 * difference rests on the hash, and a record that would hold one name twice is refused (S1). Every result matches
 * `STORE_NAME_PATTERN` and none begins `_`. A name is composed here and never parsed: a bulk and its store are joined
 * by the store's `bulk` key alone. */
export function storeName(
  prefix: "sparks" | "profile" | "here" | "out",
  key: string | null,
  generation: number,
): string {
  assertGeneration(generation);
  const tail = generation > 1 ? `-g${generation}` : "";
  if (prefix === "sparks") {
    if (key !== null) throw refuse("store-name-grammar", "the sparks' store is named by no key");
    return `sparks${tail}`;
  }
  if (key === null) throw refuse("store-name-grammar", `a ${prefix} store is named by its key`);
  const head = `${prefix}-`;
  const room = NAME_MAX - head.length - Math.max(tail.length, GENERATION_ROOM);
  const plain =
    key.length >= 1 &&
    key.length <= room &&
    KEY_PLAIN.test(key) &&
    !GENERATION_TAIL.test(key) &&
    !HASH_TAIL.test(key);
  if (plain) return `${head}${key}${tail}`;
  const hash = createHash("sha256").update(key, "utf8").digest("hex").slice(0, 8);
  const fitted = key
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .slice(0, room - 9)
    .replace(/^-+|-+$/g, "");
  return `${head}${fitted === "" ? "" : `${fitted}-`}${hash}${tail}`;
}

type NamePrefix = "sparks" | "profile" | "here" | "out";

/** The generation at which `storeName(prefix, key, n)` is `name`, or 0 when no generation gives it. The candidate is
 * read off the name's tail and then composed and compared, so nothing is believed that `storeName` does not give
 * back. Below generation 100,000 a name is its first generation's with `-g<n>` appended (`GENERATION_ROOM`); a
 * generation past that is not found here, which the caller's own step past `delete` covers. */
function generationIn(name: string, prefix: NamePrefix, key: string | null): number {
  const first = storeName(prefix, key, 1);
  if (name === first) return 1;
  if (!name.startsWith(`${first}-g`)) return 0;
  const digits = name.slice(first.length + 2);
  if (!/^[1-9][0-9]*$/.test(digits)) return 0;
  const generation = Number(digits);
  return Number.isSafeInteger(generation) && storeName(prefix, key, generation) === name
    ? generation
    : 0;
}

/** `generationIn` for the record's model, which seeds a lost record from rosetta's own list of stores (vfs-3a,
 * 2026-11-27; I3's reach). */
export const generationOfName = (name: string, prefix: NamePrefix, key: string | null): number =>
  generationIn(name, prefix, key);

/** The name prefix and key of a bulk's own store, or undefined for an id that is not a bulk and for an outside bulk:
 * an outside clear writes no tomb (S15.7 step 4), so a tomb of one vouches for no name. */
function ownStoreOf(bulk: string): { prefix: NamePrefix; key: string | null } | undefined {
  const parts = bulkIdParts(bulk);
  if (parts === undefined || parts.of === "outside") return undefined;
  if (parts.of === "sparks") return { prefix: "sparks", key: null };
  if (parts.of === "profile") return { prefix: "profile", key: parts.set };
  return { prefix: "here", key: parts.kind };
}

/** I3, I8 (2026-11-27): the names standing tombs hold. A tomb names the store its clear deletes, and the marks file
 * outlives the record: when the record is set aside or absent, the tombs alone keep a cleared store's name from being
 * named again. A tomb holds a name only when that name is its own bulk's store at some generation, and only when the
 * previous record does not list it (a store the record still lists is a clear that did not finish, I8's to finish).
 * Their reach (2026-11-27): a tomb stops standing once its session runs here again (S14.1),
 * so a clear whose every tomb was lifted is held by nothing here. With the record and its generations lost too, no
 * input names that clear's generation, and the caller seeds `generations` and `deleted` from rosetta's own list of
 * stores before it renders. */
function namesHeldByTombs(
  tombs: readonly SessionTombFacts[],
  listed: ReadonlySet<string>,
): Set<string> {
  const held = new Set<string>();
  for (const tomb of tombs) {
    if (held.has(tomb.store) || listed.has(tomb.store)) continue;
    if (!STORE_NAME_PATTERN.test(tomb.store)) continue;
    const own = ownStoreOf(tomb.bulk);
    if (own !== undefined && generationIn(tomb.store, own.prefix, own.key) > 0)
      held.add(tomb.store);
  }
  return held;
}

// ── S15.2: where a session belongs ──

/** A mark is the sparks' when it has a `spark` or its `cwd` is under one of the homes: a crew run started in a
 * spark's own folder is the sparks' too. */
function isSparks(
  facts: Pick<SessionMarkFacts, "cwd" | "spark">,
  homes: readonly string[],
): boolean {
  if (facts.spark !== undefined) return true;
  const cwd = facts.cwd;
  return cwd !== undefined && homes.some((home) => under(cwd, home));
}

/** The bulk a session belongs to (S15.2), the one rule and its only copy: the renderer places every mark through
 * it, and the clears and the live runs ask it the same question. `sparks`; else `ran:<kind>` for This Mac's set;
 * else `profile:<set>`; else `undefined`: an agent with no kind is in no set at all, and a mark whose set was not
 * filed and that is not the sparks' is in no bulk (its profile's store reads that root whole). `kindOf` defaults to
 * the catalog's reader. With no homes folder it refuses (`homes`), as the renderer and the validator do (HR-V2, vfs-3a,
 * 2026-11-27): without it a crew run in a spark's folder would read as This Mac's, a This Mac clear would tombstone
 * a spark's session, and the Sparks clear would not see that run live. */
export function placeOf(
  facts: Pick<SessionMarkFacts, "agent" | "cwd" | "set" | "spark">,
  homes: readonly string[],
  kindOf: (agent: string) => string | undefined = kindForCatalogId,
): BulkId | undefined {
  if (homes.length === 0)
    throw refuse("homes", "no sparks' homes folder: nothing separates the sparks from the rest");
  const kind = kindOf(facts.agent);
  if (kind === undefined) return undefined;
  if (isSparks(facts, homes)) return "sparks";
  if (facts.set === undefined) return undefined;
  if (facts.set === NATIVE_PROFILE_SET_ID) return bulkIdOf({ of: "ran-here", kind });
  return bulkIdOf({ of: "profile", set: facts.set });
}

// ── the record, read loosely ──

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type KnownBulk =
  | { readonly of: "sparks"; readonly id: BulkId }
  | { readonly of: "profile"; readonly id: BulkId; readonly set: string }
  | { readonly of: "ran-here" | "outside"; readonly id: BulkId; readonly kind: string };

/** A store's bulk, read from its own `bulk` key and never from its name; undefined for a word this build does not
 * know, or one that lacks what its kind of bulk carries. */
function bulkOf(store: Pick<IndexStoreSpec, "bulk">): KnownBulk | undefined {
  const bulk = store.bulk;
  if (bulk === undefined) return undefined;
  if (bulk.of === "sparks") return { of: "sparks", id: "sparks" };
  if (bulk.of === "profile")
    return typeof bulk.set === "string"
      ? { of: "profile", id: bulkIdOf({ of: "profile", set: bulk.set }), set: bulk.set }
      : undefined;
  if (bulk.of === "ran-here" || bulk.of === "outside")
    return typeof bulk.kind === "string"
      ? { of: bulk.of, id: bulkIdOf({ of: bulk.of, kind: bulk.kind }), kind: bulk.kind }
      : undefined;
  return undefined;
}

/** One source's place in its store: its kind and its root as spelled (none: the kind's own root). */
const sourceKey = (kind: string, root: string | undefined): string =>
  JSON.stringify([kind, root ?? null]);

/** HR-V2 (vfs-3a, 2026-11-27; S15.5 as amended): every source a store HOLDS: the ones written in `sources`, and after
 * them the ones `withheld` keeps because their kind is not read now. A source in both stands as `sources` has it.
 * The renderer carries its lists from these, and the record's model reads a profile's sign-in roots from them, so a
 * source that is withheld is as much the store's as one that is written. */
export function heldSources(
  store: Pick<IndexStoreSpec, "sources" | "withheld">,
): readonly IndexStoreSource[] {
  const withheld = store.withheld ?? [];
  if (withheld.length === 0) return store.sources;
  const written = new Set(store.sources.map((source) => sourceKey(source.kind, source.root)));
  return [
    ...store.sources,
    ...withheld.filter((source) => !written.has(sourceKey(source.kind, source.root))),
  ];
}

/** A source that reads its whole root (S1 rule 4): `include` absent, or `null`. */
const readsWhole = (source: Pick<IndexStoreSource, "include">): boolean =>
  source.include === undefined || source.include === null;

const bySource = (
  a: { readonly kind: string; readonly root?: string | undefined },
  b: { readonly kind: string; readonly root?: string | undefined },
): number => {
  const kinds = compare(a.kind, b.kind);
  if (kinds !== 0) return kinds;
  if (a.root === undefined) return b.root === undefined ? 0 : -1;
  return b.root === undefined ? 1 : compare(a.root, b.root);
};

// ── the facts, folded by kind ──

interface Facts {
  /** the sparks' live marks, each with rosetta's kind */
  readonly sparks: readonly {
    readonly kind: string;
    readonly session: string;
    readonly set: string | undefined;
  }[];
  /** `ranHere(kind)`: the live marks of This Mac's set that are not the sparks' */
  readonly ranHere: ReadonlyMap<string, ReadonlySet<string>>;
  /** every live mark of a kind, whatever its place */
  readonly live: ReadonlyMap<string, ReadonlySet<string>>;
  /** `T(kind)`: every standing tombstone of a kind, whatever its set, whenever it was written */
  readonly tombs: ReadonlyMap<string, ReadonlySet<string>>;
  /** the standing tombstones the Sparks bulk's own clear wrote, by kind */
  readonly sparksTombs: ReadonlyMap<string, ReadonlySet<string>>;
  /** the standing tombstones by the store their clear deletes, then by kind */
  readonly tombsOfStore: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
}

const NONE: ReadonlySet<string> = new Set();

function put(map: Map<string, Set<string>>, key: string, value: string): void {
  const held = map.get(key);
  if (held === undefined) map.set(key, new Set([value]));
  else held.add(value);
}

function foldFacts(
  input: Pick<SetsInput, "kindOf" | "homes" | "marks" | "tombs">,
  sparksBulk: BulkId,
): Facts {
  const sparks: { kind: string; session: string; set: string | undefined }[] = [];
  const ranHere = new Map<string, Set<string>>();
  const live = new Map<string, Set<string>>();
  for (const mark of input.marks) {
    const kind = input.kindOf(mark.agent);
    if (kind === undefined) continue;
    put(live, kind, mark.session);
    const place = placeOf(mark, input.homes, input.kindOf);
    if (place === sparksBulk) sparks.push({ kind, session: mark.session, set: mark.set });
    else if (place === bulkIdOf({ of: "ran-here", kind })) put(ranHere, kind, mark.session);
  }
  const tombs = new Map<string, Set<string>>();
  const sparksTombs = new Map<string, Set<string>>();
  const tombsOfStore = new Map<string, Map<string, Set<string>>>();
  for (const tomb of input.tombs) {
    const kind = input.kindOf(tomb.agent);
    if (kind === undefined) continue;
    put(tombs, kind, tomb.session);
    if (tomb.bulk === sparksBulk) put(sparksTombs, kind, tomb.session);
    let ofStore = tombsOfStore.get(tomb.store);
    if (ofStore === undefined) {
      ofStore = new Map();
      tombsOfStore.set(tomb.store, ofStore);
    }
    put(ofStore, kind, tomb.session);
  }
  return { sparks, ranHere, live, tombs, sparksTombs, tombsOfStore };
}

const SPARKS_BULK: BulkId = bulkIdOf({ of: "sparks" });

// ── S15.2, S15.5: the render ──

interface SparksSource {
  readonly kind: string;
  readonly root: string | undefined;
  readonly set: string | undefined;
  readonly sessions: Set<string>;
  readonly excluded: Set<string>;
}

/** The sign-in roots, one row per (kind, root), by kind then root. One root filed twice in two ways is refused: the
 * first profile's store would take every session of it and the other would read empty. */
function signInRoots(roots: readonly ProfileRoot[]): ProfileRoot[] {
  const byKey = new Map<string, ProfileRoot>();
  for (const root of roots) {
    const key = sourceKey(root.kind, root.root);
    const twin = byKey.get(key);
    if (twin === undefined) byKey.set(key, root);
    else if (
      twin.set !== root.set ||
      twin.label !== root.label ||
      twin.profileId !== root.profileId
    )
      throw refuse(
        "source-root-shared",
        `one sign-in root of kind "${root.kind}" is filed twice, under "${twin.set}" and under "${root.set}"`,
      );
  }
  return [...byKey.values()].sort(bySource);
}

/** The stores of rosetta's enrollment record, format 2, from VibeField's own facts (S15.1, S15.2, S15.5), in
 * precedence order: `sparks`, every `profile-*`, every `here-*`, every `out-*`. It throws `SetsRefusal` rather than
 * return what `validateStores` refuses, and what it returns is the record as it would be written. A render over its
 * own output (as `previous`) gives it again. Every source is worked out as if every kind were read; the ones of a
 * kind that is not (S15.3 as amended) are then written into their store's `withheld` in place of its `sources`, and
 * the previous record's `withheld` is carried from as its `sources` are (S15.5 as amended, 2026-11-27). */
export function renderStores(input: SetsInput): IndexEnrollmentRecordV2 {
  if (input.homes.length === 0)
    throw refuse("homes", "no sparks' homes folder: nothing separates the sparks from the rest");
  if (input.ownRoots.size === 0) throw refuse(OWN_ROOTS, OWN_ROOTS_DETAIL);
  const homes = sorted(input.homes);
  const facts = foldFacts(input, SPARKS_BULK);
  const roots = signInRoots(input.profileRoots);
  // the previous record's stores, each with what it withheld put back among its sources: a list is carried from a
  // withheld source as from a written one
  const previous = new Map(
    (input.previous?.stores ?? []).map((store): [string, IndexStoreSpec] => [
      store.name,
      { ...store, sources: [...heldSources(store)] },
    ]),
  );
  // Every name ever deleted: the model's, the previous record's, and the names standing tombs hold (I3). Writing a
  // held name into `delete` again is idempotent (S1 rule 10), and where the record was lost while that clear was
  // unfinished it finishes the clear the person began.
  const deleted = new Set([
    ...input.deleted,
    ...(input.previous?.delete ?? []),
    ...namesHeldByTombs(input.tombs, new Set(previous.keys())),
  ]);
  const declared = (base: string): number =>
    Object.hasOwn(input.generations, base) ? (input.generations[base] ?? 1) : 1;
  /** I3: the generation a bulk's store is named at. The model's own, unless a deleted name of that bulk stands at or
   * past it: then the one after the highest such name (a generation is bumped only by a clear, so every one below a
   * deleted one was deleted too), and never a name in `delete` whatever is found. So a record whose generations
   * were lost, or are behind its `delete`, names its stores as before and refuses nothing. A generation that no input
   * names (no record, no generations, no `deleted` and no tomb of its clear standing) is not known here: the caller
   * seeds it (see `namesHeldByTombs`). */
  const chosen = new Map<string, number>();
  const generationOf = (prefix: NamePrefix, key: string | null): number => {
    const base = storeName(prefix, key, 1);
    const known = chosen.get(base);
    if (known !== undefined) return known;
    let generation = declared(base);
    assertGeneration(generation);
    for (const name of deleted) {
      const gone = generationIn(name, prefix, key);
      if (gone >= generation) generation = gone + 1;
    }
    while (deleted.has(storeName(prefix, key, generation))) generation += 1;
    chosen.set(base, generation);
    return generation;
  };
  const nameOf = (prefix: NamePrefix, key: string | null): string =>
    storeName(prefix, key, generationOf(prefix, key));
  /** The generations the record says: the model's, and each one a store this render writes was stepped to. */
  const generations = new Map(Object.entries(input.generations));
  /** The name of a store this render writes. */
  const claim = (prefix: NamePrefix, key: string | null): string => {
    const generation = generationOf(prefix, key);
    const base = storeName(prefix, key, 1);
    if (generation !== declared(base)) generations.set(base, generation);
    return storeName(prefix, key, generation);
  };
  const named = (prefix: NamePrefix, key: string | null): boolean =>
    Object.hasOwn(input.generations, storeName(prefix, key, 1));
  /** A carried list (I5): the previous record's list of the same store and source, less what the marks took out. */
  const carried = (
    list: readonly string[] | undefined,
    left: ReadonlySet<string> | undefined,
  ): string[] => (list ?? []).filter((id) => left?.has(id) !== true);
  const sourceOf = (store: IndexStoreSpec | undefined, kind: string, root: string | undefined) =>
    store?.sources.find((source) => source.kind === kind && source.root === root);
  /** The previous record's stores that stand: a name that left through `delete` is not one (it is never reused). */
  const standing = [...previous.values()].filter((store) => !deleted.has(store.name));

  /** a kind whose sources are not written (S15.3 as amended, 2026-11-27): its stores stay, with none of its sources */
  const excused = excusedIn(input);
  /** A store as it is written (S15.5 as amended, 2026-11-27): of the sources it would hold were every kind read,
   * the ones of an excused kind go to `withheld`, whole, and the rest to `sources`. Whatever such a source came from:
   * the previous record's `sources` or `withheld`, a root or a decision the model took while the kind was excused, a
   * mark. No key when nothing is withheld. */
  const filed = (
    name: string,
    bulk: NonNullable<IndexStoreSpec["bulk"]>,
    all: readonly IndexStoreSource[],
  ): IndexStoreSpec => {
    const withheld = all.filter((source) => excused(source.kind));
    return {
      name,
      bulk,
      sources: all.filter((source) => !excused(source.kind)),
      ...(withheld.length > 0 ? { withheld } : {}),
    };
  };

  // This Mac, ran in VibeField: one store per agent, by session (S15.2). It exists once it has a session, and
  // while the previous record or the generations name it. A kind whose sources are not written starts no store.
  const hereKinds = new Set<string>();
  for (const [kind, sessions] of facts.ranHere)
    if (sessions.size > 0 && !excused(kind)) hereKinds.add(kind);
  for (const kind of input.ownRoots.keys()) if (named("here", kind)) hereKinds.add(kind);
  for (const store of standing) {
    const bulk = bulkOf(store);
    if (bulk?.of === "ran-here" && store.name === nameOf("here", bulk.kind))
      hereKinds.add(bulk.kind);
  }
  const here: IndexStoreSpec[] = [];
  for (const kind of hereKinds) {
    const name = claim("here", kind);
    const before = sourceOf(previous.get(name), kind, undefined);
    const sessions = sorted([
      ...(facts.ranHere.get(kind) ?? NONE),
      ...carried(before?.include?.sessions, facts.tombs.get(kind)),
    ]);
    here.push(
      filed(
        name,
        { of: "ran-here", kind },
        // with no session left the store stays, and takes in nothing: never a source with an empty include
        sessions.length === 0
          ? []
          : [{ kind, include: { sessions }, exclude: { projects: homes } }],
      ),
    );
  }

  // This Mac, from outside VibeField: exactly the kinds brought in, their whole root less what ran here and what
  // was cleared. A kind whose sources are not written keeps its store (I2), with no source but the one it withholds.
  const out: IndexStoreSpec[] = [];
  for (const kind of input.broughtIn.keys()) {
    const name = claim("out", kind);
    const before = sourceOf(previous.get(name), kind, undefined);
    out.push(
      filed(name, { of: "outside", kind }, [
        {
          kind,
          exclude: {
            sessions: sorted([
              ...(facts.ranHere.get(kind) ?? NONE),
              ...(facts.tombs.get(kind) ?? NONE),
              ...carried(before?.exclude?.sessions, facts.live.get(kind)),
            ]),
            projects: homes,
          },
        },
      ]),
    );
  }

  // One per Agent Profile: each sign-in root whole, less the sparks' homes and what was cleared. A store the
  // previous record held and whose set has no root left stays, with no source (I9).
  const sets = new Set(roots.map((root) => root.set));
  for (const store of standing) {
    const bulk = bulkOf(store);
    if (bulk?.of === "profile" && store.name === nameOf("profile", bulk.set)) sets.add(bulk.set);
  }
  const profiles: IndexStoreSpec[] = [];
  for (const set of sets) {
    const name = claim("profile", set);
    const before = previous.get(name);
    profiles.push(
      filed(
        name,
        { of: "profile", set },
        roots
          .filter((root) => root.set === set)
          .map((root) => ({
            kind: root.kind,
            root: root.root,
            ...(root.label !== undefined ? { label: root.label } : {}),
            ...(root.profileId !== undefined ? { profile_id: root.profileId } : {}),
            set,
            exclude: {
              projects: homes,
              sessions: sorted([
                ...(facts.tombs.get(root.kind) ?? NONE),
                ...carried(
                  sourceOf(before, root.kind, root.root)?.exclude?.sessions,
                  facts.live.get(root.kind),
                ),
              ]),
            },
          })),
      ),
    );
  }

  // The sparks': the homes folder in every root a spark could have worked in, and each of the sparks' sessions by
  // name. Every source of the previous record's store of the same name is kept, a root that is gone included (I7).
  const sparksName = nameOf("sparks", null);
  const sparksBefore = previous.get(sparksName);
  const stores: IndexStoreSpec[] = [];
  if (
    facts.sparks.some((mark) => !excused(mark.kind)) ||
    (sparksBefore !== undefined && !deleted.has(sparksName)) ||
    named("sparks", null)
  ) {
    claim("sparks", null);
    const sources = new Map<string, SparksSource>();
    const source = (kind: string, root: string | undefined, set: string | undefined) => {
      const key = sourceKey(kind, root);
      let held = sources.get(key);
      if (held === undefined) {
        held = { kind, root, set, sessions: new Set(), excluded: new Set() };
        sources.set(key, held);
      }
      return held;
    };
    for (const root of roots) source(root.kind, root.root, root.set);
    const own = new Set(facts.sparks.map((mark) => mark.kind));
    for (const kind of hereKinds) own.add(kind);
    for (const kind of input.broughtIn.keys()) own.add(kind);
    for (const kind of own) source(kind, undefined, undefined);
    const cleared = facts.tombsOfStore.get(sparksName);
    for (const before of sparksBefore?.sources ?? []) {
      const held = source(
        before.kind,
        before.root,
        typeof before.set === "string" ? before.set : undefined,
      );
      // an id leaves the sparks' store only by a tombstone of that very store
      for (const id of carried(before.include?.sessions, cleared?.get(before.kind)))
        held.sessions.add(id);
      for (const id of carried(before.exclude?.sessions, facts.live.get(before.kind)))
        held.excluded.add(id);
    }
    for (const mark of facts.sparks) {
      if (mark.set === NATIVE_PROFILE_SET_ID) {
        source(mark.kind, undefined, undefined).sessions.add(mark.session);
        continue;
      }
      // a profile's: each root of that kind in its set, or in every set when its set was not filed. Naming an id in a
      // root that does not hold it is harmless: rosetta answers it absent.
      for (const root of roots)
        if (root.kind === mark.kind && (mark.set === undefined || root.set === mark.set))
          source(root.kind, root.root, root.set).sessions.add(mark.session);
    }
    for (const held of sources.values())
      for (const id of facts.sparksTombs.get(held.kind) ?? NONE) held.excluded.add(id);
    stores.push(
      filed(
        sparksName,
        { of: "sparks" },
        [...sources.values()].sort(bySource).map((held) => ({
          kind: held.kind,
          ...(held.root !== undefined ? { root: held.root } : {}),
          ...(held.set !== undefined ? { set: held.set } : {}),
          // always both lists, always the homes: a sparks' source is never written without its include
          include: { projects: homes, sessions: sorted(held.sessions) },
          exclude: { sessions: sorted(held.excluded) },
        })),
      ),
    );
  }
  const byName = (a: IndexStoreSpec, b: IndexStoreSpec): number => compare(a.name, b.name);
  stores.push(...profiles.sort(byName), ...here.sort(byName), ...out.sort(byName));

  const record = {
    format: INDEX_ENROLLMENT_FORMAT_2,
    stores,
    delete: sorted(deleted),
    brought_in: [...input.broughtIn]
      .sort(([a], [b]) => compare(a, b))
      .map(([kind, at]) => ({ kind, at })),
    retired: [...input.retired].sort(
      (a, b) =>
        compare(a.kind, b.kind) ||
        compare(a.data_root, b.data_root) ||
        compare(a.retired_at, b.retired_at) ||
        compare(JSON.stringify(a), JSON.stringify(b)),
    ),
    generations: Object.fromEntries([...generations].sort(([a], [b]) => compare(a, b))),
    ...(input.clearedAt !== undefined ? { cleared_at: input.clearedAt } : {}),
    updated_at: input.updatedAt,
  };
  // The record AS IT WOULD BE WRITTEN: a key that was `undefined` is gone here, and what is validated is what is
  // returned.
  const written = JSON.parse(JSON.stringify(record)) as IndexEnrollmentRecordV2;
  validateStores(written, input);
  return written;
}

// ── S1: what rosetta would refuse ──

/** S1's rules alone: what rosetta would refuse, answered under S1's own case name (`bounds` for a list over
 * `INDEX_SETS`' limits, `shape` for what is not the record's shape at all), or undefined for a record it reads. The
 * checks run in rosetta's order, so a record meets its own case first: the format, format 1's keys, the store
 * names (reserved before grammar), a name twice, `delete`, then each source in order (its kind, its root's form,
 * the kind's own root, a shared root, nesting roots) with its filters. Roots are compared as spelled, lexically,
 * on components; a source with no root stands at its kind's own root; two roots that nest are refused whatever
 * their kinds. A root that does not exist is NOT a refusal (S1 rule 8), and no disk is read. */
export function refusalOf(record: unknown, env: SetsEnv): SetsRefusal | undefined {
  if (!isObject(record) || record["format"] !== INDEX_ENROLLMENT_FORMAT_2)
    return refuse("format-unknown", "the record's format is not 2");
  for (const key of INDEX_ENROLLMENT_FORMAT_1_KEYS)
    if (key in record) return refuse("format1-keys", `${key} is format 1's`);
  const stores = record["stores"];
  if (!Array.isArray(stores)) return refuse("shape", "stores is not a list");
  const names: string[] = [];
  for (const [index, store] of stores.entries()) {
    if (!isObject(store) || typeof store["name"] !== "string" || !Array.isArray(store["sources"]))
      return refuse("shape", `store #${index + 1} is not a name and its sources`);
    names.push(store["name"]);
  }
  for (const [index, name] of names.entries()) {
    if (name.startsWith("_"))
      return refuse(
        "store-name-reserved",
        `store #${index + 1}: a name beginning "_" is rosetta's`,
      );
    if (!STORE_NAME_PATTERN.test(name))
      return refuse("store-name-grammar", `store #${index + 1} is not named in the grammar`);
  }
  for (const [index, name] of names.entries())
    if (names.indexOf(name) < index)
      return refuse("store-name-duplicate", `store "${name}" is named twice`);
  // A list that is there must be a list: rosetta reads an absent one as empty and refuses `null` (2026-11-26).
  const gone = record["delete"] === undefined ? [] : record["delete"];
  if (!Array.isArray(gone)) return refuse("shape", "delete is not a list");
  for (const [index, name] of gone.entries())
    if (typeof name !== "string" || !STORE_NAME_PATTERN.test(name))
      return refuse("delete-name-grammar", `delete #${index + 1} is not named in the grammar`);
  for (const name of names)
    if (gone.includes(name))
      return refuse("store-in-delete", `store "${name}" is both kept and deleted`);

  /** every source read so far, in every store: its kind, its root as spelled, and the folder it walks */
  const earlier: { kind: string; root: string | undefined; walk: string }[] = [];
  for (const [at, store] of (stores as Json[]).entries()) {
    const first = earlier.length;
    for (const [index, source] of (store["sources"] as unknown[]).entries()) {
      const where = `store "${names[at]}" source #${index + 1}`;
      if (!isObject(source) || typeof source["kind"] !== "string")
        return refuse("shape", `${where} names no kind`);
      const label = source["label"];
      if (label !== undefined && label !== null && typeof label !== "string")
        return refuse("shape", `${where}: its label is not a text`);
      const kind = source["kind"];
      const own = env.ownRoots.get(kind);
      if (own === undefined)
        return refuse("source-kind-unknown", `${where}: "${kind}" is not a registered kind`);
      const spelled = source["root"] ?? undefined;
      if (spelled !== undefined && (typeof spelled !== "string" || !isAbsolute(spelled)))
        return refuse("source-root-relative", `${where}: its root is not an absolute folder`);
      const root = spelled as string | undefined;
      if (root !== undefined && nests(root, own))
        return refuse(
          "source-root-own",
          `${where}: its root is the kind's own root or nests with it; leave root out`,
        );
      const walk = root ?? own;
      const same = (other: { kind: string; root: string | undefined }): boolean =>
        other.kind === kind && other.root === root;
      if (earlier.slice(first).some(same))
        return refuse("source-root-shared", `${where} shares its kind and root with another`);
      if (earlier.some((other) => !same(other) && nests(walk, other.walk)))
        return refuse("roots-nest", `${where}: its root nests with another source's root`);
      earlier.push({ kind, root, walk });
      for (const clause of ["include", "exclude"] as const) {
        const filter = source[clause];
        if (filter === undefined || (filter === null && clause === "include")) continue;
        if (!isObject(filter)) return refuse("shape", `${where}: ${clause} is not a filter`);
        const projects = filter["projects"] === undefined ? [] : filter["projects"];
        if (!Array.isArray(projects))
          return refuse("shape", `${where}: ${clause}.projects is not a list`);
        if (projects.length > INDEX_SETS.PROJECTS_MAX)
          return refuse(
            "bounds",
            `${where}: ${clause}.projects holds ${projects.length}, over ${INDEX_SETS.PROJECTS_MAX}`,
          );
        for (const [i, project] of projects.entries())
          if (typeof project !== "string" || !isAbsolute(project))
            return refuse(
              "filter-project-relative",
              `${where}: ${clause}.projects[${i}] is not an absolute folder`,
            );
        const sessions = filter["sessions"] === undefined ? [] : filter["sessions"];
        if (!Array.isArray(sessions))
          return refuse("shape", `${where}: ${clause}.sessions is not a list`);
        if (sessions.length > INDEX_SETS.SESSIONS_MAX)
          return refuse(
            "bounds",
            `${where}: ${clause}.sessions holds ${sessions.length}, over ${INDEX_SETS.SESSIONS_MAX}`,
          );
        for (const [i, session] of sessions.entries())
          if (typeof session !== "string" || !isIndexSessionId(session))
            return refuse(
              "filter-session-id",
              `${where}: ${clause}.sessions[${i}] is not a session id`,
            );
      }
    }
  }
  return undefined;
}

// ── S15.3: VibeField's own invariants ──

const GROUP_ORDER = { sparks: 0, profile: 1, "ran-here": 2, outside: 3 } as const;

/** Refuses a record that breaks rosetta's rules (`refusalOf`) or S15.3's invariants, judged against the same facts
 * the renderer had. Each check is written apart from the renderer's own code path, so one slip cannot hide in both.
 *   I1  a source with no `include` is a sign-in root of its profile's store, or the own root of a kind brought in,
 *       in that kind's outside store; no `include` names nothing, and none takes in a folder that is not the
 *       sparks' homes; every store has a bulk this build knows, and no two share one;
 *   I2  one outside store per kind brought in, and none for any other kind;
 *   I3  by `refusalOf` (names unique, in the grammar, none both kept and deleted), and a name a standing tomb holds
 *       that the previous record does not list is not kept and is in `delete`;
 *   I4  by `refusalOf` (S1's root rules and bounds), and the stores stand in precedence order;
 *   I5  against `previous`: no id left a `here` include but by a tombstone, and none left an `exclude.sessions` but
 *       by a live mark;
 *   I6  no source of a tombstone's kind can select its session (but a sparks' source, of another bulk's tombstone);
 *   I7  against `previous`: the sparks' store, while it keeps its name, lost no source, and no id but by a tombstone
 *       of that very store;
 *   I9  against `previous`: every store it listed is still listed or is in `delete`, and `delete` lost no name.
 * And (S15.3 as amended, vfs-3a, 2026-11-27): no source is of a kind the daemon refused or this build has no own root
 * for (`source-kind-unknown`). Such a source is not gone: it is in its store's `withheld` (S15.5 as amended), and I5
 * and I7 are judged over what a store holds, `sources` and `withheld` together, in the previous record and in this
 * one. What a store withholds is of such a kind and of no other, each source once (`withheld`), and its lists are
 * held to S1's bounds as a written source's are (`bounds`). */
export function validateStores(record: IndexEnrollmentRecordV2, input: SetsInput): void {
  const refused = refusalOf(record, input);
  if (refused !== undefined) throw refused;
  if (input.homes.length === 0)
    throw refuse("homes", "no sparks' homes folder: nothing separates the sparks from the rest");
  if (input.ownRoots.size === 0) throw refuse(OWN_ROOTS, OWN_ROOTS_DETAIL);
  // S1's bounds, for what is withheld too (S15.5 as amended, 2026-11-27): a list over one is refused under `bounds`,
  // as a written source's is, never cut, and never written for the record's own reader to set the file aside over.
  // Read loosely, before the contract's shape is asked.
  for (const store of record.stores as readonly unknown[]) {
    const withheld = isObject(store) ? store["withheld"] : undefined;
    if (!isObject(store) || !Array.isArray(withheld)) continue;
    for (const [index, source] of withheld.entries())
      for (const clause of ["include", "exclude"] as const) {
        const filter = isObject(source) ? source[clause] : undefined;
        if (!isObject(filter)) continue;
        for (const [list, max] of [
          ["projects", INDEX_SETS.PROJECTS_MAX],
          ["sessions", INDEX_SETS.SESSIONS_MAX],
        ] as const) {
          const held = filter[list];
          if (Array.isArray(held) && held.length > max)
            throw refuse(
              "bounds",
              `store "${String(store["name"])}" withheld source #${index + 1}: ${clause}.${list} holds ${held.length}, over ${max}`,
            );
        }
      }
  }
  const shape = IndexEnrollmentRecordV2.safeParse(record);
  if (!shape.success)
    throw refuse(
      "shape",
      `the record is not the contract's: ${shape.error.issues[0]?.path.join(".") ?? "?"}`,
    );

  // The facts the checks are judged on, read here from the marks and the tombs through `kindOf`, apart from the
  // renderer's own fold, so one slip cannot hide in both (vfs-3a, 2026-11-27).
  /** every live mark of a kind, whatever its place */
  const liveOf = new Map<string, Set<string>>();
  for (const held of input.marks) {
    const kind = input.kindOf(held.agent);
    if (kind !== undefined) put(liveOf, kind, held.session);
  }
  /** `T(kind)`: every standing tombstone of a kind, whatever its set */
  const tombedOf = new Map<string, Set<string>>();
  /** the standing tombstones by the store their clear deletes, then by kind */
  const tombedIn = new Map<string, Map<string, Set<string>>>();
  for (const held of input.tombs) {
    const kind = input.kindOf(held.agent);
    if (kind === undefined) continue;
    put(tombedOf, kind, held.session);
    const ofStore = tombedIn.get(held.store) ?? new Map<string, Set<string>>();
    tombedIn.set(held.store, ofStore);
    put(ofStore, kind, held.session);
  }
  /** S15.3 as amended: a kind whose sources are not written */
  const excused = excusedIn(input);
  for (const store of record.stores)
    for (const [index, source] of store.sources.entries())
      if (excused(source.kind))
        throw refuse(
          "source-kind-unknown",
          `store "${store.name}" source #${index + 1}: "${source.kind}" is a kind the daemon does not read`,
        );
  // S15.5 as amended (vfs-3a, 2026-11-27): what a store withholds is of a kind that is not read, and nothing else: a
  // source of a kind the daemon reads, sitting in `withheld`, would silently stop being read. And each source is held
  // once: not twice in `withheld`, and not there beside its written self.
  for (const store of record.stores) {
    const seen = new Set(store.sources.map((source) => sourceKey(source.kind, source.root)));
    for (const [index, source] of (store.withheld ?? []).entries()) {
      const where = `store "${store.name}" withheld source #${index + 1}`;
      if (!excused(source.kind))
        throw refuse("withheld", `${where}: "${source.kind}" is a kind the daemon reads`);
      const key = sourceKey(source.kind, source.root);
      if (seen.has(key)) throw refuse("withheld", `${where} is held twice`);
      seen.add(key);
    }
  }
  /** what a store holds, here and in the previous record: its written sources and, after them, its withheld ones */
  const holds = (store: IndexStoreSpec): IndexStoreSource[] => [
    ...store.sources,
    ...(store.withheld ?? []),
  ];
  const homes = new Set(input.homes);
  const signIns = new Set(
    input.profileRoots.map((root) => JSON.stringify([root.set, root.kind, root.root])),
  );

  // I2, the decision: an outside store exists exactly when its kind is brought in. Read before I1, so that a store
  // left behind by a decision that ended is said as that, whatever its source reads.
  const outside = record.stores.flatMap((store) => {
    const bulk = bulkOf(store);
    return bulk?.of === "outside" ? [bulk.kind] : [];
  });
  for (const kind of input.broughtIn.keys())
    if (outside.filter((held) => held === kind).length !== 1)
      throw refuse("I2", `"${kind}" is brought in and has no outside store of its own`);
  for (const kind of outside)
    if (!input.broughtIn.has(kind))
      throw refuse("I2", `"${kind}" has an outside store and was not brought in`);

  // I1, consent
  const bulks = new Map<string, string>();
  for (const store of record.stores) {
    const bulk = bulkOf(store);
    if (bulk === undefined)
      throw refuse("I1", `store "${store.name}" names no bulk this build knows`);
    const twin = bulks.get(bulk.id);
    if (twin !== undefined)
      throw refuse("I1", `stores "${twin}" and "${store.name}" hold one bulk`);
    bulks.set(bulk.id, store.name);
    // I1 is asked of what a store withholds too (HR-V2, vf-fieldd.2, 2026-11-28; the fifth contract review's 3): a
    // withheld entry is read back at boot as a sign-in root, and written whole once its kind is read again
    const held = [
      ...store.sources.map((source, index) => ({ source, where: `source #${index + 1}` })),
      ...(store.withheld ?? []).map((source, index) => ({
        source,
        where: `withheld source #${index + 1}`,
      })),
    ];
    for (const { source, where: which } of held) {
      const where = `store "${store.name}" ${which}`;
      if (readsWhole(source)) {
        const consented =
          bulk.of === "profile"
            ? source.root !== undefined &&
              signIns.has(JSON.stringify([bulk.set, source.kind, source.root]))
            : bulk.of === "outside"
              ? source.root === undefined &&
                source.kind === bulk.kind &&
                input.broughtIn.has(source.kind)
              : false;
        if (!consented)
          throw refuse(
            "I1",
            `${where} reads a root whole that is neither a sign-in root of its profile nor the own root of a kind brought in`,
          );
        continue;
      }
      const projects = source.include?.projects ?? [];
      const sessions = source.include?.sessions ?? [];
      if (projects.length === 0 && sessions.length === 0)
        throw refuse("I1", `${where} has an include that names nothing`);
      if (projects.some((project) => !homes.has(project)))
        throw refuse("I1", `${where} takes in a folder that is not the sparks' homes`);
    }
  }

  // I4, precedence: sparks, every profile, every ran-here, every outside, each group by name
  for (const [index, store] of record.stores.entries()) {
    const before = record.stores[index - 1];
    if (before === undefined) continue;
    const rank = GROUP_ORDER[bulkOf(store)?.of ?? "outside"];
    const rankBefore = GROUP_ORDER[bulkOf(before)?.of ?? "outside"];
    if (rankBefore > rank || (rankBefore === rank && before.name >= store.name))
      throw refuse("I4", `store "${store.name}" stands out of order after "${before.name}"`);
  }

  // I6, a tombstone stands
  const tombsOf = new Map<string, SessionTombFacts[]>();
  for (const tomb of input.tombs) {
    const kind = input.kindOf(tomb.agent);
    if (kind === undefined) continue;
    const held = tombsOf.get(kind);
    if (held === undefined) tombsOf.set(kind, [tomb]);
    else held.push(tomb);
  }
  for (const store of record.stores) {
    const sparks = bulkOf(store)?.of === "sparks";
    for (const [index, source] of store.sources.entries()) {
      const tombs = tombsOf.get(source.kind);
      if (tombs === undefined) continue;
      const open = readsWhole(source) || (source.include?.projects ?? []).length > 0;
      const taken = new Set(source.include?.sessions ?? []);
      const left = new Set(source.exclude?.sessions ?? []);
      for (const tomb of tombs) {
        // the one pair I6 does not hold for: another bulk's clear never takes a session out of the sparks' store (I7)
        if (sparks && tomb.bulk !== SPARKS_BULK) continue;
        if ((open || taken.has(tomb.session)) && !left.has(tomb.session))
          throw refuse(
            "I6",
            `store "${store.name}" source #${index + 1} can select a cleared session of "${source.kind}"`,
          );
      }
    }
  }

  // I3, a name a clear deleted is never named again while a tomb of its clear stands, or while the record or its
  // generations stand: with the record lost, a name a standing tomb holds is not kept and is in delete
  const kept = new Set(record.stores.map((store) => store.name));
  const deletes = new Set(record.delete ?? []);
  const listed = new Set((input.previous?.stores ?? []).map((store) => store.name));
  for (const name of namesHeldByTombs(input.tombs, listed)) {
    if (kept.has(name)) throw refuse("I3", `store "${name}" holds a name a clear deleted`);
    if (!deletes.has(name))
      throw refuse("I3", `"${name}", a name a clear deleted, is not in delete`);
  }

  const previous = input.previous;
  if (previous === null) return;
  const now = new Map(record.stores.map((store) => [store.name, store]));

  // I9, a store leaves only through delete, and delete only grows
  const gone = new Set(record.delete ?? []);
  for (const store of previous.stores)
    if (!now.has(store.name) && !gone.has(store.name))
      throw refuse("I9", `store "${store.name}" left the record and is not in delete`);
  for (const name of previous.delete ?? [])
    if (!gone.has(name)) throw refuse("I9", `"${name}" left delete`);

  for (const before of previous.stores) {
    const store = now.get(before.name);
    if (store === undefined) continue;
    const bulk = bulkOf(store);
    // over what each holds, written or withheld (S15.5 as amended, 2026-11-27): a source of a kind that is not read
    // now is excused from nothing, it must stand in `withheld` with its lists
    const sourcesNow = new Map(
      holds(store).map((source) => [sourceKey(source.kind, source.root), source]),
    );
    // read as the renderer reads it (the fourth harm review's F3, 2026-11-28): a source in both `sources` and
    // `withheld` of a loaded record stands as `sources` has it, never twice
    const sourcesBefore = heldSources(before);

    // I7, the sparks' store shrinks only by its own clear
    if (bulk?.of === "sparks") {
      const cleared = tombedIn.get(store.name);
      for (const source of sourcesBefore) {
        const kept = sourcesNow.get(sourceKey(source.kind, source.root));
        if (kept === undefined)
          throw refuse("I7", `store "${store.name}" lost a source of "${source.kind}"`);
        const taken = new Set(kept.include?.sessions ?? []);
        const tombed = cleared?.get(source.kind);
        for (const id of source.include?.sessions ?? [])
          if (!taken.has(id) && tombed?.has(id) !== true)
            throw refuse("I7", `store "${store.name}" lost a session of "${source.kind}"`);
      }
    }

    // I5, no silent purge: a `here` include
    if (bulk?.of === "ran-here") {
      const taken = new Set(holds(store).flatMap((source) => source.include?.sessions ?? []));
      for (const source of sourcesBefore) {
        const tombed = tombedOf.get(source.kind);
        for (const id of source.include?.sessions ?? [])
          if (!taken.has(id) && tombed?.has(id) !== true)
            throw refuse(
              "I5",
              `store "${store.name}" lost a session of "${source.kind}" that no tombstone holds`,
            );
      }
    }

    // I5, no silent purge: every exclude, source by source
    for (const source of sourcesBefore) {
      const kept = sourcesNow.get(sourceKey(source.kind, source.root));
      if (kept === undefined) continue;
      const left = new Set(kept.exclude?.sessions ?? []);
      const live = liveOf.get(source.kind);
      for (const id of source.exclude?.sessions ?? [])
        if (!left.has(id) && live?.has(id) !== true)
          throw refuse(
            "I5",
            `store "${store.name}" stopped leaving out a session of "${source.kind}" that no live mark names`,
          );
    }
  }
}

/** I8's pure half: one row per store of the record that a tombstone OF THAT STORE'S OWN BULK names as the store its
 * clear deletes, with the bulk read from the store's own `bulk` key. Such a store is a clear that began and did not
 * finish, and the answer is a destructive act, so nothing weaker than that answers it (2026-11-27): a tomb whose bulk
 * is another's, or is not a bulk, is a fault and never a clear; an outside store is never answered, since its clear
 * writes no tomb (S15.7 step 4); a tomb that names no store (`""`) is never one, and neither is a store whose name
 * moved to `delete`. A name the record lost is not answered either: while a tomb of its clear stands,
 * `renderStores` puts it in `delete` and never names it again (I3). */
export function unfinishedClears(
  record: IndexEnrollmentRecordV2,
  tombs: readonly SessionTombFacts[],
): readonly { bulk: BulkId; store: string }[] {
  const bulksNaming = new Map<string, Set<string>>();
  for (const tomb of tombs) put(bulksNaming, tomb.store, tomb.bulk);
  const rows: { bulk: BulkId; store: string }[] = [];
  for (const store of record.stores) {
    const bulk = bulkOf(store);
    if (bulk === undefined || bulk.of === "outside") continue;
    if (bulksNaming.get(store.name)?.has(bulk.id) === true)
      rows.push({ bulk: bulk.id, store: store.name });
  }
  return rows;
}
