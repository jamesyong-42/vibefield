import {
  type AgentAccountUsageEntry,
  type AgentProfileSet,
  type DeviceInfo,
  NATIVE_PROFILE_SET_ID,
} from "@vibefield/contracts";
import { thisDeviceWord } from "../account/link";
import { osOf } from "../godview/monitor/devices";
import type { MonitorDeviceFacet } from "../godview/monitor/types";

// DV (DESIGN.md §8 "The Devices map — the frame's third popup"; track DV, the page Where Agents Live, ruled
// 2026-12-01) — EVERY DESKTOP IS A HOME FOR AGENTS: its own Agent Profiles, sign-ins and sessions. This is the one
// reading of them all, pure: the roster names each device and says whether it is awake, each desktop's reading (its
// profiles and its meters, this window's last) says what lives there, and the field board across the mesh counts what
// runs there. The Devices map, Godview's column by machine and the Me menu's Devices row draw from it; nothing here
// dials.

/** A device's mark (§8 "The Bands circle", "A home's own profile wears its machine"): the chrome's device marks
 * (`godview/os-marks.tsx`) until The Device Mark is ruled. */
export type HomeOs = MonitorDeviceFacet["os"];

/** DS-L8's states, as a person reads them: a restart is drawn as the device was just before (awake). */
export type HomeState = "awake" | "asleep" | "incompatible";

/** What runs on a desktop, by state: working, waiting for you (blocked), idle. */
export interface SessionCounts {
  readonly working: number;
  readonly waiting: number;
  readonly idle: number;
}

export const NO_SESSIONS: SessionCounts = Object.freeze({ working: 0, waiting: 0, idle: 0 });

export function sessionTotal(counts: SessionCounts): number {
  return counts.working + counts.waiting + counts.idle;
}

/** One desktop's profiles and meters as this window last read them. */
export interface HomeReading {
  /** its Agent Profiles; null until one frame has answered */
  readonly sets: readonly AgentProfileSet[] | null;
  /** its usage rows; null until one frame has answered */
  readonly rows: readonly AgentAccountUsageEntry[] | null;
  /** its usage feed was refused (every circle that would read draws dashed, §8 "Honest states") */
  readonly usageUnavailable: boolean;
  /** when its last frame landed (epoch ms), or null: what a kept reading's age is said from */
  readonly at: number | null;
}

export const NOT_READ: HomeReading = Object.freeze({
  sets: null,
  rows: null,
  usageUnavailable: false,
  at: null,
});

/** A desktop: a home for agents. */
export interface Home {
  /** the roster's id (the mesh's), which `device` routes by */
  readonly id: string;
  /** its stable id (WO-4), which a phone's home names */
  readonly localId: string | undefined;
  readonly name: string;
  readonly os: HomeOs;
  /** this desktop */
  readonly self: boolean;
  readonly state: HomeState;
  readonly lastSeenAt: number;
  /** the VibeField it runs (its slice's `appVersion`) */
  readonly appVersion: string | undefined;
  readonly reading: HomeReading;
  /** what runs there; null while the board has not counted it */
  readonly sessions: SessionCounts | null;
}

/** A phone: no home for agents, tethered to the desktop its product hello last reached. */
export interface PhoneDevice {
  readonly id: string;
  readonly name: string;
  readonly state: HomeState;
  readonly lastSeenAt: number;
  /** its home's roster id, when a desktop has said it (PhoneFact.home) and the roster holds that desktop */
  readonly home: string | undefined;
}

export interface Homes {
  /** this desktop first, then the others in the roster's order */
  readonly homes: readonly Home[];
  readonly phones: readonly PhoneDevice[];
}

export const NO_HOMES: Homes = Object.freeze({ homes: [], phones: [] });

/** A roster row's state as a person reads it (DS-L8): `restarting` is drawn as awake; an older peer's row with no
 * `state` reads from `online`. */
export function stateOf(device: Pick<DeviceInfo, "state" | "online">): HomeState {
  const state = device.state ?? (device.online ? "awake" : "asleep");
  return state === "restarting" ? "awake" : state;
}

/** THE HOMES: each desktop the roster lists (a row with no phone fact; a desktop whose slice has not arrived is still
 * one), with its reading and its sessions, and each phone with its home. */
export function homesOf(
  roster: readonly DeviceInfo[],
  readings: ReadonlyMap<string, HomeReading>,
  sessions: ReadonlyMap<string, SessionCounts> | null,
): Homes {
  const desktops = roster.filter((device) => device.phone === undefined);
  const ordered = [
    ...desktops.filter((device) => device.self),
    ...desktops.filter((device) => !device.self),
  ];
  const homes = ordered.map(
    (device): Home => ({
      id: device.deviceId,
      localId: device.localDeviceId,
      name: device.name,
      os: osOf(device.platform),
      self: device.self,
      state: stateOf(device),
      lastSeenAt: device.lastSeenAt,
      appVersion: device.appVersion,
      reading: readings.get(device.deviceId) ?? NOT_READ,
      sessions: sessions === null ? null : (sessions.get(device.deviceId) ?? NO_SESSIONS),
    }),
  );
  const byLocal = new Map(
    homes.flatMap((home) => (home.localId === undefined ? [] : [[home.localId, home.id] as const])),
  );
  const phones = roster
    .filter((device) => device.phone !== undefined)
    .map(
      (device): PhoneDevice => ({
        id: device.deviceId,
        name: device.name,
        state: stateOf(device),
        lastSeenAt: device.lastSeenAt,
        home: device.phone?.home === undefined ? undefined : byLocal.get(device.phone.home),
      }),
    );
  return { homes, phones };
}

/** Whether the person has a second home: the Devices row's marks, the column's pills and caps (DV-D4: with one
 * desktop the column is exactly today's). */
export function severalHomes(homes: Homes): boolean {
  return homes.homes.length > 1;
}

// ── words (DESIGN.md §8 "The Devices map", §9) ──────────────────────────────

const pad = (n: number): string => String(n).padStart(2, "0");

/** "18:02" today, "Nov 28" before: when an asleep device was last heard, in the person's own time. */
export function lastHeardWords(at: number, now: number): string {
  const when = new Date(at);
  const today = new Date(now);
  const sameDay =
    when.getFullYear() === today.getFullYear() &&
    when.getMonth() === today.getMonth() &&
    when.getDate() === today.getDate();
  return sameDay
    ? `${pad(when.getHours())}:${pad(when.getMinutes())}`
    : when.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** A desktop's word for itself ("This Mac", "This PC"), as the roster's platform says it. */
export function hereWord(home: Pick<Home, "os">): string {
  return thisDeviceWord(home.os === "macos" ? "darwin" : home.os === "windows" ? "win32" : home.os);
}

/** The map's line under a desktop's name, and whether it is in the attention ink. */
export function homeLine(home: Home, now: number): { words: string; attention: boolean } {
  if (home.state === "asleep")
    return {
      words: `Asleep · last heard ${lastHeardWords(home.lastSeenAt, now)}`,
      attention: false,
    };
  if (home.state === "incompatible") return { words: "Another version", attention: false };
  const lead = home.self ? `${hereWord(home)} · ` : "";
  if (home.sessions === null) return { words: `${lead}Reading…`, attention: false };
  if (home.sessions.waiting > 0)
    return { words: `${lead}${home.sessions.waiting} waiting`, attention: true };
  const total = sessionTotal(home.sessions);
  return {
    words: `${lead}${total === 0 ? "No sessions" : plural(total, "session", "sessions")}`,
    attention: false,
  };
}

/** The card's state line: "Awake", "Awake · connected", "Asleep · last heard 18:02". */
export function homeState(home: Home, now: number): string {
  if (home.state === "asleep") return `Asleep · last heard ${lastHeardWords(home.lastSeenAt, now)}`;
  if (home.state === "incompatible") return "Another version of VibeField";
  return home.self ? "Awake" : "Awake · connected";
}

/** A phone's line on the map: its home, by name. */
export function phoneLine(phone: PhoneDevice, homes: readonly Home[], now: number): string {
  if (phone.state === "asleep")
    return `Asleep · last heard ${lastHeardWords(phone.lastSeenAt, now)}`;
  const home = homes.find((each) => each.id === phone.home);
  return home === undefined ? "Awake" : `Home: ${home.name}`;
}

/** The states in words, each after its dot (the card's sessions): "2 working", "1 waiting for you", "3 idle". */
export function sessionWords(
  counts: SessionCounts,
): readonly { state: "working" | "waiting" | "idle"; words: string }[] {
  const out: { state: "working" | "waiting" | "idle"; words: string }[] = [];
  if (counts.working > 0) out.push({ state: "working", words: `${counts.working} working` });
  if (counts.waiting > 0)
    out.push({ state: "waiting", words: `${counts.waiting} waiting for you` });
  if (counts.idle > 0) out.push({ state: "idle", words: `${counts.idle} idle` });
  return out;
}

/** A desktop's OWN profile (its native set, its agents' own folders). */
export function isOwnProfile(set: Pick<AgentProfileSet, "kind" | "id">): boolean {
  return set.kind === "native" || set.id === NATIVE_PROFILE_SET_ID;
}

/** A profile's name where homes are drawn: a peer's own profile goes by its machine's name ("Mac mini"), never "This
 * Mac"; every other profile keeps its own. */
export function profileName(
  home: Pick<Home, "self" | "name">,
  set: Pick<AgentProfileSet, "kind" | "id" | "label">,
): string {
  return isOwnProfile(set) && !home.self ? home.name : set.label;
}

/** The mark a profile's middle wears (DV-D3): its home's machine for the home's own profile; none (its own glyph) for
 * every other. */
export function machineOf(
  home: Pick<Home, "os">,
  set: Pick<AgentProfileSet, "kind" | "id">,
): HomeOs | undefined {
  return isOwnProfile(set) ? home.os : undefined;
}

/** DV-D4 A (§8 "Godview's profiles column", "A peer's circle is a lens too") — a peer's profile as the profile filter
 * names it: its desktop and its id (`desktop/profile`), since profile ids are per desktop. This desktop's profiles keep
 * their bare ids, so a lens chosen before DV still means what it meant. Set ids never hold a `/`
 * (`AgentProfileSetId`), and roster ids are the mesh's ULIDs. */
export function peerProfileKey(device: string, set: string): string {
  return `${device}/${set}`;
}

/** The desktop and profile a peer's lens names, or null for one of this desktop's (a bare id). */
export function peerProfileOf(
  key: string | null | undefined,
): { device: string; set: string } | null {
  if (key === null || key === undefined) return null;
  const at = key.indexOf("/");
  if (at <= 0 || at === key.length - 1) return null;
  return { device: key.slice(0, at), set: key.slice(at + 1) };
}

/** The home's profiles in its own order with its own profile first (§8 "By machine"). */
export function homeProfiles(sets: readonly AgentProfileSet[]): AgentProfileSet[] {
  return [...sets.filter(isOwnProfile), ...sets.filter((set) => !isOwnProfile(set))];
}

/** The foot of a desktop's card: its OS and the VibeField it runs ("macOS · VibeField 0.9.4"). */
export function homeFoot(home: Pick<Home, "os" | "appVersion">): string {
  const os =
    home.os === "macos"
      ? "macOS"
      : home.os === "windows"
        ? "Windows"
        : home.os === "linux"
          ? "Linux"
          : "A desktop";
  return home.appVersion === undefined ? os : `${os} · VibeField ${home.appVersion}`;
}

/** The Me menu's Devices row says its marks in words: "Devices: MacBook Pro, Mac mini, asleep". */
export function devicesRowLabel(homes: readonly Pick<Home, "name" | "state">[]): string {
  if (homes.length === 0) return "Devices";
  return `Devices: ${homes
    .map((home) => (home.state === "asleep" ? `${home.name}, asleep` : home.name))
    .join(", ")}`;
}
