import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  DeleteStoreResponse,
  ReloadResponse,
  SessionMarkFacts,
  SessionTombFacts,
  StoresResponse,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import type {
  BulkDef,
  BulkId,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "../src/history-ports";

// HR-V2 (2026-11-26; S15) — the sets: the ports every clear is built to, the one rule that says which bulk a session
// belongs to, the renderer of rosetta's enrollment record (format 2) and the validator that refuses a record which
// breaks rosetta's rules or VibeField's own invariants. Each row is named by what it holds (`I1: …`, `S1: …`, `P1: …`).
// The module is pure, so there is no temp root and no daemon here.

const source = (name: string): string =>
  readFileSync(join(import.meta.dirname, "../src", name), "utf8");

/** Every module a source file names in an `import … from` or an `export … from`, with whether it is types only. */
function modulesOf(text: string): { from: string; typesOnly: boolean }[] {
  const found: { from: string; typesOnly: boolean }[] = [];
  for (const match of text.matchAll(
    /^(import|export)\s+(type\s+)?(?:[^;]*?\s+from\s+)?["']([^"']+)["'];/gm,
  ))
    found.push({ from: match[3] ?? "", typesOnly: match[2] !== undefined });
  return found;
}

describe("the ports the clears build to (S15.7)", () => {
  it("P3: history-ports.ts imports types from the contracts alone, and holds no statement that runs", () => {
    const text = source("history-ports.ts");
    const modules = modulesOf(text);
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.map((row) => row.from)).toEqual(modules.map(() => "@vibefield/contracts"));
    expect(modules.every((row) => row.typesOnly)).toBe(true);
    // BulkId is the contracts' own type, re-exported, never declared a second time
    expect(text).toMatch(/^export type \{ BulkId \} from "@vibefield\/contracts";$/m);
    expect(text).not.toMatch(/^export type BulkId\s*=/m);
    // every top-level statement is an import of types, a type or an interface
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/^(?:export\s+)?(?:const|let|var|function|class|enum|declare)\b/m);
    expect(code).not.toMatch(/^import\s+(?!type\b)/m);
  });

  it("P3: one fake of each port satisfies its type, and LiveRunsPort answers settled() before it is asked who is live", async () => {
    const bulk: BulkId = "ran:some-kind";
    const def = {
      id: bulk,
      store: "here-some-kind",
      kind: "some-kind",
    } satisfies BulkDef;
    const applied: ReloadResponse = { format: 2, stores: [], selected: [], removed_sessions: 0 };
    const record = {
      bulks: () => [def],
      bringIn: (kinds: readonly string[], _at: string) => kinds.length > 0,
      clear: (_bulk: BulkId, _at: string) => ({ deleting: def.store, next: `${def.store}-g2` }),
      endProfile: (_set: string, mode: "clear" | "keep", _at: string) => ({
        deleting: mode === "clear" ? "profile-work" : null,
      }),
      apply: async (): Promise<ReloadOutcome> => ({ state: "applied", response: applied }),
      members: (_bulk: BulkId) => [{ agent: "a", session: "s", set: "native" }],
      unfinished: () => [{ bulk, store: def.store }],
    } satisfies BulkRecordPort;
    const runs = {
      settled: () => false,
      liveIn: (_bulk: BulkId) => [{ runtimeRunId: "r-1" }],
      stopIn: async (_bulk: BulkId) => ({ stopped: 1, remaining: 0 }),
    } satisfies LiveRunsPort;
    const stores: StoresResponse = { format: 2, stores: [] };
    const deleted: DeleteStoreResponse = { deleted: "x", sessions: 0, bytes: null, removed: true };
    const client = {
      stores: async () => stores,
      storeSessions: async (_name: string) => [],
      reloadEnrollment: async (_waitMs?: number) => applied,
      deleteStore: async (_name: string) => deleted,
    } satisfies StoreClientPort;
    const live: SessionMarkFacts[] = [];
    const tombs: SessionTombFacts[] = [];
    const marks = {
      live: () => live,
      tombs: () => tombs,
      tombstone: (
        rows: readonly { agent: string; session: string; set?: string }[],
        _of: { bulk: string; store: string },
      ) => rows.length,
      isMarked: (_agent: string, _session: string) => false,
    } satisfies MarksPort;

    // the three members of LiveRunsPort, `settled` first: a clear asks it before it reads who is live
    expect(Object.keys(runs)).toEqual(["settled", "liveIn", "stopIn"]);
    expect(runs.settled()).toBe(false);
    expect(record.clear(bulk, "2026-11-26T06:30:00Z")).toEqual({
      deleting: "here-some-kind",
      next: "here-some-kind-g2",
    });
    expect(record.endProfile("work", "keep", "2026-11-26T06:30:00Z")).toEqual({ deleting: null });
    expect((await record.apply()).state).toBe("applied");
    expect(await client.storeSessions("here-some-kind")).toEqual([]);
    expect(marks.tombstone([{ agent: "a", session: "s" }], { bulk, store: def.store })).toBe(1);
    // there is no `forget`: a deleted name stays in the record for good
    expect(Object.keys(record)).toEqual([
      "bulks",
      "bringIn",
      "clear",
      "endProfile",
      "apply",
      "members",
      "unfinished",
    ]);
  });

  it("P3: a switch over ReloadOutcome is complete: the compiler holds its four states", () => {
    const words = (outcome: ReloadOutcome): string => {
      switch (outcome.state) {
        case "applied":
          return `applied ${outcome.response.stores.length}`;
        case "rolled-back":
          return `rolled back: ${outcome.reason}`;
        case "restarting":
          return "restarting";
        case "deferred":
          return "deferred";
        default: {
          // a fifth state would not be `never` here, and this file would stop compiling
          const none: never = outcome;
          return none;
        }
      }
    };
    const response: ReloadResponse = { format: 2, stores: [], selected: [], removed_sessions: 0 };
    expect(
      (
        [
          { state: "applied", response },
          { state: "rolled-back", reason: "store-in-delete" },
          { state: "restarting" },
          { state: "deferred" },
        ] satisfies ReloadOutcome[]
      ).map(words),
    ).toEqual(["applied 0", "rolled back: store-in-delete", "restarting", "deferred"]);
  });
});
