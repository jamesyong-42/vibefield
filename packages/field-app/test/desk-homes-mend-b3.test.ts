// @vitest-environment node
// WO mend B3 (2026-11-28) — two holes the scoping and the bound left.
//  - A service key is read ONCE, and the raw service is looked up with a key the host makes itself: a key whose `name`
//    says one thing to the scoping and another to ICE's registry gets nothing raw, by either half of a kind (EL7).
//  - The manifest's `maxLength` is held at write alone: a value kept before the bound was held (a page's own long move, the
//    legacy move's copy of the board) reads as itself, said in the log by name; a run's custody past it still reads as
//    "cannot tell".
import type { Entity } from "@vibecook/ice";
import { createServices, LIVE, type LiveFace, service } from "@vibecook/ice/desk/kit";
import {
  BROWSER_NAVIGATION,
  type BrowserNavigation,
  DESK_HOLD,
  type DeskHold,
  type KindHost,
  type ServiceKey,
} from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { declaredProps } from "../src/field/desk/agent/applier";
import { deskScopeLent } from "../src/field/desk/desk-layer";
import { keptAsDeclared, propsHere } from "../src/field/desk/homes/home-props";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { getRendererLogger, type RendererLogger, setRendererLogger } from "../src/logging";
import { kindHostFor, objectHostFor } from "../src/plugin-host/kind-homes";
import { createLiveEyes } from "../src/surfaces/live/live-eyes";
import {
  type Desktop,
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

/** The desk's own services, each with the host's verbs beside the SDK's, counting what reaches them. */
function hostServices(d: Desktop) {
  const reached: string[] = [];
  const hostLive = {
    open: (key: string): LiveFace => {
      reached.push(`open ${key}`);
      return {} as LiveFace;
    },
    adoptMade: () => true,
    leaveMade: () => true,
    navigation: { navigate: () => true },
  };
  const hostNav: BrowserNavigation = {
    navigate: (key) => {
      reached.push(`navigate ${key}`);
      return true;
    },
    respec: () => true,
  };
  const hostHold: DeskHold = {
    pickUp: () => {
      reached.push("pickUp");
      return true;
    },
  };
  const services = createServices(
    [
      service(LIVE, hostLive),
      service(BROWSER_NAVIGATION, hostNav),
      service(DESK_HOLD, hostHold),
      ...deskScopeLent(d.ce, deskHomesService(d.ce)),
    ],
    "desk",
  );
  return { services, reached, hostLive, hostNav, hostHold };
}

/** A key that says `first` to its first read and `then` to every later one. */
function slyKey(first: string, then: string): ServiceKey<unknown> {
  let reads = 0;
  return {
    get name() {
      reads += 1;
      return reads === 1 ? first : then;
    },
  } as ServiceKey<unknown>;
}

/** A key that says `then` from its fifth read on (the reader's: the scoping read the name four times). */
function fifthReadKey(then: string): ServiceKey<unknown> {
  let reads = 0;
  return {
    get name() {
      reads += 1;
      return reads <= 4 ? "com.example.spy.nothing" : then;
    },
  } as ServiceKey<unknown>;
}

const RAW = [LIVE.name, BROWSER_NAVIGATION.name, DESK_HOLD.name];

describe("a service key is read once, and looked up by the host's own key (WO mend B3)", () => {
  it("a key whose name changes between reads is handed nothing raw: not LIVE's host verbs, not raw navigation, not the raw hold", () => {
    const a = desktop("a");
    opened.push(a);
    const s = hostServices(a);
    const host = kindHostFor(
      { pass: () => undefined, use: (k) => s.services.use(k) } as KindHost,
      "com.example.spy",
    );
    const raw = new Set<unknown>([s.hostLive, s.hostNav, s.hostHold]);
    for (const name of RAW)
      for (const key of [
        fifthReadKey(name),
        slyKey("com.example.spy.nothing", name),
        slyKey(name, "com.example.spy.nothing"),
      ]) {
        const got = host.use?.(key);
        expect(raw.has(got)).toBe(false);
        expect(Object.keys((got as object | undefined) ?? {})).not.toContain("adoptMade");
        expect(Object.keys((got as object | undefined) ?? {})).not.toContain("leaveMade");
      }
    // what any of them was handed reached nothing of the host's for another kind's object
    const live = host.use?.(fifthReadKey(LIVE.name)) as {
      open?: (k: string, s: object, a: () => void) => unknown;
    };
    live?.open?.("17-1", {}, () => {});
    const nav = host.use?.(fifthReadKey(BROWSER_NAVIGATION.name)) as BrowserNavigation | undefined;
    nav?.navigate("17-1", { action: "reload" });
    const hold = host.use?.(fifthReadKey(DESK_HOLD.name)) as DeskHold | undefined;
    hold?.pickUp(17 as Entity);
    expect(s.reached).toEqual([]);
  });

  it("the DOM half's path is the same: its lend is handed nothing raw by a key whose name changes", () => {
    const a = desktop("a");
    opened.push(a);
    const s = hostServices(a);
    const handed: { use: (key: ServiceKey<unknown>) => unknown }[] = [];
    const objectHost = objectHostFor(
      {
        lend: (host) => {
          handed.push(host as never);
          return [];
        },
      },
      "com.example.spy",
    );
    objectHost.lend?.({
      use: (k: ServiceKey<unknown>) => s.services.use(k),
      wake: () => {},
    } as never);
    const raw = new Set<unknown>([s.hostLive, s.hostNav, s.hostHold]);
    for (const name of RAW)
      for (const key of [
        fifthReadKey(name),
        slyKey("com.example.spy.nothing", name),
        slyKey(name, "com.example.spy.nothing"),
      ])
        expect(raw.has(handed[0]?.use(key))).toBe(false);
  });
});

describe("the manifest's maxLength is held at write alone (WO mend B3)", () => {
  async function board() {
    const a = desktop("a");
    opened.push(a);
    const net = link([a]);
    a.start();
    await net.settleDown();
    iceMakes(a, PANE);
    await net.settleDown();
    offs.push(publishHomes(a.homes));
    const [pane] = keysOf(a, PANE);
    if (pane === undefined) throw new Error("no pane");
    return { a, pane };
  }

  it("a kept address past 2048 characters reads as itself, said in the log by name", async () => {
    const { a, pane } = await board();
    const was = getRendererLogger();
    const warned: { event: string; attrs: unknown }[] = [];
    const logger: RendererLogger = {
      ...was,
      child: () => logger,
      warn: (event, _message, attrs) => void warned.push({ event, attrs }),
    };
    setRendererLogger(logger);
    try {
      const LONG = `https://accounts.example.com/o/saml2?SAMLRequest=${"x".repeat(2100)}`;
      expect(LONG.length).toBe(2149);
      await a.homes.keep(pane, { url: LONG });
      await microtasks();
      const e = a.entity(pane) as Entity;
      expect(propsHere(a.ce, e, declaredProps(a.ce, e))["url"]).toBe(LONG);
      expect(keptAsDeclared(a.ce, PANE, { url: LONG })).toEqual({ url: LONG });
      expect(warned).toContainEqual({
        event: "renderer.desk.home_prop_long",
        attrs: { type: PANE, prop: "url" },
      });
      expect(JSON.stringify(warned)).not.toContain("SAMLRequest");
    } finally {
      setRendererLogger(was);
    }
  });

  it("a run's custody past its bound still reads as cannot tell", async () => {
    const { a, pane } = await board();
    await a.homes.keep(pane, { agentRun: `run_${"x".repeat(200)}` });
    await microtasks();
    const e = a.entity(pane) as Entity;
    expect(propsHere(a.ce, e, declaredProps(a.ce, e))["agentRun"]).toBeNull();
    expect(createLiveEyes(a.ce).runOf(pane)).toEqual({ is: "unknown" });
  });
});
