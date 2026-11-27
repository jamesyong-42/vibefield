import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type DeleteStoreResponse,
  ROSETTA_STORE_NAMES,
  StoresResponse,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import type { SystemAudit } from "../src/agent-runtime";
import type { AuditMutation } from "../src/audit-service";
import { type RemnantDecision, RemnantSweep, remnantDecision } from "../src/index-remnant";

// HR-V2 (vfs-4r, 2026-11-27; S15.6, S4.3) — the remnant's guard. The split's remnant (`_legacy`) can hold the only copy
// of a session whose agent file is gone, and its delete cannot be undone: it is deleted only when one answer of
// rosetta's list of stores says the split is done, exactly 0 sessions were left unassigned, and the remnant is one
// this build knows. Each row is one of the six the plan names, or holds that no value is defaulted to 0. No temp root,
// no daemon: the store client is a fake that records every call.

const done = (
  over: Record<string, unknown> = {},
  legacy: unknown = { state: "serving", bytes: 734003200 },
) => ({
  format: 2,
  stores: [],
  legacy,
  split: { state: "done", stores_done: 7, stores_total: 7, unassigned_sessions: 0, ...over },
});
const kept = (decision: RemnantDecision): string => (decision.remove ? "remove" : decision.why);

interface Calls {
  stores: number;
  deletes: string[];
  audits: AuditMutation[];
}

/** A sweep over a fake client: `answers` is what each `stores()` gives (an Error is thrown), `deletes` what each
 * delete does (an Error is thrown; a promise is awaited). */
function sweepOver(
  answers: unknown[],
  deletes: (DeleteStoreResponse | Error | Promise<DeleteStoreResponse>)[] = [],
) {
  const calls: Calls = { stores: 0, deletes: [], audits: [] };
  const audit: SystemAudit = async (mutation, effect) => {
    calls.audits.push(mutation);
    return await effect();
  };
  const sweep = new RemnantSweep({
    client: {
      stores: async () => {
        const answer = answers[Math.min(calls.stores, answers.length - 1)];
        calls.stores += 1;
        if (answer instanceof Error) throw answer;
        return answer as StoresResponse;
      },
      deleteStore: async (name: string) => {
        const next = deletes[calls.deletes.length] ?? new Error("no delete scripted");
        calls.deletes.push(name);
        if (next instanceof Error) throw next;
        return await next;
      },
    },
    audit,
  });
  return { sweep, calls };
}
const deleted = (bytes: number | null = 734003200): DeleteStoreResponse => ({
  deleted: ROSETTA_STORE_NAMES.LEGACY,
  sessions: 0,
  bytes,
  removed: true,
});

describe("remnantDecision (S15.6): every condition read where it stands, nothing defaulted", () => {
  it("split running: no delete", async () => {
    expect(kept(remnantDecision(done({ state: "running" })))).toBe("split-running");
    const { sweep, calls } = sweepOver([done({ state: "running", unassigned_sessions: 0 })]);
    expect(await sweep.atReady()).toEqual({ state: "kept", why: "split-running" });
    expect(calls.deletes).toEqual([]);
    expect(calls.audits).toEqual([]);
  });

  it("unassigned_sessions above 0, absent, or not a number: no delete", async () => {
    expect(kept(remnantDecision(done({ unassigned_sessions: 1 })))).toBe("unassigned");
    expect(kept(remnantDecision(done({ unassigned_sessions: 41 })))).toBe("unassigned");
    for (const odd of [undefined, null, "0", "", false, [], {}, -1, 0.5, Number.NaN, Infinity])
      expect(kept(remnantDecision(done({ unassigned_sessions: odd }))), String(odd)).toBe(
        "unassigned-unknown",
      );
    const { unassigned_sessions: _count, ...uncounted } = done().split;
    const absent = { ...done(), split: uncounted };
    expect("unassigned_sessions" in absent.split).toBe(false);
    expect(kept(remnantDecision(absent))).toBe("unassigned-unknown");
    // the tolerant mirror keeps an absent count absent: through the contract's schema it still deletes nothing
    expect(kept(remnantDecision(StoresResponse.parse(absent)))).toBe("unassigned-unknown");
    const { sweep, calls } = sweepOver([absent, done({ unassigned_sessions: 3 })]);
    expect(await sweep.atReady()).toEqual({ state: "kept", why: "unassigned-unknown" });
    expect(await sweep.atReady()).toEqual({ state: "kept", why: "unassigned" });
    expect(calls.deletes).toEqual([]);
  });

  it("split null: no delete — and absent, and not an object", async () => {
    expect(kept(remnantDecision({ ...done(), split: null }))).toBe("no-split");
    const { split: _gone, ...absent } = done();
    expect(kept(remnantDecision(absent))).toBe("no-split");
    expect(kept(remnantDecision({ ...done(), split: "done" }))).toBe("no-split");
    expect(kept(remnantDecision({ ...done(), split: [] }))).toBe("no-split");
    for (const answer of [null, undefined, "stores", 7, []])
      expect(kept(remnantDecision(answer))).toBe("no-answer");
    const { sweep, calls } = sweepOver([{ ...done(), split: null }]);
    expect(await sweep.atReady()).toEqual({ state: "kept", why: "no-split" });
    expect(calls.deletes).toEqual([]);
  });

  it("a legacy.state it does not know: no delete — and a split state it does not know, and no remnant", async () => {
    for (const state of ["unknown", "deleting", "SERVING", "", undefined, null, 1])
      expect(kept(remnantDecision(done({}, { state, bytes: 10 }))), String(state)).toBe(
        "legacy-unknown",
      );
    for (const state of ["unknown", "Done", "finished", "", undefined, null])
      expect(kept(remnantDecision(done({ state }))), String(state)).toBe("split-unknown");
    expect(kept(remnantDecision(done({}, null)))).toBe("no-legacy");
    const { legacy: _remnant, ...noRemnant } = done();
    expect(kept(remnantDecision(noRemnant))).toBe("no-legacy");
    expect(kept(remnantDecision(done({}, "serving")))).toBe("no-legacy");
    // through the mirror an unknown word reads `unknown`, and still deletes nothing
    const parsed = StoresResponse.parse(
      done({ state: "merging" }, { state: "archived", bytes: 1 }),
    );
    expect(kept(remnantDecision(parsed))).toBe("split-unknown");
    expect(kept(remnantDecision(StoresResponse.parse(done({}, { state: "archived" }))))).toBe(
      "legacy-unknown",
    );
    const { sweep, calls } = sweepOver([done({}, { state: "archived" })]);
    expect(await sweep.atReady()).toEqual({ state: "kept", why: "legacy-unknown" });
    expect(calls.deletes).toEqual([]);
  });

  it("done and exactly 0: one delete of _legacy, audited index.legacy.removed {bytes}", async () => {
    expect(remnantDecision(done())).toEqual({ remove: true, bytes: 734003200 });
    expect(remnantDecision(done({}, { state: "kept" }))).toEqual({ remove: true, bytes: null });
    expect(remnantDecision(done({}, { state: "kept", bytes: "9" }))).toEqual({
      remove: true,
      bytes: null,
    });
    expect(remnantDecision(StoresResponse.parse(done()))).toEqual({
      remove: true,
      bytes: 734003200,
    });
    const { sweep, calls } = sweepOver([done()], [deleted(734003200)]);
    expect(await sweep.atReady()).toEqual({ state: "removed", bytes: 734003200, removed: true });
    expect(calls.deletes).toEqual([ROSETTA_STORE_NAMES.LEGACY]);
    expect(calls.audits).toEqual([
      {
        action: "index.legacy.removed",
        target: { kind: "index", id: "legacy" },
        attrs: { bytes: 734003200 },
      },
    ]);
    // once it is gone the list says so, and nothing more is deleted
    const after = sweepOver([done({}, null)]);
    expect(await after.sweep.atReady()).toEqual({ state: "kept", why: "no-legacy" });
    expect(after.calls.deletes).toEqual([]);
  });

  it("a failed delete is tried again at the next ready, never two at once", async () => {
    const { sweep, calls } = sweepOver(
      [done()],
      [new Error("409 invalid_transition"), deleted(null)],
    );
    expect(await sweep.atReady()).toEqual({ state: "failed", step: "delete" });
    expect(calls.deletes).toHaveLength(1);
    // the next ready reads the list again, decides again, and deletes once
    expect(await sweep.atReady()).toEqual({ state: "removed", bytes: 734003200, removed: true });
    expect(calls.stores).toBe(2);
    expect(calls.deletes).toEqual([ROSETTA_STORE_NAMES.LEGACY, ROSETTA_STORE_NAMES.LEGACY]);
    // two readies while a delete is in flight: one sweep, one delete
    let release: (value: DeleteStoreResponse) => void = () => undefined;
    const slow = new Promise<DeleteStoreResponse>((resolve) => {
      release = resolve;
    });
    const busy = sweepOver([done()], [slow]);
    const first = busy.sweep.atReady();
    const second = busy.sweep.atReady();
    expect(second).toBe(first);
    await Promise.resolve();
    release(deleted());
    expect(await first).toEqual({ state: "removed", bytes: 734003200, removed: true });
    expect(busy.calls.stores).toBe(1);
    expect(busy.calls.deletes).toHaveLength(1);
    // and a third ready after it starts a sweep of its own
    expect((await busy.sweep.atReady()).state).toBe("failed");
    expect(busy.calls.stores).toBe(2);
  });

  it("a list that does not answer deletes nothing, and the next ready asks again", async () => {
    const { sweep, calls } = sweepOver([new Error("ECONNREFUSED"), done()], [deleted()]);
    expect(await sweep.atReady()).toEqual({ state: "failed", step: "stores" });
    expect(calls.deletes).toEqual([]);
    expect((await sweep.atReady()).state).toBe("removed");
  });

  it("a ledger that will not record the act deletes nothing", async () => {
    const calls: string[] = [];
    const sweep = new RemnantSweep({
      client: {
        stores: async () => done() as StoresResponse,
        deleteStore: async (name) => {
          calls.push(name);
          return deleted();
        },
      },
      audit: async () => {
        throw new Error("ledger unavailable");
      },
    });
    expect(await sweep.atReady()).toEqual({ state: "failed", step: "delete" });
    expect(calls).toEqual([]);
  });

  it("the guard names no other store, and its file reads no clock", () => {
    const text = readFileSync(join(import.meta.dirname, "../src/index-remnant.ts"), "utf8");
    // the one store it ever deletes is the contracts' remnant name
    expect(text.match(/deleteStore\(/g)).toHaveLength(1);
    expect(text).toContain("deleteStore(ROSETTA_STORE_NAMES.LEGACY)");
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/\?\?\s*0\b|\|\|\s*0\b/);
    expect(code).not.toMatch(/\bDate\b|\bMath\.random\b/);
  });
});
