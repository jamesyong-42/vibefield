// @vitest-environment node
// WO mend A7, 2026-11-29 (N2) — A LOSER WHOSE FILLS ARE SPENT KEEPS ITS COPY PRIVATELY. Two builds: the winner W lets the
// pane's mute travel, the loser L keeps it on its Mac, so W's move never took it and L fills it back onto the board under
// W's mark (A4's fill). Each time the board's mute is back at its default (here the person unmutes on W), L fills again,
// up to the put-backs' bound. Once that is spent L used to keep its copy LIVE: moved, never gone, so it never went at its
// 30 days and counted toward the 256 (seed 71137 of the mixed stress, by timing: there the board's mute came back to its
// default each time before L's next scan, as here). Now it is retired as every loser's is. L's scans are queued in the
// row's hand, and W's set-back reaches L before each one, so the row is the same at every run.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { afterEach, describe, expect, it } from "vitest";
import type { WhereMadeOf } from "../src/field/desk/homes/home-cell";
import { MAX_PUT_BACKS, startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  PHONE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const FEWER: WhereMadeOf = (type) =>
  type === PANE
    ? { travels: ["device", "deviceScaleFactor", "finish", "scheme", "muted"] }
    : type === PHONE
      ? { travels: ["model", "finish"] }
      : undefined;

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

describe("a loser whose fills are spent (WO mend A7, N2)", () => {
  it("keeps its copy privately once the put-backs' bound is spent", async () => {
    const l = desktop("l");
    opened.push(l);
    const widget = l.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = l.keyOf(
      l.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { url: SECRET, muted: true },
        undoable: false,
      }),
    );
    await microtasks();
    const w = desktop("w", l.session.exportEnvelope(1));
    opened.push(w);
    const net = link([l, w]);
    net.disconnect();
    // W did more on its board first, so its claim wins the merge
    for (let i = 0; i < 6; i += 1) iceMakes(w, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
    // L's scans wait in the row's hand
    const queued: (() => void)[] = [];
    const scanL = async (): Promise<void> => {
      for (let i = 0; i < 12 && queued.length > 0; i += 1) {
        queued.shift()?.();
        await microtasks();
      }
    };
    l.homes = startDeskHomes({
      engine: l.ce,
      docId: DOC,
      door: l.store.door,
      settle: l.settles.settle,
      whereMade: WHERE_MADE,
      now: () => l.clock,
      schedule: (fn) => queued.push(fn),
      onLost: (k) => l.lost.push(k),
    });
    w.homes = startDeskHomes({
      engine: w.ce,
      docId: DOC,
      door: w.store.door,
      settle: w.settles.settle,
      whereMade: FEWER,
      now: () => w.clock,
    });
    await microtasks();
    await scanL();
    l.settles.standAll();
    w.settles.standAll();
    for (let i = 0; i < 6; i += 1) {
      await microtasks();
      await scanL();
    }
    expect(l.store.entries.get(key)).toMatchObject({ moved: true, took: { muted: true } });
    // they meet; L's scans run one at a time until L has filled the mute back (its next scan, still queued, waits)
    net.connect();
    const filled = (): boolean =>
      l.lost.length > 0 &&
      l.store.entries.get(key)?.gone !== true &&
      cellOf(l, key, "props")["muted"] === true;
    for (let r = 0; r < 8 && !filled(); r += 1) {
      l.settles.standAll();
      w.settles.standAll();
      await net.settleDown(2);
      while (queued.length > 0 && !filled()) {
        queued.shift()?.();
        await microtasks();
      }
    }
    expect(filled()).toBe(true);
    expect(w.homeOf(key)?.device).toBe("local-w");
    expect(l.lost).toEqual([key]);
    // the person unmutes on W each time, and W's word reaches L before L's next scan: L fills again, up to the bound
    let fills = 0;
    for (let i = 0; i < MAX_PUT_BACKS + 2; i += 1) {
      net.carryNow();
      await microtasks();
      w.ce.world.sync();
      if (cellOf(w, key, "props")["muted"] === true) {
        fills += 1;
        setWidgetProps(w.session.store, w.ce.world, w.entity(key) as Entity, { muted: false });
      }
      net.carryNow();
      await microtasks();
      // L's scans, one at a time, until it fills again (or has nothing left to do)
      while (queued.length > 0 && cellOf(l, key, "props")["muted"] !== true) {
        queued.shift()?.();
        await microtasks();
      }
    }
    expect(fills).toBe(MAX_PUT_BACKS);
    // spent: L keeps its copy privately, as every loser does once it owes nothing more it can give
    expect(l.store.entries.get(key)?.gone).toBe(true);
    expect(l.store.sets.some((s) => s.drop === true)).toBe(false);
    expect(l.store.entries.get(key)?.took?.["muted"]).toBe(true);
  });
});
