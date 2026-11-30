import type { IndexStatus } from "@vibefield/contracts/agent-index";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ComponentType, type ReactNode, useCallback, useMemo } from "react";
import { useIndexStatus } from "../history/first-reading";
import { restartIndex } from "../history/index-restart";

// HISTORY'S SERVICE AS CHAT'S THREAD SAYS IT (HR-V5, 2026-11-30; DESIGN.md §8 "The thread's states", Not available).
// A thread with no session held says Not available while History's service is not serving. It needs one of a few
// answers from the window's History status, never the status itself: the status is pushed whole at up to 1 Hz while
// History brings sessions in (its projects and the runtimes' meters move), so it is read where the thread is mounted
// and folded there to a primitive, and a frame whose answer did not change redraws nothing under it. Read at the
// window's root, every frame redrew the window's chrome and the whole of Chat (the smoke mends' review, finding 2).

/** The rosettad phases the supervisor does not leave by itself, and nothing in Chat can start: the mark rests (HG-L1)
 * while one of them stands. `failed` is the third such phase, the one Try again can start again. */
const HISTORY_RESTING: ReadonlySet<string> = new Set(["unconfigured", "stopped"]);

/** History's service as the thread says it while no session of the spark is held: null while it serves, or while
 * nothing is heard of it yet (never a guess); `failed`, a service the supervisor gave up on, which only a restart
 * leaves (`system.index.restart`: Try again, 2026-11-30); `resting`, one not set up or stopped, which nothing in Chat
 * can start; `coming`, one that comes back by itself (starting, restarting, rebuilding, and a phase this build has
 * not heard of, read as coming: a tolerant reader's choice). */
export type ThreadHistory = "coming" | "failed" | "resting" | null;

/** The window's History status as the thread says it: `rosettad.phase`, the supervisor's, which is `ready` for every
 * phase of rosetta's own reading (a serving service). */
export function threadHistoryOf(status: IndexStatus | null | undefined): ThreadHistory {
  if (status === null || status === undefined) return null;
  const phase = status.rosettad.phase;
  if (phase === "ready") return null;
  if (phase === "failed") return "failed";
  return HISTORY_RESTING.has(phase) ? "resting" : "coming";
}

/** What the thread's mount hands the thread from the window's History status: its answer, and History's own restart
 * (the act of History's band, `restartIndex`), which the thread's Try again presses while the service has failed;
 * what comes of it is the status's to say. */
export type ThreadHistoryFeedChild = (
  history: ThreadHistory,
  restart: () => Promise<void>,
) => ReactNode;

/** A reader of the window's History status where the thread is mounted: the window's own (`ThreadHistoryFeed`), or a
 * test's or the catalog's. */
export type ThreadHistoryFeedLike = ComponentType<{ readonly children: ThreadHistoryFeedChild }>;

/** The window's History status as pushed (`index.status.subscribe`, the one feed the frame's History cell holds),
 * folded to the thread's answer: the element drawn is kept while the answer and `children` are unchanged, so a frame
 * that changes nothing the thread says redraws nothing under it. Its restart is the window's own door to History's
 * service, the one History's band presses (`system.index.restart`). Inside the window's fieldd provider only. */
export function ThreadHistoryFeed({
  children,
}: {
  readonly children: ThreadHistoryFeedChild;
}): ReactNode {
  const client = useFielddClient();
  const history = threadHistoryOf(useIndexStatus());
  const restart = useCallback(async (): Promise<void> => {
    await restartIndex(client);
  }, [client]);
  return useMemo(() => children(history, restart), [children, history, restart]);
}
