import { projectInk } from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ProjectMark } from "../../godview/work-column/WorkMarks";
import { FavoriteStar } from "./FavoriteStar";
import { MadeAppFallbackIcon } from "./MadeAppTile";
import { madeAppInitial } from "./made-apps";
import { ShelfGlobe } from "./ShelfMarks";
import {
  SHELF,
  SHELF_WORDS,
  type ShelfApp,
  type ShelfIslandModel,
  shelfFoldAt,
  shelfRowFade,
  shelfShowAll,
} from "./shelf";
import "../menu.css";

// AN ISLAND (A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as amended that day): one card
// of the shelf on the sheet's grouped ground — its head (the glyph, the name, the count, and past two rows of apps the
// expand), its apps as icons in a grid six across that folds to two rows, and its pages as one row of cards that scrolls
// sideways and fades where the island's edge cuts it. Controller-free: what a press does is the shelf's
// (`MadeApps.tsx`), which hands each card in as it draws it.

/** The island's head glyph: Favorites' star, Recent's clock (`history`), a project's folder in its ink. */
function IslandGlyph({ island }: { readonly island: ShelfIslandModel }): ReactElement {
  if (island.kind === "favorites")
    return <FavoriteStar size={20} className="vf-shelf-island__glyph" />;
  if (island.kind === "recent")
    return <FieldGlyph name="history" size={20} className="vf-shelf-island__glyph" />;
  return (
    <span className="vf-shelf-island__glyph" aria-hidden="true">
      <ProjectMark ink={island.ink === undefined ? undefined : projectInk(island.ink)} size={20} />
    </span>
  );
}

/** What the shelf does with an app beside its own open (AP-3, the lead's ruling 1, R4): stars it or takes its star
 * off. */
export interface ShelfAppActs {
  readonly onFavorite?: (app: ShelfApp, favorite: boolean) => void;
  /** an act on this app is in flight: its menu waits */
  readonly busy?: (app: ShelfApp) => boolean;
}

export function ShelfIsland({
  island,
  renderPage,
  appActs = {},
}: {
  readonly island: ShelfIslandModel;
  /** one page's card, as the shelf draws it, at the island's width for cards */
  readonly renderPage: (page: ShelfIslandModel["pages"][number], small: boolean) => ReactNode;
  readonly appActs?: ShelfAppActs;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [rose, setRose] = useState(false);
  const titleId = useId();
  const foldAt = shelfFoldAt();
  // Recent shows one row of apps; Favorites and a project's island fold past two rows
  const folds = island.kind !== "recent" && island.apps.length > foldAt;
  const small = island.kind === "favorites" || island.kind === "recent";
  return (
    <section
      className="vf-shelf-island"
      data-island={island.kind}
      {...(folds && !open ? { "data-folded": "" } : {})}
      {...(rose ? { "data-rose": "" } : {})}
      aria-labelledby={titleId}
    >
      <div className="vf-shelf-island__head">
        <IslandGlyph island={island} />
        <h3 id={titleId}>{island.title}</h3>
        {island.count === "" ? null : (
          <span className="vf-shelf-island__count">{island.count}</span>
        )}
        {folds ? (
          <button
            type="button"
            className="vf-shelf-island__expand"
            aria-expanded={open}
            aria-label={open ? SHELF_WORDS.showFewer : shelfShowAll(island.apps.length)}
            title={open ? SHELF_WORDS.showFewer : shelfShowAll(island.apps.length)}
            onClick={() => {
              setRose(!open);
              setOpen(!open);
            }}
          >
            <FieldGlyph name="chevron" size={14} turn={open ? 270 : 90} />
          </button>
        ) : null}
      </div>
      {island.apps.length === 0 ? null : (
        <ul className="vf-shelf-apps" aria-label={`${island.title}: apps`}>
          {island.apps.map((app, index) => (
            <ShelfAppIcon key={app.key} app={app} more={folds && index >= foldAt} acts={appActs} />
          ))}
        </ul>
      )}
      {island.pages.length === 0 ? null : (
        <ShelfRow label={`${island.title}: pages`} small={small}>
          {island.pages.map((page) => renderPage(page, small))}
        </ShelfRow>
      )}
    </section>
  );
}

/** Live's island (A3; AP-D5 (a)): the Hub, whole, on an island of its own at the shelf's foot — a live serve has no
 * project. The island is a container, so the Hub's own stylesheet answers the width it is drawn at. */
export function ShelfLiveIsland({ children }: { readonly children: ReactNode }): ReactElement {
  return (
    <section className="vf-shelf-island" data-island="live" aria-label={SHELF_WORDS.live}>
      {children}
    </section>
  );
}

/** A row of cards that scrolls sideways, snapping to each card, fading where the island's edge cuts it: at the right
 * while there is more to swipe, at the left once swiped (`shelfRowFade`). */
export function ShelfRow({
  label,
  small,
  children,
}: {
  readonly label: string;
  readonly small: boolean;
  readonly children: ReactNode;
}): ReactElement {
  const ref = useRef<HTMLUListElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const row = ref.current;
    if (row === null) return;
    const next = shelfRowFade(row);
    setFade((was) => (was.left === next.left && was.right === next.right ? was : next));
  }, []);
  useEffect(() => {
    measure();
    const row = ref.current;
    if (row === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [measure]);
  const style = {
    "--vf-shelf-card": `${small ? SHELF.CARD_WIDTH_SMALL : SHELF.CARD_WIDTH}px`,
  } as CSSProperties;
  return (
    <ul
      ref={ref}
      className="vf-shelf-row vf-no-scrollbar"
      aria-label={label}
      data-size={small ? "small" : "row"}
      {...(fade.left ? { "data-fade-left": "" } : {})}
      {...(fade.right ? { "data-fade-right": "" } : {})}
      style={style}
      onScroll={measure}
    >
      {children}
    </ul>
  );
}

/** An app on the shelf (AP-D1 (a)): its icon at 60 — the dealt picture (A2), and until the deal reaches it §2.9's
 * fallback squircle — its live dot while it serves, the globe when it is public (AP-D9 (a)), and its name under it,
 * two lines at most. A press opens it. AP-3 (ruling 1, R4): an app the shelf can star opens its menu on a secondary
 * click or the keyboard's menu key, under its icon — Add to Favorites, or Remove from Favorites — and Esc, a press
 * outside or a choice closes it. */
export function ShelfAppIcon({
  app,
  more = false,
  acts = {},
}: {
  readonly app: ShelfApp;
  /** it stands past the fold's two rows: hidden while the island is folded */
  readonly more?: boolean;
  readonly acts?: ShelfAppActs;
}): ReactElement {
  const [menu, setMenu] = useState(false);
  const root = useRef<HTMLLIElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const stars = app.target !== undefined && acts.onFavorite !== undefined;
  useEffect(() => {
    if (!menu) return;
    item.current?.focus({ preventScroll: true });
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) === true) return;
      setMenu(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [menu]);
  const close = (): void => {
    setMenu(false);
    opener.current?.focus({ preventScroll: true });
  };
  return (
    <li ref={root} className="vf-shelf-app" {...(more ? { "data-more": "" } : {})}>
      <button
        ref={opener}
        type="button"
        className="vf-shelf-app__open"
        title={`Open ${app.title}`}
        {...(stars ? { "aria-haspopup": "menu" as const, "aria-expanded": menu } : {})}
        {...(menu ? { "aria-controls": menuId } : {})}
        onClick={() => void app.open()}
        onContextMenu={(event) => {
          if (!stars) return;
          event.preventDefault();
          setMenu(true);
        }}
      >
        <span className="vf-shelf-app__icon">
          {app.picture === undefined ? (
            <MadeAppFallbackIcon
              initial={madeAppInitial({ title: app.title, filename: "" })}
              ink={app.ink}
            />
          ) : (
            <img
              src={app.picture}
              alt=""
              draggable={false}
              decoding="async"
              referrerPolicy="no-referrer"
            />
          )}
          {app.live ? (
            <span className="vf-shelf-app__live" role="img" aria-label={SHELF_WORDS.serving} />
          ) : null}
          {app.public ? <ShelfGlobe /> : null}
        </span>
        <span className="vf-shelf-app__name">{app.title}</span>
      </button>
      {menu && stars ? (
        <div
          id={menuId}
          className="vf-menu vf-shelf-app__menu"
          role="menu"
          aria-label={SHELF_WORDS.appMenu}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
        >
          <button
            ref={item}
            type="button"
            role="menuitem"
            className="vf-menu-row"
            disabled={acts.busy?.(app) === true}
            onClick={() => {
              close();
              acts.onFavorite?.(app, !app.favorite);
            }}
          >
            <span className="vf-menu-label">
              {app.favorite ? SHELF_WORDS.removeFavorite : SHELF_WORDS.addFavorite}
            </span>
          </button>
        </div>
      ) : null}
    </li>
  );
}
