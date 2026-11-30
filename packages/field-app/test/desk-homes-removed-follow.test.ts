// @vitest-environment node
// WO mend C6 (2026-11-30) — THE HAND WRITES NOTHING OF A REMOVED PANE, on a real engine and document with the shipping
// pane, its real desk state and its real hand, this desktop's fieldd a fake of its doors (desk-homes-fixture.ts).
// A pane's page that goes somewhere by itself is written by the hand's `follow` (its address kept on this desktop). A
// removed pane is still drawn through the fade of its delete, holding its face (WO mend C4), so its page can still move
// under it. The store refuses an edit of an entity it no longer holds BY A THROW ("op references an entity not in this
// store"), and a throw in a kind's `follow` is a strike against the kind: three, and every pane on the desk is drawn
// missing. The pane answered "write your board" for an entity with no key; it answers as a pane that is away. And on
// a desk that lends the pane no homes (the plugin playground, an older host) the hand writes the board itself: it asks
// the document first whether it still holds the entity.
import { type Entity, guardedTransaction } from "@vibecook/ice";
import * as pane from "@vibefield/plugin-browser-pane";
import {
  DEFAULT_GRID,
  DESK_HOMES,
  type KindDriverHost,
  type KindHost,
  kindPalette,
  LIVE,
  lampOf,
  type ObjectContext,
} from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import { declaredProps } from "../src/field/desk/agent/applier";
import { createHomeRoster } from "../src/field/desk/homes/home-roster";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { makeHere } from "../src/field/desk/homes/host-make";
import { type Desktop, desktop, microtasks, PANE } from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

const PAGE = "https://example.com/reading";
const MOVED = "https://example.com/moved-by-itself";

const kind = pane.browserPaneKind();
const look = kind.theme?.(kindPalette(productPalette.light), "light");

/** One desktop, a pane made at PAGE, its real desk state and hand, and a face whose page says where it stands.
 * `lent: false`: a desk that runs no homes and lends the pane none: its board's props are its own, as before WO-5. */
async function paneInUse(lent = true) {
  const a = desktop("a");
  opened.push(a);
  if (lent) {
    offs.push(publishHomes(a.start()));
    await microtasks();
  }
  const made = makeHere(a.ce, PANE, { x: 0, y: 0, w: 400, h: 300, props: { url: PAGE } });
  if (!made.ok) throw new Error("the maker refused a pane's own props");
  const e = made.e;
  a.ce.world.sync();
  const key = a.keyOf(e);
  await microtasks();
  const page = { address: PAGE };
  const live = {
    open: (faceKey: string) => ({
      key: faceKey,
      texture: () => undefined,
      take: () => false,
      state: () => ({ is: "live" as const }),
      info: () => ({ address: page.address }),
      demand: () => {},
      close: () => {},
    }),
  };
  const homes = lent ? deskHomesService(a.ce, createHomeRoster()) : undefined;
  const host: KindHost = {
    pass: () => undefined,
    use: <T>(k: { name: string }) =>
      (k.name === LIVE.name ? live : k.name === DESK_HOMES.name ? homes : undefined) as T,
    keyOf: (entity: Entity) => a.session.store.keyOf(entity) as string | undefined,
    remake: () => {},
    wake: () => {},
  };
  const local = pane.createPaneLocal(host);
  const hand = pane.createPaneHand({
    world: a.ce.world,
    docs: a.ce.docs,
    local,
    look: () => undefined,
    isKind: (entity: Entity) => entity === e,
    kind: () => undefined,
    provides: () => undefined,
    geometryOf: () => undefined,
    heldToWorld: () => undefined,
    hand: () => undefined,
    refused: () => {},
    wake: () => {},
  } as unknown as KindDriverHost);
  offs.push(() => hand.dispose?.());
  /** The pane recorded as the desk records it, from `props` (its board's declared props; a removed one's last). */
  const record = (props: Readonly<Record<string, unknown>>) => {
    const ctx = {
      entity: e,
      rect: { cx: 0, cy: 0, w: pane.PANE_SIZE.w, h: pane.PANE_SIZE.h },
      props,
      flux: { lift: 0, hover: 0, ring: 0, fade: 1 },
      look,
      theme: { name: "light" },
      lamp: lampOf(DEFAULT_GRID.mat.plane),
      view: { camX: 0, camY: 0, zoom: 1, width: 1200, height: 800, dpr: 2 },
      grid: DEFAULT_GRID,
      dt: 0,
      local,
    } as unknown as ObjectContext;
    return kind.record(kind.resolve(ctx) as never, ctx) as pane.PaneInstance;
  };
  return { a, e, key, page, local, hand, record };
}

describe("the hand's follow of a page that moved by itself", () => {
  it("a pane on the board: the address it went to is kept on this desktop, as before", async () => {
    const t = await paneInUse();
    t.record(declaredProps(t.a.ce, t.e));
    t.page.address = MOVED;
    expect(t.local.addressed().get(t.e)).toBe(MOVED);
    t.hand.follow(0);
    await microtasks();
    expect(t.a.store.entries.get(t.key)?.props).toEqual({ url: MOVED });
  });

  it("a REMOVED pane, still drawn through its fade with its face: nothing is written and nothing throws", async () => {
    const t = await paneInUse();
    const last = declaredProps(t.a.ce, t.e);
    t.record(last);
    guardedTransaction(t.a.session.store, t.a.ce.world, (tx) => tx.destroy(t.e), {
      undoable: false,
    });
    t.a.ce.world.sync();
    await microtasks();
    // the fade's frames: its record runs from its last props, and it holds its face (WO mend C4)
    t.record(last);
    t.page.address = MOVED;
    // (the row proves nothing unless the pane still says its page moved)
    expect(t.local.addressed().get(t.e)).toBe(MOVED);
    const sent = t.a.sent.length;
    const kept = t.a.store.entries.get(t.key)?.props;
    expect(() => t.hand.follow(0)).not.toThrow();
    await microtasks();
    expect(t.a.sent.length).toBe(sent);
    expect(t.a.store.entries.get(t.key)?.props).toEqual(kept);
    expect(t.local.keeping(t.e)).toBe("away");
  });

  it("on a desk that lends the pane no homes: a pane on the board has its board written as before; a REMOVED one, nothing, and nothing throws", async () => {
    const t = await paneInUse(false);
    t.record(declaredProps(t.a.ce, t.e));
    t.page.address = MOVED;
    expect(t.local.addressed().get(t.e)).toBe(MOVED);
    t.hand.follow(0);
    expect(declaredProps(t.a.ce, t.e)["url"]).toBe(MOVED);
    // a second pane's worth of the same desk, removed: its record runs from its last props through its fade
    const last = declaredProps(t.a.ce, t.e);
    t.record(last);
    guardedTransaction(t.a.session.store, t.a.ce.world, (tx) => tx.destroy(t.e), {
      undoable: false,
    });
    t.a.ce.world.sync();
    t.record(last);
    t.page.address = `${MOVED}/again`;
    expect(t.local.addressed().get(t.e)).toBe(`${MOVED}/again`);
    const sent = t.a.sent.length;
    expect(() => t.hand.follow(1)).not.toThrow();
    expect(t.a.sent.length).toBe(sent);
  });
});
