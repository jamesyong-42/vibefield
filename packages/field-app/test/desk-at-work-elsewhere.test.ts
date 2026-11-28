// @vitest-environment node
// WO-4 (2026-11-27; WO-D3 A, "your own Macs") — AN AGENT AT WORK ON AN OBJECT THAT LIVES ELSEWHERE, shown on your other
// desktops. The window where the object lives publishes the at-work rows of its where-made objects into the board's
// presence room (which fieldd keeps for this account's own desktops alone); another window of the same person admits a
// row only for an object whose home on the board names the desktop that sent it, a desktop its roster names, and feeds
// its own at-work store with it in the neutral ink, so 550b's layer draws it as its own. Nothing of it is written to the
// board. Real engines, documents and ICE presence sessions; the room a pump of their bytes, as a lane hands them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { attachPresence, createWorld, type PresenceSession } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import {
  AtWorkHereFacet,
  type ObjectsPresenceSnapshot,
  readAtWorkShared,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { type AtWorkInk, atWorkInk } from "../src/field/desk/at-work/at-work-ink";
import type { AtWorkObject } from "../src/field/desk/at-work/at-work-rows";
import { type AtWorkStore, createAtWorkStore } from "../src/field/desk/at-work/at-work-store";
import {
  AtWorkHere,
  markOf,
  readAtWorkElsewhere,
  shareAtWork,
} from "../src/field/desk/homes/at-work-share";
import { createHomeRoster } from "../src/field/desk/homes/home-roster";
import { applyPresence, sentFacets } from "../src/field/presence-senders";
import {
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
} from "./desk-homes-fixture";

const SPARK = "sp-abc123";
/** a desktop's tailnet peer, as its roster row names it and the presence room says a sender */
const peerOf = (localDeviceId: string): string => `ts-${localDeviceId}`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0).reverse()) off();
  for (const d of opened.splice(0)) d.dispose();
});

/** One agent's row as the feed carries it: its project and its spark as this desktop deals them. */
const agentRow = (run: string) => ({
  run,
  handle: `agent·${run}`,
  agent: "an-agent",
  state: "acting" as const,
  since: 1,
  project: { name: "vibe-field", seq: 3, ink: 2 },
  spark: SPARK,
  startedBy: SPARK,
});
const feed = (key: string, run = "run-1", docId = DOC): ObjectsPresenceSnapshot => ({
  objects: [{ ref: "vf:obj/aaaaaaaa", docId, key, agents: [agentRow(run)] }],
});
const object = (key: string, ...runs: string[]): AtWorkObject => ({
  ref: "",
  key,
  agents: runs.map((run) => ({
    run,
    handle: `agent·${run}`,
    agent: "an-agent",
    state: "acting",
    since: 1,
  })),
});

describe("the at-work store: rows from another desktop beside the feed's own (WO-4)", () => {
  it("draws them beside the feed's rows, and an object's own rows win", () => {
    const store = createAtWorkStore(() => 0);
    store.publish(DOC, feed("k1", "r1"));
    store.elsewhere(DOC, [object("k2", "r2"), object("k1", "r3")]);
    const board = store.current(DOC);
    expect([...board.objects.keys()]).toEqual(["k1", "k2"]);
    expect(board.objects.get("k1")?.agents.map((a) => a.run)).toEqual(["r1"]);
    expect(board.objects.get("k2")?.agents.map((a) => a.run)).toEqual(["r2"]);
  });

  it("keeps them through the feed's clear, landed, and lets them go with an empty list", () => {
    const store = createAtWorkStore(() => 0);
    store.publish(DOC, feed("k1", "r1"));
    store.elsewhere(DOC, [object("k2", "r2")]);
    const epoch = store.current(DOC).epoch;
    store.clear();
    const after = store.current(DOC);
    expect(after.epoch).toBe(epoch + 1);
    expect([...after.objects.keys()]).toEqual(["k2"]);
    expect(after.landed.get("k2")).toEqual(new Set(["r2"]));
    store.elsewhere(DOC, []);
    expect(store.current(DOC).objects.size).toBe(0);
  });

  it("never lets another board's rows take the board the feed holds", () => {
    const store = createAtWorkStore(() => 0);
    store.publish(DOC, feed("k1", "r1"));
    store.elsewhere("doc-other", [object("k2", "r2")]);
    store.elsewhere("doc-other", []);
    expect([...store.current(DOC).objects.keys()]).toEqual(["k1"]);
  });
});

describe("an agent at work on an object that lives elsewhere, on your other desktops (WO-4, WO-D3 A)", () => {
  /** A made A's pane (it lives on A) and B shows the board; each window's presence is attached, B's roster names both. */
  async function pair() {
    const a = desktop("a");
    const b = desktop("b", a.session.exportEnvelope(1));
    opened.push(a, b);
    const net = link([a, b]);
    a.start();
    b.start();
    await net.settleDown();
    iceMakes(a, PANE);
    iceMakes(b, PANE, {}, { x: 900, y: 40 });
    iceMakes(a, NOTE_TYPE, {}, { x: 40, y: 900 });
    await net.settleDown();
    const panes = keysOf(a, PANE);
    const pane = panes.find((key) => a.homeOf(key)?.device === "local-a");
    const bPane = panes.find((key) => a.homeOf(key)?.device === "local-b");
    const [note] = keysOf(a, NOTE_TYPE);
    if (pane === undefined || bPane === undefined || note === undefined)
      throw new Error("the board is not laid");
    const presence = (d: Desktop, name: string): PresenceSession => {
      d.ce.docs.attachPresence({ name, color: "#68686b" });
      const session = d.ce.docs.presence();
      if (session === undefined) throw new Error("no presence");
      return session;
    };
    const rosterB = createHomeRoster();
    const desk = (localDeviceId: string, name: string) => ({
      deviceId: `node-${name}`,
      localDeviceId,
      name,
      self: localDeviceId === "local-b",
      online: true,
      lastSeenAt: 1,
      // the tailnet peer the presence room names a snapshot's sender by (WO mend B)
      ...(localDeviceId === "local-b" ? {} : { tailscaleId: peerOf(localDeviceId) }),
    });
    rosterB.take([desk("local-a", "Studio Mac"), desk("local-b", "Mac mini")]);
    return {
      a,
      b,
      net,
      pane,
      bPane,
      note,
      presenceA: presence(a, "🐙 A"),
      presenceB: presence(b, "🐙 B"),
      storeA: createAtWorkStore(),
      storeB: createAtWorkStore(),
      rosterB,
    };
  }

  let clock = 0;
  /** Pump each sender's presence bytes into `to`'s presence and step it, until `done` holds (or 3 s pass). Each sender's
   * snapshots arrive as fieldd's room hands them: with the peer whose lane carried them (`from`; undefined, the room
   * said none). */
  async function converge(
    senders: readonly (
      | PresenceSession
      | { readonly session: PresenceSession; readonly from?: string | undefined }
    )[],
    to: Desktop,
    done: () => boolean,
    within = 3_000,
  ): Promise<boolean> {
    const into = to.ce.docs.presence();
    if (into === undefined) throw new Error("no presence on the reader");
    const outs = senders.map((sender) => {
      const { session, from } =
        "session" in sender ? sender : { session: sender, from: peerOf("local-a") };
      const bytes: Uint8Array[] = [];
      offs.push(session.onOutbound((b) => bytes.push(b)));
      return { bytes, from };
    });
    const t0 = Date.now();
    while (Date.now() - t0 < within) {
      for (const { bytes, from } of outs)
        for (const b of bytes.splice(0)) applyPresence(into, b, from);
      clock += 16;
      to.ce.step(clock);
      await microtasks();
      if (done()) return true;
      await sleep(5);
    }
    return false;
  }

  /** The reader's store, read as B's window would read it. */
  const start = (
    t: Awaited<ReturnType<typeof pair>>,
    over: { readonly storeB?: AtWorkStore } = {},
  ): void => {
    offs.push(shareAtWork({ engine: t.a.ce, docId: DOC, homes: t.a.homes, store: t.storeA }));
    offs.push(
      readAtWorkElsewhere({
        engine: t.b.ce,
        docId: DOC,
        homes: t.b.homes,
        roster: t.rosterB,
        store: over.storeB ?? t.storeB,
      }),
    );
  };

  it("a mark from the home reaches another desktop of the same person", async () => {
    const t = await pair();
    t.storeA.publish(DOC, feed(t.pane));
    start(t);
    expect(
      await converge([t.presenceA], t.b, () => t.storeB.current(DOC).objects.has(t.pane)),
    ).toBe(true);
    const got = t.storeB.current(DOC).objects.get(t.pane);
    // WO mend B (2026-11-28): named by the home's mark for the run, never the run (WO mend B2: its hash with the board)
    expect(got?.agents.map((row) => [row.run, row.handle, row.state])).toEqual([
      [`elsewhere:local-a:${markOf(DOC, "run-1")}`, "agent·run-1", "acting"],
    ]);
    // and it goes when the home's agent goes
    t.storeA.publish(DOC, { objects: [] });
    expect(
      await converge([t.presenceA], t.b, () => !t.storeB.current(DOC).objects.has(t.pane)),
    ).toBe(true);
  });

  it("is drawn there in the neutral ink, and says what it says there: its project's name, its spark's words", async () => {
    const t = await pair();
    t.storeA.publish(DOC, feed(t.pane));
    start(t);
    await converge([t.presenceA], t.b, () => t.storeB.current(DOC).objects.has(t.pane));
    const [row] = t.storeB.current(DOC).objects.get(t.pane)?.agents ?? [];
    if (row === undefined) throw new Error("no row reached b");
    // it says what it says there (its project's name), in no colour the home dealt
    expect(row.project).toEqual({ name: "vibe-field" });
    const NEUTRAL = { id: "neutral" } as unknown as AtWorkInk;
    expect(atWorkInk(row.project?.seq, NEUTRAL)).toBe(NEUTRAL);
    // WO mend B (2026-11-28; B11): a spark's own session and a crew run keep their spark, so the words read as
    // at home, and the row is drawn from elsewhere: the neutral pearl, a spark's own included
    expect(row.spark).toBe(SPARK);
    expect(row.startedBy).toBe(SPARK);
    expect(row.elsewhere).toBe(true);
  });

  it("never admits a row from a desktop the roster does not name, nor one for an object that does not live on its sender", async () => {
    const t = await pair();
    // c is a desktop b's roster does not name (no desktop of this account's, as b reads it); its pane lives on c
    const c = desktop("c", t.a.session.exportEnvelope(1));
    opened.push(c);
    const net = link([t.a, t.b, c]);
    c.start();
    await net.settleDown();
    iceMakes(c, PANE, {}, { x: 40, y: 1400 });
    await net.settleDown();
    const cPane = keysOf(t.b, PANE).find((key) => t.b.homeOf(key)?.device === "local-c");
    if (cPane === undefined) throw new Error("c's pane did not reach b");
    start(t);
    const strangers = createWorld();
    const stranger = attachPresence(strangers, { name: "🦊 X", color: "#68686b" });
    offs.push(() => stranger.detach());
    const rows = (keys: readonly string[]): string =>
      JSON.stringify(keys.map((key) => ({ key, agents: [agentRow("run-x")] })));
    const says = async (device: string, keys: readonly string[]): Promise<number> => {
      if (strangers.get(stranger.localPeer, AtWorkHere) === undefined)
        stranger.eph.addComponent(stranger.localPeer, AtWorkHere, { device, rows: rows(keys) });
      else stranger.eph.edit(stranger.localPeer).set(AtWorkHere, { device, rows: rows(keys) });
      await converge([{ session: stranger, from: "ts-stranger" }], t.b, () => false, 400);
      return t.storeB.current(DOC).objects.size;
    };
    // a desktop no roster row names, even for its own object
    expect(await says("local-c", [cPane])).toBe(0);
    expect(await says("local-x", [t.pane])).toBe(0);
    // a desktop the roster names, for objects that do not live on it: c's pane, b's own pane, a note that lives everywhere
    expect(await says("local-a", [cPane, t.bPane, t.note])).toBe(0);
  });

  it("writes nothing of it to the board, on either desktop", async () => {
    const t = await pair();
    const sentA = t.a.sent.length;
    const sentB = t.b.sent.length;
    t.storeA.publish(DOC, feed(t.pane));
    start(t);
    await converge([t.presenceA], t.b, () => t.storeB.current(DOC).objects.has(t.pane));
    await t.net.settleDown();
    expect(t.a.sent.length).toBe(sentA);
    expect(t.b.sent.length).toBe(sentB);
    const saved = new TextDecoder("latin1").decode(t.a.session.exportEnvelope(2));
    expect(saved).not.toContain("atWorkHere");
    expect(saved).not.toContain("agent·run-1");
  });
  it("WO mend B, B6: never admits a stranger peer that claims another desktop's id, nor rows the room named no sender for", async () => {
    const t = await pair();
    start(t);
    const strangers = createWorld();
    const stranger = attachPresence(strangers, { name: "🦊 X", color: "#68686b" });
    offs.push(() => stranger.detach());
    const forged = JSON.stringify([
      { key: t.pane, agents: [{ ...agentRow("run-x"), mark: "m1" }] },
    ]);
    stranger.eph.addComponent(stranger.localPeer, AtWorkHere, { device: "local-a", rows: forged });
    // a peer of this account's (the room admitted it), but not the one local-a's row names
    await converge([{ session: stranger, from: "ts-stranger" }], t.b, () => false, 400);
    expect(t.storeB.current(DOC).objects.size).toBe(0);
    // the room said no sender: refused as well
    stranger.eph.edit(stranger.localPeer).set(AtWorkHere, { device: "local-a", rows: forged });
    await converge([{ session: stranger, from: undefined }], t.b, () => false, 400);
    expect(t.storeB.current(DOC).objects.size).toBe(0);
    // and the same rows from local-a's own peer are admitted
    t.storeA.publish(DOC, feed(t.pane));
    expect(
      await converge([t.presenceA], t.b, () => t.storeB.current(DOC).objects.has(t.pane)),
    ).toBe(true);
  });

  it("WO mend B, B7: the share carries no run, only the home's mark for it", async () => {
    const t = await pair();
    t.storeA.publish(DOC, {
      objects: [
        {
          ref: "vf:obj/aaaaaaaa",
          docId: DOC,
          key: t.pane,
          agents: [{ ...agentRow("run_7a9c"), handle: "claude·2" }],
        },
      ],
    });
    start(t);
    await converge([t.presenceA], t.b, () => t.storeB.current(DOC).objects.has(t.pane));
    const facet = t.a.ce.world.get(t.presenceA.localPeer, AtWorkHere);
    expect(facet?.rows).toBeDefined();
    // EL9: what the home sends is the contract's facet, and reads back whole as the contract reads it
    expect(AtWorkHereFacet.safeParse(facet).success).toBe(true);
    const mark = markOf(DOC, "run_7a9c");
    expect(mark).toMatch(/^m[a-z0-9]{1,11}$/);
    expect(readAtWorkShared(facet?.rows)[0]?.agents[0]).toMatchObject({
      mark,
      handle: "claude·2",
    });
    expect(facet?.rows).not.toContain("run_7a9c");
    expect(JSON.parse(facet?.rows ?? "[]")[0].agents[0]).toMatchObject({ mark });
    const [row] = t.storeB.current(DOC).objects.get(t.pane)?.agents ?? [];
    expect(row?.run).not.toContain("run_7a9c");
    expect(row?.run).toBe(`elsewhere:local-a:${mark}`);
  });

  it("WO mend B2: two windows of one board on the home desktop say one mark for a run, so another desktop shows it once", async () => {
    const t = await pair();
    // a second window of the same board on the same Mac (its own engine, its own presence peer, the same desktop)
    const a2 = desktop("a", t.a.session.exportEnvelope(1));
    opened.push(a2);
    a2.start();
    await microtasks();
    await t.net.settleDown();
    a2.ce.docs.attachPresence({ name: "🐙 A2", color: "#68686b" });
    const presenceA2 = a2.ce.docs.presence();
    if (presenceA2 === undefined) throw new Error("no presence");
    const storeA2 = createAtWorkStore();
    // the first window saw run-1 come and go before run-2; the second opened after run-1 had gone
    t.storeA.publish(DOC, {
      objects: [
        {
          ref: "vf:obj/aaaaaaaa",
          docId: DOC,
          key: t.pane,
          agents: [agentRow("run-1"), agentRow("run-2")],
        },
      ],
    });
    start(t);
    await microtasks();
    t.storeA.publish(DOC, feed(t.pane, "run-2"));
    storeA2.publish(DOC, feed(t.pane, "run-2"));
    offs.push(shareAtWork({ engine: a2.ce, docId: DOC, homes: a2.homes, store: storeA2 }));
    const runs = (): string[] =>
      (t.storeB.current(DOC).objects.get(t.pane)?.agents ?? []).map((row) => row.handle);
    const windows = [
      { session: t.presenceA, from: peerOf("local-a") },
      { session: presenceA2, from: peerOf("local-a") },
    ];
    expect(
      await converge(
        windows,
        t.b,
        () =>
          sentFacets(t.presenceB).length === 2 &&
          runs().includes("agent·run-2") &&
          !runs().includes("agent·run-1"),
      ),
    ).toBe(true);
    // a few rounds more, so whatever either window says has landed: run-2 is shown once, by one mark
    await converge(windows, t.b, () => false, 150);
    expect(runs()).toEqual(["agent·run-2"]);
    expect(t.storeB.current(DOC).objects.get(t.pane)?.agents[0]?.run).toBe(
      `elsewhere:local-a:${markOf(DOC, "run-2")}`,
    );
  });
});

describe("the contract's facet, read as a peer's (WO mend B, B8: EL9)", () => {
  it("parses the fixture a home window would send", () => {
    const fixture = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../contracts/fixtures/at-work-here.valid.json"),
        "utf8",
      ),
    );
    const facet = AtWorkHereFacet.parse(fixture);
    expect(readAtWorkShared(facet.rows)[0]?.agents.map((a) => a.mark)).toEqual(["m1", "m2"]);
  });
});
