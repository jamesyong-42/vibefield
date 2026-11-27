// @vitest-environment node
// WO-2, WO-3 (2026-11-27) — the window's homes follow the desk mounted now, and run the move when a claim stands.
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type MountedDesk, publishDesk } from "../src/field/desk/desk-door";
import { followDeskHomes } from "../src/field/desk/homes/follow-homes";
import { homesFor } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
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

  it("hand a late loser's open face over at once, in the gate's words (WO-4)", async () => {
    const a = desktop("a", undefined, {
      // the winner's own start once its claim stood: the move of the staying props (WO-3)
      onStood: (d, key) =>
        void d.store.door.set({ docId: DOC, key, patch: { url: SECRET }, moved: true }),
    });
    opened.push(a);
    iceMakes(a, PANE);
    await microtasks();
    const b = desktop("b", a.session.exportEnvelope(1));
    opened.push(b);
    b.clock += 60_000;
    const net = link([a, b]);
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    net.disconnect();
    // b's window: its mounted desk's live service, and its homes followed as ChromeLayer follows them
    const handOver = vi.fn((_key: string, _why: string) => true);
    offs.push(publishDesk({ ...mountOf(b), live: { handOver } as never }));
    offs.push(followDeskHomes(b.store.door, { settle: b.settles.settle, whereMade: WHERE_MADE }));
    await microtasks();
    // a does more on its own board first, so its claim is the later write: b's claim loses at the merge
    iceMakes(a, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(a, NOTE_TYPE, {}, { x: 900, y: 400 });
    a.start();
    await microtasks();
    // offline, each claim stood: b opened the pane's face
    a.settles.standAll();
    b.settles.standAll();
    await microtasks();
    await microtasks();
    expect(homesFor(b.ce)?.stateOf(key)).toBe("here");
    expect(handOver).not.toHaveBeenCalled();
    net.connect();
    await net.settleDown();
    expect(b.homeOf(key)?.device).toBe("local-a");
    expect(homesFor(b.ce)?.stateOf(key)).toBe("elsewhere");
    expect(handOver).toHaveBeenCalledTimes(1);
    expect(handOver).toHaveBeenCalledWith(key, "WO-2: the object lives on another desktop");
  });
});
