// @vitest-environment node
// BP-S5b (2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list", "The bar's cell", "A switch"; BP-D16 A with both
// doors, BP-D17 B, BP-D18 A) — THE SWITCH, as the window lends it under the SDK's `BROWSER_PROFILES`: this Mac's profiles
// (Default first), the one each pane opens in, and the person's choice — kept in this desktop's store, never the board, so
// it is no transaction and no undo step; main is told the profile used last. The badge's list and the bar's cell reach the
// same door and land the same profile, and the profile the pane now reads is another face's entry (a new surface). A run's
// pane and one that lives on another desktop are none of the person's here. An agent never switches one: no agent tool
// names a profile, and the store refuses an agent's token (fieldd's objects-home-doors rows).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Camera, guardedTransaction, Position } from "@vibecook/ice";
import {
  BROWSER_PROFILE_PROP,
  type BrowserProfiles,
  INK_TOOLS,
  TOOL_SCHEMAS,
  TOOLS,
} from "@vibefield/contracts";
import * as pane from "@vibefield/plugin-browser-pane";
import { BROWSER_PROFILES, type Entity, type KindHost } from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { barCells, menuGroups, type SelectionFacts } from "../src/field/desk/bar/bar-model";
import { publishHomes } from "../src/field/desk/homes/homes";
import { paneProfileOf, profileAtMaking } from "../src/field/desk/profiles/pane-profile";
import {
  badgeListFollow,
  badgeOnScreen,
  badgeStandOf,
  createProfileMenu,
  placeProfileMenu,
  profileMenuRows,
  takeProfile,
} from "../src/field/desk/profiles/profile-menu";
import {
  browserProfilesDoor,
  type ProfilesDoorDeps,
} from "../src/field/desk/profiles/profiles-door";
import type { WindowProfilesState } from "../src/field/desk/profiles/window-profiles";
import {
  openPluginPage,
  publishPluginPageDoor,
  resetPluginPageDoorForTest,
} from "../src/frame/plugin-page-door";
import type { FieldBrowserProfilesHost } from "../src/host";
import { pageEntryOf } from "../src/surfaces/live/desk-live";
import { cellOf, type Desktop, desktop, microtasks, PANE, WHERE_MADE } from "./desk-homes-fixture";

const WORK = "p-work0000000000000000";
const HOME = "p-home0000000000000000";
const AT = "2026-11-28T00:00:00.000Z";
const LIST: BrowserProfiles = {
  profiles: [
    { id: WORK, label: "Work", color: "violet", createdAt: AT },
    { id: HOME, label: "Home", color: "aqua", createdAt: AT },
  ],
  removed: [],
  lastUsed: "desk",
};
const listed = (list: BrowserProfiles = LIST): WindowProfilesState => ({ is: "listed", list });

const opened: Desktop[] = [];
const unpublished: (() => void)[] = [];
afterEach(() => {
  for (const off of unpublished.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

function homesWith(state: { now: WindowProfilesState }) {
  const d = desktop("a", undefined, {
    madeStays: (ce) => profileAtMaking(ce, () => state.now, WHERE_MADE),
  });
  opened.push(d);
  unpublished.push(publishHomes(d.start()));
  return d;
}

function hostMakes(d: Desktop, stays?: Record<string, unknown>): string {
  const widget = d.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const e = d.ce.ops.spawnWidget(PANE, {
    x: 400,
    y: 40,
    w: widget.defaultSize.w,
    h: widget.defaultSize.h,
    props: {},
    undoable: false,
  });
  d.homes.madeHere(e, stays);
  return d.keyOf(e);
}

/** Main's door as the window reaches it: the list it answers, what it was asked. */
function mainOf(over: { list?: BrowserProfiles; full?: boolean } = {}) {
  const lastUsed: string[] = [];
  const created: { label: string; color: string }[] = [];
  const main = {
    list: async () => ({ status: "listed" as const, list: over.list ?? LIST }),
    create: async (params: { label: string; color: string }) => {
      created.push(params);
      if (over.full === true) return { status: "refused" as const, reason: "full" as const };
      return {
        status: "done" as const,
        profile: { id: "p-made0000000000000000", ...params, createdAt: AT },
      };
    },
    setLastUsed: async ({ ref }: { ref: string }) => {
      lastUsed.push(ref);
      return { status: "done" as const };
    },
  } as unknown as FieldBrowserProfilesHost;
  return { main, lastUsed, created };
}

/** The door over desktop `d`: its homes keep, the list `state` says, `here` the keys it runs, `runs` those a run made. */
function doorOf(
  d: Desktop,
  over: {
    state?: { now: WindowProfilesState };
    here?: (key: string) => boolean;
    runs?: readonly string[];
    main?: FieldBrowserProfilesHost;
    pages?: Pick<ProfilesDoorDeps, "ownerOf" | "openPage">;
    /** BP mend 4: the live pages' hold of the page a switch leaves */
    holdLeft?: ProfilesDoorDeps["holdLeft"];
  } = {},
) {
  const kept: [string, Readonly<Record<string, unknown>>][] = [];
  const door = browserProfilesDoor({
    ...over.pages,
    engine: d.ce,
    list: () => (over.state ?? { now: listed() }).now,
    onList: () => () => undefined,
    onHomes: () => () => undefined,
    livesHere: over.here ?? (() => true),
    runOf: (key) => (over.runs?.includes(key) === true ? { is: "run" } : { is: "none" }),
    keep: async (key, patch) => {
      kept.push([key, patch]);
      await d.homes.keep(key, patch);
    },
    main: over.main ?? mainOf().main,
    ...(over.holdLeft === undefined ? {} : { holdLeft: over.holdLeft }),
  });
  return { door, kept };
}

describe("BP-S5b — the window's switch, lent under BROWSER_PROFILES", () => {
  it("lists this Mac's profiles, Default first and unlit; nothing while the list can't be read", async () => {
    const d = homesWith({ now: listed() });
    const state = { now: listed() };
    const { door } = doorOf(d, { state });
    expect(door.list()).toEqual([
      { id: "desk", name: "Default", light: null },
      { id: WORK, name: "Work", light: "violet" },
      { id: HOME, name: "Home", light: "aqua" },
    ]);
    for (const now of [{ is: "unreadable" }, { is: "waiting" }, { is: "absent" }] as const) {
      state.now = now;
      expect(door.list(), now.is).toBeUndefined();
    }
  });

  it("answers a pane's own: Default for one that names none, its kept profile — none for a run's pane or one living elsewhere", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const plain = hostMakes(d);
    const work = hostMakes(d, { [BROWSER_PROFILE_PROP]: WORK });
    const run = hostMakes(d, { agentRun: "pg-01JA7RUNAAAAAAAAAAAAAAAAAA" });
    await microtasks();
    const { door } = doorOf(d, { runs: [run] });
    expect(door.own(plain)).toBe("desk");
    expect(door.own(work)).toBe(WORK);
    expect(door.own(run)).toBeUndefined();
    expect(doorOf(d, { here: () => false }).door.own(work)).toBeUndefined();
  });

  it("a switch keeps the profile in this desktop's store and tells main it was used last — NO transaction: the board is untouched and ⌘Z undoes nothing", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    const sent = d.sent.length;
    const m = mainOf();
    const { door, kept } = doorOf(d, { main: m.main });
    await expect(door.choose(key, WORK)).resolves.toEqual({ is: "chosen", id: WORK });
    await microtasks();
    expect(kept).toEqual([[key, { [BROWSER_PROFILE_PROP]: WORK }]]);
    expect(d.store.entries.get(key)?.props[BROWSER_PROFILE_PROP]).toBe(WORK);
    expect(cellOf(d, key, "props")[BROWSER_PROFILE_PROP]).toBe("");
    expect(m.lastUsed).toEqual([WORK]);
    expect(d.sent.length).toBe(sent);
    expect(d.ce.docs.undo()).toBe(false);
    // the pane now reads it: another face's entry — a new surface (desk-live mints by it)
    expect(paneProfileOf(d.ce, key, listed())).toMatchObject({ is: "listed", ref: WORK });
    expect(pageEntryOf(key, WORK)).not.toBe(pageEntryOf(key, "desk"));
  });

  it("BP mend 4 (H4): the page a switch leaves is held until the keep is answered — let go once kept, kept when refused", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    for (const refuse of [false, true]) {
      const told: [string, string | boolean][] = [];
      // fieldd refuses the set mend A's `keepHere` sends
      d.store.fail.beforeNext = refuse;
      const { door } = doorOf(d, {
        holdLeft: (held) => {
          told.push([held, "held"]);
          return (kept) => told.push([held, kept]);
        },
      });
      const taken = await door.choose(key, refuse ? HOME : WORK);
      expect(taken.is).toBe(refuse ? "refused" : "chosen");
      // held before the keep was asked, and told how it ended, once
      expect(told).toEqual([
        [key, "held"],
        [key, !refuse],
      ]);
      // and the pane reads the profile fieldd kept: Work, never Home
      expect(door.own(key)).toBe(WORK);
    }
  });

  it("refuses, writing nothing: a profile not on the list, a run's pane, a pane living elsewhere", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    for (const [what, over, id] of [
      ["not listed", {}, "p-none0000000000000000"],
      ["a run's pane", { runs: [key] }, WORK],
      ["elsewhere", { here: () => false }, WORK],
    ] as const) {
      const m = mainOf();
      const { door, kept } = doorOf(d, { ...over, main: m.main });
      const taken = await door.choose(key, id);
      expect(taken.is, what).toBe("refused");
      expect(kept, what).toEqual([]);
      expect(m.lastUsed, what).toEqual([]);
    }
  });

  it("New browser profile…: made with the next free light, the pane opened in it; a taken name and this Mac's most are refused in the form's words", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    const m = mainOf();
    const { door, kept } = doorOf(d, { main: m.main });
    await expect(door.create(key, "  Clients ")).resolves.toEqual({
      is: "chosen",
      id: "p-made0000000000000000",
    });
    expect(m.created).toEqual([{ label: "Clients", color: "rose" }]);
    expect(kept).toEqual([[key, { [BROWSER_PROFILE_PROP]: "p-made0000000000000000" }]]);
    const taken = await doorOf(d, { main: mainOf().main }).door.create(key, "work");
    expect(taken).toEqual({ is: "refused", said: "There's already a profile named Work." });
    const full = await doorOf(d, { main: mainOf({ full: true }).main }).door.create(key, "Other");
    expect(full).toMatchObject({ is: "refused" });
    expect(full.is === "refused" ? full.said : "").toMatch(/at most 63 browser profiles/);
  });

  // BP mend 3 (2026-11-28): main holds the name rule; a name another window took meanwhile is said in its own words
  it("a name main says is taken (another window made it meanwhile) is refused in the name's own words", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    const m = mainOf();
    const main = {
      ...m.main,
      create: async () => ({ status: "refused" as const, reason: "taken" as const }),
    } as unknown as FieldBrowserProfilesHost;
    const { door, kept } = doorOf(d, { main });
    expect(await door.create(key, " Clients ")).toEqual({
      is: "refused",
      said: "There's already a profile named Clients.",
    });
    expect(kept).toEqual([]);
  });

  // BP mend 3 (2026-11-28; §8 "Panes in different profiles … a profile taken opens each of them in it"): the others are
  // switched to the profile just made by this door, whether or not main's change has reached the window yet
  it("New browser profile… over several panes: the others switch to it before the window's list has heard of it", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const a = hostMakes(d);
    const b = hostMakes(d);
    await microtasks();
    const state = { now: listed() };
    const { door, kept } = doorOf(d, { state });
    const made = await door.create(a, "Clients");
    expect(made).toEqual({ is: "chosen", id: "p-made0000000000000000" });
    // (the window's list still says Work and Home: main's change has not arrived)
    await expect(door.choose(b, "p-made0000000000000000")).resolves.toEqual({
      is: "chosen",
      id: "p-made0000000000000000",
    });
    expect(kept.map(([key]) => key)).toEqual([a, b]);
    // once the list says it was deleted, it is refused like any other
    state.now = listed({ ...LIST, removed: ["p-made0000000000000000"] });
    expect((await door.choose(a, "p-made0000000000000000")).is).toBe("refused");
  });

  it("BOTH DOORS land the same profile: the badge's list and the bar's cell reach the one switch", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const a = hostMakes(d);
    const b = hostMakes(d);
    await microtasks();
    const { door, kept } = doorOf(d);
    // the badge's list: its row taken
    await takeProfile({ key: a, badge: { x0: 0, y0: 0, x1: 1, y1: 1 }, view: VIEW, door }, HOME);
    // the bar's cell: the kind's own act over pane b, through the host's service
    const keys = new Map([[d.entity(b), b]]);
    const local = pane.createPaneLocal({
      pass: () => undefined,
      use: <T>(k: { name: string }) =>
        (k.name === BROWSER_PROFILES.name ? door : undefined) as T | undefined,
      keyOf: (e: Entity) => keys.get(e),
    } as unknown as KindHost);
    const world = {} as never;
    pane.setKeeper(world, local);
    const [cell] = pane.PANE_ACTS;
    cell?.run({ world, entities: [d.entity(b)] } as never, { id: HOME });
    await microtasks();
    pane.setKeeper(world, undefined);
    expect(kept).toEqual([
      [a, { [BROWSER_PROFILE_PROP]: HOME }],
      [b, { [BROWSER_PROFILE_PROP]: HOME }],
    ]);
    expect(door.own(a)).toBe(HOME);
    expect(door.own(b)).toBe(HOME);
  });
});

// BP mend 2 (2026-11-28; DESIGN.md §8 "Its list") — Browser settings…: the Browser's page in Plugins…, never Settings.
// The host names the page by the plugin whose kind the pane is (the window's registry's `ownerOf`), never by a plugin id
// it spells, and opens it through the frame's one way into Plugins… (ChromeLayer's `openPlugins`, published as a door).
describe("BP mend 2 — Browser settings… opens the Browser's page in Plugins…", () => {
  afterEach(() => resetPluginPageDoorForTest());

  it("opens Plugins… on the page of the plugin whose kind the pane is; nothing for a key not on the board or a kind no plugin owns", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    const opened: string[] = [];
    const owners: string[] = [];
    const { door } = doorOf(d, {
      pages: {
        ownerOf: (type) => {
          owners.push(type);
          return type === PANE ? "the-pane's-plugin" : undefined;
        },
        openPage: (plugin) => {
          opened.push(plugin);
          return true;
        },
      },
    });
    expect(door.openSettings?.(key)).toBe(true);
    expect(owners).toEqual([PANE]);
    expect(opened).toEqual(["the-pane's-plugin"]);
    expect(door.openSettings?.("no-such-key")).toBe(false);
    const none = doorOf(d, { pages: { ownerOf: () => undefined, openPage: () => true } }).door;
    expect(none.openSettings?.(key)).toBe(false);
    expect(opened).toEqual(["the-pane's-plugin"]);
    // a host with no way into Plugins… lends no such door: the list shows no row
    expect(doorOf(d).door.openSettings).toBeUndefined();
  });

  it("the frame's door: a page opened only once the frame has published its way in, and through it alone", () => {
    expect(openPluginPage("the-pane's-plugin")).toBe(false);
    const asked: string[] = [];
    const off = publishPluginPageDoor((plugin) => asked.push(plugin));
    expect(openPluginPage("the-pane's-plugin")).toBe(true);
    expect(asked).toEqual(["the-pane's-plugin"]);
    off();
    expect(openPluginPage("the-pane's-plugin")).toBe(false);
    expect(asked).toEqual(["the-pane's-plugin"]);
  });
});

const VIEW = { width: 1280, height: 800 };

describe("BP-S5b — the badge's list: its rows and where it grows", () => {
  it("its rows: this Mac's profiles, the pane's own checked; none for a pane that is none of the person's", () => {
    const door = {
      list: () => [
        { id: "desk", name: "Default", light: null },
        { id: WORK, name: "Work", light: "violet" },
      ],
      own: (key: string) => (key === "mine" ? WORK : undefined),
    };
    // (BP mend 3: by name alone — no light)
    expect(profileMenuRows(door, "mine")).toEqual([
      { id: "desk", name: "Default", current: false },
      { id: WORK, name: "Work", current: true },
    ]);
    expect(profileMenuRows(door, "a run's")).toBeUndefined();
    expect(profileMenuRows({ ...door, list: () => undefined }, "mine")).toBeUndefined();
  });

  it("grows down, 6 under the badge's foot with its start 6 before the badge's; up where it would cross 8 above the line; clamped to the sides", () => {
    const badge = { x0: 400, y0: 200, x1: 450, y1: 216 };
    expect(placeProfileMenu(badge, { width: 220, height: 180 }, VIEW)).toEqual({
      x: 394,
      y: 222,
      up: false,
      height: 180,
      scroll: false,
    });
    // near the foot: up, its foot 6 over the badge's top
    const low = { x0: 400, y0: 600, x1: 450, y1: 616 };
    expect(placeProfileMenu(low, { width: 220, height: 180 }, VIEW)).toMatchObject({
      y: 600 - 6 - 180,
      up: true,
    });
    // at the window's start or end: kept 16 in
    expect(placeProfileMenu({ ...badge, x0: 2, x1: 40 }, { width: 220, height: 80 }, VIEW).x).toBe(
      16,
    );
    expect(
      placeProfileMenu({ ...badge, x0: 1250, x1: 1270 }, { width: 220, height: 80 }, VIEW).x,
    ).toBe(1280 - 16 - 220);
    // fitting neither way: the roomier side, and it scrolls
    const tall = placeProfileMenu(
      { x0: 400, y0: 380, x1: 450, y1: 396 },
      { width: 220, height: 900 },
      VIEW,
    );
    expect(tall.scroll).toBe(true);
  });

  it("a badge on the desk is placed through the camera; one in hand is already on the screen", () => {
    const camera = { x: 100, y: 50, zoom: 2 };
    expect(badgeOnScreen({ on: "desk", cx: 120, cy: 60, w: 10, h: 4 }, camera)).toEqual({
      x0: 30,
      y0: 16,
      x1: 50,
      y1: 24,
    });
    expect(badgeOnScreen({ on: "screen", cx: 300, cy: 200, w: 40, h: 16 }, camera)).toEqual({
      x0: 280,
      y0: 192,
      x1: 320,
      y1: 208,
    });
  });

  it("one list at a time: opening another replaces it; closing tells once", () => {
    const store = createProfileMenu();
    const told = vi.fn();
    store.subscribe(told);
    const door = {} as never;
    store.open({ key: "a", badge: { x0: 0, y0: 0, x1: 1, y1: 1 }, view: VIEW, door });
    store.open({ key: "b", badge: { x0: 0, y0: 0, x1: 1, y1: 1 }, view: VIEW, door });
    expect(store.state()?.key).toBe("b");
    store.close();
    store.close();
    expect(store.state()).toBeNull();
    expect(told).toHaveBeenCalledTimes(3);
  });
});

describe("BP-S5b — a pane that lives on another desktop shows neither door", () => {
  const PANE_WORDS = {
    type: "vibefield.browser-pane",
    title: "Browser pane",
    state: null,
    label: "Browser pane",
  };
  const facts = (elsewhere: boolean): SelectionFacts => ({
    count: 1,
    locked: false,
    words: [PANE_WORDS],
    openable: true,
    downloadable: false,
    commentable: true,
    elsewhere,
    // the pane's acts as its kind declares them, Browser profile first
    menu: pane.PANE_ACTS.map((act) => ({
      id: act.id,
      label: act.label,
      ...(act.id === "profile"
        ? { choices: [{ id: "desk", label: "Default", current: true }] }
        : {}),
    })),
  });
  const cellIds = (f: SelectionFacts) =>
    barCells(f, "mac").flatMap((cell) => ("id" in cell ? [cell.id] : []));
  const rowIds = (f: SelectionFacts) => menuGroups(f, "mac").flatMap((g) => g.map((r) => r.id));

  it("where it lives the bar's cell stands before Device; on another desktop no profile cell, and More offers none", () => {
    expect(cellIds(facts(false)).slice(0, 3)).toEqual(["profile", "device", "sound"]);
    expect(cellIds(facts(true))).not.toContain("profile");
    expect(rowIds(facts(true)).some((id) => id.includes("profile"))).toBe(false);
  });
  // (its badge control there: plugins/browser-pane test/profile.test.ts — the kind lays no badge and takes no tap)
});

describe("BP-S5b (EL7) — an agent never switches a pane's profile", () => {
  it("no agent tool names a browser profile — not by its name, nor in its input — and the pane declares no tool of its own", () => {
    const named = /(^|_)profile($|_)/u;
    expect(TOOLS.filter((tool) => named.test(tool.name)).map((tool) => tool.name)).toEqual([]);
    expect(INK_TOOLS.filter((tool) => named.test(tool.name))).toEqual([]);
    // (browser_tools_profiles lists the tools an agent holds; it reads, and touches no page)
    expect(TOOLS.find((tool) => tool.name === "browser_tools_profiles")?.readOnly).toBe(true);
    const keysOf = (schema: unknown): string[] => {
      const shape = (schema as { shape?: Record<string, unknown> }).shape;
      return shape === undefined ? [] : Object.keys(shape);
    };
    // no tool that works an object or a page takes a `profile`; the one tool that does take one is agent_spawn, whose
    // `profile` is the AGENT profile set it runs under (the profiles room, scope "profiles"), never a browser's
    const scopeOf = (name: string) => TOOLS.find((tool) => tool.name === name)?.scope;
    const taking = Object.entries(TOOL_SCHEMAS)
      .filter(([, io]) => keysOf(io.input).includes(BROWSER_PROFILE_PROP))
      .map(([name]) => [name, scopeOf(name)]);
    expect(taking).toEqual([["agent_spawn", "profiles"]]);
    expect(JSON.stringify(pane.browserPaneManifest)).toContain('"tools":[]');
  });
});

// BP mend 3 (2026-11-28; §8 "Its list": it closes as a choice's list does) — where the list grew from, as the window reads it:
// the desk's camera and the pane. A zoom, a pan or the pane moved is another stand, and the list closes on it.
describe("BP mend 3 — where the badge's list grew from", () => {
  it("is the camera and the pane: a zoom, a pan and the pane moved each change it; nothing else does", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    const at = badgeStandOf(d.ce, key);
    expect(at).toBeDefined();
    expect(badgeStandOf(d.ce, key)).toBe(at);
    const camera = d.ce.world.getResource(Camera) ?? { x: 0, y: 0, zoom: 1 };
    d.ce.world.setResource(Camera, { ...camera, zoom: camera.zoom * 1.25 });
    const zoomed = badgeStandOf(d.ce, key);
    expect(zoomed).not.toBe(at);
    d.ce.world.setResource(Camera, { ...camera, x: camera.x + 40 });
    expect(badgeStandOf(d.ce, key)).not.toBe(zoomed);
    d.ce.world.setResource(Camera, camera);
    expect(badgeStandOf(d.ce, key)).toBe(at);
    const e = d.entity(key);
    if (e === undefined) throw new Error("no pane");
    const pos = d.ce.world.get(e, Position) ?? { x: 0, y: 0 };
    const session = d.ce.docs.current();
    if (session === undefined) throw new Error("no document");
    guardedTransaction(session.store, d.ce.world, (tx) => {
      tx.edit(e).set(Position, { x: pos.x + 12, y: pos.y });
    });
    expect(badgeStandOf(d.ce, key)).not.toBe(at);
    expect(badgeStandOf(d.ce, "no-such-pane")).toBeUndefined();
  });
});

// BP mend 4 (2026-11-29; Q14) — THE WINDOW'S LIST FOLLOWS ITS BADGE AS THE STAGE WIRES IT: CanvasStage hands the list
// `badgeListFollow` over the desk layer's selection source, read at each ask (the layer is remade with the desk). It
// is driven here on a real desk (its camera and its pane) through a source of ICE's `SelectionSource` shape, which
// tells its subscribers of each frame it publishes; ICE builds its own only inside its GPU desk layer.
describe("BP mend 4 — the list's follow, as the stage wires it", () => {
  it("closes once a published frame finds the camera or the pane moved; a source remade is read at the next ask", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d);
    await microtasks();
    const made = () => {
      const heard = new Set<() => void>();
      return {
        heard,
        anchor: () => ({}) as never,
        subscribe: (fn: () => void) => {
          heard.add(fn);
          return () => heard.delete(fn);
        },
        publish: () => {
          for (const fn of [...heard]) fn();
        },
      };
    };
    let source: ReturnType<typeof made> | null = null;
    const follow = badgeListFollow(d.ce, () => source, key);
    // no layer yet: nothing to watch, nothing closes
    const close0 = vi.fn();
    follow(close0)();
    expect(close0).not.toHaveBeenCalled();
    source = made();
    const close = vi.fn();
    const stop = follow(close);
    expect(source.heard.size).toBe(1);
    // a frame where nothing moved
    source.publish();
    expect(close).not.toHaveBeenCalled();
    // the camera moved: the next published frame closes it
    const camera = d.ce.world.getResource(Camera) ?? { x: 0, y: 0, zoom: 1 };
    d.ce.world.setResource(Camera, { ...camera, x: camera.x + 40 });
    source.publish();
    expect(close).toHaveBeenCalledTimes(1);
    stop();
    expect(source.heard.size).toBe(0);
    // the layer remade (a new source): the next list follows the new one
    d.ce.world.setResource(Camera, camera);
    source = made();
    const again = vi.fn();
    follow(again);
    const e = d.entity(key);
    const session = d.ce.docs.current();
    if (e === undefined || session === undefined) throw new Error("no pane");
    const pos = d.ce.world.get(e, Position) ?? { x: 0, y: 0 };
    guardedTransaction(session.store, d.ce.world, (tx) => {
      tx.edit(e).set(Position, { x: pos.x + 12, y: pos.y });
    });
    source.publish();
    expect(again).toHaveBeenCalledTimes(1);
    // and it is the stage's own wiring
    const stage = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/field/CanvasStage.tsx"),
      "utf8",
    );
    expect(stage).toContain(
      "follow: badgeListFollow(ce, () => handleRef.current?.selection, key),",
    );
  });
});
