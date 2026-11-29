// @vitest-environment node
// WO mend A (2026-11-28) — the homes' core: no claim loses what stays (A1), an unreadable
// home is left alone (A2), the homes ask fieldd again (A5), a desktop not yet known stamps provisionally and says why
// (A6), a desk fails closed only where nothing is known (A8), a legacy claim reads its board until its
// move lands (A9), staying values never stay on the board where the object lives (A10), kept props are marked gone
// (A11), and a covered face is told when its home moves between two other desktops (A12). Real engines and documents;
// each desktop's fieldd a fake of its doors; the transport between desktops a timer's.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { LoroDoc, LoroMap } from "loro-crdt";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moveMarkOf, staysPrint } from "../src/field/desk/homes/home-cell";
import type { HomeDoor } from "../src/field/desk/homes/home-door";
import { propsHere } from "../src/field/desk/homes/home-props";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import {
  type HomeReadings,
  MAX_PUT_BACKS,
  type PendingHomes,
  publishHomes,
  startDeskHomes,
} from "../src/field/desk/homes/homes";
import { buildRegistry } from "../src/field-engine";
import { createLiveGate } from "../src/surfaces/live/live-gate";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
  PHONE,
  peerImport,
  WHERE_MADE,
} from "./desk-homes-fixture";
import { HOME_CELL } from "./desk-kinds-bundled";

const SECRET = "https://mail.example.com/inbox?account=7";
const NEWER = "https://mail.example.com/inbox?account=8";
const OLDER = "https://mail.example.com/inbox?account=6";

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
function legacyPane(d: Desktop, props: Record<string, unknown> = { url: SECRET }): string {
  const widget = d.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  return d.keyOf(
    d.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props,
      undoable: false,
    }),
  );
}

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
  extra: {
    memory?: HomeReadings;
    later?: (fn: () => void) => () => void;
    pending?: PendingHomes;
    /** BP mend 4: what this desktop adds to an object made here (a new pane's browser profile) */
    madeStays?: Parameters<typeof startDeskHomes>[0]["madeStays"];
  } = {},
) {
  const { madeStays, ...rest } = extra;
  d.homes = startDeskHomes({
    engine: d.ce,
    docId: DOC,
    door,
    settle: d.settles.settle,
    whereMade: WHERE_MADE,
    now: () => d.clock,
    onStood: (key) => d.stood.push(key),
    onLost: (key) => d.lost.push(key),
    ...rest,
    // BP mend 4: handed only when the row gives one (the dep is optional, never undefined)
    ...(madeStays === undefined ? {} : { madeStays }),
  });
  return d.homes;
}

/** A newer peer's write of a cell `name` = `value` on the object `key`, carried as its save carries it. */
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

const markOn = (d: Desktop, key: string) => {
  d.ce.world.sync();
  const e = d.entity(key);
  return e === undefined ? undefined : moveMarkOf(d.ce.world, e);
};

describe("no interleaving of two claims loses a staying value (A1)", () => {
  /** A pane made before homes on two desktops apart; b did more on its board first, so b's claim wins the merge. */
  async function race(props?: Record<string, unknown>) {
    const a = open("a");
    const key = legacyPane(a, props);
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
    // a stands first, offline: it moves the address into its store and clears the board, marking its clear
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(markOn(a, key)).toEqual({ device: "local-a", how: "moved" });
    return { a, b, net, key };
  }

  it("a late loser that moved puts back what it took, keeps it until the winner moved it, then keeps it privately", async () => {
    const { a, b, net, key } = await race();
    net.connect();
    await net.settleDown();
    expect(a.homeOf(key)?.device).toBe("local-b");
    expect(a.lost).toEqual([key]);
    // never dropped: put back on the board, its own mark saying so
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.sets.some((set) => set.drop === true)).toBe(false);
    expect(cellOf(b, key, "page")["url"]).toBe(SECRET);
    expect(markOn(b, key)).toEqual({ device: "local-a", how: "restored" });
    // the winner stands: its move takes the put-back, and only then does the loser let it go
    b.settles.standAll();
    await net.settleDown();
    expect(b.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(cellOf(b, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(markOn(a, key)).toEqual({ device: "local-b", how: "moved" });
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(a.store.entries.get(key)?.gone).toBe(true);
    expect(b.homes.stateOf(key)).toBe("here");
  });

  it("a winner whose move reads another desktop's clear keeps nothing as moved, and moves once the put-back lands", async () => {
    const { a, b, net, key } = await race();
    // one carry, then apart again: b holds a's clear, and a's put-back has not reached it
    net.connect();
    net.carryNow();
    net.disconnect();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(b.homeOf(key)?.device).toBe("local-b");
    expect(markOn(b, key)).toEqual({ device: "local-a", how: "moved" });
    b.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(b.homes.stateOf(key)).toBe("here");
    // the defaults a's clear left are never kept as the pane's values
    expect(b.store.sets.filter((set) => set.moved === true)).toEqual([]);
    expect(b.store.entries.get(key)?.moved).toBeUndefined();
    net.connect();
    await net.settleDown();
    expect(b.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(cellOf(b, key, "page")["url"]).toBe(SAMPLE_URL);
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(a.store.entries.get(key)?.gone).toBe(true);
  });

  // the put-back, bounded (ruled 2026-11-28): a legacy claim's late-loss race alone, the board's own values from before the
  // claim alone, and lifted when the winner's mark lands
  it("puts back the board's own values from before the claim, never a write the loser made after it", async () => {
    const { a, b, net, key } = await race();
    // the person navigates on a while a's claim stood offline: kept on a, newer than the board's value
    await a.homes.keep(key, { url: NEWER });
    expect(a.store.entries.get(key)?.props["url"]).toBe(NEWER);
    net.connect();
    await net.settleDown();
    expect(a.homeOf(key)?.device).toBe("local-b");
    // the board gets back what it held before the claim, and nothing written since
    expect(cellOf(b, key, "page")["url"]).toBe(SECRET);
    expect(cellOf(a, key, "page")["url"]).toBe(SECRET);
    b.settles.standAll();
    await net.settleDown();
    expect(b.store.entries.get(key)?.props["url"]).toBe(SECRET);
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(a.store.entries.get(key)?.gone).toBe(true);
  });

  it("lifts the put-back once the winner's mark lands: the board holds none of it again, on every desktop", async () => {
    const { a, b, net, key } = await race();
    net.connect();
    await net.settleDown();
    expect(cellOf(a, key, "page")["url"]).toBe(SECRET);
    b.settles.standAll();
    await net.settleDown();
    for (const d of [a, b]) {
      expect(markOn(d, key)).toEqual({ device: "local-b", how: "moved" });
      expect(cellOf(d, key, "page")).toEqual({ url: SAMPLE_URL, runAddress: "" });
    }
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(a.store.entries.get(key)?.gone).toBe(true);
  });

  it("never puts back for an object made after homes: a winning home that is a desktop's stamp gets nothing back", async () => {
    const a = open("a");
    const key = legacyPane(a);
    a.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    const sent = a.sent.length;
    // the board now says another desktop MADE it (a stamp, never a legacy claim)
    peerWrites(a, key, HOME_CELL, {
      device: "local-b",
      at: "2026-11-28T00:00:00.000Z",
      how: "made",
    });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    expect(a.lost).toEqual([key]);
    // nothing is put back on the board, and what a keeps is left alone, never dropped
    expect(a.sent.length).toBe(sent);
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(markOn(a, key)).toEqual({ device: "local-a", how: "moved" });
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.sets.some((set) => set.drop === true)).toBe(false);
  });

  it("a late loser never drops on a home's mark whose names this build cannot read (WO mend A4, 2026-11-28, V1)", async () => {
    const { a, b, net, key } = await race();
    net.connect();
    await net.settleDown();
    expect(a.lost).toEqual([key]);
    // the home's mark arrives in a form this build cannot read name by name (a later build's)
    peerWrites(a, key, "comp:behavior:vibefield_host:moved", {
      device: "local-b",
      how: "moved",
      fp: "a later;form",
    });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.sets.some((x) => x.drop === true)).toBe(false);
    void b;
  });

  it("a loser leaves a true put-back of another loser's standing: it never writes its own over it (WO mend A2, R11)", async () => {
    const { a, b, net, key } = await race();
    net.connect();
    await net.settleDown();
    expect(markOn(a, key)).toEqual({ device: "local-a", how: "restored" });
    // another loser's put-back lands over a's (its own values, its own true mark)
    const e = a.entity(key) as Entity;
    const widget = a.ce.catalog.widget(PANE);
    const travels = WHERE_MADE(PANE)?.travels ?? [];
    if (widget === undefined) throw new Error("no pane");
    const other = "https://mail.example.com/inbox?account=9";
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: other, runAddress: "" });
    a.ce.world.sync();
    peerWrites(a, key, "comp:behavior:vibefield_host:moved", {
      device: "local-c",
      how: "restored",
      fp: staysPrint(a.ce.world, e, widget, travels),
    });
    const sent = a.sent.length;
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(markOn(a, key)).toEqual({ device: "local-c", how: "restored" });
    expect(a.sent.length).toBe(sent);
    void b;
  });

  it("a loser puts back what another build's standing put-back leaves out: a prop that build does not keep (WO mend A3, T1)", async () => {
    const { a, net, key } = await race({ url: SECRET, muted: true });
    net.connect();
    await net.settleDown();
    expect(cellOf(a, key, "props")["muted"]).toBe(true);
    // a loser of a build that reads `muted` as travelling put back over a's: its page, a clear's mute, its own true mark
    const e = a.entity(key) as Entity;
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    peerWrites(a, key, "comp:vibefield.browser-pane:props", {
      ...cellOf(a, key, "props"),
      muted: false,
    });
    a.ce.world.sync();
    const fewer = [...(WHERE_MADE(PANE)?.travels ?? []), "muted"];
    peerWrites(a, key, "comp:behavior:vibefield_host:moved", {
      device: "local-c",
      how: "restored",
      fp: staysPrint(a.ce.world, e, widget, fewer),
    });
    for (let i = 0; i < 4; i += 1) await microtasks();
    // a keeps `muted` on its Mac: it puts its mute back, under its own mark, and the address stands as it was
    expect(cellOf(a, key, "props")["muted"]).toBe(true);
    expect(cellOf(a, key, "page")["url"]).toBe(SECRET);
    expect(markOn(a, key)).toEqual({ device: "local-a", how: "restored" });
  });

  it("a loser puts back again whenever its put-back is overwritten, up to its bound a session (WO mend A2, R1, R11)", async () => {
    const { a, net, key } = await race();
    net.connect();
    await net.settleDown();
    expect(cellOf(a, key, "page")["url"]).toBe(SECRET);
    const putBack: boolean[] = [];
    for (let i = 0; i < MAX_PUT_BACKS + 3; i += 1) {
      // a clear of another desktop's, its mark not true of the values it left: a's put-back was overwritten
      peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: SAMPLE_URL, runAddress: "" });
      peerWrites(a, key, "comp:behavior:vibefield_host:moved", {
        device: "local-c",
        how: "moved",
        fp: `x${i}`,
      });
      for (let r = 0; r < 4; r += 1) await microtasks();
      putBack.push(cellOf(a, key, "page")["url"] === SECRET);
    }
    // it puts back again (WO mend A3, T6: a bound of one would put back none of these), and the first put-back was one
    // of the bound's: the bound's rest, then it stops
    expect(putBack.filter(Boolean).length).toBeGreaterThan(1);
    expect(putBack.filter(Boolean)).toHaveLength(MAX_PUT_BACKS - 1);
    expect(putBack.slice(MAX_PUT_BACKS - 1).some(Boolean)).toBe(false);
  });

  it("a loser that moved only its kind's defaults keeps nothing, and puts nothing back", async () => {
    const a = open("a");
    const key = legacyPane(a, {});
    await microtasks();
    const b = open("b", a.session.exportEnvelope(1));
    const net = link([a, b]);
    net.disconnect();
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    a.start();
    b.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    net.connect();
    await net.settleDown();
    expect(a.homeOf(key)?.device).toBe("local-b");
    expect(a.store.entries.has(key)).toBe(false);
    expect(markOn(b, key)).toBeUndefined();
  });
});

describe("a home this build cannot read is left alone (A2)", () => {
  it("is neither claimed, nor run, nor lost: what this desktop keeps for it is never dropped", async () => {
    const a = open("a");
    const key = legacyPane(a);
    await microtasks();
    // a home this build cannot read (a peer's: its desktop empty, which strata decodes and the contract refuses), and
    // something this desktop keeps for the object. (A word strata's schema does not know, a later build's `how`, strata
    // decodes as no cell at all: petition WO-mendA-1.)
    peerWrites(a, key, HOME_CELL, { device: "", at: "2026-11-28T00:00:00.000Z", how: "made" });
    await a.store.door.set({ docId: DOC, key, patch: { url: SECRET }, moved: true });
    const sent = a.sent.length;
    a.start();
    await microtasks();
    await microtasks();
    expect(a.homes.stateOf(key)).toBe("unreadable");
    expect(a.homes.refusal(key)).toMatch(/cannot read/);
    // nothing written of it: no claim over the cell, nothing dropped from the store
    expect(a.sent.length).toBe(sent);
    expect(a.store.sets.filter((set) => set.drop === true)).toEqual([]);
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    offs.push(publishHomes(a.homes));
    expect(deskHomesService(a.ce, undefined, WHERE_MADE).livesHere(key)).toBe(false);
    expect(
      createLiveGate({ engine: a.ce, registry: buildRegistry(), homes: () => a.homes })(key),
    ).toEqual({
      refused: expect.stringMatching(/cannot read/),
    });
  });
});

describe("the homes ask fieldd again (A5)", () => {
  it("asks again once the client reconnects: after a subscribe refused as the socket closed, and after one that ended", async () => {
    const a = open("a");
    const hand = handDoor(a);
    hand.set({ is: "refuse", refusal: { kind: "UNAVAILABLE", retryable: true } });
    const homes = startOver(a, hand.door);
    await microtasks();
    expect(homes.device()).toBeUndefined();
    hand.set({ is: "pass" });
    hand.reconnect();
    await microtasks();
    expect(hand.asked()).toBe(2);
    expect(homes.device()).toBe("local-a");
    // the subscription ends (a replay fieldd refused): asked again at the next reconnect, and its frame read
    hand.end();
    await a.store.door.set({ docId: DOC, key: "k-later", patch: { muted: true } });
    hand.reconnect();
    await microtasks();
    expect(hand.asked()).toBe(3);
    expect(homes.kept("k-later")?.props).toEqual({ muted: true });
  });
});

describe("a desktop not known yet (A6)", () => {
  it("stamps a making provisionally, so no other desktop claims it, and again with its id once known, keeping what was handed", async () => {
    const a = open("a");
    const b = open("b", a.session.exportEnvelope(1));
    const net = link([a, b]);
    const hand = handDoor(a);
    hand.set({ is: "hold" });
    startOver(a, hand.door);
    b.start();
    await net.settleDown();
    // the host makes a pane on a (a link card's drop) while a's fieldd has not said its id
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const e = a.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: {},
      undoable: false,
    }) as Entity;
    a.homes.madeHere(e, { url: SECRET });
    const key = a.keyOf(e);
    expect(a.homeOf(key)?.device).toMatch(/^pending-/);
    expect(a.homes.stateOf(key)).toBe("settling");
    await net.settleDown();
    // b holds it homed, never claims it, and keeps nothing for it
    expect(b.homeOf(key)?.device).toMatch(/^pending-/);
    expect(b.homes.stateOf(key)).toBe("elsewhere");
    expect(b.store.sets).toEqual([]);
    // a's fieldd answers: stamped with its id, and what its maker handed is kept
    hand.release();
    await net.settleDown();
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    expect(b.homeOf(key)?.device).toBe("local-a");
    expect(a.homes.stateOf(key)).toBe("here");
    expect(a.store.entries.get(key)?.props).toEqual({ url: SECRET });
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
  });

  // BP mend 4 (2026-11-29): the profile used last, handed over in mend A3's stamped loop (the hook as the re-base threaded
  // it): a pane made while this desktop is not known keeps it once stamped again; what its maker handed outranks it
  it("BP-S4 through A6: a pane made while not known keeps the profile used last once stamped again; a maker's own outranks it", async () => {
    const WORK = "p-work0000000000000000";
    const HOME = "p-home0000000000000000";
    const a = open("a");
    const hand = handDoor(a);
    hand.set({ is: "hold" });
    startOver(a, hand.door, {
      madeStays: (type, handed) =>
        type === PANE && handed?.["profile"] === undefined ? { profile: WORK } : {},
    });
    await microtasks();
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const make = (stays?: Record<string, unknown>): string => {
      const e = a.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: {},
        undoable: false,
      }) as Entity;
      a.homes.madeHere(e, stays);
      return a.keyOf(e);
    };
    const plain = make();
    const named = make({ url: SECRET, profile: HOME });
    // and one ICE made (a tray's lay, a copy), handing nothing
    iceMakes(a, PANE, {}, { x: 900, y: 40 });
    await microtasks();
    const iced = keysOf(a, PANE).find((key) => key !== plain && key !== named);
    if (iced === undefined) throw new Error("no ICE pane");
    for (const key of [plain, named, iced]) expect(a.homeOf(key)?.device).toMatch(/^pending-/);
    expect(a.store.sets).toEqual([]);
    hand.release();
    await microtasks();
    await microtasks();
    for (const key of [plain, named, iced]) expect(a.homeOf(key)?.device).toBe("local-a");
    expect(a.store.entries.get(plain)?.props).toEqual({ profile: WORK });
    expect(a.store.entries.get(named)?.props).toEqual({ url: SECRET, profile: HOME });
    expect(a.store.entries.get(iced)?.props).toEqual({ profile: WORK });
    // and nothing of the profile is on the board: each pane's own cell keeps its kind's default
    for (const key of [plain, named, iced]) expect(cellOf(a, key, "props")["profile"]).toBe("");
  });

  it("says fieldd's UNAVAILABLE while it refuses to say the desktop, and runs nothing", async () => {
    const a = open("a");
    const key = legacyPane(a);
    const hand = handDoor(a);
    const details = { service: "objects.home", state: "device-id-not-kept" };
    hand.set({ is: "refuse", refusal: { kind: "UNAVAILABLE", retryable: false, details } });
    const homes = startOver(a, hand.door);
    await microtasks();
    expect(homes.unavailable()).toEqual(details);
    expect(homes.stateOf(key)).toBe("unhomed");
    expect(homes.refusal(key)).toContain("UNAVAILABLE objects.home: device-id-not-kept");
    offs.push(publishHomes(homes));
    const service = deskHomesService(a.ce, undefined, WHERE_MADE);
    expect(service.livesHere(key)).toBe(false);
    expect(service.waiting?.(key)).toEqual({ why: "unavailable", ...details });
    // nothing claimed: the board holds no home for it
    expect(a.homeOf(key)).toBeUndefined();
  });
});

describe("a desk fails closed only where nothing is known (A8)", () => {
  it("never known: a where-made object is closed, its face refused, its staying props at their defaults", async () => {
    const a = open("a");
    const key = legacyPane(a);
    const e = a.entity(key) as Entity;
    // no homes started for this desk (a desk mounted with no board id)
    const service = deskHomesService(a.ce, undefined, WHERE_MADE);
    expect(service.livesHere(key)).toBe(false);
    expect(service.homeOf(key)).toBeNull();
    expect(service.homeProps(key)).toBeUndefined();
    expect(service.waiting?.(key)).toEqual({
      why: "unavailable",
      service: "objects.home",
      state: "not-started",
    });
    // and the view a kind is handed says it as the whole does (WO mend B's per-kind view, B5)
    expect(service.forKind(PANE).waiting?.(key)).toEqual(service.waiting?.(key));
    const gate = createLiveGate({
      engine: a.ce,
      registry: buildRegistry(),
      homes: () => null,
      whereMade: WHERE_MADE,
    });
    expect(gate(key)).toEqual({ refused: expect.stringMatching(/not known on this desk/) });
    expect(propsHere(a.ce, e, { url: SECRET }, WHERE_MADE)["url"]).toBe(SAMPLE_URL);
  });

  it("known, then the subscription drops: what lives here stays live, and the next frame is read over it", async () => {
    const a = open("a");
    const hand = handDoor(a);
    const homes = startOver(a, hand.door);
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    await homes.keep(key, { url: SECRET });
    expect(homes.stateOf(key)).toBe("here");
    hand.end();
    await microtasks();
    expect(homes.stateOf(key)).toBe("here");
    expect(homes.kept(key)?.props["url"]).toBe(SECRET);
    expect(
      createLiveGate({ engine: a.ce, registry: buildRegistry(), homes: () => homes })(key),
    ).toEqual({
      type: PANE,
    });
    // fieldd changed meanwhile: asked again at the reconnect, its frame read
    await a.store.door.set({ docId: DOC, key, patch: { url: NEWER } });
    hand.reconnect();
    await microtasks();
    expect(homes.kept(key)?.props["url"]).toBe(NEWER);
  });

  it("homes started again in one page over the same fieldd begin from the window's last reading before it answers, then read its next frame", async () => {
    const memory: HomeReadings = new Map();
    const a = open("a");
    const first = startOver(a, a.store.door, { memory });
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    await first.keep(key, { url: SECRET });
    await microtasks();
    expect(first.stateOf(key)).toBe("here");
    // the homes start over in the same page, over the same fieldd, and it has not answered yet
    first.dispose();
    const hand = handDoor(a);
    hand.set({ is: "hold" });
    const again = startOver(a, hand.door, { memory });
    await microtasks();
    expect(again.stateOf(key)).toBe("here");
    expect(again.kept(key)?.props["url"]).toBe(SECRET);
    await a.store.door.set({ docId: DOC, key, patch: { url: NEWER } });
    hand.release();
    await microtasks();
    expect(again.kept(key)?.props["url"]).toBe(NEWER);
    expect(memory.get(DOC)?.device).toBe("local-a");
  });
});

describe("the homes' core, second pass (WO mend A2, 2026-11-28)", () => {
  it("R11: a late loser never drops values it did not move: what it kept for an object made here stays", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    await a.homes.keep(key, { url: SECRET });
    // a write it did not make names another desktop's claim (a misbehaving peer)
    peerWrites(a, key, HOME_CELL, {
      device: "local-b",
      at: "2026-11-28T00:00:00.000Z",
      how: "claimed",
    });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.sets.some((set) => set.drop === true)).toBe(false);
  });

  it("R9: a late loser leaves what it keeps alone while its kind is not in this window's catalog", async () => {
    const a = open("a");
    const key = legacyPane(a);
    // this desktop moved the pane in an earlier session; now another desktop's claim names it
    await a.store.door.set({
      docId: DOC,
      key,
      patch: { url: SECRET },
      moved: true,
      took: { url: SECRET },
    });
    peerWrites(a, key, HOME_CELL, {
      device: "local-b",
      at: "2026-11-28T00:00:00.000Z",
      how: "claimed",
    });
    // this window's catalog lacks the pane's kind (its plugin off), while the window still reads it as where-made
    const catalog = { ...a.ce.catalog, widget: () => undefined };
    const engine = new Proxy(a.ce, {
      get: (target, name) =>
        name === "catalog"
          ? catalog
          : (target as unknown as Record<string | symbol, unknown>)[name],
    });
    a.homes = startDeskHomes({
      engine,
      docId: DOC,
      door: a.store.door,
      settle: a.settles.settle,
      whereMade: WHERE_MADE,
      onLost: (k) => a.lost.push(k),
    });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.lost).toEqual([key]);
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.sets.some((set) => set.drop === true)).toBe(false);
  });

  it("R10: a keep fieldd refuses at its bound is said, and a move it refuses so is never asked again every few seconds", async () => {
    const full = {
      kind: "RESOURCE_EXHAUSTED",
      retryable: false,
      message: "as many objects as it may",
    };
    const a = open("a");
    const key = legacyPane(a);
    const base = a.store.door;
    const door: HomeDoor = { ...base, set: () => Promise.reject(full) };
    const keepFailed: string[] = [];
    const moveFailed: string[] = [];
    let retries = 0;
    a.homes = startDeskHomes({
      engine: a.ce,
      docId: DOC,
      door,
      settle: a.settles.settle,
      whereMade: WHERE_MADE,
      now: () => a.clock,
      later: () => {
        retries += 1;
        return () => undefined;
      },
      onKeepFailed: (k) => keepFailed.push(k),
      onMoveFailed: (k) => moveFailed.push(k),
    });
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    // the claim's move was refused: said, and not asked again
    expect(moveFailed).toEqual([key]);
    expect(retries).toBe(0);
    // a maker's handed address, refused: said, never swallowed
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const e = a.ce.ops.spawnWidget(PANE, {
      x: 900,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: {},
      undoable: false,
    }) as Entity;
    a.homes.madeHere(e, { url: NEWER });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(keepFailed).toEqual([a.keyOf(e)]);
  });

  it("R12: a homeless object on a board open read-only here says a state that does not end, never Checking", () => {
    const a = open("a");
    const key = legacyPane(a);
    offs.push(
      publishHomes({
        engine: a.ce,
        stateOf: (k: string) => (k === key ? "unhomed" : undefined),
        unavailable: () => undefined,
        boardReadOnly: () => true,
        subscribe: () => () => undefined,
      } as never),
    );
    expect(deskHomesService(a.ce, undefined, WHERE_MADE).waiting?.(key)).toEqual({
      why: "unavailable",
      service: "objects.home",
      state: "board-read-only",
    });
  });

  it("R13: a prop taken out while a claim's move waits is never brought back from the board, agentRun above all", async () => {
    const a = open("a");
    const key = legacyPane(a, { url: SECRET, agentRun: "run-7" });
    a.start();
    await microtasks();
    a.store.fail.beforeNext = true; // the first move fails: it waits
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    await a.homes.keep(key, { agentRun: null });
    expect(a.homes.kept(key)?.props["agentRun"]).toBe("");
    a.homes.dispose();
    a.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true });
    expect(a.store.entries.get(key)?.props["agentRun"]).toBe("");
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(cellOf(a, key, "props")["agentRun"]).toBe("");
  });

  it("cost 2: an older build's fresh write of a claimed object's staying prop is taken into the store; a re-assert is cleared", async () => {
    const a = open("a");
    const key = legacyPane(a);
    a.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    // a re-assert of what the move took: cleared, the store unchanged
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: SECRET, runAddress: "" });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    // an older build navigates: its fresh address is taken, then cleared off the board
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: NEWER, runAddress: "" });
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.entries.get(key)?.props["url"]).toBe(NEWER);
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    // and again: each fresh write is taken, never only the first
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: OLDER, runAddress: "" });
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.entries.get(key)?.props["url"]).toBe(OLDER);
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    // a newer word of this desktop's wins over an older build's not yet cleared: never taken over it
    const mine = "https://mail.example.com/inbox?account=5";
    await a.homes.keep(key, { url: mine });
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: NEWER, runAddress: "" });
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.entries.get(key)?.props["url"]).toBe(mine);
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
  });

  it("cost 3: a making stamped provisionally in a session that closed is stamped again in a later one, once the desktop is known", async () => {
    const kept = new Map<string, readonly string[]>();
    const pending = {
      load: (docId: string) => kept.get(docId) ?? [],
      save: (docId: string, ids: readonly string[]) => void kept.set(docId, [...ids]),
    };
    const a = open("a");
    const hand = handDoor(a);
    hand.set({ is: "hold" });
    startOver(a, hand.door, { pending });
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    const first = a.homeOf(key)?.device;
    expect(first).toMatch(/^pending-/);
    expect(kept.get(DOC)).toEqual([first]);
    // that window closes before its desktop is known; a later session of this desktop opens the board
    a.homes.dispose();
    startOver(a, a.store.door, { pending });
    for (let i = 0; i < 3; i += 1) await microtasks();
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    expect(a.homes.stateOf(key)).toBe("here");
    expect(kept.get(DOC)).toEqual([]);
  });

  it("R7: what fieldd names unread is left alone: neither moved, nor dropped, nor written", async () => {
    const a = open("a");
    const key = legacyPane(a);
    const base = a.store.door;
    const door: HomeDoor = {
      ...base,
      subscribe: (docId, onFrame) =>
        base.subscribe(docId, (frame) => onFrame({ ...frame, unread: [key] })),
    };
    startOver(a, door);
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.sets).toEqual([]);
    expect(cellOf(a, key, "page")["url"]).toBe(SECRET);
  });
});

describe("the homes' core, third pass (WO mend A3, 2026-11-28)", () => {
  /** a legacy pane `d` claimed and moved: its home here, its address in the store, its board at the sample */
  async function movedHere(d: Desktop, door: HomeDoor = d.store.door) {
    const key = legacyPane(d);
    startOver(d, door);
    await microtasks();
    d.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(d.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(cellOf(d, key, "page")["url"]).toBe(SAMPLE_URL);
    return key;
  }

  it("T3: a value a true put-back carries is never taken over the store: a put-back is older than the move", async () => {
    const a = open("a");
    const key = await movedHere(a);
    // another desktop's put-back lands late (its own `took`, older than this desktop's move), under its true mark
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: OLDER, runAddress: "" });
    a.ce.world.sync();
    const e = a.entity(key) as Entity;
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    peerWrites(a, key, "comp:behavior:vibefield_host:moved", {
      device: "local-c",
      how: "restored",
      fp: staysPrint(a.ce.world, e, widget, WHERE_MADE(PANE)?.travels ?? []),
    });
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
  });

  it("T3: a json prop an older build writes back in another key order is a re-assert, never a fresh write", async () => {
    const a = open("a");
    const widget = a.ce.catalog.widget(PHONE);
    if (widget === undefined) throw new Error("no phone");
    const binding = { deviceType: "iPhone-17", runtime: "iOS-26-0" };
    const key = a.keyOf(
      a.ce.ops.spawnWidget(PHONE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { binding },
        undoable: false,
      }),
    );
    startOver(a, a.store.door);
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { binding } });
    const sets = a.store.sets.length;
    // an older build's ⌘Z puts the binding back, serialized with its keys the other way round
    peerWrites(a, key, "comp:vibefield.simulator:props", {
      ...cellOf(a, key, "props"),
      binding: '{"runtime":"iOS-26-0","deviceType":"iPhone-17"}',
    });
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.store.sets.length).toBe(sets);
    expect(a.store.entries.get(key)?.props["binding"]).toEqual(binding);
    expect(cellOf(a, key, "props")["binding"]).not.toContain("iPhone-17");
  });

  it("T5: a refused move is not sent again at every scan; one fieldd may still take is sent again at the retry alone", async () => {
    for (const kind of ["RESOURCE_EXHAUSTED", "UNAVAILABLE"] as const) {
      const a = open("a");
      const base = a.store.door;
      let moves = 0;
      let refuse = true;
      const door: HomeDoor = {
        ...base,
        set: (params) => {
          if (params.moved !== true) return base.set(params);
          moves += 1;
          return refuse
            ? Promise.reject({ kind, retryable: kind === "UNAVAILABLE" })
            : base.set(params);
        },
      };
      let retry: (() => void) | undefined;
      const key = legacyPane(a);
      a.homes = startDeskHomes({
        engine: a.ce,
        docId: DOC,
        door,
        settle: a.settles.settle,
        whereMade: WHERE_MADE,
        now: () => a.clock,
        later: (fn) => {
          retry = fn;
          return () => undefined;
        },
      });
      await microtasks();
      a.settles.standAll();
      for (let i = 0; i < 4; i += 1) await microtasks();
      expect(moves).toBe(1);
      // the board changes three times: three scans, no move sent again
      for (let i = 0; i < 3; i += 1) {
        iceMakes(a, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
        for (let r = 0; r < 3; r += 1) await microtasks();
      }
      expect(moves).toBe(1);
      refuse = false;
      retry?.();
      for (let i = 0; i < 4; i += 1) await microtasks();
      if (kind === "RESOURCE_EXHAUSTED") {
        expect(retry).toBeUndefined();
        expect(moves).toBe(1);
      } else {
        expect(moves).toBe(2);
        expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
      }
      a.homes.dispose();
    }
  });

  it("T8: a fresh write taken into the store is not cleared off the board when the object went to another desktop meanwhile", async () => {
    const a = open("a");
    const base = a.store.door;
    const held: (() => void)[] = [];
    let hold = false;
    const door: HomeDoor = {
      ...base,
      set: (params) =>
        hold && params.patch !== undefined && params.moved !== true
          ? new Promise((resolve, reject) =>
              held.push(() => void base.set(params).then(resolve, reject)),
            )
          : base.set(params),
    };
    const key = await movedHere(a, door);
    // an older build navigates: its fresh address is being taken into the store ...
    hold = true;
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: NEWER, runAddress: "" });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(held).toHaveLength(1);
    // ... when a claim of another desktop's wins at a merge
    peerWrites(a, key, HOME_CELL, {
      device: "local-b",
      at: "2026-11-28T00:00:00.000Z",
      how: "claimed",
    });
    hold = false;
    for (const fn of held.splice(0)) fn();
    for (let i = 0; i < 6; i += 1) await microtasks();
    // the board keeps the address, for the desktop the object lives on now to move
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    expect(cellOf(a, key, "page")["url"]).toBe(NEWER);
  });
});

describe("a fieldd restart replaces the window's document (WO mend A2, 2026-11-28, R4, R5)", () => {
  it("reads where its objects live again on the new document: what lives here, made or claimed, comes up live with no settle wait", async () => {
    const a = open("a");
    const key = legacyPane(a);
    a.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    // and one made here, after homes
    iceMakes(a, PANE);
    await microtasks();
    const made = keysOf(a, PANE).find((k) => k !== key);
    if (made === undefined) throw new Error("no pane made");
    await a.homes.keep(made, { url: NEWER });
    // fieldd restarts: main replaces the window's document; the new one opens the saved board, over the same fieldd
    const saved = a.session.exportEnvelope(2);
    a.homes.dispose();
    const again = open("a", saved);
    const homes = startOver(again, a.store.door);
    await microtasks();
    // as soon as fieldd answers: the one made here runs, and so does the claim already moved, its settle run meanwhile
    const gate = createLiveGate({
      engine: again.ce,
      registry: buildRegistry(),
      homes: () => homes,
    });
    expect(homes.stateOf(made)).toBe("here");
    expect(homes.kept(made)?.props["url"]).toBe(NEWER);
    expect(gate(made)).toEqual({ type: PANE });
    expect(homes.stateOf(key)).toBe("here");
    expect(again.settles.waits.map((wait) => wait.saved)).toEqual([true]);
    expect(homes.kept(key)?.props["url"]).toBe(SECRET);
    expect(gate(key)).toEqual({ type: PANE });
    expect(cellOf(again, key, "page")["url"]).toBe(SAMPLE_URL);
  });
});

describe("a legacy claim until its move lands (A9)", () => {
  it("reads the board's own values, asks a failed move again, and keeps a navigation made meanwhile", async () => {
    const a = open("a");
    const key = legacyPane(a);
    let retry: (() => void) | undefined;
    const homes = startOver(a, a.store.door, {
      later: (fn) => {
        retry = fn;
        return () => undefined;
      },
    });
    await microtasks();
    a.store.fail.beforeNext = true;
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(homes.stateOf(key)).toBe("here");
    // the move failed: the board still carries the address, and it is read, never the sample page
    expect(a.store.entries.has(key)).toBe(false);
    expect(cellOf(a, key, "page")["url"]).toBe(SECRET);
    expect(homes.kept(key)?.props["url"]).toBe(SECRET);
    // the person navigates meanwhile: kept here, newer than the board's value
    await homes.keep(key, { url: NEWER });
    expect(retry).toBeDefined();
    retry?.();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: NEWER } });
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(homes.kept(key)?.props["url"]).toBe(NEWER);
  });
});

describe("staying values never stay on the board where the object lives (A10)", () => {
  it("puts back at the next scan what an older build writes of a made object's staying props, keeping what travels", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    // an older build on the board (no homes): it navigates the pane and changes its scheme
    const old = open("old", a.session.exportEnvelope(2));
    const net = link([a, old]);
    await net.settleDown();
    setWidgetProps(old.session.store, old.ce.world, old.entity(key) as Entity, { url: SECRET });
    setWidgetProps(old.session.store, old.ce.world, old.entity(key) as Entity, { scheme: "dark" });
    await net.settleDown();
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(cellOf(old, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(cellOf(a, key, "props")["scheme"]).toBe("dark");
    expect(a.store.entries.has(key)).toBe(false);
  });

  it("puts back an older build's ⌘Z of a claimed object's move, marking it this desktop's", async () => {
    const a = open("a");
    const key = legacyPane(a);
    a.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    // an older build re-asserts the pre-move cell (its ⌘Z), as a peer's write
    peerWrites(a, key, "comp:vibefield.browser-pane:page", { url: SECRET, runAddress: "" });
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(a.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(markOn(a, key)).toEqual({ device: "local-a", how: "moved" });
  });
});

describe("kept props are pruned (A11)", () => {
  it("marks an entry gone when its object leaves the board, and takes the mark back when an undo brings it back", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    await a.homes.keep(key, { url: SECRET });
    a.ce.step(1);
    a.ce.ops.setSelection([a.entity(key) as Entity]);
    a.ce.ops.deleteSelection();
    for (let i = 0; i < 3; i += 1) await microtasks();
    expect(a.store.entries.get(key)).toMatchObject({ gone: true, props: { url: SECRET } });
    expect(a.ce.docs.undo()).toBe(true);
    for (let i = 0; i < 3; i += 1) await microtasks();
    expect(keysOf(a, PANE)).toEqual([key]);
    expect(a.store.entries.get(key)?.gone).toBeUndefined();
    expect(a.store.entries.get(key)?.props).toEqual({ url: SECRET });
  });
});

describe("a covered face is told where its object lives (A12)", () => {
  it("is told when its home moves between two other desktops", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    const c = open("c", a.session.exportEnvelope(2));
    c.start();
    await microtasks();
    expect(c.homes.stateOf(key)).toBe("elsewhere");
    const told = vi.fn();
    offs.push(c.homes.subscribe(told));
    peerWrites(c, key, HOME_CELL, {
      device: "local-b",
      at: "2026-11-28T00:00:00.000Z",
      how: "made",
    });
    await microtasks();
    expect(c.homes.homeOf(key)?.device).toBe("local-b");
    expect(told).toHaveBeenCalled();
  });
});
