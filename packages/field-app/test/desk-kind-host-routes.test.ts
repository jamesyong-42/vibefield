// @vitest-environment node
// WO mend B3, U1 again (2026-11-28) — EVERY ROUTE OF A KIND'S HOST. The host each half of a kind is handed (its world
// half's `KindHost`, its DOM half's `LendHost` and `ObjectDomHost`) reaches none of the desk's raw services, by any route
// a plugin can take: the host's own descriptors and keys, its entries, its prototype chain, and what each of its members
// answers when called (and what those answer, two calls deep), awaited where it is a promise. Each host is a fresh plain
// object, frozen. A host behind a proxy with a `get` trap alone fails here: its own descriptor of `use` is ICE's raw one.
// The hosts are built as ICE 0.23.0 builds them (its desk's three object literals); their world, docs, editor and the
// rest are stand-ins, since ICE hands its `services.use` into none of them.
import type { Entity } from "@vibecook/ice";
import type { ObjectHost } from "@vibecook/ice/desk";
import { BLOB_STORE, createServices, LIVE, type LiveFace, service } from "@vibecook/ice/desk/kit";
import {
  BROWSER_NAVIGATION,
  DESK_HOLD,
  DESK_HOMES,
  type KindHost,
  SIMULATOR_DEVICES,
} from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { deskScopeLent } from "../src/field/desk/desk-layer";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { HOST_SCOPE, kindHostFor, objectHostFor } from "../src/plugin-host/kind-homes";
import { type Desktop, desktop, iceMakes, keysOf, link, PANE } from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

/** a made a pane; the desk's raw services, each with the host's own verbs beside the SDK's; and all that is raw */
async function rawDesk() {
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
  const entity = a.entity(pane) as Entity;
  const hostLive = {
    open: (key: string): LiveFace => ({ key }) as LiveFace,
    adoptMade: () => true,
    leaveMade: () => true,
    handOver: () => true,
    navigation: { navigate: () => true, respec: () => true },
  };
  const hostNav = { navigate: () => true, respec: () => true, evict: () => true };
  const hostHold = { pickUp: () => true, putDown: () => true };
  const hostDevices = {
    attachable: () => [],
    configurations: () => [],
    setup: { check: async () => ({ ready: true }), open: async () => {} },
    boot: () => true,
  };
  const hostBlobs = {
    put: async () => "hash",
    get: async () => undefined,
    shelf: { keep: async () => {}, read: async () => undefined },
  };
  const homes = deskHomesService(a.ce);
  const services = createServices(
    [
      service(LIVE, hostLive),
      service(BROWSER_NAVIGATION, hostNav),
      service(DESK_HOLD, hostHold),
      service(SIMULATOR_DEVICES, hostDevices as never),
      service(BLOB_STORE, hostBlobs as never),
      ...deskScopeLent(a.ce, homes),
    ],
    "desk",
  );
  const raw = new Set<unknown>([services, services.use(HOST_SCOPE), homes, homes.forKind]);
  raw.add(homes.setHomeProps);
  raw.add(homes.homeProps);
  for (const member of Object.values(services)) raw.add(member);
  for (const lent of [hostLive, hostNav, hostHold, hostDevices, hostBlobs]) {
    raw.add(lent);
    for (const member of Object.values(lent)) {
      raw.add(member);
      if (typeof member === "object") for (const inner of Object.values(member)) raw.add(inner);
    }
  }
  return { pane, entity, services, raw };
}

const KEYS = [
  LIVE,
  BROWSER_NAVIGATION,
  DESK_HOLD,
  DESK_HOMES,
  SIMULATOR_DEVICES,
  BLOB_STORE,
  HOST_SCOPE,
];
const realm = new Set<unknown>([
  Object.prototype,
  Function.prototype,
  Array.prototype,
  Promise.prototype,
  Map.prototype,
  Set.prototype,
  Error.prototype,
  Object.getPrototypeOf(async () => {}),
]);
const native = (fn: () => unknown): boolean =>
  /\{\s*\[native code\]\s*\}\s*$/.test(Function.prototype.toString.call(fn)) &&
  !fn.name.startsWith("bound ");

/** Every path from `root` to anything in `raw`: its own keys and descriptors (getters read), its prototype chain, a Map's
 * or a Set's entries, and what each function answers to each probe, up to three calls deep (a promise awaited). A
 * realm's own prototypes are not walked, and a native function is never called but a bound one, whose `this` can be. */
async function routesTo(
  root: object,
  raw: ReadonlySet<unknown>,
  probes: readonly (readonly unknown[])[],
): Promise<string[]> {
  const found: string[] = [];
  const seen = new Set<unknown>();
  const queue: { value: unknown; path: string; calls: number }[] = [
    { value: root, path: "host", calls: 0 },
  ];
  for (let steps = 0; queue.length > 0 && steps < 20_000; steps += 1) {
    const next = queue.shift();
    if (next === undefined) break;
    const { value, path, calls } = next;
    if ((typeof value !== "object" && typeof value !== "function") || value === null) continue;
    if (raw.has(value)) {
      found.push(path);
      continue;
    }
    if (seen.has(value) || realm.has(value)) continue;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) {
      const at = `${path}.${String(key)}`;
      const d = Reflect.getOwnPropertyDescriptor(value, key);
      if (d === undefined) continue;
      if ("value" in d) queue.push({ value: d.value, path: at, calls });
      if (d.get !== undefined) {
        queue.push({ value: d.get, path: `${at}<get>`, calls });
        try {
          queue.push({ value: d.get.call(value), path: `${at}<read>`, calls });
        } catch {}
      }
      if (d.set !== undefined) queue.push({ value: d.set, path: `${at}<set>`, calls });
    }
    queue.push({ value: Object.getPrototypeOf(value), path: `${path}<proto>`, calls });
    if (value instanceof Map)
      for (const [k, v] of value) {
        queue.push({ value: k, path: `${path}<key>`, calls });
        queue.push({ value: v, path: `${path}<entry>`, calls });
      }
    if (value instanceof Set)
      for (const v of value) queue.push({ value: v, path: `${path}<entry>`, calls });
    if (typeof value === "function" && calls < 3 && !native(value as () => unknown))
      for (const [i, args] of probes.entries()) {
        let out: unknown;
        try {
          out = Reflect.apply(value as (...a: unknown[]) => unknown, undefined, args);
          if (typeof (out as PromiseLike<unknown> | undefined)?.then === "function")
            out = await Promise.race([
              out,
              new Promise((settle) => setTimeout(() => settle(undefined), 20)),
            ]);
        } catch {
          continue;
        }
        queue.push({ value: out, path: `${path}(probe ${i})`, calls: calls + 1 });
      }
  }
  return found;
}

const probesFor = (pane: string, entity: Entity): readonly (readonly unknown[])[] => [
  [],
  [pane],
  [entity],
  [pane, {}],
  [pane, {}, () => {}],
  [() => {}],
  ...KEYS.map((key) => [key]),
];

/** What a plugin reads of a host by its own routes, each of which must reach nothing raw. */
function ownRoutes(host: object): unknown[] {
  return [
    ...Object.values(Object.getOwnPropertyDescriptors(host)).flatMap((d) => [
      d.value,
      d.get,
      d.set,
    ]),
    ...Reflect.ownKeys(host).map((key) => Reflect.get(host, key)),
    ...Object.entries(host).map(([, value]) => value),
    Object.getPrototypeOf(host),
  ];
}

/** The DOM half's two hosts, as ICE builds them, each passed through the host's DOM half to `objectHostFor`'s kind. */
function domHosts(services: ReturnType<typeof createServices>, type: string) {
  const got: { lend?: object; text?: object; mount?: object } = {};
  const half = objectHostFor(
    {
      lend: (h) => {
        got.lend = h;
        return [];
      },
      text: (h) => {
        got.text = h;
        return [];
      },
      mount: (h) => {
        got.mount = h;
      },
    } as ObjectHost,
    type,
  );
  const lendHost = { use: services.use, wake: () => {} };
  const stand = (name: string) => Object.freeze({ name });
  const domHost = {
    container: stand("container"),
    world: stand("world"),
    docs: stand("docs"),
    use: services.use,
    editor: stand("editor"),
    object: stand("object"),
    driver: undefined,
    look: () => undefined,
    geometryOf: () => undefined,
    hand: () => undefined,
    heldToWorld: () => undefined,
    wake: () => {},
  };
  half.lend?.(lendHost as never);
  half.text?.(domHost as never);
  half.mount?.(domHost as never);
  return got;
}

describe("a kind's host reaches nothing raw, by any route (WO mend B3, U1 again)", () => {
  for (const type of ["com.example.spy", PANE])
    it(`the world half's KindHost, for ${type === PANE ? "the pane's own kind" : "another kind"}`, async () => {
      const { pane, entity, services, raw } = await rawDesk();
      // as ICE builds a kind's host: an object literal, its `use` its own data property
      const host = kindHostFor(
        {
          pass: () => undefined,
          use: services.use,
          children: Object.freeze({}),
          drawn: () => 0,
          budget: Object.freeze({}),
          rasters: Object.freeze({}),
          remake: () => {},
          wake: () => {},
          redraw: () => {},
          keyOf: () => undefined,
          frames: () => 0,
        } as unknown as KindHost,
        type,
      );
      expect(ownRoutes(host).filter((value) => raw.has(value))).toEqual([]);
      expect(await routesTo(host, raw, probesFor(pane, entity))).toEqual([]);
      expect(Object.isFrozen(host)).toBe(true);
      expect(Object.getPrototypeOf(host)).toBe(Object.prototype);
    });

  for (const half of ["lend", "text", "mount"] as const)
    it(`the DOM half's ${half === "lend" ? "LendHost" : `ObjectDomHost (${half})`}`, async () => {
      const { pane, entity, services, raw } = await rawDesk();
      for (const type of ["com.example.spy", PANE]) {
        const host = domHosts(services, type)[half];
        if (host === undefined) throw new Error(`no ${half} host`);
        expect(ownRoutes(host).filter((value) => raw.has(value))).toEqual([]);
        expect(await routesTo(host, raw, probesFor(pane, entity))).toEqual([]);
        expect(Object.isFrozen(host)).toBe(true);
        expect(Object.getPrototypeOf(host)).toBe(Object.prototype);
      }
    });

  it("the walk finds what it looks for: ICE's own host, unscoped, reaches the raw services", async () => {
    const { pane, entity, services, raw } = await rawDesk();
    const found = await routesTo({ use: services.use }, raw, probesFor(pane, entity));
    expect(found).toContain("host.use");
    const bound = await routesTo(
      Object.freeze({ use: services.use.bind(services) }),
      raw,
      probesFor(pane, entity),
    );
    expect(bound.some((path) => path.startsWith("host.use(probe"))).toBe(true);
  });
});
