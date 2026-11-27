// @vitest-environment node
// WO-4 (2026-11-27) — A FACE HANDED OVER. An object of a kind that lives where it is made can turn out to live on another
// desktop while its face is open here: a claim that stood offline and lost at a later merge (WO-2's late loser). The
// desk's live service closes that face by the object's durable key, at once: its page or its device let go (its lane,
// its writer, its slot in the cap), this device's still of it forgotten, and the face saying the gate's refusal, as a
// face the gate refused at its open does, until its kind closes it. Nothing more is sent down its lane.
import { liveBrowserFailure } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it, vi } from "vitest";
import {
  attached,
  DOC,
  fakePresentation,
  HELD,
  KEY,
  PAGE,
  PHONE_REST,
  SEEN,
  SIM,
  setup,
  stage,
  stillOf,
} from "./desk-live-fixture";

const WHY = "WO-2: the object lives on another desktop";

describe("a face handed over (WO-4)", () => {
  it("lets an open page go at once, says the gate's words on the face, and wakes its kind", () => {
    const t = attached();
    t.face.demand(SEEN);
    t.presentation.land();
    expect(t.face.take()).toBe(true);
    expect(t.writers).toHaveLength(1);
    const woken = t.arrived.mock.calls.length;
    expect(t.live.handOver(KEY, WHY)).toBe(true);
    // its page and its texture are let go now, not when the kind next ticks
    expect(t.handle.released).toBe(1);
    expect(t.writers[0]?.destroyed).toBe(1);
    // the face says what a face the gate refused says, and its kind is told once, taking it once
    expect(t.face.state()).toEqual({ is: "failed", reason: `may-not: ${WHY}` });
    expect(liveBrowserFailure((t.face.state() as { reason: string }).reason)).toBe("may-not");
    expect(t.face.texture()).toBeUndefined();
    expect(t.face.info()).toEqual({});
    expect(t.arrived.mock.calls.length).toBe(woken + 1);
    expect(t.face.take()).toBe(true);
    expect(t.face.take()).toBe(false);
    // the service's own rows say it as a refused face, and its open count is the refused one alone
    expect(t.live.faces().map((row) => [row.key, row.state])).toEqual([
      [KEY, { is: "failed", reason: `may-not: ${WHY}` }],
    ]);
  });

  it("lets a bound Simulator's device go the same way", () => {
    const t = setup({ gate: () => ({ type: "vibefield.simulator" }) });
    const arrived = vi.fn();
    const face = t.live.open(KEY, SIM, arrived);
    const handle = t.handles[0];
    if (handle === undefined) throw new Error("no handle");
    handle.set({ status: "live", presentation: fakePresentation() as never });
    face.demand(PHONE_REST);
    expect(t.live.handOver(KEY, WHY)).toBe(true);
    expect(handle.released).toBe(1);
    expect(face.state()).toEqual({ is: "failed", reason: `may-not: ${WHY}` });
  });

  it("sends nothing down the lane it held after: no input, no demand; its kind's close closes it to nothing", () => {
    const t = attached();
    t.face.demand(HELD);
    t.presentation.land();
    t.face.take();
    expect("input" in t.face).toBe(true);
    expect(t.live.handOver(KEY, WHY)).toBe(true);
    // a face refused here takes no input: none is offered, none said to exist
    expect(t.face.input).toBeUndefined();
    expect("input" in t.face).toBe(false);
    const demands = t.handle.demands.length;
    t.face.demand(SEEN);
    t.face.input?.({ kind: "pointer", x: 4, y: 4, button: 0, buttons: 1, count: 1, phase: "down" });
    expect(t.handle.demands).toHaveLength(demands);
    expect(t.handle.inputs).toEqual([]);
    t.face.close();
    expect(t.face.state()).toEqual({ is: "closed" });
    expect(t.live.faces()).toEqual([]);
    // the key opens again through the gate, as any open does
    const again = t.live.open(KEY, PAGE, () => {});
    expect(again.state().is).not.toBe("closed");
    expect(t.live.stats().open).toBe(1);
  });

  it("forgets this device's still of the page: the object's page is another desktop's now", async () => {
    const s = stage();
    s.shelf.shelf.set(`${DOC}/${KEY}`, stillOf());
    const face = s.live.open(KEY, PAGE, () => {});
    face.demand(SEEN);
    expect(s.live.handOver(KEY, WHY)).toBe(true);
    await s.live.settled();
    expect(s.shelf.stills.forget).toHaveBeenCalledWith(DOC, KEY);
    expect(s.shelf.shelf.has(`${DOC}/${KEY}`)).toBe(false);
  });

  it("answers false for a key with no face open, and hands a face over once", () => {
    const t = attached();
    expect(t.live.handOver("no-such-key", WHY)).toBe(false);
    expect(t.live.handOver(KEY, WHY)).toBe(true);
    expect(t.live.handOver(KEY, WHY)).toBe(false);
    expect(t.handle.released).toBe(1);
  });
});
