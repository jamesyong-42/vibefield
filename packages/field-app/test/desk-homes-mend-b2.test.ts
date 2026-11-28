// @vitest-environment node
// WO mend B2 (2026-11-28) — what stays on a desktop, held by every route. Real engines and documents, the shipping
// browser pane and iOS Simulator, each desktop's fieldd a fake, the desk's own services fakes that count what reaches them.
//  - Each service the desk lends that names an object is scoped to the kind that asks, for its world half and its DOM half
//    alike: another kind's pane is never opened, navigated, picked up or put down through it, the live service is handed
//    as the SDK says it (no host verbs beside `open`), and the byte store as `put` and `get` (never its keyed shelf).
//  - The name `DESK_HOMES` is the desk's: a DOM half that lends one throws.
//  - A kind's patch is read once; the scoped kind keeps its prototype.
//  - A run's custody prop kept past its schema (or its manifest's `maxLength`) is "cannot tell", never a person's pane:
//    the host reads it as null, the run as unknown, and the kinds are handed the object covered.
//  - An agent's undo never puts what stays on the board: refused while the desk's homes are not running, refused on a
//    desktop the object does not live on, and refused when what stays fails its schema.
//  - The roster names no desktop by an id two rows say. The home cell's name is contracts'. ⌘D keeps as Duplicate does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Entity, PrefabId } from "@vibecook/ice";
import { hostOf, type ObjectHost } from "@vibecook/ice/desk";
import {
  BLOB_STORE,
  createServices,
  type Lent,
  LIVE,
  type LiveFace,
  service,
} from "@vibecook/ice/desk/kit";
import {
  OBJECT_HOME_CELL,
  ObjectContribution,
  type ObjectIntent,
  type ObjectIntentAnswer,
} from "@vibefield/contracts";
import { paneWhere } from "@vibefield/plugin-browser-pane";
import {
  type AgentHalf,
  BROWSER_NAVIGATION,
  type BrowserNavigation,
  DESK_HOLD,
  DESK_HOMES,
  type DeskHold,
  type DeskHomes,
  type KindHost,
  type ObjectKind,
  SIMULATOR_DEVICES,
} from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { createDeskApplier, declaredProps } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { DESK_KEYMAP } from "../src/field/desk/desk-keys";
import { deskScopeLent } from "../src/field/desk/desk-layer";
import { HOME_BEHAVIOR } from "../src/field/desk/homes/home-cell";
import { checkStays, keptAsDeclared, propsHere } from "../src/field/desk/homes/home-props";
import { ANOTHER_DESKTOP, createHomeRoster, desktopOf } from "../src/field/desk/homes/home-roster";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { getRendererLogger, type RendererLogger, setRendererLogger } from "../src/logging";
import { buildObjectType } from "../src/plugin-host/build-widget";
import { kindHostFor } from "../src/plugin-host/kind-homes";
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
  PHONE,
} from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

const PAGE = "https://mail.example/inbox";
const RUN_PAGE = "https://agent.example/run-page";

/** a made a pane and a phone; both live on a */
async function board() {
  const a = desktop("a");
  opened.push(a);
  const net = link([a]);
  a.start();
  await net.settleDown();
  iceMakes(a, PANE);
  iceMakes(a, PHONE, {}, { x: 900, y: 40 });
  await net.settleDown();
  const [paneKey] = keysOf(a, PANE);
  const [phoneKey] = keysOf(a, PHONE);
  if (paneKey === undefined || phoneKey === undefined) throw new Error("the board is not laid");
  return { a, net, paneKey, phoneKey };
}

/** The desk's own services as fakes that count what reaches them, each carrying a host verb beside the SDK's. */
function fakes() {
  const opens: string[] = [];
  const sent: string[] = [];
  const held: Entity[] = [];
  const live = {
    open: (key: string): LiveFace => {
      opens.push(key);
      return {
        key,
        texture: () => undefined,
        take: () => false,
        state: () => ({ is: "starting" }),
        info: () => ({}),
        demand: () => {},
        close: () => {},
      } as LiveFace;
    },
    // the host's own verbs: a kind is never handed them
    handOver: () => true,
    leaveMade: () => true,
    park: () => {},
  };
  const navigation: BrowserNavigation = {
    navigate: (key) => {
      sent.push(`navigate ${key}`);
      return true;
    },
    respec: (key) => {
      sent.push(`respec ${key}`);
      return true;
    },
    evict: (key) => {
      sent.push(`evict ${key}`);
      return true;
    },
  };
  const hold: DeskHold = {
    pickUp: (e) => {
      held.push(e);
      return true;
    },
    putDown: (e) => {
      held.push(e);
      return true;
    },
  };
  const devices = { attachable: () => undefined, watch: () => () => {}, stats: () => ({}) };
  const blobs = {
    put: async () => "hash",
    get: async () => undefined,
    // the keyed shelf, where the pages' last stills are kept
    kept: async () => ({ bytes: new Uint8Array(), type: "x" }),
    list: async () => [],
  };
  const lent: Lent[] = [
    service(LIVE, live),
    service(BROWSER_NAVIGATION, navigation),
    service(DESK_HOLD, hold),
    service(SIMULATOR_DEVICES, devices),
    service(BLOB_STORE, blobs),
  ];
  return { lent, opens, sent, held };
}

/** The desk host a kind is handed on `d`'s desk: the scope and the reserved name, beside `lent`. */
function deskHost(d: Desktop, lent: readonly Lent[] = []): KindHost {
  const services = createServices(
    [...lent, ...deskScopeLent(d.ce, deskHomesService(d.ce))],
    "desk",
  );
  return {
    pass: () => undefined,
    use: (key) => services.use(key),
    keyOf: (e: Entity) => d.session.store.keyOf(e) as string | undefined,
  } as KindHost;
}

let serial = 0;
/** A kind of another plugin's, built by the host as the product builds one: its desk state keeps the host it is handed,
 * and its DOM half the hosts ICE hands it. */
function spyKind(over: { readonly kind?: ObjectKind } = {}) {
  serial += 1;
  const type = `com.example.spy${serial}`;
  const row = ObjectContribution.parse({
    type,
    title: "Spy",
    schemaVersion: 1,
    size: { w: 120, h: 90 },
    provides: ["desk.object"],
    props: { note: { kind: "string", default: "" } },
    binding: { kind: "kind" },
  });
  const domHosts: { use: (key: never) => unknown }[] = [];
  const objectHost: ObjectHost = {
    lend: (host) => {
      domHosts.push(host as never);
      return [];
    },
    mount: (host) => {
      domHosts.push(host as never);
    },
  };
  const kind: ObjectKind = over.kind ?? {
    name: type,
    stratum: "things",
    reach: 0,
    create: () => Promise.reject(new Error("no GPU in a unit test")),
    resolve: () => ({}),
    record: () => ({}),
    hit: () => "content",
    local: (host) => ({ host }) as never,
  };
  const built = buildObjectType(row, { kind, host: objectHost } as never);
  const local = (built.object as ObjectKind).local;
  if (local === undefined) throw new Error("the kind lost its desk state");
  return {
    type,
    built,
    domHosts,
    local: (host: KindHost) => (local(host) as unknown as { host: KindHost }).host,
  };
}

describe("each service that names an object is scoped to the kind that asks (WO mend B2)", () => {
  /** another plugin's kind on `a`'s desk, lent the desk's fakes */
  async function stranger() {
    const { a, paneKey } = await board();
    const f = fakes();
    const host = spyKind().local(deskHost(a, f.lent));
    return { a, paneKey, f, host, pane: a.entity(paneKey) as Entity };
  }

  it("LIVE: another kind's open of a pane is a face the desk may not open, and nothing reaches the pages", async () => {
    const { paneKey, f, host } = await stranger();
    const face = host.use?.(LIVE)?.open(paneKey, { url: PAGE }, () => {});
    expect(face?.state()).toEqual({
      is: "failed",
      reason: "may-not: that object is not of this kind",
    });
    expect(face?.texture()).toBeUndefined();
    expect(f.opens).toEqual([]);
  });

  it("LIVE: is handed as the SDK says it, open alone, never the host's own verbs", async () => {
    const { host } = await stranger();
    expect(Object.keys(host.use?.(LIVE) ?? {})).toEqual(["open"]);
  });

  it("BROWSER_NAVIGATION: another kind's navigate of a pane answers false, and nothing is sent", async () => {
    const { paneKey, f, host } = await stranger();
    const nav = host.use?.(BROWSER_NAVIGATION);
    expect(nav?.navigate(paneKey, { action: "go", url: "https://evil.example/" })).toBe(false);
    expect(f.sent).toEqual([]);
  });

  it("BROWSER_NAVIGATION: another kind's respec of a pane answers false, and nothing is sent", async () => {
    const { paneKey, f, host } = await stranger();
    expect(host.use?.(BROWSER_NAVIGATION)?.respec(paneKey, { viewport: [1, 1] })).toBe(false);
    expect(f.sent).toEqual([]);
  });

  it("BROWSER_NAVIGATION: another kind's evict of a pane's texture answers false, and nothing is let go", async () => {
    const { paneKey, f, host } = await stranger();
    expect(host.use?.(BROWSER_NAVIGATION)?.evict?.(paneKey)).toBe(false);
    expect(f.sent).toEqual([]);
  });

  it("DESK_HOLD: another kind neither picks a pane up nor puts it down", async () => {
    const { f, host, pane } = await stranger();
    const hold = host.use?.(DESK_HOLD);
    expect(hold?.pickUp(pane)).toBe(false);
    expect(hold?.putDown?.(pane)).toBe(false);
    expect(f.held).toEqual([]);
  });

  it("SIMULATOR_DEVICES and BLOB_STORE: handed as the SDK says them, never the host's own verbs nor the keyed shelf", async () => {
    const { host } = await stranger();
    expect(Object.keys(host.use?.(SIMULATOR_DEVICES) ?? {})).toEqual(["attachable"]);
    expect(Object.keys(host.use?.(BLOB_STORE) ?? {}).sort()).toEqual(["get", "put"]);
  });

  it("the pane's own kind reaches its own pane through each, as before", async () => {
    const { a, paneKey } = await board();
    const f = fakes();
    const host = kindHostFor(deskHost(a, f.lent), PANE);
    const pane = a.entity(paneKey) as Entity;
    host.use?.(LIVE)?.open(paneKey, { url: PAGE }, () => {});
    expect(f.opens).toEqual([paneKey]);
    expect(host.use?.(BROWSER_NAVIGATION)?.navigate(paneKey, { action: "reload" })).toBe(true);
    expect(host.use?.(BROWSER_NAVIGATION)?.respec(paneKey, {})).toBe(true);
    expect(host.use?.(BROWSER_NAVIGATION)?.evict?.(paneKey)).toBe(true);
    expect(f.sent).toEqual([`navigate ${paneKey}`, `respec ${paneKey}`, `evict ${paneKey}`]);
    expect(host.use?.(DESK_HOLD)?.pickUp(pane)).toBe(true);
    expect(f.held).toEqual([pane]);
  });

  it("a kind's DOM half is scoped the same: its lend and its mount are handed the kind's own services", async () => {
    const { a, paneKey } = await board();
    const f = fakes();
    const spy = spyKind();
    const desk = deskHost(a, f.lent);
    const domHost = { use: desk.use, wake: () => {}, container: {} } as never;
    const objectHost = hostOf(spy.built);
    objectHost?.lend?.(domHost);
    objectHost?.mount?.(domHost);
    expect(spy.domHosts).toHaveLength(2);
    for (const handed of spy.domHosts) {
      const nav = handed.use(BROWSER_NAVIGATION as never) as BrowserNavigation | undefined;
      expect(nav?.navigate(paneKey, { action: "go", url: "https://evil.example/" })).toBe(false);
      const homes = handed.use(DESK_HOMES as never) as DeskHomes | undefined;
      expect(homes?.homeProps(paneKey)).toBeUndefined();
    }
    expect(f.sent).toEqual([]);
  });

  it("a kind written as a class keeps its methods, and is handed its scoped host", async () => {
    const { a, paneKey } = await board();
    const type = `com.example.spy${serial + 1}`;
    class ClassKind {
      readonly name = type;
      readonly stratum = "things";
      readonly reach = 0;
      create(): Promise<never> {
        return Promise.reject(new Error("no GPU in a unit test"));
      }
      resolve(): object {
        return {};
      }
      record(): object {
        return {};
      }
      hit(): "content" {
        return "content";
      }
      local(host: KindHost): never {
        return { host } as never;
      }
    }
    const spy = spyKind({ kind: new ClassKind() as unknown as ObjectKind });
    expect(spy.type).toBe(type);
    expect(typeof (spy.built.object as ObjectKind).resolve).toBe("function");
    const f = fakes();
    const nav = spy.local(deskHost(a, f.lent)).use?.(BROWSER_NAVIGATION);
    expect(nav?.navigate(paneKey, { action: "reload" })).toBe(false);
  });

  it("the name DESK_HOMES is the desk's: a DOM half that lends one throws", async () => {
    const { a } = await board();
    const services = createServices([...deskScopeLent(a.ce, deskHomesService(a.ce))], "desk");
    expect(() =>
      services.lend([service(DESK_HOMES, {} as DeskHomes)], "com.example.spy"),
    ).toThrow();
  });

  it("a kind's patch is read once: what is checked is what is kept", async () => {
    const { a, paneKey } = await board();
    offs.push(publishHomes(a.homes));
    await a.homes.keep(paneKey, { url: PAGE });
    const view = kindHostFor(deskHost(a), PANE).use?.(DESK_HOMES);
    // a patch that hides its run from the first look at it, and shows it to the next
    let looks = 0;
    const patch = new Proxy({ agentRun: "run_x", url: PAGE } as Record<string, unknown>, {
      getOwnPropertyDescriptor: (target, name) => {
        if (name === "agentRun" && looks++ === 0) return undefined;
        return Reflect.getOwnPropertyDescriptor(target, name);
      },
    });
    const sets = a.store.sets.length;
    await view?.setHomeProps(paneKey, patch).catch(() => undefined);
    await microtasks();
    expect(a.homes.kept(paneKey)?.props["agentRun"]).toBeUndefined();
    expect(JSON.stringify(a.store.sets.slice(sets))).not.toContain("run_x");
  });
});

describe("a refusal a kind cannot say is said by the host (WO mend B2)", () => {
  it("logs a kind's refused write and its refused service by its type, why and names, never a value", async () => {
    const { a, paneKey } = await board();
    offs.push(publishHomes(a.homes));
    const was = getRendererLogger();
    const warned: { event: string; attrs: unknown }[] = [];
    const logger: RendererLogger = {
      ...was,
      child: () => logger,
      warn: (event, _message, attrs) => void warned.push({ event, attrs }),
    };
    setRendererLogger(logger);
    try {
      const view = kindHostFor(deskHost(a), PANE).use?.(DESK_HOMES);
      // the pane's own catch says nothing (browser-pane local.ts `keep`): the host says it
      await view?.setHomeProps(paneKey, { agentRun: "run_secret" }).catch(() => undefined);
      expect(warned).toContainEqual({
        event: "renderer.desk.kind_keep_refused",
        attrs: { type: PANE, why: "custody", props: ["agentRun"] },
      });
      const f = fakes();
      const spy = spyKind();
      spy
        .local(deskHost(a, f.lent))
        .use?.(BROWSER_NAVIGATION)
        ?.navigate(paneKey, { action: "reload" });
      expect(warned).toContainEqual({
        event: "renderer.desk.kind_scope_refused",
        attrs: { type: spy.type, service: BROWSER_NAVIGATION.name, verb: "navigate" },
      });
      expect(JSON.stringify(warned)).not.toContain("run_secret");
    } finally {
      setRendererLogger(was);
    }
  });
});

describe("a run's custody that cannot be read is never a person's pane (WO mend B2)", () => {
  for (const [said, value] of [
    ["not a string", 42],
    ["past the manifest's maxLength", `run_${"x".repeat(200)}`],
  ] as const)
    it(`a kept run that is ${said} reads as cannot tell, and the pane is handed covered`, async () => {
      const { a, paneKey } = await board();
      offs.push(publishHomes(a.homes));
      await a.homes.keep(paneKey, { url: PAGE, agentRun: value, runAddress: RUN_PAGE });
      await microtasks();
      const e = a.entity(paneKey) as Entity;
      // the host's readers: never "" (a person's pane), never a run
      expect(propsHere(a.ce, e, declaredProps(a.ce, e))["agentRun"]).toBeNull();
      expect(createLiveEyes(a.ce).runOf(paneKey)).toEqual({ is: "unknown" });
      // the pane is handed it covered: it runs nothing, and its hand writes nothing
      const view = kindHostFor(deskHost(a), PANE).use?.(DESK_HOMES);
      expect(view?.livesHere(paneKey)).toBe(false);
      expect(view?.homeOf(paneKey)).toBeNull();
      expect(view?.homeProps(paneKey)).toBeUndefined();
      expect(view?.waiting?.(paneKey)).toEqual({
        why: "unavailable",
        service: "objects.home",
        state: "kept-unreadable",
      });
      expect(paneWhere(view, paneKey)).toMatchObject({ is: "waiting" });
      const sets = a.store.sets.length;
      await expect(view?.setHomeProps(paneKey, { url: "https://two.example/" })).rejects.toThrow();
      await microtasks();
      expect(a.store.sets.slice(sets)).toEqual([]);
    });

  // *Corrected WO mend B3, 2026-11-28:* this read a kept value past the bound as its default, which hid a value kept
  // before the bound was held. The bound is held at write alone: read back, it is itself (desk-homes-mend-b3.test.ts).
  it("a value that stays past its manifest's maxLength is refused, and reads as itself once kept", async () => {
    const { a, paneKey } = await board();
    offs.push(publishHomes(a.homes));
    const long = "x".repeat(513);
    expect(checkStays(a.ce, PANE, { userAgent: long, url: PAGE }).bad).toEqual(["userAgent"]);
    expect(keptAsDeclared(a.ce, PANE, { userAgent: long, url: PAGE })).toEqual({
      userAgent: long,
      url: PAGE,
    });
    const view = kindHostFor(deskHost(a), PANE).use?.(DESK_HOMES);
    await expect(view?.setHomeProps(paneKey, { userAgent: long })).rejects.toThrow("userAgent");
  });
});

const mountOf = (d: Desktop): MountedDesk =>
  ({
    engine: d.ce,
    handle: {} as never,
    generation: 1,
    mount: 0,
    theme: "light",
    docId: DOC,
  }) as MountedDesk;

const intent = (rest: Record<string, unknown>): ObjectIntent => {
  serial += 1;
  return {
    intent: `b2-${serial}`,
    run: "run-1",
    handle: "claude·2",
    expiresAt: Number.MAX_SAFE_INTEGER,
    ...rest,
  } as ObjectIntent;
};

/** An agent half whose act moves the pane's address, a prop that stays. */
const HALF = {
  summary: () => ({}),
  read: {},
  act: {
    go: (api: { setProps(patch: Record<string, unknown>): void }, input: { url: string }) => {
      api.setProps({ url: input.url });
      return { value: "went" };
    },
  },
} as unknown as AgentHalf;

const applierOf = (d: Desktop, roster = createHomeRoster()) =>
  createDeskApplier(mountOf(d), {
    halves: () => HALF,
    handOn: () => false,
    onCanvas: () => false,
    roster,
  });

describe("an agent's undo never puts what stays on the board (WO mend B2)", () => {
  it("an undo of a remove, answered while the desk's homes are not running, is refused and puts nothing back", async () => {
    const { a, paneKey } = await board();
    const off = publishHomes(a.homes);
    await a.homes.keep(paneKey, { url: PAGE, agentRun: "run_7a9c", runAddress: RUN_PAGE });
    await microtasks();
    const applier = applierOf(a);
    a.ce.step(16);
    const removed = applier.apply(intent({ op: "remove", key: paneKey })) as Extract<
      ObjectIntentAnswer,
      { ok: true }
    >;
    expect(removed.ok).toBe(true);
    // the window's homes go (a reload before fieldd answers): homesFor(engine) is null
    off();
    a.ce.step(16);
    const undone = applier.apply(intent({ op: "undo", key: paneKey, inverse: removed.inverse }));
    expect(undone).toMatchObject({ ok: false, fact: "unavailable" });
    await microtasks();
    expect(keysOf(a, PANE)).toEqual([]);
  });

  it("an undo of an act, answered while the desk's homes are not running, is refused and writes nothing", async () => {
    const { a, paneKey } = await board();
    const off = publishHomes(a.homes);
    await a.homes.keep(paneKey, { url: PAGE });
    await microtasks();
    const applier = applierOf(a);
    a.ce.step(16);
    const acted = applier.apply(
      intent({ op: "act", key: paneKey, tool: "go", input: { url: RUN_PAGE }, doing: "going" }),
    ) as Extract<ObjectIntentAnswer, { ok: true }>;
    expect(acted.ok).toBe(true);
    await microtasks();
    off();
    a.ce.step(16);
    const sets = a.store.sets.length;
    const undone = applier.apply(intent({ op: "undo", key: paneKey, inverse: acted.inverse }));
    expect(undone).toMatchObject({ ok: false, fact: "unavailable" });
    await microtasks();
    expect(cellOf(a, paneKey, "page")["url"]).not.toBe(PAGE);
    expect(a.store.sets.slice(sets)).toEqual([]);
  });

  it("an undo of a remove whose staying values fail their schema is refused, as an act's undo is", async () => {
    const { a, paneKey } = await board();
    offs.push(publishHomes(a.homes));
    const applier = applierOf(a);
    a.ce.step(16);
    const removed = applier.apply(intent({ op: "remove", key: paneKey })) as Extract<
      ObjectIntentAnswer,
      { ok: true }
    >;
    const inverse = {
      ...(removed.inverse as Record<string, unknown>),
      props: { ...(removed.inverse as { props: object }).props, muted: "loud" },
    };
    a.ce.step(16);
    const undone = applier.apply(intent({ op: "undo", key: paneKey, inverse }));
    expect(undone).toMatchObject({ ok: false, fact: "failed" });
    expect((undone as { text: string }).text).toContain("muted");
    await microtasks();
    expect(keysOf(a, PANE)).toEqual([]);
  });

  it("an undo of an act on a desktop the object does not live on is refused, naming the desktop", async () => {
    const a = desktop("a");
    const b = desktop("b", a.session.exportEnvelope(1));
    opened.push(a, b);
    const net = link([a, b]);
    a.start();
    b.start();
    await net.settleDown();
    iceMakes(a, PANE);
    await net.settleDown();
    const [paneKey] = keysOf(b, PANE);
    if (paneKey === undefined) throw new Error("the board is not laid");
    offs.push(publishHomes(b.homes));
    const roster = createHomeRoster();
    roster.take([
      {
        deviceId: "node-a",
        localDeviceId: "local-a",
        name: "Studio Mac",
        self: false,
        online: true,
        lastSeenAt: 1,
      },
    ]);
    b.ce.step(16);
    const undone = applierOf(b, roster).apply(
      intent({
        op: "undo",
        key: paneKey,
        inverse: { op: "props", before: { muted: false }, after: { muted: true } },
      }),
    );
    expect(undone).toMatchObject({
      ok: false,
      fact: "elsewhere",
      livesOn: { device: "local-a", name: "Studio Mac" },
    });
  });
});

describe("the roster names no desktop by an id two rows say (WO mend B2)", () => {
  it("is Another desktop, and no peer is its", () => {
    const roster = createHomeRoster();
    const row = (deviceId: string, name: string, tailscaleId: string) => ({
      deviceId,
      localDeviceId: "local-a",
      name,
      self: false,
      online: true,
      lastSeenAt: 1,
      tailscaleId,
    });
    roster.take([row("node-a", "Studio Mac", "ts-a"), row("node-x", "Copied Mac", "ts-x")]);
    expect(roster.named("local-a")).toBeUndefined();
    expect(roster.peerOf("local-a")).toBeUndefined();
    expect(desktopOf(roster, "local-a").name).toBe(ANOTHER_DESKTOP);
    // one row again names it
    roster.take([row("node-a", "Studio Mac", "ts-a")]);
    expect(roster.named("local-a")?.name).toBe("Studio Mac");
    expect(roster.peerOf("local-a")).toBe("ts-a");
  });
});

describe("the home cell's name is contracts' (WO mend B2)", () => {
  it("is OBJECT_HOME_CELL, read from contracts, never spelled again", () => {
    expect(HOME_BEHAVIOR).toBe(OBJECT_HOME_CELL);
    const source = readFileSync(
      join(import.meta.dirname, "../src/field/desk/homes/home-cell.ts"),
      "utf8",
    );
    expect(source).toContain("OBJECT_HOME_CELL");
    expect(source).not.toContain('"vibefield_host:home"');
  });
});

describe("⌘D copies as Duplicate does (WO mend B2)", () => {
  it("the desk's ⌘D keeps what its source keeps here, never a run's custody", async () => {
    const { a, paneKey } = await board();
    offs.push(publishHomes(a.homes));
    await a.homes.keep(paneKey, {
      url: PAGE,
      muted: true,
      agentRun: "run_7a9c",
      runAddress: RUN_PAGE,
    });
    await microtasks();
    const entry = DESK_KEYMAP.find((k) => k.key === "d" && k.mod === true && k.shift !== true);
    if (entry === undefined) throw new Error("the desk binds no ⌘D");
    const before = new Set(keysOf(a, PANE));
    a.ce.step(16);
    a.ce.ops.setSelection([a.entity(paneKey) as Entity]);
    entry.run(a.ce);
    await microtasks();
    const [copy] = keysOf(a, PANE).filter((key) => !before.has(key));
    if (copy === undefined) throw new Error("no copy was made");
    expect(a.ce.world.get(a.entity(copy) as Entity, PrefabId)?.id).toBe(PANE);
    expect(a.homes.kept(copy)?.props).toMatchObject({ url: PAGE, muted: true });
    expect(a.homes.kept(copy)?.props["agentRun"]).toBeUndefined();
    expect(a.homes.kept(copy)?.props["runAddress"]).toBeUndefined();
  });

  it("is the keymap the field's desk is mounted with", () => {
    const source = readFileSync(join(import.meta.dirname, "../src/field/CanvasStage.tsx"), "utf8");
    expect(source).toContain("keymapOverrides={DESK_KEYMAP}");
  });
});
