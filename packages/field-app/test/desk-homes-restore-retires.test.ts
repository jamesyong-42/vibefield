// @vitest-environment node
// WO mend A7, 2026-11-29 (the restore path, as N2) — A LOSER WHOSE PUT-BACKS ARE SPENT KEEPS ITS COPY PRIVATELY, AND
// PUTS BACK AGAIN IN A LATER SESSION WHILE ONE IS STILL OWED. A legacy race: L's claim stood first and moved the address;
// W's claim wins the merge and has not stood yet, so it has not moved. L puts back what its move took, under its own
// `restored` mark, for W to move. Each time the board's address is back at its default before L's next scan (a write
// of W's board here: a split), L puts back again, up to the put-backs' bound. Once that was spent L kept its copy LIVE,
// never gone, so it never went at its 30 days. Now it is retired then, and a retired copy still owed a put-back puts it
// back again in a later session, so nothing the put-back would have written is skipped. L's scans are queued in the
// row's hand and W's write reaches L before each one, so the row is the same at every run.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { afterEach, describe, expect, it } from "vitest";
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
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

/** `d`'s homes with its scans queued in the row's hand */
function handScans(d: Desktop) {
  const queued: (() => void)[] = [];
  d.homes = startDeskHomes({
    engine: d.ce,
    docId: DOC,
    door: d.store.door,
    settle: d.settles.settle,
    whereMade: WHERE_MADE,
    now: () => d.clock,
    schedule: (fn) => queued.push(fn),
    onLost: (k) => d.lost.push(k),
  });
  /** run queued scans one at a time until `until` holds (or none is left) */
  const run = async (until: () => boolean = () => false): Promise<void> => {
    while (queued.length > 0 && !until()) {
      queued.shift()?.();
      await microtasks();
    }
  };
  return run;
}

describe("a loser whose put-backs are spent (WO mend A7, the restore path)", () => {
  it("keeps its copy privately, and puts back again in a later session while one is owed", async () => {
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
        props: { url: SECRET },
        undoable: false,
      }),
    );
    await microtasks();
    const w = desktop("w", l.session.exportEnvelope(1));
    opened.push(w);
    const net = link([l, w]);
    net.disconnect();
    // W did more on its board first, so its claim wins the merge; its claim never stands here, so it never moves
    for (let i = 0; i < 6; i += 1) iceMakes(w, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
    const scanL = handScans(l);
    w.start();
    await microtasks();
    await scanL();
    l.settles.standAll();
    for (let i = 0; i < 6; i += 1) {
      await microtasks();
      await scanL();
    }
    expect(l.store.entries.get(key)).toMatchObject({ moved: true, took: { url: SECRET } });
    // they meet; L's scans run until it has put back once (its next scan, still queued, waits)
    net.connect();
    const putBack = (): boolean => l.lost.length > 0 && cellOf(l, key, "page")["url"] === SECRET;
    for (let r = 0; r < 8 && !putBack(); r += 1) {
      await net.settleDown(2);
      await scanL(putBack);
    }
    expect(putBack()).toBe(true);
    expect(w.homeOf(key)).toMatchObject({ device: "local-w", how: "claimed" });
    // the board's address back at its default before each of L's scans: L puts back again, up to the bound
    let putBacks = 0;
    for (let i = 0; i < MAX_PUT_BACKS + 2; i += 1) {
      net.carryNow();
      await microtasks();
      w.ce.world.sync();
      if (cellOf(w, key, "page")["url"] === SECRET) {
        putBacks += 1;
        setWidgetProps(w.session.store, w.ce.world, w.entity(key) as Entity, { url: SAMPLE_URL });
      }
      net.carryNow();
      await microtasks();
      await scanL(putBack);
    }
    expect(putBacks).toBe(MAX_PUT_BACKS);
    // spent: L keeps its copy privately
    expect(l.store.entries.get(key)).toMatchObject({ gone: true, props: { url: SECRET } });
    expect(l.store.sets.some((s) => s.drop === true)).toBe(false);
    // a later session of L's desktop, the put-back still owed (W has not moved): it puts back again
    net.carryNow();
    const bytes = l.session.exportEnvelope(1);
    const store = l.store;
    l.dispose();
    opened.splice(opened.indexOf(l), 1);
    const later = desktop("l", bytes, { store });
    opened.push(later);
    later.start();
    for (let i = 0; i < 8; i += 1) await microtasks();
    expect(later.homes.stateOf(key)).toBe("elsewhere");
    expect(cellOf(later, key, "page")["url"]).toBe(SECRET);
  });
});
