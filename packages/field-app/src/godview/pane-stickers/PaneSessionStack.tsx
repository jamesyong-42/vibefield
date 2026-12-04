import { IndexSessionsResult } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { MadeAppsClient } from "../../frame/apps/made-apps";
import { SessionStack } from "../../frame/apps/SessionStack";
import { stackSessionIds } from "../../frame/apps/session-stack";
import type { ChromeFacts } from "../monitor/chrome-facts";
import { useDeckAgentFacts, useMonitorFeed } from "../monitor/GodviewAgentsProvider";

// A SESSION'S STACK IN ITS PANE (track AP, A6, 2026-12-03; DESIGN.md §8 "What a session made, in the pane's other
// corner"; AP-D7 (a)): what the pane's session made, as a pile of stickers on its bottom-LEFT corner, the tool
// stickers' mirror (`PaneToolStickers.tsx` holds the right). The pane's session is the floor's; what it made is filed by
// rosetta's session, so the pane reads its way there: its run (the deck's facts), the run's native session (the
// board's `local`, this desktop's runs alone), and rosetta's session for it and its root (`index.sessions`). A pane
// whose session has made nothing, or whose way there is not known yet, wears none.

const NO_SUBSCRIPTION = (): (() => void) => () => undefined;

/** The native session id of a pane's run, read off the model board's chrome facts as they move. */
function useNativeSessionId(
  chrome: ChromeFacts | null,
  run: string | undefined,
): string | undefined {
  const runs = useSyncExternalStore(
    chrome === null ? NO_SUBSCRIPTION : chrome.subscribe,
    () => chrome?.runs() ?? null,
    () => chrome?.runs() ?? null,
  );
  if (run === undefined || runs === null) return undefined;
  return runs.find((row) => row.runtimeRunId === run)?.local?.nativeSessionId;
}

/** rosetta's session for a native one, and its root: `index.sessions {nativeSessionIds}`. Empty until it answers,
 * and for a session rosetta has not read yet (asked again when the native id changes). */
function useRosettaSessionIds(client: MadeAppsClient | null, native: string | undefined): string[] {
  const [held, setHeld] = useState<{ native: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (client === null || native === undefined) return;
    let live = true;
    void client
      .request("index.sessions", { nativeSessionIds: [native] })
      .then((raw) => {
        const parsed = IndexSessionsResult.safeParse(raw);
        if (!live || !parsed.success) return;
        const rows = parsed.data.rows.filter((row) => row.nativeSessionId === native);
        setHeld({
          native,
          ids: stackSessionIds(rows.flatMap((row) => [row.sessionId, row.rootSessionId])),
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, native]);
  return held !== null && held.native === native ? held.ids : [];
}

export function PaneSessionStack({
  pane,
  sessionId,
}: {
  pane: HTMLElement;
  sessionId: string;
}): ReactElement | null {
  const { runs } = useDeckAgentFacts();
  const feed = useMonitorFeed();
  const native = useNativeSessionId(feed?.chrome ?? null, runs.get(sessionId));
  const fieldd: MadeAppsClient = useFielddClient();
  const ids = useRosettaSessionIds(fieldd, native);
  if (ids.length === 0) return null;
  return createPortal(<SessionStack client={fieldd} sessionIds={ids} />, pane);
}
