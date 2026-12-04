import {
  AGENT_CATALOG,
  type ArtifactView,
  type IndexApp,
  type IndexAppsResult,
  type IndexAppsSource,
  indexAppPageSource,
  type ProjectListResult,
  type ProjectSummary,
} from "@vibefield/contracts";
import { projectInkHex } from "@vibefield/design-kit";
import { type ReactElement, useMemo, useState } from "react";
import { LiveApps } from "./LiveApps";
import { MadeApps } from "./MadeApps";
import type { MadeAppsClient } from "./made-apps";
import { SessionStackView } from "./SessionStack";
import { type StackThing, stackThings } from "./session-stack";
import { type ShelfApp, shelfPublishedPageOf } from "./shelf";

// THE CATALOG'S ADAPTER for the Apps shelf's islands (docs/UI_SYSTEM.md "Catalog fidelity"; A3,
// 2026-12-03): the SHIPPING `MadeApps` over a fixture client per state, and the apps port fed fixture
// apps. Only what a host supplies is replaced — the client's answers, the clock, the image transport
// (the catalog has no tailnet, so its stills are pictures it draws itself, as the hand's plates draw
// theirs) and the apps a later door hands the shelf. The markup, the interaction state, the
// accessibility and the CSS are the product's. Its states: many (Favorites, Recent, three projects, one
// past the two-row fold, and No project), few, none, night (many, in the night look), a library still
// reading, the pages a desktop cannot write out yet (MA-4's witness; since MA-3f, one on an older
// build), and a Mac that is not connected (MA-D16, 2026-11-24): the connect row, this Mac's own word
// on its cards, and the three kinds of page by what a press opens.
// AP-7c (2026-12-04): many and night (and so day and night) also hold the pages a publish declared — a page VibeField
// keeps, on a project's island and on No project, and a URL page, on a project's island and on No project — beside
// History's; History's URL pages say so (`pageSource`), as a home of this build answers them.

export type MadeAppsPreviewState =
  | "many"
  | "few"
  | "none"
  | "night"
  | "reading"
  | "unbuilt"
  | "unconnected";

export const MADE_APPS_PREVIEW_STATES: readonly MadeAppsPreviewState[] = [
  "many",
  "few",
  "none",
  "night",
  "reading",
  "unbuilt",
  "unconnected",
];

/** The plates' clock: 2026-11-05 at 15:00 on the viewer's own clock, since the days are local
 * calendar days (Chat's `dayWords`): a UTC clock would read "Yesterday" for an hour ago east of
 * UTC+9. */
export const MADE_APPS_FIXTURE_NOW = new Date(2026, 10, 5, 15, 0).getTime();
const hoursAgo = (h: number): number => MADE_APPS_FIXTURE_NOW - h * 3_600_000;

/** The agents the plates name, picked by index as the other fixtures pick theirs (R23b: never a
 * literal): the first makes most pages, the second a few, so two seals show. */
const AGENT = AGENT_CATALOG[0];
const OTHER_AGENT = AGENT_CATALOG[1];

const STUDIO = "01J9ZK3M5Q8XR2V7N4B6C1D0EF";
const MINI = "01J9ZM0PQ7W3E6R8T2Y4U1I5O9";

const PROJECTS: readonly { key: string; name: string; ink: number }[] = [
  { key: "p1:k7m2q9x4c3v8b6n1z5r0t2w4y6a8", name: "vibe-field", ink: 412 },
  { key: "p1:q2w4e6r8t0y1u3i5o7p9a2s4d6f8", name: "rosetta", ink: 77 },
  { key: "p1:z3x5c7v9b1n3m5a7s9d1f3g5h7j9", name: "kyoto-trip", ink: 9 },
];

function fixtureProject(project: { key: string; name: string; ink: number }): ProjectSummary {
  return {
    key: project.key,
    provisional: false,
    name: project.name,
    nameFrom: "folder",
    ink: project.ink,
    kind: "repo",
    bucket: null,
    devices: [STUDIO],
    places: [],
    sessions: 12,
    allGone: false,
    anchors: [],
    asOf: {},
    groupingVersion: 1,
  };
}

function hex64(seed: number): string {
  return seed.toString(16).padStart(2, "0").repeat(32).slice(0, 64);
}

function fixtureApp(
  seed: number,
  facts: {
    title: string;
    device?: string;
    at: number;
    project?: number;
    preview?: boolean;
    openable?: boolean;
    hostedUrl?: string;
    availability?: IndexApp["availability"];
    kept?: boolean;
    openedAt?: number;
    other?: boolean;
    shared?: boolean;
  },
): IndexApp {
  const device = facts.device ?? STUDIO;
  const appId = hex64(seed);
  const project = facts.project === undefined ? undefined : PROJECTS[facts.project];
  const maker = facts.other === true ? OTHER_AGENT : AGENT;
  const makerKind = maker?.seams.rosetta?.kind;
  return {
    appKey: `${device}:${appId}`,
    foldKey: facts.hostedUrl !== undefined ? `hosted:${facts.hostedUrl}` : `app:${device}:${appId}`,
    device,
    appId,
    devices: [device],
    presentationId: hex64(seed + 100),
    title: facts.title,
    filename: `${facts.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`,
    ...(makerKind !== undefined ? { kind: makerKind } : {}),
    ...(maker !== undefined ? { provider: maker.id } : {}),
    sessionId: `ses-${seed}`,
    timelineId: `artifact-message-${seed}`,
    versions: 1,
    publishedAt: facts.at,
    availability: facts.availability ?? "captured",
    ...(facts.hostedUrl !== undefined ? { hostedUrl: facts.hostedUrl } : {}),
    ...(facts.preview === true
      ? {
          preview: {
            id: "01JBD3ZJ4KX8Q9R2S6T7V0W1Y5",
            digest: hex64(seed + 200),
            pageDigest: hex64(seed + 300),
            capturedAt: facts.at,
          },
        }
      : {}),
    ...(project !== undefined ? { projectKey: project.key, ink: project.ink } : {}),
    ...(facts.kept === true ? { kept: true as const } : {}),
    ...(facts.openedAt !== undefined ? { openedAt: facts.openedAt } : {}),
    // PB-2's field, which the globe reads tolerantly before it lands (`shelfPagePublic`)
    ...(facts.shared === true ? { public: true } : {}),
    openable: facts.openable ?? true,
  };
}

/** A History row as a home of this build answers it: its page source joined at the door (PB-8's `pageSource`). */
function fixturePage(seed: number, facts: Parameters<typeof fixtureApp>[1]): IndexApp {
  const row = fixtureApp(seed, facts);
  const pageSource = indexAppPageSource(row);
  return pageSource === undefined ? row : { ...row, pageSource };
}

const STUDIO_SOURCE: IndexAppsSource = {
  device: STUDIO,
  name: "studio",
  self: true,
  state: "live",
  rows: 4,
  libraryReady: true,
  previewsBase: "https://studio.tail1234.ts.net:14211/",
};
const MINI_SOURCE: IndexAppsSource = {
  device: MINI,
  name: "mini",
  self: false,
  state: "asleep",
  rows: 1,
  libraryReady: true,
};
const SOURCES: readonly IndexAppsSource[] = [STUDIO_SOURCE, MINI_SOURCE];
/** This Mac with no connection: the field's one desktop, named as the OS names it, serving no
 * previews (MA-D16). */
const UNCONNECTED_SOURCE: IndexAppsSource = {
  device: STUDIO,
  name: "Studios-MacBook-Pro.local",
  self: true,
  state: "live",
  rows: 6,
  libraryReady: true,
};

const HOSTED = "https://claude.ai/public/artifacts/7d0c2f3a-1b4e-4f6a-9c8d-2e5b7a9c1d3f";

/** Many pages: favorites, opened ones, three projects and one with none, previews and fallbacks, two makers, two
 * shared. */
function manyPages(): IndexApp[] {
  return [
    fixtureApp(1, {
      title: "Publish and Share",
      at: hoursAgo(2),
      project: 0,
      preview: true,
      kept: true,
      openedAt: hoursAgo(1),
    }),
    fixtureApp(2, {
      title: "Usage this week",
      at: hoursAgo(3),
      project: 0,
      preview: true,
      openedAt: hoursAgo(1.5),
    }),
    fixtureApp(3, { title: "The Session Mark", at: hoursAgo(26), project: 0, preview: true }),
    fixtureApp(4, {
      title: "Release notes 0.7.31",
      at: hoursAgo(27),
      project: 1,
      preview: true,
      other: true,
      openedAt: hoursAgo(5),
    }),
    fixtureApp(5, { title: "Serve engine review", at: hoursAgo(60), project: 1 }),
    fixtureApp(6, {
      title: "Kyoto, five days",
      at: hoursAgo(120),
      project: 2,
      preview: true,
      kept: true,
      shared: true,
    }),
    fixtureApp(7, {
      title: "Ryokan shortlist",
      at: hoursAgo(130),
      project: 2,
      preview: true,
      shared: true,
      openedAt: hoursAgo(30),
    }),
    fixtureApp(8, {
      title: "Launch checklist",
      device: MINI,
      at: hoursAgo(140),
      project: 1,
      openable: false,
    }),
    fixtureApp(9, { title: "Palette study", at: hoursAgo(200), preview: true }),
  ];
}

function fixtureAnswer(state: MadeAppsPreviewState): IndexAppsResult {
  switch (state) {
    case "many":
    case "night":
      return { rows: manyPages(), sources: [...SOURCES] };
    case "few":
      return {
        rows: [
          fixtureApp(5, {
            title: "Release notes, 0.9",
            at: hoursAgo(2),
            project: 0,
            preview: true,
          }),
          fixtureApp(6, { title: "Search ranking", at: hoursAgo(3), project: 1 }),
          fixtureApp(7, { title: "Onboarding copy", at: hoursAgo(26) }),
        ],
        sources: [...SOURCES],
      };
    case "reading":
      return {
        rows: [],
        sources: [{ ...STUDIO_SOURCE, rows: 0, libraryReady: false }],
      };
    case "unbuilt":
      return {
        rows: [
          fixturePage(8, {
            title: "Release notes, 0.9",
            at: hoursAgo(2),
            project: 0,
            openable: false,
            hostedUrl: HOSTED,
          }),
          fixtureApp(9, { title: "Bundle size", at: hoursAgo(4), project: 0, openable: false }),
        ],
        sources: [...SOURCES],
      };
    case "none":
      return { rows: [], sources: [{ ...STUDIO_SOURCE, rows: 0 }] };
    case "unconnected":
      // one desktop, no previews and no serve: a page kept here, a page and a link, a link alone,
      // and neither
      return {
        rows: [
          fixtureApp(10, { title: "Release notes, 0.9", at: hoursAgo(2), project: 0 }),
          fixturePage(11, {
            title: "Bundle size",
            at: hoursAgo(26),
            project: 0,
            hostedUrl: HOSTED,
          }),
          fixturePage(12, {
            title: "Palette study",
            at: hoursAgo(4 * 24),
            availability: "missing",
            openable: false,
            hostedUrl: `${HOSTED}-palette`,
          }),
          fixtureApp(13, {
            title: "Search ranking",
            at: hoursAgo(5 * 24),
            project: 1,
            availability: "missing",
            openable: false,
          }),
          fixtureApp(14, { title: "Onboarding copy", at: hoursAgo(12 * 24), project: 1 }),
          fixtureApp(15, { title: "Launch checklist", at: hoursAgo(45 * 24), project: 0 }),
        ],
        sources: [{ ...UNCONNECTED_SOURCE }],
      };
  }
}

/** A plate's app press reaches nothing. */
const NO_OPEN = (): void => undefined;

/** The apps the plates hand the shipping shelf (AP-3: rows of the `artifact.*` doors, as `artifact.subscribe` sends
 * them, their star and last open joined): past the No project island's two rows, a live one, a public one, two
 * favorites, two opened, one on a desktop that is away. An app's row carries no project, so every one stands under
 * No project. Their icons are the fallback squircle: no deal reaches the plates.
 * *2026-12-04 (PB-1):* Yen Budget is a published app whose door joined its publishing session's project
 * (`published.projectKey`), so it stands on kyoto-trip's island before that project's pages.
 * *2026-12-04 (AP-7c):* four rows are PAGES their publish declared (`published.kind: "page"`), so the shelf draws them
 * as cards among History's: Tide Tables (kept and served, with its serve's still) on vibe-field, Shopping List (kept,
 * no still yet) on No project, and two URL pages (`link` rows, VibeField serving nothing): Temple Hours on
 * kyoto-trip, and Design Tokens on No project.
 * *2026-12-04 (PB-8b):* a published page names the agent that published it (`published.provider`), so Tide Tables and
 * Temple Hours wear their agent's seal, the second agent's on Temple Hours; Shopping List and Design Tokens a person
 * published, so they name none and wear `document`. */
function fixtureShelfViews(state: MadeAppsPreviewState): readonly ArtifactView[] {
  if (state !== "many" && state !== "night" && state !== "few") return [];
  const view = (
    index: number,
    title: string,
    over: Partial<ArtifactView> & { readonly public?: true } = {},
  ): ArtifactView => {
    const artifactId = `01J3QH5XX6M8QPK7R2B4F9C1${String(index).padStart(2, "0")}`;
    const at = hoursAgo(4 + index);
    return {
      artifactId,
      artifactKey: `device-a:${artifactId}`,
      title,
      kind: "folder",
      originDeviceId: "device-a",
      originDeviceName: "Studio Mac",
      originBootId: "boot-a",
      originOnline: true,
      url: "https://studio-mac.example.ts.net:12000/",
      advertisedAvailability: "active",
      availability: "active",
      availabilityAt: at,
      publishedAt: at,
      updatedAt: at,
      openable: true,
      editable: true,
      ...over,
    };
  };
  // a live server on this Mac's port, serving: the icon's live dot
  const live = { kind: "proxy" } as const;
  const vibe = PROJECTS[0];
  const kyoto = PROJECTS[2];
  if (state === "few") return [view(1, "Trip Planner", live)];
  // AP-7c — a page its publish declared, on a project's island or none; PB-8b — published by an agent, whose catalog
  // id (`maker`) names its seal, or, with no maker, by the person (no session either)
  const page = (
    index: number,
    project: { key: string; ink: number } | undefined,
    maker?: string,
  ): Pick<ArtifactView, "published"> => ({
    published: {
      version: 1,
      versions: 1,
      pageId: hex64(index + 60),
      kind: "page",
      ...(maker === undefined
        ? { by: "person" as const }
        : { by: "agent" as const, provider: maker, sessionId: `ses-page-${index}` }),
      ...(project !== undefined ? { projectKey: project.key, ink: project.ink } : {}),
    },
  });
  // a URL page: a `link` row, no address of VibeField's, opened in the browser on every device
  const urlPage = (
    index: number,
    title: string,
    link: string,
    project: { key: string; ink: number } | undefined,
    maker?: string,
  ): ArtifactView => {
    const { url: _served, ...row } = view(index, title, page(index, project, maker));
    return { ...row, kind: "link", link };
  };
  return [
    view(1, "Trip Planner", { ...live, public: true, kept: true }),
    view(2, "Kyoto Map", { openedAt: hoursAgo(0.5) }),
    view(
      3,
      "Yen Budget",
      kyoto === undefined
        ? {}
        : {
            published: {
              version: 2,
              versions: 2,
              by: "agent",
              sessionId: "ses-kyoto",
              projectKey: kyoto.key,
              ink: kyoto.ink,
            },
          },
    ),
    view(4, "Mark Lab", { kept: true }),
    view(5, "Sound Lab", { openedAt: hoursAgo(3) }),
    view(6, "Usage", live),
    view(7, "Night Sky", {
      originOnline: false,
      originDeviceName: "Office Mac",
      availability: "offline",
      openable: false,
    }),
    ...[
      "Habit Garden",
      "Focus Timer",
      "Recipes",
      "Workout",
      "Reading List",
      "Photo Wall",
      "Chords",
      "Tide Clock",
      "Plant Water",
      "Weather",
      "Sleep Log",
      "Garden Plan",
    ].map((title, index) => view(20 + index, title)),
    view(40, "Tide Tables", {
      ...page(40, vibe, AGENT?.id),
      thumbnailUrl: fixtureInkStill(vibe?.ink ?? 0),
      openedAt: hoursAgo(0.2),
    }),
    view(41, "Shopping List", page(41, undefined)),
    urlPage(42, "Temple Hours", "https://temples.kyoto.example.jp/hours", kyoto, OTHER_AGENT?.id),
    urlPage(43, "Design Tokens", "https://tokens.example.com/vibefield/2026", undefined),
  ];
}

/** The plates' client: it answers the feed's two reads and its pings for one state, and every fieldd
 * act with nothing (an open or a mark on a plate never settles, so it reaches no daemon). The
 * shipping "Open in ‹host›" stays what it is, a real link to its fixture's hosted address. */
export function madeAppsPreviewClient(state: MadeAppsPreviewState): MadeAppsClient {
  const projects: ProjectListResult = {
    rows: PROJECTS.map(fixtureProject),
    sources: [],
    groupingVersion: 1,
  };
  return {
    async request(method): Promise<unknown> {
      if (method === "index.apps.list") return fixtureAnswer(state);
      if (method === "project.list") return projects;
      return new Promise(() => undefined);
    },
    subscribe() {
      return Promise.resolve({ snapshot: null, unsubscribe: () => undefined });
    },
  };
}

/** A plate's connect and its link tile's press reach nothing: no Settings, no browser. */
const NO_ACT = (): void => undefined;

const SVG_NS = "http://www.w3.org/2000/svg";

/** A still the catalog draws itself, in two of the project inks (no colour literal): a page's ground
 * at the capture's 640 by 400 and a card on it. It is composed as a document and travels as an
 * address, as the product's previews do, so the well shows it exactly as it shows a capture. */
function fixtureStill(app: IndexApp): string {
  return fixtureInkStill(app.ink ?? 0);
}

/** The same still by an ink alone: a published page's serve keeps one (its row's thumbnail), which the catalog, with
 * no tailnet, draws itself. */
function fixtureInkStill(ink: number): string {
  const ground = projectInkHex(ink, "light");
  const paper = projectInkHex(ink + 5, "dark");
  const picture = document.createElementNS(SVG_NS, "svg");
  picture.setAttribute("width", "640");
  picture.setAttribute("height", "400");
  const shapes: readonly Record<string, string>[] = [
    { width: "640", height: "400", fill: ground },
    {
      x: "48",
      y: "56",
      width: "544",
      height: "220",
      rx: "18",
      fill: paper,
      "fill-opacity": "0.35",
    },
  ];
  for (const attributes of shapes) {
    const shape = document.createElementNS(SVG_NS, "rect");
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    picture.appendChild(shape);
  }
  const markup = new XMLSerializer().serializeToString(picture);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/** Design-page adapter for the shipping group. Only the client, the clock and the image transport
 * are replaced. Its form is its host's: a stage at the Apps shelf's width, a container. */
export function MadeAppsPreview({
  state = "many",
}: {
  state?: MadeAppsPreviewState;
}): ReactElement {
  const client = useMemo(() => madeAppsPreviewClient(state), [state]);
  const catalog = useMemo(() => fixtureShelfViews(state), [state]);
  const shelf = (
    <MadeApps
      key={state}
      client={client}
      now={MADE_APPS_FIXTURE_NOW}
      locale="en-US"
      previewSrc={(app) => (app.preview === undefined ? undefined : fixtureStill(app))}
      catalog={catalog}
      {...(state === "unconnected" ? { connect: NO_ACT, openLink: NO_ACT } : {})}
    />
  );
  // night: the same shelf in the night look (the kit's `.dark`, which every stylesheet answers)
  return state === "night" ? <div className="dark vf-ds-night">{shelf}</div> : shelf;
}

// LIVE's adapter, beside the group's own (FL-2; it was the plugin's `/design-system` door): the
// SHIPPING `LiveApps` over a fixture client per state. Only the product client is replaced: the
// markup, the interaction state, the accessibility and the CSS are the product's.

export type LiveAppsPreviewState = "empty" | "loading" | "populated" | "unavailable";

const LIVE_APPS_FIXTURE: readonly ArtifactView[] = [
  {
    artifactId: "01J3QH5XX6M8QPK7R2B4F9C1TZ",
    artifactKey: "device-a:01J3QH5XX6M8QPK7R2B4F9C1TZ",
    title: "VibeField docs",
    kind: "folder",
    originDeviceId: "device-a",
    originDeviceName: "Studio Mac",
    originBootId: "boot-a",
    originOnline: true,
    url: "https://studio-mac.example.ts.net:12000/",
    advertisedAvailability: "active",
    availability: "active",
    availabilityAt: 1_722_000_000_000,
    publishedAt: 1_722_000_000_000,
    updatedAt: 1_722_000_000_000,
    openable: true,
    editable: true,
  },
  {
    artifactId: "01J3QH5XX6M8QPK7R2B4F9C1TY",
    artifactKey: "device-b:01J3QH5XX6M8QPK7R2B4F9C1TY",
    title: "Renderer preview",
    kind: "proxy",
    originDeviceId: "device-b",
    originDeviceName: "Travel Mac",
    originBootId: "boot-b",
    originOnline: false,
    advertisedAvailability: "active",
    availability: "source-unavailable",
    availabilityAt: 1_722_000_000_000,
    publishedAt: 1_722_000_000_000,
    updatedAt: 1_722_000_000_000,
    openable: false,
    editable: false,
  },
];

function liveAppsPreviewClient(state: LiveAppsPreviewState): MadeAppsClient {
  return {
    async request(): Promise<unknown> {
      return {};
    },
    subscribe(_method, _params, _onEvent) {
      if (state === "loading") return new Promise(() => undefined);
      if (state === "unavailable") {
        return Promise.reject(
          Object.assign(new Error("preview unavailable"), { kind: "UNAVAILABLE" }),
        );
      }
      return Promise.resolve({
        snapshot: state === "populated" ? LIVE_APPS_FIXTURE : [],
        unsubscribe: () => undefined,
      });
    },
  };
}

/** Design-page adapter for Live. Only the product client is replaced. Its form is its host's: a
 * stage at the Apps shelf's width, a container, draws its tiles. */
export function LiveAppsPreview({
  state = "empty",
}: {
  state?: LiveAppsPreviewState;
}): ReactElement {
  const client = useMemo(() => liveAppsPreviewClient(state), [state]);
  return <LiveApps client={client} />;
}

// ── A6: a session's stack (AP-D7 (a); DESIGN.md §8 "What a session made, in the pane's other corner") ──────────────

/** The stack plates' piles: one page, three things (two pages and an app), and many (past three: two and a count;
 * since AP-7c with a page its session published among them). */
export const SESSION_STACK_PREVIEW_STATES = ["one", "three", "many"] as const;
export type SessionStackPreviewState = (typeof SESSION_STACK_PREVIEW_STATES)[number];

/** The things a plate's pile holds, read by the shipping reading (`stackThings`) over fixture rows and apps. */
export function sessionStackFixture(state: SessionStackPreviewState): StackThing[] {
  const pages = manyPages().slice(0, state === "one" ? 1 : state === "three" ? 2 : 6);
  const apps: ShelfApp[] =
    state === "one"
      ? []
      : [
          {
            key: "fixture-stack-app",
            title: "Trip Planner",
            at: hoursAgo(1.2),
            favorite: false,
            live: true,
            public: false,
            ink: 9,
            open: NO_OPEN,
          },
        ];
  // AP-7c — a page the session published, by the shelf's own reading of its row
  const published =
    state === "many"
      ? fixtureShelfViews("many")
          .filter((view) => view.title === "Tide Tables")
          .map((view) => shelfPublishedPageOf(view, NO_OPEN))
      : [];
  const things = stackThings({ rows: pages, sources: [] }, { apps, pages: published });
  // the catalog has no tailnet: its stills are its own pictures, as the shelf's plates draw theirs
  return things.map((thing) => {
    const row = pages.find((one) => one.appKey === thing.key);
    return row?.preview === undefined ? thing : { ...thing, picture: fixtureStill(row) };
  });
}

/** One stack plate: the SHIPPING `SessionStackView` over a fixture pile, folded or fanned; a press opens nothing. */
export function SessionStackPreview({
  state,
  fanned = false,
}: {
  state: SessionStackPreviewState;
  fanned?: boolean;
}): ReactElement {
  const things = useMemo(() => sessionStackFixture(state), [state]);
  const [open, setOpen] = useState(fanned);
  return <SessionStackView things={things} fanned={open} onFan={setOpen} onOpen={NO_OPEN} />;
}
