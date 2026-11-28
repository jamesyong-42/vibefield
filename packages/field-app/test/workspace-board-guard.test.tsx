// WO mend A6, 2026-11-28 (F6) — EVERY BOARD THE WINDOW HOLDS HAS ITS GUARD FROM ITS LOAD, AND THE GUARD ENDS WITH IT. The
// guard over the host's cells (homes/home-guard.ts) was made at an opened board's load and at no created one (a new
// board, the two quarantined blanks), and it outlived its board until the next host write or import noticed. Now each of
// the window's boards, opened or created, gets its guard as it loads, and the window ends the guard before it closes the
// board.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type { DocManager, DocManagerState } from "../src/doc-manager";
import { guardsWatching } from "../src/field/desk/homes/home-guard";
import { useWorkspaceSession, type WorkspaceSession } from "../src/field/use-workspace-session";
import { RendererWindowController } from "../src/plugin-host/renderer-controller";
import type { PreparedRendererPlugins } from "../src/plugin-host/staged-loader";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("the board's guard, from its load to its close (WO mend A6, F6)", () => {
  it("a new board has its guard as it loads, and the guard ends when the window closes it", async () => {
    const state: DocManagerState = {
      phase: "loading",
      loading: { progress: 0, stage: "opening doc" },
      doc: null,
      docs: [],
      thumbnailUrls: {},
      pending: {
        generation: 1,
        docId: "doc-board-guard",
        name: "Guard test",
        lane: null,
        initialBytes: null,
        initialUpdates: [],
        seed: false,
      },
    };
    const manager = {
      subscribe: () => () => undefined,
      getState: () => state,
      contentApplied: () => undefined,
      canvasPresented: () => undefined,
      registerReopen: () => () => undefined,
      heldLiveElsewhere: async () => false,
      remount: async () => false,
    } as unknown as DocManager;
    const runtime = new RendererWindowController("field");
    const plugins: PreparedRendererPlugins = { generation: 1, staged: [], bundled: [], runtime };
    let session: WorkspaceSession | undefined;
    function Harness() {
      session = useWorkspaceSession(manager, plugins);
      return null;
    }
    const before = guardsWatching();
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Harness />));
    expect(session?.ce.docs.current()).toBeDefined();
    expect(guardsWatching()).toBe(before + 1);
    await act(async () => root.unmount());
    expect(guardsWatching()).toBe(before);
    await runtime.close();
  });

  it("every board the window opens or makes gets its guard, and every close ends it first", () => {
    const source = readFileSync(
      join(import.meta.dirname, "..", "src", "field", "use-workspace-session.ts"),
      "utf8",
    );
    const lines = source.split("\n");
    const at = (pattern: RegExp) => lines.flatMap((line, i) => (pattern.test(line) ? [i] : []));
    // each create is guarded on its own line or the next
    for (const i of at(/ce\.docs\.create\(\)/))
      expect(
        /guardCells\(ce, ce\.docs\.create\(\)\)/.test(lines[i] ?? "") ||
          /guardCells\(ce, session\)/.test(lines.slice(i, i + 3).join("\n")),
        `line ${i + 1}: ${lines[i]}`,
      ).toBe(true);
    // the opened board's guard before its journal
    expect(source).toMatch(
      /guardCells\(ce, res\.session\);\s*\n\s*for \(const update of pending\.initialUpdates\) importPeer/,
    );
    // each close ends the guard first
    for (const i of at(/ce\.docs\.close\(\)/))
      expect(lines[i - 1] ?? "", `line ${i + 1}`).toMatch(/endGuard\(ce\.docs\.current\(\)\);/);
    expect(at(/ce\.docs\.create\(\)/)).toHaveLength(3);
    expect(at(/ce\.docs\.close\(\)/)).toHaveLength(4);
  });
});
