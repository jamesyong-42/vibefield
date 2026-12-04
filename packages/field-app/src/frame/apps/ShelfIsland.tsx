import { projectInk, UiButton, uiFieldClass } from "@vibefield/design-kit";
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
import type { DealFrom } from "../cards/cards-store";
import { COPY_BUTTON_WORDS } from "../cards/cards-words";
import { dealFromElement } from "../cards/copy-door";
import { DealtAppIcon } from "./dealt-icons/DealtAppIcon";
import { FavoriteStar } from "./FavoriteStar";
import { MadeAppFallbackIcon } from "./MadeAppTile";
import { madeAppInitial } from "./made-apps";
import { ShelfGlobe } from "./ShelfMarks";
import {
  SHELF,
  SHELF_APP_ICON,
  SHELF_COPY_SAID_MS,
  SHELF_REMOVE_CONFIRM_MS,
  SHELF_TITLE_MAX,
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
  /** AP-3: copy its address, dealt from the row's box; true once the clipboard took it */
  readonly onCopy?: (app: ShelfApp, from: DealFrom | null) => Promise<boolean>;
  /** AP-3: rename an app this desktop published */
  readonly onRename?: (app: ShelfApp, title: string) => void;
  /** AP-3: remove an app this desktop published (confirmed in the menu first) */
  readonly onRemove?: (app: ShelfApp) => void;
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
 * project. The island is a container, so the Hub's own stylesheet answers the width it is drawn at. AP-3's mend
 * (2026-12-04; §9 "The shelf's islands", corrected that day): it is a PLAIN container, no region and no name, because
 * the Hub inside it is the region named "Live" (its header says so); a labelled island around it made two. */
export function ShelfLiveIsland({ children }: { readonly children: ReactNode }): ReactElement {
  return (
    <div className="vf-shelf-island" data-island="live">
      {children}
    </div>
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
 * two lines at most; dimmed while its desktop is away. A press opens it. AP-3 (ruling 1, R4; 2026-12-04): its menu
 * opens on a secondary click or the keyboard's menu key, under its icon — Add to / Remove from Favorites, Copy URL,
 * and for an app this desktop published Rename… and Remove (a second press confirms, within 5 s). The arrows move
 * between its rows; Esc, a press outside or a row's act closes it and gives the focus back to the icon. */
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
  const [menu, setMenu] = useState<"closed" | "rows" | "rename">("closed");
  const [armed, setArmed] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [name, setName] = useState(app.title);
  const root = useRef<HTMLLIElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const busy = acts.busy?.(app) === true;
  const stars = app.target !== undefined && acts.onFavorite !== undefined;
  const copies = app.copyable === true && acts.onCopy !== undefined;
  const renames = app.editable === true && acts.onRename !== undefined;
  const removes = app.editable === true && acts.onRemove !== undefined;
  const hasMenu = stars || copies || renames || removes;
  const open = menu !== "closed";
  useEffect(() => {
    if (menu === "closed") return;
    rows.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled), input')
      ?.focus({ preventScroll: true });
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) === true) return;
      setMenu("closed");
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [menu]);
  // a Remove armed and not pressed again stands down, as the Hub's did
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), SHELF_REMOVE_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);
  // Copy URL says how the copy went for two seconds, as a copy's button does (§8 "Make a card")
  useEffect(() => {
    if (copied === null) return;
    const timer = window.setTimeout(() => setCopied(null), SHELF_COPY_SAID_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const close = (): void => {
    setMenu("closed");
    setArmed(false);
    opener.current?.focus({ preventScroll: true });
  };
  const step = (by: 1 | -1): void => {
    const items = [
      ...(rows.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []),
    ];
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + by + items.length) % items.length]?.focus({ preventScroll: true });
  };
  return (
    <li
      ref={root}
      className="vf-shelf-app"
      {...(more ? { "data-more": "" } : {})}
      {...(app.muted === true ? { "data-muted": "" } : {})}
    >
      <button
        ref={opener}
        type="button"
        className="vf-shelf-app__open"
        title={`Open ${app.title}`}
        {...(hasMenu ? { "aria-haspopup": "menu" as const, "aria-expanded": open } : {})}
        {...(open ? { "aria-controls": menuId } : {})}
        onClick={() => void app.open()}
        onContextMenu={(event) => {
          if (!hasMenu) return;
          event.preventDefault();
          setArmed(false);
          setName(app.title);
          setMenu("rows");
        }}
      >
        <span className="vf-shelf-app__icon">
          <DealtAppIcon
            url={app.picture}
            size={SHELF_APP_ICON}
            fallback={
              <MadeAppFallbackIcon
                initial={madeAppInitial({ title: app.title, filename: "" })}
                ink={app.ink}
              />
            }
          />
          {app.live ? (
            <span className="vf-shelf-app__live" role="img" aria-label={SHELF_WORDS.serving} />
          ) : null}
          {app.public ? <ShelfGlobe /> : null}
        </span>
        <span className="vf-shelf-app__name">{app.title}</span>
      </button>
      {open && hasMenu ? (
        <div
          ref={rows}
          id={menuId}
          className="vf-menu vf-shelf-app__menu"
          role="menu"
          aria-label={SHELF_WORDS.appMenu}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
              return;
            }
            if (menu !== "rows") return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              step(event.key === "ArrowDown" ? 1 : -1);
            }
          }}
        >
          {menu === "rename" ? (
            <form
              className="vf-shelf-app__rename"
              onSubmit={(event) => {
                event.preventDefault();
                const title = name.trim();
                close();
                if (title !== "" && title !== app.title) acts.onRename?.(app, title);
              }}
            >
              <input
                className={uiFieldClass}
                aria-label={SHELF_WORDS.renameField}
                value={name}
                maxLength={SHELF_TITLE_MAX}
                onChange={(event) => setName(event.target.value)}
              />
              <div className="vf-shelf-app__rename-acts">
                <UiButton onClick={close}>{SHELF_WORDS.cancel}</UiButton>
                <UiButton type="submit" variant="primary" disabled={name.trim() === ""}>
                  {SHELF_WORDS.save}
                </UiButton>
              </div>
            </form>
          ) : (
            <>
              {stars ? (
                <button
                  type="button"
                  role="menuitem"
                  className="vf-menu-row"
                  disabled={busy}
                  onClick={() => {
                    close();
                    acts.onFavorite?.(app, !app.favorite);
                  }}
                >
                  <span className="vf-menu-label">
                    {app.favorite ? SHELF_WORDS.removeFavorite : SHELF_WORDS.addFavorite}
                  </span>
                </button>
              ) : null}
              {copies ? (
                <button
                  type="button"
                  role="menuitem"
                  className="vf-menu-row"
                  onClick={(event) => {
                    const from = dealFromElement(event.currentTarget);
                    void acts.onCopy?.(app, from).then(setCopied);
                  }}
                >
                  <span className="vf-menu-label">
                    {copied === null
                      ? SHELF_WORDS.copyUrl
                      : copied
                        ? COPY_BUTTON_WORDS.copied
                        : COPY_BUTTON_WORDS.refused}
                  </span>
                </button>
              ) : null}
              {renames ? (
                <button
                  type="button"
                  role="menuitem"
                  className="vf-menu-row"
                  disabled={busy}
                  onClick={() => {
                    setArmed(false);
                    setMenu("rename");
                  }}
                >
                  <span className="vf-menu-label">{SHELF_WORDS.rename}</span>
                </button>
              ) : null}
              {removes ? (
                <button
                  type="button"
                  role="menuitem"
                  className="vf-menu-row"
                  data-tone="danger"
                  disabled={busy}
                  onClick={() => {
                    if (!armed) {
                      setArmed(true);
                      return;
                    }
                    close();
                    acts.onRemove?.(app);
                  }}
                >
                  <span className="vf-menu-label">
                    {armed ? SHELF_WORDS.confirmRemove : SHELF_WORDS.remove}
                  </span>
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}
