// @vitest-environment node
// WO mend A2, 2026-11-28 (R2) — a late loss that arrives while this desktop's own move is between its store write and
// its board clear: the winner must never be left on the sample page.
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { moveMarkOf } from "../src/field/desk/homes/home-cell";
import type { HomeDoor } from "../src/field/desk/homes/home-door";
import { startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  DOC,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

describe("a late loss during this desktop's own move", () => {
  it("still gets the values to the winner", async () => {
    const a = desktop("a");
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = a.keyOf(
      a.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { url: SECRET },
        undoable: false,
      }),
    );
    await microtasks();
    const b = desktop("b", a.session.exportEnvelope(1));
    const net = link([a, b]);
    net.disconnect();
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    // a's fieldd answers the move's store write only when the row says so
    const held: (() => void)[] = [];
    const base = a.store.door;
    const door: HomeDoor = {
      ...base,
      set: (params) =>
        params.moved === true
          ? new Promise((resolve, reject) =>
              held.push(() => void base.set(params).then(resolve, reject)),
            )
          : base.set(params),
    };
    a.homes = startDeskHomes({
      engine: a.ce,
      docId: DOC,
      door,
      settle: a.settles.settle,
      whereMade: WHERE_MADE,
      now: () => a.clock,
      onLost: (k) => a.lost.push(k),
    });
    b.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(held.length).toBe(1);
    // the merge lands while a's store write is out: b's claim wins
    net.connect();
    await net.settleDown();
    expect(a.homeOf(key)?.device).toBe("local-b");
    // a's fieldd answers; the move goes on to its clear
    for (const fn of held.splice(0)) fn();
    await net.settleDown();
    b.settles.standAll();
    await net.settleDown(8);
    const out = {
      mark: (() => {
        b.ce.world.sync();
        const e = b.entity(key);
        return e === undefined ? undefined : moveMarkOf(b.ce.world, e);
      })(),
      board: cellOf(b, key, "page")["url"],
      aKeeps: a.store.entries.get(key)?.props["url"] ?? null,
      bKeeps: b.store.entries.get(key)?.props["url"] ?? null,
      bState: b.homes.stateOf(key),
    };
    expect(out.bKeeps).toBe(SECRET);
    a.dispose();
    b.dispose();
  });
});
