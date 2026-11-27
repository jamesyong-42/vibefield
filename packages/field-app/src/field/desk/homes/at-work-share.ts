import {
  type CanvasEngine,
  defineComponent,
  defineQuery,
  type Entity,
  Local,
  Not,
} from "@vibecook/ice";
import { getRendererLogger } from "../../../logging";
import { type AtWorkObject, type AtWorkRow, readAtWorkRow } from "../at-work/at-work-rows";
import { type AtWorkStore, atWorkStore } from "../at-work/at-work-store";
import { type HomeRoster, windowRoster } from "./home-roster";
import type { DeskHomes } from "./homes";

// WO-4 (2026-11-27; WO-D3 A, "your own Macs") — AN AGENT AT WORK ON AN OBJECT THAT LIVES ELSEWHERE, shown on the
// person's other desktops. The at-work feed is the window's own fieldd's
// (`objects.presence.subscribe`, 550a), so another desktop drew no mark for an agent at work where an object lives.
//  - THE HOME WINDOW publishes the at-work rows of its where-made objects that live here into the board's presence room,
//    as a facet of its own presence peer (`AtWorkHere`): the room fieldd keeps per document admits only this account's
//    own desktops (`presence-room.ts`, `isSelfPeer`), and nobody a board is shared with sees them.
//  - EVERY OTHER WINDOW admits a row only for an object whose home on the board names the desktop that sent it, a desktop
//    its roster names (this account's own) and not this one, and feeds its own at-work store with it (`elsewhere`), so
//    550b's layer draws it as its own. A project's colour and a spark are the home's deal, which a peer never reads, so
//    a row is drawn in the neutral pearl: its project's name kept, its deal's ids dropped (DESIGN.md §2.9, amended
//    2026-11-27).
//  - NOTHING OF IT IS WRITTEN TO THE BOARD: it rides presence, which no save keeps, and it is bounded so a pointer's
//    presence is never dropped for marks.

/** The facet the rows ride on a window's own presence peer: the desktop that sends them, by its stable id, and the rows
 * as JSON (`SharedObject[]`, bounded). A build older than WO-4 skips a facet it does not know (strata: an unknown name is
 * skipped, never projected). */
export const AtWorkHere = defineComponent("vibefield.desk.atWorkHere", {
  device: "string",
  rows: "string",
});

/** The most one share's JSON may hold: the room carries one snapshot of a window's whole presence, its pointer's
 * included, at most `MESHDATA_LOSSY_MAX_LOGICAL_BYTES` (64 KiB). Objects past it are left out, in the feed's order. */
export const AT_WORK_SHARE_MAX_BYTES = 8_192;
/** The most objects one share's rows are read for on the window that receives them. */
const READ_OBJECTS_MAX = 64;

/** One object's rows as they travel: its key on the board, and its agents as the at-work mark reads them. */
interface SharedObject {
  readonly key: string;
  readonly agents: readonly AtWorkRow[];
}

/** A row as another desktop may draw it (and as it travels): the deal's ids dropped, the project's name kept. PURE. */
function neutral(row: AtWorkRow): AtWorkRow {
  const { project, spark: _spark, startedBy: _startedBy, ...rest } = row;
  return project?.name === undefined ? rest : { ...rest, project: { name: project.name } };
}

/** The rows a home window shares: its where-made objects that live here, each with its agents, in the feed's order, as
 * JSON within the bound ("" for none). */
function sharedOf(
  engine: CanvasEngine,
  docId: string,
  homes: DeskHomes,
  store: AtWorkStore,
): string {
  if (homes.engine !== engine) return "";
  const out: SharedObject[] = [];
  let bytes = 2;
  for (const object of store.current(docId).objects.values()) {
    if (homes.stateOf(object.key) !== "here") continue;
    const shared: SharedObject = { key: object.key, agents: object.agents.map(neutral) };
    const size = JSON.stringify(shared).length + 1;
    if (bytes + size > AT_WORK_SHARE_MAX_BYTES) break;
    bytes += size;
    out.push(shared);
  }
  return out.length === 0 ? "" : JSON.stringify(out);
}

/**
 * The home window's half: the at-work rows of the board's where-made objects that live HERE, published on this window's
 * own presence peer while it has any, taken off when it has none. Followed on the store and on where objects live;
 * written outside any tick (a microtask), into whatever presence session the window holds then. Returns the stop.
 */
export function shareAtWork(deps: {
  readonly engine: CanvasEngine;
  readonly docId: string;
  readonly homes: DeskHomes;
  readonly store?: AtWorkStore;
}): () => void {
  const { engine, docId, homes } = deps;
  const store = deps.store ?? atWorkStore;
  /** what this window's peer carries now, and on which presence session */
  let said = "";
  let on: unknown;
  let queued = false;
  let stopped = false;
  const write = (rows: string): void => {
    const presence = engine.docs.presence();
    if (presence === undefined) {
      said = "";
      on = undefined;
      return;
    }
    if (presence !== on) {
      // a new session carries none of what the old one said
      said = "";
      on = presence;
    }
    const device = homes.device();
    if (rows === said || device === undefined) return;
    const peer = presence.localPeer;
    const carries = engine.world.get(peer, AtWorkHere) !== undefined;
    try {
      if (rows === "") {
        if (carries) presence.eph.removeComponent(peer, AtWorkHere);
      } else if (carries) presence.eph.edit(peer).set(AtWorkHere, { device, rows });
      else presence.eph.addComponent(peer, AtWorkHere, { device, rows });
      said = rows;
    } catch (cause) {
      // the world was mid-walk (a presence write is structural): the next change writes it
      getRendererLogger()
        .child({ component: "desk.homes" })
        .warn(
          "renderer.desk.at_work_share_deferred",
          "The at-work share waits for the next change",
          {
            reason: cause instanceof Error ? cause.message : String(cause),
          },
        );
    }
  };
  const run = (): void => {
    queued = false;
    if (!stopped) write(sharedOf(engine, docId, homes, store));
  };
  const queue = (): void => {
    if (queued || stopped) return;
    queued = true;
    queueMicrotask(run);
  };
  const offStore = store.subscribe(queue);
  const offHomes = homes.subscribe(queue);
  queue();
  return () => {
    stopped = true;
    offStore();
    offHomes();
    write("");
  };
}

const remotesQ = defineQuery([AtWorkHere, Not(Local)]);

/** One share's rows, as far as they read: each object's key and its agents read as the contract says, in the neutral ink;
 * anything else is no row. PURE. */
function readShared(rows: unknown): SharedObject[] {
  if (typeof rows !== "string" || rows === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rows);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: SharedObject[] = [];
  for (const raw of parsed.slice(0, READ_OBJECTS_MAX)) {
    if (typeof raw !== "object" || raw === null) continue;
    const { key, agents } = raw as { key?: unknown; agents?: unknown };
    if (typeof key !== "string" || key === "" || !Array.isArray(agents)) continue;
    const read: AtWorkRow[] = [];
    for (const agent of agents) {
      const row = readAtWorkRow(agent);
      if (row !== null) read.push(neutral(row));
    }
    if (read.length > 0) out.push({ key, agents: read });
  }
  return out;
}

/**
 * Every other window's half: the rows the person's other desktops share, admitted for an object whose home on this board
 * names the desktop that sent them, a desktop this window's roster names (this account's own) and never this one, and fed
 * into this window's at-work store (`elsewhere`) in the neutral ink. Read again when the room's facets move (a reflector,
 * read after its flush), when where objects live moves, and when the roster does. Returns the stop, which takes them away.
 */
export function readAtWorkElsewhere(deps: {
  readonly engine: CanvasEngine;
  readonly docId: string;
  readonly homes: DeskHomes;
  readonly roster?: HomeRoster;
  readonly store?: AtWorkStore;
}): () => void {
  const { engine, docId, homes } = deps;
  const roster = deps.roster ?? windowRoster;
  const store = deps.store ?? atWorkStore;
  const world = engine.world;
  let queued = false;
  let stopped = false;
  const read = (): void => {
    queued = false;
    if (stopped) return;
    const here = homes.device();
    const objects = new Map<string, AtWorkObject>();
    if (here !== undefined && roster.ready()) {
      const session = engine.docs.current();
      world.query(remotesQ).each((batch) => {
        for (const row of batch) {
          const said = world.get(batch.entity(row), AtWorkHere);
          const device = said?.device;
          if (typeof device !== "string" || device === here || roster.named(device) === undefined)
            continue;
          for (const shared of readShared(said?.rows)) {
            const e = session?.store.resolve(shared.key as never) as Entity | undefined;
            // its home on this board names the desktop that sent it, and it lives there, as this window reads it
            if (e === undefined || homes.stateOf(shared.key) !== "elsewhere") continue;
            if (homes.homeOf(shared.key)?.device !== device) continue;
            const had = objects.get(shared.key);
            const agents = [
              ...(had?.agents ?? []),
              ...shared.agents.filter((agent) => !had?.agents.some((a) => a.run === agent.run)),
            ];
            // refs are each desktop's own (OB-L1): an object from elsewhere has none here
            objects.set(shared.key, { ref: "", key: shared.key, agents });
          }
        }
      });
    }
    store.elsewhere(docId, [...objects.values()]);
  };
  const queue = (): void => {
    if (queued || stopped) return;
    queued = true;
    queueMicrotask(read);
  };
  // the room's facets moved (a peer's rows came, changed or went): read after the frame's flush, never inside it
  const offReflector = engine.engine.registerReflector({
    name: "vibefield.desk.atWorkElsewhere",
    observe: { queries: [{ q: remotesQ, cols: [AtWorkHere] }] },
    flush: () => queue(),
  });
  const offHomes = homes.subscribe(queue);
  const offRoster = roster.subscribe(queue);
  queue();
  return () => {
    stopped = true;
    offReflector();
    offHomes();
    offRoster();
    store.elsewhere(docId, []);
  };
}
