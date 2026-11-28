import { type CanvasEngine, type Entity, guardedTransaction, type WidgetType } from "@vibecook/ice";
import {
  boardTake,
  clearStays,
  homeOf,
  staysAway,
  staysOf,
  staysOnBoard,
  typeOfEntity,
  type WhereMadeOf,
  whereMadeOfTypes,
  writeMoveMark,
} from "./home-cell";
import type { HomeDoor } from "./home-door";
import { asHost } from "./home-guard";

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
//
// WO mend A, 2026-11-28 (A1, A9) — no interleaving of two claims loses a staying value:
//  - a clear that changes the board writes the move's mark (home-cell.ts `MoveMarkCell`), `moved` by this desktop, in
//    the same transaction;
//  - a move that finds ANOTHER desktop's `moved` mark on the board keeps nothing (`waiting`): the board's staying props
//    are that desktop's clear, never the object's values, and that desktop, whose claim lost, puts them back (homes.ts);
//    the homes run the move again when the board changes;
//  - the store's write patches only the props the store does not hold yet: a write made here while the move waited (a
//    navigation) is newer than the board's value, and is never put back over by it;
//  - it keeps beside its mark what it took (`took`), the board's own staying values as it read them, once: a desktop
//    whose claim then lost late puts back these alone (homes.ts).
// The homes run it (homes.ts `tidy`) on the desktop the object lives on, at each scan until it has moved.
// WO mend A2, 2026-11-28: a mark is read against the board's values (R1, home-cell.ts `markOn`), and the home is read
// again before the clear (R2): a move whose object went to another desktop meanwhile clears nothing.
// WO mend A4, 2026-11-28 (V1, V3): under a put-back or its own clear the move never waits: it leaves out a split name and
// an uncovered one at its default (home-cell.ts `boardTake`), keeps the rest, and its mark speaks only of what this
// desktop's store holds, so the loser that holds a name left out reads it as its own to supply before it drops.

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
 * board this window may not write; `waiting` (WO mend A): another desktop's move left the board's staying props at their
 * defaults, so nothing is kept as moved until that desktop puts them back. */
export type MoveOutcome = "moved" | "nothing" | "waiting";

/** WO mend A4 (V1, V3): the staying names of a kind not in `holds` (a mark leaves them unspoken). */
export function notHeld(
  widget: WidgetType,
  travels: readonly string[],
  holds: ReadonlySet<string>,
): ReadonlySet<string> {
  const out = new Set<string>();
  for (const { names } of staysOf(widget, travels))
    for (const name of names) if (!holds.has(name)) out.add(name);
  return out;
}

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
  // fieldd's word names this desktop: the mark this move writes, and the one it reads as another's
  const self = kept.device;
  /** WO mend A4 (V1, V3): the staying names this desktop's store holds once the move lands: its mark speaks of those */
  const holds = new Set(Object.keys(kept.entry?.props ?? {}));
  if (kept.entry?.moved !== true) {
    // the board as it stands after the wait
    const read = now();
    if (read === undefined) return "nothing";
    // WO mend A2 (R1): only values no move has spoken of, a put-back that stands, or this desktop's own clear are kept as
    // the object's: another desktop's clear still standing, a split, and a mark this build cannot read, wait (read name by
    // name: WO mend A3, T1, T2)
    const decided = boardTake(world, read.e, read.widget, read.travels, self);
    if (!decided.take) return "waiting";
    // WO mend A4 (V1, V3): a name left out is neither kept nor named in the mark: the loser that holds it supplies it
    const values = Object.fromEntries(
      Object.entries(staysOnBoard(world, read.e, read.widget, read.travels)).filter(
        ([name]) => !decided.leaveOut.has(name),
      ),
    );
    for (const name of Object.keys(values)) holds.add(name);
    const held = kept.entry?.props ?? {};
    const patch: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(values))
      if (!Object.hasOwn(held, name)) patch[name] = value;
    // what it took is kept beside its mark, once: the board's own values, before the claim (a late loss puts back these)
    await door.set({ docId, key, patch, moved: true, took: values });
  }
  deps.between?.();
  const after = now();
  if (after === undefined) return "nothing";
  // WO mend A2 (R2): the object may have gone to another desktop while the store's half was out (a late loss): its board
  // keeps the values, for the desktop it lives on to move, and nothing is cleared
  if (homeOf(world, after.e)?.device !== self) return "waiting";
  // the mark goes with a clear that changes the board, and only then: a board this move found at its defaults says
  // nothing of who moved
  // WO mend A4, 2026-11-28 (U2): the host's own write of its cells (home-guard.ts)
  if (staysAway(world, after.e, after.widget, after.travels))
    asHost(() =>
      guardedTransaction(
        session.store,
        world,
        (tx) => {
          const written = clearStays(tx, world, after.e, after.widget, after.travels);
          writeMoveMark(
            tx,
            world,
            after.e,
            after.widget,
            after.travels,
            { device: self, how: "moved" },
            written,
            notHeld(after.widget, after.travels, holds),
          );
        },
        { undoable: false, meta: { label: "vibefield.home.move" } },
      ),
    );
  world.sync();
  return "moved";
}
