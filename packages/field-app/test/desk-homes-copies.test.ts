// @vitest-environment node
// WO mend B (2026-11-28; B2 and B3) — COPIES OF AN OBJECT THAT LIVES WHERE IT IS MADE, as the host makes and
// reads them. Real engines and documents, the shipping browser pane and iOS Simulator, each desktop's fieldd a fake.
//  - B2: the bar's Duplicate, made on the desktop the source lives on, keeps what the source keeps there (a pane's
//    address, its mute and the Custom device; a phone's binding), but never a run's custody (its run, its run's address).
//    A copy of one that lives elsewhere lives here and starts blank, as before. ⌘D and the ⌥-drag copy are ICE's own and
//    name no source to the host: they start as a new one does (petition BP-2). *Corrected WO mend B2, 2026-11-28:* ⌘D
//    is the desk's own now and copies as Duplicate does (desk-homes-mend-b2.test.ts); the ⌥-drag copy still waits.
//  - B3: copy-to-hand reads an object as this desktop does (`propsHere`): what it keeps here where it lives, and never a
//    value the board still carries where it does not.
import { type Entity, guardedTransaction } from "@vibecook/ice";
import { afterEach, describe, expect, it } from "vitest";
import { runBarAct } from "../src/field/desk/bar/bar-acts";
import { copiedObjects, objectProps, propsNow } from "../src/field/desk/copy/copy-to-hand";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { publishHomes } from "../src/field/desk/homes/homes";
import {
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
const BOUND = { deviceType: "iPhone-17-Pro", runtime: "iOS-26-1" };

/** a made a pane and a phone (both live on a), b shows the board; each desktop's homes are the mounted desk's in turn */
async function board() {
  const a = desktop("a");
  const b = desktop("b", a.session.exportEnvelope(1));
  opened.push(a, b);
  const net = link([a, b]);
  a.start();
  b.start();
  await net.settleDown();
  iceMakes(a, PANE);
  iceMakes(a, PHONE, {}, { x: 900, y: 40 });
  await net.settleDown();
  const [pane] = keysOf(a, PANE);
  const [phone] = keysOf(a, PHONE);
  if (pane === undefined || phone === undefined) throw new Error("the board is not laid");
  return { a, b, net, pane, phone };
}

/** `d` duplicates `keys` through the bar's Duplicate, its homes the mounted desk's; answers the copies' keys */
async function duplicate(d: Desktop, keys: readonly string[]): Promise<string[]> {
  offs.push(publishHomes(d.homes));
  const before = new Set([...keysOf(d, PANE), ...keysOf(d, PHONE)]);
  d.ce.step(16);
  d.ce.ops.setSelection(keys.map((key) => d.entity(key) as Entity));
  runBarAct(d.ce, "duplicate", false);
  await microtasks();
  return [...keysOf(d, PANE), ...keysOf(d, PHONE)].filter((key) => !before.has(key));
}

describe("the bar's Duplicate keeps what its source keeps on this desktop (WO mend B, B2)", () => {
  it("a pane's copy made where it lives keeps its address, its mute and its Custom device", async () => {
    const t = await board();
    await t.a.homes.keep(t.pane, {
      url: PAGE,
      muted: true,
      userAgentMode: "custom",
      userAgent: "Mozilla/5.0 (Custom)",
    });
    const [copy] = await duplicate(t.a, [t.pane]);
    if (copy === undefined) throw new Error("no copy was made");
    expect(t.a.homes.kept(copy)?.props).toMatchObject({
      url: PAGE,
      muted: true,
      userAgentMode: "custom",
      userAgent: "Mozilla/5.0 (Custom)",
    });
    // it lives here, made here, and nothing of what stays went to the board
    expect(t.a.homeOf(copy)).toMatchObject({ device: "local-a", how: "made" });
    expect(t.a.homes.stateOf(copy)).toBe("here");
  });

  it("a bound phone's copy stays bound", async () => {
    const t = await board();
    await t.a.homes.keep(t.phone, { binding: BOUND });
    const [copy] = await duplicate(t.a, [t.phone]);
    if (copy === undefined) throw new Error("no copy was made");
    expect(t.a.homes.kept(copy)?.props).toMatchObject({ binding: BOUND });
  });

  it("a run's pane's copy keeps none of the run's custody: no run, no run's address", async () => {
    const t = await board();
    await t.a.homes.keep(t.pane, { agentRun: "run_7a9c", runAddress: PAGE, muted: true });
    const [copy] = await duplicate(t.a, [t.pane]);
    if (copy === undefined) throw new Error("no copy was made");
    const kept = t.a.homes.kept(copy)?.props ?? {};
    expect(kept).toMatchObject({ muted: true });
    expect(kept).not.toHaveProperty("agentRun");
    expect(kept).not.toHaveProperty("runAddress");
  });

  it("a copy made on a desktop the source does not live on lives there and starts blank", async () => {
    const t = await board();
    await t.a.homes.keep(t.pane, { url: PAGE });
    const [copy] = await duplicate(t.b, [t.pane]);
    if (copy === undefined) throw new Error("no copy was made");
    expect(t.b.homeOf(copy)).toMatchObject({ device: "local-b", how: "made" });
    expect(t.b.store.sets.filter((set) => set.key === copy)).toEqual([]);
  });
});

/** a mounted desk of `d`'s, as copy-to-hand reads one */
const mountOf = (d: Desktop): MountedDesk =>
  ({
    engine: d.ce,
    handle: {} as never,
    generation: 1,
    mount: 0,
    theme: "light",
    docId: DOC,
  }) as MountedDesk;

/** what an older build's navigation leaves on `d`'s board for `key`: the page's address in its url cell */
function olderBuildWrites(d: Desktop, key: string, url: string): void {
  const e = d.entity(key);
  const widget = d.ce.catalog.widget(PANE);
  const group = widget?.groups.find((g) => "url" in g.fields);
  if (e === undefined || group === undefined) throw new Error("no pane cell");
  d.ce.step(16);
  guardedTransaction(
    d.session.store,
    d.ce.world,
    (tx) => {
      const cell = (d.ce.world.get(e, group.component) ?? {}) as Record<string, unknown>;
      tx.edit(e).set(group.component, { ...cell, url });
    },
    { undoable: false },
  );
  d.ce.world.sync();
}

describe("copy-to-hand reads an object as this desktop does (WO mend B, B3)", () => {
  it("where it lives: what this desktop keeps for it, never the board's default", async () => {
    const t = await board();
    offs.push(publishHomes(t.a.homes));
    await t.a.homes.keep(t.pane, { url: PAGE });
    const e = t.a.entity(t.pane) as Entity;
    expect(objectProps(t.a.ce, e)["url"]).toBe(PAGE);
    expect(propsNow(t.a.ce, { key: t.pane })?.["url"]).toBe(PAGE);
    const [copied] = copiedObjects(mountOf(t.a), [e]);
    expect(copied?.props["url"]).toBe(PAGE);
  });

  it("where it does not live: never a value the board still carries (an older build's)", async () => {
    const t = await board();
    offs.push(publishHomes(t.b.homes));
    olderBuildWrites(t.b, t.pane, PAGE);
    const e = t.b.entity(t.pane) as Entity;
    expect(objectProps(t.b.ce, e)["url"]).not.toBe(PAGE);
    expect(propsNow(t.b.ce, { key: t.pane })?.["url"]).not.toBe(PAGE);
    const [copied] = copiedObjects(mountOf(t.b), [e]);
    expect(copied?.props["url"]).not.toBe(PAGE);
    expect(JSON.stringify(copied)).not.toContain(PAGE);
  });
});
