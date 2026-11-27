// @vitest-environment node
// WO-2, WO-3 (2026-11-27) — the window's homes follow the desk mounted now, and run the move when a claim stands.
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { afterEach, describe, expect, it } from "vitest";
import { type MountedDesk, publishDesk } from "../src/field/desk/desk-door";
import { followDeskHomes } from "../src/field/desk/homes/follow-homes";
import { homesFor } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  keysOf,
  microtasks,
  PANE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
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

describe("the window's homes (WO-2, WO-3)", () => {
  it("start for the desk mounted now, claim its old pane, and move its private props once the claim stood", async () => {
    const a = desktop("a");
    opened.push(a);
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = a.keyOf(
      a.ce.ops.spawnWidget(PANE, {
        x: 0,
        y: 0,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { url: SECRET },
        undoable: false,
      }),
    );
    offs.push(publishDesk(mountOf(a)));
    offs.push(followDeskHomes(a.store.door, { settle: a.settles.settle, whereMade: WHERE_MADE }));
    const homes = homesFor(a.ce);
    expect(homes).not.toBeNull();
    await microtasks();
    expect(homes?.stateOf(key)).toBe("settling");
    expect(a.homeOf(key)).toMatchObject({ device: "local-a", how: "claimed" });
    // nothing moves before the claim stood
    expect(a.store.sets).toEqual([]);
    a.settles.standAll();
    await microtasks();
    await microtasks();
    expect(homes?.stateOf(key)).toBe("here");
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(cellOf(a, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(keysOf(a, PANE)).toEqual([key]);
  });

  it("let the desk's homes go when it is unmounted", async () => {
    const a = desktop("a");
    opened.push(a);
    const unpublish = publishDesk(mountOf(a));
    offs.push(followDeskHomes(a.store.door, { settle: a.settles.settle }));
    expect(homesFor(a.ce)).not.toBeNull();
    unpublish();
    expect(homesFor(a.ce)).toBeNull();
  });
});
