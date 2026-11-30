// @vitest-environment node
// WO mend C (2026-11-30) — THE DESK DOOR'S READ AND WRITE OF AN OBJECT THAT LIVES WHERE IT IS MADE (`__vfDesk.objects`,
// `__vfDesk.writeProps`), on real engines and documents with the shipping browser pane, each desktop's fieldd a fake.
// The door read the board's cells and wrote the board, as it did before a pane's address stayed on its desktop: a row
// read every pane at its kind's default address, and a write of one was put back to that default by the homes and kept
// nowhere, so no smoke that pointed a pane at a page saw the page.
//  - `objects()`: `props` is this desktop's read (what it keeps, where the object lives here); `board` is the document's
//    own cells; `kept` is the version of fieldd's last word.
//  - `writeProps`: what travels to the board, what stays to this desktop's store; false, nothing written, for a staying
//    prop of an object that does not live here or one its kind's schema refuses.
import type { Entity } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import * as pane from "@vibefield/plugin-browser-pane";
import { afterEach, describe, expect, it } from "vitest";
import { installDeskDoor, type VfDeskDoor } from "../src/field/desk/desk-door";
import { publishHomes } from "../src/field/desk/homes/homes";
import { makeHere } from "../src/field/desk/homes/host-make";
import {
  cellOf,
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

const PAGE = "https://example.com/reading";
const NEXT = "https://example.com/next";
const AT = { x: 0, y: 0, w: 400, h: 300 };

/** `d`'s desk door, its homes the mounted desk's. */
function doorOf(d: Desktop): VfDeskDoor {
  offs.push(publishHomes(d.homes));
  offs.push(
    installDeskDoor(
      { engine: d.ce, handle: {} as never, generation: 1, mount: 0, theme: "light" },
      () => false,
    ),
  );
  const door = (globalThis as { __vfDesk?: VfDeskDoor }).__vfDesk;
  if (door === undefined) throw new Error("no desk door");
  return door;
}

/** One desktop whose fieldd has answered, a pane made on it at `PAGE`. */
async function withPane() {
  const a = desktop("a");
  opened.push(a);
  a.start();
  const door = doorOf(a);
  await microtasks();
  const made = makeHere(a.ce, PANE, { ...AT, props: { url: PAGE } });
  if (!made.ok) throw new Error("the maker refused a pane's own props");
  await microtasks();
  return { a, door, e: made.e, key: a.keyOf(made.e) };
}

describe("the desk door reads an object as this desktop reads it", () => {
  it("a pane's row: its address in `props` as this desktop keeps it, the board's own cells beside it, fieldd's version", async () => {
    const { door, key } = await withPane();
    const row = door.objects(PANE).find((r) => r.key === key);
    expect(row?.props["url"]).toBe(PAGE);
    // the document holds no address: its place holds the kind's default
    expect(row?.board["url"]).toBe(pane.SAMPLE_URL);
    expect(row?.kept).toBe(1);
  });

  it("a kind that lives everywhere reads its board, and has no kept version", async () => {
    const { a, door } = await withPane();
    const made = makeHere(a.ce, NOTE_TYPE, { ...AT, x: 900, props: { text: "a line" } });
    if (!made.ok) throw new Error("the maker refused a note");
    const row = door.objects(NOTE_TYPE).find((r) => r.entity === (made.e as number));
    expect(row?.props["text"]).toBe("a line");
    expect(row?.board).toEqual(row?.props);
    expect(row?.kept).toBeNull();
  });
});

describe("the desk door writes each prop where it lives", () => {
  it("what travels goes to the board and what stays to this desktop's store, in one write", async () => {
    const { a, door, e, key } = await withPane();
    expect(door.writeProps(e as number, { url: NEXT, finish: "bronze" })).toBe(true);
    // read at once: the write shows in `props` whether or not fieldd has answered yet (this fake answers in the call)
    expect(door.objects(PANE).find((r) => r.key === key)?.props["url"]).toBe(NEXT);
    await microtasks();
    const row = door.objects(PANE).find((r) => r.key === key);
    expect(row?.props["url"]).toBe(NEXT);
    expect(row?.props["finish"]).toBe("bronze");
    expect(row?.kept).toBe(2);
    // the board took the finish and never the address
    expect(row?.board["finish"]).toBe("bronze");
    expect(row?.board["url"]).toBe(pane.SAMPLE_URL);
    expect(cellOf(a, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    expect(a.store.entries.get(key)?.props).toEqual({ url: NEXT });
  });

  it("a staying prop alone writes no document: nothing to undo, nothing sent", async () => {
    const { a, door, e } = await withPane();
    const sent = a.sent.length;
    expect(door.writeProps(e as number, { url: NEXT })).toBe(true);
    await microtasks();
    expect(a.sent.length).toBe(sent);
  });

  it("refuses a staying prop its kind's schema refuses, writing nothing of the patch", async () => {
    const { a, door, e, key } = await withPane();
    const sets = a.store.sets.length;
    expect(door.writeProps(e as number, { url: 7, finish: "bronze" })).toBe(false);
    await microtasks();
    expect(a.store.sets.length).toBe(sets);
    expect(door.objects(PANE).find((r) => r.key === key)?.board["finish"]).not.toBe("bronze");
    expect(a.store.entries.get(key)?.props).toEqual({ url: PAGE });
  });

  it("refuses a staying prop of a pane that lives on another desktop, and still writes one that travels", async () => {
    const a = desktop("a");
    const b = desktop("b", a.session.exportEnvelope(1));
    opened.push(a, b);
    const net = link([a, b]);
    a.start();
    b.start();
    await net.settleDown();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(b, PANE);
    if (key === undefined) throw new Error("the pane did not reach b");
    const e = b.entity(key) as Entity;
    const door = doorOf(b);
    expect(b.homes.stateOf(key)).toBe("elsewhere");
    const sets = b.store.sets.length;
    expect(door.writeProps(e as number, { url: NEXT })).toBe(false);
    await microtasks();
    expect(b.store.sets.length).toBe(sets);
    // its read here is the kind's default, whatever a keeps
    expect(door.objects(PANE).find((r) => r.key === key)?.props["url"]).toBe(pane.SAMPLE_URL);
    // a prop that travels is the board's on every desktop
    expect(door.writeProps(e as number, { finish: "bronze" })).toBe(true);
    expect(door.objects(PANE).find((r) => r.key === key)?.board["finish"]).toBe("bronze");
  });
});
