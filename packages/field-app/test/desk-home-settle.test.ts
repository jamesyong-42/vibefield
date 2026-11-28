// @vitest-environment node
// WO-2 (2026-11-27) — the claim's settle: a claim stands once its own save is acknowledged and fieldd's next word on the
// board's sync after it is `in-step` (or fieldd says nothing of the board: no peers), bounded.
import type { DocSyncDocState } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { SETTLE_MAX_MS, type SettleOutcome, settleOver } from "../src/field/desk/homes/home-settle";

function sources() {
  let save = "live";
  let sync: { state: DocSyncDocState; updatedAt: number } | null = {
    state: "in-step",
    updatedAt: 0,
  };
  const saves = new Set<() => void>();
  const syncs = new Set<() => void>();
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  let clock = 1_000;
  const settle = settleOver(
    {
      saveState: () => save,
      onSave: (fn) => {
        saves.add(fn);
        return () => saves.delete(fn);
      },
      syncOf: () => sync,
      onSync: (fn) => {
        syncs.add(fn);
        return () => syncs.delete(fn);
      },
    },
    {
      now: () => clock,
      timers: {
        set: (fn, ms) => {
          const t = { fn, ms, cleared: false };
          timers.push(t);
          return t;
        },
        clear: (t) => {
          (t as { cleared: boolean }).cleared = true;
        },
      },
    },
  );
  return {
    settle,
    timers,
    saveIs: (state: string) => {
      save = state;
      for (const fn of [...saves]) fn();
    },
    syncIs: (next: typeof sync) => {
      sync = next;
      for (const fn of [...syncs]) fn();
    },
    tick: (ms: number) => {
      clock += ms;
    },
    listening: () => saves.size + syncs.size,
  };
}

const outcome = (p: Promise<SettleOutcome>) => {
  const seen: { value?: SettleOutcome } = {};
  void p.then((value) => {
    seen.value = value;
  });
  return seen;
};
const microtasks = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

describe("the claim's settle (WO-2)", () => {
  it("stands once a save begun after the claim is acknowledged and the board is in step after it", async () => {
    const s = sources();
    const seen = outcome(s.settle("doc-1", 1_000));
    // in step from before the claim, and the save in flight at the claim (exported before it), count for nothing: not
    // even an in-step word after that save's acknowledgement
    s.saveIs("live");
    s.syncIs({ state: "in-step", updatedAt: 999 });
    await microtasks();
    expect(seen.value).toBeUndefined();
    s.tick(400);
    s.syncIs({ state: "in-step", updatedAt: 1_400 });
    await microtasks();
    expect(seen.value).toBeUndefined();
    s.tick(400);
    s.saveIs("saving");
    s.saveIs("live");
    await microtasks();
    expect(seen.value).toBeUndefined(); // acknowledged: the sync round after it is still owed
    s.syncIs({ state: "syncing", updatedAt: 1_900 });
    await microtasks();
    expect(seen.value).toBeUndefined();
    s.syncIs({ state: "in-step", updatedAt: 2_000 });
    await microtasks();
    expect(seen.value).toBe("stood");
    expect(s.listening()).toBe(0);
    expect(s.timers[0]?.cleared).toBe(true);
  });

  it("stands at the acknowledgement on a board fieldd says nothing of (no peers)", async () => {
    const s = sources();
    s.syncIs(null);
    const seen = outcome(s.settle("doc-1", 1_000));
    s.saveIs("saving");
    s.saveIs("live");
    await microtasks();
    expect(seen.value).toBe("stood");
  });

  it("is bounded: an offline peer never holds the object (its later claim is the late merge)", async () => {
    const s = sources();
    s.syncIs({ state: "peer-offline", updatedAt: 0 });
    const seen = outcome(s.settle("doc-1", 1_000));
    s.saveIs("saving");
    s.saveIs("live");
    await microtasks();
    expect(seen.value).toBeUndefined();
    expect(s.timers[0]?.ms).toBe(SETTLE_MAX_MS);
    s.timers[0]?.fn();
    await microtasks();
    expect(seen.value).toBe("bounded");
    expect(s.listening()).toBe(0);
  });

  it("waits for the sync round alone for a claim fieldd holds already (one written in an earlier session)", async () => {
    // *Corrected WO mend A, 2026-11-28 (A1, A13):* this row asserted that a saved claim stands on an in-step word OLDER
    // than `since` (said at 10, found at 5 000). Such a word is a round that may have run before another desktop's claim
    // reached fieldd: only a word newer than `since` stands it
    const s = sources();
    s.syncIs({ state: "in-step", updatedAt: 10 });
    const seen = outcome(s.settle("doc-1", 5_000, { saved: true }));
    await microtasks();
    expect(seen.value).toBeUndefined();
    s.syncIs({ state: "in-step", updatedAt: 5_000 });
    await microtasks();
    expect(seen.value).toBeUndefined();
    s.syncIs({ state: "in-step", updatedAt: 5_001 });
    await microtasks();
    expect(seen.value).toBe("stood");
    // no peers (fieldd says nothing of the board): nothing to wait for
    const s0 = sources();
    s0.syncIs(null);
    const alone = outcome(s0.settle("doc-1", 5_000, { saved: true }));
    await microtasks();
    expect(alone.value).toBe("stood");
    const s2 = sources();
    s2.syncIs({ state: "pending", updatedAt: 10 });
    const later = outcome(s2.settle("doc-1", 5_000, { saved: true }));
    await microtasks();
    expect(later.value).toBeUndefined();
    s2.syncIs({ state: "in-step", updatedAt: 6_000 });
    await microtasks();
    expect(later.value).toBe("stood");
  });
});
