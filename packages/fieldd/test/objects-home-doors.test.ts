import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CallerContext } from "@vibefield/contracts";
import { ObjectsHomeSetParams, ObjectsHomeSnapshot } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskObjects } from "../src/objects/desk-objects";
import {
  type ObjectDoorsApi,
  type ObjectDoorsAudit,
  registerObjectDoors,
} from "../src/objects/doors";
import { capture, cleanupWorlds, DOC, type LoggedEvents, world } from "./desk-fixtures";

// WO-3 (2026-11-27) — the per-Mac store: a where-made object's props that stay on this desktop, kept on the object's own
// record behind three `objects.home.*` doors. EL7: every door answers this desktop's own windows alone,
// so an agent's token, a plugin's, the shell's and another desktop's window (a peer daemon forwarding it, the tailnet)
// are each refused. A log line names the board, the key and the props' NAMES, never a value.

afterEach(cleanupWorlds);

const ROWS = ["objects.home.get", "objects.home.set", "objects.home.subscribe"];
const SECRET = "https://mail.example.com/inbox?account=7";
const RUN_ADDRESS = "https://run-page.example/session/42";
const DEVICE = "local-0f3c9a52-8d1e-4b7a-9c3e-2f1a6b5d4e70";

type Handler = (ctx: CallerContext, params: unknown) => unknown;
type SubHandler = (
  ctx: CallerContext,
  params: unknown,
  emit: (payload: unknown, kind?: "delta" | "snapshot") => void,
) => { snapshot: unknown; start?: () => void; dispose(): void };

const ctxOf = (principal: CallerContext["principal"]): CallerContext => ({
  principal,
  transport: "ws-loopback",
  receivedAt: 0,
});
const WINDOW = ctxOf({ kind: "local-token", tokenId: "tok-window", scopes: ["objects.window"] });

function doors(desk: DeskObjects, events: LoggedEvents = []) {
  const rows = new Map<string, Handler>();
  const subs = new Map<string, SubHandler>();
  const audited: unknown[] = [];
  const record: ObjectDoorsAudit["required"] = async (_ctx, mutation, effect) => {
    audited.push(mutation);
    return effect();
  };
  const api: ObjectDoorsApi = {
    register: (method, handler) => rows.set(method, handler as Handler),
    registerSubscription: (method, handler) => subs.set(method, handler as SubHandler),
  };
  registerObjectDoors(api, {
    objects: desk,
    audit: { required: record, revoke: record },
    isWindowToken: (id) => id === "tok-window",
    boardKnown: (docId) => docId === DOC,
    device: () => DEVICE,
    logger: capture(events),
  });
  const ask = async (method: string, ctx: CallerContext, params: unknown) => {
    const row = rows.get(method);
    if (row === undefined) throw new Error(`no row ${method}`);
    return row(ctx, params);
  };
  return { rows, subs, audited, ask };
}

describe("the per-Mac store's doors (WO-3)", () => {
  it("registers its three rows beside the window's other doors", () => {
    const h = world();
    const { rows, subs } = doors(h.desk);
    for (const method of ROWS) expect(rows.has(method) || subs.has(method), method).toBe(true);
  });

  it("refuses an agent's token at every door, whatever scope it holds (EL7)", async () => {
    const h = world();
    const { rows, subs } = doors(h.desk);
    const agents = [
      ctxOf({ kind: "mcp-agent", sessionId: "run-a", scopes: ["objects.window"] }),
      // an agent's PTY token on loopback: a local token, but no window's
      ctxOf({ kind: "local-token", tokenId: "tok-agent", scopes: ["objects.window"] }),
      ctxOf({ kind: "plugin", id: "vibefield.browser-pane", scopes: ["objects.window"] }),
      ctxOf({ kind: "shell-main", tokenId: "tok-window", scopes: ["objects.window"] }),
    ];
    for (const agent of agents) {
      for (const method of ["objects.home.get", "objects.home.set"])
        await expect(
          (async () =>
            rows.get(method)?.(agent, { docId: DOC, key: "k1", patch: { url: SECRET } }))(),
          `${method} ${agent.principal.kind}`,
        ).rejects.toMatchObject({ kind: "FORBIDDEN_SCOPE" });
      expect(() =>
        subs.get("objects.home.subscribe")?.(agent, { docId: DOC }, () => undefined),
      ).toThrowError(/window's own/);
    }
    expect(h.desk.registry.homeOf(DOC, "k1")).toBeUndefined();
  });

  it("refuses a window of another desktop at every door: a peer daemon forwarding it, and the tailnet", async () => {
    const h = world();
    const { rows, subs } = doors(h.desk);
    const elsewhere = [
      {
        ...ctxOf({ kind: "peer-fieldd", deviceId: "01JDESKTOPB0000000000000000" }),
        transport: "ws-tailnet" as const,
        onBehalfOf: { kind: "window" } as never,
      },
      {
        ...ctxOf({ kind: "tailnet", login: "me@example.com", self: true }),
        transport: "ws-tailnet" as const,
      },
      {
        ...ctxOf({ kind: "tailnet-guest", login: "guest@example.com" }),
        transport: "ws-tailnet" as const,
      },
    ];
    for (const window of elsewhere) {
      for (const method of ["objects.home.get", "objects.home.set"])
        await expect(
          (async () =>
            rows.get(method)?.(window, { docId: DOC, key: "k1", patch: { url: SECRET } }))(),
          `${method} ${window.principal.kind}`,
        ).rejects.toMatchObject({ kind: "FORBIDDEN_SCOPE" });
      expect(() =>
        subs.get("objects.home.subscribe")?.(window, { docId: DOC }, () => undefined),
      ).toThrowError(/window's own/);
    }
    expect(h.desk.registry.homeOf(DOC, "k1")).toBeUndefined();
  });

  it("keeps an object's staying props on its record, versioned: a patch, null taking one out, the move's mark", async () => {
    const h = world();
    const { ask } = doors(h.desk);
    await expect(ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" })).resolves.toEqual({
      device: DEVICE,
      entry: null,
    });
    const first = (await ask("objects.home.set", WINDOW, {
      docId: DOC,
      key: "k1",
      patch: { url: SECRET, muted: false, userAgent: "x" },
    })) as { entry: { version: number; props: Record<string, unknown> } };
    expect(first.entry).toEqual({
      key: "k1",
      version: 1,
      props: { url: SECRET, muted: false, userAgent: "x" },
    });
    const second = await ask("objects.home.set", WINDOW, {
      docId: DOC,
      key: "k1",
      patch: { userAgent: null, muted: true },
      moved: true,
    });
    expect(second).toEqual({
      entry: { key: "k1", version: 2, props: { url: SECRET, muted: true }, moved: true },
    });
    await expect(ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" })).resolves.toEqual({
      device: DEVICE,
      ...(second as object),
    });
    // the store is the object's own record: its name, on disk, signed
    const ref = h.desk.registry.find(DOC, "k1");
    expect(ref).toBeDefined();
    expect(h.desk.registry.get(ref as never)?.home).toEqual({
      version: 2,
      props: { url: SECRET, muted: true },
      moved: true,
    });
  });

  it("finds what it kept after fieldd restarts (the record on disk), and a drop leaves nothing but the name", async () => {
    const h = world();
    await doors(h.desk).ask("objects.home.set", WINDOW, {
      docId: DOC,
      key: "k1",
      patch: { binding: { deviceType: "iPhone-17-Pro", runtime: "iOS-26-1" } },
    });
    const again = h.reopen();
    const { ask } = doors(again);
    await expect(ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" })).resolves.toEqual({
      device: DEVICE,
      entry: {
        key: "k1",
        version: 1,
        props: { binding: { deviceType: "iPhone-17-Pro", runtime: "iOS-26-1" } },
      },
    });
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", drop: true }),
    ).resolves.toEqual({ entry: null });
    await expect(ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" })).resolves.toEqual({
      device: DEVICE,
      entry: null,
    });
    const ref = again.registry.find(DOC, "k1");
    expect(ref).toBeDefined();
    expect(again.registry.get(ref as never)?.home).toBeUndefined();
    expect(h.reopen().registry.homeOf(DOC, "k1")).toBeUndefined();
    // a drop of nothing kept answers the same, and keeps no record it did not have
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k9", drop: true }),
    ).resolves.toEqual({ entry: null });
    expect(again.registry.find(DOC, "k9")).toBeUndefined();
  });

  it("answers a board's subscriber the whole list at each change, with the desktop this fieldd is", async () => {
    const h = world();
    const { ask, subs } = doors(h.desk);
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", patch: { url: SECRET } });
    const sent: unknown[] = [];
    const sub = subs.get("objects.home.subscribe")?.(WINDOW, { docId: DOC }, (payload, kind) =>
      sent.push({ payload, kind }),
    );
    expect(ObjectsHomeSnapshot.parse(sub?.snapshot)).toEqual({
      docId: DOC,
      device: DEVICE,
      entries: [{ key: "k1", version: 1, props: { url: SECRET } }],
    });
    sub?.start?.();
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k2", patch: { binding: null } });
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", drop: true });
    expect(sent).toEqual([
      {
        kind: "delta",
        payload: {
          docId: DOC,
          device: DEVICE,
          entries: [
            { key: "k1", version: 1, props: { url: SECRET } },
            { key: "k2", version: 1, props: {} },
          ],
        },
      },
      {
        kind: "delta",
        payload: { docId: DOC, device: DEVICE, entries: [{ key: "k2", version: 1, props: {} }] },
      },
    ]);
    sub?.dispose();
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k3", patch: { url: SECRET } });
    expect(sent).toHaveLength(2);
  });

  it("refuses a board fieldd does not hold, and malformed asks", async () => {
    const h = world();
    const { ask, subs } = doors(h.desk);
    for (const method of ["objects.home.get", "objects.home.set"])
      await expect(
        (async () => ask(method, WINDOW, { docId: "doc-elsewhere", key: "k1", patch: {} }))(),
        method,
      ).rejects.toMatchObject({ kind: "NOT_FOUND" });
    expect(() =>
      subs.get("objects.home.subscribe")?.(WINDOW, { docId: "doc-elsewhere" }, () => undefined),
    ).toThrowError(/no such board/);
    await expect(
      (async () =>
        ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", drop: true, moved: true }))(),
    ).rejects.toMatchObject({ kind: "PRECONDITION_FAILED" });
  });

  it("names the board, the key and the props' names in its log, never a value; and audits no value", async () => {
    const h = world();
    const events: LoggedEvents = [];
    const { ask, audited } = doors(h.desk, events);
    await ask("objects.home.set", WINDOW, {
      docId: DOC,
      key: "k1",
      patch: { url: SECRET, runAddress: RUN_ADDRESS, agentRun: "01JA7RUNAAAAAAAAAAAAAAAAAA" },
      moved: true,
    });
    await ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" });
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", drop: true });
    const said = JSON.stringify({ events, audited });
    for (const value of [SECRET, RUN_ADDRESS, "01JA7RUNAAAAAAAAAAAAAAAAAA", "mail.example.com"])
      expect(said).not.toContain(value);
    expect(events).toEqual(
      expect.arrayContaining([
        {
          event: "fieldd.objects.home_set",
          attrs: {
            docId: DOC,
            key: "k1",
            props: "agentRun,runAddress,url",
            version: 1,
            moved: true,
          },
        },
        { event: "fieldd.objects.home_dropped", attrs: { docId: DOC, key: "k1" } },
      ]),
    );
  });

  it("reads the set fixture the window sends, each ask as the door parses it (EL9)", async () => {
    const sets = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          "../../contracts/fixtures/objects-home-set.valid.json",
        ),
        "utf8",
      ),
    ) as Record<string, unknown>[];
    const h = world();
    const { ask } = doors(h.desk);
    const known = (set: Record<string, unknown>) => ({ ...set, docId: DOC });
    for (const set of sets) {
      expect(ObjectsHomeSetParams.safeParse(known(set)).success).toBe(true);
      await ask("objects.home.set", WINDOW, known(set));
    }
    // the fixture ends on a drop
    expect(h.desk.registry.homeOf(DOC, "peer-a-7")).toBeUndefined();
  });
});
