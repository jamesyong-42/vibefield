import { AGENT_CATALOG_READERS, type IndexApp } from "@vibefield/contracts";
import { madeAppAt } from "./made-apps";

// THE SHELF'S ISLANDS (track AP, A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as
// amended that day; §9 "The shelf's islands"). The reading alone: which island holds what, in what order, and what
// each head says. Nothing here is drawn (`ShelfIsland.tsx`, `MadeApps.tsx` and `MadeAppTile.tsx` draw it).
// - AP-D1 (a), two shapes by what a thing is: a row of the fold (`index.apps.list`) is a PAGE, an agent's artifact or
//   an HTML file, and wears a card; an APP runs (a live serve, an agent's publish) and wears an icon. Nothing on the
//   wire says which: the shelf reads it from the door a row comes from. The apps reach the islands through a port
//   (`ShelfApp`, PB-1's door is another builder's), and Live keeps the Hub on its own island (HeadView).
// - AP-D5 (a), the order: Favorites, Recent, then one island per project, newest first by its newest thing, then the
//   things with no project. An island with nothing in it is not drawn.
// - AP-D6 (a): Favorites holds the favorite apps, then the favorite pages in a row of their own. AW-D7 (a): the star
//   is Keep, renamed, so a favorite is a kept row (`kept`, or this window's last mark over it).
// - AP-D8 (a): Recent is what the person opened last on any device (`openedAt`, the home's record), newest first,
//   favorites left out.

/** An app as the shelf draws it: an icon in an island's grid (AP-D1 (a)). Until PB-1's door lands the shelf is handed
 * none (`NO_SHELF_APPS`); the catalog's fixture hands some. */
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
  /** what a press does */
  readonly open: () => void;
}

/** The apps the shelf holds before PB-1's door exists: none, honestly. */
export const NO_SHELF_APPS: readonly ShelfApp[] = [];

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
  live: "Live",
  empty: "Nothing from your agents yet",
  emptyLine: "What your agents make and publish appears here.",
  unreadable: "Your agents' pages can't be read right now",
  addFavorite: "Add to Favorites",
  removeFavorite: "Remove from Favorites",
  public: "Public",
  favorite: "Favorite",
  serving: "Live",
  showFewer: "Show fewer apps",
} as const;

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
 * catalog names neither (R23b: read through the catalog, never compared to a literal). */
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
  readonly pages: readonly IndexApp[];
}

const newest =
  <T>(at: (thing: T) => number) =>
  (a: T, b: T) =>
    at(b) - at(a);

/** The islands, in their order (AP-D5 (a)). `favoriteOf` says whether a page is a favorite (its row's `kept`, or this
 * window's last mark over it). */
export function shelfIslands(input: {
  readonly pages: readonly IndexApp[];
  readonly apps: readonly ShelfApp[];
  readonly projects: ReadonlyMap<string, string>;
  readonly favoriteOf: (page: IndexApp) => boolean;
}): ShelfIslandModel[] {
  const { pages, apps, projects, favoriteOf } = input;
  const islands: ShelfIslandModel[] = [];

  const favoriteApps = apps.filter((app) => app.favorite);
  const favoritePages = pages.filter(favoriteOf);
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
    .filter((page) => page.openedAt !== undefined && !favoriteOf(page))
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
    { apps: ShelfApp[]; pages: IndexApp[]; ink?: number; at: number }
  >();
  const loose = { apps: [] as ShelfApp[], pages: [] as IndexApp[] };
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
  for (const page of pages)
    (into(page.projectKey, page.ink, madeAppAt(page)) ?? loose).pages.push(page);
  const projectIslands = [...byProject]
    .sort((a, b) => b[1].at - a[1].at || (a[0] < b[0] ? -1 : 1))
    .map(([key, group]): ShelfIslandModel => {
      const groupApps = [...group.apps].sort(newest((app) => app.at));
      const groupPages = [...group.pages].sort(newest(madeAppAt));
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
    const loosePages = [...loose.pages].sort(newest(madeAppAt));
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
