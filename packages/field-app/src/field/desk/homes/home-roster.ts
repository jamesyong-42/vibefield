import { DeviceInfo, type ObjectLivesOn } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { askAgain, onReconnectedOver } from "../../../reconnect";

// WO-4 (2026-11-27) — THE DESKTOPS A HOME NAMES. A where-made object's home names the desktop it lives on by that desktop's
// STABLE id (fieldd's `localDeviceId`), and each desktop's slice says its stable id beside the roster's own key
// (`DeviceInfo.localDeviceId`). So the window reads the roster (`device.subscribe`, fieldd's whole lists) by stable id
// and says where an object lives: that desktop's name as the roster gives it, read live (a rename shows), and whether the
// roster says it is offline. The roster holds this account's own desktops alone (a row exists only for a device the
// tailnet's registry lists for the account), so a desktop it names is one of the person's.
// A desktop the roster does not name (its slice has not arrived, or an older build that says no stable id) is
// "Another desktop" (DESIGN.md §9), and is not said to be offline: nothing says it is (§8, "Offline").
// WO mend B2 (2026-11-28): a stable id two rows say (a desktop that declares another's, or a copied state folder) is
// named by NEITHER: it is "Another desktop", and no peer is its (`peerOf` undefined), so nothing a peer says is taken as
// that desktop's. It fails closed until one row says it.

/** DESIGN.md §9: the words for a desktop this one has no name for. */
export const ANOTHER_DESKTOP = "Another desktop";

export interface HomeRoster {
  /** The desktop the roster names by the stable id `device`, or undefined: it names none by it (yet). */
  named(device: string): { readonly name: string; readonly online: boolean } | undefined;
  /** WO mend B (2026-11-28): the tailnet peer the roster's row for `device` names (`DeviceInfo.tailscaleId`), the
   * keyspace the presence room says a snapshot's sender in; undefined for this desktop's own row and one that says none. */
  peerOf(device: string): string | undefined;
  /** Whether the roster has answered at all. */
  ready(): boolean;
  /** Told at each change of what it names. Returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
}

/** A roster the window feeds: fieldd's whole lists, each row read as the contract says (a row that does not parse is no
 * row, never a guess), keyed by the stable id its slice says. */
export interface FedHomeRoster extends HomeRoster {
  /** One of fieldd's whole lists. */
  take(devices: readonly unknown[]): void;
  /** fieldd away: nothing is named. */
  clear(): void;
}

interface Named {
  readonly name: string;
  readonly online: boolean;
  readonly peer?: string;
}

export function createHomeRoster(): FedHomeRoster {
  let byId = new Map<string, Named>();
  let answered = false;
  let spelled = "";
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const fn of [...listeners]) fn();
  };
  return {
    named: (device) => {
      const row = byId.get(device);
      return row === undefined ? undefined : { name: row.name, online: row.online };
    },
    peerOf: (device) => byId.get(device)?.peer,
    ready: () => answered,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    take(devices) {
      const next = new Map<string, Named>();
      const twice = new Set<string>();
      for (const raw of devices) {
        const row = DeviceInfo.safeParse(raw);
        if (!row.success || row.data.localDeviceId === undefined) continue;
        const id = row.data.localDeviceId;
        if (next.has(id)) twice.add(id);
        const peer = row.data.tailscaleId;
        next.set(id, {
          name: row.data.name,
          online: row.data.online,
          ...(peer === undefined || peer === "" ? {} : { peer }),
        });
      }
      // WO mend B2: an id two rows say names neither
      for (const id of twice) next.delete(id);
      const spelling = JSON.stringify([...next]);
      const changed = !answered || spelling !== spelled;
      byId = next;
      answered = true;
      spelled = spelling;
      if (changed) tell();
    },
    clear() {
      if (!answered && byId.size === 0) return;
      byId = new Map();
      answered = false;
      spelled = "";
      tell();
    },
  };
}

/** The window's roster: what the desk names a home's desktop by (the applier's list, the kinds' `DESK_HOMES`, the
 * at-work rows another desktop sends). Fed by `followRoster`, which ChromeLayer runs over the window's fieldd. */
export const windowRoster: FedHomeRoster = createHomeRoster();

/** Where an object lives, as this window says it: the desktop `device` names, its name as the roster gives it, and
 * whether it is online (false only while the roster says it is offline); "Another desktop" for one it does not name. */
export function desktopOf(roster: HomeRoster | null, device: string): ObjectLivesOn {
  const named = roster?.named(device);
  return named === undefined
    ? { device, name: ANOTHER_DESKTOP, online: true }
    : { device, name: named.name, online: named.online };
}

type RosterClient = Pick<FielddClient, "subscribe"> &
  Partial<Pick<FielddClient, "onStatusChange" | "status">>;

/** Follow fieldd's roster into `roster`: the snapshot first, then each whole list (a frame that arrives before the
 * snapshot is answered is held behind it, never overwritten by it), and a reconnect's fresh snapshot (WO mend A,
 * 2026-11-28, A5: the client replays the subscription with one, a whole list as any). A subscription that ended (a
 * replay fieldd refused), or a subscribe refused as the socket closed under it, is asked again once the client is
 * connected again (CP-3's `reconnect.ts`); meanwhile nothing is named. Returns the stop; fieldd away names nothing. */
export function followRoster(
  client: RosterClient,
  roster: FedHomeRoster = windowRoster,
): () => void {
  let stopped = false;
  let off: (() => void) | undefined;
  let again = false;
  /** the client connected again and has not replayed this subscription yet (R8) */
  let freshConnection = false;
  const list = (payload: unknown): readonly unknown[] | undefined =>
    Array.isArray(payload) ? payload : undefined;
  const follow = (): void => {
    again = false;
    let ready = false;
    const early: unknown[] = [];
    client
      .subscribe(
        "device.subscribe",
        {},
        (payload) => {
          if (!ready) {
            early.push(payload);
            return;
          }
          freshConnection = false;
          const rows = list(payload);
          if (rows !== undefined && !stopped) roster.take(rows);
        },
        {
          onEnded: () => {
            off = undefined;
            again = !stopped;
            roster.clear();
            // WO mend A2 (R8): ended right after the client said it is connected again (it replays after that word):
            // asked again now, once
            if (again && freshConnection) {
              freshConnection = false;
              void Promise.resolve().then(() => {
                if (again && !stopped) follow();
              });
            }
          },
        },
      )
      .then(
        (subscription) => {
          if (stopped) {
            subscription.unsubscribe();
            return;
          }
          off = () => subscription.unsubscribe();
          const first = list(subscription.snapshot);
          if (first !== undefined) roster.take(first);
          ready = true;
          for (const payload of early.splice(0)) {
            const rows = list(payload);
            if (rows !== undefined) roster.take(rows);
          }
        },
        // fieldd away: nothing is named, and every home reads as "Another desktop"
        (refusal: unknown) => {
          again = !stopped && askAgain(refusal);
          roster.clear();
        },
      );
  };
  const offReconnected =
    typeof client.onStatusChange === "function"
      ? onReconnectedOver(client as FielddClient)(() => {
          freshConnection = true;
          if (again && !stopped) follow();
        })
      : undefined;
  follow();
  return () => {
    stopped = true;
    offReconnected?.();
    off?.();
    roster.clear();
  };
}
