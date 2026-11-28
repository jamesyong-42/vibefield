import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import {
  type ComposeSparksHistoryClearResult,
  HISTORY_CLEAR_REFUSALS,
  RECORD_STORES,
  type SparkId,
  type SparkRecord,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { clearingRefusal, type HistoryBulks } from "./history-bulks";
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
//      record cleared and applied (the next generation of the store starts empty); once the store is read the
//      sparks' runs are looked at again, and one that began meanwhile refuses the clear before the try and any tomb;
//   4. VibeField's own lines of each spark (its run files, `<run>.jsonl` in its folder of fieldd's) moved aside
//      together; its kept record (`kept.json`) is never touched;
//   5. for each spark, in one signed write: its `session` dropped (its next message starts a new conversation, never a
//      resume of the cleared one) and `historyClearedAt` set (ISO), which its thread says;
//   6. once the record is published, the aside folders removed.
// Steps 4 and 5 run at step 3's commit point, as soon as the tombs are durable and before the record changes (HR-V4,
// 2026-11-27): the clear is committed there, and a spark still holding its session could be woken on
// it while the publish is refused, rolled back or never reached, its mark (later than the tomb) would revive the
// session (S14.1) and the next render would read the cleared conversation back. A clear refused before its tombs
// (the stop, the try, the tombs themselves) moves nothing and writes no record. With no sparks store in the record
// the clear writes no tomb, so nothing commits it and nothing finishes a part of it: each spark's record is written
// first and only then its lines moved, so a spark whose record could not be written keeps both, and the clear is
// refused, retryable; the next clear finishes it (HR-V4, 2026-11-28). A clear a fieldd left committed and
// unfinished is finished by I8 (`HistoryBulks.finishInterrupted`), which runs steps 4 and 5 for each spark that
// clear did not record yet, and step 6 once it publishes. I8 stops no run, so it leaves alone a spark born after the
// clear and a spark whose session is live now, and in every folder it moves only the run files last written before
// the clear, never a live run's (HR-V4, 2026-11-27, 2026-11-28): a conversation begun after the clear is nobody's
// clear, and its lines stay. It waits while the runs this boot held are not settled (`HistoryBulks`).
// A spark's record is touched only by step 5's two fields; its home and its kept record never.

/** The folder a clear moves a spark's run files into before it removes them: a dot-folder no reader takes for a run. */
export const CLEARED_ASIDE_PREFIX = ".cleared-";

/** How long the Sparks clear waits for the sparks' wakes under way before it stops anything (HR-V4, 2026-11-27). A
 * wake that has not answered by then refuses the clear `sparks-running`, changing nothing, so one runtime that hangs
 * holds neither History's clears nor any other spark's wake. A fieldd choice, not a wire figure: room for a spawn. */
export const SPARK_WAKES_WITHIN_MS = 10_000;

export interface SparkHistoryClearOptions {
  /** History's bulks: the clears' one lock and the Sparks bulk's steps */
  readonly bulks: HistoryBulks;
  /** the runs live now, by the bulk their current session belongs to (the daemon wires it over the runtime) */
  readonly runs: LiveRunsPort;
  /** the sparks' records (`SparkStore`): the sparks that exist, and the one write that clears a spark's history */
  readonly store: {
    list(): readonly Pick<SparkRecord, "id" | "historyClearedAt" | "createdAt" | "session">[];
    clearHistory(id: SparkId, at: string): boolean;
  };
  /** LAYOUT.SPARK_FILES_DIR under the user root, absolute: one folder of fieldd's per spark, named by its id */
  readonly filesDir: string;
  /** the sparks' wakes under way, each (`SparkService.wakesUnderWay`; the daemon wires it): awaited before the stop,
   * so a wake that began before this clear was asked has its run live, and stopped with the rest. A wake asked after
   * it waits for the clear (`HistoryBulks.sparksClearUnderWay`). Bounded by `wakesWithinMs`. */
  wakes?(): readonly Promise<unknown>[];
  /** the bound on that wait (`SPARK_WAKES_WITHIN_MS` by default; a test seam) */
  readonly wakesWithinMs?: number;
  now(): Date;
  readonly logger?: Logger;
}

export class SparkHistoryClear {
  readonly #opts: SparkHistoryClearOptions;
  readonly #logger: Logger;

  constructor(opts: SparkHistoryClearOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
    // I8's finish of a Sparks clear runs this clear's own half (HR-V4, 2026-11-27)
    opts.bulks.setSparksOwnHalf({
      committed: (at) => this.#ownHalf(at, true).held === undefined,
      published: () => {
        this.#removeAside();
      },
    });
  }

  /** `compose.sparks.history.clear {}` (S16 item 8). */
  clear(): Promise<ComposeSparksHistoryClearResult> {
    return this.#opts.bulks.sparksClear(async (steps) => {
      // 1. refuse, changing nothing
      await steps.refuseUnready();
      // a wake under way since before this clear was asked is answered first: its run is then live, and stopped below.
      // One that does not answer within the bound refuses the clear before anything is stopped or tombed, so the
      // clears' lock and the wakes waiting for this clear are let go (HR-V4, 2026-11-27).
      const unanswered = await this.#wakesUnanswered();
      if (unanswered > 0) {
        this.#logger.warn(
          "fieldd.compose.spark_wakes_unanswered",
          "A spark's wake did not answer; spark history was not cleared",
          { wakes: unanswered },
        );
        // one spark per wake: a wake is joined per spark, and a hatch is a spark of its own
        throw sparksRunning(
          "a spark's wake did not answer; nothing was cleared",
          unanswered,
          unanswered,
        );
      }
      // 2. every spark run stopped first (ruled 2026-11-26, Q6), or nothing is removed
      const stop = await this.#opts.runs.stopIn("sparks");
      // a run that began after the stop is as live as one that would not stop: it names no spark here
      const stopped = new Set(stop.left.map((run) => run.runtimeRunId));
      const late = this.#opts.runs
        .liveIn("sparks")
        .filter((run) => !stopped.has(run.runtimeRunId))
        .map((run) => ({ runtimeRunId: run.runtimeRunId }));
      const left: readonly { runtimeRunId: string; spark?: string }[] = [...stop.left, ...late];
      if (stop.remaining > 0 || left.length > 0)
        throw sparksRunning(
          "a spark's run would not stop; nothing was cleared",
          Math.max(stop.remaining, left.length),
          sparksHolding(left),
        );
      const at = this.#opts.now().toISOString();
      // 3. History's half: S15.7 steps 3 to 7 for the Sparks bulk; at its commit point (the tombs durable, the
      // record not yet changed) steps 4 and 5. A failure of History's half before that point moved nothing.
      const own: {
        ran: boolean;
        tombed: boolean;
        cleared: number;
        failed: unknown;
        held: unknown;
      } = {
        ran: false,
        tombed: true,
        cleared: 0,
        failed: undefined,
        held: undefined,
      };
      let figures: Awaited<ReturnType<typeof steps.commit>>;
      try {
        figures = await steps.commit(
          at,
          (tombedAt, tombed) => {
            if (!tombed) {
              // No tomb (the record names no sparks store): nothing commits this clear, so its own half is all of it
              // and a spark keeps its lines with its session; what failed is answered below, retryable (HR-V4,
              // 2026-11-28)
              Object.assign(own, { ran: true, tombed: false, ...this.#ownHalfUntombed(tombedAt) });
              return;
            }
            Object.assign(own, { ran: true, ...this.#ownHalf(tombedAt, false) });
            // A spark whose record could not say the clear still holds the session the tombs name: a wake would
            // resume it and revive the tomb. The record is then not changed: the clear stays committed, and I8
            // retries that spark before it publishes (HR-V4, 2026-11-27).
            if (own.held !== undefined) throw own.held;
          },
          () => {
            // History's half has read every page of the sparks' store since the look after the stop. A spark's
            // session resumed through another door meanwhile (one the wake's wait does not hold) is live now: it
            // would be tombstoned and its lines moved from under its run. Refused as a run that would not stop,
            // before the try and any tomb, each such run a spark of its own (HR-V4, 2026-11-28).
            const began = this.#opts.runs.liveIn("sparks");
            if (began.length > 0)
              throw sparksRunning(
                "a spark's run began while its history was read; nothing was cleared",
                began.length,
                sparksHolding(began.map(() => ({}))),
              );
          },
        );
      } catch (error) {
        if (own.held !== undefined) throw unfinishedRefusal(own.held);
        throw error;
      }
      // From here the clear is published, or wrote no tomb and History had nothing of the sparks to change. What
      // failed of the sparks' own half is said, never answered as done, and the next clear runs every step again and
      // finishes it.
      let unfinished: unknown = own.ran
        ? own.failed
        : new Error("the sparks' own half did not run");
      // 6. the lines moved aside are removed
      try {
        this.#removeAside();
      } catch (error) {
        unfinished ??= error;
        this.#logger.warn(
          "fieldd.compose.spark_lines_kept",
          "A spark's own lines could not all be removed; the next clear removes them",
          { reason: reasonOf(error) },
        );
      }
      const cleared = own.cleared;
      if (unfinished !== undefined)
        throw own.tombed ? unfinishedRefusal(unfinished) : untombedRefusal(unfinished);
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

  /** Steps 4 and 5, at the commit point of the clear whose tombs were written at `at`: the run files moved aside, then
   * the records written, for every spark (`onlyUnrecorded` false: the clear itself, every spark run stopped) or, for
   * I8's finish (true), which stops no run and never touches a conversation begun after the clear, the records of
   * each spark that was born by `at`, whose record does not yet say a clear at or after `at`, and whose session is
   * not live now; in EVERY folder I8 moves only the run files last written before `at` (HR-V4, 2026-11-28: the
   * clear's own half had moved those at its commit point, so in the folder of a spark it takes, "every file" added
   * exactly the lines written since; and a spark whose record a wake already wrote still has its older lines when
   * fieldd died before the half ran); and I8 never moves the file of a run live now, in any folder. Answers the
   * records written, the first failure, and the first failure that may leave a spark holding the session the tombs
   * name (`held`: the sparks unread, the live runs unread in I8, a record not written), which keeps the clear from
   * publishing. What failed is logged and the rest still runs. */
  #ownHalf(
    at: string,
    onlyUnrecorded: boolean,
  ): { cleared: number; failed: unknown; held: unknown } {
    let failed: unknown;
    let held: unknown;
    let sparks:
      | readonly Pick<SparkRecord, "id" | "historyClearedAt" | "createdAt" | "session">[]
      | undefined;
    try {
      sparks = this.#opts.store.list();
    } catch (error) {
      failed = error;
      held = error;
      this.#logger.warn(
        "fieldd.compose.spark_history_unread",
        "The sparks could not be read to clear their history",
        { reason: reasonOf(error) },
      );
    }
    // I8's finish stops no run: a spark whose session is live now is talking, and is left as it is
    let live: ReadonlySet<string> = new Set();
    if (onlyUnrecorded && sparks !== undefined)
      try {
        live = new Set(this.#opts.runs.liveIn("sparks").map((run) => run.runtimeRunId));
      } catch (error) {
        failed ??= error;
        held ??= error;
        sparks = undefined;
        this.#logger.warn(
          "fieldd.compose.spark_runs_unread",
          "The sparks' live runs could not be read; the sparks' own half of the clear waits",
          { reason: reasonOf(error) },
        );
      }
    const since = Date.parse(at);
    const due = (sparks ?? []).filter(
      (spark) =>
        !onlyUnrecorded ||
        ((typeof spark.historyClearedAt !== "string" ||
          !(Date.parse(spark.historyClearedAt) >= since)) &&
          // born by the clear: a spark hatched after it has no date of its own, and is no conversation it cleared
          !(Date.parse(spark.createdAt) > since) &&
          (spark.session === undefined || !live.has(spark.session.runtimeRunId))),
    );
    if (onlyUnrecorded)
      for (const spark of sparks ?? [])
        if (spark.session !== undefined && live.has(spark.session.runtimeRunId))
          this.#logger.info(
            "fieldd.compose.spark_history_live_left",
            "A spark talking now was left as it is by the finish of a Sparks clear",
            { spark: spark.id },
          );
    // step 4: the lines; with the sparks or the live runs unread, I8's finish waits, and leaves the lines
    const which = !onlyUnrecorded ? "all" : sparks === undefined ? "none" : "older";
    try {
      this.#moveRunFilesAside(at, which, live);
    } catch (error) {
      failed ??= error;
      this.#logger.warn(
        "fieldd.compose.spark_lines_kept",
        "A spark's own lines could not all be moved aside; the next clear removes them",
        { reason: reasonOf(error) },
      );
    }
    // step 5: each spark's record, its session dropped, the clear's date set
    let cleared = 0;
    for (const spark of due) {
      try {
        if (this.#opts.store.clearHistory(spark.id, at)) cleared += 1;
      } catch (error) {
        failed ??= error;
        held ??= error;
        this.#logger.warn(
          "fieldd.compose.spark_history_unrecorded",
          "A spark's record could not say its history was cleared; its session still stands",
          { spark: spark.id, reason: reasonOf(error) },
        );
      }
    }
    return { cleared, failed, held };
  }

  /** Steps 4 and 5 of a Sparks clear that wrote no tomb (the record names no sparks store, so History had nothing of
   * the sparks to change; HR-V4, 2026-11-28). Nothing commits such a clear and nothing finishes a part of it (I8 reads
   * the tombs), so a spark keeps its lines and its session together: the sparks are read, each spark's record is
   * written, and only then are the run files moved aside, in every folder but that of a spark whose record could not
   * be written (a deleted spark's folder moves: the sparks were read). With the sparks unread nothing is written and
   * nothing moves. Answers the records written and the first failure, which the clear answers, retryable. */
  #ownHalfUntombed(at: string): { cleared: number; failed: unknown } {
    let sparks: readonly Pick<SparkRecord, "id">[];
    try {
      sparks = this.#opts.store.list();
    } catch (error) {
      this.#logger.warn(
        "fieldd.compose.spark_history_unread",
        "The sparks could not be read to clear their history",
        { reason: reasonOf(error) },
      );
      return { cleared: 0, failed: error };
    }
    let cleared = 0;
    let failed: unknown;
    const unrecorded = new Set<string>();
    for (const spark of sparks) {
      try {
        if (this.#opts.store.clearHistory(spark.id, at)) cleared += 1;
      } catch (error) {
        failed ??= error;
        unrecorded.add(spark.id);
        this.#logger.warn(
          "fieldd.compose.spark_history_unrecorded",
          "A spark's record could not say its history was cleared; its session and its lines still stand",
          { spark: spark.id, reason: reasonOf(error) },
        );
      }
    }
    try {
      this.#moveRunFilesAside(at, "all", new Set(), unrecorded);
    } catch (error) {
      failed ??= error;
      this.#logger.warn(
        "fieldd.compose.spark_lines_kept",
        "A spark's own lines could not all be moved aside; the next clear removes them",
        { reason: reasonOf(error) },
      );
    }
    return { cleared, failed };
  }

  /** The run files of every spark folder, as `which` says (every one, only those last written before `at`, or none),
   * moved aside together into a dot-folder no reader takes for a run, but never the file of a run in `live`, and
   * nothing in the folder of a spark in `skip`. Only regular files named as runs move, with a run file its store set
   * aside (HR-V4, 2026-11-27: it holds the same lines): `kept.json` and anything else stay. */
  #moveRunFilesAside(
    at: string,
    which: "all" | "older" | "none",
    live: ReadonlySet<string>,
    skip: ReadonlySet<string> = new Set(),
  ): void {
    if (which === "none") return;
    const stamp = Date.parse(at);
    for (const folder of this.#sparkFolders()) {
      if (skip.has(basename(folder))) continue;
      const runs = entriesOf(folder).filter((entry) => {
        if (!entry.isFile()) return false;
        const run = runOfClearedFile(entry.name);
        return (
          run !== undefined &&
          !live.has(run) &&
          (which === "all" || statSync(join(folder, entry.name)).mtimeMs < stamp)
        );
      });
      if (runs.length === 0) continue;
      const aside = asideIn(folder, stamp);
      mkdirSync(aside, { mode: 0o700 });
      for (const entry of runs) renameSync(join(folder, entry.name), join(aside, entry.name));
    }
  }

  /** The sparks' wakes under way, awaited up to `wakesWithinMs`: answers how many had not answered by then. */
  async #wakesUnanswered(): Promise<number> {
    let wakes: readonly Promise<unknown>[];
    try {
      wakes = this.#opts.wakes?.() ?? [];
    } catch {
      wakes = [];
    }
    if (wakes.length === 0) return 0;
    const pending = new Set(wakes);
    for (const wake of wakes)
      void wake.then(
        () => pending.delete(wake),
        () => pending.delete(wake),
      );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.#opts.wakesWithinMs ?? SPARK_WAKES_WITHIN_MS);
    });
    try {
      await Promise.race([Promise.allSettled(wakes), bound]);
    } finally {
      clearTimeout(timer);
    }
    return pending.size;
  }

  /** Step 6: every aside folder of every spark folder removed, an earlier clear's too. */
  #removeAside(): void {
    for (const folder of this.#sparkFolders())
      for (const entry of entriesOf(folder))
        if (entry.isDirectory() && entry.name.startsWith(CLEARED_ASIDE_PREFIX))
          rmSync(join(folder, entry.name), { recursive: true, force: true });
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

/** The Sparks clear refused, changing nothing, while a spark's run is live (S16 item 8): `remaining` counts the
 * runs, `sparks` the sparks they are. Retryable. */
function sparksRunning(words: string, remaining: number, sparks: number): RpcCallError {
  return new RpcCallError("UNAVAILABLE", words, true, {
    service: HISTORY_CLEAR_REFUSALS.SERVICE_COMPOSE,
    state: HISTORY_CLEAR_REFUSALS.STATE_SPARKS_RUNNING,
    remaining,
    sparks,
  });
}

/** A run file's run: `<run>.jsonl`, or such a file its store set aside (`<run>.jsonl.<why>-<ms>`, `setAsideFile`),
 * which still holds the run's lines. */
export function runOfClearedFile(name: string): string | undefined {
  const setAside = /^(.+)\.[a-z]+-\d+$/.exec(name);
  return runOfFile(setAside?.[1] ?? name);
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The clear's own half that did not finish, from the tombs on (a spark's record not written, the sparks unread, a
 * spark's lines left in place): the clear is committed, and answers `clearing` (S16 item 8 as amended 2026-11-28,
 * the fourth settle; it answered `compose`/`records-unreadable`, and the window said nothing was removed). I8, or
 * the next clear, finishes it. What failed is in the log. */
function unfinishedRefusal(error: unknown): RpcCallError {
  return clearingRefusal(
    `spark history's clear did not finish: ${reasonOf(error)}; it is finished at the next ready`,
  );
}

/** The own half of a Sparks clear that wrote no tomb (the record names no sparks store) that did not finish: a spark's
 * record not written (that spark keeps its session and its lines), the sparks unread (nothing written, nothing
 * moved), or lines left in place. Nothing commits such a clear and nothing finishes it, so it is never `clearing`:
 * UNAVAILABLE {compose, records-unreadable}, retryable, the answer of the clear's own half before a committed clear
 * answered `clearing`; clearing again finishes it (HR-V4, 2026-11-28). Never the store's own refusal, whose words
 * say nothing was changed. What failed is in the log. */
function untombedRefusal(error: unknown): RpcCallError {
  return new RpcCallError(
    "UNAVAILABLE",
    `spark history's clear did not finish in VibeField's own records: ${reasonOf(error)}; clearing again finishes it`,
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
