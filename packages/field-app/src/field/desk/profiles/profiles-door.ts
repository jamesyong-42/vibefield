import { type CanvasEngine, type Entity, PrefabId } from "@vibecook/ice";
import { BROWSER_DESK_PROFILE_REF, BROWSER_PROFILE_PROP } from "@vibefield/contracts";
import type {
  BrowserProfileChoice,
  BrowserProfiles,
  BrowserProfileTaken,
} from "@vibefield/plugin-sdk/desk";
import { nextLight, takenBy } from "../../../frame/plugins/plugins-host-rows";
import { BROWSER_ROW_WORDS } from "../../../frame/plugins/plugins-words";
import type { FieldBrowserProfilesHost } from "../../../host";
import { storedProfileOf } from "./pane-profile";
import type { WindowProfilesState } from "./window-profiles";

// BP-S5b (2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list", "The bar's cell"; BP-D16 A with both doors,
// BP-D17 B, BP-D18 A) — THE SWITCH, lent to the browser kind under the SDK's `BROWSER_PROFILES`: this Mac's profiles to
// choose from (Default first), the one each pane opens in, and the person's switch. A switch writes the pane's kept
// `profile` in this desktop's store (WO-3's door, a window's token: an agent's is refused there), NEVER the board — so it
// is no transaction and no undo step (⌘Z never reaches it: switch back) — then tells main the profile used last (a new
// pane starts in it). New browser profile… makes one through main's door (the next free light, its name checked against
// the list as the Browser's rows check it) and switches the pane to it. Refusals are said in the form's words, never an
// error's text. A run's pane and one that lives on another desktop are none of the person's here: nothing is offered for
// them and nothing is written.
// BP mend 3 (2026-11-28): a profile this door made may be chosen for another pane before main's change reaches the window
// (New browser profile… over several panes: each of them opens in it), until the list says it was deleted.
// BP mend 4 (2026-11-29; H4): a switch fieldd refuses keeps the page it left. The kept profile moves at once (the homes'
// write in flight reads as kept), so the kind opens a face of the new profile at once; the page it left is held in the
// pool's grace until fieldd's word, let go once it is kept, and re-held by the face of the old profile when it is not.
// BP mend 2 (2026-11-28; §8 "Its list"): Browser settings… opens the Browser's page in Plugins…, never Settings. The page
// is the one of the plugin whose kind the pane is, as the window's registry names it (`ownerOf`), so the host spells no
// plugin's id; it opens through the frame's one way into Plugins… (`openPage`, ChromeLayer's `openPlugins`).

export interface ProfilesDoorDeps {
  readonly engine: CanvasEngine;
  /** This Mac's list as the window holds it, and its moves. */
  readonly list: () => WindowProfilesState;
  readonly onList: (fn: () => void) => () => void;
  /** Where objects live and what this desktop keeps moved (a switch among them). */
  readonly onHomes: (fn: () => void) => () => void;
  readonly livesHere: (key: string) => boolean;
  readonly runOf: (key: string) => { readonly is: string };
  /** What this desktop keeps for `key`, merged (WO-4's `setHomeProps`): rejects where it does not live here. */
  readonly keep: (key: string, patch: Readonly<Record<string, unknown>>) => Promise<void>;
  /** Main's door (none in a harness). */
  readonly main: FieldBrowserProfilesHost | undefined;
  /** BP mend 4 (H4): the desk's live pages hold the page pane `key` stands in until the switch is kept, and are told
   * whether it was (desk-live's `holdLeft`); absent: nothing is held. */
  readonly holdLeft?: (key: string) => (kept: boolean) => void;
  /** The badge's list, opened by the host (the window's own menu). */
  readonly openList?: BrowserProfiles["openList"];
  /** BP mend 2: the plugin that contributes an object type (the window's registry), for Browser settings…'s page. */
  readonly ownerOf?: (type: string) => string | undefined;
  /** BP mend 2: open Plugins… on a plugin's page (the frame's door); false: nothing opened. With `ownerOf`, the door
   * offers Browser settings…; without both it offers none. */
  readonly openPage?: (plugin: string) => boolean;
}

/** BP mend 2: Browser settings…'s page for pane `key`: the plugin whose kind it is, or none (no such object, a kind no
 * plugin contributes). */
export function settingsPageOf(
  engine: CanvasEngine,
  ownerOf: (type: string) => string | undefined,
  key: string,
): string | undefined {
  const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
  if (e === undefined || !engine.world.isAlive(e)) return undefined;
  const type = engine.world.get(e, PrefabId)?.id;
  return typeof type === "string" ? ownerOf(type) : undefined;
}

const refused = (said: string): BrowserProfileTaken => ({ is: "refused", said });

export function browserProfilesDoor(deps: ProfilesDoorDeps): BrowserProfiles {
  const { ownerOf, openPage } = deps;
  /** The profiles this door made: choosable before the window's list hears of them. */
  const made = new Set<string>();
  const choosable = (id: string): boolean => {
    const now = deps.list();
    if (now.is !== "listed") return false;
    if (id === BROWSER_DESK_PROFILE_REF || now.list.profiles.some((p) => p.id === id)) {
      made.delete(id);
      return true;
    }
    return made.has(id) && !now.list.removed.includes(id);
  };
  const choices = (): BrowserProfileChoice[] | undefined => {
    const now = deps.list();
    if (now.is !== "listed") return undefined;
    return [
      { id: BROWSER_DESK_PROFILE_REF, name: BROWSER_ROW_WORDS.default, light: null },
      ...now.list.profiles.map((p) => ({ id: p.id, name: p.label, light: p.color })),
    ];
  };
  /** The profile `key` opens in — none of the person's for a run's pane or one that does not live here. */
  const own = (key: string): string | undefined => {
    if (!deps.livesHere(key) || deps.runOf(key).is !== "none") return undefined;
    const stored = storedProfileOf(deps.engine, key);
    if (stored === undefined) return undefined;
    return stored === "" ? BROWSER_DESK_PROFILE_REF : stored;
  };
  /** Keep `id` as `key`'s profile, then tell main it was used last (a lapse there leaves the switch standing). */
  const switchTo = async (key: string, id: string): Promise<BrowserProfileTaken> => {
    // BP mend 4 (2026-11-29; H4): the page it leaves stays until fieldd keeps the switch: one fieldd refuses goes back to
    // that page, never to a fresh one
    const release = deps.holdLeft?.(key);
    try {
      await deps.keep(key, { [BROWSER_PROFILE_PROP]: id });
    } catch {
      release?.(false);
      return refused(BROWSER_ROW_WORDS.saveRefused);
    }
    release?.(true);
    try {
      await deps.main?.setLastUsed({ ref: id });
    } catch {
      // the pane is in it; the next new pane starts in the one main last heard
    }
    return { is: "chosen", id };
  };
  return {
    list: choices,
    own,
    async choose(key, id) {
      if (own(key) === undefined) return refused(BROWSER_ROW_WORDS.saveRefused);
      if (!choosable(id)) return refused(BROWSER_ROW_WORDS.saveRefused);
      return switchTo(key, id);
    },
    async create(key, name) {
      const main = deps.main;
      if (own(key) === undefined || main === undefined)
        return refused(BROWSER_ROW_WORDS.saveRefused);
      let listed: Awaited<ReturnType<FieldBrowserProfilesHost["list"]>>;
      try {
        listed = await main.list();
      } catch {
        return refused(BROWSER_ROW_WORDS.saveRefused);
      }
      if (listed.status !== "listed") return refused(BROWSER_ROW_WORDS.saveRefused);
      const taken = takenBy(listed.list, name, null);
      if (taken !== null) return refused(BROWSER_ROW_WORDS.taken(taken));
      const color = nextLight(listed.list.profiles.map((profile) => profile.color));
      let done: Awaited<ReturnType<FieldBrowserProfilesHost["create"]>>;
      try {
        done = await main.create({ label: name.trim(), color });
      } catch {
        return refused(BROWSER_ROW_WORDS.saveRefused);
      }
      if (done.status !== "done")
        return refused(
          done.reason === "full"
            ? BROWSER_ROW_WORDS.profilesFull
            : done.reason === "taken"
              ? BROWSER_ROW_WORDS.taken(name.trim())
              : BROWSER_ROW_WORDS.saveRefused,
        );
      // (main made it: the window's own list hears of it by main's change, maybe after this answer)
      made.add(done.profile.id);
      return switchTo(key, done.profile.id);
    },
    ...(deps.openList === undefined ? {} : { openList: deps.openList }),
    ...(ownerOf === undefined || openPage === undefined
      ? {}
      : {
          openSettings: (key: string) => {
            const page = settingsPageOf(deps.engine, ownerOf, key);
            return page !== undefined && openPage(page);
          },
        }),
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
