import { type DeviceInfo, NATIVE_PROFILE_SET_ID } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { MeshCounts } from "../src/devices/home-reads";
import {
  devicesRowLabel,
  homeFoot,
  homeLine,
  homeProfiles,
  homeState,
  homesOf,
  lastHeardWords,
  machineOf,
  NOT_READ,
  phoneLine,
  profileName,
  sessionWords,
  stateOf,
} from "../src/devices/homes";
import { labelShift, mapLayout, peerAngles, wire } from "../src/devices/map-layout";

// DV (DESIGN.md §8 "The Devices map — the frame's third popup"; the page Where Agents Live, ruled 2026-12-01) — the
// homes as the map, the column and the Me menu read them: which rows are desktops and which phones, a phone's home by
// its fact, the states and their words, a peer's own profile named by its machine and wearing it in its middle, where
// each device stands, and the field board across the mesh counted by state.

const NOW = Date.parse("2026-12-01T14:20:00.000Z");

function device(partial: Partial<DeviceInfo> & Pick<DeviceInfo, "deviceId" | "name">): DeviceInfo {
  return { self: false, online: true, lastSeenAt: NOW, ...partial } as DeviceInfo;
}

const ROSTER: DeviceInfo[] = [
  device({
    deviceId: "dev-mini",
    name: "Mac mini",
    platform: "darwin",
    localDeviceId: "local-mini",
    state: "awake",
  }),
  device({
    deviceId: "dev-phone",
    name: "iPhone",
    phone: { via: "product", at: NOW, home: "local-mini" },
  }),
  device({
    deviceId: "dev-mbp",
    name: "MacBook Pro",
    platform: "darwin",
    self: true,
    state: "awake",
  }),
  device({
    deviceId: "dev-tower",
    name: "Windows box",
    platform: "win32",
    online: false,
    state: "asleep",
    lastSeenAt: NOW - 3_600_000,
  }),
  device({ deviceId: "dev-old", name: "Old phone", phone: { via: "freeway", at: NOW } }),
];

describe("DV — the homes", () => {
  it("are the roster's desktops, this one first, and its phones each with its home by its fact", () => {
    const { homes, phones } = homesOf(ROSTER, new Map(), null);
    expect(homes.map((home) => home.id)).toEqual(["dev-mbp", "dev-mini", "dev-tower"]);
    expect(homes.map((home) => home.os)).toEqual(["macos", "macos", "windows"]);
    expect(homes[0]?.self).toBe(true);
    // nothing read yet, nothing counted: honest absences, never zeros
    expect(homes[1]?.reading).toBe(NOT_READ);
    expect(homes[1]?.sessions).toBeNull();
    // the fact's home is the desktop's stable id; the map tethers by the roster's
    expect(phones).toEqual([
      { id: "dev-phone", name: "iPhone", state: "awake", lastSeenAt: NOW, home: "dev-mini" },
      { id: "dev-old", name: "Old phone", state: "awake", lastSeenAt: NOW, home: undefined },
    ]);
  });

  it("read a restart as awake and an older row's online as its state (DS-L8)", () => {
    expect(stateOf({ state: "restarting", online: false })).toBe("awake");
    expect(stateOf({ online: false })).toBe("asleep");
    expect(stateOf({ online: true })).toBe("awake");
    expect(stateOf({ state: "incompatible", online: true })).toBe("incompatible");
  });

  it("count every desktop's sessions, a desktop the board has not listed as none", () => {
    const counts = new Map([["dev-mini", { working: 2, waiting: 1, idle: 0 }]]);
    const { homes } = homesOf(ROSTER, new Map(), counts);
    expect(homes.find((home) => home.id === "dev-mini")?.sessions).toEqual({
      working: 2,
      waiting: 1,
      idle: 0,
    });
    expect(homes.find((home) => home.id === "dev-tower")?.sessions).toEqual({
      working: 0,
      waiting: 0,
      idle: 0,
    });
  });
});

describe("DV — the words (§8 'The Devices map', §9)", () => {
  const { homes, phones } = homesOf(
    ROSTER,
    new Map(),
    new Map([
      ["dev-mbp", { working: 2, waiting: 1, idle: 1 }],
      ["dev-mini", { working: 3, waiting: 0, idle: 2 }],
    ]),
  );
  const [mbp, mini, tower] = homes;

  it("say a desktop's line: here first, waiting in the attention ink, sleep as a state never 'offline'", () => {
    expect(homeLine(mbp!, NOW)).toEqual({ words: "This Mac · 1 waiting", attention: true });
    expect(homeLine(mini!, NOW)).toEqual({ words: "5 sessions", attention: false });
    expect(homeLine(tower!, NOW).words).toMatch(/^Asleep · last heard \d\d:\d\d$/);
    expect(homeState(mini!, NOW)).toBe("Awake · connected");
    expect(homeState(mbp!, NOW)).toBe("Awake");
    expect(lastHeardWords(NOW - 2 * 86_400_000, NOW)).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  });

  it("say a phone by its home, and each state after its dot", () => {
    expect(phoneLine(phones[0]!, homes, NOW)).toBe("Home: Mac mini");
    expect(phoneLine(phones[1]!, homes, NOW)).toBe("Awake");
    expect(sessionWords({ working: 2, waiting: 1, idle: 3 })).toEqual([
      { state: "working", words: "2 working" },
      { state: "waiting", words: "1 waiting for you" },
      { state: "idle", words: "3 idle" },
    ]);
    expect(sessionWords({ working: 0, waiting: 0, idle: 0 })).toEqual([]);
  });

  it("name a peer's own profile by its machine and give it the machine's mark; every other keeps its own (DV-D3 A)", () => {
    const native = { id: NATIVE_PROFILE_SET_ID, kind: "native" as const, label: "This Mac" };
    const work = { id: "work", kind: "managed" as const, label: "Work" };
    expect(profileName(mini!, native)).toBe("Mac mini");
    expect(profileName(mbp!, native)).toBe("This Mac");
    expect(profileName(mini!, work)).toBe("Work");
    expect(machineOf(tower!, native)).toBe("windows");
    expect(machineOf(tower!, work)).toBeUndefined();
    const ordered = homeProfiles([
      { ...work, default: true, createdAt: "", personas: [] },
      { ...native, default: false, createdAt: "", personas: [] },
    ]);
    expect(ordered.map((set) => set.id)).toEqual([NATIVE_PROFILE_SET_ID, "work"]);
  });

  it("say the card's foot and the Me menu row's marks in words", () => {
    expect(homeFoot({ os: "windows", appVersion: "0.9.4" })).toBe("Windows · VibeField 0.9.4");
    expect(homeFoot({ os: "macos", appVersion: undefined })).toBe("macOS");
    expect(devicesRowLabel(homes)).toBe("Devices: MacBook Pro, Mac mini, Windows box, asleep");
  });
});

describe("DV — where each device stands (§8 'Where each stands')", () => {
  it("spreads the peers on the right: one at 0°, two at ±40°, widening 10° for each more, to ±80°", () => {
    expect(peerAngles(0)).toEqual([]);
    expect(peerAngles(1)).toEqual([0]);
    expect(peerAngles(2)).toEqual([-40, 40]);
    expect(peerAngles(3)).toEqual([-50, 0, 50]);
    expect(peerAngles(9)).toEqual(peerAngles(9).map((_, i) => -80 + (160 * i) / 8));
  });

  it("puts your face at the centre, this desktop at its left, a phone above the way to its home", () => {
    const layout = mapLayout(
      660,
      576,
      [
        { id: "a", self: true },
        { id: "b", self: false },
      ],
      [
        { id: "p", home: "b" },
        { id: "q", home: undefined },
      ],
      false,
    );
    expect(layout.face).toEqual({ x: 330, y: 576 * 0.47 });
    expect(layout.homes.get("a")?.x).toBeCloseTo(330 - 660 * 0.31);
    expect(layout.homes.get("b")?.x).toBeGreaterThan(330);
    const phone = layout.phones.get("p");
    expect(phone?.y).toBeCloseTo(57.6);
    expect(phone?.x).toBeCloseTo((330 + (layout.homes.get("b")?.x ?? 0)) / 2);
    expect(layout.phones.has("q")).toBe(true);
    expect(layout.ghosts).toEqual([]);
    expect(
      mapLayout(660, 576, [{ id: "a", self: true }], [], true).ghosts.map((g) => g.name),
    ).toEqual(["Your phone", "Another computer"]);
  });

  it("slides a label in from the map's edge, and runs a wire edge to edge", () => {
    expect(labelShift(10, "MacBook Pro", "This Mac · 3 sessions", 660)).toBeGreaterThan(0);
    expect(labelShift(330, "Mac", "", 660)).toBe(0);
    expect(labelShift(655, "Windows box", "", 660)).toBeLessThan(0);
    const [a, b] = wire({ x: 0, y: 0 }, 10, { x: 100, y: 0 }, 20);
    expect(a).toEqual({ x: 10, y: 0 });
    expect(b).toEqual({ x: 80, y: 0 });
  });
});

describe("DV — the field board across the mesh, counted (DS-3's open and frames)", () => {
  const row = (runtimeRunId: string, status: string, extra: Record<string, unknown> = {}) => ({
    runtimeRunId,
    revision: 1,
    kind: "agent-x",
    label: "Agent",
    tier: "managed",
    device: "dev-mini",
    status,
    statusSince: "2026-12-01T14:00:00.000Z",
    stateChangedAt: "2026-12-01T14:00:00.000Z",
    createdAt: "2026-12-01T13:00:00.000Z",
    alive: true,
    blockers: [],
    ...extra,
  });

  it("counts none before it opens, then each device's runs by state, and moves with its frames", () => {
    const board = new MeshCounts();
    expect(board.counts()).toBeNull();
    board.open({
      devices: [
        {
          device: "dev-mini",
          state: "live",
          asOf: "2026-12-01T14:00:00.000Z",
          snapshot: {
            revision: 3,
            rows: [
              row("r1", "working"),
              row("r2", "blocked"),
              row("r3", "idle"),
              row("r4", "idle", { alive: false }),
            ],
          },
        },
        { device: "dev-tower", state: "asleep", asOf: "2026-12-01T08:00:00.000Z" },
      ],
    });
    expect(board.counts()?.get("dev-mini")).toEqual({ working: 1, waiting: 1, idle: 1 });
    expect(board.counts()?.get("dev-tower")).toEqual({ working: 0, waiting: 0, idle: 0 });
    // a delta moves one device's rows; an unreadable upsert drops the row it would have replaced
    board.frame(
      {
        device: "dev-mini",
        delta: {
          since: 3,
          revision: 4,
          upserts: [row("r3", "working"), { runtimeRunId: "r1" }],
          removed: ["r2"],
        },
      },
      "delta",
    );
    expect(board.counts()?.get("dev-mini")).toEqual({ working: 1, waiting: 0, idle: 0 });
    // a device's snapshot replaces its copy and nothing else; a whole snapshot restarts the board
    board.frame(
      {
        device: "dev-tower",
        snapshot: { revision: 1, rows: [row("t1", "working", { device: "dev-tower" })] },
      },
      "delta",
    );
    expect(board.counts()?.get("dev-tower")).toEqual({ working: 1, waiting: 0, idle: 0 });
    board.frame({ devices: [] }, "snapshot");
    expect(board.counts()?.size).toBe(0);
  });
});
