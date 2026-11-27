// @vitest-environment node
/**
 * HR-V5 (2026-11-27; S19.5, the field-app half; DESIGN.md §8 "Pictures and videos") — A VIDEO'S ADDRESS IN CHAT'S
 * THREAD. Where main installed the packaged app's video door (`getHost().media`), the thread's ports push every grant
 * their leases are given to it, the newest replacing the last, and `null` when they are let go, and the asset source
 * answers a video's address, which carries no credential. Where the door is absent nothing is pushed and the source
 * has no address: a video is History's tile. A door that refuses a grant stops nothing, and a grant is never logged.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { threadMediaDoor, threadMediaOver } from "../src/chat/thread-media";
import {
  resetWindowThreadPortsForTest,
  threadPortsOver,
  windowThreadPorts,
} from "../src/chat/thread-ports";
import { type SessionGrant, TICKET_RENEW_LEAD_MS } from "../src/history/session-port";
import type { FieldMediaGrant, FieldMediaHost } from "../src/host";
import { type RendererLogger, setRendererLogger } from "../src/logging";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures");
const TICKET = JSON.parse(readFileSync(join(FIXTURES, "index-open-ticket.local.json"), "utf8")) as {
  endpoints: { sessionUrl: string; restUrl: string };
};

afterEach(() => {
  vi.useRealTimers();
  resetWindowThreadPortsForTest();
  setRendererLogger(silent);
});

/** fieldd's door in a test: each ticket asked for is the next one scripted. */
function fieldd(tickets: Array<{ port: number; grant: string; expiresAt: number }>) {
  let asked = 0;
  return {
    asked: () => asked,
    request: async (method: string) => {
      if (method !== "index.openTicket") throw new Error(`${method} is not scripted`);
      const next = tickets[asked] ?? tickets[tickets.length - 1];
      asked += 1;
      if (next === undefined) throw new Error("no ticket scripted");
      return {
        ...TICKET,
        endpoints: {
          sessionUrl: `ws://127.0.0.1:${next.port}/ws/sessions/s1`,
          restUrl: `http://127.0.0.1:${next.port}`,
        },
        grant: next.grant,
        expiresAt: next.expiresAt,
      };
    },
  };
}

const fetchFn = (async () =>
  new Response("{}", {
    status: 200,
    headers: { "x-rosetta-protocol-version": String(PROTOCOL_VERSION) },
  })) as typeof fetch;

/** The door main installs, in a test: every grant it was handed, in order. */
function videoDoor(
  refuse = false,
): FieldMediaHost & { readonly handed: (FieldMediaGrant | null)[] } {
  const handed: (FieldMediaGrant | null)[] = [];
  return {
    handed,
    setGrant(grant) {
      handed.push(grant);
      if (refuse && grant !== null) throw new Error(`refused ${grant.grant}`);
    },
  };
}

const MP4 = {
  digest: "c".repeat(64),
  media_type: "video/mp4",
  byte_len: 57_671_680,
  url: `/api/assets/${"c".repeat(64)}.mp4`,
};

const silent: RendererLogger = {
  child: () => silent,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  isLevelEnabled: () => false,
};

describe("the window's video door (S19.5)", () => {
  it("is the host's media door where main installed one, and none elsewhere", () => {
    const door = videoDoor();
    expect(threadMediaDoor({ media: door })).toBe(door);
    expect(threadMediaDoor({})).toBeNull();
    expect(threadMediaDoor(null)).toBeNull();
  });

  it("pushes every grant a lease of the thread is given, the newest replacing the last, and null when the ports are let go", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const door = videoDoor();
    const client = fieldd([
      { port: 52811, grant: "g1", expiresAt: 1_600_000 },
      { port: 52811, grant: "g2", expiresAt: 11_000_000 },
      { port: 52811, grant: "g3", expiresAt: 11_000_000 },
    ]);
    const ports = threadPortsOver(client, { fetchFn, media: door });
    // nothing is pushed before a lease holds a grant
    expect(door.handed).toEqual([]);
    await ports.sessionPort.open("s1");
    expect(door.handed).toEqual([
      { origin: "http://127.0.0.1:52811", grant: "g1", expiresAt: 1_600_000 },
    ]);
    // a renewal's grant replaces it
    await vi.advanceTimersByTimeAsync(600_000 - TICKET_RENEW_LEAD_MS);
    expect(door.handed.at(-1)).toEqual({
      origin: "http://127.0.0.1:52811",
      grant: "g2",
      expiresAt: 11_000_000,
    });
    // a second session's lease: its grant is the newest
    await ports.sessionPort.open("s2");
    expect(door.handed.at(-1)?.grant).toBe("g3");
    ports.dispose();
    expect(door.handed.at(-1)).toBeNull();
    expect(door.handed.filter((grant) => grant === null)).toHaveLength(1);
    // let go, the ports push nothing more
    ports.dispose();
    expect(door.handed.filter((grant) => grant === null)).toHaveLength(1);
  });

  it("hands the asset source a video's address with no credential in it where the door stands, and nothing where it does not", async () => {
    const client = fieldd([{ port: 52811, grant: "g1", expiresAt: Date.now() + 600_000 }]);
    const withDoor = threadPortsOver(client, { fetchFn, media: videoDoor() });
    expect(withDoor.assets.mediaFirstFrame).toBe(true);
    // no lease open: no address
    expect(withDoor.assets.mediaAssetUrl?.(MP4)).toBeNull();
    await withDoor.sessionPort.open("s1");
    const url = withDoor.assets.mediaAssetUrl?.(MP4);
    expect(url).toBe(`http://127.0.0.1:52811${MP4.url}`);
    expect(url).not.toMatch(/g1|grant|token|authorization/iu);
    withDoor.dispose();

    const without = threadPortsOver(client, { fetchFn, media: null });
    await without.sessionPort.open("s1");
    expect("mediaAssetUrl" in without.assets).toBe(false);
    expect(without.assets.mediaFirstFrame).toBeUndefined();
    without.dispose();
  });

  it("a door that refuses a grant stops nothing, and what is logged never carries the grant", async () => {
    const said: unknown[] = [];
    const logger: RendererLogger = {
      ...silent,
      child: () => logger,
      warn: (...args: unknown[]) => void said.push(args),
      error: (...args: unknown[]) => void said.push(args),
    };
    setRendererLogger(logger);
    const door = videoDoor(true);
    const client = fieldd([
      { port: 52811, grant: "secret-g1", expiresAt: Date.now() + 600_000 },
      { port: 52811, grant: "secret-g2", expiresAt: Date.now() + 600_000 },
    ]);
    const ports = threadPortsOver(client, { fetchFn, media: door });
    const heard: string[] = [];
    ports.sessionPort.onGrant((_session: string, grant: SessionGrant) => heard.push(grant.grant));
    await expect(ports.sessionPort.open("s1")).resolves.toBeDefined();
    await ports.sessionPort.open("s2");
    expect(heard).toEqual(["secret-g1", "secret-g2"]);
    expect(door.handed.map((grant) => grant?.grant)).toEqual(["secret-g1", "secret-g2"]);
    expect(said.length).toBeGreaterThan(0);
    expect(JSON.stringify(said)).not.toContain("secret-g");
    ports.dispose();
    expect(door.handed.at(-1)).toBeNull();
  });

  it("over a port with no door, pushes nothing and hands the source no address", () => {
    const listen = vi.fn(() => () => undefined);
    const media = threadMediaOver({ anyClient: () => null, onGrant: listen }, null);
    expect(media.source).toEqual({});
    expect(listen).not.toHaveBeenCalled();
    media.dispose();
  });

  it("the window's ports read the door once, when they are made for a fieldd client", async () => {
    const door = videoDoor();
    const asked = vi.fn(() => ({ fetchFn, media: door }));
    const client = fieldd([{ port: 52811, grant: "g1", expiresAt: Date.now() + 600_000 }]);
    const ports = windowThreadPorts(client, asked);
    expect(windowThreadPorts(client, asked)).toBe(ports);
    expect(asked).toHaveBeenCalledTimes(1);
    await ports.sessionPort.open("s1");
    expect(door.handed.map((grant) => grant?.grant)).toEqual(["g1"]);
    resetWindowThreadPortsForTest();
    expect(door.handed.at(-1)).toBeNull();
  });
});
