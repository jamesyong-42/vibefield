import type { AssetRef } from "@vibefield/rosetta-protocol";
import type { AssetMediaDoor } from "../history/asset-source";
import type { HistorySessionPort } from "../history/session-port";
import { type FieldHost, type FieldMediaHost, peekHost } from "../host";
import { getRendererLogger } from "../logging";

// A VIDEO'S ADDRESS IN CHAT'S THREAD (HR-V5, 2026-11-27; S19.5, the field-app half; DESIGN.md §8 "Pictures and
// videos"). In the packaged app main adds the window's grant to the product window's media requests for History's
// asset route (`getHost().media`, the preload's one door), so a video plays in place from an address that carries no
// credential. The thread's ports then hand the asset source that address (`mediaAssetUrl`, from whichever of the
// thread's leases is open) and may ask it before play, for a first frame. Every grant one of the thread's leases is
// given, at its open and at each renewal, is pushed to the door, the newest replacing the last, and `null` when the
// ports are let go. Where the door is absent (a browser harness, the catalog, an older shell) nothing is pushed and
// the source has no address: a video is History's tile, which opens whole. A grant's value is never logged.

/** The window's video door, or null where main installed no hook. */
export function threadMediaDoor(
  host: Pick<FieldHost, "media"> | null = peekHost(),
): FieldMediaHost | null {
  return host?.media ?? null;
}

/** A video's address on History's service's own origin, from whichever of the thread's leases is open: every grant
 * opens every asset, and the address carries none (rosetta's `mediaAssetUrl`). */
export function mediaDoorOver(sessions: Pick<HistorySessionPort, "anyClient">): AssetMediaDoor {
  return {
    urlOf: (asset: AssetRef) => sessions.anyClient()?.mediaAssetUrl(asset) ?? null,
  };
}

/** The media half of the thread's ports. */
export interface ThreadMedia {
  /** what the thread's asset source is given: the address of a video, only where the door stands */
  readonly source: { readonly media?: AssetMediaDoor };
  /** stop pushing; the door is told `null` */
  dispose(): void;
}

const log = () => getRendererLogger().child({ component: "chat.media" });

/** Hand the door one grant, or null; a refusal is the door's own, logged without the grant and passed over. */
function push(door: FieldMediaHost, grant: Parameters<FieldMediaHost["setGrant"]>[0]): void {
  try {
    door.setGrant(grant);
  } catch (cause) {
    log().warn("renderer.chat.media_grant_refused", "the video door refused a grant", {
      cleared: grant === null,
      error: cause instanceof Error ? cause.name : typeof cause,
    });
  }
}

/** Over the thread's session port: with a door, every grant a lease is given is pushed to it (the newest replaces
 * the last) and the asset source is handed a video's address; without one, nothing. */
export function threadMediaOver(
  sessions: Pick<HistorySessionPort, "anyClient" | "onGrant">,
  door: FieldMediaHost | null,
): ThreadMedia {
  if (door === null) return { source: {}, dispose: () => undefined };
  let live = true;
  const stop = sessions.onGrant((_session, grant) => {
    if (live) push(door, { origin: grant.origin, grant: grant.grant, expiresAt: grant.expiresAt });
  });
  return {
    source: { media: mediaDoorOver(sessions) },
    dispose() {
      if (!live) return;
      live = false;
      stop();
      push(door, null);
    },
  };
}
