import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type IndexEnrollmentRecordV2, LAYOUT } from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexService } from "../src/agent-index";
import type { RosettadState, RosettadSupervisor } from "../src/rosettad-supervisor";
import { recordEnv, testRecord } from "./index-record-fixture";

// AC-D8 (thinking-ar-agent-catalog.md §5.2, §13) — the index service reads the daemon's enrollment refusal so the
// daemon can come up. The refusal names a root, and a real root under a user's data directory is longer than the
// supervisor's 256-char failure-detail budget per line, so the reason ("unknown agent kind") is cut off there; the
// supervisor keeps `--enroll …` lines whole on the state (`enrollRefusals`) and that is what the service reads.
//
// HR-V2 (vfs-3b, 2026-11-28; S15.3 as amended, LEAD-DECISIONS-2 §11.3): changed in the open for the record of stores.
// The line is rosetta's format-2 refusal (`store "<name>" source #<n> (kind "<k>", root "<r>"): unknown agent kind`);
// the KIND is refused, once per boot: every source of it leaves its store's `sources` and is kept whole in the
// store's `withheld`, and every store stays (I9). The format-1 line still retires the root it names (a format-1 file
// stays on disk only until the first format-2 publish).

const PROTOCOL = 30;
const KIND = "hermes";
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "vf-index-refusal-"));
  dirs.push(dir);
  const user = join(dir, "users", "a-fuid-with-a-long-name-0123456789abcdef");
  const dataRoot = join(
    user,
    "agents",
    "profiles",
    "ghost",
    "9a3d7c1e-2b4f-4a6c-8d0e-1f2a3b4c5d6e-and-some-more-characters-for-good-measure",
  );
  mkdirSync(dataRoot, { recursive: true });
  const enrollPath = join(user, ...LAYOUT.INDEX_ENROLLMENT_FILE);
  const logger = createNoopLogger();
  const refusedKinds = new Set<string>();
  const store = testRecord(enrollPath, {
    logger,
    seeded: true,
    env: () => recordEnv({ refusedKinds, homes: [join(user, ...LAYOUT.SPARK_HOMES_DIR)] }),
  });
  store.enrollRoot({
    kind: KIND,
    dataRoot,
    set: "ghost",
    label: "Ghost",
    profileId: "hermes:1",
  });
  store.publish();
  const events = new EventEmitter();
  const requestRestart = vi.fn(async () => null);
  const phase = "ready";
  const supervisor = Object.assign(events, {
    health: () => ({ phase, detail: null, pid: 4242, protocolVersion: PROTOCOL }),
    state: () => ({}),
    requestRestart,
  }) as unknown as RosettadSupervisor;
  const index = new IndexService({
    supervisor,
    record: store,
    refusedKinds,
    expectedProtocolVersion: PROTOCOL,
    logger,
  });
  const refusal = `--enroll ${enrollPath}: store "profile-ghost" source #1 (kind "${KIND}", root ${JSON.stringify(dataRoot)}): unknown agent kind`;
  expect(refusal.length).toBeGreaterThan(256);
  const transition = (over: Partial<RosettadState>): RosettadState => ({
    phase: "restarting",
    detail: `rosettad exited (2) — ${refusal.slice(0, 256)}`,
    pid: null,
    protocolVersion: null,
    origin: null,
    announce: null,
    enrollRefusals: [],
    ...over,
  });
  const record = (): IndexEnrollmentRecordV2 => JSON.parse(readFileSync(enrollPath, "utf8"));
  const profile = () => record().stores.find((each) => each.name === "profile-ghost");
  return {
    dir,
    dataRoot,
    enrollPath,
    store,
    events,
    requestRestart,
    index,
    refusal,
    transition,
    record,
    profile,
    refusedKinds,
  };
}

describe("AC-D8, HR-V2 — the daemon's refusal is read in full and the kind is left out", () => {
  it("a `restarting` transition carrying the whole refusal line refuses the kind: its source leaves `sources` for `withheld`, the store stays; the supervisor's own retry relaunches (no restart request)", async () => {
    const { events, requestRestart, index, refusal, transition, profile, refusedKinds, dataRoot } =
      setup();
    expect(profile()?.sources).toMatchObject([{ kind: KIND, root: dataRoot, label: "Ghost" }]);
    events.emit("transition", transition({ enrollRefusals: [refusal] }));
    expect([...refusedKinds]).toEqual([KIND]);
    expect(profile()?.sources).toEqual([]);
    expect(profile()?.withheld).toMatchObject([
      { kind: KIND, root: dataRoot, label: "Ghost", profile_id: "hermes:1" },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).not.toHaveBeenCalled();
    index.dispose();
  });

  it("the real daemon's line, prefixed `rosettad: `, its root JSON-quoted with an escape in it, is read", async () => {
    const { events, index, transition, profile, refusedKinds } = setup();
    const line = `rosettad: --enroll x: store "profile-ghost" source #1 (kind "${KIND}", root "/srv/a \\"quoted\\" root"): unknown agent kind`;
    events.emit("transition", transition({ enrollRefusals: [line] }));
    expect([...refusedKinds]).toEqual([KIND]);
    expect(profile()?.sources).toEqual([]);
    index.dispose();
  });

  it("a record write that fails inside the daemon's exit handler (a full disk) does not escape the emit — the refusal stands in memory and is written at the next refusal", async () => {
    const { events, requestRestart, index, refusal, transition, profile, store } = setup();
    const failing = vi.spyOn(store, "publish").mockImplementationOnce(() => {
      throw new Error("ENOSPC: no space left on device");
    });
    expect(() =>
      events.emit("transition", transition({ phase: "restarting", enrollRefusals: [refusal] })),
    ).not.toThrow();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(profile()?.sources).toHaveLength(1); // on disk, still
    events.emit("transition", transition({ phase: "failed", enrollRefusals: [refusal] }));
    expect(profile()?.sources).toEqual([]);
    expect(profile()?.withheld).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).toHaveBeenCalledTimes(1);
    index.dispose();
  });

  it("the owed restart's launch failing is the supervisor's own honest word, never an unhandled rejection", async () => {
    const { events, requestRestart, index, refusal, transition, profile } = setup();
    requestRestart.mockRejectedValueOnce(new Error("EBUSY: an orphan's directory is in use"));
    events.emit("transition", transition({ phase: "failed", enrollRefusals: [refusal] }));
    expect(profile()?.sources).toEqual([]);
    // vitest fails the run on an unhandled rejection: reaching the assertion
    // below after the deferred launch rejected is the witness
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requestRestart).toHaveBeenCalledTimes(1);
    index.dispose();
  });

  it("the truncated failure detail alone is not enough on a real path — the reason was cut off — and nothing is refused", async () => {
    const { events, index, transition, profile, refusedKinds } = setup();
    events.emit("transition", transition({ enrollRefusals: [] }));
    expect(refusedKinds.size).toBe(0);
    expect(profile()?.sources).toHaveLength(1);
    index.dispose();
  });

  it("a `failed` transition (the intensity window closed) refuses the kind and asks for ONE restart, deferred past the supervisor's own bookkeeping; the same line again asks nothing more (once per kind per boot)", async () => {
    const { events, requestRestart, index, refusal, transition, profile } = setup();
    events.emit("transition", transition({ phase: "failed", enrollRefusals: [refusal] }));
    expect(profile()?.sources).toEqual([]);
    expect(requestRestart).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).toHaveBeenCalledTimes(1);
    const written = readFileSync(setupPath(index), "utf8");
    events.emit("transition", transition({ phase: "failed", enrollRefusals: [refusal] }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).toHaveBeenCalledTimes(1);
    expect(readFileSync(setupPath(index), "utf8")).toBe(written);
    index.dispose();
  });

  it("the supervisor's real order — `restarting` refuses, then `failed` arrives with the SAME consumed lines — still asks the one owed restart; a `ready` in between cancels it", async () => {
    const { events, requestRestart, index, refusal, transition, profile } = setup();
    events.emit("transition", transition({ phase: "restarting", enrollRefusals: [refusal] }));
    expect(profile()?.sources).toEqual([]);
    events.emit("transition", transition({ phase: "failed", enrollRefusals: [refusal] }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).toHaveBeenCalledTimes(1);
    index.dispose();
    const fresh = setup();
    fresh.events.emit(
      "transition",
      fresh.transition({ phase: "restarting", enrollRefusals: [fresh.refusal] }),
    );
    fresh.events.emit(
      "transition",
      fresh.transition({ phase: "ready", detail: null, enrollRefusals: [] }),
    );
    fresh.events.emit(
      "transition",
      fresh.transition({ phase: "failed", enrollRefusals: [fresh.refusal] }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fresh.requestRestart).not.toHaveBeenCalled();
    fresh.index.dispose();
  });

  it("a format-1 record's line still retires the root it names, with the refusal (AC-D8); a `ready` transition is ignored; dispose stops listening", async () => {
    const { events, requestRestart, index, transition, store, dataRoot } = setup();
    const other = `--enroll x: runtime #1 (kind "${KIND}", data_root ${JSON.stringify(`${dataRoot}-other`)}): unknown agent kind`;
    events.emit("transition", transition({ enrollRefusals: [other] }));
    expect(store.roots()).toHaveLength(1);
    const line = other.replace("-other", "");
    events.emit("transition", transition({ enrollRefusals: [line] }));
    expect(store.roots()).toEqual([]);
    expect(store.retired()).toMatchObject([
      {
        kind: KIND,
        profile_id: "hermes:1",
        refused: { detail: expect.stringContaining("unknown agent kind") },
      },
    ]);
    index.dispose();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).not.toHaveBeenCalled();
  });
});

// S15.6 and S15.5 as amended (HR-V2, vfs-3b, 2026-11-28): a record the daemon refuses at a start for anything but an
// unknown kind. Before the daemon took a record in this process (the boot's start) that is the lost-record road;
// later in the process the bytes it took are known, and the file goes back to them as after a reload's 400.
describe("HR-V2 — a record the daemon refuses at a start: the lost-record road at the boot, a rollback after a take", () => {
  /** rosetta's refusal of a record at its start that names no unknown kind (S1 `source-root-own`) */
  const refusalOf = (path: string) =>
    `--enroll ${path}: store "out-codex" source #1 (kind "codex", root "/stand-in/home/.codex"): is the kind's own root or inside it; leave \`root\` out`;
  const asideIn = (path: string) =>
    readdirSync(dirname(path)).filter((name) => name.includes(".refused-"));

  it("a record taken, a later change whose reload was deferred, then refused at the next start: the file holds the taken bytes again, nothing is set aside, and what was brought in is kept", async () => {
    const { events, requestRestart, index, transition, store, enrollPath } = setup();
    // a generation launched on the record and came up ready: the daemon took it
    events.emit("transition", transition({ phase: "starting", detail: null }));
    events.emit("transition", transition({ phase: "ready", detail: null }));
    const taken = readFileSync(enrollPath, "utf8");
    // a later change on disk that the daemon did not take now (its reload deferred)
    expect(store.bringIn(["codex"], "2026-11-28T10:00:00.000Z")).toBe(true);
    expect(store.publish().changed).toBe(true);
    expect(readFileSync(enrollPath, "utf8")).not.toBe(taken);
    // a crash restart, a 409's restart or `system.index.restart`: the next start refuses it
    events.emit(
      "transition",
      transition({
        phase: "restarting",
        detail: "rosettad exited (2)",
        enrollRefusals: [refusalOf(enrollPath)],
      }),
    );
    expect(readFileSync(enrollPath, "utf8")).toBe(taken);
    expect(asideIn(enrollPath)).toEqual([]);
    expect(store.needsSeed()).toBe(false);
    expect([...store.broughtIn().keys()]).toEqual(["codex"]);
    expect(index.refusedRecord()).toEqual({ by: "daemon", rule: "start" });
    // the supervisor's own retry relaunches on the bytes put back
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).not.toHaveBeenCalled();
    index.dispose();
  });

  it("the supervisor's real order after a take: `restarting` refuses and is rolled back, then `failed` repeats the same lines: nothing is set aside, the taken bytes stay, and ONE restart is asked; a new generation's refusal is its own", async () => {
    const { events, requestRestart, index, transition, store, enrollPath } = setup();
    events.emit("transition", transition({ phase: "starting", detail: null }));
    events.emit("transition", transition({ phase: "ready", detail: null }));
    const taken = readFileSync(enrollPath, "utf8");
    store.bringIn(["codex"], "2026-11-28T10:00:00.000Z");
    store.publish();
    const lines = [refusalOf(enrollPath)];
    events.emit("transition", transition({ phase: "restarting", enrollRefusals: lines }));
    events.emit("transition", transition({ phase: "failed", enrollRefusals: lines }));
    expect(readFileSync(enrollPath, "utf8")).toBe(taken);
    expect(asideIn(enrollPath)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestRestart).toHaveBeenCalledTimes(1);
    // the restart's generation (its spawn clears the lines) refuses the bytes the daemon took: nothing to roll back
    // to, so the lost-record road
    events.emit(
      "transition",
      transition({ phase: "restarting", detail: null, enrollRefusals: [] }),
    );
    events.emit("transition", transition({ phase: "restarting", enrollRefusals: lines }));
    expect(asideIn(enrollPath)).toHaveLength(1);
    expect(store.needsSeed()).toBe(true);
    index.dispose();
  });

  it("before the daemon took a record in this process, the same refusal takes the lost-record road: set aside with its bytes, the start record, and the seed owed", async () => {
    const { events, index, transition, store, enrollPath } = setup();
    const refused = readFileSync(enrollPath, "utf8");
    events.emit(
      "transition",
      transition({
        phase: "restarting",
        detail: "rosettad exited (2)",
        enrollRefusals: [refusalOf(enrollPath)],
      }),
    );
    const aside = asideIn(enrollPath);
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dirname(enrollPath), aside[0] as string), "utf8")).toBe(refused);
    expect(store.needsSeed()).toBe(true);
    expect(JSON.parse(readFileSync(enrollPath, "utf8"))).toMatchObject({
      format: 2,
      stores: [],
      seed_owed: true,
    });
    index.dispose();
  });

  it("a later start that refuses the very bytes the daemon took (nothing to roll back to) takes the lost-record road, once per boot", async () => {
    const { events, index, transition, store, enrollPath } = setup();
    events.emit("transition", transition({ phase: "starting", detail: null }));
    events.emit("transition", transition({ phase: "ready", detail: null }));
    events.emit(
      "transition",
      transition({
        phase: "restarting",
        detail: "rosettad exited (2)",
        enrollRefusals: [refusalOf(enrollPath)],
      }),
    );
    expect(asideIn(enrollPath)).toHaveLength(1);
    expect(store.needsSeed()).toBe(true);
    index.dispose();
  });
});

/** the record's path, through the view the service keeps */
function setupPath(index: IndexService): string {
  return (index as unknown as { opts: { record: { path(): string } } }).opts.record.path();
}
