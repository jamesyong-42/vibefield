import type { FrameView } from "@vibefield/contracts";
import { type GodviewFindDoor, getGodviewFindDoor, whenGodviewFindDoor } from "../frame/find-door";
import { LIVE_OPEN_WAIT_MS } from "../frame/live-open";
import { requestView } from "../frame/view-state";
import { storedGodviewFilters, storeGodviewFilters } from "../godview/filter-state";

// DV (DESIGN.md §8 "The Devices map", the card's Show in Godview) — SHOW A DESKTOP'S SESSIONS IN GODVIEW: Godview's
// desktop filter (DS-3; one state with the column's cap and the Peek's desktop token, DV-D4) chooses that desktop, and
// Godview shows. It starts nothing. A Godview not mounted yet opens on the filter this run keeps (`filter-state.ts`); a
// mounted one is told through its find door, as History's Live now tells it (`live-open.ts`).

export interface ShowInGodviewDoors {
  requestView(view: FrameView): unknown;
  godviewFindDoor(): GodviewFindDoor | null;
  whenGodviewFindDoor(timeoutMs: number): Promise<GodviewFindDoor | null>;
  keepDesk(desk: string | null): void;
}

const FRAME_DOORS: ShowInGodviewDoors = {
  requestView: (view) => requestView(view),
  godviewFindDoor: getGodviewFindDoor,
  whenGodviewFindDoor,
  keepDesk: (desk) => storeGodviewFilters({ ...storedGodviewFilters(), desk }),
};

/** Choose `desk` (a roster id; null for every desktop) in Godview's desktop filter and show Godview. */
export async function showDeskInGodview(
  desk: string | null,
  doors: ShowInGodviewDoors = FRAME_DOORS,
): Promise<void> {
  const mounted = doors.godviewFindDoor();
  if (mounted === null) doors.keepDesk(desk);
  void doors.requestView("godview");
  const door = mounted ?? (await doors.whenGodviewFindDoor(LIVE_OPEN_WAIT_MS));
  door?.setDesk(desk);
}
