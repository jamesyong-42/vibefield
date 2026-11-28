// @vitest-environment node
// WO mend A6, 2026-11-28 (F1) — THE HOST'S WORD IS TAKEN IN CELL BY CELL. A forged home imported straight into the store
// (the world's `inbound` reach) is read as a forge before the host's next import; that import is a peer's word on the same
// object's OTHER cell (its move's mark: a claim race's move or put-back, a same-account peer). The guard took the two cells
// in as a pair, so the forged home rode in with the peer's mark as the peer's word: a late loss here, the face handed over,
// and with a peer's moved mark the move's took put back, the person's address on the board. Now a cell still as the forge
// left it keeps its forge and what the host knew of it, and is put back. Rows e4, e2 and e3 (the control).
import type { Entity } from "@vibecook/ice";
import { LoroDoc, LoroMap } from "loro-crdt";
import { describe, expect, it } from "vitest";
import { MoveMarkCell } from "../src/field/desk/homes/home-cell";
import { guardCells, importPeer } from "../src/field/desk/homes/home-guard";
import { cellOf, type Desktop, desktop, link, microtasks, PANE } from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const HOME = "comp:behavior:vibefield_host:home";
const MARK = "comp:behavior:vibefield_host:moved";

async function setup() {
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
  a.start();
  await microtasks();
  a.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  if (a.store.entries.get(key)?.moved !== true) throw new Error("not moved");
  const b = desktop("b", a.session.exportEnvelope(2));
  const net = link([a, b]);
  b.start();
  await net.settleDown();
  a.ce.world.sync();
  const e = a.entity(key) as Entity;
  const mark = { ...(a.ce.world.get(e, MoveMarkCell.component) as Record<string, unknown>) };
  const forgedHome = { device: "local-z", at: "2026-11-28T00:00:00.000Z", how: "claimed" };
  const forgedMark = { ...mark, device: "local-z", how: "moved" };
  return { a, b, net, key, e, forgedHome, forgedMark };
}

const outcome = (a: Desktop, key: string) => ({
  kept: a.store.entries.get(key)?.props["url"] ?? null,
  dropped: a.store.sets.some((s) => s.drop === true && s.key === key),
  home: a.homeOf(key)?.device,
});

function forgedHomeOnly(d: Desktop, key: string, home: unknown): Uint8Array {
  const doc = new LoroDoc();
  doc.import(d.session.store.exportSnapshot());
  const from = doc.oplogVersion();
  const entity = doc.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error("no object");
  entity.set(HOME, home);
  doc.commit();
  return doc.export({ mode: "update", from });
}

describe("the host's word, cell by cell (WO mend A6, F1)", () => {
  it("e4: a forged home alone (store.applyRemote), read as a forge, then a peer's import that changes that object's mark", async () => {
    const { a, b, net, key, forgedHome, forgedMark } = await setup();
    net.disconnect();
    a.session.store.applyRemote(forgedHomeOnly(a, key, forgedHome));
    // a peer's word on the same object's mark (a loser's restored mark, say), built on a board that never held the forge
    const doc = new LoroDoc();
    doc.import(b.session.store.exportSnapshot());
    const from = doc.oplogVersion();
    const entity = doc.getMap("entities").get(key);
    if (!(entity instanceof LoroMap)) throw new Error("no object");
    entity.set(MARK, { ...forgedMark, device: "local-b", how: "moved" });
    doc.commit();
    const g = guardCells(a.ce, a.session);
    g.check();
    const before = g.forged(key);
    importPeer(a.session, doc.export({ mode: "update", from }));
    const afterImport = g.forged(key);
    for (let i = 0; i < 8; i += 1) await microtasks();
    const entry = a.store.entries.get(key);
    const out = {
      ...outcome(a, key),
      boardUrl: cellOf(a, key, "page")["url"],
      forgedBeforeImport: before,
      forgedAfterImport: afterImport,
      gone: entry?.gone === true,
      lost: a.lost?.includes?.(key),
    };
    console.log(`e4: ${JSON.stringify(out)}`);
    expect(out.home).toBe("local-a");
    expect(out.boardUrl).not.toBe(SECRET);
  });

  it("e2: a forged home alone, peer mark restored (store.applyRemote), then a peer's import that changes that object's mark", async () => {
    const { a, b, net, key, forgedHome, forgedMark } = await setup();
    net.disconnect();
    a.session.store.applyRemote(forgedHomeOnly(a, key, forgedHome));
    // a peer's word on the same object's mark (a loser's restored mark, say), built on a board that never held the forge
    const doc = new LoroDoc();
    doc.import(b.session.store.exportSnapshot());
    const from = doc.oplogVersion();
    const entity = doc.getMap("entities").get(key);
    if (!(entity instanceof LoroMap)) throw new Error("no object");
    entity.set(MARK, { ...forgedMark, device: "local-b", how: "restored" });
    doc.commit();
    const g = guardCells(a.ce, a.session);
    const before = g.forged(key);
    importPeer(a.session, doc.export({ mode: "update", from }));
    const afterImport = g.forged(key);
    for (let i = 0; i < 8; i += 1) await microtasks();
    const entry = a.store.entries.get(key);
    const out = {
      ...outcome(a, key),
      boardUrl: cellOf(a, key, "page")["url"],
      forgedBeforeImport: before,
      forgedAfterImport: afterImport,
      gone: entry?.gone === true,
      lost: a.lost?.includes?.(key),
    };
    console.log(`e2: ${JSON.stringify(out)}`);
    expect(out.home).toBe("local-a");
    expect(out.boardUrl).not.toBe(SECRET);
  });

  it("e3: CONTROL, the peer touches the page cell, not the host cells (store.applyRemote), then a peer's import that changes that object's mark", async () => {
    const { a, b, net, key, forgedHome } = await setup();
    net.disconnect();
    a.session.store.applyRemote(forgedHomeOnly(a, key, forgedHome));
    // a peer's word on another cell of the same object, built on a board that never held the forge
    const doc = new LoroDoc();
    doc.import(b.session.store.exportSnapshot());
    const from = doc.oplogVersion();
    const entity = doc.getMap("entities").get(key);
    if (!(entity instanceof LoroMap)) throw new Error("no object");
    entity.set("comp:reader:unrelated", { n: 1 });
    doc.commit();
    const g = guardCells(a.ce, a.session);
    g.check();
    const before = g.forged(key);
    importPeer(a.session, doc.export({ mode: "update", from }));
    const afterImport = g.forged(key);
    for (let i = 0; i < 8; i += 1) await microtasks();
    const entry = a.store.entries.get(key);
    const out = {
      ...outcome(a, key),
      boardUrl: cellOf(a, key, "page")["url"],
      forgedBeforeImport: before,
      forgedAfterImport: afterImport,
      gone: entry?.gone === true,
      lost: a.lost?.includes?.(key),
    };
    console.log(`e3: ${JSON.stringify(out)}`);
    expect(out.home).toBe("local-a");
    expect(out.boardUrl).not.toBe(SECRET);
  });
});
