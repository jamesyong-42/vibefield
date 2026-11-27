import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BROWSER_PROFILE_COLORS, IPC_CHANNELS } from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { beforeEach, describe, expect, it, vi } from "vitest";

// BP-S3 (2026-11-27) — the browser profiles' door, renderer → main, through the preload and IPC beside BP-D4's Clear:
// list, create, rename, recolour, remove, the one used last, Clear by one or all, and the changed event. Main's half
// sits behind the same registered-sender gate as every door, parses every request before the list is asked, and
// parses every answer; the preload parses each request before it sends it and each answer before the page has it.
// The contract's fixtures are read here as both halves' side of them. Captured from `exposeInMainWorld`, as
// preload-browser-data's rows are.
// BP-S7 (2026-11-27): the delete door (Delete…) took the remove door's place, behind the same gate: one request takes the
// profile off the list, clears it and ends its open pages, and no door leaves a page open in a profile no longer listed.

const handlers = new Map<string, (event: unknown, raw?: unknown) => unknown>();
const stub = vi.hoisted(() => ({
  exposed: undefined as Record<string, unknown> | undefined,
  invoke: vi.fn(),
  /** each `ipcRenderer.on` the preload made, by channel */
  listeners: new Map<string, (event: unknown, raw: unknown) => void>(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw?: unknown) => unknown) => {
      handlers.set(channel, handler);
    },
  },
  contextBridge: {
    exposeInMainWorld: (_key: string, value: Record<string, unknown>) => {
      stub.exposed = value;
    },
  },
  ipcRenderer: {
    on: (channel: string, listener: (event: unknown, raw: unknown) => void) => {
      stub.listeners.set(channel, listener);
    },
    off: vi.fn(),
    send: vi.fn(),
    invoke: stub.invoke,
  },
  sharedTexture: {
    setSharedTextureReceiver: vi.fn(),
  },
}));
vi.mock("@vibecook/ghosttea-electron/preload", () => ({
  forwardGhostteaRendererPorts: vi.fn(),
}));

const { registerBrowserDataClear, registerBrowserProfiles } = await import("../src/main/ipc");
await import("../src/preload/index");

const FIXTURES = join(import.meta.dirname, "../../contracts/fixtures");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

const [VIOLET, AQUA] = BROWSER_PROFILE_COLORS;
const WORK = "p-k7m2q9x4w8r1t5y3u6i0o2a4";
const CANARY = "Canary Door Label Theta";

type Doors = Record<string, (...args: unknown[]) => Promise<unknown>>;
const exposedDoors = (name: string): Doors => {
  const exposed = stub.exposed;
  if (exposed === undefined) throw new Error("preload exposed nothing");
  return exposed[name] as Doors;
};

/** a logger that keeps every argument */
function said() {
  const lines: unknown[][] = [];
  const at =
    (level: string) =>
    (...args: unknown[]) => {
      lines.push([level, ...args]);
    };
  const logger = {
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    fatal: at("fatal"),
    child: () => logger,
  } as unknown as Logger;
  return { logger, lines };
}

/** main's list doors, each answering its fixture and recording what it was asked */
function listDoors() {
  const asked: [string, unknown][] = [];
  const answer =
    (name: string, value: unknown) =>
    async (params?: unknown): Promise<never> => {
      asked.push([name, params]);
      return value as never;
    };
  const doors = {
    list: answer("list", fixture("browser-profiles-list-result.listed")),
    create: answer("create", fixture("browser-profile-result.done")),
    rename: answer("rename", fixture("browser-profile-result.done")),
    recolor: answer("recolor", fixture("browser-profile-result.done")),
    delete: answer("delete", fixture("browser-profiles-done-result.done")),
    setLastUsed: answer("setLastUsed", fixture("browser-profiles-done-result.done")),
  };
  return { doors, asked };
}

/** each of main's channels, with a request a registered window may send on it */
const CHANNELS: readonly [string, unknown][] = [
  [IPC_CHANNELS.browserProfilesList, undefined],
  [IPC_CHANNELS.browserProfileCreate, fixture("browser-profile-create-params.valid")],
  [IPC_CHANNELS.browserProfileRename, fixture("browser-profile-rename-params.valid")],
  [IPC_CHANNELS.browserProfileRecolor, fixture("browser-profile-recolor-params.valid")],
  [IPC_CHANNELS.browserProfileDelete, fixture("browser-profile-delete-params.valid")],
  [IPC_CHANNELS.browserProfilesLastUsed, fixture("browser-profiles-last-used-params.valid")],
];

beforeEach(() => {
  stub.invoke.mockReset();
});

describe("BP-S3 — the browser profiles' door, main's half", () => {
  it("refuses a sender this shell did not register on every channel, before it parses or asks the list", async () => {
    const window = { id: 3 };
    const { doors, asked } = listDoors();
    const { logger, lines } = said();
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => doors, logger);
    for (const [channel, request] of CHANNELS) {
      const handle = handlers.get(channel);
      expect(handle, channel).toBeDefined();
      await expect(handle?.({ sender: { id: 9 } }, request), channel).rejects.toThrow(
        /unregistered sender/u,
      );
    }
    // a stranger's malformed or labelled request is refused as a stranger's, never read
    await expect(
      handlers.get(IPC_CHANNELS.browserProfileCreate)?.(
        { sender: { id: 9 } },
        { label: CANARY, color: "#ffffff", id: WORK },
      ),
    ).rejects.toThrow(/unregistered sender/u);
    expect(asked).toEqual([]);
    expect(lines.filter((line) => line[0] === "warn")).toHaveLength(CHANNELS.length + 1);
    expect(lines[0]).toEqual([
      "warn",
      "desktop.ipc.browser_profiles_refused",
      expect.any(String),
      { webContentsId: 9, channel: IPC_CHANNELS.browserProfilesList },
    ]);
    expect(JSON.stringify(lines)).not.toContain(CANARY);
  });

  it("asks the list with each registered window's request parsed, and answers each answer parsed", async () => {
    const window = { id: 3 };
    const { doors, asked } = listDoors();
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => doors);
    const answers: unknown[] = [];
    for (const [channel, request] of CHANNELS)
      answers.push(await handlers.get(channel)?.({ sender: window }, request));
    expect(answers).toEqual([
      fixture("browser-profiles-list-result.listed"),
      fixture("browser-profile-result.done"),
      fixture("browser-profile-result.done"),
      fixture("browser-profile-result.done"),
      fixture("browser-profiles-done-result.done"),
      fixture("browser-profiles-done-result.done"),
    ]);
    expect(asked).toEqual([
      ["list", undefined],
      ["create", { label: "Work", color: "violet" }],
      ["rename", { id: WORK, label: "Studio" }],
      ["recolor", { id: WORK, color: "rose" }],
      ["delete", { id: "p-3fh8d2ls9vb4nq7ce1zj6wkp" }],
      ["setLastUsed", { ref: WORK }],
    ]);
  });

  it("BP-S7: Delete… is main's own delete door, and BP-S3's remove door is no channel at all", async () => {
    const window = { id: 3 };
    const { doors, asked } = listDoors();
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => doors);
    // no channel main handles is BP-S3's remove (its name ended `:profile-remove`; contracts no longer has it)
    expect([...handlers.keys()].filter((channel) => channel.endsWith(":profile-remove"))).toEqual(
      [],
    );
    const handle = handlers.get(IPC_CHANNELS.browserProfileDelete);
    expect(await handle?.({ sender: window }, { id: WORK })).toEqual({ status: "done" });
    // a delete of the desk's profile, or of a name, never reaches main's list: thrown before it is asked
    for (const request of [{ id: "desk" }, { id: "Work" }, { id: WORK, also: "desk" }, undefined])
      await expect(
        handle?.({ sender: window }, request),
        JSON.stringify(request),
      ).rejects.toThrow();
    // an unknown id is main's list's to refuse, typed
    const refusing = {
      ...doors,
      delete: async () => fixture("browser-profiles-done-result.not-listed") as never,
    };
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => refusing);
    expect(
      await handlers.get(IPC_CHANNELS.browserProfileDelete)?.(
        { sender: window },
        { id: `p-${"n4".repeat(12)}` },
      ),
    ).toEqual({ status: "refused", reason: "not-listed" });
    expect(asked).toEqual([["delete", { id: WORK }]]);
  });

  it("a registered window's malformed request throws before the list is asked, and changes nothing", async () => {
    const window = { id: 3 };
    const { doors, asked } = listDoors();
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => doors);
    const malformed: [string, unknown][] = [
      [IPC_CHANNELS.browserProfileCreate, { label: "Work", color: VIOLET, id: WORK }],
      [IPC_CHANNELS.browserProfileCreate, { label: "x".repeat(65), color: VIOLET }],
      [IPC_CHANNELS.browserProfileCreate, { label: "Work", color: "#cec0ff" }],
      [IPC_CHANNELS.browserProfileCreate, undefined],
      [IPC_CHANNELS.browserProfileRename, { id: "desk", label: "Mine" }],
      [IPC_CHANNELS.browserProfileRecolor, { id: WORK, color: "orchid" }],
      [IPC_CHANNELS.browserProfileDelete, { id: "desk" }],
      [IPC_CHANNELS.browserProfilesLastUsed, { ref: "run:r1" }],
    ];
    for (const [channel, request] of malformed)
      await expect(
        handlers.get(channel)?.({ sender: window }, request),
        JSON.stringify(request),
      ).rejects.toThrow();
    expect(asked).toEqual([]);
  });

  it("names the list's failed state and the list's refusals as answers; an answer outside the contract never crosses", async () => {
    const window = { id: 3 };
    let listAnswer: unknown = fixture("browser-profiles-list-result.unreadable");
    let createAnswer: unknown = fixture("browser-profile-result.full");
    const doors = {
      ...listDoors().doors,
      list: async () => listAnswer as never,
      create: async () => createAnswer as never,
    };
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => doors);
    const list = handlers.get(IPC_CHANNELS.browserProfilesList);
    const create = handlers.get(IPC_CHANNELS.browserProfileCreate);
    const params = fixture("browser-profile-create-params.valid");
    expect(await list?.({ sender: window })).toEqual({ status: "unreadable", problem: "corrupt" });
    expect(await create?.({ sender: window }, params)).toEqual({
      status: "refused",
      reason: "full",
    });
    listAnswer = { status: "listed", list: { profiles: [] } };
    createAnswer = { status: "done", profile: { id: "desk", label: "Mine" } };
    await expect(list?.({ sender: window })).rejects.toThrow();
    await expect(create?.({ sender: window }, params)).rejects.toThrow();
  });

  it("answers unavailable while no user is attached", async () => {
    const window = { id: 3 };
    registerBrowserProfiles({ owns: (s: unknown) => s === window } as never, () => null);
    for (const [channel, request] of CHANNELS)
      await expect(handlers.get(channel)?.({ sender: window }, request), channel).rejects.toThrow(
        /unavailable/u,
      );
  });
});

describe("BP-S3 — Clear's door takes one profile or all", () => {
  it("a request with nothing is all (BP-D4's ask, as an older page sends it); one names its profile", async () => {
    const window = { id: 3 };
    const clear = vi.fn(async () => ({ profiles: 1, pages: 0 }));
    registerBrowserDataClear({ owns: (s: unknown) => s === window } as never, clear);
    const handle = handlers.get(IPC_CHANNELS.browserDataClear);
    expect(await handle?.({ sender: window })).toEqual({ profiles: 1, pages: 0 });
    expect(await handle?.({ sender: window }, fixture("browser-data-clear-request.all"))).toEqual({
      profiles: 1,
      pages: 0,
    });
    await handle?.({ sender: window }, fixture("browser-data-clear-request.profile"));
    expect(clear.mock.calls).toEqual([
      [{ all: true }],
      [{ all: true }],
      [{ profile: "p-3fh8d2ls9vb4nq7ce1zj6wkp" }],
    ]);
  });

  it("a malformed request throws and clears nothing; a stranger's is refused as before", async () => {
    const window = { id: 3 };
    const clear = vi.fn(async () => ({ profiles: 1, pages: 0 }));
    registerBrowserDataClear({ owns: (s: unknown) => s === window } as never, clear);
    const handle = handlers.get(IPC_CHANNELS.browserDataClear);
    for (const request of [{}, { all: false }, { profile: "Work" }, { profile: "desk", all: true }])
      await expect(
        handle?.({ sender: window }, request),
        JSON.stringify(request),
      ).rejects.toThrow();
    await expect(handle?.({ sender: { id: 9 } }, { all: true })).rejects.toThrow(
      /unregistered sender/u,
    );
    expect(clear).not.toHaveBeenCalled();
  });

  it("answers BP-D4's counts or a refusal by name, parsed", async () => {
    const window = { id: 3 };
    let answer: unknown = fixture("browser-data-clear-answer.unreadable");
    registerBrowserDataClear(
      { owns: (s: unknown) => s === window } as never,
      async () => answer as never,
    );
    const handle = handlers.get(IPC_CHANNELS.browserDataClear);
    expect(await handle?.({ sender: window }, { all: true })).toEqual({
      status: "refused",
      reason: "unreadable",
    });
    answer = { status: "refused", reason: "busy" };
    await expect(handle?.({ sender: window }, { all: true })).rejects.toThrow();
  });
});

describe("BP-S3 — the preload's door", () => {
  it("exposes the list's doors under their own name, and leaves BP-D4's one door as it was", () => {
    expect(Object.keys(exposedDoors("browserProfiles"))).toEqual([
      "list",
      "create",
      "rename",
      "recolor",
      "delete",
      "setLastUsed",
      "clear",
      "onChanged",
    ]);
    expect(Object.keys(exposedDoors("browserData"))).toEqual(["clear"]);
  });

  it("asks each door's own channel with its request parsed first, and hands the page each answer parsed", async () => {
    const doors = exposedDoors("browserProfiles");
    const answers: [string, unknown, unknown][] = [
      ["list", undefined, fixture("browser-profiles-list-result.listed")],
      ["create", { label: " Work ", color: VIOLET }, fixture("browser-profile-result.done")],
      ["rename", { id: WORK, label: "Studio" }, fixture("browser-profile-result.done")],
      ["recolor", { id: WORK, color: AQUA }, fixture("browser-profile-result.full")],
      ["delete", { id: WORK }, fixture("browser-profiles-done-result.not-listed")],
      ["setLastUsed", { ref: "desk" }, fixture("browser-profiles-done-result.done")],
      ["clear", { profile: WORK }, fixture("browser-data-clear-answer.cleared")],
    ];
    for (const [door, request, answer] of answers) {
      stub.invoke.mockResolvedValueOnce(answer);
      const call = doors[door];
      if (call === undefined) throw new Error(`no door ${door}`);
      const got = request === undefined ? await call() : await call(request);
      expect(got, door).toEqual(answer);
    }
    expect(stub.invoke.mock.calls).toEqual([
      [IPC_CHANNELS.browserProfilesList],
      [IPC_CHANNELS.browserProfileCreate, { label: "Work", color: VIOLET }],
      [IPC_CHANNELS.browserProfileRename, { id: WORK, label: "Studio" }],
      [IPC_CHANNELS.browserProfileRecolor, { id: WORK, color: AQUA }],
      [IPC_CHANNELS.browserProfileDelete, { id: WORK }],
      [IPC_CHANNELS.browserProfilesLastUsed, { ref: "desk" }],
      [IPC_CHANNELS.browserDataClear, { profile: WORK }],
    ]);
  });

  it("never sends a malformed request, and never hands the page a malformed answer", async () => {
    const doors = exposedDoors("browserProfiles");
    await expect(doors.create?.({ label: "Work", color: VIOLET, id: WORK })).rejects.toThrow();
    await expect(doors.rename?.({ id: "desk", label: "Mine" })).rejects.toThrow();
    await expect(doors.clear?.({ all: false })).rejects.toThrow();
    // BP-S7: Delete… of the desk's profile never leaves the page
    await expect(doors.delete?.({ id: "desk" })).rejects.toThrow();
    expect(stub.invoke).not.toHaveBeenCalled();
    for (const [door, request, answer] of [
      ["list", undefined, { status: "listed", list: { profiles: [] } }],
      ["create", { label: "Work", color: VIOLET }, { status: "done" }],
      ["delete", { id: WORK }, { status: "refused", reason: "busy" }],
      ["clear", { all: true }, { profiles: 65, pages: 0 }],
    ] as const) {
      stub.invoke.mockResolvedValueOnce(answer);
      const call = doors[door];
      if (call === undefined) throw new Error(`no door ${door}`);
      await expect(request === undefined ? call() : call(request), door).rejects.toThrow();
    }
  });

  it("tells every subscriber the whole list on the changed event, parsed; a malformed one is dropped", () => {
    const listener = stub.listeners.get(IPC_CHANNELS.browserProfilesChanged);
    expect(listener).toBeDefined();
    const onChanged = exposedDoors("browserProfiles").onChanged as unknown as (
      handler: (list: unknown) => void,
    ) => () => void;
    const heard: unknown[] = [];
    const heardToo: unknown[] = [];
    const stop = onChanged((list) => heard.push(list));
    onChanged((list) => heardToo.push(list));
    listener?.({}, fixture("browser-profiles.valid"));
    listener?.({}, { profiles: "Work", removed: [], lastUsed: "desk" });
    expect(heard).toEqual([fixture("browser-profiles.valid")]);
    expect(heardToo).toEqual([fixture("browser-profiles.valid")]);
    stop();
    listener?.({}, fixture("browser-profiles.empty"));
    expect(heard).toHaveLength(1);
    expect(heardToo).toEqual([
      fixture("browser-profiles.valid"),
      fixture("browser-profiles.empty"),
    ]);
  });

  it("keeps BP-D4's clear as it was for an older page: it asks with nothing, answers counts, and a refusal rejects in words", async () => {
    const clear = exposedDoors("browserData").clear;
    stub.invoke.mockResolvedValueOnce({ profiles: 2, pages: 1 });
    await expect(clear?.()).resolves.toEqual({ profiles: 2, pages: 1 });
    expect(stub.invoke.mock.calls).toEqual([[IPC_CHANNELS.browserDataClear]]);
    stub.invoke.mockResolvedValueOnce(fixture("browser-data-clear-answer.unreadable"));
    await expect(clear?.()).rejects.toThrow(/list can't be read/u);
  });
});
