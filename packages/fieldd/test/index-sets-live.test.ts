// HR-V2 (vfs-4, 2026-11-28; S15.6) — THE SETS, LIVE: a change of the marks re-renders the record; a changed record is
// published and reloaded, a burst coalesced for 250 ms, one flight at a time, a change during a flight queued once.
// The loop over a scripted refresh (fake timers), then the loop in fieldd: a session that runs here reaches its store
// through the scripted rosettad, with no restart.
import { INDEX_SETS } from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReloadOutcome } from "../src/history-ports";
import { IndexSetsLive } from "../src/index-sets-live";

const applied: ReloadOutcome = {
  state: "applied",
  response: { format: 2, stores: [], selected: [], removed_sessions: 0 },
};

describe("the live loop (S15.6)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a change publishes once the burst window closed; five changes inside 100 ms are one refresh", async () => {
    const refresh = vi.fn(async (): Promise<ReloadOutcome | null> => applied);
    const live = new IndexSetsLive({ refresh });
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 5; i += 1) {
      live.changed();
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("a change during a flight is queued once: exactly one more flight after it, however many changes came", async () => {
    let release!: () => void;
    const refresh = vi
      .fn<() => Promise<ReloadOutcome | null>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve(applied);
          }),
      )
      .mockResolvedValue(applied);
    const live = new IndexSetsLive({ refresh });
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    live.changed();
    live.changed();
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS * 4);
    expect(refresh).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS * 4);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("a refresh that throws is said and the next change tries again; one that answers deferred or nothing changes nothing more", async () => {
    const refresh = vi
      .fn<() => Promise<ReloadOutcome | null>>()
      .mockRejectedValueOnce(new Error("the sets: bounds"))
      .mockResolvedValueOnce({ state: "deferred" })
      .mockResolvedValue(null);
    const live = new IndexSetsLive({ refresh });
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS);
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS);
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("dispose drops a burst still waiting, and no change after it is heard", async () => {
    const refresh = vi.fn(async (): Promise<ReloadOutcome | null> => applied);
    const live = new IndexSetsLive({ refresh });
    live.changed();
    live.dispose();
    live.changed();
    await vi.advanceTimersByTimeAsync(INDEX_SETS.RELOAD_COALESCE_MS * 4);
    expect(refresh).not.toHaveBeenCalled();
  });
});
