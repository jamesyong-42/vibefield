// @vitest-environment node
// BP mend 4 (2026-11-29; the SDK's `PANE_BADGES` and `BROWSER_PROFILES`) — THE BROWSER'S TWO, TO THE BROWSER'S OWN KIND
// ALONE. WO mend B scoped every service a kind is lent that names an object, and handed on as lent a service it had no
// entry for: these two were, to every kind, so any plugin's kind read every pane's profile and every profile's name,
// switched any pane and made profiles up to the most. Now any other kind is lent neither; the Browser's kind is answered
// for its own panes alone; and its switch and its make reach the host's door only inside an act the person's press on
// the bar ran on that pane, one ask a pane a press. And the profile prop is matched on the Browser's kind alone.

import type { Entity } from "@vibecook/ice";
import { createServices, service } from "@vibecook/ice/desk/kit";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { BROWSER_PANE_TYPE, BROWSER_PROFILE_PROP } from "@vibefield/contracts";
import * as pane from "@vibefield/plugin-browser-pane";
import {
  BROWSER_PROFILES,
  type BrowserProfiles,
  type KindHost,
  PANE_BADGES,
  type PaneBadges,
} from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDeskApplier } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { deskScopeLent } from "../src/field/desk/desk-layer";
import { PRESS_HOLDS_MS, pressOn, takePress } from "../src/field/desk/desk-press";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { profileAtMaking } from "../src/field/desk/profiles/pane-profile";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { kindHostFor, NOT_PRESSED, NOT_THIS_KINDS } from "../src/plugin-host/kind-homes";
import {
  type Desktop,
  desktop,
  iceMakes,
  keysOf,
  link,
  PANE,
  PHONE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
  vi.unstubAllGlobals();
});

const CHOSEN = { is: "chosen", id: "desk" } as const;

/** a desk with a pane and a phone, the Browser's two lent raw beside the host's scope, and a kind's host for `type` */
async function scoped() {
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
  if (paneKey === undefined || phoneKey === undefined) throw new Error("no pane or phone");
  const badges = { badge: vi.fn((_key: string) => ({ text: "Work", color: "violet" })) };
  const profiles = {
    list: vi.fn(() => [{ id: "desk", name: "Default", light: null }]),
    own: vi.fn((_key: string) => "desk"),
    choose: vi.fn(async () => CHOSEN),
    create: vi.fn(async () => CHOSEN),
    openList: vi.fn(() => true),
    openSettings: vi.fn(() => true),
  };
  const services = createServices(
    [
      service(PANE_BADGES, badges as PaneBadges),
      service(BROWSER_PROFILES, profiles as unknown as BrowserProfiles),
      ...deskScopeLent(a.ce, deskHomesService(a.ce)),
    ],
    "desk",
  );
  const hostFor = (type: string) =>
    kindHostFor({ use: services.use, keyOf: () => undefined } as unknown as KindHost, type);
  return { a, paneKey, phoneKey, badges, profiles, hostFor };
}

describe("BP mend 4 — the Browser's two are lent to the Browser's own kind alone", () => {
  it("any other kind is lent neither, and nothing of the host's door is asked", async () => {
    const { hostFor, badges, profiles } = await scoped();
    for (const type of ["com.example.spy", PHONE]) {
      const host = hostFor(type);
      expect(host.use?.(PANE_BADGES)).toBeUndefined();
      expect(host.use?.(BROWSER_PROFILES)).toBeUndefined();
    }
    expect(badges.badge).not.toHaveBeenCalled();
    expect(profiles.list).not.toHaveBeenCalled();
  });

  it("the Browser's kind: a badge and its profile are answered for its own panes alone", async () => {
    const { hostFor, paneKey, phoneKey, badges, profiles } = await scoped();
    const host = hostFor(PANE);
    const lentBadges = host.use?.(PANE_BADGES);
    const lentProfiles = host.use?.(BROWSER_PROFILES);
    expect(lentBadges?.badge(paneKey)).toEqual({ text: "Work", color: "violet" });
    expect(lentBadges?.badge(phoneKey)).toBeUndefined();
    expect(lentProfiles?.own(paneKey)).toBe("desk");
    expect(lentProfiles?.own(phoneKey)).toBeUndefined();
    expect(lentProfiles?.openList?.(phoneKey, { on: "desk", cx: 0, cy: 0, w: 1, h: 1 })).toBe(
      false,
    );
    expect(lentProfiles?.openSettings?.(phoneKey)).toBe(false);
    expect(lentProfiles?.list()).toEqual([{ id: "desk", name: "Default", light: null }]);
    expect(badges.badge.mock.calls).toEqual([[paneKey]]);
    expect(profiles.own.mock.calls).toEqual([[paneKey]]);
    expect(profiles.openList).not.toHaveBeenCalled();
    expect(profiles.openSettings).not.toHaveBeenCalled();
    // and the host's own verbs beside the SDK's are never handed on
    expect(Object.keys(lentProfiles ?? {}).sort()).toEqual(
      ["choose", "create", "list", "openList", "openSettings", "own"].sort(),
    );
  });

  it("a switch and a make of the kind's own call are refused, nothing asked of the door; a press on the bar answers ONE", async () => {
    const { a, hostFor, paneKey, phoneKey, profiles } = await scoped();
    const lent = hostFor(PANE).use?.(BROWSER_PROFILES);
    expect(await lent?.choose(paneKey, "desk")).toEqual({ is: "refused", said: NOT_PRESSED });
    expect(await lent?.create(paneKey, "Work")).toEqual({ is: "refused", said: NOT_PRESSED });
    expect(profiles.choose).not.toHaveBeenCalled();
    expect(profiles.create).not.toHaveBeenCalled();
    // the person presses the bar's cell over the pane (and the phone): the act it ran switches the pane, once
    pressOn(a.ce, [a.entity(paneKey) as Entity, a.entity(phoneKey) as Entity]);
    expect(await lent?.choose(paneKey, "desk")).toEqual(CHOSEN);
    expect(await lent?.choose(paneKey, "desk")).toEqual({ is: "refused", said: NOT_PRESSED });
    expect(profiles.choose).toHaveBeenCalledTimes(1);
    // a press over another kind's object is no switch of it
    expect(await lent?.choose(phoneKey, "desk")).toEqual({ is: "refused", said: NOT_THIS_KINDS });
    pressOn(a.ce, [a.entity(paneKey) as Entity]);
    expect(await lent?.create(paneKey, "Work")).toEqual(CHOSEN);
    expect(profiles.create).toHaveBeenCalledTimes(1);
  });

  it("a press lapses after its hold, and none is recorded where the page holds no activation from the person", async () => {
    const { a, paneKey } = await scoped();
    const e = a.entity(paneKey) as Entity;
    pressOn(a.ce, [e], 1_000);
    expect(takePress(a.ce, paneKey, 1_000 + PRESS_HOLDS_MS + 1)).toBe(false);
    pressOn(a.ce, [e], 1_000);
    expect(takePress(a.ce, paneKey, 1_000 + PRESS_HOLDS_MS)).toBe(true);
    vi.stubGlobal("navigator", { userActivation: { isActive: false } });
    pressOn(a.ce, [e]);
    expect(takePress(a.ce, paneKey)).toBe(false);
  });
});

describe("BP mend 4 (M5) — the profile prop is matched on the Browser's kind alone", () => {
  it("contracts name the Browser's kind as the pane names itself", () => {
    expect(BROWSER_PANE_TYPE).toBe(pane.BROWSER_PANE_TYPE);
  });

  it("another kind's own `profile` is never read as a browser profile, nor given the one used last at its making", async () => {
    const a = desktop("a");
    opened.push(a);
    const widget = a.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    // a kind of another plugin's that keeps a staying `profile` of its own, as the pane's kind keeps one
    const other = "com.example.other";
    const engine = {
      ...a.ce,
      catalog: { ...a.ce.catalog, widget: (type: string) => (type === other ? widget : undefined) },
    } as typeof a.ce;
    const listed = () => ({
      is: "listed" as const,
      list: { profiles: [], removed: [], lastUsed: "p-work0000000000000000" },
    });
    const making = profileAtMaking(engine, listed, (type) =>
      type === other ? WHERE_MADE(PANE) : undefined,
    );
    expect(making(other, undefined)).toEqual({});
    // the Browser's own still starts in the one used last
    const browser = profileAtMaking(a.ce, listed, WHERE_MADE);
    expect(browser(PANE, undefined)).toEqual({ [BROWSER_PROFILE_PROP]: "p-work0000000000000000" });
  });

  it("an agent's place of another kind with a `profile` prop is never refused in the browser profile's words", () => {
    const ce = createFieldEngine(buildRegistry());
    ce.docs.create();
    ce.step(1);
    const desk = {
      engine: ce,
      handle: {} as never,
      generation: 1,
      mount: 0,
      theme: "light",
      docId: "d",
    } as MountedDesk;
    const applier = createDeskApplier(desk, { onCanvas: () => true });
    const answer = applier.apply({
      intent: "i1",
      run: "run-1",
      handle: "claude·2",
      expiresAt: Number.MAX_SAFE_INTEGER,
      op: "place",
      kind: NOTE_TYPE,
      props: { [BROWSER_PROFILE_PROP]: "p-work0000000000000000" },
    } as never);
    expect(answer.ok ? "" : answer.text).not.toContain("browser profile");
  });
});
