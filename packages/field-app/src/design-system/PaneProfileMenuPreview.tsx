import { type ReactElement, useMemo } from "react";
import type { ScreenBox } from "../field/desk/bar/bar-geometry";
import { PaneProfileMenu } from "../field/desk/profiles/PaneProfileMenu";
import {
  createProfileMenu,
  type ProfileMenuOpen,
  type ProfileMenuStore,
} from "../field/desk/profiles/profile-menu";
import { BROWSER_ROW_WORDS } from "../frame/plugins/plugins-words";

// BP mend 2 (2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list"; docs/UI_SYSTEM.md, Catalog fidelity) — THE
// BADGE'S LIST on its plate: the shipping `PaneProfileMenu` over a fixture adapter, never a copy of its markup or CSS. The
// catalog stands in for two things the window supplies. One is the host's `BROWSER_PROFILES` door: this Mac's three
// profiles (Default, unlit, and two named ones with their lights), the pane's own marked, a switch that moves the mark,
// and a way into Plugins… so the list's foot shows. The other is the window's one list, a store whose list stands open on
// the plate and is never closed by it. The rows are read by the product's own `profileMenuRows`, placed by its own
// `placeProfileMenu` from the badge's box in the plate's view, and said in its own words. The pane and its badge are
// stand-ins where the desk draws its own: the badge is the pane's shader's, a lit capsule leading the address. The plate
// binds none of the window's closers and takes no focus.

/** The host's door as the list takes it (the SDK's `BROWSER_PROFILES` shape, read off the list's own type: the catalog
 * reaches another package only through its design-system door), and one of its profiles. */
type ProfilesDoor = ProfileMenuOpen["door"];
type ProfileChoice = NonNullable<ReturnType<ProfilesDoor["list"]>>[number];

/** The plate's view: the top of the desk's view, as the bar's plates stage it. */
const VIEW = { width: 560, height: 480 } as const;

/** Where the pane's badge stands on the plate (CSS px of its view): it leads the head's centred address group. */
const BADGE: ScreenBox = { x0: 196, y0: 108, x1: 248, y1: 128 };

/** The pane the press selected, as the selection's brackets box it (6 out of the object). */
const PANE = { x0: 64, y0: 96, x1: 496, y1: 420 } as const;

const WORK = "p-work00000000000000";
const HOME = "p-home00000000000000";

/** This Mac's three profiles as the host's door says them: Default first in the product's word, then the named ones. */
const PROFILES: readonly ProfileChoice[] = [
  { id: "desk", name: BROWSER_ROW_WORDS.default, light: null },
  { id: WORK, name: "Work", light: "violet" },
  { id: HOME, name: "Home", light: "aqua" },
];

/** The host's door as the plate holds it: the list above, the pane's own Work, and a switch that moves its mark. A new
 * profile is made nowhere here, and the way into Plugins… opens nothing (the catalog has no Plugins…). */
export function profileMenuFixtureDoor(): ProfilesDoor {
  let own = WORK;
  const listeners = new Set<() => void>();
  return {
    list: () => PROFILES,
    own: () => own,
    choose: async (_key, id) => {
      own = id;
      for (const fn of [...listeners]) fn();
      return { is: "chosen", id };
    },
    create: async () => ({ is: "chosen", id: own }),
    openSettings: () => true,
    changed: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The window's one list, standing open on the plate: the product's own store, whose close the plate never takes. */
function standingList(open: ProfileMenuOpen): ProfileMenuStore {
  const store = createProfileMenu();
  store.open(open);
  return { ...store, close: () => undefined };
}

export function PaneProfileMenuPlate({ caption }: { caption: string }): ReactElement {
  const store = useMemo(
    () =>
      standingList({
        key: "pane-1",
        badge: BADGE,
        view: { width: VIEW.width, height: VIEW.height },
        door: profileMenuFixtureDoor(),
      }),
    [],
  );
  return (
    <div className="vf-ds-bar-plate" style={{ width: VIEW.width, height: VIEW.height }}>
      <div
        className="vf-ds-bar-object"
        style={{
          left: PANE.x0 + 6,
          top: PANE.y0 + 6,
          width: PANE.x1 - PANE.x0 - 12,
          height: PANE.y1 - PANE.y0 - 12,
        }}
      />
      <div
        className="vf-ds-bar-brackets"
        style={{
          left: PANE.x0,
          top: PANE.y0,
          width: PANE.x1 - PANE.x0,
          height: PANE.y1 - PANE.y0,
        }}
      />
      <div
        className="vf-ds-profile-badge"
        style={{
          left: BADGE.x0,
          top: BADGE.y0,
          width: BADGE.x1 - BADGE.x0,
          height: BADGE.y1 - BADGE.y0,
        }}
      />
      <PaneProfileMenu hidden={false} store={store} bindWindow={false} takeFocus={false} />
      <span className="vf-ds-bar-caption">{caption}</span>
    </div>
  );
}
