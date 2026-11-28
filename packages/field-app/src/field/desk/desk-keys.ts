import { type KeymapEntry, unlessInert } from "@vibecook/ice/react";
import { duplicateKeeping } from "./homes/home-props";

// THE DESK'S OWN KEYS (WO mend B2, 2026-11-28), over ICE's keymap (`<Desk keymapOverrides>`: an entry replaces ICE's
// default by its key, ⌘ and ⇧, bound once at the mount). ⌘D is ICE's duplicate with the host's word on what each copy
// keeps: the bar's Duplicate (`duplicateKeeping`), so a copy made on the desktop its object lives on keeps what its
// object keeps there, never a run's custody (DESIGN.md §8 "A copy made here"). Quiet while the desk is inert (an object
// in hand, the pegboard open), as ICE's own ⌘D is. The ⌥-drag copy is ICE's alone still (petition BP-2).

/** What the field's `<Desk>` is handed as its keymap's overrides: read once, at the mount. */
export const DESK_KEYMAP: readonly KeymapEntry[] = Object.freeze([
  { key: "d", mod: true, run: unlessInert((engine) => duplicateKeeping(engine)) },
]);
