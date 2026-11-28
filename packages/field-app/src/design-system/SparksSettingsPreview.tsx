import { type ReactElement, useState } from "react";
import { type SparksReading, SparksSettingsView } from "../panels/SparksSettings";
import { refusalWords, sparksPageOf } from "../panels/sparks-settings-model";
import {
  FIXTURE_SPARK_SUMMARIES,
  FIXTURE_SPARKS_HISTORY,
  FIXTURE_SPARKS_HISTORY_NOW,
} from "./account-fixtures";

// SETTINGS → SPARKS, IN THE CATALOG (track HR, HR-V4, 2026-11-28; DESIGN.md §8 "Settings → Sparks"): the SHIPPING
// view (`SparksSettingsView`) over the SHIPPING model (`sparksPageOf`) of a fixture `compose.sparks.history` and
// `compose.sparks.list` (`account-fixtures.ts`), never a copy of the page's markup or CSS. Each state is what the
// controller would hand the view at that moment; a catalog clears nothing, and its Clear spark history… only asks.

/** The states the plate draws: kept (three shown, two folded, the sparks you deleted on one row), the folded sparks
 * pressed open, History still measuring, the question asked while a spark is at work, the clear running, refused by a
 * spark that would not stop, nothing kept, no spark left with the deleted sparks' conversations kept, and a page that
 * cannot be read. */
export const SPARKS_SETTINGS_STATES = [
  "kept",
  "unfolded",
  "measuring",
  "asked",
  "clearing",
  "refused",
  "nothing kept",
  "deleted only",
  "unread",
] as const;
export type SparksSettingsState = (typeof SPARKS_SETTINGS_STATES)[number];

/** The page's reading in one state. */
function readingOf(state: SparksSettingsState): SparksReading {
  if (state === "unread") return { kind: "unread" };
  const history =
    state === "measuring"
      ? { ...FIXTURE_SPARKS_HISTORY, state: "reading" as const }
      : state === "nothing kept"
        ? {
            ...FIXTURE_SPARKS_HISTORY,
            sparks: [],
            deleted: { sparks: 0, conversations: 0, bytes: null },
            total: { sparks: 5, conversations: 0, bytes: 0 },
          }
        : state === "deleted only"
          ? {
              ...FIXTURE_SPARKS_HISTORY,
              sparks: [],
              total: { sparks: 0, conversations: 52, bytes: 120_000_000 },
            }
          : FIXTURE_SPARKS_HISTORY;
  const sparks = state === "deleted only" ? [] : FIXTURE_SPARK_SUMMARIES;
  return {
    kind: "read",
    page: sparksPageOf(history, sparks, FIXTURE_SPARKS_HISTORY_NOW),
  };
}

/** A spark that would not stop, in the page's words, from the refusal the door sends (S16 item 8 as amended). */
const WOULD_NOT_STOP = refusalWords(
  Object.assign(new Error("a spark would not stop"), {
    kind: "UNAVAILABLE",
    retryable: true,
    details: { service: "compose", state: "sparks-running", remaining: 1, sparks: 1 },
  }),
);

export function SparksSettingsPreview({
  state = "kept",
}: {
  state?: SparksSettingsState;
}): ReactElement {
  const [unfolded, setUnfolded] = useState(state === "unfolded");
  const [asking, setAsking] = useState(state === "asked" || state === "clearing");
  return (
    <div className="space-y-4">
      <SparksSettingsView
        reading={readingOf(state)}
        unfolded={unfolded}
        asking={asking}
        clearing={state === "clearing"}
        error={state === "refused" ? WOULD_NOT_STOP : null}
        onUnfold={() => setUnfolded(true)}
        onAsk={() => setAsking(true)}
        onConfirm={() => setAsking(false)}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
