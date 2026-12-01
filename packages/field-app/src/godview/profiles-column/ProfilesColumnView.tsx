import type { AgentProfileSet } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { type ReactElement, type ReactNode, type Ref, useId, useRef } from "react";
import { HomeCard } from "../../devices/DevicesView";
import { type Home, type HomeOs, homeLine, sessionTotal } from "../../devices/homes";
import { PROFILES_WORDS } from "../../setup/profiles-words";
import { bandsGeometry, bandsLabel } from "../../usage/bands";
import type { ProfileMeters } from "../../usage/meters";
import { BandsCircle } from "./BandsCircle";
import { CardStand } from "./CardStand";
import { type ColumnParts, cardKeys, keepsKeyboard, useOverflowMark } from "./column-parts";
import { ProfilePopoverView } from "./ProfilePopoverView";
import "./profiles-column.css";

// UM-3 (DESIGN.md §8 "Godview's profiles column"; UM-D21, UM-D22 and UM-D19 A, UM-D12 carried, SE-D2's ring) — YOUR
// METERS AT THE STAGE'S TOP LEFT, one Bands circle per Agent Profile in a pill of the Line's glass (Chat's composer
// turned upright), and the add at its foot. With one profile it is This Mac, a plain button that opens its popover;
// with several each circle is the profile lens (a toggle, pressed on the chosen profile), the one filter the search
// field's token and the search button's token share. Controller-free: the stage's controller (`ProfilesColumn.tsx`)
// hands it every profile's meters, the lens, what is open and every act, so the catalog mounts this face itself.

/** The pointer's target for the add (its card), beside the profiles' ids. */
export const ADD_TARGET = "\u0000add";

/** The profiles column's own parts (`column-parts.ts`): its cards stand right of the pill, a profile's popover named by
 * its profile and the add's card by `data-card`. */
export const PROFILES_PARTS: ColumnParts = {
  column: "vf-profiles-column",
  list: "vf-profiles-circles",
  item: "vf-profiles-item",
  circle: "vf-profiles-circle",
  stand: "vf-profiles-stand",
  tabStops: ".vf-profiles-circle, .vf-profiles-add:not(:disabled)",
  side: "right",
  targetOf: (node) => (node.dataset.card === "add" ? ADD_TARGET : node.dataset.profile),
};

/** One circle: a profile and its meters (`planMeters`, UM-D15's order). */
export interface ColumnCircle {
  set: AgentProfileSet;
  meters: ProfileMeters;
  /** DV-D3 A — the desktop's own profile wears its machine in its middle (§8 "The Bands circle"); absent, its glyph */
  machine?: HomeOs | undefined;
  /** DV-D4 A — the lens's key: a peer's profile is `desktop/profile` (`peerProfileKey`); absent, the set's own id */
  key?: string | undefined;
  /** DV-D4 A — a peer's circle: its card is read from that desktop and carries no act of its own (§8 "By machine") */
  peer?: boolean | undefined;
}

/** DV-D4 A — one desktop's pill: the desktop, its sessions counted, and its circles, its own first. */
export interface ColumnHome {
  home: Home;
  circles: readonly ColumnCircle[];
}

/** The lens key a circle answers to: a peer's `desktop/profile`, this desktop's own set id. */
export const circleKey = (circle: ColumnCircle): string => circle.key ?? circle.set.id;

/** DV-D4 A — the pointer's and the keyboard's target for a desktop's cap (its card), beside the profiles' keys. */
export const capTarget = (home: string): string => `\u0000home:${home}`;

export interface ProfilesColumnViewProps {
  /** the profiles in Settings' order, This Mac first (a draft no agent signed in to has none, ruling 7) */
  circles: readonly ColumnCircle[];
  /** several profiles: each circle is the lens (UM-D19); one, a plain button (UM-D12) */
  lens: boolean;
  /** the lens's profile: the stage's profile filter */
  chosen: string | null;
  /** the profile whose popover stands open, pointed at or pinned */
  open: string | null;
  /** the open popover was clicked open (it holds the keys; Esc closes it) */
  pinned: boolean;
  /** UM-R-F (c3) — the profile whose card a click pinned, whether its card shows or another circle peeks over it;
   * absent, the open card's while `pinned` (the catalog) */
  pinnedProfile?: string | null | undefined;
  /** the plan the pointer is on in the open popover (its meter key) */
  focus: string | null;
  /** the open popover's head: the reading's age, or "Reading usage…" */
  read: string;
  /** the pointer is on the add: its card shows, unless the limit moment stands in its place */
  addOpen: boolean;
  /** Settings can be opened from here (it is not open already) */
  canAdd: boolean;
  /** Settings can be opened on one profile's page (it is not open already): a popover's Sign in and Agent Profiles… */
  canOpen: boolean;
  /** the usage door can read a sign-in again: a popover's Retry and its head's ↻ */
  canRetry: boolean;
  /** UM-6 — the profiles whose head's ↻ is reading their usage again (their set ids); absent, none */
  refreshing?: ReadonlySet<string> | undefined;
  /** UM-5a — the chosen plan and its twins (union keys), or null: the popover's rows draw pressed, the others dim */
  chosenPlanFamily: readonly string[] | null;
  /** UM-5a — choose a plan by its union key (a row or an arc), or null to clear */
  onChoosePlan: (key: string | null) => void;
  /** the limit moment (UM-D23), beside the add while it is due; it says nothing when it is not */
  moment?: ReactNode;
  /** the stage's cards layer (§8 "Where the cards stand"), over the terminals; absent, the cards stand in place */
  cardLayer?: HTMLElement | null | undefined;
  /** the column's own element: the controller finds a circle through it to hand the keyboard home */
  columnRef?: Ref<HTMLDivElement> | undefined;
  /** the pointer came onto a circle (its profile's id) or the add (`ADD_TARGET`), or left them (null) */
  onPoint: (target: string | null) => void;
  /** UM-R-F (c4) — focus came onto a circle or its card (its profile's id) or the add (`ADD_TARGET`), or left them
   * (null); the controller counts only the keyboard's (a press's focus is the pointer's). Absent (the catalog), focus
   * shows nothing */
  onKeyboardTarget?: ((target: string | null) => void) | undefined;
  onCircle: (setId: string) => void;
  onClose: () => void;
  onFocusPlan: (key: string | null) => void;
  onAdd: () => void;
  onOpenProfile: (setId: string) => void;
  onRetry: (profileIds: readonly string[]) => void;
  /** UM-6 — a card's ↻: read this profile's sign-ins again (its set id, and the sign-ins its plans are read by) */
  onRefresh?: ((setId: string, profileIds: readonly string[]) => void) | undefined;
  /** DV-D4 A (§8 "By machine") — every desktop's pill, with a second desktop; absent or one, the one pill above */
  homes?: readonly ColumnHome[] | undefined;
  /** the desktop lens (Godview's desktop filter): the desktop whose pill wears the lens ring */
  chosenDesk?: string | null | undefined;
  /** a click on a desktop's cap (its roster id) */
  onCap?: ((home: string) => void) | undefined;
  /** the clock a cap's card says its words at (epoch ms) */
  now?: number | undefined;
}

/** A desktop's cap in words: its name and its line (§8 "By machine": "Mac mini: 2 waiting for you"). */
function capWords(home: Home, now: number): string {
  if (home.state !== "awake" || home.sessions === null)
    return `${home.name}: ${homeLine(home, now).words}`;
  const total = sessionTotal(home.sessions);
  const line =
    home.sessions.waiting > 0
      ? `${home.sessions.waiting} waiting for you`
      : total === 0
        ? "No sessions"
        : `${total} ${total === 1 ? "session" : "sessions"}`;
  return `${home.name}: ${line}`;
}

/** The cap's dot: orange while a session there waits for you, green while one works, the ink at 34% while all idle;
 * hollow while it sleeps. */
function capDot(home: Home): "waiting" | "working" | "idle" | "asleep" {
  if (home.state !== "awake") return "asleep";
  if (home.sessions !== null && home.sessions.waiting > 0) return "waiting";
  if (home.sessions !== null && home.sessions.working > 0) return "working";
  return "idle";
}

/** The column's circle size (§8: "a 40 round button holding the profile's Bands circle at 40"). */
export const COLUMN_CIRCLE = 40;

/** What a circle holds, in words: "Work, tightest 42%"; with nothing on it, the Bands circle's own words for that
 * (`bandsLabel`, §8 "Honest states"), "Work: usage unavailable" or "No meters" after its name; and its name alone while
 * its plans are on their way or need you (unruled, ‹for James›). */
function circleState({ set, meters }: ColumnCircle): string {
  const tightest = meters.tightest;
  if (tightest !== undefined) {
    return `${set.label}, tightest ${Math.round(tightest.tightest.line.usedPercent)}%`;
  }
  if (meters.entries.some((entry) => entry.kind !== "no-meter")) return set.label;
  const said = bandsLabel(meters.entries);
  return said === "No meters" ? `${set.label}, no meters` : said;
}

/** A circle in words (§9 "Said and not drawn"): what it holds, and with several profiles its lens. */
export function circleWords(circle: ColumnCircle, lens: boolean, chosen: boolean): string {
  const toggle = !lens
    ? ""
    : chosen
      ? ", showing only its sessions"
      : ", click to show only its sessions";
  return `${circleState(circle)}${toggle}`;
}

export function ProfilesColumnView({
  circles,
  lens,
  chosen,
  open,
  pinned,
  pinnedProfile,
  focus,
  read,
  addOpen,
  canAdd,
  canOpen,
  canRetry,
  refreshing,
  chosenPlanFamily,
  onChoosePlan,
  moment,
  cardLayer,
  columnRef,
  onPoint,
  onKeyboardTarget,
  onCircle,
  onClose,
  onFocusPlan,
  onAdd,
  onOpenProfile,
  onRetry,
  onRefresh,
  homes,
  chosenDesk = null,
  onCap,
  now = Date.now(),
}: ProfilesColumnViewProps): ReactElement {
  const popoverId = useId();
  // UM-R-F (c3; §8 "A circle"): the circle the pin holds wears the quiet tell, under a peek too
  const held = pinnedProfile !== undefined ? pinnedProfile : pinned ? open : null;
  const listRef = useRef<HTMLDivElement>(null);
  // DV-D4 A: a pill per desktop holds no scroller of its own; more pills than the room holds is an open call in
  // DESIGN.md §8 "By machine" (DV-5, 2026-12-01)
  const several = homes !== undefined && homes.length > 1;
  useOverflowMark(
    listRef,
    !several && cardLayer !== null && cardLayer !== undefined,
    circles.length,
  );
  const circleItem = (circle: ColumnCircle): ReactElement => {
    const id = circleKey(circle);
    const isChosen = lens && chosen === id;
    const isOpen = open === id;
    return (
      // the pointer or the keyboard on a circle or its popover shows the popover; the circle is the control
      <div
        key={id}
        className="vf-profiles-item"
        data-profile={id}
        {...(isOpen && pinned ? { "data-pinned": "" } : {})}
        onPointerEnter={() => onPoint(id)}
        onPointerLeave={() => onPoint(null)}
        onFocus={() => onKeyboardTarget?.(id)}
        onBlur={(event) => {
          if (!keepsKeyboard(event.relatedTarget, event.currentTarget, id, PROFILES_PARTS)) {
            onKeyboardTarget?.(null);
          }
        }}
        onKeyDown={
          isOpen
            ? (event) => cardKeys(event, cardLayer, id, pinned, onClose, PROFILES_PARTS)
            : undefined
        }
      >
        <button
          type="button"
          className="vf-profiles-circle"
          aria-label={circleWords(circle, lens, isChosen)}
          {...(lens ? { "aria-pressed": isChosen } : {})}
          aria-expanded={isOpen}
          {...(isOpen ? { "aria-controls": popoverId } : {})}
          {...(isOpen ? { "data-open": "" } : {})}
          {...(held === id ? { "data-pinned": "" } : {})}
          onClick={() => onCircle(id)}
        >
          <BandsCircle
            geometry={bandsGeometry(COLUMN_CIRCLE, circle.meters.entries, {
              centre: "glyph",
              hotDot: true,
            })}
            profile={circle.set}
            machine={circle.machine}
          />
        </button>
        {isOpen ? (
          <CardStand layer={cardLayer} parts={PROFILES_PARTS} profile={id}>
            <ProfilePopoverView
              id={popoverId}
              circle={circle}
              lens={lens}
              chosen={isChosen}
              focus={focus}
              read={read}
              canOpen={canOpen && circle.peer !== true}
              canRetry={canRetry && circle.peer !== true}
              refreshing={refreshing?.has(id) === true}
              chosenPlanFamily={chosenPlanFamily}
              onChoosePlan={onChoosePlan}
              onClose={onClose}
              onFocusPlan={onFocusPlan}
              onOpenProfile={onOpenProfile}
              onRetry={onRetry}
              peer={circle.peer === true}
              {...(onRefresh !== undefined && circle.peer !== true
                ? { onRefresh: (profileIds: readonly string[]) => onRefresh(id, profileIds) }
                : {})}
            />
          </CardStand>
        ) : null}
      </div>
    );
  };

  const addItem = (
    <div key="add" className="vf-profiles-item vf-profiles-add-item">
      {/* the pointer or the keyboard on the add shows its card; the add is the control. The limit card beside it is
            not the add. */}
      <div
        className="vf-profiles-add-zone"
        onPointerEnter={() => onPoint(ADD_TARGET)}
        onPointerLeave={() => onPoint(null)}
        onFocus={() => onKeyboardTarget?.(ADD_TARGET)}
        onBlur={(event) => {
          if (
            !keepsKeyboard(event.relatedTarget, event.currentTarget, ADD_TARGET, PROFILES_PARTS)
          ) {
            onKeyboardTarget?.(null);
          }
        }}
        onKeyDown={
          addOpen && canAdd
            ? (event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                onClose();
              }
            : undefined
        }
      >
        <button
          type="button"
          className="vf-profiles-add"
          aria-label={PROFILES_WORDS.add}
          disabled={!canAdd}
          onClick={onAdd}
        >
          <FieldGlyph name="plus" size={17} />
        </button>
        {addOpen && canAdd ? (
          <CardStand layer={cardLayer} parts={PROFILES_PARTS} card="add">
            <div className="vf-profiles-addcard" role="tooltip">
              <b>{PROFILES_WORDS.add}</b>
              <p>{`${PROFILES_WORDS.offer} ${PROFILES_WORDS.fact}`}</p>
              <span className="vf-profiles-addcard-foot">
                <FieldGlyph name="gear" size={11} />
                Opens Settings → Agent Profiles on New profile…
              </span>
            </div>
          </CardStand>
        ) : null}
      </div>
      <div className="vf-profiles-moment">{moment}</div>
    </div>
  );

  const capItem = ({ home }: ColumnHome): ReactElement => {
    const target = capTarget(home.id);
    const isOpen = open === target;
    const chosenCap = chosenDesk === home.id;
    const total = home.sessions === null ? null : sessionTotal(home.sessions);
    return (
      <div
        className="vf-profiles-item vf-profiles-cap-item"
        data-profile={target}
        onPointerEnter={() => onPoint(target)}
        onPointerLeave={() => onPoint(null)}
        onFocus={() => onKeyboardTarget?.(target)}
        onBlur={(event) => {
          if (!keepsKeyboard(event.relatedTarget, event.currentTarget, target, PROFILES_PARTS)) {
            onKeyboardTarget?.(null);
          }
        }}
        onKeyDown={
          isOpen
            ? (event) => cardKeys(event, cardLayer, target, pinned, onClose, PROFILES_PARTS)
            : undefined
        }
      >
        <button
          type="button"
          className="vf-profiles-circle vf-profiles-cap"
          aria-label={capWords(home, now)}
          aria-pressed={chosenCap}
          aria-expanded={isOpen}
          {...(isOpen ? { "data-open": "" } : {})}
          onClick={() => onCap?.(home.id)}
        >
          <span className="vf-profiles-cap-dot" data-state={capDot(home)} />
          {home.state === "awake" && total !== null ? (
            <span className="vf-profiles-cap-count">{total}</span>
          ) : null}
        </button>
        {isOpen ? (
          <CardStand layer={cardLayer} parts={PROFILES_PARTS} profile={target}>
            <div className="vf-profiles-homecard" role="tooltip">
              <HomeCard home={home} now={now} />
            </div>
          </CardStand>
        ) : null}
      </div>
    );
  };

  if (homes !== undefined && homes.length > 1) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: the desktops' pills of buttons, not a fieldset of form inputs
      <div
        ref={columnRef}
        className="vf-profiles-homes"
        role="group"
        aria-label="Agent profiles, by device"
        {...(cardLayer ? { "data-cards": "layer" } : {})}
      >
        {homes.map((entry) => (
          // biome-ignore lint/a11y/useSemanticElements: one desktop's cap and circles, not a fieldset of form inputs
          <div
            key={entry.home.id}
            className="vf-profiles-column"
            role="group"
            aria-label={entry.home.name}
            data-home={entry.home.id}
            {...(entry.home.state !== "awake" ? { "data-asleep": "" } : {})}
            {...(chosenDesk === entry.home.id ? { "data-lens": "" } : {})}
            {...(cardLayer ? { "data-cards": "layer" } : {})}
          >
            {capItem(entry)}
            <div className="vf-profiles-circles">{entry.circles.map(circleItem)}</div>
            {entry.home.self ? addItem : null}
          </div>
        ))}
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a column of buttons — the profiles and the add — not a fieldset of form inputs
    <div
      ref={columnRef}
      className="vf-profiles-column"
      role="group"
      aria-label="Agent profiles"
      {...(cardLayer ? { "data-cards": "layer" } : {})}
    >
      {/* UM-R-F (c6; §8 "The pill"): the circles' own list, which scrolls inside the pill in the stage; the add
          stands after it, at the pill's foot */}
      <div ref={listRef} className="vf-profiles-circles">
        {circles.map(circleItem)}
      </div>
      {addItem}
    </div>
  );
}
