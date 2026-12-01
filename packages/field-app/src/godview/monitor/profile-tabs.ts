import { type AgentProfileSet, NATIVE_PROFILE_SET_ID } from "@vibefield/contracts";
import type { ProfileTab } from "@vibefield/puppeteer-views";
import {
  type Home,
  homeProfiles,
  isOwnProfile,
  NO_SESSIONS,
  peerProfileKey,
  peerProfileOf,
  profileName,
  type SessionCounts,
} from "../../devices/homes";
import { hasCircle } from "../../usage/meters";
import type { MonitorAgent } from "./types";

// AR-S5 — the bar's profile tabs (the agents-settings record's T3), as pure
// functions of the profiles feed and the monitor's rows: which profile a row's
// session runs under, the strip and what a chosen tab recedes. `GodviewMonitor`
// draws them; nothing here dials.

/** The native set's id: the agents' own folders ("This Mac"), as contracts mirrors it from puppeteer. */
export const NATIVE_PROFILE = NATIVE_PROFILE_SET_ID;

/**
 * The profile a row's session runs under, or undefined for a row under none.
 *
 * MV-3b: the row's own word, which is the BACKEND's (`resolveProfileSet`):
 * fieldd's `profileSet` for the run first (puppeteer's own record of the set
 * the run was born under), then the set its sign-in is listed in, then This
 * Mac — the same chain this function walked over the fold's row — and for a
 * terminal the profile its shell was born under (SB-3, fieldd's bindings). A
 * peer's session runs under no profile of this device's: under a chosen tab it
 * recedes (`window-rows.ts` names the owner's set with its desktop, the key a
 * peer's lens holds, DV-D4 A, and this answers undefined for it regardless). A shell whose profile has
 * since been deleted names no tab and recedes too.
 */
export function agentProfileSet(agent: MonitorAgent): string | undefined {
  if (!agent.device.self) return undefined;
  return agent.profileSet;
}

/** The strip is worth drawing once a profile besides This Mac exists: All
 * beside This Mac alone says nothing. */
export function showsProfileTabs(sets: readonly AgentProfileSet[]): boolean {
  return sets.some((set) => set.kind === "managed");
}

/** The tabs, in the feed's order (This Mac first), each with the one orange
 * dot when a session under it is blocked. */
export function profileTabs(
  sets: readonly AgentProfileSet[],
  agents: readonly MonitorAgent[],
): ProfileTab[] {
  const blocked = new Set<string>();
  for (const agent of agents) {
    if (agent.status !== "blocked") continue;
    const set = agentProfileSet(agent);
    if (set !== undefined) blocked.add(set);
  }
  return sets.map((set) => ({
    id: set.id,
    label: set.label,
    kind: set.kind,
    ...(set.glyph !== undefined ? { glyph: set.glyph } : {}),
    isDefault: set.default,
    ...(blocked.has(set.id) ? { blocked: true } : {}),
  }));
}

/** The chosen tab as the feed still has it: a profile deleted while chosen
 * falls back to All (null), and so does every choice while the strip is not
 * drawn. */
export function chosenProfile(
  sets: readonly AgentProfileSet[],
  selected: string | null,
): AgentProfileSet | undefined {
  if (selected === null || !showsProfileTabs(sets)) return undefined;
  return sets.find((set) => set.id === selected);
}

/** DV-5 (DV-D4 A; DESIGN.md §8 "Godview's profiles column", "A peer's circle is a lens too") — each peer's profiles as
 * the Peek's Filter menu and tokens offer them, after this desktop's: a peer's own profile by its machine's name, every
 * other by its name and its machine's ("Night runs · Mac mini"), each named `desktop/profile`, with the one orange dot
 * while a session of it there is blocked (a peer's row carries that key, `window-rows.ts`). */
export function peerProfileTabs(
  homes: readonly Home[],
  agents: readonly MonitorAgent[],
): ProfileTab[] {
  const blocked = new Set<string>();
  for (const agent of agents) {
    if (agent.status === "blocked" && !agent.device.self && agent.profileSet !== undefined)
      blocked.add(agent.profileSet);
  }
  return homes
    .filter((home) => !home.self)
    .flatMap((home) =>
      homeProfiles((home.reading.sets ?? []).filter(hasCircle)).map((set): ProfileTab => {
        const id = peerProfileKey(home.id, set.id);
        return {
          id,
          label: isOwnProfile(set) ? home.name : `${set.label} · ${home.name}`,
          kind: set.kind,
          ...(set.glyph !== undefined ? { glyph: set.glyph } : {}),
          isDefault: false,
          ...(blocked.has(id) ? { blocked: true } : {}),
        };
      }),
    );
}

/** DV-5 — a peer's lens as the stage holds it (`desktop/profile`): its profile, named where homes are drawn and keyed
 * by the lens; while that desktop stands in the roster but its profiles are not read (asleep since this window last
 * read it, or not answered yet) a stand-in named by its machine, so the lens stands; gone with the desktop. */
export function chosenPeerProfile(
  homes: readonly Home[],
  key: string | null,
): AgentProfileSet | undefined {
  const peer = peerProfileOf(key);
  if (peer === null || key === null) return undefined;
  const home = homes.find((each) => each.id === peer.device && !each.self);
  if (home === undefined) return undefined;
  const set = home.reading.sets?.find((each) => each.id === peer.set);
  if (set !== undefined) return { ...set, id: key, label: profileName(home, set), default: false };
  return {
    id: key,
    kind: peer.set === NATIVE_PROFILE_SET_ID ? "native" : "managed",
    label: home.name,
    default: false,
    createdAt: new Date(0).toISOString(),
    personas: [],
  };
}

/** DV-5 — what runs on each desktop, by state, from the window's own rows (every row, no filter applied): a blocked
 * run waits for you, a working one works, the rest are idle. Keyed by the roster's id, this desktop's rows by `here`. */
export function sessionsByDesk(
  agents: readonly MonitorAgent[],
  here: string | undefined,
): ReadonlyMap<string, SessionCounts> {
  const counts = new Map<string, { working: number; waiting: number; idle: number }>();
  for (const agent of agents) {
    const desk = agent.device.self ? here : agent.device.id;
    if (desk === undefined) continue;
    const count = counts.get(desk) ?? { ...NO_SESSIONS };
    if (agent.status === "blocked") count.waiting += 1;
    else if (agent.status === "working") count.working += 1;
    else count.idle += 1;
    counts.set(desk, count);
  }
  return counts;
}
