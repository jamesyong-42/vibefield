import { getBoardStatus, subscribeBoardStatus } from "../../../board-status";
import { getDocSyncStatuses, subscribeDocSync } from "../../../doc-sync-store";
import { getRendererLogger } from "../../../logging";
import { currentDesk, type MountedDesk, subscribeDesk } from "../desk-door";
import { profileAtMaking } from "../profiles/pane-profile";
import { windowProfiles } from "../profiles/window-profiles";
import { readAtWorkElsewhere, shareAtWork } from "./at-work-share";
import type { HomeDoor } from "./home-door";
import { type Settle, type SettleSources, settleOver } from "./home-settle";
import {
  type DeskHomesDeps,
  type HomeReadings,
  publishHomes,
  startDeskHomes,
  windowPendingHomes,
} from "./homes";

/** The gate's words for an object living elsewhere (homes.ts `refusal`), said where none is read. */
const LIVES_ELSEWHERE = "the object lives on another desktop";

// WO-2 (2026-11-27) — the window's homes follow the desk mounted now: one per mount and board, started on its fieldd's
// doors, its claims settled on the window's own words for the board (the persistence controller's save state, fieldd's
// sync standing). Mounted once inside the fieldd provider (ChromeLayer), as the applier is.

/** The settle's words, as the window holds them: the board's save state, and fieldd's sync standing for it. A sync
 * stream that has not answered yet is no word that the board has no peers: the settle waits for it (bounded). */
export const windowSettleSources: SettleSources = {
  saveState: () => getBoardStatus().state,
  onSave: (fn) => subscribeBoardStatus(fn),
  syncOf: (docId) => {
    const statuses = getDocSyncStatuses();
    if (statuses === null) return { state: "pending", updatedAt: 0 };
    const status = statuses.find((each) => each.docId === docId);
    return status === undefined ? null : { state: status.state, updatedAt: status.updatedAt };
  },
  onSync: (fn) => subscribeDocSync(fn),
};

/** WO mend A, 2026-11-28 (A8): the window's last reading of each board's homes, kept for the page's life: homes started
 * again in it (a board switched away and back, a desk remounted, a new client of the same fieldd) begin from this, never
 * from nothing. *Corrected WO mend A2, 2026-11-28 (R4):* this said it lasts across a fieldd restart; a restart replaces
 * the page. */
export const windowHomeReadings: HomeReadings = new Map();

export function followDeskHomes(
  door: HomeDoor,
  deps: Pick<DeskHomesDeps, "onLost" | "whereMade" | "memory"> & { readonly settle?: Settle } = {},
): () => void {
  const settle = deps.settle ?? settleOver(windowSettleSources);
  const memory = deps.memory ?? windowHomeReadings;
  let live: { readonly desk: MountedDesk; readonly stop: () => void } | null = null;
  const follow = (): void => {
    const desk = currentDesk();
    const docId = desk?.docId;
    const mounted = docId === undefined ? null : desk;
    if (mounted === (live?.desk ?? null)) return;
    live?.stop();
    live = null;
    if (mounted === null || docId === undefined) return;
    // WO-4 (2026-11-27): a late loser's face is handed over at once, by its key, in the gate's words (desk-live.ts)
    let refusal: (key: string) => string | undefined = () => undefined;
    const homes = startDeskHomes({
      engine: mounted.engine,
      docId,
      door,
      settle,
      memory,
      pending: windowPendingHomes,
      // WO mend A2 (R10): what stays that fieldd refused to keep is said, never swallowed
      onKeepFailed: (_key, cause) => {
        getRendererLogger()
          .child({ component: "desk.homes" })
          .warn("renderer.desk.home_keep_refused", "What an object keeps here was not kept", {
            reason: cause instanceof Error ? cause.message : String(cause),
          });
      },
      ...(deps.whereMade !== undefined ? { whereMade: deps.whereMade } : {}),
      // BP-S4 (2026-11-28; BP-D18 A): a pane made here starts in the browser profile used last on this Mac
      madeStays: profileAtMaking(mounted.engine, () => windowProfiles().state(), deps.whereMade),
      // WO-3: a claim that stands moves the object's staying props off the board, once (home-move.ts). WO mend A
      // (2026-11-28): the homes run the move themselves, at each scan until it has landed; a move that did not finish
      // (fieldd away, the window closing) is asked again, and said here, by its reason alone
      onMoveFailed: (_key, cause) => {
        getRendererLogger()
          .child({ component: "desk.homes" })
          .warn("renderer.desk.home_move_failed", "A claimed object's move did not finish", {
            reason: cause instanceof Error ? cause.message : String(cause),
          });
      },
      // the object lives on another desktop now: what this desktop showed of it goes at once (WO-4), then the caller's
      onLost: (key) => {
        mounted.live?.handOver(key, refusal(key) ?? LIVES_ELSEWHERE);
        deps.onLost?.(key);
      },
    });
    refusal = (key) => homes.refusal(key);
    const unpublish = publishHomes(homes);
    // WO-4 (WO-D3 A): an agent at work on an object that lives here shows on the person's other desktops, and one at work
    // on an object that lives on another of them shows here (at-work-share.ts)
    const stopShare = shareAtWork({ engine: mounted.engine, docId, homes });
    const stopReading = readAtWorkElsewhere({ engine: mounted.engine, docId, homes });
    live = {
      desk: mounted,
      stop: () => {
        stopReading();
        stopShare();
        unpublish();
        homes.dispose();
      },
    };
  };
  const off = subscribeDesk(follow);
  follow();
  return () => {
    off();
    live?.stop();
    live = null;
  };
}
