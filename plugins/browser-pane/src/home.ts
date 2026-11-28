// WHERE A PANE LIVES (track WO, WO-5, 2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D1 A and
// WO-D2 A). A pane runs on the desktop that made it (its row's `lives: "where-made"`, manifest.ts). The desk lends
// `DESK_HOMES`: asked by the pane's durable key (`KindHost.keyOf`), it says whether this desktop runs the pane, where it
// lives when not, and the props it keeps here — every prop its `travels` does not name: its address, its run's address,
// its run, its mute and the Custom device's own settings. Those are read from this desktop's store and written there,
// never to the board, so no address reaches a desktop the pane does not live on, and the board's ⌘Z never reaches one.
//  - No homes lent (a Node still, the kind harness, a host older than WO-4), an object no document keys (a tray's
//    specimen), or homes lent but none started for this desk: the pane is its board's props, as before WO-5.
//  - Here: the board's travelling props, and what this desktop keeps over the defaults of the rest.
//  - Elsewhere: its shape alone, the rest at their defaults. It is drawn covered, naming the desktop it lives on (kind.ts).
//  - Waiting: where it lives is not settled yet (no home written, a claim standing its settle, this desktop not known).
//    It is drawn covered, saying so (WO mend A, 2026-11-28; DESIGN.md §9): "Checking where this runs", or "Can't check
//    where this runs" while the desk says it cannot know (fieldd's UNAVAILABLE). Neither its page nor another desktop's
//    name, and nothing of it is written.

import type {
  ActChoice,
  ActChoiceTaken,
  DeskHomeDesktop,
  DeskHomes,
  DeskHomeWait,
  Entity,
  World,
} from "@vibefield/plugin-sdk/desk";
import { PANE_TRAVELS } from "./ids";
import { browserPaneManifest } from "./manifest";

/** Where a pane lives, as its desk says it now. */
export type PaneWhere =
  /** This desktop runs it. `kept`: what it keeps here; undefined, its board's props are its own (no homes for it). */
  | { readonly is: "here"; readonly kept?: Readonly<Record<string, unknown>> }
  /** It lives on another desktop, `desktop` as the roster names it. */
  | { readonly is: "elsewhere"; readonly desktop: DeskHomeDesktop }
  /** Where it lives is not settled yet; `why`, as the desk says it (absent: settling). */
  | { readonly is: "waiting"; readonly why?: DeskHomeWait };

/** A pane whose board props are its own: no homes lent, or none for it. */
export const PANE_ON_ITS_BOARD: PaneWhere = { is: "here" };
const WAITING: PaneWhere = { is: "waiting" };

const ROW = browserPaneManifest.contributes?.objects?.[0];

/** The props a pane keeps on its Mac, each at its default: every prop it declares that `travels` does not name. */
export const PANE_STAYS: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(ROW?.props ?? {})
    .filter(([name]) => !(PANE_TRAVELS as readonly string[]).includes(name))
    .map(([name, spec]) => [name, (spec as { readonly default?: unknown }).default]),
);

/** Does pane prop `name` stay on its Mac? */
export const staysHere = (name: string): boolean => Object.hasOwn(PANE_STAYS, name);

/** Where pane `key` lives, as `homes` says it. None lent, or no key (a specimen): its board's props are its own. */
export function paneWhere(homes: DeskHomes | undefined, key: string | undefined): PaneWhere {
  if (homes === undefined || key === undefined) return PANE_ON_ITS_BOARD;
  if (homes.livesHere(key)) {
    const kept = homes.homeProps(key);
    // lives here but nothing is kept to read: no homes run for this desk, so its board's props are its own
    return kept === undefined ? PANE_ON_ITS_BOARD : { is: "here", kept };
  }
  const desktop = homes.homeOf(key);
  if (desktop !== null) return { is: "elsewhere", desktop };
  const why = homes.waiting?.(key) ?? null;
  return why === null ? WAITING : { is: "waiting", why };
}

/**
 * The props a pane's record reads: its board's, where they are its own; else the board's travelling props, with what this
 * desktop keeps over the defaults of the rest. Where it does not live, none of the rest is read: a board that still
 * carries an address (an older build's, before the desktop it lives on moved it) never reaches the covered face.
 */
export function paneProps(
  board: Readonly<Record<string, unknown>>,
  where: PaneWhere,
): Readonly<Record<string, unknown>> {
  if (where.is === "here" && where.kept === undefined) return board;
  const out: Record<string, unknown> = { ...board, ...PANE_STAYS };
  if (where.is === "here")
    for (const [name, value] of Object.entries(where.kept ?? {}))
      if (staysHere(name)) out[name] = value;
  return out;
}

/** A patch split in two: what the board takes, and what the pane keeps on its Mac. */
export function splitStays(patch: Readonly<Record<string, unknown>>): {
  readonly board: Record<string, unknown>;
  readonly kept: Record<string, unknown>;
} {
  const board: Record<string, unknown> = {};
  const kept: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(patch)) (staysHere(name) ? kept : board)[name] = value;
  return { board, kept };
}

/**
 * How a pane's acts read and keep its props: the Device and Mute acts and the tools in hand are handed the world and the
 * objects, never the desk, so they reach the desk's pane local by its world (the hand registers it, hand.ts).
 */
export interface PaneKeeper {
  /** `e`'s props as its record reads them, from `board` (its board props now). */
  propsOf(e: Entity, board: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
  /** Where what `e` keeps is written: this desktop's `store`; its `board` (no homes for it, as before WO-5); or nowhere,
   * `away`: it does not live here (or where is not settled), and its acts write nothing of it here. */
  keeping(e: Entity): "store" | "board" | "away";
  /**
   * Keep `patch` (props that stay) for `e`. `kept`: written to this desktop's store; `board`: its board's props are its own
   * (no homes for it), so the caller writes them to the board; `refused`: it does not live here, and nothing is written.
   */
  keep(e: Entity, patch: Readonly<Record<string, unknown>>): "kept" | "board" | "refused";
  /** BP-S5b (2026-11-28) — the bar's Browser profile cell over `entities`: its choices now (undefined: none to offer — no
   * profiles lent, the list unread, or one of them a run's pane or one living elsewhere). */
  profileChoices?(entities: readonly Entity[]): ActChoice[] | undefined;
  /** BP-S5b — the person took `taken` for `entities`: each switched to it (New browser profile…: made, then each opened in
   * it). Never a transaction (⌘Z never undoes it). False: nothing asked. */
  chooseProfile?(entities: readonly Entity[], taken: ActChoiceTaken | undefined): boolean;
}

const keepers = new WeakMap<World, PaneKeeper>();

/** The pane keeper of the desk `world` is (none before its hand joined, and none in a still). */
export const keeperOf = (world: World): PaneKeeper | undefined => keepers.get(world);

/** Register (or, with undefined, let go) the pane keeper of the desk `world` is. */
export function setKeeper(world: World, keeper: PaneKeeper | undefined): void {
  if (keeper === undefined) keepers.delete(world);
  else keepers.set(world, keeper);
}
