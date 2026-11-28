// @vitest-environment node
// WO mend A4, 2026-11-28 (U2) — THE HOST'S OWN CELLS, WRITTEN BY A PLUGIN. Every kind's driver, DOM half and menu act is
// handed the world and the docs, and the world lists the host's two cells on every where-made object
// (`behavior:vibefield_host:home`, `behavior:vibefield_host:moved`), so a plugin can write both in a transaction of its
// own. The homes take a change to either only from the host's own writes or a peer's update: a local commit of anyone
// else's is put back to what the host last knew, and nothing is dropped, claimed or put on the board for it.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { writable } from "@vibecook/ice/desk";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { LoroDoc, LoroMap } from "loro-crdt";
import { describe, expect, it } from "vitest";
import { homeOf, moveMarkOf } from "../src/field/desk/homes/home-cell";
import { startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  peerImport,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const NEWER = "https://mail.example.com/inbox?account=8";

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

/** A peer's write of one cell of `key`, imported into `d` as a peer's update is. */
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

/** What any plugin can do with the world and the docs: find the host's cells by name, and write them. */
function pluginForges(d: Desktop, key: string, device: string, withMark = true): string[] {
  d.ce.world.sync();
  const e = d.entity(key);
  if (e === undefined) throw new Error("no object");
  const cells = d.ce.world.componentsOf(e);
  const named = cells.map((c) => String((c as { name?: unknown }).name));
  const home = cells.find((c) =>
    String((c as { name?: unknown }).name).includes("vibefield_host:home"),
  );
  const mark = cells.find((c) =>
    String((c as { name?: unknown }).name).includes("vibefield_host:moved"),
  );
  const session = writable(d.ce.docs as never) as
    | {
        store: {
          transaction(
            fn: (tx: { edit(e: unknown): { set(c: unknown, v: unknown): void } }) => void,
            o?: unknown,
          ): void;
        };
      }
    | undefined;
  if (session === undefined || home === undefined || mark === undefined) return named;
  session.store.transaction(
    (tx) => {
      tx.edit(e).set(home, { device, at: "2026-11-28T00:00:00.000Z", how: "claimed" });
      if (withMark) tx.edit(e).set(mark, { device, how: "moved" });
    },
    { undoable: false },
  );
  d.ce.step(1);
  return named;
}

/** `d`'s homes, as the window starts them */
function start(d: Desktop) {
  d.homes = startDeskHomes({
    engine: d.ce,
    docId: DOC,
    door: d.store.door,
    settle: d.settles.settle,
    whereMade: WHERE_MADE,
    now: () => d.clock,
    onStood: (k) => d.stood.push(k),
    onLost: (k) => d.lost.push(k),
  });
  return d.homes;
}

/** a legacy pane `d` claimed and moved: its address in `d`'s store, off the board */
async function claimedAndMoved(d: Desktop): Promise<string> {
  const key = legacyPane(d);
  await microtasks();
  start(d);
  await microtasks();
  d.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  expect(d.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
  expect(cellOf(d, key, "page")["url"]).not.toBe(SECRET);
  return key;
}

describe("a plugin that writes the host's own cells", () => {
  it("rewriting a moved pane's home and mark: its desktop drops nothing, and the cells are put back", async () => {
    const a = desktop("a");
    const key = await claimedAndMoved(a);
    const named = pluginForges(a, key, "local-z");
    expect(named.filter((n) => n.includes("vibefield_host"))).toEqual([
      "behavior:vibefield_host:home",
      "behavior:vibefield_host:moved",
    ]);
    for (let i = 0; i < 6; i += 1) await microtasks();
    a.ce.step(1);
    for (let i = 0; i < 6; i += 1) await microtasks();
    // nothing lost: the entry stands, no drop was sent, no late loss read
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(a.store.sets.some((s) => s.drop === true)).toBe(false);
    expect(a.lost).toEqual([]);
    expect(a.homes.stateOf(key)).toBe("here");
    // and the board holds the host's own again: its home, its mark
    a.ce.world.sync();
    const e = a.entity(key) as Entity;
    expect(homeOf(a.ce.world, e)).toMatchObject({ device: "local-a", how: "claimed" });
    expect(moveMarkOf(a.ce.world, e)).toEqual({ device: "local-a", how: "moved" });
    a.dispose();
  });

  it("a write of the host's own in the same task, of another object, never takes a forge in", async () => {
    const a = desktop("a");
    const key = await claimedAndMoved(a);
    pluginForges(a, key, "local-z");
    // before any scan: the host stamps a pane it makes (an agent's place), a write of its own
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const made = a.ce.ops.spawnWidget(PANE, {
      x: 900,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: {},
      undoable: false,
    }) as Entity;
    a.homes.madeHere(made, { url: NEWER });
    for (let i = 0; i < 6; i += 1) await microtasks();
    a.ce.step(1);
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(a.lost).toEqual([]);
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    a.dispose();
  });

  it("rewriting only a moved pane's home: its desktop puts nothing of its store on the board", async () => {
    const a = desktop("a");
    const key = await claimedAndMoved(a);
    pluginForges(a, key, "local-z", false);
    for (let i = 0; i < 6; i += 1) await microtasks();
    a.ce.step(1);
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(cellOf(a, key, "page")["url"]).not.toBe(SECRET);
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    expect(a.lost).toEqual([]);
    a.dispose();
  });

  it("a peer's update of a home (an import) is the peer's word: a later local commit here never puts it back", async () => {
    const a = desktop("a");
    const key = legacyPane(a);
    await microtasks();
    const b = desktop("b", a.session.exportEnvelope(1));
    const net = link([a, b]);
    // a's fieldd has not said its id: a claims nothing and only watches
    const base = a.store.door;
    a.homes = startDeskHomes({
      engine: a.ce,
      docId: DOC,
      door: { ...base, subscribe: () => new Promise(() => undefined) },
      settle: a.settles.settle,
      whereMade: WHERE_MADE,
      now: () => a.clock,
    });
    start(b);
    await net.settleDown();
    // b's claim reaches a as an import
    expect(a.homeOf(key)).toMatchObject({ device: "local-b", how: "claimed" });
    // the person makes a note on a: a local commit of a's, not the host's, after the import
    iceMakes(a, NOTE_TYPE, {}, { x: 900, y: 40 });
    await net.settleDown();
    for (const d of [a, b])
      expect(d.homeOf(key)).toMatchObject({ device: "local-b", how: "claimed" });
    b.settles.standAll();
    await net.settleDown();
    expect(b.homes.stateOf(key)).toBe("here");
    expect(b.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    a.dispose();
    b.dispose();
  });

  it("a forge and its put-back ride one save: the desktop the object lives on never reads a loss (WO mend A5)", async () => {
    const a = desktop("a");
    const key = await claimedAndMoved(a);
    const b = desktop("b", a.session.exportEnvelope(1));
    const net = link([a, b]);
    start(b);
    await net.settleDown();
    const sets = a.store.sets.length;
    // a plugin on b forges a late loss for a's pane; b's guard puts it back in the forge's own task, so the save that
    // carries the forge carries its put-back (the transport carries what b sent in one task, as b's autosave does)
    pluginForges(b, key, "local-z");
    for (let i = 0; i < 4; i += 1) await microtasks();
    await net.settleDown();
    expect(a.lost).toEqual([]);
    expect(a.homes.stateOf(key)).toBe("here");
    expect(a.store.sets.slice(sets)).toEqual([]);
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    a.dispose();
    b.dispose();
  });

  it("a forged late loss a peer sends alone, put back in a later update, loses nothing here (WO mend A5: no window)", async () => {
    const a = desktop("a");
    const key = await claimedAndMoved(a);
    const b = desktop("b", a.session.exportEnvelope(1));
    const net = link([a, b]);
    start(b);
    await net.settleDown();
    const sets = a.store.sets.length;
    // the forge's commit and its put-back's, carried apart (no save of the window's splits them: the row does)
    net.disconnect();
    const from = b.sent.length;
    pluginForges(b, key, "local-z");
    for (let i = 0; i < 4; i += 1) await microtasks();
    const [forge, ...back] = b.sent.slice(from);
    expect(forge).toBeDefined();
    expect(back.length).toBeGreaterThan(0);
    // a reads the loss at once: its face handed over, its claim let go; never a drop, nothing on the board
    peerImport(a, forge as Uint8Array);
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.lost).toEqual([key]);
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    for (const bytes of back) peerImport(a, bytes);
    for (let i = 0; i < 6; i += 1) await microtasks();
    // put back: it lives here again once its claim settles again (what the withdrawn window spared, and only here)
    a.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.homes.stateOf(key)).toBe("here");
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(a.store.entries.get(key)?.gone).toBeUndefined();
    expect(a.store.sets.slice(sets).some((set) => set.drop === true)).toBe(false);
    expect(cellOf(a, key, "page")["url"]).not.toBe(SECRET);
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    // and a later loss (a peer's word) hands the face over again
    peerWrites(a, key, "comp:behavior:vibefield_host:home", {
      device: "local-c",
      at: "2026-11-28T00:00:00.000Z",
      how: "claimed",
    });
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.lost).toEqual([key, key]);
    a.dispose();
    b.dispose();
  });

  it("a real late loss is acted on at once: the face handed over, what the move took put back, the copy kept privately (WO mend A5)", async () => {
    const a = desktop("a");
    const key = legacyPane(a);
    await microtasks();
    const b = desktop("b", a.session.exportEnvelope(1));
    b.clock += 60_000;
    const net = link([a, b]);
    net.disconnect();
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    start(a);
    start(b);
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    // the desktops meet: b's claim wins, and a acts on its late loss at once: it puts back what it took
    net.connect();
    await net.settleDown();
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    expect(a.lost).toEqual([key]);
    expect(cellOf(b, key, "page")["url"]).toBe(SECRET);
    // b's move takes it, and a keeps its own copy privately
    b.settles.standAll();
    await net.settleDown();
    expect(b.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(a.store.entries.get(key)?.gone).toBe(true);
    a.dispose();
    b.dispose();
  });

  it("the host's own claim, move, put-back and tidy still work, and a peer's real late loss (an import) is acted on", async () => {
    const a = desktop("a");
    const key = legacyPane(a);
    await microtasks();
    const b = desktop("b", a.session.exportEnvelope(1));
    b.clock += 60_000;
    const net = link([a, b]);
    net.disconnect();
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    start(a);
    start(b);
    await microtasks();
    // a's claim stands first, offline: its move takes the address and clears the board
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    // the desktops meet: b's claim wins (an import, on a), and a puts back what it took
    net.connect();
    await net.settleDown();
    expect(a.lost).toEqual([key]);
    expect(cellOf(b, key, "page")["url"]).toBe(SECRET);
    // b's claim stands: its move takes the put-back; a, hearing b's mark (an import), lets its copy go
    b.settles.standAll();
    await net.settleDown();
    expect(b.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(a.store.entries.get(key)?.gone).toBe(true);
    // an older build navigates on the board: b, where it lives, takes it and clears the board (its tidy)
    setWidgetProps(a.session.store, a.ce.world, a.entity(key) as Entity, { url: NEWER });
    await net.settleDown();
    expect(b.store.entries.get(key)?.props["url"]).toBe(NEWER);
    expect(cellOf(b, key, "page")["url"]).toBe(SAMPLE_URL);
    for (const d of [a, b]) expect(d.homes.stateOf(key)).not.toBe("unreadable");
    a.dispose();
    b.dispose();
  });
});
