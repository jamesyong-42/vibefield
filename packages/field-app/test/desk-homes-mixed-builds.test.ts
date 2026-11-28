// @vitest-environment node
// WO mend A3, 2026-11-28 (T1) — two builds whose kinds declare different staying sets (a later build adds a staying
// prop; here one build reads `muted` as travelling), each way round: the winner must still move what the loser put back.
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import type { WhereMadeOf } from "../src/field/desk/homes/home-cell";
import { startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  DOC,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  PHONE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const OTHER_BUILD: WhereMadeOf = (type) =>
  type === PANE
    ? { travels: ["device", "deviceScaleFactor", "finish", "scheme", "muted"] }
    : type === PHONE
      ? { travels: ["model", "finish"] }
      : undefined;

/** a legacy pane claimed apart by `a` (its build `aBuild`) and `b` (`bBuild`), `b`'s claim winning, `a` losing late */
async function race(aBuild: WhereMadeOf, bBuild: WhereMadeOf) {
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
  for (const [d, whereMade] of [
    [a, aBuild],
    [b, bBuild],
  ] as const)
    d.homes = startDeskHomes({
      engine: d.ce,
      lossWait: false,
      docId: DOC,
      door: d.store.door,
      settle: d.settles.settle,
      whereMade,
      now: () => d.clock,
    });
  await microtasks();
  a.settles.standAll();
  for (let i = 0; i < 4; i += 1) await microtasks();
  net.connect();
  await net.settleDown();
  for (let r = 0; r < 4; r += 1) {
    a.settles.standAll();
    b.settles.standAll();
    await net.settleDown(6);
  }
  b.ce.world.sync();
  const out = {
    home: b.homeOf(key)?.device,
    board: cellOf(b, key, "page")["url"],
    bKeeps: b.store.entries.get(key)?.props["url"] ?? null,
  };
  a.dispose();
  b.dispose();
  return out;
}

describe("a late loss between two builds whose staying sets differ", () => {
  it("the winner moves what the loser put back, its build keeping fewer props on its Mac", async () => {
    const out = await race(WHERE_MADE, OTHER_BUILD);
    expect(out.home).toBe("local-b");
    expect(out.bKeeps).toBe(SECRET);
    expect(out.board).not.toBe(SECRET);
  });

  it("the winner moves what the loser put back, its build keeping more (a prop the loser's mark does not name)", async () => {
    const out = await race(OTHER_BUILD, WHERE_MADE);
    expect(out.home).toBe("local-b");
    expect(out.bKeeps).toBe(SECRET);
    expect(out.board).not.toBe(SECRET);
  });
});
