import type { CanvasEngine, Entity } from "@vibecook/ice";
import { PrefabId } from "@vibecook/ice";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PANE_TYPE,
  BROWSER_PROFILE_PROP,
  BrowserProfileIdSchema,
  type BrowserProfileRecord,
  PAGES_PANE_RUN_PROP,
} from "@vibefield/contracts";
import type { PaneBadges } from "@vibefield/plugin-sdk/desk";
import { staysOf, type WhereMadeOf, whereMadeOfTypes } from "../homes/home-cell";
import { propsHere } from "../homes/home-props";
import { homesFor } from "../homes/homes";
import type { WindowProfilesState } from "./window-profiles";

// BP-S4 (2026-11-28; DESIGN.md §8 "A pane's browser profile"; BP-D10 A, BP-D18 A; WO-D2 A) — WHICH BROWSER PROFILE A
// PANE'S PAGES OPEN IN, as the host reads it. The pane keeps the profile's id in a prop that stays on its Mac
// (`BROWSER_PROFILE_PROP`, its kind's `travels` never names it), so it is read where the pane reads it: from this desktop's
// store, never the board. It is read against this Mac's list (window-profiles.ts) FAIL-CLOSED, with three answers and
// never a guess:
//  - `default`: the desk's own profile, Default. A pane that names none ("", one made before profiles existed) is in it,
//    and so is a kind that declares no profile prop;
//  - `listed`: one of this Mac's named profiles, its record as the list says it;
//  - `failed`, by name: the profile was deleted on this Mac (`removed`), this Mac does not list it (`unknown`), or the list
//    can't be read (`unreadable`).
// And while the list has not been heard yet, a named profile is `waiting`: nothing opens in it, and nothing is said. A pane
// whose props cannot be read here (no document, no such object, one that does not live here or not yet) is `waiting` too.
// A run's pane's pages never use a profile (its run's own session): its reading is never asked for a mint (desk-live).

/** Why a pane's profile is no profile its pages may open in. */
export type PaneProfileFailure = "removed" | "unknown" | "unreadable";

export type PaneProfileReading =
  | { readonly is: "default" }
  | { readonly is: "listed"; readonly ref: string; readonly record: BrowserProfileRecord }
  | { readonly is: "failed"; readonly ref: string; readonly why: PaneProfileFailure }
  | { readonly is: "waiting"; readonly ref: string };

export const PROFILE_DEFAULT: PaneProfileReading = { is: "default" };

/** The profile id a reading is of: the desk's for Default; "" for a failure whose stored value is no profile id. */
export const refOf = (reading: PaneProfileReading): string =>
  reading.is === "default" ? BROWSER_DESK_PROFILE_REF : reading.ref;

/** What a pane keeps as its profile, read against this Mac's list. */
export function readProfile(
  stored: string | undefined,
  list: WindowProfilesState,
): PaneProfileReading {
  if (stored === undefined) return { is: "waiting", ref: "" };
  if (stored === "" || stored === BROWSER_DESK_PROFILE_REF) return PROFILE_DEFAULT;
  // a value that is no profile's id (a hand-edited store, an older build's) names no profile this Mac could list
  if (!BrowserProfileIdSchema.safeParse(stored).success)
    return { is: "failed", ref: "", why: "unknown" };
  switch (list.is) {
    case "waiting":
      return { is: "waiting", ref: stored };
    case "unreadable":
      return { is: "failed", ref: stored, why: "unreadable" };
    case "absent":
      // no list on this host (a harness): a named profile is none this Mac keeps
      return { is: "failed", ref: stored, why: "unknown" };
    case "listed": {
      const record = list.list.profiles.find((profile) => profile.id === stored);
      if (record !== undefined) return { is: "listed", ref: stored, record };
      return {
        is: "failed",
        ref: stored,
        why: list.list.removed.includes(stored) ? "removed" : "unknown",
      };
    }
  }
}

/** The object behind `key` on the open board, or undefined: no document, or no such object. */
const entityOf = (engine: CanvasEngine, key: string): Entity | undefined => {
  const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
  return e !== undefined && engine.world.isAlive(e) ? e : undefined;
};

/**
 * The profile id pane `key` keeps, as this desktop reads it (what it keeps here over its kind's defaults; the board's own
 * where no homes run for the desk, as before WO-5): "" for one that names none, for a kind that declares no profile
 * prop, and for any kind but the Browser's own (BP mend 4). Undefined: it cannot be read here — no document, no such object, or one that does not live here (or not yet).
 */
export function storedProfileOf(engine: CanvasEngine, key: string): string | undefined {
  const e = entityOf(engine, key);
  if (e === undefined) return undefined;
  const type = engine.world.get(e, PrefabId)?.id;
  const widget = typeof type === "string" ? engine.catalog.widget(type) : undefined;
  if (widget === undefined) return undefined;
  // BP mend 4 (2026-11-29): the Browser's own kind alone keeps a browser profile; another kind's `profile` is its own
  if (type !== BROWSER_PANE_TYPE) return "";
  const group = widget.groups.find((g) => BROWSER_PROFILE_PROP in g.fields);
  if (group === undefined) return "";
  const cell = engine.world.get(e, group.component) as Record<string, unknown> | undefined;
  if (cell === undefined) return undefined;
  const state = homesFor(engine)?.stateOf(key);
  if (state !== undefined && state !== "here") return undefined;
  const value = (state === undefined ? cell : propsHere(engine, e, cell))[BROWSER_PROFILE_PROP];
  return typeof value === "string" ? value : "";
}

/** The reading of pane `key` on the desk `engine` draws, against `list`. */
export const paneProfileOf = (
  engine: CanvasEngine,
  key: string,
  list: WindowProfilesState,
): PaneProfileReading => readProfile(storedProfileOf(engine, key), list);

/**
 * BP-S4 (BP-D18 A) — A NEW PANE'S PROFILE: what this desktop keeps for an object made here beside what its maker handed
 * over, for a kind that keeps a profile among the props that stay — the one this Mac's list says was used last. Nothing
 * for a run's pane (its maker names its run: its pages never use a profile), for a maker that named one, or while the list
 * can't be read (the pane then names none: Default).
 */
export function profileAtMaking(
  engine: CanvasEngine,
  list: () => WindowProfilesState,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): (
  type: string,
  handed: Readonly<Record<string, unknown>> | undefined,
) => Record<string, unknown> {
  return (type, handed) => {
    // BP mend 4 (2026-11-29): the Browser's own kind alone (another kind's own `profile` is never written here)
    if (type !== BROWSER_PANE_TYPE) return {};
    const kind = whereMade(type);
    const widget = engine.catalog.widget(type);
    if (kind === undefined || widget === undefined) return {};
    const keeps = staysOf(widget, kind.travels).some(({ names }) =>
      names.includes(BROWSER_PROFILE_PROP),
    );
    if (!keeps || handed?.[BROWSER_PROFILE_PROP] !== undefined) return {};
    const run = handed?.[PAGES_PANE_RUN_PROP];
    if (typeof run === "string" && run !== "") return {};
    const now = list();
    return now.is === "listed" ? { [BROWSER_PROFILE_PROP]: now.list.lastUsed } : {};
  };
}

/**
 * BP mend 3 (2026-11-28; DESIGN.md §8 "A pane's browser profile", "When its profile is gone"; §9's words, ‹draft›) — what
 * the badge of a pane whose profile is GONE says: unlit (no light), in words for its state, which agree with its notice's
 * ("This page's browser profile was deleted", "… isn't on this Mac"). Its list offers the others.
 */
export const PROFILE_GONE_WORDS: Readonly<Record<"removed" | "unknown", string>> = {
  removed: "Profile deleted",
  unknown: "Not on this Mac",
};

/** An unlit badge's light: none (the SDK's `PaneBadge.color` "", which no light is). */
export const UNLIT = "";

/**
 * BP-S4 (2026-11-28; DESIGN.md §8 "A pane's browser profile", "When") — THE BADGE EACH PANE WEARS, lent under the SDK's
 * `PANE_BADGES`: its profile's name and light where its pages open in one of this Mac's named profiles. None for Default
 * (and so for every pane while no second profile exists), none for a run's pane (its pages never use a person's profiles:
 * its run's reading, and one that can't be read, wears none), none for a pane that does not live here, and none while this
 * Mac's list can't be read (its face says so, and nothing could be offered). It tells the kind when any may have moved:
 * this Mac's list moved (a profile made, renamed, given another light, deleted) or a pane's kept profile did (a switch).
 * BP mend 3 (2026-11-28): a pane whose profile was deleted, or is one this Mac does not list, wears an UNLIT badge in words
 * for that state (`PROFILE_GONE_WORDS`) — its notice says to open it in another from its badge, so it has one to open.
 */
export function paneBadgesOf(deps: {
  readonly engine: CanvasEngine;
  readonly list: () => WindowProfilesState;
  readonly onList: (fn: () => void) => () => void;
  readonly onHomes: (fn: () => void) => () => void;
  readonly livesHere: (key: string) => boolean;
  readonly runOf: (key: string) => { readonly is: string };
}): PaneBadges {
  return {
    badge(key) {
      if (!deps.livesHere(key) || deps.runOf(key).is !== "none") return undefined;
      const reading = paneProfileOf(deps.engine, key, deps.list());
      if (reading.is === "listed")
        return { text: reading.record.label, color: reading.record.color };
      if (reading.is === "failed" && reading.why !== "unreadable")
        return { text: PROFILE_GONE_WORDS[reading.why], color: UNLIT };
      return undefined;
    },
    changed(listener) {
      const offList = deps.onList(listener);
      const offHomes = deps.onHomes(listener);
      return () => {
        offList();
        offHomes();
      };
    },
  };
}
