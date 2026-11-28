import {
  type DocSession,
  type Entity,
  guardedTransaction,
  PrefabId,
  type World,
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
// What it cannot close: a peer's forged update is a peer's word (carried with E7a); a plugin
// that imports bytes straight into the store (`store.applyRemote`, which skips the session's import word) is caught only
// at the next scan, and taken for a peer's word if a session import comes first; a key the host has never seen (a new
// object) is taken as it comes; and while no homes run for the board, nothing is watched.

/** The two host cells of one object, as the document holds them (undefined: no such cell). */
interface HostCells {
  readonly home: unknown;
  readonly mark: unknown;
}

/** The guard's put-back's meta. */
const GUARD_META = { label: "vibefield.home.guard" };

let hostWriting = 0;

/** Run `fn` as one of the host's own writes of its cells (WO mend A4): a local commit sealed inside it is the host's. */
export function asHost<T>(fn: () => T): T {
  hostWriting += 1;
  try {
    return fn();
  } finally {
    hostWriting -= 1;
  }
}

/** What the host last knew of each object's two cells, by the board's store: kept for the session's life, across homes
 * started again in it (a desk remounted), and after an object goes (a redo brings it back with what it held). */
const known = new WeakMap<object, Map<string, HostCells>>();

const same = (a: HostCells, b: HostCells): boolean =>
  sameValue(a.home ?? null, b.home ?? null) && sameValue(a.mark ?? null, b.mark ?? null);

export interface CellGuard {
  /** whether `key`'s cells were written by a local commit that was not the host's, and are not put back yet */
  forged(key: string): boolean;
  /** an object of the board the host meets: what it holds is known from now (one first seen is taken as it comes) */
  know(key: string, e: Entity): void;
  /** put back what was forged (at a scan, outside any commit); answers whether it wrote */
  putBack(): boolean;
  dispose(): void;
}

/** The guard over `session`'s board, for the homes of `world`. */
export function guardCells(session: DocSession, world: World): CellGuard {
  const store = session.store;
  const ledger =
    known.get(store) ??
    (() => {
      const fresh = new Map<string, HostCells>();
      known.set(store, fresh);
      return fresh;
    })();
  /** forged keys, each with what the host last knew of it and what the forge left */
  const forged = new Map<string, { readonly was: HostCells; readonly left: HostCells }>();

  const cellsOf = (e: Entity): HostCells => ({
    home: store.getComponent(e, HomeCell.component),
    mark: store.getComponent(e, MoveMarkCell.component),
  });
  /** `key`'s object as the document holds it now, or undefined where it holds none (gone, or not yet resolved) */
  const present = (key: string): Entity | undefined => {
    const e = store.resolve(key as never) as Entity | undefined;
    return e !== undefined && store.getComponent(e, PrefabId) !== undefined ? e : undefined;
  };

  const offLocal = store.subscribeOutbound(() => {
    if (hostWriting > 0) {
      // the host's own write: what it wrote is known (a put-back of a forge ends it). A forge it did not write over
      // stays one: a host write of another object never takes it in
      for (const key of ledger.keys()) {
        const e = present(key);
        if (e === undefined) continue;
        const now = cellsOf(e);
        const forge = forged.get(key);
        if (forge !== undefined && same(now, forge.left)) continue;
        forged.delete(key);
        ledger.set(key, now);
      }
      return;
    }
    // anyone else's local commit: a change it made to a known object's cells is a forge
    for (const [key, was] of ledger) {
      if (forged.has(key)) continue;
      const e = present(key);
      if (e === undefined) continue; // gone (a removal, an undo of a making): nothing to put back
      const now = cellsOf(e);
      if (!same(now, was)) forged.set(key, { was, left: now });
    }
  });
  const offRemote = session.subscribeRemote(() => {
    // a peer's update: what it changed is its word; a forge it left as it was stays a forge
    for (const key of ledger.keys()) {
      const e = present(key);
      if (e === undefined) continue;
      const now = cellsOf(e);
      const forge = forged.get(key);
      if (forge !== undefined && same(now, forge.left)) continue;
      forged.delete(key);
      ledger.set(key, now);
    }
  });

  const putBack = (): boolean => {
    if (forged.size === 0 || session.readOnly) return false;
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

  return {
    forged: (key) => forged.has(key),
    know: (key, e) => {
      if (ledger.has(key)) return;
      if (store.getComponent(e, PrefabId) === undefined) return;
      ledger.set(key, cellsOf(e));
    },
    putBack,
    dispose: () => {
      offLocal();
      offRemote();
    },
  };
}
