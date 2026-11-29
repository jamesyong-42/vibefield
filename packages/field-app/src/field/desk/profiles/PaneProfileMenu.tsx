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
  openBrowserSettings,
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
// BP mend 2 (2026-11-28): the foot is Browser settings…, under the Name field when it is open; its press asks the host to
// open the Browser's page in Plugins… and the list closes (one the host could not open stays, saying nothing). A catalog
// plate mounts this view over a fixture door and a list that stands, binding none of the window's closers and taking no
// focus (`bindWindow`, `takeFocus`), as the Plugins plates bind no Esc.
// BP mend 3 (2026-11-28; §8 "A choice's list", its keys): it HOLDS THE KEYBOARD as the bar's own choice list does — ↑ and ↓
// walk its rows round their ends, Return takes the focused row and Space presses it — and while it stands open no key
// reaches the desk's keymap (ICE's, which acts on a key no one prevented): no nudge, no pick-up, no delete, no pan. Its
// Name field takes its own keys (the desk's keymap leaves an editable target alone), and the chords that are not the
// desk's own (the palette's, a window's) pass. The first row takes the focus once the list is placed, never while it is
// hidden (a hidden element takes no focus), and once. It closes as a choice's list does: once what it grew from moves (a
// zoom, a camera move, the pane moved: `follow`), under the palette's scrim (ChromeLayer hides it), and Esc in its Name
// field puts the value back first.

/** The desk keymap's chords (ICE's `attachKeymap`: undo, redo, duplicate, select all, tape), held while the list is open. */
const DESK_CHORDS = new Set(["z", "d", "a", "l"]);
/** Keys that only say a modifier is down: the desk's pointer reads them, and nothing acts on them. */
const MODIFIERS = new Set(["Shift", "Meta", "Alt", "Control", "CapsLock", "Fn"]);
/** BP mend 4 (Q8): what Return and Space press, and where Tab stops: the rows, Create, and the Name field (a stop). */
const PRESSABLE = ".vf-menu-row, .vf-profile-menu-make";
const FOCUS_STOPS = ".vf-menu-row, .vf-profile-menu-input, .vf-profile-menu-make";

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName));

/** BP mend 3 (2026-11-28) — when the window's list is hidden (it closes): whenever the bar would hide (a covered view, the
 * board out, a sheet, Settings) and under the palette's scrim, which a choice's list does not stand over either. */
export function profileMenuHidden(frame: {
  readonly covered: boolean;
  readonly boardOut: boolean;
  readonly docsOpen: boolean;
  readonly showSettings: boolean;
  readonly paletteOpen: boolean;
}): boolean {
  return (
    frame.covered || frame.boardOut || frame.docsOpen || frame.showSettings || frame.paletteOpen
  );
}

export interface PaneProfileMenuProps {
  /** The desk is not shown now (a covered view, the board out, a sheet): the list closes. */
  readonly hidden: boolean;
  /** The store (the window's one by default; a test's own, or a plate's). */
  readonly store?: ProfileMenuStore;
  /** Whether the window's closers are heard: Esc, a press elsewhere, a wheel, the blur. A catalog plate binds none. */
  readonly bindWindow?: boolean;
  /** Whether opening gives the first row the keyboard. A plate drawn open must not. */
  readonly takeFocus?: boolean;
}

export function PaneProfileMenu({
  hidden,
  store = profileMenu(),
  bindWindow = true,
  takeFocus = true,
}: PaneProfileMenuProps): ReactElement | null {
  const open = useSyncExternalStore(store.subscribe, store.state, store.state);
  useEffect(() => {
    if (hidden) store.close();
  }, [hidden, store]);
  if (open === null || hidden) return null;
  return (
    <ProfileMenuOpenView
      key={open.key}
      open={open}
      store={store}
      bindWindow={bindWindow}
      takeFocus={takeFocus}
    />
  );
}

function ProfileMenuOpenView({
  open,
  store,
  bindWindow,
  takeFocus,
}: {
  readonly open: ProfileMenuOpen;
  readonly store: ProfileMenuStore;
  readonly bindWindow: boolean;
  readonly takeFocus: boolean;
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
  // BP mend 3 (2026-11-28): the Name field's value, for Esc's first press (it puts the value back)
  const nameNow = useRef("");
  nameNow.current = name;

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
    if (!bindWindow) return;
    const onDown = (ev: PointerEvent) => {
      if (ref.current?.contains(ev.target as Node) !== true) close();
    };
    const hold = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        hold(ev);
        // in its Name field, Esc puts the value back first; Esc again closes the list (§8 "A choice's list", R5)
        const inField = isTyping(ev.target) && ref.current?.contains(ev.target as Node) === true;
        if (inField && nameNow.current !== "") {
          setName("");
          return;
        }
        close();
        return;
      }
      const root = ref.current;
      // BP mend 4 (2026-11-29; Q8): Tab stays inside the list, round its ends (its rows, the Name field, Create), so the
      // keys it holds are never held for a focus gone elsewhere
      if (ev.key === "Tab") {
        hold(ev);
        const stops = root === null ? [] : [...root.querySelectorAll<HTMLElement>(FOCUS_STOPS)];
        const n = stops.length;
        const now = stops.indexOf(document.activeElement as HTMLElement);
        const next = now < 0 ? (ev.shiftKey ? n - 1 : 0) : (now + (ev.shiftKey ? n - 1 : 1)) % n;
        stops[next]?.focus({ preventScroll: true });
        return;
      }
      if (isTyping(ev.target) || MODIFIERS.has(ev.key)) return;
      const items = root === null ? [] : [...root.querySelectorAll<HTMLElement>(".vf-menu-row")];
      const at = items.indexOf(document.activeElement as HTMLElement);
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        hold(ev);
        const down = ev.key === "ArrowDown";
        const n = items.length;
        const next = at < 0 ? (down ? 0 : n - 1) : (at + (down ? 1 : n - 1)) % n;
        items[next]?.focus({ preventScroll: true });
        return;
      }
      if (ev.key === "Enter" || ev.key === " ") {
        hold(ev);
        // BP mend 4 (Q8): Create is pressed as a row is
        const pressable = root === null ? [] : [...root.querySelectorAll<HTMLElement>(PRESSABLE)];
        if (!ev.repeat)
          pressable[pressable.indexOf(document.activeElement as HTMLElement)]?.click();
        return;
      }
      if (ev.metaKey || ev.ctrlKey) {
        if (DESK_CHORDS.has(ev.key.toLowerCase())) hold(ev);
        return;
      }
      hold(ev);
    };
    // a Space let go over a row presses nothing more (its press was the keydown's)
    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.key === " " && !isTyping(ev.target)) hold(ev);
    };
    const onWheel = (ev: WheelEvent) => {
      if (ref.current?.contains(ev.target as Node) !== true) close();
    };
    window.addEventListener("pointerdown", onDown, { capture: true });
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("wheel", onWheel, { capture: true });
      window.removeEventListener("blur", close);
    };
  }, [close, bindWindow]);

  // BP mend 3: it closes once what it grew from moves (the camera, the pane): the window's list follows its badge
  useEffect(() => {
    if (!bindWindow) return;
    return open.follow?.(close);
  }, [open, close, bindWindow]);

  // the first row takes the focus, as a grown list's does — once it is placed (visible), and once
  const focused = useRef(false);
  useEffect(() => {
    if (!takeFocus || place === null || focused.current) return;
    focused.current = true;
    ref.current?.querySelector<HTMLElement>(".vf-menu-row")?.focus({ preventScroll: true });
  }, [takeFocus, place]);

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
      // BP mend 4 (2026-11-29; Q7): it holds the keyboard, as a kind that holds it does: the desk's own chords (⌘C's Copy
      // among them) stand down for a key from inside it
      data-canvas-keyboard=""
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
          {/* BP mend 3 (2026-11-28; §2.11): the profiles by name alone — the light is drawn in one place, the badge */}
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
      {open.door.openSettings === undefined ? null : (
        <button
          type="button"
          role="menuitem"
          className="vf-menu-row"
          data-act="browser-settings"
          onClick={() => {
            if (openBrowserSettings(open)) close();
          }}
        >
          <span className="vf-profile-menu-check" aria-hidden="true" />
          <span className="vf-menu-label">{PROFILE_MENU_WORDS.settings}</span>
        </button>
      )}
      {said === null ? null : (
        <p className="vf-profile-menu-said" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
