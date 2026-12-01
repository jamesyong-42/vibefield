import type { AgentProfileSet } from "@vibefield/contracts";
import { UserFaceView } from "@vibefield/design-kit/face";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode, Ref } from "react";
import { OsMark, PhoneMark } from "../godview/os-marks";
import { BandsCircle } from "../godview/profiles-column/BandsCircle";
import type { FieldUserFace } from "../host";
import { bandsGeometry } from "../usage/bands";
import { hasCircle, type ProfileMeters, planMeters } from "../usage/meters";
import {
  type Home,
  type Homes,
  hereWord,
  homeFoot,
  homeLine,
  homeProfiles,
  homeState,
  machineOf,
  type PhoneDevice,
  phoneLine,
  profileName,
  sessionTotal,
  sessionWords,
} from "./homes";
import { labelShift, MAP, type MapLayout, mapLayout, type Spot, wire } from "./map-layout";
import "./devices.css";

// DV-D2 A (DESIGN.md §8 "The Devices map — the frame's third popup") — THE DEVICES MAP, DRAWN. The view takes plain
// data (the homes, the layout's box, what is chosen) and owns the DOM, the arrival and the keyboard's walk between the
// devices; the controller (`Devices.tsx`) reads the homes and runs the acts. The popup is the Plugins popup's frame;
// the map is your face at the centre with each desktop on a wire around it, each its own profile's Bands circle with
// its machine in the middle, its other profiles beside it and its sessions orbiting; a phone tethered to its home. The
// card beside it says the chosen device.

/** The head's height and the card's width (§8). */
export const DEVICES_HEAD = 64;
export const DEVICES_CARD = 300;

/** The account's line under "Devices": the login and Connected, or "This Mac only". */
export interface DevicesAccount {
  readonly words: string;
  readonly login: boolean;
  readonly connected: boolean;
}

export interface DevicesViewProps {
  readonly open: boolean;
  readonly layout: { readonly width: number; readonly height: number; readonly top: number };
  readonly face: { readonly face: FieldUserFace; readonly seed: string } | null;
  readonly account: DevicesAccount;
  readonly homes: Homes;
  /** this Mac is not connected (TS-D7): the map shows it alone with the onboarding's two ghosts */
  readonly alone: boolean;
  /** the chosen device's roster id (a desktop or a phone) */
  readonly chosen: string | null;
  /** each opening's arrival (§6, TS-D8): a new key plays it again */
  readonly arrival: number;
  readonly reducedMotion: boolean;
  /** the clock the words and the meters are read at (epoch ms) */
  readonly now: number;
  readonly closeRef?: Ref<HTMLButtonElement> | undefined;
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
  readonly onAddDevice: () => void;
  readonly onSettings: () => void;
  readonly onShowInGodview: (home: Home) => void;
  readonly onConnect: () => void;
  readonly onKeyDown?: ((event: KeyboardEvent<HTMLDivElement>) => void) | undefined;
}

/** A desktop's profiles with their meters, its own first; the dashed circle while it has not been read. */
interface HomeCircle {
  readonly set: AgentProfileSet;
  readonly meters: ProfileMeters;
}

function circlesOf(home: Home, now: number): HomeCircle[] {
  const sets = home.reading.sets;
  if (sets === null) return [];
  const at = new Date(now);
  return homeProfiles(sets.filter(hasCircle)).map((set) => ({
    set,
    meters: planMeters(set, home.reading.rows ?? [], at, {
      usage: home.reading.usageUnavailable ? "unavailable" : "available",
    }),
  }));
}

/** How old a kept reading is, said after its plans: "as of 6h ago" (§8 "The Bands circle"). */
function agedWords(at: number | null, now: number): string | null {
  if (at === null) return null;
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 10) return null;
  if (minutes < 60) return `as of ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `as of ${hours}h ago` : `as of ${Math.floor(hours / 24)}d ago`;
}

const px = (value: number): string => `${Math.round(value * 100) / 100}px`;

/** One Bands circle on the ground: a desktop's own (68, its machine in the middle up to 28) or a profile beside it. */
function GroundCircle({
  home,
  circle,
  size,
}: {
  home: Home;
  circle: HomeCircle | undefined;
  size: number;
}): ReactElement {
  if (circle === undefined) {
    // not read yet, or a desktop with no profile to draw: the dashed circle with its machine (§8 "Honest states")
    return (
      <span className="vf-dmap-circle" style={{ width: size, height: size }}>
        <BandsCircle
          geometry={bandsGeometry(size, [], {
            centre: "glyph",
            glyphMax: size >= 60 ? MAP.homeMiddle : 20,
          })}
          machine={home.os}
        />
      </span>
    );
  }
  return (
    <span className="vf-dmap-circle" style={{ width: size, height: size }}>
      <BandsCircle
        geometry={bandsGeometry(size, circle.meters.entries, {
          centre: "glyph",
          hotDot: true,
          glyphMax: size >= 60 ? MAP.homeMiddle : 20,
        })}
        profile={circle.set}
        machine={machineOf(home, circle.set)}
      />
    </span>
  );
}

function Beads({
  home,
  reducedMotion,
}: {
  home: Home;
  reducedMotion: boolean;
}): ReactElement | null {
  const counts = home.sessions;
  if (counts === null || home.state !== "awake") return null;
  const states = [
    ...Array.from({ length: counts.working }, () => "working" as const),
    ...Array.from({ length: counts.waiting }, () => "waiting" as const),
    ...Array.from({ length: counts.idle }, () => "idle" as const),
  ];
  if (states.length === 0) return null;
  const box = (MAP.ring + MAP.bead + 2) * 2;
  const c = box / 2;
  const step = 360 / states.length;
  return (
    <svg
      className="vf-dmap-beads"
      data-still={reducedMotion ? "" : undefined}
      width={box}
      height={box}
      viewBox={`0 0 ${box} ${box}`}
      aria-hidden="true"
    >
      {states.map((state, i) => {
        const deg = ((-90 + i * step) * Math.PI) / 180;
        return (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: a bead is its place on the ring
            key={i}
            data-state={state}
            cx={c + MAP.ring * Math.cos(deg)}
            cy={c + MAP.ring * Math.sin(deg)}
            r={MAP.bead}
          />
        );
      })}
    </svg>
  );
}

function HomeNode({
  home,
  spot,
  index,
  chosen,
  width,
  now,
  reducedMotion,
  onChoose,
}: {
  home: Home;
  spot: Spot;
  index: number;
  chosen: boolean;
  width: number;
  now: number;
  reducedMotion: boolean;
  onChoose: (id: string) => void;
}): ReactElement {
  const circles = circlesOf(home, now);
  const own = circles[0];
  const others = circles.slice(1, 1 + MAP.moonAngles.length);
  const line = homeLine(home, now);
  const shift = labelShift(spot.x, home.name, line.words, width);
  return (
    <button
      type="button"
      className="vf-dmap-node"
      data-kind="home"
      data-id={home.id}
      data-state={home.state}
      aria-pressed={chosen}
      aria-label={`${home.name}, ${line.words}`}
      style={
        {
          left: px(spot.x),
          top: px(spot.y),
          "--vf-dmap-delay": `${Math.min(index, 4) * 90}ms`,
        } as CSSProperties
      }
      onClick={() => onChoose(home.id)}
    >
      <span className="vf-dmap-node-body">
        <span
          className="vf-dmap-hover"
          style={{ width: (MAP.ring + 6) * 2, height: (MAP.ring + 6) * 2 }}
        />
        <Beads home={home} reducedMotion={reducedMotion} />
        <span className="vf-dmap-ground" style={{ width: MAP.home, height: MAP.home }}>
          <GroundCircle home={home} circle={own} size={MAP.home} />
        </span>
        {chosen && <span className="vf-dmap-ring" style={{ width: MAP.home, height: MAP.home }} />}
        {others.map((circle, i) => {
          const deg = ((MAP.moonAngles[i] ?? 0) * Math.PI) / 180;
          return (
            <span
              key={circle.set.id}
              className="vf-dmap-moon"
              title={profileName(home, circle.set)}
              style={{
                left: px(MAP.moonAt * Math.cos(deg) - MAP.moon / 2),
                top: px(MAP.moonAt * Math.sin(deg) - MAP.moon / 2),
                width: MAP.moon,
                height: MAP.moon,
              }}
            >
              <GroundCircle home={home} circle={circle} size={MAP.moon} />
            </span>
          );
        })}
      </span>
      <span
        className="vf-dmap-label"
        style={{ top: px(MAP.ring + 14), transform: `translateX(calc(-50% + ${px(shift)}))` }}
      >
        <span className="vf-dmap-name">{home.name}</span>
        <span className="vf-dmap-line" data-tone={line.attention ? "attention" : undefined}>
          {line.words}
        </span>
      </span>
    </button>
  );
}

function PhoneNode({
  phone,
  spot,
  homes,
  index,
  chosen,
  width,
  now,
  onChoose,
}: {
  phone: PhoneDevice;
  spot: Spot;
  homes: readonly Home[];
  index: number;
  chosen: boolean;
  width: number;
  now: number;
  onChoose: (id: string) => void;
}): ReactElement {
  const line = phoneLine(phone, homes, now);
  const shift = labelShift(spot.x, phone.name, line, width);
  return (
    <button
      type="button"
      className="vf-dmap-node"
      data-kind="phone"
      data-id={phone.id}
      data-state={phone.state}
      aria-pressed={chosen}
      aria-label={`${phone.name}, ${line}`}
      style={
        {
          left: px(spot.x),
          top: px(spot.y),
          "--vf-dmap-delay": `${Math.min(index, 4) * 90}ms`,
        } as CSSProperties
      }
      onClick={() => onChoose(phone.id)}
    >
      <span className="vf-dmap-node-body">
        <span className="vf-dmap-hover" style={{ width: MAP.phone + 12, height: MAP.phone + 12 }} />
        <span className="vf-dmap-phone" style={{ width: MAP.phone, height: MAP.phone }}>
          <PhoneMark size={MAP.phoneMark} />
        </span>
        {chosen && (
          <span className="vf-dmap-ring" style={{ width: MAP.phone, height: MAP.phone }} />
        )}
      </span>
      <span
        className="vf-dmap-label"
        style={{ top: px(MAP.phone / 2 + 10), transform: `translateX(calc(-50% + ${px(shift)}))` }}
      >
        <span className="vf-dmap-name">{phone.name}</span>
        <span className="vf-dmap-line">{line}</span>
      </span>
    </button>
  );
}

/** The wires (§8 "The wires"): from your face's edge to each desktop's ring, a phone's to its home's. */
function Wires({
  layout,
  homes,
  chosen,
  width,
  height,
}: {
  layout: MapLayout;
  homes: Homes;
  chosen: string | null;
  width: number;
  height: number;
}): ReactElement {
  const faceEdge = MAP.face / 2 + 6;
  const ringEdge = MAP.ring + 6;
  const lines: ReactElement[] = [];
  homes.homes.forEach((home, i) => {
    const spot = layout.homes.get(home.id);
    if (spot === undefined) return;
    const [a, b] = wire(layout.face, faceEdge, spot, ringEdge);
    const asleep = home.state !== "awake";
    lines.push(
      <line
        key={`w-${home.id}`}
        className="vf-dmap-wire"
        data-asleep={asleep ? "" : undefined}
        data-chosen={chosen === home.id ? "" : undefined}
        {...(asleep ? {} : { pathLength: 1 })}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        style={{ "--vf-dmap-delay": `${Math.min(i, 4) * 90}ms` } as CSSProperties}
      />,
    );
  });
  homes.phones.forEach((phone, i) => {
    const spot = layout.phones.get(phone.id);
    const home = phone.home === undefined ? undefined : layout.homes.get(phone.home);
    if (spot === undefined || home === undefined) return;
    const [a, b] = wire(spot, MAP.phone / 2 + 4, home, ringEdge);
    lines.push(
      <line
        key={`p-${phone.id}`}
        className="vf-dmap-wire"
        data-chosen={chosen === phone.id ? "" : undefined}
        pathLength={1}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        style={
          { "--vf-dmap-delay": `${Math.min(homes.homes.length + i, 4) * 90}ms` } as CSSProperties
        }
      />,
    );
  });
  layout.ghosts.forEach((ghost, i) => {
    const [a, b] = wire(layout.face, faceEdge, ghost, MAP.ghost / 2 + 6);
    lines.push(
      <line
        key={`g-${ghost.name}`}
        className="vf-dmap-wire"
        data-asleep=""
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        style={{ "--vf-dmap-delay": `${(i + 1) * 90}ms` } as CSSProperties}
      />,
    );
  });
  return (
    <svg
      className="vf-dmap-wires"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {lines}
    </svg>
  );
}

/** A section of the card: its head (a title and a count), and what it holds. */
function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="vf-dmap-sec">
      <h3 className="vf-dmap-sech">
        {title}
        {count !== undefined && <span>{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function ProfileRows({ home, now }: { home: Home; now: number }): ReactElement {
  const circles = circlesOf(home, now);
  if (home.reading.sets === null) {
    return (
      <p className="vf-dmap-note">
        {home.state === "awake" ? "Reading…" : "Its profiles are read when it wakes."}
      </p>
    );
  }
  const aged = home.state === "awake" ? null : agedWords(home.reading.at, now);
  return (
    <ul className="vf-dmap-rows" data-stale={aged !== null ? "" : undefined}>
      {circles.map((circle) => {
        const tightest = circle.meters.tightest;
        const plans = circle.meters.entries.map((entry) => entry.title).join(" · ");
        const line = [plans, aged].filter((part) => part !== null && part !== "").join(" · ");
        return (
          <li key={circle.set.id} className="vf-dmap-row">
            <GroundCircle home={home} circle={circle} size={36} />
            <span className="vf-dmap-row-words">
              <b>{profileName(home, circle.set)}</b>
              <span>{line.length > 0 ? line : "No meters"}</span>
            </span>
            {tightest !== undefined && (
              <span className="vf-dmap-word" data-tone={tightest.hot ? "attention" : undefined}>
                {Math.round(tightest.tightest.line.usedPercent)}%
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A desktop's card (§8 "The card"): the map's, and (DV-D4 A) the column's cap's, which shows no Show in Godview: the
 * cap is that lens already. */
export function HomeCard({
  home,
  alone = false,
  now,
  onShowInGodview,
  onConnect,
}: {
  home: Home;
  alone?: boolean;
  now: number;
  onShowInGodview?: ((home: Home) => void) | undefined;
  onConnect?: (() => void) | undefined;
}): ReactElement {
  const counts = home.sessions;
  const total = counts === null ? 0 : sessionTotal(counts);
  const awake = home.state === "awake";
  const profiles = home.reading.sets?.filter(hasCircle).length;
  return (
    <>
      <div className="vf-dmap-cardhead">
        <OsMark os={home.os} size={22} />
        <div>
          <b>{home.name}</b>
          {home.self && <span className="vf-dmap-tag">{hereWord(home)}</span>}
          <div className="vf-dmap-state">
            <span className="vf-dmap-dot" data-state={awake ? "working" : "asleep"} />
            {alone ? `${hereWord(home)} only` : homeState(home, now)}
          </div>
        </div>
      </div>
      <Section title="Sessions" count={awake && counts !== null ? total : undefined}>
        {!awake ? (
          <p className="vf-dmap-note">
            Its sessions answer when it wakes. What you opened from it stays where you left it.
          </p>
        ) : counts === null ? (
          <p className="vf-dmap-note">Reading…</p>
        ) : total === 0 ? (
          <p className="vf-dmap-note">Nothing runs here now.</p>
        ) : (
          <>
            <div className="vf-dmap-chips">
              {sessionWords(counts).map((each) => (
                <span key={each.state}>
                  <span className="vf-dmap-dot" data-state={each.state} />
                  {each.words}
                </span>
              ))}
            </div>
            {onShowInGodview !== undefined && (
              <button type="button" className="vf-dmap-act" onClick={() => onShowInGodview(home)}>
                <FieldGlyph name="session" size={16} />
                Show in Godview
              </button>
            )}
          </>
        )}
      </Section>
      <Section title="Agent Profiles" count={profiles}>
        <ProfileRows home={home} now={now} />
      </Section>
      {alone ? (
        <Section title="Your other devices">
          <p className="vf-dmap-note">
            Connect them and each becomes a home for agents, with its own profiles and sessions, on
            this map.
          </p>
          <button type="button" className="vf-dmap-act" data-solid="" onClick={() => onConnect?.()}>
            Connect your devices…
          </button>
        </Section>
      ) : (
        <div className="vf-dmap-foot vf-ui-mono">{homeFoot(home)}</div>
      )}
    </>
  );
}

function PhoneCard({
  phone,
  homes,
  now,
}: {
  phone: PhoneDevice;
  homes: readonly Home[];
  now: number;
}): ReactElement {
  const home = homes.find((each) => each.id === phone.home);
  return (
    <>
      <div className="vf-dmap-cardhead">
        <PhoneMark size={22} />
        <div>
          <b>{phone.name}</b>
          <div className="vf-dmap-state">
            <span
              className="vf-dmap-dot"
              data-state={phone.state === "awake" ? "working" : "asleep"}
            />
            {phone.state === "awake" ? "Awake" : phoneLine(phone, homes, now)}
          </div>
        </div>
      </div>
      <Section title="Its home">
        {home === undefined ? (
          <p className="vf-dmap-note">No desktop has said which one it reaches.</p>
        ) : (
          <div className="vf-dmap-home">
            <OsMark os={home.os} size={20} />
            <span className="vf-dmap-row-words">
              <b>{home.name}</b>
              <span className="vf-dmap-wrap">
                Its field comes through here: Godview, History and Chat on the phone read this
                computer.
              </span>
            </span>
          </div>
        )}
      </Section>
      <p className="vf-dmap-note vf-dmap-phone-note">
        A phone holds no profiles and runs no sessions; it answers yours.
      </p>
    </>
  );
}

export function DevicesView(props: DevicesViewProps): ReactElement {
  const { open, layout, face, account, homes, alone, chosen, arrival, reducedMotion, now } = props;
  const width = Math.max(0, layout.width - DEVICES_CARD - 1);
  const height = Math.max(0, layout.height - DEVICES_HEAD - 1);
  const shownHomes: Homes = alone
    ? { homes: homes.homes.filter((home) => home.self), phones: [] }
    : homes;
  const map = mapLayout(width, height, shownHomes.homes, shownHomes.phones, alone);
  const chosenHome = shownHomes.homes.find((home) => home.id === chosen) ?? shownHomes.homes[0];
  const chosenPhone = shownHomes.phones.find((phone) => phone.id === chosen);
  return (
    <div className="vf-dmap" data-open={open ? "true" : "false"}>
      {/* the scrim is a pointer's way out; Esc is the keyboard's */}
      <div className="vf-dmap-scrim" aria-hidden="true" onClick={props.onClose} />
      {open && (
        <div
          className="vf-dmap-pop"
          role="dialog"
          aria-modal="true"
          aria-label="Devices"
          style={{ width: layout.width, height: layout.height, top: layout.top }}
          onKeyDown={props.onKeyDown}
        >
          <div className="vf-dmap-head">
            <FieldGlyph name="mesh" size={18} />
            <div className="vf-dmap-title">
              <b>Devices</b>
              <span className="vf-dmap-acct">
                {account.login ? (
                  <span className="vf-ui-mono">{account.words}</span>
                ) : (
                  account.words
                )}
                {account.connected && (
                  <>
                    {" · "}
                    <i>Connected</i>
                  </>
                )}
              </span>
            </div>
            {!alone && (
              <button type="button" className="vf-dmap-add" onClick={props.onAddDevice}>
                <FieldGlyph name="plus" size={13} />
                Add a device
              </button>
            )}
            <button
              type="button"
              className="vf-dmap-gear"
              aria-label="Settings → Devices"
              title="Settings → Devices"
              onClick={props.onSettings}
            >
              <FieldGlyph name="gear" size={17} />
            </button>
            <button
              ref={props.closeRef}
              type="button"
              className="vf-dmap-esc"
              aria-label="Close Devices"
              onClick={props.onClose}
            >
              <FieldGlyph name="close" size={12} />
              <kbd className="vf-dmap-key">esc</kbd>
            </button>
          </div>
          <div className="vf-dmap-body">
            {/* biome-ignore lint/a11y/useSemanticElements: a group of the devices' buttons, laid out as a picture */}
            <div
              key={arrival}
              className="vf-dmap-map"
              role="group"
              aria-label="Your devices around you"
              data-arriving={reducedMotion ? "still" : ""}
              style={{ width, height }}
            >
              <Wires
                layout={map}
                homes={shownHomes}
                chosen={chosen}
                width={width}
                height={height}
              />
              <span
                className="vf-dmap-face"
                style={{
                  left: px(map.face.x),
                  top: px(map.face.y),
                  width: MAP.face,
                  height: MAP.face,
                }}
              >
                {face !== null && (
                  <UserFaceView
                    emoji={face.face.emoji}
                    frame={face.face.frame}
                    size={MAP.face}
                    seed={face.seed}
                  />
                )}
              </span>
              {map.ghosts.map((ghost, i) => (
                <span
                  key={ghost.name}
                  className="vf-dmap-ghost"
                  style={
                    {
                      left: px(ghost.x),
                      top: px(ghost.y),
                      "--vf-dmap-delay": `${(i + 1) * 90}ms`,
                    } as CSSProperties
                  }
                >
                  <span
                    className="vf-dmap-ghost-disc"
                    style={{ width: MAP.ghost, height: MAP.ghost }}
                  >
                    {ghost.kind === "phone" ? (
                      <PhoneMark size={22} />
                    ) : (
                      <OsMark os="macos" size={22} />
                    )}
                  </span>
                  <span className="vf-dmap-ghost-name">{ghost.name}</span>
                </span>
              ))}
              {shownHomes.homes.map((home, i) => {
                const spot = map.homes.get(home.id);
                return spot === undefined ? null : (
                  <HomeNode
                    key={home.id}
                    home={home}
                    spot={spot}
                    index={i}
                    chosen={chosenPhone === undefined && chosenHome?.id === home.id}
                    width={width}
                    now={now}
                    reducedMotion={reducedMotion}
                    onChoose={props.onChoose}
                  />
                );
              })}
              {shownHomes.phones.map((phone, i) => {
                const spot = map.phones.get(phone.id);
                return spot === undefined ? null : (
                  <PhoneNode
                    key={phone.id}
                    phone={phone}
                    spot={spot}
                    homes={shownHomes.homes}
                    index={shownHomes.homes.length + i}
                    chosen={chosen === phone.id}
                    width={width}
                    now={now}
                    onChoose={props.onChoose}
                  />
                );
              })}
            </div>
            <div className="vf-dmap-card" aria-live="polite">
              {chosenPhone !== undefined ? (
                <PhoneCard phone={chosenPhone} homes={shownHomes.homes} now={now} />
              ) : chosenHome !== undefined ? (
                <HomeCard
                  home={chosenHome}
                  alone={alone}
                  now={now}
                  onShowInGodview={props.onShowInGodview}
                  onConnect={props.onConnect}
                />
              ) : (
                <p className="vf-dmap-note">Reading your devices…</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
