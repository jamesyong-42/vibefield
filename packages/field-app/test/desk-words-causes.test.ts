// @vitest-environment node
// WO mend B3, the words by cause (2026-11-28) — EACH REFUSAL SAYS THE FACT THAT HOLDS IN ITS CASE, so a later change
// cannot fold two causes back into one sentence:
//  - a kind's write of a run's address on a person's pane, and of a run's own custody;
//  - a kind's write where the desk's homes have not started, for a key no object on the board has, for an object that
//    lives on another desktop, and for one whose home is settling;
//  - an agent's undo, on a desktop the object does not live on, of a remove and of an act;
//  - an agent's ask while fieldd says the homes are UNAVAILABLE, and while they are only settling.
import type { ObjectIntent, ObjectIntentAnswer } from "@vibefield/contracts";
import type { AgentHalf } from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { createDeskApplier } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import type { HomeDoor } from "../src/field/desk/homes/home-door";
import { createHomeRoster } from "../src/field/desk/homes/home-roster";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes, startDeskHomes } from "../src/field/desk/homes/homes";
import { getRendererLogger, type RendererLogger, setRendererLogger } from "../src/logging";
import {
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

const BASE = { run: "run-1", handle: "claude·2", expiresAt: Number.MAX_SAFE_INTEGER };
let serial = 0;
const intent = (rest: Record<string, unknown>): ObjectIntent => {
  serial += 1;
  return { intent: `c${serial}`, ...BASE, ...rest } as ObjectIntent;
};
type Answer = ObjectIntentAnswer & { text?: string; fact?: string };

const HALF = {
  summary: () => ({}),
  act: { go: () => ({ value: "went" }) },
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
const row = (localDeviceId: string, name: string) => ({
  deviceId: `node-${name}`,
  localDeviceId,
  name,
  self: false,
  online: true,
  lastSeenAt: 1,
});

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
const was = getRendererLogger();
let warned: { event: string; attrs: unknown }[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
  setRendererLogger(was);
});
function keepLog(): void {
  warned = [];
  const logger: RendererLogger = {
    ...was,
    child: () => logger,
    warn: (event, _message, attrs) => void warned.push({ event, attrs }),
  };
  setRendererLogger(logger);
}
const refusedWhy = (): unknown[] =>
  warned
    .filter((w) => w.event === "renderer.desk.kind_keep_refused")
    .map((w) => (w.attrs as { why: string }).why);
const rejectionOf = (p: Promise<void>): Promise<string> =>
  p.then(
    () => "kept",
    (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)),
  );

/** a made the pane (it lives on a); b shows the board */
async function board() {
  const a = desktop("a");
  const b = desktop("b", a.session.exportEnvelope(1));
  opened.push(a, b);
  const net = link([a, b]);
  a.start();
  b.start();
  await net.settleDown();
  iceMakes(a, PANE);
  await net.settleDown();
  const [pane] = keysOf(a, PANE);
  if (pane === undefined) throw new Error("no pane");
  const roster = createHomeRoster();
  roster.take([row("local-a", "Studio Mac"), row("local-b", "Mac mini")]);
  const applierOn = (d: Desktop) => {
    offs.push(publishHomes(d.homes));
    return createDeskApplier(mountOf(d), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
      roster,
    });
  };
  return { a, b, net, pane, applierOn };
}

/** a with a pane laid and its homes started over a fieldd that refuses to say the desktop (A4: its data cannot be kept) */
async function unavailableDesk() {
  const a = desktop("a");
  opened.push(a);
  iceMakes(a, PANE);
  const [pane] = keysOf(a, PANE);
  if (pane === undefined) throw new Error("no pane");
  const details = { service: "objects.home", state: "device-id-not-kept" };
  const door: HomeDoor = {
    ...a.store.door,
    subscribe: () => Promise.reject({ kind: "UNAVAILABLE", retryable: false, details }),
  };
  a.homes = startDeskHomes({
    engine: a.ce,
    docId: DOC,
    door,
    settle: a.settles.settle,
    whereMade: WHERE_MADE,
    now: () => a.clock,
    onStood: () => {},
    onLost: () => {},
  });
  await microtasks();
  offs.push(publishHomes(a.homes));
  return { a, pane, details };
}

/** a pane's remove as the window records it, its home not carried (one removed before homes) */
const REMOVED = { op: "remove", type: PANE, rect: { x: 40, y: 40, w: 640, h: 400 }, props: {} };

describe("a kind's refused write says the fact of its case (WO mend B3, the words by cause)", () => {
  it("a run's address on a person's pane, and a run's own custody, each say their own", async () => {
    const { a, pane } = await board();
    offs.push(publishHomes(a.homes));
    keepLog();
    const view = deskHomesService(a.ce).forKind(PANE);
    expect(
      await rejectionOf(view.setHomeProps(pane, { runAddress: "https://example.com/a" })),
    ).toBe("runAddress is kept only on a pane that names a run");
    expect(await rejectionOf(view.setHomeProps(pane, { agentRun: "run-9" }))).toBe(
      "agentRun is set by VibeField, never by a kind",
    );
    expect(refusedWhy()).toEqual(["not-a-run", "custody"]);
  });

  it("the homes not started, no such object, living on another desktop and settling: four facts, four sentences", async () => {
    const said = new Map<string, string>();
    // the desk's homes have not started (no board id yet, or a harness)
    {
      const a = desktop("a");
      opened.push(a);
      iceMakes(a, PANE);
      const [pane] = keysOf(a, PANE);
      if (pane === undefined) throw new Error("no pane");
      keepLog();
      said.set(
        "not-started",
        await rejectionOf(
          deskHomesService(a.ce).forKind(PANE).setHomeProps(pane, { url: "https://example.com/" }),
        ),
      );
      expect(refusedWhy()).toEqual(["not-started"]);
    }
    for (const d of opened.splice(0)) d.dispose();
    const { b, pane } = await board();
    offs.push(publishHomes(b.homes));
    // a key no object on this board has
    keepLog();
    const view = deskHomesService(b.ce).forKind(PANE);
    said.set(
      "no-object",
      await rejectionOf(view.setHomeProps("no-such-key", { url: "https://example.com/" })),
    );
    expect(refusedWhy()).toEqual(["no-object"]);
    // and the host's whole service, which a kind's view never reaches, says the same
    expect(
      await rejectionOf(
        deskHomesService(b.ce).setHomeProps("no-such-key", { url: "https://example.com/" }),
      ),
    ).toBe(said.get("no-object"));
    // an object that lives on another desktop
    keepLog();
    expect(b.homes.stateOf(pane)).toBe("elsewhere");
    said.set(
      "elsewhere",
      await rejectionOf(view.setHomeProps(pane, { url: "https://example.com/" })),
    );
    expect(refusedWhy()).toEqual(["elsewhere"]);
    for (const off of offs.splice(0)) off();
    for (const d of opened.splice(0)) d.dispose();
    // an object whose home is settling (its desktop's homes started, and nothing read yet)
    const c = desktop("c");
    opened.push(c);
    iceMakes(c, PANE);
    const [settling] = keysOf(c, PANE);
    if (settling === undefined) throw new Error("no pane");
    c.start();
    for (let i = 0; i < 3; i += 1) await Promise.resolve();
    expect(c.homes.stateOf(settling)).toBe("settling");
    offs.push(publishHomes(c.homes));
    keepLog();
    said.set(
      "settling",
      await rejectionOf(
        deskHomesService(c.ce)
          .forKind(PANE)
          .setHomeProps(settling, { url: "https://example.com/" }),
      ),
    );
    expect(refusedWhy()).toEqual(["settling"]);
    expect(Object.fromEntries(said)).toEqual({
      "not-started":
        "where that object lives is not known on this desktop yet: nothing of it is kept until it is",
      "no-object": "no object on this board has that key: nothing is kept for it",
      elsewhere: "the object does not live on this desktop: nothing is kept for it here",
      settling: "where the object lives is not settled yet",
    });
  });
});

describe("an agent's refused undo and ask say the fact of their case (WO mend B3, the words by cause)", () => {
  it("on a desktop it does not live on: a remove's undo says nothing comes back without it, an act's says it was left", async () => {
    const { b, pane, applierOn } = await board();
    const applier = applierOn(b);
    b.ce.step(16);
    const acted = applier.apply(
      intent({
        op: "undo",
        key: pane,
        inverse: {
          op: "props",
          before: { url: "https://example.com/1" },
          after: { url: "https://example.com/2" },
        },
      }),
    ) as Answer;
    const removed = applier.apply(intent({ op: "remove", key: pane })) as Answer & {
      inverse?: unknown;
    };
    expect(removed.ok).toBe(true);
    b.ce.step(16);
    const undone = applier.apply(
      intent({ op: "undo", key: pane, inverse: removed.inverse }),
    ) as Answer;
    expect({ fact: acted.fact, text: acted.text }).toEqual({
      fact: "elsewhere",
      text: "That object lives on Studio Mac, and only that desktop works it, so this change to it was left as it is. The user's ⌘Z does not undo an agent's change, on this desktop or that one.",
    });
    expect({ fact: undone.fact, text: undone.text }).toEqual({
      fact: "elsewhere",
      text: "That object lives on Studio Mac, and what it keeps is kept on that desktop alone. Undone from this desktop, it would come back without it, so it was left as it is. The user's ⌘Z does not undo an agent's change, on this desktop or that one.",
    });
  });

  it("while fieldd says the homes are UNAVAILABLE, its words; while they have not started, the settling words", async () => {
    const SETTLING =
      "Where that object lives is not settled on this desktop yet, so it is not worked here now. Try it again in a moment.";
    const UNAVAILABLE =
      "UNAVAILABLE objects.home: device-id-not-kept — where the object lives cannot be known on this desktop";
    const { a, pane, details } = await unavailableDesk();
    expect(a.homes.unavailable()).toEqual(details);
    const applier = createDeskApplier(mountOf(a), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
      roster: createHomeRoster(),
    });
    a.ce.step(16);
    const undo = applier.apply(intent({ op: "undo", key: pane, inverse: REMOVED })) as Answer;
    const act = applier.apply(
      intent({ op: "act", key: pane, tool: "go", input: {}, doing: "going" }),
    ) as Answer;
    expect([undo, act].map((x) => ({ fact: x.fact, text: x.text }))).toEqual([
      { fact: "unavailable", text: UNAVAILABLE },
      { fact: "unavailable", text: UNAVAILABLE },
    ]);
    for (const off of offs.splice(0)) off();
    for (const d of opened.splice(0)) d.dispose();
    // no homes started for the desk: where it lives will be known, so the settling words stand
    const c = desktop("c");
    opened.push(c);
    iceMakes(c, PANE);
    const [other] = keysOf(c, PANE);
    if (other === undefined) throw new Error("no pane");
    const settled = createDeskApplier(mountOf(c), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
      roster: createHomeRoster(),
    });
    c.ce.step(16);
    const later = settled.apply(intent({ op: "undo", key: other, inverse: REMOVED })) as Answer;
    const actLater = settled.apply(
      intent({ op: "act", key: other, tool: "go", input: {}, doing: "going" }),
    ) as Answer;
    expect([later, actLater].map((x) => ({ fact: x.fact, text: x.text }))).toEqual([
      { fact: "unavailable", text: SETTLING },
      { fact: "unavailable", text: SETTLING },
    ]);
  });
});
