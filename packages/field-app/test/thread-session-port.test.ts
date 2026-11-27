// @vitest-environment node
/**
 * HR-V5 (2026-11-27; S19.1, HR-R11) — THE THREAD'S SESSION PORT. History's lease (`history/session-port.ts`) also
 * answers the conversation view's reads by turns (`ConversationSessionClient`, S10.2): each read through the lease,
 * renewed once on an expired grant and never on a refusal of the grant's reach; the turns stream watched for renewal,
 * its handlers handed on whole. The port says the grant each lease holds (`grantOf`) and each new one (`onGrant`),
 * for the packaged app's video door (S19.5). Chat's thread holds a port of its own (`chat/thread-ports.ts`): one
 * lease per session per port, so History and Chat reading one session hold two grants.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROTOCOL_VERSION,
  RosettaClient,
  type SubscriptionStatus,
  TurnsUnsupportedError,
} from "@vibefield/rosetta-protocol";
import type { SessionClient } from "@vibefield/rosetta-room";
import type {
  ConversationSessionClient,
  ConversationSessionPort,
  TurnsSubscriptionHandlers,
} from "@vibefield/rosetta-room/conversation";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  resetWindowThreadPortsForTest,
  threadPortsOver,
  windowThreadPorts,
} from "../src/chat/thread-ports";
import {
  type SessionGrant,
  sessionPortOver,
  TICKET_RENEW_LEAD_MS,
} from "../src/history/session-port";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures");
const TICKET = JSON.parse(readFileSync(join(FIXTURES, "index-open-ticket.local.json"), "utf8")) as {
  device: string;
  endpoints: { sessionUrl: string; restUrl: string };
  grant: string;
  expiresAt: number;
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetWindowThreadPortsForTest();
});

/** fieldd's door in a test: every ask recorded, each answer scripted. */
function door(answers: Record<string, (params: Record<string, unknown>) => unknown>) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  return {
    calls,
    tickets: () => calls.filter((call) => call.method === "index.openTicket").length,
    request: async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      const answer = answers[method];
      if (answer === undefined)
        throw Object.assign(new Error(`${method} is not scripted`), { kind: "NOT_FOUND" });
      return answer(params);
    },
  };
}

function ticket(port: number, grant: string, expiresAt: number, session = "s1") {
  return {
    ...TICKET,
    endpoints: {
      sessionUrl: `ws://127.0.0.1:${port}/ws/sessions/${session}`,
      restUrl: `http://127.0.0.1:${port}`,
    },
    grant,
    expiresAt,
  };
}

/** rosetta's client's transport in a test: sockets recorded, frames served. */
class FakeSocket {
  static opened: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(
    readonly url: string,
    readonly protocols?: string[],
  ) {
    FakeSocket.opened.push(this);
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.();
  }
  serve(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

const TURN_PAGE = {
  session_id: "s1",
  watermark: "3.9.120",
  turns: [],
  more_before: false,
  withheld: false,
};
const OUTLINE = { session_id: "s1", watermark: "3.9.120", turns: [], withheld: false };
const ROWS_PAGE = { entries: [], next_cursor: null };

/** rosettad's REST in a test: every read recorded with its credential; a 401 with `x-rosetta-auth: <reason>` the first
 * time `refuse` names a path; the turn routes, a text member and a member's bytes answered. */
function rosettad(refuse: Map<string, string> = new Map()) {
  const reads: Array<{ url: string; authorization: string | null }> = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const authorization = new Headers(init?.headers).get("authorization");
    reads.push({ url, authorization });
    const path = new URL(url).pathname;
    const headers = { "x-rosetta-protocol-version": String(PROTOCOL_VERSION) };
    const reason = refuse.get(path);
    if (reason !== undefined) {
      refuse.delete(path);
      return new Response("", { status: 401, headers: { ...headers, "x-rosetta-auth": reason } });
    }
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { ...headers, "content-type": "application/json" },
      });
    if (path.endsWith("/turns/outline")) return json(OUTLINE);
    if (path.endsWith("/turns")) return json(TURN_PAGE);
    if (/\/turns\/[^/]+\/rows$/.test(path)) return json(ROWS_PAGE);
    if (path.endsWith(".txt")) return new Response("the whole prompt", { status: 200, headers });
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers });
  }) as typeof fetch;
  return { fetchFn, reads };
}

const TEXT_ASSET = {
  digest: "a".repeat(64),
  media_type: "text/plain",
  byte_len: 16,
  url: `/api/assets/${"a".repeat(64)}.txt`,
};
const PICTURE = {
  digest: "b".repeat(64),
  media_type: "image/png",
  byte_len: 3,
  url: `/api/assets/${"b".repeat(64)}.png`,
};

describe("the session port reads by turns (S19.1; the view's ConversationSessionClient)", () => {
  it("opens one client the room and the view both read: its turn reads and members carry the lease's grant", async () => {
    const fields = door({ "index.openTicket": () => ticket(52811, "g1", Date.now() + 600_000) });
    const rest = rosettad();
    const port = sessionPortOver(fields, { fetchFn: rest.fetchFn });
    // the compile check: the port is the view's port, its open the room's client and the view's
    const viewPort: ConversationSessionPort = port;
    const session: SessionClient & ConversationSessionClient = await port.open("s1");
    expect(viewPort).toBe(port);
    await expect(session.turns("s1", { limit: 20 })).resolves.toMatchObject({
      watermark: "3.9.120",
    });
    await expect(session.turnOutline("s1")).resolves.toMatchObject({ session_id: "s1" });
    await expect(session.turnRows("s1", "t-41", { first: 813, last: 845 })).resolves.toMatchObject({
      entries: [],
    });
    await expect(session.readTextAsset(TEXT_ASSET as never)).resolves.toBe("the whole prompt");
    expect([...(await session.readAsset(PICTURE as never))]).toEqual([1, 2, 3]);
    expect(
      rest.reads.map((read) => [
        new URL(read.url).pathname + new URL(read.url).search,
        read.authorization,
      ]),
    ).toEqual([
      ["/api/sessions/s1/turns?limit=20", "Rosetta-Grant g1"],
      ["/api/sessions/s1/turns/outline", "Rosetta-Grant g1"],
      ["/api/sessions/s1/turns/t-41/rows?first=813&last=845", "Rosetta-Grant g1"],
      [TEXT_ASSET.url, "Rosetta-Grant g1"],
      [PICTURE.url, "Rosetta-Grant g1"],
    ]);
    port.dispose();
  });

  it("a turn read refused for an expired grant renews the grant once and is asked again", async () => {
    const tickets = [
      ticket(42000, "g1", Date.now() + 600_000),
      ticket(42000, "g2", Date.now() + 600_000),
    ];
    const fields = door({ "index.openTicket": () => tickets.shift() });
    const rest = rosettad(new Map([["/api/sessions/s1/turns", "expired"]]));
    const port = sessionPortOver(fields, { fetchFn: rest.fetchFn });
    const session = await port.open("s1");
    await expect(session.turns("s1")).resolves.toMatchObject({ session_id: "s1" });
    expect(rest.reads.map((read) => read.authorization)).toEqual([
      "Rosetta-Grant g1",
      "Rosetta-Grant g2",
    ]);
    expect(fields.tickets()).toBe(2);
    port.dispose();
  });

  it("a turn read refused for the grant's reach is never renewed: a fresh grant would only repeat it", async () => {
    const fields = door({ "index.openTicket": () => ticket(42100, "g1", Date.now() + 600_000) });
    const rest = rosettad(new Map([["/api/sessions/s1/turns/outline", "wrong-scope"]]));
    const port = sessionPortOver(fields, { fetchFn: rest.fetchFn });
    const session = await port.open("s1");
    await expect(session.turnOutline("s1")).rejects.toMatchObject({
      name: "UnauthorizedError",
      reason: "wrong-scope",
    });
    expect(fields.tickets()).toBe(1);
    expect(rest.reads).toHaveLength(1);
    port.dispose();
  });

  it("a daemon before the turn reads is unsupported, said once, and asks no fresh grant", async () => {
    const fields = door({ "index.openTicket": () => ticket(42200, "g1", Date.now() + 600_000) });
    const rest = rosettad(new Map([["/api/sessions/s1/turns", "wrong-route"]]));
    const port = sessionPortOver(fields, { fetchFn: rest.fetchFn });
    const session = await port.open("s1");
    await expect(session.turns("s1")).rejects.toBeInstanceOf(TurnsUnsupportedError);
    expect(fields.tickets()).toBe(1);
    port.dispose();
  });

  it("hands the view's turns handlers on whole, never field by field: what the client says reaches the view as said", async () => {
    const fields = door({ "index.openTicket": () => ticket(52811, "g1", Date.now() + 600_000) });
    const port = sessionPortOver(fields, {
      WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
      fetchFn: rosettad().fetchFn,
    });
    const spy = vi.spyOn(RosettaClient.prototype, "subscribeTurns");
    const session = await port.open("s1");
    const handlers = {
      onSnapshot: vi.fn(),
      onTurn: vi.fn(),
      onReset: vi.fn(),
      onError: vi.fn(),
      // a handler a later client says (as `withheld` rides the snapshot): handed on as the view gave it
      onLater: vi.fn(),
    } satisfies TurnsSubscriptionHandlers & { onLater: () => void };
    session.subscribeTurns("s1", handlers, { limit: 20 });
    const handed = spy.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
    expect(spy.mock.calls[0]?.[2]).toEqual({ limit: 20 });
    for (const key of ["onSnapshot", "onTurn", "onReset", "onError", "onLater"] as const)
      expect(handed?.[key], key).toBe(handlers[key]);
    const socket = FakeSocket.opened.at(-1);
    expect(socket?.url).toBe("ws://127.0.0.1:52811/ws/sessions/s1?view=turns&limit=20");
    const snapshot = {
      frame: "turns_snapshot",
      stamp: { epoch: 1, seq: 0 },
      session_id: "s1",
      turns: [],
      watermark: "3.9.120",
      more_before: false,
      withheld: true,
    };
    socket?.serve({ frame: "hello", protocol_version: PROTOCOL_VERSION, stamp: null });
    socket?.serve(snapshot);
    expect(handlers.onSnapshot).toHaveBeenCalledTimes(1);
    // the frame's `withheld` reaches the view as the client says it: a session behind History's cold barrier is
    // drawn as still being read, never as an empty conversation (S9 as amended 2026-11-27)
    expect(handlers.onSnapshot.mock.calls[0]?.[0]).toMatchObject({
      turns: [],
      watermark: "3.9.120",
      moreBefore: false,
      withheld: true,
    });
    port.dispose();
  });

  it("a turns stream that drops after it was live asks for a fresh grant at once, and reconnects with it", async () => {
    vi.useFakeTimers({ now: 5_000_000 });
    FakeSocket.opened = [];
    const tickets = [
      ticket(41000, "g1", 5_000_000 + 600_000),
      ticket(41001, "g2", 5_000_000 + 600_000),
    ];
    const fields = door({ "index.openTicket": () => tickets.shift() });
    const port = sessionPortOver(fields, {
      WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
      fetchFn: rosettad().fetchFn,
    });
    const session = await port.open("s1");
    const statuses: SubscriptionStatus[] = [];
    session.subscribeTurns("s1", { onStatus: (status) => statuses.push(status) });
    const socket = FakeSocket.opened[0];
    expect(socket?.protocols).toEqual(["rosetta", "rosetta.grant.g1"]);
    socket?.serve({ frame: "hello", protocol_version: PROTOCOL_VERSION, stamp: null });
    socket?.serve({
      frame: "turns_snapshot",
      stamp: { epoch: 1, seq: 0 },
      session_id: "s1",
      turns: [],
      watermark: "w",
      more_before: false,
      withheld: false,
    });
    socket?.serve({ frame: "caught_up", stamp: { epoch: 1, seq: 0 } });
    expect(statuses).toContain("live");
    socket?.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(fields.tickets()).toBe(2);
    await vi.advanceTimersByTimeAsync(5_000);
    const again = FakeSocket.opened.at(-1);
    expect(again?.url).toBe("ws://127.0.0.1:41001/ws/sessions/s1?view=turns&limit=20");
    expect(again?.protocols).toEqual(["rosetta", "rosetta.grant.g2"]);
    port.dispose();
  });

  it("a renewal that names another origin repoints the turn reads there with the new grant", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const tickets = [
      ticket(52811, "g1", 1_000_000 + 600_000),
      ticket(52999, "g2", 1_000_000 + 10_000_000),
    ];
    const fields = door({ "index.openTicket": () => tickets.shift() });
    const rest = rosettad();
    const port = sessionPortOver(fields, { fetchFn: rest.fetchFn });
    const session = await port.open("s1");
    await vi.advanceTimersByTimeAsync(600_000 - TICKET_RENEW_LEAD_MS);
    expect(fields.tickets()).toBe(2);
    await session.turns("s1");
    expect(rest.reads.at(-1)).toEqual({
      url: "http://127.0.0.1:52999/api/sessions/s1/turns",
      authorization: "Rosetta-Grant g2",
    });
    port.dispose();
  });
});

describe("the grant each lease holds (S19.1; for the packaged app's video door, S19.5)", () => {
  it("says the lease's origin, grant and expiry, hears each new grant (the open's and every renewal's), and none once closed", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const tickets = [
      ticket(52811, "g1", 1_000_000 + 600_000),
      ticket(52999, "g2", 1_000_000 + 10_000_000),
    ];
    const fields = door({ "index.openTicket": () => tickets.shift() });
    const port = sessionPortOver(fields, { fetchFn: rosettad().fetchFn });
    const heard: Array<[string, SessionGrant]> = [];
    const stop = port.onGrant((sessionId, grant) => heard.push([sessionId, grant]));
    expect(port.grantOf("s1")).toBeNull();
    await port.open("s1");
    expect(port.grantOf("s1")).toEqual({
      origin: "http://127.0.0.1:52811",
      grant: "g1",
      expiresAt: 1_600_000,
    });
    await vi.advanceTimersByTimeAsync(600_000 - TICKET_RENEW_LEAD_MS);
    expect(port.grantOf("s1")).toEqual({
      origin: "http://127.0.0.1:52999",
      grant: "g2",
      expiresAt: 11_000_000,
    });
    expect(heard).toEqual([
      ["s1", { origin: "http://127.0.0.1:52811", grant: "g1", expiresAt: 1_600_000 }],
      ["s1", { origin: "http://127.0.0.1:52999", grant: "g2", expiresAt: 11_000_000 }],
    ]);
    stop();
    port.close("s1");
    expect(port.grantOf("s1")).toBeNull();
    expect(heard).toHaveLength(2);
    port.dispose();
  });

  it("a listener that throws stops nothing: the open resolves, the next listener hears, a renewal keeps the lease's streams open", async () => {
    // 2026-11-27 (vf-chat.1's review, finding 4): the video door's push is validated and can throw; a throw there once
    // rejected the open after its lease was held, and at a renewal it was read as the ticket refused
    vi.useFakeTimers({ now: 1_000_000 });
    FakeSocket.opened = [];
    const tickets = [
      ticket(52811, "g1", 1_000_000 + 600_000),
      ticket(52811, "g2", 1_000_000 + 10_000_000),
    ];
    const fields = door({ "index.openTicket": () => tickets.shift() });
    const port = sessionPortOver(fields, {
      WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
      fetchFn: rosettad().fetchFn,
    });
    port.onGrant(() => {
      throw new Error("the door refused it");
    });
    const heard: string[] = [];
    port.onGrant((_session, grant) => heard.push(grant.grant));
    const session = await port.open("s1");
    const errors: string[] = [];
    const statuses: SubscriptionStatus[] = [];
    session.subscribeTurns("s1", {
      onError: (error) => errors.push(error.message),
      onStatus: (status) => statuses.push(status),
    });
    await vi.advanceTimersByTimeAsync(600_000 - TICKET_RENEW_LEAD_MS);
    expect(fields.tickets()).toBe(2);
    expect(heard).toEqual(["g1", "g2"]);
    // the renewal said no refusal to the stream and closed nothing of it
    expect(errors).toEqual([]);
    expect(statuses).not.toContain("closed");
    expect(port.grantOf("s1")?.grant).toBe("g2");
    port.dispose();
  });

  it("a listener that stopped hears nothing, and dispose lets go of every lease's grant", async () => {
    const fields = door({ "index.openTicket": () => ticket(52811, "g1", Date.now() + 600_000) });
    const port = sessionPortOver(fields, { fetchFn: rosettad().fetchFn });
    const heard: string[] = [];
    port.onGrant((sessionId) => heard.push(sessionId))();
    await port.open("s1");
    expect(heard).toEqual([]);
    port.dispose();
    expect(port.grantOf("s1")).toBeNull();
  });
});

describe("Chat's thread holds a port of its own (HR-R11: one lease per session per port)", () => {
  it("History and Chat reading one session hold two leases, two grants; closing one leaves the other reading", async () => {
    let minted = 0;
    const fields = door({
      "index.openTicket": () => {
        minted += 1;
        return ticket(52811, `g${minted}`, Date.now() + 600_000);
      },
    });
    const rest = rosettad();
    const history = sessionPortOver(fields, { fetchFn: rest.fetchFn });
    const thread = threadPortsOver(fields, { fetchFn: rest.fetchFn });
    const read = await history.open("s1");
    const chat = await thread.sessionPort.open("s1");
    expect(fields.tickets()).toBe(2);
    expect(history.grantOf("s1")?.grant).toBe("g1");
    expect(thread.sessionPort.grantOf("s1")?.grant).toBe("g2");
    history.close("s1");
    expect(history.grantOf("s1")).toBeNull();
    await expect(chat.turns("s1")).resolves.toMatchObject({ session_id: "s1" });
    expect(rest.reads.at(-1)?.authorization).toBe("Rosetta-Grant g2");
    // History's closed lease is handed out no more; the thread's still is
    expect(history.anyClient()).toBeNull();
    expect(thread.sessionPort.anyClient()).not.toBeNull();
    expect(read).not.toBe(chat);
    thread.dispose();
    history.dispose();
  });

  it("the window's thread ports are made once per fieldd client, and a new client lets go of the old", async () => {
    const first = door({ "index.openTicket": () => ticket(52811, "g1", Date.now() + 600_000) });
    const ports = windowThreadPorts(first);
    expect(windowThreadPorts(first)).toBe(ports);
    await ports.sessionPort.open("s1");
    expect(ports.sessionPort.grantOf("s1")).not.toBeNull();
    const second = door({ "index.openTicket": () => ticket(52812, "g2", Date.now() + 600_000) });
    const next = windowThreadPorts(second);
    expect(next).not.toBe(ports);
    expect(ports.sessionPort.grantOf("s1")).toBeNull();
  });

  it("reads the sparks this desktop keeps: a session is asked for here, never by another desktop", async () => {
    const fields = door({ "index.openTicket": () => ticket(52811, "g1", Date.now() + 600_000) });
    const thread = threadPortsOver(fields, { fetchFn: rosettad().fetchFn });
    await thread.sessionPort.open("s1");
    expect(fields.calls.find((call) => call.method === "index.openTicket")?.params).toEqual({
      sessionId: "s1",
    });
    thread.dispose();
  });
});
