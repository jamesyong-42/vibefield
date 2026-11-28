// @vitest-environment node
// WO mend A5, 2026-11-28 (never-drop) — A LATE LOSER NEVER DROPS A COPY IT HOLDS A VALUE IN, so no route loses a value:
// a loss a forge made (whichever way it reached this desktop) leaves the copy where it was, and the object comes back to
// live here with it once the forge is put back. Held three ways:
//  - the copy is kept PRIVATELY: never shown (each reader asks that the object live here), never sent to a peer, never
//    written to the board but by the put-back rule (what its move took, while one is owed);
//  - it goes when its object leaves the board, or at its daemon's prune of what is gone (`GONE_KEEP_MS` from its mark),
//    whichever comes first; and before a claim of this desktop's takes the object again, so a re-take moves the board's
//    values, never a loser's stale ones;
//  - DESIGN.md §8 says it (dated, ‹draft›).
import { type Entity, guardedTransaction } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { LoroDoc, LoroMap } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { MoveMarkCell } from "../src/field/desk/homes/home-cell";
import { keptForCopy, propsHere } from "../src/field/desk/homes/home-props";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  peerImport,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
/** a navigation the loser made while the object lived there: on no board, ever */
const PRIVATE = "https://mail.example.com/inbox?account=private-9";
const HOME = "comp:behavior:vibefield_host:home";
const MARK = "comp:behavior:vibefield_host:moved";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
const open = (...args: Parameters<typeof desktop>): Desktop => {
  const d = desktop(...args);
  opened.push(d);
  return d;
};
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

/** A pane laid with no homes running (made before homes), its address on the board. */
function legacyPane(d: Desktop): string {
  const widget = d.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  return d.keyOf(
    d.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: SECRET },
      undoable: false,
    }),
  );
}

/** An update of `d`'s board that sets (or, undefined, takes out) the object's two host cells, as a peer's save carries
 * it. */
function cellsUpdate(d: Desktop, key: string, home: unknown, mark: unknown): Uint8Array {
  const doc = new LoroDoc();
  doc.import(d.session.store.exportSnapshot());
  const from = doc.oplogVersion();
  const entity = doc.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error("no object");
  for (const [name, value] of [
    [HOME, home],
    [MARK, mark],
  ] as const)
    if (value === undefined) entity.delete(name);
    else entity.set(name, value);
  doc.commit();
  return doc.export({ mode: "update", from });
}

const text = (bytes: readonly Uint8Array[]): string =>
  bytes.map((b) => new TextDecoder("latin1").decode(b)).join("\n");

/** a alone claims the pane and moves its address off the board; b joins after, from a's document. */
async function movedOnA() {
  const a = open("a");
  const key = legacyPane(a);
  await microtasks();
  const alone = link([a]);
  a.start();
  await alone.settleDown();
  a.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  await alone.settleDown();
  if (a.store.entries.get(key)?.moved !== true) throw new Error("not moved");
  const b = open("b", a.session.exportEnvelope(1));
  const net = link([a, b]);
  b.start();
  await net.settleDown();
  a.ce.world.sync();
  const e = a.entity(key) as Entity;
  const home = { ...(a.homeOf(key) as Record<string, unknown>) };
  const mark = { ...(a.ce.world.get(e, MoveMarkCell.component) as Record<string, unknown>) };
  return { a, b, net, key, home, mark };
}

/** a pane made before homes on two desktops apart; b did more on its board first, so b's claim wins the merge. a stood
 * first, offline, moved the address into its store, and then navigated the pane there (a value on no board). */
async function raceWithPrivate() {
  const a = open("a");
  const key = legacyPane(a);
  await microtasks();
  const b = open("b", a.session.exportEnvelope(1));
  b.clock += 60_000;
  const net = link([a, b]);
  net.disconnect();
  iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
  iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
  a.start();
  b.start();
  await microtasks();
  a.settles.standAll();
  for (let i = 0; i < 4; i += 1) await microtasks();
  if (a.homes.stateOf(key) !== "here") throw new Error("a's claim did not stand");
  await a.homes.keep(key, { url: PRIVATE });
  expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: PRIVATE } });
  const sentBefore = a.sent.length;
  net.connect();
  await net.settleDown();
  b.settles.standAll();
  for (let r = 0; r < 4; r += 1) {
    for (let i = 0; i < 4; i += 1) await microtasks();
    await net.settleDown();
  }
  expect(a.homeOf(key)?.device).toBe("local-b");
  return { a, b, net, key, sentBefore };
}

describe("a late loser never drops a copy it holds a value in (WO mend A5, never-drop)", () => {
  it("a forged late loss a peer sends drops nothing here, and the object comes home with its address once it is put back", async () => {
    const { a, b, net, key, home, mark } = await movedOnA();
    // a same-account peer's forge (E7a), or one a plugin made that reached here as a peer's word: another desktop's
    // claim and that desktop's `moved` mark over the board's own digests, which reads as a late loss to a home that moved
    peerImport(
      a,
      cellsUpdate(a, key, { ...home, device: "local-z" }, { ...mark, device: "local-z" }),
    );
    await net.settleDown(6);
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    expect(a.store.sets.some((s) => s.drop === true)).toBe(false);
    expect(a.store.entries.get(key)).toMatchObject({ gone: true, props: { url: SECRET } });
    // the peer puts its forge back: the home and mark the object had
    peerImport(a, cellsUpdate(a, key, home, mark));
    await net.settleDown(6);
    a.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    await net.settleDown(6);
    expect(a.homes.stateOf(key)).toBe("here");
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.entries.get(key)?.gone).toBeUndefined();
    offs.push(publishHomes(a.homes));
    expect(deskHomesService(a.ce).forKind(PANE).homeProps(key)?.["url"]).toBe(SECRET);
    expect(cellOf(b, key, "page")["url"]).toBe(SAMPLE_URL);
  });

  it("the loser's copy is never shown, never sent, and never on a board but by the put-back of what its move took", async () => {
    const { a, b, net, key, sentBefore } = await raceWithPrivate();
    // kept, privately
    expect(a.store.entries.get(key)).toMatchObject({ gone: true, props: { url: PRIVATE } });
    expect(a.store.sets.some((s) => s.drop === true)).toBe(false);
    // never shown: no reader of this desktop's answers it
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    offs.push(publishHomes(a.homes));
    expect(deskHomesService(a.ce).forKind(PANE).homeProps(key)).toBeUndefined();
    a.ce.world.sync();
    const e = a.entity(key) as Entity;
    expect(propsHere(a.ce, e, cellOf(a, key, "page"))["url"]).not.toBe(PRIVATE);
    expect(keptForCopy(a.ce, key)).toEqual({});
    // never sent and never on a board: the put-back carried what the move took (the board's own value), and nothing else
    const sent = text(a.sent.slice(sentBefore));
    expect(sent).toContain(SECRET);
    expect(sent).not.toContain(PRIVATE);
    for (const d of [a, b]) expect(cellOf(d, key, "page")["url"]).not.toBe(PRIVATE);
    // and later changes of the board move nothing of it: the winner navigates, the loser writes nothing more
    const after = a.sent.length;
    await b.homes.keep(key, { url: "https://example.com/later" });
    iceMakes(b, NOTE_TYPE, {}, { x: 600, y: 40 });
    iceMakes(a, NOTE_TYPE, {}, { x: 600, y: 400 });
    for (let r = 0; r < 3; r += 1) {
      for (let i = 0; i < 4; i += 1) await microtasks();
      await net.settleDown();
    }
    expect(text(a.sent.slice(after))).not.toContain(PRIVATE);
    // and it stays kept privately: marked gone once, never taken back while the object lives elsewhere
    expect(a.store.sets.filter((s) => s.key === key && s.gone !== undefined)).toEqual([
      { docId: "doc-homes", key, gone: true },
    ]);
  });

  it("the loser's copy goes when its object leaves the board", async () => {
    const { a, b, net, key } = await raceWithPrivate();
    expect(a.store.entries.get(key)).toMatchObject({ gone: true, props: { url: PRIVATE } });
    b.ce.world.sync();
    const e = b.entity(key) as Entity;
    guardedTransaction(b.session.store, b.ce.world, (tx) => tx.destroy(e), { undoable: false });
    await net.settleDown(6);
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.has(key)).toBe(false);
    expect(a.store.sets.at(-1)).toEqual({ docId: "doc-homes", key, drop: true });
  });

  it("a later claim of this desktop's takes the object again with the board's values, never the loser's old copy", async () => {
    const { a, key } = await raceWithPrivate();
    expect(a.store.entries.get(key)).toMatchObject({ gone: true, props: { url: PRIVATE } });
    // the object loses its home (an older build, a peer), and a later window of this desktop claims it again
    const bytes = a.session.exportEnvelope(1);
    const store = a.store;
    a.dispose();
    opened.splice(opened.indexOf(a), 1);
    const later = open("a", bytes, { store });
    peerImport(later, cellsUpdate(later, key, undefined, undefined));
    later.ce.step(1);
    later.start();
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(later.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    later.settles.standAll();
    for (let i = 0; i < 8; i += 1) await microtasks();
    expect(later.homes.stateOf(key)).toBe("here");
    expect(store.sets.some((s) => s.drop === true && s.key === key)).toBe(true);
    expect(store.entries.get(key)?.props["url"]).not.toBe(PRIVATE);
    expect(later.homes.kept(key)?.props["url"]).not.toBe(PRIVATE);
    offs.push(publishHomes(later.homes));
    expect(deskHomesService(later.ce).forKind(PANE).homeProps(key)?.["url"]).not.toBe(PRIVATE);
  });
});
