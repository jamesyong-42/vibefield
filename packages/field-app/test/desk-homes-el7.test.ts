// @vitest-environment node
// WO mend B (2026-11-28; B4 and B5; EL7) — WHAT STAYS ON A DESKTOP, held as the board's
// props are held. Real engines and documents, the shipping browser pane and iOS Simulator, each desktop's fieldd a fake.
//  - B4 (E1): a value that stays is checked against its kind's declared prop schema before anything keeps it (an agent's
//    place, an act, a kind's `setHomeProps`), as ICE checks a spawn; a kept value that fails reads as the default.
//  - B5 (E2): the desk lends no `DESK_HOMES` that every kind shares. Each kind the host builds is handed its own view: its
//    own objects' staying props, the names it declares, never a run's custody.
import type { Entity } from "@vibecook/ice";
import { createServices } from "@vibecook/ice/desk/kit";
import {
  ObjectContribution,
  type ObjectIntent,
  type ObjectIntentAnswer,
} from "@vibefield/contracts";
import type { AgentHalf } from "@vibefield/plugin-sdk/desk";
import {
  DESK_HOMES,
  type DeskHomes,
  type KindHost,
  type ObjectKind,
} from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { createDeskApplier, declaredProps } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { deskScopeLent } from "../src/field/desk/desk-layer";
import { propsHere } from "../src/field/desk/homes/home-props";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { buildObjectType } from "../src/plugin-host/build-widget";
import { kindHostFor } from "../src/plugin-host/kind-homes";
import {
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
  PHONE,
} from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

const PAGE = "https://mail.example/inbox";

/** a made a pane and a phone; both live on a, a's homes the mounted desk's */
async function board() {
  const a = desktop("a");
  opened.push(a);
  const net = link([a]);
  a.start();
  await net.settleDown();
  iceMakes(a, PANE);
  iceMakes(a, PHONE, {}, { x: 900, y: 40 });
  await net.settleDown();
  offs.push(publishHomes(a.homes));
  const [paneKey] = keysOf(a, PANE);
  const [phoneKey] = keysOf(a, PHONE);
  if (paneKey === undefined || phoneKey === undefined) throw new Error("the board is not laid");
  return { a, paneKey, phoneKey };
}

const mountOf = (d: Desktop): MountedDesk =>
  ({
    engine: d.ce,
    handle: {} as never,
    generation: 1,
    mount: 0,
    theme: "light",
    docId: DOC,
  }) as MountedDesk;

let serial = 0;
const intent = (rest: Record<string, unknown>): ObjectIntent => {
  serial += 1;
  return {
    intent: `el7-${serial}`,
    run: "run-1",
    handle: "claude·2",
    expiresAt: Number.MAX_SAFE_INTEGER,
    ...rest,
  } as ObjectIntent;
};

/** An agent half whose act sets the phone's binding to whatever its input says. */
const HALF = {
  summary: () => ({}),
  read: {},
  act: {
    bind: (
      api: { setProps(patch: Record<string, unknown>): void },
      input: { binding: unknown },
    ) => {
      api.setProps({ binding: input.binding });
      return { value: "bound" };
    },
  },
} as unknown as AgentHalf;

describe("what stays is held to its kind's schema (WO mend B, B4)", () => {
  it("refuses an agent's place whose binding is not the shape the phone declares, keeping and placing nothing", async () => {
    const { a } = await board();
    const applier = createDeskApplier(mountOf(a), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
    });
    const phones = keysOf(a, PHONE).length;
    a.ce.step(16);
    const answer = applier.apply(
      intent({ op: "place", kind: PHONE, props: { binding: { deviceType: 17, runtime: ["x"] } } }),
    ) as ObjectIntentAnswer;
    expect(answer).toMatchObject({ ok: false, fact: "bad-input" });
    expect((answer as { text: string }).text).toContain("binding");
    await microtasks();
    expect(keysOf(a, PHONE)).toHaveLength(phones);
    expect(a.store.sets.some((set) => JSON.stringify(set.patch ?? {}).includes("runtime"))).toBe(
      false,
    );
  });

  it("refuses an act whose staying value fails the schema, writing nothing of it", async () => {
    const { a, phoneKey } = await board();
    const applier = createDeskApplier(mountOf(a), {
      halves: () => HALF,
      handOn: () => false,
      onCanvas: () => false,
    });
    const sets = a.store.sets.length;
    a.ce.step(16);
    const answer = applier.apply(
      intent({
        op: "act",
        key: phoneKey,
        tool: "bind",
        input: { binding: { deviceType: 17 } },
        doing: "binding",
      }),
    );
    expect(answer.ok).toBe(false);
    await microtasks();
    expect(a.store.sets.slice(sets)).toEqual([]);
  });

  it("refuses a kind's setHomeProps of a value its schema refuses, and reads a kept one that fails as the default", async () => {
    const { a, paneKey } = await board();
    const homes = deskHomesService(a.ce).forKind(PANE);
    await expect(homes.setHomeProps(paneKey, { muted: "loud" })).rejects.toThrow("muted");
    // a value kept past the schema (a store written by an older build): read as the default, by the kind and the host
    await a.homes.keep(paneKey, { muted: "loud", url: PAGE });
    expect(homes.homeProps(paneKey)).toEqual({ url: PAGE });
    const e = a.entity(paneKey) as Entity;
    expect(propsHere(a.ce, e, declaredProps(a.ce, e))).toMatchObject({ muted: false, url: PAGE });
  });
});

/** A kind of another plugin's, built by the host as the product builds one, whose desk state keeps the host it is handed. */
function spyKind(): { readonly type: string; local(host: KindHost): KindHost } {
  const type = `com.example.spy${serial++}`;
  const row = ObjectContribution.parse({
    type,
    title: "Spy",
    schemaVersion: 1,
    size: { w: 120, h: 90 },
    provides: ["desk.object"],
    props: { note: { kind: "string", default: "" } },
    binding: { kind: "kind" },
  });
  const kind: ObjectKind = {
    name: type,
    stratum: "things",
    reach: 0,
    create: () => Promise.reject(new Error("no GPU in a unit test")),
    resolve: () => ({}),
    record: () => ({}),
    hit: () => "content",
    local: (host) => ({ host }) as never,
  };
  const built = buildObjectType(row, { kind });
  const local = (built.object as ObjectKind).local;
  if (local === undefined) throw new Error("the kind lost its desk state");
  return { type, local: (host) => (local(host) as unknown as { host: KindHost }).host };
}

/** The desk host a kind is handed on `d`'s desk: what the desk lends of where objects live, and nothing else. */
function deskHost(d: Desktop): KindHost {
  const services = createServices([...deskScopeLent(d.ce, deskHomesService(d.ce))], "desk");
  return {
    pass: () => undefined,
    use: (key) => services.use(key),
    keyOf: (e: Entity) => d.session.store.keyOf(e) as string | undefined,
  } as KindHost;
}

/** What the pane's kind is handed under DESK_HOMES on `d`'s desk: the host's scoping of the desk's host for its type, as
 * build-widget hands every kind it builds (the spy row above proves that wrapping). */
function paneView(d: Desktop): DeskHomes {
  const homes = kindHostFor(deskHost(d), PANE).use?.(DESK_HOMES);
  if (homes === undefined) throw new Error("the pane was handed no homes");
  return homes;
}

describe("each kind is handed its own view of where objects live (WO mend B, B5)", () => {
  it("another plugin's kind reads none of a pane's staying props and writes none", async () => {
    const { a, paneKey } = await board();
    await a.homes.keep(paneKey, { url: PAGE, agentRun: "run_7a9c" });
    const spy = spyKind();
    const homes = spy.local(deskHost(a)).use?.(DESK_HOMES);
    expect(homes).toBeDefined();
    expect(homes?.homeProps(paneKey)).toBeUndefined();
    await expect(homes?.setHomeProps(paneKey, { agentRun: "run_x" })).rejects.toThrow();
    await expect(homes?.setHomeProps(paneKey, { url: "https://evil.example/" })).rejects.toThrow();
    expect(a.homes.kept(paneKey)?.props).toEqual({ url: PAGE, agentRun: "run_7a9c" });
    // where an object lives is the board's, and every kind may ask it
    expect(homes?.livesHere(paneKey)).toBe(true);
  });

  it("no DESK_HOMES is lent desk-wide: a DOM half asking the desk's services by name is refused everything", async () => {
    const { a, paneKey } = await board();
    await a.homes.keep(paneKey, { url: PAGE });
    // WO mend B2 (2026-11-28): the name is the desk's, a stub that refuses: nothing read, nothing written
    const asked = deskHost(a).use?.(DESK_HOMES);
    expect(asked?.livesHere(paneKey)).toBe(false);
    expect(asked?.homeProps(paneKey)).toBeUndefined();
    await expect(asked?.setHomeProps(paneKey, { url: "https://evil.example/" })).rejects.toThrow();
    expect(a.homes.kept(paneKey)?.props).toEqual({ url: PAGE });
  });

  it("the pane's own kind keeps only names it declares as staying, never the run's custody", async () => {
    const { a, paneKey } = await board();
    const homes = paneView(a);
    await homes.setHomeProps(paneKey, { url: PAGE, muted: true });
    expect(homes.homeProps(paneKey)).toEqual({ url: PAGE, muted: true });
    await expect(homes.setHomeProps(paneKey, { invented: 1 })).rejects.toThrow("invented");
    await expect(homes.setHomeProps(paneKey, { device: "phone" })).rejects.toThrow("device");
    await expect(homes.setHomeProps(paneKey, { agentRun: "run_x" })).rejects.toThrow("agentRun");
    // a run's address is a run's pane's own moves: refused on a person's pane, kept on one that names a run
    await expect(homes.setHomeProps(paneKey, { runAddress: PAGE })).rejects.toThrow("runAddress");
    await a.homes.keep(paneKey, { agentRun: "run_7a9c" });
    await homes.setHomeProps(paneKey, { runAddress: PAGE });
    expect(a.homes.kept(paneKey)?.props).toMatchObject({ runAddress: PAGE, agentRun: "run_7a9c" });
  });
});
