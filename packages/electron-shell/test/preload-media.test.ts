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

describe("the video door is wired (S19.5): main arms it and the product host hands it on", () => {
  // HR-V5 (2026-11-28) — every piece above is built and tested alone, and `FieldHost.media` is optional: drop one of
  // these three calls and every typecheck and row stays green while a video quietly stays a tile. So main's
  // composition root and the product host are read here, as main's other wiring rows read index.ts. Each call must
  // stand as a statement of its own line (a commented-out call is no call).
  const SRC = fileURLToPath(new URL("../src/", import.meta.url));
  const source = (relative: string): string => readFileSync(join(SRC, relative), "utf8");
  const statements = (text: string, statement: RegExp): number[] =>
    [...text.matchAll(new RegExp(statement.source, "gmu"))].map((match) => match.index);
  const first = (text: string, statement: RegExp): number => {
    const found = statements(text, statement);
    if (found.length === 0) throw new Error(`no statement ${statement.source}`);
    return found[0] as number;
  };
  const BOOTSTRAP = /^ +windowRendererBoundary = registerWindowBootstrap\($/;
  const FIRST_WINDOW = /\bcreateMainWindow\(\{$/;

  it("main holds ONE grant, shared by the hook and the door", () => {
    const index = source("main/index.ts");
    expect(statements(index, /^const mediaGrants = new MediaGrantHolder\(\);$/)).toHaveLength(1);
    expect(index.split("new MediaGrantHolder(")).toHaveLength(2);
  });

  it("main arms the hook on the product window's session after the page policy, before the door and any window", () => {
    const index = source("main/index.ts");
    const hook = statements(
      index,
      /^ +installMediaGrantHook\(session\.defaultSession, mediaGrants\);$/,
    );
    expect(hook).toHaveLength(1);
    expect(hook[0]).toBeGreaterThan(first(index, /^ +installCsp\(RENDERER_POLICY_MODE, /));
    expect(hook[0]).toBeLessThan(first(index, BOOTSTRAP));
    expect(hook[0]).toBeLessThan(first(index, FIRST_WINDOW));
  });

  it("main registers the window's video door after its bootstrap, on the same grant, before the first window", () => {
    const index = source("main/index.ts");
    const door = statements(index, /^ +registerMediaGrantDoor\(registry, mediaGrants, /);
    expect(door).toHaveLength(1);
    expect(door[0]).toBeGreaterThan(first(index, BOOTSTRAP));
    expect(door[0]).toBeLessThan(first(index, FIRST_WINDOW));
  });

  it("the product host hands the preload's door to field-app as `host.media`", () => {
    const host = source("renderer-host/product-host.ts");
    const mount = first(host, /^ +mountFieldApp\(\{$/);
    const member = statements(
      host,
      /^( +)media: \{\n\1 {2}setGrant: \(grant\) => window\.vibefield\.media\.setGrant\(grant\),\n\1\},$/,
    );
    expect(member).toHaveLength(1);
    expect(member[0]).toBeGreaterThan(mount + first(host.slice(mount), /^ +host: \{$/));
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
