import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import type { TurnOutcome, TurnRun } from "@vibefield/rosetta-protocol";
import {
  type ConversationLatest,
  type ConversationPrompt,
  ConversationProse,
  type ConversationSessionPort,
  type ConversationTurnFacts,
  type ConversationUnavailable,
  ConversationView,
  type ConversationViewProps,
} from "@vibefield/rosetta-room/conversation";
import "@vibefield/rosetta-room/styles/conversation.css";
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { CrewCard } from "./crew-card";
import type { SparkEntry } from "./spark-status";
import { ownPromptOf, saysOf, type ThreadFact, threadItemsOf } from "./thread-facts";
import type { ThreadHistory } from "./thread-history";
import { ThreadBook, type ThreadHostItem, threadTopOf } from "./thread-host";
import type { Starter } from "./thread-items";
import {
  ThreadAct,
  ThreadCatchingUp,
  ThreadFailed,
  ThreadLead,
  ThreadNotAvailable,
  ThreadPreview,
  ThreadRunLead,
  ThreadThinking,
  ThreadTop,
  ThreadWords,
  ThreadYou,
} from "./thread-slots";
import { lineTime, type ThreadSpine } from "./thread-spine";
import {
  type StreamHeld,
  type StreamLatest,
  type StreamPreviews,
  streamPreviewOf,
  streamPreviewsOf,
  type TranscriptStream,
} from "./thread-stream";
import {
  dateWords,
  dayWords,
  FLOW_WORDS,
  THREAD_VIEW_WORDS,
  THREAD_WORDS,
  threadOutcomeWords,
  threadRequestWords,
  threadRowWords,
  usedToolsWords,
} from "./thread-words";
import type { TranscriptReading } from "./transcript-port";
import "./thread-conversation.css";

// CHAT'S THREAD, DRAWN BY THE SHARED VIEW (HR-V5, 2026-11-27; S10, S19.3, S20; DESIGN.md §8 "Chat's thread"). The ONE
// module of the product that imports the shared conversation view and its sheet; it is reached by the one dynamic
// import of `thread-chunk.tsx` (chunk `ThreadConversation`), never statically. The view reads the spark's conversation
// from History's service through the thread's own ports (`thread-ports.ts`), over the chain the record's spine names
// (`thread-spine.ts`), and draws every prompt, reply and stretch of tools. VibeField draws in its places what no agent's
// file holds (`thread-slots.tsx`): your bubble's chips and receipt on a prompt Chat sent (S20.1, judged over the
// prompts the view has drawn), a say still queued, a wake, an answer, a notify and a crew's start with its card, the
// record's failed line after a turn History's service says nothing of (S20.2), the lines at the thread's top, the
// hello, Thinking…, Catching up… and Not available. A link in a reply is inert (EL7).
// HR-V5b (2026-11-27, S18): a reply the spark is writing stands at the foot as it grows, drawn with the view's own
// prose (`ConversationProse`, so nothing changes look when it lands) and a caret, in Thinking…'s place; the render
// that draws its landed row draws no growing one (`thread-stream.ts`, the handoff).

export interface ThreadConversationProps {
  /** the thread's own ports: a session port over History's lease, and the asset source over it (S19.1, S19.2) */
  readonly sessionPort: ConversationSessionPort;
  readonly assets: ConversationViewProps["assets"];
  readonly entry: SparkEntry;
  /** the spark's record, read (`ready`) */
  readonly reading: TranscriptReading;
  readonly spine: ThreadSpine;
  readonly facts: readonly ThreadFact[];
  /** the window's clock, for the day lines */
  readonly now: number;
  readonly locale?: string | undefined;
  readonly face: { readonly seed: number; readonly status: SparkStatus };
  readonly starters?: readonly Starter[] | undefined;
  readonly startersHeld?: boolean | undefined;
  readonly sending?: boolean | undefined;
  readonly onStarter?: ((words: string) => void) | undefined;
  readonly onEarlier?: (() => void) | undefined;
  /** the spark's own run works: Thinking… stands at the foot */
  readonly working: boolean;
  readonly crews?: ReadonlyMap<string, CrewCard> | undefined;
  readonly onCrewRow?: ((runtimeRunId: string) => void) | undefined;
  readonly onOpenGodview?: (() => void) | undefined;
  readonly onPauseAll?: ((card: CrewCard) => void) | undefined;
  readonly onStopAll?: ((card: CrewCard) => void) | undefined;
  readonly revealing?: ReadonlySet<string> | undefined;
  /** History's service as the thread says it (`threadHistoryOf`, folded where the thread is mounted: 2026-11-30): with
   * no session of the spark held, a service that is not serving is said in the thread (prf-9's mend, 2026-11-30;
   * DESIGN.md §8 "The thread's states", Not available). Absent or null: it serves, or nothing is heard of it */
  readonly history?: ThreadHistory | undefined;
  /** History's own restart (`ThreadHistoryFeed`'s): Try again with no session held while the service has failed
   * (2026-11-30; DESIGN.md §8, Not available); absent, no Try again is drawn there */
  readonly onRestartHistory?: (() => Promise<void>) | undefined;
}

export function ThreadConversation(props: ThreadConversationProps): ReactElement {
  // Try again reads the conversation again: a fresh view, its leases opened anew
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return <ThreadConversationOnce key={attempt} {...props} onRetry={retry} />;
}

function ThreadConversationOnce({
  sessionPort,
  assets,
  entry,
  reading,
  spine,
  facts,
  now,
  locale,
  face,
  starters,
  startersHeld,
  sending,
  onStarter,
  onEarlier,
  working,
  crews,
  onCrewRow,
  onOpenGodview,
  onPauseAll,
  onStopAll,
  revealing,
  history,
  onRestartHistory,
  onRetry,
}: ThreadConversationProps & { readonly onRetry: () => void }): ReactElement {
  const name = entry.spark.name;
  // Try again over a failed History service, with no session held: one ask at a time, and the state follows the
  // service's status, never this press. The pill keeps its look while the ask is out: its word does not say it runs
  // (DESIGN.md §7 "Off", Q2 (a)), and a second press asks nothing (2026-11-30)
  const asking = useRef(false);
  const restartHistory = useCallback(() => {
    if (onRestartHistory === undefined || asking.current) return;
    asking.current = true;
    void onRestartHistory()
      .catch(() => undefined)
      .finally(() => {
        asking.current = false;
      });
  }, [onRestartHistory]);
  // the prompts and turns the view has drawn (S20.1, S20.2) and the replies of the newest turns it told (S20.4): a note
  // that teaches the book something draws again
  const book = useRef(new ThreadBook());
  const learned = useRef(false);
  const [version, setVersion] = useState(0);
  useLayoutEffect(() => {
    if (!learned.current) return;
    learned.current = false;
    setVersion((count) => count + 1);
  });
  const [told, setLatest] = useState<ConversationLatest | null>(null);
  // every newest turn the view tells goes to the book too (2026-11-28, S20.4): the view tells only its newest turn, and
  // the top lines keep a reply one of them held when a later one has none yet
  const onLatest = useCallback((newest: ConversationLatest | null) => {
    if (book.current.noteLatest(newest)) setVersion((count) => count + 1);
    setLatest(newest);
  }, []);
  // the view's newest turn, while a view is drawn (2026-11-28, S18): with no session held the view is gone, and what an
  // earlier conversation's view told is no turn of this thread. The view never takes back what it told as it goes, so
  // the thread forgets it when the chain empties, and a view drawn again starts from none
  const chainless = spine.chain.length === 0;
  const latest = chainless ? null : told;
  // with no session held, History's service as the thread says it: Not available stands while it is not serving
  // (below), and the top says nothing it could only guess while it does (2026-11-30)
  const down = chainless ? (history ?? null) : null;
  useLayoutEffect(() => {
    if (chainless) setLatest(null);
  }, [chainless]);
  // HR-V5b — the replies as they arrive, each message with what the handoff kept of it (S18 as amended 2026-11-28):
  // judged in the view's render against the newest turn it hands `tail`, then kept here against the same turn as the
  // view told it (null while no chain is drawn), so a new session that takes a message never draws Thinking… between
  const streamed = useStreamPreviews(
    reading.state === "ready" ? reading.stream : undefined,
    latest,
  );

  const says = useMemo(() => saysOf(facts), [facts]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is what the book learned since
  const matched = useMemo(
    () => ownPromptOf(book.current.promptsIn(spine.chain), says),
    [says, spine.chain, version],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is what the book learned since
  const items = useMemo<readonly ThreadHostItem[]>(
    () => [
      ...threadTopOf({
        entry,
        reading,
        spine,
        facts,
        latest,
        repliedSince: (since) => book.current.repliedSince(spine.chain, since),
        starters,
        locale,
        historyDown: down !== null,
      }),
      ...(threadItemsOf(
        facts,
        matched,
        book.current.failedPlaces(spine.chain, facts).items,
      ) as readonly ThreadHostItem[]),
    ],
    [entry, reading, spine, facts, latest, starters, locale, down, matched, version],
  );

  const renderPrompt = useCallback(
    (prompt: ConversationPrompt, drawn: ReactNode): ReactNode => {
      if (book.current.notePrompt(prompt)) learned.current = true;
      const say = matched.get(`t:${prompt.sessionId}:${prompt.turnKey}`);
      // a prompt Chat did not send, words typed into the terminal, is the view's own bubble
      if (say === undefined) return drawn;
      return <ThreadYou text={prompt.text} chips={say.chips} receipt={say.receipt} />;
    },
    [matched],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is what the book learned since
  const renderAfterTurn = useCallback(
    (turn: ConversationTurnFacts): ReactNode => {
      if (book.current.noteTurn(turn)) learned.current = true;
      const failed = book.current.failedAfter(turn, spine.chain, facts);
      return failed.length === 0 ? null : (
        <>
          {failed.map((fact) => (
            <ThreadFailed key={fact.key} words={fact.words} />
          ))}
        </>
      );
    },
    [facts, spine.chain, version],
  );
  const renderItem = useCallback(
    (item: ThreadHostItem, place: { lead: boolean }): ReactNode => {
      switch (item.kind) {
        case "top":
          return (
            <ThreadTop
              item={item}
              face={face}
              onEarlier={onEarlier}
              onStarter={onStarter}
              sending={sending}
              startersHeld={startersHeld}
            />
          );
        case "say":
          return <ThreadYou text={item.text} chips={item.chips} receipt={item.receipt} />;
        case "failed":
          return <ThreadFailed words={item.words} />;
        case "act":
          return (
            <ThreadAct
              item={item}
              lead={place.lead}
              face={face}
              card={item.crew === null ? undefined : crews?.get(item.crew)}
              onCrewRow={onCrewRow}
              onOpenGodview={onOpenGodview}
              onPauseAll={onPauseAll}
              onStopAll={onStopAll}
              revealing={revealing}
            />
          );
      }
    },
    [
      face,
      onEarlier,
      onStarter,
      sending,
      startersHeld,
      crews,
      onCrewRow,
      onOpenGodview,
      onPauseAll,
      onStopAll,
      revealing,
    ],
  );
  // a conversation's opening line between two conversations, and at the top once the earlier ones are open; two
  // sessions of one conversation stand with no line between them
  const many =
    new Set(spine.chain.map((session) => spine.conversationOf.get(session)?.index)).size > 1;
  const renderBoundary = useCallback(
    ({ before, after }: { before: string | null; after: string }): ReactNode => {
      const opens = spine.conversationOf.get(after);
      const was = before === null ? undefined : spine.conversationOf.get(before);
      if (opens === undefined || (was === undefined ? !many : was.index === opens.index))
        return <></>;
      return (
        <div className="vf-chat-day" data-row="conversation">
          {FLOW_WORDS.conversation(dateWords(lineTime(opens.startedAt), locale))}
        </div>
      );
    },
    [spine, many, locale],
  );
  const runWords = useCallback((run: TurnRun) => usedToolsWords(run), []);
  const runLead = useCallback(() => <ThreadRunLead />, []);
  const outcomeWords = useCallback(
    (outcome: TurnOutcome) => threadOutcomeWords(outcome, name),
    [name],
  );
  const dayOf = useCallback((at: number) => dayWords(at, now, locale), [now, locale]);
  // a read History's service closed (a grant refused for good) under a service not coming back by itself says the
  // first line alone, its mark at rest: VibeField is not restarting it (2026-11-30, the smoke mends' review finding 6;
  // DESIGN.md §8, Not available). A service too old to read by turns keeps both lines, as DESIGN.md rules for it
  const stays = history === "failed" || history === "resting";
  const unavailable = useCallback(
    (reason: ConversationUnavailable): ReactNode =>
      reason.kind === "refused" ? (
        <ThreadWords>{FLOW_WORDS.unreadable(name, reason.message)}</ThreadWords>
      ) : (
        <ThreadNotAvailable
          name={name}
          onRetry={onRetry}
          resting={reason.kind === "unsupported" || stays}
          coming={reason.kind === "unsupported" || !stays}
        />
      ),
    [name, onRetry, stays],
  );
  // the foot: the reply as it arrives where one is drawn (S18's handoff, over the view's newest turn of this same
  // render), else Thinking… while the spark's own run works; each leads with the face unless the newest turn already
  // ended on the spark's own row. With no view drawn (`alone`), the reply's words stand under the view's root class of
  // their own (2026-11-28, S10.1): the view's sheet scopes every prose rule under it, and the words wear the landed
  // reply's look as they grow
  const foot = useCallback(
    (newest: ConversationLatest | null, lead: boolean, alone: boolean): ReactNode => {
      const preview = streamPreviewOf(streamed, newest, Date.now());
      if (preview !== null) {
        const prose = <ConversationProse text={preview.text} links="inert" />;
        return (
          <ThreadPreview lead={lead} face={face}>
            {alone ? <div className="tr-conv vf-chat-preview-scope">{prose}</div> : prose}
          </ThreadPreview>
        );
      }
      return working ? <ThreadThinking lead={lead} face={face} /> : null;
    },
    [working, face, streamed],
  );
  const tail = useMemo(
    () =>
      working || streamed.size > 0
        ? (newest: ConversationLatest | null) =>
            foot(newest, newest === null || newest.replies === 0, false)
        : undefined,
    [working, streamed, foot],
  );
  const agentLead = useMemo(() => <ThreadLead face={face} />, [face]);

  // no session of the spark is held yet (a new spark, a run History holds nothing of): there is nothing to read from
  // History's service, and the view never leaves its first read over an empty chain, so the thread draws its own items
  // in the flow's column, by their time, the face leading once per run of the spark's rows.
  // prf-9's mend (2026-11-30; DESIGN.md §8 "The thread's states", "Never a blank"): History's service writes the
  // spine, so while it is not serving no session of a new run is ever held, and a reply has nowhere to be drawn from.
  // The thread then says Not available after its own items, so a turn that ended stands with its words, never a
  // blank where the reply would be. Not while the hello stands: a spark that has not worked has no conversation yet.
  // 2026-11-30 (DESIGN.md §8, Not available, amended): a service that does not come back by itself (its mark at rest)
  // is not being restarted, so the state says its first line alone. Try again only where a press does something: a
  // failed service is started again by it (History's own restart); none for one coming back by itself, nor for one
  // not set up or stopped, which nothing in Chat can start (amended again the same day)
  if (chainless) {
    const placed = [...items].sort((a, b) => a.at - b.at);
    const hello = items.some((item) => item.kind === "top" && item.line === "hello");
    let side: string = "none";
    return (
      <div className="vf-chat-flow" data-flow-state="ready">
        <div className="vf-chat-flow-col">
          {placed.map((item) => {
            const lead = item.side === "agent" && side !== "agent";
            side = item.side;
            return (
              <div key={item.key} data-conv-row="item" data-key={`i:${item.key}`}>
                {renderItem(item, { lead })}
              </div>
            );
          })}
          {down === null || hello ? null : (
            <div data-conv-row="item" data-key="unavailable">
              <ThreadNotAvailable
                name={name}
                onRetry={
                  down === "failed" && onRestartHistory !== undefined ? restartHistory : undefined
                }
                resting={down !== "coming"}
                coming={down === "coming"}
              />
            </div>
          )}
          {tail === undefined ? null : (
            <div data-conv-row="tail" data-key="tail">
              {foot(null, side !== "agent", true)}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="vf-chat-flow vf-chat-conv" data-flow-state="ready">
      <ConversationView<ThreadHostItem>
        sessionPort={sessionPort}
        assets={assets}
        chain={spine.chain}
        items={items}
        renderItem={renderItem}
        renderPrompt={renderPrompt}
        renderAfterTurn={renderAfterTurn}
        renderBoundary={renderBoundary}
        agentLead={agentLead}
        runWords={runWords}
        runLead={runLead}
        runRowWords={threadRowWords}
        requestWords={threadRequestWords}
        outcomeWords={outcomeWords}
        compactionWords={THREAD_WORDS.compaction(name)}
        dayWords={dayOf}
        words={THREAD_VIEW_WORDS}
        links="inert"
        {...(tail === undefined ? {} : { tail })}
        empty={<></>}
        reading={<ThreadWords>{FLOW_WORDS.reading(name)}</ThreadWords>}
        catchingUp={<ThreadCatchingUp />}
        unavailable={unavailable}
        onLatest={onLatest}
        label={`${name}'s conversation`}
      />
    </div>
  );
}

const NO_HELD: ReadonlyMap<string, StreamHeld> = new Map();
const NO_PREVIEWS: StreamPreviews = new Map();
const hearNothing = (): (() => void) => () => undefined;
const holdNothing = (): ReadonlyMap<string, StreamHeld> => NO_HELD;

/** The thread's growing replies: what the reading's stream holds, each message with what the handoff kept of it (its
 * baseline, the view's newest turn as this thread knew it when the first frame was held or a new session took it, and
 * whether the handoff hid it). */
function useStreamPreviews(
  stream: TranscriptStream | undefined,
  latest: StreamLatest | null,
): StreamPreviews {
  const held = useSyncExternalStore(
    stream?.subscribe ?? hearNothing,
    stream?.current ?? holdNothing,
  );
  const previews = useRef<StreamPreviews>(NO_PREVIEWS);
  previews.current = streamPreviewsOf(held, previews.current, latest);
  return previews.current;
}
