import type { SparkTranscriptPartial } from "@vibefield/contracts";

// A REPLY AS IT ARRIVES (HR-V5b, 2026-11-27; S18; DESIGN.md §8 "A reply as it arrives", HR-D11 (a)). While the spark
// writes a reply, fieldd streams its text so far down the record's own socket (`partial`, never stored, never a line of
// the file), and the thread draws it at its foot as the reply grows; when the reply lands from History's service it
// takes the growing one's place in the same moment, so nothing jumps, and the two are never both drawn. This file is
// pure, and the phone ports it (S18, `chat-thread-stream.golden.json`):
//
// - What the window holds (`StreamHeld`, by run): each run's newest frame, a newer `message` included, and when its
//   stream was cleared (`partial-clear`: its turn or its run ended). A cleared stream leaves `PREVIEW_LINGER_MS` later.
// - The handoff (`StreamPreview`; S18 as amended 2026-11-28): a message's baseline is the session and the newest
//   reply's ordinal of the view's newest turn (`ConversationLatest`) in the render that first holds it, or none when no
//   view is drawn or it told no newest turn. In every render, against THAT render's newest turn (`previewShown`): a
//   turn of another session (none included) that holds no reply yet takes the message (drawn, and its baseline from
//   then on); one of another session that holds a reply hides it; in the baseline's session it is drawn until a reply
//   past the baseline lands (rosetta's row has landed: the render that draws the row draws no preview); with no newest
//   turn it is drawn; `PREVIEW_LINGER_MS` after its stream was cleared it leaves. A message the handoff hid is never
//   drawn again; only a newer message of its run is judged afresh. The judgement is the render's, and the thread keeps
//   its outcome after (`streamPreviewsOf`), so no render draws Thinking… in between. The frame's turn and index are not
//   read: a message first held before the row of the message before it lands (one session) is hidden when that row
//   lands, and Thinking… stands until its own row does (the accepted limit). Never both drawn.
// - The thread draws the newest frame among the runs it holds; the transcript reader keeps them (`transcriptStream`).
//
// Six agents report a reply as it grows (Claude Code, Codex, Grok, Hermes, Kimi Code, OpenCode); for the others no
// frame comes, and the thread says Thinking… until the reply lands, as before.

/** How long a growing reply stays drawn after its stream was cleared while its row has not landed (S18: 2 s). */
export const PREVIEW_LINGER_MS = 2_000;

/** One run's streamed reply as the window holds it. */
export interface StreamHeld {
  readonly run: string;
  readonly message: string;
  readonly turn: string | null;
  readonly turnAt: string;
  /** the message's place among its turn's distinct messages */
  readonly index: number;
  /** the whole text so far */
  readonly text: string;
  readonly at: string;
  /** epoch ms the run's stream was cleared (`partial-clear`); null while it streams */
  readonly clearedAt: number | null;
}

/** What the handoff reads of the view's newest turn: its session and its newest reply's ordinal (S10.2's
 * `ConversationLatest`). */
export interface StreamLatest {
  readonly sessionId: string;
  readonly lastReplyOrdinal: number | null;
}

/** The view's newest turn when a message's first frame was held, or the newest turn of a new session that took it. */
export interface StreamBaseline {
  readonly sessionId: string | null;
  readonly lastReplyOrdinal: number | null;
}

/** A held stream with the baseline of its message, and whether the handoff has hidden it (for good). */
export interface StreamPreview extends StreamHeld {
  readonly baseline: StreamBaseline;
  readonly hidden: boolean;
}

/** What the thread holds of the streamed replies, by run: each with its message's baseline. */
export type StreamPreviews = ReadonlyMap<string, StreamPreview>;

const NO_STREAM: ReadonlyMap<string, StreamHeld & StreamPreview> = new Map();

/** A frame heard: the newest for its run, replacing the older one (a newer message included); it streams again. */
export function streamHeard(
  held: ReadonlyMap<string, StreamHeld>,
  frame: SparkTranscriptPartial,
): ReadonlyMap<string, StreamHeld> {
  const next = new Map(held);
  next.set(frame.run, {
    run: frame.run,
    message: frame.message,
    turn: frame.turn ?? null,
    turnAt: frame.turnAt,
    index: frame.index,
    text: frame.text,
    at: frame.at,
    clearedAt: null,
  });
  return next;
}

/** A run's stream cleared at `now`: what it holds stays `PREVIEW_LINGER_MS` more. A run that holds none: unchanged. */
export function streamCleared(
  held: ReadonlyMap<string, StreamHeld>,
  run: string,
  now: number,
): ReadonlyMap<string, StreamHeld> {
  const was = held.get(run);
  if (was === undefined || was.clearedAt !== null) return held;
  const next = new Map(held);
  next.set(run, { ...was, clearedAt: now });
  return next;
}

/** What is held at `now`: a stream cleared `PREVIEW_LINGER_MS` ago or more has left. */
export function streamAt(
  held: ReadonlyMap<string, StreamHeld>,
  now: number,
): ReadonlyMap<string, StreamHeld> {
  let next: Map<string, StreamHeld> | null = null;
  for (const [run, each] of held) {
    if (each.clearedAt === null || now - each.clearedAt < PREVIEW_LINGER_MS) continue;
    next ??= new Map(held);
    next.delete(run);
  }
  return next ?? held;
}

/** How long until the first cleared stream held at `now` leaves (at least 1 ms), or null when none is held. */
function lingerLeft(held: ReadonlyMap<string, StreamHeld>, now: number): number | null {
  let left: number | null = null;
  for (const each of held.values()) {
    if (each.clearedAt === null) continue;
    const wait = Math.max(1, each.clearedAt + PREVIEW_LINGER_MS - now);
    if (left === null || wait < left) left = wait;
  }
  return left;
}

/** The view's newest turn as a baseline: no session before the view told one. */
export function baselineOf(latest: StreamLatest | null): StreamBaseline {
  return latest === null
    ? { sessionId: null, lastReplyOrdinal: null }
    : { sessionId: latest.sessionId, lastReplyOrdinal: latest.lastReplyOrdinal };
}

/** What the handoff keeps of a message. */
interface Handoff {
  readonly baseline: StreamBaseline;
  readonly hidden: boolean;
}

/** What the handoff keeps of a message after a render that read the view's newest turn `latest` (S18 as amended
 * 2026-11-28): a new session that holds no reply yet takes it as its baseline, a reply that hides it hides it for
 * good, and anything else leaves it as it was (the same object). */
function handoffAfter(was: Handoff, latest: StreamLatest | null): Handoff {
  if (was.hidden || latest === null) return was;
  const ordinal = latest.lastReplyOrdinal;
  if (latest.sessionId !== was.baseline.sessionId)
    return ordinal === null
      ? { baseline: baselineOf(latest), hidden: false }
      : { ...was, hidden: true };
  return replyPast(ordinal, was.baseline) ? { ...was, hidden: true } : was;
}

/** Whether the newest reply's ordinal is past the baseline's: a baseline's none is passed by any reply. */
function replyPast(ordinal: number | null, baseline: StreamBaseline): boolean {
  return (
    ordinal !== null && (baseline.lastReplyOrdinal === null || ordinal > baseline.lastReplyOrdinal)
  );
}

/** The thread's previews after what the window holds changed, or the view's newest turn did: a run's message keeps
 * what the handoff kept of it, judged again against `latest`; a new message takes `latest` as its baseline; a run no
 * longer held leaves. */
export function streamPreviewsOf(
  held: ReadonlyMap<string, StreamHeld>,
  previous: StreamPreviews,
  latest: StreamLatest | null,
): StreamPreviews {
  if (held.size === 0) return NO_STREAM;
  const next = new Map<string, StreamPreview>();
  let same = held.size === previous.size;
  for (const [run, each] of held) {
    const was = previous.get(run);
    const kept = was !== undefined && was.message === each.message ? was : undefined;
    const handoff = handoffAfter(kept ?? { baseline: baselineOf(latest), hidden: false }, latest);
    if (
      kept !== undefined &&
      sameHeld(kept, each) &&
      handoff.baseline === kept.baseline &&
      handoff.hidden === kept.hidden
    )
      next.set(run, kept);
    else {
      same = false;
      next.set(run, { ...each, baseline: handoff.baseline, hidden: handoff.hidden });
    }
  }
  return same ? previous : next;
}

function sameHeld(a: StreamHeld, b: StreamHeld): boolean {
  return (
    a.text === b.text &&
    a.at === b.at &&
    a.clearedAt === b.clearedAt &&
    a.index === b.index &&
    a.turn === b.turn &&
    a.turnAt === b.turnAt
  );
}

/** Whether `preview` is drawn in the render that reads the view's newest turn `latest` at `now` (S18 as amended
 * 2026-11-28, its rules (1) to (5)), judged against that render's own newest turn. */
export function previewShown(
  preview: StreamPreview,
  latest: StreamLatest | null,
  now: number,
): boolean {
  // (5) its stream cleared 2 s ago or more; and a message the handoff hid is never drawn again
  if (preview.clearedAt !== null && now - preview.clearedAt >= PREVIEW_LINGER_MS) return false;
  if (preview.hidden) return false;
  // (4) no newest turn: no view is drawn, or it told none
  if (latest === null) return true;
  // (1) a new session with no reply yet takes the message; (2) one that holds a reply: the conversation moved on, and
  // the row may already be drawn
  if (latest.sessionId !== preview.baseline.sessionId) return latest.lastReplyOrdinal === null;
  // (3) a reply past the baseline: rosetta's row has landed, and the render that draws it draws no preview
  return !replyPast(latest.lastReplyOrdinal, preview.baseline);
}

/** The growing reply the thread draws in this render: the newest frame of the runs held, when it is shown. */
export function streamPreviewOf(
  previews: StreamPreviews,
  latest: StreamLatest | null,
  now: number,
): StreamPreview | null {
  let newest: StreamPreview | null = null;
  for (const each of previews.values())
    if (newest === null || Date.parse(each.at) > Date.parse(newest.at)) newest = each;
  return newest !== null && previewShown(newest, latest, now) ? newest : null;
}

/** The window's streamed replies for one spark's record: what the thread reads. */
export interface TranscriptStream {
  /** what is held now (the same map until something changes) */
  current(): ReadonlyMap<string, StreamHeld>;
  /** heard at each change; the answer stops it */
  subscribe(listener: () => void): () => void;
}

/** The reader's side of it. */
export interface TranscriptStreamWriter extends TranscriptStream {
  heard(frame: SparkTranscriptPartial): void;
  cleared(run: string): void;
  /** every run's stream cleared at once: the socket dropped (the worker sends the newest to the next open) */
  clearedAll(): void;
  /** the reader stopped: what it held leaves (said once), its timers end, and nothing more is said */
  dispose(): void;
}

/** A stream the transcript reader writes and the thread reads; a cleared run leaves `PREVIEW_LINGER_MS` later. */
export function transcriptStream(now: () => number = () => Date.now()): TranscriptStreamWriter {
  let held: ReadonlyMap<string, StreamHeld> = NO_STREAM;
  let disposed = false;
  const listeners = new Set<() => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const set = (next: ReadonlyMap<string, StreamHeld>): void => {
    if (next === held || disposed) return;
    held = next;
    for (const listener of [...listeners]) listener();
  };
  // a timer that fires while the reader's clock reads short of the linger (the two clocks are not one) arms again for
  // the shortest time left, so a cleared reply never stands until the next frame (2026-11-28)
  const leaveLater = (wait: number = PREVIEW_LINGER_MS): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (disposed) return;
      const at = now();
      set(streamAt(held, at));
      const left = lingerLeft(held, at);
      if (left !== null) leaveLater(left);
    }, wait);
    timers.add(timer);
  };
  return {
    current: () => held,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    heard(frame) {
      set(streamHeard(held, frame));
    },
    cleared(run) {
      const next = streamCleared(held, run, now());
      if (next === held) return;
      set(next);
      leaveLater();
    },
    clearedAll() {
      let next = held;
      for (const run of held.keys()) next = streamCleared(next, run, now());
      if (next === held) return;
      set(next);
      leaveLater();
    },
    dispose() {
      // a reading kept on screen after its reader stopped draws no growing reply of it
      set(NO_STREAM);
      disposed = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      listeners.clear();
    },
  };
}
