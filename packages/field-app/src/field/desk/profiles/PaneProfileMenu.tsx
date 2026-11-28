import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import "../../../frame/menu.css";
import "./profile-menu.css";
import {
  makeProfile,
  PROFILE_MENU,
  PROFILE_MENU_NAME_MAX,
  PROFILE_MENU_WORDS,
  type ProfileMenuOpen,
  type ProfileMenuPlace,
  type ProfileMenuRow,
  type ProfileMenuStore,
  placeProfileMenu,
  profileMenu,
  profileMenuRows,
  takeProfile,
} from "./profile-menu";

// BP-S5b (2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list"; §5 "Menus are solid") — THE BADGE'S LIST as the
// window draws it: the frame's solid menu (menu.css's anatomy: the eyebrow, rows 36 tall at 13/500, a 24 column for the
// check) grown from the badge it was opened on (profile-menu.ts places it). A row taken switches the pane (the host's
// switch: no undo step) and the list closes; a refusal is said under the rows in the form's words and the list stays.
// New browser profile… opens its Name field under its row, Create at its end. Esc, a press outside it, a wheel over the
// desk, the window's blur or the desk hidden (`hidden`) closes it. Over the stage, under the frame (the bar's layer).

export interface PaneProfileMenuProps {
  /** The desk is not shown now (a covered view, the board out, a sheet): the list closes. */
  readonly hidden: boolean;
  /** The store (the window's one by default; a test's own). */
  readonly store?: ProfileMenuStore;
}

export function PaneProfileMenu({
  hidden,
  store = profileMenu(),
}: PaneProfileMenuProps): ReactElement | null {
  const open = useSyncExternalStore(store.subscribe, store.state, store.state);
  useEffect(() => {
    if (hidden) store.close();
  }, [hidden, store]);
  if (open === null || hidden) return null;
  return <ProfileMenuOpenView key={open.key} open={open} store={store} />;
}

function ProfileMenuOpenView({
  open,
  store,
}: {
  readonly open: ProfileMenuOpen;
  readonly store: ProfileMenuStore;
}): ReactElement | null {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<ProfileMenuPlace | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // the rows follow the list and the pane's own profile while it stands open
  const subscribe = useCallback(
    (fn: () => void) => open.door.changed?.(fn) ?? (() => {}),
    [open.door],
  );
  const read = useCallback(
    () => JSON.stringify(profileMenuRows(open.door, open.key) ?? null),
    [open],
  );
  const rowsKey = useSyncExternalStore(subscribe, read, read);
  const rows = JSON.parse(rowsKey) as readonly ProfileMenuRow[] | null;
  const close = useCallback(() => store.close(), [store]);

  // where it stands: measured once drawn, then grown from the badge
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-placed when its rows or its field change its height
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const width = Math.max(PROFILE_MENU.minWidth, el.offsetWidth);
    setPlace(placeProfileMenu(open.badge, { width, height: el.scrollHeight }, open.view));
  }, [open.badge, open.view, rowsKey, naming, said]);

  // it closes as a choice's list does
  useEffect(() => {
    const onDown = (ev: PointerEvent) => {
      if (ref.current?.contains(ev.target as Node) !== true) close();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        close();
      }
    };
    const onWheel = (ev: WheelEvent) => {
      if (ref.current?.contains(ev.target as Node) !== true) close();
    };
    window.addEventListener("pointerdown", onDown, { capture: true });
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("wheel", onWheel, { capture: true });
      window.removeEventListener("blur", close);
    };
  }, [close]);

  // the first row takes the focus, as a grown list's does
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-profile]")?.focus({ preventScroll: true });
  }, []);

  // a list that can't be read now, or a pane that is no longer the person's: nothing to offer, the list goes
  useEffect(() => {
    if (rows === null) close();
  }, [rows, close]);
  if (rows === null) return null;

  const answer = (taken: Promise<{ readonly is: string; readonly said?: string }> | undefined) => {
    if (taken === undefined) return;
    setBusy(true);
    setSaid(null);
    void taken.then((done) => {
      setBusy(false);
      if (done.is === "chosen") close();
      else setSaid(done.said ?? null);
    });
  };

  const style = {
    "--vf-profile-menu-x": `${place?.x ?? 0}px`,
    "--vf-profile-menu-y": `${place?.y ?? 0}px`,
    ...(place?.scroll === true ? { "--vf-profile-menu-h": `${place.height}px` } : {}),
  } as CSSProperties;

  return (
    <div
      ref={ref}
      className="vf-menu vf-profile-menu"
      role="menu"
      aria-label={PROFILE_MENU_WORDS.eyebrow}
      data-placed={place === null ? undefined : ""}
      data-dir={place?.up === true ? "up" : "down"}
      {...(place?.scroll === true ? { "data-scroll": "" } : {})}
      style={style}
    >
      <div className="vf-menu-eye" role="presentation">
        {PROFILE_MENU_WORDS.eyebrow}
      </div>
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          role="menuitemradio"
          aria-checked={row.current}
          className="vf-menu-row"
          data-profile={row.id}
          {...(busy ? { "aria-disabled": true } : {})}
          onClick={() => {
            if (busy) return;
            if (row.current) close();
            else answer(takeProfile(open, row.id));
          }}
        >
          <span className="vf-profile-menu-check" aria-hidden="true">
            {row.current ? <FieldGlyph name="check" size={14} /> : null}
          </span>
          <span
            className="vf-profile-menu-light"
            aria-hidden="true"
            {...(row.light === null ? {} : { "data-light": row.light })}
          />
          <span className="vf-menu-label vf-profile-menu-name">{row.name}</span>
        </button>
      ))}
      <hr className="vf-profile-menu-sep" />
      <button
        type="button"
        role="menuitem"
        className="vf-menu-row"
        data-act="new-profile"
        aria-expanded={naming}
        onClick={() => {
          setNaming((was) => !was);
          setSaid(null);
        }}
      >
        <span className="vf-profile-menu-check" aria-hidden="true" />
        <span className="vf-menu-label">{PROFILE_MENU_WORDS.create}</span>
      </button>
      {naming ? (
        <form
          className="vf-profile-menu-field"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!busy) answer(makeProfile(open, name));
          }}
        >
          <label className="vf-profile-menu-field-label">
            {PROFILE_MENU_WORDS.name}
            <input
              className="vf-profile-menu-input"
              value={name}
              maxLength={PROFILE_MENU_NAME_MAX}
              // the field opens on its row's press, to be typed in at once
              autoFocus
              onChange={(ev) => setName(ev.target.value)}
            />
          </label>
          <button
            type="submit"
            className="vf-profile-menu-make"
            {...(name.trim() === "" || busy ? { "aria-disabled": true, "data-waits": "" } : {})}
          >
            {PROFILE_MENU_WORDS.make}
          </button>
        </form>
      ) : null}
      {said === null ? null : (
        <p className="vf-profile-menu-said" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
