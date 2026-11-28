// @vitest-environment node
// WO mend A3, 2026-11-28 (T4) — cost 3 with two windows of ONE desktop: window 1 makes a pane (its address handed to
// `madeHere`) while its fieldd has not said the desktop's id; window 2, whose fieldd answered, re-stamps it from the
// shared storage first. Window 1 must still hand the address over once it hears its id.
import type { Entity } from "@vibecook/ice";
import { describe, expect, it } from "vitest";
import type { HomeDoor } from "../src/field/desk/homes/home-door";
import { type PendingHomes, startDeskHomes } from "../src/field/desk/homes/homes";
import { DOC, desktop, link, microtasks, PANE, WHERE_MADE } from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

describe("a provisional making re-stamped by the desktop's other window", () => {
  it("keeps what its maker handed", async () => {
    const w1 = desktop("a");
    const w2 = desktop("a2", w1.session.exportEnvelope(1));
    const net = link([w1, w2]);
    const storage = new Map<string, readonly string[]>();
    const pending: PendingHomes = {
      load: (docId) => storage.get(docId) ?? [],
      save: (docId, ids) => void storage.set(docId, [...ids]),
    };
    // both windows talk to the one fieldd of desktop a; window 1's subscription is held
    const held: (() => void)[] = [];
    const base = w1.store.door;
    const heldDoor: HomeDoor = {
      ...base,
      subscribe: (docId, onFrame, onEnded) =>
        new Promise((resolve) =>
          held.push(() => void base.subscribe(docId, onFrame, onEnded).then(resolve)),
        ),
    };
    const start = (d: typeof w1, door: HomeDoor) =>
      startDeskHomes({
        engine: d.ce,
        lossWait: false,
        docId: DOC,
        door,
        settle: d.settles.settle,
        whereMade: WHERE_MADE,
        now: () => d.clock,
        pending,
      });
    w1.homes = start(w1, heldDoor);
    await microtasks();
    const widget = w1.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const e = w1.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: {},
      undoable: false,
    }) as Entity;
    w1.homes.madeHere(e, { url: SECRET });
    const key = w1.keyOf(e);
    await net.settleDown();
    // window 2 opens on the same desktop (its fieldd answers), reads the shared storage, and re-stamps the pane
    w2.homes = start(w2, base);
    await net.settleDown();
    const afterW2 = w2.homeOf(key);
    // window 1 hears its desktop's id
    for (const fn of held.splice(0)) fn();
    await net.settleDown(6);
    const out = {
      storage: [...storage.entries()],
      afterW2,
      home: w1.homeOf(key),
      w1State: w1.homes.stateOf(key),
      kept: base === w1.store.door ? (w1.store.entries.get(key)?.props ?? null) : null,
    };
    expect(out.kept).toEqual({ url: SECRET });
    w1.dispose();
    w2.dispose();
  });
});
