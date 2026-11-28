// @vitest-environment node
// WO mend A2, 2026-11-28 (R3) — how this build reads a home cell and a move mark that a later build wrote with a `how`
// this build does not know: as a cell it cannot read, never as no cell.
import { LoroDoc, LoroMap } from "loro-crdt";
import { describe, expect, it } from "vitest";
import { moveMarkOf, readHome } from "../src/field/desk/homes/home-cell";
import { type Desktop, desktop, microtasks, PANE, peerImport } from "./desk-homes-fixture";

function peerWrites(d: Desktop, key: string, name: string, value: unknown): void {
  const doc = new LoroDoc();
  doc.import(d.session.store.exportSnapshot());
  const from = doc.oplogVersion();
  const entity = doc.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error(`no object ${key}`);
  entity.set(name, value);
  doc.commit();
  peerImport(d, doc.export({ mode: "update", from }));
  d.ce.step(1);
}

describe("a later build's how", () => {
  it("reads", async () => {
    const a = desktop("a");
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = a.keyOf(
      a.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: {},
        undoable: false,
      }),
    );
    await microtasks();
    peerWrites(a, key, "comp:behavior:vibefield_host:home", {
      device: "local-z",
      at: "2026-11-28T00:00:00.000Z",
      how: "adopted",
    });
    peerWrites(a, key, "comp:behavior:vibefield_host:moved", { device: "local-z", how: "handed" });
    a.ce.world.sync();
    const e = a.entity(key);
    if (e === undefined) throw new Error("gone");
    const out = { home: readHome(a.ce.world, e), mark: moveMarkOf(a.ce.world, e) };
    a.homes = undefined as never;
    expect(out.home.is).toBe("unreadable");
    expect(out.mark).toBe("unreadable");
  });
});
