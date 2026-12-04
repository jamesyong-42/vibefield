// @vitest-environment happy-dom

/**
 * A3 (2026-12-03) — THE APPS SHELF'S ISLANDS (DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as amended
 * that day; §9 "The shelf's islands"; AP-D1, AP-D4, AP-D5, AP-D6, AP-D8, AP-D9 (a); AW-D7 (a)):
 *
 *   1. the reading (`shelf.ts`): which island holds what and in what order — Favorites (kept), Recent (opened last,
 *      favorites left out), each project newest first, then No project — and what each head says
 *   2. the shelf over a fake client: a page wears a card with its maker's seal, a favorite page its star outside
 *      Favorites, a public one its globe; the apps a port hands in wear icons that fold past two rows, with the expand
 *   3. its stylesheet: the page's numbers, in tokens
 *
 * AP-3 (2026-12-04; the lead's ruling 1, R1/R4): the APPS are rows of the `artifact.*` doors (`ArtifactView`), read by
 * `shelfAppOf`, under No project (a row carries none); a press reveals one, and its menu stars it by target.
 *
 * AP-7c (2026-12-04; the person's ruling 1b): the shape follows the DECLARED kind (`shelfKindOf`): an `artifact.*` row
 * its publish declared a page is a card among History's pages, on its project's island; a URL page's card shows its
 * site, and every page opens by its own door (a published one by the reveal, with no address for a URL page).
 *
 * Every door is a FAKE: fieldd's handlers are MA-3e's and A3's own record (`openedAt`) is fieldd's tests'.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  AGENT_CATALOG_READERS,
  ArtifactView,
  type IndexApp,
  IndexAppsResult,
  type IndexAppsSource,
} from "@vibefield/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MadeApps } from "../src/frame/apps/MadeApps";
import { MADE_APPS_SEARCH_DEBOUNCE_MS, type MadeAppsClient } from "../src/frame/apps/made-apps";
import {
  SHELF,
  SHELF_WORDS,
  type ShelfApp,
  shelfAppClosedWords,
  shelfAppErrorWords,
  shelfAppOf,
  shelfCount,
  shelfIslands,
  shelfKindOf,
  shelfMakerId,
  shelfPagePublic,
  shelfPublishedPageOf,
  shelfPublishedPageStateOf,
  shelfRowFade,
  shelfShowAll,
} from "../src/frame/apps/shelf";
import { cardsStore } from "../src/frame/cards/cards-store";
import { type FieldHost, setHost } from "../src/host";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSS = readFileSync(join(PACKAGE_ROOT, "src/frame/apps/apps-shelf.css"), "utf8");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  asked = [];
  answers = {};
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────

const NOW = new Date(2026, 10, 5, 15, 0).getTime();
const hoursAgo = (h: number): number => NOW - h * 3_600_000;
const AGENT = AGENT_CATALOG[0];
const AGENT_KIND = AGENT?.seams.rosetta?.kind;
const STUDIO = "01J9ZK3M5Q8XR2V7N4B6C1D0EF";
const VIBE = { key: "p1:k7m2q9x4c3v8b6n1z5r0t2w4y6a8", name: "vibe-field", ink: 412 };
const KYOTO = { key: "p1:z3x5c7v9b1n3m5a7s9d1f3g5h7j9", name: "kyoto-trip", ink: 9 };
const hex64 = (seed: number): string => seed.toString(16).padStart(2, "0").repeat(32).slice(0, 64);

function page(seed: number, over: Partial<IndexApp> = {}): IndexApp {
  const appId = hex64(seed);
  return {
    appKey: `${STUDIO}:${appId}`,
    foldKey: `app:${STUDIO}:${appId}`,
    device: STUDIO,
    appId,
    devices: [STUDIO],
    presentationId: hex64(seed + 100),
    title: `Page ${seed}`,
    filename: `page-${seed}.html`,
    ...(AGENT_KIND !== undefined ? { kind: AGENT_KIND } : {}),
    ...(AGENT !== undefined ? { provider: AGENT.id } : {}),
    sessionId: `ses-${seed}`,
    timelineId: `artifact-message-${seed}`,
    versions: 1,
    publishedAt: hoursAgo(seed),
    availability: "captured",
    projectKey: VIBE.key,
    ink: VIBE.ink,
    openable: true,
    ...over,
  };
}

function shelfApp(index: number, over: Partial<ShelfApp> = {}): ShelfApp {
  return {
    key: `app-${index}`,
    title: `App ${index}`,
    projectKey: VIBE.key,
    ink: VIBE.ink,
    at: hoursAgo(index),
    favorite: false,
    live: false,
    public: false,
    open: () => undefined,
    ...over,
  };
}

/** A row of the `artifact.*` doors as `artifact.subscribe` sends it: a served folder on this Mac, openable. */
function view(
  index: number,
  over: Partial<ArtifactView> & { readonly public?: true } = {},
): ArtifactView {
  const artifactId = `01J9ZZZZZZZZZZZZZZZZZZZZ${String(index).padStart(2, "0")}`;
  return {
    artifactId,
    artifactKey: `${STUDIO}:${artifactId}`,
    title: `App ${index}`,
    kind: "folder",
    originDeviceId: STUDIO,
    originDeviceName: "studio",
    originBootId: "boot-1",
    originOnline: true,
    url: "https://studio.example.ts.net:12000/",
    advertisedAvailability: "active",
    availability: "active",
    availabilityAt: hoursAgo(index),
    publishedAt: hoursAgo(index),
    updatedAt: hoursAgo(index),
    openable: true,
    editable: true,
    ...over,
  };
}

/** Every act the fake client was asked, in order (the feed's reads left out). */
let asked: Array<{ method: string; params: Record<string, unknown> }> = [];
/** What the fake answers an act with, by method: a value, or a thrown error. */
let answers: Record<string, (params: Record<string, unknown>) => unknown> = {};

const SOURCE: IndexAppsSource = {
  device: STUDIO,
  name: "studio",
  self: true,
  state: "live",
  rows: 1,
  libraryReady: true,
};

function client(rows: IndexApp[]): MadeAppsClient {
  return {
    async request(method, params): Promise<unknown> {
      if (method === "index.apps.list")
        return { rows, sources: [SOURCE] } satisfies IndexAppsResult;
      if (method === "project.list")
        return {
          rows: [VIBE, KYOTO].map((one) => ({
            key: one.key,
            provisional: false,
            name: one.name,
            nameFrom: "folder",
            ink: one.ink,
            kind: "repo",
            bucket: null,
            devices: [STUDIO],
            places: [],
            sessions: 1,
            allGone: false,
            anchors: [],
            asOf: {},
            groupingVersion: 1,
          })),
          sources: [],
          groupingVersion: 1,
        };
      asked.push({ method, params });
      const answer = answers[method];
      if (answer !== undefined) return answer(params);
      return new Promise(() => undefined);
    },
    subscribe: async () => ({ snapshot: null, unsubscribe: () => undefined }),
  };
}

async function settle(): Promise<void> {
  for (let tick = 0; tick < 10; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function mount(rows: IndexApp[], catalog: readonly ArtifactView[] = []): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const fake = client(rows);
  await act(async () => {
    root?.render(<MadeApps client={fake} now={NOW} locale="en-US" catalog={catalog} />);
  });
  await settle();
}

/** The same shelf handed a newer list (as `artifact.subscribe` sends one), its client kept. */
async function remount(rows: IndexApp[], catalog: readonly ArtifactView[]): Promise<void> {
  const fake = client(rows);
  await act(async () => {
    root?.render(<MadeApps client={fake} now={NOW} locale="en-US" catalog={catalog} />);
  });
  await settle();
}

const island = (kind: string, title?: string): HTMLElement | undefined =>
  [
    ...(container?.querySelectorAll<HTMLElement>(`.vf-shelf-island[data-island="${kind}"]`) ?? []),
  ].find((one) => title === undefined || one.querySelector("h3")?.textContent === title);
const cardsIn = (scope: Element | undefined): string[] =>
  [...(scope?.querySelectorAll(".vf-apps-tile strong") ?? [])].map((one) => one.textContent ?? "");
const iconsIn = (scope: Element | undefined): string[] =>
  [...(scope?.querySelectorAll(".vf-shelf-app__name") ?? [])].map((one) => one.textContent ?? "");

// ── 1. the reading ──────────────────────────────────────────────────────────────────────────────

describe("the shelf's islands (pure; AP-D5 (a))", () => {
  const projects = new Map([
    [VIBE.key, VIBE.name],
    [KYOTO.key, KYOTO.name],
  ]);

  it("orders Favorites, Recent, each project newest first by its newest thing, then No project — an empty island is not drawn", () => {
    const pages = [
      page(1, { kept: true }),
      page(2, { openedAt: hoursAgo(0.5) }),
      page(30, { projectKey: KYOTO.key, ink: KYOTO.ink }),
      page(40, { projectKey: undefined, ink: undefined }),
    ];
    const islands = shelfIslands({
      pages,
      apps: [shelfApp(3, { projectKey: KYOTO.key, ink: KYOTO.ink, at: hoursAgo(0.1) })],
      projects,
      favoriteOf: (one) => one.kept === true,
    });
    expect(islands.map((one) => [one.kind, one.title])).toEqual([
      ["favorites", "Favorites"],
      ["recent", "Recent"],
      ["project", "kyoto-trip"], // its app is the shelf's newest thing
      ["project", "vibe-field"],
      ["loose", "No project"],
    ]);
    expect(shelfIslands({ pages: [], apps: [], projects, favoriteOf: () => false })).toEqual([]);
  });

  it("keeps a favorite in Favorites AND its project's island, and leaves favorites out of Recent (AP-D6, AP-D8 (a))", () => {
    const pages = [
      page(1, { kept: true, openedAt: hoursAgo(0.2) }),
      page(2, { openedAt: hoursAgo(3) }),
      page(3, { openedAt: hoursAgo(1) }),
    ];
    const islands = shelfIslands({
      pages,
      apps: [],
      projects,
      favoriteOf: (one) => one.kept === true,
    });
    const of = (kind: string) => islands.find((one) => one.kind === kind);
    expect(of("favorites")?.pages.map((one) => one.title)).toEqual(["Page 1"]);
    expect(
      of("recent")?.pages.map((one) => one.title),
      "newest open first",
    ).toEqual(["Page 3", "Page 2"]);
    expect(of("recent")?.count).toBe(SHELF_WORDS.recentCount);
    expect(of("project")?.pages.map((one) => one.title)).toEqual(["Page 1", "Page 2", "Page 3"]);
  });

  it("bounds Recent to one row of apps and its row of pages", () => {
    const apps = Array.from({ length: 9 }, (_, index) =>
      shelfApp(index, { openedAt: hoursAgo(index) }),
    );
    const pages = Array.from({ length: 15 }, (_, index) =>
      page(index + 1, { openedAt: hoursAgo(index) }),
    );
    const recent = shelfIslands({ pages, apps, projects, favoriteOf: () => false })[0];
    expect(recent?.apps).toHaveLength(SHELF.RECENT_APPS);
    expect(recent?.pages).toHaveLength(SHELF.RECENT_PAGES);
  });

  it("counts an island's apps and pages in §9's words, and names a project the list cannot name by its plain word, never its key", () => {
    expect(shelfCount(3, 5)).toBe("3 apps · 5 pages");
    expect(shelfCount(1, 0)).toBe("1 app");
    expect(shelfCount(0, 1)).toBe("1 page");
    expect(shelfCount(0, 0)).toBe("");
    expect(shelfShowAll(15)).toBe("Show all 15 apps");
    const islands = shelfIslands({
      pages: [page(1)],
      apps: [],
      projects: new Map(),
      favoriteOf: () => false,
    });
    expect(islands.map((one) => one.title)).toEqual([SHELF_WORDS.unnamed]);
    expect(JSON.stringify(islands.map((one) => one.title))).not.toContain(VIBE.key);
  });

  it("reads a page's seal through the catalog — the provider, else the kind — and none it cannot name (R23b)", () => {
    expect(shelfMakerId(page(1))).toBe(AGENT?.id);
    const { provider: _provider, ...kindOnly } = page(2);
    expect(shelfMakerId(kindOnly)).toBe(AGENT?.id);
    expect(shelfMakerId({ provider: "nobody-we-know", kind: undefined })).toBeUndefined();
  });

  it("reads PB-2's public mark tolerantly, so nothing wears the globe before a page is shared (AP-D9 (a))", () => {
    expect(shelfPagePublic(page(1))).toBe(false);
    expect(shelfPagePublic({ ...page(1), public: true } as IndexApp)).toBe(true);
    expect(shelfPagePublic({ ...page(1), public: "yes" } as unknown as IndexApp)).toBe(false);
  });

  it("fades a row at its right while there is more to swipe and at its left once swiped", () => {
    expect(shelfRowFade({ scrollLeft: 0, scrollWidth: 600, clientWidth: 480 })).toEqual({
      left: false,
      right: true,
    });
    expect(shelfRowFade({ scrollLeft: 60, scrollWidth: 600, clientWidth: 480 })).toEqual({
      left: true,
      right: true,
    });
    expect(shelfRowFade({ scrollLeft: 120, scrollWidth: 600, clientWidth: 480 })).toEqual({
      left: true,
      right: false,
    });
    expect(shelfRowFade({ scrollLeft: 0, scrollWidth: 480, clientWidth: 480 })).toEqual({
      left: false,
      right: false,
    });
  });
});

// ── 2. the shelf over its client ────────────────────────────────────────────────────────────────

describe("<MadeApps> — the islands, the cards and the icons (A3)", () => {
  it("draws a page as a card with its maker's seal, and a favorite page's star outside Favorites alone", async () => {
    await mount([page(1, { kept: true }), page(2)]);
    expect(cardsIn(island("favorites"))).toEqual(["Page 1"]);
    expect(cardsIn(island("project", "vibe-field"))).toEqual(["Page 1", "Page 2"]);
    const favoriteCard = island("favorites")?.querySelector(".vf-apps-tile");
    expect(favoriteCard?.getAttribute("data-size")).toBe("small");
    expect(favoriteCard?.querySelector(".vf-shelf-star"), "Favorites' head says it").toBeNull();
    const inProject = island("project", "vibe-field")?.querySelector(".vf-apps-tile");
    expect(inProject?.getAttribute("data-size")).toBe("row");
    expect(inProject?.querySelector(".vf-shelf-star")?.getAttribute("aria-label")).toBe(
      SHELF_WORDS.favorite,
    );
    for (const seal of container?.querySelectorAll(".vf-apps-well .vf-shelf-seal") ?? []) {
      expect(seal.querySelector(".vf-shelf-seal__mark"), "the agent's own mark").not.toBeNull();
    }
    // Favorites' head wears the star, Recent is absent with nothing opened
    expect(
      island("favorites")?.querySelector(".vf-shelf-island__head .vf-favorite-star"),
    ).not.toBeNull();
    expect(island("recent")).toBeUndefined();
  });

  it("wears the globe on a public page and nothing on a private one; a page the catalog cannot name wears `document` on its seal", async () => {
    const { provider: _p, kind: _k, ...nameless } = page(3);
    await mount([{ ...page(1), public: true } as IndexApp, page(2), nameless]);
    const cardOf = (title: string) =>
      [...(container?.querySelectorAll(".vf-apps-tile") ?? [])].find(
        (one) => one.querySelector("strong")?.textContent === title,
      );
    expect(cardOf("Page 1")?.querySelector(".vf-shelf-globe")?.getAttribute("aria-label")).toBe(
      SHELF_WORDS.public,
    );
    expect(cardOf("Page 2")?.querySelector(".vf-shelf-globe")).toBeNull();
    expect(cardOf("Page 3")?.querySelector(".vf-shelf-seal__mark")).toBeNull();
    expect(cardOf("Page 3")?.querySelector(".vf-shelf-seal svg")).not.toBeNull();
  });

  it("puts what was opened last in Recent, newest first, with its project as the fact line", async () => {
    await mount([page(1, { openedAt: hoursAgo(5) }), page(2, { openedAt: hoursAgo(1) })]);
    expect(cardsIn(island("recent"))).toEqual(["Page 2", "Page 1"]);
    expect(island("recent")?.querySelector(".vf-shelf-island__count")?.textContent).toBe(
      SHELF_WORDS.recentCount,
    );
    expect(island("recent")?.querySelector(".vf-apps-tile small")?.textContent).toBe("vibe-field");
  });

  it("stands the apps of the artifact doors as icons under No project: a live server's dot, the globe, a press that reveals; past two rows the expand", async () => {
    answers["artifact.reveal"] = () => ({ opened: true });
    const catalog = Array.from({ length: 14 }, (_, index) =>
      view(index + 1, {
        ...(index === 0 ? { kind: "proxy" as const } : {}),
        ...(index === 1 ? { public: true as const } : {}),
      }),
    );
    const { projectKey: _project, ink: _ink, ...loosePage } = page(1);
    await mount([loosePage], catalog);
    const loose = island("loose");
    expect(loose?.querySelector("h3")?.textContent).toBe(SHELF_WORDS.loose);
    expect(iconsIn(loose)).toHaveLength(14);
    expect(loose?.querySelector(".vf-shelf-island__count")?.textContent).toBe("14 apps · 1 page");
    expect(
      loose?.querySelectorAll(".vf-shelf-app__live"),
      "a live server, never a folder",
    ).toHaveLength(1);
    expect(loose?.querySelectorAll(".vf-shelf-app .vf-shelf-globe")).toHaveLength(1);
    // no picture dealt yet: §2.9's fallback squircle with the initial
    expect(loose?.querySelector(".vf-shelf-app__icon .vf-apps-icon")?.textContent).toBe("A");
    await act(async () => {
      loose?.querySelector<HTMLButtonElement>(".vf-shelf-app__open")?.click();
    });
    await settle();
    expect(asked).toEqual([
      { method: "artifact.reveal", params: { artifactKey: catalog[0]?.artifactKey } },
    ]);
    // two rows of six stand; the rest wait behind the expand, which says how many
    expect(loose?.hasAttribute("data-folded")).toBe(true);
    expect(loose?.querySelectorAll(".vf-shelf-app[data-more]")).toHaveLength(2);
    const expand = loose?.querySelector<HTMLButtonElement>(".vf-shelf-island__expand");
    expect(expand?.getAttribute("aria-label")).toBe(shelfShowAll(14));
    expect(expand?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => expand?.click());
    expect(loose?.hasAttribute("data-folded")).toBe(false);
    expect(loose?.hasAttribute("data-rose")).toBe(true);
    expect(expand?.getAttribute("aria-label")).toBe(SHELF_WORDS.showFewer);
    await act(async () => expand?.click());
    expect(loose?.hasAttribute("data-folded")).toBe(true);
  });

  it("draws no expand on an island of twelve apps or fewer", async () => {
    await mount(
      [],
      Array.from({ length: 12 }, (_, index) => view(index + 1)),
    );
    expect(island("loose")?.querySelector(".vf-shelf-island__expand")).toBeNull();
  });

  it("puts a starred app in Favorites and an opened one in Recent, as the door joined them", async () => {
    await mount(
      [],
      [
        view(1, { title: "Trip Planner", kept: true }),
        view(2, { title: "Kyoto Map", openedAt: hoursAgo(0.5) }),
      ],
    );
    expect(iconsIn(island("favorites"))).toEqual(["Trip Planner"]);
    expect(iconsIn(island("recent"))).toEqual(["Kyoto Map"]);
    expect(iconsIn(island("loose"))).toEqual(["Trip Planner", "Kyoto Map"]);
  });

  it("says why an app with nothing to open opened nothing, and asks nothing", async () => {
    const away = view(1, {
      title: "Night Sky",
      originOnline: false,
      originDeviceName: "Office Mac",
      availability: "offline",
      openable: false,
    });
    await mount([], [away]);
    await act(async () => {
      island("loose")?.querySelector<HTMLButtonElement>(".vf-shelf-app__open")?.click();
    });
    expect(asked).toEqual([]);
    expect(container?.querySelector('[role="alert"]')?.textContent).toContain(
      shelfAppClosedWords(away),
    );
  });

  it("stars an app from its menu by target, once at the home; the answer stands until a newer list, and Esc closes the menu", async () => {
    answers["artifact.mark"] = (params) => ({ target: params.target, kept: params.kept });
    const one = view(1, { title: "Trip Planner" });
    await mount([], [one]);
    const opener = island("loose")?.querySelector<HTMLButtonElement>(".vf-shelf-app__open");
    expect(opener?.getAttribute("aria-haspopup")).toBe("menu");
    await act(async () => {
      opener?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    const menu = container?.querySelector<HTMLElement>(".vf-shelf-app__menu");
    expect(menu?.getAttribute("role")).toBe("menu");
    expect(menu?.querySelector('[role="menuitem"]')?.textContent).toBe(SHELF_WORDS.addFavorite);
    await act(async () => {
      menu?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container?.querySelector(".vf-shelf-app__menu"), "Esc closes it").toBeNull();
    await act(async () => {
      opener?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('.vf-shelf-app__menu [role="menuitem"]')?.click();
    });
    await settle();
    expect(asked).toEqual([
      {
        method: "artifact.mark",
        params: { target: { kind: "app", artifactId: one.artifactId }, kept: true },
      },
    ]);
    expect(
      iconsIn(island("favorites")),
      "the home's answer, over the list it was answered over",
    ).toEqual(["Trip Planner"]);
    // a newer list is the truth from then on: here it says the star is gone
    await remount([], [{ ...one }]);
    expect(island("favorites")).toBeUndefined();
  });

  /** Open an app's menu, as a secondary click does, and answer its rows' names. */
  const menuOf = async (title: string): Promise<string[]> => {
    const opener = [
      ...(container?.querySelectorAll<HTMLButtonElement>(".vf-shelf-app__open") ?? []),
    ].find((one) => one.querySelector(".vf-shelf-app__name")?.textContent === title);
    await act(async () => {
      opener?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    return [...(container?.querySelectorAll('.vf-shelf-app__menu [role="menuitem"]') ?? [])].map(
      (row) => row.textContent ?? "",
    );
  };
  const menuRow = (name: string): HTMLButtonElement | undefined =>
    [
      ...(container?.querySelectorAll<HTMLButtonElement>('.vf-shelf-app__menu [role="menuitem"]') ??
        []),
    ].find((row) => row.textContent === name);

  it("AP-3: holds the Hub's acts in an app's menu — Copy URL, and Rename… and Remove for an app this desktop published", async () => {
    await mount(
      [],
      [view(1, { title: "Mine" }), view(2, { title: "Theirs", editable: false, url: undefined })],
    );
    expect(await menuOf("Mine")).toEqual([
      SHELF_WORDS.addFavorite,
      SHELF_WORDS.copyUrl,
      SHELF_WORDS.rename,
      SHELF_WORDS.remove,
    ]);
    // the arrows move between the rows, from the first
    const menu = container?.querySelector<HTMLElement>(".vf-shelf-app__menu");
    expect(document.activeElement?.textContent).toBe(SHELF_WORDS.addFavorite);
    await act(async () => {
      menu?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.activeElement?.textContent).toBe(SHELF_WORDS.copyUrl);
    await act(async () => {
      menu?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      menu?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(document.activeElement?.textContent, "and wrap").toBe(SHELF_WORDS.remove);
    await act(async () => {
      menu?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    // another desktop's app with no address: the star alone
    expect(await menuOf("Theirs")).toEqual([SHELF_WORDS.addFavorite]);
  });

  it("AP-3: renames an app from its menu's field, and removes one on a second press, each once at its desktop", async () => {
    answers["artifact.update"] = () => ({});
    answers["artifact.unpublish"] = () => ({ removed: true });
    const one = view(1, { title: "Mine" });
    await mount([], [one]);
    await menuOf("Mine");
    await act(async () => menuRow(SHELF_WORDS.rename)?.click());
    const field = container?.querySelector<HTMLInputElement>(".vf-shelf-app__rename input");
    expect(field?.value).toBe("Mine");
    expect(document.activeElement).toBe(field);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(field, "Trip Planner");
      field?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container
        ?.querySelector(".vf-shelf-app__rename")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(container?.querySelector(".vf-shelf-app__menu"), "the menu closes").toBeNull();
    await menuOf("Mine");
    await act(async () => menuRow(SHELF_WORDS.remove)?.click());
    expect(menuRow(SHELF_WORDS.confirmRemove), "a first press arms it").toBeDefined();
    await act(async () => menuRow(SHELF_WORDS.confirmRemove)?.click());
    await settle();
    expect(asked).toEqual([
      { method: "artifact.update", params: { artifactId: one.artifactId, title: "Trip Planner" } },
      { method: "artifact.unpublish", params: { artifactId: one.artifactId } },
    ]);
  });

  it("AP-3: says a failed removal in the Hub's words", async () => {
    answers["artifact.unpublish"] = () => {
      throw { kind: "NOT_FOUND" };
    };
    await mount([], [view(1, { title: "Mine" })]);
    await menuOf("Mine");
    await act(async () => menuRow(SHELF_WORDS.remove)?.click());
    await act(async () => menuRow(SHELF_WORDS.confirmRemove)?.click());
    await settle();
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "That app no longer exists.",
    );
  });

  it("AP-3: copies an app's address through the window's copy door — a card dealt, the row says Copied, the page's clipboard untouched (item 111)", async () => {
    const copyText = vi.fn(async (_text: string) => undefined);
    setHost({ logger: {}, diagnostics: { copyText } } as unknown as FieldHost);
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      const one = view(1, { title: "Mine" });
      await mount([], [one]);
      await menuOf("Mine");
      await act(async () => {
        menuRow(SHELF_WORDS.copyUrl)?.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(copyText).toHaveBeenCalledWith(one.url);
      expect(writeText).not.toHaveBeenCalled();
      const dealt = cardsStore.snapshot().cards.filter((card) => card.origin.place === "Apps");
      expect(dealt.length, "a card, from the Apps shelf").toBeGreaterThan(0);
      expect(menuRow("Copied")).toBeDefined();
    } finally {
      setHost(null as unknown as FieldHost);
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("AP-3: dims an app whose desktop is away", async () => {
    await mount([], [view(1, { availability: "offline", originOnline: false, openable: false })]);
    expect(container?.querySelector(".vf-shelf-app")?.hasAttribute("data-muted")).toBe(true);
  });

  it("says a refused star in Favorites' words", async () => {
    answers["artifact.mark"] = () => {
      throw { kind: "RESOURCE_EXHAUSTED" };
    };
    await mount([], [view(1, { title: "Trip Planner" })]);
    const opener = island("loose")?.querySelector<HTMLButtonElement>(".vf-shelf-app__open");
    await act(async () => {
      opener?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('.vf-shelf-app__menu [role="menuitem"]')?.click();
    });
    await settle();
    expect(container?.querySelector('[role="alert"]')?.textContent).toContain(
      shelfAppErrorWords({ kind: "RESOURCE_EXHAUSTED" }, "add", "Trip Planner"),
    );
  });

  it("narrows the apps by the same search the door answers the pages with", async () => {
    vi.useFakeTimers();
    try {
      await mount([page(1)], [view(1, { title: "Trip Planner" }), view(2, { title: "Kyoto Map" })]);
      const field = container?.querySelector<HTMLInputElement>('input[type="search"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      await act(async () => {
        setter?.call(field, "trip");
        field?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => vi.advanceTimersByTime(MADE_APPS_SEARCH_DEBOUNCE_MS));
      await settle();
      expect(iconsIn(container ?? undefined)).toEqual(["Trip Planner"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("an app's row as the shelf reads it (AP-3; the lead's ruling 1, R1)", () => {
  it("is an icon named by its target, under no project, its star and last open the door's join", () => {
    const open = () => undefined;
    const app = shelfAppOf(view(3, { kept: true, openedAt: 77 }), open, "blob:picture");
    expect(app).toMatchObject({
      key: `app:${STUDIO}:01J9ZZZZZZZZZZZZZZZZZZZZ03`,
      title: "App 3",
      favorite: true,
      openedAt: 77,
      live: false,
      public: false,
      picture: "blob:picture",
      target: { kind: "app", artifactId: "01J9ZZZZZZZZZZZZZZZZZZZZ03" },
    });
    expect(app.projectKey).toBeUndefined();
  });

  // PB-1 (2026-12-04; AP-D5 (a)) — a published app names the session that last published it, and its door joins that
  // session's project: the app stands on the project's island, its icons before the island's pages
  it("stands a published app on its session's project, with that project's pages; one with no project under No project", () => {
    const projects = new Map([
      [VIBE.key, VIBE.name],
      [KYOTO.key, KYOTO.name],
    ]);
    const trips = shelfAppOf(
      view(1, {
        published: {
          version: 2,
          versions: 2,
          by: "agent",
          sessionId: "ses-1",
          projectKey: KYOTO.key,
          ink: KYOTO.ink,
        },
      }),
      () => undefined,
    );
    expect(trips).toMatchObject({ projectKey: KYOTO.key, ink: KYOTO.ink });
    // published before the field: the row names no session, so its door joined no project
    const before = shelfAppOf(
      view(2, { published: { version: 1, versions: 1, by: "agent" } }),
      () => undefined,
    );
    expect(before.projectKey).toBeUndefined();
    expect(before.ink).toBeUndefined();
    // an ink with no project is not a project's
    expect(
      shelfAppOf(
        view(4, { published: { version: 1, versions: 1, by: "agent", ink: 3 } }),
        () => undefined,
      ).ink,
    ).toBeUndefined();
    const islands = shelfIslands({
      pages: [page(5, { projectKey: KYOTO.key, ink: KYOTO.ink })],
      apps: [trips, before, shelfAppOf(view(3), () => undefined)],
      projects,
      favoriteOf: () => false,
    });
    expect(islands.map((one) => [one.title, one.apps.map((app) => app.title), one.count])).toEqual([
      ["kyoto-trip", ["App 1"], "1 app · 1 page"],
      ["No project", ["App 2", "App 3"], "2 apps"],
    ]);
    expect(islands[0]?.ink).toBe(KYOTO.ink);
    expect(islands[0]?.pages.map((one) => one.title)).toEqual(["Page 5"]);
  });

  it("wears the live dot for a live server serving now, never for a folder or a server that is not", () => {
    expect(shelfAppOf(view(1, { kind: "proxy" }), () => undefined).live).toBe(true);
    expect(
      shelfAppOf(view(1, { kind: "proxy", availability: "starting" }), () => undefined).live,
    ).toBe(false);
    expect(shelfAppOf(view(1), () => undefined).live).toBe(false);
  });

  it("reads PB-2's public tolerantly: only `true` wears the globe", () => {
    expect(shelfAppOf(view(1, { public: true }), () => undefined).public).toBe(true);
    expect(
      shelfAppOf({ ...view(1), public: "yes" } as unknown as ArtifactView, () => undefined).public,
    ).toBe(false);
  });

  it("says a closed app's reason and a failed act in the shelf's words", () => {
    const away = {
      title: "Night Sky",
      availability: "offline" as const,
      originDeviceName: "Office Mac",
      originOnline: false,
    };
    expect(shelfAppClosedWords(away)).toBe(
      "Night Sky is on Office Mac, which isn't reachable right now.",
    );
    expect(shelfAppClosedWords({ ...away, originOnline: true, availability: "starting" })).toBe(
      "Night Sky is still starting. Try again in a moment.",
    );
    expect(shelfAppErrorWords({ kind: "NOT_FOUND" }, "open", "Usage")).toBe(
      "Usage is no longer in Apps.",
    );
    expect(shelfAppErrorWords({}, "remove", "Usage")).toBe(
      "Couldn't remove Usage from Favorites. Try again.",
    );
  });
});

// ── AP-7c: an app and a page, by their declared kind ─────────────────────────────────────────────

/** A row its publish declared a page (`published.kind: "page"`), naming its session's project when given one. */
function pageView(
  index: number,
  over: Partial<ArtifactView> & { readonly public?: true } = {},
  project?: { key: string; ink: number },
): ArtifactView {
  return view(index, {
    title: `Published ${index}`,
    published: {
      version: 1,
      versions: 1,
      by: "agent",
      kind: "page",
      pageId: hex64(index + 50),
      sessionId: `ses-p${index}`,
      ...(project !== undefined ? { projectKey: project.key, ink: project.ink } : {}),
    },
    ...over,
  });
}

/** A URL page's row: a `link` row, its site and no address of VibeField's, openable on every device. */
function linkView(
  index: number,
  link: string,
  project?: { key: string; ink: number },
): ArtifactView {
  const { url: _served, ...row } = pageView(index, { title: `Site ${index}` }, project);
  return { ...row, kind: "link", link };
}

describe("AP-7c — one rule says what a thing is, by its declared kind", () => {
  it("makes every row of History's fold a page, an artifact row a page only when its publish declared one, and the rest apps", () => {
    expect(shelfKindOf({ door: "index.apps", row: page(1) })).toBe("page");
    expect(shelfKindOf({ door: "artifact", row: pageView(1) })).toBe("page");
    // a URL page is a page and only that, even when its published facts could not be read
    const { published: _lost, ...site } = linkView(2, "https://example.com/");
    expect(shelfKindOf({ door: "artifact", row: site })).toBe("page");
    // a published app (kind "app", or none: everything published before the field was one), and the Hub's serves
    expect(
      shelfKindOf({
        door: "artifact",
        row: view(3, { published: { version: 1, versions: 1, by: "agent", kind: "app" } }),
      }),
    ).toBe("app");
    expect(
      shelfKindOf({
        door: "artifact",
        row: view(4, { published: { version: 1, versions: 1, by: "agent" } }),
      }),
    ).toBe("app");
    expect(shelfKindOf({ door: "artifact", row: view(5) })).toBe("app");
    expect(shelfKindOf({ door: "artifact", row: view(6, { kind: "proxy" }) })).toBe("app");
  });

  it("reads a published page: its project, its page target, its star and open, its still — and a URL page's site", () => {
    const open = () => undefined;
    const kept = shelfPublishedPageOf(
      pageView(1, { kept: true, openedAt: 70, thumbnailUrl: "https://studio/thumb.jpg" }, KYOTO),
      open,
    );
    expect(kept).toMatchObject({
      from: "published",
      key: `page:${STUDIO}:01J9ZZZZZZZZZZZZZZZZZZZZ01`,
      title: "Published 1",
      projectKey: KYOTO.key,
      ink: KYOTO.ink,
      favorite: true,
      openedAt: 70,
      picture: "https://studio/thumb.jpg",
      target: { kind: "page", appId: hex64(51) },
      muted: false,
    });
    expect(kept.link).toBeUndefined();
    const site = shelfPublishedPageOf(linkView(2, "https://temples.example.jp/hours"), open);
    expect(site.link).toEqual({
      url: "https://temples.example.jp/hours",
      host: "temples.example.jp",
    });
    expect(site.picture, "a URL page shows its site, never a still").toBeUndefined();
    expect(site.projectKey).toBeUndefined();
    // a page id that could not be read takes no star
    const lost = pageView(3);
    const { pageId: _gone, ...facts } = lost.published ?? { version: 1, versions: 1, by: "agent" };
    expect(shelfPublishedPageOf({ ...lost, published: facts }, open).target).toBeUndefined();
  });

  it("says where a published page's press goes: its site, its desktop at rest, or one word when it cannot open now", () => {
    const of = (row: ArtifactView) => shelfPublishedPageStateOf(shelfPublishedPageOf(row, () => 0));
    expect(of(linkView(1, "https://example.com/a")).link?.host).toBe("example.com");
    expect(of(pageView(2))).toMatchObject({ tone: "muted", word: null, opens: true });
    const away = of(
      pageView(3, { originOnline: false, availability: "offline", originDeviceName: "Office Mac" }),
    );
    expect(away).toMatchObject({ word: "not answering", opens: false });
    expect(away.why?.title).toBe("Published 3 is on Office Mac, which isn't reachable right now.");
    expect(of(pageView(4, { availability: "starting" })).word).toBe("starting");
    expect(of(pageView(5, { availability: "error" }))).toMatchObject({
      tone: "error",
      word: "failed",
    });
    expect(of(pageView(6, { openable: false })).word).toBe("can't open");
  });

  it("stands a published page among History's pages on its project's island, after the island's apps, and one with none on No project", () => {
    const projects = new Map([
      [VIBE.key, VIBE.name],
      [KYOTO.key, KYOTO.name],
    ]);
    const islands = shelfIslands({
      pages: [page(5, { projectKey: KYOTO.key, ink: KYOTO.ink })],
      apps: [shelfApp(1, { projectKey: KYOTO.key, ink: KYOTO.ink, at: hoursAgo(9) })],
      projects,
      favoriteOf: () => false,
      published: [
        shelfPublishedPageOf(pageView(2, { updatedAt: hoursAgo(1) }, KYOTO), () => 0),
        shelfPublishedPageOf(linkView(3, "https://example.com/"), () => 0),
      ],
    });
    expect(
      islands.map((one) => [
        one.title,
        one.apps.map((app) => app.title),
        one.pages.map((it) => it.title),
        one.count,
      ]),
    ).toEqual([
      ["kyoto-trip", ["App 1"], ["Published 2", "Page 5"], "1 app · 2 pages"],
      ["No project", [], ["Site 3"], "1 page"],
    ]);
  });

  it("draws a published page and a URL page as CARDS, never icons, and opens each through the reveal", async () => {
    answers["artifact.reveal"] = () => ({ opened: true });
    const kept = pageView(1, {}, VIBE);
    const site = linkView(2, "https://temples.example.jp/hours");
    await mount([page(3)], [kept, site, view(4, { title: "Trip Planner" })]);
    expect(iconsIn(container ?? undefined)).toEqual(["Trip Planner"]);
    expect(cardsIn(island("project", "vibe-field"))).toEqual(["Published 1", "Page 3"]);
    expect(cardsIn(island("loose"))).toEqual(["Site 2"]);
    // the URL page's card: no preview and no squircle, its site's host on its face and in its third line
    const card = island("loose")?.querySelector(".vf-apps-tile");
    expect(card?.querySelector(".vf-apps-well img")).toBeNull();
    expect(card?.querySelector(".vf-apps-icon")).toBeNull();
    expect(card?.querySelector(".vf-apps-site__host")?.textContent).toBe("temples.example.jp");
    expect(card?.querySelector('.vf-apps-status[data-link="true"]')?.textContent).toContain(
      "temples.example.jp",
    );
    // its menu: the star alone (no Versions, no Install), and no page anywhere says Install
    const rows = [...(card?.querySelectorAll(".vf-apps-menu button, .vf-apps-menu a") ?? [])].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual([SHELF_WORDS.addFavorite]);
    expect(container?.textContent).not.toMatch(/install/iu);
    await act(async () => card?.querySelector<HTMLButtonElement>(".vf-apps-tile__open")?.click());
    await act(async () =>
      island("project", "vibe-field")
        ?.querySelector<HTMLButtonElement>(".vf-apps-tile__open")
        ?.click(),
    );
    await settle();
    expect(asked).toEqual([
      { method: "artifact.reveal", params: { artifactKey: site.artifactKey } },
      { method: "artifact.reveal", params: { artifactKey: kept.artifactKey } },
    ]);
  });

  it("stars a published page by its page target, once at the home", async () => {
    answers["artifact.mark"] = (params) => ({
      target: params["target"],
      kept: params["kept"] === true,
    });
    const one = pageView(1, { title: "Tide Tables" });
    await mount([], [one]);
    const card = island("loose")?.querySelector(".vf-apps-tile");
    await act(async () => card?.querySelector<HTMLButtonElement>(".vf-apps-menu button")?.click());
    await settle();
    expect(asked).toEqual([
      {
        method: "artifact.mark",
        params: { target: { kind: "page", appId: hex64(51) }, kept: true },
      },
    ]);
    expect(cardsIn(island("favorites")), "the home's answer stands").toEqual(["Tide Tables"]);
  });

  it("says a published page's press that cannot open in an app's words, and asks nothing", async () => {
    await mount(
      [],
      [pageView(1, { openable: false, originOnline: false, availability: "offline" })],
    );
    await act(async () =>
      container?.querySelector<HTMLButtonElement>(".vf-apps-tile__open")?.click(),
    );
    expect(asked).toEqual([]);
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Published 1 is on studio, which isn't reachable right now.",
    );
  });

  // PB-8b (2026-12-04; AP-D4 (a)) — a published page names the agent that published it, in a History page's own word,
  // so the one seal reading serves both; a person's publish names none
  it("seals a published page with its publishing agent's mark by the one seal reading, and a person's with `document`", async () => {
    const maker = AGENT?.id;
    const byAgent = pageView(1, {
      title: "Tide Tables",
      published: {
        version: 1,
        versions: 1,
        by: "agent",
        kind: "page",
        pageId: hex64(51),
        ...(maker !== undefined ? { provider: maker } : {}),
      },
    });
    const byPerson = pageView(2, {
      title: "Shopping List",
      published: { version: 1, versions: 1, by: "person", kind: "page", pageId: hex64(52) },
    });
    expect(shelfPublishedPageOf(byAgent, () => 0).maker).toBe(maker);
    expect(shelfPublishedPageOf(byPerson, () => 0).maker).toBeUndefined();
    // a maker the catalog does not name is none, as on a History page
    const stranger = pageView(3, {
      published: { version: 1, versions: 1, by: "agent", kind: "page", provider: "nobody-we-know" },
    });
    expect(shelfPublishedPageOf(stranger, () => 0).maker).toBeUndefined();
    await mount([], [byAgent, byPerson]);
    const cardOf = (title: string) =>
      [...(container?.querySelectorAll(".vf-apps-tile") ?? [])].find(
        (one) => one.querySelector("strong")?.textContent === title,
      );
    expect(
      cardOf("Tide Tables")?.querySelector(".vf-shelf-seal__mark"),
      "its agent's mark",
    ).not.toBeNull();
    expect(cardOf("Shopping List")?.querySelector(".vf-shelf-seal__mark")).toBeNull();
    expect(
      cardOf("Shopping List")?.querySelector(".vf-shelf-seal svg"),
      "`document`",
    ).not.toBeNull();
  });

  it("reads the contract fixtures by the one rule: the declared pages and every History row are pages, the rest apps; and the pages' seals name their maker", () => {
    const fixture = (name: string): unknown =>
      JSON.parse(readFileSync(join(PACKAGE_ROOT, "../contracts/fixtures", name), "utf8"));
    const viewOf = (name: string) => ArtifactView.parse(fixture(name));
    const kinds = Object.fromEntries(
      [
        "artifact-view.published-page.json",
        "artifact-view.link-page.json",
        "artifact-view.published-app.json",
        "artifact-view.valid.json",
      ].map((name) => [name, shelfKindOf({ door: "artifact", row: viewOf(name) })]),
    );
    expect(kinds).toEqual({
      "artifact-view.published-page.json": "page",
      "artifact-view.link-page.json": "page",
      "artifact-view.published-app.json": "app",
      "artifact-view.valid.json": "app",
    });
    const history = IndexAppsResult.parse(fixture("index-apps.page-source.json")).rows;
    expect(history.length).toBeGreaterThan(0);
    for (const row of history)
      expect(shelfKindOf({ door: "index.apps", row }), row.title).toBe("page");
    // the two pages carry their maker (PB-8b): the seal names the agent the catalog names, the word a History page
    // of the same agent wears
    for (const name of ["artifact-view.published-page.json", "artifact-view.link-page.json"]) {
      const view = viewOf(name);
      const maker = shelfPublishedPageOf(view, () => 0).maker;
      expect(maker, name).toBe(view.published?.provider);
      expect(
        maker === undefined ? undefined : AGENT_CATALOG_READERS.entry(maker),
        name,
      ).toBeDefined();
      const sameAgent = history.find((row) => row.provider === view.published?.provider);
      expect(sameAgent === undefined ? undefined : shelfMakerId(sameAgent), name).toBe(maker);
    }
  });

  it("draws History's URL page (pageSource url) with its site on its face, whatever its availability says", async () => {
    const link = "https://claude.ai/public/artifacts/7d0c";
    await mount([
      page(1, { availability: "unknown", openable: false, hostedUrl: link, pageSource: "url" }),
    ]);
    const card = container?.querySelector(".vf-apps-tile");
    expect(card?.querySelector(".vf-apps-site__host")?.textContent).toBe("claude.ai");
    expect(card?.querySelector(".vf-apps-icon")).toBeNull();
  });
});

// ── 3. the stylesheet ───────────────────────────────────────────────────────────────────────────

const rule = (selector: string): string => {
  const at = CSS.indexOf(`\n${selector} {`);
  return at < 0 ? "" : CSS.slice(at, CSS.indexOf("\n}", at));
};

describe("the islands' form (apps-shelf.css; tokens only)", () => {
  it("draws an island at corners 24, padded 14 16 16, on its tokens, its head 28 tall with the name at 17/650", () => {
    const one = rule(".vf-shelf-island");
    expect(one).toContain("border-radius: 24px;");
    expect(one).toContain("padding: 14px 16px 16px;");
    expect(one).toContain("background: var(--vf-shelf-island);");
    expect(one).toContain("0 0 0 0.5px var(--vf-shelf-island-ring)");
    expect(one).toContain("var(--vf-shelf-island-shadow)");
    expect(rule(".vf-shelf-island__head")).toContain("height: 28px;");
    const name = rule(".vf-shelf-island__head h3");
    expect(name).toContain("font-size: 17px;");
    expect(name).toContain("font-weight: 650;");
    expect(rule(".vf-shelf")).toContain("gap: 12px;");
  });

  it("lays the apps six across, 14 between rows, the icon at 60 on iOS's corner, the name at 11/13", () => {
    const grid = rule(".vf-shelf-apps");
    expect(grid).toContain("grid-template-columns: repeat(6, minmax(0, 1fr));");
    expect(grid).toContain("row-gap: 14px;");
    expect(SHELF.COLUMNS * SHELF.FOLD_ROWS).toBe(12);
    const icon = rule(".vf-shelf-app__icon");
    expect(icon).toContain("width: 60px;");
    expect(icon).toContain("border-radius: 22.5%;");
    expect(rule(".vf-shelf-app__name")).toContain("font-size: 11px;");
    expect(rule(".vf-shelf-app__name")).toContain("line-height: 13px;");
    expect(rule(".vf-shelf-island[data-folded] .vf-shelf-app[data-more]")).toContain(
      "display: none;",
    );
  });

  it("rows the cards 12 apart, snapping, and fades them over 64 at the right and 48 at the left", () => {
    const row = rule(".vf-shelf-row");
    expect(row).toContain("gap: 12px;");
    expect(row).toContain("scroll-snap-type: x mandatory;");
    expect(rule(".vf-shelf-row[data-fade-right]")).toContain("calc(100% - 64px)");
    expect(rule(".vf-shelf-row[data-fade-left]")).toContain("48px");
    expect(SHELF.CARD_WIDTH).toBe(216);
    expect(SHELF.CARD_WIDTH_SMALL).toBe(140);
  });

  it("cuts the seal (28, −5°), the globe (26, −8°) and the star's disc (24) from the sticker's paper and the shelf's tokens", () => {
    const seal = rule(".vf-shelf-seal");
    expect(seal).toContain("width: 28px;");
    expect(seal).toContain("transform: rotate(-5deg);");
    expect(seal).toContain("background: var(--vf-sticker-edge);");
    const globe = rule(".vf-shelf-globe");
    expect(globe).toContain("width: 26px;");
    expect(globe).toContain("transform: rotate(-8deg);");
    expect(globe).toContain("color: var(--vf-public);");
    const star = rule(".vf-shelf-star");
    expect(star).toContain("width: 24px;");
    expect(star).toContain("background: var(--vf-shelf-star-disc);");
  });

  it("holds the rise still under reduced motion (M6)", () => {
    const reduced = CSS.slice(CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.vf-shelf-app\[data-more\] \{\s*animation: none;/u);
  });

  it("names no colour but a mask's opaque stop, and owns only its own selectors (.vf-shelf-*, a card's size)", () => {
    const COLOUR_LITERAL = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(|:\s*white\b/i;
    // the rules alone: a comment may say "white by day"
    const RULES = CSS.replace(/\/\*[\s\S]*?\*\//gu, "");
    const offending = RULES.split("\n").filter((line) => COLOUR_LITERAL.test(line));
    expect(offending).toEqual([]);
    for (const line of RULES.split("\n").filter((one) => /\bblack\b/u.test(one)))
      expect(line, "black is only a mask's stop").toMatch(/mask-image|^\s+black /u);
    expect(CSS).not.toContain(".vf-artifact");
    const selectors = [...CSS.matchAll(/^([^\s@/*}][^{]*)\{/gmu)].map(
      (match) => match[1]?.trim() ?? "",
    );
    for (const selector of selectors) expect(selector, selector).toMatch(/\.vf-shelf/u);
  });
});
