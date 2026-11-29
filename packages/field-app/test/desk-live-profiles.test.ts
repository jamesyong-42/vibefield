// BP-S4 (2026-11-28; DESIGN.md §8 "A pane's browser profile"; BP-D10 A; finding 1) — A PERSON'S PANE OPENS IN ITS OWN
// BROWSER PROFILE. The desk's LIVE service reads the pane's profile at the face's open (its pool entry and its reuse key are
// that profile's: Default keeps the key alone, as every pane had it) and again at each mint of a person's page, where a
// profile it may not open in is NAMED on the face and nothing is minted. A switch is a new face of the new profile: a new
// pool entry and a new reuse key (so main mints a new surface), and the page the switch left is let go at once, so even a
// switch back inside the pool's grace never re-holds it. A run's pane keeps its run's own session, whatever its profile.
import { liveBrowserFailure } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import type { PaneProfileReading } from "../src/surfaces/live/desk-live";
import { pageEntryOf, pageReuseKeyOf } from "../src/surfaces/live/desk-live";
import {
  DOC,
  fakePresentation,
  HELD,
  KEY,
  PAGE,
  SEEN,
  setup,
  stage,
  stillOf,
} from "./desk-live-fixture";

const WORK = "p-work0000000000000000";
const HOME = "p-home0000000000000000";
const listed = (ref: string): PaneProfileReading => ({ is: "listed", ref });
const DEFAULT: PaneProfileReading = { is: "default" };

/** The service with a pane's profile in the row's hand (and the list's moves told when the row says). */
function profiled(first: PaneProfileReading = listed(WORK)) {
  const reading = { now: first };
  const told = new Set<() => void>();
  const t = setup({
    profileOf: () => reading.now,
    onProfiles: (fn) => {
      told.add(fn);
      return () => told.delete(fn);
    },
  });
  const moved = (next: PaneProfileReading): void => {
    reading.now = next;
    for (const fn of [...told]) fn();
  };
  return { ...t, reading, moved, told };
}

/** The mint of a handle's page, as the pool asks it; what the window's client was sent for it. */
async function mintOf(t: ReturnType<typeof setup>, at: number) {
  const before = t.requests.length;
  const grant = await t.handles[at]?.opts.tickets.mint();
  return { grant, sent: t.requests.slice(before) };
}

describe("BP-S4 — a person's pane opens in its own browser profile", () => {
  it("a named profile's page: its pool entry `desk:<key>~<profile>`, its reuse key `<key>:<profile>`, its persistent profile the pane's", async () => {
    const t = profiled(listed(WORK));
    t.live.open(KEY, PAGE, () => {});
    expect(t.handles[0]?.key).toBe(`desk:${KEY}~${WORK}`);
    const { sent } = await mintOf(t, 0);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.params).toMatchObject({
      reuseKey: `${KEY}:${WORK}`,
      source: { kind: "browser", profile: { mode: "persistent", ref: WORK } },
    });
  });

  it("the desk's existing panes re-attach unchanged: Default keeps the key alone, as its pool entry and its reuse key", async () => {
    expect(pageEntryOf(KEY, "desk")).toBe(KEY);
    expect(pageReuseKeyOf(KEY, "desk")).toBe(KEY);
    for (const t of [setup(), profiled(DEFAULT)]) {
      t.live.open(KEY, PAGE, () => {});
      expect(t.handles[0]?.key).toBe(`desk:${KEY}`);
      const { sent } = await mintOf(t, 0);
      expect(sent[0]?.params).toMatchObject({
        reuseKey: KEY,
        source: { profile: { mode: "persistent", ref: "desk" } },
      });
    }
  });

  it("a SWITCH gives a new surface: another entry and another reuse key, and the grace-kept page it left is never re-held", async () => {
    const t = profiled(DEFAULT);
    const inDesk = t.live.open(KEY, PAGE, () => {});
    t.handles[0]?.set({ status: "live", presentation: fakePresentation() as never });
    const desk = await mintOf(t, 0);
    // switched: its kind closes the face (the pool's grace would keep its page a minute) and opens one of the new profile
    inDesk.close();
    t.reading.now = listed(WORK);
    t.live.open(KEY, PAGE, () => {});
    const inWork = t.handles.at(-1);
    expect(inWork?.key).toBe(`desk:${KEY}~${WORK}`);
    // a new lane, attaching: nothing of the Default page is re-held as this one's
    expect(inWork?.status).toBe("attaching");
    // and the page it left is let go at once, inside its grace
    expect(t.dropped).toEqual([`desk:${KEY}`]);
    const work = await mintOf(t, t.handles.length - 1);
    expect(work.sent[0]?.params).toMatchObject({
      reuseKey: `${KEY}:${WORK}`,
      source: { profile: { mode: "persistent", ref: WORK } },
    });
    expect(desk.sent[0]?.params).toMatchObject({ reuseKey: KEY });
  });

  it("a switch back inside the grace never re-holds the page it left (the pool's own keys)", async () => {
    const t = profiled(DEFAULT);
    const inDesk = t.live.open(KEY, PAGE, () => {});
    t.handles[0]?.set({ status: "live", presentation: fakePresentation() as never });
    inDesk.close();
    t.reading.now = listed(WORK);
    const inWork = t.live.open(KEY, PAGE, () => {});
    t.handles.at(-1)?.set({ status: "live", presentation: fakePresentation() as never });
    inWork.close();
    t.reading.now = DEFAULT;
    t.live.open(KEY, PAGE, () => {});
    const back = t.handles.at(-1);
    expect(back?.key).toBe(`desk:${KEY}`);
    // the Default page was let go at the first switch: this handle attaches anew, as a fresh mint does
    expect(back?.status).toBe("attaching");
    expect(t.dropped).toEqual([`desk:${KEY}`, `desk:${KEY}~${WORK}`]);
  });

  it("only the pane's own pages are let go, and never one somebody holds: another pane's, and another profile still held, stand", () => {
    const t = profiled(DEFAULT);
    const other = "13918995204487956201-2";
    t.live.open(other, PAGE, () => {});
    t.reading.now = listed(HOME);
    t.live.open(KEY, PAGE, () => {});
    expect(t.dropped).toEqual([]);
    expect(t.handles.map((h) => h.key)).toEqual([`desk:${other}`, `desk:${KEY}~${HOME}`]);
  });

  it("a RELOAD binds again: the next mount's face of the same profile asks the same entry and the same reuse key", async () => {
    const t = profiled(listed(WORK));
    t.live.open(KEY, PAGE, () => {});
    const before = await mintOf(t, 0);
    t.live.dispose();
    const again = profiled(listed(WORK));
    again.live.open(KEY, PAGE, () => {});
    expect(again.handles[0]?.key).toBe(`desk:${KEY}~${WORK}`);
    const after = await mintOf(again, 0);
    expect(after.sent[0]?.params).toEqual(before.sent[0]?.params);
  });

  it("a run's pane keeps its run's own session whatever its profile says, and never wears a profile's failure", async () => {
    const run = "01JA7RUNAAAAAAAAAAAAAAAAAA";
    const t = setup({
      profileOf: () => ({ is: "failed", ref: WORK, why: "removed" }),
      runOf: () => ({ is: "run", run }),
    });
    const face = t.live.open(KEY, PAGE, () => {});
    const { sent } = await mintOf(t, 0);
    expect(sent[0]?.params).toMatchObject({
      source: { profile: { mode: "memory", ref: `run:${run}` } },
    });
    expect(face.state().is).not.toBe("failed");
  });
});

describe("BP-S4 — a profile it may not open in is NAMED before any mint", () => {
  for (const [why, word] of [
    ["removed", "profile-removed"],
    ["unknown", "profile-unknown"],
    ["unreadable", "profiles-unreadable"],
  ] as const) {
    it(`${why}: the face says \`${word}\`, with nothing to try, and the window's client is sent nothing`, async () => {
      const t = profiled({ is: "failed", ref: WORK, why });
      const face = t.live.open(KEY, PAGE, () => {});
      await expect(t.handles[0]?.opts.tickets.mint()).rejects.toThrow(/nothing is minted/);
      expect(t.requests).toEqual([]);
      t.handles[0]?.set({ status: "lost", error: new Error("mint refused") });
      const state = face.state();
      expect(state.is).toBe("failed");
      expect(liveBrowserFailure((state as { reason: string }).reason)).toBe(word);
      expect((state as { retry?: unknown }).retry).toBeUndefined();
    });
  }

  it("a pane whose profile was deleted, after a reload, is named at its first mint: never minted, never refused by main, never `lost`", async () => {
    const t = profiled({ is: "failed", ref: WORK, why: "removed" });
    const face = t.live.open(KEY, PAGE, () => {});
    expect(t.handles[0]?.key).toBe(`desk:${KEY}~${WORK}`);
    await t.handles[0]?.opts.tickets.mint().catch(() => undefined);
    t.handles[0]?.set({ status: "lost", error: new Error("mint refused") });
    expect(t.requests).toEqual([]);
    expect(face.state()).toEqual({ is: "failed", reason: "profile-removed" });
  });

  it("waiting on the list: nothing minted and nothing said (it is starting); the list heard, its page is minted", async () => {
    const t = profiled({ is: "waiting", ref: WORK });
    const face = t.live.open(KEY, PAGE, () => {});
    await t.handles[0]?.opts.tickets.mint().catch(() => undefined);
    t.handles[0]?.set({ status: "lost", error: new Error("mint refused") });
    expect(t.requests).toEqual([]);
    expect(face.state()).toEqual({ is: "starting" });
    t.moved(listed(WORK));
    expect(t.handles[0]?.retried).toBe(1);
    const { sent } = await mintOf(t, 0);
    expect(sent[0]?.params).toMatchObject({ reuseKey: `${KEY}:${WORK}` });
  });

  it("a list that can't be read: named, and its page opens by itself once the list reads", async () => {
    const t = profiled({ is: "failed", ref: WORK, why: "unreadable" });
    const arrived: number[] = [];
    const face = t.live.open(KEY, PAGE, () => arrived.push(1));
    await t.handles[0]?.opts.tickets.mint().catch(() => undefined);
    t.handles[0]?.set({ status: "lost", error: new Error("mint refused") });
    expect(liveBrowserFailure((face.state() as { reason: string }).reason)).toBe(
      "profiles-unreadable",
    );
    // still unreadable: nothing moves, nothing is asked again
    t.moved({ is: "failed", ref: WORK, why: "unreadable" });
    expect(t.handles[0]?.retried).toBe(0);
    const told = arrived.length;
    t.moved(listed(WORK));
    expect(t.handles[0]?.retried).toBe(1);
    expect(arrived.length).toBeGreaterThan(told);
    // the pool's retry attaches its lane anew: the face is starting, its mint the profile's
    t.handles[0]?.set({ status: "attaching", error: null });
    expect(face.state()).toEqual({ is: "starting" });
    const { sent } = await mintOf(t, 0);
    expect(sent[0]?.params).toMatchObject({ reuseKey: `${KEY}:${WORK}` });
  });

  it("a pane whose props can't be read here names no profile: no face is opened for it, never one in a guessed profile", () => {
    const t = profiled({ is: "waiting", ref: "" });
    const face = t.live.open(KEY, PAGE, () => {});
    expect(t.handles).toEqual([]);
    expect(face.state().is).toBe("failed");
    expect(liveBrowserFailure((face.state() as { reason: string }).reason)).toBe("may-not");
  });

  it("a deleted profile stays named when the list moves: another profile is the person's to choose (no mint)", async () => {
    const t = profiled({ is: "failed", ref: WORK, why: "removed" });
    t.live.open(KEY, PAGE, () => {});
    await t.handles[0]?.opts.tickets.mint().catch(() => undefined);
    t.moved({ is: "failed", ref: WORK, why: "removed" });
    expect(t.handles[0]?.retried).toBe(0);
    expect(t.requests).toEqual([]);
  });
});

describe("BP-S4 — the still's header carries the profile", () => {
  it("a still taken of a page in a named profile is filed with that profile; one in Default with none, as before", async () => {
    for (const [profile, said] of [
      [listed(WORK), WORK],
      [DEFAULT, undefined],
    ] as const) {
      const s = stage({ profileOf: () => profile });
      const { face, frame } = s.open();
      face.demand(HELD);
      frame();
      face.demand(SEEN);
      await s.live.settled();
      expect(s.shelf.stills.keep).toHaveBeenCalledTimes(1);
      const kept = s.shelf.stills.keep.mock.calls[0]?.[2];
      expect(kept?.profile).toBe(said);
    }
  });

  it("a still of another profile is never shown as this one's; one kept before profiles is shown only in Default", async () => {
    for (const [profile, kept, shown] of [
      [listed(WORK), stillOf({ profile: HOME }), false],
      [listed(WORK), stillOf({ profile: WORK }), true],
      [listed(WORK), stillOf(), false],
      [DEFAULT, stillOf(), true],
      [DEFAULT, stillOf({ profile: WORK }), false],
    ] as const) {
      const s = stage({ profileOf: () => profile });
      s.shelf.shelf.set(`${DOC}/${KEY}`, kept);
      s.open(KEY, false);
      await s.live.settled();
      expect(
        s.shelf.decodeStill.mock.calls.length > 0,
        JSON.stringify([profile, kept.profile]),
      ).toBe(shown);
    }
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §9, Delete…'s ask: "This deletes Work and what its sites stored on this Mac") — A DELETED
// PROFILE'S PHOTOGRAPHS GO WITH IT: a pane whose profile was deleted forgets its still off the shelf and shows none under
// its notice — whether main ended its page (its closing summary) or the pane names a removed profile at its open.
describe("BP mend 3 — a delete forgets the profile's stills", () => {
  it("a pane that names a deleted profile forgets its still and never shows it (its notice over the film)", async () => {
    const s = stage({ profileOf: () => ({ is: "failed", ref: WORK, why: "removed" }) });
    s.shelf.shelf.set(`${DOC}/${KEY}`, stillOf({ profile: WORK }));
    s.open(KEY, false);
    await s.live.settled();
    expect(s.shelf.decodeStill).not.toHaveBeenCalled();
    expect(s.shelf.stills.forget).toHaveBeenCalledWith(DOC, KEY);
    expect(s.shelf.shelf.has(`${DOC}/${KEY}`)).toBe(false);
  });

  it("BP mend 4 (Q5): a pane whose profile this Mac no longer lists (its id let go after the sweep) forgets its still too", async () => {
    const s = stage({ profileOf: () => ({ is: "failed", ref: WORK, why: "unknown" }) });
    s.shelf.shelf.set(`${DOC}/${KEY}`, stillOf({ profile: WORK }));
    s.open(KEY, false);
    await s.live.settled();
    expect(s.shelf.decodeStill).not.toHaveBeenCalled();
    expect(s.shelf.stills.forget).toHaveBeenCalledWith(DOC, KEY);
    expect(s.shelf.shelf.has(`${DOC}/${KEY}`)).toBe(false);
  });

  it("a page main ended because its profile was deleted forgets its still, and none is shown under its notice", async () => {
    const s = stage({ profileOf: () => listed(WORK) });
    const { face, frame, handle, presentation } = s.open();
    face.demand(HELD);
    frame();
    face.demand(SEEN);
    await s.live.settled();
    expect(s.shelf.shelf.has(`${DOC}/${KEY}`)).toBe(true);
    const decoded = s.shelf.decodeStill.mock.calls.length;
    // main's closing summary: the page ended because its profile was deleted (contracts' `profile-removed`)
    (presentation as { summary: unknown }).summary = {
      ...presentation.summary,
      state: "closed",
      error: { code: "profile-removed", message: "its browser profile was deleted" },
    };
    handle?.set({ status: "lost", presentation: null, browser: null, error: new Error("closed") });
    await s.live.settled();
    expect(face.state()).toEqual({ is: "failed", reason: "profile-removed" });
    expect(s.shelf.stills.forget).toHaveBeenCalledWith(DOC, KEY);
    expect(s.shelf.shelf.has(`${DOC}/${KEY}`)).toBe(false);
    expect(s.shelf.decodeStill.mock.calls.length).toBe(decoded);
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §8 "A switch": "opens the same address fresh in the other profile") — A SWITCH NEVER
// RE-HOLDS THE PAGE IT LEFT, even at the live-page cap: there the face's close plans again at once, and the left page,
// wanted for its slot, is put to rest by a lane of the service's own — held, so the switch's let-go skipped it, and a
// switch back inside the grace found the old page (its history, what was typed). It is let go once its rest ends.
describe("BP mend 3 — a switch at the cap never re-holds the page it left", () => {
  it("the page a switch left, rested for its slot, is let go once its rest ends; switching back mints anew", async () => {
    const reading = { now: DEFAULT as PaneProfileReading };
    const s = stage({ profileOf: () => reading.now });
    s.live.cap(2);
    const a = s.open(KEY, true, "created");
    const b = s.open("b", true, "created");
    a.face.demand(SEEN);
    b.face.demand(SEEN);
    await s.pump();
    const c = s.open("c", true, "created");
    c.face.demand(SEEN);
    await s.pump();
    // the switch: the kind closes the Default face (the cap rests its page for c's slot) and opens one of Work
    a.face.close();
    reading.now = listed(WORK);
    const w = s.open(KEY, true, "created");
    w.face.demand(SEEN);
    await s.pump();
    await s.pump();
    // the pool let the left page go (the window's pool then mints anew for the key: no grace-kept page to re-hold)
    expect(s.dropped).toEqual([`desk:${KEY}`]);
    // and its rest is over: nothing of it is held, by a lane or by the service's own
    const left = s.handles.filter((h) => h.key === `desk:${KEY}`);
    expect(left.every((h) => h.released > 0)).toBe(true);
  });
});

// BP mend 4 (2026-11-29; H4) — A SWITCH FIELDD REFUSES KEEPS THE PAGE IT LEFT. The switch's write reads as kept at once
// (the homes' write in flight), so the kind closes the face it stood in and opens one of the new profile at once; that
// open let the page it left go, and when fieldd refused, the face of the profile it never left minted a fresh page: its
// history and whatever was typed into it gone. The page is held until fieldd's word (`holdLeft`).
describe("BP mend 4 — a switch fieldd refuses keeps the page it left", () => {
  it("held while the switch is in flight; refused, the face of the profile it never left re-holds the page", () => {
    const t = profiled(DEFAULT);
    const inDesk = t.live.open(KEY, PAGE, () => {});
    t.handles[0]?.set({ status: "live", presentation: fakePresentation() as never });
    const release = t.live.holdLeft(KEY);
    inDesk.close();
    t.reading.now = listed(WORK);
    const inWork = t.live.open(KEY, PAGE, () => {});
    // the page it left is not let go while the switch is in flight
    expect(t.dropped).toEqual([]);
    // fieldd refused: the pane reads Default again, and its kind opens a face of it
    release(false);
    expect(t.dropped).toEqual([]);
    inWork.close();
    t.reading.now = DEFAULT;
    t.live.open(KEY, PAGE, () => {});
    const back = t.handles.at(-1);
    expect(back?.key).toBe(`desk:${KEY}`);
    // the page it left, re-held as it stood (a fresh mint would attach anew)
    expect(back?.status).toBe("live");
    expect(t.dropped).toEqual([`desk:${KEY}~${WORK}`]);
  });

  it("kept: the page it left is let go then, as a switch lets one go", () => {
    const t = profiled(DEFAULT);
    const inDesk = t.live.open(KEY, PAGE, () => {});
    t.handles[0]?.set({ status: "live", presentation: fakePresentation() as never });
    const release = t.live.holdLeft(KEY);
    inDesk.close();
    t.reading.now = listed(WORK);
    t.live.open(KEY, PAGE, () => {});
    expect(t.dropped).toEqual([]);
    release(true);
    expect(t.dropped).toEqual([`desk:${KEY}`]);
    // a second word changes nothing
    release(false);
    expect(t.dropped).toEqual([`desk:${KEY}`]);
  });
});

// BP mend 4 (2026-11-29; Q12) — A SWITCH BACK DURING THE REST NEVER RE-HOLDS THE OLD PAGE. At the cap the page a switch
// left is put to rest by a lane of the service's own and let go once the rest ends; a switch back before that attached
// to the entry the rest lane held, so when the rest ended a lane held it and nothing was dropped. The rest ends at the
// switch back's open now, and the page is let go before the face asks its entry.
describe("BP mend 4 — a switch back during the rest never re-holds the old page", () => {
  it("the left page being rested is let go at the switch back's open; the face mints anew", async () => {
    const reading = { now: DEFAULT as PaneProfileReading };
    const s = stage({ profileOf: () => reading.now });
    s.live.cap(2);
    const a = s.open(KEY, true, "created");
    const b = s.open("b", true, "created");
    a.face.demand(SEEN);
    b.face.demand(SEEN);
    await s.pump();
    const c = s.open("c", true, "created");
    c.face.demand(SEEN);
    await s.pump();
    // the switch: the Default face closes (the cap rests its page for c's slot) and one of Work opens
    a.face.close();
    reading.now = listed(WORK);
    const w = s.open(KEY, true, "created");
    w.face.demand(SEEN);
    // and straight back, before the rest has ended
    w.face.close();
    reading.now = DEFAULT;
    const back = s.open(KEY, true, "created");
    back.face.demand(SEEN);
    await s.pump();
    await s.pump();
    // the Default page was let go, its rest over, before the face asked its entry: the face holds a new page
    expect(s.dropped).toEqual([`desk:${KEY}~${WORK}`, `desk:${KEY}`]);
    const ofKey = s.handles.filter((h) => h.key === `desk:${KEY}`);
    expect(ofKey.slice(0, -1).every((h) => h.released > 0)).toBe(true);
  });
});
