// @vitest-environment node
// WO mend A3, 2026-11-28 (T2) — a true put-back on the board, the loser then away (its Mac asleep), and an older build's
// write of one staying prop (a mute) before the winner's move: the winner must not wait for a loser that is not there.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { moveMarkOf } from "../src/field/desk/homes/home-cell";
import { cellOf, desktop, iceMakes, link, microtasks, PANE } from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

describe("an older build's write over a true put-back, the loser away", () => {
  it("the winner still moves the address off the board", async () => {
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
    const env = a.session.exportEnvelope(1);
    const b = desktop("b", env);
    const old = desktop("old", env);
    const ab = link([a, b]);
    const bOld = link([b, old]);
    ab.disconnect();
    bOld.disconnect();
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    a.start();
    b.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    // a meets b: a lost late and puts back its address, under a true mark
    ab.connect();
    await ab.settleDown();
    const afterPutBack = cellOf(b, key, "page")["url"];
    // a's Mac sleeps; an older build on the board mutes the pane
    ab.disconnect();
    bOld.connect();
    await bOld.settleDown();
    setWidgetProps(old.session.store, old.ce.world, old.entity(key) as Entity, { muted: true });
    await bOld.settleDown();
    // b's claim stands
    for (let r = 0; r < 3; r += 1) {
      b.settles.standAll();
      await bOld.settleDown(6);
    }
    b.ce.world.sync();
    const e = b.entity(key);
    const out = {
      afterPutBack,
      mark: e === undefined ? undefined : moveMarkOf(b.ce.world, e),
      board: cellOf(b, key, "page")["url"],
      bKeeps: b.store.entries.get(key)?.props["url"] ?? null,
      bState: b.homes.stateOf(key),
    };
    expect(out.bKeeps).toBe(SECRET);
    a.dispose();
    b.dispose();
    old.dispose();
  });
});
