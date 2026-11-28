import { BrowserProfiles } from "@vibefield/contracts";
import { type FieldBrowserProfilesHost, peekHost } from "../../../host";

// BP-S4 (2026-11-28) — THIS MAC'S BROWSER PROFILES AS THE WINDOW HOLDS THEM: main keeps the list (BP-S3, BP-D11: each Mac
// its own), and the window reads it once through the host's door, then follows each change main makes to it. What a pane
// opens in is read against this (pane-profile.ts), so it is read fail-closed:
//  - `waiting`: nothing has been heard yet. Nothing is said of a pane meanwhile, and nothing opens in a named profile;
//  - `listed`: main's list as it said it last (Default is never on it: the desk's profile is always there);
//  - `unreadable`: main could not read its file (its NAMED failed state), the door failed, or what it said was no list.
//    Never an empty list, which would read every named profile as unknown.
// A window with no such door (a browser harness, where main keeps no list) holds no list for good: `absent`.

export type WindowProfilesState =
  | { readonly is: "waiting" }
  | { readonly is: "listed"; readonly list: BrowserProfiles }
  | { readonly is: "unreadable" }
  | { readonly is: "absent" };

export interface WindowProfiles {
  /** The list as the window holds it now. */
  state(): WindowProfilesState;
  /** Told after every change of `state()`. Returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  /** Main's door, for the writes the window makes (none in a harness). */
  readonly door: FieldBrowserProfilesHost | undefined;
  dispose(): void;
}

const WAITING: WindowProfilesState = { is: "waiting" };
const UNREADABLE: WindowProfilesState = { is: "unreadable" };
const ABSENT: WindowProfilesState = { is: "absent" };

/** The list held over `door`: read once at the start, then each change main tells. */
export function createWindowProfiles(door: FieldBrowserProfilesHost | undefined): WindowProfiles {
  let now: WindowProfilesState = door === undefined ? ABSENT : WAITING;
  let disposed = false;
  /** a change main told outranks a read still in flight (its answer is older) */
  let told = 0;
  const listeners = new Set<() => void>();
  const set = (next: WindowProfilesState): void => {
    if (disposed) return;
    now = next;
    for (const fn of [...listeners]) fn();
  };
  const listedOf = (said: unknown): WindowProfilesState => {
    const list = BrowserProfiles.safeParse(said);
    return list.success ? { is: "listed", list: list.data } : UNREADABLE;
  };
  let off: (() => void) | undefined;
  if (door !== undefined) {
    try {
      off = door.onChanged((list) => {
        told += 1;
        set(listedOf(list));
      });
    } catch {
      off = undefined;
    }
    const asked = told;
    void door.list().then(
      (answer) => {
        if (told !== asked) return;
        set(answer.status === "listed" ? listedOf(answer.list) : UNREADABLE);
      },
      () => {
        if (told === asked) set(UNREADABLE);
      },
    );
  }
  return {
    state: () => now,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    door,
    dispose() {
      disposed = true;
      off?.();
      listeners.clear();
    },
  };
}

let shared: WindowProfiles | undefined;

/** The window's one list, over the host's door (made at its first ask; a harness with no host holds none). */
export function windowProfiles(): WindowProfiles {
  shared ??= createWindowProfiles(peekHost()?.browserProfiles);
  return shared;
}
