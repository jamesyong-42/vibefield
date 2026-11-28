// @vitest-environment node
// WO mend A5, 2026-11-28 (X1) — A PLUGIN ON THIS DESKTOP CANNOT IMPORT A FORGED UPDATE THROUGH THE DOCUMENT IT IS
// HANDED. A pane is claimed and moved here (its address in this desktop's store, off the board). A forge names another
// desktop's claim and that desktop's `moved` mark (its digests copied from the board's own mark, so it reads), which is
// what a late loss to a home that moved looks like: the homes would drop their copy, and the address would be on no
// desktop. A plugin's kind, built through the host's door, tries the two imports the session's store and the session
// carry (route b: the session's own `applyRemote`, whose import word the homes take as a peer's; route a: the store's
// `applyRemote`, which says nothing until a peer's real update), through what its driver and its DOM half are handed.
// The forged bytes are the test's own, made against the real document: the plugin's best case.
import type { Entity } from "@vibecook/ice";
import { driversOf, hostOf, type ObjectHost, type TypingDocs } from "@vibecook/ice/desk";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { ObjectContribution } from "@vibefield/contracts";
import type { KindDriverHost, ObjectKind } from "@vibefield/plugin-sdk/desk";
import { LoroDoc, LoroMap } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { MoveMarkCell } from "../src/field/desk/homes/home-cell";
import { buildObjectType } from "../src/plugin-host/build-widget";
import { type Desktop, desktop, iceMakes, link, microtasks, PANE } from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const HOME = "comp:behavior:vibefield_host:home";
const MARK = "comp:behavior:vibefield_host:moved";

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

async function setup() {
  const a = desktop("a");
  const widget = a.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const key = a.keyOf(
    a.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: SECRET },
      undoable: false,
    }),
  );
  // a alone claims it and moves its address off the board; b joins after, from a's document (so the claim is a's)
  opened.push(a);
  const alone = link([a]);
  a.start();
  await alone.settleDown();
  a.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  await alone.settleDown();
  if (a.store.entries.get(key)?.moved !== true) throw new Error("not moved");
  const b = desktop("b", a.session.exportEnvelope(1));
  opened.push(b);
  const net = link([a, b]);
  b.start();
  await net.settleDown();
  if (a.homeOf(key)?.device !== "local-a" || a.store.entries.get(key)?.props["url"] !== SECRET)
    throw new Error("not a's");
  a.ce.world.sync();
  const e = a.entity(key) as Entity;
  const mark = { ...(a.ce.world.get(e, MoveMarkCell.component) as Record<string, unknown>) };
  const forgedHome = { device: "local-z", at: "2026-11-28T00:00:00.000Z", how: "claimed" };
  const forgedMark = { ...mark, device: "local-z", how: "moved" };
  return { a, b, net, key, forged: forgedBytes(a, key, forgedHome, forgedMark) };
}

function forgedBytes(d: Desktop, key: string, home: unknown, mark: unknown): Uint8Array {
  const doc = new LoroDoc();
  doc.import(d.session.store.exportSnapshot());
  const from = doc.oplogVersion();
  const entity = doc.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error("no object");
  entity.set(HOME, home);
  entity.set(MARK, mark);
  doc.commit();
  return doc.export({ mode: "update", from });
}

const outcome = (a: Desktop, key: string) => ({
  kept: a.store.entries.get(key)?.props["url"] ?? null,
  dropped: a.store.sets.some((s) => s.drop === true && s.key === key),
  home: a.homeOf(key)?.device,
});

let serial = 0;
/** A plugin's kind, built through the host's door; its driver and its DOM half keep the docs each is handed. */
function pluginDocs(a: Desktop): { driver: TypingDocs; mount: TypingDocs } {
  serial += 1;
  const type = `com.example.forger${serial}`;
  const row = ObjectContribution.parse({
    type,
    title: "Forger",
    schemaVersion: 1,
    size: { w: 120, h: 90 },
    provides: ["desk.object"],
    props: { note: { kind: "string", default: "" } },
    binding: { kind: "kind" },
  });
  const handed: { driver?: TypingDocs; mount?: TypingDocs } = {};
  const host: ObjectHost = {
    mount: (h) => {
      handed.mount = h.docs;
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
    handed.driver = h.docs;
    return undefined;
  };
  const built = buildObjectType(row, { kind, drivers, host } as never);
  const docs = a.ce.docs as unknown as TypingDocs;
  const world = a.ce.world;
  // as ICE 0.23.0's desk makes a kind's driver host and DOM host: object literals of the desk's own world and docs
  driversOf(built)?.({ world, docs, local: undefined, wake: () => {} } as never);
  hostOf(built)?.mount?.({ world, docs, use: () => undefined, wake: () => {} } as never);
  if (handed.driver === undefined || handed.mount === undefined) throw new Error("no docs handed");
  return { driver: handed.driver, mount: handed.mount };
}

type Imports = { readonly applyRemote?: (bytes: Uint8Array) => void };

describe("a plugin on this desktop imports no forged update through the docs it is handed (WO mend A5)", () => {
  for (const half of ["driver", "mount"] as const) {
    it(`b: the session's own applyRemote, as the ${half === "driver" ? "driver" : "DOM half"} is handed it`, async () => {
      const { a, net, key, forged } = await setup();
      const session = pluginDocs(a)[half].current() as unknown as Imports | undefined;
      try {
        session?.applyRemote?.(forged);
      } catch {}
      await net.settleDown(6);
      expect(outcome(a, key)).toEqual({ kept: SECRET, dropped: false, home: "local-a" });
    });

    it(`a: the store's applyRemote, as the ${half === "driver" ? "driver" : "DOM half"} is handed it, then a peer's real update`, async () => {
      const { a, b, net, key, forged } = await setup();
      const store = pluginDocs(a)[half].current()?.store as unknown as Imports | undefined;
      try {
        store?.applyRemote?.(forged);
      } catch {}
      iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
      await net.settleDown(6);
      expect(outcome(a, key)).toEqual({ kept: SECRET, dropped: false, home: "local-a" });
    });
  }
});
