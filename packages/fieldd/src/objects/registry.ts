import { randomInt } from "node:crypto";
import {
  OBJECT_HOME_LIMITS,
  OBJECT_RECORD_FORMAT,
  type ObjectGrant,
  type ObjectGrantEntry,
  type ObjectHomeEntry,
  ObjectHomeKept,
  type ObjectRecord,
  type ObjectRef,
  type ObjectYours,
} from "@vibefield/contracts";
import { RpcCallError } from "../native-link";
import type { GrantsFile } from "./grants-file";
import type { ObjectsStore } from "./store";

// OB-3a — the registry (a ref ↔ a board's object) and the grants (OB-L1: which holder may work which object). Held in
// memory after the store's one boot read. A ref is a name and grants nothing: `refFor` hands one to anybody, and only
// `grant` opens an object. A name is written through before anything acts on it. The grants are the grants file's
// (grants-file.ts; OB custody C4, C5): what is given is in memory only once the disk holds it, so a restart finds
// exactly what a caller was told, and what is taken away is gone from memory first, whatever the disk then says.

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const REF_CHARS = 8;

const mintRef = (): ObjectRef => {
  let id = "";
  for (let i = 0; i < REF_CHARS; i += 1) id += ALPHABET[randomInt(ALPHABET.length)];
  return `vf:obj/${id}`;
};

const placeOf = (docId: string, key: string): string => `${docId}\u0000${key}`;

/** WO mend B (2026-11-28): two records' kept props for one object, as one (`newer`'s laid over `older`'s). */
function mergedHome(
  older: ObjectRecord["home"],
  newer: NonNullable<ObjectRecord["home"]>,
): NonNullable<ObjectRecord["home"]> {
  const moved = older?.moved === true || newer.moved === true;
  // WO mend A2 (2026-11-28): what a move took is kept once, the older word's first
  const took = older?.took ?? newer.took;
  return {
    version: Math.max(older?.version ?? 0, newer.version) + 1,
    props: { ...(older?.props ?? {}), ...newer.props },
    ...(moved ? { moved: true } : {}),
    ...(took !== undefined ? { took } : {}),
  };
}

export interface ObjectsRegistryOptions {
  readonly store: ObjectsStore;
  readonly now?: () => number;
  /** a new ref (tests) */
  readonly mint?: () => ObjectRef;
}

export class ObjectsRegistry {
  readonly #records = new Map<ObjectRef, ObjectRecord>();
  readonly #places = new Map<string, ObjectRef>();
  /** WO-3 — who hears that a board's kept props changed, by the board's id */
  readonly #homeListeners = new Set<(docId: string) => void>();
  readonly #grants: GrantsFile;
  readonly #now: () => number;
  readonly #mint: () => ObjectRef;

  constructor(private readonly opts: ObjectsRegistryOptions) {
    this.#grants = opts.store.grants;
    this.#now = opts.now ?? Date.now;
    this.#mint = opts.mint ?? mintRef;
  }

  /** The store's one read, and how many records it served. Never throws (ObjectsStore.boot). WO mend A2, 2026-11-28
   * (cost 4): a kept entry the window marked gone more than `OBJECT_HOME_LIMITS.GONE_KEEP_MS` ago is dropped now, its
   * name kept; one marked before `goneAt` was kept is given this start's time. A gone entry is never dropped wholesale
   * at a start: another desktop's undo can still bring its object back. A record the store cannot write is held as read.
   * *Corrected 2026-11-28:* WO mend A dropped every gone entry at fieldd's next start. */
  boot(): number {
    const records = this.opts.store.boot();
    const now = this.#now();
    for (const record of records) {
      const home = record.home;
      if (
        home?.gone !== true ||
        (home.goneAt !== undefined && now - home.goneAt <= OBJECT_HOME_LIMITS.GONE_KEEP_MS)
      ) {
        this.#hold(record);
        continue;
      }
      const { home: _gone, ...name } = record;
      const next = home.goneAt === undefined ? { ...record, home: { ...home, goneAt: now } } : name;
      try {
        this.#keep(next);
      } catch {
        this.#hold(record);
      }
    }
    this.#twinsSettled();
    return records.length;
  }

  /** Throws the store's refusal while the boot read has failed. */
  readable(): void {
    this.opts.store.readable();
  }

  /** The ref of a board's object, minted the first time it is named. */
  refFor(docId: string, key: string, kind?: string): ObjectRef {
    const known = this.#places.get(placeOf(docId, key));
    if (known !== undefined) {
      if (kind !== undefined) this.setKind(known, kind);
      return known;
    }
    this.readable();
    let ref = this.#mint();
    // at 36^8 a collision is a curiosity; never let it name two objects
    while (this.#records.has(ref)) ref = this.#mint();
    this.#keep({
      format: OBJECT_RECORD_FORMAT,
      ref,
      docId,
      key,
      ...(kind !== undefined ? { kind } : {}),
    });
    return ref;
  }

  get(ref: ObjectRef): ObjectRecord | undefined {
    return this.#records.get(ref);
  }

  find(docId: string, key: string): ObjectRef | undefined {
    return this.#places.get(placeOf(docId, key));
  }

  refsOn(docId: string): ObjectRef[] {
    return [...this.#records.values()].filter((r) => r.docId === docId).map((r) => r.ref);
  }

  grantOf(ref: ObjectRef, holder: string): ObjectGrant | undefined {
    return this.#grants.of(ref, holder);
  }

  /** Every grant on one object. */
  grantsOn(ref: ObjectRef): ObjectGrantEntry[] {
    return this.#grants.on(ref);
  }

  /** Every grant, for a walk over who holds what. */
  grants(): readonly ObjectGrantEntry[] {
    return this.#grants.all();
  }

  /** Give `holder` this object. What it placed stays placed: a later hand never weakens that. Throws when the grant
   * cannot be kept: nothing is granted that a restart would not find. */
  grant(ref: ObjectRef, holder: string, how: ObjectYours, at: number = this.#now()): void {
    this.#required(ref);
    const held = this.#grants.of(ref, holder);
    if (held !== undefined && (held.how === "placed" || held.how === how)) return;
    this.#grants.give({ ref, holder, how, at });
  }

  /** End `holder`'s grant. False when it held none. It is ended whatever the disk says (`end`). */
  revoke(ref: ObjectRef, holder: string): boolean {
    return this.end((grant) => grant.ref === ref && grant.holder === holder).length > 0;
  }

  /** End every grant `match` names, in one write, and answer what ended. A take-back always takes: they are gone
   * from memory before the disk is asked, and `kept` says whether the disk has them yet. */
  end(match: (grant: ObjectGrantEntry) => boolean): ObjectGrantEntry[] {
    return this.#grants.take(match);
  }

  /** OB-D9 — a `one` kind's hand: every other holder's grant ends and `holder` is handed it, in one write. Returns
   * those it left. When the hand cannot be kept it throws, and those it left stay left. */
  moveTo(ref: ObjectRef, holder: string): string[] {
    this.#required(ref);
    return this.#grants.move({ ref, holder, how: "handed", at: this.#now() });
  }

  /** Whether the disk holds every grant change so far: false from a take-back it would not take, until a write
   * lands. */
  get kept(): boolean {
    return this.#grants.kept;
  }

  /** Once whoever outlives fieldd was told the grants' count as it stands, or the wait for them has run out. */
  settled(): Promise<void> {
    return this.#grants.settled();
  }

  /** Stop the store's timer. */
  close(): void {
    this.opts.store.close();
  }

  setKind(ref: ObjectRef, kind: string): void {
    const record = this.#required(ref);
    if (record.kind === kind) return;
    this.#keep({ ...record, kind });
  }

  // ── WO-3 (2026-11-27): the per-Mac store, on the object's own record ──────────────────────────────────────────────
  // A where-made object's props that stay on this desktop are kept as `home` on its record: written through, signed,
  // 0600, as its name is, and on this fieldd alone. Its ref is minted the first time a value is kept (a name grants
  // nothing). A drop takes the values and leaves the name.

  /** One object's kept props, or undefined when this desktop keeps none for it. */
  homeOf(docId: string, key: string): ObjectHomeEntry | undefined {
    const ref = this.#places.get(placeOf(docId, key));
    if (ref !== undefined && this.opts.store.homeUnread(ref)) return undefined;
    const home = ref === undefined ? undefined : this.#records.get(ref)?.home;
    return home === undefined ? undefined : { key, ...home };
  }

  /** Every object of a board this desktop keeps props for, by key. */
  homesOn(docId: string): ObjectHomeEntry[] {
    const out: ObjectHomeEntry[] = [];
    for (const record of this.#records.values())
      if (
        record.docId === docId &&
        record.home !== undefined &&
        !this.opts.store.homeUnread(record.ref)
      )
        out.push({ key: record.key, ...record.home });
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /** WO mend A2, 2026-11-28 (R7): the keys of a board whose kept props this build cannot read (kept as read). */
  unreadOn(docId: string): string[] {
    const out: string[] = [];
    for (const record of this.#records.values())
      if (record.docId === docId && this.opts.store.homeUnread(record.ref)) out.push(record.key);
    // WO mend A3, 2026-11-28 (T7): every one is named, never cut at the live entries' bound: a key left out reads in the
    // window as "kept nothing" (a made pane at its defaults, a claimed one sending its refused move again). What grows is
    // the kept entries of one board this build cannot read (a later build's, or a file edited by hand); this build never
    // makes one and `ENTRIES` counts none. The contract's sanity bound is `UNREAD`, and the window reads a list past it
    // all the same
    return out.sort();
  }

  /** R7: refused for an object whose kept props this build cannot read: nothing is written over them. */
  #unreadRefused(docId: string, key: string): void {
    const ref = this.#places.get(placeOf(docId, key));
    if (ref !== undefined && this.opts.store.homeUnread(ref))
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "this desktop keeps props for that object that this VibeField cannot read; they are left as they are",
        false,
      );
  }

  /** Patch one object's kept props (a `null` takes a prop out) and, once, mark its move; the version rises. Refused
   * when the kept entry would pass the store's bounds, or (WO mend A, A11) when it would be one more entry than a board
   * keeps (`OBJECT_HOME_LIMITS.ENTRIES`); nothing is written then. `gone` sets or takes back the gone mark. */
  setHome(
    docId: string,
    key: string,
    change: {
      readonly patch?: Readonly<Record<string, unknown>>;
      readonly moved?: true;
      readonly gone?: boolean;
      /** WO mend A (the put-back, bounded): what the move took off the board, kept once with its mark, never changed */
      readonly took?: Readonly<Record<string, unknown>>;
    },
  ): ObjectHomeEntry {
    this.#unreadRefused(docId, key);
    const known = this.#places.get(placeOf(docId, key));
    if (known === undefined || this.#records.get(known)?.home === undefined) this.#roomFor(docId);
    const ref = this.refFor(docId, key);
    const record = this.#required(ref);
    const props: Record<string, unknown> = { ...(record.home?.props ?? {}) };
    for (const [name, value] of Object.entries(change.patch ?? {})) {
      if (value === null) delete props[name];
      else props[name] = value;
    }
    const gone = change.gone ?? record.home?.gone === true;
    const goneAt = gone ? (change.gone === true ? this.#now() : record.home?.goneAt) : undefined;
    const took =
      record.home?.took ??
      (change.moved === true && change.took !== undefined ? change.took : undefined);
    const kept = ObjectHomeKept.safeParse({
      version: (record.home?.version ?? 0) + 1,
      props,
      ...(change.moved === true || record.home?.moved === true ? { moved: true } : {}),
      ...(gone ? { gone: true } : {}),
      ...(goneAt !== undefined ? { goneAt } : {}),
      ...(took !== undefined ? { took: { ...took } } : {}),
    });
    if (!kept.success)
      throw new RpcCallError("PRECONDITION_FAILED", "more than one object may keep", false);
    this.#keep({ ...record, home: kept.data });
    this.#homeChanged(docId);
    return { key, ...kept.data };
  }

  /** WO mend A, 2026-11-28 (A11): set or take back one kept entry's gone mark, nothing else changed (the version rises
   * when it moves). Undefined when this desktop keeps nothing for the object: no name is minted. */
  markHomeGone(docId: string, key: string, gone: boolean): ObjectHomeEntry | undefined {
    this.#unreadRefused(docId, key);
    const ref = this.#places.get(placeOf(docId, key));
    const home = ref === undefined ? undefined : this.#records.get(ref)?.home;
    if (ref === undefined || home === undefined) return undefined;
    if ((home.gone === true) === gone) return { key, ...home };
    return this.setHome(docId, key, { gone });
  }

  /** Take one object's kept props away, leaving its name. False when this desktop kept none (no name is minted). */
  dropHome(docId: string, key: string): boolean {
    this.#unreadRefused(docId, key);
    const ref = this.#places.get(placeOf(docId, key));
    const record = ref === undefined ? undefined : this.#records.get(ref);
    if (record?.home === undefined) return false;
    const { home: _dropped, ...name } = record;
    this.#keep(name);
    this.#homeChanged(docId);
    return true;
  }

  /** WO mend A2, 2026-11-28 (R10, cost 4): room for one more kept entry on a board. The bound counts the entries of
   * objects on the board alone: a gone entry never refuses one; the oldest gone entries go first to make room. */
  #roomFor(docId: string): void {
    const homes = [...this.#records.values()].filter(
      (record) => record.docId === docId && record.home !== undefined,
    );
    if (homes.length < OBJECT_HOME_LIMITS.ENTRIES) return;
    const gone = homes
      .filter((record) => record.home?.gone === true)
      .sort((a, b) => (a.home?.goneAt ?? 0) - (b.home?.goneAt ?? 0));
    if (homes.length - gone.length >= OBJECT_HOME_LIMITS.ENTRIES)
      throw new RpcCallError(
        "RESOURCE_EXHAUSTED",
        "this desktop keeps props for as many objects of this board as it may",
        false,
      );
    for (const record of gone.slice(0, homes.length - OBJECT_HOME_LIMITS.ENTRIES + 1)) {
      const { home: _gone, ...name } = record;
      this.#keep(name);
    }
  }

  /** Hear each board whose kept props change. */
  onHomeChange(listener: (docId: string) => void): () => void {
    this.#homeListeners.add(listener);
    return () => this.#homeListeners.delete(listener);
  }

  #homeChanged(docId: string): void {
    for (const listener of [...this.#homeListeners]) listener(docId);
  }

  /** OB-D11 — a remove's undo re-spawned the object under a new key: its ref follows it.
   * WO mend B (2026-11-28): the window may have kept the re-spawned object's props under the new key before this lands
   * (its re-spawn's keep, or its kind's own write as its face mounts), which minted a second record for the key. That
   * record is MERGED into this one and goes: its kept props laid over this one's (they are the newer word), the move's
   * mark from either, a version past both, and its grants handed to this ref. One record names one key, so the board's
   * frame never carries a stale entry back, and a drop takes every value. */
  remap(ref: ObjectRef, key: string): void {
    const record = this.#required(ref);
    if (record.key === key) return;
    const strayRef = this.#places.get(placeOf(record.docId, key));
    const stray = strayRef === undefined ? undefined : this.#records.get(strayRef);
    const home =
      stray?.home === undefined ? backOnItsBoard(record.home) : mergedHome(record.home, stray.home);
    this.#places.delete(placeOf(record.docId, record.key));
    const { home: _was, ...name } = record;
    this.#keep({ ...name, key, ...(home === undefined ? {} : { home }) });
    if (stray !== undefined && stray.ref !== ref) {
      for (const grant of this.#grants.on(stray.ref))
        if (this.#grants.of(ref, grant.holder) === undefined) this.#grants.give({ ...grant, ref });
      this.#grants.take((grant) => grant.ref === stray.ref);
      this.#records.delete(stray.ref);
      this.opts.store.forget(stray.ref);
    }
    if (home !== undefined) this.#homeChanged(record.docId);
  }

  #required(ref: ObjectRef): ObjectRecord {
    const record = this.#records.get(ref);
    if (record === undefined)
      throw new RpcCallError("NOT_FOUND", "VibeField does not know that object", false);
    return record;
  }

  #keep(record: ObjectRecord): void {
    this.opts.store.write(record);
    this.#hold(record);
  }

  #hold(record: ObjectRecord): void {
    this.#records.set(record.ref, record);
    this.#places.set(placeOf(record.docId, record.key), record.ref);
  }

  /** WO mend B3, 2026-11-28: ONE RECORD A KEY after the boot read. An undo's remap whose stray name the disk would not
   * let go (`ObjectsStore.forget` false) leaves two records naming one object, and the read lets the last read win,
   * which can be the stray: the merged props would then read as defaults, and the next write land on the stray. So the
   * record whose kept props are the newer (the merge's version is past both) holds the key, any grant on the other is
   * handed to it as the remap hands them, and the other is forgotten again (said in the log if the disk still refuses).
   * Two of one version are left as read: neither is the merge. The boot never throws: a grant the disk will not take
   * leaves the pair as read. */
  #twinsSettled(): void {
    const byPlace = new Map<string, ObjectRecord[]>();
    for (const record of this.#records.values()) {
      const place = placeOf(record.docId, record.key);
      byPlace.set(place, [...(byPlace.get(place) ?? []), record]);
    }
    for (const [place, twins] of byPlace) {
      if (twins.length < 2) continue;
      const versionOf = (record: ObjectRecord): number => record.home?.version ?? 0;
      const [held, ...rest] = [...twins].sort((a, b) => versionOf(b) - versionOf(a));
      if (held === undefined || rest.some((other) => versionOf(other) === versionOf(held)))
        continue;
      try {
        for (const other of rest) {
          for (const grant of this.#grants.on(other.ref))
            if (this.#grants.of(held.ref, grant.holder) === undefined)
              this.#grants.give({ ...grant, ref: held.ref });
          this.#grants.take((grant) => grant.ref === other.ref);
        }
      } catch {
        continue;
      }
      this.#places.set(place, held.ref);
      for (const other of rest) {
        this.#records.delete(other.ref);
        this.opts.store.forget(other.ref);
      }
    }
  }
}

/** WO mend B2 (2026-11-28): a record's kept props moved to the object's new key by an undo's remap, with no stray entry
 * to merge: the object is on its board again, so its entry is not gone (its gone mark and when it was marked go). The
 * merge (`mergedHome`) writes neither. */
function backOnItsBoard(home: ObjectRecord["home"]): ObjectRecord["home"] {
  if (home?.gone !== true) return home;
  const { gone: _gone, goneAt: _goneAt, ...kept } = home;
  return kept;
}
