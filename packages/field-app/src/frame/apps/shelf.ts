import {
  AGENT_CATALOG_READERS,
  type AppTarget,
  ArtifactMarkTargetResult,
  type ArtifactView,
  artifactDealtIconUrl,
  dealtIconSizeFor,
  type IndexApp,
  type PublishedKind,
} from "@vibefield/contracts";
import { type MadeAppLink, type MadeAppState, madeAppAt, madeAppHost } from "./made-apps";

// THE SHELF'S ISLANDS (track AP, A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as
// amended that day; §9 "The shelf's islands"). The reading alone: which island holds what, in what order, and what
// each head says. Nothing here is drawn (`ShelfIsland.tsx`, `MadeApps.tsx` and `MadeAppTile.tsx` draw it).
// - AP-D1 (a), two shapes by what a thing is: a row of the fold (`index.apps.list`) is a PAGE, an agent's artifact or
//   an HTML file, and wears a card; an APP runs (a live serve, an agent's publish) and wears an icon. Nothing on the
//   wire says which: the shelf reads it from the door a row comes from. AP-3 (2026-12-04; the lead's ruling 1): an APP
//   is a row of the `artifact.*` doors (`shelfAppOf`), and Live keeps the Hub on its own island (HeadView).
//   *Overturned 2026-12-04 (AP-7c; the person's ruling 1b: an app and a page are two kinds, declared at publish):* the
//   shape follows the DECLARED kind, never the door, by ONE rule (`shelfKindOf`): an `artifact.*` row its publish
//   declared a page (`published.kind: "page"`, or a URL page's `link` row) is a card beside History's pages
//   (`shelfPublishedPageOf`); every other `artifact.*` row is an app, an icon.
// - AP-D5 (a), the order: Favorites, Recent, then one island per project, newest first by its newest thing, then the
//   things with no project. An island with nothing in it is not drawn.
// - AP-D6 (a): Favorites holds the favorite apps, then the favorite pages in a row of their own. AW-D7 (a): the star
//   is Keep, renamed, so a favorite is a kept row (`kept`, or this window's last mark over it).
// - AP-D8 (a): Recent is what the person opened last on any device (`openedAt`, the home's record), newest first,
//   favorites left out.

/** The thing a star or an open names: contracts' `AppTarget` (an APP by its `artifactId`, a PAGE by its `appId`). */
export type { AppTarget };

/** An app as the shelf draws it: an icon in an island's grid (AP-D1 (a) of Apps and Pages). Since AP-3 (2026-12-04)
 * the window's own apps reach it from the `artifact.*` doors (`shelfAppOf`); the catalog's fixture hands some. */
export interface ShelfApp {
  /** its key on the shelf, unique among the apps */
  readonly key: string;
  readonly title: string;
  /** the project it belongs to (`ProjectKey`), and that project's deal index for its ink */
  readonly projectKey?: string;
  readonly ink?: number;
  /** when it was published or last changed, epoch ms: the island's order */
  readonly at: number;
  /** when the person last opened it, on any device (AP-D8 (a)) */
  readonly openedAt?: number;
  /** a favorite (AW-D7 (a): Keep, renamed) */
  readonly favorite: boolean;
  /** it serves right now: the icon's live dot */
  readonly live: boolean;
  /** shared through PB's public door (AP-D9 (a)): the globe sticker */
  readonly public: boolean;
  /** its dealt picture's address (A2), absent until the deal reaches it: the fallback squircle stands */
  readonly picture?: string;
  /** what its star names (ruling 1, R4): with one, its menu offers Add to Favorites; without, no menu */
  readonly target?: AppTarget;
  /** AP-3: it has an address to copy (its menu's Copy URL) */
  readonly copyable?: boolean;
  /** AP-3: this desktop published it, so its menu offers Rename… and Remove */
  readonly editable?: boolean;
  /** AP-3: its desktop is away or unknown: its icon stands dimmed, as the Hub's row did */
  readonly muted?: boolean;
  /** what a press does; a promise that rejects is said in the shelf's words */
  readonly open: () => unknown;
}

/** A row as the shelf meets it, with the door it came from: History's fold (`index.apps.*`) or the artifact catalog
 * (`artifact.*`). */
export type ShelfRow =
  | { readonly door: "index.apps"; readonly row: IndexApp }
  | { readonly door: "artifact"; readonly row: Pick<ArtifactView, "kind" | "published"> };

/** AP-7c (2026-12-04; the person's ruling 1b: an app and a page are two different things, and which one a thing is is
 * DECLARED when it is published) — THE ONE RULE of what a thing on the shelf is, so what it wears: a `page` wears a
 * card, an `app` an icon (DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", the two shapes, as amended that
 * day). The Mac shelf (`MadeApps.tsx`), a session's pile and History's pile (`session-stack.ts`) ask it of every row.
 * - Every row of History's fold is a page: the ruling's default publishes every artifact History finds as a page, its
 *   `pageSource` saying whether VibeField serves its file or it is a URL page. Declared by that default, not read
 *   from the door: no row there is ever installed or dealt.
 * - An `artifact.*` row is a page when its publish declared one (`published.kind: "page"`), and a URL page's row
 *   (`kind: "link"`) is a page and only that, even when its published facts could not be read. Everything else there
 *   is an app: a published app (`kind` absent or `"app"`: everything published before the field was one), and a live
 *   server or a served folder made by hand (the lead's default: they are apps). */
export function shelfKindOf(thing: ShelfRow): PublishedKind {
  if (thing.door === "index.apps") return "page";
  return thing.row.kind === "link" || thing.row.published?.kind === "page" ? "page" : "app";
}

/** AP-3 (2026-12-04; the lead's ruling 1, R1) — the Mac shelf's one reading of what shape a thing wears: a row of the
 * `artifact.*` doors (a live server, a served folder, a published app) is an APP, an icon in the grid; a row of
 * `index.apps.*` is a PAGE, a card (`shelfIslands`' `pages`). An app's row carries no project, so it stands under No
 * project. Its star and its last open are the door's join (`kept`, `openedAt`); its live dot is a live server (a
 * proxied port, not a served folder) serving right now; its globe is PB-2's `public`, read tolerantly.
 * *Corrected 2026-12-04 (PB-1, AP-D5 (a)):* a PUBLISHED app's row carries the project of the session that last
 * published it (`published.projectKey` and its `ink`, joined by the answering door from that session's root, never a
 * replicated row's word), so it stands on that project's island, its icons before the island's pages. A Live app,
 * and an app published before the field (or while History could not name its session), carries none and stands
 * under No project, as every app did before. */
export function shelfAppOf(view: ArtifactView, open: () => unknown, picture?: string): ShelfApp {
  const projectKey = view.published?.projectKey;
  const ink = projectKey === undefined ? undefined : view.published?.ink;
  return {
    key: `app:${view.artifactKey}`,
    title: view.title,
    ...(projectKey !== undefined ? { projectKey } : {}),
    ...(ink !== undefined ? { ink } : {}),
    ...(picture !== undefined ? { picture } : {}),
    at: view.updatedAt,
    ...(view.openedAt !== undefined ? { openedAt: view.openedAt } : {}),
    favorite: view.kept === true,
    live: view.kind === "proxy" && view.availability === "active",
    copyable: view.url !== undefined,
    editable: view.editable,
    muted: view.availability === "offline" || view.availability === "unknown",
    public: (view as Readonly<Record<string, unknown>>)["public"] === true,
    target: { kind: "app", artifactId: view.artifactId },
    open,
  };
}

/** What every page on the shelf says of itself, whichever door it came from: what the islands lay out by. */
interface ShelfPageFacts {
  /** its key on the shelf, unique among the pages */
  readonly key: string;
  readonly title: string;
  /** its project (`ProjectKey`) and that project's ink */
  readonly projectKey?: string;
  readonly ink?: number;
  /** when it was made, published or last changed, epoch ms: the island's order */
  readonly at: number;
  /** when the person last opened it, on any device (AP-D8 (a)) */
  readonly openedAt?: number;
  /** a favorite (AW-D7 (a)) */
  readonly favorite: boolean;
}

/** A page of History's fold, as the islands hold it: the row itself, which the shelf's card draws. */
export interface ShelfHistoryPage extends ShelfPageFacts {
  readonly from: "history";
  readonly row: IndexApp;
}

/** AP-7c (2026-12-04) — a page its publish declared (`shelfKindOf`): a page VibeField keeps and serves (a `folder`
 * row with `published.kind: "page"`), or a URL page (a `link` row). It stands with History's pages, a card. */
export interface ShelfPublishedPage extends ShelfPageFacts {
  readonly from: "published";
  readonly view: ArtifactView;
  /** shared through PB's public door (AP-D9 (a)) */
  readonly public: boolean;
  /** what its star and its open name: `{kind: "page", appId: published.pageId}`; absent when the row's page id could
   * not be read, so it takes no star */
  readonly target?: AppTarget;
  /** a URL page's site: its link and the link's host, which its card's face names */
  readonly link?: MadeAppLink;
  /** its serve's still (the row's thumbnail), never a URL page's */
  readonly picture?: string;
  /** PB-8b (2026-12-04) — its seal's maker: the agent that published the version on show (`published.provider`), read
   * by the one seal reading History's pages use (`shelfMakerId`); absent for a person's publish or an older row, so
   * the seal wears `document` */
  readonly maker?: string;
  /** its desktop is away: its card stands greyed */
  readonly muted: boolean;
  /** what a press does; a promise that rejects is said in the shelf's words */
  readonly open: () => unknown;
}

/** A page on an island: History's, or one its publish declared. */
export type ShelfPage = ShelfHistoryPage | ShelfPublishedPage;

/** A URL page's site as its card names it and a press opens it (`link` on its row), or undefined with none a browser
 * may be handed. */
export function shelfLinkOf(view: Pick<ArtifactView, "kind" | "link">): MadeAppLink | undefined {
  if (view.kind !== "link" || view.link === undefined) return undefined;
  const host = madeAppHost(view.link);
  return host === undefined ? undefined : { url: view.link, host };
}

/** AP-7c — a published page as the shelf lays it out (`shelfKindOf` said page): its project is its publishing
 * session's (`published.projectKey`, joined by the answering door as an app's is), its star and open its page target,
 * its picture its serve's still (none for a URL page, which shows its site instead). */
export function shelfPublishedPageOf(view: ArtifactView, open: () => unknown): ShelfPublishedPage {
  const projectKey = view.published?.projectKey;
  const ink = projectKey === undefined ? undefined : view.published?.ink;
  const pageId = view.published?.pageId;
  const link = shelfLinkOf(view);
  // PB-8b — the maker alone, never `published` whole: its `kind` is the declared app or page, not an agent's kind
  const maker = shelfMakerId({ provider: view.published?.provider });
  return {
    from: "published",
    key: `page:${view.artifactKey}`,
    title: view.title,
    ...(projectKey !== undefined ? { projectKey } : {}),
    ...(ink !== undefined ? { ink } : {}),
    at: view.updatedAt,
    ...(view.openedAt !== undefined ? { openedAt: view.openedAt } : {}),
    favorite: view.kept === true,
    public: (view as Readonly<Record<string, unknown>>)["public"] === true,
    ...(pageId !== undefined ? { target: { kind: "page", appId: pageId } as const } : {}),
    ...(link !== undefined ? { link } : {}),
    ...(link === undefined && view.thumbnailUrl !== undefined
      ? { picture: view.thumbnailUrl }
      : {}),
    ...(maker !== undefined ? { maker } : {}),
    muted:
      view.kind !== "link" &&
      (!view.originOnline || view.availability === "offline" || view.availability === "unknown"),
    view,
    open,
  };
}

const restingPage = (
  word: string | null,
  opens: boolean,
  why: MadeAppState["why"] = null,
): MadeAppState => ({ tone: "muted", word, opens, why });

/** AP-7c — a published page's card's state (DESIGN.md §9 "The shelf's islands", as amended 2026-12-04): a URL page
 * goes to its site (MA-D16's link line); a kept page at rest says nothing after its desktop's name, and one a press
 * cannot open now says one word, its alert an app's words (`shelfAppClosedWords`). */
export function shelfPublishedPageStateOf(page: ShelfPublishedPage): MadeAppState {
  const { view } = page;
  if (page.link !== undefined)
    return { tone: "muted", word: null, opens: false, why: null, link: page.link };
  const closed = { title: shelfAppClosedWords(view), detail: null };
  if (page.muted) return restingPage("not answering", false, closed);
  switch (view.availability) {
    case "starting":
      return restingPage("starting", false, closed);
    case "removing":
      return restingPage("removing", false, closed);
    case "error":
      return { tone: "error", word: "failed", opens: false, why: closed };
    case "active":
      return view.openable ? restingPage(null, true) : restingPage("can't open", false, closed);
    default:
      return restingPage("can't open", false, closed);
  }
}

/** The shelf's numbers (DESIGN.md §8, A3): six icons across and two rows before the expand; Recent's one row of
 * apps; how many pages Recent's row holds; the cards' two widths. */
export const SHELF = {
  COLUMNS: 6,
  FOLD_ROWS: 2,
  RECENT_APPS: 6,
  RECENT_PAGES: 12,
  CARD_WIDTH: 216,
  CARD_WIDTH_SMALL: 140,
} as const;

/** The words of DESIGN.md §9 "The shelf's islands". */
export const SHELF_WORDS = {
  /** the islands' region, inside the sheet named Apps */
  region: "Apps and pages",
  search: "Search apps and pages",
  favorites: "Favorites",
  recent: "Recent",
  recentCount: "Opened lately",
  loose: "No project",
  /** a project the project list could not name (its key is never shown) */
  unnamed: "Project",
  empty: "Nothing from your agents yet",
  emptyLine: "What your agents make and publish appears here.",
  unreadable: "Your agents' pages can't be read right now",
  addFavorite: "Add to Favorites",
  /** an app's menu, opened by a secondary click or the keyboard's menu key */
  appMenu: "App actions",
  /** its rows past the star (the Hub's words, AP-3) */
  copyUrl: "Copy URL",
  rename: "Rename…",
  renameField: "Name",
  save: "Save",
  cancel: "Cancel",
  remove: "Remove",
  confirmRemove: "Confirm remove",
  removeFavorite: "Remove from Favorites",
  public: "Public",
  favorite: "Favorite",
  /** a serving app's dot (AP-3's mend, 2026-12-04): what it means for its app. "Live" names one thing on the page, the
   * Hub's region, which its own header names; the island around it carries no name (§9, corrected that day) */
  serving: "Serving",
  showFewer: "Show fewer apps",
} as const;

/** An app's icon on the shelf, in CSS px (DESIGN.md §8, the shelf's islands). */
export const SHELF_APP_ICON = 60;

/** An app's dealt picture on the shelf (AP-2's dealt icons): the address its row derives, at the served size that
 * covers the icon at two device pixels a point. Undefined until the app's origin serves one, so §2.9's fallback
 * squircle stands; the catalog and tests hand their own. */
export function shelfPictureOf(view: ArtifactView): string | undefined {
  return artifactDealtIconUrl(view, dealtIconSizeFor(SHELF_APP_ICON * 2));
}

/** Why an app's press opened nothing, before anything is asked (§9 "The shelf's islands"): its desktop is away, it is
 * starting, or it cannot be opened right now. */
export function shelfAppClosedWords(
  view: Pick<ArtifactView, "title" | "availability" | "originDeviceName" | "originOnline">,
): string {
  if (!view.originOnline || view.availability === "offline")
    return `${view.title} is on ${view.originDeviceName}, which isn't reachable right now.`;
  if (view.availability === "starting")
    return `${view.title} is still starting. Try again in a moment.`;
  return `${view.title} can't be opened right now.`;
}

/** A failed open of an app, or a failed star on an app or a page (§9 "The shelf's islands"): in Favorites' words. */
export function shelfAppErrorWords(
  error: unknown,
  act: "open" | "add" | "remove",
  title: string,
): string {
  const kind =
    typeof error === "object" && error !== null && "kind" in error
      ? String((error as { kind: unknown }).kind)
      : "";
  if (kind === "NOT_FOUND") return `${title} is no longer in Apps.`;
  if (act === "open") {
    if (kind === "FORBIDDEN_SCOPE" || kind === "UNAUTHORIZED" || kind === "PRECONDITION_FAILED")
      return "This window can't open apps yet.";
    return `Couldn't open ${title}. Try again.`;
  }
  if (kind === "FORBIDDEN_SCOPE" || kind === "UNAUTHORIZED")
    return "This window can't change Favorites yet.";
  if (act === "add" && kind === "RESOURCE_EXHAUSTED")
    return `Favorites holds as many as VibeField keeps. Remove one to add ${title}.`;
  if (act === "add") return `Couldn't add ${title} to Favorites. Try again.`;
  return `Couldn't remove ${title} from Favorites. Try again.`;
}

/** AP-3 — star an app or a page, or take its star off, ONCE at the home: `artifact.mark {target, kept}`. Whether it is
 * a favorite once the home answers; an answer this build cannot read is taken as the ask. */
export async function markShelfFavorite(
  client: { request(method: string, params: Record<string, unknown>): Promise<unknown> },
  target: AppTarget,
  favorite: boolean,
): Promise<boolean> {
  const raw = await client.request("artifact.mark", { target, kept: favorite });
  const answer = ArtifactMarkTargetResult.safeParse(raw);
  return answer.success ? answer.data.kept : favorite;
}

/** AP-3 — how long an app's armed Remove waits for its second press, and how long Copy URL says how the copy went:
 * the Hub's five seconds and a copy's button's two (§8 "Make a card"). A name is at most the Hub's 128. */
export const SHELF_REMOVE_CONFIRM_MS = 5_000;
export const SHELF_COPY_SAID_MS = 2_000;
export const SHELF_TITLE_MAX = 128;

/** "Show all ‹n› apps" (§9). */
export function shelfShowAll(total: number): string {
  return `Show all ${total} apps`;
}

/** "Nothing matches “‹q›”" (§9). */
export function shelfNoMatch(q: string): string {
  return `Nothing matches “${q}”`;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** An island's count (§9): "‹n› apps · ‹m› pages", either alone when the other is none; empty with neither. */
export function shelfCount(apps: number, pages: number): string {
  return [apps > 0 ? plural(apps, "app") : "", pages > 0 ? plural(pages, "page") : ""]
    .filter((words) => words !== "")
    .join(" · ");
}

/** What a page's seal wears (AP-D4 (a)): its agent's catalog id, the provider's, else the kind's; none when the
 * catalog names neither (R23b: read through the catalog, never compared to a literal). The ONE seal reading: History's
 * pages hand their row; a published page (PB-8b, 2026-12-04) hands `{provider: published.provider}` alone. */
export function shelfMakerId(page: Pick<IndexApp, "provider" | "kind">): string | undefined {
  if (page.provider !== undefined && AGENT_CATALOG_READERS.entry(page.provider) !== undefined)
    return page.provider;
  return page.kind === undefined ? undefined : AGENT_CATALOG_READERS.idForKind(page.kind);
}

/** Whether a page is shared through PB's public door (AP-D9 (a)): PB-2's `public: true` on its row, read tolerantly
 * from the passthrough so the globe turns on the day the field arrives. Nothing carries it before PB-2. */
export function shelfPagePublic(page: IndexApp): boolean {
  return (page as Readonly<Record<string, unknown>>)["public"] === true;
}

/** One island, in its order on the shelf. */
export interface ShelfIslandModel {
  readonly kind: "favorites" | "recent" | "project" | "loose";
  /** unique on the shelf: `favorites`, `recent`, `project:‹key›`, `loose` */
  readonly key: string;
  readonly title: string;
  /** a project's ink (its deal index), for its folder mark */
  readonly ink?: number;
  /** what its head says at its right */
  readonly count: string;
  readonly apps: readonly ShelfApp[];
  /** History's pages and, since AP-7c, the pages their publish declared, newest first together */
  readonly pages: readonly ShelfPage[];
}

const newest =
  <T>(at: (thing: T) => number) =>
  (a: T, b: T) =>
    at(b) - at(a);

/** The islands, in their order (AP-D5 (a)). `favoriteOf` says whether a page of History is a favorite (its row's
 * `kept`, or this window's last mark over it). AP-7c (2026-12-04): `published`, the pages their publish declared, stand
 * with History's pages on every island, each by its own facts. */
export function shelfIslands(input: {
  readonly pages: readonly IndexApp[];
  readonly apps: readonly ShelfApp[];
  readonly projects: ReadonlyMap<string, string>;
  readonly favoriteOf: (page: IndexApp) => boolean;
  readonly published?: readonly ShelfPublishedPage[];
}): ShelfIslandModel[] {
  const { apps, projects, favoriteOf, published = [] } = input;
  const pages: ShelfPage[] = [
    ...input.pages.map(
      (row): ShelfHistoryPage => ({
        from: "history",
        key: row.appKey,
        title: row.title,
        ...(row.projectKey !== undefined ? { projectKey: row.projectKey } : {}),
        ...(row.ink !== undefined ? { ink: row.ink } : {}),
        at: madeAppAt(row),
        ...(row.openedAt !== undefined ? { openedAt: row.openedAt } : {}),
        favorite: favoriteOf(row),
        row,
      }),
    ),
    ...published,
  ];
  const islands: ShelfIslandModel[] = [];

  const favoriteApps = apps.filter((app) => app.favorite);
  const favoritePages = pages.filter((page) => page.favorite);
  if (favoriteApps.length + favoritePages.length > 0)
    islands.push({
      kind: "favorites",
      key: "favorites",
      title: SHELF_WORDS.favorites,
      count: shelfCount(favoriteApps.length, favoritePages.length),
      apps: favoriteApps,
      pages: favoritePages,
    });

  const recentApps = apps
    .filter((app) => app.openedAt !== undefined && !app.favorite)
    .sort(newest((app) => app.openedAt ?? 0))
    .slice(0, SHELF.RECENT_APPS);
  const recentPages = pages
    .filter((page) => page.openedAt !== undefined && !page.favorite)
    .sort(newest((page) => page.openedAt ?? 0))
    .slice(0, SHELF.RECENT_PAGES);
  if (recentApps.length + recentPages.length > 0)
    islands.push({
      kind: "recent",
      key: "recent",
      title: SHELF_WORDS.recent,
      count: SHELF_WORDS.recentCount,
      apps: recentApps,
      pages: recentPages,
    });

  // each project's things, newest first; the islands by their newest thing
  const byProject = new Map<
    string,
    { apps: ShelfApp[]; pages: ShelfPage[]; ink?: number; at: number }
  >();
  const loose = { apps: [] as ShelfApp[], pages: [] as ShelfPage[] };
  const into = (key: string | undefined, ink: number | undefined, at: number) => {
    if (key === undefined) return undefined;
    let group = byProject.get(key);
    if (group === undefined) {
      group = { apps: [], pages: [], ...(ink !== undefined ? { ink } : {}), at };
      byProject.set(key, group);
    }
    if (group.ink === undefined && ink !== undefined) group.ink = ink;
    group.at = Math.max(group.at, at);
    return group;
  };
  for (const app of apps) (into(app.projectKey, app.ink, app.at) ?? loose).apps.push(app);
  for (const page of pages) (into(page.projectKey, page.ink, page.at) ?? loose).pages.push(page);
  const projectIslands = [...byProject]
    .sort((a, b) => b[1].at - a[1].at || (a[0] < b[0] ? -1 : 1))
    .map(([key, group]): ShelfIslandModel => {
      const groupApps = [...group.apps].sort(newest((app) => app.at));
      const groupPages = [...group.pages].sort(newest((page) => page.at));
      return {
        kind: "project",
        key: `project:${key}`,
        title: projects.get(key) ?? SHELF_WORDS.unnamed,
        ...(group.ink !== undefined ? { ink: group.ink } : {}),
        count: shelfCount(groupApps.length, groupPages.length),
        apps: groupApps,
        pages: groupPages,
      };
    });
  islands.push(...projectIslands);

  if (loose.apps.length + loose.pages.length > 0) {
    const looseApps = [...loose.apps].sort(newest((app) => app.at));
    const loosePages = [...loose.pages].sort(newest((page) => page.at));
    islands.push({
      kind: "loose",
      key: "loose",
      title: SHELF_WORDS.loose,
      count: shelfCount(looseApps.length, loosePages.length),
      apps: looseApps,
      pages: loosePages,
    });
  }
  return islands;
}

/** How many of an island's apps stand before the expand (two rows, AP's v6). */
export function shelfFoldAt(columns: number = SHELF.COLUMNS): number {
  return columns * SHELF.FOLD_ROWS;
}

/** A row of cards' edge fade (DESIGN.md §8, A3): at the right while there is more to swipe, at the left once it has
 * been swiped; a 2-pixel slack so a row at its end never flickers. */
export function shelfRowFade(row: {
  readonly scrollLeft: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
}): { left: boolean; right: boolean } {
  const max = row.scrollWidth - row.clientWidth;
  return { left: row.scrollLeft > 2, right: row.scrollLeft < max - 2 };
}
