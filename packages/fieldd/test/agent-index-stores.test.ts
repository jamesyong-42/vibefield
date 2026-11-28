// HR-V2 (vfs-3b, 2026-11-28; S15.5 to S15.7, S16 items 4 and 6, LEAD-DECISIONS-3 §J2, §N, §Q5) — THE INDEX SERVICE ON
// STORES. fieldd's own bearer fetch on rosetta's four store routes (`StoreClientPort`); a change published, then
// reloaded (200 takes it, 400 rolls the file back, 409 restarts, 503 waits for the next start); the boot order of a
// lost record (the start record, the list at the ready, the seed, the publish, the reload); the setup moment
// `history-kept` before the first format-2 publish; and `clearedAt` said only once the daemon took the record.
//
// A real supervisor over the scripted rosettad (`fake-rosettad.mjs`, its format 2 by vfs-3c's letter, S23 item 6),
// with a request log and its `FAKE_ROSETTAD_STORES` knob, and a real record at a temp user root. No agent id literal:
// the marks name the scripted catalog's agents through the catalog.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  type IndexEnrollmentRecordV2,
  LAYOUT,
  type SessionMarkFacts,
  type SessionTombFacts,
} from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexService } from "../src/agent-index";
import { IndexRecord } from "../src/index-record";
import { RosettadSupervisor, type RosettadTimings } from "../src/rosettad-supervisor";
import { recordEnv } from "./index-record-fixture";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-rosettad.mjs");
const T: Partial<RosettadTimings> = {
  STARTUP_TIMEOUT_MS: 6_000,
  SHUTDOWN_TIMEOUT_MS: 2_000,
  KILL_WAIT_MS: 1_000,
  RESTART_BASE_MS: 20,
  RESTART_MAX_MS: 80,
  STABLE_AFTER_MS: 10_000,
  RESTART_MAX: 3,
  RESTART_WINDOW_MS: 5_000,
};
/** the catalog's agent for a rosetta kind, never a literal id */
const agentOf = (kind: string): string => {
  const row = AGENT_CATALOG.find((each) => each.seams.rosetta?.kind === kind);
  if (row === undefined) throw new Error(`no catalog row reads ${kind}`);
  return row.id;
};
const CX = "codex";
const CODEX = agentOf(CX);

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) {
    try {
      await fn();
    } catch {
      /* a stopped daemon is fine */
    }
  }
  cleanup = [];
});

const until = async (cond: () => boolean, ms = 8_000, what = "condition"): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error(`until(${what}): never held within ${ms}ms`);
    await new Promise((r) => setTimeout(r, 15));
  }
};

/** A user root, the scripted daemon's knob and request log, and the marks a test scripts. */
function world() {
  const root = mkdtempSync(join(tmpdir(), "vf-index-stores-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const user = join(root, "users", "f1");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const knob = join(root, "stores.json");
  const requests = join(root, "requests.log");
  writeFileSync(knob, "{}");
  writeFileSync(requests, "");
  const w = {
    user,
    home,
    path: join(user, ...LAYOUT.INDEX_ENROLLMENT_FILE),
    live: [] as SessionMarkFacts[],
    tombs: [] as SessionTombFacts[],
    script(value: unknown): void {
      writeFileSync(knob, JSON.stringify(value));
    },
    asked(): string[] {
      return readFileSync(requests, "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => line.slice(line.indexOf(" ") + 1));
    },
    onDisk(): IndexEnrollmentRecordV2 {
      return JSON.parse(readFileSync(w.path, "utf8")) as IndexEnrollmentRecordV2;
    },
    record(): IndexRecord {
      return new IndexRecord({
        path: w.path,
        env: () => recordEnv({ home, homes: [join(user, ...LAYOUT.SPARK_HOMES_DIR)] }),
        marks: { live: () => w.live, tombs: () => w.tombs },
        logger: createNoopLogger(),
      });
    },
    supervisor(): RosettadSupervisor {
      const sup = new RosettadSupervisor({
        bin: "/nonexistent/rosettad-stand-in",
        dbPath: join(user, ...LAYOUT.INDEX_DB),
        announceDir: join(user, ...LAYOUT.INDEX_DAEMONS_DIR),
        tokenFile: join(user, ...LAYOUT.INDEX_TOKEN_FILE),
        grantKeyFile: join(user, ...LAYOUT.INDEX_GRANT_KEY_FILE),
        expectedProtocolVersion: PROTOCOL_VERSION,
        home,
        enrollFile: w.path,
        timings: T,
        spawnProcess: ((_bin: string, args: readonly string[], options: object) =>
          spawn(process.execPath, [FAKE, ...args], {
            ...options,
            env: {
              ...process.env,
              FAKE_ROSETTAD_MODE: "ok",
              FAKE_ROSETTAD_STORES: knob,
              FAKE_ROSETTAD_REQUEST_LOG: requests,
            },
          }) as ChildProcess) as unknown as typeof spawn,
      });
      cleanup.push(() => sup.stop());
      return sup;
    },
    service(
      record: IndexRecord,
      supervisor: RosettadSupervisor | null,
      historyKept?: () => void,
    ): IndexService {
      const index = new IndexService({
        supervisor,
        record,
        expectedProtocolVersion: PROTOCOL_VERSION,
        ...(historyKept !== undefined ? { historyKept } : {}),
      });
      cleanup.push(() => index.dispose());
      return index;
    },
  };
  return w;
}

const mark = (agent: string, session: string, over: Partial<SessionMarkFacts> = {}) =>
  ({
    agent,
    session,
    set: "native",
    cwd: "/work/app",
    at: "2026-11-28T05:00:00.000Z",
    learned: "spawn",
    ...over,
  }) satisfies SessionMarkFacts;

/** a fieldd's boot on what is on disk: the record, the service, the launch, the ready */
async function boot(w: ReturnType<typeof world>) {
  const record = w.record();
  const supervisor = w.supervisor();
  const index = w.service(record, supervisor);
  index.prepareStart();
  await supervisor.start();
  await until(() => supervisor.health().phase === "ready", 8_000, "ready");
  await index.seeded();
  return { record, supervisor, index };
}

describe("the store routes by fieldd's own bearer (S15.7 StoreClientPort)", () => {
  it("stores() and storeSessions() read the list and every page of a store's sessions", async () => {
    const w = world();
    w.live = [mark(CODEX, "c1")];
    const sessions = Array.from({ length: 5_001 }, (_, i) => ({
      kind: CX,
      root: null,
      runtime_id: "rt-codex-native",
      native_session_id: `n${String(i).padStart(5, "0")}`,
      session_id: `s${String(i).padStart(5, "0")}`,
      cwd: null,
      first_at: null,
      last_at: null,
      bytes: null,
    }));
    w.script({ stores: { "here-codex": { sessions } } });
    const { record, index } = await boot(w);
    await until(() => record.written() && !record.needsSeed(), 8_000, "seeded");
    const listed = await index.stores();
    expect(listed.stores.map((row) => [row.name, row.state])).toEqual([["here-codex", "live"]]);
    const rows = await index.storeSessions("here-codex");
    expect(rows).toHaveLength(5_001);
    expect(new Set(rows.map((row) => row.session_id)).size).toBe(5_001);
    expect(
      w.asked().filter((url) => url.startsWith("/api/stores/here-codex/sessions")),
    ).toHaveLength(2);
  });

  it("deleteStore resolves only with a 200's answer, and throws on a 404, a 409 and a daemon that does not answer (LEAD-DECISIONS-3 §Q5.2 item 8)", async () => {
    const w = world();
    w.script({ stores: { "here-old": { state: "retired", bytes: 7 } } });
    const { supervisor, index } = await boot(w);
    await expect(index.deleteStore("here-old")).resolves.toMatchObject({
      deleted: "here-old",
      removed: true,
    });
    // gone now: not listed, a 404
    await expect(index.deleteStore("here-old")).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    // a store the record names is refused 409 by the door
    w.live = [mark(CODEX, "c1")];
    await index.apply();
    expect(w.onDisk().stores.map((store) => store.name)).toEqual(["here-codex"]);
    await expect(index.deleteStore("here-codex")).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    await supervisor.stop();
    await expect(index.deleteStore("here-codex")).rejects.toMatchObject({ kind: "UNAVAILABLE" });
  });
});

describe("a change, published and reloaded (S15.6)", () => {
  it("200 takes the record into the running daemon (no restart), and the reload's selected rows go to the spine", async () => {
    const w = world();
    const { record, supervisor, index } = await boot(w);
    await until(() => record.written(), 8_000, "seeded");
    const pid = supervisor.health().pid;
    const heard: string[] = [];
    index.onSelected((rows) => heard.push(...rows.map((row) => row.native_session_id)));
    w.live = [mark(CODEX, "c1")];
    const outcome = await index.apply();
    expect(outcome.state).toBe("applied");
    expect(heard).toEqual(["c1"]);
    expect(supervisor.health().pid).toBe(pid);
    expect(index.refusedRecord()).toBeNull();
  });

  it("400 rolls the file back to the last record the daemon took, and the refusal is said; 409 restarts the daemon on the record; 503 leaves it for the next start", async () => {
    const w = world();
    const { record, supervisor, index } = await boot(w);
    await until(() => record.written(), 8_000, "seeded");
    const taken = readFileSync(w.path, "utf8");
    w.script({ reload: { status: 400 } });
    w.live = [mark(CODEX, "c1")];
    const refused = await index.apply();
    expect(refused.state).toBe("rolled-back");
    expect(readFileSync(w.path, "utf8")).toBe(taken);
    expect(index.refusedRecord()).toEqual({ by: "daemon", rule: "reload" });

    w.script({ reload: { status: 503 } });
    const deferred = await index.apply();
    expect(deferred.state).toBe("deferred");
    expect(w.onDisk().stores.map((store) => store.name)).toEqual(["here-codex"]);

    w.script({ reload: { status: 409 } });
    const pid = supervisor.health().pid;
    const restarting = await index.apply();
    expect(restarting.state).toBe("restarting");
    await until(
      () => supervisor.health().phase === "ready" && supervisor.health().pid !== pid,
      8_000,
      "restarted",
    );
    // the generation that came up on it took it
    w.script({});
    await until(() => index.refusedRecord() === null, 8_000, "taken at the ready");
  });
});

describe("the boot order of a lost record (S15.5 as amended; LEAD-DECISIONS-3 §N, §K)", () => {
  it("a fieldd that dies between the start record and the seed boots again with needsSeed() true, publishes nothing that names a generation before the list is read, and the reload after its publish applies the seeded record", async () => {
    const w = world();
    w.live = [mark(CODEX, "c1")];
    // the first fieldd: the start record, then it dies before the daemon came up
    const first = w.record();
    w.service(first, null).prepareStart();
    expect(w.onDisk()).toMatchObject({ format: 2, stores: [], delete: [], seed_owed: true });
    // rosetta's data root holds the second generation of This Mac's store, and the first one retired
    w.script({
      stores: {
        "here-codex": { state: "retired" },
        "here-codex-g2": { state: "retired" },
      },
    });
    const record = w.record();
    expect(record.needsSeed()).toBe(true);
    const supervisor = w.supervisor();
    const index = w.service(record, supervisor);
    index.prepareStart();
    expect(w.onDisk().seed_owed).toBe(true);
    await supervisor.start();
    await until(() => supervisor.health().phase === "ready", 8_000, "ready");
    await index.seeded();
    expect(record.written()).toBe(true);
    const asked = w.asked();
    const listedAt = asked.indexOf("/api/stores");
    const reloadAt = asked.findIndex((url) => url.startsWith("/api/enrollment/reload"));
    expect(listedAt).toBeGreaterThanOrEqual(0);
    expect(reloadAt).toBeGreaterThan(listedAt);
    const onDisk = w.onDisk();
    expect(onDisk).not.toHaveProperty("seed_owed");
    expect(onDisk.stores.map((store) => store.name)).toEqual(["here-codex-g2"]);
    expect(onDisk.delete).toEqual(["here-codex"]);
    await until(() => index.refusedRecord() === null && record.bytes() !== null, 8_000, "taken");
    // the reload applied it: the deleted generation is gone from the list, the named one stays
    const listed = (await index.stores()).stores.map((row) => row.name);
    expect(listed).toContain("here-codex-g2");
    expect(listed).not.toContain("here-codex");
  });

  it("seeding restores no decision: nothing is brought in by it (LEAD-DECISIONS-3 §J1)", async () => {
    const w = world();
    w.script({ stores: { "out-codex": { state: "retired" } } });
    const { record } = await boot(w);
    await until(() => record.written(), 8_000, "seeded");
    expect(record.broughtIn().size).toBe(0);
    expect(w.onDisk().brought_in ?? []).toEqual([]);
  });
});

describe("the setup moment history-kept, before the first format-2 publish (HR-D31; LEAD-DECISIONS-3 §N line 3)", () => {
  it("it is owed before the publish, and a fieldd that dies between the two finds the format-1 file again and owes the same", () => {
    const w = world();
    mkdirSync(dirname(w.path), { recursive: true });
    writeFileSync(w.path, `${JSON.stringify({ format: 1, enabled_kinds: [], runtimes: [] })}\n`);
    const order: string[] = [];
    const record = w.record();
    const publish = vi.spyOn(record, "publish").mockImplementationOnce(() => {
      order.push("publish");
      throw new Error("the fieldd died here");
    });
    w.service(record, null, () => order.push("history-kept")).prepareStart();
    expect(order).toEqual(["history-kept", "publish"]);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(JSON.parse(readFileSync(w.path, "utf8")).format).toBe(1);
    // the next boot owes the same, and writes the moment again before its publish
    const again = w.record();
    expect(again.migrationOwed()).toEqual({ historyKeptOwed: true });
    const next: string[] = [];
    w.service(again, null, () => next.push("history-kept")).prepareStart();
    expect(next).toEqual(["history-kept"]);
    expect(w.onDisk().format).toBe(2);
    expect(again.migrationOwed()).toBeNull();
  });

  it("a setup ledger that cannot be written stops the publish: the format-1 file stays, and the moment stays owed", () => {
    const w = world();
    mkdirSync(dirname(w.path), { recursive: true });
    writeFileSync(w.path, `${JSON.stringify({ format: 1, enabled_kinds: [], runtimes: [] })}\n`);
    const record = w.record();
    w.service(record, null, () => {
      throw new Error("ENOSPC");
    }).prepareStart();
    expect(JSON.parse(readFileSync(w.path, "utf8")).format).toBe(1);
    expect(record.migrationOwed()).toEqual({ historyKeptOwed: true });
  });
});

describe("IndexStatus.clearedAt is the cleared_at of the last record the daemon took (S16 item 6; LEAD-DECISIONS-3 §J2)", () => {
  it("after clear() and before apply() the old value; after applied the new one; after a restart on that record the new one", async () => {
    const w = world();
    w.live = [mark(CODEX, "c1")];
    const { record, supervisor, index } = await boot(w);
    await until(() => record.written() && record.bulks().length > 0, 8_000, "seeded");
    await until(() => index.refusedRecord() === null, 8_000, "taken");
    expect((await index.status()).clearedAt).toBeUndefined();
    const at = "2026-11-28T06:30:00.000Z";
    w.tombs = [{ agent: CODEX, session: "c1", bulk: `ran:${CX}`, store: "here-codex", at }];
    w.live = [];
    record.clear(`ran:${CX}`, at);
    expect((await index.status()).clearedAt).toBeUndefined();
    // the reload holds its answer: the status asked while it is in flight still says the old value
    w.script({ reload: { hold_ms: 400 } });
    const applying = index.apply();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await index.status()).clearedAt).toBeUndefined();
    expect((await applying).state).toBe("applied");
    expect((await index.status()).clearedAt).toBe(Date.parse(at));
    // a fieldd that starts again on that record says it once the daemon came up ready on it
    await supervisor.stop();
    w.script({});
    const reborn = await boot(w);
    await until(() => reborn.index.refusedRecord() === null, 8_000, "taken");
    const status = await reborn.index.status();
    expect(status.clearedAt).toBe(Date.parse(at));
    expect(existsSync(w.path)).toBe(true);
  });
});
