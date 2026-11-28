import type { CanvasEngine, Entity } from "@vibecook/ice";
import type { DeskHomeWait, DeskHomes as KindHomes } from "@vibefield/plugin-sdk/desk";
import { typeOfEntity, type WhereMadeOf, whereMadeOfTypes } from "./home-cell";
import { desktopOf, type HomeRoster, windowRoster } from "./home-roster";
import { homesFor, NOT_KEPT_HERE, subscribeHomes } from "./homes";

// WO-4 (2026-11-27) — WHERE OBJECTS LIVE, as the desk lends it to kinds (the SDK's `DESK_HOMES`, the R10 door), over the
// mounted desk's homes (homes.ts) and the window's roster (home-roster.ts). Read at each ask, never held: the homes start
// with the desk's mount (ChromeLayer's `followDeskHomes`), after the layer that lends this was made.
// *Corrected WO mend A, 2026-11-28 (A8):* this said that where no homes run for the desk (no fieldd yet, a harness),
// every object lives here. That failed OPEN: a where-made object minted its face from the board, took input and wrote
// what stays back to the board. Where no homes run, an object of a kind that lives where it is made now lives nowhere
// here: it is covered (`waiting`, UNAVAILABLE `objects.home: not-started`), takes no input and writes nothing. A kind that lives everywhere lives
// here, as before. (A kind lent no homes at all, a Node still or the kind harness, reads its board as before.)
//  - `livesHere`: a kind that lives everywhere, or a where-made object whose home is this desktop and has settled. One
//    still settling, one with no home, and one living elsewhere do not.
//  - `homeOf`: the desktop its home names, as the roster names it; null for a kind that lives everywhere, or no home yet.
//    WO-5 (2026-11-27): null too while where it lives is not settled (a claim of this desktop's standing its settle, or
//    this desktop not known yet): the home a settling claim names is this desktop's own, and a kind that drew it as
//    "elsewhere" would name this Mac as the one that runs it.
//  - `homeProps` / `setHomeProps`: what this desktop keeps for it (WO-3's store, through the window's own fieldd), read
//    and written only where it lives: elsewhere, nothing is read, and a write is refused before it is sent.
//  - `waiting` (WO mend A): why a where-made object is not run here while where it lives is not settled: `settling`, or
//    `unavailable` with fieldd's `{service, state}` (it refused to say this desktop's id), a home this build cannot
//    read, or no homes started for the desk.

/** WO mend A (A8): the honest state of a desk whose homes have not started. */
const NO_HOMES: DeskHomeWait = {
  why: "unavailable",
  service: "objects.home",
  state: "not-started",
};
const UNREADABLE: DeskHomeWait = {
  why: "unavailable",
  service: "objects.home",
  state: "home-unreadable",
};
const SETTLING: DeskHomeWait = { why: "settling" };

export function deskHomesService(
  engine: CanvasEngine,
  roster: HomeRoster = windowRoster,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): KindHomes {
  const homes = () => homesFor(engine);
  /** whether `key` names an object of a kind that lives where it is made, on the board open now */
  const madeWhere = (key: string): boolean => {
    const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
    const type =
      e === undefined || !engine.world.isAlive(e) ? undefined : typeOfEntity(engine.world, e);
    return type !== undefined && whereMade(type) !== undefined;
  };
  return {
    livesHere: (key) => {
      const h = homes();
      // A8: no homes for the desk fails closed for a where-made object
      if (h === null) return !madeWhere(key);
      const state = h.stateOf(key);
      return state === undefined || state === "here";
    },
    homeOf: (key) => {
      const h = homes();
      const state = h?.stateOf(key);
      if (h === null || (state !== "here" && state !== "elsewhere")) return null;
      const home = h.homeOf(key);
      return home === undefined ? null : desktopOf(roster, home.device);
    },
    homeProps: (key) => {
      const h = homes();
      if (h === null || h.stateOf(key) !== "here" || h.device() === undefined) return undefined;
      return { ...(h.kept(key)?.props ?? {}) };
    },
    setHomeProps: async (key, patch) => {
      const h = homes();
      if (h === null) throw new Error(NOT_KEPT_HERE);
      await h.keep(key, patch);
    },
    waiting: (key) => {
      const h = homes();
      // A8: the desk's homes have not started (they start with its mount, after this was lent; a desk with no board id
      // never starts them): nothing is known, so it is closed, in UNAVAILABLE's words
      if (h === null) return madeWhere(key) ? NO_HOMES : null;
      const unavailable = h.unavailable();
      switch (h.stateOf(key)) {
        case "settling":
        case "unhomed":
          return unavailable === undefined
            ? SETTLING
            : { why: "unavailable", service: unavailable.service, state: unavailable.state };
        case "unreadable":
          return UNREADABLE;
        default:
          return null;
      }
    },
    subscribe: (fn) => {
      const offHomes = subscribeHomes(fn);
      const offRoster = roster.subscribe(fn);
      return () => {
        offHomes();
        offRoster();
      };
    },
  };
}

/** Whether this desktop runs the object `entity` is, asked by its durable key in the board open now (the desk's hold):
 * one with no key there is no object of the board's, and lives here as any other does. */
export function livesHereOf(engine: CanvasEngine, homes: KindHomes): (entity: Entity) => boolean {
  return (entity) => {
    const key = engine.docs.current()?.store.keyOf(entity) as string | undefined;
    return key === undefined || homes.livesHere(key);
  };
}
