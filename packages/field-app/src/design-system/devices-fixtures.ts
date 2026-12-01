import {
  AGENT_CATALOG,
  type AgentAccountUsageEntry,
  type AgentPersona,
  type AgentProfileSet,
} from "@vibefield/contracts";
import type { Home, HomeReading, Homes, PhoneDevice, SessionCounts } from "../devices/homes";

// DV (DESIGN.md §8 "The Devices map — the frame's third popup") — the catalog's homes: this MacBook Pro with This
// Mac and Work, a Mac mini with its own profile and Night runs, a Windows box asleep since this morning with the
// reading this window kept of it, and a phone whose home is the Mac mini. The agents are the catalog's own rows (the
// first two it offers profile sign-ins for), so no agent id is written here (R23b). Examples, not anyone's.

export const DEVICES_FIXTURE_NOW = Date.parse("2026-12-01T14:20:00.000Z");
const AT = "2026-09-24T09:41:00.000Z";

const PROFILED = AGENT_CATALOG.filter((row) => row.offers.personas);
const FIRST = PROFILED[0] ?? AGENT_CATALOG[0];
const SECOND = PROFILED[1] ?? FIRST;

function persona(
  profileId: string,
  provider: string,
  kind: AgentPersona["kind"] = "managed",
): AgentPersona {
  return { profileId, provider, label: provider, kind, createdAt: AT };
}

function set(
  id: string,
  label: string,
  personas: AgentPersona[],
  extra: Partial<AgentProfileSet> = {},
): AgentProfileSet {
  return {
    id,
    kind: id === "native" ? "native" : "managed",
    label,
    default: false,
    createdAt: AT,
    personas,
    ...extra,
  };
}

/** A reading of one window: `used` of its `minutes`, resetting `left` minutes after `now`. */
function window(
  id: string,
  label: string,
  used: number,
  minutes: number,
  left: number,
  now: number,
) {
  return {
    id,
    label,
    kind: "window",
    usedPercent: used,
    durationMinutes: minutes,
    resetsAt: new Date(now + left * 60_000).toISOString(),
  };
}

function reading(
  provider: string,
  label: string,
  profileId: string | undefined,
  short: number,
  week: number,
  now: number,
  fetchedAt: number,
): AgentAccountUsageEntry {
  return {
    provider,
    label,
    ...(profileId !== undefined ? { profileId } : {}),
    state: "available",
    metrics: [
      window("five-hour", "5H", short, 300, 150, now),
      window("seven-day", "7D", week, 10_080, 5_760, now),
    ],
    fetchedAt: new Date(fetchedAt).toISOString(),
  } as AgentAccountUsageEntry;
}

const NATIVE = (provider: string): AgentPersona =>
  persona(`${provider}:native-default`, provider, "native-default");

function home(
  partial: Pick<Home, "id" | "name" | "os" | "self" | "state"> & Partial<Home>,
  sets: AgentProfileSet[] | null,
  rows: AgentAccountUsageEntry[],
  at: number | null,
  sessions: SessionCounts | null,
): Home {
  const read: HomeReading = { sets, rows, usageUnavailable: false, at };
  return {
    localId: `local-${partial.id}`,
    lastSeenAt: DEVICES_FIXTURE_NOW,
    appVersion: "0.9.4",
    reading: read,
    sessions,
    ...partial,
  };
}

export function devicesFixtureHomes(state: "busy" | "asleep" | "alone"): Homes {
  const now = DEVICES_FIXTURE_NOW;
  const mbp = home(
    { id: "dev-mbp", name: "MacBook Pro", os: "macos", self: true, state: "awake" },
    [
      set("native", "This Mac", [NATIVE(FIRST.id), NATIVE(SECOND.id)], { default: true }),
      set("work", "Work", [persona(`work-${FIRST.id}`, FIRST.id)], { glyph: "briefcase" }),
    ],
    [
      reading(FIRST.id, FIRST.label, undefined, 34, 22, now, now - 60_000),
      reading(SECOND.id, SECOND.label, undefined, 12, 40, now, now - 60_000),
      reading(FIRST.id, FIRST.label, `work-${FIRST.id}`, 88, 61, now, now - 60_000),
    ],
    now,
    { working: 2, waiting: 1, idle: 1 },
  );
  if (state === "alone") {
    return { homes: [{ ...mbp, sessions: { working: 2, waiting: 0, idle: 1 } }], phones: [] };
  }
  const mini = home(
    { id: "dev-mini", name: "Mac mini", os: "macos", self: false, state: "awake" },
    [
      set("native", "This Mac", [NATIVE(FIRST.id), NATIVE(SECOND.id)]),
      set("night", "Night runs", [persona(`night-${SECOND.id}`, SECOND.id)], { glyph: "moon" }),
    ],
    [
      reading(FIRST.id, FIRST.label, undefined, 58, 44, now, now - 120_000),
      reading(SECOND.id, SECOND.label, undefined, 21, 30, now, now - 120_000),
      reading(SECOND.id, SECOND.label, `night-${SECOND.id}`, 9, 15, now, now - 120_000),
    ],
    now,
    { working: 3, waiting: 0, idle: 2 },
  );
  const asleepSince = now - 6 * 3_600_000;
  const tower = home(
    {
      id: "dev-tower",
      name: "Windows box",
      os: "windows",
      self: false,
      state: state === "asleep" ? "asleep" : "awake",
      lastSeenAt: asleepSince,
    },
    [set("native", "This PC", [NATIVE(SECOND.id)])],
    [reading(SECOND.id, SECOND.label, undefined, 47, 52, now, asleepSince)],
    state === "asleep" ? asleepSince : now,
    state === "asleep" ? null : { working: 1, waiting: 0, idle: 0 },
  );
  const phone: PhoneDevice = {
    id: "dev-phone",
    name: "iPhone",
    state: "awake",
    lastSeenAt: now,
    home: "dev-mini",
  };
  return { homes: [mbp, mini, tower], phones: [phone] };
}
