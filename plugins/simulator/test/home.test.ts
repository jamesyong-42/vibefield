// WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", §9; WO-D1 A and WO-D2 A) — THE PHONE WHERE IT
// LIVES. The desk lends `DESK_HOMES`, asked by the phone's durable key: where it lives, and what it keeps on this desktop.
//  - Here, its binding is the one this desktop keeps, never the board's: a board that still carries one binds nothing.
//  - Elsewhere it is COVERED: no face is ever asked for (no mint), its screen off with §9's readout over it, "is offline"
//    while the roster says so, nothing said while it settles; it takes no input, offers no act and says no word in hand.
//  - Its setup's patch splits: the model to the board, the binding to this desktop's store (attach.test.ts holds the sheet).
//  - Where no homes are lent (a Node still, the kind harness, an older host), its board's props are its own, as before.
import type { Entity, HeldEvent, ObjectContext } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { COVERED_HOME } from "../playground/services";
import {
  COVERED_LINES,
  createSimulatorLocal,
  type PhoneInstance,
  SCREEN_OFF,
  type SimulatorGeometry,
  simulatorKind,
  simulatorOpening,
} from "../src";
import { boundTo, ctxOf, fakeHomes, fakeHost, fakeWords, TYPE } from "./fakes";

const PRO = `${TYPE}iPhone-17-Pro`;
const BOUND = { deviceType: PRO, runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-1" };
const MINI = { device: "local-mini", name: "Mac mini", online: true };

const k = simulatorKind();
const recordOf = (
  props: Record<string, unknown>,
  local: unknown,
  extra?: Partial<ObjectContext>,
) => {
  const ctx = ctxOf(props, { local, ...extra });
  const G = k.resolve(ctx) as SimulatorGeometry;
  return { G, r: k.record(G, ctx) as PhoneInstance };
};

describe("WO-5 — the phone reads its binding from where it lives", () => {
  it("here: its binding is the one kept on this desktop — a face opens for it though the board says unbound; a board's binding opens nothing", () => {
    const t = fakeHost({ homes: fakeHomes({ here: true, kept: { binding: BOUND } }).homes });
    const { r } = recordOf({ model: PRO }, createSimulatorLocal(t.host));
    expect(t.opened.map((o) => [o.spec["deviceType"], o.spec["runtime"]])).toEqual([
      [BOUND.deviceType, BOUND.runtime],
    ]);
    expect(r.live?.face).toBeDefined();
    // a board that still carries a binding (an older build wrote it), nothing kept here: unbound, nothing opens
    const none = fakeHost({ homes: fakeHomes({ here: true, kept: {} }).homes });
    const off = recordOf(boundTo(PRO), createSimulatorLocal(none.host)).r;
    expect(none.opened).toEqual([]);
    expect(off.screen).toEqual(SCREEN_OFF);
  });

  it("no homes lent (a still, the harness, an older host): its board's binding is its own, as before", () => {
    const t = fakeHost();
    recordOf(boundTo(PRO), createSimulatorLocal(t.host));
    expect(t.opened).toHaveLength(1);
  });
});

describe("WO-5 — the COVERED phone, on a desktop it does not live on", () => {
  it("mints nothing: no face is asked for, its screen is off, and §9's readout covers it — 'Mac mini runs this' over 'iOS Simulator'", () => {
    const words = fakeWords();
    const t = fakeHost({
      words: words.raster,
      homes: fakeHomes({ here: false, home: MINI }).homes,
    });
    // a board that still carries a binding (before the desktop it lives on moved it) reaches nothing here
    const { r } = recordOf(boundTo(PRO), createSimulatorLocal(t.host));
    expect(t.opened).toEqual([]);
    expect(r.live).toBeUndefined();
    expect(r.screen).toEqual(SCREEN_OFF);
    expect(r.mark).toBe("none");
    expect(words.asked.map((a) => a.words)).toEqual([
      { name: "Mac mini", verb: COVERED_LINES.runs, caption: "iOS Simulator" },
    ]);
    expect(r.notice).toBeDefined();
    expect(COVERED_LINES).toEqual({
      runs: "runs this",
      offline: "is offline",
      caption: "iOS Simulator",
    });
  });

  it("says '‹Mac› is offline' while the roster says so; while where it lives settles, says so (WO mend A, A7)", () => {
    const words = fakeWords();
    const t = fakeHost({
      words: words.raster,
      homes: fakeHomes({ here: false, home: { ...MINI, online: false } }).homes,
    });
    recordOf({}, createSimulatorLocal(t.host));
    expect(words.asked.at(-1)?.words).toEqual({
      name: "Mac mini",
      verb: "is offline",
      caption: "iOS Simulator",
    });
    const quiet = fakeWords();
    const w = fakeHost({
      words: quiet.raster,
      homes: fakeHomes({ here: false, home: null }).homes,
    });
    const { r } = recordOf(boundTo(PRO), createSimulatorLocal(w.host));
    expect(w.opened).toEqual([]);
    // *Corrected WO mend A, 2026-11-28:* this said nothing while it settled (an undesigned state); DESIGN.md §9's words
    expect(quiet.asked.at(-1)?.words).toEqual({
      name: "Checking",
      verb: "where this runs",
      caption: "iOS Simulator",
    });
    expect(r.notice).toBeDefined();
    const unknown = fakeWords();
    const u = fakeHost({
      words: unknown.raster,
      homes: fakeHomes({
        here: false,
        home: null,
        waiting: { why: "unavailable", service: "objects.home", state: "device-id-not-kept" },
      }).homes,
    });
    recordOf(boundTo(PRO), createSimulatorLocal(u.host));
    expect(u.opened).toEqual([]);
    expect(unknown.asked.at(-1)?.words).toEqual({
      name: "Can't check",
      verb: "where this runs",
      caption: "iOS Simulator",
    });
  });

  it("takes no input, offers no act and says no word in hand: in hand it has no part, a press reaches nothing", () => {
    const h = fakeHomes({ here: false, home: MINI });
    const t = fakeHost({ homes: h.homes });
    const local = createSimulatorLocal(t.host);
    const held = { e: 1, open: true, grow: 1, snap: true } as NonNullable<ObjectContext["held"]>;
    const { G } = recordOf(boundTo(PRO), local, { held });
    expect(G.held).not.toBe(true);
    const press: HeldEvent = {
      type: "pointer",
      phase: "down",
      x: 0,
      y: 0,
      part: "act",
      button: 0,
      buttons: 1,
      count: 1,
    };
    local.held?.(1 as Entity, [press, { ...press, phase: "up" }]);
    expect(local.acts).toBe(0);
    const readout = simulatorOpening().readout as (c: unknown) => string | undefined;
    expect(readout({ props: () => boundTo(PRO), entity: 1, local })).toBeUndefined();
  });

  it("a face it held while it lived here is let go once it lives elsewhere (a claim that lost late), and the desk remakes it when its home moves", () => {
    const h = fakeHomes({ here: true, kept: { binding: BOUND } });
    const t = fakeHost({ homes: h.homes });
    const local = createSimulatorLocal(t.host);
    recordOf({ model: PRO }, local);
    expect(t.opened).toHaveLength(1);
    h.move({ here: false, home: MINI });
    expect(t.n.remake).toContain(1);
    const { r } = recordOf({ model: PRO }, local);
    expect([...t.faces.values()][0]?.closed()).toBe(1);
    expect(r.live).toBeUndefined();
    local.dispose?.();
    expect(h.listeners.size).toBe(0);
  });

  it("its still's words are committed under the key its record asks (the playground's covered state, lent the homes)", async () => {
    const t = fakeHost({ homes: fakeHomes({ here: false, home: COVERED_HOME }).homes });
    const { r } = recordOf({}, createSimulatorLocal(t.host));
    // no raster lent (a Node still): the committed words that say exactly these
    expect(r.notice?.key).toMatch(/^readout\|/);
  });
});

// WO mend C4 (2026-11-30). The desk draws a removed object through the fade of its delete: its kind's record runs each
// frame of it with the props of its last record, and its `forget` comes when the fade ends. The document keys a removed
// object no longer, so its home cannot be asked: from WO-5 a removed phone read as its board's own (no binding) and let
// go of its device's face at the fade's first frame.
describe("WO mend C4 — a phone removed from the board, through the fade of its delete", () => {
  const KEY = "13918995204487956201-1";

  it("keeps its device's face to the fade's end: keyed no longer, it reads what it was last told, and forget alone closes it", () => {
    const keys: Record<number, string> = { 1: KEY };
    const t = fakeHost({ homes: fakeHomes({ here: true, kept: { binding: BOUND } }).homes, keys });
    const local = createSimulatorLocal(t.host);
    recordOf({ model: PRO }, local);
    expect(t.opened).toHaveLength(1);
    // removed: no key answers, and the board's props carry no binding
    delete keys[1];
    const { r } = recordOf({ model: PRO }, local);
    expect([...t.faces.values()][0]?.closed()).toBe(0);
    expect(t.opened).toHaveLength(1);
    expect(r.live?.face).toBeDefined();
    local.forget?.(1 as Entity);
    expect([...t.faces.values()][0]?.closed()).toBe(1);
  });

  it("one that lived elsewhere stays covered through its fade: a board that carries a binding opens nothing", () => {
    const keys: Record<number, string> = { 1: KEY };
    const t = fakeHost({
      words: fakeWords().raster,
      homes: fakeHomes({ here: false, home: MINI }).homes,
      keys,
    });
    const local = createSimulatorLocal(t.host);
    expect(recordOf(boundTo(PRO), local).r.notice).toBeDefined();
    delete keys[1];
    const { r } = recordOf(boundTo(PRO), local);
    expect(t.opened).toEqual([]);
    expect(r.live).toBeUndefined();
    expect(r.screen).toEqual(SCREEN_OFF);
    // its readout stays over it: read as its board's own it had none (a face opens by a key, so none opened either way)
    expect(r.notice).toBeDefined();
  });

  it("forgotten, nothing is remembered: keyed again it is asked afresh", () => {
    const keys: Record<number, string> = { 1: KEY };
    const h = fakeHomes({ here: true, kept: { binding: BOUND } });
    const t = fakeHost({ homes: h.homes, keys });
    const local = createSimulatorLocal(t.host);
    recordOf({ model: PRO }, local);
    delete keys[1];
    local.forget?.(1 as Entity);
    h.move({ here: false, home: MINI });
    keys[1] = KEY;
    const { r } = recordOf({ model: PRO }, local);
    expect(t.opened).toHaveLength(1);
    expect(r.live).toBeUndefined();
    expect(r.screen).toEqual(SCREEN_OFF);
  });
});

// WO mend C6 (2026-11-30). A removed phone reads "here" with what it kept through its delete's fade (C4). Nothing of it is
// written: it answered "board" (its caller writes the board's cell, of an entity the store no longer holds); it answers
// as a phone that is away.
describe("WO mend C6 — nothing of a removed phone is written", () => {
  const KEY = "13918995204487956201-1";

  it("keyed no longer, with something kept: `keeping` says away and `keep` refuses, and the store is asked nothing", () => {
    const keys: Record<number, string> = { 1: KEY };
    const h = fakeHomes({ here: true, kept: { binding: BOUND } });
    const local = createSimulatorLocal(fakeHost({ homes: h.homes, keys }).host);
    recordOf({ model: PRO }, local);
    expect(local.keeping(1)).toBe("store");
    delete keys[1];
    expect(local.keeping(1)).toBe("away");
    expect(local.keep(1, { binding: BOUND })).toBe("refused");
    expect(h.written).toEqual([]);
  });

  it("a keyed phone keeps as before, and an entity that was never keyed is its board's, as before", () => {
    const keys: Record<number, string> = { 1: KEY };
    const h = fakeHomes({ here: true, kept: {} });
    const local = createSimulatorLocal(fakeHost({ homes: h.homes, keys }).host);
    expect(local.keep(1, { binding: BOUND })).toBe("kept");
    expect(h.written).toEqual([{ key: KEY, patch: { binding: BOUND } }]);
    expect(local.keeping(2)).toBe("board");
    expect(local.keep(2, { binding: BOUND })).toBe("board");
  });
});
