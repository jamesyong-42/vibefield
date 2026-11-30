import type { IndexStatus } from "@vibefield/contracts/agent-index";
import { type ComponentType, type ReactNode, useMemo } from "react";
import { useIndexStatus } from "../history/first-reading";

// HISTORY'S SERVICE AS CHAT'S THREAD SAYS IT (HR-V5, 2026-11-30; DESIGN.md §8 "The thread's states", Not available).
// A thread with no session held says Not available while History's service is not serving. It needs one of a few
// answers from the window's History status, never the status itself: the status is pushed whole at up to 1 Hz while
// History brings sessions in (its projects and the runtimes' meters move), so it is read where the thread is mounted
// and folded there to a primitive, and a frame whose answer did not change redraws nothing under it. Read at the
// window's root, every frame redrew the window's chrome and the whole of Chat (the smoke mends' review, finding 2).

/** The rosettad phases the supervisor does not leave by itself: the mark rests (HG-L1) while one of them stands. */
const HISTORY_RESTING: ReadonlySet<string> = new Set(["unconfigured", "failed", "stopped"]);

/** History's service as the thread says it while no session of the spark is held: null while it serves, or while
 * nothing is heard of it yet (never a guess); `resting`, a service that does not come back by itself; `coming`, one
 * that does (starting, restarting, rebuilding, and a phase this build has not heard of, read as coming: a tolerant
 * reader's choice). */
export type ThreadHistory = "coming" | "resting" | null;

/** The window's History status as the thread says it: `rosettad.phase`, the supervisor's, which is `ready` for every
 * phase of rosetta's own reading (a serving service). */
export function threadHistoryOf(status: IndexStatus | null | undefined): ThreadHistory {
  if (status === null || status === undefined) return null;
  const phase = status.rosettad.phase;
  if (phase === "ready") return null;
  return HISTORY_RESTING.has(phase) ? "resting" : "coming";
}

/** What the thread's mount hands the thread from the window's History status. */
export type ThreadHistoryFeedChild = (history: ThreadHistory) => ReactNode;

/** A reader of the window's History status where the thread is mounted: the window's own (`ThreadHistoryFeed`), or a
 * test's or the catalog's. */
export type ThreadHistoryFeedLike = ComponentType<{ readonly children: ThreadHistoryFeedChild }>;

/** The window's History status as pushed (`index.status.subscribe`, the one feed the frame's History cell holds),
 * folded to the thread's answer: the element drawn is kept while the answer and `children` are unchanged, so a frame
 * that changes nothing the thread says redraws nothing under it. Inside the window's fieldd provider only. */
export function ThreadHistoryFeed({
  children,
}: {
  readonly children: ThreadHistoryFeedChild;
}): ReactNode {
  const history = threadHistoryOf(useIndexStatus());
  return useMemo(() => children(history), [children, history]);
}
