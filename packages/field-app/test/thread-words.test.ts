/**
 * HR-V5 (2026-11-27; S19.4, S20.4; DESIGN.md §9 "Chat's words") — the thread's words: every sentence the thread says
 * is in DESIGN.md first; a stretch's line is a count less VibeField's own MCP server's calls, hidden at 0 (HR-D28 (b));
 * a stretch's rows say a tool by its kind in VibeField's words, never a tool's own name (AR-L1); a failed turn alone
 * draws a line after it; and the fold's words, moved here, are the very functions the fold still says them with.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VIBEFIELD_MCP_SERVER } from "@vibefield/contracts";
import type { TimelineEntry, ToolAction } from "@vibefield/rosetta-protocol";
import { describe, expect, it } from "vitest";
import {
  actWords,
  chipWordsOf,
  dateWords,
  dayWords,
  FLOW_WORDS,
  receiptOf,
  THREAD_VIEW_WORDS,
  THREAD_WORDS,
  TOOL_WORDS,
  threadOutcomeWords,
  threadRequestWords,
  threadRowWords,
  toolKindOf,
  toolWords,
  usedToolsWords,
} from "../src/chat/thread-words";
import * as fold from "../src/chat/transcript-items";

const here = dirname(fileURLToPath(import.meta.url));
const DESIGN = readFileSync(join(here, "../../../DESIGN.md"), "utf8").replace(/\s+/gu, " ");

/** A recorded row of `body`, as rosetta's wire golden spells one. */
function row(body: TimelineEntry["body"], over: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    timeline_id: "t1",
    session_id: "s1",
    ordinal: 7,
    group: { derivation: "native", id: "turn-1", kind: "human_turn" },
    response: null,
    block_index: 0,
    native_id: "u1",
    parent_native_id: null,
    at: 3_600_000,
    model: null,
    effort: null,
    body,
    ...over,
  } as TimelineEntry;
}

function tool(action: ToolAction, namespace: string | null = null, name = "Bash"): TimelineEntry {
  return row({
    type: "tool_use",
    tool: {
      correlation: { derivation: "native_id", key: "toolu_1" },
      native: { id: "toolu_1", name, namespace, provider: namespace === null ? null : "notes" },
      status: { basis: "native_terminal_record", value: "succeeded" },
      action,
      failure: null,
      timing: null,
    },
  } as TimelineEntry["body"]);
}

const inline = (text: string) => ({ type: "inline" as const, text });

describe("the thread's words (HR-V5; DESIGN.md §9 \"Chat's words\")", () => {
  it("says every sentence DESIGN.md says first, word for word", () => {
    const said = [
      THREAD_WORDS.compaction("Vela"),
      THREAD_WORDS.catchingUp,
      THREAD_WORDS.unavailable("Vela"),
      THREAD_WORDS.restarting,
      THREAD_WORDS.tryAgain,
      THREAD_WORDS.cleared("Vela", "Nov 26"),
      THREAD_WORDS.notHeld("Vela"),
      THREAD_VIEW_WORDS.runReading,
      THREAD_VIEW_WORDS.runFailed("the read was refused"),
      THREAD_VIEW_WORDS.runEarlier,
      THREAD_VIEW_WORDS.omittedParts(3),
      THREAD_VIEW_WORDS.omittedParts(1),
      THREAD_VIEW_WORDS.mediaFailed,
      THREAD_VIEW_WORDS.mediaRetry,
      THREAD_VIEW_WORDS.mediaPlay,
      FLOW_WORDS.reading("Vela"),
      FLOW_WORDS.earlier(3),
      FLOW_WORDS.conversation("Nov 3"),
      FLOW_WORDS.thinking,
      FLOW_WORDS.tools(9),
      FLOW_WORDS.tools(1),
      FLOW_WORDS.failed("Vela"),
      FLOW_WORDS.dropped,
      ...Object.values(TOOL_WORDS),
    ];
    for (const sentence of said) expect(DESIGN, sentence).toContain(sentence);
  });

  it("a failed read of a stretch's rows says the whole line, never the read's own reason", () => {
    expect(THREAD_VIEW_WORDS.runFailed("HTTP 401 wrong-scope")).toBe("Couldn't read these steps.");
    expect(THREAD_VIEW_WORDS.runFailed("")).toBe("Couldn't read these steps.");
  });

  it("counts the parts not sent, one step and many", () => {
    expect(THREAD_VIEW_WORDS.omittedParts(1)).toBe("1 earlier step not shown");
    expect(THREAD_VIEW_WORDS.omittedParts(12)).toBe("12 earlier steps not shown");
  });

  it("says the cleared line by the date, as the conversation's opening line says one", () => {
    const at = Date.parse("2026-11-26T09:12:00.000Z");
    expect(THREAD_WORDS.cleared("Vela", dateWords(at, "en-US"))).toBe(
      "Vela's earlier conversations were cleared on Nov 26.",
    );
  });
});

describe("a stretch's line (S19.4, HR-D28 (b))", () => {
  it("is the stretch's tools less its calls to VibeField's own MCP server", () => {
    expect(VIBEFIELD_MCP_SERVER).toBe("vibefield");
    expect(
      usedToolsWords({
        tools: 9,
        mcp: [
          { server: "notes", calls: 2 },
          { server: VIBEFIELD_MCP_SERVER, calls: 2 },
        ],
      }),
    ).toBe("Used 7 tools");
  });

  it("leaves another server's calls in the count", () => {
    expect(usedToolsWords({ tools: 3, mcp: [{ server: "notes", calls: 3 }] })).toBe("Used 3 tools");
  });

  it("says one tool, and hides at 0, VibeField's own calls being all of them", () => {
    expect(usedToolsWords({ tools: 1, mcp: [] })).toBe("Used 1 tool");
    expect(usedToolsWords({ tools: 0, mcp: [] })).toBeNull();
    expect(
      usedToolsWords({ tools: 2, mcp: [{ server: VIBEFIELD_MCP_SERVER, calls: 2 }] }),
    ).toBeNull();
  });

  it("reads a stretch with no MCP list as no calls of VibeField's", () => {
    expect(usedToolsWords({ tools: 4 })).toBe("Used 4 tools");
  });

  it("says nothing by kind", () => {
    const words = usedToolsWords({ tools: 5, mcp: [] });
    for (const kind of Object.values(TOOL_WORDS)) expect(words).not.toContain(kind);
  });
});

describe("a stretch's rows, opened (DESIGN.md §8 \"Chat's thread\", its tools' rows)", () => {
  it("says a command by its kind, then its first line", () => {
    expect(
      threadRowWords(
        tool({
          type: "shell",
          command: inline("pnpm test\n--watch"),
          cwd: null,
          timeout_ms: null,
          background: false,
          outcome: null,
        } as ToolAction),
      ),
    ).toEqual({ words: "Ran a command", detail: "pnpm test" });
  });

  it("says each kind in VibeField's words, then what it touched", () => {
    const file = (path: string) => ({ type: "file" as const, path, resolved: true });
    const cases: [ToolAction, string, string | undefined][] = [
      [
        {
          type: "file_read",
          targets: [{ resource: file("src/a.ts"), range: null, media_kind: null }],
          outcome: null,
        },
        "Read a file",
        "src/a.ts",
      ],
      [
        {
          type: "file_change",
          changes: [
            {
              operation: null,
              path: file("src/b.ts"),
              destination: null,
              diff: null,
              lines_added: 1,
              lines_removed: 0,
            },
          ],
        },
        "Edited a file",
        "src/b.ts",
      ],
      [
        {
          type: "web_search",
          query: "happy-dom selection range",
          allowed_domains: [],
          blocked_domains: [],
          outcome: null,
        },
        "Searched the web",
        "happy-dom selection range",
      ],
      [
        {
          type: "web_fetch",
          url: { type: "url", url: "https://example.com/a" },
          purpose: null,
          outcome: null,
        },
        "Used the browser",
        "https://example.com/a",
      ],
      [
        {
          type: "file_search",
          query: "TODO",
          mode: "content",
          roots: [],
          filters: [],
          outcome: null,
        } as unknown as ToolAction,
        "Read a file",
        "TODO",
      ],
    ];
    for (const [action, words, detail] of cases)
      expect(threadRowWords(tool(action))).toEqual(
        detail === undefined ? { words } : { words, detail },
      );
  });

  it("never says an MCP tool's own name or its input (AR-L1)", () => {
    const said = threadRowWords(
      tool(
        {
          type: "shell",
          command: inline("secret --flag"),
          cwd: null,
          timeout_ms: null,
          background: false,
          outcome: null,
        } as ToolAction,
        "mcp",
        "mcp__notes__write",
      ),
    );
    expect(said).toEqual({ words: "Used a tool" });
  });

  it("says a kind this build does not know as a tool, with nothing after it", () => {
    expect(threadRowWords(tool({ type: "telepathy" } as unknown as ToolAction))).toEqual({
      words: "Used a tool",
    });
    expect(toolKindOf({ type: "delegate" }, null)).toBe("other");
  });

  it("draws no line for a thought, a notice or the agent's words", () => {
    expect(
      threadRowWords(row({ type: "thinking", text: inline("hm") } as TimelineEntry["body"])),
    ).toBeNull();
    expect(
      threadRowWords(
        row({
          type: "agent",
          text: inline("done"),
          attachments: [],
          citations: [],
        } as TimelineEntry["body"]),
      ),
    ).toBeNull();
  });
});

describe("a turn's other parts (DESIGN.md §8 \"Chat's thread\")", () => {
  it("a failed turn alone draws its line; every other end, and a state this build does not know, none", () => {
    expect(threadOutcomeWords({ state: "failed" }, "Vela")).toBe(
      "Vela couldn't finish — what happened is in Vela's terminal",
    );
    for (const state of ["finished", "stopped", "cut_off", "open", "unknown", "teleported"])
      expect(threadOutcomeWords({ state }, "Vela")).toBeNull();
  });

  it("a request inside a turn draws no line: the needs-you card holds an ask", () => {
    expect(
      threadRequestWords(
        row({ type: "user", text: inline("?"), attachments: [] } as TimelineEntry["body"]),
      ),
    ).toBeNull();
  });
});

describe("the fold's words, moved (HR-V5): the fold says them through the same functions until HR-V6", () => {
  it("re-exports each one from transcript-items", () => {
    expect(fold.FLOW_WORDS).toBe(FLOW_WORDS);
    expect(fold.TOOL_WORDS).toBe(TOOL_WORDS);
    expect(fold.toolWords).toBe(toolWords);
    expect(fold.actWords).toBe(actWords);
    expect(fold.receiptOf).toBe(receiptOf);
    expect(fold.chipWordsOf).toBe(chipWordsOf);
    expect(fold.dayWords).toBe(dayWords);
  });
});
