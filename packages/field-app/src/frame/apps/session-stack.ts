import {
  ArtifactView,
  INDEX_APPS_SESSION_IDS_MAX,
  type IndexApp,
  type IndexAppsResult,
  IndexAppsResult as IndexAppsResultSchema,
  type IndexAppsSource,
} from "@vibefield/contracts";
import { holdFeed } from "@vibefield/fieldd-client";
import { useEffect, useMemo, useState } from "react";
import { getRendererLogger } from "../../logging";
import {
  type MadeAppsClient,
  madeAppAt,
  madeAppImageUrl,
  madeAppInitial,
  madeAppLinkOf,
} from "./made-apps";
import {
  type ShelfApp,
  type ShelfPublishedPage,
  shelfAppOf,
  shelfKindOf,
  shelfPictureOf,
  shelfPublishedPageOf,
} from "./shelf";

// A SESSION'S STACK (track AP, A6, 2026-12-03; DESIGN.md §8 "What a session made, in the pane's other corner", §9 "A
// session's stack"; AP-D7 (a)): what a session made — its pages, the fold's rows whose session or root is its own
// (`index.apps.list`'s `sessionIds`), and the apps a later door hands in — as a pile of stickers. The reading alone:
// which things, in what order, which stand at rest and what the words say. `SessionStack.tsx` draws it.
// *PB-1 (2026-12-04):* the later door is here: a published app's row names the session that last published it
// (`published.sessionId`, `rootSessionId`), and the pile holds the `artifact.*` rows that name its own by the same rule
// as its pages (`stackPublishedViews`, `useSessionStackPublished`).
// *AP-7c (2026-12-04; the person's ruling 1b):* a published row is an app or a page by its DECLARED kind
// (`shelfKindOf`, the shelf's one rule), so a page its session published stands on the pile as a page, never as an app.

/** One thing on the pile: a page (a row of the fold, or since AP-7c a page its publish declared) or an app. */
export interface StackThing {
  /** unique on the pile: the page's app key, or the app's shelf key */
  readonly key: string;
  readonly kind: "page" | "app";
  readonly title: string;
  /** the letter its sticker wears with no picture */
  readonly initial: string;
  /** its picture: a page's preview, an app's dealt picture; absent, its initial on the paper */
  readonly picture?: string;
  /** a press opens it: a page this window can open, or one with a link to open */
  readonly opens: boolean;
  /** when it was made or last changed, epoch ms: the pile's order, newest nearest the corner */
  readonly at: number;
}

/** The pile's numbers (DESIGN.md §8): three stand at rest, else the first two and a count; how many one ask reads. */
export const STACK = {
  REST: 3,
  HEAD: 2,
  LIMIT: 48,
} as const;

/** The turns a hand gives the stickers, by place (the page's: −5°, 4°, −3°, 6°). */
export const STACK_TILTS = [-5, 4, -3, 6] as const;

/** A sticker's turn at its place on the pile. */
export function stackTilt(index: number): number {
  return STACK_TILTS[index % STACK_TILTS.length] ?? 0;
}

/** The words of DESIGN.md §9 "A session's stack". */
export const STACK_WORDS = {
  madeHere: "made here",
  title: "Made in this session",
  show: "Show them",
  fold: "Fold them",
  openIt: "Open it",
  page: "Page",
  app: "App",
} as const;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What a pile holds, pages first: "3 pages · 1 app", either alone. */
export function stackCount(things: readonly StackThing[]): string {
  const pages = things.filter((thing) => thing.kind === "page").length;
  const apps = things.length - pages;
  return [pages > 0 ? plural(pages, "page") : "", apps > 0 ? plural(apps, "app") : ""]
    .filter((words) => words !== "")
    .join(" · ");
}

/** The pile's capsule: "3 pages · 1 app · made here". */
export function stackChip(things: readonly StackThing[]): string {
  return `${stackCount(things)} · ${STACK_WORDS.madeHere}`;
}

/** The folded pile's name: "Made in this session: 3 pages · 1 app". */
export function stackPileName(things: readonly StackThing[]): string {
  return `${STACK_WORDS.title}: ${stackCount(things)}`;
}

/** A sticker's name: "‹title›, a page", "‹title›, an app", or a page that cannot open here. */
export function stackThingName(thing: StackThing): string {
  if (thing.kind === "app") return `${thing.title}, an app`;
  return thing.opens ? `${thing.title}, a page` : `${thing.title}, a page that can't open here`;
}

/** A sticker's capsule as it is pointed at: "‹title› · page ↗". */
export function stackThingChip(thing: StackThing): string {
  return `${thing.title} · ${thing.kind}`;
}

/** What stands at rest: three or fewer, else the first two and how many more (the tool stickers' rule). */
export function stackShown(things: readonly StackThing[]): {
  shown: readonly StackThing[];
  more: number;
} {
  if (things.length <= STACK.REST) return { shown: things, more: 0 };
  return { shown: things.slice(0, STACK.HEAD), more: things.length - STACK.HEAD };
}

/** A page of the fold as its sticker reads it: its preview from its own desktop's base, and whether a press opens
 * it (`openable`, else its link). */
export function stackPageOf(page: IndexApp, sources: readonly IndexAppsSource[]): StackThing {
  const picture = madeAppImageUrl(page, sources);
  return {
    key: page.appKey,
    kind: "page",
    title: page.title,
    initial: madeAppInitial(page),
    ...(picture !== undefined ? { picture } : {}),
    opens: page.openable || madeAppLinkOf(page) !== undefined,
    at: madeAppAt(page),
  };
}

/** AP-7c (2026-12-04) — a page its publish declared, as its sticker reads it: a page's sticker, its picture its serve's
 * still (a URL page has none: its initial on the paper), pressable while its row says it opens. */
export function stackPublishedPageOf(page: ShelfPublishedPage): StackThing {
  return {
    key: page.key,
    kind: "page",
    title: page.title,
    initial: madeAppInitial({ title: page.title, filename: "" }),
    ...(page.picture !== undefined ? { picture: page.picture } : {}),
    opens: page.view.openable,
    at: page.at,
  };
}

/** An app the shelf's port hands in, as its sticker reads it. */
export function stackAppOf(app: ShelfApp): StackThing {
  return {
    key: `app:${app.key}`,
    kind: "app",
    title: app.title,
    initial: madeAppInitial({ title: app.title, filename: "" }),
    ...(app.picture !== undefined ? { picture: app.picture } : {}),
    opens: true,
    at: app.at,
  };
}

/** What a session published, split by its declared kind (`shelfKindOf`): its apps and its pages. */
export interface SessionStackPublished {
  readonly apps: readonly ShelfApp[];
  readonly pages: readonly ShelfPublishedPage[];
}

/** Nothing published. */
export const NO_STACK_PUBLISHED: SessionStackPublished = { apps: [], pages: [] };

/** The pile, newest first: the session's pages and apps together — History's pages, then (AP-7c) the pages and the
 * apps it published. */
export function stackThings(
  read: Pick<IndexAppsResult, "rows" | "sources"> | null,
  published: SessionStackPublished = NO_STACK_PUBLISHED,
): StackThing[] {
  const pages = read === null ? [] : read.rows.map((row) => stackPageOf(row, read.sources));
  return [
    ...pages,
    ...published.pages.map(stackPublishedPageOf),
    ...published.apps.map(stackAppOf),
  ].sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
}

/** The sessions a stack asks by: the session and its root, each once, at most what the door takes. */
export function stackSessionIds(ids: readonly (string | undefined | null)[]): string[] {
  const kept: string[] = [];
  for (const id of ids)
    if (typeof id === "string" && id !== "" && !kept.includes(id)) kept.push(id);
  return kept.slice(0, INDEX_APPS_SESSION_IDS_MAX);
}

/** PB-1 (2026-12-04; AP-D7 (a)) — the published rows a session's pile holds: the `artifact.*` rows whose published
 * facts name one of its sessions, as the session that published them or its root (a delegated session's app stands at
 * its root's foot, as the fold's rows do). The ids are the answering door's (a replicated row carries them, never a
 * project). A Live app, an app published before the field, or one whose session History could not name when it was
 * published, names none and stands in no pile. AP-7c (2026-12-04): apps and pages alike; the pile splits them by their
 * declared kind. */
export function stackPublishedViews(
  views: readonly ArtifactView[],
  sessionIds: readonly string[],
): ArtifactView[] {
  return views.filter((view) => {
    const published = view.published;
    if (published === undefined) return false;
    return (
      (published.sessionId !== undefined && sessionIds.includes(published.sessionId)) ||
      (published.rootSessionId !== undefined && sessionIds.includes(published.rootSessionId))
    );
  });
}

/** An app of the pile opened as the shelf opens it: its own address through `artifact.reveal`, which the home records
 * for Recent. A row with nothing to open asks nothing (the pile has no line to say why; the shelf's icon says it).
 * AP-7c (2026-12-04): a published page opens by the same door, and the row's `openable` alone says whether it can (a
 * URL page is openable with no `url`: its home opens its site in the person's browser). */
export function openStackApp(client: MadeAppsClient, view: ArtifactView): void {
  if (!view.openable) return;
  client
    .request("artifact.reveal", { artifactKey: view.artifactKey })
    .catch((cause: unknown) =>
      getRendererLogger()
        .child({ component: "apps.stack" })
        .error("renderer.apps.stack_open_failed", "A session's stack could not open an app", cause),
    );
}

/** What a session's pile holds of the published rows over the window's client: the window's one `artifact.*` feed
 * (`holdFeed`, the shelf's and Live's), read only while the pile names a session, split by declared kind. None until it
 * answers, and none it cannot read. */
export function useSessionStackPublished(
  client: MadeAppsClient | null,
  sessionIds: readonly string[],
): SessionStackPublished {
  const key = sessionIds.join("\n");
  const [views, setViews] = useState<{ client: MadeAppsClient | null; views: ArtifactView[] }>({
    client: null,
    views: [],
  });
  useEffect(() => {
    if (client === null || key === "") return;
    return holdFeed(client, "artifact.subscribe", {}, (next) => {
      if (next.status !== "live") return;
      const parsed = ArtifactView.array().safeParse(next.data);
      // a list this build cannot read keeps what was drawn (the tolerant reader's rule)
      if (parsed.success) setViews({ client, views: parsed.data });
    });
  }, [client, key]);
  return useMemo(() => {
    if (client === null || key === "" || views.client !== client) return NO_STACK_PUBLISHED;
    const mine = stackPublishedViews(views.views, key.split("\n"));
    const apps = mine
      .filter((view) => shelfKindOf({ door: "artifact", row: view }) === "app")
      .map((view) => shelfAppOf(view, () => openStackApp(client, view), shelfPictureOf(view)));
    const pages = mine
      .filter((view) => shelfKindOf({ door: "artifact", row: view }) === "page")
      .map((view) => shelfPublishedPageOf(view, () => openStackApp(client, view)));
    return { apps, pages };
  }, [client, key, views]);
}

/** What a stack's read holds: the rows and their desktops' standing, or null before the first answer (and while the
 * door cannot be read: a pile that cannot be read is not drawn, never drawn empty). */
export type StackRead = Pick<IndexAppsResult, "rows" | "sources"> | null;

/** One window's pings of the fold, shared by every stack on it: one subscription per client, however many panes. */
const pings = new WeakMap<
  MadeAppsClient,
  { listeners: Set<() => void>; release: (() => void) | null; closed: boolean }
>();

function onFoldPing(client: MadeAppsClient, listener: () => void): () => void {
  let held = pings.get(client);
  if (held === undefined) {
    const fresh = {
      listeners: new Set<() => void>(),
      release: null as (() => void) | null,
      closed: false,
    };
    held = fresh;
    pings.set(client, fresh);
    void client
      .subscribe("index.apps.subscribe", { scope: "mesh" }, () => {
        for (const each of [...fresh.listeners]) each();
      })
      .then(
        (subscription) => {
          if (fresh.closed) subscription.unsubscribe();
          else fresh.release = subscription.unsubscribe;
        },
        () => undefined,
      );
  }
  const live = held;
  live.listeners.add(listener);
  return () => {
    live.listeners.delete(listener);
    if (live.listeners.size > 0) return;
    live.closed = true;
    live.release?.();
    pings.delete(client);
  };
}

/** A session's made rows over the window's client: asked when the sessions are known, and again on every ping of
 * the fold. Null with no client or no session, and until the first answer. */
export function useSessionStackRead(
  client: MadeAppsClient | null,
  sessionIds: readonly string[],
): StackRead {
  const key = sessionIds.join("\n");
  const ids = useMemo(() => (key === "" ? [] : key.split("\n")), [key]);
  const [read, setRead] = useState<{ key: string; read: StackRead }>({ key, read: null });
  useEffect(() => {
    if (client === null || ids.length === 0) return;
    let live = true;
    const ask = (): void => {
      void client
        .request("index.apps.list", { scope: "mesh", sessionIds: ids, limit: STACK.LIMIT })
        .then((raw) => {
          const parsed = IndexAppsResultSchema.safeParse(raw);
          // an answer this build cannot read keeps what was drawn (the tolerant reader's rule)
          if (!live || !parsed.success) return;
          // a home from before `sessionIds` answers the whole fold: the pile keeps its own sessions' rows alone
          const rows = parsed.data.rows.filter(
            (row) =>
              ids.includes(row.sessionId) ||
              (row.rootSessionId !== undefined && ids.includes(row.rootSessionId)),
          );
          setRead({ key, read: { rows, sources: parsed.data.sources } });
        })
        .catch(() => undefined);
    };
    ask();
    const stop = onFoldPing(client, ask);
    return () => {
      live = false;
      stop();
    };
  }, [client, ids, key]);
  return read.key === key ? read.read : null;
}
