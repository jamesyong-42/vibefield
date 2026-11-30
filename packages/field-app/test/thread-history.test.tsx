/**
 * HR-V5 (2026-11-30; DESIGN.md §8 "The thread's states", Not available) — History's service as Chat's thread says it
 * (`chat/thread-history.tsx`): the window's History status folded to the thread's answer where the thread is mounted,
 * so a status frame that changes nothing the thread says redraws nothing under it (the smoke mends' review, finding 2:
 * read at the window's root, every frame redrew the chrome and the whole of Chat).
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IndexStatus } from "@vibefield/contracts/agent-index";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { type ThreadHistory, ThreadHistoryFeed, threadHistoryOf } from "../src/chat/thread-history";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = dirname(fileURLToPath(import.meta.url));
const VALID = IndexStatus.parse(
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures/index-status.valid.json"), "utf8")),
);

/** The status as pushed, its daemon in `phase`, its runtimes' live rows moved by `tick` (a frame of an import). */
function statusIn(phase: string, tick = 0): IndexStatus {
  return {
    ...VALID,
    rosettad: { ...VALID.rosettad, phase, pid: null },
    runtimes: VALID.runtimes.map((runtime) =>
      runtime.live === undefined
        ? runtime
        : { ...runtime, live: { ...runtime.live, liveRows: runtime.live.liveRows + tick } },
    ),
  };
}

/** A daemon whose `index.status.subscribe` the test pushes frames on. */
function pushing(first: IndexStatus): { client: FielddClient; push(next: IndexStatus): void } {
  let hear: ((payload: unknown) => void) | null = null;
  const client = {
    status: "ready",
    onStatusChange: () => () => undefined,
    request: async () => ({}),
    subscribe: async (method: string, _params: unknown, onEvent: (payload: unknown) => void) => {
      if (method !== "index.status.subscribe") throw new Error(`${method} is not scripted`);
      hear = onEvent;
      return { subId: "sub-1", snapshot: first, unsubscribe: () => undefined };
    },
  } as unknown as FielddClient;
  return {
    client,
    push(next) {
      act(() => hear?.(next));
    },
  };
}

let host: HTMLElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});

async function mount(node: ReactElement): Promise<void> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  for (let round = 0; round < 4; round += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

describe("History's service as Chat's thread says it (threadHistoryOf)", () => {
  it("folds every phase of the supervisor's to the thread's answer, and says nothing it has not heard", () => {
    const said = (phase: string) => threadHistoryOf(statusIn(phase));
    expect(said("ready")).toBeNull();
    for (const phase of ["unconfigured", "failed", "stopped"])
      expect(said(phase), phase).toBe("resting");
    for (const phase of ["starting", "restarting", "rebuilding"])
      expect(said(phase), phase).toBe("coming");
    // a phase this build has not heard of reads as coming (a tolerant reader's choice, kept by the lead 2026-11-30)
    expect(said("warming")).toBe("coming");
    expect(threadHistoryOf(undefined)).toBeNull();
    expect(threadHistoryOf(null)).toBeNull();
  });
});

describe("the window's History status, read where the thread is mounted (ThreadHistoryFeed)", () => {
  it("draws its thread again only when the thread's answer changes, never on a frame of an import", async () => {
    const feed = pushing(statusIn("ready"));
    const drawn: ThreadHistory[] = [];
    function Thread({ history }: { history: ThreadHistory }): ReactElement {
      drawn.push(history);
      return <p data-history={history ?? "none"} />;
    }
    const thread = (history: ThreadHistory) => <Thread history={history} />;
    await mount(
      <FielddProvider client={feed.client}>
        <ThreadHistoryFeed>{thread}</ThreadHistoryFeed>
      </FielddProvider>,
    );
    // nothing heard, then the first frame: serving
    expect(drawn).toEqual([null]);
    // frames of an import: the projects move, the service serves; the thread is not drawn again
    for (let tick = 1; tick <= 5; tick += 1) feed.push(statusIn("ready", tick));
    expect(drawn).toEqual([null]);
    // the service goes down: drawn once with the new answer
    feed.push(statusIn("restarting"));
    expect(drawn).toEqual([null, "coming"]);
    // a frame of another phase with the same answer, and frames while it stands: not drawn again
    feed.push(statusIn("starting", 1));
    feed.push(statusIn("starting", 2));
    expect(drawn).toEqual([null, "coming"]);
    feed.push(statusIn("failed"));
    feed.push(statusIn("ready", 9));
    expect(drawn).toEqual([null, "coming", "resting", null]);
    expect(host?.querySelector("[data-history]")?.getAttribute("data-history")).toBe("none");
  });

  it("is read by Chat's thread alone: the window's root holds no History status of its own", () => {
    const source = (file: string) => readFileSync(join(here, "../src", file), "utf8");
    // ChromeLayer hands Chat the reader; it reads no status itself, so a status frame never redraws the chrome
    const chrome = source("field/ChromeLayer.tsx");
    expect(chrome).not.toContain("useIndexStatus");
    expect(chrome).toContain("historyFeed={ThreadHistoryFeed}");
    // and Chat reads none either: the reader is the thread's mount's
    expect(source("chat/ChatView.tsx")).not.toContain("useIndexStatus");
  });
});
