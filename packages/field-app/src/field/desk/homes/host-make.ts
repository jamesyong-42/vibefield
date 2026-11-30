import type { CanvasEngine, Entity } from "@vibecook/ice";
import { type WhereMadeOf, whereMadeOfTypes } from "./home-cell";
import { type StayPut, type StayRefused, splitForMaking } from "./home-props";
import { homesFor } from "./homes";

// THE HOST'S ONE MAKER (WO mend C, 2026-11-30). Every door of the host that makes an object makes it here: an agent's
// place and the undo of its remove (the applier), a link card dropped as a pane, a note or a print laid from a card,
// the bar's comment, Settings' stress row, and the smokes' own door (`__vfFieldSmoke.spawnWidget`). ONE spawn stands
// outside it, the first-run seed's (desk-seed.ts), which hands over nothing that stays and says why there.
//
// WHY ONE. A where-made kind's props that stay (a pane's address, a run's custody, a phone's binding) never go to the
// board: the homes put a making's staying props back to their kind's defaults when they stamp it (homes.ts, "THE
// STAMP"), so a maker that hands ICE's `ops.spawnWidget` a staying prop has it wiped, in silence, a microtask later.
// The makers that knew split their props and handed what stays to `madeHere`, each by hand; the smokes' door did not,
// and every pane a smoke laid at an address stood with none. So the split and the hand-over are one function, and a
// row holds each call of `ops.spawnWidget` in the host's source by file (desk-homes-host-make.test.ts).
//
// A kind that lives everywhere, or a desk with no homes running, is made as before: every prop is the board's.

/** What ICE's spawn takes, its props as a maker was asked for them: travelling and staying together. */
export type MakeAt = Omit<
  NonNullable<Parameters<CanvasEngine["ops"]["spawnWidget"]>[1]>,
  "props"
> & {
  readonly props?: Readonly<Record<string, unknown>>;
};

/** How a maker makes: `put` as `splitForMaking` takes it (a new making, or one put back); `bad` says what a staying
 * prop its kind's schema refuses does: `refuse` (the default) makes nothing, `drop` makes the object without it, as a
 * maker with nobody to refuse to did before this function (a link card's pane then stands at its kind's default). */
export interface MakeHow {
  readonly put?: StayPut;
  readonly bad?: "refuse" | "drop";
  readonly whereMade?: WhereMadeOf;
}

/** A making: the object and what stays for it, or what of the staying props its kind's schema refuses (nothing made). */
export type Made =
  | { readonly ok: true; readonly e: Entity; readonly stays: Readonly<Record<string, unknown>> }
  | {
      readonly ok: false;
      readonly bad: readonly string[];
      readonly refused: readonly StayRefused[];
    };

/**
 * An object of `type` spawned with the props that TRAVEL alone; what stays is answered, not yet handed to anyone. For a
 * maker that stamps the home itself (the undo of a remove that carried one): every other maker calls `makeHere`. A
 * staying prop its kind's schema refuses makes nothing (`ok: false`). ICE's own refusal of a board prop throws, as its
 * spawn does.
 */
export function spawnSplit(
  engine: CanvasEngine,
  type: string,
  at: MakeAt,
  how: MakeHow = {},
): Made {
  const { props, ...where } = at;
  const making = splitForMaking(
    engine,
    type,
    props ?? {},
    how.whereMade ?? whereMadeOfTypes,
    how.put ?? "new",
  );
  if (making.bad.length > 0 && how.bad !== "drop")
    return { ok: false, bad: making.bad, refused: making.refused };
  const e = engine.ops.spawnWidget(type, {
    ...where,
    ...(props === undefined ? {} : { props: making.board }),
  });
  return { ok: true, e, stays: making.stays };
}

/**
 * An object of `type` made on THIS desktop: spawned with what travels, stamped here at once, and what stays handed to
 * this desktop's store (`madeHere`; a kind that lives everywhere stamps nothing and keeps nothing).
 */
export function makeHere(engine: CanvasEngine, type: string, at: MakeAt, how: MakeHow = {}): Made {
  const made = spawnSplit(engine, type, at, how);
  if (made.ok) homesFor(engine)?.madeHere(made.e, made.stays);
  return made;
}
