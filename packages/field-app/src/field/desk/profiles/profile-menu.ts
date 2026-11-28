import { type CameraState, worldToScreen } from "@vibecook/ice/kernel";
import type {
  BrowserProfileBadgeAt,
  BrowserProfiles,
  BrowserProfileTaken,
} from "@vibefield/plugin-sdk/desk";
import { BAR, type ScreenBox, type ViewSize } from "../bar/bar-geometry";

// BP-S5b (2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list"; BP-D16 A) — THE BADGE'S LIST, the window's
// own: a click on a pane's badge opens a solid menu grown from it (§5 "Menus are solid"). Its eyebrow says Open this
// page in; then this Mac's profiles, the current one checked at the row's start; a hairline; New browser profile…, whose
// Name field opens under its row with Create at its end. It grows down from the badge's foot, 6 under it with its start
// 6 before the badge's, or up where it would cross 8 above the line, clamped as the bar grown is, over the stage and never
// over the frame; it closes as a choice's list does (a choice taken, Esc, a press elsewhere, the desk moved). Taking a
// profile is the host's switch (profiles-door.ts): no transaction, no undo step.
// BP mend 2 (2026-11-28): the list's foot is Browser settings…, which opens the Browser's page in Plugins… through the
// host's door (`openSettings`), never Settings; a host that lends no such door offers no row.
//
// This file is the menu's state, its rows and its place — PURE but for the one store. The view is PaneProfileMenu.tsx.

/** The words (§8 "Its list"; §9's for a refusal). */
export const PROFILE_MENU_WORDS = {
  eyebrow: "Open this page in",
  create: "New browser profile…",
  name: "Name",
  make: "Create",
  settings: "Browser settings…",
} as const;

/** The longest name the field takes (the contracts' label bound is the Browser's rows' own). */
export const PROFILE_MENU_NAME_MAX = 40;

/** Its geometry (§8 "Its list", the page's drawing): 6 under the badge, its start 6 before the badge's. */
export const PROFILE_MENU = {
  gap: 6,
  lead: 6,
  minWidth: 220,
} as const;

/** The list as it stands open: whose, grown from where (CSS px of the desk's view), and the door it takes profiles from. */
export interface ProfileMenuOpen {
  readonly key: string;
  readonly badge: ScreenBox;
  /** The desk's view it stands in (CSS px), as the desk last placed its chrome. */
  readonly view: ViewSize;
  readonly door: BrowserProfiles;
}

export interface ProfileMenuStore {
  state(): ProfileMenuOpen | null;
  open(next: ProfileMenuOpen): boolean;
  close(): void;
  subscribe(fn: () => void): () => void;
}

export function createProfileMenu(): ProfileMenuStore {
  let now: ProfileMenuOpen | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const fn of [...listeners]) fn();
  };
  return {
    state: () => now,
    open(next) {
      now = next;
      tell();
      return true;
    },
    close() {
      if (now === null) return;
      now = null;
      tell();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

let shared: ProfileMenuStore | undefined;
/** The window's one badge list. */
export const profileMenu = (): ProfileMenuStore => {
  shared ??= createProfileMenu();
  return shared;
};

/** A badge as the kind says where it stands, on the desk's view: the desk's world through the camera, or the screen. */
export function badgeOnScreen(at: BrowserProfileBadgeAt, camera: CameraState): ScreenBox {
  if (at.on === "screen")
    return {
      x0: at.cx - at.w / 2,
      y0: at.cy - at.h / 2,
      x1: at.cx + at.w / 2,
      y1: at.cy + at.h / 2,
    };
  const { x, y } = worldToScreen(at.cx, at.cy, camera);
  const hw = (at.w * camera.zoom) / 2;
  const hh = (at.h * camera.zoom) / 2;
  return { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh };
}

/** Where the list stands: its top-left, whether it grew up, and the height its rows get (less than theirs: it scrolls). */
export interface ProfileMenuPlace {
  readonly x: number;
  readonly y: number;
  readonly up: boolean;
  readonly height: number;
  readonly scroll: boolean;
}

/** Grown from the badge: down, 6 under its foot, or up where down would cross 8 above the line (the bar grown's
 * reserve), clamped to the sides and the safe top as the bar grown is. */
export function placeProfileMenu(
  badge: ScreenBox,
  size: { readonly width: number; readonly height: number },
  view: ViewSize,
): ProfileMenuPlace {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const x = clamp(badge.x0 - PROFILE_MENU.lead, BAR.sides, view.width - BAR.sides - size.width);
  const down = badge.y1 + PROFILE_MENU.gap;
  const roomDown = view.height - BAR.foot - down;
  const roomUp = badge.y0 - PROFILE_MENU.gap - BAR.safeTop;
  if (size.height <= roomDown) return { x, y: down, up: false, height: size.height, scroll: false };
  if (size.height <= roomUp)
    return {
      x,
      y: badge.y0 - PROFILE_MENU.gap - size.height,
      up: true,
      height: size.height,
      scroll: false,
    };
  const up = roomUp > roomDown;
  const height = Math.max(0, up ? roomUp : roomDown);
  return { x, y: up ? BAR.safeTop : down, up, height, scroll: true };
}

/** One profile row: its id, name, light (none for Default) and whether the pane is in it. */
export interface ProfileMenuRow {
  readonly id: string;
  readonly name: string;
  readonly light: string | null;
  readonly current: boolean;
}

/** The rows now: this Mac's profiles, the pane's own checked — none where the list can't be read or the pane is none of
 * the person's (the list then closes). */
export function profileMenuRows(
  door: Pick<BrowserProfiles, "list" | "own">,
  key: string,
): readonly ProfileMenuRow[] | undefined {
  const own = door.own(key);
  const list = door.list();
  if (own === undefined || list === undefined) return undefined;
  return list.map((profile) => ({
    id: profile.id,
    name: profile.name,
    light: profile.light,
    current: profile.id === own,
  }));
}

/** A row taken: the host's switch (no transaction), its answer the menu's to say or close on. */
export const takeProfile = (open: ProfileMenuOpen, id: string): Promise<BrowserProfileTaken> =>
  open.door.choose(open.key, id);

/** Browser settings… pressed: the host opens the Browser's page in Plugins…. False: it opened nothing (or lends no door). */
export const openBrowserSettings = (open: ProfileMenuOpen): boolean =>
  open.door.openSettings?.(open.key) === true;

/** Create pressed with a name: made through the host and the pane opened in it; an empty name asks nothing. */
export const makeProfile = (
  open: ProfileMenuOpen,
  name: string,
): Promise<BrowserProfileTaken> | undefined =>
  name.trim() === "" ? undefined : open.door.create(open.key, name.trim());
