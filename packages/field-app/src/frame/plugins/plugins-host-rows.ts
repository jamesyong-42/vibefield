import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_COLORS,
  type BrowserDataClearRequest,
  BrowserDataClearResult,
  type BrowserProfileColor,
  BrowserProfileColorSchema,
  BrowserProfileIdSchema,
  type BrowserProfiles,
  type BrowserProfilesRefusal,
  type DesktopBrowserSignIns,
} from "@vibefield/contracts";
import type { FieldBrowserProfilesHost } from "../../host";
import type { ActDoor, HostRows, ListDoor, RowItem, RowOutcome } from "./plugins-rows";
import { BROWSER_ROW_WORDS, SIGN_INS_UNTIL_QUIT } from "./plugins-words";

// THE ROWS THE HOST SERVES (BP-S6, 2026-11-27; DESIGN.md §8 "Its settings", "The Browser's rows"; BP-D19 A, BP-D21 A):
// a plugin's settings row may be served by the host, for a power the plugin holds, by the source it names. The host
// serves one power's today, `surface.browser`'s, over main's door from BP-S3 (`host.browserProfiles`):
//  - `profiles`, a list of this Mac's browser profiles: Default first (the desk's, BP-D10 A), unlit, with Clear data…
//    alone; then each named profile, lit in its light, with Clear data… and Delete…, its name and light its own to
//    change; New browser profile… takes the next free light (§2.11);
//  - `clear-all`, an act: Clear all browsing data, every profile on the list, open or not.
// Main's counts are said and never more (`browser-data.ts` counts each profile on disk it cleared and the open pages it
// reloaded), and each refusal by the act refused, never main's reason or an error's text. Delete… is main's own delete
// door (BP-S7, 2026-11-27): one request takes the profile off the list, clears it at once and ends its open pages, so
// what its ask says is true; the page clears nothing of its own first (BP-S6 cleared, then removed, from here). Nothing
// counts a profile's panes or its sites yet, so no item says a count. BP-1c's honest state is said over the rows.
// Until BP-S6 this was Settings › General's Browsing data card (BP-D4), which went: its clear is these rows.

/** The power the host serves rows for, and its two sources. */
const BROWSER_POWER = "surface.browser";

export function hostRows(
  host: { readonly browserProfiles?: FieldBrowserProfilesHost | undefined },
  signIns?: DesktopBrowserSignIns,
): HostRows {
  const main = host.browserProfiles;
  return {
    list: (power, source) =>
      main !== undefined && power === BROWSER_POWER && source === "profiles"
        ? profilesDoor(main)
        : null,
    act: (power, source) =>
      main !== undefined && power === BROWSER_POWER && source === "clear-all"
        ? clearAllDoor(main)
        : null,
    notice: (power) =>
      power === BROWSER_POWER && signIns === "until-quit" ? SIGN_INS_UNTIL_QUIT : null,
  };
}

/** New browser profile…'s light (§2.11, dealing ‹draft›): the next free one in the order violet, aqua, rose, lime;
 * when all four are worn, the one the fewest profiles wear, first in that order. (BP mend 3: a light this build does not
 * know, a later build's, is worn by none of the four.) */
export function nextLight(worn: readonly string[]): BrowserProfileColor {
  let next: BrowserProfileColor = BROWSER_PROFILE_COLORS[0];
  let fewest = Number.POSITIVE_INFINITY;
  for (const light of BROWSER_PROFILE_COLORS) {
    const wearing = worn.filter((one) => one === light).length;
    if (wearing < fewest) {
      fewest = wearing;
      next = light;
    }
  }
  return next;
}

/** Default, then each named profile, in the list's order. */
function itemsOf(list: BrowserProfiles): RowItem[] {
  return [
    {
      id: BROWSER_DESK_PROFILE_REF,
      name: BROWSER_ROW_WORDS.default,
      light: null,
      line: null,
      acts: ["clear"],
      edits: false,
    },
    ...list.profiles.map(
      (profile): RowItem => ({
        id: profile.id,
        name: profile.label,
        light: profile.color,
        line: null,
        acts: ["clear", "delete"],
        edits: true,
      }),
    ),
  ];
}

/** The name on the list a typed name is, Default's among them, once trimmed and in any case; null for a new one. */
export function takenBy(list: BrowserProfiles, name: string, except: string | null): string | null {
  const typed = name.trim().toLocaleLowerCase();
  const names = [
    BROWSER_ROW_WORDS.default,
    ...list.profiles.filter((profile) => profile.id !== except).map((profile) => profile.label),
  ];
  return names.find((one) => one.toLocaleLowerCase() === typed) ?? null;
}

/** A change sent to main: done, or refused in `words` for a refusal by name or a door that failed — or, for a refusal
 * `by` names (BP-S7: New browser profile…'s `full`), in its own words. */
async function changed(
  request: () => Promise<{ readonly status: string; readonly reason?: string }>,
  words: string,
  by: Partial<Record<BrowserProfilesRefusal, string>> = {},
): Promise<RowOutcome> {
  try {
    const answer = await request();
    if (answer.status === "done") return { kind: "done", said: null };
    const own =
      answer.reason === undefined ? undefined : by[answer.reason as BrowserProfilesRefusal];
    return { kind: "refused", said: own ?? words };
  } catch {
    return { kind: "refused", said: words };
  }
}

/** Main's Clear: its counts, or null for a refusal or a door that failed. */
async function clearing(
  main: FieldBrowserProfilesHost,
  request: BrowserDataClearRequest,
): Promise<BrowserDataClearResult | null> {
  try {
    const counts = BrowserDataClearResult.safeParse(await main.clear(request));
    return counts.success ? counts.data : null;
  } catch {
    return null;
  }
}

function profilesDoor(main: FieldBrowserProfilesHost): ListDoor {
  /** the list as main reads it now; null where it can't (its named failed state, or a door that failed) */
  const listed = async (): Promise<BrowserProfiles | null> => {
    try {
      const answer = await main.list();
      return answer.status === "listed" ? answer.list : null;
    } catch {
      return null;
    }
  };
  const unsaved: RowOutcome = { kind: "refused", said: BROWSER_ROW_WORDS.saveRefused };
  const named = (id: string): boolean => BrowserProfileIdSchema.safeParse(id).success;
  return {
    lights: BROWSER_PROFILE_COLORS,
    async read() {
      const list = await listed();
      return list === null ? { kind: "unread" } : { kind: "items", items: itemsOf(list) };
    },
    async act(item, act) {
      if (act === "clear") {
        const counts = await clearing(main, { profile: item.id });
        if (counts === null) return { kind: "refused", said: BROWSER_ROW_WORDS.clearRefused };
        return {
          kind: "done",
          said:
            counts.profiles === 0
              ? BROWSER_ROW_WORDS.nothing(item.name)
              : BROWSER_ROW_WORDS.cleared(item.name, counts.pages),
        };
      }
      // Delete…: Default is never deleted; a named profile goes by main's delete door, in one request
      const undeleted: RowOutcome = { kind: "refused", said: BROWSER_ROW_WORDS.deleteRefused };
      if (act !== "delete" || !named(item.id)) return undeleted;
      return changed(() => main.delete({ id: item.id }), BROWSER_ROW_WORDS.deleteRefused);
    },
    async add(name) {
      const list = await listed();
      if (list === null) return unsaved;
      const taken = takenBy(list, name, null);
      if (taken !== null) return { kind: "refused", said: BROWSER_ROW_WORDS.taken(taken) };
      const color = nextLight(list.profiles.map((profile) => profile.color));
      // BP-S7 (2026-11-27, the cap): past the most a Mac keeps, main refuses `full`, said in its own words; BP mend 3:
      // and a name another window took meanwhile, main's `taken`, in the name's own
      return changed(
        () => main.create({ label: name.trim(), color }),
        BROWSER_ROW_WORDS.saveRefused,
        { full: BROWSER_ROW_WORDS.profilesFull, taken: BROWSER_ROW_WORDS.taken(name.trim()) },
      );
    },
    async edit(item, change) {
      const list = named(item.id) ? await listed() : null;
      const was = list?.profiles.find((profile) => profile.id === item.id);
      if (list === null || was === undefined) return unsaved;
      const taken = takenBy(list, change.name, item.id);
      if (taken !== null) return { kind: "refused", said: BROWSER_ROW_WORDS.taken(taken) };
      const label = change.name.trim();
      if (label !== was.label) {
        const renamed = await changed(
          () => main.rename({ id: was.id, label }),
          BROWSER_ROW_WORDS.saveRefused,
          { taken: BROWSER_ROW_WORDS.taken(label) },
        );
        if (renamed.kind === "refused") return renamed;
      }
      const light = BrowserProfileColorSchema.safeParse(change.light);
      if (light.success && light.data !== was.color) {
        return changed(
          () => main.recolor({ id: was.id, color: light.data }),
          BROWSER_ROW_WORDS.saveRefused,
        );
      }
      return { kind: "done", said: null };
    },
    onChange: (heard) => main.onChanged(() => heard()),
  };
}

function clearAllDoor(main: FieldBrowserProfilesHost): ActDoor {
  return {
    async act() {
      const counts = await clearing(main, { all: true });
      if (counts === null) return { kind: "refused", said: BROWSER_ROW_WORDS.clearRefused };
      // BP mend 3: what main could not reach is said, never passed off as cleared
      if (counts.unreached === true)
        return { kind: "done", said: BROWSER_ROW_WORDS.clearedReachable(counts.pages) };
      return {
        kind: "done",
        said:
          counts.profiles === 0
            ? BROWSER_ROW_WORDS.nothingAll
            : BROWSER_ROW_WORDS.clearedAll(counts.pages),
      };
    },
  };
}
