// WHERE A PHONE LIVES (track WO, WO-5, 2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D1 A and
// WO-D2 A). An iOS Simulator runs on the desktop that made it (its row's `lives: "where-made"`, manifest.ts). The desk
// lends `DESK_HOMES`: asked by the phone's durable key (`KindHost.keyOf`), it says whether this desktop runs the phone,
// where it lives when not, and what it keeps here: its simulator binding, the one prop its `travels` does not name. The
// binding is read from this desktop's store and written there, never to the board, so no device of this Mac's reaches a
// desktop the phone does not live on.
//  - No homes lent (a Node still, the kind harness, a host older than WO-4), a phone no document keys (a tray's
//    specimen), or homes lent but none run for this desk: its board's props are its own, as before WO-5.
//  - Here: its model and its finish from the board, its binding from this desktop's store (none kept: unbound).
//  - Elsewhere: its model and its finish alone, unbound. It is drawn covered, naming the desktop it lives on (kind.ts).
//  - Waiting: where it lives is not settled yet. Unbound, its screen off, saying nothing.

import type { DeskHomeDesktop, DeskHomes, DeskHomeWait } from "@vibefield/plugin-sdk/desk";
import { SIMULATOR_TRAVELS } from "./ids";
import { simulatorManifest } from "./manifest";

/** Where a phone lives, as its desk says it now. */
export type PhoneWhere =
  /** This desktop runs it. `kept`: what it keeps here; undefined, its board's props are its own (no homes for it). */
  | { readonly is: "here"; readonly kept?: Readonly<Record<string, unknown>> }
  /** It lives on another desktop, `desktop` as the roster names it. */
  | { readonly is: "elsewhere"; readonly desktop: DeskHomeDesktop }
  /** Where it lives is not settled yet. */
  | { readonly is: "waiting"; readonly why?: DeskHomeWait };

/** A phone whose board props are its own: no homes lent, or none for it. */
export const PHONE_ON_ITS_BOARD: PhoneWhere = { is: "here" };
const WAITING: PhoneWhere = { is: "waiting" };

const ROW = simulatorManifest.contributes?.objects?.[0];

/** The props a phone keeps on its Mac, each at its default: every prop it declares that `travels` does not name. */
export const PHONE_STAYS: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(ROW?.props ?? {})
    .filter(([name]) => !(SIMULATOR_TRAVELS as readonly string[]).includes(name))
    .map(([name, spec]) => [name, (spec as { readonly default?: unknown }).default]),
);

/** Does phone prop `name` stay on its Mac? */
export const phoneStays = (name: string): boolean => Object.hasOwn(PHONE_STAYS, name);

/** Where phone `key` lives, as `homes` says it. None lent, or no key (a specimen): its board's props are its own. */
export function phoneWhere(homes: DeskHomes | undefined, key: string | undefined): PhoneWhere {
  if (homes === undefined || key === undefined) return PHONE_ON_ITS_BOARD;
  if (homes.livesHere(key)) {
    const kept = homes.homeProps(key);
    // lives here but nothing is kept to read: no homes run for this desk, so its board's props are its own
    return kept === undefined ? PHONE_ON_ITS_BOARD : { is: "here", kept };
  }
  const desktop = homes.homeOf(key);
  if (desktop !== null) return { is: "elsewhere", desktop };
  // WO mend A (2026-11-28): why it waits, as the desk says it (drawn so, kind.ts)
  const why = homes.waiting?.(key) ?? null;
  return why === null ? WAITING : { is: "waiting", why };
}

/**
 * The props a phone's record reads: its board's, where they are its own; else the board's travelling props, with what this
 * desktop keeps over the defaults of the rest. Where it does not live, none of the rest is read: a board that still carries
 * a binding (an older build's, before the desktop it lives on moved it) never reaches the covered face.
 */
export function phoneProps(
  board: Readonly<Record<string, unknown>>,
  where: PhoneWhere,
): Readonly<Record<string, unknown>> {
  if (where.is === "here" && where.kept === undefined) return board;
  const out: Record<string, unknown> = { ...board, ...PHONE_STAYS };
  if (where.is === "here")
    for (const [name, value] of Object.entries(where.kept ?? {}))
      if (phoneStays(name)) out[name] = value;
  return out;
}

/** How a phone's own writers (its settings sheet) read and keep its props. */
export interface PhoneKeeper {
  /** `e`'s props as its record reads them, from `board` (its board props now). */
  propsOf(e: number, board: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
  /** Where what `e` keeps is written: this desktop's `store`; its `board` (no homes for it, as before WO-5); or nowhere,
   * `away`: it does not live here (or where is not settled), and nothing of it is written here. */
  keeping(e: number): "store" | "board" | "away";
  /**
   * Keep `patch` (props that stay) for `e`. `kept`: written to this desktop's store; `board`: its board's props are its own
   * (no homes for it), so the caller writes them to the board; `refused`: it does not live here, and nothing is written.
   */
  keep(e: number, patch: Readonly<Record<string, unknown>>): "kept" | "board" | "refused";
}
