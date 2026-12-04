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
 * Every door is a FAKE: fieldd's handlers are MA-3e's and A3's own record (`openedAt`) is fieldd's tests'.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  type IndexApp,
  type IndexAppsResult,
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
  shelfCount,
  shelfIslands,
  shelfMakerId,
  shelfPagePublic,
  shelfRowFade,
  shelfShowAll,
} from "../src/frame/apps/shelf";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSS = readFileSync(join(PACKAGE_ROOT, "src/frame/apps/apps-shelf.css"), "utf8");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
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
    async request(method): Promise<unknown> {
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

async function mount(rows: IndexApp[], apps: readonly ShelfApp[] = []): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<MadeApps client={client(rows)} now={NOW} locale="en-US" apps={apps} />);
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

  it("stands the apps a port hands it as icons: the live dot, the globe, a press that opens; past two rows the expand", async () => {
    const opened = vi.fn();
    const apps = Array.from({ length: 14 }, (_, index) =>
      shelfApp(index + 1, {
        live: index === 0,
        public: index === 1,
        ...(index === 0 ? { open: opened } : {}),
      }),
    );
    await mount([page(1)], apps);
    const project = island("project", "vibe-field");
    expect(iconsIn(project)).toHaveLength(14);
    expect(project?.querySelector(".vf-shelf-island__count")?.textContent).toBe("14 apps · 1 page");
    expect(project?.querySelectorAll(".vf-shelf-app__live")).toHaveLength(1);
    expect(project?.querySelectorAll(".vf-shelf-app .vf-shelf-globe")).toHaveLength(1);
    // no picture dealt yet: §2.9's fallback squircle with the initial
    expect(project?.querySelector(".vf-shelf-app__icon .vf-apps-icon")?.textContent).toBe("A");
    await act(async () => {
      project?.querySelector<HTMLButtonElement>(".vf-shelf-app__open")?.click();
    });
    expect(opened).toHaveBeenCalledTimes(1);
    // two rows of six stand; the rest wait behind the expand, which says how many
    expect(project?.hasAttribute("data-folded")).toBe(true);
    expect(project?.querySelectorAll(".vf-shelf-app[data-more]")).toHaveLength(2);
    const expand = project?.querySelector<HTMLButtonElement>(".vf-shelf-island__expand");
    expect(expand?.getAttribute("aria-label")).toBe(shelfShowAll(14));
    expect(expand?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => expand?.click());
    expect(project?.hasAttribute("data-folded")).toBe(false);
    expect(project?.hasAttribute("data-rose")).toBe(true);
    expect(expand?.getAttribute("aria-label")).toBe(SHELF_WORDS.showFewer);
    await act(async () => expand?.click());
    expect(project?.hasAttribute("data-folded")).toBe(true);
  });

  it("draws no expand on an island of twelve apps or fewer", async () => {
    await mount(
      [],
      Array.from({ length: 12 }, (_, index) => shelfApp(index + 1)),
    );
    expect(island("project", "vibe-field")?.querySelector(".vf-shelf-island__expand")).toBeNull();
  });

  it("narrows the apps a port hands in by the same search the door answers the pages with", async () => {
    vi.useFakeTimers();
    try {
      await mount(
        [page(1)],
        [shelfApp(1, { title: "Trip Planner" }), shelfApp(2, { title: "Kyoto Map" })],
      );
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
