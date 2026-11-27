import {
  ComposeSparksHistoryResult,
  ComposeSparksListResult,
  type SparkSummary,
} from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { SparkFace } from "@vibefield/design-kit/spark-face";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { SettingsAsk } from "./SettingsAsk";
import { SettingsSection } from "./settings-ui";
import {
  refusalWords,
  SPARKS_WORDS,
  type SparkHistoryRowModel,
  type SparksPageModel,
  sparksPageOf,
} from "./sparks-settings-model";
import "./sparks-settings.css";

// SETTINGS → SPARKS (track HR, HR-V4; HR-D17, HR-D18 and HR-D27 ruled by James 2026-11-26; DESIGN.md §8 "Settings →
// Sparks"; SEAMS S16 items 7 and 8). The sparks' own page, after History in the Workspace group: what the Sparks bulk
// keeps, for which sparks, the sparks you deleted on one row, and the one act, Clear spark history…, asked once in the
// page. Sparks have a history of their own, kept apart from the rest of History and cleared only here, and only whole.
// Clearing empties every thread and keeps every spark; each spark's next message starts a new conversation. The view
// is controller-free, so the catalog mounts the shipping face over fixture answers.

/** What the page has read: nothing yet, the two answers, or a read that failed. */
export type SparksReading =
  | { readonly kind: "looking" }
  | { readonly kind: "unread" }
  | { readonly kind: "read"; readonly page: SparksPageModel };

function SparkRow({ row }: { row: SparkHistoryRowModel }): ReactElement {
  return (
    <li className="vf-sparks-settings-row" data-spark={row.id}>
      <span className="vf-sparks-settings-mark" aria-hidden="true">
        <SparkFace seed={row.seed} status="ready" size={24} />
      </span>
      <span className="vf-sparks-settings-words">
        <span className="vf-sparks-settings-name">{row.name}</span>
        <span className="vf-sparks-settings-line">{row.line}</span>
      </span>
      <span className="vf-sparks-settings-size">{row.size}</span>
    </li>
  );
}

export function SparksSettingsView({
  reading,
  unfolded,
  asking,
  clearing,
  error,
  onUnfold,
  onAsk,
  onConfirm,
  onCancel,
}: {
  reading: SparksReading;
  /** the folded sparks were pressed open */
  unfolded: boolean;
  /** Clear spark history… was pressed: the question stands */
  asking: boolean;
  /** the clear runs */
  clearing: boolean;
  /** a clear refused, in the page's words */
  error: string | null;
  onUnfold: () => void;
  onAsk: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  const page = reading.kind === "read" ? reading.page : null;
  // off while nothing is kept, and while the page cannot be read: nothing is said beside it (the lead, after Q33)
  const off = page === null || page.empty || asking || clearing;
  return (
    <SettingsSection
      title={SPARKS_WORDS.title}
      description={SPARKS_WORDS.line}
      action={
        <UiButton onClick={onAsk} disabled={off}>
          {SPARKS_WORDS.act}
        </UiButton>
      }
    >
      {reading.kind === "looking" ? (
        <p className="vf-sparks-settings-total">{SPARKS_WORDS.measuring}</p>
      ) : reading.kind === "unread" ? (
        <p className="vf-sparks-settings-note">{SPARKS_WORDS.unread}</p>
      ) : page === null || page.empty ? (
        <p className="vf-sparks-settings-note">{SPARKS_WORDS.empty}</p>
      ) : (
        <>
          <p className="vf-sparks-settings-total">{page.total}</p>
          <ul className="vf-sparks-settings-rows">
            {page.shown.map((row) => (
              <SparkRow key={row.id} row={row} />
            ))}
            {page.folded !== null &&
              (unfolded ? (
                page.folded.rows.map((row) => <SparkRow key={row.id} row={row} />)
              ) : (
                <li className="vf-sparks-settings-row" data-row="more">
                  <button type="button" className="vf-sparks-settings-more" onClick={onUnfold}>
                    <span className="vf-sparks-settings-mark" aria-hidden="true">
                      <FieldGlyph name="chevron" size={14} />
                    </span>
                    <span className="vf-sparks-settings-words">
                      <span className="vf-sparks-settings-name">{page.folded.title}</span>
                    </span>
                    <span className="vf-sparks-settings-size">{page.folded.size}</span>
                  </button>
                </li>
              ))}
            {page.deleted !== null && (
              <li className="vf-sparks-settings-row" data-row="deleted">
                <span className="vf-sparks-settings-mark" aria-hidden="true">
                  <FieldGlyph name="sparkle" size={16} />
                </span>
                <span className="vf-sparks-settings-words">
                  <span className="vf-sparks-settings-name">{page.deleted.title}</span>
                  <span className="vf-sparks-settings-line">{page.deleted.line}</span>
                </span>
                <span className="vf-sparks-settings-size">{page.deleted.size}</span>
              </li>
            )}
          </ul>
          <p className="vf-sparks-settings-note">{SPARKS_WORDS.note}</p>
        </>
      )}
      {page !== null && (asking || clearing) && (
        <SettingsAsk
          label={SPARKS_WORDS.confirm}
          lines={page.question}
          confirm={SPARKS_WORDS.confirm}
          running={clearing}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
      {error !== null && (
        <p className="vf-sparks-settings-error" role="alert">
          {error}
        </p>
      )}
    </SettingsSection>
  );
}

/** Both reads, at once: what the Sparks bulk keeps, and the sparks that name and face its rows. */
async function readSparks(
  client: ReturnType<typeof useFielddClient>,
): Promise<{ history: ComposeSparksHistoryResult; sparks: readonly SparkSummary[] }> {
  const [history, list] = await Promise.all([
    client.request("compose.sparks.history", {}),
    client.request("compose.sparks.list", {}),
  ]);
  return {
    history: ComposeSparksHistoryResult.parse(history),
    sparks: ComposeSparksListResult.parse(list).sparks,
  };
}

export function SparksSettings(): ReactElement {
  const client = useFielddClient();
  const [reading, setReading] = useState<SparksReading>({ kind: "looking" });
  const [unfolded, setUnfolded] = useState(false);
  const [asking, setAsking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const read = useCallback((): void => {
    readSparks(client).then(
      ({ history, sparks }) => {
        if (mounted.current)
          setReading({ kind: "read", page: sparksPageOf(history, sparks, Date.now()) });
      },
      () => {
        if (mounted.current) setReading({ kind: "unread" });
      },
    );
  }, [client]);
  useEffect(() => read(), [read]);

  const clear = (): void => {
    setClearing(true);
    setError(null);
    client.request("compose.sparks.history.clear", {}).then(
      () => {
        if (!mounted.current) return;
        setClearing(false);
        setAsking(false);
        read();
      },
      (cause: unknown) => {
        if (!mounted.current) return;
        setClearing(false);
        setAsking(false);
        setError(refusalWords(cause));
        read();
      },
    );
  };

  return (
    <div className="space-y-4">
      <SparksSettingsView
        reading={reading}
        unfolded={unfolded}
        asking={asking}
        clearing={clearing}
        error={error}
        onUnfold={() => setUnfolded(true)}
        onAsk={() => {
          setError(null);
          setAsking(true);
        }}
        onConfirm={clear}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
