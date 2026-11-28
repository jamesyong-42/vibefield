import {
  type CanvasEngine,
  defineComponent,
  defineQuery,
  type Entity,
  Local,
  Not,
} from "@vibecook/ice";
import {
  AT_WORK_SHARE_LIMITS,
  AtWorkHereFacet,
  type AtWorkSharedRow,
  readAtWorkShared,
} from "@vibefield/contracts";
import { getRendererLogger } from "../../../logging";
import { sentFacets } from "../../presence-senders";
import type { AtWorkObject, AtWorkRow } from "../at-work/at-work-rows";
import { type AtWorkStore, atWorkStore } from "../at-work/at-work-store";
import { type HomeRoster, windowRoster } from "./home-roster";
import type { DeskHomes } from "./homes";

// WO-4 (2026-11-27; WO-D3 A, "your own Macs") — AN AGENT AT WORK ON AN OBJECT THAT LIVES ELSEWHERE, shown on the
// person's other desktops. The at-work feed is the window's own fieldd's
// (`objects.presence.subscribe`, 550a), so another desktop drew no mark for an agent at work where an object lives.
//  - THE HOME WINDOW publishes the at-work rows of its where-made objects that live here into the board's presence room,
//    as a facet of its own presence peer (contracts' `AtWorkHereFacet`): the room fieldd keeps per document admits only
//    this account's own desktops (`presence-room.ts`, `isSelfPeer`), and nobody a board is shared with sees them.
//  - EVERY OTHER WINDOW admits a row only for an object whose home on the board names the desktop that sent it, a desktop
//    its roster names (this account's own) and not this one, and feeds its own at-work store with it (`elsewhere`), so
//    550b's layer draws it as its own. A project's colour is the home's deal, which a peer never reads, so a row is drawn
//    in the neutral pearl: its project's name kept, its deal's ids dropped (DESIGN.md §2.9, amended 2026-11-27).
//  - NOTHING OF IT IS WRITTEN TO THE BOARD: it rides presence, which no save keeps, and it is bounded so a pointer's
//    presence is never dropped for marks.
// WO mend B (2026-11-28), after the panel:
//  - E5: the facet's name, its value, the shared rows and their bounds are contracts' (`AT_WORK_SHARE_LIMITS`).
//  - E11a: a shared row carries no `run` (a run's pane's run is a prop that stays on its Mac, WO-D2 A). The home window
//    deals each run a mark for the share's life (`m1`, `m2`…), and the reader tells agents apart by it.
//  - E4: the device a facet names is the room's word, not the facet's: fieldd hands each inbound snapshot with the peer
//    whose lane carried it (presence-senders.ts), and a row is admitted only where the roster's row for that device names
//    that peer. A window that writes another desktop's id into its own presence is refused; so is a facet the room
//    named no sender for.
//  - K7: a mark says what it says there. A spark's own session and a crew run keep their spark ids, so their words read
//    as on the home ("‹spark›'s crew"), and the row is drawn in the neutral pearl (`elsewhere`), a spark's own included.

/** The facet the rows ride on a window's own presence peer (contracts' `AtWorkHereFacet`): the desktop that says it sends
 * them, by its stable id, and the rows as JSON. A build older than WO-4 skips a facet it does not know (strata: an
 * unknown name is skipped, never projected). */
export const AtWorkHere = defineComponent(AT_WORK_SHARE_LIMITS.FACET, {
  device: "string",
  rows: "string",
});

/** The most one share's JSON may hold (contracts' `AT_WORK_SHARE_LIMITS.BYTES`). */
export const AT_WORK_SHARE_MAX_BYTES = AT_WORK_SHARE_LIMITS.BYTES;

/** One object's rows as they travel: its key on the board, and its agents as another desktop draws them. */
interface SharedObject {
  readonly key: string;
  readonly agents: readonly AtWorkSharedRow[];
}

/** A row as it travels (contracts' `AtWorkSharedRow`): the home's mark for its run in place of the run, the deal's ids
 * dropped, the project's name and the spark ids kept, each cut to its bound. PURE. */
function shared(row: AtWorkRow, mark: string): AtWorkSharedRow {
  const L = AT_WORK_SHARE_LIMITS;
  const name = row.project?.name;
  const label = row.lastChange?.label;
  return {
    mark,
    handle: row.handle.slice(0, L.HANDLE_CHARS),
    agent: row.agent.slice(0, L.AGENT_CHARS),
    state: row.state,
    since: row.since,
    ...(label === undefined ? {} : { lastChange: { label: label.slice(0, L.LABEL_CHARS) } }),
    ...(name === undefined ? {} : { project: { name: name.slice(0, L.PROJECT_CHARS) } }),
    ...(row.spark === undefined ? {} : { spark: row.spark }),
    ...(row.startedBy === undefined ? {} : { startedBy: row.startedBy }),
  };
}

/** The rows a home window shares: its where-made objects that live here, each with its agents, in the feed's order, as
 * JSON within the bound ("" for none). `markOf` deals each run its mark for the share. */
function sharedOf(
  engine: CanvasEngine,
  docId: string,
  homes: DeskHomes,
  store: AtWorkStore,
  markOf: (run: string) => string,
): string {
  if (homes.engine !== engine) return "";
  const out: SharedObject[] = [];
  let bytes = 2;
  for (const object of store.current(docId).objects.values()) {
    if (homes.stateOf(object.key) !== "here") continue;
    if (object.key.length > AT_WORK_SHARE_LIMITS.KEY_CHARS) continue;
    const agents = object.agents
      .slice(0, AT_WORK_SHARE_LIMITS.AGENTS)
      .map((row) => shared(row, markOf(row.run)));
    const one: SharedObject = { key: object.key, agents };
    const size = new TextEncoder().encode(JSON.stringify(one)).byteLength + 1;
    if (bytes + size > AT_WORK_SHARE_MAX_BYTES) break;
    bytes += size;
    out.push(one);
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
  /** each run's mark for the share's life, dealt in order; a run that left gives its mark up (WO mend B) */
  let marks = new Map<string, string>();
  let dealt = 0;
  const markOf =
    (live: Map<string, string>) =>
    (run: string): string => {
      let mark = live.get(run) ?? marks.get(run);
      if (mark === undefined) {
        dealt += 1;
        mark = `m${dealt.toString(36)}`;
      }
      live.set(run, mark);
      return mark;
    };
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
    if (stopped) return;
    const live = new Map<string, string>();
    const rows = sharedOf(engine, docId, homes, store, markOf(live));
    marks = live;
    write(rows);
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

/** One shared row as this window's at-work store reads it: its words, the home's mark in place of a run (named by the
 * desktop that dealt it, so two desktops' marks never meet), and drawn as from elsewhere (the neutral pearl). PURE. */
function rowOf(device: string, row: AtWorkSharedRow): AtWorkRow {
  return {
    run: `elsewhere:${device}:${row.mark}`,
    handle: row.handle,
    agent: row.agent,
    state: row.state,
    since: row.since,
    ...(row.lastChange === undefined ? {} : { lastChange: { label: row.lastChange.label } }),
    ...(row.project === undefined ? {} : { project: { name: row.project.name } }),
    ...(row.spark === undefined ? {} : { spark: row.spark }),
    ...(row.startedBy === undefined ? {} : { startedBy: row.startedBy }),
    elsewhere: true,
  };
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
  let queued = false;
  let stopped = false;
  const read = (): void => {
    queued = false;
    if (stopped) return;
    const here = homes.device();
    const objects = new Map<string, AtWorkObject>();
    const presence = engine.docs.presence();
    if (here !== undefined && roster.ready() && presence !== undefined) {
      const session = engine.docs.current();
      for (const sent of sentFacets(presence)) {
        const said = AtWorkHereFacet.safeParse(sent.value);
        if (!said.success) continue;
        const device = said.data.device;
        if (device === here || roster.named(device) === undefined) continue;
        // WO mend B (2026-11-28): the room's word: the peer that sent it is the desktop it names
        const peer = roster.peerOf(device);
        if (peer === undefined || sent.from === undefined || peer !== sent.from) continue;
        for (const one of readAtWorkShared(said.data.rows)) {
          const e = session?.store.resolve(one.key as never) as Entity | undefined;
          // its home on this board names the desktop that sent it, and it lives there, as this window reads it
          if (e === undefined || homes.stateOf(one.key) !== "elsewhere") continue;
          if (homes.homeOf(one.key)?.device !== device) continue;
          const had = objects.get(one.key);
          const agents = [
            ...(had?.agents ?? []),
            ...one.agents
              .map((agent) => rowOf(device, agent))
              .filter((agent) => !had?.agents.some((a) => a.run === agent.run)),
          ];
          // refs are each desktop's own (OB-L1): an object from elsewhere has none here
          objects.set(one.key, { ref: "", key: one.key, agents });
        }
      }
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
