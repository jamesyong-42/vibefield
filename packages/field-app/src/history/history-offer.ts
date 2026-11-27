import {
  HISTORY_KEPT_MOMENT,
  type SetupLedger,
  setupMomentState,
} from "@vibefield/contracts/setup";
import { formatBytes } from "../format/bytes";
import { type HistoryAgentRow, lastUsedWords, rowsToAsk } from "../setup/history-consent";
import { HISTORY_WORDS } from "../setup/history-words";
import { agentPastMoment } from "../setup/ledger";
import type { HistoryCensus } from "../setup/use-history-census";

// HISTORY'S HEAD (track HR, HR-V3; HR-D1, HR-D8, HR-D23 and HR-D31 ruled by James 2026-11-26; DESIGN.md §8 "The
// moments" — earlier sessions, offered once; History keeps what you run). Pure: whether the update row is owed, and
// the one offer row that names every agent with sessions from outside VibeField that are not brought in. The offer no
// longer waits for History's question to be answered with something brought in: the room opens by itself (HR-D9),
// and this row is its way in. It replaces AO-6b's one row per agent (`NewAgentPast`, `new-agent-past.ts`, retired).

/** The one offer row: the agents it names, its lead sentence and its facts. */
export interface HistoryOffer {
  readonly rows: readonly HistoryAgentRow[];
  readonly title: string;
  readonly facts: string;
}

/** The update row (HR-D31): owed once, at the upgrade, to a person who had brought nothing in (fieldd writes the
 * moment `history-kept` owed; a fresh install never has it). */
export function updateOwed(ledger: SetupLedger | null): boolean {
  return ledger !== null && setupMomentState(ledger, HISTORY_KEPT_MOMENT) === "owed";
}

/** The offer, or null: every agent of the census with a catalog mark whose sessions from outside VibeField are not
 * brought in, whose moment (`agent-past:‹agent›`) was never retired, nor answered in this window (`answered`, so the
 * row leaves before the ledger says so, and for good if its write fails). With the ledger not read yet, none. */
export function offerOf(
  census: HistoryCensus,
  ledger: SetupLedger | null,
  answered: ReadonlySet<string>,
  now: number,
): HistoryOffer | null {
  if (ledger === null || census.kind !== "found") return null;
  const rows = rowsToAsk(census.rows).filter(
    (row) =>
      row.agent !== null &&
      !answered.has(row.agent) &&
      setupMomentState(ledger, agentPastMoment(row.agent)) !== "retired",
  );
  return offerFor(rows, now);
}

/** The offer's words for the agents it names (none: no offer): the catalog's plate says the same over a fixture. */
export function offerFor(rows: readonly HistoryAgentRow[], now: number): HistoryOffer | null {
  if (rows.length === 0) return null;
  const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
  const only = rows.length === 1 ? rows[0] : undefined;
  return {
    rows,
    title: HISTORY_WORDS.offerTitle(rows.map((row) => row.label)),
    facts: HISTORY_WORDS.offerFacts(
      formatBytes(bytes),
      only === undefined ? null : lastUsedWords(only.newestModifiedMs, now),
    ),
  };
}
