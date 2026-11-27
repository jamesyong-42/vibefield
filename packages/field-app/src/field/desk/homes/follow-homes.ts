import { getBoardStatus, subscribeBoardStatus } from "../../../board-status";
import { getDocSyncStatuses, subscribeDocSync } from "../../../doc-sync-store";
import { getRendererLogger } from "../../../logging";
import { currentDesk, type MountedDesk, subscribeDesk } from "../desk-door";
import type { HomeDoor } from "./home-door";
import { moveStays } from "./home-move";
import { type Settle, type SettleSources, settleOver } from "./home-settle";
import { type DeskHomesDeps, publishHomes, startDeskHomes } from "./homes";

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

export function followDeskHomes(
  door: HomeDoor,
  deps: Pick<DeskHomesDeps, "onLost" | "whereMade"> & { readonly settle?: Settle } = {},
): () => void {
  const settle = deps.settle ?? settleOver(windowSettleSources);
  let live: { readonly desk: MountedDesk; readonly stop: () => void } | null = null;
  const follow = (): void => {
    const desk = currentDesk();
    const docId = desk?.docId;
    const mounted = docId === undefined ? null : desk;
    if (mounted === (live?.desk ?? null)) return;
    live?.stop();
    live = null;
    if (mounted === null || docId === undefined) return;
    const homes = startDeskHomes({
      engine: mounted.engine,
      docId,
      door,
      settle,
      ...(deps.whereMade !== undefined ? { whereMade: deps.whereMade } : {}),
      // WO-3: a claim that stands moves the object's staying props off the board, once (home-move.ts)
      onStood: (key) => {
        moveStays({
          engine: mounted.engine,
          docId,
          key,
          door,
          ...(deps.whereMade !== undefined ? { whereMade: deps.whereMade } : {}),
        }).catch((cause: unknown) => {
          // fieldd away, or the window closing: the claim is found standing at the next show and the move runs again
          getRendererLogger()
            .child({ component: "desk.homes" })
            .warn("renderer.desk.home_move_failed", "A claimed object's move did not finish", {
              reason: cause instanceof Error ? cause.message : String(cause),
            });
        });
      },
      ...(deps.onLost !== undefined ? { onLost: deps.onLost } : {}),
    });
    const unpublish = publishHomes(homes);
    live = {
      desk: mounted,
      stop: () => {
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
