import { z } from "zod";
import { AbsoluteDataRoot, AgentProfileSetId, AgentProviderId } from "./agent-index";
import { SparkId } from "./agent-session";

// ── HR-V1 (2026-11-26): THE MARKS RECORD. A session is marked when it runs in VibeField, and a mark is never consent
// for anything else in the agent's folder. fieldd keeps one record per user, beside the enrollment record
// (`LAYOUT.INDEX_MARKS_FILE`, its key `LAYOUT.INDEX_MARKS_KEY_FILE`): JSONL, appended and never rewritten, 0600 in a
// 0700 folder, one `write` and one `fsync` per append. Each line's `mac` is HMAC-SHA256, hex, over
// `canonicalJson({prev, line without mac})`, `prev` the line before's `mac` (`""` for the head), so a line dropped,
// moved or copied breaks the chain. From it fieldd works out the sessions VibeField ran and hands rosetta those sets at
// every ready; rosetta never sees a mark. The file and its key are fieldd's own, and no clear moves them.
//
// Three kinds of line. The `head` is the first, and names the file's `format`: a head whose format is above this
// build's holds the file, and nothing is written. A `mark` says a session ran here. A `tomb` says a bulk holding the
// session was cleared: the session is read into no store until it runs here again. Fold: per `(agent, session)` the
// last line in file order stands, but a tomb is undone only by a mark whose `at` (the time of the move) is LATER than
// the tomb's, and never by a `reattach`: a start from before the clear, replayed after it, brings nothing back.
// (HR-V1, mend of 2026-11-26: this said that any mark after a tomb in file order revived the session.)
//
// TOLERANT: a line holds its place in the chain by its `kind`, `seq` and `mac` alone (`SessionMarksLinePlace`, its
// kind OPEN), and `readSessionMarksLine` takes the known kinds. A line whose MAC verifies was written by fieldd and is
// never a forgery: a kind this build does not know, and a known kind whose body this build cannot read (its `v` and
// `at` included), are both skipped with the chain kept. (HR-V1, mend of 2026-11-26: a body that did not parse failed
// verification as a forged line does, which set the file aside and lost every later line, its tombs included. Mend 2,
// the same day: a line with no `at`, a `v` below 1 or a kind over 32 characters still did.) `learned` is OPEN.
// TS-only: fieldd writes and reads it; field-native never does. ──

/** The file format this build writes in its head, and the highest it reads: a head above it holds the file. */
export const SESSION_MARKS_FORMAT = 1;

/** The line version this build writes (`v`). */
export const SESSION_MARKS_LINE_VERSION = 1;

/** The index grammar for an agent's own session id (S1 rule 9 of the enrollment record, format 2): 1 to 256 bytes,
 * no `/`, no NUL. A native id it refuses is never marked, and never written into a store's filter. */
export const INDEX_SESSION_ID_MAX_BYTES = 256;

const utf8 = new TextEncoder();

/** Whether an agent's own session id is one the index grammar admits. */
export function isIndexSessionId(id: string): boolean {
  const bytes = utf8.encode(id).length;
  return (
    bytes >= 1 && bytes <= INDEX_SESSION_ID_MAX_BYTES && !id.includes("/") && !id.includes("\0")
  );
}

/** An agent's own session id, by the index grammar. */
export const IndexNativeSessionId = z
  .string()
  .refine(isIndexSessionId, "a session id is 1 to 256 bytes, with no `/` and no NUL");
export type IndexNativeSessionId = z.infer<typeof IndexNativeSessionId>;

/** A line's signature: HMAC-SHA256, hex. */
export const SessionMarksMac = z.string().regex(/^[0-9a-f]{64}$/);

/** How fieldd learned of the session, OPEN: `spawn | resume | adopt | reattach | change | started | fork | seed` on a
 * mark, `cleared` on a tomb. */
export const SessionMarkLearned = z.string().min(1).max(32);

/** What a line must carry to hold its place in the chain (S14.1 item 4): its `kind` (OPEN), `seq` and `mac`. A line
 * without them is `invalid`; anything else a line lacks is its body's, and makes it `unknown` at worst. */
export const SessionMarksLinePlace = z
  .object({
    seq: z.number().int().min(1),
    kind: z.string().min(1),
    mac: SessionMarksMac,
  })
  .passthrough();
export type SessionMarksLinePlace = z.infer<typeof SessionMarksLinePlace>;

/** The head every line this build writes carries, and every known kind extends. `kind` is OPEN: SESSION_MARKS_KINDS. */
export const SessionMarksLine = z
  .object({
    v: z.number().int().min(1),
    /** its place in the file: 1, 2, 3… */
    seq: z.number().int().min(1),
    /** ISO. A mark's is the time of the move (when its run learned the session; the store's clock only when that
     * does not parse), a tomb's and the head's the store's clock at the write (S14.1 item 1; HR-V1, 2026-11-27: this
     * said "when it was written"). */
    at: z.string().min(1),
    kind: z.string().min(1).max(32),
    mac: SessionMarksMac,
  })
  .passthrough();
export type SessionMarksLine = z.infer<typeof SessionMarksLine>;

export const SESSION_MARKS_KINDS = ["head", "mark", "tomb"] as const;
export type SessionMarksKind = (typeof SESSION_MARKS_KINDS)[number];

/** The file's first line: the format it is written in. */
export const SessionMarksHead = SessionMarksLine.extend({
  kind: z.literal("head"),
  format: z.number().int().min(1),
});
export type SessionMarksHead = z.infer<typeof SessionMarksHead>;

/** A session ran here. `agent` is the catalog id (puppeteer's provider id), never rosetta's kind, and no product code
 * compares it to a literal. `session` is the agent's own id. `run` is the run it was learned from, `cwd` its working
 * folder. `set` is `"native"` for This Mac or an Agent Profile set's id; absent, it was unknown when the line was
 * written. `spark` is the spark this run is the own session of. `root` is reserved for a run whose agent keeps its
 * sessions outside the kind's own root and outside every profile's root: an absolute path. No writer sets it in this
 * landing, and the key exists so that a later writer needs no new format. */
export const SessionMarkLine = SessionMarksLine.extend({
  kind: z.literal("mark"),
  agent: AgentProviderId,
  session: IndexNativeSessionId,
  run: z.string().min(1).max(128).optional(),
  cwd: z.string().min(1).optional(),
  set: AgentProfileSetId.optional(),
  spark: SparkId.optional(),
  root: AbsoluteDataRoot.optional(),
  learned: SessionMarkLearned,
});
export type SessionMarkLine = z.infer<typeof SessionMarkLine>;

/** A bulk holding the session was cleared. `bulk` is the bulk's id (`ran:claude-code`), and `store` the name of the
 * store its clear deletes: a tomb whose `store` the enrollment record still lists is a clear that did not finish,
 * and fieldd finishes it. `set` is for display only. A tomb from a writer that named no `store` still reads. */
export const SessionTombLine = SessionMarksLine.extend({
  kind: z.literal("tomb"),
  agent: AgentProviderId,
  session: IndexNativeSessionId,
  set: AgentProfileSetId.optional(),
  bulk: z.string().min(1).max(256),
  store: z.string().min(1).max(64).optional(),
  learned: SessionMarkLearned.optional(),
});
export type SessionTombLine = z.infer<typeof SessionTombLine>;

export const SessionMarksKnownLine = z.discriminatedUnion("kind", [
  SessionMarksHead,
  SessionMarkLine,
  SessionTombLine,
]);
export type SessionMarksKnownLine = z.infer<typeof SessionMarksKnownLine>;

/** One line as a reader takes it, and what a store does with each answer:
 * - `known`: one of this build's kinds, whole. A mark or a tomb folds.
 * - `unknown`: a line that holds its place (its `kind`, `seq` and `mac` read: `SessionMarksLinePlace`) and that this
 *   build cannot read further: a kind it does not know, or a known kind whose body does not parse (a session id the
 *   index grammar refuses, a missing `at` and a `v` below 1 included). It is skipped: it makes no mark and no tomb,
 *   and its `mac` still chains, so every later line stands. Its `line` is the place, every other key passed through.
 * - `invalid`: the line's own `kind`, `seq` or `mac` does not read. It is a failed line, as one whose MAC does not
 *   verify is.
 * A store verifies a line's MAC over the raw line before it asks what the line is, and the file's first line must
 * still be its `head`. (HR-V1, mend of 2026-11-26: a known kind whose body did not parse answered `invalid`. Mend 2,
 * the same day: so did a line with no `at`, a `v` below 1, or a kind over 32 characters.) */
export type SessionMarksLineRead =
  | { readonly state: "known"; readonly line: SessionMarksKnownLine }
  | { readonly state: "unknown"; readonly line: SessionMarksLinePlace }
  | { readonly state: "invalid" };

export function readSessionMarksLine(raw: unknown): SessionMarksLineRead {
  const place = SessionMarksLinePlace.safeParse(raw);
  if (!place.success) return { state: "invalid" };
  if (!(SESSION_MARKS_KINDS as readonly string[]).includes(place.data.kind))
    return { state: "unknown", line: place.data };
  const known = SessionMarksKnownLine.safeParse(raw);
  return known.success
    ? { state: "known", line: known.data }
    : { state: "unknown", line: place.data };
}

/** A live mark as the fold answers it: the last line of its `(agent, session)` is a mark. */
export interface SessionMarkFacts {
  readonly agent: string;
  readonly session: string;
  readonly run?: string | undefined;
  readonly cwd?: string | undefined;
  readonly set?: string | undefined;
  readonly spark?: string | undefined;
  readonly at: string;
  readonly learned: string;
}

/** A standing tombstone as the fold answers it: the last line of its `(agent, session)` is a tomb. */
export interface SessionTombFacts {
  readonly agent: string;
  readonly session: string;
  readonly set?: string | undefined;
  readonly bulk: string;
  readonly store: string;
  readonly at: string;
}
