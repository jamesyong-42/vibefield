// @vitest-environment node
// WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D1 A and WO-D2 A) — THE TWO KINDS ADOPT, as
// the host carries them: real engines and documents, the shipping browser pane and iOS Simulator as the product bundles
// them, each desktop's fieldd a fake of its doors.
//  - A new object never writes a prop that stays to the board: an agent's pane, a dropped link, a navigation, a setup.
//  - What a kind keeps is read at once (the writes in flight), and where it lives is not named while it settles.
//  - The live gate's reading of a pane's run is the pane's own: from this desktop's store, never the board.
//  - Open refused elsewhere: the desk's hold puts down an object the kind puts down.
//  - The kit's placeholder: a where-made kind that draws no face of its own for elsewhere says "On ‹Mac›".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Entity, HeldIntent, heldEntity } from "@vibecook/ice";
import * as pane from "@vibefield/plugin-browser-pane";
import {
  DEFAULT_GRID,
  DESK_HOMES,
  type KindHost,
  kindPalette,
  LIVE,
  lampOf,
  type ObjectContext,
} from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { declaredProps } from "../src/field/desk/agent/applier";
import { barCells, type SelectionFacts } from "../src/field/desk/bar/bar-model";
import { deskHold } from "../src/field/desk/desk-layer";
import { placeholderWords, propsHere, splitForMaking } from "../src/field/desk/homes/home-props";
import { createHomeRoster } from "../src/field/desk/homes/home-roster";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { createLiveEyes } from "../src/surfaces/live/live-eyes";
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
} from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

const PAGE = "https://example.com/reading";
const RUN = "run_7a9c";

/** The roster's row of a desktop whose slice says its stable id (the contracts' fixture), as the service's rows read it. */
const HOME_ROW = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../contracts/fixtures/device-info.home.json"), "utf8"),
) as Record<string, unknown>;
const row = (localDeviceId: string, name: string) => ({
  ...HOME_ROW,
  deviceId: `node-${name}`,
  localDeviceId,
  name,
  online: true,
});

/** The roster both desktops read: A is "Studio Mac", B "Mac mini". */
function roster() {
  const r = createHomeRoster();
  r.take([row("local-a", "Studio Mac"), row("local-b", "Mac mini")] as never);
  return r;
}

/** Two desktops on one board, each with its homes running. */
async function board() {
  const a = desktop("a");
  const b = desktop("b", a.session.exportEnvelope(1));
  opened.push(a, b);
  const net = link([a, b]);
  a.start();
  b.start();
  await net.settleDown();
  return { a, b, net, roster: roster() };
}

/** The pane kind's desk state on `d`, lent `d`'s homes as the desk lends them, and a LIVE that records what it opens. */
function paneLocalOn(d: Desktop, r: ReturnType<typeof roster>) {
  const opens: { key: string; url: unknown }[] = [];
  const live = {
    open(key: string, spec: Readonly<Record<string, unknown>>) {
      opens.push({ key, url: spec["url"] });
      return {
        key,
        texture: () => undefined,
        take: () => false,
        state: () => ({ is: "live" as const }),
        info: () => ({}),
        demand: () => {},
        close: () => {},
      };
    },
  };
  const homes = deskHomesService(d.ce, r);
  const host: KindHost = {
    pass: () => undefined,
    use: <T>(key: { name: string }) =>
      (key.name === LIVE.name ? live : key.name === DESK_HOMES.name ? homes : undefined) as T,
    keyOf: (e: Entity) => d.session.store.keyOf(e) as string | undefined,
    remake: () => {},
    wake: () => {},
  };
  return { local: pane.createPaneLocal(host), opens, homes };
}

const kind = pane.browserPaneKind();
const look = kind.theme?.(kindPalette(productPalette.light), "light");
/** The pane `e` on `d` resolved and recorded as the desk would: its board's declared props, its desk state. */
function record(d: Desktop, e: Entity, local: unknown) {
  const ctx = {
    entity: e,
    rect: { cx: 0, cy: 0, w: pane.PANE_SIZE.w, h: pane.PANE_SIZE.h },
    props: declaredProps(d.ce, e),
    flux: { lift: 0, hover: 0, ring: 0, fade: 1 },
    look,
    theme: { name: "light" },
    lamp: lampOf(DEFAULT_GRID.mat.plane),
    view: { camX: 0, camY: 0, zoom: 1, width: 1200, height: 800, dpr: 2 },
    grid: DEFAULT_GRID,
    dt: 0,
    local,
  } as unknown as ObjectContext;
  const G = kind.resolve(ctx);
  return kind.record(G as never, ctx) as pane.PaneInstance;
}

describe("WO-5 — a new pane never writes what stays to the board", () => {
  it("a pane made on A and navigated: its address is kept in A's store, the board's props hold no url, and B's shows nothing of it", async () => {
    const { a, b, net, roster: r } = await board();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    offs.push(publishHomes(a.homes));
    const onA = paneLocalOn(a, r);
    const e = a.entity(key) as Entity;
    // the page went somewhere (the hand writes it through the pane's keeping: home.ts)
    expect(onA.local.keep(e, { url: PAGE })).toBe("kept");
    // read at once, before fieldd answers
    expect(onA.local.propsOf(e, declaredProps(a.ce, e))["url"]).toBe(PAGE);
    await microtasks();
    await net.settleDown();
    // the store holds it; the board holds no url (its default), on A and on B
    expect(a.store.entries.get(key)?.props).toEqual({ url: PAGE });
    expect(cellOf(a, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    expect(cellOf(b, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    // A's record opens the page where the pane keeps it
    record(a, e, onA.local);
    expect(onA.opens).toEqual([{ key, url: PAGE }]);
    // B draws it covered: nothing opened, its readout naming A
    offs.push(publishHomes(b.homes));
    const onB = paneLocalOn(b, r);
    const covered = record(b, b.entity(key) as Entity, onB.local);
    expect(onB.opens).toEqual([]);
    expect(covered.page).toBeNull();
    expect(onB.local.said(b.entity(key) as Entity)).toMatchObject({ display: "", covered: true });
    // and B keeps nothing of it, and cannot
    expect(onB.local.keep(b.entity(key) as Entity, { url: "https://b.example/" })).toBe("refused");
    expect(b.store.sets).toEqual([]);
  });

  it("the host's own makers hand what stays to the store: madeHere's stays never reach the board, even made before fieldd named the desktop", async () => {
    const a = desktop("a");
    opened.push(a);
    // homes started, fieldd not answered yet: the desktop is not known
    const homes = a.start();
    offs.push(publishHomes(homes));
    const { board, stays } = splitForMaking(a.ce, PANE, { url: PAGE, finish: "bronze" });
    expect({ board, stays }).toEqual({ board: { finish: "bronze" }, stays: { url: PAGE } });
    const e = a.ce.ops.spawnWidget(PANE, { x: 0, y: 0, w: 400, h: 300, props: board });
    homes.madeHere(e, stays);
    const key = a.keyOf(e);
    await microtasks();
    expect(a.store.entries.get(key)?.props).toEqual({ url: PAGE });
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    expect(cellOf(a, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    // the host's readers read it where it is kept
    expect(propsHere(a.ce, e, declaredProps(a.ce, e))["url"]).toBe(PAGE);
  });

  it("a write fieldd refuses is taken back: the kind is told, and reads what fieldd keeps", async () => {
    const { a, net } = await board();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    const told = vi.fn();
    offs.push(a.homes.subscribe(told));
    a.store.fail.beforeNext = true;
    const write = a.homes.keep(key, { url: PAGE });
    expect(a.homes.kept(key)?.props).toEqual({ url: PAGE });
    await expect(write).rejects.toThrow(/went away/);
    expect(a.homes.kept(key)?.props ?? {}).toEqual({});
    expect(told.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe("WO-5 — where it lives, as the desk lends it", () => {
  it("names no desktop while this desktop's claim on an object settles (it would name this Mac as the one that runs it)", async () => {
    const a = desktop("a");
    opened.push(a);
    // a pane made before homes: no home yet
    iceMakes(a, PANE);
    a.ce.world.sync();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    a.start();
    offs.push(publishHomes(a.homes));
    await microtasks();
    // claimed by this desktop, its settle still standing
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    expect(a.homes.stateOf(key)).toBe("settling");
    const service = deskHomesService(a.ce, roster());
    expect(service.livesHere(key)).toBe(false);
    expect(service.homeOf(key)).toBeNull();
    a.settles.standAll();
    await microtasks();
    expect(service.homeOf(key)).toMatchObject({ device: "local-a", name: "Studio Mac" });
  });

  it("the live gate reads a pane's run where the pane keeps it: from this desktop's store, never the board; unknown where it does not live", async () => {
    const { a, b, net } = await board();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    offs.push(publishHomes(a.homes));
    const eyesA = createLiveEyes(a.ce);
    expect(eyesA.runOf(key)).toEqual({ is: "none" });
    await a.homes.keep(key, { agentRun: RUN, runAddress: PAGE });
    expect(eyesA.runOf(key)).toEqual({ is: "run", run: RUN });
    // the board names no run
    expect(cellOf(a, key, "props")["agentRun"]).toBe("");
    offs.push(publishHomes(b.homes));
    expect(createLiveEyes(b.ce).runOf(key)).toEqual({ is: "unknown" });
  });

  it("open refused elsewhere: ICE's double-tap picks up a pane that lives on A (petition WO-4), and the desk's hold the kind asks puts it down — the object in hand alone", async () => {
    const { b, net, a } = await board();
    iceMakes(a, PANE);
    iceMakes(a, PANE, {}, { x: 1200, y: 40 });
    await net.settleDown();
    const [key, other] = keysOf(a, PANE);
    offs.push(publishHomes(b.homes));
    const e = b.entity(key ?? "") as Entity;
    expect(b.homes.stateOf(key ?? "")).toBe("elsewhere");
    const hold = deskHold(b.ce);
    // nothing in hand: nothing put down
    expect(hold.putDown?.(e)).toBe(false);
    // the desk's double-tap, as ICE's nav system writes it for an openable target; the facade applies it after the step
    b.ce.step(100);
    b.ce.world.setResource(HeldIntent, { kind: "open", target: e, epoch: 1 });
    b.ce.step(116);
    expect(heldEntity(b.ce.world)).toBe(e);
    // another object is not the one in hand: refused, nothing done
    expect(hold.putDown?.(b.entity(other ?? "") as Entity)).toBe(false);
    expect(heldEntity(b.ce.world)).toBe(e);
    // the kind's put-down (hand.ts, attach.ts): it leaves the hand
    expect(hold.putDown?.(e)).toBe(true);
    b.ce.step(132);
    expect(heldEntity(b.ce.world)).toBeUndefined();
  });
});

// WO mend B (2026-11-28; the panel's K8): the pane's two acts' writes, held over the real type the host builds (the rows
// plugins/browser-pane/test/home.test.ts names). Mute keeps the mute on this desktop and writes no board cell; a Device
// choice writes the device and its cut to the board and the Custom device's settings to this desktop's store; a pane that
// lives elsewhere is left as it is by both.
describe("WO mend B — the pane's acts write where each prop lives", () => {
  /** the act api a bar's act is run with on `d`: its world, and one transaction on its board */
  const apiOn = (d: Desktop) => ({
    world: d.ce.world,
    transact: (fn: (tx: never) => void) => {
      d.ce.step(16);
      d.session.store.transaction(fn as never);
      return true;
    },
  });

  it("Mute keeps the mute on the pane's desktop, an undo step of nothing, and no board cell moves", async () => {
    const { a, net, roster: r } = await board();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    offs.push(publishHomes(a.homes));
    const { local } = paneLocalOn(a, r);
    pane.setKeeper(a.ce.world, local);
    offs.push(() => pane.setKeeper(a.ce.world, undefined));
    const before = cellOf(a, key, "props");
    const sent = a.sent.length;
    expect(pane.togglePaneSound(apiOn(a) as never, [a.entity(key) as Entity])).toBe(true);
    await microtasks();
    expect(a.store.entries.get(key)?.props).toMatchObject({ muted: true });
    expect(cellOf(a, key, "props")).toEqual(before);
    expect(a.sent.length).toBe(sent);
  });

  it("a Device choice cuts the pane on the board and keeps the Custom device's agent on its desktop", async () => {
    const { a, net, roster: r } = await board();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    offs.push(publishHomes(a.homes));
    const { local } = paneLocalOn(a, r);
    pane.setKeeper(a.ce.world, local);
    offs.push(() => pane.setKeeper(a.ce.world, undefined));
    const taken = { id: "custom", values: { width: 800, height: 600, agent: "Agent/2.0" } };
    expect(pane.chooseDevice(apiOn(a) as never, [a.entity(key) as Entity], taken as never)).toBe(
      true,
    );
    await microtasks();
    expect(cellOf(a, key, "props")).toMatchObject({ device: "custom" });
    expect(cellOf(a, key, "props")["userAgent"]).not.toBe("Agent/2.0");
    expect(a.store.entries.get(key)?.props).toMatchObject({
      userAgentMode: "custom",
      userAgent: "Agent/2.0",
    });
  });

  it("neither act writes anything of a pane that lives on another desktop", async () => {
    const { a, b, net, roster: r } = await board();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(b, PANE);
    if (key === undefined) throw new Error("no pane");
    offs.push(publishHomes(b.homes));
    const { local } = paneLocalOn(b, r);
    pane.setKeeper(b.ce.world, local);
    offs.push(() => pane.setKeeper(b.ce.world, undefined));
    const e = b.entity(key) as Entity;
    const sent = b.sent.length;
    expect(pane.togglePaneSound(apiOn(b) as never, [e])).toBe(false);
    // (a choice's one transaction stands, empty: ICE answers it written; nothing of the pane is in it)
    pane.chooseDevice(apiOn(b) as never, [e], { id: "phone" } as never);
    await microtasks();
    expect(b.store.sets).toEqual([]);
    expect(b.sent.length).toBe(sent);
  });
});

describe("WO-5 — the kit's placeholder", () => {
  it("a where-made kind that draws no face of its own elsewhere says its title over 'On ‹Mac›', where its acts would stand", () => {
    const said = placeholderWords("Clock", { name: "Mac mini" });
    expect(said).toEqual({ title: "Clock", on: "On Mac mini", label: "Clock · On Mac mini" });
    const facts: SelectionFacts = {
      count: 1,
      locked: false,
      menu: [{ kind: "action", id: "wind", label: "Wind" } as never],
      words: [{ type: "com.example.clock", title: "Clock", state: null, label: "Clock" }],
      openable: false,
      downloadable: false,
      commentable: false,
      elsewhere: true,
      placeholder: said.label,
    };
    const cells = barCells(facts, "mac");
    expect(cells.filter((c) => c.kind === "words")).toEqual([
      { kind: "words", label: "Clock · On Mac mini" },
    ]);
    expect(cells.some((c) => c.kind === "act")).toBe(false);
    // one living here says none of it
    const here = barCells({ ...facts, elsewhere: false, placeholder: undefined } as never, "mac");
    expect(here.some((c) => c.kind === "words")).toBe(false);
    expect(DOC).toBe("doc-homes");
  });
});
