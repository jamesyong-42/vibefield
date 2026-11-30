import type { ComposeSayChip } from "@vibefield/contracts";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { SparkFace, type SparkStatus } from "@vibefield/design-kit/spark-face";
import type { ReactElement, ReactNode } from "react";
import { HistoryMark } from "../history/history-mark";
import { ChatStarter } from "./ChatStarter";
import { CrewCardView } from "./CrewCardView";
import type { CrewCard } from "./crew-card";
import { bubbleOf } from "./ThreadFlowView";
import type { ActFact } from "./thread-facts";
import type { TopItem } from "./thread-host";
import { FLOW_WORDS, type Receipt, THREAD_WORDS } from "./thread-words";
import "./thread-slots.css";

// WHAT VIBEFIELD DRAWS IN THE SHARED VIEW'S PLACES (HR-V5, 2026-11-27; S10.2; DESIGN.md §8 "Chat's thread", "What the
// thread draws"): the chips and the receipt on a prompt Chat sent, a say still queued, a wake, an answer, a notify and
// a crew's start with its card, the record's failed line, the hello, Thinking…, the lines at the thread's top, and the
// thread's Not available state. Each is drawn as the thread drew it before the view (`ThreadFlowView`'s markup and
// `thread-flow.css`, the drawing of DESIGN.md's rows), so nothing changes look where the thread moved to the view.
// Catching up… and Not available wear the living mark as History's holds wear it (`history/history-mark.tsx`; §6,
// HG-L1: it moves only while its work does).

/** The spark's face as the thread's lead: 28, still (§2.10, a message's lead). */
export function ThreadLead({
  face,
}: {
  face: { readonly seed: number; readonly status: SparkStatus };
}): ReactElement {
  return <SparkFace seed={face.seed} status={face.status} size={28} />;
}

/** A stretch's line keeps its glyph: `code` at 13, before its words (the view's `runLead`). */
export function ThreadRunLead(): ReactElement {
  return <FieldGlyph name="code" size={13} />;
}

/** Your words: the bubble with its chips, and under it at its right its receipt. */
export function ThreadYou({
  text,
  chips,
  receipt,
}: {
  text: string;
  chips: readonly ComposeSayChip[];
  receipt: Receipt | null;
}): ReactElement {
  return (
    <div className="vf-chat-you" data-row="you">
      <p className="vf-chat-bubble">{bubbleOf(text, chips)}</p>
      {receipt === null ? null : (
        <span
          className="vf-chat-receipt"
          {...(receipt.tone === undefined ? {} : { "data-tone": receipt.tone })}
        >
          {receipt.words}
        </span>
      )}
    </div>
  );
}

const ACT_GLYPHS: Readonly<Record<string, GlyphName>> = {
  wake: "resume",
  answer: "check",
  notify: "message",
  crew: "agents",
};

/** The gap a row of the spark's keeps where its face does not lead. */
function leadOf(lead: boolean, face: { readonly seed: number; readonly status: SparkStatus }) {
  return lead ? (
    <ThreadLead face={face} />
  ) : (
    <span className="vf-chat-msg-gap" aria-hidden="true" />
  );
}

/** VibeField's own act, as a quiet line with its glyph; a crew's card hangs under its line. */
export function ThreadAct({
  item,
  lead,
  face,
  card,
  onCrewRow,
  onOpenGodview,
  onPauseAll,
  onStopAll,
  revealing,
}: {
  item: ActFact;
  lead: boolean;
  face: { readonly seed: number; readonly status: SparkStatus };
  card?: CrewCard | undefined;
  onCrewRow?: ((runtimeRunId: string) => void) | undefined;
  onOpenGodview?: (() => void) | undefined;
  onPauseAll?: ((card: CrewCard) => void) | undefined;
  onStopAll?: ((card: CrewCard) => void) | undefined;
  revealing?: ReadonlySet<string> | undefined;
}): ReactElement {
  const glyph = ACT_GLYPHS[item.what];
  const line = (
    <p className="vf-chat-quiet" data-act={item.what}>
      {glyph === undefined ? null : <FieldGlyph name={glyph} size={13} />}
      <span>{item.words}</span>
    </p>
  );
  if (card === undefined)
    return (
      <div className="vf-chat-msg" data-row="act" data-quiet="">
        {leadOf(lead, face)}
        {line}
      </div>
    );
  return (
    <div className="vf-chat-msg" data-row="act" data-crew="">
      {leadOf(lead, face)}
      <div className="vf-chat-msg-body">
        {line}
        <CrewCardView
          card={card}
          onRow={onCrewRow}
          onOpenGodview={onOpenGodview}
          onPauseAll={onPauseAll}
          onStopAll={onStopAll}
          revealing={revealing}
        />
      </div>
    </div>
  );
}

/** The record's line for a turn that failed, where History's service says nothing of how it ended. */
export function ThreadFailed({ words }: { words: string }): ReactElement {
  return (
    <p className="vf-chat-honest" data-row="failed">
      {words}
    </p>
  );
}

/** A line at the thread's top: the earlier conversations' row (a press), an honest line, or the hello. */
export function ThreadTop({
  item,
  face,
  onEarlier,
  onStarter,
  sending = false,
  startersHeld = false,
}: {
  item: TopItem;
  face: { readonly seed: number; readonly status: SparkStatus };
  onEarlier?: (() => void) | undefined;
  onStarter?: ((words: string) => void) | undefined;
  sending?: boolean | undefined;
  startersHeld?: boolean | undefined;
}): ReactElement {
  switch (item.line) {
    case "earlier":
      return (
        <button
          type="button"
          className="vf-chat-flow-earlier"
          data-row="earlier"
          onClick={onEarlier}
        >
          <FieldGlyph name="chevron" size={13} turn={270} />
          <span>{item.words}</span>
        </button>
      );
    case "hello":
      return (
        <div className="vf-chat-msg" data-row="hello">
          <ThreadLead face={face} />
          <div className="vf-chat-msg-body">
            <p className="vf-chat-reply-text">{item.words}</p>
            <div className="vf-chat-starters" {...(sending ? { "aria-busy": true } : {})}>
              {item.starters.map((starter) => (
                <ChatStarter
                  key={starter.glyph}
                  starter={starter}
                  held={startersHeld}
                  onPress={() => {
                    if (!sending) onStarter?.(starter.words);
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      );
    default:
      return (
        <p className="vf-chat-honest" data-row="honest" data-honest={item.line}>
          {item.words}
        </p>
      );
  }
}

/** Thinking… at the foot while the spark's own run works. */
export function ThreadThinking({
  lead,
  face,
}: {
  lead: boolean;
  face: { readonly seed: number; readonly status: SparkStatus };
}): ReactElement {
  return (
    <div className="vf-chat-msg" data-row="thinking" data-quiet="">
      {leadOf(lead, face)}
      <p className="vf-chat-quiet vf-chat-thinking" role="status">
        <span className="vf-chat-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>{FLOW_WORDS.thinking}</span>
      </p>
    </div>
  );
}

/** A reply as it arrives (HR-V5b; DESIGN.md §8 "A reply as it arrives"): at the flow's foot in Thinking…'s place, drawn
 * as the spark's words are, beside its face, its words the shared view's own prose (handed in by the thread's one
 * module, the only one that imports the view), a caret at their end (thread-slots.css). */
export function ThreadPreview({
  lead,
  face,
  children,
}: {
  lead: boolean;
  face: { readonly seed: number; readonly status: SparkStatus };
  children: ReactNode;
}): ReactElement {
  return (
    <div className="vf-chat-msg" data-row="preview">
      {leadOf(lead, face)}
      <div className="vf-chat-msg-body vf-chat-preview">{children}</div>
    </div>
  );
}

/** The living mark's width beside Catching up… and over Not available (DESIGN.md §8 "The thread's states"). */
export const THREAD_MARK_WIDTH = { catchingUp: 36, unavailable: 60 } as const;

/** Catching up… at the foot: the thread keeps what it holds while History's service reads again (HR-D5): the living
 * mark at 36, then 10, then the words. */
export function ThreadCatchingUp(): ReactElement {
  return (
    <p className="vf-chat-honest vf-chat-catching-up">
      <span className="vf-chat-mark" aria-hidden="true">
        <HistoryMark width={THREAD_MARK_WIDTH.catchingUp} />
      </span>
      <span>{THREAD_WORDS.catchingUp}</span>
    </p>
  );
}

/** Not available (HR-D5): nothing held and History's service restarting, or too old to read a conversation by its
 * turns, centred under the living mark at 60, with Try again, which reads it again. A service too old to read by
 * turns has no work moving, so its mark stands at rest (HG-L1). */
export function ThreadNotAvailable({
  name,
  onRetry,
  resting = false,
  coming = true,
}: {
  name: string;
  /** Try again's act; absent (2026-11-30, a press that would do nothing: DESIGN.md §8, Not available), no Try again */
  onRetry?: (() => void) | undefined;
  resting?: boolean | undefined;
  /** VibeField is restarting the service, and the second line says so; false (2026-11-30, a service that is not
   * coming back by itself: not set up, failed, stopped), the first line alone (DESIGN.md §8, Not available) */
  coming?: boolean | undefined;
}): ReactElement {
  return (
    <div
      className="vf-chat-unavailable"
      data-row="unavailable"
      data-coming={coming ? "" : undefined}
    >
      <span className="vf-chat-mark" aria-hidden="true">
        <HistoryMark width={THREAD_MARK_WIDTH.unavailable} resting={resting} />
      </span>
      <p className="vf-chat-unavailable-line">{THREAD_WORDS.unavailable(name)}</p>
      {coming ? <p className="vf-chat-unavailable-sub">{THREAD_WORDS.restarting}</p> : null}
      {onRetry === undefined ? null : (
        <UiButton className="vf-chat-thread-act" data-act="retry" onClick={onRetry}>
          {THREAD_WORDS.tryAgain}
        </UiButton>
      )}
    </div>
  );
}

/** Words said centred in the flow, as Chat's other honest lines are: a refusal with words of its own. */
export function ThreadWords({ children }: { children: ReactNode }): ReactElement {
  return (
    <p className="vf-chat-flow-words" role="status">
      {children}
    </p>
  );
}
