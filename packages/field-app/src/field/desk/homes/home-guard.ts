import {
  type CanvasEngine,
  type DocSession,
  defineQuery,
  type Entity,
  guardedTransaction,
  Not,
  PrefabId,
  Specimen,
} from "@vibecook/ice";
import { HomeCell, MoveMarkCell, sameValue } from "./home-cell";

// WO mend A4, 2026-11-28 (U2) — THE HOST'S OWN CELLS, GUARDED. Every kind's driver, DOM half and menu act is handed the
// world and the docs, and the world lists the host's two cells on every where-made object (the home, the move's mark), so
// a plugin can write both in a transaction of its own; E9's refusal of a host behavior name never comes into it. The
// homes act on what they find (a late loss drops a moved copy; a loss to a claim puts what the move took back on the
// board), so a plugin's forged home could lose the person's address, or put it on the board.
//
// So the homes take a change to either cell only from:
//  - the host's own writes, each made inside `asHost` (the stamp and the claim, META "vibefield.home"; the clear,
//    TIDY_META "vibefield.home.tidy"; the put-back, RESTORE_META "vibefield.home.restore"; the move's clear and mark,
//    "vibefield.home.move"; this guard's put-back, GUARD_META "vibefield.home.guard"; and the applier's home of an agent's
//    undo of a remove, which carries its intent's meta);
//  - a peer's update, imported through the session (`subscribeRemote` fires after each import).
// A local commit of anyone else's (`subscribeOutbound` fires on each sealed local commit, synchronously, inside the
// transaction that seals it) that changed either cell of an object the host knows is PUT BACK, at the next scan, to what
// the host last knew, in a transaction of its own: never read meanwhile (the object reads as one whose home cannot be
// read: nothing is claimed, dropped or put back for it). Put back, not only left unread, so the forged cells never reach
// the board's save, nor a later session, which would take them for the host's.
//
// How a commit's origin is known on ICE 0.23.0: it is not, by any door ICE opens. strata stamps a transaction's `meta` on
// its Loro commit and hands it to its own change batches (`batch.meta`), but no public door lets the host read a local
// commit's meta or origin (`subscribeOutbound` hands bytes; `DurableStore` has no commit observer). What the host knows
// for certain is its own: a host write is one synchronous call, and the outbound for its commit fires inside it, so a
// flag held around the call (`asHost`) tells it from every other local commit. Petition WO-mendA-2 asks ICE for the real
// door (a component guard, or a commit observer that names a commit's meta).
//
// What it cannot close: a peer's forged update is a peer's word (carried with E7a); a key the host has never seen (a new
// object) is taken as it comes.
// *Corrected WO mend A5, 2026-11-28 (b, and the forge before the homes start):* this said a plugin that imports bytes
// straight into the store (`store.applyRemote`, which the world each kind is handed reaches: `world.inbound`) is caught
// only at the next scan and taken for a peer's word if a session import comes first, and that while no homes run for the
// board nothing is watched. Now:
//  - a peer's word is ONLY an import the host makes itself, through `importPeer` (the lane's push, the board's journal at
//    its open, the desk door's hand-in: the window's three importers). An import the guard hears of (the session's
//    import word) that the host did not make is a forge: put back, never acted on;
//  - before each of the host's own writes and imports, the cells are read against what the host last knew, so a change
//    no word of the host's explains (an import straight into the store) is a forge before anything is taken in;
//  - the guard is made at the board's LOAD (use-workspace-session.ts), before any kind is made or can commit, and lives
//    as long as the board's session; the homes use it when they start. It knows every object of the board as it stands
//    then, and those a host import brings, and it puts back each forge it finds itself, whether or not the homes run.
//    *Corrected WO mend A7, 2026-11-29 (N1):* not on a board open read-only, until now: the put-back refused there, and
//    a remount that made the board writable exported the forge as the board's. It puts back there too now (`putBack`),
//    and the store a kind is handed refuses to commit on such a board (kind-docs.ts).
// *Corrected WO mend A6, 2026-11-28 (the world's reach, carried):* this said any other import, "by any door", is a
// forge, and that the guard puts a forge back "in the forge's own task" (riding the forge's save). Neither holds for a
// plugin that imports through the world's reach (`world.inbound[0].store`, its raw document): an import nested inside one
// of the host's own (a listener on the raw document fires within it) is counted as the host's; one that fires no word
// stands unread until the host's next write or import, and a save of the whole document before then carries it into the
// next session, whose guard learns it as the host's. A plugin that reaches world.inbound can still put an address on the
// board, or have it lost after 30 days, until strata makes its binding private (petition WO-mendA-2; carried with M4).

/** The two host cells of one object, as the document holds them (undefined: no such cell). */
interface HostCells {
  readonly home: unknown;
  readonly mark: unknown;
}

/** The guard's put-back's meta. */
const GUARD_META = { label: "vibefield.home.guard" };

let hostWriting = 0;
/** WO mend A5 (b): the host's own imports in progress */
let hostImporting = 0;

/** WO mend A5 (b): each board's guard, by its store, and the guards of the boards open now (asked before each of the
 * host's own writes and imports) */
const guards = new WeakMap<object, CellGuard>();
const watching = new Set<{ readonly check: () => void }>();

/** Before a write or an import of the host's own (the outermost): a change no word of the host's explains is a forge. */
const readFirst = (): void => {
  if (hostWriting > 0 || hostImporting > 0) return;
  for (const guard of [...watching]) guard.check();
};

/** Run `fn` as one of the host's own writes of its cells (WO mend A4): a local commit sealed inside it is the host's. */
export function asHost<T>(fn: () => T): T {
  readFirst();
  hostWriting += 1;
  try {
    return fn();
  } finally {
    hostWriting -= 1;
  }
}

/** WO mend A5, 2026-11-28 (b): import a peer's update into `session` as the host does (the lane's push, the board's
 * journal at its open, the desk door's hand-in): what it changes of the host's cells is that peer's word. Every import
 * the window makes goes through here; one that does not is a forge. */
export function importPeer(session: DocSession, bytes: Uint8Array): void {
  readFirst();
  hostImporting += 1;
  try {
    session.applyRemote(bytes);
  } finally {
    hostImporting -= 1;
  }
}

/** WO mend A6, 2026-11-28 (F6): end the guard of `session`'s board with the board, as the window closes it (no guard,
 * nothing to end). */
export function endGuard(session: DocSession | undefined): void {
  if (session !== undefined) guards.get(session.store)?.dispose();
}

/** WO mend A6 (F6): how many boards' guards watch now: one for each board the window has open. */
export function guardsWatching(): number {
  return watching.size;
}

/** What the host last knew of each object's two cells, by the board's store: kept for the session's life, across homes
 * started again in it (a desk remounted), and after an object goes (a redo brings it back with what it held). */
const known = new WeakMap<object, Map<string, HostCells>>();

const sameCell = (a: unknown, b: unknown): boolean => sameValue(a ?? null, b ?? null);
const same = (a: HostCells, b: HostCells): boolean =>
  sameCell(a.home, b.home) && sameCell(a.mark, b.mark);

const objectsQ = defineQuery([PrefabId, Not(Specimen)]);

export interface CellGuard {
  /** whether `key`'s cells were written by a commit or an import that was not the host's, and are not put back yet */
  forged(key: string): boolean;
  /** an object of the board the host meets: what it holds is known from now (one first seen is taken as it comes) */
  know(key: string, e: Entity): void;
  /** WO mend A5 (b): read the cells against what the host last knew; a change none of its words explains is a forge */
  check(): void;
  /** put back what was forged (at a scan, outside any commit); answers whether it wrote */
  putBack(): boolean;
  dispose(): void;
}

/** The guard over `session`'s board in `engine`: one per board, made at its load (or by the homes, where none was). */
export function guardCells(engine: CanvasEngine, session: DocSession): CellGuard {
  const store = session.store;
  const had = guards.get(store);
  if (had !== undefined) return had;
  const world = engine.world;
  const ledger =
    known.get(store) ??
    (() => {
      const fresh = new Map<string, HostCells>();
      known.set(store, fresh);
      return fresh;
    })();
  /** forged keys, each with what the host last knew of it and what the forge left */
  const forged = new Map<string, { readonly was: HostCells; readonly left: HostCells }>();
  let ended = false;
  let backSoon = false;
  let learnSoon = false;

  const cellsOf = (e: Entity): HostCells => ({
    home: store.getComponent(e, HomeCell.component),
    mark: store.getComponent(e, MoveMarkCell.component),
  });
  /** `key`'s object as the document holds it now, or undefined where it holds none (gone, or not yet resolved) */
  const present = (key: string): Entity | undefined => {
    const e = store.resolve(key as never) as Entity | undefined;
    return e !== undefined && store.getComponent(e, PrefabId) !== undefined ? e : undefined;
  };
  /** every object of the board, known as it stands now (one known already keeps what was known) */
  const learn = (): void => {
    world.sync();
    world.query(objectsQ).each((batch) => {
      for (const row of batch) {
        const e = batch.entity(row);
        const key = store.keyOf(e) as string | undefined;
        if (key !== undefined && !ledger.has(key)) ledger.set(key, cellsOf(e));
      }
    });
  };
  /** what a host write or a host import left is the host's word; a forge it left as it was stays a forge. WO mend A6,
   * 2026-11-28 (F1): CELL BY CELL. A forged cell still as the forge left it keeps its forge, and what the host knew of it,
   * when the host's word changes only the object's other cell (a peer's mark over a forged home): taken as a pair, the
   * forged home was taken in with the peer's mark. */
  const takeIn = (): void => {
    for (const key of ledger.keys()) {
      const e = present(key);
      if (e === undefined) continue;
      const now = cellsOf(e);
      const forge = forged.get(key);
      if (forge === undefined) {
        ledger.set(key, now);
        continue;
      }
      // a cell the forge changed, and that is still as it left it, stays forged; any other is the host's word now
      const stands = (cell: keyof HostCells): boolean =>
        !sameCell(forge.left[cell], forge.was[cell]) && sameCell(now[cell], forge.left[cell]);
      const home = stands("home");
      const mark = stands("mark");
      const was: HostCells = {
        home: home ? forge.was.home : now.home,
        mark: mark ? forge.was.mark : now.mark,
      };
      ledger.set(key, was);
      if (home || mark) forged.set(key, { was, left: now });
      else forged.delete(key);
    }
  };
  /** each known object whose cells changed with no word of the host's: a forge, put back in this task */
  const markForged = (): void => {
    let found = false;
    for (const [key, was] of ledger) {
      if (forged.has(key)) continue;
      const e = present(key);
      if (e === undefined) continue; // gone (a removal, an undo of a making): nothing to put back
      const now = cellsOf(e);
      if (same(now, was)) continue;
      forged.set(key, { was, left: now });
      found = true;
    }
    if (found && !backSoon) {
      backSoon = true;
      queueMicrotask(() => {
        backSoon = false;
        if (!ended) putBack();
      });
    }
  };
  /** the board's session is still the one open (a closed or replaced one is no longer watched) */
  const open = (): boolean => {
    try {
      return engine.docs.current() === session;
    } catch {
      return false;
    }
  };

  const offLocal = store.subscribeOutbound(() => {
    if (hostWriting > 0) takeIn();
    else markForged(); // anyone else's local commit
  });
  const offRemote = session.subscribeRemote(() => {
    if (hostImporting === 0) {
      // WO mend A5 (b): an import the host did not make itself is no peer's word
      markForged();
      return;
    }
    takeIn();
    // what the import brought is known from now, in this task
    if (learnSoon) return;
    learnSoon = true;
    queueMicrotask(() => {
      learnSoon = false;
      if (!ended && open()) learn();
    });
  });

  /** WO mend A7, 2026-11-29 (N1): on a read-only board too. The version gate keeps ICE's and the homes' writes off a
   * board this build may not write; the put-back writes nothing of its own, only the host's two cells back to what it
   * last knew, so a forge some route left there never reaches the remount's export as the board's. */
  const putBack = (): boolean => {
    if (forged.size === 0 || !open()) return false;
    world.sync();
    const back = [...forged].flatMap(([key, { was }]) => {
      const e = present(key);
      return e === undefined || !world.isAlive(e) ? [] : [{ e, was }];
    });
    if (back.length === 0) return false;
    asHost(() =>
      guardedTransaction(
        store,
        world,
        (tx) => {
          for (const { e, was } of back)
            for (const [component, value] of [
              [HomeCell.component, was.home],
              [MoveMarkCell.component, was.mark],
            ] as const) {
              const there = world.get(e, component as never) !== undefined;
              if (value === undefined) {
                if (there) tx.removeComponent(e, component as never);
              } else if (there) tx.edit(e).set(component as never, value as never);
              else tx.addComponent(e, component as never, value as never);
            }
        },
        { undoable: false, meta: GUARD_META },
      ),
    );
    world.sync();
    return true;
  };

  const dispose = (): void => {
    if (ended) return;
    ended = true;
    offLocal();
    offRemote();
    watching.delete(watcher);
    guards.delete(store);
  };
  const watcher = {
    check: (): void => {
      if (ended) return;
      if (!open()) {
        dispose();
        return;
      }
      try {
        markForged();
      } catch {
        dispose();
      }
    },
  };
  watching.add(watcher);
  learn();

  const guard: CellGuard = {
    forged: (key) => forged.has(key),
    know: (key, e) => {
      if (ledger.has(key)) return;
      if (store.getComponent(e, PrefabId) === undefined) return;
      ledger.set(key, cellsOf(e));
    },
    check: watcher.check,
    putBack,
    dispose,
  };
  guards.set(store, guard);
  return guard;
}
