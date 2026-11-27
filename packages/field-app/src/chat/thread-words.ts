import { type ComposeSayChip, composeSayStateOf, VIBEFIELD_MCP_SERVER } from "@vibefield/contracts";
import type { TimelineEntry, ToolAction } from "@vibefield/rosetta-protocol";
import type { ConversationViewWords } from "@vibefield/rosetta-room/conversation";
import type { SparkEntry } from "./spark-status";

// THE THREAD'S WORDS (TH-1; HR-V5, 2026-11-27; DESIGN.md §9 "Chat's words", §8 "Chat's thread"). Pure: every sentence
// Chat's thread says, in one place, for the Mac's fold (`transcript-items.ts`, which re-exports the fold's own until
// HR-V6 retires it) and the thread read from History's service (`thread-facts.ts`, the view's slots). Each sentence is
// in DESIGN.md first (`test/thread-words.test.ts` holds that). The phone is held to them through the thread's words
// golden (`test/chat-thread-goldens.test.ts`, S20.4).

/** A receipt under your bubble, in the phone's words (§9 "Chat on the phone"). */
export interface Receipt {
  readonly words: string;
  readonly tone?: "attention";
}

// ── the fold's words (TH-1), kept: the thread read from History's service says the same where it says the thing ──

export const FLOW_WORDS = {
  reading: (name: string) => `Reading ${name}'s conversation…`,
  unreadable: (name: string, reason: string) => `Couldn't read ${name}'s conversation: ${reason}`,
  earlier: (count: number) => `Earlier conversations (${count})`,
  conversation: (date: string) => `A new conversation · ${date}`,
  thinking: "Thinking…",
  tools: (count: number) => `Used ${count} ${count === 1 ? "tool" : "tools"}`,
  before: (name: string) => `Earlier messages are in ${name}'s terminal`,
  gap: (name: string) =>
    `Part of this conversation happened while VibeField restarted — it's in ${name}'s terminal`,
  failed: (name: string) => `${name} couldn't finish — what happened is in ${name}'s terminal`,
  dropped: "Part of this conversation couldn't be checked, so it isn't shown",
} as const;

/** Each of the agent runtime's seven tool kinds in VibeField's words, never a tool's own name (AR-L1). */
export const TOOL_WORDS: Readonly<Record<string, string>> = Object.freeze({
  command: "Ran a command",
  "web-search": "Searched the web",
  "file-read": "Read a file",
  "file-edit": "Edited a file",
  browser: "Used the browser",
  mcp: "Used a tool",
  other: "Used a tool",
});

/** A tool's kind in VibeField's words; a kind this build does not know is a tool. */
export function toolWords(kind: string): string {
  return TOOL_WORDS[kind] ?? "Used a tool";
}

/** VibeField's own act, in its words (TH-Q12 (a), CO-Q1 (b)); one this build does not know, in its own. */
export function actWords(what: string, text: string, name: string): string {
  switch (what) {
    case "wake":
      return `VibeField told ${name}: ${text}`;
    case "answer":
      return `You answered ${name}: ${text}`;
    case "notify":
      return `${name} told you: ${text}`;
    default:
      return text;
  }
}

/** Your bubble's receipt (TH-Q4 (a); PC-L1, the phone's words with Chat's straight apostrophes): the state fieldd
 * last said, read with the spark as Chat reads it now — busy, or waiting on you. "Delivered" is said under your last
 * bubble alone. A state this build does not know, or none yet, says nothing. */
export function receiptOf(
  state: string | undefined,
  entry: SparkEntry,
  last: boolean,
): Receipt | null {
  const name = entry.spark.name;
  switch (state === undefined ? undefined : composeSayStateOf({ state })) {
    case "waking":
      return { words: `Waking ${name}…` };
    case "queued":
    case "waiting":
      if (entry.blocked || entry.items.length > 0)
        return { words: `Queued · it lands after you answer ${name}` };
      if (entry.run?.alive === true && entry.run.status === "working")
        return { words: `Queued · ${name} is busy; it lands when it's done` };
      return { words: "Queued" };
    case "delivered":
      return last ? { words: "Delivered" } : null;
    case "dropped":
      return { words: `Not delivered: ${name}'s session ended` };
    case "uncertain":
      return { words: `${name} may not have it: look in its pane`, tone: "attention" };
    default:
      return null;
  }
}

/** A chip's words in your bubble: its span of your words, and for a session the words before the run id it carries
 * for the spark's tools, which is never drawn ("Claude Code in vibe-field"). */
export function chipWordsOf(text: string, chip: ComposeSayChip): string {
  const words = text.slice(chip.start, chip.start + chip.length);
  return chip.kind === "session" ? words.replace(/\s*\(session [^)]*\)$/u, "") : words;
}

/** A day line's words: "Today", "Yesterday", else the weekday and the date ("Mon, Nov 2"), by the window's clock. */
export function dayWords(at: number, now: number, locale?: string): string {
  const day = new Date(at);
  const today = new Date(now);
  if (day.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
}

/** A conversation's date, as its opening line and the cleared line say it ("Nov 3"). */
export function dateWords(at: number, locale?: string): string {
  return new Date(at).toLocaleDateString(locale, { month: "short", day: "numeric" });
}

// ── the thread read from History's service (HR-V5; HR-D5, HR-D7, HR-D28 (b), HR-D30) ──

/** The thread's own lines that the fold never said (§9 "Chat's words", the thread read from History's service). */
export const THREAD_WORDS = {
  /** where the agent summarized its own conversation to keep going (HR-D7) */
  compaction: (name: string) => `${name} summarized the conversation so far`,
  /** the service restarts or catches up and the thread keeps what it holds (HR-D5) */
  catchingUp: "Catching up…",
  /** nothing held and the service restarting, or too old to read a conversation by its turns (HR-D5) */
  unavailable: (name: string) => `${name}'s conversation isn't available right now.`,
  restarting: "VibeField is restarting it.",
  tryAgain: "Try again",
  /** at the thread's top after spark history was cleared, until the next conversation's first reply (HR-D30) */
  cleared: (name: string, date: string) =>
    `${name}'s earlier conversations were cleared on ${date}.`,
  /** at the top of a spark that has worked whose conversation History's service does not hold */
  notHeld: (name: string) => `${name}'s earlier conversation isn't in History.`,
} as const;

/** The shared view's seven drawn strings in VibeField's words (HR-V5, 2026-11-27, the lead's words for the view's
 * `words` slot): a stretch's rows while they are read, when they can't be (the whole line: why is not said), the row
 * that reads older ones, a turn whose oldest parts were not sent, a picture that can't be had and its retry, and a
 * video's play button. The compiler holds them to the view's `ConversationViewWords`: a slot is the whole line. */
export const THREAD_VIEW_WORDS: ConversationViewWords = Object.freeze({
  runReading: "Reading…",
  runFailed: (_reason: string): string => "Couldn't read these steps.",
  runEarlier: "Earlier steps",
  omittedParts: (count: number): string =>
    `${count} earlier ${count === 1 ? "step" : "steps"} not shown`,
  mediaFailed: "Couldn't load this picture.",
  mediaRetry: "Try again",
  mediaPlay: "Play video",
});

/** One server's calls in a stretch's digest (rosetta's `McpCalls`). */
export interface McpCallsLike {
  readonly server: string;
  readonly calls: number;
}

/** A stretch's line (S19.4, HR-D28 (b)): its tools less its calls to VibeField's own MCP server, said "Used 9 tools",
 * null (the line hidden) at 0. Nothing by kind. */
export function usedToolsWords(run: {
  readonly tools: number;
  readonly mcp?: readonly McpCallsLike[] | undefined;
}): string | null {
  const ours = run.mcp?.find((each) => each.server === VIBEFIELD_MCP_SERVER)?.calls ?? 0;
  const count = run.tools - ours;
  return count > 0 ? FLOW_WORDS.tools(count) : null;
}

/** The line after a turn: a failed turn alone says it couldn't finish (DESIGN.md §8 "Chat's thread", a turn's other parts);
 * finished, stopped, cut off, open, unknown and a state this build does not know say nothing. */
export function threadOutcomeWords(
  outcome: { readonly state: string },
  name: string,
): string | null {
  return outcome.state === "failed" ? FLOW_WORDS.failed(name) : null;
}

/** A request inside a turn (a question, an ask for a permission) draws no line in the thread: the needs-you card
 * holds an ask (DESIGN.md §8 "Chat's thread", a turn's other parts). */
export function threadRequestWords(_row: TimelineEntry): string | null {
  return null;
}

/** The agent runtime's seven kinds, read from a recorded tool's canonical action (rosetta's `ToolAction`), as the
 * agent runtime's adapters read a tool's own name: a command, the web searched, a page fetched or browsed, a file read
 * or looked for, a file edited, an MCP tool, any other. */
export function toolKindOf(action: { readonly type: string }, namespace: string | null): string {
  if (namespace === "mcp") return "mcp";
  switch (action.type) {
    case "shell":
    case "code_execute":
    case "process":
      return "command";
    case "web_search":
      return "web-search";
    case "web_fetch":
    case "web_navigate":
      return "browser";
    case "file_read":
    case "file_list":
    case "file_search":
    case "code_lookup":
      return "file-read";
    case "file_change":
      return "file-edit";
    default:
      return "other";
  }
}

/** A text's first line, trimmed: an inline text's, or a stored member's preview. */
function firstLineOf(
  text: { readonly type: string; readonly text?: string; readonly preview?: string } | null,
): string {
  if (text === null) return "";
  const whole = text.type === "inline" ? (text.text ?? "") : (text.preview ?? "");
  return (whole.split(/\r?\n/u, 1)[0] ?? "").trim();
}

/** What a resource names: a path, an address, nothing else. */
function resourceWords(
  resource: { readonly type: string; readonly path?: string; readonly url?: string } | null,
): string {
  if (resource === null) return "";
  if (resource.type === "file" || resource.type === "directory") return resource.path ?? "";
  if (resource.type === "url") return resource.url ?? "";
  return "";
}

/** What a tool touched, in mono after its words: a command's first line, a search's words, an address, a path. An
 * MCP tool and any other say nothing (a tool's own name and its input are the agent's, AR-L1). */
function touchedOf(action: ToolAction): string {
  switch (action.type) {
    case "shell":
      return firstLineOf(action.command);
    case "code_execute":
      return firstLineOf(action.code);
    case "web_search":
      return action.query?.trim() ?? "";
    case "web_fetch":
      return resourceWords(action.url);
    case "web_navigate":
      return resourceWords(action.url);
    case "file_read":
      return resourceWords(action.targets[0]?.resource ?? null);
    case "file_list":
      return resourceWords(action.directory);
    case "file_search":
    case "code_lookup":
      return action.query.trim();
    case "file_change":
      return resourceWords(action.changes[0]?.path ?? null);
    default:
      return "";
  }
}

/** A row of a stretch, opened (DESIGN.md §8 "Chat's thread", its tools' rows; §9 "Chat's words", its quiet lines):
 * a tool by its kind in VibeField's words, then what it touched. A thought, a notice and any other row draw no line. */
export function threadRowWords(row: TimelineEntry): { words: string; detail?: string } | null {
  if (row.body.type !== "tool_use") return null;
  const { action, native } = row.body.tool;
  const kind = toolKindOf(action, native.namespace);
  const words = toolWords(kind);
  const detail = kind === "mcp" || kind === "other" ? "" : touchedOf(action);
  return detail === "" ? { words } : { words, detail };
}
