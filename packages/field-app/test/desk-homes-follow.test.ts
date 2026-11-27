// @vitest-environment node
// WO-2 (2026-11-27) — the window's homes follow the desk mounted now.
import { afterEach, describe, expect, it } from "vitest";
import { type MountedDesk, publishDesk } from "../src/field/desk/desk-door";
import { followDeskHomes } from "../src/field/desk/homes/follow-homes";
import { homesFor } from "../src/field/desk/homes/homes";
import { type Desktop, DOC, desktop, microtasks, PANE, WHERE_MADE } from "./desk-homes-fixture";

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

describe("the window's homes (WO-2)", () => {
  it("start for the desk mounted now and claim its old pane, which lives here once the claim stood", async () => {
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
        props: { url: "https://a.example/" },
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
    a.settles.standAll();
    await microtasks();
    expect(homes?.stateOf(key)).toBe("here");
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
