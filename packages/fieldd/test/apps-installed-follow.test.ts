// IN-3 (2026-12-04) — an installed copy follows the thing it stands for: fieldd tells its local shell, for a thing THIS
// desktop installed, that its title moved (`shell.apps.retitled`) or that it was REMOVED (`shell.apps.gone`). Gone is
// strict: only this desktop's own removal of its own app says it. Unit rows over the follower with the installed set,
// the rows and the shell stood in for; the daemon's wiring is apps-installed-follow.e2e.test.ts's.
import { createHash } from "node:crypto";
import {
  type AppInstallTarget,
  type AppTarget,
  appInstallKey,
  appTargetKey,
  type ShellAppsGoneParams,
  type ShellAppsRetitledParams,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { installedDigest } from "../src/apps-installed";
import { InstalledAppsFollow } from "../src/apps-installed-follow";

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

const SELF = "dev-self";
const app = (n: number): AppInstallTarget => ({
  kind: "app",
  artifactId: `01J${String(n).padStart(23, "0")}`,
});
/** a page: never installed (AP-7b); only a development build from before AP-7b could have keyed one in the set */
const page = (n: number): AppTarget => ({ kind: "page", appId: n.toString(16).padStart(64, "c") });

interface World {
  /** key → the desktops it is installed on */
  installed: Map<string, Set<string>>;
  rows: { target: AppInstallTarget; title: string }[];
  told: Array<
    ["shell.apps.retitled", ShellAppsRetitledParams] | ["shell.apps.gone", ShellAppsGoneParams]
  >;
  tellable: boolean;
  failing: boolean;
  installedListeners: Set<() => void>;
}

function world(): World {
  return {
    installed: new Map(),
    rows: [],
    told: [],
    tellable: true,
    failing: false,
    installedListeners: new Set(),
  };
}

function install(w: World, target: AppTarget, device = SELF): void {
  const key = appTargetKey(target);
  const devices = w.installed.get(key) ?? new Set<string>();
  devices.add(device);
  w.installed.set(key, devices);
}

function follower(w: World): InstalledAppsFollow {
  const follow = new InstalledAppsFollow({
    installed: {
      digestsOn: (device) =>
        new Set(
          [...w.installed]
            .filter(([, devices]) => devices.has(device))
            .map(([key]) => createHash("sha256").update(key, "utf8").digest("hex")),
        ),
      on: (listener) => {
        w.installedListeners.add(listener);
        return () => w.installedListeners.delete(listener);
      },
    },
    device: () => SELF,
    rows: () => w.rows,
    tell: async (method, params) => {
      if (w.failing) throw new Error("the shell went away");
      w.told.push([method, params] as World["told"][number]);
      return { heard: true };
    },
    tellable: () => w.tellable,
  });
  cleanup.push(() => follow.dispose());
  return follow;
}

const gones = (w: World) => w.told.filter(([method]) => method === "shell.apps.gone");
const retitles = (w: World) => w.told.filter(([method]) => method === "shell.apps.retitled");

describe("an installed copy follows its thing — gone is strict", () => {
  it("this desktop's own removal of an app it installed tells the shell it is gone, once", async () => {
    const w = world();
    install(w, app(1));
    w.rows = [{ target: app(1), title: "Trip Planner" }];
    const follow = follower(w);
    await follow.settle();
    follow.removed(app(1));
    await follow.settle();
    follow.removed(app(1));
    await follow.settle();
    expect(gones(w)).toEqual([["shell.apps.gone", { target: app(1) }]]);
  });

  it("a removal of a thing this desktop did not install tells nothing", async () => {
    const w = world();
    install(w, app(2), "dev-other");
    const follow = follower(w);
    follow.removed(app(2));
    follow.removed(app(3));
    await follow.settle();
    expect(gones(w)).toEqual([]);
  });

  it("an installed thing whose row vanishes (its desktop asleep, a list not loaded, a row unread) is never gone", async () => {
    const w = world();
    install(w, app(4));
    install(w, app(5));
    w.rows = [
      { target: app(4), title: "Dashboard" },
      { target: app(5), title: "Checkout review" },
    ];
    const follow = follower(w);
    await follow.settle();
    w.rows = [];
    follow.reconsider();
    await follow.settle();
    expect(gones(w)).toEqual([]);
  });

  it("a fresh follower (fieldd just started) with installed keys and no rows tells nothing at all", async () => {
    const w = world();
    install(w, app(6));
    install(w, app(7));
    const follow = follower(w);
    follow.reconsider();
    follow.shellRegistered();
    await follow.settle();
    expect(w.told).toEqual([]);
  });

  it("a removal told while no shell can hear waits for one, and is not lost to a failed call", async () => {
    const w = world();
    install(w, app(8));
    w.tellable = false;
    const follow = follower(w);
    follow.removed(app(8));
    await follow.settle();
    expect(gones(w)).toEqual([]);
    w.tellable = true;
    w.failing = true;
    follow.shellRegistered();
    await follow.settle();
    expect(gones(w)).toEqual([]);
    w.failing = false;
    follow.shellRegistered();
    await follow.settle();
    expect(gones(w)).toEqual([["shell.apps.gone", { target: app(8) }]]);
  });
});

describe("an installed copy follows its thing — its title", () => {
  it("tells each installed app's title once a shell is there, then again only when it moves", async () => {
    const w = world();
    install(w, app(1));
    w.rows = [
      { target: app(1), title: "Trip Planner" },
      { target: app(9), title: "Not installed here" },
    ];
    const follow = follower(w);
    await follow.settle();
    expect(retitles(w)).toEqual([
      ["shell.apps.retitled", { target: app(1), title: "Trip Planner" }],
    ]);
    follow.reconsider();
    await follow.settle();
    expect(retitles(w), "the same title moves nothing").toHaveLength(1);
    w.rows = [{ target: app(1), title: "Trip Planner 2" }];
    follow.reconsider();
    await follow.settle();
    expect(retitles(w).at(-1)).toEqual([
      "shell.apps.retitled",
      { target: app(1), title: "Trip Planner 2" },
    ]);
    expect(retitles(w)).toHaveLength(2);
  });

  // AP-7b (2026-12-04): a page is never installed as an app, so nothing is told about one, even where a development
  // build from before AP-7b keyed one in the set and a row names it
  it("tells nothing about a page, ever", async () => {
    const w = world();
    install(w, page(2));
    w.rows = [{ target: page(2), title: "Checkout review" } as unknown as World["rows"][number]];
    const follow = follower(w);
    await follow.settle();
    follow.removed(page(2) as unknown as AppInstallTarget);
    follow.shellRegistered();
    await follow.settle();
    expect(w.told).toEqual([]);
  });

  it("a new shell (main restarted) hears every installed title again; a removed thing is never retitled", async () => {
    const w = world();
    install(w, app(1));
    install(w, app(2));
    w.rows = [
      { target: app(1), title: "One" },
      { target: app(2), title: "Two" },
    ];
    const follow = follower(w);
    await follow.settle();
    follow.removed(app(2));
    await follow.settle();
    follow.shellRegistered();
    await follow.settle();
    expect(retitles(w).map(([, params]) => params.title)).toEqual(["One", "Two", "One"]);
    expect(gones(w)).toHaveLength(1);
  });

  it("an installed key it cannot match to any row is left alone", async () => {
    const w = world();
    install(w, app(3));
    w.rows = [{ target: app(4), title: "Someone else's" }];
    const follow = follower(w);
    await follow.settle();
    expect(w.told).toEqual([]);
  });

  it("an install heard later is told its title then", async () => {
    const w = world();
    w.rows = [{ target: app(5), title: "Later" }];
    const follow = follower(w);
    await follow.settle();
    expect(w.told).toEqual([]);
    install(w, app(5));
    for (const listener of w.installedListeners) listener();
    await follow.settle();
    expect(retitles(w)).toEqual([["shell.apps.retitled", { target: app(5), title: "Later" }]]);
  });
});

describe("the follower's digest is the installed set's", () => {
  it("keys a thing as `apps.installed` does", () => {
    for (const target of [app(1), app(2)]) {
      expect(createHash("sha256").update(appInstallKey(target), "utf8").digest("hex")).toBe(
        installedDigest(target),
      );
    }
  });
});
