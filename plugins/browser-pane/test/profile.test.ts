// BP-S5b (2026-11-28) — A PANE'S BROWSER PROFILE, SWITCHED (BP-D16 A with both doors, BP-D17 B; DESIGN.md §8 "A pane's
// browser profile", "Its list", "The bar's cell"): the badge is a control of the head's own — a tap on it at rest (the
// desk's tap, told to the kind's text part) and its press in hand open the badge's list, the host's own menu, grown from
// the badge; the bar's Browser profile cell stands before Device, its choices this Mac's profiles (the pane's own marked,
// Mixed across two, New browser profile… asking a Name); taking one is the host's switch for each pane, never a
// transaction (⌘Z never undoes it); a switch opens a face of the new profile and closes the old one's. A pane that lives on
// another desktop, and a run's pane, have no badge control and no cell. No GPU and no DOM.
import {
  BROWSER_PROFILES,
  type BrowserProfiles,
  type BrowserProfileTaken,
  DESK_HOMES,
  type DeskHomes,
  type Entity,
  type KindHost,
  LIVE,
  type LiveFace,
  type World,
} from "@vibefield/plugin-sdk/desk";
import { describe, expect, it, vi } from "vitest";
import {
  badgeRect,
  badgeTapped,
  bandDensity,
  bandFor,
  bandLayout,
  controlAt,
  cutOf,
  deviceById,
  headKey,
  headStateOf,
  heldPartAt,
  PANE_ACTS,
  PANE_HELD_ACTS,
  PANE_SIZE,
  type PaneGeometry,
  resolvePane,
  SAMPLE_URL,
  shapeOf,
  stillBadge,
} from "../src";
import { badgeTaps } from "../src/hand";
import { setKeeper } from "../src/home";
import { createPaneLocal } from "../src/local";
import { BROWSER_SETTINGS, NEW_PROFILE, PROFILE_WORDS, profileChoices } from "../src/profile";

const laptop = deviceById("laptop");
if (laptop === undefined) throw new Error("laptop");
const S = shapeOf(cutOf(laptop), laptop);
const WORK = { text: "Work", color: "violet" } as const;
/** Where the committed laptop head lays Work's badge (the head maker's own place: head-still.gen). */
const place = (() => {
  const key = headKey(
    S,
    headStateOf(SAMPLE_URL, S, undefined, null, undefined, false, { badge: WORK }),
    bandDensity(S, bandFor(2)),
  );
  const at = stillBadge(key);
  if (at === undefined) throw new Error(`no committed badge for ${key}`);
  return at;
})();
const atRest = (badge = true): PaneGeometry => {
  const G = resolvePane(
    { cx: 0, cy: 0, w: PANE_SIZE.w, h: PANE_SIZE.h },
    { lift: 0, hover: 0, fade: 1 },
    S,
  );
  return badge ? { ...G, badge: place } : G;
};
const inHand = (): PaneGeometry => {
  const G = resolvePane(
    { cx: 0, cy: 0, w: PANE_SIZE.w, h: PANE_SIZE.h },
    { lift: 1, hover: 0, fade: 1 },
    S,
    undefined,
    undefined,
    0,
    true,
  );
  return { ...G, badge: place };
};

/** This Mac's profiles as a host lends them: Default, Work (violet), Home (aqua); each pane's own by its key. */
function profilesHost(own: Record<string, string | undefined> = {}) {
  const chose: [string, string][] = [];
  const made: [string, string][] = [];
  const opened: [string, unknown][] = [];
  const profiles: BrowserProfiles = {
    list: () => [
      { id: "desk", name: "Default", light: null },
      { id: "p-work00000000000000", name: "Work", light: "violet" },
      { id: "p-home00000000000000", name: "Home", light: "aqua" },
    ],
    own: (key) => own[key],
    choose: async (key, id): Promise<BrowserProfileTaken> => {
      chose.push([key, id]);
      own[key] = id;
      return { is: "chosen", id };
    },
    create: async (key, name): Promise<BrowserProfileTaken> => {
      made.push([key, name]);
      own[key] = "p-made00000000000000";
      return { is: "chosen", id: "p-made00000000000000" };
    },
    openList: (key, at) => {
      opened.push([key, at]);
      return true;
    },
  };
  return { profiles, own, chose, made, opened };
}

type Lent = Partial<Record<string, unknown>>;
const hostOf = (lent: Lent, keys: Record<number, string> = { 1: "pane-1", 2: "pane-2" }) =>
  ({
    pass: () => undefined,
    use: <T>(key: { name: string }) => lent[key.name] as T | undefined,
    keyOf: (e: Entity) => keys[e as number],
  }) as unknown as KindHost;

/** Where objects live: `here` the keys this desktop runs (each keeping nothing), the rest on "Studio". */
const homesOf = (here: readonly string[]): DeskHomes =>
  ({
    livesHere: (key: string) => here.includes(key),
    homeOf: (key: string) => (here.includes(key) ? undefined : { id: "studio", name: "Studio" }),
    homeProps: (key: string) => (here.includes(key) ? {} : undefined),
    setHomeProps: async () => {},
    subscribe: () => () => {},
  }) as unknown as DeskHomes;

describe("the badge is a control of the head's own (finding 2)", () => {
  it("controlAt names the badge where the head laid it — and nothing there without one", () => {
    const [u, v] = place.cap;
    expect(controlAt(S, u, v, place)).toBe("badge");
    expect(controlAt(S, u, v)).not.toBe("badge");
    // the address and the controls beside it are what they were
    const L = bandLayout(S);
    expect(controlAt(S, L.address[0] + L.address[2] / 2, L.cy, place)).toBe("address");
  });

  it("AT REST a tap on the badge is the badge's (the desk's tap, as the pane's own eye sees it); off it, and with none laid, not", () => {
    const G = atRest();
    const r = badgeRect(G, place);
    expect(badgeTapped(G, r.cx, r.cy)).toBe(true);
    expect(badgeTapped(G, r.cx + r.w, r.cy)).toBe(false);
    expect(badgeTapped(atRest(false), r.cx, r.cy)).toBe(false);
    // in hand the tap is never the route: the hand's own press is (a named part)
    expect(badgeTapped(inHand(), r.cx, r.cy)).toBe(false);
  });

  it("IN HAND the badge is a named part, and its press opens the list where the hand shows it", () => {
    const G = inHand();
    const r = badgeRect(G, place);
    expect(heldPartAt(G, r.cx, r.cy)).toBe("badge");
  });

  it("the first click AT REST opens the list: the kind's text part takes the desk's tap, grows the list from the badge's rect on the desk, and leaves the tap to the desk", () => {
    const p = profilesHost({ "pane-1": "p-work00000000000000" });
    const local = createPaneLocal(
      hostOf({ [BROWSER_PROFILES.name]: p.profiles, [DESK_HOMES.name]: homesOf(["pane-1"]) }),
    );
    const G = atRest();
    const r = badgeRect(G, place);
    const driver = {
      tapped: (e: Entity, g: PaneGeometry, x: number, y: number) => local.tapped(e, g, x, y),
    };
    const part = badgeTaps({ geometryOf: () => G, driver } as never);
    expect(part.part).toBe("vibefield.browser-pane.badge");
    // the tap is never the editor's (no lease): the desk keeps doing with it what it does
    expect(part.tap({ wx: r.cx, wy: r.cy, found: true, hit: 1 as Entity })).toBeUndefined();
    expect(p.opened).toEqual([["pane-1", { on: "desk", cx: r.cx, cy: r.cy, w: r.w, h: r.h }]]);
    // a tap on the pane off its badge, or on nothing, opens nothing
    part.tap({ wx: r.cx + r.w, wy: r.cy, found: true, hit: 1 as Entity });
    part.tap({ wx: r.cx, wy: r.cy, found: false, hit: undefined });
    expect(p.opened).toHaveLength(1);
  });

  it("a pane that lives on ANOTHER desktop has no badge control: a tap where its badge would be opens nothing", () => {
    const p = profilesHost({ "pane-1": "p-work00000000000000" });
    const local = createPaneLocal(
      hostOf({ [BROWSER_PROFILES.name]: p.profiles, [DESK_HOMES.name]: homesOf([]) }),
    );
    const G = atRest();
    const r = badgeRect(G, place);
    expect(local.tapped(1 as Entity, G, r.cx, r.cy)).toBe(false);
    expect(p.opened).toEqual([]);
  });
});

describe("the bar's cell: Browser profile, before Device", () => {
  const ctxOf = (world: World, entities: number[]) => ({
    world,
    entities: entities as Entity[],
    props: () => ({}),
    local: undefined,
  });

  it("stands before Device on the bar and in hand", () => {
    expect(PANE_ACTS.map((a) => a.id)).toEqual(["profile", "device", "sound"]);
    expect(PANE_HELD_ACTS.map((a) => a.id)).toEqual(["profile", "device", "sound"]);
    for (const acts of [PANE_ACTS, PANE_HELD_ACTS])
      expect(acts[0]?.label).toBe(PROFILE_WORDS.label);
  });

  // BP mend 3 (2026-11-28; DESIGN.md §2.11, §9 "over the profiles by name"): by name alone — the rows wore each light's
  // swatch, and the light is drawn in one place, the badge
  it("its choices: each profile by name alone (Default first), the pane's own marked, New browser profile… asking a Name", () => {
    const p = profilesHost();
    const rows = profileChoices(p.profiles, ["p-work00000000000000"]) ?? [];
    expect(rows.map((c) => [c.id, c.label, c.current === true, c.swatch])).toEqual([
      ["desk", "Default", false, undefined],
      ["p-work00000000000000", "Work", true, undefined],
      ["p-home00000000000000", "Home", false, undefined],
      [NEW_PROFILE, "New browser profile…", false, undefined],
    ]);
    expect(rows.at(-1)?.fields?.map((f) => [f.id, f.label, f.kind])).toEqual([
      ["name", "Name", "text"],
    ]);
    // Default's pane: Default marked (the first profile can be made from it)
    expect(profileChoices(p.profiles, ["desk"])?.find((c) => c.current)?.id).toBe("desk");
    // two panes in different profiles: none marked — the pill says Mixed
    expect(
      profileChoices(p.profiles, ["desk", "p-work00000000000000"])?.some((c) => c.current),
    ).toBe(false);
  });

  it("offers nothing over a run's pane or one that lives elsewhere (the host's `own` undefined), nor while the list can't be read", () => {
    const p = profilesHost();
    expect(profileChoices(p.profiles, [undefined])).toBeUndefined();
    expect(profileChoices(p.profiles, ["desk", undefined])).toBeUndefined();
    expect(profileChoices({ list: () => undefined }, ["desk"])).toBeUndefined();
    expect(
      profileChoices(
        {
          list: () => {
            throw new Error("no");
          },
        },
        ["desk"],
      ),
    ).toBeUndefined();
    // the cell over a pane elsewhere, through the keeper: no choices, and faint
    const world = {} as World;
    const local = createPaneLocal(
      hostOf({ [BROWSER_PROFILES.name]: p.profiles, [DESK_HOMES.name]: homesOf([]) }),
    );
    setKeeper(world, local);
    const [cell] = PANE_ACTS;
    expect(cell?.choices?.(ctxOf(world, [1]))).toBeUndefined();
    expect(cell?.state?.(ctxOf(world, [1]))).toEqual({ enabled: false });
    setKeeper(world, undefined);
  });

  it("taking a profile is the host's switch for each pane — NEVER a transaction (⌘Z never undoes it)", async () => {
    const p = profilesHost({ "pane-1": "desk", "pane-2": "p-home00000000000000" });
    const world = {} as World;
    setKeeper(world, createPaneLocal(hostOf({ [BROWSER_PROFILES.name]: p.profiles })));
    const transact = vi.fn();
    const [cell] = PANE_ACTS;
    const [tool] = PANE_HELD_ACTS;
    expect(cell?.choices?.(ctxOf(world, [1, 2]))?.some((c) => c.current)).toBe(false);
    cell?.run({ world, entities: [1, 2] as Entity[], transact } as never, {
      id: "p-work00000000000000",
    });
    await Promise.resolve();
    expect(p.chose).toEqual([
      ["pane-1", "p-work00000000000000"],
      ["pane-2", "p-work00000000000000"],
    ]);
    // the held bar's: the one in hand, by the same door
    tool?.run?.({ world, entity: 1 as Entity, transact } as never, { id: "desk" });
    await Promise.resolve();
    expect(p.chose.at(-1)).toEqual(["pane-1", "desk"]);
    expect(transact).not.toHaveBeenCalled();
    setKeeper(world, undefined);
  });

  it("New browser profile…: made once with its name, then every other selected pane switched to it; an empty name asks nothing", async () => {
    const p = profilesHost({ "pane-1": "desk", "pane-2": "desk" });
    const world = {} as World;
    setKeeper(world, createPaneLocal(hostOf({ [BROWSER_PROFILES.name]: p.profiles })));
    const [cell] = PANE_ACTS;
    cell?.run({ world, entities: [1, 2] as Entity[] } as never, {
      id: NEW_PROFILE,
      values: { name: "  " },
    });
    await Promise.resolve();
    expect(p.made).toEqual([]);
    cell?.run({ world, entities: [1, 2] as Entity[] } as never, {
      id: NEW_PROFILE,
      values: { name: "Clients" },
    });
    await new Promise((done) => setTimeout(done, 0));
    expect(p.made).toEqual([["pane-1", "Clients"]]);
    expect(p.chose).toEqual([["pane-2", "p-made00000000000000"]]);
    setKeeper(world, undefined);
  });
});

describe("a switch opens a face of the new profile (finding 1)", () => {
  const spec = {
    source: "browser",
    url: "https://example.com/",
    viewport: S.viewport,
    deviceScaleFactor: S.device.dpr,
    scheme: "light",
    label: "example.com",
  } as const;
  const sourcesOf = () => {
    const opened: string[] = [];
    const closed: number[] = [];
    let n = 0;
    return {
      opened,
      closed,
      open(key: string) {
        const id = n++;
        opened.push(key);
        return {
          key,
          texture: () => undefined,
          take: () => false,
          state: () => ({ is: "starting" }),
          info: () => ({}),
          demand: () => {},
          input: () => {},
          close: () => {
            closed.push(id);
          },
        } as unknown as LiveFace;
      },
    };
  };

  it("the same profile keeps its face; another closes it and opens one of the new — the same address fresh", () => {
    const p = profilesHost({ "pane-1": "desk" });
    const sources = sourcesOf();
    const local = createPaneLocal(
      hostOf({ [LIVE.name]: sources, [BROWSER_PROFILES.name]: p.profiles }),
    );
    const first = local.face(1 as Entity, spec, S);
    expect(local.face(1 as Entity, spec, S)).toBe(first);
    expect(sources.opened).toEqual(["pane-1"]);
    p.own["pane-1"] = "p-work00000000000000";
    const second = local.face(1 as Entity, spec, S);
    expect(second).not.toBe(first);
    expect(sources.opened).toEqual(["pane-1", "pane-1"]);
    expect(sources.closed).toEqual([0]);
    expect(local.profileOf(1 as Entity)).toBe("p-work00000000000000");
  });

  // WO mend C4's rule (2026-11-30), for the profile. The desk draws a removed pane through the fade of its delete, its
  // record asking for its face each frame of it, and the document keys a removed object no longer. Asked by the key
  // alone its profile read as none: "another profile" to the faces, so the face was closed as for a switch and none
  // could open (a face opens by a key). Every pane has a profile where the host lends them (Default is one).
  for (const [name, id] of [
    ["the default profile", "desk"],
    ["a named profile", "p-work00000000000000"],
  ] as const)
    it(`a pane in ${name}, removed, keeps its face to the fade's end: unkeyed, it opens in the profile it last opened in`, () => {
      const keys: Record<number, string> = { 1: "pane-1" };
      const p = profilesHost({ "pane-1": id });
      const sources = sourcesOf();
      const local = createPaneLocal(
        hostOf({ [LIVE.name]: sources, [BROWSER_PROFILES.name]: p.profiles }, keys),
      );
      const first = local.face(1 as Entity, spec, S);
      expect(first).toBeDefined();
      // removed: the document keys it no longer
      delete keys[1];
      expect(local.face(1 as Entity, spec, S)).toBe(first);
      expect(local.profileOf(1 as Entity)).toBe(id);
      expect(sources.closed).toEqual([]);
      // the fade ended: forget closes it, and nothing is remembered of the entity
      local.forget?.(1 as Entity);
      expect(sources.closed).toEqual([0]);
      expect(local.profileOf(1 as Entity)).toBeUndefined();
      expect(local.face(1 as Entity, spec, S)).toBeUndefined();
      expect(sources.opened).toEqual(["pane-1"]);
    });

  it("a true switch is still a switch: a keyed pane whose profile moves is asked afresh each time, never answered from memory", () => {
    const p = profilesHost({ "pane-1": "desk" });
    const sources = sourcesOf();
    const local = createPaneLocal(
      hostOf({ [LIVE.name]: sources, [BROWSER_PROFILES.name]: p.profiles }),
    );
    local.face(1 as Entity, spec, S);
    p.own["pane-1"] = "p-home00000000000000";
    expect(local.profileOf(1 as Entity)).toBe("p-home00000000000000");
    local.face(1 as Entity, spec, S);
    expect(sources.closed).toEqual([0]);
    expect(sources.opened).toEqual(["pane-1", "pane-1"]);
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §8 "When its profile is gone", "The bar's cell") — A PANE WHOSE PROFILE IS GONE can still
// be switched from the bar: its cell names that state in its badge's words (the host's), never Mixed; the list offers the
// others and New browser profile…; taking the state's own row switches nothing.
describe("BP mend 3 — the bar's cell over a pane whose profile is gone", () => {
  const GONE = "p-gone00000000000000";
  const ctxOf = (world: World, entities: number[]) => ({
    world,
    entities: entities as Entity[],
    props: () => ({}),
    local: undefined,
  });
  const badgesOf = (text: string) => ({ badge: () => ({ text, color: "" }) });

  it("names the state in its badge's words, marked at the list's head — never Mixed — and offers the others", () => {
    const p = profilesHost({ "pane-1": GONE });
    const world = {} as World;
    setKeeper(
      world,
      createPaneLocal(
        hostOf({
          [BROWSER_PROFILES.name]: p.profiles,
          "vibefield.browser-pane.badges": badgesOf("Profile deleted"),
        }),
      ),
    );
    const [cell] = PANE_ACTS;
    const rows = cell?.choices?.(ctxOf(world, [1])) ?? [];
    expect(rows.map((c) => [c.id, c.label, c.current === true, c.group])).toEqual([
      [GONE, "Profile deleted", true, "gone"],
      ["desk", "Default", false, "profiles"],
      ["p-work00000000000000", "Work", false, "profiles"],
      ["p-home00000000000000", "Home", false, "profiles"],
      [NEW_PROFILE, "New browser profile…", false, "new"],
    ]);
    // taking it switches nothing; taking another switches the pane
    cell?.run({ world, entities: [1] as Entity[] } as never, { id: GONE });
    expect(p.chose).toEqual([]);
    cell?.run({ world, entities: [1] as Entity[] } as never, { id: "p-work00000000000000" });
    expect(p.chose).toEqual([["pane-1", "p-work00000000000000"]]);
    setKeeper(world, undefined);
  });

  it("two panes, one gone and one in Work, are Mixed; two in the same gone profile are named", () => {
    const p = profilesHost();
    expect(
      profileChoices(p.profiles, [GONE, "p-work00000000000000"], "Profile deleted")?.some(
        (c) => c.current,
      ),
    ).toBe(false);
    expect(
      profileChoices(p.profiles, [GONE, GONE], "Profile deleted")?.find((c) => c.current)?.label,
    ).toBe("Profile deleted");
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §8 "A pane's browser profile": a refusal "in §9's words wherever it was asked") — THE
// BAR'S CELL SAYS EVERY REFUSAL. ICE's act shows no words of its own, so the refused pane's capsule says the host's words
// for a moment (its momentary "saying"): a name taken, this Mac's most, a store that would not keep it. And with several
// panes selected, New browser profile… switches the others to the profile just made.
describe("BP mend 3 — the bar's cell says its refusals", () => {
  const refusing = (said: string, on: "create" | "choose") => {
    const p = profilesHost({ "pane-1": "desk", "pane-2": "desk" });
    const refused = async (): Promise<BrowserProfileTaken> => ({ is: "refused", said });
    return {
      ...p,
      profiles: { ...p.profiles, ...(on === "create" ? { create: refused } : { choose: refused }) },
    };
  };
  const settle = () => new Promise((done) => setTimeout(done, 0));

  for (const [what, said] of [
    ["a name taken", "There’s already a profile named Work."],
    [
      "this Mac's most",
      "This Mac keeps at most 63 browser profiles besides Default. Delete one to make another.",
    ],
    ["a save refused", "Couldn’t save that. Try again."],
  ] as const)
    it(`New browser profile… refused (${what}): the pane's capsule says the host's words for a moment`, async () => {
      const p = refusing(said, "create");
      const world = {} as World;
      const remade: number[] = [];
      const local = createPaneLocal({
        ...(hostOf({ [BROWSER_PROFILES.name]: p.profiles }) as object),
        remake: (e: Entity) => remade.push(e as number),
        wake: () => {},
      } as unknown as KindHost);
      setKeeper(world, local);
      const [cell] = PANE_ACTS;
      cell?.run({ world, entities: [1, 2] as Entity[] } as never, {
        id: NEW_PROFILE,
        values: { name: "Work" },
      });
      await settle();
      expect(local.saying(1 as Entity)).toBe(said);
      expect(local.saying(2 as Entity)).toBeUndefined();
      expect(remade).toContain(1);
      // its moment: from the first tick after it, then the pane is made again saying its address
      local.tick?.(1000);
      expect(local.saying(1 as Entity)).toBe(said);
      expect(local.due?.(1000)).toBeLessThanOrEqual(1000 + 2600);
      local.tick?.(1000 + 2600);
      expect(local.saying(1 as Entity)).toBeUndefined();
      setKeeper(world, undefined);
    });

  it("a switch refused is said on each pane it was refused for", async () => {
    const p = refusing("Couldn’t save that. Try again.", "choose");
    const world = {} as World;
    const local = createPaneLocal({
      ...(hostOf({ [BROWSER_PROFILES.name]: p.profiles }) as object),
      remake: () => {},
      wake: () => {},
    } as unknown as KindHost);
    setKeeper(world, local);
    const [cell] = PANE_ACTS;
    cell?.run({ world, entities: [1, 2] as Entity[] } as never, { id: "p-work00000000000000" });
    await settle();
    expect([local.saying(1 as Entity), local.saying(2 as Entity)]).toEqual([
      "Couldn’t save that. Try again.",
      "Couldn’t save that. Try again.",
    ]);
    setKeeper(world, undefined);
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §8 "The bar's cell": its list is the badge's) — the bar's list keeps within the 64 choices
// ICE reads (0.23.0's readActChoices cuts the rest, last first), so at the most a Mac keeps (Default and 63) New browser
// profile… is still offered: the profiles give way first, never Default and never the panes' own. And Browser settings…
// stands at its foot where the host lends a way into Plugins….
describe("BP mend 3 — the bar's list: within ICE's 64, Browser settings… at its foot", () => {
  const many = (
    named: number,
    settings: boolean,
  ): Pick<BrowserProfiles, "list" | "openSettings"> => ({
    list: () => [
      { id: "desk", name: "Default", light: null },
      ...Array.from({ length: named }, (_, n) => ({
        id: `p-${String(n).padStart(20, "0")}`,
        name: `Profile ${n + 1}`,
        light: "violet",
      })),
    ],
    ...(settings ? { openSettings: () => true } : {}),
  });

  it("at 63 named profiles it still offers New browser profile… (and Browser settings…), within 64", () => {
    const last = `p-${String(62).padStart(20, "0")}`;
    for (const settings of [false, true]) {
      const rows = profileChoices(many(63, settings), [last]) ?? [];
      expect(rows.length, `settings ${settings}`).toBeLessThanOrEqual(64);
      expect(rows.some((c) => c.id === NEW_PROFILE)).toBe(true);
      expect(rows.some((c) => c.id === BROWSER_SETTINGS)).toBe(settings);
      // Default and the pane's own stay; the profiles give way from the list's end
      expect(rows[0]?.id).toBe("desk");
      expect(rows.find((c) => c.current)?.id).toBe(last);
    }
    // with room, every profile is offered
    expect(
      profileChoices(many(10, true), ["desk"])?.filter((c) => c.group === "profiles"),
    ).toHaveLength(11);
  });

  it("Browser settings… stands after New browser profile… where the host lends a way into Plugins…, and opens it for the pane", () => {
    const opened: string[] = [];
    const p = profilesHost({ "pane-1": "desk" });
    const lent = {
      ...p.profiles,
      openSettings: (key: string) => {
        opened.push(key);
        return true;
      },
    };
    const rows = profileChoices(lent, ["desk"]) ?? [];
    expect(rows.slice(-2).map((c) => [c.id, c.label])).toEqual([
      [NEW_PROFILE, "New browser profile…"],
      [BROWSER_SETTINGS, "Browser settings…"],
    ]);
    expect(profileChoices(p.profiles, ["desk"])?.some((c) => c.id === BROWSER_SETTINGS)).toBe(
      false,
    );
    const world = {} as World;
    setKeeper(world, createPaneLocal(hostOf({ [BROWSER_PROFILES.name]: lent })));
    const [cell] = PANE_ACTS;
    cell?.run({ world, entities: [1] as Entity[] } as never, { id: BROWSER_SETTINGS });
    expect(opened).toEqual(["pane-1"]);
    expect(p.chose).toEqual([]);
    setKeeper(world, undefined);
  });
});
