// HR-V2 (vfs-3b, 2026-11-28) — an enrollment record (index-record.ts) for a test of the index service: the catalog's
// own roots on a stand-in home, the sparks' homes, no marks. The service's reads do not look at it; a test that
// enrolls or brings in writes it at its own path, as fieldd does.
import { AGENT_CATALOG, type AgentCatalogEntry } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { MarksPort } from "../src/history-ports";
import { IndexRecord, type IndexRecordEnv } from "../src/index-record";

/** the home the stand-in own roots are spelled on */
export const RECORD_HOME = "/stand-in/home";

/** what the daemon's `indexRecordEnv` gives a render, for a catalog and a home */
export function recordEnv(
  opts: {
    readonly catalog?: readonly AgentCatalogEntry[];
    readonly home?: string;
    readonly homes?: readonly string[];
    readonly refusedKinds?: ReadonlySet<string>;
  } = {},
): IndexRecordEnv {
  const catalog = opts.catalog ?? AGENT_CATALOG;
  const home = opts.home ?? RECORD_HOME;
  const ownRoots = new Map<string, string>();
  for (const row of catalog) {
    const kind = row.seams.rosetta?.kind;
    if (kind === undefined || row.layoutRoot === null) continue;
    ownRoots.set(
      kind,
      row.layoutRoot.startsWith("~/") ? `${home}/${row.layoutRoot.slice(2)}` : row.layoutRoot,
    );
  }
  return {
    ownRoots,
    kindOf: (agent) => catalog.find((row) => row.id === agent)?.seams.rosetta?.kind,
    homes: opts.homes ?? ["/stand-in/user/sparks"],
    ...(opts.refusedKinds !== undefined ? { refusedKinds: opts.refusedKinds } : {}),
  };
}

/** A record at `path`: read now (absent, format 1 or format 2, as fieldd reads it at boot). A fresh one is lost
 * until seeded: pass `seeded: true` to take an empty list of stores at once, as a daemon with no store answers. */
export function testRecord(
  path: string,
  opts: {
    readonly env?: () => IndexRecordEnv;
    readonly marks?: Pick<MarksPort, "live" | "tombs">;
    readonly logger?: Logger;
    readonly seeded?: boolean;
  } = {},
): IndexRecord {
  const record = new IndexRecord({
    path,
    env: opts.env ?? (() => recordEnv()),
    marks: opts.marks ?? { live: () => [], tombs: () => [] },
    logger: opts.logger ?? createNoopLogger(),
  });
  if (opts.seeded === true && record.needsSeed()) record.seedFromStores([]);
  return record;
}
