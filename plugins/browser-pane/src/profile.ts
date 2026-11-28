// A PANE'S BROWSER PROFILE, SWITCHED (track BP, BP-S5b, 2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list",
// "The bar's cell"; §9 "The browser pane's acts"; BP-D16 A with both doors, BP-D17 B) — the bar's Browser profile cell, a
// choice standing before Device on the selection bar and in the tools in hand: this Mac's profiles (the host's
// `BROWSER_PROFILES`), the panes' own marked, Mixed when they stand in different ones, and New browser profile… at the
// foot, which asks for a Name. Taking one switches each pane to it — through the host, which keeps it on the pane's Mac,
// never through the board: there is no transaction here, so ⌘Z never undoes a switch (switch back). A run's pane and
// one living elsewhere are none of the person's: the cell offers nothing over them (a host's `own` undefined).
//
// The badge's list (the host's own solid menu, grown from the badge) offers the same, under "Open this page in".

import type {
  ActChoice,
  BrowserProfiles,
  HeldToolDef,
  MenuActionDef,
} from "@vibefield/plugin-sdk/desk";
import { keeperOf, type PaneKeeper } from "./home";
import { BADGE_PALETTE } from "./theme";

/** The new-profile choice's id: no profile's id is it (theirs are "desk" and `p-…`). */
export const NEW_PROFILE = "new-profile";

/** The longest name New browser profile… takes (DESIGN.md §9, ‹draft›). */
export const PROFILE_NAME_MAX = 40;

/** The cell's words (§9 "The browser pane's acts", BP-D13 A). */
export const PROFILE_WORDS = {
  label: "Browser profile",
  create: "New browser profile…",
  name: "Name",
  /** BP mend 3: a pane's profile this Mac's list does not hold, where its host says no words for it (‹draft›). */
  gone: "Not on this Mac",
} as const;

/** `person` (DESIGN.md §8 "The bar's cell": its glyph as the page drew it, ‹draft›): a head over shoulders, 24 square. */
export const PROFILE_GLYPH = {
  path: "M8 8 A4 4 0 1 0 16 8 A4 4 0 1 0 8 8 M4.5 20.5 A7.5 7.5 0 0 1 19.5 20.5",
};

/** A light's swatch at a row's start: the badge's own dress for it (theme.ts), none for an id this build does not know. */
const swatchOf = (light: string | null): string | undefined =>
  light === null || !Object.hasOwn(BADGE_PALETTE.lights, light)
    ? undefined
    : BADGE_PALETTE.lights[light as keyof typeof BADGE_PALETTE.lights].css;

/**
 * THE CELL'S CHOICES NOW: each of this Mac's profiles (Default first, unlit), its light at the row's start, the one every
 * pane is in marked (none marked while they stand in different ones: the pill says Mixed), then New browser profile…
 * asking for a Name. Undefined — nothing offered — where the list can't be read, or a pane is none of the person's
 * (`owns` holds an undefined: a run's pane, one living elsewhere).
 * BP mend 3 (2026-11-28; DESIGN.md §8 "When its profile is gone"): panes all in ONE profile the list does not hold (deleted,
 * or not on this Mac) are not Mixed: the cell names that state in `gone`'s words (their badge's), marked, at the list's
 * head in a group of its own, and the list offers the others. Taking it switches nothing.
 */
export function profileChoices(
  profiles: Pick<BrowserProfiles, "list">,
  owns: readonly (string | undefined)[],
  gone?: string,
): ActChoice[] | undefined {
  const first = owns[0];
  if (first === undefined || owns.some((own) => own === undefined)) return undefined;
  let list: ReturnType<BrowserProfiles["list"]>;
  try {
    list = profiles.list();
  } catch {
    return undefined;
  }
  if (list === undefined || list.length === 0) return undefined;
  const on = owns.every((own) => own === first) ? first : undefined;
  const rows: ActChoice[] = list.map((profile) => {
    const swatch = swatchOf(profile.light);
    return {
      id: profile.id,
      label: profile.name,
      group: "profiles",
      ...(swatch === undefined ? {} : { swatch }),
      ...(profile.id === on ? { current: true } : {}),
    };
  });
  if (on !== undefined && !list.some((profile) => profile.id === on))
    rows.unshift({ id: on, label: gone ?? PROFILE_WORDS.gone, group: "gone", current: true });
  rows.push({
    id: NEW_PROFILE,
    label: PROFILE_WORDS.create,
    group: "new",
    fields: [
      {
        id: "name",
        label: PROFILE_WORDS.name,
        kind: "text",
        value: "",
        maxLength: PROFILE_NAME_MAX,
      },
    ],
  });
  return rows;
}

/** The pane keeper the act reaches: the kind's local where a context hands it, else its world's (hand.ts registers it). */
const keeperIn = (
  world: Parameters<typeof keeperOf>[0],
  local?: unknown,
): PaneKeeper | undefined =>
  typeof (local as Partial<PaneKeeper> | undefined)?.propsOf === "function"
    ? (local as PaneKeeper)
    : keeperOf(world);

/** Faint and inert where nothing can be offered (a run's pane: ICE keeps no act off one object of its type). */
const inert = { enabled: false } as const;

/** THE SELECTION BAR'S CELL — before Device (`PANE_ACTS`). */
export const PANE_PROFILE_ACT: MenuActionDef = {
  id: "profile",
  label: PROFILE_WORDS.label,
  glyph: PROFILE_GLYPH,
  choices: (c) => keeperIn(c.world, c.local)?.profileChoices?.(c.entities),
  state: (c) =>
    keeperIn(c.world, c.local)?.profileChoices?.(c.entities) === undefined ? inert : undefined,
  // the host's switch, never `api.transact`: ⌘Z never reaches it (BP-D17 B)
  run: (api, taken) => {
    keeperOf(api.world)?.chooseProfile?.(api.entities, taken);
  },
};

/** THE SAME IN HAND — before Device (`PANE_HELD_ACTS`). */
export const PANE_PROFILE_TOOL: HeldToolDef = {
  id: "profile",
  label: PROFILE_WORDS.label,
  kind: "action",
  glyph: PROFILE_GLYPH,
  choices: (c) => keeperIn(c.world, c.local)?.profileChoices?.([c.entity]),
  state: (c) =>
    keeperIn(c.world, c.local)?.profileChoices?.([c.entity]) === undefined ? inert : undefined,
  run: (api, taken) => {
    keeperOf(api.world)?.chooseProfile?.([api.entity], taken);
  },
};
