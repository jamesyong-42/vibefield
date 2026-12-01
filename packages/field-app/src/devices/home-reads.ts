import {
  AgentAccountUsageBatch,
  AgentFieldRow,
  AgentsProfileSetsListResult,
  DeviceInfo,
} from "@vibefield/contracts";
import { type FielddClient, holdFeed } from "@vibefield/fieldd-client";
import { type HomeReading, NOT_READ, type SessionCounts } from "./homes";

// DV-2 / DV-3 (DESIGN.md §8 "The Devices map", "What it reads, only while it stands"; "Godview's profiles column",
// "By machine") — WHAT THIS WINDOW READS OF EACH HOME. A desktop's profiles and meters are its own, and since DV-2 a
// peer's are asked of it through this daemon (`device`, D35): `agents.profileSets.subscribe` and
// `agents.usage.subscribe`, each the window's shared feed (`holdFeed`, item 473), held only while a reader holds it
// (PF6). The peer answers from what it holds and reads nothing again for us (fieldd's door). What a reader last heard
// of each desktop is KEPT for the window's life, so a desktop that has since gone to sleep is still drawn as it was,
// at its age (§8 "The Bands circle" keeps a stale reading). The sessions are the field board across the mesh
// (`agent.subscribe {projection: "field", scope: "mesh"}`), counted by state per desktop.

const RosterList = DeviceInfo.array();

/** What a reader of one home hears: its reading as it stands, each time it moves. */
export type ReadingListener = (reading: HomeReading) => void;

/** The doors a reader of homes needs, as verbs (the monitor door's law, GT-D17): each returns its dispose. */
export interface HomesPort {
  /** the roster (`device.subscribe`): whole lists, the newest one standing; an unreadable list is dropped */
  roster(listener: (devices: readonly DeviceInfo[]) => void): () => void;
  /** one desktop's reading: `self` for this desktop (no `device`), else its roster id */
  reading(device: string, self: boolean, listener: ReadingListener): () => void;
  /** every desktop's sessions, counted by state, by roster id (`null` until the board has answered) */
  sessions(listener: (counts: ReadonlyMap<string, SessionCounts> | null) => void): () => void;
}

/** The window's kept readings, by roster id: what a reader last heard of each desktop. */
const kept = new Map<string, HomeReading>();

/** The reading this window last heard of a desktop, or none (a desktop never read in this window). */
export function keptReading(device: string): HomeReading {
  return kept.get(device) ?? NOT_READ;
}

/** Tests: a window starts with nothing kept. */
export function forgetKeptReadings(): void {
  kept.clear();
}

function keep(device: string, next: HomeReading): HomeReading {
  kept.set(device, next);
  return next;
}

/** The homes' doors over the window's client (any client that subscribes holds a feed, item 473). */
export function homesPortOver(client: FielddClient, now: () => number = Date.now): HomesPort {
  return {
    roster: (listener) =>
      // asked with no params, as every roster holder in the window asks it (one shared feed, doors.ts)
      holdFeed(client, "device.subscribe", undefined, (next) => {
        if (next.status !== "live") return;
        const parsed = RosterList.safeParse(next.data);
        if (parsed.success) listener(parsed.data);
      }),
    reading: (device, self, listener) => {
      const params = self ? {} : { device };
      let reading = keptReading(device);
      listener(reading);
      const tell = (next: HomeReading): void => {
        reading = keep(device, next);
        listener(reading);
      };
      const letSets = holdFeed(client, "agents.profileSets.subscribe", params, (next) => {
        if (next.status !== "live") return;
        const parsed = AgentsProfileSetsListResult.safeParse(next.data);
        if (parsed.success) tell({ ...reading, sets: parsed.data.sets, at: now() });
      });
      const letUsage = holdFeed(client, "agents.usage.subscribe", params, (next) => {
        if (next.status === "error") {
          // a refusal keeps what was heard and says the meters cannot be read now (§8 "Honest states")
          if (!reading.usageUnavailable) tell({ ...reading, usageUnavailable: true });
          return;
        }
        if (next.status !== "live") return;
        const parsed = AgentAccountUsageBatch.safeParse(next.data);
        if (parsed.success)
          tell({ ...reading, rows: parsed.data.entries, usageUnavailable: false, at: now() });
      });
      return () => {
        letSets();
        letUsage();
      };
    },
    sessions: (listener) => {
      const board = new MeshCounts();
      let stopped = false;
      let stop: (() => void) | null = null;
      listener(null);
      client
        .subscribe("agent.subscribe", { projection: "field", scope: "mesh" }, (payload, kind) => {
          if (stopped) return;
          board.frame(payload, kind === "snapshot" ? "snapshot" : "delta");
          listener(board.counts());
        })
        .then(
          (opened) => {
            if (stopped) {
              opened.unsubscribe();
              return;
            }
            stop = opened.unsubscribe;
            board.open(opened.snapshot);
            listener(board.counts());
          },
          // a board the daemon will not open is said as none counted (the map's "Reading…"), never as no sessions
          () => undefined,
        );
      return () => {
        stopped = true;
        stop?.();
      };
    },
  };
}

/** Is a field row one that runs now? A run whose PTY is gone is no session of the map's. */
function runs(row: AgentFieldRow): boolean {
  return row.alive;
}

/**
 * THE MESH FIELD BOARD, COUNTED (DS-3's mesh open and frames, `AgentMeshOpen`/`AgentMeshFrame`): each device's rows by
 * run, replaced by its snapshot and moved by its deltas, then counted by state. Each row is read on its own (the
 * tolerant reader): one this build cannot read is passed over. A device that has not answered counts none. A lost
 * frame is healed by that device's next snapshot; nothing here asks again (the counts are the map's, while it stands).
 */
export class MeshCounts {
  readonly #rows = new Map<string, Map<string, AgentFieldRow>>();
  #opened = false;

  open(payload: unknown): void {
    this.#rows.clear();
    this.#opened = true;
    const devices = (payload as { devices?: unknown } | null)?.devices;
    if (!Array.isArray(devices)) return;
    for (const entry of devices) {
      const device = (entry as { device?: unknown })?.device;
      if (typeof device !== "string") continue;
      const snapshot = (entry as { snapshot?: { rows?: unknown } }).snapshot;
      if (snapshot !== undefined) this.#replace(device, snapshot.rows);
      else this.#rows.set(device, this.#rows.get(device) ?? new Map());
    }
  }

  frame(payload: unknown, kind: "snapshot" | "delta"): void {
    if (kind === "snapshot") {
      this.open(payload);
      return;
    }
    const frame = payload as {
      device?: unknown;
      snapshot?: { rows?: unknown };
      delta?: { upserts?: unknown; removed?: unknown };
      state?: unknown;
    } | null;
    const device = frame?.device;
    if (typeof device !== "string") return;
    if (frame?.snapshot !== undefined) {
      this.#replace(device, frame.snapshot.rows);
      return;
    }
    if (frame?.delta !== undefined) {
      const rows = this.#rows.get(device) ?? new Map<string, AgentFieldRow>();
      const removed = Array.isArray(frame.delta.removed) ? frame.delta.removed : [];
      for (const id of removed) if (typeof id === "string") rows.delete(id);
      const upserts = Array.isArray(frame.delta.upserts) ? frame.delta.upserts : [];
      for (const candidate of upserts) {
        const read = AgentFieldRow.safeParse(candidate);
        if (read.success) rows.set(read.data.runtimeRunId, read.data);
        else {
          const id = (candidate as { runtimeRunId?: unknown } | null)?.runtimeRunId;
          if (typeof id === "string") rows.delete(id);
        }
      }
      this.#rows.set(device, rows);
    }
  }

  #replace(device: string, list: unknown): void {
    const rows = new Map<string, AgentFieldRow>();
    if (Array.isArray(list)) {
      for (const candidate of list) {
        const read = AgentFieldRow.safeParse(candidate);
        if (read.success) rows.set(read.data.runtimeRunId, read.data);
      }
    }
    this.#rows.set(device, rows);
  }

  /** Each device's sessions by state: waiting is a blocked run (it needs you), working a working one, and the rest
   * idle. Null before the board has opened. */
  counts(): ReadonlyMap<string, SessionCounts> | null {
    if (!this.#opened) return null;
    const out = new Map<string, SessionCounts>();
    for (const [device, rows] of this.#rows) {
      let working = 0;
      let waiting = 0;
      let idle = 0;
      for (const row of rows.values()) {
        if (!runs(row)) continue;
        if (row.status === "blocked" || row.blockers.length > 0) waiting += 1;
        else if (row.status === "working") working += 1;
        else idle += 1;
      }
      out.set(device, { working, waiting, idle });
    }
    return out;
  }
}
