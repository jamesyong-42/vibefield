// @vitest-environment node
// WO mend C (2026-11-30) — THE HOST'S ONE MAKER (homes/host-make.ts), on real engines and documents with the shipping
// browser pane, this desktop's fieldd a fake of its doors (desk-homes-fixture.ts).
//  - A pane made through it WITH an address keeps the address: what travels is on the board, what stays is in this
//    desktop's store, and the host reads it where it is kept.
//  - THE TRAP it closes: a pane ICE's `ops.spawnWidget` is handed an address for has the address put back to its kind's
//    default when the homes stamp it, and nothing keeps it. That is the homes' rule for a making (a copy never carries
//    another object's address), and it is why every host maker hands what stays over.
//  - A kind that lives everywhere is made as before.
//  - No host code hands `ops.spawnWidget` anything outside the maker: each call site is pinned by file.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import * as pane from "@vibefield/plugin-browser-pane";
import { afterEach, describe, expect, it } from "vitest";
import { declaredProps } from "../src/field/desk/agent/applier";
import { seedObjects, tryRow } from "../src/field/desk/desk-seed";
import { propsHere } from "../src/field/desk/homes/home-props";
import { publishHomes } from "../src/field/desk/homes/homes";
import { makeHere, spawnSplit } from "../src/field/desk/homes/host-make";
import {
  cellOf,
  type Desktop,
  desktop,
  keysOf,
  microtasks,
  PANE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

const PAGE = "https://example.com/reading";
const AT = { x: 0, y: 0, w: 400, h: 300 };

/** One desktop whose homes run and whose fieldd has answered: it is known as `local-a`. */
async function known(): Promise<Desktop> {
  const a = desktop("a");
  opened.push(a);
  offs.push(publishHomes(a.start()));
  await microtasks();
  return a;
}

describe("the host's one maker", () => {
  it("a pane made with an address keeps it: what travels on the board, what stays in this desktop's store", async () => {
    const a = await known();
    const made = makeHere(a.ce, PANE, { ...AT, props: { url: PAGE, finish: "bronze" } });
    if (!made.ok) throw new Error("the maker refused a pane's own props");
    expect(made.stays).toEqual({ url: PAGE });
    const key = a.keyOf(made.e);
    await microtasks();
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    expect(a.store.entries.get(key)?.props).toEqual({ url: PAGE });
    // the board carries what travels, and the address's place holds its kind's default
    expect(cellOf(a, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    expect(declaredProps(a.ce, made.e)["finish"]).toBe("bronze");
    // and the host reads the address where it is kept
    expect(propsHere(a.ce, made.e, declaredProps(a.ce, made.e))["url"]).toBe(PAGE);
  });

  it("THE TRAP: a pane ICE's spawn is handed an address for has it put back to the default by the stamp, and nothing keeps it", async () => {
    const a = await known();
    const e = a.ce.ops.spawnWidget(PANE, { ...AT, undoable: false, props: { url: PAGE } });
    const key = a.keyOf(e);
    await microtasks();
    // made here, by the homes' own reading of a local making
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "made" });
    // and its address is gone: from the board, and it never reached the store
    expect(cellOf(a, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    expect(a.store.entries.has(key)).toBe(false);
    expect(propsHere(a.ce, e, declaredProps(a.ce, e))["url"]).toBe(pane.SAMPLE_URL);
  });

  it("spawnSplit spawns with what travels and hands nothing over: its caller stamps", async () => {
    const a = await known();
    const made = spawnSplit(a.ce, PANE, { ...AT, undoable: false, props: { url: PAGE } });
    if (!made.ok) throw new Error("the maker refused a pane's own props");
    expect(made.stays).toEqual({ url: PAGE });
    const key = a.keyOf(made.e);
    // nothing kept yet, and the board never held the address
    expect(a.store.entries.has(key)).toBe(false);
    expect(cellOf(a, key, "page")["url"]).toBe(pane.SAMPLE_URL);
    a.homes.madeHere(made.e, made.stays);
    await microtasks();
    expect(a.store.entries.get(key)?.props).toEqual({ url: PAGE });
  });

  it("a staying prop its kind's schema refuses makes nothing", async () => {
    const a = await known();
    const before = a.sent.length;
    const made = makeHere(a.ce, PANE, { ...AT, props: { url: 7 } });
    expect(made.ok).toBe(false);
    if (made.ok) return;
    expect(made.bad).toEqual(["url"]);
    await microtasks();
    expect(a.sent.length).toBe(before);
  });

  it("a kind that lives everywhere is made as before: every prop the board's, no home, nothing kept", async () => {
    const a = await known();
    if (a.ce.catalog.widget(NOTE_TYPE) === undefined) throw new Error("the desk has no note");
    const made = makeHere(a.ce, NOTE_TYPE, { ...AT, props: { text: "a line" } });
    if (!made.ok) throw new Error("the maker refused a note");
    expect(made.stays).toEqual({});
    const key = a.keyOf(made.e);
    await microtasks();
    expect(declaredProps(a.ce, made.e)["text"]).toBe("a line");
    expect(a.homeOf(key)).toBeUndefined();
    expect(a.store.entries.has(key)).toBe(false);
  });

  it("a making with neither props nor a size is ICE's own spawn (Settings' stress row lays its objects so)", async () => {
    const a = await known();
    const before = keysOf(a, NOTE_TYPE).length;
    const made = makeHere(a.ce, NOTE_TYPE, { x: 10, y: 20 });
    expect(made.ok).toBe(true);
    expect(keysOf(a, NOTE_TYPE).length - before).toBe(1);
  });
});

describe("no host code spawns outside the maker", () => {
  // THE RULE. In field-app's own source, ICE's `ops.spawnWidget` is called by the maker, and every other host door
  // that makes an object calls `makeHere` (or `spawnSplit`, where it stamps the home itself). The list is each file's
  // exact count of call sites; a new one is red, and one that is gone is red until the list says so in the same commit.
  // WHEN IT IS RED: make the object through the maker; do not extend the list.
  // THE ONE OTHER SITE is the first-run seed's (desk-seed.ts): the engine's own modules define no home cell
  // (desk-home-older-build.test.ts holds an older build's reading on that), so the seed cannot import the maker; the
  // row under this one holds that it hands over nothing that stays.
  // ITS LIMIT: it reads this package's source alone, and it finds the call by its name. A plugin is handed the engine
  // by its SDK door (`ctx.canvas.engine()`); what that door owes a kind that lives where it is made is not this row's.
  const SRC = join(import.meta.dirname, "../src");
  const CALL = /\.spawnWidget\(/g;
  const PINNED: Record<string, number> = {
    "field/desk/desk-seed.ts": 1,
    "field/desk/homes/host-make.ts": 1,
  };

  it("each call of ops.spawnWidget in field-app's source is the maker's", () => {
    const found: Record<string, number> = {};
    const files = (readdirSync(SRC, { recursive: true }) as string[])
      .map((file) => file.split("\\").join("/"))
      .filter((file) => /\.tsx?$/.test(file))
      .sort();
    expect(files.length).toBeGreaterThan(400);
    for (const file of files) {
      // comments say the name too: only code is read
      const code = readFileSync(join(SRC, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\s\/\/ .*$/gm, "");
      const calls = code.match(CALL)?.length ?? 0;
      if (calls > 0) found[file] = calls;
    }
    expect(found).toEqual(PINNED);
  });

  it("the seed hands over nothing that stays: its composition lays no where-made kind, a try board lays one bare", () => {
    for (const examples of [false, true])
      for (const seed of seedObjects(new Date(2026, 10, 30), { examples }))
        expect(WHERE_MADE(seed.type), seed.type).toBeUndefined();
    expect(WHERE_MADE(PANE)).toBeDefined();
    expect(tryRow([{ type: PANE, w: 400, h: 300 }]).map((seed) => seed.props)).toEqual([{}]);
  });
});
