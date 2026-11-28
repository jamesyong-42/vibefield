// @vitest-environment node
// WO-4 (2026-11-27) — AN AGENT AND AN OBJECT THAT LIVES ON ANOTHER DESKTOP. The window's applier answers the board's list
// with where such an object lives (`livesOn`, the desktop as the roster names it), answers an open with it so fieldd
// refuses the open there, and refuses the object's own read and act tools with the fact `elsewhere`: only the desktop it
// lives on works it (DESIGN.md §8, "Agents"). An object that lives here, and a kind that lives everywhere, are worked as
// before. Real engines and documents (the homes fixture's two desktops); the roster a fed one.
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import {
  IntentListValue,
  IntentOpenValue,
  type ObjectIntent,
  type ObjectIntentAnswer,
} from "@vibefield/contracts";
import type { AgentHalf } from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { createDeskApplier } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { createHomeRoster } from "../src/field/desk/homes/home-roster";
import { publishHomes } from "../src/field/desk/homes/homes";
import {
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
} from "./desk-homes-fixture";

const BASE = { run: "run-1", handle: "claude·2", expiresAt: Number.MAX_SAFE_INTEGER };
let serial = 0;
const intent = (rest: Record<string, unknown>): ObjectIntent => {
  serial += 1;
  return { intent: `i${serial}`, ...BASE, ...rest } as ObjectIntent;
};
type Ok = Extract<ObjectIntentAnswer, { ok: true }>;

/** A kind's agent half for every type: one read and one act, each saying it ran. */
const ran: string[] = [];
const HALF: AgentHalf = {
  summary: () => ({ shown: true }),
  read: {
    look: () => {
      ran.push("look");
      return { seen: true };
    },
  },
  act: {
    go: () => {
      ran.push("go");
      return { value: "went" };
    },
  },
} as unknown as AgentHalf;

const mountOf = (d: Desktop): MountedDesk =>
  ({
    engine: d.ce,
    handle: {} as never,
    generation: 1,
    mount: 0,
    theme: "light",
    docId: DOC,
  }) as MountedDesk;

const row = (localDeviceId: string, name: string, online = true) => ({
  deviceId: `node-${name}`,
  localDeviceId,
  name,
  self: false,
  online,
  lastSeenAt: 1,
});

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
  ran.length = 0;
});

/** a made the pane (it lives on a); b shows the board, with a note of its own (it lives everywhere). */
async function board() {
  const a = desktop("a");
  const b = desktop("b", a.session.exportEnvelope(1));
  opened.push(a, b);
  const net = link([a, b]);
  a.start();
  b.start();
  await net.settleDown();
  iceMakes(a, PANE);
  iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
  await net.settleDown();
  const [pane] = keysOf(a, PANE);
  const [note] = keysOf(a, NOTE_TYPE);
  if (pane === undefined || note === undefined) throw new Error("the board is not laid");
  const roster = createHomeRoster();
  roster.take([row("local-a", "Studio Mac"), row("local-b", "Mac mini")]);
  /** `d`'s applier, its homes the mounted desk's */
  const applierOn = (d: Desktop, over: ReturnType<typeof createHomeRoster> = roster) => {
    offs.push(publishHomes(d.homes));
    return createDeskApplier(mountOf(d), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
      roster: over,
    });
  };
  return { a, b, pane, note, roster, applierOn };
}

describe("an agent and an object that lives on another desktop (WO-4)", () => {
  it("lists it with the desktop it lives on, as the roster names it; what lives here says none", async () => {
    const t = await board();
    const answer = t.applierOn(t.b).apply(intent({ op: "list" }));
    expect(answer.ok).toBe(true);
    const value = IntentListValue.parse((answer as Ok).value);
    const byKey = new Map(value.objects.map((o) => [o.key, o]));
    expect(byKey.get(t.pane)?.livesOn).toEqual({
      device: "local-a",
      name: "Studio Mac",
      online: true,
    });
    expect(byKey.get(t.note)).toBeDefined();
    expect(byKey.get(t.note)?.livesOn).toBeUndefined();
    // where it lives, it says none
    const here = IntentListValue.parse(
      (t.applierOn(t.a).apply(intent({ op: "list" })) as Ok).value,
    );
    expect(here.objects.find((o) => o.key === t.pane)?.livesOn).toBeUndefined();
  });

  it("answers its open with where it lives, so fieldd refuses the open there", async () => {
    const t = await board();
    const answer = t.applierOn(t.b).apply(intent({ op: "open", key: t.pane }));
    expect(answer.ok).toBe(true);
    const value = IntentOpenValue.parse((answer as Ok).value);
    expect(value.livesOn).toEqual({ device: "local-a", name: "Studio Mac", online: true });
    const note = IntentOpenValue.parse(
      (t.applierOn(t.b).apply(intent({ op: "open", key: t.note })) as Ok).value,
    );
    expect(note.livesOn).toBeUndefined();
  });

  it("refuses its read and act tools with the fact elsewhere, naming the desktop, and runs neither", async () => {
    const t = await board();
    const applier = t.applierOn(t.b);
    const read = applier.apply(intent({ op: "read", key: t.pane, tool: "look", input: {} }));
    expect(read).toMatchObject({ ok: false, fact: "elsewhere" });
    expect((read as { text: string }).text).toContain("Studio Mac");
    const act = applier.apply(
      intent({ op: "act", key: t.pane, tool: "go", input: {}, doing: "going" }),
    );
    expect(act).toMatchObject({ ok: false, fact: "elsewhere" });
    expect(ran).toEqual([]);
    // a kind that lives everywhere is worked here as before
    expect(applier.apply(intent({ op: "read", key: t.note, tool: "look", input: {} })).ok).toBe(
      true,
    );
    expect(ran).toEqual(["look"]);
  });

  it("works it where it lives, as before", async () => {
    const t = await board();
    const applier = t.applierOn(t.a);
    expect(applier.apply(intent({ op: "read", key: t.pane, tool: "look", input: {} })).ok).toBe(
      true,
    );
    expect(
      applier.apply(intent({ op: "act", key: t.pane, tool: "go", input: {}, doing: "going" })).ok,
    ).toBe(true);
    expect(ran).toEqual(["look", "go"]);
  });

  it("says offline while the roster says so, and Another desktop for one it does not name", async () => {
    const t = await board();
    const offline = createHomeRoster();
    offline.take([row("local-a", "Studio Mac", false)]);
    const value = IntentOpenValue.parse(
      (t.applierOn(t.b, offline).apply(intent({ op: "open", key: t.pane })) as Ok).value,
    );
    expect(value.livesOn).toEqual({ device: "local-a", name: "Studio Mac", online: false });
    const refused = t
      .applierOn(t.b, offline)
      .apply(intent({ op: "read", key: t.pane, tool: "look", input: {} }));
    expect((refused as { text: string }).text).toContain("offline");
    const unnamed = IntentOpenValue.parse(
      (t.applierOn(t.b, createHomeRoster()).apply(intent({ op: "open", key: t.pane })) as Ok).value,
    );
    expect(unnamed.livesOn).toEqual({ device: "local-a", name: "Another desktop", online: true });
  });
});

describe("an agent and an object whose home is settling (WO mend A, 2026-11-28, A7)", () => {
  it("answers a typed wait for its reads, acts and open, never ok against its kind's defaults; remove stays the board's", async () => {
    // a pane made before homes: this desktop's claim on it stands its settle
    const c = desktop("c");
    opened.push(c);
    iceMakes(c, PANE);
    const [pane] = keysOf(c, PANE);
    if (pane === undefined) throw new Error("no pane");
    c.start();
    for (let i = 0; i < 3; i += 1) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(c.homes.stateOf(pane)).toBe("settling");
    offs.push(publishHomes(c.homes));
    const applier = createDeskApplier(mountOf(c), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
      roster: createHomeRoster(),
    });
    for (const ask of [
      { op: "read", key: pane, tool: "look", input: {} },
      { op: "act", key: pane, tool: "go", input: {}, doing: "going" },
      { op: "open", key: pane },
    ]) {
      const answer = applier.apply(intent(ask));
      expect(answer, ask.op).toMatchObject({ ok: false, fact: "unavailable" });
      expect((answer as { text: string }).text).toContain("not settled on this desktop yet");
    }
    expect(ran).toEqual([]);
    // the board's own act is anyone's: a remove is taken
    expect(applier.apply(intent({ op: "remove", key: pane })).ok).toBe(true);
  });
});

describe("an agent's undo of a remove puts the object back where it lived (WO mend B, B1)", () => {
  // *Corrected WO mend B2, 2026-11-28:* this row put the object back on a desktop it does not live on, its home whole.
  // It came back there without what it kept (its desktop's store holds that under the old key): a run's pane as a
  // person's. That undo is refused now, naming the desktop, and nothing is put back.
  it("on a desktop where it does not live, is refused with the desktop it lives on, and nothing comes back", async () => {
    const t = await board();
    const applier = t.applierOn(t.b);
    const homeBefore = t.a.homeOf(t.pane);
    t.b.ce.step(16);
    expect(homeBefore?.device).toBe("local-a");
    const removed = applier.apply(intent({ op: "remove", key: t.pane }));
    expect(removed.ok).toBe(true);
    const inverse = (removed as Ok).inverse;
    expect(inverse).toMatchObject({ op: "remove", home: homeBefore });
    // a frame since the last import, as a live desk has (ICE writes nothing while an import's diagnostics wait for one)
    t.b.ce.step(16);
    const undone = applier.apply(intent({ op: "undo", key: t.pane, inverse }));
    expect(undone).toMatchObject({
      ok: false,
      fact: "elsewhere",
      livesOn: { device: "local-a", name: "Studio Mac", online: true },
    });
    expect((undone as { text: string }).text).toContain("Studio Mac");
    expect((undone as { text: string }).text).toContain("left as it is");
    // WO mend B2: the words name the person's ⌘Z only to say it does not reach an agent's change: it does not, here
    expect((undone as { text: string }).text).toContain("⌘Z does not undo an agent's change");
    await microtasks();
    expect(keysOf(t.b, PANE)).toEqual([]);
    expect(t.b.store.sets).toEqual([]);
    t.b.ce.docs.undo();
    await microtasks();
    expect(keysOf(t.b, PANE)).toEqual([]);
  });

  it("where it lives, restores its home too, and what it kept follows it to the new key", async () => {
    const t = await board();
    const applier = t.applierOn(t.a);
    await t.a.homes.keep(t.pane, { url: "https://mail.example/inbox" });
    const homeBefore = t.a.homeOf(t.pane);
    t.a.ce.step(16);
    const removed = applier.apply(intent({ op: "remove", key: t.pane }));
    const inverse = (removed as Ok).inverse;
    const undone = applier.apply(intent({ op: "undo", key: t.pane, inverse }));
    const key = ((undone as Ok).value as { key: string }).key;
    await microtasks();
    expect(t.a.homeOf(key)).toEqual(homeBefore);
    expect(inverse).toMatchObject({ op: "remove", home: homeBefore });
    expect(t.a.homes.stateOf(key)).toBe("here");
    expect(t.a.homes.kept(key)?.props).toMatchObject({ url: "https://mail.example/inbox" });
  });
});

describe("the window's refusal names where it lives (WO mend B, B10)", () => {
  it("carries livesOn on the elsewhere refusal, so fieldd learns it from a read or an act it had not heard of", async () => {
    const t = await board();
    const applier = t.applierOn(t.b);
    const livesOn = { device: "local-a", name: "Studio Mac", online: true };
    const read = applier.apply(intent({ op: "read", key: t.pane, tool: "look", input: {} }));
    expect(read).toMatchObject({ ok: false, fact: "elsewhere", livesOn });
    const act = applier.apply(
      intent({ op: "act", key: t.pane, tool: "go", input: {}, doing: "going" }),
    );
    expect(act).toMatchObject({ ok: false, fact: "elsewhere", livesOn });
  });
});
