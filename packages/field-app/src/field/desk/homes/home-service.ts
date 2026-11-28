import type { CanvasEngine, Entity } from "@vibecook/ice";
import { PAGES_PANE_ADDRESS_PROP, PAGES_PANE_RUN_PROP } from "@vibefield/contracts";
import type { DeskHomeWait, DeskHomes as KindHomes } from "@vibefield/plugin-sdk/desk";
import { getRendererLogger } from "../../../logging";
import { typeOfEntity, type WhereMadeOf, whereMadeOfTypes } from "./home-cell";
import {
  checkStays,
  custodyUnknown,
  keptAsDeclared,
  type StayRefused,
  stayRefusedWords,
} from "./home-props";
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
const READ_ONLY: DeskHomeWait = {
  why: "unavailable",
  service: "objects.home",
  state: "board-read-only",
};
const UNREADABLE: DeskHomeWait = {
  why: "unavailable",
  service: "objects.home",
  state: "home-unreadable",
};
const SETTLING: DeskHomeWait = { why: "settling" };
/** WO mend B2 (2026-11-28): a run's custody prop kept here that no reader can tell (it fails its kind's schema): the
 * object is covered, as a home this build cannot read is, never run as a person's. */
const KEPT_UNREADABLE: DeskHomeWait = {
  why: "unavailable",
  service: "objects.home",
  state: "kept-unreadable",
};

// WO mend B (2026-11-28; B4, B5) — THE HOST'S SERVICE, AND EACH KIND'S VIEW OF IT. What the host's own readers
// and writers hold is the whole service; a kind is handed `forKind(type)` alone (plugin-host/kind-homes.ts), never the
// whole:
//  - its own objects' staying props: `homeProps` and `setHomeProps` of an object of another type answer nothing and refuse;
//  - only names its type declares as staying, each checked against its schema (home-props.ts `checkStays`);
//  - never a run's custody: `agentRun` is the host's alone (set by its pages room), and `runAddress` is written only on a
//    pane that names a run (its page's own moves, `PAGES_PANE_ADDRESS_PROP`), never to make a person's pane a run's.
// Both read what is kept as the kind's schema takes it: a value that fails reads as its default.
// WO mend B2 (2026-11-28):
//  - A run's custody prop that fails is never read as its default (a person's pane): the object is covered, unavailable
//    (`kept-unreadable`), and nothing of it is read or written here until what is kept reads again.
//  - A kind's patch is read once (a copy), so what is checked is what is kept.
//  - A kind's write that is refused is logged by its kind's type, why, and the props it named, never their values: the
//    kind's own catch says nothing (a plugin kind has no log of its own).

/** WO mend B: why a kind's write of what stays is refused. WO mend B3 (2026-11-28): each names the fact, never a label;
 * a refused value of what stays says why for each prop (`stayRefusedWords`). */
export const HOMES_REFUSED = {
  notYours: "that object is not of this kind: nothing of it is kept or read here",
  stays: (refused: readonly StayRefused[]) => stayRefusedWords(refused),
  custody: (name: string) => `${name} is set by VibeField, never by a kind`,
  // WO mend B3, the words by cause (2026-11-28): a run's address is its page's own moves, on a run's pane alone
  runOnly: (name: string) => `${name} is kept only on a pane that names a run`,
  // the desk's homes have not started (no board id yet, a harness): where it lives is not known, not "elsewhere"
  notKnown:
    "where that object lives is not known on this desktop yet: nothing of it is kept until it is",
  noObject: "no object on this board has that key: nothing is kept for it",
  unreadable:
    "what this desktop keeps for that object cannot be read: nothing of it is written until it can",
} as const;

/** WO mend B3, the words (2026-11-28): a write `keep` refused, with the log's word for why and the props each names. */
class KeepRefused extends Error {
  constructor(
    text: string,
    readonly told: readonly { readonly why: string; readonly props?: readonly string[] }[],
  ) {
    super(text);
  }
}

/** The kinds' refused writes already said, so a kind that retries each frame is logged once for each. */
const refusalsTold = new Set<string>();
function tellKeepRefused(type: string, why: string, props: readonly string[]): void {
  const named = props.slice(0, 16);
  const said = `${type}\u0000${why}\u0000${named.join(",")}`;
  if (refusalsTold.has(said)) return;
  if (refusalsTold.size > 256) refusalsTold.clear();
  refusalsTold.add(said);
  getRendererLogger()
    .child({ component: "desk.homes" })
    .warn("renderer.desk.kind_keep_refused", "A kind's write of what stays was refused", {
      type,
      why,
      props: named,
    });
}

/** The host's service: the whole of it, and each kind's view. */
export interface HostHomes extends KindHomes {
  /** What a kind of type `type` is lent under `DESK_HOMES`. */
  forKind(type: string): KindHomes;
}

export function deskHomesService(
  engine: CanvasEngine,
  roster: HomeRoster = windowRoster,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): HostHomes {
  const homes = () => homesFor(engine);
  const typeOfKey = (key: string): string | undefined => {
    const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
    return e === undefined || !engine.world.isAlive(e) ? undefined : typeOfEntity(engine.world, e);
  };
  /** whether `key` names an object of a kind that lives where it is made, on the board open now */
  const madeWhere = (key: string): boolean => {
    const type = typeOfKey(key);
    return type !== undefined && whereMade(type) !== undefined;
  };
  /** what is kept for `key`, as its kind's schema takes it */
  const keptOf = (key: string): Readonly<Record<string, unknown>> | undefined => {
    const h = homes();
    if (h === null || h.stateOf(key) !== "here" || h.device() === undefined) return undefined;
    const type = typeOfKey(key);
    return type === undefined
      ? {}
      : keptAsDeclared(engine, type, h.kept(key)?.props ?? {}, whereMade);
  };
  /** WO mend B2: what is kept for `key` holds a custody prop no reader can tell */
  const unknownHere = (key: string): boolean => {
    const kept = keptOf(key);
    return kept !== undefined && custodyUnknown(kept);
  };
  /** `patch` for `key`, held to its kind's schema; refused, nothing written, where it names what the kind does not keep */
  const keep = async (key: string, patch: Readonly<Record<string, unknown>>): Promise<void> => {
    const h = homes();
    // WO mend B3, the words by cause (2026-11-28): each cause says its own fact, and its own word in the log
    if (h === null) throw new KeepRefused(HOMES_REFUSED.notKnown, [{ why: "not-started" }]);
    const type = typeOfKey(key);
    if (type === undefined) throw new KeepRefused(HOMES_REFUSED.noObject, [{ why: "no-object" }]);
    const state = h.stateOf(key);
    if (state === "elsewhere") throw new KeepRefused(NOT_KEPT_HERE, [{ why: "elsewhere" }]);
    // settling, no home yet, or a home this build cannot read: the homes' own words for it (WO mend A)
    if (state !== undefined && state !== "here")
      throw new KeepRefused(h.refusal(key) ?? HOMES_REFUSED.notKnown, [{ why: state }]);
    if (unknownHere(key)) throw new KeepRefused(HOMES_REFUSED.unreadable, [{ why: "unreadable" }]);
    const { ok, refused } = checkStays(engine, type, patch, whereMade);
    if (refused.length > 0)
      throw new KeepRefused(
        HOMES_REFUSED.stays(refused),
        (["past-bound", "undeclared", "refused"] as const)
          .map((why) => ({
            why,
            props: refused.filter((one) => one.why === why).map((one) => one.name),
          }))
          .filter((one) => one.props.length > 0),
      );
    await h.keep(key, ok);
  };
  const whole: KindHomes = {
    livesHere: (key) => {
      const h = homes();
      // A8: no homes for the desk fails closed for a where-made object
      if (h === null) return !madeWhere(key);
      const state = h.stateOf(key);
      return state === undefined || (state === "here" && !unknownHere(key));
    },
    homeOf: (key) => {
      const h = homes();
      const state = h?.stateOf(key);
      if (h === null || (state !== "here" && state !== "elsewhere")) return null;
      if (state === "here" && unknownHere(key)) return null;
      const home = h.homeOf(key);
      return home === undefined ? null : desktopOf(roster, home.device);
    },
    homeProps: (key) => {
      const kept = keptOf(key);
      return kept === undefined || custodyUnknown(kept) ? undefined : { ...kept };
    },
    waiting: (key) => {
      const h = homes();
      // A8: the desk's homes have not started (they start with its mount, after this was lent; a desk with no board id
      // never starts them): nothing is known, so it is closed, in UNAVAILABLE's words
      if (h === null) return madeWhere(key) ? NO_HOMES : null;
      const unavailable = h.unavailable();
      const state = h.stateOf(key);
      // WO mend A2, 2026-11-28 (R12): a homeless object on a board open read-only here is never claimed: a state that
      // does not end, said as one, never "Checking" forever
      if (state === "unhomed" && h.boardReadOnly()) return READ_ONLY;
      switch (state) {
        case "settling":
        case "unhomed":
          return unavailable === undefined
            ? SETTLING
            : { why: "unavailable", service: unavailable.service, state: unavailable.state };
        case "unreadable":
          return UNREADABLE;
        case "here":
          return unknownHere(key) ? KEPT_UNREADABLE : null;
        default:
          return null;
      }
    },
    setHomeProps: keep,
    subscribe: (fn) => {
      const offHomes = subscribeHomes(fn);
      const offRoster = roster.subscribe(fn);
      return () => {
        offHomes();
        offRoster();
      };
    },
  };
  const forKind = (type: string): KindHomes => ({
    livesHere: whole.livesHere,
    homeOf: whole.homeOf,
    // WO mend A (A7): why it is not run here yet, as the whole says it
    ...(whole.waiting === undefined ? {} : { waiting: whole.waiting }),
    subscribe: whole.subscribe,
    homeProps: (key) => (typeOfKey(key) === type ? whole.homeProps(key) : undefined),
    setHomeProps: async (key, patch) => {
      // WO mend B2: read once, so what is checked is what is kept
      const own: Record<string, unknown> = { ...patch };
      const names = Object.keys(own);
      const refuse = (why: string, text: string): never => {
        tellKeepRefused(type, why, names);
        throw new Error(text);
      };
      const its = typeOfKey(key);
      if (its === undefined) refuse("no-object", HOMES_REFUSED.noObject);
      if (its !== type) refuse("not-yours", HOMES_REFUSED.notYours);
      if (Object.hasOwn(own, PAGES_PANE_RUN_PROP))
        refuse("custody", HOMES_REFUSED.custody(PAGES_PANE_RUN_PROP));
      // a run's address is its page's own moves, on a pane that names a run: never one that makes a person's pane a run's
      if (Object.hasOwn(own, PAGES_PANE_ADDRESS_PROP)) {
        const run = keptOf(key)?.[PAGES_PANE_RUN_PROP];
        if (typeof run !== "string" || run === "")
          refuse("not-a-run", HOMES_REFUSED.runOnly(PAGES_PANE_ADDRESS_PROP));
      }
      try {
        await keep(key, own);
      } catch (cause) {
        // WO mend B3: said by why, each with the props it names; the store's own refusal as not kept
        if (cause instanceof KeepRefused)
          for (const told of cause.told) tellKeepRefused(type, told.why, told.props ?? names);
        else tellKeepRefused(type, "not-kept", names);
        throw cause;
      }
    },
  });
  return { ...whole, forKind };
}

/** Whether this desktop runs the object `entity` is, asked by its durable key in the board open now (the desk's hold):
 * one with no key there is no object of the board's, and lives here as any other does. */
export function livesHereOf(engine: CanvasEngine, homes: KindHomes): (entity: Entity) => boolean {
  return (entity) => {
    const key = engine.docs.current()?.store.keyOf(entity) as string | undefined;
    return key === undefined || homes.livesHere(key);
  };
}
