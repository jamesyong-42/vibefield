// HR-V2 (vfs-3b, 2026-11-28; S15.5 as amended, S1) — what the rows against the REAL rosettad share.
//
// A fresh user root's record of stores names no store until something is brought in: the start record of a lost
// record, then the seeded record of a root with nothing to read yet. On rosetta's line before its fix (found
// 2026-11-28 at 595ebcc) such a record ends the daemon with exit 0 a few milliseconds after its ready line, at every
// start: with no engine, nothing holds the transport open (`serve/daemon.rs`, `run_transport`). The supervisor
// restarts it until its window closes. rosetta's fix serves such a record until it is stopped.
//
// - `writeBroughtIn`: a world that tests a door over an indexed session starts on a record that already brought its
//   kind in, so the daemon serves a store from its first start and the row never races those restarts. The road from
//   a fresh root (start record, seed, bring-in) is rosettad-daemon.test.ts's own row.
// - `watchZeroStoreExit`: a row whose subject IS a fresh root asserts the defect itself where it shows: its failure is
//   excused only when this daemon was seen to end with exit 0 right after a ready while the record it was launched
//   on named no store. Against a daemon that serves such a record nothing is excused, and the row holds whole.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type IndexEnrollmentRecordV2, LAYOUT } from "@vibefield/contracts";
import type { FielddDaemon } from "../src/index";
import type { RosettadState } from "../src/rosettad-supervisor";

/** The record of a user root that brought `kinds` in (each its outside store over the kind's own root, S15.1), written
 * before boot as fieldd writes it. */
export function writeBroughtIn(
  dataDir: string,
  kinds: readonly string[],
  at = "2026-11-28T00:00:00.000Z",
): void {
  const record: IndexEnrollmentRecordV2 = {
    format: 2,
    stores: kinds.map((kind) => ({
      name: `out-${kind}`,
      bulk: { of: "outside", kind },
      sources: [{ kind }],
    })),
    delete: [],
    brought_in: kinds.map((kind) => ({ kind, at })),
  };
  const path = join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record)}\n`);
}

/** Whether the record at the user root names no store (absent or unreadable counts as none: the start record). */
function namesNoStore(dataDir: string): boolean {
  try {
    const parsed = JSON.parse(
      readFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "utf8"),
    ) as { stores?: unknown };
    return !Array.isArray(parsed.stores) || parsed.stores.length === 0;
  } catch {
    return true;
  }
}

const EXIT_0 = /^rosettad exited \(0\)/;

export interface ZeroStoreExit {
  /** this daemon was seen to end with exit 0 right after a ready, launched on a record that named no store */
  seen(): boolean;
  /** Rethrows `error` unless the defect was seen; when it was, says so on the console and returns. */
  excuse(error: unknown, row: string): void;
}

/** Watches one fieldd's rosettad from now on (before the row's first wait). */
export function watchZeroStoreExit(daemon: FielddDaemon, dataDir: string): ZeroStoreExit {
  // the record on disk at a generation's ready is the one it was launched on: whatever a ready starts (the seed, a
  // reload) writes after an answer, never inside this emit
  let readyEmpty = false;
  let ready = false;
  let seen = false;
  const on = (state: RosettadState): void => {
    if (state.phase === "ready") {
      ready = true;
      readyEmpty = namesNoStore(dataDir);
      return;
    }
    if (ready && readyEmpty && EXIT_0.test(state.detail ?? "")) seen = true;
    ready = false;
  };
  daemon.rosettad?.on("transition", on);
  return {
    seen: () => seen,
    excuse(error: unknown, row: string): void {
      daemon.rosettad?.off("transition", on);
      if (!seen) throw error;
      console.warn(
        `KNOWN_DEFECT zero-store-exit (${row}): rosettad ended with exit 0 after its ready on a record of no store; ${error instanceof Error ? error.message : String(error)}`,
      );
    },
  };
}
