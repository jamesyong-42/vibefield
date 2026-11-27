import { IPC_CHANNELS } from "@vibefield/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

// BP-D4 (thinking-browser-profile.md §3·3, 2026-10-26) — Settings' "Clear browsing data" was one door with no argument
// (`browserData.clear`), and main read an ask with nothing as all. BP mend (2026-11-27): RETIRED. Its card went at
// BP-S6, when the Browser's rows began to clear through the browser profiles' door (`browserProfiles.clear`, BP-S3), and
// the door went after it: the page is handed no BP-D4 door, and main's Clear, which the browser profiles' `clear` rides
// on the same channel, takes no ask without a request. `check:retired` holds the door's names absent everywhere else;
// this file is allowed them, to hold it so. Captured from `exposeInMainWorld`, preload-update's pattern.

const handlers = new Map<string, (event: unknown, raw?: unknown) => unknown>();
const stub = vi.hoisted(() => ({
  exposed: undefined as Record<string, unknown> | undefined,
  invoke: vi.fn(),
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
    on: vi.fn(),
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

const { registerBrowserDataClear } = await import("../src/main/ipc");
await import("../src/preload/index");

const exposed = (): Record<string, unknown> => {
  if (stub.exposed === undefined) throw new Error("preload exposed nothing");
  return stub.exposed;
};

beforeEach(() => {
  stub.invoke.mockReset();
});

describe("BP-D4's Clear door is retired (BP mend, 2026-11-27)", () => {
  it("the page is handed no BP-D4 door: its one Clear is the browser profiles' own, on Clear's channel, with a request", async () => {
    expect(Object.keys(exposed())).not.toContain("browserData");
    const doors = exposed().browserProfiles as Record<
      string,
      (request: unknown) => Promise<unknown>
    >;
    stub.invoke.mockResolvedValueOnce({ profiles: 2, pages: 1 });
    await expect(doors.clear?.({ all: true })).resolves.toEqual({ profiles: 2, pages: 1 });
    expect(stub.invoke.mock.calls).toEqual([[IPC_CHANNELS.browserDataClear, { all: true }]]);
  });

  it("main's Clear takes no ask without a request: it throws and clears nothing; a request names what it clears", async () => {
    const window = { id: 3 };
    const clear = vi.fn(async () => ({ profiles: 1, pages: 0 }));
    registerBrowserDataClear({ owns: (s: unknown) => s === window } as never, clear);
    const handle = handlers.get(IPC_CHANNELS.browserDataClear);
    await expect(handle?.({ sender: window })).rejects.toThrow();
    expect(clear).not.toHaveBeenCalled();
    expect(await handle?.({ sender: window }, { all: true })).toEqual({ profiles: 1, pages: 0 });
    expect(clear.mock.calls).toEqual([[{ all: true }]]);
  });
});
