import { INDEX_SETS } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { ReloadOutcome } from "./history-ports";

// HR-V2 (vfs-4, 2026-11-28; S15.6): THE SETS, LIVE. Every change of the marks record (a session that ran here, a
// clear's tombs) re-renders the enrollment record; when the record changed it is published, then, with the daemon
// ready, reloaded into it (`IndexService.refresh`). A burst is coalesced for INDEX_SETS.RELOAD_COALESCE_MS (250 ms),
// one flight runs at a time, and a change that arrives during a flight is queued ONCE: the flight after it renders
// everything that came. The doors' own changes (a bring-in, a profile's root) go through `IndexService.apply`, which
// runs one at a time with these. What a refresh answers is the index service's (S15.6: 200 taken, 400 rolled back,
// 409 restarted, 503 or not ready left to the next start); a refresh that throws (a render refused, a disk that did
// not take the file) is logged, and the next change tries again.

export interface IndexSetsLiveOptions {
  /** publish when the record changed, then reload: `IndexService.refresh` (null when nothing changed) */
  readonly refresh: () => Promise<ReloadOutcome | null>;
  /** the burst window, ms (INDEX_SETS.RELOAD_COALESCE_MS) */
  readonly coalesceMs?: number | undefined;
  readonly logger?: Logger | undefined;
}

export class IndexSetsLive {
  readonly #opts: IndexSetsLiveOptions;
  readonly #logger: Logger;
  readonly #coalesceMs: number;
  #timer: NodeJS.Timeout | null = null;
  #flight: Promise<void> | null = null;
  /** a change came while a flight ran: one more flight after it */
  #queued = false;
  #disposed = false;

  constructor(opts: IndexSetsLiveOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
    this.#coalesceMs = opts.coalesceMs ?? INDEX_SETS.RELOAD_COALESCE_MS;
  }

  /** Something the record is rendered from changed. Never throws. */
  changed(): void {
    if (this.#disposed) return;
    if (this.#flight !== null) {
      this.#queued = true;
      return;
    }
    if (this.#timer !== null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#fly();
    }, this.#coalesceMs);
  }

  /** Resolves once nothing is pending: no burst waiting, no flight, nothing queued. */
  async idle(): Promise<void> {
    for (;;) {
      if (this.#flight !== null) await this.#flight;
      else if (this.#timer !== null)
        await new Promise((resolve) => setTimeout(resolve, this.#coalesceMs));
      else return;
    }
  }

  /** Stop: a burst waiting is dropped (the next start renders from the marks again), a flight ends on its own. */
  dispose(): void {
    this.#disposed = true;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#queued = false;
  }

  #fly(): void {
    if (this.#disposed) return;
    this.#flight = this.#once().finally(() => {
      this.#flight = null;
      if (this.#queued && !this.#disposed) {
        this.#queued = false;
        this.changed();
      }
    });
  }

  async #once(): Promise<void> {
    try {
      const outcome = await this.#opts.refresh();
      if (outcome !== null && outcome.state !== "applied")
        this.#logger.info("fieldd.index.sets_live", "The changed record was not taken now", {
          outcome: outcome.state,
        });
    } catch (error) {
      this.#logger.warn(
        "fieldd.index.sets_live_failed",
        "The changed record was not published; the next change tries again",
        { error: error instanceof Error ? error.message : String(error) },
      );
    }
  }
}
