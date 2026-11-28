import type { AssetSource } from "@vibefield/rosetta-room";
import type { ConversationSessionPort } from "@vibefield/rosetta-room/conversation";
import { assetSourceOver, type HistoryAssetSource } from "../history/asset-source";
import {
  type HistorySessionPort,
  type SessionPortOptions,
  sessionPortOver,
  type TicketClient,
} from "../history/session-port";
import type { FieldMediaHost } from "../host";
import { threadMediaOver } from "./thread-media";

// CHAT'S THREAD READS HISTORY THROUGH PORTS OF ITS OWN (HR-V5, 2026-11-27; S19.1, S19.2; HR-R11). The thread view reads
// a spark's conversation from History's service over the same lease History's room reads with (`history/session-port.ts`:
// a grant per session from `index.openTicket`, renewed, repointed), but through a session port of its own: one lease
// per session per port, so History and Chat reading one session hold two grants, and closing one never cuts the
// other's stream. Its asset source reads pictures through the thread's own leases. A window reads the sparks its own
// desktop keeps: a session is asked for here, never by another desktop (no `homeOf`). One set per window and per
// fieldd client, a module store as `history/window-ports.ts` is.

export interface ThreadPortsOptions extends SessionPortOptions {
  /** S19.2/S19.5: the packaged app's video door (`getHost().media`, `thread-media.ts`). Given it, every grant the
   * thread's leases are given is pushed to it, and the asset source answers a video's address on History's service's
   * origin, with no credential in it, and may be asked for it before play. Absent, nothing is pushed and a video is
   * read whole on play, as History's. *Amended 2026-11-27 (S19.5, the video's address): this was a flag; the door itself is handed now, so
   * the ports push its grants.* */
  readonly media?: FieldMediaHost | null | undefined;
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

/** The thread's own ports over fieldd's `client`. */
export function threadPortsOver(
  client: TicketClient,
  options: ThreadPortsOptions = {},
): ThreadPorts {
  const { media, ...transport } = options;
  const sessionPort = sessionPortOver(client, transport, () => null);
  const video = threadMediaOver(sessionPort, media ?? null);
  const assets = assetSourceOver(sessionPort, video.source);
  return {
    sessionPort,
    assets,
    dispose() {
      video.dispose();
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
