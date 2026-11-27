import { getBoardStatus, subscribeBoardStatus } from "../../../board-status";
import { getDocSyncStatuses, subscribeDocSync } from "../../../doc-sync-store";
import { getRendererLogger } from "../../../logging";
import { currentDesk, type MountedDesk, subscribeDesk } from "../desk-door";
import { readAtWorkElsewhere, shareAtWork } from "./at-work-share";
import type { HomeDoor } from "./home-door";
import { moveStays } from "./home-move";
import { type Settle, type SettleSources, settleOver } from "./home-settle";
import { type DeskHomesDeps, publishHomes, startDeskHomes } from "./homes";

/** The gate's words for an object living elsewhere (homes.ts `refusal`), said where none is read. */
const LIVES_ELSEWHERE = "WO-2: the object lives on another desktop";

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
    // WO-4 (2026-11-27): a late loser's face is handed over at once, by its key, in the gate's words (desk-live.ts)
    let refusal: (key: string) => string | undefined = () => undefined;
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
