// @vitest-environment node
// WO mend A2, 2026-11-28 (R8) — A5 in the fieldd client's real order: the client turns `ready` (the reconnect word)
// and only then replays, so a refused replay ends the subscription after the reconnect word.
import { describe, expect, it } from "vitest";
import type { HomeDoor } from "../src/field/desk/homes/home-door";
import { type HomeReadings, startDeskHomes } from "../src/field/desk/homes/homes";
import { type Desktop, DOC, desktop, microtasks, WHERE_MADE } from "./desk-homes-fixture";

/** `d`'s fieldd with a hand on its subscription: held, refused, ended, and the client's reconnect. */
function handDoor(d: Desktop) {
  const base = d.store.door;
  const reconnects = new Set<() => void>();
  const ended: ((error: unknown) => void)[] = [];
  const held: (() => void)[] = [];
  /** the fake's own listeners, let go when the subscription ends, as the client's route is */
  const routes: (() => void)[] = [];
  const follow = (docId: string, onFrame: Parameters<HomeDoor["subscribe"]>[1]) =>
    base.subscribe(docId, onFrame).then((off) => {
      routes.push(off);
      return off;
    });
  let mode: { is: "pass" } | { is: "hold" } | { is: "refuse"; refusal: unknown } = { is: "pass" };
  let asked = 0;
  const door: HomeDoor = {
    get: base.get,
    set: base.set,
    subscribe: (docId, onFrame, onEnded) => {
      asked += 1;
      if (onEnded !== undefined) ended.push(onEnded);
      if (mode.is === "refuse") return Promise.reject(mode.refusal);
      if (mode.is === "hold")
        return new Promise((resolve) => held.push(() => void follow(docId, onFrame).then(resolve)));
      return follow(docId, onFrame);
    },
    onReconnected: (fn) => {
      reconnects.add(fn);
      return () => reconnects.delete(fn);
    },
  };
  return {
    door,
    asked: () => asked,
    set: (next: typeof mode) => {
      mode = next;
    },
    release: () => {
      for (const fn of held.splice(0)) fn();
    },
    end: (error: unknown = { kind: "UNAVAILABLE", retryable: false }) => {
      for (const off of routes.splice(0)) off();
      for (const fn of ended.splice(0)) fn(error);
    },
    reconnect: () => {
      for (const fn of [...reconnects]) fn();
    },
  };
}

/** `d`'s homes over `door`, as the window starts them. */
function startOver(
  d: Desktop,
  door: HomeDoor,
  extra: { memory?: HomeReadings; later?: (fn: () => void) => () => void } = {},
) {
  d.homes = startDeskHomes({
    engine: d.ce,
    lossWait: false,
    docId: DOC,
    door,
    settle: d.settles.settle,
    whereMade: WHERE_MADE,
    now: () => d.clock,
    onStood: (key) => d.stood.push(key),
    onLost: (key) => d.lost.push(key),
    ...extra,
  });
  return d.homes;
}

describe("an ended subscription in the client's own order", () => {
  it("is asked again", async () => {
    const a = desktop("a");
    const hand = handDoor(a);
    const homes = startOver(a, hand.door);
    await microtasks();
    expect(hand.asked()).toBe(1);
    // the socket drops and comes back: ready is said first, then the replay is refused and the subscription ends
    hand.reconnect();
    hand.end();
    await a.store.door.set({ docId: DOC, key: "k-later", patch: { muted: true } });
    for (let i = 0; i < 4; i += 1) await microtasks();
    await new Promise((r) => setTimeout(r, 50));
    expect(hand.asked()).toBe(2);
    homes.dispose();
    a.dispose();
  });
});
