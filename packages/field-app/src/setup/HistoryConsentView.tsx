import { UiSwitch, UiTick } from "@vibefield/design-kit/primitives";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import type { ReactElement } from "react";
import { formatBytes } from "../format/bytes";
import {
  firstReadingSentence,
  type HistoryAgentRow,
  lastUsedWords,
  rowsToAsk,
} from "./history-consent";
import { HISTORY_WORDS } from "./history-words";
import type { HistoryCensus } from "./use-history-census";
import "./history-consent.css";

export { lastUsedWords };

// The History pane (track AO, AO-3; DESIGN.md §8 "The Setup Assistant's agent
// chapter" — History). One face for every door that asks whose history is
// read: the Setup Assistant's pane, History's own consent slot, Finish setting
// up's sheet and Settings → History. Each host gives it its chrome; this is the
// question itself — the rows, their switches, and the two sentences under them.
//
// HR-V3 (2026-11-26; HR-D22, DESIGN.md §8 "The Setup Assistant's agent chapter", the tick): a pane that only asks
// chooses with the kit's round tick, never a switch, named "Bring in ‹agent›'s history", and under the rows stand
// three sentences whenever rows are listed, the third "What you run in VibeField is kept in History either way.".
// Settings → History keeps its switch until each of its kinds has its own act (HR-V4: `control="switch"`).

export function HistoryConsentRows({
  rows,
  chosen,
  onToggle,
  now,
  disabled = false,
  locked,
  notes,
  control = "tick",
}: {
  rows: readonly HistoryAgentRow[];
  /** the kinds whose tick (or switch) is on */
  chosen: ReadonlySet<string>;
  onToggle: (kind: string, on: boolean) => void;
  now: number;
  disabled?: boolean;
  /** HD-2 — the kinds whose switch takes no press (Settings → History: one History already reads stays on); drawn
   * off (§7), as a disabled switch is. Absent where the pane only asks (nothing is read yet, every switch is free). */
  locked?: ReadonlySet<string> | undefined;
  /** HD-7 — by kind, what a row says where its last use stands while its agent is brought in ("Importing · 188 MB
   * read"); absent, or no entry: its last use */
  notes?: ReadonlyMap<string, string> | undefined;
  /** HR-D22 — a pane that asks chooses with the round tick; Settings → History keeps today's switch until HR-V4 */
  control?: "tick" | "switch";
}): ReactElement {
  return (
    <ul className="vf-history-consent-rows" aria-label="Past sessions on this Mac">
      {rows.map((row) => {
        const on = chosen.has(row.kind);
        return (
          <li key={row.kind} className="vf-history-consent-row">
            <span className="vf-history-consent-mark" aria-hidden="true">
              {row.agent !== null && <AgentIcon providerId={row.agent} />}
            </span>
            <span className="vf-history-consent-text">
              <span className="vf-history-consent-label">{row.label}</span>
              <span className="vf-history-consent-facts">
                {formatBytes(row.bytes)} ·{" "}
                {notes?.get(row.kind) ?? `last used ${lastUsedWords(row.newestModifiedMs, now)}`} ·{" "}
                <span className="vf-ui-mono">{row.root}</span>
              </span>
            </span>
            {control === "switch" ? (
              <UiSwitch
                label={HISTORY_WORDS.tick(row.label)}
                checked={on}
                disabled={disabled || locked?.has(row.kind) === true}
                onChange={(checked) => onToggle(row.kind, checked)}
              />
            ) : (
              <UiTick
                shape="round"
                label={HISTORY_WORDS.tick(row.label)}
                checked={on}
                disabled={disabled || locked?.has(row.kind) === true}
                onChange={(checked) => onToggle(row.kind, checked)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The sentences under the rows: how long, where it stays, and (HR-D22) that what you run in VibeField is kept
 * either way. `bytes` null: nothing is ticked, so no first reading's time is said. */
export function HistoryConsentSummary({ bytes }: { bytes: number | null }): ReactElement {
  return (
    <div className="vf-history-consent-summary">
      {bytes !== null && <p>{firstReadingSentence(bytes)}</p>}
      <p>{HISTORY_WORDS.privacy}</p>
      <p>{HISTORY_WORDS.kept}</p>
    </div>
  );
}

/** The pane's body for every census state: what it is doing, why it cannot
 * ask, or the rows with their ticks and the three sentences under them. Controller-free, so the catalog mounts the shipping face.
 * `unavailable`: the words for a census that could not answer, the Setup
 * Assistant's by default; inside History its later is History itself, so the
 * room's card says the first sentence alone (HG-2, DESIGN.md §9). */
export function HistoryConsentBody({
  census,
  chosen,
  onToggle,
  now,
  disabled = false,
  unavailable = HISTORY_WORDS.unavailable,
}: {
  census: HistoryCensus;
  chosen: ReadonlySet<string>;
  onToggle: (kind: string, on: boolean) => void;
  now: number;
  disabled?: boolean;
  unavailable?: string | undefined;
}): ReactElement {
  if (census.kind === "looking") {
    return <p className="vf-history-consent-note">{HISTORY_WORDS.looking}</p>;
  }
  if (census.kind === "unavailable") {
    return <p className="vf-history-consent-note">{unavailable}</p>;
  }
  // HR-D8 — an agent already brought in has nothing to ask
  const rows = rowsToAsk(census.rows);
  const ticked = rows.filter((row) => chosen.has(row.kind));
  const bytes = ticked.length === 0 ? null : ticked.reduce((sum, row) => sum + row.bytes, 0);
  return (
    <>
      <HistoryConsentRows
        rows={rows}
        chosen={chosen}
        now={now}
        disabled={disabled}
        onToggle={onToggle}
      />
      {rows.length > 0 && <HistoryConsentSummary bytes={bytes} />}
    </>
  );
}
