import type { CanvasEngine, Entity } from "@vibecook/ice";
import type { DeskHomes as KindHomes } from "@vibefield/plugin-sdk/desk";
import { desktopOf, type HomeRoster, windowRoster } from "./home-roster";
import { homesFor, NOT_KEPT_HERE, subscribeHomes } from "./homes";

// WO-4 (2026-11-27) — WHERE OBJECTS LIVE, as the desk lends it to kinds (the SDK's `DESK_HOMES`, the R10 door), over the
// mounted desk's homes (homes.ts) and the window's roster (home-roster.ts). Read at each ask, never held: the homes start
// with the desk's mount (ChromeLayer's `followDeskHomes`), after the layer that lends this was made. Where no homes run
// for the desk (no fieldd yet, a harness), every object lives here, as the live gate reads it then.
//  - `livesHere`: a kind that lives everywhere, or a where-made object whose home is this desktop and has settled. One
//    still settling, one with no home, and one living elsewhere do not.
//  - `homeOf`: the desktop its home names, as the roster names it; null for a kind that lives everywhere, or no home yet.
//    WO-5 (2026-11-27): null too while where it lives is not settled (a claim of this desktop's standing its settle, or
//    this desktop not known yet): the home a settling claim names is this desktop's own, and a kind that drew it as
//    "elsewhere" would name this Mac as the one that runs it.
//  - `homeProps` / `setHomeProps`: what this desktop keeps for it (WO-3's store, through the window's own fieldd), read
//    and written only where it lives: elsewhere, nothing is read, and a write is refused before it is sent.

export function deskHomesService(
  engine: CanvasEngine,
  roster: HomeRoster = windowRoster,
): KindHomes {
  const homes = () => homesFor(engine);
  return {
    livesHere: (key) => {
      const state = homes()?.stateOf(key);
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
