import { projectInk, StatusDot } from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  MADE_APP_OPENING_LATE_MS,
  MADE_APP_PREVIEW_RETRY_DELAYS_MS,
  type MadeAppLink,
  type MadeAppState,
  madeAppHost,
  madeAppInitial,
} from "./made-apps";
import { ShelfFavoriteDisc, ShelfGlobe, ShelfSeal } from "./ShelfMarks";
import { SHELF_WORDS } from "./shelf";

// A MADE TILE (DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as amended 2026-11-05): the
// Hub's tile form, kept — its 16:10 well (corners 10, the hairline ring) holding the app's preview,
// AH-4's still, or until it has one the fallback squircle (§2.9's one exception) centred in the
// well at 60; under the well its name, the fact line (`Claude Code · vibe-field`), and its desktop
// with its state: the status dot (§2.5) beside the desktop's name, and the state's word when it is
// not serving ("mini · asleep"); while this window's open is in flight, §9's "Opening on
// ‹desktop›…", late. Its menu (•••, on a chip over the well) holds Keep (or Stop
// keeping), Versions and Open in ‹host› (only with a hosted link). Hide from Apps was dropped
// (James, 2026-11-13).
// The face is pressable in every state, so a tile that cannot open says why (the group's notice)
// rather than lying inert; it waits only while an act of its own is under way.
// MA-D16 (2026-11-24; §8 as amended that day): the third line says WHERE A PRESS GOES. A page: the
// status dot, its desktop's name and the state's word, the name giving way with an ellipsis and the
// word always whole (the word was cut off behind a long name on every tile that had one). A hosted
// link with no page: §13's `outward` and the link's host, no dot. Why a tile has no preview is the
// first line of its menu, and its own day is in its tooltip, since the group is laid out by when.
// A3 (2026-12-03; DESIGN.md §8 as amended that day): a made row is a PAGE (AP-D1 (a)), so the tile is a CARD in an
// island's row: the preview at 16:10 with the maker's seal at its bottom left (AP-D4 (a)), the globe at its bottom right
// when it is public (AP-D9 (a)) and, outside Favorites, a favorite's star on its dark disc at its top right; under it
// the title, the fact line (the day on a project's row, the project in Favorites and Recent) and where a press goes.
// Its menu's chip shows under the pointer and the focus, in the star's corner. Keep is the star, renamed (AW-D7 (a)):
// the menu says Add to Favorites or Remove from Favorites (identifiers stay `keep` until the one rename).
// AP-7c (2026-12-04; DESIGN.md §8 as amended that day): the card draws a page whichever door it came from — a row of
// History's fold, or a page its publish declared (`shelfPublishedPageOf`), which hands its face's few facts — and a
// URL PAGE (a press that goes to a link: History's `pageSource: "url"`, or a published `link` row) wears the smallest
// honest face, §13's `link` over its site's host, never a preview or the fallback squircle (a DRAFT, owed to the
// person). A menu row whose act the card was not handed is not drawn.

/** What a card's face is drawn from: a row of History's fold, or the few facts a published page hands (AP-7c). */
export interface MadeCardFace {
  readonly title: string;
  /** the file's name, the initial's second source */
  readonly filename: string;
  /** its project's ink, for the fallback squircle */
  readonly ink?: number | undefined;
  /** a hosted link its menu offers as "Open in ‹host›" */
  readonly hostedUrl?: string | undefined;
}

export interface MadeAppTileProps {
  readonly app: MadeCardFace;
  /** the fact line: the day on a project's row, the project in Favorites and Recent */
  readonly facts: string;
  /** its desktop's name (`madeAppDesktop`) */
  readonly desktop: string;
  readonly state: MadeAppState;
  /** its desktop is not live (asleep, not answering, another build): the tile is greyed (DS-L8) */
  readonly muted: boolean;
  /** the preview image's address (`madeAppImageUrl`), absent before a preview */
  readonly imageUrl: string | undefined;
  /** its own day ("Today", "Thu, Nov 19"), for the tooltip; null with no time */
  readonly day: string | null;
  /** why it has no preview (`madeAppPreviewNote`), for the menu's first line; null with nothing to say */
  readonly previewNote: string | null;
  /** a favorite (kept, by the door's row or this window's last mark: AW-D7 (a)) */
  readonly kept: boolean;
  /** the card stands in Favorites or Recent: 140 wide, its title at 13 */
  readonly small?: boolean;
  /** a favorite page wears its star outside Favorites, where the island's head already says it */
  readonly showStar?: boolean;
  /** the maker's catalog id for its seal (`shelfMakerId`); none: the seal wears `document` */
  readonly makerId?: string | undefined;
  /** shared through PB's public door (AP-D9 (a)): the globe sticker */
  readonly isPublic?: boolean;
  /** an act of the group is under way: the tile's acts wait */
  readonly busy: boolean;
  readonly onOpen: () => void;
  /** its star's act; absent, the menu has no star row (a published page whose target could not be read) */
  readonly onKeep?: (() => void) | undefined;
  /** its Versions step; absent, no Versions row (a published page's versions are its window's) */
  readonly onVersions?: (() => void) | undefined;
}

export function MadeAppTile({
  app,
  facts,
  desktop,
  state,
  muted,
  imageUrl,
  day,
  previewNote,
  kept,
  small = false,
  showStar = false,
  makerId,
  isPublic = false,
  busy,
  onOpen,
  onKeep,
  onVersions,
}: MadeAppTileProps): ReactElement {
  const menu = useRef<HTMLDetailsElement>(null);
  const host = madeAppHost(app.hostedUrl);
  const says =
    state.link !== undefined
      ? `Open ${app.title} in ${state.link.host}`
      : state.opens
        ? `Open ${app.title}`
        : (state.why?.title ?? app.title);
  const close = (): void => {
    if (menu.current !== null) menu.current.open = false;
  };
  const shut = (act: () => void) => () => {
    close();
    act();
  };
  const opensHosted = host !== undefined && app.hostedUrl !== undefined;
  const hasMenu =
    previewNote !== null || onKeep !== undefined || onVersions !== undefined || opensHosted;
  return (
    <li
      className="vf-apps-tile"
      data-muted={muted ? "true" : "false"}
      data-size={small ? "small" : "row"}
    >
      <button
        type="button"
        className="vf-apps-tile__open"
        disabled={busy}
        aria-disabled={state.opens || state.link !== undefined ? undefined : "true"}
        onClick={onOpen}
        title={day === null ? says : `${says} · ${day}`}
      >
        <MadeAppWell app={app} imageUrl={imageUrl} link={state.link}>
          <ShelfSeal makerId={makerId} />
          {showStar && kept ? <ShelfFavoriteDisc /> : null}
          {isPublic ? <ShelfGlobe /> : null}
        </MadeAppWell>
        <span className="vf-apps-tile__facts">
          <strong>{app.title}</strong>
          <small>{facts}</small>
          {state.link !== undefined ? (
            <span className="vf-apps-status" data-link="true">
              <FieldGlyph name="outward" size={11} />
              <span className="vf-apps-status__name">{state.link.host}</span>
            </span>
          ) : (
            <span className="vf-apps-status">
              <StatusDot tone={state.tone} />
              {state.opening === true ? (
                <MadeAppOpening desktop={desktop} />
              ) : (
                <>
                  <span className="vf-apps-status__name">{desktop}</span>
                  {state.word !== null && (
                    <span className="vf-apps-status__word"> · {state.word}</span>
                  )}
                </>
              )}
            </span>
          )}
        </span>
      </button>
      {hasMenu ? (
        <details className="vf-apps-menu" ref={menu}>
          <summary aria-label={`Actions for ${app.title}`} title="App actions">
            •••
          </summary>
          <div>
            {previewNote !== null && <p className="vf-apps-menu__note">{previewNote}</p>}
            {onKeep !== undefined ? (
              <button type="button" onClick={shut(onKeep)} disabled={busy}>
                {kept ? SHELF_WORDS.removeFavorite : SHELF_WORDS.addFavorite}
              </button>
            ) : null}
            {onVersions !== undefined ? (
              <button type="button" onClick={shut(onVersions)} disabled={busy}>
                Versions
              </button>
            ) : null}
            {opensHosted && (
              <a href={app.hostedUrl} target="_blank" rel="noreferrer" onClick={close}>
                Open in {host}
              </a>
            )}
          </div>
        </details>
      ) : null}
    </li>
  );
}

/** §9's "Opening on ‹desktop›…", LATE as History's opening words are: the tile keeps its desktop's
 * name for `MADE_APP_OPENING_LATE_MS`, so an open that answers sooner never flashes the line, and
 * then the line fades in (made-apps.css). Mounted afresh for each open. */
function MadeAppOpening({ desktop }: { readonly desktop: string }): ReactElement {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), MADE_APP_OPENING_LATE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!late) return <span className="vf-apps-status__name">{desktop}</span>;
  return <span className="vf-apps-status__late">Opening on {desktop}…</span>;
}

/** A retry's address: the Hub's cache key (`vf-preview-attempt`) on an https image, so a listener
 * that lost the first race is asked again; any other address is asked as it is. */
function attemptUrl(url: string, attempt: number): string {
  if (attempt === 0 || !url.startsWith("https://")) return url;
  const retry = new URL(url);
  retry.searchParams.set("vf-preview-attempt", String(attempt));
  return retry.toString();
}

/** The card's well: the preview with its two retries, then — or before a preview — the fallback; and over it, the
 * stickers the card hands in (the seal, the star, the globe). AP-7c (2026-12-04): a URL page's well (`link`) holds its
 * site instead, never a preview or the fallback. */
export function MadeAppWell({
  app,
  imageUrl,
  link,
  children,
}: {
  readonly app: MadeCardFace;
  readonly imageUrl: string | undefined;
  readonly link?: MadeAppLink | undefined;
  readonly children?: ReactNode;
}): ReactElement {
  return (
    <span className="vf-apps-well" {...(link !== undefined ? { "data-link": "" } : {})}>
      {link !== undefined ? (
        <MadeAppSite host={link.host} />
      ) : imageUrl === undefined ? (
        <MadeAppFallbackIcon initial={madeAppInitial(app)} ink={app.ink} />
      ) : (
        <MadeAppPreview key={imageUrl} app={app} url={imageUrl} />
      )}
      {children}
    </span>
  );
}

/** A URL page's face (AP-7c, 2026-12-04; DESIGN.md §8 "The card", a draft): §13's `link` over its site's host, in the
 * secondary ink, the host one line that ends in an ellipsis. The card's own name says the title; the face says where
 * it goes. */
function MadeAppSite({ host }: { readonly host: string }): ReactElement {
  return (
    <span className="vf-apps-site" aria-hidden="true">
      <FieldGlyph name="link" size={22} className="vf-apps-site__glyph" />
      <span className="vf-apps-site__host">{host}</span>
    </span>
  );
}

/** The preview image (an `<img>`, no referrer). A failed load is asked again after each of
 * `MADE_APP_PREVIEW_RETRY_DELAYS_MS`; past them the fallback stands. */
function MadeAppPreview({ app, url }: { app: MadeCardFace; url: string }): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [exhausted, setExhausted] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    const delay = MADE_APP_PREVIEW_RETRY_DELAYS_MS[attempt];
    if (delay === undefined) return;
    const timer = window.setTimeout(() => {
      setAttempt((value) => value + 1);
      setWaiting(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [attempt, waiting]);

  if (exhausted) return <MadeAppFallbackIcon initial={madeAppInitial(app)} ink={app.ink} />;
  if (waiting) return <span className="vf-apps-well__wait" aria-hidden="true" />;
  const src = attemptUrl(url, attempt);
  return (
    <img
      key={`${src}#${attempt}`}
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (attempt >= MADE_APP_PREVIEW_RETRY_DELAYS_MS.length) setExhausted(true);
        else setWaiting(true);
      }}
    />
  );
}

/** The fallback squircle (§2.9's exception): by day the project's ink behind the initial in white,
 * by night the dark tile with the initial in the ink; with no project, the theme's fill and the
 * primary ink. The ink rides one custom property, `--vf-apps-ink` (`projectInk(ink)`). */
export function MadeAppFallbackIcon({
  initial,
  ink,
}: {
  readonly initial: string;
  readonly ink: number | undefined;
}): ReactElement {
  const style =
    ink === undefined ? undefined : ({ "--vf-apps-ink": projectInk(ink) } as CSSProperties);
  return (
    <span
      className="vf-apps-icon"
      aria-hidden="true"
      {...(ink !== undefined ? { "data-ink": "true" } : {})}
      style={style}
    >
      {initial}
    </span>
  );
}
