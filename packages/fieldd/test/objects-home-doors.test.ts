import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CallerContext } from "@vibefield/contracts";
import {
  OBJECT_HOME_LIMITS,
  ObjectsHomeSetParams,
  ObjectsHomeSnapshot,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskObjects } from "../src/objects/desk-objects";
import {
  type ObjectDoorsApi,
  type ObjectDoorsAudit,
  registerObjectDoors,
} from "../src/objects/doors";
import { RecordSigner } from "../src/signed-record";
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

function doors(
  desk: DeskObjects,
  events: LoggedEvents = [],
  device: () => string | undefined = () => DEVICE,
) {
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
    device,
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

  it("BP-S5b: a pane's browser profile is kept by the window alone; an agent's switch is refused and keeps nothing (EL7)", async () => {
    // BP-S5b (2026-11-28; DESIGN.md §8 "A switch": only the person switches, and the store that keeps it refuses an
    // agent): the profile a pane opens in is one of its staying props, so the switch is this door's write
    const h = world();
    const { ask, rows } = doors(h.desk);
    const switched = { docId: DOC, key: "k1", patch: { profile: "p-work00000000000000" } };
    for (const agent of [
      ctxOf({ kind: "mcp-agent", sessionId: "run-a", scopes: ["objects.window"] }),
      ctxOf({ kind: "local-token", tokenId: "tok-agent", scopes: ["objects.window"] }),
    ])
      await expect(
        (async () => rows.get("objects.home.set")?.(agent, switched))(),
        agent.principal.kind,
      ).rejects.toMatchObject({ kind: "FORBIDDEN_SCOPE" });
    expect(h.desk.registry.homeOf(DOC, "k1")).toBeUndefined();
    await expect(ask("objects.home.set", WINDOW, switched)).resolves.toMatchObject({
      entry: { key: "k1", props: { profile: "p-work00000000000000" } },
    });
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

  // ── WO mend A, 2026-11-28 ──────────────────────────────────────────────────────────────────────────────────────
  it("says UNAVAILABLE at every door while this desktop's id is not kept in its data folder, and keeps nothing (A4)", async () => {
    const h = world();
    const { ask, subs } = doors(h.desk, [], () => undefined);
    const unavailable = {
      kind: "UNAVAILABLE",
      details: { service: "objects.home", state: "device-id-not-kept" },
    };
    await expect(ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" })).rejects.toMatchObject(
      unavailable,
    );
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", patch: { url: SECRET } }),
    ).rejects.toMatchObject(unavailable);
    expect(() => subs.get("objects.home.subscribe")?.(WINDOW, { docId: DOC }, () => {})).toThrow(
      expect.objectContaining(unavailable),
    );
    expect(h.desk.registry.homeOf(DOC, "k1")).toBeUndefined();
    expect(h.desk.registry.find(DOC, "k1")).toBeUndefined();
  });

  it("marks a kept entry gone and takes the mark back; a gone entry is kept GONE_KEEP_MS from its mark, never dropped wholesale at a start (A11; WO mend A2, cost 4)", async () => {
    const clock = { now: 1_000_000 };
    const h = world({ now: () => clock.now });
    const { ask } = doors(h.desk);
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", patch: { url: SECRET } });
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k2", patch: { url: RUN_ADDRESS } });
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", gone: true }),
    ).resolves.toMatchObject({
      entry: { key: "k1", gone: true, goneAt: 1_000_000, props: { url: SECRET } },
    });
    // an undo brought k2 back after it was marked: the mark is taken back, nothing else changed
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k2", gone: true });
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k2", gone: false }),
    ).resolves.toEqual({ entry: { key: "k2", version: 3, props: { url: RUN_ADDRESS } } });
    // the mark is refused for an object kept nothing for, and names none
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k9", gone: true }),
    ).rejects.toMatchObject({ kind: "NOT_FOUND" });
    expect(h.desk.registry.find(DOC, "k9")).toBeUndefined();
    // a start within the keep finds it: another desktop's undo may still bring its object back
    clock.now += OBJECT_HOME_LIMITS.GONE_KEEP_MS;
    expect(h.reopen().registry.homeOf(DOC, "k1")?.props).toEqual({ url: SECRET });
    // a start past it drops its values and keeps its name
    clock.now += 1;
    const again = h.reopen();
    expect(again.registry.homeOf(DOC, "k1")).toBeUndefined();
    expect(again.registry.find(DOC, "k1")).toBeDefined();
    expect(again.registry.homeOf(DOC, "k2")?.props).toEqual({ url: RUN_ADDRESS });
    expect(h.reopen().registry.homeOf(DOC, "k1")).toBeUndefined();
  });

  it("keeps what a move took once, with its mark, and never changes it after; a frame carries it (the put-back, bounded)", async () => {
    const h = world();
    const { ask, subs } = doors(h.desk);
    await ask("objects.home.set", WINDOW, {
      docId: DOC,
      key: "k1",
      patch: { url: SECRET },
      moved: true,
      took: { url: SECRET },
    });
    // a navigation after the move changes what is kept, never what was taken; a second take is not kept
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "k1", patch: { url: RUN_ADDRESS } });
    await ask("objects.home.set", WINDOW, {
      docId: DOC,
      key: "k1",
      patch: {},
      moved: true,
      took: { url: RUN_ADDRESS },
    });
    expect(h.desk.registry.homeOf(DOC, "k1")).toMatchObject({
      props: { url: RUN_ADDRESS },
      moved: true,
      took: { url: SECRET },
    });
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k2", patch: {}, took: { url: SECRET } }),
    ).rejects.toMatchObject({ kind: "PRECONDITION_FAILED" });
    const frame = subs.get("objects.home.subscribe")?.(WINDOW, { docId: DOC }, () => {});
    expect(
      ObjectsHomeSnapshot.parse(frame?.snapshot).entries.find((e) => e.key === "k1")?.took,
    ).toEqual({ url: SECRET });
    expect(h.reopen().registry.homeOf(DOC, "k1")?.took).toEqual({ url: SECRET });
  });

  it("keeps props for no more objects of one board than its bound, counting no gone entry: the oldest gone go first (A11; WO mend A2, R10)", async () => {
    const clock = { now: 5_000 };
    const h = world({ now: () => clock.now });
    const { ask } = doors(h.desk);
    for (let i = 0; i < OBJECT_HOME_LIMITS.ENTRIES; i += 1)
      h.desk.registry.setHome(DOC, `k${i}`, { patch: { muted: true } });
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "one-more", patch: { muted: true } }),
    ).rejects.toMatchObject({ kind: "RESOURCE_EXHAUSTED" });
    expect(h.desk.registry.find(DOC, "one-more")).toBeUndefined();
    // one already kept still changes
    await expect(
      ask("objects.home.set", WINDOW, { docId: DOC, key: "k0", patch: { muted: false } }),
    ).resolves.toMatchObject({ entry: { key: "k0", version: 2 } });
    // two leave the board, k7 first: a new object's props are kept, and the oldest gone entry goes for them
    h.desk.registry.markHomeGone(DOC, "k7", true);
    clock.now += 10;
    h.desk.registry.markHomeGone(DOC, "k3", true);
    await ask("objects.home.set", WINDOW, { docId: DOC, key: "one-more", patch: { muted: true } });
    expect(h.desk.registry.homeOf(DOC, "k7")).toBeUndefined();
    expect(h.desk.registry.homeOf(DOC, "k3")?.gone).toBe(true);
    expect(h.desk.registry.homeOf(DOC, "one-more")?.props).toEqual({ muted: true });
    expect(h.desk.registry.homesOn(DOC)).toHaveLength(OBJECT_HOME_LIMITS.ENTRIES);
  });

  it("leaves kept props it cannot read as they are: never served, every write over them refused, named in the frame's unread, kept through other writes (WO mend A2, R7)", async () => {
    const h = world();
    const ref = h.refOf("k1");
    const file = join(h.root, "objects", `${ref.slice("vf:obj/".length)}.json`);
    const { signature: _was, ...body } = JSON.parse(readFileSync(file, "utf8"));
    const later = { version: 3, props: { url: SECRET }, moved: "a later word" };
    const malformed = { ...body, home: later };
    const signer = new RecordSigner({ keyPath: join(h.root, "objects.key") });
    writeFileSync(file, JSON.stringify({ ...malformed, signature: signer.sign(malformed) }), {
      mode: 0o600,
    });
    const again = h.reopen();
    const { ask, subs } = doors(again);
    await expect(ask("objects.home.get", WINDOW, { docId: DOC, key: "k1" })).resolves.toMatchObject(
      {
        entry: null,
      },
    );
    for (const set of [
      { docId: DOC, key: "k1", patch: { url: RUN_ADDRESS } },
      { docId: DOC, key: "k1", gone: true },
      { docId: DOC, key: "k1", drop: true },
    ])
      await expect(ask("objects.home.set", WINDOW, set)).rejects.toMatchObject({
        kind: "PRECONDITION_FAILED",
      });
    const frame = subs.get("objects.home.subscribe")?.(WINDOW, { docId: DOC }, () => {});
    expect(ObjectsHomeSnapshot.parse(frame?.snapshot)).toMatchObject({
      entries: [],
      unread: ["k1"],
    });
    // a write of the record's name (its kind) keeps the kept props as they were read
    again.registry.setKind(ref, "vibefield.browser-pane");
    expect(JSON.parse(readFileSync(file, "utf8")).home).toEqual(later);
    expect(h.reopen().registry.unreadOn(DOC)).toEqual(["k1"]);
  });

  it("names every unread key in a frame, past the live entries' bound, and refuses a write over each (WO mend A3, 2026-11-28, T7)", async () => {
    const h = world();
    const signer = new RecordSigner({ keyPath: join(h.root, "objects.key") });
    const later = { version: 3, props: { url: SECRET }, moved: "a later word" };
    const keys = Array.from(
      { length: OBJECT_HOME_LIMITS.ENTRIES + 1 },
      (_, i) => `k${String(i).padStart(3, "0")}`,
    );
    for (const key of keys) {
      const ref = h.refOf(key);
      const file = join(h.root, "objects", `${ref.slice("vf:obj/".length)}.json`);
      const { signature: _was, ...body } = JSON.parse(readFileSync(file, "utf8"));
      const malformed = { ...body, home: later };
      writeFileSync(file, JSON.stringify({ ...malformed, signature: signer.sign(malformed) }), {
        mode: 0o600,
      });
    }
    const again = h.reopen();
    const { ask, subs } = doors(again);
    const frame = subs.get("objects.home.subscribe")?.(WINDOW, { docId: DOC }, () => {});
    const snapshot = ObjectsHomeSnapshot.parse(frame?.snapshot);
    expect(snapshot.unread).toEqual(keys);
    // the 257th as the first: nothing is written over it
    await expect(
      ask("objects.home.set", WINDOW, {
        docId: DOC,
        key: keys.at(-1),
        patch: { url: RUN_ADDRESS },
      }),
    ).rejects.toMatchObject({ kind: "PRECONDITION_FAILED" });
  });
});
