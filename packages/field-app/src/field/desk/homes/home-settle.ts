import type { DocSyncDocState } from "@vibefield/contracts";

// WO-2 (2026-11-27) — THE CLAIM'S SETTLE: how long a desktop that claimed an object made before homes waits before it
// acts on the object (a live face, the move of its staying props), then reads the home again.
//
// The claim is a write to the board like any other, and two desktops that show the object at once both write one; the
// document's own resolution keeps one of the two, on every desktop alike, once each holds both. So a claim STANDS once
// any claim another desktop wrote at the same time has had its chance to reach this window:
//  1. the claim's own save is acknowledged: a save of the board that BEGAN after the claim (`saving` seen after it, then
//     `live`), so fieldd holds the claim. A save already in flight when the claim was written was exported before it,
//     and does not count;
//  2. then fieldd's next word on the board's sync, after that acknowledgement, is `in-step` (its strongest honest state,
//     EL5: nothing it knows of is un-synced with any peer): a claim a reachable peer wrote before that round is in
//     fieldd's document and pushed to this window. A board fieldd says nothing of has no peers (the absence is the
//     statement, contracts' docsync.ts), so there is no claim to wait for, and the acknowledgement alone stands it;
//  3. bounded: at `SETTLE_MAX_MS` the claim stands anyway, so a peer that is offline or slow never holds the object.
//     A claim such a peer made is the late merge (homes.ts): the desktop whose claim lost then hands its face over to be
//     closed, refuses it a new one, and gives back what its move took before it drops what it kept.
// A claim this desktop wrote in an EARLIER session (`saved`): fieldd holds it already, so no save is waited for, only a
// sync round that began after this session found it: an `in-step` word newer than `since`. A word fieldd said before
// `since` is a round that may have run before another desktop's claim reached it, and does not count.
// *Corrected WO mend A, 2026-11-28 (A1, A13):* a `saved` claim stood on ANY `in-step` word, even one older than `since`,
// against the comment above `Settle`; it now waits for a newer one.

/** The bound on a claim's settle: an autosave's quiet period (800 ms) and a sync round with the peers, many times over. */
export const SETTLE_MAX_MS = 15_000;

export type SettleOutcome = "stood" | "bounded";
/** Wait out a claim written at `since` (ms, this window's clock) on the board `docId`. `saved`: the claim was written in
 * an earlier session, so fieldd holds it already and only the sync round after `since` is waited for. */
export type Settle = (
  docId: string,
  since: number,
  opts?: { readonly saved?: boolean },
) => Promise<SettleOutcome>;

export interface SettleSources {
  /** the board's save state now, as the persistence controller says it: `saving` while a save is in flight, `live` once
   * fieldd acknowledged it, or another of its words */
  saveState(): string;
  onSave(fn: () => void): () => void;
  /** fieldd's word on the board's sync, or null: it says nothing of the board (no peers) */
  syncOf(docId: string): { readonly state: DocSyncDocState; readonly updatedAt: number } | null;
  onSync(fn: () => void): () => void;
}

export interface SettleOptions {
  readonly maxMs?: number;
  readonly now?: () => number;
  readonly timers?: {
    set(fn: () => void, ms: number): unknown;
    clear(handle: unknown): void;
  };
}

export function settleOver(sources: SettleSources, opts: SettleOptions = {}): Settle {
  const maxMs = opts.maxMs ?? SETTLE_MAX_MS;
  const now = opts.now ?? Date.now;
  const timers = opts.timers ?? {
    set: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  return (docId, since, how) =>
    new Promise<SettleOutcome>((resolve) => {
      // a claim fieldd holds already: a round that began after `since` holds it (in step after it, or no peers)
      let phase: "save" | "ack" | "step" = how?.saved === true ? "step" : "save";
      let ackedAt = how?.saved === true ? since : 0;
      let done = false;
      const offs: (() => void)[] = [];
      const finish = (how: SettleOutcome): void => {
        if (done) return;
        done = true;
        for (const off of offs) off();
        timers.clear(timer);
        resolve(how);
      };
      const check = (): void => {
        if (done) return;
        const state = sources.saveState();
        if (phase === "save" && state === "saving") phase = "ack";
        if (phase === "ack" && state === "live") {
          phase = "step";
          ackedAt = now();
        }
        if (phase !== "step") return;
        const sync = sources.syncOf(docId);
        if (sync === null) {
          finish("stood");
          return;
        }
        // an acknowledgement's round: a word at or after it; an earlier session's claim: a word newer than `since`
        const fresh = how?.saved === true ? sync.updatedAt > ackedAt : sync.updatedAt >= ackedAt;
        if (sync.state === "in-step" && fresh) finish("stood");
      };
      offs.push(sources.onSave(check), sources.onSync(check));
      const timer = timers.set(() => finish("bounded"), maxMs);
      // a save already in flight was exported before the claim: only one that begins from now counts. A claim fieldd
      // holds already waits for the sync round alone, which may have been said already
      if (phase === "step") check();
    });
}
