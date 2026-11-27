import { ROSETTA_STORE_NAMES } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { SystemAudit } from "./agent-runtime";
import type { StoreClientPort } from "./history-ports";

// HR-V2 (vfs-4r, 2026-11-27; S15.6, S4.3; PLAN Q2 as ruled): THE REMNANT'S GUARD. rosetta's first start on format 2
// splits today's index into stores and keeps what it held as a remnant, `_legacy`, served read-only and never written
// again. The remnant can hold the ONLY copy of a session whose agent file is gone, and its delete cannot be undone.
// So fieldd deletes it (`POST /api/stores/_legacy/delete`, audited `index.legacy.removed {bytes}`) only when ONE
// `GET /api/stores` answer says, all at once: the split is an object whose `state` is exactly `done`; its
// `unassigned_sessions` is there, is a number, and is exactly 0; the remnant is an object whose `state` is `serving`
// or `kept`. Anything else deletes nothing, and no value is ever defaulted to 0: the mirror of that answer is tolerant
// (a field it cannot read is absent, a word it does not know is `unknown`), so absence must never read as "none left".
// With unassigned sessions the remnant stays, and goes only with "Clear all of History" (vh-4b), never here.
//
// The decision is `remnantDecision`, pure, over the raw answer. The sweep is the one act: at every ready (vfs-4 calls
// it and decides nothing), one at a time; a delete that fails is tried again at the next ready, never twice at once.

/** Why the remnant stays. Each is a reason to delete nothing. */
export type RemnantKeep =
  /** the answer is not an object */
  | "no-answer"
  /** no split: `split` null, absent or not an object */
  | "no-split"
  /** the split is still running: `_legacy` still serves every session */
  | "split-running"
  /** a split `state` this build does not know, or none */
  | "split-unknown"
  /** `unassigned_sessions` absent, not a number, or not a whole number from 0 */
  | "unassigned-unknown"
  /** sessions no store selects live only in the remnant */
  | "unassigned"
  /** no remnant: `legacy` null, absent or not an object */
  | "no-legacy"
  /** a remnant `state` this build does not know, or none */
  | "legacy-unknown";

export type RemnantDecision =
  | { readonly remove: true; readonly bytes: number | null }
  | { readonly remove: false; readonly why: RemnantKeep };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The rule of S15.6, over one `GET /api/stores` answer as it came (the raw body, or its tolerant mirror). Every
 * condition is read where it stands and tested for exactly what it must be; nothing is defaulted. */
export function remnantDecision(stores: unknown): RemnantDecision {
  const keep = (why: RemnantKeep): RemnantDecision => ({ remove: false, why });
  if (!isObject(stores)) return keep("no-answer");
  const split = stores["split"];
  if (!isObject(split)) return keep("no-split");
  const state = split["state"];
  if (state === "running") return keep("split-running");
  if (state !== "done") return keep("split-unknown");
  const unassigned = split["unassigned_sessions"];
  if (typeof unassigned !== "number" || !Number.isSafeInteger(unassigned) || unassigned < 0)
    return keep("unassigned-unknown");
  if (unassigned !== 0) return keep("unassigned");
  const legacy = stores["legacy"];
  if (!isObject(legacy)) return keep("no-legacy");
  if (legacy["state"] !== "serving" && legacy["state"] !== "kept") return keep("legacy-unknown");
  const bytes = legacy["bytes"];
  return {
    remove: true,
    bytes: typeof bytes === "number" && Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null,
  };
}

/** What one sweep came to. */
export type RemnantOutcome =
  /** deleted (`removed` false: rosetta finishes removing the folder in the background, S4.1) */
  | { readonly state: "removed"; readonly bytes: number | null; readonly removed: boolean }
  | { readonly state: "kept"; readonly why: RemnantKeep }
  /** the answer could not be read, or the delete failed: tried again at the next ready */
  | { readonly state: "failed"; readonly step: "stores" | "delete" };

export interface RemnantSweepOptions {
  /** the index service's bearer fetch of rosetta's store routes (S15.7) */
  readonly client: Pick<StoreClientPort, "stores" | "deleteStore">;
  /** the ledger's system actor: the delete runs inside it, so it is recorded before it is done */
  readonly audit: SystemAudit;
  readonly logger?: Logger | undefined;
}

/** The sweep at every ready. One at a time: a call while a sweep runs answers that sweep, so the remnant is never
 * deleted twice at once. A sweep that failed leaves nothing behind: the next ready reads the answer again and decides
 * again. */
export class RemnantSweep {
  readonly #opts: RemnantSweepOptions;
  readonly #logger: Logger;
  #running: Promise<RemnantOutcome> | null = null;

  constructor(opts: RemnantSweepOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
  }

  atReady(): Promise<RemnantOutcome> {
    if (this.#running !== null) return this.#running;
    const run = this.#sweep().finally(() => {
      this.#running = null;
    });
    this.#running = run;
    return run;
  }

  async #sweep(): Promise<RemnantOutcome> {
    let answer: unknown;
    try {
      answer = await this.#opts.client.stores();
    } catch (error) {
      this.#logger.warn(
        "fieldd.index.legacy.stores_unread",
        "rosetta's list of stores did not answer; the remnant is left for the next ready",
        { reason: reasonOf(error) },
      );
      return { state: "failed", step: "stores" };
    }
    const decision = remnantDecision(answer);
    if (!decision.remove) return { state: "kept", why: decision.why };
    try {
      const done = await this.#opts.audit(
        {
          action: "index.legacy.removed",
          target: { kind: "index", id: "legacy" },
          attrs: { bytes: decision.bytes },
        },
        () => this.#opts.client.deleteStore(ROSETTA_STORE_NAMES.LEGACY),
        (answered) => ({
          outcome: "succeeded",
          attrs: { bytes: answered.bytes ?? null, removed: answered.removed },
        }),
      );
      const bytes = typeof done.bytes === "number" ? done.bytes : decision.bytes;
      this.#logger.info("fieldd.index.legacy.removed", "The split's remnant is removed", {
        bytes,
        removed: done.removed,
      });
      return { state: "removed", bytes, removed: done.removed };
    } catch (error) {
      this.#logger.warn(
        "fieldd.index.legacy.remove_failed",
        "The split's remnant was not removed; it is tried again at the next ready",
        { reason: reasonOf(error) },
      );
      return { state: "failed", step: "delete" };
    }
  }
}

/** An error's class name or code, never its message (it may carry a path). */
function reasonOf(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" || typeof code === "number"
      ? `${error.name}:${code}`
      : error.name;
  }
  return typeof error;
}
