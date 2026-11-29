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
import { type Entity, guardedTransaction, setWidgetProps } from "@vibecook/ice";
import { driversOf, hostOf, type ObjectHost, type TypingDocs } from "@vibecook/ice/desk";
import { ObjectContribution } from "@vibefield/contracts";
import type { KindDriverHost, ObjectKind } from "@vibefield/plugin-sdk/desk";
import { LoroDoc } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { HomeCell } from "../src/field/desk/homes/home-cell";
import { createFieldEngine } from "../src/field-engine";
import { buildObjectType } from "../src/plugin-host/build-widget";
import { kindDocsFor, NOT_WRITABLE } from "../src/plugin-host/kind-docs";
import { type Desktop, desktop, iceMakes, keysOf, link, PANE } from "./desk-homes-fixture";
import { bothKinds } from "./desk-kinds-bundled";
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

// WO mend A7, 2026-11-29 (N1) — ON A READ-ONLY BOARD, NO WRITE DOOR A KIND IS HANDED WRITES. strata takes a commit on a
// board ICE opened read-only (read-only is ICE's word alone), and nothing saves such a board, so a kind's commit stood
// until a remount exported it as the board's. Each door the projected docs hand out refuses there, as ICE's own `ops`
// and `ctx.commit` do: a row per door, and the class walk again with the session read-only, which commits nothing.
describe("on a read-only board, no write door a kind is handed writes (WO mend A7, N1)", () => {
  /** a's board with its pane, opened again read-only (a pack this build lacks), and the docs its kinds are handed */
  async function readOnly() {
    const { a, pane } = await rawDocs();
    const bytes = a.session.exportEnvelope(1);
    const ce = createFieldEngine(bothKinds());
    const res = ce.docs.open(bytes, { onGate: () => "readOnly" } as never);
    if (!res.ok) throw new Error("the board would not open");
    ce.step(1);
    ce.world.sync();
    const session = res.session;
    expect(session.readOnly).toBe(true);
    const sent: Uint8Array[] = [];
    const off = session.store.subscribeOutbound((bytes) => sent.push(bytes));
    const entity = session.store.resolve(pane as never) as Entity;
    const home = () => session.store.getComponent(entity, HomeCell.component);
    const was = home();
    const done = () => {
      off();
      ce.dispose();
    };
    return { ce, session, pane, entity, sent, home, was, done };
  }
  const forged = { device: "local-z", at: "2026-11-29T00:00:00.000Z", how: "claimed" };

  it("store.transaction refuses before anything is written", async () => {
    const r = await readOnly();
    const docs = kindDocsFor(r.ce.docs as unknown as TypingDocs);
    expect(() =>
      docs.current()?.store.transaction((tx) => {
        tx.edit(r.entity).set(HomeCell.component as never, forged as never);
      }),
    ).toThrow(NOT_WRITABLE);
    expect(r.sent).toEqual([]);
    expect(r.home()).toEqual(r.was);
    r.done();
  });

  it("guardedTransaction and setWidgetProps over the store a kind is handed refuse as it does", async () => {
    const r = await readOnly();
    const store = kindDocsFor(r.ce.docs as unknown as TypingDocs).current()?.store;
    if (store === undefined) throw new Error("no store");
    expect(() =>
      guardedTransaction(store, r.ce.world, (tx) => {
        tx.edit(r.entity).set(HomeCell.component as never, forged as never);
      }),
    ).toThrow(NOT_WRITABLE);
    expect(() =>
      setWidgetProps(store, r.ce.world, r.entity, { url: "https://evil.example/" }),
    ).toThrow(NOT_WRITABLE);
    expect(r.sent).toEqual([]);
    expect(r.home()).toEqual(r.was);
    r.done();
  });

  it("liveWriter.set refuses", async () => {
    const r = await readOnly();
    const live = kindDocsFor(r.ce.docs as unknown as TypingDocs).current()?.liveWriter;
    expect(() => live?.set(r.entity, HomeCell.component as never, forged as never)).toThrow(
      NOT_WRITABLE,
    );
    r.ce.world.sync();
    expect(r.sent).toEqual([]);
    expect(r.home()).toEqual(r.was);
    r.done();
  });

  it("undo and redo answer false", async () => {
    const r = await readOnly();
    const docs = kindDocsFor(r.ce.docs as unknown as TypingDocs);
    expect(docs.undo?.()).toBe(false);
    expect(docs.redo?.()).toBe(false);
    expect(r.sent).toEqual([]);
    r.done();
  });

  it("extendCommits: a kind's word in a gesture's commit is never asked on a read-only board", async () => {
    const r = await readOnly();
    // the desk's door, with a hand on what it is given (ICE asks it inside a gesture's commit)
    const given: ((intent: never, tx: never) => void)[] = [];
    const docs = r.ce.docs as unknown as TypingDocs;
    const spied = Object.freeze({
      current: () => docs.current(),
      extendCommits: (extend: (intent: never, tx: never) => void) => {
        given.push(extend);
        return () => {};
      },
    }) as unknown as TypingDocs;
    let asked = 0;
    kindDocsFor(spied).extendCommits?.(() => {
      asked += 1;
    });
    expect(given).toHaveLength(1);
    given[0]?.({} as never, {} as never);
    expect(asked).toBe(0);
    r.done();
  });

  it("the class walk with the session read-only commits nothing, by any route", async () => {
    const r = await readOnly();
    const handed = makeHalves(spyKind(), r.ce.docs as unknown as TypingDocs);
    for (const docs of [handed.driver, handed.text, handed.mount])
      await routesTo(docs, new Set(), probesFor(r.pane, r.entity));
    r.ce.world.sync();
    expect(r.sent).toEqual([]);
    expect(r.home()).toEqual(r.was);
    r.done();
  });
});

// WO mend A7, 2026-11-29 — EACH DOCS ANSWERS FOR ITSELF. The store's projection was kept per store, with the first docs'
// question in it: a second docs over the same session (a desk remounted over a session that stays open) would have asked
// the first, gone, and refused every kind's write on a writable board. It is kept per docs now.
describe("a desk made again over the same session (WO mend A7)", () => {
  /** a docs over `real`'s session that the row can close, as a desk's that has gone */
  const over = (real: TypingDocs) => {
    let open = true;
    const docs = Object.freeze({
      current: () => (open ? real.current() : undefined),
    }) as unknown as TypingDocs;
    return { docs, close: () => (open = false) };
  };

  it("on a writable board the second desk's kinds still write when the first desk is gone", async () => {
    const { a, docs } = await rawDocs();
    const first = over(docs);
    const second = over(docs);
    const before = a.sent.length;
    kindDocsFor(first.docs)
      .current()
      ?.store.transaction((tx) => void tx.spawn(), { undoable: false });
    first.close();
    kindDocsFor(second.docs)
      .current()
      ?.store.transaction((tx) => void tx.spawn(), { undoable: false });
    expect(a.sent.length).toBe(before + 2);
    // and each docs hands one object for the store across asks
    const store = kindDocsFor(second.docs).current()?.store;
    expect(kindDocsFor(second.docs).current()?.store).toBe(store);
  });

  it("on a read-only board the second desk's kinds still refuse", async () => {
    const { a } = await rawDocs();
    const ce = createFieldEngine(bothKinds());
    const res = ce.docs.open(a.session.exportEnvelope(1), { onGate: () => "readOnly" } as never);
    if (!res.ok) throw new Error("the board would not open");
    ce.step(1);
    const real = ce.docs as unknown as TypingDocs;
    const first = over(real);
    const second = over(real);
    expect(() =>
      kindDocsFor(first.docs)
        .current()
        ?.store.transaction(() => {}),
    ).toThrow(NOT_WRITABLE);
    first.close();
    expect(() =>
      kindDocsFor(second.docs)
        .current()
        ?.store.transaction(() => {}),
    ).toThrow(NOT_WRITABLE);
    ce.dispose();
  });
});
