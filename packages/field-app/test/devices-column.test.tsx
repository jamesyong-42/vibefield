// @vitest-environment happy-dom

import { agentViewFixture } from "@vibefield/puppeteer-view-sdk/testing";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { devicesFixtureHomes } from "../src/design-system/devices-fixtures";
import {
  FIXTURE_NATIVE,
  FIXTURE_PROFILES_CONTEXT,
  FIXTURE_PROFILES_NOW,
  FIXTURE_WORK,
} from "../src/design-system/profiles-fixtures";
import type { Home } from "../src/devices/homes";
import { liveFiltersOf, NO_COUNTED_ROWS } from "../src/godview/monitor/live-filters";
import {
  chosenPeerProfile,
  peerProfileTabs,
  sessionsByDesk,
} from "../src/godview/monitor/profile-tabs";
import type { MonitorAgent } from "../src/godview/monitor/types";
import {
  ProfilesColumn,
  type ProfilesColumnProps,
} from "../src/godview/profiles-column/ProfilesColumn";
import { runRecedes } from "../src/usage/plan-sessions";

// DV-5 (track DV, DV-D4 A; DESIGN.md §8 "Godview's profiles column", "By machine") — the column by machine and the lens
// across desktops: a peer's profile is a lens named `desktop/profile`, its runs keep that key on their rows, the Peek
// offers and counts it, and with a second desktop the column is a pill per desktop under a cap that is the desktop lens.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUSY = devicesFixtureHomes("busy");
const ASLEEP = devicesFixtureHomes("asleep");
const [MBP, MINI, TOWER] = BUSY.homes as [Home, Home, Home];

const here = { id: "dev-mbp", name: "MacBook Pro", os: "mac" as const, self: true };
const mini = { id: "dev-mini", name: "Mac mini", os: "mac" as const, self: false };
const tower = { id: "dev-tower", name: "Windows box", os: "windows" as const, self: false };

describe("DV-5 — a peer's profile is a lens (`desktop/profile`)", () => {
  it("keeps that desktop's runs under it, a live row's key and an ended lane's alike, and recedes the rest", () => {
    const run = (self: boolean, device: string | undefined, profileSet: string | undefined) => ({
      self,
      device,
      profileSet,
      provider: undefined,
    });
    const lens = { profile: "dev-mini/night" };
    // a live peer row carries its key (`window-rows.ts`); an ended lane names its desktop and its raw set
    expect(runRecedes(lens, run(false, "dev-mini", "dev-mini/night"))).toBe(false);
    expect(runRecedes(lens, run(false, "dev-mini", "night"))).toBe(false);
    // this desktop's run under a set of the same id, another desktop's, another of its profiles, a run under none
    expect(runRecedes(lens, run(true, undefined, "night"))).toBe(true);
    expect(runRecedes(lens, run(false, "dev-tower", "night"))).toBe(true);
    expect(runRecedes(lens, run(false, "dev-mini", "native"))).toBe(true);
    expect(runRecedes(lens, run(false, "dev-mini", undefined))).toBe(true);
    // this desktop's lens is as it was: its own runs, never a peer's
    expect(runRecedes({ profile: "native" }, run(true, undefined, "native"))).toBe(false);
    expect(runRecedes({ profile: "native" }, run(false, "dev-mini", "dev-mini/native"))).toBe(true);
  });

  it("is offered after this desktop's: a peer's own by its machine, the rest with it, orange while one waits", () => {
    const blocked = agentViewFixture({
      id: "r1",
      status: "blocked",
      device: mini,
      profileSet: "dev-mini/night",
    });
    const tabs = peerProfileTabs(BUSY.homes, [blocked]);
    expect(tabs.map((tab) => [tab.id, tab.label, tab.blocked === true])).toEqual([
      ["dev-mini/native", "Mac mini", false],
      ["dev-mini/night", "Night runs · Mac mini", true],
      ["dev-tower/native", "Windows box", false],
    ]);
  });

  it("stands as the stage holds it: named by its machine, by its machine while unread, gone with its desktop", () => {
    expect(chosenPeerProfile(BUSY.homes, "dev-mini/native")).toMatchObject({
      id: "dev-mini/native",
      label: "Mac mini",
      kind: "native",
    });
    expect(chosenPeerProfile(BUSY.homes, "dev-mini/night")?.label).toBe("Night runs");
    const unread = BUSY.homes.map((home) =>
      home.id === "dev-tower" ? { ...home, reading: { ...home.reading, sets: null } } : home,
    );
    expect(chosenPeerProfile(unread, "dev-tower/native")).toMatchObject({
      id: "dev-tower/native",
      label: "Windows box",
    });
    expect(chosenPeerProfile(BUSY.homes, "dev-gone/native")).toBeUndefined();
    expect(chosenPeerProfile(BUSY.homes, "native")).toBeUndefined();
  });

  it("counts each desktop's sessions from the window's rows, and each peer profile's in the Peek", () => {
    const rows: MonitorAgent[] = [
      agentViewFixture({ id: "a", status: "working", device: here, profileSet: "native" }),
      agentViewFixture({ id: "b", status: "blocked", device: here, profileSet: "native" }),
      agentViewFixture({ id: "c", status: "working", device: mini, profileSet: "dev-mini/night" }),
      agentViewFixture({ id: "d", status: "idle", device: mini, profileSet: "dev-mini/native" }),
      agentViewFixture({ id: "e", status: "idle", device: tower }),
    ];
    const counts = sessionsByDesk(rows, "dev-mbp");
    expect(counts.get("dev-mbp")).toEqual({ working: 1, waiting: 1, idle: 0 });
    expect(counts.get("dev-mini")).toEqual({ working: 1, waiting: 0, idle: 1 });
    expect(counts.get("dev-tower")).toEqual({ working: 0, waiting: 0, idle: 1 });
    const filters = liveFiltersOf({
      devices: [],
      desk: null,
      tabs: peerProfileTabs(BUSY.homes, rows),
      profile: "dev-mini/night",
      plan: undefined,
      connect: false,
      agents: rows,
      here: "dev-mbp",
      work: { projects: [], agents: [] },
      project: null,
      agent: null,
    } as Parameters<typeof liveFiltersOf>[0]);
    expect(filters.profiles.map((tab) => [tab.id, tab.sessions])).toEqual([
      ["dev-mini/native", 1],
      ["dev-mini/night", 1],
      ["dev-tower/native", 0],
    ]);
    expect(NO_COUNTED_ROWS).toBeDefined();
  });
});

let root: Root | null = null;
let host: HTMLElement | null = null;

function mount(element: ReactElement): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.restoreAllMocks();
});

function controller(over: Partial<ProfilesColumnProps> = {}): ProfilesColumnProps {
  return {
    sets: [FIXTURE_NATIVE, FIXTURE_WORK],
    rows: FIXTURE_PROFILES_CONTEXT.usage,
    usageUnavailable: false,
    chosen: null,
    onChoose: vi.fn(),
    chosenPlanFamily: null,
    onChoosePlan: vi.fn(),
    now: new Date(FIXTURE_PROFILES_NOW),
    openProfile: vi.fn(),
    ...over,
  };
}

const pills = (page: HTMLElement): HTMLElement[] =>
  Array.from(page.querySelectorAll<HTMLElement>(".vf-profiles-homes > .vf-profiles-column"));

describe("DV-5 — the column by machine (DV-D4 A)", () => {
  it("with one desktop is exactly the one pill it was", () => {
    const page = mount(<ProfilesColumn {...controller({ homes: [MBP] })} />);
    expect(page.querySelector(".vf-profiles-homes")).toBeNull();
    expect(page.querySelectorAll(".vf-profiles-cap")).toHaveLength(0);
    expect(page.querySelectorAll(".vf-profiles-circle")).toHaveLength(2);
  });

  it("is a pill per desktop under its cap, this one first and alone holding the add", () => {
    const page = mount(<ProfilesColumn {...controller({ homes: BUSY.homes })} />);
    const each = pills(page);
    expect(each.map((pill) => pill.getAttribute("aria-label"))).toEqual([
      "MacBook Pro",
      "Mac mini",
      "Windows box",
    ]);
    expect(each.map((pill) => pill.querySelectorAll(".vf-profiles-add").length)).toEqual([1, 0, 0]);
    // each cap: its dot by what runs there, its count; said in words
    const caps = each.map((pill) => pill.querySelector<HTMLElement>(".vf-profiles-cap"));
    expect(
      caps.map((cap) => cap?.querySelector(".vf-profiles-cap-dot")?.getAttribute("data-state")),
    ).toEqual(["waiting", "working", "working"]);
    expect(caps.map((cap) => cap?.textContent)).toEqual(["4", "5", "1"]);
    expect(caps[0]?.getAttribute("aria-label")).toBe("MacBook Pro: 1 waiting for you");
    expect(caps[1]?.getAttribute("aria-label")).toBe("Mac mini: 5 sessions");
    // a peer's circles: its own profile first, named by its machine and wearing it, then its others
    const minis = Array.from(
      each[1]?.querySelectorAll<HTMLElement>(".vf-profiles-item[data-profile]") ?? [],
    );
    expect(minis.map((item) => item.getAttribute("data-profile"))).toEqual([
      "\u0000home:dev-mini",
      "dev-mini/native",
      "dev-mini/night",
    ]);
    expect(
      each[1]?.querySelector('[data-profile="dev-mini/native"] svg[data-os="macos"]'),
    ).not.toBeNull();
  });

  it("makes the cap the desktop lens: chosen, its pill ringed; chosen again, every desktop", () => {
    const onChooseDesk = vi.fn();
    const page = mount(<ProfilesColumn {...controller({ homes: BUSY.homes, onChooseDesk })} />);
    act(() => pills(page)[1]?.querySelector<HTMLElement>(".vf-profiles-cap")?.click());
    expect(onChooseDesk).toHaveBeenLastCalledWith("dev-mini");
    act(() =>
      root?.render(
        <ProfilesColumn
          {...controller({ homes: BUSY.homes, onChooseDesk, chosenDesk: "dev-mini" })}
        />,
      ),
    );
    expect(pills(page).map((pill) => pill.hasAttribute("data-lens"))).toEqual([false, true, false]);
    expect(pills(page)[1]?.querySelector(".vf-profiles-cap")?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    act(() => pills(page)[1]?.querySelector<HTMLElement>(".vf-profiles-cap")?.click());
    expect(onChooseDesk).toHaveBeenLastCalledWith(null);
  });

  it("chooses a peer's profile by its key, and its card is read from there with no act of this desktop's", () => {
    const onChoose = vi.fn();
    const page = mount(<ProfilesColumn {...controller({ homes: BUSY.homes, onChoose })} />);
    const night = page.querySelector<HTMLElement>(
      '[data-profile="dev-mini/night"] .vf-profiles-circle',
    );
    act(() => night?.click());
    expect(onChoose).toHaveBeenLastCalledWith("dev-mini/night");
    // its card stands pinned: no Agent Profiles…, no ↻, no Try again
    const card = page.querySelector<HTMLElement>('[data-profile="dev-mini/night"] [role="dialog"]');
    expect(card).not.toBeNull();
    const acts = Array.from(card?.querySelectorAll("button") ?? []).map(
      (button) => button.textContent ?? "",
    );
    expect(acts.some((words) => words.includes("Agent Profiles"))).toBe(false);
    expect(card?.querySelector('[aria-label="Refresh usage"]')).toBeNull();
    expect(acts.some((words) => words.includes("Try again"))).toBe(false);
    expect(acts.some((words) => words.includes("Sign in"))).toBe(false);
    // a peer's plans are not this desktop's to choose (UM-5a's plan lens is this desktop's)
    expect(card?.querySelector(".vf-profiles-pop-row-choose")).toBeNull();
  });

  it("keeps an asleep desktop's last reading, faint and dashed, its cap hollow and uncounted", () => {
    const page = mount(<ProfilesColumn {...controller({ homes: ASLEEP.homes })} />);
    const asleep = pills(page)[2];
    expect(asleep?.hasAttribute("data-asleep")).toBe(true);
    expect(asleep?.querySelector(".vf-profiles-cap-dot")?.getAttribute("data-state")).toBe(
      "asleep",
    );
    expect(asleep?.querySelector(".vf-profiles-cap")?.textContent).toBe("");
    expect(asleep?.querySelector('[data-profile="dev-tower/native"]')).not.toBeNull();
    expect(TOWER.name).toBe("Windows box");
    expect(MINI.self).toBe(false);
  });
});
