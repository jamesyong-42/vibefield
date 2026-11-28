import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { IPC_CHANNELS, readMediaGrant } from "@vibefield/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

// HR-V5 (2026-11-28, S19.5) — the window's video door as the PAGE sees it and as main takes it: one preload method,
// `vibefield.media.setGrant(grant | null)`, validated before anything is sent (the service's loopback origin alone),
// an event on its own channel, and main's half that holds the grant for the one hook. Captured from
// `exposeInMainWorld`, preload-browser-data's pattern.

type Listener = (event: unknown, raw?: unknown) => void;
const listeners = new Map<string, Listener>();
const stub = vi.hoisted(() => ({
  exposed: undefined as Record<string, unknown> | undefined,
  send: vi.fn(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    on: (channel: string, listener: Listener) => {
      listeners.set(channel, listener);
    },
    handle: vi.fn(),
  },
  contextBridge: {
    exposeInMainWorld: (_key: string, value: Record<string, unknown>) => {
      stub.exposed = value;
    },
  },
  ipcRenderer: {
    on: vi.fn(),
    off: vi.fn(),
    send: stub.send,
    invoke: vi.fn(),
  },
  sharedTexture: {
    setSharedTextureReceiver: vi.fn(),
  },
}));
vi.mock("@vibecook/ghosttea-electron/preload", () => ({
  forwardGhostteaRendererPorts: vi.fn(),
}));

const { registerMediaGrantDoor } = await import("../src/main/ipc");
const { decideMediaGrant, MediaGrantHolder } = await import("../src/main/media-grant");
await import("../src/preload/index");

const ORIGIN = "http://127.0.0.1:51234";
const GRANT = "eyJ2IjoxfQ.c2lnbmF0dXJl";
const grant = { origin: ORIGIN, grant: GRANT, expiresAt: 1_700_000_000_000 };

const media = (): { setGrant: (grant: unknown) => void } => {
  const exposed = stub.exposed;
  if (exposed === undefined) throw new Error("preload exposed nothing");
  return exposed.media as { setGrant: (grant: unknown) => void };
};

beforeEach(() => {
  stub.send.mockReset();
});

describe("the preload's video door (S19.5)", () => {
  it("exposes exactly one door, which sends a grant on its own channel with its three fields alone", () => {
    expect(Object.keys(media())).toEqual(["setGrant"]);
    expect(media().setGrant({ ...grant, extra: "dropped" })).toBeUndefined();
    expect(stub.send.mock.calls).toEqual([[IPC_CHANNELS.mediaGrant, grant]]);
  });

  it("sends null as the clear", () => {
    media().setGrant(null);
    expect(stub.send.mock.calls).toEqual([[IPC_CHANNELS.mediaGrant, null]]);
  });

  it.each([
    ["https", { ...grant, origin: "https://127.0.0.1:51234" }],
    ["localhost", { ...grant, origin: "http://localhost:51234" }],
    ["another host", { ...grant, origin: "http://evil.example:51234" }],
    ["a tailnet origin", { ...grant, origin: "https://host.ts.net:9424" }],
    ["an origin with a path", { ...grant, origin: `${ORIGIN}/api` }],
    ["no port", { ...grant, origin: "http://127.0.0.1" }],
    ["a grant with a line break", { ...grant, grant: `${GRANT}\r\nX-Injected: 1` }],
    ["a grant with a space", { ...grant, grant: `Rosetta-Grant ${GRANT}` }],
    ["an expiry that is not a time", { ...grant, expiresAt: "soon" }],
    ["not an object", GRANT],
    ["nothing", undefined],
  ])("refuses %s before anything is sent, and says so without the grant", (_case, raw) => {
    let thrown: unknown;
    try {
      media().setGrant(raw);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(String((thrown as Error).message)).not.toContain(GRANT);
    expect(stub.send).not.toHaveBeenCalled();
  });
});

describe("the door's reading is the contracts' own (S19.5)", () => {
  const PRELOAD = fileURLToPath(new URL("../src/preload/", import.meta.url));

  it("refuses by the contracts' reading of the message: the preload's refusal word is the reader's", () => {
    for (const raw of [
      { ...grant, origin: "http://localhost:51234" },
      { ...grant, grant: `${GRANT} x` },
      { ...grant, expiresAt: 0 },
      GRANT,
    ]) {
      const read = readMediaGrant(raw);
      if (read.ok) throw new Error("the contracts' reader took a case the door must refuse");
      expect(() => media().setGrant(raw)).toThrow(`(${read.refusal})`);
    }
    expect(stub.send).not.toHaveBeenCalled();
  });

  it("the preload imports Electron, the contracts and its own bridge files alone, never main (ESR §8.1)", () => {
    const named: string[] = [];
    for (const file of readdirSync(PRELOAD).filter((name) => name.endsWith(".ts"))) {
      const source = readFileSync(join(PRELOAD, file), "utf8");
      for (const match of source.matchAll(/\b(?:from\s+|import\(\s*|require\(\s*)"([^"]+)"/gu)) {
        named.push(`${file}: ${match[1]}`);
      }
    }
    expect(named.length).toBeGreaterThan(0);
    const outside = named.filter(
      (entry) => !/: (?:electron|@vibefield\/contracts(?:\/[a-z-]+)?|\.\/[a-z-]+)$/u.test(entry),
    );
    expect(outside).toEqual([]);
  });
});

describe("the video door, main's half (S19.5)", () => {
  function setup(registered: readonly object[]) {
    const holder = new MediaGrantHolder();
    const warn = vi.fn();
    registerMediaGrantDoor(
      { owns: (sender: unknown) => registered.includes(sender as object) } as never,
      holder,
      { warn } as never,
    );
    const listener = listeners.get(IPC_CHANNELS.mediaGrant);
    if (listener === undefined)
      throw new Error("main registered no listener on the door's channel");
    return { holder, warn, listener };
  }

  function window(id: number) {
    const mainFrame = { name: "main" };
    const sender = { id, mainFrame, on: vi.fn() };
    return {
      sender,
      fromMain: { sender, senderFrame: mainFrame },
      fromSubframe: { sender, senderFrame: { name: "sub" } },
    };
  }

  it("holds a registered window's grant, with that window's id, for the hook", () => {
    const w = window(7);
    const { holder, listener, warn } = setup([w.sender]);
    listener(w.fromMain, grant);
    expect(holder.held()).toEqual({ ...grant, webContentsId: 7 });
    expect(warn).not.toHaveBeenCalled();
    listener(w.fromMain, null);
    expect(holder.held()).toBeNull();
  });

  it("refuses a window this shell did not register, and a subframe of one it did; nothing is held", () => {
    const w = window(7);
    const stranger = window(9);
    const { holder, listener, warn } = setup([w.sender]);
    listener(stranger.fromMain, grant);
    listener(w.fromSubframe, grant);
    expect(holder.held()).toBeNull();
    expect(warn.mock.calls.map((call) => call[2])).toEqual([
      { webContentsId: 9, refusal: "sender" },
      { webContentsId: 7, refusal: "frame" },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(GRANT);
  });

  it("reads what reaches it again: a malformed grant sent past the preload is refused and logged without it", () => {
    const w = window(7);
    const { holder, listener, warn } = setup([w.sender]);
    listener(w.fromMain, { ...grant, origin: "http://evil.example:51234" });
    expect(holder.held()).toBeNull();
    expect(warn.mock.calls.map((call) => call[2])).toEqual([
      { webContentsId: 7, refusal: "origin" },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(GRANT);
  });

  it("end to end: the grant the page hands the door is the one main adds to that window's video request", () => {
    const w = window(7);
    const { holder, listener } = setup([w.sender]);
    stub.send.mockImplementation((_channel: string, payload: unknown) =>
      listener(w.fromMain, payload),
    );
    media().setGrant(grant);
    const video = {
      url: `${ORIGIN}/api/assets/${"ab".repeat(32)}.mp4`,
      resourceType: "media",
      webContentsId: 7,
      requestHeaders: { Range: "bytes=0-" },
    };
    expect(decideMediaGrant(video, holder.held(), grant.expiresAt - 1)).toEqual({
      Range: "bytes=0-",
      Authorization: `Rosetta-Grant ${GRANT}`,
    });
    expect(
      decideMediaGrant({ ...video, webContentsId: 8 }, holder.held(), grant.expiresAt - 1),
    ).toBeNull();
    media().setGrant(null);
    expect(decideMediaGrant(video, holder.held(), grant.expiresAt - 1)).toBeNull();
  });
});
