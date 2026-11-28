// @vitest-environment node
// WO-2 (2026-11-27) — an object of a kind that lives where it is made records its desktop: the home stamp where it is
// made, and the one-time legacy claim, the only two writes it makes. Real engines and documents; each desktop's fieldd a
// fake of its three `objects.home.*` doors; the transport between desktops a timer's.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { isWellFormedPluginId } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { HOME_BEHAVIOR, HomeCell } from "../src/field/desk/homes/home-cell";
import { buildRegistry } from "../src/field-engine";
import { buildFacelessType } from "../src/plugin-host/build-widget";
import { createLiveGate } from "../src/surfaces/live/live-gate";
import {
  cellOf,
  type Desktop,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
  WHERE_MADE,
} from "./desk-homes-fixture";
import { HOME_CELL, metaWordsOf, rawCellsOf } from "./desk-kinds-bundled";

const SECRET = "https://mail.example.com/inbox?account=7";
const RUN = "pg-01JA7RUNAAAAAAAAAAAAAAAAAA";
const RUN_PAGE = "https://run-page.example/session/42";

const opened: Desktop[] = [];
const open = (...args: Parameters<typeof desktop>): Desktop => {
  const d = desktop(...args);
  opened.push(d);
  return d;
};
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

/** Two desktops on one board: A made it, B opened A's envelope. Homes started on both unless `later`. */
function pair(later = false) {
  const a = open("a");
  const b = open("b", a.session.exportEnvelope(1));
  if (!later) {
    a.start();
    b.start();
  }
  b.clock += 60_000;
  return { a, b, net: link([a, b]) };
}

/** One pane laid on the host's own road (a link card's drop, the applier), as WO-5's makers lay one: spawned with what
 * travels, and what stays handed to `madeHere`, which keeps it in this desktop's store once the stamp is written. */
function hostMakes(d: Desktop, props: Record<string, unknown>): string {
  const widget = d.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const travels = WHERE_MADE(PANE)?.travels ?? [];
  const board = Object.fromEntries(
    Object.entries(props).filter(([name]) => travels.includes(name)),
  );
  const stays = Object.fromEntries(
    Object.entries(props).filter(([name]) => !travels.includes(name)),
  );
  const e = d.ce.ops.spawnWidget(PANE, {
    x: 400,
    y: 40,
    w: widget.defaultSize.w,
    h: widget.defaultSize.h,
    props: board,
    undoable: false,
  });
  d.homes.madeHere(e, stays);
  return d.keyOf(e);
}

describe("the home stamp: an object made on this desktop (WO-2)", () => {
  it("stamps what an ICE maker made here with this desktop's stable id, made, before any timer runs", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    iceMakes(a, PANE);
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane made");
    // no timer has run: only the making's own task and its microtasks
    await microtasks();
    expect(a.homeOf(key)).toEqual({
      device: "local-a",
      at: new Date(a.clock).toISOString(),
      how: "made",
    });
  });

  it("never lets another desktop hold the making without its stamp: the stamp rides the making's save", async () => {
    const { a, b, net } = pair();
    await net.settleDown();
    // a save already armed (an earlier edit's quiet period) fires at the first timer after the making
    const saved = new Promise<void>((resolve) =>
      setTimeout(() => {
        net.carryNow();
        resolve();
      }, 0),
    );
    iceMakes(a, PANE);
    await saved;
    await net.settleDown();
    const [key] = keysOf(b, PANE);
    if (key === undefined) throw new Error("the pane never reached b");
    expect(b.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    // b claimed nothing: it wrote no cell of a's object and kept nothing for it
    expect(b.store.sets).toEqual([]);
    expect(b.homes.stateOf(key)).toBe("elsewhere");
    expect(a.homes.stateOf(key)).toBe("here");
  });

  it("two desktops on one board each stamp only what they make", async () => {
    const { a, b, net } = pair();
    await net.settleDown();
    iceMakes(a, PANE, {}, { x: 10, y: 10 });
    iceMakes(b, PANE, {}, { x: 900, y: 10 });
    await net.settleDown();
    const keys = keysOf(a, PANE);
    expect(keys).toHaveLength(2);
    expect(keysOf(b, PANE)).toEqual(keys);
    const homes = keys.map((key) => a.homeOf(key));
    expect(homes.map((home) => home?.device).sort()).toEqual(["local-a", "local-b"]);
    for (const key of keys) {
      const home = a.homeOf(key);
      // each made by its own desktop at its own clock: neither wrote the other's cell
      expect(home?.how).toBe("made");
      expect(home?.at).toBe(new Date(home?.device === "local-a" ? a.clock : b.clock).toISOString());
      expect(b.homeOf(key)).toEqual(home);
    }
  });

  it("restamps a duplicate made here: it lives here and starts with none of the staying props", async () => {
    const { a, b, net } = pair();
    await net.settleDown();
    // b's pane, its address on the board as the host made it (a link card's drop), its scheme dark
    const original = hostMakes(b, { url: SECRET, scheme: "dark", muted: true });
    await net.settleDown();
    expect(a.homeOf(original)).toMatchObject({ device: "local-b", how: "made" });
    const e = a.entity(original) as Entity;
    a.ce.step(1);
    a.ce.ops.setSelection([e]);
    const [copy] = a.ce.ops.duplicateSelection().map((clone) => a.keyOf(clone));
    if (copy === undefined) throw new Error("no copy");
    await microtasks();
    expect(a.homeOf(copy)).toMatchObject({ device: "local-a", how: "made" });
    expect(cellOf(a, copy, "page")["url"]).toBe("https://lumen.example/");
    expect(cellOf(a, copy, "props")).toMatchObject({ scheme: "dark", muted: false });
    // the original, b's, is untouched here: a wrote nothing of it, and its address is b's alone
    expect(a.homeOf(original)).toMatchObject({ device: "local-b" });
    expect(a.store.entries.has(original)).toBe(false);
    expect(b.store.entries.get(original)?.props).toMatchObject({ url: SECRET, muted: true });
    expect(cellOf(a, original, "props")).toMatchObject({ scheme: "dark" });
  });

  it("an undo then a redo of a making brings the object back with its home on the making desktop", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    iceMakes(a, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane made");
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    // the stamp is no undo step of its own: one undo takes the making
    expect(a.ce.docs.undo()).toBe(true);
    await microtasks();
    expect(keysOf(a, PANE)).toEqual([]);
    expect(a.ce.docs.redo()).toBe(true);
    await microtasks();
    expect(keysOf(a, PANE)).toEqual([key]);
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
  });

  // WO mend B (2026-11-28; B15): in the post-WO-5 maker's shape, the props that stay handed to `madeHere`
  it("stamps what the host made (an agent's page, a card's link) at once, keeping the props it was made with on this desktop, never the board", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    const key = hostMakes(a, { agentRun: RUN, runAddress: RUN_PAGE });
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    await microtasks();
    // WO-5's makers (brought to their shape by WO mend A): kept in this desktop's store, never on the board
    expect(a.store.entries.get(key)?.props).toEqual({ agentRun: RUN, runAddress: RUN_PAGE });
    expect(cellOf(a, key, "props")["agentRun"]).toBe("");
    expect(cellOf(a, key, "page")["runAddress"]).toBe("");
  });

  it("writes the home where an older build skips it: one cell of the object's own map, no word in the board's meta", async () => {
    // the same making on a desktop with homes and on one without: what WO-2 adds to the board is the cell alone
    const a = open("a");
    a.start();
    await microtasks();
    const plain = open("plain");
    iceMakes(a, PANE);
    iceMakes(plain, PANE);
    await microtasks();
    const [key] = keysOf(a, PANE);
    const [plainKey] = keysOf(plain, PANE);
    if (key === undefined || plainKey === undefined) throw new Error("no pane made");
    const cells = rawCellsOf(a.session.store.exportSnapshot(), key);
    const plainCells = rawCellsOf(plain.session.store.exportSnapshot(), plainKey);
    // the cell the older-build rows write (desk-home-older-build.test.ts) is this cell, as this build writes it
    expect(HOME_CELL).toBe(`comp:${HomeCell.component.name}`);
    expect(cells[HOME_CELL]).toEqual({
      device: "local-a",
      how: "made",
      at: "2026-11-27T06:00:00.000Z",
    });
    expect(Object.keys(cells).filter((name) => !(name in plainCells))).toEqual([HOME_CELL]);
    expect(metaWordsOf(a.session.store.exportSnapshot())).toEqual(
      metaWordsOf(plain.session.store.exportSnapshot()),
    );
  });
});

describe("the legacy claim: an object made before homes (WO-2)", () => {
  /** A pane made before homes: laid with no homes running, so it carries none. */
  async function before() {
    const { a, b, net } = pair(true);
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined || keysOf(b, PANE)[0] !== key)
      throw new Error("the old pane is not on both");
    expect(a.homeOf(key)).toBeUndefined();
    return { a, b, net, key };
  }

  it("two desktops showing it at once: exactly one claim wins, and the loser draws it covered without writing", async () => {
    const { a, b, net, key } = await before();
    net.disconnect();
    a.start();
    b.start();
    await microtasks();
    // each claimed it once, and does nothing with it until its claim stood
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    expect(b.homeOf(key)).toMatchObject({ device: "local-b", how: "claimed" });
    expect(a.homes.stateOf(key)).toBe("settling");
    expect(b.homes.stateOf(key)).toBe("settling");
    net.connect();
    await net.settleDown();
    const won = a.homeOf(key)?.device;
    expect(b.homeOf(key)?.device).toBe(won);
    const winner = won === "local-a" ? a : b;
    const loser = winner === a ? b : a;
    const sentByLoser = loser.sent.length;
    a.settles.standAll();
    b.settles.standAll();
    await net.settleDown();
    expect(winner.stood).toEqual([key]);
    expect(loser.stood).toEqual([]);
    expect(winner.homes.stateOf(key)).toBe("here");
    expect(loser.homes.stateOf(key)).toBe("elsewhere");
    // the loser wrote nothing after its one claim, and kept nothing
    expect(loser.sent.length).toBe(sentByLoser);
    expect(loser.store.sets).toEqual([]);
  });

  it("the loser never mints a surface and keeps nothing in its store", async () => {
    const { a, b, net, key } = await before();
    net.disconnect();
    a.start();
    b.start();
    await microtasks();
    net.connect();
    await net.settleDown();
    a.settles.standAll();
    b.settles.standAll();
    await net.settleDown();
    const loser = a.homes.stateOf(key) === "elsewhere" ? a : b;
    const registry = buildRegistry();
    // the gate with no homes would open the pane's page: the loser's homes refuse it
    expect(createLiveGate({ engine: loser.ce, registry })(key)).toEqual({ type: PANE });
    expect(createLiveGate({ engine: loser.ce, registry, homes: () => loser.homes })(key)).toEqual({
      refused: "the object lives on another desktop",
    });
    // and while a claim settles, nothing opens either
    expect(loser.store.sets).toEqual([]);
    expect(loser.store.entries.size).toBe(0);
  });

  it("a claim that stood offline and lost at a later merge hands its face over to be closed and keeps its store entry privately", async () => {
    // WO mend A (2026-11-28): each desktop's homes run the move themselves once its claim stood (no stand-in for it, so
    // what each move took is kept as the real move keeps it)
    const a = open("a");
    iceMakes(a, PANE, { url: SECRET });
    await microtasks();
    const b = open("b", a.session.exportEnvelope(1));
    b.clock += 60_000;
    const net = link([a, b]);
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    net.disconnect();
    a.start();
    b.start();
    await microtasks();
    // offline, each claim stood: each desktop started the object
    a.settles.standAll();
    b.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.stood).toEqual([key]);
    expect(b.stood).toEqual([key]);
    expect(a.store.entries.has(key)).toBe(true);
    expect(b.store.entries.has(key)).toBe(true);
    net.connect();
    await net.settleDown();
    const won = a.homeOf(key)?.device;
    const winner = won === "local-a" ? a : b;
    const loser = winner === a ? b : a;
    expect(loser.homes.stateOf(key)).toBe("elsewhere");
    expect(loser.lost).toEqual([key]);
    // WO mend A5 (2026-11-28, never-drop): the loser keeps its copy privately (gone), never dropped
    expect(loser.store.sets.at(-1)).toEqual({ docId: "doc-homes", key, gone: true });
    expect(loser.store.entries.get(key)?.gone).toBe(true);
    expect(winner.lost).toEqual([]);
    expect(winner.store.entries.has(key)).toBe(true);
    expect(winner.homes.stateOf(key)).toBe("here");
  });

  it("claims once: a desktop whose claim lost never claims the object again", async () => {
    const { a, b, net, key } = await before();
    net.disconnect();
    a.start();
    b.start();
    await microtasks();
    net.connect();
    await net.settleDown();
    a.settles.standAll();
    b.settles.standAll();
    await net.settleDown();
    const loser = a.homes.stateOf(key) === "elsewhere" ? a : b;
    const sent = loser.sent.length;
    // the board changes and is scanned again many times: the loser writes nothing of the object
    iceMakes(loser, NOTE_TYPE);
    await net.settleDown();
    expect(loser.sent.length).toBe(sent + 1);
    expect(loser.homes.stateOf(key)).toBe("elsewhere");
  });
});

describe("who may write a home (WO-2)", () => {
  it("is no prop: the kind's props refuse it, as an agent's acts and a plugin's kind write them", async () => {
    const a = open("a");
    a.start();
    await microtasks();
    const key = hostMakes(a, {});
    const e = a.entity(key) as Entity;
    expect(() =>
      setWidgetProps(a.session.store, a.ce.world, e, {
        home: { device: "local-z", at: "2026-11-27T00:00:00.000Z", how: "made" },
      }),
    ).toThrowError(/unknown prop "home"/);
    expect(() =>
      a.ce.ops.spawnWidget(PANE, {
        x: 0,
        y: 0,
        props: { home: { device: "local-z" } },
      }),
    ).toThrowError(/unknown prop "home"/);
    expect(a.homeOf(key)).toMatchObject({ device: "local-a" });
  });

  it("lives in a behavior's cell whose namespace no plugin id may hold, so no plugin's behavior is named into it", () => {
    expect(HOME_BEHAVIOR.split(":")[0]).toBe("vibefield_host");
    expect(isWellFormedPluginId("vibefield_host")).toBe(false);
    expect(HomeCell.store).toBe("durable");
    expect(() =>
      buildFacelessType(
        {
          type: "wo2.probe-kind",
          schemaVersion: 1,
          props: {},
          groups: {},
          size: { w: 10, h: 10 },
          behaviors: [{ id: HOME_BEHAVIOR }],
        },
        { pluginId: "wo2.probe", pluginTitle: "probe" },
      ),
    ).toThrowError(/outside plugin wo2\.probe/);
  });
});
