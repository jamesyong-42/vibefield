import {
  type CanvasEngine,
  type DocSession,
  defineQuery,
  type Entity,
  guardedTransaction,
  Not,
  Position,
  PrefabId,
  Size,
  Specimen,
} from "@vibecook/ice";
import type { ObjectHome, ObjectHomeEntry } from "@vibefield/contracts";
import {
  clearStays,
  homeOf,
  typeOfEntity,
  type WhereMadeKind,
  type WhereMadeOf,
  whereMadeOfTypes,
  writeHome,
} from "./home-cell";
import type { HomeDoor } from "./home-door";
import type { Settle } from "./home-settle";

// WO-2 (2026-11-27) — THE DESK'S HOMES: for each object of a kind that lives where it is made (WO-1), where it lives,
// and the only two writes a desktop makes of it: a home stamp for an object made on it, and the one-time legacy claim.
// Nothing else is written to a board for an object made elsewhere.
//
// THE STAMP: an object made on this desktop is stamped with this desktop's stable id (fieldd's `localDeviceId`, told by
// the `objects.home.*` doors; never the roster's id, which moves at a relink), `how: "made"`.
//  - How a making on THIS desktop is told from one that arrived (ICE 0.23.0): the store's outbound fires on each sealed
//    LOCAL commit and never on an import, and the session's `subscribeRemote` fires after each import. Each queues one
//    scan as a microtask; an object first seen by a scan that only local commits asked for was made here. A scan an
//    import also asked for (both in one task) stamps nothing new: such an object, homeless, is then claimed as any.
//  - When: in a second transaction, no undo's, in the SAME task as the making, before any timer can run. ICE's own
//    makers (the tray's take and lay, duplicate, the ⌥-drag copy) hand the host no entity inside their transaction (the
//    commit extender is handed the intent, not what it made), so the stamp cannot ride the making's own transaction
//    (WO-2's petition to ICE asks for that hook). The board's save to fieldd is a timer's (the autosave's quiet
//    period), so no save, and no other desktop, ever holds a making without its stamp.
//  - The host's own makers (the applier's place: an agent's and the pages room's; a link card dropped as a pane) stamp
//    through `madeHere` right after their spawn. WO-5 (2026-11-27): they spawn with the props that travel alone, and
//    hand `madeHere` the ones that stay (a run's address, a page's address, a phone's binding), which go to this
//    desktop's store once the stamp is written, never to the board. An object ICE made here (a lay, a take, a copy)
//    starts with its kind's defaults for every prop that stays: a copy never carries another object's address.
//  - WO-5: a write of what stays is seen at once (`kept` lays the writes in flight over fieldd's last word), so a kind
//    reads its own write in the frame it made it; one fieldd refuses is taken back, and the kinds are told either way.
//  - Undo of a making takes the object and its home together (strata despawns the object with every cell added to it
//    since); redo brings the object back with every cell it held when undone, its home among them (read on strata 0.13.0,
//    and held by a row): it keeps its home on the making desktop, and the stamp is no undo step of its own.
//
// THE LEGACY CLAIM: an object of a where-made kind with no home was made before homes (or by an older
// build). The first desktop that shows it writes `how: "claimed"`, once (this window never claims a key twice). It does
// nothing with the object until the claim has stood through the settle (home-settle.ts), then reads the home again: its
// own, it lives here (`onStood`: WO-3's move); another's, it lost, draws it covered and writes nothing more. A claim this
// desktop wrote in an earlier session counts as stood when the per-Mac store holds the object's moved values (the move
// runs only after a claim stood); otherwise it settles again. A desktop that keeps values for an object, or whose claim
// stood, and then reads another desktop's home (an offline claim that lost at a later merge) has lost late: `onLost`
// (the face's owner closes it) and the store's entry is dropped.

/** Where an object of a where-made kind lives, as this window reads it now. `settling`: its home is this desktop's by a
 * claim that has not stood yet, or the desktop this window is on is not known yet. `unhomed`: no home (a read-only
 * board, or a scan to come). */
export type HomeState = "here" | "elsewhere" | "settling" | "unhomed";

export interface DeskHomesDeps {
  readonly engine: CanvasEngine;
  readonly docId: string;
  readonly door: HomeDoor;
  readonly settle: Settle;
  /** the window's reading of a type (undefined: its type definitions) */
  readonly whereMade?: WhereMadeOf;
  readonly now?: () => number;
  /** where a scan is queued (undefined: a microtask) */
  readonly schedule?: (fn: () => void) => void;
  /** this desktop's claim stands, now or from an earlier session (once per session): the object lives here, and WO-3's
   * move runs on it (idempotent: a move that finished does nothing) */
  readonly onStood?: (key: string, e: Entity) => void;
  /** an object this desktop kept values for, or whose claim stood here, lives on another desktop now */
  readonly onLost?: (key: string) => void;
}

export interface DeskHomes {
  readonly engine: CanvasEngine;
  readonly docId: string;
  /** Where the object `key` lives, or undefined: no object of a where-made kind holds that key. */
  stateOf(key: string): HomeState | undefined;
  /** Why no live face may open for `key` here (the live gate's word), or undefined: none in its way. */
  refusal(key: string): string | undefined;
  /** The host made `e` on this desktop (the applier, a card's drop): stamp it now. WO-5 (2026-11-27): `stays`, the props
   * that stay it was made with, go to this desktop's store once the stamp is written (the maker spawned it without them). */
  madeHere(e: Entity, stays?: Readonly<Record<string, unknown>>): void;
  /** This desktop's stable id, once its fieldd said it. */
  device(): string | undefined;
  /** What this desktop keeps for the object `key`, as its fieldd last said it, with this window's writes in flight laid
   * over it (WO-5, 2026-11-27): a kind reads its own write at once. */
  kept(key: string): ObjectHomeEntry | undefined;
  /** WO-4 (2026-11-27): the object `key`'s home as its board cell holds it, or undefined: no home, or no such object. */
  homeOf(key: string): ObjectHome | undefined;
  /** WO-4: merge `patch` into what this desktop keeps for `key` (null takes a prop out), through its fieldd. Rejected,
   * nothing written, unless the object lives here. */
  keep(key: string, patch: Readonly<Record<string, unknown>>): Promise<void>;
  /** Told when where an object lives changes, and (WO-4) when what this desktop keeps changes. */
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

/** WO-4 (2026-11-27): why a write of what stays is refused on a desktop where the object does not live. */
export const NOT_KEPT_HERE =
  "WO-4: the object does not live on this desktop: nothing is kept for it here";

const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);
const META = { label: "vibefield.home" };

export function startDeskHomes(deps: DeskHomesDeps): DeskHomes {
  const { engine, docId, door } = deps;
  const world = engine.world;
  const whereMade = deps.whereMade ?? whereMadeOfTypes;
  const now = deps.now ?? Date.now;
  const schedule = deps.schedule ?? queueMicrotask;
  const session: DocSession | undefined = engine.docs.current();

  let device: string | undefined;
  let keptKnown = false;
  const kept = new Map<string, ObjectHomeEntry>();
  /** every key a scan has looked at, this session */
  const seen = new Set<string>();
  /** keys made here while the desktop was not known yet, and whether their staying props go back to defaults: stamped
   * once it is */
  const awaiting = new Map<
    string,
    { readonly clears: boolean; readonly stays?: Readonly<Record<string, unknown>> }
  >();
  /** WO-5 (2026-11-27): this window's writes of what stays that fieldd has not answered yet, by key (the newest write's
   * number, so an older answer never takes a newer write away) */
  const inFlight = new Map<
    string,
    { readonly props: Record<string, unknown>; readonly n: number }
  >();
  let writes = 0;
  const claimedOnce = new Set<string>();
  const settling = new Set<string>();
  const stood = new Set<string>();
  const lost = new Set<string>();
  const states = new Map<string, HomeState>();
  const listeners = new Set<() => void>();
  let pending: { local: boolean; other: boolean } | null = null;
  let disposed = false;
  const offs: (() => void)[] = [];

  const live = (): DocSession | undefined => {
    const current = engine.docs.current();
    return !disposed && current !== undefined && current === session ? current : undefined;
  };

  const queue = (origin: "local" | "other"): void => {
    if (disposed) return;
    if (pending === null) {
      pending = { local: false, other: false };
      schedule(scan);
    }
    pending[origin] = true;
  };

  /** Each object of a where-made kind the board holds, with its durable key. */
  const eachWhereMade = (
    s: DocSession,
    fn: (e: Entity, key: string, kind: WhereMadeKind) => void,
  ): void => {
    world.query(objectsQ).each((batch) => {
      for (const row of batch) {
        const e = batch.entity(row);
        const type = typeOfEntity(world, e);
        const kind = type === undefined ? undefined : whereMade(type);
        if (kind === undefined) continue;
        const key = s.store.keyOf(e) as string | undefined;
        if (key !== undefined) fn(e, key, kind);
      }
    });
  };

  const homeNow = (how: ObjectHome["how"]): ObjectHome | undefined =>
    device === undefined ? undefined : { device, at: new Date(now()).toISOString(), how };

  /** One transaction, no undo's: stamp each making (its staying props put back where it says so), claim each claim. */
  const write = (
    s: DocSession,
    stamps: readonly { readonly e: Entity; readonly clears: boolean }[],
    claims: readonly Entity[],
  ): void => {
    const madeHome = homeNow("made");
    const claimHome = homeNow("claimed");
    if (madeHome === undefined || claimHome === undefined) return;
    guardedTransaction(
      s.store,
      world,
      (tx) => {
        for (const { e, clears } of stamps) {
          writeHome(tx, world, e, madeHome);
          if (!clears) continue;
          const type = typeOfEntity(world, e);
          const widget = type === undefined ? undefined : engine.catalog.widget(type);
          const kind = type === undefined ? undefined : whereMade(type);
          if (widget !== undefined && kind !== undefined)
            clearStays(tx, world, e, widget, kind.travels);
        }
        for (const e of claims) writeHome(tx, world, e, claimHome);
      },
      { undoable: false, meta: META },
    );
  };

  const startSettle = (key: string, since: number, saved = false): void => {
    if (settling.has(key) || disposed) return;
    settling.add(key);
    void deps.settle(docId, since, saved ? { saved: true } : undefined).then(() => {
      settling.delete(key);
      const s = live();
      if (s === undefined) return;
      world.sync();
      const e = s.store.resolve(key as never) as Entity | undefined;
      const home = e === undefined ? undefined : homeOf(world, e);
      // its own: it lives here. Another's: it lost, and has written nothing but its one claim.
      if (
        e !== undefined &&
        home !== undefined &&
        home.device === device &&
        home.how === "claimed"
      ) {
        stood.add(key);
        deps.onStood?.(key, e);
      }
      queue("other");
    });
  };

  const lose = (key: string): void => {
    if (lost.has(key)) return;
    lost.add(key);
    stood.delete(key);
    deps.onLost?.(key);
    inFlight.delete(key);
    if (kept.has(key))
      door.set({ docId, key, drop: true }).catch(() => {
        lost.delete(key); // asked again at the next scan
      });
  };

  /** Where each object lives now; a late loss cleaned up; a claim of an earlier session settled again. What it hands
   * out (`onStood`, `onLost`, a settle) is handed after the world's walk, never inside it. */
  const judge = (s: DocSession): void => {
    const present = new Set<string>();
    const nowStood: { key: string; e: Entity }[] = [];
    const nowLost: string[] = [];
    const toSettle: string[] = [];
    let changed = false;
    const set = (key: string, state: HomeState): void => {
      present.add(key);
      if (states.get(key) === state) return;
      states.set(key, state);
      changed = true;
    };
    eachWhereMade(s, (e, key) => {
      const home = homeOf(world, e);
      if (home === undefined) return set(key, "unhomed");
      if (device === undefined || !keptKnown) return set(key, "settling");
      if (home.device !== device) {
        if (stood.has(key) || kept.has(key)) nowLost.push(key);
        return set(key, "elsewhere");
      }
      if (home.how === "made" || stood.has(key)) return set(key, "here");
      // this desktop's claim: stood in an earlier session once the move's store write landed (its board half is run
      // again, a move interrupted between its two halves finished), else settled again
      if (kept.get(key)?.moved === true && !settling.has(key)) {
        stood.add(key);
        nowStood.push({ key, e });
        return set(key, "here");
      }
      toSettle.push(key);
      return set(key, "settling");
    });
    for (const key of [...states.keys()])
      if (!present.has(key)) {
        states.delete(key);
        changed = true;
      }
    for (const key of nowLost) lose(key);
    for (const { key, e } of nowStood) deps.onStood?.(key, e);
    // a claim this window wrote waits for its save; one found from an earlier session, for the sync round alone
    for (const key of toSettle) startSettle(key, now(), !claimedOnce.has(key));
    if (changed) for (const fn of [...listeners]) fn();
  };

  function scan(): void {
    const asked = pending ?? { local: false, other: true };
    pending = null;
    const s = live();
    if (s === undefined) return;
    world.sync();
    const writable = !s.readOnly;
    const onlyLocal = asked.local && !asked.other;
    const stamps: { e: Entity; clears: boolean }[] = [];
    const claims: Entity[] = [];
    /** WO-5: the props that stay a host's maker handed over for an object stamped now */
    const handed: { key: string; stays: Readonly<Record<string, unknown>> }[] = [];
    eachWhereMade(s, (e, key) => {
      const fresh = !seen.has(key);
      seen.add(key);
      if (homeOf(world, e) !== undefined) return;
      // made here: by ICE's makers now (its staying props put back), or while the desktop was not known yet
      const making = (fresh && onlyLocal ? { clears: true } : undefined) ?? awaiting.get(key);
      if (making !== undefined) {
        if (!writable) return;
        if (device === undefined) awaiting.set(key, making);
        else stamps.push({ e, clears: making.clears });
        return;
      }
      if (writable && device !== undefined && keptKnown && !claimedOnce.has(key)) claims.push(e);
    });
    if (stamps.length > 0 || claims.length > 0) {
      write(s, stamps, claims);
      const since = now();
      for (const { e } of stamps) {
        const key = s.store.keyOf(e) as string;
        const stays = awaiting.get(key)?.stays;
        if (stays !== undefined) handed.push({ key, stays });
        awaiting.delete(key);
      }
      for (const e of claims) {
        const key = s.store.keyOf(e) as string;
        claimedOnce.add(key);
        startSettle(key, since);
      }
      world.sync();
    }
    judge(s);
    for (const { key, stays } of handed) keepHanded(key, stays);
  }

  const tell = (): void => {
    for (const fn of [...listeners]) fn();
  };

  /** WO-5 (2026-11-27): what this desktop keeps for `key`: fieldd's last word, this window's writes in flight over it. */
  const keptNow = (key: string): ObjectHomeEntry | undefined => {
    const said = kept.get(key);
    const writing = inFlight.get(key);
    if (writing === undefined) return said;
    const props: Record<string, unknown> = { ...(said?.props ?? {}) };
    for (const [name, value] of Object.entries(writing.props))
      if (value === null) delete props[name];
      else props[name] = value;
    return { ...(said ?? { key, version: 0 }), key, props };
  };

  const keepHere = async (key: string, patch: Readonly<Record<string, unknown>>): Promise<void> => {
    if (stateOf(key) !== "here") throw new Error(NOT_KEPT_HERE);
    writes += 1;
    const n = writes;
    inFlight.set(key, { props: { ...(inFlight.get(key)?.props ?? {}), ...patch }, n });
    tell();
    try {
      const { entry } = await door.set({ docId, key, patch: { ...patch } });
      // fieldd's answer stands until its next frame (never over a newer word of its own)
      if (entry !== null && entry.version > (kept.get(key)?.version ?? 0)) kept.set(key, entry);
    } finally {
      if (inFlight.get(key)?.n === n) inFlight.delete(key);
      tell();
    }
  };

  /** WO-5: what a host's maker handed over, sent once its stamp is written; one fieldd refuses is lost, never put on the
   * board (the object then starts as a new one does here) */
  const keepHanded = (key: string, stays: Readonly<Record<string, unknown>>): void => {
    void keepHere(key, stays).catch(() => undefined);
  };

  if (session !== undefined) {
    offs.push(session.store.subscribeOutbound(() => queue("local")));
    offs.push(session.subscribeRemote(() => queue("other")));
  }
  let offFrames: (() => void) | undefined;
  /** WO-4: what fieldd last said this desktop keeps, by key and version: a frame that moved it is told to listeners */
  let keptSaid = "";
  door
    .subscribe(docId, (frame) => {
      device = frame.device;
      kept.clear();
      for (const entry of frame.entries) kept.set(entry.key, entry);
      keptKnown = true;
      queue("other");
      const said = JSON.stringify([frame.device, frame.entries.map((e) => [e.key, e.version])]);
      if (said !== keptSaid) {
        keptSaid = said;
        tell();
      }
    })
    .then(
      (off) => {
        if (disposed) off();
        else offFrames = off;
      },
      () => undefined, // fieldd away: the desktop is not known, so nothing is stamped or claimed, and nothing runs
    );
  queue("other");

  const stateOf = (key: string): HomeState | undefined => {
    const known = states.get(key);
    if (known !== undefined) return known;
    // a key no scan has judged yet: an object of a where-made kind is settling, never here by default
    const s = engine.docs.current();
    const e = s?.store.resolve(key as never) as Entity | undefined;
    const type = e === undefined ? undefined : typeOfEntity(world, e);
    return type !== undefined && whereMade(type) !== undefined ? "settling" : undefined;
  };

  return {
    engine,
    docId,
    stateOf,
    refusal: (key) => {
      switch (stateOf(key)) {
        case "elsewhere":
          return "WO-2: the object lives on another desktop";
        case "settling":
          return "WO-2: where the object lives is not settled yet";
        case "unhomed":
          return "WO-2: the object has no home on this desktop";
        default:
          return undefined;
      }
    },
    madeHere: (e, stays) => {
      const s = live();
      if (s === undefined || s.readOnly) return;
      if (world.get(e, PrefabId) === undefined) world.sync();
      const type = typeOfEntity(world, e);
      const key = s.store.keyOf(e) as string | undefined;
      if (type === undefined || whereMade(type) === undefined || key === undefined) return;
      seen.add(key);
      const handing =
        stays !== undefined && Object.keys(stays).length > 0 ? { ...stays } : undefined;
      if (homeOf(world, e) !== undefined) {
        if (handing !== undefined) keepHanded(key, handing);
        return;
      }
      if (device === undefined) {
        awaiting.set(key, { clears: false, ...(handing === undefined ? {} : { stays: handing }) });
        return;
      }
      write(s, [{ e, clears: false }], []);
      world.sync();
      judge(s);
      if (handing !== undefined) keepHanded(key, handing);
    },
    device: () => device,
    kept: keptNow,
    homeOf: (key) => {
      const s = live();
      const e = s?.store.resolve(key as never) as Entity | undefined;
      return e === undefined || !world.isAlive(e) ? undefined : homeOf(world, e);
    },
    keep: keepHere,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose: () => {
      disposed = true;
      for (const off of offs.splice(0)) off();
      offFrames?.();
      listeners.clear();
    },
  };
}

// ── the mounted desk's homes, as the live gate and the host's makers read them ──────────────────────────────────────

let current: DeskHomes | null = null;
/** WO-4 (2026-11-27): the held homes' own changes, followed while they are held */
let offCurrent: (() => void) | null = null;
const watchers = new Set<() => void>();
const tellWatchers = (): void => {
  for (const fn of [...watchers]) fn();
};

/** Hold `homes` as the mounted desk's; the returned undo lets it go (only if it is still the one held). */
export function publishHomes(homes: DeskHomes): () => void {
  offCurrent?.();
  current = homes;
  offCurrent = homes.subscribe(tellWatchers);
  tellWatchers();
  return () => {
    if (current !== homes) return;
    offCurrent?.();
    offCurrent = null;
    current = null;
    tellWatchers();
  };
}

/** The homes of the desk `engine` draws, or null: none started for it. */
export function homesFor(engine: CanvasEngine): DeskHomes | null {
  return current !== null && current.engine === engine ? current : null;
}

/** WO-4 (2026-11-27): told when the mounted desk's homes start or go, and at each change of theirs (where an object
 * lives, what this desktop keeps): the bar's facts, the kinds' `DESK_HOMES`. Returns the unsubscribe. */
export function subscribeHomes(fn: () => void): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}
