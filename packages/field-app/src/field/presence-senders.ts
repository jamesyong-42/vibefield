import type { PresenceSession } from "@vibecook/ice";
import { AT_WORK_SHARE_LIMITS } from "@vibefield/contracts";

// WO mend B (2026-11-28; the panel's E4) — WHO SENT A PEER'S PRESENCE, as the room says it. The board's presence room is
// fieldd's, and fieldd hands each inbound snapshot with the tailnet peer whose lane carried it (`LANE_FRAME.PRESENCE_FROM`,
// the keyspace the room admitted it by). ICE's presence session takes the bytes and projects each entry as a peer
// entity, and keeps no word of who sent it. So the inbound path applies a snapshot here, and while ICE applies it the
// entries it surfaces are noted with that sender. What is noted is the one facet a peer's presence says of its own
// desktop, the at-work share's (`AT_WORK_SHARE_LIMITS.FACET`): its reader admits rows only from the desktop the room's
// sender is (homes/at-work-share.ts), so a window that writes another desktop's id into its own presence is refused.
//  - An entry is noted with the sender of the snapshot that last surfaced it: a peer that sends another's entry takes the
//    note over until that one's next keepalive, which forges nothing (its rows are then refused as its own claim).
//  - A snapshot with no sender (a fieldd that does not say it) notes its entries as said by nobody: they are refused.
//  - An entry that ages out, is deleted, or comes back without the facet is no longer noted.

/** One peer entry's at-work facet as it arrived, and the peer the room says sent it (undefined: the room did not say). */
export interface SentFacet {
  readonly from: string | undefined;
  readonly value: unknown;
}

interface Senders {
  readonly facets: Map<string, SentFacet>;
  readonly listeners: Set<() => void>;
  /** the sender of the snapshot being applied now */
  applying: { readonly from: string | undefined } | null;
}

const bySession = new WeakMap<PresenceSession, Senders>();

function sendersOf(session: PresenceSession): Senders {
  const known = bySession.get(session);
  if (known !== undefined) return known;
  const senders: Senders = { facets: new Map(), listeners: new Set(), applying: null };
  const tell = (): void => {
    for (const fn of [...senders.listeners]) fn();
  };
  session.wire.subscribe((event) => {
    if (event.kind === "local") return;
    const had = senders.facets.has(event.key);
    if (event.kind === "timeout") {
      if (had) {
        senders.facets.delete(event.key);
        tell();
      }
      return;
    }
    const components = (event.value as { readonly components?: unknown } | undefined)?.components;
    const facet =
      typeof components === "object" && components !== null
        ? (components as Record<string, unknown>)[AT_WORK_SHARE_LIMITS.FACET]
        : undefined;
    if (facet === undefined) {
      if (had) {
        senders.facets.delete(event.key);
        tell();
      }
      return;
    }
    senders.facets.set(event.key, { from: senders.applying?.from, value: facet });
    tell();
  });
  bySession.set(session, senders);
  return senders;
}

/** Apply one inbound presence snapshot to `session`, noting who the room says sent it (`from`). */
export function applyPresence(
  session: PresenceSession,
  payload: Uint8Array,
  from: string | undefined,
): void {
  const senders = sendersOf(session);
  senders.applying = { from };
  try {
    session.wire.apply(payload);
  } finally {
    senders.applying = null;
  }
}

/** The at-work facets `session`'s peers carry now, each with its sender. */
export function sentFacets(session: PresenceSession): readonly SentFacet[] {
  return [...sendersOf(session).facets.values()];
}

/** Told when a noted facet arrives, changes or goes; synchronous, inside an apply: enqueue, never read the world. */
export function subscribeSentFacets(session: PresenceSession, fn: () => void): () => void {
  const senders = sendersOf(session);
  senders.listeners.add(fn);
  return () => {
    senders.listeners.delete(fn);
  };
}
