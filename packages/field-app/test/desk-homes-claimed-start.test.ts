// @vitest-environment node
// WO mend A2, 2026-11-28 (R5) — a CLAIMED pane (a legacy pane whose claim stood and moved): homes started again in one
// page over the same fieldd run it at once, never after a 15 s settle.
import { describe, expect, it } from "vitest";
import { type HomeReadings, startDeskHomes } from "../src/field/desk/homes/homes";
import { buildRegistry } from "../src/field-engine";
import { createLiveGate } from "../src/surfaces/live/live-gate";
import { DOC, desktop, microtasks, PANE, WHERE_MADE } from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

describe("a claimed pane whose homes start again in one page over the same fieldd", () => {
  it("runs at once from the last reading, never after a settle", async () => {
    const memory: HomeReadings = new Map();
    const a = desktop("a");
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = a.keyOf(
      a.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { url: SECRET },
        undoable: false,
      }),
    );
    await microtasks();
    const start = () =>
      startDeskHomes({
        engine: a.ce,
        lossWait: false,
        docId: DOC,
        door: a.store.door,
        settle: a.settles.settle,
        whereMade: WHERE_MADE,
        now: () => a.clock,
        memory,
      });
    const first = start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(first.stateOf(key)).toBe("here");
    expect(a.store.entries.get(key)).toMatchObject({ moved: true, props: { url: SECRET } });
    // the homes start again in the same page (a board switched away and back), from the window's memory
    first.dispose();
    const again = start();
    const sync = again.stateOf(key);
    for (let i = 0; i < 6; i += 1) await microtasks();
    const gate = createLiveGate({ engine: a.ce, registry: buildRegistry(), homes: () => again })(
      key,
    );
    expect(again.stateOf(key)).toBe("here");
    // WO mend A2 (R5): its first word, before any round, is not a settle; once judged, the live gate runs it
    expect(sync).not.toBe("elsewhere");
    expect(gate).toEqual({ type: PANE });
    again.dispose();
    a.dispose();
  });
});
