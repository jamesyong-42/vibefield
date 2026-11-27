import { type CanvasEngine, type Entity, guardedTransaction } from "@vibecook/ice";
import {
  clearStays,
  staysAway,
  staysOnBoard,
  typeOfEntity,
  type WhereMadeOf,
  whereMadeOfTypes,
} from "./home-cell";
import type { HomeDoor } from "./home-door";

// WO-3 (2026-11-27) — THE MOVE: an object made before homes carries its private props on the board (its address, its
// run's address, its run, its binding, its settings), and so does every older build's copy of the board. On the desktop
// whose claim on it stood (homes.ts `onStood`), and there alone, those props leave the board for this desktop's per-Mac
// store, once:
//  1. the props that stay (every declared prop its kind's `travels` does not name) are read off the board and written
//     to the store with the move's mark, unless the store marks them moved already;
//  2. then they are put back to their kind's defaults on the board, field by field (home-cell.ts `clearStays`: a cell's
//     travelling fields are copied as they stand, byte for byte), in ONE transaction no undo takes back.
// Run again, it is the same: an interruption after the store's write leaves the mark, so a run again writes nothing
// over the store and clears the board; one before it leaves nothing written, so a run again does both. Its two halves
// are never one atomic act (the store is fieldd's, the board the document's): the order (store first) is what keeps a
// value from being lost between them. A claimed object only: an object made after homes keeps what it was made with
// (an agent's page its run's address) until WO-5's kinds keep those off the board.
//
// What it cannot do: the values a build before the change wrote are in the document's history, and a full export of the
// board keeps its history (Loro keeps every op until a shallow compaction). The move takes them out of the board's state
// and so out of any shallow export; a reader that checks out an older version of a full one finds them still.
//
// It runs only for a where-made kind, and no kind declares one until WO-5, which also makes the kinds read what moved:
// in the product nothing moves before a kind can read the store.

export interface MoveDeps {
  readonly engine: CanvasEngine;
  readonly docId: string;
  readonly key: string;
  readonly door: HomeDoor;
  readonly whereMade?: WhereMadeOf;
  /** between the store's write and the board's clear (a row's interruption) */
  readonly between?: () => void;
}

/** `moved`: the store holds the object's staying props and the board holds none; `nothing`: no such object here, or a
 * board this window may not write. */
export type MoveOutcome = "moved" | "nothing";

export async function moveStays(deps: MoveDeps): Promise<MoveOutcome> {
  const { engine, docId, key, door } = deps;
  const whereMade = deps.whereMade ?? whereMadeOfTypes;
  const world = engine.world;
  const session = engine.docs.current();
  if (session === undefined || session.readOnly) return "nothing";
  /** the object and its kind now: the board may have changed across a wait */
  const now = () => {
    if (engine.docs.current() !== session) return undefined;
    world.sync();
    const e = session.store.resolve(key as never) as Entity | undefined;
    const type = e === undefined ? undefined : typeOfEntity(world, e);
    const widget = type === undefined ? undefined : engine.catalog.widget(type);
    const kind = type === undefined ? undefined : whereMade(type);
    return e === undefined || widget === undefined || kind === undefined
      ? undefined
      : { e, widget, travels: kind.travels };
  };
  const first = now();
  if (first === undefined) return "nothing";
  const kept = await door.get(docId, key);
  if (kept.entry?.moved !== true) {
    const values = staysOnBoard(world, first.e, first.widget, first.travels);
    await door.set({ docId, key, patch: values, moved: true });
  }
  deps.between?.();
  const after = now();
  if (after === undefined) return "nothing";
  if (staysAway(world, after.e, after.widget, after.travels))
    guardedTransaction(
      session.store,
      world,
      (tx) => {
        clearStays(tx, world, after.e, after.widget, after.travels);
      },
      { undoable: false, meta: { label: "vibefield.home.move" } },
    );
  world.sync();
  return "moved";
}
