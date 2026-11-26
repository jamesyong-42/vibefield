import type { AgentSessionOrigin, SparkId } from "@vibefield/contracts";
import type { Agent, AgentSessionInfo } from "@vibefield/puppeteer-runtime";

// CP-4a2b (§13a slice 3; Q8, D6) — a run as it ENTERS the agent runtime (agent-runtime.ts's `enter`), heard by every
// listener of `onRunEntered`. Since TH-1 the hook told a spark's own runs alone, to their transcript; a flow's steps
// are heard by the same door (flow-step-events.ts), so every run is told, with who started it (`origin`) and the spark
// it is the own session of (`spark`). The two are different facts (D6): a spark's own session is
// `{origin: {by: "you"}, spark}` (daemon.ts's hatch), and a run a spark STARTED is `{origin: {by: "spark", spark}}`
// with no own spark. A transcript reads `spark` alone, never `origin`.

/** How a run came to be entered: a birth begins a conversation; a resume continues one; a re-attach is the same run
 * again after fieldd restarted; an adoption is a run typed in a pane. */
export type RunBegun = "spawn" | "resume" | "reattach" | "adopt";

/** What a listener hears a run by: puppeteer's Agent, its one `.on(...)` surface and its monitor. */
export type RunEnteredAgent = Pick<Agent, "on" | "monitor">;

/** A run that entered: its agent, its id, how it began, and its record's compose facts, when it has them. */
export interface RunEntered {
  readonly agent: RunEnteredAgent;
  readonly runtimeRunId: string;
  readonly begun: RunBegun;
  /** who started the run, as its record says (CP-D15); absent reads `you` */
  readonly origin?: AgentSessionOrigin;
  /** the spark this run is the OWN session of (CP-1c); never the spark that started it, which is `origin.spark` */
  readonly spark?: SparkId;
}

/** An event the run's own conversation made, live: never a subagent's (a non-root actor), never one reconstructed
 * from history (a replay). */
export const ownLive = (envelope: {
  readonly agentId?: string;
  readonly replay?: boolean;
}): boolean => envelope.agentId === undefined && envelope.replay !== true;

// HR-V1 (2026-11-26) — a run HOLDS an agent session, said in one place (`AgentRuntimeService.onSessionBound`): when
// the run enters, whenever its session changes, and for every session its agent starts inside it. The marks record is
// written from it, so a session that ever ran in VibeField is always kept in History. A child session is never said:
// History takes a session's tree with its root.

/** A run holds this agent session, and how the runtime learned it: the run's entry (`RunBegun`), a change of the run's
 * session (`change`), a session its agent started inside the run (`started`), a fork (`fork`, no emitter yet), or a
 * session record read back (`seed`, `markableRecords`). The folder, the spark and the profile are the run's record's,
 * never an event's. */
export interface SessionBound {
  readonly runtimeRunId: string;
  /** the catalog id (puppeteer's provider id, AC-D2) */
  readonly provider: string;
  readonly nativeSessionId: string;
  /** the folder the run was launched in, as its record keeps it */
  readonly cwd: string;
  readonly profileId?: string;
  /** the run's Agent Profile; `"native"` is This Mac's. Absent: a persona no profile was filed for */
  readonly profileSet?: string;
  /** the spark this run is the OWN session of; never the spark that started it */
  readonly spark?: SparkId;
  /** ISO */
  readonly at: string;
  readonly learned:
    | "spawn"
    | "resume"
    | "adopt"
    | "reattach"
    | "change"
    | "started"
    | "fork"
    | "seed";
}

/** The shape of a placeholder an adapter mints for a run before it has found the run's session: a lowercase word,
 * then `-pending-`. A shape of ids, not any one agent's name. */
const PLACEHOLDER_SESSION_ID = /^[a-z][a-z0-9]*-pending-/;

/** Whether the run's id names the session it holds, or stands in for one not found yet. Not while puppeteer marks the
 * continuation `provisional` (read by name: a runtime that predates the flag never writes it), not while the id has a
 * placeholder's shape (the one sign of a placeholder a runtime without the flag gives), and not while the agent has
 * written no conversation under it (`resumable: false`, RA-D7). */
export function isBoundSession(
  info: Pick<AgentSessionInfo, "nativeSession" | "continuation">,
): boolean {
  return (
    isBoundContinuation(info.continuation) && !PLACEHOLDER_SESSION_ID.test(info.nativeSession.id)
  );
}

/** `isBoundSession`'s test over a continuation alone: a session record's, whose passthrough keeps the flag as puppeteer
 * said it, or an id with no flags of its own. */
export function isBoundContinuation(continuation: {
  readonly nativeSessionId: string;
  readonly resumable?: boolean | undefined;
}): boolean {
  if ((continuation as { readonly provisional?: unknown }).provisional === true) return false;
  if (continuation.resumable === false) return false;
  return !PLACEHOLDER_SESSION_ID.test(continuation.nativeSessionId);
}
