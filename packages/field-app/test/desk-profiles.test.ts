// @vitest-environment node
// BP-S4 (2026-11-28; DESIGN.md §8 "A pane's browser profile"; BP-D10 A, BP-D18 A; WO-D2 A) — WHICH BROWSER PROFILE A PANE
// OPENS IN, as the host reads it: the pane's kept `profile` (a prop that stays on its Mac, read from this desktop's store,
// never the board) against this Mac's list as the window holds it, fail-closed, with three answers and never a guess. A
// new pane made here starts in the one used last; one made before profiles is in Default. The badge each pane wears is
// lent from the same reading: its profile's name and light, none for Default, a run's pane or one living elsewhere.
import {
  BROWSER_PROFILE_PROP,
  type BrowserProfiles,
  type BrowserProfilesListResult,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { publishHomes } from "../src/field/desk/homes/homes";
import {
  paneBadgesOf,
  paneProfileOf,
  profileAtMaking,
  readProfile,
  storedProfileOf,
} from "../src/field/desk/profiles/pane-profile";
import {
  createWindowProfiles,
  relistMs,
  type WindowProfilesState,
} from "../src/field/desk/profiles/window-profiles";
import type { FieldBrowserProfilesHost } from "../src/host";
import {
  cellOf,
  type Desktop,
  desktop,
  iceMakes,
  keysOf,
  microtasks,
  PANE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const WORK = "p-work0000000000000000";
const HOME = "p-home0000000000000000";
const GONE = "p-gone0000000000000000";
const AT = "2026-11-28T00:00:00.000Z";
const LIST: BrowserProfiles = {
  profiles: [
    { id: WORK, label: "Work", color: "violet", createdAt: AT },
    { id: HOME, label: "Home", color: "aqua", createdAt: AT },
  ],
  removed: [GONE],
  lastUsed: WORK,
};
const listed = (list: BrowserProfiles = LIST): WindowProfilesState => ({ is: "listed", list });

describe("BP-S4 — a pane's profile read against this Mac's list: three answers, each failure by name", () => {
  it("names none, or the desk's: Default", () => {
    for (const stored of ["", "desk"]) {
      for (const list of [listed(), { is: "unreadable" } as const, { is: "waiting" } as const])
        expect(readProfile(stored, list), `${stored} ${list.is}`).toEqual({ is: "default" });
    }
  });

  it("a listed profile, with its record", () => {
    expect(readProfile(WORK, listed())).toEqual({
      is: "listed",
      ref: WORK,
      record: LIST.profiles[0],
    });
  });

  it("deleted here: `removed`; never listed here: `unknown`; the list unreadable: `unreadable` — each by name", () => {
    expect(readProfile(GONE, listed())).toEqual({ is: "failed", ref: GONE, why: "removed" });
    const other = "p-other000000000000000";
    expect(readProfile(other, listed())).toEqual({ is: "failed", ref: other, why: "unknown" });
    expect(readProfile(WORK, { is: "unreadable" })).toEqual({
      is: "failed",
      ref: WORK,
      why: "unreadable",
    });
    // no list on this host (a harness): a named profile is none this Mac keeps
    expect(readProfile(WORK, { is: "absent" })).toEqual({
      is: "failed",
      ref: WORK,
      why: "unknown",
    });
    // a kept value that is no profile's id names none this Mac could list
    for (const odd of ["Work", "p-", "p-UPPERCASE00000000000", "run:01JA7"])
      expect(readProfile(odd, listed()), odd).toEqual({ is: "failed", ref: "", why: "unknown" });
  });

  it("never a guess: a named profile while the list is unheard is `waiting`; a pane that can't be read here is `waiting`", () => {
    expect(readProfile(WORK, { is: "waiting" })).toEqual({ is: "waiting", ref: WORK });
    expect(readProfile(undefined, listed())).toEqual({ is: "waiting", ref: "" });
  });
});

/** Main's door, as a row answers it. */
function fakeMain(first: Promise<BrowserProfilesListResult>) {
  const told = new Set<(list: BrowserProfiles) => void>();
  const door = {
    list: () => first,
    onChanged: (fn: (list: BrowserProfiles) => void) => {
      told.add(fn);
      return () => told.delete(fn);
    },
  } as unknown as FieldBrowserProfilesHost;
  return {
    door,
    tell: (list: BrowserProfiles) => {
      for (const fn of told) fn(list);
    },
  };
}

describe("BP-S4 — this Mac's list as the window holds it", () => {
  it("waits, then holds main's list; each change main tells is the list from then", async () => {
    const main = fakeMain(Promise.resolve({ status: "listed", list: LIST }));
    const list = createWindowProfiles(main.door);
    const moved: string[] = [];
    list.subscribe(() => moved.push(list.state().is));
    expect(list.state()).toEqual({ is: "waiting" });
    await microtasks();
    expect(list.state()).toEqual({ is: "listed", list: LIST });
    main.tell({ ...LIST, lastUsed: HOME });
    expect(list.state()).toMatchObject({ is: "listed", list: { lastUsed: HOME } });
    expect(moved).toEqual(["listed", "listed"]);
    list.dispose();
  });

  it("main's named failed state, a door that fails and an answer that is no list: `unreadable`, never an empty list", async () => {
    for (const answer of [
      Promise.resolve({ status: "unreadable", reason: "unreadable" } as never),
      Promise.reject(new Error("no main")),
      Promise.resolve({ status: "listed", list: { profiles: "no" } } as never),
    ]) {
      const list = createWindowProfiles(fakeMain(answer as never).door);
      await microtasks();
      expect(list.state()).toEqual({ is: "unreadable" });
      list.dispose();
    }
  });

  // BP mend 3 (2026-11-28): it read main's list ONCE — a first read that failed (no user attached yet, the file briefly
  // unreadable) left every named pane saying it can't read the list until a reload. It asks again until a read lists:
  // after 1 s, then twice as long each time, at most a minute; a change main tells meanwhile is the list.
  it("a failed read is asked again, waiting longer each time, until it lists — and stops once main tells a change or it is disposed", async () => {
    const answers: Promise<BrowserProfilesListResult>[] = [
      Promise.reject(new Error("no user attached yet")),
      Promise.resolve({ status: "unreadable", problem: "unreadable" }),
      Promise.resolve({ status: "listed", list: LIST }),
    ];
    let asked = 0;
    const main = fakeMain(Promise.resolve({ status: "listed", list: LIST }));
    const door = {
      ...main.door,
      list: () =>
        answers[Math.min(asked++, answers.length - 1)] as Promise<BrowserProfilesListResult>,
    } as FieldBrowserProfilesHost;
    const waits: number[] = [];
    let due: (() => void) | undefined;
    const list = createWindowProfiles(door, (ms, fn) => {
      waits.push(ms);
      due = fn;
      return () => {
        due = undefined;
      };
    });
    await microtasks();
    expect(list.state()).toEqual({ is: "unreadable" });
    due?.();
    await microtasks();
    expect(list.state()).toEqual({ is: "unreadable" });
    due?.();
    await microtasks();
    expect(list.state()).toEqual({ is: "listed", list: LIST });
    expect([asked, waits]).toEqual([3, [1000, 2000]]);
    expect(relistMs(1)).toBe(1000);
    expect(relistMs(12)).toBe(60_000);
    list.dispose();
    // a change told stops the asking; so does dispose
    const told = fakeMain(Promise.reject(new Error("no")));
    let cancelled = 0;
    const again = createWindowProfiles(told.door, () => () => {
      cancelled += 1;
    });
    await microtasks();
    told.tell(LIST);
    expect(again.state()).toEqual({ is: "listed", list: LIST });
    expect(cancelled).toBe(1);
    again.dispose();
  });

  it("a change main told while the first read was in flight outranks the read's older answer; no door: `absent`", async () => {
    let answer: (r: BrowserProfilesListResult) => void = () => {};
    const main = fakeMain(new Promise((resolve) => (answer = resolve)));
    const list = createWindowProfiles(main.door);
    main.tell({ ...LIST, lastUsed: HOME });
    answer({ status: "listed", list: LIST });
    await microtasks();
    expect(list.state()).toMatchObject({ is: "listed", list: { lastUsed: HOME } });
    expect(createWindowProfiles(undefined).state()).toEqual({ is: "absent" });
  });
});

const opened: Desktop[] = [];
const unpublished: (() => void)[] = [];
afterEach(() => {
  for (const off of unpublished.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

/** A desktop whose makings take this Mac's list as `state` says it, its homes the mounted desk's (as the window holds them). */
function homesWith(state: { now: WindowProfilesState }) {
  const d = desktop("a", undefined, {
    madeStays: (ce) => profileAtMaking(ce, () => state.now, WHERE_MADE),
  });
  opened.push(d);
  unpublished.push(publishHomes(d.start()));
  return d;
}

/** One pane laid on the host's own road (the applier, a link card's drop), with the props that stay its maker hands. */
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

describe("BP-S4 (BP-D18 A) — a new pane starts in the profile used last on this Mac", () => {
  it("a pane ICE made here (the tray's lay, a copy) keeps the one used last in this desktop's store, never on the board", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    iceMakes(d, PANE);
    await microtasks();
    const [key] = keysOf(d, PANE);
    if (key === undefined) throw new Error("no pane");
    expect(d.store.entries.get(key)?.props[BROWSER_PROFILE_PROP]).toBe(WORK);
    expect(cellOf(d, key, "props")[BROWSER_PROFILE_PROP]).toBe("");
    expect(storedProfileOf(d.ce, key)).toBe(WORK);
    expect(paneProfileOf(d.ce, key, listed())).toMatchObject({ is: "listed", ref: WORK });
  });

  it("a pane the host made here takes it too, beside what its maker handed; Default when Default was used last", async () => {
    const d = homesWith({ now: listed({ ...LIST, lastUsed: "desk" }) });
    await microtasks();
    const key = hostMakes(d, { url: "https://example.test/" });
    await microtasks();
    expect(d.store.entries.get(key)?.props).toMatchObject({
      url: "https://example.test/",
      [BROWSER_PROFILE_PROP]: "desk",
    });
  });

  it("never for a run's pane (its pages never use a profile), nor over a profile its maker named, nor while the list can't be read", async () => {
    const state = { now: listed() };
    const d = homesWith(state);
    await microtasks();
    const run = hostMakes(d, { agentRun: "pg-01JA7RUNAAAAAAAAAAAAAAAAAA" });
    const named = hostMakes(d, { [BROWSER_PROFILE_PROP]: HOME });
    state.now = { is: "unreadable" };
    const blind = hostMakes(d);
    await microtasks();
    expect(d.store.entries.get(run)?.props[BROWSER_PROFILE_PROP]).toBeUndefined();
    expect(d.store.entries.get(named)?.props[BROWSER_PROFILE_PROP]).toBe(HOME);
    expect(d.store.entries.get(blind)).toBeUndefined();
    // a pane that names none is in Default
    expect(paneProfileOf(d.ce, blind, listed())).toEqual({ is: "default" });
  });

  it("a pane made before profiles (a legacy claim) is in Default: its claim keeps nothing of a profile", async () => {
    const d = desktop("a");
    opened.push(d);
    iceMakes(d, PANE);
    d.ce.world.sync();
    const [key] = keysOf(d, PANE);
    if (key === undefined) throw new Error("no pane");
    d.homes = d.start();
    await microtasks();
    expect(d.homeOf(key)).toMatchObject({ how: "claimed" });
    expect(d.store.entries.get(key)?.props?.[BROWSER_PROFILE_PROP]).toBeUndefined();
  });

  it("the profile is read where the pane reads it: what this desktop keeps, never a board value", async () => {
    const d = homesWith({ now: listed() });
    await microtasks();
    const key = hostMakes(d, { [BROWSER_PROFILE_PROP]: HOME });
    await microtasks();
    expect(storedProfileOf(d.ce, key)).toBe(HOME);
    expect(cellOf(d, key, "props")[BROWSER_PROFILE_PROP]).toBe("");
    // no such object, and no document: it can't be read (waiting), never Default
    expect(storedProfileOf(d.ce, "no-such-key")).toBeUndefined();
  });
});

describe("BP-S4 — the badge each pane wears, lent under PANE_BADGES", () => {
  const badges = (over: {
    stored?: string;
    list?: WindowProfilesState;
    here?: boolean;
    run?: string;
  }) => {
    const told: (() => void)[] = [];
    const d = homesWith({ now: listed() });
    return {
      d,
      told,
      of: async () => {
        await microtasks();
        const key = hostMakes(
          d,
          over.stored === undefined ? undefined : { [BROWSER_PROFILE_PROP]: over.stored },
        );
        await microtasks();
        const lent = paneBadgesOf({
          engine: d.ce,
          list: () => over.list ?? listed(),
          onList: (fn) => {
            told.push(fn);
            return () => undefined;
          },
          onHomes: (fn) => {
            told.push(fn);
            return () => undefined;
          },
          livesHere: () => over.here ?? true,
          runOf: () => (over.run === undefined ? { is: "none" } : { is: "run", run: over.run }),
        });
        return { badge: lent.badge(key), lent };
      },
    };
  };

  it("a pane in a named profile wears its name and light", async () => {
    expect((await badges({ stored: HOME }).of()).badge).toEqual({ text: "Home", color: "aqua" });
  });

  it("none for Default, a run's pane, one living elsewhere, nor while this Mac's list is unread", async () => {
    for (const [what, over] of [
      ["Default", { stored: "desk" }],
      ["names none", { stored: "" }],
      ["a run's pane", { stored: WORK, run: "01JA7RUNAAAAAAAAAAAAAAAAAA" }],
      ["elsewhere", { stored: WORK, here: false }],
      ["deleted elsewhere", { stored: GONE, here: false }],
      ["unreadable", { stored: WORK, list: { is: "unreadable" } as const }],
      ["waiting", { stored: WORK, list: { is: "waiting" } as const }],
    ] as const)
      expect((await badges(over).of()).badge, what).toBeUndefined();
  });

  // BP mend 3 (2026-11-28; §8 "When its profile is gone"): its notice says "Open it in another from its badge", so a pane
  // whose profile was deleted, or is one this Mac does not list, wears a badge to open: unlit, in words for its state
  it("a pane whose profile is gone wears an UNLIT badge in words for its state — deleted, or not on this Mac", async () => {
    expect((await badges({ stored: GONE }).of()).badge).toEqual({
      text: "Profile deleted",
      color: "",
    });
    expect((await badges({ stored: "p-other000000000000000" }).of()).badge).toEqual({
      text: "Not on this Mac",
      color: "",
    });
    // a stored value that is no profile's id names none this Mac could list
    expect((await badges({ stored: "not a profile" }).of()).badge).toEqual({
      text: "Not on this Mac",
      color: "",
    });
    // and one that names no profile id this Mac lists, with no list on this host (a harness): not on this Mac
    expect((await badges({ stored: WORK, list: { is: "absent" } as const }).of()).badge).toEqual({
      text: "Not on this Mac",
      color: "",
    });
  });

  it("tells the pane when a badge may have moved: the list moved (a rename, a light, a delete) or a kept profile did (a switch)", async () => {
    const b = badges({ stored: WORK });
    const { lent } = await b.of();
    let heard = 0;
    const off = lent.changed?.(() => {
      heard += 1;
    });
    for (const fn of b.told) fn();
    expect(heard).toBe(2);
    off?.();
  });
});
