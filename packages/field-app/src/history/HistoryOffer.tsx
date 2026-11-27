import { HISTORY_KEPT_MOMENT } from "@vibefield/contracts/setup";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import { type ReactElement, useState } from "react";
import { peekHost } from "../host";
import { historySettingsReachable, openHistorySettings } from "../panels/history-settings-focus";
import { bringInAgents } from "../setup/consent-act";
import { HISTORY_WORDS } from "../setup/history-words";
import { agentPastMoment, retireSetupMoment, useSetupLedger } from "../setup/ledger";
import { useHistoryCensus } from "../setup/use-history-census";
import { type HistoryOffer, offerOf, updateOwed } from "./history-offer";
import "./history-offer.css";

// HISTORY'S HEAD (track HR, HR-V3; HR-D1, HR-D8, HR-D23, HR-D31 ruled by James 2026-11-26; DESIGN.md §8 "The
// moments" — earlier sessions, offered once; History keeps what you run). Once History's room is open, one row at
// its head, at most: the update row while `history-kept` is owed, and after it the offer, which names every agent
// with sessions from outside VibeField that are not brought in, once. Bring them in brings every named agent in with
// one act (`index.enroll` with their kinds; what is brought in only grows); Not now retires each named moment for
// good; after either, the offer waits only in History's circle and in Settings → History. VibeField's, in the
// frame's act slot over the room. The two cards are controller-free, so the catalog mounts the shipping faces.

/** The offer row, controller-free. */
export function HistoryOfferCard({
  offer,
  busy = false,
  error = null,
  onBringIn,
  onNotNow,
}: {
  offer: HistoryOffer;
  busy?: boolean;
  /** a refusal: "Couldn't bring in your history." */
  error?: string | null;
  onBringIn: () => void;
  onNotNow: () => void;
}): ReactElement {
  // the marks: the first two, a second overlapping the first
  const marks = offer.rows.slice(0, 2);
  return (
    <section className="vf-history-offer" aria-label={offer.title}>
      <span className="vf-history-offer-marks" data-count={marks.length} aria-hidden="true">
        {marks.map((row) => (
          <span key={row.kind} className="vf-history-offer-mark">
            {row.agent !== null && <AgentIcon providerId={row.agent} />}
          </span>
        ))}
      </span>
      <p className="vf-history-offer-words">
        <strong>{offer.title}</strong> {offer.facts}
      </p>
      {error !== null && (
        <p className="vf-history-offer-error" role="alert">
          {error}
        </p>
      )}
      <div className="vf-history-offer-acts">
        <UiButton
          className="vf-history-offer-act"
          variant="primary"
          running={busy}
          onClick={onBringIn}
        >
          {busy ? HISTORY_WORDS.bringingIn : HISTORY_WORDS.bringThemIn}
        </UiButton>
        <UiButton className="vf-history-offer-act" disabled={busy} onClick={onNotNow}>
          {HISTORY_WORDS.notNow}
        </UiButton>
      </div>
    </section>
  );
}

/** The update row (HR-D31), controller-free: the `history` glyph in the marks' column, its two sentences, OK and,
 * where the frame can open it, History Settings…. */
export function HistoryUpdateCard({
  onOk,
  onSettings,
}: {
  onOk: () => void;
  /** History Settings…; absent: nothing opens the page here, so the act is not drawn */
  onSettings?: (() => void) | undefined;
}): ReactElement {
  return (
    <section className="vf-history-offer" data-kind="update" aria-label={HISTORY_WORDS.updateTitle}>
      <span className="vf-history-offer-marks" aria-hidden="true">
        <FieldGlyph name="history" size={18} className="vf-history-offer-glyph" />
      </span>
      <p className="vf-history-offer-words">
        <strong>{HISTORY_WORDS.updateTitle}</strong> {HISTORY_WORDS.updateVoice}
      </p>
      <div className="vf-history-offer-acts">
        <UiButton className="vf-history-offer-act" variant="primary" onClick={onOk}>
          {HISTORY_WORDS.ok}
        </UiButton>
        {onSettings !== undefined && (
          <UiButton className="vf-history-offer-act" onClick={onSettings}>
            {HISTORY_WORDS.historySettings}
          </UiButton>
        )}
      </div>
    </section>
  );
}

/** History's head while the room is open: the update row while it is owed, else the offer while an agent waits. */
export function HistoryHead(): ReactElement | null {
  const client = useFielddClient();
  const { census } = useHistoryCensus(client);
  const ledger = useSetupLedger();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const [updated, setUpdated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // whether the frame opens Settings → History when asked: its chrome listens from its mount, before History's
  const settings = historySettingsReachable();

  if (!updated && updateOwed(ledger)) {
    const retire = (): void => {
      setUpdated(true);
      client
        .request("setup.moment", { moment: HISTORY_KEPT_MOMENT, state: "retired" })
        .catch(() => undefined);
    };
    return (
      <HistoryUpdateCard
        onOk={retire}
        onSettings={
          settings
            ? () => {
                retire();
                openHistorySettings();
              }
            : undefined
        }
      />
    );
  }

  const offer = offerOf(census, ledger, answered, Date.now());
  if (offer === null) return null;
  const named = offer.rows.flatMap((row) => (row.agent === null ? [] : [row.agent]));
  const leave = (): void => {
    setAnswered((before) => new Set([...before, ...named]));
    setError(null);
  };
  return (
    <HistoryOfferCard
      offer={offer}
      busy={busy}
      error={error}
      onBringIn={() => {
        setBusy(true);
        setError(null);
        // one act for every agent named; their moments are retired by it (`bringInHistory`'s `asked`)
        bringInAgents(client, offer.rows).then(
          () => {
            setBusy(false);
            leave();
          },
          (cause: unknown) => {
            setBusy(false);
            // DESIGN.md §9 (IS-282-1): the page says the act; what failed is the log's
            peekHost()
              ?.logger.child({ component: "history_offer" })
              .warn("renderer.history.offer_failed", "Bring them in was refused", {
                cause: (cause instanceof Error ? cause.message : String(cause)).slice(0, 512),
              });
            setError(HISTORY_WORDS.couldnt);
          },
        );
      }}
      onNotNow={() => {
        leave();
        for (const agent of named)
          retireSetupMoment(client, agentPastMoment(agent)).catch(() => undefined);
      }}
    />
  );
}
