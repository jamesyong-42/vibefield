import {
  AGENT_CATALOG_READERS,
  type AgentCatalogReaders,
  type BulkId,
  bulkIdOf,
  bulkIdParts,
  type ComposeSparkHistoryCount,
  type ComposeSparkHistoryRow,
  type ComposeSparksHistoryResult,
  HISTORY_CLEAR_REFUSALS,
  type IndexBulk,
  type IndexBulkState,
  type IndexBulksResult,
  type IndexDiscovery,
  type SparkRecord,
  type StoreRow,
  type StoreSessionRow,
  type StoresResponse,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { BulkDef, BulkRecordPort, StoreClientPort } from "./history-ports";
import { RpcCallError } from "./native-link";

// HR-V4 (2026-11-26; S16 items 1 and 7, S15.7): HISTORY'S BULKS, READ. A bulk is one unit of History the person keeps
// or clears on its own (S15.1): for each agent on This Mac what ran in VibeField (`ran:<kind>`) and, once brought in,
// what was done outside it (`out:<kind>`); one per Agent Profile (`profile:<set>`); and the sparks' own (`sparks`).
// Each is one store of rosetta's. This file answers the two reads a desktop window asks (`index.bulks`,
// `compose.sparks.history`) from the record's model, rosetta's list of stores and the roll call, through the ports of
// `history-ports.ts` alone, so it is built and tested over fakes before the record's model and the doors exist.
//
// What a read never does: it changes nothing, it reads no agent's file, and it never says "nothing" where it cannot
// say: a bulk whose store rosetta does not answer for reads `unavailable`, one still being read `reading` with its
// figures `null`, and the figure of everything kept (`keptBytes`) is `null` while any part of it is unmeasured. "Nothing
// to clear" is read from the bulks, never from a kept figure of 0.

/** One spark as the reads need it: its id, its home folder (its agent's cwd), when its history was last cleared. */
export type SparkFacts = Pick<SparkRecord, "id" | "folder" | "historyClearedAt">;

export interface HistoryBulksOptions {
  /** the record's model: the bulks, their stores, the unfinished clears */
  readonly record: BulkRecordPort;
  /** rosetta's store routes (S2 to S4), on the index service */
  readonly client: StoreClientPort;
  /** the roll call (`IndexService.discoveries`): each agent's own folder counted without opening a file */
  census(): Promise<readonly IndexDiscovery[]>;
  /** the sparks that exist (`SparkStore.list`); throws when the store cannot be read */
  sparks(): readonly SparkFacts[];
  /** the sparks' homes folder (LAYOUT.SPARK_HOMES_DIR under the user root), as spelled and as realpath'd */
  readonly homes: readonly string[];
  /** bytes a store being read has streamed so far, from the status's runtimes of that store; `null` when the status
   * does not say (a daemon whose runtimes name no store) */
  readingOf?(store: string): number | null;
  /** the catalog (default: THE table's readers): a row's kind mapped to its agent, the agent's own root */
  readonly catalog?: AgentCatalogReaders;
  readonly logger?: Logger;
}

/** The bulk a clear works on right now, said `clearing` by the reads. */
type Clearing = ReadonlySet<BulkId>;

/** What the reads take from one answer of `GET /api/stores`; `undefined` when rosetta did not answer. */
interface StoresView {
  readonly byName: ReadonlyMap<string, StoreRow>;
  readonly splitting: boolean;
  readonly legacy: StoresResponse["legacy"];
}

/** A bulk's state and figures, from its store's row (S16 item 1). */
export interface Standing {
  readonly state: IndexBulkState;
  readonly sessions: number | null;
  readonly bytes: number | null;
  readonly readBytes?: number | null;
}

export class HistoryBulks {
  readonly #record: BulkRecordPort;
  readonly #client: StoreClientPort;
  readonly #catalog: AgentCatalogReaders;
  readonly #logger: Logger;
  readonly #opts: HistoryBulksOptions;
  /** the bulks a clear is working on now */
  readonly #clearing = new Set<BulkId>();

  constructor(opts: HistoryBulksOptions) {
    this.#opts = opts;
    this.#record = opts.record;
    this.#client = opts.client;
    this.#catalog = opts.catalog ?? AGENT_CATALOG_READERS;
    this.#logger = opts.logger ?? createNoopLogger();
  }

  /** `index.bulks` (S16 item 1): every bulk History keeps on this Mac, the outside history it could bring in, and the
   * figure of everything kept. */
  async list(): Promise<IndexBulksResult> {
    const defs = this.#record.bulks();
    const busy = this.#busy();
    const stores = await this.#stores();
    const census = await this.#census();
    const rows: { readonly order: readonly (number | string)[]; readonly bulk: IndexBulk }[] = [];

    const broughtIn = new Set<string>();
    for (const def of defs) {
      const parts = bulkIdParts(def.id);
      if (parts === undefined) {
        this.#logger.warn(
          "fieldd.history.bulk_unknown",
          "A bulk of the record is not one this build reads",
          {
            store: def.store,
          },
        );
        continue;
      }
      const standing = this.#standing(def, stores, busy);
      if (parts.of === "sparks") {
        rows.push({ order: [2], bulk: this.#sparksRow(standing) });
      } else if (parts.of === "profile") {
        rows.push({
          order: [1, rows.length],
          bulk: {
            id: def.id,
            kind: "profile",
            profileSet: parts.set,
            ...(def.label !== undefined ? { label: def.label } : {}),
            deleted: def.retired === true,
            ...this.#agentsOf(stores?.byName.get(def.store)),
            ...figures(standing),
          },
        });
      } else {
        if (parts.of === "outside") broughtIn.add(parts.kind);
        rows.push({
          order: [0, ...this.#agentOrder(parts.kind), parts.of === "ran-here" ? 0 : 1],
          bulk: {
            id: def.id,
            kind: parts.of,
            ...this.#agentFacts(parts.kind, census),
            ...(parts.of === "outside" && def.broughtInAt !== undefined
              ? { broughtInAt: def.broughtInAt }
              : {}),
            ...figures(standing),
          },
        });
      }
    }

    // an agent's outside history not brought in: what the roll call counted, before anything is read
    for (const row of census) {
      if (!row.installed || broughtIn.has(row.kind) || !this.#offersHistory(row.kind)) continue;
      broughtIn.add(row.kind);
      rows.push({
        order: [0, ...this.#agentOrder(row.kind), 1],
        bulk: {
          id: bulkIdOf({ of: "outside", kind: row.kind }),
          kind: "outside",
          ...this.#agentFacts(row.kind, census),
          state: "waiting",
          sessions: null,
          bytes: null,
          census: { bytes: row.bytes, files: row.files, newestModifiedMs: row.newestModifiedMs },
        },
      });
    }

    // the sparks' bulk is one per user: with no store yet it keeps nothing
    if (!defs.some((def) => def.id === "sparks"))
      rows.push({
        order: [2],
        bulk: this.#sparksRow(
          stores === undefined
            ? { state: "unavailable", sessions: null, bytes: null }
            : { state: busy.has("sparks") ? "clearing" : "kept", sessions: 0, bytes: 0 },
        ),
      });

    rows.sort((a, b) => compareOrder(a.order, b.order));
    const bulks = rows.map((row) => row.bulk);
    const legacy = stores?.legacy
      ? { state: stores.legacy.state, bytes: stores.legacy.bytes ?? null }
      : null;
    return {
      bulks,
      keptBytes: keptBytesOf(bulks, stores === undefined ? undefined : legacy),
      legacy,
    };
  }

  /** `compose.sparks.history` (S16 item 7): what the Sparks bulk keeps, spark by spark. A spark's conversations are
   * the sparks store's sessions whose working folder is under that spark's folder; the rest are deleted sparks'.
   * Throws UNAVAILABLE when History or the sparks cannot be read: Settings → Sparks then says it could not read spark
   * history, never an empty page. */
  async sparks(): Promise<ComposeSparksHistoryResult> {
    const existing = this.#opts.sparks();
    const def = this.#record.bulks().find((bulk) => bulk.id === "sparks");
    const stores = await this.#stores();
    if (stores === undefined) throw unreadable();
    const standing: Standing =
      def === undefined
        ? { state: this.#busy().has("sparks") ? "clearing" : "kept", sessions: 0, bytes: 0 }
        : this.#standing(def, stores, this.#busy());
    let rows: readonly StoreSessionRow[] = [];
    if (def !== undefined && stores.byName.has(def.store)) {
      try {
        rows = await this.#client.storeSessions(def.store);
      } catch (error) {
        this.#logger.warn(
          "fieldd.history.sparks_unread",
          "The sparks' store's sessions could not be read",
          {
            reason: reasonOf(error),
          },
        );
        throw unreadable();
      }
    }
    return sparkHistoryOf(existing, rows, standing, this.#opts.homes);
  }

  // ── what the reads share ──

  /** The bulks being cleared now: a clear in flight here, or one a fieldd that died left to finish (I8). */
  #busy(): Clearing {
    const busy = new Set<BulkId>(this.#clearing);
    try {
      for (const left of this.#record.unfinished()) busy.add(left.bulk);
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.unfinished_unread",
        "The record could not say which clears are unfinished",
        {
          reason: reasonOf(error),
        },
      );
    }
    return busy;
  }

  async #stores(): Promise<StoresView | undefined> {
    try {
      const answer = await this.#client.stores();
      return {
        byName: new Map(answer.stores.map((row) => [row.name, row])),
        splitting: answer.split?.state === "running",
        legacy: answer.legacy ?? null,
      };
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.stores_unread",
        "rosetta's list of stores could not be read",
        {
          reason: reasonOf(error),
        },
      );
      return undefined;
    }
  }

  async #census(): Promise<readonly IndexDiscovery[]> {
    try {
      return await this.#opts.census();
    } catch (error) {
      this.#logger.warn("fieldd.history.census_unread", "The roll call could not be read", {
        reason: reasonOf(error),
      });
      return [];
    }
  }

  /** Where a bulk stands, from its store's row. */
  #standing(def: BulkDef, stores: StoresView | undefined, busy: Clearing): Standing {
    const row = stores?.byName.get(def.store);
    if (busy.has(def.id))
      return { state: "clearing", sessions: row?.sessions ?? null, bytes: row?.bytes ?? null };
    if (stores === undefined) return { state: "unavailable", sessions: null, bytes: null };
    const reading = (): Standing => ({
      state: "reading",
      sessions: null,
      bytes: null,
      readBytes: this.#opts.readingOf?.(def.store) ?? null,
    });
    // today's index is still being split into stores: no store can say yet what it holds
    if (stores.splitting) return reading();
    // a store the record names that rosetta has not listed yet is one it has not begun to read
    if (row === undefined) return reading();
    switch (row.state) {
      case "live":
        return row.canonical_ready
          ? { state: "kept", sessions: row.sessions, bytes: row.bytes }
          : reading();
      case "starting":
      case "building":
      case "splitting":
      case "rebuilding":
        return reading();
      case "deleting":
        return { state: "clearing", sessions: row.sessions, bytes: row.bytes };
      default:
        // failed, retired, or a word this build does not know: History cannot say what it holds just now
        return { state: "unavailable", sessions: null, bytes: null };
    }
  }

  #sparksRow(standing: Standing): IndexBulk {
    let sparks: number | undefined;
    try {
      sparks = this.#opts.sparks().length;
    } catch (error) {
      this.#logger.warn("fieldd.history.sparks_uncounted", "The sparks could not be counted", {
        reason: reasonOf(error),
      });
    }
    return {
      id: "sparks",
      kind: "sparks",
      ...figures(standing),
      ...(sparks !== undefined ? { sparks } : {}),
    };
  }

  /** This Mac's row facts for one agent kind: its catalog agent, the kind, the root's `~` form. */
  #agentFacts(
    kind: string,
    census: readonly IndexDiscovery[],
  ): { agent?: string; agentKind: string; root?: string } {
    const agent = this.#catalog.idForKind(kind);
    const root =
      (agent === undefined ? undefined : this.#catalog.entry(agent)?.layoutRoot) ??
      census.find((row) => row.kind === kind)?.dataRoot;
    return {
      ...(agent !== undefined ? { agent } : {}),
      agentKind: kind,
      ...(root !== undefined && root.length > 0 ? { root } : {}),
    };
  }

  /** A profile's agents, from the sources rosetta lists for its store, in the catalog's order. */
  #agentsOf(row: StoreRow | undefined): { agents?: string[] } {
    if (row === undefined) return {};
    const ids = new Set<string>();
    for (const source of row.sources) {
      const id = this.#catalog.idForKind(source.kind);
      if (id !== undefined) ids.add(id);
    }
    const order = this.#catalog.table.map((entry) => entry.id);
    return { agents: [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)) };
  }

  /** Where an agent kind's rows stand among This Mac's: the catalog's order, then kinds it does not map by name. */
  #agentOrder(kind: string): readonly (number | string)[] {
    const agent = this.#catalog.idForKind(kind);
    const at = agent === undefined ? -1 : this.#catalog.table.findIndex((row) => row.id === agent);
    return at < 0 ? [this.#catalog.table.length, kind] : [at, kind];
  }

  /** Whether the catalog offers this kind's history to bring in (the same rule `index.enroll` holds). */
  #offersHistory(kind: string): boolean {
    const agent = this.#catalog.idForKind(kind);
    const row = agent === undefined ? undefined : this.#catalog.entry(agent);
    return (
      agent !== undefined &&
      row !== undefined &&
      this.#catalog.isVisible(agent) &&
      row.offers.history
    );
  }
}

// ── pure helpers ──

function figures(
  standing: Standing,
): Pick<IndexBulk, "state" | "sessions" | "bytes" | "readBytes"> {
  return {
    state: standing.state,
    sessions: standing.sessions,
    bytes: standing.bytes,
    ...(standing.readBytes !== undefined ? { readBytes: standing.readBytes } : {}),
  };
}

/** Everything History keeps on this Mac (S16 item 1, amended): the sum of every bulk's bytes, the sparks' included,
 * and the remnant's. A bulk waiting to be brought in keeps nothing. `null` while any part is unmeasured, and when
 * rosetta's list of stores could not be read at all (`legacy` undefined): never a 0 that stands for "unknown". */
export function keptBytesOf(
  bulks: readonly Pick<IndexBulk, "state" | "bytes">[],
  legacy: { readonly bytes: number | null } | null | undefined,
): number | null {
  if (legacy === undefined) return null;
  let sum = 0;
  for (const bulk of bulks) {
    if (bulk.state === "waiting") continue;
    if (bulk.bytes === null || bulk.bytes === undefined) return null;
    sum += bulk.bytes;
  }
  if (legacy !== null) {
    if (legacy.bytes === null) return null;
    sum += legacy.bytes;
  }
  return sum;
}

function compareOrder(a: readonly (number | string)[], b: readonly (number | string)[]): number {
  for (let at = 0; at < Math.max(a.length, b.length); at++) {
    const x = a[at];
    const y = b[at];
    if (x === y) continue;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}

/** A path with `.` and `..` resolved and separators made one, compared as spelled (the sets' own rule). */
function lexical(path: string): string {
  const portable = path.replaceAll("\\", "/");
  const absolute = portable.startsWith("/");
  const parts: string[] = [];
  for (const part of portable.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else if (!absolute) parts.push(part);
  }
  return absolute ? `/${parts.join("/")}` : parts.join("/");
}

/** `path` relative to `folder` when it is the folder or lies inside it on component boundaries, else undefined. */
export function within(path: string, folder: string): string | undefined {
  const inner = lexical(path);
  const outer = lexical(folder);
  if (inner === outer) return "";
  const head = outer.endsWith("/") ? outer : `${outer}/`;
  return inner.startsWith(head) ? inner.slice(head.length) : undefined;
}

/** A spark's folder as spelled, and as each other spelling of the homes would spell it (the homes as spelled and as
 * realpath'd: an agent may record either). */
function spellingsOf(folder: string, homes: readonly string[]): string[] {
  const spellings = new Set([lexical(folder)]);
  for (const home of homes) {
    const rest = within(folder, home);
    if (rest === undefined) continue;
    for (const other of homes) spellings.add(lexical(rest === "" ? other : `${other}/${rest}`));
  }
  return [...spellings];
}

/** A sum of figures that are each a number or unsaid: `null` when any is unsaid. */
function sumOf(values: readonly (number | null | undefined)[]): number | null {
  let sum = 0;
  for (const value of values) {
    if (typeof value !== "number") return null;
    sum += value;
  }
  return sum;
}

/** The Sparks bulk, spark by spark (S16 item 7). Pure. */
export function sparkHistoryOf(
  existing: readonly SparkFacts[],
  rows: readonly StoreSessionRow[],
  standing: Standing,
  homes: readonly string[],
): ComposeSparksHistoryResult {
  const spellings = existing.map((spark) => ({
    id: spark.id,
    folders: spellingsOf(spark.folder, homes),
  }));
  const mine = new Map<string, StoreSessionRow[]>(existing.map((spark) => [spark.id, []]));
  const rest: StoreSessionRow[] = [];
  for (const row of rows) {
    const cwd = row.cwd;
    const owner =
      typeof cwd === "string"
        ? spellings.find((spark) =>
            spark.folders.some((folder) => within(cwd, folder) !== undefined),
          )
        : undefined;
    if (owner === undefined) rest.push(row);
    else mine.get(owner.id)?.push(row);
  }

  const sparks: ComposeSparkHistoryRow[] = existing.map((spark) => {
    const its = mine.get(spark.id) ?? [];
    const last = its.reduce<number | null>(
      (latest, row) =>
        typeof row.last_at === "number" && (latest === null || row.last_at > latest)
          ? row.last_at
          : latest,
      null,
    );
    return {
      id: spark.id,
      conversations: its.length,
      lastActiveAt: last,
      bytes: sumOf(its.map((row) => row.bytes)),
    };
  });
  sparks.sort(
    (a, b) =>
      (b.lastActiveAt ?? Number.NEGATIVE_INFINITY) - (a.lastActiveAt ?? Number.NEGATIVE_INFINITY) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  // a deleted spark is the folder under the homes its conversations name; a conversation that names no folder there
  // is counted, never given a spark
  const gone = new Set<string>();
  for (const row of rest) {
    const cwd = row.cwd;
    if (typeof cwd !== "string") continue;
    for (const home of homes) {
      const inside = within(cwd, home);
      const name = inside?.split("/")[0];
      if (name !== undefined && name.length > 0) {
        gone.add(name);
        break;
      }
    }
  }
  const deleted: ComposeSparkHistoryCount = {
    sparks: gone.size,
    conversations: rest.length,
    bytes: sumOf(rest.map((row) => row.bytes)),
  };
  const total: ComposeSparkHistoryCount = {
    sparks: existing.length,
    conversations: rows.length,
    bytes: standing.bytes,
  };
  const cleared = existing.reduce<number | null>((latest, spark) => {
    const at =
      typeof spark.historyClearedAt === "string" ? Date.parse(spark.historyClearedAt) : Number.NaN;
    return Number.isFinite(at) && (latest === null || at > latest) ? at : latest;
  }, null);
  return { state: standing.state, sparks, deleted, total, clearedAt: cleared };
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** History, or the sparks, cannot be read just now (Settings → Sparks says so, never an empty page). */
function unreadable(): RpcCallError {
  return new RpcCallError("UNAVAILABLE", "History cannot be read just now", true, {
    service: HISTORY_CLEAR_REFUSALS.SERVICE_INDEX,
    state: "unavailable",
  });
}
