import {
  type CanvasEngine,
  type DocSession,
  defineQuery,
  type Entity,
  guardedTransaction,
  Not,
  Position,
  PrefabId,
  Size,
  Specimen,
} from "@vibecook/ice";
import { type ObjectHome, type ObjectHomeEntry, UnavailableDetails } from "@vibefield/contracts";
import { askAgain } from "../../../reconnect";
import {
  clearStays,
  homeOf,
  keptAtDefaults,
  markOn,
  putBackMisses,
  putBackMissing,
  putBackStands,
  readHome,
  restoreStays,
  sameValue,
  staysAway,
  staysDefaults,
  staysOnBoard,
  typeOfEntity,
  type WhereMadeKind,
  type WhereMadeOf,
  whereMadeOfTypes,
  writeHome,
  writeMoveMark,
} from "./home-cell";
import type { HomeDoor, HomeFrame } from "./home-door";
import { asHost, type CellGuard, guardCells } from "./home-guard";
import { moveStays, notHeld } from "./home-move";
import type { Settle } from "./home-settle";

// WO-2 (2026-11-27) — THE DESK'S HOMES: for each object of a kind that lives where it is made (WO-1), where it lives,
// and the only writes a desktop makes of it: a home stamp for an object made on it, the one-time legacy claim, and
// (WO mend A, 2026-11-28) on the desktop it lives on, its staying props kept off the board. Nothing else is written to a
// board for an object made elsewhere, save one put-back (below) of what this desktop's own move took.
//
// THE STAMP: an object made on this desktop is stamped with this desktop's stable id (fieldd's `localDeviceId`, told by
// the `objects.home.*` doors; never the roster's id, which moves at a relink), `how: "made"`.
//  - How a making on THIS desktop is told from one that arrived (ICE 0.23.0): the store's outbound fires on each sealed
//    LOCAL commit and never on an import, and the session's `subscribeRemote` fires after each import. Each queues one
//    scan as a microtask; an object first seen by a scan that only local commits asked for was made here. A scan an
//    import also asked for (both in one task) stamps nothing new: such an object, homeless, is then claimed as any.
//  - When: in a second transaction, no undo's, in the SAME task as the making, before any timer can run. ICE's own
//    makers (the tray's take and lay, duplicate, the ⌥-drag copy) hand the host no entity inside their transaction (the
//    commit extender is handed the intent, not what it made), so the stamp cannot ride the making's own transaction
//    (WO-2's petition to ICE asks for that hook). The board's save to fieldd is a timer's (the autosave's quiet
//    period), so no save, and no other desktop, ever holds a making without its stamp.
//  - WO mend A (A6): a making while this desktop is not known yet (fieldd has not said its id, or refused to) is stamped
//    at once all the same, with a PROVISIONAL id this window minted (`pending-…`), so no other desktop reads it homeless
//    and claims it; once fieldd says the id, the window stamps it again with it, and what its maker handed over is kept.
//    A provisional home names no desktop the roster knows: elsewhere it is covered, "Another desktop". The cost: a
//    making whose window closes before its desktop is known keeps that provisional home, and no desktop runs it.
//  - The host's own makers (the applier's place: an agent's and the pages room's; a link card dropped as a pane) stamp
//    through `madeHere` right after their spawn. WO-5 (2026-11-27): they spawn with the props that travel alone, and
//    hand `madeHere` the ones that stay (a run's address, a page's address, a phone's binding), which go to this
//    desktop's store once the stamp is written, never to the board. An object ICE made here (a lay, a take, a copy)
//    starts with its kind's defaults for every prop that stays: a copy never carries another object's address.
//  - WO-5: a write of what stays is seen at once (`kept` lays the writes in flight over fieldd's last word), so a kind
//    reads its own write in the frame it made it; one fieldd refuses is taken back, and the kinds are told either way.
//  - Undo of a making takes the object and its home together (strata despawns the object with every cell added to it
//    since); redo brings the object back with every cell it held when undone, its home among them (read on strata 0.13.0,
//    and held by a row): it keeps its home on the making desktop, and the stamp is no undo step of its own.
//
// THE LEGACY CLAIM: an object of a where-made kind with no home was made before homes (or by an older build). The first
// desktop that shows it writes `how: "claimed"`, once (this window never claims a key twice). It does nothing with the
// object until the claim has stood through the settle (home-settle.ts), then reads the home again: its own, it lives here
// (`onStood`), and its staying props move off the board (home-move.ts); another's, it lost, draws it covered and writes
// nothing more. WO mend A (A1): a claim this desktop wrote in an EARLIER session settles again before it stands, whatever
// its store keeps (a round with the peers that began after this session found it).
//
// A LATE LOSS: a desktop that keeps values for an object, or whose claim stood, and then reads another desktop's home (an
// offline claim that lost at a later merge) has lost late: `onLost` (the face's owner closes it), at once. WO mend A4,
// 2026-11-28 (cost 1): the rest (its claim let go, a put-back, a drop) only once the loss has stood `LOSS_WAIT_MS`
// unchanged (a plugin's forge on another desktop reaches here as a peer's word, and that desktop's guard puts it back at
// its next scan: the loss is then gone and nothing was done for it but the face, which opens again; a real one is acted
// on those seconds later; a forge made again after each put-back is petition WO-mendA-2's).
// *Corrected WO mend A5, 2026-11-28 (the window withdrawn):* there is no `LOSS_WAIT_MS` now; a late loss is acted on at
// once. The window waited for a forging desktop's put-back, which arrives in the SAME update as the forge: a scan is a
// microtask of the commit that asks for it, and the board's guard puts a forge back in the forge's own task (home-guard.ts,
// even with no homes running), so both ride one save and no desktop reads the forge alone. Where no put-back comes (a
// same-account peer's forge, a read-only board) no wait would help. And no loss loses a value now (never-drop, below),
// so what a forged loss read here can still cost is its claim let go (it settles again) and a put-back toward the forger,
// not a copy.
// *Corrected WO mend A6, 2026-11-28 (the world's reach, carried):* the guard puts back in the forge's own task only the
// forges it sees (a local commit's, an import whose word it hears), not every one, and "not a copy" holds only for those.
// A plugin that reaches world.inbound can still put an address on the board, or have it lost after 30 days, until strata
// makes its binding private (home-guard.ts; petition WO-mendA-2).
// What it keeps:
//  - kept by a move of its own (`moved`, values that are not its kind's defaults): they may be the object's ONLY copy,
//    since its move cleared them off the board. It keeps them until the board says the desktop the object lives on
//    moved them itself (that desktop's `moved` mark, home-cell.ts). Until then, unless a put-back is on the board already
//    (a TRUE `restored` mark: WO mend A2, R1), it puts back on the board, with its own `restored` mark, what its move TOOK
//    (`took`: the board's own values from before the claim, never a write it made after them): the desktop the object
//    lives on then moves them into its own store, and its mark lifts the put-back. A value written there meanwhile wins
//    over the put-back. The put-back is bounded (ruled 2026-11-28; DESIGN.md §8): only where the winning home is a
//    legacy claim, never a desktop's stamp of an object made after homes. *Corrected WO mend A2, 2026-11-28 (R1, R2):*
//    it was put back once a session; it is put back again whenever the board holds no true put-back (a merge split one,
//    or this desktop's own move cleared it), up to `MAX_PUT_BACKS` a session, and only a put-back that writes a value
//    counts;
//  - never moved off the board (values this desktop kept for an object it made, or a write made while its claim stood
//    and its move had not landed): they may be the only copy, and are left alone, never dropped; they go with the
//    object (A11) or are read again if it comes back to live here;
//  - its kind's defaults alone (and nothing taken off the board that was not): dropped from the store. WO mend A2 (R9):
//    while its kind is not in this window's catalog, nothing can say what is a default, and what it keeps is left alone.
// *Corrected WO mend A5, 2026-11-28 (never-drop):* a loser never drops a copy that holds a value. Where the list above
// drops one (the home's own mark, the board's defaults before the claim) or leaves one alone, the copy is now kept
// PRIVATELY once no put-back is owed for it (`retire`): marked gone while its object is still on the board, so its daemon
// keeps it `GONE_KEEP_MS` from then and lets it go first where the board's entries are needed; never shown, never sent,
// never written to the board; dropped when its object leaves the board, or before a claim of this desktop's takes the
// object again; read again only where the object comes back to live here by the home it had (a forged loss, put back).
// A copy of its kind's defaults alone, with nothing taken, is still dropped: it holds no value. So no route that forges a
// loss (a peer's word, a plugin's import through the world) loses a value here; (3) below reads "kept privately".
// *Corrected WO mend A6, 2026-11-28:* "no route ... loses a value" held only until the copy's 30 days. A forge through the
// world's reach that the guard does not see stands, so the copy kept privately goes at its prune and the value with it: a
// plugin that reaches world.inbound can still put an address on the board, or have it lost after 30 days, until strata
// makes its binding private (home-guard.ts).
// (An object made here loses its home only to a write it did not make: a misbehaving peer, an agent's undo that re-homes
// it. *Corrected WO mend A2, 2026-11-28 (R3):* this also named a later build's home read as none; `how` is a string the
// contract classifies now, so a later build's home reads as one this build cannot read, left alone.)
// Why no interleaving of claims loses a staying value, however many desktops: (1) a move writes the store before it
// clears the board, so a value leaves the board only into a store; (2) a move keeps the board's values as moved only
// where no move has spoken of them, or a TRUE mark says they are a put-back or its own clear (home-cell.ts
// `boardValuesOwn`), so a store never holds another desktop's clear's defaults as the object's values; (3) a store's
// moved values are dropped only once the desktop the object lives on marks that its own move took them, which (1) and
// (2) say holds them; (4) until then the loser puts them back, and puts them back AGAIN while the board holds no true
// put-back, so they reach the board, where the desktop it lives on moves them by (1) and (2).
// *Corrected WO mend A2, 2026-11-28 (R1):* the proof said "two moves of one object leave one mark by the board's
// resolution". They do, but the mark and the cells it speaks of resolve separately: three desktops could leave one's
// clear in the page under another's put-back mark, and the winner kept the clear's defaults as moved. A mark is now true
// only while the board's staying values match its digest (`markOn`), each mark written in the same transaction as the
// values it speaks of; a split reads as a mark that says nothing, so (2) waits and (4) puts back again.
// *Corrected WO mend A3, 2026-11-28 (T1, T2):* the mark is read name by name. A name back at its default where the mark
// left another value is a split, and (2) waits and (4) puts back again, as before; a name whose value is another than
// both (an edit since: an older build's mute) is the board's own and silences nothing, so a put-back under it still
// stands and the desktop it lives on moves it; a name the mark's build did not keep is none of the mark's business.
// What holds R1 is unchanged: no reading keeps a clear's defaults as moved where the mark says a value stood there.
// *Corrected WO mend A4, 2026-11-28 (V1, V2, V3):* (2) the move no longer waits on a split: it leaves a split name, and an
// uncovered one at its default, out of what it keeps and out of its mark (home-cell.ts `boardTake`), and its mark speaks
// only of what its store holds; (3) a loser drops on the home's mark only once every name it took as a value, that the
// mark does not speak of and the board holds at its default, is put back on the board (`lose`'s fill), and never on a
// home's mark it cannot read name by name. So a value only a loser holds reaches the board before that loser lets it go,
// whatever the home's build keeps; the split rows hold by (2)'s leave-out with (3), and by (4) for the losers still away.
//
// ON THE DESKTOP IT LIVES ON (WO mend A, A10): at each scan, for every object that lives here, made or claimed, the
// board's staying props are put back to their kind's defaults wherever they differ (an older build's write, a write
// concurrent with the move, an older build's ⌘Z of the move), after the move where a claim's has not landed. The store
// holds the object's values: what an older build wrote of a staying prop is cleared, never taken. The clear rewrites a
// whole group cell, so a travelling change an older build made in the same cell at the same time can be reverted by it
// (the board keeps one value per cell, the last writer's).
// *Corrected WO mend A2, 2026-11-28 (cost 2):* for a claimed object, "never taken" is now only a re-assert's (a board
// value equal to what its move took: a put-back, an older build's ⌘Z), which is cleared. A different value is an older
// build's fresh write (a navigation there): it is taken into the store first, then cleared, unless this window kept
// that prop itself since it last cleared the board (its own word is the newer one). An object made here keeps the rule.
// *WO mend A3, 2026-11-28 (T3):* "since it last cleared the board" is by prop (a clear of the mute forgets no
// navigation), a value a put-back carries is never taken (a put-back is older than the move), and a json prop is the
// same value whatever its key order.
//
// FAIL CLOSED ONLY WHERE NOTHING IS KNOWN (WO mend A, A8): a window that has never read this
// desktop's homes for the board runs no where-made object (settling, its face covered, UNAVAILABLE's words where fieldd
// refused). One that has read them once keeps its last reading across a dropped subscription to the same fieldd (asked
// again on CP-3's pattern, A5), and homes started again in the same page (a board switched away and back, a desk remounted) begin from
// it (`memory`); the next frame fieldd sends is read over it.
// *Corrected WO mend A2, 2026-11-28 (R4):* this said the reading lasts "across a fieldd restart". A restart replaces the
// window's document (main's boot fence), and the page's memory with it: the homes start from nothing, and what lives
// here runs as soon as fieldd answers (R5: a claim of an earlier session whose move landed runs while it settles again).
//
// KEPT PROPS ARE PRUNED (WO mend A, A11): a kept entry whose object the board no longer holds is marked `gone` in the
// store (and the mark taken back if an undo brings the object back); fieldd drops a gone entry's values at its next start,
// when no ⌘Z of this desktop's windows and no agent's undo (fieldd's shelf, in its memory) can bring the object back.

/** Where an object of a where-made kind lives, as this window reads it now. `settling`: its home is this desktop's by a
 * claim that has not stood yet, or the desktop this window is on is not known yet. `unhomed`: no home (a read-only
 * board, or a scan to come). `unreadable` (WO mend A, A2): a home this build cannot read: not claimed, not run. */
export type HomeState = "here" | "elsewhere" | "settling" | "unhomed" | "unreadable";

export interface DeskHomesDeps {
  readonly engine: CanvasEngine;
  readonly docId: string;
  readonly door: HomeDoor;
  readonly settle: Settle;
  /** the window's reading of a type (undefined: its type definitions) */
  readonly whereMade?: WhereMadeOf;
  readonly now?: () => number;
  /** where a scan is queued (undefined: a microtask) */
  readonly schedule?: (fn: () => void) => void;
  /** where a failed move is asked again (undefined: a timer of `MOVE_RETRY_MS`); answers how to call it off */
  readonly later?: (fn: () => void) => () => void;
  /** this desktop's claim stands, now or from an earlier session (once per session): the object lives here, and its
   * staying props move off the board (WO mend A: the homes run the move themselves, home-move.ts) */
  readonly onStood?: (key: string, e: Entity) => void;
  /** an object this desktop kept values for, or whose claim stood here, lives on another desktop now */
  readonly onLost?: (key: string) => void;
  /** WO mend A: a move or a put-back did not finish (it is asked again) */
  readonly onMoveFailed?: (key: string, cause: unknown) => void;
  /** WO mend A2 (R10): a write of what stays that fieldd refused (a maker's handed props, the board's bound), said */
  readonly onKeepFailed?: (key: string, cause: unknown) => void;
  /** WO mend A2 (cost 3): where this window keeps the provisional ids it stamped makings with, by board, so a later
   * session stamps them again once its desktop is known. Absent: none kept. */
  readonly pending?: PendingHomes;
  /** WO mend A (A8): where this window keeps its last reading of each board's homes, so homes started again in the same
   * page (a board switched away and back, a desk remounted) begin from what was last read rather than from nothing.
   * Absent: none kept (a row's desktops, each its own). */
  readonly memory?: HomeReadings;
  /** BP-S4 (2026-11-28): what this desktop keeps for an object made here beside what its maker handed over (`handed`;
   * undefined: ICE's own makers, which hand none), written with them once its stamp is: a new pane's browser profile, the
   * one used last (profiles/pane-profile.ts `profileAtMaking`). What a maker handed outranks it. A claim takes none. */
  readonly madeStays?: (
    type: string,
    handed: Readonly<Record<string, unknown>> | undefined,
  ) => Readonly<Record<string, unknown>>;
}

/** WO mend A, 2026-11-28 (A8): a board's homes as this window last read them from its fieldd. */
export interface HomeReading {
  readonly device: string;
  readonly entries: readonly ObjectHomeEntry[];
  readonly unread: readonly string[];
}
/** The window's last readings, by board. */
export type HomeReadings = Map<string, HomeReading>;

/** WO mend A2 (cost 3): the provisional ids this desktop's windows stamped makings with, by board. */
export interface PendingHomes {
  load(docId: string): readonly string[];
  save(docId: string, ids: readonly string[]): void;
}

const PENDING_KEY = (docId: string): string => `vibefield.desk.homes.pending.${docId}`;
const PENDING_MAX = 64;

/** The renderer's storage of them (shared by this desktop's windows; storage that throws, or none, keeps nothing). */
export const windowPendingHomes: PendingHomes = {
  load: (docId) => {
    try {
      const raw = globalThis.localStorage?.getItem(PENDING_KEY(docId));
      const ids: unknown = raw === null || raw === undefined ? [] : JSON.parse(raw);
      return Array.isArray(ids)
        ? ids.filter((id): id is string => typeof id === "string" && id.startsWith("pending-"))
        : [];
    } catch {
      return [];
    }
  },
  save: (docId, ids) => {
    try {
      if (ids.length === 0) globalThis.localStorage?.removeItem(PENDING_KEY(docId));
      else
        globalThis.localStorage?.setItem(
          PENDING_KEY(docId),
          JSON.stringify(ids.slice(-PENDING_MAX)),
        );
    } catch {
      // storage refused: a provisional home of this session stays one (the cost DESIGN.md §8 names)
    }
  },
};

export interface DeskHomes {
  readonly engine: CanvasEngine;
  readonly docId: string;
  /** Where the object `key` lives, or undefined: no object of a where-made kind holds that key. */
  stateOf(key: string): HomeState | undefined;
  /** Why no live face may open for `key` here (the live gate's word), or undefined: none in its way. */
  refusal(key: string): string | undefined;
  /** The host made `e` on this desktop (the applier, a card's drop): stamp it now. WO-5 (2026-11-27): `stays`, the props
   * that stay it was made with, go to this desktop's store once the stamp is written (the maker spawned it without them). */
  madeHere(e: Entity, stays?: Readonly<Record<string, unknown>>): void;
  /** This desktop's stable id, once its fieldd said it. */
  device(): string | undefined;
  /** WO mend A, 2026-11-28 (A6): why this desktop is not known, as fieldd refused (UNAVAILABLE's `{service, state}`), or
   * undefined: it is known, or still being asked. */
  unavailable(): UnavailableDetails | undefined;
  /** WO mend A2 (R12): the board is open read-only here (nothing is stamped or claimed on it). */
  boardReadOnly(): boolean;
  /** What this desktop keeps for the object `key`, as its fieldd last said it, with this window's writes in flight laid
   * over it (WO-5, 2026-11-27): a kind reads its own write at once. WO mend A (A9): a claim of this desktop's whose move
   * has not landed reads the board's own staying values under them. */
  kept(key: string): ObjectHomeEntry | undefined;
  /** WO-4 (2026-11-27): the object `key`'s home as its board cell holds it, or undefined: no home, or no such object. */
  homeOf(key: string): ObjectHome | undefined;
  /** WO-4: merge `patch` into what this desktop keeps for `key` (null takes a prop out), through its fieldd. Rejected,
   * nothing written, unless the object lives here. */
  keep(key: string, patch: Readonly<Record<string, unknown>>): Promise<void>;
  /** Told when where an object lives changes (WO mend A, A12: the desktop it lives on too), and (WO-4) when what this
   * desktop keeps changes. */
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

/** WO-4 (2026-11-27): why a write of what stays is refused on a desktop where the object does not live. */
export const NOT_KEPT_HERE =
  "the object does not live on this desktop: nothing is kept for it here";

/** WO mend A: how long a failed move waits before it is asked again. */
export const MOVE_RETRY_MS = 5_000;

/** WO mend A2 (R1): the put-backs one window writes for one object in a session. A put-back is written again only when a
 * merge left the board's values unlike its mark, so this bounds a fight between two losers that never settles. */
export const MAX_PUT_BACKS = 8;

/** WO mend A (A6): what the window says of fieldd's refusal when it names no service or state of its own. */
const REFUSED: UnavailableDetails = { service: "objects.home", state: "refused" };

const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);
const META = { label: "vibefield.home" };
const TIDY_META = { label: "vibefield.home.tidy" };
const RESTORE_META = { label: "vibefield.home.restore" };

/** fieldd's refusal as an honest state: its UNAVAILABLE details, or the doors' own words. */
function unavailableOf(refusal: unknown): UnavailableDetails {
  const { kind, details } = (refusal ?? {}) as {
    readonly kind?: unknown;
    readonly details?: unknown;
  };
  const said = UnavailableDetails.safeParse(details);
  return kind === "UNAVAILABLE" && said.success ? said.data : REFUSED;
}

const randomId = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

export function startDeskHomes(deps: DeskHomesDeps): DeskHomes {
  const { engine, docId, door } = deps;
  const world = engine.world;
  const whereMade = deps.whereMade ?? whereMadeOfTypes;
  const now = deps.now ?? Date.now;
  const schedule = deps.schedule ?? queueMicrotask;
  const later =
    deps.later ??
    ((fn: () => void) => {
      const timer = setTimeout(fn, MOVE_RETRY_MS);
      return () => clearTimeout(timer);
    });
  const session: DocSession | undefined = engine.docs.current();
  /** WO mend A4 (U2): the guard over the board's host cells (made with the session's subscriptions, below) */
  let guard: CellGuard | undefined;

  let device: string | undefined;
  let unavailable: UnavailableDetails | undefined;
  let keptKnown = false;
  const kept = new Map<string, ObjectHomeEntry>();
  /** WO mend A (A5): keys whose kept entry fieldd sent and this build could not read: left alone */
  let unreadKept = new Set<string>();
  /** every key a scan has looked at, this session */
  const seen = new Set<string>();
  /** WO mend A (A6): the id this window stamps a making with while its desktop is not known */
  const provisional = `pending-${randomId()}`;
  /** WO mend A2 (cost 3): the provisional ids this desktop's windows stamped makings of this board with (this one's
   * among them once it stamps one): stamped again with the desktop's id once it is known */
  const ownPending = new Set(deps.pending?.load(docId) ?? []);
  const notePending = (): void => {
    if (ownPending.has(provisional)) return;
    ownPending.add(provisional);
    deps.pending?.save(docId, [...ownPending]);
  };
  /** keys made here while the desktop was not known yet (stamped with `provisional`), and what their maker handed over:
   * stamped again once it is */
  const awaiting = new Map<string, { readonly stays?: Readonly<Record<string, unknown>> }>();
  /** WO-5 (2026-11-27): this window's writes of what stays that fieldd has not answered yet, by key (the newest write's
   * number, so an older answer never takes a newer write away) */
  const inFlight = new Map<
    string,
    { readonly props: Record<string, unknown>; readonly n: number }
  >();
  let writes = 0;
  const claimedOnce = new Set<string>();
  const settling = new Set<string>();
  const stood = new Set<string>();
  const lost = new Set<string>();
  /** WO mend A: a move, a drop or a gone mark in flight, by key; a put-back made this session */
  const moving = new Set<string>();
  const dropping = new Set<string>();
  const marking = new Set<string>();
  /** WO mend A5 (2026-11-28): the copies this window saw kept privately (retired: their gone mark set while their object
   * was on the board and lived elsewhere), let go when their object leaves the board; and the keys this window claims
   * again over one, whose old copy goes before the claim's move */
  const retired = new Set<string>();
  const retaken = new Set<string>();
  /** WO mend A2 (R1): the put-backs this window wrote this session, by key */
  const putBacks = new Map<string, number>();
  /** WO mend A2 (cost 2): the staying props this window kept for a claimed object since it last cleared its board.
   * WO mend A3 (T3): by prop: a clear forgets only the names it took or cleared */
  const keptSinceClear = new Map<string, Set<string>>();
  /** WO mend A3 (T5): objects whose move or clear failed: not asked again at every scan; those asking again can change
   * wait for the retry, the rest for the session */
  const held = new Set<string>();
  const heldForRetry = new Set<string>();
  const states = new Map<string, HomeState>();
  /** WO mend A (A12): the desktop each object living elsewhere lives on, as last judged */
  const elsewhereOn = new Map<string, string>();
  const listeners = new Set<() => void>();
  let pending: { local: boolean; other: boolean } | null = null;
  let disposed = false;
  const offs: (() => void)[] = [];
  let retry: (() => void) | null = null;

  const live = (): DocSession | undefined => {
    const current = engine.docs.current();
    return !disposed && current !== undefined && current === session ? current : undefined;
  };

  const queue = (origin: "local" | "other"): void => {
    if (disposed) return;
    if (pending === null) {
      pending = { local: false, other: false };
      schedule(scan);
    }
    pending[origin] = true;
  };

  const tell = (): void => {
    for (const fn of [...listeners]) fn();
  };

  /** Each object of a where-made kind the board holds, with its durable key. */
  const eachWhereMade = (
    s: DocSession,
    fn: (e: Entity, key: string, kind: WhereMadeKind) => void,
  ): void => {
    world.query(objectsQ).each((batch) => {
      for (const row of batch) {
        const e = batch.entity(row);
        const type = typeOfEntity(world, e);
        const kind = type === undefined ? undefined : whereMade(type);
        if (kind === undefined) continue;
        const key = s.store.keyOf(e) as string | undefined;
        if (key !== undefined) fn(e, key, kind);
      }
    });
  };

  /** `e`'s kind as the board's catalog and the window read it, or undefined: no where-made kind. */
  const kindOf = (e: Entity) => {
    const type = typeOfEntity(world, e);
    const widget = type === undefined ? undefined : engine.catalog.widget(type);
    const kind = type === undefined ? undefined : whereMade(type);
    return widget === undefined || kind === undefined
      ? undefined
      : { widget, travels: kind.travels };
  };

  const homeAs = (how: ObjectHome["how"], as: string): ObjectHome => ({
    device: as,
    at: new Date(now()).toISOString(),
    how,
  });

  /** One transaction, no undo's: stamp each making (its staying props put back where it says so), claim each claim. */
  const write = (
    s: DocSession,
    stamps: readonly { readonly e: Entity; readonly clears: boolean; readonly as: string }[],
    claims: readonly Entity[],
  ): void => {
    // WO mend A4 (U2): the host's own write of its cells (home-guard.ts)
    asHost(() =>
      guardedTransaction(
        s.store,
        world,
        (tx) => {
          for (const { e, clears, as } of stamps) {
            writeHome(tx, world, e, homeAs("made", as));
            if (!clears) continue;
            const kind = kindOf(e);
            if (kind !== undefined) clearStays(tx, world, e, kind.widget, kind.travels);
          }
          if (device !== undefined)
            for (const e of claims) writeHome(tx, world, e, homeAs("claimed", device));
        },
        { undoable: false, meta: META },
      ),
    );
    // what it stamped is known from now (an object first seen in this write)
    for (const { e } of stamps) {
      const key = s.store.keyOf(e) as string | undefined;
      if (key !== undefined) guard?.know(key, e);
    }
  };

  const startSettle = (key: string, since: number, saved = false): void => {
    if (settling.has(key) || disposed) return;
    settling.add(key);
    void deps.settle(docId, since, saved ? { saved: true } : undefined).then(() => {
      settling.delete(key);
      const s = live();
      if (s === undefined) return;
      world.sync();
      const e = s.store.resolve(key as never) as Entity | undefined;
      const home = e === undefined ? undefined : homeOf(world, e);
      // its own: it lives here. Another's: it lost, and has written nothing but its one claim.
      if (
        e !== undefined &&
        home !== undefined &&
        home.device === device &&
        home.how === "claimed"
      ) {
        stood.add(key);
        deps.onStood?.(key, e);
      }
      queue("other");
    });
  };

  const failed = (key: string, cause: unknown): void => {
    deps.onMoveFailed?.(key, cause);
    // WO mend A3 (T5): a failed move or clear is held, never sent again at every scan (each board change)
    held.add(key);
    // WO mend A2 (R10): a refusal that asking again cannot change (the board's bound, a malformed ask) is said, never
    // asked again every few seconds: held for the session
    const kind = (cause as { readonly kind?: unknown } | null)?.kind;
    if (kind === "RESOURCE_EXHAUSTED" || kind === "PRECONDITION_FAILED") return;
    // any other is asked again once, after `MOVE_RETRY_MS`
    heldForRetry.add(key);
    if (retry !== null || disposed) return;
    retry = later(() => {
      retry = null;
      for (const k of heldForRetry) held.delete(k);
      heldForRetry.clear();
      queue("other");
    });
  };

  const drop = (key: string): void => {
    if (dropping.has(key)) return;
    dropping.add(key);
    door.set({ docId, key, drop: true }).then(
      () => dropping.delete(key),
      () => dropping.delete(key), // asked again at the next scan
    );
  };

  /** WO mend A5, 2026-11-28 (never-drop): what a late loser keeps is never dropped. Once no put-back is owed for it, it
   * is kept PRIVATELY: marked gone while its object is still on the board, so its daemon keeps it `GONE_KEEP_MS` from now
   * and lets it go first where the board's entries are needed; never shown (each reader asks that the object live here),
   * never sent to a peer (the `objects.home.*` doors answer this desktop's windows alone), never written to the board.
   * It goes when its object leaves the board (`markGone`), at that prune, or before a claim of this desktop's takes the
   * object again (`scan`); it is read again only if the object comes back to live here by the home it had (a loss a
   * forge made, put back). *Corrected WO mend A6, 2026-11-28 (F5):* fieldd lets it go at its first START after
   * `GONE_KEEP_MS` (its one prune), so a copy waits past them while fieldd runs, gone first where entries are needed. */
  const retire = (key: string): void => {
    retired.add(key);
    if (marking.has(key) || kept.get(key)?.gone === true) return;
    marking.add(key);
    door.set({ docId, key, gone: true }).then(
      () => marking.delete(key),
      () => marking.delete(key), // asked again at the next scan
    );
  };

  /** WO mend A (A1): put back on the board what this desktop's own move took, with its `restored` mark. WO mend A2 (R1,
   * R2): again whenever the board holds no true put-back (one a merge split is put back whole), up to `MAX_PUT_BACKS` a
   * session for one object; only a put-back that writes something counts. */
  const restore = (
    s: DocSession,
    key: string,
    e: Entity,
    took: Readonly<Record<string, unknown>>,
  ): void => {
    const kind = kindOf(e);
    if (kind === undefined || device === undefined || s.readOnly) return;
    const n = putBacks.get(key) ?? 0;
    if (n >= MAX_PUT_BACKS) return;
    const self = device;
    let wrote = false;
    try {
      asHost(() =>
        guardedTransaction(
          s.store,
          world,
          (tx) => {
            const written = restoreStays(tx, world, e, kind.widget, kind.travels, took);
            writeMoveMark(
              tx,
              world,
              e,
              kind.widget,
              kind.travels,
              { device: self, how: "restored" },
              written,
            );
            // R2: only a put-back that puts a value back counts toward the bound; a mark alone spends nothing
            wrote = Object.keys(written).length > 0;
          },
          { undoable: false, meta: RESTORE_META },
        ),
      );
      if (wrote) putBacks.set(key, n + 1);
    } catch (cause) {
      // a value the board refuses stays in the store, never dropped; it is not put back again this session
      putBacks.set(key, MAX_PUT_BACKS);
      deps.onMoveFailed?.(key, cause);
    }
  };

  /** WO mend A4 (V1, V2, V3): put back `names` of what this desktop's move took, values alone (the home's mark stands),
   * within the put-backs' bound; one that writes nothing spends nothing. */
  const fill = (
    s: DocSession,
    key: string,
    e: Entity,
    took: Readonly<Record<string, unknown>>,
    names: ReadonlySet<string>,
  ): void => {
    const kind = kindOf(e);
    if (kind === undefined || s.readOnly) return;
    const n = putBacks.get(key) ?? 0;
    if (n >= MAX_PUT_BACKS) return;
    let wrote = false;
    try {
      asHost(() =>
        guardedTransaction(
          s.store,
          world,
          (tx) => {
            const written = restoreStays(tx, world, e, kind.widget, kind.travels, took, names);
            wrote = Object.keys(written).length > 0;
          },
          { undoable: false, meta: RESTORE_META },
        ),
      );
      if (wrote) putBacks.set(key, n + 1);
    } catch (cause) {
      putBacks.set(key, MAX_PUT_BACKS);
      deps.onMoveFailed?.(key, cause);
    }
  };

  /** A late loss (the header): the face handed over once; what this desktop keeps, given back or dropped. */
  const lose = (s: DocSession, key: string, e: Entity, home: ObjectHome): void => {
    // the face is handed over at once: nothing of an object runs on a desktop it does not live on (WO-4)
    if (!lost.has(key)) {
      lost.add(key);
      deps.onLost?.(key);
    }
    // WO mend A5 (2026-11-28): the rest at once too (the A4 window withdrawn: the header)
    stood.delete(key);
    inFlight.delete(key);
    if (unreadKept.has(key)) return; // what fieldd keeps for it cannot be read here: left alone
    const entry = kept.get(key);
    if (entry === undefined) return;
    // WO mend A5 (never-drop): a copy kept privately already. *Corrected WO mend A7, 2026-11-29:* this did nothing more
    // for it. A put-back or a fill still owed for it is still made (each session, within its bound), so nothing the
    // put-back would have written is skipped because its bound was spent in an earlier session; it is never shown or
    // dropped, and retiring it again changes nothing
    if (entry.gone === true) retired.add(key);
    const kind = kindOf(e);
    // WO mend A2 (R9): a kind this window's catalog does not hold cannot say what is a default: left alone
    if (kind === undefined) return;
    const took = entry.took;
    const tookNothing = took === undefined || keptAtDefaults(kind.widget, kind.travels, took);
    if (keptAtDefaults(kind.widget, kind.travels, entry.props) && tookNothing) {
      drop(key); // its kind's defaults alone: nothing worth keeping
      return;
    }
    // never moved off the board: what it keeps may be its only copy, kept privately (WO mend A5: no put-back is owed)
    if (entry.moved !== true) {
      retire(key);
      return;
    }
    const read = markOn(world, e, kind.widget, kind.travels);
    // the desktop it lives on moved them itself (its mark, whatever the board's values: its store's half came first)
    if (read.is !== "none" && read.mark?.how === "moved" && read.mark.device === home.device) {
      // WO mend A4, 2026-11-28 (V1, V2, V3): only on a mark it can read name by name (one it cannot is left alone, never
      // dropped on), and only once what this desktop took that the home's mark does not speak of stands on the board:
      // such a name, at its default there, is put back first (its value alone, under the home's mark), since the home's
      // build does not keep it, or its move left it to this desktop to supply
      if (read.is !== "mark") return;
      const missing =
        took === undefined || home.how !== "claimed"
          ? new Set<string>()
          : putBackMissing(world, e, kind.widget, kind.travels, read, took);
      if (missing.size > 0 && took !== undefined) {
        // WO mend A7, 2026-11-29 (N2): once the put-backs' bound is spent, no fill can write this session: the copy is
        // kept privately from here, as every other loser's is (it used to stay live, never to go at its 30 days); a
        // later session fills again while one is owed (above)
        if ((putBacks.get(key) ?? 0) >= MAX_PUT_BACKS) {
          retire(key);
          return;
        }
        fill(s, key, e, took, missing);
        return;
      }
      // WO mend A5 (never-drop): kept privately, never dropped (the home's mark could be a forge's)
      retire(key);
      return;
    }
    // the put-back, bounded (ruled 2026-11-28): only in a LEGACY claim's late-loss race (the winning home is a claim,
    // never a desktop's stamp of an object made after homes), and only what its move took, the board's own values from
    // before the claim. Without either, what it keeps is left alone, never dropped and never put on the board.
    // WO mend A5 (never-drop): without either, kept privately
    if (home.how !== "claimed" || took === undefined) {
      retire(key);
      return;
    }
    if (tookNothing) {
      retire(key); // the board held its kind's defaults before the claim: nothing of the board's to give back
      return;
    }
    // R1: a put-back that stands (this desktop's, or another loser's): the desktop it lives on moves it. Anything else
    // (no mark, another's clear, a mark this build cannot read, a merge that split a put-back) is put back again.
    // WO mend A3 (T1, T2): read name by name, so an edit since (an older build's mute) leaves the put-back standing
    // and a put-back of a build that keeps fewer props on its Mac leaves this build's others to this desktop to put back
    if (putBackStands(read) && !putBackMisses(world, e, kind.widget, kind.travels, read, took))
      return;
    // WO mend A7, 2026-11-29 (as N2): once the put-backs' bound is spent, no put-back can write this session: the copy is
    // kept privately from here (it used to stay live, never to go at its 30 days). A later session puts back again while
    // one is owed (above)
    if ((putBacks.get(key) ?? 0) >= MAX_PUT_BACKS) {
      retire(key);
      return;
    }
    restore(s, key, e, took);
  };

  /** WO mend A (A10): on the desktop the object lives on, its staying props off the board (the move first, for a claim
   * whose move has not landed). */
  const tidy = (s: DocSession, key: string, e: Entity, how: ObjectHome["how"]): void => {
    // WO mend A5: a claim taken again over a copy kept privately moves nothing until that copy is gone
    if (retaken.has(key)) {
      if (kept.has(key)) {
        drop(key);
        return;
      }
      retaken.delete(key);
    }
    if (
      s.readOnly ||
      moving.has(key) ||
      held.has(key) ||
      unreadKept.has(key) ||
      device === undefined
    )
      return;
    const kind = kindOf(e);
    if (kind === undefined) return;
    if (how === "claimed" && kept.get(key)?.moved !== true) {
      moving.add(key);
      moveStays({ engine, docId, key, door, whereMade }).then(
        () => moving.delete(key),
        (cause: unknown) => {
          moving.delete(key);
          failed(key, cause);
        },
      );
      return;
    }
    if (!staysAway(world, e, kind.widget, kind.travels)) return;
    // WO mend A2 (cost 2): of a claimed object's, a board value equal to what its move took is a re-assert (an older
    // build's ⌘Z, a put-back), cleared; a different one is an older build's fresh write, taken into the store first,
    // unless the store holds a newer word of this desktop's for that prop
    const fresh = how === "claimed" ? freshOnBoard(key, e) : {};
    if (Object.keys(fresh).length === 0) {
      clearHere(s, key, e, how);
      return;
    }
    moving.add(key);
    door.set({ docId, key, patch: fresh }).then(
      () => {
        moving.delete(key);
        const now = live();
        const at = now?.store.resolve(key as never) as Entity | undefined;
        if (now === undefined || at === undefined || !world.isAlive(at)) return;
        world.sync();
        // WO mend A3 (T8): as the move does, the home is read again before the clear: one that went to another desktop
        // while the store's half was out keeps its board, for the desktop it lives on to move
        if (homeOf(world, at)?.device !== device) return;
        clearHere(now, key, at, how, Object.keys(fresh));
      },
      (cause: unknown) => {
        moving.delete(key);
        failed(key, cause);
      },
    );
  };

  /** The board's staying values of a claimed object that no move took and no newer write here holds (cost 2). */
  const freshOnBoard = (key: string, e: Entity): Record<string, unknown> => {
    const kind = kindOf(e);
    const entry = kept.get(key);
    const took = entry?.took;
    if (kind === undefined || took === undefined) return {};
    const board = staysOnBoard(world, e, kind.widget, kind.travels);
    const defaults = staysDefaults(kind.widget, kind.travels);
    const mine = keptSinceClear.get(key);
    // WO mend A3 (T3): a put-back's values are older than the move: never taken
    const read = markOn(world, e, kind.widget, kind.travels);
    const putBack = new Set(read.is === "mark" && read.mark.how === "restored" ? read.kept : []);
    const out: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(board)) {
      if (sameValue(value, defaults[name])) continue;
      if (putBack.has(name)) continue;
      if (Object.hasOwn(took, name) && sameValue(value, took[name])) continue;
      // this window kept that prop since it last cleared the board: its own word is the newer one
      if (mine?.has(name) === true) continue;
      out[name] = value;
    }
    return out;
  };

  /** One transaction, no undo's: `e`'s staying props back to their defaults, a claimed object's clear marked. */
  const clearHere = (
    s: DocSession,
    key: string,
    e: Entity,
    how: ObjectHome["how"],
    taken: Iterable<string> = [],
  ): void => {
    const kind = kindOf(e);
    if (kind === undefined || device === undefined || s.readOnly) return;
    if (!staysAway(world, e, kind.widget, kind.travels)) return;
    const self = device;
    let cleared: Readonly<Record<string, unknown>> = {};
    try {
      asHost(() =>
        guardedTransaction(
          s.store,
          world,
          (tx) => {
            const written = clearStays(tx, world, e, kind.widget, kind.travels);
            cleared = written;
            if (how === "claimed")
              writeMoveMark(
                tx,
                world,
                e,
                kind.widget,
                kind.travels,
                { device: self, how: "moved" },
                written,
                // WO mend A4 (V1, V3): the mark speaks only of what this desktop's store holds
                notHeld(
                  kind.widget,
                  kind.travels,
                  new Set([...Object.keys(kept.get(key)?.props ?? {}), ...taken]),
                ),
              );
          },
          { undoable: false, meta: TIDY_META },
        ),
      );
      // T3: only the props this clear took off the board are forgotten; a navigation of another prop still stands
      const mine = keptSinceClear.get(key);
      for (const name of Object.keys(cleared)) mine?.delete(name);
    } catch (cause) {
      failed(key, cause);
    }
  };

  /** WO mend A (A11): each kept entry whose object the board no longer holds marked gone, and the mark taken back when it
   * holds it again (an undo). */
  const markGone = (s: DocSession): void => {
    if (s.readOnly) return;
    for (const [key, entry] of kept) {
      if (marking.has(key) || unreadKept.has(key) || dropping.has(key)) continue;
      const e = s.store.resolve(key as never) as Entity | undefined;
      const left = e === undefined || !world.isAlive(e);
      // WO mend A5 (never-drop): a copy kept privately goes when its object leaves the board
      if (left && entry.gone === true && retired.has(key)) {
        drop(key);
        continue;
      }
      // and stays gone while its object lives anywhere but here; the mark is taken back only where it lives here again
      const gone = left || (entry.gone === true && states.get(key) !== "here");
      if (gone === (entry.gone === true)) continue;
      // lives here again: a live copy from now, kept a gone keep's while when its object leaves (an undo can bring it)
      if (!gone) retired.delete(key);
      marking.add(key);
      door.set({ docId, key, gone }).then(
        () => marking.delete(key),
        () => marking.delete(key),
      );
    }
  };

  /** Where each object lives now; a late loss cleaned up; the board kept clear of what stays here; a claim of an earlier
   * session settled again. What it hands out (`onLost`, a settle, a write) is handed after the world's walk, never inside
   * it. */
  const judge = (s: DocSession): void => {
    const present = new Set<string>();
    const losers: { key: string; e: Entity; home: ObjectHome }[] = [];
    const here: { key: string; e: Entity; how: ObjectHome["how"] }[] = [];
    const toSettle: string[] = [];
    let changed = false;
    const set = (key: string, state: HomeState): void => {
      present.add(key);
      if (state !== "elsewhere") elsewhereOn.delete(key);
      if (states.get(key) === state) return;
      states.set(key, state);
      changed = true;
    };
    eachWhereMade(s, (e, key) => {
      // WO mend A4 (U2): cells a local commit of anyone else's wrote, not yet put back, are read as none can read them
      if (guard?.forged(key) === true) return set(key, "unreadable");
      const read = readHome(world, e);
      if (read.is === "none") return set(key, "unhomed");
      // A2: a home this build cannot read is left alone: neither claimed, nor run, nor lost
      if (read.is === "unreadable") return set(key, "unreadable");
      const home = read.home;
      if (device === undefined || !keptKnown) return set(key, "settling");
      if (home.device !== device) {
        if (stood.has(key) || kept.has(key)) losers.push({ key, e, home });
        // A12: a covered face names the desktop it lives on, so a move between two others is told
        if (elsewhereOn.get(key) !== home.device) changed = true;
        set(key, "elsewhere");
        elsewhereOn.set(key, home.device);
        return;
      }
      // WO mend A4 (cost 1): lives here again (a forged loss put back): a later loss hands its face over again
      lost.delete(key);
      if (home.how === "made" || stood.has(key)) {
        here.push({ key, e, how: home.how });
        return set(key, "here");
      }
      // this desktop's claim, standing its settle (one written in an earlier session settles again: A1). WO mend A2 (R5):
      // one of an earlier session whose move already landed runs meanwhile: its values are in this desktop's store, and a
      // claim that loses at a later merge is a late loss, which loses nothing (above)
      toSettle.push(key);
      if (!claimedOnce.has(key) && kept.get(key)?.moved === true && !unreadKept.has(key)) {
        here.push({ key, e, how: home.how });
        return set(key, "here");
      }
      return set(key, "settling");
    });
    for (const key of [...states.keys()])
      if (!present.has(key)) {
        states.delete(key);
        elsewhereOn.delete(key);
        changed = true;
      }
    for (const { key, e, home } of losers) lose(s, key, e, home);
    for (const { key, e, how } of here) tidy(s, key, e, how);
    // a claim this window wrote waits for its save; one found from an earlier session, for a round after `now`
    for (const key of toSettle) startSettle(key, now(), !claimedOnce.has(key));
    if (keptKnown) markGone(s);
    if (changed) tell();
  };

  function scan(): void {
    const asked = pending ?? { local: false, other: true };
    pending = null;
    const s = live();
    if (s === undefined) return;
    // WO mend A4 (U2): what a local commit of anyone else's wrote to the host's cells, put back first. WO mend A5 (b): and
    // what an import the host did not make wrote, read against what it last knew
    guard?.check();
    guard?.putBack();
    world.sync();
    const writable = !s.readOnly;
    const onlyLocal = asked.local && !asked.other;
    const known = device;
    const stamps: { e: Entity; clears: boolean; as: string }[] = [];
    const claims: Entity[] = [];
    /** WO-5: the props that stay a host's maker handed over for an object stamped with its desktop's id now */
    const handed: { key: string; stays: Readonly<Record<string, unknown>> }[] = [];
    const stamped: string[] = [];
    /** cost 3: the provisional ids an object of the board still carries */
    const carried = new Set<string>();
    eachWhereMade(s, (e, key) => {
      const fresh = !seen.has(key);
      seen.add(key);
      // WO mend A4 (U2): known from now; cells forged and not put back are left alone (neither stamped nor claimed)
      guard?.know(key, e);
      if (guard?.forged(key) === true) return;
      const read = readHome(world, e);
      if (read.is === "unreadable") return;
      const waiting = awaiting.get(key);
      if (read.is === "home") {
        // A6: stamped provisionally while this desktop was not known: stamped again with its id now. WO mend A2 (cost 3):
        // so is a making a window of this desktop stamped provisionally in an earlier session (its id kept by board)
        const pendingHere =
          read.home.how === "made" &&
          (read.home.device === provisional || ownPending.has(read.home.device));
        if (pendingHere) carried.add(read.home.device);
        if (pendingHere && known !== undefined && writable) {
          stamps.push({ e, clears: false, as: known });
          stamped.push(key);
        } else if (waiting !== undefined && known !== undefined && read.home.device === known)
          // WO mend A3 (T4): another window of this desktop stamped it with the id first: what its maker handed here is
          // handed over all the same
          stamped.push(key);
        return;
      }
      // made here: by ICE's makers now (its staying props put back), or while the desktop was not known yet
      if ((fresh && onlyLocal) || waiting !== undefined) {
        if (!writable) return;
        stamps.push({ e, clears: fresh && onlyLocal, as: known ?? provisional });
        if (known === undefined) {
          awaiting.set(key, waiting ?? {});
          notePending();
          carried.add(provisional);
        } else stamped.push(key);
        return;
      }
      if (writable && known !== undefined && keptKnown && !claimedOnce.has(key)) claims.push(e);
    });
    // WO mend A5 (never-drop): a claim over a copy kept privately takes the object again: the old copy goes first, so
    // the claim's move takes the board's values, never a loser's stale ones
    for (const e of claims) {
      const key = s.store.keyOf(e) as string | undefined;
      if (key !== undefined && kept.get(key)?.gone === true) {
        retaken.add(key);
        drop(key);
      }
    }
    if (stamps.length > 0 || claims.length > 0) {
      write(s, stamps, claims);
      const since = now();
      for (const e of claims) {
        const key = s.store.keyOf(e) as string;
        claimedOnce.add(key);
        startSettle(key, since);
      }
      world.sync();
    }
    // after the stamps it hands over are written (or found written by another window: T4)
    for (const key of stamped) {
      // BP-S4 (2026-11-28): with what this desktop adds for a making (a new pane's browser profile), under what was handed
      const at = s.store.resolve(key as never) as Entity | undefined;
      const waited = awaiting.get(key)?.stays;
      const stays = at === undefined ? waited : withMade(at, waited);
      if (stays !== undefined) handed.push({ key, stays });
      awaiting.delete(key);
    }
    // cost 3: a provisional id no object carries any more is forgotten (each was stamped again, or its object went)
    if (writable && known !== undefined) {
      const left = [...ownPending].filter((id) => carried.has(id) && id !== provisional);
      if (left.length !== ownPending.size) {
        ownPending.clear();
        for (const id of left) ownPending.add(id);
        deps.pending?.save(docId, left);
      }
    }
    judge(s);
    for (const { key, stays } of handed) keepHanded(key, stays);
  }

  /** BP-S4: what an object made here keeps, its maker's handing over what this desktop adds for a making (none: nothing) */
  const withMade = (
    e: Entity,
    handing: Readonly<Record<string, unknown>> | undefined,
  ): Readonly<Record<string, unknown>> | undefined => {
    const type = typeOfEntity(world, e);
    const made = type === undefined ? {} : (deps.madeStays?.(type, handing) ?? {});
    const out = { ...made, ...(handing ?? {}) };
    return Object.keys(out).length > 0 ? out : undefined;
  };

  /** WO-5 (2026-11-27): what this desktop keeps for `key`: fieldd's last word, this window's writes in flight over it.
   * WO mend A (A9): a claim of this desktop's whose move has not landed reads the board's own staying values under them,
   * so its page is never the sample's while its move runs, nor after one fails. */
  const keptNow = (key: string): ObjectHomeEntry | undefined => {
    const said = kept.get(key);
    const writing = inFlight.get(key);
    const board = said?.moved === true || states.get(key) !== "here" ? undefined : boardStays(key);
    if (writing === undefined && board === undefined) return said;
    const props: Record<string, unknown> = { ...(board ?? {}), ...(said?.props ?? {}) };
    for (const [name, value] of Object.entries(writing?.props ?? {}))
      if (value === null) delete props[name];
      else props[name] = value;
    return { ...(said ?? { key, version: 0 }), key, props };
  };

  /** The staying values a claimed object of this desktop's still carries on its board, or undefined: none, or it was made. */
  const boardStays = (key: string): Record<string, unknown> | undefined => {
    const s = live();
    const e = s?.store.resolve(key as never) as Entity | undefined;
    if (e === undefined || !world.isAlive(e) || homeOf(world, e)?.how !== "claimed")
      return undefined;
    const kind = kindOf(e);
    return kind === undefined ? undefined : staysOnBoard(world, e, kind.widget, kind.travels);
  };

  const keepHere = async (key: string, given: Readonly<Record<string, unknown>>): Promise<void> => {
    if (stateOf(key) !== "here") throw new Error(NOT_KEPT_HERE);
    const patch = removalsKept(key, given);
    writes += 1;
    const n = writes;
    // cost 2: what this window keeps itself is newer than a board value it has not cleared yet
    const mine = keptSinceClear.get(key) ?? new Set<string>();
    for (const name of Object.keys(patch)) mine.add(name);
    keptSinceClear.set(key, mine);
    inFlight.set(key, { props: { ...(inFlight.get(key)?.props ?? {}), ...patch }, n });
    tell();
    try {
      const { entry } = await door.set({ docId, key, patch: { ...patch } });
      // fieldd's answer stands until its next frame (never over a newer word of its own)
      if (entry !== null && entry.version > (kept.get(key)?.version ?? 0)) kept.set(key, entry);
    } finally {
      if (inFlight.get(key)?.n === n) inFlight.delete(key);
      tell();
    }
  };

  /** WO mend A2, 2026-11-28 (R13): a prop taken out (null) of a claimed object whose move has not landed is kept as its
   * kind's default, never as nothing: the move takes only what the store does not hold, and would bring the board's old
   * value back (a run's `agentRun` among them). */
  const removalsKept = (
    key: string,
    patch: Readonly<Record<string, unknown>>,
  ): Readonly<Record<string, unknown>> => {
    if (kept.get(key)?.moved === true || !Object.values(patch).includes(null)) return patch;
    const s = live();
    const e = s?.store.resolve(key as never) as Entity | undefined;
    const kind = e === undefined ? undefined : kindOf(e);
    if (e === undefined || kind === undefined || homeOf(world, e)?.how !== "claimed") return patch;
    const defaults = staysDefaults(kind.widget, kind.travels);
    const out: Record<string, unknown> = { ...patch };
    for (const [name, value] of Object.entries(patch))
      if (value === null && Object.hasOwn(defaults, name)) out[name] = defaults[name];
    return out;
  };

  /** WO-5: what a host's maker handed over, sent once its stamp is written; one fieldd refuses is lost, never put on the
   * board (the object then starts as a new one does here) */
  const keepHanded = (key: string, stays: Readonly<Record<string, unknown>>): void => {
    void keepHere(key, stays).catch((cause: unknown) => deps.onKeepFailed?.(key, cause));
  };

  if (session !== undefined) {
    // WO mend A4 (U2): the host's cells, guarded (home-guard.ts): every object of the board known as it stands now.
    // WO mend A5 (2026-11-28): the board's guard, made at its load (one is made here where none was); it outlives the
    // homes, so a forge while they do not run (a desk remounting) is put back all the same
    const guarded = guardCells(engine, session);
    guard = guarded;
    eachWhereMade(session, (e, key) => guarded.know(key, e));
    offs.push(session.store.subscribeOutbound(() => queue("local")));
    offs.push(session.subscribeRemote(() => queue("other")));
  }

  // ── fieldd's word: the desktop this is, and what it keeps (WO mend A, A5: asked again on CP-3's pattern) ──────────
  let offFrames: (() => void) | undefined;
  /** the subscription was refused as the socket closed under it, or ended: asked again once the client reconnects */
  let again = false;
  /** WO-4: what fieldd last said this desktop keeps, by key and version: a frame that moved it is told to listeners */
  let keptSaid = "";
  /** a reading taken: fieldd's frame, or the window's last one (a restart's homes begin from it) */
  const takeReading = (reading: HomeReading): void => {
    device = reading.device;
    kept.clear();
    for (const entry of reading.entries) kept.set(entry.key, entry);
    unreadKept = new Set(reading.unread);
    keptKnown = true;
  };
  const remembered = deps.memory?.get(docId);
  if (remembered !== undefined) takeReading(remembered);
  const onFrame = (frame: HomeFrame): void => {
    freshConnection = false;
    const wasUnavailable = unavailable !== undefined;
    unavailable = undefined;
    const reading = { device: frame.device, entries: frame.entries, unread: frame.unread ?? [] };
    takeReading(reading);
    deps.memory?.set(docId, reading);
    queue("other");
    const said = JSON.stringify([
      frame.device,
      frame.entries.map((e) => [e.key, e.version]),
      frame.unread ?? [],
    ]);
    if (said !== keptSaid || wasUnavailable) {
      keptSaid = said;
      tell();
    }
  };
  const refused = (refusal: unknown, ended: boolean): void => {
    if (disposed) return;
    // A8: a reading taken once stands (the objects living here stay live); fieldd's refusal is said only where nothing
    // is known, and the subscription is asked again once the client reconnects
    if (!keptKnown) unavailable = unavailableOf(refusal);
    if (ended) offFrames = undefined;
    again = ended || askAgain(refusal);
    // WO mend A2 (R8): the client says it is connected again BEFORE it replays, so a replay refused after that word is
    // asked again now, once; a second end waits for the next connection
    if (ended && freshConnection) {
      freshConnection = false;
      void Promise.resolve().then(() => {
        if (again) watch();
      });
    }
    queue("other");
    tell();
  };
  const watch = (): void => {
    if (disposed) return;
    again = false;
    door
      .subscribe(docId, onFrame, (ended) => refused(ended, true))
      .then(
        (off) => {
          if (disposed) off();
          else offFrames = off;
        },
        (refusal: unknown) => refused(refusal, false),
      );
  };
  /** the client connected again and has not replayed this subscription yet (R8) */
  let freshConnection = false;
  const offReconnected = door.onReconnected?.(() => {
    freshConnection = true;
    if (again) watch();
  });
  if (offReconnected !== undefined) offs.push(offReconnected);
  watch();
  queue("other");

  const stateOf = (key: string): HomeState | undefined => {
    const known = states.get(key);
    if (known !== undefined) return known;
    // a key no scan has judged yet: an object of a where-made kind is settling, never here by default
    const s = engine.docs.current();
    const e = s?.store.resolve(key as never) as Entity | undefined;
    const type = e === undefined ? undefined : typeOfEntity(world, e);
    return type !== undefined && whereMade(type) !== undefined ? "settling" : undefined;
  };

  return {
    engine,
    docId,
    stateOf,
    refusal: (key) => {
      switch (stateOf(key)) {
        case "elsewhere":
          return "the object lives on another desktop";
        case "settling":
        case "unhomed":
          if (unavailable !== undefined)
            return `UNAVAILABLE ${unavailable.service}: ${unavailable.state} — where the object lives cannot be known on this desktop`;
          return stateOf(key) === "settling"
            ? "where the object lives is not settled yet"
            : "the object has no home on this desktop";
        case "unreadable":
          return "the object's home is written in a form this build cannot read";
        default:
          return undefined;
      }
    },
    madeHere: (e, stays) => {
      const s = live();
      if (s === undefined || s.readOnly) return;
      if (world.get(e, PrefabId) === undefined) world.sync();
      const type = typeOfEntity(world, e);
      const key = s.store.keyOf(e) as string | undefined;
      if (type === undefined || whereMade(type) === undefined || key === undefined) return;
      seen.add(key);
      const handing = withMade(
        e,
        stays !== undefined && Object.keys(stays).length > 0 ? { ...stays } : undefined,
      );
      if (readHome(world, e).is !== "none") {
        if (handing !== undefined) keepHanded(key, handing);
        return;
      }
      // A6: not known yet: stamped provisionally now, so no other desktop claims it; again with its id once known
      if (device === undefined) awaiting.set(key, handing === undefined ? {} : { stays: handing });
      if (device === undefined) notePending();
      write(s, [{ e, clears: false, as: device ?? provisional }], []);
      world.sync();
      judge(s);
      if (device !== undefined && handing !== undefined) keepHanded(key, handing);
    },
    device: () => device,
    unavailable: () => unavailable,
    boardReadOnly: () => live()?.readOnly === true,
    kept: keptNow,
    homeOf: (key) => {
      const s = live();
      const e = s?.store.resolve(key as never) as Entity | undefined;
      return e === undefined || !world.isAlive(e) ? undefined : homeOf(world, e);
    },
    keep: keepHere,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose: () => {
      disposed = true;
      for (const off of offs.splice(0)) off();
      offFrames?.();
      retry?.();
      retry = null;
      listeners.clear();
    },
  };
}

// ── the mounted desk's homes, as the live gate and the host's makers read them ──────────────────────────────────────

let current: DeskHomes | null = null;
/** WO-4 (2026-11-27): the held homes' own changes, followed while they are held */
let offCurrent: (() => void) | null = null;
const watchers = new Set<() => void>();
const tellWatchers = (): void => {
  for (const fn of [...watchers]) fn();
};

/** Hold `homes` as the mounted desk's; the returned undo lets it go (only if it is still the one held). */
export function publishHomes(homes: DeskHomes): () => void {
  offCurrent?.();
  current = homes;
  offCurrent = homes.subscribe(tellWatchers);
  tellWatchers();
  return () => {
    if (current !== homes) return;
    offCurrent?.();
    offCurrent = null;
    current = null;
    tellWatchers();
  };
}

/** The homes of the desk `engine` draws, or null: none started for it. */
export function homesFor(engine: CanvasEngine): DeskHomes | null {
  return current !== null && current.engine === engine ? current : null;
}

/** WO-4 (2026-11-27): told when the mounted desk's homes start or go, and at each change of theirs (where an object
 * lives, what this desktop keeps): the bar's facts, the kinds' `DESK_HOMES`. Returns the unsubscribe. */
export function subscribeHomes(fn: () => void): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}
