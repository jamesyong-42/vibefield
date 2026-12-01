import type { DeviceInfo } from "@vibefield/contracts";
import { useEffect, useMemo, useState } from "react";
import { type HomesPort, keptReading } from "./home-reads";
import {
  type HomeReading,
  type Homes,
  homesOf,
  NO_HOMES,
  type SessionCounts,
  stateOf,
} from "./homes";

// DV-3 (DESIGN.md §8 "The Devices map", "What it reads, only while it stands") — THE HOMES, HELD WHILE A READER
// STANDS (PF6): the roster; each awake desktop's reading (this one's, and each peer's through this daemon); and every
// desktop's sessions. An asleep or incompatible peer is not asked: it is drawn from the reading this window kept, at
// its age. Off (`active` false), nothing is held and the last homes stand still.

export interface HomesOptions {
  /** hold the readings and the sessions (the popup while it stands); the roster alone otherwise */
  readonly readings?: boolean;
  readonly sessions?: boolean;
}

export function useHomes(
  port: HomesPort | null,
  active: boolean,
  options: HomesOptions = { readings: true, sessions: true },
): Homes {
  const [roster, setRoster] = useState<readonly DeviceInfo[]>([]);
  const [readings, setReadings] = useState<ReadonlyMap<string, HomeReading>>(() => new Map());
  const [sessions, setSessions] = useState<ReadonlyMap<string, SessionCounts> | null>(null);
  const reads = options.readings !== false;
  const counts = options.sessions !== false;

  useEffect(() => {
    if (port === null || !active) return;
    return port.roster(setRoster);
  }, [port, active]);

  // the desktops to ask: this one, and every awake peer; the rest are drawn from what was kept
  const asked = useMemo(
    () =>
      roster
        .filter((device) => device.phone === undefined)
        .filter((device) => device.self || stateOf(device) === "awake")
        .map((device) => `${device.self ? "1" : "0"}:${device.deviceId}`)
        .sort()
        .join("\n"),
    [roster],
  );

  useEffect(() => {
    if (port === null || !active || !reads || asked === "") return;
    const lets = asked.split("\n").map((entry) => {
      const self = entry.startsWith("1:");
      const device = entry.slice(2);
      return port.reading(device, self, (reading) =>
        setReadings((was) => {
          if (was.get(device) === reading) return was;
          const next = new Map(was);
          next.set(device, reading);
          return next;
        }),
      );
    });
    return () => {
      for (const release of lets) release();
    };
  }, [port, active, reads, asked]);

  useEffect(() => {
    if (port === null || !active || !counts) return;
    return port.sessions(setSessions);
  }, [port, active, counts]);

  return useMemo(() => {
    if (roster.length === 0) return NO_HOMES;
    // a desktop not asked (asleep) is drawn from what this window kept of it
    const withKept = new Map(readings);
    for (const device of roster) {
      if (!withKept.has(device.deviceId))
        withKept.set(device.deviceId, keptReading(device.deviceId));
    }
    return homesOf(roster, withKept, counts ? sessions : null);
  }, [roster, readings, sessions, counts]);
}
