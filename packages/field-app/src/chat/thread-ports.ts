import type { AssetRef } from "@vibefield/rosetta-protocol";
import type { AssetSource } from "@vibefield/rosetta-room";
import type { ConversationSessionPort } from "@vibefield/rosetta-room/conversation";
import {
  type AssetMediaDoor,
  assetSourceOver,
  type HistoryAssetSource,
} from "../history/asset-source";
import {
  type HistorySessionPort,
  type SessionPortOptions,
  sessionPortOver,
  type TicketClient,
} from "../history/session-port";

// CHAT'S THREAD READS HISTORY THROUGH PORTS OF ITS OWN (HR-V5, 2026-11-27; S19.1, S19.2; HR-R11). The thread view reads
// a spark's conversation from History's service over the same lease History's room reads with (`history/session-port.ts`:
// a grant per session from `index.openTicket`, renewed, repointed), but through a session port of its own: one lease
// per session per port, so History and Chat reading one session hold two grants, and closing one never cuts the
// other's stream. Its asset source reads pictures through the thread's own leases. A window reads the sparks its own
// desktop keeps: a session is asked for here, never by another desktop (no `homeOf`). One set per window and per
// fieldd client, a module store as `history/window-ports.ts` is.

export interface ThreadPortsOptions extends SessionPortOptions {
  /** S19.2/S19.5: the window can hand a video's address to its player (the packaged app's media door is installed,
   * `getHost().media`): the asset source then answers a video's address on History's service's origin, with no
   * credential in it, and may be asked for it before play. Absent, a video is read whole on play, as History's. */
  readonly media?: boolean | undefined;
}

/** The thread's ports: its session port, the asset source over it, and the one way to let go of both. */
export interface ThreadPorts {
  readonly sessionPort: HistorySessionPort;
  readonly assets: HistoryAssetSource;
  dispose(): void;
}

/** What the thread's view reads through: a session port and an asset source (a catalog's or a test's fixture, or the
 * window's own ports). */
export interface ThreadPortsLike {
  readonly sessionPort: ConversationSessionPort;
  readonly assets: AssetSource;
}

/** A video's address on History's service's own origin, from whichever of the thread's leases is open: every grant
 * opens every asset, and the address carries none (rosetta's `mediaAssetUrl`). */
export function mediaDoorOver(sessions: Pick<HistorySessionPort, "anyClient">): AssetMediaDoor {
  return {
    urlOf: (asset: AssetRef) => sessions.anyClient()?.mediaAssetUrl(asset) ?? null,
  };
}

/** The thread's own ports over fieldd's `client`. */
export function threadPortsOver(
  client: TicketClient,
  options: ThreadPortsOptions = {},
): ThreadPorts {
  const { media, ...transport } = options;
  const sessionPort = sessionPortOver(client, transport, () => null);
  const assets = assetSourceOver(
    sessionPort,
    media === true ? { media: mediaDoorOver(sessionPort) } : {},
  );
  return {
    sessionPort,
    assets,
    dispose() {
      assets.dispose();
      sessionPort.dispose();
    },
  };
}

let held: { client: TicketClient; ports: ThreadPorts } | null = null;

/** The window's thread ports over `client`, made once (`options` is read only when they are made); a new client lets
 * go of the old ports. */
export function windowThreadPorts(
  client: TicketClient,
  options: () => ThreadPortsOptions = () => ({}),
): ThreadPorts {
  if (held !== null && held.client === client) return held.ports;
  held?.ports.dispose();
  held = { client, ports: threadPortsOver(client, options()) };
  return held.ports;
}

/** Test seam: let go of the window's thread ports. */
export function resetWindowThreadPortsForTest(): void {
  held?.ports.dispose();
  held = null;
}
