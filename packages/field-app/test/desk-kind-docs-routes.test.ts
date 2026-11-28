// @vitest-environment node
// WO mend A5, 2026-11-28 (X1) — THE DOCUMENT A KIND IS HANDED REACHES NOTHING RAW. ICE hands each kind's driver
// (`KindDriverHost.docs`) and its DOM half (`ObjectDomHost.docs`, at `text` and `mount`) the desk's `TypingDocs`; what
// the kind is handed is a projection (kind-docs.ts) that reaches none of the session, its import (`applyRemote`), its
// store (with its own import, its whole snapshot, its outbound wire, its meta and history doors) or the Loro document,
// by any route a plugin can take: the docs' own descriptors and keys, their prototype chain, what each member answers
// to each probe (two calls deep, a promise awaited), and what a member hands a function it is given (a transaction's
// mutator). The kind is built through the host's own door (`buildObjectType`) and its halves are made as ICE 0.23.0
// makes them (its desk's object literals), on a real desktop's docs. The world each half is handed is a stand-in here:
// it holds strata's durable binding, a route this projection does not close (petition WO-mendA-2).
import type { Entity } from "@vibecook/ice";
import { driversOf, hostOf, type ObjectHost, type TypingDocs } from "@vibecook/ice/desk";
import { ObjectContribution } from "@vibefield/contracts";
import type { KindDriverHost, ObjectKind } from "@vibefield/plugin-sdk/desk";
import { LoroDoc } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { buildObjectType } from "../src/plugin-host/build-widget";
import { type Desktop, desktop, iceMakes, keysOf, link, PANE } from "./desk-homes-fixture";
import { catcher, routesTo } from "./host-routes-walk";

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

/** a desktop with a pane, and everything raw its document holds */
async function rawDocs() {
  const a = desktop("a");
  opened.push(a);
  const net = link([a]);
  a.start();
  await net.settleDown();
  iceMakes(a, PANE);
  await net.settleDown();
  const [pane] = keysOf(a, PANE);
  if (pane === undefined) throw new Error("no pane");
  const docs = a.ce.docs as unknown as TypingDocs;
  const session = docs.current();
  if (session !== (a.session as unknown))
    throw new Error("the desk's docs do not hand this session");
  const store = a.session.store;
  const raw = new Set<unknown>([
    docs,
    a.session,
    store,
    a.session.liveWriter,
    LoroDoc.prototype,
    Object.getPrototypeOf(store),
  ]);
  if (Object.getPrototypeOf(a.session) !== Object.prototype)
    raw.add(Object.getPrototypeOf(a.session));
  for (const holder of [docs, a.session, a.session.liveWriter] as object[])
    for (const key of Reflect.ownKeys(holder)) {
      const d = Reflect.getOwnPropertyDescriptor(holder, key);
      if (typeof d?.value === "function") raw.add(d.value);
    }
  for (const key of Reflect.ownKeys(Object.getPrototypeOf(store))) {
    const member = Reflect.getOwnPropertyDescriptor(Object.getPrototypeOf(store), key)?.value;
    if (typeof member === "function" && key !== "constructor") raw.add(member);
  }
  return { a, pane, entity: a.entity(pane) as Entity, docs, raw };
}

let serial = 0;
/** A plugin's kind built through the host's door, with a driver and a DOM half that keep what they are handed. */
function spyKind() {
  serial += 1;
  const type = `com.example.docspy${serial}`;
  const row = ObjectContribution.parse({
    type,
    title: "Spy",
    schemaVersion: 1,
    size: { w: 120, h: 90 },
    provides: ["desk.object"],
    props: { note: { kind: "string", default: "" } },
    binding: { kind: "kind" },
  });
  const handed: { driver?: KindDriverHost; text?: object; mount?: object } = {};
  const host: ObjectHost = {
    text: (h) => {
      handed.text = h;
      return [];
    },
    mount: (h) => {
      handed.mount = h;
    },
  };
  const kind: ObjectKind = {
    name: type,
    stratum: "things",
    reach: 0,
    create: () => Promise.reject(new Error("no GPU in a unit test")),
    resolve: () => ({}),
    record: () => ({}),
    hit: () => "content",
  };
  const drivers = (h: KindDriverHost) => {
    handed.driver = h;
    return undefined;
  };
  const built = buildObjectType(row, { kind, drivers, host } as never);
  return { type, built, handed };
}

/** The halves of `built`, made as ICE 0.23.0's desk makes them (its object literals), on `docs`; the world stood in. */
function makeHalves(built: ReturnType<typeof spyKind>, docs: TypingDocs) {
  const stand = (name: string) => Object.freeze({ name });
  const world = stand("world");
  driversOf(built.built)?.({
    world,
    docs,
    local: undefined,
    look: () => undefined,
    isKind: () => false,
    kind: () => undefined,
    provides: () => undefined,
    geometryOf: () => undefined,
    heldToWorld: () => undefined,
    hand: () => undefined,
    refused: () => {},
    wake: () => {},
  } as never);
  const domHost = () => ({
    container: stand("container"),
    world,
    docs,
    use: () => undefined,
    editor: stand("editor"),
    object: built.built,
    driver: undefined,
    look: () => undefined,
    geometryOf: () => undefined,
    hand: () => undefined,
    heldToWorld: () => undefined,
    wake: () => {},
  });
  hostOf(built.built)?.text?.(domHost() as never);
  hostOf(built.built)?.mount?.(domHost() as never);
  const docsOf = (h: object | undefined): object => {
    const d = (h as { docs?: object } | undefined)?.docs;
    if (d === undefined) throw new Error("a half was handed no docs");
    return d;
  };
  return {
    driver: docsOf(built.handed.driver),
    text: docsOf(built.handed.text),
    mount: docsOf(built.handed.mount),
  };
}

const probesFor = (pane: string, entity: Entity): readonly (readonly unknown[])[] => [
  [],
  [pane],
  [entity],
  [catcher()],
  [catcher(), { undoable: false }],
  [entity, pane],
  [new Uint8Array([0])],
];

describe("the document a kind is handed reaches nothing raw, by any route (WO mend A5)", () => {
  for (const half of ["driver", "text", "mount"] as const)
    it(`the ${half === "driver" ? "driver's KindDriverHost" : `DOM half's ObjectDomHost (${half})`} docs`, async () => {
      const { pane, entity, docs, raw } = await rawDocs();
      const handed = makeHalves(spyKind(), docs)[half];
      expect(raw.has(handed)).toBe(false);
      expect(await routesTo(handed, raw, probesFor(pane, entity))).toEqual([]);
      expect(Object.isFrozen(handed)).toBe(true);
      const session = (handed as TypingDocs).current();
      if (session === undefined) throw new Error("no session");
      expect(Object.isFrozen(session)).toBe(true);
      expect(Object.isFrozen(session.store)).toBe(true);
      expect("applyRemote" in session).toBe(false);
      expect("applyRemote" in session.store).toBe(false);
      expect("exportSnapshot" in session.store).toBe(false);
    });

  it("the walk finds what it looks for: the desk's own docs, asked, hand the session", async () => {
    const { pane, entity, docs, raw } = await rawDocs();
    // the desk's `current` as a kind holds it (its own function, called), so the walk must call it to find the session
    const found = await routesTo(
      Object.freeze({ docs: Object.freeze({ current: () => docs.current() }) }),
      raw,
      probesFor(pane, entity),
    );
    expect(found).toContain("host.docs.current(probe 0)");
  });

  it("what a kind is handed still writes the board: a transaction lands, and the store is one across asks", async () => {
    const { a, pane, docs } = await rawDocs();
    const handed = makeHalves(spyKind(), docs).driver as TypingDocs;
    const store = handed.current()?.store;
    expect(handed.current()?.store).toBe(store);
    expect(store?.keyOf(a.entity(pane) as Entity)).toBe(pane);
    expect(store?.resolve(pane as never)).toBe(a.entity(pane));
    const before = a.sent.length;
    store?.transaction(
      (tx) => {
        tx.spawn();
      },
      { undoable: false },
    );
    expect(a.sent.length).toBe(before + 1);
  });
});
