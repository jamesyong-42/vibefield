// WO mend B2 (2026-11-28) — the desk room and the agent's undo, where the window says an object lives elsewhere or
// that where it lives is not settled yet. Against a real DeskObjects and a scripted window (desk-fixtures.ts).
//  - A read a fieldd that has not heard where its object lives asks the window, which answers `unavailable` (where it
//    lives is not settled there yet): the row held quiet is never shown, and goes, as for `elsewhere`.
//  - A one-at-a-time kind's lease, claimed before the window was asked, goes with an `elsewhere` refusal.
//  - An agent's undo the window refuses as `elsewhere` can never come good from this desktop: it is dropped, and the
//    next one back is on offer.
import type { ObjectIntent } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { createDeskVerbs, type DeskVerbs } from "../src/tool-plane/rooms/desk/verbs";
import { type Answer, cleanupWorlds, type DeskWorld, ordinaryWindow, world } from "./desk-fixtures";

afterEach(() => {
  cleanupWorlds();
});

const A = { runtimeRunId: "run-a" };

function room(h: DeskWorld, respond: (i: ObjectIntent) => Answer | undefined = ordinaryWindow) {
  const verbs: DeskVerbs = createDeskVerbs({ objects: h.desk });
  const win = h.window(respond);
  return { verbs, win };
}

const LIVES_ON = {
  device: "local-5d0a3c1e-8f2b-4c6d-9e7a-1b2c3d4e5f60",
  name: "Studio Mac",
  online: true,
};
const ELSEWHERE = {
  ok: false,
  fact: "elsewhere",
  text: "That object lives on Studio Mac, and only that desktop works it.",
  livesOn: LIVES_ON,
} as Answer;
const SETTLING: Answer = {
  ok: false,
  fact: "unavailable",
  text: "Where that object lives is not settled on this desktop yet, so it is not worked here now. Try it again in a moment.",
};

/** Every state the presence feed showed for `ref`, as it changed. */
function shownOn(
  h: DeskWorld,
  ref: string,
): { readonly shown: string[]; readonly off: () => void } {
  const shown: string[] = [];
  const off = h.desk.presence.onChange(() => {
    for (const object of h.desk.presence.snapshot().objects)
      if (object.ref === ref) for (const agent of object.agents) shown.push(agent.state);
  });
  return { shown, off };
}

describe("a fieldd that has not heard where an object lives (WO mend B2)", () => {
  it("keeps a quiet row unseen when the window says where it lives is not settled, and lets it go", async () => {
    const h = world();
    const { verbs } = room(h, (intent) =>
      intent.op === "read" ? SETTLING : ordinaryWindow(intent),
    );
    const ref = h.refOf("k1", "desk.note");
    h.desk.hand(ref, "run-a");
    const feed = shownOn(h, ref);
    const refused = await verbs
      .object_read(A, { ref, tool: "read_text" })
      .catch((err: unknown) => err);
    expect(refused).toMatchObject({ details: { fact: "unavailable" } });
    expect(feed.shown).toEqual([]);
    expect(h.desk.presence.agentsOn(ref)).toEqual([]);
    expect(h.desk.presence.runsOn(ref)).toEqual([]);
    feed.off();
  });

  it("lets a one-at-a-time kind's lease go with an elsewhere refusal", async () => {
    const h = world();
    const { verbs } = room(h, (intent) =>
      intent.op === "act" ? ELSEWHERE : ordinaryWindow(intent),
    );
    const ref = h.refOf("p1", "vibefield.page");
    h.desk.hand(ref, "run-a");
    const refused = await verbs
      .object_act(A, { doing: "Click", ref, tool: "click", input: {} })
      .catch((err: unknown) => err);
    expect(refused).toMatchObject({ details: { fact: "elsewhere", livesOn: LIVES_ON } });
    expect(h.desk.presence.holderOf(ref)).toBeUndefined();
    expect(h.desk.presence.runsOn(ref)).toEqual([]);
  });
});

describe("an agent's undo the window refuses as elsewhere (WO mend B2)", () => {
  it("is dropped, never offered again, and the next one back is on offer", async () => {
    const h = world();
    let n = 0;
    const { verbs } = room(h, (intent) => {
      if (intent.op === "act") {
        n += 1;
        return { ok: true, value: {}, inverse: { was: n }, changed: `Change ${n}` };
      }
      if (intent.op === "undo") return ELSEWHERE;
      return ordinaryWindow(intent);
    });
    const ref = h.refOf("k1", "desk.note");
    h.desk.hand(ref, "run-a");
    await verbs.object_act(A, { doing: "One", ref, tool: "write_text", input: { text: "a" } });
    await verbs.object_act(A, { doing: "Two", ref, tool: "write_text", input: { text: "b" } });
    await expect(h.desk.undoAgent(ref, "run-a")).resolves.toEqual({
      undone: false,
      reason: ELSEWHERE.ok === false ? ELSEWHERE.text : "",
    });
    const rows = h.desk.presence.snapshot().objects.find((o) => o.ref === ref)?.agents ?? [];
    expect(rows[0]?.lastChange).toEqual({ label: "Change 1" });
  });
});
