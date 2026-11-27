import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  type ComposeSparksHistoryClearResult,
  HISTORY_CLEAR_REFUSALS,
  RECORD_STORES,
  type SparkId,
  type SparkRecord,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { HistoryBulks } from "./history-bulks";
import type { LiveRunsPort } from "./history-ports";
import { RpcCallError } from "./native-link";
import { isKeptSparkId, runOfFile } from "./spark-transcript-lines";

// HR-V4 (2026-11-26; S16 item 8, HR-D17, HR-D18, HR-D30): CLEARING SPARK HISTORY, the one clear of the Sparks bulk, in
// Settings → Sparks and nowhere else. Every spark's conversations leave VibeField, the ones of sparks you deleted
// included; the sparks themselves stay, with their names, faces, folders and kept records.
//
// In order, under the clears' one lock (`HistoryBulks.sparksClear`):
//   1. refuse `splitting` and `reading` as S15.7 step 2 does, changing nothing;
//   2. stop every live run whose current session belongs to the sparks (S15.2's rule: it names a spark, or works in
//      the sparks' homes, so a crew started in a spark's own folder is one), and refuse the whole clear, changing
//      nothing, when one will not stop: UNAVAILABLE {service: "compose", state: "sparks-running", remaining, sparks};
//   3. S15.7 steps 3 to 7 for the Sparks bulk: what its store holds, tombstoned with the sparks' live marks, the
//      record cleared and applied (the next generation of the store starts empty);
//   4. VibeField's own lines of each spark (its run files, `<run>.jsonl` in its folder of fieldd's) moved aside
//      together, then removed; its kept record (`kept.json`) is never touched. A clear that died between the move and
//      the removal leaves an aside folder, which the next clear removes first;
//   5. for each spark, in one signed write: its `session` dropped (its next message starts a new conversation, never a
//      resume of the cleared one) and `historyClearedAt` set (ISO), which its thread says.
// A spark's record is touched only by step 5's two fields; its home and its kept record never.

/** The folder a clear moves a spark's run files into before it removes them: a dot-folder no reader takes for a run. */
export const CLEARED_ASIDE_PREFIX = ".cleared-";

export interface SparkHistoryClearOptions {
  /** History's bulks: the clears' one lock and the Sparks bulk's steps */
  readonly bulks: HistoryBulks;
  /** the runs live now, by the bulk their current session belongs to (vh-6 wires it over the runtime) */
  readonly runs: LiveRunsPort;
  /** the sparks' records (`SparkStore`): the sparks that exist, and the one write that clears a spark's history */
  readonly store: {
    list(): readonly Pick<SparkRecord, "id">[];
    clearHistory(id: SparkId, at: string): boolean;
  };
  /** LAYOUT.SPARK_FILES_DIR under the user root, absolute: one folder of fieldd's per spark, named by its id */
  readonly filesDir: string;
  now(): Date;
  readonly logger?: Logger;
}

export class SparkHistoryClear {
  readonly #opts: SparkHistoryClearOptions;
  readonly #logger: Logger;

  constructor(opts: SparkHistoryClearOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
  }

  /** `compose.sparks.history.clear {}` (S16 item 8). */
  clear(): Promise<ComposeSparksHistoryClearResult> {
    return this.#opts.bulks.sparksClear(async (steps) => {
      // 1. refuse, changing nothing
      await steps.refuseUnready();
      // 2. every spark run stopped first (ruled 2026-11-26, build question 6), or nothing is removed
      const stop = await this.#opts.runs.stopIn("sparks");
      // a run that began after the stop is as live as one that would not stop: it names no spark here
      const stopped = new Set(stop.left.map((run) => run.runtimeRunId));
      const late = this.#opts.runs
        .liveIn("sparks")
        .filter((run) => !stopped.has(run.runtimeRunId))
        .map((run) => ({ runtimeRunId: run.runtimeRunId }));
      const left: readonly { runtimeRunId: string; spark?: string }[] = [...stop.left, ...late];
      if (stop.remaining > 0 || left.length > 0)
        throw new RpcCallError(
          "UNAVAILABLE",
          "a spark's run would not stop; nothing was cleared",
          true,
          {
            service: HISTORY_CLEAR_REFUSALS.SERVICE_COMPOSE,
            state: HISTORY_CLEAR_REFUSALS.STATE_SPARKS_RUNNING,
            remaining: Math.max(stop.remaining, left.length),
            sparks: sparksHolding(left),
          },
        );
      const at = this.#opts.now().toISOString();
      // 3. History's half: S15.7 steps 3 to 7 for the Sparks bulk
      const figures = await steps.commit(at);
      // From here History's half is done. What fails below is said, never answered as done, and the next clear runs
      // every step again and finishes it: a spark whose session still stands would resume the cleared conversation.
      let unfinished: unknown;
      // 4. VibeField's own lines, kept record left
      try {
        this.#removeRunFiles(at);
      } catch (error) {
        unfinished ??= error;
        this.#logger.warn(
          "fieldd.compose.spark_lines_kept",
          "A spark's own lines could not all be removed; the next clear removes them",
          { reason: reasonOf(error) },
        );
      }
      // 5. each spark's record: its session dropped, the clear's date set
      let cleared = 0;
      let sparks: readonly Pick<SparkRecord, "id">[] = [];
      try {
        sparks = this.#opts.store.list();
      } catch (error) {
        unfinished ??= error;
      }
      for (const spark of sparks) {
        try {
          if (this.#opts.store.clearHistory(spark.id, at)) cleared += 1;
        } catch (error) {
          unfinished ??= error;
          this.#logger.warn(
            "fieldd.compose.spark_history_unrecorded",
            "A spark's record could not say its history was cleared; its session still stands",
            { spark: spark.id, reason: reasonOf(error) },
          );
        }
      }
      if (unfinished !== undefined) throw unfinishedRefusal(unfinished);
      this.#logger.info("fieldd.compose.spark_history_cleared", "Spark history was cleared", {
        conversations: figures.sessions,
        sparks: cleared,
        stopped: stop.stopped,
      });
      return {
        cleared: { conversations: figures.sessions, bytes: figures.bytes },
        sparks: cleared,
        stopped: stop.stopped,
      };
    });
  }

  /** Every spark folder's run files, moved aside together, then removed; an aside folder an earlier clear left is
   * removed first. Only regular files named as runs move: `kept.json` and anything else stay. */
  #removeRunFiles(at: string): void {
    const stamp = Date.parse(at);
    for (const folder of this.#sparkFolders()) {
      const names = entriesOf(folder);
      for (const entry of names)
        if (entry.isDirectory() && entry.name.startsWith(CLEARED_ASIDE_PREFIX))
          rmSync(join(folder, entry.name), { recursive: true, force: true });
      const runs = names.filter((entry) => entry.isFile() && runOfFile(entry.name) !== undefined);
      if (runs.length === 0) continue;
      const aside = asideIn(folder, stamp);
      mkdirSync(aside, { mode: 0o700 });
      for (const entry of runs) renameSync(join(folder, entry.name), join(aside, entry.name));
      rmSync(aside, { recursive: true, force: true });
    }
  }

  /** The folders of fieldd's own under LAYOUT.SPARK_FILES_DIR, one per spark id, a deleted spark's included. */
  #sparkFolders(): string[] {
    return entriesOf(this.#opts.filesDir)
      .filter((entry) => entry.isDirectory() && isKeptSparkId(entry.name))
      .map((entry) => join(this.#opts.filesDir, entry.name));
  }
}

/** "Couldn't stop ‹N› sparks." (S16 item 8, as amended 2026-11-27): the different sparks the runs left name, plus one
 * for each run that names none. */
export function sparksHolding(left: readonly { readonly spark?: string | undefined }[]): number {
  const named = new Set<string>();
  let unnamed = 0;
  for (const run of left) {
    if (run.spark === undefined) unnamed += 1;
    else named.add(run.spark);
  }
  return named.size + unnamed;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The clear's own half that did not finish: the store's own refusal as it stands, else item 172's honest state for
 * what VibeField keeps. Retryable: the next clear finishes it. */
function unfinishedRefusal(error: unknown): RpcCallError {
  if (error instanceof RpcCallError) return error;
  return new RpcCallError(
    "UNAVAILABLE",
    "spark history was cleared in History, and VibeField's own record of it did not finish; clearing again finishes it",
    true,
    { service: HISTORY_CLEAR_REFUSALS.SERVICE_COMPOSE, state: RECORD_STORES.STATE_UNREADABLE },
  );
}

function entriesOf(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** An aside folder's name in `folder` no entry holds yet. */
function asideIn(folder: string, stamp: number): string {
  const taken = new Set(entriesOf(folder).map((entry) => entry.name));
  for (let n = 0; ; n++) {
    const name = `${CLEARED_ASIDE_PREFIX}${Number.isFinite(stamp) ? stamp : 0}${n === 0 ? "" : `-${n}`}`;
    if (!taken.has(name)) return join(folder, name);
  }
}
