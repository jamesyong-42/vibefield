import type { ArtifactView, IndexApp, IndexAppsSource } from "@vibefield/contracts";
import {
  EmptyState,
  InlineNotice,
  UiButton,
  uiButtonClass,
  uiFieldClass,
} from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { thisDeviceWord } from "../../account/link";
import type { DealFrom } from "../cards/cards-store";
import { copyWords, sheetOrigin } from "../cards/copy-door";
import { ARTIFACTS } from "../head-artifacts";
import { liveAppErrorWords } from "./live-app-words";
import { MadeAppTile } from "./MadeAppTile";
import {
  MADE_APP_OPEN_RETRY_DELAYS_MS,
  MADE_APP_SERVING_HELD_MS,
  MADE_APPS_CONNECT,
  MADE_APPS_QUERY_MAX,
  MADE_APPS_SEARCH_DEBOUNCE_MS,
  type MadeAppAct,
  type MadeAppsClient,
  type MadeAppVersionsRead,
  madeAppActBasis,
  madeAppAt,
  madeAppAway,
  madeAppDayWords,
  madeAppDesktop,
  madeAppErrorKind,
  madeAppErrorWords,
  madeAppHost,
  madeAppImageUrl,
  madeAppPreviewNote,
  madeAppReadingLine,
  madeAppRefusalOf,
  madeAppSourceOf,
  madeAppStateOf,
  madeAppsClippedLine,
  madeAppsFeedReadingLines,
  madeAppTileStateOf,
  madeAppVersions,
  markMadeApp,
  openMadeApp,
  useMadeAppsFeed,
} from "./made-apps";
import { ShelfIsland } from "./ShelfIsland";
import {
  markShelfFavorite,
  SHELF_WORDS,
  type ShelfApp,
  type ShelfIslandModel,
  type ShelfPage,
  type ShelfPublishedPage,
  shelfAppClosedWords,
  shelfAppErrorWords,
  shelfAppOf,
  shelfIslands,
  shelfKindOf,
  shelfMakerId,
  shelfNoMatch,
  shelfPagePublic,
  shelfPictureOf,
  shelfPublishedPageOf,
  shelfPublishedPageStateOf,
} from "./shelf";
import "./made-apps.css";
import "./apps-shelf.css";

// THE SHELF'S ISLANDS (A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as
// amended 2026-11-05, 2026-11-24 and 2026-12-03; §9 "Apps" and "The shelf's islands"): the search field
// that searches it, the connect row on a Mac that is not connected, then the islands (`shelf.ts`):
// Favorites, Recent, each project newest first, and No project — the made rows as PAGES, cards in each
// island's row (AP-D1 (a)), and the apps a port hands it as icons. Until A3 this was "From your agents",
// one group laid out by when (MA-D16's periods), its tiles three across. Its honest states
// (reading, empty, unreadable, a desktop asleep or on another build, an app not written out yet with
// "Open in ‹host›"), and the in-place Versions step. A controller-free view over a client: the
// shelf's host (4c) hands it the window's FielddClient, the catalog its fixture adapter
// (`design-system.tsx`), the tests theirs.
// - A press opens through `artifact.open {…, reveal: true}`, single-flight per app; the answering
//   home opens the URL (RULINGS L4, C2). An app answered `starting` is asked again on
//   `MADE_APP_OPEN_RETRY_DELAYS_MS`, still revealing, and then left starting.
// - This window's answer to an open stands only over the row it was about (`madeAppActBasis`): once
//   a newer reading moves that row, or its desktop goes away, the row's truth wins. A version's open
//   is held under its own presentation, never the tile's. A serving answer stands no longer than a
//   serve nobody opens lives (`MADE_APP_SERVING_HELD_MS`, the origin's idle close).
// - A press on a tile that cannot open asks nothing and says why in the group's notice, with
//   "Open in ‹host›" when the app is hosted: an https link the window's own policy hands the system
//   browser (main's `decideWindowOpen`), so it needs no `shell.open` either. The notice and the
//   error hold to the top of the shelf while the list scrolls (made-apps.css), so a press far down
//   the list is answered in sight (MA-D16, 2026-11-24: it was said at the group's head, out of view).
// - A tile whose app holds a hosted link and no page opens the link itself, through the same
//   policy (MA-D16). An open the home answers `local` opened the page as a file on this Mac: nothing
//   serves, so the tile rests.
// - Keep asks `artifact.mark` once by the fold key. The home's answer stands until the next
//   reading lands; until slice 3h the door refuses, and the group says so. (Hide was dropped,
//   James 2026-11-13.)
// - AP-7c (2026-12-04; the person's ruling 1b): the window's `artifact.*` rows are split by their
//   DECLARED kind (`shelfKindOf`), never by the door: an app is an icon, and a page its publish
//   declared stands with History's pages as a card on its project's island. A published page opens
//   as an app does, by `artifact.reveal` (its window; a URL page's site in the person's browser), and
//   its star names its page target.

export interface MadeAppsProps {
  readonly client: MadeAppsClient;
  /** the clock the days are read by (the catalog's is fixed) */
  readonly now?: number;
  /** this desktop's own word when the roster names it none ("This Mac", `thisDeviceWord`) */
  readonly here?: string;
  /** the dates' locale (the window's when absent) */
  readonly locale?: string;
  /** the image transport: the product derives `madeAppImageUrl`; the catalog, which has no tailnet,
   * hands its own stills */
  readonly previewSrc?: (app: IndexApp, sources: readonly IndexAppsSource[]) => string | undefined;
  /** MA-D16: this Mac is in the ordinary unconnected state (`useOffersConnect`), and this opens
   * Settings → Devices and begins the link there (`open-connect`). Present, the group draws the
   * connect row and names this Mac's own apps by this desktop's word; absent, neither. */
  readonly connect?: () => void;
  /** opens a hosted link in the person's browser (the window's own policy; a test's or the catalog's
   * records it) */
  readonly openLink?: (url: string) => void;
  /** The window's rows of the `artifact.*` doors (AP-3, 2026-12-04), with their star and last open joined at the door:
   * each an icon, or since AP-7c a card when its publish declared a page (`shelfKindOf`). Null or absent: none (no
   * daemon asked, or no list read yet). */
  readonly catalog?: readonly ArtifactView[] | null;
  /** an app's dealt picture (AP-2's dealt icons): the row's own address (`shelfPictureOf`), or a fixture's */
  readonly pictureOf?: (view: ArtifactView) => string | undefined;
  /** A3's port for a page's globe (AP-D9 (a)): PB-2's `public` on its row, read tolerantly (`shelfPagePublic`), so
   * nothing wears it before PB-2 shares a page. */
  readonly isPublic?: (page: IndexApp) => boolean;
}

/** A hosted link, opened as every link out of the window is: a new browsing context the shell denies
 * and hands the OS (main's `decideWindowOpen`, https only), with no opener and no referrer. */
function openInBrowser(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

/** This window's last open of an app, or of one of its versions, and the row it was about
 * (`madeAppActBasis`); `basis` is null while the ask is in flight, which holds whatever lands. */
interface Held {
  readonly appKey: string;
  readonly act: MadeAppAct;
  readonly basis: string | null;
}

/** What the group's notice is about: a tile, or one of its versions. */
interface Noticed {
  readonly appKey: string;
  readonly presentationId: string | undefined;
}

/** The home's answer to this window's last mark of an app, by fold key, and the reading it was
 * answered over: it stands until a newer reading lands. */
interface Mark {
  readonly kept: boolean;
  readonly over: number;
}

/** The Versions step, in place of the days (the Hub's Publish step's shape): null while it is read,
 * "failed" when it could not be (the alert says so). */
interface VersionsStep {
  readonly app: IndexApp;
  readonly read: MadeAppVersionsRead | "failed" | null;
}

/** The home's answer to a star on an app, and the list it was answered over. */
interface AppMark {
  readonly kept: boolean;
  readonly over: readonly ArtifactView[] | null;
}

const NO_APP_MARKS: ReadonlyMap<string, AppMark> = new Map();
const NO_ACTS: ReadonlyMap<string, Held> = new Map();
const NO_MARKS: ReadonlyMap<string, Mark> = new Map();
const NO_KEYS: ReadonlySet<string> = new Set();

/** An act's key: the app's for its tile, the app's and the presentation's for one of its versions. */
function actKey(appKey: string, presentationId: string | undefined): string {
  return presentationId === undefined ? appKey : `${appKey}@${presentationId}`;
}

export function MadeApps({
  client,
  now,
  here = thisDeviceWord(undefined),
  locale,
  previewSrc = madeAppImageUrl,
  connect,
  openLink = openInBrowser,
  catalog = null,
  pictureOf = shelfPictureOf,
  isPublic = shelfPagePublic,
}: MadeAppsProps): ReactElement {
  const alone = connect !== undefined;
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const { feed, projects, retry, refresh } = useMadeAppsFeed(client, q);
  const [acts, setActs] = useState<ReadonlyMap<string, Held>>(NO_ACTS);
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(NO_MARKS);
  // AP-3: the home's answer to this window's last star on an app, by its artifactId, over the list it was answered
  // over: it stands until a newer list lands (the door sends one when the star moves)
  const [appMarks, setAppMarks] = useState<ReadonlyMap<string, AppMark>>(NO_APP_MARKS);
  const [busy, setBusy] = useState<ReadonlySet<string>>(NO_KEYS);
  const [notice, setNotice] = useState<Noticed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [versions, setVersions] = useState<VersionsStep | null>(null);
  const pending = useRef(new Set<string>());
  // each act's one timer, by its key: a starting app's re-ask, or the end of a serving answer
  const timers = useRef(new Map<string, number>());
  const mounted = useRef(true);

  // the search asks once the field settles, never past the door's bound; an empty field asks with no `q`
  useEffect(() => {
    const settled = query.trim().slice(0, MADE_APPS_QUERY_MAX);
    if (settled === q) return;
    const timer = window.setTimeout(() => setQ(settled), MADE_APPS_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, q]);

  // every reading that lands is counted, so a mark's answer knows when a newer one replaced it
  const readings = useRef(0);
  const [landed, setLanded] = useState(0);
  useEffect(() => {
    if (feed.phase === "loading") return;
    readings.current += 1;
    setLanded(readings.current);
  }, [feed]);

  // an answered open whose row a newer reading moved, or that left the reading, is let go, so the
  // row's truth stands from then on (an ask in flight holds)
  useEffect(() => {
    if (feed.phase !== "live") return;
    const rows = new Map(feed.apps.map((app) => [app.appKey, app]));
    setActs((current) => {
      let next: Map<string, Held> | null = null;
      for (const [key, held] of current) {
        if (held.basis === null) continue;
        const row = rows.get(held.appKey);
        const basis =
          row === undefined ? null : madeAppActBasis(row, madeAppSourceOf(row, feed.sources));
        if (basis === held.basis) continue;
        next ??= new Map(current);
        next.delete(key);
      }
      return next ?? current;
    });
  }, [feed]);

  useEffect(() => {
    mounted.current = true;
    const running = timers.current;
    return () => {
      mounted.current = false;
      for (const timer of running.values()) window.clearTimeout(timer);
      running.clear();
    };
  }, []);

  const sources = feed.phase === "live" ? feed.sources : [];
  const sourceOf = (app: IndexApp): IndexAppsSource | undefined => madeAppSourceOf(app, sources);
  const desktopOf = (app: IndexApp): string =>
    madeAppDesktop(sourceOf(app), app.device, here, alone);
  const markOf = (app: IndexApp): Mark | undefined => {
    const mark = marks.get(app.foldKey);
    return mark !== undefined && mark.over === landed ? mark : undefined;
  };
  // this window's act on an app or a version, while it still stands over the app's row
  const actOf = (app: IndexApp, presentationId?: string): MadeAppAct | undefined => {
    const held = acts.get(actKey(app.appKey, presentationId));
    if (held === undefined) return undefined;
    return held.basis === null || held.basis === madeAppActBasis(app, sourceOf(app))
      ? held.act
      : undefined;
  };
  const stateOf = (app: IndexApp, presentationId?: string) => {
    // the tile's own state, with where a press goes on the desk (MA-D16); a version is its own page
    if (presentationId === undefined)
      return madeAppTileStateOf(app, sourceOf(app), actOf(app), desktopOf(app));
    const read = versions?.read;
    const entry =
      presentationId === undefined || read === null || read === "failed" || read === undefined
        ? undefined
        : read.entries.find((one) => one.presentationId === presentationId);
    return madeAppStateOf(app, sourceOf(app), actOf(app, presentationId), desktopOf(app), entry);
  };

  const begin = (key: string): boolean => {
    if (pending.current.has(key)) return false;
    pending.current.add(key);
    setBusy(new Set(pending.current));
    return true;
  };
  const finish = (key: string): void => {
    pending.current.delete(key);
    if (mounted.current) setBusy(new Set(pending.current));
  };
  const setAct = (key: string, held: Held | undefined): void => {
    if (!mounted.current) return;
    setActs((current) => {
      const next = new Map(current);
      if (held === undefined) next.delete(key);
      else next.set(key, held);
      return next;
    });
  };
  const cancelTimer = (key: string): void => {
    const timer = timers.current.get(key);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    timers.current.delete(key);
  };
  const later = (key: string, delay: number, then: () => void): void => {
    cancelTimer(key);
    timers.current.set(
      key,
      window.setTimeout(() => {
        timers.current.delete(key);
        then();
      }, delay),
    );
  };

  // one ask of `artifact.open`, and what its answer makes of the tile (or the version)
  const ask = async (
    app: IndexApp,
    presentationId: string | undefined,
    basis: string,
    again: number,
  ) => {
    const key = actKey(app.appKey, presentationId);
    const held = (act: MadeAppAct, over: string | null = basis): Held => ({
      appKey: app.appKey,
      act,
      basis: over,
    });
    if (!begin(app.appKey)) {
      // another open of this app is under way: a re-ask leaves its answer to that one
      if (again > 0) setAct(key, held({ kind: "starting" }));
      return;
    }
    try {
      const answer = await openMadeApp(client, app, presentationId);
      if (answer.state === "local") {
        // opened on this Mac as a file: nothing serves, so the tile rests
        setAct(key, undefined);
        return;
      }
      if (answer.state === "serving") {
        setAct(key, held({ kind: "serving" }));
        // green no longer than a serve nobody opens lives: past it the row's rest stands
        if (mounted.current) later(key, MADE_APP_SERVING_HELD_MS, () => setAct(key, undefined));
        return;
      }
      const delay = MADE_APP_OPEN_RETRY_DELAYS_MS[again];
      const reasking = delay !== undefined && mounted.current;
      setAct(key, held({ kind: "starting" }, reasking ? null : basis));
      if (reasking) later(key, delay, () => void ask(app, presentationId, basis, again + 1));
    } catch (failure) {
      if (!mounted.current) return;
      const refusal = madeAppRefusalOf(failure);
      if (refusal !== null) {
        setAct(key, held({ kind: "refused", state: refusal }));
        setNotice({ appKey: app.appKey, presentationId });
        return;
      }
      setAct(key, undefined);
      setError(madeAppErrorWords(failure, "open", app.title, desktopOf(app)));
      // an app no longer in Apps leaves the group at the next reading
      if (madeAppErrorKind(failure) === "NOT_FOUND") refresh();
    } finally {
      finish(app.appKey);
    }
  };

  const open = (app: IndexApp, presentationId?: string): void => {
    if (pending.current.has(app.appKey)) return;
    const key = actKey(app.appKey, presentationId);
    const state = stateOf(app, presentationId);
    setError(null);
    if (state.link !== undefined) {
      setNotice(null);
      openLink(state.link.url);
      return;
    }
    if (!state.opens) {
      setNotice(state.why === null ? null : { appKey: app.appKey, presentationId });
      return;
    }
    setNotice(null);
    cancelTimer(key);
    setAct(key, { appKey: app.appKey, act: { kind: "opening" }, basis: null });
    void ask(app, presentationId, madeAppActBasis(app, sourceOf(app)), 0);
  };

  const mark = async (app: IndexApp, flags: { kept: boolean }) => {
    const key = app.appKey;
    if (!begin(key)) return;
    setError(null);
    const act = flags.kept ? "keep" : "unkeep";
    try {
      const answer = await markMadeApp(client, app, flags);
      if (!mounted.current) return;
      setMarks((current) =>
        new Map(current).set(app.foldKey, { kept: answer.kept, over: readings.current }),
      );
      refresh();
    } catch (failure) {
      if (mounted.current) setError(madeAppErrorWords(failure, act, app.title, desktopOf(app)));
    } finally {
      finish(key);
    }
  };

  // AP-3 (the lead's ruling 1, R4) — an APP's open: this desktop opens the row's own address in the browser
  // (`artifact.reveal`, as the Hub does), and the home records the open for Recent. A row with nothing to open says why
  // before anything is asked. AP-7c (2026-12-04): a published page opens by the same door, under its own key, and the
  // row's `openable` alone says whether it can (a URL page is openable with no `url`: its home opens its site)
  async function openApp(view: ArtifactView, key = `app:${view.artifactKey}`): Promise<void> {
    if (!view.openable) {
      setError(shelfAppClosedWords(view));
      return;
    }
    if (!begin(key)) return;
    setError(null);
    try {
      await client.request("artifact.reveal", { artifactKey: view.artifactKey });
    } catch (failure) {
      if (mounted.current) setError(shelfAppErrorWords(failure, "open", view.title));
    } finally {
      finish(key);
    }
  }

  // AP-3 — an APP's star, from its menu: `artifact.mark` by target, once at the home
  const favoriteApp = async (app: ShelfApp, favorite: boolean) => {
    const target = app.target;
    if (target?.kind !== "app" || !begin(app.key)) return;
    setError(null);
    const over = catalog;
    try {
      const kept = await markShelfFavorite(client, target, favorite);
      if (!mounted.current) return;
      setAppMarks((current) => new Map(current).set(target.artifactId, { kept, over }));
    } catch (failure) {
      if (mounted.current)
        setError(shelfAppErrorWords(failure, favorite ? "add" : "remove", app.title));
    } finally {
      finish(app.key);
    }
  };

  // AP-7c — a published PAGE's star, from its card's menu: `artifact.mark` by its page target, once at the home; the
  // answer stands over the list it was answered over, as an app's does
  const favoritePage = async (page: ShelfPublishedPage, favorite: boolean) => {
    const target = page.target;
    if (target === undefined || !begin(page.key)) return;
    setError(null);
    const over = catalog;
    try {
      const kept = await markShelfFavorite(client, target, favorite);
      if (!mounted.current) return;
      setAppMarks((current) => new Map(current).set(page.view.artifactId, { kept, over }));
    } catch (failure) {
      if (mounted.current)
        setError(shelfAppErrorWords(failure, favorite ? "add" : "remove", page.title));
    } finally {
      finish(page.key);
    }
  };

  // AP-3 — the acts the Hub's rows held, now an icon's menu (the Hub's words for a failure,
  // `liveAppErrorWords`): its address copied as a card dealt from the row, and for an app this desktop
  // published its rename and its removal
  const viewOf = (app: ShelfApp): ArtifactView | undefined =>
    catalog?.find((view) => `app:${view.artifactKey}` === app.key);
  const copyApp = async (app: ShelfApp, from: DealFrom | null): Promise<boolean> => {
    const url = viewOf(app)?.url;
    if (url === undefined) return false;
    setError(null);
    return (await copyWords(url, sheetOrigin(ARTIFACTS), from)).ok;
  };
  const changeApp = async (
    app: ShelfApp,
    method: "artifact.update" | "artifact.unpublish",
    params: Record<string, unknown>,
    action: string,
  ) => {
    const target = app.target;
    if (target?.kind !== "app" || !begin(app.key)) return;
    setError(null);
    try {
      await client.request(method, { artifactId: target.artifactId, ...params });
    } catch (failure) {
      if (mounted.current) setError(liveAppErrorWords(failure, action));
    } finally {
      finish(app.key);
    }
  };
  const renameApp = (app: ShelfApp, title: string) =>
    changeApp(app, "artifact.update", { title }, "rename this app");
  const removeApp = (app: ShelfApp) => changeApp(app, "artifact.unpublish", {}, "remove this app");

  const showVersions = async (app: IndexApp) => {
    setError(null);
    setNotice(null);
    setVersions({ app, read: null });
    try {
      const read = await madeAppVersions(client, app);
      if (mounted.current)
        setVersions((step) => (step?.app.appKey === app.appKey ? { app, read } : step));
    } catch (failure) {
      if (!mounted.current) return;
      setVersions((step) => (step?.app.appKey === app.appKey ? { app, read: "failed" } : step));
      setError(madeAppErrorWords(failure, "versions", app.title, desktopOf(app)));
    }
  };

  const closeVersions = (): void => {
    setVersions(null);
    setNotice(null);
  };

  const apps = feed.phase === "live" ? feed.apps : ([] as IndexApp[]);
  const clock = now ?? Date.now();
  // the notice's app: the Versions step's own while it shows, else a tile still in the group
  const noticedApp = (about: Noticed): IndexApp | undefined => {
    if (versions !== null) return versions.app.appKey === about.appKey ? versions.app : undefined;
    return apps.find((app) => app.appKey === about.appKey);
  };
  const noticed = notice === null ? undefined : noticedApp(notice);
  const why = noticed === undefined ? null : stateOf(noticed, notice?.presentationId).why;

  const showsNotice = noticed !== undefined && why !== null;
  const alerts = (showsNotice || error !== null) && (
    <div className="vf-apps-alerts">
      {noticed !== undefined && why !== null && (
        <MadeAppNotice
          title={why.title}
          detail={why.detail}
          hostedUrl={noticed.hostedUrl}
          onClose={() => setNotice(null)}
        />
      )}
      {error !== null && (
        <InlineNotice tone="error" role="alert" className="vf-apps-error">
          {error}
        </InlineNotice>
      )}
    </div>
  );

  if (versions !== null) {
    const step = versions;
    const read = step.read === null || step.read === "failed" ? null : step.read;
    return (
      <section
        className="vf-apps vf-apps-versions"
        aria-label={`Versions of ${step.app.title}`}
        aria-busy={step.read === null ? "true" : undefined}
      >
        <div className="vf-apps-step-head">
          <UiButton onClick={closeVersions}>Back</UiButton>
          <span>
            <strong>Versions</strong>
            <small>{step.app.title}</small>
          </span>
        </div>
        {alerts}
        {read !== null && !read.canonicalReady && (
          <p className="vf-apps-reading" role="status">
            {madeAppReadingLine(desktopOf(step.app))}
          </p>
        )}
        {read !== null && read.canonicalReady && read.entries.length === 0 && (
          <EmptyState className="vf-apps-quiet" title="No versions found" />
        )}
        {read !== null && read.entries.length > 0 && (
          <ul className="vf-apps-version-list">
            {read.entries.map((entry) => {
              const at = madeAppAt(entry);
              return (
                <li key={entry.presentationId}>
                  <button
                    type="button"
                    className="vf-apps-version"
                    disabled={busy.has(step.app.appKey)}
                    onClick={() => open(step.app, entry.presentationId)}
                  >
                    <strong>{madeAppDayWords(at, clock, locale)}</strong>
                    {at > 0 && (
                      <small>
                        {new Date(at).toLocaleTimeString(locale, {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </small>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  }

  const reading = madeAppsFeedReadingLines(feed, here);
  // AP-3 — the APPS: each row of the `artifact.*` doors an icon, its star this window's answer while it stands over
  // the list it was answered over, else the row's own (joined at the door). They narrow by the same search the door
  // answers the pages with, read here.
  const needle = q.toLowerCase();
  const matching = (catalog ?? []).filter(
    (view) => q === "" || view.title.toLowerCase().includes(needle),
  );
  // this window's last star over a row, while it stands over the list it was answered over
  const markedOver = (view: ArtifactView): boolean | undefined => {
    const mark = appMarks.get(view.artifactId);
    return mark !== undefined && mark.over === catalog ? mark.kept : undefined;
  };
  const shownApps = matching
    .filter((view) => shelfKindOf({ door: "artifact", row: view }) === "app")
    .map((view) => {
      const app = shelfAppOf(view, () => openApp(view), pictureOf(view));
      const marked = markedOver(view);
      return marked === undefined ? app : { ...app, favorite: marked };
    });
  // AP-7c — the pages their publish declared, cards beside History's
  const shownPublished = matching
    .filter((view) => shelfKindOf({ door: "artifact", row: view }) === "page")
    .map((view) => {
      const page = shelfPublishedPageOf(view, () => openApp(view, `page:${view.artifactKey}`));
      const marked = markedOver(view);
      return marked === undefined ? page : { ...page, favorite: marked };
    });
  const favoriteOf = (app: IndexApp): boolean => markOf(app)?.kept ?? app.kept === true;
  const islands = shelfIslands({
    pages: apps,
    apps: shownApps,
    projects,
    favoriteOf,
    published: shownPublished,
  });
  const appActs = {
    onFavorite: (app: ShelfApp, favorite: boolean) => void favoriteApp(app, favorite),
    onCopy: copyApp,
    onRename: (app: ShelfApp, title: string) => void renameApp(app, title),
    onRemove: (app: ShelfApp) => void removeApp(app),
    busy: (app: ShelfApp) => busy.has(app.key),
  };
  const nothing = feed.phase === "live" && islands.length === 0 && reading.length === 0;

  /** A published page's card (AP-7c): a page's card, its desktop the row's origin (this Mac's own word while it is
   * the field's one desktop), its seal its publishing agent's (PB-8b), its menu the star alone, its press its own
   * open. */
  const publishedCard = (island: ShelfIslandModel, page: ShelfPublishedPage, small: boolean) => {
    const { view } = page;
    const day = page.at > 0 ? madeAppDayWords(page.at, clock, locale) : null;
    const project = page.projectKey === undefined ? undefined : projects.get(page.projectKey);
    const facts = small ? (project ?? day ?? "") : (day ?? "");
    const target = page.target;
    return (
      <MadeAppTile
        key={page.key}
        app={{ title: page.title, filename: "", ink: page.ink }}
        facts={facts}
        desktop={alone && view.editable ? here : view.originDeviceName}
        state={shelfPublishedPageStateOf(page)}
        muted={page.muted}
        imageUrl={page.picture}
        day={day}
        previewNote={null}
        kept={page.favorite}
        small={small}
        showStar={island.kind !== "favorites"}
        makerId={page.maker}
        isPublic={page.public}
        busy={busy.has(page.key)}
        onOpen={() => void page.open()}
        onKeep={target === undefined ? undefined : () => void favoritePage(page, !page.favorite)}
      />
    );
  };

  /** One page's card, as an island draws it: its fact line is the day on a project's row and the project in
   * Favorites and Recent; a favorite wears its star outside Favorites. */
  const card = (island: ShelfIslandModel) => (page: ShelfPage, small: boolean) => {
    if (page.from === "published") return publishedCard(island, page, small);
    const app = page.row;
    const source = sourceOf(app);
    const kept = page.favorite;
    const imageUrl = previewSrc(app, sources);
    const at = madeAppAt(app);
    const day = at > 0 ? madeAppDayWords(at, clock, locale) : null;
    const project = app.projectKey === undefined ? undefined : projects.get(app.projectKey);
    const facts = small ? (project ?? day ?? "") : (day ?? "");
    return (
      <MadeAppTile
        key={app.appKey}
        app={app}
        facts={facts}
        desktop={desktopOf(app)}
        state={stateOf(app)}
        muted={madeAppAway(source)}
        imageUrl={imageUrl}
        day={day}
        previewNote={madeAppPreviewNote(app, source, desktopOf(app), alone, imageUrl !== undefined)}
        kept={kept}
        small={small}
        showStar={island.kind !== "favorites"}
        makerId={shelfMakerId(app)}
        isPublic={isPublic(app)}
        busy={busy.has(app.appKey)}
        onOpen={() => open(app)}
        onKeep={() => void mark(app, { kept: !kept })}
        onVersions={() => void showVersions(app)}
      />
    );
  };

  return (
    <section
      className="vf-apps vf-shelf"
      aria-label={SHELF_WORDS.region}
      aria-busy={feed.phase === "loading" ? "true" : undefined}
    >
      <input
        type="search"
        className={`${uiFieldClass} vf-shelf-search`}
        placeholder={SHELF_WORDS.search}
        aria-label={SHELF_WORDS.search}
        maxLength={MADE_APPS_QUERY_MAX}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {connect !== undefined && (
        <div className="vf-apps-connect">
          <FieldGlyph name="mesh" size={18} />
          <span>
            <strong className="vf-apps-connect__title">{MADE_APPS_CONNECT.title}</strong>
            <small className="vf-apps-connect__line">{MADE_APPS_CONNECT.detail}</small>
          </span>
          <UiButton onClick={connect}>{MADE_APPS_CONNECT.act}</UiButton>
        </div>
      )}
      {alerts}
      {reading.map((line) => (
        <p key={line.key} className="vf-apps-reading" role="status">
          {line.words}
        </p>
      ))}
      {feed.phase === "live" && feed.clipped && (
        <p className="vf-apps-reading" role="status">
          {madeAppsClippedLine(feed.apps.length)}
        </p>
      )}
      {feed.phase === "error" && (
        <EmptyState
          className="vf-apps-quiet"
          title={SHELF_WORDS.unreadable}
          actions={<UiButton onClick={retry}>Try again</UiButton>}
        />
      )}
      {nothing && (
        <EmptyState
          className="vf-apps-quiet"
          title={q === "" ? SHELF_WORDS.empty : shelfNoMatch(q)}
          {...(q === "" ? { description: SHELF_WORDS.emptyLine } : {})}
        />
      )}
      {islands.map((island) => (
        <ShelfIsland key={island.key} island={island} renderPage={card(island)} appActs={appActs} />
      ))}
    </section>
  );
}

/** Why a pressed tile did not open: its heading, its line, "Open in ‹host›" when the app has a
 * hosted link, and Close. */
function MadeAppNotice({
  title,
  detail,
  hostedUrl,
  onClose,
}: {
  title: string;
  detail: string | null;
  hostedUrl: string | undefined;
  onClose: () => void;
}): ReactElement {
  const host = madeAppHost(hostedUrl);
  return (
    <div className="vf-apps-notice" role="status">
      <span>
        <strong>{title}</strong>
        {detail !== null && <small>{detail}</small>}
      </span>
      <span className="vf-apps-notice__acts">
        {host !== undefined && hostedUrl !== undefined && (
          <a
            className={uiButtonClass}
            data-variant="primary"
            href={hostedUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open in {host}
          </a>
        )}
        <UiButton onClick={onClose}>Close</UiButton>
      </span>
    </div>
  );
}
