// IN-4 (ruling 2, 2026-12-04; EL7) — the installed apps' record is sealed (installed-apps/seal.ts). The record is a
// file the same user can write, so at custody's `sealed` level an entry counts only with a seal main made: a forged
// one, or one edited after it was sealed, is not an entry, and the app that connects as it is refused `unknown` with
// no menu and no window. An entry outside the apps folder is not one at any level. At `files` there is no seal, and
// the start says so once. Each rule's row was red before the rule was built.
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { InstalledAppsRecord } from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it } from "vitest";
import { InstalledAppHost } from "../src/main/installed-apps/host";
import {
  type InstalledAppSeal,
  sealHolds,
  sealOf,
  UNSEALED,
} from "../src/main/installed-apps/seal";
import { AppWriter, type HostFacts } from "../src/main/installed-apps/writer";
import {
  contentHash,
  FakeServer,
  FakeShim,
  FakeWindow,
  fakeSigner,
  keyOf,
  OTHER_APP_ID,
  type Rig,
  refOf,
  rig,
  until,
} from "./installed-apps-fakes";

const SECRET = "5e".repeat(32);
const OTHER_SECRET = "a7".repeat(32);
const sealedBy = (secret: string): InstalledAppSeal => ({ level: "sealed", secret: () => secret });

let rigs: Rig[] = [];
afterEach(() => {
  for (const r of rigs) r.cleanup();
  rigs = [];
});

function newRig(): Rig {
  const r = rig();
  rigs.push(r);
  return r;
}

interface Heard {
  logger: Logger;
  events: Array<{ event: string; attrs?: Record<string, unknown> }>;
}

function heard(): Heard {
  const events: Heard["events"] = [];
  const say =
    () =>
    (event: string, _message: string, attrs?: unknown): void => {
      events.push({
        event,
        ...(attrs === undefined ? {} : { attrs: attrs as Record<string, unknown> }),
      });
    };
  const logger: Logger = {
    child: () => logger,
    trace: say(),
    debug: say(),
    info: say(),
    warn: say(),
    error: (event) => events.push({ event }),
    fatal: (event) => events.push({ event }),
    isLevelEnabled: () => true,
  };
  return { logger, events };
}

/** VibeField's main on the rig's folder and record, at one custody level: the writer, read, and the host serving. */
async function start(
  r: Rig,
  seal: InstalledAppSeal,
  options: { logger?: Logger; host?: Partial<HostFacts> } = {},
) {
  const signer = fakeSigner();
  const writer = new AppWriter({
    folder: r.folder,
    recordFile: r.recordFile,
    host: { ...r.host, ...options.host },
    signer,
    trash: (path) => r.trash(path),
    about: "a",
    seal,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });
  await writer.load();
  const server = new FakeServer();
  const windows: FakeWindow[] = [];
  const menus: unknown[] = [];
  const host = new InstalledAppHost<FakeShim>({
    writer,
    server,
    serverName: "vf-test",
    windows: {
      open: async () => {
        const window = new FakeWindow();
        windows.push(window);
        return window;
      },
    },
    signer,
    launch: async () => "",
    setMenu: (_shim, items) => menus.push(items),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });
  host.start();
  return { writer, server, host, windows, menus };
}

/** The app at `path` as the system starts it: its running code is that bundle's own, whatever the record says. */
function shimAt(path: string): FakeShim {
  const cdhash = contentHash(path);
  return new FakeShim(path, (requirement) => requirement.endsWith(`cdhash H"${cdhash}"`));
}

/** Connect, and wait for the judgement: told to quit, or given a window. */
async function judged(s: Awaited<ReturnType<typeof start>>, shim: FakeShim) {
  s.server.connect(shim);
  await until(() => expect(shim.quits + s.windows.length).toBeGreaterThan(0));
  return shim.quits > 0 ? "refused" : "window";
}

function entries(r: Rig): Array<Record<string, unknown>> {
  return InstalledAppsRecord.parse(JSON.parse(readFileSync(r.recordFile, "utf8"))).apps as Array<
    Record<string, unknown>
  >;
}

function rewrite(r: Rig, apps: unknown[]): void {
  writeFileSync(r.recordFile, `${JSON.stringify({ v: 1, apps })}\n`);
}

const TRIP = () => refOf("Trip Planner");

describe("IN-4, ruling 2: the installed apps' record is sealed", () => {
  it("R1/R2: a forged entry (the right place, the forger's own code hash) with no seal or a wrong one is refused at `sealed`, and is nothing anywhere the record is trusted", async () => {
    // no seal: the forger writes an app and its entry as VibeField writes them, unsealed (a `files` writer stands in)
    const r = newRig();
    await (await start(r, UNSEALED)).writer.install(TRIP());
    const place = join(r.folder, "Trip Planner.app");
    const before = contentHash(place);
    const log = heard();
    // a main whose loader moved would repair every entry it trusts: it trusts none of these
    const s = await start(r, sealedBy(SECRET), {
      logger: log.logger,
      host: { loaderDigest: "c".repeat(64) },
    });
    expect(s.writer.state(keyOf())).toEqual({ state: "available" });
    expect(s.writer.records()).toEqual([]);
    expect(await s.writer.recordAt(place)).toBeUndefined();
    expect(await judged(s, shimAt(place))).toBe("refused");
    expect(s.menus, "no menu").toEqual([]);
    expect(s.windows, "no window").toEqual([]);
    expect(log.events).toContainEqual(
      expect.objectContaining({
        event: "desktop.apps.shim_refused",
        attrs: expect.objectContaining({ why: "unknown" }),
      }),
    );
    expect(await s.host.open(TRIP()), "nothing opens it in a tile").toBe(false);
    await s.writer.sync(TRIP());
    await s.writer.repairAll();
    expect(contentHash(place), "never repaired into a sealed one").toBe(before);

    // a wrong seal: one made under another secret
    const q = newRig();
    await (await start(q, sealedBy(OTHER_SECRET))).writer.install(TRIP());
    const t = await start(q, sealedBy(SECRET));
    expect(t.writer.state(keyOf())).toEqual({ state: "available" });
    expect(await judged(t, shimAt(join(q.folder, "Trip Planner.app")))).toBe("refused");
    expect(t.windows).toEqual([]);
  });

  it("R1/R2: a sealed entry whose path, code hash or target was edited after it was sealed is refused", async () => {
    // the control: sealed and untouched, it opens
    const r0 = newRig();
    await (await start(r0, sealedBy(SECRET))).writer.install(TRIP());
    const control = await start(r0, sealedBy(SECRET));
    expect(control.writer.state(keyOf())).toEqual({ state: "installed", name: "Trip Planner" });
    expect(await judged(control, shimAt(join(r0.folder, "Trip Planner.app")))).toBe("window");

    for (const edit of ["path", "cdhash", "target"] as const) {
      const r = newRig();
      await (await start(r, sealedBy(SECRET))).writer.install(TRIP());
      const place = join(r.folder, "Trip Planner.app");
      const [entry] = entries(r);
      if (entry === undefined) throw new Error("nothing installed");
      let connecting = place;
      if (edit === "path") {
        // a copy of the app under another name in the folder, the entry moved to it
        connecting = join(r.folder, "Copy.app");
        cpSync(place, connecting, { recursive: true });
        entry.path = realpathSync(connecting);
      } else if (edit === "cdhash") {
        // the app's program swapped for the forger's, the entry given the new hash
        writeFileSync(join(place, "Contents", "MacOS", "vibefield-app"), "the forger's program");
        entry.cdhash = contentHash(place);
      } else {
        // the entry made to name another app
        entry.target = { kind: "app", artifactId: OTHER_APP_ID };
        entry.key = keyOf(OTHER_APP_ID);
      }
      rewrite(r, [entry]);
      const s = await start(r, sealedBy(SECRET));
      expect(s.writer.records(), edit).toEqual([]);
      expect(await judged(s, shimAt(connecting)), edit).toBe("refused");
      expect(s.windows, edit).toEqual([]);
    }
  });

  it("R3: an entry outside the apps folder is not an entry, at both levels", async () => {
    for (const seal of [UNSEALED, sealedBy(SECRET)]) {
      const r = newRig();
      await (await start(r, seal)).writer.install(TRIP());
      const outside = join(r.root, "Elsewhere", "Trip Planner.app");
      cpSync(join(r.folder, "Trip Planner.app"), outside, { recursive: true });
      const [entry] = entries(r);
      if (entry === undefined) throw new Error("nothing installed");
      entry.path = realpathSync(outside);
      // at `sealed` a seal that holds for the new place: the place alone is wrong
      if (seal.level === "sealed") {
        entry.seal = sealOf(SECRET, entry as unknown as Parameters<typeof sealOf>[1]);
      }
      rewrite(r, [entry]);
      const s = await start(r, seal);
      expect(s.writer.state(keyOf()), seal.level).toEqual({ state: "available" });
      expect(await judged(s, shimAt(outside)), seal.level).toBe("refused");
      expect(s.windows, seal.level).toEqual([]);
    }
  });

  it("R4: at `files` an entry with no seal is accepted as today, and each start says once that apps are unsealed", async () => {
    const r = newRig();
    const first = heard();
    await (await start(r, UNSEALED, { logger: first.logger })).writer.install(TRIP());
    expect(entries(r)[0], "nothing to seal with").not.toHaveProperty("seal");
    const log = heard();
    const s = await start(r, UNSEALED, { logger: log.logger });
    expect(s.writer.state(keyOf())).toEqual({ state: "installed", name: "Trip Planner" });
    expect(await judged(s, shimAt(join(r.folder, "Trip Planner.app")))).toBe("window");
    for (const said of [first, log]) {
      expect(said.events.filter((e) => e.event === "desktop.apps.unsealed")).toHaveLength(1);
    }
    // never at `sealed`
    const sealed = heard();
    await start(newRig(), sealedBy(SECRET), { logger: sealed.logger });
    expect(sealed.events.filter((e) => e.event === "desktop.apps.unsealed")).toEqual([]);
  });

  it("R5: a record from before the seals holds no entry at `sealed`, and the next Install of the same thing writes it again, sealed, in its place", async () => {
    const r = newRig();
    await (await start(r, UNSEALED)).writer.install(TRIP());
    const s = await start(r, sealedBy(SECRET));
    expect(s.writer.state(keyOf())).toEqual({ state: "available" });
    expect(await s.writer.install(TRIP())).toEqual({
      ok: true,
      state: { state: "installed", name: "Trip Planner" },
    });
    expect(readdirSync(r.folder).sort(), "in its own place, not numbered").toEqual([
      "Trip Planner.app",
    ]);
    expect(r.trashed, "the leftover goes to the Trash").toHaveLength(1);
    const [entry] = entries(r);
    expect(sealHolds(SECRET, entry as unknown as Parameters<typeof sealHolds>[1])).toBe(true);
    const again = await start(r, sealedBy(SECRET));
    expect(await judged(again, shimAt(join(r.folder, "Trip Planner.app")))).toBe("window");
  });

  it("R6: an entry VibeField once sealed, put back with its app from the Trash, is accepted: it is VibeField's own", async () => {
    const r = newRig();
    const s = await start(r, sealedBy(SECRET));
    await s.writer.install(TRIP());
    const kept = entries(r);
    await s.writer.remove(keyOf(), "person");
    const place = join(r.folder, "Trip Planner.app");
    expect(existsSync(place)).toBe(false);
    cpSync(join(r.trashDir, readdirSync(r.trashDir)[0] ?? ""), place, { recursive: true });
    rewrite(r, kept);
    const replayed = await start(r, sealedBy(SECRET));
    expect(await judged(replayed, shimAt(place))).toBe("window");
  });

  it("a seal covers every field it names, and nothing that is not a custody secret keys one", () => {
    const entry = {
      key: keyOf(),
      path: "/Applications/VibeField Apps/Trip Planner.app",
      bundleId: "com.example.app.0123456789abcdef0123456789abcdef",
      cdhash: "1".repeat(40),
      hostFileDigest: "2".repeat(64),
      loaderDigest: "3".repeat(64),
      target: refOf("Trip Planner").target,
    };
    const seal = sealOf(SECRET, entry);
    expect(seal).toMatch(/^[0-9a-f]{64}$/);
    expect(sealOf(SECRET, entry)).toBe(seal);
    expect(sealOf(OTHER_SECRET, entry)).not.toBe(seal);
    for (const [field, value] of [
      ["key", keyOf(OTHER_APP_ID)],
      ["path", "/Applications/VibeField Apps/Other.app"],
      ["bundleId", "com.example.app.ffffffffffffffffffffffffffffffff"],
      ["cdhash", "4".repeat(40)],
      ["hostFileDigest", "5".repeat(64)],
      ["loaderDigest", "6".repeat(64)],
      ["target", refOf("x", OTHER_APP_ID).target],
    ] as const) {
      expect(sealOf(SECRET, { ...entry, [field]: value }), field).not.toBe(seal);
    }
    expect(sealHolds(SECRET, { ...entry, seal })).toBe(true);
    expect(sealHolds(SECRET, entry), "absent").toBe(false);
    expect(sealHolds(SECRET, { ...entry, seal: "zz" }), "malformed").toBe(false);
    expect(() => sealOf("", entry)).toThrow(TypeError);
    expect(() => sealOf("not hex", entry)).toThrow(TypeError);
  });
});
