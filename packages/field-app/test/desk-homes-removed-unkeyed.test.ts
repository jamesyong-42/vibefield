// @vitest-environment node
// WO mend C4 (2026-11-30) — A REMOVED OBJECT IS KEYED NO LONGER, on a real engine and document with the shipping browser
// pane (desk-homes-fixture.ts). The desk draws a removed object through the fade of its delete, and its kind's record
// runs each frame of it. A where-made kind asks its home by the object's durable key, which the document no longer
// gives, and the homes hold no state for it. So each such kind reads what it was last told until it is forgotten (the
// pane's and the phone's own home.test.ts hold that). This row holds the premise those rows stand on.
import { guardedTransaction } from "@vibecook/ice";
import { afterEach, describe, expect, it } from "vitest";
import { publishHomes } from "../src/field/desk/homes/homes";
import { makeHere } from "../src/field/desk/homes/host-make";
import { type Desktop, desktop, microtasks, PANE } from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

describe("a removed object, as its kind can ask of it", () => {
  it("the document gives no key for it, and the homes hold no state for the key it had", async () => {
    const a = desktop("a");
    opened.push(a);
    const homes = a.start();
    offs.push(publishHomes(homes));
    await microtasks();
    const made = makeHere(a.ce, PANE, {
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      props: { url: "https://example.com/reading" },
    });
    if (!made.ok) throw new Error("the maker refused a pane's own props");
    const key = a.keyOf(made.e);
    await microtasks();
    expect(homes.stateOf(key)).toBe("here");
    guardedTransaction(a.session.store, a.ce.world, (tx) => tx.destroy(made.e), {
      undoable: false,
    });
    a.ce.world.sync();
    await microtasks();
    expect(a.session.store.keyOf(made.e)).toBeUndefined();
    expect(homes.stateOf(key)).toBeUndefined();
  });
});
